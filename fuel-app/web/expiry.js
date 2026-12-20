/*
 * 8.2.1 Expiry reminders: one card on the office Home / dashboard with every document that expires within 60 days or has expired –
 * staff documents (Civil ID, passport, residency … from docs.js, managers / admins) and vehicle documents (registration, insurance,
 * permits … from vehicles.js, supervisors and above). Each one stays until someone taps "✅ Renewed" (new expiry date) or "✓ Done"
 * (handled outside the app; kept per expiry date, so the next date reminds again). Page #/expiry lists all, also the ones marked done.
 */
(function () {
  "use strict";
  // 8.9.134: Home slider / list never show a full document number (Civil ID…) – only the last 3; full number on the document page
  function maskNo(n) { n = String(n || "").trim(); return n.length > 3 ? "•••" + n.slice(-3) : n; }


  var A;

  function e(s) { return A.esc(s); }
  function user() { return A.st.user || {}; }
  function canDocs() { return !!(window.EZDocs && window.EZDocs.canAct()); }
  function canVeh() { return !!(window.EZVeh && A.isOffice()); }
  // 8.3.1 (owner: "show it to everyone"): every app user sees the slider – staff see their own documents and the company vehicles' papers;
  // other people's documents stay private (rules: staffdocs only the person and managers / admins). Done / show again stays with the office.
  function anyone() { return !!(window.EZDocs || window.EZVeh); }
  function dtext(d) { return d < 0 ? "Expired " + Math.abs(d) + " day" + (Math.abs(d) === 1 ? "" : "s") + " ago" : d === 0 ? "Expires today" : "Expires in " + d + " day" + (d === 1 ? "" : "s"); }

  /** Everything this person may act on that expires within the reminder window, soonest first. */
  function items() {
    var out = [];
    if (window.EZDocs) {
      window.EZDocs.all().forEach(function (x) {
        var s = window.EZDocs.state(x);
        if (s.d === null || s.d > 60) return;
        var co = x.ownerUid === window.EZDocs.company;
        out.push({ k: "d:" + x.id, icon: co ? "🏢" : "🪪", who: co ? (A.C.companyName || "Company") : x.ownerName || "", type: x.type, number: x.number || "", expiry: x.expiry,
          days: s.d, done: window.EZDocs.isDone(x) ? x.done : null, href: "#/docs/d/" + x.id,
          canDone: canDocs(), canRenew: canDocs() || x.ownerUid === user().uid });
      });
      // 8.3.3: staff also see everyone else's expiring documents from docexp (name, document, date – no number, nothing to open)
      if (!canDocs()) (window.EZDocs.mirror() || []).forEach(function (m) {
        if (m.ownerUid === user().uid || m.done || !m.expiry) return;
        var p = m.expiry.split("-"), d = Math.round((new Date(+p[0], +p[1] - 1, +p[2]) - new Date(new Date().toDateString())) / 864e5);
        if (d > 60) return;
        out.push({ k: "m:" + m.id, icon: "🪪", who: m.ownerName || "", type: m.type, number: "", expiry: m.expiry, days: d, done: null, href: "", canDone: false, canRenew: false });
      });
    }
    if (window.EZVeh) {
      window.EZVeh.docItems().forEach(function (d) {
        if (d.days === null || d.days > window.EZVeh.DOC_WARN) return;
        out.push({ k: "v:" + d.vid + ":" + d.key, icon: /lorry|truck/i.test(d.vtype || "") ? "🚚" : "🚗", who: d.plate, type: d.type, number: canVeh() ? d.number : "", expiry: d.expiry,
          days: d.days, done: d.done, href: "#/veh/v/" + d.vid, canDone: canVeh(), canRenew: canVeh() });
      });
    }
    // 8.6.10 (owner): vehicle services due soon / overdue in the same slider (office: every vehicle, a driver: their own). Nothing to mark here –
    // the office records the service on the vehicle page, which moves the next one on.
    if (window.EZVeh && window.EZVeh.serviceItems) window.EZVeh.serviceItems().forEach(function (x) {
      if (x.s.none) { // 8.6.16: service plan set but no service recorded yet
        out.push({ k: "s:" + x.vid, svc: true, icon: "🔧", who: x.plate, type: "Service not recorded yet", number: "", sub: "Record the last service so the reminder can count" + (x.s.odo ? " · now " + x.s.odo.toLocaleString() + " km" : ""),
          big: "!", unit: "to record", bad: false, days: 59, expiry: "", done: null, href: "#/veh/v/" + x.vid, canDone: false, canRenew: false, svcAdd: canVeh() ? "#/veh/m/new/" + x.vid : "" });
        return;
      }
      var s = x.s, kmBad = s.left !== null && s.left <= 0, dBad = s.dd !== null && s.dd < 0, km = s.left !== null ? Math.abs(s.left) : null;
      var useKm = km !== null && (kmBad || !dBad && (s.dd === null || s.left <= s.warnKm));
      out.push({ k: "s:" + x.vid, svc: true, icon: "🔧", who: x.plate, type: s.first ? "First service" : "Service due", number: "",
        sub: [s.nextKm ? "at " + s.nextKm.toLocaleString() + " km" : "", s.dueDate ? "on " + A.fmtDate(s.dueDate) : "", s.odo ? "now " + s.odo.toLocaleString() + " km" : ""].filter(Boolean).join(" · "),
        big: useKm ? km.toLocaleString() : Math.abs(s.dd), unit: useKm ? (kmBad ? "km over" : "km left") : dBad ? "days over" : "days left",
        bad: s.level === "bad", days: s.level === "bad" ? -0.5 : useKm ? Math.round(s.left / 100) : s.dd,
        expiry: s.dueDate || "", done: null, href: "#/veh/v/" + x.vid, canDone: false, canRenew: false,
        svcAdd: canVeh() ? "#/veh/m/new/" + x.vid : "" });
    });
    // 8.6.13 the person's own car
    var mc = window.EZVeh && window.EZVeh.myCarItem ? window.EZVeh.myCarItem() : null;
    if (mc) {
      var cs = mc.s, ckBad = cs.left !== null && cs.left <= 0, cdBad = cs.dd !== null && cs.dd < 0, ckm = cs.left !== null ? Math.abs(cs.left) : null;
      var cUse = ckm !== null && (ckBad || !cdBad && (cs.dd === null || cs.left <= cs.warnKm));
      out.push({ k: "s:mycar", svc: true, icon: "🚗", who: "My car" + (mc.plate && mc.plate !== "My car" ? " · " + mc.plate : ""), type: cs.first ? "First service" : "Service due", number: "",
        sub: [cs.nextKm ? "at " + cs.nextKm.toLocaleString() + " km" : "", cs.dueDate ? "on " + A.fmtDate(cs.dueDate) : "", cs.odo ? "now " + cs.odo.toLocaleString() + " km" : ""].filter(Boolean).join(" · "),
        big: cUse ? ckm.toLocaleString() : Math.abs(cs.dd), unit: cUse ? (ckBad ? "km over" : "km left") : cdBad ? "days over" : "days left",
        bad: cs.level === "bad", days: cs.level === "bad" ? -0.5 : cUse ? Math.round(cs.left / 100) : cs.dd, expiry: cs.dueDate || "", done: null, href: "#/veh/mycar", canDone: false, canRenew: false, svcAdd: "" });
    }
    return out.sort(function (a, b) { return a.days - b.days || (a.who || "").localeCompare(b.who || ""); });
  }
  function find(k) { return items().filter(function (x) { return x.k === k; })[0] || null; }

  function row(x) {
    if (x.svc) return '<div class="exp-row ' + (x.bad ? "bad" : "warn") + '"><a class="exp-main" href="' + e(x.href) + '"><span class="exp-ic">🔧</span><span class="exp-tx"><b>' + e(x.type) + " · " + e(x.who) + "</b><small>" + e(x.sub) + "</small></span>" +
      '<span class="status ' + (x.bad ? "bad" : "warn") + '">' + e(x.big + " " + x.unit) + "</span></a>" + (x.svcAdd ? '<div class="exp-btns"><a class="btn small primary" href="' + e(x.svcAdd) + '">🔧 Record the service</a></div>' : "") + "</div>";
    var cls = x.done ? "good" : x.days < 0 ? "bad" : x.days <= 7 ? "bad" : "warn";
    return '<div class="exp-row ' + cls + '">' + (x.href ? '<a class="exp-main" href="' + e(x.href) + '">' : '<span class="exp-main">') + '<span class="exp-ic">' + x.icon + "</span><span class=\"exp-tx\"><b>" + e(x.type) + " · " + e(x.who) + "</b><small>" +
      e([x.number ? "No. " + maskNo(x.number) : "", "until " + A.fmtDate(x.expiry)].filter(Boolean).join(" · ")) + "</small>" +
      (x.done ? '<small class="exp-done">✓ Marked done by ' + e(x.done.by || "") + " · " + e(A.fmtDate(A.dateOf(x.done.at))) + (x.done.note ? " – " + e(x.done.note) : "") + "</small>" : "") +
      '</span><span class="status ' + cls + '">' + e(dtext(x.days)) + "</span>" + (x.href ? "</a>" : "</span>") +
      (x.canRenew || x.canDone ? '<div class="exp-btns">' + (x.canRenew ? '<button class="btn small primary" data-ex="renew" data-k="' + e(x.k) + '">✅ Renewed</button>' : "") +
      (!x.canDone ? "" : x.done ? '<button class="btn small" data-ex="undo" data-k="' + e(x.k) + '">Show again</button>' : '<button class="btn small" data-ex="done" data-k="' + e(x.k) + '">✓ Done</button>') + "</div>" : "") + "</div>";
  }

  /** Home / dashboard: a small slider right under the announcements (same swipe + page-turn style), one document per slide. */
  function card() {
    var open = items().filter(function (x) { return !x.done; });
    if (!open.length) return "";
    var n = open.length, exp = open.filter(function (x) { return x.days < 0 && !x.svc; }).length;
    return '<div class="exs"><div class="exs-track" id="exs-track">' + open.map(function (x, i) {
      if (x.svc) return '<div class="exs-slide ' + (x.bad ? "exs-bad" : "exs-hot") + " exs-svc" + (i === 0 ? " on" : "") + '"><span class="exs-shine"></span><div class="exs-top"><span class="exs-tag">' + (x.bad ? '<i class="exs-dot"></i>Overdue' : "🔧 Service") + " · " + (i + 1) + " / " + n + "</span></div>" +
        '<a class="exs-main" href="' + e(x.href) + '"><span class="exs-ic">🔧</span><span class="exs-tx"><b>' + e(x.type) + '</b><b class="exs-who">' + e(x.who) + "</b><small>" + e(x.sub) + "</small></span>" +
        '<span class="exs-days"><b>' + e(String(x.big)) + "</b><small>" + e(x.unit) + "</small></span></a>" +
        '<div class="exs-foot"><a class="exs-all" href="#/expiry">See all →</a><span>' + (x.svcAdd ? '<a class="exs-btn main" href="' + e(x.svcAdd) + '">🔧 Record service</a>' : '<a class="exs-btn" href="' + e(x.href) + '">Open →</a>') + "</span></div>" + (n > 1 ? '<span class="exs-prog"></span>' : "") + "</div>";
      var cls = x.days < 0 ? "exs-bad" : x.days <= 7 ? "exs-hot" : "exs-warn";
      // 8.3.2: big days counter, glass icon, light sweep, progress bar (CSS only; .on marks the slide on screen)
      var big = x.days < 0 ? Math.abs(x.days) : x.days, unit = x.days < 0 ? (big === 1 ? "day ago" : "days ago") : x.days === 0 ? "today" : big === 1 ? "day left" : "days left";
      return '<div class="exs-slide ' + cls + (i === 0 ? " on" : "") + '"><span class="exs-shine"></span><div class="exs-top"><span class="exs-tag">' + (x.days < 0 ? '<i class="exs-dot"></i>' : "⏰ ") +
        (x.days < 0 ? "Expired" : "Expiry") + " · " + (i + 1) + " / " + n + "</span>" + (exp && x.days >= 0 ? '<span class="exs-st">' + exp + " expired</span>" : "") + "</div>" +
        (x.href ? '<a class="exs-main" href="' + e(x.href) + '">' : '<span class="exs-main">') + '<span class="exs-ic">' + x.icon + '</span><span class="exs-tx"><b>' + e(x.type) + "</b><b class=\"exs-who\">" + e(x.who) + "</b><small>" +
        e([x.number ? "No. " + maskNo(x.number) : "", "until " + A.fmtDate(x.expiry)].filter(Boolean).join(" · ")) + "</small></span>" +
        '<span class="exs-days"><b>' + (x.days === 0 ? "!" : big) + "</b><small>" + unit + "</small></span>" + (x.href ? "</a>" : "</span>") +
        '<div class="exs-foot"><a class="exs-all" href="#/expiry">See all →</a><span>' + (x.canDone ? '<button type="button" class="exs-btn" data-ex="done" data-k="' + e(x.k) + '">✓ Done</button>' : "") +
        (x.canRenew ? '<button type="button" class="exs-btn main" data-ex="renew" data-k="' + e(x.k) + '">✅ Renewed</button>' : x.href ? '<a class="exs-btn" href="' + e(x.href) + '">Open →</a>' : '<span class="exs-note">The office follows up</span>') + "</span></div>" + (n > 1 ? '<span class="exs-prog"></span>' : "") + "</div>";
    }).join("") + "</div>" + (n > 1 ? '<div class="ann-dots exs-dots">' + open.map(function (x, i) { return '<button type="button" class="ann-dot" data-exs="' + i + '" aria-label="Show reminder ' + (i + 1) + '"></button>'; }).join("") + "</div>" : "") + "</div>";
  }
  /** Plays the expiry slider: next one every 4 s, waits 12 s after a touch; listeners only on the slider itself. */
  var X = { slide: 0 };
  function play() {
    var tr = document.getElementById("exs-track");
    if (!tr || tr.__play) return;
    tr.__play = true;
    var n = tr.children.length, dots = tr.parentNode.querySelectorAll("[data-exs]"), hold = 0;
    var idx = function () { return Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth)); };
    var mark = function () {
      var k = idx(); X.slide = k;
      dots.forEach(function (d, i) { d.classList.toggle("on", i === k); });
      Array.prototype.forEach.call(tr.children, function (c, i) { c.classList.toggle("on", i === k); });
    };
    var go = function (k, smooth) { tr.scrollTo({ left: k * tr.clientWidth, behavior: smooth ? "smooth" : "auto" }); };
    if (X.slide && X.slide < n) go(X.slide, false);
    mark();
    tr.addEventListener("scroll", function () { clearTimeout(tr.__t); tr.__t = setTimeout(mark, 80); }, { passive: true });
    ["touchstart", "mousedown"].forEach(function (ev) { tr.addEventListener(ev, function () { hold = Date.now(); }, { passive: true }); });
    dots.forEach(function (d) { d.addEventListener("click", function () { hold = Date.now(); go(Number(d.getAttribute("data-exs")), true); }); });
    if (n < 2) return;
    var cur = idx(), since = Date.now();
    var timer = setInterval(function () {
      if (!document.body.contains(tr)) { clearInterval(timer); return; }
      var k = idx();
      if (k !== cur) { cur = k; since = Date.now(); }
      var held = document.hidden || !!document.querySelector(".scrim") || Date.now() - hold < 12000;
      tr.classList.toggle("hold", held);
      if (held) { since = Date.now(); tr.__held = true; return; }
      if (tr.__held) { // restart the progress bar with the 4 s that start now
        tr.__held = false;
        var pg = tr.children[k] && tr.children[k].querySelector(".exs-prog");
        if (pg) { pg.style.animation = "none"; void pg.offsetWidth; pg.style.animation = ""; }
      }
      if (Date.now() - since < 4000) return;
      go((k + 1) % n, true); since = Date.now();
    }, 500);
  }

  function viewPage() {
    if (!anyone()) return '<div class="card empty"><b>Nothing to show.</b></div>';
    var all = items(), svcs = all.filter(function (x) { return x.svc; }), open = all.filter(function (x) { return !x.done && !x.svc; }), done = all.filter(function (x) { return x.done; });
    var h = '<a class="link back-link" href="#/">← Home</a><h1>Expiry reminders</h1><p class="sub">' +
      (canDocs() ? "Staff and company documents (Civil ID, passport, residency…)" : "Everyone's Civil ID, passport and other staff documents (only supervisors and above see the numbers and confirm them)") + " and company vehicle documents (registration, insurance, permits…)" +
      " that expire within 60 days. Each one stays on Home until someone taps ✅ Renewed (and types the new date) or ✓ Done.</p>" +
      '<div class="kpis">' + A.kpi("Expired", open.filter(function (x) { return x.days < 0; }).length, "", "", open.some(function (x) { return x.days < 0; })) +
      A.kpi("Within 7 days", open.filter(function (x) { return x.days >= 0 && x.days <= 7; }).length, "", "") + A.kpi("Within 60 days", open.filter(function (x) { return x.days >= 0; }).length, "", "") +
      A.kpi("Marked done", done.length, "", "") + (svcs.length ? A.kpi("Vehicle service", svcs.length, "", "due / overdue", svcs.some(function (x) { return x.bad; })) : "") + "</div>";
    if (svcs.length) h += '<div class="section-title"><h2>🔧 Vehicle service</h2></div><div class="card exp-card"><div class="exp-list">' + svcs.map(row).join("") + "</div></div>";
    h += open.length ? '<div class="card exp-card"><div class="exp-list">' + open.map(row).join("") + "</div></div>" : '<div class="card empty"><b>✅ Nothing waiting</b>No document expires in the next 60 days.</div>';
    if (done.length) h += '<div class="section-title"><h2>Marked done (date not changed yet)</h2></div><div class="card exp-card"><div class="exp-list">' + done.map(row).join("") + "</div></div>";
    return h + '<div class="btn-row" style="margin-top:14px">' + '<a class="btn" href="#/docs">🪪 ' + (canDocs() ? "Staff documents" : "My documents") + "</a>" + (canVeh() ? '<a class="btn" href="#/veh">🚗 Vehicles</a>' : "") + "</div>";
  }

  // ------------------------------------------------------------------ actions

  function act(kind, k) {
    var x = find(k);
    if (!x) return A.toast("Not found – it may have changed");
    if (kind === "renew" ? !x.canRenew : !x.canDone) return A.toast("Only the office can do this");
    var p = k.split(":"), isDoc = p[0] === "d";
    var renew = function (exp, num) { return isDoc ? window.EZDocs.renew(p[1], exp, num) : window.EZVeh.renew(p[1], p[2], exp, num); };
    var markDone = function (note) { return isDoc ? window.EZDocs.markDone(p[1], note) : window.EZVeh.markDone(p[1], p[2], note); };
    var undo = function () { return isDoc ? window.EZDocs.undoDone(p[1]) : window.EZVeh.undoDone(p[1], p[2]); };
    var title = e(x.type) + " · " + e(x.who);
    var fail = function (box, er) { var m = box.querySelector("#ex-msg"); m.hidden = false; m.textContent = A.S.friendly(er).message; };
    if (kind === "renew") {
      A.sheet('<h2 style="margin:0 0 6px">✅ Renewed</h2><p class="sub">' + title + " · now until " + e(A.fmtDate(x.expiry)) + "</p>" +
        A.field("ex-date", "New expiry date", "date", "", 'required min="' + e(A.today()) + '"') + A.field("ex-num", "Number (change it if the new one is different)", "text", x.number || "", "") +
        '<div id="ex-msg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="ex-go">Save new date</button></div>', function (box, close) {
        box.querySelector("#ex-go").addEventListener("click", function () {
          var d = box.querySelector("#f-ex-date").value, n = box.querySelector("#f-ex-num").value.trim(), m = box.querySelector("#ex-msg");
          if (!d) { m.hidden = false; m.textContent = "Please enter the new expiry date."; return; }
          if (d <= x.expiry || d < A.today()) { m.hidden = false; m.textContent = "The new date must be after " + A.fmtDate(x.expiry > A.today() ? x.expiry : A.today()) + "."; return; }
          this.disabled = true;
          renew(d, n).then(function () { close(); A.toast("Saved – valid until " + A.fmtDate(d)); }).catch(function (er) { box.querySelector("#ex-go").disabled = false; fail(box, er); });
        });
      });
    } else if (kind === "done") {
      A.sheet('<h2 style="margin:0 0 6px">✓ Mark as done?</h2><p class="sub">' + title + " · " + e(dtext(x.days)) + "</p>" +
        '<p style="margin:0 0 10px">It stops showing on Home and no more pop-ups come for this date. If it is already renewed, better tap <b>✅ Renewed</b> and type the new date.</p>' +
        A.field("ex-note", "What was done? (optional)", "text", "", 'placeholder="e.g. Sent for renewal, PRO has it"') +
        '<div id="ex-msg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="ex-go">✓ Mark done</button></div>', function (box, close) {
        box.querySelector("#ex-go").addEventListener("click", function () {
          this.disabled = true;
          markDone(box.querySelector("#f-ex-note").value.trim()).then(function () { close(); A.toast("Marked done"); }).catch(function (er) { box.querySelector("#ex-go").disabled = false; fail(box, er); });
        });
      });
    } else if (kind === "undo") {
      undo().then(function () { A.toast("The reminder shows again"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
    }
  }
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-ex]");
    if (!el || !A) return;
    ev.preventDefault();
    act(el.getAttribute("data-ex"), el.getAttribute("data-k"));
  });
  window.EZExpiry = { items: function () { A = window.EZApp; return items(); } };

  (window.EZModules = window.EZModules || []).push({
    pages: { expiry: function () { A = window.EZApp; return viewPage(); } },
    bannersFirst: true, // right after the announcement slider (expiry.js loads after notify.js)
    banners: function () { A = window.EZApp; return card(); },
    afterRender: function () { A = window.EZApp; play(); },
    menu: function () {
      A = window.EZApp;
      if (!anyone()) return [];
      var n = items().filter(function (x) { return !x.done; }).length;
      return [{ href: "#/expiry", label: "Expiry reminders", icon: A.ICON.file, note: "Civil ID, passport, vehicle papers", badge: n || "" }];
    },
    under: "more"
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
