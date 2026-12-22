"""사업장별 관련 기사 + 최근 데이터센터 기사 → data/sites.json, data/meta.json (아직 실제로 돌려 보지 않음).

Google 뉴스 RSS(키 필요 없음)를 쓴다.
  - 사업장: "<건물명 핵심어> <시군구> 데이터센터"로 검색해, 제목에 '데이터센터'와
    이름 또는 지역이 함께 나오는 기사만 붙인다(확신 없으면 비워 둔다)
  - 최근 기사: 고정 검색어 몇 개로 받아 meta.json의 news를 새로 쓴다
사용: python3 collectors/news.py
"""
import json, pathlib, re, time, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

ROOT = pathlib.Path(__file__).resolve().parents[1]
SITES, META = ROOT / "data" / "sites.json", ROOT / "data" / "meta.json"
QUERIES = ["데이터센터 건축허가 OR 인허가", "데이터센터 착공", "데이터센터 준공", "AI 데이터센터 전력", "데이터센터 수전 MW"]
STOP = {"데이터센터", "센터", "신축", "공사", "증축", "대수선", "용도변경", "주식회사", "㈜"}


def rss(q):
    url = "https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": q, "hl": "ko", "gl": "KR", "ceid": "KR:ko"})
    req = urllib.request.Request(url, headers={"User-Agent": "dc-hub-collector"})
    with urllib.request.urlopen(req, timeout=30) as r:
        root = ET.fromstring(r.read())
    out = []
    for it in root.iter("item"):
        t = it.findtext("title") or ""
        src = it.findtext("source") or ""
        t = re.sub(rf"\s+-\s+{re.escape(src)}$", "", t) if src else t
        try:
            d = parsedate_to_datetime(it.findtext("pubDate")).strftime("%Y-%m-%d %H:%M")
        except Exception:
            d = ""
        out.append({"t": t, "u": it.findtext("link"), "d": d, "o": src})
    return out


def tokens(name):
    return [w for w in re.split(r"[\s()·,\-]+", name) if len(w) >= 2 and w not in STOP and not re.fullmatch(r"[\d\-]+", w)]


def main():
    sites = json.loads(SITES.read_text(encoding="utf-8"))
    for s in sites:
        toks = tokens(s["name"])
        place = s["sgg"].split()[0] if s.get("sgg") else ""
        if not toks and not place:
            continue
        try:
            items = rss(f"{' '.join(toks[:2])} {place} 데이터센터")
        except Exception as e:
            print("  건너뜀", s["name"], e)
            continue
        keep = [n for n in items if "데이터센터" in n["t"] and (any(t in n["t"] for t in toks) or (place and place[:2] in n["t"]))]
        seen = {n["u"] for n in s.get("news", [])}
        s["news"] = (s.get("news", []) + [n for n in keep if n["u"] not in seen])[:6]
        time.sleep(1)
    SITES.write_text("[\n" + ",\n".join(json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in sites) + "\n]\n", encoding="utf-8")

    meta = json.loads(META.read_text(encoding="utf-8"))
    pool = {}
    for q in QUERIES:
        for n in rss(q):
            pool.setdefault(n["u"], n)
        time.sleep(1)
    meta["news"] = sorted(pool.values(), key=lambda n: n["d"], reverse=True)[:80]
    META.write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("기사 갱신 완료:", len(meta["news"]), "건")


if __name__ == "__main__":
    main()
