"use strict";
// Period selection, the searchable report library, and portfolio comparisons.
const reportLabel = (s) =>
  s.asOf.slice(0, 4) + " " + ({q1:"一季报", q2:"二季报", q3:"三季报", q4:"四季报", mid:"中报", annual:"年报"}[reportKind(s)] || "报告");
function reportTitle(s) {
  const k = reportKind(s);
  return s.asOf.slice(0, 4) + "年" + ({mid:"中期", annual:"年度"}[k] || "第" + k[1] + "季度") + "报告";
}
function publishedOn(f) {
  const day = f.source.match(/\/bulletin\/(\d{4})(\d{2})(\d{2})\//);
  return f.published || (day ? day.slice(1).join("-") : "");
}
const scopeLabel = (s) => (s.full ? "全部股票" : "前十名");
const sourceLink = (f) =>
  `<a class="link" target="_blank" rel="noopener" href="${f.source}">${f.sourcePage} ${icon("source", 14)}</a>`;
const matchText = (q, ...fields) =>
  fields.some((v) => String(v).toLowerCase().includes(q.toLowerCase().trim()));
const includesFund = (f, q) => matchText(q, f.code, f.shortName, f.name, f.fullName);
const stockAliases = new Map();
for (const snapshot of snapshots)
  for (const f of snapshot.funds)
    for (const h of f.holdings) {
      if (!stockAliases.has(h.code)) stockAliases.set(h.code, new Set());
      stockAliases.get(h.code).add(h.name);
    }
const includesStock = (s, q) => {
  if (!q.trim()) return true;
  if (stockAliases.has(q.trim())) return s.code === q.trim();
  return matchText(q, s.code, ...stockAliases.get(s.code));
};
const inPortfolio = (code) => entries.some((e) => e.code === code);
const scopeNote = () =>
  window.FUND_DATA.full
    ? "按期末全部股票明细计算，非股票资产不计入。持仓可能已变化。"
    : "只计各基金季报前十股。未列名的股票仍可能被持有。";
const pageSize = 20;
function pager(key, number, length, size = pageSize) {
  const pages = Math.max(1, Math.ceil(length / size));
  if (pages === 1) return "";
  return `<div class="paging"><span>共 ${length} 条</span>
    <button class="iconbtn" data-page="${key}" data-n="${number - 1}" aria-label="上一页" ${number === 1 ? "disabled" : ""}>${icon("next", 16)}</button>
    <span>${number} / ${pages}</span>
    <button class="iconbtn" data-page="${key}" data-n="${number + 1}" aria-label="下一页" ${number >= pages ? "disabled" : ""}>${icon("next", 16)}</button></div>`;
}
const pageSlice = (arr, page) => arr.slice((page - 1) * pageSize, page * pageSize);
function pageTitle(title, extra = "") {
  return `<div class="page-title archive-title"><h1>${title}</h1>
    <label class="period-box">${icon("time", 16)}<select id="period" aria-label="选择报告期">
      ${snapshots.map((s) => `<option value="${snapshotId(s)}" ${window.FUND_DATA === s ? "selected" : ""}>${s.asOf} · ${reportLabel(s).slice(5)} · ${scopeLabel(s)}${s === snapshots[0] ? "（最新）" : ""}</option>`).join("")}
    </select></label>${extra}</div>`;
}
function switchPeriod(date) {
  const s = snapshotFor(date);
  if (!s || s === window.FUND_DATA) return;
  const missing = entries.filter((e) => !fundAt(s, e.code));
  if (missing.length) {
    $("#period").value = snapshotId(window.FUND_DATA);
    showModal(
      "本期组合数据不全",
      `<p>${s.asOf} 尚未收录 ${missing.map((e) => findFund(e.code).shortName).join("、")} 的报告，已保留原组合和报告期。可在「跨期对比」单独选择其他基金查看。</p>`,
      button("close", "知道了", "", "primary"),
    );
    return;
  }
  useSnapshot(s);
  try {
    localStorage.setItem(dateKey, date);
  } catch {}
  portfolio = analyze(entries);
  chartKind = portfolio.overlap.length ? "shared" : "top";
  tableKind = "all";
  const retained = alignShocks();
  tablePage = libPage = sourcePage = cmpPage = 1;
  window.resetConversation?.();
  renderPage();
  notify(
    s.asOf +
      " · " +
      scopeLabel(s) +
      (retained ? "，组合金额保持不变" : "，原情景有股票未列出，已重置压力测试"),
  );
}
function fundControl(f) {
  return inPortfolio(f.code)
    ? `<button class="link in-basket" data-fund="${f.code}">${icon("check", 15)}已加入</button>`
    : `<button class="link" data-include="${f.code}">${icon("plus", 15)}加入组合</button>`;
}
function reportInfo(code) {
  const f = findFund(code);
  if (!f) return;
  const weight = f.holdings.reduce((n, h) => n + h.weight, 0);
  showModal(
    f.name,
    `<div class="report-meta">${code} · ${window.FUND_DATA.asOf} · ${scopeLabel(window.FUND_DATA)}<br>${f.holdings.length} 只股票，合计占基金净值 ${pct(weight)}。${window.FUND_DATA.full ? "" : "未进入前十的持仓未知。"}</div>
    <div class="report-tools"><label class="search wide">${icon("search", 17)}<input type="search" id="report-q" placeholder="查找股票名称或代码" aria-label="搜索基金持仓"></label><button class="link" id="export-fund">${icon("download", 15)}全部 CSV</button></div>
    <div id="report-list"></div>`,
    fundControl(f) +
      `<a class="btn primary" href="${f.source}" target="_blank" rel="noopener">报告原文 ${icon("source", 15)}</a>`,
  );
  const display = (page = 1) => {
    const rows = f.holdings
      .map((h, i) => ({ ...h, rank: h.rank ?? i + 1 }))
      .filter((h) => includesStock(h, $("#report-q").value));
    const holder = $("#report-list");
    holder.innerHTML = `<div class="table-scroll subtable"><table><thead><tr><th>排名</th><th>股票</th><th>代码</th><th class="numeric">占净值</th></tr></thead><tbody>
      ${pageSlice(rows, page)
        .map(
          (h) =>
            `<tr><td>${h.rank}</td><td><button class="link" data-reverse="${h.code}" title="全库反查">${h.name}</button></td><td>${h.code}</td><td class="numeric">${pct(h.weight)}</td></tr>`,
        )
        .join("")}</tbody></table>
      ${!rows.length ? `<div class="empty">${window.FUND_DATA.full ? "本期股票明细未列出此股" : "本期前十未列出，其他持仓未知"}</div>` : ""}</div>
      ${pager("report", page, rows.length)}`;
    for (const b of $$("button[data-page]", holder)) b.onclick = () => display(+b.dataset.n);
  };
  $("#export-fund").onclick = () => downloadPositions([f], false);
  $("#report-q").oninput = () => display();
  display();
}
let libMode = "fund",
  libQuery = "",
  libFilter = "all",
  libPage = 1,
  sourcePage = 1,
  sourceQuery = "";
const stockIndex = new WeakMap();
function reverseIndex(s) {
  if (!stockIndex.has(s)) {
    const index = new Map();
    for (const fund of s.funds)
      for (const [i, h] of fund.holdings.entries()) {
        if (!index.has(h.code)) index.set(h.code, { code: h.code, name: h.name, parts: [] });
        index.get(h.code).parts.push({ fund, weight: h.weight, rank: h.rank ?? i + 1 });
      }
    for (const stock of index.values()) stock.parts.sort((a, b) => b.weight - a.weight);
    stockIndex.set(s, index);
  }
  return stockIndex.get(s);
}
function libraryPage() {
  const byStock = libMode === "stock",
    count = reverseIndex(window.FUND_DATA).size;
  return (
    pageTitle(
      "基金库",
      `<span class="sub-count">${catalog.length} 只基金 · ${count.toLocaleString()} 只股票</span>`,
    ) +
    `<section class="panel archive-panel"><div class="card-top">
      <div class="tabs">${["fund", "stock"].map((k, i) => `<button data-library="${k}" aria-pressed="${libMode === k}">${["查基金", "按股票反查"][i]}</button>`).join("")}</div>
      <label class="search">${icon("search", 17)}<input id="lib-q" type="search" value="${escapeHTML(libQuery)}" aria-label="搜索${byStock ? "股票反查基金" : "基金库"}" placeholder="${byStock ? "输入股票名称或代码" : "输入基金名称或代码"}"></label>
      <select id="lib-filter" aria-label="基金范围"><option value="all">全部基金</option><option value="owned" ${libFilter === "owned" ? "selected" : ""}>我的组合</option><option value="etf" ${libFilter === "etf" ? "selected" : ""}>ETF</option><option value="other" ${libFilter === "other" ? "selected" : ""}>其他基金</option></select>
    </div><div id="library-results"></div></section>`
  );
}
const acceptsFund = (f) =>
  libFilter === "all" ||
  (libFilter === "owned" ? inPortfolio(f.code) : /ETF/i.test(f.name) === (libFilter === "etf"));
function libraryResults() {
  const byStock = libMode === "stock";
  const isEmpty = !libQuery.trim();
  const index = reverseIndex(window.FUND_DATA);
  const rows = byStock
    ? [...index.values()]
        .filter((s) => includesStock(s, libQuery))
        .map((s) => ({ ...s, parts: s.parts.filter((p) => acceptsFund(p.fund)) }))
        .filter((s) => s.parts.length)
        .sort((a, b) => b.parts.length - a.parts.length || b.parts[0].weight - a.parts[0].weight)
    : catalog.filter((f) => acceptsFund(f) && includesFund(f, libQuery));
  const label = byStock ? "股票" : "基金";
  $("#library-results").innerHTML =
    `<div class="list-hint"><span>${rows.length} 只${label} · ${byStock ? "按持有基金数排序" : "按基金查看股票明细"}</span><span>${scopeNote()}</span></div>` +
    (rows.length
      ? pageSlice(rows, libPage)
          .map((row) => {
            if (byStock)
              return `<details class="lib-stock" ${!isEmpty && rows.length === 1 ? "open" : ""}><summary><strong>${row.name}</strong><small>${row.code}</small><span>${row.parts.length} 只基金持有</span>${icon("down", 16)}</summary>
      ${row.parts.map((p) => `<div class="library-row"><button class="fund-link" data-report="${p.fund.code}">${p.fund.name}<small>${p.fund.code}</small></button><span>第 ${p.rank} 位</span><strong>占净值 ${pct(p.weight)}</strong>${fundControl(p.fund)}</div>`).join("")}</details>`;
            return `<div class="library-row"><button class="fund-link" data-report="${row.code}">${row.name}<small>${row.code}</small></button>
        <button class="link" data-report="${row.code}">${row.holdings.length} 只股票 ${icon("next", 13)}</button>
        <div class="leaders"><small>前三大持仓</small>${row.holdings
          .slice(0, 3)
          .map((h) => `<button class="link" data-reverse="${h.code}">${h.name}</button>`)
          .join("")}</div>${fundControl(row)}</div>`;
          })
          .join("") + pager("library", libPage, rows.length)
      : `<div class="empty">${byStock && !window.FUND_DATA.full ? "前十股中没有匹配项，可切换到中报或年报" : "没有匹配项，请检查名称、代码或筛选条件"}</div>`);
}
function reverseSearch(code) {
  modal.close();
  libMode = "stock";
  libQuery = code;
  libFilter = "all";
  libPage = 1;
  if (activeTab() === "library") {
    renderPage();
    window.scrollTo(0, 0);
  } else location.hash = "library";
}
function sourcesPage() {
  return (
    pageTitle("数据来源", `<span class="sub-count">易方达基金 · ${catalog.length} 份报告</span>`) +
    `<section class="panel notes"><h2>最新收录 · ${reportLabel(snapshots[0])}</h2>
    <p>持仓截至 ${snapshots[0].asOf}，已收录 ${snapshots[0].funds.length} 份。本网站每天检查易方达定期报告，通过校验后按期收录。下拉菜单可切换报告期，首次打开优先展示组合有完整股票明细的最近一期。
    <a class="link" target="_blank" rel="noopener" href="https://github.com/Fly-my-dream173/fund-lens/actions/workflows/refresh.yml">查看更新记录 ${icon("source", 14)}</a></p>
    <h2>如何读这份数据</h2>
    <p>本库收录易方达部分基金的定期报告，按报告期独立计算。股票敞口等于各笔基金金额乘以股票占该基金净值的比例后求和。按股票代码去重，至少两只基金同时列出的股票记为共同持有。</p>
    <p>季报按前十名的披露占比统计，同一公司 A 股和港股可能并列，分别按证券代码计算，未进入前十不等于没有持仓。中报和年报按期末全部股票明细统计，权重用股票公允价值除以基金资产净值计算，保留极小持仓。当前组合股票明细覆盖 ${pct(portfolio.coverage)}。股票市值占净值比可能受基金负债影响。</p>
    <p>行业占比取自同一期报告的行业分类表，港股按原报告分类单列，按组合金额加权，统计范围可大于季报前十股。压力测试只计算可查到的股票，假设其余资产价格不变。所有结果均为历史快照模拟，不代表实时持仓或收益预测。</p></section>
    <div class="card-top source-heading"><h2>报告原文</h2><label class="search">${icon("search", 17)}<input type="search" id="source-q" placeholder="搜索基金名称或代码" aria-label="查找基金报告" value="${escapeHTML(sourceQuery)}"></label></div>
    <div id="source-results"></div>`
  );
}
function sourceResults() {
  const rows = catalog.filter((f) => includesFund(f, sourceQuery));
  $("#source-results").innerHTML = `<div class="source-list">${pageSlice(rows, sourcePage)
    .map(
      (f) => `<article class="panel source-card">
      <div class="card-top"><h2>${f.name}</h2><small>${f.code}</small></div>
      <p class="muted">${f.fullName}${reportTitle(window.FUND_DATA)}<br>公告日期 · ${publishedOn(f)}</p>
      <div class="source-links"><button class="link" data-report="${f.code}">查看 ${f.holdings.length} 只股票${icon("next", 14)}</button>${sourceLink(f)}</div>
    </article>`,
    )
    .join(
      "",
    )}</div>${rows.length ? pager("sources", sourcePage, rows.length) : '<div class="empty">未找到匹配的基金</div>'}`;
}

function sectorPanel() {
  const sectors = portfolio.industries;
  if (!sectors.length) return "";
  return `<section class="panel sector-panel"><div class="card-top"><h2>行业集中度${info("行业分类表独立于股票明细。将各基金行业占净值比例按组合金额加权，不重复加总个股。")}</h2>
    <button class="link" data-action="sectors">全部 ${sectors.length} 个行业 ${icon("next", 15)}</button></div>
    <div class="sector-grid">${sectors
      .slice(0, 3)
      .map(
        (s, i) => `<button data-sector="${i}" class="sector"><span>${s.name}</span><b>${pct(s.share)}</b>
      <div class="track"><i style="width:${Math.min(s.share, 100)}%"></i></div></button>`,
      )
      .join("")}</div>
    <p class="muted">按报告行业表计算，占组合总金额的比例。${window.FUND_DATA.full ? "" : "含前十股以外的股票。"}点击行业查看各基金贡献。</p></section>`;
}
function sectorDetails(index) {
  const s = portfolio.industries[index];
  if (s)
    showModal(
      s.name,
      `<p class="intro">本期行业敞口 ${asYuan(s.value)}，占组合 ${pct(s.share)}。</p>
    <div class="table-scroll"><table><thead><tr><th>基金</th><th class="numeric">占基金净值</th><th class="numeric">贡献金额</th></tr></thead><tbody>
      ${s.parts
        .toSorted((a, b) => b.value - a.value)
        .map(
          (p) =>
            `<tr><td>${dot(p.fund)}${p.fund.shortName}</td><td class="numeric">${pct(p.weight)}</td><td class="numeric">${asYuan(p.value)}</td></tr>`,
        )
        .join("")}
      </tbody></table></div>`,
      button("sectors", "全部行业", "book", "ghost"),
    );
  else
    showModal(
      "行业集中度",
      `<p class="intro">${window.FUND_DATA.asOf} · 取自各基金行业分类表，按组合配置加权。</p>
    <div class="sector-stack">${portfolio.industries.map((s, i) => `<button class="sector" data-sector="${i}"><span>${s.name}</span><b>${pct(s.share)}</b><div class="track"><i style="width:${Math.min(100, s.share)}%"></i></div></button>`).join("")}</div>`,
    );
}

let comparisonCode = "",
  compareRange = "",
  cmpQuery = "",
  cmpFilter = "all",
  cmpPage = 1,
  comparison = [];
const cmpPairs = () =>
  snapshots
    .toReversed()
    .flatMap((s, i, asc) =>
      asc.slice(i + 1).filter((next) => next.asOf !== s.asOf)
        .map((next) => ({ key: snapshotId(s) + "_" + snapshotId(next), earlier: s, later: next })),
    );
function comparisonPage() {
  const pairs = cmpPairs();
  if (!pairs.length) return '<div class="empty">暂无其他报告期</div>';
  if (comparisonCode && !findFund(comparisonCode)) comparisonCode = "";
  const pair =
    pairs.find((p) => p.key === compareRange) ||
    pairs.findLast((p) => p.earlier.full && p.later.full &&
      [p.earlier, p.later].every((s) => allPresent(s, comparisonCode ? [{code:comparisonCode}] : entries))) ||
    pairs.at(-1);
  const { earlier, later } = pair;
  compareRange = pair.key;
  const allocation = comparisonCode ? [{ code: comparisonCode, amount: 10000 }] : entries;
  const missing = allocation.filter((e) => !fundAt(earlier, e.code) || !fundAt(later, e.code));
  comparison = missing.length ? [] : compareHoldings(allocation, earlier, later);
  const exact = comparison.filter((r) => r.change !== null);
  const partial = !earlier.full || !later.full;
  const header = `<div class="page-title"><h1>跨期对比</h1><span class="date">按同一笔资金比较两个报告期的股票权重</span></div>
    <section class="panel compare-panel"><div class="compare-controls">
    <label>分析对象<select id="compare-fund"><option value="">我的组合 · ${entries.length} 只基金</option>
    ${catalog.map((f) => `<option value="${f.code}" ${f.code === comparisonCode ? "selected" : ""}>${f.shortName} · ${f.code}</option>`).join("")}</select></label>
    <label>报告期<select id="compare-range">${pairs.map((p) => `<option value="${p.key}" ${pair === p ? "selected" : ""}>${reportLabel(p.earlier)} → ${reportLabel(p.later)}</option>`).join("")}</select></label></div>`;
  if (missing.length)
    return (
      header +
      `<p class="compare-note">缺少 ${missing.map((e) => findFund(e.code).shortName).join("、")} 的历史报告。请选择其他报告期或单独选择基金，避免漏算。</p></section>`
    );
  return (
    header +
    `<div class="compare-stats">${[earlier, later].map((s, i) => `<div><small>${s.asOf} · ${scopeLabel(s)}</small><b>${comparison.filter((r) => r[i ? "right" : "left"].found).length} 只</b></div>`).join("")}
      <div><small>可直接比较</small><b>${exact.length} 只</b></div></div>
    <p class="compare-note">${partial ? "季报只列前十股。部分基金未列出时，已知占比用 ≥ 标记，无法确认的变化留空。" : "两期均为全部股票明细，期末未列出的股票按 0% 计。"}${comparisonCode ? "" : "按当前基金金额固定配比。"}权重变化可能受股价影响，无法据此判断实际买卖。</p></section>
    <section class="panel archive-panel"><div class="card-top"><h2>权重变化</h2>
    <label class="search">${icon("search", 17)}<input type="search" placeholder="搜索股票名称或代码" aria-label="搜索对比股票" id="compare-q" value="${escapeHTML(cmpQuery)}"></label>
    <select id="compare-filter" aria-label="变化方向">${[
      ["all", "全部变化"],
      ["rise", "权重上升"],
      ["fall", "权重下降"],
      ["unknown", "披露不足"],
    ]
      .map(([v, t]) => `<option value="${v}" ${cmpFilter === v ? "selected" : ""}>${t}</option>`)
      .join("")}</select></div>
    <div id="compare-rows"></div></section>`
  );
}
const changeLabel = (n) =>
  n === null
    ? "—"
    : n === 0
      ? "0.00"
      : (n > 0 ? "+" : "−") + (Math.abs(n) < 0.005 ? "<0.01" : Math.abs(n).toFixed(2));
const compareCell = (v) => (v.exact ? pct(v.share) : v.found ? "≥ " + pct(v.share) : "未列出");
function comparisonRows() {
  if (!$("#compare-rows")) return;
  const rows = comparison.filter(
    (r) =>
      includesStock(r, cmpQuery) &&
      (cmpFilter === "all" ||
        (cmpFilter === "rise" ? r.change > 0 : cmpFilter === "fall" ? r.change < 0 : r.change === null)),
  );
  const [a, b] = compareRange.split("_").map(snapshotFor);
  $("#compare-rows").innerHTML =
    `<div class="table-scroll"><table class="compare-table"><thead><tr><th>股票</th><th class="numeric">${reportLabel(a)}</th><th class="numeric">${reportLabel(b)}</th><th class="numeric">变化（百分点）</th></tr></thead>
    <tbody>${pageSlice(rows, cmpPage)
      .map(
        (
          r,
        ) => `<tr><td><button class="stock-name" data-history="${r.code}"><strong>${r.name}</strong><small>${r.code}</small></button></td><td class="numeric">${compareCell(r.left)}</td><td class="numeric">${compareCell(r.right)}</td>
    <td class="numeric"><b class="${r.change > 0 ? "up" : r.change < 0 ? "down" : "muted"}">${changeLabel(r.change)}</b></td></tr>`,
      )
      .join(
        "",
      )}</tbody></table></div>${!rows.length ? '<div class="empty">当前筛选下没有匹配的股票</div>' : pager("compare", cmpPage, rows.length)}`;
}
function stockHistory(code, allocation) {
  const name = [...stockAliases.get(code)].join(" / ");
  const cell = (s, f) => {
    const report = fundAt(s, f.code);
    if (!report) return '<td class="numeric muted">缺报告</td>';
    const h = report.holdings.find((t) => t.code === code);
    return `<td class="numeric"><a class="link" href="${report.source}" target="_blank" rel="noopener">${h ? pct(h.weight) : s.full ? "0.00%" : "未列出"}</a></td>`;
  };
  showModal(
    name + " · " + code,
    `<p class="intro">各基金期末净值中的股票占比。点击数值查看原文。</p>
    <div class="table-scroll"><table><thead><tr><th>基金</th>${snapshots
      .toReversed()
      .map((s) => `<th class="numeric">${reportLabel(s)}<br>${scopeLabel(s)}</th>`)
      .join("")}</tr></thead>
    <tbody>${allocation
      .map(
        (e) =>
          `<tr><td>${findFund(e.code).shortName}</td>${snapshots
            .toReversed()
            .map((s) => cell(s, e))
            .join("")}</tr>`,
      )
      .join("")}</tbody></table></div>
    <p class="muted">仅在完整股票表里缺席时记作 0%。季报未列出时，无法判断是否继续持有。</p>`,
    `<button class="btn light" data-reverse="${code}">全库反查</button>` +
      (portfolio.list.some((s) => s.code === code)
        ? `<button class="btn primary" data-test="${code}">测试 ${window.FUND_DATA.asOf} 敞口</button>`
        : ""),
  );
}

function archiveClick(e) {
  const hit = e.target.closest(
    "[data-page],[data-sector],[data-library],[data-reverse],[data-include],[data-history],[data-past],[data-pick-fund]",
  );
  if (!hit) return;
  const d = hit.dataset;
  if (d.page) {
    const n = Number(d.n);
    if (d.page === "report") return;
    if (d.page === "stocks") {
      tablePage = n;
      tableRows();
    }
    if (d.page === "compare") {
      cmpPage = n;
      comparisonRows();
    }
    if (d.page === "sources") {
      sourcePage = n;
      sourceResults();
    }
    if (d.page === "library") {
      libPage = n;
      libraryResults();
    }
    $(
      {
        stocks: ".table-panel",
        library: ".archive-panel",
        compare: ".archive-panel",
        sources: ".source-heading",
      }[d.page],
    ).scrollIntoView({ block: "start" });
  } else if (d.sector !== undefined) sectorDetails(+d.sector);
  else if (d.library) {
    libMode = d.library;
    libPage = 1;
    libQuery = "";
    renderPage();
    $("#lib-q").focus();
  } else if (d.reverse) reverseSearch(d.reverse);
  else if (d.include) editPortfolio(true, d.include);
  else if (d.history) stockHistory(d.history, comparisonCode ? [{ code: comparisonCode }] : entries);
  else if (d.past) stockHistory(d.past, entries);
  else if (d.pickFund) chooseFund(d.pickFund);
}
document.addEventListener("click", archiveClick);
document.addEventListener("input", ({ target: el }) => {
  if (el.id === "lib-q") {
    libQuery = el.value;
    libPage = 1;
    libraryResults();
  }
  if (el.id === "source-q") {
    sourceQuery = el.value;
    sourcePage = 1;
    sourceResults();
  }
  if (el.id === "compare-q") {
    cmpQuery = el.value;
    cmpPage = 1;
    comparisonRows();
  }
});
document.addEventListener("change", ({ target: el }) => {
  if (el.id === "period") switchPeriod(el.value);
  if (el.id === "lib-filter") {
    libFilter = el.value;
    libPage = 1;
    libraryResults();
  }
  if (el.id === "compare-filter") {
    cmpFilter = el.value;
    cmpPage = 1;
    comparisonRows();
  }
  if (el.id === "compare-range" || el.id === "compare-fund") {
    comparisonCode = $("#compare-fund").value;
    compareRange = $("#compare-range").value;
    cmpFilter = "all";
    cmpPage = 1;
    renderPage();
  }
});

function positionsCSV(funds, withAmounts) {
  const s = window.FUND_DATA;
  const columns = [
    "报告期",
    "披露范围",
    "基金代码",
    "基金名称",
    "股票代码",
    "股票名称",
    "排名",
    "占基金净值(%)",
  ];
  if (withAmounts) columns.push("持有基金金额(元)", "该笔敞口(元)");
  columns.push("报告原文");
  const rows = [columns];
  for (const f of funds) {
    for (const [i, h] of f.holdings.entries()) {
      const row = [s.asOf, scopeLabel(s), f.code, f.name, h.code, h.name, h.rank ?? i + 1, h.weight];
      if (withAmounts) row.push(f.amount, Number(((f.amount * h.weight) / 100).toFixed(8)));
      rows.push([...row, f.source]);
    }
  }
  const quote = (v) =>
    '"' +
    String(v)
      .replace(/^[=+@-]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  return "\uFEFF" + rows.map((row) => row.map(quote).join(",")).join("\r\n") + "\r\n";
}
function downloadPositions(funds, withAmounts) {
  const csv = positionsCSV(funds, withAmounts);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download =
    "基金透镜-" +
    (withAmounts ? "组合" : funds[0].code) +
    "-" +
    window.FUND_DATA.asOf +
    "-" +
    scopeLabel(window.FUND_DATA) +
    ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
