"""원본 두 파일 → data/schools.json, data/care.json. 원본은 1년에 한두 번 새로 받으면 된다.

  학교  공공데이터포털 15021148 전국초중등학교위치표준데이터(JSON, 위도 · 경도 포함)
  요양  공공데이터포털 15124763 국민건강보험공단 장기요양기관 시설별 현황(XLSX, 주소만 있음)
요양시설 좌표는 collectors/around.js가 SGIS 주소 변환으로 채운다. 이미 채운 좌표는 이름과 주소가 같으면 그대로 쓴다.
사용: python3 tools/build_places.py 학교.json 요양.xlsx
"""
import json, pathlib, re, sys
import openpyxl

DATA = pathlib.Path(__file__).resolve().parents[1] / "data"
KIND = {**dict.fromkeys(("A01", "A02", "A03", "A05", "AAA"), "노인요양시설"), **dict.fromkeys(("A04", "S41"), "노인요양공동생활가정"),
        **dict.fromkeys(("B03", "C03"), "주야간보호"), **dict.fromkeys(("B04", "C04"), "단기보호")}   # 방문요양 등 어르신이 머물지 않는 곳은 뺀다


def dump(path, head, rows):
    path.write_text("{" + head + ',"rows":[\n' + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n]}\n", encoding="utf-8")
    print(path.name, len(rows), "건")


def schools(src):
    d = json.loads(pathlib.Path(src).read_text(encoding="utf-8"))["rows"]
    out = []
    for r in d:
        if r["OPER_STTUS"] != "운영" or not r["LATITUDE"] or not r["LONGITUDE"]:
            continue
        out.append([r["SCHOOL_NM"], r["SCHOOL_SE"], r["FOND_TYPE"], round(float(r["LONGITUDE"]), 5), round(float(r["LATITUDE"]), 5)])
    dump(DATA / "schools.json", f'"asOf":"{max(r["REFERENCE_DATE"] for r in d)}"', sorted(out, key=lambda r: (r[3], r[4])))


def care(src):
    wb = openpyxl.load_workbook(src, read_only=True)
    kinds = {}
    for code, k, *_ in wb["입소인원"].iter_rows(values_only=True, min_row=2):
        if k in KIND:
            kinds.setdefault(code, set()).add(KIND[k])
    path = DATA / "care.json"
    old = {(r[0], r[2]): r[4:] for r in json.loads(path.read_text(encoding="utf-8"))["rows"]} if path.exists() else {}
    out = {}
    for code, name, *_, addr in (r[:10] for r in wb["일반현황"].iter_rows(values_only=True, min_row=2)):
        if code not in kinds or not addr:
            continue
        addr = re.sub(r"\s+", " ", re.split(r"[,(]", addr)[0]).strip()       # 동 · 층 · 괄호 안 법정동은 주소 변환에 방해가 된다
        m = re.match(r".*?\S(?:로|길)\s+(?:지하\s*)?\d+(?:-\d+)?", addr)
        addr = m[0] if m else addr
        w = addr.split() + ["", "", ""]
        sgg = w[0] if w[0].startswith("세종") else " ".join(w[:3] if w[1].endswith("시") and w[2].endswith("구") else w[:2])
        order = ["노인요양시설", "노인요양공동생활가정", "주야간보호", "단기보호"]
        out[(name, addr)] = [name, " · ".join(sorted(kinds[code], key=order.index)), addr, sgg, *old.get((name, addr), [None, None])]
    dump(path, '"asOf":"2026-06-10"', sorted(out.values(), key=lambda r: (r[3], r[0])))


if __name__ == "__main__":
    schools(sys.argv[1])
    care(sys.argv[2])
