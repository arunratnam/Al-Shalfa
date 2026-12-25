/*
 * 8.9.135 Business dashboard (owner: "important business dashboard only for me and Ahilan, Taher" – from the BI Dashboard Plan PDF, page 1 + stage 2):
 * More → "📊 Business dashboard" (#/biz). Only the MAIN EZ Management account and the people he ticks on its 🔒 Access tab (bizcfg/main.uids).
 *
 * How it stays safe: only the main owner's app reads the raw data (EZ-INV invoices in whcap, the audit report = every cost, warehouse capacity).
 * It works the figures out and saves a summary per month in bizsum/{yyyy-mm} – the allowed people only read those summaries (never invoices,
 * salaries or bills). Each summary shows when it was last updated; older than 24 h = a clear warning.
 *
 *   bizcfg/main  {uids [], names {uid: name}, past {ym: {whId: KD}} (revenue typed for months before app invoices), log []}
 *   bizsum/{ym}  {ym, at, by, rev, revN, cost, siteCost, shared, unpaidCost, contrib, margin, result, out, overdue, avail, total,
 *                 sites [{id, name, rev, src app|typed|both|none, cost, contrib, margin, avail, total, pct}], aging {cur, a30, a60, a90, a91},
 *                 debtors [{name, bal, od, days}], trend [{ym, rev, cost}], actions [{t, n, kd}], capOk,
 *                 ops {wh, sched, people, fuel, trips, gen, maint, sales, docs} (8.9.136, each null = not loaded → "No data")}
 * 8.9.136: operations from every part of the app (goods notes + stock held, schedule, attendance / OT, fuel, trips, generator, maintenance,
 * inquiries, expiring papers) and a Home card (bannersHigh) for the main owner and the allowed people. Saved every 5 min when a figure changed.
 *
 * Revenue = EZ-INV invoices by SERVICE month (invoice.ym), not cancelled, site = invoice.wh (chosen on the invoice); a site + month with no app
 * invoice may use the typed past revenue. Costs = the audit report rows of the month (Company expenses & audit): a warehouse id = that site's
 * direct cost, office / accommodation / vehicles / no warehouse = shared (not in the site contribution). Contribution = revenue − direct costs.
 * Outstanding = invoice total − payments as of today, ageing by days past the due date. Available = Warehouse capacity "Available" CBM.
 */
(function () {
  "use strict";
  var A = null;
  var Z = { uid: "", cfg: null, cfgOk: false, cfgUnsub: null, sums: {}, sumUnsub: null, ym: "", tab: "dash", lastSave: {}, timer: null, err: "" };

  function e(s) { return A.esc(s); }
  function num(x) { return Number(x) || 0; }
  function r3(x) { return Math.round(num(x) * 1000) / 1000; }
  function k3(x) { return r3(x).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function k0(x) { return Math.round(num(x)).toLocaleString("en-US"); }
  function me() { return A.st.user || {}; }
  function db() { return A.S.db(); }
  function FV() { return firebase.firestore.FieldValue; }
  function isMain() { return !!(A.isMainOwner && A.isMainOwner()); }
  function can() {
    A = A || window.EZApp; var u = A.st.user;
    if (!u || u.pending || u.active === false) return false;
    return isMain() || !!(Z.cfg && (Z.cfg.uids || []).indexOf(u.uid) >= 0);
  }
  function ymNow() { return A.today().slice(0, 7); }
  function ymAdd(ym, n) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + "-" + String(m + 1).padStart(2, "0"); }
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function monName(ym) { return MON[+ym.slice(5, 7) - 1] + " " + ym.slice(0, 4); }
  function monShort(ym) { return MON[+ym.slice(5, 7) - 1] + " " + ym.slice(2, 4); }
  function whs() { return A.tcfg().warehouses || []; }
  function dayDiff(a, b) { return Math.round((Date.parse(a + "T00:00:00") - Date.parse(b + "T00:00:00")) / 86400000); }
  function ago(ms) { var m = Math.round((Date.now() - ms) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago"; }

  /* ---------- data watchers ---------- */
  function watch() {
    var uid = me().uid || "";
    if (Z.uid !== uid) { stop(); Z.uid = uid; }
    if (!uid || Z.cfgUnsub) return;
    Z.cfgUnsub = db().collection("bizcfg").doc("main").onSnapshot(function (s) {
      Z.cfg = (s.exists && s.data()) || {}; Z.cfgOk = true; watchSums(); A.refresh();
    }, function () { Z.cfg = null; Z.cfgOk = true; Z.cfgUnsub = function () {}; if (isMain()) { Z.cfg = {}; watchSums(); } A.refresh(); });
  }
  function watchSums() {
    if (Z.sumUnsub || !can()) return;
    Z.sumUnsub = db().collection("bizsum").onSnapshot(function (s) {
      Z.sums = {}; s.docs.forEach(function (d) { Z.sums[d.id] = d.data(); }); Z.err = "";
      if (s.metadata && s.metadata.hasPendingWrites) return; // our own save – nothing new to show
      if (isMain() && !/^#\/biz/.test(location.hash || "")) return; // the owner's Home card is worked out live
      A.refresh();
    }, function (er) { Z.err = /permission/i.test((er && er.message) || "") ? "The new Firebase rules are not published yet (bizsum) – tell IT." : (er && er.message) || ""; Z.sumUnsub = function () {}; A.refresh(); });
  }
  function stop() {
    if (Z.cfgUnsub) Z.cfgUnsub(); if (Z.sumUnsub) Z.sumUnsub();
    Z.cfgUnsub = null; Z.sumUnsub = null; Z.cfg = null; Z.cfgOk = false; Z.sums = {}; Z.lastSave = {};
    if (Z.timer) { clearInterval(Z.timer); Z.timer = null; }
  }

  /* ---------- the figures (main owner's app only) ---------- */
  function compute(ym) {
    try { return compute0(ym); } catch (e) { return { wait: "⚠ Could not work it out: " + ((e && e.message) || e) }; }
  }
  function compute0(ym) {
    var inv = window.EZInvoice && window.EZInvoice.all ? window.EZInvoice.all() : null;
    if (!inv || !inv.loaded) return { wait: "Loading invoices…" };
    if (inv.err) return { wait: "Invoices: " + inv.err };
    var rep = window.EZAudit && window.EZAudit.report ? window.EZAudit.report(ym) : null;
    if (!rep) return { wait: "Loading costs (Company expenses & audit)…" };
    var cap = window.EZCap ? window.EZCap.summary() : null;
    var list = inv.list.filter(function (v) { return v.status !== "cancelled"; }), past = (Z.cfg && Z.cfg.past) || {}, W = whs(), today = A.today();
    function revOf(m) {
      var by = {}, n = 0, noWh = 0;
      list.forEach(function (v) { if (v.ym !== m) return; n++; if (!v.wh) noWh += num(v.total); by[v.wh || "_"] = (by[v.wh || "_"] || 0) + num(v.total); });
      var o = {}, tot = 0, p = past[m] || {};
      W.forEach(function (w) {
        var a = by[w.id], t = p[w.id];
        var has = t !== undefined && t !== null && t !== "";
        o[w.id] = a != null ? { v: a, src: has ? "both" : "app" } : has ? { v: num(t), src: "typed" } : { v: null, src: "none" };
        if (o[w.id].v != null) tot += o[w.id].v;
      });
      tot += noWh;
      return { by: o, tot: tot, n: n, noWh: noWh };
    }
    var R = revOf(ym), siteCost = {}, shared = 0, unpaid = 0;
    rep.rows.forEach(function (r) {
      var isW = W.some(function (w) { return w.id === r.wh; });
      if (isW) siteCost[r.wh] = (siteCost[r.wh] || 0) + num(r.amount); else shared += num(r.amount);
      if (!r.paid) unpaid += num(r.amount);
    });
    // 8.9.188 expenses by type for the round chart. Salaries, staff costs and agent commission are private: they stay inside "Company costs", never by name
    var kb = {}, costBy;
    rep.rows.forEach(function (r) { var n = !r.kind || r.co || /company expenses|commission/i.test(r.kind) ? "Company costs" : r.kind; kb[n] = (kb[n] || 0) + num(r.amount); });
    costBy = Object.keys(kb).map(function (n) { return { n: n, v: r3(kb[n]) }; }).filter(function (x) { return x.v > 0; }).sort(function (a, b) { return b.v - a.v; });
    if (costBy.length > 5) costBy = costBy.slice(0, 4).concat([{ n: "Other", v: r3(costBy.slice(4).reduce(function (t, x) { return t + x.v; }, 0)) }]);
    var capBy = {}; (cap || []).forEach(function (c) { capBy[c.id] = c; });
    var sites = W.map(function (w) {
      var rv = R.by[w.id], c = r3(siteCost[w.id] || 0), cb = capBy[w.id];
      var rev = rv.v == null ? null : r3(rv.v), con = rev == null ? null : r3(rev - c);
      var s = { id: w.id, name: w.name, rev: rev, src: rv.src, cost: c, contrib: con, margin: rev ? Math.round(con / rev * 1000) / 10 : null,
        avail: cb && cb.setup ? r3(cb.avail) : null, total: cb && cb.setup ? r3(cb.total) : null, pct: cb && cb.setup ? Math.round(cb.pct * 10) / 10 : null,
        used: cb ? r3(cb.used) : null, res: cb && cb.setup ? r3(cb.res) : null, un: cb && cb.setup ? r3(cb.un) : null,
        sqm: cb ? r3(cb.sqm) : null, sqmUsed: cb ? r3(num(cb.sqmUsed) + num(cb.sqmBk)) : null, sqmCu: cb ? r3(cb.sqmUsed) : null, sqmBk: cb ? r3(cb.sqmBk) : null, cust: cb ? cb.cust : null,
        custs: cb && cb.custs ? cb.custs.map(function (x) { return { name: x.name, cbm: x.cbm, sqm: r3(x.sqm), shelves: num(x.shelves), unit: x.unit || "cbm" }; }) : [],
        shLocs: cb ? num(cb.shLocs) : null, shOcc: cb ? num(cb.shOcc) : null, shAv: cb ? num(cb.shAv) : null, shLk: cb ? num(cb.shLk) : null };
      s.kdCbm = s.rev != null && s.used > 0.0005 ? r3(s.rev / s.used) : null; // revenue per occupied CBM
      return s;
    });
    // 8.9.141 space (CBM + SQM) straight from Warehouse capacity
    var sp = null;
    if (cap) {
      sp = { total: 0, used: 0, res: 0, un: 0, free: 0, sqm: 0, sqmUsed: 0, sqmCu: 0, sqmBk: 0, cust: 0, shLocs: 0, shOcc: 0, shAv: 0, shLk: 0, nC: 0, nS: 0, nH: 0, nK: 0, shCu: 0 };
      cap.forEach(function (c) { sp.shLocs += num(c.shLocs); sp.shOcc += num(c.shOcc); sp.shAv += num(c.shAv); sp.shLk += num(c.shLk);
        (c.custs || []).forEach(function (x) { if (x.unit === "sqm") sp.nS++; else if (x.unit === "shelf") { sp.nH++; sp.shCu += num(x.shelves); } else if (x.unit === "cont") sp.nK++; else sp.nC++; }); sp.used += num(c.used); sp.sqm += num(c.sqm); sp.sqmUsed += num(c.sqmUsed) + num(c.sqmBk); sp.sqmCu += num(c.sqmUsed); sp.sqmBk += num(c.sqmBk); sp.cust += num(c.cust); if (c.setup) { sp.total += num(c.total); sp.res += num(c.res); sp.un += num(c.un); sp.free += num(c.avail); } });
      // 8.9.183: container customers without any goods note are not in the capacity lists
      if (window.EZBill && EZBill.units) { var inCap = {}, act = {}; cap.forEach(function (c) { (c.custs || []).forEach(function (x) { inCap[x.cid] = 1; }); });
        ((window.EZWh && EZWh.customers && EZWh.customers()) || []).forEach(function (c) { act[c.id] = 1; });
        EZBill.cards().forEach(function (id) { if (!inCap[id] && act[id] && EZBill.units(id).some(function (u) { return u.u === "cont"; })) sp.nK++; }); }
      Object.keys(sp).forEach(function (k) { sp[k] = r3(sp[k]); });
      sp.pct = sp.total > 0 ? Math.round((sp.total - sp.free) / sp.total * 1000) / 10 : null;
    }
    var siteRev = sites.reduce(function (t, s) { return t + (s.rev || 0); }, 0), siteC = sites.reduce(function (t, s) { return t + s.cost; }, 0);
    // outstanding as of today (all months)
    var ag = { cur: 0, a30: 0, a60: 0, a90: 0, a91: 0 }, deb = {}, out = 0, od = 0, odN = 0;
    list.forEach(function (v) {
      var bal = r3(num(v.total) - (window.EZInvoice.paidOf ? window.EZInvoice.paidOf(v) : 0));
      if (bal <= 0.0005) return;
      out += bal;
      var d = v.due ? dayDiff(today, v.due) : 0, k = d <= 0 ? "cur" : d <= 30 ? "a30" : d <= 60 ? "a60" : d <= 90 ? "a90" : "a91";
      ag[k] += bal; if (d > 0) { od += bal; odN++; }
      var nm = v.toName || "Customer"; deb[nm] = deb[nm] || { name: nm, bal: 0, od: 0, days: 0 };
      deb[nm].bal += bal; if (d > 0) { deb[nm].od += bal; deb[nm].days = Math.max(deb[nm].days, d); }
    });
    Object.keys(ag).forEach(function (k) { ag[k] = r3(ag[k]); });
    var debtors = Object.keys(deb).map(function (k) { var x = deb[k]; return { name: x.name, bal: r3(x.bal), od: r3(x.od), days: x.days }; }).sort(function (a, b) { return b.bal - a.bal; }).slice(0, 10);
    // last 6 months
    var trend = [];
    for (var i = 5; i >= 0; i--) {
      var m = ymAdd(ym, -i), rr = revOf(m), cc = i === 0 ? rep : window.EZAudit.report(m);
      var hasR = rr.n > 0 || Object.keys(rr.by).some(function (k) { return rr.by[k].v != null; });
      trend.push({ ym: m, rev: hasR ? r3(rr.tot) : null, cost: cc && cc.rows.length ? r3(cc.total) : null });
    }
    var actions = [];
    if (odN) actions.push({ t: "Invoices overdue – follow up the payment", n: odN, kd: r3(od), href: "#/binv" });
    if (R.noWh) actions.push({ t: "Invoices of " + monName(ym) + " without a warehouse (site) – open and choose it", n: list.filter(function (v) { return v.ym === ym && !v.wh; }).length, kd: r3(R.noWh), href: "#/binv" });
    var noW = rep.rows.filter(function (r) { return !r.wh; });
    if (noW.length) actions.push({ t: "Costs without a warehouse", n: noW.length, kd: r3(noW.reduce(function (t, r) { return t + num(r.amount); }, 0)), href: "#/au" });
    (rep.audit.extra || []).forEach(function (x) { if (x[1].length && /waiting|returned/i.test(x[0])) actions.push({ t: x[0], n: x[1].length, kd: r3(x[1].reduce(function (t, r) { return t + num(r.amount); }, 0)), href: "#/au" }); });
    if (unpaid > 0.0005) actions.push({ t: "Costs of " + monName(ym) + " not paid yet", n: rep.rows.filter(function (r) { return !r.paid; }).length, kd: r3(unpaid), href: "#/au" });
    sites.forEach(function (s) { if (s.src === "both") actions.push({ t: s.name + ": typed past revenue AND app invoices for " + monName(ym) + " – only the app invoices are counted", n: 1, kd: 0, href: "" }); });
    var siteRevT = r3(siteRev + R.noWh), contrib = r3(siteRev - siteC), OP = ops(ym);
    if (OP.wh) sites.forEach(function (s) { var b = OP.wh.by[s.id]; if (b) { s.inN = b.inN; s.outN = b.outN; s.stock = b.stock; } });
    if (OP.wh && OP.wh.expired) actions.push({ t: "Customer goods batches already expired – return them to the customer", n: OP.wh.expired, kd: 0, href: "#/inv" });
    if (OP.sched && OP.sched.late) actions.push({ t: "Schedule orders not finished from earlier days", n: OP.sched.late, kd: 0, href: "#/sched" });
    if (OP.maint && OP.maint.urgent) actions.push({ t: "Urgent maintenance jobs open", n: OP.maint.urgent, kd: 0, href: "#/mt" });
    if (OP.people && OP.people.otWait) actions.push({ t: "Overtime waiting for approval (hours)", n: OP.people.otWait, kd: 0, href: "#/time" });
    if (OP.docs && OP.docs.expired) actions.push({ t: "Documents already expired (staff / vehicles)", n: OP.docs.expired, kd: 0, href: "#/expiry" });
    return {
      ym: ym, rev: siteRevT, revN: R.n, noWh: r3(R.noWh), cost: r3(rep.total), costBy: costBy, siteCost: r3(siteC), shared: r3(shared), unpaidCost: r3(unpaid),
      contrib: contrib, margin: siteRev ? Math.round(contrib / siteRev * 1000) / 10 : null, result: r3(siteRevT - rep.total),
      out: r3(out), overdue: r3(od), overdueN: odN, avail: cap ? r3(cap.reduce(function (t, c) { return t + (c.setup ? c.avail : 0); }, 0)) : null,
      total: cap ? r3(cap.reduce(function (t, c) { return t + (c.setup ? c.total : 0); }, 0)) : null, capOk: !!cap, space: sp,
      ops: OP, sites: sites, aging: ag, debtors: debtors, trend: trend, actions: actions, hasRev: sites.some(function (s) { return s.rev != null; }) || R.noWh > 0
    };
  }
  /* 8.9.136 operations from every part of the app (owner: "BI dashboard tracks all our data, interconnected with every function").
     Each block is null when its data is not loaded on this phone (shown as "No data", never 0). */
  function safe(f) { try { return f(); } catch (x) { return null; } }
  function ops(ym) {
    var W = whs(), today = A.today(), O = {};
    O.wh = safe(function () {
      var notes = window.EZInv && window.EZInv.notes ? window.EZInv.notes() : null;
      if (!notes) return null;
      var by = {}, cust = {}, T = { inN: 0, outN: 0, inCbm: 0, outCbm: 0, dmg: 0 };
      W.forEach(function (w) { by[w.id] = { inN: 0, outN: 0, inCbm: 0, outCbm: 0, stock: 0 }; });
      notes.forEach(function (m) {
        if (String(m.date || "").slice(0, 7) !== ym) return;
        var c = num((m.totals || {}).cbm), b = by[m.warehouse] = by[m.warehouse] || { inN: 0, outN: 0, inCbm: 0, outCbm: 0, stock: 0 };
        if (m.type === "in") { T.inN++; T.inCbm += c; b.inN++; b.inCbm += c; } else { T.outN++; T.outCbm += c; b.outN++; b.outCbm += c; }
        if (m.hasDamage) T.dmg++;
        if (m.customerId) cust[m.customerId] = 1;
      });
      var held = {}, stock = 0, exp = 0;
      (window.EZInv.live() || []).forEach(function (k) {
        if (num(k.qty) <= 0.0005) return;
        var c = Math.max(0, num(k.cbm)); stock += c;
        if (by[k.wh]) by[k.wh].stock += c;
        var h = held[k.cust] = held[k.cust] || { name: k.custName || "Customer", cbm: 0 }; h.cbm += c;
        if (k.exp && k.exp < today) exp++;
      });
      var top = Object.keys(held).map(function (k) { return { name: held[k].name, cbm: r3(held[k].cbm) }; }).sort(function (a, b) { return b.cbm - a.cbm; });
      Object.keys(by).forEach(function (k) { var b = by[k]; b.inCbm = r3(b.inCbm); b.outCbm = r3(b.outCbm); b.stock = r3(b.stock); });
      return { inN: T.inN, outN: T.outN, inCbm: r3(T.inCbm), outCbm: r3(T.outCbm), dmg: T.dmg, served: Object.keys(cust).length,
        stock: r3(stock), holding: top.length, top: top.slice(0, 8), expired: exp, by: by };
    });
    O.sched = safe(function () { return window.EZSched && window.EZSched.biz ? window.EZSched.biz(ym) : null; });
    O.people = safe(function () {
      if (!A.st.allAttRaw || !A.hoursRows) return null;
      var start = ymAdd(ymNow(), -2); if (ym < start) return null; // the app keeps 3 months of clock-ins on the phone
      var R = A.hoursRows(ym), sm = function (f) { return R.reduce(function (t, r) { return t + num(f(r)); }, 0); };
      var on = {}; (A.st.allAtt || []).forEach(function (x) { if (!x.outAt && x.date === today) on[x.ownerUid] = 1; });
      var lv = window.EZLeave ? window.EZLeave.biz() : null;
      return { staff: R.length, worked: sm(function (r) { return r.days ? 1 : 0; }), hours: Math.round(sm(function (r) { return r.workedMin; }) / 60),
        otH: Math.round(sm(function (r) { return r.ot; }) / 6) / 10, otKD: r3(sm(function (r) { return r.otKD; })), otWait: Math.round(sm(function (r) { return r.pending; }) / 6) / 10,
        open: sm(function (r) { return r.open; }), onSite: Object.keys(on).length, leaveToday: lv ? lv.today : null, leavePend: lv ? lv.pending : null };
    });
    O.fuel = safe(function () {
      if (!A.st.allBillsOk) return null;
      var l = (A.st.allBills || []).filter(function (b) { return String(b.date || "").slice(0, 7) === ym; });
      return { bills: l.length, litres: Math.round(l.reduce(function (t, b) { return t + num(b.litres); }, 0)), kd: r3(l.reduce(function (t, b) { return t + num(b.amount); }, 0)),
        card: l.filter(function (b) { return b.payBy === "card"; }).length };
    });
    O.trips = safe(function () { return window.EZTrips && window.EZTrips.biz ? window.EZTrips.biz(ym) : null; });
    O.gen = safe(function () { return window.EZGen && window.EZGen.biz ? window.EZGen.biz(ym) : null; });
    O.maint = safe(function () { return window.EZMaint && window.EZMaint.biz ? window.EZMaint.biz(ym) : null; });
    O.sales = safe(function () { return window.EZSales && window.EZSales.biz ? window.EZSales.biz(ym) : null; });
    O.docs = safe(function () {
      if (!window.EZExpiry) return null;
      var it = window.EZExpiry.items().filter(function (x) { return !x.done; });
      return { expired: it.filter(function (x) { return x.days != null && x.days < 0; }).length, soon: it.filter(function (x) { return x.days != null && x.days >= 0 && x.days <= 30; }).length };
    });
    return O;
  }
  function sig(S) { var c = Object.assign({}, S); delete c.at; delete c.by; delete c.byUid; return JSON.stringify(c); }
  function save(S, force) {
    if (!isMain() || !S || S.wait) return Promise.resolve();
    var k = sig(S), last = Z.lastSave[S.ym], old = Z.sums[S.ym];
    if (!force && last === k) return Promise.resolve();
    if (!force && old && sig(old) === k && Date.now() - num(old.at) < 3600000) { Z.lastSave[S.ym] = k; return Promise.resolve(); }
    if (!S.capOk && old && old.capOk) { S = Object.assign({}, S, { avail: old.avail, total: old.total, space: old.space || null, sites: S.sites.map(function (x) { var o = (old.sites || []).filter(function (y) { return y.id === x.id; })[0]; return o ? Object.assign({}, x, { avail: o.avail, total: o.total, pct: o.pct, used: o.used, res: o.res, un: o.un, sqm: o.sqm, sqmUsed: o.sqmUsed, sqmCu: o.sqmCu, sqmBk: o.sqmBk, cust: o.cust, custs: o.custs || [], kdCbm: o.kdCbm, shLocs: o.shLocs, shOcc: o.shOcc, shAv: o.shAv, shLk: o.shLk }) : x; }) }); }
    Z.lastSave[S.ym] = k;
    var data = JSON.parse(JSON.stringify(S)); data.at = Date.now(); data.by = me().name || ""; data.byUid = me().uid || "";
    return db().collection("bizsum").doc(S.ym).set(data).catch(function (er) { Z.lastSave[S.ym] = ""; Z.err = /permission/i.test((er && er.message) || "") ? "Could not save for the people you allowed – publish the new Firebase rules (bizsum)." : (er && er.message) || ""; A.refresh(); });
  }
  function auto() {
    if (!isMain()) return;
    [ymNow(), ymAdd(ymNow(), -1)].forEach(function (m) { var S = compute(m); if (!S.wait && S.capOk) save(S); });
  }

  /* ---------- page ---------- */
  function kd(v) { return v == null ? '<span class="bz-na">No data</span>' : k3(v); }
  /* 8.9.188 (owner's dashboard picture: "this way, with our standard"): same look as the Warehouse dashboard (.whd-*) – coloured boxes, line graph, round chart, bars */
  function svg(p) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + "</svg>"; }
  var IC = { rev: svg('<path d="M4 19h16M6 15l4-5 4 3 5-7M15 6h4v4"/>'), exp: svg('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>'), con: svg('<circle cx="12" cy="12" r="8.5"/><path d="M8 12.5l3 3 5-6.5"/>'), out: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>') };
  /* 8.9.189 (owner: "revenue overview more attractive than this and easy to understand"): one pair of bars a month, the chosen month in big
     figures: revenue, expenses, what is left. A month without data stays empty, never 0. Tap a month = its figures (only this card is redrawn). */
  function graph(T, play) {
    var mx = 0; T.forEach(function (t) { mx = Math.max(mx, num(t.rev), num(t.cost)); });
    if (!T.some(function (t) { return t.rev != null || t.cost != null; })) return '<div class="empty">No figures in these 6 months yet.</div>';
    var i = T.map(function (t) { return t.ym; }).indexOf(Z.pt); if (i < 0) i = T.length - 1;
    var t = T[i], o = T[i - 1], cur = t.ym === ymNow(), both = t.rev != null && t.cost != null, left = both ? r3(t.rev - t.cost) : null, pill = "";
    if (cur) pill = '<i class="so">so far this month</i>';
    else if (o && o.rev > 0 && t.rev != null) { var p = (t.rev - o.rev) / o.rev * 100; pill = '<i class="' + (p < 0 ? "dn" : "up") + '">' + (p < 0 ? "▼ " + (-p).toFixed(1) + "% less than " : "▲ " + p.toFixed(1) + "% more than ") + e(monShort(o.ym)) + "</i>"; }
    var hb = function (v) { return mx > 0 && v > 0 ? Math.max(2, v / mx * 100).toFixed(1) : 0; }, nd = '<span class="na">No data</span>';
    var say = left == null ? (t.rev == null && t.cost == null ? "Nothing recorded for this month." : t.rev == null ? "No revenue recorded for this month." : "No expenses recorded for this month.") :
      left < 0 ? "Expenses were <b>" + k3(-left) + " KD more</b> than revenue." : t.rev > 0 ? "From every 100 KD revenue, <b>" + Math.round(t.cost / t.rev * 100) + " KD</b> went to expenses." : "";
    return '<div class="rvt"><span>' + e(monName(t.ym)) + "</span><b>" + (t.rev == null ? nd : k3(t.rev) + " <small>KD</small>") + "</b>" + pill + "</div>" +
      '<div class="rvb' + (play ? " play" : "") + '">' + T.map(function (x, j) {
        var none = x.rev == null && x.cost == null;
        return '<button type="button" class="pt' + (j === i ? " on" : "") + '" data-bz="pt" data-v="' + x.ym + '" aria-pressed="' + (j === i) + '" aria-label="' + e(monName(x.ym)) + ": revenue " + (x.rev == null ? "no data" : k0(x.rev) + " KD") + ", expenses " + (x.cost == null ? "no data" : k0(x.cost) + " KD") + '">' +
          '<span class="pl">' + (none ? '<em class="no">No data</em>' : '<em style="bottom:' + (Math.max(+hb(x.rev), +hb(x.cost)) * 0.86).toFixed(1) + '%">' + (x.rev == null ? "–" : k0(x.rev)) + '</em><span class="c r"><i style="height:' + hb(x.rev) + '%"></i></span><span class="c x"><i style="height:' + hb(x.cost) + '%"></i></span>') + "</span><small>" + e(MON[+x.ym.slice(5, 7) - 1]) + "</small></button>";
      }).join("") + "</div>" +
      '<div class="rvs"><span class="r"><small><i></i>Revenue</small><b>' + (t.rev == null ? nd : k3(t.rev)) + '</b></span><span class="x"><small><i></i>Expenses</small><b>' + (t.cost == null ? nd : k3(t.cost)) + '</b></span><span class="l' + (left < 0 ? " neg" : "") + '"><small>= Left</small><b>' + (left == null ? "–" : k3(left)) + "</b></span></div>" +
      (say ? '<p class="rvy">' + say + "</p>" : "");
  }
  function round(l) {
    var n = l.reduce(function (t, x) { return t + x.v; }, 0), C = 2 * Math.PI * 60, o = 0, s = "", big = k0(n);
    l.forEach(function (x, i) { var q = C * x.v / n, g = q < C - 0.01 ? 2.5 : 0; s += '<circle class="c' + i + '" cx="80" cy="80" r="60" stroke-dasharray="' + Math.max(q - g, 1).toFixed(2) + " " + (C - Math.max(q - g, 1)).toFixed(2) + '" stroke-dashoffset="' + (-o).toFixed(2) + '" transform="rotate(-90 80 80)"/>'; o += q; });
    return '<div class="whd-do bzr"><svg class="whd-dn" viewBox="0 0 160 160" aria-hidden="true"><circle class="bg" cx="80" cy="80" r="60"/>' + s + '<text class="dv" x="80" y="84" text-anchor="middle"' + (big.length > 5 ? ' style="font-size:' + (big.length > 7 ? 17 : 22) + 'px"' : "") + ">" + big + '</text><text x="80" y="102" text-anchor="middle">KD</text></svg><div class="lg">' +
      l.map(function (x, i) { var p = x.v / n * 100; return '<div><i class="c' + i + '"></i><span>' + e(x.n) + "<small>" + k3(x.v) + " KD</small></span><b>" + (p < 1 ? "<1" : Math.round(p)) + "%</b></div>"; }).join("") + "</div></div>";
  }
  function render(S, live) {
    var play = Z.rvYm !== S.ym; if (play) { Z.rvYm = S.ym; Z.pt = S.ym; } Z.trend = S.trend || []; // bars grow only the first time a month is opened
    var ym = S.ym, mainU = isMain(), T = S.trend || [], pv = T.length > 1 ? T[T.length - 2] : null, cur = ym === ymNow();
    // change against the month before: % only for a finished month (this month is not complete, so its % would mislead)
    var vs = function (v, o) { if (!pv || o == null) return ""; if (cur || !(o > 0) || v == null) return monShort(pv.ym) + ": " + k0(o) + " KD"; var p = (v - o) / o * 100; return (p >= 0 ? "▲ +" : "▼ ") + p.toFixed(1) + "% than " + monShort(pv.ym); };
    var box = function (cls, ic, l, v, u, p, hr) { return "<a" + (hr && mainU ? ' href="' + hr + '"' : "") + ' class="' + cls + '"><em>' + IC[ic] + "</em><span>" + l + "</span><b>" + v + (u ? " <small>" + u + "</small>" : "") + "</b><p>" + (p || "&nbsp;") + "</p></a>"; };
    var nd = '<span class="bz-na">No data</span>', vR = pv ? vs(S.hasRev ? S.rev : null, pv.rev) : "", vC = pv ? vs(S.cost, pv.cost) : "";
    var h = '<p class="bz-upd2">' + (live ? "● Live – worked out now from invoices, costs and capacity" : "Updated " + e(ago(num(S.at))) + " · " + e(A.fmtDate(A.dateOf(num(S.at)))) + (S.by ? " by " + e(S.by) : "")) + "</p>";
    h += '<div class="whd-k bzk">' +
      box("b", "rev", "Revenue", S.hasRev ? k3(S.rev) : nd, S.hasRev ? "KD" : "", S.revN + " invoice" + (S.revN === 1 ? "" : "s") + (vR ? "<br>" + vR : ""), "#/binv") +
      box("r", "exp", "Expenses", k3(S.cost), "KD", (S.unpaidCost > 0 ? k3(S.unpaidCost) + " not paid yet" : "all paid") + (vC ? "<br>" + vC : ""), "#/au") +
      box("g", "con", "Site contribution", S.hasRev ? k3(S.contrib) : nd, S.hasRev ? "KD" : "", (S.margin == null ? "" : S.margin.toFixed(1) + "% margin<br>") + "revenue − site costs " + k3(S.siteCost)) +
      box("a", "out", "Outstanding invoices", k3(S.out), "KD", S.overdue > 0 ? k3(S.overdue) + " overdue" : "nothing overdue", "#/binv") + "</div>";
    // company result line
    h += '<div class="bz-res bz-res2"><span>Company result before finance check</span><b class="' + (S.result < 0 ? "neg" : "") + '">' + k3(S.result) + ' KD</b><em>All revenue ' + k3(S.rev) + " − all costs " + k3(S.cost) + (S.unpaidCost > 0 ? " (" + k3(S.unpaidCost) + " not paid yet)" : "") + "</em></div>";
    h += '<div class="whd-gr"><section class="card s7 bzrv"><h2>Revenue overview</h2><p class="sub">Last 6 months in KD · tap a month</p><div id="bz-rv">' + graph(T, play) + "</div></section>" +
      '<section class="card s5"><h2>Expenses by type</h2><p class="sub">' + e(monName(ym)) + " · all costs</p>" + (S.costBy && S.costBy.length ? round(S.costBy) : '<div class="empty">' + (S.costBy ? "No expenses this month yet." : "Not saved yet – shows after EZ Management opens the app.") + "</div>") + "</section>";
    // ageing + who owes
    var a = S.aging, at = Math.max(1, a.cur + a.a30 + a.a60 + a.a90 + a.a91);
    h += '<div class="s7 whd-col"><section class="card"><h2>Outstanding and overdue</h2><p class="sub">Customer invoices not paid, as of today</p><div class="bz-ag">' +
      [["Not due yet", a.cur, "ok"], ["1–30 days", a.a30, "w1"], ["31–60 days", a.a60, "w2"], ["61–90 days", a.a90, "w3"], ["Over 90 days", a.a91, "w4"]].map(function (x) {
        return '<div class="bz-agc ' + x[2] + '"><small>' + x[0] + "</small><b>" + k3(x[1]) + '</b><i style="width:' + Math.round(x[1] / at * 100) + '%"></i></div>';
      }).join("") + "</div>" + (S.debtors.length ? S.debtors.map(function (d) {
        return '<div class="whd-c"><span class="l"><b>' + e(d.name) + "</b>" + (d.od > 0 ? '<i class="bz-late">' + d.days + " day" + (d.days === 1 ? "" : "s") + " late</i>" : "") + '</span><span class="v">' + k3(d.bal) + " KD" + (d.od > 0 ? "<small>" + k3(d.od) + " overdue</small>" : "") + "</span></div>";
      }).join("") : '<div class="empty">No money owed.</div>') + "</section>";
    h += '<section class="card"><h2>What needs attention</h2>' + (S.actions.length ? S.actions.map(function (x) {
      var inner = '<span>' + e(x.t) + "</span><b>" + (x.n > 1 || x.kd ? x.n + (x.kd ? " · " + k3(x.kd) + " KD" : "") : "") + "</b>";
      return x.href && mainU ? '<a class="bz-act" href="' + x.href + '">' + inner + "</a>" : '<div class="bz-act">' + inner + "</div>";
    }).join("") : '<div class="empty">Nothing waiting.</div>') + "</section></div>";
    // revenue by warehouse
    var revT = S.sites.reduce(function (t, s) { return t + (s.rev || 0); }, 0) + num(S.noWh);
    h += '<section class="card s5"><h2>Revenue by warehouse</h2><p class="sub">Share of ' + e(monName(ym)) + "</p>" + S.sites.map(function (s) {
      var p = s.rev != null && revT > 0 ? s.rev / revT * 100 : 0;
      return '<div class="whd-w bzw"><span><b>' + e(s.name) + "</b><small>" + (s.rev == null ? "No revenue data" : k3(s.rev) + " KD · contribution " + k3(s.contrib)) + "</small></span><b>" + (s.rev == null ? "–" : Math.round(p) + "%") + '</b><span class="tr"><i style="width:' + p.toFixed(1) + '%"></i></span></div>';
    }).join("") + (S.noWh > 0 ? '<div class="whd-w bzw"><span><b>No warehouse chosen</b><small>' + k3(S.noWh) + ' KD · open the invoice and choose it</small></span><b>' + Math.round(S.noWh / revT * 100) + '%</b><span class="tr"><i style="width:' + (S.noWh / revT * 100).toFixed(1) + '%"></i></span></div>' : "") + "</section></div>";
    h += '<div class="bz-spc">' + space(S) + "</div>";
    // sites
    var best = S.sites.filter(function (s) { return s.contrib != null; }).sort(function (a, b) { return b.contrib - a.contrib; })[0];
    var bestM = S.sites.filter(function (s) { return s.margin != null; }).sort(function (a, b) { return b.margin - a.margin; })[0];
    h += '<div class="section-title"><h2>Which facility contributes the most?</h2></div><div class="card flush table-wrap"><table class="bz-t"><thead><tr><th>Site</th><th>Revenue</th><th>Costs</th><th>Contribution</th><th>Margin</th><th>Free CBM</th><th>Goods held CBM</th><th>IN / OUT notes</th></tr></thead><tbody>' +
      S.sites.map(function (s) {
        return "<tr><td><b>" + e(s.name) + "</b>" + (s.src === "typed" ? ' <i class="bz-src">typed</i>' : "") + "</td><td>" + kd(s.rev) + "</td><td>" + k3(s.cost) + '</td><td class="' + (s.contrib < 0 ? "neg" : "") + '">' + kd(s.contrib) + "</td><td>" + (s.margin == null ? "—" : s.margin.toFixed(1) + "%") + "</td><td>" + (s.avail == null ? "—" : k0(s.avail) + (s.pct != null ? '<small> · ' + s.pct.toFixed(0) + "% full</small>" : "")) + "</td><td>" + (s.stock == null ? "—" : k0(s.stock)) + "</td><td>" + (s.inN == null ? "—" : s.inN + " / " + s.outN) + "</td></tr>";
      }).join("") +
      (S.noWh ? '<tr class="bz-warn"><td>Invoices without a site</td><td>' + k3(S.noWh) + "</td><td>–</td><td>–</td><td>–</td><td>–</td><td>–</td><td>–</td></tr>" : "") +
      '<tr class="bz-sh"><td>Shared costs <small>(office, accommodation, vehicles, no warehouse)</small></td><td>–</td><td>' + k3(S.shared) + "</td><td>–</td><td>–</td><td>–</td><td>–</td><td>–</td></tr>" +
      "</tbody></table></div>" +
      (best ? '<p class="bz-note">In ' + e(monName(ym)) + ", <b>" + e(best.name) + "</b> gives the most contribution (" + k3(best.contrib) + " KD)" + (bestM && bestM !== best ? "; <b>" + e(bestM.name) + "</b> keeps the highest share of its revenue (" + bestM.margin.toFixed(1) + "%)" : "") + ". Check free space and demand before deciding where to grow.</p>" : '<p class="bz-note">No revenue for ' + e(monName(ym)) + " yet – make the invoices (Billing check → Make invoice) and choose each invoice's warehouse.</p>");
    return h + renderOps(S);
  }
  /* 8.9.136 operations blocks (warehouse, schedule, people, fleet, maintenance, sales, documents) */
  function na() { return '<span class="bz-na">No data</span>'; }
  function tile(icon, label, val, sub, cls) { return '<div class="bz-o' + (cls ? " " + cls : "") + '"><i>' + icon + "</i><small>" + e(label) + "</small><b>" + val + "</b>" + (sub ? "<em>" + sub + "</em>" : "") + "</div>"; }
  function grp(title, href, body) { return '<div class="bz-og"><div class="bz-oh"><b>' + title + "</b>" + (href && isMain() ? '<a href="' + href + '">Open →</a>' : "") + '</div><div class="bz-os">' + body + "</div></div>"; }
  function renderOps(S) {
    var O = S.ops || {}, ym = S.ym, h = '<div class="section-title"><h2>🏭 Operations · ' + e(monName(ym)) + "</h2></div>";
    var w = O.wh, sc = O.sched, p = O.people, f = O.fuel, t = O.trips, g = O.gen, m = O.maint, sa = O.sales, d = O.docs;
    h += grp("📦 Warehouse", "#/wh", w ? tile("📥", "Goods IN notes", w.inN, k3(w.inCbm) + " CBM received") + tile("📤", "Goods OUT notes", w.outN, k3(w.outCbm) + " CBM released") +
      tile("🏬", "Goods held now", k0(w.stock) + " CBM", w.holding + " customers") + tile("👥", "Customers served", w.served, "IN / OUT this month") +
      tile("⚠", "Notes with damage", w.dmg, "this month", w.dmg ? "warn" : "") + tile("⛔", "Expired batches", w.expired, "in store now", w.expired ? "bad" : "") : na());
    if (w && w.top && w.top.length) {
      var mx = Math.max.apply(null, w.top.map(function (x) { return x.cbm; }).concat([1]));
      h += '<div class="card bz-top"><div class="bz-oh"><b>🏆 Biggest customers by goods held now</b></div>' + w.top.map(function (x) {
        return '<div class="bz-tr2"><span>' + e(x.name) + '</span><i><u style="width:' + Math.round(x.cbm / mx * 100) + '%"></u></i><b>' + k0(x.cbm) + " CBM</b></div>";
      }).join("") + "</div>";
    }
    h += grp("🗓️ Schedule", "#/sched", sc ? tile("🚚", "Operations booked", sc.n, sc.inN + " IN · " + sc.outN + " OUT · " + sc.visit + " visits") + tile("✅", "Done", sc.done, "of " + sc.n) +
      tile("⏱", "On time", sc.onTime == null ? "—" : sc.onTime + "%", "±30 min of the booked time") + tile("⏳", "Not finished (earlier days)", sc.late, "open now", sc.late ? "warn" : "") : na());
    h += grp("👷 People", "#/time", p ? tile("🟢", "On site now", p.onSite, "of " + p.staff + " staff") + tile("🕘", "Hours worked", k0(p.hours) + " h", p.worked + " people worked") +
      tile("⏱", "Overtime approved", p.otH + " h", p.otKD != null ? k3(p.otKD) + " KD" : "") + tile("⏳", "OT waiting", p.otWait + " h", "not approved yet", p.otWait ? "warn" : "") +
      tile("🌴", "On leave today", p.leaveToday == null ? "—" : p.leaveToday, p.leavePend ? p.leavePend + " requests waiting" : "") + tile("⚠", "Forgot to clock out", p.open, "open clock-ins", p.open ? "warn" : "") : na());
    h += grp("🚚 Fleet & fuel", "#/fuel", (f ? tile("⛽", "Fuel bills", f.bills, f.litres + " L · " + k3(f.kd) + " KD") : tile("⛽", "Fuel bills", na(), "")) +
      (t ? tile("🛣️", "Vehicle trips", t.n, k0(t.km) + " km · " + t.out + " out now") : tile("🛣️", "Vehicle trips", na(), "")) +
      (g ? tile("⚡", "Generator diesel", g.litres + " L", k3(g.kd) + " KD · " + g.pumps + " pumps") : tile("⚡", "Generator diesel", na(), "")));
    h += grp("🛠️ Maintenance", "#/mt", m ? tile("🔧", "Open jobs", m.open, m.working + " being worked on") + tile("🚨", "Urgent open", m.urgent, "", m.urgent ? "bad" : "") +
      tile("📝", "Reported", m.reported, "this month") + tile("✅", "Finished", m.done, "this month") : na());
    h += grp("💼 Sales", "#/sales", sa ? tile("📨", "New inquiries", sa.newN, sa.sent + " proposals sent") + tile("🔁", "Open inquiries", sa.open, sa.due ? sa.due + " to follow up" : "follow-ups up to date", sa.due ? "warn" : "") +
      tile("🏆", "Jobs won", sa.won, k3(sa.wonKD) + " KD a month") : na());
    h += grp("📄 Documents", "#/expiry", d ? tile("⛔", "Expired", d.expired, "staff / vehicle papers", d.expired ? "bad" : "") + tile("⏰", "Expiring ≤ 30 days", d.soon, "", d.soon ? "warn" : "") : na());
    return h;
  }
  // while the owner's figures are still loading, look again every 3 s and redraw once when they are ready (one timer, no listeners)
  function waitHome() {
    if (Z.hw) return;
    var n = 0;
    Z.hw = setInterval(function () {
      n++;
      var S = null; try { S = compute(ymNow()); } catch (x) {}
      if ((S && !S.wait) || n > 40) {
        clearInterval(Z.hw); Z.hw = null;
        if (S && !S.wait) { Z.hc = { t: Date.now(), ym: ymNow(), S: S }; var hh = location.hash || ""; if ((hh === "" || hh === "#" || hh === "#/") && !(A.busy && A.busy())) A.refresh(); }
      }
    }, 3000);
  }
  /** Home card for the main owner and the allowed people (Ahilan, Taher …): the month's key figures, tap = full dashboard. */
  function homeCard() {
    A = window.EZApp; watch();
    if (!can()) return "";
    var S = null, live = false;
    if (isMain()) {
      // working the figures out reads every note and cost, so the Home card re-uses them for 30 s
      if (!Z.hc || Z.hc.S.wait || Date.now() - Z.hc.t > 30000 || Z.hc.ym !== ymNow()) Z.hc = { t: Date.now(), ym: ymNow(), S: compute(ymNow()) };
      S = Z.hc.S; if (S.wait) { S = null; waitHome(); } else live = true; // 8.9.137: no save from Home (each save redrew the page – it jumped)
    }
    if (!S) S = Z.sums[ymNow()] || null;
    if (!S) { // same size as the full card, so nothing below moves when the figures arrive
      var ph = function (l) { return '<div class="bz-hk"><small>' + l + "</small><b>…</b><em>&nbsp;</em></div>"; };
      return '<a class="bz-home" href="#/biz"><div class="bz-tag">📊 BUSINESS DASHBOARD</div><div class="bz-hupd">' + (Z.err ? e(Z.err) : "Loading the figures…") + "</div>" + space(null) +
        '<div class="bz-hks">' + ph("Revenue") + ph("Expenses") + ph("Contribution") + ph("Outstanding") + ph("Goods notes") + ph("On site now") + "</div>" +
        '<div class="bz-hact">&nbsp;</div><div class="bz-hgo">Open full dashboard →</div></a>';
    }
    var O = S.ops || {}, w = O.wh, p = O.people, old = !live && Date.now() - num(S.at) > 86400000;
    var k = function (l, v, sub, cls) { return '<div class="bz-hk' + (cls ? " " + cls : "") + '"><small>' + l + "</small><b>" + v + "</b>" + (sub ? "<em>" + sub + "</em>" : "") + "</div>"; };
    return '<a class="bz-home" href="#/biz"><div class="bz-tag">📊 BUSINESS DASHBOARD · ' + e(monName(S.ym).toUpperCase()) + "</div>" +
      '<div class="bz-hupd' + (old ? " old" : "") + '">' + (live ? "● Live" : (old ? "⚠ Not updated for " : "Updated ") + e(ago(num(S.at)))) + "</div>" +
      space(S) + '<div class="bz-hks">' +
      k("Revenue", S.hasRev ? k3(S.rev) : '<span class="bz-na">No invoices yet</span>', "KD · invoices") +
      k("Expenses", k3(S.cost), S.unpaidCost > 0 ? k3(S.unpaidCost) + " not paid yet" : "KD · all costs", S.unpaidCost > 0 ? "warn" : "") +
      k("Contribution", S.hasRev ? k3(S.contrib) : '<span class="bz-na">No invoices yet</span>', S.margin == null ? "revenue − site costs" : S.margin.toFixed(1) + "% margin") +
      k("Outstanding", k3(S.out), S.overdue > 0 ? k3(S.overdue) + " overdue" : "nothing overdue", S.overdue > 0 ? "warn" : "") +
      k("Goods notes", w ? w.inN + " IN · " + w.outN + " OUT" : "—", w ? k0(w.inCbm) + " CBM in · " + k0(w.outCbm) + " out" : "") +
      k("On site now", p ? p.onSite : "—", p ? "of " + p.staff + " staff" : "") +
      "</div>" + (S.actions && S.actions.length ? '<div class="bz-hact">⚠ ' + S.actions.length + " thing" + (S.actions.length > 1 ? "s" : "") + " " + (S.actions.length > 1 ? "need" : "needs") + " attention</div>" : '<div class="bz-hact">✅ Nothing needs attention</div>') +
      '<div class="bz-hgo">Open full dashboard →</div></a>';
  }
  /* 8.9.141 (owner: "dashboard CBM wise, data automatically from warehouse capacity – some customers we charge per SQM"): space block */
  /* 8.9.142 (owner: "CBM wise as default; some customers we gave SQM – select and view SQM too"): 📦 CBM (default) / ⬛ SQM switch,
     remembered on the phone (localStorage ezstaff-bzunit); customers of each warehouse listed under its bar (tap the warehouse) */
  function unit() { if (!Z.unit) { try { Z.unit = localStorage.getItem("ezstaff-bzunit") || "cbm"; } catch (x) { Z.unit = "cbm"; } } return Z.unit === "sqm" || Z.unit === "shelf" ? Z.unit : "cbm"; }
  function space(S, noKd) {
    var p = S && S.space, W = whs(), u = unit(), sq = u === "sqm", sh = u === "shelf";
    var t = function (l, v, sub, cls) { return '<div class="bz-sp' + (cls ? " " + cls : "") + '"><small>' + l + "</small><b>" + v + "</b><em>" + (sub || "&nbsp;") + "</em></div>"; };
    var h = '<div class="bz-spt"><span>📦 SPACE <i>from Warehouse capacity</i></span><span class="bz-unit"><button type="button" data-bzu="cbm" class="' + (sq || sh ? "" : "on") + '">📦 CBM</button><button type="button" data-bzu="sqm" class="' + (sq ? "on" : "") + '">⬛ SQM</button><button type="button" data-bzu="shelf" class="' + (sh ? "on" : "") + '">🗄 Shelves</button></span></div>' +
      (p && p.nC != null ? '<div class="bz-chg">Charged by: <b>📦 CBM ' + p.nC + "</b> · <b>⬛ SQM " + p.nS + "</b> · <b>🗄 Shelves " + p.nH + "</b>" + (p.nK ? " · <b>🚛 Containers " + p.nK + "</b>" : "") + " customers</div>" : "") + '<div class="bz-sps">';
    if (sh) {
      var hasSh = p && num(p.shLocs) > 0;
      h += t("Total", p ? (hasSh ? k0(p.shLocs) : "–") : "…", "shelves") + t("Customers", p ? k0(p.shCu || 0) : "…", "charged", "oc") +
        t("Booked", p ? k0(p.shLk || 0) : "…", "locked", "bk") + t("Free", p ? (hasSh ? k0(p.shAv) : "–") : "…", hasSh ? Math.round(num(p.shOcc) / p.shLocs * 100) + "% used" : "upload shelves in capacity", "fr");
    } else if (!sq) {
      h += t("Total", p ? k0(p.total) : "…", "CBM") + t("Occupied", p ? k0(p.used) : "…", p ? p.cust + " customers" : "", "oc") +
        t("Booked", p ? k0(p.res) : "…", "CBM shelves", "bk") + t("Free", p ? k0(p.free) : "…", p && p.pct != null ? p.pct.toFixed(0) + "% full" : "", "fr");
    } else {
      var su = p ? num(p.sqmCu != null ? p.sqmCu : p.sqmUsed) : 0, sb = p ? num(p.sqmBk) : 0, sf = p ? Math.max(num(p.sqm) - su - sb, 0) : 0;
      h += t("Total", p ? (p.sqm > 0 ? k0(p.sqm) : "–") : "…", "SQM") + t("Customers", p ? k0(su) : "…", "SQM charged", "oc") +
        t("Booked", p ? k0(sb) : "…", "SQM shelves", "bk") + t("Free", p ? (p.sqm > 0 ? k0(sf) : "–") : "…", p && p.sqm > 0 ? Math.round((su + sb) / p.sqm * 100) + "% used" : "set SQM in capacity", "fr");
    }
    h += "</div>";
    var rows = p ? (S.sites || []) : W.map(function (w) { return { name: w.name }; });
    h += '<div class="bz-spw">' + rows.map(function (s) {
      var q, sub, right = "";
      if (sh) {
        q = s.shLocs > 0 ? num(s.shOcc) / s.shLocs * 100 : 0;
        sub = !p ? "…" : s.shLocs > 0 ? k0(s.shAv) + " free of " + k0(s.shLocs) + " shelves" + (s.shLk ? " · " + k0(s.shLk) + " locked" : "") : s.shLk ? k0(s.shLk) + " locked shelves · shelf list not uploaded" : "Shelves not set up in Warehouse capacity";
        if (p && s.shLocs > 0) right = Math.round(Math.max(0, Math.min(100, q))) + "%";
      } else if (!sq) {
        q = s.pct == null ? 0 : s.pct;
        sub = !p ? "…" : s.total ? k0(s.avail) + " free of " + k0(s.total) + " CBM" + (s.kdCbm != null && !noKd ? " · " + k3(s.kdCbm) + " KD / CBM" : "") : "CBM not set up in Warehouse capacity";
        if (p && s.total) right = Math.round(Math.max(0, Math.min(100, q))) + "%";
      } else {
        var us = num(s.sqmCu != null ? s.sqmCu : s.sqmUsed) + num(s.sqmBk);
        q = s.sqm > 0 ? us / s.sqm * 100 : 0;
        sub = !p ? "…" : s.sqm > 0 ? k0(Math.max(s.sqm - us, 0)) + " free of " + k0(s.sqm) + " SQM" : us > 0 ? k0(us) + " SQM charged · total SQM not set" : "No SQM set in Warehouse capacity";
        if (p && s.sqm > 0) right = Math.round(Math.max(0, Math.min(100, q))) + "%";
      }
      q = Math.max(0, Math.min(100, q)); var cls = q >= 95 ? "bad" : q >= 80 ? "warn" : "ok";
      // 8.9.147: each view lists the customers charged that way (CBM view: also others that hold goods, with their own unit)
      var un = function (c) { return c.unit || "cbm"; };
      var cu = (s.custs || []).filter(function (c) { return sh ? un(c) === "shelf" : sq ? un(c) === "sqm" || (!c.unit && c.sqm > 0) : c.cbm > 0.0005 || un(c) === "cbm"; })
        .sort(function (a, b) { return sh ? num(b.shelves) - num(a.shelves) : sq ? b.sqm - a.sqm : b.cbm - a.cbm; });
      var val = function (c) {
        var main = sh ? k0(c.shelves) + " shelves" : sq ? k0(c.sqm) + " SQM" : k3(c.cbm) + " CBM", tag = "";
        if (!sh && !sq && un(c) !== "cbm") tag = '<em class="bz-ut">' + (un(c) === "cont" ? "🚛 Containers" : un(c) === "sqm" ? "⬛ " + k0(c.sqm) + " SQM" : "🗄 " + k0(c.shelves) + " shelves") + "</em>";
        if ((sh || sq) && c.cbm > 0.0005) tag = '<em class="bz-ut">' + k3(c.cbm) + " CBM</em>";
        return "<b>" + main + "</b>" + tag;
      };
      var list = cu.length ? '<div class="bz-swc">' + cu.slice(0, 12).map(function (c) { return "<div><span>" + e(c.name) + "</span><span class=\"bz-swv\">" + val(c) + "</span></div>"; }).join("") + (cu.length > 12 ? '<div class="sub">+ ' + (cu.length - 12) + " more</div>" : "") + "</div>" : "";
      var head = '<div class="bz-swh"><b>' + e(s.name) + (cu.length ? ' <i>· ' + cu.length + " customer" + (cu.length > 1 ? "s" : "") + " ▾</i>" : "") + "</b><span>" + right + "</span></div>" +
        '<div class="bz-swb ' + cls + '"><i style="width:' + q + '%"></i></div><small>' + sub + "</small>";
      return list ? '<details class="bz-sw"><summary>' + head + "</summary>" + list + "</details>" : '<div class="bz-sw">' + head + "</div>";
    }).join("") + "</div>";
    return h;
  }
  function head(list, cur) { // newest month first in the list
    var i = list.indexOf(cur), b = function (m, t, l) { return '<button type="button" data-bz="ym" data-v="' + (m || "") + '" aria-label="' + l + '"' + (m ? "" : " disabled") + ">" + t + "</button>"; };
    return '<div class="whd-top"><div><h1>Business dashboard</h1><p class="sub">All warehouses · KWD</p></div><div class="whd-mon">' + b(list[i + 1], "‹", "Month before") + "<b>" + e(monName(cur)) + "</b>" + b(i > 0 ? list[i - 1] : "", "›", "Next month") + "</div></div>";
  }
  function view() {
    watch();
    if (!Z.cfgOk && !isMain()) return '<div class="card empty"><b>Loading…</b></div>';
    if (!can()) return '<div class="card empty"><b>The business dashboard is only for EZ Management and the people it allows.</b></div>';
    var main = isMain(), months = [];
    if (main) { for (var i = 0; i < 12; i++) months.push(ymAdd(ymNow(), -i)); }
    else months = Object.keys(Z.sums).sort().reverse();
    if (!Z.ym || months.indexOf(Z.ym) < 0) Z.ym = months[0] || ymNow();
    var h = (main ? '<div class="bz-tabs"><button class="' + (Z.tab !== "acc" ? "on" : "") + '" data-bz="tab" data-v="dash">📊 Dashboard</button><button class="' + (Z.tab === "acc" ? "on" : "") + '" data-bz="tab" data-v="acc">🔒 Access</button></div>' : "");
    if (Z.err) h += '<div class="banner bad">' + e(Z.err) + "</div>";
    if (main && Z.tab === "acc") return h + accView();
    h += head(months, Z.ym);
    if (main) {
      var S = compute(Z.ym);
      if (S.wait) return h + '<div class="card empty"><b>' + e(S.wait) + "</b></div>";
      save(S);
      h += '<div class="bz-own"><button class="btn small" data-bz="past">✍️ Revenue before the app (typed)</button><span class="sub">Saved for ' + e(viewers()) + " · " + (Z.sums[Z.ym] ? "updated " + e(ago(num(Z.sums[Z.ym].at))) : "not yet") + "</span></div>";
      return h + render(S, true);
    }
    var D = Z.sums[Z.ym];
    if (!D) return h + '<div class="card empty"><b>No figures yet.</b><p class="sub">EZ Management\'s app saves them when it opens.</p></div>';
    if (Date.now() - num(D.at) > 86400000) h += '<div class="banner bad">⚠ These figures are from ' + e(ago(num(D.at))) + " – not up to date. They refresh when EZ Management opens the app.</div>";
    return h + render(D, false);
  }
  function viewers() { var c = Z.cfg || {}, n = (c.uids || []).map(function (u) { return (c.names || {})[u] || "?"; }); return n.length ? n.join(", ") : "nobody yet (🔒 Access)"; }

  /* ---------- access + typed revenue (main owner) ---------- */
  function cfgSet(patch, text) {
    patch.log = FV().arrayUnion({ at: Date.now(), by: me().name || "", text: text });
    return db().collection("bizcfg").doc("main").set(patch, { merge: true }).catch(function (er) { A.toast(/permission/i.test((er && er.message) || "") ? "Not allowed – publish the new Firebase rules (bizcfg)." : (er && er.message) || ""); });
  }
  function people() { return (A.st.users || []).filter(function (u) { return u.uid && !u.pending && u.active !== false && u.uid !== me().uid; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); }); }
  function accView() {
    var c = Z.cfg || {}, uids = c.uids || [];
    return '<div class="card"><h3 style="margin:0 0 6px">🔒 Who sees the business dashboard</h3><p class="sub" style="margin:0 0 10px">You, and the people you add here. They see the figures only (revenue, costs, contribution, outstanding, space) – never invoices, salaries or bills.</p>' +
      (uids.length ? uids.map(function (u) { return '<div class="cm-acc"><span>👤 ' + e((c.names || {})[u] || u) + '</span><button class="btn small bad" data-bz="del" data-v="' + e(u) + '">Remove</button></div>'; }).join("") : '<p class="sub">Only you for now.</p>') +
      '<button class="btn small primary" data-bz="add" style="margin-top:10px">+ Allow a person</button></div>' +
      ((c.log || []).length ? '<details class="card"><summary>🗂 Record (' + c.log.length + ")</summary>" + c.log.slice().reverse().map(function (r) { return "<div><b>" + e(A.fmtDate(A.dateOf(r.at))) + "</b> · " + e(r.by || "") + " – " + e(r.text || "") + "</div>"; }).join("") + "</details>" : "");
  }
  function addSheet() {
    var have = (Z.cfg && Z.cfg.uids) || [], opts = people().filter(function (u) { return have.indexOf(u.uid) < 0; });
    A.sheet('<h2>Allow a person</h2><div class="field"><label>Person</label><select id="bz-u">' + opts.map(function (u) { return '<option value="' + e(u.uid) + '">' + e(u.name || u.email) + "</option>"; }).join("") + "</select></div>" +
      '<p class="sub">They will see the business dashboard figures.</p><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="bz-ok">Allow</button></div>', function (box, close) {
      box.querySelector("#bz-ok").addEventListener("click", function () {
        var uid = box.querySelector("#bz-u").value; if (!uid) return;
        var u = people().filter(function (x) { return x.uid === uid; })[0] || {}, names = {}; names[uid] = u.name || u.email || "";
        cfgSet({ uids: FV().arrayUnion(uid), names: names }, "allowed " + names[uid]).then(close);
      });
    });
  }
  function pastSheet() {
    var W = whs(), past = (Z.cfg && Z.cfg.past) || {};
    var form = function (m) { var p = past[m] || {}; return W.map(function (w) { var v = p[w.id]; return '<div class="field"><label>' + e(w.name) + ' (KD)</label><input type="number" step="0.001" min="0" inputmode="decimal" data-pw="' + e(w.id) + '" value="' + (v === undefined || v === null ? "" : e(v)) + '" placeholder="no data"></div>'; }).join(""); };
    var mo = []; for (var i = 1; i <= 24; i++) mo.push(ymAdd(ymNow(), -i));
    A.sheet('<h2>✍️ Revenue before the app</h2><p class="sub">For months whose invoices were made outside the app: the revenue of each site (by service month). Leave a box empty = no data. When a site has app invoices for that month, only the app invoices count.</p>' +
      '<div class="field"><label>Month</label><select id="bz-pm" data-nosearch>' + mo.map(function (m) { return '<option value="' + m + '">' + monName(m) + (past[m] ? " ✓" : "") + "</option>"; }).join("") + "</select></div><div id=\"bz-pf\">" + form(mo[0]) + "</div>" +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="bz-ps">Save</button></div>', function (box, close) {
      var sel = box.querySelector("#bz-pm");
      sel.addEventListener("change", function () { box.querySelector("#bz-pf").innerHTML = form(sel.value); });
      box.querySelector("#bz-ps").addEventListener("click", function () {
        var m = sel.value, o = {}, bad = "";
        box.querySelectorAll("[data-pw]").forEach(function (x) { var v = x.value.trim(); if (v === "") return; if (!(Number(v) >= 0)) bad = "Amounts must be 0 or more"; o[x.getAttribute("data-pw")] = r3(v); });
        if (bad) { A.toast(bad); return; }
        var patch = { past: {} }; patch.past[m] = o;
        var ref = db().collection("bizcfg").doc("main");
        ref.update(new firebase.firestore.FieldPath("past", m), o).catch(function () { return ref.set(patch, { merge: true }); })
          .then(function () { return cfgSet({}, "typed revenue " + monName(m) + ": " + Object.keys(o).map(function (k) { return k + " " + k3(o[k]); }).join(", ")); })
          .then(function () { A.toast("Saved"); close(); });
      });
    });
  }

  // CBM / SQM switch (also inside the Home card link: stop the link, open nothing)
  document.addEventListener("click", function (ev) {
    var u = ev.target.closest("[data-bzu]"); if (!u) return;
    ev.preventDefault(); ev.stopPropagation();
    Z.unit = u.getAttribute("data-bzu"); try { localStorage.setItem("ezstaff-bzunit", Z.unit); } catch (x) {}
    A = window.EZApp; A.refresh();
  }, true);
  // a customer list opened inside the Home card link: open / close it, not the dashboard
  document.addEventListener("click", function (ev) {
    var sm = ev.target.closest(".bz-home summary"); if (!sm) return;
    ev.preventDefault(); ev.stopPropagation(); var d = sm.parentNode; d.open = !d.open;
  }, true);
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-bz]"); if (!b || !/^#\/biz/.test(location.hash)) return;
    var k = b.getAttribute("data-bz"), v = b.getAttribute("data-v");
    if (k === "ym") { if (v) { Z.ym = v; A.refresh(); } }
    else if (k === "pt") { Z.pt = v; var g = document.getElementById("bz-rv"); if (g) { g.innerHTML = graph(Z.trend || []); var f = g.querySelector(".pt.on"); if (f) f.focus({ preventScroll: true }); } }
    else if (k === "tab") { Z.tab = v; A.refresh(); }
    else if (k === "add") addSheet();
    else if (k === "past") pastSheet();
    else if (k === "del") {
      var nm = ((Z.cfg || {}).names || {})[v] || "";
      if (!window.confirm("Remove " + nm + " from the business dashboard?")) return;
      cfgSet({ uids: FV().arrayRemove(v) }, "removed " + nm);
    }
  });

  window.EZBiz = { compute: function (ym) { A = window.EZApp; return compute(ym); }, can: function () { return can(); },
    home: function () { try { A = window.EZApp; return homeCard(); } catch (x) { return ""; } },
    // 8.9.144 (owner: "Ahilan and Taher – only the business intelligence dashboard on their Home"): people on the Access list (not the owners)
    // remembered on the phone, so Home doesn't show the full dashboard first and then jump while the access list loads
    only: function () {
      try {
        A = window.EZApp; var u = A.st.user || {}, k = "ezstaff-bizonly-" + (u.uid || "");
        if (!u.uid || isMain() || (A.canPeople && A.canPeople())) return false;
        if (!Z.cfgOk) { watch(); return localStorage.getItem(k) === "1"; }
        var v = can(); try { localStorage.setItem(k, v ? "1" : "0"); } catch (x) {}
        return v;
      } catch (x) { return false; }
    } };
  // 8.9.136 (owner: "display on Taher's and Ahilan's main page, on their Home"): card right under the sliders
  (window.EZModules = window.EZModules || []).push({ bannersHigh: true, banners: function () { try { A = window.EZApp; if (A.isOffice && A.isOffice()) return ""; return homeCard(); } catch (x) { return ""; } } }); // office dashboards show it right under the header (app.js)
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { biz: function () { A = window.EZApp; return view(); } },
    menu: function () {
      A = window.EZApp; watch();
      return can() ? [{ href: "#/biz", label: "Business dashboard", icon: A.ICON.chart || A.ICON.money, note: "🔒 Revenue, costs, contribution by site, outstanding, free space" }] : [];
    },
    subscribe: function (st, add) {
      A = window.EZApp; watch();
      add(function () { stop(); });
      // the main owner's app keeps the summaries fresh for the people he allowed (this month + last month, every 30 min)
      if (Z.timer) clearInterval(Z.timer);
      Z.timer = setInterval(function () { try { auto(); } catch (x) {} }, 300000); // every 5 min, saved only when a figure changed
      setTimeout(function () { try { auto(); } catch (x) {} }, 45000);
    }
  });
})();
