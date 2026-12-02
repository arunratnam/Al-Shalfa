/*
 * Storage charges (7.13, owner only): works out each customer's storage charges from the warehouse IN / OUT notes, week by week
 * or month by month, like the owner's Excel: for each period the opening CBM, goods received, goods removed, closing CBM, the
 * rate and the amount; a part week / part month is charged by the day (rate ÷ 7, or ÷ days in the month, × days).
 * Charged on (basis): "open" = opening CBM of the period (the owner's sheet), "peak" = opening + goods received in the period,
 * "avg" = the daily average CBM. The opening CBM at the start date comes from all notes before it, or a typed "starting CBM".
 * storagerates/{customerId}: weekly, monthly (KD per CBM), basis, mode (week|month), startCbm, startDate, updatedAt/By – owner only.
 * Routes: #/charges = Storage invoices: month, one touch Weekly / Monthly invoice per customer, created invoices; #/charges/c/<customerId> = rates + the calculation.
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
  // ------------------------------------------------------------------ one page: pick the month, one touch per customer, created invoices

  function rateIn(cid, kind) { var v = Number(rateOf(cid)[kind === "month" ? "monthly" : "weekly"]); return v > 0 ? v : 0; }
  function calcFor(cid, mk, kind) {
    return compute(movesOf(cid), { from: mk + "-01", to: lastDay(mk), mode: kind, weekly: rateIn(cid, "week"), monthly: rateIn(cid, "month"), basis: "open", startCbm: "" });
  }
  function invCard(v) {
    var st = v.status === "paid" ? ["Paid", "good"] : v.status === "cancelled" ? ["Cancelled", "muted"] : v.dueDate && v.dueDate < A.today() ? ["Overdue", "bad"] : ["Unpaid", "warn"];
    return '<a class="item" href="#/sales/inv/' + e(v.id) + '"><div class="main"><b>' + e(v.no || "") + " · " + e(v.company || "") + "</b><span>" + ((v.storage || {}).mode === "month" ? "Monthly" : "Weekly") + " · " +
      e(dmy(v.from)) + " – " + e(dmy(v.to)) + '</span></div><div class="side"><span class="status ' + st[1] + '">' + st[0] + '</span><span class="sub" style="margin:0;font-size:12.5px">KD ' + kd(v.total) + "</span></div></a>";
  }

  function viewAll() {
    if (!mine()) return '<div class="card empty"><b>Only the owner can see storage invoices.</b></div>';
    loadMoves();
    var mk = C.month || A.monthOf(A.today());
    var h = back("#/more", "More") + '<div class="spread"><h1>Storage invoices</h1><span class="sub" style="margin:0">🔒 Only you</span></div>' +
      '<div class="row chg-month"><button class="btn small" data-ca="mo" data-v="-1" aria-label="Month before">‹</button><b>' + e(A.monthLabel(mk)) + '</b><button class="btn small" data-ca="mo" data-v="1" aria-label="Next month">›</button></div>';
    if (!Array.isArray(C.moves) || !C.ratesLoaded) return h + (C.moves && C.moves.err ? '<div class="banner bad">' + e(C.moves.err) + "</div>" : '<div class="card empty"><b>Loading…</b></div>');
    var made = window.EZSales && window.EZSales.storageInvoices ? window.EZSales.storageInvoices() : [];
    var cs = customers().filter(function (c) { return movesOf(c.id).length || rateIn(c.id, "week") || rateIn(c.id, "month"); }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    h += cs.length ? '<div class="stack chg-list">' + cs.map(function (c) {
      var btn = function (kind) {
        var has = made.filter(function (v) { return v.customerId === c.id && v.status !== "cancelled" && v.from === mk + "-01" && v.to === lastDay(mk) && (v.storage || {}).mode === kind; })[0];
        if (has) return '<a class="btn chg-btn made" href="#/sales/inv/' + e(has.id) + '">✓ ' + e(has.no) + "<small>KD " + kd(has.total) + "</small></a>";
        var rt = rateIn(c.id, kind), amt = rt ? calcFor(c.id, mk, kind).total : 0;
        return '<button class="btn chg-btn ' + (rt ? "primary" : "") + '" data-ca="make" data-cid="' + e(c.id) + '" data-kind="' + kind + '">🧾 ' + (kind === "month" ? "Monthly" : "Weekly") + " invoice<small>" +
          (rt ? "KD " + kd(amt) + " · rate " + rt : "set the rate") + "</small></button>";
      };
      return '<div class="card chg-row"><div class="spread"><b>' + e(c.name) + '</b><a class="sub" style="margin:0;font-size:12.5px" href="#/charges/c/' + e(c.id) + '">Details ›</a></div>' +
        '<div class="chg-btns">' + btn("week") + btn("month") + "</div></div>";
    }).join("") + "</div>" : '<div class="card empty"><b>No customers yet</b>Customers appear here once they have IN / OUT notes.</div>';
    h += '<div class="section-title"><h2>Created invoices</h2></div>' + (made.length ? '<div class="card flush list">' + made.slice(0, 60).map(invCard).join("") + "</div>" :
      '<div class="card empty"><b>No storage invoices yet</b>Tap Weekly invoice or Monthly invoice above.</div>');
    return h;
  }

  /** a customer's calculation for the month, both formats, and their invoices */
  function viewCust(cid) {
    if (!mine()) return '<div class="card empty"><b>Only the owner can see storage invoices.</b></div>';
    var c = findCust(cid);
    if (!c) return back("#/charges", "Storage invoices") + '<div class="card empty"><b>' + (customers().length ? "Customer not found" : "Loading…") + "</b></div>";
    loadMoves();
    var mk = C.month || A.monthOf(A.today()), r = rateOf(cid);
    var h = back("#/charges", "Storage invoices") + "<h1>" + e(c.name) + "</h1>" +
      '<div class="row chg-month"><button class="btn small" data-ca="mo" data-v="-1" aria-label="Month before">‹</button><b>' + e(A.monthLabel(mk)) + '</b><button class="btn small" data-ca="mo" data-v="1" aria-label="Next month">›</button></div>' +
      '<form id="chg-rates" class="card grid2" data-cid="' + e(cid) + '">' +
      A.field("weekly", "Weekly rate per CBM (KD)", "number", r.weekly || "", 'step="any" inputmode="decimal" placeholder="e.g. 1.0731"') +
      A.field("monthly", "Monthly rate per CBM (KD)", "number", r.monthly || "", 'step="any" inputmode="decimal" placeholder="e.g. 4.500"') + "</form>";
    if (!Array.isArray(C.moves)) return h + '<div class="card empty"><b>Loading…</b></div>';
    ["week", "month"].forEach(function (kind) {
      var rt = rateIn(cid, kind);
      if (!rt) return;
      var x = calcFor(cid, mk, kind);
      h += '<div class="section-title"><h2>' + (kind === "month" ? "Monthly" : "Weekly") + '</h2><b>KD ' + kd(x.total) + "</b></div>" +
        '<div class="card flush table-wrap"><table class="table chg-tab"><thead><tr><th>Period</th><th class="num">Opening CBM</th><th class="num">Removed</th><th class="num">Closing CBM</th><th class="num">Rate</th><th class="num">KD</th></tr></thead><tbody>' +
        x.lines.map(function (l) {
          return "<tr><td>" + e(dmy(l.from)) + " – " + e(dmy(l.to)) + (l.days < l.full ? " <small>" + l.days + " days</small>" : "") + '</td><td class="num">' + n3(l.open) + '</td><td class="num out">' + (l.outC ? n3(l.outC) : "") +
            '</td><td class="num">' + n3(l.close) + '</td><td class="num">' + (Math.round(l.rateUsed * 10000) / 10000) + '</td><td class="num"><b>' + kd(l.amount) + "</b></td></tr>";
        }).join("") + "</tbody></table></div>";
    });
    if (!rateIn(cid, "week") && !rateIn(cid, "month")) h += '<div class="card empty"><b>Type the weekly or monthly rate above</b>It is saved for this customer.</div>';
    var list = window.EZSales && window.EZSales.invoicesFor ? window.EZSales.invoicesFor(cid) : [];
    h += '<div class="section-title"><h2>Invoices</h2></div>' + (list.length ? '<div class="card flush list">' + list.map(invCard).join("") + "</div>" : '<div class="card empty"><b>No invoices yet</b></div>');
    return h;
  }

  // ------------------------------------------------------------------ one touch

  function saveRate(cid, patch) {
    var u = A.st.user || {}, data = Object.assign({}, rateOf(cid), patch, { updatedAt: Date.now(), updatedBy: u.name || "" });
    return db().collection("storagerates").doc(cid).set(data).then(function () { C.rates[cid] = data; });
  }
  function make(cid, kind, btn) {
    var c = findCust(cid), mk = C.month || A.monthOf(A.today());
    if (!c || !Array.isArray(C.moves) || !window.EZSales || !window.EZSales.createStorage) return;
    if (!rateIn(cid, kind)) return askRate(cid, kind, btn);
    var x = calcFor(cid, mk, kind), rate = rateIn(cid, kind);
    var lines = x.lines.filter(function (l) { return l.amount > 0; }).map(function (l) {
      return { desc: l.desc + (l.days < l.full ? " (" + l.days + " days)" : ""), qty: round3(l.basisCbm), unit: "CBM", rate: Math.round(l.rateUsed * 10000) / 10000 };
    });
    if (!lines.length) { A.toast("Nothing to charge in " + A.monthLabel(mk) + " – no goods in store"); return; }
    if (btn) btn.disabled = true;
    window.EZSales.createStorage({ customer: c, from: mk + "-01", to: lastDay(mk), lines: lines,
      storage: { mode: kind, rate: rate, basis: "open", open: round3(x.open), close: round3(x.close),
        rows: x.lines.map(function (l) { return { desc: l.desc, open: round3(l.open), inC: round3(l.inC), outC: round3(l.outC), close: round3(l.close), cbm: round3(l.basisCbm), rate: Math.round(l.rateUsed * 10000) / 10000, days: l.days, full: l.full, amount: round3(l.amount) }; }) }
    }).then(function (res) {
      A.toast(res.dup ? res.no + " was already made" : "Invoice " + res.no + " made");
      location.hash = "#/sales/inv/" + res.id;
    }).catch(function (x2) { if (btn) btn.disabled = false; A.toast(A.S.friendly(x2).message || x2.message); });
  }
  function askRate(cid, kind, btn) {
    var c = findCust(cid), k = kind === "month" ? "monthly" : "weekly";
    A.sheet('<h2 style="margin:0 0 6px">' + (kind === "month" ? "Monthly" : "Weekly") + " rate · " + e(c.name) + "</h2>" +
      A.field("rt", "KD per CBM per " + (kind === "month" ? "month" : "week"), "number", "", 'step="any" inputmode="decimal" placeholder="' + (kind === "month" ? "e.g. 4.500" : "e.g. 1.0731") + '"') +
      '<p class="sub" style="margin:0 0 10px">Saved for this customer, so next time it is one touch.</p>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="rt-go">🧾 Make invoice</button></div>', function (box, close) {
      var inp = box.querySelector("#f-rt"); setTimeout(function () { inp.focus(); }, 50);
      box.querySelector("#rt-go").addEventListener("click", function () {
        var v = Number(inp.value);
        if (!(v > 0)) { inp.focus(); return; }
        var patch = {}; patch[k] = v;
        saveRate(cid, patch).then(function () { close(); make(cid, kind, btn); }).catch(function (x) { A.toast(A.S.friendly(x).message); });
      });
    });
  }
  function round3(x) { return Math.round((Number(x) || 0) * 1000) / 1000; }

  // ------------------------------------------------------------------ events

  document.addEventListener("change", function (ev) {
    var f = ev.target.closest && ev.target.closest("#chg-rates");
    if (!f || !A) return;
    var patch = {}; patch[ev.target.name] = Number(ev.target.value) || 0;
    saveRate(f.getAttribute("data-cid"), patch).then(function () { A.toast("Rate saved"); A.route(); }).catch(function (x) { A.toast(A.S.friendly(x).message); });
  });
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-ca]");
    if (!el || !A) return;
    var a = el.getAttribute("data-ca");
    if (a === "mo") { C.month = addMonths(C.month || A.monthOf(A.today()), Number(el.getAttribute("data-v"))); A.route(); }
    else if (a === "make") make(el.getAttribute("data-cid"), el.getAttribute("data-kind"), el);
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
      return mine() ? [{ href: "#/charges", label: "Storage invoices", icon: A.ICON.money || A.ICON.box, note: "🔒 Only you · weekly / monthly, one touch" }] : [];
    },
    subscribe: function (st, add) {
      A = window.EZApp;
      C.rates = {}; C.ratesLoaded = false; C.moves = null; C.calc = {};
      if (!mine()) return;
      add(db().collection("storagerates").onSnapshot(function (s) {
        C.rates = {}; s.docs.forEach(function (d) { C.rates[d.id] = d.data(); }); C.ratesLoaded = true; A.refresh();
      }, function () { C.ratesLoaded = true; A.refresh(); }));
      // new IN / OUT notes change the amounts: read the notes again when the owner comes back to the page
      add(db().collection("whmoves").orderBy("createdAt", "desc").limit(1).onSnapshot(function () { if (Array.isArray(C.moves)) loadMoves(true); }, function () {}));
    }
  });
  window.EZCharges = { canSee: mine };
})();
