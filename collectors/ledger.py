"""건축물대장에서 지번별 사용승인일을 읽어 화면에 찍는다(파일은 바꾸지 않음)."""
import sys
import permits as p
LOTS = {"역삼동 646": ("11680", "10100", "0646", "0000"), "역삼동 646-1": ("11680", "10100", "0646", "0001"),
        "우동 1453": ("26350", "10500", "1453", "0000"), "동천동 325-230": ("41465", "10300", "0325", "0230"),
        "야탑동 343-1": ("41135", "10700", "0343", "0001"), "삼평동 612-4": ("41135", "10900", "0612", "0004"), "삼평동 612": ("41135", "10900", "0612", "0000")}
HUB = "https://apis.data.go.kr/1613000/"
KEYS = ["platPlc", "newPlatPlc", "bldNm", "dongNm", "regstrKindCdNm", "mainAtchGbCdNm", "mainPurpsCdNm", "etcPurps", "platArea", "totArea", "grndFlrCnt", "ugrndFlrCnt", "archGbCdNm", "pmsDay", "archPmsDay", "stcnsDay", "realStcnsDay", "useAprDay"]
for name, (s, b, bun, ji) in list(LOTS.items())[int(sys.argv[1])::7]:
    for svc, op in (("BldRgstHubService", "getBrRecapTitleInfo"), ("BldRgstHubService", "getBrTitleInfo"), ("ArchPmsHubService", "getApBasisOulnInfo")):
        p.BASE = HUB + svc
        try:
            rows = p.paged(op, sigunguCd=s, bjdongCd=b, bun=bun, ji=ji)
        except p.ApiError as e:
            print("##", name, op, "오류", str(e)[:250]); continue
        print("##", name, op, len(rows), "건")
        for r in rows:
            print("  ", {k: r[k] for k in KEYS if str(r.get(k) or "").strip() not in ("", "0")})
