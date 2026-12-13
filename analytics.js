"use strict";
const snapshots = Object.values(window.FUND_SNAPSHOTS || { current: window.FUND_DATA }).sort((a, b) =>
  b.asOf.localeCompare(a.asOf) || Number(b.full) - Number(a.full),
);
// A full report and a quarterly report can have the same period end.
const reportKind = (s) => s.kind || (s.full
  ? (s.asOf.endsWith("06-30") ? "mid" : "annual")
  : "q" + Number(s.asOf.slice(5, 7)) / 3);
const snapshotId = (s) => s.kind ? s.asOf + "-" + s.kind : s.asOf;
const snapshotFor = (id) => snapshots.find((s) => snapshotId(s) === id);
const fundAt = (s, code) => s.funds.find((f) => f.code === code);
const allPresent = (s, allocation) => allocation.every((e) => fundAt(s, e.code));
const storageName = "fund-lens:portfolio:v1";
const dateKey = "fund-lens:period:v1";
const palette = ["#00ae98", "#537df5", "#a479eb", "#ed9250", "#db668c", "#449bbd"];
let catalog = window.FUND_DATA.funds;
const findFund = (code) => fundAt(window.FUND_DATA, code);
const sample = () => ["159915", "159819", "159781"].map((code) => ({ code, amount: 10000 }));

function useSnapshot(s) {
  window.FUND_DATA = s;
  catalog = s.funds;
}

// Read the allocation before choosing a period. Never silently drop a missing fund.
function readPortfolio() {
  let savedDate;
  let allocation = sample();
  try {
    savedDate = localStorage.getItem(dateKey);
    const saved = JSON.parse(localStorage.getItem(storageName));
    if (
      Array.isArray(saved) &&
      saved.length &&
      new Set(saved.map((f) => f.code)).size === saved.length &&
      saved.every((f) => Number.isFinite(f.amount) && f.amount >= 0.01 && f.amount <= 999999999.99) &&
      snapshots.some((s) => allPresent(s, saved))
    )
      allocation = saved;
  } catch {
    /* Browser storage is optional. */
  }
  const matches = snapshots.filter((s) => allPresent(s, allocation));
  useSnapshot(matches.find((s) => snapshotId(s) === savedDate) || matches.find((s) => s.full) || matches[0]);
  return allocation;
}
function analyze(entries, snapshot = window.FUND_DATA) {
  const funds = entries.map((entry, i) => {
    const fund = fundAt(snapshot, entry.code);
    if (!fund) throw Error("本期没有基金 " + entry.code + " 的持仓明细");
    return { ...fund, amount: entry.amount, color: palette[i] || `hsl(${(i * 137.5) % 360} 56% 49%)` };
  });
  const total = funds.reduce((sum, f) => sum + f.amount, 0);
  const stocks = new Map(),
    sectors = new Map();
  for (const fund of funds) {
    fund.share = (100 * fund.amount) / total;
    for (const h of fund.holdings) {
      if (!stocks.has(h.code)) stocks.set(h.code, { code: h.code, name: h.name, parts: [], value: 0 });
      const s = stocks.get(h.code);
      const value = (fund.amount * h.weight) / 100;
      s.parts.push({ fund, weight: h.weight, value });
      s.value += value;
      s.share = (100 * s.value) / total;
    }
    for (const h of fund.industries || []) {
      if (!sectors.has(h.name)) sectors.set(h.name, { name: h.name, value: 0, parts: [] });
      const s = sectors.get(h.name),
        value = (fund.amount * h.weight) / 100;
      s.value += value;
      s.parts.push({ fund, weight: h.weight, value });
      s.share = (100 * s.value) / total;
    }
  }
  const list = [...stocks.values()].sort((a, b) => b.value - a.value || a.code.localeCompare(b.code));
  const industries = [...sectors.values()].filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
  return {
    funds,
    total,
    list,
    industries,
    overlap: list.filter((s) => s.parts.length >= 2),
    coverage: list.reduce((sum, s) => sum + s.share, 0),
  };
}

function simulateBasket(portfolio, scenarios) {
  const seen = new Set(),
    byFund = new Map();
  let loss = 0;
  for (const { stock, drop } of scenarios) {
    if (
      !portfolio.list.includes(stock) ||
      seen.has(stock.code) ||
      !Number.isFinite(drop) ||
      drop < 0 ||
      drop > 100
    )
      throw Error("请检查股票和跌幅");
    seen.add(stock.code);
    for (const p of stock.parts) {
      if (!byFund.has(p.fund.code)) byFund.set(p.fund.code, { fund: p.fund, value: 0, loss: 0, weight: 0 });
      const part = byFund.get(p.fund.code);
      part.value += p.value;
      part.weight += p.weight;
      part.loss += (p.value * drop) / 100;
      loss += (p.value * drop) / 100;
    }
  }
  const parts = [...byFund.values()].sort((a, b) => b.loss - a.loss || b.value - a.value);
  return { loss, rate: (100 * loss) / portfolio.total, remaining: portfolio.total - loss, parts };
}
function simulate(portfolio, stock, drop) {
  return simulateBasket(portfolio, [{ stock, drop }]);
}

// Compare only identically weighted combinations. An absent row in a top-ten
// list tells us nothing about its weight. Preserve known subtotals separately.
function compareHoldings(entries, earlier, later) {
  const before = analyze(entries, earlier),
    after = analyze(entries, later);
  const a = new Map(before.list.map((t) => [t.code, t])),
    b = new Map(after.list.map((t) => [t.code, t]));
  function cell(snapshot, stock) {
    const exact = snapshot.full || stock?.parts.length === entries.length;
    return { exact, share: stock?.share ?? 0, found: !!stock };
  }
  return [...new Set([...a.keys(), ...b.keys()])]
    .map((code) => {
      const left = cell(earlier, a.get(code)),
        right = cell(later, b.get(code));
      return {
        code,
        name: (b.get(code) || a.get(code)).name,
        left,
        right,
        change: left.exact && right.exact ? right.share - left.share : null,
      };
    })
    .sort(
      (a, b) =>
        (a.change === null) - (b.change === null) ||
        Math.abs(b.change) - Math.abs(a.change) ||
        b.right.share - a.right.share ||
        b.left.share - a.left.share,
    );
}
const valueFormat = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n) => valueFormat.format(n);
const pct = (n) => (n > 0 && n < 0.005 ? "<0.01%" : n.toFixed(2) + "%");
const asYuan = (n) => (n > 0 && n < 0.005 ? "<¥0.01" : "¥" + money(n));
const escapeHTML = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
