"""주간 변동 알림: 이번 실행에서 새로 확인된 허가 · 착공 · 준공을 GitHub 이슈로 올린다.

이슈를 저장소 주인에게 배정하므로 GitHub이 메일을 보낸다(메일 주소나 비밀번호를 따로 저장하지 않는다).
  - 새 변동이 없으면 이슈를 만들지 않는다. 인허가 받기나 배포가 실패했으면 변동이 없어도 만든다.
  - 저장소가 공개라 이슈도 공개된다. 사이트에 이미 있는 값만 쓴다.
사용: python3 collectors/notify.py --before 이전_changes.json [--collect 결과] [--extra 결과] [--deploy 결과] [--test] [--dry]
"""
import argparse, json, os, pathlib, re, subprocess, time

ROOT = pathlib.Path(__file__).resolve().parents[1]
KINDS = (("done", "준공"), ("start", "착공"), ("permit", "허가"))   # 한 사업장에 여러 개면 가장 뒤 단계로 묶는다
MAX = 40   # 묶음마다 이만큼만 적는다


def load(p):
    return json.loads(pathlib.Path(p).read_text(encoding="utf-8"))


def new_items(before, after):
    old = {tuple(i) for r in before["runs"] for i in r["items"]}
    return [i for r in after["runs"] for i in r["items"] if tuple(i) not in old]


def esc(s):
    """대장에 적힌 이름이 링크 · 태그 · 다른 사람 호출로 바뀌지 않게 한다."""
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    return re.sub(r"([\\`*_\[\]<>#|~])", r"\\\1", s).replace("@", "@\u200b")


def cap(s):
    if s.get("capMw") is not None:
        return f"{s['capMw']:g}MW"
    return f"IT {s['capIt']:g}MW" if s.get("capIt") is not None else "용량 미확인"


def group(items, sites):
    by, got = {s["id"]: s for s in sites}, {}
    for sid, k, day in items:
        if sid in by:
            got.setdefault(sid, {})[k] = day
    out = {k: [] for k, _ in KINDS}
    for sid, d in got.items():
        out[next(k for k, _ in KINDS if k in d)].append((by[sid], d))
    for k in out:
        out[k].sort(key=lambda x: x[1][k], reverse=True)
    return out


def body(groups, fails, extra_bad, url, run):
    out = []
    if fails:
        out += [f"**실패:** {', '.join(fails)}. 기존 데이터는 그대로입니다. [실행 기록]({run})", ""]
    for k, name in KINDS:
        rows = groups[k]
        if not rows:
            continue
        out.append(f"### {name} {len(rows)}곳")
        for s, d in rows[:MAX]:
            days = " · ".join(f"{n} {d[x]}" for x, n in reversed(KINDS) if x in d)
            area = f"{s['area']:,.0f}㎡" if s.get("area") else "연면적 미확인"
            out.append(f"- **{esc(s['name'])}** ({esc(s.get('kind'))}, {esc(s.get('region'))})\n  {esc(s.get('addr'))}\n  {days} · {area} · {cap(s)}")
        if len(rows) > MAX:
            out.append(f"- 그 밖에 {len(rows) - MAX}곳은 사이트에서 확인")
        out.append("")
    if extra_bad:
        out += [f"참고: 주변 시설 · 시장 데이터 일부를 받지 못해 기존 값을 두었습니다. [실행 기록]({run})", ""]
    out.append(f"[사이트 열기]({url}) · 자료: 국토교통부 건축인허가. 날짜는 대장에 적힌 날이라 이번 주보다 이를 수 있습니다.")
    return "\n".join(out)


def title(groups, fails, day):
    n = [f"{name} {len(groups[k])}곳" for k, name in reversed(KINDS) if groups[k]]
    return f"[주간 변동] {day} " + " · ".join(n + (["갱신 실패"] if fails else []))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--before")
    for x in ("collect", "extra", "deploy"):
        ap.add_argument("--" + x, default="success")
    ap.add_argument("--test", action="store_true", help="최근 허가 2곳으로 시험 알림을 보낸다")
    ap.add_argument("--dry", action="store_true", help="보내지 않고 내용만 보여 준다")
    a = ap.parse_args()
    sites, repo = load(ROOT / "data/sites.json"), os.environ.get("GITHUB_REPOSITORY", "owner/repo")
    owner, name = repo.split("/")
    run = f"https://github.com/{repo}/actions/runs/{os.environ.get('GITHUB_RUN_ID', '')}"
    ok = ("success", "skipped")
    if a.test:
        items = [[s["id"], "permit", s["permit"]] for s in sorted(sites, key=lambda s: s.get("permit") or "")[-2:]]
        fails = []
    else:
        items = new_items(load(a.before), load(ROOT / "data/changes.json"))
        fails = [n for r, n in ((a.collect, "인허가 받기"), (a.deploy, "사이트 배포")) if r not in ok]
    g = group(items, sites)
    if not any(g.values()) and not fails:
        print("새 변동 없음, 알림을 보내지 않음")
        return
    day = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 9 * 3600))
    t = title(g, fails, day)
    b = body(g, fails, a.extra not in ok, f"https://{owner}.github.io/{name}/", run)
    if a.test:
        t, b = t.replace("[주간 변동]", "[시험] 주간 변동"), "**시험으로 보낸 알림입니다.** 아래는 새 변동이 아니라 가장 최근 허가 2곳입니다.\n\n" + b
    if a.dry:
        print(t + "\n\n" + b)
        return
    subprocess.run(["gh", "issue", "create", "--repo", repo, "--title", t, "--body-file", "-", "--assignee", owner], input=b, text=True, check=True)


if __name__ == "__main__":
    main()
