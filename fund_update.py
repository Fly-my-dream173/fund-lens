"""Check E Fund periodic reports in the read-only job. Merge JSON in a clean job."""
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sys
from datetime import date, datetime, timedelta, timezone
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, build_opener

import fund_feed
import fund_parser

ROOT = Path(__file__).resolve().parent
START = date(2026, 10, 28)  # The initial archive ends with the Oct 27 releases.
MARK = "window.FUND_SNAPSHOTS = "
ONE_DAY = timedelta(days=1)


def today_cn():
    return datetime.now(timezone(timedelta(hours=8))).date()


def read_archive(root):
    text = (root / "data.js").read_text("utf-8")
    header, payload = text.split(MARK, 1)
    data = json.loads(payload.split(";\nwindow.FUND_DATA = ", 1)[0])
    funds = {f["code"]: f for f in data["2026-09-30"]["funds"]}
    if not funds or not all(s["funds"] for s in data.values()):
        raise ValueError("Empty archive or period")
    return header, data, funds


def submitted(f):
    return date.fromisoformat(f.get("published") or f["source"].split("/bulletin/")[1][:8])


def report_id(r):
    return r["asOf"] + "-" + r["kind"]


def period_name(r):
    return r["asOf"][:4] + fund_parser._PERIODS[r["kind"]][1][:-2]


def known(data, r):
    key = report_id(r)
    # Keep the original keys for the three pre-automation periods.
    if r["asOf"] in data and data[r["asOf"]]["full"] == (r["kind"] in ("mid", "annual")):
        key = r["asOf"]
    old = next((f for f in data.get(key, {}).get("funds", []) if f["code"] == r["code"]), None)
    return key, old


def needs_update(data, r):
    _, old = known(data, r)
    if old is None:
        return r["asOf"] > "2026-09-30"
    day = date.fromisoformat(r["published"])
    return day > submitted(old) or (day == submitted(old) and old["source"].split("#")[0] != r["url"])


def fetch(url):
    if not re.fullmatch(r"https://cdn\.efunds\.com\.cn/owch/data/bulletin/[0-9]{8}/"
                        r"[\u4e00-\u9fffA-Za-z0-9 （）()、－\-]+\.pdf", url):
        raise ValueError("Invalid PDF URL")
    req = Request(quote(url, safe=":/"), headers={"User-Agent": "Mozilla/5.0 (compatible; FundLens/1.0)"})
    for attempt in range(3):
        try:
            with build_opener(fund_feed._NoRedirect).open(req, timeout=35) as response:
                if response.status != 200:
                    raise ValueError("Unexpected status")
                return response.read(20_000_001)
        except (URLError, TimeoutError) as exc:
            if attempt == 2 or isinstance(exc, HTTPError) and exc.code not in (502, 503, 504):
                raise
            sleep(2 ** (attempt + 1))


def output(name, value):
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
            print(f"{name}={value}", file=out)


def checkpoint(root):
    path = root / "_sync.json"
    return date.fromisoformat(json.loads(path.read_text("utf-8"))["through"]) if path.exists() else START - ONE_DAY


def collect(root, today, verify=False):
    _, data, funds = read_archive(root)
    through = checkpoint(root)
    if through > today:
        raise ValueError("Unexpected future checkpoint")
    # Recheck recently dated announcements, including those posted after the daily run.
    since = max(START, through - timedelta(days=6))
    reports = fund_feed.discover(list(funds.values()), since, today)
    if verify:
        first = funds["159915"]
        day = submitted(first)
        sample = next(r for r in fund_feed.discover([first], day, day)
                      if r["kind"] == "q3" and r["asOf"] == "2026-09-30")
        parsed = fund_parser.parse(first, sample, fetch(sample["url"]))
        if parsed != {k: v for k, v in first.items() if k != "published"}:
            raise ValueError("Reference report does not match archive")
        print("Verified original 159915 quarterly PDF against archive")
    changes = []
    errors = 0
    boundary = today - ONE_DAY
    for r in reports:
        if not needs_update(data, r):
            continue
        try:
            sleep(0.5)
            result = fund_parser.parse(funds[r["code"]], r, fetch(r["url"]))
        except Exception as exc:
            errors += 1
            boundary = min(boundary, date.fromisoformat(r["published"]) - ONE_DAY)
            print(f"::warning::{r['code']} {report_id(r)} excluded: {type(exc).__name__}")
            continue
        changes.append([r, result])
    msg = (f"易方达 · {len(funds)} 只基金 · 公告区间 {since} 至 {today} · "
           f"匹配 {len(reports)} 份 · 新增或修订 {len(changes)} 份 · 未通过 {errors} 份")
    print(msg, flush=True)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as out:
            print(msg, file=out)
    if errors and not changes:
        raise ValueError("Unable to validate new disclosures. Archive left untouched.")
    if not changes and boundary - through < timedelta(days=28):
        return None
    return {"through": max(boundary, through).isoformat(), "changes": changes}


def validate(funds, r, f, today):
    """Only admit expected, typed data from the isolated PDF reader."""
    ref = funds[r["code"]]
    suffix, _, _ = fund_parser._PERIODS[r["kind"]]
    end, day = date.fromisoformat(r["asOf"]), date.fromisoformat(r["published"])
    if (end.isoformat() != r["asOf"] or day.isoformat() != r["published"] or
            not end.isoformat().endswith(suffix) or not end < day <= today or day < START):
        raise ValueError("Invalid date")
    title = ref["fullName"] + period_name(r) + "报告"
    if fund_feed._pdf_url(r["url"], title, day) != r["url"]:
        raise ValueError("Unexpected URL")
    if set(f) != {"code","name","fullName","shortName","source","sourcePage","industries","holdings"}:
        raise ValueError("Invalid fields")
    if any(f[key] != ref[key] for key in ("code", "name", "fullName", "shortName")):
        raise ValueError("Fund identity mismatch")
    if not (re.fullmatch(re.escape(r["url"]) + r"#page=[0-9]{1,3}", f["source"]) and
            re.fullmatch(r"第 [0-9]{1,3}(?:–[0-9]{1,3})? 页 · (?:5\.3\.1|7\.3|8\.3)", f["sourcePage"])):
        raise ValueError("Invalid citation")
    for key in ("holdings", "industries"):
        if not isinstance(f[key], list) or not 0 < len(f[key]) <= 10000:
            raise ValueError("Invalid table")
        for row in f[key]:
            if key == "holdings":
                if (set(row) != {"name", "weight", "rank", "code"} or
                        type(row["rank"]) is not int or not 1 <= row["rank"] <= 10000 or
                        not re.fullmatch("[0-9]{5,6}", row["code"]) or
                        not fund_parser._STOCK_NAME.fullmatch(row["name"])):
                    raise ValueError("Invalid holding")
            elif set(row) != {"name","weight"} or not re.fullmatch(r"[\u4e00-\u9fff、 ·（）()－\-]{1,50}", row["name"]):
                raise ValueError("Invalid sector")
            w = row["weight"]
            if type(w) not in (float, int) or not math.isfinite(w) or not 0 <= w <= 100:
                raise ValueError("Invalid weight")
    if len({h["code"] for h in f["holdings"]}) != len(f["holdings"]):
        raise ValueError("Duplicate stock")
    stocks, sectors = (sum(h["weight"] for h in f[k]) for k in ("holdings", "industries"))
    if not 0 < stocks <= 100.1 or stocks > sectors + .1 or r["kind"] in ("mid", "annual") and abs(stocks-sectors) > .0001:
        raise ValueError("Table totals disagree")


def merge(root, bundle, today):
    header, data, funds = read_archive(root)
    boundary = date.fromisoformat(bundle["through"])
    if not checkpoint(root) <= boundary <= today:
        raise ValueError("Invalid check interval")
    changed = False
    for r, f in bundle["changes"]:
        validate(funds, r, f, today)
        if not needs_update(data, r):
            continue
        key, old = known(data, r)
        s = data.setdefault(key, dict(asOf=r["asOf"], kind=r["kind"], period=period_name(r),
                                      full=r["kind"] in ("mid", "annual"), funds=[]))
        f["published"] = r["published"]
        if old:
            s["funds"][s["funds"].index(old)] = f
        else:
            s["funds"].append(f)
        changed = True
    if changed:
        latest = max(data, key=lambda k: (data[k]["asOf"], data[k]["full"]))
        raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        raw = raw.replace('},{', '},\n{').replace(',"industries":[', ',\n"industries":[\n').replace(',"holdings":[', ',\n"holdings":[\n')
        text = header + MARK + raw + ';\nwindow.FUND_DATA = window.FUND_SNAPSHOTS["' + latest + '"];\n'
        if json.loads(raw) != data or "</script" in text.lower():
            raise ValueError("Bad serialization")
        version = hashlib.sha256(text.encode()).hexdigest()[:16]
        html, n = re.subn(r"data\.js\?v=[a-z0-9]+", "data.js?v=" + version, (root / "index.html").read_text("utf-8"))
        if n != 1:
            raise ValueError("Unexpected page template")
        (root / "data.js").write_text(text, encoding="utf-8", newline="\n")
        (root / "index.html").write_text(html, encoding="utf-8", newline="\n")
    (root / "_sync.json").write_text(json.dumps({"through": boundary.isoformat()}) + "\n", encoding="utf-8")
    return changed


if __name__ == "__main__":
    cmd, path, *flags = sys.argv[1:]
    if cmd == "collect":
        result = collect(ROOT, today_cn(), "--verify" in flags)
        if result:
            Path(path).write_text(json.dumps(result, ensure_ascii=False, allow_nan=False), encoding="utf-8")
            output("ready", "true")
    elif cmd == "merge":
        changes = json.loads(Path(path).read_text("utf-8"))
        output("publish", str(merge(ROOT, changes, today_cn())).lower())
    else:
        raise ValueError("Expected collect or merge")
