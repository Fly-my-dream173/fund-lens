"""Read one E Fund periodic report. Reject incomplete or unfamiliar layouts.

Requires pypdfium2==5.13.0. The caller supplies PDF bytes and the catalog
identity. No network, filesystem or JavaScript execution occurs here.
"""

from collections import Counter
from datetime import date
import re
from threading import Lock
from urllib.parse import unquote


_LOCK = Lock()  # PDFium has process-global state.
_ROOT = "https://cdn.efunds.com.cn/owch/data/bulletin/"
_PERIODS = {
    "q1": ("03-31", "年第1季度报告", 5),
    "q2": ("06-30", "年第2季度报告", 5),
    "q3": ("09-30", "年第3季度报告", 5),
    "q4": ("12-31", "年第4季度报告", 5),
    "mid": ("06-30", "年中期报告", 7),
    "annual": ("12-31", "年年度报告", 8),
}
_SECTORS = (
    "农、林、牧、渔业 采矿业 制造业 电力、热力、燃气及水生产和供应业 建筑业 "
    "批发和零售业 交通运输、仓储和邮政业 住宿和餐饮业 信息传输、软件和信息技术服务业 "
    "金融业 房地产业 租赁和商务服务业 科学研究和技术服务业 水利、环境和公共设施管理业 "
    "居民服务、修理和其他服务业 教育 卫生和社会工作 文化、体育和娱乐业 综合"
).split()
_HK_SECTORS = set(
    "能源 材料 工业 非必需消费品 必需消费品 保健 金融 信息技术 电信服务 公用事业 房地产".split()
)
_INDEX = r"(?:[0-9]{1,18}|[0-9]{1,3}(?:,[0-9]{3}){1,5})"
_MONEY = _INDEX + r"\.[0-9]{2}"
_PERCENT = r"[0-9]{1,3}\.[0-9]{2}"
_ROW = re.compile(
    rf"^({_INDEX})\s+([0-9]{{5,6}})\s+(.{{1,32}}?)\s+({_INDEX})\s+({_MONEY})\s+({_PERCENT})\s*$",
    re.M | re.S,
)
_FUND_NAME = re.compile(r"[\u4e00-\u9fffA-Za-z0-9 （）()－\-]{1,100}")
_STOCK_NAME = re.compile(r"[\u4e00-\u9fffA-Za-z0-9Ａ-Ｚａ-ｚ０-９＆－*·\-]{1,20}")


class ReportError(ValueError):
    """This report must not replace the previously validated data."""


def _require(condition, message):
    if not condition:
        raise ReportError(message)


def _compact(text):
    return "".join(text.split())


def _money(text):
    _require(re.fullmatch(_MONEY, text), "invalid monetary amount")
    return int(text.replace(",", "").replace(".", ""))


def _percent(cents, nav, printed):
    # Compare in integer basis points, allowing half of the last printed unit.
    _require(cents > 0 and nav > 0 and re.fullmatch(_PERCENT, printed), "invalid holding")
    basis_points = int(printed.replace(".", ""))
    _require(2 * abs(cents * 10000 - nav * basis_points) <= nav, "NAV percentage mismatch")
    return cents * 100 / nav


def _extract_pdf(pdf):
    _require(isinstance(pdf, bytes) and pdf.startswith(b"%PDF-") and len(pdf) <= 20_000_000,
             "invalid PDF or unexpected size")
    import pypdfium2

    with _LOCK:
        doc = pypdfium2.PdfDocument(pdf)
        try:
            _require(2 <= len(doc) <= 400, "unexpected PDF length")
            pages = []
            for page in doc:
                try:
                    text = page.get_textpage()
                    try:
                        content = text.get_text_bounded().replace("\r", "")
                        _require(len(content) <= 30000 and "\f" not in content, "invalid page text")
                        pages.append(content)
                    finally:
                        text.close()
                finally:
                    page.close()
            return "\f".join(pages)
        finally:
            doc.close()


def _chinese_date(day):
    chars = "〇一二三四五六七八九"

    def to_chinese(n):
        tens, ones = divmod(n, 10)
        digits = (chars[tens] if tens > 1 else "") + ("十" if tens else "")
        return digits + (chars[ones] if ones else "")

    year = "".join(chars[int(i)] for i in str(day.year))
    return f"{year}年{to_chinese(day.month)}月{to_chinese(day.day)}日"


def _validate(fund, report, raw):
    code = fund["code"]
    _require(re.fullmatch("[0-9]{6}", code) and code == report["code"], "wrong fund code")
    for field in ("fullName", "name", "shortName"):
        _require(_FUND_NAME.fullmatch(fund[field]), "invalid fund name")
    _require(fund["name"].startswith("易方达") and fund["fullName"].startswith("易方达"),
             "wrong fund manager")
    kind = report["kind"]
    _require(kind in _PERIODS, "unsupported report type")
    suffix, label, section = _PERIODS[kind]
    end = date.fromisoformat(report["asOf"])
    published = date.fromisoformat(report["published"])
    _require(report["asOf"] == end.isoformat() and end.isoformat().endswith("-" + suffix)
             and report["published"] == published.isoformat() and published > end,
             "report date mismatch")
    title = fund["fullName"] + str(end.year) + label
    url = unquote(report["url"], errors="strict")
    prefix = _ROOT + published.strftime("%Y%m%d") + "/" + title
    _require(re.fullmatch(re.escape(prefix) + r"(?:[0-9]{14})?\.pdf", url), "invalid source URL")
    cover = _compact(raw.partition("\f")[0])
    _require(cover.startswith(_compact(title)) and "基金管理人：易方达基金管理有限公司" in cover,
             "report cover or manager mismatch")
    _require(f"{end.year}年{end.month}月{end.day}日" in cover, "period not on cover")
    _require("送出日期：" + _chinese_date(published) in cover, "publication date not on cover")
    m = re.search(r"基金主代码\s*([0-9]{6})(?![0-9])", raw[:13000])
    _require(m and m[1] == code, "primary code mismatch")
    return section, url


def _read_nav(raw, full):
    if full:
        m = re.search(rf"净资产合计\s+({_MONEY})(?![0-9])", raw)
        _require(m, "missing net assets")
        return _money(m[1])
    # Quarterly reports can provide one NAV per share class.
    matches = re.findall(r"期末基金资产净值[ \t]+([^\n\f]+)", raw)
    _require(len(matches) == 1, "missing or ambiguous share class assets")
    return sum(_money(v) for v in matches[0].split() if v != "-")


def _market_total(table, nav):
    totals = re.findall(rf"^合计\s+({_MONEY})\s+({_PERCENT})\s*$", table, re.M)
    _require(len(totals) == 1, "missing or ambiguous sector total")
    value, printed = totals[0]
    cents = _money(value)
    _percent(cents, nav, printed)
    return cents


def _industry_rows(text, nav):
    domestic, _, hk = text.partition("港股通投资股票投资组合")
    _require(domestic.count("行业类别") == 1, "expected one domestic industry table")
    mainland_total = _market_total(domestic, nav)
    # The last character of a long industry name may wrap below a page header.
    domestic = re.sub(r"(D\s+电力、热力、燃气及水生产和供应)([ \t]+[0-9., \t-]+\n\s*\f\s*)业\s*\n",
                      r"\1业\2", domestic)
    pattern = rf"^([A-S])\s+([\u4e00-\u9fff、\s]{{1,60}}?)\s+(-|{_MONEY})\s+(-|{_PERCENT})\s*$"
    rows = re.findall(pattern, domestic, re.M)
    _require("".join(row[0] for row in rows) == "ABCDEFGHIJKLMNOPQRS", "sector codes mismatch")
    industries, subtotal = [], 0
    for (_, name, cash, printed), expected in zip(rows, _SECTORS):
        _require(_compact(name) == expected, "sector name mismatch")
        if cash == "-":
            _require(printed == "-", "unexpected percentage in an empty sector")
            continue
        cents = _money(cash)
        industries.append(dict(name=expected, weight=_percent(cents, nav, printed)))
        subtotal += cents
    _require(subtotal == mainland_total, "sector sum mismatch")
    hk_total = 0
    if "行业类别" in hk:
        _require("GICS" in hk and hk.count("行业类别") == 1, "unknown HK sector classification")
        hk_total = _market_total(hk, nav)
        subtotal, seen = 0, set()
        for name, cash, printed in re.findall(
            rf"^([\u4e00-\u9fff]+)\s+({_MONEY})\s+({_PERCENT})\s*$", hk, re.M
        ):
            if name == "合计":
                continue
            _require(name in _HK_SECTORS and name not in seen, "unexpected HK sector")
            seen.add(name)
            cents = _money(cash)
            industries.append(dict(name="港股·" + name, weight=_percent(cents, nav, printed)))
            subtotal += cents
        _require(subtotal == hk_total, "HK sector sum mismatch")
    return industries, {6: mainland_total, 5: hk_total}


def _holdings(text, first_page, full, nav, totals, report):
    title = "所有股票投资明细" if full else "前十名股票投资明细"
    matches = list(_ROW.finditer(text))
    _require(matches and len(matches) <= 10000, "missing or oversized holdings table")
    header = _compact(text[:matches[0].start()])
    _require(title in header and "股票代码" in header and "股票名称" in header, "wrong holdings scope")
    holdings, seen, groups, market = [], set(), {}, Counter()
    pages = []
    for i, match in enumerate(matches):
        rank, code, name, shares, cash, printed = match.groups()
        rank = int(rank.replace(",", ""))
        name = _compact(name)
        residual = text[match.end():matches[i+1].start() if i+1 < len(matches) else len(text)].strip()
        # Only this known 2026 Q3 PDF prints the final letter on another page.
        if (report["asOf"], report["code"], code, name, residual) == (
            "2026-09-30", "026997", "02315", "百奥赛图－", "Ｂ"
        ):
            name, residual = name + residual, ""
        _require(not residual and _STOCK_NAME.fullmatch(name) and not name.endswith(("－", "-")),
                 "unparsed holding or invalid security name")
        _require(code not in seen and int(code) and int(shares.replace(",", "")), "invalid code or quantity")
        seen.add(code)
        cents = _money(cash)
        weight = _percent(cents, nav, printed)
        groups.setdefault(rank, []).append((len(code), cents))
        market[len(code)] += cents
        _require(not holdings or rank >= holdings[-1]["rank"], "nonmonotonic holding rank")
        holdings.append(dict(rank=rank, code=code, name=name, weight=weight if full else float(printed)))
        if i == 0 or i == len(matches)-1:
            pages.append(first_page + text.count("\f", 0, match.start()))

    # Some reports rank A/H pairs together. An equal-value tie within a market
    # skips the following ordinal instead. Keep the original rank in both cases.
    expected, previous = 1, nav
    for rank, group in groups.items():
        _require(rank == expected, "missing holding rank")
        if len({length for length, _ in group}) > 1:
            _require(len(group) == 2, "ambiguous cross-market rank")
            value = sum(cents for _, cents in group)
            expected += 1
        else:
            _require(len({cents for _, cents in group}) == 1, "invalid tied holdings")
            value = group[0][1]
            expected += len(group)
        _require(value <= previous, "holding values out of order")
        previous = value
    _require(sum(market.values()) <= nav and (full or max(groups) == 10), "unexpected holdings coverage")
    for length in (5, 6):
        _require(market[length] == totals[length] if full else market[length] <= totals[length],
                 "holdings do not reconcile to market sector total")
    return holdings, pages[0], pages[-1]


def _parse_text(fund, report, raw):
    section, url = _validate(fund, report, raw)
    full = section in (7, 8)
    nav = _read_nav(raw, full)
    _require(nav > 0, "invalid NAV")
    text = re.sub(r"\f易方达[^\n]+\n(?:第 *[0-9]+ *页 *共 *[0-9]+ *页|[0-9]+) *\n", "\n\f\n", raw)
    starts = list(re.finditer(rf"\n{section}\.2\s*报告期末按行业", text))
    _require(starts, "industry section missing")
    start = starts[-1].start()
    stocks = re.compile(rf"\n{section}\.3\s*期末按公允价值").search(text, start)
    _require(stocks, "holdings section missing")
    end = re.compile(rf"\n{section}\.4\s*(?:报告|期末)").search(text, stocks.end())
    _require(end, "holdings section truncated")
    industries, totals = _industry_rows(text[start:stocks.start()], nav)
    holdings, first, last = _holdings(
        text[stocks.start():end.start()], 1 + text.count("\f", 0, stocks.start()),
        full, nav, totals, report
    )
    pages = str(first) if first == last else f"{first}–{last}"
    number = f"{section}.3" if full else "5.3.1"
    return dict(code=fund["code"], name=fund["name"], shortName=fund["shortName"],
                fullName=fund["fullName"], source=f"{url}#page={first}",
                sourcePage=f"第 {pages} 页 · {number}", industries=industries, holdings=holdings)


def parse(fund, report, pdf_bytes):
    """Return the existing FundLens fund schema, or raise on any bad report."""
    return _parse_text(fund, report, _extract_pdf(pdf_bytes))
