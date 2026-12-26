/*
 * 7.16.24 Generator running hours + diesel (Fuel tab, owner's request): every day the generator person logs how many hours each
 * generator ran (out of 24) and how many litres of diesel were pumped into it that day (0 = none). The office sees day / week (Sat–Fri) /
 * month: running hours, % of the 24 h, average per day, days not logged, diesel pumped, and litres per hour "fill to fill" =
 * litres pumped ÷ hours the generator ran since the pump before (the diesel put in replaces what was burnt since the last fill).
 *
 * generators/{id}: name, warehouse, tank (L), active, at, by.          Office adds / changes them; generator people read.
 * genlogs/{genId_date}: genId, genName, warehouse, date, hours (0–24, decimal), meter (hour meter, optional), litres (0+), note,
 *   byUid, byName, at, updatedAt, updBy.                                One per generator per day (rules check the id).
 * Who: the office, or users.gen == true (People tick "⚡ Generator log", EZ Management only).
 */
(function () {
  "use strict";

  var A;
  var G = { gens: [], logs: [], loaded: false, period: "month", anchor: "", gen: "all", form: null };

  function errText(er) {
    if (er && /permission/i.test((er.code || "") + " " + (er.message || "")))
      return "Firebase refused this. Check that the person has the \"⚡ Generator log\" tick (or is office), and that a log older than 7 days is changed by the office.";
    return A.S.friendly(er).message;
  }
  function e(s) { return A.esc(s); }
  function user() { return A.st.user || {}; }
  function db() { return A.S.db(); }
  function now() { return Date.now(); }
  function can() { return !!(A && A.st.user && (A.isOffice() || user().gen === true)); }
  function iso(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function parse(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return iso(d); }
  function dDiff(a, b) { return Math.round((parse(b) - parse(a)) / 864e5); }
  function n1(x) { return (Math.round((Number(x) || 0) * 10) / 10).toLocaleString("en-US"); }
  function n2(x) { return (Math.round((Number(x) || 0) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function kd3(x) { return (Number(x) || 0).toFixed(3); }
  function gensOn() { return G.gens.filter(function (g) { return g.active !== false; }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }); }
  function genOf(id) { return G.gens.filter(function (g) { return g.id === id; })[0] || null; }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function whName(id) { var w = (A.tcfg().warehouses || []).filter(function (x) { return x.id === id; })[0]; return w ? w.name : id; }
  var PRICE = 0.140; // KD per litre of diesel (owner); each pump keeps its own price, the next one starts from the last price

  // 8.6.17 (owner: "simple, accurate, super animated – only the pump day, the hour meter, litres and 0.140 per litre"):
  // a pump = genlogs/{genId_date} with pump: true, meter (hour meter at the pump), litres, price, amount (hours: 0 for the rules).
  // Everything else is worked out between two pumps: hours run = meter − meter before, litres per hour = litres of this pump ÷ those hours
  // (the tank is filled each time, so the diesel put in = what was burnt since the last fill), hours per day, KD per hour.
  function pumpsOf(genId) {
    return G.logs.filter(function (l) { return l.genId === genId && (l.pump === true || (Number(l.litres) > 0 && l.meter != null && l.meter !== "")); })
      .sort(function (a, b) { return a.date.localeCompare(b.date) || (Number(a.meter) || 0) - (Number(b.meter) || 0); });
  }
  function priceOf(l) { return l.price != null && l.price !== "" ? Number(l.price) : PRICE; }
  function amountOf(l) { return l.amount != null && l.amount !== "" ? Number(l.amount) : Math.round((Number(l.litres) || 0) * priceOf(l) * 1000) / 1000; }
  function lastPrice(genId) { var p = pumpsOf(genId).filter(function (l) { return l.price != null && l.price !== ""; }); return p.length ? Number(p[p.length - 1].price) : PRICE; }
  /** per pump: {l, prev, hrs, days, hpd, lph, kd, kdh} */
  function segs(genId) {
    var P = pumpsOf(genId);
    return P.map(function (l, i) {
      var pv = P[i - 1] || null, r = { l: l, prev: pv, kd: amountOf(l) };
      if (pv) {
        r.hrs = Math.max(0, (Number(l.meter) || 0) - (Number(pv.meter) || 0)); r.days = Math.max(0, dDiff(pv.date, l.date));
        r.hpd = r.days ? r.hrs / r.days : null; r.lph = r.hrs ? (Number(l.litres) || 0) / r.hrs : null; r.kdh = r.hrs ? r.kd / r.hrs : null;
      }
      return r;
    });
  }
  function stats(g) {
    var S = segs(g.id), last = S.length ? S[S.length - 1] : null, run = S.filter(function (x) { return x.prev && x.hrs > 0; });
    var hrs = A.sum(run, function (x) { return x.hrs; }), days = A.sum(run, function (x) { return x.days; }), lit = A.sum(run, function (x) { return Number(x.l.litres) || 0; });
    var o = { g: g, S: S, last: last, n: S.length, hrs: hrs, lph: hrs ? lit / hrs : null, hpd: days ? hrs / days : null,
      litres: A.sum(S, function (x) { return Number(x.l.litres) || 0; }), kd: A.sum(S, function (x) { return x.kd; }) };
    o.kdh = o.lph ? o.lph * (last ? priceOf(last.l) : PRICE) : null;
    if (last) {
      o.since = Math.max(0, dDiff(last.l.date, A.today()));
      o.meterNow = o.hpd != null ? (Number(last.l.meter) || 0) + o.hpd * o.since : null;
      var perDay = o.lph && o.hpd != null ? o.lph * o.hpd : null; // litres burnt per day
      o.perDay = perDay;
      if (g.tank && perDay) {
        o.left = Math.max(0, Math.min(100, (g.tank - perDay * o.since) / g.tank * 100));
        o.daysFull = g.tank / perDay; o.next = addDays(last.l.date, Math.floor(o.daysFull)); o.nextIn = dDiff(A.today(), o.next);
      }
    }
    o.svc = svcOf(g, o);
    var m = A.today().slice(0, 7), mon = S.filter(function (x) { return x.l.date.slice(0, 7) === m; });
    o.mon = { litres: A.sum(mon, function (x) { return Number(x.l.litres) || 0; }), kd: A.sum(mon, function (x) { return x.kd; }), hrs: A.sum(mon, function (x) { return x.hrs || 0; }), n: mon.length };
    return o;
  }

  // ------------------------------------------------------------------ photos (8.6.20, owner: "option to add pictures – service and fuel pump day")
  // kept in vphotos {data, ownerUid, createdAt} like receipts (office reads all, the person their own); pump / service keep photoIds
  var MAXPH = 6, PC = {};
  G.keep = []; G.ph = []; G.fkey = "";
  function phGet(id) {
    if (PC[id]) return Promise.resolve(PC[id]);
    return db().collection("vphotos").doc(id).get().then(function (x) { var d = x.exists ? x.data().data : null; if (d) PC[id] = d; return d; }).catch(function () { return null; });
  }
  function phStart(key, ids) { if (G.fkey !== key) { G.fkey = key; G.keep = (ids || []).slice(); G.ph = []; } }
  function phBox() {
    return '<div class="gp-phbox"><div class="spread"><b>📷 Photos <small>(optional – meter, receipt, the work)</small></b><span class="sub" id="gp-phn" style="margin:0"></span></div>' +
      '<div class="wh-photos" id="gp-photos"></div><div class="row"><label class="btn small primary">' + (A.ICON.camera || "📷 ") + 'Take photo<input type="file" accept="image/*" capture="environment" data-gn-file="1" hidden></label>' +
      '<label class="btn small">Choose<input type="file" accept="image/*" multiple data-gn-file="1" hidden></label></div></div>';
  }
  function phDraw() {
    var box = document.getElementById("gp-photos"); if (!box) return;
    box.innerHTML = G.keep.map(function (id, i) {
      return '<div class="wh-ph"><img alt="Photo" data-gph="' + e(id) + '"' + (PC[id] ? ' src="' + PC[id] + '"' : "") + '><button type="button" class="wh-ph-x" data-gn="ph-x" data-v="k' + i + '">×</button></div>';
    }).join("") + G.ph.map(function (d, i) {
      return '<div class="wh-ph"><img alt="New photo" src="' + d + '"><button type="button" class="wh-ph-x" data-gn="ph-x" data-v="n' + i + '">×</button></div>';
    }).join("");
    var c = document.getElementById("gp-phn"), n = G.keep.length + G.ph.length; if (c) c.textContent = n ? n + " / " + MAXPH : "";
    phLoad();
  }
  /** fill every <img data-gph> on screen that has no picture yet */
  function phLoad() {
    document.querySelectorAll("img[data-gph]:not([src])").forEach(function (im) {
      var id = im.getAttribute("data-gph"); phGet(id).then(function (d) { if (d) im.src = d; });
    });
  }
  /** uploads the new photos → all photo ids */
  function phSave() {
    var uid = (A.st.user || {}).uid;
    return Promise.all(G.ph.map(function (d) {
      var ref = db().collection("vphotos").doc();
      return ref.set({ data: d, ownerUid: uid, createdAt: now() }).then(function () { PC[ref.id] = d; return ref.id; });
    })).then(function (ids) { return G.keep.concat(ids); });
  }
  function thumbs(ids, title) {
    if (!ids || !ids.length) return "";
    return '<div class="gp-thumbs">' + ids.map(function (id) { return '<img alt="' + e(title || "Photo") + '" data-gph="' + e(id) + '"' + (PC[id] ? ' src="' + PC[id] + '"' : "") + ' data-act="photo-view" data-title="' + e(title || "") + '">'; }).join("") + "</div>";
  }

  // ------------------------------------------------------------------ service (8.6.19, owner: "service details as well have to be there")
  // generators/{id}.svcEvery (running hours between services) + services [{id, date, meter, kind, cost, note, by, at}] – office writes (no rules change)
  var SVC_EVERY = 300; // owner: "every 300 hrs has to be service" (changeable per generator)
  var SVC_KINDS = ["Oil + filter change", "Full service", "Repair", "Battery", "Other"];
  function svcList(g) { return (g.services || []).slice().sort(function (a, b) { return (Number(a.meter) || 0) - (Number(b.meter) || 0) || String(a.date).localeCompare(String(b.date)); }); }
  /** 8.9.197: only an oil change / full service starts the hours again – a repair or battery does not */
  function isSvc(x) { return !x.kind || x.kind === "Service" || x.kind === SVC_KINDS[0] || x.kind === SVC_KINDS[1]; }
  function svcOf(g, o) {
    var every = Number(g.svcEvery) || SVC_EVERY, L = svcList(g), S = L.filter(isSvc), last = S.length ? S[S.length - 1] : null;
    var r = { every: every, list: L, last: last, now: o.meterNow != null ? o.meterNow : o.last ? Number(o.last.l.meter) || 0 : null };
    if (!every || !last) { r.none = !last; return r; }
    r.nextAt = (Number(last.meter) || 0) + every;
    if (r.now == null) return r;
    r.left = r.nextAt - r.now;
    r.days = o.hpd ? r.left / o.hpd : null;
    r.date = r.days != null ? addDays(A.today(), Math.floor(r.days)) : null;
    r.level = r.left <= 0 ? "bad" : (r.left <= Math.max(24, every * 0.1) || (r.days != null && r.days <= 3)) ? "warn" : "ok";
    return r;
  }
  function svcLine(v) {
    if (!v.every) return "Set “service every … hours” in ⚙ Generators";
    if (v.none) return "No oil change or full service recorded yet – add the last one";
    if (v.left == null) return "Next service at " + n1(v.nextAt) + " h";
    return v.left <= 0 ? "Service overdue by " + n1(-v.left) + " h (due at " + n1(v.nextAt) + " h)"
      : "Next service at " + n1(v.nextAt) + " h · in " + n1(v.left) + " h" + (v.days != null ? " (~" + Math.max(0, Math.floor(v.days)) + " day" + (Math.floor(v.days) === 1 ? "" : "s") + ")" : "");
  }
  function svcCard(o) {
    var g = o.g, v = o.svc, off = A.isOffice();
    var h = '<div class="section-title"><h2>🔧 Service</h2>' + (off ? '<button class="btn small primary" data-gn="svc-add" data-v="' + e(g.id) + '">+ Service done</button>' : "") + "</div>";
    h += '<div class="card gs-card ' + (v.level || "") + '">';
    if (v.every && v.nextAt != null) {
      var pct = v.left == null ? 0 : Math.max(0, Math.min(100, (1 - v.left / v.every) * 100));
      h += '<div class="gs-top"><div><small>Next service</small><b>' + n1(v.nextAt) + ' h</b></div><div class="gs-left"><small>' + (v.left != null && v.left <= 0 ? "Overdue" : "Hours left") + "</small><b>" +
        (v.left == null ? "—" : n1(Math.abs(v.left)) + " h") + "</b></div>" + (v.date && v.left > 0 ? '<div><small>About</small><b>' + e(A.fmtDate(v.date).replace(/,? \d{4}$/, "")) + "</b></div>" : "") + "</div>" +
        '<div class="gs-bar"><i style="--w:' + pct.toFixed(1) + '%"></i></div>' +
        '<div class="gs-sub">Every ' + n1(v.every) + " running hours · last at " + n1(v.last.meter) + " h on " + e(A.fmtDate(v.last.date)) + (v.now != null ? " · meter now about " + n1(v.now) + " h" : "") + "</div>";
    } else h += '<div class="gs-sub">' + e(svcLine(v)) + (off && !v.every ? ' <button class="link" data-gn="gen-edit" data-id="' + e(g.id) + '">Set it</button>' : "") + "</div>";
    h += "</div>";
    if (v.list.length) h += '<div class="card flush list">' + v.list.slice().reverse().map(function (x) {
      return '<div class="item"><div class="main"><b>🔧 ' + e(x.kind || "Service") + " · " + n1(x.meter) + " h</b><span>" + e(A.fmtDate(x.date)) + (x.cost ? " · " + kd3(x.cost) + " KD" : "") + (x.note ? " · " + e(x.note) : "") + (x.by ? " · " + e(x.by) : "") + "</span>" + thumbs(x.photoIds, (x.kind || "Service") + " · " + A.fmtDate(x.date)) + "</div>" +
        (off ? '<div class="side"><button class="link" data-gn="svc-del" data-v="' + e(g.id) + '" data-id="' + e(x.id) + '">Delete</button></div>' : "") + "</div>";
    }).join("") + "</div>";
    return h;
  }
  function svcForm(g) {
    var o = stats(g), def = o.svc.now != null ? Math.round(o.svc.now) : "";
    A.sheet('<h2 style="margin:0 0 4px">🔧 Service done</h2><p class="sub" style="margin:0 0 10px">' + e(g.name) + "</p>" +
      A.field("gs-date", "Date", "date", A.today(), 'max="' + A.today() + '"') +
      A.field("gs-meter", "Hour meter at the service (h)", "number", def, 'inputmode="decimal" min="0" step="0.1"') +
      '<div class="field"><label for="f-gs-kind">What was done</label><select id="f-gs-kind">' + SVC_KINDS.map(function (k) { return "<option>" + e(k) + "</option>"; }).join("") + '</select><small class="sub">Only an oil change or a full service starts the ' + n1(Number(g.svcEvery) || SVC_EVERY) + " hours again.</small></div>" +
      A.field("gs-cost", "Cost KD (optional) – leave empty when it is paid in Maintenance", "number", "", 'inputmode="decimal" min="0" step="0.001"') +
      A.field("gs-note", "Note (optional)", "text", "", 'maxlength="120" placeholder="e.g. oil 15W-40, 2 filters"') + phBox() +
      '<div id="gs-msg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="gs-go">Save</button></div>', function (box, close) {
      G.fkey = ""; phStart("svc", []); phDraw();
      box.querySelector("#gs-go").addEventListener("click", function () {
        var m = box.querySelector("#gs-msg"), date = box.querySelector("#f-gs-date").value, mt = box.querySelector("#f-gs-meter").value;
        var bad = function (t) { m.hidden = false; m.textContent = t; };
        if (!date || date > A.today()) return bad("Choose the service date (not in the future).");
        if (mt === "" || !(Number(mt) >= 0)) return bad("Type the hour meter reading.");
        var x = { id: String(now()), date: date, meter: Math.round(Number(mt) * 10) / 10, kind: box.querySelector("#f-gs-kind").value, cost: Number(box.querySelector("#f-gs-cost").value) || 0,
          note: box.querySelector("#f-gs-note").value.trim(), by: user().name || "", byUid: (A.st.user || {}).uid || "", at: now() };
        var d = { services: (g.services || []).concat([x]), updatedAt: now(), by: user().name || "" };
        this.disabled = true; var btn = this;
        phSave().then(function (ids) { if (ids.length) x.photoIds = ids; return db().collection("generators").doc(g.id).update(d); })
          .then(function () { G.fkey = ""; close(); A.toast("Service saved"); }).catch(function (er) { btn.disabled = false; bad(errText(er)); });
      });
    });
  }

  // ------------------------------------------------------------------ pages

  function cnt(v, dec, pre, suf) { return '<b class="gp-num" data-gcount="' + (Number(v) || 0) + '" data-dec="' + (dec || 0) + '">' + (pre || "") + (Number(v) || 0).toFixed(dec || 0) + (suf || "") + "</b>"; }
  function tank(o) {
    var pct = o.left == null ? null : Math.round(o.left), lv = pct == null ? 55 : pct;
    var cls = pct == null ? "unk" : pct <= 20 ? "low" : pct <= 45 ? "mid" : "ok";
    return '<div class="gp-tank ' + cls + '"><div class="gp-liq" style="--lv:' + lv + '%"><i></i><i></i></div><span>' + (pct == null ? "?" : pct + "%") + "</span></div>";
  }
  function hero(o) {
    var g = o.g, last = o.last;
    var h = '<div class="gp-hero"><div class="gp-glow"></div><div class="gp-top"><div><div class="gp-name"><i class="gp-bolt">⚡</i>' + e(g.name) + "</div><small>" + e([g.warehouse ? whName(g.warehouse) : "", g.tank ? "tank " + n1(g.tank) + " L" : ""].filter(Boolean).join(" · ")) + "</small></div>" + tank(o) + "</div>";
    if (!last) return h + '<p class="gp-empty">No diesel pump yet. Tap <b>⛽ Diesel pumped</b> and type the hour meter + litres.</p></div>';
    h += '<div class="gp-kpis">' +
      '<div><small>Litres / hour</small>' + (o.lph ? cnt(o.lph, 2) : "<b>—</b>") + "</div>" +
      '<div><small>Runs / day</small>' + (o.hpd != null ? cnt(o.hpd, 1, "", " h") : "<b>—</b>") + "</div>" +
      '<div><small>KD / hour</small>' + (o.kdh ? cnt(o.kdh, 3) : "<b>—</b>") + "</div></div>";
    h += '<div class="gp-line"><span>⛽ Last pump <b>' + e(A.fmtDate(last.l.date)) + "</b>" + (o.since ? " · " + o.since + (o.since === 1 ? " day ago" : " days ago") : " · today") + "</span><span>Meter <b>" + n1(last.l.meter) + " h</b></span></div>";
    if (o.meterNow != null && o.since) h += '<div class="gp-line"><span>Meter now about <b>' + n1(o.meterNow) + " h</b></span>" + (o.perDay ? "<span>~" + n1(o.perDay) + " L a day</span>" : "") + "</div>";
    if (o.next) h += '<div class="gp-next ' + (o.nextIn <= 1 ? "hot" : "") + '">⏳ Next pump about <b>' + e(A.fmtDate(o.next)) + "</b> · " + (o.nextIn < 0 ? "due now" : o.nextIn === 0 ? "today" : "in " + o.nextIn + " day" + (o.nextIn === 1 ? "" : "s")) + "</div>";
    else if (o.n < 2) h += '<div class="gp-next">From the next pump the app works out litres / hour, hours a day and cost.</div>';
    if (o.svc && o.svc.every && o.svc.nextAt != null) h += '<div class="gp-next gp-svc ' + (o.svc.level === "bad" ? "hot" : o.svc.level === "warn" ? "warn" : "") + '">🔧 ' + e(svcLine(o.svc)) + "</div>";
    return h + "</div>";
  }
  function bars(o) {
    var run = o.S.filter(function (x) { return x.lph; }).slice(-8);
    if (run.length < 2) return "";
    var mx = Math.max.apply(null, run.map(function (x) { return x.lph; }));
    return '<div class="card gp-chart"><div class="eyebrow">Litres per hour · last ' + run.length + ' pumps</div><div class="gp-bars">' + run.map(function (x, i) {
      return '<div class="gp-b" style="--h:' + Math.max(8, x.lph / mx * 100).toFixed(1) + "%;--d:" + (i * 70) + 'ms"><span>' + n2(x.lph) + "</span><i></i><small>" + e(A.fmtDate(x.l.date).replace(/,? \d{4}$/, "")) + "</small></div>";
    }).join("") + "</div></div>";
  }
  function list(o) {
    if (!o.S.length) return "";
    return '<div class="section-title"><h2>Diesel pumps</h2></div><div class="gp-list">' + o.S.slice().reverse().map(function (x, i) {
      var l = x.l;
      return '<a class="gp-row" style="--d:' + Math.min(i, 10) * 60 + 'ms" href="#/gen/log/' + e(l.genId) + "/" + e(l.date) + '"><div class="gp-dt"><b>' + e(A.fmtDate(l.date).replace(/,? \d{4}$/, "")) + "</b><small>" + e(l.date.slice(0, 4)) + "</small></div>" +
        '<div class="gp-mid"><b>⛽ ' + n1(l.litres) + " L · " + kd3(x.kd) + " KD</b><small>Meter " + n1(l.meter) + " h" + (x.prev ? " · ran " + n1(x.hrs) + " h in " + x.days + " day" + (x.days === 1 ? "" : "s") + (x.days ? " · " + n1((Number(l.litres) || 0) / x.days) + " L/day" : "") : " · first entry") + (l.photoIds && l.photoIds.length ? " · 📷 " + l.photoIds.length : "") + "</small></div>" +
        '<div class="gp-side">' + (x.lph ? "<b>" + n2(x.lph) + "</b><small>L / h</small>" : "<small>start</small>") + "</div></a>";
    }).join("") + "</div>";
  }
  function viewMain() {
    if (!can()) return back("#/more", "More") + '<div class="card empty"><b>Not for this account</b>Ask EZ Management for the "⚡ Generator log" tick.</div>';
    var gs = gensOn();
    var h = back("#/claims", "Fuel") + '<div class="spread"><h1>⚡ Generator diesel</h1>' + (A.isOffice() ? '<button class="btn small" data-gn="gens">⚙ Generators</button>' : "") + "</div>" +
      '<p class="sub">Only at each diesel pump: the hour meter, the litres and the price (' + kd3(PRICE) + " KD a litre, changeable). The app works out the rest.</p>";
    if (!G.loaded) return h + '<div class="card empty"><b>Loading…</b></div>';
    if (!gs.length) return h + '<div class="card empty"><b>No generator yet</b>' + (A.isOffice() ? '<button class="btn primary" data-gn="gen-new" style="margin-top:10px">+ Add generator</button>' : "The office adds the generators.") + "</div>";
    if (gs.length > 1) h += '<div class="chips" style="margin-bottom:12px">' + gs.map(function (g) { return '<button class="chip' + (G.gen === g.id ? " on" : "") + '" data-gn="gen" data-v="' + e(g.id) + '">' + e(g.name) + "</button>"; }).join("") + "</div>";
    var g = genOf(G.gen) && genOf(G.gen).active !== false ? genOf(G.gen) : gs[0]; G.gen = g.id;
    var o = stats(g);
    h += hero(o) + '<a class="btn primary block big gp-add" href="#/gen/log/' + e(g.id) + '">⛽ Diesel pumped – add</a>';
    if (o.n) h += '<div class="kpis gp-month">' + A.kpi("This month", n1(o.mon.litres), "L", o.mon.n + " pump" + (o.mon.n === 1 ? "" : "s")) + A.kpi("This month", kd3(o.mon.kd), "KD", "at the pump price") +
      A.kpi("All pumps", n1(o.litres), "L", kd3(o.kd) + " KD") + A.kpi("Hours logged", n1(o.hrs), "h", "between pumps") + "</div>";
    h += svcCard(o) + bars(o) + list(o);
    if (o.n) h += '<div class="btn-row" style="margin-top:14px"><button class="btn primary" data-gn="mpdf">📄 Month summary PDF</button><button class="btn" data-gn="xls">⬇ Excel</button>' + (A.canShare() ? '<button class="btn good" data-gn="share">' + (A.ICON.whatsapp || "") + "Share summary</button>" : "") + "</div>";
    return h;
  }
  function viewLog(genId, date) {
    if (!can()) return viewMain();
    var g = genOf(genId) || gensOn()[0];
    if (!g) return viewMain();
    var old = date ? G.logs.filter(function (l) { return l.genId === g.id && l.date === date && (l.pump || Number(l.litres) > 0); })[0] : null;
    var pr = old ? priceOf(old) : lastPrice(g.id), lit = old ? old.litres : "";
    phStart("pump|" + g.id + "|" + (old ? old.id : "new"), old ? old.photoIds : []);
    return back("#/gen", "Generator") + "<h1>" + (old ? "Change diesel pump" : "⛽ Diesel pumped") + '</h1><form id="gn-form" class="card stack gp-form" data-gen="' + e(g.id) + '"' + (old ? ' data-old="' + e(old.date) + '"' : "") + ">" +
      '<div class="gp-fgen"><i class="gp-bolt">⚡</i><b>' + e(g.name) + "</b></div>" +
      A.field("gn-date", "Pump date", "date", old ? old.date : A.today(), 'max="' + e(A.today()) + '"') +
      A.field("gn-meter", "Hour meter now (running hours on the generator)", "number", old ? old.meter : "", 'inputmode="decimal" step="0.1" placeholder="e.g. 1250.5" required') +
      '<div class="grid2">' + A.field("gn-litres", "Litres pumped", "number", lit, 'inputmode="decimal" step="0.01" required') + A.field("gn-price", "Price per litre (KD)", "number", kd3(pr), 'inputmode="decimal" step="0.001"') + "</div>" +
      '<div class="gp-amt"><small>Amount</small><b id="gp-amt">0.000 KD</b></div>' +
      '<div id="gp-prev" class="gp-prev"></div>' +
      A.field("gn-note", "Note (optional)", "text", old ? old.note || "" : "", "") + phBox() +
      '<div id="gn-msg" class="banner bad" hidden></div><div class="btn-row"><a class="btn" href="#/gen">Cancel</a><button class="btn primary" type="submit">Save</button></div>' +
      (old && A.isOffice() ? '<button type="button" class="btn bad block" data-gn="del" data-v="' + e(old.id) + '">Delete this pump</button>' : "") + "</form>";
  }
  /** live preview while typing: what this pump means against the pump before */
  function preview() {
    var f = document.getElementById("gn-form"); if (!f) return;
    var gid = f.getAttribute("data-gen"), d = f.querySelector("#f-gn-date").value, mt = f.querySelector("#f-gn-meter").value, L = Number(f.querySelector("#f-gn-litres").value) || 0, pr = Number(f.querySelector("#f-gn-price").value) || 0;
    var amt = Math.round(L * pr * 1000) / 1000, a = document.getElementById("gp-amt"); if (a) a.textContent = kd3(amt) + " KD";
    var P = pumpsOf(gid).filter(function (l) { return l.date !== (f.getAttribute("data-old") || d); }), pv = P.filter(function (l) { return l.date < d; }).pop(), box = document.getElementById("gp-prev");
    if (!box) return;
    if (!pv) { box.innerHTML = "<span>🟢 First entry for this generator – from the next pump the app works out everything.</span>"; return; }
    if (mt === "") { box.innerHTML = "<span>Last pump " + e(A.fmtDate(pv.date)) + " at meter <b>" + n1(pv.meter) + " h</b></span>"; return; }
    var hrs = Number(mt) - Number(pv.meter), days = dDiff(pv.date, d);
    if (!(hrs > 0)) { box.innerHTML = '<span class="bad">⚠ The meter must be more than ' + n1(pv.meter) + " h (pump on " + e(A.fmtDate(pv.date)) + ")</span>"; return; }
    box.innerHTML = "<span>Since " + e(A.fmtDate(pv.date)) + ": ran <b>" + n1(hrs) + " h</b> in " + days + " day" + (days === 1 ? "" : "s") + (days ? " (" + n1(hrs / days) + " h a day)" : "") + "</span>" +
      (L ? "<span>⛽ <b>" + n2(L / hrs) + " L / hour</b> · " + kd3(amt / hrs) + " KD / hour</span>" : "");
  }

  // ------------------------------------------------------------------ actions

  function msg(t) { var m = document.getElementById("gn-msg"); if (m) { m.hidden = !t; m.textContent = t || ""; } }
  function save(f) {
    var genId = f.getAttribute("data-gen"), g = genOf(genId), oldDate = f.getAttribute("data-old") || "";
    var date = f.querySelector("#f-gn-date").value, mt = f.querySelector("#f-gn-meter").value, L = Number(f.querySelector("#f-gn-litres").value), pr = Number(f.querySelector("#f-gn-price").value);
    if (!g) return msg("Choose the generator.");
    if (!date || date > A.today()) return msg("Choose the pump date (today or before).");
    if (mt === "" || !(Number(mt) >= 0)) return msg("Type the hour meter reading.");
    if (!(L > 0) || L > 20000) return msg("Type the litres pumped.");
    if (!(pr > 0) || pr > 5) return msg("Check the price per litre (e.g. 0.140).");
    var meter = Math.round(Number(mt) * 10) / 10, P = pumpsOf(genId).filter(function (l) { return l.date !== oldDate && l.date !== date; });
    var pv = P.filter(function (l) { return l.date < date; }).pop(), nx = P.filter(function (l) { return l.date > date; })[0];
    if (pv && meter <= Number(pv.meter)) return msg("The hour meter must be more than " + n1(pv.meter) + " h (the pump on " + A.fmtDate(pv.date) + ").");
    if (nx && meter >= Number(nx.meter)) return msg("The hour meter must be less than " + n1(nx.meter) + " h (the pump on " + A.fmtDate(nx.date) + ").");
    var same = G.logs.filter(function (l) { return l.genId === genId && l.date === date; })[0];
    if (same && date !== oldDate && (same.pump || Number(same.litres) > 0) && !f.__dupOk) { f.__dupOk = true; return msg("There is already a pump on " + A.fmtDate(date) + " – tap Save again to replace it."); }
    msg("");
    var u = user(), keep = same || null;
    var d = { genId: genId, genName: g.name || "", warehouse: g.warehouse || "", date: date, pump: true, hours: 0, meter: meter, litres: Math.round(L * 100) / 100, price: Math.round(pr * 1000) / 1000,
      amount: Math.round(L * pr * 1000) / 1000, note: f.querySelector("#f-gn-note").value.trim(), updatedAt: now(), updBy: u.name || "" };
    if (keep) { d.byUid = keep.byUid; d.byName = keep.byName || ""; d.at = keep.at; } else { d.byUid = u.uid; d.byName = u.name || ""; d.at = now(); }
    var btn = f.querySelector("button[type=submit]"); btn.disabled = true;
    phSave().then(function (ids) {
    d.photoIds = ids;
    var ops = [db().collection("genlogs").doc(genId + "_" + date).set(d)];
    if (oldDate && oldDate !== date) ops.push(db().collection("genlogs").doc(genId + "_" + oldDate).delete().catch(function () {}));
    return Promise.all(ops); }).then(function () {
      G.fkey = "";
      var pm = pv ? meter - Number(pv.meter) : 0;
      A.toast("Saved: " + n1(d.litres) + " L · " + kd3(d.amount) + " KD" + (pm > 0 ? " · " + n2(d.litres / pm) + " L/h" : ""));
      location.hash = "#/gen";
    }).catch(function (er) { btn.disabled = false; msg(errText(er)); });
  }

  function gensSheet() {
    var list = G.gens.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
    A.sheet('<h2 style="margin:0 0 10px">⚙ Generators</h2>' + (list.length ? '<div class="card flush list" style="margin-bottom:12px">' + list.map(function (g) {
      return '<button type="button" class="item" data-gn="gen-edit" data-id="' + e(g.id) + '"><div class="main"><b>' + e(g.name) + "</b><span>" + e(g.warehouse ? whName(g.warehouse) : "") +
        (g.tank ? " · tank " + n1(g.tank) + " L" : "") + "</span></div>" + (g.active === false ? '<div class="side"><span class="status muted">Not in use</span></div>' : "") + "</button>";
    }).join("") + "</div>" : '<p class="sub">No generators yet.</p>') +
      '<div class="btn-row"><button class="btn" data-close>Close</button><button class="btn primary" data-gn="gen-new">+ Add generator</button></div>');
  }
  function genForm(g) {
    g = g || {};
    var whs = A.tcfg().warehouses || [];
    A.sheet('<h2 style="margin:0 0 10px">' + (g.id ? "Change generator" : "Add generator") + "</h2>" +
      A.field("gg-name", "Name (e.g. Generator 1 – Ardiya)", "text", g.name || "", 'maxlength="60"') +
      '<div class="field"><label for="f-gg-wh">Warehouse / site</label><select id="f-gg-wh"><option value="">—</option>' + whs.map(function (w) {
        return '<option value="' + e(w.id) + '"' + (g.warehouse === w.id ? " selected" : "") + ">" + e(w.name) + "</option>";
      }).join("") + "</select></div>" +
      A.field("gg-tank", "Diesel tank size (litres, optional)", "number", g.tank || "", 'inputmode="decimal" min="0"') +
      A.field("gg-every", "Service every (running hours)", "number", g.svcEvery || SVC_EVERY, 'inputmode="numeric" min="0"') +
      (g.id ? '<label class="fuel-tog" style="margin:4px 0 10px"><input type="checkbox" id="f-gg-off"' + (g.active === false ? " checked" : "") + "> Not in use any more (hide it)</label>" : "") +
      '<div id="gg-msg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="gg-go">Save</button></div>', function (box, close) {
      box.querySelector("#gg-go").addEventListener("click", function () {
        var name = box.querySelector("#f-gg-name").value.trim(), m = box.querySelector("#gg-msg");
        if (!name) { m.hidden = false; m.textContent = "Type a name."; return; }
        var d = { name: name, warehouse: box.querySelector("#f-gg-wh").value, tank: Number(box.querySelector("#f-gg-tank").value) || 0, svcEvery: Number(box.querySelector("#f-gg-every").value) || SVC_EVERY,
          active: !(box.querySelector("#f-gg-off") && box.querySelector("#f-gg-off").checked), updatedAt: now(), by: user().name || "" };
        var ref = g.id ? db().collection("generators").doc(g.id) : db().collection("generators").doc();
        if (!g.id) d.at = now();
        (g.id ? ref.update(d) : ref.set(d)).then(function () { close(); A.toast("Saved"); }).catch(function (er) { m.hidden = false; m.textContent = errText(er); });
      });
    });
  }

  function rows(g) {
    var out = [["Pump date", "Generator", "Hour meter (h)", "Hours ran since last pump", "Days", "Hours a day", "Litres pumped", "Price / L (KD)", "Amount (KD)", "Litres / hour", "Litres / day", "KD / hour", "KD / day", "Note", "By"]];
    segs(g.id).forEach(function (x) {
      var l = x.l, r = function (v, d) { return v == null ? "" : Math.round(v * Math.pow(10, d)) / Math.pow(10, d); };
      out.push([l.date, g.name, Number(l.meter) || 0, x.prev ? r(x.hrs, 1) : "first", x.prev ? x.days : "", r(x.hpd, 1), Number(l.litres) || 0, priceOf(l), r(x.kd, 3), r(x.lph, 2), x.prev && x.days ? r((Number(l.litres) || 0) / x.days, 1) : "", r(x.kdh, 3), x.prev && x.days ? r(x.kd / x.days, 3) : "", l.note || "", l.byName || ""]);
    });
    return out;
  }
  function xls() {
    var gs = gensOn(), sheets = [], sum = [["Generator", "Pumps", "Litres", "KD", "Litres / hour", "Litres / day", "KD / hour", "KD / day", "Hours a day", "Last pump", "Meter at last pump", "Service every (h)", "Last service (h)", "Next service at (h)", "Hours left to service"]];
    gs.forEach(function (g) {
      var o = stats(g);
      sum.push([g.name, o.n, Math.round(o.litres * 100) / 100, Math.round(o.kd * 1000) / 1000, o.lph ? Math.round(o.lph * 100) / 100 : "", o.perDay ? Math.round(o.perDay * 10) / 10 : "", o.kdh ? Math.round(o.kdh * 1000) / 1000 : "", o.perDay && o.lph ? Math.round(o.perDay * o.kdh / o.lph * 1000) / 1000 : "", o.hpd != null ? Math.round(o.hpd * 10) / 10 : "", o.last ? o.last.l.date : "", o.last ? Number(o.last.l.meter) : "", o.svc.every || "", o.svc.last ? Number(o.svc.last.meter) : "", o.svc.nextAt != null ? o.svc.nextAt : "", o.svc.left != null ? Math.round(o.svc.left * 10) / 10 : ""]);
      if (o.svc.list.length) sheets.push({ name: ("Service " + String(g.name).replace(/[\\/?*\[\]:]/g, " ")).slice(0, 30), rows: [["Date", "Hour meter (h)", "What was done", "Cost (KD)", "Note", "By"]].concat(o.svc.list.map(function (x) { return [x.date, Number(x.meter) || 0, x.kind || "", Number(x.cost) || 0, x.note || "", x.by || ""]; })) });
      sheets.push({ name: String(g.name).replace(/[\\/?*\[\]:]/g, " ").slice(0, 30) || "Generator", rows: rows(g) });
    });
    try { A.saveFile(window.EZBackup.xlsx([{ name: "Summary", rows: sum }].concat(sheets)), "Generator diesel " + A.today() + ".xlsx"); }
    catch (er) { A.toast("Couldn't make the Excel file: " + er.message); }
  }
  // 8.6.21 (owner: "share monthly summary as a PDF"): every generator for one month
  function monName(ym) { var p = ym.split("-"); return new Date(+p[0], +p[1] - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" }); }
  function monthData(ym) {
    var gs = gensOn(), sum = [], pumps = [], svcs = [], stat = [], T = { n: 0, lit: 0, kd: 0, hrs: 0, rl: 0, rk: 0, days: 0, sv: 0, svkd: 0 };
    gs.forEach(function (g) {
      var o = stats(g), M = o.S.filter(function (x) { return x.l.date.slice(0, 7) === ym; }), R = M.filter(function (x) { return x.prev && x.hrs > 0; });
      var lit = A.sum(M, function (x) { return Number(x.l.litres) || 0; }), kd = A.sum(M, function (x) { return x.kd; });
      var hrs = A.sum(R, function (x) { return x.hrs; }), days = A.sum(R, function (x) { return x.days; }), rl = A.sum(R, function (x) { return Number(x.l.litres) || 0; }), rk = A.sum(R, function (x) { return x.kd; });
      T.n += M.length; T.lit += lit; T.kd += kd; T.hrs += hrs; T.rl += rl; T.rk += rk; T.days += days;
      var v = o.svc;
      sum.push([g.name, String(M.length), n1(lit), kd3(kd), hrs ? n1(hrs) : "-", hrs ? n2(rl / hrs) : "-", days ? n1(rl / days) : "-", days ? kd3(rk / days) : "-",
        v.left == null ? "-" : v.left <= 0 ? "Overdue" : "in " + n1(v.left) + " h"]);
      M.forEach(function (x) {
        pumps.push([A.fmtDate(x.l.date), g.name, n1(x.l.meter), x.prev ? n1(x.hrs) : "first", x.prev ? String(x.days) : "", n1(x.l.litres), kd3(priceOf(x.l)), kd3(x.kd), x.lph ? n2(x.lph) : "-"]);
      });
      v.list.filter(function (x) { return String(x.date).slice(0, 7) === ym; }).forEach(function (x) {
        T.sv++; T.svkd += Number(x.cost) || 0;
        svcs.push([A.fmtDate(x.date), g.name, n1(x.meter), x.kind || "Service", x.cost ? kd3(x.cost) : "", x.note || ""]);
      });
      stat.push([g.name, n1(v.every) + " h", v.last ? n1(v.last.meter) + " h · " + A.fmtDate(v.last.date) : "Not recorded", v.nextAt != null ? n1(v.nextAt) + " h" : "-",
        v.left == null ? "-" : v.left <= 0 ? "Overdue " + n1(-v.left) + " h" : n1(v.left) + " h", v.date && v.left > 0 ? A.fmtDate(v.date) : v.left != null && v.left <= 0 ? "Now" : "-"]);
    });
    pumps.sort(function (a, b) { return new Date(a[0]) - new Date(b[0]); });
    if (gs.length > 1) sum.push(["Total", String(T.n), n1(T.lit), kd3(T.kd), T.hrs ? n1(T.hrs) : "-", T.hrs ? n2(T.rl / T.hrs) : "-", "", "", ""]);
    return {
      period: monName(ym), gens: gs.map(function (g) { return g.name; }).join(", "), by: user().name || "", T: T,
      kpis: [["Diesel pumped", n1(T.lit) + " L"], ["Diesel cost", kd3(T.kd) + " KD"], ["Diesel pumps", String(T.n)], ["Hours ran", T.hrs ? n1(T.hrs) + " h" : "-"],
        ["Litres / hour", T.hrs ? n2(T.rl / T.hrs) : "-"], ["Litres / day", T.days ? n1(T.rl / T.days) : "-"], ["KD / day", T.days ? kd3(T.rk / T.days) : "-"],
        ["Services done", T.sv ? T.sv + (T.svkd ? " · " + kd3(T.svkd) + " KD" : "") : "None"]],
      sections: [
        { title: "BY GENERATOR", boldLast: gs.length > 1, rows: sum, cols: [["Generator", 32, "left"], ["Pumps", 13], ["Litres", 20, "right"], ["KD", 22, "right"], ["Hours ran", 19, "right"], ["L / hour", 17, "right"], ["L / day", 18, "right"], ["KD / day", 20, "right"], ["Service", 21]],
          note: "Hours ran = hour meter at this pump - hour meter at the pump before. Litres / hour = litres pumped / those hours (the tank is filled each time)." },
        { title: "DIESEL PUMPS", rows: pumps, empty: "No diesel pump this month.", cols: [["Date", 22, "left"], ["Generator", 32, "left"], ["Meter h", 20, "right"], ["Hours ran", 20, "right"], ["Days", 12], ["Litres", 20, "right"], ["Price / L", 18, "right"], ["Amount KD", 20, "right"], ["L / hour", 18, "right"]] },
        { title: "SERVICES DONE", rows: svcs, empty: "No service this month.", cols: [["Date", 22, "left"], ["Generator", 32, "left"], ["Meter h", 20, "right"], ["What was done", 38, "left"], ["Cost KD", 20, "right"], ["Note", 50, "left"]] },
        { title: "SERVICE STATUS (TODAY)", rows: stat, cols: [["Generator", 36, "left"], ["Every", 20], ["Last service", 46, "left"], ["Next at", 26, "right"], ["Hours left", 28, "right"], ["About", 26]] }
      ]
    };
  }
  function monthPdf(ym, share) {
    try {
      var d = monthData(ym), blob = A.P.buildGenMonthly(d).output("blob"), name = "Generator diesel " + ym + ".pdf";
      if (share) A.shareFile(blob, name, "Generator diesel · " + d.period + " · " + n1(d.T.lit) + " L · " + kd3(d.T.kd) + " KD"); else A.saveFile(blob, name);
    } catch (er) { A.toast("Couldn't make the PDF: " + er.message); }
  }
  function monthSheet() {
    var ms = [], d = new Date(); d.setDate(1);
    for (var i = 0; i < 12; i++) { ms.push(iso(d).slice(0, 7)); d.setMonth(d.getMonth() - 1); }
    A.sheet('<h2 style="margin:0 0 6px">📄 Month summary PDF</h2><p class="sub" style="margin:0 0 10px">All generators: diesel, cost, hours ran, litres / hour and day, pumps, services.</p>' +
      '<div class="field"><label for="f-gm-m">Month</label><select id="f-gm-m">' + ms.map(function (m) { return '<option value="' + m + '">' + e(monName(m)) + "</option>"; }).join("") + "</select></div>" +
      '<div class="btn-row"><button class="btn" id="gm-dl">⬇ Download</button>' + (A.canShare() ? '<button class="btn good" id="gm-sh">' + (A.ICON.whatsapp || "") + "Share PDF</button>" : "") + "</div>", function (box, close) {
      var m = function () { return box.querySelector("#f-gm-m").value; };
      box.querySelector("#gm-dl").addEventListener("click", function () { monthPdf(m(), false); close(); });
      var sh = box.querySelector("#gm-sh"); if (sh) sh.addEventListener("click", function () { monthPdf(m(), true); close(); });
    });
  }
  function shareText() {
    var g = genOf(G.gen) || gensOn()[0]; if (!g) return;
    var o = stats(g), last = o.last;
    var t = "⚡ " + g.name + " – diesel\n" + (last ? "Last pump " + A.fmtDate(last.l.date) + ": " + n1(last.l.litres) + " L, " + kd3(last.kd) + " KD, meter " + n1(last.l.meter) + " h\n" : "") +
      (o.lph ? "Litres per hour: " + n2(o.lph) + "\n" : "") + (o.perDay ? "Litres per day: " + n1(o.perDay) + "\n" : "") + (o.hpd != null ? "Runs about " + n1(o.hpd) + " h a day\n" : "") + (o.kdh ? "Cost: " + kd3(o.kdh) + " KD per hour" + (o.perDay ? " · " + kd3(o.perDay * o.kdh / o.lph) + " KD per day" : "") + "\n" : "") +
      (o.svc.every && o.svc.nextAt != null ? "🔧 " + svcLine(o.svc) + "\n" : "") + "This month: " + n1(o.mon.litres) + " L · " + kd3(o.mon.kd) + " KD" + (o.next ? "\nNext pump about " + A.fmtDate(o.next) : "");
    window.open("https://wa.me/?text=" + encodeURIComponent(t), "_blank");
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-gn]");
    if (!el || !A) return;
    var a = el.getAttribute("data-gn"), v = el.getAttribute("data-v");
    if (a === "gen") { G.gen = v; A.route(); }
    else if (a === "gens") gensSheet();
    else if (a === "gen-new") genForm(null);
    else if (a === "gen-edit") genForm(genOf(el.getAttribute("data-id")));
    else if (a === "ph-x") { var k = v.charAt(0), i = Number(v.slice(1)); (k === "k" ? G.keep : G.ph).splice(i, 1); phDraw(); }
    else if (a === "svc-add") { var sg = genOf(v); if (sg) svcForm(sg); }
    else if (a === "svc-del") {
      var dg = genOf(v), sid = el.getAttribute("data-id"); if (!dg || !confirm("Delete this service record?")) return;
      db().collection("generators").doc(dg.id).update({ services: (dg.services || []).filter(function (x) { return x.id !== sid; }), updatedAt: now() })
        .then(function () { A.toast("Deleted"); }).catch(function (er) { A.toast(errText(er)); });
    }
    else if (a === "xls") xls();
    else if (a === "mpdf") monthSheet();
    else if (a === "share") shareText();
    else if (a === "del") {
      if (!confirm("Delete this diesel pump?")) return;
      db().collection("genlogs").doc(v).delete().then(function () { A.toast("Deleted"); location.hash = "#/gen"; }).catch(function (er) { A.toast(errText(er)); });
    }
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!t.getAttribute || !t.getAttribute("data-gn-file") || !t.files || !t.files.length || !A) return;
    var files = Array.prototype.slice.call(t.files), room = MAXPH - G.keep.length - G.ph.length;
    if (files.length > room) A.toast("Up to " + MAXPH + " photos");
    files.slice(0, Math.max(0, room)).reduce(function (ch, f) {
      return ch.then(function () { return A.compressImage(f, 1280, 300000).then(function (d) { G.ph.push(d); phDraw(); }); });
    }, Promise.resolve()).catch(function (x) { A.toast(x.message); });
    t.value = "";
  });
  document.addEventListener("input", function (ev) { if (ev.target.closest && ev.target.closest("#gn-form")) preview(); });
  document.addEventListener("submit", function (ev) { if (ev.target.id === "gn-form") { ev.preventDefault(); save(ev.target); } });

  /** numbers count up once when they appear (only inside the generator page) */
  function countUp() {
    var els = document.querySelectorAll(".gp-num[data-gcount]:not([data-done])");
    if (!els.length) return;
    var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    els.forEach(function (el) {
      el.setAttribute("data-done", "1");
      if (reduce) return;
      var to = Number(el.getAttribute("data-gcount")), dec = Number(el.getAttribute("data-dec")) || 0, suf = el.textContent.replace(/^[\d.,-]+/, ""), t0 = performance.now(), dur = 900;
      (function step(t) {
        var k = Math.min(1, (t - t0) / dur), v = to * (1 - Math.pow(1 - k, 3));
        el.textContent = v.toFixed(dec) + suf;
        if (k < 1 && document.body.contains(el)) requestAnimationFrame(step);
      })(t0);
    });
  }

  /** 8.6.18 (owner: "a real separate icon under Fuel, very attractive and animated"): the generator tile – a glossy 3D app icon with a running
   *  generator drawing (spinning fan, flickering bolt, exhaust puffs), and per generator a tank ring + litres / hour + next pump. */
  var GENART = '<svg class="gx-art" viewBox="0 0 96 96" aria-hidden="true">' +
    '<g class="gx-puffs"><circle cx="74" cy="14" r="5"/><circle cx="80" cy="8" r="4"/><circle cx="70" cy="6" r="3"/></g>' +
    '<rect x="66" y="18" width="7" height="14" rx="2" fill="#475569"/>' +
    '<rect x="10" y="30" width="76" height="46" rx="9" fill="url(#gxBody)" stroke="rgba(255,255,255,.55)" stroke-width="1.5"/>' +
    '<rect x="16" y="76" width="10" height="7" rx="2" fill="#334155"/><rect x="70" y="76" width="10" height="7" rx="2" fill="#334155"/>' +
    '<circle cx="34" cy="53" r="15" fill="#0f172a" stroke="#fde68a" stroke-width="2"/>' +
    '<g class="gx-fan"><path d="M34 53 L34 40 A13 13 0 0 1 45 47 Z M34 53 L45 59 A13 13 0 0 1 34 66 Z M34 53 L23 59 A13 13 0 0 1 23 47 Z" fill="#fbbf24"/><circle cx="34" cy="53" r="3" fill="#fff"/></g>' +
    '<rect x="56" y="40" width="22" height="12" rx="3" fill="#0f172a"/><rect class="gx-led" x="59" y="43" width="7" height="6" rx="1.5" fill="#22c55e"/>' +
    '<path class="gx-bolt" d="M68 55 l-6 10 h5 l-3 9 l9 -12 h-5 l3 -7 z" fill="#fde047" stroke="#f59e0b" stroke-width="1"/>' +
    '<defs><linearGradient id="gxBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fb923c"/><stop offset="1" stop-color="#c2410c"/></linearGradient></defs></svg>';
  function ring(pct) {
    var p = pct == null ? 0 : Math.max(0, Math.min(100, pct)), c = 2 * Math.PI * 16, col = pct == null ? "rgba(255,255,255,.35)" : p <= 20 ? "#f87171" : p <= 45 ? "#fb923c" : "#34d399";
    return '<svg class="gx-ring" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="5"/>' +
      '<circle class="gx-ring-v" cx="20" cy="20" r="16" fill="none" stroke="' + col + '" stroke-width="5" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" style="--off:' + (c * (1 - p / 100)).toFixed(1) + ';--full:' + c.toFixed(1) + '" transform="rotate(-90 20 20)"/>' +
      '<text x="20" y="24" text-anchor="middle">' + (pct == null ? "⛽" : Math.round(p) + "%") + "</text></svg>";
  }
  function card() {
    A = window.EZApp;
    if (!can() || !G.loaded) return "";
    var gs = gensOn();
    var rowsH = gs.length ? gs.map(function (g) {
      var o = stats(g);
      return '<div class="gx-gen">' + ring(o.left) + '<div class="gx-gi"><b>' + e(g.name) + "</b><small>" +
        e(o.lph ? n2(o.lph) + " L/h · " + (o.perDay ? n1(o.perDay) + " L/day · " + kd3(o.perDay * o.kdh / o.lph) + " KD/day" : "") : o.last ? "Last pump " + A.fmtDate(o.last.l.date) : "No pump yet") + "</small></div>" +
        (o.next ? '<span class="gx-next' + (o.nextIn <= 1 ? " hot" : "") + '"><small>Next pump</small><b>' + (o.nextIn <= 0 ? "Now" : o.nextIn + "d") + "</b></span>" : "") +
        (o.svc.left != null ? '<span class="gx-next gx-svc' + (o.svc.level === "bad" ? " hot" : o.svc.level === "warn" ? " warn" : "") + '"><small>🔧 Service</small><b>' + (o.svc.left <= 0 ? "Due" : n1(o.svc.left) + "h") + "</b></span>" : "") + "</div>";
    }).join("") : '<div class="gx-gen"><div class="gx-gi"><b>Add your generator</b><small>⚙ Generators → + Add</small></div></div>';
    var mon = A.sum(gs.map(stats), function (o) { return o.mon.kd; }), lit = A.sum(gs.map(stats), function (o) { return o.mon.litres; });
    return '<a class="gx" href="#/gen"><span class="gx-aura"></span><span class="gx-icon">' + GENART + '</span><span class="gx-body"><span class="gx-t"><b>Generator</b><i>' +
      (gs.length ? n1(lit) + " L · " + kd3(mon) + " KD this month" : "Diesel tracker") + "</i></span>" + rowsH + '</span><span class="gx-go">›</span></a>';
  }

  (window.EZModules = window.EZModules || []).push({
    pages: {
      gen: function (parts) {
        A = window.EZApp;
        if (parts[1] === "log") return viewLog(parts[2], parts[3]);
        return viewMain();
      }
    },
    menu: function () {
      A = window.EZApp;
      if (!can()) return [];
      return [{ href: "#/gen", label: "Generator diesel", icon: A.ICON.fuel || A.ICON.clock, note: "Diesel pumps, litres per hour, cost" }];
    },
    banners: function () { A = window.EZApp; return can() && !A.isOffice() ? card() : ""; },
    afterRender: function () { A = window.EZApp; if (/^#\/gen/.test(location.hash)) { countUp(); preview(); phDraw(); phLoad(); } },
    holdRefresh: function (hash) { return /^#\/gen\/log\b/.test(hash); },
    subscribe: function (st, add) {
      A = window.EZApp;
      G.gens = []; G.logs = []; G.loaded = false;
      if (!can()) return;
      var from = iso(new Date(Date.now() - 400 * 864e5)), ok = 0;
      var done = function () { if (++ok >= 2) G.loaded = true; A.refresh(); };
      var first = [true, true];
      add(db().collection("generators").onSnapshot(function (s) {
        G.gens = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        if (first[0]) { first[0] = false; done(); } else A.refresh();
      }, function () { if (first[0]) { first[0] = false; done(); } }));
      add(db().collection("genlogs").where("date", ">=", from).onSnapshot(function (s) {
        G.logs = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        if (first[1]) { first[1] = false; done(); } else A.refresh();
      }, function () { if (first[1]) { first[1] = false; done(); } }));
    }
  });
  window.EZGen = { card: card, biz: function (ym) {
    if (!G.loaded) return null; // 8.9.136 business dashboard: diesel for the generators in a month
    var d = monthData(ym); return { litres: Math.round(d.T.lit), kd: Math.round(d.T.kd * 1000) / 1000, pumps: d.T.n, hours: Math.round(d.T.hrs) };
  } };
})();

/* 8.9.111: full refresh of the app files on every phone */
