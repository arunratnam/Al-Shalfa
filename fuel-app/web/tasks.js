/*
 * Tasks / jobs: the office gives work to one or more people (date, time, priority, warehouse, place), they tap Started and
 * Done (with a note and photo proof). tasks/{id}: title, details, date, time, priority (normal|urgent), assignees [uid],
 * assigneeNames, warehouse, place, needPhoto, status (open|started|done|cancelled), startedAt/By, doneAt/By/Uid, doneNote,
 * donePhotoIds (in vphotos), history, createdBy/Uid/At.
 */
(function () {
  "use strict";

  var A;
  var T = { tasks: [], loaded: false, day: "", filter: "all", scope: "all", ph: [], photoCache: {} };
  var MAX_PHOTOS = 6;

  function e(s) { return A.esc(s); }
  function user() { return A.st.user || {}; }
  function isOffice() { return A.isOffice(); }
  function db() { return A.S.db(); }
  function now() { return Date.now(); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function findT(id) { return T.tasks.filter(function (t) { return t.id === id; })[0] || null; }
  /** only whoever gave the task (or an admin) changes, cancels or deletes it; only the chosen people finish it */
  function canManage(t) { return isOffice() && (A.isAdmin() || t.createdByUid === user().uid); }
  /** 7.6: task alerts only reach the chosen people and whoever gave the task – not every office account */
  function concern(t) { return mine(t) || t.createdByUid === user().uid; }
  function mine(t) { return (t.assignees || []).indexOf(user().uid) >= 0; }
  function overdue(t) { return (t.status === "open" || t.status === "started") && t.date < A.today(); }
  function hhmm(ms) { var d = new Date(ms); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
  /** uid → warehouse id where that person is clocked in right now (office reads everyone's attendance) */
  function hereNow() {
    var m = {};
    (A.st.allAtt || []).forEach(function (x) { if (!x.outAt && x.ownerUid) m[x.ownerUid] = x.warehouse; });
    return m;
  }
  function leadName(t) { return t.leadUid ? t.leadName || "" : ""; }
  function whName(id) { var w = A.tcfg().warehouses.filter(function (x) { return x.id === id; })[0]; return w ? w.name : ""; }
  var ST = { open: ["To do", "muted"], started: ["Started", "info"], done: ["Done", "good"], cancelled: ["Cancelled", "bad"] };
  function badge(t) {
    if (overdue(t)) return '<span class="status bad">Overdue</span>';
    var s = ST[t.status] || [t.status, "muted"];
    return '<span class="status ' + s[1] + '">' + e(s[0]) + "</span>";
  }
  function sortT(list) {
    var rank = { started: 0, open: 1, done: 2, cancelled: 3 };
    return list.slice().sort(function (a, b) {
      return (rank[a.status] - rank[b.status]) || ((b.priority === "urgent") - (a.priority === "urgent")) || (a.date || "").localeCompare(b.date || "") || (a.time || "99").localeCompare(b.time || "99");
    });
  }

  // ------------------------------------------------------------------ photos (kept in vphotos, like receipts)

  function photo(id) {
    if (T.photoCache[id]) return Promise.resolve(T.photoCache[id]);
    return db().collection("vphotos").doc(id).get().then(function (s) { var d = s.exists ? s.data().data : null; if (d) T.photoCache[id] = d; return d; }).catch(function () { return null; });
  }
  function drawPhotos() {
    var box = document.getElementById("t-photos");
    if (!box) return;
    box.innerHTML = T.ph.map(function (d, i) { return '<div class="wh-ph"><img alt="Photo" src="' + d + '"><button type="button" class="wh-ph-x" data-ta="ph-del" data-i="' + i + '">×</button></div>'; }).join("");
  }

  // ------------------------------------------------------------------ cards and lists

  /** "For: 👤 James Mathew ⭐  👤 Robin Singh" – the people a task was given to, shown wherever the task is listed */
  function whoChips(t, max) {
    var a = t.assignees || [], n = t.assigneeNames || [], k = max || 6;
    return '<span class="t-bwho"><span class="t-for">For</span>' + a.slice(0, k).map(function (uid, i) {
      return '<em class="t-bp' + (uid === t.leadUid ? " lead" : "") + '">' + (A.avatar ? A.avatar({ uid: uid, name: n[i] }, "i", ' style="width:22px;height:22px;font-size:9.5px;font-style:normal"') : "") + e(n[i] || "") + (uid === t.leadUid ? " ⭐" : "") + "</em>";
    }).join("") + (a.length > k ? '<em class="t-bp">+' + (a.length - k) + "</em>" : "") + "</span>";
  }
  function taskRow(t) {
    return '<a class="item task-row' + (t.priority === "urgent" ? " urgent" : "") + '" href="#/task/t/' + e(t.id) + '"><div class="main"><b>' + (t.priority === "urgent" ? "🔴 " : "") + e(t.title) + "</b>" +
      "<span>" + e([A.fmtDate(t.date) + (t.time ? " " + t.time : ""), whName(t.warehouse), t.place].filter(Boolean).join(" · ")) + "</span>" + whoChips(t) +
      (t.status === "done" ? "<span>✓ " + e(t.doneBy || "") + " · " + e(hhmm(t.doneAt)) + (t.doneNote ? " · " + e(t.doneNote) : "") + "</span>" : "") + "</div>" +
      '<div class="side">' + badge(t) + "</div></a>";
  }

  /** Staff home: today's and overdue tasks with Start / Done buttons. */
  function myTasksCard() {
    var list = sortT(T.tasks.filter(function (t) { return mine(t) && (t.status === "open" || t.status === "started") && t.date <= A.today(); }));
    if (!list.length) return "";
    return '<div class="card stack my-tasks"><div class="spread"><div class="eyebrow">My tasks today</div><a class="link" href="#/task">All</a></div>' +
      list.map(function (t) {
        return '<div class="my-task' + (t.priority === "urgent" ? " urgent" : "") + '"><a href="#/task/t/' + e(t.id) + '" class="grow"><b>' + (t.priority === "urgent" ? "🔴 " : "") + e(t.title) + "</b><span>" +
          e([t.time, whName(t.warehouse), t.place].filter(Boolean).join(" · ")) + (overdue(t) ? ' <span class="warnline">· overdue since ' + e(A.fmtDate(t.date)) + "</span>" : "") + "</span></a>" +
          (t.status === "open" ? '<button class="btn small" data-ta="start" data-id="' + e(t.id) + '">Start</button>' : "") +
          '<button class="btn small primary" data-ta="done" data-id="' + e(t.id) + '">Done</button></div>';
      }).join("") + "</div>";
  }

  function viewList() {
    var day = T.day || A.today();
    var h = back("#/more", "More") + '<div class="spread"><h1>' + (isOffice() ? "Tasks" : "My tasks") + "</h1>" + (isOffice() ? '<a class="btn small primary" href="#/task/new">+ New task</a>' : "") + "</div>";
    if (!isOffice()) {
      var open = sortT(T.tasks.filter(function (t) { return mine(t) && (t.status === "open" || t.status === "started"); }));
      var done = T.tasks.filter(function (t) { return mine(t) && t.status === "done"; }).sort(function (a, b) { return (b.doneAt || 0) - (a.doneAt || 0); }).slice(0, 20);
      return h + '<p class="sub">Work the office gave you. Tap Start when you begin and Done when it is finished.</p>' +
        '<div class="section-title"><h2>To do</h2></div>' + (open.length ? '<div class="card flush list">' + open.map(taskRow).join("") + "</div>" : '<div class="card empty"><b>' + (T.loaded ? "Nothing to do right now" : "Loading…") + "</b></div>") +
        (done.length ? '<div class="section-title"><h2>Done recently</h2></div><div class="card flush list">' + done.map(taskRow).join("") + "</div>" : "");
    }
    var pool = T.scope === "all" ? T.tasks : T.tasks.filter(concern);
    var ofDay = pool.filter(function (t) { return t.date === day; }), late = pool.filter(overdue);
    var list = T.filter === "overdue" ? late : ofDay.filter(function (t) {
      return T.filter === "all" || (T.filter === "open" ? t.status === "open" || t.status === "started" : t.status === T.filter);
    });
    var cnt = function (f) { return ofDay.filter(f).length; };
    h += '<p class="sub">Give work to staff and see when it is started and done.</p>' +
      '<div class="tabs" style="margin-bottom:12px"><button class="' + (T.scope === "all" ? "on" : "") + '" data-ta="scope" data-v="all">Everyone</button><button class="' + (T.scope !== "all" ? "on" : "") + '" data-ta="scope" data-v="mine">Mine (given by me / for me)</button></div>' +
      '<div class="spread" style="margin-bottom:12px"><b>' + e(A.fmtDate(day)) + (day === A.today() ? " · Today" : "") + '</b><input type="date" class="mini-date" data-ta-day="1" value="' + e(day) + '" aria-label="Day"></div>' +
      '<div class="kpis">' + A.kpi("Tasks", ofDay.length, "", "") + A.kpi("To do / started", cnt(function (t) { return t.status === "open" || t.status === "started"; }), "", "") +
      A.kpi("Done", cnt(function (t) { return t.status === "done"; }), "", "") + A.kpi("Overdue (all days)", late.length, "", "", late.length > 0) + "</div>" +
      '<div class="chips" style="margin-bottom:12px">' + [["all", "All"], ["open", "To do"], ["done", "Done"], ["overdue", "Overdue"]].map(function (f) {
        return '<button class="chip' + (T.filter === f[0] ? " on" : "") + '" data-ta="filter" data-v="' + f[0] + '">' + e(f[1]) + "</button>";
      }).join("") + "</div>";
    h += list.length ? '<div class="card flush list">' + sortT(list).map(taskRow).join("") + "</div>" : '<div class="card empty"><b>' + (T.loaded ? "No tasks" : "Loading…") + "</b>" + (T.loaded ? "Tap + New task to give someone work." : "") + "</div>";
    if (ofDay.length) h += '<div class="btn-row" style="margin-top:14px">' + (A.canShare() ? '<button class="btn" data-ta="pdf-share">Share day on WhatsApp</button>' : "") + '<button class="btn" data-ta="pdf">Day PDF</button></div>';
    return h;
  }

  // ------------------------------------------------------------------ one task, new / edit

  function viewTask(id) {
    var t = findT(id);
    if (!t) return back("#/task", "Tasks") + '<div class="card empty"><b>' + (T.loaded ? "Task not found" : "Loading…") + "</b></div>";
    var kv = function (k, v, html) { return "<div><span>" + e(k) + "</span><b>" + (html ? v : e(v || "—")) + "</b></div>"; };
    var open = t.status === "open" || t.status === "started";
    var h = back("#/task", isOffice() ? "Tasks" : "My tasks") + '<div class="spread"><h1>' + (t.priority === "urgent" ? "🔴 " : "") + e(t.title) + "</h1>" + badge(t) + "</div>" +
      (mine(t) && open ? '<div class="t-doit"><button class="btn good block big" data-ta="done" data-id="' + e(t.id) + '">✅ Mark as done' + (t.needPhoto ? " · send photo proof" : "") + "</button>" +
        (t.status === "open" ? '<button class="btn block" data-ta="start" data-id="' + e(t.id) + '">▶ I started it</button>' : "") + "</div>" :
        !mine(t) && open ? '<div class="banner" style="margin:0 0 12px">Only ' + e((t.assigneeNames || []).join(", ") || "the chosen people") + " can mark this task as done.</div>" : "") +
      '<div class="card"><div class="kv">' + kv("When", A.fmtDate(t.date) + (t.time ? " " + t.time : "")) + kv("Who", (t.assignees || []).map(function (uid, i) { return '<em class="t-who">' + (A.avatar ? A.avatar({ uid: uid, name: (t.assigneeNames || [])[i] }, "i", ' style="width:28px;height:28px;font-size:11px;font-style:normal;flex:none"') : "") + e((t.assigneeNames || [])[i] || "") + (uid === t.leadUid ? ' <em class="t-lead">⭐ responsible</em>' : "") + "</em>"; }).join("") || "—", true) + kv("Warehouse", whName(t.warehouse)) +
      kv("Place / customer", t.place) + kv("Priority", t.priority === "urgent" ? "Urgent" : "Normal") + kv("Given by", t.createdBy) +
      kv("Started", t.startedAt ? (t.startedBy || "") + " · " + hhmm(t.startedAt) : "") + kv("Done", t.doneAt ? (t.doneBy || "") + " · " + A.fmtDate(new Date(t.doneAt - new Date(t.doneAt).getTimezoneOffset() * 6e4).toISOString().slice(0, 10)) + " " + hhmm(t.doneAt) : "") + "</div>" +
      (t.details ? '<p style="margin:12px 0 0;white-space:pre-wrap">' + e(t.details) + "</p>" : "") +
      (t.needPhoto ? '<p class="sub" style="margin:10px 0 0">📷 A photo is needed when it is done.</p>' : "") + "</div>";
    if (t.status === "done") {
      h += '<div class="section-title"><h2>Done report</h2></div><div class="card stack">' + (t.doneNote ? '<div style="white-space:pre-wrap">' + e(t.doneNote) + "</div>" : "") +
        ((t.donePhotoIds || []).length ? '<div class="wh-photos view">' + t.donePhotoIds.map(function (pid) { return '<div class="wh-ph"><img alt="Photo" data-tph="' + e(pid) + '"></div>'; }).join("") + "</div>" : '<span class="sub" style="margin:0">No photos</span>') + "</div>";
    }
    var btns = [];
    if (canManage(t)) {
      if (t.status !== "done" && t.status !== "cancelled") btns.push('<a class="btn" href="#/task/edit/' + e(t.id) + '">Edit</a>', '<button class="btn bad" data-ta="cancel" data-id="' + e(t.id) + '">Cancel task</button>');
      else btns.push('<button class="btn" data-ta="reopen" data-id="' + e(t.id) + '">Reopen</button>');
      btns.push('<a class="btn" href="#/task/new/' + e(t.id) + '">Copy as new</a>');
    }
    if (btns.length) h += '<div class="btn-row" style="margin-top:14px">' + btns.join("") + "</div>";
    h += '<div class="card stack t-share" style="margin-top:14px"><div class="eyebrow">Task report' + (t.status === "done" ? " with photos" : "") + "</div>" +
      '<div class="btn-row">' + (A.canShare() ? '<button class="btn good" data-ta="rep-share" data-id="' + e(t.id) + '">' + (A.ICON.whatsapp || "") + "Share PDF on WhatsApp</button>" : "") +
      '<button class="btn" data-ta="rep-pdf" data-id="' + e(t.id) + '">⬇ PDF</button><button class="btn" data-ta="rep-text" data-id="' + e(t.id) + '">WhatsApp message</button></div></div>';
    if ((t.history || []).length) h += '<div class="section-title"><h2>History</h2></div><div class="card stack" style="font-size:13.5px">' + t.history.map(function (x) {
      return "<div><b>" + e(x.what) + "</b> · " + e(x.by) + " · " + e(new Date(x.at).toLocaleString()) + (x.note ? '<br><span class="sub" style="margin:0">' + e(x.note) + "</span>" : "") + "</div>";
    }).join("") + "</div>";
    if (canManage(t)) h += '<button class="btn bad block" style="margin-top:14px" data-ta="del" data-id="' + e(t.id) + '">Delete task</button>';
    return h;
  }

  function viewForm(id, copyId) {
    if (!isOffice()) return '<div class="card empty"><b>Only supervisors and above give tasks.</b></div>';
    var t = id ? findT(id) : copyId ? Object.assign({}, findT(copyId) || {}, { date: A.today() }) : { date: T.day || A.today(), priority: "normal", assignees: [], needPhoto: true };
    if (id && !t) return '<div class="card empty"><b>Task not found</b></div>';
    if (id && !canManage(t)) return '<div class="card empty"><b>Only ' + e(t.createdBy || "whoever gave this task") + " or an admin can change it.</b></div>";
    var staff = A.staffOnly(A.st.users).filter(function (u) { return !u.pending && u.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    var here = hereNow();
    return back(id ? "#/task/t/" + e(id) : "#/task", id ? "Task" : "Tasks") + "<h1>" + (id ? "Edit task" : "New task") + "</h1>" +
      '<form id="task-form" class="stack" novalidate' + (id ? ' data-id="' + e(id) + '"' : "") + '><div class="card stack">' +
      A.field("title", "What needs to be done", "text", t.title || "", 'required placeholder="e.g. Receive 2 containers from Gulf Trading"') +
      '<div class="field"><label for="f-tdet">Details (optional)</label><textarea id="f-tdet" name="details" placeholder="Container numbers, contact person, special instructions…">' + e(t.details || "") + "</textarea></div>" +
      '<div class="grid2">' + A.field("date", "Date", "date", t.date || "", "required") + A.field("time", "Time (optional)", "time", t.time || "", "") + "</div>" +
      '<div class="grid2"><div class="field"><label for="f-twh">Warehouse (optional)</label><select id="f-twh" name="warehouse"><option value="">—</option>' +
      A.tcfg().warehouses.map(function (w) { return '<option value="' + e(w.id) + '"' + (t.warehouse === w.id ? " selected" : "") + ">" + e(w.name) + "</option>"; }).join("") + "</select></div>" +
      A.field("place", "Place / customer (optional)", "text", t.place || "", "") + "</div>" +
      '<div class="grid2"><div class="field"><label for="f-tpri">Priority</label><select id="f-tpri" name="priority"><option value="normal">Normal</option><option value="urgent"' + (t.priority === "urgent" ? " selected" : "") + ">🔴 Urgent</option></select></div>" +
      '<label class="check" style="align-self:end"><input type="checkbox" name="needPhoto"' + (t.needPhoto ? " checked" : "") + "><span>Photo needed when done</span></label></div></div>" +
      '<div class="card stack"><div class="spread"><div class="eyebrow">Who does it</div><span class="sub" style="margin:0;font-size:12.5px" id="t-who-n"></span></div>' +
      '<button type="button" class="btn small t-whpick" data-ta="pick-wh" hidden></button>' +
      '<div class="field"><label for="f-tlead">⭐ Responsible person (finishes it and sends the photo)</label><select id="f-tlead" name="lead"><option value="">— anyone of them —</option>' +
      staff.map(function (u) { return '<option value="' + e(u.uid) + '"' + (t.leadUid === u.uid ? " selected" : "") + ">" + e(u.name) + (here[u.uid] ? " · at " + e(whName(here[u.uid])) + " now" : "") + "</option>"; }).join("") + "</select></div>" +
      '<input type="search" class="wh-search" placeholder="Search staff…" data-ta-find="1" aria-label="Search staff">' +
      '<div class="pick-list">' + staff.map(function (u) {
        return '<label class="pick"><input type="checkbox" name="who" value="' + e(u.uid) + '"' + ((t.assignees || []).indexOf(u.uid) >= 0 ? " checked" : "") + "><span><b>" + e(u.name) + "</b>" +
          "<span>" + e([A.roleOf(u), u.vehicle].filter(Boolean).join(" · ")) + (here[u.uid] ? ' · <i class="t-here">● at ' + e(whName(here[u.uid])) + " now</i>" : "") + "</span></span></label>";
      }).join("") + "</div></div>" +
      '<div id="t-msg" class="banner bad" hidden></div><div class="sticky-actions"><a class="btn" href="' + (id ? "#/task/t/" + e(id) : "#/task") + '">Cancel</a><button class="btn primary" type="submit">' + (id ? "Save" : "Give task") + "</button></div></form>";
  }

  function saveTask(f) {
    var v = {};
    new FormData(f).forEach(function (val, k) { if (k !== "who") v[k] = String(val).trim(); });
    var who = Array.prototype.map.call(f.querySelectorAll('[name="who"]:checked'), function (i) { return i.value; });
    if (v.lead && who.indexOf(v.lead) < 0) who.unshift(v.lead); // the responsible person always gets the task
    var msg = document.getElementById("t-msg"), id = f.getAttribute("data-id"), u = user();
    var bad = [];
    if (!v.title) bad.push("what needs to be done");
    if (!v.date) bad.push("the date");
    if (!who.length) bad.push("who does it");
    if (bad.length) { msg.hidden = false; msg.textContent = "Please add " + bad.join(", ") + "."; return; }
    var names = who.map(function (uid) { var x = (A.st.users || []).filter(function (y) { return y.uid === uid; })[0]; return x ? x.name : ""; });
    var data = { title: v.title, details: v.details, date: v.date, time: v.time, warehouse: v.warehouse, place: v.place, priority: v.priority || "normal",
      needPhoto: !!f.querySelector('[name="needPhoto"]').checked, assignees: who, assigneeNames: names, updatedAt: now(),
      leadUid: v.lead || "", leadName: v.lead ? names[who.indexOf(v.lead)] : "" };
    var btn = f.querySelector("button[type=submit]");
    btn.disabled = true;
    var p;
    if (id) {
      var old = findT(id);
      data.history = (old.history || []).concat([{ what: "Changed", by: u.name, at: now() }]);
      p = db().collection("tasks").doc(id).update(A.S.clean(data)).then(function () { return id; });
    } else {
      Object.assign(data, { status: "open", createdAt: now(), createdBy: u.name, createdByUid: u.uid, history: [{ what: "Given to " + names.join(", ") + (data.leadName ? " (responsible: " + data.leadName + ")" : "") + (data.warehouse ? " · " + whName(data.warehouse) : ""), by: u.name, at: now() }] });
      var ref = db().collection("tasks").doc();
      p = ref.set(A.S.clean(data)).then(function () { return ref.id; });
    }
    var before = id ? (findT(id).assignees || []) : [];
    p.then(function (tid) {
      var fresh = who.filter(function (x) { return before.indexOf(x) < 0; });
      if (fresh.length && A.ping) A.ping(fresh, { title: (data.priority === "urgent" ? "Urgent task: " : "New task: ") + data.title,
        body: A.fmtDate(data.date) + (data.time ? " " + data.time : "") + (data.warehouse ? " · " + whName(data.warehouse) : "") + (data.place ? " · " + data.place : "") + (data.leadName ? " · responsible: " + data.leadName : ""), href: "#/task/t/" + tid });
      A.toast(id ? "Task saved" : "Task given to " + names.join(", ")); location.hash = "#/task/t/" + tid;
    })
      .catch(function (x) { btn.disabled = false; msg.hidden = false; msg.textContent = A.S.friendly(x).message; });
  }

  // ------------------------------------------------------------------ actions

  function update(t, fields, what, note) {
    fields.updatedAt = now();
    fields.history = (t.history || []).concat([{ what: what, by: user().name, at: now(), note: note || "" }]);
    return db().collection("tasks").doc(t.id).update(fields);
  }
  function startTask(t) {
    update(t, { status: "started", startedAt: now(), startedBy: user().name }, "Started").then(function () { A.toast("Started"); }).catch(function (x) { A.toast(A.S.friendly(x).message); });
  }
  function doneTask(t) {
    T.ph = [];
    A.sheet('<h2 style="margin:0 0 6px">Done: ' + e(t.title) + "</h2>" +
      '<div class="field"><label for="f-dnote">What was done (optional)</label><textarea id="f-dnote" placeholder="e.g. 2 containers received, seals OK, notes IN-2026-0012"></textarea></div>' +
      '<div class="eyebrow">' + (t.needPhoto ? "Photo proof (required)" : "Photo proof (optional)") + '</div><div class="wh-photos" id="t-photos"></div>' +
      '<div class="row"><label class="btn small primary">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-t-file="1" hidden></label>' +
      '<label class="btn small">Choose<input type="file" accept="image/*" multiple data-t-file="1" hidden></label></div>' +
      '<div id="d-msg" class="banner bad" hidden></div><div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Cancel</button><button class="btn primary" id="t-done-go">Mark as done</button></div>', function (box, close) {
      box.querySelector("#t-done-go").addEventListener("click", function () {
        var b = this, m = box.querySelector("#d-msg");
        if (t.needPhoto && !T.ph.length) { m.hidden = false; m.textContent = "Please add a photo as proof."; return; }
        b.disabled = true;
        var ids = [];
        T.ph.reduce(function (ch, d, i) {
          return ch.then(function () {
            b.textContent = "Uploading photo " + (i + 1) + " of " + T.ph.length + "…";
            var ref = db().collection("vphotos").doc();
            return ref.set({ data: d, ownerUid: user().uid, createdAt: now() }).then(function () { T.photoCache[ref.id] = d; ids.push(ref.id); });
          });
        }, Promise.resolve()).then(function () {
          var note = box.querySelector("#f-dnote").value.trim();
          return update(t, { status: "done", doneAt: now(), doneBy: user().name, doneByUid: user().uid, doneNote: note, donePhotoIds: ids,
            startedAt: t.startedAt || now(), startedBy: t.startedBy || user().name }, "Done", note);
        }).then(function () {
          var to = [t.createdByUid, t.leadUid].filter(function (x, i, a) { return x && x !== user().uid && a.indexOf(x) === i; });
          if (A.ping && to.length) A.ping(to, { title: "✅ Task done: " + t.title, body: "by " + user().name + (ids.length ? " · " + ids.length + " photo" + (ids.length > 1 ? "s" : "") : "") + (t.warehouse ? " · " + whName(t.warehouse) : ""), href: "#/task/t/" + t.id });
          close(); T.ph = [];
          A.sheet('<h2 style="margin:0 0 6px">Well done ✓</h2><p class="sub">' + e(t.createdBy || "The office") + " has been told. Send the report with the photos on WhatsApp too?</p>" +
            '<div class="btn-row">' + (A.canShare() ? '<button class="btn good" data-ta="rep-share" data-id="' + e(t.id) + '" data-close>Share on WhatsApp</button>' : '<button class="btn good" data-ta="rep-text" data-id="' + e(t.id) + '" data-close>WhatsApp message</button>') +
            '<button class="btn" data-close>Not now</button></div>');
        })
          .catch(function (x) { b.disabled = false; b.textContent = "Mark as done"; m.hidden = false; m.textContent = A.S.friendly(x).message; });
      });
    });
  }
  function summary(t) {
    return [(t.priority === "urgent" ? "🔴 URGENT TASK" : "📋 TASK") + (t.status === "done" ? " – DONE ✅" : ""), "*" + t.title + "*",
      "📅 " + A.fmtDate(t.date) + (t.time ? " " + t.time : ""), whName(t.warehouse) ? "🏭 " + whName(t.warehouse) + (t.place ? " · " + t.place : "") : t.place ? "📍 " + t.place : "",
      "👷 " + (t.assigneeNames || []).join(", "), t.leadName ? "⭐ Responsible: " + t.leadName : "", t.details ? "\n" + t.details : "",
      t.status === "done" ? "\n✅ Done by " + (t.doneBy || "") + " · " + A.fmtDate(A.dateOf(t.doneAt)) + " " + hhmm(t.doneAt) + ((t.donePhotoIds || []).length ? " · " + t.donePhotoIds.length + " photo(s)" : "") : "Status: " + ((ST[t.status] || [t.status])[0]),
      t.doneNote ? "📝 " + t.doneNote : "", "Given by " + (t.createdBy || "")].filter(Boolean).join("\n");
  }
  function taskReport(t, mode) {
    if (mode === "text") {
      var l = document.createElement("a"); l.href = "https://wa.me/?text=" + encodeURIComponent(summary(t)); l.target = "_blank"; l.rel = "noopener";
      document.body.appendChild(l); l.click(); l.remove(); return;
    }
    A.toast("Making the report…");
    Promise.all((t.donePhotoIds || []).map(photo)).then(function (ph) {
      var blob = A.P.buildTaskReport({ title: t.title, details: t.details, date: A.fmtDate(t.date) + (t.time ? " " + t.time : ""), warehouse: whName(t.warehouse), place: t.place,
        who: (t.assigneeNames || []).join(", "), lead: t.leadName || "", by: t.createdBy || "", urgent: t.priority === "urgent", status: overdue(t) ? "Overdue" : (ST[t.status] || [t.status])[0],
        started: t.startedAt ? (t.startedBy || "") + " " + hhmm(t.startedAt) : "", done: t.doneAt ? (t.doneBy || "") + " · " + A.fmtDate(A.dateOf(t.doneAt)) + " " + hhmm(t.doneAt) : "",
        note: t.doneNote || "" }, A.C, ph.filter(Boolean)).output("blob");
      var name = "Task " + t.date + " " + t.title.replace(/[^\w\- ]+/g, "").slice(0, 40).trim() + ".pdf";
      if (mode === "share") A.shareFile(blob, name, summary(t)); else A.saveFile(blob, name);
    }).catch(function (x) { A.toast("Couldn't make the PDF: " + x.message); });
  }
  function dayPdf(share) {
    var day = T.day || A.today(), list = sortT(T.tasks.filter(function (t) { return t.date === day; }));
    try {
      var blob = A.P.buildTasks({ label: A.fmtDate(day), tasks: list.map(function (t) {
        return { time: t.time, title: t.title, who: (t.assigneeNames || []).join(", "), where: [whName(t.warehouse), t.place].filter(Boolean).join(" · "), urgent: t.priority === "urgent",
          status: overdue(t) ? "Overdue" : (ST[t.status] || [t.status])[0], done: t.doneAt ? (t.doneBy || "") + " " + hhmm(t.doneAt) : "", note: t.doneNote || "" };
      }), by: user().name }, A.C).output("blob");
      if (share) A.shareFile(blob, "Tasks " + day + ".pdf", "Tasks · " + A.fmtDate(day)); else A.saveFile(blob, "Tasks " + day + ".pdf");
    } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest("[data-ta]");
    if (!el || !A) return;
    var a = el.getAttribute("data-ta"), t = findT(el.getAttribute("data-id"));
    if (a === "filter") { T.filter = el.getAttribute("data-v"); A.route(); }
    else if (a === "scope") { T.scope = el.getAttribute("data-v"); A.route(); }
    else if (a === "start" && t) startTask(t);
    else if (a === "done" && t) doneTask(t);
    else if (a === "ph-del") { T.ph.splice(Number(el.getAttribute("data-i")), 1); drawPhotos(); }
    else if (a === "pdf" || a === "pdf-share") dayPdf(a === "pdf-share");
    else if ((a === "rep-share" || a === "rep-pdf" || a === "rep-text") && t) taskReport(t, a === "rep-share" ? "share" : a === "rep-pdf" ? "pdf" : "text");
    else if (a === "pick-wh") {
      var wsel = document.getElementById("f-twh"), here = hereNow(), n = 0;
      document.querySelectorAll('[name="who"]').forEach(function (c) { if (wsel && here[c.value] === wsel.value) { c.checked = true; n++; } });
      var c2 = document.getElementById("t-who-n"); if (c2) c2.textContent = document.querySelectorAll('[name="who"]:checked').length + " chosen";
      A.toast(n + " ticked");
    }
    else if ((a === "cancel" || a === "reopen") && t) {
      update(t, { status: a === "cancel" ? "cancelled" : "open", doneAt: null, doneBy: "" }, a === "cancel" ? "Cancelled" : "Reopened").then(function () { A.toast(a === "cancel" ? "Task cancelled" : "Task reopened"); })
        .catch(function (x) { A.toast(A.S.friendly(x).message); });
    } else if (a === "del" && t) {
      A.sheet('<h2 style="margin:0 0 8px">Delete this task?</h2><p class="sub">' + e(t.title) + '</p><div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="t-del-go">Delete</button></div>', function (box, close) {
        box.querySelector("#t-del-go").addEventListener("click", function () {
          db().collection("tasks").doc(t.id).delete().then(function () { close(); A.toast("Deleted"); location.hash = "#/task"; }).catch(function (x) { A.toast(A.S.friendly(x).message); });
        });
      });
    }
  });
  document.addEventListener("click", function (ev) {
    var img = ev.target.closest && ev.target.closest(".wh-photos.view img[data-tph][src]");
    if (img && A) A.sheet('<img class="wh-ph-big" alt="Photo" src="' + img.src + '"><div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Close</button></div>');
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (t.getAttribute && t.getAttribute("data-ta-day")) { T.day = t.value || A.today(); A.route(); return; }
    if (t.getAttribute && t.getAttribute("data-t-file") && t.files && t.files.length) {
      var files = Array.prototype.slice.call(t.files).slice(0, Math.max(0, MAX_PHOTOS - T.ph.length));
      files.reduce(function (ch, f) { return ch.then(function () { return A.compressImage(f, 1280, 300000).then(function (d) { T.ph.push(d); drawPhotos(); }); }); }, Promise.resolve())
        .catch(function (x) { A.toast(x.message); });
      t.value = "";
    }
    if (t.id === "f-twh") pickBtn();
    if (t.name === "who") { var n = document.querySelectorAll('[name="who"]:checked').length, c = document.getElementById("t-who-n"); if (c) c.textContent = n ? n + " chosen" : ""; }
  });
  /** "Tick everyone at Ardiya now (3)" under Who does it, when a warehouse is chosen */
  function pickBtn() {
    var b = document.querySelector(".t-whpick"), w = document.getElementById("f-twh");
    if (!b || !w) return;
    var here = hereNow(), n = Object.keys(here).filter(function (u) { return here[u] === w.value; }).length;
    b.hidden = !w.value;
    b.disabled = !n;
    b.textContent = n ? "✓ Tick everyone at " + whName(w.value) + " now (" + n + ")" : "Nobody is clocked in at " + whName(w.value) + " now";
  }
  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (t.getAttribute && t.getAttribute("data-ta-find")) {
      var q = t.value.toLowerCase();
      document.querySelectorAll(".pick-list .pick").forEach(function (p) { p.hidden = q && p.textContent.toLowerCase().indexOf(q) < 0; });
    }
  });
  document.addEventListener("submit", function (ev) {
    if (ev.target.id === "task-form") { ev.preventDefault(); saveTask(ev.target); }
  });

  // ------------------------------------------------------------------ registration

  (window.EZModules = window.EZModules || []).push({
    /** Dashboard: today's tasks and the ones finished today. */
    dash: function () {
      A = window.EZApp;
      if (!A.isOffice()) return null;
      var day = A.today(), list = T.tasks.filter(function (t) { return t.date === day && t.status !== "cancelled"; });
      var done = list.filter(function (t) { return t.status === "done"; }).length, late = T.tasks.filter(function (t) { return overdue(t) && concern(t); }).length;
      return {
        tiles: [{ key: "tasks", label: "Tasks today", value: done + " / " + list.length, unit: "done", note: late ? late + " overdue" : "none overdue", href: "#/task", icon: "list", tone: late ? "bad" : "" }],
        actions: late ? [{ n: late, text: "overdue task" + (late > 1 ? "s" : ""), href: "#/task", tone: "bad", icon: "list" }] : [],
        feed: T.tasks.filter(function (t) { return t.status === "done" && t.doneAt && A.dateOf(t.doneAt) === day; }).map(function (t) {
          return { at: t.doneAt, icon: "✓", tone: "good", text: "Task done: " + t.title + (t.doneBy ? " · " + t.doneBy : ""), href: "#/task/t/" + t.id };
        }),
        quick: [{ href: "#/task/new", label: "New task", icon: "list" }]
      };
    },
    under: "more",
    pages: {
      task: function (parts) {
        A = window.EZApp;
        if (parts[1] === "t") return viewTask(parts[2]);
        if (parts[1] === "new") return viewForm(null, parts[2]);
        if (parts[1] === "edit") return viewForm(parts[2]);
        return viewList();
      }
    },
    menu: function () {
      A = window.EZApp;
      var n = isOffice() ? T.tasks.filter(function (t) { return overdue(t) && concern(t); }).length : T.tasks.filter(function (t) { return mine(t) && (t.status === "open" || t.status === "started") && t.date <= A.today(); }).length;
      return [{ href: "#/task", label: isOffice() ? "Tasks" : "My tasks", icon: A.ICON.list, note: isOffice() ? "Give work to staff, see when it is done" : "Work the office gave you", badge: n || "" }];
    },
    banners: function () {
      A = window.EZApp;
      if (isOffice()) {
        // every office account sees today's open tasks (urgent and overdue first), each with the people it was given to
        var list = sortT(T.tasks.filter(function (t) { return (t.status === "open" || t.status === "started") && t.date <= A.today() && !mine(t); }));
        var urgent = list.filter(function (t) { return t.priority === "urgent"; }).length, late = list.filter(overdue).length, h = "";
        if (list.length) {
          h = '<div class="card t-board' + (urgent ? " urg" : late ? " late" : "") + '"><div class="spread"><b>📋 Tasks not done yet · ' + list.length + "</b>" + '<a href="#/task">All tasks →</a></div>' +
            ((urgent || late) ? '<div class="t-bsum">' + [urgent ? "🔴 " + urgent + " urgent" : "", late ? "⏰ " + late + " overdue" : ""].filter(Boolean).join(" · ") + "</div>" : "") +
            list.slice(0, 5).map(function (t) {
              return '<a class="t-brow ' + (t.priority === "urgent" ? "urg" : overdue(t) ? "late" : "") + '" href="#/task/t/' + e(t.id) + '"><span class="t-btl"><span class="spread"><b>' + e(t.title) + "</b>" + badge(t) + "</span>" +
                '<span class="t-bsub">' + e([overdue(t) ? "overdue since " + A.fmtDate(t.date) : (t.time ? "today " + t.time : "today"), whName(t.warehouse), "by " + (t.createdBy || "")].filter(Boolean).join(" · ")) + "</span>" +
                whoChips(t, 4) + "</span></a>";
            }).join("") + (list.length > 5 ? '<a class="t-more" href="#/task">+ ' + (list.length - 5) + " more →</a>" : "") + "</div>";
        }
        return myTasksCard() + h; // supervisors and managers get their own tasks too
      }
      return myTasksCard();
    },
    notify: function () {
      A = window.EZApp;
      var todo = [], events = [], me = user().uid;
      if (isOffice()) {
        var late = T.tasks.filter(function (t) { return overdue(t) && t.createdByUid === me && !mine(t); }).length;
        if (late) todo.push({ n: late, text: late > 1 ? "tasks you gave overdue" : "task you gave overdue", href: "#/task" });
        var mineOpen = T.tasks.filter(function (t) { return mine(t) && (t.status === "open" || t.status === "started") && t.date <= A.today(); }).length;
        if (mineOpen) todo.push({ n: mineOpen, text: mineOpen > 1 ? "tasks for you today" : "task for you today", href: "#/task" });
        T.tasks.forEach(function (t) {
          if (t.doneAt && t.doneByUid !== me && (t.createdByUid === me || t.leadUid === me)) events.push({ at: t.doneAt, icon: "✅", text: "Task done by " + (t.doneBy || "") + ": " + t.title, href: "#/task/t/" + t.id });
        });
      } else {
        var open = T.tasks.filter(function (t) { return mine(t) && (t.status === "open" || t.status === "started") && t.date <= A.today(); }).length;
        if (open) todo.push({ n: open, text: open > 1 ? "tasks for you today" : "task for you today", href: "#/task" });
      }
      T.tasks.forEach(function (t) {
        if (mine(t) && t.createdByUid !== me && t.createdAt) events.push({ at: t.createdAt, icon: t.priority === "urgent" ? "🔴" : "📋", text: "New task for you: " + t.title + " (" + A.fmtDate(t.date) + ")", href: "#/task/t/" + t.id });
      });
      return { todo: todo, events: events };
    },
    afterRender: function () {
      pickBtn();
      A = window.EZApp;
      document.querySelectorAll("img[data-tph]:not([src])").forEach(function (img) { photo(img.getAttribute("data-tph")).then(function (d) { if (d) img.src = d; }); });
      var c = document.getElementById("t-who-n");
      if (c) { var n = document.querySelectorAll('[name="who"]:checked').length; c.textContent = n ? n + " chosen" : ""; }
    },
    holdRefresh: function (hash) { return /^#\/task\/(new|edit)\b/.test(hash) || !!document.getElementById("t-photos"); },
    subscribe: function (st, add) {
      A = window.EZApp;
      T.tasks = [];
      T.loaded = false;
      // the last 60 days and anything later; staff only see their own (the rules allow nothing else)
      var from = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
      var q = isOffice() ? db().collection("tasks").where("date", ">=", from) : db().collection("tasks").where("assignees", "array-contains", user().uid);
      add(q.onSnapshot(function (s) {
        T.tasks = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        T.loaded = true;
        A.refresh();
      }, function () { T.loaded = true; A.refresh(); }));
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
