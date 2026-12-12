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
    `${s.name}下跌${drop}%，我会损失多少？`,
    "未披露的部分是什么？",
  ];
  chat.innerHTML = `<div class="dialog-header"><h2 id="chat-title">${icon("spark", 21)}组合助手</h2>
    ${workerURL ? `<select id="chat-model" aria-label="选择模型">
      ${Object.entries(modelLabels).map(([value,label]) =>
        `<option value="${value}" ${value === chatModel ? "selected" : ""}>${label}${value === flashModel ? " · 免费" : ""}</option>`
      ).join("")}
    </select>` : '<span class="chat-badge">本地计算</span>'}${closeButton}</div>
    ${
      online
        ? `<div class="chat-settings">
          <div class="chat-options">
            ${isFlash ? '<span class="chat-badge">免费 · 无需课堂口令</span>'
              : '<button type="button" class="link" id="use-flash">免口令试用 Flash →</button>'}
            ${isGPT ? `<label class="effort-setting">思考强度
              <select id="reasoning-effort" aria-describedby="effort-hint">
                ${Object.entries(effortLabels).map(([value, label]) =>
                  `<option value="${value}" ${value === reasoningEffort ? "selected" : ""}>${label}</option>`
                ).join("")}
              </select>
            </label>` : isFlash ? '<span>全站每日 50 次</span>' : '<span class="billing-hint">资源包不足时可能扣费</span>'}
          </div>
          ${isGPT ? '<p id="effort-hint" role="status" hidden>较高强度可能耗时更长，消耗更多额度。</p>' : ""}
          ${needsCode() ? '<input id="class-code" type="password" placeholder="输入课堂口令" aria-label="课堂口令" maxlength="128" autocomplete="off">' : ""}
          <p>提问时向${isGPT ? " OpenAI " : "智谱"}发送组合摘要、问题与近期对话。请使用示例数据。</p>
        </div>`
        : ""
    }
    <div id="messages" role="log" aria-label="问答记录"></div>
    <div class="chat-actions">${suggestions.map((q) => `<button data-question="${q}">${q}</button>`).join("")}</div>
    <form class="ask-form"><textarea id="question" aria-label="输入问题" placeholder="输入股票名称、跌幅或持仓问题…" rows="2" required maxlength="500"></textarea>
      <button class="btn primary" type="submit" aria-label="发送问题">${icon("send", 18)}</button></form>
    <div class="ask-controls"><span>${online ? "根据季报披露数据回答" : "本地按规则计算，不调用模型"}</span><button class="link" id="clear-chat">清空对话</button></div>`;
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
    `我可以分析这 ${portfolio.funds.length} 只基金已披露的持仓。试试输入股票名和跌幅，查看各只基金贡献的损失。`,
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

// Resolve a stock and scenario locally so both modes can use the same numbers.
function questionScenario(q) {
  const hits = portfolio.list.filter((s) => q.includes(s.name) || q.includes(s.code));
  const match = q.match(/(\d+(?:\.\d+)?)\s*[%％]/);
  const fallback = activeTab() === "stress" ? selectedStock() : null;
  const stock = hits[0] || fallback || previousStock;
  const rate = match ? Number(match[1]) : ((hits.length === 0 && !fallback ? lastDrop : null) ?? drop);
  return { stock, rate, hits, explicitRate: Boolean(match) };
}
function localReply(q, scenario) {
  const { hits, stock, rate, explicitRate } = scenario;
  if (/覆盖|未披露|未知|不在前十|没披露/.test(q)) {
    return `已披露股票占组合 ${pct(portfolio.coverage)}，其余 ${pct(100 - portfolio.coverage)} 的构成无法从前十大股票表确定。未列名的股票仍可能被持有，剩余部分也不能直接视作现金。`;
  }
  if (/共同|重叠|重合|重仓股有哪些/.test(q) && hits.length === 0) {
    const common = portfolio.overlap;
    if (!common.length) return "在当前所选基金的前十大持仓中，没有两只基金同时披露的股票。";
    return (
      `有 ${common.length} 只股票出现在至少两只基金的前十大持仓中，已知敞口合计占组合 ${pct(common.reduce((n, s) => n + s.share, 0))}。\n\n` +
      common.map((s) => `${s.name}　${s.parts.length} 只基金 · ${pct(s.share)}`).join("\n")
    );
  }
  if (/最大敞口|最集中|占比最高|最大重仓|最高的是/.test(q)) {
    const s = portfolio.list[0];
    previousStock = s;
    return `已披露敞口最高的是${s.name}（${s.code}），合计 ${asYuan(s.value)}，占组合 ${pct(s.share)}。`;
  }
  if (hits.length > 1 || (q.match(/[%％]/g) || []).length > 1)
    return "本地压力测试一次分析一只股票，请选一只股票和一个跌幅。";
  if (/(上涨|上升|涨幅|涨了|涨到|涨\s*\d|卖出|买入|换成|加仓|减仓|调仓|预测|推荐)/.test(q)) {
    return "本地计算支持已披露股票查询和单股下跌测试。调整基金配置可在「我的组合」中点「编辑」。";
  }
  if (
    !stock ||
    (!hits.length &&
      !/它|这只|再跌|如果跌|改成|换成|贡献|损失最多|下跌多少|跌幅|那跌|该股|^\d+(\.\d+)?[%％]/.test(q))
  ) {
    return (
      "请使用组合中已披露的股票名称或代码，例如“" +
      portfolio.list[0].name +
      "跌 20% 会损失多少？”。也可以点下方的示例问题。"
    );
  }
  if (
    !hits.length &&
    /[\u4e00-\u9fff]{2,}(?:下跌|跌了|跌)\s*\d/.test(q) &&
    !/这只|它|该股|如果跌|如果下跌/.test(q)
  ) {
    return "请确认股票名称在组合的已披露清单中，或输入六位股票代码。";
  }
  previousStock = stock;
  if (!explicitRate && /跌|冲击|压力/.test(q) && activeTab() !== "stress" && !/贡献/.test(q)) {
    return "想模拟" + stock.name + "下跌多少？请填写百分比，例如 20%。";
  }
  if (explicitRate || /跌|损失|冲击|贡献|压力/.test(q)) {
    if (rate > 100) return "跌幅范围是 0% 至 100%，请重新指定。";
    const result = simulate(portfolio, stock, rate);
    lastDrop = rate;
    const largest = result.parts.filter((p) => Math.abs(p.loss - result.parts[0].loss) < 0.000001);
    const leader =
      rate > 0 ? `其中${largest.map((p) => p.fund.shortName).join("、")}贡献的损失最大。` : "";
    return (
      `假设${stock.name}下跌 ${rate}%，其余资产价格不变，组合估算损失 ${asYuan(result.loss)}，占组合 ${pct(result.rate)}。${leader}\n\n` +
      result.parts
        .map((p) => `${p.fund.shortName}　${asYuan(p.value)} × ${rate}% ≈ ${asYuan(p.loss)}`)
        .join("\n") +
      "\n\n仅计入季报前十大股票表披露的敞口。"
    );
  }
  lastDrop = null;
  return (
    `${stock.name}（${stock.code}）已知敞口 ${asYuan(stock.value)}，占组合 ${pct(stock.share)}。\n\n` +
    stock.parts
      .map(
        (p) => `${p.fund.shortName}　${asYuan(p.fund.amount)} × ${pct(p.weight)} ≈ ${asYuan(p.value)}`,
      )
      .join("\n")
  );
}

function modelContext(scenario) {
  const { stock, rate } = scenario;
  const context = {
    报告期: window.FUND_DATA.asOf,
    披露口径: "各基金前十大股票。其余持仓未知，各列金额单位元，百分比以%为单位。",
    总金额: portfolio.total,
    披露覆盖: pct(portfolio.coverage),
    基金及各股票占基金净值百分比: portfolio.funds.map((f) => [
      f.code,
      f.name,
      f.amount,
      f.holdings.map((h) => [h.name, h.code, h.weight]),
    ]),
    已知敞口: portfolio.list.map((s) => [
      s.name,
      money(s.value),
      pct(s.share),
      s.parts.length + "只基金",
    ]),
  };
  if (stock && rate <= 100) {
    const result = simulate(portfolio, stock, rate);
    context.单股下跌情景 = {
      股票: stock.name,
      跌幅: rate + "%",
      组合估损: money(result.loss),
      组合跌幅: pct(result.rate),
      损失贡献: result.parts.map((p) => [p.fund.shortName, money(p.loss)]),
    };
  }
  return context;
}
async function submitQuestion() {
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
  const scenario = questionScenario(question);
  addBubble("user", question);
  field.value = "";
  const controller = new AbortController();
  pending = controller;
  const controls = $$(".ask-form button, #chat-model, #reasoning-effort, #use-flash, [data-question]");
  for (const control of controls) control.disabled = true;
  const waiting = addBubble("assistant", online
    ? `${modelLabels[chatModel]} 正在核对组合数据…${isGPT ? "（" + effortLabels[reasoningEffort] + "）" : ""}`
    : "正在核对组合数据…");
  const timeout = setTimeout(() => controller.abort("timeout"), 55000);
  try {
    let answer, action;
    if (online) {
      const response = await fetch(workerURL + "/api/ask", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          ...(needsCode() ? { "X-Demo-Code": classroomCode } : {}),
        },
        body: JSON.stringify({
          question,
          model: chatModel,
          ...(isGPT ? { reasoningEffort } : {}),
          context: modelContext(scenario),
          history: historyItems
            .slice(-4)
            .map((m) => ({ role: m.role, content: m.content.slice(0, 900) })),
        }),
      });
      const result = await response.json();
      if (controller.signal.aborted) throw controller.signal.reason;
      if (!response.ok || (!result.answer && !result.tool)) {
        field.value = question;
        addBubble("assistant", result.error || "未取得回答，暂时可切换为本地计算。");
        return;
      }
      if (result.tool) {
        const { text, ...navigation } = runTool(result);
        answer = text;
        action = navigation;
      } else {
        answer = result.answer;
        if (scenario.stock) previousStock = scenario.stock;
        if (scenario.explicitRate) lastDrop = scenario.rate;
      }
    } else {
      answer = localReply(question, scenario);
      if (answer.startsWith("假设") && scenario.stock && Number.isInteger(scenario.rate)) {
        action = { view: "stress", code: scenario.stock.code, rate: scenario.rate };
      } else if (answer.includes("只股票出现在至少两只基金")) action = { view: "shared" };
    }
    historyItems.push(
      { role: "user", content: question },
      { role: "assistant", content: answer, action },
    );
    const bubble = addBubble("assistant", answer);
    if (action) addResultLink(bubble, action);
  } catch {
    if (!controller.signal.aborted || controller.signal.reason === "timeout") {
      field.value = question;
      addBubble("assistant", "连接超时或接口不可用。可在顶部选择「本地计算」继续分析。");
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
  if (!stock) return { text: "组合前十大股票表中没有查到该股票，无法从现有数据确定风险敞口。" };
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
    args.rate = result.drop_pct;
    args.explicitRate = true;
    return {
      text: localReply(stock.name + "下跌", args),
      view: "stress",
      code: stock.code,
      rate: args.rate,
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
      drop = result.rate;
      shockCode = result.code;
      if (activeTab() === "stress") renderPage();
      else location.hash = "stress";
    };
  } else if (result.view === "shared") {
    link.textContent = "查看共同重仓清单 →";
    link.onclick = () => {
      chat.close();
      tableKind = "shared";
      chartKind = "shared";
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
  } else return;
  $("p", bubble).appendChild(link);
  $("#messages").scrollTop = $("#messages").scrollHeight;
}
