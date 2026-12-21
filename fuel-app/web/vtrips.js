/*
 * 8.9.64 Vehicle trips – who has which company vehicle, scanned out and back with a QR sticker
 * (owner: "every vehicle gets a barcode sticker; the driver scans it with his phone, the app registers he took the van at this time with the
 *  starting mileage; display the vehicle and its mileage").
 *  - vehicles/{id}.use = {tripId, uid, name, at, km} while the vehicle is out (null when it is in the yard).
 *  - vtrips/{id}: vehicleId, plate, vname, driverUid, driverName, status out | back, outAt, outDate, startKm, outLoc, outNote,
 *    inAt, inDate, endKm, km, inLoc, inNote, closedBy / closedByUid (handover or office), handover.
 *  - QR sticker = app link #/scan/v/<vehicleId> (a normal phone camera opens the app too); scanning opens #/vt/v/<vehicleId>.
 */
(function () {
  "use strict";

  var A;
  var T = { trips: [], loaded: false, tab: "out", month: "", veh: "all" };
  var JUMP = 1500;

  function e(s) { return A.esc(s); }
  function user() { return A.st.user || {}; }
  function db() { return A.S.db(); }
  function isOffice() { return A.isOffice(); }
  function veh(id) { return window.EZVeh ? EZVeh.find(id) : null; }
  function vehs() { return window.EZVeh ? EZVeh.list() : []; }
  function vname(v) { return v ? [v.model, v.type].filter(Boolean)[0] || "" : ""; }
  function km(n) { return (Number(n) || 0).toLocaleString() + " km"; }
  function dur(ms) { var m = Math.max(0, Math.round(ms / 60000)); return A.hm(m); }
  function when(ms) { return ms ? (A.dateOf(ms) === A.today() ? "" : A.fmtDate(A.dateOf(ms)) + " ") + A.clock(ms) : ""; }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function canUse() { var u = user(); return !!u.uid && u.active === true && !A.isMgmt(u); }
  function openTrips() { return T.trips.filter(function (t) { return t.status === "out"; }); }
  function myOpen() { var me = user().uid; return openTrips().filter(function (t) { return t.driverUid === me; })[0] || null; }
  /** The open trip of a vehicle (vtrips first, else the vehicle's own `use` mirror). */
  function tripOf(v) {
    var t = openTrips().filter(function (x) { return x.vehicleId === v.id; })[0];
    if (t) return t;
    return v.use && v.use.uid ? { id: v.use.tripId, vehicleId: v.id, driverUid: v.use.uid, driverName: v.use.name, outAt: v.use.at, startKm: v.use.km, status: "out", plate: v.plate } : null;
  }
  /** The vehicle's last known km: its odometer (fuel bills, services) and every trip's start / end km. */
  function lastKm(v) {
    var best = window.EZVeh ? EZVeh.odometer(v).km || 0 : Number(v.odometer) || 0;
    T.trips.forEach(function (t) { if (t.vehicleId === v.id) best = Math.max(best, Number(t.endKm) || 0, Number(t.startKm) || 0); });
    return best;
  }
  function vehArt() {
    return '<svg viewBox="0 0 64 40" class="vt-art" aria-hidden="true"><rect x="2" y="8" width="38" height="22" rx="3" fill="#fff" opacity=".95"/><path d="M40 14h12l8 9v7H40z" fill="#fff" opacity=".85"/>' +
      '<rect x="44" y="16" width="8" height="6" rx="1" fill="#c8102e" opacity=".6"/><circle cx="14" cy="32" r="5" fill="#222" stroke="#fff" stroke-width="2"/><circle cx="50" cy="32" r="5" fill="#222" stroke="#fff" stroke-width="2"/></svg>';
  }
  function scanBtn(label, cls) { return '<button type="button" class="btn ' + (cls || "primary") + '" data-vt="scan">' + A.ICON.qr + " " + e(label || "Scan vehicle QR") + "</button>"; }

  // ------------------------------------------------------------------ the scan page: take or return one vehicle

  function viewVehicle(vid) {
    var v = veh(vid);
    if (!v) return back("#/vt", "Vehicle trips") + '<div class="card empty"><b>' + (window.EZVeh && EZVeh.loaded() ? "This vehicle is not in the app" : "Loading…") + "</b>" +
      (window.EZVeh && EZVeh.loaded() ? "The office adds company vehicles on More → Vehicles." : "") + "</div>";
    var t = tripOf(v), me = user().uid, mine = t && t.driverUid === me, other = myOpen(), last = lastKm(v);
    var h = back("#/vt", "Vehicle trips") + '<div class="vt-hero' + (t ? " out" : "") + '">' + vehArt() + '<div class="vt-plate">' + e(v.plate) + "</div>" +
      '<div class="vt-name">' + e([vname(v), v.type !== vname(v) ? v.type : "", window.EZVeh ? EZVeh.fuelName(v.fuelType) : ""].filter(Boolean).join(" · ")) + "</div>" +
      '<div class="vt-stats"><div><span>Mileage now</span><b>' + (last ? km(last) : "—") + "</b></div><div><span>Status</span><b>" +
      (t ? (mine ? "With you" : "Out · " + e(t.driverName || "")) : "In the yard") + "</b></div></div></div>";
    if (!canUse()) return h + '<div class="card empty"><b>View only</b>Management doesn’t take vehicles out.</div>';
    if (mine) {
      return h + '<div class="card stack vt-form"><div class="eyebrow">🔙 Return the vehicle</div>' +
        '<div class="vt-line">Taken <b>' + e(when(t.outAt)) + "</b> · start <b>" + km(t.startKm) + "</b> · <b>" + dur(Date.now() - t.outAt) + "</b> ago</div>" +
        '<p class="sub" style="margin:0">No need to type the km – the next driver’s starting mileage closes this trip’s km by itself.</p>' +
        '<div class="field"><label for="vt-note">Note (optional)</label><input id="vt-note" maxlength="160" placeholder="e.g. parked at Shuaiba, low fuel, scratch on the door"></div>' +
        '<button class="btn primary block" data-vt="return" data-id="' + e(v.id) + '">✅ Return vehicle</button></div>';
    }
    if (t) {
      return h + '<div class="banner warn">🚚 <b>' + e(t.driverName || "Someone") + "</b> has this vehicle since " + e(when(t.outAt)) + " (start " + km(t.startKm) + ").</div>" +
        (other ? '<div class="banner bad">You still have <b>' + e(other.plate) + '</b>. <a href="#/vt/v/' + e(other.vehicleId) + '">Return it first →</a></div>' :
        '<div class="card stack vt-form"><div class="eyebrow">🤝 ' + e(t.driverName || "They") + " gave it to you?</div>" +
        '<p class="sub" style="margin:0">Taking it over closes their trip with the mileage you type and starts yours.</p>' + takeFields(v, last) +
        '<button class="btn primary block" data-vt="take" data-over="1" data-id="' + e(v.id) + '">🚚 Take over this vehicle</button></div>');
    }
    if (other) return h + '<div class="banner bad">You still have <b>' + e(other.plate) + '</b>. Return it before you take another vehicle. <a href="#/vt/v/' + e(other.vehicleId) + '">Return it →</a></div>';
    return h + '<div class="card stack vt-form"><div class="eyebrow">🚚 Take this vehicle</div>' + takeFields(v, last) +
      '<button class="btn primary block" data-vt="take" data-id="' + e(v.id) + '">🚚 Take vehicle now · ' + e(A.clock(Date.now())) + "</button></div>";
  }
  function takeFields(v, last) {
    return '<div class="field"><label for="vt-km">Starting mileage (odometer)</label><input id="vt-km" type="number" inputmode="numeric" min="' + last + '" value="' + (last || "") + '">' +
      '<span class="hint" id="vt-kmh">' + (last ? "Last known " + km(last) + ". Check the dashboard and change it if different." : "Look at the dashboard and type the km.") + "</span></div>" +
      '<div class="field"><label for="vt-note">Going to / job (optional)</label><input id="vt-note" maxlength="160" placeholder="e.g. delivery to Mina Abdulla, Al Zooba"></div>';
  }

  function locOrNull() { return A.getLocation ? Promise.race([A.getLocation(), new Promise(function (r) { setTimeout(function () { r(null); }, 12000); })]).catch(function () { return null; }) : Promise.resolve(null); }

  function take(vid, over, btn) {
    var v = veh(vid), me = user(), kmV = Number(document.getElementById("vt-km").value), note = (document.getElementById("vt-note").value || "").trim(), last = lastKm(v);
    var t = tripOf(v);
    if (!kmV || kmV < 0) { A.toast("Type the starting mileage (km)."); return; }
    if (kmV < last) { A.toast("The mileage can't be lower than the last reading " + km(last) + "."); return; }
    if (t && t.driverUid !== me.uid && !over) { A.toast("This vehicle is already out."); return; }
    if (t && kmV < (Number(t.startKm) || 0)) { A.toast("Lower than " + (t.driverName || "their") + " start " + km(t.startKm) + "."); return; }
    if (last && kmV - last > JUMP && !btn.__jump) { btn.__jump = 1; A.toast("That is " + km(kmV - last) + " more than the last reading – check it, then tap again.", 6000); return; }
    btn.disabled = true; btn.textContent = "Saving…";
    Promise.all([locOrNull(), lastBack(v.id)]).then(function (r) {
      var loc = r[0], prev = r[1];
      var b = db().batch(), now = Date.now(), ref = db().collection("vtrips").doc();
      if (!t && prev && kmV >= (Number(prev.startKm) || 0)) b.update(db().collection("vtrips").doc(prev.id), { endKm: kmV, km: kmV - (Number(prev.startKm) || 0), endAt: now, endBy: me.name || "", endByUid: me.uid });
      if (t && t.id && t.driverUid !== me.uid) {
        b.update(db().collection("vtrips").doc(t.id), { status: "back", inAt: now, inDate: A.dateOf(now), endKm: kmV, km: Math.max(0, kmV - (Number(t.startKm) || 0)), inLoc: loc || null,
          inNote: "Handed over to " + (me.name || ""), handover: true, closedBy: me.name || "", closedByUid: me.uid });
      }
      b.set(ref, { vehicleId: v.id, plate: v.plate || "", vname: vname(v), vtype: v.type || "", driverUid: me.uid, driverName: me.name || "", status: "out",
        outAt: now, outDate: A.dateOf(now), startKm: kmV, outLoc: loc || null, outNote: note, createdAt: now, from: t && t.driverUid !== me.uid ? t.driverName || "" : "" });
      var up = { use: { tripId: ref.id, uid: me.uid, name: me.name || "", at: now, km: kmV } };
      if (kmV > (Number(v.odometer) || 0)) { up.odometer = kmV; up.odoDate = A.dateOf(now); up.odoBy = me.name || ""; }
      b.update(db().collection("vehicles").doc(v.id), up);
      return b.commit().then(function () {
        A.toast("🚚 " + v.plate + " is with you · " + km(kmV) + " · " + A.clock(now), 5000);
        if (t && t.driverUid && t.driverUid !== me.uid) A.ping([t.driverUid], { title: "🚚 " + v.plate + " handed over", body: (me.name || "") + " took it at " + km(kmV) + " · your trip is closed", href: "#/vt" });
        location.hash = "#/vt";
      });
    }).catch(function (x) { btn.disabled = false; btn.textContent = "Try again"; A.toast(/permission/i.test(x && x.message || "") ? "Not allowed – the new Firebase rules are not published yet (tell EZ Management)." : x.message, 7000); });
  }

  /** The vehicle's last returned trip still waiting for its end km (filled by the next driver's starting km). */
  function lastBack(vid) {
    return db().collection("vtrips").where("vehicleId", "==", vid).where("status", "==", "back").get().then(function (q) {
      var l = q.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); }).sort(function (a, b) { return (b.inAt || 0) - (a.inAt || 0); });
      return l[0] && !hasKm(l[0]) ? l[0] : null;
    }).catch(function () { return null; });
  }
  function hasKm(t) { return t.endKm !== undefined && t.endKm !== null; }
  function tkm(t) { return hasKm(t) ? Number(t.km) || 0 : 0; }

  function ret(vid, btn) {
    var v = veh(vid), t = tripOf(v), note = (document.getElementById("vt-note").value || "").trim();
    if (!t) { A.toast("This vehicle is not out."); return; }
    btn.disabled = true; btn.textContent = "Saving…";
    locOrNull().then(function (loc) {
      var b = db().batch(), now = Date.now();
      b.update(db().collection("vtrips").doc(t.id), { status: "back", inAt: now, inDate: A.dateOf(now), inLoc: loc || null, inNote: note });
      b.update(db().collection("vehicles").doc(v.id), { use: null });
      return b.commit().then(function () { A.toast("✅ " + v.plate + " returned · " + dur(now - t.outAt) + " out · km counted when it is taken next", 6000); location.hash = "#/vt"; });
    }).catch(function (x) { btn.disabled = false; btn.textContent = "Try again"; A.toast(x.message, 7000); });
  }

  /** Office: close a trip someone forgot to return (end km typed by the office). */
  function officeClose(id) {
    var t = T.trips.filter(function (x) { return x.id === id; })[0], v = t && veh(t.vehicleId);
    if (!t) return;
    A.sheet("<h2>Close trip · " + e(t.plate) + '</h2><p class="sub">' + e(t.driverName) + " took it " + e(when(t.outAt)) + " at " + km(t.startKm) + '.</p><div class="stack">' +
      '<div class="field"><label for="vc-km">Mileage when it came back (optional – else the next driver’s start km)</label><input id="vc-km" type="number" inputmode="numeric" min="' + (Number(t.startKm) || 0) + '"></div>' +
      '<div class="field"><label for="vc-note">Note</label><input id="vc-note" value="Closed by the office – forgot to scan back"></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="vc-go">Close trip</button></div></div>', function (el, close) {
      el.querySelector("#vc-go").onclick = function () {
        var k = Number(el.querySelector("#vc-km").value), s = Number(t.startKm) || 0, now = Date.now();
        if (k && k < s) { A.toast("Not lower than the start " + km(s) + "."); return; }
        var b = db().batch(), up = { use: null }, f = { status: "back", inAt: now, inDate: A.dateOf(now), inNote: el.querySelector("#vc-note").value.trim(), closedBy: user().name || "", closedByUid: user().uid };
        if (k) { f.endKm = k; f.km = k - s; }
        b.update(db().collection("vtrips").doc(t.id), f);
        if (v) { if (k > (Number(v.odometer) || 0)) { up.odometer = k; up.odoDate = A.dateOf(now); up.odoBy = user().name || ""; } b.update(db().collection("vehicles").doc(v.id), up); }
        b.commit().then(function () { close(); A.toast("Trip closed" + (k ? " · " + km(k - s) : "")); }).catch(function (x) { A.toast(x.message); });
      };
    });
  }

  // ------------------------------------------------------------------ the list page

  function tripRow(t) {
    var out = t.status === "out", u = A.userById(t.driverUid);
    return '<div class="vt-row' + (out ? " out" : "") + '"><div class="vt-av">' + A.avatar(u.uid ? u : { name: t.driverName }) + '</div><div class="vt-main"><b>' + e(t.plate) + ' <small>' + e(t.vname || "") + "</small></b>" +
      "<span>" + e(t.driverName || "") + (t.from ? " · from " + e(t.from) : "") + "</span>" +
      '<span class="vt-times">🟢 ' + e(when(t.outAt)) + " · " + km(t.startKm) + (out ? "" : "<br>🔴 " + e(when(t.inAt)) + (hasKm(t) ? " · " + km(t.endKm) : "")) + "</span>" +
      (t.outNote ? '<span class="vt-note">📍 ' + e(t.outNote) + "</span>" : "") + (t.inNote ? '<span class="vt-note">💬 ' + e(t.inNote) + "</span>" : "") + "</div>" +
      '<div class="vt-side">' + (out ? '<span class="vt-live">● OUT</span><span class="vt-dur" data-since="' + t.outAt + '">' + dur(Date.now() - t.outAt) + "</span>" +
        (isOffice() && t.driverUid !== user().uid ? '<button class="btn small" data-vt="close" data-id="' + e(t.id) + '">Close</button>' : "")
        : (hasKm(t) ? '<b class="vt-km">' + tkm(t).toLocaleString() + '<small> km</small></b>' : '<small class="vt-dur">km when taken next</small>') + '<span class="vt-dur">' + dur((t.inAt || 0) - (t.outAt || 0)) + "</span>") + "</div></div>";
  }

  function monthTrips(m) { return T.trips.filter(function (t) { return A.monthOf(t.outDate) === m && (T.veh === "all" || t.vehicleId === T.veh); }); }

  function viewList() {
    var office = isOffice(), me = user().uid, mine = myOpen(), out = openTrips();
    var list = vehs(), m = T.month || A.monthOf(A.today());
    var h = back("#/more", "More") + '<div class="spread"><h1>🚚 Vehicle trips</h1>' + (office ? '<button class="btn small" data-vt="stickers">🏷️ QR stickers</button>' : "") + "</div>";
    h += '<div class="vt-top">' + vehArt() + "<div><b>" + (mine ? "You have " + e(mine.plate) : "Taking or returning a vehicle?") + "</b><span>" +
      (mine ? "Since " + e(when(mine.outAt)) + " · start " + km(mine.startKm) : "Scan the QR sticker on the vehicle") + "</span></div>" +
      (mine ? '<a class="btn" href="#/vt/v/' + e(mine.vehicleId) + '">🔙 Return</a>' : "") + scanBtn(mine ? "Scan" : "Scan vehicle QR") + "</div>";
    if (office) {
      var mon = T.trips.filter(function (t) { return A.monthOf(t.outDate) === m; });
      h += '<div class="kpis">' + A.kpi("Out now", out.length, "", "of " + list.length + " vehicles", out.length > 0) + A.kpi("In the yard", Math.max(0, list.length - out.length), "", "") +
        A.kpi("Trips " + A.monthLabel(m), mon.length, "", "") + A.kpi("Driven " + A.monthLabel(m), A.sum(mon, tkm).toLocaleString(), "km", "") + "</div>";
      var tabs = [["out", "Out now (" + out.length + ")"], ["fleet", "All vehicles"], ["month", "Trips"], ["report", "Report"]];
      h += '<div class="chips" style="margin:10px 0">' + tabs.map(function (x) { return '<button class="chip' + (T.tab === x[0] ? " on" : "") + '" data-vt="tab" data-t="' + x[0] + '">' + e(x[1]) + "</button>"; }).join("") + "</div>";
      if (T.tab === "out") h += out.length ? '<div class="card flush">' + out.sort(function (a, b) { return a.outAt - b.outAt; }).map(tripRow).join("") + "</div>" : '<div class="card empty"><b>All vehicles are in the yard</b>Drivers scan the vehicle QR to take one out.</div>';
      if (T.tab === "fleet") h += fleet(list);
      if (T.tab === "month" || T.tab === "report") h += monthBar(m, list);
      if (T.tab === "month") { var tl = monthTrips(m).sort(function (a, b) { return b.outAt - a.outAt; }); h += tl.length ? '<div class="card flush">' + tl.map(tripRow).join("") + "</div>" : '<div class="card empty"><b>No trips</b></div>'; }
      if (T.tab === "report") h += report(m);
      return h;
    }
    var my = T.trips.filter(function (t) { return t.driverUid === me; }).sort(function (a, b) { return b.outAt - a.outAt; }).slice(0, 30);
    h += '<div class="section-title"><h2>My trips</h2><span class="sub" style="margin:0">' + km(A.sum(my.filter(function (t) { return A.monthOf(t.outDate) === m; }), tkm)) + " this month</span></div>";
    return h + (my.length ? '<div class="card flush">' + my.map(tripRow).join("") + "</div>" : '<div class="card empty"><b>No trips yet</b>Scan the QR sticker on a vehicle to take it.</div>');
  }
  function fleet(list) {
    if (!list.length) return '<div class="card empty"><b>No vehicles yet</b>Add them on More → Vehicles.</div>';
    return '<div class="vt-fleet">' + list.map(function (v) {
      var t = tripOf(v);
      return '<a class="vt-car' + (t ? " out" : "") + '" href="#/vt/v/' + e(v.id) + '"><b>' + e(v.plate) + "</b><small>" + e(vname(v)) + "</small>" +
        '<span class="vt-st">' + (t ? "● " + e(t.driverName || "Out") : "In the yard") + "</span><span>" + km(lastKm(v)) + (t ? " · " + dur(Date.now() - t.outAt) : "") + "</span></a>";
    }).join("") + "</div>";
  }
  function monthBar(m, list) {
    return '<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:10px">' + A.monthChips("#/vt/m/", m, A.lastMonths(6)) +
      '<select data-vt="veh" data-nosearch style="max-width:220px"><option value="all">All vehicles</option>' + list.map(function (v) { return '<option value="' + e(v.id) + '"' + (T.veh === v.id ? " selected" : "") + ">" + e(v.plate + (vname(v) ? " · " + vname(v) : "")) + "</option>"; }).join("") + "</select>" +
      '<button class="btn small" data-vt="xls" data-m="' + m + '">⬇ Excel</button></div>';
  }
  function report(m) {
    var tl = monthTrips(m).filter(function (t) { return t.status === "back"; }), byV = {}, byD = {};
    tl.forEach(function (t) {
      var a = byV[t.vehicleId] = byV[t.vehicleId] || { name: t.plate + (t.vname ? " · " + t.vname : ""), n: 0, km: 0, ms: 0, drivers: {} };
      a.n++; a.km += tkm(t); a.ms += (t.inAt || 0) - (t.outAt || 0); a.drivers[t.driverName] = 1;
      var d = byD[t.driverUid] = byD[t.driverUid] || { name: t.driverName, n: 0, km: 0, ms: 0, veh: {} };
      d.n++; d.km += tkm(t); d.ms += (t.inAt || 0) - (t.outAt || 0); d.veh[t.plate] = 1;
    });
    function table(title, o, col) {
      var rows = Object.keys(o).map(function (k) { return o[k]; }).sort(function (a, b) { return b.km - a.km; });
      if (!rows.length) return "";
      var mx = rows[0].km || 1;
      return '<div class="section-title"><h2>' + title + '</h2></div><div class="card flush table-wrap"><table><thead><tr><th>' + (col === "drivers" ? "Vehicle" : "Driver") + '</th><th class="r">Trips</th><th class="r">Km</th><th class="r">Time out</th><th>' + (col === "drivers" ? "Drivers" : "Vehicles") + "</th></tr></thead><tbody>" +
        rows.map(function (r) { return "<tr><td><b>" + e(r.name) + '</b><div class="vt-bar"><i style="width:' + Math.round(r.km / mx * 100) + '%"></i></div></td><td class="r">' + r.n + '</td><td class="r"><b>' + r.km.toLocaleString() + '</b></td><td class="r">' + dur(r.ms) + "</td><td>" + e(Object.keys(r[col]).join(", ")) + "</td></tr>"; }).join("") + "</tbody></table></div>";
    }
    if (!tl.length) return '<div class="card empty"><b>No finished trips in ' + e(A.monthLabel(m)) + "</b></div>";
    return table("By vehicle", byV, "drivers") + table("By driver", byD, "veh");
  }
  function xls(m) {
    var tl = monthTrips(m).sort(function (a, b) { return a.outAt - b.outAt; });
    var rows = [["Vehicle", "Name", "Driver", "Out date", "Out time", "Start km", "Back date", "Back time", "End km", "Km driven", "Time out", "Going to / job", "Note", "Status"]];
    tl.forEach(function (t) {
      rows.push([t.plate, t.vname || "", t.driverName || "", A.fmtDate(t.outDate), A.clock(t.outAt), Number(t.startKm) || 0, t.inAt ? A.fmtDate(A.dateOf(t.inAt)) : "", t.inAt ? A.clock(t.inAt) : "",
        hasKm(t) ? Number(t.endKm) : "", hasKm(t) ? tkm(t) : (t.status === "back" ? "next start" : ""), t.inAt ? dur(t.inAt - t.outAt) : dur(Date.now() - t.outAt) + " (still out)", t.outNote || "", t.inNote || "", t.status === "out" ? "Out" : t.handover ? "Handed over" : "Returned"]);
    });
    var blob = EZBackup.xlsx([{ name: "Trips " + m, rows: rows }]);
    A.saveFile(blob, "Vehicle trips " + A.monthLabel(m) + ".xlsx");
  }

  // ------------------------------------------------------------------ QR stickers (A4, 4 per page)

  function stickers() {
    var list = vehs();
    if (!list.length) { A.toast("Add the vehicles first (More → Vehicles)."); return; }
    A.sheet('<h2>🏷️ Vehicle QR stickers · 70 × 40 mm</h2><p class="sub" style="margin-top:-6px">Stick one inside each vehicle (dashboard or driver’s door). Drivers scan it to take / return the vehicle.</p>' +
      '<div class="stack" style="max-height:38vh;overflow:auto">' + list.map(function (v) { return '<label class="check"><input type="checkbox" data-vs="' + e(v.id) + '" checked> <span><b>' + e(v.plate) + "</b> " + e(vname(v)) + "</span></label>"; }).join("") + "</div>" +
      '<div class="btn-row" style="margin-top:12px"><button class="btn" id="vs-a4">⬇ A4 sheet (21 per page)</button><button class="btn" id="vs-one">⬇ PDF one sticker per page</button>' +
      (A.canShare() ? '<button class="btn primary" id="vs-sh">↗ Share PDF</button>' : "") + "</div>" +
      '<p class="sub" style="font-size:12px;margin:6px 0 0">A4 sheet = 3 × 7 stickers of 70 × 40 mm (cut on the grey lines, or print on A4 label sheets 70 × 42 mm). One per page = for a label printer with 70 × 40 mm labels.</p>' +
      (EZScan.zebraBox ? EZScan.zebraBox("veh") : ""), function (el, close) {
      function picked() { return [].slice.call(el.querySelectorAll("[data-vs]:checked")).map(function (x) { return veh(x.getAttribute("data-vs")); }).filter(Boolean); }
      function go(kind, share) {
        var l = picked();
        if (!l.length) { A.toast("Tick at least one vehicle."); return; }
        var blob = stickerPdf(l, kind), fn = "Vehicle QR stickers 70x40" + (kind === "one" ? " (single)" : "") + ".pdf";
        if (share) A.shareFile(blob, fn, "Vehicle QR stickers"); else A.saveFile(blob, fn);
        close();
      }
      el.querySelector("#vs-a4").onclick = function () { go("a4"); };
      el.querySelector("#vs-one").onclick = function () { go("one"); };
      var s = el.querySelector("#vs-sh"); if (s) s.onclick = function () { go("a4", true); };
      if (EZScan.zebraWire) EZScan.zebraWire(el, "veh", function () {
        var l = picked();
        if (!l.length) { A.toast("Tick at least one vehicle."); return null; }
        var zi = l.map(function (v) {
          return { company: String(A.C.companyName || "").toUpperCase(), tag: "VEHICLE", fields: [{ cap: "PLATE NO", val: v.plate || "", box: true }, { cap: "SCAN TO TAKE / RETURN", val: vname(v) || v.type || "" }],
            head: String(v.plate || ""), big: v.plate || "", mid: "", lines: [vname(v)], qr: EZScan.url("v", [v.id]), bar: v.plate || "",
            row: [v.plate || "", vname(v), v.type || "", EZScan.url("v", [v.id])] };
        });
        return { items: zi, csv: [["Plate", "Name", "Type", "QR"]].concat(zi.map(function (x) { return x.row; })), name: "Vehicle-stickers" };
      }, close);
    });
  }
  /** 70 × 40 mm stickers: QR on the left, red band, plate big, name, "Scan to take / return". kind "a4" = 3 × 7 on A4, "one" = a 70 × 40 page each. */
  function stickerPdf(list, kind) {
    var jsPDF = window.jspdf.jsPDF, one = kind === "one", CO = A.C.companyName || "", W = 70, H = 40;
    var doc = one ? new jsPDF({ unit: "mm", format: [W, H], orientation: "landscape", compress: true }) : new jsPDF({ unit: "mm", format: "a4", compress: true }); doc.__noStamp = true;
    var X0 = 0, Y0 = (297 - 7 * H) / 2;
    doc.setProperties({ title: "Vehicle QR stickers", author: CO });
    list.forEach(function (v, i) {
      var ox, oy;
      if (one) { if (i) doc.addPage([W, H], "landscape"); ox = 0; oy = 0; }
      else {
        if (i && i % 21 === 0) doc.addPage();
        var k = i % 21; ox = X0 + (k % 3) * W; oy = Y0 + Math.floor(k / 3) * H;
        doc.setDrawColor(190, 190, 190); doc.setLineDashPattern([1, 1], 0); doc.setLineWidth(0.15); doc.rect(ox, oy, W, H); doc.setLineDashPattern([], 0);
      }
      var p = 2.5, qs = H - 2 * p, tx = ox + p + qs + 2, tw = ox + W - p - tx;
      EZScan.qrPdf(doc, EZScan.url("v", [v.id]), ox + p - 1, oy + p, qs);
      doc.setFillColor(200, 16, 46); doc.roundedRect(tx, oy + p + 0.5, tw, 6.2, 1.2, 1.2, "F");
      doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(6.6);
      doc.text("COMPANY VEHICLE", tx + tw / 2, oy + p + 4.7, { align: "center" });
      doc.setTextColor(17, 17, 17);
      var plate = String(v.plate || ""), fs = 17; doc.setFontSize(fs); while (fs > 8 && doc.getTextWidth(plate) > tw) { fs -= 0.5; doc.setFontSize(fs); }
      doc.text(plate, tx + tw / 2, oy + p + 15, { align: "center" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(80, 80, 80);
      var nm = doc.splitTextToSize([vname(v), v.type !== vname(v) ? v.type : ""].filter(Boolean).join(" · "), tw).slice(0, 2);
      doc.text(nm, tx + tw / 2, oy + p + 20, { align: "center" });
      doc.setDrawColor(200, 16, 46); doc.setLineWidth(0.3); doc.line(tx + 2, oy + H - p - 9, tx + tw - 2, oy + H - p - 9);
      doc.setFont("helvetica", "bold"); doc.setFontSize(6.8); doc.setTextColor(17, 17, 17);
      doc.text("SCAN TO TAKE", tx + tw / 2, oy + H - p - 5.3, { align: "center" });
      doc.text("OR RETURN", tx + tw / 2, oy + H - p - 2.3, { align: "center" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(4.8); doc.setTextColor(120, 120, 120);
      doc.text(CO, tx + tw / 2, oy + H - p + 0.9, { align: "center" });
    });
    return doc.output("blob");
  }

  function scan() {
    if (!window.EZScan) { A.toast("The scanner is not ready."); return; }
    EZScan.open({ title: "Scan the vehicle QR", onCode: function (c) {
      if (c.kind !== "v") throw new Error("That is not a vehicle QR – scan the sticker inside the vehicle.");
      EZScan.close(); location.hash = "#/vt/v/" + c.vid; return "";
    } });
  }

  // ------------------------------------------------------------------ module

  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-vt]");
    if (!b || b.tagName === "SELECT") return;
    A = window.EZApp;
    var k = b.getAttribute("data-vt");
    if (k === "scan") scan();
    else if (k === "take") take(b.getAttribute("data-id"), b.getAttribute("data-over") === "1", b);
    else if (k === "return") ret(b.getAttribute("data-id"), b);
    else if (k === "close") officeClose(b.getAttribute("data-id"));
    else if (k === "stickers") stickers();
    else if (k === "tab") { T.tab = b.getAttribute("data-t"); A.refresh(); }
    else if (k === "xls") xls(b.getAttribute("data-m"));
  });
  document.addEventListener("change", function (ev) {
    var s = ev.target;
    if (s && s.getAttribute && s.getAttribute("data-vt") === "veh") { T.veh = s.value; A.refresh(); }
  });

  window.EZTrips = {
    /** 8.9.136 business dashboard: trips taken in a month + vehicles out now */
    biz: function (ym) {
      if (!T.loaded) return null;
      var l = T.trips.filter(function (t) { return String(t.outDate || "").slice(0, 7) === ym; });
      return { n: l.length, km: Math.round(l.reduce(function (s, t) { return s + (Number(t.km) || 0); }, 0)), out: openTrips().length };
    },
    outBy: function (uid) { return openTrips().filter(function (t) { return t.driverUid === uid; })[0] || null; },
    stickers: function () { A = window.EZApp; stickers(); }
  };

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      vt: function (parts) {
        A = window.EZApp;
        if (parts[1] === "v") return viewVehicle(parts[2]);
        if (parts[1] === "m" && parts[2]) { T.month = parts[2]; if (T.tab !== "report") T.tab = "month"; }
        return viewList();
      }
    },
    menu: function () {
      A = window.EZApp;
      if (!canUse() && !isOffice()) return [];
      var mine = myOpen(), out = openTrips().length;
      return [{ href: "#/vt", label: "Vehicle trips", icon: A.ICON.car, note: mine ? "You have " + mine.plate : isOffice() ? out + " out now · scan QR to take / return" : "Scan the vehicle QR to take / return", badge: isOffice() ? out || "" : "" }];
    },
    banners: function () {
      A = window.EZApp;
      var mine = myOpen();
      if (mine) return '<a class="vt-ban" href="#/vt/v/' + e(mine.vehicleId) + '">' + vehArt() + '<div><b>🚚 ' + e(mine.plate) + " is with you</b><span>Since " + e(when(mine.outAt)) + " · start " + km(mine.startKm) + "</span></div><em>🔙 Return →</em></a>";
      var u = user();
      if (!canUse() || !vehs().length || !(A.hasFuel(u) || (window.EZVeh && EZVeh.mine()) || T.trips.some(function (t) { return t.driverUid === u.uid; }))) return "";
      return '<button type="button" class="vt-ban idle" data-vt="scan">' + vehArt() + "<div><b>Taking a company vehicle?</b><span>Scan the QR sticker inside it</span></div><em>" + A.ICON.qr + " Scan</em></button>";
    },
    dash: function () {
      A = window.EZApp;
      if (!isOffice()) return null;
      var out = openTrips(), late = out.filter(function (t) { return Date.now() - t.outAt > 14 * 3600000; });
      return late.length ? { actions: [{ n: late.length, text: "vehicle" + (late.length > 1 ? "s" : "") + " out 14+ hours (not scanned back?)", href: "#/vt", tone: "warn", icon: "car" }] } : null;
    },
    afterRender: function () {
      A = window.EZApp;
      clearInterval(T.tick);
      if (document.querySelector(".vt-dur[data-since]")) T.tick = setInterval(function () {
        document.querySelectorAll(".vt-dur[data-since]").forEach(function (x) { x.textContent = dur(Date.now() - Number(x.getAttribute("data-since"))); });
      }, 30000);
    },
    holdRefresh: function (hash) { return /^#\/vt\/v\//.test(hash); },
    subscribe: function (st, add) {
      A = window.EZApp;
      T.trips = []; T.loaded = false; T.a = []; T.b = [];
      function merge() { var ids = {}, out = []; T.a.concat(T.b).forEach(function (x) { if (!ids[x.id]) { ids[x.id] = 1; out.push(x); } }); T.trips = out; T.loaded = true; A.refresh(); }
      var list = function (s) { return s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); };
      var since = Date.now() - 200 * 86400000;
      var q = isOffice() ? db().collection("vtrips").where("outAt", ">=", since) : db().collection("vtrips").where("driverUid", "==", user().uid);
      add(q.onSnapshot(function (s) { T.a = list(s); merge(); }, function () { T.loaded = true; }));
      // everyone: open trips of everybody (small list) – who has which vehicle now (office: also older open ones)
      add(db().collection("vtrips").where("status", "==", "out").onSnapshot(function (s) { T.b = list(s); merge(); }, function () {}));
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
