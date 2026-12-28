/*
 * Vehicles, maintenance and expenses.
 *  - vehicles/{id}: plate, model, type, assigned driver, odometer, registration and insurance expiry, service interval.
 *  - vmaint/{id}: service and repair records entered by the office (supervisors and above).
 *  - expenses/{id}: money staff paid themselves (emergency repair, puncture, parking...), with receipt photos;
 *    numbered EXP-2026-0001; approved like fuel claims: supervisor verifies, manager/admin approves and pays; never your own.
 *  - vphotos/{id}: receipt and bill photos.
 */
(function () {
  "use strict";

  var A;
  var V = { vehicles: [], maint: [], exps: [], loaded: false, photoCache: {}, ph: [], keep: [], tab: "todo", month: "" };
  var MAX_PHOTOS = 6;
  var VTYPES = ["Car", "Van", "Lorry", "Frozen lorry", "Pickup", "Truck", "Bus", "Forklift", "Other"];
  // 8.2 fuel types (the same keys as settings/fuel prices)
  var FUELS = [["petrol", "Petrol"], ["super", "Super petrol"], ["diesel", "Diesel"], ["superDiesel", "Super diesel"]];
  function fuelName(k) { var f = FUELS.filter(function (x) { return x[0] === k; })[0]; return f ? f[1] : ""; }
  var KINDS = ["Service / oil change", "Tyres", "Battery", "Brakes", "AC", "Repair", "Accident", "Registration / insurance", "Other"];
  var PANTRY = "Pantry: tea, coffee, sugar"; // 8.9.191 one name (was "Tea, sugar & pantry items"), the same as in company expenses
  var SVC_CAT = "Vehicle service / oil change"; // 8.9.196 a driver who paid the service claims it back; approved = the vehicle's service is done
  var CATS = [PANTRY, "Meals / dinner", "Taxi / transport", "Water / drinks", "Office supplies", "Cleaning supplies", "Garbage / waste removal", "Internet", "Mobile recharge", "Fuel card",
    SVC_CAT, "Vehicle emergency repair", "Tyre puncture / tyre", "Battery", "Vehicle wash", "Tolls / parking", "Small purchase", "Other"];
  var VEH_CATS = [SVC_CAT, "Vehicle emergency repair", "Tyre puncture / tyre", "Battery", "Vehicle wash"];
  var STATUS = { submitted: ["Waiting", "warn"], verified: ["Checked by supervisor", "info"], approved: ["Approved, to pay", "good"], paid: ["Paid", "good"],
    returned: ["Returned", "bad"], rejected: ["Rejected", "bad"] };

  function e(s) { return A.esc(s); }
  function kd(n) { return A.kd(n); }
  function user() { return A.st.user || {}; }
  function role() { return user().role; }
  function isOffice() { return A.isOffice(); }
  function canApprove() { return ["manager", "admin"].indexOf(role()) >= 0; }
  function db() { return A.S.db(); }
  function now() { return Date.now(); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function kv(k, v) { return "<div><span>" + e(k) + "</span><b>" + e(v === 0 ? "0" : v || "—") + "</b></div>"; }
  function num(v) { return v === "" || v === null || v === undefined ? "" : Number(v); }
  function daysTo(iso) { if (!iso) return null; var p = iso.split("-"); return Math.round((new Date(+p[0], +p[1] - 1, +p[2]) - new Date(new Date().toDateString())) / 86400000); }
  function addMonths(iso, n) { var p = iso.split("-"), d = new Date(+p[0], +p[1] - 1 + n, +p[2]); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function findV(id) { return V.vehicles.filter(function (v) { return v.id === id; })[0] || null; }
  function xname(x) { if (x.category === "Tea, sugar & pantry items") x.category = PANTRY; return x; } // older entries show the new name
  function findX(id) { return V.exps.filter(function (x) { return x.id === id; })[0] || null; }
  function myVehicle() { var u = user(); return V.vehicles.filter(function (v) { return v.active !== false && v.assignedUid === u.uid; })[0] || null; }
  function vLabel(v) { return v ? v.plate + (v.model ? " · " + v.model : "") : ""; }
  function badge(x) {
    var s = (x.status === "submitted" || x.status === "verified") && emOf(x) ? ["Waiting for EZ Management", "warn"] : x.status === "mgrok" ? ["Manager approved, waiting for EZ Management", "warn"] : x.status === "paid" ? (x.receivedAt ? ["Paid ✓ received", "good"] : ["Paid, to confirm", "warn"]) : STATUS[x.status] || [x.status, "muted"];
    return '<span class="status ' + s[1] + '">' + e(s[0]) + "</span>";
  }
  var METHODS = ["Cash", "Link paid", "WAMD transfer"];
  /** Paid, but the staff member hasn't signed that they received the money yet. */
  function toConfirm(x) { return x.status === "paid" && !x.receivedAt; }

  // ------------------------------------------------------------------ photos

  function photo(id) {
    if (V.photoCache[id]) return Promise.resolve(V.photoCache[id]);
    return db().collection("vphotos").doc(id).get().then(function (s) { var d = s.exists ? s.data().data : null; if (d) V.photoCache[id] = d; return d; }).catch(function () { return null; });
  }
  function savePhoto(d) {
    var ref = db().collection("vphotos").doc();
    return ref.set({ data: d, ownerUid: user().uid, createdAt: now() }).then(function () { V.photoCache[ref.id] = d; return ref.id; });
  }
  var CARD_PH = "📷 Registration card photo (front / back)";
  function photoBox(required, label, more) {
    return '<div class="card stack"><div class="spread"><div class="eyebrow">' + (label || (required ? "Photo proof (required)" : "Receipt / bill photos")) + '</div><span class="sub" style="margin:0;font-size:12.5px" id="v-ph-count"></span></div>' +
      (required ? '<p class="sub" style="margin:0;font-size:12.5px">Take a photo of the receipt. No receipt? Photograph the repair, the damaged part or the place instead.</p>' : "") +
      '<div class="wh-photos" id="v-photos"></div><div class="row"><label class="btn small primary">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-v-file="1" hidden></label>' +
      '<label class="btn small">Choose<input type="file" accept="image/*" multiple data-v-file="1" hidden></label></div>' + (more || "") + "</div>";
  }
  function drawPhotos() {
    var box = document.getElementById("v-photos");
    if (!box) return;
    box.innerHTML = V.keep.map(function (id, i) {
      return '<div class="wh-ph"><img alt="Photo" data-vph="' + e(id) + '"' + (V.photoCache[id] ? ' src="' + V.photoCache[id] + '"' : "") + '><button type="button" class="wh-ph-x" data-va="ph-del" data-i="' + i + '">×</button></div>';
    }).join("") + V.ph.map(function (d, i) {
      return '<div class="wh-ph"><img alt="New photo" src="' + d + '"><button type="button" class="wh-ph-x" data-va="ph-del-new" data-i="' + i + '">×</button></div>';
    }).join("");
    var n = V.keep.length + V.ph.length, c = document.getElementById("v-ph-count");
    if (c) c.textContent = n ? n + " of " + MAX_PHOTOS : "No photos yet";
    loadPhotos(box);
  }
  function loadPhotos(root) {
    (root || document).querySelectorAll("img[data-vph]:not([src])").forEach(function (img) { photo(img.getAttribute("data-vph")).then(function (d) { if (d) img.src = d; }); });
  }
  function viewPhotos(ids) {
    return (ids || []).length ? '<div class="wh-photos view">' + ids.map(function (id) {
      return '<div class="wh-ph"><img alt="Photo" data-vph="' + e(id) + '"' + (V.photoCache[id] ? ' src="' + V.photoCache[id] + '"' : "") + "></div>";
    }).join("") + "</div>" : '<span class="sub" style="margin:0;font-size:12.5px">No photos</span>';
  }
  function uploadAll(btn) {
    var ids = V.keep.slice(), adds = V.ph.slice();
    return adds.reduce(function (ch, d, i) {
      return ch.then(function () { if (btn) btn.textContent = "Uploading photo " + (i + 1) + " of " + adds.length + "…"; return savePhoto(d).then(function (id) { ids.push(id); }); });
    }, Promise.resolve()).then(function () { return ids; });
  }

  // ------------------------------------------------------------------ vehicles: odometer, service and alerts

  function history(v) {
    var list = V.maint.filter(function (m) { return m.vehicleId === v.id; }).map(function (m) { return { kind: m.kind, date: m.date, odo: m.odometer, cost: m.cost, place: m.workshop, notes: [m.notes, m.payerUid ? "Paid by " + m.payerName + (claimOf(m.id) ? " (claim " + claimOf(m.id).no + ")" : "") : ""].filter(Boolean).join(" · "), src: "m", id: m.id, photoIds: m.photoIds }; });
    V.exps.filter(function (x) { return x.vehicleId === v.id && (x.status === "approved" || x.status === "paid") && !(x.maintId && V.maint.some(function (m) { return m.id === x.maintId; })); }).forEach(function (x) {
      list.push({ kind: x.category, date: x.date, odo: x.odometer, cost: x.amount, place: x.place, notes: x.desc + " (expense " + x.no + " by " + x.ownerName + ")", src: "x", id: x.id, photoIds: x.photoIds });
    });
    return list.sort(function (a, b) { return (b.date || "").localeCompare(a.date || ""); });
  }
  /** 8.9.196 the live claim made from an office service record that a staff member paid */
  function claimOf(mid) { return V.exps.filter(function (x) { return x.maintId === mid && x.status !== "rejected"; })[0] || null; }
  /** office records this person paid and has not claimed yet */
  function toClaim() { var me = user().uid; return V.maint.filter(function (m) { return m.payerUid && m.payerUid === me && Number(m.cost) > 0 && !V.exps.some(function (x) { return x.maintId === m.id; }); }); }
  /** the same money twice? same vehicle and amount, at most 3 days apart */
  function sameCost(a, b) { return !!a.vehicleId && a.vehicleId === b.vehicleId && Number(a.cost || a.amount) > 0 && Math.abs(Number(a.cost || a.amount) - Number(b.cost || b.amount)) < 0.0005 && Math.abs(new Date(a.date) - new Date(b.date)) <= 3 * 86400000; }

  function odometer(v) {
    var best = { km: Number(v.odometer) || 0, date: v.odoDate || "", src: v.odoBy ? "fuel bill · " + v.odoBy : "" };
    var bills = (isOffice() ? A.st.allBills : A.st.bills) || [];
    bills.forEach(function (b) {
      // bills since 8.2 always say which vehicle ("" = the driver's own car); only older bills without the field count for the assigned driver's vehicle
      var mine = b.vehicleId ? b.vehicleId === v.id : b.vehicleId === undefined && v.assignedUid && b.ownerUid === v.assignedUid;
      if (mine && Number(b.odometer) > best.km) best = { km: Number(b.odometer), date: b.date, src: "fuel bill · " + (b.driverName || "") };
    });
    history(v).forEach(function (h) { if (Number(h.odo) > best.km) best = { km: Number(h.odo), date: h.date, src: h.kind || "record" }; });
    return best;
  }
  function lastService(v) {
    var s = histService(v);
    var f = v.lastServiceKm || v.lastServiceDate ? { km: Number(v.lastServiceKm) || 0, date: v.lastServiceDate || "" } : null;
    // 8.9.69: staff can't read the office's service records (vmaint) – the office app copies the latest one onto the vehicle (syncSvc);
    // use whichever is newer, so every phone shows the service as done
    if (s && f) return (f.date > s.date || (f.date === s.date && f.km > s.km)) ? f : s;
    return s || f;
  }
  function histService(v) {
    var s = history(v).filter(function (h) { return h.kind === "Service / oil change" || (h.kind === SVC_CAT && Number(h.odo) > 0); })[0];
    return s ? { km: Number(s.odo) || 0, date: s.date || "" } : null;
  }
  /** 8.9.69 (owner: "service done today but Jeganthan's phone still shows overdue"): office apps keep vehicles.lastServiceKm / lastServiceDate
   *  equal to the newest "Service / oil change" record, so staff (who only read the vehicle) see it too. */
  function syncSvc() {
    if (!isOffice() || !V.maintLoaded || !V.expsLoaded) return;
    V.vehicles.forEach(function (v) {
      var s = histService(v);
      if (!s || (v.lastServiceDate === s.date && Number(v.lastServiceKm || 0) === s.km)) return;
      var key = v.id + "|" + s.date + "|" + s.km;
      if ((V.svcSynced || (V.svcSynced = {}))[key]) return;
      V.svcSynced[key] = 1;
      db().collection("vehicles").doc(v.id).update({ lastServiceKm: s.km, lastServiceDate: s.date, lastServiceSync: now() }).catch(function () { delete V.svcSynced[key]; });
    });
  }
  // 8.2.1 vehicle documents: registration + insurance (fields) and any number of others (vdocs [{id, type, number, expiry}]);
  // docDone {<key>: {exp, by, byUid, at, note}} = the office marked that expiry date as handled; reminders from DOC_WARN days before
  var VDOC_TYPES = ["Municipality / food transport permit", "MOI / traffic permit", "Port pass (KPA)", "Fire extinguisher", "Tracking device (GPS)", "Vehicle / gate pass", "Other"];
  var DOC_WARN = 60;
  var LIC_PURPOSES = ["Private (خاص)", "Private bus (باص خاص)", "Private transport / goods (نقل خاص)", "Public transport (نقل عام)", "Taxi / rental (أجرة)", "Construction equipment (معدات)", "Other"];
  function vdocs(v) {
    var out = [];
    // 8.6.8 (owner): the Kuwait registration card (إجازة تسيير مركبة / daftar) is the vehicle's one document – it carries the insurance
    // policy and ONE expiry date (registration and insurance run out together). Older vehicles with only insExpiry use that date.
    var rx = v.regExpiry || v.insExpiry;
    if (rx) out.push({ key: "reg", type: "Registration card (daftar)", number: v.insNo || v.regNo || "", expiry: rx });
    (v.vdocs || []).forEach(function (d) { if (d && d.id && d.expiry) out.push({ key: d.id, type: d.type || "Document", number: d.number || "", expiry: d.expiry }); });
    out.forEach(function (d) { var a = (v.docDone || {})[d.key]; d.done = a && a.exp === d.expiry ? a : null; d.days = daysTo(d.expiry); });
    return out;
  }
  function docText(d) { return d.days < 0 ? "Expired " + Math.abs(d.days) + " day" + (Math.abs(d.days) === 1 ? "" : "s") + " ago" : d.days === 0 ? "Expires today" : "Expires in " + d.days + " day" + (d.days === 1 ? "" : "s"); }
  /** 8.6.10 the vehicle's next service: {nextKm, left (km, may be < 0), first, dueDate, dd (days), odo, level ok|warn|bad}; null = no plan.
   *  First service at firstServiceKm (8.6.9) until a service is recorded, then every serviceKm / serviceMonths from the last service. */
  var SVC_WARN_KM = 500;
  function svc(v) { return svcCore(odometer(v).km, lastService(v), Number(v.serviceKm) || 0, Number(v.serviceMonths) || 0, Number(v.firstServiceKm) || 0); }
  function svcCore(odo, ls, everyKm, everyMo, firstKm) {
    var r = { odo: odo, first: false, nextKm: 0, dueDate: "", left: null, dd: null };
    if (ls) {
      if (everyKm && ls.km) r.nextKm = ls.km + everyKm;
      // 8.9.71 (owner: "as per ODO meter"): with a km plan the reminder is km only; months count only when there is no km plan
      if (everyMo && ls.date && !r.nextKm) r.dueDate = addMonths(ls.date, everyMo);
    } else if (firstKm) { r.nextKm = firstKm; r.first = true; }
    if (!r.nextKm && !r.dueDate) return null;
    if (r.nextKm) r.left = r.nextKm - odo;
    if (r.dueDate) r.dd = daysTo(r.dueDate);
    // 8.9.70 (owner): the reminder starts 500 km before the service km, first service too
    var warnKm = r.warnKm = SVC_WARN_KM;
    r.everyKm = everyKm; r.everyMo = everyMo; r.firstKm = firstKm;
    r.level = (r.left !== null && r.left <= 0) || (r.dd !== null && r.dd < 0) ? "bad" : (r.left !== null && r.left <= warnKm) || (r.dd !== null && r.dd <= 14) ? "warn" : "ok";
    return r;
  }
  function alerts(v, noDocs) {
    var out = [], s = svc(v), ls = lastService(v), nm = s && s.first ? "First service" : "Service";
    if (s && s.left !== null) {
      var at = s.first ? " (" + (s.left <= 0 ? "due " : "") + "at " + s.nextKm.toLocaleString() + " km)" : "";
      if (s.left <= 0) out.push(["bad", nm + " overdue by " + Math.abs(s.left).toLocaleString() + " km" + at]);
      else if (s.left <= s.warnKm) out.push(["warn", nm + " due in " + s.left.toLocaleString() + " km" + at]);
    }
    if (s && s.dd !== null) {
      if (s.dd < 0) out.push(["bad", "Service overdue since " + A.fmtDate(s.dueDate)]);
      else if (s.dd <= 14) out.push(["warn", "Service due on " + A.fmtDate(s.dueDate)]);
    }
    if (!s && !ls && (Number(v.serviceKm) || Number(v.serviceMonths))) out.push(["warn", "No service recorded yet"]);
    if (!noDocs) vdocs(v).forEach(function (d) {
      if (d.done || d.days === null || d.days > DOC_WARN) return;
      if (d.days < 0) out.push(["bad", d.type + " expired on " + A.fmtDate(d.expiry)]);
      else out.push(["warn", d.type + ": " + docText(d).toLowerCase()]);
    });
    return out;
  }
  function alertChips(list) {
    return list.map(function (a) { return '<span class="status ' + a[0] + '">' + e(a[1]) + "</span>"; }).join(" ");
  }

  // ------------------------------------------------------------------ 8.6.13 my own car's service (owner: "staff own car too")
  // users/{uid}.myCar {plate, model, everyKm, everyMo, firstKm, services: [{date, km, note, at}]} – written by the person (updateProfile);
  // the km comes from their own fuel bills marked "My own vehicle" (vehicleId "", or older bills without a vehicle when no company vehicle is theirs)
  function myCar() { return user().myCar || null; }
  function myCarOdo() {
    var c = myCar() || {}, best = { km: 0, date: "" }, mv = myVehicle();
    (A.st.bills || []).forEach(function (b) {
      var own = b.vehicleId === "" || ((b.vehicleId === undefined || b.vehicleId === null) && !mv);
      if (own && Number(b.odometer) > best.km) best = { km: Number(b.odometer), date: b.date };
    });
    (c.services || []).forEach(function (x) { if (Number(x.km) > best.km) best = { km: Number(x.km), date: x.date }; });
    return best;
  }
  function myCarLast() {
    var l = ((myCar() || {}).services || []).slice().sort(function (a, b) { return (b.date || "").localeCompare(a.date || "") || (Number(b.km) || 0) - (Number(a.km) || 0); })[0];
    return l ? { km: Number(l.km) || 0, date: l.date || "" } : null;
  }
  function myCarSvc() {
    var c = myCar();
    if (!c || !(Number(c.everyKm) || Number(c.everyMo) || Number(c.firstKm))) return null;
    return svcCore(myCarOdo().km, myCarLast(), Number(c.everyKm) || 0, Number(c.everyMo) || 0, Number(c.firstKm) || 0);
  }
  function svcLine(s) {
    return [s.nextKm ? "at " + s.nextKm.toLocaleString() + " km (" + (s.left <= 0 ? Math.abs(s.left).toLocaleString() + " km over" : s.left.toLocaleString() + " km left") + ")" : "",
      s.dueDate ? (s.nextKm ? "or " : "") + "on " + A.fmtDate(s.dueDate) : ""].filter(Boolean).join(" ");
  }
  function viewMyCar() {
    var c = myCar() || {}, o = myCarOdo(), s = myCarSvc(), ls = myCarLast(), sv = (c.services || []).slice().sort(function (a, b) { return (b.date || "").localeCompare(a.date || ""); });
    var h = back("#/more", "More") + '<h1>🚗 My car service</h1><p class="sub">For your own car (not a company vehicle). The km comes by itself from your fuel bills marked "🚗 My own vehicle" – the app reminds you on Home before the service is due.</p>';
    if (s) h += '<div class="banner ' + (s.level === "bad" ? "bad" : s.level === "warn" ? "warn" : "info") + '">🔧 ' + (s.first ? "First service " : "Next service ") + e(svcLine(s)) + "</div>";
    h += '<div class="card"><div class="kv">' + kv("Car", [c.plate, c.model].filter(Boolean).join(" · ") || "—") + kv("Registered to", (user().name || "—") + " (own car)") + kv("Km now", o.km ? o.km.toLocaleString() + " km" + (o.date ? " (" + A.fmtDate(o.date) + ")" : "") : "No fuel bill yet") +
      kv("Last service", ls ? [ls.km ? ls.km.toLocaleString() + " km" : "", ls.date ? A.fmtDate(ls.date) : ""].filter(Boolean).join(" · ") : "Not recorded") + "</div>" +
      (myCar() ? '<button class="btn primary block" style="margin-top:12px" data-va="mc-done">✅ I did the service</button>' : "") + "</div>";
    h += '<form id="mycar-form" class="card stack"><div class="eyebrow">' + (myCar() ? "Settings" : "Set up") + "</div>" +
      '<div class="field"><label>Registered to (car owner)</label><input value="' + e(user().name || "") + '" readonly></div>' +
      '<div class="grid2">' + A.field("plate", "Plate no. (optional)", "text", c.plate || "", "") + A.field("model", "Make / model (optional)", "text", c.model || "", 'placeholder="e.g. Toyota Corolla"') + "</div>" +
      '<div class="grid2">' + A.field("everyKm", "Service every (km)", "number", c.everyKm || (myCar() ? "" : 5000), 'inputmode="numeric"') + A.field("everyMo", "or every (months)", "number", c.everyMo || "", 'inputmode="numeric"') + "</div>" +
      // 8.6.14 (owner: "own used car also"): a used car has no first service – it starts from its last service, or from today's km when nobody knows
      (ls ? "" : '<div class="field"><label>Is the car new or used?</label><div class="btn-row" style="margin:0"><button type="button" class="chip' + (c.firstKm ? "" : " on") + '" data-va="mc-kind" data-v="used">Used car</button>' +
        '<button type="button" class="chip' + (c.firstKm ? " on" : "") + '" data-va="mc-kind" data-v="new">New car</button></div></div>' +
        '<div class="mc-used stack"' + (c.firstKm ? " hidden" : "") + '><div class="grid2">' + A.field("lastKm", "Last service at (km)", "number", "", 'inputmode="numeric"') + A.field("lastDate", "Last service date", "date", "", 'max="' + e(A.today()) + '"') + "</div>" +
        '<button type="button" class="btn small" data-va="mc-nokm">Don\'t know? Count from today\'s km' + (myCarOdo().km ? " (" + myCarOdo().km.toLocaleString() + " km)" : "") + "</button></div>" +
        '<div class="mc-new"' + (c.firstKm ? "" : " hidden") + '><div class="grid2">' + A.field("firstKm", "First service at (km)", "number", c.firstKm || "", 'inputmode="numeric" placeholder="e.g. 1000"') + "<div></div></div></div>") +
      '<button class="btn primary block" type="submit">Save</button>' + (myCar() ? '<button type="button" class="btn block" data-va="mc-off">Stop the reminders</button>' : "") + "</form>";
    if (sv.length) h += '<div class="section-title"><h2>Services</h2></div><div class="card flush list">' + sv.map(function (x, i) {
      return '<div class="item"><div class="main"><b>' + e(A.fmtDate(x.date)) + "</b><span>" + e([x.km ? Number(x.km).toLocaleString() + " km" : "", x.note].filter(Boolean).join(" · ")) + '</span></div><div class="side"><button class="btn small" data-va="mc-del" data-i="' + e(x.at || "") + '">Remove</button></div></div>';
    }).join("") + "</div>";
    return h;
  }
  function saveMyCar(c) {
    return A.S.updateProfile({ myCar: c }).then(function () { user().myCar = c; if (A.refresh) A.refresh(); });
  }

  // ------------------------------------------------------------------ vehicles pages

  function viewVehicles() {
    if (!isOffice()) {
      var mv = myVehicle();
      return mv ? viewVehicle(mv.id) : '<h1>My vehicle</h1><div class="card empty"><b>No vehicle is assigned to you</b>The office assigns vehicles on the Vehicles page.</div>';
    }
    var list = V.vehicles.slice().sort(function (a, b) { return (a.active === false) - (b.active === false) || (a.plate || "").localeCompare(b.plate || ""); });
    var withA = list.filter(function (v) { return v.active !== false && alerts(v).length; });
    var h = back("#/more", "More") + '<div class="spread"><h1>Vehicles</h1><a class="btn small primary" href="#/veh/new">+ Add vehicle</a></div>' +
      '<p class="sub">Service, registration and insurance reminders, and every repair and expense per vehicle.</p>' +
      '<div class="kpis">' + A.kpi("Vehicles", list.filter(function (v) { return v.active !== false; }).length, "", "") + A.kpi("Need attention", withA.length, "", "", withA.length > 0) +
      A.kpi("Maintenance this month", kd(A.sum(V.maint.filter(function (m) { return !m.payerUid && A.monthOf(m.date) === A.monthOf(A.today()); }), function (m) { return Number(m.cost) || 0; })), "KD", "office records") + "</div>";
    if (!list.length) return h + '<div class="card empty"><b>' + (V.loaded ? "No vehicles yet" : "Loading…") + "</b>Tap + Add vehicle to add your first one.</div>";
    return h + '<div class="card flush list">' + list.map(function (v) {
      var al = alerts(v), o = odometer(v);
      return '<a class="item" href="#/veh/v/' + e(v.id) + '"><span class="avatar">' + A.ICON.car + '</span><div class="main"><b>' + e(v.plate) + (v.active === false ? " (not in use)" : "") + "</b>" +
        "<span>" + e([v.type, v.model, fuelName(v.fuelType), v.assignedName || "Not assigned"].filter(Boolean).join(" · ")) + "</span>" + (v.use && v.use.uid ? '<span class="vt-inl">🚚 Out · ' + e(v.use.name || "") + "</span>" : "") + (al.length ? '<span class="veh-al">' + alertChips(al) + "</span>" : "") + "</div>" +
        '<div class="side"><span class="amt">' + (o.km ? o.km.toLocaleString() + " km" : "—") + "</span></div></a>";
    }).join("") + "</div>";
  }

  /** 8.2.1: the vehicle's documents with their expiry and status; the office marks them renewed / done here too. */
  function docsCard(v) {
    var list = vdocs(v);
    if (!(v.regExpiry || v.insExpiry)) list.unshift({ key: "reg", type: "Registration card (daftar)", number: v.insNo || "", expiry: "", days: null });
    var card = [["License purpose", v.licPurpose], ["Owner", [v.regOwner, v.regOwnerNo ? "No. " + v.regOwnerNo : ""].filter(Boolean).join(" · ")],
      ["Insurance", [v.insCo, v.insNo ? "Policy " + v.insNo : ""].filter(Boolean).join(" · ")], ["Chassis no.", v.chassis], ["Engine no.", v.engineNo],
      ["Body", v.shape], ["Passengers", v.seats], ["Weight / load", [v.weight ? "Weight " + v.weight : "", v.payload ? "load " + v.payload : ""].filter(Boolean).join(" · ")],
      ["Card issued", v.regIssued ? A.fmtDate(v.regIssued) : ""]].filter(function (r) { return r[1]; });
    return '<div class="veh-docs"><div class="eyebrow" style="margin:14px 0 6px">🪪 Registration card</div>' +
      (card.length ? '<div class="kv">' + card.map(function (r) { return kv(r[0], String(r[1])); }).join("") + "</div>" : "") +
      ((v.regPhotoIds || []).length && isOffice() ? '<div style="margin:8px 0">' + viewPhotos(v.regPhotoIds) + "</div>" : "") + list.map(function (d) {
      var cls = d.days === null ? "muted" : d.done ? "good" : d.days < 0 ? "bad" : d.days <= DOC_WARN ? "warn" : "good";
      var txt = d.days === null ? "No date" : d.done ? "✓ Done · " + docText(d) : d.days <= DOC_WARN ? docText(d) : "Valid";
      var act = isOffice() && d.days !== null && d.days <= DOC_WARN && window.EZExpiry;
      return '<div class="vd-line"><div><b>' + e(d.type) + "</b><span>" + e([d.number ? "No. " + d.number : "", d.expiry ? "until " + A.fmtDate(d.expiry) : ""].filter(Boolean).join(" · ") || "—") + "</span></div>" +
        '<span class="status ' + cls + '">' + e(txt) + "</span>" +
        (act ? '<div class="vd-acts"><button class="btn small primary" data-ex="renew" data-k="v:' + e(v.id) + ":" + e(d.key) + '">✅ Renewed</button>' +
          (d.done ? '<button class="btn small" data-ex="undo" data-k="v:' + e(v.id) + ":" + e(d.key) + '">Show again</button>' : '<button class="btn small" data-ex="done" data-k="v:' + e(v.id) + ":" + e(d.key) + '">✓ Done</button>') + "</div>" : "") + "</div>";
    }).join("") + "</div>";
  }
  function vdRow(d) {
    d = d || {};
    return '<div class="vd-row" data-vdid="' + e(d.id || "") + '"><div class="spread"><div class="field grow" style="margin:0"><label>Document</label><select data-vd="type">' +
      VDOC_TYPES.map(function (t) { return '<option' + (d.type === t ? " selected" : "") + ">" + e(t) + "</option>"; }).join("") +
      (d.type && VDOC_TYPES.indexOf(d.type) < 0 ? "<option selected>" + e(d.type) + "</option>" : "") + "</select></div>" +
      '<button type="button" class="btn small vd-x" data-va="vd-del" aria-label="Remove">✕</button></div>' +
      '<div class="grid2"><div class="field" style="margin:0"><label>Number (optional)</label><input data-vd="number" value="' + e(d.number || "") + '"></div>' +
      '<div class="field" style="margin:0"><label>Expires</label><input data-vd="expiry" type="date" value="' + e(d.expiry || "") + '"></div></div></div>';
  }

  /** 8.9.70 "N km left · reminder from X km" line on the vehicle page */
  function nextLeft(v) {
    var s = svc(v); if (!s) return "";
    var t = [];
    if (s.left !== null) t.push(s.left <= 0 ? "Overdue by " + Math.abs(s.left).toLocaleString() + " km" : s.left.toLocaleString() + " km left");
    if (s.dd !== null) t.push(s.dd < 0 ? "date passed " + Math.abs(s.dd) + " days ago" : s.dd + " days left");
    return kv("Km left", t.join(" · "));
  }
  function viewVehicle(id) {
    var v = findV(id);
    if (!v) return back(isOffice() ? "#/veh" : "#/more", isOffice() ? "Vehicles" : "More") + '<div class="card empty"><b>' + (V.loaded ? "Vehicle not found" : "Loading…") + "</b></div>";
    var o = odometer(v), ls = lastService(v), al = alerts(v), hist = history(v);
    var next = !ls && Number(v.firstServiceKm) ? "First service at " + Number(v.firstServiceKm).toLocaleString() + " km, then every " + (Number(v.serviceKm) || 5000).toLocaleString() + " km" :
      ls && (v.serviceKm || v.serviceMonths) ? [v.serviceKm && ls.km ? (ls.km + Number(v.serviceKm)).toLocaleString() + " km" : "", v.serviceMonths && ls.date && !(v.serviceKm && ls.km) ? A.fmtDate(addMonths(ls.date, Number(v.serviceMonths))) : ""].filter(Boolean).join(" or ") : "";
    var h = back(isOffice() ? "#/veh" : "#/more", isOffice() ? "Vehicles" : "More") + '<div class="spread"><h1>' + e(v.plate) + "</h1>" + (isOffice() ? '<a class="btn small" href="#/veh/edit/' + e(v.id) + '">Edit</a>' : "") + "</div>" +
      '<p class="sub">' + e([v.model, v.type, v.year, fuelName(v.fuelType), v.tankL ? v.tankL + " L tank" : "", v.color].filter(Boolean).join(" · ")) + "</p>" +
      (al.length ? '<div class="stack" style="margin-bottom:12px">' + al.map(function (a) { return '<div class="banner ' + (a[0] === "bad" ? "bad" : "warn") + '">' + e(a[1]) + "</div>"; }).join("") + "</div>" : "") +
      '<div class="card"><div class="kv">' + kv("Driver", v.assignedName || "Not assigned") + kv("Odometer", o.km ? o.km.toLocaleString() + " km" + (o.date || o.src ? " (" + [o.date ? A.fmtDate(o.date) : "", o.src].filter(Boolean).join(" · ") + ")" : "") : "") +
      kv("Last service", ls ? [ls.km ? ls.km.toLocaleString() + " km" : "", ls.date ? A.fmtDate(ls.date) : ""].filter(Boolean).join(" · ") : "Not recorded") + kv("Next service", next) + nextLeft(v) +
      "</div>" + docsCard(v) +
      (v.notes ? '<p class="sub" style="margin:12px 0 0;white-space:pre-wrap">' + e(v.notes) + "</p>" : "") + "</div>" +
      '<div class="btn-row" style="margin:14px 0">' + (isOffice() ? '<a class="btn primary" href="#/veh/m/new/' + e(v.id) + '">+ Service / repair record</a>' : "") +
      (isOffice() ? "" : '<a class="btn primary" href="#/exp/new/s~' + e(v.id) + '">🔧 I paid for a service</a>') +
      '<a class="btn" href="#/exp/new/' + e(v.id) + '">' + (isOffice() ? "+ Expense" : "I paid for something") + "</a>" +
      (isOffice() && hist.length ? '<button class="btn" data-va="veh-pdf" data-id="' + e(v.id) + '">History PDF</button>' : "") +
      '<a class="btn" href="#/vt/v/' + e(v.id) + '">🚚 ' + (v.use && v.use.uid ? "Out · " + e(v.use.name || "") : "Take / return") + "</a>" +
      (isOffice() ? '<button class="btn" data-vt="stickers">🏷️ QR sticker</button>' : "") + "</div>" +
      fuelSection(v) +
      '<div class="section-title"><h2>Service and repair history</h2><span class="sub" style="margin:0">' + kd(A.sum(hist, function (x) { return Number(x.cost) || 0; })) + " KD in total</span></div>";
    h += hist.length ? '<div class="card flush list">' + hist.map(function (x) {
      return '<a class="item" href="' + (x.src === "m" ? "#/veh/m/edit/" + e(x.id) : "#/exp/x/" + e(x.id)) + '"><div class="main"><b>' + e(x.kind) + "</b><span>" +
        e([A.fmtDate(x.date), x.odo ? Number(x.odo).toLocaleString() + " km" : "", x.place].filter(Boolean).join(" · ")) + "</span>" +
        (x.notes ? '<span>' + e(x.notes) + "</span>" : "") + '</div><div class="side"><span class="amt">' + (x.cost ? kd(x.cost) + " KD" : "") + "</span></div></a>";
    }).join("") + "</div>" : '<div class="card empty"><b>Nothing recorded yet</b></div>';
    return h;
  }

  /** 8.2 fuel bills on this vehicle (all drivers for the office, my own for staff): this month and the last bills, km/L between fills. */
  function fuelSection(v) {
    var src = ((isOffice() ? A.st.allBills : A.st.bills) || []).filter(function (b) { return b.vehicleId === v.id; })
      .sort(function (a, b) { return (a.date || "").localeCompare(b.date || "") || (Number(a.odometer) || 0) - (Number(b.odometer) || 0); });
    var prev = null, rows = src.map(function (b) {
      var x = Object.assign({}, b), odo = Number(b.odometer) || 0;
      var po = prev ? Number(prev.odometer) || 0 : 0;
      if (Number(b.prevOdo) > po) po = Number(b.prevOdo); // 8.9.51: staff only see their own bills – the reading saved with the bill fills the gap
      x.dist = po && odo > po ? odo - po : 0;
      x.kmpl = x.dist && Number(b.litres) > 0 ? x.dist / Number(b.litres) : 0;
      prev = b;
      return x;
    });
    var m = A.monthOf(A.today()), mon = rows.filter(function (b) { return A.monthOf(b.date) === m; });
    var km = A.sum(mon, function (b) { return b.dist; }), lit = A.sum(mon, function (b) { return Number(b.litres) || 0; }), kmLit = A.sum(mon.filter(function (b) { return b.dist; }), function (b) { return Number(b.litres) || 0; });
    var h = '<div class="section-title"><h2>⛽ Fuel</h2><span class="sub" style="margin:0">' + e(fuelName(v.fuelType) || "") + "</span></div>";
    if (!rows.length) return h + '<div class="card empty" style="margin-bottom:14px"><b>No fuel bills on this vehicle yet</b>Drivers choose this vehicle when they add a fuel bill.</div>';
    h += '<div class="kpis">' + A.kpi("Fuel this month", kd(A.sum(mon, function (b) { return Number(b.amount) || 0; })), "KD", lit.toFixed(2) + " litres") +
      A.kpi("Driven this month", km.toLocaleString(), "km", kmLit > 0 && km > 0 ? (km / kmLit).toFixed(1) + " km/L" : "") + "</div>";
    return h + '<div class="card flush list" style="margin:10px 0 14px">' + rows.slice(-8).reverse().map(function (b) {
      return '<div class="item"><div class="main"><b>' + e(A.fmtDate(b.date)) + " · " + e(b.driverName || "") + "</b><span>" + e([b.station, b.odometer ? Number(b.odometer).toLocaleString() + " km" : "",
        b.dist ? "+" + b.dist.toLocaleString() + " km" : "", b.kmpl ? b.kmpl.toFixed(1) + " km/L" : "", fuelName(b.fuelType)].filter(Boolean).join(" · ")) + '</span></div><div class="side"><span class="amt">' +
        kd(b.amount) + " KD<small>" + (Number(b.litres) || 0).toFixed(2) + " L</small></span></div></div>";
    }).join("") + "</div>";
  }

  function viewVehicleForm(id) {
    if (!isOffice()) return '<div class="card empty"><b>Only supervisors and above can change vehicles.</b></div>';
    var v = id ? findV(id) : { type: "Car", serviceKm: 5000, serviceMonths: 6, active: true };
    if (!v) return '<div class="card empty"><b>Vehicle not found</b></div>';
    var staff = (A.st.users || []).filter(function (u) { return !u.pending && u.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    return back(id ? "#/veh/v/" + e(id) : "#/veh", id ? v.plate : "Vehicles") + "<h1>" + (id ? "Edit vehicle" : "Add vehicle") + "</h1>" +
      '<form id="veh-form" class="stack" novalidate' + (id ? ' data-id="' + e(id) + '"' : "") + ">" +
      (window.EZAI && EZAI.on() ? EZAI.autoBox("veh") + photoBox(false, CARD_PH, '<div class="ai-box ai-card" aria-live="polite"></div>') : "") + '<div class="card stack">' +
      '<div class="grid2">' + A.field("plate", "Plate number", "text", v.plate || "", 'required placeholder="e.g. KWT 12-34567"') + A.field("model", "Make / model", "text", v.model || "", 'placeholder="e.g. Toyota Hilux"') + "</div>" +
      '<div class="grid2">' + A.selectField("type", "Type", VTYPES, v.type || "") + A.field("year", "Year (optional)", "number", v.year || "", 'inputmode="numeric"') + "</div>" +
      '<div class="grid2"><div class="field"><label for="f-fuelType">Fuel</label><select id="f-fuelType" name="fuelType">' + FUELS.map(function (f) {
        return '<option value="' + f[0] + '"' + ((v.fuelType || (/lorry|truck|bus|forklift/i.test(v.type || "") ? "diesel" : "petrol")) === f[0] ? " selected" : "") + ">" + e(f[1]) + "</option>";
      }).join("") + "</select></div>" + A.field("tankL", "Fuel tank (litres, optional)", "number", v.tankL || "", 'inputmode="numeric"') + "</div>" +
      '<div class="grid2">' + A.field("color", "Colour (اللون, optional)", "text", v.color || "", "") + "<div></div></div>" +
      '<div class="field" data-f="assignedUid"><label for="f-assignedUid">Driver / user</label><select id="f-assignedUid" name="assignedUid"><option value="">Not assigned</option>' +
      staff.map(function (u) { return '<option value="' + e(u.uid) + '"' + (v.assignedUid === u.uid ? " selected" : "") + ">" + e(u.name) + "</option>"; }).join("") + "</select></div>" +
      '<div class="grid2">' + A.field("odometer", "Odometer now (km)", "number", v.odometer || "", 'inputmode="numeric"') + A.field("odoDate", "Odometer date", "date", v.odoDate || A.today(), "") + "</div></div>" +
      '<div class="card stack"><div class="eyebrow">Service reminder</div><div class="grid2">' + A.field("serviceKm", "Service every (km)", "number", v.serviceKm || "", 'inputmode="numeric"') +
      A.field("serviceMonths", "or every (months)", "number", v.serviceMonths || "", 'inputmode="numeric"') + "</div>" +
      '<div class="grid2">' + A.field("firstServiceKm", "First service at (km, new vehicle)", "number", v.firstServiceKm || "", 'inputmode="numeric" placeholder="e.g. 1000"') + "<div></div></div>" +
      '<div class="grid2">' + A.field("lastServiceKm", "Last service at (km)", "number", v.lastServiceKm || "", 'inputmode="numeric"') + A.field("lastServiceDate", "Last service date", "date", v.lastServiceDate || "", "") + "</div>" +
      '<p class="sub" style="margin:0;font-size:12.5px">New vehicle: put the first service km (e.g. 1000) and leave Last service empty – after the first service is recorded, the reminder counts "every (km)" from it. Later services you record on the vehicle page update this automatically. The odometer also follows the driver\'s fuel bills.</p></div>' +
      '<div class="card stack"><div class="eyebrow">🪪 Registration card (إجازة تسيير مركبة)</div>' +
      '<p class="sub" style="margin:0;font-size:12.5px">Copy it from the vehicle\'s Kuwait registration card (daftar). The card has one expiry date – registration and insurance end together.</p>' +
      '<div class="grid2">' + A.selectField("licPurpose", "License purpose (غرض الترخيص)", LIC_PURPOSES, v.licPurpose || "") + A.field("regIssued", "Card issued on (optional)", "date", v.regIssued || "", "") + "</div>" +
      '<div class="grid2">' + A.field("regOwner", "Owner name (الاسم)", "text", v.regOwner || (window.EZ_CONFIG || {}).companyName || "", "") + A.field("regOwnerNo", "Owner no. (رقم المالك)", "text", v.regOwnerNo || "", 'inputmode="numeric"') + "</div>" +
      '<div class="grid2">' + A.field("insCo", "Insurance company (شركة التأمين)", "text", v.insCo || "", 'placeholder="e.g. Kuwait Insurance Co."') + A.field("insNo", "Policy no. (رقم الوثيقة)", "text", v.insNo || "", "") + "</div>" +
      '<div class="grid2">' + A.field("regExpiry", "Expiry date (الانتهاء)", "date", v.regExpiry || v.insExpiry || "", "") + A.field("chassis", "Chassis no. (رقم القاعدة)", "text", v.chassis || "", "") + "</div>" +
      '<div class="grid2">' + A.field("engineNo", "Engine no. (رقم المحرك, optional)", "text", v.engineNo || "", "") + A.field("shape", "Body (الشكل, optional)", "text", v.shape || "", 'placeholder="e.g. Small bus, Pickup, Saloon"') + "</div>" +
      '<div class="grid3">' + A.field("seats", "Passengers (الركاب)", "number", v.seats || "", 'inputmode="numeric"') + A.field("weight", "Weight (الوزن, t)", "text", v.weight || "", 'inputmode="decimal"') + A.field("payload", "Load (حمولة, t)", "text", v.payload || "", 'inputmode="decimal"') + "</div>" +
      ((v.vdocs || []).length ? '<div class="eyebrow" style="margin-top:4px">Other documents (from before)</div><div id="vd-rows" class="stack">' + v.vdocs.map(vdRow).join("") + "</div>" : "") +
      '<p class="sub" style="margin:0;font-size:12.5px">Reminders start ' + DOC_WARN + ' days before the expiry date: on the Home screen until someone taps "Renewed" or "Done", and phone pop-ups at 60, 30 and 7 days and when expired.</p></div>' +
      (window.EZAI && EZAI.on() ? "" : photoBox(false, CARD_PH)) +
      '<div class="card stack"><div class="field"><label for="f-vnotes">Notes (optional)</label><textarea id="f-vnotes" name="notes">' + e(v.notes || "") + "</textarea></div>" +
      (id ? '<label class="check"><input type="checkbox" name="active"' + (v.active === false ? "" : " checked") + "><span>In use</span></label>" : "") + "</div>" +
      '<div id="v-msg" class="banner bad" hidden></div><div class="sticky-actions"><a class="btn" href="' + (id ? "#/veh/v/" + e(id) : "#/veh") + '">Cancel</a><button class="btn primary" type="submit">Save</button></div></form>';
  }

  /** 8.9.196 who paid: the company, or a staff member who then claims it back as an expense */
  function payerField(m, mid) {
    var c = mid ? claimOf(mid) : null;
    if (c) return '<div class="banner info">💵 Paid by ' + e(m.payerName || c.ownerName) + ' · <a class="link" href="#/exp/x/' + e(c.id) + '">claim ' + e(c.no) + "</a></div>";
    var us = (A.st.users || []).filter(function (u) { return (u.active !== false && !u.pending) || u.uid === m.payerUid; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    return '<div class="field" data-f="payerUid"><label for="f-payerUid">Who paid?</label><select id="f-payerUid" name="payerUid"><option value="">The company paid</option>' +
      us.map(function (u) { return '<option value="' + e(u.uid) + '"' + (u.uid === m.payerUid ? " selected" : "") + ">" + e(u.name || u.email) + "</option>"; }).join("") +
      '</select><span class="sub" style="font-size:12.5px;margin:4px 0 0">If a driver paid with his own money, choose his name. He gets a message to claim it back.</span></div>';
  }
  function viewMaintForm(vid, mid) {
    if (!isOffice()) return '<div class="card empty"><b>Only supervisors and above can add service records.</b></div>';
    var m = mid ? V.maint.filter(function (x) { return x.id === mid; })[0] : { vehicleId: vid, date: A.today(), kind: "Service / oil change" };
    if (!m) return '<div class="card empty"><b>Record not found</b></div>';
    var v = findV(m.vehicleId);
    if (!v) return '<div class="card empty"><b>Vehicle not found</b></div>';
    return back("#/veh/v/" + e(v.id), v.plate) + "<h1>" + (mid ? "Service / repair record" : "New service / repair") + '</h1><p class="sub">' + e(vLabel(v)) + "</p>" +
      '<form id="vm-form" class="stack" novalidate data-vid="' + e(v.id) + '"' + (mid ? ' data-id="' + e(mid) + '"' : "") + '><div class="card stack">' +
      '<div class="grid2">' + A.field("date", "Date", "date", m.date || "", "required") + A.selectField("kind", "What was done", KINDS, m.kind || "") + "</div>" +
      '<div class="grid2">' + A.field("odometer", "Odometer (km)", "number", m.odometer || "", 'inputmode="numeric" placeholder="' + (odometer(v).km || "") + '"') +
      A.field("cost", "Cost (KD)", "number", m.cost || "", 'inputmode="decimal" step="0.001"') + "</div>" +
      A.field("workshop", "Workshop / garage", "text", m.workshop || "", "") + payerField(m, mid) +
      '<div class="field"><label for="f-mnotes">Details</label><textarea id="f-mnotes" name="notes" placeholder="e.g. Oil and filter changed, front brake pads">' + e(m.notes || "") + "</textarea></div></div>" +
      photoBox() + '<div id="v-msg" class="banner bad" hidden></div>' +
      (mid && A.isAdmin() ? '<button type="button" class="btn bad block" data-va="vm-del" data-id="' + e(mid) + '">Delete record</button>' : "") +
      '<div class="sticky-actions"><a class="btn" href="#/veh/v/' + e(v.id) + '">Cancel</a><button class="btn primary" type="submit">Save</button></div></form>';
  }

  // ------------------------------------------------------------------ expenses

  // 8.9.213 (owner): EZ Management's own-money expenses (em) need no supervisor / manager step: the second account's go straight to the main one,
  // the main account's own are approved at once; the accountant (or a manager / admin) pays them – never the person himself
  function isMainEm() { return !!(A.isMainOwner && A.isMainOwner()); }
  function emUids() { return A.ownerUids ? A.ownerUids() : []; }
  function isEm() { return isMainEm() || emUids().indexOf(user().uid) >= 0; }
  function emOf(x) { return !!x && (x.em === true || (isMainEm() && emUids().indexOf(x.ownerUid) >= 0)); }
  function auInfo() { return window.EZAudit && window.EZAudit.info ? window.EZAudit.info() : { payer: false, pay: [] }; }
  function sentExp(x) {
    var body = x.category + " · KD " + Number(x.amount).toFixed(3), u = user();
    var m = auInfo().main || emUids()[0] || "", r = role();
    if (!x.em && r !== "manager" && r !== "admin") {
      var to = r === "supervisor" ? ["_managers"] : supsOf(x).length ? supsOf(x) : ["_office"];
      if (A.ping) A.ping(to, { title: "Expense to " + (r === "supervisor" ? "approve" : "check") + ": " + u.name, body: body, href: "#/exp/x/" + x.id });
      return Promise.resolve("Sent for approval");
    }
    if (!isMainEm()) {
      if (A.ping && m && m !== u.uid) A.ping([m], { title: "Expense to approve: " + u.name, body: body, href: "#/exp/x/" + x.id });
      return Promise.resolve("Sent for approval");
    }
    return db().collection("expenses").doc(x.id).update({ status: "approved", approvedBy: u.name || "", approvedByUid: u.uid, approvedAt: now(), updatedAt: now(),
      history: (x.history || []).concat([{ what: "Approved", by: u.name || "", at: now(), note: "EZ Management’s own expense – no approval needed" }]) }).then(function () {
      var p = auInfo().pay.filter(function (v) { return v !== u.uid; });
      if (A.ping) A.ping(p.length ? p : ["_managers"], { title: "💵 Expense to pay: " + u.name, body: body, href: "#/exp/x/" + x.id });
      return "Saved – sent to the accountant";
    }).catch(function () { return "Saved, but not approved by itself: the new Firebase rules are not published yet"; });
  }
  /** an accountant who is not a supervisor or above: once EZ Management's list is known, load every expense (to pay them) */
  function expsForPayer() {
    if (V.payAll || isOffice() || !auInfo().ok) return;
    V.payAll = db().collection("expenses").onSnapshot(function (s) { V.exps = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }).map(xname); A.refresh(); }, function () { V.payAll = null; });
  }
  function toAct(x) {
    var me = user().uid;
    if (x.ownerUid === me) return false;
    if (x.status === "approved") return auInfo().payer;
    if (x.status === "mgrok") return isMainEm();
    if (x.status !== "submitted" && x.status !== "verified") return false;
    if (emOf(x)) return isMainEm();
    var r = byRole(x);
    if (isMainEm()) return r === "manager" || r === "admin";
    if (role() === "supervisor") return x.status === "submitted" && r !== "supervisor" && mySup(x);
    return canApprove() && (x.status === "verified" || r === "supervisor" || r === "manager" || r === "admin");
  }
  /** staff expenses: supervisor of that warehouse checks → manager approves (mgrok) → the main EZ Management account confirms (approved) → the accountant pays */
  function supsOf(x) { return ((V.csup || {})[x.wh] || []).filter(function (u) { return u !== x.ownerUid; }); }
  function mySup(x) { var l = supsOf(x); return !l.length || l.indexOf(user().uid) >= 0; }
  function byRole(x) { return ((A.userById && A.userById(x.ownerUid)) || {}).role || ""; }
  function btnsFor(x) {
    if (x.ownerUid === user().uid) return [];
    var wait = x.status === "submitted" || x.status === "verified", ret = [["return", "Return", ""], ["reject", "Reject", "bad"]];
    if (x.status === "approved") return auInfo().payer ? [["pay", "Mark as paid", "primary"]].concat(isMainEm() ? [ret[0]] : []) : [];
    if (isMainEm()) return wait || x.status === "mgrok" ? [["approve", "✅ Confirm – send to accountant", "primary"]].concat(ret) : [];
    if (!wait || emOf(x)) return [];
    if (role() === "supervisor") return x.status === "submitted" && mySup(x) ? [["verify", "✔ Checked", "primary"], ret[0]] : [];
    return canApprove() ? [["mgr", "✔ Approve – send to EZ Management", "primary"]].concat(ret) : [];
  }
  function waitText(x) {
    if (x.status === "approved") return "💵 Waiting for the accountant to pay" + (auInfo().pay.length ? "" : isMainEm() ? ". Nobody is ticked yet: Expenses → Company expenses → 🔒 Access → 💵 Pays and settles" : "") + ".";
    if (x.status === "mgrok" || emOf(x)) return "⏳ Waiting for EZ Management to confirm.";
    if (x.status === "verified" || ["supervisor", "manager", "admin"].indexOf(byRole(x)) >= 0) return "⏳ Waiting for a manager to approve.";
    var nm = supsOf(x).map(function (u) { return (A.userById(u) || {}).name || ""; }).filter(Boolean).join(", ");
    return "⏳ Waiting for the warehouse supervisor to check" + (nm ? " (" + nm + ")" : "") + ".";
  }
  /** 8.9.190 (owner: "two Expenses tiles, confusing – where do I add?"): one tile; "+ Add expense" asks who paid and opens the right form */
  function addOpts() {
    var o = [], pc = window.EZPetty && window.EZPetty.myFunds ? window.EZPetty.myFunds() : [], au = window.EZAudit && window.EZAudit.can() ? window.EZAudit.info() : null;
    o.push(["🙋", "I paid from my own money", "You get it back after approval: taxi, meals, parking, small purchases", "#/exp/new/_own"]);
    if (pc.length) o.push(["💵", "Paid from petty cash", "The warehouse cash you hold: outside labour, contractor, supplier, internet, mobile, garbage, pantry …", "#/exp/new/_pc"]);
    if (au) o.push(["🏢", "The company pays", "Electricity, phone, supplier bill, crane hire, cleaning, government fees" + (au.ok ? ", visa and staff costs" : ""), "#/au/new"]);
    if (au && au.ok) o.push(["💼", "Salaries for a month", "One line for each staff member", "#/au/sal/" + A.today().slice(0, 7)]);
    if (window.EZLabour && window.EZLabour.can()) {
      o.push(["👷", "Outside labour", "Workers paid by the hour, the day or a fixed amount", "#/lb/new/labour"]);
      o.push(["🏗️", "Contractor job", "Electrical, concrete, welding, carpentry, with or without a quotation", "#/lb/new/contract"]);
    }
    if (window.EZRent && window.EZRent.can()) o.push(["🏠", "Accommodation rent", "Monthly rent and extra payments", "#/rent"]);
    return o;
  }
  function viewAdd() {
    if (window.EZAudit && window.EZAudit.fresh) window.EZAudit.fresh();
    return back("#/exp", "Expenses") + '<h1>Add expense</h1><p class="sub">Who paid, or who will pay?</p>' + addOpts().map(function (x) {
      return '<a class="card rn-exp" href="' + x[3] + '"><span class="rn-exp-i">' + x[0] + '</span><span class="rn-exp-t"><b>' + e(x[1]) + "</b><small>" + e(x[2]) + '</small></span><span class="rn-exp-a">›</span></a>';
    }).join("") + (isOffice() ? '<div class="banner info"><b>Add each cost only once.</b> These are counted by themselves, so don’t add them here again: fuel bills, “+ Recharge” on the Fuel cards page, repairs saved under Vehicles, costs saved under Maintenance, generator diesel.</div>' : "");
  }
  /** what waits for me in every part of Expenses (the tile's number) */
  function allTodo() {
    expsForPayer();
    var n = V.exps.filter(toAct).length;
    ["EZAudit", "EZPetty", "EZLabour"].forEach(function (k) { try { if (window[k] && window[k].todo) n += Number(window[k].todo()) || 0; } catch (x) {} });
    return n;
  }
  function viewExpenses() {
    var me = user().uid, months = A.lastMonths(3);
    if (!V.month || months.indexOf(V.month) < 0) V.month = months[0];
    var mine = V.exps.filter(function (x) { return x.ownerUid === me; });
    var h = (isOffice() ? back("#/more", "More") : back("#/more", "More")) + '<div class="spread"><h1>Expenses</h1>' + (addOpts().length > 1 ? '<a class="btn small primary" href="#/exp/add">+ Add expense</a>' : '<a class="btn small primary" href="#/exp/new">+ New expense</a>') + "</div>" +
      (addOpts().length > 1 ? '<p class="sub">Every cost in one place. Tap “+ Add expense” and choose who paid; the app opens the right form.</p>' :
      '<p class="sub">Money you paid yourself for work: pantry (tea, coffee, sugar), meals, taxi, emergency repairs, punctures, parking, small purchases. Add the receipt photo and you are paid back after approval.</p>');
    if (window.EZAudit && window.EZAudit.can()) h += window.EZAudit.card();
    if (window.EZRent && window.EZRent.can()) h += window.EZRent.card();
    if (window.EZPetty && window.EZPetty.can()) h += window.EZPetty.card();
    if (window.EZLabour && window.EZLabour.can()) h += window.EZLabour.card();
    if (isOffice()) {
      var full = !!(window.EZAudit && window.EZAudit.can() && window.EZAudit.info().ok);
      if (V.tab === "audit" && !full) V.tab = "todo";
      h += '<div class="section-title"><h2>' + (V.tab === "audit" || V.tab === "report" ? "Reports" : "Staff expenses") + "</h2></div>";
      var todo = V.exps.filter(toAct), inMonth = V.exps.filter(function (x) { return A.monthOf(x.date) === V.month; });
      h += '<div class="chips" style="margin-bottom:12px">' + [["todo", "To do" + (todo.length ? " (" + todo.length + ")" : "")], ["all", "All"], ["mine", "Mine"]].concat(full ? [["audit", "📒 Audit report"], ["report", "📊 Without salaries & company bills"]] : [["report", "📊 Report"]]).map(function (t) {
        return '<button class="chip' + (V.tab === t[0] ? " on" : "") + '" data-va="tab" data-v="' + t[0] + '">' + e(t[1]) + "</button>";
      }).join("") + (V.tab === "all" ? months.map(function (k) { return '<button class="chip' + (V.month === k ? " on" : "") + '" data-va="month" data-v="' + k + '">' + e(A.monthLabel(k)) + "</button>"; }).join("") : "") + "</div>";
      if (V.tab === "all") {
        h += '<div class="kpis">' + A.kpi("Claimed", kd(A.sum(inMonth, function (x) { return x.status === "rejected" ? 0 : Number(x.amount) || 0; })), "KD", A.plural(inMonth.length, "expense")) +
          A.kpi("Paid", kd(A.sum(inMonth.filter(function (x) { return x.status === "paid"; }), function (x) { return Number(x.paidAmount || x.amount) || 0; })), "KD", "") +
          A.kpi("To pay", kd(A.sum(V.exps.filter(function (x) { return x.status === "approved"; }), function (x) { return Number(x.amount) || 0; })), "KD", "approved, all months") + "</div>";
      }
      if (V.tab === "report") return h + expReport();
      if (V.tab === "audit") return h + window.EZAudit.reportHtml();
      var list = V.tab === "todo" ? todo : V.tab === "mine" ? mine : inMonth;
      return h + expList(list, V.tab === "todo" ? "Nothing waiting for you" : "No expenses");
    }
    var waiting = mine.filter(function (x) { return ["submitted", "verified", "mgrok", "approved"].indexOf(x.status) >= 0; });
    var pays = auInfo().payer ? V.exps.filter(toAct) : [];
    if (pays.length) h += '<div class="section-title"><h2>💵 To pay</h2></div>' + expList(pays, "") + '<div class="section-title"><h2>My expenses</h2></div>';
    h += '<div class="kpis">' + A.kpi("Waiting", kd(A.sum(waiting, function (x) { return Number(x.amount) || 0; })), "KD", A.plural(waiting.length, "expense")) +
      A.kpi("Paid this month", kd(A.sum(mine.filter(function (x) { return x.status === "paid" && A.monthOf(A.dateOf(x.paidAt || 0)) === A.monthOf(A.today()); }), function (x) { return Number(x.paidAmount || x.amount) || 0; })), "KD", "") + "</div>";
    return h + expList(mine, "No expenses yet");
  }
  // ------------------------------------------------------------------ expense report: all expenses + vehicle maintenance

  /** Rows for a period ("2026-12" or "2026"): staff expenses (not rejected) and the office's maintenance records. */
  function reportData(period) {
    var inP = function (d) { return (d || "").indexOf(period) === 0; };
    var day = function (ms) { return ms ? A.dateOf(ms) : ""; };
    // 8.9.83 audit report: every row carries ref, dates, payee, method, who approved / paid, receipts
    var exps = V.exps.filter(function (x) { return inP(x.date) && x.status !== "rejected"; }).map(function (x) {
      var paid = x.status === "paid";
      return { ref: x.no || "", date: x.date, paidOn: paid ? day(x.paidAt) : "", kind: "Staff expense", category: x.category || "Other", who: x.ownerName || "", plate: x.plate || "", place: x.place || "",
        desc: x.desc || "", method: paid ? (x.paidMethod || "") + (x.paidRef ? " · " + x.paidRef : "") : "", approvedBy: x.approvedBy || "", verifiedBy: x.verifiedBy || "", paidBy: x.paidBy || "",
        receipts: (x.photoIds || []).length, confirmed: paid ? (x.receivedAt ? "Yes " + A.fmtDate(day(x.receivedAt)) : "Not yet") : "", no: x.no || "", wh: x.wh || (x.vehicleId ? "veh" : ""),
        status: x.status, amount: Number(paid ? x.paidAmount || x.amount : x.amount) || 0, paid: paid };
    });
    // 8.9.196 a record a staff member paid himself counts through his expense claim, never here too
    var maint = V.maint.filter(function (m) { return inP(m.date) && Number(m.cost) > 0 && !m.payerUid; }).map(function (m) {
      return { ref: "VM-" + String(m.id || "").slice(0, 6).toUpperCase(), date: m.date, paidOn: m.date, kind: "Vehicle maintenance", category: "Vehicle: " + (m.kind || "Other"), who: m.workshop || "", plate: m.plate || "", place: m.workshop || "",
        desc: (m.notes || m.kind || "") , method: "", approvedBy: "", paidBy: m.createdBy || "", receipts: (m.photoIds || []).length, confirmed: "", no: "", status: "recorded", amount: Number(m.cost) || 0, paid: true, wh: "veh" };
    });
    // fuel claims paid in the period (paid date), rent paid (only for people who may see the rent), facility maintenance paid (main EZ Management account)
    var fuel = ((A.st && A.st.all) || []).filter(function (c) { return c.status === "paid" && c.paidAt && inP(day(c.paidAt)); }).map(function (c) {
      var n = (c.totals && c.totals.count) || (c.billIds || []).length || 0;
      return { ref: c.claimNo || "", date: c.submissionDate || day(c.submittedAt) || day(c.paidAt), paidOn: day(c.paidAt), kind: "Fuel", category: "Fuel claims (paid)", who: c.driverName || "", plate: c.vehicle || "", place: "",
        desc: "Fuel claim · " + n + " bills" + (c.totals && c.totals.litres ? " · " + (Math.round(c.totals.litres * 100) / 100) + " L" : ""), method: c.paidRef ? "Ref " + c.paidRef : "", approvedBy: c.approvedBy || "", verifiedBy: c.verifiedBy || "", paidBy: c.paidBy || "",
        receipts: n, confirmed: "", no: c.claimNo || "", wh: "veh", status: "paid", amount: Number(c.paidAmount || c.amountApproved || (c.totals && c.totals.amount)) || 0, paid: true };
    });
    // 8.9.122 fuel card recharges are fuel paid out too
    if (window.EZFuelCard && window.EZFuelCard.paidRows) fuel = fuel.concat(window.EZFuelCard.paidRows(period));
    var rent = window.EZRent && window.EZRent.paidRows ? window.EZRent.paidRows(period) : [];
    var fac = window.EZMaint && window.EZMaint.paidRows ? window.EZMaint.paidRows(period) : [];
    var pc = window.EZPetty && window.EZPetty.paidRows ? window.EZPetty.paidRows(period) : [];
    var lb = window.EZLabour && window.EZLabour.paidRows ? window.EZLabour.paidRows(period) : []; // 8.9.138 outside labour & contractors
    var rows = exps.concat(maint, fuel, rent, fac, pc, lb).sort(function (a, b) { return ((a.paidOn || a.date) || "").localeCompare((b.paidOn || b.date) || ""); });
    var group = function (key) {
      var g = {};
      rows.forEach(function (r) { var k = r[key] || "—"; g[k] = g[k] || { name: k, n: 0, total: 0 }; g[k].n++; g[k].total += r.amount; });
      return Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return b.total - a.total; });
    };
    var sum = function (l) { return l.reduce(function (a, r) { return a + r.amount; }, 0); };
    return { rows: rows, byCat: group("category"), byWho: group("who").filter(function (x) { return x.name !== "—"; }), byVeh: group("plate").filter(function (x) { return x.name !== "—"; }),
      total: sum(rows), expTotal: sum(exps), maintTotal: sum(maint), fuelTotal: sum(fuel), rentTotal: sum(rent), facTotal: sum(fac), pcTotal: sum(pc), hasRent: !!(window.EZRent && window.EZRent.can()), hasFac: !!(A.isMainOwner && A.isMainOwner()),
      paidTotal: sum(rows.filter(function (r) { return r.paid; })),
      kinds: [["Staff expenses", exps], ["Vehicle maintenance", maint], ["Fuel (claims + card recharges)", fuel], ["Accommodation", rent], ["Facility maintenance", fac], ["Petty cash", pc]].filter(function (k, i) { return i < 3 || (i === 3 ? !!(window.EZRent && window.EZRent.can()) : i === 5 ? !!(window.EZPetty && window.EZPetty.can()) : !!(A.isMainOwner && A.isMainOwner())); })
        .concat(window.EZLabour && window.EZLabour.can() ? [["Outside labour & contractors", lb]] : [])
        .map(function (k) { var l = k[1]; return { name: k[0], n: l.length, paid: sum(l.filter(function (r) { return r.paid; })), unpaid: sum(l.filter(function (r) { return !r.paid; })) }; }),
      lbTotal: sum(lb),
      audit: { noRcpt: rows.filter(function (r) { return r.paid && !r.receipts; }), notConf: exps.filter(function (r) { return r.paid && r.confirmed === "Not yet"; }), waiting: exps.filter(function (r) { return !r.paid; }) },
      unpaid: sum(exps.filter(function (r) { return !r.paid; })) + sum(lb.filter(function (r) { return !r.paid; })) };
  }
  function auditLine(list, bad, good) {
    if (!list.length) return '<div class="xr-ok">✓ ' + e(good) + "</div>";
    return '<div class="xr-bad">⚠ <b>' + list.length + "</b> " + e(bad) + '<small>' + list.slice(0, 8).map(function (r) { return e((r.ref || r.category) + " · " + kd(r.amount) + " KD"); }).join(" · ") + (list.length > 8 ? " · +" + (list.length - 8) + " more" : "") + "</small></div>";
  }
  function periodLabel(p) { return p.length === 4 ? "Year " + p : A.monthLabel(p); }
  function expReport() {
    var months = A.lastMonths(12), year = A.today().slice(0, 4);
    if (!V.rep) V.rep = months[0];
    var d = reportData(V.rep);
    var tbl = function (title, list) {
      return list.length ? '<div class="section-title"><h2>' + e(title) + '</h2></div><div class="card flush list">' + list.map(function (g) {
        var pct = d.total ? Math.round(g.total / d.total * 100) : 0;
        return '<div class="item"><div class="main"><b>' + e(g.name) + "</b><span>" + A.plural(g.n, "entry").replace("entrys", "entries") + " · " + pct + '%</span><div class="exp-bar"><i style="width:' + pct + '%"></i></div></div>' +
          '<div class="side"><span class="amt">' + kd(g.total) + " KD</span></div></div>";
      }).join("") + "</div>" : "";
    };
    return '<div class="chips" style="margin-bottom:12px"><button class="chip' + (V.rep === year ? " on" : "") + '" data-va="rep" data-v="' + year + '">Year ' + year + "</button>" +
      months.map(function (k) { return '<button class="chip' + (V.rep === k ? " on" : "") + '" data-va="rep" data-v="' + k + '">' + e(A.monthLabel(k)) + "</button>"; }).join("") + "</div>" +
      '<div class="kpis">' + A.kpi("Paid out", kd(d.paidTotal), "KD", periodLabel(V.rep), true) + A.kpi("Not paid yet", kd(d.unpaid), "KD", d.audit.waiting.length + " staff expenses waiting") +
      A.kpi("Entries", d.rows.length, "", "every payment with its reference") + "</div>" +
      '<div class="card flush xr-acc"><div class="xr-h">📒 Accounts · ' + e(periodLabel(V.rep)) + '</div>' + d.kinds.map(function (k) {
        return '<div class="xr-r"><span>' + e(k.name) + "<small>" + A.plural(k.n, "entry").replace("entrys", "entries") + (k.unpaid ? " · " + kd(k.unpaid) + " KD not paid yet" : "") + "</small></span><b>" + kd(k.paid) + " KD</b></div>";
      }).join("") + '<div class="xr-r xr-t"><span>Total paid out</span><b>' + kd(d.paidTotal) + " KD</b></div></div>" +
      '<div class="card xr-aud"><div class="xr-h">🔎 Audit checks</div>' +
        auditLine(d.audit.noRcpt, "paid without a receipt photo", "All payments have a receipt / bill photo") +
        auditLine(d.audit.notConf, "staff payments not yet confirmed by the staff member", "Every staff payment confirmed as received") +
        auditLine(d.audit.waiting, "staff expenses approved / waiting, not paid yet", "No staff expense waiting to be paid") + "</div>" +
      '<div class="btn-row" style="margin:8px 0 4px"><button class="btn small primary" data-va="rep-file" data-v="pdf">⬇ PDF</button><button class="btn small primary" data-va="rep-file" data-v="xlsx">⬇ Excel</button>' +
      '<button class="btn small wa" data-va="rep-file" data-v="pdf" data-share="1">Share PDF</button><button class="btn small wa" data-va="rep-file" data-v="xlsx" data-share="1">Share Excel</button></div>' +
      (d.rows.length ? tbl("By type", d.byCat) + tbl("By person / paid to", d.byWho) + tbl("By vehicle", d.byVeh) : '<div class="card empty"><b>Nothing spent in ' + e(periodLabel(V.rep)) + "</b></div>");
  }
  function reportFile(kind, share) {
    var d = reportData(V.rep), label = periodLabel(V.rep), name = (A.C.companyName || "") + " expenses " + V.rep;
    try {
      var blob;
      if (kind === "xlsx") {
        var r3 = function (n) { return Math.round(n * 1000) / 1000; };
        var run = 0;
        blob = window.EZBackup.xlsx([
          { name: "Accounts", title: "Expenses report · " + label, rows: [["Account", "Entries", "Paid out (KD)", "Not paid yet (KD)"]].concat(d.kinds.map(function (k) { return [k.name, k.n, r3(k.paid), r3(k.unpaid)]; }))
            .concat([["Total", d.rows.length, r3(d.paidTotal), r3(d.unpaid)]]) },
          { name: "Ledger", title: "Payments ledger · " + label, rows: [["No.", "Reference", "Date", "Paid on", "Account", "Type", "Paid to / person", "Vehicle", "Details", "Method / ref", "Approved by", "Paid / recorded by", "Receipts", "Staff confirmed", "Status", "KD", "Running total (KD)"]]
            .concat(d.rows.filter(function (r) { return r.paid; }).map(function (r, i) { run += r.amount; return [i + 1, r.ref, r.date, r.paidOn, r.kind, r.category, r.who, r.plate, r.desc, r.method, r.approvedBy, r.paidBy, r.receipts, r.confirmed, r.status, r3(r.amount), r3(run)]; }))
            .concat([["Total", "", "", "", "", "", "", "", "", "", "", "", "", "", "", r3(d.paidTotal), ""]]) },
          { name: "Not paid yet", rows: [["Reference", "Date", "Person", "Type", "Details", "Status", "Approved by", "KD"]].concat(d.audit.waiting.map(function (r) { return [r.ref, r.date, r.who, r.category, r.desc, r.status, r.approvedBy, r3(r.amount)]; }))
            .concat([["Total", "", "", "", "", "", "", r3(d.unpaid)]]) },
          { name: "By type", rows: [["Type", "Entries", "KD"]].concat(d.byCat.map(function (g) { return [g.name, g.n, r3(g.total)]; })) },
          { name: "By person", rows: [["Person / paid to", "Entries", "KD"]].concat(d.byWho.map(function (g) { return [g.name, g.n, r3(g.total)]; })) },
          { name: "Audit checks", rows: [["Check", "Count", "References"]].concat([["Paid without a receipt photo", d.audit.noRcpt], ["Staff payments not confirmed as received", d.audit.notConf], ["Staff expenses not paid yet", d.audit.waiting]].map(function (c) {
            return [c[0], c[1].length, c[1].map(function (r) { return (r.ref || r.category) + " (" + r3(r.amount) + ")"; }).join(", ")]; })) }]);
        name += ".xlsx";
      } else {
        blob = A.P.buildExpenseReport({ label: label, d: d, by: (user().name || "") }, A.C).output("blob");
        name += ".pdf";
      }
      if (share) A.shareFile(blob, name, "Expenses " + label); else A.saveFile(blob, name);
    } catch (x) { A.toast("Couldn't make the file: " + x.message); }
  }

  function expList(list, empty) {
    list = list.slice().sort(function (a, b) { return (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0); });
    return list.length ? '<div class="card flush list">' + list.map(function (x) {
      return '<a class="item" href="#/exp/x/' + e(x.id) + '"><div class="main"><b>' + e(x.category) + (x.ownerUid !== user().uid ? " · " + e(x.ownerName) : "") + "</b><span>" +
        e([x.no, A.fmtDate(x.date), x.plate].filter(Boolean).join(" · ")) + "</span></div>" +
        '<div class="side"><span class="amt">' + kd(x.amount) + " KD</span>" + badge(x) + "</div></a>";
    }).join("") + "</div>" : '<div class="card empty"><b>' + (V.loaded ? empty : "Loading…") + "</b></div>";
  }

  /** 8.9.164 "Fuel card" expense: a recharge recorded on the Fuel card page is already in the expenses report */
  function fcNote(c) {
    return '<div class="banner warn" id="exp-fcnote"' + (c === "Fuel card" ? "" : " hidden") + '>💳 Already saved with “+ Recharge” on the Fuel cards page? Then don’t add it here – it would count twice.</div>';
  }
  /** 8.9.192 petty cash pays more kinds of cost than a staff expense: the list, the warehouse and the notes follow "Paid from" */
  function pcForm() {
    var f = document.getElementById("exp-form"), pf = f && f.querySelector("#f-paidFrom"), c = f && f.querySelector("#f-category");
    if (!pf || !c || !window.EZPetty) return;
    var on = /^pc:/.test(pf.value), v = c.value;
    if (c.getAttribute("data-pc") !== String(on)) {
      c.setAttribute("data-pc", String(on));
      if (on) c.innerHTML = window.EZPetty.typeOpts(window.EZPetty.types().indexOf(v) >= 0 ? v : "");
      else c.innerHTML = '<option value="">Choose…</option>' + CATS.map(function (k) { return "<option" + (k === v ? " selected" : "") + ">" + e(k) + "</option>"; }).join("");
    }
    window.EZPetty.typeShow(f, on ? c.value : "");
    var w = f.querySelector('[data-f="wh"]'); if (w) w.hidden = on;
    var n = document.getElementById("exp-fcnote"); if (n) n.hidden = c.value !== "Fuel card";
    var b = f.querySelector("button[type=submit]"); if (b && !b.disabled) b.textContent = on ? "Save petty cash bill" : "Send for approval";
  }
  function viewExpForm(vid, id) {
    var from = vid === "_own" || vid === "_pc" ? vid : ""; // 8.9.190 chosen on "Add expense"
    if (from) vid = "";
    // 8.9.196 "s~<vehicle>" = I paid for a service, "r~<record>" = claim a record the office made for me
    var pre = null, rec = null;
    if (/^s~/.test(vid || "")) { vid = vid.slice(2); pre = { category: SVC_CAT }; }
    if (/^r~/.test(vid || "")) {
      rec = V.maint.filter(function (m) { return m.id === vid.slice(2); })[0]; vid = "";
      if (!rec || rec.payerUid !== user().uid || !V.vehicles.length) return back("#/exp", "Expenses") + '<div class="card empty"><b>' + (V.loaded && V.maintLoaded ? "This claim is not for you, or it was changed by the office" : "Loading…") + "</b></div>";
      var sent = claimOf(rec.id);
      if (sent) return back("#/exp", "Expenses") + '<div class="card empty"><b>Already claimed</b><a class="link" href="#/exp/x/' + e(sent.id) + '">' + e(sent.no) + " →</a></div>";
      pre = { date: rec.date, vehicleId: rec.vehicleId, odometer: rec.odometer, amount: rec.cost, place: rec.workshop, desc: rec.notes || rec.kind,
        category: { "Service / oil change": SVC_CAT, "Tyres": "Tyre puncture / tyre", "Battery": "Battery" }[rec.kind] || "Vehicle emergency repair" };
    }
    var x = id ? findX(id) : null;
    if (id && !x) return '<div class="card empty"><b>Expense not found</b></div>';
    if (x && (x.ownerUid !== user().uid || ["submitted", "returned"].indexOf(x.status) < 0)) return '<div class="card empty"><b>This expense can no longer be changed.</b></div>';
    var mv = myVehicle();
    x = x || { date: A.today(), category: vid ? "Vehicle emergency repair" : "", vehicleId: vid || (mv ? mv.id : "") };
    if (pre) x = Object.assign(x, pre);
    var vehicles = V.vehicles.filter(function (v) { return v.active !== false; });
    return back(id ? "#/exp/x/" + e(id) : "#/exp", id ? x.no : "Expenses") + "<h1>" + (id ? "Edit expense" : "New expense") + "</h1>" +
      (x.status === "returned" && x.remarks ? '<div class="banner warn">Returned: ' + e(x.remarks) + "</div>" : "") +
      '<form id="exp-form" class="stack" novalidate' + (id ? ' data-id="' + e(id) + '"' : "") + (rec ? ' data-mid="' + e(rec.id) + '"' : "") + '>' +
      (rec ? '<div class="banner info">The office recorded that you paid this. Check it, add a photo of the receipt and send.</div>' : "") + '<div class="card stack">' +
      '<div class="grid2">' + A.field("date", "Date", "date", x.date || "", "required") + A.selectField("category", "What for", CATS, x.category || "").replace("<select ", "<select data-ssbar ") + "</div>" + fcNote(x.category) + (!id && window.EZPetty && window.EZPetty.myFunds().length ? window.EZPetty.typeExtra() + window.EZPetty.names() : "") +
      '<div class="grid2"><div class="field" data-f="vehicleId"><label for="f-vehicleId">Vehicle (if for a vehicle)</label><select id="f-vehicleId" name="vehicleId"><option value="">No vehicle</option>' +
      vehicles.map(function (v) { return '<option value="' + e(v.id) + '"' + (x.vehicleId === v.id ? " selected" : "") + ">" + e(vLabel(v)) + "</option>"; }).join("") + "</select></div>" +
      A.field("odometer", "Odometer (km – needed for a service)", "number", x.odometer || "", 'inputmode="numeric"') + "</div>" + (rec ? "" : pcFrom(id, from)) +
      '<div class="grid2">' + A.field("amount", "Amount paid (KD)", "number", x.amount || "", 'inputmode="decimal" step="0.001" required') + A.field("place", "Where (shop / garage)", "text", x.place || "", 'list="pc-names"') + "</div>" + whField(x.wh || "") +
      '<div class="field" data-f="desc"><label for="f-desc">What happened / what was bought</label><textarea id="f-desc" name="desc" placeholder="e.g. Front tyre puncture on the 6th Ring Road, repaired at the roadside">' + e(x.desc || "") + "</textarea></div></div>" +
      photoBox(true) + '<div id="v-msg" class="banner bad" hidden></div>' +
      '<div class="sticky-actions"><a class="btn" href="' + (id ? "#/exp/x/" + e(id) : "#/exp") + '">Cancel</a><button class="btn primary" type="submit">' + (id ? "Save and send again" : "Send for approval") + "</button></div></form>";
  }

  /** 8.9.118 audit: every expense says which warehouse / cost centre it is for (needed from 1 Jan 2027) */
  var WH_FROM = "2027-01-01";
  function whOpts() { return ((A.tcfg && A.tcfg().warehouses) || []).map(function (w) { return [w.id, w.name]; }).concat([["office", "Office / general"], ["accom", "Staff accommodation"], ["veh", "Vehicles"]]); }
  function whField(v) {
    return '<div class="field" data-f="wh"><label for="f-wh">🏢 For which warehouse?</label><select id="f-wh" name="wh" data-nosearch><option value="">Choose…</option>' +
      whOpts().map(function (o) { return '<option value="' + e(o[0]) + '"' + (o[0] === v ? " selected" : "") + ">" + e(o[1]) + "</option>"; }).join("") + "</select></div>";
  }
  /** 8.9.104 petty cash holders choose where the money came from; petty cash = a bill of that fund (claimed from petty cash, not a staff expense) */
  function pcFrom(id, from) {
    var fs = !id && window.EZPetty && window.EZPetty.myFunds ? window.EZPetty.myFunds() : [];
    if (!fs.length) return "";
    return '<div class="field pc-from"><label for="f-paidFrom">💵 Paid from</label><select id="f-paidFrom" name="paidFrom" data-nosearch>' +
      fs.map(function (f) { return '<option value="pc:' + e(f.id) + '">Petty cash – ' + e(f.whName || f.id) + "</option>"; }).join("") +
      '<option value=""' + (from === "_own" ? " selected" : "") + '>My own money (staff expense)</option></select><span class="sub" style="font-size:12.5px;margin:4px 0 0">Petty cash bills go to the petty cash register and are claimed from there – not as your own expense.</span></div>';
  }

  /** After payment: the staff member signs that they received the money. */
  function receiptPart(x, own) {
    if (x.status !== "paid") return "";
    if (x.receivedAt) return '<div class="card stack received" style="margin-top:12px"><div class="eyebrow">Payment received</div><div>✓ <b>' + e(x.receivedName || x.ownerName) + "</b> confirmed receiving <b>" + kd(x.paidAmount || x.amount) + " KD</b> (" + e(x.paidMethod || "") + ") on " +
      e(new Date(x.receivedAt).toLocaleString()) + "</div>" + (x.receivedSig ? '<img class="sig-img" alt="Signature" src="' + e(x.receivedSig) + '">' : "") + "</div>";
    if (own) return '<div class="card stack" style="margin-top:12px;border-left:4px solid var(--warn)"><b>You were paid ' + kd(x.paidAmount || x.amount) + " KD by " + e(x.paidMethod || "") + "</b>" +
      '<span class="sub" style="margin:0">Please confirm with your signature once you have received the money.</span><button class="btn primary" data-va="receive" data-id="' + e(x.id) + '" style="align-self:flex-start">Confirm and sign</button></div>';
    return '<div class="banner warn" style="margin-top:12px">Waiting for ' + e(x.ownerName || "the staff member") + " to confirm receiving the money (" + e(x.paidMethod || "") + ").</div>";
  }
  function receiveSheet(x) {
    A.sheet('<h2 style="margin:0 0 6px">Confirm payment received</h2><p class="sub">' + e(x.no) + " · <b>" + kd(x.paidAmount || x.amount) + " KD</b> by " + e(x.paidMethod || "") + (x.paidRef ? " · " + e(x.paidRef) : "") + "</p>" +
      '<div class="field"><label>Your signature</label><div class="sig" id="r-sig"><canvas></canvas><div class="base"></div><div class="ph">Sign here with your finger</div></div><button type="button" class="link" id="r-clear">Clear signature</button></div>' +
      '<label class="check"><input type="checkbox" id="r-ok"><span>I received ' + kd(x.paidAmount || x.amount) + " KD for this expense.</span></label>" +
      '<div id="r-msg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Not yet</button><button class="btn primary" id="r-go">Confirm</button></div>', function (box, close) {
      var pad = A.signaturePad(box.querySelector("#r-sig"), true);
      box.querySelector("#r-clear").addEventListener("click", function () { pad.clear(); });
      box.querySelector("#r-go").addEventListener("click", function () {
        var m = box.querySelector("#r-msg"), b = this;
        if (pad.isEmpty()) { m.hidden = false; m.textContent = "Please sign."; return; }
        if (!box.querySelector("#r-ok").checked) { m.hidden = false; m.textContent = "Please tick that you received the money."; return; }
        b.disabled = true;
        var u = user();
        db().collection("expenses").doc(x.id).update({ receivedAt: now(), receivedSig: pad.toDataURL(), receivedName: u.name, updatedAt: now(),
          history: (x.history || []).concat([{ what: "Payment received (signed)", by: u.name, at: now() }]) }).then(function () {
          if (A.ping && x.paidByUid) A.ping([x.paidByUid], { title: u.name + " confirmed receiving " + kd(x.paidAmount || x.amount) + " KD", body: (x.no || "") + " · " + (x.paidMethod || ""), href: "#/exp/x/" + x.id });
          close(); A.toast("Thank you, payment confirmed");
        }).catch(function (er) { b.disabled = false; m.hidden = false; m.textContent = A.S.friendly(er).message; });
      });
    });
  }

  function viewExp(id) {
    var x = findX(id);
    if (!x) return back("#/exp", "Expenses") + '<div class="card empty"><b>' + (V.loaded ? "Expense not found" : "Loading…") + "</b></div>";
    var own = x.ownerUid === user().uid, btns = btnsFor(x), act = btns.length > 0;
    var h = back("#/exp", "Expenses") + '<div class="spread"><h1>' + e(x.no || "Expense") + "</h1>" + badge(x) + "</div>" +
      '<p class="sub">' + e(x.category) + " · " + e(A.fmtDate(x.date)) + "</p>" +
      (x.status === "returned" && x.remarks ? '<div class="banner warn">Returned: ' + e(x.remarks) + "</div>" : "") +
      (x.status === "rejected" && x.remarks ? '<div class="banner bad">Rejected: ' + e(x.remarks) + "</div>" : "") +
      '<div class="card"><div class="kv">' + kv("Paid by", x.ownerName) + kv("Amount", kd(x.amount) + " KD") + kv("Vehicle", x.plate) + kv("Odometer", x.odometer ? Number(x.odometer).toLocaleString() + " km" : "") +
      kv("Where", x.place) + kv("Checked by", x.verifiedBy) + kv("Approved by", x.mgrBy || x.approvedBy) + (x.mgrBy ? kv("Confirmed by", x.approvedBy) : "") + kv("Paid", x.paidAt ? kd(x.paidAmount || x.amount) + " KD · " + A.fmtDate(A.dateOf(x.paidAt)) : "") + (x.paidAt ? kv("Payment", (x.paidMethod || "—") + (x.paidRef ? " · " + x.paidRef : "")) : "") + "</div>" +
      (x.desc ? '<p style="margin:12px 0 0;white-space:pre-wrap">' + e(x.desc) + "</p>" : "") + "</div>" +
      receiptPart(x, own) +
      '<div class="section-title"><h2>Receipts</h2></div><div class="card">' + viewPhotos(x.photoIds) + "</div>" +
      '<div class="btn-row" style="margin-top:14px">' + (A.canShare() ? '<button class="btn" data-va="exp-share" data-id="' + e(x.id) + '">Share PDF</button>' : "") +
      '<button class="btn" data-va="exp-pdf" data-id="' + e(x.id) + '">Download PDF</button>' +
      (own && ["submitted", "returned"].indexOf(x.status) >= 0 ? '<a class="btn" href="#/exp/edit/' + e(x.id) + '">' + (x.status === "returned" ? "Fix and send again" : "Edit") + "</a>" : "") + "</div>";
    if (act) {
      var tw = x.maintId ? null : V.maint.filter(function (m) { return !m.payerUid && sameCost(m, x); })[0];
      if (tw) h += '<div class="banner warn" style="margin-top:14px">⚠ The same amount is already on this vehicle as an office record (' + e(tw.kind) + ", " + e(A.fmtDate(tw.date)) + '). If it is the same payment, <a class="link" href="#/veh/m/edit/' + e(tw.id) + '">open the record</a> and remove the cost there, so it is not counted twice.</div>';
      h += '<div class="section-title"><h2>Your decision</h2></div><div class="card stack"><p class="sub" style="margin:0">Check the receipt photos match the amount and date before deciding.' + (toAct(x) ? "" : " " + e(waitText(x))) + '</p><div class="btn-row">' +
        btns.map(function (b) { return '<button class="btn ' + b[2] + '" data-va="decide" data-d="' + b[0] + '" data-id="' + e(x.id) + '">' + b[1] + "</button>"; }).join("") + "</div></div>";
    } else if (["submitted", "verified", "mgrok", "approved"].indexOf(x.status) >= 0) {
      h += '<p class="sub">' + e(waitText(x)) + "</p>";
    }
    if ((own && ["submitted", "returned"].indexOf(x.status) >= 0) || A.isAdmin()) h += '<button class="btn bad block" style="margin-top:14px" data-va="exp-del" data-id="' + e(x.id) + '">Delete expense</button>';
    if ((x.history || []).length) h += '<div class="section-title"><h2>History</h2></div><div class="card stack" style="font-size:13.5px">' + x.history.map(function (hh) {
      return "<div><b>" + e(hh.what) + "</b> · " + e(hh.by) + " · " + e(new Date(hh.at).toLocaleString()) + (hh.note ? "<br><span class=\"sub\" style=\"margin:0\">" + e(hh.note) + "</span>" : "") + "</div>";
    }).join("") + "</div>";
    return h;
  }

  // ------------------------------------------------------------------ saving

  function readForm(f) { var v = {}; new FormData(f).forEach(function (val, k) { v[k] = String(val).trim(); }); return v; }
  function fail(msg) { var m = document.getElementById("v-msg"); m.hidden = false; m.textContent = msg; }

  function saveVehicle(f) {
    var v = readForm(f), id = f.getAttribute("data-id");
    if (!v.plate) return fail("Please enter the plate number.");
    var dup = V.vehicles.filter(function (x) { return x.id !== id && (x.plate || "").replace(/\s/g, "").toLowerCase() === v.plate.replace(/\s/g, "").toLowerCase(); })[0];
    if (dup) return fail("There is already a vehicle " + dup.plate + ".");
    var vd = [], bad = "";
    Array.prototype.forEach.call(f.querySelectorAll(".vd-row"), function (r) {
      var d = { id: r.getAttribute("data-vdid") || "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type: r.querySelector('[data-vd="type"]').value,
        number: r.querySelector('[data-vd="number"]').value.trim(), expiry: r.querySelector('[data-vd="expiry"]').value };
      if (!d.number && !d.expiry) return; // empty row
      if (!d.expiry) bad = bad || "Please enter the expiry date for " + d.type + ".";
      vd.push(d);
    });
    if (bad) return fail(bad);
    var u = (A.st.users || []).filter(function (x) { return x.uid === v.assignedUid; })[0];
    var data = { insNo: v.insNo || "", insCo: v.insCo || "", licPurpose: v.licPurpose || "", regOwner: v.regOwner || "", regOwnerNo: v.regOwnerNo || "", regIssued: v.regIssued || "",
      engineNo: v.engineNo || "", shape: v.shape || "", seats: num(v.seats), weight: v.weight || "", payload: v.payload || "", vdocs: vd, plate: v.plate.toUpperCase(), model: v.model, type: v.type, year: num(v.year), fuelType: v.fuelType || "petrol", tankL: num(v.tankL), chassis: v.chassis || "", color: v.color || "", assignedUid: v.assignedUid || "", assignedName: u ? u.name : "",
      odometer: num(v.odometer), odoDate: v.odoDate, serviceKm: num(v.serviceKm), serviceMonths: num(v.serviceMonths), firstServiceKm: num(v.firstServiceKm), lastServiceKm: num(v.lastServiceKm),
      lastServiceDate: v.lastServiceDate, regExpiry: v.regExpiry || "", insExpiry: "", notes: v.notes, active: id ? !!f.querySelector('[name="active"]').checked : true, updatedAt: now() };
    var ref = id ? db().collection("vehicles").doc(id) : db().collection("vehicles").doc();
    if (!id) { data.createdAt = now(); data.createdBy = user().name; }
    var btn = f.querySelector("button[type=submit]");
    btn.disabled = true;
    uploadAll(btn).then(function (ids) {
      data.regPhotoIds = ids;
      return id ? ref.update(A.S.clean(data)) : ref.set(A.S.clean(data));
    }).then(function () { A.toast("Vehicle saved"); V.ph = []; location.hash = "#/veh/v/" + ref.id; })
      .catch(function (x) { btn.disabled = false; btn.textContent = "Save"; fail(A.S.friendly(x).message); });
  }

  function saveMaint(f) {
    var v = readForm(f), id = f.getAttribute("data-id"), vid = f.getAttribute("data-vid"), veh = findV(vid), btn = f.querySelector("button[type=submit]");
    if (!v.date) return fail("Please enter the date.");
    var old = V.maint.filter(function (m) { return m.id === id; })[0] || {}, cl = id ? claimOf(id) : null;
    var pu = cl ? old.payerUid || "" : v.payerUid || "", pn = !pu ? "" : pu === old.payerUid ? old.payerName : (A.userById(pu) || {}).name || "";
    if (pu && !(Number(v.cost) > 0)) return fail("Please enter the cost that " + pn + " paid.");
    var twin = !pu && Number(v.cost) > 0 && V.exps.filter(function (x) { return x.status !== "rejected" && !x.maintId && sameCost(x, { vehicleId: vid, cost: v.cost, date: v.date }); })[0];
    if (twin && f.getAttribute("data-twin") !== twin.id) {
      f.setAttribute("data-twin", twin.id);
      return fail(twin.ownerName + " already claimed " + kd(twin.amount) + " KD for this vehicle (" + twin.no + "). Leave the cost empty so it is not counted twice, or tap Save again if this is another payment.");
    }
    btn.disabled = true;
    uploadAll(btn).then(function (ids) {
      var data = { vehicleId: vid, plate: veh ? veh.plate : "", driverUid: pu || (veh ? veh.assignedUid || "" : ""), payerUid: pu, payerName: pn, date: v.date, kind: v.kind, odometer: num(v.odometer), cost: num(v.cost),
        workshop: v.workshop, notes: v.notes, photoIds: ids, updatedAt: now(), updatedBy: user().name };
      if (id) return db().collection("vmaint").doc(id).update(A.S.clean(data));
      data.createdAt = now(); data.createdBy = user().name; data.createdByUid = user().uid;
      return db().collection("vmaint").add(A.S.clean(data)).then(function (ref) { return ref; });
    }).then(function (ref) {
      if (pu && pu !== old.payerUid && pu !== user().uid && A.ping) A.ping([pu], { title: "💵 Claim back " + kd(v.cost) + " KD", body: "You paid for " + (veh ? veh.plate : "the vehicle") + " (" + v.kind + "). Tap to send your claim to the office.", href: "#/exp/new/r~" + (id || ref.id) });
      A.toast("Record saved"); V.ph = []; location.hash = "#/veh/v/" + vid; })
      .catch(function (x) { btn.disabled = false; btn.textContent = "Save"; fail(A.S.friendly(x).message); });
  }

  function saveExp(f) {
    var v = readForm(f), id = f.getAttribute("data-id"), btn = f.querySelector("button[type=submit]");
    var bad = [];
    if (!v.date) bad.push("the date");
    if (!(Number(v.amount) > 0)) bad.push("the amount");
    if (!v.desc) bad.push("what happened / what was bought");
    if (VEH_CATS.indexOf(v.category) >= 0 && !v.vehicleId) bad.push("the vehicle");
    if (v.category === SVC_CAT && !(Number(v.odometer) > 0) && !/^pc:/.test(v.paidFrom || "")) bad.push("the odometer km (the next service is counted from it)");
    if (!v.wh && v.date >= WH_FROM && !/^pc:/.test(v.paidFrom || "")) bad.push("the warehouse it is for");
    if (!V.keep.length && !V.ph.length) bad.push("at least one photo as proof (receipt, or the repair / damage if there is no receipt)");
    if (bad.length) return fail("Please add " + bad.join(", ") + ".");
    var veh = findV(v.vehicleId), u = user();
    btn.disabled = true;
    if (!id && v.paidFrom && v.paidFrom.indexOf("pc:") === 0 && window.EZPetty) {
      var fid = v.paidFrom.slice(3);
      btn.textContent = "Saving…";
      return window.EZPetty.addBill(fid, { date: v.date, payee: v.place, purpose: v.desc + (veh ? " · " + veh.plate : ""), account: v.category, amount: v.amount, forUid: window.EZPetty.forOf(v.category, v.forUid).forUid, forName: window.EZPetty.forOf(v.category, v.forUid).forName }, V.ph.slice())
        .then(function () { A.toast("🧾 Added to the petty cash"); V.ph = []; location.hash = "#/pc/f/" + fid; })
        .catch(function (x) { btn.disabled = false; btn.textContent = "Send for approval"; fail(A.S.friendly ? A.S.friendly(x).message : x.message); });
    }
    uploadAll(btn).then(function (ids) {
      btn.textContent = "Sending…";
      var data = { date: v.date, category: v.category, vehicleId: v.vehicleId || "", plate: veh ? veh.plate : "", odometer: num(v.odometer), amount: Math.round(Number(v.amount) * 1000) / 1000,
        place: v.place, desc: v.desc, wh: v.wh || "", photoIds: ids, updatedAt: now() };
      if (id) {
        var x = findX(id);
        data.status = "submitted";
        data.history = (x.history || []).concat([{ what: x.status === "returned" ? "Sent again" : "Changed", by: u.name, at: now() }]);
        if (isEm()) data.em = true;
        return db().collection("expenses").doc(id).update(A.S.clean(data)).then(function () { return Object.assign({}, x, data, { id: id }); });
      }
      var ref = db().collection("expenses").doc();
      Object.assign(data, { ownerUid: u.uid, ownerName: u.name, employeeId: u.employeeId || "", maintId: f.getAttribute("data-mid") || "", status: "submitted", createdAt: now(), history: [{ what: "Sent for approval", by: u.name, at: now() }] });
      if (isEm()) data.em = true;
      return A.S.nextNo("expcounters", v.date.slice(0, 4), "EXP", v.date.slice(0, 4), ref, data).then(function () { return Object.assign({}, data, { id: ref.id }); });
    }).then(function (y) {
      return sentExp(y).then(function (msg) { A.toast(msg); V.ph = []; location.hash = "#/exp/x/" + y.id; });
    })
      .catch(function (x) { btn.disabled = false; btn.textContent = id ? "Save and send again" : "Send for approval"; fail(A.S.friendly(x).message || x.message); });
  }

  function decide(x, d) {
    var u = user(), labels = { verify: "Checked", mgr: "Approved by manager", approve: "Confirmed", "return": "Returned", reject: "Rejected", pay: "Marked paid" };
    var needNote = d === "return" || d === "reject", isPay = d === "pay";
    A.sheet('<h2 style="margin:0 0 10px">' + e(labels[d]) + " · " + e(x.no) + "</h2>" +
      (isPay ? '<div class="field"><label>How was it paid?</label><div class="chips" id="pay-how">' + METHODS.map(function (m, i) { return '<button type="button" class="chip' + (i === 0 ? " on" : "") + '" data-v="' + e(m) + '">' + e(m) + "</button>"; }).join("") + "</div></div>" +
        A.field("paidAmount", "Amount paid (KD)", "number", x.amount, 'step="0.001"') + A.field("paidRef", "Payment reference (optional)", "text", "", 'placeholder="e.g. WAMD ref, link ID, cash voucher no."') +
        '<p class="sub" style="font-size:12.5px;margin:-4px 0 8px">' + e(x.ownerName || "The staff member") + " then confirms with a signature that they received it.</p>" : "") +
      '<div class="field"><label for="f-dnote">' + (needNote ? "Reason (the staff member sees this)" : "Note (optional)") + '</label><textarea id="f-dnote"></textarea></div>' +
      '<div id="d-msg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="d-go">' + e(labels[d]) + "</button></div>", function (box, close) {
      var how = METHODS[0];
      box.querySelectorAll("#pay-how .chip").forEach(function (b) { b.addEventListener("click", function () { how = b.getAttribute("data-v"); box.querySelectorAll("#pay-how .chip").forEach(function (c) { c.classList.toggle("on", c === b); }); }); });
      box.querySelector("#d-go").addEventListener("click", function () {
        var note = box.querySelector("#f-dnote").value.trim();
        if (needNote && !note) { var m = box.querySelector("#d-msg"); m.hidden = false; m.textContent = "Please write the reason."; return; }
        var upd = { updatedAt: now(), history: (x.history || []).concat([{ what: labels[d], by: u.name, at: now(), note: note }]) };
        if (d === "verify") Object.assign(upd, { status: "verified", verifiedBy: u.name, verifiedByUid: u.uid, verifiedAt: now() });
        if (d === "mgr") Object.assign(upd, { status: "mgrok", mgrBy: u.name, mgrByUid: u.uid, mgrAt: now() });
        if (d === "approve") Object.assign(upd, { status: "approved", approvedBy: u.name, approvedByUid: u.uid, approvedAt: now() });
        if (d === "return") Object.assign(upd, { status: "returned", remarks: note });
        if (d === "reject") Object.assign(upd, { status: "rejected", remarks: note });
        if (isPay) {
          Object.assign(upd, { status: "paid", paidAt: now(), paidBy: u.name, paidByUid: u.uid, paidMethod: how, paidAmount: Number(box.querySelector("#f-paidAmount").value) || x.amount, paidRef: box.querySelector("#f-paidRef").value.trim() });
          upd.history[upd.history.length - 1].what = "Marked paid (" + how + ")";
        }
        db().collection("expenses").doc(x.id).update(upd).then(function () {
          if (A.ping) {
            A.ping([x.ownerUid], isPay ? { title: "Expense " + (x.no || "") + " paid: KD " + kd(upd.paidAmount) + " by " + upd.paidMethod, body: "Please confirm with your signature that you received it.", href: "#/exp/x/" + x.id }
              : { title: "Expense " + (x.no || "") + ": " + labels[d].toLowerCase(), body: note, href: "#/exp/x/" + x.id });
            var nb = { body: (x.no || "") + " · KD " + Number(x.amount || 0).toFixed(3), href: "#/exp/x/" + x.id }, pl = auInfo().pay.filter(function (v) { return v !== u.uid && v !== x.ownerUid; });
            if (d === "mgr" && auInfo().main) A.ping([auInfo().main], Object.assign({ title: "Expense to confirm: " + (x.ownerName || "") }, nb));
            if (d === "approve" && pl.length) A.ping(pl, Object.assign({ title: "💵 Expense to pay: " + (x.ownerName || "") }, nb));
            if (d === "verify") A.ping(["_managers"], { title: "Expense to approve: " + (x.ownerName || ""), body: (x.no || "") + " · KD " + Number(x.amount || 0).toFixed(3), href: "#/exp/x/" + x.id });
          }
          close(); A.toast(labels[d]);
        }).catch(function (er) { A.toast(A.S.friendly(er).message); });
      });
    });
  }

  function expPdf(x, share) {
    Promise.all((x.photoIds || []).map(photo)).then(function (ph) {
      var blob = A.P.buildExpense(x, A.C, ph.filter(Boolean)).output("blob"), name = (x.no || "Expense") + " " + (x.ownerName || "") + ".pdf";
      if (share) A.shareFile(blob, name, (x.no || "Expense") + " · " + kd(x.amount) + " KD"); else A.saveFile(blob, name);
    }).catch(function (er) { A.toast("Couldn't make the PDF: " + er.message); });
  }

  // ------------------------------------------------------------------ events

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest("[data-va]");
    if (!el || !A) return;
    var a = el.getAttribute("data-va"), id = el.getAttribute("data-id");
    if (a === "tab") { V.tab = el.getAttribute("data-v"); A.route(); }
    else if (a === "mc-done") {
      var o0 = myCarOdo();
      A.sheet('<h2 style="margin:0 0 6px">✅ I did the service</h2><p class="sub">The next reminder counts from this km.</p><div class="grid2">' + A.field("mc-date", "Date", "date", A.today(), 'max="' + e(A.today()) + '"') +
        A.field("mc-km", "Km on the dashboard", "number", o0.km || "", 'inputmode="numeric"') + "</div>" + A.field("mc-note", "Note (optional)", "text", "", 'placeholder="e.g. Oil + filter, garage name"') +
        '<div id="mc-msg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="mc-go">Save</button></div>', function (box, close) {
        box.querySelector("#mc-go").addEventListener("click", function () {
          var d = box.querySelector("#f-mc-date").value, km = Number(box.querySelector("#f-mc-km").value) || 0, m = box.querySelector("#mc-msg");
          if (!d || d > A.today()) { m.hidden = false; m.textContent = "Please choose the date (today or before)."; return; }
          if (!km) { m.hidden = false; m.textContent = "Please type the km on the dashboard."; return; }
          var c = Object.assign({}, myCar()); c.services = (c.services || []).concat([{ date: d, km: km, note: box.querySelector("#f-mc-note").value.trim(), at: Date.now() }]);
          saveMyCar(c).then(function () { close(); A.toast("Service saved"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
        });
      });
    }
    else if (a === "mc-kind") {
      var fm = el.closest("form"), nw = el.getAttribute("data-v") === "new";
      fm.querySelectorAll('[data-va="mc-kind"]').forEach(function (b) { b.classList.toggle("on", b === el); });
      fm.querySelector(".mc-new").hidden = !nw; fm.querySelector(".mc-used").hidden = nw;
    }
    else if (a === "mc-nokm") {
      var od = myCarOdo().km, fm2 = el.closest("form");
      if (!od) { A.toast("Add a fuel bill first (it gives today's km), or type the km"); return; }
      fm2.querySelector('[name="lastKm"]').value = od; fm2.querySelector('[name="lastDate"]').value = A.today();
      A.toast("Counting from " + od.toLocaleString() + " km – tap Save");
    }
    else if (a === "mc-del") {
      var at = Number(el.getAttribute("data-i")), c1 = Object.assign({}, myCar());
      c1.services = (c1.services || []).filter(function (x) { return Number(x.at) !== at; });
      saveMyCar(c1).catch(function (er) { A.toast(A.S.friendly(er).message); });
    }
    else if (a === "mc-off") saveMyCar(null).then(function () { A.toast("Reminders stopped"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
    else if (a === "month") { V.month = el.getAttribute("data-v"); A.route(); }
    else if (a === "rep") { V.rep = el.getAttribute("data-v"); A.route(); }
    else if (a === "rep-file") reportFile(el.getAttribute("data-v"), !!el.getAttribute("data-share"));
    else if (a === "vd-add") { var box = document.getElementById("vd-rows"); box.insertAdjacentHTML("beforeend", vdRow()); }
    else if (a === "vd-del") { var rw = el.closest(".vd-row"); if (rw) rw.remove(); }
    else if (a === "ph-del") { V.keep.splice(Number(el.getAttribute("data-i")), 1); drawPhotos(); }
    else if (a === "ph-del-new") { V.ph.splice(Number(el.getAttribute("data-i")), 1); drawPhotos(); }
    else if (a === "decide") decide(findX(id), el.getAttribute("data-d"));
    else if (a === "receive" && findX(id)) receiveSheet(findX(id));
    else if (a === "exp-pdf" || a === "exp-share") expPdf(findX(id), a === "exp-share");
    else if (a === "veh-pdf") {
      var v = findV(id);
      try {
        var blob = A.P.buildVehicleHistory(v, history(v), { odo: odometer(v), last: lastService(v), alerts: alerts(v), next: svc(v), plan: { everyKm: Number(v.serviceKm) || 0, everyMo: Number(v.serviceMonths) || 0, firstKm: Number(v.firstServiceKm) || 0 } }, A.C).output("blob");
        A.saveFile(blob, "Vehicle " + v.plate + " history.pdf");
      } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
    } else if (a === "exp-del" || a === "vm-del") {
      var col = a === "exp-del" ? "expenses" : "vmaint";
      A.sheet('<h2 style="margin:0 0 8px">Delete?</h2><p class="sub">This is removed for everyone.</p><div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="v-del-go">Delete</button></div>', function (box, close) {
        box.querySelector("#v-del-go").addEventListener("click", function () {
          db().collection(col).doc(id).delete().then(function () { close(); A.toast("Deleted"); window.history.back(); }).catch(function (x) { A.toast(A.S.friendly(x).message); });
        });
      });
    }
  });
  document.addEventListener("click", function (ev) {
    var img = ev.target.closest && ev.target.closest(".wh-photos.view img[data-vph][src]");
    if (!img || !A) return;
    A.sheet('<img class="wh-ph-big" alt="Photo" src="' + img.src + '"><div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Close</button></div>');
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if ((t.id === "f-category" || t.id === "f-paidFrom") && t.closest("#exp-form")) pcForm();
    if (t.id === "f-category" && t.closest("#exp-form")) { var fcn = document.getElementById("exp-fcnote"); if (fcn) fcn.hidden = t.value !== "Fuel card"; }
    if (t.getAttribute && t.getAttribute("data-v-file") && t.files && t.files.length) {
      var files = Array.prototype.slice.call(t.files), room = MAX_PHOTOS - V.keep.length - V.ph.length;
      if (files.length > room) A.toast("Up to " + MAX_PHOTOS + " photos");
      files.slice(0, Math.max(0, room)).reduce(function (ch, f) {
        return ch.then(function () { return A.compressImage(f, 1280, 300000).then(function (d) { V.ph.push(d); drawPhotos();
          return V.aiRead ? A.compressImage(f, 2200, 1400000).then(function (big) { V.big[d] = big; }) : null; }); }); // AI reads small print: it gets a sharper copy (not saved)
      }, Promise.resolve()).then(function () { if (V.aiRead && room > 0 && document.getElementById("veh-form")) V.aiRead(); }).catch(function (x) { A.toast(x.message); });
      t.value = "";
    }
  });
  document.addEventListener("submit", function (ev) {
    var id = ev.target.id;
    if (id === "veh-form") { ev.preventDefault(); saveVehicle(ev.target); }
    else if (id === "mycar-form") {
      ev.preventDefault();
      var f = ev.target, g = function (n) { var x = f.querySelector('[name="' + n + '"]'); return x ? x.value.trim() : ""; };
      var c = Object.assign({}, myCar() || {}, { plate: g("plate").toUpperCase(), model: g("model"), owner: user().name || "", ownerUid: user().uid || "", everyKm: Number(g("everyKm")) || 0, everyMo: Number(g("everyMo")) || 0 });
      var isNew = f.querySelector(".mc-new") && !f.querySelector(".mc-new").hidden;
      if (f.querySelector('[name="firstKm"]')) c.firstKm = isNew ? Number(g("firstKm")) || 0 : 0;
      if (f.querySelector(".mc-used") && !isNew && !g("lastKm") && !(c.services || []).length) return A.toast("Used car: type the last service km, or tap \"Don't know? Count from today's km\"");
      if (!c.everyKm && !c.everyMo && !c.firstKm) return A.toast("Please enter how often the service is (km or months)");
      c.services = (c.services || []).slice();
      if (g("lastKm") || g("lastDate")) {
        if (g("lastDate") > A.today()) return A.toast("The last service date can't be in the future");
        c.services.push({ date: g("lastDate") || A.today(), km: Number(g("lastKm")) || 0, note: "Before the app", at: Date.now() });
      }
      saveMyCar(c).then(function () { A.toast("Saved"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
    }
    else if (id === "vm-form") { ev.preventDefault(); saveMaint(ev.target); }
    else if (id === "exp-form") { ev.preventDefault(); saveExp(ev.target); }
  });

  // ------------------------------------------------------------------ registration

  function needAttention() { return V.vehicles.filter(function (v) { return v.active !== false && alerts(v).length; }); }

  window.EZVeh = {
    FUELS: FUELS, fuelName: fuelName, reportData: function (p) { A = A || window.EZApp; return reportData(p); }, whOpts: function () { return whOpts(); },
    list: function () { return V.vehicles.filter(function (v) { return v.active !== false; }).sort(function (a, b) { return (a.plate || "").localeCompare(b.plate || ""); }); },
    find: function (id) { return findV(id); },
    mine: function () { return myVehicle(); },
    odometer: function (v) { return odometer(v); },
    DOC_WARN: DOC_WARN,
    /** 8.6.10 services due soon / overdue for the expiry slider: office all vehicles, others only their own. [{vid, plate, vtype, s}] */
    serviceItems: function () {
      // 8.6.15 (owner: "everyone can notice, same as company vehicle papers"): every company vehicle for everyone
      return V.vehicles.filter(function (v) { return v.active !== false; }).map(function (v) {
        var sv = svc(v);
        // 8.6.16 (owner: "same place as the ID reminder"): a vehicle with a service plan but no service recorded yet is in the slider too
        if (!sv && !lastService(v) && (Number(v.serviceKm) || Number(v.serviceMonths))) sv = { none: true, level: "warn", odo: odometer(v).km };
        return { vid: v.id, plate: v.plate, vtype: v.type, s: sv };
      }).filter(function (x) { return x.s && x.s.level !== "ok"; });
    },
    svc: function (v) { return svc(v); },
    /** 8.6.13 the person's own car: {plate, s} when its service is due soon / overdue, else null */
    myCarItem: function () { var s = myCarSvc(), c = myCar(); return s && s.level !== "ok" ? { plate: c.plate || c.model || "My car", s: s } : null; },
    /** 8.2.1: every dated document of the vehicles in use: {vid, plate, key, type, number, expiry, days, done}. */
    docItems: function () {
      var out = [];
      V.vehicles.forEach(function (v) { if (v.active === false) return; vdocs(v).forEach(function (d) { d.vid = v.id; d.plate = v.plate; d.vtype = v.type; out.push(d); }); });
      return out;
    },
    loaded: function () { return V.loaded; },
    renew: function (vid, key, expiry, number) {
      var v = findV(vid), up = { updatedAt: now() };
      if (key === "reg") { up.regExpiry = expiry; up.insNo = number; up.insExpiry = ""; }
      else if (key === "ins") { up.insExpiry = expiry; up.insNo = number; }
      else up.vdocs = (v.vdocs || []).map(function (d) { return d.id === key ? Object.assign({}, d, { expiry: expiry, number: number }) : d; });
      up["docDone." + key] = firebase.firestore.FieldValue.delete();
      return db().collection("vehicles").doc(vid).update(up);
    },
    markDone: function (vid, key, note) {
      var d = vdocs(findV(vid)).filter(function (x) { return x.key === key; })[0], up = {};
      up["docDone." + key] = { exp: d.expiry, by: user().name, byUid: user().uid, at: now(), note: note || "" };
      return db().collection("vehicles").doc(vid).update(up);
    },
    undoDone: function (vid, key) { var up = {}; up["docDone." + key] = firebase.firestore.FieldValue.delete(); return db().collection("vehicles").doc(vid).update(up); }
  };
  /** 8.2.1 phone pop-ups before vehicle documents expire: once per document and date at 60, 30, 7 days and expired, from a manager's / admin's app. */
  function remindVehDocs() {
    if (["manager", "admin"].indexOf(role()) < 0) return; // safe to run again: each reminder is kept in vnotified
    V.vehicles.forEach(function (v) {
      if (v.active === false) return;
      vdocs(v).forEach(function (d) {
        if (d.done || d.days === null || d.days > DOC_WARN) return;
        var level = d.days < 0 ? "expired" : d.days <= 7 ? "7" : d.days <= 30 ? "30" : "60", tag = d.key + "|" + d.expiry + "|" + level;
        if ((v.vnotified || []).indexOf(tag) >= 0) return;
        db().collection("vehicles").doc(v.id).update({ vnotified: firebase.firestore.FieldValue.arrayUnion(tag) }).then(function () {
          var to = ["_managers"];
          if (v.assignedUid) to.push(v.assignedUid);
          A.ping(to, { title: (d.days < 0 ? "Expired: " : "Expiring: ") + d.type + " · " + v.plate, body: docText(d) + (d.number ? " · No. " + d.number : "") + ". Please renew it.", href: "#/veh/v/" + v.id, prio: d.days <= 7 ? "high" : "" });
        }).catch(function () {});
      });
      // 8.6.15 service due / overdue: a pop-up to the driver and the managers once per service (next km / date) and level
      var s = svc(v);
      if (!s || s.level === "ok") return;
      var stag = "svc|" + (s.nextKm || "") + "|" + (s.dueDate || "") + "|" + s.level;
      if ((v.vnotified || []).indexOf(stag) >= 0) return;
      db().collection("vehicles").doc(v.id).update({ vnotified: firebase.firestore.FieldValue.arrayUnion(stag) }).then(function () {
        var to = ["_managers"];
        if (v.assignedUid) to.push(v.assignedUid);
        var over = s.level === "bad", what = (s.first ? "First service" : "Service") + (over ? " overdue: " : " due soon: ") + v.plate;
        var body = [s.nextKm ? "Due at " + s.nextKm.toLocaleString() + " km, now " + s.odo.toLocaleString() + " km (" + (s.left <= 0 ? Math.abs(s.left).toLocaleString() + " km over" : s.left.toLocaleString() + " km left") + ")" : "",
          s.dueDate ? "date " + A.fmtDate(s.dueDate) : ""].filter(Boolean).join(" · ") + ". Please book the service.";
        A.ping(to, { title: "🔧 " + what, body: body, href: "#/veh/v/" + v.id, prio: over ? "high" : "" });
      }).catch(function () {});
    });
  }
  (window.EZModules = window.EZModules || []).push({
    /** Dashboard: expenses to act on and vehicles that need service / papers. */
    dash: function () {
      A = window.EZApp;
      if (!isOffice()) return null;
      var x = V.exps.filter(toAct).length, v = needAttention().length, a = [];
      if (x) a.push({ n: x, text: "expense" + (x > 1 ? "s" : "") + " to " + (role() === "supervisor" ? "check" : "approve or pay"), href: "#/exp", tone: "warn", icon: "receipt" });
      if (v) a.push({ n: v, text: "vehicle" + (v > 1 ? "s need" : " needs") + " service or papers", href: "#/veh", tone: "warn", icon: "car" });
      return { actions: a };
    },
    under: "more",
    pages: {
      veh: function (parts) {
        A = window.EZApp;
        if (parts[1] === "mycar") return viewMyCar();
        if (parts[1] === "v") return viewVehicle(parts[2]);
        if (parts[1] === "new") return viewVehicleForm(null);
        if (parts[1] === "edit") return viewVehicleForm(parts[2]);
        if (parts[1] === "m") return parts[2] === "new" ? viewMaintForm(parts[3], null) : viewMaintForm(null, parts[3]);
        return viewVehicles();
      },
      exp: function (parts) {
        A = window.EZApp; expsForPayer();
        if (parts[1] === "new") return viewExpForm(parts[2], null);
        if (parts[1] === "edit") return viewExpForm(null, parts[2]);
        if (parts[1] === "x") return viewExp(parts[2]);
        if (parts[1] === "add") return viewAdd();
        return viewExpenses();
      }
    },
    menu: function () {
      A = window.EZApp;
      var t = [], ret = V.exps.filter(function (x) { return x.ownerUid === user().uid && x.status === "returned"; }).length;
      if (isOffice()) t.push({ href: "#/veh", label: "Vehicles", icon: A.ICON.car, note: "Service, registration, insurance, repairs", badge: needAttention().length || "" });
      else if (myVehicle()) t.push({ href: "#/veh", label: "My vehicle", icon: A.ICON.car, note: myVehicle().plate });
      if (A.hasFuel(user()) && !A.isMgmt(user())) { var mcs = myCarSvc(); t.push({ href: "#/veh/mycar", label: "My car service", icon: A.ICON.car, note: mcs ? (mcs.first ? "First service " : "Next service ") + svcLine(mcs) : "Your own car: service reminders from your fuel bills", badge: mcs && mcs.level !== "ok" ? 1 : "" }); }
      t.push({ href: "#/exp", label: "Expenses", icon: A.ICON.receipt, note: addOpts().length > 1 ? (isOffice() || window.EZAudit && window.EZAudit.can() ? "Add, approve and pay every cost" : "Your own expenses and petty cash") + (window.EZAudit && window.EZAudit.can() && window.EZAudit.info().ok ? " · audit report" : "") : "Paid for something? Claim it back", badge: (isOffice() ? 0 : ret) + allTodo() || "" });
      return t;
    },
    banners: function () {
      A = window.EZApp; expsForPayer();
      var h = "", conf = V.exps.filter(function (x) { return x.ownerUid === user().uid && toConfirm(x); });
      if (conf.length) h += '<a class="banner warn banner-link" href="#/exp/x/' + e(conf[0].id) + '">💵 You were paid ' + kd(conf[0].paidAmount || conf[0].amount) + " KD for " + e(conf[0].no) + ": confirm and sign →</a>";
      toClaim().slice(0, 3).forEach(function (m) { h += '<a class="banner warn banner-link" href="#/exp/new/r~' + e(m.id) + '">💵 You paid ' + kd(m.cost) + " KD for " + e(m.plate) + " (" + e(m.kind) + "): claim it back →</a>"; });
      if (isOffice()) {
        // service due / overdue is in the expiry slider (8.6.10); this banner is left for "No service recorded yet"
        var na = V.vehicles.filter(function (v) { var s = svc(v); return v.active !== false && !(s && s.level !== "ok") && alerts(v, true).length; }), todo = V.exps.filter(toAct);
        // 8.6.16: vehicle service lives in the expiry slider only (no separate banner)
        if (todo.length) h += '<a class="banner info banner-link" href="#/exp">🧾 ' + A.plural(todo.length, "expense") + " waiting for you →</a>";
      } else {
        var tp = V.exps.filter(toAct); // an accountant who is not office
        if (tp.length) h += '<a class="banner info banner-link" href="#/exp">💵 ' + A.plural(tp.length, "expense") + " to pay →</a>";
        var ret = V.exps.filter(function (x) { return x.ownerUid === user().uid && x.status === "returned"; });
        if (ret.length) h += '<a class="banner warn banner-link" href="#/exp/x/' + e(ret[0].id) + '">🧾 Your expense ' + e(ret[0].no) + " was returned: please check →</a>";
        var mv = myVehicle(), al = mv ? alerts(mv, true) : []; // papers are in the expiry slider (expiry.js)
        // 8.6.10 (owner): the driver always sees the next service; when it is close it moves into the expiry slider
        var ms = mv ? svc(mv) : null;
        if (ms && ms.level === "ok") h += '<a class="banner info banner-link" href="#/veh">🔧 ' + e(mv.plate) + ": next service " +
          e([ms.nextKm ? "at " + ms.nextKm.toLocaleString() + " km (" + ms.left.toLocaleString() + " km left)" : "", ms.dueDate ? (ms.nextKm ? "or " : "") + "on " + A.fmtDate(ms.dueDate) : ""].filter(Boolean).join(" ")) + " →</a>";
        if (!ms && al.length) h += '<a class="banner warn banner-link" href="#/veh">🚗 ' + e(mv.plate) + ": " + e(al[0][1]) + " →</a>";
      }
      // 8.6.13 my own car: always the next service while not yet due (then it is in the expiry slider)
      var cs = A.isMgmt(user()) ? null : myCarSvc();
      if (cs && cs.level === "ok") h += '<a class="banner info banner-link" href="#/veh/mycar">🚗 My car: next service ' + e(svcLine(cs)) + " →</a>";
      return h;
    },
    // for the bell: what is waiting, and what happened to my expenses
    notify: function () {
      A = window.EZApp;
      var todo = [], events = [], me = user().uid;
      var act = V.exps.filter(toAct).length;
      if (act) todo.push({ n: act, text: "expense" + (act > 1 ? "s" : "") + " to " + (role() === "supervisor" ? "check" : "approve or pay"), href: "#/exp" });
      V.exps.filter(function (x) { return x.ownerUid === me && x.status === "returned"; }).forEach(function (x) { todo.push({ n: 1, text: "expense " + x.no + " was returned to you", href: "#/exp/x/" + x.id }); });
      V.exps.filter(function (x) { return x.ownerUid === me && toConfirm(x); }).forEach(function (x) { todo.push({ n: 1, text: "confirm you received the payment for " + x.no, href: "#/exp/x/" + x.id }); });
      toClaim().forEach(function (m) { todo.push({ n: 1, text: "claim back " + kd(m.cost) + " KD you paid for " + m.plate, href: "#/exp/new/r~" + m.id }); });
      if (isOffice()) {
        var na = needAttention().length;
        if (na) todo.push({ n: na, text: na > 1 ? "vehicles need attention" : "vehicle needs attention", href: "#/veh" });
      } else {
        var mv = myVehicle();
        if (mv && alerts(mv).length) todo.push({ n: 1, text: mv.plate + ": " + alerts(mv)[0][1], href: "#/veh" });
      }
      V.exps.filter(function (x) { return x.ownerUid === me; }).forEach(function (x) {
        (x.history || []).forEach(function (h) {
          if (h.by === user().name || !h.at || /Sent|Changed/.test(h.what)) return;
          events.push({ at: h.at, icon: "🧾", text: "Expense " + x.no + " " + h.what.toLowerCase() + " by " + h.by + (h.note ? ": " + h.note : ""), href: "#/exp/x/" + x.id });
        });
      });
      return { todo: todo, events: events };
    },
    afterRender: function () {
      A = window.EZApp;
      var f = document.getElementById("vm-form") || document.getElementById("exp-form") || document.getElementById("veh-form");
      if (f && !f.getAttribute("data-phinit")) {
        f.setAttribute("data-phinit", "1");
        var cur = f.id === "vm-form" ? V.maint.filter(function (m) { return m.id === f.getAttribute("data-id"); })[0] : f.id === "veh-form" ? findV(f.getAttribute("data-id")) : findX(f.getAttribute("data-id"));
        V.keep = cur ? ((f.id === "veh-form" ? cur.regPhotoIds : cur.photoIds) || []).slice() : [];
        V.ph = []; V.big = {}; V.aiRead = null;
        drawPhotos(); pcForm();
        if (f.id === "veh-form" && window.EZAI) V.aiRead = EZAI.cardWire(f, { isNew: !cur, id: cur ? cur.id : "", company: (window.EZ_CONFIG || {}).companyName || "", purposes: LIC_PURPOSES, hasSaved: V.keep.length > 0,
          vehicles: function () { return V.vehicles; }, fresh: function () { return V.ph.map(function (d) { return V.big[d] || d; }); }, saved: function () { return Promise.all(V.keep.slice(-3).map(photo)); } });
      }
      loadPhotos(document.getElementById("main"));
      // 8.2: a new lorry / truck / bus / forklift is usually diesel – suggest it when the type changes (the person can still change it)
      var vf = document.getElementById("veh-form"), ts = vf && vf.querySelector('[name="type"]'), fs = vf && vf.querySelector('[name="fuelType"]');
      if (ts && fs && !ts.getAttribute("data-fw")) {
        ts.setAttribute("data-fw", "1");
        ts.addEventListener("change", function () { fs.value = /lorry|truck|bus|forklift/i.test(ts.value) ? "diesel" : "petrol"; });
      }
    },
    holdRefresh: function (hash) { return /^#\/(veh\/(new|edit|m)|exp\/(new|edit))\b/.test(hash) && !(/^#\/exp\/new\/r~/.test(hash) && !document.getElementById("exp-form")); },
    subscribe: function (st, add) {
      A = window.EZApp;
      V.loaded = false; V.maintLoaded = false; V.expsLoaded = false;
      if (V.payAll) { try { V.payAll(); } catch (x) {} V.payAll = null; }
      V.csup = {}; add(db().collection("settings").doc("custcfg").onSnapshot(function (s) { V.csup = (s.exists && s.data().sup) || {}; A.refresh(); }, function () {})); // who handles each warehouse
      V.vehicles = []; V.maint = []; V.exps = [];
      var list = function (snap) { return snap.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); };
      var done = function () { V.loaded = true; A.refresh(); };
      add(db().collection("vehicles").onSnapshot(function (s) { V.vehicles = list(s); done(); clearTimeout(V.remindT); V.remindT = setTimeout(remindVehDocs, 5000); clearTimeout(V.svcT); V.svcT = setTimeout(syncSvc, 1500); }, function () { done(); }));
      if (isOffice()) {
        add(db().collection("vmaint").onSnapshot(function (s) { V.maint = list(s); V.maintLoaded = true; done(); clearTimeout(V.svcT); V.svcT = setTimeout(syncSvc, 1500); }, function () { done(); }));
        add(db().collection("expenses").onSnapshot(function (s) { V.exps = list(s).map(xname); V.expsLoaded = true; done(); clearTimeout(V.svcT); V.svcT = setTimeout(syncSvc, 1500); }, function () { done(); }));
      } else {
        add(db().collection("vmaint").where("driverUid", "==", user().uid).onSnapshot(function (s) { V.maint = list(s); V.maintLoaded = true; done(); }, function () { done(); }));
        add(db().collection("expenses").where("ownerUid", "==", user().uid).onSnapshot(function (s) { if (V.payAll) return; V.exps = list(s).map(xname); done(); }, function () { done(); }));
      }
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
