/*
 * 8.9.241 EZ Guard, the night checker (owner: "Night guard") – step 1: money. More → "EZ Guard" (#/guard), only the MAIN EZ Management account.
 * The server (functions/guard.js) checks staff expenses, company expenses, petty cash and fuel bills every morning at 6:30 and writes guard/{id};
 * this page only shows the points. "This is correct" = the point is closed and comes back only when the numbers change. Nothing else is ever changed.
 */
(function () {
  "use strict";
  var A = null, G = { list: [], runs: [], cfg: null, up: 0, err: "", tab: "open", busy: false, ph: {}, uid: "" };
  var TONE = { exp: "👤", co: "🏢", pc: "💵", fuel: "⛽" };
  var STOP = { nokey: "Bill photos are not read: no key in App settings → ✨ AI (Claude).", cap: "Bill photos: this month's limit is reached. The other checks go on.", key: "Bill photos are not read: the key in App settings is wrong or switched off.", credit: "Bill photos are not read: the Claude account has no credit left." };

  function e(s) { return A.esc(s); }
  function can() { A = A || window.EZApp; return !!(A && A.st.user && A.isMainOwner && A.isMainOwner() && A.S.db); }
  function db() { return A.S.db(); }
  function kd(x) { return (Number(x) || 0).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function when(ms) { return A.fmtDate(A.dateOf(ms)) + " " + new Date(ms).toTimeString().slice(0, 5); }
  function on() { return !!(G.cfg && G.cfg.on); }
  function open() { return G.list.filter(function (x) { return x.status === "open"; }); }
  function errText(er) { return er && er.noServer ? "The server part is not installed yet (run EZ-server-update.bat once)." : er && er.code === "permission-denied" ? "The new Firebase rules are not published yet (run EZ-server-update.bat once)." : (er && er.message) || "Not saved."; }

  function card(x) {
    var bad = x.lvl === "bad", o = x.status === "open", go = x.src === "fuel" ? '<button type="button" class="btn small" data-act="open-bill" data-id="' + e(x.rid) + '">Open the bill</button>' : '<a class="btn small" href="' + e(x.href) + '">Open</a>';
    return '<div class="card eg-c' + (o ? bad ? " bad" : " warn" : " done") + '">' +
      '<div class="eg-top"><span>' + (TONE[x.src] || "") + " " + e(x.kind) + (x.no ? " · " + e(x.no) : "") + "</span><b>" + kd(x.amount) + " KD</b></div>" +
      "<h3>" + (o ? bad ? "🔴 " : "🟠 " : x.status === "ok" ? "✅ " : "🛠️ ") + e(x.title) + "</h3><p>" + e(x.text) + "</p>" +
      '<div class="sub eg-m">' + e([A.fmtDate(x.date), x.who, x.src === "fuel" ? "" : x.type].filter(Boolean).join(" · ")) + "</div>" +
      ((x.ph || []).length ? '<div class="eg-ph">' + x.ph.map(function (p, i) { return '<img data-eg="' + e(x.phc + "/" + p) + '" alt="Bill photo ' + (i + 1) + '">'; }).join("") + "</div>" : "") +
      '<div class="eg-b">' + go + (o ? '<button type="button" class="btn small eg-ok" data-g="ok" data-id="' + e(x.id) + '">✅ This is correct</button>' : x.status === "ok" ? '<button type="button" class="btn small" data-g="re" data-id="' + e(x.id) + '">↩ Look at it again</button>' : "") + "</div></div>";
  }
  function setup() {
    var c = G.cfg || {}, r = G.runs[0];
    return '<div class="card stack eg-set"><div class="spread"><div><b>🛡️ EZ Guard is ' + (on() ? "ON" : "OFF") + '</b><p class="sub" style="margin:2px 0 0">' + (on() ? "It checks every morning at 6:30 and sends you one message." : "Switch it on: it starts with the last 31 days.") + "</p></div>" +
      '<button type="button" class="btn small' + (on() ? "" : " primary") + '" data-g="on">' + (on() ? "Switch off" : "Switch on") + "</button></div>" +
      '<label class="check"><input type="checkbox" id="eg-photos" data-g="photos"' + (c.photos === false ? "" : " checked") + "><span><b>📷 Read the bill photos</b> and compare them with the typed amount. This uses your Claude credit, about 1–2 cents for a bill. Each bill is read once.</span></label>" +
      '<div class="field"><label for="eg-cap">Limit for reading photos (USD a month)</label><div class="row" style="gap:8px"><input id="eg-cap" data-keep type="number" min="1" max="200" step="1" inputmode="numeric" value="' + (Number(c.cap) || 5) + '" style="max-width:120px"><button type="button" class="btn small" data-g="cap">Save</button>' +
      (r && r.month === A.today().slice(0, 7) ? '<span class="sub" style="align-self:center">Used this month: ' + (Number(r.usd) || 0).toFixed(2) + " USD</span>" : "") + "</div></div></div>";
  }
  function view() {
    if (!can()) return '<div class="card empty"><b>Only for the main EZ Management account</b></div>';
    var L = { open: open(), ok: G.list.filter(function (x) { return x.status === "ok"; }), fixed: G.list.filter(function (x) { return x.status === "fixed"; }) }, r = G.runs[0], n = L.open.length;
    var w = { open: function (a, b) { return (a.lvl === "bad" ? 0 : 1) - (b.lvl === "bad" ? 0 : 1) || (a.date < b.date ? 1 : -1); }, ok: function (a, b) { return (b.okAt || 0) - (a.okAt || 0); }, fixed: function (a, b) { return (b.fixedAt || 0) - (a.fixedAt || 0); } };
    var l = L[G.tab].sort(w[G.tab]), loaded = G.up >= 3;
    return '<a class="link back-link" href="#/more">← More</a><h1>EZ Guard</h1>' +
      (G.err ? '<div class="banner bad">' + e(G.err) + "</div>" : "") +
      '<div class="eg-hero' + (n ? " need" : "") + '"><em>🛡️</em><div><b>' + (!loaded && !G.err ? "Loading…" : !on() && !r ? "Not switched on yet" : n ? n + (n === 1 ? " point needs you" : " points need you") : r ? "All OK" : "Waiting for the first check") + "</b>" +
      "<span>" + (r ? r.checked + " records checked, " + r.fine + " OK · " + e(when(r.at)) : "Expenses, petty cash and fuel") + "</span></div>" +
      (on() ? '<button type="button" class="btn small" data-g="run"' + (G.busy ? " disabled" : "") + ">" + (G.busy ? "Checking…" : "Check now") + "</button>" : "") + "</div>" +
      (r && STOP[r.stop] ? '<div class="banner warn">' + e(STOP[r.stop]) + "</div>" : "") +
      (r && r.left && !r.stop ? '<div class="banner info">' + r.left + " bill photos are still waiting. They are read at the next check.</div>" : "") +
      '<div class="chips" style="margin:12px 0">' + [["open", "Needs you"], ["ok", "Correct"], ["fixed", "Fixed"]].map(function (t) { return '<button type="button" class="chip' + (G.tab === t[0] ? " on" : "") + '" data-g="tab" data-v="' + t[0] + '">' + t[1] + ' <span class="n">' + L[t[0]].length + "</span></button>"; }).join("") + "</div>" +
      (l.length ? l.slice(0, 100).map(card).join("") : '<div class="card empty"><b>' + (G.tab === "open" ? "Nothing to look at" : "Nothing here yet") + "</b></div>") +
      setup() +
      '<div class="card sub eg-info"><b>What it checks</b><p>Bill photo against the typed amount · the same bill twice · an amount far from normal · fuel: litres, tank, km and price.</p><b>What it never does</b><p>It never changes or blocks anything. It can miss a mistake or warn for nothing, so you decide. Photos of salaries, staff costs and medical papers are never read.</p></div>';
  }
  function photo(k) {
    if (G.ph[k]) return Promise.resolve(G.ph[k]);
    var p = k.split("/");
    return db().collection(p[0]).doc(p[1]).get().then(function (s) { return (G.ph[k] = (s.exists && s.data().data) || ""); });
  }
  function saveCfg(v, msg) {
    return db().collection("guardcfg").doc("main").set(Object.assign({ at: Date.now(), byUid: A.st.user.uid }, v), { merge: true }).then(function () { A.toast(msg); }).catch(function (er) { A.toast(errText(er)); A.route(); });
  }
  function run() {
    if (G.busy) return;
    G.busy = true; A.route();
    A.S.callFn("guard", {}).then(function (r) { G.busy = false; A.toast(r.open ? r.open + (r.open === 1 ? " point needs you" : " points need you") : "All OK"); A.route(); })
      .catch(function (er) { G.busy = false; A.toast(/^internal$/i.test(er.message || "") ? "No answer. Open this page again in a few minutes." : errText(er), 7000); A.route(); });
  }
  document.addEventListener("click", function (ev) {
    var t = ev.target.closest && ev.target.closest("[data-g]"), im = ev.target.closest && ev.target.closest("img[data-eg]");
    if (im && im.src) { A.photoViewer(im.src, "Bill photo"); return; }
    if (!t || !can() || !document.querySelector(".eg-hero")) return;
    var g = t.getAttribute("data-g"), id = t.getAttribute("data-id");
    if (g === "tab") { G.tab = t.getAttribute("data-v"); A.route(); }
    else if (g === "run") run();
    else if (g === "on") {
      var v = on() ? { on: false } : { on: true, photos: document.getElementById("eg-photos").checked, cap: Number(document.getElementById("eg-cap").value) || 5 };
      if (v.on && !(G.cfg && G.cfg.from)) v.from = Date.now() - 31 * 864e5;
      saveCfg(v, v.on ? "EZ Guard is on. Tap Check now for the first check." : "EZ Guard is off");
    }
    else if (g === "photos") saveCfg({ photos: t.checked }, t.checked ? "Bill photos are read" : "Bill photos are not read");
    else if (g === "cap") { var c = Number(document.getElementById("eg-cap").value); if (!(c >= 1 && c <= 200)) return A.toast("Type 1 to 200."); saveCfg({ cap: c }, "Limit saved"); }
    else if (g === "ok" || g === "re") { t.disabled = true; db().collection("guard").doc(id).update({ status: g === "ok" ? "ok" : "open", okAt: g === "ok" ? Date.now() : 0 }).then(function () { A.toast(g === "ok" ? "Saved. It won't ask again." : "Back in Needs you"); }).catch(function (er) { t.disabled = false; A.toast(errText(er)); }); }
  });
  function watch(add) {
    if (!can() || G.uid === A.st.user.uid) return;
    G.uid = A.st.user.uid;
    var bad = function (er) { G.up++; if (er && er.code === "permission-denied") G.err = "The new Firebase rules are not published yet (run EZ-server-update.bat once)."; A.refresh(); };
    var ok = function (f) { return function (s) { f(s); G.up++; G.err = ""; A.refresh(); }; }, docs = function (s) { return s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); };
    add(db().collection("guardcfg").doc("main").onSnapshot(ok(function (s) { G.cfg = s.exists ? s.data() : {}; }), bad));
    add(db().collection("guard").onSnapshot(ok(function (s) { G.list = docs(s); }), bad));
    add(db().collection("guardrun").where("at", ">", 0).orderBy("at", "desc").limit(1).onSnapshot(ok(function (s) { G.runs = docs(s); }), bad));
  }
  (window.EZModules = window.EZModules || []).push({
    under: "more", bannersHigh: true,
    pages: { guard: view },
    menu: function () { return can() ? [{ href: "#/guard", label: "EZ Guard", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>', badge: open().length || "", note: "🔒 Only you · checks expenses, petty cash and fuel every morning" }] : []; },
    banners: function () {
      if (!can()) return "";
      var n = open().length;
      return n ? '<a class="banner warn banner-link" href="#/guard">🛡️ EZ Guard: ' + n + (n === 1 ? " point needs" : " points need") + " you →</a>" : "";
    },
    notify: function () { var n = can() ? open().length : 0; return { todo: n ? [{ n: n, text: n === 1 ? "EZ Guard point to look at" : "EZ Guard points to look at", href: "#/guard" }] : [], events: [] }; },
    subscribe: function (st, add) { A = window.EZApp; G.list = []; G.runs = []; G.cfg = null; G.up = 0; G.err = ""; G.uid = ""; G.ph = {}; G.add = add; watch(add); },
    afterRender: function () {
      A = window.EZApp;
      if (G.add && can() && !G.uid) watch(G.add); // the main owner is known a moment after sign in
      document.querySelectorAll("img[data-eg]:not([src])").forEach(function (g) { photo(g.getAttribute("data-eg")).then(function (d) { if (d) g.src = d; else g.remove(); }).catch(function () { g.remove(); }); });
    },
    holdRefresh: function () { return false; }
  });
})();
