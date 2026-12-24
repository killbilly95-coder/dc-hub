"""데이터센터 리포트 목록 → data/reports.json. 제목 · 발행처 · 발행일 · 원문 링크만 모으고 파일은 받지 않는다.

자동 확인: 쿠시먼앤드웨이크필드. 세빌스는 GitHub 서버에서 403이라 다른 컴퓨터에서 돌릴 때만 된다. CBRE는 자동 접속을 받지 않아 data/reports.json에 직접 적는다.
한 곳이 실패해도 멈추지 않고, 실패한 곳은 기존 목록을 그대로 둔다.
"""
import datetime, html, json, pathlib, re, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "reports.json"
WORD = re.compile(r"데이터\s*센터|data\s*cent(er|re)", re.I)
SAVILLS = "https://www.savills.co.kr"
CUSHMAN = "https://www.cushmanwakefield.com/ko-kr/south-korea/insights/seoul-data-center-marketbeat-report"


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "dc-hub-collector"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def text(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def safe(url, *hosts):
    """https 주소이고 발행처 도메인일 때만 쓴다."""
    u = urllib.parse.urlsplit(html.unescape(url).replace("http://", "https://", 1))
    ok = u.scheme == "https" and any(u.hostname == h or (u.hostname or "").endswith("." + h) for h in hosts)
    return urllib.parse.urlunsplit(u) if ok else None


def savills():
    q = urllib.parse.urlencode({"rc": "Korea", "f": "date", "q": "데이터센터", "page": 1})
    page = get(f"{SAVILLS}/insight-and-opinion/research.aspx?{q}")
    out = []
    for card in re.findall(r"<article\b.*?</article>", page, re.S):
        title = re.search(r"<h3\b.*?</h3>", card, re.S)
        date = re.search(r'datetime="(\d{4}-\d{2}-\d{2})"', card)
        pdf = re.search(r'href="(https?://pdf\.savills\.asia/[^"]+\.pdf)"', card)
        if not (title and date and pdf and WORD.search(text(title[0]))):
            continue
        link = re.search(r'href="([^"]+)"', title[0])
        pdf = safe(pdf[1], "savills.asia")
        page_url = safe(urllib.parse.urljoin(SAVILLS, link[1]), "savills.co.kr", "savills.asia") if link else None
        out.append({"t": text(title[0]), "p": "세빌스", "d": date[1], "u": page_url or pdf, "f": pdf})
    return out


def cushman():
    page = get(CUSHMAN)
    pub = re.search(r'"datePublished"[^0-9]{0,6}(\d{4}-\d{2}-\d{2})', page)
    out = []
    for m in re.finditer(r'<a\b[^>]*href="(https://assets\.cushmanwakefield\.com/[^"]+\.pdf[^"]*)"[^>]*>(.*?)</a>', page, re.S):
        path = urllib.parse.urlsplit(html.unescape(m[1])).path.lower()
        if "data-center" not in path:
            continue
        half = re.search(r"([12])h-(20\d\d)|(20\d\d)-h([12])", path)
        if not half:
            continue
        year, h = (half[2], half[1]) if half[1] else (half[3], half[4])
        now = "보고서 다운로드" in text(m[2])
        out.append({"t": f"서울 데이터센터 시장 보고서 {year}년 {'상' if h == '1' else '하'}반기", "p": "쿠시먼앤드웨이크필드",
                    "d": pub[1] if now and pub else None, "per": f"{year}-{'06' if h == '1' else '12'}", "u": CUSHMAN, "f": safe(m[1], "cushmanwakefield.com")})
    return out


def main():
    data = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {"checked": {}, "items": []}
    today = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=9)).date().isoformat()
    first = not data["items"]
    key = lambda r: (r["p"], r["t"])
    have = {key(r): r for r in data["items"]}
    for name, fn in (("세빌스", savills), ("쿠시먼앤드웨이크필드", cushman)):
        try:
            got = fn()
            if not got:
                raise ValueError("데이터센터 리포트를 찾지 못함(페이지 구조가 바뀌었을 수 있음)")
        except Exception as e:
            print(f"  {name} 실패, 기존 목록 유지: {type(e).__name__} {e}")
            continue
        for r in got:
            old = have.get(key(r))
            if old is None:
                have[key(r)] = r if first else {**r, "seen": today}
                print("  새로 넣음:", r["p"], r["t"], r["d"])
            else:
                old.update({k: v for k, v in r.items() if v and not (k == "d" and old.get("d"))})
        data["checked"][name] = today
        print(f"  {name} {len(got)}건 확인")
    data["items"] = sorted(have.values(), key=lambda r: r["d"] or r.get("per") or "", reverse=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("리포트", len(data["items"]), "건")


if __name__ == "__main__":
    main()
