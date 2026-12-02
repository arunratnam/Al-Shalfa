/*
 * Storage charges (7.13, owner only): works out each customer's storage charges from the warehouse IN / OUT notes, week by week
 * or month by month, like the owner's Excel: for each period the opening CBM, goods received, goods removed, closing CBM, the
 * rate and the amount; a part week / part month is charged by the day (rate ÷ 7, or ÷ days in the month, × days).
 * Charged on (basis): "open" = opening CBM of the period (the owner's sheet), "peak" = opening + goods received in the period,
 * "avg" = the daily average CBM. The opening CBM at the start date comes from all notes before it, or a typed "starting CBM".
 * storagerates/{customerId}: weekly, monthly (KD per CBM), basis, mode (week|month), startCbm, startDate, updatedAt/By – owner only.
 * Routes: #/charges (all customers for a month), #/charges/c/<customerId> (calculator, PDF / Excel / share).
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
  function params(cid) {
    var r = rateOf(cid), k = C.calc[cid];
    if (!k) {
      var mk = A.monthOf(A.today());
      k = C.calc[cid] = { from: r.startDate && r.startDate.slice(0, 7) === mk ? r.startDate : mk + "-01", to: lastDay(mk), mode: r.mode || "week", weekly: r.weekly || "", monthly: r.monthly || "", basis: r.basis || "open", startCbm: "" };
    }
    return k;
  }

  // ------------------------------------------------------------------ one customer: the calculator

  function viewCust(cid) {
    if (!mine()) return '<div class="card empty"><b>Only the owner can see storage charges.</b></div>';
    var c = findCust(cid);
    if (!c) return back("#/charges", "Storage charges") + '<div class="card empty"><b>' + (customers().length ? "Customer not found" : "Loading…") + "</b></div>";
    loadMoves();
    var p = params(cid);
    var h = back("#/wh/customer/" + e(cid), c.name) + '<div class="spread"><h1>Storage charges</h1><span class="sub" style="margin:0">🔒 Only you</span></div>' +
      '<p class="sub" style="margin-top:-4px">' + e(c.name) + " · worked out from the IN / OUT notes in the app</p>" +
      '<form id="chg-form" class="card stack" data-cid="' + e(cid) + '">' +
      '<div class="tabs chg-mode"><button type="button" class="' + (p.mode !== "month" ? "on" : "") + '" data-ca="mode" data-v="week">Weekly</button><button type="button" class="' + (p.mode === "month" ? "on" : "") + '" data-ca="mode" data-v="month">Monthly</button></div>' +
      '<div class="grid2">' + A.field("from", "Start date", "date", p.from, "") + A.field("to", "End date", "date", p.to, "") + "</div>" +
      '<div class="grid2">' + (p.mode === "month" ? A.field("monthly", "Monthly rate per CBM (KD)", "number", p.monthly, 'step="any" inputmode="decimal" placeholder="e.g. 4.500"') :
        A.field("weekly", "Weekly rate per CBM (KD)", "number", p.weekly, 'step="any" inputmode="decimal" placeholder="e.g. 1.0731"')) +
      '<div class="field"><label for="f-chb">Charge on</label><select id="f-chb" name="basis">' + BASIS.map(function (b) { return '<option value="' + b[0] + '"' + (p.basis === b[0] ? " selected" : "") + ">" + e(b[1]) + "</option>"; }).join("") + "</select></div></div>";
    if (!Array.isArray(C.moves)) return h + "</form>" + (C.moves && C.moves.err ? '<div class="banner bad">' + e(C.moves.err) + "</div>" : '<div class="card empty"><b>Loading the IN / OUT notes…</b></div>');
    var r = compute(movesOf(cid), p), daily = (Number(p.mode === "month" ? p.monthly : p.weekly) || 0) / (p.mode === "month" ? 30 : 7);
    h += A.field("startCbm", "Starting CBM on the start date (leave empty to use the notes: " + n3(r.fromNotes) + ")", "number", p.startCbm, 'step="any" inputmode="decimal" placeholder="' + n3(r.fromNotes) + '"') +
      '<div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn small" data-ca="save-rate">💾 Save rate for this customer</button>' +
      '<button type="button" class="btn small" data-ca="reload">↻ Refresh notes</button></div>' +
      (p.mode === "month" ? "" : '<p class="sub" style="margin:0;font-size:12.5px">Daily rate = weekly ÷ 7 = ' + (daily ? daily.toFixed(4) : "—") + " KD per CBM. A part week is charged by the day.</p>") + "</form>";
    var rate = Number(p.mode === "month" ? p.monthly : p.weekly) || 0;
    h += '<div class="kpis">' + A.kpi("Starting CBM", n3(r.open), "", dmy(p.from)) + A.kpi("Received", n3(r.inC), "CBM", "") + A.kpi("Removed", n3(r.outC), "CBM", "") + A.kpi("Closing CBM", n3(r.close), "", dmy(p.to)) + "</div>" +
      '<div class="card chg-total"><span>Total storage charges</span><b>' + kd(r.total) + " KD</b>" + (rate ? "" : '<em class="warnline">Type the ' + (p.mode === "month" ? "monthly" : "weekly") + " rate to work out the amount</em>") + "</div>";
    h += '<div class="card flush table-wrap"><table class="table chg-tab"><thead><tr><th>Description</th><th class="num">Opening CBM</th><th class="num">Received</th><th class="num">Removed CBM</th><th class="num">Closing CBM</th><th class="num">Rate</th><th class="num">Days</th><th class="num">Amount (KD)</th></tr></thead><tbody>' +
      r.lines.map(function (l) {
        return "<tr><td>" + e(l.desc) + (p.basis !== "open" ? "<small>charged on " + n3(l.basisCbm) + " CBM</small>" : "") + '</td><td class="num">' + n3(l.open) + '</td><td class="num in">' + (l.inC ? n3(l.inC) : "") + '</td><td class="num out">' + (l.outC ? n3(l.outC) : "") +
          '</td><td class="num">' + n3(l.close) + '</td><td class="num">' + (l.rateUsed ? l.rateUsed.toFixed(4) : "") + '</td><td class="num">' + l.days + (l.days < l.full ? "/" + l.full : "") + '</td><td class="num"><b>' + kd(l.amount) + "</b></td></tr>";
      }).join("") + '<tr class="tot"><td colspan="7">TOTAL AMOUNT</td><td class="num"><b>' + kd(r.total) + "</b></td></tr></tbody></table></div>";
    h += '<div class="btn-row" style="margin-top:14px">' + (A.canShare() ? '<button class="btn good" data-ca="share" data-cid="' + e(cid) + '">' + (A.ICON.whatsapp || "") + "Share PDF</button>" : "") +
      '<button class="btn primary" data-ca="pdf" data-cid="' + e(cid) + '">⬇ PDF</button><button class="btn" data-ca="xlsx" data-cid="' + e(cid) + '">Excel</button></div>' +
      (rate && r.total > 0 ? '<button class="btn good block" style="margin-top:10px" data-ca="invoice" data-cid="' + e(cid) + '">🧾 Make invoice from these charges</button>' : "") +
      invList(cid) +
      '<p class="sub" style="margin-top:10px">Rate column = the rate for that line (a part ' + (p.mode === "month" ? "month" : "week") + ' is reduced by the day). Received = Goods IN notes, Removed = Goods OUT notes in that period.</p>';
    return h;
  }

  /** this customer's invoices (from the sales module) */
  function invList(cid) {
    var list = window.EZSales && window.EZSales.invoicesFor ? window.EZSales.invoicesFor(cid) : [];
    if (!list.length) return "";
    return '<div class="section-title"><h2>Invoices</h2></div><div class="card flush list">' + list.map(function (v) {
      return '<a class="item" href="#/sales/inv/' + e(v.id) + '"><div class="main"><b>' + e(v.no || "") + "</b><span>" + e(dmy(v.from)) + " – " + e(dmy(v.to)) + " · " + e(v.date ? A.fmtDate(v.date) : "") +
        '</span></div><div class="side"><span class="status ' + (v.status === "paid" ? "good" : v.status === "cancelled" ? "muted" : "warn") + '">' + e(v.status === "paid" ? "Paid" : v.status === "cancelled" ? "Cancelled" : "Unpaid") +
        '</span><span class="sub" style="margin:0;font-size:12.5px">KD ' + kd(v.total) + "</span></div></a>";
    }).join("") + "</div>";
  }
  /** hands the worked-out charges to the invoice form (sales.js): one invoice line per week / month, plus the detail table for the PDF */
  function makeInvoice(cid) {
    var c = findCust(cid), p = params(cid);
    if (!c || !Array.isArray(C.moves) || !window.EZSales || !window.EZSales.storageInvoice) return;
    var r = compute(movesOf(cid), p), rate = Number(p.mode === "month" ? p.monthly : p.weekly) || 0;
    var lines = r.lines.filter(function (l) { return l.amount > 0; }).map(function (l) {
      var q = Math.round(l.basisCbm * 1000) / 1000, rt = Math.round(l.rateUsed * 10000) / 10000;
      return { desc: l.desc + (l.days < l.full ? " (" + l.days + " days)" : ""), qty: q, unit: "CBM", rate: rt };
    });
    window.EZSales.storageInvoice({
      customer: c, from: p.from, to: p.to,
      lines: lines,
      storage: { mode: p.mode, rate: rate, basis: p.basis, open: round3(r.open), close: round3(r.close),
        rows: r.lines.map(function (l) { return { desc: l.desc, open: round3(l.open), inC: round3(l.inC), outC: round3(l.outC), close: round3(l.close), cbm: round3(l.basisCbm), rate: Math.round(l.rateUsed * 10000) / 10000, days: l.days, full: l.full, amount: round3(l.amount) }; }) }
    });
  }

  // ------------------------------------------------------------------ all customers for one month

  function viewAll() {
    if (!mine()) return '<div class="card empty"><b>Only the owner can see storage charges.</b></div>';
    loadMoves();
    var mk = C.month || A.monthOf(A.today()), from = mk + "-01", to = lastDay(mk);
    var h = back("#/more", "More") + '<div class="spread"><h1>Storage charges</h1><span class="sub" style="margin:0">🔒 Only you</span></div>' +
      '<p class="sub">Every customer with a saved rate, worked out from the IN / OUT notes. Tap a customer to see the weekly or monthly lines.</p>' +
      '<div class="row" style="gap:8px;margin-bottom:10px"><button class="btn small" data-ca="mo" data-v="-1">‹</button><b style="flex:1;text-align:center">' + e(A.monthLabel(mk)) + '</b><button class="btn small" data-ca="mo" data-v="1">›</button><button class="btn small" data-ca="reload">↻</button></div>';
    if (!Array.isArray(C.moves) || !C.ratesLoaded) return h + (C.moves && C.moves.err ? '<div class="banner bad">' + e(C.moves.err) + "</div>" : '<div class="card empty"><b>Loading…</b></div>');
    var cs = customers().slice().sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    var rows = [], noRate = [], grand = 0;
    cs.forEach(function (c) {
      var rt = C.rates[c.id];
      var mv = movesOf(c.id);
      if (!rt || !(Number(rt.weekly) || Number(rt.monthly))) { if (mv.length) noRate.push(c); return; }
      var mode = rt.mode === "month" ? "month" : "week";
      var r = compute(mv, { from: from, to: to, mode: mode, weekly: rt.weekly, monthly: rt.monthly, basis: rt.basis || "open", startCbm: rt.startDate && rt.startDate.slice(0, 7) === mk ? rt.startCbm : "" });
      grand += r.total;
      rows.push({ c: c, r: r, mode: mode, rt: rt });
    });
    C.allRows = { mk: mk, rows: rows, grand: grand };
    h += '<div class="kpis">' + A.kpi("Customers charged", rows.length, "", "") + A.kpi("Total for the month", kd(grand), "KD", "") + "</div>";
    h += rows.length ? '<div class="card flush table-wrap"><table class="table chg-tab"><thead><tr><th>Customer</th><th class="num">Opening CBM</th><th class="num">Received</th><th class="num">Removed</th><th class="num">Closing CBM</th><th>Billing</th><th class="num">Amount (KD)</th></tr></thead><tbody>' +
      rows.map(function (x) {
        return '<tr data-href="#/charges/c/' + e(x.c.id) + '"><td><b>' + e(x.c.name) + '</b></td><td class="num">' + n3(x.r.open) + '</td><td class="num in">' + (x.r.inC ? n3(x.r.inC) : "") + '</td><td class="num out">' + (x.r.outC ? n3(x.r.outC) : "") +
          '</td><td class="num">' + n3(x.r.close) + "</td><td>" + (x.mode === "month" ? "Monthly " + e(x.rt.monthly) : "Weekly " + e(x.rt.weekly)) + '</td><td class="num"><b>' + kd(x.r.total) + "</b></td></tr>";
      }).join("") + '<tr class="tot"><td colspan="6">TOTAL</td><td class="num"><b>' + kd(grand) + "</b></td></tr></tbody></table></div>" +
      '<div class="btn-row" style="margin-top:14px">' + (A.canShare() ? '<button class="btn good" data-ca="all-share">' + (A.ICON.whatsapp || "") + "Share PDF</button>" : "") + '<button class="btn primary" data-ca="all-pdf">⬇ PDF</button><button class="btn" data-ca="all-xlsx">Excel</button></div>'
      : '<div class="card empty"><b>No customer has a rate yet</b>Open a customer below, type the weekly or monthly rate and tap 💾 Save rate.</div>';
    if (noRate.length) h += '<div class="section-title"><h2>Customers without a rate</h2></div><div class="card flush list">' + noRate.map(function (c) {
      return '<a class="item" href="#/charges/c/' + e(c.id) + '"><div class="main"><b>' + e(c.name) + "</b><span>" + movesOf(c.id).length + ' IN / OUT notes · tap to set the rate</span></div><div class="side">›</div></a>';
    }).join("") + "</div>";
    return h;
  }

  // ------------------------------------------------------------------ PDF / Excel

  function custFile(cid, kind) {
    var c = findCust(cid), p = params(cid);
    if (!c || !Array.isArray(C.moves)) return;
    var r = compute(movesOf(cid), p), fn = "Storage charges " + c.name + " " + p.from + " to " + p.to;
    if (kind === "xlsx") {
      var rows = [["Customer", c.name], ["Start date", dmy(p.from)], ["End date", dmy(p.to)], ["Starting CBM", Math.round(r.open * 1000) / 1000],
        [p.mode === "month" ? "Monthly rate per CBM (KWD)" : "Weekly rate per CBM (KWD)", Number(p.mode === "month" ? p.monthly : p.weekly) || 0], ["Charged on", (BASIS.filter(function (b) { return b[0] === p.basis; })[0] || BASIS[0])[1]], [],
        ["Description", "Opening CBM", "Received CBM", "Removed CBM", "Closing CBM", "Charged CBM", "Rate", "Days", "Amount (KWD)"]];
      r.lines.forEach(function (l) { rows.push([l.desc, round3(l.open), round3(l.inC), round3(l.outC), round3(l.close), round3(l.basisCbm), Math.round(l.rateUsed * 10000) / 10000, l.days, round3(l.amount)]); });
      rows.push(["TOTAL AMOUNT", "", "", "", "", "", "", "", round3(r.total)]);
      if (window.EZBackup) A.saveFile(window.EZBackup.xlsx([{ name: "Storage charges", rows: rows }]), fn + ".xlsx");
      return;
    }
    try {
      var blob = A.P.buildCharges({ customer: c, from: dmy(p.from), to: dmy(p.to), mode: p.mode, rate: Number(p.mode === "month" ? p.monthly : p.weekly) || 0,
        basis: (BASIS.filter(function (b) { return b[0] === p.basis; })[0] || BASIS[0])[1].replace(" (like your sheet)", ""), r: r, by: (A.st.user || {}).name || "", today: A.today() }, A.C).output("blob");
      if (kind === "share") A.shareFile(blob, fn + ".pdf", "Storage charges · " + c.name); else A.saveFile(blob, fn + ".pdf");
    } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
  }
  function round3(x) { return Math.round((Number(x) || 0) * 1000) / 1000; }
  function allFile(kind) {
    var d = C.allRows; if (!d) return;
    var fn = "Storage charges " + d.mk;
    if (kind === "xlsx") {
      var rows = [["Customer", "Opening CBM", "Received CBM", "Removed CBM", "Closing CBM", "Billing", "Rate", "Amount (KWD)"]];
      d.rows.forEach(function (x) { rows.push([x.c.name, round3(x.r.open), round3(x.r.inC), round3(x.r.outC), round3(x.r.close), x.mode === "month" ? "Monthly" : "Weekly", Number(x.mode === "month" ? x.rt.monthly : x.rt.weekly) || 0, round3(x.r.total)]); });
      rows.push(["TOTAL", "", "", "", "", "", "", round3(d.grand)]);
      if (window.EZBackup) A.saveFile(window.EZBackup.xlsx([{ name: "Storage charges " + d.mk, rows: rows }]), fn + ".xlsx");
      return;
    }
    try {
      var blob = A.P.buildChargesAll({ month: A.monthLabel(d.mk), rows: d.rows.map(function (x) { return { name: x.c.name, r: x.r, billing: x.mode === "month" ? "Monthly " + x.rt.monthly : "Weekly " + x.rt.weekly }; }), grand: d.grand, by: (A.st.user || {}).name || "", today: A.today() }, A.C).output("blob");
      if (kind === "share") A.shareFile(blob, fn + ".pdf", "Storage charges · " + A.monthLabel(d.mk)); else A.saveFile(blob, fn + ".pdf");
    } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
  }

  // ------------------------------------------------------------------ events

  function readForm(f) {
    var cid = f.getAttribute("data-cid"), p = params(cid);
    ["from", "to", "weekly", "monthly", "startCbm"].forEach(function (k) { var i = f.querySelector('[name="' + k + '"]'); if (i) p[k] = i.value; });
    var b = f.querySelector('[name="basis"]'); if (b) p.basis = b.value;
    if (p.from && p.to && p.from > p.to) { var t = p.from; p.from = p.to; p.to = t; }
    return cid;
  }
  document.addEventListener("change", function (ev) {
    var f = ev.target.closest && ev.target.closest("#chg-form");
    if (!f || !A) return;
    readForm(f); A.route();
  });
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-ca]");
    if (!el || !A) return;
    var a = el.getAttribute("data-ca"), f = document.getElementById("chg-form");
    if (a === "mode" && f) { var cid = readForm(f); params(cid).mode = el.getAttribute("data-v"); A.route(); }
    else if (a === "reload") { loadMoves(true); A.toast("Reading the notes again…"); }
    else if (a === "mo") { C.month = addMonths(C.month || A.monthOf(A.today()), Number(el.getAttribute("data-v"))); A.route(); }
    else if (a === "save-rate" && f) {
      var cid2 = readForm(f), p = params(cid2), u = A.st.user || {};
      var data = { weekly: Number(p.weekly) || 0, monthly: Number(p.monthly) || 0, basis: p.basis, mode: p.mode, startCbm: p.startCbm === "" ? "" : Number(p.startCbm), startDate: p.startCbm === "" ? "" : p.from, updatedAt: Date.now(), updatedBy: u.name || "" };
      db().collection("storagerates").doc(cid2).set(data).then(function () { C.rates[cid2] = data; A.toast("Rate saved for this customer"); A.route(); }).catch(function (x) { A.toast(A.S.friendly(x).message); });
    }
    else if (a === "pdf" || a === "share" || a === "xlsx") custFile(el.getAttribute("data-cid"), a);
    else if (a === "invoice") makeInvoice(el.getAttribute("data-cid"));
    else if (a === "all-pdf" || a === "all-share" || a === "all-xlsx") allFile(a.slice(4));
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
    menu: function () {
      A = window.EZApp;
      return mine() ? [{ href: "#/charges", label: "Storage charges", icon: A.ICON.money || A.ICON.box, note: "🔒 Only you · weekly / monthly from IN / OUT" }] : [];
    },
    subscribe: function (st, add) {
      A = window.EZApp;
      C.rates = {}; C.ratesLoaded = false; C.moves = null; C.calc = {};
      if (!mine()) return;
      add(db().collection("storagerates").onSnapshot(function (s) {
        C.rates = {}; s.docs.forEach(function (d) { C.rates[d.id] = d.data(); }); C.ratesLoaded = true; A.refresh();
      }, function () { C.ratesLoaded = true; A.refresh(); }));
    }
  });
  window.EZCharges = { canSee: mine };
})();
