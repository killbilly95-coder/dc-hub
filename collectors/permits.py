"""건축HUB 건축인허가정보 → data/sites.json 갱신.

요청주소 · 오퍼레이션 · 응답 항목 이름은 공개 라이브러리 PublicDataReader의 정의와 대조했다(2026-12-22).
실제 API 응답으로는 아직 확인하지 못했으므로, 처음에는 --probe 부터 돌릴 것.

모드
  --probe     사업장 한 곳만 조회해 접속 · 인증키 · 항목 이름을 확인한다. 파일은 안 바꾼다.
  --refresh   이미 있는 사업장의 허가 · 착공 · 준공일을 다시 받는다(사업장당 1회 이상 호출).
  --scan      이미 사업장이 있는 법정동 전체를 훑어 새 데이터센터 허가를 찾는다.
              --bjdong seed/bjdong.csv 를 주면 그 목록(코드,이름,폐지여부)의 법정동을 훑는다.

규칙
  - 호출이 하나라도 끝내 실패하면 파일을 저장하지 않고 오류로 끝낸다(실패를 '0건'으로 보지 않는다).
  - 사람이 확인한 값(이름 · 용량 · 기사 · 좌표 · 변전소)은 덮어쓰지 않는다.
  - 대장 값이 비어 있으면 기존 날짜를 지우지 않는다.
환경변수 DATA_GO_KR_KEY 에 일반 인증키가 필요하다.
"""
import argparse, csv, json, os, pathlib, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = pathlib.Path(__file__).resolve().parents[1]
SITES = ROOT / "data" / "sites.json"
META = ROOT / "data" / "meta.json"
CHANGES = ROOT / "data" / "changes.json"   # 갱신 때마다 새로 확인된 허가 · 착공 · 준공. 화면의 "최근 변동"이 읽는다
BASE = os.environ.get("ARCH_API_BASE", "https://apis.data.go.kr/1613000/ArchPmsHubService")
BASIS, FLOOR = "getApBasisOulnInfo", "getApFlrOulnInfo"
NEED = {BASIS: ["mgmPmsrgstPk", "mainPurpsCdNm", "archPmsDay", "realStcnsDay", "useAprDay", "archGbCdNm", "totArea", "platPlc", "bldNm", "bun", "ji"],
        FLOOR: ["mgmPmsrgstPk", "mainPurpsCdNm", "flrArea"]}
ROWS = 100
SIDO = {"11": "서울", "26": "부산", "27": "대구", "28": "인천", "29": "전남광주", "30": "대전", "31": "울산",
        "36": "세종", "41": "경기", "42": "강원", "51": "강원", "43": "충북", "44": "충남", "45": "전북", "52": "전북",
        "46": "전남광주", "47": "경북", "48": "경남", "50": "제주"}
CAPITAL = {"서울", "인천", "경기"}
EMPTY = {"code": None, "lon": None, "lat": None, "geo": None, "zone": None, "capMw": None, "capIt": None, "capBasis": None,
         "capText": None, "capNote": None, "capConf": None, "capAuto": None, "capChecked": None, "capSrc": [], "news": [],
         "headroom": None, "headroomSubs": None}
calls = 0


class ApiError(Exception):
    pass


def call(op, **params):
    """한 쪽을 받아 (항목 목록, 전체 건수)로 돌려준다. 끝내 실패하면 ApiError."""
    global calls
    key = urllib.parse.unquote(os.environ.get("DATA_GO_KR_KEY", "").strip())
    if not key:
        sys.exit("DATA_GO_KR_KEY 환경변수가 없습니다.")
    q = urllib.parse.urlencode({"serviceKey": key, "_type": "json", "numOfRows": ROWS, **params})
    last = ""
    for wait in (0, 2, 5, 15, 40, 90):  # 서버가 잠깐 빈 응답을 줄 때가 있어 간격을 늘려 다시 부른다
        time.sleep(wait)
        calls += 1
        try:
            with urllib.request.urlopen(f"{BASE}/{op}?{q}", timeout=30) as r:
                text = r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            last = f"HTTP {e.code} {e.read().decode('utf-8', 'replace')[:200]}"
            if e.code in (400, 401, 403):
                break
            continue
        except OSError as e:
            last = f"연결 실패: {e}"
            continue
        try:
            res = json.loads(text)["response"]
        except (ValueError, KeyError, TypeError):  # 인증키 · 한도 오류는 JSON을 요청해도 XML로 온다
            last = " ".join(text.split())[:300]
            continue
        code = str(res.get("header", {}).get("resultCode"))
        if code not in ("00", "0"):
            last = f"resultCode {code} {res.get('header', {}).get('resultMsg')}"
            continue
        body = res.get("body") or {}
        items = body.get("items") or {}
        items = items.get("item", []) if isinstance(items, dict) else []
        return (items if isinstance(items, list) else [items]), int(body.get("totalCount") or 0)
    raise ApiError(f"{op} {params}: {last}".replace(key, "<KEY>"))


def paged(op, **params):
    out, page = [], 1
    while True:
        items, total = call(op, pageNo=page, **params)
        out += items
        if not items or len(out) >= total:
            if len(out) < total:
                raise ApiError(f"{op} {params}: 전체 {total}건 중 {len(out)}건만 받음")
            return out
        page += 1


def d8(v):
    v = str(v or "").strip()
    return f"{v[:4]}-{v[4:6]}-{v[6:8]}" if len(v) == 8 and v.isdigit() and v > "19000000" else None


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def stage(start, done):
    return "준공" if done else "공사 중" if start else "착공 전"


def is_dc(f):
    return "데이터센터" in f"{f.get('mainPurpsCdNm') or ''}{f.get('etcPurps') or ''}".replace(" ", "")


def split(code):
    sgg, bjd, bun, ji = code.split("-")
    return {"sigunguCd": sgg, "bjdongCd": bjd, "bun": bun, "ji": ji}


def update_dates(rec, b):
    """대장 값으로 날짜 · 단계를 고치고 바뀐 내용을 돌려준다."""
    old = {k: rec.get(k) for k in ("permit", "start", "done", "stage")}
    for k, f in (("permit", "archPmsDay"), ("start", "realStcnsDay"), ("done", "useAprDay")):
        rec[k] = d8(b.get(f)) or rec.get(k)
    rec["stage"] = stage(rec["start"], rec["done"])
    return [f"{k} {old[k] or '없음'} → {rec[k]}" for k in old if old[k] != rec[k]]


def refresh(sites):
    missing = []
    for s in sites:
        if not s.get("code"):
            continue
        hit = [b for b in paged(BASIS, **split(s["code"])) if str(b.get("mgmPmsrgstPk")) == s["id"]]
        if not hit:
            missing.append(s["name"])
            continue
        for line in update_dates(s, hit[0]):
            print("  ~", s["sido"], s["name"], line)
    if missing:
        print(f"대장에서 못 찾은 {len(missing)}곳(기존 값 유지):", ", ".join(missing))
    return len(missing)


def areas(sites, path):
    if not path:
        seen = {}
        for s in sites:
            if s.get("code"):
                seen.setdefault(tuple(s["code"].split("-")[:2]), (s["sgg"], s["dong"]))
        return [(a, b, sgg, dong) for (a, b), (sgg, dong) in sorted(seen.items())]
    out = []
    with open(path, encoding="utf-8-sig") as f:
        for row in csv.reader(f):
            code, name, status = row[0], row[1], row[2] if len(row) > 2 else "존재"
            if len(code) == 10 and status.strip() == "존재" and not code.endswith("00000"):
                p = name.split()
                cut = 3 if len(p) > 3 and p[2].endswith("구") else 2
                out.append((code[:5], code[5:], " ".join(p[1:cut]), " ".join(p[cut:])))
    return out


def scan(sites, since, path):
    have = {s["id"] for s in sites}
    # 한 동씩 차례로 부르면 2시간 제한을 넘겨 네 동씩 같이 받는다. 한 동이라도 실패하면 전체를 멈춘다.
    with ThreadPoolExecutor(4) as ex:
        jobs = [ex.submit(scan_area, a, have, since) for a in areas(sites, path)]
        try:
            return list({r["id"]: r for j in jobs for r in j.result()}.values())
        except ApiError:
            ex.shutdown(wait=False, cancel_futures=True)
            raise


def scan_area(area, have, since):
    sgg_cd, bjd, sgg, dong = area
    new = []
    for b in paged(BASIS, sigunguCd=sgg_cd, bjdongCd=bjd):
        pk = str(b.get("mgmPmsrgstPk"))
        if pk in have or (b.get("mainPurpsCdNm") or "").strip() != "방송통신시설" or str(b.get("archPmsDay") or "0") < since:
            continue
        bun, ji = str(b.get("bun") or "").zfill(4), str(b.get("ji") or "").zfill(4)
        # 층별 조회는 관리번호로 거를 수 없어 같은 번지의 모든 허가가 온다 → 관리번호로 직접 거른다
        dc = [f for f in paged(FLOOR, sigunguCd=sgg_cd, bjdongCd=bjd, bun=bun, ji=ji) if str(f.get("mgmPmsrgstPk")) == pk and is_dc(f)]
        if not dc:
            continue
        sido = SIDO.get(sgg_cd[:2], sgg_cd[:2])
        lot = f"{int(bun)}" + (f"-{int(ji)}" if ji != "0000" else "") if bun.isdigit() and ji.isdigit() else ""
        rec = {**json.loads(json.dumps(EMPTY)), "id": pk, "code": f"{sgg_cd}-{bjd}-{bun}-{ji}",
               "name": (b.get("bldNm") or "").strip() or f"{dong} {lot}".strip(), "kind": (b.get("archGbCdNm") or "신축").strip(),
               "sido": sido, "sgg": sgg, "dong": dong, "addr": (b.get("platPlc") or "").strip(),
               "region": "수도권" if sido in CAPITAL else "비수도권", "area": num(b.get("totArea")),
               "dcArea": round(sum(num(f.get("flrArea")) or 0 for f in dc)), "plot": num(b.get("platArea")), "far": num(b.get("vlRat")),
               "permit": None, "start": None, "done": None}
        update_dates(rec, b)
        new.append(rec)
        print("  +", sido, sgg, rec["name"], rec["permit"], rec["stage"])
    return new


def probe(sites):
    s = next(s for s in sites if s.get("code") and s["stage"] != "착공 전")
    ok = True
    for op in (BASIS, FLOOR):
        items = paged(op, **split(s["code"]))
        mine = [x for x in items if str(x.get("mgmPmsrgstPk")) == s["id"]]
        lack = [k for k in NEED[op] if not mine or k not in mine[0]]
        print(f"{op}: {len(items)}건 받음, {s['name']}과 관리번호가 같은 건 {len(mine)}건, 없는 항목: {lack or '없음'}")
        if op == BASIS and mine:
            print("   대장:", d8(mine[0].get("archPmsDay")), d8(mine[0].get("realStcnsDay")), d8(mine[0].get("useAprDay")),
                  "| 사이트:", s["permit"], s["start"], s["done"])
        if op == FLOOR and mine:
            print("   데이터센터 층:", sum(map(is_dc, mine)), "/", len(mine), "| 층 용도:", sorted({str(x.get("mainPurpsCdNm")) for x in mine}))
            ok &= any(map(is_dc, mine))
        ok &= bool(mine) and not lack
    print("결과:", "정상" if ok else "항목 이름이나 조회 조건을 다시 봐야 합니다")
    return ok


def log_changes(before, sites, day):
    """갱신 전에 없던 날짜만 적는다. 이미 있던 날짜가 고쳐진 것은 변동으로 보지 않는다."""
    items = [[s["id"], k, s[k]] for s in sites for k in ("permit", "start", "done") if s.get(k) and not before.get(s["id"], {}).get(k)]
    if not items:
        return 0
    runs = json.loads(CHANGES.read_text(encoding="utf-8"))["runs"] if CHANGES.exists() else []
    if runs and runs[0]["at"] == day:
        runs[0]["items"] += items
    else:
        runs.insert(0, {"at": day, "items": items})
    CHANGES.write_text(json.dumps({"runs": runs[:20]}, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    return len(items)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--probe", action="store_true")
    ap.add_argument("--refresh", action="store_true")
    ap.add_argument("--scan", action="store_true")
    ap.add_argument("--since", default="20200101", help="--scan: 이 날짜 이후 허가만(YYYYMMDD)")
    ap.add_argument("--bjdong", help="--scan: 훑을 법정동 목록 CSV")
    a = ap.parse_args()
    if not (a.probe or a.refresh or a.scan):
        ap.error("--probe, --refresh, --scan 중 하나는 필요합니다")
    sites = json.loads(SITES.read_text(encoding="utf-8"))
    n0 = len(sites)
    before = {s["id"]: {k: s.get(k) for k in ("permit", "start", "done")} for s in sites}
    try:
        if a.probe:
            sys.exit(0 if probe(sites) else 1)
        missing = refresh(sites) if a.refresh else 0
        if a.refresh and missing > n0 // 2:
            raise ApiError(f"{n0}곳 중 {missing}곳을 대장에서 못 찾음 — 조회 조건이 틀렸을 가능성이 커 멈춤")
        if a.scan:
            sites += scan(sites, a.since, a.bjdong)
    except ApiError as e:
        sys.exit(f"중단(파일 안 바꿈): {e}")
    sites.sort(key=lambda s: s.get("permit") or "", reverse=True)
    SITES.write_text("[\n" + ",\n".join(json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in sites) + "\n]\n", encoding="utf-8")
    kst = time.gmtime(time.time() + 9 * 3600)
    print("새로 확인된 변동", log_changes(before, sites, time.strftime("%Y-%m-%d", kst)), "건")
    meta = json.loads(META.read_text(encoding="utf-8"))
    meta["permits"]["updated"] = time.strftime("%Y%m%d", kst)
    META.write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"sites.json {n0} → {len(sites)}건, API 호출 {calls}회")


if __name__ == "__main__":
    main()
