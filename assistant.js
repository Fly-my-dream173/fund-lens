"use strict";
const chat = $("#chat");
const workerURL = (window.FUND_WORKER_URL || "").trim().replace(/\/+$/, "");
const defaultModel = "gpt-6.2-sol";
const flashModel = "glm-4.7-flash";
const modelLabels = {
  [defaultModel]: "GPT-6.2 Sol",
  [flashModel]: "GLM-4.7-Flash",
  "glm-5.4": "GLM-5.4",
  local: "本地计算",
};
let chatModel = workerURL ? defaultModel : "local";
const needsCode = () => chatModel !== "local" && chatModel !== flashModel;
const conversations = new Map();
const effortLabels = {
  low: "低 · Low",
  medium: "中 · Medium",
  high: "高 · High",
  xhigh: "超高 · XHigh",
  max: "最高 · Max",
};
let reasoningEffort = "medium";
let classroomCode = "";
let historyItems = [];
let pending = null;
let previousStock = null;
let lastDrop = null;

function resetConversation(allModels = true) {
  pending?.abort();
  if (allModels) conversations.clear();
  else conversations.delete(chatModel);
  historyItems = [];
  previousStock = null;
  lastDrop = null;
  if (chat.open) renderAssistant();
}
function openAssistant(suggested = "") {
  renderAssistant();
  chat.showModal();
  $("#question").value = suggested;
  if (needsCode() && !classroomCode) $("#class-code").focus();
  else $("#question").focus();
}
function switchModel(next) {
  if (pending || !Object.hasOwn(modelLabels, next) || next === chatModel) return;
  // Keep the draft, but never forward one provider's conversation to another.
  const draft = $("#question").value;
  conversations.set(chatModel, { historyItems, previousStock, lastDrop });
  chatModel = next;
  const saved = conversations.get(next);
  historyItems = saved?.historyItems ?? [];
  previousStock = saved?.previousStock ?? null;
  lastDrop = saved?.lastDrop ?? null;
  if (!needsCode()) classroomCode = "";
  renderAssistant();
  $("#question").value = draft;
  $(needsCode() && !classroomCode ? "#class-code" : "#question").focus();
}
function renderAssistant() {
  const online = chatModel !== "local";
  const isGPT = chatModel === defaultModel;
  const isFlash = chatModel === flashModel;
  const s = activeTab() === "stress" ? selectedStock() : portfolio.list[0];
  const suggestions = [
    "哪些股票被多只基金共同持有？",
    activeTab() === "stress" ? "解读当前压力测试" : `${s.name}（${s.code}）下跌${drop}%，我会损失多少？`,
    "我的组合集中在哪些行业？",
  ];
  chat.innerHTML = `<div class="dialog-header"><h2 id="chat-title">${icon("spark", 21)}组合助手</h2>
    ${
      workerURL
        ? `<select id="chat-model" aria-label="选择模型">
      ${Object.entries(modelLabels)
        .map(
          ([value, label]) =>
            `<option value="${value}" ${value === chatModel ? "selected" : ""}>${label}${value === flashModel ? " · 免费" : ""}</option>`,
        )
        .join("")}
    </select>`
        : '<span class="chat-badge">本地计算</span>'
    }${closeButton}</div>
    ${
      online
        ? `<div class="chat-settings">
          <div class="chat-options">
            ${
              isFlash
                ? '<span class="chat-badge">免费 · 无需课堂口令</span>'
                : '<button type="button" class="link" id="use-flash">免口令试用 Flash →</button>'
            }
            ${
              isGPT
                ? `<label class="effort-setting">思考强度
              <select id="reasoning-effort" aria-describedby="effort-hint">
                ${Object.entries(effortLabels)
                  .map(
                    ([value, label]) =>
                      `<option value="${value}" ${value === reasoningEffort ? "selected" : ""}>${label}</option>`,
                  )
                  .join("")}
              </select>
            </label>`
                : isFlash
                  ? "<span>全站每日 50 次</span>"
                  : '<span class="billing-hint">资源包不足时可能扣费</span>'
            }
          </div>
          ${isGPT ? '<p id="effort-hint" role="status" hidden>较高强度可能耗时更长，消耗更多额度。</p>' : ""}
          ${needsCode() ? '<input id="class-code" type="password" placeholder="输入课堂口令" aria-label="课堂口令" maxlength="128" autocomplete="off">' : ""}
          <p>提问时向${isGPT ? " OpenAI " : "智谱"}发送问题、相关持仓摘要与近期对话片段。</p>
        </div>`
        : ""
    }
    <div id="messages" role="log" aria-label="问答记录"></div>
    <div class="chat-actions">${suggestions.map((q) => `<button data-question="${escapeHTML(q)}">${escapeHTML(q)}</button>`).join("")}</div>
    <form class="ask-form"><textarea id="question" aria-label="输入问题" placeholder="输入股票名称、跌幅或持仓问题…" rows="2" required maxlength="500"></textarea>
      <button class="btn primary" type="submit" aria-label="发送问题">${icon("send", 18)}</button></form>
    <div class="ask-controls"><span>${online ? "按所选报告期分析" : "本地按规则计算，不调用模型"}</span><button class="link" id="clear-chat">清空对话</button></div>`;
  if ($("#chat-model")) $("#chat-model").onchange = (e) => switchModel(e.target.value);
  if ($("#use-flash")) $("#use-flash").onclick = () => switchModel(flashModel);
  if ($("#reasoning-effort")) {
    const effort = $("#reasoning-effort");
    const updateEffort = () => {
      reasoningEffort = effort.value;
      $("#effort-hint").hidden = !["high", "xhigh", "max"].includes(reasoningEffort);
    };
    effort.onchange = updateEffort;
    updateEffort();
  }
  if ($("#class-code")) {
    $("#class-code").value = classroomCode;
    $("#class-code").oninput = (e) => {
      classroomCode = e.target.value;
    };
  }
  addBubble(
    "assistant",
    `${window.FUND_DATA.period} · ${window.FUND_DATA.full ? "完整股票表" : "前十大股票"}。可查全库，例如“哪些基金持有${s.name}（${s.code}）？”也可以比较近三期持仓，或同时模拟多只股票下跌。`,
  );
  for (const m of historyItems) {
    const bubble = addBubble(m.role, m.content);
    if (m.action) addResultLink(bubble, m.action);
  }
  $(".ask-form").onsubmit = (e) => {
    e.preventDefault();
    submitQuestion();
  };
  $("#question").onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submitQuestion();
    }
  };
  $("#clear-chat").onclick = () => resetConversation(false);
  for (const b of $$("[data-question]"))
    b.onclick = () => {
      $("#question").value = b.dataset.question;
      submitQuestion();
    };
}

function addBubble(role, content) {
  const el = document.createElement("div");
  el.className = "bubble " + role;
  if (role === "assistant") el.innerHTML = `<span class="bot-icon">${icon("spark", 16)}</span>`;
  const p = document.createElement("p");
  p.textContent = content;
  el.appendChild(p);
  $("#messages").appendChild(el);
  $("#messages").scrollTop = $("#messages").scrollHeight;
  return el;
}

// A stock can be absent from the current portfolio but present in a different
// fund or an older full report. Keep a local name/code index across all dates.
const stockNames = new Map();
function mentionedStocks(text, reports, funds, reverse) {
  if (!stockNames.size) {
    for (const report of snapshots) {
      for (const fund of report.funds) {
        for (const { name, code } of fund.holdings) {
          const normalizedName = name.normalize("NFKC").replace(/\s+/g, "");
          if (!stockNames.has(normalizedName)) stockNames.set(normalizedName, new Set());
          stockNames.get(normalizedName).add(code);
        }
      }
    }
  }
  const matches = [];
  const normalized = text.normalize("NFKC");
  const compact = normalized.replace(/\s+/g, "");
  const tickers = [...normalized.matchAll(/(?<!\d)\d{5,6}(?![\d元块])/g)];
  for (const match of tickers) {
    const code = match[0];
    if (!snapshots.some((s) => reverseIndex(s).has(code))) continue;
    const index = normalized.slice(0, match.index).replace(/\s+/g, "").length;
    matches.push({ codes: [code], index, end: index + code.length });
  }
  for (const [name, variants] of stockNames) {
    const index = compact.indexOf(name);
    if (index === -1) continue;
    const explicit = tickers.map((m) => m[0]).filter((code) => variants.has(code));
    let codes = explicit.length ? explicit : [...variants];
    if (!explicit.length && codes.length > 1) {
      const wantsHK = /港股|H股/i.test(text),
        wantsA = /A股/i.test(text);
      const heldCodes = funds.length ? funds : portfolio.funds.map((f) => f.code);
      if (wantsHK !== wantsA) {
        const matching = codes.filter((code) => code.length === (wantsHK ? 5 : 6));
        if (matching.length) codes = matching;
      } else if (!reverse && !wantsHK && !/跨市场/.test(text)) {
        const held = codes.filter((code) =>
          reports.some((report) =>
            reverseIndex(report)
              .get(code)
              ?.parts.some((part) => heldCodes.includes(part.fund.code)),
          ),
        );
        if (held.length === 1) codes = held;
      }
    }
    matches.push({ codes, index, end: index + name.length });
  }
  // Prefer the longer name when one listed company name contains another.
  matches.sort((a, b) => a.index - b.index || b.end - a.end);
  const found = new Set();
  let end = 0;
  for (const hit of matches) {
    if (hit.index < end) continue;
    for (const code of hit.codes) found.add(code);
    end = hit.end;
  }
  return [...found];
}

function requestedReports(question) {
  const yearNow = new Date().getFullYear();
  const text = question
    .normalize("NFKC")
    .replace(/去年/g, " " + (yearNow - 1) + "年")
    .replace(/今年/g, " " + yearNow + "年");
  const recent = /[三3]期/.test(text);
  const latest = /最新|最近一期|最近的报告/.test(text);
  const history = /历次|历年|历史|各期|所有报告|全部报告/.test(text);
  const matched = new Set();
  const missing = [];
  const select = (label, test, many = false) => {
    const found = snapshots.filter(test);
    if (!found.length) missing.push(label);
    for (const report of many ? found : found.slice(0, 1)) matched.add(report);
  };

  // A year applies to subsequent report names until another year is named.
  // A bare date prefers the full table. An explicit quarter never uses that table.
  const tokens =
    /(?<!\d)(20\d{2})(?=年|[-./]|Q|第?[一二三四1-4]季|中报|半年报|\s|$)(?:[-./年](\d{1,2})[-./月](\d{1,2})日?)?|(?<!\d)(1[012]|0?[1-9])月|年末|年底|半年末|Q[1-4]|第?(?:[一二三四]|(?<!\d{5})[1-4])季[度报]?|季报|季度报告|中报|中期|半年度|半年报|年度|年报/gi;
  let year = "",
    monthDay = "",
    pendingLabel = "";
  const inPeriod = (r) => r.asOf.startsWith(year) && r.asOf.slice(5).startsWith(monthDay);
  const withYear = (token) => (year ? year + (token.startsWith("年") ? "" : "年") + token : token);
  const finishDate = () => {
    if (pendingLabel) select(pendingLabel, inPeriod, (!monthDay && !latest) || history);
    monthDay = pendingLabel = "";
  };
  for (const [token, y, m, d, month] of text.matchAll(tokens)) {
    if (y) {
      finishDate();
      year = y;
      monthDay = m ? m.padStart(2, "0") + "-" + d.padStart(2, "0") : "";
      pendingLabel = token;
    } else if (month || /末|底/.test(token)) {
      if (monthDay) finishDate();
      monthDay = month ? month.padStart(2, "0") : token === "半年末" ? "06" : "12";
      pendingLabel = withYear(token);
    } else {
      const quarter = token.match(/[一二三四1-4]/)?.[0];
      let kind;
      if (quarter) kind = "q" + (Number(quarter) || "一二三四".indexOf(quarter) + 1);
      else if (/季/.test(token)) kind = "q";
      else kind = /中|半/.test(token) ? "mid" : "annual";
      select(withYear(token), (r) => inPeriod(r) && reportKind(r).startsWith(kind), history || recent);
      monthDay = pendingLabel = "";
    }
  }
  finishDate();
  if (missing.length) return { missing: missing.join("、") };
  let reports = snapshots.filter((r) => matched.has(r));
  if (!reports.length) {
    const full = /全持仓|完整持仓|完整股票|全部持仓/.test(text) && !/区别|差别|前十/.test(text);
    if (full) reports = snapshots.filter((r) => r.full);
    else if (latest || history || recent || /持仓变化|仓位变化|变动|趋势/.test(text)) reports = snapshots;
    else return { reports: [window.FUND_DATA], explicit: false };
    if (!reports.length) return { missing: "完整股票表" };
  }
  if (recent) reports = reports.slice(0, 3);
  else if (latest && !matched.size) reports = reports.slice(0, 1);
  return { reports, explicit: true };
}

function chatReportTitle(report) {
  return report.asOf + " · " + reportLabel(report).slice(5);
}

function disclosure(report) {
  return report.full ? "完整股票表" : "前十大股票";
}

// A fund identifier can also be an A-share ticker. A bare ambiguous number
// needs a qualifier before it can be used in either calculation.
function requestedFunds(question) {
  const text = question.normalize("NFKC");
  const matches = text.matchAll(/(?<!\d)\d{6}(?![\d元块])/g);
  const codes = new Set();
  for (const match of matches) {
    const code = match[0];
    if (!snapshots.some((report) => fundAt(report, code))) continue;
    if (snapshots.some((report) => reverseIndex(report).has(code))) {
      const before = text.slice(0, match.index).trimEnd();
      const after = text.slice(match.index + code.length).trimStart();
      if (
        /股票(代码)?$/.test(before) ||
        /^(股票|下跌|跌|的敞口)/.test(after) ||
        /(持有|买了|反查)$/.test(before) ||
        codes.size
      )
        continue;
      if (
        !/基金(代码)?$/.test(before) &&
        !/^(基金|持有|中报|中期|半年报|年报|季报|第?[一二三四1-4]季|Q[1-4]|持仓|的持仓)/i.test(after)
      ) {
        return { ambiguous: code };
      }
    }
    codes.add(code);
  }
  return { codes: [...codes] };
}

function lookupFundReports(fundCodes, stockCodes, reports, question) {
  const rows = [];
  for (const report of reports) {
    for (const code of fundCodes) {
      const fund = fundAt(report, code);
      if (!fund) {
        rows.push(chatReportTitle(report) + " · 本库未收录该期 " + code + " 的报告，持仓未知。");
        continue;
      }
      const title = chatReportTitle(report) + " · " + fund.shortName + "（" + code + "）";
      if (!stockCodes.length && /行业|板块/.test(question)) {
        const sectors = (fund.industries || []).toSorted((a, b) => b.weight - a.weight);
        rows.push(
          title +
            " · 占基金净值比例最高的行业\n" +
            (sectors
              .slice(0, 5)
              .map((s) => s.name + " " + pct(s.weight))
              .join("\n") || "缺少行业数据。"),
        );
        continue;
      }
      const scope = title + " · " + disclosure(report) + "\n";
      const line = (stock) =>
        stock.name +
        "（" +
        stock.code +
        "）占基金净值 " +
        pct(stock.weight) +
        "，第 " +
        (stock.rank ?? fund.holdings.indexOf(stock) + 1) +
        " 位。";
      if (stockCodes.length) {
        rows.push(
          scope +
            stockCodes
              .map((ticker) => {
                const stock = fund.holdings.find((item) => item.code === ticker);
                if (stock) return line(stock);
                return ticker + (report.full ? " 未列在该基金当期股票表中。" : " 未上榜，实际持仓未知。");
              })
              .join("\n"),
        );
        continue;
      }
      const tail = /长尾|非前十|前十以外|前十之外/.test(question);
      const items = tail ? fund.holdings.slice(10) : fund.holdings;
      const list =
        tail && !report.full
          ? "前十以外的持仓未知。"
          : (tail ? "前十之外" : "已披露") +
            "共 " +
            items.length +
            " 只股票" +
            (items.length > 10 ? "，按持仓排名列出其中 10 只" : "") +
            "。\n" +
            items.slice(0, 10).map(line).join("\n");
      rows.push(scope + list);
    }
  }
  return rows.join("\n\n");
}

function lookupReports(codes, reports) {
  const results = [];
  for (const report of reports) {
    for (const code of codes) {
      const stock = reverseIndex(report).get(code);
      const rows = stock?.parts || [];
      const title =
        chatReportTitle(report) + " · " + disclosure(report) + " · " + (stock?.name || "") + " " + code;
      if (!rows.length) {
        results.push(title + (report.full ? "，基金库未列出。" : "，未上榜，实际持仓未知。"));
        continue;
      }
      results.push(
        title +
          "，" +
          rows.length +
          " 只基金披露。\n" +
          rows
            .slice(0, 8)
            .map(
              ({ fund, weight, rank }) =>
                fund.shortName + "（" + fund.code + "） " + pct(weight) + " · 第 " + rank + " 位",
            )
            .join("\n") +
          (rows.length > 8 ? "\n仅列权重最高的 8 只。" : ""),
      );
    }
  }
  return (
    "全库反查 · 各股占对应基金净值的比例。仅统计各期已收录的基金，未收录的基金持仓未知。\n\n" +
    results.join("\n\n") +
    (reports.length > 1 ? "\n\n各期披露范围不同。历史仓位仅对应当时的报告日，不能沿用到最新一期。" : "")
  );
}

function coverageSummary(reports) {
  return (
    reportPortfolios(
      reports,
      (view, report) => disclosure(report) + "覆盖组合 " + pct(view.coverage) + "。",
    ) +
    "\n\n季度报告仅列前十大股票，未上榜的股票也可能持有。中报、年报列出完整股票表，其余部分可能含债券、现金等。" +
    "\n历史完整持仓不能补作最新持仓。"
  );
}

function reportPortfolios(reports, describe) {
  return reports
    .map((report) => {
      const date = chatReportTitle(report) + " · ";
      if (!allPresent(report, portfolio.funds))
        return date + "本期未收录部分所选基金的报告，无法完整比较。";
      const view = report === window.FUND_DATA ? portfolio : analyze(portfolio.funds, report);
      return date + describe(view, report);
    })
    .join("\n\n");
}

function stockHistorySummary(codes, reports) {
  return (
    "按当前基金组合和金额回算各期披露敞口，仓位仅代表当时。\n\n" +
    reportPortfolios(
      reports,
      (view, report) =>
        disclosure(report) +
        "\n" +
        codes
          .map((code) => {
            const stock = view.list.find((s) => s.code === code);
            if (!stock) return code + (report.full ? "，组合内未列出。" : "，未上榜，实际持仓未知。");
            const partial = !report.full && stock.parts.length < view.funds.length;
            return (
              stock.name +
              "（" +
              code +
              "）" +
              (partial ? "至少 " : "占组合 ") +
              pct(stock.share) +
              " · " +
              asYuan(stock.value) +
              " · " +
              stock.parts.length +
              " 只基金披露" +
              (partial ? "，其余基金的仓位未知。" : "。")
            );
          })
          .join("\n"),
    ) +
    "\n\n不能把旧仓位沿用到最新一期。"
  );
}

function industrySummary(question, view) {
  const industries = view.industries || [];
  if (!industries.length) return "本期组合缺少可核对的行业数据。";
  const top = industries.slice(0, 3);
  const named = industries.filter((item) => question.includes(item.name));
  const rows = named.length ? named : industries.slice(0, 8);
  return (
    "按报告的行业分布表计算，分母为组合总额。\n" +
    "第一大行业为" +
    top[0].name +
    "，占 " +
    pct(top[0].share) +
    "。前 " +
    top.length +
    " 大行业合计占 " +
    pct(top.reduce((sum, item) => sum + item.share, 0)) +
    "。\n\n" +
    rows.map((item) => item.name + "　" + pct(item.share) + " · " + asYuan(item.value)).join("\n")
  );
}

function sharedSummary(view = portfolio, report = window.FUND_DATA) {
  const common = view.overlap;
  if (!common.length) return "本期所选基金的" + disclosure(report) + "中，没有两只基金同时披露的股票。";
  return (
    "有 " +
    common.length +
    " 只股票出现在至少两只基金的" +
    disclosure(report) +
    "中，已知敞口合计占组合 " +
    pct(common.reduce((n, stock) => n + stock.share, 0)) +
    "。\n\n" +
    common
      .slice(0, 10)
      .map((s) => s.name + "（" + s.code + "）　" + s.parts.length + " 只基金 · " + pct(s.share))
      .join("\n") +
    (common.length > 10 ? "\n按已知敞口列出前 10 只，可在共同持有清单查看全部。" : "")
  );
}

function tailSummary(view, report) {
  if (!report.full) return "季度报告仅列前十大股票，长尾持仓未知。请查看中报或年报。";
  const topTen = new Set(view.funds.flatMap((f) => f.holdings.slice(0, 10).map((h) => h.code)));
  const tail = view.list.filter((s) => !topTen.has(s.code));
  return (
    "未进入任何所选基金前十的股票共有 " +
    tail.length +
    " 只，合计占组合 " +
    pct(tail.reduce((sum, s) => sum + s.share, 0)) +
    "。\n" +
    tail
      .slice(0, 8)
      .map((s) => s.name + "（" + s.code + "） " + pct(s.share))
      .join("\n")
  );
}

function shockSummary(shocks) {
  const basket = shocks.length > 1;
  const first = shocks[0];
  const result = basket ? simulateBasket(portfolio, shocks) : simulate(portfolio, first.stock, first.drop);
  const leaders = result.parts.filter((p) => Math.abs(p.loss - result.parts[0].loss) < 0.000001);
  const leader =
    result.loss > 0 ? "其中" + leaders.map((p) => p.fund.shortName).join("、") + "贡献的损失最大。" : "";
  const conditions =
    shocks
      .slice(0, 8)
      .map((s) => s.stock.name + "（" + s.stock.code + "）下跌 " + s.drop + "%")
      .join("、") + (shocks.length > 8 ? "等共 " + shocks.length + " 只股票按设定幅度下跌" : "");
  return (
    "假设" +
    conditions +
    "，其余资产价格不变，组合估算损失 " +
    asYuan(result.loss) +
    "，占组合 " +
    pct(result.rate) +
    "。" +
    leader +
    "\n\n" +
    result.parts
      .map(
        (p) =>
          p.fund.shortName +
          "　" +
          (basket ? "合计 " : asYuan(p.value) + " × " + first.drop + "% ≈ ") +
          asYuan(p.loss),
      )
      .join("\n") +
    "\n\n仅计入 " +
    chatReportTitle(window.FUND_DATA) +
    " " +
    disclosure(window.FUND_DATA) +
    "披露的敞口。"
  );
}

function questionScenario(q) {
  const { reports, missing, explicit: periodSpecified } = requestedReports(q);
  if (missing) return { hits: [], summary: "本库尚未收录「" + missing + "」，无法查询对应持仓。" };
  const historical = reports.length > 1 || reports[0] !== window.FUND_DATA;
  const reverse =
    /全库|反查|基金库|哪[些几只家个].{0,4}基金.*(持有|持仓|持股|买了|有)|哪[些几只家个].{0,3}持有|被哪些基金|哪些基金有/.test(
      q,
    );
  const funds = requestedFunds(q);
  if (funds.ambiguous)
    return {
      hits: [],
      summary: funds.ambiguous + " 同时是库中的基金代码和股票代码。请注明“基金”或“股票”。",
    };
  const codes = mentionedStocks(q, reports, funds.codes, reverse).filter(
    (code) => !funds.codes.includes(code),
  );
  const hits = codes.map((code) => portfolio.list.find((s) => s.code === code)).filter(Boolean);
  const rates = [...q.normalize("NFKC").matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]));
  const followUp =
    /它|这只|这股|再跌|如果跌|如果下跌|改成|改为|贡献|损失最多|下跌多少|跌幅|那跌|该股|当前|解读|^\d+(\.\d+)?[%％]/.test(
      q,
    );
  const fallback = activeTab() === "stress" ? selectedStock() : previousStock;
  const stock = hits[0] || (!codes.length && followUp ? fallback : null);
  const rate = rates[0] ?? (!hits.length && previousStock === stock ? lastDrop : null) ?? drop;
  const scenario = { stock, hits, rate, explicitRate: rates.length > 0, periodSpecified };
  const asksShock = rates.length || /下跌|跌幅|跌了|损失|压力测试|冲击/.test(q);
  const unknownCode = (q.normalize("NFKC").match(/(?<!\d)\d{5,6}(?![\d元块])/g) || []).find(
    (code) => !codes.includes(code) && !funds.codes.includes(code),
  );
  if (unknownCode)
    return {
      ...scenario,
      summary: unknownCode + " 未出现在库内股票清单中，请核对代码。未披露的敞口未知。",
    };
  if (codes.length > 6) return { ...scenario, summary: "请一次指定不超过 6 只股票。" };
  if (codes.length > 1) {
    const names = codes.map((code) => snapshots.map((r) => reverseIndex(r).get(code)).find(Boolean)?.name);
    const explicit = q.normalize("NFKC").match(/(?<!\d)\d{5,6}(?!\d)/g) || [];
    if (new Set(names).size < codes.length && !codes.every((code) => explicit.includes(code))) {
      return {
        ...scenario,
        summary:
          "查到同名的不同证券。请指定股票代码，再计算敞口或损失。\n" +
          codes.map((code, i) => names[i] + "（" + code + "）").join("\n"),
      };
    }
  }
  if (funds.codes.length > 3) return { ...scenario, summary: "请一次指定不超过 3 只基金。" };
  if (funds.codes.length) {
    return { ...scenario, summary: lookupFundReports(funds.codes, codes, reports, q) };
  }
  if (
    !codes.length &&
    (/行业|板块/.test(q) || portfolio.industries.some((item) => q.includes(item.name)))
  ) {
    return { ...scenario, summary: reportPortfolios(reports, (view) => industrySummary(q, view)) };
  }
  if (!codes.length && /长尾|非前十|前十以外|前十之外/.test(q)) {
    return { ...scenario, summary: reportPortfolios(reports, tailSummary) };
  }
  if (!codes.length && /覆盖|未披露|未知|不在前十|没披露|完整持仓|披露范围|区别|差别/.test(q)) {
    return { ...scenario, summary: coverageSummary(periodSpecified ? reports : snapshots) };
  }
  if (codes.length && (reverse || historical || hits.length < codes.length)) {
    let dates = reports;
    if (hits.length < codes.length && !periodSpecified && !reverse) dates = snapshots;
    const note =
      asksShock && (historical || hits.length < codes.length)
        ? "请先在页面选择对应报告期和持有该股的基金，再运行压力测试。\n\n"
        : "";
    const reverseCode =
      codes.length === 1 && dates.includes(window.FUND_DATA) && reverseIndex(window.FUND_DATA).has(codes[0])
        ? codes[0]
        : null;
    if (periodSpecified && !reverse)
      return { ...scenario, summary: note + stockHistorySummary(codes, dates) };
    return { ...scenario, summary: note + lookupReports(codes, dates), reverseCode };
  }
  if (!codes.length && historical && /共同|重叠|重合|重仓股有哪些/.test(q)) {
    return { ...scenario, summary: reportPortfolios(reports, sharedSummary) };
  }
  if (!codes.length && historical) {
    return { ...scenario, summary: coverageSummary(reports) + "\n如需查各期持仓，请指定股票名称或代码。" };
  }
  if (/上涨|上升|涨幅|涨了|涨到|涨\s*\d|卖出|买入|加仓|减仓|调仓|预测|推荐/.test(q)) {
    return {
      ...scenario,
      summary: "本地计算支持已披露股票查询和下跌测试。调整基金配置可在「我的组合」中点「编辑」。",
    };
  }
  if (
    /当前|解读|这一组/.test(q) &&
    activeTab() === "stress" &&
    !codes.length &&
    !rates.length &&
    /测试|情景|损失|冲击|跌幅/.test(q)
  ) {
    return { ...scenario, shocks: currentShocks() };
  }
  if (rates.some((value) => value > 100))
    return { ...scenario, summary: "跌幅范围是 0% 至 100%，请重新指定。" };
  if (hits.length > 1 && !asksShock) {
    return {
      ...scenario,
      summary: hits
        .map(
          (s) =>
            s.name +
            "（" +
            s.code +
            "）" +
            asYuan(s.value) +
            " · " +
            pct(s.share) +
            "\n" +
            s.parts.map((p) => p.fund.shortName + " " + asYuan(p.value)).join("、"),
        )
        .join("\n\n"),
    };
  }
  if (rates.length > 1 && rates.length !== hits.length) {
    return { ...scenario, summary: "请为每只股票指定一个跌幅，或给所有股票指定同一跌幅。" };
  }
  if (hits.length > 1 && !rates.length) {
    return { ...scenario, summary: "请指定共同跌幅，或按股票出现顺序给出各自的下跌百分比。" };
  }
  if (hits.length > 1 || (stock && rates.length)) {
    return {
      ...scenario,
      shocks: (hits.length ? hits : [stock]).map((item, i) => ({
        stock: item,
        drop: rates[i] ?? rates[0],
      })),
    };
  }
  return scenario;
}

function localReply(q, scenario) {
  const { stock, hits, rate } = scenario;
  if (scenario.summary) return scenario.summary;
  if (scenario.shocks) {
    if (scenario.shocks.length === 1) {
      previousStock = scenario.shocks[0].stock;
      lastDrop = scenario.shocks[0].drop;
    } else {
      previousStock = null;
      lastDrop = null;
    }
    return shockSummary(scenario.shocks);
  }
  if (!hits.length && /共同|重叠|重合|重仓股有哪些/.test(q)) return sharedSummary();
  if (!hits.length && /最大敞口|最集中|占比最高|最大重仓|最高的是/.test(q)) {
    const s = portfolio.list[0];
    previousStock = s;
    return (
      "已披露敞口最高的是" +
      s.name +
      "（" +
      s.code +
      "），合计 " +
      asYuan(s.value) +
      "，占组合 " +
      pct(s.share) +
      "。"
    );
  }
  if (!stock) {
    if (scenario.periodSpecified) return coverageSummary([window.FUND_DATA]);
    return (
      "请告诉我股票名称或代码，例如“" +
      portfolio.list[0].name +
      "（" +
      portfolio.list[0].code +
      "）跌 20% 会损失多少？”也可以问“组合中哪个行业占比最高？”"
    );
  }
  previousStock = stock;
  if (/跌|冲击|压力/.test(q) && activeTab() !== "stress" && !/贡献/.test(q)) {
    return "想模拟" + stock.name + "下跌多少？请填写百分比，例如 20%。";
  }
  if (/跌|损失|冲击|贡献|压力/.test(q)) {
    scenario.shocks = [{ stock, drop: rate }];
    lastDrop = rate;
    return shockSummary(scenario.shocks);
  }
  lastDrop = null;
  return (
    (scenario.periodSpecified
      ? chatReportTitle(window.FUND_DATA) + " · " + disclosure(window.FUND_DATA) + "\n"
      : "") +
    stock.name +
    "（" +
    stock.code +
    "）已知敞口 " +
    asYuan(stock.value) +
    "，占组合 " +
    pct(stock.share) +
    "。\n\n" +
    stock.parts
      .map(
        (p) =>
          p.fund.shortName + "　" + asYuan(p.fund.amount) + " × " + pct(p.weight) + " ≈ " + asYuan(p.value),
      )
      .join("\n")
  );
}

function modelContext(scenario) {
  const selected = scenario.hits.length ? scenario.hits : [scenario.stock].filter(Boolean);
  const relevant = selected.length ? selected : portfolio.list.slice(0, 5);
  const context = {
    报告期: window.FUND_DATA.asOf,
    披露口径:
      reportLabel(window.FUND_DATA) +
      " · " +
      disclosure(window.FUND_DATA) +
      "；只摘录与问题相关的项目。金额单位元，权重单位%。",
    总金额: portfolio.total,
    披露覆盖: pct(portfolio.coverage),
    股票数: portfolio.list.length,
    共同持有数: portfolio.overlap.length,
    共同持有占比: pct(portfolio.overlap.reduce((sum, s) => sum + s.share, 0)),
  };
  if (scenario.summary || scenario.shocks?.length > 1) {
    const summary = scenario.summary || shockSummary(scenario.shocks);
    context.本地核算 =
      summary.length > 1500 ? summary.slice(0, 1470) + "…（已截取，仅据可见部分回答）" : summary;
    return context;
  }
  const involved = new Set(relevant.flatMap((s) => s.parts.map((p) => p.fund.code)));
  context.基金及各股票占基金净值百分比 = portfolio.funds
    .filter((f) => involved.has(f.code))
    .slice(0, 12)
    .map((f) => [
      f.code,
      f.shortName,
      f.amount,
      relevant.flatMap((s) =>
        s.parts.filter((p) => p.fund.code === f.code).map((p) => [s.name, s.code, p.weight]),
      ),
    ]);
  context.已知敞口 = relevant.map((s) => [s.name, money(s.value), pct(s.share), s.parts.length + "只基金"]);
  if (scenario.shocks) context.单股下跌情景 = shockSummary(scenario.shocks).slice(0, 1000);
  return context;
}

function buildQuestion(question, scenario) {
  const body = {
    question,
    model: chatModel,
    ...(chatModel === defaultModel ? { reasoningEffort } : {}),
    context: modelContext(scenario),
    history: historyItems.slice(-4).map((m) => ({ role: m.role, content: m.content.slice(0, 220) })),
  };
  const encoder = new TextEncoder();
  let data = JSON.stringify(body);
  while (encoder.encode(data).length > 8192 && body.history.length) {
    body.history.shift();
    data = JSON.stringify(body);
  }
  return encoder.encode(data).length <= 8192 ? data : null;
}

function offerLocalReply(message, question, scenario) {
  $("#question").value = question;
  const bubble = addBubble("assistant", message);
  const button = document.createElement("button");
  button.className = "link result-link";
  button.textContent = "改用本地计算此题（不调用模型） →";
  button.onclick = () => {
    if (pending) return;
    switchModel("local");
    $("#question").value = question;
    submitQuestion(scenario);
  };
  $("p", bubble).appendChild(button);
  $("#messages").scrollTop = $("#messages").scrollHeight;
}

function scenarioLink(scenario) {
  if (scenario.reverseCode) return { view: "library", code: scenario.reverseCode };
  if (scenario.shocks?.length && scenario.shocks.every((s) => Number.isFinite(s.drop))) {
    return { view: "stress", shocks: scenario.shocks.map((s) => ({ code: s.stock.code, drop: s.drop })) };
  }
}

async function submitQuestion(localScenario) {
  const field = $("#question");
  const question = field.value.trim();
  if (!question || pending) return;
  const online = chatModel !== "local";
  const isGPT = chatModel === defaultModel;
  if (needsCode() && !/^[!-~]{12,128}$/.test(classroomCode)) {
    $("#class-code").focus();
    addBubble("assistant", "请填写课堂口令，或选择免口令的 GLM-4.7-Flash 或本地计算。");
    return;
  }
  const scenario = localScenario || questionScenario(question);
  addBubble("user", question);
  field.value = "";
  const controller = new AbortController();
  pending = controller;
  const controls = $$(".ask-form button, #chat-model, #reasoning-effort, #use-flash, [data-question]");
  for (const control of controls) control.disabled = true;
  const waiting = addBubble(
    "assistant",
    online
      ? `${modelLabels[chatModel]} 正在核对组合数据…${isGPT ? "（" + effortLabels[reasoningEffort] + "）" : ""}`
      : "正在核对组合数据…",
  );
  const timeout = setTimeout(() => controller.abort("timeout"), 55000);
  try {
    let answer, action;
    if (online) {
      const body = buildQuestion(question, scenario);
      if (!body) {
        offerLocalReply("本次组合摘要过长，请缩小查询范围。", question, scenario);
        return;
      }
      const response = await fetch(workerURL + "/api/ask", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          ...(needsCode() ? { "X-Demo-Code": classroomCode } : {}),
        },
        body,
      });
      const result = await response.json();
      if (controller.signal.aborted) throw controller.signal.reason;
      if (!response.ok || (!result.answer && !result.tool)) {
        offerLocalReply(result.error || "未取得回答。", question, scenario);
        return;
      }
      if (result.tool && scenario.summary) {
        // The tool can only see the active portfolio, never a different filing.
        answer = scenario.summary;
        action = scenarioLink(scenario);
      } else if (result.tool) {
        const { text, ...navigation } = runTool(result);
        answer = text;
        action = navigation;
      } else {
        answer = result.answer;
        action = scenarioLink(scenario);
        if (scenario.stock) previousStock = scenario.stock;
        if (scenario.explicitRate) lastDrop = scenario.rate;
      }
    } else {
      answer = localReply(question, scenario);
      action = scenarioLink(scenario);
      if (!scenario.summary && answer.includes("只股票出现在至少两只基金")) action = { view: "shared" };
      else if (scenario.stock && answer.includes("）已知敞口"))
        action = { view: "details", code: scenario.stock.code };
    }
    historyItems.push({ role: "user", content: question }, { role: "assistant", content: answer, action });
    const bubble = addBubble("assistant", answer);
    if (action) addResultLink(bubble, action);
  } catch {
    if (!controller.signal.aborted || controller.signal.reason === "timeout") {
      if (online) offerLocalReply("连接超时或接口不可用。", question, scenario);
      else addBubble("assistant", "未能完成计算，请重新选择报告期并核对股票代码。");
    }
  } finally {
    clearTimeout(timeout);
    waiting.remove();
    if (controller === pending) pending = null;
    for (const control of controls) control.disabled = false;
  }
}
chat.addEventListener("close", () => {
  pending?.abort();
  classroomCode = "";
  if ($("#class-code")) $("#class-code").value = "";
});

// Tool replies are data only. Re-check arguments against the live portfolio.
function runTool(result) {
  if (result.tool === "shared_holdings") {
    return { text: localReply("共同重仓", questionScenario("共同重仓")), view: "shared" };
  }
  const stock = portfolio.list.find((s) => s.code === result.stock_code);
  if (!stock) return { text: "组合当期披露的股票表中未查到该股票，无法确定风险敞口。" };
  const args = { hits: [stock], stock, rate: drop, explicitRate: false };
  if (result.tool === "stock_exposure") {
    return { text: localReply(stock.name, args), view: "details", code: stock.code };
  }
  if (
    result.tool === "stress_test" &&
    Number.isInteger(result.drop_pct) &&
    result.drop_pct >= 0 &&
    result.drop_pct <= 100
  ) {
    args.shocks = [{ stock, drop: result.drop_pct }];
    return {
      text: localReply(stock.name + "下跌", args),
      ...scenarioLink(args),
    };
  }
  return { text: "缺少有效的股票代码或跌幅，请明确指定一只股票及其下跌百分比。" };
}
function addResultLink(bubble, result) {
  const link = document.createElement("button");
  link.className = "link result-link";
  if (result.view === "stress") {
    link.textContent = "查看压力测试明细 →";
    link.onclick = () => {
      chat.close();
      openStress(result.shocks);
    };
  } else if (result.view === "shared") {
    link.textContent = "查看共同持有清单 →";
    link.onclick = () => {
      chat.close();
      tableKind = "shared";
      chartKind = "shared";
      tablePage = 1;
      query = "";
      if (activeTab() === "overview") renderPage();
      else location.hash = "overview";
    };
  } else if (result.view === "details") {
    link.textContent = "查看持仓来源 →";
    link.onclick = () => {
      chat.close();
      stockInfo(result.code);
    };
  } else if (result.view === "library") {
    link.textContent = "查看所选报告期的全部持有基金 →";
    link.onclick = () => {
      chat.close();
      reverseSearch(result.code);
    };
  } else return;
  $("p", bubble).appendChild(link);
  $("#messages").scrollTop = $("#messages").scrollHeight;
}
