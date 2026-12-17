/*
 * 8.9.36 Agent commission (owner: "some customers came through agents – some agents a fixed amount, some by the customer's CBM;
 * calculated automatically every month; adjust / change when needed; records always kept; very confidential – only people I allow,
 * nobody else even sees the option").
 *
 * More → "Agent commission" (#/comm) – shown ONLY to the main EZ Management account and the people he adds on the page's 🔒 Access tab.
 * Nothing about it is on People or anywhere else; for everyone else the data is refused by the rules (commOk()).
 *   commcfg/main      {uids [], names {uid: name}, at, by}                       – who may use it (main EZ Management account writes)
 *   commagents/{id}   {name, phone, note, active, at, by, byUid}
 *   commdeals/{id}    {agentId, customerId, customerName, rates [{from "YYYY-MM", type fixed|cbm|pct, amount, rentType cbm|fixed, rent,
 *                      basis avg|end, note, at, by}], to "YYYY-MM" | "", note, history [{at, by, text}], at, by, byUid}
 *                      – a change of commission adds a rate "from month" (older months keep the old rate)
 *   commmonths/{ym}   {ym, lines [{dealId, agentId, agentName, customerId, customerName, type, amount, rentType, rent, basis, cbm, cbmSet,
 *                      rentKD, calc, adj, adjNote, total}], total, status open|confirmed, paid {agentId: {amount, method, note, at, by}},
 *                      history [...], autoAt, updatedAt, confirmedAt/By}
 * 8.9.37 (owner: "too confusing – simple: fixed a month or a week, or per CBM / per SQM of the month's holding; start from a CBM I give"):
 *   pay types month | week | cbm | sqm (old fixed = month, old pct still worked out); deal startCbm / startSqm / startDate = the customer's
 *   holding on that date; holding at a month's end = start + goods IN − goods OUT after that date (no start typed = the app's own stock).
 *   SQM from the goods lines' L × W. Always the month-end holding (today for this month) – no daily average any more.
 * (older note) CBM of a customer = its stock from the goods notes (all warehouses, moves cancel out): daily average over the month (default) or the
 * month-end CBM. Open months follow the stock by themselves; a finished month is saved automatically; "Confirm" locks a month
 * (only the main EZ Management account reopens it).
 */
(function () {
  "use strict";
  var A = null;
  var C = { ok: false, cfg: null, agents: [], deals: [], months: {}, ym: "", tab: "month", stock: {}, busy: {}, unsub: [], retry: null, sig: {}, autoRan: "" };

  function e(s) { return A.esc(s); }
  function num(x) { return Number(x) || 0; }
  function r3(x) { return Math.round(num(x) * 1000) / 1000; }
  function kd3(x) { return r3(x).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function c3(x) { return r3(x).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function db() { return A.S.db(); }
  function me() { return A.st.user || {}; }
  function ymNow() { return A.today().slice(0, 7); }
  function addYm(ym, n) { var d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2); }
  function monName(ym) { return new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" }); }
  function lastDay(ym) { return ym + "-" + ("0" + new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate()).slice(-2); }
  function addDay(ds) { var d = new Date(ds + "T12:00:00"); d.setDate(d.getDate() + 1); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function isMain() { return !!(A && A.isMainOwner && A.isMainOwner()); }
  function can() {
    A = A || window.EZApp;
    if (!A || !A.st.user) return false;
    if (isMain() && !C.dataOn) { C.ok = true; watchData(); } // EZ Management's details may arrive after the start
    return isMain() || C.ok;
  }
  function custList() { return (window.EZWh && window.EZWh.customers && window.EZWh.customers()) || []; }
  function custName(id) { var c = custList().filter(function (x) { return x.id === id; })[0]; return c ? c.name : ""; }
  function agent(id) { return C.agents.filter(function (a) { return a.id === id; })[0] || null; }
  function hist(text) { return { at: Date.now(), by: me().name || "", byUid: me().uid || "", text: text }; }
  function FV() { return firebase.firestore.FieldValue; }
  function errText(er) { var m = (er && er.message) || String(er || ""); return /permission/i.test(m) ? "Not allowed – the new Firebase rules may not be published yet (tell EZ Management)." : m; }

  var TYPES = { month: "Fixed a month", week: "Fixed a week", cbm: "Per CBM", sqm: "Per SQM", fixed: "Fixed a month", pct: "% of the rent" };
  var NEWT = ["month", "week", "cbm", "sqm"];
  function tyOf(t) { return t === "fixed" ? "month" : t; }
  function r2(x) { return Math.round(num(x) * 100) / 100; }
  function c2(x) { return r2(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function daysIn(ym) { return Number(lastDay(ym).slice(8)); }
  function endOf(ym) { return ym === ymNow() ? A.today() : lastDay(ym); }
  function endLabel(ym) { return ym === ymNow() ? "today" : A.fmtDate(lastDay(ym)); }

  /* ---------- rates ---------- */
  function rates(d) { return (d.rates || []).slice().sort(function (a, b) { return (a.from || "").localeCompare(b.from || ""); }); }
  function rateFor(d, ym) {
    if (d.to && ym > d.to) return null;
    var r = null;
    rates(d).forEach(function (x) { if ((x.from || "") <= ym) r = x; });
    return r;
  }
  function rateText(r) {
    if (!r) return "—";
    var t = tyOf(r.type);
    if (t === "month") return kd3(r.amount) + " KD a month (fixed)";
    if (t === "week") return kd3(r.amount) + " KD a week (fixed)";
    if (t === "cbm") return kd3(r.amount) + " KD per CBM a month";
    if (t === "sqm") return kd3(r.amount) + " KD per SQM a month";
    return num(r.amount) + " % of the rent (" + (r.rentType === "fixed" ? kd3(r.rent) + " KD a month" : kd3(r.rent) + " KD per CBM") + ")";
  }
  /** commission of a month from the rate and the month-end holding */
  function amountOf(r, cbm, sqm, ym) {
    if (!r) return { rentKD: 0, calc: 0 };
    var t = tyOf(r.type);
    if (t === "month") return { rentKD: 0, calc: r3(r.amount) };
    if (t === "week") return { rentKD: 0, calc: r3(num(r.amount) * daysIn(ym || ymNow()) / 7) };
    if (t === "cbm") return { rentKD: 0, calc: r3(num(cbm) * num(r.amount)) };
    if (t === "sqm") return { rentKD: 0, calc: r3(num(sqm) * num(r.amount)) };
    var rent = r.rentType === "fixed" ? num(r.rent) : num(cbm) * num(r.rent);
    return { rentKD: r3(rent), calc: r3(rent * num(r.amount) / 100) };
  }
  function calcText(l) {
    var t = tyOf(l.type), c = l.cbmSet != null ? l.cbmSet : l.cbm, q = l.sqmSet != null ? l.sqmSet : l.sqm;
    if (t === "month") return "Fixed " + kd3(l.amount) + " KD a month";
    if (t === "week") return kd3(l.amount) + " KD a week × " + daysIn(l.ym || C.ym) + " days ÷ 7 = " + kd3(l.calc) + " KD";
    if (t === "cbm") return c3(c) + " CBM × " + kd3(l.amount) + " KD = " + kd3(l.calc) + " KD";
    if (t === "sqm") return c2(q) + " SQM × " + kd3(l.amount) + " KD = " + kd3(l.calc) + " KD";
    return "Rent " + kd3(l.rentKD) + " KD × " + num(l.amount) + " % = " + kd3(l.calc) + " KD";
  }

  /* ---------- customer CBM from the goods notes ---------- */
  function loadCust(cid, force) {
    var s = C.stock[cid];
    if (C.busy[cid] || (!force && s && Date.now() - s.at < 120000)) return;
    if (!window.EZInv || !window.EZInv.stockCust) return;
    C.busy[cid] = true;
    window.EZInv.stockCust(cid).then(function (bs) {
      var ev = [];
      bs.forEach(function (b) {
        var a = num(b.l) * num(b.w) / 1e4; // floor area of one package (m²)
        (b.ev || []).forEach(function (v) { var sg = v.type === "out" || v.type === "mvout" ? -1 : 1; ev.push([v.date || "", sg * num(v.cbm), sg * num(v.qty) * a]); });
      });
      ev.sort(function (a, b) { return a[0].localeCompare(b[0]); });
      C.stock[cid] = { at: Date.now(), ev: ev };
      C.busy[cid] = false;
      A.refresh();
    }).catch(function () { C.busy[cid] = false; C.stock[cid] = C.stock[cid] || { at: Date.now(), ev: [], err: true }; A.refresh(); });
  }
  function hasV(x) { return x != null && x !== ""; }
  /** the customer's holding on a day: the start CBM / SQM typed for the deal + goods IN − OUT after its date (none typed = the app's stock) */
  function holdAt(d, D) {
    var s = C.stock[d.customerId];
    if (!s) return null;
    var sd = d.startDate || "", c = 0, q = 0, c1 = 0, q1 = 0;
    s.ev.forEach(function (x) { if (x[0] > D) return; c += x[1]; q += x[2]; if (sd && x[0] > sd) { c1 += x[1]; q1 += x[2]; } });
    var cbm = hasV(d.startCbm) && sd ? num(d.startCbm) + (D < sd ? 0 : c1) : c;
    var sqm = hasV(d.startSqm) && sd ? num(d.startSqm) + (D < sd ? 0 : q1) : q;
    return { cbm: r3(Math.max(0, cbm)), sqm: r2(Math.max(0, sqm)) };
  }
  function startText(d) {
    if (!d.startDate || (!hasV(d.startCbm) && !hasV(d.startSqm))) return "Start: the app's own stock (goods notes)";
    return "Start " + A.fmtDate(d.startDate) + ": " + [hasV(d.startCbm) ? c3(d.startCbm) + " CBM" : "", hasV(d.startSqm) ? c2(d.startSqm) + " SQM" : ""].filter(Boolean).join(" · ") + " + goods IN − OUT after it";
  }

  /* ---------- a month's lines ---------- */
  function dealsFor(ym) { return C.deals.filter(function (d) { return !!rateFor(d, ym); }); }
  function needStock(ym) { var miss = false; dealsFor(ym).forEach(function (d) { var r = rateFor(d, ym); if (r && !C.stock[d.customerId]) { miss = true; loadCust(d.customerId); } }); return miss; }
  function lineCalc(d, ym, keep) {
    var r = rateFor(d, ym), a = agent(d.agentId) || {};
    var h = holdAt(d, endOf(ym)) || { cbm: 0, sqm: 0 };
    var cset = keep && hasV(keep.cbmSet) ? num(keep.cbmSet) : null, qset = keep && hasV(keep.sqmSet) ? num(keep.sqmSet) : null;
    var am = amountOf(r, cset != null ? cset : h.cbm, qset != null ? qset : h.sqm, ym);
    var adj = keep ? num(keep.adj) : 0;
    return { dealId: d.id, agentId: d.agentId, agentName: a.name || "", customerId: d.customerId, customerName: d.customerName || custName(d.customerId), ym: ym,
      type: tyOf(r.type), amount: num(r.amount), rentType: r.rentType || "", rent: num(r.rent), basis: "end", cbm: h.cbm, sqm: h.sqm, cbmSet: cset, sqmSet: qset,
      rentKD: am.rentKD, calc: am.calc, adj: r3(adj), adjNote: keep ? keep.adjNote || "" : "", total: r3(am.calc + adj) };
  }
  /** {lines, total, doc, live, loading} – confirmed months come from the saved record; open ones are worked out now (saved adjustments kept) */
  function monthData(ym) {
    var doc = C.months[ym] || null;
    if (doc && doc.status === "confirmed") return { ym: ym, doc: doc, lines: doc.lines || [], total: num(doc.total), live: false };
    if (needStock(ym)) return { ym: ym, doc: doc, lines: [], total: 0, loading: true };
    var keep = {};
    ((doc && doc.lines) || []).forEach(function (l) { keep[l.dealId] = l; });
    var lines = dealsFor(ym).map(function (d) { return lineCalc(d, ym, keep[d.id]); });
    lines.sort(function (a, b) { return (a.agentName || "").localeCompare(b.agentName || "") || (a.customerName || "").localeCompare(b.customerName || ""); });
    var total = r3(lines.reduce(function (s, l) { return s + l.total; }, 0));
    return { ym: ym, doc: doc, lines: lines, total: total, live: true };
  }
  function sigOf(m) { return JSON.stringify(m.lines.map(function (l) { return [l.dealId, l.agentName, l.customerName, l.type, l.amount, l.rent, l.cbm, l.sqm, l.cbmSet, l.sqmSet, l.calc, l.adj, l.adjNote]; })); }
  /** keep the saved record of an open month in step (finished months are saved by themselves; this month only once something was saved) */
  function sync(m, force) {
    if (!m.live || m.loading) return Promise.resolve();
    var finished = m.ym < ymNow();
    if (!m.doc && !finished && !force) return Promise.resolve();
    var sg = sigOf(m);
    if (!force && m.doc && C.sig[m.ym] === sg) return Promise.resolve();
    if (!force && m.doc && sigOf({ lines: m.doc.lines || [] }) === sg) { C.sig[m.ym] = sg; return Promise.resolve(); }
    C.sig[m.ym] = sg;
    var data = { ym: m.ym, lines: m.lines, total: m.total, status: "open", updatedAt: Date.now() };
    if (!m.doc) { data.autoAt = Date.now(); data.paid = {}; data.history = [hist(finished ? "Worked out by the app at the end of the month" : "Saved")]; }
    return db().collection("commmonths").doc(m.ym).set(data, { merge: true }).catch(function () { C.sig[m.ym] = ""; });
  }
  /** every finished month since the first deal: worked out and kept (last 24 months) */
  function autoRun() {
    if (!can() || !C.loaded) return;
    var first = "";
    C.deals.forEach(function (d) { rates(d).forEach(function (r) { if (r.from && (!first || r.from < first)) first = r.from; }); });
    if (!first) return;
    var stop = ymNow(), from = addYm(stop, -24);
    if (first < from) first = from;
    for (var ym = first; ym <= stop; ym = addYm(ym, 1)) {
      var m = monthData(ym);
      if (!m.loading) sync(m);
    }
  }

  /* ---------- data ---------- */
  function unsubAll() { C.unsub.forEach(function (f) { try { f(); } catch (x) {} }); C.unsub = []; C.dataOn = false; }
  function watchData() {
    unsubAll();
    C.dataOn = true;
    var n = 0, done = function () { if (++n >= 3) { C.loaded = true; setTimeout(autoRun, 1500); } A.refresh(); }, f = [true, true, true];
    function w(col, set, i) {
      C.unsub.push(db().collection(col).onSnapshot(function (s) {
        set(s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }));
        if (f[i]) { f[i] = false; done(); } else { A.refresh(); if (C.loaded) setTimeout(autoRun, 800); }
      }, function () { if (f[i]) { f[i] = false; done(); } }));
    }
    w("commagents", function (l) { C.agents = l.sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); }); }, 0);
    w("commdeals", function (l) { C.deals = l; }, 1);
    w("commmonths", function (l) { var m = {}; l.forEach(function (x) { m[x.id] = x; }); C.months = m; }, 2);
  }
  function start() {
    A = window.EZApp;
    var u = me();
    if (!u.uid || u.pending || u.active === false) return;
    clearTimeout(C.retry);
    var off = db().collection("commcfg").doc("main").onSnapshot(function (s) {
      C.cfg = s.exists ? s.data() : { uids: [] };
      var was = C.ok;
      C.ok = isMain() || (C.cfg.uids || []).indexOf(u.uid) >= 0;
      if (C.ok && !C.dataOn) watchData();
      if (!C.ok && was) { unsubAll(); C.loaded = false; }
      A.refresh();
    }, function () {
      // not allowed (yet): look again every 2 minutes, so a newly allowed person gets it without reopening the app
      var was = C.ok;
      if (isMain()) { C.cfg = { uids: [] }; return; }
      C.ok = false; C.cfg = null; unsubAll(); C.loaded = false;
      if (was) A.refresh();
      C.retry = setTimeout(start, 120000);
    });
    C.unsubCfg = off;
  }

  /* ---------- views ---------- */
  function hero(m) {
    var agents = {}, paid = 0;
    m.lines.forEach(function (l) { agents[l.agentId] = 1; });
    var p = (m.doc && m.doc.paid) || {};
    Object.keys(p).forEach(function (k) { paid += num(p[k].amount); });
    var st = m.doc && m.doc.status === "confirmed" ? "🔒 Confirmed" : m.ym === ymNow() ? "⏱ This month so far – updates by itself" : m.ym > ymNow() ? "Coming month (estimate)" : "Worked out by the app – open";
    return '<div class="cm-hero"><div class="cm-h1"><span>🔒 Agent commission</span><em>Only you' + (isMain() ? "" : " and EZ Management") + "</em></div>" +
      '<div class="cm-mon"><button class="cm-nav" data-cm="prev" aria-label="Previous month">‹</button><b>' + e(monName(m.ym)) + '</b><button class="cm-nav" data-cm="next" aria-label="Next month">›</button></div>' +
      '<div class="cm-big">' + kd3(m.total) + " <small>KD</small></div><div class=\"cm-st\">" + st + "</div>" +
      '<div class="cm-k"><div><small>Agents</small><b>' + Object.keys(agents).length + '</b></div><div><small>Customers</small><b>' + m.lines.length + '</b></div><div><small>Paid</small><b>' + kd3(paid) + '</b></div><div><small>To pay</small><b>' + kd3(Math.max(0, m.total - paid)) + "</b></div></div></div>";
  }
  function tabs() {
    var t = [["month", "📅 Month"], ["agents", "👥 Customers & agents"], ["hist", "🗂 All months"]];
    if (isMain()) t.push(["access", "🔒 Access"]);
    return '<div class="chips cm-tabs">' + t.map(function (x) { return '<button class="chip' + (C.tab === x[0] ? " on" : "") + '" data-cm="tab" data-v="' + x[0] + '">' + x[1] + "</button>"; }).join("") + "</div>";
  }
  function holdChips(l) {
    var c = l.cbmSet != null ? l.cbmSet : l.cbm, q = l.sqmSet != null ? l.sqmSet : l.sqm;
    return '<div class="cm-hold"><span>📦 <b>' + c3(c) + "</b> CBM" + (l.cbmSet != null ? " (typed)" : "") + '</span><span>⬛ <b>' + c2(q) + "</b> SQM" + (l.sqmSet != null ? " (typed)" : "") + "</span><em>held on " + e(endLabel(l.ym || C.ym)) + "</em></div>";
  }
  function viewMonth(m) {
    var add = '<div class="row cm-acts"><button class="btn small primary" data-cm="deal">+ Add customer commission</button></div>';
    if (m.loading) return '<div class="card empty"><b>Working out the holding from the goods notes…</b></div>';
    if (!m.lines.length) return '<div class="card empty"><b>No commission in ' + e(monName(m.ym)) + "</b>Tap “+ Add customer commission”: choose the customer, the agent, how the agent is paid and the customer’s starting CBM.</div>" + add;
    var locked = m.doc && m.doc.status === "confirmed", by = {}, order = [];
    m.lines.forEach(function (l) { if (!by[l.agentId]) { by[l.agentId] = []; order.push(l.agentId); } by[l.agentId].push(l); });
    var p = (m.doc && m.doc.paid) || {};
    var h = order.map(function (aid) {
      var ls = by[aid], tot = r3(ls.reduce(function (s, l) { return s + l.total; }, 0)), pd = p[aid], a = agent(aid) || {};
      return '<div class="card cm-ag"><div class="cm-ag-h"><div><b>🤝 ' + e(ls[0].agentName || a.name || "Agent") + "</b>" + (a.phone ? "<span>" + e(a.phone) + "</span>" : "") + '</div><div class="cm-ag-t">' + kd3(tot) + " <small>KD</small></div></div>" +
        ls.map(function (l) {
          return '<div class="cm-ln"><div class="cm-ln1"><b>' + e(l.customerName || "Customer") + "</b><em>" + kd3(l.total) + " KD</em></div>" +
            '<div class="cm-ty-pill">' + e(TYPES[l.type] || l.type) + "</div>" + holdChips(Object.assign({ ym: m.ym }, l)) +
            '<div class="cm-ln2">' + e(calcText(Object.assign({ ym: m.ym }, l))) + "</div>" +
            (l.adj ? '<div class="cm-adj">' + (l.adj > 0 ? "+ " : "− ") + kd3(Math.abs(l.adj)) + " KD adjustment" + (l.adjNote ? " · " + e(l.adjNote) : "") + "</div>" : "") +
            '<div class="row cm-lnb">' + (!locked && m.ym <= ymNow() ? '<button class="link" data-cm="adj" data-v="' + e(l.dealId) + '">✏️ Adjust</button>' : "") +
            '<button class="link" data-cm="holding" data-v="' + e(l.dealId) + '">📈 Monthly holding</button></div></div>';
        }).join("") +
        '<div class="cm-ag-f">' + (pd ? '<span class="status good">✅ Paid ' + kd3(pd.amount) + " KD · " + e(A.fmtDate(A.dateOf(pd.at))) + (pd.method ? " · " + e(pd.method) : "") + "</span>" + (isMain() || !locked ? '<button class="link" data-cm="unpay" data-v="' + e(aid) + '">Undo</button>' : "")
          : m.ym <= ymNow() ? '<button class="btn small good" data-cm="pay" data-v="' + e(aid) + '">💵 Mark paid</button>' : "") + "</div></div>";
    }).join("");
    var acts = '<div class="row cm-acts">' +
      (!locked && m.ym < ymNow() ? '<button class="btn small primary" data-cm="confirm">✅ Confirm ' + e(monName(m.ym)) + "</button>" : "") +
      (locked && isMain() ? '<button class="btn small" data-cm="reopen">↩ Reopen</button>' : "") +
      '<button class="btn small" data-cm="pdf">⬇ PDF</button>' + (A.canShare() ? '<button class="btn small" data-cm="share">↗ Share</button>' : "") +
      '<button class="btn small" data-cm="xls">⬇ Excel</button><button class="btn small" data-cm="reload">↻ Recalculate</button></div>';
    var note = locked ? '<p class="sub cm-note">🔒 Confirmed ' + e(A.fmtDate(A.dateOf(m.doc.confirmedAt))) + " by " + e(m.doc.confirmedBy || "") + " – kept as it is." + (isMain() ? " Reopen to change it." : "") + "</p>"
      : '<p class="sub cm-note">Holding = the starting CBM / SQM you gave + goods IN − goods OUT up to the month end (all warehouses). It follows the goods notes by itself until you confirm the month.</p>';
    var hh = (m.doc && m.doc.history) || [];
    var log = hh.length ? '<details class="card cm-log"><summary>🗂 Record of changes (' + hh.length + ")</summary>" + hh.slice().reverse().map(function (x) { return "<div><b>" + e(A.fmtDate(A.dateOf(x.at))) + "</b> · " + e(x.by || "") + " – " + e(x.text || "") + "</div>"; }).join("") + "</details>" : "";
    return h + acts + add + note + log;
  }
  function viewAgents() {
    var h = '<div class="row cm-acts"><button class="btn small primary" data-cm="deal">+ Add customer commission</button><button class="btn small" data-cm="agent">+ Add agent</button></div>';
    if (!C.agents.length) return h + '<div class="card empty"><b>Nothing yet</b>Tap “+ Add customer commission” – you can type a new agent’s name there.</div>';
    return h + C.agents.map(function (a) {
      var ds = C.deals.filter(function (d) { return d.agentId === a.id; });
      return '<div class="card cm-ag' + (a.active === false ? " off" : "") + '"><div class="cm-ag-h"><div><b>🤝 ' + e(a.name) + "</b><span>" + e([a.phone, a.note].filter(Boolean).join(" · ")) + '</span></div><button class="link" data-cm="agent" data-v="' + e(a.id) + '">Edit</button></div>' +
        (ds.length ? ds.map(function (d) {
          var r = rateFor(d, ymNow()), rs = rates(d), ended = d.to && d.to < ymNow(), hn = holdAt(d, A.today());
          return '<div class="cm-ln"><div class="cm-ln1"><b>' + e(d.customerName || custName(d.customerId)) + "</b>" + (ended ? '<span class="status muted">Ended ' + e(monName(d.to)) + "</span>" : "<em>" + e(r ? rateText(r) : "") + "</em>") + "</div>" +
            (!r && rs.length && !ended ? '<div class="cm-ln2">Starts ' + e(monName(rs[0].from)) + " · " + e(rateText(rs[0])) + "</div>" : "") +
            (hn ? '<div class="cm-hold"><span>📦 <b>' + c3(hn.cbm) + '</b> CBM</span><span>⬛ <b>' + c2(hn.sqm) + "</b> SQM</span><em>holding today</em></div>" : "") +
            '<div class="cm-rates">' + e(startText(d)) + (rs.length > 1 ? "<br>" + rs.map(function (x) { return "From " + e(monName(x.from)) + ": " + e(rateText(x)); }).join("<br>") : "<br>Paid from " + e(monName((rs[0] || {}).from || ymNow()))) + "</div>" +
            '<div class="row cm-dbtn"><button class="btn small" data-cm="holding" data-v="' + e(d.id) + '">📈 Monthly holding</button><button class="btn small" data-cm="change" data-v="' + e(d.id) + '">✏️ Change</button>' + (!ended ? '<button class="btn small" data-cm="end" data-v="' + e(d.id) + '">⏹ End</button>' : '<button class="btn small" data-cm="unend" data-v="' + e(d.id) + '">▶ Start again</button>') +
            ((d.history || []).length ? '<button class="link" data-cm="dhist" data-v="' + e(d.id) + '">Record</button>' : "") + "</div></div>";
        }).join("") : '<p class="sub" style="margin:8px 0">No customers yet.</p>') +
        '<div class="cm-ag-f"><button class="btn small primary" data-cm="deal" data-v="' + e(a.id) + '">+ Add customer</button></div></div>';
    }).join("");
  }
  function viewHist() {
    var list = Object.keys(C.months).sort().reverse();
    if (list.indexOf(ymNow()) < 0) list.unshift(ymNow());
    var rows = list.map(function (ym) {
      var m = monthData(ym), paid = 0, p = (m.doc && m.doc.paid) || {};
      Object.keys(p).forEach(function (k) { paid += num(p[k].amount); });
      return '<tr data-cm-ym="' + ym + '"><td><b>' + e(monName(ym)) + "</b></td><td class=\"r\">" + (m.loading ? "…" : kd3(m.total)) + '</td><td class="r">' + kd3(paid) + "</td><td>" + (m.doc && m.doc.status === "confirmed" ? "🔒 Confirmed" : ym === ymNow() ? "⏱ So far" : "Open") + "</td></tr>";
    }).join("");
    return '<div class="card flush table-wrap"><table class="cm-tbl"><thead><tr><th>Month</th><th class="r">Commission KD</th><th class="r">Paid KD</th><th>Status</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
      '<div class="row cm-acts"><button class="btn small" data-cm="xlsall">⬇ Excel – all months</button></div><p class="sub cm-note">Tap a month to open it.</p>';
  }
  function viewAccess() {
    var cf = C.cfg || {}, uids = cf.uids || [], names = cf.names || {};
    return '<div class="card"><h3 style="margin:0 0 6px">🔒 Who can see Agent commission</h3><p class="sub" style="margin:0 0 10px">Only you, and the people you add here. Nobody else sees the option anywhere in the app, and the data is locked for them.</p>' +
      (uids.length ? uids.map(function (u) { return '<div class="cm-acc"><span>👤 ' + e(names[u] || u) + '</span><button class="btn small bad" data-cm="accdel" data-v="' + e(u) + '">Remove</button></div>'; }).join("") : '<p class="sub">Only you for now.</p>') +
      '<button class="btn small primary" data-cm="accadd" style="margin-top:10px">+ Allow a person</button></div>';
  }
  function view() {
    if (!can()) return '<div class="card empty"><b>Not available</b></div>';
    if (!C.ym) C.ym = ymNow();
    if (!C.loaded) return '<div class="card empty"><b>Loading…</b></div>';
    var m = monthData(C.ym);
    if (!m.loading && m.live) sync(m);
    var body = C.tab === "agents" ? viewAgents() : C.tab === "hist" ? viewHist() : C.tab === "access" && isMain() ? viewAccess() : viewMonth(m);
    return '<div class="cm">' + hero(m) + tabs() + body + "</div>";
  }

  /* ---------- sheets ---------- */
  function agentSheet(id) {
    var a = id ? agent(id) || {} : {};
    A.sheet("<h2>" + (id ? "Edit agent" : "New agent") + '</h2><div class="stack"><div class="field"><label>Agent name</label><input id="cm-an" value="' + e(a.name || "") + '"></div>' +
      '<div class="field"><label>Mobile (optional)</label><input id="cm-ap" inputmode="tel" value="' + e(a.phone || "") + '"></div>' +
      '<div class="field"><label>Note (optional)</label><input id="cm-ao" value="' + e(a.note || "") + '"></div>' +
      (id ? '<label class="fuel-tog"><input type="checkbox" id="cm-aa"' + (a.active !== false ? " checked" : "") + "> Active</label>" : "") +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="cm-ago">Save</button></div></div>', function (el, close) {
      el.querySelector("#cm-ago").onclick = function () {
        var n = el.querySelector("#cm-an").value.trim();
        if (!n) { A.toast("Type the agent's name"); return; }
        var d = { name: n, phone: el.querySelector("#cm-ap").value.trim(), note: el.querySelector("#cm-ao").value.trim(), active: id ? el.querySelector("#cm-aa").checked : true, updatedAt: Date.now() };
        if (!id) { d.at = Date.now(); d.by = me().name || ""; d.byUid = me().uid; }
        (id ? db().collection("commagents").doc(id).update(d) : db().collection("commagents").add(d)).then(function () { close(); A.toast("Agent saved"); }).catch(function (er) { A.toast(errText(er)); });
      };
    });
  }
  var AMT_LBL = { month: "KD a month", week: "KD a week", cbm: "KD per CBM (a month)", sqm: "KD per SQM (a month)", pct: "Percent of the rent (%)" };
  /** the simple form: [customer + agent], how paid, amount, starting CBM / SQM + date, from month, live preview */
  function rateForm(r, deal, aid) {
    r = r || { type: "cbm", from: ymNow() };
    var t0 = tyOf(r.type);
    if (NEWT.indexOf(t0) < 0) t0 = "cbm";
    var months = [];
    for (var i = -24; i <= 3; i++) months.push(addYm(ymNow(), i));
    var h = "";
    if (!deal) {
      var custs = custList().filter(function (c) { return c.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
      var used = C.deals.map(function (d) { return d.customerId; });
      h += '<div class="field"><label>1 · Customer</label><select id="cm-cu"><option value="">Choose…</option>' + custs.filter(function (c) { return used.indexOf(c.id) < 0; }).map(function (c) { return '<option value="' + e(c.id) + '">' + e(c.name) + "</option>"; }).join("") + "</select></div>" +
        '<div class="field"><label>2 · Agent who brought them</label><select id="cm-ag" data-nosearch><option value="">Choose…</option>' + C.agents.filter(function (a) { return a.active !== false; }).map(function (a) { return '<option value="' + e(a.id) + '"' + (a.id === aid ? " selected" : "") + ">" + e(a.name) + "</option>"; }).join("") +
        '<option value="_new"' + (!C.agents.length ? " selected" : "") + '>＋ New agent…</option></select><input id="cm-agn" placeholder="New agent\'s name" style="margin-top:6px"' + (C.agents.length ? " hidden" : "") + "></div>";
    }
    var sd = deal || {};
    h += '<div class="field"><label>' + (deal ? "" : "3 · ") + 'How is the agent paid?</label><div class="chips cm-ty">' + NEWT.map(function (k) { return '<button type="button" class="chip' + (t0 === k ? " on" : "") + '" data-ty="' + k + '">' + TYPES[k] + "</button>"; }).join("") + "</div></div>" +
      '<div class="field"><label id="cm-aml">' + AMT_LBL[t0] + '</label><input id="cm-am" type="number" step="0.001" min="0" inputmode="decimal" value="' + (r.amount != null ? e(r.amount) : "") + '"></div>' +
      '<div class="card cm-start"><b>' + (deal ? "" : "4 · ") + "Customer's starting volume</b><p class=\"sub\">What the customer holds on the date below. After it the app adds goods IN and takes off goods OUT by itself. Leave empty to use the app’s own stock.</p>" +
      '<div class="cm-g3"><div class="field"><label>CBM</label><input id="cm-sc" type="number" step="0.001" min="0" inputmode="decimal" value="' + (hasV(sd.startCbm) ? e(sd.startCbm) : "") + '"></div>' +
      '<div class="field"><label>SQM</label><input id="cm-ss" type="number" step="0.01" min="0" inputmode="decimal" value="' + (hasV(sd.startSqm) ? e(sd.startSqm) : "") + '"></div>' +
      '<div class="field"><label>As on</label><input id="cm-sd" type="date" value="' + e(sd.startDate || A.today()) + '"></div></div><div class="cm-now sub"></div></div>' +
      '<div class="field"><label>' + (deal ? "Paid from month" : "5 · Paid from month") + '</label><select id="cm-fm" data-nosearch>' + months.map(function (x) { return '<option value="' + x + '"' + (x === (r.from || ymNow()) ? " selected" : "") + ">" + monName(x) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label>Note (optional)</label><input id="cm-nt" placeholder="e.g. agreed by phone" value=""></div><div class="cm-prev"></div>';
    return h;
  }
  function wireRate(el, cidFn, deal) {
    var st = { type: (el.querySelector(".cm-ty .on") || {}).getAttribute("data-ty") };
    function startOf() {
      var c = el.querySelector("#cm-sc").value, q = el.querySelector("#cm-ss").value, d = el.querySelector("#cm-sd").value;
      return { startCbm: c === "" ? "" : r3(c), startSqm: q === "" ? "" : r2(q), startDate: c === "" && q === "" ? "" : d || A.today() };
    }
    function read() { var am = el.querySelector("#cm-am").value; if (am === "") return null; return { type: st.type, amount: num(am) }; }
    function prev() {
      var cid = cidFn(), box = el.querySelector(".cm-prev"), now = el.querySelector(".cm-now");
      if (!cid) { box.innerHTML = ""; now.textContent = ""; return; }
      if (!C.stock[cid]) { loadCust(cid); now.textContent = "Reading the goods notes…"; setTimeout(prev, 1200); return; }
      var app = holdAt({ customerId: cid }, A.today());
      now.innerHTML = "The app has now: <b>" + c3(app.cbm) + " CBM · " + c2(app.sqm) + " SQM</b> (from the goods notes)";
      var r = read();
      if (!r) { box.innerHTML = ""; return; }
      var hd = holdAt(Object.assign({ customerId: cid }, startOf()), endOf(ymNow())), am = amountOf(r, hd.cbm, hd.sqm, ymNow());
      box.innerHTML = '<div class="cm-pv"><span>' + e(monName(ymNow())) + ": holding <b>" + c3(hd.cbm) + " CBM · " + c2(hd.sqm) + " SQM</b></span><b class=\"cm-pv-k\">" + kd3(am.calc) + " KD</b><small>" + e(calcText({ type: r.type, amount: r.amount, cbm: hd.cbm, sqm: hd.sqm, calc: am.calc, ym: ymNow() })) + "</small></div>";
    }
    el.addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-ty]");
      if (!b) return;
      Array.prototype.forEach.call(b.parentNode.children, function (x) { x.classList.toggle("on", x === b); });
      st.type = b.getAttribute("data-ty");
      el.querySelector("#cm-aml").textContent = AMT_LBL[st.type];
      prev();
    });
    var ag = el.querySelector("#cm-ag");
    if (ag) ag.addEventListener("change", function () { el.querySelector("#cm-agn").hidden = ag.value !== "_new"; if (ag.value === "_new") el.querySelector("#cm-agn").focus(); });
    el.addEventListener("input", prev);
    el.addEventListener("change", prev);
    prev();
    return function () {
      var r = read();
      if (!r) { A.toast("Type the amount"); return null; }
      var so = startOf();
      if (so.startDate && so.startDate > A.today()) { A.toast("The “as on” date can't be in the future"); return null; }
      r.from = el.querySelector("#cm-fm").value; r.note = el.querySelector("#cm-nt").value.trim(); r.at = Date.now(); r.by = me().name || "";
      return { rate: r, start: so };
    };
  }
  function dealSheet(aid) {
    A.sheet('<h2>Add customer commission</h2><div class="stack">' + rateForm(null, null, aid) +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="cm-dgo">Save</button></div></div>', function (el, close) {
      var get = wireRate(el, function () { return el.querySelector("#cm-cu").value; });
      el.querySelector("#cm-dgo").onclick = function () {
        var cid = el.querySelector("#cm-cu").value, ag = el.querySelector("#cm-ag").value, agn = el.querySelector("#cm-agn").value.trim();
        if (!cid) { A.toast("Choose the customer"); return; }
        if (!ag || (ag === "_new" && !agn)) { A.toast(ag === "_new" ? "Type the new agent's name" : "Choose the agent"); return; }
        var x = get(); if (!x) return;
        var btn = this; btn.disabled = true;
        var pa = ag === "_new" ? db().collection("commagents").add({ name: agn, phone: "", note: "", active: true, at: Date.now(), by: me().name || "", byUid: me().uid, updatedAt: Date.now() }).then(function (ref) { return ref.id; }) : Promise.resolve(ag);
        pa.then(function (aidN) {
          var d = Object.assign({ agentId: aidN, customerId: cid, customerName: custName(cid), rates: [x.rate], to: "", note: x.rate.note, at: Date.now(), by: me().name || "", byUid: me().uid,
            history: [hist("Added: " + rateText(x.rate) + " from " + monName(x.rate.from) + " · " + startText(Object.assign({ customerId: cid }, x.start)))] }, x.start);
          return db().collection("commdeals").add(d);
        }).then(function () { close(); A.toast("Customer commission added"); C.sig = {}; C.tab = "month"; A.refresh(); }).catch(function (er) { btn.disabled = false; A.toast(errText(er)); });
      };
    });
  }
  function changeSheet(id) {
    var d = C.deals.filter(function (x) { return x.id === id; })[0]; if (!d) return;
    var cur = rateFor(d, ymNow()) || rates(d).slice(-1)[0] || {};
    var r0 = Object.assign({}, cur, { from: ymNow() });
    A.sheet('<h2>Change commission</h2><p class="sub" style="margin:-4px 0 10px"><b>' + e(d.customerName || custName(d.customerId)) + "</b> · now: " + e(rateText(cur)) + '</p><div class="stack">' + rateForm(r0, d) +
      '<p class="sub" style="margin:0;font-size:12.5px">Months before “Paid from month” keep the old commission. Confirmed months never change.</p>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="cm-cgo">Save change</button></div></div>', function (el, close) {
      var get = wireRate(el, function () { return d.customerId; });
      el.querySelector("#cm-cgo").onclick = function () {
        var x = get(); if (!x) return;
        var r = x.rate, same = tyOf(cur.type) === r.type && num(cur.amount) === r.amount;
        var rs = same ? rates(d) : rates(d).filter(function (y) { return y.from !== r.from; }).concat([r]);
        var stCh = String(d.startCbm == null ? "" : d.startCbm) !== String(x.start.startCbm) || String(d.startSqm == null ? "" : d.startSqm) !== String(x.start.startSqm) || (d.startDate || "") !== x.start.startDate;
        var txt = (same ? "" : "Changed from " + monName(r.from) + ": " + rateText(r)) + (stCh ? (same ? "" : " · ") + startText(Object.assign({}, d, x.start)) : "") + (r.note ? " (" + r.note + ")" : "");
        if (!txt) { close(); return; }
        db().collection("commdeals").doc(id).update(Object.assign({ rates: rs, updatedAt: Date.now(), history: FV().arrayUnion(hist(txt)) }, x.start))
          .then(function () { close(); A.toast("Saved"); C.sig = {}; }).catch(function (er) { A.toast(errText(er)); });
      };
    });
  }
  /** 📈 the customer's month-end holding and commission, last 12 months */
  function holdingSheet(id) {
    var d = C.deals.filter(function (x) { return x.id === id; })[0]; if (!d) return;
    if (!C.stock[d.customerId]) { loadCust(d.customerId); A.toast("Reading the goods notes…"); setTimeout(function () { if (C.stock[d.customerId]) holdingSheet(id); }, 1500); return; }
    var rows = [], first = ((rates(d)[0] || {}).from || ymNow());
    if (d.startDate && d.startDate.slice(0, 7) < first) first = d.startDate.slice(0, 7);
    for (var i = 0; i < 12; i++) {
      if (addYm(ymNow(), -i) < first) break;
      var ym = addYm(ymNow(), -i), r = rateFor(d, ym), m = C.months[ym], sv = m && m.status === "confirmed" ? (m.lines || []).filter(function (l) { return l.dealId === id; })[0] : null;
      var hd = holdAt(d, endOf(ym)), l = sv || (r ? lineCalc(d, ym, m && (m.lines || []).filter(function (x) { return x.dealId === id; })[0]) : null);
      rows.push('<tr><td><b>' + e(monName(ym)) + "</b>" + (ym === ymNow() ? " <small>(so far)</small>" : "") + '</td><td class="r">' + c3(l && l.cbmSet != null ? l.cbmSet : sv ? sv.cbm : hd.cbm) + '</td><td class="r">' + c2(l && l.sqmSet != null ? l.sqmSet : sv && sv.sqm != null ? sv.sqm : hd.sqm) + '</td><td class="r">' + (l ? "<b>" + kd3(l.total) + "</b>" + (sv ? " 🔒" : "") : "—") + "</td></tr>");
    }
    A.sheet("<h2>📈 " + e(d.customerName || custName(d.customerId)) + '</h2><p class="sub" style="margin:-4px 0 8px">Agent: <b>' + e((agent(d.agentId) || {}).name || "") + "</b> · " + e(rateText(rateFor(d, ymNow()) || rates(d).slice(-1)[0])) + "<br>" + e(startText(d)) + "</p>" +
      '<div class="table-wrap"><table class="cm-tbl"><thead><tr><th>Month (held at month end)</th><th class="r">CBM</th><th class="r">SQM</th><th class="r">Commission KD</th></tr></thead><tbody>' + rows.join("") + "</tbody></table></div>" +
      '<div class="btn-row"><button class="btn" data-close>Close</button></div>');
  }
  function endSheet(id, again) {
    var d = C.deals.filter(function (x) { return x.id === id; })[0]; if (!d) return;
    if (again) {
      db().collection("commdeals").doc(id).update({ to: "", history: FV().arrayUnion(hist("Started again")) }).then(function () { A.toast("Started again"); C.sig = {}; }).catch(function (er) { A.toast(errText(er)); });
      return;
    }
    var months = []; for (var i = -12; i <= 3; i++) months.push(addYm(ymNow(), i));
    A.sheet('<h2>End commission</h2><p class="sub" style="margin:-4px 0 10px"><b>' + e(d.customerName) + '</b></p><div class="stack"><div class="field"><label>Last month to pay</label><select id="cm-to" data-nosearch>' +
      months.map(function (x) { return '<option value="' + x + '"' + (x === ymNow() ? " selected" : "") + ">" + monName(x) + "</option>"; }).join("") + '</select></div><div class="field"><label>Reason (optional)</label><input id="cm-tr"></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn bad" id="cm-tgo">End</button></div></div>', function (el, close) {
      el.querySelector("#cm-tgo").onclick = function () {
        var to = el.querySelector("#cm-to").value, why = el.querySelector("#cm-tr").value.trim();
        db().collection("commdeals").doc(id).update({ to: to, history: FV().arrayUnion(hist("Ended after " + monName(to) + (why ? " – " + why : ""))) })
          .then(function () { close(); A.toast("Ended after " + monName(to)); C.sig = {}; }).catch(function (er) { A.toast(errText(er)); });
      };
    });
  }
  function adjSheet(dealId) {
    var m = monthData(C.ym), l = m.lines.filter(function (x) { return x.dealId === dealId; })[0]; if (!l) return;
    A.sheet('<h2>Adjust commission</h2><p class="sub" style="margin:-4px 0 10px"><b>' + e(l.customerName) + "</b> · " + e(l.agentName) + " · " + e(monName(C.ym)) + "</p>" +
      '<div class="stack">' + (l.type === "cbm" ? '<div class="field"><label>CBM to use (empty = from the goods notes: ' + c3(l.cbm) + ')</label><input id="cm-xc" type="number" step="0.001" min="0" inputmode="decimal" value="' + (l.cbmSet != null ? e(l.cbmSet) : "") + '"></div>' : "") +
      (l.type === "sqm" ? '<div class="field"><label>SQM to use (empty = from the goods notes: ' + c2(l.sqm) + ')</label><input id="cm-xq" type="number" step="0.01" min="0" inputmode="decimal" value="' + (l.sqmSet != null ? e(l.sqmSet) : "") + '"></div>' : "") +
      '<div class="field"><label>Add or take off (KD, use − to take off)</label><input id="cm-xa" type="number" step="0.001" inputmode="decimal" value="' + (l.adj ? e(l.adj) : "") + '"></div>' +
      '<div class="field"><label>Reason</label><input id="cm-xn" value="' + e(l.adjNote || "") + '" placeholder="e.g. agreed extra for November"></div><div class="cm-prev sub"></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="cm-xgo">Save</button></div></div>', function (el, close) {
      function vals() { var c = el.querySelector("#cm-xc"), q = el.querySelector("#cm-xq"); return { cbmSet: c && c.value !== "" ? num(c.value) : null, sqmSet: q && q.value !== "" ? num(q.value) : null, adj: num(el.querySelector("#cm-xa").value), adjNote: el.querySelector("#cm-xn").value.trim() }; }
      function prev() { var v = vals(), d = C.deals.filter(function (x) { return x.id === dealId; })[0]; if (!d) return; var n = lineCalc(d, C.ym, v); el.querySelector(".cm-prev").innerHTML = "New total: <b>" + kd3(n.total) + " KD</b> (was " + kd3(l.total) + ")"; }
      el.addEventListener("input", prev); prev();
      el.querySelector("#cm-xgo").onclick = function () {
        var v = vals();
        if ((v.adj || v.cbmSet != null || v.sqmSet != null) && !v.adjNote) { A.toast("Write the reason"); return; }
        var d = C.deals.filter(function (x) { return x.id === dealId; })[0]; if (!d) return;
        var keep = {}; m.lines.forEach(function (x) { keep[x.dealId] = x; }); keep[dealId] = Object.assign({}, l, v);
        var lines = dealsFor(C.ym).map(function (dd) { return lineCalc(dd, C.ym, keep[dd.id]); });
        var total = r3(lines.reduce(function (s, x) { return s + x.total; }, 0)), n = lineCalc(d, C.ym, v);
        var txt = l.customerName + ": " + (v.cbmSet != null ? "CBM " + c3(v.cbmSet) + ", " : "") + (v.sqmSet != null ? "SQM " + c2(v.sqmSet) + ", " : "") + (v.adj ? (v.adj > 0 ? "+" : "") + kd3(v.adj) + " KD, " : "") + "total " + kd3(l.total) + " → " + kd3(n.total) + " KD" + (v.adjNote ? " (" + v.adjNote + ")" : "");
        var data = { ym: C.ym, lines: lines, total: total, status: "open", updatedAt: Date.now(), history: FV().arrayUnion(hist(txt)) };
        if (!m.doc) { data.paid = {}; data.autoAt = Date.now(); }
        C.sig[C.ym] = "";
        db().collection("commmonths").doc(C.ym).set(data, { merge: true }).then(function () { close(); A.toast("Saved"); }).catch(function (er) { A.toast(errText(er)); });
      };
    });
  }
  function paySheet(aid) {
    var m = monthData(C.ym), ls = m.lines.filter(function (l) { return l.agentId === aid; }), tot = r3(ls.reduce(function (s, l) { return s + l.total; }, 0)), a = agent(aid) || {};
    A.sheet('<h2>💵 Commission paid</h2><p class="sub" style="margin:-4px 0 10px"><b>' + e(a.name || ls[0].agentName) + "</b> · " + e(monName(C.ym)) + '</p><div class="stack">' +
      '<div class="field"><label>Amount paid (KD)</label><input id="cm-pa" type="number" step="0.001" min="0" inputmode="decimal" value="' + tot.toFixed(3) + '"></div>' +
      '<div class="field"><label>How</label><div class="chips cm-pm">' + ["Cash", "Bank transfer", "Cheque", "WAMD"].map(function (x, i) { return '<button type="button" class="chip' + (i === 0 ? " on" : "") + '" data-pm="' + x + '">' + x + "</button>"; }).join("") + "</div></div>" +
      '<div class="field"><label>Note (optional)</label><input id="cm-pn"></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn good" id="cm-pgo">Save</button></div></div>', function (el, close) {
      el.addEventListener("click", function (ev) { var b = ev.target.closest("[data-pm]"); if (!b) return; Array.prototype.forEach.call(b.parentNode.children, function (x) { x.classList.toggle("on", x === b); }); });
      el.querySelector("#cm-pgo").onclick = function () {
        var amt = num(el.querySelector("#cm-pa").value), how = (el.querySelector(".cm-pm .on") || {}).getAttribute("data-pm") || "";
        var p = {}; p[aid] = { amount: r3(amt), method: how, note: el.querySelector("#cm-pn").value.trim(), at: Date.now(), by: me().name || "", byUid: me().uid };
        var data = { ym: C.ym, paid: p, history: FV().arrayUnion(hist("Paid " + (a.name || "") + " " + kd3(amt) + " KD" + (how ? " · " + how : ""))) };
        if (!m.doc) { data.lines = m.lines; data.total = m.total; data.status = "open"; data.autoAt = Date.now(); }
        db().collection("commmonths").doc(C.ym).set(data, { merge: true }).then(function () { close(); A.toast("Marked paid"); }).catch(function (er) { A.toast(errText(er)); });
      };
    });
  }
  function accAdd() {
    var cur = (C.cfg && C.cfg.uids) || [];
    var us = (A.st.users || []).filter(function (u) { return u.active !== false && !u.pending && u.uid !== me().uid && cur.indexOf(u.uid) < 0; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    A.sheet('<h2>Allow a person</h2><p class="sub" style="margin:-4px 0 10px">They will see Agent commission under More and can work on it. Only you can add or remove people.</p><div class="stack"><div class="field"><label>Person</label><select id="cm-pu"><option value="">Choose…</option>' +
      us.map(function (u) { return '<option value="' + e(u.uid) + '">' + e(u.name || u.email) + "</option>"; }).join("") + '</select></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="cm-ugo">Allow</button></div></div>', function (el, close) {
      el.querySelector("#cm-ugo").onclick = function () {
        var uid = el.querySelector("#cm-pu").value; if (!uid) { A.toast("Choose the person"); return; }
        var u = us.filter(function (x) { return x.uid === uid; })[0] || {}, names = Object.assign({}, (C.cfg && C.cfg.names) || {});
        names[uid] = u.name || u.email || "";
        db().collection("commcfg").doc("main").set({ uids: cur.concat([uid]), names: names, at: Date.now(), by: me().name || "" }, { merge: true })
          .then(function () { close(); A.toast(names[uid] + " can now see Agent commission"); }).catch(function (er) { A.toast(errText(er)); });
      };
    });
  }

  /* ---------- PDF / Excel ---------- */
  function pdfData(m) {
    var p = (m.doc && m.doc.paid) || {}, by = {}, paid = 0;
    m.lines.forEach(function (l) { by[l.agentId] = (by[l.agentId] || 0) + l.total; });
    Object.keys(p).forEach(function (k) { paid += num(p[k].amount); });
    var rows = m.lines.map(function (l) { var t = tyOf(l.type); return [l.agentName, l.customerName, TYPES[t] || t, c3(l.cbmSet != null ? l.cbmSet : l.cbm), l.sqm == null && l.sqmSet == null ? "-" : c2(l.sqmSet != null ? l.sqmSet : l.sqm), kd3(l.amount) + (t === "cbm" ? "/CBM" : t === "sqm" ? "/SQM" : t === "week" ? "/week" : t === "pct" ? "%" : "/month"), kd3(l.calc), l.adj ? kd3(l.adj) : "-", kd3(l.total)]; });
    rows.push(["Total", "", "", "", "", "", "", "", kd3(m.total)]);
    var ag = Object.keys(by).map(function (k) { var a = agent(k) || {}, nm = a.name || (m.lines.filter(function (l) { return l.agentId === k; })[0] || {}).agentName || ""; return [nm, kd3(by[k]), p[k] ? kd3(p[k].amount) : "-", p[k] ? A.fmtDate(A.dateOf(p[k].at)) + (p[k].method ? " · " + p[k].method : "") : "Not paid"]; });
    return { title: "AGENT COMMISSION – MONTH", sub: "Confidential", foot: "Agent commission", period: monName(m.ym), by: me().name || "",
      kpis: [["Total commission", kd3(m.total) + " KD"], ["Paid", kd3(paid) + " KD"], ["Agents", String(ag.length)], ["Customers", String(m.lines.length)], ["Status", m.doc && m.doc.status === "confirmed" ? "Confirmed" : "Open"], ["Holding on", endLabel(m.ym)]],
      sections: [
        { title: "BY CUSTOMER", boldLast: true, rows: rows, cols: [["Agent", 27, "left"], ["Customer", 36, "left"], ["Type", 22, "left"], ["CBM", 17, "right"], ["SQM", 15, "right"], ["Rate KD", 20, "right"], ["Worked out", 17, "right"], ["Adjust", 13, "right"], ["Total KD", 15, "right"]],
          note: "Holding = the customer's starting CBM / SQM + goods IN - goods OUT up to the month end (all warehouses). Adjustments: " + (m.lines.filter(function (l) { return l.adj || l.cbmSet != null || l.sqmSet != null; }).map(function (l) { return l.customerName + " – " + (l.adjNote || ""); }).join("; ") || "none") + "." },
        { title: "BY AGENT", rows: ag, cols: [["Agent", 60, "left"], ["Commission KD", 35, "right"], ["Paid KD", 30, "right"], ["Paid on", 57, "left"]] }
      ] };
  }
  function pdf(share) {
    var m = monthData(C.ym); if (m.loading) { A.toast("Still working it out – try again in a moment"); return; }
    try { var blob = A.P.buildGenMonthly(pdfData(m)).output("blob"), name = "Agent commission " + C.ym + ".pdf"; if (share) A.shareFile(blob, name, "Agent commission · " + monName(C.ym) + " · " + kd3(m.total) + " KD"); else A.saveFile(blob, name); }
    catch (er) { A.toast("Couldn't make the PDF: " + er.message); }
  }
  function xls(all) {
    var list = all ? Object.keys(C.months).sort() : [C.ym];
    if (all && list.indexOf(ymNow()) < 0) list.push(ymNow());
    var head = ["Month", "Agent", "Customer", "Type", "Rate KD", "Holding CBM (month end)", "CBM used", "Holding SQM (month end)", "SQM used", "Worked out KD", "Adjustment KD", "Reason", "Total KD"];
    var rows = [head], sum = [["Month", "Commission KD", "Paid KD", "Status"]];
    list.forEach(function (ym) {
      var m = monthData(ym); if (m.loading) return;
      var paid = 0, p = (m.doc && m.doc.paid) || {}; Object.keys(p).forEach(function (k) { paid += num(p[k].amount); });
      sum.push([monName(ym), r3(m.total), r3(paid), m.doc && m.doc.status === "confirmed" ? "Confirmed" : "Open"]);
      m.lines.forEach(function (l) { rows.push([monName(ym), l.agentName, l.customerName, TYPES[l.type] || l.type, l.amount, l.cbm, l.cbmSet != null ? l.cbmSet : l.cbm, l.sqm || 0, l.sqmSet != null ? l.sqmSet : l.sqm || 0, l.calc, l.adj || 0, l.adjNote || "", l.total]); });
    });
    try { A.saveFile(window.EZBackup.xlsx([{ name: "Summary", rows: sum }, { name: "Commission", rows: rows }]), "Agent commission " + (all ? "all months" : C.ym) + ".xlsx"); }
    catch (er) { A.toast("Couldn't make the Excel file: " + er.message); }
  }

  document.addEventListener("click", function (ev) {
    var tr = ev.target.closest && ev.target.closest("[data-cm-ym]");
    if (tr && A && can()) { C.ym = tr.getAttribute("data-cm-ym"); C.tab = "month"; A.refresh(); window.scrollTo(0, 0); return; }
    var el = ev.target.closest && ev.target.closest("[data-cm]");
    if (!el || !A || !can()) return;
    var a = el.getAttribute("data-cm"), v = el.getAttribute("data-v");
    if (a === "tab") { C.tab = v; A.refresh(); }
    else if (a === "prev" || a === "next") { C.ym = addYm(C.ym || ymNow(), a === "prev" ? -1 : 1); if (C.ym > addYm(ymNow(), 3)) C.ym = addYm(ymNow(), 3); A.refresh(); }
    else if (a === "agent") agentSheet(v);
    else if (a === "deal") dealSheet(v);
    else if (a === "change") changeSheet(v);
    else if (a === "end") endSheet(v);
    else if (a === "unend") endSheet(v, true);
    else if (a === "adj") adjSheet(v);
    else if (a === "holding") holdingSheet(v);
    else if (a === "pay") paySheet(v);
    else if (a === "unpay") {
      var up = {}; up["paid." + v] = FV().delete(); up.history = FV().arrayUnion(hist("Paid mark removed for " + ((agent(v) || {}).name || "")));
      db().collection("commmonths").doc(C.ym).update(up).then(function () { A.toast("Paid mark removed"); }).catch(function (er) { A.toast(errText(er)); });
    }
    else if (a === "confirm") {
      var m = monthData(C.ym); if (m.loading) return;
      A.sheet("<h2>Confirm " + e(monName(C.ym)) + '?</h2><p class="sub">Total <b>' + kd3(m.total) + " KD</b>. The month is then kept exactly as it is – later changes to goods notes or commission rates won't change it." + (isMain() ? "" : " Only EZ Management can reopen it.") +
        '</p><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="cm-cfg">✅ Confirm</button></div>', function (el2, close) {
        el2.querySelector("#cm-cfg").onclick = function () {
          var data = { ym: C.ym, lines: m.lines, total: m.total, status: "confirmed", confirmedAt: Date.now(), confirmedBy: me().name || "", confirmedByUid: me().uid, updatedAt: Date.now(), history: FV().arrayUnion(hist("Confirmed – total " + kd3(m.total) + " KD")) };
          if (!m.doc) data.paid = {};
          db().collection("commmonths").doc(C.ym).set(data, { merge: true }).then(function () { close(); A.toast("Confirmed"); }).catch(function (er) { A.toast(errText(er)); });
        };
      });
    }
    else if (a === "reopen") db().collection("commmonths").doc(C.ym).update({ status: "open", history: FV().arrayUnion(hist("Reopened")) }).then(function () { A.toast("Reopened"); C.sig[C.ym] = ""; }).catch(function (er) { A.toast(errText(er)); });
    else if (a === "pdf") pdf(false);
    else if (a === "share") pdf(true);
    else if (a === "xls") xls(false);
    else if (a === "xlsall") xls(true);
    else if (a === "reload") { C.deals.forEach(function (d) { loadCust(d.customerId, true); }); C.sig = {}; A.toast("Recalculating from the goods notes…"); }
    else if (a === "dhist") {
      var d = C.deals.filter(function (x) { return x.id === v; })[0]; if (!d) return;
      A.sheet("<h2>Record · " + e(d.customerName) + '</h2><div class="cm-log open">' + (d.history || []).slice().reverse().map(function (x) { return "<div><b>" + e(A.fmtDate(A.dateOf(x.at))) + "</b> · " + e(x.by || "") + " – " + e(x.text || "") + "</div>"; }).join("") + '</div><div class="btn-row"><button class="btn" data-close>Close</button></div>');
    }
    else if (a === "accadd" && isMain()) accAdd();
    else if (a === "accdel" && isMain()) {
      var cf = C.cfg || {}, names = Object.assign({}, cf.names || {}), nm = names[v] || ""; delete names[v];
      db().collection("commcfg").doc("main").set({ uids: (cf.uids || []).filter(function (x) { return x !== v; }), names: names, at: Date.now(), by: me().name || "" })
        .then(function () { A.toast((nm || "They") + " can no longer see Agent commission"); }).catch(function (er) { A.toast(errText(er)); });
    }
  });

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { comm: function () { A = window.EZApp; return view(); } },
    menu: function () {
      A = window.EZApp;
      return can() ? [{ href: "#/comm", label: "Agent commission", icon: A.ICON.list, note: "🔒 Confidential · fixed or per CBM / SQM, every month" }] : [];
    },
    subscribe: function (st, add) {
      A = window.EZApp;
      C.ok = false; C.loaded = false; C.cfg = null; C.stock = {}; C.sig = {}; unsubAll(); clearTimeout(C.retry);
      if (C.unsubCfg) { try { C.unsubCfg(); } catch (x) {} C.unsubCfg = null; }
      start();
      add(function () { unsubAll(); clearTimeout(C.retry); if (C.unsubCfg) { try { C.unsubCfg(); } catch (x) {} C.unsubCfg = null; } C.ok = false; });
    },
    holdRefresh: function () { return false; }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
