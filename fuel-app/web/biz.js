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
 *                 debtors [{name, bal, od, days}], trend [{ym, rev, cost}], actions [{t, n, kd}], capOk}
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
      Z.sums = {}; s.docs.forEach(function (d) { Z.sums[d.id] = d.data(); }); Z.err = ""; A.refresh();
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
    var capBy = {}; (cap || []).forEach(function (c) { capBy[c.id] = c; });
    var sites = W.map(function (w) {
      var rv = R.by[w.id], c = r3(siteCost[w.id] || 0), cb = capBy[w.id];
      var rev = rv.v == null ? null : r3(rv.v), con = rev == null ? null : r3(rev - c);
      return { id: w.id, name: w.name, rev: rev, src: rv.src, cost: c, contrib: con, margin: rev ? Math.round(con / rev * 1000) / 10 : null,
        avail: cb && cb.setup ? r3(cb.avail) : null, total: cb && cb.setup ? r3(cb.total) : null, pct: cb && cb.setup ? Math.round(cb.pct * 10) / 10 : null };
    });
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
    var siteRevT = r3(siteRev + R.noWh), contrib = r3(siteRev - siteC);
    return {
      ym: ym, rev: siteRevT, revN: R.n, noWh: r3(R.noWh), cost: r3(rep.total), siteCost: r3(siteC), shared: r3(shared), unpaidCost: r3(unpaid),
      contrib: contrib, margin: siteRev ? Math.round(contrib / siteRev * 1000) / 10 : null, result: r3(siteRevT - rep.total),
      out: r3(out), overdue: r3(od), overdueN: odN, avail: cap ? r3(cap.reduce(function (t, c) { return t + (c.setup ? c.avail : 0); }, 0)) : null,
      total: cap ? r3(cap.reduce(function (t, c) { return t + (c.setup ? c.total : 0); }, 0)) : null, capOk: !!cap,
      sites: sites, aging: ag, debtors: debtors, trend: trend, actions: actions, hasRev: sites.some(function (s) { return s.rev != null; }) || R.noWh > 0
    };
  }
  function sig(S) { var c = Object.assign({}, S); delete c.at; delete c.by; delete c.byUid; return JSON.stringify(c); }
  function save(S, force) {
    if (!isMain() || !S || S.wait) return Promise.resolve();
    var k = sig(S), last = Z.lastSave[S.ym], old = Z.sums[S.ym];
    if (!force && last === k) return Promise.resolve();
    if (!force && old && sig(old) === k && Date.now() - num(old.at) < 3600000) { Z.lastSave[S.ym] = k; return Promise.resolve(); }
    if (!S.capOk && old && old.capOk) { S = Object.assign({}, S, { avail: old.avail, total: old.total }); }
    Z.lastSave[S.ym] = k;
    var data = JSON.parse(JSON.stringify(S)); data.at = Date.now(); data.by = me().name || ""; data.byUid = me().uid || "";
    return db().collection("bizsum").doc(S.ym).set(data).catch(function (er) { Z.lastSave[S.ym] = ""; Z.err = /permission/i.test((er && er.message) || "") ? "Could not save for the people you allowed – publish the new Firebase rules (bizsum)." : (er && er.message) || ""; A.refresh(); });
  }
  function auto() {
    if (!isMain()) return;
    [ymNow(), ymAdd(ymNow(), -1)].forEach(function (m) { var S = compute(m); if (!S.wait && S.capOk) save(S); });
  }

  /* ---------- page ---------- */
  function card(label, val, sub, cls) { return '<div class="bz-k' + (cls ? " " + cls : "") + '"><small>' + e(label) + "</small><b>" + val + "</b>" + (sub ? "<em>" + sub + "</em>" : "") + "</div>"; }
  function kd(v) { return v == null ? '<span class="bz-na">No data</span>' : k3(v); }
  function render(S, live) {
    var h = "", ym = S.ym;
    h += '<div class="bz-hero"><div class="bz-tag">EXECUTIVE VIEW · ALL SITES · ' + e(monName(ym).toUpperCase()) + " · KWD</div><h1>Business dashboard</h1>" +
      '<div class="bz-upd">' + (live ? "● Live – worked out now from invoices, costs and capacity" : "Updated " + e(ago(num(S.at))) + " · " + e(A.fmtDate(A.dateOf(num(S.at)))) + (S.by ? " by " + e(S.by) : "")) + "</div>" +
      '<div class="bz-ks">' +
      card("Revenue", S.hasRev ? k3(S.rev) : '<span class="bz-na">No data</span>', S.revN + " invoice" + (S.revN === 1 ? "" : "s") + " · by service month") +
      card("Direct costs (sites)", k3(S.siteCost), "+ " + k3(S.shared) + " shared") +
      card("Site contribution", S.hasRev ? k3(S.contrib) : '<span class="bz-na">No data</span>', "revenue − direct costs") +
      card("Contribution margin", S.margin == null ? '<span class="bz-na">—</span>' : S.margin.toFixed(1) + "%", "contribution ÷ revenue") +
      card("Outstanding invoices", k3(S.out), S.overdue > 0 ? '<span class="bz-red">' + k3(S.overdue) + " overdue</span>" : "nothing overdue", S.overdue > 0 ? "warn" : "") +
      card("Available storage", S.avail == null ? '<span class="bz-na">Not set</span>' : k0(S.avail) + " m³", S.total ? "of " + k0(S.total) + " m³" : "Warehouse capacity") +
      "</div></div>";
    // company result line
    h += '<div class="bz-res"><span>Company result before finance check</span><b class="' + (S.result < 0 ? "neg" : "") + '">' + k3(S.result) + ' KD</b><em>All revenue ' + k3(S.rev) + " − all costs " + k3(S.cost) + (S.unpaidCost > 0 ? " (" + k3(S.unpaidCost) + " not paid yet)" : "") + "</em></div>";
    // sites
    var best = S.sites.filter(function (s) { return s.contrib != null; }).sort(function (a, b) { return b.contrib - a.contrib; })[0];
    var bestM = S.sites.filter(function (s) { return s.margin != null; }).sort(function (a, b) { return b.margin - a.margin; })[0];
    var mx = Math.max.apply(null, S.sites.map(function (s) { return Math.max(s.rev || 0, s.cost); }).concat([1]));
    h += '<div class="section-title"><h2>🏢 Which facility contributes the most?</h2></div><div class="card flush table-wrap"><table class="bz-t"><thead><tr><th>Site</th><th>Revenue</th><th>Costs</th><th>Contribution</th><th>Margin</th><th>Free m³</th></tr></thead><tbody>' +
      S.sites.map(function (s) {
        return "<tr><td><b>" + e(s.name) + "</b>" + (s.src === "typed" ? ' <i class="bz-src">typed</i>' : "") + '<div class="bz-bar"><i class="r" style="width:' + Math.round((s.rev || 0) / mx * 100) + '%"></i><i class="c" style="width:' + Math.round(s.cost / mx * 100) + '%"></i></div></td><td>' + kd(s.rev) + "</td><td>" + k3(s.cost) + '</td><td class="' + (s.contrib < 0 ? "neg" : "") + '">' + kd(s.contrib) + "</td><td>" + (s.margin == null ? "—" : s.margin.toFixed(1) + "%") + "</td><td>" + (s.avail == null ? "—" : k0(s.avail) + (s.pct != null ? '<small> · ' + s.pct.toFixed(0) + "% full</small>" : "")) + "</td></tr>";
      }).join("") +
      (S.noWh ? '<tr class="bz-warn"><td>Invoices without a site</td><td>' + k3(S.noWh) + "</td><td>–</td><td>–</td><td>–</td><td>–</td></tr>" : "") +
      '<tr class="bz-sh"><td>Shared costs <small>(office, accommodation, vehicles, no warehouse)</small></td><td>–</td><td>' + k3(S.shared) + "</td><td>–</td><td>–</td><td>–</td></tr>" +
      "</tbody></table></div>" +
      (best ? '<p class="bz-note">In ' + e(monName(ym)) + ", <b>" + e(best.name) + "</b> gives the most contribution (" + k3(best.contrib) + " KD)" + (bestM && bestM !== best ? "; <b>" + e(bestM.name) + "</b> keeps the highest share of its revenue (" + bestM.margin.toFixed(1) + "%)" : "") + ". Check free space and demand before deciding where to grow.</p>" : '<p class="bz-note">No revenue for ' + e(monName(ym)) + " yet – make the invoices (Billing check → Make invoice) and choose each invoice's warehouse.</p>");
    // trend
    var tm = Math.max.apply(null, S.trend.map(function (t) { return Math.max(t.rev || 0, t.cost || 0); }).concat([1]));
    h += '<div class="section-title"><h2>📈 Last 6 months</h2><span class="bz-leg"><i class="r"></i>Revenue <i class="c"></i>Costs</span></div><div class="card bz-tr">' +
      S.trend.map(function (t) {
        return '<div class="bz-tm"><div class="bz-cols"><i class="r" style="height:' + (t.rev == null ? 0 : Math.max(2, Math.round(t.rev / tm * 100))) + '%" title="' + (t.rev == null ? "" : k3(t.rev)) + '"></i><i class="c" style="height:' + (t.cost == null ? 0 : Math.max(2, Math.round(t.cost / tm * 100))) + '%" title="' + (t.cost == null ? "" : k3(t.cost)) + '"></i></div><b>' + e(monShort(t.ym)) + "</b><small>" + (t.rev == null ? "–" : k0(t.rev)) + " / " + (t.cost == null ? "–" : k0(t.cost)) + "</small></div>";
      }).join("") + "</div>";
    // ageing
    var a = S.aging, at = Math.max(1, a.cur + a.a30 + a.a60 + a.a90 + a.a91);
    h += '<div class="section-title"><h2>💰 Outstanding and overdue (today)</h2></div><div class="card"><div class="bz-ag">' +
      [["Not due yet", a.cur, "ok"], ["1–30 days", a.a30, "w1"], ["31–60 days", a.a60, "w2"], ["61–90 days", a.a90, "w3"], ["Over 90 days", a.a91, "w4"]].map(function (x) {
        return '<div class="bz-agc ' + x[2] + '"><small>' + x[0] + "</small><b>" + k3(x[1]) + '</b><i style="width:' + Math.round(x[1] / at * 100) + '%"></i></div>';
      }).join("") + "</div>" +
      (S.debtors.length ? '<table class="bz-t bz-deb"><thead><tr><th>Customer</th><th>Balance</th><th>Overdue</th><th>Days</th></tr></thead><tbody>' + S.debtors.map(function (d) {
        return "<tr><td>" + e(d.name) + "</td><td>" + k3(d.bal) + '</td><td class="' + (d.od > 0 ? "neg" : "") + '">' + (d.od > 0 ? k3(d.od) : "–") + "</td><td>" + (d.days || "–") + "</td></tr>";
      }).join("") + "</tbody></table>" : '<p class="sub" style="margin:8px 0 0">No money owed. 👍</p>') + "</div>";
    // actions
    h += '<div class="section-title"><h2>✅ What needs attention</h2></div><div class="card">' + (S.actions.length ? S.actions.map(function (x) {
      var inner = '<span>' + e(x.t) + "</span><b>" + (x.n > 1 || x.kd ? x.n + (x.kd ? " · " + k3(x.kd) + " KD" : "") : "") + "</b>";
      return x.href && isMain() ? '<a class="bz-act" href="' + x.href + '">' + inner + "</a>" : '<div class="bz-act">' + inner + "</div>";
    }).join("") : '<p class="sub" style="margin:0">Nothing waiting. 👍</p>') + "</div>";
    h += '<p class="bz-foot">Revenue = EZ-INV invoices by service month (cancelled left out) and revenue typed for months before the app. Costs = every entry of Company expenses &amp; audit for the month (paid and waiting). ' +
      "Contribution = revenue − the site's direct costs; shared costs are not split between sites. Net profit only after finance checks the full month.</p>";
    return h;
  }
  function chips(list, cur) {
    return '<div class="bz-mons">' + list.map(function (m) { return '<button class="chip' + (m === cur ? " on" : "") + '" data-bz="ym" data-v="' + m + '">' + e(monShort(m)) + "</button>"; }).join("") + "</div>";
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
    h += chips(months, Z.ym);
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

  document.addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-bz]"); if (!b || !/^#\/biz/.test(location.hash)) return;
    var k = b.getAttribute("data-bz"), v = b.getAttribute("data-v");
    if (k === "ym") { Z.ym = v; A.refresh(); }
    else if (k === "tab") { Z.tab = v; A.refresh(); }
    else if (k === "add") addSheet();
    else if (k === "past") pastSheet();
    else if (k === "del") {
      var nm = ((Z.cfg || {}).names || {})[v] || "";
      if (!window.confirm("Remove " + nm + " from the business dashboard?")) return;
      cfgSet({ uids: FV().arrayRemove(v) }, "removed " + nm);
    }
  });

  window.EZBiz = { compute: function (ym) { A = window.EZApp; return compute(ym); }, can: function () { return can(); } };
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
      Z.timer = setInterval(function () { try { auto(); } catch (x) {} }, 1800000);
      setTimeout(function () { try { auto(); } catch (x) {} }, 45000);
    }
  });
})();
