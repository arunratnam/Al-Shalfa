/*
 * Documents and expiry alerts. staffdocs/{id}: ownerUid ("_company" for company documents), ownerName, type, number, expiry,
 * issued, notes, photoIds (in docphotos, private: the person and managers/admin), updatedAt, updatedBy.
 * Staff keep their own; managers and the admin see and keep everyone's, and the company's. Reminder 60 days before expiry.
 */
(function () {
  "use strict";

  var A;
  var D = { list: [], loaded: false, tab: "soon", ph: [], keep: [], photoCache: {} };
  var STAFF_TYPES = ["Civil ID", "Residency (iqama)", "Passport", "Driving licence", "Health card", "Visa / work permit", "Other"];
  var CO_TYPES = ["Trade licence", "Civil defence certificate", "Municipality licence", "Warehouse lease", "Insurance policy", "Chamber of commerce", "Other"];
  var WARN_DAYS = 60, COMPANY = "_company";

  function e(s) { return A.esc(s); }
  function user() { return A.st.user || {}; }
  function hr() { return ["manager", "admin"].indexOf(user().role) >= 0; }
  /** 8.3.3: supervisors and above see every document's details and confirm Renewed / Done (rules: read + only expiry, number, done). */
  function seeAll() { return ["supervisor", "manager", "admin"].indexOf(user().role) >= 0; }
  function db() { return A.S.db(); }
  function now() { return Date.now(); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function findD(id) { return D.list.filter(function (x) { return x.id === id; })[0] || null; }
  function daysTo(iso) { if (!iso) return null; var p = iso.split("-"); return Math.round((new Date(+p[0], +p[1] - 1, +p[2]) - new Date(new Date().toDateString())) / 864e5); }
  function state(x) {
    var d = daysTo(x.expiry);
    if (d === null) return { cls: "muted", text: "No expiry date", d: null };
    if (d < 0) return { cls: "bad", text: "Expired " + Math.abs(d) + " day" + (Math.abs(d) === 1 ? "" : "s") + " ago", d: d };
    if (d === 0) return { cls: "bad", text: "Expires today", d: d };
    if (d <= WARN_DAYS) return { cls: "warn", text: "Expires in " + d + " day" + (d === 1 ? "" : "s"), d: d };
    return { cls: "good", text: "Valid until " + A.fmtDate(x.expiry), d: d };
  }
  /** 8.2.1: the office marked this expiry date as handled ("✓ Done") – it stops showing until the date changes. */
  function isDone(x) { return !!(x.done && x.done.exp === x.expiry); }
  function soonAll(list) { return list.filter(function (x) { var s = state(x); return s.d !== null && s.d <= WARN_DAYS; }).sort(function (a, b) { return (a.expiry || "").localeCompare(b.expiry || ""); }); }
  function soon(list) { return list.filter(function (x) { var s = state(x); return !isDone(x) && s.d !== null && s.d <= WARN_DAYS; }).sort(function (a, b) { return (a.expiry || "").localeCompare(b.expiry || ""); }); }
  function mine() { var me = user().uid; return D.list.filter(function (x) { return x.ownerUid === me; }); }

  // ------------------------------------------------------------------ pages

  function row(x, showWho) {
    var s = state(x);
    return '<a class="item" href="#/docs/d/' + e(x.id) + '"><span class="avatar">' + (x.ownerUid === COMPANY ? A.ICON.office : A.ICON.file) + '</span><div class="main"><b>' +
      (showWho ? e(x.ownerUid === COMPANY ? "Company" : x.ownerName) + " · " : "") + e(x.type) + "</b><span>" + e([x.number, x.expiry ? "until " + A.fmtDate(x.expiry) : ""].filter(Boolean).join(" · ")) +
      '</span></div><div class="side"><span class="status ' + (isDone(x) ? "good" : s.cls) + '">' + e(isDone(x) ? "✓ Done · " + s.text : s.text) + "</span></div></a>";
  }
  function viewList() {
    var h = back("#/more", "More") + '<div class="spread"><h1>Documents</h1><a class="btn small primary" href="#/docs/new">+ Add document</a></div>';
    var my = mine().sort(function (a, b) { return (a.expiry || "9").localeCompare(b.expiry || "9"); });
    var myPart = (my.length ? '<div class="card flush list">' + my.map(function (x) { return row(x, false); }).join("") + "</div>" :
      '<div class="card empty"><b>' + (D.loaded ? "No documents yet" : "Loading…") + "</b>Add your Civil ID, residency, passport and driving licence with their expiry dates. You get a reminder " + WARN_DAYS + " days before they expire.</div>");
    var myPdf = my.length ? '<div class="btn-row" style="margin-top:10px"><button class="btn small" data-da="ppdf" data-uid="' + e(user().uid) + '">⬇ Download my documents (PDF)</button></div>' : "";
    if (!hr()) return h + '<p class="sub">Your documents and their expiry dates. Only you and the managers can see them.</p>' + myPart + myPdf;
    var s = soon(D.list), staff = A.staffOnly(A.st.users).filter(function (u) { return !u.pending && u.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    h += '<p class="sub">Staff and company documents. Reminders start ' + WARN_DAYS + " days before expiry.</p>" +
      '<div class="kpis">' + A.kpi("Expired", s.filter(function (x) { return state(x).d < 0; }).length, "", "", s.some(function (x) { return state(x).d < 0; })) +
      A.kpi("Expire in 30 days", s.filter(function (x) { var d = state(x).d; return d >= 0 && d <= 30; }).length, "", "") + A.kpi("Expire in 60 days", s.filter(function (x) { return state(x).d >= 0; }).length, "", "") +
      A.kpi("Documents", D.list.length, "", "") + "</div>" +
      '<div class="chips" style="margin-bottom:12px">' + [["soon", "Expiring" + (s.length ? " (" + s.length + ")" : "")], ["staff", "By staff"], ["company", "Company"], ["mine", "Mine"]].map(function (t) {
        return '<button class="chip' + (D.tab === t[0] ? " on" : "") + '" data-da="tab" data-v="' + t[0] + '">' + e(t[1]) + "</button>";
      }).join("") + "</div>";
    if (D.tab === "soon") s = soonAll(D.list);
    if (D.tab === "soon") return h + (s.length ? '<div class="card flush list">' + s.map(function (x) { return row(x, true); }).join("") + "</div>" : '<div class="card empty"><b>Nothing expires in the next ' + WARN_DAYS + " days</b></div>") +
      '<div class="btn-row" style="margin-top:14px">' + (A.canShare() ? '<button class="btn" data-da="pdf-share">Share expiry report</button>' : "") + '<button class="btn" data-da="pdf">Expiry report PDF</button><button class="btn" data-da="csv">Excel (CSV)</button></div>';
    if (D.tab === "company") {
      var co = D.list.filter(function (x) { return x.ownerUid === COMPANY; }).sort(function (a, b) { return (a.expiry || "9").localeCompare(b.expiry || "9"); });
      return h + '<div class="btn-row" style="margin-bottom:12px"><a class="btn" href="#/docs/new/' + COMPANY + '">+ Company document</a></div>' +
        (co.length ? '<div class="card flush list">' + co.map(function (x) { return row(x, false); }).join("") + "</div>" : '<div class="card empty"><b>No company documents yet</b>Trade licence, civil defence, lease, insurance…</div>');
    }
    if (D.tab === "mine") return h + myPart + myPdf;
    var main = ["Civil ID", "Residency (iqama)", "Passport", "Driving licence"];
    return h + '<div class="card flush table-wrap"><table><thead><tr><th>Staff</th>' + main.map(function (t) { return "<th>" + e(t) + "</th>"; }).join("") + "<th>Other</th><th></th></tr></thead><tbody>" +
      staff.map(function (u) {
        var docs = D.list.filter(function (x) { return x.ownerUid === u.uid; });
        var cell = function (x) { if (!x) return '<td class="sub">—</td>'; var s = state(x); return '<td><a href="#/docs/d/' + e(x.id) + '" class="doc-cell ' + s.cls + '">' + (x.expiry ? e(A.fmtDate(x.expiry)) : "no date") + "</a></td>"; };
        var others = docs.filter(function (x) { return main.indexOf(x.type) < 0; });
        return '<tr><td><b><a href="#/staff/' + e(u.uid) + '" style="color:inherit">' + e(u.name) + "</a></b></td>" + main.map(function (t) { return cell(docs.filter(function (x) { return x.type === t; })[0]); }).join("") +
          "<td>" + (others.length ? others.map(function (x) { return '<a href="#/docs/d/' + e(x.id) + '" class="doc-cell ' + state(x).cls + '">' + e(x.type) + "</a>"; }).join(" ") : '<span class="sub">—</span>') + "</td>" +
          '<td><a class="btn small" href="#/docs/new/' + e(u.uid) + '">+ Add</a></td></tr>';
      }).join("") + "</tbody></table></div>";
  }

  function viewDoc(id) {
    var x = findD(id);
    if (!x) return back("#/docs", "Documents") + '<div class="card empty"><b>' + (D.loaded ? "Document not found" : "Loading…") + "</b></div>";
    var s = state(x), kv = function (k, v) { return "<div><span>" + e(k) + "</span><b>" + e(v || "—") + "</b></div>"; };
    return back("#/docs", "Documents") + '<div class="spread"><h1>' + e(x.type) + '</h1><span class="row"><button class="btn small" data-da="ppdf" data-uid="' + e(x.ownerUid) + '" data-only="' + e(x.id) + '">⬇ PDF</button>' + (hr() || x.ownerUid === user().uid ? '<a class="btn small" href="#/docs/edit/' + e(x.id) + '">Edit</a>' : "") + "</span></div>" +
      '<p class="sub">' + e(x.ownerUid === COMPANY ? (A.C.companyName || "Company") : x.ownerName) + "</p>" +
      (isDone(x) ? '<div class="banner info">✓ Marked done by ' + e(x.done.by || "") + " on " + e(A.fmtDate(A.dateOf(x.done.at))) + (x.done.note ? " – " + e(x.done.note) : "") + ". " + e(s.text) + ".</div>" :
      '<div class="banner ' + (s.cls === "good" ? "info" : s.cls === "muted" ? "info" : s.cls) + '">' + e(s.text) + (s.d !== null && s.d <= WARN_DAYS ? ". Please renew it and update the date here." : "") + "</div>") +
      (seeAll() && s.d !== null && s.d <= WARN_DAYS && window.EZExpiry ? '<div class="btn-row" style="margin:0 0 12px"><button class="btn primary" data-ex="renew" data-k="d:' + e(x.id) + '">✅ Renewed – new date</button>' +
        (isDone(x) ? '<button class="btn" data-ex="undo" data-k="d:' + e(x.id) + '">Show the reminder again</button>' : '<button class="btn" data-ex="done" data-k="d:' + e(x.id) + '">✓ Mark done</button>') + "</div>" : "") +
      '<div class="card"><div class="kv">' + kv("Number", x.number) + kv("Issued", x.issued ? A.fmtDate(x.issued) : "") + kv("Expires", x.expiry ? A.fmtDate(x.expiry) : "") + kv("Last updated by", x.updatedBy) + "</div>" +
      (x.notes ? '<p style="margin:12px 0 0;white-space:pre-wrap">' + e(x.notes) + "</p>" : "") + "</div>" +
      '<div class="section-title"><h2>Photos</h2></div><div class="card">' + ((x.photoIds || []).length ? '<div class="wh-photos view">' + x.photoIds.map(function (p) {
        return '<div class="wh-ph"><img alt="Document" data-dph="' + e(p) + '"' + (D.photoCache[p] ? ' src="' + D.photoCache[p] + '"' : "") + "></div>";
      }).join("") + "</div>" : '<span class="sub" style="margin:0">No photos</span>') + "</div>" +
      (hr() || x.ownerUid === user().uid ? '<button class="btn bad block" style="margin-top:14px" data-da="del" data-id="' + e(x.id) + '">Delete document</button>' : "");
  }

  function viewForm(id, forUid) {
    var x = id ? findD(id) : null;
    if (id && !x) return '<div class="card empty"><b>Document not found</b></div>';
    var owner = x ? x.ownerUid : forUid && hr() ? forUid : user().uid;
    var isCo = owner === COMPANY;
    if (isCo && !hr()) return '<div class="card empty"><b>Only managers and the admin keep company documents.</b></div>';
    var who = isCo ? (A.C.companyName || "Company") : owner === user().uid ? user().name : ((A.st.users || []).filter(function (u) { return u.uid === owner; })[0] || {}).name || "";
    x = x || { type: isCo ? CO_TYPES[0] : STAFF_TYPES[0] };
    return back(id ? "#/docs/d/" + e(id) : "#/docs", id ? x.type : "Documents") + "<h1>" + (id ? "Edit document" : "Add document") + '</h1><p class="sub">' + e(who) + "</p>" +
      '<form id="doc-form" class="stack" novalidate data-owner="' + e(owner) + '" data-owner-name="' + e(who) + '"' + (id ? ' data-id="' + e(id) + '"' : "") + '><div class="card stack">' +
      A.selectField("type", "Document", isCo ? CO_TYPES : STAFF_TYPES, x.type) + A.field("number", "Number (optional)", "text", x.number || "", 'autocomplete="off"') +
      '<div class="grid2">' + A.field("issued", "Issued (optional)", "date", x.issued || "", "") + A.field("expiry", "Expires", "date", x.expiry || "", "required") + "</div>" +
      '<div class="field"><label for="f-dnotes">Notes (optional)</label><textarea id="f-dnotes" name="notes" placeholder="e.g. Renewal in progress, papers with the PRO">' + e(x.notes || "") + "</textarea></div></div>" +
      '<div class="card stack"><div class="eyebrow">Photos (front and back)</div><div class="wh-photos" id="d-photos"></div>' +
      '<div class="row"><label class="btn small primary">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-d-file="1" hidden></label>' +
      '<label class="btn small">Choose<input type="file" accept="image/*" multiple data-d-file="1" hidden></label></div>' +
      '<p class="sub" style="margin:0;font-size:12.5px">Only ' + (isCo ? "managers and the admin" : "this person, the managers and the admin") + " can see these photos.</p></div>" +
      '<div id="d-msg" class="banner bad" hidden></div><div class="sticky-actions"><a class="btn" href="' + (id ? "#/docs/d/" + e(id) : "#/docs") + '">Cancel</a><button class="btn primary" type="submit">Save</button></div></form>';
  }
  function drawPhotos() {
    var box = document.getElementById("d-photos");
    if (!box) return;
    box.innerHTML = D.keep.map(function (p, i) {
      return '<div class="wh-ph"><img alt="Document" data-dph="' + e(p) + '"' + (D.photoCache[p] ? ' src="' + D.photoCache[p] + '"' : "") + '><button type="button" class="wh-ph-x" data-da="ph-del" data-i="' + i + '">×</button></div>';
    }).join("") + D.ph.map(function (d, i) { return '<div class="wh-ph"><img alt="New photo" src="' + d + '"><button type="button" class="wh-ph-x" data-da="ph-del-new" data-i="' + i + '">×</button></div>'; }).join("");
    loadPhotos(box);
  }
  function loadPhotos(root) {
    (root || document).querySelectorAll("img[data-dph]:not([src])").forEach(function (img) {
      var id = img.getAttribute("data-dph");
      db().collection("docphotos").doc(id).get().then(function (s) { var d = s.exists ? s.data().data : null; if (d) { D.photoCache[id] = d; img.src = d; } }).catch(function () {});
    });
  }
  function save(f) {
    var v = { type: f.type.value, number: f.number.value.trim(), issued: f.issued.value, expiry: f.expiry.value, notes: f.notes.value.trim() };
    var msg = document.getElementById("d-msg"), id = f.getAttribute("data-id"), owner = f.getAttribute("data-owner"), u = user();
    if (!v.expiry) { msg.hidden = false; msg.textContent = "Please enter the expiry date."; return; }
    var btn = f.querySelector("button[type=submit]"), ids = D.keep.slice(), before = id ? ((findD(id) || {}).photoIds || []).slice() : [];
    btn.disabled = true;
    D.ph.reduce(function (ch, d, i) {
      return ch.then(function () {
        btn.textContent = "Uploading photo " + (i + 1) + " of " + D.ph.length + "…";
        var ref = db().collection("docphotos").doc();
        return ref.set({ data: d, ownerUid: u.uid, forUid: owner, createdAt: now() }).then(function () { D.photoCache[ref.id] = d; ids.push(ref.id); });
      });
    }, Promise.resolve()).then(function () {
      var data = Object.assign(v, { ownerUid: owner, ownerName: f.getAttribute("data-owner-name"), photoIds: ids, updatedAt: now(), updatedBy: u.name });
      if (id) return db().collection("staffdocs").doc(id).update(A.S.clean(data)).then(function () { return id; });
      data.createdAt = now();
      var ref = db().collection("staffdocs").doc();
      return ref.set(A.S.clean(data)).then(function () { return ref.id; });
    }).then(function (did) {
      before.forEach(function (p) { if (ids.indexOf(p) < 0) db().collection("docphotos").doc(p).delete().catch(function () {}); });
      D.ph = [];
      A.toast("Document saved");
      location.hash = "#/docs/d/" + did;
    }).catch(function (x) { btn.disabled = false; btn.textContent = "Save"; msg.hidden = false; msg.textContent = A.S.friendly(x).message; });
  }
  function report(share) {
    var list = soon(D.list);
    try {
      var blob = A.P.buildDocs({ label: A.fmtDate(A.today()), rows: list.map(function (x) {
        var s = state(x);
        return { who: x.ownerUid === COMPANY ? (A.C.companyName || "Company") : x.ownerName, type: x.type, number: x.number || "", expiry: x.expiry, status: s.text, expired: s.d < 0 };
      }), days: WARN_DAYS }, A.C).output("blob");
      if (share) A.shareFile(blob, "Document expiry " + A.today() + ".pdf", "Documents expiring"); else A.saveFile(blob, "Document expiry " + A.today() + ".pdf");
    } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
  }
  /** A document's photos as data URLs (from the cache or Firestore). */
  function photosOf(x) {
    return Promise.all((x.photoIds || []).map(function (p) {
      if (D.photoCache[p]) return D.photoCache[p];
      return db().collection("docphotos").doc(p).get().then(function (s) { var d = s.exists ? s.data().data : null; if (d) D.photoCache[p] = d; return d; }).catch(function () { return null; });
    })).then(function (l) { return l.filter(Boolean); });
  }
  var ORDER = ["Civil ID", "Passport", "Residency (iqama)", "Driving licence", "Health card", "Visa / work permit"];
  function docsOf(uid) {
    return D.list.filter(function (x) { return x.ownerUid === uid; }).sort(function (a, b) {
      var ia = ORDER.indexOf(a.type), ib = ORDER.indexOf(b.type);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || (a.expiry || "9").localeCompare(b.expiry || "9");
    });
  }
  /** PDF of one person's documents with their photos (all of them, or just one document). */
  function personPdf(uid, share, onlyId) {
    var list = docsOf(uid).filter(function (x) { return !onlyId || x.id === onlyId; });
    var u = uid === user().uid ? user() : ((A.st.users || []).filter(function (x) { return x.uid === uid; })[0] || { name: (list[0] || {}).ownerName || "" });
    A.toast("Making the PDF…");
    Promise.all(list.map(function (x) {
      return photosOf(x).then(function (ph) { var s = state(x); return { type: x.type, number: x.number, issued: x.issued, expiry: x.expiry, status: s.text, expired: s.d !== null && s.d < 0, photos: ph }; });
    })).then(function (docs) {
      var blob = A.P.buildStaffDocs({ name: u.name || "", employeeId: u.employeeId || "", phone: u.phone || "", nationality: u.nationality || "", department: u.department || "",
        label: A.fmtDate(A.today()), docs: docs }, A.C).output("blob");
      var name = (onlyId && list[0] ? list[0].type + " " : "Documents ") + (u.name || "") + ".pdf";
      if (share) A.shareFile(blob, name, name.replace(/\.pdf$/, "")); else A.saveFile(blob, name);
    }).catch(function (x) { A.toast("Couldn't make the PDF: " + x.message); });
  }
  /** The documents part of an admin's staff file. */
  function staffSection(uid) {
    var list = docsOf(uid);
    var has = function (t) { return list.some(function (x) { return x.type === t; }); };
    var missing = ["Civil ID", "Passport"].filter(function (t) { return !has(t); });
    return (list.length ? '<div class="card flush list">' + list.map(function (x) { return row(x, false); }).join("") + "</div>" : '<div class="card empty"><b>' + (D.loaded ? "No documents yet" : "Loading…") + "</b></div>") +
      (missing.length && D.loaded ? '<div class="banner warn" style="margin-top:10px">Missing: ' + e(missing.join(", ")) + "</div>" : "") +
      '<div class="btn-row" style="margin-top:10px">' + (list.length ? '<button class="btn small" data-da="ppdf" data-uid="' + e(uid) + '">⬇ Download PDF</button>' +
        (A.canShare && A.canShare() ? '<button class="btn small" data-da="ppdf-share" data-uid="' + e(uid) + '">Share PDF</button>' : "") : "") +
      '<a class="btn small primary" href="#/docs/new/' + e(uid) + '">+ Add Civil ID / passport</a></div>';
  }
  /** 8.3.3: keeps docexp/{staffdoc id} = {ownerUid, ownerName, type, expiry, done, at} for staff documents within the reminder window
   * (never the company's, never management's), so every app user sees who has a Civil ID / passport … expiring. Written by the office's app
   * (all documents) and by each person's app (their own); mirrors of documents that left the window or were deleted are removed. */
  function syncSoon() { clearTimeout(D.syncT); D.syncT = setTimeout(syncMirror, 2500); }
  function syncMirror() {
    if (!D.loaded || !D.mirLoaded || !A || !A.S || !user().uid) return;
    var office = seeAll(), me = user().uid, users = A.st.users || [], want = {};
    if (!office && A.isMgmt && A.isMgmt(user())) return;
    D.list.forEach(function (x) {
      if (x.ownerUid === COMPANY || !x.expiry) return;
      if (!office && x.ownerUid !== me) return;
      var s = state(x);
      if (s.d === null || s.d > WARN_DAYS) return;
      var u = users.filter(function (y) { return y.uid === x.ownerUid; })[0];
      if (office && u && A.isMgmt && A.isMgmt(u)) return;
      want[x.id] = { ownerUid: x.ownerUid, ownerName: x.ownerName || (u && u.name) || "", type: x.type || "Document", expiry: x.expiry, done: isDone(x) };
    });
    var have = {};
    (D.mirror || []).forEach(function (m) { have[m.id] = m; });
    Object.keys(want).forEach(function (id) {
      var w = want[id], h = have[id];
      if (h && h.ownerUid === w.ownerUid && h.ownerName === w.ownerName && h.type === w.type && h.expiry === w.expiry && h.done === w.done) return;
      w.at = now();
      db().collection("docexp").doc(id).set(w).catch(function () {});
    });
    Object.keys(have).forEach(function (id) {
      if (want[id] || (!office && have[id].ownerUid !== me)) return;
      if (office && D.list.length === 0) return; // nothing loaded – never wipe the list
      db().collection("docexp").doc(id).delete().catch(function () {});
    });
  }

  window.EZDocs = { staffSection: staffSection, personPdf: personPdf, all: function () { return D.list; }, state: function (x) { return state(x); }, isDone: isDone, canAct: seeAll, mirror: function () { return D.mirror || []; }, loaded: function () { return D.loaded; },
    find: findD, company: COMPANY,
    /** 8.2.1: renewed – a new expiry date (and number); the "done" mark goes, reminders start again before the new date. */
    renew: function (id, expiry, number) {
      return db().collection("staffdocs").doc(id).update(A.S.clean({ expiry: expiry, number: number, updatedAt: now(), updatedBy: user().name, done: firebase.firestore.FieldValue.delete() }));
    },
    markDone: function (id, note) {
      var x = findD(id);
      return db().collection("staffdocs").doc(id).update({ done: { exp: x.expiry, by: user().name, byUid: user().uid, at: now(), note: note || "" } });
    },
    undoDone: function (id) { return db().collection("staffdocs").doc(id).update({ done: firebase.firestore.FieldValue.delete() }); }
  };

  /** Phone pop-ups before documents expire: sent once per document at 60, 30 and 7 days and when expired, from a manager's / admin's app. */
  function remindExpiry() {
    if (D.reminding || !hr()) return;
    D.reminding = true;
    D.list.forEach(function (x) {
      var s = state(x);
      if (s.d === null || s.d > WARN_DAYS || isDone(x)) return;
      var level = s.d < 0 ? "expired" : s.d <= 7 ? "7" : s.d <= 30 ? "30" : "60", nt = x.notified || [], tag = x.expiry + "|" + level;
      // 8.2.1: levels are kept per expiry date, so a renewed document reminds again next time (older plain levels still count)
      if (nt.indexOf(tag) >= 0 || (nt.indexOf(level) >= 0 && !nt.some(function (t) { return String(t).indexOf("|") > 0; }))) return;
      var who = x.ownerUid === COMPANY ? (A.C.companyName || "Company") : x.ownerName || "";
      db().collection("staffdocs").doc(x.id).update({ notified: firebase.firestore.FieldValue.arrayUnion(tag) }).then(function () {
        var to = ["_managers"];
        if (x.ownerUid && x.ownerUid !== COMPANY) to.push(x.ownerUid);
        A.ping(to, { title: (s.d < 0 ? "Expired: " : "Expiring: ") + x.type + " · " + who, body: s.text + (x.number ? " · No. " + x.number : "") + ". Please renew it.", href: "#/docs/d/" + x.id, prio: s.d <= 7 ? "high" : "" });
      }).catch(function () {});
    });
  }

  function csv() {
    var rows = [["Who", "Document", "Number", "Issued", "Expires", "Status"]];
    D.list.slice().sort(function (a, b) { return (a.expiry || "").localeCompare(b.expiry || ""); }).forEach(function (x) {
      rows.push([x.ownerUid === COMPANY ? (A.C.companyName || "Company") : x.ownerName, x.type, x.number || "", x.issued || "", x.expiry || "", state(x).text]);
    });
    A.saveFile(new Blob(["﻿" + rows.map(A.csvLine).join("\r\n")], { type: "text/csv" }), "Documents " + A.today() + ".csv");
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest("[data-da]");
    if (!el || !A) return;
    var a = el.getAttribute("data-da");
    if (a === "tab") { D.tab = el.getAttribute("data-v"); A.route(); }
    else if (a === "ph-del") { D.keep.splice(Number(el.getAttribute("data-i")), 1); drawPhotos(); }
    else if (a === "ph-del-new") { D.ph.splice(Number(el.getAttribute("data-i")), 1); drawPhotos(); }
    else if (a === "pdf" || a === "pdf-share") report(a === "pdf-share");
    else if (a === "ppdf" || a === "ppdf-share") personPdf(el.getAttribute("data-uid"), a === "ppdf-share", el.getAttribute("data-only"));
    else if (a === "csv") csv();
    else if (a === "del") {
      var x = findD(el.getAttribute("data-id"));
      if (!x) return;
      A.sheet('<h2 style="margin:0 0 8px">Delete this document?</h2><p class="sub">' + e(x.type) + " · " + e(x.ownerName || "") + '</p><div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="d-del-go">Delete</button></div>', function (box, close) {
        box.querySelector("#d-del-go").addEventListener("click", function () {
          db().collection("staffdocs").doc(x.id).delete().then(function () {
            (x.photoIds || []).forEach(function (p) { db().collection("docphotos").doc(p).delete().catch(function () {}); });
            close(); A.toast("Deleted"); location.hash = "#/docs";
          }).catch(function (er) { A.toast(A.S.friendly(er).message); });
        });
      });
    }
  });
  document.addEventListener("click", function (ev) {
    var img = ev.target.closest && ev.target.closest(".wh-photos.view img[data-dph][src]");
    if (img && A) A.sheet('<img class="wh-ph-big" alt="Document" src="' + img.src + '"><div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Close</button></div>');
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (t.getAttribute && t.getAttribute("data-d-file") && t.files && t.files.length) {
      Array.prototype.slice.call(t.files).slice(0, Math.max(0, 4 - D.keep.length - D.ph.length)).reduce(function (ch, f) {
        return ch.then(function () { return A.compressImage(f, 1600, 450000).then(function (d) { D.ph.push(d); drawPhotos(); }); });
      }, Promise.resolve()).catch(function (x) { A.toast(x.message); });
      t.value = "";
    }
  });
  document.addEventListener("submit", function (ev) {
    if (ev.target.id === "doc-form") { ev.preventDefault(); save(ev.target); }
  });

  // ------------------------------------------------------------------ registration

  (window.EZModules = window.EZModules || []).push({
    /** Dashboard: staff and company documents expiring or expired. */
    dash: function () {
      A = window.EZApp;
      if (!hr()) return null;
      var s = soon(D.list), exp = s.filter(function (x) { return state(x).d < 0; }).length;
      return { actions: s.length ? [{ n: s.length, text: "document" + (s.length > 1 ? "s" : "") + " expiring" + (exp ? " (" + exp + " expired)" : ""), href: "#/docs", tone: exp ? "bad" : "warn", icon: "file" }] : [] };
    },
    under: "more",
    pages: {
      docs: function (parts) {
        A = window.EZApp;
        if (parts[1] === "d") return viewDoc(parts[2]);
        if (parts[1] === "new") return viewForm(null, parts[2]);
        if (parts[1] === "edit") return viewForm(parts[2]);
        return viewList();
      }
    },
    menu: function () {
      A = window.EZApp;
      var n = soon(hr() ? D.list : mine()).length;
      return [{ href: "#/docs", label: "Documents", icon: A.ICON.file, note: hr() ? "Staff and company expiry dates" : "Civil ID, residency, passport, licence", badge: n || "" }];
    },
    // 8.3.1: no banners – everyone sees their documents in the "⏰ Expiry" slider under the announcements (expiry.js)
    notify: function () {
      A = window.EZApp;
      var todo = [];
      soon(mine()).forEach(function (x) { todo.push({ n: 1, text: "Your " + x.type + ": " + state(x).text.toLowerCase(), href: "#/docs/d/" + x.id }); });
      if (hr()) {
        var n = soon(D.list.filter(function (x) { return x.ownerUid !== user().uid; })).length;
        if (n) todo.push({ n: n, text: n > 1 ? "documents expiring or expired" : "document expiring or expired", href: "#/docs" });
      }
      return { todo: todo, events: [] };
    },
    afterRender: function () {
      A = window.EZApp;
      var f = document.getElementById("doc-form");
      if (f) { var x = findD(f.getAttribute("data-id")); D.keep = x ? (x.photoIds || []).slice() : []; D.ph = []; drawPhotos(); }
      loadPhotos(document.getElementById("main"));
    },
    holdRefresh: function (hash) { return /^#\/docs\/(new|edit)\b/.test(hash); },
    subscribe: function (st, add) {
      A = window.EZApp;
      D.list = [];
      D.loaded = false;
      var q = seeAll() ? db().collection("staffdocs") : db().collection("staffdocs").where("ownerUid", "==", user().uid);
      add(q.onSnapshot(function (s) {
        D.list = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        D.loaded = true;
        syncSoon();
        if (!D.remindT) D.remindT = setTimeout(remindExpiry, 4000); // once per app start
        A.refresh();
      }, function () { D.loaded = true; A.refresh(); }));
      // 8.3.3 everyone's expiry list (no numbers) for the expiry slider
      D.mirror = []; D.mirLoaded = false;
      add(db().collection("docexp").onSnapshot(function (s2) {
        D.mirror = s2.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        D.mirLoaded = true; syncSoon(); A.refresh();
      }, function () { D.mirLoaded = true; }));
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
