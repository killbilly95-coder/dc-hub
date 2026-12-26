"""공사 중인 사업장의 건축물대장과 인허가 대장을 나란히 찍는다(파일은 바꾸지 않음)."""
import json, sys
import permits as p
IDS = ["1124100293594", "1116100400254", "1182100098362"]
_OLD = ["1000000000000000436322", "1000000000000000406481", "1000000000000000229306", "1000000000000000205388", "1124100293594", "1116100400254", "1182100098362"]
KEYS = ["platPlc", "newPlatPlc", "bldNm", "dongNm", "regstrKindCdNm", "mainPurpsCdNm", "etcPurps", "platArea", "totArea", "archGbCdNm"]
n = int(sys.argv[1])
i = IDS[n // 3]
s = next(x for x in json.load(open("data/sites.json")) if x["id"] == i)
a = p.split(s["code"])
print("##", s["name"], a)
for svc, op in [(("BldRgstHubService", "getBrTitleInfo"), ("BldRgstHubService", "getBrRecapTitleInfo"), ("ArchPmsHubService", "getApBasisOulnInfo"))[n % 3]]:
    p.BASE = "https://apis.data.go.kr/1613000/" + svc
    try:
        rows = p.paged(op, **a)
    except p.ApiError as e:
        print("##", op, "오류", str(e)[:200]); continue
    big = [r for r in rows if float(r.get("totArea") or 0) > 3000 or str(r.get("mgmPmsrgstPk")) == i]
    print("##", op, len(rows), "건, 3천㎡ 넘는 것", len(big))
    for r in big[:12]:
        print("   {", "★" if str(r.get("mgmPmsrgstPk")) == i else "", {k: v for k, v in r.items() if (k in KEYS or "Day" in k) and str(v or "").strip() not in ("", "0")})
