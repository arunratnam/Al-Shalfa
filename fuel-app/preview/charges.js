/*
 * Storage invoices (7.13, owner only) – the owner's Excel "Storage Data" sheet: day by day from the warehouse IN / OUT notes.
 * Each day: opening CBM, new shipment CBM, removed CBM, closing CBM, storage = closing × daily rate, offloading, other charges.
 * Billing period = from the customer's billing day to the day before it next month (or the calendar month), so 28–31 days by themselves.
 * storagerates/{customerId}: daily (KD per CBM a day), billDay (1–28), older weekly / monthly fields, updatedAt/By – owner only.
 * Routes: #/charges (month, one card per customer, created invoices), #/charges/c/<customerId> (the month's table: check, change, save, Excel).
 */
(function () {
  "use strict";
  var A = null;
  var C = { moves: null, loading: false, rates: {}, ratesLoaded: false, month: "", calc: {} };
  var BASIS = [["open", "Opening CBM of each period (like your sheet)"], ["peak", "Opening + goods received in the period"], ["avg", "Daily average CBM"]];

  function e(s) { return A.esc(s); }
  function db() { return A.S.db(); }
  function mine() { return A.canPeople && A.canPeople(); }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function kd(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function customers() { return window.EZWh && window.EZWh.customers ? window.EZWh.customers() : []; }
  function findCust(id) { return customers().filter(function (c) { return c.id === id; })[0] || null; }
  function dayMs(ds) { return new Date(ds + "T12:00:00").getTime(); }
  function addDays(ds, n) { var d = new Date(ds + "T12:00:00"); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function days(a, b) { return Math.round((dayMs(b) - dayMs(a)) / 864e5) + 1; } // inclusive
  function dmy(ds) { return ds ? ds.slice(8, 10) + "." + ds.slice(5, 7) + "." + ds.slice(0, 4) : ""; }
  function lastDay(mk) { return mk + "-" + ("0" + new Date(Number(mk.slice(0, 4)), Number(mk.slice(5, 7)), 0).getDate()).slice(-2); }
  function addMonths(mk, n) { var y = Number(mk.slice(0, 4)), m = Number(mk.slice(5, 7)) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + "-" + ("0" + (m + 1)).slice(-2); }

  /** every warehouse note, loaded once per session for the owner (and again after a refresh button) */
  function loadMoves(force) {
    if ((C.moves && !force) || C.loading) return;
    C.loading = true;
    db().collection("whmoves").get().then(function (s) {
      C.moves = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); C.loading = false; A.refresh();
    }).catch(function (x) { C.moves = { err: A.S.friendly(x).message }; C.loading = false; A.refresh(); });
  }
  function movesOf(cid) { return Array.isArray(C.moves) ? C.moves.filter(function (m) { return m.customerId === cid; }) : []; }
  function rateOf(cid) { return C.rates[cid] || {}; }

  /**
   * The calculation. p = { from, to, mode: week|month, weekly, monthly, basis, startCbm ("" = from the notes) }.
   * Returns { open, lines: [{desc, from, to, days, open, inC, outC, close, basisCbm, rate, amount}], total, inC, outC, close }.
   */
  function compute(moves, p) {
    var dayDelta = {}, before = 0;
    moves.forEach(function (m) {
      var c = Number((m.totals || {}).cbm) || 0, s = m.type === "out" ? -c : c;
      if (!m.date) return;
      if (m.date < p.from) before += s; else if (m.date <= p.to) dayDelta[m.date] = (dayDelta[m.date] || 0) + s;
    });
    var inOf = function (a, b) { var t = 0; moves.forEach(function (m) { if (m.type !== "out" && m.date >= a && m.date <= b) t += Number((m.totals || {}).cbm) || 0; }); return t; };
    var outOf = function (a, b) { var t = 0; moves.forEach(function (m) { if (m.type === "out" && m.date >= a && m.date <= b) t += Number((m.totals || {}).cbm) || 0; }); return t; };
    var open = p.startCbm === "" || p.startCbm === undefined || p.startCbm === null || isNaN(Number(p.startCbm)) ? before : Number(p.startCbm);
    var bal = open, lines = [], tot = 0, a = p.from;
    while (a <= p.to && lines.length < 400) {
      var b, full, rate;
      if (p.mode === "month") {
        var mEnd = lastDay(a.slice(0, 7));
        b = mEnd < p.to ? mEnd : p.to;
        full = Number(lastDay(a.slice(0, 7)).slice(8, 10));
        rate = Number(p.monthly) || 0;
      } else {
        b = addDays(a, 6); if (b > p.to) b = p.to;
        full = 7;
        rate = Number(p.weekly) || 0;
      }
      var n = days(a, b), o = bal, inC = inOf(a, b), outC = outOf(a, b), cl = o + inC - outC;
      var basis = o;
      if (p.basis === "peak") basis = o + inC;
      else if (p.basis === "avg") { var run = o, sum = 0; for (var d = a; d <= b; d = addDays(d, 1)) { run += dayDelta[d] || 0; sum += run; } basis = sum / n; }
      if (basis < 0) basis = 0;
      var amount = basis * rate * n / full;
      lines.push({ desc: "STORAGE CHARGES - " + dmy(a) + " TO " + dmy(b), from: a, to: b, days: n, full: full, open: o, inC: inC, outC: outC, close: cl, basisCbm: basis, rate: rate, rateUsed: rate * n / full, amount: amount });
      tot += amount; bal = cl; a = addDays(b, 1);
    }
    return { open: open, fromNotes: before, lines: lines, total: tot, inC: inOf(p.from, p.to), outC: outOf(p.from, p.to), close: bal };
  }
  // ------------------------------------------------------------------ daily storage billing (the owner's Excel "Storage Data" sheet)
  // Every day of the billing period: opening CBM, new shipment CBM (+ details), removed CBM (+ details), closing = opening + new − removed,
  // storage = closing × daily rate, plus offloading and other charges. The period runs from the customer's billing day to the day before it
  // the next month (14 Mar – 13 Apr), or the whole calendar month when the billing day is 1, so 28 / 29 / 30 / 31 days come out by themselves.
  // Shipments come from the IN / OUT notes; any number can be changed before the invoice is saved (C.adj).

  function pad(n) { return ("0" + n).slice(-2); }
  function billDay(cid) { var d = Number(rateOf(cid).billDay) || 1; return d >= 1 && d <= 28 ? Math.floor(d) : 1; }
  function dailyRate(cid) { var r = rateOf(cid), d = Number(r.daily); if (d > 0) return d; var w = Number(r.weekly); return w > 0 ? Math.round(w / 7 * 10000) / 10000 : 0; }
  function periodOf(cid, mk) {
    var bd = billDay(cid), from = mk + "-" + pad(bd);
    return { from: from, to: bd === 1 ? lastDay(mk) : addDays(addMonths(mk, 1) + "-" + pad(bd), -1) };
  }
  function noteTxt(m) { return (m.no || "") + (m.customerRef ? " (" + m.customerRef + ")" : m.containerNo ? " (" + m.containerNo + ")" : ""); }
  function adjOf(cid, mk) { C.adj = C.adj || {}; var k = cid + "|" + mk; return C.adj[k] || (C.adj[k] = { days: {} }); }

  /** the day-by-day table, from the notes and the owner's changes */
  function bill(cid, mk) {
    var p = periodOf(cid, mk), adj = adjOf(cid, mk), before = 0, byDay = {};
    movesOf(cid).forEach(function (m) {
      if (!m.date) return;
      var c = Number((m.totals || {}).cbm) || 0;
      if (m.date < p.from) { before += m.type === "out" ? -c : c; return; }
      if (m.date > p.to) return;
      var d = byDay[m.date] || (byDay[m.date] = { inC: 0, outC: 0, inD: [], outD: [] });
      if (m.type === "out") { d.outC += c; d.outD.push(noteTxt(m)); } else { d.inC += c; d.inD.push(noteTxt(m)); }
    });
    var rate = adj.rate !== undefined ? adj.rate : dailyRate(cid);
    var open = adj.open !== undefined ? adj.open : round3(before), bal = open, days = [];
    for (var d = p.from; d <= p.to && days.length < 40; d = addDays(d, 1)) {
      var n = byDay[d] || { inC: 0, outC: 0, inD: [], outD: [] }, o = adj.days[d] || {};
      var x = { date: d, open: round3(bal), inC: round3(o.inC !== undefined ? o.inC : n.inC), inD: o.inD !== undefined ? o.inD : n.inD.join(", "),
        outC: round3(o.outC !== undefined ? o.outC : n.outC), outD: o.outD !== undefined ? o.outD : n.outD.join(", "), off: Number(o.off) || 0, other: Number(o.other) || 0,
        changed: Object.keys(o).length > 0 };
      x.close = round3(x.open + x.inC - x.outC);
      x.amount = Math.max(0, x.close) * rate; // like the Excel: each day exact, only the total is rounded
      bal = x.close; days.push(x);
    }
    var t = { storage: 0, off: 0, other: 0, cbmDays: 0, inC: 0, outC: 0 };
    days.forEach(function (x) { t.storage += x.amount; t.off += x.off; t.other += x.other; t.cbmDays += Math.max(0, x.close); t.inC += x.inC; t.outC += x.outC; });
    ["storage", "off", "other", "cbmDays", "inC", "outC"].forEach(function (k) { t[k] = round3(t[k]); });
    t.grand = round3(t.storage + t.off + t.other);
    return { from: p.from, to: p.to, rate: rate, open: open, close: round3(bal), days: days, t: t, edited: adj.rate !== undefined || adj.open !== undefined || Object.keys(adj.days).length > 0 };
  }

  function madeFor(cid, from, to) {
    var made = window.EZSales && window.EZSales.storageInvoices ? window.EZSales.storageInvoices() : [];
    return made.filter(function (v) { return v.customerId === cid && v.status !== "cancelled" && v.from === from && v.to === to; })[0] || null;
  }
  function invCard(v) {
    var st = v.status === "paid" ? ["Paid", "good"] : v.status === "cancelled" ? ["Cancelled", "muted"] : v.dueDate && v.dueDate < A.today() ? ["Overdue", "bad"] : ["Unpaid", "warn"];
    return '<a class="item" href="#/sales/inv/' + e(v.id) + '"><div class="main"><b>' + e(v.no || "") + " · " + e(v.company || "") + "</b><span>" + e(dmy(v.from)) + " – " + e(dmy(v.to)) +
      '</span></div><div class="side"><span class="status ' + st[1] + '">' + st[0] + '</span><span class="sub" style="margin:0;font-size:12.5px">KD ' + kd(v.total) + "</span></div></a>";
  }
  function monthBar() {
    var mk = C.month || A.monthOf(A.today());
    return '<div class="row chg-month"><button class="btn small" data-ca="mo" data-v="-1" aria-label="Month before">‹</button><b>' + e(A.monthLabel(mk)) +
      '</b><button class="btn small" data-ca="mo" data-v="1" aria-label="Next month">›</button></div>';
  }

  // ------------------------------------------------------------------ page 1: customers + created invoices

  function viewAll() {
    if (!mine()) return '<div class="card empty"><b>Only the owner can see storage invoices.</b></div>';
    loadMoves();
    var mk = C.month || A.monthOf(A.today());
    var h = back("#/more", "More") + '<div class="spread"><h1>Storage invoices</h1><span class="sub" style="margin:0">🔒 Only you</span></div>' + monthBar();
    if (!Array.isArray(C.moves) || !C.ratesLoaded) return h + (C.moves && C.moves.err ? '<div class="banner bad">' + e(C.moves.err) + "</div>" : '<div class="card empty"><b>Loading…</b></div>');
    var cs = customers().filter(function (c) { return movesOf(c.id).length || dailyRate(c.id); }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    h += cs.length ? '<div class="stack chg-list">' + cs.map(function (c) {
      var p = periodOf(c.id, mk), has = madeFor(c.id, p.from, p.to), rate = dailyRate(c.id), b = rate ? bill(c.id, mk) : null;
      return '<div class="card chg-row"><div class="spread"><b>' + e(c.name) + '</b><span class="sub" style="margin:0;font-size:12.5px">' + e(dmy(p.from)) + " – " + e(dmy(p.to)) + "</span></div>" +
        (has ? '<a class="btn chg-btn made" href="#/sales/inv/' + e(has.id) + '">✓ ' + e(has.no) + "<small>KD " + kd(has.total) + " · open the invoice</small></a>"
          : '<a class="btn chg-btn ' + (rate ? "primary" : "") + '" href="#/charges/c/' + e(c.id) + '">🧾 Make invoice<small>' +
            (rate ? "KD " + kd(b.t.grand) + " · " + b.days.length + " days · " + rate + " per CBM a day" : "set the daily rate") + "</small></a>") + "</div>";
    }).join("") + "</div>" : '<div class="card empty"><b>No customers yet</b>Customers appear here once they have IN / OUT notes.</div>';
    var made = window.EZSales && window.EZSales.storageInvoices ? window.EZSales.storageInvoices() : [];
    h += '<div class="section-title"><h2>Created invoices</h2></div>' + (made.length ? '<div class="card flush list">' + made.slice(0, 60).map(invCard).join("") + "</div>" :
      '<div class="card empty"><b>No storage invoices yet</b>Tap Make invoice above.</div>');
    return h;
  }

  // ------------------------------------------------------------------ page 2: one customer's month, check / adjust, save

  function num(v, cls, attrs) { return '<input class="chg-in ' + (cls || "") + '" type="number" step="any" inputmode="decimal" ' + attrs + ' value="' + (v ? e(v) : "") + '" placeholder="0">'; }
  function viewCust(cid) {
    if (!mine()) return '<div class="card empty"><b>Only the owner can see storage invoices.</b></div>';
    var c = findCust(cid);
    if (!c) return back("#/charges", "Storage invoices") + '<div class="card empty"><b>' + (customers().length ? "Customer not found" : "Loading…") + "</b></div>";
    loadMoves();
    var mk = C.month || A.monthOf(A.today()), r = rateOf(cid);
    var h = back("#/charges", "Storage invoices") + "<h1>" + e(c.name) + "</h1>" + monthBar() +
      '<form id="chg-rates" class="card chg-set" data-cid="' + e(cid) + '">' +
      A.field("daily", "Daily rate per CBM (KD)", "number", r.daily || (r.weekly ? Math.round(r.weekly / 7 * 10000) / 10000 : ""), 'step="any" inputmode="decimal" placeholder="e.g. 0.177"') +
      '<div class="field"><label for="f-billDay">Billing starts on day</label><select id="f-billDay" name="billDay">' +
      Array.apply(null, Array(28)).map(function (_, i) { return '<option value="' + (i + 1) + '"' + (billDay(cid) === i + 1 ? " selected" : "") + ">" + (i + 1) + (i === 0 ? " (calendar month)" : " → day " + i + " next month") + "</option>"; }).join("") +
      "</select></div></form>";
    if (!Array.isArray(C.moves)) return h + '<div class="card empty"><b>Loading…</b></div>';
    var b = bill(cid, mk), has = madeFor(cid, b.from, b.to);
    if (!b.rate) return h + '<div class="card empty"><b>Type the daily rate above</b>It is saved for this customer (weekly 1.0731 = 0.1533 a day).</div>';
    var save = has ? '<a class="btn block chg-btn made" href="#/sales/inv/' + e(has.id) + '">✓ ' + e(has.no) + " made · open it<small>To change it: cancel that invoice, then make it again</small></a>"
      : '<button class="btn primary block chg-save" data-ca="save" data-cid="' + e(cid) + '">✅ Save invoice · KD ' + kd(b.t.grand) + "</button>";
    h += '<div class="kpis">' + A.kpi("Opening CBM", n3(b.open), "", dmy(b.from)) + A.kpi("Storage", kd(b.t.storage), "KD", b.days.length + " days × " + b.rate) +
      A.kpi("Offloading + other", kd(b.t.off + b.t.other), "KD", "") + A.kpi("Final CBM", n3(b.close), "", dmy(b.to)) + "</div>" + save +
      '<p class="sub" style="margin:10px 0 6px">Filled from the IN / OUT notes. Change any number in the table before saving' + (b.edited ? ' · <button type="button" class="link" data-ca="reset" data-cid="' + e(cid) + '">Undo my changes</button>' : "") + ".</p>" +
      '<div class="card flush table-wrap"><table class="table chg-day" id="chg-day" data-cid="' + e(cid) + '"><thead><tr><th>Date</th><th>Description</th><th class="num">Opening CBM</th><th class="num">New shipment CBM</th><th>Shipment details</th><th class="num">Removed CBM</th><th>Removed details</th><th class="num">Closing CBM</th><th class="num">Storage KD</th><th class="num">Offloading</th><th class="num">Other</th></tr></thead><tbody>' +
      '<tr class="op"><td colspan="2"><b>Opening CBM</b></td><td class="num">' + num(b.open, "w", 'data-cf="open"') + '</td><td colspan="8" class="sub">Daily rate ' + b.rate + " KD per CBM</td></tr>" +
      b.days.map(function (x) {
        var dsc = x.inC > 0 ? "NEW SHIPMENT RECEIVED" : x.outC > 0 ? "SHIPMENT REMOVED" : "STORAGE CHARGES";
        return '<tr data-d="' + x.date + '"' + (x.changed ? ' class="chg"' : x.inC > 0 ? ' class="in"' : x.outC > 0 ? ' class="out"' : "") + "><td>" + e(dmy(x.date)) + "</td><td><small>" + dsc + '</small></td><td class="num">' + n3(x.open) +
          '</td><td class="num">' + num(x.inC, "", 'data-cf="inC"') + '</td><td><input class="chg-in t" data-cf="inD" value="' + e(x.inD) + '"></td><td class="num">' + num(x.outC, "", 'data-cf="outC"') +
          '</td><td><input class="chg-in t" data-cf="outD" value="' + e(x.outD) + '"></td><td class="num"><b>' + n3(x.close) + '</b></td><td class="num">' + kd(x.amount) +
          '</td><td class="num">' + num(x.off, "", 'data-cf="off"') + '</td><td class="num">' + num(x.other, "", 'data-cf="other"') + "</td></tr>";
      }).join("") +
      '<tr class="tot"><td colspan="3">TOTAL</td><td class="num">' + n3(b.t.inC) + '</td><td></td><td class="num">' + n3(b.t.outC) + '</td><td></td><td class="num">' + n3(b.close) + '</td><td class="num">' + kd(b.t.storage) +
      '</td><td class="num">' + kd(b.t.off) + '</td><td class="num">' + kd(b.t.other) + "</td></tr></tbody></table></div>" +
      '<div class="card chg-sum"><div><span>Total storage charges</span><b>' + kd(b.t.storage) + '</b></div><div><span>Total offloading</span><b>' + kd(b.t.off) + '</b></div><div><span>Total other charges</span><b>' + kd(b.t.other) +
      '</b></div><div><span>Final CBM</span><b>' + n3(b.close) + '</b></div><div class="g"><span>GRAND TOTAL (KWD)</span><b>' + kd(b.t.grand) + "</b></div></div>" +
      (has ? "" : '<button class="btn primary block chg-save" data-ca="save" data-cid="' + e(cid) + '">✅ Save invoice · KD ' + kd(b.t.grand) + "</button>") +
      '<button class="btn block" style="margin-top:8px" data-ca="xlsx" data-cid="' + e(cid) + '">⬇ Excel (Storage Data + Invoice)</button>';
    var list = window.EZSales && window.EZSales.invoicesFor ? window.EZSales.invoicesFor(cid) : [];
    if (list.length) h += '<div class="section-title"><h2>Invoices</h2></div><div class="card flush list">' + list.map(invCard).join("") + "</div>";
    return h;
  }

  // ------------------------------------------------------------------ save / Excel

  function saveRate(cid, patch) {
    var u = A.st.user || {}, data = Object.assign({}, rateOf(cid), patch, { updatedAt: Date.now(), updatedBy: u.name || "" });
    return db().collection("storagerates").doc(cid).set(data).then(function () { C.rates[cid] = data; });
  }
  function save(cid, btn) {
    var c = findCust(cid), mk = C.month || A.monthOf(A.today());
    if (!c || !Array.isArray(C.moves) || !window.EZSales || !window.EZSales.createStorage) return;
    var b = bill(cid, mk);
    if (!(b.t.grand > 0)) { A.toast("Nothing to charge for these days"); return; }
    var lines = [{ desc: "Storage charges " + dmy(b.from) + " to " + dmy(b.to) + " – daily CBM storage, " + b.days.length + " days (" + n3(b.t.cbmDays) + " CBM-days × " + b.rate + " KD)", qty: 1, unit: "", rate: b.t.storage }];
    if (b.t.off) lines.push({ desc: "Offloading charges", qty: 1, unit: "", rate: b.t.off });
    if (b.t.other) lines.push({ desc: "Other charges (transport / labour / misc.)", qty: 1, unit: "", rate: b.t.other });
    btn.disabled = true;
    window.EZSales.createStorage({ customer: c, from: b.from, to: b.to, lines: lines,
      storage: { mode: "daily", rate: b.rate, open: b.open, close: b.close, storageKD: b.t.storage, offKD: b.t.off, otherKD: b.t.other,
        days: b.days.map(function (x) { return { date: x.date, open: x.open, inC: x.inC, inD: x.inD, outC: x.outC, outD: x.outD, close: x.close, amount: round3(x.amount), off: x.off, other: x.other }; }) }
    }).then(function (res) {
      delete C.adj[cid + "|" + mk];
      A.toast(res.dup ? res.no + " was already made" : "Invoice " + res.no + " made");
      location.hash = "#/sales/inv/" + res.id;
    }).catch(function (x2) { btn.disabled = false; A.toast(A.S.friendly(x2).message || x2.message); });
  }
  function excel(cid) {
    var c = findCust(cid), mk = C.month || A.monthOf(A.today()), b = bill(cid, mk);
    if (!c || !window.EZBackup) return;
    var data = [["STORAGE BILLING"], [], ["Customer Name", c.name], ["Billing Month", A.monthLabel(mk)], ["Period", dmy(b.from) + " - " + dmy(b.to)], ["Daily Rate / CBM", b.rate], ["Opening CBM", b.open], [],
      ["Date", "Description", "Opening CBM", "New Shipment CBM", "Shipment Details", "Removed CBM", "Removed Details", "Closing CBM", "Daily Rate", "Storage Amount", "Offloading", "Other Charges"]];
    b.days.forEach(function (x) {
      data.push([dmy(x.date), x.inC > 0 ? "NEW SHIPMENT RECEIVED" : x.outC > 0 ? "SHIPMENT REMOVED" : "STORAGE CHARGES", x.open, x.inC, x.inD, x.outC, x.outD, x.close, b.rate, x.amount, x.off, x.other]);
    });
    data.push([], ["TOTAL STORAGE CHARGES", b.t.storage], ["TOTAL OFFLOADING", b.t.off], ["TOTAL OTHER CHARGES", b.t.other], ["FINAL CBM", b.close], ["GRAND TOTAL", b.t.grand]);
    var inv = [["WAREHOUSE STORAGE INVOICE"], [], ["Customer", c.name], ["Billing Month", A.monthLabel(mk)], ["Final CBM", b.close], [], ["Description", "Details", "Amount (KWD)"],
      ["Storage Charges", "daily CBM storage", b.t.storage], ["Offloading Charges", "OFFLOADING", b.t.off], ["Other Charges", "Transport / labor / misc.", b.t.other], [], ["GRAND TOTAL", "", b.t.grand], [],
      ["SHIPMENT MOVEMENT SUMMARY"], ["Date", "New Shipment CBM", "Shipment Details", "Removed CBM", "Removed Details", "Closing CBM"]];
    b.days.forEach(function (x) { inv.push([dmy(x.date), x.inC, x.inD, x.outC, x.outD, x.close]); });
    A.saveFile(window.EZBackup.xlsx([{ name: "Storage Data", rows: data }, { name: "Invoice", rows: inv }]), "Storage " + c.name + " " + b.from + " to " + b.to + ".xlsx");
  }
  function round3(x) { return Math.round((Number(x) || 0) * 1000) / 1000; }

  // ------------------------------------------------------------------ events

  document.addEventListener("change", function (ev) {
    if (!A) return;
    var t = ev.target, f = t.closest && t.closest("#chg-rates");
    if (f) {
      var cid = f.getAttribute("data-cid"), patch = {};
      patch[t.name] = Number(t.value) || 0;
      if (t.name === "daily") delete C.adj[cid + "|" + (C.month || A.monthOf(A.today()))];
      saveRate(cid, patch).then(function () { A.toast("Saved for this customer"); A.route(); }).catch(function (x) { A.toast(A.S.friendly(x).message); });
      return;
    }
    var tb = t.closest && t.closest("#chg-day"), k = t.getAttribute && t.getAttribute("data-cf");
    if (!tb || !k) return;
    var adj = adjOf(tb.getAttribute("data-cid"), C.month || A.monthOf(A.today()));
    if (k === "open") adj.open = Number(t.value) || 0;
    else {
      var d = t.closest("tr").getAttribute("data-d"), o = adj.days[d] || (adj.days[d] = {});
      o[k] = k === "inD" || k === "outD" ? t.value : Number(t.value) || 0;
    }
    A.route();
  });
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-ca]");
    if (!el || !A) return;
    var a = el.getAttribute("data-ca");
    if (a === "mo") { C.month = addMonths(C.month || A.monthOf(A.today()), Number(el.getAttribute("data-v"))); A.route(); }
    else if (a === "save") save(el.getAttribute("data-cid"), el);
    else if (a === "xlsx") excel(el.getAttribute("data-cid"));
    else if (a === "reset") { delete C.adj[el.getAttribute("data-cid") + "|" + (C.month || A.monthOf(A.today()))]; A.route(); }
  });

  // ------------------------------------------------------------------ registration

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      charges: function (parts) {
        A = window.EZApp;
        if (parts[1] === "c") return viewCust(parts[2]);
        return viewAll();
      }
    },
    holdRefresh: function (h) { return /^#\/charges\/c\//.test(h) && document.activeElement && document.activeElement.classList.contains("chg-in"); },
    menu: function () {
      A = window.EZApp;
      return mine() ? [{ href: "#/charges", label: "Storage invoices", icon: A.ICON.money || A.ICON.box, note: "🔒 Only you · day by day from IN / OUT" }] : [];
    },
    subscribe: function (st, add) {
      A = window.EZApp;
      C.rates = {}; C.ratesLoaded = false; C.moves = null; C.adj = C.adj || {};
      if (!mine()) return;
      add(db().collection("storagerates").onSnapshot(function (s) {
        C.rates = {}; s.docs.forEach(function (d) { C.rates[d.id] = d.data(); }); C.ratesLoaded = true; A.refresh();
      }, function () { C.ratesLoaded = true; A.refresh(); }));
      // new IN / OUT notes change the amounts: read the notes again
      add(db().collection("whmoves").orderBy("createdAt", "desc").limit(1).onSnapshot(function () { if (Array.isArray(C.moves)) loadMoves(true); }, function () {}));
    }
  });
  window.EZCharges = { canSee: mine };
})();
