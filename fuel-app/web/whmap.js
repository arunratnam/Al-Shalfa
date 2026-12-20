/* Live warehouse map (7.15): every warehouse drawn as racks from the location codes (A-01-02 = zone A, bay 01, level 02),
 * worked out live from the IN / OUT notes (EZInv.stockAt) – nothing new is stored.
 *  - Colour by customer, by age (slow-moving goods turn red) or by CBM; locations moved today glow.
 *  - Search a customer, item or location: matching racks light up, the rest fade; tap a rack = what is there (+ Goods OUT).
 *  - 📺 Big screen: full screen for the office TV, refreshes every minute and goes through the warehouses by itself.
 * Routes #/map, #/map/<warehouse>, #/map/<warehouse>/<location> (that location flashes). Access: warehouse people (hasWh()).
 */
(function () {
  "use strict";
  var A = null;
  var M = { wh: "", mode: "cust", q: "", cache: {}, loading: {}, flash: "", tv: false, tvTimer: null, tvTick: null, err: "" };
  var PAL = ["#e63946", "#2a9d8f", "#3a86ff", "#f4a261", "#8338ec", "#06a77d", "#ff006e", "#fb8500", "#219ebc", "#9c6644", "#6a994e", "#d62828", "#5e60ce", "#b5179e", "#118ab2", "#e9c46a"];
  var FRESH = 60000;

  function e(s) { return A.esc(s); }
  function n1(x) { return (Math.round((Number(x) || 0) * 10) / 10).toFixed(1); }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function whList() { return A.tcfg().warehouses || []; }
  function whOf(id) { return whList().filter(function (w) { return w.id === id; })[0] || null; }
  function fq(q, per) { return window.EZInv && EZInv.fq ? EZInv.fq(q, per) : String(q); }
  function pkgName(k) { return window.EZWh && EZWh.pkgName ? EZWh.pkgName(k) : k || ""; }
  function nat(a, b) { return String(a).localeCompare(String(b), undefined, { numeric: true }); }
  function days(ds) { return ds ? Math.max(0, Math.round((new Date(A.today() + "T12:00:00") - new Date(ds + "T12:00:00")) / 864e5)) : 0; }
  function canMap() { A = A || window.EZApp; return !!(A && A.st.user && A.hasWh()); }

  /** "A-01-02" → zone A, bay 01, level 02 ; "B03" → B, 03 ; "COLD-1" → COLD, 1 ; "FLOOR" → FLOOR */
  function parts(code) {
    // 8.9.114: a shelf from the owner's location Excel: zone = section + level, bay = rack, level = shelf
    var mt = window.EZLocs && EZLocs.meta ? EZLocs.meta("", code) : null;
    if (mt && mt.sec) return mt.area ? { zone: "LOADING", bay: String(code), level: "" } : { zone: mt.sec + (mt.lvl ? "-L" + mt.lvl : ""), bay: String(mt.rack || ""), level: String(mt.shelf || "") };
    var t = String(code).split(/[-\s_.\/]+/).filter(Boolean);
    if (t.length === 1) { var m = /^([A-Z]+)(\d+)$/i.exec(t[0]); if (m) t = [m[1], m[2]]; }
    return { zone: t[0] || code, bay: t[1] || "", level: t.slice(2).join("-") };
  }

  // ------------------------------------------------------------------ data

  function load(wh, force) {
    var c = M.cache[wh];
    if (M.loading[wh] || (!force && c && Date.now() - c.at < FRESH)) return;
    M.loading[wh] = true;
    EZInv.stockAt(wh).then(function (all) {
      M.loading[wh] = false; M.err = "";
      M.cache[wh] = { at: Date.now(), data: shape(all, wh) };
      draw();
    }, function (x) { M.loading[wh] = false; M.err = x.message; draw(); });
  }

  function shape(all, wh) {
    var locs = {}, noLoc = { n: 0, cbm: 0 }, custs = {}, td = A.today();
    // 8.9.16: every shelf on the warehouse's list shows, empty ones too
    if (window.EZLocs && wh) EZLocs.list(wh).forEach(function (c) { locs[c] = { code: c, items: [], cbm: 0, custs: {}, oldest: "", today: false }; });
    all.forEach(function (b) {
      var live = b.qty > 1e-9;
      if (!b.loc) { if (live) { noLoc.n++; noLoc.cbm += Math.max(b.cbm, 0); } return; }
      var L = locs[b.loc] || (locs[b.loc] = { code: b.loc, items: [], cbm: 0, custs: {}, oldest: "", today: false });
      if (b.last === td) L.today = true;
      if (!live) return;
      L.items.push(b);
      L.cbm += Math.max(b.cbm, 0);
      L.custs[b.cust] = b.custName || b.cust;
      if (!L.oldest || (b.first && b.first < L.oldest)) L.oldest = b.first;
      var C = custs[b.cust] || (custs[b.cust] = { id: b.cust, name: b.custName || b.cust, cbm: 0, locs: {} });
      C.cbm += Math.max(b.cbm, 0); C.locs[b.loc] = 1;
      if (b.custName) C.name = b.custName;
    });
    // colours: the biggest customers get the clearest colours, the same customer always the same colour
    var clist = Object.keys(custs).map(function (k) { return custs[k]; }).sort(function (a, b) { return b.cbm - a.cbm || nat(a.name, b.name); });
    clist.forEach(function (c, i) {
      var h = 0; for (var j = 0; j < c.id.length; j++) h = (h * 31 + c.id.charCodeAt(j)) >>> 0;
      c.color = i < PAL.length ? PAL[i] : "hsl(" + (h % 360) + " 60% 48%)";
      c.nLocs = Object.keys(c.locs).length;
    });
    var zones = {}, maxC = 0;
    Object.keys(locs).forEach(function (code) {
      var L = locs[code], p = parts(code);
      L.zone = p.zone; L.bay = p.bay; L.level = p.level;
      maxC = Math.max(maxC, L.cbm);
      var Z = zones[p.zone] || (zones[p.zone] = { name: p.zone, bays: {}, n: 0, used: 0, cbm: 0 });
      (Z.bays[p.bay] = Z.bays[p.bay] || []).push(L);
      Z.n++; if (L.items.length) Z.used++; Z.cbm += L.cbm;
    });
    var zl = Object.keys(zones).sort(nat).map(function (k) {
      var Z = zones[k];
      Z.list = Object.keys(Z.bays).sort(nat).map(function (b) { return { bay: b, levels: Z.bays[b].sort(function (x, y) { return nat(y.level, x.level); }) }; });
      return Z;
    });
    var used = Object.keys(locs).filter(function (k) { return locs[k].items.length; });
    return { locs: locs, zones: zl, custs: custs, clist: clist, maxC: maxC, noLoc: noLoc,
      nLocs: Object.keys(locs).length, nUsed: used.length,
      cbm: used.reduce(function (a, k) { return a + locs[k].cbm; }, 0),
      slow: used.filter(function (k) { return days(locs[k].oldest) >= 90; }).length,
      moved: Object.keys(locs).filter(function (k) { return locs[k].today; }).length };
  }

  // ------------------------------------------------------------------ colours

  function ageCol(d) { return d < 30 ? "#2a9d8f" : d < 90 ? "#e9c46a" : d < 180 ? "#f4a261" : "#e63946"; }
  function tileStyle(L, D) {
    if (!L.items.length) return "";
    if (M.mode === "age") return "--c:" + ageCol(days(L.oldest));
    if (M.mode === "fill") { var f = D.maxC > 0 ? L.cbm / D.maxC : 0; return "--c:hsl(" + Math.round(200 - 200 * f) + " 75% " + Math.round(55 - 12 * f) + "%)"; }
    var ids = Object.keys(L.custs);
    var c1 = (D.custs[ids[0]] || {}).color || "#888";
    if (ids.length < 2) return "--c:" + c1;
    var c2 = (D.custs[ids[1]] || {}).color || c1;
    return "--c:" + c1 + ";background:linear-gradient(135deg," + c1 + " 0 50%," + c2 + " 50% 100%)";
  }

  // ------------------------------------------------------------------ page

  function view(p) {
    if (!canMap()) return '<div class="card empty"><b>Warehouse map</b>Only warehouse staff can see the map.</div>';
    var whs = whList();
    if (p[1] && whOf(decodeURIComponent(p[1]))) M.wh = decodeURIComponent(p[1]);
    if (!M.wh || !whOf(M.wh)) M.wh = (whs[0] || {}).id || "";
    if (p[2]) M.flash = decodeURIComponent(p[2]).toUpperCase();
    var tabs = whs.map(function (w) { return '<button class="chip' + (w.id === M.wh ? " on" : "") + '" data-map="wh" data-v="' + e(w.id) + '">' + e(w.name) + "</button>"; }).join("");
    var modes = [["cust", "🎨 Customers"], ["age", "⏳ Age"], ["fill", "📦 CBM"]].map(function (m) {
      return '<button class="map-seg' + (M.mode === m[0] ? " on" : "") + '" data-map="mode" data-v="' + m[0] + '">' + m[1] + "</button>";
    }).join("");
    return '<div class="map-hero"><div class="map-hero-t"><div><small><span class="live-dot"></span>LIVE · from the IN / OUT notes</small><h1>🗺️ Warehouse map</h1></div>' +
      '<div class="map-clock" data-notr></div><button class="btn small map-tvbtn" data-map="tv">📺 Big screen</button></div>' +
      '<div class="chips map-whs">' + tabs + "</div></div>" +
      '<div class="map-tools"><div class="map-search"><input id="map-q" type="search" placeholder="Find a customer, item or location…" value="' + e(M.q) + '" autocomplete="off"></div>' +
      '<div class="map-segs">' + modes + "</div></div>" +
      '<div id="map-host">' + body() + "</div>";
  }

  function body() {
    var c = M.cache[M.wh];
    if (!c) return M.err ? '<div class="card empty"><b>Couldn\'t read the stock</b>' + e(M.err) + "</div>" :
      '<div class="map-skel">' + new Array(24).join('<i></i>') + "</div>";
    var D = c.data, w = whOf(M.wh) || {};
    var kp = '<div class="kpis map-kpis">' + A.kpi("Locations used", D.nUsed, "/ " + D.nLocs) + A.kpi("Empty now", D.nLocs - D.nUsed, "") +
      A.kpi("Customers", D.clist.length, "") + A.kpi("CBM stored", n1(D.cbm), "") +
      A.kpi("Sitting 90+ days", D.slow, D.slow ? "racks" : "", "", D.slow > 0) + A.kpi("Moved today", D.moved, "") + "</div>";
    if (!D.nLocs) return kp + '<div class="card empty"><b>No locations at ' + e(w.name || "") + ' yet</b>Type a Location on the Goods IN lines (for example <b>A-01-02</b> = row A, bay 01, level 02) or print location codes on EZ Scan – the map draws itself from them.</div>';
    var legend = "";
    if (M.mode === "cust") legend = D.clist.map(function (c) {
      return '<button class="map-leg" data-map="cust" data-v="' + e(c.name) + '"><i style="background:' + c.color + '"></i>' + e(c.name) + "<small>" + n1(c.cbm) + " CBM · " + c.nLocs + "</small></button>";
    }).join("");
    else if (M.mode === "age") legend = [["#2a9d8f", "Under 30 days"], ["#e9c46a", "30–90 days"], ["#f4a261", "90–180 days"], ["#e63946", "180+ days · slow"]].map(function (x) { return '<span class="map-leg"><i style="background:' + x[0] + '"></i>' + x[1] + "</span>"; }).join("");
    else legend = '<span class="map-leg"><i class="map-grad"></i>Little CBM → a lot</span>';
    legend += '<span class="map-leg"><i class="map-empty-i"></i>Empty</span><span class="map-leg"><i class="map-today-i"></i>Moved today</span>';
    var zones = D.zones.map(function (Z) {
      var multi = Z.list.some(function (b) { return b.levels.length > 1 || b.levels[0].level; });
      // every level used anywhere in this row: a bay without it gets an empty space, so the racks line up
      var lv = {}; Z.list.forEach(function (b) { b.levels.forEach(function (L) { if (L.level) lv[L.level] = 1; }); });
      var allLv = Object.keys(lv).sort(function (x, y) { return nat(y, x); });
      return '<div class="mz"><div class="mz-h"><b>' + e(Z.name) + "</b><span>" + Z.used + " / " + Z.n + " used · " + n1(Z.cbm) + ' CBM</span><i class="mz-bar"><u style="width:' + Math.round(Z.n ? Z.used / Z.n * 100 : 0) + '%"></u></i></div>' +
        '<div class="mz-row' + (multi ? " racks" : "") + '">' + Z.list.map(function (B) {
          var have = {}; B.levels.forEach(function (L) { have[L.level] = L; });
          var col = multi && allLv.length ? allLv.map(function (l) { return have[l] || { ghost: l }; }).concat(B.levels.filter(function (L) { return !L.level; })) : B.levels;
          return '<div class="mb">' + col.map(function (L) {
            if (L.ghost) return '<i class="mt ghost" aria-hidden="true"><b>' + e(L.ghost) + "</b></i>";
            var label = L.level || L.bay || L.code, s = [L.code];
            L.items.forEach(function (b) { s.push(b.custName, b.desc); });
            return '<button class="mt' + (L.items.length ? "" : " empty") + (L.today ? " today" : "") + '" data-loc="' + e(L.code) + '" data-s="' + e(s.join(" ").toLowerCase()) + '" style="' + tileStyle(L, D) + '" title="' + e(L.code) + '">' +
              "<b>" + e(label) + "</b>" + (L.items.length ? "<small>" + n1(L.cbm) + "</small>" : "") + "</button>";
          }).join("") + (multi && B.bay ? "<em>" + e(B.bay) + "</em>" : "") + "</div>";
        }).join("") + "</div></div>";
    }).join("");
    return kp + '<p class="map-found" id="map-found"></p><div class="map-legend">' + legend + "</div>" +
      '<div class="map-floor">' + zones + "</div>" +
      (D.noLoc.n ? '<div class="banner warn" style="margin-top:12px">' + D.noLoc.n + " item" + (D.noLoc.n === 1 ? " has" : "s have") + " no location yet (" + n1(D.noLoc.cbm) + " CBM). Add a Location on the Goods IN lines to put them on the map.</div>" : "") +
      '<p class="sub map-upd">Updated ' + new Date(c.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + ' · <button class="link" data-map="reload">Refresh</button></p>';
  }

  /** search: light up the matching racks, fade the rest (no redraw, so typing stays smooth) */
  function applySearch() {
    var host = document.getElementById("map-host"), out = document.getElementById("map-found");
    if (!host) return;
    var q = M.q.trim().toLowerCase(), hits = [];
    host.querySelectorAll(".mt[data-s]").forEach(function (t) {
      var on = !!q && t.getAttribute("data-s").indexOf(q) >= 0;
      t.classList.toggle("hit", on); t.classList.toggle("dim", !!q && !on);
      if (on) hits.push(t.getAttribute("data-loc"));
    });
    host.classList.toggle("searching", !!q);
    if (out) out.innerHTML = !q ? "" : hits.length ? "🔎 <b>" + e(M.q) + "</b> is at " + hits.length + " location" + (hits.length === 1 ? "" : "s") + ": " +
      hits.slice(0, 30).map(function (h) { return '<button class="map-hitchip" data-map="go" data-v="' + e(h) + '">' + e(h) + "</button>"; }).join(" ") + (hits.length > 30 ? " …" : "") :
      "Nothing found for <b>" + e(M.q) + "</b> at this warehouse.";
  }

  function draw() {
    var host = document.getElementById("map-host");
    if (!host) return;
    host.innerHTML = body();
    applySearch();
    if (M.flash) { var f = M.flash; M.flash = ""; setTimeout(function () { flashLoc(f); }, 120); }
  }

  function flashLoc(code) {
    var t = document.querySelector('.mt[data-loc="' + (window.CSS && CSS.escape ? CSS.escape(code) : code) + '"]');
    if (!t) return;
    t.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
    t.classList.remove("flash"); void t.offsetWidth; t.classList.add("flash");
  }

  /** tap a rack: what is stored there */
  function openLoc(code) {
    var c = M.cache[M.wh]; if (!c) return;
    var L = c.data.locs[code]; if (!L) return;
    var D = c.data, w = whOf(M.wh) || {};
    var list = L.items.slice().sort(function (a, b) { return nat(a.custName, b.custName) || nat(a.desc, b.desc); });
    A.sheet('<div class="map-sheet-h"><small>📍 ' + e(w.name || "") + "</small><b>" + e(code) + "</b><span>" + (list.length ? n3(L.cbm) + " CBM · " + list.length + " item" + (list.length === 1 ? "" : "s") : "Empty now") + "</span></div>" +
      (list.length ? list.map(function (b) {
        var d = days(b.first), cc = (D.custs[b.cust] || {}).color || "#888";
        return '<div class="map-it" style="--c:' + cc + '"><div class="spread"><b>' + e(b.custName || "") + '</b><span class="status good">' + e(fq(b.qty, b.per)) + " " + e(pkgName(b.pkg)) + "</span></div>" +
          "<div>" + e(b.desc || "") + '</div><div class="sub" style="margin:0;font-size:12.5px">' + n3(Math.max(b.cbm, 0)) + " CBM · in since " + e(A.fmtDate(b.first)) +
          ' · <span style="color:' + ageCol(d) + ';font-weight:700">' + d + " day" + (d === 1 ? "" : "s") + "</span></div></div>";
      }).join("") : '<p class="sub">Nothing is stored at ' + e(code) + " now – free for new goods.</p>") +
      '<div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Close</button>' +
      '<a class="btn primary" data-close href="#/scan/loc/' + encodeURIComponent(M.wh) + "/" + encodeURIComponent(code) + '">' + (list.length ? "📤 Goods OUT / details" : "Open location") + "</a></div>");
  }

  // ------------------------------------------------------------------ big screen (office TV)

  function tv(on) {
    M.tv = on;
    document.body.classList.toggle("map-tv", on);
    clearInterval(M.tvTimer); clearInterval(M.tvTick);
    if (on) {
      var el = document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().catch(function () {});
      var n = 0;
      M.tvTick = setInterval(tick, 1000); tick();
      M.tvTimer = setInterval(function () {
        if (!document.body.classList.contains("map-tv") || !document.getElementById("map-host")) { tv(false); return; }
        n++;
        var whs = whList();
        if (whs.length > 1 && n % 2 === 0 && !M.q) { // a new warehouse every 40 s
          var i = whs.map(function (w) { return w.id; }).indexOf(M.wh);
          M.wh = whs[(i + 1) % whs.length].id; A.route();
        }
        load(M.wh, true);
      }, 20000);
    } else if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {});
    var b = document.querySelector('[data-map="tv"]'); if (b) b.textContent = on ? "✕ Exit big screen" : "📺 Big screen";
  }
  function tick() {
    var c = document.querySelector(".map-clock");
    if (c) c.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }
  document.addEventListener("fullscreenchange", function () { if (!document.fullscreenElement && M.tv) tv(false); });

  // ------------------------------------------------------------------ events

  document.addEventListener("click", function (ev) {
    if (!A) return;
    var t = ev.target.closest("[data-map], .mt[data-loc]");
    if (!t) return;
    if (t.classList.contains("mt")) { openLoc(t.getAttribute("data-loc")); return; }
    var k = t.getAttribute("data-map"), v = t.getAttribute("data-v");
    if (k === "wh") { M.wh = v; if (location.hash !== "#/map") location.hash = "#/map"; else A.route(); }
    else if (k === "mode") { M.mode = v; A.route(); }
    else if (k === "cust") { M.q = M.q === v ? "" : v; var i = document.getElementById("map-q"); if (i) i.value = M.q; applySearch(); }
    else if (k === "go") flashLoc(v);
    else if (k === "reload") load(M.wh, true);
    else if (k === "tv") tv(!M.tv);
  });
  document.addEventListener("input", function (ev) {
    if (ev.target.id !== "map-q") return;
    M.q = ev.target.value; applySearch();
  });
  document.addEventListener("visibilitychange", function () { if (!document.hidden && document.getElementById("map-host")) load(M.wh); });

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { map: function (p) { A = window.EZApp; return view(p); } },
    menu: function () {
      A = window.EZApp;
      return canMap() ? [{ href: "#/map", label: "Warehouse map", icon: A.ICON.pin, note: "Live: who is stored where · find any customer's goods" }] : [];
    },
    // keep the page still while someone is typing in the search box
    holdRefresh: function (hash) { var a = document.activeElement; return /^#\/map/.test(hash) && !!a && a.id === "map-q"; },
    afterRender: function (page) {
      A = window.EZApp;
      if (page !== "map") { if (M.tv) tv(false); return; }
      if (!canMap()) return;
      if (M.tv) { document.body.classList.add("map-tv"); var b = document.querySelector('[data-map="tv"]'); if (b) b.textContent = "✕ Exit big screen"; tick(); }
      applySearch();
      if (M.cache[M.wh] && M.flash) { var f = M.flash; M.flash = ""; setTimeout(function () { flashLoc(f); }, 150); }
      load(M.wh);
    }
  });
  window.EZMap = { parts: parts, shape: shape };
})();

/* 8.9.111: full refresh of the app files on every phone */
