"""최근 데이터센터 기사 → data/meta.json. --sites를 주면 사업장별 관련 기사도 → data/sites.json.

Google 뉴스 RSS(키 필요 없음)를 쓴다. 제목에 '데이터센터'가 있는 기사만, 같은 제목은 한 번만 싣는다.
기사가 20건도 안 모이면 파일을 바꾸지 않고 멈춘다.
"""
import argparse, json, pathlib, re, sys, time, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

ROOT = pathlib.Path(__file__).resolve().parents[1]
SITES, META = ROOT / "data" / "sites.json", ROOT / "data" / "meta.json"
QUERIES = ["데이터센터 건축허가 OR 인허가", "데이터센터 착공", "데이터센터 준공", "AI 데이터센터 전력", "데이터센터 수전 MW"]
STOP = {"데이터센터", "센터", "신축", "공사", "증축", "대수선", "용도변경", "주식회사", "㈜"}

NOTICE = set()


def rss(q):
    url = "https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": q, "hl": "ko", "gl": "KR", "ceid": "KR:ko"})
    req = urllib.request.Request(url, headers={"User-Agent": "dc-hub-collector"})
    with urllib.request.urlopen(req, timeout=30) as r:
        root = ET.fromstring(r.read())
    NOTICE.add(root.findtext("channel/copyright") or "")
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
    ap = argparse.ArgumentParser()
    ap.add_argument("--sites", action="store_true", help="사업장별 기사도 찾는다. 다른 사업장 기사가 섞일 수 있어 사람이 확인할 때만 쓴다")
    a = ap.parse_args()
    pool = {}
    for q in QUERIES:
        for n in rss(q):
            if "데이터센터" in n["t"].replace(" ", "") and n["d"]:
                pool.setdefault(re.sub(r"\W", "", n["t"]), n)
        time.sleep(1)
    if len(pool) < 20:
        sys.exit(f"중단(파일 안 바꿈): 기사가 {len(pool)}건뿐이라 응답이 잘못됐을 수 있음")
    if a.sites:
        site_news()
    meta = json.loads(META.read_text(encoding="utf-8"))
    meta["news"] = sorted(pool.values(), key=lambda n: n["d"], reverse=True)[:80]
    META.write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("최근 기사", len(meta["news"]), "건:", meta["news"][-1]["d"], "~", meta["news"][0]["d"])
    print("RSS 이용 조건:", NOTICE)
    for n in meta["news"][:12]:
        print("  ", n["d"], n["o"], "|", n["t"])


def site_news():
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


if __name__ == "__main__":
    main()
