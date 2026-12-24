"""공공데이터포털 데이터 → data/market.json, 용도지역은 data/sites.json. 환경변수 DATA_GO_KR_KEY 필요.

  power  국토교통부 건축HUB 건물에너지: 준공 사업장이 있는 번지의 월별 전기 사용량(kWh)
  trades 국토교통부 공장 및 창고 등 부동산 매매 실거래가: 사업장이 있는 시 · 군 · 구의 최근 12개월
  smp    한국전력거래소 계통한계가격(육지): 하루 평균(원/kWh)
  zone   국토교통부 건축HUB 인허가 지역지구: 용도지역이 '도시지역'처럼 뭉뚱그려진 사업장만 주거 · 상업 · 공업 · 녹지로 채운다

한 종류가 실패해도 나머지는 저장하고, 실패한 종류는 기존 값을 그대로 둔다. 모두 실패하면 오류로 끝낸다.
사용: python3 collectors/market.py [--probe] [power|trades|smp|zone ...]
"""
import argparse, datetime, json, os, pathlib, re, statistics, sys, time, urllib.error, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor

ROOT = pathlib.Path(__file__).resolve().parents[1]
SITES, OUT = ROOT / "data" / "sites.json", ROOT / "data" / "market.json"
HOST = os.environ.get("DATA_GO_KR_BASE", "https://apis.data.go.kr")
POWER = "1613000/BldEngyHubService/getBeElctyUsgInfo"
TRADES = "1613000/RTMSDataSvcInduTrade/getRTMSDataSvcInduTrade"
ZONE = "1613000/ArchPmsHubService/getApJijiguInfo"
REAL = re.compile(r"(전용|일반|준|중심|근린|유통|보전|생산|자연|계획|제[123]종)\S*(주거|상업|공업|녹지|관리)지역$|^(농림지역|자연환경보전지역)$")
SMP = "B552115/SmpWithForecastDemand/getSmpWithForecastDemand"
WAITS = [float(x) for x in os.environ.get("API_WAITS", "0,2,6,20").split(",")]
SMP_DAYS = 90            # 하루 호출 한도가 100회라 한 번에 넘기지 않는다


class ApiError(Exception):
    fatal = False


def today():
    return (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=9)).date()


def months(n, back):
    """back달 전부터 거꾸로 n달. 오래된 달이 앞에 온다."""
    d, out = today(), []
    y, m = d.year, d.month - back
    for _ in range(n):
        while m < 1:
            y, m = y - 1, m + 12
        out.append(f"{y}{m:02d}")
        m -= 1
    return out[::-1]


def rows(path, waits=None, **params):
    """한 조건의 모든 쪽을 받아 항목 목록으로 돌려준다. XML · JSON 모두 읽고, 끝내 실패하면 ApiError."""
    key = urllib.parse.unquote(os.environ.get("DATA_GO_KR_KEY", "").strip())
    if not key:
        sys.exit("DATA_GO_KR_KEY 환경변수가 없습니다.")
    out, page = [], 1
    while True:
        q = urllib.parse.urlencode({"serviceKey": key, "numOfRows": 1000 if path == TRADES else 100, "pageNo": page, **params})
        last = ""
        for wait in waits or WAITS:
            time.sleep(wait)
            try:
                req = urllib.request.Request(f"{HOST}/{path}?{q}", headers={"User-Agent": "dc-hub-collector"})
                with urllib.request.urlopen(req, timeout=30) as r:
                    items, total = parse(r.read().decode("utf-8", "replace"))
                break
            except urllib.error.HTTPError as e:
                last = f"HTTP {e.code} {e.read().decode('utf-8', 'replace')[:160]}"
                if e.code in (400, 401, 403):
                    e2 = ApiError(f"{path}: {last}".replace(key, "<KEY>"))
                    e2.fatal = e.code != 400
                    raise e2
            except (OSError, ValueError) as e:
                last = f"{type(e).__name__} {e}"
        else:
            raise ApiError(f"{path} {params}: {last}".replace(key, "<KEY>"))
        out += items
        if not items or len(out) >= total:
            if len(out) < total:
                raise ApiError(f"{path} {params}: 전체 {total}건 중 {len(out)}건만 받음")
            return out
        page += 1


def parse(text):
    text = text.strip()
    if text.startswith("{"):
        res = json.loads(text)
        res = res.get("response", res)
        head, body = res.get("header") or {}, res.get("body") or {}
        items = body.get("items") or {}
        items = (items.get("item") or []) if isinstance(items, dict) else items
        items = items if isinstance(items, list) else [items]
        code, msg, total = head.get("resultCode"), head.get("resultMsg"), body.get("totalCount")
    else:
        try:
            root = ET.fromstring(text)
        except ET.ParseError:
            raise ValueError("응답을 읽을 수 없음: " + " ".join(text.split())[:160])
        items = [{c.tag: (c.text or "").strip() for c in it} for it in root.iter("item")]
        code = root.findtext(".//resultCode") or root.findtext(".//returnReasonCode")
        msg = root.findtext(".//resultMsg") or root.findtext(".//returnAuthMsg")
        total = root.findtext(".//totalCount")
    if str(code) not in ("0", "00", "000"):
        raise ValueError(f"오류 코드 {code} {msg}")
    return items, int(total or 0)


def num(v):
    try:
        return float(str(v).replace(",", "").strip())
    except (TypeError, ValueError):
        return None


def many(fn, xs):
    """여러 건을 나눠 부른다. 서버가 자주 끊으므로 실패한 건은 한 번 더 부르고, 그래도 안 되면 None으로 남긴다."""
    out, left = [None] * len(xs), list(range(len(xs)))
    for turn in range(2):
        got, bad, last = 0, [], None
        with ThreadPoolExecutor(6) as ex:
            futs = [(i, ex.submit(fn, xs[i])) for i in left]
            for i, f in futs:
                try:
                    out[i], got = f.result(), got + 1
                except ApiError as e:
                    bad.append(i)
                    last = e
                    if e.fatal or (not turn and not got and len(bad) >= 12):      # 키 문제이거나 서버가 아예 안 되면 더 부르지 않는다
                        ex.shutdown(wait=False, cancel_futures=True)
                        raise
        left = bad
        if not left:
            break
        print(f"  {len(xs)}건 중 {len(left)}건 실패{', 다시 시도' if not turn else ''}: {last}"[:300])
    if len(left) == len(xs) and xs:
        raise last
    return out


def power(sites, probe=False, old=None):
    done = {}
    for s in sites:
        if s.get("code") and s["stage"] == "준공":
            done.setdefault(s["code"], s)
    ms = months(14, 2)      # 사용량은 두세 달 늦게 올라온다
    have = {i["code"]: {m: v for m, v in i["m"].items() if m in ms} for i in (old or {}).get("items", [])}
    fresh = set(ms[-3:])     # 최근 석 달은 값이 바뀔 수 있어 다시 받는다
    jobs = [(c, m) for c in (list(done)[:3] if probe else done) for m in (ms[-6:-4] if probe else ms) if m in fresh or m not in have.get(c, {})]

    def one(job):
        code, m = job
        a, b, bun, ji = code.split("-")
        return rows(POWER, _type="json", sigunguCd=a, bjdongCd=b, bun=bun, ji=ji, useYm=m)

    use = defaultdict(dict, {} if probe else have)
    for (code, m), got in zip(jobs, many(one, jobs)):
        v = [num(r.get("useQty")) for r in got or []]
        v = [x for x in v if x is not None]
        if v:
            use[code][m] = round(sum(v))
    if probe:
        print("  건물 전기:", {done[c]["name"]: v for c, v in use.items()} or "세 곳 모두 값 없음")
        return None
    items = [{"code": c, "name": done[c]["name"].strip(), "m": use[c]} for c in done if any(use.get(c, {}).values())]
    if not items:
        raise ApiError("건물 전기 사용량이 한 곳도 없음")
    return {"months": ms, "asked": len(done), "items": items}


def trades(sites, probe=False, old=None):
    areas = {}
    for s in sites:
        if s.get("code"):
            areas.setdefault(s["code"][:5], f"{s['sido']} {s['sgg']}")
    ms = months(13, 0)
    jobs = [(a, m) for a in (["41273"] if probe else areas) for m in (ms[-4:-2] if probe else ms)]
    got = many(lambda j: rows(TRADES, LAWD_CD=j[0], DEAL_YMD=j[1]), jobs)
    if probe:
        r = [x for g in got for x in g or []]
        print("  공장 · 창고 거래:", len(r), "건", {k: v for k, v in (r[0] if r else {}).items() if k in ("umdNm", "buildingUse", "landUse", "dealAmount", "buildingAr", "plottageAr", "dealYear", "dealMonth")})
        return None
    since = today() - datetime.timedelta(days=365)
    miss = Counter(a for (a, _), g in zip(jobs, got) if g is None)
    by, lost, prev = defaultdict(list), {a for a, n in miss.items() if n > 2}, {i["code"]: i for i in (old or {}).get("items", [])}
    for (area, _), g in zip(jobs, got):
        if area in lost or g is None:
            continue
        for r in g:
            amt, bld, plot = num(r.get("dealAmount")), num(r.get("buildingAr")), num(r.get("plottageAr"))
            try:
                day = datetime.date(int(r["dealYear"]), int(r["dealMonth"]), int(r["dealDay"]))
            except (KeyError, ValueError):
                continue
            # 해제된 거래와 지분만 판 거래는 뺀다
            if day < since or not amt or (r.get("cdealType") or "").strip() == "O" or "지분" in (r.get("shareDealingType") or ""):
                continue
            by[area].append({"d": day.isoformat(), "amt": amt, "bld": bld, "plot": plot, "dong": r.get("umdNm"), "land": r.get("landUse"),
                             "use": r.get("buildingUse"), "kind": r.get("buildingType")})
    items = []
    for a, name in areas.items():
        if a in lost:        # 세 달 이상 못 받은 지역은 지난번 값을 쓰고, 없으면 뺀다
            if a in prev:
                items.append(prev[a])
            continue
        t = by.get(a, [])
        whole = [x for x in t if x["kind"] != "집합" and x["plot"]]      # 땅까지 통째로 판 거래
        unit = [x["amt"] / x["plot"] for x in whole]
        big = max(t, key=lambda x: x["amt"], default=None)
        items.append({"code": a, "name": name, "n": len(t), "land_n": len(whole), **({"miss": miss[a]} if miss[a] else {}),
                      "land": round(statistics.median(unit), 1) if len(unit) >= 3 else None,      # 만원/㎡, 3건 미만이면 비움
                      "sum": round(sum(x["amt"] for x in t)),
                      "top": big and {k: big[k] for k in ("d", "amt", "dong", "bld", "plot", "use")}})
    if not any(i["n"] for i in items):
        raise ApiError("거래가 한 건도 없음")
    return {"from": since.isoformat(), "to": today().isoformat(), "items": items}


def smp(_, probe=False, old=None):
    have = dict((old or {}).get("days", []))
    want = [(today() - datetime.timedelta(days=i)).isoformat() for i in range(1, 3 if probe else 400)]
    todo = [d for d in want if d not in have][:2 if probe else SMP_DAYS]

    def one(day):
        got = rows(SMP, dataType="json", date=day.replace("-", ""))
        v = {int(num(r["hour"])): num(r.get("smp")) for r in got if "육지" in str(r.get("areaName")) and num(r.get("hour")) and str(r.get("date")) == day.replace("-", "")}
        v = [x for x in v.values() if x is not None]
        return round(sum(v) / len(v), 2) if len(v) == 24 else None

    for day in todo:
        try:
            v = one(day)
        except ApiError as e:
            if not have:
                raise
            print("  SMP 중단, 받은 날까지만 저장:", e)
            break
        if v is not None:
            have[day] = v
    if probe:
        print("  SMP:", {d: have.get(d) for d in todo})
        return None
    if not have:
        raise ApiError("계통한계가격을 받지 못함")
    keep = sorted(have.items())[-800:]
    return {"days": keep}


def zone(sites, probe=False, old=None):
    """대장에 적힌 지역지구 가운데 실제 용도지역만 골라 sites.json의 zone을 고친다."""
    todo = [s for s in sites if s.get("code") and not REAL.search(s.get("zone") or "")]
    todo = todo[:3] if probe else todo

    def one(s):
        a, b, bun, ji = s["code"].split("-")
        got = rows(ZONE, _type="json", sigunguCd=a, bjdongCd=b, bun=bun, ji=ji)
        mine = [r for r in got if str(r.get("mgmPmsrgstPk")) == s["id"]] or got
        mine.sort(key=lambda r: str(r.get("reprYn")) != "1")
        names = [str(r.get(k) or "").strip() for r in mine for k in ("jijiguCdNm", "etcJijigu")]
        return next((n for n in names if REAL.search(n)), None), names[:6]

    out = [z or (None, []) for z in many(one, todo)] if todo else []
    if probe:
        print("  용도지역:", [(s["name"], s["zone"], *z) for s, z in zip(todo, out)])
        return None
    n = 0
    for s, (z, _) in zip(todo, out):
        if z:
            s["zone"], n = z, n + 1
    print(f"  용도지역 {n}/{len(todo)}건 채움")
    if n:
        SITES.write_text("[\n" + ",\n".join(json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in sites) + "\n]\n", encoding="utf-8")
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--probe", action="store_true", help="몇 건만 불러 응답을 확인하고 파일은 안 바꾼다")
    ap.add_argument("kinds", nargs="*", default=[])
    a = ap.parse_args()
    fns = {"power": power, "trades": trades, "smp": smp, "zone": zone}
    sites = json.loads(SITES.read_text(encoding="utf-8"))
    data = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    ok = 0
    for k in a.kinds or fns:
        t0 = time.time()
        try:
            got = fns[k](sites, a.probe, data.get(k))
        except ApiError as e:
            print(f"  {k} 실패, 기존 값 유지: {e}")
            continue
        ok += 1
        print(f"  {k} {time.time() - t0:.0f}초")
        if got:
            data[k] = {"updated": today().isoformat(), **got}
            print(f"  {k} 저장: {len(got.get('items') or got.get('days'))}건")
    if not ok:
        sys.exit("모두 실패")
    if not a.probe:
        OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
