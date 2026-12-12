"use strict";
const catalog = window.FUND_DATA.funds;
const palette = ["#00ae98", "#537df5", "#a479eb", "#ed9250", "#db668c", "#449bbd"];
const sample = () => catalog.slice(0, 3).map((f) => ({ code: f.code, amount: 10000 }));
const findFund = (code) => catalog.find((f) => f.code === code);
const storageName = "fund-lens:portfolio:v1";

function readPortfolio() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageName));
    if (
      Array.isArray(saved) &&
      saved.length &&
      new Set(saved.map((f) => f.code)).size === saved.length &&
      saved.every(
        (f) =>
          findFund(f.code) && Number.isFinite(f.amount) && f.amount >= 0.01 && f.amount <= 999999999.99,
      )
    ) {
      return saved;
    }
  } catch {
    /* In a restricted browser the sample still works. */
  }
  return sample();
}

// Each contribution uses the fund's weight as a percentage of its own NAV.
// Round only for display, after combining the reported holdings.
function analyze(entries) {
  const funds = entries.map((entry, i) => ({
    ...findFund(entry.code),
    amount: entry.amount,
    color: palette[i],
  }));
  const total = funds.reduce((sum, f) => sum + f.amount, 0);
  const stocks = new Map();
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
  }
  const list = [...stocks.values()].sort((a, b) => b.value - a.value || a.code.localeCompare(b.code));
  const overlap = list.filter((stock) => stock.parts.length >= 2);
  const coverage = list.reduce((sum, s) => sum + s.share, 0);
  return { funds, total, list, overlap, coverage };
}

function simulate(portfolio, stock, drop) {
  const loss = (stock.value * drop) / 100;
  const parts = stock.parts
    .map((p) => ({ ...p, loss: (p.value * drop) / 100 }))
    .sort((a, b) => b.value - a.value);
  return { loss, rate: (100 * loss) / portfolio.total, remaining: portfolio.total - loss, parts };
}

const valueFormat = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const money = (n) => valueFormat.format(n);
const pct = (n) => n.toFixed(2) + "%";
const asYuan = (n) => "¥" + money(n);
const escapeHTML = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
