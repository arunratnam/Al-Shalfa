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
    ["leaves", "Leave"], ["tasks", "Tasks"], ["staffdocs", "Documents"], ["announcements", "Announcements"], ["customers", "Customers"],
    ["whmoves", "Warehouse notes"], ["inquiries", "Inquiries"], ["jobs", "Job orders"], ["invoices", "Invoices"], ["salesconfig", "Proposal settings"]
  ];
  var SKIP = { signature: 1, driverSignature: 1, approverSignature: 1, staffSig: 1, otherSig: 1, data: 1 };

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
  function sheetXml(rows) {
    var out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>'];
    rows.forEach(function (r, ri) {
      out.push('<row r="' + (ri + 1) + '">');
      r.forEach(function (v, ci) {
        if (v === "" || v === null || v === undefined) return;
        var ref = col(ci) + (ri + 1), st = ri === 0 ? ' s="1"' : "";
        if (typeof v === "number" && isFinite(v)) out.push('<c r="' + ref + '"' + st + "><v>" + v + "</v></c>");
        else out.push('<c r="' + ref + '" t="inlineStr"' + st + '><is><t xml:space="preserve">' + xml(String(v).slice(0, 32000)) + "</t></is></c>");
      });
      out.push("</row>");
    });
    out.push("</sheetData></worksheet>");
    return out.join("");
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
        '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>') },
      { name: "xl/styles.xml", data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>') }
    ];
    sheets.forEach(function (s, i) { files.push({ name: "xl/worksheets/sheet" + (i + 1) + ".xml", data: utf8(sheetXml(s.rows)) }); });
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
      var info = [["EZ Staff backup"], ["Company", A.C.companyName || ""], ["Made", when(Date.now())], ["By", (A.st.user || {}).name || ""], [""],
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

  // ------------------------------------------------------------------ start fresh: delete training IN / OUT notes

  var F = { before: "2026-12-01", list: null, busy: false, msg: "" };
  function photoIdsOf(m) {
    var ids = (m.photoIds || []).slice();
    (m.items || []).forEach(function (it) { (it.dmgPhotoIds || []).forEach(function (p) { ids.push(p); }); });
    return ids;
  }
  function countTraining() {
    F.list = null; F.msg = ""; A.route();
    db().collection("whmoves").where("date", "<", F.before).get().then(function (s) {
      F.list = s.docs.map(function (d) { var m = d.data(); m.id = d.id; return m; });
      A.route();
    }).catch(function (x) { F.msg = "Couldn't read the notes: " + (x.message || x); A.route(); });
  }
  /** Deletes the notes (and their photos) dated before F.before, then restarts IN / OUT numbering if no note of that year is left. */
  function deleteTraining() {
    var list = F.list || [], refs = [];
    list.forEach(function (m) {
      refs.push(db().collection("whmoves").doc(m.id));
      photoIdsOf(m).forEach(function (p) { refs.push(db().collection("whphotos").doc(p)); });
    });
    F.busy = true; A.route();
    var chunks = [];
    for (var i = 0; i < refs.length; i += 400) chunks.push(refs.slice(i, i + 400));
    chunks.reduce(function (ch, part) {
      return ch.then(function () { var b = db().batch(); part.forEach(function (r) { b.delete(r); }); return b.commit(); });
    }, Promise.resolve()).then(function () {
      return db().collection("whmoves").get();
    }).then(function (rest) {
      var left = {};
      rest.docs.forEach(function (d) { var m = d.data(); left[m.type + "-" + String(m.date || "").slice(0, 4)] = 1; });
      var years = {};
      list.forEach(function (m) { years[String(m.date || "").slice(0, 4)] = 1; });
      years[F.before.slice(0, 4)] = 1;
      var resets = [];
      Object.keys(years).forEach(function (y) { ["in", "out"].forEach(function (t) { if (!left[t + "-" + y]) resets.push(db().collection("whcounters").doc(t + "-" + y).set({ n: 0 })); }); });
      return Promise.all(resets).then(function () { return resets.length; });
    }).then(function (nReset) {
      F.busy = false;
      F.msg = "✓ Deleted " + list.length + " training note" + (list.length === 1 ? "" : "s") + (nReset ? ". The next notes start again at IN-" + F.before.slice(0, 4) + "-0001 and OUT-" + F.before.slice(0, 4) + "-0001." : ".");
      F.list = [];
      A.route();
    }).catch(function (x) { F.busy = false; F.msg = "Stopped: " + (x.message || x) + ". Tap Count again and repeat to finish."; A.route(); });
  }
  function freshPart() {
    var h = '<div class="section-title" style="margin-top:28px"><h2>Start fresh: delete training IN / OUT notes</h2></div><div class="card stack">' +
      '<p class="sub" style="margin:0">Deletes only warehouse <b>Goods IN / OUT notes</b> (and their photos) dated <b>before</b> the date below. Everything else stays: staff, attendance, overtime, payroll, fuel bills and claims, customers, vehicles, inquiries. If no note is left for the year, numbering starts again at IN-0001 / OUT-0001.</p>' +
      '<div class="grid2"><div class="field"><label for="f-fbefore">Delete notes dated before</label><input type="date" id="f-fbefore" value="' + e(F.before) + '"></div>' +
      '<div class="field"><label>&nbsp;</label><button class="btn" data-fr="count">Count notes</button></div></div>';
    if (F.list && F.list.length) {
      var ins = F.list.filter(function (m) { return m.type === "in"; }).length, photos = A.sum(F.list, function (m) { return photoIdsOf(m).length; });
      var recent = lastBackup() && Date.now() - lastBackup() < 864e5;
      h += '<div class="banner warn"><b>' + F.list.length + " notes</b> dated before " + e(A.fmtDate(F.before)) + ": " + ins + " IN, " + (F.list.length - ins) + " OUT, " + photos + " photos. First " + e(F.list[0].no) + "…</div>" +
        (recent ? "" : '<div class="banner bad">Make a backup first (button above), so you still have a copy of the training notes.</div>') +
        '<div class="field"><label for="f-fconfirm">Type DELETE to confirm</label><input id="f-fconfirm" autocomplete="off" autocapitalize="characters"></div>' +
        '<button class="btn bad" data-fr="go"' + (F.busy ? " disabled" : "") + ">" + (F.busy ? "Deleting…" : "Delete " + F.list.length + " notes") + "</button>";
    } else if (F.list) h += '<div class="banner info">No IN / OUT notes dated before ' + e(A.fmtDate(F.before)) + ".</div>";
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
    if (fr.getAttribute("data-fr") === "count") countTraining();
    else if (fr.getAttribute("data-fr") === "go") {
      var c = document.getElementById("f-fconfirm");
      if (!c || c.value.trim().toUpperCase() !== "DELETE") { A.toast("Type DELETE to confirm"); return; }
      deleteTraining();
    }
  });

  window.EZBackup = { xlsx: xlsx };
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
