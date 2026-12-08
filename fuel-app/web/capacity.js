/*
 * 8.7.2 Warehouse capacity (owner: "only my access – remaining warehouse CBM; give each warehouse total CBM and SQM;
 * our current customers and their total CBM as a start CBM; all shown, including the Open Yard; only I can use it").
 *
 * More → "Warehouse capacity" (#/cap), only the MAIN owner (A.isMainOwner(); rules whcap/{id}: isMainOwner()).
 * One doc whcap/main:
 *   wh    {<warehouseId>: {cbm, sqm}}                     – total space of each warehouse (CBM and / or SQM)
 *   start {"<customerId>|<warehouseId>": {cbm, sqm, date, name}} – the customer's goods on the start date (typed once)
 * Customer now = start CBM + goods IN − goods OUT from the app's notes dated AFTER the start date
 * (no start typed = the app's own stock for that customer). SQM is typed (the app records CBM only) – used for the Open Yard.
 * Remaining = total − used, per warehouse and for all warehouses together.
 */
(function () {
  "use strict";
  var A = null;
  var K = { locs: {}, doc: null, err: "", stock: null, loading: false, at: 0, open: {}, unsub: null, uid: "" };

  function e(s) { return A.esc(s); }
  function num(x) { return Number(x) || 0; }
  function f3(x) { return (Math.round(num(x) * 1000) / 1000).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function f0(x) { return Math.round(num(x)).toLocaleString("en-US"); }
  function can() { A = A || window.EZApp; return !!A.st.user && !!A.isMainOwner && A.isMainOwner(); }
  function whList() { return A.tcfg().warehouses || []; }
  function custList() { return (window.EZWh && window.EZWh.customers && window.EZWh.customers()) || []; }
  function ref() { return A.S.db().collection("whcap").doc("main"); }
  function D() { return K.doc || {}; }

  function loadStock(force) {
    if (K.loading || (!force && K.stock && Date.now() - K.at < 60000)) return;
    if (!window.EZInv || !window.EZInv.stockAt) { K.err = "Stock engine not loaded."; return; }
    K.loading = true;
    window.EZInv.stockAt("").then(function (b) { K.stock = b; K.at = Date.now(); K.loading = false; A.refresh(); })
      .catch(function (x) { K.loading = false; K.err = (x && x.message) || "Could not read the goods notes."; A.refresh(); });
  }

  /** rows per warehouse: [{cid, name, start, startDate, since, now, sqm, typed}] */
  function compute() {
    var st = D().start || {}, by = {}, names = {};
    custList().forEach(function (c) { names[c.id] = c.name; });
    function row(cid, wh) {
      var k = cid + "|" + wh;
      by[wh] = by[wh] || {};
      if (!by[wh][cid]) by[wh][cid] = { cid: cid, wh: wh, key: k, name: names[cid] || "", app: 0, ev: [], s: st[k] || null };
      return by[wh][cid];
    }
    (K.stock || []).forEach(function (b) {
      if (!b.cust) return;
      var r = row(b.cust, b.wh || "");
      if (!r.name && b.custName) r.name = b.custName;
      r.app += num(b.cbm);
      r.ev = r.ev.concat(b.ev || []);
    });
    Object.keys(st).forEach(function (k) { var p = k.split("|"); var r = row(p[0], p.slice(1).join("|")); if (!r.name) r.name = st[k].name || ""; });
    var out = {};
    Object.keys(by).forEach(function (wh) {
      out[wh] = Object.keys(by[wh]).map(function (cid) {
        var r = by[wh][cid];
        if (r.s) {
          var since = 0, inC = 0, outC = 0;
          r.ev.forEach(function (v) { if ((v.date || "") > (r.s.date || "")) { if (v.type === "in") inC += num(v.cbm); else outC += num(v.cbm); } });
          since = inC - outC;
          r.inC = inC; r.outC = outC; r.now = num(r.s.cbm) + since; r.sqm = num(r.s.sqm); r.typed = true;
        } else { r.now = r.app; r.sqm = 0; r.typed = false; }
        if (Math.abs(r.now) < 0.0005) r.now = 0;
        return r;
      }).filter(function (r) { return r.typed || Math.abs(r.now) > 0.0005; })
        .sort(function (a, b) { return b.now - a.now || (a.name || "").localeCompare(b.name || ""); });
    });
    return out;
  }

  function bar(used, total) {
    if (!(total > 0)) return "";
    var p = Math.max(0, Math.min(100, used / total * 100)), cls = p >= 95 ? "bad" : p >= 80 ? "warn" : "ok";
    return '<div class="cap-bar ' + cls + '"><i style="width:' + p.toFixed(1) + '%"></i></div>';
  }
  function pct(used, total) { return total > 0 ? Math.round(used / total * 100) + "% full" : ""; }

  function box(label, total, used, unit, dec) {
    var fm = dec ? f3 : f0;
    if (!(total > 0) && !(used > 0)) return "";
    var left = total - used;
    return '<div class="cap-box"><div class="cap-l">' + e(label) + "</div>" +
      (total > 0 ? '<div class="cap-left' + (left < 0 ? " neg" : "") + '"><b>' + fm(left) + "</b> " + unit + " left</div>" : '<div class="cap-left"><b>' + fm(used) + "</b> " + unit + " used</div>") +
      (total > 0 ? '<div class="sub">' + fm(used) + " used of " + fm(total) + " · " + pct(used, total) + "</div>" + bar(used, total) : '<div class="sub">Total not set – tap ✏️</div>') + "</div>";
  }

  // ------------------------------------------------------------------ 8.7.3 location list (Excel upload)

  var LOADING = /loading|^la$|dock|staging/i;
  function isLoading(l) { return LOADING.test(l[1] || "") || /-LA-\d|-MLB$/i.test(l[0]); }
  /** per warehouse, from the uploaded location list + the app's goods at those location codes */
  function locStats(wh) {
    var L = K.locs[wh];
    if (!L || !L.rows || !L.rows.length) return null;
    var goods = {}, gcust = {};
    (K.stock || []).forEach(function (b) {
      if ((b.wh || "") !== wh || !b.loc || !(b.qty > 0)) return;
      goods[b.loc] = (goods[b.loc] || 0) + num(b.cbm);
      (gcust[b.loc] = gcust[b.loc] || {})[b.custName || b.cust] = true;
    });
    var alloc = {};
    (L.alloc || []).forEach(function (a) { var k = String(a[0] || "").toUpperCase(); (alloc[k] = alloc[k] || []).push(a); });
    var o = { n: 0, av: 0, occ: 0, un: 0, shelfCap: 0, loadCap: 0, occC: 0, unC: 0, loadUsed: 0, secs: {}, cust: {}, loads: [], unknown: 0, goodsC: 0 }, known = {};
    L.rows.forEach(function (l) {
      var code = String(l[0] || "").toUpperCase(), cbm = num(l[4]), st = String(l[5] || ""), cu = String(l[6] || "").trim();
      known[code] = true;
      var g = goods[code] || 0, names = Object.keys(gcust[code] || {});
      if (cu && names.indexOf(cu) < 0) names.unshift(cu);
      o.goodsC += g;
      if (isLoading(l)) {
        var al = (alloc[code] || []).reduce(function (t, a) { return t + num(a[2]); }, 0) + g;
        (alloc[code] || []).forEach(function (a) { if (a[1] && names.indexOf(a[1]) < 0) names.push(a[1]); });
        o.loadCap += cbm; o.loadUsed += Math.min(al, cbm);
        o.loads.push({ code: code, type: l[2] || l[1] || "", cap: cbm, used: al, names: names });
        names.forEach(function (nm) { var c = o.cust[nm] = o.cust[nm] || { n: 0, cbm: 0, goods: 0 }; c.goods += g; });
        (alloc[code] || []).forEach(function (a) { if (a[1]) { var c = o.cust[a[1]] = o.cust[a[1]] || { n: 0, cbm: 0, goods: 0 }; c.cbm += num(a[2]); } });
        return;
      }
      o.n++; o.shelfCap += cbm;
      var sk = (l[1] || "–") + (l[2] ? " · Level " + l[2] : ""), sc = o.secs[sk] = o.secs[sk] || { n: 0, av: 0, occ: 0, un: 0, cap: 0, free: 0 };
      sc.n++; sc.cap += cbm;
      if (/unavail|block|damag|not use|closed/i.test(st)) { o.un++; o.unC += cbm; sc.un++; return; }
      if (/occup|full|used|reserved/i.test(st) || cu || g > 0) {
        o.occ++; o.occC += cbm; sc.occ++;
        names.forEach(function (nm) { var c = o.cust[nm] = o.cust[nm] || { n: 0, cbm: 0, goods: 0 }; c.n++; c.cbm += cbm / names.length; c.goods += g / names.length; });
        return;
      }
      o.av++; sc.av++; sc.free += cbm;
    });
    Object.keys(goods).forEach(function (k) { if (!known[k]) o.unknown++; });
    o.total = o.shelfCap + o.loadCap; o.used = o.occC + o.loadUsed; o.free = o.total - o.used - o.unC;
    o.file = L.file || ""; o.at = L.at || 0;
    return o;
  }
  function locCard(w, o) {
    var h = '<div class="cap-loc"><div class="cap-l">📍 BY LOCATION · ' + f0(o.n) + " shelves + " + o.loads.length + " loading areas</div>" +
      '<div class="cap-kpis"><span><b>' + f3(o.total) + "</b>Total CBM</span><span><b>" + f3(o.free) + "</b>Available CBM</span><span><b>" + f3(o.used) + "</b>Occupied CBM</span><span><b>" + f3(o.unC) + "</b>Unavailable CBM</span></div>" +
      bar(o.used + o.unC, o.total) +
      '<div class="sub" style="font-size:12.5px">Shelves ' + f3(o.shelfCap) + " CBM · loading areas " + f3(o.loadCap) + " CBM · shelf occupancy " + (o.n ? (o.occ / o.n * 100).toFixed(1) : 0) + "% (" + f0(o.occ) + " of " + f0(o.n) + ")</div>";
    h += '<div class="table-wrap"><table class="cap-t"><thead><tr><th>Section</th><th>Locations</th><th>Available</th><th>Occupied</th><th>Unavail.</th><th>CBM free</th></tr></thead><tbody>' +
      Object.keys(o.secs).sort().map(function (k) { var s2 = o.secs[k]; return "<tr><td>" + e(k) + "</td><td>" + s2.n + "</td><td>" + s2.av + "</td><td>" + s2.occ + "</td><td>" + s2.un + "</td><td>" + f3(s2.free) + "</td></tr>"; }).join("") + "</tbody></table></div>";
    if (o.loads.length) h += '<div class="table-wrap"><table class="cap-t"><thead><tr><th>Loading area</th><th>Capacity</th><th>Allocated</th><th>Remaining</th></tr></thead><tbody>' +
      o.loads.map(function (x) { return "<tr><td>" + e(x.code) + (x.names.length ? "<small>" + e(x.names.join(", ")) + "</small>" : "") + "</td><td>" + f3(x.cap) + "</td><td>" + f3(x.used) + '</td><td class="' + (x.cap - x.used < 0 ? "neg" : "") + '">' + f3(x.cap - x.used) + "</td></tr>"; }).join("") + "</tbody></table></div>";
    var cs = Object.keys(o.cust).sort(function (a, b) { return o.cust[b].cbm - o.cust[a].cbm; });
    h += cs.length ? '<div class="table-wrap"><table class="cap-t"><thead><tr><th>Customer</th><th>Shelves</th><th>Space CBM</th><th>Goods CBM</th></tr></thead><tbody>' +
      cs.map(function (k) { var c = o.cust[k]; return "<tr><td>" + e(k) + "</td><td>" + c.n + "</td><td>" + f3(c.cbm) + "</td><td>" + f3(c.goods) + "</td></tr>"; }).join("") + "</tbody></table></div>"
      : '<div class="sub">No customer on any location yet – put the customer in the Excel "Customer" column, or the goods notes\' Location.</div>';
    if (o.unknown) h += '<div class="banner warn" style="font-size:12.5px">' + o.unknown + " location code(s) on goods notes are not in this list.</div>";
    return h + '<div class="sub" style="font-size:12px">From ' + e(o.file || "the Excel") + (o.at ? " · " + e(A.fmtDate(A.dateOf ? A.dateOf(o.at) : "")) : "") + "</div></div>";
  }

  function hdrIdx(rows, need) {
    for (var i = 0; i < Math.min(rows.length, 15); i++) {
      var low = rows[i].map(function (x) { return String(x || "").toLowerCase(); });
      if (need.every(function (n) { return low.some(function (c) { return c.indexOf(n) >= 0; }); })) return i;
    }
    return -1;
  }
  function col(h, words, not) {
    for (var w = 0; w < words.length; w++) for (var i = 0; i < h.length; i++) {
      var c = String(h[i] || "").toLowerCase();
      if (c.indexOf(words[w]) >= 0 && !(not && not.test(c))) return i;
    }
    return -1;
  }
  function parseBook(book) {
    var loc = null, alloc = [];
    book.forEach(function (sh) {
      var rows = sh.rows, hi;
      if ((hi = hdrIdx(rows, ["location", "allocated"])) >= 0) {
        var H = rows[hi], ci = col(H, ["location"]), cu = col(H, ["customer"]), cb = col(H, ["allocated cbm", "cbm"]), st = col(H, ["status"]), out = col(H, ["date out", "released"]);
        rows.slice(hi + 1).forEach(function (r) {
          if (!r[ci] || !(num(r[cb]) > 0)) return;
          if ((st >= 0 && /releas|out|closed|cancel/i.test(r[st] || "")) || (out >= 0 && r[out])) return;
          alloc.push([String(r[ci]).trim().toUpperCase(), String(r[cu] || "").trim(), num(r[cb])]);
        });
        return;
      }
      if ((hi = hdrIdx(rows, ["location", "cbm"])) >= 0) {
        var G = rows[hi], c0 = col(G, ["location code", "location"]), se = col(G, ["section", "zone"]), lv = col(G, ["level"]), rk = col(G, ["rack", "bay"]),
          cm = col(G, ["cbm"]), s2 = col(G, ["status"]), cs = col(G, ["customer"]), it = col(G, ["item", "sku"]);
        var list = [];
        rows.slice(hi + 1).forEach(function (r) {
          var code = String(r[c0] || "").trim().toUpperCase();
          if (!code || /^total/i.test(code) || !(num(r[cm]) > 0)) return;
          list.push([code, se >= 0 ? String(r[se] || "") : "", lv >= 0 ? String(r[lv] || "") : "", rk >= 0 ? String(r[rk] || "") : "", Math.round(num(r[cm]) * 1e6) / 1e6,
            s2 >= 0 ? String(r[s2] || "") : "", cs >= 0 ? String(r[cs] || "").trim() : "", it >= 0 ? String(r[it] || "").trim() : ""]);
        });
        // the biggest sheet with location codes + CBM wins (a small "setup" sheet also has those words)
        if (list.length > 3 && (!loc || list.length > loc.rows.length)) loc = { sheet: sh.name, rows: list };
      }
    });
    return { loc: loc, alloc: alloc };
  }
  function uploadSheet(wh) {
    var w = whList().filter(function (x) { return x.id === wh; })[0] || { name: wh };
    A.sheet('<h2 style="margin:0 0 8px">📥 ' + e(w.name) + ' – location list</h2><div class="stack">' +
      '<p class="sub" style="margin:0">Choose the Excel file (.xlsx) with the sheet of location codes and CBM (columns like Location Code, Section, Level, Rack, CBM, Status, Customer). ' +
      'A "Loading Allocations" sheet (Location Code, Customer Name, Allocated CBM, Status) is read too. Uploading again replaces the list.</p>' +
      '<input type="file" id="cap-file" accept=".xlsx"><div id="cap-prev"></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="cap-up" disabled>Save list</button></div></div>');
    var got = null, fname = "";
    document.getElementById("cap-file").onchange = function (ev) {
      var f = ev.target.files[0], pv = document.getElementById("cap-prev");
      if (!f) return;
      fname = f.name; pv.innerHTML = '<div class="sub">Reading…</div>';
      if (!window.EZSheet || !window.EZSheet.book) { pv.innerHTML = '<div class="banner bad">Excel reader not loaded.</div>'; return; }
      f.arrayBuffer().then(window.EZSheet.book).then(function (book) {
        got = parseBook(book);
        if (!got.loc) { pv.innerHTML = '<div class="banner bad">No sheet with "Location" and "CBM" columns was found.</div>'; got = null; return; }
        var tot = got.loc.rows.reduce(function (t, l) { return t + l[4]; }, 0), cu = {}, secs = {};
        got.loc.rows.forEach(function (l) { if (l[6]) cu[l[6]] = 1; secs[l[1] || "–"] = (secs[l[1] || "–"] || 0) + 1; });
        pv.innerHTML = '<div class="banner good" style="display:block">✅ Sheet "' + e(got.loc.sheet) + '": <b>' + f0(got.loc.rows.length) + "</b> locations · <b>" + f3(tot) + "</b> CBM<br>" +
          Object.keys(secs).map(function (k) { return e(k) + " " + secs[k]; }).join(" · ") + "<br>Customers on locations: " + Object.keys(cu).length + " · loading allocations: " + got.alloc.length + "</div>";
        document.getElementById("cap-up").disabled = false;
      }).catch(function (x) { pv.innerHTML = '<div class="banner bad">' + e(x.message) + "</div>"; });
    };
    document.getElementById("cap-up").onclick = function () {
      if (!got) return;
      var b = this; b.disabled = true; b.textContent = "Saving…";
      A.S.db().collection("whcap").doc("loc_" + wh).set({ wh: wh, file: fname, sheet: got.loc.sheet, rows: got.loc.rows.map(function (l) { return JSON.stringify(l); }),
        alloc: got.alloc.map(function (a) { return JSON.stringify(a); }), at: Date.now(), by: (A.st.user || {}).name || "" })
        .then(function () { var c = document.querySelector(".scrim [data-close]"); if (c) c.click(); A.toast("Location list saved"); })
        .catch(function (x) { b.disabled = false; b.textContent = "Save list"; A.toast(x.code === "permission-denied" ? "The new Firebase rules are not published yet" : x.message); });
    };
  }

  function dec(x) { try { return typeof x === "string" ? JSON.parse(x) : x; } catch (er) { return []; } }
  function watch() {
    var uid = (A.st.user || {}).uid || "";
    if (K.uid !== uid) { if (K.unsub) K.unsub(); K.unsub = null; K.doc = null; K.stock = null; K.err = ""; K.uid = uid; }
    if (K.unsub) return;
    K.unsub = A.S.db().collection("whcap").onSnapshot(function (s) {
      var doc = {}, locs = {};
      s.docs.forEach(function (d) { if (d.id === "main") doc = d.data(); else if (/^loc_/.test(d.id)) { var x = d.data(); x.rows = (x.rows || []).map(dec); x.alloc = (x.alloc || []).map(dec); locs[d.id.slice(4)] = x; } });
      K.doc = doc; K.locs = locs; K.err = ""; A.refresh();
    },
      function (x) { K.doc = {}; K.unsub = function () {}; K.err = x.code === "permission-denied" ? "The new Firebase rules are not published yet – publish the rules file, then reopen." : x.message; A.refresh(); });
  }
  function view() {
    if (!can()) return '<a class="link back-link" href="#/more">← More</a><div class="card empty"><b>Only the owner can open this page</b></div>';
    watch();
    if (K.doc === null && !K.err) return '<a class="link back-link" href="#/more">← More</a><div class="card empty">Loading…</div>';
    loadStock(false);
    var d = D(), whs = whList(), rows = compute(), T = { c: 0, cu: 0, s: 0, su: 0 };
    var h = '<a class="link back-link" href="#/more">← More</a><div class="cap-top"><h1>📐 Warehouse capacity</h1><span class="chip">🔒 Only you</span></div>';
    if (K.err) h += '<div class="banner bad">' + e(K.err) + "</div>";
    if (!K.stock) h += '<div class="banner">Reading the goods notes…</div>';
    var cards = whs.map(function (w) {
      var cap = (d.wh || {})[w.id] || {}, list = rows[w.id] || [], used = 0, usedS = 0;
      list.forEach(function (r) { used += r.now; usedS += r.sqm; });
      var lo = locStats(w.id);
      if (lo) { T.c += lo.total; T.cu += lo.used + lo.unC; } else { T.c += num(cap.cbm); T.cu += used; }
      T.s += num(cap.sqm); T.su += usedS;
      var open = K.open[w.id] !== false;
      var c = '<div class="card stack cap-wh"><div class="cap-head"><b>🏭 ' + e(w.name) + '</b><span class="cap-btns"><button class="btn small" data-cap="up" data-v="' + e(w.id) + '">📥 Locations Excel</button><button class="btn small" data-cap="wh" data-v="' + e(w.id) + '">✏️ Total space</button></span></div>' +
        (lo ? locCard(w, lo) : "") +
        '<div class="cap-grid">' + (box(lo ? "GOODS CBM (notes)" : "CBM", lo ? lo.total : num(cap.cbm), used, "CBM", true) + box("SQM", num(cap.sqm), usedS, "SQM", false) ||
          '<div class="sub">Set this warehouse\'s total CBM and / or SQM (✏️ Total space).</div>') + "</div>";
      c += '<button class="link" data-cap="tog" data-v="' + e(w.id) + '">' + (open ? "▾" : "▸") + " Customers here (" + list.length + ")</button>";
      if (open) {
        c += list.length ? '<div class="cap-list">' + list.map(function (r) {
          return '<button class="cap-row" data-cap="cust" data-v="' + e(r.key) + '"><span><b>' + e(r.name || "Customer") + "</b><small>" +
            (r.typed ? "Start " + f3(r.s.cbm) + " CBM on " + e(A.fmtDate(r.s.date)) + (r.inC || r.outC ? " · +" + f3(r.inC) + " IN · −" + f3(r.outC) + " OUT since" : " · no notes since") : "From the app's goods notes (no start CBM)") +
            "</small></span><span class=\"cap-n\"><b>" + f3(r.now) + "</b> CBM" + (r.sqm ? "<small>" + f0(r.sqm) + " SQM</small>" : "") + "</span></button>";
        }).join("") + "</div>" : '<div class="sub">No customer goods here yet.</div>';
        c += '<button class="btn small" data-cap="add" data-v="' + e(w.id) + '">+ Add customer start CBM</button>';
      }
      return c + "</div>";
    }).join("");
    h += '<div class="card stack cap-all"><b>All warehouses</b><div class="cap-grid">' + (box("CBM", T.c, T.cu, "CBM", true) + box("SQM", T.s, T.su, "SQM", false) || '<div class="sub">Set each warehouse\'s total space below.</div>') + "</div>" +
      '<div class="sub" style="font-size:12px">With a location list: total = all location CBM; occupied = locations with goods / a customer / status Occupied + loading-area allocations. Customer goods = start CBM + goods IN − goods OUT after the start date. SQM is typed (Open Yard).</div></div>';
    return h + cards + '<button class="btn block" data-cap="reload">↻ Recalculate now</button>';
  }

  function save(fields) {
    fields.at = Date.now(); fields.by = (A.st.user || {}).name || "";
    return ref().set(fields, { merge: true });
  }

  function whSheet(id) {
    var w = whList().filter(function (x) { return x.id === id; })[0] || { name: id }, cap = (D().wh || {})[id] || {};
    A.sheet('<h2 style="margin:0 0 8px">🏭 ' + e(w.name) + ' – total space</h2><div class="stack">' +
      A.field("cap-c", "Total CBM (storage volume)", "number", cap.cbm || "", 'inputmode="decimal" step="0.001" min="0"') +
      A.field("cap-s", "Total SQM (floor / yard area)", "number", cap.sqm || "", 'inputmode="decimal" step="0.01" min="0"') +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="cap-go">Save</button></div></div>');
    document.getElementById("cap-go").onclick = function () {
      var c = num(document.getElementById("f-cap-c").value), s = num(document.getElementById("f-cap-s").value), o = { wh: {} };
      o.wh[id] = { cbm: c, sqm: s };
      save(o).then(function () { var b = document.querySelector(".scrim [data-close]"); if (b) b.click(); A.toast("Saved"); })
        .catch(function (x) { A.toast(x.code === "permission-denied" ? "The new Firebase rules are not published yet" : x.message); });
    };
  }

  function custSheet(key, wh) {
    var st = (D().start || {})[key] || null, p = key ? key.split("|") : [], cid = p[0] || "", w = wh || p.slice(1).join("|");
    var whName = (whList().filter(function (x) { return x.id === w; })[0] || { name: w }).name;
    var cs = custList().filter(function (c) { return c.active !== false; }).slice().sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    var nm = (custList().filter(function (c) { return c.id === cid; })[0] || {}).name || (st && st.name) || "";
    A.sheet('<h2 style="margin:0 0 8px">Start CBM · ' + e(whName) + '</h2><div class="stack">' +
      (cid ? '<div><b>' + e(nm || "Customer") + "</b></div>" : '<div class="field"><label for="f-cap-cu">Customer</label><select id="f-cap-cu"><option value="">Choose…</option>' +
        cs.map(function (c) { return '<option value="' + e(c.id) + '">' + e(c.name) + "</option>"; }).join("") + "</select></div>") +
      A.field("cap-sc", "Their total CBM on the start date", "number", st ? st.cbm : "", 'inputmode="decimal" step="0.001" min="0"') +
      A.field("cap-sd", "Start date", "date", st ? st.date : A.today(), "") +
      A.field("cap-ss", "SQM they use (optional – Open Yard)", "number", st && st.sqm ? st.sqm : "", 'inputmode="decimal" step="0.01" min="0"') +
      '<p class="sub" style="margin:0;font-size:12.5px">Goods IN / OUT notes dated after the start date are added / taken off automatically.</p>' +
      '<div class="btn-row">' + (st ? '<button class="btn bad" id="cap-del">Remove start</button>' : "") + '<button class="btn" data-close>Cancel</button><button class="btn primary" id="cap-go">Save</button></div></div>');
    var done = function () { var c = document.querySelector(".scrim [data-close]"); if (c) c.click(); A.toast("Saved"); };
    var fail = function (x) { A.toast(x.code === "permission-denied" ? "The new Firebase rules are not published yet" : x.message); };
    document.getElementById("cap-go").onclick = function () {
      var id = cid || (document.getElementById("f-cap-cu") || {}).value;
      if (!id) { A.toast("Please choose the customer"); return; }
      var date = document.getElementById("f-cap-sd").value || A.today();
      var name = (custList().filter(function (c) { return c.id === id; })[0] || {}).name || nm;
      var o = { start: {} };
      o.start[id + "|" + w] = { cbm: num(document.getElementById("f-cap-sc").value), sqm: num(document.getElementById("f-cap-ss").value), date: date, name: name };
      save(o).then(done).catch(fail);
    };
    var del = document.getElementById("cap-del");
    if (del) del.onclick = function () {
      ref().update(new firebase.firestore.FieldPath("start", key), firebase.firestore.FieldValue.delete()).then(done).catch(fail);
    };
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-cap]");
    if (!el || !A || !can()) return;
    var a = el.getAttribute("data-cap"), v = el.getAttribute("data-v");
    if (a === "wh") whSheet(v);
    else if (a === "add") custSheet("", v);
    else if (a === "up") uploadSheet(v);
    else if (a === "cust") custSheet(v);
    else if (a === "tog") { K.open[v] = K.open[v] === false; A.refresh(); }
    else if (a === "reload") { K.stock = null; loadStock(true); A.refresh(); }
  });

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { cap: function () { A = window.EZApp; return view(); } },
    menu: function () {
      A = window.EZApp;
      return can() ? [{ href: "#/cap", label: "Warehouse capacity", icon: A.ICON.box || A.ICON.list, note: "🔒 Only you · total CBM / SQM, customers, space left" }] : [];
    },
    holdRefresh: function () { return false; }
  });
})();
