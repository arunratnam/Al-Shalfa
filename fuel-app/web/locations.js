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
      if (!c || have[c] || put[c] || c.length > 40 || /[|]/.test(c) || (src !== "typed" && src !== "label" && isBar(c)) || (src === "scan" && check(wh, c)) || (window.EZWh && EZWh.looksPid(c))) return; // a pallet number is never a shelf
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
        var mx = capOf(wh, c), x = ready ? st[c] : null, cb = x ? x.cbm : 0, pct = Math.min(100, cb / mx * 100), cls = !x || !x.items ? "free" : cb > mx + 1e-6 ? "over" : pct >= 80 ? "warn" : "ok", lk = lockOf(wh, c);
        if (lk) cls += " lk";
        var who = x ? Object.keys(x.custs).map(function (k) { return x.custs[k]; }) : [];
        return '<a class="lc-cell ' + cls + '" href="#/scan/loc/' + encodeURIComponent(wh) + "/" + encodeURIComponent(c) + '"><b>' + e(c) + "</b>" +
          '<span class="lc-bar"><i style="width:' + (ready ? pct.toFixed(0) : 0) + '%"></i></span><small>' + (!ready ? "…" : x && x.items ? n3(cb) + " / " + n3(mx) + " CBM" : (EZLocs.meta(wh, c) && EZLocs.meta(wh, c).cbm ? "Empty · " + n3(mx) + " CBM" : "Empty")) + "</small>" +
          (who.length ? '<em>' + e(who.slice(0, 2).join(", ") + (who.length > 2 ? " +" + (who.length - 2) : "")) + "</em>" : "") +
          (lk ? '<em class="lc-lk">🔒 ' + e(lk.custName || "Locked") + (Number(lk.sqm) > 0 ? " · " + e(String(lk.sqm)) + " SQM" : "") + "</em>" : "") +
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
      if (EZWh.looksPid(code.loc)) throw new Error(code.loc + " is a Pallet ID, not a shelf");
      var w = code.wh || wh, cd = norm(code.loc);
      if (codesOf(w).indexOf(cd) >= 0) return "Already in the list: " + cd + (w !== wh ? " (" + whName(w) + ")" : "");
      return add(w, [cd], "label").then(function (k) { n += k; A.refresh(); return "✓ Added " + cd + (w !== wh ? " to " + whName(w) : "") + " · " + n + " this time"; });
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
  function capOf(wh, code) {
    var ov = (lkDoc(wh).caps || {})[norm(code)];
    if (Number(ov) > 0) return Number(ov); // 8.9.129: CBM changed by EZ Management
    var x = meta(wh, code); return x && Number(x.cbm) > 0 ? Number(x.cbm) : max();
  }
  /** the Excel / list CBM of a shelf without EZ Management's change */
  function baseCap(wh, code) { var x = meta(wh, code); return x && Number(x.cbm) > 0 ? Number(x.cbm) : max(); }

  // ------------------------------------------------------------------ 8.9.129 locked / booked shelves
  // owner: "tap and lock shelves – given to a 2PL service or booked for a customer; adjust the CBM; select several shelves and hold them as SQM".
  // whlocks/{warehouseId} {groups: {gid: {cust, custName, reason "2pl" | "booked" | "other", note, sqm, codes: [CODE], at, by, byUid}}, caps: {CODE: cbm}, at}
  // read by every active person, written by EZ Management (main + second owners). A locked shelf takes only its customer's goods and counts as used.
  var LK = { docs: {}, loaded: false, maps: {} };
  var REASONS = { "2pl": "🤝 2PL service", booked: "📌 Booked by the customer", other: "✏️ Other" };
  function lkDoc(wh) { return LK.docs[wh] || {}; }
  function lockOk() { A = A || window.EZApp; return !!(A && A.canPeople && A.canPeople()); }
  function lkMap(wh) {
    var d = lkDoc(wh);
    if (LK.maps[wh] && LK.maps[wh].d === d) return LK.maps[wh].m;
    var m = {}, g = d.groups || {};
    Object.keys(g).forEach(function (id) { (g[id].codes || []).forEach(function (c) { m[c] = Object.assign({ id: id }, g[id]); }); });
    LK.maps[wh] = { d: d, m: m };
    return m;
  }
  function lockOf(wh, code) { return lkMap(wh)[norm(code)] || null; }
  function groupsOf(wh) {
    var g = lkDoc(wh).groups || {};
    return Object.keys(g).map(function (id) { return Object.assign({ id: id }, g[id]); }).sort(function (a, b) { return (a.custName || "").localeCompare(b.custName || "") || (b.at || 0) - (a.at || 0); });
  }
  function lkRef(wh) { return A.S.db().collection("whlocks").doc(wh); }
  function reasonTxt(g) { return (REASONS[g.reason] || REASONS.other) + (g.note ? " · " + g.note : ""); }
  function custs() { return ((window.EZWh && EZWh.customers && EZWh.customers()) || []).filter(function (c) { return c.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); }); }
  function shortName(n) { n = String(n || ""); return n.length > 9 ? n.slice(0, 8) + "…" : n; }
  /** save a booking: the shelves leave any other booking of the warehouse (one shelf = one booking) */
  function saveGroup(wh, gid, data) {
    var u = A.st.user || {}, put = {}, del = firebase.firestore.FieldValue.delete();
    data = Object.assign({}, data, { at: Date.now(), by: u.name || u.email || "", byUid: u.uid || "" });
    put[gid] = data;
    groupsOf(wh).forEach(function (g) {
      if (g.id === gid) return;
      var left = (g.codes || []).filter(function (c) { return data.codes.indexOf(c) < 0; });
      if (left.length === (g.codes || []).length) return;
      if (!left.length) put[g.id] = del; else put[g.id] = { codes: left };
    });
    return lkRef(wh).set({ groups: put, at: Date.now() }, { merge: true });
  }
  function dropGroup(wh, gid) { var put = {}; put[gid] = firebase.firestore.FieldValue.delete(); return lkRef(wh).set({ groups: put, at: Date.now() }, { merge: true }); }
  function setCaps(wh, codes, cbm) {
    var put = {}; codes.forEach(function (c) { put[c] = cbm > 0 ? cbm : firebase.firestore.FieldValue.delete(); });
    return lkRef(wh).set({ caps: put, at: Date.now() }, { merge: true });
  }
  function fail(x) { A.toast(/permission/i.test(x && x.message || "") ? "Not allowed – only EZ Management locks shelves (or the new Firebase rules are not published yet)" : (x && x.message) || "Not saved", 7000); }
  /** lock / book sheet for new shelves (codes) or an existing booking (gid) */
  function lockSheet(wh, codes, gid, done) {
    A = A || window.EZApp;
    var g = gid ? (lkDoc(wh).groups || {})[gid] || {} : {}, cs = custs(), reason = g.reason || "booked";
    codes = (codes || g.codes || []).slice().sort(sortC);
    var tot = codes.reduce(function (t, c) { return t + capOf(wh, c); }, 0), st = L.stock[wh] && L.stock[wh] !== "loading" ? L.stock[wh] : {};
    var others = codes.filter(function (c) { return st[c] && st[c].items; }).map(function (c) { return c + " (" + Object.keys(st[c].custs).map(function (k) { return st[c].custs[k]; }).join(", ") + ")"; });
    A.sheet('<div class="eyebrow">🔒 ' + (gid ? "Booking" : "Lock / book shelves") + " · " + e(whName(wh)) + "</div><h2 style=\"margin:0 0 4px\">" + codes.length + (codes.length === 1 ? " shelf" : " shelves") + " · " + n3(tot) + " CBM</h2>" +
      '<div class="lk-codes">' + codes.map(function (c) { return "<span>" + e(c) + "</span>"; }).join("") + "</div>" +
      (others.length ? '<div class="banner warn" style="margin:8px 0">Goods are on: ' + e(others.slice(0, 6).join(" · ")) + (others.length > 6 ? " +" + (others.length - 6) : "") + "</div>" : "") +
      '<label class="field"><span>For which customer?</span><select id="lk-cust"><option value="">Choose…</option>' + cs.map(function (c) { return '<option value="' + e(c.id) + '"' + (c.id === g.cust ? " selected" : "") + ">" + e(c.name) + "</option>"; }).join("") + "</select></label>" +
      '<div class="field"><span>Why locked?</span><div class="lk-rs">' + Object.keys(REASONS).map(function (k) { return '<button type="button" class="chip' + (k === reason ? " on" : "") + '" data-lr="' + k + '">' + REASONS[k] + "</button>"; }).join("") + "</div></div>" +
      '<label class="lk-sq"><input type="checkbox" id="lk-sqon"' + (Number(g.sqm) > 0 ? " checked" : "") + "> Customer holds these shelves as SQM</label>" +
      '<label class="field" id="lk-sqf"' + (Number(g.sqm) > 0 ? "" : " hidden") + '><span>SQM booked</span><input id="lk-sqm" type="number" inputmode="decimal" min="0" step="0.01" value="' + (Number(g.sqm) > 0 ? Number(g.sqm) : "") + '" placeholder="e.g. 40"></label>' +
      '<label class="field"><span>Note (optional – required for Other)</span><input id="lk-note" value="' + e(g.note || "") + '" placeholder="e.g. 2PL contract until March"></label>' +
      '<p class="sub" style="margin:4px 0 8px">Only this customer\'s goods can go on these shelves. They count as used in Warehouse capacity.</p>' +
      '<div class="btn-row">' + (gid ? '<button class="btn danger" id="lk-un">🔓 Unlock all</button>' : '<button class="btn" data-close>Cancel</button>') + '<button class="btn primary" id="lk-go">🔒 ' + (gid ? "Save" : "Lock") + "</button></div>", function (box, close) {
      box.addEventListener("click", function (ev) { var b = ev.target.closest("[data-lr]"); if (!b) return; reason = b.getAttribute("data-lr"); box.querySelectorAll("[data-lr]").forEach(function (x) { x.classList.toggle("on", x === b); }); });
      box.querySelector("#lk-sqon").onchange = function () { box.querySelector("#lk-sqf").hidden = !this.checked; if (this.checked) box.querySelector("#lk-sqm").focus(); };
      box.querySelector("#lk-go").onclick = function () {
        var cid = box.querySelector("#lk-cust").value, c = cs.filter(function (x) { return x.id === cid; })[0], sqOn = box.querySelector("#lk-sqon").checked, sqm = Number(box.querySelector("#lk-sqm").value) || 0, note = box.querySelector("#lk-note").value.trim();
        if (!c) { A.toast("Choose the customer"); return; }
        if (sqOn && !(sqm > 0)) { A.toast("Type the SQM"); box.querySelector("#lk-sqm").focus(); return; }
        if (reason === "other" && !note) { A.toast("Type a note for Other"); box.querySelector("#lk-note").focus(); return; }
        var id = gid || ("g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
        this.disabled = true;
        saveGroup(wh, id, { cust: c.id, custName: c.name || "", reason: reason, note: note, sqm: sqOn ? sqm : 0, codes: codes }).then(function () {
          close(); A.toast("🔒 " + codes.length + (codes.length === 1 ? " shelf" : " shelves") + " locked for " + c.name + (sqOn ? " · " + sqm + " SQM" : ""), 5000); if (done) done(); A.refresh();
        }, function (x) { fail(x); box.querySelector("#lk-go").disabled = false; });
      };
      var un = box.querySelector("#lk-un");
      if (un) un.onclick = function () {
        if (!confirm("Unlock all " + codes.length + " shelves of " + (g.custName || "this customer") + "?")) return;
        dropGroup(wh, gid).then(function () { close(); A.toast("🔓 Unlocked"); if (done) done(); A.refresh(); }, fail);
      };
    });
  }
  /** what a locked shelf is for (everyone); EZ Management may edit, unlock, take one shelf out, change its CBM */
  function lockInfo(wh, code, done) {
    A = A || window.EZApp;
    var g = lockOf(wh, code); if (!g) return;
    var tot = (g.codes || []).reduce(function (t, c) { return t + capOf(wh, c); }, 0), ok = lockOk();
    A.sheet('<div class="eyebrow">🔒 Locked shelf · ' + e(whName(wh)) + '</div><h2 style="margin:0 0 4px">' + e(code) + "</h2>" +
      '<div class="lk-card"><b>' + e(g.custName || "Customer") + "</b><small>" + e(reasonTxt(g)) + "</small><small>" + (g.codes || []).length + " shelves · " + n3(tot) + " CBM" + (Number(g.sqm) > 0 ? " · <b>" + e(String(g.sqm)) + " SQM</b>" : "") + "</small><small>By " + e(g.by || "") + " · " + e(A.fmtDate(A.dateOf ? A.dateOf(g.at) : "")) + "</small></div>" +
      '<div class="lk-codes">' + (g.codes || []).map(function (c) { return "<span" + (c === code ? ' class="on"' : "") + ">" + e(c) + "</span>"; }).join("") + "</div>" +
      '<p class="sub">This shelf takes only ' + e(g.custName || "this customer") + "'s goods. CBM " + n3(capOf(wh, code)) + ".</p>" +
      (ok ? '<div class="stack"><button class="btn" id="lk-ed">✏️ Change the booking</button><button class="btn" id="lk-cb">📐 Change CBM of ' + e(code) + "</button>" +
        ((g.codes || []).length > 1 ? '<button class="btn" id="lk-one">🔓 Unlock only ' + e(code) + "</button>" : "") +
        '<button class="btn danger" id="lk-all">🔓 Unlock ' + ((g.codes || []).length > 1 ? "all " + g.codes.length + " shelves" : "it") + "</button></div>" : '<div class="btn-row"><button class="btn" data-close>Close</button></div>') +
      '<a class="link" href="#/scan/loc/' + encodeURIComponent(wh) + "/" + encodeURIComponent(code) + '">📦 See what is on ' + e(code) + " →</a>", function (box, close) {
      if (!ok) return;
      var later = function (f) { close(); setTimeout(f, 200); };
      box.querySelector("#lk-ed").onclick = function () { later(function () { lockSheet(wh, null, g.id, done); }); };
      box.querySelector("#lk-cb").onclick = function () { later(function () { cbmSheet(wh, [code], done); }); };
      var one = box.querySelector("#lk-one");
      if (one) one.onclick = function () { saveGroup(wh, g.id, { cust: g.cust || "", custName: g.custName || "", reason: g.reason || "booked", note: g.note || "", sqm: Number(g.sqm) || 0, codes: g.codes.filter(function (c) { return c !== code; }) }).then(function () { close(); A.toast("🔓 " + code + " unlocked"); if (done) done(); A.refresh(); }, fail); };
      box.querySelector("#lk-all").onclick = function () {
        if (!confirm("Unlock " + (g.codes || []).length + " shelves of " + (g.custName || "this customer") + "?")) return;
        dropGroup(wh, g.id).then(function () { close(); A.toast("🔓 Unlocked"); if (done) done(); A.refresh(); }, fail);
      };
    });
  }
  /** change the CBM of shelves (EZ Management); "Back to the list CBM" removes the change */
  function cbmSheet(wh, codes, done) {
    A = A || window.EZApp;
    var one = codes.length === 1, cur = one ? capOf(wh, codes[0]) : "", base = one ? baseCap(wh, codes[0]) : 0, ch = codes.some(function (c) { return Number((lkDoc(wh).caps || {})[c]) > 0; });
    A.sheet('<div class="eyebrow">📐 Shelf CBM · ' + e(whName(wh)) + '</div><h2 style="margin:0 0 4px">' + (one ? e(codes[0]) : codes.length + " shelves") + "</h2>" +
      (one ? '<p class="sub" style="margin:0 0 6px">From the list: ' + n3(base) + " CBM" + (Math.abs(cur - base) > 1e-6 ? " · now " + n3(cur) + " CBM (changed)" : "") + "</p>" : '<div class="lk-codes">' + codes.map(function (c) { return "<span>" + e(c) + " · " + n3(capOf(wh, c)) + "</span>"; }).join("") + "</div>") +
      '<label class="field"><span>New CBM ' + (one ? "" : "for each shelf") + '</span><input id="cb-v" type="number" inputmode="decimal" min="0.001" step="0.001" value="' + (one ? n3(cur) : "") + '"></label>' +
      '<div class="btn-row">' + (ch ? '<button class="btn" id="cb-back">↩ Back to the list CBM</button>' : '<button class="btn" data-close>Cancel</button>') + '<button class="btn primary" id="cb-go">Save</button></div>', function (box, close) {
      box.querySelector("#cb-go").onclick = function () {
        var v = Math.round((Number(box.querySelector("#cb-v").value) || 0) * 1000) / 1000;
        if (!(v > 0)) { A.toast("Type the CBM"); return; }
        setCaps(wh, codes, v).then(function () { close(); A.toast("📐 " + (one ? codes[0] : codes.length + " shelves") + " = " + n3(v) + " CBM"); if (done) done(); A.refresh(); }, fail);
      };
      var bk = box.querySelector("#cb-back");
      if (bk) bk.onclick = function () { setCaps(wh, codes, 0).then(function () { close(); A.toast("↩ Back to the list CBM"); if (done) done(); A.refresh(); }, fail); };
    });
  }
  // ------------------------------------------------------------------ 8.9.240 "This is not a shelf"
  // owner: product barcodes scanned as a shelf, mistyped codes – warn before goods are put there. A warehouse with a location Excel knows all its shelves
  // (Excel codes + the ones EZ Management added by hand); in the others only a product barcode or a shelf of another warehouse can be told.
  var SK = { ok: {} }; // "wh|CODE" a person said is right (this session: not asked twice)
  function inExcel(x) { return !!(x && (x.sec || x.area)); }
  function sameKey(c) { return (String(c).toUpperCase().match(/[A-Z]+|\d+/g) || []).map(function (t) { return /\d/.test(t) ? t.replace(/^0+(?=\d)/, "") : t; }).join(" "); }
  /** a long number only: the barcode printed on goods */
  function isBar(c) { return /^\d{8,18}$/.test(norm(c)); }
  /** null = a shelf (or nothing can be said), else {code, bar, other: warehouse id, fix: the shelf it can only mean} */
  function check(wh, code) {
    var c = norm(code), all = codesDec(wh), x = all[c];
    if (!c || !wh || !L.loaded || L.err || inExcel(x) || (x && (x.src === "typed" || x.src === "label"))) return null;
    var ex = Object.keys(all).filter(function (k) { return inExcel(all[k]); });
    if (isBar(c)) return { code: c, bar: true };
    var o = Object.keys(L.docs).filter(function (w) { return w !== wh && inExcel(meta(w, c)); })[0];
    if (o) return { code: c, other: o };
    if (!ex.length) return null;
    // the same code with other zeros / dashes, or rack and level the other way round – only when it can be one shelf
    var m = /^([A-Z]+)[^A-Z0-9]+([A-Z]+\d*)[^A-Z0-9]+([A-Z]\d*)[^A-Z0-9]+0?(\d)[^A-Z0-9]+(\d+)$/.exec(c);
    var hit = function (k) { return ex.filter(function (y) { return sameKey(y) === k; }); }, f = hit(sameKey(c));
    if (!f.length && m) f = hit(sameKey([m[1], m[2], m[4], m[3], m[5]].join("-")));
    return { code: c, fix: f.length === 1 ? f[0] : "" };
  }
  function askOne(wh, b, opts) {
    return new Promise(function (res, rej) {
      var done = false, stop = function () { if (done) return; done = true; rej(new Error("Not saved – choose the right shelf for " + b.code + ".")); };
      A.sheet('<div class="cap-al"><div class="cap-ic">⚠</div><h2>This is not a shelf in ' + e(whName(wh)) + '</h2><div class="wh-put-loc" data-notr style="font-size:24px;overflow-wrap:anywhere">' + e(b.code) + '</div><p class="sub">' +
        (b.bar ? "It looks like the barcode of a product. Scan the label on the shelf, not the goods." : b.other ? "This shelf is in " + e(whName(b.other)) + ". Check the warehouse." : b.fix ? "The shelf list writes it a little differently." : "It is not on the shelf list. Look at the label on the shelf again.") + "</p>" +
        (b.fix ? '<button type="button" class="btn primary block" data-sk="fix">✅ Use ' + e(b.fix) + "</button>" : "") +
        '<button type="button" class="btn block' + (b.fix ? "" : " primary") + '" data-sk="pick" style="margin-top:8px">🗺️ Choose the shelf</button>' +
        (b.bar || b.other ? "" : '<button type="button" class="btn block" data-sk="keep" style="margin-top:8px">The label really says this – use it</button>') +
        '<div class="btn-row" style="margin-top:8px"><button class="btn" data-close>← Go back</button></div></div>', function (box, close) {
        box.parentNode.addEventListener("click", function (ev) { if (ev.target === box.parentNode || ev.target.closest("[data-close]")) stop(); });
        box.addEventListener("click", function (ev) {
          var t = ev.target.closest("[data-sk]"), a = t && t.getAttribute("data-sk"); if (!a || done) return;
          close();
          if (a === "pick") { pick(wh, { need: opts.need, cust: opts.cust, sub: "Instead of " + b.code, onPick: function (c) { done = true; res(c); }, onCancel: stop }); return; }
          done = true;
          if (a === "keep") SK.ok[wh + "|" + b.code] = 1;
          res(a === "fix" ? b.fix : b.code);
        });
      });
    });
  }
  /** Before goods go on shelves. Resolves {wrong code: right code} (empty = nothing to change); rejects when the person goes back. */
  function shelfGuard(wh, codes, opts) {
    A = A || window.EZApp;
    var map = {}, seen = {};
    return (codes || []).map(norm).filter(function (c) { if (!c || seen[c]) return false; seen[c] = 1; return true; }).reduce(function (p, c) {
      return p.then(function () {
        var b = SK.ok[wh + "|" + c] ? null : check(wh, c); if (!b) return;
        return askOne(wh, b, opts || {}).then(function (to) { if (to === c) return; return shelfGuard(wh, [to], opts).then(function (m2) { map[c] = m2[to] || to; }); });
      });
    }, Promise.resolve()).then(function () { return map; });
  }
  /**
   * Before goods go on shelves: a shelf locked for another customer refuses them. EZ Management may put them anyway (asked first).
   * Resolves when fine, rejects with an Error otherwise.
   */
  function lockGuard(wh, codes, cid) {
    A = A || window.EZApp;
    var seen = {}, bad = [];
    (codes || []).forEach(function (c) { c = norm(c); if (!c || seen[c]) return; seen[c] = 1; var g = lockOf(wh, c); if (g && g.cust !== cid) bad.push(c + " is locked for " + (g.custName || "another customer") + " (" + (REASONS[g.reason] || "booked").replace(/^\S+\s/, "") + ")"); });
    if (!bad.length) return Promise.resolve();
    if (lockOk() && confirm("🔒 " + bad.join("; ") + ".\n\nPut these goods there anyway?")) return Promise.resolve();
    return Promise.reject(new Error("🔒 " + bad.join("; ") + ". Choose another shelf, or ask EZ Management to unlock it."));
  }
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
    var need = Number(opts.need) || 0, P = { q: "", free: false }, cust = opts.cust || "";
    var grid = function () {
      var st = L.stock[wh], ready = st && st !== "loading", all = codesDec(wh), list = codesOf(wh);
      if (ready) Object.keys(st).forEach(function (c) { if (list.indexOf(c) < 0) list.push(c); });
      list.sort(sortC);
      if (!list.length) return '<div class="card empty">No shelves on the ' + e(whName(wh)) + " list yet. Scan the shelf label instead.</div>";
      if (!ready) return '<div class="sub">Reading what is on each shelf…</div>';
      var info = function (c) {
        var m = all[c] || null, cap = capOf(wh, c), used = st[c] ? st[c].cbm : 0, free = cap - used, lk = lockOf(wh, c), mine = !!(lk && cust && lk.cust === cust);
        // 8.9.129: a shelf locked for another customer is taken (no free CBM); locked for this customer = reserved for these goods
        if (lk && !mine) free = 0;
        return { c: c, m: m, cap: cap, used: used, free: free, lk: lk, mine: mine, cls: m && m.un ? "un" : lk && !mine ? "lk" : used > cap + 1e-6 ? "ov" : used > 1e-6 ? "us" : "fr", who: (st[c] ? Object.keys(st[c].custs).map(function (k) { return st[c].custs[k]; }).join(", ") : "") + (lk ? " 🔒 " + (lk.custName || "") : "") };
      };
      var q = P.q.trim().toUpperCase(), rows = list.map(info).filter(function (x) {
        if (P.free && (x.cls === "un" || x.cls === "lk" || x.cls === "ov" || x.free < Math.max(need, 0.001))) return false;
        return !q || x.c.indexOf(q) >= 0 || x.who.toUpperCase().indexOf(q) >= 0;
      });
      var cell = function (x) {
        var fit = need > 0 && x.cls !== "un" && x.cls !== "lk" && x.free + 1e-6 >= need;
        return '<button type="button" class="cd-cs ' + x.cls + (fit ? " fit" : "") + (x.mine ? " mine" : "") + '" data-pk="' + e(x.c) + '" title="' + e(x.c + (x.who ? " · " + x.who : "")) + '"><b>' + (x.lk ? "🔒" : "") + e((x.m && x.m.shelf) || x.c.split("-").pop()) + "</b>" +
          "<small" + (x.used > 0 ? ' class="u"' : "") + ">" + (x.cls === "un" ? "closed" : x.cls === "lk" ? e(shortName(x.lk.custName)) : (x.free > 0 ? n3(x.free).replace(/0+$/, "").replace(/\.$/, "") : "0") + " free") + "</small></button>";
      };
      var best = need > 0 && !q ? rows.filter(function (x) { return x.cls === "fr" && !x.lk && !(x.m && x.m.area) && x.free + 1e-6 >= need; }).sort(function (a, b) { return a.cap - b.cap || sortC(a.c, b.c); }).slice(0, 6) : [];
      var mineL = !q ? rows.filter(function (x) { return x.mine && x.cls !== "un"; }).sort(function (a, b) { return b.free - a.free || sortC(a.c, b.c); }).slice(0, 8) : [];
      var h = mineL.length ? '<div class="pk-best pk-mine"><div class="eyebrow">🔒 Booked for ' + e(mineL[0].lk.custName || "this customer") + '</div><div class="pk-bl">' + mineL.map(function (x) {
        return '<button type="button" class="pk-b" data-pk="' + e(x.c) + '"><b>' + e(x.c) + "</b><small>" + n3(Math.max(x.free, 0)) + " CBM free</small></button>";
      }).join("") + "</div></div>" : "";
      h += best.length ? '<div class="pk-best"><div class="eyebrow">⭐ Empty shelves that fit ' + n3(need) + ' CBM</div><div class="pk-bl">' + best.map(function (x) {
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
      return h + '<div class="cd-leg"><span class="fr">Empty</span><span class="us">Has goods</span><span class="ov">Over its CBM</span><span class="lk">🔒 Locked</span><span class="un">Closed</span></div>';
    };
    A.sheet('<div class="eyebrow">🗺️ Choose a shelf</div><h2 style="margin:0 0 4px">' + e(opts.title || whName(wh)) + "</h2>" +
      (opts.sub ? '<p class="sub" style="margin:0 0 6px">' + e(opts.sub) + "</p>" : "") +
      (need > 0 ? '<div class="pk-need">These goods: <b>' + n3(need) + " CBM</b> · green outline = it fits</div>" : "") +
      '<div class="pk-bar"><input type="search" id="pk-q" placeholder="Search shelf or customer" autocomplete="off"><label class="pk-f"><input type="checkbox" id="pk-free"> Free only</label></div>' +
      '<div id="pk-grid" class="pk-grid">' + grid() + "</div>", function (box, close) {
      var draw = function () { box.querySelector("#pk-grid").innerHTML = grid(); };
      P.open = {};
      if (opts.onCancel) box.parentNode.addEventListener("click", function (ev) { if (ev.target === box.parentNode || ev.target.closest("[data-close]")) opts.onCancel(); });
      box.querySelector("#pk-q").addEventListener("input", function () { P.q = this.value; draw(); });
      box.querySelector("#pk-free").addEventListener("change", function () { P.free = this.checked; draw(); });
      box.addEventListener("toggle", function (ev) { var d = ev.target; if (d && d.getAttribute && d.getAttribute("data-pz")) P.open[d.getAttribute("data-pz")] = d.open; }, true);
      box.addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-pk]"); if (!b) return;
        var c = b.getAttribute("data-pk"), m = meta(wh, c), st = L.stock[wh] || {}, used = st[c] ? st[c].cbm : 0, cap = capOf(wh, c), free = cap - used;
        if (m && m.un) { A.toast(c + " is closed (unavailable) – choose another shelf"); return; }
        var lk = lockOf(wh, c);
        if (lk && lk.cust !== cust && !(lockOk() && confirm("🔒 " + c + " is locked for " + (lk.custName || "another customer") + ". Put these goods there anyway?"))) { if (!lockOk()) A.toast("🔒 " + c + " is locked for " + (lk.custName || "another customer") + " – choose another shelf", 5000); return; }
        if (need > 0 && free + 1e-6 < need && !(window.EZWh && EZWh.capOpen && EZWh.capOpen(wh)) && !confirm(c + " has only " + n3(Math.max(free, 0)) + " CBM free and these goods are " + n3(need) + " CBM. Put them there anyway? (Over its CBM needs a manager's emergency approval.)")) return;
        close(); if (opts.onPick) opts.onPick(c);
      });
      if (!L.stock[wh] || L.stock[wh] === "loading" || Date.now() - (L.stockAt[wh] || 0) > 60000) {
        L.stock[wh] = undefined; L.stockAt[wh] = 0;
        var t = setInterval(function () { if (!document.body.contains(box)) { clearInterval(t); return; } if (L.stock[wh] && L.stock[wh] !== "loading") { clearInterval(t); draw(); } }, 400);
        loadStock(wh, true);
      }
    });
  }
  window.EZLocs = { pick: pick, canSee: function () { A = A || window.EZApp; return can() || !!(A.isMainOwner && A.isMainOwner()); }, add: add, list: codesOf, all: allCodes, meta: meta, capOf: capOf, codes: codesDec, enc: enc, lockOf: lockOf, locks: groupsOf, lockOk: lockOk, lockSheet: lockSheet, lockInfo: lockInfo, cbmSheet: cbmSheet, lockGuard: lockGuard, check: check, isBar: isBar, shelfGuard: shelfGuard, reasonTxt: reasonTxt, baseCap: baseCap, short: shortName, loaded: function () { return L.loaded; } };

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
      // 8.9.129 locked / booked shelves (no error banner when the rules are not published yet – then nothing is locked)
      LK.docs = {}; LK.maps = {};
      add2(A.S.db().collection("whlocks").onSnapshot(function (s) {
        LK.docs = {}; LK.maps = {}; s.docs.forEach(function (d) { LK.docs[d.id] = d.data(); });
        LK.loaded = true; A.refresh();
      }, function () { LK.loaded = true; }));
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
