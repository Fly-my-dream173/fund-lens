(() => {
  const header = "基金代码,持有金额";
  const rowPattern = /^\s*(?:"([^"]*)"|([^",]*))\s*,\s*(?:"([^"]*)"|([^",]*))\s*$/;

  function readRow(line, lineNumber) {
    const match = rowPattern.exec(line);
    if (!match) {
      throw new Error("第 " + lineNumber + " 行格式有误，请用英文逗号分隔基金代码和持有金额。");
    }
    return [(match[1] ?? match[2]).trim(), (match[3] ?? match[4]).trim()];
  }

  function parse(text, builtinFunds) {
    const available = new Set(builtinFunds.map((fund) => fund.code));
    const seen = new Set();
    const portfolio = [];
    let hasHeader = false;

    for (const [index, line] of text.split(/\r\n?|\n/).entries()) {
      if (!line.trim()) continue;
      const lineNumber = index + 1;
      const [codeText, amountText] = readRow(line, lineNumber);
      if (!hasHeader) {
        if (codeText + "," + amountText !== header) {
          throw new Error("请使用模板表头「基金代码,持有金额」，并将 CSV 保存为 UTF-8 编码。");
        }
        hasHeader = true;
        continue;
      }

      if (!/^\d{1,6}$/.test(codeText)) {
        throw new Error("第 " + lineNumber + " 行的基金代码有误，请填写 6 位数字。");
      }
      const code = codeText.padStart(6, "0");
      if (!available.has(code)) {
        throw new Error("第 " + lineNumber + " 行的基金 " + code + " 暂无持仓数据，请选择内置基金。");
      }
      if (seen.has(code)) {
        throw new Error("第 " + lineNumber + " 行重复填写了基金 " + code + "，请合并金额后导入。");
      }

      const amount = Number(amountText.replaceAll(",", ""));
      if (
        !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amountText) ||
        amount < 0.01 ||
        amount > 999999999.99
      ) {
        throw new Error(
          "第 " + lineNumber + " 行的持有金额应在 0.01 至 999999999.99 元之间，最多两位小数。",
        );
      }
      seen.add(code);
      portfolio.push({ code, amount });
    }
    if (!portfolio.length) {
      throw new Error("CSV 中没有持仓，请在表头下至少填写一只基金及其持有金额。");
    }
    return portfolio;
  }

  function template(funds) {
    const rows = funds.slice(0, 3).map((fund) => fund.code + ",10000");
    return "\uFEFF" + [header, ...rows, ""].join("\r\n");
  }

  window.FundCSV = { parse, template };
})();
