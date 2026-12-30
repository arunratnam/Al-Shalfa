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
  var K = { lk: { on: false, wh: "", sel: {} }, secOpen: {}, doc: null, err: "", stock: null, loading: false, at: 0, open: {}, unsub: null, uid: "", sel: "all", shown: {}, played: false };

  function e(s) { return A.esc(s); }
  function num(x) { return Number(x) || 0; }
  function f3(x) { return (Math.round(num(x) * 1000) / 1000).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function f0(x) { return Math.round(num(x)).toLocaleString("en-US"); }
  // 8.9.127 (owner: "give them the same view as mine – all shelves and sections – but they can't add or delete anything"):
  // own() = the main EZ Management account changes it; can() = sees it (also warehouse people / Move goods people), view only
  function own() { A = A || window.EZApp; return !!A.st.user && !!A.isMainOwner && A.isMainOwner(); }
  function can() { return own() || locsOk(); }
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
  function compute(all) {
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
      // 8.9.183: a batch that left completely with less (or more) CBM than it came in with is 0 in the stock – the history follows that
      var left = (b.ev || []).reduce(function (t, v) { return t + (v.type === "in" || v.type === "mvin" ? 1 : -1) * num(v.cbm); }, 0) - num(b.cbm);
      if (Math.abs(left) > 0.0005) (r.fix = r.fix || []).push({ date: b.last || "", c: left });
    });
    Object.keys(st).forEach(function (k) { var p = k.split("|"); var r = row(p[0], p.slice(1).join("|")); if (!r.name) r.name = st[k].name || ""; });
    var out = {};
    Object.keys(by).forEach(function (wh) {
      out[wh] = Object.keys(by[wh]).map(function (cid) {
        var r = by[wh][cid];
        if (r.s) {
          var since = 0, inC = 0, outC = 0;
          r.ev.forEach(function (v) { if ((v.date || "") > (r.s.date || "")) { if (v.type === "in" || v.type === "mvin") inC += num(v.cbm); else outC += num(v.cbm); } });
          since = inC - outC;
          // 8.9.98: shipments typed by hand after the start (not on a Goods IN / OUT note), by date
          var addIn = 0, addOut = 0;
          (r.s.adds || []).forEach(function (x) { if (num(x.cbm) < 0) addOut -= num(x.cbm); else addIn += num(x.cbm); });
          r.addIn = addIn; r.addOut = addOut; r.addN = (r.s.adds || []).length;
          r.inC = inC; r.outC = outC; r.now = num(r.s.cbm) + addIn - addOut + since; r.sqm = num(r.s.sqm); r.typed = true;
        } else { r.now = r.app; r.sqm = 0; r.typed = false; }
        if (Math.abs(r.now) < 0.0005) r.now = 0;
        return r;
      }).filter(function (r) { return all || r.typed || Math.abs(r.now) > 0.0005; })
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

  // ------------------------------------------------------------------ 8.7.5 dashboard per warehouse (owner's Excel layout, animated)
  /** wh[<id>] = {shelf, load, cbm, sqm, unC, note, secs [{name, levels, locs, un, occ}], areas [{code, type, cap, alloc}]} */
  function shelfC(cap) { return cap.shelf != null ? num(cap.shelf) : cap.load != null ? 0 : num(cap.cbm); }
  function loadC(cap) { return (cap.areas || []).length ? cap.areas.reduce(function (t, a) { return t + num(a.cap); }, 0) : num(cap.load); }
  function totC(cap) { return shelfC(cap) + loadC(cap); }
  function codesAt(wh) { return Object.keys(cbmAt(wh)); }
  /** CBM of goods on each location code of a warehouse now (from the goods notes + moves) */
  function cbmAt(wh) {
    var s = {};
    (K.stock || []).forEach(function (b) { if ((b.wh || "") === wh && b.loc && num(b.qty) > 0) { var c = String(b.loc).toUpperCase(); s[c] = (s[c] || 0) + Math.max(num(b.cbm), 0); } });
    return s;
  }
  // 8.9.129 locked / booked shelves (locations.js keeps them)
  function L8() { return window.EZLocs && EZLocs.lockOf ? EZLocs : null; }
  function lockOf(wh, c) { var x = L8(); return x ? x.lockOf(wh, c) : null; }
  function lockOk() { var x = L8(); return !!(x && x.lockOk()); }
  function capC(wh, c, fb) { return window.EZLocs && EZLocs.capOf ? EZLocs.capOf(wh, c) : num(fb); }
  function lkOn(wh) { return K.lk.on && K.lk.wh === wh; }
  function lkCodes(wh) { var o = {}, x = L8(); if (x) x.locks(wh).forEach(function (g) { (g.codes || []).forEach(function (c) { o[c] = g; }); }); return o; }
  function metaOf(wh, c) { return window.EZLocs && EZLocs.meta ? EZLocs.meta(wh, c) : null; }
  /** occupied locations of a section: typed, else location codes in the goods notes that carry the section name (SH-GR-…) */
  function secOcc(sc, codes, wh) {
    if (sc.occ !== "" && sc.occ != null) return num(sc.occ);
    // 8.9.114: sections from the location Excel – a shelf counts as occupied when goods are on it (Goods IN / OUT / moves, by itself)
    if (sc.key) return codes.filter(function (c) { var m = metaOf(wh, c); return m && !m.area && (m.sec + "|" + (m.lvl || "")) === sc.key; }).length;
    var n = String(sc.name || "").toUpperCase().trim();
    if (!n) return 0;
    return codes.filter(function (c) { return c.split(/[^A-Z0-9]+/).indexOf(n) >= 0; }).length;
  }
  function stats(w, rows) {
    var cap = (D().wh || {})[w.id] || {}, list = rows[w.id] || [], used = 0, usedS = 0, at = cbmAt(w.id), lks = lkCodes(w.id), codes = Object.keys(at);
    // 8.9.129: a locked shelf counts as used (occupied, its whole CBM) even while empty
    Object.keys(lks).forEach(function (c) { if (codes.indexOf(c) < 0) codes.push(c); });
    var useC = function (c) { return lks[c] ? Math.max(num(at[c]), capC(w.id, c)) : num(at[c]); };
    list.forEach(function (r) { used += r.now; usedS += r.sqm; });
    var secs = (cap.secs || []).map(function (s) {
      var o = { name: s.name || "", levels: s.levels || "", locs: num(s.locs), un: num(s.un), occ: secOcc(s, codes, w.id), auto: s.occ === "" || s.occ == null, cbm: num(s.cbm), key: s.key || "" };
      if (s.key) o.occC = codes.reduce(function (t, c) { var m = metaOf(w.id, c); return t + (m && !m.area && (m.sec + "|" + (m.lvl || "")) === s.key ? useC(c) : 0); }, 0);
      o.av = Math.max(0, o.locs - o.occ - o.un); return o;
    });
    // 8.9.114: allocated CBM of a loading area = the goods on that code now, unless a number was typed
    var areas = (cap.areas || []).map(function (a) { var auto = a.alloc === "" || a.alloc == null; return { code: a.code || "", type: a.type || "", cap: num(a.cap), alloc: auto ? (lks[String(a.code || "").toUpperCase()] ? Math.max(num(a.cap), num(at[String(a.code || "").toUpperCase()])) : num(at[String(a.code || "").toUpperCase()])) : num(a.alloc), auto: auto, lk: lks[String(a.code || "").toUpperCase()] || null }; });
    var o = { cap: cap, list: list, used: used, usedS: usedS, secs: secs, areas: areas, shelf: shelfC(cap), load: loadC(cap), unC: num(cap.unC), sqm: num(cap.sqm) };
    o.lks = lks; o.at = at; o.lkG = L8() ? L8().locks(w.id) : [];
    o.resC = Object.keys(lks).reduce(function (t, c) { return t + Math.max(capC(w.id, c) - num(at[c]), 0); }, 0);
    o.lkSqm = o.lkG.reduce(function (t, g) { return t + num(g.sqm); }, 0);
    o.total = o.shelf + o.load; o.avail = o.total - used - o.unC - o.resC;
    o.locs = secs.reduce(function (t, s) { return t + s.locs; }, 0);
    o.occL = secs.reduce(function (t, s) { return t + s.occ; }, 0);
    o.avL = secs.reduce(function (t, s) { return t + s.av; }, 0);
    o.unL = secs.reduce(function (t, s) { return t + s.un; }, 0);
    o.rate = o.locs ? o.occL / o.locs * 100 : 0;
    o.pct = o.total > 0 ? Math.max(0, (used + o.unC + o.resC) / o.total * 100) : 0;
    o.setup = o.total > 0 || secs.length || areas.length;
    return o;
  }
  /** count-up number: starts from what was shown last time (so a refresh doesn't replay from 0) */
  function cn(key, v, dec) { return '<b class="cd-num" data-k="' + e(key) + '" data-v="' + num(v) + '" data-dec="' + (dec || 0) + '">' + (dec ? f3(v) : f0(v)) + "</b>"; }
  function ring(p, key) {
    var c = 2 * Math.PI * 42, q = Math.max(0, Math.min(100, p)), cls = q >= 95 ? "bad" : q >= 80 ? "warn" : "ok";
    return '<div class="cd-ring ' + cls + '"><svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="42"/><circle class="fg" cx="50" cy="50" r="42" style="stroke-dasharray:' + c.toFixed(1) +
      ";stroke-dashoffset:" + (c * (1 - q / 100)).toFixed(1) + ";--c:" + c.toFixed(1) + '"/></svg><span>' + cn(key, q, 0) + "<i>%</i><small>full</small></span></div>";
  }
  var RACK = '<svg class="cd-rack" viewBox="0 0 120 80" aria-hidden="true"><g class="fr"><path d="M8 6v70M112 6v70M8 28h104M8 52h104M8 76h104"/></g>' +
    [[14, 12], [34, 14], [56, 12], [84, 16], [18, 36], [44, 38], [70, 36], [92, 38], [14, 60], [38, 62], [64, 60], [88, 62]].map(function (b, i) {
      return '<rect class="bx" style="--i:' + i + '" x="' + b[0] + '" y="' + b[1] + '" width="' + (i % 3 ? 16 : 18) + '" height="' + (28 - (b[1] % 24) - 2) + '" rx="1.5"/>';
    }).join("") + "</svg>";

  /** 8.9.114: every shelf code of a section (from the location Excel) – CBM, used CBM, tap = the location page */
  function secCodes(wh, key, at) {
    var all = window.EZLocs ? EZLocs.codes(wh) : {}, list = Object.keys(all).filter(function (c) { var m = all[c]; return m && !m.area && (m.sec + "|" + (m.lvl || "")) === key; })
      .sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
    if (!list.length) return '<div class="sub">No shelf codes yet – upload the location Excel again.</div>';
    return rackGrid(wh, list, all, at, true);
  }
  function rackGrid(wh, list, all, at, leg) {
    var racks = {}, order = [];
    list.forEach(function (c) { var r = all[c].rack || "–"; if (!racks[r]) { racks[r] = []; order.push(r); } racks[r].push(c); });
    // the Excel's order: A–Z first, then A1, B2 … R18 (by their number)
    var rk = function (r) { var m = /^([A-Z]+)(\d*)$/.exec(r) || [r, r, ""]; return [m[2] ? 1 : 0, m[2] ? Number(m[2]) : 0, m[1]]; };
    order.sort(function (x, y) { var a = rk(x), b = rk(y); return a[0] - b[0] || a[1] - b[1] || String(a[2]).localeCompare(String(b[2])); });
    var pre = list[0] ? list[0].replace(/[A-Z]+\d*-\d+$/, "") : "";
    // one short row per rack: rack letter + its shelves (shelf no. + CBM); tap = the location page with the full code
    return '<div class="cd-codes">' + (pre ? '<div class="sub" style="font-size:11.5px;margin:0">Codes start with <b>' + e(pre) + "</b> + rack + shelf (e.g. " + e(list[0]) + ")</div>" : "") +
      '<div class="cd-rt">' + order.map(function (r) {
      return '<div class="cd-rr"><b class="cd-rl">' + e(r) + '</b><div class="cd-rs">' + racks[r].map(function (c) {
        var cap = capC(wh, c, all[c].cbm), u = num(at[c]), lk = lockOf(wh, c), cls = all[c].un ? "un" : u > cap + 1e-6 ? "ov" : lk ? "lk" : u > 0 ? "us" : "fr";
        var inner = "<b>" + (lk ? "🔒" : "") + e(all[c].shelf || c.split("-").pop()) + "</b>" + (lk ? '<small class="k">' + e(L8().short(lk.custName)) + "</small>" : u > 0 ? '<small class="u">' + (Math.round(u * 100) / 100).toFixed(2) + "</small>" : "") + "<small>" + (u > 0 && !lk ? "of " : "") + (Math.round(cap * 100) / 100).toFixed(2) + "</small>";
        // 8.9.129: lock mode – tap = select (free) / open the booking (locked); a locked shelf shows who it is booked for
        if (lkOn(wh)) return '<button type="button" class="cd-cs ' + cls + (K.lk.sel[c] ? " sel" : "") + '" title="' + e(c) + '" data-cap="' + (lk ? "lkinfo" : "lkcell") + '" data-v="' + e(c) + '" data-w="' + e(wh) + '">' + inner + "</button>";
        if (lk) return '<button type="button" class="cd-cs ' + cls + '" title="' + e(c + " · 🔒 " + (lk.custName || "")) + '" data-cap="lkinfo" data-v="' + e(c) + '" data-w="' + e(wh) + '">' + inner + "</button>";
        return '<a class="cd-cs ' + cls + '" title="' + e(c) + '" href="#/scan/loc/' + encodeURIComponent(wh) + "/" + encodeURIComponent(c) + '">' + inner + "</a>";
      }).join("") + "</div></div>";
    }).join("") + "</div>" + (leg ? '<div class="cd-leg"><span class="fr">Free</span><span class="us">Used</span><span class="ov">Over its CBM</span><span class="lk">🔒 Locked</span><span class="un">Unavailable</span></div>' : "") + "</div>";
  }
  /** 8.9.114 (owner: "well organised – GR one section, M1 one section, M2 one section"): shelf codes grouped by section, levels inside */
  function codeBlock(w, o, at) {
    if (!o.secs.some(function (s) { return s.key; })) return "";
    var all = window.EZLocs ? EZLocs.codes(w.id) : {}, groups = {}, order = [];
    o.secs.forEach(function (s) { if (!s.key) return; if (!groups[s.name]) { groups[s.name] = []; order.push(s.name); } groups[s.name].push(s); });
    var sortC = function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); };
    var h = '<div class="cd-lah">📍 SHELF CODES BY SECTION</div><div class="cd-gs">';
    h += order.map(function (g) {
      var ls = groups[g], locs = 0, cbm = 0, occ = 0, used = 0, id = w.id + "|g|" + g, op = !!K.secOpen[id];
      ls.forEach(function (s) { locs += s.locs; cbm += s.cbm; occ += s.occ; used += num(s.occC); });
      var p = cbm > 0 ? Math.min(100, used / cbm * 100) : 0;
      return '<div class="cd-g' + (op ? " open" : "") + '"><button class="cd-gh" data-cap="sec" data-v="' + e(id) + '"><span class="cd-gn">' + e(g) + '</span><span class="cd-gi"><b>Section ' + e(g) + "</b><small>" +
        ls.length + (ls.length === 1 ? " level · " : " levels · ") + f0(locs) + " shelves · " + f3(cbm) + " CBM</small><small>" + f0(occ) + " used · " + f0(locs - occ) + " free · " + f3(used) + " CBM of goods</small>" +
        '<span class="cd-gb"><i style="width:' + p.toFixed(1) + '%"></i></span></span><i class="cd-ga">' + (op ? "▾" : "▸") + "</i></button>" +
        (op ? '<div class="cd-gc">' + ls.map(function (s) {
          var list = Object.keys(all).filter(function (c) { var m = all[c]; return m && !m.area && (m.sec + "|" + (m.lvl || "")) === s.key; }).sort(sortC);
          return '<div class="cd-lv"><div class="cd-lvh"><b>' + e(g) + "-" + e(String(s.levels).replace(/^Level\s*/i, "")) + " · " + e(s.levels) + "</b><small>" + f0(s.locs) + " shelves · " + f3(s.cbm) + " CBM · " + f0(s.occ) + " used</small></div>" +
            (list.length ? rackGrid(w.id, list, all, at, false) : '<div class="sub">No codes – upload the Excel again.</div>') + "</div>";
        }).join("") + '<div class="cd-leg"><span class="fr">Free</span><span class="us">Used</span><span class="ov">Over its CBM</span><span class="lk">🔒 Locked</span><span class="un">Unavailable</span></div></div>' : "") + "</div>";
    }).join("");
    var la = o.areas, id2 = w.id + "|g|LA", op2 = !!K.secOpen[id2];
    if (la.length) h += '<div class="cd-g' + (op2 ? " open" : "") + '"><button class="cd-gh" data-cap="sec" data-v="' + e(id2) + '"><span class="cd-gn la">LA</span><span class="cd-gi"><b>Loading areas</b><small>' + la.length + " areas · " +
      f3(la.reduce(function (t, a) { return t + a.cap; }, 0)) + " CBM</small><small>" + f3(la.reduce(function (t, a) { return t + a.alloc; }, 0)) + ' CBM of goods</small></span><i class="cd-ga">' + (op2 ? "▾" : "▸") + "</i></button>" +
      (op2 ? '<div class="cd-gc"><div class="cd-rk"><div>' + la.map(function (a) {
        var cls = a.lk ? "lk" : a.alloc > a.cap + 1e-6 ? "ov" : a.alloc > 0 ? "us" : "fr", cc = String(a.code || "").toUpperCase();
        var inner = "<b>" + (a.lk ? "🔒" : "") + e(a.code) + "</b><small>" + (a.lk ? e(a.lk.custName || "Locked") : e(a.type)) + "</small><small>" + (a.alloc > 0 && !a.lk ? f3(a.alloc) + " / " : "") + f3(a.cap) + " CBM</small>";
        if (lkOn(w.id) || a.lk) return '<button type="button" class="cd-cc ' + cls + (K.lk.sel[cc] ? " sel" : "") + '" data-cap="' + (a.lk ? "lkinfo" : "lkcell") + '" data-v="' + e(cc) + '" data-w="' + e(w.id) + '">' + inner + "</button>";
        return '<a class="cd-cc ' + cls + '" href="#/scan/loc/' + encodeURIComponent(w.id) + "/" + encodeURIComponent(a.code) + '">' + inner + "</a>";
      }).join("") + "</div></div></div>" : "") + "</div>";
    return h + "</div>";
  }
  function dash(w, o) {
    var k = w.id + ":", at = cbmAt(w.id), h = '<div class="cd">';
    h += '<div class="cd-hero"><div class="cd-sweep"></div><div class="cd-ht"><div><h2>' + e(String(w.name).toUpperCase()) + " WAREHOUSE</h2><small>LOCATION CAPACITY & OCCUPANCY DASHBOARD</small>" +
      '' + (own() || lockOk() ? '<div class="cd-hb">' + (own() ? '<button class="btn small" data-cap="wh" data-v="' + e(w.id) + '">⚙ Set up</button><button class="btn small" data-cap="xl" data-v="' + e(w.id) + '">📥 Upload location Excel</button>' : "") +
        (lockOk() ? '<button class="btn small cd-lkb' + (lkOn(w.id) ? " on" : "") + '" data-cap="lkmode" data-v="' + e(w.id) + '">' + (lkOn(w.id) ? "✓ Done locking" : "🔒 Lock / book shelves") + "</button>" : "") + "</div>" : "") + '</div>' + RACK + ring(o.pct, k + "pct") + "</div></div>";
    if (lkOn(w.id)) h += '<div class="lk-help">🔒 <b>Lock mode</b> – open a section below and tap the shelves to select them (several at once for an SQM booking), then <b>Lock / book</b> at the bottom. Tap a 🔒 shelf to change or unlock it.</div>';
    if (o.cap.xl) h += '<div class="cd-src">📥 From <b>' + e(o.cap.xl.file || "Excel") + "</b> · " + f0(o.cap.xl.n) + " locations · " + e(A.fmtDate(A.dateOf ? A.dateOf(o.cap.xl.at) : "")) + " · occupied counted by itself from Goods IN / OUT</div>";
    if (!o.setup) return h + '<div class="card empty">' + (own() ? "Tap <b>⚙ Set up</b> and type the shelf CBM, sections and loading areas of " + e(w.name) + "." : e(w.name) + " is not set up yet – EZ Management adds it.") + "</div>" + custCard(w, o) + "</div>";
    h += '<div class="cd-k3">' + [["SHELF LOCATIONS", o.locs, "sh"], ["LOADING AREAS", o.areas.length, "la"], ["TOTAL REGISTERED", o.locs + o.areas.length, "tr"]].map(function (x, i) {
      return '<div class="cd-k" style="--d:' + i * 90 + 'ms"><small>' + x[0] + "</small>" + cn(k + x[2], x[1], 0) + "</div>";
    }).join("") + "</div>";
    if (o.secs.length || o.areas.length) {
      h += '<div class="table-wrap cd-tw"><table class="cd-t"><thead><tr><th>Section</th><th>Levels</th><th>Locations</th><th>Available</th><th>Occupied</th><th>Unavailable</th></tr></thead><tbody>' +
        o.secs.map(function (s, i) {
          var t = s.locs || 1;
          return '<tr style="--d:' + (i * 70 + 150) + 'ms"><td><b>' + e(s.name) + (s.levels ? "-" + e(String(s.levels).replace(/^Level\s*/i, "")) : "") + "</b>" + (s.cbm ? "<small>" + f3(s.cbm) + " CBM" + (s.occC ? " · " + f3(s.occC) + " used" : "") + "</small>" : "") + "</td><td>" + e(s.levels) + "</td><td>" + f0(s.locs) + '</td><td class="g">' + f0(s.av) + '</td><td class="r">' + f0(s.occ) +
            (s.auto && s.occ ? ' <i title="counted from the goods notes">📦</i>' : "") + "</td><td>" + f0(s.un) + "</td></tr>" +
            '<tr class="cd-sb"><td colspan="6"><div class="cd-stack"><i class="g" style="width:' + (s.av / t * 100).toFixed(1) + '%"></i><i class="r" style="width:' + (s.occ / t * 100).toFixed(1) + '%"></i><i class="u" style="width:' + (s.un / t * 100).toFixed(1) + '%"></i></div></td></tr>';
        }).join("") +
        (o.areas.length ? '<tr class="cd-la"><td colspan="2"><b>LOADING AREAS</b><small>' + o.areas.length + " locations · shared customer allocations</small></td><td>" + o.areas.length + '</td><td class="g">' +
          o.areas.filter(function (a) { return a.alloc < a.cap; }).length + '</td><td class="r">' + o.areas.filter(function (a) { return a.alloc >= a.cap && a.cap > 0; }).length + "</td><td>0</td></tr>" : "") +
        "</tbody></table></div>";
    }
    h += '<div class="cd-cbm">' + [["SHELF CBM CAPACITY", o.shelf, "s", ""], ["LOADING AREA CBM", o.load, "l", ""], ["TOTAL WAREHOUSE CBM", o.total, "t", "tot"],
      ["AVAILABLE CBM", o.avail, "a", o.avail < 0 ? "neg" : "av"], ["OCCUPIED CBM", o.used, "o", "oc"], ["UNAVAILABLE CBM", o.unC, "u", "un"]].map(function (x, i) {
      return '<div class="cd-c ' + x[3] + '" style="--d:' + (i * 80 + 200) + 'ms"><small>' + x[0] + "</small>" + cn(k + x[2], x[1], 3) + "</div>";
    }).join("") + "</div>";
    if (o.lkG.length) h += '<div class="cd-lkl">🔒 <b>' + Object.keys(o.lks).length + "</b> shelves locked for " + o.lkG.map(function (g) { return g.cust; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).length + " customer(s) · <b>" + f3(o.resC) + "</b> CBM reserved (counted as used)" + (o.lkSqm ? " · <b>" + f0(o.lkSqm) + "</b> SQM booked" : "") + "</div>";
    if (o.sqm) h += '<div class="cd-sqm">Open area <b>' + f0(o.sqm - o.usedS) + "</b> SQM left of " + f0(o.sqm) + " · " + f0(o.usedS) + " SQM used" + bar(o.usedS, o.sqm) + "</div>";
    h += '<div class="cd-occ"><div class="cd-or"><small>SHELF OCCUPANCY RATE</small><div class="cd-rate">' + cn(k + "rate", o.rate, 1).replace("cd-num", "cd-num cd-p1") + "<i>%</i></div>" +
      '<div class="cd-pb"><i style="width:' + Math.min(100, o.rate).toFixed(1) + '%"></i></div><span>' + f0(o.occL) + " of " + f0(o.locs) + " shelf locations occupied</span></div>" +
      '<div class="cd-note"><small>NOTE</small><div>' + (o.cap.note ? e(o.cap.note) : '<span class="sub">–</span>') + "</div></div></div>";
    h += codeBlock(w, o, at);
    if (o.areas.length) {
      var tc = 0, ta = 0;
      h += '<div class="cd-lah">LOADING AREA CAPACITY & CUSTOMER ALLOCATION (BY LOCATION)</div><div class="table-wrap cd-tw"><table class="cd-t cd-lt"><thead><tr><th>Location code</th><th>Type</th><th>Capacity CBM</th><th>Allocated CBM</th><th>Remaining CBM</th><th>Status</th></tr></thead><tbody>' +
        o.areas.map(function (a, i) {
          var rem = a.cap - a.alloc, st = a.cap > 0 && rem <= 0 ? ["Full", "bad"] : a.alloc > 0 ? ["Partly used", "warn"] : ["Available", "ok"];
          tc += a.cap; ta += a.alloc;
          return '<tr style="--d:' + (i * 70 + 300) + 'ms"><td><b>' + e(a.code) + "</b></td><td>" + e(a.type) + "</td><td>" + f3(a.cap) + "</td><td>" + f3(a.alloc) + '</td><td class="' + (rem < 0 ? "r" : "") + '">' + f3(rem) +
            '<div class="cd-mini"><i style="width:' + (a.cap > 0 ? Math.min(100, a.alloc / a.cap * 100) : 0).toFixed(1) + '%"></i></div></td><td><span class="cd-st ' + st[1] + '"><i></i>' + st[0] + "</span></td></tr>";
        }).join("") + '<tr class="cd-tot"><td colspan="2">TOTAL LOADING CAPACITY</td><td>' + f3(tc) + "</td><td>" + f3(ta) + "</td><td>" + f3(tc - ta) + '</td><td><span class="cd-st ' + (tc - ta <= 0 && tc > 0 ? "bad" : ta > 0 ? "warn" : "ok") + '"><i></i>' + (tc - ta <= 0 && tc > 0 ? "Full" : ta > 0 ? "Partly used" : "Available") + "</span></td></tr></tbody></table></div>";
    }
    return h + lockCard(w, o) + custCard(w, o) + lockBar(w) + "</div>";
  }
  /** 8.9.129: the warehouse's locked / booked shelves – everyone sees them, EZ Management changes them */
  /** 8.9.130: booked customers – one line per customer: shelves, booked CBM, goods inside, free, SQM (one warehouse or all) */
  function bookSum(S) {
    var m = {};
    S.forEach(function (y) {
      y.o.lkG.forEach(function (g) {
        var k = g.cid || ("n:" + (g.custName || "")), r = m[k] || (m[k] = { name: g.custName || "Customer", n: 0, cbm: 0, goods: 0, sqm: 0, whs: [], bk: 0, why: [] });
        (g.codes || []).forEach(function (c) { r.n++; r.cbm += capC(y.w.id, c); r.goods += num((y.o.at || {})[c]); });
        r.sqm += num(g.sqm); r.bk++;
        if (r.whs.indexOf(y.w.name) < 0) r.whs.push(y.w.name);
        var rt = L8() ? L8().reasonTxt({ reason: g.reason }) : ""; if (rt && r.why.indexOf(rt) < 0) r.why.push(rt);
      });
    });
    return Object.keys(m).map(function (k) { var r = m[k]; r.free = Math.max(r.cbm - r.goods, 0); return r; }).sort(function (a, b) { return b.cbm - a.cbm || a.name.localeCompare(b.name); });
  }
  function bookCard(S, all) {
    var R = bookSum(S);
    if (!R.length) return "";
    var T = R.reduce(function (t, r) { t.n += r.n; t.cbm += r.cbm; t.goods += r.goods; t.free += r.free; t.sqm += r.sqm; return t; }, { n: 0, cbm: 0, goods: 0, free: 0, sqm: 0 });
    K.bk = { R: R, T: T, title: all ? "All warehouses" : S[0].w.name };
    return '<div class="cd-lah">📌 BOOKED CUSTOMERS · TOTALS</div><div class="bk-tot"><div><small>CUSTOMERS</small><b>' + R.length + "</b></div><div><small>SHELVES</small><b>" + T.n + "</b></div><div><small>BOOKED CBM</small><b>" + f3(T.cbm) +
      "</b></div><div><small>BOOKED SQM</small><b>" + f0(T.sqm) + '</b></div></div><div class="bk-list">' + R.map(function (r) {
        return '<div class="bk-r"><div class="bk-h"><b>' + e(r.name) + "</b><span>" + r.n + " " + (r.n === 1 ? "shelf" : "shelves") + "</span></div><small>" + e(r.why.join(" · ")) + (all ? " · " + e(r.whs.join(", ")) : "") + (r.bk > 1 ? " · " + r.bk + " bookings" : "") +
          '</small><div class="bk-n"><span><small>Booked</small><b>' + f3(r.cbm) + " CBM</b></span><span><small>Goods inside</small><b>" + f3(r.goods) + " CBM</b></span><span><small>Free</small><b class=\"ok\">" + f3(r.free) + " CBM</b></span>" +
          (r.sqm ? "<span><small>SQM</small><b class=\"sq\">" + f0(r.sqm) + " SQM</b></span>" : "") + "</div>" + bar(r.goods, r.cbm) + "</div>";
      }).join("") + '<div class="bk-r bk-t"><div class="bk-h"><b>TOTAL</b><span>' + T.n + ' shelves</span></div><div class="bk-n"><span><small>Booked</small><b>' + f3(T.cbm) + " CBM</b></span><span><small>Goods inside</small><b>" + f3(T.goods) +
      " CBM</b></span><span><small>Free</small><b>" + f3(T.free) + " CBM</b></span><span><small>SQM</small><b>" + f0(T.sqm) + ' SQM</b></span></div></div></div><button class="btn small" data-cap="bkxls">⬇ Excel – booked customers</button>';
  }
  function bkXls() {
    var b = K.bk; if (!b || !window.EZBackup) return;
    var rows = [["Customer", "Reason", "Warehouses", "Shelves", "Booked CBM", "Goods inside CBM", "Free CBM", "Booked SQM"]].concat(b.R.map(function (r) {
      return [r.name, r.why.join(", "), r.whs.join(", "), r.n, +r.cbm.toFixed(3), +r.goods.toFixed(3), +r.free.toFixed(3), r.sqm];
    })).concat([["Total", "", "", b.T.n, +b.T.cbm.toFixed(3), +b.T.goods.toFixed(3), +b.T.free.toFixed(3), b.T.sqm]]);
    var xb = EZBackup.xlsx([{ name: "Booked customers", sub: b.title, rows: rows }]);
    A.saveFile(xb, "Booked-customers-" + b.title.replace(/\W+/g, "-") + ".xlsx");
  }
  /** 8.9.131: PDF report – warehouse details with %, customers holding CBM / shelves / SQM, booked customers */
  function shelvesOf(wh, cid) {
    var s = {};
    (K.stock || []).forEach(function (b) { if ((b.wh || "") === wh && b.cust === cid && b.loc && num(b.qty) > 0) s[String(b.loc).toUpperCase()] = 1; });
    return Object.keys(s).length;
  }
  function pc(a, b) { return b > 0 ? (a / b * 100).toFixed(1) + "%" : "-"; }
  function pdfData(S, all) {
    var T = { c: 0, u: 0, r: 0, un: 0, s: 0, su: 0, L: 0, LO: 0 };
    S.forEach(function (y) { var o = y.o; T.c += o.total; T.u += o.used; T.r += o.resC; T.un += o.unC; T.s += o.sqm; T.su += o.usedS; T.L += o.locs; T.LO += o.occL; });
    var av = T.c - T.u - T.r - T.un, secs = [];
    var kpis = [["Total CBM", f3(T.c)], ["Goods (occupied)", f3(T.u) + " CBM · " + pc(T.u, T.c)], ["Booked, still free", f3(T.r) + " CBM · " + pc(T.r, T.c)], ["Available", f3(av) + " CBM · " + pc(av, T.c)],
      ["Unavailable", f3(T.un) + " CBM · " + pc(T.un, T.c)], ["Full", pc(T.u + T.r + T.un, T.c)]];
    if (T.L) kpis.push(["Shelf locations", f0(T.L)], ["Shelves occupied", f0(T.LO) + " · " + pc(T.LO, T.L)]);
    if (T.s) kpis.push(["Open area SQM", f0(T.s)], ["SQM used", f0(T.su) + " · " + pc(T.su, T.s)]);
    if (all) secs.push({ title: "BY WAREHOUSE", cols: [["Warehouse", 40, "left"], ["Total CBM", 24, "right"], ["Goods CBM", 24, "right"], ["Booked free", 22, "right"], ["Available", 24, "right"], ["% full", 16, "right"], ["Shelves used", 30, "right"]],
      rows: S.map(function (y) { var o = y.o; return [y.w.name, f3(o.total), f3(o.used), f3(o.resC), f3(o.avail), o.total ? o.pct.toFixed(1) + "%" : "-", o.locs ? f0(o.occL) + " / " + f0(o.locs) : "-"]; })
        .concat([["Total", f3(T.c), f3(T.u), f3(T.r), f3(av), pc(T.u + T.r + T.un, T.c), T.L ? f0(T.LO) + " / " + f0(T.L) : "-"]]), boldLast: true });
    else {
      var o1 = S[0].o;
      if (o1.secs.length) secs.push({ title: "SECTIONS (SHELVES)", cols: [["Section", 34, "left"], ["Levels", 22, "left"], ["Shelves", 20, "right"], ["Occupied", 20, "right"], ["Available", 20, "right"], ["% used", 18, "right"], ["CBM", 26, "right"], ["Goods CBM", 22, "right"]],
        rows: o1.secs.map(function (s) { return [s.name, String(s.levels || ""), f0(s.locs), f0(s.occ), f0(s.av), pc(s.occ, s.locs), s.cbm ? f3(s.cbm) : "-", s.occC != null ? f3(s.occC) : "-"]; }) });
      if (o1.areas.length) secs.push({ title: "LOADING AREAS", cols: [["Code", 40, "left"], ["Type", 50, "left"], ["Capacity CBM", 30, "right"], ["Allocated", 28, "right"], ["% used", 20, "right"]],
        rows: o1.areas.map(function (a) { return [a.code + (a.lk ? " (booked)" : ""), a.type, f3(a.cap), f3(a.alloc), pc(a.alloc, a.cap)]; }) });
    }
    var cu = [], cT = { c: 0, sh: 0, s: 0 };
    S.forEach(function (y) { y.o.list.forEach(function (r) { if (num(r.now) <= 0 && !num(r.sqm)) return; var sh = shelvesOf(y.w.id, r.cid); cT.c += num(r.now); cT.sh += sh; cT.s += num(r.sqm);
      cu.push([r.name || "Customer"].concat(all ? [y.w.name] : []).concat([f3(r.now), pc(num(r.now), T.c), String(sh), r.sqm ? f0(r.sqm) : "-"])); }); });
    cu.sort(function (a, b) { return num(String(b[all ? 2 : 1]).replace(/,/g, "")) - num(String(a[all ? 2 : 1]).replace(/,/g, "")); });
    secs.push({ title: "CUSTOMERS HOLDING (GOODS NOW)", cols: [["Customer", all ? 52 : 74, "left"]].concat(all ? [["Warehouse", 28, "left"]] : []).concat([["CBM", 26, "right"], ["% of total", 22, "right"], ["Shelves", 18, "right"], ["SQM", 18, "right"]]),
      rows: cu.length ? cu.concat([["Total"].concat(all ? [""] : []).concat([f3(cT.c), pc(cT.c, T.c), String(cT.sh), cT.s ? f0(cT.s) : "-"])]) : [], boldLast: true, empty: "No customer goods yet." });
    var R = bookSum(S);
    if (R.length) {
      var bT = R.reduce(function (t, r) { t.n += r.n; t.c += r.cbm; t.g += r.goods; t.f += r.free; t.s += r.sqm; return t; }, { n: 0, c: 0, g: 0, f: 0, s: 0 });
      secs.push({ title: "BOOKED / LOCKED SHELVES BY CUSTOMER", cols: [["Customer", 46, "left"], ["Reason", 26, "left"], ["Shelves", 16, "right"], ["Booked CBM", 22, "right"], ["% of total", 18, "right"], ["Goods inside", 22, "right"], ["Free", 18, "right"], ["SQM", 14, "right"]],
        rows: R.map(function (r) { return [r.name + (all ? " (" + r.whs.join(", ") + ")" : ""), r.why.map(function (x) { return /2PL/.test(x) ? "2PL service" : /Booked/.test(x) ? "Booked" : "Other"; }).filter(function (x, i, l) { return l.indexOf(x) === i; }).join(", "), String(r.n), f3(r.cbm), pc(r.cbm, T.c), f3(r.goods), f3(r.free), r.sqm ? f0(r.sqm) : "-"]; })
          .concat([["Total", "", String(bT.n), f3(bT.c), pc(bT.c, T.c), f3(bT.g), f3(bT.f), bT.s ? f0(bT.s) : "-"]]), boldLast: true,
        note: "Booked shelves count as used: their free CBM is kept for that customer and is not in Available." });
    }
    var u = A.st.user || {};
    return { title: "WAREHOUSE CAPACITY REPORT", period: (all ? "All warehouses" : S[0].w.name) + " · " + A.fmtDate(A.today ? A.today() : new Date().toISOString().slice(0, 10)),
      sub: "Customers holding CBM, shelves and SQM · booked shelves", kpis: kpis, sections: secs, by: u.name || "", foot: "Warehouse capacity" };
  }
  function capPdf(share) {
    var S = K.lastS; if (!S || !window.EZPdf) return;
    var all = K.sel === "all", d = pdfData(all ? S : S.filter(function (y) { return y.w.id === K.sel; }), all);
    var blob = EZPdf.buildGenMonthly(d).output("blob"), name = "Warehouse capacity " + (all ? "all" : d.period.split(" · ")[0]) + ".pdf";
    if (share) A.shareFile(blob, name, "Warehouse capacity"); else A.saveFile(blob, name);
  }
  function lockCard(w, o) {
    if (!o.lkG.length) return "";
    return bookCard([{ w: w, o: o }], false) + '<div class="cd-lah">🔒 LOCKED / BOOKED SHELVES</div><div class="lk-gl">' + o.lkG.map(function (g) {
      var cs = (g.codes || []).slice().sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); }), cb = cs.reduce(function (t, c) { return t + capC(w.id, c); }, 0);
      return '<button class="lk-g" data-cap="lkinfo" data-v="' + e(cs[0] || "") + '" data-w="' + e(w.id) + '"><span><b>' + e(g.custName || "Customer") + "</b><small>" + e(L8().reasonTxt(g)) + "</small><small class=\"lk-gc\">" +
        e(cs.slice(0, 6).join(" · ") + (cs.length > 6 ? " +" + (cs.length - 6) : "")) + '</small></span><span class="lk-gn"><b>' + cs.length + "</b> " + (cs.length === 1 ? "shelf" : "shelves") + "<small>" + f3(cb) + " CBM</small>" + (num(g.sqm) ? "<small class=\"sq\">" + f0(g.sqm) + " SQM</small>" : "") + "</span></button>";
    }).join("") + "</div>";
  }
  function lockBar(w) {
    if (!lkOn(w.id)) return "";
    var sel = Object.keys(K.lk.sel), cb = sel.reduce(function (t, c) { return t + capC(w.id, c); }, 0);
    return '<div class="lk-bar"><span><b>' + sel.length + "</b> selected" + (sel.length ? " · " + f3(cb) + " CBM" : " – tap shelves") + "</span>" +
      '<button class="btn small" data-cap="lkclr"' + (sel.length ? "" : " disabled") + ">Clear</button>" +
      '<button class="btn small" data-cap="lkcbm"' + (sel.length ? "" : " disabled") + ">📐 CBM</button>" +
      '<button class="btn small primary" data-cap="lkgo"' + (sel.length ? "" : " disabled") + ">🔒 Lock / book</button></div>";
  }
  function custCard(w, o) {
    var list = o.list, open = K.open[w.id] !== false;
    var c = '<div class="card stack"><button class="link" data-cap="tog" data-v="' + e(w.id) + '">' + (open ? "▾" : "▸") + " Customers here (" + list.length + ") · occupied " + f3(o.used) + " CBM</button>";
    if (open) {
      c += list.length ? '<div class="cap-list">' + list.map(function (r) {
        return (own() ? '<button class="cap-row" data-cap="cust" data-v="' + e(r.key) + '">' : '<div class="cap-row">') + '<span><b>' + e(r.name || "Customer") + "</b><small>" +
          (r.typed ? "Start " + f3(r.s.cbm) + " CBM on " + e(A.fmtDate(r.s.date)) + (r.addN ? " · " + r.addN + " added by date (+" + f3(r.addIn) + (r.addOut ? " −" + f3(r.addOut) : "") + ")" : "") + (r.inC || r.outC ? " · +" + f3(r.inC) + " IN · −" + f3(r.outC) + " OUT since" : " · no notes since") : "From the app's goods notes (no start CBM)") +
          "</small></span><span class=\"cap-n\"><b>" + f3(r.now) + "</b> CBM" + (r.sqm ? "<small>" + f0(r.sqm) + " SQM</small>" : "") + "</span>" + (own() ? "</button>" : "</div>");
      }).join("") + "</div>" : '<div class="sub">No customer goods here yet.</div>';
      if (own()) c += '<button class="btn small" data-cap="add" data-v="' + e(w.id) + '">+ Add customer start CBM</button>';
    }
    return c + "</div>";
  }

  function watch() {
    var uid = (A.st.user || {}).uid || "";
    if (K.uid !== uid) { if (K.unsub) K.unsub(); K.unsub = null; K.doc = null; K.stock = null; K.err = ""; K.uid = uid; }
    if (K.unsub) return;
    K.unsub = ref().onSnapshot(function (s) {
      K.doc = (s.exists && s.data()) || {}; K.err = ""; A.refresh();
    },
      function (x) { K.doc = {}; K.unsub = function () {}; K.err = x.code === "permission-denied" ? "The new Firebase rules are not published yet – publish the rules file, then reopen." : x.message; A.refresh(); });
  }
  // one tile, two tabs (8.9.115): Summary (main owner only) + Shelf codes (#/locs, warehouse people)
  function locsOk() { return !!(window.EZLocs && EZLocs.canSee && EZLocs.canSee()); }
  function tabs(on) {
    A = A || window.EZApp;
    var mine = own(), h = '<a class="link back-link" href="#/more">← More</a><div class="cap-top"><h1>📐 Warehouse capacity</h1></div><div class="cap-tabs">';
    if (mine || locsOk()) h += '<a class="cap-tab' + (on === "cap" ? " on" : "") + '" href="#/cap">📊 Summary <i>' + (mine ? "🔒 only you change it" : "👁 view only") + "</i></a>";
    if (locsOk() || mine) h += '<a class="cap-tab' + (on === "locs" ? " on" : "") + '" href="#/locs">📍 Shelf codes</a>';
    return h + "</div>";
  }
  window.EZCapTabs = tabs;
  // 8.9.135 business dashboard: free CBM per warehouse (null until the capacity doc and the stock are loaded)
  /** 8.9.183 warehouse dashboard: CBM held by all customers at the end of each date (start CBM, shipments typed by date, goods notes, moves) */
  function heldOn(dates) {
    var rows = compute(true);
    return dates.map(function (d) {
      var t = 0;
      Object.keys(rows).forEach(function (wh) { rows[wh].forEach(function (r) {
        var sd = r.typed ? r.s.date || "" : "";
        if (r.typed) { if (d < sd) return; t += num(r.s.cbm); (r.s.adds || []).forEach(function (x) { if ((x.date || "") <= d) t += num(x.cbm); }); }
        r.ev.forEach(function (v) { var y = v.date || ""; if (y <= d && (!r.typed || y > sd)) t += (v.type === "in" || v.type === "mvin" ? 1 : -1) * num(v.cbm); });
        if (!r.typed) (r.fix || []).forEach(function (x) { if (x.date <= d) t -= x.c; });
      }); });
      return Math.max(0, Math.round(t * 1000) / 1000);
    });
  }
  window.EZCap = { heldOn: function (d) { A = window.EZApp; return own() && K.doc && K.stock ? heldOn(d) : null; }, summary: function () {
    A = window.EZApp; if (!own()) return null; watch(); loadStock();
    if (!K.doc || !K.stock) return null;
    if (window.EZBill && EZBill.watch) { try { EZBill.watch(); } catch (x) {} if (EZBill.loaded && !EZBill.loaded()) return null; } // 8.9.147: price cards say how each customer is charged
    var rows = compute();
    var wCount = {}; Object.keys(rows).forEach(function (wh) { (rows[wh] || []).forEach(function (r) { if (r.now > 0.0005 || r.sqm > 0) wCount[r.cid] = (wCount[r.cid] || 0) + 1; }); });
    return whList().map(function (w) { var o = stats(w, rows); return { id: w.id, name: w.name, total: o.total, used: o.used, res: o.resC, un: o.unC, avail: o.avail, pct: o.pct, setup: !!o.setup,
      sqm: o.sqm, sqmUsed: o.usedS, sqmBk: o.lkSqm, cust: o.list.filter(function (r) { return r.now > 0.0005 || r.sqm > 0; }).length,
      custs: chargeList(w, o, wCount), shLocs: o.locs, shOcc: o.occL, shAv: o.avL, shLk: Object.keys(o.lks).filter(function (c) { var m = metaOf(w.id, c); return !(m && m.area); }).length }; }); // 8.9.141 SQM + customers; 8.9.147 how each customer is charged
  } };
  // 8.9.147 (owner: "some customers by SQM, some by shelves"): each customer's charge unit – the Billing check price card (sqm / shelf / CBM methods);
  // no price card: locked shelves with SQM = SQM, locked shelves = shelves, else CBM
  function chargeList(w, o, wCount) {
    var by = {}, B = window.EZBill;
    o.list.forEach(function (r) { if (r.now > 0.0005 || r.sqm > 0) by[r.cid] = { cid: r.cid, name: r.name || "Customer", cbm: Math.round(num(r.now) * 1000) / 1000, sqm: num(r.sqm) }; });
    var lk = {};
    o.lkG.forEach(function (g) {
      var c = g.cust || ""; if (!c) return;
      var x = lk[c] || (lk[c] = { n: 0, sqm: 0, name: g.custName || "" });
      x.n += (g.codes || []).length; x.sqm += num(g.sqm);
      if (!by[c]) by[c] = { cid: c, name: g.custName || "Customer", cbm: 0, sqm: 0 };
    });
    return Object.keys(by).map(function (c) {
      var r = by[c], l = lk[c], card = B && B.card ? B.card(c) : {}, m = card.method || "", q = num(card.qty), one = (wCount[c] || 1) <= 1;
      var held = shelvesOf(w.id, c);
      r.lkN = l ? l.n : 0; r.held = held;
      if (!r.sqm && l && l.sqm) r.sqm = l.sqm;
      r.shelves = r.lkN || held;
      if (card.byJob) m = "";
      if (m === "sqm") { r.unit = "sqm"; if (q > 0 && one) r.sqm = q; }
      else if (m === "shelf") { r.unit = "shelf"; if (q > 0 && one) r.shelves = q; }
      else if (m === "fix" || (B && card.byJob && B.units(c).length)) { // 8.9.183 containers / locations / fixed space
        var us = B.units(c), u0 = us[0] || { u: "cbm" };
        r.unit = u0.u === "loc" ? "shelf" : u0.u;
        if (one && u0.n) { if (r.unit === "sqm") r.sqm = u0.n; else if (r.unit === "shelf") r.shelves = u0.n; }
        r.cont = u0.t || "";
      }
      else if (m) r.unit = "cbm";
      else r.unit = (l && l.sqm) || r.sqm > 0 ? "sqm" : l && l.n ? "shelf" : "cbm";
      r.src = m ? "card" : l ? "lock" : "";
      return r;
    });
  }
  function view() {
    if (!can()) return '<a class="link back-link" href="#/more">← More</a><div class="card empty"><b>Only warehouse people and EZ Management can open this page</b></div>';
    watch();
    if (K.doc === null && !K.err) return '<a class="link back-link" href="#/more">← More</a><div class="card empty">Loading…</div>';
    loadStock(false);
    var whs = whList(), rows = compute(), sel = K.sel;
    if (sel !== "all" && !whs.some(function (w) { return w.id === sel; })) sel = K.sel = "all";
    var h = tabs("cap");
    if (K.err) h += '<div class="banner bad">' + e(K.err) + "</div>";
    if (!own()) h += '<div class="banner">👁 View only – only EZ Management changes the capacity, shelves and customer start CBM.</div>';
    if (!K.stock) h += '<div class="banner">Reading the goods notes…</div>';
    h += '<div class="cd-chips">' + [{ id: "all", name: "All warehouses" }].concat(whs).map(function (w) {
      return '<button class="cd-chip' + (w.id === sel ? " on" : "") + '" data-cap="sel" data-v="' + e(w.id) + '">' + (w.id === "all" ? "🏢 " : "🏭 ") + e(w.name) + "</button>";
    }).join("") + "</div>";
    var S = whs.map(function (w) { return { w: w, o: stats(w, rows) }; });
    K.lastS = S;
    var pdfB = (window.EZ3D ? EZ3D.button(sel) : "").replace(/^(.+)$/, '<div class="w3-opens">$1</div>') + '<div class="cap-pdf"><button class="btn small" data-cap="pdf">📄 PDF report</button><button class="btn small" data-cap="pdfs">↗ Share PDF</button></div>';
    if (sel !== "all") { var x = S.filter(function (y) { return y.w.id === sel; })[0]; return '<div class="' + (K.played ? "" : "cd-play") + '">' + h + pdfB + dash(x.w, x.o) + '<button class="btn block" data-cap="reload">↻ Recalculate now</button></div>'; }
    h += pdfB;
    var T = { c: 0, cu: 0, s: 0, su: 0 };
    S.forEach(function (y) { T.c += y.o.total; T.cu += y.o.used + y.o.unC; T.s += y.o.sqm; T.su += y.o.usedS; });
    h += '<div class="cd"><div class="cd-hero"><div class="cd-sweep"></div><div class="cd-ht"><div><h2>ALL WAREHOUSES</h2><small>CAPACITY & OCCUPANCY</small></div>' + RACK + ring(T.c > 0 ? T.cu / T.c * 100 : 0, "all:pct") + "</div></div>" +
      '<div class="cd-cbm">' + [["TOTAL CBM", T.c, "t", "tot"], ["AVAILABLE CBM", T.c - T.cu, "a", T.c - T.cu < 0 ? "neg" : "av"], ["OCCUPIED CBM", T.cu, "o", "oc"]].map(function (x, i) {
        return '<div class="cd-c ' + x[3] + '" style="--d:' + i * 80 + 'ms"><small>' + x[0] + "</small>" + cn("all:" + x[2], x[1], 3) + "</div>";
      }).join("") + "</div>" + (T.s ? '<div class="cd-sqm">Open area <b>' + f0(T.s - T.su) + "</b> SQM left of " + f0(T.s) + bar(T.su, T.s) + "</div>" : "") +
      '<div class="cd-whs">' + S.map(function (y, i) {
        var o = y.o;
        return '<button class="cd-wh" style="--d:' + (i * 90 + 200) + 'ms" data-cap="sel" data-v="' + e(y.w.id) + '">' + ring(o.pct, y.w.id + ":mini") + '<span><b>' + e(y.w.name) + "</b><small>" +
          (o.total > 0 ? f3(o.avail) + " CBM free of " + f3(o.total) : o.sqm ? f0(o.sqm - o.usedS) + " SQM free of " + f0(o.sqm) : "Not set up yet – tap") + "</small><small>" +
          (o.locs ? f0(o.locs) + " shelf locations · " + o.rate.toFixed(1) + "% occupied" : f3(o.used) + " CBM of goods") + "</small></span><i>›</i></button>";
      }).join("") + "</div></div>" + bookCard(S, true);
    return '<div class="' + (K.played ? "" : "cd-play") + '">' + h + '<button class="btn block" data-cap="reload">↻ Recalculate now</button></div>';
  }

  function save(fields) {
    fields.at = Date.now(); fields.by = (A.st.user || {}).name || "";
    return ref().set(fields, { merge: true });
  }

  function secRow(s) {
    s = s || {};
    return '<div class="cd-er" data-r="sec"><input data-f="name" placeholder="Section (GR)" value="' + e(s.name || "") + '"><input data-f="levels" placeholder="Levels (Level 1 only)" value="' + e(s.levels || "") + '">' +
      '<input data-f="locs" type="number" inputmode="numeric" min="0" placeholder="Locations" value="' + e(s.locs != null ? s.locs : "") + '"><input data-f="occ" type="number" inputmode="numeric" min="0" placeholder="Occupied (auto)" value="' + e(s.occ != null ? s.occ : "") + '">' +
      '<input data-f="un" type="number" inputmode="numeric" min="0" placeholder="Unavailable" value="' + e(s.un || "") + '"><input type="hidden" data-f="key" value="' + e(s.key || "") + '"><input type="hidden" data-f="cbm" value="' + e(s.cbm || "") + '"><button class="btn small" data-del>✕</button></div>';
  }
  function areaRow(a) {
    a = a || {};
    return '<div class="cd-er" data-r="area"><input data-f="code" placeholder="Code (SH-GR-MLB)" value="' + e(a.code || "") + '"><input data-f="type" placeholder="Type (Main Loading Area)" value="' + e(a.type || "") + '">' +
      '<input data-f="cap" type="number" inputmode="decimal" step="0.001" min="0" placeholder="Capacity CBM" value="' + e(a.cap != null ? a.cap : "") + '"><input data-f="alloc" type="number" inputmode="decimal" step="0.001" min="0" placeholder="Allocated (auto)" value="' + e(a.alloc === "" || a.alloc == null ? "" : a.alloc) + '">' +
      '<button class="btn small" data-del>✕</button></div>';
  }
  function whSheet(id) {
    var w = whList().filter(function (x) { return x.id === id; })[0] || { name: id }, cap = (D().wh || {})[id] || {};
    A.sheet('<h2 style="margin:0 0 8px">⚙ ' + e(w.name) + ' – dashboard set up</h2><div class="stack cd-edit">' +
      A.field("cap-sh", "Shelf CBM capacity", "number", cap.shelf != null ? cap.shelf : (cap.load == null && cap.cbm ? cap.cbm : ""), 'inputmode="decimal" step="0.000001" min="0"') +
      '<b>Sections</b><small class="sub">Section, levels, number of shelf locations, occupied (leave empty = counted from the goods notes\' location codes), unavailable.</small><div class="cd-er cd-eh"><span>Section</span><span>Levels</span><span>Locations</span><span>Occupied</span><span>Unavail.</span><span></span></div><div id="cd-secs">' +
      ((cap.secs || []).length ? cap.secs.map(secRow).join("") : secRow()) + '</div><button class="btn small" data-add="sec">+ Add section</button>' +
      '<b>Loading areas</b><small class="sub">Each loading area: code, type, capacity CBM and CBM allocated to customers (leave empty = counted from the goods on that code). Their total is the loading area CBM.</small><div class="cd-er cd-eh" data-h="area"><span>Code</span><span>Type</span><span>Capacity CBM</span><span>Allocated</span><span></span></div><div id="cd-areas">' +
      ((cap.areas || []).map(areaRow).join("")) + '</div><button class="btn small" data-add="area">+ Add loading area</button>' +
      A.field("cap-ld", "Loading area CBM (only when no loading areas are listed)", "number", cap.load != null && !(cap.areas || []).length ? cap.load : "", 'inputmode="decimal" step="0.001" min="0"') +
      A.field("cap-un", "Unavailable CBM", "number", cap.unC || "", 'inputmode="decimal" step="0.001" min="0"') +
      A.field("cap-s", "Total SQM (floor / yard area, optional)", "number", cap.sqm || "", 'inputmode="decimal" step="0.01" min="0"') +
      A.field("cap-nt", "Note", "text", cap.note || "", 'maxlength="300"') +
      '<div class="sub" id="cap-sum" style="font-size:13px"></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="cap-go">Save</button></div></div>');
    var root = document.querySelector(".cd-edit");
    function rowsOf(kind) {
      return Array.prototype.map.call(root.querySelectorAll('[data-r="' + kind + '"]'), function (r) {
        var o = {}; Array.prototype.forEach.call(r.querySelectorAll("[data-f]"), function (i) { o[i.getAttribute("data-f")] = i.value.trim(); }); return o;
      });
    }
    function collect() {
      var secs = rowsOf("sec").filter(function (s) { return s.name || num(s.locs); }).map(function (s) { var o = { name: s.name, levels: s.levels, locs: num(s.locs), un: num(s.un), occ: s.occ === "" ? "" : num(s.occ) }; if (s.key) { o.key = s.key; o.cbm = num(s.cbm); } return o; });
      var areas = rowsOf("area").filter(function (a) { return a.code || num(a.cap); }).map(function (a) { return { code: a.code.toUpperCase(), type: a.type, cap: num(a.cap), alloc: a.alloc === "" ? "" : num(a.alloc) }; });
      var sh = num(document.getElementById("f-cap-sh").value), ld = areas.length ? areas.reduce(function (t, a) { return t + a.cap; }, 0) : num(document.getElementById("f-cap-ld").value);
      return { shelf: sh, load: Math.round(ld * 1e6) / 1e6, cbm: Math.round((sh + ld) * 1e6) / 1e6, sqm: num(document.getElementById("f-cap-s").value), unC: num(document.getElementById("f-cap-un").value),
        note: document.getElementById("f-cap-nt").value.trim(), secs: secs, areas: areas };
    }
    function sum() {
      var c = collect();
      document.getElementById("cap-sum").innerHTML = "Shelves " + f3(c.shelf) + " + loading area " + f3(c.load) + " = <b>Total warehouse CBM " + f3(c.cbm) + "</b> · " + f0(c.secs.reduce(function (t, s) { return t + s.locs; }, 0)) + " shelf locations · " + c.areas.length + " loading areas";
    }
    root.addEventListener("input", sum);
    root.addEventListener("click", function (ev) {
      var t = ev.target;
      if (t.hasAttribute("data-del")) { t.parentNode.remove(); sum(); }
      else if (t.getAttribute("data-add") === "sec") { document.getElementById("cd-secs").insertAdjacentHTML("beforeend", secRow()); }
      else if (t.getAttribute("data-add") === "area") { document.getElementById("cd-areas").insertAdjacentHTML("beforeend", areaRow()); }
    });
    sum();
    document.getElementById("cap-go").onclick = function () {
      var o = { wh: {} }; o.wh[id] = collect();
      save(o).then(function () { var b = document.querySelector(".scrim [data-close]"); if (b) b.click(); A.toast("Saved"); })
        .catch(function (x) { A.toast(x.code === "permission-denied" ? "The new Firebase rules are not published yet" : x.message); });
    };
  }

  function countUp() {
    var els = document.querySelectorAll(".cd-num[data-k]");
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    Array.prototype.forEach.call(els, function (el) {
      var key = el.getAttribute("data-k"), to = Number(el.getAttribute("data-v")) || 0, dec = Number(el.getAttribute("data-dec")) || 0;
      var from = K.shown[key] != null ? K.shown[key] : 0;
      K.shown[key] = to;
      if (still || from === to) return;
      var fmt = dec === 3 ? f3 : dec === 1 ? function (v) { return (Math.round(v * 10) / 10).toFixed(1); } : f0, t0 = performance.now(), dur = 1100;
      (function step(t) {
        var p = Math.min(1, (t - t0) / dur), q = 1 - Math.pow(1 - p, 3);
        el.textContent = fmt(from + (to - from) * q);
        if (p < 1 && el.isConnected) requestAnimationFrame(step);
      })(t0);
    });
  }

  // 8.9.98 (owner: "customers bring goods many times – add CBM again, date wise"): extra shipments by date on a customer's start
  // 8.9.123 (owner: "OUT can make auto deduction from the daily OUT record, IN also like that"): the notes were already counted –
  // now they are shown in the same table, by date, marked "auto", and a hand-typed shipment that matches a note is flagged (counted twice)
  function autoRows(st, r) {
    var g = {}, sd = st.date || "";
    ((r && r.ev) || []).forEach(function (v) {
      if ((v.date || "") <= sd) return;
      var k = (v.id || "") + "|" + (v.adj ? "adj" : v.tr ? "mv" : v.type);
      if (!g[k]) g[k] = { date: v.date || "", no: v.no || "", kind: v.adj ? "adj" : v.tr ? "mv" : v.type, cbm: 0 };
      g[k].cbm += (v.type === "in" || v.type === "mvin") ? num(v.cbm) : -num(v.cbm);
    });
    return Object.keys(g).map(function (k) { return g[k]; }).filter(function (x) { return Math.abs(x.cbm) >= 0.0005; });
  }
  function addsBox(st, r) {
    var auto = autoRows(st, r);
    var list = (st.adds || []).map(function (x) {
      var dup = auto.filter(function (a) { return a.date === x.date && Math.abs(Math.abs(a.cbm) - Math.abs(num(x.cbm))) < 0.0015 && (a.cbm < 0) === (num(x.cbm) < 0); })[0];
      return { date: x.date || "", hand: x, cbm: num(x.cbm), dup: dup };
    }).concat(auto.map(function (a) { return { date: a.date, auto: a, cbm: a.cbm }; }))
      .sort(function (a, b) { return (a.date || "").localeCompare(b.date || "") || (a.auto ? 0 : 1) - (b.auto ? 0 : 1); });
    var tot = num(st.cbm), nDup = list.filter(function (x) { return x.dup; }).length;
    var LBL = { "in": "📥 Goods IN", out: "📤 Goods OUT", mv: "⇄ Moved", adj: "📋 Stock count" };
    function amt(c) { return '<td class="r ' + (c < 0 ? "neg" : "pos") + '">' + (c < 0 ? "−" + f3(-c) : "+" + f3(c)) + "</td>"; }
    return '<div class="cap-adds"><b>📦 Shipments since the start (by date)</b>' +
      '<p class="sub" style="margin:2px 0 6px;font-size:12px">🤖 Goods IN / OUT notes are added / taken off <b>automatically</b> – nothing to type for them.</p>' +
      (nDup ? '<div class="banner bad" style="margin:0 0 6px;font-size:12.5px">⚠ ' + nDup + ' typed shipment' + (nDup > 1 ? "s match" : " matches") + ' a goods note on the same date – it is counted twice. Remove the typed one (×).</div>' : "") +
      '<table class="cap-at"><tr><td>' + e(A.fmtDate(st.date)) + "</td><td>Start</td><td class=\"r\">" + f3(st.cbm) + "</td><td class=\"r\">" + f3(tot) + "</td><td></td></tr>" +
      list.map(function (x) {
        tot += x.cbm;
        if (x.auto) return "<tr><td>" + e(A.fmtDate(x.date)) + "</td><td>" + LBL[x.auto.kind] + " <small>🤖 auto" + (x.auto.no ? " · " + e(x.auto.no) : "") + "</small></td>" + amt(x.cbm) + '<td class="r">' + f3(tot) + "</td><td></td></tr>";
        var h = x.hand;
        return "<tr" + (x.dup ? ' style="background:rgba(220,38,38,.10)"' : "") + "><td>" + e(A.fmtDate(x.date)) + "</td><td>" + (x.cbm < 0 ? "− Taken out" : "＋ Brought in") + " <small>✍ typed" + (h.note ? " · " + e(h.note) : "") + "</small>" +
          (x.dup ? '<small style="color:#dc2626;font-weight:700">⚠ also on ' + e(x.dup.no || "a goods note") + " – counted twice</small>" : "") + "</td>" + amt(x.cbm) +
          '<td class="r">' + f3(tot) + '</td><td><button class="link" data-capx="' + e(h.id) + '" aria-label="Remove">×</button></td></tr>';
      }).join("") + '<tr><td></td><td><b>Now</b></td><td></td><td class="r"><b>' + f3(tot) + "</b></td><td></td></tr></table>" +
      '<details class="cap-addd"><summary>＋ Add a shipment that has NO goods note (rare)</summary>' +
      '<div class="cap-addf"><div class="chips"><button type="button" class="chip on" data-capk="in">＋ Brought in</button><button type="button" class="chip" data-capk="out">− Taken out</button></div>' +
      '<div class="grid2">' + A.field("cap-ad", "Date", "date", A.today(), "") + A.field("cap-ac", "CBM", "number", "", 'inputmode="decimal" step="0.001" min="0"') + "</div>" +
      A.field("cap-an", "Note (optional)", "text", "", 'placeholder="e.g. 2nd shipment, container no."') +
      '<button class="btn small primary" id="cap-addgo" type="button">＋ Add this shipment</button>' +
      '<p class="sub" style="margin:0;font-size:12px">Only for shipments NOT made as a Goods IN / OUT note in the app – a note is already counted by itself.</p></div></details></div>';
  }
  function wireAdds(st, cid, w, nm, done, fail) {
    if (!st) return;
    var key = cid + "|" + w, kind = "in";
    Array.prototype.forEach.call(document.querySelectorAll(".scrim [data-capk]"), function (b) {
      b.onclick = function () { kind = b.getAttribute("data-capk"); Array.prototype.forEach.call(document.querySelectorAll(".scrim [data-capk]"), function (x) { x.classList.toggle("on", x === b); }); };
    });
    function put(adds, msg) {
      var o = { start: {} }; o.start[key] = { adds: adds };
      return save(o).then(function () { A.toast(msg); var c = document.querySelector(".scrim [data-close]"); if (c) c.click(); setTimeout(function () { custSheet(key, w); }, 250); }).catch(fail);
    }
    var go = document.getElementById("cap-addgo");
    if (go) go.onclick = function () {
      var d = document.getElementById("f-cap-ad").value, c = num(document.getElementById("f-cap-ac").value), n = document.getElementById("f-cap-an").value.trim();
      if (!d) { A.toast("Please choose the date"); return; }
      if (d < (st.date || "")) { A.toast("The date must be on or after the start date (" + A.fmtDate(st.date) + ")"); return; }
      if (d > A.today()) { A.toast("The date can't be in the future"); return; }
      if (!(c > 0)) { A.toast("Please type the CBM"); return; }
      go.disabled = true;
      var adds = (st.adds || []).concat([{ id: "a" + Date.now().toString(36), date: d, cbm: kind === "out" ? -c : c, note: n, at: Date.now(), by: (A.st.user || {}).name || "" }]);
      put(adds, (kind === "out" ? "− " : "+ ") + f3(c) + " CBM saved for " + A.fmtDate(d));
    };
    Array.prototype.forEach.call(document.querySelectorAll(".scrim [data-capx]"), function (b) {
      b.onclick = function () {
        if (!confirm("Remove this shipment?")) return;
        var id = b.getAttribute("data-capx");
        put((st.adds || []).filter(function (x) { return x.id !== id; }), "Removed");
      };
    });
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
      (st ? "" : '<p class="sub" style="margin:0;font-size:12.5px">Goods IN / OUT notes dated after the start date are added / taken off automatically.</p>') +
      (st ? addsBox(st, ((compute()[w] || []).filter(function (x) { return x.key === key; })[0])) : "") +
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
    wireAdds(st, cid, w, nm, done, fail);
    var del = document.getElementById("cap-del");
    if (del) del.onclick = function () {
      ref().update(new firebase.firestore.FieldPath("start", key), firebase.firestore.FieldValue.delete()).then(done).catch(fail);
    };
  }

  // ------------------------------------------------------------------ 8.9.114 location Excel (owner: "read my Excel, add the shelves and volume by
  // yourself, replace the old set-up; when goods go in and out everything must follow by itself")
  /** reads the owner's location workbook: sheet with "Location Code" + CBM / sizes; loading area types from the summary sheet */
  function parseLocBook(book) {
    var norm = function (x) { return String(x || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); };
    var best = null;
    book.forEach(function (sh) {
      for (var i = 0; i < Math.min(sh.rows.length, 15); i++) {
        var hd = sh.rows[i].map(norm), ci = hd.findIndex(function (h) { return /^location( code)?$/.test(h) || h === "location code"; });
        if (ci < 0) continue;
        var col = function (re) { return hd.findIndex(function (h) { return re.test(h); }); };
        var c = { code: ci, sec: col(/^section/), lvl: col(/^level/), rack: col(/^rack/), shelf: col(/^shelf/), l: col(/^length/), w: col(/^width/), h: col(/^height/), cbm: col(/^cbm/), st: col(/^status/), rem: col(/^remark/) };
        if (c.cbm < 0 && (c.l < 0 || c.w < 0 || c.h < 0)) continue;
        var n = sh.rows.length - i - 1;
        if (!best || n > best.n) best = { sh: sh, at: i, c: c, n: n };
        break;
      }
    });
    if (!best) throw new Error("No sheet with a \"Location Code\" column and CBM (or length / width / height) was found.");
    var types = {};
    book.forEach(function (sh) { if (sh === best.sh) return; sh.rows.forEach(function (r) { var cd = String(r[0] || "").trim().toUpperCase(); if (/-(LA|MLB)\b/.test(cd) && r[1] && !/^\d/.test(r[1])) types[cd] = r[1]; }); });
    var c = best.c, out = [], seen = {}, dup = [], bad = [];
    best.sh.rows.slice(best.at + 1).forEach(function (r, i) {
      var code = String(r[c.code] || "").trim().toUpperCase().replace(/\s+/g, "");
      if (!code || /^total/i.test(code)) return;
      var g = function (k) { return c[k] >= 0 ? String(r[c[k]] || "").trim() : ""; };
      var L = num(g("l")), W = num(g("w")), H = num(g("h")), cbm = num(g("cbm"));
      if (!(cbm > 0) && L > 0 && W > 0 && H > 0) cbm = L * W * H / 1e6;
      if (!(cbm > 0)) { bad.push(code + " (row " + (best.at + i + 2) + ")"); return; }
      if (seen[code]) { dup.push(code); return; }
      seen[code] = 1;
      var sec = g("sec") || code.split("-")[1] || "", area = /loading/i.test(sec) || /-(LA|MLB)\b/.test(code);
      var shelf = g("shelf"); if (/^\d+$/.test(shelf) && shelf.length < 3) shelf = ("00" + shelf).slice(-3);
      out.push({ code: code, sec: area ? "Loading Area" : sec.toUpperCase(), lvl: area ? g("lvl") : g("lvl").replace(/^level\s*/i, ""), rack: g("rack"), shelf: shelf, area: area,
        size: L && W && H ? L + "×" + W + "×" + H : "", cbm: Math.round(cbm * 1e6) / 1e6, un: /unavail|blocked|damag/i.test(g("st")), rem: g("rem"),
        type: area ? (types[code] || (/MLB/.test(code) ? "Main Loading Area" : "Loading Area " + (shelf || ""))) : "" });
    });
    return { sheet: best.sh.name, list: out, dup: dup, bad: bad };
  }
  function xlPlan(wh, res, file) {
    var secs = {}, order = [], areas = [];
    res.list.forEach(function (x) {
      if (x.area) { areas.push({ code: x.code, type: x.type, cap: x.cbm, alloc: "" }); return; }
      var k = x.sec + "|" + x.lvl;
      if (!secs[k]) { secs[k] = { name: x.sec, levels: x.lvl ? "Level " + x.lvl : "", key: k, locs: 0, un: 0, occ: "", cbm: 0 }; order.push(k); }
      secs[k].locs++; secs[k].cbm += x.cbm; if (x.un) secs[k].un++;
    });
    var sl = order.map(function (k) { var o = secs[k]; o.cbm = Math.round(o.cbm * 1e6) / 1e6; return o; });
    var shelf = sl.reduce(function (t, x) { return t + x.cbm; }, 0), load = areas.reduce(function (t, a) { return t + a.cap; }, 0);
    var old = (D().wh || {})[wh] || {};
    return { secs: sl, areas: areas, shelf: Math.round(shelf * 1e6) / 1e6, load: Math.round(load * 1e6) / 1e6, cbm: Math.round((shelf + load) * 1e6) / 1e6,
      sqm: num(old.sqm), unC: 0, note: old.note || "", xl: { file: file, sheet: res.sheet, n: res.list.length, at: Date.now(), by: (A.st.user || {}).name || "" } };
  }
  function xlUpload(wh) {
    var w = whList().filter(function (x) { return x.id === wh; })[0] || { name: wh };
    var inp = document.createElement("input");
    inp.type = "file"; inp.accept = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    inp.onchange = function () {
      var f = inp.files && inp.files[0];
      if (!f) return;
      if (!window.EZSheet || !EZSheet.book) { A.toast("Excel reader not loaded – reopen the app"); return; }
      A.toast("Reading " + f.name + "…");
      f.arrayBuffer().then(EZSheet.book).then(function (book) {
        var res = parseLocBook(book);
        if (!res.list.length) throw new Error("No locations with a CBM were found in this file.");
        xlPreview(w, res, f.name);
      }).catch(function (x) { A.toast((x && x.message) || "Could not read this Excel file", 7000); });
    };
    inp.click();
  }
  function xlPreview(w, res, file) {
    var pl = xlPlan(w.id, res, file), have = window.EZLocs ? EZLocs.list(w.id) : [], inX = {};
    res.list.forEach(function (x) { inX[x.code] = 1; });
    var oldKept = have.filter(function (c) { return !inX[c]; }), stockOld = codesAt(w.id).filter(function (c) { return !inX[c]; });
    var oldCap = (D().wh || {})[w.id] || {};
    A.sheet('<h2 style="margin:0 0 4px">📥 ' + e(w.name) + ' – location Excel</h2><p class="sub" style="margin:0 0 10px">' + e(file) + " · sheet “" + e(res.sheet) + "”</p>" +
      '<div class="cd-xl"><table class="cd-t"><thead><tr><th>Section</th><th>Level</th><th>Locations</th><th>CBM</th></tr></thead><tbody>' +
      pl.secs.map(function (s) { return "<tr><td><b>" + e(s.name) + "</b></td><td>" + e(s.levels) + "</td><td>" + f0(s.locs) + (s.un ? " <small>(" + s.un + " unavailable)</small>" : "") + "</td><td>" + f3(s.cbm) + "</td></tr>"; }).join("") +
      '<tr class="cd-tot"><td colspan="2">SHELVES</td><td>' + f0(pl.secs.reduce(function (t, s) { return t + s.locs; }, 0)) + "</td><td>" + f3(pl.shelf) + "</td></tr>" +
      pl.areas.map(function (a) { return "<tr><td><b>" + e(a.code) + "</b></td><td>" + e(a.type) + "</td><td>1</td><td>" + f3(a.cap) + "</td></tr>"; }).join("") +
      (pl.areas.length ? '<tr class="cd-tot"><td colspan="2">LOADING AREAS</td><td>' + pl.areas.length + "</td><td>" + f3(pl.load) + "</td></tr>" : "") +
      '<tr class="cd-tot"><td colspan="2">TOTAL WAREHOUSE</td><td>' + f0(res.list.length) + "</td><td>" + f3(pl.cbm) + "</td></tr></tbody></table></div>" +
      (res.dup.length ? '<div class="banner warn">' + res.dup.length + " code(s) twice in the file – used once: " + e(res.dup.slice(0, 6).join(", ")) + "</div>" : "") +
      (res.bad.length ? '<div class="banner warn">' + res.bad.length + " row(s) without a CBM or size were left out: " + e(res.bad.slice(0, 6).join(", ")) + "</div>" : "") +
      '<ul class="cd-xlw">' +
      "<li>The old " + e(w.name) + " capacity set-up" + (oldCap.cbm ? " (" + f3(oldCap.cbm) + " CBM)" : "") + " is <b>replaced</b> by this file.</li>" +
      "<li>All " + f0(res.list.length) + " locations join the " + e(w.name) + " shelf list, each with its own CBM – a shelf warns when goods go over <b>its</b> CBM.</li>" +
      "<li>Occupied / available is counted <b>by itself</b> from Goods IN, Goods OUT and Move goods.</li>" +
      (oldKept.length ? "<li>" + oldKept.length + " old shelf codes stay on the list (nothing deleted)" + (stockOld.length ? " – <b>" + stockOld.length + " of them still hold goods</b>; move those goods to the new shelves with ⇄ Move goods" : "") + ".</li>" : "") +
      "<li>Goods notes, stock and customers are <b>not changed</b>.</li></ul>" +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="xl-go">✅ Save ' + f0(res.list.length) + " locations</button></div>", function (box, close) {
      box.querySelector("#xl-go").onclick = function () {
        var b = this; b.disabled = true; b.textContent = "Saving…";
        var u = A.st.user || {}, now = Date.now(), put = {};
        res.list.forEach(function (x) {
          put[x.code] = { at: now, src: "excel", x: EZLocs.enc(x) }; // one text field per code (Firestore index limit)
        });
        A.S.db().collection("whlocs").doc(w.id).set({ codes: put, at: now }, { merge: true }).then(function () {
          return ref().update(new firebase.firestore.FieldPath("wh", w.id), pl, "at", now, "by", u.name || "").catch(function (x) {
            if (x && x.code === "not-found") { var o = { wh: {} }; o.wh[w.id] = pl; return save(o); }
            throw x;
          });
        }).then(function () { close(); K.played = false; A.toast("✅ " + w.name + ": " + f0(res.list.length) + " locations · " + f3(pl.cbm) + " CBM saved", 6000); A.refresh(); })
          .catch(function (x) { b.disabled = false; b.textContent = "✅ Save"; A.toast(x && x.code === "permission-denied" ? "Not allowed – only EZ Management (or the new Firebase rules are not published)" : (x && x.message) || "Could not save", 7000); });
      };
    });
  }

  document.addEventListener("click", function (ev) {
    // 8.9.117: remember where the page was when a shelf is opened, so "← Back" comes back to the same place
    if (ev.target.closest && ev.target.closest('a[href^="#/scan/loc/"]') && /^#\/cap\b/.test(location.hash)) K.ret = { y: window.scrollY, h: location.hash };
    var el = ev.target.closest && ev.target.closest("[data-cap]");
    if (!el || !A || !can()) return;
    var a = el.getAttribute("data-cap"), v = el.getAttribute("data-v");
    if (!own() && ["wh", "xl", "add", "cust"].indexOf(a) >= 0) { A.toast("View only – only EZ Management changes this"); return; }
    if (a === "bkxls") { bkXls(); return; }
    if (a === "pdf" || a === "pdfs") { capPdf(a === "pdfs"); return; }
    if (/^lk/.test(a)) {
      var wv = el.getAttribute("data-w") || K.lk.wh, back = function () { K.lk.sel = {}; K.played = true; A.refresh(); };
      if (a === "lkinfo") { K.played = true; L8() && L8().lockInfo(wv, v, back); return; }
      if (!lockOk()) { A.toast("Only EZ Management locks shelves"); return; }
      K.played = true;
      if (a === "lkmode") { K.lk = K.lk.on && K.lk.wh === v ? { on: false, wh: "", sel: {} } : { on: true, wh: v, sel: {} }; A.refresh(); }
      else if (a === "lkcell") { if (K.lk.sel[v]) delete K.lk.sel[v]; else K.lk.sel[v] = 1; A.refresh(); }
      else if (a === "lkclr") { K.lk.sel = {}; A.refresh(); }
      else if (a === "lkgo") L8().lockSheet(K.lk.wh, Object.keys(K.lk.sel), "", back);
      else if (a === "lkcbm") L8().cbmSheet(K.lk.wh, Object.keys(K.lk.sel), back);
      return;
    }
    if (a === "sel") { K.lk = { on: false, wh: "", sel: {} }; K.sel = v; K.played = false; A.refresh(); window.scrollTo(0, 0); }
    else if (a === "wh") whSheet(v);
    else if (a === "xl") xlUpload(v);
    else if (a === "sec") { K.secOpen[v] = !K.secOpen[v]; K.played = true; A.refresh(); }
    else if (a === "add") custSheet("", v);
    else if (a === "cust") custSheet(v);
    else if (a === "tog") { K.open[v] = K.open[v] === false; A.refresh(); }
    else if (a === "reload") { K.stock = null; loadStock(true); A.refresh(); }
  });

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { cap: function () { A = window.EZApp; return view(); } },
    menu: function () {
      A = window.EZApp;
      if (own()) return [{ href: "#/cap", label: "Warehouse capacity", icon: A.ICON.box || A.ICON.list, note: "🔒 only you change it · shelf codes · total CBM, customers, space left" }];
      return locsOk() ? [{ href: "#/cap", label: "Warehouse capacity", icon: A.ICON.box || A.ICON.list, note: "👁 View only · sections, shelves, CBM, space left" }] : [];
    },
    afterRender: function () {
      if (!/^#\/cap\b/.test(location.hash)) { if (!K.ret) K.played = false; return; }
      countUp();
      if (K.ret && K.ret.h === location.hash) { var y = K.ret.y; K.ret = null; setTimeout(function () { window.scrollTo(0, y); }, 30); }
      if (!K.played && document.querySelector(".cd-play .cd")) setTimeout(function () { K.played = true; }, 0);
    },
    holdRefresh: function () { return false; }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
