/*
 * 8.10 Customer portal (owner: "customers check their own stock, inbound and outbound, and place orders").
 * What a customer's login sees instead of the staff app. All data comes from the server function `portal`, already limited to their own
 * company and to the parts ticked for this login – nothing here reads the database. A customer never changes stock.
 * Pages: #/home, #/stock, #/moves, #/move/<id>, #/orders, #/order/<id>, #/order/new/out|in, #/quotes, #/quote/<id>, #/quote/new, #/profile.
 */
(function () {
  "use strict";
  var A = null, NAV = null;
  var P = { d: null, err: "", busy: false, u: null, wh: "all", q: "", mt: "all", mq: "", f: null, qf: null, notes: {}, ph: {}, slot: {}, timer: null };
  var ST = { "new": ["Sent to us", "wait"], assigned: ["Accepted", "on"], working: ["Being prepared", "on"], picked: ["Being checked", "on"], fix: ["Being checked", "on"], checked: ["Being checked", "on"],
    approved: ["Ready", "ok"], released: ["Finished", "ok"], declined: ["Not accepted", "bad"], cancelled: ["Cancelled", "off"] };

  function e(s) { return A.esc(s); }
  // 8.9.202 corporate look: line icons (no emoji) for the customer pages
  var IC = {
    wh: '<path d="M3 21V9l9-5 9 5v12"/><path d="M7 21v-8h10v8M7 17h10"/>', out: '<path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/>',
    "in": '<path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/>', dl: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14"/>', ref: '<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 5v6h-6"/>',
    truck: '<path d="M2 6h12v10H2zM14 10h4l4 3v3h-8z"/><circle cx="6.5" cy="17.5" r="2"/><circle cx="17.5" cy="17.5" r="2"/>', pin: '<path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    doc: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/>', go: '<path d="m9 6 6 6-6 6"/>'
  };
  function ic(k) { return '<svg class="pi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[k] + "</svg>"; }
  function clock() { return new Date(P.d.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
  /** page heading: title, one line under it, buttons on the right */
  function head(t, sub, right) { return '<header class="ph"><div><h1>' + t + "</h1>" + (sub ? "<p>" + sub + "</p>" : "") + "</div>" + (right ? '<div class="ph-r">' + right + "</div>" : "") + "</header>"; }
  function sec(t, right) { return '<div class="ps"><h2>' + t + "</h2>" + (right || "") + "</div>"; }
  function all(h) { return '<a href="' + h + '">See all' + ic("go") + "</a>"; }
  /** one table: heading row + rows on a PC, compact rows on a phone. cols = [[title, class]] */
  function grid(cols, rows, cls) { return '<div class="pt ' + (cls || "") + '"><div class="pr hd" aria-hidden="true">' + cols.map(function (c) { return '<span class="' + (c[1] || "") + '">' + c[0] + "</span>"; }).join("") + "</div>" + rows.join("") + "</div>"; }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function n0(x) { return (Math.round((Number(x) || 0) * 100) / 100).toLocaleString("en-US"); }
  function pk(k) { return (A.P.PKG && A.P.PKG[k]) || k || ""; }
  function can(k) { return !!(P.d && P.d.perms[k]); }
  /** 8.9.201: CBM is shown unless it was switched off for this login */
  function vol() { return !(P.d && P.d.perms.cbm === false); }
  /** total quantity of a list: whole packages + loose pieces */
  function totQ(l) { var w = 0, p = 0; l.forEach(function (s) { if (s.per > 1) { var k = Math.floor(s.small / s.per); w += k; p += Math.round(s.small - k * s.per); } else w += Number(s.small) || 0; }); return n0(w) + (p ? " + " + n0(p) + " pcs" : ""); }
  function whName(id) { var w = ((P.d && P.d.whs) || []).filter(function (x) { return x.id === id; })[0]; return w ? w.name : id || ""; }
  /** smallest units → "24 + 9 pcs" */
  function q2(n, per) { if (!(per > 1)) return n0(n); var w = Math.floor(n / per), l = Math.round(n - w * per); return n0(w) + (l ? " + " + l + " pcs" : ""); }
  function qs(it) { return n0(it.qty) + (Number(it.loose) > 0 ? " + " + it.loose + " pcs" : ""); }
  function dt(o, plan) { var d = plan && o.planDate ? o.planDate : o.date, t = plan && o.planDate ? o.planTime : o.time; return A.fmtDate(d) + (t ? " · " + t : ""); }
  function back(h, l) { return '<a class="link back-link" href="' + h + '">← ' + l + "</a>"; }
  function call(op, d) { return A.S.callFn("portal", Object.assign({ op: op }, d || {})); }
  function openO(o) { return ["released", "declined", "cancelled"].indexOf(o.status) < 0; }
  // 8.9.228 (owner: "goods in = Goods received, goods out = Dispatched, not Sign / Finished")
  function lastTxt(o) { return o.type === "out" ? "Dispatched" : "Goods received"; }
  function chip(o) { var s = ST[o.status] || ["", ""]; return '<span class="po-st ' + s[1] + '">' + (o.status === "released" ? lastTxt(o) : s[0]) + "</span>"; }
  function days(d) { return Math.round((new Date(d + "T12:00:00") - new Date(P.d.today + "T12:00:00")) / 864e5); }
  function expChip(x) {
    if (!x) return "";
    var n = days(x);
    return '<span class="po-exp ' + (n < 0 ? "bad" : n <= 30 ? "soon" : "") + '">' + (n < 0 ? "Expired" : "Expiry") + " " + e(A.fmtDate(x)) + "</span>";
  }

  // ------------------------------------------------------------------ data

  function load(quiet) {
    if (P.busy || !P.u) return Promise.resolve();
    P.busy = true;
    var who = P.u.uid;
    return call("all").then(function (d) {
      P.busy = false;
      if (!P.u || P.u.uid !== who) return;
      P.d = d; P.err = ""; P.notes = {};
      if (!formOpen() && !document.querySelector(".scrim")) render();
      else if (P.f && /^#\/order\/new\//.test(location.hash || "")) sync();
    }, function (x) {
      P.busy = false;
      if (!P.u || P.u.uid !== who) return;
      P.err = x.noServer ? "The customer service is not ready yet. Please try again later." : x.message;
      if (!P.d || /turned off/.test(P.err)) { P.d = null; render(); } else if (!quiet) A.toast(P.err);
    });
  }
  function formOpen() { return /^#\/(order\/new\/|quote\/new)/.test(location.hash || "") || !!(document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)); }
  function start(user) {
    A = window.EZApp;
    var fresh = !P.u || P.u.uid !== user.uid;
    if (fresh) stop();
    P.u = user;
    if (fresh) {
      load();
      P.timer = setInterval(function () { if (!document.hidden) load(true); }, 5 * 60000);
    }
    render();
  }
  function stop() {
    document.documentElement.classList.remove("cust");
    clearInterval(P.timer);
    Object.assign(P, { d: null, err: "", busy: false, u: null, wh: "all", q: "", mt: "all", mq: "", f: null, qf: null, notes: {}, ph: {}, timer: null, w3: null, w3at: 0, w3b: false });
    if (window.EZ3D) EZ3D.leave();
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden && P.u && P.d && Date.now() - P.d.at > 60000) load(true); });

  // ------------------------------------------------------------------ frame

  function render() {
    if (!P.u) return;
    var main = document.getElementById("main"), top = document.getElementById("topbar"), nav = document.getElementById("nav"), d = P.d;
    var h = (location.hash || "#/home").slice(2).split("/"), pg = h[0] || "home";
    document.getElementById("demo").hidden = true;
    document.documentElement.classList.add("cust");
    top.hidden = false;
    top.innerHTML = '<img class="logo" src="img/logo.png" alt="' + e(A.C.companyName || "") + '"><div class="title"><b data-notr>' + e(d ? d.co.name : A.C.companyName || "") + "</b><span><span>Customer Portal</span>" + (d ? ' · <span data-notr>' + e(d.me.name) + "</span>" : "") + "</span></div>" +
      (d ? '<button type="button" class="po-ref" data-po="reload" aria-label="Refresh" title="Refresh">' + ic("ref") + "</button>" : "");
    if (!d) {
      nav.hidden = true;
      main.innerHTML = P.err ? '<div class="card empty"><b>' + e(P.err) + '</b><div class="btn-row" style="justify-content:center;margin-top:14px"><button class="btn primary" data-po="reload">Try again</button><button class="btn" data-act="signout">Sign out</button></div></div>'
        : '<div class="spinner" aria-label="Loading"></div>';
      return;
    }
    if (d.me.mustChangePw) { nav.hidden = true; main.innerHTML = viewPw(true); return; }
    var items = [["home", "Home", NAV.home]];
    if (can("stock")) items.push(["stock", "Stock", NAV.wh]);
    if (can("notes")) items.push(["moves", "IN / OUT", NAV.chart]);
    if (can("order")) items.push(["orders", "Orders", NAV.list]);
    if (can("quote") && !can("order")) items.push(["quotes", "Quotations", NAV.list]);
    items.push(["profile", "Profile", NAV.user]);
    var qt = can("order") ? "orders" : "quotes", on = { move: "moves", order: "orders", quote: qt, quotes: qt }[pg] || pg;
    nav.hidden = false; nav.classList.remove("many");
    nav.innerHTML = items.map(function (i) { return '<a href="#/' + i[0] + '" class="' + (on === i[0] ? "on" : "") + '"><i class="ni">' + i[2] + "</i><span>" + i[1] + "</span></a>"; }).join("");
    var html = pg === "stock" && can("stock") ? viewStock() : pg === "moves" && can("notes") ? viewMoves() : pg === "move" && can("notes") ? viewMove(h[1]) : pg === "orders" && can("order") ? viewOrders()
      : pg === "quotes" && can("quote") ? viewQuotes() : pg === "quote" && can("quote") ? (h[1] === "new" ? viewAsk() : viewQuote(h[1]))
      : pg === "order" && can("order") ? (h[1] === "new" ? viewForm(h[2] === "in" ? "in" : "out") : viewOrder(h[1])) : pg === "profile" ? viewProfile() : pg === "w3" && d3() ? '<div class="card empty" id="w3-msg"><b>3D warehouse</b><span>Opening…</span></div>' : viewHome();
    var same = P.page === location.hash, y = window.scrollY;
    main.innerHTML = html;
    window.scrollTo(0, same ? y : 0);
    P.page = location.hash;
    after();
    if (pg === "w3" && d3()) load3();
  }
  // 8.9.236 the customer's own 3D warehouse: only their goods, from the server (op "w3")
  function d3() { return can("d3") && can("loc") && can("stock") && !!window.EZ3D && P.d.stock.some(function (s) { return EZ3D.has(s.wh); }); }
  function load3() {
    if (P.w3 && P.w3at === P.d.at) { EZ3D.customer(P.w3); return; }
    if (P.w3b) return;
    P.w3b = true;
    var who = P.u.uid, at = P.d.at;
    call("w3").then(function (r) { P.w3b = false; if (!P.u || P.u.uid !== who) return; P.w3 = r; P.w3at = at; if (/^#\/w3/.test(location.hash || "")) EZ3D.customer(r); },
      function (x) { P.w3b = false; if (!P.u || P.u.uid !== who) return; var m = document.getElementById("w3-msg"); if (m) m.innerHTML = "<b>3D warehouse</b>" + e(x.message); });
  }
  function after() {
    if (P.f && document.getElementById("po-bar")) { sync(); slotBox(); loadSlots(); }
    if (window.EZ_I18N && EZ_I18N.lang === "ar") document.querySelectorAll("#main input[placeholder]").forEach(function (i) { i.placeholder = EZ_I18N.tr(i.placeholder); });
    document.querySelectorAll("img[data-po-ph]:not([src])").forEach(function (im) {
      var k = im.getAttribute("data-po-ph"), nid = im.getAttribute("data-n");
      if (P.ph[k]) { im.src = P.ph[k]; return; }
      call("photo", { id: nid, photo: k }).then(function (r) { if (r.data) { P.ph[k] = r.data; im.src = r.data; } }, function () {});
    });
  }

  // ------------------------------------------------------------------ home

  function viewHome() {
    var d = P.d, st = d.stock, op = d.orders.filter(openO), by = {}, cbm = 0, v = vol(), h, k = [];
    st.forEach(function (s) { cbm += s.cbm || 0; var b = by[s.wh] = by[s.wh] || { c: 0, l: [] }; b.c += s.cbm || 0; b.l.push(s); });
    if (can("stock")) k = [["Total quantity", totQ(st), "packages"]].concat(v ? [["Volume", n3(cbm), "CBM"]] : [], [["Items in stock", n0(st.length), "different items"], ["Warehouses", n0(Object.keys(by).length), "holding your goods"]]);
    if (can("order")) k.push(["Open orders", n0(op.length), "in progress"]);
    h = '<section class="po-hero"><div class="ph-t"><div><small>Overview</small><h1 data-notr>' + e(d.co.name) + "</h1><p>Position as of <span data-notr>" + e(A.fmtDate(d.today) + " · " + clock()) + "</span></p></div>" +
      (can("order") || can("quote") ? '<div class="po-acts' + (can("order") && can("quote") ? " a3" : "") + '">' + (can("order") ? '<a class="out" href="#/order/new/out">' + ic("out") + '<b>Order goods out</b></a><a class="in" href="#/order/new/in">' + ic("in") + "<b>Send goods to us</b></a>" : "") + (can("quote") ? '<a class="in" href="#/quote/new">' + ic("doc") + "<b>Get a quotation</b></a>" : "") + "</div>" : "") + "</div>" +
      (k.length ? '<div class="po-kpi k' + k.length + '">' + k.map(function (x) { return "<div><span>" + x[0] + "</span><b data-notr>" + x[1] + "</b><small>" + x[2] + "</small></div>"; }).join("") + "</div>" : "") + "</section>";
    if (d3()) h += '<a class="po-3d" href="#/w3"><b>3D</b><span><strong>See your goods in 3D</strong><small>Walk through the warehouse and find your shelves</small></span>' + ic("go") + "</a>";
    h += '<div class="po-cols"><div>';
    if (can("stock")) {
      var ws = Object.keys(by);
      h += sec("Stock by warehouse", all("#/stock")) + (ws.length ? '<div class="po-whs">' + ws.map(function (w) {
        var p = cbm > 0 ? Math.round(by[w].c / cbm * 100) : 0;
        return '<button type="button" data-po="wh-go" data-v="' + e(w) + '">' + ic("wh") + "<span><b data-notr>" + e(whName(w)) + "</b><small>" + A.plural(by[w].l.length, "item") + "</small></span><strong data-notr>" + totQ(by[w].l) + (v ? "<small>" + n3(by[w].c) + " CBM</small>" : "") + '</strong>' + (v ? '<i class="bar"><i style="width:' + Math.max(2, p) + '%"></i></i>' : "") + "</button>";
      }).join("") + "</div>" : empty("No goods in stock now"));
    }
    if (can("notes")) h += sec("Latest IN and OUT", all("#/moves")) + (d.notes.length ? noteGrid(d.notes.slice(0, 6)) : empty("Nothing yet"));
    h += "</div><div>";
    if (can("order")) h += sec("Open orders", all("#/orders")) + (op.length ? op.slice(0, 5).map(orderRow).join("") : empty("No open orders"));
    if (can("quote")) { var qo = qs1().filter(function (x) { return QDONE.indexOf(x.st) < 0; }); if (qo.length) h += sec("Quotations", all("#/quotes")) + qo.slice(0, 4).map(quoteRow).join(""); }
    if (can("stock") && can("expiry")) {
      var ex = st.filter(function (s) { return s.exp && days(s.exp) <= 30; });
      if (ex.length) h += sec("Expired or expiring within 30 days") + '<div class="card flush list">' + ex.slice(0, 8).map(function (s) {
        return '<div class="item"><div class="grow"><b data-notr>' + e(s.desc) + '</b><div class="po-sub"><span data-notr>' + e(whName(s.wh)) + "</span>" + expChip(s.exp) + '</div></div><b data-notr>' + q2(s.small, s.per) + "</b></div>";
      }).join("") + "</div>";
    }
    return h + "</div></div>";
  }
  function empty(t) { return '<div class="po-empty">' + t + "</div>"; }
  // ------------------------------------------------------------------ stock

  function match(s, q) { q = String(q || "").toLowerCase().trim(); if (!q) return true; var t = [s.desc, s.sku, whName(s.wh)].join(" ").toLowerCase(); return q.split(/\s+/).every(function (w) { return t.indexOf(w) >= 0; }); }
  function whChips(act, cur, all) {
    var has = {}; P.d.stock.forEach(function (s) { has[s.wh] = 1; });
    var l = P.d.whs.filter(function (w) { return has[w.id]; });
    if (l.length < 2 && all) return "";
    return '<div class="chips po-chips">' + (all ? '<button type="button" class="chip' + (cur === "all" ? " on" : "") + '" data-po="' + act + '" data-v="all">All warehouses</button>' : "") +
      l.map(function (w) { return '<button type="button" class="chip' + (cur === w.id ? " on" : "") + '" data-notr data-po="' + act + '" data-v="' + e(w.id) + '">' + e(w.name) + "</button>"; }).join("") + "</div>";
  }
  function stockList() { return P.d.stock.filter(function (s) { return (P.wh === "all" || s.wh === P.wh) && match(s, P.q); }); }
  function stockCards() {
    var l = stockList(), ex = can("expiry"), lc = can("loc"), v = vol(), h = "";
    if (!l.length) return empty(P.d.stock.length ? "Nothing found" : "No goods in stock now");
    l = l.slice().sort(function (a, b) { return whName(a.wh).localeCompare(whName(b.wh)) || a.desc.localeCompare(b.desc) || (a.exp || "9").localeCompare(b.exp || "9"); });
    var cols = [["Item", "a"], ["Package"], ["In store since"]].concat(ex ? [["Expiry"]] : [], lc ? [["Location"]] : [], [["Quantity", "r"]], v ? [["CBM", "r c"]] : []);
    P.d.whs.forEach(function (w) {
      var t = l.filter(function (x) { return x.wh === w.id; });
      if (!t.length) return;
      h += '<div class="po-wt"><b data-notr>' + ic("wh") + e(w.name) + "</b><span>" + A.plural(t.length, "item") + " · " + totQ(t) + " Qty" + (v ? " · " + n3(A.sum(t, function (x) { return x.cbm; })) + " CBM" : "") + "</span></div>" + grid(cols, t.map(function (s) {
        return '<div class="pr po-it"><span class="a"><b data-notr>' + e(s.desc) + "</b>" + (s.sku ? "<small data-notr>" + e(s.sku) + "</small>" : "") + "</span><span>" + e(pk(s.pkg)) + (s.per > 1 ? " × " + s.per : "") + '</span><span class="' + (s.first ? "" : "nil") + '">' + (s.first ? '<i class="lb">Since</i> ' + e(A.fmtDate(s.first)) : "—") + "</span>" +
          (ex ? "<span" + (s.exp ? "" : ' class="nil"') + ">" + (expChip(s.exp) || "—") + "</span>" : "") + (lc ? '<span data-notr class="' + ((s.locs || []).length ? "" : "nil") + '">' + e((s.locs || []).join(", ") || "—") + "</span>" : "") +
          '<span class="r q"><b data-notr>' + q2(s.small, s.per) + "</b>" + (s.held > 0 ? "<em>" + q2(s.held, s.per) + " in open orders</em>" : "") + "</span>" + (v ? '<span class="r c" data-notr>' + n3(s.cbm) + '<i class="lb"> CBM</i></span>' : "") + "</div>";
      }), "n" + cols.length + (v ? " v" : ""));
    });
    return h;
  }
  function viewStock() {
    return head("Stock", '<span>Your goods in our warehouses now</span> · <span>updated</span> <span data-notr>' + e(clock()) + "</span>", '' + (d3() ? '<a class="btn small" href="#/w3//st">' + ic("wh") + "<span>3D view</span></a>" : "") + '<button class="btn small" data-po="st-pdf">' + ic("dl") + 'PDF</button><button class="btn small" data-po="st-xls">' + ic("dl") + "Excel</button>" + (can("order") && P.d.stock.length ? '<a class="btn small primary" href="#/order/new/out">' + ic("out") + "Order goods out</a>" : "")) +
      '<div class="po-tools"><input type="search" class="po-search" id="po-q" placeholder="Search item or code" value="' + e(P.q) + '">' + whChips("wh", P.wh, true) + '</div><div id="po-list">' + stockCards() + "</div>";
  }
  function stockFile(kind) {
    var l = stockList(), ex = can("expiry"), lc = can("loc"), t = A.today(), name = "Stock " + P.d.co.name + " " + t;
    if (!l.length) { A.toast("Nothing to save"); return; }
    if (kind === "xls") {
      var head = ["Warehouse", "Item", "Item code", "Package", "Pieces in each", "Quantity", "Loose pieces"].concat(vol() ? ["CBM"] : [], ["In since"], ex ? ["Expiry"] : [], lc ? ["Location"] : []);
      var sw = 0, sl = 0; l.forEach(function (s) { var k = s.per > 1 ? Math.floor(s.small / s.per) : s.small; sw += k; if (s.per > 1) sl += s.small - k * s.per; });
      A.saveFile(window.EZBackup.xlsx([{ name: "Stock", rows: [head].concat(l.map(function (s) {
        var per = s.per > 1 ? s.per : 0, w = per ? Math.floor(s.small / per) : s.small;
        return [whName(s.wh), s.desc, s.sku, pk(s.pkg), per || "", w, per ? s.small - w * per : ""].concat(vol() ? [s.cbm] : [], [s.first], ex ? [s.exp] : [], lc ? [(s.locs || []).join(", ")] : []);
      }), [["Total", "", "", "", "", sw, sl || ""].concat(vol() ? [Math.round(A.sum(l, function (s) { return s.cbm; }) * 1000) / 1000] : [], [""], ex ? [""] : [], lc ? [""] : [])]) }]), name + ".xlsx");
      return;
    }
    // 8.9.201 (owner): the same corporate stock statement as ours (EZPdf.buildStock)
    var co = Object.assign({ id: "me" }, P.d.co), rows = l.slice().sort(function (a, b) { return whName(a.wh).localeCompare(whName(b.wh)) || a.desc.localeCompare(b.desc) || (a.exp || "9").localeCompare(b.exp || "9"); }).map(function (s) {
      return { cust: "me", custName: co.name, wh: s.wh, desc: s.desc, sku: s.sku, pkg: s.pkg, per: s.per, exp: ex ? s.exp : "", first: s.first, small: s.small, qty: s.per > 1 ? s.small / s.per : s.small, cbm: s.cbm || 0, loc: lc ? (s.locs || []).join("\n") : "" };
    }), whs = P.d.whs.map(function (w) { var r = rows.filter(function (b) { return b.wh === w.id; }); return { name: w.name, custs: { me: 1 }, items: r.length, qty: 0, cbm: A.sum(r, function (b) { return b.cbm; }) }; }).filter(function (w) { return w.items; });
    var doc = A.P.buildStock({ custs: [{ cust: "me", name: co.name, list: rows }], list: rows, sums: { custs: [], whs: whs } }, A.C,
      { online: true, noLoc: !lc, by: A.C.companyName || "", today: t, pkgName: pk, whName: whName, vol: vol() ? "cbm" : "none", codes: { sku: rows.some(function (b) { return b.sku; }) }, custInfo: function () { return co; }, sumQ: totQ, fq: function (q, per) { return q2(per > 1 ? Math.round(q * per) : q, per); } });
    A.saveFile(doc.output("blob"), name + ".pdf");
  }

  // ------------------------------------------------------------------ IN / OUT notes

  function noteRow(m) {
    return '<a class="pr po-mv ' + m.type + '" href="#/move/' + e(m.id) + '"><span class="t"><i class="po-io">' + (m.type === "in" ? "IN" : "OUT") + '</i></span><span class="a"><b data-notr>' + e(m.no) + "</b>" + (m.dmg ? '<small class="bad">' + m.dmg + " damaged</small>" : "") + (m.wait ? "<small><em>being checked</em></small>" : "") + "</span><span>" + e(A.fmtDate(m.date)) + "</span><span data-notr>" + e(whName(m.wh)) + '</span><span class="r q"><b data-notr>' + n0(m.qty) + (m.loose ? " + " + m.loose + " pcs" : "") + "</b></span>" + (vol() ? '<span class="r c" data-notr>' + n3(m.cbm) + '<i class="lb"> CBM</i></span>' : "") + "</a>";
  }
  function noteGrid(l) { return grid([["Type", "t"], ["Note number", "a"], ["Date"], ["Warehouse"], ["Quantity", "r"]].concat(vol() ? [["CBM", "r c"]] : []), l.map(noteRow), "mv" + (vol() ? " v" : "")); }
  function mvList() {
    var q = P.mq.toLowerCase().trim();
    return P.d.notes.filter(function (m) { return (P.mt === "all" || m.type === P.mt) && (P.wh === "all" || m.wh === P.wh) && (!q || (m.no + " " + m.date + " " + A.fmtDate(m.date)).toLowerCase().indexOf(q) >= 0); });
  }
  function mvCards() {
    var l = mvList(), by = {}, ks = [];
    if (!l.length) return empty("Nothing found");
    l.forEach(function (m) { var k = m.date.slice(0, 7); if (!by[k]) { by[k] = []; ks.push(k); } by[k].push(m); });
    return ks.map(function (k) { return '<div class="po-wt"><b>' + e(A.monthLabel(k)) + "</b></div>" + noteGrid(by[k]); }).join("");
  }
  function viewMoves() {
    return head("IN / OUT", "Goods we received from you and goods that left.") + '<div class="po-tools"><input type="search" class="po-search" id="po-mq" placeholder="Search note number or date" value="' + e(P.mq) + '"><div class="chips po-chips">' + [["all", "All"], ["in", "IN"], ["out", "OUT"]].map(function (x) { return '<button type="button" class="chip' + (P.mt === x[0] ? " on" : "") + '" data-po="mt" data-v="' + x[0] + '">' + x[1] + "</button>"; }).join("") + '</div></div><div id="po-list">' + mvCards() + "</div>";
  }
  function viewMove(id) {
    var m = P.notes[id];
    if (!m) {
      call("note", { id: id }).then(function (r) { P.notes[id] = r; if ((location.hash || "") === "#/move/" + id) render(); }, function (x) { if ((location.hash || "") === "#/move/" + id) document.getElementById("main").innerHTML = back("#/moves", "IN / OUT") + '<div class="card empty"><b>' + e(x.message) + "</b></div>"; });
      return back("#/moves", "IN / OUT") + '<div class="spinner" aria-label="Loading"></div>';
    }
    var kv = function (k, v) { return v ? "<div><span>" + k + "</span><b data-notr>" + e(v) + "</b></div>" : ""; }, ex = m.items.some(function (i) { return i.exp; }), lc = m.items.some(function (i) { return i.loc; });
    return back("#/moves", "IN / OUT") + '<div class="spread"><h1 data-notr>' + e(m.no) + '</h1><span class="po-io big ' + m.type + '">' + (m.type === "in" ? "IN" : "OUT") + "</span></div>" +
      (m.wait ? '<div class="banner info">We are still checking this note. The quantities can change until it is finished.</div>' : "") +
      '<div class="card"><div class="kv">' + kv("Date", A.fmtDate(m.date) + (m.time ? " · " + m.time : "")) + kv("Warehouse", whName(m.wh)) + kv("Quantity", n0(m.qty) + (m.loose ? " + " + m.loose + " pcs" : "")) + (vol() ? kv("CBM", n3(m.cbm)) : "") + kv("Your reference", m.ref) + kv("Vehicle", m.vehicle) + kv("Container", m.container) + kv("Driver", m.driver) + kv(m.type === "in" ? "Delivered by" : "Received by", m.receiver) + "</div></div>" +
      '<div class="card flush table-wrap" style="margin-top:12px"><table><thead><tr><th>Item</th><th>Package</th><th class="r">Quantity</th>' + (vol() ? '<th class="r">CBM</th>' : "") + (ex ? "<th>Expiry</th>" : "") + (lc ? "<th>Location</th>" : "") + "</tr></thead><tbody>" + m.items.map(function (i) {
        return '<tr><td data-notr style="white-space:normal;min-width:130px"><b>' + e(i.desc) + "</b>" + (i.sku ? '<div class="sub" style="margin:0">' + e(i.sku) + "</div>" : "") + (i.dmg ? '<div class="po-exp bad">' + (i.dmgQty || "") + " damaged " + e(i.dmgType) + "</div>" : "") + "</td><td>" + e(pk(i.pkg)) + (i.per > 1 ? " × " + i.per : "") + '</td><td class="r"><b>' + qs(i) + '</b></td>' + (vol() ? '<td class="r">' + n3(i.cbm) + "</td>" : "") +
          (ex ? "<td>" + (i.exp ? e(A.fmtDate(i.exp)) : "—") + "</td>" : "") + (lc ? "<td data-notr>" + e(i.loc || "—") + "</td>" : "") + "</tr>";
      }).join("") + "</tbody></table></div>" +
      (m.photos.length ? sec("Photos") + '<div class="wh-photos view">' + m.photos.map(function (p) { return '<div class="wh-ph"><img alt="Photo" data-n="' + e(m.id) + '" data-po-ph="' + e(p) + '" data-po="photo" style="cursor:zoom-in"></div>'; }).join("") + "</div>" : "") +
      '<div class="btn-row" style="margin-top:14px"><button class="btn primary" data-po="mv-pdf" data-v="' + e(m.id) + '">' + ic("dl") + "PDF</button></div>";
  }
  function notePdf(m) {
    var c = P.d.co, t = { qty: 0, loose: 0, cbm: 0, sqm: 0, lines: m.items.length, dmgQty: m.dmg };
    m.items.forEach(function (i) { t.qty += i.qty; t.loose += i.loose; t.cbm += i.cbm || 0; });
    var doc = A.P.buildWhNote({ noCbm: !vol(), type: m.type, no: m.no, date: m.date, time: m.time, warehouse: m.wh, warehouseName: whName(m.wh), customerName: c.name, customerPhone: c.phone, customerRef: m.ref, vehicleNo: m.vehicle, containerNo: m.container, driverName: m.driver, driverLabel: m.driver,
      jobNo: m.jobNo, notes: "", items: m.items, totals: t, createdBy: "", staffSig: "", otherName: m.receiver, otherSig: m.sig, hasDamage: m.dmg > 0 }, A.C, [], null);
    A.saveFile(doc.output("blob"), m.no + ".pdf");
  }

  // ------------------------------------------------------------------ orders

  function orderRow(o) {
    var it = o.job || o.items || [];
    return '<a class="card po-or ' + o.type + '" href="#/order/' + e(o.id) + '">' + ic(o.type) + '<div><div class="spread"><b data-notr>' + e(o.no) + "</b>" + chip(o) + "</div><p><span>" + (o.type === "out" ? "Goods out" : "Goods to us") + '</span> · <span data-notr>' + e(whName(o.wh)) + "</span> · " + e(dt(o, true)) + "</p><small data-notr>" +
      e(it.slice(0, 3).map(function (i) { return qs(i) + " × " + i.desc; }).join(" · ")) + (it.length > 3 ? " +" + (it.length - 3) : "") + "</small></div></a>";
  }
  function viewOrders() {
    var op = P.d.orders.filter(openO), dn = P.d.orders.filter(function (o) { return !openO(o); });
    return head("Orders", "", '<a class="btn small primary" href="#/order/new/out">' + ic("out") + 'Order goods out</a><a class="btn small" href="#/order/new/in">' + ic("in") + "Send goods to us</a>" + (can("quote") ? '<a class="btn small" href="#/quotes">' + ic("doc") + "Quotations</a>" : "")) +
      (op.length ? sec("Open") + op.map(orderRow).join("") : "") + (dn.length ? sec("Finished") + dn.map(orderRow).join("") : "") +
      (!P.d.orders.length ? empty("No orders yet") : "");
  }
  function estCbm(o) { return A.sum(o.job || o.items || [], function (i) { return Number(i.cbm) || 0; }); }
  function viewOrder(id) {
    var o = P.d.orders.filter(function (x) { return x.id === id; })[0];
    if (!o) return back("#/orders", "Orders") + '<div class="card empty"><b>Order not found</b></div>';
    var at = { "new": 0, assigned: 1, working: 2, picked: 3, fix: 3, checked: 3, approved: 4, released: 5 }[o.status], names = ["Sent", "Accepted", "Preparing", "Checking", "Ready", lastTxt(o)];
    var kv = function (k, v) { return v ? "<div><span>" + k + "</span><b data-notr>" + e(v) + "</b></div>" : ""; };
    var ch = o.job && JSON.stringify(o.job.map(function (i) { return [i.ik, i.qty, i.loose]; })) !== JSON.stringify(o.items.map(function (i) { return [i.ik, i.qty, i.loose]; }));
    return back("#/orders", "Orders") + '<div class="spread"><h1 data-notr>' + e(o.no) + "</h1>" + chip(o) + "</div>" +
      (at === undefined ? '<div class="banner bad">' + (o.status === "declined" ? "We could not accept this order" : "Cancelled") + (o.reason ? ': <span data-notr>' + e(o.reason) + "</span>" : "") + "</div>"
        : '<div class="po-steps">' + names.map(function (n, i) { return '<div class="' + (i < at || at === 5 ? "done" : i === at ? "on" : "") + '"><i>' + (i < at || at === 5 ? "✓" : i + 1) + "</i><span>" + n + "</span></div>"; }).join("") + "</div>") +
      (o.req && o.status === "new" ? '<div class="banner warn"><b>Time request – not confirmed yet.</b> <span>Another customer has this time. We will confirm it or give you another time.</span></div>' : "") +
      (o.planDate && (o.planDate !== o.date || o.planTime !== o.time) && openO(o) ? '<div class="banner warn">New date and time from us: <b>' + e(dt(o, true)) + "</b></div>" : "") +
      '<div class="card"><div class="kv">' + kv("Type", o.type === "out" ? "Goods out" : "Goods to us") + (o.goods ? "<div><span>Kind of goods</span><b>" + KIND[o.goods] + "</b></div>" : "") + kv("Warehouse", whName(o.wh)) + kv("Date and time", dt(o, true)) + kv("How", o.how === "deliver" ? (o.type === "out" ? "Deliver to us" : "Please collect from us") : o.type === "out" ? "We collect" : "We bring them") + kv("Address", o.address) + kv("Person", o.person) + kv("Phone", o.phone) + kv("Vehicle", o.vehicle) + kv("Your reference", o.ref) + kv("Note", o.note) + kv("Ordered by", o.byName) + kv("Received by", o.relName) + "</div></div>" +
      ((o.sup || []).length ? sec("Your warehouse supervisor") + '<div class="card stack">' + o.sup.map(function (s) {
        var t = String(s.phone || "").replace(/[^\d+]/g, ""), wa = t.replace(/\D/g, ""); if (wa.length === 8) wa = "965" + wa;
        return '<div class="po-sup"><b data-notr>' + e(s.name) + "</b>" + (s.phone ? '<a href="tel:' + e(t) + '" data-notr dir="ltr">' + e(s.phone) + "</a>" : "") + (s.email ? '<a href="mailto:' + e(s.email) + '" data-notr dir="ltr">' + e(s.email) + "</a>" : "") +
          (t ? '<div class="row"><a class="btn small" href="tel:' + e(t) + '">Call</a><a class="btn small" href="https://wa.me/' + e(wa) + '" target="_blank" rel="noopener">WhatsApp</a></div>' : "") + "</div>";
      }).join("") + "</div>" : "") +
      ((o.files || []).length || (o.type === "in" && o.items.length) ? sec("Packing list") + '<div class="card stack">' + (o.type === "in" && o.items.length ? '<button type="button" class="btn small" data-po="p-pdf" data-v="' + e(o.id) + '">' + ic("dl") + "Packing list (PDF)</button>" : "") + (o.files || []).map(function (x) { return '<div class="spread"><span data-notr style="overflow-wrap:anywhere">' + e(x.name) + '</span><button type="button" class="btn small" data-po="p-open" data-v="' + e(x.id) + '">Open</button></div>'; }).join("") + "</div>" : "") +
      (o.items.length ? sec("Items") : "") + (ch ? '<div class="banner warn">Our office changed the quantities.</div>' : "") + '<div class="card flush list"' + (o.items.length ? "" : " hidden") + ">" + o.items.map(function (i) {
        var j = o.job ? o.job.filter(function (x) { return i.ik ? x.ik === i.ik : (x.sku || "") === (i.sku || "") && (x.code || "") === (i.code || "") && x.desc === i.desc && x.pkg === i.pkg; })[0] : i, df = !j || j.qty !== i.qty || (j.loose || 0) !== (i.loose || 0);
        return '<div class="item"><div class="grow"><b data-notr>' + e(i.desc) + '</b><div class="po-sub">' + (i.sku || i.code ? "<span data-notr>" + e(i.sku || i.code) + "</span>" : "") + "<span>" + e(pk(i.pkg)) + (i.per > 1 ? " × " + i.per : "") + "</span>" + (can("expiry") ? expChip(i.exp) : "") + '</div></div><div class="po-q"><b>' + (df ? "<s>" + qs(i) + "</s> " : "") + (j ? qs(j) : "0") + "</b></div></div>";
      }).join("") + "</div>" + (o.type === "in" && openO(o) ? '<div class="banner info" style="margin-top:10px">' + (vol() && estCbm(o) > 0 ? "<span>Estimated volume</span> <b data-notr>" + n3(estCbm(o)) + " CBM</b>. " : "") + "<span>The final volume is confirmed after we receive and check the goods.</span></div>" : "") + (o.moveId && can("notes") ? '<a class="btn block" style="margin-top:12px" href="#/move/' + e(o.moveId) + '">' + ic("doc") + 'Goods note <span data-notr>' + e(o.moveNo || "") + "</span></a>" : "") +
      (o.status === "new" ? '<button class="btn block" style="margin-top:12px" data-po="cancel" data-v="' + e(o.id) + '">Cancel this order</button>' : openO(o) ? '<p class="sub">To change this order, please call us.</p>' : "");
  }

  // ---- the order form

  function rid() { var a = new Uint8Array(20), c = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789", s = ""; crypto.getRandomValues(a); for (var i = 0; i < 20; i++) s += c.charAt(a[i] % c.length); return s; }
  /** 8.9.203 the customer's own item codes (empty until our item list has some) */
  function items() { return (P.d && P.d.items) || []; }
  function newForm(type) {
    var has = {}; P.d.stock.forEach(function (s) { has[s.wh] = 1; });
    var l = type === "out" ? P.d.whs.filter(function (w) { return has[w.id]; }) : P.d.whs;
    return { key: rid(), type: type, wh: P.wh !== "all" && l.some(function (w) { return w.id === P.wh; }) ? P.wh : l.length === 1 ? l[0].id : "", sel: {}, rows: type === "in" && items().length ? [] : [{ code: "", desc: "", pkg: "pallet", qty: "", cbm: "" }], q: "", files: [], v: { how: "collect", person: P.d.me.name, phone: P.d.me.phone } };
  }
  function pickRows() {
    var f = P.f, l = P.d.stock.filter(function (s) { return s.wh === f.wh && (f.sel[s.ik] || match(s, f.q)); });
    if (!f.wh) return '<p class="sub">Choose the warehouse first.</p>';
    if (!l.length) return '<div class="card empty"><b>Nothing found</b></div>';
    return '<div class="card flush list">' + l.map(function (s) {
      var c = f.sel[s.ik] || {}, no = s.dead || !(s.avail > 0);
      return '<div class="item po-pick' + (c.qty || c.loose ? " on" : "") + (no ? " no" : "") + '" data-ik="' + e(s.ik) + '"><div class="grow"><b data-notr>' + e(s.desc) + '</b><div class="po-sub">' + (s.sku ? "<span data-notr>" + e(s.sku) + "</span>" : "") + "<span>" + e(pk(s.pkg)) + (s.per > 1 ? " × " + s.per : "") + "</span>" + expChip(s.exp) + '</div><div class="po-av">' +
        (s.dead ? "Expired – please call us" : "<b>" + q2(s.avail, s.per) + "</b> <span>available</span>" + (s.held > 0 ? " · " + q2(s.held, s.per) + " in open orders" : "")) + "</div></div>" +
        (no ? "" : '<div class="po-step"><button type="button" data-po="dec" aria-label="Less">−</button><input type="number" inputmode="numeric" min="0" step="1" data-pq="qty" value="' + e(c.qty || "") + '" placeholder="0" aria-label="Quantity"><button type="button" data-po="inc" aria-label="More">+</button>' +
          (s.per > 1 ? '<label>+ <input type="number" inputmode="numeric" min="0" step="1" data-pq="loose" value="' + e(c.loose || "") + '" placeholder="0" aria-label="Loose pieces"> pcs</label>' : "") + '<button type="button" class="all" data-po="alls">All</button></div>') + "</div>";
    }).join("") + "</div>";
  }
  /** 8.9.203 "Send goods to us": choose the item code, type only how many – we have the size */
  function codeRows() {
    var f = P.f, v = vol(), q = String(f.q || "").toLowerCase().trim().split(/\s+/), l = items().filter(function (x) { var t = (x.code + " " + x.name).toLowerCase(); return f.sel[x.id] || q.every(function (w) { return t.indexOf(w) >= 0; }); }), n = l.length;
    if (!n) return empty("Nothing found");
    l = l.filter(function (x) { return f.sel[x.id]; }).concat(l.filter(function (x) { return !f.sel[x.id]; }).slice(0, 40));
    return '<div class="card flush list">' + l.map(function (x) {
      var c = f.sel[x.id] || {};
      return '<div class="item po-pick' + (c.qty ? " on" : "") + '" data-ik="' + e(x.id) + '"><div class="grow"><b data-notr>' + e(x.name) + '</b><div class="po-sub"><span data-notr>' + e(x.code) + "</span><span>" + e(pk(x.pkg)) + (x.per > 1 ? " × " + x.per : "") + "</span>" + (v && x.ea ? "<span data-notr>" + n3(x.ea) + " CBM</span>" : "") + '</div></div><div class="po-step"><button type="button" data-po="dec" aria-label="Less">−</button><input type="number" inputmode="numeric" min="0" step="1" data-pq="qty" value="' + e(c.qty || "") + '" placeholder="0" aria-label="Quantity"><button type="button" data-po="inc" aria-label="More">+</button>' +
        (v && !x.sized ? '<input class="cb" type="number" inputmode="decimal" min="0" step="0.001" data-pq="cbm" value="' + e(c.cbm || "") + '" placeholder="CBM (optional)" aria-label="CBM">' : "") + "</div></div>";
    }).join("") + "</div>" + (n > l.length ? '<p class="sub">Type in the search box to see more items.</p>' : "");
  }
  /** 8.9.204 (owner): item code first (if they have one), then the description. A code of our item list fills in the rest by itself. */
  function codeOf(r) { var c = String(r.code || "").trim().toLowerCase(); return c ? items().filter(function (x) { return x.code.toLowerCase() === c; })[0] : null; }
  function inRows() {
    var cd = P.d.codes, v = vol();
    return (cd && items().length ? '<datalist id="po-codes" data-notr>' + items().slice(0, 500).map(function (x) { return '<option value="' + e(x.code) + '">' + e(x.name) + "</option>"; }).join("") + "</datalist>" : "") + P.f.rows.map(function (r, i) {
      var x = codeOf(r); if (x) { r.desc = x.name; r.pkg = x.pkg; r.auto = true; }
      return '<div class="po-inr' + (cd ? " cd" : "") + (v ? "" : " nov") + '" data-r="' + i + '">' + (cd ? '<input class="ic" data-ri="code" maxlength="40" autocomplete="off"' + (items().length ? ' list="po-codes"' : "") + ' placeholder="Item code (if you have)" value="' + e(r.code || "") + '" aria-label="Item code">' : "") + '<input class="id" data-ri="desc" maxlength="150" placeholder="Description" value="' + e(r.desc) + '" aria-label="Description"' + (x ? " readonly" : "") + '><select data-nosearch data-ri="pkg" aria-label="Package"' + (x ? " disabled" : "") + ">" + Object.keys(A.P.PKG).filter(function (k) { return k !== "pq"; }).map(function (k) { return '<option value="' + k + '"' + (r.pkg === k ? " selected" : "") + ">" + e(A.P.PKG[k]) + "</option>"; }).join("") + "</select>" +
        '<input data-ri="qty" type="number" inputmode="numeric" min="1" placeholder="Quantity" value="' + e(r.qty) + '" aria-label="Quantity">' + (v ? '<input data-ri="cbm" type="number" inputmode="decimal" min="0" step="0.001" placeholder="CBM (optional)" value="' + e(x && x.sized ? "" : r.cbm) + '" aria-label="CBM"' + (x && x.sized ? " disabled" : "") + ">" : "") + (P.f.rows.length > 1 || items().length ? '<button type="button" class="link" data-po="r-del" data-v="' + i + '">Remove</button>' : "") + "</div>";
    }).join("");
  }
  /** 8.9.203 (owner): our packing list format, or the customer's own photo / PDF / Excel */
  function packBox() {
    var f = P.f;
    return '<div class="card stack po-pack"><div><b>Packing list</b><p class="sub" style="margin:2px 0 0">Fill our Excel format and upload it: the items fill in by themselves. Or send your own list.</p></div><div class="row">' +
      '<button type="button" class="btn small" data-po="p-xls">' + ic("dl") + 'Our Excel format</button><label class="btn small">' + ic("doc") + 'Upload Excel, PDF or photo<input type="file" data-pfile accept="image/*,.pdf,.xlsx,.xls,.csv,.docx,.doc" multiple hidden></label><label class="btn small">' + A.ICON.camera + 'Take photo<input type="file" data-pfile accept="image/*" capture="environment" hidden></label></div>' +
      (f.files.length ? '<div class="list">' + f.files.map(function (x, i) { return '<div class="item"><div class="grow"><b data-notr style="overflow-wrap:anywhere">' + e(x.name) + '</b><div class="po-sub"><span>' + (x.id ? "Attached" : "Uploading…") + "</span></div></div>" + (x.id ? '<button type="button" class="link" data-po="p-del" data-v="' + i + '">Remove</button>' : "") + "</div>"; }).join("") + "</div>" : "") +
      (f.pmsg ? '<div class="banner ' + (f.pbad ? "warn" : "ok") + '">' + e(f.pmsg) + "</div>" : "") + "</div>";
  }
  function packXls() {
    var v = vol(), l = items(), C = ["Item code", "Description", "Package", "Quantity"].concat(v ? ["Total CBM (optional)"] : []), pad = v ? [""] : [];
    var rows = [C].concat(l.map(function (x) { return [x.code, x.name, pk(x.pkg), ""].concat(pad); }));
    for (var i = 0; i < 40; i++) rows.push(["", "", "", ""].concat(pad));
    A.saveFile(window.EZBackup.xlsx([{ name: "Packing list", rows: rows, sub: "Type the quantity of what you send. New items: write them in the empty lines" }, { name: "Packages", rows: [["Package names you can use"]].concat(Object.keys(A.P.PKG).filter(function (k) { return k !== "pq"; }).map(function (k) { return [A.P.PKG[k]]; })) }]), "EZ Storage packing list.xlsx");
  }
  function pkgKey(t) {
    var s = String(t || "").toLowerCase().trim(), K = A.P.PKG, hit = Object.keys(K).filter(function (k) { return k !== "pq" && K[k].toLowerCase() === s; })[0];
    return hit || (/pallet|plt/.test(s) ? "pallet" : /crate/.test(s) ? "crate" : /cart|ctn/.test(s) ? "cm" : /box/.test(s) ? "box" : /pc|piece|unit|each|nos/.test(s) ? "pcs" : "other");
  }
  /** rows of an Excel / CSV / Word list → the form; the customer checks them before sending */
  function useRows(rows, file) {
    var f = P.f, g = window.EZSheet.guess(rows), n = 0, left = 0, tot = 0;
    if (g.at < 0 || g.map.desc === undefined || g.map.qty === undefined) return false;
    var hd = rows[g.at], code = -1, num = function (x) { var t = String(x === undefined ? "" : x).replace(/,/g, "").trim(); return t && !isNaN(t) ? Number(t) : NaN; };
    hd.forEach(function (h, i) { if (code < 0 && i !== g.map.qty && /code|sku|barcode|part\s*n|item\s*(no|#)/i.test(h)) code = i; });
    if (code === g.map.desc) hd.forEach(function (h, i) { if (i !== code && /desc|name|goods|commodity|material/i.test(h)) g.map.desc = i; });
    var by = {}; items().forEach(function (x) { by["c" + x.code.toLowerCase()] = x; });
    items().forEach(function (x) { if (!by["n" + x.name.toLowerCase()]) by["n" + x.name.toLowerCase()] = x; });
    var add = [], sel = {};
    rows.slice(g.at + 1).forEach(function (r) {
      var ds = String(r[g.map.desc] || "").trim(), cd = code >= 0 ? String(r[code] || "").trim() : "", raw = String(r[g.map.qty] === undefined ? "" : r[g.map.qty]).trim(), q = num(raw);
      if (!ds && !cd || /^\s*(grand\s*|sub\s*)?total\b/i.test(ds || cd)) return;
      var x = by["c" + cd.toLowerCase()] || by["c" + ds.toLowerCase()] || by["n" + ds.toLowerCase()], cb = v3(num(r[g.map.cbm]));
      if (!raw || q === 0) { if (!x && ds) left++; return; }
      var good = q > 0 && q % 1 === 0; tot++;
      if (x && good) { var c = sel[x.id] = sel[x.id] || { qty: 0, cbm: 0 }; c.qty += q; if (!x.sized) c.cbm = v3(c.cbm + cb); n++; }
      else add.push({ code: x ? x.code : cd.slice(0, 40), desc: (ds || cd).slice(0, 150), pkg: pkgKey(r[g.map.pkg]), qty: good ? q : "", cbm: vol() && cb ? cb : "" });
    });
    if (!tot) return false;
    if (tot > 300) { f.pmsg = "This list has more than 300 lines. We attached the file – you don't need to type the items."; f.pbad = true; return true; }
    Object.keys(sel).forEach(function (k) { var o = f.sel[k] || {}, c = { qty: (o.qty || 0) + sel[k].qty }; if (sel[k].cbm || o.cbm) c.cbm = v3((Number(o.cbm) || 0) + sel[k].cbm); f.sel[k] = c; });
    file.fill = { sel: sel, rows: add };
    f.rows = f.rows.filter(function (r) { return r.desc.trim() || r.qty; }).concat(add);
    f.q = ""; f.pbad = left > 0 || add.some(function (r) { return !r.qty; });
    f.pmsg = A.plural(tot, "line") + " filled in from your list. Please check the quantities below." + (left ? " Left out, no quantity: " + A.plural(left, "line") + "." : "");
    return true;
  }
  /** a removed list takes the quantities it filled in with it */
  function unfill(x) {
    var f = P.f; if (!x || !x.fill) return;
    Object.keys(x.fill.sel).forEach(function (k) { var c = f.sel[k], a = x.fill.sel[k]; if (!c) return; c.qty = Math.max(0, (c.qty || 0) - a.qty); if (c.cbm) c.cbm = v3(c.cbm - a.cbm); if (!c.qty) delete f.sel[k]; });
    f.rows = f.rows.filter(function (q) { return x.fill.rows.indexOf(q) < 0; });
    if (!f.rows.length && !items().length) f.rows.push({ code: "", desc: "", pkg: "pallet", qty: "", cbm: "" });
  }
  /** the code was typed: fill or free the rest of the line, without drawing the page again */
  function codeRow(el, r) {
    var x = codeOf(r), i = function (k) { return el.querySelector('[data-ri="' + k + '"]'); }, c = i("cbm");
    if (x) { r.desc = x.name; r.pkg = x.pkg; r.auto = true; } else if (r.auto) { r.desc = ""; r.auto = false; }
    i("desc").value = r.desc; i("desc").readOnly = !!x; i("pkg").value = r.pkg; i("pkg").disabled = !!x;
    if (c) { c.disabled = !!(x && x.sized); if (c.disabled) c.value = r.cbm = ""; }
  }
  function v3(x) { return x > 0 ? Math.round(x * 1000) / 1000 : 0; }
  function readUrl(b) { return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = function () { no(new Error("Couldn't read this file.")); }; r.readAsDataURL(b); }); }
  function addFiles(l) {
    var f = form(), again = function () { if (form() === f) render(); };
    Array.prototype.slice.call(l).reduce(function (ch, fl) {
      return ch.then(function () {
        if (f.files.length >= 5) { A.toast("Up to 5 files"); return; }
        var img = /^image\//.test(fl.type), x = { name: fl.name || "Photo.jpg" };
        if (!img && fl.size > 5 * 1024 * 1024) { A.toast("The file is too big (up to 5 MB)."); return; }
        f.files.push(x); f.pmsg = ""; again();
        return (img ? A.compressImage(fl, 2000, 1200000) : readUrl(fl)).then(function (d) { return call("file", { key: f.key, name: x.name, data: d }); }).then(function (r) {
          x.id = r.id; x.name = r.name;
          if (f.quote || img || !/\.(xlsx|csv|docx)$/.test(r.name) || !window.EZSheet) return;
          var S = window.EZSheet;
          return fl.arrayBuffer().then(function (b) { return /csv$/.test(r.name) ? S.csv(new TextDecoder().decode(new Uint8Array(b))) : /docx$/.test(r.name) ? S.docx(b) : S.xlsx(b); }).then(function (q) { return useRows(q, x); }).catch(function () { return false; }).then(function (ok) { if (!ok) { f.pbad = true; f.pmsg = "Your file is attached. We could not fill in the items from it – our team will read the file."; } });
        }).catch(function (er) { f.files.splice(f.files.indexOf(x), 1); A.toast(er.message); }).then(again);
      });
    }, Promise.resolve());
  }
  // 8.9.203 (owner): the first question – food and frozen go straight to Ardiya
  var KIND = { general: "General goods", food: "Food (dry)", frozen: "Frozen food" };
  function ardiya() { return P.d.whs.filter(function (w) { return /ardiya/i.test(w.id + " " + w.name); })[0]; }
  function whIn() {
    var f = P.f, cold = f.v.goods === "food" || f.v.goods === "frozen", l = cold && ardiya() ? [ardiya()] : P.d.whs;
    return (!P.d.items ? "" : '<div class="chips po-chips po-kind">' + Object.keys(KIND).map(function (k) { return '<button type="button" class="chip' + (f.v.goods === k ? " on" : "") + '" data-po="kind" data-v="' + k + '">' + KIND[k] + "</button>"; }).join("") + "</div>") +
      (P.d.items && !f.v.goods ? "" : '<div class="po-whl">' + (P.d.items ? "<b>Warehouse</b>" : "") + '<div class="chips po-chips">' + l.map(function (w) { return '<button type="button" class="chip' + (f.wh === w.id ? " on" : "") + '" data-notr data-po="f-wh" data-v="' + e(w.id) + '">' + e(w.name) + "</button>"; }).join("") + "</div>" + (cold ? '<p class="sub" style="margin:6px 0 0">Food and frozen goods are received only at this warehouse.</p>' : "") + "</div>");
  }
  function viewForm(type) {
    if (!P.f || P.f.type !== type) P.f = newForm(type);
    var f = P.f, v = f.v, out = type === "out", fl = function (n, l, t, x) { return '<div class="field"><label for="pf-' + n + '">' + l + '</label><input id="pf-' + n + '" data-v="' + n + '" type="' + (t || "text") + '" value="' + e(v[n] || "") + '" ' + (x || "") + "></div>"; };
    if (out && !P.d.stock.some(function (s) { return s.avail > 0 && !s.dead; })) return back("#/orders", "Orders") + "<h1>Order goods out</h1>" + '<div class="card empty"><b>No goods available to order now</b></div>';
    return back("#/orders", "Orders") + "<h1>" + (out ? "Order goods out" : "Send goods to us") + "</h1>" +
      '<div class="po-sec"><i>1</i><h2>' + (out || !P.d.items ? "Warehouse" : "Kind of goods") + "</h2></div>" + (out ? whChips("f-wh", f.wh, false) : whIn()) +
      '<div class="po-sec"><i>2</i><h2>' + (out ? "Choose from your stock" : "What is coming") + "</h2></div>" +
      (out || !P.d.items ? "" : packBox()) +
      (out ? '<input type="search" class="po-search" id="po-fq" placeholder="Search item or code" value="' + e(f.q) + '"><div id="po-pick">' + pickRows() + "</div>" : (items().length ? '<input type="search" class="po-search" id="po-fq" placeholder="Search item or code" value="' + e(f.q) + '"><div id="po-pick">' + codeRows() + "</div>" : "") + (f.rows.length ? '<div class="card stack" id="po-in" style="margin-top:10px">' + inRows() + "</div>" : "") + '<button type="button" class="btn small" style="margin-top:10px" data-po="r-add">' + (items().length && !f.rows.length ? "+ Item without a code" : "+ Add another item") + '</button><p class="sub" style="margin:10px 0 0">You don\'t need to give the size. The final volume is confirmed after we receive and check the goods.</p>') +
      '<div class="po-sec"><i>3</i><h2>Date and time</h2></div><div class="card"><div class="grid2">' + fl("date", "Date", "date", 'min="' + e(P.d.today) + '"') + fl("time", "Time", "time") + '</div><div id="po-slot" class="stack" style="margin-top:12px" hidden></div></div>' +
      '<div class="po-sec"><i>4</i><h2>' + (out ? "Who takes the goods" : "Who brings the goods") + '</h2></div><div class="card stack"><div class="chips">' + [["collect", out ? "We collect" : "We bring them"], ["deliver", out ? "Deliver to us" : "Please collect from us"]].map(function (x) { return '<button type="button" class="chip' + (v.how === x[0] ? " on" : "") + '" data-po="how" data-v="' + x[0] + '">' + x[1] + "</button>"; }).join("") + "</div>" +
      '<div id="po-adr"' + (v.how === "deliver" ? "" : " hidden") + ">" + fl("address", "Address", "text", 'maxlength="300"') + "</div>" + '<div class="grid2">' + fl("person", "Driver or contact person", "text", 'maxlength="80"') + fl("phone", "Phone", "tel", 'maxlength="30"') + fl("vehicle", "Vehicle number (optional)", "text", 'maxlength="40"') + fl("ref", "Your reference (optional)", "text", 'maxlength="60"') + "</div>" + fl("note", "Note (optional)", "text", 'maxlength="500"') + "</div>" +
      '<div id="po-msg" class="banner bad" hidden style="margin-top:12px"></div><div class="po-bar" id="po-bar"><div id="po-tot"></div><button class="btn primary" data-po="send">Send order</button></div>';
  }
  // ---- 8.9.205 booked times: first come, first served; one booking = 1 hour

  function mn(t) { return /^\d\d:\d\d$/.test(t || "") ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : -1; }
  function hm(m) { return ("0" + Math.floor(m / 60)).slice(-2) + ":" + ("0" + m % 60).slice(-2); }
  function busyNow() { var f = P.f, c = f && P.d.slots && P.slot[f.wh + "|" + f.v.date]; return c && c.l || []; }
  function taken(m) { return busyNow().filter(function (b) { return Math.abs(b - m) < 60; })[0]; }
  /** the nearest free time after (1) or before (-1) */
  function free(m, step) { for (var b = taken(m); b !== undefined; b = taken(m)) m = b + 60 * step; return m >= 0 && m < 1440 && (step > 0 || P.f.v.date > P.d.today || m > new Date().getHours() * 60 + new Date().getMinutes()) ? hm(m) : ""; }
  function loadSlots(fresh) {
    var f = P.f, k = f && f.wh + "|" + f.v.date, c;
    if (!f || !P.d.slots || !f.wh || !/^20\d\d-\d\d-\d\d$/.test(f.v.date || "")) return;
    c = P.slot[k];
    if (c && (c.load || !fresh && Date.now() - c.at < 30000)) return;
    P.slot[k] = { load: true, l: c && c.l, at: 0 };
    call("times", { wh: f.wh, date: f.v.date }).then(function (r) { P.slot[k] = { l: r.busy.map(mn), at: Date.now() }; slotBox(); }, function () { P.slot[k] = { err: true, at: Date.now() }; slotBox(); });
  }
  function slotBox() {
    var el = document.getElementById("po-slot"), f = P.f;
    if (!el || !f || !P.d.slots) return;
    var c = P.slot[f.wh + "|" + f.v.date], m = mn(f.v.time), h = "";
    if (c && c.l) {
      h = c.l.length ? '<div class="po-bk"><span>Already booked on this day</span>' + c.l.map(function (b) { return "<i data-notr dir=\"ltr\">" + hm(b) + " – " + hm((b + 60) % 1440) + "</i>"; }).join("") + "</div>" : '<p class="sub" style="margin:0">No bookings on this day yet. All times are free.</p>';
      if (m >= 0 && taken(m) === undefined) h += '<div class="banner ok">This time is free.</div>';
      else if (m >= 0) {
        var l = [free(m, -1), free(m, 1)].filter(Boolean);
        h += '<div class="banner warn"><b>This time is already booked.</b> ' + (l.length ? "<span>Choose a free time:</span>" : "<span>Please choose another day.</span>") + '<div class="chips" style="margin-top:8px">' + l.map(function (t) { return '<button type="button" class="chip" data-notr data-po="slot" data-v="' + t + '">' + t + "</button>"; }).join("") + "</div></div>" +
          '<label class="po-rq"><input type="checkbox" id="po-rq"' + (f.req ? " checked" : "") + "><span><b>Send my time as a request</b><small>It is not confirmed. We arrange it only if possible, or after the booked customer is finished.</small></span></label>";
      }
    }
    el.innerHTML = h; el.hidden = !h;
  }
  function chosen() {
    var f = P.f;
    if (f.type === "in") {
      var own = {}, l = items().filter(function (x) { return (f.sel[x.id] || {}).qty > 0; }).map(function (x) { var c = f.sel[x.id]; return own[x.id] = { item: x.id, code: x.code, desc: x.name, pkg: x.pkg, per: x.per, ik: x.id, qty: c.qty, cbm: x.ea ? x.ea * c.qty : Number(c.cbm) || 0 }; });
      f.rows.forEach(function (r) {
        var x = codeOf(r), q = Number(r.qty) || 0, cb = x && x.ea ? x.ea * q : x && x.sized ? 0 : Number(r.cbm) || 0;
        if (!r.desc.trim() && !(q > 0) && !String(r.code || "").trim()) return;
        // the same code typed twice, or typed and also chosen above, is one line of the order
        if (x && own[x.id] && q > 0 && own[x.id].qty > 0) { own[x.id].qty += q; own[x.id].cbm += cb; return; }
        var y = x ? { item: x.id, code: x.code, desc: x.name, pkg: x.pkg, per: x.per, qty: q, cbm: cb } : { code: String(r.code || "").trim(), desc: r.desc.trim(), pkg: r.pkg, qty: q, cbm: cb };
        if (x && !own[x.id]) own[x.id] = y;
        l.push(y);
      });
      return l;
    }
    return P.d.stock.filter(function (s) { var c = f.sel[s.ik]; return s.wh === f.wh && c && (c.qty > 0 || c.loose > 0); }).map(function (s) { var c = f.sel[s.ik], n = (c.qty || 0) * (s.per > 1 ? s.per : 1) + (c.loose || 0); return { ik: s.ik, desc: s.desc, pkg: s.pkg, per: s.per, qty: c.qty || 0, loose: c.loose || 0, cbm: s.small ? (s.cbm || 0) / s.small * n : 0, over: n > s.avail, avail: s }; });
  }
  function sync() {
    var l = chosen(), t = document.getElementById("po-tot");
    if (t) t.innerHTML = "<b>" + A.plural(l.length, "item") + "</b><span>" + (vol() ? (P.f.type === "in" && A.sum(l, function (x) { return x.cbm; }) > 0 ? "<i>Estimated</i> " : "") + (P.f.type === "in" && !(A.sum(l, function (x) { return x.cbm; }) > 0) ? "" : n3(A.sum(l, function (x) { return x.cbm; })) + " CBM") : "") + "</span>";
    document.querySelectorAll(".po-pick").forEach(function (r) {
      var ik = r.getAttribute("data-ik"), x = l.filter(function (i) { return i.ik === ik; })[0];
      r.classList.toggle("on", !!x); r.classList.toggle("over", !!(x && x.over));
    });
  }
  function setQ(ik, k, val) { var f = P.f, c = f.sel[ik] = f.sel[ik] || {}; c[k] = k === "cbm" ? Math.max(0, Number(val) || 0) : Math.max(0, Math.floor(Number(val) || 0)); if (!c.qty && !c.loose && !c.cbm) delete f.sel[ik]; }
  function send(btn) {
    var f = P.f, v = f.v, l = chosen(), m = document.getElementById("po-msg"), bad = function (t) { m.hidden = false; m.textContent = window.EZ_I18N ? EZ_I18N.tr(t) : t; m.scrollIntoView({ block: "center" }); };
    m.hidden = true;
    if (f.type === "in" && P.d.items && !v.goods) return bad("Choose the kind of goods.");
    if (!f.wh) return bad("Choose the warehouse.");
    if (f.files.some(function (x) { return !x.id; })) return bad("Wait until the file is uploaded.");
    if (!l.length && !f.files.length) return bad(f.type === "out" ? "Choose at least one item from your stock." : "Write what is coming.");
    var ov = l.filter(function (x) { return x.over; })[0];
    if (ov) return bad("Only " + q2(ov.avail.avail, ov.per) + " " + ov.desc + " available now.");
    if (f.type === "in" && l.some(function (x) { return !x.desc || !(x.qty > 0); })) return bad("Write the description and quantity of each item.");
    if (!v.date || !v.time) return bad("Choose the date and time.");
    if (P.d.slots && taken(mn(v.time)) !== undefined && !f.req) return bad("This time is already booked. Choose a free time, or send it as a request.");
    var rq = !!f.req && taken(mn(v.time)) !== undefined;
    if (v.how === "deliver" && !(v.address || "").trim()) return bad("Write the address.");
    A.sheet("<h2>" + (f.type === "out" ? "Send this order?" : "Tell us about these goods?") + '</h2><div class="kv">' + (v.goods && f.type === "in" ? "<div><span>Kind of goods</span><b>" + KIND[v.goods] + "</b></div>" : "") + '<div><span>Warehouse</span><b data-notr>' + e(whName(f.wh)) + "</b></div><div><span>Date and time</span><b>" + e(A.fmtDate(v.date) + " · " + v.time) + "</b></div></div>" + (rq ? '<div class="banner warn">Time request: this time is not confirmed until we accept it.</div>' : "") + '<div class="list" style="margin:10px 0">' +
      l.map(function (x) { return '<div class="item"><div class="grow" data-notr>' + e(x.desc) + (x.code ? '<div class="sub" style="margin:0">' + e(x.code) + "</div>" : "") + "</div><b>" + qs(x) + " " + e(pk(x.pkg)) + "</b></div>"; }).join("") + f.files.map(function (x) { return '<div class="item"><div class="grow" data-notr>' + e(x.name) + "</div><b>Packing list</b></div>"; }).join("") + '</div><div id="po-sm" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Back</button><button class="btn primary" id="po-go">Send</button></div>', function (box, close) {
      box.querySelector("#po-go").onclick = function () {
        var b = this; b.disabled = true; b.textContent = "Sending…";
        call("order", Object.assign({}, v, { request: rq, key: f.key, type: f.type, wh: f.wh, files: f.files.map(function (x) { return x.id; }), items: l.map(function (x) { return f.type === "out" ? { ik: x.ik, qty: x.qty, loose: x.loose } : x.item ? { item: x.item, qty: x.qty, cbm: x.cbm } : x; }) })).then(function (r) {
          P.f = null; close(); A.toast((r.req ? "Time request " : "Order ") + r.no + " sent");
          location.hash = "#/orders"; load().then(function () { location.hash = "#/order/" + r.id; });
        }, function (x) { b.disabled = false; b.textContent = "Send"; var s = box.querySelector("#po-sm"); s.hidden = false; s.textContent = x.message; loadSlots(true); load(true); });
      };
    });
  }

  // ------------------------------------------------------------------ 8.9.250 get a quotation (functions/quotes.js)

  var QST = { sent: ["Sent to us", "wait"], check: ["We are checking", "on"], quoted: ["Quotation ready", "ok"], change: ["Change asked", "wait"], accepted: ["You accepted", "ok"], contract: ["Contract signed", "ok"], won: ["Confirmed", "ok"], closed: ["Closed", "off"], cancelled: ["Withdrawn", "off"] };
  var QDONE = ["won", "closed", "cancelled"];
  var QT = { general: "General goods", food: "Dry food", chilled: "Chilled food", frozen: "Frozen food", container: "Containers" }, QK = { food: "Dry", chilled: "Chilled", frozen: "Frozen" };
  var QU = { pallet: "Pallets", cbm: "CBM", sqm: "SQM", c20: "Container 20 ft", c40: "Container 40 ft", c40hc: "Container 40 ft HC", c45hc: "Container 45 ft HC" };
  function form() { return /^#\/quote\/new/.test(location.hash || "") ? P.qf : P.f; }
  function qs1() { return (P.d && P.d.quotes) || []; }
  function qchip(x) { var s = QST[x.st] || ["", ""]; return '<span class="po-st ' + s[1] + '">' + s[0] + "</span>"; }
  /** the warehouses for a kind of goods: food → Ardiya, containers → open yard, general goods → the others (the server checks it again) */
  function qWhs(t) {
    var re = { container: /yard/i, general: null }[t], l = P.d.whs.filter(function (w) { var n = w.id + " " + w.name; return t === "general" ? !/ardiya|yard/i.test(n) : re ? re.test(n) : /ardiya/i.test(n); });
    return l.length ? l : P.d.whs;
  }
  function qWh(id) { return id ? '<b data-notr>' + e(whName(id)) + "</b>" : "<b>Please suggest</b>"; }
  function kinds(r) { var k = QK[r.type] ? r.lines.map(function (l) { return l.st; }).filter(function (x, i, a) { return QK[x] && a.indexOf(x) === i; }) : []; return k.length > 1 ? k.map(function (x) { return '<i class="po-k">' + QT[x] + "</i>"; }).join(" + ") : '<i class="po-k">' + QT[k[0] || r.type] + "</i>"; }
  function qQty(l) { return l.qty !== "" ? n0(l.qty) + " " + QU[l.unit] : l.cnt ? n0(l.cnt) + " pcs" : ""; }
  function quoteRow(x) {
    return '<a class="card po-or in" href="#/quote/' + e(x.id) + '">' + ic("doc") + '<div><div class="spread"><b data-notr>' + e(x.no) + "</b>" + qchip(x) + "</div><p>" + kinds(x.req) + ' · <span data-notr>' + e(whName(x.req.wh) || "") + "</span>" + (x.req.wh ? " · " : "") + e(A.fmtDate(A.dateOf(x.at))) + "</p><small data-notr>" +
      e(x.req.lines.slice(0, 3).map(function (l) { return [qQty(l), l.desc].filter(Boolean).join(" "); }).join(" · ") || x.req.files.map(function (f) { return f.name; }).join(" · ")) + "</small></div></a>";
  }
  function viewQuotes() {
    var l = qs1(), op = l.filter(function (x) { return QDONE.indexOf(x.st) < 0; }), dn = l.filter(function (x) { return QDONE.indexOf(x.st) >= 0; });
    return (can("order") ? back("#/orders", "Orders") : "") + head("Quotations", "Ask us for a storage price", '<a class="btn small primary" href="#/quote/new">' + ic("doc") + "Get a quotation</a>") +
      (op.length ? sec("Open") + op.map(quoteRow).join("") : "") + (dn.length ? sec("Finished") + dn.map(quoteRow).join("") : "") + (!l.length ? empty("No quotations yet") : "");
  }
  function viewQuote(id) {
    var x = qs1().filter(function (q) { return q.id === id; })[0];
    if (!x) return back("#/quotes", "Quotations") + '<div class="card empty"><b>Request not found</b></div>';
    var r = x.req, q = x.quote, kv = function (k, v) { return v ? "<div><span>" + k + "</span>" + v + "</div>" : ""; }, b = function (v) { return v ? '<b data-notr>' + e(v) + "</b>" : ""; };
    var at = { sent: 0, check: 1, change: 1, quoted: 2, accepted: 3, contract: 4, won: 5 }[x.st], names = ["Sent", "Checking", "Quotation ready", "Accepted", "Contract", "Confirmed"];
    return back("#/quotes", "Quotations") + '<div class="spread"><h1 data-notr>' + e(x.no) + "</h1>" + qchip(x) + "</div>" +
      (at === undefined ? '<div class="banner">' + (x.st === "closed" ? "This request is closed. For a new price, send a new request." : "You withdrew this request.") + "</div>"
        : '<div class="po-steps">' + names.map(function (n, i) { var ok = i < at || at === 5 || i === 4 && at === 4; return '<div class="' + (ok ? "done" : i === at ? "on" : "") + '"><i>' + (ok ? "✓" : i + 1) + "</i><span>" + n + "</span></div>"; }).join("") + "</div>") +
      (x.st === "change" ? '<div class="banner warn"><b>You asked for a change.</b> <span>We will send you a new quotation.</span><br><span data-notr>' + e(x.msg) + "</span></div>" : "") +
      (x.st === "accepted" ? '<div class="banner ok"><b>Thank you. We received your answer.</b> <span>Please attach your company documents below. Then we prepare the paper contract and both sides sign it.</span></div>' : "") +
      (x.st === "contract" ? '<div class="banner ok"><b>The contract is signed.</b> <span>We are preparing your storage.</span></div>' : "") +
      (q ? sec("Our quotation") + '<div class="card stack"><div class="spread"><div><span class="sub" style="margin:0">Total per month</span><br><b style="font-size:24px" data-notr dir="ltr">KD ' + n3(q.monthly) + '</b></div><span class="sub" style="margin:0" data-notr>' + e(A.fmtDate(A.dateOf(q.at))) + "</span></div>" + (q.wh ? '<div class="spread"><span class="sub" style="margin:0">Warehouse</span><b data-notr>' + e(whName(q.wh)) + "</b></div>" : "") +
        ((q.charges || []).length ? '<div><span class="sub" style="margin:0">Other charges (only when used)</span>' + q.charges.map(function (c) { return '<div class="spread po-chg"><span data-notr>' + e(c.desc) + '</span><span><b data-notr dir="ltr">KD ' + n3(c.rate) + "</b> <span>" + e(EZSales.perTxt(c.per)) + "</span></span></div>"; }).join("") + "</div>" : "") + '<button type="button" class="btn" data-po="q-open" data-v="' + e(x.id) + '" data-f="' + e(q.fid) + '">' + ic("doc") + "Open the quotation (PDF)</button>" +
        (x.st === "quoted" ? '<div class="btn-row" style="margin-top:0"><button type="button" class="btn" data-po="q-change" data-v="' + e(x.id) + '">Ask for a change</button><button type="button" class="btn primary" data-po="q-yes" data-v="' + e(x.id) + '">Accept</button></div>' : "") + (["accepted", "contract", "won"].indexOf(x.st) >= 0 && x.acceptedAt ? '<button type="button" class="btn" data-po="q-signed" data-v="' + e(x.id) + '">' + ic("dl") + "Accepted quotation (PDF)</button>" : "") + "</div>" : "") +
      (["quoted", "accepted", "contract", "won"].indexOf(x.st) >= 0 ? docBox(x) : "") +
      sec("Your request") + '<div class="card"><div class="kv">' + kv("Kind of goods", "<b>" + kinds(r) + "</b>") + kv("Warehouse", qWh(r.wh)) + kv("Storage needed from", r.start ? b(A.fmtDate(r.start)) : "") + kv("Container arrives on", r.arrive ? b(A.fmtDate(r.arrive)) : "") + kv("How many months", b(r.months)) + kv("Goods in and out", b(r.flow)) +
        kv("Also needed", r.transport || r.offload ? "<b>" + [r.transport ? '<i class="po-k">Transport</i>' : "", r.offload ? '<i class="po-k">Offloading</i>' : ""].filter(Boolean).join(" + ") + "</b>" : "") + kv("Note", b(r.note)) + kv("Asked by", b(x.byName)) + "</div></div>" +
      (r.lines.length ? sec("Goods") + '<div class="card flush list">' + r.lines.map(function (l) {
        var i = [l.temp || "", l.pl || l.pw || l.ph ? [l.pl || "?", l.pw || "?", l.ph || "?"].join(" × ") + " cm" : "", l.kg ? l.kg + " kg" : "", l.cnt && l.qty !== "" ? n0(l.cnt) + " pcs" : ""].filter(Boolean).join(" · ");
        return '<div class="item"><div class="grow"><b data-notr>' + e(l.desc) + '</b><div class="po-sub">' + (QK[l.st] ? "<span>" + QK[l.st] + "</span>" : "") + (i ? '<span data-notr dir="ltr">' + e(i) + "</span>" : "") + '</div></div><div class="po-q"><b>' + (l.qty === "" && !l.cnt ? "—" : "<span data-notr>" + n0(l.qty !== "" ? l.qty : l.cnt) + "</span> <span>" + (l.qty !== "" ? QU[l.unit] : "pcs") + "</span>") + "</b></div></div>";
      }).join("") + "</div>" : "") +
      (r.files.length ? sec("Packing list") + '<div class="card stack">' + r.files.map(function (f) { return '<div class="spread"><span data-notr style="overflow-wrap:anywhere">' + e(f.name) + '</span><button type="button" class="btn small" data-po="q-open" data-v="' + e(x.id) + '" data-f="' + e(f.id) + '">Open</button></div>'; }).join("") + "</div>" : "") +
      (["sent", "check", "quoted", "change"].indexOf(x.st) >= 0 ? '<button class="btn block" style="margin-top:12px" data-po="q-cancel" data-v="' + e(x.id) + '">Withdraw this request</button>' : "");
  }
  /** 8.9.251 company documents: kept for the company, so they are asked only once */
  function docBox(x) {
    var l = P.d.qdocs || [], food = !!QK[x.req.type];
    return sec("Company documents for the contract") + '<div class="card stack po-docs"><p class="sub" style="margin:0">Attach a PDF or a clear photo of each one. Only our sales team and managers can open them.</p>' + EZSales.docs.filter(function (d) { return d[0] !== "food" || food || l.some(function (f) { return f.key === "food"; }); }).map(function (d) {
      var fs = l.filter(function (f) { return f.key === d[0]; }), up = P.dup === d[0];
      return '<div class="po-doc"><div class="spread"><b><i class="po-k' + (fs.length ? " ok" : "") + '">' + (fs.length ? "✓" : "") + "</i> <span>" + d[1] + "</span></b>" + (up ? '<span class="sub" style="margin:0">Uploading…</span>' : '<label class="btn small">Attach<input type="file" data-qdoc="' + d[0] + '" accept="image/*,application/pdf,.pdf" hidden></label>') + "</div>" +
        fs.map(function (f) { return '<div class="spread"><button type="button" class="link" data-notr style="overflow-wrap:anywhere;text-align:start" data-po="q-open" data-v="' + e(x.id) + '" data-f="' + e(f.id) + '">' + e(f.name) + '</button><button type="button" class="link" data-po="q-ddel" data-v="' + e(f.id) + '">Remove</button></div>'; }).join("") + "</div>";
    }).join("") + "</div>";
  }
  function docUp(key, fl) {
    if (!fl || P.dup) return;
    var img = /^image\//.test(fl.type);
    if (!img && fl.size > 5 * 1024 * 1024) { A.toast("The file is too big (up to 5 MB)."); return; }
    P.dup = key; render();
    (img ? A.compressImage(fl, 2200, 1500000) : readUrl(fl)).then(function (d) { return call("docAdd", { doc: key, name: fl.name || "Photo.jpg", data: d }); }).then(function (r) { P.dup = ""; if (P.d) P.d.qdocs = r.docs; A.toast("Attached"); render(); }, function (er) { P.dup = ""; A.toast(er.message); render(); });
  }
  // ---- the request form
  function hasItem(desc, v) { return String(desc || "").split(",").some(function (t) { return t.trim().toLowerCase() === v.toLowerCase(); }); }
  function newLine(t) { return { desc: "", qty: "", unit: t === "container" ? "c20" : "pallet", st: QK[t] ? t : "", temp: "", cnt: "", pl: "", pw: "", ph: "", kg: "" }; }
  function askRow(r, i) {
    var f = P.qf, food = !!QK[f.type], box = f.type === "container", L = window.EZSales && EZSales.items ? EZSales.items(food ? r.st : f.type) : [];
    var inp = function (k, l, x) { return "<label><span>" + l + '</span><input data-qr="' + k + '" value="' + e(r[k] || "") + '" ' + (x || 'type="number" inputmode="decimal" min="0" step="any"') + "></label>"; };
    return '<div class="card stack po-ql" data-r="' + i + '">' + (f.rows.length > 1 ? '<div class="spread"><b>' + (i + 1) + '</b><button type="button" class="link" data-po="q-ldel" data-v="' + i + '">Remove</button></div>' : "") +
      (food ? '<div class="chips">' + Object.keys(QK).map(function (k) { return '<button type="button" class="chip' + (r.st === k ? " on" : "") + '" data-po="q-st" data-i="' + i + '" data-v="' + k + '">' + QK[k] + "</button>"; }).join("") + "</div>" : "") +
      '<div class="field"><label for="ql-d' + i + '">' + (box ? "What is inside the containers" : "What are the goods") + '</label><input id="ql-d' + i + '" data-qr="desc" maxlength="200" value="' + e(r.desc) + '"></div>' +
      (L.length ? '<div class="chips po-its">' + L.map(function (v) { return '<button type="button" class="chip' + (hasItem(r.desc, v) ? " on" : "") + '" data-po="q-item" data-i="' + i + '" data-v="' + e(v) + '">' + e(v) + "</button>"; }).join("") + "</div>" : "") +
      '<div class="po-qg">' + inp("qty", "How many") + '<label><span>Unit</span><select data-nosearch data-qr="unit">' + (box ? ["c20", "c40", "c40hc", "c45hc"] : ["pallet", "cbm", "sqm"]).map(function (u) { return '<option value="' + u + '"' + (r.unit === u ? " selected" : "") + ">" + QU[u] + "</option>"; }).join("") + "</select></label>" + (box ? "" : inp("cnt", "Cartons / pieces")) + (food && r.st !== "food" ? inp("temp", "Temperature °C", 'type="text" dir="ltr" maxlength="30" placeholder="' + (r.st === "frozen" ? "-18" : "+2 to +8") + '"') : "") + "</div>" +
      (r.unit === "pallet" ? '<details class="po-dim"' + (r.pl || r.pw || r.ph || r.kg ? " open" : "") + "><summary>Size and weight of one pallet (if you know)</summary><div class=\"po-qg\">" + inp("pl", "Length cm") + inp("pw", "Width cm") + inp("ph", "Height cm") + inp("kg", "Weight kg") + "</div></details>" : "") + "</div>";
  }
  function viewAsk() {
    if (!P.qf) P.qf = { quote: true, key: rid(), type: "", wh: "", rows: [], files: [], v: {} };
    var f = P.qf, v = f.v, fl = function (k, l, t, x) { return '<div class="field"><label for="qf-' + k + '">' + l + '</label><input id="qf-' + k + '" data-qv="' + k + '" type="' + t + '" value="' + e(v[k] || "") + '" ' + (x || "") + "></div>"; };
    var tick = function (k, l) { return '<label class="po-tk"><input type="checkbox" id="qf-' + k + '" data-qv="' + k + '"' + (v[k] ? " checked" : "") + "> <span>" + l + "</span></label>"; };
    var ws = f.type ? qWhs(f.type) : P.d.whs, chipW = function (id, t, nt) { return '<button type="button" class="chip' + (f.wh === id ? " on" : "") + '"' + (nt ? " data-notr" : "") + ' data-po="q-wh" data-v="' + e(id) + '">' + e(t) + "</button>"; };
    return back("#/quotes", "Quotations") + "<h1>Get a quotation</h1><p class=\"sub\">Tell us what you want to store. We check the space and send you our price here.</p>" +
      '<div class="po-sec"><i>1</i><h2>Kind of goods</h2></div><div class="chips po-chips">' + Object.keys(QT).map(function (k) { return '<button type="button" class="chip' + (f.type === k ? " on" : "") + '" data-po="q-type" data-v="' + k + '">' + QT[k] + "</button>"; }).join("") + "</div>" +
      '<div class="po-sec"><i>2</i><h2>Warehouse</h2></div><div class="chips po-chips">' + P.d.whs.map(function (w) { return chipW(w.id, w.name, true); }).join("") + chipW("?", "Not sure, please suggest") + "</div>" + (f.type && f.type !== "general" && ws.length === 1 ? '<p class="sub" style="margin:6px 0 0">These goods are stored only at <b data-notr>' + e(ws[0].name) + "</b>.</p>" : "") +
      (!f.type ? "" : '<div class="po-sec"><i>3</i><h2>Goods</h2></div>' + '<div class="card stack po-pack"><div><b>Packing list</b><p class="sub" style="margin:2px 0 0">If you have one, attach it here (Excel, PDF or photo). Then you don\'t need to type the goods.</p></div><div class="row"><label class="btn small">' + ic("doc") + 'Upload Excel, PDF or photo<input type="file" data-pfile accept="image/*,.pdf,.xlsx,.xls,.csv,.docx,.doc" multiple hidden></label><label class="btn small">' + A.ICON.camera + 'Take photo<input type="file" data-pfile accept="image/*" capture="environment" hidden></label></div>' +
        (f.files.length ? '<div class="list">' + f.files.map(function (x, i) { return '<div class="item"><div class="grow"><b data-notr style="overflow-wrap:anywhere">' + e(x.name) + '</b><div class="po-sub"><span>' + (x.id ? "Attached" : "Uploading…") + "</span></div></div>" + (x.id ? '<button type="button" class="link" data-po="q-fdel" data-v="' + i + '">Remove</button>' : "") + "</div>"; }).join("") + "</div>" : "") + "</div>" +
        f.rows.map(askRow).join("") + '<button type="button" class="btn small" style="margin-top:10px" data-po="q-ladd">+ Add more goods</button>' +
        '<div class="po-sec"><i>4</i><h2>When and how long</h2></div><div class="card stack"><div class="grid2">' + fl("start", "When do you need the storage", "date", 'min="' + e(P.d.today) + '"') + fl("arrive", "When does your container arrive (if any)", "date", 'min="' + e(P.d.today) + '"') + fl("months", "How many months", "number", 'min="1" max="120" inputmode="numeric"') + fl("flow", "How often goods go in and out", "text", 'maxlength="200"') + "</div>" + tick("transport", "We need transport") + tick("offload", "We need offloading") + fl("note", "Anything else we should know", "text", 'maxlength="1000"') + "</div>") +
      '<div id="po-msg" class="banner bad" hidden style="margin-top:12px"></div><div class="po-bar"><div><span>Free, no obligation</span></div><button class="btn primary" data-po="q-send"' + (f.type ? "" : " disabled") + ">Send request</button></div>";
  }
  function qType(t) {
    var f = P.qf, box = t === "container", was = f.type;
    f.type = t;
    if (f.wh !== "?" && !qWhs(t).some(function (w) { return w.id === f.wh; })) f.wh = qWhs(t).length === 1 ? qWhs(t)[0].id : "";
    if (!f.rows.length) f.rows.push(newLine(t));
    f.rows.forEach(function (r) {
      if (box !== /^c\d/.test(r.unit)) r.unit = box ? "c20" : "pallet";
      if (!QK[t]) r.st = ""; else if (!r.st || r.st === was) r.st = t;
    });
  }
  function quoteAct(a, v, b) {
    var f = P.qf, i = Number(b.getAttribute("data-i"));
    if (a === "q-open") {
      b.disabled = true;
      call("quoteFile", { id: v, fid: b.getAttribute("data-f") }).then(function (q) { b.disabled = false; A.openData(q.data, q.name); }, function (er) { b.disabled = false; A.toast(er.message); load(); });
    } else if (a === "q-signed") {
      var sx = qs1().filter(function (q) { return q.id === v; })[0]; b.disabled = true;
      EZSales.signedPdf(function (fid) { return call("quoteFile", { id: v, fid: fid }); }, { quote: sx.quote, sign: sx.sign, company: P.d.co.name, no: sx.no, whName: whName(sx.quote.wh), at: sx.acceptedAt, by: sx.acceptedBy }).then(function (d) { b.disabled = false; A.openData(d, "Accepted quotation " + sx.no + ".pdf"); }, function (er) { b.disabled = false; A.toast(er.message); });
    } else if (a === "q-ddel") {
      if (!b.getAttribute("data-sure")) { b.setAttribute("data-sure", "1"); b.textContent = window.EZ_I18N ? EZ_I18N.tr("Tap again to remove") : "Tap again to remove"; return; }
      b.disabled = true;
      call("docDel", { fid: v }).then(function (r) { P.d.qdocs = r.docs; render(); }, function (er) { A.toast(er.message); load(); });
    } else if (a === "q-yes") acceptSheet(v);
    else if (a === "q-change" || a === "q-cancel") {
      var x = qs1().filter(function (q) { return q.id === v; })[0], ch = a === "q-change"; if (!x) return;
      A.sheet("<h2>" + (ch ? "What do you want to change?" : "Withdraw this request?") + "</h2>" + (ch ? '<textarea id="po-qm" rows="4" maxlength="500" dir="auto"></textarea>' : "") +
        '<div id="po-sm" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Back</button><button class="btn ' + (a === "q-cancel" ? "danger" : "primary") + '" id="po-qy">' + (ch ? "Send" : "Yes, withdraw it") + "</button></div>", function (bx, close) {
        bx.querySelector("#po-qy").onclick = function () {
          var k = this, m = bx.querySelector("#po-qm"), s = bx.querySelector("#po-sm"); k.disabled = true; s.hidden = true;
          call("quoteAns", { id: v, act: a.slice(2), fid: x.quote ? x.quote.fid : "", msg: m ? m.value.trim() : "" }).then(function () { close(); A.toast(a === "q-cancel" ? "Request withdrawn" : "Sent. Thank you."); load(); }, function (er) { k.disabled = false; s.hidden = false; s.textContent = er.message; load(true); });
        };
      });
    } else if (!f) return;
    else if (a === "q-type") { qType(v); render(); }
    else if (a === "q-wh") {
      f.wh = v;
      // a warehouse chosen first (or another one) brings its kind of goods
      if (v !== "?" && !(f.type && qWhs(f.type).some(function (w) { return w.id === v; }))) { qType(["general", "food", "container"].filter(function (t) { return qWhs(t).some(function (w) { return w.id === v; }); })[0] || "general"); f.wh = v; }
      render();
    }
    else if (a === "q-st") { f.rows[i].st = v; render(); }
    else if (a === "q-item") { var r = f.rows[i], l = String(r.desc).split(",").map(function (t) { return t.trim(); }).filter(Boolean); r.desc = hasItem(r.desc, v) ? l.filter(function (t) { return t.toLowerCase() !== v.toLowerCase(); }).join(", ") : l.concat(v).join(", "); render(); }
    else if (a === "q-ladd") { if (f.rows.length >= 20) return A.toast("Up to 20 lines. Please attach a packing list for more."); f.rows.push(newLine(QK[f.type] && f.rows.length ? f.rows[f.rows.length - 1].st : f.type)); render(); }
    else if (a === "q-ldel") { f.rows.splice(Number(v), 1); render(); }
    else if (a === "q-fdel") { f.files.splice(Number(v), 1); render(); }
    else if (a === "q-send") askSend(b);
  }
  /** agree: the signature (finger) and the company stamp (photo) are optional */
  function acceptSheet(id) {
    var x = qs1().filter(function (q) { return q.id === id; })[0], stamp = ""; if (!x || !x.quote) return;
    A.sheet('<h2>Accept this quotation?</h2><p><b data-notr dir="ltr">KD ' + n3(x.quote.monthly) + "</b> <span>per month</span></p>" + A.field("qa-n", "Your name", "text", P.d.me.name, 'maxlength="80"') +
      '<div class="field"><label>Signature (optional)</label><div class="sig" id="qa-sig"><canvas></canvas><div class="base"></div><div class="ph">Sign here with your finger</div></div><button type="button" class="link" id="qa-clr">Clear signature</button></div>' +
      '<div class="field"><label>Company stamp (optional)</label><div id="qa-st"></div><div class="row"><label class="btn small">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" hidden data-qs></label><label class="btn small">Choose photo<input type="file" accept="image/*" hidden data-qs></label></div><span class="sub" style="margin:4px 0 0;font-size:13px">Stamp on white paper and take a close photo.</span></div>' +
      '<label class="po-tk"><input type="checkbox" id="qa-ok"> <span>I agree to this quotation for my company.</span></label><p class="sub">After this we prepare the paper contract. It is signed by both sides.</p><div id="po-sm" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Back</button><button class="btn primary" id="po-qy">Accept and send</button></div>', function (bx, close) {
      var pad = A.signaturePad(bx.querySelector("#qa-sig")), s = bx.querySelector("#po-sm"), bad = function (t) { s.hidden = false; s.textContent = window.EZ_I18N ? EZ_I18N.tr(t) : t; };
      bx.querySelector("#qa-clr").onclick = function () { pad.clear(); };
      bx.querySelectorAll("[data-qs]").forEach(function (i) { i.onchange = function () { var f = i.files && i.files[0]; i.value = ""; if (!f) return; A.stampFromFile(f).then(function (d) { stamp = d; bx.querySelector("#qa-st").innerHTML = '<img class="sig-img" alt="Stamp" src="' + d + '">'; }, function (er) { A.toast(er.message); }); }; });
      bx.querySelector("#po-qy").onclick = function () {
        var k = this, nm = bx.querySelector("#f-qa-n").value.trim(); s.hidden = true;
        if (!nm) return bad("Write your name.");
        if (!bx.querySelector("#qa-ok").checked) return bad("Please tick that you agree.");
        k.disabled = true;
        call("quoteAns", { id: id, act: "yes", fid: x.quote.fid, name: nm, sig: pad.isEmpty() ? "" : pad.toDataURL(), stamp: stamp }).then(function () { close(); A.toast("Sent. Thank you."); load(); }, function (er) { k.disabled = false; bad(er.message); load(true); });
      };
    });
  }
  function askSend(btn) {
    var f = P.qf, v = f.v, m = document.getElementById("po-msg"), bad = function (t) { btn.disabled = false; btn.textContent = window.EZ_I18N ? EZ_I18N.tr("Send request") : "Send request"; m.hidden = false; m.textContent = window.EZ_I18N ? EZ_I18N.tr(t) : t; m.scrollIntoView({ block: "center" }); };
    var l = f.rows.filter(function (r) { return ["desc", "qty", "cnt", "pl", "pw", "ph", "kg", "temp"].some(function (k) { return String(r[k] || "").trim(); }); });
    m.hidden = true;
    if (!f.wh) return bad("Choose the warehouse.");
    if (f.files.some(function (x) { return !x.id; })) return bad("Wait until the file is uploaded.");
    if (!l.length && !f.files.length) return bad("Write the goods, or attach a packing list.");
    if (l.some(function (r) { return !r.desc.trim(); })) return bad("Write the goods on each line.");
    if (!f.files.length && l.some(function (r) { return !(Number(r.qty) > 0) && !(Number(r.cnt) > 0); })) return bad("Type how many of each item.");
    if (l.some(function (r) { return r.unit === "pallet" && ["pl", "pw", "ph"].some(function (k) { return Number(r[k]) && (Number(r[k]) < 10 || Number(r[k]) > 400); }); })) return bad("Pallet length, width and height are in cm (for example 120 × 100 × 180).");
    btn.disabled = true; btn.textContent = "Sending…";
    call("quote", Object.assign({}, v, { key: f.key, type: f.type, wh: f.wh, lines: l, files: f.files.map(function (x) { return x.id; }) })).then(function (r) {
      P.qf = null; A.toast("Request " + r.no + " sent");
      location.hash = "#/quotes"; load().then(function () { location.hash = "#/quote/" + r.id; });
    }, function (x) { bad(x.message); });
  }

  // ------------------------------------------------------------------ profile

  function viewPw(first) {
    return '<div class="login"><div class="box card stack"><h1>Choose your own password</h1><p class="sub" style="margin:0">' + (first ? "You signed in with a temporary password. Choose your own now. Only you will know it." : "Only you will know it.") + '</p><form id="po-pw" class="stack" novalidate>' +
      A.field("pw1", "New password (8 or more)", "password", "", 'autocomplete="new-password"') + A.field("pw2", "Type it again", "password", "", 'autocomplete="new-password"') + '<div id="po-pwm" class="banner bad" hidden></div><button class="btn primary block" type="submit">Save my password</button></form>' +
      (first ? '<button class="link" data-act="signout">Sign out</button>' : "") + "</div></div>";
  }
  function viewProfile() {
    var c = P.d.co, m = P.d.me, kv = function (k, v) { return "<div><span>" + k + "</span><b data-notr>" + e(v || "—") + "</b></div>"; }, ar = window.EZ_I18N && EZ_I18N.lang === "ar";
    return head("Profile") + sec("Your company") + '<div class="card"><div class="kv">' + kv("Company", c.name) + kv("Contact person", c.contact) + kv("Phone", c.phone) + kv("Email", c.email) + kv("CR number", c.crNo) + kv("Address", c.address) + '</div><p class="sub" style="margin:10px 0 0">Something wrong? Please tell our office.</p></div>' +
      sec("Your login") + '<div class="card"><div class="kv">' + kv("Name", m.name) + kv("Email", m.email) + kv("Phone", m.phone) + '</div></div>' + sec("Language") + '<div class="lang-pick" data-notr><button type="button" class="chip' + (ar ? "" : " on") + '" data-act="lang" data-v="en">English</button><button type="button" class="chip' + (ar ? " on" : "") + '" data-act="lang" data-v="ar">العربية</button></div>' +
      '<div class="stack" style="margin-top:20px"><button class="btn block" data-po="pw">Change password</button><button class="btn block" data-act="signout">Sign out</button></div>';
  }

  // ------------------------------------------------------------------ taps and typing (only while a customer is signed in)

  document.addEventListener("click", function (ev) {
    if (!P.u) return;
    var b = ev.target.closest && ev.target.closest("[data-po]");
    if (!b) return;
    var a = b.getAttribute("data-po"), v = b.getAttribute("data-v"), f = P.f, r = b.closest("[data-ik]"), ik = r && r.getAttribute("data-ik");
    if (a === "reload") { if (!P.d) { P.err = ""; render(); } load().then(function () { if (P.d && !P.err) A.toast("Up to date"); }); }
    else if (a === "wh") { P.wh = v; render(); }
    else if (a === "wh-go") { P.wh = v; location.hash = "#/stock"; }
    else if (a === "mt") { P.mt = v; render(); }
    else if (a === "st-pdf") stockFile("pdf");
    else if (a === "st-xls") stockFile("xls");
    else if (a === "mv-pdf") { if (P.notes[v]) notePdf(P.notes[v]); }
    else if (a === "photo") { if (b.src) A.photoViewer(b.src, "Photo"); }
    else if (a === "f-wh") { if (f.wh !== v) { f.wh = v; f.req = false; if (f.type === "out") f.sel = {}; } render(); }
    else if (a === "kind") { f.req = false; var cw = v !== "general" && ardiya(), wc = f.v.goods && f.v.goods !== "general"; f.v.goods = v; if (cw) f.wh = cw.id; else if (wc) f.wh = ""; render(); }
    else if (a === "slot") { f.v.time = v; f.req = false; document.getElementById("pf-time").value = v; slotBox(); }
    else if (a === "how") { f.v.how = v; render(); }
    else if (a === "p-xls") packXls();
    else if (a === "p-del") { unfill(f.files[Number(v)]); f.files.splice(Number(v), 1); f.pmsg = ""; render(); }
    else if (a === "p-pdf") { var od = P.d.orders.filter(function (x) { return x.id === v; })[0]; if (od) A.saveFile(A.P.buildPacking({ order: od, co: P.d.co, whName: whName(od.wh), vol: vol() }, A.C).output("blob"), "Packing list " + od.no + ".pdf"); }
    else if (a === "p-open") { b.disabled = true; call("fileGet", { fid: v }).then(function (q) { b.disabled = false; A.openData(q.data, q.name); }, function (er) { b.disabled = false; A.toast(er.message); }); }
    else if (a === "r-add") { f.rows.push({ code: "", desc: "", pkg: "pallet", qty: "", cbm: "" }); render(); }
    else if (a === "r-del") { f.rows.splice(Number(v), 1); render(); }
    else if (a === "inc" || a === "dec" || a === "alls") {
      var s = f.type === "in" ? null : P.d.stock.filter(function (x) { return x.wh === f.wh && x.ik === ik; })[0], c = f.sel[ik] || {}, per = s && s.per > 1 ? s.per : 1;
      if (!s) { if (a !== "alls") setQ(ik, "qty", ((f.sel[ik] || {}).qty || 0) + (a === "inc" ? 1 : -1)); }
      else if (a === "alls") { setQ(ik, "qty", Math.floor(s.avail / per)); setQ(ik, "loose", s.avail % per); }
      else setQ(ik, "qty", Math.min(Math.floor((s.avail - (c.loose || 0)) / per), (c.qty || 0) + (a === "inc" ? 1 : -1)));
      c = f.sel[ik] || {};
      r.querySelectorAll("[data-pq]").forEach(function (i) { i.value = c[i.getAttribute("data-pq")] || ""; });
      sync();
    }
    else if (a === "send") send(b);
    else if (a === "cancel") A.sheet("<h2>Cancel this order?</h2><div class=\"btn-row\"><button class=\"btn\" data-close>No</button><button class=\"btn danger\" id=\"po-cx\">Yes, cancel it</button></div>", function (box, close) {
      box.querySelector("#po-cx").onclick = function () { var x = this; x.disabled = true; call("cancel", { id: v }).then(function () { close(); A.toast("Order cancelled"); load(); }, function (er) { close(); A.toast(er.message); load(); }); };
    });
    else if (a === "pw") A.sheet(viewPw(false));
    else if (/^q-/.test(a)) quoteAct(a, v, b);
  });
  document.addEventListener("input", function (ev) {
    if (!P.u || !P.d) return;
    var t = ev.target, el;
    if (P.qf && /^qf-/.test(t.id) && t.type !== "checkbox") { P.qf.v[t.getAttribute("data-qv")] = t.value; return; }
    if (P.qf && t.tagName === "INPUT" && t.hasAttribute("data-qr")) {
      el = t.closest("[data-r]"); var qr = P.qf.rows[Number(el.getAttribute("data-r"))], qk = t.getAttribute("data-qr");
      qr[qk] = t.value;
      if (qk === "desc") el.querySelectorAll('[data-po="q-item"]').forEach(function (b) { b.classList.toggle("on", hasItem(qr.desc, b.getAttribute("data-v"))); });
      return;
    }
    if (t.id === "po-q") { P.q = t.value; document.getElementById("po-list").innerHTML = stockCards(); }
    else if (t.id === "po-mq") { P.mq = t.value; document.getElementById("po-list").innerHTML = mvCards(); }
    else if (P.f && t.id === "po-fq") { P.f.q = t.value; document.getElementById("po-pick").innerHTML = P.f.type === "in" ? codeRows() : pickRows(); sync(); }
    else if (P.f && t.hasAttribute("data-pq")) { setQ(t.closest("[data-ik]").getAttribute("data-ik"), t.getAttribute("data-pq"), t.value); sync(); }
    else if (P.f && t.hasAttribute("data-ri")) { el = t.closest("[data-r]"); var rw = P.f.rows[Number(el.getAttribute("data-r"))]; rw[t.getAttribute("data-ri")] = t.value; if (t.getAttribute("data-ri") === "code") codeRow(el, rw); sync(); }
    else if (P.f && /^pf-/.test(t.id)) { P.f.v[t.getAttribute("data-v")] = t.value; if (t.id === "pf-date" || t.id === "pf-time") { P.f.req = false; slotBox(); loadSlots(); } }
    else if (P.f && t.id === "po-rq") P.f.req = t.checked;
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (P.u && P.qf && P.d && /^qf-/.test(t.id || "")) { P.qf.v[t.getAttribute("data-qv")] = t.type === "checkbox" ? t.checked : t.value; return; }
    if (P.u && P.qf && P.d && t.tagName === "SELECT" && t.hasAttribute("data-qr")) { P.qf.rows[Number(t.closest("[data-r]").getAttribute("data-r"))][t.getAttribute("data-qr")] = t.value; render(); return; }
    if (P.u && P.d && t.hasAttribute && t.hasAttribute("data-qdoc")) { var qd = t.files && t.files[0]; t.value = ""; docUp(t.getAttribute("data-qdoc"), qd); return; }
    if (!P.u || !form() || !t.hasAttribute || !t.hasAttribute("data-pfile")) return;
    var l = Array.prototype.slice.call(t.files || []); t.value = "";
    if (l.length) addFiles(l);
  });
  document.addEventListener("submit", function (ev) {
    if (!P.u || ev.target.id !== "po-pw") return;
    ev.preventDefault();
    var f = ev.target, a = f.querySelector('[name="pw1"]').value, b = f.querySelector('[name="pw2"]').value, m = f.querySelector("#po-pwm"), bt = f.querySelector("button[type=submit]");
    var bad = function (t) { m.hidden = false; m.textContent = t; bt.disabled = false; };
    if (a.length < 8) return bad("Use at least 8 characters.");
    if (a !== b) return bad("The two passwords are not the same.");
    bt.disabled = true;
    A.S.changePassword(a).then(function () { return P.d.me.mustChangePw ? call("pwdone") : null; }).then(function () { P.d.me.mustChangePw = false; document.querySelectorAll(".scrim").forEach(function (x) { x.remove(); }); A.toast("Password saved"); render(); }, function (x) { bad(x.message); });
  });

  window.EZPortal = { start: start, stop: stop, render: render, nav: function (n) { NAV = n; }, busy: function () { return formOpen(); } };
})();
