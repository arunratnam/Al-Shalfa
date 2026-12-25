/*
 * 8.9.183 Warehouse dashboard (owner: "build this kind of dashboard – only what suits our work, with graphs, with our standard"; "customers who
 * hold by SQM, shelves or container must be shown that way, not every customer by CBM"). More → "Warehouse dashboard", #/whd.
 * Only the MAIN EZ Management account (it reads Warehouse capacity and the Billing check price cards). It only READS – nothing is stored or changed.
 * Data: EZCap.summary / heldOn (CBM incl. start CBM), EZInv.notes / expiring, EZSched.biz, EZBill.units (how each customer is charged).
 */
(function () {
  "use strict";
  var A = null, Z = { ym: "", all: {} };
  function e(s) { return A.esc(s); }
  function num(x) { return Number(x) || 0; }
  function k0(x) { return Math.round(num(x)).toLocaleString("en-US"); }
  function k3(x) { return num(x).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function kq(x) { return num(x).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  function can() { A = A || window.EZApp; return !!(A && A.st && A.st.user && A.isMainOwner && A.isMainOwner()); }
  function pad(n) { return ("0" + n).slice(-2); }
  function addYm(ym, n) { var d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1); return d.getFullYear() + "-" + pad(d.getMonth() + 1); }
  function lastDay(ym) { return ym + "-" + pad(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate()); }
  function mon(ym, long) { return new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString("en-GB", long ? { month: "long", year: "numeric" } : { month: "short" }); }
  function svg(p) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + "</svg>"; }
  var IC = { box: svg('<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>'), "in": svg('<path d="M12 3v11M7.5 10 12 14.5 16.5 10M4 20h16"/>'), out: svg('<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4 20h16"/>'),
    ppl: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 5a3.5 3.5 0 0 1 0 7M18 14.5c2.2.8 3.5 2.7 3.5 5.5"/>') };

  /** one line per customer and way of charging: price card first; no card = locked / typed SQM or shelves in Warehouse capacity, else CBM */
  function customers(cap) {
    var by = {}, B = window.EZBill, names = {}, G = { cbm: [], sqm: [], space: [], cont: [] };
    ((window.EZWh && EZWh.customers && EZWh.customers()) || []).forEach(function (c) { names[c.id] = c.name; });
    cap.forEach(function (w) { (w.custs || []).forEach(function (c) {
      var r = by[c.cid] || (by[c.cid] = { cid: c.cid, name: c.name, cbm: 0, sqm: 0, shelves: 0, unit: "" });
      r.cbm += num(c.cbm); r.sqm += num(c.sqm); r.shelves += num(c.shelves); if (!r.unit || r.unit === "cbm") r.unit = c.unit;
    }); });
    B.cards().forEach(function (id) { if (!by[id] && names[id] && B.units(id).some(function (u) { return u.n > 0; })) by[id] = { cid: id, name: names[id], cbm: 0, sqm: 0, shelves: 0, unit: "" }; });
    var n = 0, noCard = 0;
    Object.keys(by).forEach(function (id) {
      var r = by[id], us = B.units(id), card = B.hasCard(id);
      if (!card) { noCard++; us = [r.unit === "sqm" ? { u: "sqm", n: r.sqm } : r.unit === "shelf" ? { u: "shelf", n: r.shelves } : { u: "cbm", n: null }]; }
      if (!us.length) us = [{ u: "cbm", n: null }]; // a card whose container / space dates are over: show what is still held
      n++;
      us.forEach(function (u) {
        var v = u.n == null ? r.cbm : num(u.n);
        if (u.u === "cbm" && !(v > 0.0005) && us.length > 1) return;
        var x = { cid: id, name: r.name || names[id] || "Customer", v: v, cbm: r.cbm, svc: B.svc(id), card: card, multi: us.length > 1,
          t: u.u === "cbm" ? k3(v) + " CBM" : u.u === "sqm" ? kq(v) + " SQM" : u.u === "cont" ? u.t : kq(v) + (u.u === "shelf" ? v === 1 ? " shelf" : " shelves" : v === 1 ? " location" : " locations") };
        G[u.u === "shelf" || u.u === "loc" ? "space" : u.u].push(x);
      });
    });
    Object.keys(G).forEach(function (k) { G[k].sort(function (a, b) { return b.v - a.v || a.name.localeCompare(b.name); }); });
    return { G: G, n: n, noCard: noCard };
  }

  /** CBM at each month end, this month = now */
  function line(yms, v) {
    var W = 720, H = 270, L = 52, R = 26, T = 26, B = 30, top = Math.max.apply(null, v.concat([1])), st = Math.pow(10, Math.floor(Math.log(top) / Math.LN10));
    st = top / st > 5 ? st * 2 : top / st > 2 ? st : st / 2;
    var mx = Math.ceil(top / st) * st, X = function (i) { return L + (W - L - R) * i / (v.length - 1); }, Y = function (a) { return T + (H - T - B) * (1 - a / mx); }, i, s = "";
    for (var a = 0; a <= mx + 1e-9; a += st) s += '<path class="gl" d="M' + L + " " + Y(a).toFixed(1) + "H" + (W - R) + '"/><text x="' + (L - 9) + '" y="' + (Y(a) + 5).toFixed(1) + '" text-anchor="end">' + (st < 1 ? a.toFixed(1) : k0(a)) + "</text>";
    var p = v.map(function (y, j) { return X(j).toFixed(1) + "," + Y(y).toFixed(1); }).join(" ");
    s += '<polygon class="ar" points="' + X(0) + "," + Y(0) + " " + p + " " + X(v.length - 1) + "," + Y(0) + '"/><polyline class="ln" points="' + p + '"/>';
    for (i = 0; i < v.length; i++) s += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + e(mon(yms[i])) + "</text>";
    var w = (W - L - R) / (v.length - 1);
    v.forEach(function (y, j) {
      var end = j > v.length - 3;
      s += '<g class="pt' + (j === v.length - 1 ? " on" : "") + '" data-whd="pt"><rect x="' + (X(j) - w / 2).toFixed(1) + '" y="0" width="' + w.toFixed(1) + '" height="' + H + '" fill="transparent"/><circle cx="' + X(j).toFixed(1) + '" cy="' + Y(y).toFixed(1) + '" r="6"/><text class="v" x="' +
        Math.max(L, X(j) + (end ? 10 : 0)).toFixed(1) + '" y="' + Math.max(17, Y(y) - 13).toFixed(1) + '" text-anchor="' + (end ? "end" : j ? "middle" : "start") + '">' + k0(y) + "</text></g>";
    });
    return '<svg class="whd-line" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Goods held in CBM, last 12 months">' + s + "</svg>";
  }
  function donut(parts, n) {
    var C = 2 * Math.PI * 60, o = 0, s = "";
    parts.forEach(function (p) { if (!p[1]) return; var l = C * p[1] / n, g = l < C - 0.01 ? 2.5 : 0; s += '<circle class="' + p[2] + '" cx="80" cy="80" r="60" stroke-dasharray="' + Math.max(l - g, 1).toFixed(2) + " " + (C - Math.max(l - g, 1)).toFixed(2) + '" stroke-dashoffset="' + (-o).toFixed(2) + '" transform="rotate(-90 80 80)"/>'; o += l; });
    return '<svg class="whd-dn" viewBox="0 0 160 160" aria-hidden="true"><circle class="bg" cx="80" cy="80" r="60"/>' + s + '<text class="dv" x="80" y="84" text-anchor="middle">' + n + '</text><text x="80" y="102" text-anchor="middle">' + (n === 1 ? "job" : "jobs") + "</text></svg>";
  }
  function grp(k, title, l) {
    if (!l.length) return "";
    var mx = Math.max.apply(null, l.map(function (x) { return x.v; }).concat([1e-9])), open = Z.all[k], show = open ? l : l.slice(0, 5);
    return '<div class="whd-g ' + k + '"><h3>' + title + "<span>" + l.length + (l.length === 1 ? " customer" : " customers") + "</span></h3>" + show.map(function (x) {
      return '<a class="whd-c" href="#/wh/customer/' + e(x.cid) + '"><span class="l"><b>' + e(x.name) + "</b>" + (x.svc ? '<i class="sv">' + x.svc + "</i>" : "") + (x.card ? "" : '<i class="nc">No price card</i>') + '</span><span class="v">' + e(x.t) +
        (k !== "cbm" && x.cbm > 0.0005 ? "<small>holds " + k3(x.cbm) + " CBM</small>" : "") + '</span><span class="tr"><i style="width:' + Math.max(1.5, x.v / mx * 100).toFixed(1) + '%"></i></span></a>';
    }).join("") + (l.length > 5 ? '<button type="button" class="btn small" data-whd="all" data-v="' + k + '">' + (open ? "Show less" : "Show all " + l.length) + "</button>" : "") + "</div>";
  }
  function view() {
    if (!can()) return '<div class="card"><p class="sub">Only EZ Management (main account) can open this page.</p></div>';
    var td = A.today(), now = td.slice(0, 7), ym = Z.ym && Z.ym <= now ? Z.ym : now, cur = ym === now, yms = [], i;
    var h = '<a class="link back-link" href="#/more">← More</a><div class="whd-top"><div><h1>Warehouse dashboard</h1><p class="sub">All warehouses · only you see this</p></div><div class="whd-mon"><button type="button" data-whd="mon" data-v="-1" aria-label="Month before">‹</button><b>' +
      e(mon(ym, true)) + '</b><button type="button" data-whd="mon" data-v="1" aria-label="Next month"' + (cur ? " disabled" : "") + ">›</button></div></div>";
    if (window.EZBill) EZBill.watch();
    var cap = window.EZCap && EZCap.summary ? EZCap.summary() : null, notes = window.EZInv ? EZInv.notes() : null;
    if (!cap || !notes) return h + '<div class="card empty"><b>Reading the goods notes…</b></div>';
    for (i = 11; i >= 0; i--) yms.push(addYm(now, -i));
    var held = EZCap.heldOn(yms.map(function (m) { return m === now ? "9999-12-31" : lastDay(m); })) || [];
    var used = cap.reduce(function (t, w) { return t + num(w.used); }, 0), setC = cap.filter(function (w) { return w.total > 0; });
    var tot = setC.reduce(function (t, w) { return t + w.total; }, 0), uset = setC.reduce(function (t, w) { return t + num(w.used); }, 0);
    var mine = notes.filter(function (m) { return String(m.date || "").slice(0, 7) === ym; }), sm = function (ty) { var l = mine.filter(function (m) { return m.type === ty; }); return { n: l.length, c: l.reduce(function (t, m) { return t + num((m.totals || {}).cbm); }, 0) }; };
    var IN = sm("in"), OUT = sm("out"), cu = customers(cap), nt = function (n) { return n + (n === 1 ? " note" : " notes") + " in " + mon(ym); };
    var kpi = function (cls, ic, l, v, u, p, hr) { return '<a class="' + cls + '" href="' + hr + '"><em>' + IC[ic] + "</em><span>" + l + "</span><b>" + v + (u ? " <small>" + u + "</small>" : "") + "</b><p>" + p + "</p></a>"; };
    h += '<div class="whd-k">' + kpi("r", "box", "Goods held now", k0(used), "CBM", tot > 0 ? Math.round(uset / tot * 100) + "% of the space set" : "Space not set yet", "#/cap") + kpi("g", "in", "Goods IN", k0(IN.c), "CBM", nt(IN.n), "#/wh") + kpi("a", "out", "Goods OUT", k0(OUT.c), "CBM", nt(OUT.n), "#/wh") +
      kpi("b", "ppl", "Customers now", cu.n, "", cu.noCard ? cu.noCard + " without a price card" : "All have a price card", "#/bill") + "</div>";
    h += '<div class="whd-gr"><section class="card s7"><h2>Goods held</h2><p class="sub">CBM at the end of each month · tap a month to see the figure</p>' + line(yms, held) + "</section>";
    var sc = window.EZSched && EZSched.biz ? EZSched.biz(ym) : null, old = ym < A.dateOf(Date.now() - 60 * 864e5).slice(0, 7);
    h += '<section class="card s5"><h2>Schedule</h2><p class="sub">IN, OUT and site visits in ' + e(mon(ym, true)) + "</p>";
    if (old) h += '<div class="empty">The schedule here goes back 60 days only.</div>';
    else if (!sc) h += '<div class="empty">Loading…</div>';
    else if (!sc.n) h += '<div class="empty">Nothing on the schedule this month.</div>';
    else {
      var ps = [["Done", sc.done, "ok"], ["Working now", sc.working, "am"], ["Scheduled", sc.n - sc.done - sc.working - sc.lateM, "bl"], ["Not finished, late", sc.lateM, "rd"]];
      h += '<a class="whd-do" href="#/sched">' + donut(ps, sc.n) + '<div class="lg">' + ps.map(function (p) { return '<div><i class="' + p[2] + '"></i>' + p[0] + "<b>" + p[1] + "</b></div>"; }).join("") + "</div></a>";
    }
    h += '</section><section class="card s7"><h2>Customers</h2><p class="sub">Each customer the way we charge them, from the price card</p>' + (cu.n ? grp("cbm", "📦 By CBM", cu.G.cbm) + grp("sqm", "⬛ By SQM", cu.G.sqm) + grp("space", "🗄 By shelf / location", cu.G.space) + grp("cont", "🚛 By container", cu.G.cont) : '<div class="empty">No customer goods yet.</div>') + "</section>";
    h += '<div class="s5 whd-col"><section class="card"><h2>Space used</h2><p class="sub">By warehouse</p>' + cap.map(function (w) {
      var ok = w.total > 0, p = ok ? w.used / w.total * 100 : 0, sq = num(w.sqm) > 0 ? " · " + k0(Math.max(num(w.sqmUsed) + num(w.sqmBk), (w.custs || []).reduce(function (t, c) { return t + (c.unit === "sqm" ? num(c.sqm) : 0); }, 0))) + " of " + k0(w.sqm) + " SQM" : "";
      return '<a class="whd-w" href="#/cap"><span><b>' + e(w.name) + "</b><small>" + (ok ? k0(w.used) + " of " + k0(w.total) + " CBM" : k0(w.used) + " CBM held · total not set") + sq + '</small></span><b>' + (ok ? Math.round(p) + "%" : "–") + '</b><span class="tr"><i style="width:' + Math.max(0, Math.min(100, p)).toFixed(1) + '%"></i></span></a>';
    }).join("") + "</section>";
    var ex = EZInv.expiring(30), dd = function (f) { return ex.filter(function (b) { return f(EZInv.daysTo(b.exp)); }).length; };
    h += '<section class="card"><h2>Expiry dates</h2><p class="sub">Batches in store now</p>' + [["x", "Expired", "Return to the customer", dd(function (d) { return d < 0; })], ["w", "Within 7 days", "Release first", dd(function (d) { return d >= 0 && d <= 7; })], ["n", "In 8 to 30 days", "Watch", dd(function (d) { return d > 7; })]].map(function (x) {
      return '<a class="whd-e ' + (x[3] ? x[0] : "n") + '" href="#/inv" data-inv-exp="1"><span><b>' + x[1] + "</b><small>" + x[2] + "</small></span><b>" + x[3] + (x[3] === 1 ? " batch" : " batches") + "</b></a>";
    }).join("") + "</section></div>";
    var wn = {}; cap.forEach(function (w) { wn[w.id] = w.name; });
    var last = notes.slice().sort(function (a, b) { return String(b.date + (b.time || "")).localeCompare(String(a.date + (a.time || ""))) || num(b.createdAt) - num(a.createdAt); }).slice(0, 6);
    h += '<section class="card s12"><h2>Latest goods notes</h2>' + (last.length ? last.map(function (m) {
      return '<a class="whd-n" href="#/wh/m/' + e(m.id) + '"><i class="' + (m.type === "out" ? "out" : "in") + '">' + (m.type === "out" ? "OUT" : "IN") + "</i><span><b>" + e(m.customerName || "Customer") + "</b><small>" + e(m.no || "") + " · " + e(wn[m.warehouse] || m.warehouseName || "") + " · " + e(A.fmtDate(m.date)) + "</small></span><b>" + k3((m.totals || {}).cbm) + " CBM</b></a>";
    }).join("") : '<div class="empty">No goods notes yet.</div>') + "</section></div>";
    return h;
  }
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-whd]");
    if (!el || !can()) return;
    var a = el.getAttribute("data-whd"), v = el.getAttribute("data-v");
    if (a === "mon") { var n = addYm(Z.ym || A.today().slice(0, 7), Number(v)); if (n <= A.today().slice(0, 7)) { Z.ym = n; A.refresh(); } }
    else if (a === "all") { Z.all[v] = !Z.all[v]; A.refresh(); }
    else if (a === "pt") { [].forEach.call(el.parentNode.querySelectorAll(".pt.on"), function (x) { x.classList.remove("on"); }); el.classList.add("on"); }
  });
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { whd: function () { A = window.EZApp; return view(); } },
    menu: function () { A = window.EZApp; return can() ? [{ href: "#/whd", label: "Warehouse dashboard", icon: A.ICON.chart || A.ICON.grid, note: "🔒 Only you · goods held, IN / OUT, space, customers, expiry" }] : []; },
    subscribe: function () { A = window.EZApp; Z.ym = ""; Z.all = {}; }
  });
})();
