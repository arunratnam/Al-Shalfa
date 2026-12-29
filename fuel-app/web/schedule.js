/*
 * Schedule orders (7.8): booking upcoming warehouse jobs before they happen – "2 containers arriving Thursday 9 am at Shuaiba",
 * "pick up 40 pallets Sunday". Managers / admins book them (date, time, IN or OUT, warehouse, customer, containers / trucks,
 * expected goods, team + responsible person, equipment, customer documents). Everyone in the office and the warehouse team sees
 * the calendar; on the day the team moves it Scheduled → Truck arrived → Working → Done, and "Make the IN / OUT note" opens the
 * Goods IN / OUT form already filled in (the saved note links back: schedorders.moveId / moveNo).
 * An Excel / CSV packing list fills the goods lines (columns are found by their headings and can be changed); any file
 * (photo, PDF, Excel) can be attached as the customer's document (schedfiles, ≤ ~650 KB each, photos are shrunk).
 * schedorders/{id}: no SCH-YYYY-NNNN (whcounters/sch-YYYY), type in|out, date, time, warehouse, customerId/Name, jobId/jobNo, customerRef,
 *   containers [{no, size, seal, truck, driver, phone}], items [{desc, pkg, qty, l, w, h, cbm, weight}], totals {qty, cbm, weight},
 *   team [uid], teamNames, leadUid/leadName, forklifts, labour, equipment, notes, fileIds [schedfiles id], fileNames,
 *   status scheduled|arrived|working|done|cancelled, arrivedAt/By, startedAt/By, doneAt/By, moveId/moveNo, history, createdBy/Uid/At.
 */
(function () {
  "use strict";
  var A = null;
  var O = { list: [], loaded: false, day: "", view: "week", f: "all", wh: "all", files: [], imp: null, fileCache: {} };
  var MAX_FILES = 5, FILE_LIMIT = 650000;
  var SIZES = ["20ft", "40ft", "40ft HC", "45ft HC", "Truck", "Pickup / van", "Other"];
  // 7.9 site visits: purpose, and the checklist filled on site for each purpose ([key, question, "num" | "text" | "A|B|C" choices])
  var PURPOSES = [["survey", "Site survey – check the goods before we quote / collect"], ["pickup", "Pickup / collection"], ["inspection", "Inspection / stock count"], ["meeting", "Meeting"], ["delivery", "Delivery at site"], ["other", "Other"]];
  var CHECKS = {
    survey: [["goods", "Type of goods", "text"], ["cbm", "Estimated volume (CBM)", "num"], ["pallets", "Estimated pallets", "num"], ["access", "Truck access", "Good|Limited – small truck only|No truck access"],
      ["dock", "Loading dock at site", "Yes|No"], ["floor", "Floor / stairs", "Ground floor|Upper floor with lift|Upper floor, stairs only"], ["parking", "Parking for the truck", "Yes|Street only|No"],
      ["packing", "Packing materials needed", "text"], ["special", "Special items (fragile, heavy, dangerous goods – paint, chemicals, gas, batteries)", "text"], ["labour", "Labour needed (people)", "num"], ["days", "Days needed for the job", "num"]],
    pickup: [["ready", "Goods ready", "Yes|Partly|No"], ["qty", "Pieces / pallets collected", "num"], ["cbm", "Volume (CBM)", "num"], ["cond", "Condition", "Good|Some damage|Damaged"], ["seal", "Truck / seal no.", "text"]],
    inspection: [["counted", "Counted quantity", "num"], ["match", "Matches the records", "Yes|No – difference noted"], ["cond", "Condition", "Good|Some damage|Damaged"], ["clean", "Storage area clean and safe", "Yes|No"]],
    meeting: [["attend", "Who attended", "text"], ["agreed", "What was agreed", "text"], ["next", "Next step", "text"]],
    delivery: [["qty", "Pieces delivered", "num"], ["cond", "Condition on delivery", "Good|Some damage|Damaged"], ["recv", "Received by", "text"]],
    other: [["result", "Result", "text"]]
  };
  var MAX_VPH = 8;
  function isVisit(o) { return o && o.type === "visit"; }
  function purposeName(k) { var p = PURPOSES.filter(function (x) { return x[0] === k; })[0]; return p ? p[1] : "Site visit"; }
  function checksOf(o) { return CHECKS[o.purpose] || CHECKS.other; }
  /** lat / lng from a Google Maps link ("…/@29.33,47.95,15z", "?q=29.33,47.95") or typed "29.33, 47.95" */
  function parseLL(t) {
    var m = /@(-?\d{1,3}\.\d+),\s*(-?\d{1,3}\.\d+)/.exec(t || "") || /[?&](?:q|query|ll|destination)=(-?\d{1,3}\.\d+),\s*(-?\d{1,3}\.\d+)/.exec(t || "") || /^\s*(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/.exec(t || "");
    return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
  }
  function distM(a, b) {
    var R0 = 6371000, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r;
    var h = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
    return Math.round(2 * R0 * Math.asin(Math.sqrt(h)));
  }
  function km(m) { return m >= 1000 ? (m / 1000).toFixed(1) + " km" : m + " m"; }
  function navUrl(o) {
    if (o.lat !== undefined && o.lat !== "" && o.lat !== null) return "https://www.google.com/maps/search/?api=1&query=" + o.lat + "," + o.lng;
    if (o.mapLink && /^https?:\/\//.test(o.mapLink)) return o.mapLink;
    return o.siteAddress ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(o.siteAddress) : "";
  }
  function gpsText(o) {
    if (!o.arriveLoc) return o.arrivedAt ? "no GPS" : "";
    if (o.arriveDist === undefined || o.arriveDist === null || o.arriveDist === "") return "GPS saved (no site pin to compare)";
    return o.arriveDist <= 300 ? "✓ at the site (" + km(o.arriveDist) + ")" : "⚠ " + km(o.arriveDist) + " from the site pin";
  }
  function digits(p) { var d = String(p || "").replace(/[^\d]/g, ""); if (d.length === 8) d = "965" + d; return d; }
  var STEPS = [["scheduled", "Scheduled", "muted"], ["arrived", "Truck arrived", "info"], ["working", "Working", "warn"], ["done", "Done", "good"], ["cancelled", "Cancelled", "bad"]];

  function e(s) { return A.esc(s); }
  function user() { return A.st.user || {}; }
  function db() { return A.S.db(); }
  function now() { return Date.now(); }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  // 7.16.5 (owner): only supervisors, managers and admins (CEO / owner) add or change operations; every active staff member sees them
  function canBook() { return A.isOffice(); }
  function canSee() { var u = user(); return !!u.uid && u.active !== false && !u.pending; }
  function canFiles() { return A.isOffice() || A.hasWh(); }
  function find(id) { return O.list.filter(function (o) { return o.id === id; })[0] || null; }
  function onTeam(o) { return (o.team || []).indexOf(user().uid) >= 0; }
  // 7.16.25 (owner): everyone watches the schedule; only supervisors and above, or people with the People tick "🗓️ Updates the schedule"
  // (users.schedop), mark truck arrived / start / finish
  // 7.16.27 (owner): only the responsible person ⭐, the person who booked it, EZ Management, or people ticked "🗓️ Updates the schedule"
  // 8.7.30 (owner: "only the responsible person opens and works on it, all others only monitor"): ONLY the responsible person ⭐ (leadUid);
  // an order without a responsible person: the person who booked it. Booker, owner and schedop people now only watch (office may still edit / cancel).
  // 8.9.219 (owner: "follow the customer portal way"): goods IN / OUT booked in the app have a `flow`: the supervisor of that warehouse gives the
  // team, the team makes the goods note, cross-check, a manager's final approval, signature. The server (custdesk, ops "s_…") does every step.
  var FL = { "new": ["Needs a team", "bad"], assigned: ["Team given", "on"], picked: ["To cross-check", "warn"], fix: ["Team corrects", "bad"], checked: ["Final approval", "warn"], approved: ["Release + sign", "warn"], released: ["Finished", "ok"] };
  function cu(o) { return Object.assign({}, o, { wh: o.warehouse, whName: whName(o.warehouse) }); }
  function co() { return window.EZCustOrders || {}; }
  function mgr() { return A.canApprove() || isOwnerNow(); }
  function handles(o) { return !!co().handles && co().handles(cu(o)); }
  function mineSup(o) { return !!co().mineSup && co().mineSup(cu(o)); }
  function inTeam(o) { return o.leadUid === user().uid || onTeam(o); }
  function fdone(o) { return o.flow ? o.flow === "released" : o.status === "done"; }
  /** this order waits for me now */
  /** offloaded, the truck waits for its supervisor */
  function needTruck(o) { return !!o.workEndAt && canTruck(o) && (mineSup(o) || o.supUid === user().uid); }
  function todo(o) {
    var me = user().uid;
    if (!o.flow || !open(o)) return false;
    if (o.flow === "new") return mineSup(o);
    if (o.flow === "picked") return handles(o) && (mineSup(o) || o.supUid === me) && (o.noteByUid !== me || isOwnerNow());
    if (o.flow === "checked") return mgr() && (o.checkedByUid !== me || isOwnerNow());
    if (o.flow === "assigned") return o.leadUid === me && o.date <= A.today() || needTruck(o);
    return o.flow === "approved" ? handles(o) && (mineSup(o) || o.supUid === me) : o.leadUid === me; // the supervisor releases the truck
  }
  function call(op, d) { return A.S.callFn("custdesk", Object.assign({ op: "s_" + op }, d || {})); }
  /** is the new server part there? O.srv true | false; no connection = not known (undefined) */
  function probe() {
    if (O.srv === true) return Promise.resolve(true);
    return call("ping").then(function (r) { O.srv = !!(r && r.sched); return O.srv; }, function (x) { if (/No connection/.test(x.message || "")) return O.srv; O.srv = false; return false; });
  }
  function canWork(o) { var u = user(); if (o.flow) return o.flow === "assigned" && !o.moveId && !!u.uid && o.leadUid === u.uid; return !!u.uid && (o.leadUid ? o.leadUid === u.uid : o.createdByUid === u.uid); }
  function viewOnly(o) {
    return '<div class="banner">👁 View only (monitoring) – only ' + (o && o.leadUid ? "⭐ " + e(o.leadName || "the responsible person") + " (responsible)" :
      e((o && o.createdBy) || "the person who booked it")) + " starts and finishes this job.</div>";
  }
  // 8.9.220 (owner): the offloading / loading time, and the goods temperature for food and frozen goods (optional)
  var GK = [["general", "📦 General goods"], ["food", "🍚 Food"], ["frozen", "❄ Frozen"]];
  function goodsK(o) { return o.goods || (o.temp === "frozen" ? "frozen" : o.temp === "chilled" ? "food" : ""); }
  function cold(o) { var g = goodsK(o); return !isVisit(o) && (g === "food" || g === "frozen"); }
  function hasT(o) { return typeof o.goodsTemp === "number"; }
  function tTxt(n) { return (n < 0 ? "−" : n > 0 ? "+" : "") + Math.abs(n) + " °C"; }
  function workN(o) { return o.type === "out" ? "Loading" : "Offloading"; }
  /** owner: they tap when the offloading / loading is finished; the inventory may go on after that. Not tapped = until the goods note */
  function workEnd(o) { return o.workEndAt || o.doneAt || 0; }
  function workMin(o) { return !isVisit(o) && o.startedAt && workEnd(o) >= o.startedAt ? Math.round((workEnd(o) - o.startedAt) / 6e4) : null; }
  /** when the truck really left: Goods IN = released after the offloading, dispatch = the receiver signed */
  function gateOut(o) { return isVisit(o) ? o.doneAt : o.truckOutAt || o.relAt || (o.flow ? 0 : o.doneAt) || 0; }
  function workTxt(o) { var m = workMin(o); return m !== null ? dur(m).trim() + " (" + hhmm(o.startedAt) + " – " + hhmm(workEnd(o)) + ")" + (o.workEndAt ? "" : " · until the goods note") : o.startedAt && !o.doneAt ? "Started " + hhmm(o.startedAt) + " · not finished yet" : ""; }
  /** start = also start the offloading / loading with it */
  function tempSheet(o, start) {
    var w = workN(o).toLowerCase();
    A.sheet('<h2 style="margin:0">🌡 Goods temperature</h2><p class="sub">' + e([o.customerName, goodsK(o) === "frozen" ? "❄ Frozen" : "🍚 Food", o.no].filter(Boolean).join(" · ")) + '</p><div class="stack"><div class="field"><label for="f-gt">Temperature °C (optional)</label>' +
      '<div class="row" style="flex-wrap:nowrap"><button type="button" class="btn" id="gt-s" style="font-size:22px;min-width:64px" aria-label="Plus or minus">' + (hasT(o) ? (o.goodsTemp < 0 ? "−" : "+") : goodsK(o) === "frozen" ? "−" : "+") + '</button><input id="f-gt" type="text" inputmode="decimal" autocomplete="off" placeholder="' + (goodsK(o) === "frozen" ? "18" : "20") + '" value="' + (hasT(o) ? Math.abs(o.goodsTemp) : "") + '"></div></div>' +
      '<div class="banner bad" id="gt-m" hidden></div><button class="btn primary big block" id="gt-go">' + (start ? "▶ Start " + w : "Save") + "</button></div>", function (c, close) {
      var s = c.querySelector("#gt-s"), f = c.querySelector("#f-gt"), m = c.querySelector("#gt-m"), sure = "";
      s.onclick = function () { s.textContent = s.textContent === "−" ? "+" : "−"; };
      c.querySelector("#gt-go").onclick = function () {
        var b = this, raw = f.value.trim().replace(",", ".").replace(/[−–]/g, "-"), n = null;
        if (raw) {
          if (!/^-?\d{1,2}(\.\d{1,2})?$/.test(raw) || Math.abs(Number(raw)) > 60) { m.hidden = false; m.textContent = "Type the temperature as a number, for example 18 or 4.5."; return; }
          n = raw.charAt(0) === "-" ? Number(raw) : s.textContent === "−" ? -Number(raw) : Number(raw);
          if (n === 0) n = 0;
          if (goodsK(o) === "frozen" && n > 0 && sure !== String(n)) { sure = String(n); m.hidden = false; m.textContent = "Frozen goods at " + tTxt(n) + "? Check plus or minus. If it is right, tap again."; return; }
        }
        var u = user(), x = n === null ? { goodsTemp: null, goodsTempAt: null, goodsTempBy: "" } : { goodsTemp: n, goodsTempAt: now(), goodsTempBy: u.name };
        var cur = find(o.id) || o; b.disabled = true;
        var save = start ? setStatus(cur, "working", n === null ? "" : "🌡 " + tTxt(n), n === null ? null : x).catch(function (er) {
          // the server update is not run yet: the start time must not be lost
          if (n === null || !/permission/i.test((er && er.code) + " " + (er && er.message))) throw er;
          return setStatus(cur, "working").then(function () { return "old"; });
        }) : db().collection("schedorders").doc(o.id).update(Object.assign(x, { updatedAt: now(), history: (cur.history || []).concat([{ what: n === null ? "🌡 Goods temperature removed" : "🌡 Goods temperature " + tTxt(n), by: u.name, at: now(), note: "" }]) }));
        save.then(function (r) { close(); A.toast(r === "old" ? workN(o) + " started. The temperature was not saved – EZ-server-update.bat must be run once." : start ? workN(o) + " started" : "Saved"); }, function (er) { b.disabled = false; m.hidden = false; m.textContent = A.S.friendly(er).message; });
      };
    });
  }
  /** the team: offloading / loading finished, the time stops. The truck is released by the supervisor or above (owner) */
  function finSheet(o) {
    var out = o.type === "out", w = workN(o);
    A.sheet('<h2 style="margin:0">✅ ' + w + ' finished</h2><p class="sub">' + e([o.customerName, o.no].filter(Boolean).join(" · ")) + '</p><div class="stack"><div class="banner info">⏱ ' + w + " started " + hhmm(o.startedAt) + ". The time stops when you tap the button. " + (out ? "The truck leaves only after the final approval, when the supervisor releases it." : "The supervisor releases the truck. You can go on with the inventory.") + '</div><div class="banner bad" id="fin-m" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn good" id="fin-go">✅ ' + w + " finished</button></div></div>", function (c, close) {
      c.querySelector("#fin-go").onclick = function () {
        var b = this, m = c.querySelector("#fin-m"), cur = find(o.id) || o, u = user(), t = now();
        b.disabled = true;
        db().collection("schedorders").doc(o.id).update({ workEndAt: t, workEndBy: u.name, updatedAt: t, history: (cur.history || []).concat([{ what: w + " finished", by: u.name, at: t, note: "" }]) }).then(function () {
          close(); A.toast(w + " finished");
          var to = (cur.supUid ? [cur.supUid] : co().supIds ? co().supIds(cur.warehouse) : []).filter(function (x) { return x && x !== u.uid; });
          if (!out && !cur.truckOutAt && to.length && A.ping) A.ping(to, { title: "🚚 Release the truck: " + (cur.customerName || ""), body: [cur.no, whName(cur.warehouse), "offloading finished " + hhmm(t) + " by " + u.name].join(" · "), href: "#/sched/o/" + cur.id });
        }, function (er) {
          b.disabled = false; m.hidden = false;
          m.textContent = /permission/i.test((er && er.code) + " " + (er && er.message)) ? "Not saved. Either the job changed, or EZ-server-update.bat is not run yet." : A.S.friendly(er).message;
        });
      };
    });
  }
  /** Goods IN: supervisor of that warehouse or above lets the truck go after the offloading (a dispatch truck goes at the end, with the signature) */
  function canTruck(o) {
    return o.type === "in" && !!o.startedAt && !o.truckOutAt && open(o) && handles(o) && (o.flow ? (o.flow === "assigned" && o.status === "working") || ["picked", "fix", "checked"].indexOf(o.flow) >= 0 : !!o.custOrderId && o.status === "working");
  }
  function truckSheet(o) {
    var dr = (o.containers || [])[0] || {};
    A.sheet('<h2 style="margin:0">🚚 Release the truck</h2><p class="sub">' + e([o.customerName, o.no].filter(Boolean).join(" · ")) + '</p><div class="stack"><div class="banner info">' + (workEnd(o) ? "⏱ Offloading " + e(workTxt(o)) : "⏱ Offloading started " + hhmm(o.startedAt) + ". Its time stops now.") + "<br>The truck can go. The inventory can go on after that.</div>" +
      A.field("fin-nm", "Name of the driver (optional)", "text", dr.driver || "", 'maxlength="80"') + '<div class="field"><label>Driver signs (optional)</label><div class="sig" id="fin-sig"><canvas></canvas><div class="base"></div><div class="ph">Sign here with your finger</div></div><button type="button" class="link" id="fin-clr">Clear</button></div>' +
      '<div class="banner bad co-msg" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn good" id="fin-go">🚚 Release the truck</button></div></div>', function (c, close) {
      var pad = A.signaturePad(c.querySelector("#fin-sig")), m = c.querySelector(".co-msg");
      c.querySelector("#fin-clr").onclick = function () { pad.clear(); };
      c.querySelector("#fin-go").onclick = function () {
        var nm = c.querySelector("#f-fin-nm").value.trim(), sg = pad.isEmpty() ? "" : pad.toDataURL();
        if (sg && !nm) { m.hidden = false; m.textContent = "Write the name of the driver who signed."; return; }
        run(this, "truck", { id: o.id, name: nm, sig: sg }, "🚚 Truck released", close);
      };
    });
  }
  function whList() { return A.tcfg().warehouses; }
  function whName(id) { var w = whList().filter(function (x) { return x.id === id; })[0]; return w ? w.name : ""; }
  function step(s) { return STEPS.filter(function (x) { return x[0] === s; })[0] || STEPS[0]; }
  /** the same names as the customer portal tracking, but ours starts with the truck (8.9.220); -1 = the truck is not here yet, 2 = waiting for the check / approval (never shown as Ready), 3 = Ready.
   * The inventory is done by the team while offloading / loading, so it is not a step (owner). */
  function trk(o) { return ["Truck arrived", o.type === "out" ? "Loading" : "Offloading", "Ready", o.type === "out" ? "Dispatched" : "Received"]; }
  function trkAt(o) { return { picked: 2, fix: 2, checked: 2, approved: 3, released: 4 }[o.flow] || (o.status === "scheduled" ? -1 : o.status === "arrived" ? 0 : o.workEndAt ? 2 : 1); }
  function stText(o) { return o.flow && o.status !== "cancelled" ? (o.flow === "assigned" && o.status === "working" && o.workEndAt ? (o.type === "out" ? "Loaded" : "Offloaded") : { picked: "Waiting for check", fix: "To correct", checked: "Waiting for approval", approved: "Ready", released: trk(o)[3] }[o.flow] || trk(o)[trkAt(o)] || "Scheduled") : step(o.status)[1]; }
  function badge(o) { if (o.flow && o.status !== "cancelled") return '<span class="po-st ' + (FL[o.flow] || ["", ""])[1] + '">' + e(stText(o)) + "</span>"; var s = step(o.status); return '<span class="status ' + s[2] + '">' + e(s[1]) + "</span>"; }
  function typeChip(o) { return isVisit(o) ? '<span class="status sch-vchip">📍 VISIT</span>' : o.type === "out" ? '<span class="status mv-chip out">▲ OUT</span>' : '<span class="status mv-chip in">▼ IN</span>'; }
  function hhmm(ms) { var d = new Date(ms); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
  function addDays(ds, n) { var d = new Date(ds + "T12:00:00"); d.setDate(d.getDate() + n); return A.dateOf(d.getTime()); }
  function open(o) { return o.status !== "cancelled" && !fdone(o); }
  function late(o) { return open(o) && (o.date < A.today() || (o.date === A.today() && o.time && o.status === "scheduled" && o.time < hhmm(now()) && false)); }
  function customers() { return window.EZWh && window.EZWh.customers ? window.EZWh.customers() : []; }
  function jobsOf(cid) { return window.EZWh && window.EZWh.jobs ? window.EZWh.jobs().filter(function (j) { return j.customerId === cid && j.jobStatus !== "completed" && j.jobStatus !== "cancelled"; }) : []; }
  function sortO(l) { return l.slice().sort(function (a, b) { return (a.date + (a.time || "99")).localeCompare(b.date + (b.time || "99")); }); }
  function totals(items) {
    return items.reduce(function (t, it) { t.qty += Number(it.qty) || 0; t.cbm += Number(it.cbm) || 0; t.weight += Number(it.weight) || 0; return t; }, { qty: 0, cbm: 0, weight: 0 });
  }
  function lineCbm(it) {
    var l = Number(it.l) || 0, w = Number(it.w) || 0, h = Number(it.h) || 0, q = Number(it.qty) || 0;
    return l && w && h ? Math.round(l * w * h / 1e6 * q * 1000 + 1e-6) / 1000 : Number(it.cbm) || 0;
  }
  function who(o, max, bare) {
    var a = o.team || [], n = o.teamNames || [], k = max || 6;
    if (!a.length) return "";
    return '<span class="t-bwho">' + (bare ? "" : '<span class="t-for">Team</span>') + a.slice(0, k).map(function (uid, i) {
      return '<em class="t-bp' + (uid === o.leadUid ? " lead" : "") + '">' + (A.avatar ? A.avatar({ uid: uid, name: n[i] }, "i", ' style="width:22px;height:22px;font-size:9.5px;font-style:normal"') : "") + e(n[i] || "") + (uid === o.leadUid ? " ⭐" : "") + "</em>";
    }).join("") + (a.length > k ? '<em class="t-bp">+' + (a.length - k) + "</em>" : "") + "</span>";
  }
  // ---- logistics standards (dock appointments as large 3PLs such as DHL run them): slot, gate in / out, on time, turnaround, variance
  var GRACE = 30; // minutes early / late still counted "on time"
  function mins(t) { var m = /^(\d\d):(\d\d)/.exec(t || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
  function slotMs(o) { var m = mins(o.time); if (m === null) return null; var d = new Date(o.date + "T00:00:00"); return d.getTime() + m * 6e4; }
  /** minutes the truck came after (+) or before (−) the booked time; null when there is no time or it has not arrived */
  function delay(o) { var s0 = slotMs(o); return s0 && o.arrivedAt ? Math.round((o.arrivedAt - s0) / 6e4) : null; }
  function onTime(o) { var d = delay(o); return d === null ? null : Math.abs(d) <= GRACE || d < 0; }
  function turnaround(o) { var g = gateOut(o); return o.arrivedAt && g >= o.arrivedAt ? Math.round((g - o.arrivedAt) / 6e4) : null; }
  function dur(m) { if (m === null || m === undefined) return ""; var a = Math.abs(m); return (a >= 60 ? Math.floor(a / 60) + " h " : "") + (a % 60) + " min"; }
  function delayText(o) { var d = delay(o); if (d === null) return ""; return Math.abs(d) <= GRACE ? "on time" + (d ? " (" + (d > 0 ? "+" : "−") + Math.abs(d) + " min)" : "") : d < 0 ? dur(d) + " early" : dur(d) + " late"; }
  function flags(o) {
    var f = [];
    if (o.priority === "high") f.push('<span class="sch-flag pri">⚡ Priority</span>');
    if (o.temp && o.temp !== "ambient") f.push('<span class="sch-flag cold">❄ ' + e(o.temp === "frozen" ? "Frozen" : "Chilled") + (o.tempC !== undefined && o.tempC !== "" ? " " + e(o.tempC) + "°C" : "") + "</span>");
    if (goodsK(o) === "food") f.push('<span class="sch-flag cold">🍚 Food</span>');
    if (hasT(o)) f.push('<span class="sch-flag cold">🌡 ' + tTxt(o.goodsTemp) + "</span>");
    if (o.dg) f.push('<span class="sch-flag dg">☢ Dangerous goods' + (o.dgClass ? " class " + e(o.dgClass) : "") + "</span>");
    if (o.fragile) f.push('<span class="sch-flag frag">🍷 Fragile</span>');
    if (o.postponedFrom && o.status !== "cancelled") f.push('<span class="sch-flag pp">⏩ Postponed ' + e(A.fmtDate(o.postponedFrom)) + " → " + e(A.fmtDate(o.date) + (o.time ? " " + o.time : "")) + (o.postponed > 1 ? " (" + o.postponed + "×)" : "") + "</span>");
    return f.length ? '<span class="sch-flags">' + f.join("") + "</span>" : "";
  }
  /** another open booking at the same warehouse and dock whose slot overlaps this one */
  function clash(d, selfId) {
    var a = mins(d.time); if (a === null || !d.dock) return null;
    var b = a + (Number(d.slotMin) || 60);
    return O.list.filter(function (o) {
      if (o.id === selfId || !open(o) || o.date !== d.date || o.warehouse !== d.warehouse || (o.dock || "").toLowerCase() !== d.dock.toLowerCase()) return false;
      var x = mins(o.time); if (x === null) return false;
      return x < b && a < x + (Number(o.slotMin) || 60);
    })[0] || null;
  }
  /** 8.9.205 (owner: "all work together"): one job = 1 hour per warehouse – a customer's booking or another job of ours on this time */
  function taken(wh, date, time, selfId) {
    var a = mins(time); if (a === null) return null;
    var c = window.EZCustOrders && EZCustOrders.booked(wh, date, time, selfId);
    if (c) return { id: c.id, txt: c.customerName + " already booked " + EZCustOrders.dt(c) };
    var x = O.list.filter(function (o) { var b = mins(o.time); return o.id !== selfId && open(o) && o.type !== "visit" && o.date === date && o.warehouse === wh && b !== null && Math.abs(a - b) < 60; })[0];
    return x ? { id: x.id, txt: (x.customerName || x.no) + " is already booked " + A.fmtDate(x.date) + " · " + x.time } : null;
  }
  function weekKpis(list) {
    var arr = list.filter(function (o) { return onTime(o) !== null; }), ok = arr.filter(function (o) { return onTime(o); }).length;
    var tr = list.map(turnaround).filter(function (x) { return x !== null; });
    return { onTime: arr.length ? Math.round(ok / arr.length * 100) : null, n: arr.length, avgTurn: tr.length ? Math.round(tr.reduce(function (a, b) { return a + b; }, 0) / tr.length) : null };
  }
  function ctrs(o) { return (o.containers || []).map(function (c) { return [c.no, c.size].filter(Boolean).join(" ") || c.truck; }).filter(Boolean); }

  // ------------------------------------------------------------------ list / calendar

  function row(o) {
    var t = o.totals || {};
    if (isVisit(o)) {
      return '<a class="item sch-row sch-vrow' + (late(o) ? " late" : "") + '" href="#/sched/o/' + e(o.id) + '">' +
        '<div class="sch-time"><b>' + e(o.time || "—") + "</b><span>" + e(o.date === A.today() ? "Today" : A.fmtDate(o.date)) + "</span></div>" +
        '<div class="main"><b>' + e(o.customerName || "Customer") + "</b>" + flags(o) + "<span>" + e([purposeName(o.purpose), o.siteAddress, o.contactName].filter(Boolean).join(" · ")) + "</span>" +
        (late(o) ? '<span class="warnline">⏰ was due ' + e(A.fmtDate(o.date)) + "</span>" : "") + (delay(o) !== null ? '<span class="' + (onTime(o) ? "goodline" : "warnline") + '">📍 ' + e(delayText(o)) + (turnaround(o) !== null ? " · on site " + e(dur(turnaround(o))) : "") + "</span>" : "") + who(o, 3) + "</div>" +
        '<div class="side">' + typeChip(o) + badge(o) + "</div></a>";
    }
    return '<a class="item sch-row ' + (o.type === "out" ? "mv-out" : "mv-in") + (late(o) ? " late" : "") + '" href="#/sched/o/' + e(o.id) + '">' +
      '<div class="sch-time"><b>' + e(o.time || "—") + "</b><span>" + e(o.date === A.today() ? "Today" : A.fmtDate(o.date)) + "</span></div>" +
      '<div class="main"><b>' + e(o.customerName || "Customer") + "</b>" + flags(o) +
      "<span>" + e([o.no, whName(o.warehouse) + (o.dock ? " · dock " + o.dock : ""), ctrs(o).length ? ctrs(o).length + " container / truck" + (ctrs(o).length > 1 ? "s" : "") : "",
        t.qty ? t.qty + " pcs" : "", t.cbm ? n3(t.cbm) + " CBM" : ""].filter(Boolean).join(" · ")) + "</span>" +
      (late(o) ? '<span class="warnline">⏰ was due ' + e(A.fmtDate(o.date)) + "</span>" : "") + (delay(o) !== null ? '<span class="' + (onTime(o) ? "goodline" : "warnline") + '">🚚 ' + e(delayText(o)) + (turnaround(o) !== null ? " · turnaround " + e(dur(turnaround(o))) : "") + "</span>" : "") + who(o, 3) + "</div>" +
      '<div class="side">' + typeChip(o) + badge(o) + "</div></a>";
  }

  function viewList() {
    if (!canSee()) return '<div class="card empty"><b>Sign in to see the operations schedule.</b></div>';
    var day = O.day || A.today();
    var pool = O.list.filter(function (o) { return (O.wh === "all" || o.warehouse === O.wh) && (O.f === "all" || o.type === O.f); });
    var h = back("#/more", "More") + '<div class="spread"><h1>Schedule orders</h1>' + (canBook() ? '<a class="btn small primary" href="#/sched/new">+ Schedule order</a>' : "") + "</div>" +
      '<p class="sub">Receiving (IN) and dispatch (OUT) booked ahead: containers, trucks, goods and the team.</p>';
    // week strip
    var start = addDays(day, -((new Date(day + "T12:00:00").getDay() + 1) % 7)); // weeks start on Saturday (Kuwait)
    var days = []; for (var i = 0; i < 7; i++) days.push(addDays(start, i));
    h += '<div class="sch-nav"><button class="btn small" data-sa="wk" data-v="-7" aria-label="Previous week">‹</button><b>' + e(A.fmtDate(days[0])) + " – " + e(A.fmtDate(days[6])) + "</b>" +
      '<button class="btn small" data-sa="wk" data-v="7" aria-label="Next week">›</button><button class="btn small" data-sa="today">Today</button></div>';
    h += '<div class="sch-week">' + days.map(function (d) {
      var l = pool.filter(function (o) { return o.date === d && o.status !== "cancelled"; }), ins = l.filter(function (o) { return o.type === "in"; }).length, outs = l.filter(function (o) { return o.type === "out"; }).length, vis = l.filter(isVisit).length;
      var dt = new Date(d + "T12:00:00");
      return '<button class="sch-day' + (d === day ? " on" : "") + (d === A.today() ? " today" : "") + '" data-sa="day" data-v="' + d + '"><span>' + e(dt.toLocaleDateString(undefined, { weekday: "short" })) + "</span><b>" + dt.getDate() + "</b>" +
        '<i>' + (ins ? '<em class="in">' + ins + "</em>" : "") + (outs ? '<em class="out">' + outs + "</em>" : "") + (vis ? '<em class="vis">' + vis + "</em>" : "") + (l.length ? "" : "·") + "</i></button>";
    }).join("") + "</div>";
    h += '<div class="row" style="gap:8px;margin:10px 0;flex-wrap:wrap"><div class="chips">' + [["all", "All"], ["in", "▼ IN"], ["out", "▲ OUT"], ["visit", "📍 Visits"]].map(function (f) {
      return '<button class="chip' + (O.f === f[0] ? " on" : "") + '" data-sa="f" data-v="' + f[0] + '">' + f[1] + "</button>";
    }).join("") + '</div><select data-sa-wh="1" aria-label="Warehouse"><option value="all">All warehouses</option>' + whList().map(function (w) {
      return '<option value="' + e(w.id) + '"' + (O.wh === w.id ? " selected" : "") + ">" + e(w.name) + "</option>";
    }).join("") + "</select></div>";
    var ofDay = sortO(pool.filter(function (o) { return o.date === day; }));
    var lateL = sortO(pool.filter(function (o) { return late(o) && o.date !== day; }));
    var tt = totals(ofDay.filter(function (o) { return o.status !== "cancelled"; }).map(function (o) { return o.totals || {}; }));
    var nv = ofDay.filter(function (o) { return isVisit(o) && o.status !== "cancelled"; }).length;
    h += '<div class="kpis">' + A.kpi("Booked", ofDay.filter(function (o) { return o.status !== "cancelled"; }).length, "", e(A.fmtDate(day)) + (nv ? " · " + nv + " visit" + (nv > 1 ? "s" : "") : "")) +
      A.kpi("IN", ofDay.filter(function (o) { return o.type === "in" && o.status !== "cancelled"; }).length, "", "") +
      A.kpi("OUT", ofDay.filter(function (o) { return o.type === "out" && o.status !== "cancelled"; }).length, "", "") +
      A.kpi("Expected", n3(tt.cbm), "CBM", tt.qty + " pcs") + "</div>";
    var wk = weekKpis(pool.filter(function (o) { return o.date >= days[0] && o.date <= days[6]; }));
    h += '<div class="kpis sch-kpis">' + A.kpi("On time (week)", wk.onTime === null ? "—" : wk.onTime + "%", "", wk.n ? wk.n + " arrivals · ±" + GRACE + " min" : "no arrivals yet", wk.onTime !== null && wk.onTime < 80) +
      A.kpi("Avg turnaround", wk.avgTurn === null ? "—" : dur(wk.avgTurn), "", "truck arrived → done") + "</div>";
    h += '<div class="section-title"><h2>' + e(day === A.today() ? "Today" : A.fmtDate(day)) + "</h2></div>" +
      (ofDay.length ? '<div class="card flush list">' + ofDay.map(row).join("") + "</div>" : '<div class="card empty"><b>' + (O.loaded ? "Nothing booked" : "Loading…") + "</b>" + (O.loaded && canBook() ? "Tap + Schedule order to book one." : "") + "</div>");
    if (lateL.length) h += '<div class="section-title"><h2>⏰ Not finished from earlier days</h2></div><div class="card flush list">' + lateL.map(row).join("") + "</div>";
    var next = sortO(pool.filter(function (o) { return o.date > days[6] && open(o); })).slice(0, 10);
    if (next.length) h += '<div class="section-title"><h2>Coming later</h2></div><div class="card flush list">' + next.map(row).join("") + "</div>";
    h += '<div class="btn-row" style="margin-top:14px">' + (A.canShare() ? '<button class="btn" data-sa="pdf-share">Share week on WhatsApp</button>' : "") +
      '<button class="btn" data-sa="pdf">Week PDF</button><button class="btn" data-sa="xlsx">Excel</button></div>';
    O.week = days;
    return h;
  }


  // ------------------------------------------------------------------ operations schedule (dashboard header / staff home)

  function dayLabel(ds) {
    var td = A.today();
    if (ds === td) return "Today";
    if (ds === addDays(td, 1)) return "Tomorrow";
    return new Date(ds + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  }
  function opKind(o) {
    if (isVisit(o)) return { cls: "vis", t: o.purpose === "survey" ? "📋 SURVEY" : "📍 " + String(purposeName(o.purpose)).toUpperCase() };
    return o.type === "out" ? { cls: "out", t: "▲ DELIVERY OUT" } : { cls: "in", t: "▼ RECEIVING IN" };
  }
  // 7.16.27 (owner): the responsible person and the team on every row of the schedule card
  function whoLine(o) {
    var names = o.teamNames || [], ids = o.team || [], others = [];
    ids.forEach(function (id, i) { if (id !== o.leadUid && names[i]) others.push((id === o.packUid ? "📦 " : "") + names[i]); });
    if (o.flow === "new" && open(o)) return '<small class="ops-sch-who">⏳ Waiting for the ' + e(whName(o.warehouse)) + " supervisor to give a team</small>";
    if (!o.leadName && !others.length) return "";
    var t = others.slice(0, 3).join(", ") + (others.length > 3 ? " +" + (others.length - 3) : "");
    return '<small class="ops-sch-who">' + (o.leadName ? "⭐ " + e(o.leadName) : "") + (o.leadName && t ? " · " : "") + (t ? "👥 " + e(t) : "") + "</small>";
  }
  function hero() {
    var td = A.today(), max = 6;
    var l = sortO(O.list.filter(function (o) { return o.status !== "cancelled" && (open(o) ? o.date >= addDays(td, -7) : o.date === td); }));
    if (!O.loaded) return '<div class="ops-sch-empty">Loading…</div>';
    // 7.16.8 (owner): admins and above put the Google Sheet link here; supervisors / managers open the full schedule from it
    var add = sheetBox();
    if (!l.length) return '<div class="ops-sch-empty">No operations booked in the app' + (O.sheet.url && sheetSee() ? " – open the schedule sheet below." : ".") + "</div>" + add + '<div class="ops-sch-foot"><a href="#/sched">Full schedule →</a></div>';
    var last = "", h = '<div class="ops-sch">';
    l.slice(0, max).forEach(function (o) {
      var d = o.date < td ? "Not finished" : dayLabel(o.date);
      if (d !== last) { h += '<div class="ops-sch-day">' + e(d) + "</div>"; last = d; }
      var k = opKind(o), place = isVisit(o) ? (o.siteAddress || "") : whName(o.warehouse);
      h += '<a class="ops-sch-row ' + k.cls + (open(o) ? "" : " done") + '" href="#/sched/o/' + e(o.id) + '"><span class="ops-sch-time">' + e(o.time || "--:--") + "</span>" +
        '<span class="ops-sch-main"><span class="ops-sch-kind">' + e(k.t) + "</span><b>" + e(o.customerName || o.custName || "Customer") + "</b>" +
        '<small>' + e([o.postponedFrom && open(o) ? "⏩ postponed " + A.fmtDate(o.postponedFrom) + " → " + A.fmtDate(o.date) : "", place, (o.totals || {}).qty ? o.totals.qty + " pcs" : "", ctrs(o).length ? ctrs(o).length + " container" + (ctrs(o).length > 1 ? "s" : "") : ""].filter(Boolean).join(" · ")) + "</small>" + whoLine(o) + "</span>" +
        '<span class="ops-sch-st">' + e(stText(o)) + "</span></a>";
    });
    return h + "</div>" + add + '<div class="ops-sch-foot"><a href="#/sched">' + (l.length > max ? "+ " + (l.length - max) + " more · " : "") + "Full schedule →</a></div>";
  }

  // owner first (7.16.8): only EZ Management sets the link; the button shows to EZ Management only until EZ Management picks "Supervisors, managers and admins"
  function isOwnerNow() { return !!(A.canPeople && A.canPeople()); }
  // 7.16.12: EZ Management, or an admin EZ Management ticked on People ("📊 Changes the schedule sheet link", users.sheet)
  function sheetEdit() { return isOwnerNow() || (A.isAdmin() && (user() || {}).sheet === true); }
  function sheetSee() { return sheetEdit() || ((O.sheet.who === "office" || O.sheet.who === "all") && A.isOffice()) || (O.sheet.who === "all" && canSee()); }
  // 7.16.9: staff (not office) get the read-only view of the sheet (Google's /preview page); editing stays with supervisors / managers / admins
  function sheetView() { return !isOwnerNow() && !A.isOffice(); }
  function previewUrl(u) { var m = /^(https:\/\/docs\.google\.com\/spreadsheets\/d\/[^\/?#]+)/.exec(u || ""); return m ? m[1] + "/preview" : u; }
  function sheetBox() {
    var url = O.sheet.url || "", h = "";
    if (url && sheetSee()) h += '<a class="ops-sheet" href="' + e(sheetView() ? previewUrl(url) : url) + '" target="_blank" rel="noopener"><span class="ops-sheet-i">📊</span><span><b>' + e(O.sheet.name || "Schedule sheet") + "</b><small>" + (sheetView() ? "View the full schedule (read only)" : "Open in Google Sheets · full schedule details") + "</small></span><i>↗</i></a>";
    if (sheetEdit()) h += '<button type="button" class="ops-sheet-set" data-ssheet="1">' + (url ? "✏️ Change sheet link · " + (O.sheet.who === "all" ? "everyone sees it, office edits" : O.sheet.who === "office" ? "seen by supervisors, managers, admins" : "only EZ Management and sheet editors see it") : "🔗 Add Google Sheet link") + "</button>";
    return h;
  }
  function editSheet() {
    var cur = O.sheet || {};
    A.sheet('<h2 style="margin:0 0 4px">Schedule sheet (Google Sheets)</h2><p class="sub">Paste the link of the Google Sheet with the operations schedule. Choose who sees the button below. In Google Sheets → Share, give them access (or “Anyone with the link”).</p>' +
      '<form id="ss-form" class="stack">' + A.field("ssname", "Name on the button", "text", cur.name || "Schedule sheet", 'maxlength="40"') +
      A.field("ssurl", "Google Sheet link", "url", cur.url || "", 'placeholder="https://docs.google.com/spreadsheets/d/…" inputmode="url"') +
      '<div class="field"><label>Who sees the button</label><label class="check"><input type="radio" name="sswho" value="owner"' + (cur.who === "office" || cur.who === "all" ? "" : " checked") + '><span>' + (isOwnerNow() ? "Only me (check it first)" : "Only EZ Management and sheet editors (check it first)") + '</span></label>' +
      '<label class="check"><input type="radio" name="sswho" value="office"' + (cur.who === "office" ? " checked" : "") + "><span>Supervisors, managers and admins</span></label>" +
      '<label class="check"><input type="radio" name="sswho" value="all"' + (cur.who === "all" ? " checked" : "") + "><span>Everyone – supervisors, managers and admins work on it, other staff only view it</span></label></div>" +
      '<p class="msg error" id="ss-msg" hidden></p><div class="btn-row"><button class="btn primary" type="submit">Save link</button>' +
      (cur.url ? '<button class="btn danger" type="button" id="ss-del">Remove link</button>' : "") + '<button class="btn" type="button" data-close>Cancel</button></div></form>', function (box, close) {
      var f = box.querySelector("#ss-form"), msg = box.querySelector("#ss-msg"), u = user();
      function put(d) { return db().collection("settings").doc("schedsheet").set(d).then(function () { close(); A.toast(d.url ? "Schedule sheet saved" : "Link removed"); }).catch(function (x) { msg.hidden = false; msg.textContent = A.S.friendly(x).message; }); }
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var url = f.ssurl.value.trim(), name = f.ssname.value.trim() || "Schedule sheet";
        if (!/^https:\/\/(docs\.google\.com|drive\.google\.com|sheets\.google\.com)\//i.test(url)) { msg.hidden = false; msg.textContent = "Paste a Google Sheets link (starts with https://docs.google.com/…)."; return; }
        put({ url: url, name: name, who: ["office", "all"].indexOf((f.querySelector('[name="sswho"]:checked') || {}).value) >= 0 ? f.querySelector('[name="sswho"]:checked').value : "owner", by: u.name || "", byUid: u.uid, at: Date.now() });
      });
      var del = box.querySelector("#ss-del");
      if (del) del.addEventListener("click", function () { put({ url: "", name: "", who: "owner", by: u.name || "", byUid: u.uid, at: Date.now() }); });
    });
  }
  document.addEventListener("click", function (ev) { if (ev.target.closest("[data-ssheet]") && A && sheetEdit()) editSheet(); });

  // ------------------------------------------------------------------ one order

  function viewOrder(id) {
    var o = find(id);
    if (!o) return back("#/sched", "Schedule") + '<div class="card empty"><b>' + (O.loaded ? "Order not found" : "Loading…") + "</b></div>";
    if (isVisit(o)) return viewVisit(o);
    var t = o.totals || {}, kv = function (k, v, html) { return "<div><span>" + e(k) + "</span><b>" + (html ? v : e(v || "—")) + "</b></div>"; };
    var h = back("#/sched", "Schedule") + '<div class="spread"><h1>' + e(o.customerName || "Order") + "</h1>" + (o.flow ? badge(o) : typeChip(o)) + "</div>" +
      '<p class="sub" style="margin-top:-4px">' + e(o.no || "") + " · " + (o.type === "out" ? "Dispatch (goods OUT)" : "Receiving (goods IN)") + "</p>" + flags(o);
    // progress
    var idx = ["scheduled", "arrived", "working", "done"].indexOf(o.status);
    if (o.flow && o.status !== "cancelled") h += flowTop(o);
    else h += o.status === "cancelled" ? '<div class="banner bad">Cancelled' + (o.cancelNote ? ": " + e(o.cancelNote) : "") + "</div>" :
      '<div class="sch-steps">' + STEPS.slice(0, 4).map(function (s, i) {
        var at = { arrived: o.arrivedAt, working: o.startedAt, done: o.doneAt }[s[0]];
        return '<div class="' + (i < idx || o.status === "done" ? "done" : i === idx ? "on" : "") + '"><i>' + (i < idx || o.status === "done" ? "✓" : i + 1) + "</i><span>" + e(s[1]) + (at ? "<small>" + hhmm(at) + "</small>" : "") + "</span></div>";
      }).join("") + "</div>";
    if (o.custOrderId) h += '<a class="banner info" style="display:block;text-decoration:none" href="#/co/o/' + e(o.custOrderId) + '">🛒 Customer order <b>' + e(o.custOrderNo || "") + "</b> – after the goods note the supervisor cross-checks and a manager approves. The goods leave only after that. →</a>";
    // actions for the team on the day
    var acts = [];
    if (open(o) && canWork(o)) {
      if (o.status === "scheduled") acts.push('<button class="btn primary block big" data-sa="st" data-v="arrived" data-id="' + e(o.id) + '">🚚 Truck arrived</button>');
      // 8.9.220 the time counts from here, so with the new steps the goods note comes only after Start
      var stp = !!(o.flow || o.custOrderId);
      if (o.status === "arrived" || (o.status === "scheduled" && !stp)) acts.push('<button class="btn' + (o.status === "arrived" ? " primary block big" : " block") + '" data-sa="st" data-v="working" data-id="' + e(o.id) + '">▶ Start ' + (isVisit(o) ? "working" : workN(o).toLowerCase()) + "</button>");
      if (!isVisit(o) && o.status === "working" && o.startedAt && !o.workEndAt) acts.push('<button class="btn primary block big" data-sa="fin" data-id="' + e(o.id) + '">' + "✅ " + workN(o) + " finished</button>");
      if (cold(o) && o.status === "working") acts.push('<button class="btn block" data-sa="gtemp" data-id="' + e(o.id) + '">🌡 ' + (hasT(o) ? "Goods temperature " + tTxt(o.goodsTemp) + " · change" : "Add goods temperature (optional)") + "</button>");
      if (A.hasWh() && (!stp || o.status === "working")) acts.push('<button class="btn good block big" data-sa="note" data-id="' + e(o.id) + '">📋 Inventory: make the Goods ' + (o.type === "out" ? "OUT" : "IN") + " note</button>");
      else if (!o.flow) acts.push('<button class="btn good block" data-sa="st" data-v="done" data-id="' + e(o.id) + '">✅ Mark as done</button>');
    }
    // owner: the supervisor or the responsible person says the truck is here
    else if (o.flow === "assigned" && o.status === "scheduled" && handles(o)) acts.push('<button class="btn primary block big" data-sa="st" data-v="arrived" data-id="' + e(o.id) + '">🚚 Truck arrived</button>');
    if (canTruck(o)) acts.push('<button class="btn primary block big" data-sa="truck" data-id="' + e(o.id) + '">🚚 Release the truck</button>');
    if (acts.length) h += '<div class="t-doit">' + acts.join("") + "</div>";
    else if (open(o) && !o.flow) h += viewOnly(o);
    // 8.6.12: customer moved it – Postpone right under the day's buttons (office), not only at the bottom
    if (o.status === "scheduled" && canEdit(o) && !todo(o)) h += '<button class="btn block" style="margin:-4px 0 14px" data-sa="postpone" data-id="' + e(o.id) + '">⏩ Postpone to another day</button>';
    if (o.postponedFrom && open(o)) h += '<div class="banner warn">⏩ Postponed from ' + e(A.fmtDate(o.postponedFrom)) + " to <b>" + e(A.fmtDate(o.date) + (o.time ? " " + o.time : "")) + "</b>" + (o.postponed > 1 ? " (" + o.postponed + " times)" : "") + (o.postponeNote ? " – " + e(o.postponeNote) : "") + (o.postponedBy ? " · by " + e(o.postponedBy) : "") + "</div>";
    // performance: gate in / out, on time, turnaround, expected vs received
    if (o.arrivedAt || o.moveId) {
      var exp = o.totals || {}, act = o.actual || null;
      h += '<div class="card sch-perf"><div class="kv">' +
        kv("Gate in (truck arrived)", o.arrivedAt ? hhmm(o.arrivedAt) + (delayText(o) ? " · " + delayText(o) : "") : "") +
        kv("Gate out (truck left)", gateOut(o) ? hhmm(gateOut(o)) : "") + (o.drvName ? kv("Driver", o.drvName + (o.drvSig ? " · signed ✓" : "")) : "") + kv("Turnaround", turnaround(o) !== null ? dur(turnaround(o)) : "") +
        kv("⏱ " + workN(o) + " time", workTxt(o)) + (hasT(o) ? kv("🌡 Goods temperature", tTxt(o.goodsTemp) + (o.goodsTempBy ? " · " + o.goodsTempBy : "")) : "") +
        (act ? kv(o.type === "out" ? "Expected → dispatched" : "Expected → received", (exp.qty || 0) + " → " + (act.qty || 0) + " pcs" + (act.qty !== exp.qty ? " (" + (act.qty - (exp.qty || 0) > 0 ? "+" : "") + (act.qty - (exp.qty || 0)) + ")" : " ✓") +
          " · " + n3(exp.cbm) + " → " + n3(act.cbm) + " CBM" + (act.dmgQty ? " · ⚠ " + act.dmgQty + " damaged" : "")) : "") + "</div>" +
        (act && (act.qty !== exp.qty) && exp.qty ? '<p class="warnline" style="margin:10px 0 0">⚠ ' + Math.abs(act.qty - exp.qty) + " pcs " + (act.qty < exp.qty ? "short" : "over") + " against the advance notice.</p>" : "") + "</div>";
    }
    if (o.moveId) h += '<a class="banner good banner-link" href="#/wh/m/' + e(o.moveId) + '">✓ Goods ' + (o.type === "out" ? "OUT" : "IN") + " note " + e(o.moveNo || "") + " – open it →</a>";
    h += '<div class="card"><div class="kv">' + kv("When", A.fmtDate(o.date) + (o.time ? " · " + o.time : "")) + kv("Warehouse", whName(o.warehouse)) +
      kv("Slot", (o.time ? o.time + " – " + (function () { var m = mins(o.time) + (Number(o.slotMin) || 60); return ("0" + Math.floor(m / 60 % 24)).slice(-2) + ":" + ("0" + m % 60).slice(-2); })() : "") + (o.dock ? " · dock " + o.dock : "")) +
      kv("Customer", o.customerName) + kv("Job order", o.jobNo) + kv("Kind of goods", goodsK(o) === "food" ? "Food" : goodsK(o) === "frozen" ? "Frozen" : goodsK(o) === "general" ? "General goods" : "") + kv("Handling", [o.handling, o.temp && o.temp !== "ambient" ? (o.temp === "frozen" ? "Frozen" : "Chilled") + (o.tempC !== "" && o.tempC !== undefined ? " " + o.tempC + "°C" : "") : "", o.dg ? "Dangerous goods" + (o.dgClass ? " class " + o.dgClass : "") : "", o.fragile ? "Fragile" : ""].filter(Boolean).join(" · ")) + kv("Customer ref / DO / B/L", o.customerRef) + kv("Booked by", o.createdBy) +
      kv("Team", who(o, 8, true) || "—", true) + (o.packName ? kv("📦 Packing supervisor", o.packName) : "") + (o.supName ? kv("Supervisor", o.supName) : "") + (o.checkedBy ? kv("Cross-checked by", o.checkedBy) : "") + (o.approvedBy ? kv("Approved by", o.approvedBy) : "") + (o.relName ? kv(o.type === "out" ? "Received by" : "Signed by", [o.relName, o.relPhone, o.relId, o.relVehicle].filter(Boolean).join(" · ")) : "") + kv("Equipment", [o.forklifts ? o.forklifts + " forklift" + (o.forklifts > 1 ? "s" : "") : "", o.labour ? o.labour + " labour" : "", o.equipment].filter(Boolean).join(" · ")) + "</div>" +
      (o.notes ? '<p style="margin:12px 0 0;white-space:pre-wrap">' + e(o.notes) + "</p>" : "") + "</div>";
    if (o.flow && open(o)) h += supCard(o);
    if ((o.containers || []).length) {
      h += '<div class="section-title"><h2>Containers / trucks</h2><span class="sub" style="margin:0">' + o.containers.length + "</span></div>" +
        '<div class="card flush table-wrap"><table class="table"><thead><tr><th>Container</th><th>Size</th><th>Seal</th><th>Truck</th><th>Driver</th><th>Phone</th></tr></thead><tbody>' +
        o.containers.map(function (c) { return "<tr><td><b>" + e(c.no || "—") + "</b></td><td>" + e(c.size || "") + "</td><td>" + e(c.seal || "") + "</td><td>" + e(c.truck || "") + "</td><td>" + e(c.driver || "") + "</td><td>" + (c.phone ? '<a href="tel:' + e(c.phone.replace(/[^\d+]/g, "")) + '">' + e(c.phone) + "</a>" : "") + "</td></tr>"; }).join("") +
        "</tbody></table></div>";
    }
    if ((o.items || []).length) {
      h += '<div class="section-title"><h2>Expected goods</h2><span class="sub" style="margin:0">' + (t.qty || 0) + " pcs · " + n3(t.cbm) + " CBM" + (t.weight ? " · " + Math.round(t.weight) + " kg" : "") + "</span></div>" +
        '<div class="card flush table-wrap"><table class="table"><thead><tr><th>#</th><th>Description</th><th>Package</th><th class="num">Qty</th><th class="num">L×W×H cm</th><th class="num">CBM</th><th class="num">kg</th></tr></thead><tbody>' +
        o.items.map(function (it, i) { return "<tr><td>" + (i + 1) + "</td><td>" + e(it.desc || "") + (o.custOrderId && (it.sku || it.code) ? '<div class="sub" style="margin:0">Code ' + e(it.sku || it.code) + "</div>" : "") + "</td><td>" + e(it.pkg || "") + '</td><td class="num">' + (it.qty || "") + '</td><td class="num">' + (it.l ? e([it.l, it.w, it.h].join("×")) : "") + '</td><td class="num">' + (it.cbm ? n3(it.cbm) : "") + '</td><td class="num">' + (it.weight || "") + "</td></tr>"; }).join("") +
        "</tbody></table></div>";
    }
    if ((o.custFiles || []).length && window.EZCustOrders) h += '<div class="section-title"><h2>Packing list from the customer</h2></div>' + EZCustOrders.files(o.custOrderId, o.custFiles);
    if ((o.fileIds || []).length && canFiles()) {
      h += '<div class="section-title"><h2>Customer documents</h2></div><div class="card stack">' + o.fileIds.map(function (fid, i) {
        var nm = (o.fileNames || [])[i] || "Document " + (i + 1);
        return '<div class="spread"><span>' + fileIcon(nm) + " " + e(nm) + '</span><span class="row"><button class="btn small" data-sa="fopen" data-id="' + e(fid) + '" data-n="' + e(nm) + '">Open</button>' +
          (A.canShare() ? '<button class="btn small" data-sa="fshare" data-id="' + e(fid) + '" data-n="' + e(nm) + '">Share</button>' : "") + "</span></div>";
      }).join("") + "</div>";
    }
    h += '<div class="btn-row" style="margin-top:14px">' + (A.canShare() ? '<button class="btn good" data-sa="opdf-share" data-id="' + e(o.id) + '">' + (A.ICON.whatsapp || "") + "Share on WhatsApp</button>" : "") +
      '<button class="btn" data-sa="opdf" data-id="' + e(o.id) + '">⬇ PDF</button></div>';
    if (canBook()) {
      h += '<div class="btn-row" style="margin-top:10px">' + (o.flow && !(o.status === "cancelled" && canBook()) && !canEdit(o) ? "" : open(o) ? '<button class="btn primary" data-sa="postpone" data-id="' + e(o.id) + '">⏩ Postpone</button><a class="btn" href="#/sched/edit/' + e(o.id) + '">Edit</a><button class="btn bad" data-sa="cancel" data-id="' + e(o.id) + '">Cancel order</button>' :
        '<button class="btn" data-sa="reopen" data-id="' + e(o.id) + '">Reopen</button>') + '<a class="btn" href="#/sched/new/' + e(o.id) + '">Copy as new</a></div>';
    }
    if ((o.history || []).length) h += '<div class="section-title"><h2>History</h2></div><div class="card stack" style="font-size:13.5px">' + o.history.map(function (x) {
      return "<div><b>" + e(x.what) + "</b> · " + e(x.by) + " · " + e(new Date(x.at).toLocaleString()) + (x.note ? '<br><span class="sub" style="margin:0">' + e(x.note) + "</span>" : "") + "</div>";
    }).join("") + "</div>";
    if (A.isAdmin()) h += '<button class="btn bad block" style="margin-top:14px" data-sa="del" data-id="' + e(o.id) + '">Delete order</button>';
    return h;
  }
  /** who changes the booking itself; for the new steps: until the goods note is made */
  function canEdit(o) { return canBook() && (!o.flow || (o.flow === "new" || o.flow === "assigned") && !o.moveId && o.status !== "cancelled" && (A.canApprove() || o.createdByUid === user().uid || handles(o))); }
  /** the supervisor of this job: who accepted it, before that the people chosen for the warehouse */
  function supCard(o) {
    var ct = A.st.contacts || {}, ids = o.supUid ? [o.supUid] : (co().supIds ? co().supIds(o.warehouse) : []).slice(0, 3);
    var l = ids.map(function (u) { var c = ct[u] || {}; return { name: c.name || (u === o.supUid ? o.supName : ""), phone: c.phone || "" }; }).filter(function (x) { return x.name; });
    return l.length ? '<div class="section-title"><h2>Warehouse supervisor</h2></div><div class="card stack">' + l.map(function (s) {
      var t = s.phone.replace(/[^\d+]/g, "");
      return '<div class="po-sup"><b>' + e(s.name) + "</b>" + (t ? '<a href="tel:' + e(t) + '" dir="ltr">' + e(s.phone) + '</a><div class="row"><a class="btn small" href="tel:' + e(t) + '">Call</a><a class="btn small" href="https://wa.me/' + e(digits(s.phone)) + '" target="_blank" rel="noopener">WhatsApp</a></div>' : "") + "</div>";
    }).join("") + "</div>" : "";
  }
  /** 8.9.219 the steps and what to do now */
  function flowTop(o) {
    // owner: the same tracking as the customer portal, with our truck step in it
    var at = trkAt(o), out = o.type === "out", hd = handles(o), b = [], wait = "", id = ' data-id="' + e(o.id) + '"', nt = "Goods " + (out ? "OUT" : "IN") + " note";
    var tm = [o.arrivedAt, o.startedAt, o.approvedAt, o.relAt];
    var h = '<div class="po-steps sch-trk">' + trk(o).map(function (n, i) { var ok = i < at || at === 4; return '<div class="' + (ok ? "done" : i === at && at !== 2 ? "on" : "") + '"><i>' + (ok ? "✓" : i + 1) + "</i><span>" + n + "</span>" + (tm[i] && i <= at && (i < 2 || ok) ? "<small>" + hhmm(tm[i]) + "</small>" : "") + "</div>"; }).join("") + "</div>";
    var btn = function (cls, a, t) { b.push('<button class="btn block ' + cls + '" data-sf="' + a + '"' + id + ">" + t + "</button>"); };
    if (o.flow === "new") { if (hd) btn("primary big", "team", "👥 Give a team"); else wait = "Waiting for the supervisor of " + whName(o.warehouse) + " to give a team"; }
    else if (o.flow === "assigned") {
      if (o.leadUid !== user().uid) wait = "⭐ " + (o.leadName || "The team") + " does the job and makes the " + nt;
      if (o.teamNote) h += '<div class="banner info">📝 ' + e(o.teamNote) + "</div>";
      if (hd && !o.moveId) btn("", "team", "👥 Change the team");
    } else if (o.flow === "picked") {
      if (hd && (o.noteByUid !== user().uid || isOwnerNow())) { btn("good big", "check", "✔ Cross-checked – all correct"); btn("", "back", "↩ Send back to correct"); }
      else wait = hd ? "You made this note yourself – another supervisor or manager cross-checks it" : "Waiting for the supervisor's cross-check";
    } else if (o.flow === "fix") {
      h += '<div class="banner bad">↩ To correct: ' + e(o.fixNote || "") + "</div>";
      if (inTeam(o) || hd) { b.push('<a class="btn primary block big" href="#/wh/edit/' + e(o.moveId) + '">✏️ Correct the goods note</a>'); btn("good", "fixed", "✅ Corrected – check again"); }
      else wait = "The team corrects the goods note";
    } else if (o.flow === "checked") {
      if (mgr() && (o.checkedByUid !== user().uid || isOwnerNow())) { btn("good big", "approve", "✅ Final approval – " + (out ? "release the goods" : "goods accepted")); btn("", "back", "↩ Send back to correct"); }
      else wait = mgr() ? "You cross-checked it – another manager gives the final approval" : "Waiting for a manager's final approval";
    } else if (o.flow === "approved") {
      if (hd) btn("primary big", "release", out ? "🚚 Release the truck – receiver signs" : "✍️ Driver signs – finish"); else wait = "Ready – waiting for the supervisor to release the truck";
      if (mgr()) btn("", "back", "↩ Send back to correct");
    }
    return h + (wait ? '<div class="banner info">⏳ ' + e(wait) + "</div>" : "") + (b.length ? '<div class="t-doit stack" style="gap:8px">' + b.join("") + "</div>" : "");
  }
  function run(btn, op, d, ok, close) {
    var t = btn.textContent; btn.disabled = true; btn.textContent = "Saving…";
    return call(op, d).then(function () { close(); A.toast(ok); }, function (x) {
      btn.disabled = false; btn.textContent = t;
      var m = btn.closest(".sheet").querySelector(".co-msg"); m.hidden = false; m.textContent = x.message; m.scrollIntoView({ block: "center" });
      var ov = btn.closest(".sheet").querySelector("#co-ovl"); if (ov && /already booked/.test(x.message)) ov.hidden = false;
    });
  }
  function teamSheet(o) {
    var l = A.staffOnly((A.st.users || []).filter(function (u) { return u.active !== false && !u.pending; })).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    var opt = function (arr, cur) { return arr.map(function (u) { return '<option value="' + e(u.uid) + '"' + (u.uid === cur ? " selected" : "") + ">" + e(u.name) + "</option>"; }).join(""); };
    var leads = l.filter(function (u) { return u.wh === true || ["supervisor", "manager", "admin"].indexOf(u.role) >= 0; }), first = o.flow === "new", on = (o.team || []).filter(function (x) { return x !== o.leadUid && x !== o.packUid; });
    A.sheet('<h2 style="margin:0">' + (first ? "Give a team" : "Change the team") + '</h2><p class="sub">' + e([o.customerName, o.type === "out" ? "▲ OUT" : "▼ IN", whName(o.warehouse), o.no].filter(Boolean).join(" · ")) + '</p><div class="stack">' +
      '<div class="grid2">' + A.field("sf-d", "Date", "date", o.date, "") + A.field("sf-t", "Time", "time", o.time || "") + "</div>" +
      '<div class="field"><label for="sf-lead">⭐ Responsible person (makes the goods note)</label><select id="sf-lead"><option value="">Choose…</option>' + opt(leads, o.leadUid) + "</select></div>" +
      '<div class="field"><label for="sf-pack">📦 Packing supervisor (optional)</label><select id="sf-pack"><option value="">None – the team does it</option>' + opt(l, o.packUid) + "</select></div>" +
      '<details class="co-team"' + (on.length ? " open" : "") + '><summary>👥 Team (optional) <b id="co-n">' + (on.length ? "(" + on.length + ")" : "") + "</b></summary>" + l.map(function (u) { return '<label><input type="checkbox" value="' + e(u.uid) + '"' + (on.indexOf(u.uid) >= 0 ? " checked" : "") + "> " + e(u.name) + "</label>"; }).join("") + "</details>" +
      A.field("sf-note", "Instruction for the team (optional)", "text", o.teamNote || "", 'maxlength="300"') +
      '<div class="banner bad co-msg" hidden></div><label class="po-rq" id="co-ovl" hidden><input type="checkbox" id="co-over"><span><b>Do both at the same time</b><small>Only if the team and the place are free for both jobs.</small></span></label>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="sf-go">✅ Give to the team</button></div></div>', function (box, close) {
      var q = function (s) { return box.querySelector(s); }, tick = function () { return Array.prototype.map.call(box.querySelectorAll(".co-team input:checked"), function (x) { return x.value; }); };
      q(".co-team").addEventListener("change", function () { var n = tick().length; q("#co-n").textContent = n ? "(" + n + ")" : ""; });
      q("#sf-go").onclick = function () { run(this, "accept", { id: o.id, date: q("#f-sf-d").value, time: q("#f-sf-t").value, lead: q("#sf-lead").value, pack: q("#sf-pack").value, team: tick(), note: q("#f-sf-note").value, over: q("#co-over").checked }, "✅ Given to the team", close); };
    });
  }
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-sf]"); if (!b) return;
    A = window.EZApp;
    var o = find(b.getAttribute("data-id")), a = b.getAttribute("data-sf"), c = o && cu(o), U = co().ui; if (!o || !U) return;
    if (a === "team") teamSheet(o);
    else if (a === "check") U.ask(c, "s_check", "✔ Cross-check", "You checked the goods and the note " + e(o.moveNo || "") + ": items, quantity" + (o.type === "out" ? "" : ", shelf") + " and damage are correct. It goes to a manager for the final approval.", "✔ All correct", "✔ Cross-checked");
    else if (a === "back") U.reason(c, "s_back", "↩ Send back to correct", "What must be corrected?", "Send back", "Sent back to the team");
    else if (a === "fixed") U.ask(c, "s_fixed", "✅ Corrected", "The goods note is corrected. The supervisor checks it again.", "✅ Yes, check again", "Sent to the supervisor");
    else if (a === "approve") U.ask(c, "s_approve", "✅ Final approval", o.type === "out" ? "The goods may leave the warehouse. The receiver signs on the phone." : o.truckOutAt ? "The goods are accepted. The truck has already left, so the job is finished." : "The goods are accepted. The driver signs on the phone.", "✅ Approve", o.type !== "out" && o.truckOutAt ? "🏁 Received" : "✅ Approved", function () { if (o.type !== "out" && o.truckOutAt && window.EZWh && EZWh.autoSend) EZWh.autoSend(o.moveId); });
    else if (a === "release") U.release(c, "s_release", function () { if (window.EZWh && EZWh.autoSend) EZWh.autoSend(o.moveId); });
  });
  /** Home card: jobs that wait for me */
  function waitCard() {
    var l = sortO(O.list.filter(todo)); if (!l.length) return "";
    return '<div class="card co-ban"><div class="spread"><b>🗓️ Schedule – waiting for you</b><a href="#/sched">See all</a></div>' + l.slice(0, 4).map(function (o) { return '<a href="#/sched/o/' + e(o.id) + '"><span><b>' + e(o.customerName) + "</b><small>" + (o.type === "out" ? "▲ OUT" : "▼ IN") + " · " + e(whName(o.warehouse)) + " · " + e(A.fmtDate(o.date) + (o.time ? " " + o.time : "")) + "</small></span><span class=\"po-st " + FL[o.flow][1] + "\">" + e(needTruck(o) && o.flow === "assigned" ? "Release the truck" : FL[o.flow][0]) + "</span></a>"; }).join("") + (l.length > 4 ? "<p>+ " + (l.length - 4) + " more</p>" : "") + "</div>";
  }

  // ------------------------------------------------------------------ site visit page

  function contactRow(o) {
    var d = digits(o.contactPhone), nav = navUrl(o);
    return '<div class="btn-row sch-contact">' + (nav ? '<a class="btn" href="' + e(nav) + '" target="_blank" rel="noopener">🧭 Navigate</a>' : "") +
      (d ? '<a class="btn" href="tel:+' + d + '">📞 Call</a><a class="btn wa" href="https://wa.me/' + d + '" target="_blank" rel="noopener">WhatsApp</a>' : "") + "</div>";
  }
  function viewVisit(o) {
    var kv = function (k, v, html) { return "<div><span>" + e(k) + "</span><b>" + (html ? v : e(v || "—")) + "</b></div>"; };
    var h = back("#/sched", "Schedule") + '<div class="spread"><h1>' + e(o.customerName || "Site visit") + "</h1>" + typeChip(o) + "</div>" +
      '<p class="sub" style="margin-top:-4px">' + e((o.no || "") + " · " + purposeName(o.purpose)) + "</p>";
    var idx = ["scheduled", "arrived", "done"].indexOf(o.status);
    h += o.status === "cancelled" ? '<div class="banner bad">Cancelled' + (o.cancelNote ? ": " + e(o.cancelNote) : "") + "</div>" :
      '<div class="sch-steps three">' + [["scheduled", "Scheduled"], ["arrived", "At site"], ["done", "Left site · report"]].map(function (s2, i) {
        var at = { arrived: o.arrivedAt, done: o.doneAt }[s2[0]];
        return '<div class="' + (i < idx || o.status === "done" ? "done" : i === idx ? "on" : "") + '"><i>' + (i < idx || o.status === "done" ? "✓" : i + 1) + "</i><span>" + e(s2[1]) + (at ? "<small>" + hhmm(at) + "</small>" : "") + "</span></div>";
      }).join("") + "</div>";
    var acts = [];
    if (open(o) && canWork(o)) {
      if (o.status === "scheduled") acts.push('<button class="btn primary block big" data-sa="v-arrive" data-id="' + e(o.id) + '">📍 Arrived at site</button>');
      acts.push('<a class="btn good block' + (o.status === "scheduled" ? "" : " big") + '" href="#/sched/visit/' + e(o.id) + '">✅ Finish visit: fill the report</a>');
    }
    if (acts.length) h += '<div class="t-doit">' + acts.join("") + "</div>";
    h += contactRow(o);
    if (o.arrivedAt) {
      h += '<div class="card sch-perf"><div class="kv">' + kv("Arrived at site", hhmm(o.arrivedAt) + (delayText(o) ? " · " + delayText(o) : "")) + kv("Left site", o.doneAt ? hhmm(o.doneAt) : "") +
        kv("Time on site", turnaround(o) !== null ? dur(turnaround(o)) : "") + kv("GPS check", gpsText(o)) + "</div></div>";
    }
    h += '<div class="card"><div class="kv">' + kv("When", A.fmtDate(o.date) + (o.time ? " · " + o.time : "") + (o.slotMin ? " · about " + dur(Number(o.slotMin)) : "")) + kv("Purpose", purposeName(o.purpose)) +
      kv("Customer", o.customerName) + kv("Contact", [o.contactName, o.contactPhone].filter(Boolean).join(" · ")) + kv("Address", o.siteAddress) + kv("Building / gate / floor", o.siteNotes) +
      kv("Vehicle", o.vehicle) + kv("Booked by", o.createdBy) + kv("Team", who(o, 8, true) || "—", true) + kv("Branch", whName(o.warehouse)) + "</div>" +
      (o.notes ? '<p style="margin:12px 0 0;white-space:pre-wrap">' + e(o.notes) + "</p>" : "") + "</div>";
    if (o.status === "done") {
      var ck = o.check || {};
      h += '<div class="section-title"><h2>Visit report</h2><span class="sub" style="margin:0">' + e(o.doneBy || "") + "</span></div>" +
        '<div class="card flush"><table class="table sch-ck"><tbody>' + checksOf(o).map(function (q) {
          return "<tr><td>" + e(q[1]) + "</td><td><b>" + e(ck[q[0]] === undefined || ck[q[0]] === "" ? "—" : String(ck[q[0]])) + "</b></td></tr>";
        }).join("") + "</tbody></table></div>" +
        (o.report ? '<div class="card" style="margin-top:10px;white-space:pre-wrap">' + e(o.report) + "</div>" : "") +
        ((o.photoIds || []).length ? '<div class="wh-photos view" style="margin-top:10px">' + o.photoIds.map(function (pid) { return '<div class="wh-ph"><img alt="Photo" data-svph="' + e(pid) + '"></div>'; }).join("") + "</div>" : "") +
        (o.sig ? '<div class="card" style="margin-top:10px"><div class="eyebrow">Customer signature</div><img class="sig-img" alt="Signature" src="' + e(o.sig) + '"><div class="sub" style="margin:4px 0 0">' + e(o.signName || "") + "</div></div>" : "");
      if (canBook() && (o.purpose === "survey" || o.purpose === "pickup" || o.purpose === "meeting")) {
        h += '<div class="section-title"><h2>Next step</h2></div><div class="btn-row">' +
          (window.EZSales ? '<button class="btn primary" data-sa="v-prop" data-id="' + e(o.id) + '">📝 Make a proposal</button>' : "") +
          '<a class="btn" href="#/sched/new/' + e(o.id) + '/in">🗓️ Book the receiving (IN)</a></div>';
      }
    }
    h += '<div class="btn-row" style="margin-top:14px">' + (A.canShare() ? '<button class="btn good" data-sa="opdf-share" data-id="' + e(o.id) + '">' + (A.ICON.whatsapp || "") + "Share on WhatsApp</button>" : "") +
      '<button class="btn" data-sa="opdf" data-id="' + e(o.id) + '">⬇ PDF</button></div>';
    if (canBook()) {
      h += '<div class="btn-row" style="margin-top:10px">' + (open(o) ? '<button class="btn primary" data-sa="postpone" data-id="' + e(o.id) + '">⏩ Postpone</button><a class="btn" href="#/sched/edit/' + e(o.id) + '">Edit</a><button class="btn bad" data-sa="cancel" data-id="' + e(o.id) + '">Cancel visit</button>' :
        '<button class="btn" data-sa="reopen" data-id="' + e(o.id) + '">Reopen</button>') + '<a class="btn" href="#/sched/new/' + e(o.id) + '">Copy as new</a></div>';
    }
    if ((o.history || []).length) h += '<div class="section-title"><h2>History</h2></div><div class="card stack" style="font-size:13.5px">' + o.history.map(function (x) {
      return "<div><b>" + e(x.what) + "</b> · " + e(x.by) + " · " + e(new Date(x.at).toLocaleString()) + (x.note ? '<br><span class="sub" style="margin:0">' + e(x.note) + "</span>" : "") + "</div>";
    }).join("") + "</div>";
    if (A.isAdmin()) h += '<button class="btn bad block" style="margin-top:14px" data-sa="del" data-id="' + e(o.id) + '">Delete visit</button>';
    return h;
  }

  /** the report filled on site: checklist for the purpose, notes, photos, the customer's name and signature */
  function viewVisitReport(id) {
    var o = find(id);
    if (!o) return back("#/sched", "Schedule") + '<div class="card empty"><b>' + (O.loaded ? "Visit not found" : "Loading…") + "</b></div>";
    if (!canWork(o)) return back("#/sched/o/" + e(id), "Visit") + '<div class="card empty"><b>Only the responsible person ⭐ fills the report. You can watch it here.</b></div>';
    if (O.vphFor !== id) { O.vph = []; O.vphFor = id; }
    var ck = o.check || {};
    return back("#/sched/o/" + e(id), "Visit") + "<h1>Visit report</h1>" + '<p class="sub">' + e((o.customerName || "") + " · " + purposeName(o.purpose)) + "</p>" +
      '<form id="sv-form" class="stack" novalidate data-id="' + e(id) + '"><div class="card stack">' + checksOf(o).map(function (q) {
        var v = ck[q[0]] === undefined ? "" : String(ck[q[0]]);
        if (q[2] === "num") return A.field("ck_" + q[0], q[1], "number", v, 'inputmode="decimal" step="any"');
        if (q[2] === "text") return A.field("ck_" + q[0], q[1], "text", v, "");
        return '<div class="field"><label for="f-ck_' + q[0] + '">' + e(q[1]) + '</label><select id="f-ck_' + q[0] + '" name="ck_' + q[0] + '"><option value="">—</option>' +
          q[2].split("|").map(function (c) { return "<option" + (v === c ? " selected" : "") + ">" + e(c) + "</option>"; }).join("") + "</select></div>";
      }).join("") + "</div>" +
      '<div class="card"><div class="field"><label for="f-svrep">Notes / what happened</label><textarea id="f-svrep" name="report" rows="4" placeholder="Anything the office should know…">' + e(o.report || "") + "</textarea></div></div>" +
      '<div class="card stack"><div class="spread"><div class="eyebrow">Photos of the site / goods</div><span class="sub" style="margin:0;font-size:12.5px">up to ' + MAX_VPH + "</span></div>" +
      '<div class="wh-photos" id="sv-photos"></div><div class="row"><label class="btn small primary">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-sa-vph="1" hidden></label>' +
      '<label class="btn small">Choose<input type="file" accept="image/*" multiple data-sa-vph="1" hidden></label></div></div>' +
      '<div class="card stack"><div class="eyebrow">Customer confirms</div>' + A.field("signName", "Customer name", "text", o.signName || o.contactName || "", "") +
      '<div class="sig" id="sv-sig"><canvas></canvas><div class="base"></div><div class="ph">Customer signs here (optional)</div></div><button type="button" class="link" data-sa="sv-clear">Clear signature</button></div>' +
      '<div id="sv-msg" class="banner bad" hidden></div><div class="sticky-actions"><a class="btn" href="#/sched/o/' + e(id) + '">Back</a><button class="btn good" type="submit">✅ Save and finish visit</button></div></form>';
  }
  function drawVph() {
    var box = document.getElementById("sv-photos");
    if (!box) return;
    box.innerHTML = (O.vph || []).map(function (d, i) { return '<div class="wh-ph"><img alt="Photo" src="' + d + '"><button type="button" class="wh-ph-x" data-sa="vph-del" data-i="' + i + '">×</button></div>'; }).join("");
  }
  function vphoto(id) {
    if (O.fileCache["p" + id]) return Promise.resolve(O.fileCache["p" + id]);
    return db().collection("vphotos").doc(id).get().then(function (s2) { var d = s2.exists ? s2.data().data : null; if (d) O.fileCache["p" + id] = d; return d; }).catch(function () { return null; });
  }
  function saveVisit(f) {
    var o = find(f.getAttribute("data-id")), u = user(), msg = document.getElementById("sv-msg"), btn = f.querySelector("button[type=submit]");
    if (!o) return;
    var ck = {};
    checksOf(o).forEach(function (q) { var el = f.querySelector('[name="ck_' + q[0] + '"]'); if (el && el.value.trim() !== "") ck[q[0]] = q[2] === "num" ? Number(el.value) : el.value.trim(); });
    btn.disabled = true;
    var ids = [];
    (O.vph || []).reduce(function (ch, d, i) {
      return ch.then(function () {
        btn.textContent = "Uploading photo " + (i + 1) + " of " + O.vph.length + "…";
        var ref = db().collection("vphotos").doc();
        return ref.set({ data: d, ownerUid: u.uid, createdAt: now() }).then(function () { O.fileCache["p" + ref.id] = d; ids.push(ref.id); });
      });
    }, Promise.resolve()).then(function () {
      btn.textContent = "Saving…";
      var x = { status: "done", doneAt: now(), doneBy: u.name, check: ck, report: f.querySelector('[name="report"]').value.trim(), photoIds: (o.photoIds || []).concat(ids),
        signName: f.querySelector('[name="signName"]').value.trim(), updatedAt: now(),
        history: (o.history || []).concat([{ what: "Visit report · left site", by: u.name, at: now() }]) };
      if (O.pad && !O.pad.isEmpty()) x.sig = O.pad.toDataURL();
      if (!o.arrivedAt) { x.arrivedAt = now(); x.arrivedBy = u.name; }
      return db().collection("schedorders").doc(o.id).update(x);
    }).then(function () {
      var to = [o.createdByUid, o.leadUid].filter(function (x2, i, a) { return x2 && x2 !== u.uid && a.indexOf(x2) === i; });
      if (A.ping && to.length) A.ping(to, { title: "📍 Visit done: " + (o.customerName || ""), body: purposeName(o.purpose) + " · by " + u.name + (ck.cbm ? " · about " + ck.cbm + " CBM" : "") + (ids.length ? " · " + ids.length + " photos" : ""), href: "#/sched/o/" + o.id });
      O.vph = []; O.pad = null;
      location.hash = "#/sched/o/" + o.id;
      setTimeout(function () {
        A.sheet('<h2 style="margin:0 0 6px">Visit saved ✓</h2><p class="sub">' + e(o.createdBy || "The office") + " has been told. Send the visit report to the customer or the office on WhatsApp?</p>" +
          '<div class="btn-row">' + (A.canShare() ? '<button class="btn good" data-sa="opdf-share" data-id="' + e(o.id) + '" data-close>Share report</button>' : '<button class="btn good" data-sa="opdf" data-id="' + e(o.id) + '" data-close>Download PDF</button>') +
          '<button class="btn" data-close>Not now</button></div>');
      }, 400);
    }).catch(function (x2) { btn.disabled = false; btn.textContent = "✅ Save and finish visit"; msg.hidden = false; msg.textContent = A.S.friendly(x2).message; });
  }
  function arriveVisit(o) {
    A.toast("Getting your location…");
    var done = function (loc) {
      var extra = {};
      if (loc) { extra.arriveLoc = loc; var pin = o.lat !== undefined && o.lat !== "" && o.lat !== null ? { lat: Number(o.lat), lng: Number(o.lng) } : null; extra.arriveDist = pin ? distM(loc, pin) : ""; }
      setStatus(o, "arrived", loc ? "" : "no GPS", extra).then(function () { A.toast("Arrived at site · " + hhmm(now())); }).catch(function (x) { A.toast(A.S.friendly(x).message); });
    };
    if (!navigator.geolocation) return done(null);
    navigator.geolocation.getCurrentPosition(function (p) { done({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0) }); },
      function () { done(null); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  }
  function toProposal(o) {
    var ck = o.check || {};
    window.EZSales.prefill({ company: o.customerName || "", contact: o.contactName || "", phone: o.contactPhone || "", area: o.siteAddress || "", source: "Site visit",
      needs: [ck.goods ? "Goods: " + ck.goods : "", ck.cbm ? "About " + ck.cbm + " CBM" : "", ck.pallets ? ck.pallets + " pallets" : "", ck.special ? "Special: " + ck.special : "", o.report || "", "Site visit " + (o.no || "")].filter(Boolean).join("\n"),
      lines: [{ desc: "Storage Charges", qty: ck.cbm || "", unit: "cbm" }] });
    location.hash = "#/sales/new";
  }

  function fileIcon(n) { return /\.pdf$/i.test(n) ? "📄" : /\.(xlsx?|csv)$/i.test(n) ? "📊" : /\.(jpe?g|png|webp|heic|gif)$/i.test(n) ? "🖼️" : "📎"; }

  // ------------------------------------------------------------------ form

  function ctrRow(c) {
    c = c || {};
    return '<div class="sch-ctr"><div class="sch-grid">' +
      '<input data-c="no" placeholder="Container no. (MSCU 1234567)" aria-label="Container number" value="' + e(c.no || "") + '">' +
      '<select data-c="size" aria-label="Size">' + SIZES.map(function (s) { return "<option" + (c.size === s ? " selected" : "") + ">" + s + "</option>"; }).join("") + "</select>" +
      '<input data-c="seal" placeholder="Seal no." aria-label="Seal number" value="' + e(c.seal || "") + '">' +
      '<input data-c="truck" placeholder="Truck plate" aria-label="Truck plate" value="' + e(c.truck || "") + '">' +
      '<input data-c="driver" placeholder="Driver name" aria-label="Driver name" value="' + e(c.driver || "") + '">' +
      '<input data-c="phone" placeholder="Driver phone" aria-label="Driver phone" inputmode="tel" value="' + e(c.phone || "") + '"></div>' +
      '<button type="button" class="wh-x" data-sa="ctr-del" aria-label="Remove">×</button></div>';
  }
  function itemRow(it) {
    it = it || {};
    return '<div class="sch-item"><input data-i="desc" class="d" placeholder="Description / item" aria-label="Description" value="' + e(it.desc || "") + '">' +
      '<div class="sch-grid n"><label>Package<input data-i="pkg" placeholder="Pallet" value="' + e(it.pkg || "") + '"></label>' +
      '<label>Qty<input data-i="qty" inputmode="decimal" value="' + e(it.qty || "") + '"></label>' +
      '<label>L cm<input data-i="l" inputmode="decimal" value="' + e(it.l || "") + '"></label><label>W cm<input data-i="w" inputmode="decimal" value="' + e(it.w || "") + '"></label>' +
      '<label>H cm<input data-i="h" inputmode="decimal" value="' + e(it.h || "") + '"></label><label>CBM<input data-i="cbm" inputmode="decimal" value="' + e(it.cbm || "") + '"></label>' +
      '<label>kg<input data-i="weight" inputmode="decimal" value="' + e(it.weight || "") + '"></label></div>' +
      '<button type="button" class="wh-x" data-sa="item-del" aria-label="Remove line">×</button></div>';
  }

  function viewForm(id, copyId, as) {
    if (!canBook()) return back("#/sched", "Schedule") + '<div class="card empty"><b>Only supervisors, managers and admins add operations.</b></div>';
    var o = id ? find(id) : copyId ? Object.assign({}, find(copyId) || {}, { date: A.today(), fileIds: [], fileNames: [], status: "", arrivedAt: null, doneAt: null, check: null, photoIds: [], sig: "" }) : null;
    if (copyId && as === "in" && o) {
      // a site survey / pickup becomes the receiving booking, with the estimate as the expected goods
      var ck = (find(copyId) || {}).check || {};
      o = { type: "in", date: A.today(), warehouse: o.warehouse, customerId: o.customerId, customerName: o.customerName, containers: [{}],
        items: [{ desc: ck.goods || "Goods from " + purposeName(o.purpose).toLowerCase(), pkg: ck.pallets ? "Pallet" : "", qty: ck.pallets || ck.qty || "", cbm: ck.cbm || "" }],
        notes: ["From " + (o.no || "site visit") + (o.siteAddress ? " at " + o.siteAddress : ""), ck.special ? "Special: " + ck.special : "", ck.access ? "Truck access: " + ck.access : ""].filter(Boolean).join(" · "),
        team: [], fragile: /fragile/i.test(ck.special || ""), dg: /\bDG\b|danger/i.test(ck.special || "") };
    }
    if (id && !o) return '<div class="card empty"><b>Order not found</b></div>';
    o = o || { type: "in", date: O.day && O.day >= A.today() ? O.day : A.today(), time: "", warehouse: (whList()[0] || {}).id, containers: [{}], items: [{}], team: [], flow: "new" };
    if (!id && o.type !== "visit" && !handles({ warehouse: o.warehouse })) o.warehouse = (whList().filter(function (w) { return handles({ warehouse: w.id }); })[0] || { id: o.warehouse }).id;
    if (id && o.flow && !canEdit(o)) return back("#/sched/o/" + e(id), "Order") + '<div class="card empty"><b>This booking can\'t be changed any more</b></div>';
    var fl = id ? !!o.flow : O.srv !== false;
    if (!id) probe().then(function (r) { var f = document.getElementById("sch-form"); if (f && !f.getAttribute("data-id")) f.setAttribute("data-flow", r === false ? "0" : "1"); });
    O.files = (o.fileIds || []).map(function (fid, i) { return { id: fid, name: (o.fileNames || [])[i] || "Document" }; });
    var staff = A.staffOnly(A.st.users).filter(function (u) { return !u.pending && u.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    var cs = customers().filter(function (c) { return c.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    return back(id ? "#/sched/o/" + e(id) : "#/sched", id ? "Order" : "Schedule") + "<h1>" + (id ? "Edit " + e(o.no || "order") : "Schedule order") + "</h1>" +
      '<form id="sch-form" class="stack" novalidate data-flow="' + (fl ? 1 : 0) + '" data-kind="' + (o.type === "visit" ? "visit" : "goods") + '"' + (id ? ' data-id="' + e(id) + '"' : "") + ">" +
      '<div class="card stack"><div class="tabs sch-type"><label class="' + (o.type === "in" || !o.type ? "on" : "") + '"><input type="radio" name="type" value="in"' + (o.type === "in" || !o.type ? " checked" : "") + ' hidden>▼ Receiving (IN)</label>' +
      '<label class="' + (o.type === "out" ? "on" : "") + '"><input type="radio" name="type" value="out"' + (o.type === "out" ? " checked" : "") + " hidden>▲ Dispatch (OUT)</label>" +
      '<label class="' + (o.type === "visit" ? "on" : "") + '"><input type="radio" name="type" value="visit"' + (o.type === "visit" ? " checked" : "") + " hidden>📍 Site visit</label></div>" +
      '<div class="field sch-wh"><label>Kind of goods</label><div class="tabs sch-gk">' + GK.map(function (g) { var on = (goodsK(o) || "general") === g[0]; return '<label class="' + (on ? "on" : "") + '"><input type="radio" name="goods" value="' + g[0] + '"' + (on ? " checked" : "") + " hidden>" + g[1] + "</label>"; }).join("") + "</div></div>" +
      '<div class="grid2">' + A.field("date", "Date", "date", o.date || "", "required") + A.field("time", "Time slot (expected arrival)", "time", o.time || "", "") + "</div>" +
      // 7.16.6 (owner): time reserved, dock, customer ref and temperature removed from the form; values of older orders are kept
      '<input type="hidden" name="slotMin" value="' + (Number(o.slotMin) || 60) + '"><input type="hidden" name="dock" value="' + e(o.dock || "") + '">' +
      '<input type="hidden" name="customerRef" value="' + e(o.customerRef || "") + '"><input type="hidden" name="temp" value="' + e(o.temp || "ambient") + '">' +
      '<input type="hidden" name="tempC" value="' + e(o.tempC === undefined ? "" : o.tempC) + '">' +
      // site visit details
      '<div class="sch-vis stack"><div class="field"><label for="f-spur">Purpose of the visit</label><select id="f-spur" name="purpose">' + PURPOSES.map(function (p2) { return '<option value="' + p2[0] + '"' + (o.purpose === p2[0] ? " selected" : "") + ">" + e(p2[1]) + "</option>"; }).join("") + "</select></div>" +
      A.field("custName", "Customer name (if not in the list below)", "text", o.customerId ? "" : o.customerName || "", 'placeholder="e.g. new customer for a survey"') +
      A.field("siteAddress", "Site address", "text", o.siteAddress || "", 'placeholder="Area, block, street, building"') +
      A.field("mapLink", "Location pin (Google Maps link, optional)", "text", o.mapLink || "", 'placeholder="Paste the link from Google Maps → Share"') +
      '<div class="grid2">' + A.field("contactName", "Contact person", "text", o.contactName || "", "") + A.field("contactPhone", "Contact phone", "tel", o.contactPhone || "", 'inputmode="tel"') + "</div>" +
      '<div class="grid2">' + A.field("siteNotes", "Building / gate / floor (optional)", "text", o.siteNotes || "", "") + A.field("vehicle", "Vehicle (optional)", "text", o.vehicle || "", 'placeholder="e.g. KWT 12-3456"') + "</div></div>" +
      '<div class="grid2"><div class="field"><label for="f-swh">Warehouse</label><select id="f-swh" name="warehouse">' + whList().map(function (w) { return '<option value="' + e(w.id) + '"' + (o.warehouse === w.id ? " selected" : "") + ">" + e(w.name) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="f-scust">Customer</label><select id="f-scust" name="customerId"><option value="">Choose…</option>' + cs.map(function (c) { return '<option value="' + e(c.id) + '"' + (o.customerId === c.id ? " selected" : "") + ">" + e(c.name) + "</option>"; }).join("") + "</select></div></div>" +
      '<div class="sch-wh stack"><div class="field"><label for="f-sjob">Job order (optional)</label><select id="f-sjob" name="jobId">' + jobOpts(o.customerId, o.jobId) + "</select></div>" +
      '<div class="grid2"><div class="field"><label for="f-shand">Handling</label><select id="f-shand" name="handling">' + ["Palletised", "Floor loaded (loose)", "Mixed", "Cross-dock", "Others"].map(function (x) { return "<option" + (o.handling === x ? " selected" : "") + ">" + x + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="f-spri">Priority</label><select id="f-spri" name="priority"><option value="normal">Normal</option><option value="high"' + (o.priority === "high" ? " selected" : "") + ">⚡ High</option></select></div></div>" +
      '<div class="row" style="gap:16px;flex-wrap:wrap"><label class="check"><input type="checkbox" name="dg"' + (o.dg ? " checked" : "") + "><span>☢ Dangerous goods (DG)</span></label>" +
      '<label class="check"><input type="checkbox" name="fragile"' + (o.fragile ? " checked" : "") + "><span>🍷 Fragile</span></label></div>" +
      A.field("dgClass", "Dangerous goods class / UN number (from the diamond label)", "text", o.dgClass || "", 'placeholder="e.g. Class 3 · UN1263"') + "</div></div>" +
      // containers
      '<div class="sch-wh stack"><div class="section-title"><h2>Containers / trucks</h2></div><div id="sch-ctrs" class="stack">' + (o.containers || []).map(ctrRow).join("") + "</div>" +
      '<button type="button" class="btn" data-sa="ctr-add">+ Add container / truck</button>' +
      // goods
      '<div class="section-title"><h2>Expected goods</h2><span class="sub" style="margin:0;font-size:12.5px" id="sch-tot"></span></div>' +
      '<div class="card stack sch-imp"><b>📎 Customer packing list</b><span class="sub" style="margin:0">Excel, Word, PDF or a photo (JPG / PNG). Excel and Word tables fill the lines below by themselves; a PDF or photo is kept with the order so you can type the lines from it.</span>' +
      '<div class="row" style="flex-wrap:wrap"><label class="btn small primary">📎 Upload file<input type="file" accept=".xlsx,.xls,.csv,.docx,.doc,.pdf,.txt,image/*,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,application/vnd.ms-excel,text/csv" data-sa-xl="1" hidden></label>' +
      '<label class="btn small">' + A.ICON.camera + 'Photo of the list<input type="file" accept="image/*" capture="environment" data-sa-xl="1" hidden></label></div></div>' +
      '<div id="sch-items" class="stack">' + (o.items || []).map(itemRow).join("") + "</div>" +
      '<button type="button" class="btn" data-sa="item-add">+ Add line</button></div>' +
      // team
      '<div class="section-title"><h2>Team and equipment</h2></div><div class="card stack">' +
      '<div class="sch-fl banner info" style="margin:0">⭐ The supervisor of the warehouse gives the team. They get a message as soon as you save.</div>' +
      '<div class="sch-tm stack"><div class="field"><label for="f-slead">⭐ Responsible person</label><select id="f-slead" name="lead"><option value="">—</option>' + staff.map(function (u) { return '<option value="' + e(u.uid) + '"' + (o.leadUid === u.uid ? " selected" : "") + ">" + e(u.name) + "</option>"; }).join("") + "</select></div>" +
      '<input type="search" class="wh-search" placeholder="Search staff…" data-sa-find="1" aria-label="Search staff"><div class="pick-list">' + staff.map(function (u) {
        return '<label class="pick"><input type="checkbox" name="team" value="' + e(u.uid) + '"' + ((o.team || []).indexOf(u.uid) >= 0 ? " checked" : "") + "><span><b>" + e(u.name) + "</b><span>" + e(A.roleOf(u)) + "</span></span></label>";
      }).join("") + "</div></div>" +
      '<div class="grid2">' + A.field("forklifts", "Forklifts", "number", o.forklifts || "", 'min="0" inputmode="numeric"') + A.field("labour", "Labour (people)", "number", o.labour || "", 'min="0" inputmode="numeric"') + "</div>" +
      A.field("equipment", "Other equipment (optional)", "text", o.equipment || "", 'placeholder="e.g. pallet jack, reach truck, stretch wrap"') + "</div>" +
      // documents + notes
      '<div class="section-title"><h2>Customer documents</h2><span class="sub" style="margin:0;font-size:12.5px">Photo, PDF or Excel · up to ' + MAX_FILES + "</span></div>" +
      '<div class="card stack"><div id="sch-files" class="stack"></div><div class="row"><label class="btn small primary">' + A.ICON.camera + 'Photo<input type="file" accept="image/*" capture="environment" data-sa-file="1" hidden></label>' +
      '<label class="btn small">Choose file<input type="file" accept="image/*,application/pdf,.pdf,.xlsx,.xls,.csv,.doc,.docx" multiple data-sa-file="1" hidden></label></div>' +
      '<p class="sub" style="margin:0;font-size:12.5px">Packing list, DO, bill of lading, booking email… Photos are made smaller; other files up to 650 KB each.</p></div>' +
      '<div class="card"><div class="field"><label for="f-snotes">Notes (optional)</label><textarea id="f-snotes" name="notes" placeholder="Special handling, contact person, gate pass…">' + e(o.notes || "") + "</textarea></div></div>" +
      '<div id="sch-msg" class="banner bad" hidden></div><div class="sticky-actions"><a class="btn" href="' + (id ? "#/sched/o/" + e(id) : "#/sched") + '">Cancel</a><button class="btn primary" type="submit">' + (id ? "Save" : "Book order") + "</button></div></form>";
  }
  function jobOpts(cid, cur) {
    return '<option value="">—</option>' + jobsOf(cid).map(function (j) { return '<option value="' + e(j.id) + '"' + (j.id === cur ? " selected" : "") + ">" + e(j.jobNo || j.id) + "</option>"; }).join("");
  }
  function drawFiles() {
    var box = document.getElementById("sch-files");
    if (!box) return;
    box.innerHTML = O.files.length ? O.files.map(function (f, i) {
      return '<div class="spread sch-file"><span>' + fileIcon(f.name) + " " + e(f.name) + (f.data ? ' <i class="sub" style="margin:0">(' + Math.round(f.data.length * 0.75 / 1024) + " KB)</i>" : "") + '</span><button type="button" class="wh-x" data-sa="f-del" data-i="' + i + '" aria-label="Remove">×</button></div>';
    }).join("") : '<span class="sub" style="margin:0">No documents yet</span>';
  }
  function readCtrs() {
    var out = [];
    document.querySelectorAll("#sch-ctrs .sch-ctr").forEach(function (r) {
      var c = {}; r.querySelectorAll("[data-c]").forEach(function (i) { c[i.getAttribute("data-c")] = i.value.trim(); });
      if (c.no || c.truck || c.driver) out.push(c);
    });
    return out;
  }
  function readItems() {
    var out = [];
    document.querySelectorAll("#sch-items .sch-item").forEach(function (r) {
      var it = {}; r.querySelectorAll("[data-i]").forEach(function (i) { it[i.getAttribute("data-i")] = i.value.trim(); });
      ["qty", "l", "w", "h", "cbm", "weight"].forEach(function (k) { it[k] = it[k] === "" ? 0 : Number(it[k]) || 0; });
      it.cbm = lineCbm(it);
      if (it.desc || it.qty) out.push(it);
    });
    return out;
  }
  function showTot() {
    var t = totals(readItems()), b = document.getElementById("sch-tot");
    if (b) b.textContent = t.qty + " pcs · " + n3(t.cbm) + " CBM" + (t.weight ? " · " + Math.round(t.weight) + " kg" : "");
  }

  function save(f) {
    var v = {}, msg = document.getElementById("sch-msg"), id = f.getAttribute("data-id"), u = user();
    new FormData(f).forEach(function (val, k) { if (k !== "team") v[k] = String(val).trim(); });
    var team = Array.prototype.map.call(f.querySelectorAll('[name="team"]:checked'), function (i) { return i.value; });
    if (v.lead && team.indexOf(v.lead) < 0) team.unshift(v.lead);
    var bad = [];
    if (!v.date) bad.push("the date");
    var visit = v.type === "visit", old = id ? find(id) || {} : null, flow = !visit && (old ? !!old.flow : f.getAttribute("data-flow") === "1");
    if (!old && !visit && O.srv !== true && !f.__pr) {
      f.__pr = 1; var sb = f.querySelector("button[type=submit]"); sb.disabled = true;
      probe().then(function (r) { sb.disabled = false; f.setAttribute("data-flow", r === false ? "0" : "1"); save(f); f.__pr = 0; }); return;
    }
    var no = function (t) { msg.hidden = false; msg.textContent = t; };
    if (old && old.type !== v.type && (old.flow || visit || old.type === "visit")) { no("The kind of job can't be changed here. Cancel this one and book a new one."); return; }
    if (old && old.flow && old.flow !== "new" && old.warehouse !== v.warehouse) { no("The team is already given. To use another warehouse, cancel this one and book a new one."); return; }
    if (flow && !(old && old.warehouse === v.warehouse) && !handles({ warehouse: v.warehouse })) { no("You book only for your own warehouse. For " + whName(v.warehouse) + " please ask a manager or that supervisor."); return; }
    if (flow) { team = []; v.lead = ""; }
    if (!v.customerId && !(visit && v.custName)) bad.push("the customer");
    if (visit && !v.siteAddress && !v.mapLink) bad.push("the site address or location pin");
    if (bad.length) { msg.hidden = false; msg.textContent = "Please add " + bad.join(" and ") + "."; return; }
    var items = readItems(), c = customers().filter(function (x) { return x.id === v.customerId; })[0] || {};
    var names = team.map(function (uid) { var x = (A.st.users || []).filter(function (y) { return y.uid === uid; })[0]; return x ? x.name : ""; });
    var job = jobsOf(v.customerId).filter(function (j) { return j.id === v.jobId; })[0];
    var t = totals(items);
    var data = { type: visit ? "visit" : v.type === "out" ? "out" : "in", date: v.date, time: v.time, warehouse: v.warehouse, customerId: v.customerId, customerName: c.name || v.custName || "",
      jobId: v.jobId || "", jobNo: job ? job.jobNo || "" : "", customerRef: v.customerRef, containers: readCtrs(), items: items,
      totals: { qty: t.qty, cbm: Math.round(t.cbm * 1000) / 1000, weight: Math.round(t.weight * 10) / 10, lines: items.length },
      team: team, teamNames: names, leadUid: v.lead || "", leadName: v.lead ? names[team.indexOf(v.lead)] : "",
      forklifts: Number(v.forklifts) || 0, labour: Number(v.labour) || 0, equipment: v.equipment, notes: v.notes, updatedAt: now(),
      slotMin: Number(v.slotMin) || 60, dock: v.dock, handling: v.handling, priority: v.priority === "high" ? "high" : "normal", goods: visit ? "" : v.goods || "general", temp: visit ? "ambient" : v.goods === "frozen" ? "frozen" : v.goods === "food" && v.temp === "chilled" ? "chilled" : "ambient",
      tempC: v.tempC === "" || v.tempC === undefined ? "" : Number(v.tempC), dg: !!f.querySelector('[name="dg"]').checked, dgClass: v.dgClass, fragile: !!f.querySelector('[name="fragile"]').checked };
    if (visit) {
      var ll = parseLL(v.mapLink);
      Object.assign(data, { purpose: v.purpose || "survey", siteAddress: v.siteAddress, mapLink: v.mapLink, lat: ll ? ll.lat : "", lng: ll ? ll.lng : "", contactName: v.contactName,
        contactPhone: v.contactPhone, siteNotes: v.siteNotes, vehicle: v.vehicle, containers: [], items: [], totals: { qty: 0, cbm: 0, weight: 0, lines: 0 }, dock: "" });
    }
    var cl = visit ? null : clash(data, id);
    if (cl && f.getAttribute("data-clash") !== cl.id) {
      f.setAttribute("data-clash", cl.id); msg.hidden = false;
      msg.textContent = "⚠ Dock " + data.dock + " is already booked at " + cl.time + " for " + (cl.customerName || cl.no) + " (" + dur(Number(cl.slotMin) || 60) + "). Choose another time or dock – or tap the button again to book anyway.";
      return;
    }
    // 8.9.205 a booked hour: our own booking may still go on it, but only after a warning
    var was = O.list.filter(function (o) { return o.id === id; })[0], cb = visit || was && was.date === data.date && was.time === data.time && was.warehouse === data.warehouse ? null : taken(data.warehouse, data.date, data.time, id), ck = cb && cb.id + data.date + data.time;
    if (cb && f.getAttribute("data-cust") !== ck) {
      f.setAttribute("data-cust", ck); msg.hidden = false;
      msg.textContent = "⚠ " + cb.txt + " (1 hour). Choose another time – or tap the button again to book anyway.";
      return;
    }
    if (flow) { ["team", "teamNames", "leadUid", "leadName"].forEach(function (k) { if (old) delete data[k]; }); if (!old) data.flow = "new"; }
    var btn = f.querySelector("button[type=submit]");
    btn.disabled = true;
    // upload new documents first
    var ids = [], names2 = [];
    var up = O.files.reduce(function (ch, fl, i) {
      return ch.then(function () {
        if (fl.id) { ids.push(fl.id); names2.push(fl.name); return; }
        btn.textContent = "Uploading " + (i + 1) + " of " + O.files.length + "…";
        var ref = db().collection("schedfiles").doc();
        return ref.set({ name: fl.name, mime: fl.mime || "", data: fl.data, ownerUid: u.uid, at: now() }).then(function () { O.fileCache[ref.id] = fl.data; ids.push(ref.id); names2.push(fl.name); });
      });
    }, Promise.resolve());
    var before = id ? (find(id) || {}) : {};
    up.then(function () {
      data.fileIds = ids; data.fileNames = names2;
      btn.textContent = "Saving…";
      if (id) {
        data.history = (before.history || []).concat([{ what: "Changed", by: u.name, at: now() }]);
        return db().collection("schedorders").doc(id).update(A.S.clean(data)).then(function () {
          (before.fileIds || []).forEach(function (fid) { if (ids.indexOf(fid) < 0) db().collection("schedfiles").doc(fid).delete().catch(function () {}); });
          return { id: id, no: before.no };
        });
      }
      Object.assign(data, { status: "scheduled", createdAt: now(), createdBy: u.name, createdByUid: u.uid,
        history: [{ what: "Booked" + (names.length ? " · team " + names.join(", ") : ""), by: u.name, at: now() }] });
      var ref = db().collection("schedorders").doc();
      return A.S.nextNo("whcounters", "sch-" + data.date.slice(0, 4), "SCH", data.date.slice(0, 4), ref, data).then(function (no) { return { id: ref.id, no: no }; });
    }).then(function (r) {
      var fresh = team.filter(function (x) { return (before.team || []).indexOf(x) < 0 && x !== u.uid; });
      var body = A.fmtDate(data.date) + (data.time ? " " + data.time : "") + " · " + whName(data.warehouse) + " · " + (data.customerName || "") +
        (data.containers.length ? " · " + data.containers.length + " container/truck" : "") + (data.totals.qty ? " · " + data.totals.qty + " pcs" : "");
      var kind = data.type === "visit" ? "📍 Site visit (" + purposeName(data.purpose).toLowerCase() + ")" : data.type === "out" ? "▲ Dispatch" : "▼ Receiving";
      if (data.type === "visit") body = A.fmtDate(data.date) + (data.time ? " " + data.time : "") + " · " + (data.customerName || "") + (data.siteAddress ? " · " + data.siteAddress : "");
      if (A.ping && fresh.length) A.ping(fresh, { title: kind + " – you are on the team", body: body, href: "#/sched/o/" + r.id });
      if (A.ping && !id && !flow) A.ping(["_office"], { title: kind + " booked: " + (data.customerName || ""), body: body, href: "#/sched/o/" + r.id });
      O.files = []; O.day = data.date;
      A.toast(id ? "Saved" : "Booked as " + r.no);
      location.hash = "#/sched/o/" + r.id;
      // the supervisor books for their own warehouse: straight to the team
      if (flow && !id && mineSup(data) && !isOwnerNow()) setTimeout(function () { var n = find(r.id); if (n && n.flow === "new" && location.hash === "#/sched/o/" + r.id) teamSheet(n); }, 900);
    }).catch(function (x) { btn.disabled = false; btn.textContent = id ? "Save" : "Book order"; msg.hidden = false; msg.textContent = A.S.friendly ? A.S.friendly(x).message || x.message : x.message; });
  }

  // ------------------------------------------------------------------ status, note, files

  function setStatus(o, st, note, extra) {
    var u = user(), f = { status: st, updatedAt: now(), history: (o.history || []).concat([{ what: step(st)[1], by: u.name, at: now(), note: note || "" }]) };
    if (st === "arrived") { f.arrivedAt = now(); f.arrivedBy = u.name; }
    if (st === "working") { f.startedAt = now(); f.startedBy = u.name; if (!o.arrivedAt) { f.arrivedAt = now(); f.arrivedBy = u.name; } }
    if (st === "done") { f.doneAt = now(); f.doneBy = u.name; }
    if (extra) Object.assign(f, extra);
    return db().collection("schedorders").doc(o.id).update(f).then(function () {
      if (A.ping && (st === "arrived" || st === "done")) {
        var to = [o.createdByUid, o.leadUid].filter(function (x, i, a) { return x && x !== u.uid && a.indexOf(x) === i; });
        if (to.length) A.ping(to, { title: (st === "arrived" ? (isVisit(o) ? "📍 At site: " : "🚚 Truck arrived: ") : "✅ Done: ") + (o.customerName || ""), body: [o.no, whName(o.warehouse), "by " + u.name].join(" · "), href: "#/sched/o/" + o.id });
      }
    });
  }
  function makeNote(o, lines) {
    if (!window.EZWh || !window.EZWh.prefill) { A.toast("Warehouse section not available"); return; }
    // 8.10 a customer order: the ordered goods come ready from the stock, shelf by shelf
    if (o.custOrderId && o.type === "out" && !lines) {
      window.EZCustOrders.lines(o).then(function (l) { makeNote(o, l); }, function () { A.toast("Couldn't read the stock – check the internet and try again."); });
      return;
    }
    if (o.custOrderId && !lines) lines = (o.items || []).map(function (it) { return Object.assign({ desc: it.desc, pkg: it.pk || it.pkg, qty: it.qty }, it.sku ? { sku: it.sku, per: it.per > 1 ? it.per : "", l: it.l || "", w: it.w || "", h: it.h || "", cbmEa: it.cbmEa || "" } : it.code ? { code: it.code } : {}); });
    if (lines && !lines.length) lines = null; // only a packing list file was sent
    var c0 = (o.containers || [])[0] || {};
    window.EZWh.prefill({ lines: lines || null,  type: o.type === "out" ? "out" : "in", schedId: o.id, schedNo: o.no, warehouse: o.warehouse, customerId: o.customerId, jobId: o.jobId,
      vehicleNo: c0.truck || "", containerNo: (o.containers || []).map(function (c) { return c.no; }).filter(Boolean).join(", "), customerRef: o.customerRef || o.no,
      driverName: c0.driver || "", notes: ["Schedule order " + (o.no || ""), o.notes].filter(Boolean).join(" – "),
      items: (o.items || []).map(function (it) { return { desc: it.desc, pkgText: it.pkg, qty: it.qty, l: it.l, w: it.w, h: it.h }; }) });
    if (o.status === "scheduled" || o.status === "arrived") setStatus(o, "working").catch(function () {});
    location.hash = "#/wh/new/" + (o.type === "out" ? "out" : "in") + "/" + (o.customerId || "");
  }
  function getFile(fid) {
    if (O.fileCache[fid]) return Promise.resolve(O.fileCache[fid]);
    return db().collection("schedfiles").doc(fid).get().then(function (s) { var d = s.exists ? s.data().data : null; if (d) O.fileCache[fid] = d; return d; });
  }
  function dataBlob(d) {
    var m = /^data:([^;,]*)(;base64)?,(.*)$/.exec(d || "");
    if (!m) return null;
    var bin = m[2] ? atob(m[3]) : decodeURIComponent(m[3]), a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return new Blob([a], { type: m[1] || "application/octet-stream" });
  }
  function addFiles(list) {
    var arr = Array.prototype.slice.call(list).slice(0, Math.max(0, MAX_FILES - O.files.length));
    if (!arr.length) { A.toast("Up to " + MAX_FILES + " documents"); return; }
    arr.reduce(function (ch, fl) {
      return ch.then(function () {
        if (/^image\//.test(fl.type)) return A.compressImage(fl, 1600, 600000).then(function (d) { O.files.push({ name: fl.name.replace(/\.\w+$/, "") + ".jpg", mime: "image/jpeg", data: d }); });
        if (fl.size > FILE_LIMIT) { A.toast(fl.name + " is too big (" + Math.round(fl.size / 1024) + " KB). Up to 650 KB – send a smaller copy or a photo."); return; }
        return new Promise(function (res) { var r = new FileReader(); r.onload = function () { O.files.push({ name: fl.name, mime: fl.type, data: r.result }); res(); }; r.onerror = function () { res(); }; r.readAsDataURL(fl); });
      });
    }, Promise.resolve()).then(drawFiles).catch(function (x) { A.toast(x.message); });
  }

  // ------------------------------------------------------------------ Excel / CSV packing list

  function u16(b, i) { return b[i] | (b[i + 1] << 8); }
  function u32(b, i) { return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0; }
  /** zip entries of an .xlsx: name → Uint8Array (stored or deflated, using the browser's DecompressionStream) */
  function unzip(buf) {
    var b = new Uint8Array(buf), eocd = -1;
    for (var i = b.length - 22; i >= Math.max(0, b.length - 70000); i--) if (u32(b, i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return Promise.reject(new Error("This is not an Excel (.xlsx) file."));
    var n = u16(b, eocd + 10), p = u32(b, eocd + 16), out = {}, jobs = [];
    for (var k = 0; k < n; k++) {
      var method = u16(b, p + 10), csize = u32(b, p + 20), nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), lho = u32(b, p + 42);
      var name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + xl + cl;
      if (!/^(xl\/(sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/sheet\d+\.xml)|word\/document\.xml)$/.test(name)) continue;
      var start = lho + 30 + u16(b, lho + 26) + u16(b, lho + 28), data = b.subarray(start, start + csize);
      jobs.push((function (nm, d, m) {
        if (m === 0) { out[nm] = d; return Promise.resolve(); }
        if (typeof DecompressionStream === "undefined") return Promise.reject(new Error("This phone can't read Excel files. Save it as CSV and try again."));
        return new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer().then(function (ab) { out[nm] = new Uint8Array(ab); });
      })(name, data, method));
    }
    return Promise.all(jobs).then(function () { return out; });
  }
  function xmlOf(u8) { return new DOMParser().parseFromString(new TextDecoder().decode(u8), "application/xml"); }
  function colNo(ref) { var m = /^([A-Z]+)/.exec(ref || ""), n = 0; if (!m) return -1; for (var i = 0; i < m[1].length; i++) n = n * 26 + m[1].charCodeAt(i) - 64; return n - 1; }
  function sharedOf(z) {
    var ss = [];
    if (z["xl/sharedStrings.xml"]) Array.prototype.forEach.call(xmlOf(z["xl/sharedStrings.xml"]).getElementsByTagName("si"), function (si) {
      ss.push(Array.prototype.map.call(si.getElementsByTagName("t"), function (t) { return t.textContent; }).join(""));
    });
    return ss;
  }
  /** 8.7.3: every sheet of an .xlsx with its name → [{name, rows}] (in the workbook's order) */
  function readXlsxBook(buf) {
    return unzip(buf).then(function (z) {
      var ss = sharedOf(z), rel = {}, out = [];
      if (z["xl/_rels/workbook.xml.rels"]) Array.prototype.forEach.call(xmlOf(z["xl/_rels/workbook.xml.rels"]).getElementsByTagName("Relationship"), function (x) {
        rel[x.getAttribute("Id")] = String(x.getAttribute("Target") || "").replace(/^\/?(xl\/)?/, "xl/");
      });
      if (z["xl/workbook.xml"]) Array.prototype.forEach.call(xmlOf(z["xl/workbook.xml"]).getElementsByTagName("sheet"), function (sh, i) {
        var id = sh.getAttribute("r:id") || sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
        var path = rel[id] || "xl/worksheets/sheet" + (i + 1) + ".xml";
        if (z[path]) out.push({ name: sh.getAttribute("name") || "Sheet" + (i + 1), rows: sheetRows(z[path], ss) });
      });
      return out;
    });
  }
  function readXlsx(buf) {
    return unzip(buf).then(function (z) {
      var ss = sharedOf(z);
      var sheet = z["xl/worksheets/sheet1.xml"] || z[Object.keys(z).filter(function (k) { return /worksheets\/sheet/.test(k); }).sort()[0]];
      if (!sheet) throw new Error("No sheet found in this Excel file.");
      return sheetRows(sheet, ss);
    });
  }
  function sheetRows(sheet, ss) {
      var rows = [];
      Array.prototype.forEach.call(xmlOf(sheet).getElementsByTagName("row"), function (r) {
        var line = [];
        Array.prototype.forEach.call(r.getElementsByTagName("c"), function (c) {
          var t = c.getAttribute("t"), v = c.getElementsByTagName("v")[0], is = c.getElementsByTagName("is")[0], val = "";
          if (t === "s" && v) val = ss[Number(v.textContent)] || "";
          else if (t === "inlineStr" && is) val = is.textContent;
          else if (v) val = v.textContent;
          var ci = colNo(c.getAttribute("r")); if (ci < 0) ci = line.length;
          // 8.9.223: a formula whose result was not saved in the file (made by another program) – ai.js gives it to Auto
          var fx = c.getElementsByTagName("f")[0];
          if (fx && val === "" && fx.textContent) (line.fx = line.fx || {})[ci] = "=" + fx.textContent;
          line[ci] = String(val).trim();
        });
        for (var i = 0; i < line.length; i++) if (line[i] === undefined) line[i] = "";
        line.no = Number(r.getAttribute("r")) || 0;
        if (line.some(function (x) { return x; })) rows.push(line);
      });
      return rows;
  }
  /** Word (.docx): the biggest table in the document, as rows of cell text */
  function readDocx(buf) {
    return unzip(buf).then(function (z) {
      if (!z["word/document.xml"]) throw new Error("This is not a Word (.docx) file.");
      var best = [];
      Array.prototype.forEach.call(xmlOf(z["word/document.xml"]).getElementsByTagName("w:tbl"), function (tb) {
        var rows = [];
        Array.prototype.forEach.call(tb.getElementsByTagName("w:tr"), function (tr) {
          var line = Array.prototype.map.call(tr.getElementsByTagName("w:tc"), function (tc) {
            return Array.prototype.map.call(tc.getElementsByTagName("w:t"), function (t) { return t.textContent; }).join("").trim();
          });
          if (line.some(function (x) { return x; })) rows.push(line);
        });
        if (rows.length > best.length) best = rows;
      });
      return best;
    });
  }
  function readCsv(text) {
    var rows = [], row = [], cur = "", q = false, sep = (text.split("\n")[0].match(/;/g) || []).length > (text.split("\n")[0].match(/,/g) || []).length ? ";" : ",";
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cur.trim()); cur = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cur.trim()); cur = ""; if (row.some(function (x) { return x; })) rows.push(row); row = []; }
      else cur += ch;
    }
    row.push(cur.trim()); if (row.some(function (x) { return x; })) rows.push(row);
    return rows;
  }
  var FIELDS = [["desc", "Description", /desc|item|product|goods|commodity|material|article|name|sku|part/i], ["pkg", "Package", /pkg|package|packing|pack type|uom|unit type|type/i],
    ["qty", "Quantity", /qty|quantity|pcs|pieces|count|units|no\.? ?of|nos|ctns|cartons|pallets/i], ["l", "Length cm", /^l$|length|len\b/i], ["w", "Width cm", /^w$|width|wid\b/i],
    ["h", "Height cm", /^h$|height|hgt|ht\b/i], ["cbm", "CBM", /cbm|volume|m3|m³|cubic/i], ["weight", "Weight kg", /weight|kg|gross|nett?\b/i]];
  /** the heading row is the row with the most recognised headings in the first 15 (packing lists often start with a title);
   *  when several columns fit a heading, the data decides: text for description / package, numbers for the rest */
  function numShare(rows, at, ci) {
    var vals = rows.slice(at + 1, at + 21).map(function (r) { return String(r[ci] || "").trim(); }).filter(Boolean);
    if (!vals.length) return 0;
    return vals.filter(function (v) { return /^-?[\d.,]+$/.test(v); }).length / vals.length;
  }
  function guess(rows) {
    var best = { at: -1, map: {}, n: 0 };
    rows.slice(0, 15).forEach(function (r, ri) {
      var map = {}, used = {}, n = 0;
      FIELDS.forEach(function (f) {
        var text = f[0] === "desc" || f[0] === "pkg", pick = -1, score = -1;
        for (var ci = 0; ci < r.length; ci++) {
          var h = String(r[ci] || "");
          if (used[ci] || !h || h.length > 40 || !f[2].test(h)) continue;
          var ns = numShare(rows, ri, ci), sc = (text ? 1 - ns : ns) + (f[0] === "desc" && /desc/i.test(h) ? 1 : 0);
          if (sc > score) { score = sc; pick = ci; }
        }
        if (pick >= 0) { map[f[0]] = pick; used[pick] = 1; n++; }
      });
      if (n >= 2 && n > best.n) best = { at: ri, map: map, n: n };
    });
    if (best.at < 0) best = { at: -1, map: { desc: 0, qty: 1 } };
    return best;
  }
  function impLines() {
    var I = O.imp; if (!I) return [];
    return I.rows.slice(I.at + 1).map(function (r) {
      var it = {};
      FIELDS.forEach(function (f) { var ci = I.map[f[0]]; it[f[0]] = ci >= 0 && ci !== undefined && ci !== "" ? r[ci] || "" : ""; });
      ["qty", "l", "w", "h", "cbm", "weight"].forEach(function (k) { var n = parseFloat(String(it[k]).replace(/,/g, "")); it[k] = isNaN(n) ? 0 : n; });
      it.cbm = lineCbm(it);
      return it;
    }).filter(function (it) { return it.desc && !/^\s*(grand\s*|sub\s*)?total\b/i.test(it.desc); });
  }
  function importSheet() {
    var I = O.imp, lines = impLines();
    var cols = (I.rows[I.at] || I.rows[0] || []).map(function (h, i) { return I.at >= 0 ? (h || "Column " + (i + 1)) : "Column " + String.fromCharCode(65 + i) + (h ? " (" + String(h).slice(0, 18) + ")" : ""); });
    A.sheet('<h2 style="margin:0 0 4px">Read the packing list</h2><p class="sub">' + e(I.name) + " · " + lines.length + ' lines found. Check the columns – change any that are wrong.</p>' +
      '<div class="sch-map">' + FIELDS.map(function (f) {
        return '<label>' + e(f[1]) + '<select data-sa-map="' + f[0] + '"><option value="">— none —</option>' + cols.map(function (c, i) { return '<option value="' + i + '"' + (I.map[f[0]] === i ? " selected" : "") + ">" + e(c) + "</option>"; }).join("") + "</select></label>";
      }).join("") + "</div>" +
      '<div class="card flush table-wrap" style="margin:10px 0;max-height:240px;overflow:auto" id="sch-prev"></div>' +
      '<label class="check"><input type="checkbox" id="sch-keep" checked><span>Also keep this file with the order</span></label>' +
      '<div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Cancel</button><button class="btn primary" id="sch-use">Use these lines</button></div>', function (box, close) {
      function prev() {
        var l = impLines();
        box.querySelector("#sch-prev").innerHTML = '<table class="table"><thead><tr><th>Description</th><th>Pkg</th><th class="num">Qty</th><th class="num">L×W×H</th><th class="num">CBM</th><th class="num">kg</th></tr></thead><tbody>' +
          l.slice(0, 30).map(function (it) { return "<tr><td>" + e(it.desc) + "</td><td>" + e(it.pkg) + '</td><td class="num">' + (it.qty || "") + '</td><td class="num">' + (it.l ? [it.l, it.w, it.h].join("×") : "") + '</td><td class="num">' + (it.cbm ? n3(it.cbm) : "") + '</td><td class="num">' + (it.weight || "") + "</td></tr>"; }).join("") +
          (l.length > 30 ? '<tr><td colspan="6" class="sub">+ ' + (l.length - 30) + " more lines</td></tr>" : "") + "</tbody></table>";
        box.querySelector("#sch-use").textContent = "Use these " + l.length + " lines";
      }
      prev();
      box.addEventListener("change", function (ev) {
        var k = ev.target.getAttribute && ev.target.getAttribute("data-sa-map");
        if (k) { O.imp.map[k] = ev.target.value === "" ? undefined : Number(ev.target.value); prev(); }
      });
      box.querySelector("#sch-use").addEventListener("click", function () {
        var l = impLines(), wrap = document.getElementById("sch-items");
        if (!l.length) { A.toast("No lines – choose the Description column"); return; }
        if (wrap) {
          // empty lines are replaced; lines already typed stay
          wrap.querySelectorAll(".sch-item").forEach(function (r) { var d = r.querySelector('[data-i="desc"]'), q = r.querySelector('[data-i="qty"]'); if (!d.value.trim() && !q.value.trim()) r.remove(); });
          wrap.insertAdjacentHTML("beforeend", l.map(itemRow).join(""));
        }
        if (box.querySelector("#sch-keep").checked && O.imp.data && O.files.length < MAX_FILES) { O.files.push({ name: O.imp.name, mime: O.imp.mime, data: O.imp.data }); drawFiles(); }
        showTot(); close(); A.toast(l.length + " lines added from " + O.imp.name);
      });
    });
  }
  /** a file that can't be read line by line (PDF, photo, old .doc / .xls) is kept with the order as the packing list */
  function attachOnly(fl, why) {
    if (O.files.length >= MAX_FILES) { A.toast("Up to " + MAX_FILES + " documents"); return; }
    addFiles([fl]);
    setTimeout(function () {
      A.sheet('<h2 style="margin:0 0 6px">📎 Packing list attached</h2><p class="sub">' + e(fl.name) + " is kept with the order under Customer documents. " + e(why) +
        '</p><div class="btn-row"><button class="btn primary" data-close>OK, I will type the lines</button></div>');
    }, 300);
  }
  function loadSheet(fl) {
    var nm = fl.name || "", isCsv = /\.csv$/i.test(nm) || fl.type === "text/csv", isDocx = /\.docx$/i.test(nm);
    if (/^image\//.test(fl.type) || /\.(jpe?g|png|heic|webp|gif)$/i.test(nm)) return attachOnly(fl, "A photo can't be read by the app – type the lines below from it (open it any time from the order).");
    if (/\.pdf$/i.test(nm) || fl.type === "application/pdf") return attachOnly(fl, "A PDF can't be read line by line – type the lines below from it. Tip: ask the customer for the Excel copy and it fills in by itself.");
    if (/\.xls$/i.test(nm)) return attachOnly(fl, "Old .xls files can't be read – save it as .xlsx in Excel and upload again to fill the lines by themselves.");
    if (/\.doc$/i.test(nm)) return attachOnly(fl, "Old .doc files can't be read – save it as .docx in Word and upload again to fill the lines by themselves.");
    if (!isCsv && !isDocx && !/\.xlsx$/i.test(nm) && !/\.txt$/i.test(nm)) return attachOnly(fl, "This kind of file can't be read line by line – type the lines below.");
    var rd = new FileReader();
    rd.onload = function () {
      var buf = rd.result;
      (isCsv || /\.txt$/i.test(nm) ? Promise.resolve(readCsv(new TextDecoder().decode(new Uint8Array(buf)))) : isDocx ? readDocx(buf) : readXlsx(buf)).then(function (rows) {
        if (!rows.length) { if (isDocx) { attachOnly(fl, "No table found in this Word file – type the lines below from it."); return; } throw new Error("The sheet is empty."); }
        var g = guess(rows);
        O.imp = { name: fl.name, mime: fl.type, rows: rows, at: g.at, map: g.map, data: null };
        if (fl.size <= FILE_LIMIT) { var r2 = new FileReader(); r2.onload = function () { O.imp.data = r2.result; }; r2.readAsDataURL(fl); }
        importSheet();
      }).catch(function (x) { A.toast("Couldn't read " + fl.name + ": " + x.message); });
    };
    rd.readAsArrayBuffer(fl);
  }

  // ------------------------------------------------------------------ PDF / Excel

  function orderPdf(o, share) {
    if (isVisit(o)) {
      A.toast("Making the report…");
      Promise.all((o.photoIds || []).map(vphoto)).then(function (ph) {
        var ck = o.check || {};
        var blob = A.P.buildSiteVisit(o, { purpose: purposeName(o.purpose), branch: whName(o.warehouse), status: step(o.status)[1] === "Truck arrived" ? "At site" : step(o.status)[1],
          arrived: o.arrivedAt ? hhmm(o.arrivedAt) + (delayText(o) ? " (" + delayText(o) + ")" : "") : "", left: o.doneAt ? hhmm(o.doneAt) : "", onSite: turnaround(o) !== null ? dur(turnaround(o)) : "",
          gps: gpsText(o).replace(/[✓⚠]\s?/g, ""), checks: checksOf(o).map(function (q) { return [q[1], ck[q[0]] === undefined ? "" : String(ck[q[0]])]; }) }, A.C, ph.filter(Boolean)).output("blob");
        var nm = (o.no || "Site visit") + " " + (o.customerName || "") + ".pdf";
        if (share) A.shareFile(blob, nm, "Site visit " + (o.no || "")); else A.saveFile(blob, nm);
      }).catch(function (x) { A.toast("Couldn't make the PDF: " + x.message); });
      return;
    }
    try {
      var blob = A.P.buildSchedOrder(o, { warehouse: whName(o.warehouse), status: stText(o), out: gateOut(o), turn: turnaround(o), work: workMin(o), workEnd: workEnd(o) }, A.C).output("blob"), nm = (o.no || "Schedule order") + " " + (o.customerName || "") + ".pdf";
      if (share) A.shareFile(blob, nm, (o.type === "out" ? "Dispatch " : "Receiving ") + (o.no || "")); else A.saveFile(blob, nm);
    } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
  }
  function weekList() {
    var d = O.week || [A.today()];
    return sortO(O.list.filter(function (o) { return o.date >= d[0] && o.date <= d[d.length - 1] && (O.wh === "all" || o.warehouse === O.wh) && (O.f === "all" || o.type === O.f); }));
  }
  function weekPdf(share) {
    var d = O.week || [A.today()], list = weekList(), label = A.fmtDate(d[0]) + " – " + A.fmtDate(d[d.length - 1]);
    try {
      var blob = A.P.buildSchedule({ label: label, wh: O.wh === "all" ? "All warehouses" : whName(O.wh), by: user().name, rows: list.map(function (o) {
        return { date: A.fmtDate(o.date), time: o.time || "", type: isVisit(o) ? "VISIT" : o.type === "out" ? "OUT" : "IN", no: o.no || "", customer: o.customerName || "", wh: isVisit(o) ? (o.siteAddress || "site") : whName(o.warehouse),
          ctrs: isVisit(o) ? purposeName(o.purpose) : ctrs(o).join(", "), qty: (o.totals || {}).qty || 0, cbm: (o.totals || {}).cbm || 0, team: (o.teamNames || []).join(", "), status: stText(o) };
      }) }, A.C).output("blob");
      if (share) A.shareFile(blob, "Schedule " + d[0] + ".pdf", "Schedule · " + label); else A.saveFile(blob, "Schedule " + d[0] + ".pdf");
    } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
  }
  function weekXlsx() {
    if (!window.EZBackup) { A.toast("Excel writer not loaded"); return; }
    var list = weekList(), head1 = ["No", "Date", "Time", "IN/OUT", "Warehouse", "Customer", "Job order", "Customer ref", "Containers / trucks", "Lines", "Qty", "CBM", "kg", "Team", "Responsible", "Forklifts", "Labour", "Status", "Goods note", "Booked by", "Kind of goods", "Goods temp °C", "Truck arrived", "Loading / offloading start", "Loading / offloading finished", "Loading / offloading min", "Truck left"];
    var head2 = ["Order no", "Date", "Customer", "#", "Description", "Package", "Qty", "L cm", "W cm", "H cm", "CBM", "kg"];
    var lines = [head2];
    list.forEach(function (o) { (o.items || []).forEach(function (it, i) { lines.push([o.no || "", o.date, o.customerName || "", i + 1, it.desc || "", it.pkg || "", it.qty || 0, it.l || "", it.w || "", it.h || "", it.cbm || 0, it.weight || ""]); }); });
    var blob = window.EZBackup.xlsx([{ name: "Schedule", rows: [head1].concat(list.map(function (o) {
      var t = o.totals || {};
      return [o.no || "", o.date, o.time || "", isVisit(o) ? "VISIT" : o.type === "out" ? "OUT" : "IN", isVisit(o) ? "Site: " + (o.siteAddress || "") : whName(o.warehouse), o.customerName || "", o.jobNo || "", o.customerRef || "", isVisit(o) ? purposeName(o.purpose) : ctrs(o).join(", "), t.lines || (o.items || []).length,
        t.qty || 0, t.cbm || 0, t.weight || 0, (o.teamNames || []).join(", "), o.leadName || "", o.forklifts || "", o.labour || "", stText(o), o.moveNo || "", o.createdBy || "", goodsK(o), hasT(o) ? o.goodsTemp : "", o.arrivedAt ? hhmm(o.arrivedAt) : "", o.startedAt ? hhmm(o.startedAt) : "", o.startedAt && workEnd(o) ? hhmm(workEnd(o)) : "", workMin(o) === null ? "" : workMin(o), gateOut(o) ? hhmm(gateOut(o)) : ""];
    })) }, { name: "Goods lines", rows: lines }]);
    A.saveFile(blob, "Schedule " + ((O.week || [A.today()])[0]) + ".xlsx");
  }

  // ------------------------------------------------------------------ events

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-sa]");
    if (!el || !A) return;
    var a = el.getAttribute("data-sa"), v = el.getAttribute("data-v"), o = find(el.getAttribute("data-id"));
    if (a === "day") { O.day = v; A.route(); }
    else if (a === "wk") { O.day = addDays(O.day || A.today(), Number(v)); A.route(); }
    else if (a === "today") { O.day = A.today(); A.route(); }
    else if (a === "f") { O.f = v; A.route(); }
    else if (a === "ctr-add") { document.getElementById("sch-ctrs").insertAdjacentHTML("beforeend", ctrRow({})); }
    else if (a === "ctr-del") { el.closest(".sch-ctr").remove(); }
    else if (a === "item-add") { document.getElementById("sch-items").insertAdjacentHTML("beforeend", itemRow({})); }
    else if (a === "item-del") { el.closest(".sch-item").remove(); showTot(); }
    else if (a === "f-del") { O.files.splice(Number(el.getAttribute("data-i")), 1); drawFiles(); }
    else if (a === "st" && o && v === "working" && cold(o)) tempSheet(o, true);
    else if (a === "gtemp" && o) tempSheet(o);
    else if (a === "fin" && o) finSheet(o);
    else if (a === "truck" && o) truckSheet(o);
    else if (a === "st" && o) { setStatus(o, v).then(function () { A.toast(step(v)[1]); }).catch(function (x) { A.toast(A.S.friendly(x).message); }); }
    else if (a === "note" && o) makeNote(o);
    else if (a === "v-arrive" && o) arriveVisit(o);
    else if (a === "v-prop" && o) toProposal(o);
    else if (a === "vph-del") { O.vph.splice(Number(el.getAttribute("data-i")), 1); drawVph(); }
    else if (a === "sv-clear" && O.pad) O.pad.clear();
    else if ((a === "opdf" || a === "opdf-share") && o) orderPdf(o, a === "opdf-share");
    else if (a === "pdf" || a === "pdf-share") weekPdf(a === "pdf-share");
    else if (a === "xlsx") weekXlsx();
    else if (a === "fopen" || a === "fshare") {
      var nm = el.getAttribute("data-n") || "document";
      getFile(el.getAttribute("data-id")).then(function (d) {
        if (!d) { A.toast("Document not found"); return; }
        if (/^data:image\//.test(d) && a === "fopen") { A.sheet('<img class="wh-ph-big" alt="" src="' + d + '"><div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Close</button></div>'); return; }
        var b = dataBlob(d); if (!b) return;
        if (a === "fshare") A.shareFile(b, nm, nm); else A.saveFile(b, nm);
      }).catch(function (x) { A.toast(A.S.friendly(x).message); });
    }
    else if (a === "cancel" && o && o.flow) co().ui.reason(cu(o), "s_cancel", "Cancel this order?", "Why?", "Cancel order", "Order cancelled");
    else if (a === "reopen" && o && o.flow) { el.disabled = true; call("reopen", { id: o.id }).then(function () { A.toast("Open again – give a team"); }, function (x) { el.disabled = false; A.toast(x.message, 6000); }); }
    else if (a === "cancel" && o) {
      A.sheet('<h2 style="margin:0 0 8px">Cancel this order?</h2><p class="sub">' + e((o.no || "") + " · " + (o.customerName || "")) + '</p><div class="field"><label for="f-scn">Why (optional)</label><input id="f-scn"></div>' +
        '<div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="sch-cn">Cancel order</button></div>', function (box, close) {
        box.querySelector("#sch-cn").addEventListener("click", function () {
          var note = box.querySelector("#f-scn").value.trim();
          db().collection("schedorders").doc(o.id).update({ status: "cancelled", cancelNote: note, updatedAt: now(), history: (o.history || []).concat([{ what: "Cancelled", by: user().name, at: now(), note: note }]) })
            .then(function () { close(); A.toast("Order cancelled"); if (A.ping && (o.team || []).length) A.ping(o.team.filter(function (x) { return x !== user().uid; }), { title: "Cancelled: " + (o.customerName || "") + " " + A.fmtDate(o.date), body: (o.no || "") + (note ? " · " + note : ""), href: "#/sched/o/" + o.id }); })
            .catch(function (x) { A.toast(A.S.friendly(x).message); });
        });
      });
    }
    // 8.6.12 (owner): the customer moved the booking to another day – new date / time, the reason, history, the team and the office are told
    else if (a === "postpone" && o) {
      if (o.truckOutAt || o.moveId) { A.toast(o.truckOutAt ? "The truck already left – this job can't be postponed." : "The goods note is already made – this job can't be postponed."); return; }
      var tmr = addDays(o.date > A.today() ? o.date : A.today(), 1);
      A.sheet('<h2 style="margin:0 0 6px">⏩ Postpone</h2><p class="sub">' + e((o.no || "") + " · " + (o.customerName || "")) + " · now " + e(A.fmtDate(o.date)) + (o.time ? " " + e(o.time) : "") + "</p>" +
        '<div class="btn-row" style="margin:0 0 10px"><button type="button" class="chip" data-pp="1">Tomorrow</button><button type="button" class="chip" data-pp="2">In 2 days</button><button type="button" class="chip" data-pp="7">Next week</button></div>' +
        '<div class="grid2">' + A.field("pp-date", "New date", "date", tmr, 'required min="' + e(A.today()) + '"') + A.field("pp-time", "Time", "time", o.time || "", "") + "</div>" +
        '<div class="field"><label for="f-pp-why">Why</label><input id="f-pp-why" list="pp-whys" placeholder="e.g. Customer asked to come tomorrow"><datalist id="pp-whys">' +
        ["Customer asked to postpone", "Truck / container not ready", "Customs clearance not done", "Documents not ready", "No space / team busy", "Weather"].map(function (w) { return "<option>" + e(w) + "</option>"; }).join("") + "</datalist></div>" +
        '<div id="pp-msg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="pp-go">⏩ Postpone</button></div>', function (box, close) {
        box.querySelectorAll("[data-pp]").forEach(function (c) { c.addEventListener("click", function () { box.querySelector("#f-pp-date").value = addDays(A.today(), Number(c.getAttribute("data-pp"))); }); });
        box.querySelector("#pp-go").addEventListener("click", function () {
          var d = box.querySelector("#f-pp-date").value, tm = box.querySelector("#f-pp-time").value, why = box.querySelector("#f-pp-why").value.trim(), m = box.querySelector("#pp-msg");
          if (!d || d < A.today()) { m.hidden = false; m.textContent = "Please choose the new date (today or later)."; return; }
          if (d === o.date && tm === (o.time || "")) { m.hidden = false; m.textContent = "That is the same date and time."; return; }
          var cb = o.type === "visit" ? null : taken(o.warehouse, d, tm, o.id), me2 = this;
          if (cb && me2.getAttribute("data-cust") !== cb.id + d + tm) { me2.setAttribute("data-cust", cb.id + d + tm); m.hidden = false; m.textContent = "⚠ " + cb.txt + " (1 hour). Choose another time – or tap Postpone again to go on."; return; }
          var what = "Postponed " + A.fmtDate(o.date) + (o.time ? " " + o.time : "") + " → " + A.fmtDate(d) + (tm ? " " + tm : "");
          // 8.9.221 a job that already started begins again from the truck arrival on the new day: no old times stay on it
          var again = o.arrivedAt || o.startedAt || o.workEndAt ? { arrivedAt: null, arrivedBy: "", startedAt: null, startedBy: "", workEndAt: null, workEndBy: "", goodsTemp: null, goodsTempAt: null, goodsTempBy: "" } : {};
          db().collection("schedorders").doc(o.id).update(Object.assign(again, { date: d, time: tm, status: "scheduled", postponedFrom: o.postponedFrom || o.date, postponed: (Number(o.postponed) || 0) + 1, postponeNote: why,
            postponedAt: now(), postponedBy: user().name, updatedAt: now(), history: (o.history || []).concat([{ what: what, by: user().name, at: now(), note: why }]) }))
            .then(function () {
              close(); A.toast("Moved to " + A.fmtDate(d));
              var to = (o.team || []).concat(o.leadUid ? [o.leadUid] : []).concat(o.createdByUid ? [o.createdByUid] : []).filter(function (x, i, arr) { return x && x !== user().uid && arr.indexOf(x) === i; });
              if (A.ping) A.ping(to.concat(["_office"]), { title: "⏩ Postponed: " + (o.customerName || "") + " → " + A.fmtDate(d) + (tm ? " " + tm : ""), body: [o.no, "was " + A.fmtDate(o.date), why, "by " + user().name].filter(Boolean).join(" · "), href: "#/sched/o/" + o.id });
            })
            .catch(function (x) { A.toast(A.S.friendly(x).message); });
        });
      });
    }
    else if (a === "reopen" && o) {
      db().collection("schedorders").doc(o.id).update({ status: "scheduled", updatedAt: now(), history: (o.history || []).concat([{ what: "Reopened", by: user().name, at: now() }]) }).catch(function (x) { A.toast(A.S.friendly(x).message); });
    }
    else if (a === "del" && o) {
      A.sheet('<h2 style="margin:0 0 8px">Delete this order?</h2><p class="sub">' + e((o.no || "") + " · " + (o.customerName || "")) + '</p><div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="sch-dl">Delete</button></div>', function (box, close) {
        box.querySelector("#sch-dl").addEventListener("click", function () {
          (o.fileIds || []).forEach(function (fid) { db().collection("schedfiles").doc(fid).delete().catch(function () {}); });
          db().collection("schedorders").doc(o.id).delete().then(function () { close(); A.toast("Deleted"); location.hash = "#/sched"; }).catch(function (x) { A.toast(A.S.friendly(x).message); });
        });
      });
    }
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!A || !t.getAttribute) return;
    if (t.getAttribute("data-sa-wh")) { O.wh = t.value; A.route(); }
    else if (t.getAttribute("data-sa-file") && t.files && t.files.length) { addFiles(t.files); t.value = ""; }
    else if (t.getAttribute("data-sa-xl") && t.files && t.files[0]) { loadSheet(t.files[0]); t.value = ""; }
    else if (t.name === "goods" && t.form && t.form.id === "sch-form") t.form.querySelectorAll(".sch-gk label").forEach(function (l) { l.classList.toggle("on", l.querySelector("input").checked); });
    else if (t.name === "type" && t.form && t.form.id === "sch-form") {
      t.form.querySelectorAll(".sch-type label").forEach(function (l) { l.classList.toggle("on", l.querySelector("input").checked); });
      t.form.setAttribute("data-kind", t.value === "visit" ? "visit" : "goods");
    }
    else if (t.getAttribute("data-sa-vph") && t.files && t.files.length) {
      var fl = Array.prototype.slice.call(t.files).slice(0, Math.max(0, MAX_VPH - (O.vph || []).length));
      fl.reduce(function (ch, f2) { return ch.then(function () { return A.compressImage(f2, 1280, 300000).then(function (d) { O.vph.push(d); drawVph(); }); }); }, Promise.resolve()).catch(function (x) { A.toast(x.message); });
      t.value = "";
    }
    else if (t.id === "f-scust") { var j = document.getElementById("f-sjob"); if (j) j.innerHTML = jobOpts(t.value, ""); }
  });
  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (!A || !t.getAttribute) return;
    if (t.getAttribute("data-i")) showTot();
    if (t.getAttribute("data-sa-find")) { var q = t.value.toLowerCase(); document.querySelectorAll("#sch-form .pick-list .pick").forEach(function (p) { p.hidden = q && p.textContent.toLowerCase().indexOf(q) < 0; }); }
  });
  document.addEventListener("submit", function (ev) {
    if (ev.target.id === "sch-form") { ev.preventDefault(); save(ev.target); }
    if (ev.target.id === "sv-form") { ev.preventDefault(); saveVisit(ev.target); }
  });

  // ------------------------------------------------------------------ registration

  // shared with the customer movement ledger import (ledger.js)
  /** 8.9.85: Word (.docx) → plain text, one line per paragraph (contracts) */
  function docxText(buf) {
    return unzip(buf).then(function (z) {
      if (!z["word/document.xml"]) throw new Error("This is not a Word (.docx) file.");
      return Array.prototype.map.call(xmlOf(z["word/document.xml"]).getElementsByTagName("w:p"), function (p) {
        return Array.prototype.map.call(p.getElementsByTagName("w:t"), function (t) { return t.textContent; }).join("");
      }).join("\n");
    });
  }
  window.EZSheet = { xlsx: readXlsx, book: readXlsxBook, csv: readCsv, docx: readDocx, docxText: docxText, guess: guess };

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      sched: function (parts) {
        A = window.EZApp;
        if (parts[1] === "o") return viewOrder(parts[2]);
        if (parts[1] === "new") return viewForm(null, parts[2], parts[3]);
        if (parts[1] === "visit") return viewVisitReport(parts[2]);
        if (parts[1] === "edit") return viewForm(parts[2]);
        return viewList();
      }
    },
    menu: function () {
      A = window.EZApp;
      if (!canSee() && !O.list.length) return [];
      var n = O.list.filter(function (o) { return o.date === A.today() && open(o); }).length;
      return [{ href: "#/sched", label: "Schedule orders", icon: A.ICON.calendar || A.ICON.clock, note: "Receiving and dispatch booked ahead", badge: n || "" }];
    },
    dash: function () {
      A = window.EZApp;
      if (!canSee()) return null;
      var td = A.today(), l = O.list.filter(function (o) { return o.date === td && o.status !== "cancelled"; }), op = l.filter(open);
      var lt = O.list.filter(late);
      return {
        tiles: [{ key: "sched", label: "Scheduled today", value: op.length + " / " + l.length, unit: "open", note: [l.filter(function (o) { return o.type === "in"; }).length + " IN", l.filter(function (o) { return o.type === "out"; }).length + " OUT", l.filter(isVisit).length ? l.filter(isVisit).length + " visits" : "", lt.length ? lt.length + " late" : ""].filter(Boolean).join(" · "), href: "#/sched", icon: "calendar", tone: lt.length ? "bad" : "" }],
        actions: lt.length ? [{ n: lt.length, text: "schedule order" + (lt.length > 1 ? "s" : "") + " not finished", href: "#/sched", tone: "bad", icon: "calendar" }] : [],
        feed: O.list.filter(function (o) { return o.arrivedAt && A.dateOf(o.arrivedAt) === td; }).map(function (o) {
          return isVisit(o) ? { at: o.arrivedAt, icon: "📍", tone: "", text: "At site: " + (o.customerName || "") + " · " + purposeName(o.purpose), href: "#/sched/o/" + o.id } :
            { at: o.arrivedAt, icon: "🚚", tone: o.type === "out" ? "out" : "in", text: "Truck arrived: " + (o.customerName || "") + " · " + whName(o.warehouse), href: "#/sched/o/" + o.id };
        }),
        quick: canBook() ? [{ href: "#/sched/new", label: "Schedule order", icon: "calendar" }] : []
      };
    },
    banners: function () {
      A = window.EZApp;
      if (!canSee() || A.isOffice()) return ""; // the office sees it in the dashboard header
      var now = new Date();
      return '<div class="ops-hero"><div class="ops-top"><div><div class="ops-eyebrow">Operations schedule</div><h1>' + e(now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })) + "</h1></div>" +
        '<span class="ops-live"><i></i>Live</span></div>' + hero() + "</div>";
    },
    notify: function () {
      A = window.EZApp;
      var me = user().uid, todo_ = [], events = [];
      var mine = O.list.filter(function (o) { return onTeam(o) && open(o) && o.date <= A.today() && !o.flow; }).length, wt = O.list.filter(todo).length;
      if (wt) todo_.push({ n: wt, text: wt > 1 ? "schedule jobs waiting for you" : "schedule job waiting for you", href: "#/sched" });
      if (mine) todo_.push({ n: mine, text: mine > 1 ? "schedule orders for your team today" : "schedule order for your team today", href: "#/sched" });
      O.list.forEach(function (o) {
        if (onTeam(o) && o.createdByUid !== me && o.createdAt) events.push({ at: o.createdAt, icon: o.type === "out" ? "▲" : "▼", text: "You are on the team: " + (o.customerName || "") + " " + A.fmtDate(o.date) + (o.time ? " " + o.time : ""), href: "#/sched/o/" + o.id });
        if (o.doneAt && o.createdByUid === me && o.doneBy !== user().name) events.push({ at: o.doneAt, icon: "✅", text: "Done: " + (o.customerName || "") + " " + (o.no || ""), href: "#/sched/o/" + o.id });
      });
      return { todo: todo_, events: events };
    },
    afterRender: function () {
      A = window.EZApp; drawFiles(); showTot(); drawVph();
      var sg = document.getElementById("sv-sig");
      if (sg && !sg.getAttribute("data-on")) { sg.setAttribute("data-on", "1"); O.pad = A.signaturePad(sg); }
      document.querySelectorAll("img[data-svph]:not([src])").forEach(function (img) { vphoto(img.getAttribute("data-svph")).then(function (d) { if (d) img.src = d; }); });
    },
    holdRefresh: function (hash) { return /^#\/sched\/(new|edit|visit)\b/.test(hash); },
    subscribe: function (st, add) {
      window.EZSched = { hero: hero, canBook: canBook, waitCard: waitCard, temp: function (id) { var o = find(id); return o && hasT(o) ? o.goodsTemp : null; }, driver: function (id) { var o = find(id); return o && o.drvSig ? { name: o.drvName || "", sig: o.drvSig } : null; }, biz: function (ym) {
        // 8.9.136 business dashboard: operations of a month (cancelled left out)
        if (!O.loaded) return null;
        var l = O.list.filter(function (o) { return String(o.date || "").slice(0, 7) === ym && o.status !== "cancelled"; }), k = weekKpis(l.filter(function (o) { return o.type !== "visit"; }));
        var c = function (f) { return l.filter(f).length; };
        return { n: l.length, inN: c(function (o) { return o.type === "in"; }), outN: c(function (o) { return o.type === "out"; }), visit: c(function (o) { return o.type === "visit"; }), working: c(function (o) { return open(o) && o.status !== "scheduled" && !late(o); }), lateM: l.filter(late).length,
          done: c(fdone), late: O.list.filter(late).length, onTime: k.onTime, avgTurn: k.avgTurn };
      } };
      A = window.EZApp;
      O.list = []; O.loaded = false;
      var from = A.dateOf(Date.now() - 60 * 864e5);
      var q = canSee() ? db().collection("schedorders").where("date", ">=", from) : db().collection("schedorders").where("team", "array-contains", user().uid);
      O.sheet = {};
      add(db().collection("settings").doc("schedsheet").onSnapshot(function (d) { O.sheet = d.exists ? d.data() : {}; A.refresh(); }, function () {}));
      add(q.onSnapshot(function (s) {
        O.list = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        O.loaded = true; A.refresh();
      }, function () { O.loaded = true; A.refresh(); }));
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
