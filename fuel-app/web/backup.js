/*
 * Backup to Excel (admin only): reads every collection and downloads one .xlsx file with a sheet per collection
 * (plus sheets for warehouse lines, claim receipts and invoice lines). Photos and signatures are left out (they stay in
 * Firebase); route points are left out too (very many). The .xlsx is written here (zip without compression + SpreadsheetML).
 */
(function () {
  "use strict";

  var A;
  var B = { busy: false, log: [] };
  var KEY = "ezstaff-last-backup";
  var SHEETS = [
    ["users", "Staff"], ["pay", "Salaries"], ["settings", "Company settings"], ["attendance", "Attendance"], ["ot", "Overtime"],
    ["bills", "Fuel bills"], ["claims", "Fuel claims"], ["expenses", "Expenses"], ["vehicles", "Vehicles"], ["vmaint", "Vehicle records"],
    ["leaves", "Leave"], ["incidents", "Staff incidents"], ["generators", "Generators"], ["genlogs", "Generator log"], ["tasks", "Tasks"], ["staffdocs", "Documents"], ["announcements", "Announcements"], ["customers", "Customers"],
    ["whmoves", "Warehouse notes"], ["whtransfers", "Goods moved"], ["inquiries", "Inquiries"], ["jobs", "Job orders"], ["invoices", "Invoices"], ["salesconfig", "Proposal settings"], ["schedorders", "Schedule orders"], ["ledger", "Customer ledger"], ["storagerates", "Storage rates"]
  ];
  var SKIP = { signature: 1, closedSig: 1, driverSignature: 1, approverSignature: 1, staffSig: 1, otherSig: 1, data: 1 };

  function e(s) { return A.esc(s); }
  function db() { return A.S.db(); }
  function lastBackup() { try { return Number(localStorage.getItem(KEY)) || 0; } catch (x) { return 0; } }

  // ------------------------------------------------------------------ .xlsx writer

  var CRC = (function () {
    var t = [];
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(b) { var c = 0xffffffff; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function utf8(s) { return new TextEncoder().encode(s); }
  /** A zip file (stored, not compressed) from [{name, data: Uint8Array}]. */
  function zip(files) {
    var parts = [], central = [], off = 0;
    var u16 = function (v) { return [v & 255, (v >>> 8) & 255]; }, u32 = function (v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; };
    files.forEach(function (f) {
      var name = utf8(f.name), crc = crc32(f.data), size = f.data.length;
      var head = [].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(size), u32(size), u16(name.length), u16(0));
      parts.push(new Uint8Array(head), name, f.data);
      central.push(new Uint8Array([].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(size), u32(size),
        u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off))), name);
      off += head.length + name.length + size;
    });
    var csize = central.reduce(function (a, p) { return a + p.length; }, 0);
    var end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(csize), u32(off), u16(0)));
    return new Blob(parts.concat(central, [end]), { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  function xml(s) { return String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function col(i) { var s = ""; i++; while (i) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  /** 8.9.59 styled cells: a cell may be {v, st:{b, i, sz, color, bg, h, v, wrap, fmt, border}} – styles are collected per workbook (`styleBook`). */
  function styleBook() {
    var fonts = ['<font><sz val="11"/><name val="Calibri"/></font>', '<font><b/><sz val="11"/><name val="Calibri"/></font>'],
      fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'],
      borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'], fmts = [], xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'], seen = {};
    function idx(list, x) { var i = list.indexOf(x); if (i < 0) { list.push(x); i = list.length - 1; } return i; }
    return {
      get: function (o) {
        var k = JSON.stringify(o);
        if (seen[k] != null) return seen[k];
        var f = idx(fonts, "<font>" + (o.b ? "<b/>" : "") + (o.i ? "<i/>" : "") + '<sz val="' + (o.sz || 11) + '"/>' + (o.color ? '<color rgb="FF' + o.color + '"/>' : "") + '<name val="Calibri"/></font>');
        var fl = o.bg ? idx(fills, '<fill><patternFill patternType="solid"><fgColor rgb="FF' + o.bg + '"/><bgColor indexed="64"/></patternFill></fill>') : 0;
        var bc = o.border, bd = bc ? idx(borders, "<border>" + ["left", "right", "top", "bottom"].map(function (sd) {
          var c = sd === "bottom" && o.bottom ? o.bottom : bc;
          return "<" + sd + ' style="' + (sd === "bottom" && o.bottom ? "medium" : "thin") + '"><color rgb="FF' + c + '"/></' + sd + ">";
        }).join("") + "<diagonal/></border>") : 0;
        var nf = 0;
        if (o.fmt) { var fi = fmts.indexOf(o.fmt); if (fi < 0) { fmts.push(o.fmt); fi = fmts.length - 1; } nf = 164 + fi; }
        var al = (o.h || o.v || o.wrap) ? '<alignment' + (o.h ? ' horizontal="' + o.h + '"' : "") + ' vertical="' + (o.v || "center") + '"' + (o.wrap ? ' wrapText="1"' : "") + (o.ind ? ' indent="' + o.ind + '"' : "") + "/>" : "";
        xfs.push('<xf numFmtId="' + nf + '" fontId="' + f + '" fillId="' + fl + '" borderId="' + bd + '" xfId="0" applyFont="1"' + (fl ? ' applyFill="1"' : "") + (bd ? ' applyBorder="1"' : "") +
          (nf ? ' applyNumberFormat="1"' : "") + (al ? ' applyAlignment="1">' + al + "</xf>" : "/>"));
        return (seen[k] = xfs.length - 1);
      },
      xml: function () {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
          (fmts.length ? '<numFmts count="' + fmts.length + '">' + fmts.map(function (f, i) { return '<numFmt numFmtId="' + (164 + i) + '" formatCode="' + xml(f) + '"/>'; }).join("") + "</numFmts>" : "") +
          '<fonts count="' + fonts.length + '">' + fonts.join("") + '</fonts><fills count="' + fills.length + '">' + fills.join("") + '</fills><borders count="' + borders.length + '">' + borders.join("") +
          '</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="' + xfs.length + '">' + xfs.join("") +
          '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
      }
    };
  }
  /** s: {rows, cols?: [widths], merges?: ["A1:I1"], heights?: {rowIndex: pt}, freeze?: rows frozen (default 1, 0 = none), grid?: false, filter?: "A9:I40", landscape?} */
  function sheetXml(s, sb) {
    var rows = s.rows, fr = s.freeze == null ? 1 : s.freeze, styled = !!s.cols;
    var out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      (s.landscape ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : "") +
      '<sheetViews><sheetView workbookViewId="0"' + (s.grid === false ? ' showGridLines="0"' : "") + ">" +
      (fr ? '<pane ySplit="' + fr + '" topLeftCell="A' + (fr + 1) + '" activePane="bottomLeft" state="frozen"/>' : "") + "</sheetView></sheetViews>" +
      (s.cols ? "<cols>" + s.cols.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join("") + "</cols>" : "") + "<sheetData>"];
    rows.forEach(function (r, ri) {
      var ht = s.heights && s.heights[ri];
      out.push('<row r="' + (ri + 1) + '"' + (ht ? ' ht="' + ht + '" customHeight="1"' : "") + ">");
      r.forEach(function (c, ci) {
        var v = c, sx = "";
        if (c && typeof c === "object") { v = c.v; if (c.st) sx = ' s="' + sb.get(c.st) + '"'; }
        else if (ri === 0 && !styled) sx = ' s="1"';
        var ref = col(ci) + (ri + 1);
        if (v === "" || v === null || v === undefined) { if (sx) out.push('<c r="' + ref + '"' + sx + "/>"); return; }
        if (typeof v === "number" && isFinite(v)) out.push('<c r="' + ref + '"' + sx + "><v>" + v + "</v></c>");
        else out.push('<c r="' + ref + '" t="inlineStr"' + sx + '><is><t xml:space="preserve">' + xml(String(v).slice(0, 32000)) + "</t></is></c>");
      });
      out.push("</row>");
    });
    out.push("</sheetData>");
    if (s.filter) out.push('<autoFilter ref="' + s.filter + '"/>');
    if (s.merges && s.merges.length) out.push('<mergeCells count="' + s.merges.length + '">' + s.merges.map(function (m) { return '<mergeCell ref="' + m + '"/>'; }).join("") + "</mergeCells>");
    out.push('<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>');
    if (s.landscape) out.push('<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>');
    out.push("</worksheet>");
    return out.join("");
  }
  /** 8.9.67 (owner: "every Excel download like the OT sheet – well organised and eye catchy"): a plain sheet ({name, rows}, first row = headings)
   *  becomes a styled one – red title band (company · sheet), date line, dark red heading row with a filter, zebra rows with thin borders, number formats,
   *  coloured status words (approved / paid green, waiting amber, rejected / expired red, IN green, OUT red), TOTAL rows in red, column widths that fit,
   *  frozen headings, landscape fit to width. `plain: true` keeps a sheet as it is. */
  var X_RED = "C8102E", X_DRK = "7F0A1D", X_HD = "9E0B24", X_LN = "D9D9D9", X_ZB = "F8F8F8";
  var X_GOOD = /^(approved|final approved|ceo approved|paid|done|completed|closed|confirmed|returned|back|received|verified|active|yes|ok|in|in the yard|won|sent|renewed|valid)$/i,
    X_WAIT = /^(pending|waiting.*|open|checked|ceo|scheduled|working|submitted|started|assigned|arrived|follow|new|due soon|not sent|paused.*|unpaid|draft|still out)$/i,
    X_BAD = /^(rejected|cancelled|canceled|expired|overdue|returned to customer|lost|no|out|damaged|off|not paid|missing|late)$/i;
  function dateStamp() {
    var d = new Date(), M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return d.getDate() + "-" + M[d.getMonth()] + "-" + d.getFullYear() + " " + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }
  function autoStyle(s) {
    var src = (s.rows || []).map(function (r) { return (r || []).map(function (c) { return c && typeof c === "object" ? c.v : c; }); });
    var n = src.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
    if (!n) return s;
    var C = window.EZ_CONFIG || {}, head = src[0] || [], body = src.slice(1), last = col(n - 1);
    var rows = [], merges = [], H = {};
    function c(v, st) { return { v: v, st: st }; }
    function fill(arr, st) { while (arr.length < n) arr.push(c("", st)); return arr; }
    var tSt = { b: 1, sz: 16, color: "FFFFFF", bg: X_RED, h: "left", ind: 1 }, sSt = { i: 1, sz: 10, color: "FFFFFF", bg: X_DRK, h: "left", ind: 1 };
    var title = (C.companyName || "EZ Storage").toUpperCase() + "  ·  " + String(s.title || s.name || "Report").toUpperCase();
    rows.push(fill([c(title, tSt)], tSt)); H[0] = 32;
    var dataN = body.filter(function (r) { var f = r.filter(function (v) { return v !== "" && v != null; })[0]; return f != null && !(typeof f === "string" && /^\s*(grand\s+)?totals?\b/i.test(f)); }).length;
    rows.push(fill([c((s.sub ? s.sub + "  ·  " : "") + dataN + (dataN === 1 ? " line" : " lines") + "  ·  made " + dateStamp() + "  ·  " + (C.appName || "EZ-STORAGES"), sSt)], sSt)); H[1] = 18;
    if (n > 1) merges.push("A1:" + last + "1", "A2:" + last + "2");
    rows.push([]); H[2] = 8;
    // number format per column: 3 decimals when the column has a fraction, whole numbers otherwise; ids / years / phone-like columns plain
    var fmt = [], width = [];
    for (var k = 0; k < n; k++) {
      var h = String(head[k] == null ? "" : head[k]), frac = false, w = Math.min(Math.max(h.length + 2, 8), 40);
      body.slice(0, 800).forEach(function (r) {
        var v = r[k];
        if (typeof v === "number" && isFinite(v) && v % 1 !== 0) frac = true;
        var L = v == null ? 0 : typeof v === "number" ? String(Math.round(v * 1000) / 1000).length + 3 : String(v).length + 2;
        if (L > w) w = L;
      });
      fmt[k] = /(^|\b)(id|year|no\.?|number|code|row|line|phone|mobile|civil)(\b|$)/i.test(h) ? "0" : frac ? "#,##0.000" : "#,##0";
      width[k] = Math.min(Math.max(w, 8), 50);
    }
    var hSt = { b: 1, sz: 10, color: "FFFFFF", bg: X_HD, border: X_DRK, h: "center", wrap: 1 };
    rows.push(fill(head.map(function (t) { return c(t == null ? "" : t, hSt); }), hSt)); H[3] = 28;
    var stripe = 0;
    body.forEach(function (r) {
      var empty = !r.some(function (v) { return v !== "" && v != null; });
      if (empty) { rows.push([]); stripe = 0; return; }
      var first = r.filter(function (v) { return v !== "" && v != null; })[0];
      var isTot = typeof first === "string" && /^\s*(grand\s+)?totals?\b/i.test(first);
      var bg = isTot ? null : stripe++ % 2 ? X_ZB : null;
      var out = [];
      for (var k = 0; k < n; k++) {
        var v = r[k] == null ? "" : r[k], st;
        if (isTot) st = { b: 1, sz: 11, color: "FFFFFF", bg: X_RED, border: X_DRK, h: typeof v === "number" ? "right" : "left" };
        else {
          st = { sz: 10, color: "222222", border: X_LN, v: "center" };
          if (bg) st.bg = bg;
          if (typeof v === "string" && v.length <= 26) {
            var t = v.trim();
            if (X_GOOD.test(t)) { st = Object.assign({}, st, { b: 1, color: "1B7A3D", bg: "E2F4E8", h: "center" }); }
            else if (X_BAD.test(t)) { st = Object.assign({}, st, { b: 1, color: "B00020", bg: "FDE3E6", h: "center" }); }
            else if (X_WAIT.test(t)) { st = Object.assign({}, st, { b: 1, color: "8A5A00", bg: "FFF4DB", h: "center" }); }
          }
          if (k === 0 && !st.h) st.b = 1;
          if (typeof v === "string" && v.length > 50) st.wrap = 1;
        }
        if (typeof v === "number" && isFinite(v)) { st = Object.assign({}, st, { h: "right", fmt: fmt[k] }); }
        if (!st.h) st.h = "left";
        if (st.h !== "center") st.ind = 1;
        out.push(c(v, st));
      }
      rows.push(out);
    });
    rows.push([]);
    rows.push([c("Prepared with " + (C.appName || "EZ-STORAGES") + " · " + (C.companyName || "EZ Storage"), { i: 1, sz: 9, color: "777777", h: "left" })]);
    return { name: s.name, rows: rows, cols: width, merges: merges, heights: H, freeze: 4, grid: false, landscape: true,
      filter: "A4:" + last + Math.max(4, 3 + body.length + 1) };
  }
  /** sheets: [{name, rows: [[...], ...]}] → .xlsx Blob */
  function xlsx(sheets) {
    var used = {};
    sheets.forEach(function (s, i) {
      var n = s.name.replace(/[\[\]:*?\/\\]/g, " ").slice(0, 31) || "Sheet" + (i + 1);
      while (used[n.toLowerCase()]) n = n.slice(0, 28) + " " + i;
      used[n.toLowerCase()] = 1;
      s.name = n;
    });
    var files = [
      { name: "[Content_Types].xml", data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join("") + "</Types>") },
      { name: "_rels/.rels", data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
      { name: "xl/workbook.xml", data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        sheets.map(function (s, i) { return '<sheet name="' + xml(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join("") + "</sheets></workbook>") },
      { name: "xl/_rels/workbook.xml.rels", data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join("") +
        '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>') }
    ];
    var sb = styleBook();
    sheets = sheets.map(function (s) { return s.cols || s.plain ? s : autoStyle(s); });
    sheets.forEach(function (s, i) { files.push({ name: "xl/worksheets/sheet" + (i + 1) + ".xml", data: utf8(sheetXml(s, sb)) }); });
    files.push({ name: "xl/styles.xml", data: utf8(sb.xml()) });
    return zip(files);
  }

  // ------------------------------------------------------------------ turning documents into rows

  function when(ms) {
    var d = new Date(ms);
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2) + " " + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }
  function cell(k, v) {
    if (v === null || v === undefined) return "";
    if (SKIP[k]) return v ? "(image)" : "";
    if (v && typeof v.toDate === "function") return when(v.toDate().getTime());
    if (typeof v === "number" && v > 1e12 && v < 4e12 && /(At|at|Server|time)$/.test(k)) return when(v);
    if (typeof v === "string" && v.indexOf("data:image") === 0) return "(image)";
    if (typeof v === "boolean") return v ? "yes" : "no";
    if (typeof v === "object") return JSON.stringify(v, function (kk, vv) { return typeof vv === "string" && vv.indexOf("data:image") === 0 ? "(image)" : vv; });
    return v;
  }
  /** One sheet from documents: id first, then every field in the order first seen. */
  function table(docs) {
    var keys = [];
    docs.forEach(function (d) { Object.keys(d).forEach(function (k) { if (k !== "id" && keys.indexOf(k) < 0) keys.push(k); }); });
    return [["id"].concat(keys)].concat(docs.map(function (d) { return [d.id].concat(keys.map(function (k) { return cell(k, d[k]); })); }));
  }
  function lineSheet(docs, field, head) {
    var rows = [];
    docs.forEach(function (d) { (d[field] || []).forEach(function (l, i) { var o = Object.assign({}, head(d), { line: i + 1 }, l); delete o.dmgPhotoIds; delete o.key; rows.push(o); }); });
    var t = table(rows.map(function (r, i) { r.id = i + 1; return r; }));
    t[0][0] = "row";
    return t;
  }

  function run() {
    if (B.busy) return;
    B.busy = true;
    B.log = [];
    A.route();
    var sheets = [], data = {};
    SHEETS.reduce(function (ch, c) {
      return ch.then(function () {
        return db().collection(c[0]).get().then(function (s) {
          data[c[0]] = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
          B.log.push([c[1], data[c[0]].length]);
        }).catch(function () { data[c[0]] = []; B.log.push([c[1], "not allowed"]); }).then(function () { A.route(); });
      });
    }, Promise.resolve()).then(function () {
      var info = [[(A.C.appName || "EZ Staff") + " backup"], ["Company", A.C.companyName || ""], ["Made", when(Date.now())], ["By", (A.st.user || {}).name || ""], [""],
        ["Sheet", "Rows"]].concat(B.log.map(function (l) { return [l[0], l[1]]; })).concat([[""], ["Photos, signatures and live-location routes are not in this file; they stay in Firebase."]]);
      sheets.push({ name: "About this backup", rows: info });
      SHEETS.forEach(function (c) { if ((data[c[0]] || []).length) sheets.push({ name: c[1], rows: table(data[c[0]]) }); });
      if ((data.whmoves || []).length) sheets.push({ name: "Warehouse lines", rows: lineSheet(data.whmoves, "items", function (m) { return { note: m.no, type: m.type, date: m.date, warehouse: m.warehouseName, customer: m.customerName, jobNo: m.jobNo || "" }; }) });
      if ((data.claims || []).length) sheets.push({ name: "Claim receipts", rows: lineSheet(data.claims, "receipts", function (c) { return { claim: c.claimNo, driver: c.driverName, status: c.status }; }) });
      if ((data.invoices || []).length) sheets.push({ name: "Invoice lines", rows: lineSheet(data.invoices, "lines", function (v) { return { invoice: v.no, customer: v.company, month: v.month, status: v.status }; }) });
      var blob = xlsx(sheets);
      A.saveFile(blob, (A.C.companyName || "EZ Staff") + " backup " + A.today() + ".xlsx");
      try { localStorage.setItem(KEY, String(Date.now())); } catch (x) {}
      B.busy = false;
      B.done = true;
      A.route();
    }).catch(function (x) { B.busy = false; A.toast("Backup failed: " + (x.message || x)); A.route(); });
  }

  // ------------------------------------------------------------------ start fresh: delete training attendance
  // Deletes attendance/{id} (and overtime ot/{id}) dated before a chosen date, after the admin has downloaded the
  // attendance report as PDF and Excel. Warehouse notes, fuel, payroll settings and everything else stay.

  var F = { before: "2026-12-01", att: null, ot: null, busy: false, msg: "", pdf: false, xls: false };
  function hm(min) { min = Math.max(0, Math.round(min || 0)); return Math.floor(min / 60) + "h " + ("0" + min % 60).slice(-2) + "m"; }
  function clock(ms) { var d = new Date(ms); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
  function whName(id) { if (id === "other") return "LIVE"; var w = (A.tcfg().warehouses || []).filter(function (x) { return x.id === id; })[0]; return w ? w.name : id || ""; }
  function outName(e) { return e.outWarehouse === "other" ? "LIVE" + (e.outLoc && e.outLoc.place ? ": " + e.outLoc.place : "") : whName(e.outWarehouse); }
  function empId(uid) { var u = (A.st.users || []).filter(function (x) { return x.uid === uid; })[0]; return u ? u.employeeId || "" : ""; }
  function mins(e) { return e.outAt ? Math.max(0, (e.outAt - e.inAt) / 60000) : 0; }
  function loadTraining() {
    F.att = null; F.ot = null; F.msg = ""; F.pdf = false; F.xls = false; A.route();
    Promise.all([db().collection("attendance").where("date", "<", F.before).get(), db().collection("ot").where("date", "<", F.before).get()]).then(function (r) {
      var docs = function (s) { return s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); };
      F.att = docs(r[0]).sort(function (a, b) { return (a.date + a.inAt).localeCompare(b.date + b.inAt) || (a.staffName || "").localeCompare(b.staffName || ""); });
      F.ot = docs(r[1]);
      A.route();
    }).catch(function (x) { F.msg = "Couldn't read attendance: " + (x.message || x); A.route(); });
  }
  /** Per person: days, hours, approved and waiting overtime. */
  function summary() {
    var by = {};
    F.att.forEach(function (e) {
      var k = e.ownerUid, r = by[k] = by[k] || { name: e.staffName || "", id: empId(k), days: {}, min: 0, otOk: 0, otWait: 0 };
      r.days[e.date] = 1; r.min += mins(e);
    });
    F.ot.forEach(function (o) {
      var r = by[o.ownerUid] = by[o.ownerUid] || { name: o.staffName || "", id: empId(o.ownerUid), days: {}, min: 0, otOk: 0, otWait: 0 };
      if (o.status === "approved") r.otOk += o.approvedMin || 0; else if (o.status === "pending") r.otWait += o.otMin || 0;
    });
    return Object.keys(by).map(function (k) { var r = by[k]; r.nDays = Object.keys(r.days).length; return r; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  }
  function period() {
    var first = F.att.length ? F.att[0].date : "", last = new Date(F.before + "T12:00:00");
    last.setDate(last.getDate() - 1);
    return { from: first, to: last.getFullYear() + "-" + ("0" + (last.getMonth() + 1)).slice(-2) + "-" + ("0" + last.getDate()).slice(-2) };
  }
  function reportPdf() {
    var pr = period(), sm = summary();
    try {
      var blob = A.P.buildAttendanceReport({
        title: "Attendance report – training period", from: pr.from, to: pr.to, by: (A.st.user || {}).name || "",
        summary: sm.map(function (r) { return [r.name, r.id, r.nDays, hm(r.min), hm(r.otOk), r.otWait ? hm(r.otWait) : "-"]; }),
        rows: F.att.map(function (e) { return [A.fmtDate(e.date), e.staffName || "", whName(e.warehouse) + (e.outWarehouse && e.outWarehouse !== e.warehouse ? " > " + outName(e) : ""), clock(e.inAt), e.outAt ? clock(e.outAt) : "open", e.outAt ? hm(mins(e)) : "-"]; })
      }, A.C).output("blob");
      A.saveFile(blob, "Attendance training period " + pr.from + " to " + pr.to + ".pdf");
      F.pdf = true; A.route();
    } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
  }
  function reportXls() {
    var pr = period(), sm = summary();
    var sheets = [
      { name: "Summary", rows: [["Staff", "Employee ID", "Days worked", "Hours worked", "Hours (decimal)", "OT approved", "OT waiting"]].concat(sm.map(function (r) {
        return [r.name, r.id, r.nDays, hm(r.min), Math.round(r.min / 60 * 100) / 100, hm(r.otOk), hm(r.otWait)]; })) },
      { name: "Attendance", rows: [["Date", "Staff", "Employee ID", "Clock-in warehouse", "Clock-out warehouse", "In", "Out", "Hours", "Hours (decimal)", "Source", "Edited by", "Note"]].concat(F.att.map(function (e) {
        return [e.date, e.staffName || "", empId(e.ownerUid), whName(e.warehouse), e.outWarehouse ? outName(e) : whName(e.warehouse), clock(e.inAt), e.outAt ? clock(e.outAt) : "", e.outAt ? hm(mins(e)) : "",
          e.outAt ? Math.round(mins(e) / 60 * 100) / 100 : "", e.source || "", e.editedBy || "", e.note || ""]; })) },
      { name: "Overtime", rows: [["Date", "Staff", "Day type", "Worked", "OT asked", "OT approved", "Status", "Decided by"]].concat(F.ot.slice().sort(function (a, b) { return (a.date || "").localeCompare(b.date || ""); }).map(function (o) {
        return [o.date, o.staffName || "", o.dayType || "normal", hm(o.workedMin), hm(o.otMin), o.status === "approved" ? hm(o.approvedMin) : "", o.status || "", o.decidedBy || ""]; })) }
    ];
    A.saveFile(xlsx(sheets), "Attendance training period " + pr.from + " to " + pr.to + ".xlsx");
    F.xls = true; A.route();
  }
  function deleteTraining() {
    var refs = F.att.map(function (e) { return db().collection("attendance").doc(e.id); }).concat(F.ot.map(function (o) { return db().collection("ot").doc(o.id); }));
    var nA = F.att.length, nO = F.ot.length, chunks = [];
    for (var i = 0; i < refs.length; i += 400) chunks.push(refs.slice(i, i + 400));
    F.busy = true; A.route();
    chunks.reduce(function (ch, part) {
      return ch.then(function () { var b = db().batch(); part.forEach(function (r) { b.delete(r); }); return b.commit(); });
    }, Promise.resolve()).then(function () {
      F.busy = false; F.att = []; F.ot = [];
      F.msg = "✓ Deleted " + nA + " attendance entries and " + nO + " overtime days before " + A.fmtDate(F.before) + ". Attendance starts fresh.";
      A.route();
    }).catch(function (x) { F.busy = false; F.msg = "Stopped: " + (x.message || x) + ". Check the rules are published, then tap Find again and repeat."; A.route(); });
  }
  function freshPart() {
    var h = '<div class="section-title" style="margin-top:28px"><h2>Start fresh: delete training attendance</h2></div><div class="card stack">' +
      '<p class="sub" style="margin:0">Deletes only <b>staff attendance</b> (clock in / out) and its <b>overtime</b> dated <b>before</b> the date below. Warehouse IN / OUT notes, fuel bills and claims, staff, salaries, customers and everything else stay. You must download the attendance report (PDF and Excel) first.</p>' +
      '<div class="grid2"><div class="field"><label for="f-fbefore">Delete attendance dated before</label><input type="date" id="f-fbefore" value="' + e(F.before) + '"></div>' +
      '<div class="field"><label>&nbsp;</label><button class="btn" data-fr="find">Find attendance</button></div></div>';
    if (F.att && (F.att.length || F.ot.length)) {
      var people = summary().length, pr = period();
      h += '<div class="banner warn"><b>' + F.att.length + " attendance entries</b> and <b>" + F.ot.length + " overtime days</b> for " + people + " people, " + e(A.fmtDate(pr.from)) + " – " + e(A.fmtDate(pr.to)) + ".</div>" +
        '<div class="eyebrow">Step 1 · Download the report</div><div class="btn-row"><button class="btn' + (F.pdf ? "" : " primary") + '" data-fr="pdf">' + (F.pdf ? "✓ " : "") + "Attendance report PDF</button>" +
        '<button class="btn' + (F.xls ? "" : " primary") + '" data-fr="xls">' + (F.xls ? "✓ " : "") + "Attendance Excel</button></div>";
      if (F.pdf && F.xls) {
        h += '<div class="eyebrow">Step 2 · Confirm</div><div class="field"><label for="f-fconfirm">Type DELETE to confirm</label><input id="f-fconfirm" autocomplete="off" autocapitalize="characters"></div>' +
          '<button class="btn bad" data-fr="go"' + (F.busy ? " disabled" : "") + ">" + (F.busy ? "Deleting…" : "Delete " + F.att.length + " entries and " + F.ot.length + " overtime days") + "</button>";
      } else h += '<p class="sub" style="margin:0;font-size:12.5px">The delete button appears after both reports are downloaded.</p>';
    } else if (F.att) h += '<div class="banner info">No attendance dated before ' + e(A.fmtDate(F.before)) + ".</div>";
    if (F.msg) h += '<div class="banner ' + (F.msg.charAt(0) === "✓" ? "good" : "bad") + '">' + e(F.msg) + "</div>";
    return h + "</div>";
  }

  function view() {
    if (!A.isAdmin()) return '<div class="card empty"><b>Only the admin can make a backup</b></div>';
    var last = lastBackup();
    var h = '<a class="link back-link" href="#/more">← More</a><h1>Backup to Excel</h1>' +
      '<p class="sub">Downloads everything in one Excel file: staff, salaries, attendance, overtime, fuel bills and claims, expenses, vehicles, leave, tasks, documents, warehouse notes, customers, inquiries, job orders and invoices. Keep it on your computer or Google Drive.</p>' +
      '<div class="card stack"><div>' + (last ? "Last backup on this device: <b>" + e(new Date(last).toLocaleString()) + "</b>" : "No backup made on this device yet.") + "</div>" +
      '<button class="btn primary" data-bk="go"' + (B.busy ? " disabled" : "") + ">" + (B.busy ? "Making the backup…" : "Download backup (Excel)") + "</button>" +
      '<p class="sub" style="margin:0;font-size:12.5px">Photos, signatures and live-location routes stay in Firebase and are not in the file. Tip: make a backup at the start of every month.</p></div>';
    if (B.log.length) h += '<div class="card flush table-wrap" style="margin-top:12px"><table><thead><tr><th>Sheet</th><th class="r">Rows</th></tr></thead><tbody>' +
      B.log.map(function (l) { return "<tr><td>" + e(l[0]) + '</td><td class="r">' + e(l[1]) + "</td></tr>"; }).join("") + "</tbody></table></div>";
    if (B.done && !B.busy) h += '<div class="banner good" style="margin-top:12px">✓ Backup downloaded. Open it in Excel or Google Sheets.</div>';
    return h + freshPart();
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest("[data-bk]");
    if (el && A) run();
    var fr = ev.target.closest("[data-fr]");
    if (!fr || !A || !A.isAdmin()) return;
    var bf = document.getElementById("f-fbefore");
    if (bf && bf.value) F.before = bf.value;
    var act = fr.getAttribute("data-fr");
    if (act === "find") loadTraining();
    else if (act === "pdf" && F.att) reportPdf();
    else if (act === "xls" && F.att) reportXls();
    else if (act === "go" && F.pdf && F.xls) {
      var c = document.getElementById("f-fconfirm");
      if (!c || c.value.trim().toUpperCase() !== "DELETE") { A.toast("Type DELETE to confirm"); return; }
      deleteTraining();
    }
  });

  window.EZBackup = { xlsx: xlsx, col: col };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { backup: function () { A = window.EZApp; return view(); } },
    menu: function () {
      A = window.EZApp;
      if (!A.isAdmin()) return [];
      var days = lastBackup() ? Math.floor((Date.now() - lastBackup()) / 864e5) : null;
      return [{ href: "#/backup", label: "Backup to Excel", icon: A.ICON.share || A.ICON.file, note: (days === null ? "No backup yet" : "Last backup " + (days ? days + " days ago" : "today")) + " · start fresh", badge: days === null || days > 31 ? "!" : "" }];
    },
    banners: function () {
      A = window.EZApp;
      if (!A.isAdmin()) return "";
      var last = lastBackup();
      return !last || Date.now() - last > 35 * 864e5 ? '<a class="banner banner-link" href="#/backup">💾 ' + (last ? "Last Excel backup was " + Math.floor((Date.now() - last) / 864e5) + " days ago" : "Make your first Excel backup of all data") + " →</a>" : "";
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
