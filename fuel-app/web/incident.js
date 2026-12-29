/*
 * 8.9.207 Staff incident reports (owner: "one of our staff fell and we took him to hospital … if this happens we have to make a report, the report has
 * to be followed, and if the doctor gives rest or sick leave it follows our leave format; pictures or documents attached").
 *
 * Leave page → "🩹 Staff incident reports": #/inc, #/inc/new, #/inc/edit/<id>, #/inc/x/<id>
 *   incidents/{id} INC-YYYY-NNNN (expcounters/inc-YYYY) {uid ("" = not in the app, e.g. outside labour), name, employeeId, date, time, wh, whName, spot, duty yes|no|way,
 *                  kind, what, injury, witness, firstAid, hosp {went, name, by, time}, docs [{id, k photo|pdf, ids, name, size, cat, at, by}],
 *                  log [{id, kind visit|note, date, hospital, advice, from, to, next, note, at, by, byUid}], rest {from, to} | null, next (date of the next visit), leaveId,
 *                  cause, fix, fixUid, fixName, fixDue, fixDone, status open|closed, closedBy…, closedSig, closeNote, history, byUid, byName, at, updatedAt}
 *   incfiles/{id}  {inc, data, ownerUid, createdAt} – photos, and PDFs in parts
 * Private (medical): only managers and above, HR, and the supervisor who made the report. Closed and signed by a manager or above, never the person's own.
 * The sick leave is a normal leave (EZLeave.give): same approval, signature and PDF; this report only keeps its id.
 */
(function () {
  "use strict";
  var A = null, I = { list: [], loaded: false, err: "", tab: "open", ph: [], pc: {} };
  var KINDS = ["Fall", "Slip / trip", "Hit by an object", "Lifting / back pain", "Cut", "Forklift / vehicle", "Felt sick", "Other"];
  var WORK = ["Loading / unloading", "Forklift", "Moving / stacking goods", "Packing", "Driving / delivery", "Cleaning", "Maintenance / repair", "Office work", "Other"];
  var DUTY = { yes: "Yes, during work", way: "On the way to / from work", no: "No, outside work" };
  var ADV = { fit: "Fit to work", rest: "Rest / sick leave", light: "Light work only", stay: "Stays in hospital", wait: "Waiting for results" };
  var CATS = ["Medical paper", "Place / injury photo", "Hospital receipt", "Other"];
  var MAX = 6;

  function e(s) { return A.esc(s); }
  function me() { return A.st.user || {}; }
  function db() { return A.S.db(); }
  function FV() { return window.firebase.firestore.FieldValue; }
  function now() { return Date.now(); }
  function hr() { return me().hr === true || me().ceo === true; }
  function all() { return A.canApprove() || hr(); }
  function can() { A = A || window.EZApp; return !!(A && A.st.user && A.isOffice()); }
  function find(id) { return I.list.filter(function (x) { return x.id === id; })[0] || null; }
  function back(h, l) { return '<a class="link back-link" href="' + h + '">← ' + l + "</a>"; }
  function staff() { return (A.st.users || []).filter(function (u) { return !u.pending && u.active !== false; }).sort(function (a, c) { return (a.name || "").localeCompare(c.name || ""); }); }
  function userOf(uid) { return (A.st.users || []).filter(function (u) { return u.uid === uid; })[0] || null; }
  function whs() { return (A.tcfg().warehouses || []).map(function (w) { return [w.id, w.name]; }).concat([["office", "Office"], ["accom", "Staff accommodation"], ["road", "Outside / on the road"]]); }
  function whName(id) { var w = whs().filter(function (x) { return x[0] === id; })[0]; return w ? w[1] : id || ""; }
  function uidNew() { return Math.random().toString(36).slice(2, 10); }
  function days(f, t) { return Math.round((new Date(t + "T12:00:00") - new Date(f + "T12:00:00")) / 864e5) + 1; }
  function hist(what, note) { var h = { what: what, by: me().name || "", at: now() }; if (note) h.note = note; return h; }
  function errTxt(er) { return er && er.code === "permission-denied" ? "Not saved: the new Firebase rules are not published yet (run EZ-server-update.bat once), or this report is closed." : A.S.friendly(er).message; }
  function L() { return window.EZLeave || {}; }
  function leaveOf(x) { return x.leaveId && L().info ? L().info(x.leaveId) : null; }
  function visits(x) { return (x.log || []).filter(function (l) { return l.kind === "visit"; }); }

  /** what still has to be done: [text, tone, due now] */
  function todos(x) {
    if (x.status !== "open") return [];
    var t = A.today(), o = [], lv = leaveOf(x);
    if (x.hosp && x.hosp.went && !visits(x).length) o.push(["Add the doctor's result", "warn", true]);
    if (x.next) o.push([(x.next < t ? "Hospital visit was on " : x.next === t ? "Hospital visit today: " : "Next hospital visit: ") + A.fmtDate(x.next) + (x.next <= t ? " – add the result" : ""), x.next <= t ? "bad" : "info", x.next <= t]);
    if (x.rest && x.uid && (!lv || lv.status === "cancelled" || lv.status === "rejected")) o.push([x.leaveId && !lv ? "Sick leave: loading…" : "The doctor gave rest: make the sick leave", "warn", !(x.leaveId && !lv)]);
    else if (x.rest && lv && lv.status === "pending") o.push(["The sick leave is waiting for approval", "warn", true]);
    else if (x.rest && lv && lv.end < x.rest.to) o.push(["The doctor's rest is until " + A.fmtDate(x.rest.to) + " but the leave ends " + A.fmtDate(lv.end) + ": extend the leave", "bad", true]);
    if (x.fix && !x.fixDone) o.push(["Prevention not done yet: " + x.fix + (x.fixName ? " · " + x.fixName : "") + (x.fixDue ? " · by " + A.fmtDate(x.fixDue) : ""), x.fixDue && x.fixDue < t ? "bad" : "info", !!(x.fixDue && x.fixDue <= t)]);
    return o;
  }
  // ---- who follows and closes a report: the people chosen for the warehouse where it happened (Leave → Staff warehouses and who signs),
  // kept on the report as whTo; nobody chosen there (or office, road …) = any manager. EZ Management always. Never the person it is about.
  function to(x) { return x.whTo || []; }
  function toNames(x) { var l = to(x).filter(function (u) { return u !== x.uid; }).map(function (u) { return (userOf(u) || {}).name || (L().name ? L().name(u) : ""); }).filter(Boolean); return l.length ? l.join(" / ") : to(x).length ? "EZ Management" : "any manager"; }
  function canClose(x) { return x.uid !== me().uid && (A.canPeople() || (to(x).length ? to(x).indexOf(me().uid) >= 0 : A.canApprove())); }
  function forMe(x) { return A.canPeople() || hr() || x.byUid === me().uid || (to(x).length ? to(x).indexOf(me().uid) >= 0 : A.canApprove()); }
  /** tells the warehouse's people and the reporter about each step – never the injury or what the doctor wrote */
  function step(x, what, more, skip) {
    var l = to(x).filter(function (u) { return u !== x.uid; }), by = userOf(x.byUid);
    l = l.length ? l.slice() : [to(x).length ? "_admin" : "_managers"];
    if (l.indexOf(x.byUid) < 0 && (l[0] !== "_managers" || (by && by.role === "supervisor"))) l.push(x.byUid);
    l = l.filter(function (u) { return u !== me().uid && (skip || []).indexOf(u) < 0; });
    if (l.length) A.ping(l, { title: "🩹 " + x.name + ": " + what, body: x.no + " · " + x.whName + (more ? " · " + more : "") + " · by " + (me().name || ""), href: "#/inc/x/" + x.id });
  }
  function due() { return I.list.filter(function (x) { return forMe(x) && x.status === "open" && todos(x).some(function (o) { return o[2]; }); }); }
  function chip(x) { return '<span class="status ' + (x.status === "closed" ? "good" : "warn") + '">' + (x.status === "closed" ? "Closed" : "Open") + "</span>"; }

  // ------------------------------------------------------------------ photos and documents (not saved yet: I.ph = [{d: photo data URL | {name, size, data}, cat}])
  function picker(cat) {
    return '<div class="field"><label for="in-cat">Kind of photo / document</label><select id="in-cat" data-nosearch>' + CATS.map(function (c) { return "<option" + (c === cat ? " selected" : "") + ">" + c + "</option>"; }).join("") + "</select></div>" +
      '<div class="wh-photos" id="in-ph"></div><div class="row" style="flex-wrap:wrap;gap:8px"><label class="btn small primary">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-in-file="1" hidden></label>' +
      '<label class="btn small">Choose photo / PDF<input type="file" accept="image/*,application/pdf,.pdf" multiple data-in-file="1" hidden></label></div>';
  }
  // 8.9.207 ✨ a draft of what the place photos show (ai.js). Only with a tap; medical papers and receipts are never sent
  function autoOn() { return !!(window.EZAI && EZAI.incident && EZAI.on()); }
  function placeNew() { return I.ph.filter(function (p) { return typeof p.d === "string" && p.cat === CATS[1]; }).map(function (p) { return p.d; }); }
  function placeOld(x) { return (x.docs || []).filter(function (d) { return d.k === "photo" && d.cat === CATS[1]; }).slice(-3); }
  function drawAuto(html) { var b = document.getElementById("in-auto"); if (b) b.innerHTML = !autoOn() || !placeNew().length ? "" : html || '<button type="button" class="btn small" data-ia="auto">✨ Explain from the photo</button>'; }
  function autoForm() {
    var f = document.getElementById("inc-form"), n = I.autoN = (I.autoN || 0) + 1, V = function (k) { return f[k].value.trim(); };
    drawAuto('<span class="ai-wait"><i></i>✨ Looking at the photo…</span>');
    EZAI.incident(placeNew().slice(-3), { kind: V("kind"), work: V("duty") !== "yes" ? "" : V("work") === "Other" ? V("wother") : V("work"), place: [whName(V("wh")), V("spot")].filter(Boolean).join(", ") }).then(function (t) {
      if (n !== I.autoN || !f.isConnected) return;
      I.autoT = t;
      drawAuto('<div class="banner info" style="display:block;margin:0"><b>✨ Written automatically. Check it.</b><p style="margin:6px 0 10px;white-space:pre-wrap">' + e(t) + '</p><button type="button" class="btn small primary" data-ia="auto-add">Add to “Tell what happened”</button></div>');
    }).catch(function (er) { if (n === I.autoN && f.isConnected) drawAuto('<p class="sub" style="margin:0 0 8px">' + e(er.message) + '</p><button type="button" class="btn small" data-ia="auto">↻ Try again</button>'); });
  }
  function autoAdd() {
    var t = document.getElementById("f-what"), v = t.value.trim();
    t.value = ((v ? v + "\n\n" : "") + I.autoT).slice(0, 1500);
    drawAuto('<p class="sub" style="margin:0">✅ Added. Write how it happened in your own words too.</p>');
    t.scrollIntoView({ block: "center" });
  }
  function autoOld(x) {
    form("✨ Explain from the photo", '<p class="ai-wait" id="in-aw"><i></i>Looking at the photo…</p><div id="in-ar" hidden>' + area("note", "Check it and change what is wrong", "", "") + "</div>", "Save as follow-up", function (f, b) {
      var t = f.note.value.trim();
      if (!t) throw new Error("Nothing to save yet.");
      return change(x, { log: FV().arrayUnion({ id: uidNew(), kind: "note", date: A.today(), hospital: "", advice: "", from: "", to: "", next: "", note: t, at: now(), by: me().name || "", byUid: me().uid }) }, hist("Follow-up added", "from the photo"), b).then(function () { step(x, "follow-up added"); });
    }, function (f, box) {
      var w = box.querySelector("#in-aw"), s = f.querySelector("button[type=submit]");
      s.disabled = true;
      Promise.all(placeOld(x).map(function (d) { return part(d.id); })).then(function (l) { return EZAI.incident(l, { kind: x.kind, work: x.work, place: [x.whName, x.spot].filter(Boolean).join(", ") }); })
        .then(function (t) { w.hidden = true; box.querySelector("#in-ar").hidden = false; f.note.value = t; f.note.rows = 8; s.disabled = false; })
        .catch(function (er) { w.className = "banner bad"; w.textContent = er.message; });
    }, function () { A.toast("✅ Saved"); });
  }
  function drawPh() {
    I.autoN = (I.autoN || 0) + 1;
    drawAuto();
    var b = document.getElementById("in-ph");
    if (b) b.innerHTML = I.ph.map(function (p, i) { return '<div class="wh-ph" title="' + e(p.cat) + '">' + (typeof p.d === "string" ? '<img alt="" src="' + p.d + '">' : '<div class="lv-pdft">📄<span>' + e(p.d.name) + "</span></div>") + '<button type="button" class="wh-ph-x" data-ia="ph-x" data-i="' + i + '">×</button></div>'; }).join("");
  }
  function pick(t) {
    var sel = document.getElementById("in-cat"), cat = sel ? sel.value : CATS[0], fs = Array.prototype.slice.call(t.files), F = L().files;
    if (I.ph.length + fs.length > MAX) A.toast("Up to " + MAX + " at one time");
    fs.slice(0, Math.max(0, MAX - I.ph.length)).reduce(function (ch, f) {
      return ch.then(function () { return F.isPdf(f) ? F.read(f) : A.compressImage(f, 1600, 450000); }).then(function (d) { I.ph.push({ d: d, cat: cat }); drawPh(); });
    }, Promise.resolve()).catch(function (x) { A.toast(x.message); });
    t.value = "";
  }
  /** saves the chosen files → docs entries; on a failure afterwards call `drop` */
  function upload(inc, step) {
    var list = I.ph.slice(), out = [], PART = L().files.PART;
    var put = function (data) { var r = db().collection("incfiles").doc(); return r.set({ inc: inc, data: data, ownerUid: me().uid, createdAt: now() }).then(function () { return r.id; }); };
    return list.reduce(function (ch, p, n) {
      return ch.then(function () {
        if (step) step("Uploading " + (n + 1) + " of " + list.length + "…");
        var parts = [], ids = [];
        if (typeof p.d === "string") parts = [p.d]; else for (var k = 0; k < p.d.data.length; k += PART) parts.push(p.d.data.slice(k, k + PART));
        return parts.reduce(function (c2, s) { return c2.then(function () { return put(s); }).then(function (id) { ids.push(id); I.pc[id] = s; }); }, Promise.resolve()).then(function () {
          out.push({ id: ids[0], k: typeof p.d === "string" ? "photo" : "pdf", ids: ids, name: p.d.name || "", size: p.d.size || 0, cat: p.cat, at: now(), by: me().name || "" });
        });
      });
    }, Promise.resolve()).then(function () { return out; });
  }
  function drop(docs) { docs.forEach(function (d) { d.ids.forEach(function (id) { db().collection("incfiles").doc(id).delete().catch(function () {}); }); }); }
  function part(id) {
    if (I.pc[id]) return Promise.resolve(I.pc[id]);
    return db().collection("incfiles").doc(id).get().then(function (d) { if (!d.exists) throw new Error("A document was not found."); return (I.pc[id] = d.data().data); });
  }
  /** upload the chosen files, then change the report; v = the fields */
  function change(x, v, h, btn) {
    var txt = btn.textContent, up = [];
    btn.disabled = true;
    return upload(x.id, function (t) { btn.textContent = t; }).then(function (d) {
      up = d;
      var o = Object.assign({}, v, { updatedAt: now(), history: FV().arrayUnion(h) });
      if (d.length) o.docs = FV().arrayUnion.apply(FV(), d);
      return db().collection("incidents").doc(x.id).update(o);
    }).then(function () { I.ph = []; }).catch(function (er) { drop(up); btn.disabled = false; btn.textContent = txt; throw new Error(errTxt(er)); });
  }
  /** a sheet with a form: go(box) → {v, h} or throws the message to show */
  function form(title, html, btn, go, ready, after) {
    I.ph = [];
    A.sheet('<h2 style="margin:0 0 10px">' + title + '</h2><form class="stack" novalidate>' + html + '<div class="banner bad in-msg" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">' + btn + "</button></div></form>", function (box, close) {
      var f = box.querySelector("form"), m = box.querySelector(".in-msg"), say = function (t) { m.hidden = !t; m.textContent = t || ""; if (t) m.scrollIntoView({ block: "nearest" }); };
      if (ready) ready(f, box);
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var b = f.querySelector("button[type=submit]"), p;
        if (b.disabled) return;
        say("");
        try { p = go(f, b); } catch (er) { say(er.message); return; }
        p.then(function (r) { close(); if (after) after(r); }).catch(function (er) { say(er.message); });
      });
    });
  }
  function chips(name, l, on) { return '<div class="chips in-chips" data-in-chips="' + name + '" style="flex-wrap:wrap">' + l.map(function (o) { return '<button type="button" class="chip' + (o[0] === on ? " on" : "") + '" data-ia="chip" data-v="' + e(o[0]) + '">' + e(o[1]) + "</button>"; }).join("") + '<input type="hidden" name="' + name + '" value="' + e(on || "") + '"></div>'; }
  function area(name, label, v, ph) { return '<div class="field"><label for="f-' + name + '">' + label + '</label><textarea id="f-' + name + '" name="' + name + '" rows="3" maxlength="1500" placeholder="' + e(ph || "") + '">' + e(v || "") + "</textarea></div>"; }

  // ------------------------------------------------------------------ list
  function row(x) {
    var t = todos(x).filter(function (o) { return o[2]; });
    return '<a class="item" href="#/inc/x/' + e(x.id) + '"><div class="grow"><b data-notr>' + e(x.name) + '</b><div class="sub" style="margin:2px 0 0">' + e(x.kind + " · " + A.fmtDate(x.date) + " · " + x.whName) + "</div>" + (t.length ? '<small class="warnline">' + e(t[0][0]) + (t.length > 1 ? " · +" + (t.length - 1) + " more" : "") + "</small>" : "") + "</div><div style=\"text-align:right\">" + chip(x) + '<div class="sub" style="margin:4px 0 0">' + e(x.no) + "</div></div></a>";
  }
  function viewList() {
    var ws = {}; I.list.forEach(function (x) { ws[x.wh] = x.whName; });
    if (I.wh && !ws[I.wh]) I.wh = "";
    var L0 = I.list.filter(function (x) { return !I.wh || x.wh === I.wh; }), o = L0.filter(function (x) { return x.status === "open"; }), c = L0.filter(function (x) { return x.status === "closed"; }), l = (I.tab === "open" ? o : c).slice().sort(function (a, b) { return (b.date + b.time).localeCompare(a.date + a.time); });
    return back("#/leave", "Leave") + '<div class="spread"><h1>Staff incidents</h1><a class="btn small primary" href="#/inc/new">+ New report</a></div>' +
      '<p class="sub">🔒 Private. ' + (all() ? "Seen only by managers and above, HR, the people of that warehouse, and the supervisor who made the report." : "You see the reports you made and the reports of your warehouse.") + "</p>" + (I.err ? '<div class="banner bad">' + e(I.err) + "</div>" : "") +
      '<div class="chips" style="margin-bottom:12px">' + [["open", "Open (" + o.length + ")"], ["closed", "Closed (" + c.length + ")"]].map(function (t) { return '<button class="chip' + (I.tab === t[0] ? " on" : "") + '" data-ia="tab" data-v="' + t[0] + '">' + t[1] + "</button>"; }).join("") + "</div>" +
      (Object.keys(ws).length > 1 ? '<div class="chips" style="margin-bottom:12px">' + [["", "All places"]].concat(Object.keys(ws).map(function (k) { return [k, ws[k]]; })).map(function (t) { return '<button class="chip' + ((I.wh || "") === t[0] ? " on" : "") + '" data-ia="wh" data-v="' + e(t[0]) + '">' + e(t[1]) + "</button>"; }).join("") + "</div>" : "") +
      (l.length ? '<div class="card flush list">' + l.map(row).join("") + "</div>" : '<div class="card empty"><b>' + (I.loaded ? I.tab === "open" ? "No open reports" : "No closed reports" : "Loading…") + "</b></div>");
  }

  // ------------------------------------------------------------------ new / edit
  function goes(wh) { return wh ? "This report goes to: " + toNames({ whTo: L().whTo ? L().whTo(wh) || [] : [] }) : ""; }
  function viewForm(id) {
    var x = id ? find(id) : null, d = new Date(), hh = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    if (id && (!x || x.status !== "open")) return back("#/inc", "Staff incidents") + '<div class="card empty"><b>' + (!I.loaded ? "Loading…" : x ? "This report is closed" : "Report not found") + "</b></div>";
    x = x || { date: A.today(), time: hh, duty: "yes", hosp: {} };
    var wk = !x.work ? "" : WORK.indexOf(x.work) >= 0 ? x.work : "Other", h = x.hosp || {}, l = staff(), oth = id && !x.uid;
    return back(id ? "#/inc/x/" + id : "#/inc", id ? x.no : "Staff incidents") + "<h1>" + (id ? "Edit report" : "New incident report") + '</h1><form id="inc-form" class="stack" data-id="' + e(id || "") + '" novalidate>' +
      '<div class="card stack"><div class="field"><label for="f-uid">Who was hurt or sick?</label><select id="f-uid" name="uid"' + (id ? " disabled" : "") + '><option value="">Choose…</option>' + l.map(function (u) { return '<option value="' + e(u.uid) + '"' + (u.uid === x.uid ? " selected" : "") + ">" + e(u.name) + "</option>"; }).join("") +
      (x.uid && !l.some(function (u) { return u.uid === x.uid; }) ? '<option selected value="' + e(x.uid) + '">' + e(x.name) + "</option>" : "") + '<option value="_o"' + (oth ? " selected" : "") + ">Someone else (not in the app)</option></select></div>" +
      '<div id="in-oth"' + (oth ? "" : " hidden") + ">" + A.field("oname", "Name and company", "text", oth ? x.name : "", 'maxlength="100"') + "</div>" +
      '<div class="grid2">' + A.field("date", "Date", "date", x.date, 'max="' + A.today() + '"') + A.field("time", "Time", "time", x.time) + "</div>" +
      '<div class="field"><label for="f-wh">Where</label><select id="f-wh" name="wh"><option value="">Choose…</option>' + whs().map(function (w) { return '<option value="' + e(w[0]) + '"' + (w[0] === x.wh ? " selected" : "") + ">" + e(w[1]) + "</option>"; }).join("") + '</select><p class="sub" id="in-to" style="margin:6px 0 0">' + e(goes(x.wh)) + "</p></div>" +
      A.field("spot", "Exact place (optional)", "text", x.spot || "", 'maxlength="120" placeholder="e.g. loading area, near door 2"') + '<div class="field"><label>Was it during work?</label>' + chips("duty", Object.keys(DUTY).map(function (k) { return [k, DUTY[k]]; }), x.duty) + "</div>" +
      '<div id="in-work" class="stack"' + (x.duty === "yes" ? "" : " hidden") + '><div class="field"><label>During what work?</label>' + chips("work", WORK.map(function (k) { return [k, k]; }), wk) + '</div><div id="in-wother"' + (wk === "Other" ? "" : " hidden") + ">" + A.field("wother", "Which work?", "text", wk === "Other" && x.work !== "Other" ? x.work : "", 'maxlength="100"') + "</div></div></div>" +
      '<div class="card stack"><div class="field"><label>What happened?</label>' + chips("kind", KINDS.map(function (k) { return [k, k]; }), x.kind) + "</div>" + area("what", "Tell what happened", x.what, "What was the person doing, and how did it happen?") + A.field("injury", "Where is the pain or injury?", "text", x.injury || "", 'maxlength="200" placeholder="e.g. left knee"') +
      A.field("witness", "Who saw it? (optional)", "text", x.witness || "", 'maxlength="200"') + A.field("firstAid", "First aid given (optional)", "text", x.firstAid || "", 'maxlength="200"') + "</div>" +
      '<div class="card stack"><div class="field"><label>Taken to hospital?</label>' + chips("went", [["yes", "Yes"], ["no", "No"]], id ? h.went ? "yes" : "no" : "") + '</div><div id="in-hosp" class="stack"' + (h.went ? "" : " hidden") + ">" + A.field("hname", "Hospital or clinic", "text", h.name || "", 'maxlength="120"') + '<div class="grid2">' + A.field("hby", "Who took them", "text", h.by || "", 'maxlength="100"') + A.field("htime", "Time", "time", h.time || "") + "</div></div></div>" +
      (id ? "" : '<div class="card stack"><h2 style="margin:0">📎 Photos and documents</h2>' + picker("Place / injury photo") + '<div id="in-auto" aria-live="polite"></div>' + '<p class="sub" style="margin:0">You can also add more later.</p></div>') +
      '<div id="in-msg" class="banner bad" hidden></div><button class="btn primary block big" type="submit">' + (id ? "Save changes" : "Save report") + "</button></form>";
  }
  function save(f) {
    var id = f.dataset.id, old = id ? find(id) : null, m = document.getElementById("in-msg"), b = f.querySelector("button[type=submit]"), V = function (k) { return f[k].value.trim(); };
    if (b.disabled) return;
    var say = function (t) { m.hidden = !t; m.textContent = t || ""; if (t) m.scrollIntoView({ block: "center" }); }, who = f.uid.value, u = userOf(who), went = V("went"), bad = [];
    if (!who) bad.push("who was hurt");
    if (who === "_o" && !V("oname")) bad.push("the name");
    if (!V("date") || !V("time")) bad.push("the date and time");
    if (!V("wh")) bad.push("where it happened");
    var work = V("duty") !== "yes" ? "" : V("work") === "Other" ? V("wother") : V("work");
    if (V("duty") === "yes" && !work) bad.push("during what work");
    if (!V("kind")) bad.push("the kind (fall, cut …)");
    if (!V("what")) bad.push("what happened");
    if (!went) bad.push("hospital yes or no");
    if (went === "yes" && !V("hname")) bad.push("the hospital name");
    if (bad.length) return say("Please add " + bad.join(", ") + ".");
    if (new Date(V("date") + "T" + V("time")).getTime() > now() + 6e5) return say("The date and time can't be in the future.");
    var v = { date: V("date"), time: V("time"), wh: V("wh"), whName: whName(V("wh")), spot: V("spot"), duty: V("duty"), kind: V("kind"), what: V("what"), injury: V("injury"), witness: V("witness"), firstAid: V("firstAid"),
      hosp: went === "yes" ? { went: true, name: V("hname"), by: V("hby"), time: V("htime") } : { went: false, name: "", by: "", time: "" }, updatedAt: now() };
    if (who === "_o") v.name = V("oname");
    v.work = work;
    v.whTo = L().whTo ? L().whTo(v.wh) : null;
    if (!v.whTo) return say("Still loading. Please tap Save again in a moment.");
    say(""); b.disabled = true;
    if (old) {
      v.history = FV().arrayUnion(hist("Report changed"));
      return db().collection("incidents").doc(id).update(v).then(function () { if (v.wh !== old.wh) step(Object.assign({}, old, v, { id: id }), "the report is now for " + v.whName); A.toast("✅ Saved"); location.hash = "#/inc/x/" + id; }).catch(function (er) { b.disabled = false; say(errTxt(er)); });
    }
    var ref = db().collection("incidents").doc(), up = [], sg = lastSigner(u ? u.uid : "");
    v.signUid = sg ? sg.uid : ""; v.signName = sg ? sg.name || "" : "";
    upload(ref.id, function (t) { b.textContent = t; }).then(function (d) {
      up = d;
      Object.assign(v, { uid: u ? u.uid : "", name: u ? u.name || "" : v.name, employeeId: u ? u.employeeId || "" : "", docs: d, log: [], rest: null, next: "", leaveId: "", cause: "", fix: "", fixUid: "", fixName: "", fixDue: "", fixDone: "",
        status: "open", byUid: me().uid, byName: me().name || "", at: now(), history: [hist("Report made")] });
      var y = A.today().slice(0, 4);
      return A.S.nextNo("expcounters", "inc-" + y, "INC", y, ref, v);
    }).then(function (no) {
      var tl = v.whTo.filter(function (y) { return y !== v.uid; });
      A.ping(tl.length ? tl.concat(["_admin"]) : [v.whTo.length ? "_admin" : "_managers"], { title: "🩹 Staff incident: " + v.name, body: no + " · " + v.whName + " · " + A.fmtDate(v.date) + " " + v.time + (went === "yes" ? " · taken to hospital" : ""), href: "#/inc/x/" + ref.id, prio: "high" });
      I.ph = []; A.toast("✅ " + no + " saved"); location.hash = "#/inc/x/" + ref.id;
    }).catch(function (er) { drop(up); b.disabled = false; b.textContent = "Save report"; say(/permission/i.test((er && (er.code || er.message)) || "") ? errTxt({ code: "permission-denied" }) : er.message); });
  }

  // ------------------------------------------------------------------ whose name stands on the closing signature line (signed on the printed paper; never a saved signature of somebody else)
  function signers(x) { return staff().filter(function (u) { return u.uid !== x.uid && /^(supervisor|manager|admin)$/.test(u.role || ""); }); }
  /** a new report starts with the person chosen last time */
  function lastSigner(uid) {
    var y = I.list.filter(function (z) { return z.signUid; }).sort(function (a, c) { return c.at - a.at; })[0];
    return (y && signers({ uid: uid }).filter(function (u) { return u.uid === y.signUid; })[0]) || null;
  }
  function signOpts(x) {
    var l = signers(x), gone = x.signUid && !l.some(function (u) { return u.uid === x.signUid; });
    return '<option value="">Nobody chosen</option>' + (gone ? '<option value="' + e(x.signUid) + '" selected>' + e(x.signName) + "</option>" : "") +
      l.map(function (u) { return '<option value="' + e(u.uid) + '"' + (u.uid === x.signUid ? " selected" : "") + ">" + e(u.name) + "</option>"; }).join("");
  }
  function signCard(x) {
    if (!A.canApprove() && !canClose(x) || x.uid === me().uid) return x.signName ? '<div class="card" style="margin-top:12px"><div class="kv">' + kv("Closing signature", x.signName) + "</div></div>" : "";
    return '<div class="card" style="margin-top:12px"><div class="field" style="margin:0"><label for="in-sign">✍️ Closing signature on the report</label><select id="in-sign" data-nosearch data-in-sign="' + e(x.id) + '"' + (x.status === "open" ? "" : " disabled") + ">" + signOpts(x) +
      '</select><span class="hint">' + (x.status === "open" ? "The name goes under the signature line, with the company stamp. They sign the printed paper with a pen. The next report starts with the same person." : "Open the report again to change it.") + "</span></div></div>";
  }
  function setSign(id, uid) {
    var x = find(id), u = uid ? userOf(uid) : null;
    if (!x || x.status !== "open" || (uid && !u)) return A.route();
    patch(x, { signUid: uid, signName: u ? u.name || "" : "" }, hist("Closing signature: " + (u ? u.name : "nobody")), "Saved");
  }

  // ------------------------------------------------------------------ one report
  function kv(k, v) { return "<div><span>" + e(k) + "</span><b>" + e(v || "—") + "</b></div>"; }
  function restTxt(r) { return A.fmtDate(r.from) + (r.to !== r.from ? " – " + A.fmtDate(r.to) : "") + " (" + A.plural(days(r.from, r.to), "day") + ")"; }
  function para(t) { return '<p style="margin:10px 0 0;white-space:pre-wrap;overflow-wrap:anywhere">' + e(t) + "</p>"; }
  function docsCard(x, open) {
    var ds = x.docs || [];
    return '<div class="section-title"><h2>Photos and documents</h2></div><div class="card stack">' + (ds.length ? CATS.map(function (c) {
      var l = ds.filter(function (d) { return d.cat === c; }), ph = l.filter(function (d) { return d.k === "photo"; });
      return l.length ? '<div><div class="eyebrow">' + e(c) + "</div>" + (ph.length ? '<div class="wh-photos view">' + ph.map(function (d) { return '<div class="wh-ph"><img alt="' + e(c) + '" data-inph="' + e(d.id) + '">' + (open && A.canPeople() ? '<button type="button" class="wh-ph-x" title="Remove" data-ia="doc-x" data-id="' + e(x.id) + '" data-doc="' + e(d.id) + '">×</button>' : "") + "</div>"; }).join("") + "</div>" : "") +
        l.filter(function (d) { return d.k === "pdf"; }).map(function (d) { return '<div class="lv-pdf"><button type="button" class="btn lv-pdfb" data-ia="doc-open" data-id="' + e(x.id) + '" data-doc="' + e(d.id) + '">📄 <span>' + e(d.name) + "</span><small>" + L().files.size(d.size) + "</small></button>" + (open && A.canPeople() ? '<button type="button" class="wh-ph-x" title="Remove" data-ia="doc-x" data-id="' + e(x.id) + '" data-doc="' + e(d.id) + '">×</button>' : "") + "</div>"; }).join("") + "</div>" : "";
    }).join("") : '<p class="sub" style="margin:0">No photos or documents yet</p>') + (open ? '<button type="button" class="btn" data-ia="docs" data-id="' + e(x.id) + '">📎 Add photo / PDF</button>' + (autoOn() && placeOld(x).length ? '<button type="button" class="btn" data-ia="auto-old" data-id="' + e(x.id) + '">✨ Explain from the photo</button>' : "") : "") + "</div>";
  }
  function viewOne(id) {
    var x = find(id);
    if (!x) return back("#/inc", "Staff incidents") + '<div class="card empty"><b>' + (I.loaded ? "Report not found" : "Loading…") + "</b></div>";
    var open = x.status === "open", td = todos(x), lv = leaveOf(x), D = ' data-id="' + e(x.id) + '"', h = back("#/inc", "Staff incidents") + '<div class="spread"><h1 data-notr>' + e(x.name) + "</h1>" + chip(x) + '</div><p class="sub">' + e(x.no + " · " + x.kind + " · " + A.fmtDate(x.date) + " " + x.time) + "</p>";
    if (open) h += td.length ? td.map(function (o) { return '<div class="banner ' + o[1] + '" style="margin-bottom:8px">' + (o[1] === "info" ? "ℹ️ " : "👉 ") + e(o[0]) + "</div>"; }).join("") : '<div class="banner good">✅ Everything is done. ' + (canClose(x) ? "You can close this report." : "It is closed by: " + e(toNames(x)) + ".") + "</div>";
    if (open) h += '<div class="btn-row" style="flex-wrap:wrap;margin:12px 0"><button class="btn primary" data-ia="visit"' + D + '>🏥 Doctor\'s result</button><button class="btn" data-ia="note"' + D + '>📝 Add follow-up</button></div>';
    h += '<div class="card"><div class="kv">' + kv("Where", x.whName + (x.spot ? " · " + x.spot : "")) + kv("Goes to", toNames(x)) + kv("During work", DUTY[x.duty]) + (x.work ? kv("Work", x.work) : "") + kv("Injury", x.injury) + kv("Who saw it", x.witness) + kv("First aid", x.firstAid) + kv("Hospital", x.hosp && x.hosp.went ? x.hosp.name + (x.hosp.time ? " · " + x.hosp.time : "") : "Not taken to hospital") + (x.hosp && x.hosp.by ? kv("Taken by", x.hosp.by) : "") + kv("Reported by", x.byName) + "</div>" + para(x.what) + (open ? '<a class="btn small" style="margin-top:12px" href="#/inc/edit/' + e(x.id) + '">✏️ Edit</a>' : "") + "</div>";
    if (x.duty !== "no" && open) h += '<p class="sub" style="margin:8px 0 0">⚖️ An injury at work may have to be reported to the authorities or the insurance. Please check with HR.</p>';
    // sick leave
    if (x.rest || x.leaveId) {
      h += '<div class="section-title"><h2>Rest and sick leave</h2></div><div class="card stack">' + (x.rest ? '<div class="kv">' + kv("Doctor's rest", restTxt(x.rest)) + (lv && !lv.gone ? kv("Leave in the app", A.fmtDate(lv.from) + " – " + A.fmtDate(lv.end)) : "") + "</div>" : "");
      if (lv && !lv.gone) h += '<a class="btn block" href="#/leave/x/' + e(lv.id) + '">🌴 Open the leave (' + e(lv.status) + ")</a>" + (lv.status === "approved" && x.rest && lv.end < x.rest.to ? '<p class="sub" style="margin:0">Open the leave and tap ➕ Extend leave.</p>' : "");
      if (open && x.uid && x.rest && (!x.leaveId || (lv && (lv.status === "cancelled" || lv.status === "rejected")))) {
        var ex = L().over ? L().over(x.uid, x.rest.from, x.rest.to) : null;
        if (ex) h += '<button class="btn primary block" data-ia="link"' + D + ' data-lv="' + e(ex.id) + '">🔗 Use the leave already in the app: ' + e(A.fmtDate(ex.from) + " – " + A.fmtDate(ex.end)) + "</button>";
        else if (L().canPut && L().canPut(x.uid)) h += '<button class="btn primary block" data-ia="leave"' + D + ">🌴 Make sick leave</button>";
        else h += '<div class="banner info" style="margin:0">The sick leave is made and signed by: <b>' + e(L().signers ? L().signers(x.uid) : "a manager") + "</b></div>";
      }
      h += "</div>";
    }
    var lg = (x.log || []).slice().sort(function (a, b) { return b.at - a.at; });
    if (lg.length) h += '<div class="section-title"><h2>Follow-up</h2></div><div class="card stack">' + lg.map(function (l) {
      return "<div><b>" + (l.kind === "visit" ? "🏥 " + e(ADV[l.advice] || "") : "📝 Note") + '</b> <span class="sub" style="margin:0">' + e(A.fmtDate(l.date) + (l.hospital ? " · " + l.hospital : "") + " · " + l.by) + "</span>" + (l.from ? "<div>Rest: " + e(restTxt(l)) + "</div>" : "") + (l.next ? "<div>Next visit: " + e(A.fmtDate(l.next)) + "</div>" : "") + (l.note ? '<div style="white-space:pre-wrap;overflow-wrap:anywhere">' + e(l.note) + "</div>" : "") + "</div>"; }).join("") + "</div>";
    h += costCard(x, open) + docsCard(x, open);
    h += '<div class="section-title"><h2>How we prevent it</h2></div><div class="card stack">' + (x.cause || x.fix ? '<div class="kv">' + (x.cause ? kv("Why it happened", x.cause) : "") + kv("What we do", x.fix) + (x.fixName ? kv("Who does it", x.fixName) : "") + (x.fixDue ? kv("By", A.fmtDate(x.fixDue)) : "") + (x.fix ? kv("Done", x.fixDone ? A.fmtDate(x.fixDone) : "Not yet") : "") + "</div>" : '<p class="sub" style="margin:0">Optional. The manager can type it here, or write it with a pen: the printed report has empty lines for it.</p>') +
      (open ? '<div class="btn-row"><button class="btn" data-ia="prev"' + D + ">" + (x.cause || x.fix ? "✏️ Change" : "🛡️ Write it") + "</button>" + (x.fix && !x.fixDone ? '<button class="btn good" data-ia="fixed"' + D + ">✅ It is done</button>" : "") + "</div>" : "") + "</div>";
    if (!open) h += '<div class="card" style="margin-top:12px"><div class="kv">' + kv("Closed by", x.closedBy) + kv("Date", A.fmtDate(A.dateOf(x.closedAt))) + "</div>" + (x.closeNote ? para(x.closeNote) : "") + (x.closedSig === "pen" ? '<p style="margin:8px 0 0">🖊️ Signed with pen on paper</p>' : x.closedSig ? '<img class="sig-img" alt="Signature" src="' + e(x.closedSig) + '">' : "") + "</div>";
    h += signCard(x) + '<div class="btn-row" style="margin-top:14px">' + (A.canShare() ? '<button class="btn" data-ia="share"' + D + ">↗ Share PDF</button>" : "") + '<button class="btn" data-ia="pdf"' + D + ">⬇ Report PDF</button></div>";
    h += '<button class="btn block" style="margin-top:10px" data-ia="team"' + D + ">👥 Team report PDF (for everyone)</button>";
    h += '<button class="btn block" style="margin-top:10px" data-ia="group"' + D + ">💬 Short update for the group</button>";
    if (open) h += !canClose(x) ? '<p class="sub" style="margin-top:12px">' + (x.uid === me().uid ? "This report is about you, so someone else closes it." : "Closed and signed by: <b>" + e(toNames(x)) + "</b>") + "</p>" : '<button class="btn good block big" style="margin-top:12px" data-ia="close"' + D + ">✅ Close and sign the report</button>";
    if (!open && canClose(x)) h += '<button class="btn block" style="margin-top:12px" data-ia="reopen"' + D + ">↩ Open it again</button>";
    h += '<div class="section-title"><h2>History</h2></div><div class="card stack" style="font-size:13.5px">' + (x.history || []).map(function (y) { return "<div><b>" + e(y.what) + "</b> · " + e(y.by) + " · " + e(new Date(y.at).toLocaleString()) + (y.note ? '<br><span class="sub" style="margin:0">' + e(y.note) + "</span>" : "") + "</div>"; }).join("") + "</div>";
    return h;
  }

  // ------------------------------------------------------------------ actions
  function visit(x) {
    form("🏥 Doctor's result", A.field("date", "Date of the visit", "date", A.today(), 'max="' + A.today() + '"') + A.field("hospital", "Hospital or clinic", "text", x.hosp && x.hosp.name || "", 'maxlength="120"') +
      '<div class="field"><label>What did the doctor say?</label>' + chips("advice", Object.keys(ADV).map(function (k) { return [k, ADV[k]]; }), "") + '</div><div class="grid2" id="in-rest" hidden>' + A.field("from", "Rest from (first day)", "date", A.today()) + A.field("to", "Rest until (last day)", "date", A.today()) + "</div>" +
      A.field("next", "Next visit (optional)", "date", "") + area("note", "Note (optional)", "", "Treatment, medicine …") + '<div class="eyebrow">📎 Medical papers</div>' + picker("Medical paper"), "Save", function (f, b) {
      var V = function (k) { return f[k].value.trim(); }, adv = V("advice"), rest = adv === "rest";
      if (!V("date")) throw new Error("Choose the date of the visit.");
      if (V("date") > A.today()) throw new Error("The visit can't be in the future.");
      if (V("date") < x.date) throw new Error("The visit can't be before the incident (" + A.fmtDate(x.date) + ").");
      if (!adv) throw new Error("Choose what the doctor said.");
      if (rest && (!V("from") || !V("to") || V("to") < V("from"))) throw new Error("The last day of rest must be on or after the first day.");
      if (rest && V("from") < x.date) throw new Error("The rest can't start before the incident.");
      if (rest && days(V("from"), V("to")) > 366) throw new Error("Check the rest dates.");
      if (V("next") && V("next") < V("date")) throw new Error("The next visit must be after this visit.");
      var l = { id: uidNew(), kind: "visit", date: V("date"), hospital: V("hospital"), advice: adv, from: rest ? V("from") : "", to: rest ? V("to") : "", next: V("next"), note: V("note"), at: now(), by: me().name || "", byUid: me().uid };
      var v = { log: FV().arrayUnion(l), next: V("next") };
      // more rest after the first one: the rest goes on, the first day stays
      if (rest) v.rest = { from: x.rest && x.rest.from < l.from && days(x.rest.to, l.from) <= 2 ? x.rest.from : l.from, to: l.to };
      return change(x, v, hist("Doctor's result: " + ADV[adv], rest ? restTxt(l) : ""), b).then(function () {
        var ask = rest && x.uid && L().askTo && !(L().canPut && L().canPut(x.uid)) ? L().askTo(x.uid) : [];
        step(x, "doctor's result added", v.next ? "next visit " + A.fmtDate(v.next) : "", ask);
        if (ask.length) A.ping(ask, { title: "🌴 Sick leave needed: " + x.name, body: x.no + " · " + restTxt(l), href: "#/inc/x/" + x.id, prio: "high" });
        return rest;
      });
    }, function (f, box) {
      f.addEventListener("in-chip", function () { box.querySelector("#in-rest").hidden = f.advice.value !== "rest"; });
      f.from.addEventListener("change", function () { if (f.to.value < f.from.value) f.to.value = f.from.value; });
    }, function (rest) { A.toast(rest ? "✅ Saved. Now the sick leave." : "✅ Saved"); });
  }
  function note(x) {
    form("📝 Follow-up", area("note", "How is the person now?", "", "") + A.field("next", "Next hospital visit (optional)", "date", x.next || "") + picker("Other"), "Save", function (f, b) {
      var t = f.note.value.trim(), nx = f.next.value;
      if (!t) throw new Error("Write the follow-up.");
      if (nx && nx !== x.next && nx < A.today()) throw new Error("The next visit can't be in the past.");
      return change(x, { log: FV().arrayUnion({ id: uidNew(), kind: "note", date: A.today(), hospital: "", advice: "", from: "", to: "", next: nx, note: t, at: now(), by: me().name || "", byUid: me().uid }), next: nx }, hist("Follow-up added"), b).then(function () { step(x, "follow-up added"); });
    }, null, function () { A.toast("✅ Saved"); });
  }
  function addDocs(x) {
    form("📎 Add photo / PDF", picker("Medical paper"), "Save", function (f, b) {
      if (!I.ph.length) throw new Error("Take a photo or choose a photo / PDF first.");
      return change(x, {}, hist("Added " + A.plural(I.ph.length, "document")), b).then(function () { step(x, "document added"); });
    }, null, function () { A.toast("✅ Saved"); });
  }
  function prevent(x) {
    form("🛡️ How we prevent it", area("fix", "What do we do so it does not happen again?", x.fix, "") + area("cause", "Why did it happen? (optional)", x.cause, "Only if it is not in the report already") +
      '<div class="field"><label for="f-fixUid">Who does it? (optional)</label><select id="f-fixUid" name="fixUid"><option value="">Choose…</option>' + staff().map(function (u) { return '<option value="' + e(u.uid) + '"' + (u.uid === x.fixUid ? " selected" : "") + ">" + e(u.name) + "</option>"; }).join("") + "</select></div>" + A.field("fixDue", "Until (optional)", "date", x.fixDue || ""), "Save", function (f, b) {
      var c = f.cause.value.trim(), fx = f.fix.value.trim(), u = fx ? userOf(f.fixUid.value) : null;
      if (!c && !fx && !x.cause && !x.fix) throw new Error("Write what we do.");
      return change(x, { cause: c, fix: fx, fixUid: u ? u.uid : "", fixName: u ? u.name : "", fixDue: fx ? f.fixDue.value : "", fixDone: fx === x.fix ? x.fixDone || "" : "" }, hist("Prevention written"), b).then(function () { step(x, "prevention written"); });
    }, null, function () { A.toast("✅ Saved"); });
  }
  function patch(x, v, h, ok, then) { return db().collection("incidents").doc(x.id).update(Object.assign({ updatedAt: now(), history: FV().arrayUnion(h) }, v)).then(function () { A.toast(ok); if (then) then(); }).catch(function (er) { A.toast(errTxt(er)); }); }
  /** the normal leave sheet, filled in: person, Sick, the doctor's dates and the medical papers */
  function makeLeave(x) {
    var ds = (x.docs || []).filter(function (d) { return d.cat === "Medical paper"; }).slice(-MAX);
    A.toast("Opening the leave…");
    Promise.all(ds.map(function (d) { return Promise.all(d.ids.map(part)).then(function (p) { return d.k === "photo" ? p[0] : { name: d.name, size: d.size, data: p.join("") }; }); })).then(function (docs) {
      L().give({ uid: x.uid, type: "Sick", from: x.rest.from, to: x.rest.to, reason: "Doctor's rest · report " + x.no, docs: docs, done: function (id) { patch(x, { leaveId: id }, hist("Sick leave made", restTxt(x.rest)), "✅ Sick leave made"); } });
    }).catch(function (er) { A.toast(A.S.friendly(er).message); });
  }
  /** 8.9.210 quick: one window, nothing written twice. The prevention is typed here or by pen on the printed paper (empty lines) */
  function closeRep(x) {
    var td = todos(x).filter(function (o) { return o[2]; });
    form("✅ Close " + e(x.no), (td.length ? '<div class="banner warn" style="display:block;margin:0"><b>Not finished yet:</b><ul style="margin:6px 0 0;padding-inline-start:18px">' + td.map(function (o) { return "<li>" + e(o[0]) + "</li>"; }).join("") + '</ul></div><label class="po-rq"><input type="checkbox" name="sure"><span><b>Close it anyway</b></span></label>' : "") +
      area("fix", "How do we prevent it? (optional)", x.fix, "") + '<p class="sub" style="margin:-6px 0 0">Leave it empty and the printed report has empty lines: the manager writes it with a pen.</p>' + area("note", "Closing note (optional)", "", "") + '<div class="field"><label for="in-csign">Approved by (name on the report)</label><select id="in-csign" name="csign" data-nosearch>' + signOpts(x) + '</select><span class="hint">For example your manager. They sign the printed paper with a pen, beside your own signature.</span></div>' + L().sign.html("report"), "Close and sign", function (f, b) {
      var n = f.note.value.trim(), s = f.__sig();
      if (td.length && !f.sure.checked) throw new Error("Finish the open points first, or tick “Close it anyway”.");
      if (!s) throw new Error("Please sign first.");
      var fx = f.fix.value.trim(), su = f.csign.value, sp = su === (x.signUid || "") ? null : userOf(su);
      return change(x, Object.assign({ signUid: su, signName: su === (x.signUid || "") ? x.signName || "" : sp ? sp.name || "" : "", status: "closed", closedBy: me().name || "", closedByUid: me().uid, closedAt: now(), closedSig: s, closeNote: n }, fx === (x.fix || "") ? {} : fx ? { fix: fx, fixDone: "" } : { fix: "", fixUid: "", fixName: "", fixDue: "", fixDone: "" }), hist("Closed and signed", [n, td.length ? "Closed with open points: " + td.map(function (o) { return o[0]; }).join("; ") : ""].filter(Boolean).join("\n")), b);
    }, function (f, box) { f.__sig = L().sign.wire(box); }, function () {
      A.toast("✅ Report closed");
      step(x, "report closed ✅");
    });
  }
  function reopen(x) {
    form("↩ Open " + e(x.no) + " again", area("note", "Why?", "", ""), "Open again", function (f, b) {
      var n = f.note.value.trim();
      if (!n) throw new Error("Write the reason.");
      return change(x, { status: "open" }, hist("Opened again", n), b);
    }, null, function () { A.toast("Open again"); });
  }
  function delDoc(x, id) {
    var d = (x.docs || []).filter(function (y) { return y.id === id; })[0];
    if (!d) return;
    form("Remove this " + (d.k === "pdf" ? "PDF" : "photo") + "?", '<p class="sub" style="margin:0">It is deleted for good.</p>', "Remove", function (f, b) {
      b.disabled = true;
      return db().collection("incidents").doc(x.id).update({ docs: FV().arrayRemove(d), updatedAt: now(), history: FV().arrayUnion(hist("Removed a document", d.cat)) }).then(function () { drop([d]); }).catch(function (er) { b.disabled = false; throw new Error(errTxt(er)); });
    }, null, function () { A.toast("Removed"); });
  }

  // ------------------------------------------------------------------ short update for a WhatsApp group, at any stage (no injury, no notes, no papers)
  /** where it stands now, without the injury ("" = nothing to say) */
  function nowTxt(x) {
    var v = visits(x).slice().sort(function (a, b) { return a.date === b.date ? b.at - a.at : a.date < b.date ? 1 : -1; })[0];
    if (v) return v.advice === "rest" && x.rest ? "Doctor gave rest until " + A.fmtDate(x.rest.to) : ADV[v.advice] || "";
    return x.hosp && x.hosp.went ? "Waiting for the doctor's result" : "";
  }
  function updTxt(x) {
    var n = nowTxt(x), went = x.hosp && x.hosp.went, t = ["*Staff incident update*", x.no + " · " + A.fmtDate(A.today()), "", "Staff: " + x.name, "Incident: " + x.kind + ", " + A.fmtDate(x.date) + ", " + x.whName];
    if (x.work) t.push("During: " + x.work);
    if (went) t.push("Taken to hospital: Yes");
    if (n) t.push("Now: " + n);
    if (x.status === "open" && x.next && x.next >= A.today()) t.push("Next hospital visit: " + A.fmtDate(x.next));
    t.push("Report: " + (x.status === "closed" ? "Closed" : "Open, we are following up"));
    return t.join("\n");
  }
  function group(x) {
    A.sheet('<h2 style="margin:0 0 6px">💬 Update for the group</h2><p class="sub">You can change the text. The injury, notes and medical papers are left out.</p><textarea id="in-upd" rows="10" style="width:100%">' + e(updTxt(x)) + '</textarea><div class="btn-row" style="margin-top:12px"><button class="btn" id="in-cp">Copy</button><button class="btn primary" id="in-wa">Send on WhatsApp</button></div>', function (box, close) {
      var t = box.querySelector("#in-upd");
      box.querySelector("#in-cp").onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(t.value) : Promise.reject()).then(function () { A.toast("Copied"); }, function () { A.toast("Press and hold the text to copy it"); }); };
      box.querySelector("#in-wa").onclick = function () { window.open("https://wa.me/?text=" + encodeURIComponent(t.value), "_blank"); close(); };
    });
  }

  // ------------------------------------------------------------------ team report: a PDF for managers and all staff – no injury, notes or papers; the person sending it checks the text
  function team(x) {
    var ph = (x.docs || []).filter(function (d) { return d.k === "photo" && d.cat === "Place / injury photo"; });
    var box3 = function (id, l, v) { return '<label class="field"><span>' + l + '</span><textarea id="' + id + '" rows="3">' + e(v || "") + "</textarea></label>"; };
    A.sheet('<h2 style="margin:0 0 6px">👥 Team report</h2><p class="sub">For managers and all staff. The injury box, notes and medical papers are left out. <b>Read the text and take out any injury or private words.</b> The report itself does not change.</p><div class="stack">' +
      '<label class="row" style="gap:8px"><input type="checkbox" id="tm-name" checked> Show the staff name</label>' + box3("tm-what", "What happened", x.what) + box3("tm-cause", "Why it happened", x.cause) + box3("tm-fix", "What we do so it does not happen again", x.fix) +
      (ph.length ? '<div><div class="eyebrow">Photos – tick only photos of the place, not of the injury</div><div class="wh-photos view">' + ph.map(function (d, i) { return '<label class="wh-ph" style="display:block"><img alt="Photo ' + (i + 1) + '" data-tmph="' + e(d.id) + '"><input type="checkbox" data-tmtick="' + e(d.id) + '" aria-label="Photo ' + (i + 1) + '" style="position:absolute;top:6px;left:6px;width:24px;height:24px"></label>'; }).join("") + "</div></div>" : "") +
      '<div class="in-msg" id="tm-msg" style="color:var(--bad)"></div><button class="btn primary block" id="tm-go">Make the PDF</button></div>', function (box, close) {
      var q = function (i) { return box.querySelector("#" + i); };
      box.querySelectorAll("[data-tmph]").forEach(function (g) { part(g.getAttribute("data-tmph")).then(function (s) { g.src = s; }).catch(function () {}); });
      q("tm-go").onclick = function () {
        var what = q("tm-what").value.trim(), ids = Array.prototype.filter.call(box.querySelectorAll("[data-tmtick]"), function (c) { return c.checked; }).map(function (c) { return c.getAttribute("data-tmtick"); });
        if (!what) { q("tm-msg").textContent = "Write what happened."; return; }
        var tm = { name: q("tm-name").checked, what: what, cause: q("tm-cause").value.trim(), fix: q("tm-fix").value.trim(), now: nowTxt(x) };
        q("tm-go").disabled = true;
        Promise.all(ids.map(function (id) { return part(id).then(function (s) { return { img: s, cap: "Photo of the place" }; }); })).then(function (docs) {
          var u = userOf(x.uid) || {}, b = A.P.buildIncident(x, { team: tm, department: u.department || "", duty: DUTY[x.duty], docs: docs }).output("blob"), name = "Team report " + x.no + ".pdf";
          close();
          A.sheet('<h2 style="margin:0 0 6px">👥 Team report ready</h2><p class="sub">You can send this one to managers and your team group.</p><div class="btn-row"><button class="btn" id="ir-dl">Download</button>' + (A.canShare() ? '<button class="btn primary" id="ir-sh">Share</button>' : "") + "</div>", function (bx, cl) {
            bx.querySelector("#ir-dl").onclick = function () { A.saveFile(b, name); cl(); };
            var s = bx.querySelector("#ir-sh"); if (s) s.onclick = function () { A.shareFile(b, name, "Team report " + x.no); cl(); };
          });
        }).catch(function (er) { q("tm-go").disabled = false; q("tm-msg").textContent = "Couldn't make the PDF: " + A.S.friendly(er).message; });
      };
    });
  }

  // ------------------------------------------------------------------ PDF: the photos as pages, attached PDFs behind the report
  function pdf(x, share) {
    if (I.making) return;
    I.making = true;
    A.toast("Making the report…");
    var ds = x.docs || [], ph = ds.filter(function (d) { return d.k === "photo"; }), pf = ds.filter(function (d) { return d.k === "pdf"; }), lv = leaveOf(x), name = "Incident " + x.no + ".pdf", title = "Incident report " + x.no;
    var u = userOf(x.uid) || {};
    var make = function (docs, bad, more) {
      return A.P.buildIncident(x, { department: u.department || "", duty: DUTY[x.duty], to: toNames(x), adv: ADV, days: days, leave: lv && !lv.gone ? lv : null, costs: I.kd === x.id ? costs(x) : [], docs: docs, bad: bad, more: more,
        proof: [ph.length ? A.plural(ph.length, "photo") : "", pf.length - bad.length ? A.plural(pf.length - bad.length, "PDF file") : ""].filter(Boolean).join(" + ") });
    };
    Promise.all(ph.map(function (d) { return part(d.id).then(function (s) { return { img: s, cap: d.cat }; }); })).then(function (docs) {
      if (!pf.length) return { blob: make(docs, [], 0).output("blob"), bad: [] };
      return L().files.lib().then(function (PL) {
        return Promise.all(pf.map(function (d) { return Promise.all(d.ids.map(part)).then(function (t) { return PL.PDFDocument.load(t.join("")).then(function (q) { q.getPageCount(); return q; }).catch(function () { return null; }); }); })).then(function (src) {
          var bad = pf.filter(function (d, i) { return !src[i]; }).map(function (d) { return d.name; }), good = src.filter(Boolean);
          return PL.PDFDocument.load(make(docs, bad, A.sum(good, function (d) { return d.getPageCount(); })).output("arraybuffer")).then(function (out) {
            return good.reduce(function (ch, d) { return ch.then(function () { return out.copyPages(d, d.getPageIndices()); }).then(function (pp) { pp.forEach(function (q) { out.addPage(q); }); }); }, Promise.resolve()).then(function () { return out.save(); });
          }).then(function (b) { return { blob: new Blob([b], { type: "application/pdf" }), bad: bad }; });
        });
      });
    }).then(function (r) {
      I.making = false;
      A.sheet('<h2 style="margin:0 0 6px">📄 Report ready</h2><p class="sub">🔒 It has private medical details. Send it only to the people who need it.</p>' + (r.bad.length ? '<div class="banner warn" style="margin-bottom:12px">This PDF is locked or damaged and could not be added: <b>' + e(r.bad.join(", ")) + "</b></div>" : "") +
        '<div class="btn-row"><button class="btn' + (share ? "" : " primary") + '" id="ir-dl">Download</button>' + (A.canShare() ? '<button class="btn' + (share ? " primary" : "") + '" id="ir-sh">Share</button>' : "") + "</div>", function (box, close) {
        box.querySelector("#ir-dl").onclick = function () { A.saveFile(r.blob, name); close(); };
        var s = box.querySelector("#ir-sh"); if (s) s.onclick = function () { A.shareFile(r.blob, name, title); close(); };
      });
    }).catch(function (er) { I.making = false; A.toast("Couldn't make the PDF: " + A.S.friendly(er).message); });
  }

  // ------------------------------------------------------------------ 8.9.230 medical costs. The KD is never on the report (many people read it):
  // the amount lives only in Expenses (coexp, private) or in the petty cash; costs [{id, date, hospital, by, at}] on the report just says one was added
  function au() { var E = window.EZAudit; return E && E.addStaff && E.info().ok ? E : null; }
  function kd(n) { return (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function funds() { return window.EZPetty && window.EZPetty.addFunds ? window.EZPetty.addFunds() : []; }
  function costs(x) {
    var E = au(); if (!E) return [];
    return E.byInc(x.id).filter(function (c) { return c.status !== "rejected"; }).map(function (c) { return { id: c.id, date: c.date, amount: Number(c.amount) || 0, payTo: c.payTo, chip: E.stChip(c), href: "#/au/x/" + c.id, no: c.no, move: E.main() && (c.status === "checked" || c.status === "approved") }; })
      .concat((window.EZPetty && window.EZPetty.byInc ? window.EZPetty.byInc(x.id) : []).map(function (b) { return { id: b.id, date: b.date, amount: b.amount, payTo: b.payTo, chip: '<span class="status">💵 Petty cash · ' + e(b.state) + "</span>", href: "#/pc/f/" + b.fundId, no: "Petty cash " + b.whName }; }))
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }
  function costCard(x, open) {
    var E = au(), l = costs(x), said = x.costs || [], D = ' data-id="' + e(x.id) + '"';
    if (!E) return said.length ? '<div class="section-title"><h2>Medical costs</h2></div><div class="card stack">' + said.map(function (c) { return "<div>💊 Cost added · " + e(A.fmtDate(c.date) + (c.hospital ? " · " + c.hospital : "")) + "</div>"; }).join("") + '<p class="sub" style="margin:0">🔒 The amount is only for EZ Management and accounts.</p></div>' : "";
    if (!l.length && !open) return "";
    return '<div class="section-title"><h2>💊 Medical costs</h2>' + (l.length ? "<b>" + kd(A.sum(l, function (c) { return c.amount; })) + " KD</b>" : "") + '</div><div class="card stack">' + l.map(function (c) {
      return '<div class="in-cost"><a href="' + e(c.href) + '"><span><b>' + e(A.fmtDate(c.date)) + '</b><b data-notr>' + kd(c.amount) + " KD</b></span><small>" + e(c.no + " · " + (c.payTo ? "give back to " + c.payTo : "paid by the company")) + "</small>" + c.chip + "</a>" +
        (c.move && funds().length ? '<button type="button" class="btn small" data-ia="cost-pc"' + D + ' data-c="' + e(c.id) + '">💵 Pay from petty cash instead</button>' : "") + "</div>";
    }).join("") + (l.length ? '<label class="check"><input type="checkbox" data-in-kd="' + e(x.id) + '"' + (I.kd === x.id ? " checked" : "") + "><span>Show these costs on the report PDF</span></label>" : "") +
      (open ? '<button type="button" class="btn primary" data-ia="cost"' + D + ">💊 Add medical cost</button>" : '<p class="sub" style="margin:0">The report is closed. Open it again to add a cost.</p>') +
      '<p class="sub" style="margin:0">Goes to Expenses by itself. Don\'t add the same receipt there again. Only EZ Management and accounts see the KD here.</p></div>';
  }
  function fundSel(x) {
    var fs = funds(), d = fs.some(function (f) { return f.id === x.wh; }) ? x.wh : fs.length === 1 ? fs[0].id : "";
    return '<div class="field"><label for="in-fund">Which petty cash?</label><select id="in-fund" name="fund" data-nosearch><option value="">Choose…</option>' + fs.map(function (f) { return '<option value="' + e(f.id) + '"' + (f.id === d ? " selected" : "") + ">" + e((f.whName || f.id) + " · " + (f.custName || "") + " · " + kd(f.bal) + " KD on hand") + "</option>"; }).join("") + "</select></div>";
  }
  function tellHolder(fid, x, amount, payTo) {
    var f = funds().filter(function (q) { return q.id === fid; })[0];
    if (f && f.custUid && f.custUid !== me().uid) A.ping([f.custUid], { title: "💵 Give " + kd(amount) + " KD from petty cash", body: (payTo ? "To " + payTo + " · " : "") + "medical cost · " + x.no, href: "#/pc/f/" + fid, prio: "high" });
  }
  function cost(x) {
    var E = au(), lv = visits(x).slice(-1)[0] || {}, used = {}; if (!E) return;
    (x.costs || []).forEach(function (c) { (c.docs || []).forEach(function (d) { used[d] = 1; }); });
    var old = (x.docs || []).filter(function (d) { return d.k === "photo" && d.cat === CATS[2] && !used[d.id]; }), again = "";
    form("💊 Add medical cost", '<div class="grid2">' + A.field("amount", "Amount (KD)", "number", "", 'inputmode="decimal" step="0.001" min="0"') + A.field("date", "Date on the receipt", "date", A.today(), 'max="' + A.today() + '"') + "</div>" +
      A.field("hospital", "Hospital or clinic", "text", lv.hospital || x.hosp && x.hosp.name || "", 'maxlength="120"') + A.field("inv", "Receipt no. (optional)", "text", "", 'maxlength="60"') +
      '<div class="field"><label>Who paid the hospital?</label>' + chips("payer", [["self", x.name], ["other", "Another person"], ["co", "The company"]], "self") + '</div><div class="field" id="in-payer" hidden><label for="in-puid">Who?</label><select id="in-puid" name="puid"><option value="">Choose…</option>' +
      staff().filter(function (u) { return u.uid !== x.uid; }).map(function (u) { return '<option value="' + e(u.uid) + '">' + e(u.name) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label>How is the money given back?</label>' + chips("via", [["co", "🏦 By the accountant"]].concat(funds().length ? [["pc", "💵 From petty cash"]] : []), "co") + '</div><div id="in-pcf" hidden>' + (funds().length ? fundSel(x) : "") + "</div>" +
      '<div class="eyebrow">📷 Receipt photo (required)</div>' + (old.length ? '<label class="check"><input type="checkbox" name="old" checked><span>Use the receipt already in this report (' + A.plural(old.length, "photo") + ")</span></label>" : "") +
      '<div class="wh-photos" id="in-ph"></div><div class="row" style="flex-wrap:wrap;gap:8px"><label class="btn small primary">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-in-file="1" hidden></label><label class="btn small">Choose photo<input type="file" accept="image/*" multiple data-in-file="1" hidden></label></div>',
    "Save", function (f, b) {
      var V = function (k) { return f[k] ? f[k].value.trim() : ""; }, am = Math.round((Number(V("amount")) || 0) * 1000) / 1000, use = f.old && f.old.checked ? old : [], pc = V("via") === "pc", p = userOf(V("puid"));
      if (!(am > 0)) throw new Error("Type the amount.");
      if (!V("date")) throw new Error("Choose the date on the receipt.");
      if (V("date") > A.today()) throw new Error("The date can't be in the future.");
      if (V("date") < x.date) throw new Error("The date can't be before the incident (" + A.fmtDate(x.date) + ").");
      if (V("payer") === "other" && !p) throw new Error("Choose who paid the hospital.");
      if (pc && !V("fund")) throw new Error("Choose which petty cash.");
      if (I.ph.some(function (q) { return typeof q.d !== "string"; })) throw new Error("Please add the receipt as a photo.");
      if (!use.length && !I.ph.length) throw new Error("Add a photo of the receipt.");
      var most = pc ? 4 : MAX;
      if (use.length + I.ph.length > most) throw new Error("Up to " + most + " receipt photos.");
      var key = V("date") + "|" + am;
      if (again !== key && costs(x).some(function (c) { return c.date === V("date") && Math.abs(c.amount - am) < 0.0005; })) { again = key; throw new Error("A cost of " + kd(am) + " KD on this date is already here. If this is a second receipt, tap Save again."); }
      var to = V("payer") === "co" ? "" : V("payer") === "self" ? x.name : p.name, txt = b.textContent, desc = "Medical cost · " + x.no;
      b.disabled = true; b.textContent = "Saving…";
      return Promise.all(use.map(function (d) { return part(d.id); })).then(function (ds) {
        var ph = ds.concat(I.ph.map(function (q) { return q.d; }));
        return pc ? window.EZPetty.addBill(V("fund"), { date: V("date"), vno: V("inv"), payee: to || V("hospital") || "Hospital", purpose: desc, account: "Staff medical", amount: am, whSplit: [{ wh: x.wh === "road" ? V("fund") : x.wh, name: x.wh === "road" ? whName(V("fund")) : x.whName, amount: am }], forUid: x.uid || "", forName: x.name, incId: x.id }, ph).then(function (r) { tellHolder(V("fund"), x, am, to); return r.id; })
          : E.addStaff({ date: V("date"), invNo: V("inv"), amount: am, wh: x.wh, staffUid: x.uid || "", staffName: x.name, payTo: to, payToUid: V("payer") === "self" ? x.uid || "" : V("payer") === "other" ? p.uid : "", desc: desc, incId: x.id, incNo: x.no }, ph);
      }).then(function (id) {
        I.ph = [];
        // the expense is saved: a problem here must not make the person save it twice (EZ Management sees it from Expenses anyway)
        return db().collection("incidents").doc(x.id).update({ updatedAt: now(), costs: FV().arrayUnion({ id: id, date: V("date"), hospital: V("hospital"), docs: use.map(function (d) { return d.id; }), by: me().name || "", at: now() }), history: FV().arrayUnion(hist("Medical cost added", V("hospital"))) })
          .then(function () { step(x, "medical cost added"); }).catch(function () {});
      }).then(function () { A.toast("✅ Saved, also in " + (pc ? "petty cash" : "Expenses")); }).catch(function (er) { b.disabled = false; b.textContent = txt; throw new Error(errTxt(er)); });
    }, function (f) {
      f.addEventListener("in-chip", function () { document.getElementById("in-payer").hidden = f.payer.value !== "other"; document.getElementById("in-pcf").hidden = f.via.value !== "pc"; });
    });
  }
  function costPc(x, id) {
    var c = costs(x).filter(function (q) { return q.id === id; })[0]; if (!c) return;
    form("💵 Pay from petty cash", '<p class="sub" style="margin:0">' + e(kd(c.amount) + " KD" + (c.payTo ? " to " + c.payTo : "")) + ". It moves from the accountant's list to the petty cash, so it is counted once.</p>" + fundSel(x), "Move to petty cash", function (f, b) {
      var fid = f.fund.value, txt = b.textContent; if (!fid) throw new Error("Choose which petty cash.");
      b.disabled = true; b.textContent = "Saving…";
      return au().toPetty(id, fid).then(function () { tellHolder(fid, x, c.amount, c.payTo); A.toast("✅ Moved to petty cash"); }).catch(function (er) { b.disabled = false; b.textContent = txt; throw er; });
    });
  }

  // ------------------------------------------------------------------ events
  document.addEventListener("click", function (ev) {
    var im = ev.target.closest && ev.target.closest("img[data-inph][src]");
    if (im && A) return A.photoViewer(im.src, im.alt);
    var b = ev.target.closest && ev.target.closest("[data-ia]");
    if (!b || !can()) return;
    var a = b.dataset.ia, x = b.dataset.id ? find(b.dataset.id) : null;
    if (a === "chip") {
      var c = b.closest("[data-in-chips]"), inp = c.querySelector("input");
      inp.value = b.dataset.v;
      c.querySelectorAll("[data-ia=chip]").forEach(function (y) { y.classList.toggle("on", y === b); });
      if (inp.name === "went") document.getElementById("in-hosp").hidden = inp.value !== "yes";
      if (inp.name === "duty") document.getElementById("in-work").hidden = inp.value !== "yes";
      if (inp.name === "work") document.getElementById("in-wother").hidden = inp.value !== "Other";
      var fm = c.closest("form"); if (fm) fm.dispatchEvent(new Event("in-chip"));
    } else if (a === "ph-x") { I.ph.splice(Number(b.dataset.i), 1); drawPh(); }
    else if (a === "wh") { I.wh = b.dataset.v; A.route(); }
    else if (a === "tab") { I.tab = b.dataset.v; A.route(); }
    else if (a === "auto") autoForm();
    else if (a === "auto-add") autoAdd();
    else if (!x) return;
    else if (a === "auto-old") autoOld(x);
    else if (a === "visit") visit(x);
    else if (a === "note") note(x);
    else if (a === "cost") cost(x);
    else if (a === "cost-pc") costPc(x, b.dataset.c);
    else if (a === "docs") addDocs(x);
    else if (a === "doc-x") delDoc(x, b.dataset.doc);
    else if (a === "doc-open") { var d = (x.docs || []).filter(function (y) { return y.id === b.dataset.doc; })[0]; if (d) L().files.open(d, "incfiles"); }
    else if (a === "prev") prevent(x);
    else if (a === "fixed") patch(x, { fixDone: A.today() }, hist("Prevention done", x.fix), "✅ Saved", function () { step(x, "prevention done"); });
    else if (a === "leave") makeLeave(x);
    else if (a === "link") patch(x, { leaveId: b.dataset.lv }, hist("Sick leave linked"), "✅ Saved");
    else if (a === "close") closeRep(x);
    else if (a === "reopen") reopen(x);
    else if (a === "group") group(x);
    else if (a === "team") team(x);
    else if (a === "pdf" || a === "share") pdf(x, a === "share");
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!A || !t.getAttribute) return;
    if (t.getAttribute("data-in-kd")) I.kd = t.checked ? t.getAttribute("data-in-kd") : "";
    else if (t.getAttribute("data-in-sign")) setSign(t.getAttribute("data-in-sign"), t.value);
    else if (t.getAttribute("data-in-file") && t.files && t.files.length) pick(t);
    else if (t.id === "f-uid" && t.closest("#inc-form")) document.getElementById("in-oth").hidden = t.value !== "_o";
    else if (t.id === "f-wh" && t.closest("#inc-form")) document.getElementById("in-to").textContent = goes(t.value);
  });
  document.addEventListener("submit", function (ev) { if (ev.target.id === "inc-form") { ev.preventDefault(); save(ev.target); } });

  // ------------------------------------------------------------------ registration (no tile of its own: the button is on the Leave page)
  window.EZIncident = {
    // 8.9.230 on the sick leave page: back to the report it belongs to (only who may see that report has it in the list)
    forLeave: function (ids) { if (!can()) return ""; var x = I.list.filter(function (q) { return q.leaveId && ids.indexOf(q.leaveId) >= 0; })[0]; return x ? '<a class="btn block" style="margin-top:12px" href="#/inc/x/' + e(x.id) + '">🩹 Incident report: hospital visits' + (au() ? " and costs" : "") + "</a>" : ""; },
    button: function () { if (!can()) return ""; var n = due().length; return '<a class="btn block" style="margin-bottom:12px" href="#/inc">🩹 Staff incident reports' + (n ? " (" + n + " to do)" : "") + "</a>"; }
  };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      inc: function (p) {
        A = window.EZApp;
        if (!can()) return '<div class="card empty"><b>Only for supervisors and above</b></div>';
        if (p[1] === "new") return viewForm("");
        if (p[1] === "edit") return viewForm(p[2]);
        if (p[1] === "x") return viewOne(p[2]);
        return viewList();
      }
    },
    banners: function () {
      if (!can()) return "";
      var n = due().length;
      return n ? '<a class="banner warn banner-link" href="#/inc">🩹 ' + A.plural(n, "staff incident report") + " to follow →</a>" : "";
    },
    notify: function () {
      if (!can()) return {};
      return { todo: due().map(function (x) { return { n: 1, text: "Incident report " + x.no + ": " + todos(x).filter(function (o) { return o[2]; })[0][0], href: "#/inc/x/" + x.id }; }), events: [] };
    },
    afterRender: function () {
      A = window.EZApp;
      if (document.getElementById("inc-form")) { I.ph = []; drawPh(); }
      document.querySelectorAll("img[data-inph]:not([src])").forEach(function (g) { part(g.getAttribute("data-inph")).then(function (d) { g.src = d; }).catch(function () {}); });
    },
    holdRefresh: function (h) { return /^#\/inc\/(new|edit)\b/.test(h) && !!document.getElementById("inc-form"); },
    subscribe: function (st, add) {
      A = window.EZApp;
      I.list = []; I.loaded = false; I.err = ""; I.pc = {};
      if (!can()) return;
      var c = db().collection("incidents");
      var got = {}, need = all() ? 1 : 2, put = function (k) { return function (s) {
        got[k] = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        var seen = {}; I.list = (got.a || []).concat(got.b || []).filter(function (x) { return !seen[x.id] && (seen[x.id] = 1); });
        I.loaded = Object.keys(got).length >= need; I.err = ""; A.refresh();
      }; }, err = function (er) { I.loaded = true; if (er && er.code === "permission-denied") I.err = "The new Firebase rules are not published yet (run EZ-server-update.bat once)."; A.refresh(); };
      // a supervisor: the reports they made, and those of the warehouse they are chosen for
      add((all() ? c : c.where("byUid", "==", me().uid)).onSnapshot(put("a"), err));
      if (!all()) add(c.where("whTo", "array-contains", me().uid).onSnapshot(put("b"), err));
    }
  });
})();
