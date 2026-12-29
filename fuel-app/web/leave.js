/*
 * Leave requests. leaves/{id}: ownerUid, ownerName, employeeId, type, from, to, days (working days: without the weekly rest day
 * and public holidays), calDays, reason, photoIds (medical certificate, in vphotos), files (8.9.171: PDFs [{name, size, ids}] – ids = the parts
 * of the file in vphotos, in order), status pending|approved|rejected|cancelled,
 * decidedBy/Uid/At, decisionNote, history, createdAt; place / awayPhone (8.9.175: travelling to, phone there).
 * 8.9.175 extension = its own leave from the day after, with extOf (id of the first leave) and extFrom / extTo (that leave's dates).
 * Annual entitlement per person: users/{uid}.leaveDays (default 30, set by the admin). Approved by supervisors and above, never their own.
 */
(function () {
  "use strict";

  var A;
  var L = { list: [], cfg: {}, loaded: false, tab: "todo", ph: [], photoCache: {} };
  var TYPES = ["Annual", "Sick", "Emergency", "Unpaid", "Hajj", "Maternity", "Other"];
  var DEFAULT_DAYS = 30;

  function e(s) { return A.esc(s); }
  function user() { return A.st.user || {}; }
  function isOffice() { return A.isOffice(); }
  function db() { return A.S.db(); }
  function now() { return Date.now(); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function findL(id) { return L.list.filter(function (x) { return x.id === id; })[0] || null; }
  var STS = { pending: ["Waiting", "warn"], approved: ["Approved", "good"], rejected: ["Rejected", "bad"], cancelled: ["Cancelled", "muted"] };
  function badge(x) { var s = STS[x.status] || [x.status, "muted"]; return '<span class="status ' + s[1] + '">' + e(s[0]) + "</span>"; }
  function iso(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function parse(s) { var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function range(x) { return A.fmtDate(x.from) + (x.to !== x.from ? " – " + A.fmtDate(x.to) : ""); }

  /** Working days between two dates: without the weekly rest day and public holidays. */
  function countDays(from, to) {
    if (!from || !to || to < from) return { work: 0, cal: 0 };
    var c = A.tcfg(), rest = Number(c.ot.restDay), hol = {}, work = 0, cal = 0;
    (c.holidays || []).forEach(function (h) { hol[h.date] = 1; });
    for (var d = parse(from), end = parse(to); d <= end; d.setDate(d.getDate() + 1)) {
      cal++;
      if (d.getDay() !== rest && !hol[iso(d)]) work++;
    }
    return { work: work, cal: cal };
  }
  function yearOf(x) { return String(x.from || "").slice(0, 4); }
  function balance(u, year) {
    year = year || A.today().slice(0, 4);
    var mine = L.list.filter(function (x) { return x.ownerUid === u.uid && x.status === "approved" && yearOf(x) === year; });
    var sum = function (t) { return A.sum(mine.filter(function (x) { return x.type === t; }), function (x) { return x.days || 0; }); };
    var ent = u.leaveDays !== undefined && u.leaveDays !== "" ? Number(u.leaveDays) : DEFAULT_DAYS, used = sum("Annual");
    var waiting = A.sum(L.list.filter(function (x) { return x.ownerUid === u.uid && x.status === "pending" && x.type === "Annual" && yearOf(x) === year; }), function (x) { return x.days || 0; });
    return { ent: ent, used: used, left: ent - used, waiting: waiting, sick: sum("Sick"), unpaid: sum("Unpaid"), other: A.sum(mine.filter(function (x) { return ["Annual", "Sick", "Unpaid"].indexOf(x.type) < 0; }), function (x) { return x.days || 0; }) };
  }
  /** 8.9.167 "Day off" is its own word, the rest are "Annual leave", "Sick leave" … */
  function kind(x) { return x.type === "Day off" ? "Day off" : x.type === "Annual" ? "Annual leave (vacation)" : x.type + " leave"; }
  // ---- 8.9.177 (owner: "final approval and signature by whoever manages that warehouse; some staff are fixed to a warehouse"):
  // users.homeWh = the fixed warehouse ("" = not fixed), settings/leavecfg.mgr {warehouse: [uid]} = who signs there; both set by EZ Management
  function userOf(x) { return (A.st.users || []).filter(function (u) { return u.uid === x.ownerUid; })[0] || (x.ownerUid === user().uid ? user() : null); }
  function whList() { return A.tcfg().warehouses || []; }
  function whNm(id) { var w = whList().filter(function (x) { return x.id === id; })[0]; return w ? w.name : id || ""; }
  /** the warehouse of a leave: as it was when decided, while it waits as it is now */
  function whOf(x) { var u = userOf(x); return x.status !== "pending" && x.homeWhName ? x.homeWhName : u && u.homeWh ? whNm(u.homeWh) : x.homeWhName || ""; }
  function whSnap(u) { return { homeWh: u && u.homeWh || "", homeWhName: u && u.homeWh ? whNm(u.homeWh) : "" }; }
  function mgrs(u) { return u && u.homeWh && (L.cfg.mgr || {})[u.homeWh] || []; }
  function mgrName(id) { var u = (A.st.users || []).filter(function (x) { return x.uid === id; })[0]; return u && u.name || (L.cfg.names || {})[id] || ""; }
  /** who approves this person's leave, in words */
  function signers(u) { var l = mgrs(u).filter(function (id) { return id !== u.uid; }).map(mgrName).filter(Boolean); return l.length ? l.join(" / ") : mgrs(u).length || (u && u.role === "admin") ? "EZ Management" : "any manager"; }
  /** may I approve, give, extend and cancel this person's leave? (rules: lvOk) – EZ Management: everyone; the managers chosen for the person's
      warehouse; not fixed, or nobody chosen there: any manager / admin. Never my own, and for admins only EZ Management. */
  function canSign(u) {
    var me = user();
    if (!u || u.uid === me.uid || !isOffice()) return false;
    if (A.canPeople()) return true;
    if (u.role === "admin") return false;
    var l = mgrs(u);
    return l.length ? l.indexOf(me.uid) >= 0 : A.canApprove();
  }
  function canGiveTo(u) { return canSign(u) && u.mainOwner !== true; }
  function canGive() { return A.canPeople() || (isOffice() && (A.st.users || []).some(function (u) { return canGiveTo(u) && !u.pending && u.active !== false; })); }
  function askTo(u) { var l = mgrs(u).filter(function (id) { return id !== u.uid; }); return l.length ? l.concat(["_admin"]) : u.role === "admin" || mgrs(u).length ? ["_admin"] : ["_managers"]; }
  // the approver's signature: the saved one, or by finger
  // 8.9.179: three ways – the saved signature, signing on the screen, or "pen" = the line stays open on the PDF and is signed on paper
  function signHtml(word) {
    var sg = user().signature, on = sg ? "saved" : "draw";
    return '<div class="eyebrow" style="margin-top:12px">✍️ Your signature (' + e(user().name || "") + ')</div><div class="chips lv-sgm" style="flex-wrap:wrap;margin:6px 0 10px">' +
      (sg ? [["saved", "✔ My saved signature"]] : []).concat([["draw", "✍️ Sign on the screen"], ["pen", "🖊️ With pen on paper"]]).map(function (m) {
        return '<button type="button" class="chip' + (m[0] === on ? " on" : "") + '" data-sgm="' + m[0] + '">' + m[1] + "</button>"; }).join("") + "</div>" +
      (sg ? '<div data-sgp="saved"><img class="sig-img" alt="" src="' + e(sg) + '" style="height:44px"></div>' : "") +
      '<div data-sgp="draw"' + (sg ? " hidden" : "") + '><div class="sig" id="lv-sig"><canvas></canvas><div class="base"></div><div class="ph">Sign here</div></div><button type="button" class="btn small" id="lv-sigclr">Clear</button></div>' +
      '<div data-sgp="pen" class="banner info" hidden>The signature line stays open. Download the PDF, print it and sign with a pen. You can add a photo of the signed paper to this ' + (word || "leave") + " later.</div>";
  }
  /** → function giving the signature ("" = not signed yet, "pen" = signed on paper) */
  function signWire(box) {
    var pad = null, mode = user().signature ? "saved" : "draw";
    var show = function () {
      box.querySelectorAll("[data-sgm]").forEach(function (b) { b.classList.toggle("on", b.dataset.sgm === mode); });
      box.querySelectorAll("[data-sgp]").forEach(function (d) { d.hidden = d.dataset.sgp !== mode; });
      if (mode === "draw" && !pad) pad = A.signaturePad(box.querySelector("#lv-sig"), true);
    };
    box.querySelectorAll("[data-sgm]").forEach(function (b) { b.addEventListener("click", function () { mode = b.dataset.sgm; box.querySelectorAll(".banner.bad").forEach(function (m) { m.hidden = true; }); show(); }); });
    box.querySelector("#lv-sigclr").addEventListener("click", function () { if (pad) pad.clear(); });
    show();
    return function () { return mode === "pen" ? "pen" : mode === "saved" ? user().signature : pad && !pad.isEmpty() ? pad.toDataURL() : ""; };
  }
  function tellAdmins(title, body, id) { if (A.ping && !A.canPeople()) A.ping(["_admin"], { title: title, body: body + " · by " + (user().name || ""), href: "#/leave/x/" + id }); }
  function nextDay(s) { var d = parse(s); d.setDate(d.getDate() + 1); return iso(d); }
  // ---- 8.9.175 extensions: the first leave stays as it was approved, every extension is a leave of its own that starts the day after
  function rootId(x) { return x.extOf || x.id; }
  function family(x) { return L.list.filter(function (y) { return rootId(y) === rootId(x) && y.ownerUid === x.ownerUid; }).sort(function (a, c) { return a.from.localeCompare(c.from); }); }
  /** the real last day: this leave and the approved extensions right after it */
  function endOf(x) {
    return family(x).reduce(function (end, y) { return y.status === "approved" && y.from === nextDay(end) ? y.to : end; }, x.to);
  }
  function extWaiting(x) { return family(x).filter(function (y) { return y.extOf && y.status === "pending"; })[0] || null; }
  function laterExt(x) { return family(x).filter(function (y) { return y.id !== x.id && y.extOf && y.from > x.to && (y.status === "approved" || y.status === "pending"); })[0] || null; }
  /** first working day after the leave (not a rest day or public holiday) */
  function backOn(x) {
    var d = nextDay(endOf(x)), i = 0;
    while (countDays(d, d).work === 0 && i++ < 30) d = nextDay(d);
    return d;
  }
  /** options "stored value" / "words on the screen" */
  function typeField(types, value) {
    return A.selectField("type", types[0] === "Day off" ? "What kind" : "Type of leave", types, value).replace(/<option( selected)?>Annual</, '<option value="Annual"$1>Annual leave (vacation)<');
  }
  function awayFields(x) {
    return '<div class="grid2">' + A.field("place", "Travelling to (optional)", "text", (x || {}).place || "", 'placeholder="e.g. India"') + A.field("awayPhone", "Phone there (optional)", "tel", (x || {}).awayPhone || "", 'placeholder="with country code"') + "</div>";
  }
  function shortD(s) { return parse(s).toLocaleDateString("en-GB", { day: "numeric", month: "short" }); }
  window.EZLeave = {
    /** PDF files saved in parts – also used by maintenance.js */
    files: { isPdf: isPdf, read: readPdf, size: sizeTxt, open: openPdf, lib: pdfLib, PART: 900000 },
    /** the approved leave / day off a person has on that day (null = none) – office phones know everyone's */
    offOn: function (uid, day) { return onLeave(day).filter(function (x) { return x.ownerUid === uid; })[0] || null; },
    offText: function (x) { return "🌴 " + kind(x) + " until " + shortD(endOf(x)); },
    // 8.9.207 for the staff incident reports (incident.js): the normal leave sheet filled in, who signs, and the leave with its real last day
    sign: { html: signHtml, wire: signWire },
    /** the people chosen for a warehouse (null = not loaded yet) */
    whTo: function (wh) { return L.cfgUp ? ((L.cfg.mgr || {})[wh] || []).slice() : null; },
    name: function (uid) { return mgrName(uid); },
    give: function (o) { A = window.EZApp; putOff(o.uid, o); },
    askTo: function (uid) { var u = (A.st.users || []).filter(function (x) { return x.uid === uid; })[0]; return u ? askTo(u) : ["_managers"]; },
    signers: function (uid) { return signers((A.st.users || []).filter(function (x) { return x.uid === uid; })[0]); },
    info: function (id) { var x = findL(id); return x ? { id: x.id, status: x.status, from: x.from, end: x.status === "approved" ? endOf(x) : x.to } : L.loaded ? { id: id, status: "cancelled", gone: true } : null; },
    over: function (uid, from, to) { var x = L.list.filter(function (y) { return y.ownerUid === uid && y.type === "Sick" && !y.extOf && (y.status === "pending" || y.status === "approved") && y.from <= to && y.to >= from; })[0]; return x ? window.EZLeave.info(x.id) : null; },
    canPut: function (uid) { A = window.EZApp; return canGiveTo((A.st.users || []).filter(function (u) { return u.uid === uid; })[0]); },
    biz: function () {
    if (!L.loaded) return null; // 8.9.136 business dashboard
    return { today: onLeave(A.today()).length, pending: L.list.filter(function (x) { return x.status === "pending"; }).length };
  } };
  function onLeave(day) {
    return L.list.filter(function (x) { return x.status === "approved" && x.from <= day && x.to >= day; });
  }
  function toDecide() { var me = user().uid; return L.list.filter(function (x) { return x.status === "pending" && x.ownerUid !== me && canSign(userOf(x)); }); }

  // ------------------------------------------------------------------ pages

  function row(x, showName) {
    return '<a class="item" href="#/leave/x/' + e(x.id) + '"><div class="main"><b>' + (showName ? e(x.ownerName) + " · " : "") + e(kind(x)) + "</b><span>" +
      e(range(x)) + " · " + x.days + " working day" + (x.days === 1 ? "" : "s") + "</span>" +
      (showName && whOf(x) ? "<span>🏢 " + e(whOf(x)) + "</span>" : "") + (x.extOf ? "<span>➕ Extension</span>" : "") + (x.status === "approved" && endOf(x) > x.to ? "<span><b>➕ Extended until " + e(A.fmtDate(endOf(x))) + "</b></span>" : "") + (x.place ? "<span>✈️ " + e(x.place) + "</span>" : "") + (x.reason ? "<span>" + e(x.reason) + "</span>" : "") + "</div>" +
      '<div class="side">' + badge(x) + "</div></a>";
  }
  function viewLeave() {
    var u = user(), b = balance(u), me = u.uid;
    var mine = L.list.filter(function (x) { return x.ownerUid === me; }).sort(function (a, c) { return (c.from || "").localeCompare(a.from || ""); });
    var h = back("#/more", "More") + '<div class="spread"><h1>Leave</h1><a class="btn small primary" href="#/leave/new">+ Request leave</a></div>' +
      (canGive() ? '<button class="btn block" style="margin-bottom:12px" data-la="put">🌴 Give leave or vacation to staff</button>' : "") +
      (window.EZIncident ? window.EZIncident.button() : "") +
      (A.canPeople() ? '<a class="btn block" style="margin-bottom:12px" href="#/leave/wh">🏢 Staff warehouses and who signs</a>' : "");
    var myPart = '<div class="kpis">' + A.kpi("Annual leave left", b.left, "days", "of " + b.ent + " this year" + (b.waiting ? " · " + b.waiting + " waiting" : ""), b.left < 0) +
      A.kpi("Annual used", b.used, "days", A.today().slice(0, 4)) + A.kpi("Sick leave", b.sick, "days", "this year") + A.kpi("Unpaid / other", b.unpaid + b.other, "days", "this year") + "</div>" +
      '<div class="section-title"><h2>My requests</h2></div>' + (mine.length ? '<div class="card flush list">' + mine.map(function (x) { return row(x, false); }).join("") + "</div>" :
        '<div class="card empty"><b>' + (L.loaded ? "No leave requests yet" : "Loading…") + "</b></div>");
    if (!isOffice()) return h + '<p class="sub">Ask for leave here. You see the answer in the bell.</p><p class="sub">' + (u.homeWh ? "🏢 " + e(whNm(u.homeWh)) + " · " : "") + 'Approved and signed by: <b>' + e(signers(u)) + '</b></p>' + myPart;
    var todo = toDecide(), today = A.today(), soon = iso(new Date(Date.now() + 30 * 864e5));
    var upcoming = L.list.filter(function (x) { return x.status === "approved" && x.to >= today && x.from <= soon; }).sort(function (a, c) { return a.from.localeCompare(c.from); });
    h += '<div class="chips" style="margin-bottom:12px">' + [["todo", "To approve" + (todo.length ? " (" + todo.length + ")" : "")], ["away", "On leave"], ["bal", "Balances"], ["all", "All requests"], ["mine", "Mine"]].map(function (t) {
      return '<button class="chip' + (L.tab === t[0] ? " on" : "") + '" data-la="tab" data-v="' + t[0] + '">' + e(t[1]) + "</button>";
    }).join("") + "</div>";
    if (L.tab === "todo") return h + (todo.length ? '<div class="card flush list">' + todo.sort(function (a, c) { return a.from.localeCompare(c.from); }).map(function (x) { return row(x, true); }).join("") + "</div>" :
      '<div class="card empty"><b>' + (L.loaded ? "No requests waiting" : "Loading…") + "</b></div>");
    if (L.tab === "away") {
      var tod = onLeave(today);
      return h + '<div class="section-title"><h2>On leave today</h2><span class="sub" style="margin:0">' + tod.length + "</span></div>" +
        (tod.length ? '<div class="card flush list">' + tod.map(function (x) { return row(x, true); }).join("") + "</div>" : '<div class="card empty"><b>Nobody is on leave today</b></div>') +
        '<div class="section-title"><h2>Next 30 days</h2></div>' + (upcoming.length ? '<div class="card flush list">' + upcoming.map(function (x) { return row(x, true); }).join("") + "</div>" : '<div class="card empty"><b>No leave planned</b></div>');
    }
    if (L.tab === "bal") {
      var staff = A.staffOnly(A.st.users).filter(function (x) { return !x.pending && x.active !== false; }).sort(function (a, c) { return (a.name || "").localeCompare(c.name || ""); });
      return h + '<p class="sub" style="font-size:13px">Annual leave for ' + A.today().slice(0, 4) + ". " + (A.canPeople() ? "Tap Set to change someone's yearly entitlement." : "") + "</p>" +
        '<div class="card flush table-wrap"><table><thead><tr><th>Staff</th><th class="r">Per year</th><th class="r">Used</th><th class="r">Waiting</th><th class="r">Left</th><th class="r">Sick</th><th class="r">Unpaid</th><th></th></tr></thead><tbody>' +
        staff.map(function (s) {
          var bb = balance(s);
          return "<tr><td><b>" + e(s.name) + '</b></td><td class="r">' + bb.ent + '</td><td class="r">' + bb.used + '</td><td class="r">' + (bb.waiting || "—") + '</td><td class="r"><b' + (bb.left < 0 ? ' class="warnline"' : "") + ">" + bb.left +
            '</b></td><td class="r">' + (bb.sick || "—") + '</td><td class="r">' + (bb.unpaid || "—") + "</td><td>" + (A.canPeople() ? '<button class="btn small" data-la="ent" data-uid="' + e(s.uid) + '">Set</button>' : "") + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    if (L.tab === "mine") return h + myPart;
    var all = L.list.slice().sort(function (a, c) { return (c.from || "").localeCompare(a.from || ""); });
    return h + (all.length ? '<div class="card flush list">' + all.map(function (x) { return row(x, true); }).join("") + "</div>" : '<div class="card empty"><b>No leave requests</b></div>') +
      (all.length ? '<div class="btn-row" style="margin-top:14px"><button class="btn" data-la="csv">Excel (CSV)</button></div>' : "");
  }

  // ---- 8.9.171 documents: photos and PDFs. L.ph = the ones not saved yet: a photo (data URL) or {name, size, data} (a PDF)
  var MAX_DOCS = 6, PDF_MAX = 5 * 1024 * 1024, PART = window.EZLeave.files.PART; // one Firestore document holds < 1 MB, so a bigger PDF is saved in parts
  function docPick() {
    return '<div class="wh-photos" id="l-photos"></div><div class="row" style="flex-wrap:wrap;gap:8px"><label class="btn small primary">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-l-file="1" hidden></label>' +
      '<label class="btn small">Choose photo / PDF<input type="file" accept="image/*,application/pdf,.pdf" multiple data-l-file="1" hidden></label></div>';
  }
  function isPdf(f) { return f.type === "application/pdf" || /\.pdf$/i.test(f.name || ""); }
  function readPdf(f) {
    if (f.size > PDF_MAX) return Promise.reject(new Error(f.name + " is too big (" + (f.size / 1048576).toFixed(1) + " MB). Up to 5 MB."));
    return new Promise(function (ok, no) {
      var r = new FileReader(), bad = function () { no(new Error("Couldn't read " + f.name + ".")); };
      r.onload = function () { var b = String(r.result).split(",")[1] || ""; if (b.slice(0, 5) === "JVBER") ok({ name: f.name, size: f.size, data: b }); else no(new Error(f.name + " is not a PDF file.")); };
      r.onerror = bad;
      r.readAsDataURL(f);
    });
  }
  function sizeTxt(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
  /** saves the chosen documents → {photoIds, files}; `forUid` = the staff member, who may open them too */
  function upload(list, forUid, step) {
    var out = { photoIds: [], files: [] }, me = user().uid;
    var put = function (data) { var ref = db().collection("vphotos").doc(); return ref.set({ data: data, ownerUid: me, forUid: forUid, createdAt: now() }).then(function () { return ref.id; }); };
    return list.reduce(function (ch, d, i) {
      return ch.then(function () {
        if (step) step("Uploading " + (i + 1) + " of " + list.length + "…");
        if (typeof d === "string") return put(d).then(function (id) { L.photoCache[id] = d; out.photoIds.push(id); });
        var ids = [], parts = [];
        for (var k = 0; k < d.data.length; k += PART) parts.push(d.data.slice(k, k + PART));
        return parts.reduce(function (c2, t) { return c2.then(function () { return put(t); }).then(function (id) { ids.push(id); }); }, Promise.resolve())
          .then(function () { out.files.push({ name: d.name, size: d.size, ids: ids }); });
      });
    }, Promise.resolve()).then(function () { return out; });
  }
  /** `col` = where the parts are kept (maintenance quotations: mtfiles) */
  function openPdf(f, col) {
    A.toast("Opening…");
    Promise.all(f.ids.map(function (id) { return db().collection(col || "vphotos").doc(id).get(); })).then(function (ds) {
      if (ds.some(function (d) { return !d.exists; })) { A.toast("File not found"); return; }
      var bin = atob(ds.map(function (d) { return d.data().data; }).join("")), a = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
      var b = new Blob([a], { type: "application/pdf" });
      if (!A.canShare()) { A.saveFile(b, f.name); return; }
      A.sheet('<h2 style="margin:0 0 10px;overflow-wrap:anywhere">📄 ' + e(f.name) + '</h2><div class="btn-row"><button class="btn" id="lf-dl">Download</button><button class="btn primary" id="lf-sh">Open / share</button></div>', function (el, close) {
        el.querySelector("#lf-dl").onclick = function () { A.saveFile(b, f.name); close(); };
        el.querySelector("#lf-sh").onclick = function () { A.shareFile(b, f.name, f.name); close(); };
      });
    }).catch(function (er) { A.toast(A.S.friendly(er).message); });
  }
  function hasDocs(x) { return (x.photoIds || []).length + (x.files || []).length; }
  /** supervisors and above, never on their own leave (rules: the same) */
  function canAdd(x) { return isOffice() && x.ownerUid !== user().uid && (x.status === "approved" || x.status === "pending"); }
  function docsCard(x) {
    var n = hasDocs(x), add = canAdd(x), del = add && A.canPeople(), need = x.type === "Sick" && !n;
    if (!n && !add) return "";
    var X = function (id) { return del ? '<button type="button" class="wh-ph-x" title="Remove" data-la="doc-del" data-id="' + e(x.id) + '" data-doc="' + e(id) + '">×</button>' : ""; };
    return '<div class="section-title"><h2>' + (x.type === "Sick" ? "Medical certificate" : "Documents") + '</h2></div><div class="card stack">' +
      (need ? '<div class="banner warn" style="margin:0">No medical certificate yet</div>' : "") +
      ((x.photoIds || []).length ? '<div class="wh-photos view">' + x.photoIds.map(function (p) { return '<div class="wh-ph"><img alt="Document" data-lph="' + e(p) + '">' + X(p) + "</div>"; }).join("") + "</div>" : "") +
      (x.files || []).map(function (f, i) { return '<div class="lv-pdf"><button type="button" class="btn lv-pdfb" data-la="doc-open" data-id="' + e(x.id) + '" data-i="' + i + '">📄 <span>' + e(f.name) + "</span><small>" + sizeTxt(f.size) + "</small></button>" + X(f.ids[0]) + "</div>"; }).join("") +
      (add ? '<button type="button" class="btn' + (need ? " primary" : "") + '" data-la="doc-add" data-id="' + e(x.id) + '">📎 ' + (need ? "Add medical certificate" : "Add photo / PDF") + "</button>" : "") + "</div>";
  }
  function docErr(er) { return er && er.code === "permission-denied" ? "Not saved: the new Firebase rules are not published yet (run EZ-server-update.bat once)." : A.S.friendly(er).message; }
  function addDocs(x) {
    if (!canAdd(x)) return;
    L.ph = [];
    A.sheet('<h2 style="margin:0 0 6px">📎 ' + (x.type === "Sick" ? "Medical certificate" : "Documents") + '</h2><p class="sub">' + e(x.ownerName) + " · " + e(kind(x)) + " · " + e(range(x)) + "</p>" + docPick() +
      '<div id="ldoc-msg" class="banner bad" hidden></div><div class="btn-row" style="margin-top:14px"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" id="ldoc-go">Save</button></div>', function (box, close) {
      var go = box.querySelector("#ldoc-go"), msg = box.querySelector("#ldoc-msg"), FV = window.firebase.firestore.FieldValue;
      go.addEventListener("click", function () {
        if (!L.ph.length) { msg.hidden = false; msg.textContent = "Take a photo or choose a photo / PDF first."; return; }
        msg.hidden = true; go.disabled = true;
        var n = L.ph.length;
        upload(L.ph.slice(), x.ownerUid, function (t) { go.textContent = t; }).then(function (o) {
          var d = { updatedAt: now(), history: FV.arrayUnion({ what: "Added " + A.plural(n, "document"), by: user().name || "", at: now() }) };
          if (o.photoIds.length) d.photoIds = FV.arrayUnion.apply(FV, o.photoIds);
          if (o.files.length) d.files = FV.arrayUnion.apply(FV, o.files);
          return db().collection("leaves").doc(x.id).update(d).catch(function (er) {
            // nothing points to them, so don't leave a medical paper behind
            o.photoIds.concat.apply(o.photoIds, o.files.map(function (f) { return f.ids; })).forEach(function (id) { db().collection("vphotos").doc(id).delete().catch(function () {}); });
            throw er;
          });
        }).then(function () { L.ph = []; close(); A.toast("✅ Saved"); })
          .catch(function (er) { go.disabled = false; go.textContent = "Save"; msg.hidden = false; msg.textContent = docErr(er); });
      });
    });
  }
  function delDoc(x, id) {
    if (!canAdd(x) || !A.canPeople()) return;
    var f = (x.files || []).filter(function (y) { return y.ids[0] === id; })[0], ids = f ? f.ids : [id], FV = window.firebase.firestore.FieldValue;
    A.sheet('<h2 style="margin:0 0 10px">Remove this ' + (f ? "PDF" : "photo") + "?</h2>" + '<p class="sub">It is deleted for good.</p><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn bad" id="ldd">Remove</button></div>', function (box, close) {
      box.querySelector("#ldd").addEventListener("click", function () {
        this.disabled = true;
        var d = { updatedAt: now(), history: FV.arrayUnion({ what: "Removed a document", by: user().name || "", at: now() }) };
        if (f) d.files = FV.arrayRemove(f); else d.photoIds = FV.arrayRemove(id);
        db().collection("leaves").doc(x.id).update(d).then(function () {
          ids.forEach(function (i) { db().collection("vphotos").doc(i).delete().catch(function () {}); });
          close(); A.toast("Removed");
        }).catch(function (er) { close(); A.toast(docErr(er)); });
      });
    });
  }

  function viewForm() {
    var b = balance(user());
    return back("#/leave", "Leave") + "<h1>Request leave</h1>" +
      '<p class="sub">Annual leave left this year: <b>' + b.left + " days</b>" + (b.waiting ? " (" + b.waiting + " days waiting for approval)" : "") + "</p>" +
      '<form id="leave-form" class="stack" novalidate><div class="card stack">' + typeField(TYPES, "Annual") +
      '<div class="grid2">' + A.field("from", "From (first day off)", "date", "", "required") + A.field("to", "To (last day off)", "date", "", "required") + "</div>" +
      '<div class="leave-count sub" id="l-count" style="margin:0"></div>' +
      '<div class="field"><label for="f-lreason">Reason / details</label><textarea id="f-lreason" name="reason" placeholder="e.g. Travel to home country, return on the 20th"></textarea></div>' + awayFields() + "</div>" +
      '<div class="card stack" id="l-ph-card"><div class="eyebrow" id="l-ph-title">Document (optional)</div><p class="sub" style="margin:0;font-size:12.5px" id="l-ph-hint">For sick leave, add a photo or PDF of the medical certificate.</p>' +
      docPick() + "</div>" +
      '<div id="l-msg" class="banner bad" hidden></div><div class="sticky-actions"><a class="btn" href="#/leave">Cancel</a><button class="btn primary" type="submit">Send request</button></div></form>';
  }
  function updateCount() {
    var f = document.getElementById("leave-form");
    if (!f) return;
    var c = countDays(f.from.value, f.to.value), box = document.getElementById("l-count"), sick = f.type.value === "Sick";
    box.innerHTML = f.from.value && f.to.value ? (c.cal ? "<b>" + c.work + " working day" + (c.work === 1 ? "" : "s") + "</b> (" + c.cal + " calendar day" + (c.cal === 1 ? "" : "s") + ", without Fridays and public holidays)" : '<span class="warnline">The last day must be on or after the first day.</span>') : "";
    document.getElementById("l-ph-title").textContent = sick ? "Medical certificate (required)" : "Document (optional)";
  }
  function drawPhotos() {
    var box = document.getElementById("l-photos");
    if (box) box.innerHTML = L.ph.map(function (d, i) { return '<div class="wh-ph">' + (typeof d === "string" ? '<img alt="Document" src="' + d + '">' : '<div class="lv-pdft">📄<span>' + e(d.name) + "</span></div>") + '<button type="button" class="wh-ph-x" data-la="ph-del" data-i="' + i + '">×</button></div>'; }).join("");
  }
  function saveForm(f) {
    var v = { type: f.type.value, from: f.from.value, to: f.to.value, reason: f.reason.value.trim(), place: f.place.value.trim(), awayPhone: f.awayPhone.value.trim() }, msg = document.getElementById("l-msg"), u = user();
    var c = countDays(v.from, v.to), bad = [];
    if (!v.from || !v.to) bad.push("the dates");
    else if (!c.cal) bad.push("a last day on or after the first day");
    if (v.type === "Sick" && !L.ph.length) bad.push("a photo or PDF of the medical certificate");
    if (bad.length) { msg.hidden = false; msg.textContent = "Please add " + bad.join(", ") + "."; return; }
    var clash = L.list.filter(function (x) { return x.ownerUid === u.uid && (x.status === "pending" || x.status === "approved") && x.from <= v.to && x.to >= v.from; })[0];
    if (clash) { msg.hidden = false; msg.textContent = "You already have " + clash.type.toLowerCase() + " leave " + range(clash) + " in these dates."; return; }
    var btn = f.querySelector("button[type=submit]");
    btn.disabled = true;
    upload(L.ph.slice(), u.uid, function (t) { btn.textContent = t; }).then(function (o) {
      var ref = db().collection("leaves").doc();
      return ref.set(A.S.clean({ ownerUid: u.uid, ownerName: u.name, employeeId: u.employeeId || "", type: v.type, from: v.from, to: v.to, days: c.work, calDays: c.cal,
        reason: v.reason, place: v.place, awayPhone: v.awayPhone, homeWh: whSnap(u).homeWh, homeWhName: whSnap(u).homeWhName, photoIds: o.photoIds, files: o.files, status: "pending", createdAt: now(), history: [{ what: "Requested", by: u.name, at: now() }] })).then(function () { return ref.id; });
    }).then(function (id) {
      if (A.ping) A.ping(askTo(u), { title: "Leave to approve: " + u.name, body: v.type + " · " + A.fmtDate(v.from) + " to " + A.fmtDate(v.to) + " · " + c.work + " days", href: "#/leave/x/" + id });
      L.ph = []; A.toast("Leave request sent"); location.hash = "#/leave/x/" + id; })
      .catch(function (x) { btn.disabled = false; btn.textContent = "Send request"; msg.hidden = false; msg.textContent = A.S.friendly(x).message; });
  }

  function viewOne(id) {
    var x = findL(id);
    if (!x) return back("#/leave", "Leave") + '<div class="card empty"><b>' + (L.loaded ? "Request not found" : "Loading…") + "</b></div>";
    var own = x.ownerUid === user().uid, owner = (A.st.users || []).filter(function (u) { return u.uid === x.ownerUid; })[0] || (own ? user() : null);
    var kv = function (k, v) { return "<div><span>" + e(k) + "</span><b>" + e(v === 0 ? "0" : v || "—") + "</b></div>"; };
    var endNow = x.status === "approved" ? endOf(x) : x.to, fam = family(x), wait = extWaiting(x);
    var h = back("#/leave", "Leave") + '<div class="spread"><h1>' + e(kind(x)) + "</h1>" + badge(x) + "</div>" + '<p class="sub">' + e(x.ownerName) + "</p>" +
      (x.decisionNote ? '<div class="banner ' + (x.status === "rejected" ? "bad" : "info") + '">' + e(x.decidedBy || "") + ": " + e(x.decisionNote) + "</div>" : "") +
      (x.extOf ? '<div class="banner info">➕ Extension of the leave from ' + e(A.fmtDate(x.extFrom)) + " (last day was " + e(A.fmtDate(x.extTo)) + ')</div>' : "") +
      '<div class="card"><div class="kv">' + kv("From", A.fmtDate(x.from)) + kv("To", A.fmtDate(x.to)) + (whOf(x) ? kv("Warehouse", whOf(x)) : "") + (endNow > x.to ? kv("Extended until", A.fmtDate(endNow)) : "") + (x.status === "approved" ? kv("Back to work", A.fmtDate(backOn(x))) : "") +
      kv("Working days", x.days) + kv("Calendar days", x.calDays) + (x.place ? kv("Travelling to", x.place) : "") + (x.awayPhone ? kv("Phone there", x.awayPhone) : "") +
      kv("Asked on", new Date(x.createdAt).toLocaleDateString()) + kv(x.status === "rejected" ? "Rejected by" : two(x) ? "Prepared by" : "Approved by", x.decidedBy) + (two(x) ? kv("Approved by", x.hrName) : "") + "</div>" +
      (x.reason ? '<p style="margin:12px 0 0;white-space:pre-wrap">' + e(x.reason) + "</p>" : "") + (x.decidedSig ? '<div class="eyebrow" style="margin-top:12px">✍️ ' + (two(x) ? "Prepared by" : "Final approval") + ' · ' + e(x.decidedBy || "") + "</div>" + (x.decidedSig === "pen" ? '<p style="margin:4px 0 0">🖊️ Signed with pen on paper: print the PDF and sign it.</p>' : '<img class="sig-img" alt="Signature" src="' + e(x.decidedSig) + '">') : "") + "</div>";
    if (x.status === "pending" && !canSign(owner)) h += '<div class="banner info" style="margin-top:12px">⏳ Waiting for approval and signature by: <b>' + e(signers(owner || { homeWh: x.homeWh })) + "</b></div>";
    if (canExtend(x)) h += '<button class="btn primary block" style="margin-top:12px" data-la="extend" data-id="' + e(x.id) + '">➕ ' + (own ? "Ask to extend my leave" : "Extend leave") + "</button>";
    if (window.EZIncident && window.EZIncident.forLeave) h += window.EZIncident.forLeave([x.id].concat(fam.map(function (y) { return y.id; })));
    if (wait && wait.id !== x.id) h += '<a class="banner warn banner-link" style="margin-top:12px" href="#/leave/x/' + e(wait.id) + '">➕ Extension until ' + e(A.fmtDate(wait.to)) + " is waiting for approval →</a>";
    if (fam.length > 1) h += '<div class="section-title"><h2>This leave and its extensions</h2><span class="sub" style="margin:0">' + A.plural(A.sum(fam.filter(function (y) { return y.status === "approved"; }), function (y) { return y.calDays || 0; }), "day") + '</span></div><div class="card flush list">' + fam.map(function (y) { return row(y, false); }).join("") + "</div>";
    h += hrCard(x, own) + docsCard(x);
    if (isOffice() && !own && owner) {
      var b = balance(owner, yearOf(x));
      h += '<div class="card" style="margin-top:12px"><div class="eyebrow">' + e(x.ownerName) + "'s annual leave " + e(yearOf(x)) + '</div><div class="kv">' + kv("Per year", b.ent) + kv("Used", b.used) + kv("Left", b.left) + kv("Sick days", b.sick) + "</div></div>";
      var away = L.list.filter(function (o) { return o.ownerUid !== x.ownerUid && o.status === "approved" && o.from <= x.to && o.to >= x.from; });
      if (away.length) h += '<div class="banner warn" style="margin-top:12px">Also on leave in these dates: ' + e(away.map(function (o) { return o.ownerName + " (" + range(o) + ")"; }).join(", ")) + "</div>";
    }
    var btns = [];
    if (canSign(owner) && x.status === "pending") btns.push('<button class="btn primary" data-la="decide" data-d="approved" data-id="' + e(x.id) + '">Approve and sign</button>', '<button class="btn bad" data-la="decide" data-d="rejected" data-id="' + e(x.id) + '">Reject</button>');
    if (own && x.status === "pending") btns.push('<button class="btn" data-la="cancel" data-id="' + e(x.id) + '">Cancel request</button>');
    if (canSign(owner) && x.status === "approved") btns.push('<button class="btn" data-la="cancel" data-id="' + e(x.id) + '">Cancel approved leave</button>');
    if (x.status === "approved") btns.push((A.canShare() ? '<button class="btn" data-la="pdf-share" data-id="' + e(x.id) + '">Share PDF</button>' : "") + '<button class="btn" data-la="pdf" data-id="' + e(x.id) + '">Leave PDF</button>');
    if (btns.length) h += '<div class="btn-row" style="margin-top:14px">' + btns.join("") + "</div>";
    if (own && isOffice() && x.status === "pending") h += '<p class="sub" style="margin-top:10px">This is your own request, so someone else must approve it.</p>';
    if ((x.history || []).length) h += '<div class="section-title"><h2>History</h2></div><div class="card stack" style="font-size:13.5px">' + x.history.map(function (y) {
      return "<div><b>" + e(y.what) + "</b> · " + e(y.by) + " · " + e(new Date(y.at).toLocaleString()) + (y.note ? '<br><span class="sub" style="margin:0">' + e(y.note) + "</span>" : "") + "</div>";
    }).join("") + "</div>";
    if (A.isAdmin()) h += '<button class="btn bad block" style="margin-top:14px" data-la="del" data-id="' + e(x.id) + '">Delete request</button>';
    return h;
  }

  // ------------------------------------------------------------------ actions

  /** " taken from the annual leave – 4 days left after this" */
  function annualNote(type, who, from, work) {
    if (type !== "Annual") return "";
    if (!who) return " taken from the annual leave";
    var left = balance(who, from.slice(0, 4)).left - work;
    return " taken from the annual leave · " + (left < 0 ? '<b class="warnline">' + A.plural(-left, "day") + " more than the annual leave of " + e(from.slice(0, 4)) + "</b>" : A.plural(left, "day") + " left after this");
  }

  /** 8.9.175 (owner: "he went for a family emergency, we fixed a date, now he calls and wants to extend"): EZ Management extends at once; the
      person can ask for it himself and the office approves it like any leave. The first leave is never changed (no rules change needed). */
  function canExtend(x) {
    return x.status === "approved" && !extWaiting(x) && (x.ownerUid === user().uid ? !A.canPeople() : canGiveTo((A.st.users || []).filter(function (u) { return u.uid === x.ownerUid; })[0]));
  }
  function extend(x) {
    if (!canExtend(x)) return;
    L.ph = [];
    var me = user(), own = x.ownerUid === me.uid, end = endOf(x), from = nextDay(end), who = own ? me : (A.st.users || []).filter(function (u) { return u.uid === x.ownerUid; })[0];
    var root = L.list.filter(function (y) { return y.id === rootId(x); })[0] || x, types = (x.type === "Day off" ? ["Day off"] : []).concat(TYPES);
    A.sheet('<h2 style="margin:0 0 6px">➕ ' + (own ? "Ask to extend my leave" : "Extend leave") + '</h2><p class="sub">' + (own ? "" : e(x.ownerName) + " · ") + e(kind(x)) + "</p>" +
      '<form id="ext-form" class="stack" novalidate><div class="banner info" style="margin:0">Last day now: ' + e(A.fmtDate(end)) + "</div>" +
      A.field("to", "New last day", "date", "", 'required min="' + from + '"') + typeField(types, x.type) + '<p class="sub" style="margin:0;font-size:12.5px">This is the kind for the extra days only.</p>' +
      '<div class="sub" id="ext-count" style="margin:0"></div>' + A.field("reason", own ? "Reason" : "Reason (optional)", "text", "", 'placeholder="e.g. family emergency, flight changed"') + awayFields(x) +
      '<div class="field"><label>Document (optional)</label>' + docPick() + "</div>" + (own ? "" : signHtml()) +
      '<div id="ext-msg" class="banner bad" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">' + (own ? "Send request" : "Extend") + "</button></div></form>", function (box, close) {
      var f = box.querySelector("#ext-form"), msg = box.querySelector("#ext-msg"), btn = f.querySelector("button[type=submit]"), sent = false, sig = own ? null : signWire(box);
      var say = function (t) { msg.hidden = !t; msg.textContent = t || ""; };
      var count = function () {
        var c = countDays(from, f.to.value);
        box.querySelector("#ext-count").innerHTML = c.cal ? "<b>" + A.plural(c.cal, "day") + " more</b> · " + A.plural(c.work, "working day") + annualNote(f.type.value, who, from, c.work) : "";
      };
      f.to.addEventListener("change", count);
      f.type.addEventListener("change", count);
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (sent) return;
        var to = f.to.value, type = f.type.value, note = f.reason.value.trim(), c = countDays(from, to);
        if (!c.cal) return say("Choose a new last day after " + A.fmtDate(end) + ".");
        if (!type) return say("Choose the kind of leave.");
        if (own && !note) return say("Please write the reason.");
        if (own && type === "Sick" && !L.ph.length) return say("Please add a photo or PDF of the medical certificate.");
        if (sig && !sig()) return say("Please sign first.");
        // someone else may have extended it while this was open
        var clash = L.list.filter(function (y) { return y.ownerUid === x.ownerUid && (y.status === "pending" || y.status === "approved") && y.from <= to && y.to >= from; })[0];
        if (clash) return say((own ? "You already have " : x.ownerName + " already has ") + kind(clash).toLowerCase() + " " + range(clash) + (clash.status === "pending" ? " waiting for approval." : "."));
        say(""); sent = true; btn.disabled = true;
        var ref = db().collection("leaves").doc();
        upload(L.ph.slice(), x.ownerUid, function (t) { btn.textContent = t; }).then(function (o) {
          var d = { ownerUid: x.ownerUid, ownerName: x.ownerName || "", employeeId: x.employeeId || "", type: type, from: from, to: to, days: c.work, calDays: c.cal, reason: note,
            place: f.place.value.trim(), awayPhone: f.awayPhone.value.trim(), homeWh: whSnap(who).homeWh, homeWhName: whSnap(who).homeWhName, extOf: rootId(x), extFrom: root.from, extTo: end, photoIds: o.photoIds, files: o.files, createdAt: now(), status: "pending",
            history: [{ what: own ? "Asked to extend from " + A.fmtDate(end) + " to " + A.fmtDate(to) : "Extended from " + A.fmtDate(end) + " to " + A.fmtDate(to), by: me.name || "", at: now(), note: note }] };
          if (!own) { d.status = "approved"; d.byOffice = true; d.decidedBy = me.name || ""; d.decidedByUid = me.uid; d.decidedAt = now(); d.decisionNote = ""; d.decidedSig = sig(); d.decidedRole = posOf(me); if (x.hrUid) { d.hrUid = x.hrUid; d.hrName = x.hrName; d.hrRole = x.hrRole; } }
          return ref.set(A.S.clean(d));
        }).then(function () {
          if (A.ping) A.ping(own ? askTo(me) : [x.ownerUid], { title: own ? "Leave extension to approve: " + me.name : "🌴 Your leave is extended", body: (own ? type + " · " : "") + "until " + A.fmtDate(to) + " · " + A.plural(c.cal, "more day"), href: "#/leave/x/" + ref.id });
          if (!own) tellAdmins("➕ Leave extended: " + (x.ownerName || ""), type + " · until " + A.fmtDate(to), ref.id);
          L.ph = []; close(); A.toast(own ? "Leave request sent" : "✅ Extended until " + shortD(to));
        }).catch(function (er) { sent = false; btn.disabled = false; btn.textContent = own ? "Send request" : "Extend"; say(docErr(er)); });
      });
    });
  }

  /** 8.9.167 (owner: "he is off since three days but didn't clock out – sign him out and mark him off until this date"):
      EZ Management puts a person off for a time, approved at once; an open clock-in is closed in the same step. */
  function putOff(uid0, pre) {
    if (!canGive()) return;
    L.ph = pre && pre.docs || [];
    var me = user(), staff = (A.st.users || []).filter(function (u) { return canGiveTo(u) && !u.pending && u.active !== false; })
      .sort(function (a, c) { return (a.name || "").localeCompare(c.name || ""); });
    var openOf = function (uid) { return A.st.allAtt.filter(function (x) { return x.ownerUid === uid && !x.outAt; }).sort(function (a, c) { return a.inAt - c.inAt; }); };
    var p2 = function (n) { return ("0" + n).slice(-2); }, local = function (ms) { var d = new Date(ms); return iso(d) + "T" + p2(d.getHours()) + ":" + p2(d.getMinutes()); };
    var next = function (day) { var d = parse(day); d.setDate(d.getDate() + 1); return iso(d); };
    A.sheet('<h2 style="margin:0 0 10px">🌴 Give leave to a staff member</h2><form id="off-form" class="stack" novalidate>' +
      '<div class="field"><label for="f-offuid">Staff</label><select id="f-offuid" name="uid"><option value="">Choose…</option>' + staff.map(function (u) {
        return '<option value="' + e(u.uid) + '"' + (u.uid === uid0 ? " selected" : "") + ">" + e(u.name + (u.homeWh ? " · " + whNm(u.homeWh) : "")) + "</option>"; }).join("") + "</select></div>" +
      '<div id="off-open"></div>' + typeField(["Day off"].concat(TYPES), "Day off") +
      '<div class="grid2">' + A.field("from", "Off from (first day)", "date", A.today(), "required") + A.field("to", "Off until (last day)", "date", A.today(), "required") + "</div>" +
      '<div class="sub" id="off-count" style="margin:0"></div>' + A.field("reason", "Note (optional)", "text", "", 'placeholder="e.g. travel, not feeling well"') + '<div id="off-away" hidden>' + awayFields() + "</div>" +
      '<div class="field"><label id="off-doct">Document (optional)</label>' + docPick() + "</div>" + signHtml() +
      '<div id="off-msg" class="banner bad" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></div></form>', function (box, close) {
      var f = box.querySelector("#off-form"), msg = box.querySelector("#off-msg"), sent = false, closed = 0, sig = signWire(box);
      var say = function (t) { msg.hidden = !t; msg.textContent = t || ""; };
      var count = function () {
        var c = countDays(f.from.value, f.to.value);
        var who = staff.filter(function (x) { return x.uid === f.uid.value; })[0];
        box.querySelector("#off-count").innerHTML = c.cal ? "<b>" + A.plural(c.cal, "day") + " off</b> · " + A.plural(c.work, "working day") + annualNote(f.type.value, who, f.from.value, c.work) : "";
        box.querySelector("#off-away").hidden = f.type.value === "Day off" || f.type.value === "Sick";
        box.querySelector("#off-doct").textContent = f.type.value === "Sick" ? "Medical certificate (you can also add it later)" : "Document (optional)";
      };
      var pick = function () {
        var l = openOf(f.uid.value), day = l.length ? A.dateOf(l[l.length - 1].inAt) : "";
        box.querySelector("#off-open").innerHTML = l.map(function (x) {
          // suggestion: 10 hours after the clock-in (the normal working time), never in the future
          return '<div class="banner warn" style="display:block"><b>⚠ Still clocked in</b> since ' + e(shortD(A.dateOf(x.inAt))) + " " + e(A.clock(x.inAt)) +
            '<div class="field" style="margin-top:8px"><label for="off-out-' + e(x.id) + '">Clock out at (the time work really finished)</label><input type="datetime-local" id="off-out-' + e(x.id) + '" data-off-out="' + e(x.id) + '" value="' +
            local(Math.min(x.inAt + 36e6, now())) + '"></div></div>'; }).join("");
        // not at work since the day after the last clock-in
        f.from.value = day && day < A.today() ? next(day) : A.today();
        if (f.to.value < f.from.value) f.to.value = f.from.value;
        count();
      };
      f.uid.addEventListener("change", pick);
      f.type.addEventListener("change", count);
      f.to.addEventListener("change", count);
      f.from.addEventListener("change", function () { if (!f.to.value || f.to.value < f.from.value) f.to.value = f.from.value; count(); });
      pick();
      if (pre) { f.type.value = pre.type; f.from.value = pre.from; f.to.value = pre.to; f.reason.value = pre.reason; drawPhotos(); count(); }
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (sent) return;
        var u = staff.filter(function (x) { return x.uid === f.uid.value; })[0], from = f.from.value, to = f.to.value, c = countDays(from, to), type = f.type.value, note = f.reason.value.trim();
        if (!u) return say("Choose the staff member.");
        if (!c.cal) return say("The last day must be on or after the first day.");
        var clash = L.list.filter(function (x) { return x.ownerUid === u.uid && (x.status === "pending" || x.status === "approved") && x.from <= to && x.to >= from; })[0];
        if (clash) return say(u.name + " already has " + kind(clash).toLowerCase() + " " + range(clash) + (clash.status === "pending" ? " waiting for approval – approve that one." : ". To give more days, open that leave and tap ➕ Extend leave."));
        var outs = [], bad = "", away = function (k) { return box.querySelector("#off-away").hidden ? "" : f[k].value.trim(); };
        openOf(u.uid).forEach(function (x) {
          var i = box.querySelector('[data-off-out="' + x.id + '"]'), t = i && i.value ? new Date(i.value).getTime() : NaN;
          if (!(t > x.inAt)) bad = "The clock-out must be after the clock-in.";
          else if (t > now() + 6e4) bad = "The clock-out can't be in the future.";
          else if (t - x.inAt > 72e6) bad = "That is more than 20 hours of work. Check the clock-out time.";
          outs.push({ x: x, t: t });
        });
        if (bad) return say(bad);
        if (!sig()) return say("Please sign first.");
        say(""); sent = true;
        var btn = f.querySelector("button[type=submit]"), ref = db().collection("leaves").doc();
        btn.disabled = true;
        outs.reduce(function (ch, o) {
          return ch.then(function () {
            return db().collection("attendance").doc(o.x.id).update({ outAt: o.t, note: o.x.note || "Forgot to clock out", editedBy: me.name || "", editedAt: now(), updatedAt: now() }).then(function () {
              closed++;
              var all = A.st.allAtt.map(function (y) { return y.id === o.x.id ? Object.assign({}, y, { outAt: o.t }) : y; });
              return A.syncOtDay(u.uid, o.x.date, all);
            });
          });
        }, Promise.resolve()).then(function () {
          return upload(L.ph.slice(), u.uid, function (t) { btn.textContent = t; });
        }).then(function (o) {
          return ref.set(A.S.clean({ ownerUid: u.uid, ownerName: u.name || "", employeeId: u.employeeId || "", type: type, from: from, to: to, days: c.work, calDays: c.cal,
            reason: note, place: away("place"), awayPhone: away("awayPhone"), photoIds: o.photoIds, files: o.files, status: "approved", byOffice: true, decidedBy: me.name || "", decidedByUid: me.uid, decidedAt: now(), decisionNote: "", decidedSig: sig(), decidedRole: posOf(me), homeWh: whSnap(u).homeWh, homeWhName: whSnap(u).homeWhName, createdAt: now(),
            history: [{ what: A.canPeople() ? "Leave given by EZ Management" : "Leave given", by: me.name || "", at: now(), note: note }] }));
        }).then(function () {
          if (A.ping) A.ping([u.uid], { title: "🌴 You are marked off", body: kind({ type: type }) + " · " + A.fmtDate(from) + (to !== from ? " to " + A.fmtDate(to) : ""), href: "#/leave" });
          tellAdmins("🌴 Leave given: " + (u.name || ""), kind({ type: type }) + " · " + A.fmtDate(from) + " to " + A.fmtDate(to), ref.id);
          if (pre && pre.uid === u.uid) pre.done(ref.id);
          L.ph = []; close(); A.toast("✅ " + (closed ? "Clocked out and marked off" : "Marked off") + " until " + shortD(to));
        }).catch(function (er) {
          sent = false; btn.disabled = false; btn.textContent = "Save";
          var no = er && er.code === "permission-denied";
          say((closed ? "The clock-out is saved. " : "") + (no ? "The day off is not saved: the new Firebase rules are not published yet (run EZ-server-update.bat once)." : A.S.friendly(er).message));
        });
      });
    });
  }

  function decide(x, d) {
    var u = user();
    A.sheet('<h2 style="margin:0 0 10px">' + (d === "approved" ? "Approve" : "Reject") + " " + e(x.ownerName) + "'s " + e(x.type.toLowerCase()) + (x.extOf ? " leave extension</h2>" : " leave</h2>") +
      '<p class="sub">' + e(range(x)) + " · " + x.days + " working days</p>" +
      '<div class="field"><label for="f-lnote">' + (d === "rejected" ? "Reason (the staff member sees this)" : "Note (optional)") + '</label><textarea id="f-lnote"></textarea></div>' + (d === "approved" ? signHtml() : "") +
      '<div id="ld-msg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn ' + (d === "approved" ? "primary" : "bad") + '" id="ld-go">' + (d === "approved" ? "Approve and sign" : "Reject") + "</button></div>", function (box, close) {
      var sig = d === "approved" ? signWire(box) : null, go = false;
      box.querySelector("#ld-go").addEventListener("click", function () {
        var note = box.querySelector("#f-lnote").value.trim();
        if (d === "rejected" && !note) { var m = box.querySelector("#ld-msg"); m.hidden = false; m.textContent = "Please write the reason."; return; }
        if (sig && !sig()) { var m2 = box.querySelector("#ld-msg"); m2.hidden = false; m2.textContent = "Please sign first."; return; }
        if (go) return;
        go = true;
        var snap = whSnap(userOf(x)), more = sig ? { decidedSig: sig(), decidedRole: posOf(u), homeWh: snap.homeWh, homeWhName: snap.homeWhName } : {};
        db().collection("leaves").doc(x.id).update(Object.assign(more, { status: d, decidedBy: u.name, decidedByUid: u.uid, decidedAt: now(), decisionNote: note, updatedAt: now(),
          history: (x.history || []).concat([{ what: d === "approved" ? (more.decidedSig === "pen" ? "Final approval, signature with pen on paper" : "Final approval and signature") : "Rejected", by: u.name, at: now(), note: note }]) }))
          .then(function () {
            if (A.ping) A.ping([x.ownerUid], { title: "Your " + x.type.toLowerCase() + (x.extOf ? " leave extension was " : " leave was ") + d, body: (A.fmtDate(x.from) + " to " + A.fmtDate(x.to)) + (note ? " · " + note : ""), href: "#/leave/x/" + x.id });
            close(); A.toast(d === "approved" ? "Leave approved" : "Leave rejected");
          }).catch(function (er) { go = false; A.toast(A.S.friendly(er).message); });
      });
    });
  }
  // ---- 8.9.180 who is named in the HR / Admin signature box of the report (managers and above choose; name only, never their signature)
  // 8.9.182: with a chosen person the report reads "Prepared by <who approved it in the app>" and "Approved by <chosen person>"
  function two(x) { return !!x.hrName && !!x.decidedBy && x.status !== "rejected"; }
  function posOf(u) { var r = u ? A.roleOf(u) : ""; return r === "CEO" ? "" : r; } // the CEO's position is never shown
  function hrList(x) {
    return (A.st.users || []).filter(function (u) { return !u.pending && u.active !== false && u.uid !== x.ownerUid && (u.role === "manager" || u.role === "admin"); })
      .sort(function (a, c) { return (a.name || "").localeCompare(c.name || ""); });
  }
  function hrCard(x, own) {
    if (own || !A.canApprove() || (x.status !== "pending" && x.status !== "approved")) return "";
    var l = hrList(x), gone = x.hrUid && !l.some(function (u) { return u.uid === x.hrUid; });
    return '<div class="card" style="margin-top:12px"><div class="field" style="margin:0"><label for="lv-hr">Approved by (signature on the report)</label><select id="lv-hr" data-nosearch data-lv-hr="' + e(x.id) + '"><option value="">Nobody chosen</option>' +
      (gone ? '<option value="' + e(x.hrUid) + '" selected>' + e(x.hrName + (x.hrRole && x.hrRole !== "CEO" ? " · " + x.hrRole : "")) + "</option>" : "") +
      l.map(function (u) { return '<option value="' + e(u.uid) + '"' + (u.uid === x.hrUid ? " selected" : "") + ">" + e(u.name + (posOf(u) ? " · " + posOf(u) : "")) + "</option>"; }).join("") +
      '</select><span class="hint">The name goes under the signature line, with the company stamp. They sign the printed paper with a pen.</span></div></div>';
  }
  function setHr(id, uid) {
    var x = L.list.filter(function (y) { return y.id === id; })[0], u = uid ? userOf({ ownerUid: uid }) : null;
    if (!x || (uid && !u)) return;
    db().collection("leaves").doc(id).update({ hrUid: uid, hrName: u ? u.name || "" : "", hrRole: u ? posOf(u) : "", updatedAt: now(),
      history: (x.history || []).concat([{ what: "Approved by on the report: " + (u ? u.name : "no name"), by: user().name || "", at: now() }]) })
      .then(function () { A.toast("Saved"); }).catch(function (er) {
        A.toast(er.code === "permission-denied" ? "The new Firebase rules are not published yet – run EZ-server-update.bat" : A.S.friendly(er).message); A.route(); });
  }
  // ---- 8.9.177 #/leave/wh (EZ Management): who signs in each warehouse, and each person's fixed warehouse
  function people() { return (A.st.users || []).filter(function (u) { return !u.pending && u.active !== false; }).sort(function (a, c) { return (a.name || "").localeCompare(c.name || ""); }); }
  function viewWh() {
    if (!A.canPeople()) return back("#/leave", "Leave") + '<div class="card empty"><b>Only EZ Management</b></div>';
    var staff = people().filter(function (u) { return u.mainOwner !== true; });
    return back("#/leave", "Leave") + "<h1>🏢 Staff warehouses and who signs</h1>" +
      '<p class="sub">The people you choose for a warehouse give the final approval and sign the leave of the staff fixed there. You can always sign too.</p>' +
      '<div class="section-title"><h2>1. Who signs</h2></div><div class="card flush list">' + whList().map(function (w) {
        var l = ((L.cfg.mgr || {})[w.id] || []).map(mgrName).filter(Boolean);
        return '<div class="item"><div class="main"><b>' + e(w.name) + "</b><span>" + (l.length ? "✍️ " + e(l.join(", ")) : "Nobody chosen: any manager can sign") + '</span></div><div class="side"><button class="btn small" data-la="mgr" data-wh="' + e(w.id) + '">Choose</button></div></div>';
      }).join("") + '</div><div class="section-title"><h2>2. Staff and their warehouse</h2></div><p class="sub" style="font-size:13px">Not fixed: any manager can approve and sign.</p><div class="card flush list">' + staff.map(function (u) {
        return '<div class="item"><div class="main"><b>' + e(u.name) + "</b><span>Signed by: " + e(signers(u)) + '</span></div><div class="side"><select data-nosearch data-lv-wh="' + e(u.uid) + '" aria-label="Warehouse of ' + e(u.name) + '" style="max-width:150px"><option value="">Not fixed</option>' +
          whList().map(function (w) { return '<option value="' + e(w.id) + '"' + (u.homeWh === w.id ? " selected" : "") + ">" + e(w.name) + "</option>"; }).join("") + "</select></div></div>";
      }).join("") + "</div>";
  }
  function pickMgrs(wh) {
    if (!A.canPeople()) return;
    var on = (L.cfg.mgr || {})[wh] || [], list = people().filter(function (u) { return !A.isOwnerUid(u.uid) && u.mainOwner !== true && ["supervisor", "manager", "admin"].indexOf(u.role) >= 0; });
    A.sheet('<h2 style="margin:0 0 6px">✍️ Who signs for ' + e(whNm(wh)) + '?</h2><p class="sub">Supervisors, managers and admins. Choose one or more. They also follow the staff incident reports of this warehouse.</p><div class="stack" style="gap:8px">' + list.map(function (u) {
      return '<label class="fuel-tog"><input type="checkbox" value="' + e(u.uid) + '"' + (on.indexOf(u.uid) >= 0 ? " checked" : "") + "> " + e(u.name) + " · " + e(u.role) + "</label>"; }).join("") +
      '</div><div class="btn-row" style="margin-top:14px"><button class="btn" data-close>Cancel</button><button class="btn primary" id="lm-go">Save</button></div>', function (box, close) {
      box.querySelector("#lm-go").addEventListener("click", function () {
        var b = this, ids = Array.prototype.map.call(box.querySelectorAll("input:checked"), function (i) { return i.value; }), mgr = {}, names = {};
        mgr[wh] = ids;
        ids.forEach(function (id) { names[id] = mgrName(id); });
        b.disabled = true;
        db().collection("settings").doc("leavecfg").set({ mgr: mgr, names: names, at: now(), by: user().name || "", byUid: user().uid }, { merge: true })
          .then(function () { close(); A.toast("Saved"); }).catch(function (er) { b.disabled = false; A.toast(A.S.friendly(er).message); });
      });
    });
  }

  // ---- 8.9.178 (owner: "when we share the report it has to come with the proof, like the medical certificate"): photos become pages of the
  // report and attached PDFs are added behind it (vendor/pdf-lib, loaded only when needed)
  var libP = null;
  function pdfLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    if (!libP) libP = new Promise(function (ok, no) {
      var s = document.createElement("script");
      s.src = "vendor/pdf-lib.min.js";
      s.onload = function () { ok(window.PDFLib); };
      s.onerror = function () { libP = null; no(new Error("Couldn't load the PDF part. Check the internet and try again.")); };
      document.head.appendChild(s);
    });
    return libP;
  }
  /** this leave, and with it the approved extensions right after it (the report says "Extended until") */
  function withExt(x) {
    var end = x.to;
    return [x].concat(x.status !== "approved" ? [] : family(x).filter(function (y) { if (y.id === x.id || y.status !== "approved" || y.from !== nextDay(end)) return false; end = y.to; return true; }));
  }
  function part(id) {
    if (L.photoCache[id]) return Promise.resolve(L.photoCache[id]);
    return db().collection("vphotos").doc(id).get().then(function (d) { if (!d.exists) throw new Error("A document of this leave was not found."); return d.data().data; });
  }
  function pdf(x, share) {
    var owner = (A.st.users || []).filter(function (u) { return u.uid === x.ownerUid; })[0] || user();
    var name = "Leave " + x.ownerName + " " + x.from + ".pdf", title = "Leave · " + x.ownerName, all = withExt(x), photos = [], files = [];
    var cap = function (y) { return (y.type === "Sick" ? "Medical certificate" : "Document") + " · " + kind(y) + " " + range(y); };
    all.forEach(function (y) { (y.photoIds || []).forEach(function (id) { photos.push({ id: id, cap: cap(y) }); }); (y.files || []).forEach(function (f) { files.push({ f: f }); }); });
    var make = function (docs, bad, more) {
      var inn = files.length - bad.length;
      var by = (A.st.users || []).filter(function (u) { return u.uid === x.decidedByUid; })[0];
      return A.P.buildLeave(x, { two: two(x), byRole: x.decidedRole || posOf(by), department: owner.department, balance: balance(owner, yearOf(x)), wh: whOf(x), kind: kind(x), until: x.status === "approved" && endOf(x) > x.to ? endOf(x) : "", back: x.status === "approved" ? backOn(x) : "",
        docs: docs, more: more, proof: [photos.length ? A.plural(photos.length, "photo") : "", inn ? A.plural(inn, "PDF file") : ""].filter(Boolean).join(" + "), bad: bad }, A.C);
    };
    if (!photos.length && !files.length) {
      try { var blob0 = make([], [], 0).output("blob"); if (share) A.shareFile(blob0, name, title); else A.saveFile(blob0, name); } catch (er) { A.toast("Couldn't make the PDF: " + er.message); }
      return;
    }
    if (L.making) return;
    L.making = true;
    A.toast("Making the report with the documents…");
    Promise.all(photos.map(function (p) { return part(p.id).then(function (d) { return { img: d, cap: p.cap }; }); })).then(function (docs) {
      if (!files.length) return { blob: make(docs, [], 0).output("blob"), bad: [] };
      return pdfLib().then(function (PL) {
        return Promise.all(files.map(function (o) {
          return Promise.all(o.f.ids.map(part)).then(function (t) {
            // a locked or broken PDF can't be added: the report names it instead of leaving it out silently
            return PL.PDFDocument.load(t.join("")).then(function (d) { d.getPageCount(); return d; }).catch(function () { return null; });
          });
        })).then(function (srcs) {
          var bad = files.filter(function (o, i) { return !srcs[i]; }).map(function (o) { return o.f.name; }), good = srcs.filter(Boolean);
          var more = A.sum(good, function (d) { return d.getPageCount(); });
          return PL.PDFDocument.load(make(docs, bad, more).output("arraybuffer")).then(function (out) {
            return good.reduce(function (ch, d) {
              return ch.then(function () { return out.copyPages(d, d.getPageIndices()); }).then(function (pp) { pp.forEach(function (q) { out.addPage(q); }); });
            }, Promise.resolve()).then(function () { return out.save(); });
          }).then(function (b) { return { blob: new Blob([b], { type: "application/pdf" }), bad: bad }; });
        });
      });
    }).then(function (r) {
      L.making = false;
      // a phone only shares right after a tap, and loading the documents takes a moment: so one more tap
      A.sheet('<h2 style="margin:0 0 6px">📄 Leave report ready</h2><p class="sub">' + e(x.ownerName) + " · " + e(A.plural(photos.length + files.length - r.bad.length, "document")) + " inside</p>" +
        (r.bad.length ? '<div class="banner warn" style="margin-bottom:12px">This PDF is locked or damaged and could not be added: <b>' + e(r.bad.join(", ")) + "</b>. Send it separately from the leave page.</div>" : "") +
        '<div class="btn-row"><button class="btn' + (share ? "" : " primary") + '" id="lr-dl">Download</button>' + (A.canShare() ? '<button class="btn' + (share ? " primary" : "") + '" id="lr-sh">Share</button>' : "") + "</div>", function (box, close) {
        box.querySelector("#lr-dl").onclick = function () { A.saveFile(r.blob, name); close(); };
        var sh = box.querySelector("#lr-sh");
        if (sh) sh.onclick = function () { A.shareFile(r.blob, name, title); close(); };
      });
    }).catch(function (er) { L.making = false; A.toast("Couldn't make the PDF: " + A.S.friendly(er).message); });
  }
  function csv() {
    var rows = [["Name", "Employee ID", "Type", "From", "To", "Working days", "Calendar days", "Status", "Decided by", "Reason", "Note", "Extension", "Travelling to", "Phone there", "Warehouse"]];
    L.list.slice().sort(function (a, c) { return a.from.localeCompare(c.from); }).forEach(function (x) {
      rows.push([x.ownerName, x.employeeId || "", x.type, x.from, x.to, x.days, x.calDays, x.status, x.decidedBy || "", x.reason || "", x.decisionNote || "", x.extOf ? "Yes" : "", x.place || "", x.awayPhone || "", whOf(x)]);
    });
    A.saveFile(new Blob(["﻿" + rows.map(A.csvLine).join("\r\n")], { type: "text/csv" }), "Leave " + A.today() + ".csv");
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest("[data-la]");
    if (!el || !A) return;
    var a = el.getAttribute("data-la"), x = findL(el.getAttribute("data-id"));
    if ((a === "cancel" || a === "del") && x && x.status === "approved" && laterExt(x)) { A.toast("This leave has an extension (" + range(laterExt(x)) + "). Cancel the extension first."); return; }
    if (a === "extend" && x) extend(x);
    else if (a === "mgr") pickMgrs(el.getAttribute("data-wh"));
    else if (a === "put") putOff(el.getAttribute("data-uid") || "");
    else if (a === "tab") { L.tab = el.getAttribute("data-v"); A.route(); }
    else if (a === "ph-del") { L.ph.splice(Number(el.getAttribute("data-i")), 1); drawPhotos(); }
    else if (a === "doc-add" && x) addDocs(x);
    else if (a === "doc-del" && x) delDoc(x, el.getAttribute("data-doc"));
    else if (a === "doc-open" && x) { var pf = (x.files || [])[Number(el.getAttribute("data-i"))]; if (pf) openPdf(pf); }
    else if (a === "decide" && x) decide(x, el.getAttribute("data-d"));
    else if ((a === "pdf" || a === "pdf-share") && x) pdf(x, a === "pdf-share");
    else if (a === "csv") csv();
    else if (a === "cancel" && x) {
      db().collection("leaves").doc(x.id).update({ status: "cancelled", updatedAt: now(), history: (x.history || []).concat([{ what: "Cancelled", by: user().name, at: now() }]) })
        .then(function () { A.toast("Cancelled"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
    } else if (a === "del" && x) {
      db().collection("leaves").doc(x.id).delete().then(function () { A.toast("Deleted"); location.hash = "#/leave"; }).catch(function (er) { A.toast(A.S.friendly(er).message); });
    } else if (a === "ent") {
      var s = (A.st.users || []).filter(function (u) { return u.uid === el.getAttribute("data-uid"); })[0];
      if (!s) return;
      A.sheet('<h2 style="margin:0 0 10px">Annual leave: ' + e(s.name) + "</h2>" + A.field("ent", "Days per year", "number", s.leaveDays !== undefined ? s.leaveDays : DEFAULT_DAYS, 'inputmode="numeric" min="0"') +
        '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="ent-go">Save</button></div>', function (box, close) {
        box.querySelector("#ent-go").addEventListener("click", function () {
          var n = Number(box.querySelector("#f-ent").value);
          if (!(n >= 0)) return;
          A.S.setUser(s.uid, { leaveDays: n }).then(function () { close(); A.toast("Saved"); }).catch(function (er) { A.toast(er.message); });
        });
      });
    }
  });
  document.addEventListener("click", function (ev) {
    var img = ev.target.closest && ev.target.closest(".wh-photos.view img[data-lph][src]");
    if (img && A) A.photoViewer(img.src, "Document");
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (t.closest && t.closest("#leave-form") && ["type", "from", "to"].indexOf(t.name) >= 0) {
      if (t.name === "from") { var to = t.form.to; if (!to.value || to.value < t.value) to.value = t.value; }
      updateCount();
    }
    if (A && t.getAttribute && t.getAttribute("data-lv-hr")) return setHr(t.getAttribute("data-lv-hr"), t.value);
    if (A && t.getAttribute && t.getAttribute("data-lv-wh")) {
      A.S.setUser(t.getAttribute("data-lv-wh"), { homeWh: t.value }).then(function () { A.toast("Saved"); }).catch(function (er) { A.toast(er.message); A.route(); });
    }
    if (t.getAttribute && t.getAttribute("data-l-file") && t.files && t.files.length) {
      if (L.ph.length + t.files.length > MAX_DOCS) A.toast("Up to " + MAX_DOCS + " documents");
      Array.prototype.slice.call(t.files).slice(0, Math.max(0, MAX_DOCS - L.ph.length)).reduce(function (ch, f) {
        return ch.then(function () { return (isPdf(f) ? readPdf(f) : A.compressImage(f, 1600, 450000)).then(function (d) { L.ph.push(d); drawPhotos(); }); });
      }, Promise.resolve()).catch(function (x) { A.toast(x.message); });
      t.value = "";
    }
  });
  document.addEventListener("submit", function (ev) {
    if (ev.target.id === "leave-form") { ev.preventDefault(); saveForm(ev.target); }
  });

  // ------------------------------------------------------------------ registration

  (window.EZModules = window.EZModules || []).push({
    /** Dashboard: leave requests to decide and who is on leave today. */
    dash: function () {
      A = window.EZApp;
      if (!isOffice()) return null;
      var n = toDecide().length, off = onLeave(A.today()).length;
      return { actions: n ? [{ n: n, text: "leave request" + (n > 1 ? "s" : "") + " to decide", href: "#/leave", tone: "warn", icon: "calendar" }] : [],
        stats: [{ label: "On leave today", value: off, href: "#/leave" }] };
    },
    under: "more",
    pages: {
      leave: function (parts) {
        A = window.EZApp;
        if (parts[1] === "new") return viewForm();
        if (parts[1] === "wh") return viewWh();
        if (parts[1] === "x") return viewOne(parts[2]);
        return viewLeave();
      }
    },
    menu: function () {
      A = window.EZApp;
      var n = isOffice() ? toDecide().length : 0;
      return [{ href: "#/leave", label: "Leave", icon: A.ICON.calendar || A.ICON.clock, note: isOffice() ? "Requests, who is away, balances" : "Ask for leave, see your balance", badge: n || "" }];
    },
    banners: function () {
      A = window.EZApp;
      if (!isOffice()) return "";
      var tod = onLeave(A.today()), todo = toDecide(), h = "";
      if (todo.length) h += '<a class="banner info banner-link" href="#/leave">📅 ' + A.plural(todo.length, "leave request") + " to approve →</a>";
      if (tod.length) h += '<a class="banner banner-link leave-today" href="#/leave">🌴 On leave today: ' + e(tod.map(function (x) { return x.ownerName + (endOf(x) > A.today() ? " (until " + shortD(endOf(x)) + ")" : ""); }).join(", ")) + "</a>";
      return h;
    },
    notify: function () {
      A = window.EZApp;
      var todo = [], events = [], me = user().uid;
      var n = isOffice() ? toDecide().length : 0;
      if (n) todo.push({ n: n, text: n > 1 ? "leave requests to approve" : "leave request to approve", href: "#/leave" });
      L.list.forEach(function (x) {
        if (x.ownerUid === me && x.decidedAt && x.decidedByUid !== me) events.push({ at: x.decidedAt, icon: x.status === "approved" ? "🌴" : "📅", text: "Your " + (x.extOf ? "leave extension " : x.type === "Day off" ? "day off " : x.type.toLowerCase() + " leave ") + range(x) + " was " + x.status + " by " + (x.decidedBy || "") + (x.decisionNote ? ": " + x.decisionNote : ""), href: "#/leave/x/" + x.id });
      });
      return { todo: todo, events: events };
    },
    afterRender: function () {
      A = window.EZApp;
      if (document.getElementById("leave-form")) { L.ph = []; drawPhotos(); updateCount(); }
      document.querySelectorAll("img[data-lph]:not([src])").forEach(function (img) {
        var id = img.getAttribute("data-lph");
        (L.photoCache[id] ? Promise.resolve(L.photoCache[id]) : db().collection("vphotos").doc(id).get().then(function (s) { var d = s.exists ? s.data().data : null; if (d) L.photoCache[id] = d; return d; }))
          .then(function (d) { if (d) img.src = d; }).catch(function () {});
      });
    },
    holdRefresh: function (hash) { return /^#\/leave\/new\b/.test(hash); },
    subscribe: function (st, add) {
      A = window.EZApp;
      L.list = [];
      L.loaded = false;
      add(db().collection("settings").doc("leavecfg").onSnapshot(function (d) { L.cfg = d.exists ? d.data() : {}; L.cfgUp = true; A.refresh(); }, function () {}));
      var q = isOffice() ? db().collection("leaves") : db().collection("leaves").where("ownerUid", "==", user().uid);
      add(q.onSnapshot(function (s) {
        L.list = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        L.loaded = true;
        A.refresh();
      }, function () { L.loaded = true; A.refresh(); }));
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
