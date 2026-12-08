/* EZ-STORAGES – App settings (8.7.9, owner: "two formats selectable, only me and Harichandra, a separate settings option").
   Only the main owner opens it (8.7.10: not the second owners); rules: settings/appcfg write isMainOwner().
   settings/appcfg {whFormat: "photos" | "standard", at, by, byUid} – read by every active person (warehouse.js watches it). */
(function () {
  "use strict";
  var A;
  var K = { cfg: null, unsub: null, uid: "", err: "" };
  var FMT = [
    { id: "standard", n: "1", title: "Standard", text: "Common photos of the goods only (as before). PDF: goods table, then the photos 2 per page.",
      art: '<div class="as-art"><i class="t"></i><i class="t"></i><i class="t"></i><i class="t"></i><b class="p"></b><b class="p"></b></div>' },
    { id: "photos", n: "2", title: "Photo for each item", text: "Every goods line has its own 📷 photo. The note and the PDF show each item's photo beside it, plus the common photos.",
      art: '<div class="as-art two"><span><b class="p s"></b><i class="t"></i></span><span><b class="p s"></b><i class="t"></i></span><span><b class="p s"></b><i class="t"></i></span></div>' }
  ];
  function e(s) { return A.esc(s); }
  function can() { return !!(A && A.isMainOwner && A.isMainOwner()); } // owner: "only me" (not the second owners)
  function watch() {
    var uid = (A.st.user || {}).uid || "";
    if (K.unsub && K.uid === uid) return;
    if (K.unsub) K.unsub();
    K.uid = uid;
    K.unsub = A.S.db().collection("settings").doc("appcfg").onSnapshot(function (s) { K.cfg = s.exists ? s.data() : {}; K.err = ""; A.refresh(); },
      function (x) { K.err = x.message; K.cfg = {}; A.refresh(); });
  }
  function view() {
    if (!can()) return '<div class="card empty"><b>Only the owner can open App settings</b></div>';
    watch();
    if (!K.cfg) return '<h1>⚙️ App settings</h1><div class="card empty">Loading…</div>';
    var cur = K.cfg.whFormat === "standard" ? "standard" : "photos";
    return '<h1>⚙️ App settings</h1><p class="sub">🔒 Only you (the owner) see this page. Changes reach every phone at once.</p>' +
      (K.err ? '<div class="banner bad">' + e(K.err) + "</div>" : "") +
      '<div class="section-title"><h2>📦 Goods IN / OUT note format</h2></div>' +
      '<div class="as-fmts">' + FMT.map(function (f) {
        return '<button type="button" class="card as-fmt' + (cur === f.id ? " on" : "") + '" data-as="fmt" data-v="' + f.id + '">' +
          '<span class="as-num">' + f.n + "</span>" + f.art + '<b class="as-tt">' + e(f.title) + "</b><span class=\"as-tx\">" + e(f.text) + "</span>" +
          '<span class="as-pick">' + (cur === f.id ? "✓ In use" : "Use this format") + "</span></button>";
      }).join("") + "</div>" +
      (K.cfg.at ? '<p class="sub" style="font-size:12.5px">Last changed by ' + e(K.cfg.by || "") + " · " + e(A.fmtDate(A.dateOf(K.cfg.at))) + "</p>" : "") +
      '<p class="sub" style="font-size:12.5px">Notes already saved keep their item photos. With Standard, item photos of older notes go to the photo pages of the PDF.</p>';
  }
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-as]");
    if (!el || !A || !can()) return;
    var v = el.getAttribute("data-v");
    if ((K.cfg || {}).whFormat === v || (!(K.cfg || {}).whFormat && v === "photos")) return;
    A.S.db().collection("settings").doc("appcfg").set({ whFormat: v, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, { merge: true })
      .then(function () { A.toast("Format " + (v === "standard" ? "1 · Standard" : "2 · Photo for each item") + " is now used by everyone"); })
      .catch(function (x) { A.toast(/permission/i.test(x.message) ? "The new Firebase rules are not published yet" : x.message); });
  });
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { appset: function () { A = window.EZApp; return view(); } },
    menu: function () {
      A = window.EZApp;
      return can() ? [{ href: "#/appset", label: "App settings", icon: A.ICON.grid || A.ICON.list, note: "🔒 Only you · goods note format" }] : [];
    },
    holdRefresh: function () { return false; }
  });
})();
