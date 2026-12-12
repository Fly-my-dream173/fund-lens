"use strict";
const $ = (selector, node = document) => node.querySelector(selector);
const $$ = (selector, node = document) => Array.from(node.querySelectorAll(selector));
const main = $("#main");
const modal = $("#modal");
const glyphs = {
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  upload: '<path d="M12 15V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  spark:
    '<path d="M10 4c0 5-3 8-8 8 5 0 8 3 8 9 0-6 3-9 8-9-5 0-8-3-8-8Z" fill="currentColor"/><path d="M18 2v6m-3-3h6m-1 11v4m-2-2h4"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  edit: '<path d="m15 5 4 4M4 20l4.7-1L21 6.7a1.7 1.7 0 0 0 0-2.4L19.7 3a1.7 1.7 0 0 0-2.4 0L5 15.3z"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  info: '<circle cx="12" cy="12" r="9.4"/><path d="M12 11v5m0-9v.2"/>',
  time: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4m8-4v4M3 10h18m-13 5h3"/>',
  expand: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  sort: '<path d="M12 4v16M6 14l6 6 6-6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/>',
  reset: '<path d="M4 11a8 8 0 1 1 2 7M4 5v6h6"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  test: '<path d="M3 4v16h18M6 8l5 6 4-4 6 6m-5 0h5v-5"/>',
  source: '<path d="M14 4h6v6m0-6-10 10m0-9H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  doc: '<path d="M6 2h8l5 5v15H5V2zm7 0v6h6M9 12h6m-6 4h5"/>',
  send: '<path d="M12 20V4M5 11l7-7 7 7"/>',
  book: '<path d="M3 4h6a3 3 0 0 1 3 3v14a3 3 0 0 0-3-3H3zM21 4h-6a3 3 0 0 0-3 3v14a3 3 0 0 1 3-3h6z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
};
function icon(name, size = 18) {
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[name]}</svg>`;
}
for (const el of $$("[data-icon]")) el.innerHTML = icon(el.dataset.icon);
const dot = (f) => `<i class="dot" style="--fund:${f.color}"></i>`;
const button = (action, label, symbol, style = "") =>
  `<button class="btn ${style}" data-action="${action}">${symbol ? icon(symbol, 16) : ""}${label}</button>`;
const info = (text) =>
  `<button class="hint" aria-label="${text}" data-tip="${text}">${icon("info", 16)}</button>`;
const closeButton = `<button class="iconbtn" aria-label="关闭" data-action="close">${icon("close", 21)}</button>`;

let entries = readPortfolio();
let portfolio = analyze(entries);
let shockCode = portfolio.list[0].code;
let drop = 20;
let chartKind = portfolio.overlap.length ? "shared" : "top";
let tableKind = "all";
let query = "";
let sortBy = "share";
let sortDirection = -1;
let toastTimer;
let draft;
const activeTab = () =>
  ["stress", "sources"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "overview";
const selectedStock = () => portfolio.list.find((s) => s.code === shockCode) || portfolio.list[0];

function notify(message) {
  clearTimeout(toastTimer);
  $("#toast").textContent = message;
  $("#toast").classList.add("shown");
  toastTimer = setTimeout(() => $("#toast").classList.remove("shown"), 3000);
}
function savePortfolio(next) {
  entries = next;
  portfolio = analyze(entries);
  shockCode = selectedStock().code;
  chartKind = portfolio.overlap.length ? "shared" : "top";
  if (chartKind === "top") tableKind = "all";
  let saved = true;
  try {
    localStorage.setItem(storageName, JSON.stringify(entries));
  } catch {
    saved = false;
  }
  query = "";
  sortBy = "share";
  sortDirection = -1;
  modal.close();
  window.resetConversation?.();
  renderPage();
  notify(saved ? "组合已更新，保存在此浏览器" : "组合已更新，当前浏览器无法持久保存");
}

function portfolioCard() {
  const { funds, total } = portfolio;
  return `<section class="panel portfolio">
    <div class="card-top"><h2>我的组合</h2>${button("edit", "编辑", "edit", "ghost")}</div>
    <div class="holding-total"><span>¥</span>${money(total).split(".")[0]}<small>.${money(total).split(".")[1]}</small></div>
    <div class="splitbar" aria-hidden="true">${funds.map((f) => `<div style="background:${f.color};width:${f.share}%"></div>`).join("")}</div>
    <div class="funds">${funds
      .map(
        (f) => `<button class="fund-row" data-fund="${f.code}" aria-label="编辑${f.name}的持有金额">
      ${dot(f)}<span><strong>${f.shortName}</strong><small>${f.code}</small></span>
      <span class="end"><strong>${asYuan(f.amount)}</strong><small>${pct(f.share)}</small></span>
    </button>`,
      )
      .join("")}</div>
    <div class="portfolio-actions">
      ${funds.length < catalog.length ? button("add", "添加基金", "plus", "light") : button("edit", "调整金额", "edit", "light")}
      ${button("import", "导入持仓", "upload", "light")}
    </div>
  </section>`;
}

function flowPanel() {
  return `<section class="panel flow-panel">
    <div class="card-top">
      <h2>持仓穿透图${info("连线宽度代表对应的持仓金额。共同重仓指至少两只基金都披露的股票，图中最多展示组合占比前十名。")}</h2>
      <div class="tabs" aria-label="穿透图范围">
        <button data-flow="shared" aria-pressed="${chartKind === "shared"}">共同重仓</button>
        <button data-flow="top" aria-pressed="${chartKind === "top"}">前十大股票</button>
      </div>
    </div>
    <div class="flow-body"></div>
  </section>`;
}

function drawFlows() {
  const canvas = $(".flow-body");
  if (!canvas) return;
  const shown = (chartKind === "top" ? portfolio.list : portfolio.overlap).slice(0, 10);
  if (!shown.length) {
    canvas.innerHTML = `<div class="empty">当前组合没有两只以上基金共同披露的重仓股。<button class="link" data-flow="top">查看前十大股票</button></div>`;
    return;
  }
  const funds = portfolio.funds.filter((f) => shown.some((s) => s.parts.some((p) => p.fund === f)));
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const mobile = w < 500;
  const compact = w < 355;
  const size = mobile ? 11 : 13;
  const barWidth = mobile ? 5 : 8;
  const left = compact ? 75 : mobile ? 90 : Math.min(145, w * 0.2);
  const right = w - (compact ? 106 : mobile ? 122 : Math.min(180, w * 0.254));
  const inset = 8;
  const total = shown.reduce((sum, s) => sum + s.value, 0);
  const room = h - 2 * inset;
  const sourceValues = funds.map((f) =>
    shown.reduce((sum, s) => sum + (s.parts.find((p) => p.fund === f)?.value || 0), 0),
  );
  const targetValues = shown.map((s) => s.value);
  const line = mobile ? 20 : 23;
  let scale = Math.min((room * 0.68) / total, (room * 0.39) / Math.max(...targetValues));
  // Preserve a common scale on both sides, even for very uneven portfolios.
  function requiredSpace(values, minHeight) {
    return values.reduce((sum, v) => sum + Math.max(v * scale, minHeight), 0);
  }
  for (let i = 0; i < 80; i++) {
    if (
      requiredSpace(targetValues, line) <= room - 4 * (shown.length - 1) &&
      requiredSpace(sourceValues, 36) <= room - 4 * funds.length
    )
      break;
    scale *= 0.95;
  }
  function layout(values, min, centered = false) {
    const blocks = values.map((v) => Math.max(v * scale, min));
    const used = blocks.reduce((sum, v) => sum + v, 0);
    const spacing = (room - used) / Math.max(1, values.length - (centered ? 0 : 1));
    let y = inset + (values.length === 1 ? (room - used) / 2 : centered ? spacing / 2 : 0);
    return values.map((v, i) => {
      const height = v * scale;
      const box = { y: y + (blocks[i] - height) / 2, height, center: y + blocks[i] / 2 };
      y += blocks[i] + spacing;
      return box;
    });
  }
  const source = layout(sourceValues, 36, true);
  const targets = layout(targetValues, line);
  const nextY = source.map((b) => b.y);
  let bands = "",
    labels = "";
  const start = left + barWidth - 0.2,
    finish = right + 0.2;
  const bend = (finish - start) * 0.48;
  const bar = (x, y, height, color) =>
    `<rect x="${x}" y="${y}" width="${barWidth}" height="${Math.max(0.5, height)}" rx="1.8" fill="${color}"/>`;
  for (const [j, s] of shown.entries()) {
    const target = targets[j];
    let y = target.y;
    for (const p of s.parts) {
      const i = funds.indexOf(p.fund);
      const a = nextY[i],
        d = p.value * scale;
      bands += `<path class="ribbon" data-stock="${s.code}" data-from="${p.fund.code}" fill="${p.fund.color}"
        d="M${start} ${a} C${start + bend} ${a},${finish - bend} ${y},${finish} ${y} v${d} C${finish - bend} ${y + d},${start + bend} ${a + d},${start} ${a + d} Z"/>`;
      labels += bar(right, y, d, p.fund.color);
      y += d;
      nextY[i] += d;
    }
    const ty = target.center;
    labels += `<g class="flow-target" data-stock="${s.code}" role="button" tabindex="0" aria-label="查看${s.name}，组合占比${pct(s.share)}">
      <rect x="${right}" y="${ty - 10}" width="${w - right}" height="20" fill="transparent"/>
      <text x="${right + barWidth + (mobile ? 5 : 11)}" y="${ty}" font-size="${size}">${s.name}</text>
      <text class="flow-num" x="${w - 2}" y="${ty}" text-anchor="end" font-size="${size}">${pct(s.share)}</text>
    </g>`;
  }
  funds.forEach((f, i) => {
    const box = source[i];
    const name = mobile ? f.shortName.replace("ETF", "") : f.shortName;
    labels += `<g class="flow-source" data-from="${f.code}">
      ${bar(left, box.y, box.height, f.color)}
      <text x="${left - (mobile ? 7 : 14)}" y="${box.center - 9}" text-anchor="end" font-size="${size}">${name}</text>
      <text class="flow-code" x="${left - (mobile ? 7 : 14)}" y="${box.center + 11}" text-anchor="end" font-size="${size - 1}">${f.code}</text>
    </g>`;
  });
  canvas.innerHTML = `<svg viewBox="0 0 ${w} ${h}" aria-label="从基金到股票的已披露敞口" class="flow-svg">${bands}${labels}</svg>`;
}

const chartObserver = new ResizeObserver(drawFlows);
function tablePanel() {
  return `<section class="panel table-panel">
    <div class="card-top">
      <h2>股票敞口${info("单只股票的已知敞口等于各基金持有金额乘以其披露的该股权重，再相加。组合占比以组合总金额为分母。")}</h2>
      <div class="table-tools">
        <label class="search">${icon("search", 17)}<input id="stock-search" type="search" aria-label="搜索股票" placeholder="搜索股票名称或代码" value="${escapeHTML(query)}"></label>
        <div class="tabs"><button data-table="all" aria-pressed="${tableKind === "all"}">全部 ${portfolio.list.length}</button><button data-table="shared" aria-pressed="${tableKind === "shared"}">共同重仓 ${portfolio.overlap.length}</button></div>
      </div>
    </div>
    <div id="stock-table"></div>
  </section>`;
}
function tableRows() {
  const rows = (tableKind === "all" ? portfolio.list : portfolio.overlap).filter(
    (s) => s.name.includes(query.trim()) || s.code.includes(query.trim()),
  );
  const key = (s) => (sortBy === "count" ? s.parts.length : s.share);
  rows.sort((a, b) => sortDirection * (key(a) - key(b)) || b.share - a.share);
  const sortBtn = (label, field) =>
    `<button data-sort="${field}" class="sort ${field === sortBy ? "active" : ""} ${sortDirection === 1 ? "asc" : ""}">${label}${icon("sort", 14)}</button>`;
  $("#stock-table").innerHTML = `<div class="table-scroll"><table>
    <thead><tr><th>股票名称</th><th>${sortBtn("持有基金", "count")}</th>
      <th>${sortBtn("组合占比", "share")}</th><th class="numeric">持仓金额（元）</th><th class="numeric">操作</th></tr></thead>
    <tbody>${rows
      .map(
        (s) => `<tr data-stock="${s.code}">
      <td><button class="stock-name" data-stock="${s.code}"><strong>${s.name}</strong><small>${s.code}</small></button></td>
      <td><div class="tags">${s.parts.map((p) => `<span class="fund-tag" style="--fund:${p.fund.color}">${p.fund.shortName}</span>`).join("")}</div></td>
      <td><div class="share-cell"><span>${pct(s.share)}</span><div class="track"><i style="width:${(100 * s.share) / portfolio.list[0].share}%"></i></div></div></td>
      <td class="numeric">${money(s.value)}</td>
      <td class="numeric"><button class="link" data-test="${s.code}">${icon("test", 16)}压力测试</button></td>
    </tr>`,
      )
      .join("")}</tbody>
    </table></div>${rows.length === 0 ? `<div class="empty">未找到匹配的股票<button data-action="clear" class="link">显示全部</button></div>` : ""}`;
}
function overviewPage() {
  return `<div class="page-title"><h1>组合概览</h1><span class="date">${icon("time", 16)}${window.FUND_DATA.period} · 截至 ${window.FUND_DATA.asOf}</span>
    <button class="plain reset" data-action="reset">${icon("reset", 16)}恢复示例</button></div>
    <div class="overview-grid">${portfolioCard()}${flowPanel()}</div>
    <div class="summary-line">
      <span>已披露持仓覆盖 <b>${pct(portfolio.coverage)}</b>${info("每只基金仅计入季报披露的前十大股票。其余资产未纳入本次股票敞口测算。")}</span>
      <span>共同重仓 <b>${portfolio.overlap.length} 只</b></span>
      <span>最大单股敞口 <b>${portfolio.list[0].name} · ${pct(portfolio.list[0].share)}</b></span>
      <button class="link" data-test="${portfolio.list[0].code}">模拟下跌${icon("arrow", 17)}</button>
    </div>${tablePanel()}`;
}

function stressResult() {
  const stock = selectedStock();
  const shock = simulate(portfolio, stock, drop);
  return `<div class="stress-top">
    <div><span>组合估算损失</span><h2>${shock.loss > 0 ? "−" : ""}${asYuan(shock.loss)}</h2></div>
    <div><span>组合估算跌幅</span><strong>${pct(shock.rate)}</strong></div>
    <div><span>冲击后组合金额</span><strong>${asYuan(shock.remaining)}</strong></div>
  </div>
  <div class="breakdown">
    <h2>各基金损失贡献</h2>
    ${shock.parts
      .map(
        (p) => `<div class="part-row">
      <strong>${dot(p.fund)}${p.fund.shortName}</strong>
      <div class="track"><i style="width:${drop ? (100 * p.value) / shock.parts[0].value : 0}%;background:${p.fund.color}"></i></div>
      <b>${asYuan(p.loss)}</b></div>`,
      )
      .join("")}
    <p class="muted">${stock.name}的已知敞口 ${asYuan(stock.value)} × 跌幅 ${drop}% ≈ ${asYuan(shock.loss)}</p>
  </div>`;
}
function stressPage() {
  return `<div class="page-title"><h1>单股压力测试</h1>${button("edit", "编辑组合", "edit", "light right")}</div>
    <div class="overview-grid stress-grid">
      <section class="panel scenario"><h2>设定冲击情景</h2>
        <label for="shock-stock">选择股票</label>
        <select id="shock-stock">${portfolio.list.map((s) => `<option value="${s.code}" ${s.code === shockCode ? "selected" : ""}>${s.name}　${s.code}</option>`).join("")}</select>
        <label for="drop">模拟跌幅<output id="drop-value">${drop}%</output></label>
        <input type="range" id="drop" min="0" max="100" step="1" value="${drop}">
        <div class="price-picks">${[5, 10, 20, 30, 50].map((n) => `<button data-drop="${n}" aria-pressed="${n === drop}">${n}%</button>`).join("")}</div>
        <p class="muted">假设其余资产价格不变，按已披露的权重进行一次性冲击测算。</p>
      </section>
      <section class="panel result" id="stress-result" aria-live="polite">${stressResult()}</section>
    </div>
    <section class="panel stress-detail">
      <div class="card-top"><h2>${selectedStock().name} · 计算明细</h2>${button("explain", "解读结果", "spark", "ghost")}</div>
      <div class="table-scroll">${detailTable(selectedStock(), true)}</div>
    </section>`;
}
function detailTable(stock, includeShock = false) {
  return `<table><thead><tr><th>持有基金</th><th class="numeric">基金金额</th><th class="numeric">股占净值比</th><th class="numeric">已知敞口</th>${includeShock ? '<th class="numeric">估算损失</th>' : ""}</tr></thead><tbody>
    ${stock.parts
      .map(
        (
          p,
        ) => `<tr><td>${dot(p.fund)}${p.fund.shortName}</td><td class="numeric">${asYuan(p.fund.amount)}</td>
      <td class="numeric"><a class="link" target="_blank" rel="noopener" href="${p.fund.source}">${pct(p.weight)}${icon("source", 13)}</a></td>
      <td class="numeric">${asYuan(p.value)}</td>${includeShock ? `<td class="numeric">${asYuan((p.value * drop) / 100)}</td>` : ""}</tr>`,
      )
      .join("")}</tbody></table>`;
}
function sourcesPage() {
  return `<div class="page-title"><h1>数据来源</h1><span class="date">${icon("time", 16)}持仓截至 ${window.FUND_DATA.asOf}</span></div>
    <div class="panel notes">
      <h2>怎么算出组合里的股票占比？</h2>
      <p>将每笔基金金额乘以报告中该股票占基金净值的比例，合计后除以组合总金额。每只基金仅收录季报前十大股票，按股票代码合并。两只及以上基金同时披露的股票记作共同重仓。</p>
      <p>当前组合的已披露股票覆盖率为 <b>${pct(portfolio.coverage)}</b>。未出现在前十名的股票仍可能被持有。压力测试只计入可查到的敞口，假设其余资产价格不变。百分比与金额分别按原始值计算，显示时保留两位小数。</p>
    </div>
    <div class="source-list">${catalog
      .map(
        (f) => `<article class="panel source-card">
      <div class="card-top"><h2>${f.name}</h2><small>${f.code}</small></div>
      <p class="muted">${f.fullName}${window.FUND_DATA.period}报告</p>
      <div class="source-links"><button class="link" data-report="${f.code}">查看前十大持仓${icon("next", 14)}</button><a class="link" href="${f.source}" target="_blank" rel="noopener">${f.sourcePage} ${icon("source", 15)}</a></div>
    </article>`,
      )
      .join("")}</div>`;
}
function renderPage() {
  chartObserver.disconnect();
  const tab = activeTab();
  for (const link of $$("[data-nav]")) {
    if (link.dataset.nav === tab) {
      link.setAttribute("aria-current", "page");
      document.title = "基金透镜 · " + link.textContent;
    } else link.removeAttribute("aria-current");
  }
  main.innerHTML = tab === "stress" ? stressPage() : tab === "sources" ? sourcesPage() : overviewPage();
  if (tab === "overview") {
    tableRows();
    chartObserver.observe($(".flow-body"));
    drawFlows();
  } else if (tab === "stress") updateShock(drop);
}
function updateShock(value) {
  drop = Number(value);
  $("#drop").value = drop;
  $("#drop").style.setProperty("--amount", drop + "%");
  $("#drop-value").textContent = drop + "%";
  for (const b of $$("[data-drop]")) b.setAttribute("aria-pressed", Number(b.dataset.drop) === drop);
  $("#stress-result").innerHTML = stressResult();
  $(".stress-detail .table-scroll").innerHTML = detailTable(selectedStock(), true);
}
function showModal(title, body, actions = "") {
  modal.innerHTML = `<header class="dialog-header"><h2 id="dialog-title">${title}</h2>${closeButton}</header>
    <div class="dialog-body">${body}</div>${actions ? `<footer>${actions}</footer>` : ""}`;
  if (!modal.open) modal.showModal();
}
function stockInfo(code) {
  const s = portfolio.list.find((t) => t.code === code);
  if (!s) return;
  showModal(
    `${s.name} <small>${s.code}</small>`,
    `<p class="intro">已知敞口 <b>${asYuan(s.value)}</b>，占组合 <b>${pct(s.share)}</b>。点击占比可核对基金季报。</p>
    <div class="table-scroll">${detailTable(s)}</div>
    <p class="muted">本次仅统计各基金前十大股票，未披露部分未知。</p>`,
    `<button class="btn primary" data-test="${code}">${icon("test", 16)}压力测试</button>`,
  );
}
function reportInfo(code) {
  const f = findFund(code);
  showModal(
    f.name,
    `<p class="intro">${window.FUND_DATA.period} · ${f.sourcePage}</p>
    <table class="mini-table"><thead><tr><th>股票名称</th><th>代码</th><th class="numeric">占基金资产净值</th></tr></thead>
    <tbody>${f.holdings.map((h) => `<tr><td>${h.name}</td><td>${h.code}</td><td class="numeric">${pct(h.weight)}</td></tr>`).join("")}</tbody></table>`,
    `<a class="btn primary" href="${f.source}" target="_blank" rel="noopener">打开季报原文${icon("source", 15)}</a>`,
  );
}
function editPortfolio(adding = false, focusCode = "") {
  draft = entries.map((e) => ({ ...e }));
  if (adding) addToDraft();
  showModal(
    "编辑组合",
    `<p class="intro">选择基金并输入持有金额，组合权重会自动更新。</p>
    <div class="draft-labels"><span>基金</span><span>持有金额（元）</span></div>
    <div id="draft"></div>
    <div id="draft-summary"></div><div class="errors" role="alert"></div>`,
    button("close", "取消", "", "light") + button("save", "应用组合", "check", "primary"),
  );
  draftRows();
  const pos = focusCode ? draft.findIndex((e) => e.code === focusCode) : adding ? draft.length - 1 : 0;
  $("#draft input[data-index='" + pos + "']").select();
}
function addToDraft() {
  const spare = catalog.find((f) => !draft.some((e) => e.code === f.code));
  if (spare) draft.push({ code: spare.code, amount: 10000 });
}
function draftRows() {
  $("#draft").innerHTML =
    draft
      .map(
        (e, i) => `<div class="draft-row">
    <select aria-label="基金 ${i + 1}" data-index="${i}">${catalog
      .filter((f) => f.code === e.code || !draft.some((o) => o.code === f.code))
      .map(
        (f) =>
          `<option value="${f.code}" ${e.code === f.code ? "selected" : ""}>${f.shortName} · ${f.code}</option>`,
      )
      .join("")}</select>
    <input type="text" inputmode="decimal" aria-label="金额 ${i + 1}" maxlength="12" value="${escapeHTML(e.amount)}" data-index="${i}">
    <button data-delete="${i}" aria-label="移除${findFund(e.code).shortName}" class="iconbtn" ${draft.length === 1 ? "disabled" : ""}>${icon("trash", 17)}</button>
    </div>`,
      )
      .join("") +
    (draft.length < catalog.length ? button("draft-add", "添加基金", "plus", "ghost") : "");
  refreshDraft();
}
function refreshDraft() {
  const valid = draft.every((e) => /^\d{1,9}(?:\.\d{1,2})?$/.test(e.amount) && Number(e.amount) > 0);
  $("#modal .errors").textContent = valid
    ? ""
    : "每笔金额应在 0.01 至 999,999,999.99 元之间，最多两位小数。";
  $("#modal [data-action=save]").disabled = !valid;
  const after = valid ? analyze(draft.map((e) => ({ ...e, amount: Number(e.amount) }))) : null;
  $("#draft-summary").innerHTML = valid
    ? `<div><span>组合总额</span><strong>${asYuan(after.total)}</strong></div>
    <div><span>共同重仓</span>${portfolio.overlap.length} 只 → ${after.overlap.length} 只</div>
    <div><span>最大单股占比</span>${portfolio.list[0].name} ${pct(portfolio.list[0].share)} → ${after.list[0].name} ${pct(after.list[0].share)}</div>`
    : "";
}
function importDialog() {
  showModal(
    "导入持仓",
    `<p class="intro">使用 UTF-8 编码的 CSV 文件，表头为「基金代码,持有金额」。支持数据来源页中的 6 只基金，金额单位为元。</p>
    <div class="file-box"><label for="csv-input">${icon("upload", 25)}<strong>选择 CSV 文件</strong></label>
    <input type="file" id="csv-input" accept=".csv,text/csv"></div>
    <button class="link" data-action="template">${icon("download", 16)}下载示例模板</button>
    <div id="import-summary" aria-live="polite"></div><div class="errors" role="alert"></div>`,
    button("close", "取消", "", "light") + button("apply-import", "替换当前组合", "", "primary"),
  );
  $("[data-action=apply-import]").disabled = true;
  draft = null;
}
async function previewFile(input) {
  const file = input.files[0];
  const submit = $("[data-action=apply-import]");
  submit.disabled = true;
  $("#import-summary").textContent = "";
  $("#modal .errors").textContent = "";
  if (!file) return;
  try {
    if (file.size > 65536) throw Error("文件过大，请使用 64 KB 以内的模板文件。");
    const content = await file.text();
    if (!input.isConnected || input.files[0] !== file) return;
    draft = window.FundCSV.parse(content, catalog);
    const p = analyze(draft);
    $("#import-summary").textContent =
      `${p.funds.map((f) => f.shortName).join("、")}，合计 ${asYuan(p.total)}。确认后将替换当前组合。`;
    submit.disabled = false;
  } catch (error) {
    if (input.isConnected) $("#modal .errors").textContent = error.message;
  }
}
function templateDownload() {
  const a = document.createElement("a");
  a.download = "基金透镜-持仓模板.csv";
  a.href = URL.createObjectURL(
    new Blob([window.FundCSV.template(catalog)], { type: "text/csv;charset=utf-8" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
function exportReport() {
  const s = selectedStock();
  const shock = simulate(portfolio, s, drop);
  $("#printout").innerHTML = `<h1>基金透镜 · 组合分析报告</h1>
    <p>截至 ${window.FUND_DATA.asOf}　组合总额 ${asYuan(portfolio.total)}　披露覆盖率 ${pct(portfolio.coverage)}</p>
    <h2>基金配置与报告来源</h2>${portfolio.funds.map((f) => `<p><a href="${f.source}">${f.name} ${f.code}</a>　${asYuan(f.amount)}　${pct(f.share)}　${f.sourcePage}</p>`).join("")}
    <h2>单股压力测试 · ${s.name}下跌 ${drop}%</h2>
    <p>组合估算损失 ${asYuan(shock.loss)}，跌幅 ${pct(shock.rate)}，冲击后金额 ${asYuan(shock.remaining)}。</p>
    ${detailTable(s, true)}
    <h2>已披露的股票敞口 · ${portfolio.list.length} 只，其中共同重仓 ${portfolio.overlap.length} 只</h2>
    <p>仅统计季报前十大股票，未披露部分未知。假设其他资产价格不变，仅用于情景分析。</p>
    <table><thead><tr><th>股票</th><th>持有基金</th><th class="numeric">组合占比</th><th class="numeric">已知敞口</th></tr></thead>
    <tbody>${portfolio.list.map((t) => `<tr><td>${t.name} ${t.code}</td><td>${t.parts.map((p) => p.fund.shortName).join("、")}</td><td class="numeric">${pct(t.share)}</td><td class="numeric">${asYuan(t.value)}</td></tr>`).join("")}</tbody></table>`;
  window.print();
}

const actions = {
  edit: () => editPortfolio(),
  add: () => editPortfolio(true),
  "draft-add": () => {
    addToDraft();
    draftRows();
    $$("#draft input").at(-1).select();
  },
  save: () => savePortfolio(draft.map((e) => ({ code: e.code, amount: Number(e.amount) }))),
  close: () => (modal.open ? modal.close() : $("#chat").close()),
  reset: () =>
    showModal(
      "恢复示例组合",
      "<p>将替换当前持仓为创业板 ETF、人工智能 ETF 和双创 50 ETF 各 10,000 元。</p>",
      button("close", "取消", "", "light") + button("confirm-reset", "恢复示例", "", "primary"),
    ),
  "confirm-reset": () => {
    drop = 20;
    shockCode = "300308";
    savePortfolio(sample());
  },
  clear: () => {
    query = "";
    tableKind = "all";
    renderPage();
  },
  import: importDialog,
  template: templateDownload,
  "apply-import": () => savePortfolio(draft),
  export: exportReport,
  assistant: () => openAssistant(),
  explain: () => openAssistant(`${selectedStock().name}下跌${drop}%，哪只基金贡献的损失最大？`),
};
document.addEventListener("click", (event) => {
  const hit = event.target.closest(
    "[data-action],[data-fund],[data-stock],[data-test],[data-report],[data-sort],[data-delete],[data-flow],[data-table],[data-drop]",
  );
  if (!hit) return;
  const d = hit.dataset;
  if (d.action) actions[d.action]?.();
  else if (d.test) {
    modal.close();
    shockCode = d.test;
    if (activeTab() === "stress") renderPage();
    else location.hash = "stress";
  } else if (d.fund) editPortfolio(false, d.fund);
  else if (d.stock) stockInfo(d.stock);
  else if (d.report) reportInfo(d.report);
  else if (d.delete !== undefined) {
    draft.splice(Number(d.delete), 1);
    draftRows();
  } else if (d.flow) {
    chartKind = d.flow;
    for (const b of $$("[data-flow]")) b.setAttribute("aria-pressed", b.dataset.flow === chartKind);
    drawFlows();
  } else if (d.table) {
    tableKind = d.table;
    for (const b of $$("[data-table]")) b.setAttribute("aria-pressed", b.dataset.table === tableKind);
    tableRows();
  } else if (d.sort) {
    sortDirection = sortBy === d.sort ? -sortDirection : -1;
    sortBy = d.sort;
    tableRows();
  } else if (d.drop) updateShock(d.drop);
});
document.addEventListener("input", (event) => {
  const el = event.target;
  if (el.id === "stock-search") {
    query = el.value;
    tableRows();
  } else if (el.id === "drop") updateShock(el.value);
  else if (el.matches("input[data-index]")) {
    draft[el.dataset.index].amount = el.value;
    refreshDraft();
  }
});
document.addEventListener("change", (event) => {
  const el = event.target;
  if (el.id === "shock-stock") {
    shockCode = el.value;
    renderPage();
  } else if (el.id === "csv-input") previewFile(el);
  else if (el.matches("select[data-index]")) {
    draft[el.dataset.index].code = el.value;
    draftRows();
  }
});
document.addEventListener("keydown", (event) => {
  if (["Enter", " "].includes(event.key) && event.target.matches(".flow-target")) {
    event.preventDefault();
    stockInfo(event.target.dataset.stock);
  }
});
const tip = $("#chart-tip");
function clearTip() {
  tip.hidden = true;
  for (const n of $$(".ribbon.dim,.ribbon.lit")) n.classList.remove("dim", "lit");
}
function showTip(target, x, y) {
  const { from, stock } = target.dataset;
  if (target.dataset.tip) tip.textContent = target.dataset.tip;
  else {
    const f = portfolio.funds.find((f) => f.code === from);
    const s = portfolio.list.find((s) => s.code === stock);
    const p = s?.parts.find((p) => p.fund === f);
    tip.textContent = p
      ? `${f.shortName} → ${s.name}　${asYuan(p.value)}（基金内 ${pct(p.weight)}）`
      : s
        ? `${s.name}　${s.parts.length} 只基金 · ${asYuan(s.value)}`
        : `${f.name}　${asYuan(f.amount)}`;
    for (const r of $$(".ribbon")) {
      const match = (!from || from === r.dataset.from) && (!stock || stock === r.dataset.stock);
      r.classList.toggle("dim", !match);
      r.classList.toggle("lit", match);
    }
  }
  tip.hidden = false;
  tip.style.left = Math.max(8, Math.min(x + 14, innerWidth - tip.offsetWidth - 12)) + "px";
  tip.style.top = (y > tip.offsetHeight + 22 ? y - tip.offsetHeight - 12 : y + 18) + "px";
}
const tipTarget = ".ribbon,.flow-target,.flow-source,.hint";
main.addEventListener("pointermove", (e) => {
  const target = e.target.closest(tipTarget);
  if (target) showTip(target, e.clientX, e.clientY);
  else if (!tip.hidden) clearTip();
});
main.addEventListener("focusin", (e) => {
  if (e.target.matches(tipTarget)) {
    const box = e.target.getBoundingClientRect();
    showTip(e.target, box.x, box.y);
  }
});
main.addEventListener("focusout", clearTip);
main.addEventListener("pointerleave", clearTip);
window.addEventListener("scroll", clearTip, { passive: true });
window.addEventListener("click", clearTip);
window.addEventListener("hashchange", () => {
  if (modal.open) modal.close();
  if ($("#chat").open) $("#chat").close();
  renderPage();
  window.scrollTo(0, 0);
});
for (const dialog of $$("dialog"))
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    )
      dialog.close();
  });
renderPage();
