/*
 * 8.9.9 Move goods (owner: "move an item from one shelf to another – part or the whole shelf – and from one warehouse to another,
 * e.g. a customer's goods from Shuaiba to Mina Abdulla; perfect and accurate, modern and easy").
 *
 * whtransfers/{id}: no MV-YYYY-NNNN (whcounters/mv-YYYY), kind "loc" (shelf → shelf) | "wh" (warehouse → warehouse), date, time,
 * customerId/Name, fromWh/Name, toWh/Name, toLoc, lines [{ik, desc, pkg, per, sku, exp, fromLoc, toLoc, qty, loose, cbm, pids}],
 * totals {lines, qty, cbm}, notes, status "done" | "cancelled", createdAt/ByUid/ByName.
 * The stock engine (inventory.js build) takes each line off its batch at (fromWh, fromLoc) and puts the same batch (item, expiry,
 * received date, pallet IDs) at (toWh, toLoc). A move is never a Goods IN / OUT, so the customer's IN / OUT reports don't change.
 * Routes: #/mv (start + history), #/mv/new/<loc|wh>[/<wh>/<loc>[/<customerId>]], #/mv/t/<id>.
 */
(function () {
  "use strict";
  var A = null;
  var M = { list: null, err: "", f: null, stock: null, loading: false, saving: false };

  function e(s) { return A.esc(s); }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function num(x) { return Number(x) || 0; }
  function can() { A = A || window.EZApp; return !!A.st.user && !!A.canMove && A.canMove(); }
  function whList() { return A.tcfg().warehouses || []; }
  function whName(id) { var w = whList().filter(function (x) { return x.id === id; })[0]; return w ? w.name : id || ""; }
  function custs() { return ((window.EZWh && EZWh.customers()) || []).filter(function (c) { return c.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); }); }
  function custName(id) { var c = ((window.EZWh && EZWh.customers()) || []).filter(function (x) { return x.id === id; })[0]; return c ? c.name : ""; }
  function pkgName(k) { return (window.EZWh && EZWh.pkgName ? EZWh.pkgName(k) : k) || ""; }
  function fq(q, per) { return window.EZInv ? EZInv.fq(q, per) : String(q); }
  function locOf(x) { return String(x || "").trim().toUpperCase().replace(/\s+/g, " "); }
  function nowTime() { var d = new Date(); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
  function byId(id) { return (M.list || []).filter(function (t) { return t.id === id; })[0]; }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }

  var ARROW = '<svg viewBox="0 0 48 24" aria-hidden="true"><path d="M2 12h40" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-dasharray="5 5"/><path d="M34 4l9 8-9 8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var SHELF = '<svg viewBox="0 0 64 48" aria-hidden="true"><rect x="4" y="4" width="56" height="40" rx="4" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M4 24h56M32 4v40" stroke="currentColor" stroke-width="2.5"/><rect x="9" y="10" width="17" height="10" rx="2" fill="currentColor" opacity=".55"/><rect x="38" y="29" width="17" height="10" rx="2" fill="currentColor" opacity=".55"/></svg>';
  var BLDG = '<svg viewBox="0 0 64 48" aria-hidden="true"><path d="M4 20 32 5l28 15v24H4z" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/><path d="M16 44V28h32v16M16 33h32M16 38h32" stroke="currentColor" stroke-width="2.2"/></svg>';

  // ------------------------------------------------------------------ the form state

  function newForm(kind, wh, loc, cust) {
    var whs = whList();
    if (loc === "_") loc = "";
    M.f = { kind: kind === "wh" ? "wh" : "loc", wh: wh && wh !== "_" ? wh : whs.length === 1 ? whs[0].id : "", cust: cust || "", toWh: "", toLoc: "",
      date: A.today(), notes: "", only: loc ? locOf(loc) : "", q: "", sel: {}, pid: {}, np: {} };
    M.stock = null;
    if (!M.f.wh && M.f.cust && window.EZInv) {
      var f0 = M.f;
      EZInv.stockCust(f0.cust).then(function (l) {
        var w = {}; l.forEach(function (b) { if (b.qty > 1e-9) w[b.wh] = (w[b.wh] || 0) + 1; });
        var ks = Object.keys(w).sort(function (a, b) { return w[b] - w[a]; });
        if (M.f === f0 && !f0.wh && ks.length) { f0.wh = ks[0]; loadStock(); }
      }, function () {});
    }
    if (M.f.wh && M.f.cust) loadStock();
    else if (M.f.wh && loc) guessCust(loc);
  }
  /** a shelf scanned / opened from the location page: when one customer has goods there, take that customer */
  function guessCust(loc) {
    if (!window.EZInv) return;
    var f = M.f;
    EZInv.stockAt(f.wh).then(function (all) {
      var cs = {};
      all.forEach(function (b) { if (b.loc === locOf(loc) && b.qty > 1e-9) cs[b.cust] = 1; });
      var k = Object.keys(cs);
      if (M.f !== f) return;
      if (k.length === 1) { f.cust = k[0]; loadStock(); } else { if (k.length > 1) A.toast(k.length + " customers have goods on " + loc + " – choose the customer.", 5000); A.route(); }
    }, function () {});
  }
  function loadStock() {
    var f = M.f;
    if (!f || !f.wh || !f.cust || !window.EZInv) return;
    M.loading = true; M.stock = null;
    EZInv.stockFor(f.cust, f.wh).then(function (l) {
      if (M.f !== f) return;
      M.stock = l.filter(function (b) { return b.qty > 1e-9; }).sort(function (a, b) { return (a.loc || "~").localeCompare(b.loc || "~") || (a.desc || "").localeCompare(b.desc || "") || (a.exp || "9").localeCompare(b.exp || "9"); });
      M.loading = false;
      if (f.only && !M.stock.some(function (b) { return b.loc === f.only; })) f.only = "";
      A.route();
    }, function (x) { M.loading = false; M.stock = []; A.toast(x.message, 6000); A.route(); });
  }
  function bk(key) { return (M.stock || []).filter(function (b) { return b.key === key; })[0]; }
  /** chosen amount of one batch in packages (whole + loose pieces / per) */
  function units(s, b) { return num(s.q) + (b.per > 1 ? num(s.loose) / b.per : 0); }
  function chosen() {
    var out = [];
    Object.keys(M.f.sel).forEach(function (k) { var b = bk(k), s = M.f.sel[k]; if (b && s && units(s, b) > 1e-9) out.push({ b: b, s: s, u: units(s, b) }); });
    return out;
  }
  function destLoc(b) { return M.f.kind === "loc" ? locOf(M.f.toLoc) : locOf(M.f.toLoc); }

  /** what is wrong with the form now ("" = ready) */
  function problem() {
    var f = M.f, l = chosen();
    if (!f.wh) return "Choose the warehouse the goods are in.";
    if (!f.cust) return "Choose the customer.";
    if (!l.length) return "Choose what to move – tap All or type how many.";
    for (var i = 0; i < l.length; i++) if (l[i].u > l[i].b.qty + 1e-6) return l[i].b.desc + ": only " + fq(l[i].b.qty, l[i].b.per) + " on " + (l[i].b.loc || "no shelf") + ".";
    var seen = {};
    for (var j = 0; j < l.length; j++) {
      var np = EZInv.pidList(f.np[l[j].b.key] || "");
      for (var k = 0; k < np.length; k++) { if (seen[np[k]]) return "New Pallet ID " + np[k] + " is on two items – each pallet ID is used once."; seen[np[k]] = 1; }
    }
    if (f.kind === "wh") {
      if (!f.toWh) return "Choose the warehouse the goods go to.";
      if (f.toWh === f.wh) return "Choose another warehouse to move to.";
    } else {
      if (!locOf(f.toLoc)) return "Type or scan the new shelf (location).";
      var same = l.filter(function (x) { return x.b.loc === locOf(f.toLoc); })[0];
      if (same) return same.b.desc + " is already on " + same.b.loc + " – choose another shelf.";
    }
    return "";
  }

  // ------------------------------------------------------------------ pages

  function viewHome() {
    var l = (M.list || []).slice(0, 40);
    return '<div class="mvx-hero"><div class="mvx-hero-art">' + SHELF + '<i class="mvx-fly">' + ARROW + "</i>" + SHELF + "</div>" +
      '<h1>Move goods</h1><p>Shelf to shelf, or to another warehouse. The stock follows the goods – nothing to add as Goods IN or OUT.</p></div>' +
      '<div class="mvx-pick">' +
      '<a class="mvx-opt" href="#/mv/new/loc"><span class="mvx-ic">' + SHELF + '</span><b>Shelf → Shelf</b><small>Inside the same warehouse · part or the whole shelf</small></a>' +
      '<a class="mvx-opt wh" href="#/mv/new/wh"><span class="mvx-ic">' + BLDG + '</span><b>Warehouse → Warehouse</b><small>e.g. Shuaiba → Mina Abdulla</small></a></div>' +
      (window.EZScan ? '<button class="btn mvx-scanbig" data-mvx="scan-start"><i class="qi">' + A.ICON.qr + "</i>Scan a shelf or pallet to start</button>" : "") +
      '<div class="section-title"><h2>Recent moves</h2><span class="sub" style="margin:0">' + (M.list ? M.list.length : "…") + "</span></div>" +
      (M.err ? '<div class="banner warn">' + e(M.err) + "</div>" : "") +
      (!M.list ? '<div class="card empty"><b>Loading…</b></div>' : !l.length ? '<div class="card empty"><b>No moves yet</b>Moves you make show here.</div>' :
        '<div class="list">' + l.map(rowHtml).join("") + "</div>");
  }
  function rowHtml(t) {
    var tot = t.totals || {}, cx = t.status === "cancelled";
    var from = (t.kind === "wh" ? e(t.fromWhName || whName(t.fromWh)) : e(fromLocs(t))), to = t.kind === "wh" ? e(t.toWhName || whName(t.toWh)) + (t.toLoc ? " · " + e(t.toLoc) : "") : e(t.toLoc || "");
    return '<a class="item mvx-row' + (cx ? " cx" : "") + '" href="#/mv/t/' + e(t.id) + '"><span class="mvx-badge ' + (t.kind === "wh" ? "wh" : "") + '">' + (t.kind === "wh" ? BLDG : SHELF) + '</span><div class="main"><div class="t">' + e(t.customerName || "") +
      '</div><div class="s mvx-rt"><b>' + from + "</b> → <b>" + to + "</b></div><div class=\"s\">" + e(t.no || "") + " · " + e(A.fmtDate(t.date)) + " " + e(t.time || "") + " · " + e(t.createdByName || "") + (cx ? ' · <span class="status bad">Cancelled</span>' : "") + "</div></div>" +
      '<div class="amt">' + num(tot.qty) + '<small>' + n3(tot.cbm) + " CBM</small></div></a>";
  }
  function fromLocs(t) {
    var m = [];
    (t.lines || []).forEach(function (l) { var x = l.fromLoc || "no shelf"; if (m.indexOf(x) < 0) m.push(x); });
    return m.length > 2 ? m.slice(0, 2).join(", ") + " +" + (m.length - 2) : m.join(", ");
  }

  function viewForm() {
    var f = M.f, wh = f.kind === "wh";
    var h = back("#/mv", "Move goods") +
      '<div class="mvx-seg"><button class="' + (!wh ? "on" : "") + '" data-mvx="kind" data-v="loc">' + SHELF + "Shelf → Shelf</button>" +
      '<button class="' + (wh ? "on" : "") + '" data-mvx="kind" data-v="wh">' + BLDG + "Warehouse → Warehouse</button></div>";
    // 1 · from
    h += '<div class="card mvx-step"><div class="mvx-sh"><span class="mvx-n">1</span><b>From</b>' + (window.EZScan ? '<button class="btn small mvx-scan" data-mvx="scan-from"><i class="qi">' + A.ICON.qr + "</i>Scan shelf / pallet</button>" : "") + "</div>" +
      '<div class="mvx-lbl">Warehouse</div><div class="mvx-chips">' + whList().map(function (w) { return '<button class="mvx-chip' + (f.wh === w.id ? " on" : "") + '" data-mvx="wh" data-v="' + e(w.id) + '">' + e(w.name) + "</button>"; }).join("") + "</div>" +
      '<label class="mvx-lbl" for="mvx-cust">Customer</label><select id="mvx-cust" name="customerId"><option value="">Choose the customer…</option>' +
      custs().map(function (c) { return '<option value="' + e(c.id) + '"' + (c.id === f.cust ? " selected" : "") + ">" + e(c.name) + "</option>"; }).join("") + "</select></div>";
    // 2 · what
    h += '<div class="card mvx-step"><div class="mvx-sh"><span class="mvx-n">2</span><b>What to move</b></div>' + goodsHtml() + "</div>";
    // 3 · to
    var locs = window.EZInv && EZInv.locations ? EZInv.locations(wh ? f.toWh : f.wh) : [];
    if (window.EZLocs) EZLocs.list(wh ? f.toWh : f.wh).forEach(function (c) { if (locs.indexOf(c) < 0) locs.push(c); });
    h += '<div class="card mvx-step"><div class="mvx-sh"><span class="mvx-n">3</span><b>To</b></div>' +
      (wh ? '<div class="mvx-lbl">Warehouse</div><div class="mvx-chips">' + whList().map(function (w) {
        return '<button class="mvx-chip' + (f.toWh === w.id ? " on" : "") + (f.wh === w.id ? " off" : "") + '" data-mvx="towh" data-v="' + e(w.id) + '"' + (f.wh === w.id ? " disabled" : "") + ">" + e(w.name) + "</button>"; }).join("") + "</div>" : "") +
      '<label class="mvx-lbl" for="mvx-toloc">' + (wh ? "Shelf there (optional – empty = not on a shelf yet)" : "New shelf (location)") + '</label><div class="mvx-locrow"><input id="mvx-toloc" list="mvx-locs" autocomplete="off" autocapitalize="characters" placeholder="e.g. B-02-01" value="' + e(f.toLoc) + '">' +
      (window.EZScan ? '<button class="ss-btn" type="button" data-mvx="scan-to" aria-label="Scan the shelf"><i class="qi">' + A.ICON.qr + "</i></button>" : "") + "</div>" +
      '<datalist id="mvx-locs">' + locs.map(function (x) { return '<option value="' + e(x) + '">'; }).join("") + "</datalist>" +
      '<div class="mvx-two"><div><label class="mvx-lbl" for="mvx-date">Date</label><input type="date" id="mvx-date" value="' + e(f.date) + '" max="' + e(A.today()) + '"></div></div>' +
      '<label class="mvx-lbl" for="mvx-notes">Note (optional)</label><textarea id="mvx-notes" rows="2" placeholder="Why it moved, who helped…">' + e(f.notes) + "</textarea></div>";
    h += '<div class="mvx-bar" id="mvx-bar">' + barHtml() + "</div>";
    return h;
  }
  function goodsHtml() {
    var f = M.f;
    if (!f.wh || !f.cust) return '<div class="mvx-empty">Choose the warehouse and the customer – their goods there show here.</div>';
    if (M.loading || !M.stock) return '<div class="mvx-empty">Loading the stock…</div>';
    if (!M.stock.length) return '<div class="mvx-empty">' + e(custName(f.cust)) + " has no goods at " + e(whName(f.wh)) + " now.</div>";
    var shelves = [];
    M.stock.forEach(function (b) { var g = shelves.filter(function (x) { return x.loc === b.loc; })[0]; if (!g) shelves.push(g = { loc: b.loc, list: [], cbm: 0 }); g.list.push(b); g.cbm += Math.max(b.cbm, 0); });
    var h = "";
    if (shelves.length > 1) h += '<div class="mvx-chips sm"><button class="mvx-chip' + (!f.only ? " on" : "") + '" data-mvx="only" data-v="">All shelves (' + shelves.length + ")</button>" +
      shelves.map(function (g) { return '<button class="mvx-chip' + (f.only === g.loc ? " on" : "") + '" data-mvx="only" data-v="' + e(g.loc) + '">' + e(g.loc || "No shelf") + "</button>"; }).join("") + "</div>";
    if (M.stock.length > 6) h += '<input class="mvx-q" id="mvx-q" placeholder="🔍 Search item, pallet ID…" value="' + e(f.q) + '">';
    h += shelves.filter(function (g) { return !f.only || g.loc === f.only; }).map(function (g) {
      var all = g.list.every(function (b) { var s = f.sel[b.key]; return s && units(s, b) >= b.qty - 1e-6; });
      return '<div class="mvx-shelf"><div class="mvx-shelf-h"><span class="mvx-loc">📍 ' + e(g.loc || "No shelf") + '</span><small>' + g.list.length + (g.list.length === 1 ? " item" : " items") + " · " + n3(g.cbm) + ' CBM</small><button class="mvx-whole' + (all ? " on" : "") + '" data-mvx="whole" data-v="' + e(g.loc) + '">' + (all ? "✓ Whole shelf" : "Move whole shelf") + "</button></div>" +
        g.list.map(lineHtml).join("") + "</div>";
    }).join("");
    return h;
  }
  function lineHtml(b) {
    var s = M.f.sel[b.key] || {}, u = units(s, b), full = u >= b.qty - 1e-6, q = M.f.q.toLowerCase();
    var hide = q && [b.desc, pkgName(b.pkg), (b.pids || []).join(" "), b.sku].join(" ").toLowerCase().indexOf(q) < 0;
    var pids = b.pids || [];
    // 8.9.34 (owner: "shelf moves clear, not too far down, easy to read"): one short info line, one row of chips (expiry, received, pallets)
    var sd = function (d) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || ""); return m ? Number(m[3]) + " " + "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[Number(m[2]) - 1] + (m[1] !== A.today().slice(0, 4) ? " " + m[1] : "") : ""; };
    return '<div class="mvx-line' + (u > 0 ? " on" : "") + '" data-key="' + e(b.key) + '"' + (hide ? " hidden" : "") + '><div class="mvx-li"><b>' + e(b.desc || "") + "</b><small>" + e(pkgName(b.pkg)) + (b.per > 1 ? " · " + b.per + " each" : "") + " · <b>" + e(fq(b.qty, b.per)) + "</b> here · " + n3(b.cbm) + " CBM</small></div>" +
      '<div class="mvx-qty"><button data-mvx="minus" aria-label="Less">−</button><input inputmode="decimal" data-mvq="' + e(b.key) + '" value="' + (s.q ? e(s.q) : "") + '" placeholder="0">' +
      '<button data-mvx="plus" aria-label="More">+</button><button class="mvx-all' + (full ? " on" : "") + '" data-mvx="all">All</button></div>' +
      '<div class="mvx-chipsrow">' + (b.exp && EZInv.expChip ? EZInv.expChip(b.exp) : "") + (b.first ? '<span class="cs-c">📥 In ' + e(sd(b.first)) + "</span>" : "") +
      pids.map(function (p) { var on = full || M.f.pid[b.key + "|" + p]; return '<button class="mvx-pid' + (on ? " on" : "") + '" data-mvx="pid" data-k="' + e(b.key) + '" data-v="' + e(p) + '">🏷️ ' + e(p) + "</button>"; }).join("") + "</div>" +
      (b.per > 1 ? '<div class="mvx-loose"><label>+ loose pcs <input inputmode="numeric" data-mvl="' + e(b.key) + '" value="' + (s.loose ? e(s.loose) : "") + '" placeholder="0"></label></div>' : "") +
      // 8.9.14: optional new Pallet ID for the goods that move (shown once the line is chosen)
      '<div class="mvx-np' + (M.f.np[b.key] ? " open" : "") + '"><button type="button" class="mvx-np-open" data-mvx="npopen">🏷️ + New Pallet ID (optional)</button><label><small>🏷️ New Pallet ID <i>(optional – only if the goods get a new pallet)</i></small><span class="mvx-np-in"><input data-mvn="' + e(b.key) + '" value="' + e(M.f.np[b.key] || "") + '" placeholder="e.g. P-1001" autocapitalize="characters" autocomplete="off">' +
      '<button class="btn mvx-np-scan" data-mvx="npscan" data-k="' + e(b.key) + '" aria-label="Scan the new pallet ID">' + (A.ICON && A.ICON.qr ? A.ICON.qr : "📷") + '</button></span></label></div>' + "</div>";
  }
  function barHtml() {
    var l = chosen(), p = problem(), q = 0, c = 0;
    l.forEach(function (x) { q += x.u; c += x.b.qty > 0 ? Math.max(x.b.cbm, 0) * x.u / x.b.qty : 0; });
    var f = M.f, to = f.kind === "wh" ? (f.toWh ? whName(f.toWh) : "?") + (locOf(f.toLoc) ? " · " + locOf(f.toLoc) : "") : locOf(f.toLoc) || "?";
    return '<div class="mvx-sum"><b>' + l.length + (l.length === 1 ? " item" : " items") + " · " + Math.round(q * 100) / 100 + " · " + n3(c) + ' CBM</b><span>→ ' + e(to) + "</span>" +
      (p && l.length ? '<em>' + e(p) + "</em>" : "") + '</div><button class="btn primary mvx-go" data-mvx="save"' + (p || M.saving ? " disabled" : "") + ">" + (M.saving ? "Moving…" : "✅ Move now") + "</button>";
  }
  function redrawBar() { var x = document.getElementById("mvx-bar"); if (x) x.innerHTML = barHtml(); }
  function markLine(key) {
    var row = document.querySelector('.mvx-line[data-key="' + (window.CSS && CSS.escape ? CSS.escape(key) : key) + '"]'), b = bk(key);
    if (!row || !b) return;
    var s = M.f.sel[key] || {}, u = units(s, b);
    row.classList.toggle("on", u > 0);
    var a = row.querySelector(".mvx-all"); if (a) a.classList.toggle("on", u >= b.qty - 1e-6);
    var inp = row.querySelector("[data-mvq]"); if (inp && document.activeElement !== inp) inp.value = s.q ? s.q : "";
    row.classList.toggle("over", u > b.qty + 1e-6);
    redrawBar();
  }

  function viewOne(id) {
    var t = byId(id);
    if (!M.list) return '<div class="card empty"><b>Loading…</b></div>';
    if (!t) return back("#/mv", "Move goods") + '<div class="card empty"><b>Move not found</b></div>';
    var tot = t.totals || {}, cx = t.status === "cancelled", wh = t.kind === "wh";
    var from = wh ? e(t.fromWhName || whName(t.fromWh)) : e(fromLocs(t)), to = wh ? e(t.toWhName || whName(t.toWh)) : e(t.toLoc || "");
    return back("#/mv", "Move goods") +
      '<div class="mvx-done' + (cx ? " cx" : "") + '"><div class="mvx-dn"><span>' + e(t.no || "") + "</span><span>" + (cx ? "Cancelled" : "✓ Done") + "</span></div>" +
      '<div class="mvx-route"><div class="mvx-end"><small>From</small><b>' + from + "</b><span>" + (wh ? e(fromLocs(t)) : e(t.fromWhName || whName(t.fromWh))) + '</span></div><i class="mvx-fly">' + ARROW + '</i><div class="mvx-end"><small>To</small><b>' + to + "</b><span>" +
      (wh ? e(t.toLoc || "not on a shelf yet") : e(t.toWhName || whName(t.toWh))) + "</span></div></div>" +
      '<div class="mvx-dc">' + e(t.customerName || "") + '</div><div class="mvx-dm">' + num(tot.qty) + " · " + n3(tot.cbm) + " CBM · " + e(A.fmtDate(t.date)) + " " + e(t.time || "") + " · by " + e(t.createdByName || "") + "</div></div>" +
      (t.notes ? '<div class="card"><b>Note</b><div class="sub" style="margin:4px 0 0">' + e(t.notes) + "</div></div>" : "") +
      (t.overCap ? '<div class="banner warn"><b>⚠ Over ' + e(t.overCap.max || 8) + ' CBM – approved in an emergency</b><br>' + (t.overCap.items || []).map(e).join("<br>") + "<br><small>By " + e(t.overCap.by || "") + " · " + e(t.overCap.reason || "") + "</small></div>" : "") +
      (cx ? '<div class="banner warn">Cancelled by ' + e(t.cancelledBy || "") + " – the goods count where they were before.</div>" : "") +
      '<div class="card mvx-ilist">' + (t.lines || []).map(function (l) {
        return '<div class="mvx-it"><div class="mvx-it1"><b>' + e(l.desc || "") + "</b> <small>" + e(pkgName(l.pkg)) + "</small><em>" + e(fq(num(l.qty) + (l.per > 1 ? num(l.loose) / l.per : 0), l.per)) + " · " + n3(l.cbm) + " CBM</em></div>" +
          '<div class="mvx-it2"><span class="mvx-rt2"><s>' + e(l.fromLoc || "no shelf") + "</s> → <b>" + e(l.toLoc || "no shelf") + "</b></span>" + (l.exp && EZInv.expChip ? EZInv.expChip(l.exp) : "") +
          ((l.pids || []).length ? '<span class="cs-c">🏷️ ' + e(l.pids.join(", ")) + "</span>" : "") + ((l.newPids || []).length ? '<span class="cs-c mvx-newpid">🏷️ New: ' + e(l.newPids.join(", ")) + "</span>" : "") + "</div></div>";
      }).join("") + "</div>" +
      '<div class="btn-row" style="margin-top:14px"><button class="btn" data-mvx="share" data-id="' + e(t.id) + '">↗ Share on WhatsApp</button>' +
      (!cx ? '<a class="btn" href="#/mv/new/' + (wh ? "wh" : "loc") + '">⇄ Another move</a>' : "") +
      (!cx && A.isAdmin() && can() ? '<button class="btn mvx-cx" data-mvx="cancel" data-id="' + e(t.id) + '">Cancel this move</button>' : "") + "</div>";
  }
  function shareText(t) {
    var wh = t.kind === "wh";
    return "⇄ *Goods moved* " + (t.no || "") + "\n" + (t.customerName || "") + "\n" +
      (wh ? (t.fromWhName || "") + " → " + (t.toWhName || "") + (t.toLoc ? " · " + t.toLoc : "") : (t.fromWhName || "") + ": " + fromLocs(t) + " → " + (t.toLoc || "")) + "\n" +
      (t.lines || []).map(function (l) { return "• " + (l.desc || "") + " – " + fq(num(l.qty) + (l.per > 1 ? num(l.loose) / l.per : 0), l.per) + " (" + (l.fromLoc || "no shelf") + " → " + (l.toLoc || "no shelf") + ")" + ((l.newPids || []).length ? " · new pallet " + l.newPids.join(", ") : ""); }).join("\n") +
      "\n" + A.fmtDate(t.date) + " " + (t.time || "") + " · " + (t.createdByName || "");
  }

  // ------------------------------------------------------------------ save

  /** 8.9.14: where a Pallet ID is already used ("" = free): Goods IN notes and earlier moves' new pallet IDs */
  function pidUsed(x) {
    var db = A.S.db();
    return Promise.all([
      db.collection("whmoves").where("pids", "array-contains", x).limit(1).get().then(function (q) { var d = q.docs[0]; return d ? (d.data().no || "a goods note") + (d.data().customerName ? " (" + d.data().customerName + ")" : "") : ""; }, function () { return ""; }),
      db.collection("whtransfers").where("newPids", "array-contains", x).limit(3).get().then(function (q) { var d = q.docs.filter(function (d) { return d.data().status !== "cancelled"; })[0]; return d ? (d.data().no || "a move") + " (" + (d.data().customerName || "") + ")" : ""; }, function () { return ""; })
    ]).then(function (r) { return r[0] || r[1]; });
  }
  function save() {
    var f = M.f, p = problem();
    if (p) { A.toast(p, 5000); return; }
    var u = A.st.user || {}, toLoc = locOf(f.toLoc), toWh = f.kind === "wh" ? f.toWh : f.wh;
    var lines = chosen().map(function (x) {
      var b = x.b, full = x.u >= b.qty - 1e-6, pids = (b.pids || []).filter(function (pd) { return full || f.pid[b.key + "|" + pd]; });
      return { ik: b.ik, desc: b.desc || "", pkg: b.pkg || "", per: b.per > 1 ? b.per : 0, sku: b.sku || "", exp: b.exp || "", fromLoc: b.loc || "", toLoc: toLoc,
        qty: num(x.s.q), loose: b.per > 1 ? num(x.s.loose) : 0, cbm: Math.round((b.qty > 0 ? Math.max(b.cbm, 0) * x.u / b.qty : 0) * 1e6) / 1e6, pids: pids, newPids: EZInv.pidList(f.np[b.key] || "") };
    });
    var allNew = [];
    lines.forEach(function (l) { l.newPids.forEach(function (x) { allNew.push(x); }); if (!l.newPids.length) delete l.newPids; });
    var tq = 0, tc = 0;
    lines.forEach(function (l) { tq += l.qty + (l.per > 1 ? l.loose / l.per : 0); tc += l.cbm; });
    var data = { kind: f.kind, date: f.date || A.today(), time: nowTime(), customerId: f.cust, customerName: custName(f.cust), fromWh: f.wh, fromWhName: whName(f.wh), toWh: toWh, toWhName: whName(toWh), toLoc: toLoc,
      lines: lines, newPids: allNew, totals: { lines: lines.length, qty: Math.round(tq * 1000) / 1000, cbm: Math.round(tc * 1000) / 1000 }, notes: f.notes.trim(), status: "done",
      createdAt: Date.now(), createdByUid: u.uid, createdByName: u.name || u.email || "" };
    M.saving = true; redrawBar();
    // check the stock once more, fresh from the server, right before moving (someone may have taken goods out meanwhile)
    Promise.all(allNew.map(function (x) { return pidUsed(x).then(function (w) { if (w) throw new Error("Pallet ID " + x + " is already used on " + w + ". Give another new Pallet ID."); }); })).then(function () {
      // 8.9.240: not a shelf of that warehouse → ask first, the right shelf goes into the move
      return toLoc && window.EZLocs ? EZLocs.shelfGuard(toWh, [toLoc], { cust: f.cust, need: data.totals.cbm }) : {};
    }).then(function (map) {
      if (map[toLoc]) {
        f.toLoc = toLoc = map[toLoc]; data.toLoc = toLoc; lines.forEach(function (l) { l.toLoc = toLoc; });
        if (lines.some(function (l) { return data.fromWh === data.toWh && l.fromLoc === toLoc; })) throw new Error("The goods are on " + toLoc + " already.");
      }
      // 8.9.129: a shelf locked for another customer refuses these goods
      return toLoc && window.EZLocs && EZLocs.lockGuard ? EZLocs.lockGuard(toWh, [toLoc], f.cust) : null;
    }).then(function () {
      return EZInv.stockFor(f.cust, f.wh);
    }).then(function (fresh) {
      lines.forEach(function (l) {
        var b = fresh.filter(function (x) { return x.ik === l.ik && x.loc === l.fromLoc; })[0], q = l.qty + (l.per > 1 ? l.loose / l.per : 0);
        if (!b || b.qty < q - 1e-6) throw new Error(l.desc + " on " + (l.fromLoc || "no shelf") + ": only " + fq(b ? b.qty : 0, l.per) + " there now. Check and try again.");
      });
      // 8.9.10: also on the move's date and every day after it (a back-dated move must not leave a later Goods OUT / move short)
      return EZInv.verify(f.cust, { trs: function (l) { return l.concat([Object.assign({ id: "__new", no: "this move" }, data)]); } });
    }).then(function (ps) {
      if (ps && ps.length) throw new Error("Not possible on " + A.fmtDate(data.date) + ": " + ps.slice(0, 3).map(EZInv.problemText).join("; ") + ". Use today's date or check the notes.");
      // 8.9.15: the new shelf may hold the CBM limit at most – over it only with an emergency approval
      if (!EZInv.capGuard) return null;
      return EZInv.capGuard({ trs: function (l) { return l.concat([Object.assign({ id: "__new", no: "this move" }, data)]); }, what: "Move → " + (toLoc || whName(toWh)) + " · " + data.customerName, href: "#/mv" });
    }).then(function (oc) {
      if (oc) data.overCap = oc;
      var ref = A.S.db().collection("whtransfers").doc(), y = data.date.slice(0, 4);
      return A.S.nextNo("whcounters", "mv-" + y, "MV", y, ref, data).then(function () { return ref.id; });
    }).then(function (id) {
      if (window.EZLocs && toLoc) EZLocs.add(toWh, [toLoc], "auto");
      M.saving = false; M.f = null; M.stock = null;
      if (window.EZWh && EZWh.clearStock) EZWh.clearStock();
      A.toast("✓ Moved " + data.totals.lines + (data.totals.lines === 1 ? " item" : " items") + " → " + (data.kind === "wh" ? data.toWhName + (toLoc ? " · " + toLoc : "") : toLoc), 5000);
      location.hash = "#/mv/t/" + id;
    }, function (x) {
      M.saving = false; redrawBar();
      if (x && x.quiet) return;
      var msg = x && x.code === "permission-denied" || /permission/i.test(x && x.message || "") ? "The new Firebase rules are not published yet – tell EZ Management." : x.message;
      A.toast(msg, 7000);
    });
  }

  // ------------------------------------------------------------------ scanning

  /** a scanned code → {wh, loc, cust?, pid?} where the goods are now */
  function resolve(c) {
    var code = c.code || (window.EZScan ? EZScan.parse(c.text) : null);
    if (!code) return Promise.reject(new Error("Not a shelf or pallet code."));
    var viaNote = function (lc) {
      return EZWh.noteById(lc.note).then(function (m) {
        var it = (m.items || [])[lc.line];
        if (!it) throw new Error("This pallet's line is no longer on its note.");
        var ik = EZInv.keyOf(it), pid = lc.pid || EZWh.pidFor(m, lc.line, lc.n), loc = EZInv.palletLoc(it, pid);
        return EZInv.stockCust(m.customerId).then(function (all) {
          var b = EZInv.follow(all, ik, m.warehouse, loc, pid);
          return { cust: m.customerId, wh: b ? b.wh : m.warehouse, loc: b ? b.loc : loc, key: b ? b.key : "", pid: pid };
        });
      });
    };
    if (code.kind === "l") return viaNote(code);
    if (code.kind === "b") return Promise.resolve({ cust: code.cust, wh: code.wh, loc: code.loc, key: code.key || "", pid: code.pid || "" });
    if (code.kind === "pid") return EZWh.palletByPid(code).then(viaNote, function (x) { if (x && x.moved) return { cust: x.moved.cust, wh: x.moved.wh, loc: x.moved.loc, key: x.moved.key, pid: x.moved.pid }; throw x; });
    if (code.kind === "loc") {
      if (code.wh) return Promise.resolve({ wh: code.wh, loc: code.loc });
      return EZWh.palletByCode(code.loc).catch(function () { return null; }).then(function (pc) { if (!pc && EZWh.looksPid(code.loc)) throw new Error("Pallet " + code.loc + " is not on any Goods IN note yet."); return pc ? (pc.kind === "b" ? { cust: pc.cust, wh: pc.wh, loc: pc.loc, key: pc.key, pid: pc.pid } : viaNote(pc)) : { wh: "", loc: code.loc }; });
    }
    return Promise.reject(new Error("Scan a shelf (location) code or a pallet label."));
  }
  function scanFrom(start) {
    window.EZScan.open({ title: "Scan the shelf or the pallet to move", raw: true, onCode: function (c) {
      return resolve(c).then(function (r) {
        if (start || !M.f) { newForm(M.f ? M.f.kind : "loc"); M.fKey = M.f.kind; if (location.hash !== "#/mv/new/" + M.f.kind) location.hash = "#/mv/new/" + M.f.kind; }
        var f = M.f;
        if (r.wh) f.wh = r.wh;
        if (!f.wh) f.wh = (whList()[0] || {}).id || "";
        f.only = r.loc || "";
        if (r.cust) {
          f.cust = r.cust; f.sel = {}; f.pid = {};
          M.loading = true;
          EZInv.stockFor(f.cust, f.wh).then(function (l) {
            M.stock = l.filter(function (b) { return b.qty > 1e-9; });
            M.loading = false;
            var b = r.key ? bk(r.key) : null;
            if (b) { f.sel[b.key] = b.per > 1 ? { q: Math.floor(b.qty + 1e-6), loose: Math.round((b.qty - Math.floor(b.qty + 1e-6)) * b.per) } : { q: b.qty }; if (r.pid) f.pid[b.key + "|" + r.pid] = true; }
            A.route();
          });
          return "";
        }
        guessCust(r.loc);
        return "";
      });
    } });
  }
  function scanTo() {
    window.EZScan.open({ title: "Scan the new shelf", raw: true, onCode: function (c) {
      var code = c.code || EZScan.parse(c.text);
      if (!code || code.kind !== "loc") throw new Error("Scan a shelf (location) code.");
      if (EZWh.looksPid(code.loc)) throw new Error(code.loc + " is a Pallet ID – scan the shelf's location code.");
      var tw = M.f.kind === "wh" ? M.f.toWh : M.f.wh;
      if (window.EZLocs && EZLocs.isBar(code.loc) && EZLocs.check(code.wh || tw, code.loc)) throw new Error(code.loc + " is a product barcode, not a shelf – scan the label on the shelf.");
      if (code.wh && tw && code.wh !== tw) throw new Error("This shelf is in " + whName(code.wh) + ", not " + whName(tw) + ".");
      if (code.wh && M.f.kind === "wh" && !M.f.toWh && code.wh !== M.f.wh) M.f.toWh = code.wh;
      return EZWh.palletByCode(code.loc).catch(function () { return null; }).then(function (pc) {
        if (pc && !code.wh) throw new Error(code.loc + " is a Pallet ID – scan the shelf's location code.");
        M.f.toLoc = code.loc;
        var i = document.getElementById("mvx-toloc"); if (i) i.value = code.loc;
        A.route();
        return "";
      });
    } });
  }

  // ------------------------------------------------------------------ wiring (only inside the Move goods pages)

  function setQty(key, q, loose) {
    var b = bk(key); if (!b) return;
    q = Math.max(0, q);
    M.f.sel[key] = { q: Math.round(q * 1000) / 1000, loose: loose || 0 };
    if (units(M.f.sel[key], b) >= b.qty - 1e-6) (b.pids || []).forEach(function (p) { M.f.pid[key + "|" + p] = true; });
    markLine(key);
  }
  function fullQty(b) { return b.per > 1 ? { q: Math.floor(b.qty + 1e-6), loose: Math.round((b.qty - Math.floor(b.qty + 1e-6)) * b.per) } : { q: Math.round(b.qty * 1000) / 1000, loose: 0 }; }

  document.addEventListener("click", function (ev) {
    var t = ev.target.closest("[data-mvx]");
    if (!t || !A || !/^#\/mv\b/.test(location.hash)) return;
    var a = t.getAttribute("data-mvx"), v = t.getAttribute("data-v"), f = M.f;
    ev.preventDefault();
    if (a === "scan-start") return scanFrom(true);
    if (a === "share") { var tr = byId(t.getAttribute("data-id")); if (tr) window.open("https://wa.me/?text=" + encodeURIComponent(shareText(tr)), "_blank"); return; }
    if (a === "cancel") {
      var id = t.getAttribute("data-id");
      A.sheet('<h2>Cancel this move?</h2><p class="sub">The goods will count on the shelf / warehouse they were on before. Use this only when the move was a mistake.</p>' +
        '<div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn primary" id="mvx-cx">Cancel the move</button></div>', function (box, close) {
        box.querySelector("#mvx-cx").onclick = function () {
          var u = A.st.user || {};
          var tr = byId(id);
          // 8.9.10: the goods must still be where the move put them (not gone out / moved on from there)
          EZInv.verify(tr.customerId, { trs: function (l) { return l.filter(function (x) { return x.id !== id; }); } }).then(function (ps) {
            if (ps.length) throw new Error("Can't cancel – the goods were already used from where this move put them: " + ps.slice(0, 3).map(EZInv.problemText).join("; ") + ".");
            return A.S.db().collection("whtransfers").doc(id).update({ status: "cancelled", cancelledBy: u.name || "", cancelledByUid: u.uid, cancelledAt: Date.now() });
          }).then(function () { close(); A.toast("Move cancelled – the goods count where they were before"); }, function (x) { A.toast(x.message, 9000); });
        };
      });
      return;
    }
    if (!f) return;
    if (a === "kind") { f.kind = v; if (v === "loc") f.toWh = ""; M.fKey = v; if (location.hash !== "#/mv/new/" + v) location.hash = "#/mv/new/" + v; else A.route(); }
    else if (a === "wh") { if (f.wh !== v) { f.wh = v; f.sel = {}; f.pid = {}; f.only = ""; if (f.toWh === v) f.toWh = ""; M.stock = null; loadStock(); A.route(); } }
    else if (a === "towh") { f.toWh = v; A.route(); }
    else if (a === "only") { f.only = v; A.route(); }
    else if (a === "scan-from") scanFrom(false);
    else if (a === "scan-to") scanTo();
    else if (a === "npopen") { var npb = t.closest(".mvx-np"); if (npb) { npb.classList.add("open"); var ni = npb.querySelector("input"); if (ni) ni.focus(); } }
    else if (a === "npscan") {
      var nk = t.getAttribute("data-k");
      window.EZScan.open({ title: "Scan the new pallet ID", raw: true, onCode: function (c) {
        var txt = String(c.text || (c.code && (c.code.pid || c.code.loc)) || "").trim().toUpperCase();
        if (/^https?:/i.test(txt) || txt.indexOf("|") >= 0) txt = c.code && (c.code.pid || c.code.loc) || txt.split("|")[0].trim();
        f.np[nk] = txt;
        var inp = document.querySelector('[data-mvn="' + (window.CSS && CSS.escape ? CSS.escape(nk) : nk) + '"]'); if (inp) inp.value = txt;
        redrawBar();
        return Promise.resolve("");
      } });
    }
    else if (a === "save") save();
    else if (a === "whole") {
      var list = (M.stock || []).filter(function (b) { return b.loc === v; });
      var all = list.every(function (b) { var s = f.sel[b.key]; return s && units(s, b) >= b.qty - 1e-6; });
      list.forEach(function (b) { if (all) { delete f.sel[b.key]; (b.pids || []).forEach(function (p) { delete f.pid[b.key + "|" + p]; }); } else { f.sel[b.key] = fullQty(b); (b.pids || []).forEach(function (p) { f.pid[b.key + "|" + p] = true; }); } });
      A.route();
    } else if (a === "pid") {
      var k = t.getAttribute("data-k"), pk = k + "|" + v; f.pid[pk] = !f.pid[pk]; t.classList.toggle("on", !!f.pid[pk]);
    } else {
      var row = t.closest(".mvx-line"), key = row && row.getAttribute("data-key"), b = bk(key);
      if (!b) return;
      var s = f.sel[key] || { q: 0, loose: 0 };
      if (a === "all") {
        var full = units(s, b) >= b.qty - 1e-6, fv = fullQty(b);
        if (full) { delete f.sel[key]; (b.pids || []).forEach(function (p) { delete f.pid[key + "|" + p]; }); markLine(key); } else setQty(key, fv.q, fv.loose);
        var ls = row.querySelector("[data-mvl]"); if (ls) ls.value = f.sel[key] && f.sel[key].loose ? f.sel[key].loose : "";
        row.querySelectorAll(".mvx-pid").forEach(function (x) { x.classList.toggle("on", !!f.pid[key + "|" + x.getAttribute("data-v")]); });
      }
      else if (a === "plus") setQty(key, Math.min(num(s.q) + 1, Math.floor(b.qty + 1e-6) || b.qty), s.loose);
      else if (a === "minus") setQty(key, num(s.q) - 1, s.loose);
    }
  });
  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (!A || !M.f || !/^#\/mv\/new\b/.test(location.hash)) return;
    var f = M.f;
    if (t.id === "mvx-toloc") { f.toLoc = t.value; redrawBar(); }
    else if (t.id === "mvx-notes") f.notes = t.value;
    else if (t.id === "mvx-date") f.date = t.value;
    else if (t.id === "mvx-q") { f.q = t.value; var q = f.q.toLowerCase(); document.querySelectorAll(".mvx-line").forEach(function (r) { var b = bk(r.getAttribute("data-key")); r.hidden = !!(q && b && [b.desc, pkgName(b.pkg), (b.pids || []).join(" "), b.sku].join(" ").toLowerCase().indexOf(q) < 0); }); }
    else if (t.hasAttribute("data-mvq")) { var k = t.getAttribute("data-mvq"), s = f.sel[k] || {}; f.sel[k] = { q: t.value === "" ? 0 : num(t.value), loose: s.loose || 0 }; markLine(k); }
    else if (t.hasAttribute("data-mvn")) { f.np[t.getAttribute("data-mvn")] = t.value; redrawBar(); }
    else if (t.hasAttribute("data-mvl")) { var k2 = t.getAttribute("data-mvl"), s2 = f.sel[k2] || {}; f.sel[k2] = { q: s2.q || 0, loose: num(t.value) }; markLine(k2); }
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!A || !M.f || t.id !== "mvx-cust" || !/^#\/mv\/new\b/.test(location.hash)) return;
    if (M.f.cust !== t.value) { M.f.cust = t.value; M.f.sel = {}; M.f.pid = {}; M.f.only = M.f.only || ""; M.stock = null; loadStock(); A.route(); }
  });

  window.EZMove = { canSee: function () { return can(); } };

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      mv: function (parts) {
        A = window.EZApp;
        if (!can()) return '<div class="card empty"><b>Move goods is only for people EZ Management allows</b>EZ Management can allow you on the People page (⇄ Move goods &amp; warehouse reports).</div>';
        if (parts[1] === "t") return viewOne(parts[2]);
        if (parts[1] === "new") {
          var kind = parts[2] === "wh" ? "wh" : "loc", key = parts.slice(2).join("/");
          if (!M.f || M.fKey !== key) { M.fKey = key; newForm(kind, parts[3] ? decodeURIComponent(parts[3]) : "", parts[4] ? decodeURIComponent(parts[4]) : "", parts[5] ? decodeURIComponent(parts[5]) : ""); }
          if (M.f.kind !== kind && !parts[3]) M.f.kind = kind;
          return viewForm();
        }
        M.f = null; M.fKey = "";
        return viewHome();
      }
    },
    menu: function () {
      A = window.EZApp;
      return can() ? [{ href: "#/mv", label: "Move goods", icon: A.ICON.box || A.ICON.list, note: "Shelf → shelf · warehouse → warehouse · stock follows" }] : [];
    },
    // keep the half-filled move on screen while other data arrives
    holdRefresh: function (hash) { return /^#\/mv\/new\b/.test(hash) && !!M.f && (chosen().length > 0 || !!document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)); },
    subscribe: function (st, add) {
      A = window.EZApp;
      M.list = null; M.err = "";
      if (!can()) return;
      add(A.S.db().collection("whtransfers").orderBy("createdAt", "desc").limit(200).onSnapshot(function (s) {
        M.list = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        A.refresh();
      }, function (x) { M.list = []; M.err = /permission/i.test(x && x.message || "") ? "The new Firebase rules are not published yet – EZ Management must publish them before goods can be moved." : x.message; A.refresh(); }));
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
