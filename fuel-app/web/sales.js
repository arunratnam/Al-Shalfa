/*
 * Customer inquiries, proposals and job orders.
 *  - inquiries/{id}: no INQ-2026-0001, date, source, company, contact, phone, email, area, needs (what they want), storageType
 *    (general | food | frozen | container), warehouse (id), startDate, months, lines [{desc, qty, unit, rate}], monthly (KD),
 *    commodity, ref (proposal reference = job order number, e.g. EZ-JO-00079-GF, editable), notes (extra lines on the proposal),
 *    rev (proposal revision), status new|sent|follow|won|lost, lostReason, followups [{at, by, how, note}],
 *    nextDate (next follow-up), sentAt, ownerUid/ownerName (handled by), history [{what, by, at, note}].
 *    When the customer confirms: jobNo (the reference, editable), jobStatus confirmed|receiving|storing|completed|cancelled, jobAt, jobBy.
 *  - salescounters/{inq-YYYY | ref}: {n}. salesconfig/main: proposal notes and required documents (managers and admin edit);
 *    the letterhead (addresses, phone) comes from config.js "proposal", the artwork from img/proposal/.
 * Who: managers and the admin, and people the admin ticked "Sales / inquiries" on People (users/{uid}.sales).
 * Where goods can go: containers only in the open yard; dry food and frozen (-20 °C) only in Ardiya.
 */
(function () {
  "use strict";

  var A;
  var Q = { list: [], loaded: false, cfg: null, tab: "follow", find: "" };
  var SOURCES = ["Phone call", "WhatsApp", "Walk-in", "Email", "Website", "Referral", "Existing customer", "Other"];
  var HOW = ["Call", "WhatsApp", "Email", "Visit / meeting", "Site visit", "Other"];
  var TYPES = [
    ["general", "General goods", "Ambient, dry"],
    ["food", "Food – dry", "Ambient, dry (Ardiya only)"],
    ["frozen", "Frozen food (−20 °C)", "Frozen −20 °C (Ardiya only)"],
    ["container", "Containers (open yard)", "Open yard (containers only)"]
  ];
  var UNITS = [["cbm", "CBM"], ["sqm", "SQM"], ["pallet", "Pallet"], ["c20", "Container 20 ft"], ["c40", "Container 40 ft"], ["c40hc", "Container 40 ft HC"],
    ["c45hc", "Container 45 ft HC"], ["lump", "Lump sum"]];
  var CONTAINER_UNITS = ["c20", "c40", "c40hc", "c45hc"];
  var STS = { "new": ["New", "info"], sent: ["Proposal sent", "warn"], follow: ["Following up", "warn"], won: ["Job confirmed", "good"], lost: ["Lost", "muted"] };
  var JOB = [["confirmed", "Confirmed"], ["receiving", "Receiving goods"], ["storing", "In storage"], ["completed", "Completed"], ["cancelled", "Cancelled"]];
  var ART = {};
  var COMMODITY = { general: "General", food: "Food - dry", frozen: "Frozen food (-20 °C)", container: "Containers" };

  function e(s) { return A.esc(s); }
  function user() { return A.st.user || {}; }
  function db() { return A.S.db(); }
  function now() { return Date.now(); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function kv(k, v) { return "<div><span>" + e(k) + "</span><b>" + e(v === 0 ? "0" : v || "—") + "</b></div>"; }
  function find(id) { return Q.list.filter(function (x) { return x.id === id; })[0] || null; }
  function badge(x) { var s = STS[x.status] || [x.status, "muted"]; return '<span class="status ' + s[1] + '">' + e(s[0]) + "</span>"; }
  function jobLabel(s) { return (JOB.filter(function (j) { return j[0] === s; })[0] || ["", s || ""])[1]; }
  function unitLabel(u) { return (UNITS.filter(function (x) { return x[0] === u; })[0] || ["", u || ""])[1]; }
  function typeOf(t) { return TYPES.filter(function (x) { return x[0] === t; })[0] || TYPES[0]; }
  function canEditCfg() { return ["manager", "admin"].indexOf(user().role) >= 0; }
  function isOpen(x) { return x.status === "new" || x.status === "sent" || x.status === "follow"; }
  function addDays(iso, n) { var p = iso.split("-"), d = new Date(+p[0], +p[1] - 1, +p[2] + n); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function ref(x) { return x.jobNo || x.ref || x.no || ""; }
  function propCfg() { return (A.C && A.C.proposal) || {}; }
  /** Two letters from the company name for the reference: "Yiaco Medical Company" → YM. */
  function initials(name) {
    var w = String(name || "").toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").split(/\s+/).filter(function (x) {
      return x && ["CO", "COMPANY", "WLL", "W", "L", "KSCP", "KSC", "K", "S", "C", "P", "LLC", "THE", "AND", "OF", "FOR", "GROUP", "INTL"].indexOf(x) < 0;
    });
    return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "XX").slice(0, 2)).toUpperCase();
  }
  function refFor(n, company) { return (propCfg().refPrefix || "JO-") + ("0000" + n).slice(-5) + "-" + initials(company); }
  function refTaken(r, id) { r = String(r || "").trim().toUpperCase(); return Q.list.some(function (x) { return x.id !== id && [x.ref, x.jobNo].some(function (y) { return String(y || "").toUpperCase() === r; }); }); }
  function money(n) { return A.kd(n); }

  /** Who may use this section. */
  function canSales(u) { u = u || user(); return u.active !== false && !u.pending && (u.role === "manager" || u.role === "admin" || u.sales === true); }

  /** Warehouses allowed for a storage type (from Company settings): containers → open yard, food / frozen → Ardiya. */
  function whFor(type) {
    var all = (A.tcfg().warehouses || []).filter(function (w) { return w.active !== false; });
    var yard = all.filter(function (w) { return /open\s*yard|yard/i.test(w.name + " " + w.id); });
    var ardiya = all.filter(function (w) { return /ardiya/i.test(w.name + " " + w.id); });
    if (type === "container") return yard.length ? yard : all;
    if (type === "food" || type === "frozen") return ardiya.length ? ardiya : all;
    return all.filter(function (w) { return yard.indexOf(w) < 0; }).length ? all.filter(function (w) { return yard.indexOf(w) < 0; }) : all;
  }
  function whName(id) { var w = (A.tcfg().warehouses || []).filter(function (x) { return x.id === id; })[0]; return w ? w.name : id || ""; }
  function unitsFor(type) { return type === "container" ? CONTAINER_UNITS : ["cbm", "sqm", "pallet", "lump"]; }
  function monthly(lines) { return Math.round(A.sum(lines || [], function (l) { return (Number(l.qty) || 0) * (Number(l.rate) || 0); }) * 1000) / 1000; }
  function due(x) { return isOpen(x) && x.nextDate && x.nextDate <= A.today(); }
  function cfg() {
    var c = Q.cfg || {}, pc = propCfg();
    return { notes: c.notes !== undefined ? c.notes : (pc.notes || []).join("\n"), docs: c.docs !== undefined ? c.docs : (pc.docs || []).join("\n") };
  }
  function lines(t) { return String(t || "").split("\n").map(function (x) { return x.trim(); }).filter(Boolean); }

  /** The proposal artwork (logo, watermark, QR code, certificates) as data URLs; missing files are skipped. */
  function loadArt() {
    if (ART.p) return ART.p;
    ART.p = Promise.all(["logo", "watermark", "qr", "badges"].map(function (k) {
      if (propCfg().artwork === false) return null;
      return fetch("img/proposal/" + k + ".jpg").then(function (r) { if (!r.ok) throw new Error(); return r.blob(); }).then(function (b) {
        return new Promise(function (ok) { var fr = new FileReader(); fr.onload = function () { ART[k] = fr.result; ok(); }; fr.onerror = function () { ok(); }; fr.readAsDataURL(b); });
      }).catch(function () {});
    }));
    return ART.p;
  }

  // ------------------------------------------------------------------ list

  function row(x) {
    var lines = x.lines || [];
    var vol = lines.map(function (l) { return (Number(l.qty) || 0) + " " + unitLabel(l.unit); }).join(", ");
    var next = isOpen(x) && x.nextDate ? (x.nextDate < A.today() ? '<span class="warnline">Follow-up overdue (' + e(A.fmtDate(x.nextDate)) + ")</span>" :
      x.nextDate === A.today() ? '<span class="warnline">Follow up today</span>' : "<span>Next follow-up " + e(A.fmtDate(x.nextDate)) + "</span>") : "";
    return '<a class="item" href="#/sales/i/' + e(x.id) + '"><div class="main"><b>' + e(x.company || x.contact || "") + "" + "</b><span>" +
      e(ref(x)) + " · " + e(typeOf(x.storageType)[1]) + (vol ? " · " + e(vol) : "") + "</span>" + next + "</div>" +
      '<div class="side">' + (x.status === "won" ? '<span class="status ' + (x.jobStatus === "cancelled" ? "muted" : x.jobStatus === "completed" ? "info" : "good") + '">' + e(jobLabel(x.jobStatus)) + "</span>" : badge(x)) +
      (x.monthly ? '<span class="sub" style="margin:0;font-size:12.5px">KD ' + e(money(x.monthly)) + "/mo</span>" : "") + "</div></a>";
  }

  function viewList() {
    var t = A.today(), month = t.slice(0, 7), all = Q.list.slice();
    var q = Q.find.trim().toLowerCase();
    if (q) all = all.filter(function (x) { return [x.company, x.contact, x.phone, x.no, x.ref, x.jobNo, x.needs].join(" ").toLowerCase().indexOf(q) >= 0; });
    var open = all.filter(isOpen), dueL = open.filter(due), jobs = all.filter(function (x) { return x.status === "won"; });
    var wonM = Q.list.filter(function (x) { return x.status === "won" && String(x.jobDate || "").slice(0, 7) === month; });
    var h = back("#/more", "More") + '<div class="spread"><h1>Inquiries &amp; jobs</h1><a class="btn small primary" href="#/sales/new">+ New inquiry</a></div>' +
      '<p class="sub">Customer inquiries, proposals, follow-ups and confirmed job orders.</p>' +
      '<div class="kpis">' + A.kpi("Open inquiries", Q.list.filter(isOpen).length, "", Q.list.filter(due).length ? Q.list.filter(due).length + " to follow up" : "follow-ups up to date", Q.list.filter(due).length > 0) +
      A.kpi("Proposals sent", Q.list.filter(function (x) { return String(x.sentDate || "").slice(0, 7) === month; }).length, "", A.monthLabel(month)) +
      A.kpi("Jobs won", wonM.length, "", A.monthLabel(month)) +
      A.kpi("Won per month", "KD " + money(A.sum(wonM, function (x) { return x.monthly || 0; })), "", "storage value " + A.monthLabel(month)) + "</div>" +
      '<div class="field" style="margin:4px 0 10px"><input type="search" id="q-find" placeholder="Search company, phone, INQ / JO number" aria-label="Search" value="' + e(Q.find) + '"></div>' +
      '<div class="chips" style="margin-bottom:12px">' + [["follow", "Follow-ups" + (dueL.length ? " (" + dueL.length + ")" : "")], ["open", "Open (" + open.length + ")"], ["jobs", "Jobs (" + jobs.filter(function (x) { return x.jobStatus !== "completed" && x.jobStatus !== "cancelled"; }).length + ")"],
        ["lost", "Lost"], ["all", "All"]].map(function (c) {
        return '<button class="chip' + (Q.tab === c[0] ? " on" : "") + '" data-qa="tab" data-v="' + c[0] + '">' + e(c[1]) + "</button>";
      }).join("") + (canEditCfg() ? '<button class="chip" data-qa="cfg">⚙ Proposal settings</button>' : "") + "</div>";
    var empty = function (s) { return '<div class="card empty"><b>' + (Q.loaded ? s : "Loading…") + "</b></div>"; };
    var list = function (l) { return '<div class="card flush list">' + l.map(row).join("") + "</div>"; };
    if (Q.tab === "follow") {
      var upcoming = open.filter(function (x) { return !due(x); }).sort(function (a, b) { return (a.nextDate || "9").localeCompare(b.nextDate || "9"); });
      return h + '<div class="section-title"><h2>Due today or overdue</h2></div>' + (dueL.length ? list(dueL.sort(function (a, b) { return a.nextDate.localeCompare(b.nextDate); })) : empty("Nothing to follow up today")) +
        '<div class="section-title"><h2>Coming up</h2></div>' + (upcoming.length ? list(upcoming) : empty("No open inquiries"));
    }
    var pick = Q.tab === "open" ? open : Q.tab === "jobs" ? jobs : Q.tab === "lost" ? all.filter(function (x) { return x.status === "lost"; }) : all;
    if (Q.tab === "jobs") pick.sort(function (a, b) { return (b.jobNo || "").localeCompare(a.jobNo || ""); });
    else pick.sort(function (a, b) { return (b.no || "").localeCompare(a.no || ""); });
    return h + (pick.length ? list(pick) : empty(Q.tab === "jobs" ? "No jobs yet" : "Nothing here")) +
      (pick.length ? '<div class="btn-row" style="margin-top:14px"><button class="btn" data-qa="csv">Excel (CSV)</button></div>' : "");
  }

  // ------------------------------------------------------------------ form

  function lineRow(l, type) {
    l = l || {};
    var units = unitsFor(type), u = units.indexOf(l.unit) >= 0 ? l.unit : units[0];
    return '<div class="wh-item q-line"><div class="wh-item-top"><input data-k="desc" placeholder="Goods (e.g. Cartons of rice, frozen chicken, 40 ft container)" aria-label="Goods" value="' + e(l.desc || "") + '">' +
      '<button type="button" class="wh-x" data-qa="line-del" aria-label="Remove line">×</button></div>' +
      '<div class="q-grid"><label>Quantity<input data-k="qty" type="number" inputmode="decimal" min="0" step="any" value="' + e(l.qty === undefined ? "" : l.qty) + '"></label>' +
      '<label>Volume unit<select data-k="unit">' + units.map(function (x) { return '<option value="' + x + '"' + (x === u ? " selected" : "") + ">" + e(unitLabel(x)) + "</option>"; }).join("") + "</select></label>" +
      '<label>Rate KD / unit / month<input data-k="rate" type="number" inputmode="decimal" min="0" step="0.001" value="' + e(l.rate === undefined ? "" : l.rate) + '"></label>' +
      '<div class="wh-calc"><b data-out="amt">' + money((Number(l.qty) || 0) * (Number(l.rate) || 0)) + "</b><br>KD / month</div></div></div>";
  }

  function viewForm(id) {
    var x = id ? find(id) : null;
    if (id && !x) return back("#/sales", "Inquiries") + '<div class="card empty"><b>' + (Q.loaded ? "Inquiry not found" : "Loading…") + "</b></div>";
    x = x || { date: A.today(), source: "Phone call", storageType: "general", lines: [{ desc: "Storage Charges" }], nextDate: addDays(A.today(), 2) };
    var whs = whFor(x.storageType);
    return back(id ? "#/sales/i/" + id : "#/sales", id ? x.no : "Inquiries") + "<h1>" + (id ? "Edit " + e(x.no) : "New inquiry") + "</h1>" +
      '<form id="q-form" class="stack" novalidate data-id="' + e(id || "") + '">' +
      '<div class="card stack"><div class="eyebrow">Customer</div>' +
      '<div class="grid2">' + A.field("company", "Company / customer name", "text", x.company || "", 'required placeholder="e.g. Gulf Foods Co."') + A.field("contact", "Contact person", "text", x.contact || "", 'placeholder="e.g. Mr. Ahmed"') + "</div>" +
      '<div class="grid2">' + A.field("phone", "Phone / WhatsApp", "tel", x.phone || "", 'inputmode="tel" placeholder="e.g. 9999 1234"') + A.field("email", "Email", "email", x.email || "", 'placeholder="name@company.com"') + "</div>" +
      '<div class="grid2">' + A.field("area", "Area / address", "text", x.area || "", 'placeholder="e.g. Shuwaikh Industrial"') + A.selectField("source", "How they found us", SOURCES, x.source || "") + "</div>" +
      '<div class="grid2">' + A.field("date", "Inquiry date", "date", x.date || A.today(), "required") + A.field("crNo", "CR No. (optional)", "text", x.crNo || "", "") + "</div></div>" +
      '<div class="card stack"><div class="eyebrow">What they want to store</div>' +
      '<div class="field"><label>Storage type</label><div class="chips" id="q-types">' + TYPES.map(function (t) {
        return '<button type="button" class="chip' + (x.storageType === t[0] ? " on" : "") + '" data-qa="type" data-v="' + t[0] + '">' + e(t[1]) + "</button>";
      }).join("") + '</div><input type="hidden" name="storageType" value="' + e(x.storageType) + '"><span class="sub" style="margin:4px 0 0;font-size:12.5px" id="q-type-hint">' + e(typeOf(x.storageType)[2]) + "</span></div>" +
      '<div class="grid2"><div class="field"><label for="f-qwh">Warehouse</label><select id="f-qwh" name="warehouse">' + whs.map(function (w) {
        return '<option value="' + e(w.id) + '"' + (w.id === x.warehouse ? " selected" : "") + ">" + e(w.name) + "</option>";
      }).join("") + "</select></div>" + A.field("startDate", "Expected start", "date", x.startDate || "", "") + "</div>" +
      '<div class="grid2">' + A.field("months", "Expected period (months)", "number", x.months || "", 'inputmode="numeric" min="0" placeholder="e.g. 6"') +
      A.field("commodity", "Commodity (on the proposal)", "text", x.commodity || "", 'placeholder="' + e(COMMODITY[x.storageType] || "General") + '"') + "</div>" +
      '<div class="field"><label for="f-qneeds">Details / special requirements</label><textarea id="f-qneeds" name="needs" rows="3" placeholder="e.g. 200 pallets of canned food, in and out weekly, needs forklift loading, racking preferred">' + e(x.needs || "") + "</textarea></div></div>" +
      '<div class="card stack"><div class="spread"><div class="eyebrow">Volume and storage rates (per month)</div><span class="sub" style="margin:0;font-size:12.5px">Total <b id="q-total">KD ' + money(monthly(x.lines)) + "</b> / month</span></div>" +
      '<div id="q-lines" class="stack">' + (x.lines || [{}]).map(function (l) { return lineRow(l, x.storageType); }).join("") + "</div>" +
      '<button type="button" class="btn small" data-qa="line-add" style="align-self:flex-start">+ Add line</button>' +
      '<p class="sub" style="margin:0;font-size:12.5px">Leave the rate empty if you don\'t know it yet; you can add it before sending the proposal.</p></div>' +
      '<div class="card stack"><div class="eyebrow">Proposal</div><div class="grid2">' +
      A.field("ref", "Reference / job order no.", "text", x.jobNo || x.ref || "", 'placeholder="Given automatically, e.g. ' + e(refFor(79, "Gulf Foods")) + '" autocapitalize="characters"') +
      A.field("nextDate", "Next follow-up", "date", x.nextDate || "", "") + "</div>" +
      '<div class="field"><label for="f-qnotes">Extra notes on the proposal (one per line, optional)</label><textarea id="f-qnotes" name="notes" rows="2" placeholder="e.g. Rate includes racking. Forklift loading KD 5 per pallet.">' + e(x.notes || "") + "</textarea></div>" +
      '<p class="sub" style="margin:0;font-size:12.5px">The standard notes and required documents (Proposal settings) are added too.</p></div>' +
      '<div id="q-msg" class="banner bad" hidden></div><div class="sticky-actions"><a class="btn" href="' + (id ? "#/sales/i/" + e(id) : "#/sales") + '">Cancel</a><button class="btn primary" type="submit">Save</button></div></form>';
  }

  function readLines(f) {
    return Array.prototype.map.call(f.querySelectorAll(".q-line"), function (r) {
      var g = function (k) { return r.querySelector('[data-k="' + k + '"]').value; };
      return { desc: g("desc").trim(), qty: g("qty") === "" ? "" : Number(g("qty")), unit: g("unit"), rate: g("rate") === "" ? "" : Number(g("rate")) };
    }).filter(function (l) { return l.desc || l.qty !== "" || l.rate !== ""; });
  }
  function recalc() {
    var f = document.getElementById("q-form");
    if (!f) return;
    f.querySelectorAll(".q-line").forEach(function (r) {
      var q = Number(r.querySelector('[data-k="qty"]').value) || 0, rt = Number(r.querySelector('[data-k="rate"]').value) || 0;
      r.querySelector('[data-out="amt"]').textContent = money(q * rt);
    });
    document.getElementById("q-total").textContent = "KD " + money(monthly(readLines(f)));
  }
  function setType(t) {
    var f = document.getElementById("q-form");
    if (!f) return;
    f.storageType.value = t;
    f.querySelectorAll('[data-qa="type"]').forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-v") === t); });
    document.getElementById("q-type-hint").textContent = typeOf(t)[2];
    f.commodity.placeholder = COMMODITY[t] || "";
    var cur = f.warehouse.value, whs = whFor(t);
    f.warehouse.innerHTML = whs.map(function (w) { return '<option value="' + e(w.id) + '"' + (w.id === cur ? " selected" : "") + ">" + e(w.name) + "</option>"; }).join("");
    // units allowed for this type (containers in the open yard; volume units elsewhere)
    var units = unitsFor(t);
    f.querySelectorAll('.q-line [data-k="unit"]').forEach(function (s) {
      var v = units.indexOf(s.value) >= 0 ? s.value : units[0];
      s.innerHTML = units.map(function (x) { return '<option value="' + x + '"' + (x === v ? " selected" : "") + ">" + e(unitLabel(x)) + "</option>"; }).join("");
    });
  }

  function saveForm(f) {
    var id = f.getAttribute("data-id"), old = id ? find(id) : null, u = user(), msg = document.getElementById("q-msg");
    var v = {
      company: f.company.value.trim(), contact: f.contact.value.trim(), phone: f.phone.value.trim(), email: f.email.value.trim(), area: f.area.value.trim(),
      source: f.source.value, date: f.date.value, crNo: f.crNo.value.trim(), storageType: f.storageType.value, warehouse: f.warehouse.value,
      startDate: f.startDate.value, months: f.months.value === "" ? "" : Number(f.months.value), commodity: f.commodity.value.trim(),
      needs: f.needs.value.trim(), lines: readLines(f), nextDate: f.nextDate.value, notes: f.notes.value.trim(), ref: f.ref.value.trim().toUpperCase(), updatedAt: now()
    };
    v.monthly = monthly(v.lines);
    var bad = [];
    if (!v.company) bad.push("the company / customer name");
    if (!v.phone && !v.email) bad.push("a phone number or email");
    if (!v.date) bad.push("the inquiry date");
    if (bad.length) { msg.hidden = false; msg.textContent = "Please add " + bad.join(", ") + "."; msg.scrollIntoView({ block: "center" }); return; }
    if (v.ref && refTaken(v.ref, id)) { msg.hidden = false; msg.textContent = "Reference " + v.ref + " is already used by another inquiry."; msg.scrollIntoView({ block: "center" }); return; }
    var btn = f.querySelector("button[type=submit]");
    btn.disabled = true;
    var p;
    if (old) {
      if (!v.ref) v.ref = old.ref || "";
      if (old.jobNo) v.jobNo = v.ref; // the job order number is the reference
      v.history = (old.history || []).concat([{ what: "Changed" + (v.ref !== (old.jobNo || old.ref) ? " (reference " + v.ref + ")" : ""), by: u.name, at: now() }]);
      p = db().collection("inquiries").doc(id).update(A.S.clean(v)).then(function () { return id; });
    } else {
      var r = db().collection("inquiries").doc(), year = v.date.slice(0, 4);
      Object.assign(v, { status: "new", ownerUid: u.uid, ownerName: u.name, createdAt: now(), followups: [], history: [{ what: "Inquiry added", by: u.name, at: now() }] });
      // inquiry number and (unless typed) the proposal reference, in one go
      var iref = db().collection("salescounters").doc("inq-" + year), rref = db().collection("salescounters").doc("ref");
      p = db().runTransaction(function (tx) {
        return Promise.all([tx.get(iref), tx.get(rref)]).then(function (g) {
          var ni = (g[0].exists ? g[0].data().n : 0) + 1;
          tx.set(iref, { n: ni });
          v.no = "INQ-" + year + "-" + ("000" + ni).slice(-4);
          if (!v.ref) { var nr = (g[1].exists ? g[1].data().n : 0) + 1; tx.set(rref, { n: nr }); v.ref = refFor(nr, v.company); }
          tx.set(r, A.S.clean(v));
        });
      }).catch(function (er) { throw er && er.code === "unavailable" ? new Error("No connection: try again when online.") : er; }).then(function () {
        if (A.ping && ["manager", "admin"].indexOf(u.role) < 0) A.ping(["_managers"], { title: "New inquiry: " + v.company, body: typeOf(v.storageType)[1] + (v.monthly ? " · KD " + money(v.monthly) + "/month" : ""), href: "#/sales/i/" + r.id });
        return r.id;
      });
    }
    p.then(function (rid) { A.toast(old ? "Saved" : "Inquiry saved"); location.hash = "#/sales/i/" + rid; })
      .catch(function (x) { btn.disabled = false; msg.hidden = false; msg.textContent = A.S.friendly(x).message || x.message; });
  }

  // ------------------------------------------------------------------ one inquiry / job

  function viewOne(id) {
    var x = find(id);
    if (!x) return back("#/sales", "Inquiries") + '<div class="card empty"><b>' + (Q.loaded ? "Inquiry not found" : "Loading…") + "</b></div>";
    var lines = x.lines || [], ty = typeOf(x.storageType);
    var h = back("#/sales", "Inquiries") + '<div class="spread"><h1>' + e(x.company) + "</h1>" + badge(x) + "</div>" +
      '<p class="sub">' + e(ref(x)) + " · " + e(x.no) + " · " + e(A.fmtDate(x.date)) + " · " + e(x.source || "") + " · handled by " + e(x.ownerName || "") + "</p>";
    if (x.status === "won") {
      h += '<div class="card stack job-card"><div class="spread"><div><div class="eyebrow">Job order</div><b style="font-size:20px">' + e(x.jobNo) + '</b> <button class="link" data-qa="jobno" data-id="' + e(x.id) + '">Change</button></div>' +
        '<span class="status ' + (x.jobStatus === "cancelled" ? "muted" : x.jobStatus === "completed" ? "info" : "good") + '">' + e(jobLabel(x.jobStatus)) + "</span></div>" +
        '<div class="kv">' + kv("Confirmed", A.fmtDate(x.jobDate)) + kv("By", x.jobBy) + kv("Start", A.fmtDate(x.startDate)) + kv("Warehouse", whName(x.warehouse)) + "</div>" +
        '<div class="job-steps">' + JOB.filter(function (j) { return j[0] !== "cancelled"; }).map(function (j, i) {
          var pos = JOB.map(function (k) { return k[0]; }).indexOf(x.jobStatus);
          return '<button class="job-step' + (i <= pos && x.jobStatus !== "cancelled" ? " done" : "") + (j[0] === x.jobStatus ? " cur" : "") + '" data-qa="job" data-v="' + j[0] + '" data-id="' + e(x.id) + '">' + e(j[1]) + "</button>";
        }).join("") + "</div>" +
        (x.jobStatus !== "cancelled" && x.jobStatus !== "completed" ? '<button class="link" data-qa="job" data-v="cancelled" data-id="' + e(x.id) + '" style="align-self:flex-start;color:var(--bad)">Cancel job</button>' : "") + "</div>";
    }
    if (x.status === "lost") h += '<div class="banner bad">Lost' + (x.lostReason ? ": " + e(x.lostReason) : "") + "</div>";
    if (due(x)) h += '<div class="banner warn">Follow-up due ' + (x.nextDate < A.today() ? "since " + e(A.fmtDate(x.nextDate)) : "today") + "</div>";
    h += '<div class="card"><div class="kv">' + kv("Contact", x.contact) + kv("Phone", x.phone) + kv("Email", x.email) + kv("Area", x.area) + (x.crNo ? kv("CR No.", x.crNo) : "") + "</div>" +
      (x.phone ? '<div class="row" style="margin-top:12px"><a class="btn small" href="tel:' + e(x.phone.replace(/[^\d+]/g, "")) + '">Call</a><a class="btn small" target="_blank" rel="noopener" href="' + e(waLink(x)) + '">' + A.ICON.whatsapp + "WhatsApp chat</a></div>" : "") + "</div>";
    h += '<div class="section-title"><h2>Requirement</h2></div><div class="card"><div class="kv">' + kv("Storage", ty[1]) + kv("Warehouse", whName(x.warehouse)) + kv("Expected start", x.startDate ? A.fmtDate(x.startDate) : "") +
      kv("Period", x.months ? x.months + " months" : "") + "</div>" + (x.needs ? '<p style="margin:12px 0 0;white-space:pre-wrap">' + e(x.needs) + "</p>" : "") + "</div>";
    h += '<div class="section-title"><h2>Proposal ' + e(ref(x)) + '</h2><span class="sub" style="margin:0">' + e(x.commodity || COMMODITY[x.storageType] || "") + "</span></div>" +
      '<div class="card flush table-wrap"><table><thead><tr><th>Goods</th><th class="r">Qty</th><th>Unit</th><th class="r">Rate KD</th><th class="r">KD / month</th></tr></thead><tbody>' +
      (lines.length ? lines.map(function (l) {
        return "<tr><td>" + e(l.desc || "") + '</td><td class="r">' + e(l.qty === "" ? "" : l.qty) + "</td><td>" + e(unitLabel(l.unit)) + '</td><td class="r">' + (l.rate === "" ? '<span class="warnline">add</span>' : money(l.rate)) +
          '</td><td class="r">' + money((Number(l.qty) || 0) * (Number(l.rate) || 0)) + "</td></tr>";
      }).join("") : '<tr><td colspan="5" class="sub">No lines yet</td></tr>') +
      '<tr class="total"><td colspan="4"><b>Total per month</b></td><td class="r"><b>KD ' + money(x.monthly) + "</b></td></tr></tbody></table></div>" +
      (x.notes ? '<div class="card" style="margin-top:8px;font-size:13.5px;white-space:pre-wrap">' + e(x.notes) + "</div>" : "");
    var noRate = lines.some(function (l) { return l.rate === "" || l.rate === undefined; }) || !lines.length;
    h += '<div class="btn-row" style="margin-top:12px">' + (A.canShare() ? '<button class="btn primary" data-qa="share" data-id="' + e(x.id) + '">' + A.ICON.whatsapp + "Send proposal</button>" : "") +
      '<button class="btn' + (A.canShare() ? "" : " primary") + '" data-qa="pdf" data-id="' + e(x.id) + '">' + A.ICON.pdf + "Proposal PDF</button>" +
      '<a class="btn" href="#/sales/edit/' + e(x.id) + '">Edit</a></div>' +
      (noRate ? '<p class="sub" style="margin-top:8px;font-size:12.5px">Some rates are missing: edit the inquiry to add them before sending.</p>' : "") +
      (x.sentAt ? '<p class="sub" style="margin-top:8px;font-size:12.5px">Proposal ' + e(ref(x)) + " last sent " + e(new Date(x.sentAt).toLocaleString()) + "</p>" : "");
    if (isOpen(x)) {
      h += '<div class="section-title"><h2>Next step</h2></div><div class="btn-row"><button class="btn primary" data-qa="fu" data-id="' + e(x.id) + '">+ Add follow-up</button>' +
        '<button class="btn good" data-qa="won" data-id="' + e(x.id) + '">✓ Customer confirmed – create job</button>' +
        '<button class="btn bad" data-qa="lost" data-id="' + e(x.id) + '">Lost</button></div>';
    } else if (x.status === "lost") {
      h += '<div class="btn-row" style="margin-top:12px"><button class="btn" data-qa="reopen" data-id="' + e(x.id) + '">Open again</button></div>';
    }
    var fus = (x.followups || []).slice().sort(function (a, b) { return b.at - a.at; });
    h += '<div class="section-title"><h2>Follow-ups</h2><span class="sub" style="margin:0">' + (x.nextDate && isOpen(x) ? "next " + e(A.fmtDate(x.nextDate)) : "") + "</span></div>" +
      (fus.length ? '<div class="card stack" style="font-size:14px">' + fus.map(function (f) {
        return "<div><b>" + e(f.how) + "</b> · " + e(f.by) + " · " + e(new Date(f.at).toLocaleString()) + (f.note ? '<br><span style="white-space:pre-wrap">' + e(f.note) + "</span>" : "") + "</div>";
      }).join("") + "</div>" : '<div class="card empty"><b>No follow-ups yet</b></div>');
    if ((x.history || []).length) h += '<div class="section-title"><h2>History</h2></div><div class="card stack" style="font-size:13.5px">' + x.history.slice().reverse().map(function (y) {
      return "<div><b>" + e(y.what) + "</b> · " + e(y.by) + " · " + e(new Date(y.at).toLocaleString()) + (y.note ? '<br><span class="sub" style="margin:0">' + e(y.note) + "</span>" : "") + "</div>";
    }).join("") + "</div>";
    if (A.isAdmin()) h += '<button class="btn bad block" style="margin-top:14px" data-qa="del" data-id="' + e(x.id) + '">Delete inquiry</button>';
    return h;
  }

  function waLink(x) {
    var d = String(x.phone || "").replace(/\D/g, "");
    if (d.length === 8) d = "965" + d; // Kuwait mobile without country code
    var txt = "Dear " + (x.contact || x.company || "") + ", thank you for your inquiry with " + (A.C.companyName || "us") + ".";
    return "https://wa.me/" + d + "?text=" + encodeURIComponent(txt);
  }

  // ------------------------------------------------------------------ actions

  function upd(x, fields, what, note) {
    fields.updatedAt = now();
    fields.history = (x.history || []).concat([{ what: what, by: user().name, at: now(), note: note || "" }]);
    return db().collection("inquiries").doc(x.id).update(A.S.clean(fields));
  }

  function proposal(x) {
    var c = cfg(), pc = propCfg(), ls = x.lines || [];
    var vol = ls.filter(function (l) { return l.qty !== "" && l.qty !== undefined; }).map(function (l) { return l.qty + " " + unitLabel(l.unit).toUpperCase(); }).join(" + ");
    return A.P.buildProposal({
      ref: ref(x), date: A.today(), company: x.company, contact: x.contact, email: x.email, phone: x.phone,
      location: whName(x.warehouse), commodity: x.commodity || COMMODITY[x.storageType] || "General", volume: vol,
      lines: ls.map(function (l) { return { desc: l.desc || "Storage Charges", rate: l.rate, qty: l.qty, unit: l.unit === "lump" ? "" : unitLabel(l.unit).toUpperCase(), amount: (Number(l.qty) || 0) * (Number(l.rate) || 0) }; }),
      total: x.monthly, notes: lines(c.notes).concat(lines(x.notes)), docs: lines(c.docs),
      co: { legalName: pc.legalName || A.C.companyName, brandTitle: pc.brandTitle || A.C.companyName, brandSub: pc.brandSub || "", storeAddress: pc.storeAddress || [],
        office: pc.office || [], phone: pc.phone || "", email: pc.email || A.C.contactEmail || "", web: pc.web || "" },
      art: ART
    }, A.C);
  }
  function sendPdf(x, share) {
    var go = function () {
      var blob;
      try { blob = proposal(x).output("blob"); } catch (er) { A.toast("Couldn't make the PDF: " + er.message); return; }
      var name = "Proposal " + ref(x) + " " + String(x.company || "").replace(/[\\/:*?"<>|.]+/g, " ").trim() + ".pdf";
      if (share) A.shareFile(blob, name, "Proposal " + ref(x) + " · " + x.company); else A.saveFile(blob, name);
      var f = { sentAt: now(), sentDate: x.sentDate || A.today() };
      if (x.status === "new") f.status = "sent";
      if (!x.nextDate || x.nextDate < A.today()) f.nextDate = addDays(A.today(), 3);
      upd(x, f, share ? "Proposal " + ref(x) + " shared" : "Proposal " + ref(x) + " downloaded").catch(function () {});
    };
    if (ART.done) go(); else loadArt().then(function () { ART.done = true; go(); });
  }

  function followSheet(x) {
    A.sheet('<h2 style="margin:0 0 10px">Follow-up · ' + e(x.company) + "</h2>" +
      '<div class="field"><label>How</label><div class="chips" id="fu-how">' + HOW.map(function (h, i) { return '<button type="button" class="chip' + (i === 0 ? " on" : "") + '" data-v="' + e(h) + '">' + e(h) + "</button>"; }).join("") + "</div></div>" +
      '<div class="field"><label for="f-funote">What did they say?</label><textarea id="f-funote" rows="3" placeholder="e.g. Comparing with another warehouse, will decide next week. Asked for 5% discount."></textarea></div>' +
      '<div class="grid2">' + A.field("funext", "Next follow-up", "date", addDays(A.today(), 3), "") + "</div>" +
      '<div class="row" style="margin:-4px 0 8px">' + [["1", "Tomorrow"], ["3", "3 days"], ["7", "1 week"], ["14", "2 weeks"]].map(function (d) { return '<button type="button" class="chip" data-fd="' + d[0] + '">' + d[1] + "</button>"; }).join("") + "</div>" +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="fu-go">Save follow-up</button></div>', function (box, close) {
      var how = HOW[0];
      box.querySelectorAll("#fu-how .chip").forEach(function (b) { b.addEventListener("click", function () { how = b.getAttribute("data-v"); box.querySelectorAll("#fu-how .chip").forEach(function (c) { c.classList.toggle("on", c === b); }); }); });
      box.querySelectorAll("[data-fd]").forEach(function (b) { b.addEventListener("click", function () { box.querySelector("#f-funext").value = addDays(A.today(), Number(b.getAttribute("data-fd"))); }); });
      box.querySelector("#fu-go").addEventListener("click", function () {
        var note = box.querySelector("#f-funote").value.trim(), next = box.querySelector("#f-funext").value;
        var f = { followups: (x.followups || []).concat([{ at: now(), by: user().name, how: how, note: note }]), nextDate: next };
        if (x.status === "new" || x.status === "sent") f.status = "follow";
        upd(x, f, "Follow-up: " + how, note).then(function () { close(); A.toast("Follow-up saved"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
      });
    });
  }

  /** The customer confirmed: the job order number is the proposal reference (can be changed here). */
  function confirmJob(x) {
    A.sheet('<h2 style="margin:0 0 6px">Create job order</h2><p class="sub">' + e(x.company) + " · " + e(typeOf(x.storageType)[1]) + " · KD " + e(money(x.monthly)) + " / month</p>" +
      '<div class="grid2">' + A.field("jno", "Job order no.", "text", x.ref || "", 'autocapitalize="characters"') + A.field("jstart", "Start date", "date", x.startDate || A.today(), "") + "</div>" +
      '<div class="field"><label for="f-jnote">Note (optional)</label><textarea id="f-jnote" placeholder="e.g. Agreed rate KD 7.500 per CBM after discount; first container arrives Sunday"></textarea></div>' +
      '<p class="sub" style="font-size:12.5px">Agreed different rates? Edit the inquiry first so the job shows the final price.</p><div id="jo-msg" class="banner bad" hidden></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="jo-go">Create job order</button></div>', function (box, close) {
      box.querySelector("#jo-go").addEventListener("click", function () {
        var b = this, note = box.querySelector("#f-jnote").value.trim(), start = box.querySelector("#f-jstart").value, no = box.querySelector("#f-jno").value.trim().toUpperCase(), m = box.querySelector("#jo-msg");
        if (!no) { m.hidden = false; m.textContent = "Please enter the job order number."; return; }
        if (refTaken(no, x.id)) { m.hidden = false; m.textContent = no + " is already used by another inquiry or job."; return; }
        b.disabled = true;
        upd(x, { status: "won", jobNo: no, ref: no, jobStatus: "confirmed", jobDate: A.today(), jobAt: now(), jobBy: user().name, startDate: start || x.startDate || "", nextDate: "" }, "Job order " + no + " created", note).then(function () {
          if (A.ping) A.ping(["_office"], { title: "New job " + no + ": " + x.company, body: typeOf(x.storageType)[1] + " · " + whName(x.warehouse) + (start ? " · starts " + A.fmtDate(start) : ""), href: "#/sales/i/" + x.id });
          close(); A.toast("Job order " + no + " created");
        }).catch(function (er) { b.disabled = false; A.toast(A.S.friendly(er).message); });
      });
    });
  }
  function jobNoSheet(x) {
    A.sheet('<h2 style="margin:0 0 10px">Change job order number</h2>' + A.field("jno2", "Job order no.", "text", x.jobNo || "", 'autocapitalize="characters"') +
      '<div id="jn-msg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="jn-go">Save</button></div>', function (box, close) {
      box.querySelector("#jn-go").addEventListener("click", function () {
        var no = box.querySelector("#f-jno2").value.trim().toUpperCase(), m = box.querySelector("#jn-msg");
        if (!no) { m.hidden = false; m.textContent = "Please enter the number."; return; }
        if (refTaken(no, x.id)) { m.hidden = false; m.textContent = no + " is already used."; return; }
        upd(x, { jobNo: no, ref: no }, "Job order number changed from " + x.jobNo + " to " + no).then(function () { close(); A.toast("Saved"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
      });
    });
  }

  function lostSheet(x) {
    A.sheet('<h2 style="margin:0 0 10px">Mark as lost · ' + e(x.company) + "</h2>" + A.selectField("lreason", "Why", ["Price too high", "Chose another warehouse", "No space / type we don't offer", "Customer postponed", "No reply", "Other"], "") +
      '<div class="field"><label for="f-lnote">Details (optional)</label><textarea id="f-lnote"></textarea></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn bad" id="lo-go">Mark as lost</button></div>', function (box, close) {
      box.querySelector("#lo-go").addEventListener("click", function () {
        var r = box.querySelector("#f-lreason").value, n = box.querySelector("#f-lnote").value.trim();
        upd(x, { status: "lost", lostReason: r + (n ? ": " + n : ""), nextDate: "" }, "Marked as lost", r + (n ? ": " + n : "")).then(function () { close(); A.toast("Marked as lost"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
      });
    });
  }

  function cfgSheet() {
    var c = cfg();
    db().collection("salescounters").doc("ref").get().then(function (snap) {
      var next = (snap.exists ? snap.data().n : 0) + 1;
      A.sheet('<h2 style="margin:0 0 10px">Proposal settings</h2><p class="sub">Used on every proposal PDF. Addresses and phone on the letterhead come from the app setup.</p>' +
        '<div class="field"><label for="f-cnotes">Notes under the charges (one per line, shown with •)</label><textarea id="f-cnotes" rows="3">' + e(c.notes) + "</textarea></div>" +
        '<div class="field"><label for="f-cdocs">Required documents (one per line, numbered)</label><textarea id="f-cdocs" rows="8">' + e(c.docs) + "</textarea></div>" +
        '<div class="grid2">' + A.field("cnext", "Next reference number", "number", next, 'min="1" step="1"') + '<div class="field"><label>Next reference looks like</label><b id="c-next-eg" style="padding:10px 0">' + e(refFor(next, "Gulf Foods")) + "</b></div></div>" +
        '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="cfg-go">Save</button></div>', function (box, close) {
        var nx = box.querySelector("#f-cnext");
        nx.addEventListener("input", function () { box.querySelector("#c-next-eg").textContent = refFor(Number(nx.value) || 1, "Gulf Foods"); });
        box.querySelector("#cfg-go").addEventListener("click", function () {
          var d = { notes: box.querySelector("#f-cnotes").value.trim(), docs: box.querySelector("#f-cdocs").value.trim(), updatedAt: now(), by: user().name };
          var n = Math.max(1, Math.floor(Number(nx.value) || 1));
          Promise.all([db().collection("salesconfig").doc("main").set(d), n !== next ? db().collection("salescounters").doc("ref").set({ n: n - 1 }) : null])
            .then(function () { close(); A.toast("Saved"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
        });
      });
    }).catch(function (er) { A.toast(A.S.friendly(er).message); });
  }

  function csv() {
    var rows = [["Reference / job order", "Inquiry", "Date", "Company", "Contact", "Phone", "Email", "Source", "Storage", "Warehouse", "Volume", "KD per month", "Status", "Job confirmed", "Job status", "Next follow-up", "Handled by", "Lost reason"]];
    Q.list.slice().sort(function (a, b) { return (a.no || "").localeCompare(b.no || ""); }).forEach(function (x) {
      rows.push([ref(x), x.no, x.date, x.company, x.contact, x.phone, x.email, x.source, typeOf(x.storageType)[1], whName(x.warehouse),
        (x.lines || []).map(function (l) { return l.qty + " " + unitLabel(l.unit); }).join("; "), money(x.monthly), (STS[x.status] || [x.status])[0], x.jobNo ? "yes" : "", x.jobNo ? jobLabel(x.jobStatus) : "", x.nextDate || "", x.ownerName, x.lostReason || ""]);
    });
    A.saveFile(new Blob(["﻿" + rows.map(A.csvLine).join("\r\n")], { type: "text/csv" }), "Inquiries " + A.today() + ".csv");
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest("[data-qa]");
    if (!el || !A) return;
    var a = el.getAttribute("data-qa"), x = find(el.getAttribute("data-id"));
    if (a === "tab") { Q.tab = el.getAttribute("data-v"); A.route(); }
    else if (a === "cfg") cfgSheet();
    else if (a === "csv") csv();
    else if (a === "type") setType(el.getAttribute("data-v"));
    else if (a === "line-add") {
      var f = document.getElementById("q-form");
      document.getElementById("q-lines").insertAdjacentHTML("beforeend", lineRow({}, f.storageType.value));
      var ins = document.querySelectorAll("#q-lines .q-line input[data-k='desc']");
      ins[ins.length - 1].focus();
    } else if (a === "line-del") {
      var r = el.closest(".q-line");
      if (document.querySelectorAll("#q-lines .q-line").length > 1) r.remove(); else r.querySelectorAll("input").forEach(function (i) { i.value = ""; });
      recalc();
    } else if (a === "pdf" && x) sendPdf(x, false);
    else if (a === "share" && x) sendPdf(x, true);
    else if (a === "fu" && x) followSheet(x);
    else if (a === "won" && x) confirmJob(x);
    else if (a === "jobno" && x) jobNoSheet(x);
    else if (a === "lost" && x) lostSheet(x);
    else if (a === "reopen" && x) upd(x, { status: "follow", lostReason: "", nextDate: addDays(A.today(), 1) }, "Opened again").catch(function (er) { A.toast(A.S.friendly(er).message); });
    else if (a === "job" && x) {
      var v = el.getAttribute("data-v");
      if (v === x.jobStatus) return;
      var go = function () { upd(x, { jobStatus: v }, "Job: " + jobLabel(v)).then(function () { A.toast(jobLabel(v)); }).catch(function (er) { A.toast(A.S.friendly(er).message); }); };
      if (v === "cancelled") A.sheet('<h2 style="margin:0 0 8px">Cancel job ' + e(x.jobNo) + "?</h2>" + '<div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="jc-go">Cancel job</button></div>', function (box, close) {
        box.querySelector("#jc-go").addEventListener("click", function () { close(); go(); });
      });
      else go();
    } else if (a === "del" && x) {
      A.sheet('<h2 style="margin:0 0 8px">Delete ' + e(x.no) + "?</h2><p class=\"sub\">" + e(x.company) + '</p><div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="qd-go">Delete</button></div>', function (box, close) {
        box.querySelector("#qd-go").addEventListener("click", function () {
          db().collection("inquiries").doc(x.id).delete().then(function () { close(); A.toast("Deleted"); location.hash = "#/sales"; }).catch(function (er) { A.toast(A.S.friendly(er).message); });
        });
      });
    }
  });
  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (t.id === "q-find") {
      Q.find = t.value;
      clearTimeout(Q.findT);
      Q.findT = setTimeout(function () { A.route(); var i = document.getElementById("q-find"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
    }
    if (t.closest && t.closest("#q-lines")) recalc();
  });
  document.addEventListener("submit", function (ev) {
    if (ev.target.id === "q-form") { ev.preventDefault(); saveForm(ev.target); }
  });

  // ------------------------------------------------------------------ registration

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      sales: function (parts) {
        A = window.EZApp;
        if (!canSales()) return '<div class="card empty"><b>Inquiries are for managers and sales staff</b>Ask the admin to tick "Sales / inquiries" for you on the People page.</div>';
        if (parts[1] === "new") return viewForm(null);
        if (parts[1] === "edit") return viewForm(parts[2]);
        if (parts[1] === "i") return viewOne(parts[2]);
        return viewList();
      }
    },
    menu: function () {
      A = window.EZApp;
      if (!canSales()) return [];
      var d = Q.list.filter(due).length;
      return [{ href: "#/sales", label: "Inquiries & jobs", icon: A.ICON.office || A.ICON.list, note: "Customer inquiries, proposals, follow-ups, job orders", badge: d || "" }];
    },
    banners: function () {
      A = window.EZApp;
      if (!canSales()) return "";
      var d = Q.list.filter(function (x) { return due(x) && (x.ownerUid === user().uid || ["manager", "admin"].indexOf(user().role) >= 0); });
      return d.length ? '<a class="banner info banner-link" href="#/sales">📞 ' + A.plural(d.length, "customer follow-up") + " due today →</a>" : "";
    },
    notify: function () {
      A = window.EZApp;
      if (!canSales()) return {};
      var d = Q.list.filter(function (x) { return due(x) && (x.ownerUid === user().uid || ["manager", "admin"].indexOf(user().role) >= 0); }).length;
      return { todo: d ? [{ n: d, text: d > 1 ? "customer follow-ups due" : "customer follow-up due", href: "#/sales" }] : [], events: [] };
    },
    afterRender: function () {
      A = window.EZApp;
      if (document.getElementById("q-form")) recalc();
      if (/^#\/sales\/i\//.test(location.hash)) loadArt().then(function () { ART.done = true; });
    },
    holdRefresh: function (hash) { return /^#\/sales\/(new|edit)\b/.test(hash); },
    subscribe: function (st, add) {
      A = window.EZApp;
      Q.list = [];
      Q.loaded = false;
      if (!canSales()) return;
      add(db().collection("inquiries").onSnapshot(function (s) {
        Q.list = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        Q.loaded = true;
        A.refresh();
      }, function () { Q.loaded = true; A.refresh(); }));
      add(db().collection("salesconfig").doc("main").onSnapshot(function (s) { Q.cfg = s.exists ? s.data() : null; }, function () {}));
    }
  });
})();
