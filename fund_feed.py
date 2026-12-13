"""Discover official E Fund disclosures. The public form is at
https://www.efunds.com.cn/lm/xxpl/?innercode=006169000001000001

Dates are inclusive publication dates in China, not portfolio end dates.
No account, API key, cookies or third-party packages are required.
"""

import json
import re
import time
import warnings
from datetime import date
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


_ENDPOINT = "https://api.efunds.com.cn/xcowch/front/cache/information"
_CATEGORY = "006169000001000001"
_PAGE_SIZE = 50  # largest option on the public disclosures page
_MAX_BYTES = 2 * 1024 * 1024
_REPORT = re.compile(
    r"(?P<name>.+?)(?P<year>20[0-9]{2})年(?P<type>第[1-4]季度|中期|年度)报告"
)
_PERIODS = {
    "第1季度": ("q1", 3, 31),
    "第2季度": ("q2", 6, 30),
    "第3季度": ("q3", 9, 30),
    "第4季度": ("q4", 12, 31),
    "中期": ("mid", 6, 30),
    "年度": ("annual", 12, 31),
}
_OLD_NAMES = {"159572": "易方达创业板中盘200交易型开放式指数证券投资基金"}


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _page(since, today, index):
    params = {
        "siteID": "1",
        "catalogInnerCode": _CATEGORY,
        "allCatalog": "false",
        "startDate": since.isoformat(),
        "endDate": today.isoformat(),
        "pageSize": _PAGE_SIZE,
        "pageIndex": index,
        "query": "",
    }
    request = Request(
        _ENDPOINT,
        data=urlencode(params).encode("ascii"),
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; FundLens/1.0)",
            "Origin": "https://www.efunds.com.cn",
            "Referer": "https://www.efunds.com.cn/lm/xxpl/",
        },
    )
    for attempt in range(3):
        try:
            with build_opener(_NoRedirect).open(request, timeout=25) as response:
                raw = response.read(_MAX_BYTES + 1)
            break
        except (URLError, TimeoutError) as exc:
            if attempt == 2 or isinstance(exc, HTTPError) and exc.code not in (502, 503, 504):
                raise
            time.sleep(2 ** (attempt + 1))
    if len(raw) > _MAX_BYTES:
        raise ValueError("Oversized announcement index response")
    return json.loads(raw.decode("utf-8"))


def _records(since, today):
    total = None
    seen = set()
    index = 0
    while True:
        if index:
            time.sleep(0.6)
        obj = _page(since, today, index)
        if not isinstance(obj, dict) or obj.get("status") != 1 or not isinstance(obj.get("data"), dict):
            raise ValueError("E Fund disclosure index is unavailable or has changed")
        data = obj["data"]
        size = data.get("total")
        if type(size) is not int or size < 0 or size > 10000:
            raise ValueError("Unexpected disclosure count. Check the date range")
        if total is None:
            total = size
        batch = data.get("data")
        if (
            size != total
            or data.get("pageIndex") != index
            or data.get("pageSize") != _PAGE_SIZE
            or not isinstance(batch, list)
            or len(batch) != min(total - len(seen), _PAGE_SIZE)
        ):
            raise ValueError("Inconsistent E Fund pagination. Retry when the index is stable")
        for record in batch:
            if (
                not isinstance(record, dict)
                or record.get("catalogInnerCode") != _CATEGORY
                or not all(isinstance(record.get(k), str) and record[k].strip() for k in ("code", "title", "url"))
                or not record.get("id")
                or record["id"] in seen
            ):
                raise ValueError("Unexpected or duplicate disclosure record")
            seen.add(record["id"])
            yield record
        if len(seen) == total:
            break
        index += 1


def _pdf_url(url, title, published):
    parts = urlsplit(url)
    path = unquote(parts.path, errors="strict")
    prefix = "/owch/data/bulletin/" + published.strftime("%Y%m%d") + "/"
    # Some officially revised filenames end in an upload timestamp.
    if (
        parts.scheme != "https"
        or parts.netloc != "cdn.efunds.com.cn"
        or not re.fullmatch(re.escape(prefix + title) + r"[0-9]{0,14}\.pdf", path)
        or not re.fullmatch(r"[a-zA-Z0-9\u4e00-\u9fff（）()、\- ]+", title)
    ):
        raise ValueError("Unexpected E Fund PDF address")
    return "https://cdn.efunds.com.cn" + path


def discover(funds: list[dict], since: date, today: date) -> list[dict]:
    """Return announcements for known funds. Validate the PDFs separately.

    Keep the report kind in the key: Q2 and the interim report, like Q4 and
    the annual report, share an as-of date but contain different disclosures.
    """
    if since > today:
        return []
    names = {}
    for fund in funds:
        names.setdefault(fund["code"], set()).add(fund["fullName"])
    if not names:
        raise ValueError("Empty fund catalog")
    for code, old_name in _OLD_NAMES.items():
        if code in names:
            names[code].add(old_name)
    reports = {}
    for row in _records(since, today):
        published = date.fromisoformat((row.get("prop1") or row["addTime"])[:10])
        if not since <= published <= today:
            raise ValueError("Announcement outside requested date window")
        codes = names.keys() & {c.strip() for c in row["code"].split(",")}
        title = row["title"].strip()
        match = _REPORT.fullmatch(title)
        if not codes:
            continue
        if not match:
            if any(title.startswith(name) for c in codes for name in names[c]):
                raise ValueError("Unrecognized periodic report format for " + ",".join(sorted(codes)))
            continue
        kind, month, day = _PERIODS[match["type"]]
        cutoff = date(int(match["year"]), month, day)
        if cutoff > published:
            raise ValueError("Report date follows publication date")
        for code in sorted(codes):
            if match["name"] not in names[code]:
                warnings.warn(f"{code}: fund name changed or mismatched, skipping pending review")
                continue
            url = _pdf_url(row["url"], title, published)
            key = (code, cutoff, kind)
            # Preserve a later official reissue if one appears in the window.
            order = (published, int(row["id"]))
            if key not in reports or order > reports[key][0]:
                reports[key] = (order, {
                    "code": code, "url": url, "asOf": cutoff.isoformat(),
                    "kind": kind, "published": published.isoformat(),
                })
    return sorted((item for _, item in reports.values()), key=lambda item: (item["published"], item["code"]))
