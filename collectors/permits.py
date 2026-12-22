"""건축HUB 건축인허가정보 → data/sites.json 갱신 (아직 실제 API로 돌려 보지 않음).

하는 일
  1) 법정동코드 목록(시군구 5자리 + 법정동 5자리)을 돌며 인허가 기본개요를 받는다
  2) 주용도가 '방송통신시설'인 건만 남기고 층별개요를 받아 '데이터센터' 층이 있는지 본다
  3) 기존 sites.json과 관리번호(id)로 합친다: 대장 값(날짜·면적·단계)은 새 값으로,
     사람이 확인한 값(용량·기사·메모)은 그대로 둔다

필요한 것
  - 환경변수 DATA_GO_KR_KEY : 공공데이터포털 인증키(일반 인증키, 디코딩 값)
  - 법정동코드 CSV          : 행정안전부 법정동코드 전체자료(코드,이름,폐지여부) → seed/bjdong.csv

확인 필요(TBD)
  - 서비스 경로와 오퍼레이션 이름: 아래 BASE · OPS는 2024 개편 이후 명칭으로 적었다.
    공공데이터포털 '국토교통부_건축HUB_건축인허가정보 서비스' 상세 화면의 요청주소와 맞춰 볼 것.
  - 응답 항목 이름(archPmsDay 등)도 같은 화면의 출력결과 표와 대조.

사용
  python3 collectors/permits.py --since 20200101 --sido 41      # 경기만
  python3 collectors/permits.py --since 20200101                 # 전국(수 시간 걸림)
"""
import argparse, csv, json, os, pathlib, sys, time, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
SITES = ROOT / "data" / "sites.json"
BJDONG = ROOT / "seed" / "bjdong.csv"
BASE = "https://apis.data.go.kr/1613000/ArchPmsHubService"        # TBD: 요청주소 확인
OPS = {"basis": "getApBasisOulnInfo", "floor": "getApFlrOulnInfo"}  # TBD: 오퍼레이션 이름 확인
SIDO = {"11": "서울", "26": "부산", "27": "대구", "28": "인천", "29": "전남광주", "30": "대전", "31": "울산",
        "36": "세종", "41": "경기", "42": "강원", "51": "강원", "43": "충북", "44": "충남", "45": "전북", "52": "전북",
        "46": "전남광주", "47": "경북", "48": "경남", "50": "제주"}
CAPITAL = {"서울", "인천", "경기"}


def call(op, **params):
    key = os.environ.get("DATA_GO_KR_KEY")
    if not key:
        sys.exit("DATA_GO_KR_KEY 환경변수가 없습니다.")
    q = urllib.parse.urlencode({"serviceKey": key, "_type": "json", "numOfRows": 100, **params})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(f"{BASE}/{OPS[op]}?{q}", timeout=30) as r:
                body = json.loads(r.read().decode("utf-8"))
            items = body["response"]["body"].get("items") or {}
            items = items.get("item", []) if isinstance(items, dict) else []
            return items if isinstance(items, list) else [items]
        except Exception as e:  # 네트워크 · 한도 초과는 잠깐 쉬고 다시
            print("  재시도", attempt + 1, op, params.get("sigunguCd"), params.get("bjdongCd"), e, file=sys.stderr)
            time.sleep(2 * (attempt + 1))
    return []


def paged(op, **params):
    out, page = [], 1
    while True:
        items = call(op, pageNo=page, **params)
        out += items
        if len(items) < 100:
            return out
        page += 1


def d8(v):
    v = str(v or "").strip()
    return f"{v[:4]}-{v[4:6]}-{v[6:8]}" if len(v) == 8 and v.isdigit() else None


def stage(start, done):
    return "준공" if done else "공사 중" if start else "착공 전"


def bjdong_codes(sido):
    with open(BJDONG, encoding="utf-8-sig") as f:
        for row in csv.reader(f):
            code, name, status = row[0], row[1], row[2] if len(row) > 2 else "존재"
            if len(code) != 10 or status.strip() != "존재" or code.endswith("00000"):
                continue
            if sido and not code.startswith(sido):
                continue
            yield code[:5], code[5:], name


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--since", default="20200101", help="이 날짜 이후 허가만(YYYYMMDD)")
    ap.add_argument("--sido", default="", help="시도 코드 앞 2자리(예: 41)")
    a = ap.parse_args()

    old = {s["id"]: s for s in json.loads(SITES.read_text(encoding="utf-8"))}
    found = 0
    for sgg, bjd, name in bjdong_codes(a.sido):
        for b in paged("basis", sigunguCd=sgg, bjdongCd=bjd):
            if (b.get("mainPurpsCdNm") or "").strip() != "방송통신시설":
                continue
            if (str(b.get("archPmsDay") or "") or "0") < a.since:
                continue
            pk = str(b.get("mgmPmsrgstPk"))
            floors = paged("floor", sigunguCd=sgg, bjdongCd=bjd, mgmPmsrgstPk=pk)
            dc = [f for f in floors if "데이터센터" in f"{f.get('flrPurpsCdNm', '')}{f.get('etcPurps', '')}"]
            if not dc:
                continue
            found += 1
            sido = SIDO.get(sgg[:2], sgg[:2])
            parts = name.split()
            start, done = d8(b.get("realStcnsDay")), d8(b.get("useAprDay"))
            rec = old.get(pk, {"capSrc": [], "news": [], "lon": None, "lat": None})
            rec.update({
                "id": pk, "name": (b.get("bldNm") or "").strip() or f"{' '.join(parts[2:])} {b.get('bun', '')}-{b.get('ji', '')}",
                "kind": (b.get("archGbCdNm") or "신축").strip(),
                "sido": sido, "sgg": " ".join(parts[1:2]) if len(parts) > 1 else "", "dong": " ".join(parts[2:]),
                "addr": (b.get("platPlc") or "").strip(), "region": "수도권" if sido in CAPITAL else "비수도권",
                "area": b.get("totArea"), "dcArea": round(sum(float(f.get("area") or 0) for f in dc)),
                "plot": b.get("platArea"), "far": b.get("vlRat"),
                "permit": d8(b.get("archPmsDay")), "start": start, "done": done, "stage": stage(start, done),
            })
            old[pk] = rec
            print("  +", sido, rec["name"], rec["permit"], rec["stage"])
    rows = sorted(old.values(), key=lambda s: s.get("permit") or "", reverse=True)
    SITES.write_text("[\n" + ",\n".join(json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in rows) + "\n]\n", encoding="utf-8")
    print(f"데이터센터 인허가 {found}건 확인 · sites.json {len(rows)}건")
    print("새 건은 좌표(lon/lat)가 비어 지도에 안 뜹니다 — README의 '좌표 채우기' 참고.")


if __name__ == "__main__":
    main()
