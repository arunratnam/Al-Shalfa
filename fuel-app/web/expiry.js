/*
 * 8.2.1 Expiry reminders: one card on the office Home / dashboard with every document that expires within 60 days or has expired –
 * staff documents (Civil ID, passport, residency … from docs.js, managers / admins) and vehicle documents (registration, insurance,
 * permits … from vehicles.js, supervisors and above). Each one stays until someone taps "✅ Renewed" (new expiry date) or "✓ Done"
 * (handled outside the app; kept per expiry date, so the next date reminds again). Page #/expiry lists all, also the ones marked done.
 */
(function () {
  "use strict";

  var A;
  var SHOW = 5;

  function e(s) { return A.esc(s); }
  function user() { return A.st.user || {}; }
  function canDocs() { return !!(window.EZDocs && window.EZDocs.canAct()); }
  function canVeh() { return !!(window.EZVeh && A.isOffice()); }
  function dtext(d) { return d < 0 ? "Expired " + Math.abs(d) + " day" + (Math.abs(d) === 1 ? "" : "s") + " ago" : d === 0 ? "Expires today" : "Expires in " + d + " day" + (d === 1 ? "" : "s"); }

  /** Everything this person may act on that expires within the reminder window, soonest first. */
  function items() {
    var out = [];
    if (canDocs()) {
      window.EZDocs.all().forEach(function (x) {
        var s = window.EZDocs.state(x);
        if (s.d === null || s.d > 60) return;
        var co = x.ownerUid === window.EZDocs.company;
        out.push({ k: "d:" + x.id, icon: co ? "🏢" : "🪪", who: co ? (A.C.companyName || "Company") : x.ownerName || "", type: x.type, number: x.number || "", expiry: x.expiry,
          days: s.d, done: window.EZDocs.isDone(x) ? x.done : null, href: "#/docs/d/" + x.id });
      });
    }
    if (canVeh()) {
      window.EZVeh.docItems().forEach(function (d) {
        if (d.days === null || d.days > window.EZVeh.DOC_WARN) return;
        out.push({ k: "v:" + d.vid + ":" + d.key, icon: /lorry|truck/i.test(d.vtype || "") ? "🚚" : "🚗", who: d.plate, type: d.type, number: d.number, expiry: d.expiry,
          days: d.days, done: d.done, href: "#/veh/v/" + d.vid });
      });
    }
    return out.sort(function (a, b) { return a.days - b.days || (a.who || "").localeCompare(b.who || ""); });
  }
  function find(k) { return items().filter(function (x) { return x.k === k; })[0] || null; }

  function row(x) {
    var cls = x.done ? "good" : x.days < 0 ? "bad" : x.days <= 7 ? "bad" : "warn";
    return '<div class="exp-row ' + cls + '"><a class="exp-main" href="' + e(x.href) + '"><span class="exp-ic">' + x.icon + "</span><span class=\"exp-tx\"><b>" + e(x.type) + " · " + e(x.who) + "</b><small>" +
      e([x.number ? "No. " + x.number : "", "until " + A.fmtDate(x.expiry)].filter(Boolean).join(" · ")) + "</small>" +
      (x.done ? '<small class="exp-done">✓ Marked done by ' + e(x.done.by || "") + " · " + e(A.fmtDate(A.dateOf(x.done.at))) + (x.done.note ? " – " + e(x.done.note) : "") + "</small>" : "") +
      '</span><span class="status ' + cls + '">' + e(dtext(x.days)) + "</span></a>" +
      '<div class="exp-btns"><button class="btn small primary" data-ex="renew" data-k="' + e(x.k) + '">✅ Renewed</button>' +
      (x.done ? '<button class="btn small" data-ex="undo" data-k="' + e(x.k) + '">Show again</button>' : '<button class="btn small" data-ex="done" data-k="' + e(x.k) + '">✓ Done</button>') + "</div></div>";
  }

  /** Home / dashboard card – only the ones not marked done. */
  function card() {
    var open = items().filter(function (x) { return !x.done; });
    if (!open.length) return "";
    var exp = open.filter(function (x) { return x.days < 0; }).length;
    return '<div class="card exp-card' + (exp ? " has-bad" : "") + '"><div class="spread"><div class="eyebrow">⏰ Expiry reminders · ' + open.length + (exp ? ' <span class="exp-red">(' + exp + " expired)</span>" : "") + "</div>" +
      '<a class="link" href="#/expiry">See all →</a></div><div class="exp-list">' + open.slice(0, SHOW).map(row).join("") + "</div>" +
      (open.length > SHOW ? '<a class="link exp-more" href="#/expiry">+ ' + (open.length - SHOW) + " more →</a>" : "") + "</div>";
  }

  function viewPage() {
    if (!canDocs() && !canVeh()) return '<div class="card empty"><b>Only the office sees the expiry reminders.</b></div>';
    var all = items(), open = all.filter(function (x) { return !x.done; }), done = all.filter(function (x) { return x.done; });
    var h = '<a class="link back-link" href="#/">← Home</a><h1>Expiry reminders</h1><p class="sub">' +
      (canDocs() ? "Staff and company documents (Civil ID, passport, residency…)" : "") + (canDocs() && canVeh() ? " and " : "") + (canVeh() ? "vehicle documents (registration, insurance, permits…)" : "") +
      " that expire within 60 days. Each one stays on Home until someone taps ✅ Renewed (and types the new date) or ✓ Done.</p>" +
      '<div class="kpis">' + A.kpi("Expired", open.filter(function (x) { return x.days < 0; }).length, "", "", open.some(function (x) { return x.days < 0; })) +
      A.kpi("Within 7 days", open.filter(function (x) { return x.days >= 0 && x.days <= 7; }).length, "", "") + A.kpi("Within 60 days", open.filter(function (x) { return x.days >= 0; }).length, "", "") +
      A.kpi("Marked done", done.length, "", "") + "</div>";
    h += open.length ? '<div class="card exp-card"><div class="exp-list">' + open.map(row).join("") + "</div></div>" : '<div class="card empty"><b>✅ Nothing waiting</b>No document expires in the next 60 days.</div>';
    if (done.length) h += '<div class="section-title"><h2>Marked done (date not changed yet)</h2></div><div class="card exp-card"><div class="exp-list">' + done.map(row).join("") + "</div></div>";
    return h + '<div class="btn-row" style="margin-top:14px">' + (canDocs() ? '<a class="btn" href="#/docs">🪪 Staff documents</a>' : "") + (canVeh() ? '<a class="btn" href="#/veh">🚗 Vehicles</a>' : "") + "</div>";
  }

  // ------------------------------------------------------------------ actions

  function act(kind, k) {
    var x = find(k);
    if (!x) return A.toast("Not found – it may have changed");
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
    banners: function () { A = window.EZApp; return card(); },
    menu: function () {
      A = window.EZApp;
      if (!canDocs() && !canVeh()) return [];
      var n = items().filter(function (x) { return !x.done; }).length;
      return [{ href: "#/expiry", label: "Expiry reminders", icon: A.ICON.file, note: "Civil ID, passport, vehicle papers", badge: n || "" }];
    },
    under: "more"
  });
})();
