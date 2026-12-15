// 現金出納帳Excelの読み書き（ExcelJS）。列：日付・勘定科目・摘要・入金・出金・差引残高
(function (root) {
  const SHEET = "現金出納帳";
  const HEAD_ROW = 3, OPEN_ROW = 4, FIRST = 5;
  const NAVY = "FF1F3864";
  const NUM = '#,##0;-#,##0;""';

  function fileName(ym) { const [y, m] = ym.split("-"); return "現金出納帳_" + y + "年" + Number(m) + "月.xlsx"; }

  function num(v) {
    if (v == null) return 0;
    if (typeof v === "number") return v;
    if (typeof v === "object") { if ("result" in v) return Number(v.result) || 0; return 0; }
    const n = Number(String(v).replace(/[,円\s]/g, "")); return isNaN(n) ? 0 : n;
  }

  function newBook(ExcelJS, ym, opening) {
    const [y, m] = ym.split("-");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(SHEET, { views: [{ state: "frozen", ySplit: HEAD_ROW }] });
    ws.columns = [{ width: 11 }, { width: 12 }, { width: 40 }, { width: 12 }, { width: 12 }, { width: 13 }];
    ws.getCell("A1").value = "現金出納帳（" + y + "年" + Number(m) + "月）";
    ws.getCell("A1").font = { name: "Meiryo", size: 14, bold: true, color: { argb: NAVY } };
    ws.getCell("A2").value = "勘定科目は記帳のときに入れます。摘要は話した言葉です。";
    ws.getCell("A2").font = { name: "Meiryo", size: 9, color: { argb: "FF595959" } };
    ["日付", "勘定科目", "摘要", "入金", "出金", "差引残高"].forEach((h, i) => {
      const c = ws.getRow(HEAD_ROW).getCell(i + 1);
      c.value = h; c.font = { name: "Meiryo", bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
      c.alignment = { horizontal: "center" };
    });
    const r = ws.getRow(OPEN_ROW);
    r.getCell(3).value = "前月繰越"; r.getCell(6).value = opening || 0; r.getCell(6).numFmt = NUM;
    r.font = { name: "Meiryo" };
    return wb;
  }

  function sheetOf(wb) { return wb.getWorksheet(SHEET) || wb.worksheets[0]; }

  // 最後に記入のある行（FIRST以降）
  function lastRow(ws) {
    let last = OPEN_ROW;
    for (let r = FIRST; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      if (row.getCell(3).value != null || row.getCell(4).value != null || row.getCell(5).value != null) last = r;
    }
    return last;
  }

  function toDate(v) {
    if (v instanceof Date) return v;
    if (typeof v === "string") { const m = v.match(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/); if (m) return new Date(Date.UTC(+m[1], m[2] - 1, +m[3])); }
    return null;
  }
  function dkey(d) { return d ? d.toISOString().slice(0, 10) : ""; }

  // 明細を読み出す（残高は自分で計算し直す）
  function read(wb) {
    const ws = sheetOf(wb);
    const opening = num(ws.getRow(OPEN_ROW).getCell(6).value);
    const last = lastRow(ws), rows = [];
    let bal = opening;
    for (let r = FIRST; r <= last; r++) {
      const row = ws.getRow(r);
      const i = num(row.getCell(4).value), o = num(row.getCell(5).value);
      if (row.getCell(3).value == null && !i && !o) continue;
      bal += i - o;
      rows.push({ row: r, date: dkey(toDate(row.getCell(1).value)), memo: String(row.getCell(3).text || ""), in: i, out: o, bal });
    }
    return { opening, rows, balance: bal };
  }

  // 末尾に追記。entries: [{date:"YYYY-MM-DD", memo, in, out}]
  function append(wb, entries) {
    const ws = sheetOf(wb);
    wb.calcProperties = Object.assign({}, wb.calcProperties, { fullCalcOnLoad: true });
    let r = lastRow(ws);
    let bal = read(wb).balance;
    for (const e of entries) {
      r++;
      const row = ws.getRow(r);
      const [y, m, d] = e.date.split("-").map(Number);
      row.getCell(1).value = new Date(Date.UTC(y, m - 1, d)); row.getCell(1).numFmt = "m/d";
      row.getCell(3).value = e.memo || "";
      row.getCell(4).value = e.in || null; row.getCell(4).numFmt = NUM;
      row.getCell(5).value = e.out || null; row.getCell(5).numFmt = NUM;
      bal += (e.in || 0) - (e.out || 0);
      row.getCell(6).value = { formula: "F" + (r - 1) + "+N(D" + r + ")-N(E" + r + ")", result: bal };
      row.getCell(6).numFmt = NUM;
      row.font = { name: "Meiryo" };
      row.commit && row.commit();
    }
    return bal;
  }

  // 差引残高の計算式と値を、繰越の次の行から全部つけ直す
  function rebuild(ws) {
    let bal = num(ws.getRow(OPEN_ROW).getCell(6).value);
    const last = lastRow(ws);
    for (let r = FIRST; r <= last; r++) {
      const row = ws.getRow(r);
      bal += num(row.getCell(4).value) - num(row.getCell(5).value);
      row.getCell(6).value = { formula: "F" + (r - 1) + "+N(D" + r + ")-N(E" + r + ")", result: bal };
      row.getCell(6).numFmt = NUM;
    }
    return bal;
  }
  // 画面で見ていた行と、いまのExcelの行が同じか（ほかの人が先に変えていないか）
  function same(ws, row, expect) {
    const r = ws.getRow(row);
    return String(r.getCell(3).text || "") === expect.memo && num(r.getCell(4).value) === (expect.in || 0) && num(r.getCell(5).value) === (expect.out || 0);
  }
  function updateRow(wb, row, expect, e) {
    const ws = sheetOf(wb);
    if (!same(ws, row, expect)) throw { code: "changed" };
    wb.calcProperties = Object.assign({}, wb.calcProperties, { fullCalcOnLoad: true });
    const r = ws.getRow(row), [y, m, d] = e.date.split("-").map(Number);
    r.getCell(1).value = new Date(Date.UTC(y, m - 1, d)); r.getCell(1).numFmt = "m/d";
    r.getCell(3).value = e.memo || "";
    r.getCell(4).value = e.in || null; r.getCell(4).numFmt = NUM;
    r.getCell(5).value = e.out || null; r.getCell(5).numFmt = NUM;
    return rebuild(ws);
  }
  function deleteRow(wb, row, expect) {
    const ws = sheetOf(wb);
    if (!same(ws, row, expect)) throw { code: "changed" };
    wb.calcProperties = Object.assign({}, wb.calcProperties, { fullCalcOnLoad: true });
    ws.spliceRows(row, 1);
    return rebuild(ws);
  }

  function setOpening(wb, amount) { sheetOf(wb).getRow(OPEN_ROW).getCell(6).value = amount; }

  const api = { fileName, newBook, read, append, setOpening, updateRow, deleteRow, SHEET };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.CashBook = api;
})(this);
