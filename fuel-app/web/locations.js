/* EZ-STORAGES – Shelf locations per warehouse (8.9.16, owner: "every scanned location added to the warehouse by itself, no need to add again;
   we already stuck printed location labels in every warehouse, so also add locations by scanning – both options").
   whlocs/{warehouseId} {codes: {CODE: {at, by, byUid, src: "auto" | "scan" | "typed" | "stock"}}, at}
   – read by every active person; warehouse people add codes; only admins / owners remove one (rules).
   Added by itself: Goods IN shelves, put on shelves, Move goods to a shelf, opening a scanned location, and every location that has stock
   (when this page opens). Added by hand: scan the printed labels one after another, or type codes / ranges (A-01-01..A-01-12). */
(function () {
  "use strict";
  var A;
  var L = { docs: {}, loaded: false, err: "", wh: "", q: "", stock: {}, stockAt: {}, synced: {} };
  function e(s) { return A.esc(s); }
  function whList() { return A.tcfg().warehouses || []; }
  function whName(id) { var w = whList().filter(function (x) { return x.id === id; })[0]; return w ? w.name : id; }
  function norm(c) { return window.EZInv && EZInv.locOf ? EZInv.locOf(c) : String(c || "").trim().toUpperCase(); }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function can() { return !!(A && A.hasWh && A.hasWh()) || !!(A && A.canMove && A.canMove()); }
  // 8.9.127 (owner): only the main EZ Management account adds (scan / type) or removes shelf codes by hand; everyone else views.
  // Codes still join the list by themselves from Goods IN, put on shelves, Move goods and the stock.
  function own() { return !!(A && A.isMainOwner && A.isMainOwner()); }
  function canDel() { return own(); }
  function max() { return window.EZInv && EZInv.shelfMax ? EZInv.shelfMax() : 8; }
  function sortC(a, b) { return a.localeCompare(b, undefined, { numeric: true }); }
  function codesOf(wh) { return Object.keys(((L.docs[wh] || {}).codes) || {}).sort(sortC); }
  function allCodes() { var o = {}; Object.keys(L.docs).forEach(function (w) { codesOf(w).forEach(function (c) { o[c] = 1; }); }); return Object.keys(o).sort(sortC); }

  /** register codes at a warehouse (only the new ones are written). Resolves the number added. */
  function add(wh, codes, src) {
    A = A || window.EZApp;
    if (!wh || !A || !A.S || !A.S.db) return Promise.resolve(0);
    var have = ((L.docs[wh] || {}).codes) || {}, u = A.st.user || {}, now = Date.now(), put = {}, n = 0;
    (codes || []).forEach(function (c) {
      c = norm(c);
      if (!c || have[c] || put[c] || c.length > 40 || /[|]/.test(c)) return;
      put[c] = { at: now, by: u.name || u.email || "", byUid: u.uid || "", src: src || "auto" }; n++;
    });
    if (!n) return Promise.resolve(0);
    // shown at once, saved in the background
    L.docs[wh] = L.docs[wh] || { codes: {} };
    L.docs[wh].codes = Object.assign({}, L.docs[wh].codes || {}, put);
    return A.S.db().collection("whlocs").doc(wh).set({ codes: put, at: now }, { merge: true }).then(function () { return n; }, function () { return 0; });
  }
  function remove(wh, code) {
    return A.S.db().collection("whlocs").doc(wh).update(new firebase.firestore.FieldPath("codes", code), firebase.firestore.FieldValue.delete(), "at", Date.now());
  }

  // ------------------------------------------------------------------ page

  function loadStock(wh, force) {
    if (!wh || (!force && L.stockAt[wh] && Date.now() - L.stockAt[wh] < 60000) || L.stock[wh] === "loading") return;
    L.stock[wh] = L.stock[wh] && L.stock[wh] !== "loading" ? L.stock[wh] : "loading";
    EZInv.stockAt(wh).then(function (all) {
      var m = {};
      all.forEach(function (b) {
        if (!b.loc) return;
        var x = m[b.loc] || (m[b.loc] = { cbm: 0, custs: {}, items: 0 });
        if (b.qty > 1e-9) { x.cbm += Math.max(b.cbm, 0); x.custs[b.cust] = b.custName || b.cust; x.items++; }
      });
      L.stock[wh] = m; L.stockAt[wh] = Date.now();
      // every location the stock already uses joins the list by itself
      if (!L.synced[wh] && L.loaded) { L.synced[wh] = 1; add(wh, Object.keys(m), "stock").then(function (n) { if (n) A.refresh(); }); }
      A.refresh();
    }, function () { L.stock[wh] = {}; A.refresh(); });
  }
  function view(parts) {
    if (!can() && !(A.isMainOwner && A.isMainOwner())) return (window.EZCapTabs ? EZCapTabs("locs") : "") + '<div class="card empty"><b>Shelf codes</b>Only warehouse people see the shelf list.</div>';
    var whs = whList();
    if (parts[1]) L.wh = decodeURIComponent(parts[1]);
    if (!L.wh || !whs.some(function (w) { return w.id === L.wh; })) L.wh = (whs[0] || {}).id || "";
    var wh = L.wh;
    loadStock(wh);
    var st = L.stock[wh], ready = st && st !== "loading", codes = codesOf(wh), mx = max();
    var q = L.q.trim().toUpperCase(), shown = codes.filter(function (c) { return !q || c.indexOf(q) >= 0 || (ready && st[c] && Object.keys(st[c].custs).map(function (k) { return st[c].custs[k]; }).join(" ").toUpperCase().indexOf(q) >= 0); });
    var used = ready ? codes.filter(function (c) { return st[c] && st[c].items; }).length : 0, over = ready ? codes.filter(function (c) { return st[c] && st[c].cbm > capOf(wh, c) + 1e-6; }).length : 0;
    var h = (window.EZCapTabs ? EZCapTabs("locs") : "") + '<div class="lc-hero"><div><small>📍 Shelf codes</small><b>' + e(whName(wh)) + "</b><span>Every scanned shelf joins this list by itself." + (own() ? " Add more by scanning the printed labels." : "") + "</span></div>" +
      '<div class="lc-big"><b>' + codes.length + "</b><small>locations</small></div></div>";
    h += '<div class="lc-chips">' + whs.map(function (w) { return '<a class="lc-chip' + (w.id === wh ? " on" : "") + '" href="#/locs/' + encodeURIComponent(w.id) + '">' + e(w.name) + " <i>" + codesOf(w.id).length + "</i></a>"; }).join("") + "</div>";
    if (!own()) h += '<div class="banner">👁 View only – only EZ Management adds or removes shelf codes. New shelves join the list by themselves when goods are put on them.</div>';
    h += '<div class="lc-acts">' + (own() ? '<button class="btn primary" data-lc="scan"><i class="qi">' + A.ICON.qr + '</i> Scan labels to add</button><button class="btn" data-lc="type">⌨️ Type codes / range</button>' : "") +
      (codes.length && window.EZScan && EZScan.locLabels ? '<button class="btn" data-lc="print">🏷️ Print codes</button>' : "") + "</div>";
    if (!L.loaded) return h + '<div class="card empty"><b>Loading…</b></div>';
    if (L.err) h += '<div class="banner warn">' + e(L.err) + "</div>";
    h += '<div class="kpis" style="margin:12px 0">' + A.kpi("Locations", codes.length) + A.kpi("In use", ready ? used : "…") + A.kpi("Empty", ready ? codes.length - used : "…") + A.kpi("Over the limit", ready ? over : "…", "", over ? "Needs a move" : "", !!over) + "</div>";
    if (!codes.length) return h + '<div class="card empty"><b>No locations yet at ' + e(whName(wh)) + "</b>Scan the printed location labels one after another, or type them. Shelves used on Goods IN or Move goods are added by themselves.</div>";
    if (codes.length > 8) h += '<input class="lc-q" id="lc-q" placeholder="🔍 Search location or customer…" value="' + e(L.q) + '">';
    var zones = {};
    shown.forEach(function (c) { var z = zoneOf(wh, c); (zones[z] = zones[z] || []).push(c); });
    h += Object.keys(zones).sort(sortC).map(function (z) {
      return '<div class="card lc-zone"><div class="lc-zh"><b>' + (/·|Loading/.test(z) ? "" : "Zone ") + e(z) + "</b><small>" + zones[z].length + (zones[z].length === 1 ? " location" : " locations") + "</small></div><div class=\"lc-grid\">" + zones[z].map(function (c) {
        var mx = capOf(wh, c), x = ready ? st[c] : null, cb = x ? x.cbm : 0, pct = Math.min(100, cb / mx * 100), cls = !x || !x.items ? "free" : cb > mx + 1e-6 ? "over" : pct >= 80 ? "warn" : "ok";
        var who = x ? Object.keys(x.custs).map(function (k) { return x.custs[k]; }) : [];
        return '<a class="lc-cell ' + cls + '" href="#/scan/loc/' + encodeURIComponent(wh) + "/" + encodeURIComponent(c) + '"><b>' + e(c) + "</b>" +
          '<span class="lc-bar"><i style="width:' + (ready ? pct.toFixed(0) : 0) + '%"></i></span><small>' + (!ready ? "…" : x && x.items ? n3(cb) + " / " + n3(mx) + " CBM" : (EZLocs.meta(wh, c) && EZLocs.meta(wh, c).cbm ? "Empty · " + n3(mx) + " CBM" : "Empty")) + "</small>" +
          (who.length ? '<em>' + e(who.slice(0, 2).join(", ") + (who.length > 2 ? " +" + (who.length - 2) : "")) + "</em>" : "") +
          (canDel() && !(x && x.items) ? '<button class="lc-x" data-lc="del" data-v="' + e(c) + '" aria-label="Remove ' + e(c) + '">×</button>' : "") + "</a>";
      }).join("") + "</div></div>";
    }).join("");
    return h;
  }
  function addSheet() {
    var wh = L.wh;
    A.sheet('<h2 style="margin:0 0 4px">⌨️ Add locations · ' + e(whName(wh)) + '</h2><p class="sub" style="margin:0 0 10px">One code per line, or a range like <b>A-01-01..A-01-12</b>.</p>' +
      '<div class="field"><label for="lc-codes">Location codes</label><textarea id="lc-codes" rows="5" placeholder="A-01-01..A-01-12&#10;B-02-01&#10;COLD-1"></textarea></div><p class="sub lc-sum" style="font-size:12.5px"></p>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="lc-save">Add</button></div>', function (box, close) {
      var ta = box.querySelector("#lc-codes"), list = function () { return window.EZScan && EZScan.expand ? EZScan.expand(ta.value) : ta.value.split(/[\n,;]+/).map(norm).filter(Boolean); };
      ta.addEventListener("input", function () { var l = list(), have = codesOf(wh), nw = l.filter(function (c) { return have.indexOf(norm(c)) < 0; }).length; box.querySelector(".lc-sum").textContent = l.length + " codes · " + nw + " new"; });
      box.querySelector("#lc-save").onclick = function () {
        var l = list();
        if (!l.length) { A.toast("Type at least one code"); return; }
        add(wh, l, "typed").then(function (n) { close(); A.toast("📍 " + n + " added to " + whName(wh) + (l.length > n ? " · " + (l.length - n) + " were already there" : "")); A.refresh(); });
      };
    });
  }
  function scanAdd() {
    var wh = L.wh, n = 0;
    EZScan.open({ title: "Scan the location labels · " + whName(wh), multi: true, raw: true, onCode: function (c) {
      var code = c.code || EZScan.parse(c.text);
      if (!code || code.kind !== "loc" || !code.loc) throw new Error("Not a location label");
      var w = code.wh || wh, cd = norm(code.loc);
      if (codesOf(w).indexOf(cd) >= 0) return "Already in the list: " + cd + (w !== wh ? " (" + whName(w) + ")" : "");
      return add(w, [cd], "scan").then(function (k) { n += k; A.refresh(); return "✓ Added " + cd + (w !== wh ? " to " + whName(w) : "") + " · " + n + " this time"; });
    } });
  }

  document.addEventListener("click", function (ev) {
    if (ev.target.closest && ev.target.closest('a[href^="#/scan/loc/"]') && /^#\/locs\b/.test(location.hash)) L.ret = { y: window.scrollY, h: location.hash };
    var t = ev.target.closest && ev.target.closest("[data-lc]");
    if (!t || !A || !/^#\/locs\b/.test(location.hash)) return;
    ev.preventDefault(); ev.stopPropagation();
    var a = t.getAttribute("data-lc");
    if (!own() && (a === "scan" || a === "type" || a === "del")) { A.toast("View only – only EZ Management adds or removes shelf codes"); return; }
    if (a === "scan") scanAdd();
    else if (a === "type") addSheet();
    else if (a === "print") EZScan.locLabels(L.wh, codesOf(L.wh).join("\n"));
    else if (a === "del") {
      var c = t.getAttribute("data-v");
      if (!confirm("Remove " + c + " from the " + whName(L.wh) + " list? (It comes back by itself if goods are put there.)")) return;
      remove(L.wh, c).then(function () { delete L.docs[L.wh].codes[c]; A.toast("Removed " + c); A.refresh(); }, function (x) { A.toast(/permission/i.test(x.message) ? "Only EZ Management removes locations (or the new Firebase rules are not published yet)" : x.message, 6000); });
    }
  });
  document.addEventListener("input", function (ev) {
    if (ev.target.id !== "lc-q") return;
    L.q = ev.target.value;
    var q = L.q.trim().toUpperCase();
    document.querySelectorAll(".lc-cell").forEach(function (x) { x.hidden = !!q && x.textContent.toUpperCase().indexOf(q) < 0; });
  });

  /** 8.9.114: details of a registered code ({cbm, sec, lvl, rack, shelf, size, area} when it came from the owner's location Excel) */
  // 8.9.116: Excel details are kept in ONE text field "x" per code (cbm|sec|lvl|rack|shelf|size|area|type|un|rem) –
  // Firestore allows only 40,000 index entries per document, and 1,534 codes × 14 separate fields went over it
  function dec(x) {
    if (!x || typeof x.x !== "string") return x || null;
    if (x.__d) return x.__d;
    var p = x.x.split("|");
    var d = { at: x.at, src: x.src, cbm: Number(p[0]) || 0, sec: p[1] || "", lvl: p[2] || "", rack: p[3] || "", shelf: p[4] || "", size: p[5] || "", area: p[6] === "1", type: p[7] || "", un: p[8] === "1", rem: p.slice(9).join("|") };
    try { Object.defineProperty(x, "__d", { value: d }); } catch (er) {}
    return d;
  }
  function enc(o) {
    var c = function (v) { return String(v == null ? "" : v).replace(/\|/g, "/"); };
    return [o.cbm || 0, c(o.sec), c(o.lvl), c(o.rack), c(o.shelf), c(o.size), o.area ? "1" : "", c(o.type), o.un ? "1" : "", c(o.rem)].join("|");
  }
  function meta(wh, code) {
    code = norm(code);
    if (wh) return dec((((L.docs[wh] || {}).codes) || {})[code]);
    for (var w in L.docs) { var x = ((L.docs[w] || {}).codes || {})[code]; if (x) return dec(x); }
    return null;
  }
  function codesDec(wh) { var src = ((L.docs[wh] || {}).codes) || {}, o = {}; Object.keys(src).forEach(function (k) { o[k] = dec(src[k]); }); return o; }
  /** the most CBM this shelf may hold: its own CBM from the location Excel, else the App settings limit (8) */
  function capOf(wh, code) { var x = meta(wh, code); return x && Number(x.cbm) > 0 ? Number(x.cbm) : max(); }
  function zoneOf(wh, c) {
    var x = meta(wh, c);
    if (x && x.sec) return x.area ? "Loading areas" : x.sec + (x.lvl ? " · Level " + x.lvl : "");
    return window.EZMap && EZMap.parts ? EZMap.parts(c).zone : c.split("-")[0];
  }
  /**
   * 8.9.128 (owner: "after Goods IN, besides scanning, let them choose a free shelf from the warehouse capacity view – open the
   * warehouse, see all its shelves, tap one and put the goods there"). Sheet with every shelf of the warehouse grouped like the
   * capacity page (section · level → rack → shelf; loading areas), coloured free / used / over / unavailable with the CBM free,
   * suggested free shelves that fit the goods, search. opts {need (CBM), title, sub, onPick(code)}.
   */
  function pick(wh, opts) {
    A = A || window.EZApp; opts = opts || {};
    var need = Number(opts.need) || 0, P = { q: "", free: false };
    var grid = function () {
      var st = L.stock[wh], ready = st && st !== "loading", all = codesDec(wh), list = codesOf(wh);
      if (ready) Object.keys(st).forEach(function (c) { if (list.indexOf(c) < 0) list.push(c); });
      list.sort(sortC);
      if (!list.length) return '<div class="card empty">No shelves on the ' + e(whName(wh)) + " list yet. Scan the shelf label instead.</div>";
      if (!ready) return '<div class="sub">Reading what is on each shelf…</div>';
      var info = function (c) {
        var m = all[c] || null, cap = capOf(wh, c), used = st[c] ? st[c].cbm : 0, free = cap - used;
        return { c: c, m: m, cap: cap, used: used, free: free, cls: m && m.un ? "un" : used > cap + 1e-6 ? "ov" : used > 1e-6 ? "us" : "fr", who: st[c] ? Object.keys(st[c].custs).map(function (k) { return st[c].custs[k]; }).join(", ") : "" };
      };
      var q = P.q.trim().toUpperCase(), rows = list.map(info).filter(function (x) {
        if (P.free && (x.cls === "un" || x.cls === "ov" || x.free < Math.max(need, 0.001))) return false;
        return !q || x.c.indexOf(q) >= 0 || x.who.toUpperCase().indexOf(q) >= 0;
      });
      var cell = function (x) {
        var fit = need > 0 && x.cls !== "un" && x.free + 1e-6 >= need;
        return '<button type="button" class="cd-cs ' + x.cls + (fit ? " fit" : "") + '" data-pk="' + e(x.c) + '" title="' + e(x.c + (x.who ? " · " + x.who : "")) + '"><b>' + e((x.m && x.m.shelf) || x.c.split("-").pop()) + "</b>" +
          "<small" + (x.used > 0 ? ' class="u"' : "") + ">" + (x.cls === "un" ? "closed" : (x.free > 0 ? n3(x.free).replace(/0+$/, "").replace(/\.$/, "") : "0") + " free") + "</small></button>";
      };
      var best = need > 0 && !q ? rows.filter(function (x) { return x.cls === "fr" && !(x.m && x.m.area) && x.free + 1e-6 >= need; }).sort(function (a, b) { return a.cap - b.cap || sortC(a.c, b.c); }).slice(0, 6) : [];
      var h = best.length ? '<div class="pk-best"><div class="eyebrow">⭐ Empty shelves that fit ' + n3(need) + ' CBM</div><div class="pk-bl">' + best.map(function (x) {
        return '<button type="button" class="pk-b" data-pk="' + e(x.c) + '"><b>' + e(x.c) + "</b><small>" + n3(x.cap) + " CBM free</small></button>";
      }).join("") + "</div></div>" : "";
      var zones = {}, zo = [];
      rows.forEach(function (x) { var z = zoneOf(wh, x.c); if (!zones[z]) { zones[z] = []; zo.push(z); } zones[z].push(x); });
      zo.sort(function (a, b) { return (a === "Loading areas") - (b === "Loading areas") || sortC(a, b); });
      if (!zo.length) return h + '<div class="sub">No shelf matches.</div>';
      h += zo.map(function (z, i) {
        var xs = zones[z], fr = xs.filter(function (x) { return x.cls === "fr"; }).length, freeC = xs.reduce(function (t, x) { return t + (x.cls === "un" ? 0 : Math.max(x.free, 0)); }, 0);
        var racks = {}, ro = [];
        xs.forEach(function (x) { var r = (x.m && x.m.rack) || (window.EZMap && EZMap.parts ? EZMap.parts(x.c).bay : "") || "–"; if (!racks[r]) { racks[r] = []; ro.push(r); } racks[r].push(x); });
        return '<details class="pk-z"' + (q || P.free || zo.length === 1 || (P.open && P.open[z]) ? " open" : "") + ' data-pz="' + e(z) + '"><summary><b>' + e(z) + "</b><small>" + xs.length + " shelves · " + fr + " empty · " + n3(freeC) + " CBM free</small></summary>" +
          '<div class="cd-rt">' + ro.map(function (r) { return '<div class="cd-rr"><b class="cd-rl">' + e(r) + '</b><div class="cd-rs">' + racks[r].map(cell).join("") + "</div></div>"; }).join("") + "</div></details>";
      }).join("");
      return h + '<div class="cd-leg"><span class="fr">Empty</span><span class="us">Has goods</span><span class="ov">Over its CBM</span><span class="un">Closed</span></div>';
    };
    A.sheet('<div class="eyebrow">🗺️ Choose a shelf</div><h2 style="margin:0 0 4px">' + e(opts.title || whName(wh)) + "</h2>" +
      (opts.sub ? '<p class="sub" style="margin:0 0 6px">' + e(opts.sub) + "</p>" : "") +
      (need > 0 ? '<div class="pk-need">These goods: <b>' + n3(need) + " CBM</b> · green outline = it fits</div>" : "") +
      '<div class="pk-bar"><input type="search" id="pk-q" placeholder="Search shelf or customer" autocomplete="off"><label class="pk-f"><input type="checkbox" id="pk-free"> Free only</label></div>' +
      '<div id="pk-grid" class="pk-grid">' + grid() + "</div>", function (box, close) {
      var draw = function () { box.querySelector("#pk-grid").innerHTML = grid(); };
      P.open = {};
      box.querySelector("#pk-q").addEventListener("input", function () { P.q = this.value; draw(); });
      box.querySelector("#pk-free").addEventListener("change", function () { P.free = this.checked; draw(); });
      box.addEventListener("toggle", function (ev) { var d = ev.target; if (d && d.getAttribute && d.getAttribute("data-pz")) P.open[d.getAttribute("data-pz")] = d.open; }, true);
      box.addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-pk]"); if (!b) return;
        var c = b.getAttribute("data-pk"), m = meta(wh, c), st = L.stock[wh] || {}, used = st[c] ? st[c].cbm : 0, cap = capOf(wh, c), free = cap - used;
        if (m && m.un) { A.toast(c + " is closed (unavailable) – choose another shelf"); return; }
        if (need > 0 && free + 1e-6 < need && !confirm(c + " has only " + n3(Math.max(free, 0)) + " CBM free and these goods are " + n3(need) + " CBM. Put them there anyway? (Over its CBM needs a manager's emergency approval.)")) return;
        close(); if (opts.onPick) opts.onPick(c);
      });
      if (!L.stock[wh] || L.stock[wh] === "loading" || Date.now() - (L.stockAt[wh] || 0) > 60000) {
        L.stock[wh] = undefined; L.stockAt[wh] = 0;
        var t = setInterval(function () { if (!document.body.contains(box)) { clearInterval(t); return; } if (L.stock[wh] && L.stock[wh] !== "loading") { clearInterval(t); draw(); } }, 400);
        loadStock(wh, true);
      }
    });
  }
  window.EZLocs = { pick: pick, canSee: function () { A = A || window.EZApp; return can() || !!(A.isMainOwner && A.isMainOwner()); }, add: add, list: codesOf, all: allCodes, meta: meta, capOf: capOf, codes: codesDec, enc: enc, loaded: function () { return L.loaded; } };

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { locs: function (parts) { A = window.EZApp; return view(parts); } },
    afterRender: function () {
      if (L.ret && L.ret.h === location.hash) { var y = L.ret.y; L.ret = null; setTimeout(function () { window.scrollTo(0, y); }, 30); }
    },
    menu: function () {
      A = window.EZApp;
      return []; // 8.9.115: inside the "Warehouse capacity" tile (capacity.js), tab "📍 Shelf codes"
    },
    subscribe: function (st, add2) {
      A = window.EZApp;
      L.docs = {}; L.loaded = false; L.err = ""; L.synced = {};
      if (!(st.user && st.user.active !== false)) return;
      add2(A.S.db().collection("whlocs").onSnapshot(function (s) {
        L.docs = {}; s.docs.forEach(function (d) { L.docs[d.id] = d.data(); });
        L.loaded = true; L.err = ""; A.refresh();
      }, function (x) { L.loaded = true; L.err = /permission/i.test(x && x.message || "") ? "The new Firebase rules are not published yet – EZ Management must publish them to keep the shelf list." : x.message; A.refresh(); }));
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
