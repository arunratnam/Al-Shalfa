/*
 * 7.16.24 Generator running hours + diesel (Fuel tab, owner's request): every day the generator person logs how many hours each
 * generator ran (out of 24) and how many litres of diesel were pumped into it that day (0 = none). The office sees day / week (Sat–Fri) /
 * month: running hours, % of the 24 h, average per day, days not logged, diesel pumped, and litres per hour "fill to fill" =
 * litres pumped ÷ hours the generator ran since the pump before (the diesel put in replaces what was burnt since the last fill).
 *
 * generators/{id}: name, warehouse, tank (L), active, at, by.          Office adds / changes them; generator people read.
 * genlogs/{genId_date}: genId, genName, warehouse, date, hours (0–24, decimal), meter (hour meter, optional), litres (0+), note,
 *   byUid, byName, at, updatedAt, updBy.                                One per generator per day (rules check the id).
 * Who: the office, or users.gen == true (People tick "⚡ Generator log", owner only).
 */
(function () {
  "use strict";

  var A;
  var G = { gens: [], logs: [], loaded: false, period: "month", anchor: "", gen: "all", form: null };

  function errText(er) {
    if (er && /permission/i.test((er.code || "") + " " + (er.message || "")))
      return "Firebase hasn't got the new generator rules yet. The owner must publish them once: Firebase console → Firestore Database → Rules → paste the new rules → Publish. Then save again.";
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
  function n1(x) { return (Math.round((Number(x) || 0) * 10) / 10).toLocaleString("en-US"); }
  function n2(x) { return (Math.round((Number(x) || 0) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  /** 13.5 → "13 h 30 min" */
  function hm(h) {
    var m = Math.round((Number(h) || 0) * 60), hh = Math.floor(m / 60), mm = m % 60;
    return hh + " h" + (mm ? " " + mm + " min" : "");
  }
  function hmShort(h) { var m = Math.round((Number(h) || 0) * 60); return Math.floor(m / 60) + ":" + ("0" + (m % 60)).slice(-2); }
  function gensOn() { return G.gens.filter(function (g) { return g.active !== false; }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }); }
  function genOf(id) { return G.gens.filter(function (g) { return g.id === id; })[0] || null; }
  function logOf(genId, date) { return G.logs.filter(function (l) { return l.genId === genId && l.date === date; })[0] || null; }
  function logsOf(genId) { return G.logs.filter(function (l) { return l.genId === genId; }).sort(function (a, b) { return a.date.localeCompare(b.date); }); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }

  // ------------------------------------------------------------------ periods and sums

  function weekStart(s) { var d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 1) % 7)); return iso(d); } // Saturday
  function range() {
    var a = G.anchor || A.today();
    if (G.period === "day") return { from: a, to: a, label: A.fmtDate(a) };
    if (G.period === "week") { var f = weekStart(a), t = addDays(f, 6); return { from: f, to: t, label: A.fmtDate(f) + " – " + A.fmtDate(t) }; }
    var m = a.slice(0, 7), last = iso(new Date(+m.slice(0, 4), +m.slice(5, 7), 0));
    return { from: m + "-01", to: last, label: A.monthLabel(m) };
  }
  function shift(dir) {
    var a = G.anchor || A.today();
    if (G.period === "day") G.anchor = addDays(a, dir);
    else if (G.period === "week") G.anchor = addDays(a, 7 * dir);
    else { var d = parse(a.slice(0, 7) + "-01"); d.setMonth(d.getMonth() + dir); G.anchor = iso(d); }
  }
  function days(from, to) { var out = []; for (var d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; }

  /** Fill-to-fill: for every pump of this generator, the hours it ran after the pump before, up to and including the pump day. */
  function fills(genId) {
    var ls = logsOf(genId), out = [], prev = null, hrs = 0, nDays = 0;
    ls.forEach(function (l) {
      hrs += Number(l.hours) || 0; nDays++;
      if ((Number(l.litres) || 0) > 0) {
        if (prev) out.push({ genId: genId, from: prev.date, to: l.date, days: nDays, hours: hrs, litres: Number(l.litres), lph: hrs > 0 ? Number(l.litres) / hrs : 0 });
        prev = l; hrs = 0; nDays = 0;
      }
    });
    return out;
  }
  /** Everything the report needs for the chosen period and generator(s). */
  function report() {
    var r = range(), today = A.today(), gs = gensOn().filter(function (g) { return G.gen === "all" || g.id === G.gen; });
    var ds = days(r.from, r.to), past = ds.filter(function (d) { return d <= today; });
    var rows = [], t = { hours: 0, litres: 0, logged: 0, missing: 0, possible: 0 };
    gs.forEach(function (g) {
      past.forEach(function (d) {
        if (g.at && d < iso(new Date(g.at)) && !logOf(g.id, d)) return; // before the generator was added
        var l = logOf(g.id, d);
        t.possible += 24;
        if (l) { t.hours += Number(l.hours) || 0; t.litres += Number(l.litres) || 0; t.logged++; } else t.missing++;
        rows.push({ g: g, date: d, l: l });
      });
    });
    var fl = [];
    gs.forEach(function (g) { fills(g.id).forEach(function (f) { if (f.to >= r.from && f.to <= r.to) { f.g = g; fl.push(f); } }); });
    fl.sort(function (a, b) { return a.to.localeCompare(b.to); });
    var fh = A.sum(fl, function (f) { return f.hours; }), fL = A.sum(fl, function (f) { return f.litres; });
    t.lph = fh > 0 ? fL / fh : 0;
    t.pct = t.possible ? t.hours / t.possible * 100 : 0;
    t.avg = t.logged ? t.hours / t.logged : 0;
    return { r: r, gens: gs, rows: rows, fills: fl, t: t };
  }

  // ------------------------------------------------------------------ pages

  function bar(h) { var p = Math.max(0, Math.min(100, (Number(h) || 0) / 24 * 100)); return '<span class="gn-bar"><i style="width:' + p.toFixed(1) + '%"></i></span>'; }

  function viewMain() {
    if (!can()) return '<div class="card empty"><b>Generator log</b>Only the office and the generator person can open this.</div>';
    var office = A.isOffice(), gs = gensOn(), today = A.today();
    var h = back(office ? "#/claims" : "#/more", office ? "Fuel" : "More") +
      '<div class="spread"><h1>⚡ Generator</h1><span class="row">' + (office ? '<button class="btn small" data-gn="gens">⚙ Generators</button>' : "") +
      (gs.length ? '<a class="btn small primary" href="#/gen/log">+ Log hours</a>' : "") + "</span></div>" +
      '<p class="sub">Running hours each day (out of 24) and diesel pumped. Log every day; on pump days also type the litres.</p>';
    if (!G.loaded) return h + '<div class="card empty"><b>Loading…</b></div>';
    if (!gs.length) return h + '<div class="card empty"><b>No generator added yet</b>' + (office ? '<button class="btn primary" data-gn="gen-new" style="margin-top:10px">+ Add generator</button>' : "Ask the office to add the generator.") + "</div>";

    // today, one row per generator
    h += '<div class="section-title"><h2>Today · ' + e(A.fmtDate(today)) + '</h2></div><div class="card flush list">' + gs.map(function (g) {
      var l = logOf(g.id, today);
      return '<a class="item" href="#/gen/log/' + e(g.id) + "/" + today + '"><div class="main"><b>' + e(g.name) + "</b><span>" +
        (l ? hm(l.hours) + " of 24 h" + (l.litres ? " · ⛽ " + n1(l.litres) + " L pumped" : "") + " · by " + e(l.byName || "") : "Not logged yet") + "</span>" +
        (l ? bar(l.hours) : "") + '</div><div class="side">' + (l ? '<span class="status good">Logged</span>' : '<span class="status warn">Log now</span>') + "</div></a>";
    }).join("") + "</div>";

    // period report
    var R = report(), t = R.t;
    h += '<div class="section-title"><h2>Report</h2></div>' +
      '<div class="chips" style="margin-bottom:8px">' + [["day", "Day"], ["week", "Week"], ["month", "Month"]].map(function (p) {
        return '<button class="chip' + (G.period === p[0] ? " on" : "") + '" data-gn="period" data-v="' + p[0] + '">' + p[1] + "</button>";
      }).join("") + (gs.length > 1 ? '<span style="width:10px"></span>' + [{ id: "all", name: "All generators" }].concat(gs).map(function (g) {
        return '<button class="chip' + (G.gen === g.id ? " on" : "") + '" data-gn="gen" data-v="' + e(g.id) + '">' + e(g.name) + "</button>";
      }).join("") : "") + "</div>" +
      '<div class="gn-nav"><button class="btn small" data-gn="prev" aria-label="Earlier">‹</button><b>' + e(R.r.label) + '</b><button class="btn small" data-gn="next" aria-label="Later"' + (R.r.to >= today ? " disabled" : "") + ">›</button></div>" +
      '<div class="kpis">' +
        A.kpi("Running hours", hm(t.hours), "", t.possible ? "of " + n1(t.possible) + " h · " + Math.round(t.pct) + "%" : "") +
        A.kpi("Average per day", hm(t.avg), "", A.plural(t.logged, "day") + " logged") +
        A.kpi("Diesel pumped", n1(t.litres), "L", A.plural(R.rows.filter(function (x) { return x.l && Number(x.l.litres) > 0; }).length, "pump") + " in this " + (G.period === "day" ? "day" : G.period)) +
        A.kpi("Litres per hour", t.lph ? n2(t.lph) : "—", t.lph ? "L/h" : "", "fill to fill") +
      "</div>" +
      (t.missing ? '<div class="banner warn" style="margin-top:10px">⚠ ' + A.plural(t.missing, "day") + " not logged in this " + (G.period === "day" ? "day" : G.period) + ".</div>" : "");

    // day by day
    var multi = R.gens.length > 1;
    var rows = R.rows.slice().sort(function (a, b) { return b.date.localeCompare(a.date) || String(a.g.name).localeCompare(String(b.g.name)); });
    h += '<div class="section-title"><h2>Day by day</h2><span class="row"><button class="btn small" data-gn="pdf">⬇ PDF</button>' +
      (A.canShare && A.canShare() ? '<button class="btn small" data-gn="share">Share</button>' : "") + '<button class="btn small" data-gn="xls">Excel</button></span></div>' +
      (rows.length ? '<div class="card flush table-wrap"><table class="gn-t"><thead><tr><th>Date</th>' + (multi ? "<th>Generator</th>" : "") +
        '<th>Running hours (of 24)</th><th class="r">%</th><th class="r">Diesel pumped</th><th class="r">Meter</th><th>By</th></tr></thead><tbody>' +
        rows.map(function (x) {
          var l = x.l, href = "#/gen/log/" + e(x.g.id) + "/" + x.date;
          return '<tr class="' + (l ? "" : "gn-miss") + '" data-href="' + href + '"><td><a href="' + href + '">' + e(A.fmtDate(x.date)) + "</a></td>" + (multi ? "<td>" + e(x.g.name) + "</td>" : "") +
            (l ? "<td><b>" + hmShort(l.hours) + "</b> " + bar(l.hours) + '</td><td class="r">' + Math.round(l.hours / 24 * 100) + '%</td><td class="r">' + (l.litres ? "⛽ <b>" + n1(l.litres) + "</b> L" : "—") +
              '</td><td class="r">' + (l.meter != null && l.meter !== "" ? n1(l.meter) : "") + "</td><td>" + e(l.byName || "") + "</td>"
              : '<td colspan="' + 5 + '"><span class="status warn">Not logged</span></td>') + "</tr>";
        }).join("") + "</tbody></table></div>" : '<div class="card empty"><b>Nothing in this period</b></div>');

    // fill to fill
    h += '<div class="section-title"><h2>Between diesel pumps</h2></div>' +
      (R.fills.length ? '<div class="card flush table-wrap"><table><thead><tr><th>Pumped on</th>' + (multi ? "<th>Generator</th>" : "") + '<th>Since the pump on</th><th class="r">Days</th><th class="r">Hours ran</th><th class="r">Diesel</th><th class="r">L / hour</th></tr></thead><tbody>' +
        R.fills.slice().reverse().map(function (f) {
          return "<tr><td>" + e(A.fmtDate(f.to)) + "</td>" + (multi ? "<td>" + e(f.g.name) + "</td>" : "") + "<td>" + e(A.fmtDate(f.from)) + '</td><td class="r">' + f.days + '</td><td class="r">' + hm(f.hours) +
            '</td><td class="r">' + n1(f.litres) + ' L</td><td class="r"><b>' + (f.hours ? n2(f.lph) : "—") + "</b></td></tr>";
        }).join("") + "</tbody></table></div>"
        : '<div class="card empty"><b>No two diesel pumps yet in this period</b>Litres per hour shows from the second pump: diesel pumped ÷ hours the generator ran since the pump before.</div>');
    return h;
  }

  function viewLog(genId, date) {
    if (!can()) return '<div class="card empty"><b>Only the office and the generator person can log hours.</b></div>';
    var gs = gensOn(), today = A.today();
    if (!G.loaded) return '<div class="card empty"><b>Loading…</b></div>';
    if (!gs.length) return back("#/gen", "Generator") + '<div class="card empty"><b>No generator added yet</b>Ask the office to add the generator.</div>';
    genId = genId && genOf(genId) ? genId : gs[0].id;
    date = /^\d{4}-\d{2}-\d{2}$/.test(date || "") && date <= today ? date : today;
    var l = logOf(genId, date), hrs = l ? Number(l.hours) || 0 : null, H = hrs == null ? "" : Math.floor(Math.round(hrs * 60) / 60), M = hrs == null ? "" : Math.round(hrs * 60) % 60;
    var prevMeter = logsOf(genId).filter(function (x) { return x.date < date && x.meter != null && x.meter !== ""; }).pop();
    return back("#/gen", "Generator") + "<h1>" + (l ? "Change the log" : "Log generator hours") + "</h1>" +
      '<form id="gn-form" class="card" autocomplete="off" data-gen="' + e(genId) + '">' +
      (gs.length > 1 ? '<div class="field"><label for="f-gn-gen">Generator</label><select id="f-gn-gen" name="gen">' + gs.map(function (g) {
        return '<option value="' + e(g.id) + '"' + (g.id === genId ? " selected" : "") + ">" + e(g.name) + (g.warehouse ? " · " + e(A.st && window.EZApp ? whName(g.warehouse) : g.warehouse) : "") + "</option>";
      }).join("") + "</select></div>" : '<p class="sub" style="margin-top:0">Generator: <b>' + e(gs[0].name) + "</b></p>") +
      A.field("gn-date", "Date", "date", date, 'max="' + today + '" required') +
      (l ? '<div class="banner info" style="margin-bottom:10px">Already logged by ' + e(l.byName || "") + " – saving changes it.</div>" : "") +
      '<div class="field"><label>Running hours this day (out of 24)</label><div class="gn-hm"><input id="f-gn-h" type="number" inputmode="numeric" min="0" max="24" step="1" placeholder="0" value="' + e(H) + '" aria-label="Hours"><span>h</span>' +
        '<input id="f-gn-m" type="number" inputmode="numeric" min="0" max="59" step="1" placeholder="0" value="' + e(M) + '" aria-label="Minutes"><span>min</span></div>' +
        '<div class="row" style="margin-top:8px"><button type="button" class="btn small" data-gn="h24">Ran all day (24 h)</button><button type="button" class="btn small" data-gn="h0">Off all day (0)</button></div></div>' +
      A.field("gn-litres", "Diesel pumped this day (litres) – 0 if none", "number", l ? (l.litres || 0) : "", 'inputmode="decimal" min="0" step="any" placeholder="0"') +
      A.field("gn-meter", "Hour meter reading (optional)", "number", l && l.meter != null ? l.meter : "", 'inputmode="decimal" min="0" step="any"') +
      (prevMeter ? '<p class="sub" id="gn-meter-hint" data-prev="' + e(prevMeter.meter) + '" style="margin:-6px 0 10px">Last reading ' + n1(prevMeter.meter) + " on " + e(A.fmtDate(prevMeter.date)) + "</p>" : "") +
      A.field("gn-note", "Note (optional)", "text", l ? l.note || "" : "", 'maxlength="300"') +
      '<div id="gn-msg" class="banner bad" hidden></div>' +
      '<div class="btn-row"><a class="btn" href="#/gen">Cancel</a><button class="btn primary" type="submit">' + (l ? "Save changes" : "Save") + "</button></div>" +
      (l && A.isOffice() ? '<p style="margin:12px 0 0"><button type="button" class="link bad-link" data-gn="del" data-id="' + e(l.id) + '">Delete this log</button></p>' : "") +
      "</form>";
  }
  function whName(id) { var w = (A.tcfg().warehouses || []).filter(function (x) { return x.id === id; })[0]; return w ? w.name : id; }

  // ------------------------------------------------------------------ actions

  function msg(t) { var m = document.getElementById("gn-msg"); if (m) { m.hidden = !t; m.textContent = t || ""; } }
  function save(f) {
    var genId = f.querySelector("#f-gn-gen") ? f.querySelector("#f-gn-gen").value : f.getAttribute("data-gen"), g = genOf(genId);
    var date = f.querySelector("#f-gn-date").value, today = A.today();
    var hv = f.querySelector("#f-gn-h").value, mv = f.querySelector("#f-gn-m").value;
    var H = Number(hv || 0), M = Number(mv || 0), L = Number(f.querySelector("#f-gn-litres").value || 0), mt = f.querySelector("#f-gn-meter").value;
    if (!g) return msg("Choose the generator.");
    if (!date || date > today) return msg("Choose a date up to today.");
    if (hv === "" && mv === "") return msg("Type the running hours (0 if it was off).");
    if (!(H >= 0 && M >= 0 && M < 60 && Math.floor(H) === H && Math.floor(M) === M)) return msg("Hours and minutes must be whole numbers (minutes 0–59).");
    var hours = Math.round((H + M / 60) * 10000) / 10000;
    if (hours > 24) return msg("A day has 24 hours – the running hours can't be more than 24.");
    if (!(L >= 0) || L > 20000) return msg("Check the diesel litres.");
    var meter = mt === "" ? null : Number(mt);
    if (meter != null && !(meter >= 0)) return msg("Check the hour meter reading.");
    msg("");
    var u = user(), id = genId + "_" + date, old = logOf(genId, date);
    var d = { genId: genId, genName: g.name || "", warehouse: g.warehouse || "", date: date, hours: hours, litres: L, meter: meter, note: f.querySelector("#f-gn-note").value.trim(),
      updatedAt: now(), updBy: u.name || "" };
    if (old) { d.byUid = old.byUid; d.byName = old.byName || ""; d.at = old.at; }
    else { d.byUid = u.uid; d.byName = u.name || ""; d.at = now(); }
    var btn = f.querySelector("button[type=submit]"); btn.disabled = true;
    db().collection("genlogs").doc(id).set(d).then(function () {
      A.toast("Saved: " + hm(hours) + (L ? " · " + n1(L) + " L" : ""));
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
      (g.id ? '<label class="fuel-tog" style="margin:4px 0 10px"><input type="checkbox" id="f-gg-off"' + (g.active === false ? " checked" : "") + "> Not in use any more (hide it)</label>" : "") +
      '<div id="gg-msg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="gg-go">Save</button></div>', function (box, close) {
      box.querySelector("#gg-go").addEventListener("click", function () {
        var name = box.querySelector("#f-gg-name").value.trim(), m = box.querySelector("#gg-msg");
        if (!name) { m.hidden = false; m.textContent = "Type a name."; return; }
        var d = { name: name, warehouse: box.querySelector("#f-gg-wh").value, tank: Number(box.querySelector("#f-gg-tank").value) || 0,
          active: !(box.querySelector("#f-gg-off") && box.querySelector("#f-gg-off").checked), updatedAt: now(), by: user().name || "" };
        var ref = g.id ? db().collection("generators").doc(g.id) : db().collection("generators").doc();
        if (!g.id) d.at = now();
        (g.id ? ref.update(d) : ref.set(d)).then(function () { close(); A.toast("Saved"); }).catch(function (er) { m.hidden = false; m.textContent = errText(er); });
      });
    });
  }

  function exportData() {
    var R = report(), multi = R.gens.length > 1;
    return { R: R, title: "Generator running hours", period: R.r.label, gens: R.gens.map(function (g) { return g.name; }).join(", "),
      rows: R.rows.slice().sort(function (a, b) { return a.date.localeCompare(b.date) || String(a.g.name).localeCompare(String(b.g.name)); }), multi: multi };
  }
  function pdf(share) {
    var x = exportData(), R = x.R;
    try {
      var blob = A.P.buildGenReport({
        period: x.period, gens: x.gens, by: user().name || "", multi: x.multi,
        kpis: [["Running hours", hm(R.t.hours)], ["Of possible", R.t.possible ? n1(R.t.possible) + " h · " + Math.round(R.t.pct) + "%" : "—"], ["Average per day", hm(R.t.avg)],
          ["Diesel pumped", n1(R.t.litres) + " L"], ["Litres per hour", R.t.lph ? n2(R.t.lph) + " L/h" : "—"], ["Days not logged", String(R.t.missing)]],
        days: x.rows.map(function (r) {
          var l = r.l;
          return [A.fmtDate(r.date)].concat(x.multi ? [r.g.name] : []).concat(l ? [hmShort(l.hours), Math.round(l.hours / 24 * 100) + "%", l.litres ? n1(l.litres) + " L" : "-", l.meter != null && l.meter !== "" ? n1(l.meter) : "", l.byName || ""] : ["NOT LOGGED", "", "", "", ""]);
        }),
        fills: R.fills.map(function (f) { return [A.fmtDate(f.to)].concat(x.multi ? [f.g.name] : []).concat([A.fmtDate(f.from), String(f.days), hm(f.hours), n1(f.litres) + " L", f.hours ? n2(f.lph) : "-"]); })
      }, A.C).output("blob");
      var name = "Generator " + R.r.from + (R.r.to !== R.r.from ? " to " + R.r.to : "") + ".pdf";
      if (share) A.shareFile(blob, name, "Generator running hours · " + x.period); else A.saveFile(blob, name);
    } catch (er) { A.toast("Couldn't make the PDF: " + er.message); }
  }
  function xls() {
    var x = exportData(), R = x.R;
    var daily = [["Date", "Generator", "Running hours", "Hours (decimal)", "% of 24 h", "Diesel pumped (L)", "Hour meter", "Note", "Logged by"]];
    x.rows.forEach(function (r) {
      var l = r.l;
      daily.push(l ? [r.date, r.g.name, hmShort(l.hours), Math.round(l.hours * 100) / 100, Math.round(l.hours / 24 * 1000) / 10, Number(l.litres) || 0, l.meter == null ? "" : l.meter, l.note || "", l.byName || ""]
        : [r.date, r.g.name, "NOT LOGGED", "", "", "", "", "", ""]);
    });
    var fl = [["Pumped on", "Generator", "Since the pump on", "Days", "Hours ran", "Diesel pumped (L)", "Litres per hour"]];
    R.fills.forEach(function (f) { fl.push([f.to, f.g.name, f.from, f.days, Math.round(f.hours * 100) / 100, f.litres, f.hours ? Math.round(f.lph * 100) / 100 : ""]); });
    var sum = [["Period", R.r.label], ["Generators", x.gens], ["Running hours", Math.round(R.t.hours * 100) / 100], ["Possible hours", R.t.possible], ["% of the time", Math.round(R.t.pct * 10) / 10],
      ["Average per logged day (h)", Math.round(R.t.avg * 100) / 100], ["Days logged", R.t.logged], ["Days not logged", R.t.missing], ["Diesel pumped (L)", R.t.litres], ["Litres per hour (fill to fill)", R.t.lph ? Math.round(R.t.lph * 100) / 100 : ""]];
    try { A.saveFile(window.EZBackup.xlsx([{ name: "Summary", rows: sum }, { name: "Day by day", rows: daily }, { name: "Between pumps", rows: fl }]), "Generator " + R.r.from + " to " + R.r.to + ".xlsx"); }
    catch (er) { A.toast("Couldn't make the Excel file: " + er.message); }
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-gn]");
    if (!el || !A) return;
    var a = el.getAttribute("data-gn"), v = el.getAttribute("data-v");
    if (a === "period") { G.period = v; A.route(); }
    else if (a === "gen") { G.gen = v; A.route(); }
    else if (a === "prev" || a === "next") { shift(a === "next" ? 1 : -1); if ((G.anchor || "") > A.today()) G.anchor = A.today(); A.route(); }
    else if (a === "gens") gensSheet();
    else if (a === "gen-new") { var c = document.querySelector(".sheet [data-close]"); if (c) c.click(); setTimeout(function () { genForm(null); }, 60); }
    else if (a === "gen-edit") { var g = genOf(el.getAttribute("data-id")), c2 = document.querySelector(".sheet [data-close]"); if (c2) c2.click(); setTimeout(function () { genForm(g); }, 60); }
    else if (a === "h24" || a === "h0") { var f = document.getElementById("gn-form"); if (f) { f.querySelector("#f-gn-h").value = a === "h24" ? 24 : 0; f.querySelector("#f-gn-m").value = 0; } }
    else if (a === "pdf" || a === "share") pdf(a === "share");
    else if (a === "xls") xls();
    else if (a === "del") {
      var id = el.getAttribute("data-id");
      A.sheet('<h2 style="margin:0 0 10px">Delete this log?</h2><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn bad" id="gn-del-go">Delete</button></div>', function (box, close) {
        box.querySelector("#gn-del-go").addEventListener("click", function () {
          db().collection("genlogs").doc(id).delete().then(function () { close(); A.toast("Deleted"); location.hash = "#/gen"; }).catch(function (er) { A.toast(errText(er)); });
        });
      });
    }
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!A || !t || !t.closest || !t.closest("#gn-form")) return;
    var f = t.closest("#gn-form");
    // another generator / day: open that day's log (to see or change it)
    if (t.id === "f-gn-gen" || t.id === "f-gn-date") {
      var gid = f.querySelector("#f-gn-gen") ? f.querySelector("#f-gn-gen").value : f.getAttribute("data-gen");
      location.hash = "#/gen/log/" + gid + "/" + f.querySelector("#f-gn-date").value;
    }
  });
  // hour meter: offer the hours since the last reading, while typing (so the Save button never jumps when the box is left)
  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (!A || !t || t.id !== "f-gn-meter") return;
    {
      var hint = document.getElementById("gn-meter-hint"), prev = hint ? Number(hint.getAttribute("data-prev")) : NaN, cur = Number(t.value);
      if (hint && t.value !== "" && isFinite(prev)) {
        var diff = cur - prev;
        hint.innerHTML = diff < 0 ? "⚠ Lower than the last reading (" + n1(prev) + ") – please check." : "Since the last reading: <b>" + hm(diff) + "</b>" + (diff <= 24 ? ' <button type="button" class="link" data-gn="use-meter" data-v="' + diff + '">Use as today\'s hours</button>' : " (more than one day)");
      }
    }
  });
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-gn="use-meter"]');
    if (!b) return;
    var mins = Math.round(Number(b.getAttribute("data-v")) * 60), f = document.getElementById("gn-form");
    if (f) { f.querySelector("#f-gn-h").value = Math.floor(mins / 60); f.querySelector("#f-gn-m").value = mins % 60; }
  });
  document.addEventListener("submit", function (ev) { if (ev.target.id === "gn-form") { ev.preventDefault(); save(ev.target); } });

  /** Card in the office Fuel tab (and wherever useful): today's state + this month. */
  function card() {
    A = window.EZApp;
    if (!can()) return "";
    var gs = gensOn(), today = A.today(), m = today.slice(0, 7);
    if (!G.loaded) return "";
    var mon = G.logs.filter(function (l) { return l.date.slice(0, 7) === m && gs.some(function (g) { return g.id === l.genId; }); });
    var notYet = gs.filter(function (g) { return !logOf(g.id, today); });
    return '<a class="card gn-card" href="#/gen"><div class="gn-ic">⚡</div><div class="main"><div class="eyebrow">Generator running hours</div>' +
      (gs.length ? "<b>" + hm(A.sum(mon, function (l) { return l.hours; })) + "</b> this month · ⛽ " + n1(A.sum(mon, function (l) { return l.litres; })) + " L diesel" +
        '<div class="sub" style="margin:2px 0 0">' + (notYet.length ? "Today not logged yet: " + e(notYet.map(function (g) { return g.name; }).join(", ")) : "✓ Today logged") + "</div>"
        : "<b>Track generator hours and diesel</b><div class=\"sub\" style=\"margin:2px 0 0\">Add your generator to start</div>") +
      '</div><span class="gn-go">›</span></a>';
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
      var miss = gensOn().filter(function (g) { return !logOf(g.id, A.today()); }).length;
      return [{ href: "#/gen", label: "Generator hours", icon: A.ICON.fuel || A.ICON.clock, note: "Running hours and diesel per day / week / month", badge: G.loaded && user().gen === true && miss ? miss : "" }];
    },
    banners: function () {
      A = window.EZApp;
      // the generator person (not the office – they have the Fuel tab card) gets a reminder until today is logged
      if (!can() || A.isOffice() || !G.loaded) return "";
      var miss = gensOn().filter(function (g) { return !logOf(g.id, A.today()); });
      return miss.length ? '<a class="banner info banner-link" href="#/gen/log/' + e(miss[0].id) + "/" + A.today() + '">⚡ Log today\'s generator hours' + (miss.length > 1 ? " (" + miss.length + ")" : "") + " →</a>" : "";
    },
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
  window.EZGen = { card: card };
})();
