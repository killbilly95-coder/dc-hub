"""건축물대장 표제부를 법정동 단위로 훑어 도로명 주소로 건물을 찾는다(파일은 바꾸지 않음)."""
import sys
from concurrent.futures import ThreadPoolExecutor
import permits as p
p.BASE = "https://apis.data.go.kr/1613000/BldRgstHubService"
JOBS = [("26350", "10500", ("센텀7로 32",), ("디지털엣지", "세종텔레콤", "온세")), ("41465", "10300", ("용구대로2771번길 85",), ("온세", "세종텔레콤")),
        ("41135", "10900", ("판교로255번길 46", "판교로255번길 38", "판교로255번길 40", "판교로255번길 42"), ("SK", "에스케이"))]
KEYS = ["platPlc", "newPlatPlc", "bldNm", "dongNm", "regstrKindCdNm", "mainAtchGbCdNm", "mainPurpsCdNm", "etcPurps", "platArea", "totArea", "grndFlrCnt", "ugrndFlrCnt", "pmsDay", "stcnsDay", "useAprDay"]
s, b, road, names = JOBS[int(sys.argv[1])]
for op in ("getBrTitleInfo", "getBrRecapTitleInfo"):
    try:
        first, total = p.call(op, pageNo=1, sigunguCd=s, bjdongCd=b)
        with ThreadPoolExecutor(4) as ex:
            rest = list(ex.map(lambda n: p.call(op, pageNo=n, sigunguCd=s, bjdongCd=b)[0], range(2, -(-total // 100) + 1)))
    except p.ApiError as e:
        print("##", s, b, op, "오류", str(e)[:250]); continue
    rows = first + [r for x in rest for r in x]
    print("##", s, b, op, len(rows), "/", total)
    for r in rows:
        a = str(r.get("newPlatPlc") or ""); n = f"{r.get('bldNm') or ''}{r.get('dongNm') or ''}"
        if any((a + " ").replace("(", " (").split(x)[1:2] and a.split(x)[1][:1] in ("", " ") for x in road) or any(k in n for k in names):
            print("  ", {k: r[k] for k in KEYS if str(r.get(k) or "").strip() not in ("", "0")})
