"""건축물대장에서 지번 · 용도 · 면적으로 건물을 찾는다(파일은 바꾸지 않음)."""
import sys
import permits as p
KEYS = ["platPlc", "newPlatPlc", "bldNm", "dongNm", "regstrKindCdNm", "mainAtchGbCdNm", "mainPurpsCdNm", "etcPurps", "platArea", "totArea", "grndFlrCnt", "ugrndFlrCnt", "archGbCdNm", "pmsDay", "stcnsDay", "archPmsDay", "realStcnsDay", "useAprDay"]
show = lambda r: print("  ", {k: r[k] for k in KEYS if str(r.get(k) or "").strip() not in ("", "0")})
def q(svc, op, keep=lambda r: True, **a):
    p.BASE = "https://apis.data.go.kr/1613000/" + svc
    try:
        rows = p.paged(op, **a)
    except p.ApiError as e:
        print("##", a, op, "오류", str(e)[:200]); return
    print("##", a, op, len(rows)); [show(r) for r in rows if keep(r)]
n = sys.argv[1]
if n == "0":
    a = dict(sigunguCd="11530", bjdongCd="10200", bun="0197", ji="0012")
    q("BldRgstHubService", "getBrTitleInfo", **a); q("ArchPmsHubService", "getApBasisOulnInfo", **a)
if n == "1":
    q("BldRgstHubService", "getBrTitleInfo", lambda r: "통신" in str(r.get("mainPurpsCdNm")) + str(r.get("etcPurps")) or 8000 < float(r.get("totArea") or 0) < 9500 or "325-23" in str(r.get("platPlc")) or "2771번길 85" in str(r.get("newPlatPlc")), sigunguCd="41465", bjdongCd="10300")
if n == "2":
    for g in "012":
        a = dict(sigunguCd="26350", bjdongCd="10500", platGbCd=g, bun="1453")
        q("BldRgstHubService", "getBrTitleInfo", **a); q("BldRgstHubService", "getBrBasisOulnInfo", **a)
