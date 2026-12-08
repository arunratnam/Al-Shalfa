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
  var K = { doc: null, err: "", stock: null, loading: false, at: 0, open: {}, unsub: null, uid: "" };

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

  /** total CBM of a warehouse = shelves + loading area (8.7.4); older saves only had cbm */
  function totC(cap) { return cap.shelf != null || cap.load != null ? num(cap.shelf) + num(cap.load) : num(cap.cbm); }
  function watch() {
    var uid = (A.st.user || {}).uid || "";
    if (K.uid !== uid) { if (K.unsub) K.unsub(); K.unsub = null; K.doc = null; K.stock = null; K.err = ""; K.uid = uid; }
    if (K.unsub) return;
    K.unsub = ref().onSnapshot(function (s) {
      K.doc = (s.exists && s.data()) || {}; K.err = ""; A.refresh();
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
      var tc = totC(cap);
      T.c += tc; T.cu += used;
      T.s += num(cap.sqm); T.su += usedS;
      var open = K.open[w.id] !== false;
      var c = '<div class="card stack cap-wh"><div class="cap-head"><b>🏭 ' + e(w.name) + '</b><button class="btn small" data-cap="wh" data-v="' + e(w.id) + '">✏️ Total space</button></div>' +
        (cap.shelf != null || cap.load != null ? '<div class="sub" style="font-size:12.5px">Shelves <b>' + f3(num(cap.shelf)) + "</b> + Loading area <b>" + f3(num(cap.load)) + "</b> = <b>" + f3(tc) + "</b> CBM</div>" : "") +
        '<div class="cap-grid">' + (box("CBM", tc, used, "CBM", true) + box("SQM", num(cap.sqm), usedS, "SQM", false) ||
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
      '<div class="sub" style="font-size:12px">Total CBM = shelves + loading area. Customer now = start CBM + goods IN − goods OUT after the start date. SQM is typed (Open Yard).</div></div>';
    return h + cards + '<button class="btn block" data-cap="reload">↻ Recalculate now</button>';
  }

  function save(fields) {
    fields.at = Date.now(); fields.by = (A.st.user || {}).name || "";
    return ref().set(fields, { merge: true });
  }

  function whSheet(id) {
    var w = whList().filter(function (x) { return x.id === id; })[0] || { name: id }, cap = (D().wh || {})[id] || {};
    A.sheet('<h2 style="margin:0 0 8px">🏭 ' + e(w.name) + ' – total space</h2><div class="stack">' +
      A.field("cap-sh", "Total shelves CBM", "number", cap.shelf != null ? cap.shelf : (cap.cbm || ""), 'inputmode="decimal" step="0.001" min="0"') +
      A.field("cap-ld", "Loading area total CBM", "number", cap.load != null ? cap.load : "", 'inputmode="decimal" step="0.001" min="0"') +
      '<div class="sub" id="cap-sum" style="font-size:13px"></div>' +
      A.field("cap-s", "Total SQM (floor / yard area)", "number", cap.sqm || "", 'inputmode="decimal" step="0.01" min="0"') +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="cap-go">Save</button></div></div>');
    var sh = document.getElementById("f-cap-sh"), ld = document.getElementById("f-cap-ld");
    var sum = function () { document.getElementById("cap-sum").innerHTML = "Total warehouse CBM: <b>" + f3(num(sh.value) + num(ld.value)) + "</b>"; };
    sh.oninput = ld.oninput = sum; sum();
    document.getElementById("cap-go").onclick = function () {
      var a = num(sh.value), b = num(ld.value), s = num(document.getElementById("f-cap-s").value), o = { wh: {} };
      o.wh[id] = { shelf: a, load: b, cbm: Math.round((a + b) * 1e6) / 1e6, sqm: s };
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
