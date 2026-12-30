/* EZ-STORAGES – Stock count (8.9.96, owner: "we didn't count stock for a long time – from 1 Jan we need every customer's exact stock";
   counting both ways: shelf by shelf and customer by customer; warehouse staff + office count; EZ Management approve the differences).
   stockcounts/{id} {no SC-YYYY-NNNN (whcounters/sc-YYYY), name, date (stock "as on" – end of that day), note, status counting | approved | cancelled,
     createdAt, createdBy, createdByUid, approvedAt/By/ByUid, adjIds, sum {lines, plus, minus, custs, notCounted}}
   countlines/{countId_hash} one counted item at one place {countId, wh, loc, cust, custName, ik, desc, pkg, per, sku, exp, qty, loose, cbmEa, found, by, byUid, at}
     or a shelf marker {countId, kind "shelf", wh, loc, n, by, byUid, at} (shelf counted). Same item + place = same doc (counted again = changed, never twice).
   Counting is blind: counters see the items, never the app's quantity. Review (office / owners): app stock as on the count date vs counted.
   Approve (owners): stockadj/{id} per customer {kind "adj", countId, no, date, time "23:59", lines [{ik, desc, pkg, per, sku, wh, loc, diff, cbmEa}], status done}
   – inventory.js puts / takes the difference on each batch, so every stock page, report, map and Goods OUT follows. Cancel approval = adj cancelled. */
(function () {
  "use strict";
  var A;
  var K = { list: null, err: "", lines: {}, linesOf: "", unsub: null, tab: "shelf", wh: "", q: "", rev: null, revOf: "", revF: "diff", saving: false, dirty: false, typed: {}, placeOf: "" };
  function e(s) { return A.esc(s); }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function q2(x) { return String(Math.round((Number(x) || 0) * 100) / 100); }
  function norm(s) { return String(s || "").trim().toLowerCase().replace(/\s+/g, " "); }
  function whList() { return A.tcfg().warehouses || []; }
  function whName(id) { var w = whList().filter(function (x) { return x.id === id; })[0]; return w ? w.name : id || ""; }
  function pkgName(k) { return (A.P && A.P.PKG && A.P.PKG[k]) || k || ""; }
  function fq(q, per) { return EZInv.fq(q, per); }
  function me() { return A.st.user || {}; }
  function canCount() { var u = me(); return !!A.st.user && !u.pending && u.active !== false && ((A.hasWh && A.hasWh()) || A.isOffice() || A.canPeople()); }
  function canStart() { return A.isOffice() || A.canPeople(); }
  function canReview() { return A.isOffice() || A.canPeople(); }
  function canApprove() { return A.canPeople(); }
  function hash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36) + s.length.toString(36); }
  function lineId(cid, k) { return cid + "_" + hash(k); }
  function placeKey(wh, loc) { return wh + "|" + (loc || ""); }
  function bkey(cust, wh, ik, loc) { return cust + "|" + wh + "|" + ik + "|" + (loc || ""); }
  function units(x) { var per = Number(x.per) || 0; return (Number(x.qty) || 0) + (per > 1 && Number(x.loose) > 0 ? Number(x.loose) / per : 0); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function cur(id) { return (K.list || []).filter(function (c) { return c.id === id; })[0]; }
  function denied(x) { return x && (x.code === "permission-denied" || /permission/i.test(x.message || "")); }
  function errMsg(x) { return denied(x) ? "The new Firebase rules are not published yet – tell EZ Management (Stock count)." : (x && x.message) || String(x); }

  // ------------------------------------------------------------------ data

  /** the live stock (all customers), batches that hold goods now */
  function live() { return (EZInv.live() || []).filter(function (b) { return b.qty > 1e-9; }); }
  function watchLines(id) {
    if (K.linesOf === id) return;
    if (K.unsub) { K.unsub(); K.unsub = null; }
    K.linesOf = id; K.lines = {}; K.linesReady = false;
    K.unsub = A.S.db().collection("countlines").where("countId", "==", id).onSnapshot(function (s) {
      var m = {};
      s.docs.forEach(function (d) { var x = d.data(); x.id = d.id; m[d.id] = x; });
      K.lines = m; K.linesReady = true; K.rev = null;
      A.refresh();
    }, function (x) { K.linesReady = true; K.linesErr = errMsg(x); A.refresh(); });
  }
  function lineList() { return Object.keys(K.lines).map(function (k) { return K.lines[k]; }); }
  function itemLines() { return lineList().filter(function (l) { return l.kind !== "shelf"; }); }
  function shelfDone(wh, loc) { var x = K.lines[lineId(K.linesOf, "S|" + placeKey(wh, loc))]; return x || null; }
  function counted(cust, wh, ik, loc) { return K.lines[lineId(K.linesOf, bkey(cust, wh, ik, loc))] || null; }

  // ------------------------------------------------------------------ home

  function viewHome() {
    var h = back("#/inv", "Stock") + '<div class="mvx-hero sc-hero"><div class="sc-hero-ic">📋</div><h1>Stock count</h1><p>Count every customer’s goods – shelf by shelf or customer by customer. EZ Management approves the differences, then the app’s stock is exactly what you counted.</p></div>';
    if (K.err) h += '<div class="banner warn">' + e(K.err) + "</div>";
    if (!K.list) return h + '<div class="card empty"><b>Loading…</b></div>';
    if (canStart()) h += '<div class="btn-row" style="margin:0 0 14px"><button class="btn primary" data-sc="start">＋ Start a stock count</button></div>';
    if (!K.list.length) return h + '<div class="card empty"><b>No stock count yet</b>' + (canStart() ? "Tap “Start a stock count”. Pick the date the stock is counted on (e.g. 31 Dec 2026 = the stock on 1 Jan)." : "The office starts a stock count; then you can count here.") + "</div>";
    return h + '<div class="list">' + K.list.map(function (c) {
      var st = c.status === "approved" ? '<span class="status good">✅ Approved</span>' : c.status === "cancelled" ? '<span class="status bad">Cancelled</span>' : '<span class="status warn">● Counting</span>';
      return '<a class="item" href="#/count/c/' + e(c.id) + '"><div class="main"><div class="t">' + e(c.no || "") + " · " + e(c.name || "Stock count") + '</div><div class="s">Stock as on ' + e(A.fmtDate(c.date)) + " · started by " + e(c.createdBy || "") +
        (c.sum ? " · " + c.sum.lines + " items counted, " + (c.sum.plus + c.sum.minus) + " changed" : "") + "</div></div>" + st + "</a>";
    }).join("") + "</div>";
  }
  function startSheet() {
    var t = A.today(), def = t.slice(0, 7) === "2026-12" ? "2026-12-31" : t;
    A.sheet('<h2>Start a stock count</h2><p class="sub">The count is the stock at the <b>end of this day</b>. Count after the last goods note of that day and before the next day’s work – notes dated later are not in the count.</p>' +
      '<label class="field"><span>Name</span><input id="sc-name" value="Year-end stock count ' + e(def.slice(0, 4)) + '"></label>' +
      '<label class="field"><span>Stock as on (end of day)</span><input type="date" id="sc-date" value="' + e(def) + '" max="' + e(t > def ? t : def) + '"></label>' +
      '<label class="field"><span>Note (optional)</span><input id="sc-note" placeholder="e.g. all warehouses, teams A and B"></label>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="sc-go">Start</button></div>', function (box, close) {
      box.querySelector("#sc-go").onclick = function () {
        var d = box.querySelector("#sc-date").value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { A.toast("Pick the date"); return; }
        var b = this; b.disabled = true;
        var u = me(), data = { name: box.querySelector("#sc-name").value.trim() || "Stock count", date: d, note: box.querySelector("#sc-note").value.trim(), status: "counting",
          createdAt: Date.now(), createdBy: u.name || u.email || "", createdByUid: u.uid };
        var ref = A.S.db().collection("stockcounts").doc(), y = d.slice(0, 4);
        A.S.nextNo("whcounters", "sc-" + y, "SC", y, ref, data).then(function () {
          close(); A.ping(["_office"], { title: "📋 Stock count started: " + data.no, body: data.name + " · stock as on " + A.fmtDate(d) + ". Count shelf by shelf or customer by customer.", href: "#/count/c/" + ref.id });
          location.hash = "#/count/c/" + ref.id;
        }, function (x) { b.disabled = false; A.toast(errMsg(x), 7000); });
      };
    });
  }

  // ------------------------------------------------------------------ one count

  function progress(c) {
    var stock = live(), places = {}, done = 0, custs = {}, cc = {};
    stock.forEach(function (b) { places[placeKey(b.wh, b.loc)] = 1; custs[b.cust] = 1; });
    Object.keys(places).forEach(function (p) { var s = p.split("|"); if (shelfDone(s[0], s.slice(1).join("|"))) done++; });
    stock.forEach(function (b) { if (counted(b.cust, b.wh, b.ik, b.loc)) cc[b.key] = 1; });
    return { places: Object.keys(places).length, done: done, items: stock.length, itemsDone: Object.keys(cc).length, lines: itemLines().length, custs: Object.keys(custs).length };
  }
  function viewCount(id) {
    var c = cur(id);
    if (!K.list) return '<div class="card empty"><b>Loading…</b></div>';
    if (!c) return back("#/count", "Stock count") + '<div class="card empty"><b>Stock count not found</b></div>';
    watchLines(id);
    var p = progress(c), open = c.status === "counting", pct = p.items ? Math.round(p.itemsDone / p.items * 100) : 0;
    var h = back("#/count", "Stock count") + '<div class="mvx-hero sc-hero"><div class="sc-top"><span class="sc-no">' + e(c.no || "") + "</span>" +
      (c.status === "approved" ? '<span class="sc-pill ok">✅ Approved</span>' : c.status === "cancelled" ? '<span class="sc-pill">Cancelled</span>' : '<span class="sc-pill live">● Counting</span>') + "</div>" +
      "<h1>" + e(c.name || "Stock count") + "</h1><p>Stock as on <b>" + e(A.fmtDate(c.date)) + "</b> (end of day)" + (c.note ? " · " + e(c.note) : "") + "</p>" +
      '<div class="sc-prog"><i style="width:' + pct + '%"></i></div><div class="sc-kp"><span><b>' + p.itemsDone + "</b> / " + p.items + " items</span><span><b>" + p.done + "</b> / " + p.places + " shelves</span><span><b>" + pct + "%</b> done</span></div></div>";
    if (K.linesErr) h += '<div class="banner warn">' + e(K.linesErr) + "</div>";
    if (c.status === "approved") h += '<div class="banner good">✅ Approved by ' + e(c.approvedBy || "") + " on " + e(A.fmtDate(A.dateOf(c.approvedAt))) + " – the stock now follows this count" + (c.sum ? " (" + c.sum.plus + " more, " + c.sum.minus + " less, " + c.sum.custs + " customers)" : "") + ".</div>";
    var tabs = [["shelf", "📍 By shelf"], ["cust", "👤 By customer"]];
    if (canReview()) tabs.push(["diff", "📊 Differences"]);
    if (tabs.map(function (t) { return t[0]; }).indexOf(K.tab) < 0) K.tab = "shelf";
    h += '<div class="chips sc-tabs">' + tabs.map(function (t) { return '<button class="chip' + (K.tab === t[0] ? " on" : "") + '" data-sc="tab" data-v="' + t[0] + '">' + t[1] + "</button>"; }).join("") + "</div>";
    if (K.tab === "diff") return h + viewDiff(c);
    if (!open) h += '<div class="banner info">This count is ' + (c.status === "approved" ? "approved" : "cancelled") + " – counting is closed.</div>";
    return h + (K.tab === "cust" ? viewCusts(c) : viewShelves(c));
  }
  function whChips() {
    var ws = whList();
    if (!K.wh || !ws.some(function (w) { return w.id === K.wh; })) K.wh = (ws[0] || {}).id || "";
    return '<div class="chips">' + ws.map(function (w) { return '<button class="chip' + (K.wh === w.id ? " on" : "") + '" data-sc="wh" data-v="' + e(w.id) + '">' + e(w.name) + "</button>"; }).join("") + "</div>";
  }
  function viewShelves(c) {
    var stock = live().filter(function (b) { return b.wh === K.wh; }), sh = {};
    var h = whChips();
    stock = live().filter(function (b) { return b.wh === K.wh; });
    stock.forEach(function (b) { var x = sh[b.loc || ""] || (sh[b.loc || ""] = { loc: b.loc || "", items: 0, custs: {} }); x.items++; x.custs[b.custName || b.cust] = 1; });
    (window.EZLocs ? EZLocs.list(K.wh) : []).forEach(function (code) { if (!sh[code]) sh[code] = { loc: code, items: 0, custs: {} }; });
    var list = Object.keys(sh).map(function (k) { return sh[k]; }).sort(function (a, b) { return (a.loc ? 0 : 1) - (b.loc ? 0 : 1) || a.loc.localeCompare(b.loc, undefined, { numeric: true }); });
    var q = norm(K.q);
    if (q) list = list.filter(function (x) { return norm(x.loc + " " + Object.keys(x.custs).join(" ")).indexOf(q) >= 0; });
    var done = list.filter(function (x) { return shelfDone(K.wh, x.loc); }).length;
    h += '<div class="btn-row" style="margin:8px 0">' + (c.status === "counting" ? '<button class="btn primary" data-sc="scan">' + (A.ICON.qr || "") + " Scan a shelf to count</button>" : "") +
      '<input class="sc-search" data-sc-q placeholder="Search shelf or customer" value="' + e(K.q) + '"></div>' +
      '<p class="sub" style="margin:4px 0 10px">' + done + " of " + list.length + " shelves counted in " + e(whName(K.wh)) + ". Grey = not counted yet. Empty shelves from the shelf list are here too – check them for goods.</p>";
    if (!list.length) return h + '<div class="card empty"><b>No shelves</b>No stock in this warehouse.</div>';
    return h + '<div class="sc-grid">' + list.map(function (x) {
      var d = shelfDone(K.wh, x.loc);
      return '<a class="sc-cell' + (d ? " done" : x.items ? "" : " empty") + '" href="#/count/c/' + e(c.id) + "/s/" + encodeURIComponent(K.wh) + "/" + encodeURIComponent(x.loc || "_") + '"><b>' + e(x.loc || "No shelf") + "</b><span>" +
        (x.items ? x.items + (x.items === 1 ? " item" : " items") : "empty in app") + "</span><small>" + (d ? "✓ " + e(d.by || "") : e(Object.keys(x.custs).slice(0, 2).join(", "))) + "</small></a>";
    }).join("") + "</div>";
  }
  function viewCusts(c) {
    var by = {};
    live().forEach(function (b) { var x = by[b.cust] || (by[b.cust] = { id: b.cust, name: b.custName || b.cust, items: 0, done: 0, whs: {} }); x.items++; x.whs[whName(b.wh)] = 1; if (counted(b.cust, b.wh, b.ik, b.loc)) x.done++; });
    var list = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.name.localeCompare(b.name); }), q = norm(K.q);
    if (q) list = list.filter(function (x) { return norm(x.name).indexOf(q) >= 0; });
    var h = '<div class="btn-row" style="margin:8px 0"><input class="sc-search" data-sc-q placeholder="Search customer" value="' + e(K.q) + '"></div>';
    if (!list.length) return h + '<div class="card empty"><b>No customers with stock</b></div>';
    return h + '<div class="list">' + list.map(function (x) {
      var full = x.done >= x.items;
      return '<a class="item" href="#/count/c/' + e(c.id) + "/u/" + encodeURIComponent(x.id) + '"><div class="main"><div class="t">' + e(x.name) + '</div><div class="s">' + e(Object.keys(x.whs).join(", ")) + '</div><div class="sc-mini"><i style="width:' + Math.round(x.done / Math.max(x.items, 1) * 100) + '%"></i></div></div>' +
        '<span class="status ' + (full ? "good" : x.done ? "info" : "warn") + '">' + x.done + " / " + x.items + "</span></a>";
    }).join("") + "</div>";
  }

  // ------------------------------------------------------------------ counting a shelf / a customer

  function rowHtml(r, open) {
    var x = counted(r.cust, r.wh, r.ik, r.loc), per = r.per > 1 ? r.per : 0, full = x ? Math.floor(Number(x.qty) || 0) : "", loose = x && per ? Number(x.loose) || 0 : "", ty = K.typed[r.key];
    if (ty) { full = ty.q; if (per) loose = ty.l; }
    return '<div class="sc-row' + (x ? " done" : "") + (r.found ? " found" : "") + '" data-row="' + e(r.key) + '">' +
      '<div class="sc-it"><b>' + e(r.desc || "Goods") + '</b><span>' + e(r.sub) + "</span>" +
      '<div class="sc-chips">' + (r.exp ? EZInv.expChip(r.exp) : "") + (r.pids && r.pids.length ? '<span class="sc-c">🏷️ ' + e(r.pids.slice(0, 3).join(", ")) + (r.pids.length > 3 ? " +" + (r.pids.length - 3) : "") + "</span>" : "") +
      (r.found ? '<span class="sc-c found">＋ found</span>' : "") + (x ? '<span class="sc-c ok">✓ ' + e(x.by || "") + "</span>" : "") + "</div></div>" +
      '<div class="sc-in"><label><small>' + e(pkgName(r.pkg) || "Qty") + '</small><input type="number" inputmode="decimal" min="0" step="any" data-q value="' + e(full) + '"' + (open ? "" : " disabled") + "></label>" +
      (per ? '<label><small>+ loose pcs</small><input type="number" inputmode="numeric" min="0" step="1" data-l value="' + e(loose) + '"' + (open ? "" : " disabled") + "></label>" : "") + "</div></div>";
  }
  /** rows to count at one shelf (all customers) or for one customer (all places), plus found ones already saved */
  function rowsFor(o) {
    var rows = {}, stock = live();
    stock.forEach(function (b) {
      if (o.wh != null && (b.wh !== o.wh || (b.loc || "") !== o.loc)) return;
      if (o.cust && b.cust !== o.cust) return;
      rows[b.key] = { key: b.key, cust: b.cust, custName: b.custName, wh: b.wh, loc: b.loc || "", ik: b.ik, desc: b.desc, pkg: b.pkg, per: b.per, sku: b.sku, exp: b.exp, pids: b.pids, cbmEa: b.qty > 1e-9 ? b.cbm / b.qty : 0, l: b.l, w: b.w, h: b.h };
    });
    itemLines().forEach(function (l) {
      if (o.wh != null && (l.wh !== o.wh || (l.loc || "") !== o.loc)) return;
      if (o.cust && l.cust !== o.cust) return;
      var k = bkey(l.cust, l.wh, l.ik, l.loc);
      if (!rows[k]) rows[k] = { key: k, cust: l.cust, custName: l.custName, wh: l.wh, loc: l.loc || "", ik: l.ik, desc: l.desc, pkg: l.pkg, per: l.per, sku: l.sku, exp: l.exp, pids: [], cbmEa: l.cbmEa, found: true };
    });
    return Object.keys(rows).map(function (k) { var r = rows[k]; r.sub = (o.cust ? whName(r.wh) + " · " + (r.loc || "no shelf") : (r.custName || "")) + " · " + pkgName(r.pkg) + (r.per > 1 ? " of " + r.per + " pcs" : ""); return r; })
      .sort(function (a, b) { return (a.custName || "").localeCompare(b.custName || "") || whName(a.wh).localeCompare(whName(b.wh)) || (a.loc || "~").localeCompare(b.loc || "~", undefined, { numeric: true }) || (a.desc || "").localeCompare(b.desc || ""); });
  }
  function viewPlace(c, wh, loc) {
    var open = c.status === "counting", rows = rowsFor({ wh: wh, loc: loc }), d = shelfDone(wh, loc);
    K.cur = { c: c, rows: rows, wh: wh, loc: loc };
    var h = back("#/count/c/" + c.id, c.no || "Stock count") + '<div class="sc-place"><span>' + e(whName(wh)) + "</span><b>" + e(loc || "No shelf") + "</b>" + (d ? '<em>✓ counted by ' + e(d.by || "") + "</em>" : "") + "</div>" +
      '<p class="sub">Count what is really on this shelf and type it. ' + (rows.length ? "Type <b>0</b> when an item is not there." : "The app has nothing here – if you find goods, add them.") + "</p>";
    h += rows.length ? '<div class="sc-rows">' + rows.map(function (r) { return rowHtml(r, open); }).join("") + "</div>" : "";
    if (open) h += '<div class="btn-row sc-act"><button class="btn" data-sc="found">＋ Found goods not in the list</button>' + (rows.length ? '<button class="btn" data-sc="zero">Shelf is empty (all 0)</button>' : "") + "</div>" +
      '<div class="sc-bar"><button class="btn" data-sc="scan">' + (A.ICON.qr || "") + ' Next shelf</button><button class="btn primary" data-sc="save">✅ Save this shelf</button></div>';
    return h;
  }
  function viewCust(c, cid) {
    var open = c.status === "counting", rows = rowsFor({ cust: cid }), nm = rows.length ? rows[0].custName : custName(cid);
    K.cur = { c: c, rows: rows, cust: cid, custName: nm };
    var h = back("#/count/c/" + c.id, c.no || "Stock count") + '<div class="sc-place"><span>Customer</span><b>' + e(nm || "") + "</b></div>" +
      '<p class="sub">Go to each place and type what is really there. Type <b>0</b> when an item is not there. Leave a box empty if you haven’t counted it yet.</p>';
    var g = {};
    rows.forEach(function (r) { var k = placeKey(r.wh, r.loc); (g[k] = g[k] || []).push(r); });
    h += Object.keys(g).map(function (k) { var r0 = g[k][0]; return '<div class="sc-gh">📍 ' + e(whName(r0.wh)) + " · <b>" + e(r0.loc || "No shelf") + "</b></div>" + '<div class="sc-rows">' + g[k].map(function (r) { return rowHtml(r, open); }).join("") + "</div>"; }).join("");
    if (!rows.length) h += '<div class="card empty"><b>No goods in the app for this customer</b></div>';
    if (open) h += '<div class="btn-row sc-act"><button class="btn" data-sc="found">＋ Found goods not in the list</button></div><div class="sc-bar"><button class="btn primary" data-sc="save">✅ Save counted items</button></div>';
    return h;
  }
  function custName(id) { var c = (window.EZWh && EZWh.customers ? EZWh.customers() || [] : []).filter(function (x) { return x.id === id; })[0]; return c ? c.name : ""; }

  function readRows(box, all) {
    var out = [], miss = 0;
    (K.cur.rows || []).forEach(function (r) {
      var el = box.querySelector('[data-row="' + CSS.escape(r.key) + '"]');
      if (!el) return;
      var qv = el.querySelector("[data-q]").value.trim(), lv = el.querySelector("[data-l]") ? el.querySelector("[data-l]").value.trim() : "";
      if (qv === "" && lv === "") { miss++; return; }
      var q = Number(qv) || 0, l = Number(lv) || 0;
      if (q < 0 || l < 0) throw new Error("A count can't be below 0");
      if (r.per > 1 && l >= r.per) { q += Math.floor(l / r.per); l = l % r.per; }
      var x = counted(r.cust, r.wh, r.ik, r.loc);
      // the same number as already saved → keep who counted it (nothing to write)
      if (x && Math.abs((Number(x.qty) || 0) - q) < 1e-9 && Math.abs((Number(x.loose) || 0) - (r.per > 1 ? l : 0)) < 1e-9) { out.same = (out.same || 0) + 1; return; }
      out.push({ r: r, qty: q, loose: r.per > 1 ? l : 0 });
    });
    if (all && miss) throw new Error(miss + (miss === 1 ? " item has" : " items have") + " no number – type 0 if it isn't there.");
    return out;
  }
  function save() {
    if (K.saving || !K.cur) return;
    var box = document.querySelector("main") || document, cur0 = K.cur, c = cur0.c, place = cur0.wh != null, got;
    try { got = readRows(box, place); } catch (x) { A.toast(x.message, 6000); return; }
    if (!got.length && !place) { A.toast(got.same ? "Nothing changed – already saved" : "Type at least one count"); return; }
    K.saving = true;
    var db = A.S.db(), batch = db.batch(), u = me(), now = Date.now();
    got.forEach(function (g) {
      var r = g.r;
      batch.set(db.collection("countlines").doc(lineId(c.id, bkey(r.cust, r.wh, r.ik, r.loc))), { countId: c.id, wh: r.wh, loc: r.loc || "", cust: r.cust, custName: r.custName || "", ik: r.ik, desc: r.desc || "", pkg: r.pkg || "",
        per: r.per || 0, sku: r.sku || "", exp: r.exp || "", qty: g.qty, loose: g.loose, cbmEa: Number(r.cbmEa) || 0, l: r.l || 0, w: r.w || 0, h: r.h || 0, found: !!r.found, by: u.name || u.email || "", byUid: u.uid, at: now });
    });
    if (place) batch.set(db.collection("countlines").doc(lineId(c.id, "S|" + placeKey(cur0.wh, cur0.loc))), { countId: c.id, kind: "shelf", wh: cur0.wh, loc: cur0.loc || "", n: got.length, by: u.name || u.email || "", byUid: u.uid, at: now });
    batch.commit().then(function () {
      K.saving = false; K.dirty = false; K.typed = {};
      A.toast("✓ Saved " + got.length + (got.length === 1 ? " item" : " items") + (place ? " · " + (cur0.loc || "no shelf") + " counted" : ""), 4000);
      if (place) { if (window.EZLocs && cur0.loc) EZLocs.add(cur0.wh, [cur0.loc], "auto"); location.hash = "#/count/c/" + c.id; }
      else A.refresh();
    }, function (x) { K.saving = false; A.toast(errMsg(x), 7000); });
  }
  function zero() {
    document.querySelectorAll(".sc-row").forEach(function (row) {
      var q = row.querySelector("[data-q]"), l = row.querySelector("[data-l]");
      q.value = "0"; if (l) l.value = "0";
      K.typed[row.getAttribute("data-row")] = { q: "0", l: "0" };
    });
    K.dirty = true;
    A.toast("All set to 0 – tap “Save this shelf”");
  }
  function scan() {
    var c = K.cur && K.cur.c || cur(K.linesOf);
    if (!c || !window.EZScan) return;
    EZScan.open({ title: "Scan the shelf to count", raw: true, onCode: function (x) {
      var code = x.code || EZScan.parse(x.text);
      var loc = code && code.kind === "loc" ? code.loc : String(x.text || "").trim();
      if (!loc || /^https?:/i.test(loc)) throw new Error("Scan a shelf (location) label");
      if (window.EZWh && EZWh.looksPid(loc)) throw new Error(loc + " is a Pallet ID – scan the shelf's label");
      var wh = code && code.wh || K.wh || (K.cur && K.cur.wh) || (whList()[0] || {}).id;
      loc = EZInv.locOf(loc);
      if (window.EZLocs && EZLocs.isBar(loc) && EZLocs.check(wh, loc)) throw new Error(loc + " is a product barcode – scan the label on the shelf");
      location.hash = "#/count/c/" + c.id + "/s/" + encodeURIComponent(wh) + "/" + encodeURIComponent(loc);
      return "";
    } });
  }
  /** goods found that the app doesn't have at this place */
  function foundSheet() {
    var cur0 = K.cur; if (!cur0) return;
    var custs = (window.EZWh && EZWh.customers ? EZWh.customers() || [] : []).filter(function (x) { return x.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    var pk = Object.keys(A.P.PKG || {});
    A.sheet('<h2>＋ Found goods</h2><p class="sub">Goods you see here that are not in the list.</p>' +
      (cur0.cust ? '<p><b>' + e(cur0.custName || "") + "</b></p>" : '<label class="field"><span>Customer</span><select id="fd-c"><option value="">Choose…</option>' + custs.map(function (x) { return '<option value="' + e(x.id) + '">' + e(x.name) + "</option>"; }).join("") + "</select></label>") +
      (cur0.cust ? '<div class="grid2"><label class="field"><span>Warehouse</span><select id="fd-w">' + whList().map(function (w) { return '<option value="' + e(w.id) + '"' + (w.id === K.wh ? " selected" : "") + ">" + e(w.name) + "</option>"; }).join("") + '</select></label><label class="field"><span>Shelf / location</span><input id="fd-loc" placeholder="e.g. A-01-02" style="text-transform:uppercase"></label></div>' : "") +
      '<label class="field"><span>Item</span><select id="fd-i"></select></label>' +
      '<div id="fd-new"><label class="field"><span>Description</span><input id="fd-d" placeholder="e.g. Coca Cola 250 ml x 30"></label><div class="grid2"><label class="field"><span>Package</span><select id="fd-p" data-nosearch>' +
      pk.map(function (k) { return '<option value="' + e(k) + '"' + (k === "box" ? " selected" : "") + ">" + e(pkgName(k)) + "</option>"; }).join("") + '</select></label><label class="field"><span>Pieces in each (optional)</span><input type="number" id="fd-per" min="0"></label></div>' +
      '<div class="grid2"><label class="field"><span>Expiry (optional)</span><input type="date" id="fd-x"></label><label class="field"><span>CBM each (optional)</span><input type="number" id="fd-cbm" step="any" min="0"></label></div></div>' +
      '<label class="field"><span>Counted quantity</span><input type="number" id="fd-q" min="0" step="any" inputmode="decimal"></label>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="fd-ok">Add</button></div>', function (box, close) {
      var sc = box.querySelector("#fd-c"), si = box.querySelector("#fd-i"), nw = box.querySelector("#fd-new"), items = [];
      function fill() {
        var cid = cur0.cust || (sc && sc.value), m = {};
        items = [];
        (EZInv.live() || []).forEach(function (b) { if (b.cust !== cid || m[b.ik]) return; m[b.ik] = 1; items.push(b); });
        items.sort(function (a, b) { return (a.desc || "").localeCompare(b.desc || ""); });
        si.innerHTML = '<option value="">✏️ Type a new item</option>' + items.map(function (b, i) { return '<option value="' + i + '">' + e(b.desc) + " · " + e(pkgName(b.pkg)) + (b.exp ? " · exp " + e(A.fmtDate(b.exp)) : "") + "</option>"; }).join("");
        nw.style.display = "";
      }
      if (sc) sc.onchange = fill;
      si.onchange = function () { nw.style.display = si.value === "" ? "" : "none"; };
      fill();
      box.querySelector("#fd-ok").onclick = function () {
        var cid = cur0.cust || (sc && sc.value), q = Number(box.querySelector("#fd-q").value);
        if (!cid) { A.toast("Choose the customer"); return; }
        if (!(q > 0)) { A.toast("Type the counted quantity"); return; }
        var wh = cur0.wh != null ? cur0.wh : box.querySelector("#fd-w").value, loc = cur0.wh != null ? cur0.loc : EZInv.locOf(box.querySelector("#fd-loc").value);
        var b = si.value === "" ? null : items[Number(si.value)], it;
        if (b) it = { ik: b.ik, desc: b.desc, pkg: b.pkg, per: b.per || 0, sku: b.sku || "", exp: b.exp || "", cbmEa: b.qty > 1e-9 ? b.cbm / b.qty : 0, l: b.l, w: b.w, h: b.h };
        else {
          var d = box.querySelector("#fd-d").value.trim(), p = box.querySelector("#fd-p").value, x = box.querySelector("#fd-x").value;
          if (!d) { A.toast("Type the description"); return; }
          it = { desc: d, pkg: p, per: Number(box.querySelector("#fd-per").value) > 1 ? Number(box.querySelector("#fd-per").value) : 0, sku: "", exp: x, cbmEa: Number(box.querySelector("#fd-cbm").value) || 0 };
          it.ik = EZInv.keyOf({ desc: d, pkg: p, exp: x });
        }
        var cn = cur0.cust ? cur0.custName : (custs.filter(function (x) { return x.id === cid; })[0] || {}).name || "";
        var u = me(), whole = Math.floor(q + 1e-9), loose = it.per > 1 ? Math.round((q - whole) * it.per) : 0;
        A.S.db().collection("countlines").doc(lineId(K.linesOf, bkey(cid, wh, it.ik, loc))).set({ countId: K.linesOf, wh: wh, loc: loc || "", cust: cid, custName: cn, ik: it.ik, desc: it.desc, pkg: it.pkg, per: it.per, sku: it.sku, exp: it.exp || "",
          qty: it.per > 1 ? whole : q, loose: loose, cbmEa: it.cbmEa || 0, l: it.l || 0, w: it.w || 0, h: it.h || 0, found: true, by: u.name || u.email || "", byUid: u.uid, at: Date.now() }).then(function () {
          close(); A.toast("✓ Added " + it.desc + " – it is saved"); K.dirty = false; A.route();
        }, function (x) { A.toast(errMsg(x), 7000); });
      };
    });
  }

  // ------------------------------------------------------------------ review + approval

  /** app stock as on the count date (end of day) vs counted → K.rev */
  function loadReview(c) {
    if (K.revOf === c.id + "|" + Object.keys(K.lines).length && (K.rev || K.revLoading)) return;
    K.revOf = c.id + "|" + Object.keys(K.lines).length; K.revLoading = true;
    var db = A.S.db();
    Promise.all([db.collection("whmoves").get(), EZInv.fetchTrs()]).then(function (r) {
      var D = c.date, moves = r[0].docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
      var later = moves.filter(function (m) { return (m.date || "") > D; }).length;
      var trs = r[1].filter(function (t) { return (t.date || "") <= D && !(t.kind === "adj" && t.countId === c.id); });
      var bs = EZInv.build(moves.filter(function (m) { return (m.date || "") <= D; }), null, trs), exp = {};
      bs.forEach(function (b) { exp[b.key] = b; });
      var rows = [], seen = {};
      itemLines().forEach(function (l) {
        var k = bkey(l.cust, l.wh, l.ik, l.loc), b = exp[k], app = b ? Math.max(b.qty, 0) : 0, cnt = units(l);
        seen[k] = 1;
        rows.push({ k: k, l: l, cust: l.cust, custName: l.custName || (b && b.custName) || "", wh: l.wh, loc: l.loc || "", ik: l.ik, desc: l.desc || (b && b.desc) || "", pkg: l.pkg || (b && b.pkg), per: Number(l.per) || (b && b.per) || 0,
          sku: l.sku || "", exp: l.exp || (b && b.exp) || "", app: app, cnt: cnt, diff: cnt - app, cbmEa: b && b.qty > 1e-9 ? b.cbm / b.qty : Number(l.cbmEa) || 0, l3: [l.l || (b && b.l) || 0, l.w || (b && b.w) || 0, l.h || (b && b.h) || 0], by: l.by, found: l.found });
      });
      var miss = bs.filter(function (b) { return b.qty > 1e-9 && !seen[b.key]; }).map(function (b) {
        return { k: b.key, miss: true, cust: b.cust, custName: b.custName, wh: b.wh, loc: b.loc || "", ik: b.ik, desc: b.desc, pkg: b.pkg, per: b.per, exp: b.exp, app: b.qty, cnt: null, diff: 0, cbmEa: b.cbm / b.qty };
      });
      K.rev = { rows: rows, miss: miss, later: later }; K.revLoading = false;
      A.refresh();
    }, function (x) { K.revLoading = false; K.rev = { err: errMsg(x) }; A.refresh(); });
  }
  function revRows() {
    var R = K.rev || {}, list = K.revF === "miss" ? R.miss || [] : (R.rows || []).filter(function (r) { return K.revF === "all" || Math.abs(r.diff) > 1e-6; }), q = norm(K.q);
    if (q) list = list.filter(function (r) { return norm([r.custName, r.desc, r.loc, whName(r.wh)].join(" ")).indexOf(q) >= 0; });
    return list.slice().sort(function (a, b) { return (a.custName || "").localeCompare(b.custName || "") || whName(a.wh).localeCompare(whName(b.wh)) || (a.loc || "~").localeCompare(b.loc || "~", undefined, { numeric: true }) || (a.desc || "").localeCompare(b.desc || ""); });
  }
  function totals() {
    var R = K.rev || {}, t = { lines: (R.rows || []).length, same: 0, plus: 0, minus: 0, pc: 0, mc: 0, custs: {}, miss: (R.miss || []).length };
    (R.rows || []).forEach(function (r) {
      if (Math.abs(r.diff) <= 1e-6) { t.same++; return; }
      t.custs[r.cust] = 1;
      if (r.diff > 0) { t.plus++; t.pc += r.diff * r.cbmEa; } else { t.minus++; t.mc += -r.diff * r.cbmEa; }
    });
    t.nc = Object.keys(t.custs).length;
    return t;
  }
  function viewDiff(c) {
    if (!K.linesReady) return '<div class="card empty"><b>Loading…</b></div>';
    loadReview(c);
    var R = K.rev;
    if (!R) return '<div class="card empty"><b>Working out the differences…</b></div>';
    if (R.err) return '<div class="banner warn">' + e(R.err) + "</div>";
    var t = totals(), list = revRows();
    var h = '<div class="kpis">' + A.kpi("Items counted", t.lines, "", t.same + " match") + A.kpi("More than the app", t.plus, "", "+" + n3(t.pc) + " CBM") + A.kpi("Less than the app", t.minus, "", "−" + n3(t.mc) + " CBM") +
      A.kpi("Not counted", t.miss, "", "stay as they are") + "</div>";
    if (R.later) h += '<div class="banner warn">⚠ ' + R.later + " goods notes are dated after " + e(A.fmtDate(c.date)) + ". They are not in this count – make sure the goods were counted before those notes (or the date of the count is right).</div>";
    h += '<div class="chips">' + [["diff", "Differences"], ["all", "All counted"], ["miss", "Not counted"]].map(function (f) { return '<button class="chip' + (K.revF === f[0] ? " on" : "") + '" data-sc="revf" data-v="' + f[0] + '">' + f[1] + "</button>"; }).join("") +
      '</div><div class="btn-row" style="margin:8px 0"><input class="sc-search" data-sc-q placeholder="Search customer, item or shelf" value="' + e(K.q) + '"><button class="btn" data-sc="xls">⬇ Excel</button><button class="btn" data-sc="pdf">⬇ PDF</button><button class="btn" data-sc="pdfs">↗ Share</button></div>';
    if (!list.length) h += '<div class="card empty"><b>' + (K.revF === "miss" ? "Everything is counted" : K.revF === "diff" ? "No differences" : "Nothing counted yet") + "</b></div>";
    else {
      var g = {};
      list.forEach(function (r) { (g[r.cust] = g[r.cust] || { name: r.custName, list: [] }).list.push(r); });
      h += Object.keys(g).map(function (k) {
        return '<div class="section-title"><h2>' + e(g[k].name || "") + '</h2><span class="sub" style="margin:0">' + g[k].list.length + '</span></div><div class="card flush table-wrap"><table class="inv-t sc-t"><thead><tr><th>Item · place</th><th class="r">App</th><th class="r">Counted</th><th class="r">Difference</th></tr></thead><tbody>' +
          g[k].list.map(function (r) {
            var d = r.diff, cls = r.miss ? "" : d > 1e-6 ? "plus" : d < -1e-6 ? "minus" : "same";
            return '<tr class="' + cls + '"><td><b>' + e(r.desc) + "</b><br><small>" + e(pkgName(r.pkg)) + (r.exp ? " · exp " + e(A.fmtDate(r.exp)) : "") + (r.found ? " · ＋ found" : "") + (r.by ? " · " + e(r.by) : "") + '<br><span class="sc-pl">📍 ' + e(whName(r.wh)) + " · <b>" + e(r.loc || "no shelf") + "</b></span></small></td>" +
              '<td class="r">' + e(fq(r.app, r.per)) + '</td><td class="r"><b>' + (r.miss ? "—" : e(fq(r.cnt, r.per))) + '</b></td><td class="r sc-d">' + (r.miss ? "not counted" : Math.abs(d) <= 1e-6 ? "✓" : (d > 0 ? "+" : "−") + e(fq(Math.abs(d), r.per))) + "</td></tr>";
          }).join("") + "</tbody></table></div>";
      }).join("");
    }
    if (c.status === "counting" && canApprove()) h += '<div class="sc-bar"><button class="btn primary" data-sc="approve"' + (t.plus + t.minus ? "" : " disabled") + ">✅ Approve " + (t.plus + t.minus) + " differences</button></div>";
    else if (c.status === "counting") h += '<p class="sub">Only EZ Management approve the differences.</p>';
    if (c.status === "approved" && canApprove()) h += '<div class="btn-row" style="margin-top:14px"><button class="btn danger" data-sc="unapprove">↩ Cancel the approval</button></div>';
    if (c.status === "counting" && canStart()) h += '<div class="btn-row" style="margin-top:10px"><button class="btn" data-sc="cancel">Cancel this count</button></div>';
    return h;
  }
  function approve() {
    var c = cur(K.linesOf); if (!c || !K.rev || !K.rev.rows) return;
    var t = totals();
    A.sheet('<h2>Approve the stock count</h2><p class="sub">' + (t.plus + t.minus) + " items change for " + t.nc + " customers. The stock as on <b>" + e(A.fmtDate(c.date)) + "</b> becomes what you counted.</p>" +
      '<ul class="sc-ul"><li>' + t.plus + " more than the app (+" + n3(t.pc) + " CBM)</li><li>" + t.minus + " less than the app (−" + n3(t.mc) + " CBM)</li><li>" + t.miss + " not counted – they stay as they are</li></ul>" +
      '<div class="btn-row"><button class="btn" data-close>Not yet</button><button class="btn primary" id="sc-ap">✅ Approve</button></div>', function (box, close) {
      box.querySelector("#sc-ap").onclick = function () {
        var b = this; b.disabled = true;
        var db = A.S.db(), batch = db.batch(), u = me(), now = Date.now(), by = {}, ids = [];
        K.rev.rows.forEach(function (r) {
          if (Math.abs(r.diff) <= 1e-6) return;
          (by[r.cust] = by[r.cust] || { name: r.custName, lines: [] }).lines.push({ ik: r.ik, desc: r.desc || "", pkg: r.pkg || "", per: r.per || 0, sku: r.sku || "", exp: r.exp || "", wh: r.wh, loc: r.loc || "",
            diff: Math.round(r.diff * 1e6) / 1e6, app: Math.round(r.app * 1e6) / 1e6, counted: Math.round(r.cnt * 1e6) / 1e6, cbmEa: r.cbmEa || 0, l: r.l3[0] || 0, w: r.l3[1] || 0, h: r.l3[2] || 0 });
        });
        Object.keys(by).forEach(function (cid) {
          var ref = db.collection("stockadj").doc(); ids.push(ref.id);
          batch.set(ref, { kind: "adj", countId: c.id, no: c.no || "", customerId: cid, customerName: by[cid].name || "", date: c.date, time: "23:59", lines: by[cid].lines, status: "done",
            createdAt: now, createdBy: u.name || u.email || "", createdByUid: u.uid });
        });
        batch.update(db.collection("stockcounts").doc(c.id), { status: "approved", approvedAt: now, approvedBy: u.name || u.email || "", approvedByUid: u.uid, adjIds: ids,
          sum: { lines: t.lines, plus: t.plus, minus: t.minus, custs: t.nc, notCounted: t.miss, plusCbm: Math.round(t.pc * 1000) / 1000, minusCbm: Math.round(t.mc * 1000) / 1000 } });
        batch.commit().then(function () {
          close();
          if (window.EZWh && EZWh.clearStock) EZWh.clearStock();
          A.ping(["_office"], { title: "✅ Stock count approved: " + (c.no || ""), body: (t.plus + t.minus) + " items corrected for " + t.nc + " customers – stock as on " + A.fmtDate(c.date) + " now matches the count.", href: "#/count/c/" + c.id });
          A.toast("✅ Approved – the stock now follows the count", 6000);
        }, function (x) { b.disabled = false; A.toast(errMsg(x), 7000); });
      };
    });
  }
  function unapprove() {
    var c = cur(K.linesOf); if (!c) return;
    A.sheet('<h2>Cancel the approval?</h2><p class="sub">The corrections of ' + e(c.no || "") + " are taken back – the stock goes back to the goods notes alone, and the count can be changed and approved again.</p>" +
      '<div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn danger" id="sc-un">↩ Cancel the approval</button></div>', function (box, close) {
      box.querySelector("#sc-un").onclick = function () {
        var db = A.S.db(), batch = db.batch(), u = me(), now = Date.now();
        (c.adjIds || []).forEach(function (id) { batch.update(db.collection("stockadj").doc(id), { status: "cancelled", cancelledBy: u.name || "", cancelledByUid: u.uid, cancelledAt: now }); });
        batch.update(db.collection("stockcounts").doc(c.id), { status: "counting", adjIds: [], sum: null, approvedAt: null, approvedBy: "", approvedByUid: "", unapprovedAt: now, unapprovedBy: u.name || "" });
        batch.commit().then(function () { close(); if (window.EZWh && EZWh.clearStock) EZWh.clearStock(); A.toast("Approval cancelled"); }, function (x) { A.toast(errMsg(x), 7000); });
      };
    });
  }
  function cancelCount() {
    var c = cur(K.linesOf); if (!c) return;
    A.sheet('<h2>Cancel this count?</h2><p class="sub">Counting stops. Nothing changes in the stock.</p><div class="btn-row"><button class="btn" data-close>Keep counting</button><button class="btn danger" id="sc-cx">Cancel the count</button></div>', function (box, close) {
      box.querySelector("#sc-cx").onclick = function () { A.S.db().collection("stockcounts").doc(c.id).update({ status: "cancelled", cancelledAt: Date.now(), cancelledBy: me().name || "" }).then(function () { close(); }, function (x) { A.toast(errMsg(x), 7000); }); };
    });
  }
  function fileRows(c) {
    var R = K.rev || {}, all = (R.rows || []).concat(R.miss || []);
    return all.slice().sort(function (a, b) { return (a.custName || "").localeCompare(b.custName || "") || whName(a.wh).localeCompare(whName(b.wh)) || (a.loc || "~").localeCompare(b.loc || "~", undefined, { numeric: true }); });
  }
  function xls(c) {
    if (!window.EZBackup || !K.rev || !K.rev.rows) return;
    var t = totals(), head = ["Customer", "Warehouse", "Shelf", "Item", "Package", "Expiry", "App (as on " + c.date + ")", "Counted", "Difference", "CBM difference", "Counted by", "Status"];
    var rows = [head].concat(fileRows(c).map(function (r) {
      return [r.custName || "", whName(r.wh), r.loc || "no shelf", r.desc || "", pkgName(r.pkg), r.exp || "", Math.round(r.app * 100) / 100, r.miss ? "" : Math.round(r.cnt * 100) / 100, r.miss ? "" : Math.round(r.diff * 100) / 100, r.miss ? "" : Math.round(r.diff * r.cbmEa * 1000) / 1000, r.by || "",
        r.miss ? "Not counted" : Math.abs(r.diff) <= 1e-6 ? "Match" : r.diff > 0 ? "More" : "Less"];
    }));
    var sum = [["Stock count", (c.no || "") + " · " + (c.name || "")], ["Stock as on", c.date], ["Status", c.status], ["Items counted", t.lines], ["Match", t.same], ["More than the app", t.plus], ["Less than the app", t.minus], ["Not counted", t.miss], ["Customers changed", t.nc]];
    try { A.saveFile(EZBackup.xlsx([{ name: "Summary", rows: sum }, { name: "Count", rows: rows }]), "Stock count " + (c.no || "") + ".xlsx"); } catch (x) { A.toast(x.message); }
  }
  function pdf(c, share) {
    if (!K.rev || !K.rev.rows) return;
    var t = totals(), diff = fileRows(c).filter(function (r) { return r.miss || Math.abs(r.diff) > 1e-6; });
    var d = { title: "STOCK COUNT – DIFFERENCES", period: (c.no || "") + " · stock as on " + A.fmtDate(c.date), sub: c.name || "", foot: "Stock count " + (c.no || ""), by: me().name || "",
      kpis: [["Items counted", String(t.lines)], ["Match", String(t.same)], ["More than the app", t.plus + " (+" + n3(t.pc) + " CBM)"], ["Less than the app", t.minus + " (-" + n3(t.mc) + " CBM)"], ["Not counted", String(t.miss)], ["Status", c.status === "approved" ? "Approved by " + (c.approvedBy || "") : c.status]],
      sections: [{ title: "DIFFERENCES AND NOT COUNTED", rows: diff.map(function (r) {
        return [r.custName || "", whName(r.wh) + " " + (r.loc || "-"), (r.desc || "") + (r.exp ? " exp " + r.exp : ""), fq(r.app, r.per), r.miss ? "-" : fq(r.cnt, r.per), r.miss ? "not counted" : (r.diff > 0 ? "+" : "-") + fq(Math.abs(r.diff), r.per)];
      }), cols: [["Customer", 36, "left"], ["Place", 30, "left"], ["Item", 56, "left"], ["App", 20, "right"], ["Counted", 20, "right"], ["Diff.", 20, "right"]],
        note: "App = stock from the goods notes and moves up to the end of " + A.fmtDate(c.date) + ". Not counted items stay as they are." }] };
    try { var blob = A.P.buildGenMonthly(d).output("blob"), fn = "Stock count " + (c.no || "") + ".pdf"; if (share) A.shareFile(blob, fn, "Stock count " + (c.no || "")); else A.saveFile(blob, fn); } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
  }

  // ------------------------------------------------------------------ events

  document.addEventListener("click", function (ev) {
    var t = ev.target.closest && ev.target.closest("[data-sc]");
    if (!t || !A || !/^#\/count\b/.test(location.hash)) return;
    ev.preventDefault();
    var a = t.getAttribute("data-sc"), c = cur(K.linesOf);
    if (a === "start") startSheet();
    else if (a === "tab") { K.tab = t.getAttribute("data-v"); K.q = ""; A.route(); }
    else if (a === "wh") { K.wh = t.getAttribute("data-v"); A.route(); }
    else if (a === "revf") { K.revF = t.getAttribute("data-v"); A.route(); }
    else if (a === "scan") scan();
    else if (a === "save") save();
    else if (a === "zero") zero();
    else if (a === "found") foundSheet();
    else if (a === "approve") approve();
    else if (a === "unapprove") unapprove();
    else if (a === "cancel") cancelCount();
    else if (a === "xls" && c) xls(c);
    else if ((a === "pdf" || a === "pdfs") && c) pdf(c, a === "pdfs");
  });
  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (!A || !t.closest || !/^#\/count\b/.test(location.hash)) return;
    var row = t.closest(".sc-row");
    if (row) {
      K.dirty = true;
      var q = row.querySelector("[data-q]"), l = row.querySelector("[data-l]");
      K.typed[row.getAttribute("data-row")] = { q: q ? q.value : "", l: l ? l.value : "" };
      return;
    }
    if (t.hasAttribute && t.hasAttribute("data-sc-q")) {
      K.q = t.value; clearTimeout(K.qt);
      K.qt = setTimeout(function () { A.route(); var s = document.querySelector("[data-sc-q]"); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }, 350);
    }
  });

  // 8.9.97: no own More tile – opened from the Stock page (owner: "too many tiles")
  window.EZCount = { can: function () { A = window.EZApp; return canCount(); }, open: function () { return (K.list || []).filter(function (c) { return c.status === "counting"; }).length; } };

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      count: function (parts) {
        A = window.EZApp;
        if (!canCount()) return '<div class="card empty"><b>Stock count is for warehouse staff and the office</b></div>';
        if (!window.EZInv) return '<div class="card empty"><b>Loading…</b></div>';
        if (parts[1] === "c" && parts[2]) {
          var c = cur(parts[2]);
          if (!K.list) return '<div class="card empty"><b>Loading…</b></div>';
          if (!c) return back("#/count", "Stock count") + '<div class="card empty"><b>Stock count not found</b></div>';
          watchLines(c.id);
          var pk = parts.slice(2).join("/");
          if (K.placeOf !== pk) { K.placeOf = pk; K.typed = {}; K.dirty = false; }
          if (parts[3] === "s") { var wh = decodeURIComponent(parts[4] || ""), loc = decodeURIComponent(parts[5] || ""); K.wh = wh; return viewPlace(c, wh, loc === "_" ? "" : loc); }
          if (parts[3] === "u") return viewCust(c, decodeURIComponent(parts[4] || ""));
          K.cur = null; K.dirty = false;
          return viewCount(c.id);
        }
        K.cur = null;
        return viewHome();
      }
    },
    // keep typed counts on screen while other data arrives
    holdRefresh: function (hash) { return /^#\/count\/c\/[^/]+\/(s|u)\//.test(hash) && !!document.activeElement && /INPUT|SELECT/.test(document.activeElement.tagName) && !!document.activeElement.closest(".sc-row, .sc-bar, main"); },
    banners: function () {
      A = window.EZApp;
      if (!canCount()) return "";
      var o = (K.list || []).filter(function (c) { return c.status === "counting"; })[0];
      return o ? '<a class="card sc-ban" href="#/count/c/' + e(o.id) + '"><b>📋 Stock count ' + e(o.no || "") + " is open</b><span>Stock as on " + e(A.fmtDate(o.date)) + " · tap to count →</span></a>" : "";
    },
    subscribe: function (st, add) {
      A = window.EZApp;
      K.list = null; K.err = "";
      if (K.unsub) { K.unsub(); K.unsub = null; } K.linesOf = "";
      if (!canCount()) return;
      add(A.S.db().collection("stockcounts").orderBy("createdAt", "desc").limit(50).onSnapshot(function (s) {
        K.list = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        A.refresh();
      }, function (x) { K.list = []; K.err = errMsg(x); A.refresh(); }));
      add(function () { if (K.unsub) { K.unsub(); K.unsub = null; } K.linesOf = ""; });
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
