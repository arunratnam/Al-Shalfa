/*
 * 8.9.113 Invoices from the price cards (owner / IT: "based on the price card generate the invoice in our invoice format, from the daily IN and
 * OUT records of the app – auto generate, but I can edit every detail including CBM / SQM; bills and payments accurate, company side").
 * Only the MAIN EZ Management account (A.isMainOwner()). Pages: #/binv (invoices + balances), #/binv/new/<customerId>/<yyyy-mm>,
 * #/binv/i/<id> (invoice), #/binv/e/<id> (edit).
 *
 * Data lives in the whcap collection (rules: isMainOwner() – already there, so nothing to publish; whcap/main stays the capacity doc):
 *   whcap/ezinvcfg  {bank "Label: value" lines, terms, docs, signName, signTitle, signCo, preparedBy, p2 (print page 2 terms)}
 * #/binv/month (8.9.187): all invoices of the month together; storagerates.billWhen "adv" | "after" (asked once per customer, no default).
 *   whcap/ezinvno   {n} the last EZ-INV number used (the first invoice asks the owner for the next number, e.g. 544)
 *   whcap/ezinv_<n> {kind "ezinv", n, no "EZ-INV-0544", customerId, ym, toName, toAddr, date, d3 "due"|"svc", due, svc, orderNo, contact, currency,
 *                    shipper, shipTo, service, location, goods, volume, mode, note, lines [{d, q, r, a}], total, preparedBy, approvedBy,
 *                    calc {method, rate, from, to, storage, min, extras, total, close} (what the app worked out),
 *                    pays [{id, date, amount, method, ref, note, at, by}], paid, status unpaid|part|paid|cancelled, cancelNote, history,
 *                    createdAt/By, updatedAt/By}
 * The number comes from a transaction on whcap/ezinvno and the invoice id is the number itself, so a number is never used twice.
 * A line with CBM / SQM and a rate: amount = CBM × rate (3 decimals); without them the amount is typed.
 */
(function () {
  "use strict";
  var A = null;
  var V = { all: {}, cfg: null, cnt: null, loaded: false, unsub: null, err: "", draft: null, dkey: "", tab: "open", m: "", mt: {}, mw: {}, mrun: null };
  var METHODS_PAY = ["Cash", "Cheque", "Bank transfer", "Link paid", "WAMD transfer"];
  var DEF_TERMS = [
    "Invoices will be sent to the client every month based on the space and services utilized during the specified month. Invoices are to be settled within 14 days of receipt",
    "Standard insurance of up to KD50 per CBM is provided by EZ logistics, if client requires additional insurance, it will be at an additional charge",
    "Order requires a minimum 24-hour lead time, orders exceeding 10 CBM will require a minimum 48-hour lead time for preparation",
    "Working Hours: 08 am to 5 pm Saturday to Thursday, Excluding public holidays",
    "Excluded goods include but are not limited to; Jewelry and very high value items, any type of liquids, chemicals, flammable or explosive items, legally prohibited goods, plants or animals, any other products deemed unsafe by management.",
    "EZ STORAGE will not be responsible for any damage to items that are received with packing that does not meet our minimum standards for safe storage",
    "An inventory report is prepared and shared with the client at the end of every month, additional reports can be arranged based on client request and would be charged separately",
    "Security Deposit of one month of the above-mentioned quote to be submitted with the EZ STORAGE Finance department along with the signed contract, which shall than be reimbursed once all outstanding balance has been cleared and closure of contract"
  ];
  var DEF_DOCS = [
    "Copy of the individual civil ID with authorized Company signatory",
    "Copy of commercial license.",
    "Copy of the company contract.",
    "Copy of company Civil ID number.",
    "Copy of authenticated signature form from the Kuwait Chamber of Commerce & Industry.",
    "Recent Certificate from the Chamber of Commerce stating the company's name and duly authorized Person to sign on behalf of company.",
    "Letter authorizing Persons to receive and ship on behalf of your company with the civil ID. numbers, Signed by an Authorized Signatory with the following information of the staff (Name, Title, Email, and Mobile Number of Each Person)."
  ];
  var DEF_BANK = ["Bank Name:", "Account No:", "Account Name:", "Currency : KWD", "IBAN Code:", "Swift Code:"];

  function num(x) { return Number(x) || 0; }
  function r3(x) { return Math.round(num(x) * 1000) / 1000; }
  function k3(x) { return r3(x).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function hasV(x) { return x !== undefined && x !== null && String(x).trim() !== ""; }
  function pad(n) { return ("0" + n).slice(-2); }
  function addDays(ds, n) { var d = new Date(ds + "T12:00:00"); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  var MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  /** "06 December 2026" like the invoices */
  function longDate(ds) { return ds && /^\d{4}-\d{2}-\d{2}$/.test(ds) ? ds.slice(8, 10) + " " + MON[Number(ds.slice(5, 7)) - 1] + " " + ds.slice(0, 4) : String(ds || ""); }
  function shortDmy(ds) { return ds ? ds.slice(8, 10) + "." + MON[Number(ds.slice(5, 7)) - 1].slice(0, 3).toUpperCase() + "." + ds.slice(0, 4) : ""; }
  function noOf(n) { return "EZ-INV-" + (n < 10000 ? ("000" + n).slice(-4) : String(n)); }

  /** "( Eight Hundred Sixty Seven and Two Seven Three Only )" – the words of our invoices (fils read digit by digit) */
  function words(n) {
    var ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
    var tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
    function u1000(x) {
      var h = Math.floor(x / 100), r = x % 100, o = [];
      if (h) o.push(ones[h] + " Hundred");
      if (r) o.push(r < 20 ? ones[r] : tens[Math.floor(r / 10)] + (r % 10 ? " " + ones[r % 10] : ""));
      return o.join(" ");
    }
    n = Math.floor(n);
    if (!n) return "Zero";
    var parts = [];
    [["Million", 1e6], ["Thousand", 1e3]].forEach(function (u) { var q = Math.floor(n / u[1]); if (q) { parts.push(u1000(q) + " " + u[0]); n -= q * u[1]; } });
    if (n) parts.push(u1000(n));
    return parts.join(" ");
  }
  function amountWords(v) {
    var m = Math.round(Math.abs(num(v)) * 1000), kd = Math.floor(m / 1000), f = m % 1000;
    var dig = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
    var fs = f ? " and " + ("00" + f).slice(-3).split("").map(function (c) { return dig[Number(c)]; }).join(" ") : "";
    return (num(v) < 0 ? "Minus " : "") + words(kd) + fs + " Only";
  }
  function lineAmt(l) { return hasV(l.q) && hasV(l.r) ? r3(num(l.q) * num(l.r)) : r3(l.a); }
  function totalOf(d) { return r3((d.lines || []).reduce(function (s, l) { return s + lineAmt(l); }, 0)); }
  function paidOf(v) { return r3((v.pays || []).reduce(function (s, p) { return s + num(p.amount); }, 0)); }
  function statusOf(v) { if (v.status === "cancelled") return "cancelled"; var p = paidOf(v), t = r3(v.total); return p >= t - 0.0005 && t > 0 ? "paid" : p > 0.0005 ? "part" : "unpaid"; }
  function overdue(v) { var s = statusOf(v); return (s === "unpaid" || s === "part") && v.due && v.due < A.today(); }
  function balance(v) { return statusOf(v) === "cancelled" ? 0 : r3(num(v.total) - paidOf(v)); }

  /* ---------- data ---------- */
  function can() { A = A || window.EZApp; return !!(A && A.st && A.st.user && A.isMainOwner && A.isMainOwner()); }
  function db() { return A.S.db(); }
  function me() { return A.st.user || {}; }
  function custList() { return (window.EZWh && window.EZWh.customers && window.EZWh.customers()) || []; }
  function cust(id) { return custList().filter(function (x) { return x.id === id; })[0] || null; }
  function cfg() {
    var c = V.cfg || {};
    return { bank: Array.isArray(c.bank) ? c.bank : DEF_BANK, terms: Array.isArray(c.terms) ? c.terms : DEF_TERMS, docs: Array.isArray(c.docs) ? c.docs : DEF_DOCS,
      signName: hasV(c.signName) ? c.signName : String(me().name || "").split(" ")[0].toUpperCase(), signTitle: hasV(c.signTitle) ? c.signTitle : "SALES IN CHARGE",
      signCo: hasV(c.signCo) ? c.signCo : "EZ STORAGE", preparedBy: hasV(c.preparedBy) ? c.preparedBy : String(me().name || "").toUpperCase(), p2: c.p2 !== false, next: c.next };
  }
  function list() { return Object.keys(V.all).map(function (k) { return V.all[k]; }).sort(function (a, b) { return num(b.n) - num(a.n); }); }
  function watch() {
    if (V.unsub || !can()) return;
    V.unsub = db().collection("whcap").onSnapshot(function (s) {
      V.all = {}; V.cfg = null; V.cnt = null;
      s.docs.forEach(function (d) {
        var x = d.data();
        if (d.id === "ezinvcfg") V.cfg = x; else if (d.id === "ezinvno") V.cnt = x;
        else if (x && x.kind === "ezinv") { x.id = d.id; V.all[d.id] = x; }
      });
      V.loaded = true; V.err = ""; A.refresh();
    }, function (er) { V.loaded = true; V.err = (er && er.message) || "Not allowed"; V.unsub = null; A.refresh(); });
  }
  function errText(er) { var m = (er && er.message) || String(er || ""); return /permission/i.test(m) ? "Not allowed." : m; }
  function hist(text) { return { at: Date.now(), by: me().name || "", byUid: me().uid || "", text: text }; }
  function forPeriod(cid, ym) { return list().filter(function (v) { return v.customerId === cid && v.ym === ym && v.status !== "cancelled"; }); }

  /** 8.9.184 billed by job order: one invoice for all of them, or for one (r.only) */
  function draftJobs(cid, ym, r, c, cd, prev) {
    var js = r.jobs.map(function (id) { return window.EZJobs.job(id) || {}; }), nos = js.map(function (j) { return j.jobNo; }).filter(Boolean), vol = [], cb = 0;
    r.lines.forEach(function (l) { if (l.unit === "CBM" && num(l.qty)) cb = 1; });
    js.forEach(function (j) { (j.bill || []).forEach(function (b) { if (b.k !== "cbm") vol.push(window.EZJobs.volTxt(b).toUpperCase().replace(/×/g, "X")); else cb = 1; }); });
    if (cb) { var mx = {}; r.lines.forEach(function (l) { if (l.unit === "CBM" && num(l.qty)) mx[l.jid] = Math.max(mx[l.jid] || 0, num(l.qty)); }); var s = Object.keys(mx).reduce(function (t, k) { return t + mx[k]; }, 0); if (s > 0) vol.unshift(k3(s) + " CBM"); }
    var today = A.today(), pt = MON[Number(ym.slice(5, 7)) - 1].toUpperCase() + " " + ym.slice(0, 4), one = r.only ? js[0] || {} : {};
    return {
      customerId: cid, ym: ym, wh: one.warehouse || prev.wh || "", toName: String(c.name || "").toUpperCase(), toAddr: String(prev.toAddr || c.address || "").toUpperCase(),
      date: today, d3: prev.d3 || "due", due: addDays(today, cd.payDays || 30), svc: prev.svc || "", orderNo: nos.join(", "), contact: String(prev.contact || c.contact || "").toUpperCase(),
      currency: "KWD", shipper: String(c.name || "").toUpperCase(), shipTo: prev.shipTo || "", service: prev.service || "STORAGE", location: prev.location || "", goods: prev.goods || "General",
      volume: vol.join(" + "), mode: prev.mode || "AC", jobId: r.only || "", jobNo: r.only ? nos[0] || "" : "",
      note: "BILLING PERIOD - " + (cd.billDay === 1 && cd.jobMode !== "rcv" ? pt : shortDmy(r.period.from) + " TO " + shortDmy(r.period.to)),
      lines: r.lines.filter(function (l) { return Math.abs(num(l.amount)) > 0.0005; }).map(function (l) { return { d: l.iv || l.desc, q: hasV(l.iq) ? l.iq : "", r: hasV(l.ir) ? l.ir : "", a: r3(l.amount) }; }),
      preparedBy: cfg().preparedBy, approvedBy: "",
      calc: { method: "job", rate: 0, from: r.period.from, to: r.period.to, storage: r.storage, min: r.min, extras: r.extras, total: r.total, close: r.cbm.close, warn: r.warn.length }
    };
  }
  function whName(id) { return ((A.tcfg().warehouses || []).filter(function (w) { return w.id === id; })[0] || {}).name || ""; }
  /** a new invoice from the price card + the goods notes (everything editable before saving) */
  function draftFrom(cid, ym, r) {
    var c = cust(cid) || {}, cd = window.EZBill.card(cid), prev = list().filter(function (v) { return v.customerId === cid && v.status !== "cancelled"; })[0] || {};
    var today = A.today(), m = cd.method;
    var vol = m === "sqm" ? num(cd.qty) + " SQM" : m === "shelf" ? num(cd.qty) + " SHELVES" : m === "fix" ? "" : k3(r.cbm.close) + " CBM";
    if (r.byJob && r.only) {
      var sj = list().filter(function (v) { return v.customerId === cid && v.jobId === r.only && v.status !== "cancelled"; })[0], jw = (window.EZJobs.job(r.only) || {}).warehouse || "";
      if (sj) prev = sj; else { var pv = {}; for (var k in prev) pv[k] = prev[k]; pv.wh = ""; pv.shipTo = ""; pv.goods = ""; pv.mode = ""; pv.location = whName(jw).toUpperCase(); prev = pv; }
    }
    // 8.9.183: containers / SQM / shelves / locations of the price card
    if (r.byJob) return draftJobs(cid, ym, r, c, cd, prev);
    window.EZBill.units(cid).forEach(function (x, i) { if (x.n == null || (i === 0 && (m === "sqm" || m === "shelf"))) return; vol += (vol ? " + " : "") + (x.u === "cont" ? x.t : x.n + (x.u === "sqm" ? " SQM" : x.u === "shelf" ? " SHELVES" : " LOCATIONS")).toUpperCase().replace(/×/g, "X"); });
    return {
      customerId: cid, ym: ym, wh: prev.wh || "", toName: String(c.name || "").toUpperCase(), toAddr: String(prev.toAddr || c.address || "").toUpperCase(),
      date: today, d3: prev.d3 || "due", due: addDays(today, cd.payDays || 30), svc: prev.svc || "", orderNo: prev.orderNo || "", contact: String(prev.contact || c.contact || "").toUpperCase(),
      currency: "KWD", shipper: String(c.name || "").toUpperCase(), shipTo: prev.shipTo || "", service: prev.service || "STORAGE", location: prev.location || "", goods: prev.goods || "General",
      volume: vol, mode: prev.mode || "AC",
      note: "BILLING PERIOD - " + (cd.billDay === 1 ? MON[Number(ym.slice(5, 7)) - 1].toUpperCase() + " " + ym.slice(0, 4) : shortDmy(r.period.from) + " TO " + shortDmy(r.period.to)),
      lines: r.lines.filter(function (l) { return Math.abs(num(l.amount)) > 0.0005; }).map(function (l) { return { d: l.iv || l.desc, q: hasV(l.iq) ? l.iq : "", r: hasV(l.ir) ? l.ir : "", a: r3(l.amount) }; }),
      preparedBy: cfg().preparedBy, approvedBy: "",
      calc: { method: m || "", rate: num(cd.rate), from: r.period.from, to: r.period.to, storage: r.storage, min: r.min, extras: r.extras, total: r.total, close: r.cbm.close }
    };
  }

  /* ---------- PDF (A4 in points, measured from our own invoice) ---------- */
  function buildPdf(v) {
    var J = window.jspdf.jsPDF, doc = new J({ unit: "pt", format: "a4", compress: true }), art = window.EZ_INVART || {}, c = cfg();
    var L = 27, R = 568, page = 1;
    var T = function (t) { return String(t === undefined || t === null ? "" : t).replace(/[−–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/×/g, "x"); };
    doc.setProperties({ title: v.no + " " + T(v.toName) });
    function chrome() {
      if (art.head) try { doc.addImage(art.head, "JPEG", 20, 10, 550, 70, "invhead"); } catch (e) {}
      if (art.foot) try { doc.addImage(art.foot, "JPEG", 10, 772, 570, 70, "invfoot"); } catch (e) {}
      doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(128, 128, 128);
      doc.text("Page : " + page, 297.5, 752, { align: "center" });
      doc.setTextColor(0, 0, 0); doc.setFontSize(9);
    }
    function newPage() { doc.addPage(); page++; chrome(); return 104; }
    function box(x, y, w, h, lw) { doc.setLineWidth(lw || 0.5); doc.setDrawColor(0, 0, 0); doc.rect(x, y, w, h); }
    function split(t, w) { return doc.splitTextToSize(T(t), w); }
    doc.setLineWidth(0.5);
    chrome();
    // title
    doc.setFont("helvetica", "bold"); doc.setFontSize(11);
    doc.text("INVOICE", 297.5, 99, { align: "center" });
    var tw = doc.getTextWidth("INVOICE"); doc.setLineWidth(0.7); doc.line(297.5 - tw / 2, 102.2, 297.5 + tw / 2, 102.2);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    // TO + invoice details
    var y = 105.1, rows = [["Invoice No", v.no], ["Invoice Date", longDate(v.date)], v.d3 === "svc" ? ["Service Date", longDate(v.svc)] : ["Due Date", longDate(v.due)],
      ["Order No", v.orderNo], ["Contact", v.contact], ["Currency", v.currency || "KWD"]];
    var ry = y, cells = rows.map(function (rw) { var ls = split(rw[1], 124); return { k: rw[0], ls: ls, h: Math.max(17.3, ls.length * 13.5 + 4) }; });
    var rh = cells.reduce(function (s, x) { return s + x.h; }, 0);
    doc.setFontSize(8);
    var nameL = split(v.toName, 250), addrL = split(v.toAddr, 250);
    var lh = 20 + (nameL.length + addrL.length) * 13.7 + 6, bh = Math.max(rh, lh);
    doc.setFontSize(9);
    box(L, y, 286.5 - L, bh);
    doc.text("TO,", 33, y + 13.5);
    doc.setFontSize(8);
    nameL.concat(addrL).forEach(function (t, i) { doc.text(t, 33, y + 26 + i * 13.7); });
    doc.setFontSize(9);
    cells.forEach(function (x, i) {
      var h = i === cells.length - 1 ? x.h + (bh - rh) : x.h;
      box(286.5, ry, 151.5, h); box(438, ry, 130, h);
      doc.text(x.k, 288.7, ry + h / 2 + 3.2);
      x.ls.forEach(function (t, j) { doc.text(t, 439.2, ry + h / 2 + 3.2 - (x.ls.length - 1) * 6.75 + j * 13.5); });
      ry += h;
    });
    y += bh + 4.5;
    // shipper / ship to
    var sh = split(v.shipper, 420), stl = split(v.shipTo, 410);
    var h1 = Math.max(18.9, sh.length * 13.5 + 6);
    box(L, y, R - L, h1); doc.text("Shipper", 29, y + 12.3); doc.text(":", 137.8, y + 12.3); sh.forEach(function (t, i) { doc.text(t, 142.5, y + 12.3 + i * 13.5); });
    y += h1;
    var h2 = Math.max(31, stl.length * 13.5 + 8);
    box(L, y, R - L, h2); doc.text("Ship to", 29, y + 13.5); doc.text("Address", 29, y + 27); doc.text(":", 144.5, y + h2 / 2 + 3); stl.forEach(function (t, i) { doc.text(t, 150, y + 13.5 + i * 13.5); });
    y += h2 + 0.5;
    // service grid
    var g = [["Service", v.service, "Location", v.location], ["Goods / PKGS", v.goods, "Volume / Gross Weight", v.volume], ["Storage Mode", v.mode, "", ""]];
    var gx = [L, 162.2, 297.5, 405.7, R];
    g.forEach(function (rw) {
      for (var i = 0; i < 4; i++) { box(gx[i], y, gx[i + 1] - gx[i], 19.4); doc.text(doc.splitTextToSize(T(rw[i]), gx[i + 1] - gx[i] - 4)[0] || "", gx[i] + 2, y + 13.4); }
      y += 19.4;
    });
    y += 4.5;
    // note
    var nl = split(v.note, 470), nh = Math.max(22.9, nl.length * 13.5 + 9);
    box(L, y, 81 - L, nh); box(81, y, R - 81, nh);
    doc.text("Note", 33, y + nh / 2 + 3.2); nl.forEach(function (t, i) { doc.text(t, 93.1, y + nh / 2 + 3.2 - (nl.length - 1) * 6.75 + i * 13.5); });
    y += nh + 6.2;
    // lines
    var cx = [29, 82.7, 458.6, 566];
    function head() {
      doc.setFillColor(0, 51, 102); doc.rect(cx[0], y, cx[3] - cx[0], 21.4, "F");
      for (var i = 0; i < 3; i++) box(cx[i], y, cx[i + 1] - cx[i], 21.4);
      doc.setTextColor(255, 255, 255); doc.text("No.", 37, y + 14.2); doc.text("Particulars.", 90.7, y + 14.2); doc.text("Amount.", 478.8, y + 14.2); doc.setTextColor(0, 0, 0);
      y += 21.4;
    }
    head();
    (v.lines || []).forEach(function (l, i) {
      var ls = [];
      String(l.d || "").split("\n").forEach(function (p) { ls = ls.concat(split(p, 360)); });
      var h = Math.max(21.4, ls.length * 13.5 + 8);
      if (y + h > 735) { y = newPage(); head(); }
      for (var k = 0; k < 3; k++) box(cx[k], y, cx[k + 1] - cx[k], h);
      var mid = y + h / 2 + 3.2;
      doc.text(String(i + 1), 37, mid);
      ls.forEach(function (t, j) { doc.text(t, 90.7, mid - (ls.length - 1) * 6.75 + j * 13.5); });
      doc.text(k3(lineAmt(l)), 561, mid, { align: "right" });
      y += h;
    });
    var tot = r3(v.total), wd = "( " + amountWords(tot) + " )";
    [["Net Total", false], ["Grand Total", true]].forEach(function (t) {
      if (y + 19.4 > 735) { y = newPage(); }
      box(cx[0], y, cx[2] - cx[0], 19.4); box(cx[2], y, cx[3] - cx[2], 19.4);
      doc.setFont("helvetica", t[1] ? "bold" : "normal"); doc.text(t[0], 41, y + 12.9); doc.setFont("helvetica", "normal");
      var ws = doc.splitTextToSize(wd, 260);
      if (ws.length > 1) doc.setFontSize(7.5);
      doc.text(doc.splitTextToSize(wd, 300)[0], 297.5, y + 12.9, { align: "center" });
      doc.setFontSize(9);
      doc.text(k3(tot), 561, y + 12.9, { align: "right" });
      y += 19.4;
    });
    // terms & bank + received by
    y += 14.2;
    var bank = c.bank.filter(function (x) { return hasV(x); }), bankH = 15.4 + 17.3 + bank.length * 17.3;
    if (y + bankH > 740) y = newPage();
    var top = y;
    doc.setFillColor(238, 240, 241); doc.rect(L, y, R - L, 15.4, "F"); box(L, y, R - L, 15.4);
    doc.text("Terms & Conditions", 32, y + 11); y += 15.4;
    box(L, y, R - L, 17.3); doc.setFont("helvetica", "bold"); doc.text("BANK DETAILS", 33, y + 12); doc.setFont("helvetica", "normal"); y += 17.3;
    bank.forEach(function (b) {
      var s = String(b), k = s.indexOf(":"), lab = k >= 0 ? s.slice(0, k + 1) : s, val = k >= 0 ? s.slice(k + 1).trim() : "";
      box(L, y, 297.5 - L, 17.3); box(297.5, y, R - 297.5, 17.3);
      doc.text(" " + T(lab), 33, y + 12); doc.text(" " + (doc.splitTextToSize(T(val), 260)[0] || ""), 303.5, y + 12);
      y += 17.3;
    });
    var rcvH = 20 + 4 * 13.5 + 6;
    if (y + rcvH > 740) {
      box(L, top, R - L, y - top); y = newPage(); top = y; doc.setLineWidth(0.5); doc.line(L, top, R, top); y += 4;
    } else y += 20;
    ["Received by,", "Name :", "Phone :", "Signature :"].forEach(function (t, i) { doc.text(t, 32, y + 9 + i * 13.5); });
    y += 4 * 13.5 + 6;
    doc.setLineWidth(0.5); doc.line(L, top, L, y); doc.line(R, top, R, y); doc.line(L, y, R, y);
    // page 2: prepared / approved, terms, required documents, signed by
    y = page === 1 ? newPage() : y + 12;
    if (y + 20 > 740) y = newPage();
    var px = [30, 102.9, 297.5, 370.5, 565];
    for (var i = 0; i < 4; i++) box(px[i], y, px[i + 1] - px[i], 15);
    doc.text("Prepared By", 40, y + 10.5); doc.text(doc.splitTextToSize(T(v.preparedBy || ""), 190)[0] || "", 112.9, y + 10.5);
    doc.text("Approved By", 307.5, y + 10.5); doc.text(doc.splitTextToSize(T(v.approvedBy || ""), 190)[0] || "", 380.5, y + 10.5);
    y += 36;
    function listBlock(title, items) {
      if (!items.length) return;
      if (y + 30 > 740) y = newPage();
      doc.setFont("helvetica", "bold"); doc.text(title, 35, y); var w = doc.getTextWidth(title); doc.setLineWidth(0.5); doc.line(35, y + 1.5, 35 + w, y + 1.5); doc.setFont("helvetica", "normal");
      y += 13.5;
      items.forEach(function (t, i) {
        var ls = split(t, 497);
        if (y + ls.length * 13.5 > 745) y = newPage() + 10;
        doc.text((i + 1) + ".", 55, y);
        ls.forEach(function (x, j) { doc.text(x, 68.3, y + j * 13.5); });
        y += ls.length * 13.5;
      });
      y += 12;
    }
    if (c.p2) { listBlock("TERMS & CONDITIONS", c.terms.filter(hasV)); listBlock("REQUIRED DOCUMENTS", c.docs.filter(hasV)); }
    if (y + 75 > 745) y = newPage() + 10;
    y += 10;
    doc.text("Signed By,", 35, y); doc.text("Signed By,", 297.5, y);
    doc.text(T(c.signName), 35, y + 13.5); doc.text("NAME:", 297.5, y + 13.5);
    doc.text(T(c.signTitle), 35, y + 27); doc.text("COMPANY NAME:", 297.5, y + 27);
    doc.setFont("helvetica", "bold"); doc.text(T(c.signCo), 35, y + 40.5); doc.setFont("helvetica", "normal");
    if (window.EZPdf && window.EZPdf.coStamp) window.EZPdf.coStamp(doc, 175, y + 20, 70);
    if (v.status === "cancelled") {
      for (var p = 1; p <= doc.getNumberOfPages(); p++) { doc.setPage(p); doc.setTextColor(200, 30, 30); doc.setFontSize(40); doc.text("CANCELLED", 297.5, 430, { align: "center", angle: 30 }); }
      doc.setTextColor(0, 0, 0);
    }
    return doc;
  }
  function pdfName(v) { return v.no + " " + String(v.toName || "").replace(/[\\/:*?"<>|]/g, "").slice(0, 40) + ".pdf"; }
  function pdfOut(v, share) {
    if (!window.jspdf) { A.toast("PDF maker not loaded – check the connection"); return; }
    try {
      var blob = buildPdf(v).output("blob");
      if (share) A.shareFile(blob, pdfName(v), v.no); else A.saveFile(blob, pdfName(v));
    } catch (e) { A.toast("Could not make the PDF: " + (e && e.message)); }
  }

  /* ---------- screens ---------- */
  function e(s) { return A.esc(s); }
  function chip(v) {
    var s = statusOf(v);
    if (s === "cancelled") return '<span class="status bad">Cancelled</span>';
    if (s === "paid") return '<span class="status good">Paid</span>';
    if (overdue(v)) return '<span class="status bad">Overdue · ' + k3(balance(v)) + " due</span>";
    return s === "part" ? '<span class="status warn">Part paid · ' + k3(balance(v)) + " due</span>" : '<span class="status warn">Not paid</span>';
  }
  function viewList() {
    watch();
    var h = '<a class="link back-link" href="#/bill">← Billing check</a><div class="page-head"><h1>🧾 Invoices</h1><p class="sub">EZ-INV invoices made from the price cards. Only you see this.</p></div>';
    if (V.err) return h + '<div class="card"><b>Could not read.</b><p class="sub">' + e(V.err) + "</p></div>";
    if (!V.loaded) return h + '<div class="card"><p class="sub">Loading…</p></div>';
    var all = list(), live = all.filter(function (v) { return v.status !== "cancelled"; }), ym = A.today().slice(0, 7);
    var due = 0, od = 0, odN = 0, monT = 0, monP = 0;
    live.forEach(function (v) { due += balance(v); if (overdue(v)) { od += balance(v); odN++; } if (String(v.date || "").slice(0, 7) === ym) monT += num(v.total); (v.pays || []).forEach(function (p) { if (String(p.date || "").slice(0, 7) === ym) monP += num(p.amount); }); });
    h += '<div class="bl-kpis"><div><b>' + k3(monT) + "</b><span>invoiced this month</span></div><div><b>" + k3(monP) + "</b><span>received this month</span></div><div><b>" + k3(due) +
      '</b><span>still to receive</span></div><div class="' + (odN ? "ei-bad" : "") + '"><b>' + k3(od) + "</b><span>" + odN + " overdue</span></div></div>";
    h += '<div class="row bl-acts"><a class="btn small primary" href="#/binv/month">📅 Invoices to send</a><button class="btn small" data-ei="cfg">⚙ Invoice settings</button><button class="btn small" data-ei="xls">⬇ Excel</button><a class="btn small" href="#/bill">+ New invoice (choose customer)</a></div>';
    var tabs = [["open", "To receive"], ["over", "Overdue"], ["paid", "Paid"], ["all", "All"], ["cust", "By customer"]];
    h += '<div class="chips ei-tabs">' + tabs.map(function (t) { return '<button class="chip' + (V.tab === t[0] ? " on" : "") + '" data-ei="tab" data-v="' + t[0] + '">' + t[1] + "</button>"; }).join("") + "</div>";
    if (V.tab === "cust") {
      var by = {};
      live.forEach(function (v) { var b = by[v.customerId] = by[v.customerId] || { name: v.toName, n: 0, t: 0, p: 0, od: 0 }; b.n++; b.t += num(v.total); b.p += paidOf(v); if (overdue(v)) b.od += balance(v); });
      var ks = Object.keys(by).sort(function (a, b) { return (by[b].t - by[b].p) - (by[a].t - by[a].p); });
      return h + (ks.length ? '<div class="list card flush">' + ks.map(function (k) {
        var b = by[k];
        return '<div class="item"><div class="main"><b>' + e(b.name) + "</b><span>" + b.n + " invoices · invoiced " + k3(b.t) + " · received " + k3(b.p) + (b.od ? ' · <b class="bad-text">overdue ' + k3(b.od) + "</b>" : "") +
          '</span></div><div class="side"><b class="bl-amt">' + k3(b.t - b.p) + '</b><span class="sub" style="margin:0;font-size:12px">KD due</span></div></div>';
      }).join("") + "</div>" : '<div class="card"><p class="sub">No invoices yet.</p></div>');
    }
    var sel = all.filter(function (v) {
      var s = statusOf(v);
      return V.tab === "all" || (V.tab === "open" && (s === "unpaid" || s === "part")) || (V.tab === "over" && overdue(v)) || (V.tab === "paid" && s === "paid");
    });
    if (!sel.length) return h + '<div class="card"><p class="sub">' + (all.length ? "Nothing here." : "No invoices yet. Open a customer in Billing check and tap “🧾 Make invoice”.") + "</p></div>";
    return h + '<div class="list card flush">' + sel.map(function (v) {
      return '<a class="item" href="#/binv/i/' + e(v.id) + '"><div class="main"><b>' + e(v.no) + " · " + e(v.toName) + "</b><span>" + e(longDate(v.date)) + " · due " + e(longDate(v.due)) + " · " + e(v.note || "") + "</span>" + chip(v) +
        '</div><div class="side"><b class="bl-amt">' + k3(v.total) + '</b><span class="sub" style="margin:0;font-size:12px">KD</span></div></a>';
    }).join("") + "</div>";
  }

  function inp(k, label, val, type, extra) {
    return '<div class="field"><label>' + e(label) + "</label>" + (type === "area" ? '<textarea data-ek="' + k + '" rows="2">' + e(val || "") + "</textarea>" :
      '<input data-ek="' + k + '" type="' + (type || "text") + '" value="' + e(val || "") + '"' + (extra || "") + ">") + "</div>";
  }
  // 8.9.135 (owner: business dashboard – revenue per site): each invoice says which warehouse it is for
  function whSel(d) {
    var ws = (A.tcfg().warehouses || []);
    return '<div class="field"><label>🏢 Warehouse (site) – for the business dashboard</label><select data-ek="wh" data-nosearch><option value="">– choose –</option>' +
      ws.map(function (w) { return '<option value="' + e(w.id) + '"' + (d.wh === w.id ? " selected" : "") + ">" + e(w.name) + "</option>"; }).join("") + "</select></div>";
  }
  function linesHtml(d) {
    return (d.lines || []).map(function (l, i) {
      var auto = hasV(l.q) && hasV(l.r);
      return '<div class="ei-ln" data-li="' + i + '"><div class="ei-lh"><b>' + (i + 1) + '.</b><button type="button" class="link" data-ei="up" data-v="' + i + '"' + (i ? "" : " disabled") + '>↑</button><button type="button" class="link bad-link" data-ei="ldel" data-v="' + i + '">Remove</button></div>' +
        '<textarea data-lk="d" rows="' + Math.max(2, String(l.d || "").split("\n").length) + '">' + e(l.d || "") + "</textarea>" +
        '<div class="ei-lq"><div class="field"><label>CBM / SQM / qty</label><input data-lk="q" type="number" step="0.001" inputmode="decimal" value="' + e(hasV(l.q) ? l.q : "") + '"></div>' +
        '<div class="field"><label>Rate KD</label><input data-lk="r" type="number" step="0.001" inputmode="decimal" value="' + e(hasV(l.r) ? l.r : "") + '"></div>' +
        '<div class="field"><label>Amount KD</label><input data-lk="a" type="number" step="0.001" inputmode="decimal" value="' + e(k3(lineAmt(l)).replace(/,/g, "")) + '"' + (auto ? ' readonly title="CBM × rate"' : "") + "></div></div>" +
        (auto ? '<span class="sub ei-auto">= ' + e(l.q) + " × " + e(l.r) + " (clear CBM or rate to type the amount)</span>" : "") + "</div>";
    }).join("");
  }
  function totHtml(d) { var t = totalOf(d); return "<span>Grand Total</span><b>" + k3(t) + " KD</b><em>( " + e(amountWords(t)) + " )</em>"; }
  function editor(d, title, isNew) {
    var c = cfg(), warn = "";
    if (isNew) {
      var ex = forPeriod(d.customerId, d.ym).filter(function (v) { return !d.jobId || !v.jobId || v.jobId === d.jobId; });
      if (d.calc && d.calc.warn) warn = '<div class="card ei-warn">⚠ Billing check has ' + d.calc.warn + ' warning(s) for this month. <a href="#/bill/c/' + e(d.customerId) + "/" + e(d.ym) + '">Look first →</a></div>';
      if (ex.length) warn += '<div class="card ei-warn">⚠ Already made for this month: <b>' + ex.map(function (v) { return e(v.no) + " (" + k3(v.total) + " KD)"; }).join(", ") + "</b>. Saving makes another invoice.</div>";
    }
    var nextTxt = isNew ? (V.cnt ? noOf(Math.max(num(V.cnt.n) + 1, num(c.next))) : c.next ? noOf(num(c.next)) : "first invoice – you type the number") : d.no;
    return '<a class="link back-link" href="' + (isNew ? "#/bill/c/" + e(d.customerId) + "/" + e(d.ym) : "#/binv/i/" + e(d.id)) + '">← Back</a><div class="page-head"><h1>' + e(title) + '</h1><p class="sub">Invoice no.: <b>' + e(nextTxt) + "</b>. Every box can be changed. Nothing is saved until you tap Save.</p></div>" + warn +
      (isNew && d.calc ? '<div class="bl-safe">💡 Worked out by the app from the price card and the goods notes: <b>' + k3(d.calc.total) + " KD</b> (" + e(d.calc.from) + " → " + e(d.calc.to) + "). CBM is rounded UP.</div>" : "") +
      '<form class="stack ei-form" onsubmit="return false">' +
      '<div class="card"><h3>To</h3>' + inp("toName", "Customer name", d.toName) + inp("toAddr", "Address", d.toAddr, "area") + "</div>" +
      '<div class="card"><h3>Invoice details</h3><div class="grid2">' + inp("date", "Invoice Date", d.date, "date") +
      '<div class="field"><label>Third line</label><select data-ek="d3" data-nosearch><option value="due"' + (d.d3 !== "svc" ? " selected" : "") + '>Due Date</option><option value="svc"' + (d.d3 === "svc" ? " selected" : "") + ">Service Date</option></select></div>" +
      inp("due", "Due Date (payment)", d.due, "date") + inp("svc", "Service Date", d.svc, "date") + inp("orderNo", "Order No", d.orderNo, "text", ' placeholder="EZ-JO-00131"') + inp("contact", "Contact", d.contact) + inp("currency", "Currency", d.currency) + "</div></div>" +
      '<div class="card"><h3>Shipment</h3>' + whSel(d) + inp("shipper", "Shipper", d.shipper) + inp("shipTo", "Ship to Address", d.shipTo) + '<div class="grid2">' + inp("service", "Service", d.service) + inp("location", "Location", d.location, "text", ' placeholder="Mina Shuaiba"') +
      inp("goods", "Goods / PKGS", d.goods) + inp("volume", "Volume / Gross Weight (CBM / SQM)", d.volume) + inp("mode", "Storage Mode", d.mode) + "</div>" + inp("note", "Note", d.note) + "</div>" +
      '<div class="card"><h3>Particulars</h3><div id="ei-lines">' + linesHtml(d) + '</div><button type="button" class="btn small" data-ei="ladd">+ Add a line</button>' + (isNew ? ' <button type="button" class="btn small" data-ei="recalc">↻ Work out again from the goods notes</button>' : "") +
      '<div class="ei-tot" id="ei-tot">' + totHtml(d) + "</div></div>" +
      '<div class="card"><div class="grid2">' + inp("preparedBy", "Prepared By", d.preparedBy) + inp("approvedBy", "Approved By", d.approvedBy) + "</div></div>" +
      '<div class="btn-row"><button type="button" class="btn" data-ei="preview">👁 Preview PDF</button><button type="button" class="btn primary" data-ei="save">' + (isNew ? "✅ Save invoice" : "✅ Save changes") + "</button></div></form>";
  }
  function viewNew(cid, ym, jid) {
    watch();
    var key = "new|" + cid + "|" + ym + (jid ? "|" + jid : "");
    if (V.dkey === key && V.draft) return editor(V.draft, "🧾 New invoice", true);
    if (!window.EZBill || !window.EZBill.result) return '<div class="card"><p class="sub">Billing check is not loaded.</p></div>';
    window.EZBill.watch();
    if (!V.loaded || !window.EZBill.loaded()) return '<div class="card"><p class="sub">Loading…</p></div>';
    if (!window.EZBill.hasCard(cid)) return '<div class="card"><p class="sub">This customer has no price card yet. <a href="#/bill/c/' + e(cid) + '">Add one first →</a></p></div>';
    var r = jid ? window.EZBill.resultJob(cid, ym, jid) : window.EZBill.result(cid, ym);
    if (!r) return '<div class="card"><p class="sub">Reading the goods notes…</p></div>';
    V.draft = draftFrom(cid, ym, r); V.dkey = key;
    return editor(V.draft, "🧾 New invoice", true);
  }
  function viewEdit(id) {
    watch();
    if (!V.loaded) return '<div class="card"><p class="sub">Loading…</p></div>';
    var v = V.all[id];
    if (!v) return '<div class="card"><p class="sub">Invoice not found.</p></div>';
    if (V.dkey !== "edit|" + id || !V.draft) { V.draft = JSON.parse(JSON.stringify(v)); V.dkey = "edit|" + id; }
    return editor(V.draft, "✏️ Edit " + v.no, false);
  }
  function viewOne(id) {
    watch();
    V.draft = null; V.dkey = "";
    if (!V.loaded) return '<div class="card"><p class="sub">Loading…</p></div>';
    var v = V.all[id];
    if (!v) return '<a class="link back-link" href="#/binv">← Invoices</a><div class="card"><p class="sub">Invoice not found.</p></div>';
    var s = statusOf(v), paid = paidOf(v);
    var h = '<a class="link back-link" href="#/binv">← Invoices</a><div class="page-head"><h1>' + e(v.no) + "</h1><p class=\"sub\">" + e(v.toName) + "</p></div>";
    h += '<div class="bl-hero"><span>' + e(longDate(v.date)) + " · " + (v.d3 === "svc" ? "service " + e(longDate(v.svc)) : "due " + e(longDate(v.due))) + "</span><b>" + k3(v.total) + ' KD</b><em>Received ' + k3(paid) + " · still to receive " + k3(balance(v)) + "</em></div>" + chip(v);
    if (v.calc && Math.abs(r3(v.calc.total) - r3(v.total)) > 0.0005) h += '<div class="bl-safe">✏️ Changed by hand: the app worked out ' + k3(v.calc.total) + " KD, the invoice says " + k3(v.total) + " KD (" + (v.total > v.calc.total ? "+" : "−") + k3(Math.abs(v.total - v.calc.total)) + ").</div>";
    h += '<div class="row bl-acts"><button class="btn small primary" data-ei="pdf" data-v="' + e(id) + '">⬇ PDF</button>' + (A.canShare() ? '<button class="btn small" data-ei="share" data-v="' + e(id) + '">↗ Share</button>' : "") +
      (s !== "cancelled" ? '<a class="btn small" href="#/binv/e/' + e(id) + '">✏️ Edit</a>' + (s !== "paid" ? '<button class="btn small" data-ei="pay" data-v="' + e(id) + '">💵 Record payment</button>' : "") : "") + "</div>";
    h += '<div class="card ei-prev"><div class="ei-pg"><div><b>TO,</b><br>' + e(v.toName) + "<br><span>" + e(v.toAddr || "") + "</span></div><table>" +
      [["Invoice No", v.no], ["Invoice Date", longDate(v.date)], v.d3 === "svc" ? ["Service Date", longDate(v.svc)] : ["Due Date", longDate(v.due)], ["Order No", v.orderNo], ["Contact", v.contact], ["Currency", v.currency]].map(function (r) { return "<tr><td>" + e(r[0]) + "</td><td>" + e(r[1] || "") + "</td></tr>"; }).join("") +
      "</table></div><p><b>Shipper:</b> " + e(v.shipper || "") + (v.shipTo ? " · <b>Ship to:</b> " + e(v.shipTo) : "") + "<br><b>Service:</b> " + e(v.service || "") + " · <b>Location:</b> " + e(v.location || "") + " · <b>Goods:</b> " + e(v.goods || "") + " · <b>Volume:</b> " + e(v.volume || "") + " · <b>Mode:</b> " + e(v.mode || "") +
      "<br><b>Note:</b> " + e(v.note || "") + '</p><table class="ei-pt"><thead><tr><th>No.</th><th>Particulars.</th><th class="num">Amount.</th></tr></thead><tbody>' +
      (v.lines || []).map(function (l, i) { return "<tr><td>" + (i + 1) + "</td><td>" + e(l.d || "").replace(/\n/g, "<br>") + '</td><td class="num">' + k3(lineAmt(l)) + "</td></tr>"; }).join("") +
      '<tr class="ei-gt"><td colspan="2">Grand Total ( ' + e(amountWords(v.total)) + ' )</td><td class="num">' + k3(v.total) + "</td></tr></tbody></table></div>";
    h += '<div class="section-title"><h2>💵 Payments</h2></div>' + ((v.pays || []).length ? '<div class="list card flush">' + v.pays.map(function (p) {
      return '<div class="item"><div class="main"><b>' + k3(p.amount) + " KD · " + e(p.method || "") + "</b><span>" + e(longDate(p.date)) + (p.ref ? " · " + e(p.ref) : "") + (p.note ? " · " + e(p.note) : "") + " · by " + e(p.by || "") +
        '</span></div><div class="side"><button class="link bad-link" data-ei="pdel" data-v="' + e(id) + '" data-p="' + e(p.id) + '">Remove</button></div></div>';
    }).join("") + "</div>" : '<div class="card"><p class="sub">No payment recorded yet.</p></div>');
    h += '<div class="row bl-acts">' + (s === "cancelled" ? '<button class="btn small" data-ei="uncancel" data-v="' + e(id) + '">↩ Restore invoice</button>' : '<button class="btn small bad-link" data-ei="cancel" data-v="' + e(id) + '">⛔ Cancel invoice</button>') + "</div>";
    if (v.cancelNote) h += '<p class="sub">Cancelled: ' + e(v.cancelNote) + "</p>";
    if ((v.history || []).length) h += '<details class="bl-days"><summary>📜 Record of changes (' + v.history.length + ")</summary><div class=\"card\">" + v.history.slice().reverse().map(function (x) { return "<p class=\"sub\">" + e(new Date(x.at).toLocaleString("en-GB")) + " · " + e(x.by) + " · " + e(x.text) + "</p>"; }).join("") + "</div></details>";
    return h;
  }

  /* ---------- save ---------- */
  function readForm() {
    var d = V.draft, f = document.querySelector(".ei-form");
    if (!d || !f) return d;
    f.querySelectorAll("[data-ek]").forEach(function (x) { d[x.getAttribute("data-ek")] = x.value.trim(); });
    return d;
  }
  function check(d) {
    if (!hasV(d.toName)) return "Type the customer name";
    if (!d.wh) return "Choose the warehouse (site) of this invoice";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || "")) return "Choose the invoice date";
    if (d.d3 === "svc" ? !d.svc : !d.due) return d.d3 === "svc" ? "Choose the service date" : "Choose the due date";
    if (!(d.lines || []).length) return "Add at least one line";
    for (var i = 0; i < d.lines.length; i++) {
      var l = d.lines[i];
      if (!hasV(l.d)) return "Line " + (i + 1) + ": type the particulars";
      if (hasV(l.q) !== hasV(l.r)) return "Line " + (i + 1) + ": type both CBM and rate, or neither";
      if (!isFinite(lineAmt(l))) return "Line " + (i + 1) + ": amount is not a number";
    }
    if (!(totalOf(d) > 0)) return "The total must be more than 0";
    return "";
  }
  function clean(d) {
    var o = {};
    ["customerId", "ym", "toName", "toAddr", "date", "d3", "due", "svc", "orderNo", "contact", "currency", "shipper", "shipTo", "service", "location", "goods", "volume", "mode", "note", "preparedBy", "approvedBy", "wh"].concat(d.jobId ? ["jobId", "jobNo"] : []).forEach(function (k) { o[k] = d[k] === undefined ? "" : String(d[k]); });
    o.lines = d.lines.map(function (l) { return { d: String(l.d || ""), q: hasV(l.q) ? num(l.q) : "", r: hasV(l.r) ? num(l.r) : "", a: lineAmt(l) }; });
    o.total = totalOf(d);
    return o;
  }
  function askNext() {
    return new Promise(function (res) {
      A.sheet('<h2>First EZ-INV number</h2><p class="sub">This is the first invoice made in the app. Type the NEXT number after your last invoice (e.g. last EZ-INV-0543 → type 544). From then on the app counts by itself and never uses a number twice.</p>' +
        '<div class="field"><label>Next invoice number</label><input id="ei-nx" type="number" step="1" inputmode="numeric" placeholder="544"></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="ei-nxs">Use this number</button></div>', function (el, close) {
        el.querySelector("#ei-nxs").onclick = function () {
          var n = Math.floor(num(el.querySelector("#ei-nx").value));
          if (!(n > 0)) { A.toast("Type the number"); return; }
          if (!window.confirm("First invoice will be " + noOf(n) + ". Correct?")) return;
          close(); res(n);
        };
        el.parentNode.addEventListener("click", function (ev) { if (ev.target === el.parentNode || ev.target.closest("[data-close]")) res(0); });
      });
    });
  }
  function saveNew(btn) {
    var d = readForm(), err = check(d);
    if (err) { A.toast(err); return; }
    var c = cfg(), start = V.cnt ? 0 : num(c.next);
    var go = function (startN) {
      btn.disabled = true;
      store(d, startN).then(function (out) { V.draft = null; V.dkey = ""; A.toast("Saved " + out.no); location.hash = "#/binv/i/" + out.id; })
        .catch(function (er) { btn.disabled = false; A.toast(/No connection|unavailable/i.test(String(er && er.message)) ? "No connection – try again when online" : errText(er)); });
    };
    if (!V.cnt && !num(c.next)) askNext().then(function (n) { if (n) go(n); }); else go(start);
  }
  /** saves one new invoice with the next number → {id, no} */
  function store(d, startN) {
      var data = clean(d), u = me(), cref = db().collection("whcap").doc("ezinvno"), out = {};
      data.kind = "ezinv"; data.calc = d.calc || null; data.pays = []; data.status = "unpaid";
      data.createdAt = Date.now(); data.createdBy = u.name || ""; data.createdByUid = u.uid || "";
      return db().runTransaction(function (tx) {
        return tx.get(cref).then(function (cs) {
          var last = cs.exists ? num(cs.data().n) : 0, n = Math.max(last + 1, num(cfg().next), startN || 0);
          if (!(n > 0) || (!cs.exists && !startN && !num(cfg().next))) throw new Error("Type the first invoice number");
          var iref = db().collection("whcap").doc("ezinv_" + n);
          return tx.get(iref).then(function (ex) {
            if (ex.exists) throw new Error(noOf(n) + " already exists – try again");
            data.n = n; data.no = noOf(n); data.history = [hist("Made " + data.no + " · " + k3(data.total) + " KD" + (data.calc && Math.abs(r3(data.calc.total) - data.total) > 0.0005 ? " (app worked out " + k3(data.calc.total) + ")" : ""))];
            tx.set(cref, { n: n, at: Date.now() });
            tx.set(iref, data);
            out.id = iref.id; out.no = data.no;
          });
        });
      }).then(function () { return out; });
  }

  /* ---------- 8.9.187 invoices to send: every customer of the month on one page, made together (owner: "every month 1st we are able to send
     customer invoice without delay"). The app never makes one by itself: he looks, then one tap. ---------- */
  var WHEN = { adv: ["In advance", "on the 1st, for the month that starts"], after: ["After the month", "on the 1st, for the month that ended"] };
  function addYm(ym, n) { var d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2); }
  function dm(ds) { return ds ? ds.slice(8, 10) + "-" + ds.slice(5, 7) + "-" + ds.slice(0, 4) : ""; }
  function madeFor(all, cid, ym, jid) { return all.filter(function (v) { return v.customerId === cid && v.ym === ym && v.status !== "cancelled" && (!jid || !v.jobId || v.jobId === jid); }); }
  /** the last finished period ("after"), or the one that starts in month M ("adv") */
  function pick(when, M, fn) {
    if (when === "adv") return { ym: M, r: fn(M) };
    var y = addYm(M, -1), r = fn(y);
    if (r && r.period.to >= M + "-01") { y = addYm(M, -2); r = fn(y); }
    return { ym: y, r: r };
  }
  function rowsOf(cid, M) {
    var E = window.EZBill, cd = E.card(cid), when = cd.billWhen, o = [], info = E.info(cid), y0 = when === "adv" ? M : addYm(M, -1);
    var add = function (jid, x) {
      var r = x.r, w = { key: cid + "|" + x.ym + "|" + jid, cid: cid, jid: jid, ym: x.ym, why: [], st: "ready", total: r ? r.total : 0, r: r, title: jid ? (window.EZJobs.job(jid) || {}).jobNo || "Job order" : "" };
      w.made = madeFor(list(), cid, x.ym, jid);
      if (w.made.length) { w.st = "made"; w.total = r3(w.made.reduce(function (s, v) { return s + num(v.total); }, 0)); o.push(w); return; }
      if (!r) { if (info) { w.st = "none"; w.why.push("Nothing finished yet for this job order"); o.push(w); } else { w.st = "wait"; o.push(w); } return; }
      var hasCbm = r.byJob ? r.lines.some(function (l) { return l.unit === "CBM"; }) || (jid && ((window.EZJobs.job(jid) || {}).bill || []).some(function (b) { return b.k === "cbm"; })) : ["day", "week", "ship", "month"].indexOf(cd.method) >= 0;
      (r.warn || []).forEach(function (z) { if (!jid || z.job === jid || hasCbm) w.why.push(z.t); });
      if (info && info.err) w.why.push("Could not read the goods notes: " + info.err);
      if (info && num(info.off) && !r.byJob && hasCbm) w.why.push("Check the CBM: IN − OUT on the notes is not the CBM really in stock (" + k3(info.real) + ")");
      if (w.why.length) w.st = "fix";
      if (!(r.total > 0.0005)) { if (!w.why.length) { w.st = "none"; w.why.push("Nothing to charge"); } o.push(w); return; }
      w.d = draftFrom(cid, x.ym, r); w.noWh = !w.d.wh; if (V.mw[w.key]) w.d.wh = V.mw[w.key]; if (!w.d.location && w.d.wh) w.d.location = whName(w.d.wh).toUpperCase();
      if (w.st === "ready") {
        var er = check(w.d);
        if (!w.d.wh) w.st = "wh"; else if (er) { w.st = "fix"; w.why.push(er); }
        else if (hasCbm && r.period.to >= A.today()) { w.st = "est"; w.why.push("The period is not finished: the CBM of the days to come is only an estimate"); }
      }
      o.push(w);
    };
    if (!(cd.byJob && cd.jobInv === "each" && E.jobYm(cid, y0))) { add("", pick(when, M, function (y) { return E.result(cid, y); })); return o; }
    window.EZJobs.jobsOf(cid).filter(function (j) { return window.EZJobs.isSet(j) && (j.jobStatus !== "cancelled"); }).slice().sort(function (a, b) { return String(a.jobNo || "").localeCompare(String(b.jobNo || "")); })
      .forEach(function (j) { add(j.id, pick(when, M, function (y) { return E.resultJob(cid, y, j.id); })); });
    // what is on no job order's invoice
    var all = E.result(cid, y0);
    if (all) {
      var gen = (all.warn || []).filter(function (z) { return !z.job || !o.some(function (w) { return w.jid === z.job; }); }).map(function (z) { return z.t; });
      if (all.lines.some(function (l) { return !l.jid; })) gen.push("An extra charge has no job order, so it is on no invoice");
      if (gen.length) o.push({ key: cid + "|" + y0 + "|?", cid: cid, jid: "", ym: y0, why: gen, st: "fix", total: 0, title: "Not on any invoice" });
    }
    return o;
  }
  function mKey() { return V.m || (V.m = A.today().slice(0, 7)); }
  function mName(ym) { return new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" }); }
  function mAll() {
    var E = window.EZBill, M = mKey();
    return E.cards().filter(function (c) { return E.hasCard(c) && cust(c); }).map(function (c) { return { cid: c, name: cust(c).name || "", when: E.card(c).billWhen || "" }; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (x) { x.rows = WHEN[x.when] ? rowsOf(x.cid, M) : []; return x; });
  }
  function ticked(w) { return w.st === "ready" ? V.mt[w.key] !== false : w.st === "est" ? V.mt[w.key] === true : false; }
  function viewMonth() {
    watch();
    var E = window.EZBill, M = mKey(), now = A.today().slice(0, 7), fut = M > now;
    var h = '<a class="link back-link" href="#/binv">← Invoices</a><div class="page-head"><h1>📅 Invoices to send</h1><p class="sub">On the 1st: look at the amounts, then make them all with one tap. Only you see this.</p></div>' +
      '<div class="bl-mon"><button class="btn small" data-ei="mon" data-v="-1" aria-label="Month before">‹</button><b>1 ' + e(mName(M)) + '</b><button class="btn small" data-ei="mon" data-v="1" aria-label="Next month">›</button></div>';
    if (!E) return h;
    E.watch();
    if (V.err) return h + '<div class="card"><b>Could not read.</b><p class="sub">' + e(V.err) + "</p></div>";
    if (!V.loaded || !E.loaded()) return h + '<div class="card"><p class="sub">Loading…</p></div>';
    if (!V.mrun) E.cards().forEach(function (c) { if (E.hasCard(c)) E.touch(c); });
    var cs = mAll(), rows = [], ask = cs.filter(function (x) { return !WHEN[x.when]; }), n = { ready: 0, made: 0, fix: 0, wait: 0 }, sum = 0, sel = 0;
    cs.forEach(function (x) { x.rows.forEach(function (w) { rows.push(w); if (w.st === "made") n.made++; else if (w.st === "wait") n.wait++; else if (w.st === "ready" || w.st === "est") n.ready++; else if (w.st !== "none") n.fix++; if (ticked(w)) { sel++; sum += w.total; } }); });
    h += '<div class="bl-kpis"><div><b>' + n.ready + "</b><span>ready</span></div><div" + (n.fix + ask.length ? ' class="ei-bad"' : "") + "><b>" + (n.fix + ask.length) + "</b><span>need you</span></div><div><b>" + n.made + "</b><span>made</span></div></div>";
    if (n.wait) h += '<p class="sub">Reading the goods notes… (' + n.wait + ")</p>";
    if (!cs.length) return h + '<div class="card"><p class="sub">No price cards yet. <a href="#/bill">Add the first one →</a></p></div>';
    if (ask.length) h += '<div class="section-title"><h2>When do you invoice them?</h2></div><div class="card flush">' + ask.map(function (x) {
      return '<div class="bl-ln em-ask"><div class="bl-lm"><b>' + e(x.name) + "</b><span>" + e(E.cardText(E.card(x.cid))) + '</span></div><div class="em-w">' + ["adv", "after"].map(function (k) { return '<button class="btn small" data-ei="when" data-w="' + k + '" data-v="' + e(x.cid) + '">' + WHEN[k][0] + "</button>"; }).join("") + "</div></div>";
    }).join("") + '</div><p class="sub">In advance = ' + WHEN.adv[1] + ". After the month = " + WHEN.after[1] + ".</p>";
    h += cs.filter(function (x) { return x.rows.length; }).map(function (x) {
      return '<div class="section-title em-h"><h2>' + e(x.name) + '</h2><button class="link" data-ei="whenask" data-v="' + e(x.cid) + '">' + WHEN[x.when][0] + ' ✎</button></div><div class="card flush">' + x.rows.map(function (w) {
        var can1 = w.st === "ready" || w.st === "est", per = w.r ? dm(w.r.period.from) + " – " + dm(w.r.period.to) : mName(w.ym);
        var link = "#/bill/c/" + e(w.cid) + "/" + e(w.ym);
        return '<div class="bl-ln em-r em-' + w.st + '">' + (can1 ? '<input type="checkbox" data-ei="mtick" data-v="' + e(w.key) + '"' + (ticked(w) ? " checked" : "") + ' aria-label="Make this invoice">' : '<i class="em-i">' + ({ made: "✓", fix: "⚠", wh: "⚠", wait: "…", none: "–" })[w.st] + "</i>") +
          '<div class="bl-lm"><b>' + e(w.title || per) + "</b>" + (w.title ? "<span>" + e(per) + "</span>" : "") +
          w.why.map(function (t) { return '<span class="em-why">' + e(t) + "</span>"; }).join("") +
          (w.noWh ? '<select data-ei-wh="' + e(w.key) + '" data-nosearch aria-label="Warehouse"><option value="">Choose the warehouse…</option>' + (A.tcfg().warehouses || []).map(function (z) { return '<option value="' + e(z.id) + '"' + (V.mw[w.key] === z.id ? " selected" : "") + ">" + e(z.name) + "</option>"; }).join("") + "</select>" : "") +
          (w.made || []).map(function (v) { return '<span><a class="link" href="#/binv/i/' + e(v.id) + '">' + e(v.no) + '</a> · <button class="link" data-ei="' + (A.canShare() ? "share" : "pdf") + '" data-v="' + e(v.id) + '">' + (A.canShare() ? "↗ Share PDF" : "⬇ PDF") + "</button></span>"; }).join("") +
          (w.st === "made" || w.st === "wait" || w.st === "none" ? "" : '<span><a class="link" href="' + link + '">' + (w.st === "fix" ? "Look and fix →" : "See how it is worked out →") + "</a></span>") +
          '</div><b class="bl-lk">' + (w.st === "wait" || (w.st === "none" && !w.total) || (!w.r && !w.total) ? "" : k3(w.total)) + "</b></div>";
      }).join("") + "</div>";
    }).join("");
    if (V.mrun) h += '<div class="em-bar"><b>Making ' + V.mrun.n + " of " + V.mrun.of + "…</b></div>";
    else if (fut) h += '<div class="bl-safe">You can make these from 1 ' + e(mName(M)) + ".</div>";
    else if (sel) h += '<div class="em-bar"><button class="btn primary" data-ei="mmake"' + (n.wait ? " disabled" : "") + ">🧾 Make " + sel + (sel === 1 ? " invoice" : " invoices") + " · " + k3(sum) + " KD</button></div>";
    return h;
  }
  function makeAll() {
    if (V.mrun || mKey() > A.today().slice(0, 7)) return;
    var todo = []; mAll().forEach(function (x) { x.rows.forEach(function (w) { if (ticked(w)) todo.push(w); }); });
    if (!todo.length) return;
    var tot = r3(todo.reduce(function (s, w) { return s + w.total; }, 0));
    if (!window.confirm("Make " + todo.length + " invoice" + (todo.length > 1 ? "s" : "") + ", total " + k3(tot) + " KD, dated " + dm(A.today()) + "?")) return;
    var run = function (startN) {
      var made = 0, seen = {};
      V.mrun = { n: 1, of: todo.length }; A.refresh();
      var step = function (i) {
        if (i >= todo.length) return Promise.resolve();
        var w = todo[i];
        V.mrun.n = i + 1; A.refresh();
        // ask the server again: another phone may have made it a moment ago
        return (seen[w.ym] ? Promise.resolve(seen[w.ym]) : db().collection("whcap").where("ym", "==", w.ym).get({ source: "server" }).then(function (s) { return (seen[w.ym] = s.docs.map(function (d) { return d.data(); }).filter(function (x) { return x.kind === "ezinv"; })); })).then(function (all) {
          if (madeFor(all, w.cid, w.ym, w.jid).length) return null;
          return store(w.d, i === 0 ? startN : 0).then(function () { made++; });
        }).then(function () { return step(i + 1); });
      };
      step(0).then(function () { V.mrun = null; A.toast(made + (made === 1 ? " invoice" : " invoices") + " made"); A.refresh(); })
        .catch(function (er) { V.mrun = null; A.refresh(); window.alert(made + " of " + todo.length + " invoices made, then it stopped: " + (/connection|unavailable|offline|server/i.test(String(er && er.message)) ? "no connection" : errText(er)) + "\n\nThe others are still on the page. Tap Make again when ready – nothing is made twice."); });
    };
    if (!V.cnt && !num(cfg().next)) askNext().then(function (n) { if (n) run(n); }); else run(V.cnt ? 0 : num(cfg().next));
  }
  function whenSheet(cid) {
    var w0 = window.EZBill.card(cid).billWhen;
    A.sheet("<h2>When do you invoice?</h2><p class=\"sub\">" + e((cust(cid) || {}).name || "") + '</p><div class="stack">' + ["adv", "after"].map(function (k) { return '<button class="btn' + (w0 === k ? " primary" : "") + '" data-w="' + k + '">' + WHEN[k][0] + " – " + WHEN[k][1] + "</button>"; }).join("") + '<button class="btn" data-close>Cancel</button></div>', function (el, close) {
      el.querySelectorAll("[data-w]").forEach(function (b) { b.onclick = function () { setWhen(cid, b.getAttribute("data-w")); close(); }; });
    });
  }
  function setWhen(cid, k) { window.EZBill.save(cid, { billWhen: k }).then(function () { A.toast("Saved"); }).catch(function (er) { A.toast(errText(er)); }); }
  /** the first 10 days of a month: price-card customers with no invoice dated in this month */
  function monthBanner() {
    var t = A.today(), E = window.EZBill;
    if (!E || Number(t.slice(8, 10)) > 10) return "";
    E.watch(); if (!E.loaded()) return "";
    var has = {}; list().forEach(function (v) { if (v.status !== "cancelled" && String(v.date || "").slice(0, 7) === t.slice(0, 7)) has[v.customerId] = 1; });
    var n = E.cards().filter(function (c) { return E.hasCard(c) && cust(c) && !has[c]; }).length;
    return n ? '<a class="card ei-od" href="#/binv/month"><b>📅 Invoices to send · ' + e(mName(t.slice(0, 7))) + "</b><span>" + n + (n === 1 ? " customer has" : " customers have") + " no invoice yet this month →</span></a>" : "";
  }
  function saveEdit(btn) {
    var d = readForm(), err = check(d), v = V.all[d.id];
    if (err) { A.toast(err); return; }
    if (!v) { A.toast("Invoice not found"); return; }
    var data = clean(d);
    if (data.total < paidOf(v) - 0.0005 && !window.confirm("The new total " + k3(data.total) + " is less than what was already received (" + k3(paidOf(v)) + "). Save anyway?")) return;
    var ch = [];
    if (Math.abs(r3(v.total) - data.total) > 0.0005) ch.push("total " + k3(v.total) + " → " + k3(data.total));
    ["date", "due", "orderNo", "contact", "note", "location", "volume"].forEach(function (k) { if (String(v[k] || "") !== data[k]) ch.push(k + " changed"); });
    if (JSON.stringify(v.lines) !== JSON.stringify(data.lines)) ch.push("lines changed");
    data.updatedAt = Date.now(); data.updatedBy = me().name || "";
    data.history = (v.history || []).concat([hist("Edited: " + (ch.join(", ") || "details"))]);
    data.status = v.status === "cancelled" ? "cancelled" : statusOf({ total: data.total, pays: v.pays });
    data.paid = paidOf(v);
    btn.disabled = true;
    db().collection("whcap").doc(d.id).set(data, { merge: true }).then(function () { V.draft = null; V.dkey = ""; A.toast("Saved"); location.hash = "#/binv/i/" + d.id; })
      .catch(function (er) { btn.disabled = false; A.toast(errText(er)); });
  }
  function update(id, fn, msg) {
    var v = V.all[id]; if (!v) return;
    var x = fn(JSON.parse(JSON.stringify(v)));
    if (!x) return;
    x.paid = paidOf(x); x.status = x.status === "cancelled" ? "cancelled" : statusOf(x);
    x.history = (v.history || []).concat([hist(msg)]); x.updatedAt = Date.now(); x.updatedBy = me().name || "";
    delete x.id;
    return db().collection("whcap").doc(id).set(x).then(function () { A.toast("Saved"); }).catch(function (er) { A.toast(errText(er)); });
  }
  function paySheet(id) {
    var v = V.all[id]; if (!v) return;
    A.sheet("<h2>💵 Record payment</h2><p class=\"sub\" style=\"margin:-4px 0 10px\">" + e(v.no) + " · still to receive <b>" + k3(balance(v)) + ' KD</b></p><div class="stack">' +
      '<div class="grid2"><div class="field"><label>Date received</label><input id="ep-d" type="date" value="' + A.today() + '" max="' + A.today() + '"></div><div class="field"><label>Amount KD</label><input id="ep-a" type="number" step="0.001" inputmode="decimal" value="' + balance(v) + '"></div></div>' +
      '<div class="chips" id="ep-m">' + METHODS_PAY.map(function (m, i) { return '<button type="button" class="chip' + (i === 2 ? " on" : "") + '" data-m="' + e(m) + '">' + e(m) + "</button>"; }).join("") + "</div>" +
      '<div class="field"><label>Cheque no. / transfer ref (optional)</label><input id="ep-r"></div><div class="field"><label>Note (optional)</label><input id="ep-n"></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="ep-s">Save payment</button></div></div>', function (el, close) {
      var meth = METHODS_PAY[2];
      el.querySelectorAll("#ep-m .chip").forEach(function (b) { b.onclick = function () { el.querySelectorAll("#ep-m .chip").forEach(function (x) { x.classList.remove("on"); }); b.classList.add("on"); meth = b.getAttribute("data-m"); }; });
      el.querySelector("#ep-s").onclick = function () {
        var d = el.querySelector("#ep-d").value, a = r3(el.querySelector("#ep-a").value);
        if (!d || d > A.today()) { A.toast("Choose the date (not in the future)"); return; }
        if (!(a > 0)) { A.toast("Type the amount"); return; }
        if (a > balance(v) + 0.0005 && !window.confirm("This is more than still to receive (" + k3(balance(v)) + "). Save anyway?")) return;
        this.disabled = true;
        update(id, function (x) {
          x.pays = (x.pays || []).concat([{ id: "p" + Date.now(), date: d, amount: a, method: meth, ref: el.querySelector("#ep-r").value.trim(), note: el.querySelector("#ep-n").value.trim(), at: Date.now(), by: me().name || "", byUid: me().uid || "" }]);
          return x;
        }, "Payment " + k3(a) + " KD · " + meth + " · " + d).then(close);
      };
    });
  }
  function cfgSheet() {
    var c = cfg();
    A.sheet('<h2>⚙ Invoice settings</h2><div class="stack">' +
      '<div class="field"><label>Next invoice number' + (V.cnt ? " (last used " + noOf(num(V.cnt.n)) + ")" : "") + '</label><input id="ec-nx" type="number" step="1" value="' + e(num(c.next) || (V.cnt ? num(V.cnt.n) + 1 : "")) + '" placeholder="544"><span class="sub" style="font-size:12px">Can only go up – a used number is never given again.</span></div>' +
      '<div class="field"><label>Bank details (one per line, "Label: value")</label><textarea id="ec-b" rows="7">' + e(c.bank.join("\n")) + "</textarea></div>" +
      '<div class="grid2"><div class="field"><label>Prepared By (default)</label><input id="ec-p" value="' + e(c.preparedBy) + '"></div><div class="field"><label>Signed By – name</label><input id="ec-sn" value="' + e(c.signName) + '"></div>' +
      '<div class="field"><label>Signed By – title</label><input id="ec-st" value="' + e(c.signTitle) + '"></div><div class="field"><label>Signed By – company</label><input id="ec-sc" value="' + e(c.signCo) + '"></div></div>' +
      '<label class="fuel-tog"><input type="checkbox" id="ec-p2"' + (c.p2 ? " checked" : "") + "> Print Terms & Conditions and Required Documents on page 2</label>" +
      '<div class="field"><label>Terms & Conditions (one per line)</label><textarea id="ec-t" rows="8">' + e(c.terms.join("\n")) + "</textarea></div>" +
      '<div class="field"><label>Required Documents (one per line)</label><textarea id="ec-d" rows="6">' + e(c.docs.join("\n")) + "</textarea></div>" +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="ec-s">Save</button></div></div>', function (el, close) {
      el.querySelector("#ec-s").onclick = function () {
        var nx = Math.floor(num(el.querySelector("#ec-nx").value)), last = V.cnt ? num(V.cnt.n) : 0;
        if (nx && nx <= last) { A.toast("Next number must be more than " + last); return; }
        var lines = function (id) { return el.querySelector(id).value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean); };
        var data = { bank: lines("#ec-b"), terms: lines("#ec-t"), docs: lines("#ec-d"), preparedBy: el.querySelector("#ec-p").value.trim(), signName: el.querySelector("#ec-sn").value.trim(),
          signTitle: el.querySelector("#ec-st").value.trim(), signCo: el.querySelector("#ec-sc").value.trim(), p2: el.querySelector("#ec-p2").checked, next: nx || "", at: Date.now(), by: me().name || "" };
        db().collection("whcap").doc("ezinvcfg").set(data).then(function () { close(); A.toast("Saved"); }).catch(function (er) { A.toast(errText(er)); });
      };
    });
  }
  function xls() {
    if (!window.EZBackup) return;
    var rows = [["Invoice No", "Date", "Due", "Customer", "Order No", "Note", "Total KD", "Received KD", "Balance KD", "Status", "Last payment", "Method"]];
    list().forEach(function (v) {
      var p = (v.pays || []).slice(-1)[0] || {};
      rows.push([v.no, v.date, v.due, v.toName, v.orderNo || "", v.note || "", r3(v.total), paidOf(v), balance(v), overdue(v) ? "Overdue" : statusOf(v), p.date || "", p.method || ""]);
    });
    try { A.saveFile(window.EZBackup.xlsx([{ name: "Invoices", rows: rows, title: "EZ-INV invoices" }]), "EZ invoices " + A.today() + ".xlsx"); } catch (x) { A.toast("Could not make the Excel file"); }
  }

  /* ---------- events (only on this page's elements) ---------- */
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-ei]");
    if (!el || !can()) return;
    var a = el.getAttribute("data-ei"), v = el.getAttribute("data-v"), d = V.draft;
    if (a === "mon") { var m2 = addYm(mKey(), Number(v)); if (m2 <= addYm(A.today().slice(0, 7), 1)) V.m = m2; A.refresh(); }
    else if (a === "when") setWhen(v, el.getAttribute("data-w"));
    else if (a === "whenask") whenSheet(v);
    else if (a === "mtick") { V.mt[v] = el.checked; A.refresh(); }
    else if (a === "mmake") makeAll();
    else if (a === "tab") { V.tab = v; A.refresh(); }
    else if (a === "cfg") cfgSheet();
    else if (a === "xls") xls();
    else if (a === "pdf" || a === "share") pdfOut(V.all[v], a === "share");
    else if (a === "pay") paySheet(v);
    else if (a === "pdel") {
      var pid = el.getAttribute("data-p"), p = ((V.all[v] || {}).pays || []).filter(function (x) { return x.id === pid; })[0];
      if (!p || !window.confirm("Remove the payment of " + k3(p.amount) + " KD?")) return;
      update(v, function (x) { x.pays = (x.pays || []).filter(function (y) { return y.id !== pid; }); return x; }, "Payment removed: " + k3(p.amount) + " KD · " + p.date);
    }
    else if (a === "cancel") {
      var why = window.prompt("Why cancel " + (V.all[v] || {}).no + "? (the number stays used)");
      if (!why || !why.trim()) return;
      update(v, function (x) { x.status = "cancelled"; x.cancelNote = why.trim(); return x; }, "Cancelled: " + why.trim());
    }
    else if (a === "uncancel") { if (window.confirm("Restore this invoice?")) update(v, function (x) { x.status = "unpaid"; x.cancelNote = ""; return x; }, "Restored"); }
    else if (!d) return;
    else if (a === "ladd") { readForm(); d.lines.push({ d: "", q: "", r: "", a: 0 }); drawLines(); }
    else if (a === "ldel") { readForm(); if (window.confirm("Remove line " + (Number(v) + 1) + "?")) { d.lines.splice(Number(v), 1); drawLines(); } }
    else if (a === "up") { readForm(); var i = Number(v); if (i > 0) { var t = d.lines[i]; d.lines[i] = d.lines[i - 1]; d.lines[i - 1] = t; drawLines(); } }
    else if (a === "recalc") { if (window.confirm("Work out again from the goods notes? Your changes to the lines are lost.")) { V.draft = null; V.dkey = ""; window.EZBill.reload(d.customerId); A.refresh(); } }
    else if (a === "preview") { readForm(); var er = check(d); if (er) { A.toast(er); return; } var pv = clean(d); pv.no = d.no || "EZ-INV-(new)"; pdfOut(pv, false); }
    else if (a === "save") { if (d.id) saveEdit(el); else saveNew(el); }
  });
  function drawLines() {
    var box = document.getElementById("ei-lines"); if (box) box.innerHTML = linesHtml(V.draft);
    var t = document.getElementById("ei-tot"); if (t) t.innerHTML = totHtml(V.draft);
  }
  document.addEventListener("change", function (ev) { var k = ev.target.getAttribute && ev.target.getAttribute("data-ei-wh"); if (k && can()) { V.mw[k] = ev.target.value; A.refresh(); } });
  document.addEventListener("input", function (ev) {
    var x = ev.target, ln = x.closest && x.closest(".ei-ln"), d = V.draft;
    if (!d || !x.closest(".ei-form")) return;
    if (x.hasAttribute("data-ek")) { d[x.getAttribute("data-ek")] = x.value; return; }
    if (!ln) return;
    var l = d.lines[Number(ln.getAttribute("data-li"))], k = x.getAttribute("data-lk");
    if (!l || !k) return;
    if (k === "q" && hasV(l.q)) l._q = l.q;
    if (k === "q" && hasV(l._q) && hasV(x.value)) {
      // keep the CBM / SQM written in the particulars in step with the box – only a number right before CBM / SQM / SHELVES (never a date)
      var rx = new RegExp("(^|[^0-9.])" + String(l._q).replace(/\./g, "\\.") + "(?=\\s*(CBM|SQM|SHELVES|SHELF)\\b)", "gi");
      var nd = String(l.d || "").replace(rx, function (m0, pre) { return pre + x.value; });
      if (nd !== l.d) { l.d = nd; var ta = ln.querySelector('[data-lk="d"]'); if (ta) ta.value = l.d; }
    }
    if (k === "q" && hasV(l._q) && hasV(x.value) && Math.abs((parseFloat(String(d.volume || "").replace(/,/g, "")) || 0) - num(l._q)) < 0.0005 && /CBM|SQM|SHELVES/i.test(String(d.volume || ""))) {
      d.volume = String(d.volume).replace(/^[\d.,]+/, x.value); var vb = document.querySelector('[data-ek="volume"]'); if (vb) vb.value = d.volume;
    }
    l[k] = x.value;
    var am = ln.querySelector('[data-lk="a"]'), auto = hasV(l.q) && hasV(l.r);
    if (k !== "a" && am) { if (auto) am.value = k3(lineAmt(l)).replace(/,/g, ""); am.readOnly = auto; }
    var t = document.getElementById("ei-tot"); if (t) t.innerHTML = totHtml(d);
  });

  function banner() {
    if (!can() || !V.loaded) { if (can()) watch(); return ""; }
    var od = list().filter(overdue);
    if (!od.length) return monthBanner();
    var sum = od.reduce(function (s, v) { return s + balance(v); }, 0);
    return '<a class="card ei-od" href="#/binv"><b>🧾 ' + od.length + " invoice" + (od.length > 1 ? "s" : "") + " overdue · " + k3(sum) + " KD</b><span>" + od.slice(0, 3).map(function (v) { return e(v.no) + " " + e(v.toName); }).join(" · ") + " →</span></a>" + monthBanner();
  }

  window.EZInvoice = { clear: function () { V.draft = null; V.dkey = ""; }, words: amountWords, buildPdf: buildPdf, forPeriod: function (cid, ym) { watch(); return forPeriod(cid, ym); }, lineAmt: lineAmt,
    // 8.9.135 business dashboard (main owner's app)
    all: function () { A = A || window.EZApp; watch(); return { loaded: V.loaded, err: V.err, list: list() }; }, paidOf: paidOf };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      binv: function (parts) {
        A = window.EZApp;
        if (!can()) return '<div class="card"><p class="sub">Only EZ Management (main account) can open this page.</p></div>';
        var p = parts || [];
        if (p[1] === "new" && p[2]) return viewNew(decodeURIComponent(p[2]), /^\d{4}-\d{2}$/.test(p[3] || "") ? p[3] : A.today().slice(0, 7), p[4] ? decodeURIComponent(p[4]) : "");
        if (p[1] === "e" && p[2]) return viewEdit(decodeURIComponent(p[2]));
        if (p[1] === "i" && p[2]) return viewOne(decodeURIComponent(p[2]));
        V.draft = null; V.dkey = "";
        if (p[1] === "month") return viewMonth();
        return viewList();
      }
    },
    banners: function () { A = window.EZApp; return banner(); },
    subscribe: function (st, add) {
      A = window.EZApp;
      V.all = {}; V.cfg = null; V.cnt = null; V.loaded = false; V.draft = null; V.dkey = "";
      add(function () { if (V.unsub) { try { V.unsub(); } catch (x) {} V.unsub = null; } });
    },
    holdRefresh: function (h) {
      // hold only while THIS page's form is on screen (another invoice's draft must not block this page from loading)
      var p = String(h || "").slice(2).split("/");
      if (!V.draft || p[0] !== "binv") return false;
      if (p[1] === "new") return V.dkey === "new|" + decodeURIComponent(p[2] || "") + "|" + (/^\d{4}-\d{2}$/.test(p[3] || "") ? p[3] : A.today().slice(0, 7)) + (p[4] ? "|" + decodeURIComponent(p[4]) : "");
      if (p[1] === "e") return V.dkey === "edit|" + decodeURIComponent(p[2] || "");
      return false;
    }
  });
})();
