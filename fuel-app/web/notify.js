/*
 * Notification bell and announcements.
 *  - The bell lists "To do" (things waiting for you) and "Updates" (what happened to your overtime, claims, expenses,
 *    new announcements). It is worked out from the data the app already has, so nothing extra is stored except the
 *    time you last opened the bell (users/{uid}.notifSeen).
 *  - announcements/{id}: title, body, audience (all | staff | office), pinned, until (date), by. Written by the office.
 * Other sections add to the bell with notify(): { todo: [{text, href, n}], events: [{at, text, href, icon}] }.
 */
(function () {
  "use strict";

  var A;
  var N = { news: [], loaded: false, acks: {} };

  function e(s) { return A.esc(s); }
  function user() { return A.st.user || {}; }
  function isOffice() { return A.isOffice(); }
  function canApprove() { return ["manager", "admin"].indexOf(user().role) >= 0; }
  function db() { return A.S.db(); }
  function mods() { return window.EZModules || []; }
  function hm(min) { min = Math.round(min || 0); var h = Math.floor(min / 60), m = min % 60; return h ? h + "h " + ("0" + m).slice(-2) + "m" : m + "m"; }
  function ago(t) {
    var s = Math.round((Date.now() - t) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400) return Math.round(s / 3600) + " h ago";
    return A.fmtDate(new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10));
  }
  function seen() {
    var u = user();
    return u.notifSeen || (u.createdAt ? Math.max(u.createdAt, Date.now() - 7 * 864e5) : Date.now() - 7 * 864e5);
  }
  function liveNews() {
    var t = A.today();
    return N.news.filter(function (n) { return !n.until || n.until >= t; }).sort(function (a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.important ? 1 : 0) - (a.important ? 1 : 0) || b.at - a.at; });
  }

  // ------------------------------------------------------------------ slider on the home screens and the dashboard

  /** Pinned ones always; others for 7 days after they were sent (or until their end date). Newest 8. */
  /** Slider settings (Company settings document, admins change them on the Announcements page). */
  function annCfg() {
    var s = A.st.settings || {};
    return { speed: [3, 5, 8, 12].indexOf(Number(s.annSpeed)) >= 0 ? Number(s.annSpeed) : 5, max: [5, 8, 12, 20].indexOf(Number(s.annMax)) >= 0 ? Number(s.annMax) : 8 };
  }
  // 7.16.10 confirm back: announcements with `confirm: true` get a "✅ Noticed – I confirm" button; annacks/{annId_uid} {annId, uid, name, at}
  function myAck(n) { return N.acks[n.id + "_" + user().uid]; }
  function needsAck(n) { return !!n.confirm && n.byUid !== user().uid && !myAck(n); }
  function officeRole(u) { return ["supervisor", "manager", "admin"].indexOf(u.role) >= 0; }
  function recipients(n) {
    var us = (A.st.users || []).filter(function (u) { return u.uid && !u.pending && u.active !== false && u.uid !== n.byUid; });
    if (n.audience === "people") return us.filter(function (u) { return (n.toUids || []).indexOf(u.uid) >= 0; });
    if (n.audience === "office") return us.filter(officeRole);
    if (n.audience === "staff") return us.filter(function (u) { return !officeRole(u); });
    return us;
  }
  function ackBox(n) {
    if (!n.confirm) return "";
    if (n.byUid !== user().uid) {
      var a = myAck(n);
      return a ? '<div class="ack-done">✓ You confirmed · ' + e(A.fmtDate(A.dateOf(a.at))) + " " + e(new Date(a.at).toTimeString().slice(0, 5)) + "</div>"
        : '<button type="button" class="btn good ack-btn" data-ack="' + e(n.id) + '">✅ Noticed – I confirm</button>';
    }
    return "";
  }
  function canSeeAcks(n) { return !!n.confirm && (isOffice() || n.byUid === user().uid); }
  function ackData(n) {
    var rs = recipients(n), yes = [], no = [];
    rs.forEach(function (u) { var a = N.acks[n.id + "_" + u.uid]; if (a) yes.push({ u: u, a: a }); else no.push(u); });
    // people who confirmed but are no longer in the list (e.g. role changed) still count
    Object.keys(N.acks).forEach(function (k) { var a = N.acks[k]; if (a.annId === n.id && !rs.some(function (u) { return u.uid === a.uid; }) && a.uid !== n.byUid) yes.push({ u: { uid: a.uid, name: a.name }, a: a }); });
    yes.sort(function (x, y) { return x.a.at - y.a.at; });
    return { yes: yes, no: no };
  }
  function ackList(n, open) {
    if (!canSeeAcks(n)) return "";
    var d = ackData(n), yes = d.yes, no = d.no;
    var tot = yes.length + no.length, pct = tot ? Math.round(yes.length / tot * 100) : 0;
    return '<details class="ack-list"' + (open ? " open" : "") + '><summary><span class="ack-sum">✅ Confirmed <b>' + yes.length + " / " + tot + "</b></span>" +
      '<span class="ack-bar"><i style="width:' + pct + '%"></i></span>' + (no.length ? '<span class="ack-wait">' + no.length + " not yet</span>" : '<span class="ack-all">Everyone ✓</span>') + "</summary>" +
      (yes.length ? '<div class="ack-h">Confirmed</div>' + yes.map(function (x) { return '<div class="ack-row yes"><span>✓ ' + e(x.u.name || "") + "</span><small>" + e(A.fmtDate(A.dateOf(x.a.at))) + " " + e(new Date(x.a.at).toTimeString().slice(0, 5)) + "</small></div>"; }).join("") : "") +
      (no.length ? '<div class="ack-h">Not yet</div>' + no.map(function (u) { return '<div class="ack-row no"><span>⏳ ' + e(u.name || "") + "</span><small>" + e(A.roleOf(u)) + "</small></div>"; }).join("") : "") + "</details>";
  }
  // 7.16.14: office / the poster see "✅ 3 / 8 confirmed" on the slide; tap = who confirmed and who not yet
  function ackPill(n) {
    var d = ackData(n), tot = d.yes.length + d.no.length;
    return '<span class="ack-slide ack-cnt' + (d.no.length ? "" : " all") + '" role="button" data-acks="' + e(n.id) + '">✅ ' + d.yes.length + " / " + tot + " confirmed</span>";
  }
  function isPhoto(p) { return typeof p === "string" && p.indexOf("data:image/") === 0; }
  function slideNews() {
    var weekAgo = Date.now() - 7 * 864e5;
    return liveNews().filter(function (n) { return n.pinned || n.important || n.at > weekAgo; }).slice(0, annCfg().max);
  }
  function slider() {
    var list = slideNews();
    if (!list.length) return "";
    return '<div class="ann"><div class="ann-track" id="ann-track">' + list.map(function (n, i) {
      var kind = n.important ? "ann-imp" : n.pinned ? "ann-pin" : "ann-norm"; // own names: ".pin" is the map marker style
      var tag = (n.pinned ? '<span class="ann-tag">📌 Pinned</span>' : "") + (n.important ? '<span class="ann-tag imp">⚠ Important</span>' : "") + (!n.pinned && !n.important ? '<span class="ann-tag">📢 Announcement</span>' : "");
      var bg = isPhoto(n.photo) ? ' style="background-image:linear-gradient(180deg, rgba(0,0,0,.15) 0%, rgba(0,0,0,.72) 100%),url(\'' + n.photo + '\')"' : "";
      return '<a class="ann-slide ' + kind + (bg ? " has-photo" : "") + '"' + bg + ' href="#/news" aria-label="Announcement ' + (i + 1) + " of " + list.length + '"><div class="ann-top">' + tag + '<span class="ann-when">' + e(ago(n.at)) + "</span></div>" +
        '<div class="ann-title">' + e(n.title) + "</div>" + (n.body ? '<div class="ann-body">' + e(n.body) + "</div>" : "") +
        '<div class="ann-foot"><span>' + e(n.byName || "") + "</span><span>" + (needsAck(n) ? '<span class="ack-slide" role="button" data-ack="' + e(n.id) + '">✅ Tap to confirm</span>' : canSeeAcks(n) ? ackPill(n) : "Read more →") + "</span></div></a>";
    }).join("") + "</div>" + (list.length > 1 ? '<div class="ann-dots">' + list.map(function (n, i) { return '<button type="button" class="ann-dot" data-ann="' + i + '" aria-label="Show announcement ' + (i + 1) + '"></button>'; }).join("") + "</div>" : "") + "</div>";
  }
  /** Plays the slider: moves to the next announcement every 5 s (right to left, like turning pages), stops while touched. */
  function playSlider() {
    var tr = document.getElementById("ann-track");
    if (!tr || tr.__play) return;
    tr.__play = true;
    var n = tr.children.length, dots = tr.parentNode.querySelectorAll(".ann-dot"), hold = 0;
    var idx = function () { return Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth)); };
    var mark = function () { var k = idx(); N.slide = k; dots.forEach(function (d, i) { d.classList.toggle("on", i === k); }); };
    var go = function (k, smooth) { tr.scrollTo({ left: k * tr.clientWidth, behavior: smooth ? "smooth" : "auto" }); };
    if (N.slide && N.slide < n) go(N.slide, false);
    mark();
    tr.addEventListener("scroll", function () { clearTimeout(tr.__t); tr.__t = setTimeout(mark, 80); }, { passive: true });
    ["touchstart", "mousedown"].forEach(function (ev) { tr.addEventListener(ev, function () { hold = Date.now(); }, { passive: true }); });
    dots.forEach(function (d) { d.addEventListener("click", function () { hold = Date.now(); go(Number(d.getAttribute("data-ann")), true); }); });
    if (n < 2) return;
    // 7.16.15: each slide stays its full time from the moment it shows (the old fixed interval could move on after 1–2 s);
    // a slide asking me to confirm stays until I confirm or swipe; a slide with the "confirmed" count stays twice as long
    var cur = idx(), since = Date.now();
    var timer = setInterval(function () {
      if (!document.body.contains(tr)) { clearInterval(timer); return; }
      var k = idx();
      if (k !== cur) { cur = k; since = Date.now(); }
      if (document.hidden || Date.now() - hold < 12000) { since = Date.now(); return; }
      var sl = tr.children[k], wait = annCfg().speed * 1000;
      if (sl && sl.querySelector("[data-ack]")) return;
      if (sl && sl.querySelector("[data-acks]")) wait = Math.max(10000, wait * 2);
      if (Date.now() - since < wait) return;
      go((k + 1) % n, true); since = Date.now();
    }, 500);
  }

  // ------------------------------------------------------------------ what the bell shows

  function collect() {
    var st = A.st, me = user().uid, todo = [], events = [];
    var CLAIM = { verify: "verified", approve: "approved", pay: "marked paid", "return": "returned", reject: "rejected", unpay: "set back to approved", received: "payment received – signed" };
    if (isOffice()) {
      var ots = (st.allOt || []).filter(function (o) { return A.otStep && A.otStep(o); });
      var ot = ots.length, kind = ot ? A.otStep(ots[0]) : "";
      if (ot) todo.push({ n: ot, text: "overtime day" + (ot > 1 ? "s" : "") + (kind === "check" ? " to check" : kind === "ceo" ? " to approve (CEO)" : " to add to payroll"), href: "#/time/ot" });
      var cl = (st.all || []).filter(function (c) {
        if (c.ownerUid === me) return false;
        if (user().role === "supervisor") return c.status === "submitted";
        return c.status === "submitted" || c.status === "verified";
      }).length;
      if (cl) todo.push({ n: cl, text: "fuel claim" + (cl > 1 ? "s" : "") + " to " + (user().role === "supervisor" ? "verify" : "approve"), href: "#/claims" });
      if (canApprove()) {
        var pay = (st.all || []).filter(function (c) { return c.status === "approved" && c.ownerUid !== me; }).length;
        if (pay) todo.push({ n: pay, text: "approved fuel claim" + (pay > 1 ? "s" : "") + " to pay", href: "#/claims" });
      }
      if (A.isAdmin()) {
        var gone = (st.users || []).filter(function (u) { return u.deleteRequested; }).length;
        if (gone) todo.push({ n: gone, text: gone > 1 ? "people asked to delete their account" : "person asked to delete their account", href: "#/users" });
      }
      if (A.canAllow && A.canAllow()) {
        var wait = (st.users || []).filter(function (u) { return u.pending && u.active === false; }).length;
        if (wait) todo.push({ n: wait, text: "new account" + (wait > 1 ? "s" : "") + " waiting to be allowed", href: A.isAdmin() ? "#/users" : "#/home" });
      }
    }
    (st.mine || []).forEach(function (c) {
      if (c.status === "paid" && !c.receivedAt && c.ownerUid === me && A.S && A.S.receiveClaim && (c.paidAt || 0) >= new Date("2026-12-10T00:00:00+03:00").getTime()) todo.push({ n: 1, text: "confirm you received the payment for fuel claim " + (c.claimNo || ""), href: "#/claim/" + c.id });
      if (c.status === "returned" && c.ownerUid === me) todo.push({ n: 1, text: "fuel claim " + (c.claimNo || "") + " was returned to you", href: "#/claim/" + c.id });
      (c.history || []).forEach(function (h) {
        if (!h.at || h.byUid === me || h.byUid === "me" || !CLAIM[h.action]) return;
        events.push({ at: h.at, icon: "⛽", text: "Fuel claim " + (c.claimNo || "") + " " + CLAIM[h.action] + (h.byName ? " by " + h.byName : "") + (h.note ? ": " + h.note : ""), href: "#/claim/" + c.id });
      });
    });
    (st.ot || []).forEach(function (o) {
      if (!o.decidedAt || o.decidedByUid === me) return;
      var what = o.status === "approved" ? "approved" + (o.approvedMin !== undefined && o.approvedMin !== o.otMin ? " (changed to " + hm(o.approvedMin) + ")" : "") : o.status === "rejected" ? "rejected" : o.status;
      events.push({ at: o.decidedAt, icon: "⏱", text: "Overtime on " + A.fmtDate(o.date) + " " + what + (o.decidedBy ? " by " + o.decidedBy : "") + (o.note ? ": " + o.note : ""), href: "#/time" });
    });
    liveNews().filter(needsAck).forEach(function (n) { todo.push({ text: "Please confirm you noticed: " + n.title, href: "#/news", n: "✅" }); });
    liveNews().forEach(function (n) {
      if (n.byUid === me) return;
      events.push({ at: n.at, icon: "📢", text: n.title, href: "#/news" });
    });
    mods().forEach(function (md) {
      if (!md.notify) return;
      try {
        var r = md.notify() || {};
        (r.todo || []).forEach(function (t) { todo.push(t); });
        (r.events || []).forEach(function (x) { events.push(x); });
      } catch (x) {}
    });
    var since = Date.now() - 30 * 864e5;
    events = events.filter(function (x) { return x.at > since; }).sort(function (a, b) { return b.at - a.at; });
    return { todo: todo, events: events, unread: events.filter(function (x) { return x.at > seen(); }).length };
  }

  function count() {
    var c = collect();
    return c.unread + c.todo.reduce(function (a, t) { return a + (Number(t.n) || 1); }, 0); // t.n may be a sign like "✅"
  }

  function viewBell() {
    var c = collect(), s = seen();
    var h = "<h1>Notifications</h1>";
    h += '<div class="section-title"><h2>To do</h2></div>' + (c.todo.length ? '<div class="card flush list">' + c.todo.map(function (t) {
      return '<a class="item" href="' + t.href + '"><span class="n-badge">' + (t.n || "!") + '</span><div class="main"><b>' + e(t.text) + "</b></div><span class=\"link\">Open</span></a>";
    }).join("") + "</div>" : '<div class="card empty"><b>Nothing waiting for you</b></div>');
    h += '<div class="section-title"><h2>Updates</h2><span class="sub" style="margin:0">last 30 days</span></div>' + (c.events.length ? '<div class="card flush list">' + c.events.map(function (x) {
      return '<a class="item' + (x.at > s ? " unread" : "") + '" href="' + x.href + '"><span class="n-ic">' + x.icon + '</span><div class="main"><b>' + e(x.text) + "</b><span>" + e(ago(x.at)) + "</span></div></a>";
    }).join("") + "</div>" : '<div class="card empty"><b>No updates yet</b></div>');
    return h;
  }

  // ------------------------------------------------------------------ announcements

  function canPost() { return isOffice(); }
  function canEditNews(n) { return A.isAdmin() || n.byUid === user().uid; }

  function viewNews() {
    var list = liveNews(), old = N.news.filter(function (n) { return list.indexOf(n) < 0; });
    var h = '<a class="link back-link" href="#/more">← More</a><div class="spread"><h1>Announcements</h1>' + (canPost() ? '<button class="btn small primary" data-na="new">+ New</button>' : "") + "</div>" +
      '<p class="sub">Messages from the office to staff.</p>';
    if (A.isAdmin()) {
      var c = annCfg();
      h += '<div class="card spread ann-set" style="margin-bottom:12px"><b>🎞 Slider</b><span class="row" style="gap:10px;flex-wrap:wrap">' +
        '<label class="row" style="gap:6px;align-items:center">Speed <select data-annset="annSpeed">' + [[3, "3 s – fast"], [5, "5 s"], [8, "8 s"], [12, "12 s – slow"]].map(function (o) { return '<option value="' + o[0] + '"' + (c.speed === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></label>" +
        '<label class="row" style="gap:6px;align-items:center">Show up to <select data-annset="annMax">' + [5, 8, 12, 20].map(function (o) { return '<option value="' + o + '"' + (c.max === o ? " selected" : "") + ">" + o + "</option>"; }).join("") + "</select></label></span></div>";
    }
    if (!list.length) h += '<div class="card empty"><b>' + (N.loaded ? "No announcements" : "Loading…") + "</b></div>";
    h += list.map(newsCard).join("");
    if (canPost() && old.length) h += '<div class="section-title"><h2>Ended</h2></div>' + old.sort(function (a, b) { return b.at - a.at; }).map(newsCard).join("");
    return h;
  }
  function newsCard(n) {
    var aud = n.audience === "people" ? "To: " + (n.toNames || []).join(", ") : { all: "Everyone", staff: "Staff and drivers", office: "Office only" }[n.audience || "all"];
    return '<div class="card stack news' + (n.pinned ? " pinned" : "") + (n.important ? " important" : "") + '"><div class="spread"><b class="news-t">' + (n.important ? "⚠ " : "") + (n.pinned ? "📌 " : "📢 ") + e(n.title) + "</b>" +
      (canEditNews(n) ? '<span class="row"><button class="link" data-na="edit" data-id="' + e(n.id) + '">Edit</button><button class="link" data-na="del" data-id="' + e(n.id) + '">Delete</button></span>' : "") + "</div>" +
      (isPhoto(n.photo) ? '<div class="news-imgw"><img class="news-img" alt="" src="' + n.photo + '" data-act="photo-view" data-title="' + A.esc(n.title || "") + '"><span class="news-zoom">🔍 Tap to open</span></div>' : "") +
      (n.body ? '<div class="news-b">' + e(n.body) + "</div>" : "") +
      '<div class="sub row" style="margin:0;font-size:12.5px;gap:8px;align-items:center">' + (A.avatar ? A.avatar({ uid: n.byUid, name: n.byName }, "span", ' style="width:26px;height:26px;font-size:11px"') : "") + e(n.byName || "") + " · " + e(ago(n.at)) + (isOffice() ? " · " + e(aud) : "") + (n.until ? " · until " + e(A.fmtDate(n.until)) : "") + "</div>" + ackBox(n) + ackList(n) + "</div>";
  }
  function newsSheet(n) {
    n = n || { audience: "all" };
    A.sheet('<h2 style="margin:0 0 12px">' + (n.id ? "Edit announcement" : "New announcement") + '</h2><form id="news-form" class="stack" novalidate>' +
      A.field("title", "Title", "text", n.title || "", 'required placeholder="e.g. Friday 5 Dec: holiday"') +
      '<div class="field"><label for="f-nbody">Message</label><textarea id="f-nbody" name="body" rows="5">' + e(n.body || "") + "</textarea></div>" +
      '<div class="grid2"><div class="field"><label for="f-aud">Who sees it</label><select id="f-aud" name="audience">' +
      [["all", "Everyone"], ["staff", "Staff and drivers"], ["office", "Office only"], ["people", "Chosen people"]].map(function (o) { return '<option value="' + o[0] + '"' + (n.audience === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") +
      "</select></div>" + '<div class="field"><label for="f-until">Show until (optional)</label><input id="f-until" name="until" type="date" value="' + e(n.until || "") + '">' +
      '<button type="button" class="link" data-na="today" style="align-self:flex-start;margin-top:4px">Today only</button></div></div>' +
      '<div class="pick-list" id="n-people"' + (n.audience === "people" ? "" : " hidden") + ">" + (A.st.users || []).filter(function (u) { return !u.pending && u.active !== false && u.uid !== user().uid; })
        .sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); }).map(function (u) {
          return '<label class="pick"><input type="checkbox" name="to" value="' + e(u.uid) + '"' + ((n.toUids || []).indexOf(u.uid) >= 0 ? " checked" : "") + "><span><b>" + e(u.name) + "</b><span>" + e(A.roleOf(u)) + "</span></span></label>";
        }).join("") + "</div>" +
      '<div class="field"><label>Photo (optional)</label><div class="ann-ph" id="n-ph">' + (isPhoto(n.photo) ? '<img alt="" src="' + n.photo + '">' : "") + "</div>" +
      '<span class="row" style="gap:8px"><label class="btn small">' + (isPhoto(n.photo) ? "Change photo" : "📷 Add photo") + '<input type="file" accept="image/*" id="n-file" data-crop hidden></label>' +
      '<button type="button" class="btn small" id="n-ph-x"' + (isPhoto(n.photo) ? "" : " hidden") + ">Remove</button></span></div>" +
      '<label class="check"><input type="checkbox" name="pinned"' + (n.pinned ? " checked" : "") + "><span>📌 Pin it: stays in the slider on everyone's Home screen until you unpin it</span></label>" +
      '<label class="check"><input type="checkbox" name="important"' + (n.important ? " checked" : "") + "><span>⚠ Important: red, shown first, and an urgent pop-up on phones</span></label>" +
      '<label class="check"><input type="checkbox" name="confirm"' + (n.confirm ? " checked" : "") + "><span>✅ Ask them to confirm: each person taps “Noticed – I confirm” and you see who did</span></label>" +
      '<div id="n-msg" class="banner bad" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" type="submit">' + (n.id ? "Save" : "Send") + "</button></div></form>", function (box, close) {
      box.querySelector("#f-aud").addEventListener("change", function () { box.querySelector("#n-people").hidden = this.value !== "people"; });
      var photo = isPhoto(n.photo) ? n.photo : "";
      var showPh = function () { box.querySelector("#n-ph").innerHTML = photo ? '<img alt="" src="' + photo + '">' : ""; box.querySelector("#n-ph-x").hidden = !photo; };
      box.querySelector("#n-file").addEventListener("change", function () {
        if (!this.files || !this.files[0]) return;
        A.compressImage(this.files[0], 1000, 200000).then(function (d) { photo = d; showPh(); }).catch(function (x) { A.toast(x.message); });
      });
      box.querySelector("#n-ph-x").addEventListener("click", function () { photo = ""; showPh(); });
      box.querySelector("#news-form").addEventListener("submit", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var f = ev.target, title = f.title.value.trim();
        if (!title) { var m = f.querySelector("#n-msg"); m.hidden = false; m.textContent = "Please write a title."; return; }
        var data = { title: title, body: f.body.value.trim(), audience: f.audience.value, until: f.until.value, pinned: f.pinned.checked, important: f.important.checked, confirm: f.confirm.checked, photo: photo, updatedAt: Date.now(), toUids: [], toNames: [] };
        if (data.audience === "people") {
          f.querySelectorAll('[name="to"]:checked').forEach(function (i) {
            data.toUids.push(i.value);
            var u = (A.st.users || []).filter(function (x) { return x.uid === i.value; })[0];
            data.toNames.push(u ? u.name : "");
          });
          if (!data.toUids.length) { var m2 = f.querySelector("#n-msg"); m2.hidden = false; m2.textContent = "Please choose who gets it."; return; }
        }
        var p;
        if (n.id) p = db().collection("announcements").doc(n.id).update(data);
        else {
          data.at = Date.now(); data.byUid = user().uid; data.byName = user().name;
          p = db().collection("announcements").add(data);
        }
        f.querySelector("button[type=submit]").disabled = true;
        p.then(function () {
          if (!n.id && A.ping) {
            var to = data.audience === "people" ? data.toUids : [{ all: "_all", staff: "_staff", office: "_office" }[data.audience]];
            A.ping(to, { title: (data.important ? "⚠ " : "📢 ") + data.title, body: data.body, href: "#/news", prio: data.important ? "high" : "" });
          }
          close(); A.toast(n.id ? "Saved" : "Announcement sent");
        }).catch(function (x) { f.querySelector("button[type=submit]").disabled = false; A.toast(A.S.friendly(x).message); });
      });
    });
  }

  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!A || !t.getAttribute || !t.getAttribute("data-annset") || !A.isAdmin()) return;
    var c = JSON.parse(JSON.stringify(A.st.settings || {}));
    c[t.getAttribute("data-annset")] = Number(t.value);
    A.st.settings = c;
    A.S.saveSettings(c).then(function () { A.toast("Slider updated"); }).catch(function (x) { A.toast(x.message); });
  });
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-ack]");
    if (b && A) {
      ev.preventDefault(); ev.stopPropagation(); // on the slider it sits inside the link: confirm in one tap, stay on Home
      if (b.disabled || b.getAttribute("data-busy")) return;
      var u = user(), aid = b.getAttribute("data-ack"), was = b.textContent;
      b.disabled = true; b.setAttribute("data-busy", "1"); b.textContent = "Saving…";
      db().collection("annacks").doc(aid + "_" + u.uid).set({ annId: aid, uid: u.uid, name: u.name || "", at: Date.now() })
        .then(function () { A.toast("Confirmed ✓"); }).catch(function (x) { b.disabled = false; b.removeAttribute("data-busy"); b.textContent = was;
          A.toast(x && x.code === "permission-denied" ? "Could not confirm: the new Firebase rules are not published yet – tell EZ Management." : A.S.friendly(x).message); });
      return;
    }
    var ak = ev.target.closest("[data-acks]");
    if (ak && A) {
      ev.preventDefault(); ev.stopPropagation();
      var an = N.news.filter(function (x) { return x.id === ak.getAttribute("data-acks"); })[0];
      if (an) A.sheet('<h2 style="margin:0 0 4px">' + e(an.title) + '</h2><p class="sub">Who confirmed they noticed it</p>' + ackList(an, true) +
        '<div class="btn-row" style="margin-top:12px"><a class="btn" href="#/news" data-close>Open announcements</a><button class="btn" type="button" data-close>Close</button></div>', function () {});
      return;
    }
    var el = ev.target.closest("[data-na]");
    if (!el || !A) return;
    var a = el.getAttribute("data-na"), id = el.getAttribute("data-id"), n = N.news.filter(function (x) { return x.id === id; })[0];
    if (a === "today") { var u = document.getElementById("f-until"); if (u) u.value = A.today(); }
    else if (a === "new") newsSheet(null);
    else if (a === "edit" && n) newsSheet(n);
    else if (a === "del" && n) {
      A.sheet('<h2 style="margin:0 0 8px">Delete this announcement?</h2><p class="sub">' + e(n.title) + '</p><div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="n-del-go">Delete</button></div>', function (box, close) {
        box.querySelector("#n-del-go").addEventListener("click", function () {
          db().collection("announcements").doc(id).delete().then(function () { close(); A.toast("Deleted"); }).catch(function (x) { A.toast(A.S.friendly(x).message); });
        });
      });
    }
  });

  // ------------------------------------------------------------------ registration

  var markTimer;
  window.EZBell = { count: function () { A = window.EZApp; try { return count(); } catch (x) { return 0; } } };

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      notif: function () { A = window.EZApp; return viewBell(); },
      news: function () { A = window.EZApp; return viewNews(); }
    },
    menu: function () {
      A = window.EZApp;
      var s = seen(), unread = liveNews().filter(function (n) { return n.at > s && n.byUid !== user().uid; }).length;
      return [{ href: "#/news", label: "Announcements", icon: A.ICON.bell, note: canPost() ? "Send a message to staff" : "Messages from the office", badge: unread || "" }];
    },
    bannersFirst: true,
    banners: function () {
      A = window.EZApp;
      // the announcement slider: pinned and important ones, and everything from the last 7 days
      return slider();
    },
    afterRender: function (page) {
      A = window.EZApp;
      playSlider();
      // opening the bell or the announcements marks everything as seen (after a moment, so the "new" marks are visible first)
      clearTimeout(markTimer);
      if (page === "notif" || page === "news") {
        markTimer = setTimeout(function () {
          if (["notif", "news"].indexOf((location.hash.split("/")[1] || "")) < 0) return;
          A.S.updateProfile({ notifSeen: Date.now() }).catch(function () {});
        }, 2500);
      }
    },
    subscribe: function (st, add) {
      A = window.EZApp;
      N.news = [];
      N.loaded = false;
      N.acks = {};
      var ackSnap = function (s) { var m = {}; s.docs.forEach(function (d) { m[d.id] = d.data(); }); N.acks = m; A.refresh(); };
      add((isOffice() ? db().collection("annacks").where("at", ">", Date.now() - 120 * 864e5) : db().collection("annacks").where("uid", "==", user().uid)).onSnapshot(ackSnap, function () {}));
      // staff: messages for everyone / staff, plus those sent to them by name
      var parts = { a: [], b: [] }, merge = function () {
        var seen = {};
        N.news = parts.a.concat(parts.b).filter(function (x) { if (seen[x.id]) return false; seen[x.id] = 1; return true; });
        N.loaded = true;
        A.refresh();
      };
      var docs = function (s) { return s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); };
      if (isOffice()) add(db().collection("announcements").onSnapshot(function (s) { parts.a = docs(s); merge(); }, function () { N.loaded = true; }));
      else {
        add(db().collection("announcements").where("audience", "in", ["all", "staff"]).onSnapshot(function (s) { parts.a = docs(s); merge(); }, function () { N.loaded = true; }));
        add(db().collection("announcements").where("toUids", "array-contains", user().uid).onSnapshot(function (s) { parts.b = docs(s); merge(); }, function () {}));
      }
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
