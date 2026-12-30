/*
 * Warehouse: goods IN and OUT notes with customers, items (package, qty, L × W × H → CBM; SQM is kept in the data but not shown: box footprints don't give floor space) and a PDF to share.
 * Who: supervisors and above, and staff the admin ticked "Warehouse IN/OUT" on the People page.
 * Data: customers/{id}, whmoves/{id} (numbered IN-2026-0001 / OUT-2026-0001 through whcounters/{type-year}).
 */
(function () {
  "use strict";

  var A; // window.EZApp (helpers from app.js), set on first use
  var W = { customers: [], moves: [], jobs: [], loaded: false, err: null, extra: {}, history: {},
    f: { type: "all", month: "", wh: "all", cust: "all", q: "" }, pad: null, cq: "",
    ph: { keep: [], add: [] }, dph: {}, lph: {}, photoCache: {}, day: "", months: {}, rwh: "all" };
  var MAX_PHOTOS = 12, MAX_DMG_PHOTOS = 6, MAX_LINE_PHOTOS = 3;
  // 8.9.40 (owner): ready-made damage remarks – one tap adds them to the line's damage details
  var DMG_NOTES = ["Damage found in the bottom layer of the pallet", "Crushed / deformed outer carton", "Torn shrink wrap", "Leaking / wet carton", "Damaged on arrival (before storage)", "Damaged during handling", "Expired / near expiry", "Customer refused – damaged"];
  var DAMAGES = ["Crushed / dented", "Wet / water damage", "Torn / open packing", "Broken", "Missing / short", "Scratched", "Leaking", "Other"];

  // package types, with usual sizes in cm used to fill empty boxes (all can be changed)
  var PKGS = [["pallet", "Pallet", [120, 100, ""]], ["box", "Box", ["", "", ""]], ["pcs", "Pieces", ["", "", ""]], ["pq", "Pcs / Qty", ["", "", ""]], ["crate", "Crate", ["", "", ""]],
    ["cs", "Carton (small)", [30, 20, 20]], ["cm", "Carton (medium)", [45, 35, 30]], ["cl", "Carton (large)", [60, 45, 45]],
    ["c20", "Container 20ft", [590, 235, 239]], ["c40", "Container 40ft", [1203, 235, 239]], ["other", "Other", ["", "", ""]]];
  /** package words from a packing list → our package type */
  function pkgKey(t) {
    t = String(t || "").toLowerCase();
    if (!t) return "pallet";
    if (/pallet|plt/.test(t)) return "pallet";
    if (/crate/.test(t)) return "crate";
    if (/40/.test(t) && /cont|ft/.test(t)) return "c40";
    if (/20/.test(t) && /cont|ft/.test(t)) return "c20";
    if (/carton|ctn|case/.test(t)) return "cm";
    if (/box|bx/.test(t)) return "box";
    if (/pcs|piece|nos|units?\b|each/.test(t)) return "pcs";
    return "other";
  }
  function pkgName(k) { var p = PKGS.filter(function (x) { return x[0] === k; })[0]; return p ? p[1] : k || ""; }

  function e(s) { return A.esc(s); }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function n2(x) { return (Math.round((Number(x) || 0) * 100) / 100).toFixed(2); }
  // 8.9.225 round to 0.001 CBM: the computer keeps 1041.9695 as 1041.96949999…, so a tiny step up makes an exact half always round up
  function r3(x) { return Math.round(x * 1000 + 1e-6) / 1000; }
  function calc(it) {
    var q = (Number(it.qty) || 0) + (Number(it.per) > 1 && Number(it.loose) > 0 ? Number(it.loose) / Number(it.per) : 0), l = Number(it.l) || 0, w = Number(it.w) || 0, h = Number(it.h) || 0;
    if (Number(it.cbmStk) > 0) it.cbm = r3(Number(it.cbmStk) * q); // 8.9.160 goods out of a shipment with a shared total CBM: the CBM they came in with
    else if (Number(it.cbmFix) > 0) it.cbm = r3(Number(it.cbmFix)); // 8.9.229 adjusted by hand, the sizes stay as they are
    else if (l * w * h > 0) it.cbm = r3(l * w * h / 1e6 * q);
    else if (Number(it.cbmEa) > 0) it.cbm = r3(Number(it.cbmEa) * q);
    else if ("cbmIn" in it) it.cbm = Math.round((Number(it.cbmIn) || 0) * 1000) / 1000; // typed straight in (no sizes)
    else it.cbm = Number(it.cbm) || 0;
    it.sqm = Math.round(l * w / 1e4 * q * 100) / 100;
    return it;
  }
  /** 8.9.160 (owner: "the same volume has to be released"): CBM of 1 package of a stock batch that came in with a share of the note's total CBM
   *  (sizes alone would give less / more than what was received). "" = no share in this batch, the sizes decide as always. */
  function stkEa(b) { return b && b.shared && b.qty > 1e-9 && b.cbm > 0 ? Math.round(b.cbm / b.qty * 1e9) / 1e9 : ""; }
  function totals(items) {
    return items.reduce(function (t, it) {
      t.qty += Number(it.qty) || 0; t.loose += Number(it.loose) || 0; t.cbm += Number(it.cbm) || 0; t.sqm += Number(it.sqm) || 0; return t;
    }, { qty: 0, loose: 0, cbm: 0, sqm: 0 });
  }
  function nowHM() { var d = new Date(); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
  function canEdit(m) { return A.isOffice() || (A.st.user && m.createdByUid === A.st.user.uid); }
  function findMove(id) { return W.moves.filter(function (m) { return m.id === id; })[0] || W.extra[id] || null; }
  function findCust(id) { return W.customers.filter(function (c) { return c.id === id; })[0] || null; }
  /** A saved photo (cached). */
  function photo(id) {
    if (W.photoCache[id]) return Promise.resolve(W.photoCache[id]);
    return A.S.getWhPhoto(id).then(function (d) { if (d) W.photoCache[id] = d; return d; });
  }
  function photoGrid(ids, removable) {
    return ids.map(function (id) {
      return '<div class="wh-ph"><img alt="Photo" data-whph="' + e(id) + '"' + (W.photoCache[id] ? ' src="' + W.photoCache[id] + '"' : "") + ">" +
        (removable ? '<button type="button" class="wh-ph-x" data-wa="ph-del" data-id="' + e(id) + '" aria-label="Remove photo">×</button>' : "") + "</div>";
    }).join("");
  }
  /** Photos on the form: saved ones (keep) and new ones (add, not uploaded yet). */
  function drawFormPhotos() {
    var box = document.getElementById("wh-photos");
    if (!box) return;
    box.innerHTML = photoGrid(W.ph.keep, true) + W.ph.add.map(function (d, i) {
      return '<div class="wh-ph"><img alt="New photo" src="' + d + '"><button type="button" class="wh-ph-x" data-wa="ph-del-new" data-i="' + i + '" aria-label="Remove photo">×</button></div>';
    }).join("");
    var n = W.ph.keep.length + W.ph.add.length, cnt = document.getElementById("wh-ph-count");
    if (cnt) cnt.textContent = n ? n + " of " + MAX_PHOTOS + " photos" : "No photos yet";
    loadPhotos(box);
    if (W.live) saveSoon();
  }
  function loadPhotos(root) {
    (root || document).querySelectorAll("img[data-whph]:not([src])").forEach(function (img) {
      photo(img.getAttribute("data-whph")).then(function (d) { if (d) img.src = d; else img.alt = "Photo not found"; });
    });
  }
  function allPhotoIds(m) {
    var ids = (m.photoIds || []).slice();
    (m.items || []).forEach(function (it) { (it.dmgPhotoIds || []).concat(it.photoIds || []).forEach(function (x) { ids.push(x); }); });
    return ids;
  }
  function linePh(m) { return (m.items || []).some(function (it) { return (it.photoIds || []).length; }); }
  function damaged(m) { return (m.items || []).filter(function (it) { return it.dmg; }); }
  function custList() {
    return W.customers.filter(function (c) { return c.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
  }
  function whList() { return A.tcfg().warehouses; }
  function badge(m) { return m.type === "in" ? '<span class="status mv-chip in">▼ IN</span>' : '<span class="status mv-chip out">▲ OUT</span>'; }
  /** Light green for IN, light red for OUT (rows, chips and the KPI cards). */
  function tint(html, type) { return html.replace('class="kpi', 'class="kpi kpi-' + type); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }

  // ------------------------------------------------------------------ list

  function filtered() {
    var f = W.f;
    return W.moves.filter(function (m) {
      if (f.type === "dmg" ? !m.hasDamage : f.type !== "all" && m.type !== f.type) return false;
      if (f.month && A.monthOf(m.date) !== f.month) return false;
      if (f.wh !== "all" && m.warehouse !== f.wh) return false;
      if (f.cust !== "all" && m.customerId !== f.cust) return false;
      if (f.q) {
        var hay = [m.no, m.customerName, m.vehicleNo, m.containerNo, m.customerRef, m.driverName,
          (m.items || []).map(function (i) { return i.desc; }).join(" ")].join(" ").toLowerCase();
        if (hay.indexOf(f.q.toLowerCase()) < 0) return false;
      }
      return true;
    }).sort(function (a, b) { return (b.date + (b.time || "")).localeCompare(a.date + (a.time || "")) || (b.createdAt || 0) - (a.createdAt || 0); });
  }

  function moveRow(m) {
    var t = m.totals || {};
    return '<a class="item mv-' + (m.type === "in" ? "in" : "out") + '" href="#/wh/m/' + e(m.id) + '"><div class="main"><b>' + badge(m) + " " + e(m.no) + " · " + e(m.customerName || "") + "</b>" +
      "<span>" + e(m.warehouseName || "") + " · " + e(A.fmtDate(m.date)) + (m.time ? " " + e(m.time) : "") +
      (m.vehicleNo ? " · " + e(m.vehicleNo) : "") + ((m.photoIds || []).length ? " · 📷 " + m.photoIds.length : "") + "</span>" +
      (m.hasDamage ? '<span class="warnline">⚠ Damaged: ' + ((m.totals || {}).dmgQty || 0) + " pcs" + (m.dmgReturn ? " · ↩ returned to the customer" : "") + "</span>" : "") + "</div>" +
      '<div class="side"><span class="amt">' + n3(t.cbm) + " CBM</span><span class=\"sub\" style=\"margin:0;font-size:12px\">" + (Number(t.qty) || 0) + " pcs</span></div></a>";
  }

  // ------------------------------------------------------------------ dashboard and reports

  /** Per customer: IN and OUT notes, pieces, CBM, SQM, damaged pieces. */
  function agg(list) {
    var by = {};
    list.forEach(function (m) {
      var k = m.customerId || m.customerName || "?", t = m.totals || {};
      var r = by[k] = by[k] || { id: m.customerId, name: m.customerName || "", inN: 0, inQty: 0, inCbm: 0, inSqm: 0, outN: 0, outQty: 0, outCbm: 0, outSqm: 0, dmg: 0 };
      var p = m.type === "in" ? "in" : "out";
      r[p + "N"]++; r[p + "Qty"] += Number(t.qty) || 0; r[p + "Cbm"] += Number(t.cbm) || 0; r[p + "Sqm"] += Number(t.sqm) || 0;
      r.dmg += Number(t.dmgQty) || 0;
    });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  }
  function aggTotal(rows) {
    var t = { name: "Total", inN: 0, inQty: 0, inCbm: 0, inSqm: 0, outN: 0, outQty: 0, outCbm: 0, outSqm: 0, dmg: 0 };
    rows.forEach(function (r) { Object.keys(t).forEach(function (k) { if (k !== "name") t[k] += r[k]; }); });
    return t;
  }
  function aggTable(rows) {
    var t = aggTotal(rows);
    var tr = function (r, cls) {
      return "<tr" + (cls ? ' class="' + cls + '"' : "") + "><td>" + (cls ? "<b>" + e(r.name) + "</b>" : e(r.name)) + '</td><td class="r">' + (r.inN || "—") + '</td><td class="r">' + (r.inQty || "—") +
        '</td><td class="r">' + (r.inN ? n3(r.inCbm) : "—") + '</td><td class="r">' + (r.outN || "—") + '</td><td class="r">' + (r.outQty || "—") + '</td><td class="r">' + (r.outN ? n3(r.outCbm) : "—") +
        '</td><td class="r">' + (r.dmg ? '<b class="warnline">' + r.dmg + "</b>" : "—") + "</td></tr>";
    };
    return '<div class="card flush table-wrap"><table class="inout"><thead><tr><th>Customer</th><th class="r">IN notes</th><th class="r">IN pcs</th><th class="r">IN CBM</th>' +
      '<th class="r">OUT notes</th><th class="r">OUT pcs</th><th class="r">OUT CBM</th><th class="r">Damaged</th></tr></thead><tbody>' +
      rows.map(function (r) { return tr(r); }).join("") + (rows.length > 1 ? tr(t, "tot") : "") + "</tbody></table></div>";
  }
  function whName(id) { var w = whList().filter(function (x) { return x.id === id; })[0]; return w ? w.name : "All warehouses"; }
  function dayMoves() {
    var day = W.day || A.today();
    return W.moves.filter(function (m) { return m.date === day && (W.f.wh === "all" || m.warehouse === W.f.wh); })
      .sort(function (a, b) { return (a.time || "").localeCompare(b.time || ""); });
  }

  /** Today (or a chosen day): IN and OUT per customer, with a PDF for WhatsApp. */
  function dayBoard() {
    var day = W.day || A.today(), list = dayMoves(), rows = agg(list), t = aggTotal(rows);
    return '<div class="card stack wh-day"><div class="spread"><div><div class="eyebrow">Daily movement</div><b>' + e(A.fmtDate(day)) + (day === A.today() ? " · Today" : "") +
      (W.f.wh !== "all" ? " · " + e(whName(W.f.wh)) : "") + "</b></div>" +
      '<input type="date" class="mini-date" data-wa-day="1" value="' + e(day) + '" max="' + e(A.today()) + '" aria-label="Day"></div>' +
      '<div class="kpis">' + tint(A.kpi("IN", t.inN, "notes", t.inQty + " pcs · " + n3(t.inCbm) + " CBM"), "in") + tint(A.kpi("OUT", t.outN, "notes", t.outQty + " pcs · " + n3(t.outCbm) + " CBM"), "out") +
      A.kpi("Customers", rows.length, "", "") + A.kpi("Damaged", t.dmg, "pcs", "", t.dmg > 0) + "</div>" +
      (rows.length ? aggTable(rows) : '<div class="sub" style="margin:0">No goods IN or OUT on this day.</div>') +
      (rows.length ? '<div class="btn-row">' + (A.canShare() ? '<button class="btn primary" data-wa="rep-day-share">Share daily report</button>' : "") +
        '<button class="btn' + (A.canShare() ? "" : " primary") + '" data-wa="rep-day-pdf">Daily report PDF</button></div>' : "") + "</div>";
  }
  function dayReportData() {
    var day = W.day || A.today(), list = dayMoves(), rows = agg(list);
    return { title: "DAILY WAREHOUSE REPORT", label: A.fmtDate(day), sub: W.f.wh === "all" ? "All warehouses" : whName(W.f.wh), rows: rows, total: aggTotal(rows),
      notes: list, by: A.st.user.name, file: "Warehouse daily " + day };
  }

  /** Monthly movement: all customers or one, any of the last 12 months (read from the database when needed). */
  function monthMoves(mk) {
    var c = W.months[mk];
    if (c && c !== "loading") return c;
    if (!c) {
      W.months[mk] = "loading";
      var p = mk.split("-"), last = new Date(+p[0], +p[1], 0).getDate();
      A.S.movesBetween(mk + "-01", mk + "-" + ("0" + last).slice(-2)).then(function (l) { W.months[mk] = l; A.refresh(); })
        .catch(function (x) { W.months[mk] = { err: x.message }; A.refresh(); });
    }
    return null;
  }
  function viewReports(mk, cid) {
    var months = A.lastMonths(12);
    if (!mk || months.indexOf(mk) < 0) mk = months[0];
    cid = cid && cid !== "all" ? cid : "";
    var data = monthMoves(mk), cust = cid ? findCust(cid) : null;
    var h = back("#/wh", "Warehouse") + "<h1>Movement reports</h1>" +
      '<p class="sub">Every Goods IN and OUT in a month, for all customers or one customer. Share the PDF on WhatsApp.</p>' +
      '<div class="grid3 wh-filters" style="margin-bottom:14px">' +
      '<select data-wr="month" aria-label="Month">' + months.map(function (k) { return '<option value="' + k + '"' + (k === mk ? " selected" : "") + ">" + e(A.monthLabel(k)) + "</option>"; }).join("") + "</select>" +
      '<select data-wr="cust" aria-label="Customer"><option value="all">All customers</option>' + custList().map(function (c) {
        return '<option value="' + e(c.id) + '"' + (c.id === cid ? " selected" : "") + ">" + e(c.name) + "</option>";
      }).join("") + "</select>" +
      '<select data-wr="wh" aria-label="Warehouse"><option value="all">All warehouses</option>' + whList().map(function (w) {
        return '<option value="' + e(w.id) + '"' + (W.rwh === w.id ? " selected" : "") + ">" + e(w.name) + "</option>";
      }).join("") + "</select></div>";
    if (!data) return h + '<div class="card empty"><b>Loading…</b></div>';
    if (data.err) return h + '<div class="banner bad">' + e(data.err) + "</div>";
    var list = repList(data, cid), rows = agg(list), t = aggTotal(rows);
    list.forEach(function (m) { W.extra[m.id] = m; }); // so older notes open from here
    h += '<div class="kpis">' + A.kpi("Goods IN", t.inN, "notes", t.inQty + " pcs · " + n3(t.inCbm) + " CBM") + A.kpi("Goods OUT", t.outN, "notes", t.outQty + " pcs · " + n3(t.outCbm) + " CBM") +
      A.kpi("Net volume", n3(t.inCbm - t.outCbm), "CBM", "IN minus OUT this month") + A.kpi("Damaged", t.dmg, "pcs", "", t.dmg > 0) + "</div>" +
      (list.length ? '<div class="btn-row" style="margin-bottom:14px">' + (A.canShare() ? '<button class="btn primary" data-wa="rep-month-share" data-m="' + mk + '" data-c="' + e(cid) + '">Share report on WhatsApp</button>' : "") +
        '<button class="btn' + (A.canShare() ? "" : " primary") + '" data-wa="rep-month-pdf" data-m="' + mk + '" data-c="' + e(cid) + '">Monthly report PDF</button></div>' : "");
    if (!list.length) return h + '<div class="card empty"><b>No movement</b>' + (cust ? e(cust.name) + " had no goods IN or OUT in " : "Nothing came in or went out in ") + e(A.monthLabel(mk)) + ".</div>";
    if (!cid) h += '<div class="section-title"><h2>By customer</h2></div>' + aggTable(rows);
    h += '<div class="section-title"><h2>All notes</h2></div><div class="card flush list">' + list.map(moveRow).join("") + "</div>";
    return h;
  }
  function repList(data, cid) {
    return data.filter(function (m) { return (!cid || m.customerId === cid) && (W.rwh === "all" || m.warehouse === W.rwh); })
      .sort(function (a, b) { return (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")) || (a.no || "").localeCompare(b.no || ""); });
  }
  function monthReportData(mk, cid) {
    var list = repList(monthMoves(mk) || [], cid), rows = agg(list), cust = cid ? findCust(cid) : null;
    list.forEach(function (m) { W.extra[m.id] = m; });
    return { title: "MONTHLY MOVEMENT REPORT", label: A.monthLabel(mk), sub: (cust ? cust.name : "All customers") + " · " + (W.rwh === "all" ? "All warehouses" : whName(W.rwh)),
      customer: cust, rows: rows, total: aggTotal(rows), notes: list, by: A.st.user.name,
      file: "Warehouse " + A.monthLabel(mk) + (cust ? " " + cust.name : " all customers") };
  }
  function sendReport(d, share) {
    try {
      var blob = A.P.buildWhReport(d, A.C).output("blob"), name = d.file + ".pdf";
      if (share) A.shareFile(blob, name, d.title.charAt(0) + d.title.slice(1).toLowerCase() + " · " + d.label); else A.saveFile(blob, name);
    } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
  }

  function viewList() {
    var f = W.f, months = A.lastMonths(3);
    if (!f.month || months.indexOf(f.month) < 0) f.month = months[0];
    var all = filtered(), ins = all.filter(function (m) { return m.type === "in"; }), outs = all.filter(function (m) { return m.type === "out"; });
    var sumc = function (l) { return A.sum(l, function (m) { return (m.totals || {}).cbm || 0; }); };
    var h = '<div class="spread"><h1>Warehouse</h1><div class="row"><a class="btn small" href="#/wh/reports">Reports</a><a class="btn small" href="#/wh/customers">Customers</a></div></div>' +
      '<p class="sub">Goods IN and OUT notes for every warehouse.</p>' +
      '<div class="btn-row" style="margin-bottom:16px"><a class="btn primary" href="#/wh/new/in">+ Goods IN</a><a class="btn primary" href="#/wh/new/out">+ Goods OUT</a><button class="btn bad" data-wa="dmg-return">⚠ Damage return</button>' + (window.EZMove && EZMove.canSee() ? '<a class="btn mvx-btn" href="#/mv">⇄ Move goods</a>' : "") + (window.EZScan ? '<button class="btn" data-scan="to-out"><i class="qi">' + A.ICON.qr + '</i>Scan → Goods OUT</button><button class="btn" data-scan="pre-labels">🏷️ Print pallet stickers in advance</button>' : "") + (window.EZMap ? '<a class="btn" href="#/map">🗺️ Warehouse map</a>' : "") + (window.EZLocs ? '<a class="btn" href="#/locs">📍 Shelf codes</a>' : "") + "</div>" +
      draftCard(allDrafts(), true) +
      dayBoard() +
      '<div class="section-title"><h2>All notes</h2></div>' +
      '<div class="chips" style="margin-bottom:10px">' + [["all", "All"], ["in", "IN"], ["out", "OUT"], ["dmg", "⚠ Damaged"]].map(function (t) {
        return '<button class="chip' + (f.type === t[0] ? " on" : "") + '" data-wa="f-type" data-v="' + t[0] + '">' + t[1] + "</button>";
      }).join("") + months.map(function (k) {
        return '<button class="chip' + (f.month === k ? " on" : "") + '" data-wa="f-month" data-v="' + k + '">' + e(A.monthLabel(k)) + "</button>";
      }).join("") + "</div>" +
      '<div class="grid3 wh-filters" style="margin-bottom:14px">' +
      '<select data-wf="wh" aria-label="Warehouse"><option value="all">All warehouses</option>' + whList().map(function (w) {
        return '<option value="' + e(w.id) + '"' + (f.wh === w.id ? " selected" : "") + ">" + e(w.name) + "</option>";
      }).join("") + "</select>" +
      '<select data-wf="cust" aria-label="Customer"><option value="all">All customers</option>' + custList().map(function (c) {
        return '<option value="' + e(c.id) + '"' + (f.cust === c.id ? " selected" : "") + ">" + e(c.name) + "</option>";
      }).join("") + "</select>" +
      '<input type="search" data-wf="q" placeholder="Search note, vehicle, container, item…" value="' + e(f.q) + '"></div>' +
      '<div class="kpis">' + tint(A.kpi("Goods IN", ins.length, "notes", n3(sumc(ins)) + " CBM"), "in") + tint(A.kpi("Goods OUT", outs.length, "notes", n3(sumc(outs)) + " CBM"), "out") +
      tint(A.kpi("IN volume", n3(sumc(ins)), "CBM", A.sum(ins, function (m) { return (m.totals || {}).qty || 0; }) + " pcs"), "in") +
      tint(A.kpi("OUT volume", n3(sumc(outs)), "CBM", A.sum(outs, function (m) { return (m.totals || {}).qty || 0; }) + " pcs"), "out") + "</div>" +
      '<div class="section-title"><h2>Notes</h2>' + (all.length ? '<button class="link" data-wa="csv">Excel (CSV)</button>' : "") + "</div>";
    if (W.err) h += '<div class="banner bad">' + e(W.err) + "</div>";
    h += all.length ? '<div class="card flush list">' + all.map(moveRow).join("") + "</div>"
      : '<div class="card empty"><b>' + (W.loaded ? "No notes" : "Loading…") + "</b>" + (W.loaded ? "Tap + Goods IN when goods arrive, or + Goods OUT when they leave." : "") + "</div>";
    return h;
  }

  function csv() {
    var rows = [["Note No", "IN/OUT", "Date", "Time", "Warehouse", "Customer", "Vehicle No", "Container No", "Customer Ref", "Driver",
      "Line", "Description", "Pallet ID", "Location", "Package", "Qty", "L cm", "W cm", "H cm", "CBM", "Damaged qty", "Damage", "Damage details", "Notes", "Created by"]];
    filtered().slice().reverse().forEach(function (m) {
      (m.items && m.items.length ? m.items : [{}]).forEach(function (it, i) {
        rows.push([m.no, m.type === "in" ? "IN" : "OUT", m.date, m.time || "", m.warehouseName || "", m.customerName || "", m.vehicleNo || "", m.containerNo || "",
          m.customerRef || "", m.driverName || "", i + 1, it.desc || "", it.pid || "", it.loc || "", pkgName(it.pkg), it.qty || "", it.l || "", it.w || "", it.h || "",
          it.cbm != null ? n3(it.cbm) : "", it.dmg ? it.dmgQty || 0 : "", it.dmg ? it.dmgType || "" : "", it.dmg ? it.dmgNote || "" : "",
          i ? "" : m.notes || "", m.createdBy || ""]);
      });
    });
    A.saveFile(new Blob(["﻿" + rows.map(A.csvLine).join("\r\n")], { type: "text/csv" }), "Warehouse " + A.monthLabel(W.f.month) + ".csv");
  }

  // ------------------------------------------------------------------ IN / OUT form

  /** 8.7.13 (owner): boxes × pieces inside each = total pieces (worked out by itself, also when goods go out). */
  function pcsOf(it) { var per = Number(it.per) || 0; return per > 1 ? Math.round((Number(it.qty) || 0) * per + (Number(it.loose) || 0)) : 0; }
  function pcsLine(it) {
    var n = pcsOf(it), per = Number(it.per) || 0;
    if (!(per > 1)) return "";
    return '<span>' + (Number(it.qty) || 0) + " × " + per + (Number(it.loose) > 0 ? " + " + it.loose : "") + " =</span> <b>" + n + "</b> <span>units</span>";
  }
  function itemRow(it) {
    it = Object.assign({}, it); // 8.9.225 a copy: opening Edit must never change the saved note's own lines (calc below)
    if (W.dmgMode && W.formType === "out" && it.dmg === undefined) { it.dmg = true; it.dmgRet = true; } // 8.9.40 damage return: every new line is damaged + returned
    if (Number(it.cbmAdd) && !("cbmIn" in it) && !(Number(it.l) * Number(it.w) * Number(it.h) > 0) && !(Number(it.cbmEa) > 0)) it.cbmIn = Math.round(((Number(it.cbm) || 0) - Number(it.cbmAdd)) * 1000) / 1000; // 8.9.150 saved CBM includes its share
    if (W.formType !== "out" && it.mfg === undefined && !it.key) it.mfg = A.today(); // 8.9.172 (owner): a new line starts with today, can be changed
    calc(it);
    var key = it.key || "k" + Math.random().toString(36).slice(2, 9);
    if (!W.dph[key]) W.dph[key] = { keep: (it.dmgPhotoIds || []).slice(), add: [] };
    if (!W.lph[key]) W.lph[key] = { keep: (it.photoIds || []).slice(), add: [] };
    return '<div class="wh-item' + (it.dmg ? " damaged" : "") + '" data-key="' + key + '"' + (it.auto === true ? " data-usz" : "") + ">" + skuPick(it) + codeBox(it) +
      '<div class="wh-item-top"><input data-k="desc" placeholder="Description (goods, marks)" aria-label="Description" value="' + e(it.desc || "") + '"' + (it.stk || it.sku ? " readonly" : "") + ">" +
      '<button type="button" class="wh-x" data-wa="item-del" aria-label="Remove line">×</button></div>' +
      '<div class="wh-item-grid">' +
      '<label>Package<select data-nosearch data-k="pkg"' + (it.stk || it.sku ? " disabled" : "") + ">" + PKGS.map(function (p) { return '<option value="' + p[0] + '"' + (it.pkg === p[0] ? " selected" : "") + ">" + p[1] + "</option>"; }).join("") + "</select></label>" +
      '<label><span data-qlab>' + (it.pkg === "pq" ? "Pcs" : "Qty") + '</span><input data-k="qty" type="number" inputmode="numeric" min="0" step="1" value="' + e(it.qty || "") + '"></label>' +
      // 8.7.32 (owner): expiry date per line, right beside the quantity – stock keeps each date apart, Goods OUT takes the earliest first (FEFO)
      // 8.9.172 (owner): Production date in place of Received (received = the note's date). Received still shows on an old line whose date differs from its note
      (W.formType !== "out" && it.rcv && it.rcv !== W.rcvDate ? '<label class="wh-rcv">📥 Received<input data-k="rcv" type="date" title="Date the goods came into our warehouse (empty = the note date)" value="' + e(it.rcv || "") + '"></label>' : "") +
      // 8.9.28 (owner): production date – information only (age / FIFO keep using the received date, FEFO the expiry)
      (W.formType !== "out" || it.mfg ? '<label class="wh-mfg">🏭 Production date<input data-k="mfg" type="date" title="Production date printed on the goods (today unless changed)" value="' + e(it.mfg || "") + '"' + (it.stk ? " readonly" : "") + "></label>" : "") +
      '<label class="wh-exp">📅 Expiry' + (skuFefo(it) ? " *" : "") + '<input data-k="exp" type="date" title="Expiry date (if the goods have one)" value="' + e(it.exp || "") + '"' + (it.stk ? " readonly" : "") + "></label>" +
      '<label>L cm<input data-k="l" type="number" inputmode="decimal" min="0" step="any" value="' + e(it.l || "") + '"' + (Number(it.cbmStk) > 0 ? " readonly" : "") + "></label>" +
      '<label>W cm<input data-k="w" type="number" inputmode="decimal" min="0" step="any" value="' + e(it.w || "") + '"' + (Number(it.cbmStk) > 0 ? " readonly" : "") + "></label>" +
      '<label>H cm<input data-k="h" type="number" inputmode="decimal" min="0" step="any" value="' + e(it.h || "") + '"' + (Number(it.cbmStk) > 0 ? " readonly" : "") + "></label>" +
      '<label>CBM<input data-k="cbmIn" type="number" inputmode="decimal" min="0" step="any" placeholder="or type" title="Worked out from L × W × H – you can change it, the sizes stay" value="' + (it.cbm > 0 ? n3(it.cbm) : "") + '"' + (W.formType === "out" && (Number(it.l) * Number(it.w) * Number(it.h) > 0 || Number(it.cbmEa) > 0 || Number(it.cbmStk) > 0) ? " readonly" : "") + "></label>" +
      (Number(it.cbmEa) > 0 ? '<input type="hidden" data-k="cbmEa" value="' + e(it.cbmEa) + '">' : "") +
      (Number(it.cbmFix) > 0 ? '<input type="hidden" data-k="cbmFix" value="' + e(it.cbmFix) + '">' : "") +
      (Number(it.cbmStk) > 0 ? '<input type="hidden" data-k="cbmStk" value="' + e(it.cbmStk) + '">' : "") + "</div>" +
      (W.formType !== "out" ? '<div class="wh-share wh-fix" data-fix hidden></div>' : "") +
      (Number(it.cbmStk) > 0 ? '<div class="wh-share">📦 Same CBM as received (with the shared total)</div>' : "") +
      (W.formType !== "out" ? '<div class="wh-share" data-share hidden></div>' : "") +
      (W.formType !== "out" ? '<div class="wh-per"' + (it.pkg === "pq" || Number(it.per) > 1 ? "" : " hidden") + '><label>Qty inside each pcs<input data-k="per" type="number" inputmode="numeric" min="1" step="1" placeholder="e.g. 5" value="' + e(it.per || "") + '"></label><div class="wh-pcs-tot" data-pcs>' + pcsLine(it) + "</div></div>"
        : (Number(it.per) > 1 ? '<input type="hidden" data-k="per" value="' + e(it.per) + '"><label>+ Loose pieces (opened ' + e((pkgName(it.pkg) || "package").toLowerCase()) + ', ' + e(it.per) + ' in each)<input data-k="loose" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="' + e(it.loose || "") + '"></label><div class="wh-pcs-tot" data-pcs>' + pcsLine(it) + "</div>" : "")) +
      (W.formType !== "out"
        // 8.5 (owner): IN lines carry the Pallet ID barcode stuck on the goods; the shelf location is one for the whole shipment (below)
        ? '<div class="wh-item-loc"><label class="wh-pid">Pallet ID (barcode on the goods)<span class="wh-locrow"><input data-k="pid" autocomplete="off" autocapitalize="characters" placeholder="Scan or type" value="' + e(it.pid || "") + '">' +
          (window.EZScan ? '<button type="button" class="btn small" data-wa="pid-scan" aria-label="Scan the pallet ID barcode">' + A.ICON.qr + '</button>' : "") +
          '<button type="button" class="btn small" data-wa="pid-new">＋ New ID</button>' + "</span></label>" +
          // 8.7.32 (owner): expiry date per line – stock keeps each date apart, Goods OUT takes the earliest first (FEFO)
          '<input type="hidden" data-k="loc" value="' + e(it.loc || "") + '">' + ((it.put || []).length ? '<input type="hidden" data-k="put" value="' + e(JSON.stringify(it.put)) + '">' : "")
        : '<div class="wh-item-loc"><label>Location (rack / row / bay)<span class="wh-locrow"><input data-k="loc" list="wh-locs" autocomplete="off" placeholder="e.g. A-01-02" value="' + e(it.loc || "") + '"' + (it.stk ? " readonly" : "") + ">" +
        (!it.stk && window.EZScan ? '<button type="button" class="btn small" data-wa="loc-scan" aria-label="Scan the location code">' + A.ICON.qr + '</button>' : "") + "</span></label>") +
      (it.stk ? '<input type="hidden" data-k="stk" value="' + e(it.stk) + '"><span class="wh-stk">📦 From stock' + (it.avail !== undefined ? " · " + it.avail + " available" : "") + "</span>" : "") +
      (W.formType === "out" && it.exp && window.EZInv ? " " + EZInv.expChip(it.exp) : "") +
      (it.expRet ? '<input type="hidden" data-k="expRet" value="1"><span class="wh-expret">⛔ Expired – returned to customer</span>' : "") + "</div>" +
      // 8.7.8 (owner): every line can carry its own photo(s) – shown beside the line on the note and its PDF
      (linePhotosOn() || W.lph[key].keep.length ? '<div class="wh-lph"><div class="wh-photos wh-lph-grid" data-lph="' + key + '"></div>' + (linePhotosOn() ? '<div class="row">' +
      '<label class="btn small">' + A.ICON.camera + 'Photo of this item<input type="file" accept="image/*" capture="environment" data-wa-file="line" hidden></label>' +
      '<label class="btn small">Choose<input type="file" accept="image/*" multiple data-wa-file="line" hidden></label></div>' : "") + "</div>" : "") +
      '<label class="wh-dmg-tog"><input type="checkbox" data-k="dmg"' + (it.dmg ? " checked" : "") + "> Damaged</label>" +
      '<div class="wh-dmg"' + (it.dmg ? "" : " hidden") + '><div class="wh-dmg-grid">' +
      '<label>Damaged qty<input data-k="dmgQty" type="number" inputmode="numeric" min="0" step="1"' + (it.dmgRet ? ' placeholder="= Qty"' : "") + ' value="' + e(it.dmgQty || "") + '"></label>' +
      '<label>What is wrong<select data-k="dmgType">' + DAMAGES.map(function (d) { return "<option" + (it.dmgType === d ? " selected" : "") + ">" + d + "</option>"; }).join("") + "</select></label></div>" +
      '<input data-k="dmgNote" placeholder="Damage details (e.g. 3 cartons crushed at the bottom, found on arrival)" aria-label="Damage details" value="' + e(it.dmgNote || "") + '">' +
      '<div class="wh-dpre"><span>Quick remarks:</span>' + DMG_NOTES.map(function (t) { return '<button type="button" class="wh-dpre-b" data-wa="dmg-pre" data-t="' + e(t) + '">+ ' + e(t) + "</button>"; }).join("") + "</div>" +
      (W.formType === "out" ? '<label class="wh-dret"><input type="checkbox" data-k="dmgRet"' + (it.dmgRet ? " checked" : "") + "> ↩ Returned to the customer (damaged goods)</label>" : "") +
      '<div class="wh-photos" data-dph="' + key + '"></div>' +
      '<div class="row"><label class="btn small bad">' + A.ICON.camera + 'Damage photo<input type="file" accept="image/*" capture="environment" data-wa-file="dmg" hidden></label>' +
      '<label class="btn small">Choose<input type="file" accept="image/*" multiple data-wa-file="dmg" hidden></label></div></div></div>';
  }
  /** 8.7.8: the photos of one line (not damage – the goods themselves). */
  /** 8.7.9: EZ Management pick the note format in App settings (settings/appcfg.whFormat): "photos" (default) or "standard". */
  function linePhotosOn() { return W.fmt !== "standard"; }
  function drawLinePhotos(key) {
    var box = document.querySelector('[data-lph="' + key + '"]'), d = W.lph[key];
    if (!box || !d) return;
    box.innerHTML = d.keep.map(function (id) {
      return '<div class="wh-ph"><img alt="Item photo" data-whph="' + e(id) + '"' + (W.photoCache[id] ? ' src="' + W.photoCache[id] + '"' : "") + '><button type="button" class="wh-ph-x" data-wa="lph-del" data-id="' + e(id) + '" aria-label="Remove photo">×</button></div>';
    }).join("") + d.add.map(function (src, i) {
      return '<div class="wh-ph"><img alt="New item photo" src="' + src + '"><button type="button" class="wh-ph-x" data-wa="lph-del-new" data-i="' + i + '" aria-label="Remove photo">×</button></div>';
    }).join("");
    var row = box.closest(".wh-lph");
    if (row) row.classList.toggle("has", d.keep.length + d.add.length > 0);
    loadPhotos(box);
    if (W.live) saveSoon();
  }
  /** Damage photos of one line (saved ones and new ones). */
  function drawDmgPhotos(key) {
    var box = document.querySelector('[data-dph="' + key + '"]'), d = W.dph[key];
    if (!box || !d) return;
    box.innerHTML = d.keep.map(function (id) {
      return '<div class="wh-ph"><img alt="Damage photo" data-whph="' + e(id) + '"' + (W.photoCache[id] ? ' src="' + W.photoCache[id] + '"' : "") + '><button type="button" class="wh-ph-x" data-wa="dph-del" data-id="' + e(id) + '" aria-label="Remove photo">×</button></div>';
    }).join("") + d.add.map(function (src, i) {
      return '<div class="wh-ph"><img alt="New damage photo" src="' + src + '"><button type="button" class="wh-ph-x" data-wa="dph-del-new" data-i="' + i + '" aria-label="Remove photo">×</button></div>';
    }).join("");
    loadPhotos(box);
    if (W.live) saveSoon();
  }

  /** Confirmed job orders of a customer (and the one already on the note), for linking the note to the job. */
  function jobOptions(custId, cur) {
    var c = findCust(custId), low = c ? String(c.name || "").trim().toLowerCase() : "";
    var list = W.jobs.filter(function (j) {
      if (j.id === cur) return true;
      if (j.jobStatus === "completed" || j.jobStatus === "cancelled") return false;
      return custId && (j.customerId === custId || (!j.customerId && String(j.company || "").trim().toLowerCase() === low));
    }).sort(function (a, b) { return (b.jobNo || "").localeCompare(a.jobNo || ""); });
    return '<option value="">' + (list.length ? "No job order" : custId ? "No open job order for this customer" : "Choose the customer first") + "</option>" + list.map(function (j) {
      return '<option value="' + e(j.id) + '"' + (j.id === cur ? " selected" : "") + ">" + (j.source === "quickmove" ? "QuickMove · " : "") + e(j.jobNo) + " · " + (window.EZJobs && EZJobs.isSet(j) ? e(EZJobs.text(j)) : e(j.company)) + (j.lineCount ? " · " + j.lineCount + " lines" : "") + "</option>";
    }).join("");
  }
  /** 8.9.184 the service / charging of the chosen job order, or "this customer is charged by job order" */
  function joForm(cid, jid) { return window.EZJobs ? EZJobs.formBox(cid, jid) : ""; }
  function joSync() {
    var c = document.getElementById("f-customerId"), j = document.getElementById("f-jobId"), b = document.getElementById("jo-form");
    if (c && j && b) b.innerHTML = joForm(c.value, j.value);
  }
  /** 8.9.1: a QuickMove job order with item lines → "Fill the lines from the job order" */
  function qmFillBox(jobId) {
    var j = W.jobs.filter(function (x) { return x.id === jobId; })[0];
    if (!j || j.source !== "quickmove") return "";
    var n = (j.lines || []).length;
    return '<div class="banner" style="margin-top:6px">🔗 QuickMove job order ' + e(j.jobNo) + (j.containerNo ? " · " + e(j.containerNo) : "") + (j.startDate ? " · " + e(A.fmtDate(j.startDate)) : "") +
      (n ? ' <button type="button" class="btn small primary" data-wa="qm-fill" data-id="' + e(j.id) + '">📥 Fill the ' + n + " line" + (n === 1 ? "" : "s") + " from the job order</button>" : " · no item lines sent") +
      (j.remarks ? '<div class="sub" style="font-size:12px">' + e(j.remarks) + "</div>" : "") + "</div>";
  }
  function qmFill(jobId) {
    var j = W.jobs.filter(function (x) { return x.id === jobId; })[0], box = document.getElementById("wh-items");
    if (!j || !box) return;
    var hasTyped = Array.prototype.some.call(box.querySelectorAll(".wh-item"), function (r) { var d = r.querySelector('[data-k="desc"]'), q = r.querySelector('[data-k="qty"]'); return (d && d.value.trim()) || (q && Number(q.value)); });
    if (hasTyped && !confirm("Replace the lines you typed with the job order's lines?")) return;
    var isIn = (document.getElementById("wh-form") || {}).getAttribute && document.getElementById("wh-form").getAttribute("data-type") !== "out";
    box.innerHTML = (j.lines || []).map(function (l) {
      var it = { desc: l.desc || l.sku || "", pkg: l.pkg || "pallet", qty: Number(l.qty) || "", l: Number(l.l) || "", w: Number(l.w) || "", h: Number(l.h) || "" };
      if (!(it.l * it.w * it.h > 0) && Number(l.cbm) > 0) it.cbmIn = Number(l.cbm);
      if (Number(l.per) > 1) it.per = Number(l.per);
      if (l.sku && itemsOn()) it.sku = l.sku;
      if (isIn && l.exp) it.exp = l.exp;
      if (l.loc) it.loc = l.loc;
      return itemRow(it);
    }).join("") || itemRow({ pkg: "pallet" });
    [["f-vehicleNo", j.vehicleNo], ["f-containerNo", j.containerNo], ["f-customerRef", j.ref]].forEach(function (p) { var i = document.getElementById(p[0]); if (i && !i.value && p[1]) i.value = p[1]; });
    updateTotals();
    if (W.live) saveSoon();
    A.toast((j.lines || []).length + " lines filled from QuickMove " + j.jobNo + " – check the quantities you really received");
  }

  function viewForm(type, id, custId, dkey) {
    var dr = dkey ? getDraft(dkey) : null;
    if (dkey && !dr) return back("#/wh", "Warehouse") + '<div class="card empty"><b>This unsaved note is no longer on this phone</b></div>';
    if (dr) { type = dr.type; id = dr.id || null; }
    var m = id ? findMove(id) : null;
    W.savedLines = {}; if (m) (m.items || []).forEach(function (i) { if (i.key) W.savedLines[i.key] = i; });
    if (id && !m) return '<div class="card empty"><b>Note not found</b></div>';
    if (m && !canEdit(m)) return '<div class="card empty"><b>Only the person who made this note, or the office, can change it.</b></div>';
    W.dph = {}; // damage photos of this form's lines, filled by itemRow
    W.lph = {}; // 8.7.8: each line's own photos
    type = m ? m.type : type === "out" ? "out" : "in";
    W.formType = type;
    W.dmgMode = type === "out" && (m ? !!m.dmgReturn : !!W.dmgNext); // 8.9.40 "⚠ Damage return" from the Warehouse page
    W.dmgNext = false;
    W.formCust = (m && m.customerId) || custId || "";
    m = m || { type: type, date: A.today(), time: nowHM(), warehouse: (whList()[0] || {}).id, customerId: custId || "", items: [{ pkg: "pallet" }] };
    // 7.8: opened from a schedule order – fill the note from the booking (expected goods, containers, truck)
    var pf = !id && W.prefill && W.prefill.type === type ? W.prefill : null;
    if (pf) {
      m = Object.assign({}, m, { warehouse: pf.warehouse || m.warehouse, customerId: pf.customerId || m.customerId, jobId: pf.jobId || "", vehicleNo: pf.vehicleNo, containerNo: pf.containerNo,
        customerRef: pf.customerRef, notes: pf.notes, driverType: pf.driverName ? "customer" : "", driverName: pf.driverName || "",
        items: pf.lines && pf.lines.length ? pf.lines.map(function (o) { return Object.assign({}, o); }) : pf.items && pf.items.length ? pf.items.map(function (it) { return { desc: it.desc, pkg: pkgKey(it.pkgText), qty: it.qty || "", l: it.l || "", w: it.w || "", h: it.h || "" }; }) : m.items });
    }
    // 8.7.7: an unsaved copy of this note on the phone comes back exactly as it was left
    var dk = dkey || dkFor(type, id, pf ? pf.schedId : "");
    dr = dr || (pf && pf.once ? null : getDraft(dk));
    if (pf && pf.once) W.prefill = null; // 8.7.36: item list Receive / Release – used once
    var schedId = pf ? pf.schedId : dr && dr.sched ? dr.sched : "";
    W.draftSchedNo = pf ? pf.schedNo || "" : dr ? dr.schedNo || "" : "";
    W.restore = null;
    W.keepSig = "";
    W.dirty = false;
    if (dr) {
      var df = dr.f || {};
      if (type === "out" && (dr.items || []).some(function (x) { return x.dmgRet === true; })) W.dmgMode = true;
      m = Object.assign({}, m, { date: df.date || m.date, time: df.time, warehouse: df.warehouse || m.warehouse, customerId: df.customerId || "", jobId: df.jobId || "",
        vehicleNo: df.vehicleNo, containerNo: df.containerNo, customerRef: df.customerRef, notes: df.notes, otherName: df.otherName,
        driverType: df.driverSel === "cust" ? "customer" : df.driverSel && df.driverSel.indexOf("u:") === 0 ? "staff" : "",
        driverUid: df.driverSel && df.driverSel.indexOf("u:") === 0 ? df.driverSel.slice(2) : "", driverName: df.driverSel === "cust" ? df.driverName || "" : "",
        loc: df.shelf !== undefined ? df.shelf : m.loc, cbmTotal: df.cbmTotal !== undefined ? df.cbmTotal : m.cbmTotal, otherSig: dr.sig || (id ? m.otherSig : ""),
        items: dr.items && dr.items.length ? dr.items : m.items });
      W.restore = dr;
      W.keepSig = dr.sig || "";
      W.dirty = true;
    }
    W.formCust = m.customerId || W.formCust;
    W.rcvDate = id ? (findMove(id) || m).date : m.date;
    // saved lines without a production date stay empty – today is only for new lines
    if (type === "in" && (id || dr)) m = Object.assign({}, m, { items: (m.items || []).map(function (it) { return it.mfg === undefined ? Object.assign({}, it, { mfg: "" }) : it; }) });
    var isIn = type === "in", u = A.st.user;
    var h = back(id ? "#/wh/m/" + e(id) : "#/wh", id ? m.no : "Warehouse") +
      "<h1>" + (id ? "Edit " + e(m.no) : isIn ? "Goods IN" : "Goods OUT") + '</h1><p class="sub">' +
      (isIn ? "Goods received into the warehouse." : "Goods delivered or collected from the warehouse.") + "</p>" +
      (W.dmgMode ? '<div class="banner bad wh-dret-ban">⚠ <span><b>Damage return to the customer</b> – add each damaged item from stock or type it, with the damaged qty, a quick remark and photos. Save, then make the 📄 Damage report on the note.</span></div>' : "") +
      (pf || schedId ? '<div class="banner info">🗓️ From schedule order ' + e(W.draftSchedNo) + ": check the goods as they really are – counts, sizes, damages – then save.</div>" : "") +
      (dr ? '<div class="banner ok wh-restored">📝 <span><b>Your unsaved note is back</b> – ' + A.plural(draftLines(dr), "line") + ", last change " + e(hm(dr.at)) +
        (dr.photosLost ? ". ⚠ " + A.plural(dr.photosLost, "photo") + " did not fit on the phone – take them again" : "") +
        '.</span><button type="button" class="link" data-wa="draft-drop">Start fresh</button></div>' : "") +
      '<p class="sub wh-autosave">💾 Saved on this phone as you type – if the app closes, open Goods ' + (isIn ? "IN" : "OUT") + ' again and it comes back.</p>' +
      (isIn && window.EZAI ? EZAI.autoBox() : "") + (isIn ? autoListBox() : "") +
      '<form id="wh-form" class="stack" novalidate data-dk="' + e(dk) + '" data-type="' + type + '"' + (id ? ' data-id="' + e(id) + '"' : "") + (schedId ? ' data-sched="' + e(schedId) + '"' : "") + ">" +
      '<div class="card stack"><div class="grid2">' + A.field("date", "Date", "date", m.date, "required") + A.field("time", "Time", "time", m.time || "", "") + "</div>" +
      '<div class="field" data-f="warehouse"><label for="f-warehouse">Warehouse</label><select id="f-warehouse" name="warehouse">' +
      whList().map(function (w) { return '<option value="' + e(w.id) + '"' + (m.warehouse === w.id ? " selected" : "") + ">" + e(w.name) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field" data-f="customerId"><label for="f-customerId">Customer</label><div class="wh-cust"><select id="f-customerId" name="customerId"><option value="">Choose…</option>' +
      custList().map(function (c) { return '<option value="' + e(c.id) + '"' + (m.customerId === c.id ? " selected" : "") + ">" + e(c.name) + "</option>"; }).join("") +
      '</select><button type="button" class="btn small" data-wa="cust-new-inline">+ New customer</button></div></div>' +
      '<div class="field" data-f="jobId"><label for="f-jobId">Job order</label><select id="f-jobId" name="jobId">' + jobOptions(m.customerId, m.jobId) + '</select><div id="jo-form">' + joForm(m.customerId, m.jobId) + '</div><div id="qm-fill">' + qmFillBox(m.jobId) + "</div></div>" +
      '<div class="grid2">' + A.field("vehicleNo", "Vehicle number", "text", m.vehicleNo || "", 'placeholder="e.g. KWT 12-34567"') +
      A.field("containerNo", "Container number (optional)", "text", m.containerNo || "", 'placeholder="e.g. MSCU 1234567"') + "</div>" +
      '<div class="grid2">' + A.field("customerRef", "Customer reference / DO / PO (optional)", "text", m.customerRef || "", "") +
      driverField(m, isIn) + "</div></div>" +
      '<div class="section-title"><h2>Goods</h2><span class="sub" style="margin:0;font-size:12.5px">Sizes in cm · CBM is worked out for you, or type the CBM</span></div>' +
      (isIn && window.EZAI ? EZAI.listBox() : "") +
      '<div id="wh-items" class="stack">' + (m.items || []).map(itemRow).join("") + "</div>" +
      '<datalist id="wh-locs">' + knownLocs().map(function (l) { return '<option value="' + e(l) + '">'; }).join("") + "</datalist>" +
      (isIn ? '<button type="button" class="btn" data-wa="item-add">+ Add line</button>' + shelfCard(m)
        : '<div class="btn-row">' + (window.EZScan ? '<button type="button" class="btn primary" data-wa="stk-scan"><i class="qi">' + A.ICON.qr + '</i>Scan pallet / location</button>' : "") + '<button type="button" class="btn' + (window.EZScan ? "" : " primary") + '" data-wa="stk-pick">📦 Pick from stock</button><button type="button" class="btn" data-wa="item-add">+ Add line</button></div>' +
          '<p class="sub" style="margin:0;font-size:12.5px">Pick the goods from this customer\'s stock, so the inventory stays right.</p>') +
      '<div class="card wh-total" id="wh-total"></div>' +
      // 8.9.150 (owner): one CBM for all the lines – the difference is shared equally over the lines
      (isIn ? '<div class="card stack wh-cbmtot"><label for="wh-cbmtot"><b>📦 Total CBM for all lines</b> <span class="sub" style="font-size:12.5px">(optional)</span></label>' +
        '<input id="wh-cbmtot" name="cbmTotal" type="number" inputmode="decimal" min="0" step="any" placeholder="e.g. 140" value="' + (Number(m.cbmTotal) > 0 ? n3(m.cbmTotal) : "") + '">' +
        '<div class="sub" style="margin:0;font-size:12.5px" id="wh-cbmtot-msg">Type the total CBM of the whole shipment. The difference from the lines\' CBM is shared equally over every line.</div></div>' : "") +
      '<div class="card stack"><div class="spread"><div class="eyebrow">Photos of the goods</div><span class="sub" style="margin:0;font-size:12.5px" id="wh-ph-count"></span></div>' +
      '<div class="wh-photos" id="wh-photos"></div>' +
      '<div class="row"><label class="btn small primary">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-wa-file="1" hidden></label>' +
      '<label class="btn small">Choose photos<input type="file" accept="image/*" multiple data-wa-file="1" hidden></label></div>' +
      '<p class="sub" style="margin:0;font-size:12.5px">Pallets, labels, seals, damages… Up to ' + MAX_PHOTOS + ' photos. They go on the PDF too.</p></div>' +
      '<div class="card stack"><div class="field" data-f="notes"><label for="f-notes">Notes (optional)</label><textarea id="f-notes" name="notes" placeholder="Condition of goods, seal numbers, damages…">' + e(m.notes || "") + "</textarea></div>" +
      '<div class="eyebrow">' + (isIn ? "Driver / customer handing over" : "Driver / customer receiving") + "</div>" +
      A.field("otherName", "Name (if not the person above)", "text", m.otherName && m.otherName !== m.driverName ? m.otherName : "", "") +
      (m.otherSig ? '<div><img class="sig-img" alt="Signature" src="' + e(m.otherSig) + '"> <button type="button" class="link" data-wa="sig-redo">Sign again</button></div>' : "") +
      '<div class="sig" id="wh-sig"' + (m.otherSig ? " hidden" : "") + '><canvas></canvas><div class="base"></div><div class="ph">Driver / customer signs here (optional)</div></div>' +
      '<button type="button" class="link" data-wa="sig-clear"' + (m.otherSig ? " hidden" : "") + ">Clear signature</button>" +
      '<p class="sub" style="margin:0;font-size:12.5px">' + (u.signature ? "Your saved signature goes on the PDF as " + (isIn ? "received" : "issued") + " by " + e(u.name) + "." :
        "Tip: add your signature in Profile and it goes on every note.") + "</p></div>" +
      '<div id="wh-msg" class="banner bad" hidden></div>' +
      '<div class="sticky-actions"><a class="btn" data-wa="form-cancel" href="' + (id ? "#/wh/m/" + e(id) : "#/wh") + '">Cancel</a><button class="btn primary" type="submit">' + (id ? "Save changes" : "Save note") + "</button></div></form>";
    return h;
  }

  /** 8.5: the shelf location of the whole shipment – the note's own, or the one every line already shares. */
  function shelfOf(m) {
    if (m.loc) return m.loc;
    var l = (m.items || []).map(function (it) { return it.loc || ""; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
    return l.length === 1 ? l[0] : "";
  }
  function mixedLocs(m) {
    if (spread(m)) return true;
    return !m.loc && (m.items || []).map(function (it) { return it.loc || ""; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).length > 1;
  }
  function spread(m) { return (m.items || []).some(function (it) { return (it.put || []).length; }); }
  function shelfCard(m) {
    var mixed = mixedLocs(m);
    if (spread(m)) return '<div class="card stack"><div class="eyebrow">📍 Shelf locations</div><b>' + e(shelvesOf(m).map(function (x) { return x.loc || "Not on a shelf"; }).join(" · ")) + "</b>" +
      '<p class="sub" style="margin:0;font-size:12.5px">This shipment is on several shelves – change them on the note (📍 Put on shelves).</p></div>';
    return '<div class="card stack"><div class="eyebrow">📍 Shelf location – whole shipment</div>' +
      '<div class="wh-locrow wh-shelf"><input id="f-shelf" name="shelf" list="wh-locs" autocomplete="off" placeholder="' + (mixed ? "Each line keeps its own location" : "e.g. A-01-02") + '" value="' + e(mixed ? "" : shelfOf(m)) + '" aria-label="Shelf location">' +
      (window.EZScan ? '<button type="button" class="btn small" data-wa="shelf-scan" aria-label="Scan the location code">' + A.ICON.qr + "</button>" : "") +
      (window.EZLocs && EZLocs.pick ? '<button type="button" class="btn small" data-wa="shelf-pick" aria-label="Choose a shelf from the warehouse">🗺️</button>' : "") + "</div>" +
      '<p class="sub" style="margin:0;font-size:12.5px">Put the goods on the shelf, then scan the location code – or tap 🗺️ to choose a free shelf of the warehouse. You can also add it later on the note.</p></div>';
  }
  /** 8.7.15 (owner): a Pallet ID belongs to one item only. Where is it already? → "line 2" on this form, or "IN-2026-0012" (another saved note); "" = free. */
  function pidOnLine(x, row) {
    var hit = "";
    document.querySelectorAll("#wh-items .wh-item").forEach(function (r, i) { if (!hit && r !== row && cleanPids((r.querySelector('[data-k="pid"]') || {}).value).indexOf(x) >= 0) hit = "line " + (i + 1) + " of this note"; });
    return hit;
  }
  function pidInNotes(x, selfId) {
    if (!x || !A.S.db) return Promise.resolve("");
    return A.S.db().collection("whmoves").where("pids", "array-contains", x).limit(3).get().then(function (q) {
      var d = q.docs.filter(function (d) { return d.id !== selfId; })[0];
      return d ? (d.data().no || "another goods note") + (d.data().customerName ? " (" + d.data().customerName + ")" : "") : "";
    }, function () { return ""; }).then(function (w) {
      if (w) return w;
      return A.S.db().collection("whtransfers").where("newPids", "array-contains", x).limit(3).get().then(function (q) {
        var d = q.docs.filter(function (d) { return d.data().status !== "cancelled"; })[0];
        return d ? (d.data().no || "a goods move") + " (new pallet, " + (d.data().customerName || "") + ")" : "";
      }, function () { return ""; });
    });
  }
  function pidWarn(inp) {
    var row = inp.closest(".wh-item"), lab = inp.closest(".wh-pid"), box = lab && lab.querySelector(".wh-pid-warn"), self = (document.getElementById("wh-form") || {}).getAttribute ? document.getElementById("wh-form").getAttribute("data-id") : "";
    if (!lab) return;
    if (!box) { box = document.createElement("div"); box.className = "wh-pid-warn"; lab.appendChild(box); }
    var ids = cleanPids(inp.value), msgs = [];
    ids.forEach(function (x) { var h = pidOnLine(x, row); if (h) msgs.push(x + " is already on " + h); });
    box.textContent = msgs.join(" · "); box.hidden = !msgs.length; inp.classList.toggle("bad", !!msgs.length);
    Promise.all(ids.map(function (x) { return pidInNotes(x, self).then(function (n) { return n ? x + " is already used on " + n : ""; }); })).then(function (r) {
      r = r.filter(Boolean); if (!r.length) return;
      box.textContent = msgs.concat(r).join(" · "); box.hidden = false; inp.classList.add("bad");
    });
  }
  /** 8.9.173 (owner: one pallet = one number, step 1): how many Pallet IDs a Goods IN line needs – one for each pallet, one for any other line. */
  function pidNeed(it) { return it.pkg === "pallet" ? Math.max(1, Math.ceil(Number(it.qty) || 0)) : 1; }
  /** Lines without (enough) Pallet IDs when the switch is on. A line saved earlier without an ID may stay as it was. */
  function pidMissing(items, old) {
    if (!W.pidMust) return [];
    var was = ((old && old.items) || []);
    return items.map(function (it, i) { return { it: it, line: i + 1, have: cleanPids(it.pid).length, need: pidNeed(it) }; }).filter(function (x) {
      if (x.have >= x.need) return false;
      return !was.some(function (o) { return (o.key ? o.key === x.it.key : o.desc === x.it.desc) && cleanPids(o.pid).length <= x.have && (Number(o.qty) || 0) >= (Number(x.it.qty) || 0); });
    });
  }
  /** The owner's own number format: the first number he typed ("EZ-PL-00001") = text + last digits; null = not usable */
  function pidFmt(first) {
    var m = /^(.*?)(\d+)$/.exec(String(first || "PL00000001").trim().toUpperCase().replace(/\s+/g, " "));
    if (!m || m[2].length > 12) return null;
    return { pre: m[1], len: m[2].length, start: Number(m[2]), ref: "pallet-" + encodeURIComponent(m[1]) };
  }
  function pidNo(f, n) { var s = String(n); while (s.length < f.len) s = "0" + s; return f.pre + s; }
  /** The number that comes next (nothing is taken). */
  function pidNext(first) {
    var f = pidFmt(first);
    return A.S.db().collection("whcounters").doc(f.ref).get().then(function (d) { return pidNo(f, Math.max(f.start, (d.exists ? Number(d.data().n) || 0 : 0) + 1)); });
  }
  /** New Pallet IDs from the app, one after the other. Each text part has its own counter (whcounters/pallet-<text>), so a number is never
      given twice, also when the format is changed and changed back. Numbers already used on a saved note are skipped. */
  function newPids(n, first) {
    var f = pidFmt(first), ref = A.S.db().collection("whcounters").doc(f.ref), out = [], tries = 0;
    var step = function (k) {
      var got;
      return A.S.db().runTransaction(function (tx) {
        return tx.get(ref).then(function (d) { var a = Math.max(f.start - 1, d.exists ? Number(d.data().n) || 0 : 0); tx.set(ref, { n: a + k }, { merge: true }); return a; });
      }).then(function (a) {
        got = []; for (var i = 1; i <= k; i++) got.push(pidNo(f, a + i));
        return Promise.all(got.map(function (x) { return pidOnLine(x, null) ? "used" : pidInNotes(x, ""); }));
      }).then(function (used) {
        got.forEach(function (x, i) { if (!used[i]) out.push(x); });
        if (out.length >= n || ++tries > 20) return out;
        return step(n - out.length);
      });
    };
    return step(n).then(function (l) { if (l.length < n) throw new Error("used"); return l; });
  }
  /** The number formats of a warehouse (App settings), e.g. Ardiya: Dry ARD-DRY-00001, Frozen ARD-FRZ-00001; else the general one. */
  function pidFmtsOf(wh) {
    var all = (W.pidFmts || []).filter(function (x) { return x && pidFmt(x.first); }), l = all.filter(function (x) { return x.wh === wh; });
    if (!l.length) l = all.filter(function (x) { return !x.wh; });
    return l.length ? l : [{ id: "pl", wh: "", name: "General", first: "PL00000001" }];
  }
  /** 8.9.174 stickers printed before the goods come: k numbers in one row are taken from the counter for good; the batch is kept
      on the counter (last 30) so a sticker can be printed again. Numbers already on a note are left out. */
  function pidReserve(first, k) {
    var f = pidFmt(first), ref = A.S.db().collection("whcounters").doc(f.ref), u = A.st.user || {};
    return A.S.db().runTransaction(function (tx) {
      return tx.get(ref).then(function (d) {
        var o = d.exists ? d.data() : {}, a = Math.max(f.start, (Number(o.n) || 0) + 1);
        tx.set(ref, { n: a + k - 1, batches: [{ a: a, b: a + k - 1, len: f.len, at: Date.now(), by: u.name || "", byUid: u.uid || "" }].concat(o.batches || []).slice(0, 30) }, { merge: true });
        return a;
      });
    }).then(function (a) { return pidFree(first, a, a + k - 1); });
  }
  function pidFree(first, a, b) {
    var f = pidFmt(first), l = []; for (var i = a; i <= b; i++) l.push(pidNo(f, i));
    return Promise.all(l.map(function (x) { return pidInNotes(x, ""); })).then(function (r) { return { all: l, free: l.filter(function (x, i) { return !r[i]; }) }; });
  }
  function pidBatches(first) {
    return A.S.db().collection("whcounters").doc(pidFmt(first).ref).get().then(function (d) { return d.exists ? d.data().batches || [] : []; });
  }
  /** Is this code one of our own pallet numbers (used or not)? Such a code can never be a shelf. */
  function looksPid(code) {
    code = String(code || "").trim().toUpperCase().replace(/\s+/g, " ");
    var c = pidFmt(code);
    if (!code || !c || !/\d$/.test(code)) return false;
    return (W.pidFmts || []).map(function (x) { return x.first; }).concat(W.pidOld || [], ["PL00000001"]).some(function (x) { var f = pidFmt(x); return f && f.pre === c.pre && c.len >= f.len; });
  }
  function notShelf(code) { if (looksPid(code)) throw new Error(code + " is a Pallet ID, not a shelf – scan the shelf's location code."); }
  function pidGive(rows) {
    var wh = (document.querySelector('#wh-form [name="warehouse"]') || {}).value || "", fm = pidFmtsOf(wh);
    var list = rows.map(function (r) {
      var g = function (k) { return (r.querySelector('[data-k="' + k + '"]') || {}).value || ""; };
      var have = cleanPids(g("pid")).length, no = Array.prototype.indexOf.call(document.querySelectorAll("#wh-items .wh-item"), r) + 1;
      return { r: r, no: no, have: have, desc: g("desc").trim(), qty: g("qty"), pkg: g("pkg"), n: Math.max(1, Math.min(500, pidNeed({ pkg: g("pkg"), qty: g("qty") }) - have)) };
    });
    A.sheet('<h2 style="margin:0 0 4px">🏷️ New Pallet IDs</h2><p class="sub" style="margin:0 0 10px">How many pallets? Each one gets its own number. If the goods already have a Pallet ID sticker, close this and scan it.</p><div class="stack">' +
      list.map(function (x, i) {
        return '<label class="lb-line"><span><b>' + e(x.desc || "Line " + x.no) + "</b><small>Line " + x.no + (x.qty ? " · " + e(x.qty) + " " + e(pkgName(x.pkg)) : "") + (x.have ? " · has " + x.have : "") + '</small></span><input type="number" min="0" max="500" step="1" inputmode="numeric" data-pn="' + i + '" value="' + x.n + '" aria-label="How many pallets"></label>' +
          (fm.length > 1 ? '<select data-pf="' + i + '" data-nosearch aria-label="Storage type"><option value="">Choose the storage type…</option>' + fm.map(function (o, k) { return '<option value="' + k + '">' + e(o.name + " · " + o.first.replace(/\d+$/, "") + "…") + "</option>"; }).join("") + "</select>" : "");
      }).join("") + '</div><p class="sub" style="font-size:12.5px">After you save the note, tap 🏷️ Pallet labels, print them and stick one on each pallet.</p>' +
      '<div class="btn-row" style="margin-top:10px"><button class="btn" data-close>Cancel</button><button class="btn primary" id="pid-give">Give the numbers</button></div>', function (box, close) {
      var b = box.querySelector("#pid-give"), sels = box.querySelectorAll("[data-pf]");
      // the first choice fills the lines not chosen yet – each line can still be changed
      sels.forEach(function (s) { s.addEventListener("change", function () { sels.forEach(function (o) { if (!o.value) o.value = s.value; }); }); });
      b.onclick = function () {
        var ns = list.map(function (x, i) { return Math.max(0, Math.min(500, Math.floor(Number(box.querySelector('[data-pn="' + i + '"]').value) || 0))); }), tot = A.sum(ns, function (n) { return n; });
        if (!tot) { A.toast("Type how many pallets"); return; }
        var ks = list.map(function (x, i) { var s = box.querySelector('[data-pf="' + i + '"]'); return s ? s.value : "0"; });
        if (ks.some(function (k, i) { return ns[i] && k === ""; })) { A.toast("Choose the storage type first"); return; }
        b.disabled = true; b.textContent = "Please wait…";
        var ids = {};
        fm.reduce(function (ch, o, k) {
          var c = A.sum(ns.filter(function (n, i) { return ks[i] === String(k); }), function (n) { return n; });
          return c ? ch.then(function () { return newPids(c, o.first); }).then(function (l) { ids[k] = l; }) : ch;
        }, Promise.resolve()).then(function () {
          list.forEach(function (x, i) {
            var inp = x.r.querySelector('[data-k="pid"]'), mine = (ids[ks[i]] || []).splice(0, ns[i]);
            if (!mine.length || !inp) return;
            inp.value = cleanPids(inp.value).concat(mine).join(", "); pidWarn(inp);
          });
          var m = document.getElementById("wh-msg"); if (m) m.hidden = true;
          saveSoon(); close(); A.toast("🏷️ " + tot + " new Pallet ID" + (tot === 1 ? "" : "s"));
        }, function () { b.disabled = false; b.textContent = "Give the numbers"; A.toast("No connection – new numbers need internet. Try again.", 5000); });
      };
    });
  }
  function cleanPids(v) {
    var out = [];
    String(v || "").split(/[,;\n]+/).forEach(function (x) { x = x.trim().toUpperCase().replace(/\s+/g, " "); if (x && out.indexOf(x) < 0) out.push(x); });
    return out;
  }

  /** Who brought / took the goods (optional): one of our staff from the list, or the customer's own person (typed name). */
  function driverField(m, isIn) {
    var staff = A.staffOnly(A.st.users).filter(function (u) { return !u.pending && u.active !== false; })
      .sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    var cur = m.driverType === "staff" && m.driverUid ? "u:" + m.driverUid : m.driverName ? "cust" : "";
    var label = isIn ? "Delivered by (optional)" : "Collected by (optional)";
    return '<div class="field" data-f="driverSel"><label for="f-driverSel">' + label + '</label><select id="f-driverSel" name="driverSel">' +
      '<option value=""' + (cur === "" ? " selected" : "") + ">— Not needed —</option>" +
      '<option value="cust"' + (cur === "cust" ? " selected" : "") + ">Customer's own person / other (type name)</option>" +
      (staff.length ? '<optgroup label="Our staff">' + staff.map(function (u) {
        return '<option value="u:' + e(u.uid) + '"' + (cur === "u:" + u.uid ? " selected" : "") + ">" + e(u.name) + (u.vehicle ? " · " + e(u.vehicle) : "") + "</option>";
      }).join("") + "</optgroup>" : "") + "</select>" +
      '<input id="f-driverName" name="driverName" placeholder="Name of the person" aria-label="Name of the person" value="' +
      e(m.driverType === "staff" ? "" : m.driverName || "") + '"' + (cur === "cust" ? "" : " hidden") + ' style="margin-top:8px"></div>';
  }
  function driverLabel(m) {
    if (!m.driverName) return "";
    return m.driverName + (m.driverType === "staff" ? " (" + (A.C.companyName || "our") + " staff)" : m.driverType === "customer" ? " (customer side)" : "");
  }

  /** locations already used (for the location suggestions): from the notes on this phone, plus the inventory when it is loaded */
  function knownLocs() {
    var m = {};
    W.moves.forEach(function (x) { (x.items || []).forEach(function (it) { if (it.loc) m[it.loc] = true; }); });
    if (window.EZInv && EZInv.canInv()) EZInv.locations().forEach(function (l) { m[l] = true; });
    if (window.EZLocs) EZLocs.all().forEach(function (l) { m[l] = true; }); // 8.9.16 the warehouses' shelf lists
    return Object.keys(m).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
  }
  /**
   * 7.13 an OUT note must come out of the customer's stock: lines picked from stock are checked against what is there now
   * (this note itself not counted); a typed line that matches exactly one item in stock is linked to it by itself.
   * Management may save anyway (e.g. stock that came in before the app).
   */
  /** 8.9.2 (owner): a batch whose expiry date has passed – release skips it; it leaves only as "Expired – returned to customer" */
  function isExpired(b) { return !!(b && b.exp && /^\d{4}-\d{2}-\d{2}$/.test(b.exp) && b.exp < A.today()); }
  function expWant(x) { return EZInv.expOk && EZInv.expOk(x.exp) ? x.exp : ""; }
  function checkStock(v, items, editId) {
    return EZInv.stockFor(v.customerId, v.warehouse, editId).then(function (stock) {
      var avail = {}, probs = [], need = {};
      var names = {};
      var pers = {};
      stock.forEach(function (b) { avail[b.ik + "|" + b.loc] = b.qty; names[b.ik] = b.desc; pers[b.ik + "|" + b.loc] = b.per; });
      var linked = items.map(function (it) {
        var x = Object.assign({}, it);
        if (!x.stk) {
          var ik = EZInv.keyOf ? EZInv.keyOf(x) : EZInv.itemKey(x.desc, x.pkg), loc = EZInv.locOf(x.loc);
          // 8.7.32: the same item with several expiry dates → the earliest expiry first (FEFO)
          var bs = EZInv.baseOf ? EZInv.baseOf(ik) : ik;
          var c = stock.filter(function (b) { return (b.ik === ik || (ik === bs && (b.base || b.ik) === bs)) && b.qty > 0 && (!loc || b.loc === loc); })
            .sort(function (a, b2) { var da = isExpired(a) !== !!x.expRet ? 1 : 0, db2 = isExpired(b2) !== !!x.expRet ? 1 : 0; return da - db2 || (a.exp || "9999").localeCompare(b2.exp || "9999") || (a.first || "").localeCompare(b2.first || ""); });
          // 8.9.217 the same goods may be in stock with an item code and (from before) without one: typed by name, they come off where they are
          var sumQ = function (l) { return l.reduce(function (a, b) { return a + b.qty; }, 0); };
          if (sumQ(c) < EZInv.units(x) - 1e-9) {
            var dn = EZInv.itemKey(x.desc, x.pkg), alt = stock.filter(function (b) { return b.qty > 0 && c.indexOf(b) < 0 && (!loc || b.loc === loc) && (!expWant(x) || b.exp === expWant(x)) && EZInv.itemKey(b.desc, b.pkg) === dn && !!b.sku !== !!x.sku; });
            var skus = alt.map(function (b) { return b.sku || ""; }).filter(function (y, i, a) { return a.indexOf(y) === i; });
            if (skus.length === 1 && sumQ(alt) > sumQ(c) && (!c.length || sumQ(alt) >= EZInv.units(x) - 1e-9)) {
              c = alt.sort(function (a, b2) { var da = isExpired(a) !== !!x.expRet ? 1 : 0, db2 = isExpired(b2) !== !!x.expRet ? 1 : 0; return da - db2 || (a.exp || "9999").localeCompare(b2.exp || "9999") || (a.first || "").localeCompare(b2.first || ""); });
              x.sku = skus[0];
            }
          }
          // 8.9.224 the usual carton size the form fills in by itself is not measured: the goods in stock say their real size / CBM
          if (c.length && x.auto && c.some(function (b) { return b.qty > 0 && b.cbm > 0; })) { x.l = x.w = x.h = ""; x.cbm = 0; delete x.cbmIn; x.byStk = true; }
          var locs1 = c.length && c.every(function (b) { return b.loc === c[0].loc; });
          if (c.length && locs1) {
            x.stk = c[0].ik; x.loc = c[0].loc; if (c[0].exp) x.exp = c[0].exp;
            if (c[0].per > 1 && !x.per) x.per = c[0].per;
            if (Number(x.cbmEa) > 0 && c[0].cbm > 0) { x.cbmEa = ""; x.cbm = 0; delete x.cbmIn; } // 8.9.157 the goods in stock decide, not the item list
            if (!(x.cbm > 0) && c[0].l) { x.l = c[0].l; x.w = c[0].w; x.h = c[0].h; calc(x); } // sizes from the goods in stock, so the CBM is right
            else if (!(x.cbm > 0) && c[0].qty > 0 && c[0].cbm > 0) { x.cbmEa = c[0].cbm / c[0].qty; calc(x); }
          } else if (x.byStk || c.some(stkEa)) { // 8.9.160 on several shelves: the CBM of the batches it comes off (same order as the stock does)
            var u0 = EZInv.units(x), rem = u0, cb = 0;
            c.forEach(function (b) { var t = Math.min(rem, b.qty); cb += b.cbm * t / b.qty; rem -= t; });
            if (rem > 1e-9) cb += c[c.length - 1].cbm / c[c.length - 1].qty * rem;
            if (u0 > 0 && cb > 0) { x.cbmStk = cb / u0; calc(x); }
          }
        }
        delete x.byStk; delete x.auto;
        if (x.stk) { var k = x.stk + "|" + EZInv.locOf(x.loc); need[k] = (need[k] || 0) + EZInv.units(x); }
        return x;
      });
      // 8.9.160 (owner): goods that came in with a shared total CBM leave with that same CBM; the last ones take exactly what is left
      var leftB = {};
      linked.forEach(function (x) {
        if (!x.stk) return;
        var k = x.stk + "|" + EZInv.locOf(x.loc), b = stock.filter(function (y) { return y.ik + "|" + y.loc === k; })[0], ea = stkEa(b), u = EZInv.units(x);
        if (!b) return;
        if (!ea) { if (b.qty > 1e-9 && x.cbmStk) { x.cbmStk = ""; calc(x); } return; }
        if (!(u > 0)) return;
        var L = leftB[k] || (leftB[k] = { q: b.qty, c: b.cbm });
        x.cbmStk = ea; calc(x);
        if (Math.abs(u - L.q) < 1e-6 && L.c > 0) x.cbm = Math.round(L.c * 1000) / 1000;
        L.q -= u; L.c -= x.cbm;
      });
      linked.forEach(function (x, i) {
        if (!x.stk) probs.push("Line " + (i + 1) + " (" + (x.desc || "") + ") is not in this customer's stock at this warehouse – use 📦 Pick from stock.");
      });
      Object.keys(need).forEach(function (k) {
        var have = avail[k] || 0;
        if (need[k] > have + 1e-9) {
          var p = k.split("|");
          probs.push("Only " + EZInv.fq(have, pers[k]) + " in stock of “" + (names[p[0] + "|" + p[1]] || p[0]) + "”" + (p[2] ? " at " + p[2] : "") + " – the note takes " + EZInv.fq(need[k], pers[k]) + ".");
        }
      });
      // 8.9.225 lines of a saved note that were not changed keep their CBM (keepCbm)
      linked.forEach(function (x, i) {
        var s = items[i].kept; delete x.kept;
        if (!s) return;
        x.l = s.l; x.w = s.w; x.h = s.h; x.sqm = Number(s.sqm) || 0; x.cbm = items[i].cbm;
        if (Number(s.cbmStk) > 0) x.cbmStk = s.cbmStk; else delete x.cbmStk;
      });
      W.linked = linked;
      if (!probs.length) return { ok: true };
      var mgmt = A.isMgmt && A.isMgmt(A.st.user);
      return { ok: false, html: "<b>Not enough stock</b><br>" + probs.map(function (p) { return e(p); }).join("<br>") +
        (mgmt ? '<br><button type="button" class="btn small" id="stk-override" style="margin-top:8px">Save anyway (stock from before the app)</button>' : "<br>Ask the office if the goods really are there.") };
    });
  }
  /** the "Pick from stock" sheet: the customer's stock at the chosen warehouse, tick items and type how many go out */
  function pickStock() {
    var f = document.getElementById("wh-form"), cid = f.querySelector('[name="customerId"]').value, wh = f.querySelector('[name="warehouse"]').value;
    if (!cid) { A.toast("Choose the customer first."); return; }
    if (!window.EZInv) return;
    var editId = f.getAttribute("data-id");
    A.sheet('<h2>📦 Pick from stock</h2><p class="sub" style="margin-top:0">' + e((findCust(cid) || {}).name || "") + " · " + e(whName(wh)) + '</p><div class="inv-pick" id="stk-list"><div class="sub">Loading the stock…</div></div>' +
      '<div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Cancel</button><button class="btn primary" id="stk-add" disabled>Add to the note</button></div>', function (box, close) {
      var already = {};
      readItems().forEach(function (it) { if (it.stk) { var k = it.stk + "|" + EZInv.locOf(it.loc); already[k] = (already[k] || 0) + EZInv.units(it); } });
      EZInv.stockFor(cid, wh, editId).then(function (stock) {
        var left = function (b) { return Math.round((b.qty - (already[b.ik + "|" + b.loc] || 0)) * 10000) / 10000; };
        var list = stock.filter(function (b) { return left(b) > 0; })
          .sort(function (a, b) { return (a.desc || "").localeCompare(b.desc || "") || (a.exp || "9999").localeCompare(b.exp || "9999") || (a.loc || "").localeCompare(b.loc || "", undefined, { numeric: true }); });
        // 8.7.32 FEFO: the earliest expiry of each item is marked "take first"
        var firstExp = {};
        list.forEach(function (b) { var k = b.base || b.ik; if (b.exp && !isExpired(b) && (!firstExp[k] || b.exp < firstExp[k])) firstExp[k] = b.exp; }); // 8.9.2 expired ones never "take first"
        var el = box.querySelector("#stk-list");
        if (!list.length) { el.innerHTML = '<div class="card empty"><b>No stock for this customer here</b>Check the warehouse, or make the Goods IN note first.</div>'; return; }
        el.innerHTML = list.map(function (b, i) {
          return '<label data-i="' + i + '"><input type="checkbox" data-pk="on"><span><b>' + e(b.desc) + '</b><span class="sub" style="display:block">' + e(pkgName(b.pkg)) + " · " +
            (b.loc ? "Location " + e(b.loc) : "No location") + " · " + e(EZInv.fq(left(b), b.per)) + " in stock" + (b.per > 1 ? " × " + b.per + " = " + Math.round(left(b) * b.per) + " units" : "") +
            (b.exp ? '</span><span style="display:block;margin-top:3px">' + EZInv.expChip(b.exp) + (isExpired(b) ? '<span class="wh-expret">⛔ Expired – only as a return to the customer</span>' : firstExp[b.base || b.ik] === b.exp ? '<span class="wh-fefo">FEFO · take first</span>' : "") : "") + '</span></span><span class="inv-pq"><span><small>' + e(pkgName(b.pkg) || "Qty") + '</small>' +
            '<input type="number" data-pk="qty" min="0" max="' + Math.floor(left(b) + 1e-6) + '" step="1" inputmode="numeric" value="' + (isExpired(b) ? "" : Math.floor(left(b) + 1e-6)) + '" aria-label="' + e(pkgName(b.pkg)) + ' going out"></span>' +
            (b.per > 1 ? '<span><small>+ Pcs</small><input type="number" data-pk="loose" min="0" max="' + (b.per - 1) + '" step="1" inputmode="numeric" placeholder="0" aria-label="Loose pieces going out"></span>' : "") + "</span></label>";
        }).join("");
        var go = box.querySelector("#stk-add");
        var sync = function () {
          el.querySelectorAll("label").forEach(function (l) { l.classList.toggle("on", l.querySelector('[data-pk="on"]').checked); });
          go.disabled = !el.querySelector('[data-pk="on"]:checked');
        };
        el.addEventListener("change", sync);
        el.addEventListener("input", function (ev) {
          var lab = ev.target.closest("label");
          if ((ev.target.getAttribute("data-pk") === "qty" || ev.target.getAttribute("data-pk") === "loose") && lab) {
            var lo = lab.querySelector('[data-pk="loose"]');
            lab.querySelector('[data-pk="on"]').checked = Number(lab.querySelector('[data-pk="qty"]').value) > 0 || (lo && Number(lo.value) > 0); sync();
          }
        });
        go.addEventListener("click", function () {
          var add = [];
          el.querySelectorAll("label").forEach(function (l) {
            if (!l.querySelector('[data-pk="on"]').checked) return;
            var b = list[Number(l.getAttribute("data-i"))], q = Number(l.querySelector('[data-pk="qty"]').value) || 0, lo = l.querySelector('[data-pk="loose"]'), ls = lo ? Number(lo.value) || 0 : 0;
            if (q > 0 || ls > 0) add.push({ desc: b.desc, pkg: b.pkg, loc: b.loc, stk: b.ik, sku: b.sku || "", exp: b.exp || "", expRet: isExpired(b), qty: q, loose: ls || "", per: b.per > 1 ? b.per : "", l: b.l || "", w: b.w || "", h: b.h || "", cbmStk: stkEa(b), cbmEa: !b.l && b.qty > 0 ? Math.round(b.cbm / b.qty * 1e6) / 1e6 : "", avail: EZInv.fq(left(b), b.per) });
          });
          if (!add.length) return;
          var exps = add.filter(function (x) { return x.expRet; });
          if (exps.length && !confirm(exps.length + " expired line" + (exps.length === 1 ? "" : "s") + " (" + exps.map(function (x) { return x.desc; }).join(", ") + ") will go out as \"Expired – returned to customer\". OK?")) return;
          // 8.7.32 FEFO: a later expiry picked while an earlier one of the same item stays in stock → warn once
          var late = add.filter(function (x) { var b0 = list.filter(function (b) { return b.ik === x.stk; })[0], k = b0 && (b0.base || b0.ik);
            return x.exp && k && firstExp[k] && firstExp[k] < x.exp && !add.some(function (y) { return y.exp === firstExp[k] && list.some(function (b) { return b.ik === y.stk && (b.base || b.ik) === k; }); }); });
          if (late.length && !go.__fefoOk) { go.__fefoOk = true; A.toast("⚠ FEFO: " + late[0].desc + " has an earlier expiry (" + A.fmtDate(firstExp[list.filter(function (b) { return b.ik === late[0].stk; })[0].base]) + ") still in stock – tap Add again to take this one anyway.", 6000); return; }
          var items = document.getElementById("wh-items");
          // drop the empty starting line
          items.querySelectorAll(".wh-item").forEach(function (r) { if (!r.querySelector('[data-k="desc"]').value.trim() && !r.querySelector('[data-k="qty"]').value) r.remove(); });
          W.formType = "out";
          items.insertAdjacentHTML("beforeend", add.map(itemRow).join(""));
          close(); updateTotals();
        });
      }, function (x) { box.querySelector("#stk-list").innerHTML = '<div class="banner bad">' + e(x.message) + "</div>"; });
    });
  }

  /** EZ Scan (7.14): a pallet label scanned on the Goods OUT form → that stock goes on the note (same line again = more of it).
   *  code = {note, line, q (pieces this label stands for), n (label number)}. Resolves with a message; rejects when it can't be added. */
  function noteById(id) {
    var m = findMove(id);
    if (m) return Promise.resolve(m);
    return A.S.db().collection("whmoves").doc(id).get().then(function (d) {
      if (!d.exists) throw new Error("This label's Goods IN note was deleted.");
      var x = d.data(); x.id = d.id; W.extra[x.id] = x; return x;
    });
  }
  function noteByNo(no) {
    return A.S.db().collection("whmoves").where("no", "==", no).limit(1).get().then(function (q) {
      if (q.empty) throw new Error("No Goods IN note " + no + " – check the pallet ID.");
      var d = q.docs[0], x = d.data(); x.id = d.id; W.extra[x.id] = x; return x;
    });
  }
  /** Pallet ID (typed / barcode) → the same code as the label's QR. */
  function palletByPid(c) {
    return noteByNo(c.noteNo).catch(function (x) {
      // 8.9.14: a P…-style ID typed as a new pallet while moving goods has no Goods IN note of its own
      return palletByMove(String(c.pid || "").toUpperCase()).then(function (r) { if (r) throw { moved: r }; throw x; });
    }).then(function (m) {
      if (!(m.items || [])[c.line]) throw new Error("Pallet " + c.pid + ": line " + (c.line + 1) + " is not on " + c.noteNo + ".");
      return { kind: "l", note: m.id, line: c.line, q: 0, n: c.n, of: 0, pid: pidFor(m, c.line, c.n) };
    });
  }
  /** "How many go out?" – the only thing left to type after a scan. Resolves {q, loose, next} or null (closed). */
  function askQty(b, left, have) {
    return new Promise(function (ok) {
      var per = b.per > 1 ? b.per : 0, unit = pkgName(b.pkg) || "Qty"; unit = unit.charAt(0).toUpperCase() + unit.slice(1);
      A.sheet('<div class="ask-q"><div class="eyebrow">📤 Goods OUT · ' + e(b.custName || "") + "</div><h2>" + e(b.desc || "") + '</h2><p class="sub" style="margin:0">' +
        (b.loc ? "📍 " + e(b.loc) + " · " : "") + (left > 1e-9 ? "<b>" + e(EZInv.fq(left, per)) + "</b> in stock" : "Not in the app's stock – it can still go out") + (have ? " (+ " + have + " already on this note)" : "") + (per ? " · " + per + " in each = <b>" + Math.round(left * per) + " units</b>" : "") + "</p>" + (per ? '<p class="sub" id="aq-tot" style="margin:6px 0 0;font-weight:700"></p>' : "") +
        '<div class="ask-row"><label><small>' + e(unit) + ' going out</small><input id="aq-q" type="number" inputmode="numeric" min="0" step="1" placeholder="0"></label>' +
        (per ? '<label><small>+ loose pcs</small><input id="aq-l" type="number" inputmode="numeric" min="0" max="' + (per - 1) + '" step="1" placeholder="0"></label>' : "") + "</div>" +
        (left >= 1 ? '<button type="button" class="btn block" id="aq-all">All ' + e(EZInv.fq(Math.floor(left + 1e-6), per)) + "</button>" : "") +
        '<div class="btn-row" style="margin-top:10px"><button class="btn" data-close>Cancel</button><button class="btn" id="aq-next">Add & scan next</button><button class="btn primary" id="aq-go">Add</button></div></div>', function (box, close) {
        var qi = box.querySelector("#aq-q"), li = box.querySelector("#aq-l"), at = box.querySelector("#aq-tot");
        var upd = function () { if (!at) return; var q = Math.floor(Number(qi.value) || 0), l = li ? Math.floor(Number(li.value) || 0) : 0; at.textContent = q || l ? "Going out: " + q + " × " + per + (l ? " + " + l : "") + " = " + (q * per + l) + " units" : ""; };
        qi.addEventListener("input", upd); if (li) li.addEventListener("input", upd);
        setTimeout(function () { try { qi.focus(); } catch (er) {} }, 150);
        var done = function (next) {
          var q = Math.floor(Number(qi.value) || 0), l = li ? Math.floor(Number(li.value) || 0) : 0;
          if (!(q > 0 || l > 0)) { A.toast("Type how many go out."); qi.focus(); return; }
          close(); ok({ q: q, loose: l, next: next });
        };
        var all = box.querySelector("#aq-all");
        if (all) all.onclick = function () { qi.value = Math.floor(left + 1e-6); if (li) li.value = ""; done(false); };
        box.querySelector("#aq-go").onclick = function () { done(false); };
        box.querySelector("#aq-next").onclick = function () { done(true); };
        qi.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); done(false); } });
      });
    });
  }
  /** 8.5: everything at one location on the Goods OUT form – tick the goods going out (all ticked = the whole shelf). */
  function pickMany(f, t) {
    var cs = f.querySelector('[name="customerId"]'), ws = f.querySelector('[name="warehouse"]');
    var list = t.many.slice().sort(function (a, b) { return (a.custName || "").localeCompare(b.custName || "") || (a.desc || "").localeCompare(b.desc || ""); });
    var custs = list.map(function (b) { return b.cust; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
    var pre = cs.value || t.pick || (custs.length === 1 ? custs[0] : "");
    return new Promise(function (ok) {
      A.sheet('<div class="eyebrow">📤 Goods OUT</div><h2>📍 ' + e(t.loc) + '</h2><p class="sub" style="margin-top:0">' + list.length + " goods here" + (custs.length > 1 ? " · " + custs.length + " customers – one customer on each note" : "") + "</p>" +
        custs.map(function (cid) {
          var mine = list.filter(function (b) { return b.cust === cid; });
          return '<div class="wh-pm-cust"><label class="wh-pm-head"><input type="checkbox" data-pmc="' + e(cid) + '"' + (pre === cid ? " checked" : "") + "><b>" + e(mine[0].custName || "") + '</b><span class="sub" style="margin:0">' + n3(mine.reduce(function (a, b) { return a + Math.max(b.cbm, 0); }, 0)) + " CBM</span></label>" +
            mine.map(function (b) {
              var i = list.indexOf(b), whole = Math.floor(b.qty + 1e-6);
              return '<div class="wh-pm-line"><label><input type="checkbox" data-pmi="' + i + '"' + (pre === cid ? " checked" : "") + "><span><b>" + e(b.desc || "") + "</b><small>" + e(EZInv.fq(b.qty, b.per)) + " " + e(pkgName(b.pkg).toLowerCase()) + " here · " + n3(Math.max(b.cbm, 0)) + " CBM" + ((b.pids || []).length ? " · 🏷️ " + e(b.pids.join(", ")) : "") + "</small></span></label>" +
                '<input type="number" inputmode="numeric" min="0" max="' + whole + '" step="1" value="' + whole + '" data-pmq="' + i + '" aria-label="How many go out"></div>';
            }).join("") + "</div>";
        }).join("") +
        '<div class="btn-row" style="margin-top:10px"><button class="btn" data-close>Cancel</button><button class="btn primary" data-pm="go">Add ticked goods</button></div>', function (box, close) {
        box.addEventListener("change", function (ev) {
          var c = ev.target.getAttribute("data-pmc");
          if (c !== null) list.forEach(function (b, i) { if (b.cust === c) box.querySelector('[data-pmi="' + i + '"]').checked = ev.target.checked; });
          if (ev.target.checked) { // one customer per note
            var mineC = c !== null ? c : list[Number(ev.target.getAttribute("data-pmi"))].cust;
            box.querySelectorAll("[data-pmi]").forEach(function (x) { if (list[Number(x.getAttribute("data-pmi"))].cust !== mineC) x.checked = false; });
            box.querySelectorAll("[data-pmc]").forEach(function (x) { if (x.getAttribute("data-pmc") !== mineC) x.checked = false; });
          }
        });
        box.querySelector('[data-pm="go"]').onclick = function () {
          var sel = [];
          box.querySelectorAll("[data-pmi]:checked").forEach(function (x) { var i = Number(x.getAttribute("data-pmi")), q = Math.floor(Number(box.querySelector('[data-pmq="' + i + '"]').value) || 0); if (q > 0) sel.push({ b: list[i], q: q }); });
          if (!sel.length) { A.toast("Tick the goods going out."); return; }
          var cid = sel[0].b.cust;
          if (cs.value && cs.value !== cid) { A.toast("This note is for " + ((findCust(cs.value) || {}).name || "another customer") + ". Start a new Goods OUT for " + (sel[0].b.custName || "this customer") + ".", 6000); return; }
          close();
          if (!cs.value) { cs.value = cid; var js = document.getElementById("f-jobId"); if (js) js.innerHTML = jobOptions(cid, ""); }
          if (ws.value !== t.wh && t.wh) ws.value = t.wh;
          sel.forEach(function (x) { addOut(f, x.b, x.q); });
          updateTotals();
          ok("✓ " + sel.length + (sel.length === 1 ? " line" : " lines") + " from " + t.loc);
        };
      });
    });
  }
  /** Add (or add to) a Goods OUT line taken from one stock bucket. */
  function addOut(f, b, q) {
    var row = null;
    f.querySelectorAll("#wh-items .wh-item").forEach(function (r) {
      var st = r.querySelector('[data-k="stk"]');
      if (st && st.value === b.ik && EZInv.locOf(r.querySelector('[data-k="loc"]').value) === b.loc) row = r;
    });
    if (row) { var qi = row.querySelector('[data-k="qty"]'); qi.value = Math.min((Number(qi.value) || 0) + q, Math.floor(b.qty + 1e-6)); return; }
    var items = document.getElementById("wh-items");
    items.querySelectorAll(".wh-item").forEach(function (x) { if (!x.querySelector('[data-k="desc"]').value.trim() && !x.querySelector('[data-k="qty"]').value) x.remove(); });
    W.formType = "out";
    if (isExpired(b)) A.toast("⛔ " + (b.desc || "This item") + " is EXPIRED (" + A.fmtDate(b.exp) + ") – it goes out as returned to the customer.", 6000);
    items.insertAdjacentHTML("beforeend", itemRow({ desc: b.desc, pkg: b.pkg, loc: b.loc, exp: b.exp || "", expRet: isExpired(b), stk: b.ik, sku: b.sku || "", qty: q, per: b.per > 1 ? b.per : "", l: b.l || "", w: b.w || "", h: b.h || "",
      cbmStk: stkEa(b), cbmEa: !b.l && b.qty > 0 ? Math.round(b.cbm / b.qty * 1e6) / 1e6 : "", avail: EZInv.fq(b.qty, b.per) }));
  }
  /** EZ Scan (7.14.1): a pallet label / pallet ID / location scanned on the Goods OUT form. Customer, warehouse and the goods line fill
   *  themselves; the person only types how many go out. Resolves with a message (or "" when closed). */
  function scanAdd(code) {
    var f = document.getElementById("wh-form");
    if (!f || f.getAttribute("data-type") !== "out") return Promise.reject(new Error("Open a Goods OUT note first."));
    if (code.kind === "pid") return palletByPid(code).catch(function (x) { if (x && x.moved) return x.moved; throw x; }).then(scanAdd);
    if (code.kind === "loc" && !code.wh && !code.notPallet) return palletByCode(code.loc).catch(function () { return null; }).then(function (c) { if (!c && looksPid(code.loc)) throw new Error("Pallet " + code.loc + " is not on any Goods IN note yet."); return scanAdd(c || Object.assign({}, code, { notPallet: true })); });
    var cs = f.querySelector('[name="customerId"]'), ws = f.querySelector('[name="warehouse"]');
    var target; // {cust, custName, wh, whName, ik, loc}
    if (code.kind === "l") {
      target = noteById(code.note).then(function (m) {
        var it = (m.items || [])[code.line];
        if (!it) throw new Error("This label's line is not on the note any more.");
        var t0 = { cust: m.customerId, custName: m.customerName, wh: m.warehouse, whName: m.warehouseName, ik: EZInv.keyOf ? EZInv.keyOf(it) : it.stk || EZInv.itemKey(it.desc, it.pkg), loc: EZInv.palletLoc(it, code.pid || pidFor(m, code.line, code.n)), item: it };
        // 8.9.9: the pallet may have been moved to another shelf / warehouse since it came in
        if (!EZInv.follow) return t0;
        return EZInv.stockCust(m.customerId).then(function (all) {
          var fb = EZInv.follow(all, t0.ik, t0.wh, t0.loc, code.pid || pidFor(m, code.line, code.n));
          if (fb) { t0.wh = fb.wh; t0.loc = fb.loc; }
          return t0;
        }, function () { return t0; });
      });
    } else if (code.kind === "b") target = Promise.resolve({ cust: code.cust, wh: code.wh, ik: code.ik, loc: code.loc });
    else if (code.kind === "loc") {
      var wh = code.wh || ws.value;
      target = EZInv.stockAt(wh).then(function (all) {
        var here = all.filter(function (b) { return b.loc === code.loc && b.qty > 1e-9 && (!cs.value || b.cust === cs.value); });
        if (!here.length) return { cust: cs.value, wh: wh, ik: "", loc: code.loc, empty: true }; // nothing recorded there: still goes out, the goods are typed
        if (here.length === 1) return { cust: here[0].cust, custName: here[0].custName, wh: here[0].wh, ik: here[0].ik, loc: here[0].loc };
        return { many: here, loc: code.loc, wh: wh, pick: code.cust || "" }; // 8.5: several goods – show them all
      });
    } else return Promise.reject(new Error("Scan a pallet label or a location code."));
    return target.then(function (t) {
      if (!t) return "";
      if (t.many) return pickMany(f, t);
      var hasStk = !!f.querySelector('#wh-items [data-k="stk"]');
      if (cs.value && cs.value !== t.cust) throw new Error("These goods belong to " + (t.custName || (findCust(t.cust) || {}).name || "another customer") + ", not " + ((findCust(cs.value) || {}).name || "this customer") + ".");
      if (t.empty) { // a location with nothing recorded: add a line with the location, the person types the goods
        if (ws.value !== t.wh && !hasStk) ws.value = t.wh;
        var box = document.getElementById("wh-items");
        box.querySelectorAll(".wh-item").forEach(function (x) { if (!x.querySelector('[data-k="desc"]').value.trim() && !x.querySelector('[data-k="qty"]').value) x.remove(); });
        W.formType = "out";
        box.insertAdjacentHTML("beforeend", itemRow({ loc: t.loc }));
        updateTotals();
        var nr = box.lastElementChild;
        if (nr) { try { nr.scrollIntoView({ block: "center", behavior: "smooth" }); nr.querySelector('[data-k="desc"]').focus(); } catch (er) {} }
        return "Nothing recorded at " + t.loc + " – type the goods and how many go out.";
      }
      if (ws.value !== t.wh && hasStk) t.wh = ws.value; // keep the note's warehouse; the goods still go out
      return EZInv.stockFor(t.cust, t.wh, f.getAttribute("data-id")).then(function (stock) {
        var b = stock.filter(function (x) { return x.ik === t.ik && x.loc === t.loc; })[0];
        var inStock = !!b, outEa = "";
        if (!b) { var li = t.item || {}; b = { desc: li.desc || "", pkg: li.pkg || "", loc: t.loc, ik: t.ik, qty: 0, cbm: 0, per: Number(li.per) || 0, l: li.l || "", w: li.w || "", h: li.h || "", custName: t.custName };
          if ((Number(li.cbmAdd) || Number(li.cbmFix)) && li.cbm > 0 && EZInv.units(li) > 0) outEa = Math.round(li.cbm / EZInv.units(li) * 1e9) / 1e9; }
        var row = null, have = 0;
        f.querySelectorAll("#wh-items .wh-item").forEach(function (r) {
          var st = r.querySelector('[data-k="stk"]');
          if (st && st.value === t.ik && EZInv.locOf(r.querySelector('[data-k="loc"]').value) === t.loc) { row = r; have = EZInv.units({ qty: Number(r.querySelector('[data-k="qty"]').value) || 0, loose: Number((r.querySelector('[data-k="loose"]') || {}).value) || 0, per: b ? b.per : 0 }); }
        });
        var left = Math.max(0, Math.round((b.qty - have) * 10000) / 10000);
        // fill the note's top part from the goods: customer, warehouse (the date is today already)
        if (!cs.value) { cs.value = t.cust; var js = document.getElementById("f-jobId"); if (js) js.innerHTML = jobOptions(t.cust, ""); }
        if (ws.value !== t.wh) ws.value = t.wh;
        return askQty(b, left, have).then(function (r) {
          if (!r) return "";
          if (row) {
            var qi = row.querySelector('[data-k="qty"]'), lo = row.querySelector('[data-k="loose"]');
            qi.value = (Number(qi.value) || 0) + r.q;
            if (lo && r.loose) lo.value = (Number(lo.value) || 0) + r.loose;
          } else {
            var items = document.getElementById("wh-items");
            items.querySelectorAll(".wh-item").forEach(function (x) { if (!x.querySelector('[data-k="desc"]').value.trim() && !x.querySelector('[data-k="qty"]').value) x.remove(); });
            W.formType = "out";
            items.insertAdjacentHTML("beforeend", itemRow({ desc: b.desc, pkg: b.pkg, loc: b.loc, exp: b.exp || "", expRet: inStock && isExpired(b), stk: inStock ? b.ik : "", qty: r.q, loose: r.loose || "", per: b.per > 1 ? b.per : "", l: b.l || "", w: b.w || "", h: b.h || "",
              cbmStk: stkEa(b) || outEa, cbmEa: !b.l && b.qty > 0 ? Math.round(b.cbm / b.qty * 1e6) / 1e6 : "", avail: inStock ? EZInv.fq(b.qty, b.per) : undefined }));
          }
          updateTotals();
          var lastRow = row || document.getElementById("wh-items").lastElementChild;
          if (lastRow) { lastRow.classList.add("just-added"); setTimeout(function () { lastRow.classList.remove("just-added"); }, 1600); try { lastRow.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (er) {} }
          if (r.next) setTimeout(function () { window.EZScan.open({ title: "Scan the next pallet or location", onCode: scanAdd }); }, 250);
          // 8.7.32 FEFO: an earlier expiry of the same item is still in stock somewhere → say where
          var older = b.exp && !isExpired(b) ? stock.filter(function (x) { return (x.base || x.ik) === (b.base || b.ik) && x.exp && x.exp < b.exp && x.qty > 0 && !isExpired(x); })
            .sort(function (x, y) { return x.exp.localeCompare(y.exp); })[0] : null;
          if (isExpired(b)) A.toast("⛔ This pallet is EXPIRED (" + A.fmtDate(b.exp) + ") – it goes out as returned to the customer.", 7000);
          else if (older) A.toast("⚠ FEFO: older expiry " + A.fmtDate(older.exp) + " of " + (b.desc || "this item") + " is still at " + (older.loc || "no location") + " – send that first.", 7000);
          return "✓ " + EZInv.fq(r.q + (r.loose && b.per > 1 ? r.loose / b.per : 0), b.per) + " × " + (b.desc || "") + (t.loc ? " · " + t.loc : "") + (b.exp ? " · exp " + A.fmtDate(b.exp) : "");
        });
      });
    });
  }

  function readItems() {
    var out = [];
    document.querySelectorAll("#wh-items .wh-item").forEach(function (row) {
      var it = {};
      row.querySelectorAll("[data-k]").forEach(function (i) { it[i.getAttribute("data-k")] = i.type === "checkbox" ? i.checked : i.value.trim(); });
      if (it.pkg === "pcs") { delete it.per; delete it.loose; }
      ["qty", "l", "w", "h", "dmgQty", "per", "loose", "cbmIn", "cbmEa", "cbmStk", "cbmFix"].forEach(function (k) { if (k in it) it[k] = it[k] === "" ? "" : Number(it[k]); });
      it.key = row.getAttribute("data-key");
      if (row.hasAttribute("data-usz")) it.auto = true; // 8.9.225 the carton size was filled in by the form, nobody typed it
      calc(it); keepCbm(it);
      it.cbmBase = it.cbm; it.cbmAdd = 0;
      out.push(it);
    });
    shareCbm(out);
    return out;
  }
  /** 8.9.225 (owner: "we adjust the CBM on purpose – keep it that way"): editing a saved note keeps the CBM of every line whose goods,
   *  quantity and sizes were not changed, also when it does not match L × W × H. */
  function keepCbm(it) {
    var s = (W.savedLines || {})[it.key], n = function (a) { return Number(a) || 0; };
    if (!s) return;
    var was = Math.round((n(s.cbm) - n(s.cbmAdd)) * 1000) / 1000;
    if (!(was > 0) || ["qty", "loose", "per", "l", "w", "h"].some(function (k) { return n(s[k]) !== n(it[k]); }) || s.pkg !== it.pkg) return;
    if (n(s.cbmFix) !== n(it.cbmFix)) return; // 8.9.229 the CBM was changed by hand now
    if ((s.stk || "") !== (it.stk || "") || (s.sku || "") !== (it.sku || "") || nm0(s.desc) !== nm0(it.desc)) return;
    if (!(n(it.l) * n(it.w) * n(it.h) > 0 || n(it.cbmStk) > 0 || n(it.cbmEa) > 0) && Math.abs(n(it.cbm) - was) > 0.0006) return; // another CBM was typed
    it.cbm = was; it.kept = s;
  }
  /** 8.9.150 (owner): a total CBM typed for the whole note – (total − the lines' CBM) shared equally over the lines with goods. */
  function shareCbm(items) {
    W.cbmShare = null;
    var tb = document.getElementById("wh-cbmtot"), tot = tb ? Number(tb.value) : 0;
    if (!(tot > 0)) return;
    var ls = items.filter(function (it) { return it.desc || it.qty; }), n = ls.length;
    if (!n) return;
    var base = Math.round(A.sum(ls, function (it) { return it.cbmBase; }) * 1000) / 1000, diff = Math.round((tot - base) * 1000) / 1000;
    // in thousandths of a CBM: every line gets the same share, the few left-over 0.001s go one each to the first lines (no line limit)
    var dk = Math.round(diff * 1000), q = Math.floor(dk / n), rem = dk - q * n, each = q / 1000, bad = false;
    ls.forEach(function (it, i) {
      var add = (q + (i < rem ? 1 : 0)) / 1000;
      it.cbmAdd = add; it.cbm = Math.round((it.cbmBase + add) * 1000) / 1000;
      if (it.cbm < 0) bad = true;
    });
    W.cbmShare = { tot: tot, base: base, diff: diff, each: each, n: n, bad: bad };
  }

  /** 8.9.229 (owner: "the dimension has to stay, only a minor change on the CBM"): Goods IN – the worked-out CBM can be changed by hand.
   *  The typed value is kept on the line as cbmFix (CBM of the whole line); emptied or the same as worked out = no adjustment. */
  function autoCbm(it) { return calc(Object.assign({}, it, { cbmFix: "", cbmStk: "" })).cbm; }
  function setFix(row, v) {
    var h = row.querySelector('[data-k="cbmFix"]');
    if (!(Number(v) > 0)) { if (h) h.remove(); return; }
    if (!h) { h = document.createElement("input"); h.type = "hidden"; h.setAttribute("data-k", "cbmFix"); row.querySelector(".wh-item-grid").appendChild(h); }
    h.value = r3(Number(v));
  }
  function fixTyped(row, k, ci) {
    if (W.formType === "out") return;
    var q = function (x) { var i = row.querySelector('[data-k="' + x + '"]'); return i ? i.value : ""; };
    if (k !== "cbmIn") { if (q("cbmFix")) { setFix(row, ""); row.setAttribute("data-fixoff", "1"); } return; } // other quantity / size: worked out again
    row.removeAttribute("data-fixoff");
    var it = { qty: q("qty"), l: q("l"), w: q("w"), h: q("h"), cbmEa: q("cbmEa") };
    if (!(Number(it.l) * Number(it.w) * Number(it.h) > 0 || Number(it.cbmEa) > 0)) { setFix(row, ""); return; } // no sizes: typed straight in, as before
    var s = (W.savedLines || {})[row.getAttribute("data-key")], v = r3(Number(ci.value) || 0);
    setFix(row, v === autoCbm(it) && !s ? "" : v);
  }
  function fixNote(row, it) {
    var b = row.querySelector("[data-fix]"), a, d;
    if (!b) return;
    if (Number(it.cbmFix) > 0) {
      a = autoCbm(it); d = r3(it.cbmBase - a);
      b.hidden = d === 0;
      b.className = "wh-share wh-fix" + (a > 0 && Math.abs(d) > a * 0.2 ? " far" : "");
      b.innerHTML = "✏️ CBM changed by hand: <b>" + n3(it.cbmBase) + "</b> · sizes give " + n3(a) + " (" + (d > 0 ? "+" : "−") + n3(Math.abs(d)) + ")" + (a > 0 && Math.abs(d) > a * 0.2 ? " – big difference, please check" : "") +
        ' <button type="button" class="linkbtn" data-wa="fix-off">↺ Use ' + n3(a) + "</button>";
    } else if (row.hasAttribute("data-fixoff")) {
      b.hidden = false; b.className = "wh-share wh-fix far"; b.textContent = "Quantity or size changed – the CBM was worked out again. Type your CBM again if needed.";
    } else b.hidden = true;
  }

  function updateTotals() {
    if (W.live) saveSoon();
    var items = readItems(), t = totals(items), box = document.getElementById("wh-total");
    document.querySelectorAll("#wh-items .wh-item").forEach(function (row, i) {
      var it = items[i], ci = row.querySelector('[data-k="cbmIn"]'), auto = Number(it.l) * Number(it.w) * Number(it.h) > 0 || Number(it.cbmEa) > 0 || Number(it.cbmStk) > 0;
      if (ci) { ci.readOnly = auto && W.formType === "out"; if (auto && document.activeElement !== ci) ci.value = it.cbmBase > 0 ? n3(it.cbmBase) : ""; }
      fixNote(row, it);
      var sh = row.querySelector("[data-share]");
      if (sh) { sh.hidden = !it.cbmAdd; if (it.cbmAdd) sh.innerHTML = (it.cbmAdd > 0 ? "+ " : "− ") + n3(Math.abs(it.cbmAdd)) + " CBM shared from the total → line CBM <b>" + n3(it.cbm) + "</b>"; }
      var pt = row.querySelector("[data-pcs]"); if (pt) pt.innerHTML = pcsLine(it);
    });
    var tm = document.getElementById("wh-cbmtot-msg"), cs = W.cbmShare;
    if (tm) {
      tm.className = "sub" + (cs && cs.bad ? " warnline" : "");
      tm.innerHTML = !cs ? "Type the total CBM of the whole shipment. The difference from the lines' CBM is shared equally over every line."
        : "Lines' CBM <b>" + n3(cs.base) + "</b> → total <b>" + n3(cs.tot) + "</b> · " + (cs.diff === 0 ? "same, nothing to share" : (cs.diff > 0 ? "+" : "−") + n3(Math.abs(cs.diff)) + " shared over " + cs.n + " line" + (cs.n > 1 ? "s" : "") + " (" + (cs.each >= 0 ? "+" : "−") + n3(Math.abs(cs.each)) + " each)") +
          (cs.bad ? "<br>⚠ The total is too small – a line would go below 0 CBM. Type a bigger total or change the lines." : "");
    }
    var tp = A.sum(items, pcsOf);
    var dq = A.sum(items, function (it) { return it.dmg ? Number(it.dmgQty) || 0 : 0; });
    if (box) box.innerHTML = '<div class="kv"><div><span>Lines</span><b>' + items.length + "</b></div><div><span>Total qty</span><b>" + t.qty + (t.loose ? " + " + t.loose + " loose pcs" : "") +
      "</b></div>" + (tp ? "<div><span>Total units</span><b>" + tp + "</b></div>" : "") + "<div><span>Total CBM</span><b>" + n3(t.cbm) + "</b></div>" +
      (dq ? '<div><span>Damaged</span><b class="warnline">' + dq + "</b></div>" : "") + "</div>";
  }

  function submitForm(f) {
    var msg = document.getElementById("wh-msg"), btn = f.querySelector("button[type=submit]");
    var v = {};
    new FormData(f).forEach(function (val, k) { v[k] = String(val).trim(); });
    var items = W.linked && f.getAttribute("data-stkok") ? W.linked : readItems().filter(function (it) { return it.desc || it.qty; });
    if (f.getAttribute("data-stkok")) W.linked = null;
    var bad = [];
    if (!v.date) bad.push("date");
    if (!v.customerId) bad.push("customer");
    if (!items.length) bad.push("at least one line of goods");
    items.forEach(function (it, i) {
      if (!it.desc) bad.push("description on line " + (i + 1));
      if (!(it.qty > 0) && !(it.loose > 0)) bad.push("quantity on line " + (i + 1));
      if (it.dmg && it.dmgRet === true && !(it.dmgQty > 0) && it.qty > 0) it.dmgQty = it.qty; // 8.9.40 damage return: the whole line unless told otherwise
      if (it.dmg && !(it.dmgQty > 0)) bad.push("damaged quantity on line " + (i + 1));
      if (it.dmg && it.dmgQty > it.qty) bad.push("damaged quantity on line " + (i + 1) + " (not more than " + it.qty + ")");
    });
    if (f.getAttribute("data-type") === "in") {
      if (looksPid(v.shelf)) bad.push("the shelf location (" + v.shelf + " is a Pallet ID, not a shelf)");
      var seen = {};
      items.forEach(function (it, i) { cleanPids(it.pid).forEach(function (x) { if (seen[x]) bad.push("a different Pallet ID on line " + (i + 1) + " (" + x + " is already on line " + seen[x] + " – one Pallet ID for one item only)"); else seen[x] = i + 1; }); });
    }
    if (bad.length) { msg.hidden = false; msg.textContent = "Please add: " + bad.join(", ") + "."; return; }
    if (f.getAttribute("data-type") === "in") {
      var noPid = pidMissing(items, f.getAttribute("data-id") ? findMove(f.getAttribute("data-id")) : null);
      if (noPid.length) {
        msg.hidden = false;
        msg.textContent = "Pallet ID missing: " + noPid.map(function (x) { return "line " + x.line + " (" + x.it.desc + (x.need > 1 ? " – " + x.need + " pallets, " + x.have + " ID" + (x.have === 1 ? "" : "s") : "") + ")"; }).join(", ") + ". Scan the sticker, or give new numbers.";
        pidGive(noPid.map(function (x) { return document.querySelector('#wh-items .wh-item[data-key="' + x.it.key + '"]'); }).filter(Boolean));
        return;
      }
    }
    // 8.9.184 charged by job order: asked once, never blocked (a truck must not wait)
    if (window.EZJobs && EZJobs.byJob(v.customerId) && !v.jobId && !Object.keys(((f.getAttribute("data-id") && findMove(f.getAttribute("data-id"))) || {}).lineJobs || {}).length && f.getAttribute("data-jobok") !== v.customerId) {
      if (!window.confirm("Job order missing. This customer is charged by job order.\n\nOK = save without it, the office will add it.\nCancel = go back and choose it.")) { var fj = document.getElementById("f-jobId"); if (fj) fj.scrollIntoView({ block: "center" }); return; }
      f.setAttribute("data-jobok", v.customerId);
    }
    if (W.cbmShare && W.cbmShare.bad) { msg.hidden = false; msg.textContent = "The Total CBM for all lines is too small – a line would go below 0 CBM. Change the total or the lines."; return; }
    if (f.getAttribute("data-type") === "in" && !f.getAttribute("data-pidok")) {
      var allP = []; items.forEach(function (it, i) { cleanPids(it.pid).forEach(function (x) { allP.push([x, i + 1]); }); });
      if (allP.length) {
        btn.disabled = true; btn.textContent = "Checking Pallet IDs…";
        Promise.all(allP.map(function (p) { return pidInNotes(p[0], f.getAttribute("data-id")).then(function (n) { return n ? "Pallet ID " + p[0] + " (line " + p[1] + ") is already used on " + n : ""; }); })).then(function (r) {
          btn.disabled = false; btn.textContent = f.getAttribute("data-id") ? "Save changes" : "Save note";
          r = r.filter(Boolean);
          if (r.length) { msg.hidden = false; msg.textContent = r.join(". ") + ". One Pallet ID is for one item only – change it before saving."; msg.scrollIntoView({ block: "center" }); return; }
          f.setAttribute("data-pidok", "1"); try { submitForm(f); } finally { f.removeAttribute("data-pidok"); }
        });
        return;
      }
    }
    // 8.7.32: items ticked "Has an expiry date (FEFO)" need the date on Goods IN
    if (f.getAttribute("data-type") === "in") {
      var noExp = items.map(function (it, i) { return skuFefo(it) && !(window.EZInv && EZInv.expOk(it.exp)) ? "line " + (i + 1) + " (" + (it.desc || it.sku) + ")" : ""; }).filter(Boolean);
      if (noExp.length) { msg.hidden = false; msg.textContent = "Please type the 📅 expiry date for " + noExp.join(", ") + " – this item is kept by expiry date (FEFO)."; return; }
    }
    // 8.9.224 a code nobody knows would not find the goods in stock
    if (f.getAttribute("data-type") === "out" && itemsOn()) {
      var noCode = items.map(function (it, i) { return it.code && !it.sku && !it.stk ? "line " + (i + 1) + " (" + it.code + ")" : ""; }).filter(Boolean);
      if (noCode.length) { msg.hidden = false; msg.textContent = "This item code is not on the customer's item list: " + noCode.join(", ") + ". Correct it, or clear the code box, or use 📦 Pick from stock."; msg.scrollIntoView({ block: "center" }); return; }
    }
    msg.hidden = true;
    // 8.9.217 item codes: checked against the customer's list as it is now; new goods get a code
    if (f.getAttribute("data-type") === "in" && codeOn() && !f.getAttribute("data-codeok")) {
      var lbl = f.getAttribute("data-id") ? "Save changes" : "Save note";
      btn.disabled = true; btn.textContent = "Checking item codes…";
      resolveCodes(v.customerId, items, f.getAttribute("data-id") ? findMove(f.getAttribute("data-id")) : null).then(function (x) { return x; }, function (x) {
        if (x.stop) throw x;
        return null; // the list can't be read: the goods are saved anyway, the item list stays as it is
      }).then(function (x) {
        W.codes = x;
        btn.disabled = false; btn.textContent = lbl;
        f.setAttribute("data-codeok", "1"); f.setAttribute("data-pidok", "1");
        try { submitForm(f); } finally { f.removeAttribute("data-codeok"); f.removeAttribute("data-pidok"); }
      }).catch(function (x) { btn.disabled = false; btn.textContent = lbl; msg.hidden = false; msg.textContent = x.message; msg.scrollIntoView({ block: "center" }); });
      return;
    }
    var codeInfo = f.getAttribute("data-codeok") ? W.codes : null; W.codes = null;
    if (f.getAttribute("data-type") === "out" && window.EZInv && !f.getAttribute("data-stkok")) {
      btn.disabled = true; btn.textContent = "Checking stock…";
      // 7.16.31 (owner): goods always go out – the stock only fills in details (links lines, sizes / CBM) when it is there; it never blocks the note
      var saveNow = function () { btn.disabled = false; btn.textContent = f.getAttribute("data-id") ? "Save changes" : "Save note"; f.setAttribute("data-stkok", "1"); try { submitForm(f); } finally { f.removeAttribute("data-stkok"); } };
      var joCheck = function () {
        if (!v.jobId || !window.EZJobs || !EZJobs.byJob(v.customerId)) return saveNow();
        var li = items.map(function (it, i) { return (W.linked || [])[i] || it; });
        Promise.all([A.S.db().collection("whmoves").where("customerId", "==", v.customerId).get(), EZInv.fetchTrs(v.customerId)]).then(function (r) {
          return EZJobs.shortText(EZInv.build(r[0].docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }), f.getAttribute("data-id"), r[1]), v.jobId, li);
        }).catch(function () { return ""; }).then(function (t) {
          if (t && !window.confirm("This job order does not have these goods:\n\n" + t + "\n\nIs it the right job order? OK = save anyway.")) { btn.disabled = false; btn.textContent = f.getAttribute("data-id") ? "Save changes" : "Save note"; return; }
          saveNow();
        });
      };
      checkStock(v, items, f.getAttribute("data-id")).then(joCheck, function () { W.linked = null; joCheck(); });
      return;
    }
    var w = whList().filter(function (x) { return x.id === v.warehouse; })[0] || {}, c = findCust(v.customerId) || {};
    var t = totals(items), isInF = f.getAttribute("data-type") === "in", shelf = isInF && v.shelf ? (window.EZInv ? EZInv.locOf(v.shelf) : v.shelf.toUpperCase()) : "";
    var data = {
      date: v.date, time: v.time || "", warehouse: v.warehouse, warehouseName: w.name || "", customerId: v.customerId, customerName: c.name || "",
      jobId: v.jobId || "", jobNo: v.jobId ? ((W.jobs.filter(function (j) { return j.id === v.jobId; })[0] || {}).jobNo || "") : "",
      customerPhone: c.phone || "", vehicleNo: v.vehicleNo, containerNo: v.containerNo, customerRef: v.customerRef,
      items: items.map(function (it) {
        var o = { key: it.key, desc: it.desc, pkg: it.pkg, qty: it.qty || 0, l: it.l || 0, w: it.w || 0, h: it.h || 0, cbm: it.cbm, sqm: it.sqm, dmg: !!it.dmg,
          loc: shelf || (window.EZInv ? EZInv.locOf(it.loc) : String(it.loc || "").trim().toUpperCase()) };
        if (it.stk) o.stk = it.stk;
        var sk = (codeInfo && codeInfo.codes[it.key]) || it.sku || (isInF ? cleanCode(it.code) : "");
        if (sk) o.sku = sk;
        if (window.EZInv && EZInv.expOk(it.exp)) o.exp = it.exp; // 8.7.32 expiry date (FEFO)
        if (!isInF && (it.expRet === true || it.expRet === "1")) o.expRet = true; // 8.9.2 expired goods returned to the customer
        if (isInF) o.rcv = window.EZInv && EZInv.expOk(it.rcv) ? it.rcv : v.date; // 8.7.34 received date per line
        if (window.EZInv && EZInv.expOk(it.mfg)) o.mfg = it.mfg; // 8.9.28 manufacturing date (information only)
        if (isInF) o.pid = cleanPids(it.pid).join(", ");
        if (isInF && it.put && !shelf) { try { o.put = JSON.parse(it.put); } catch (er) {} }
        if (isInF && sk && Number(it.cbmEa) > 0 && !(it.l * it.w * it.h > 0)) o.cbmEa = Number(it.cbmEa); // 8.9.157 CBM each from the item list, so the CBM follows the qty when edited
        if (!isInF && Number(it.cbmStk) > 0) o.cbmStk = Number(it.cbmStk); // 8.9.160 CBM each as received (shared total)
        if (isInF && Number(it.cbmFix) > 0) o.cbmFix = Number(it.cbmFix); // 8.9.229 the line's CBM changed by hand
        if (isInF && it.cbmAdd) o.cbmAdd = it.cbmAdd; // 8.9.150 share of the note's total CBM (already inside cbm)
        if (Number(it.per) > 1) o.per = Number(it.per);
        if (Number(it.per) > 1 && Number(it.loose) > 0) o.loose = Number(it.loose);
        if (it.dmg) { o.dmgQty = it.dmgQty || 0; o.dmgType = it.dmgType || ""; o.dmgNote = it.dmgNote || ""; }
        if (it.dmg && !isInF && it.dmgRet === true) { o.dmgRet = true; if (!o.dmgQty) o.dmgQty = it.qty || 0; } // 8.9.40 damaged goods returned to the customer
        return o;
      }),
      totals: { qty: t.qty, loose: t.loose || 0, cbm: Math.round(t.cbm * 1000) / 1000, sqm: Math.round(t.sqm * 100) / 100, lines: items.length,
        dmgQty: A.sum(items, function (it) { return it.dmg ? it.dmgQty || (it.dmgRet === true && !isInF ? it.qty || 0 : 0) : 0; }) },
      hasDamage: items.some(function (it) { return it.dmg; }),
      dmgReturn: !isInF && items.some(function (it) { return it.dmg && it.dmgRet === true; }),
      notes: v.notes, otherName: v.otherName || v.driverName
    };
    if (isInF) {
      data.cbmTotal = W.cbmShare ? W.cbmShare.tot : 0; // 8.9.150
      data.loc = shelf;
      data.pids = [];
      data.items.forEach(function (it) { cleanPids(it.pid).forEach(function (x) { if (data.pids.indexOf(x) < 0) data.pids.push(x); }); });
    }
    // 8.9.184 job orders set per line: kept when the note is edited, dropped when another job order is chosen for the whole note
    var om = f.getAttribute("data-id") ? findMove(f.getAttribute("data-id")) : null;
    var omL = om ? { no: om.no, items: om.items } : null; // as it was before this save
    if (om && om.lineJobs && Object.keys(om.lineJobs).length) { if (v.jobId) data.lineJobs = {}; else { data.jobId = om.jobId || ""; data.jobNo = om.jobNo || ""; } }
    var schedId = f.getAttribute("data-sched");
    if (schedId) { data.schedId = schedId; data.schedNo = (W.prefill || {}).schedNo || W.draftSchedNo || ""; var gt = !id && window.EZSched && EZSched.temp ? EZSched.temp(schedId) : null; if (gt !== null) data.goodsTemp = gt; }
    // delivered / collected by: our staff member, the customer's person (typed), or nobody
    var sel = v.driverSel || "";
    if (sel.indexOf("u:") === 0) {
      var du = (A.st.users || []).filter(function (u) { return u.uid === sel.slice(2); })[0] || {};
      data.driverType = "staff"; data.driverUid = du.uid || sel.slice(2); data.driverName = du.name || "";
    } else if (sel === "cust" && v.driverName) {
      data.driverType = "customer"; data.driverUid = ""; data.driverName = v.driverName;
    } else {
      data.driverType = ""; data.driverUid = ""; data.driverName = "";
    }
    data.driverLabel = driverLabel(data);
    if (!v.otherName) data.otherName = data.driverName;
    var id = f.getAttribute("data-id");
    if (W.pad && !W.pad.isEmpty()) data.otherSig = W.pad.toDataURL();
    else if (W.keepSig && document.querySelector("#wh-form .sig-img")) data.otherSig = W.keepSig; // signed before the app closed
    else if (!id) {
      // 8.9.220 the driver already signed when the truck was released
      var dv = schedId && window.EZSched && EZSched.driver ? EZSched.driver(schedId) : null;
      data.otherSig = dv ? dv.sig : "";
      if (dv && dv.name) data.otherName = dv.name;
    }
    if (A.st.user.signature && !id) data.staffSig = A.withStamp(A.st.user.signature);
    btn.disabled = true;
    btn.textContent = "Saving…";
    var newIds = [], before = id ? allPhotoIds(findMove(id) || {}) : [];
    // every photo to upload: the note's own, then each damaged line's
    var jobs = W.ph.add.map(function (d) { return { d: d, to: newIds }; });
    data.items.forEach(function (it) {
      var dp = W.dph[it.key] || { keep: [], add: [] };
      it.dmgPhotoIds = it.dmg ? dp.keep.slice() : [];
      if (it.dmg) dp.add.forEach(function (d) { jobs.push({ d: d, to: it.dmgPhotoIds }); });
      var lp = W.lph[it.key] || { keep: [], add: [] };
      it.photoIds = lp.keep.slice();
      lp.add.forEach(function (d) { jobs.push({ d: d, to: it.photoIds }); });
    });
    var up = jobs.reduce(function (chain, j, i) {
      return chain.then(function () {
        btn.textContent = "Uploading photo " + (i + 1) + " of " + jobs.length + "…";
        return A.S.saveWhPhoto(j.d).then(function (pid) { W.photoCache[pid] = j.d; j.to.push(pid); });
      });
    }, lockNote(data, f.getAttribute("data-type"), id ? findMove(id) : null).then(function () { return guardMoves(id, data, f.getAttribute("data-type")); }).then(function () {
      return capNote(id, data, f.getAttribute("data-type")).then(function (oc) { if (oc) data.overCap = oc; });
    }));
    var p = up.then(function () {
      btn.textContent = "Saving…";
      data.photoIds = W.ph.keep.concat(newIds);
      return id ? A.S.updateMove(id, data).then(function () { return { id: id }; }) : A.S.createMove(Object.assign({ type: f.getAttribute("data-type") }, data));
    });
    p.then(function (r) {
      // photos taken off an existing note are removed from storage
      if (id) {
        var after = allPhotoIds(data);
        before.forEach(function (pid) { if (after.indexOf(pid) < 0) A.S.deleteWhPhoto(pid); });
      }
      if (f.getAttribute("data-type") === "in") { regLocs(data.warehouse, data.items); learnItems(data.customerId, codeInfo, data.items, omL, r.no || (omL || {}).no || ""); }
      W.ph = { keep: [], add: [] };
      W.dph = {};
      W.lph = {};
      clearTimeout(draftTimer);
      W.dirty = false;
      dropDraft(f.getAttribute("data-dk"));
      if (schedId && !id) {
        // close the schedule order: link the note and record what really came / went (expected vs actual)
        var so = A.S.db().collection("schedorders").doc(schedId);
        so.get().then(function (snap) {
          var o = snap.exists ? snap.data() : {};
          return so.update({ status: "done", doneAt: Date.now(), doneBy: A.st.user.name || "", moveId: r.id, moveNo: r.no, updatedAt: Date.now(),
            arrivedAt: o.arrivedAt || Date.now(), arrivedBy: o.arrivedBy || A.st.user.name || "",
            actual: { qty: data.totals.qty, cbm: data.totals.cbm, dmgQty: data.totals.dmgQty || 0, lines: data.totals.lines },
            history: (o.history || []).concat([{ what: "Done · " + r.no, by: A.st.user.name || "", at: Date.now() }]) }).then(function () {
            var to = [o.createdByUid, o.leadUid].filter(function (x, i, a) { return x && x !== A.st.user.uid && a.indexOf(x) === i; });
            if (A.ping && to.length) A.ping(to, { title: "✅ Done: " + (o.customerName || "") + " · " + r.no, body: (o.no || "") + " · " + data.totals.qty + " pcs (" + ((o.totals || {}).qty || 0) + " expected)" + (data.totals.dmgQty ? " · ⚠ " + data.totals.dmgQty + " damaged" : ""), href: "#/sched/o/" + schedId });
          });
        }).catch(function (x) { A.toast("Note saved, but the schedule order could not be closed: " + (A.S.friendly(x).message || x.message)); });
        W.prefill = null; W.istk = null; // 8.7.36 item list stock reloads
      }
      A.toast(id ? "Changes saved" : "Saved as " + r.no);
      if (!id) autoWa(Object.assign({ id: r.id, no: r.no, type: f.getAttribute("data-type") }, data));
      location.hash = "#/wh/m/" + r.id;
    }).catch(function (x) {
      btn.disabled = false;
      btn.textContent = id ? "Save changes" : "Save note";
      msg.hidden = false;
      msg.textContent = x.message;
      if (x && x.quiet) msg.scrollIntoView({ block: "center" });
    });
  }

  // ------------------------------------------------------------------ one note

  /** 8.7.16 (owner): the note's goods with their own columns – Location, Pallet ID, Pcs, Qty each, Total qty – nothing mixed into the description. */
  function goodsTableHtml(m, isIn) {
    var items = m.items || [], t = m.totals || {}, ph = linePh(m);
    var anyLP = items.some(function (it) { return it.loc || it.pid; }), anyLoc = items.some(function (it) { return it.loc; }), anyPid = items.some(function (it) { return it.pid; });
    var anyPer = items.some(function (it) { return Number(it.per) > 1; }), anyLoose = items.some(function (it) { return Number(it.loose) > 0; });
    // 8.9.218: item code, MFD and expiry in their own columns, only when the goods have them (same as the PDF)
    var info = A.P.goodsInfo(m, itemsOn()), anyC = itemsOn() || info.some(function (x) { return x.code; }), anyM = info.some(function (x) { return x.mfd; }), anyE = info.some(function (x) { return x.exp; });
    var tot = 0;
    var rows = items.map(function (it, i) {
      var per = Number(it.per) > 1 ? Number(it.per) : 0, tq = per ? pcsOf(it) : (Number(it.qty) || 0); tot += tq;
      return "<tr><td>" + (i + 1) + "</td>" + (ph ? '<td class="wh-lthumb">' + ((it.photoIds || []).length ? '<div class="wh-photos view">' + photoGrid(it.photoIds.slice(0, 1), false) + "</div>" + (it.photoIds.length > 1 ? '<button type="button" class="wh-lmore" data-wa="lph-all" data-id="' + e(m.id) + '" data-i="' + i + '">+' + (it.photoIds.length - 1) + " more</button>" : "") : '<span class="sub" style="margin:0">—</span>') + "</td>" : "") +
        (anyC ? '<td class="wh-gcode"><b>' + e(info[i].code || "—") + "</b></td>" : "") +
        '<td class="wh-gdesc"><b>' + e(info[i].desc) + "</b>" + (it.rcv && it.rcv !== m.date ? '<div class="sub" style="margin:3px 0 0">📥 Received ' + e(A.fmtDate(it.rcv)) + "</div>" : "") + (it.dmgRet ? '<div class="wh-expret">↩ Damaged – returned to customer</div>' : "") + (it.expRet ? '<div class="wh-expret">⛔ Expired – returned to customer</div>' : "") + "</td>" +
        (anyM ? '<td style="white-space:nowrap">' + (info[i].mfd ? e(A.fmtDate(info[i].mfd)) : "—") + "</td>" : "") +
        (anyE ? "<td>" + (info[i].exp ? (it.expRet || !window.EZInv ? e(A.fmtDate(info[i].exp)) : EZInv.expChip(info[i].exp)) : "—") + "</td>" : "") +
        (anyLP ? '<td class="wh-gcode">' + (it.loc ? '<span class="inv-loc">' + e(it.loc) + "</span>" : "") + (it.pid ? String(it.pid).split(/\s*,\s*/).map(function (x) { return '<div class="wh-pidv">🏷️ ' + e(x) + "</div>"; }).join("") : "") + (!it.loc && !it.pid ? "—" : "") + "</td>" : "") +
        "<td>" + e(pkgName(it.pkg)) + (per ? ' <span class="sub" style="display:inline;margin:0">(' + per + " each)</span>" : "") + "</td>" +
        '<td class="r"><b>' + (it.qty || 0) + "</b></td>" +
        (anyLoose ? '<td class="r">' + (Number(it.loose) > 0 ? it.loose : "—") + "</td>" : "") +
        (anyPer ? '<td class="r"><b class="' + (per ? "wh-totq" : "") + '">' + tq + "</b></td>" : "") +
        "<td>" + (it.l || it.w || it.h ? e([it.l || 0, it.w || 0, it.h || 0].join(" × ")) : "—") + '</td><td class="r">' + n3(it.cbm) + '</td><td class="r">' + (it.dmg ? '<b class="warnline">' + (it.dmgQty || 0) + "</b>" : "—") + "</td></tr>";
    }).join("");
    return '<div class="section-title"><h2>Goods</h2></div><div class="card flush table-wrap"><table class="wh-goods"><thead><tr><th>#</th>' + (ph ? "<th>Photo</th>" : "") + (anyC ? "<th>Item code</th>" : "") + "<th>Description</th>" + (anyM ? "<th>MFD</th>" : "") + (anyE ? "<th>Expiry</th>" : "") +
      (anyLP ? "<th>" + (anyLoc && anyPid ? "Location / Pallet ID" : anyLoc ? "Location" : "Pallet ID") + "</th>" : "") + '<th>Package</th><th class="r">Qty</th>' +
      (anyLoose ? '<th class="r">Loose pcs</th>' : "") + (anyPer ? '<th class="r">Units</th>' : "") + '<th>L × W × H cm</th><th class="r">CBM</th><th class="r">Damaged</th></tr></thead><tbody>' + rows +
      '<tr class="tot"><td colspan="' + (1 + (ph ? 1 : 0) + (anyC ? 1 : 0)) + '"></td><td><b>Total · ' + items.length + " line" + (items.length === 1 ? "" : "s") + "</b></td>" + (anyM ? "<td></td>" : "") + (anyE ? "<td></td>" : "") + (anyLP ? "<td></td>" : "") + '<td></td><td class="r"><b>' + (t.qty || 0) + "</b></td>" +
      (anyLoose ? '<td class="r"><b>' + (t.loose || 0) + "</b></td>" : "") + (anyPer ? '<td class="r"><b class="wh-totq">' + tot + "</b></td>" : "") + '<td></td><td class="r"><b>' + n3(t.cbm) + '</b></td><td class="r"><b>' + (t.dmgQty ? t.dmgQty : "—") + "</b></td></tr></tbody></table></div>";
  }
  function viewMove(id) {
    var m = findMove(id);
    if (!m) return back("#/wh", "Warehouse") + '<div class="card empty"><b>' + (W.loaded ? "Note not found" : "Loading…") + "</b>" +
      (W.loaded ? "Notes older than 3 months open from the customer's page." : "") + "</div>";
    var t = m.totals || {}, isIn = m.type === "in";
    var kv = function (k, val) { return "<div><span>" + e(k) + "</span><b>" + e(val || "—") + "</b></div>"; };
    var h = back("#/wh", "Warehouse") + '<div class="spread"><h1>' + e(m.no) + "</h1>" + badge(m) + "</div>" +
      '<p class="sub">' + (isIn ? "Goods received" : "Goods delivered") + " · " + e(A.fmtDate(m.date)) + (m.time ? " " + e(m.time) : "") + " · " + e(m.warehouseName || "") + "</p>" +
      '<div class="btn-row" style="margin-bottom:16px">' +
      (A.canShare() ? '<button class="btn primary" data-wa="pdf-share" data-id="' + e(m.id) + '">Share on WhatsApp</button>' : "") +
      '<button class="btn' + (A.canShare() ? "" : " primary") + '" data-wa="pdf" data-id="' + e(m.id) + '">Download PDF</button>' +
      (window.EZWa && EZWa.can() ? '<button class="btn wa-btn" data-wa="pdf-wa" data-id="' + e(m.id) + '">💬 Send by WhatsApp (EZ)</button>' : "") +
      (canEdit(m) ? '<a class="btn" href="#/wh/edit/' + e(m.id) + '">Edit</a>' : "") +
      (damaged(m).length ? '<button class="btn bad" data-wa="dmg-rep" data-id="' + e(m.id) + '">📄 Damage report</button>' : "") +
      (isIn && window.EZScan ? '<button class="btn" data-wa="labels" data-id="' + e(m.id) + '">🏷️ Pallet labels (QR)</button>' : "") + "</div>" +
      '<div class="card"><div class="kv">' + kv("Customer", m.customerName) + kv("Contact", m.customerPhone) + kv("Warehouse", m.warehouseName) +
      (m.jobNo ? kv("Job order", m.jobNo) : "") + (m.qmNo ? kv("QuickMove no.", m.qmNo) : "") + (typeof m.goodsTemp === "number" ? kv("🌡 Goods temperature", m.goodsTemp + " °C") : "") + kv("Vehicle number", m.vehicleNo) + kv("Container number", m.containerNo) + kv("Customer reference", m.customerRef) +
      kv(isIn ? "Delivered by" : "Collected by", driverLabel(m)) + kv(isIn ? "Received by" : "Issued by", m.createdBy) +
      kv("Total", (t.qty || 0) + " pcs" + ((m.items || []).some(function (it) { return Number(it.per) > 1; }) ? " = " + A.sum(m.items, function (it) { return Number(it.per) > 1 ? pcsOf(it) : Number(it.qty) || 0; }) + " units" : "") + " · " + n3(t.cbm) + " CBM") + "</div></div>" +
      (window.EZJobs ? EZJobs.noteBox(m) : "") +
      (isIn ? noteShelf(m) : "") +
      goodsTableHtml(m, isIn) +
      (damaged(m).length ? '<div class="section-title"><h2>⚠ Damage report</h2></div>' + damaged(m).map(function (it) {
        var ln = (m.items || []).indexOf(it) + 1;
        return '<div class="card stack wh-dmg-card"><div class="spread"><b>Line ' + ln + ": " + e(it.desc) + '</b><span class="status bad">' + (it.dmgQty || 0) + " of " + (it.qty || 0) + " damaged" + (it.dmgRet ? " · ↩ returned" : "") + "</span></div>" +
          '<div class="sub" style="margin:0">' + e(it.dmgType || "") + (it.dmgNote ? " · " + e(it.dmgNote) : "") + "</div>" +
          ((it.dmgPhotoIds || []).length ? '<div class="wh-photos view">' + photoGrid(it.dmgPhotoIds, false) + "</div>" : '<span class="sub" style="margin:0;font-size:12.5px">No damage photos</span>') + "</div>";
      }).join("") : "") +
      (m.notes ? '<div class="section-title"><h2>Notes</h2></div><div class="card" style="white-space:pre-wrap">' + e(m.notes) + "</div>" : "") +
      ((m.photoIds || []).length ? '<div class="section-title"><h2>Photos</h2><span class="sub" style="margin:0">' + m.photoIds.length + '</span></div><div class="card"><div class="wh-photos view">' + photoGrid(m.photoIds, false) + "</div></div>" : "") +
      '<div class="section-title"><h2>Signatures</h2></div><div class="card sig-row">' +
      '<div><div class="eyebrow">' + (isIn ? "Received by" : "Issued by") + " " + e(m.createdBy || "") + "</div>" + (m.staffSig ? '<img class="sig-img" alt="Staff signature" src="' + e(m.staffSig) + '">' : '<span class="sub" style="margin:0">No signature</span>') + "</div>" +
      '<div><div class="eyebrow">' + (isIn ? "Delivered by" : "Received by") + " " + e(m.otherName || "") + "</div>" + (m.otherSig ? '<img class="sig-img" alt="Driver or customer signature" src="' + e(m.otherSig) + '">' : '<span class="sub" style="margin:0">No signature</span>') + "</div></div>" +
      '<p class="sub" style="font-size:12px;margin-top:14px">Made by ' + e(m.createdBy || "") + (m.updatedBy ? " · last changed by " + e(m.updatedBy) : "") + "</p>" +
      (A.isAdmin() ? '<button class="btn bad block" style="margin-top:10px" data-wa="move-del" data-id="' + e(m.id) + '">Delete note</button>' : "");
    return h;
  }

  /** 8.5: the note's goods by shelf: [{loc, q, cbm, pids, lines}] ("" = not on a shelf yet). */
  function shelvesOf(m) {
    var S = {};
    (m.items || []).forEach(function (it, i) {
      var q = EZInv.units(it), c = Number(it.cbm) || 0;
      if (!(q > 0)) return;
      EZInv.parts(it, q).forEach(function (p) {
        var x = S[p.loc] || (S[p.loc] = { loc: p.loc, q: 0, cbm: 0, pids: [], lines: [] });
        x.q += p.q; x.cbm += c * p.q / q; x.pids = x.pids.concat(p.pids);
        x.lines.push({ i: i, desc: it.desc || "", q: p.q, per: it.per });
      });
    });
    return Object.keys(S).map(function (k) { return S[k]; }).sort(function (a, b) { return !a.loc ? 1 : !b.loc ? -1 : a.loc.localeCompare(b.loc); });
  }
  /** What is not on a shelf yet, per line. */
  function leftOf(m) {
    return (m.items || []).map(function (it) {
      var q = EZInv.units(it), put = EZInv.parts(it, q).filter(function (p) { return p.loc; }).reduce(function (a, p) { return a + p.q; }, 0);
      return Math.max(0, Math.round((q - put) * 10000) / 10000);
    });
  }
  /** One clean row per item: big quantity, then the description. */
  function shelfItems(lines) {
    return '<ul class="wh-shelf-items">' + lines.map(function (l) {
      return '<li><b>' + e(EZInv.fq(l.q, l.per)) + '</b><span>' + e(l.desc || "–") + "</span></li>";
    }).join("") + "</ul>";
  }
  function noteShelf(m) {
    var sh = shelvesOf(m), can = canEdit(m) && window.EZScan, none = sh.filter(function (x) { return !x.loc; })[0], on = sh.filter(function (x) { return x.loc; });
    var tot = sh.reduce(function (a, x) { return a + x.cbm; }, 0);
    return '<div class="card stack wh-shelf-card' + (none ? " wait" : "") + '"><div class="spread"><div class="eyebrow">📍 Shelves</div>' +
      (on.length ? '<span class="sub" style="margin:0;font-size:12.5px">' + on.length + (on.length === 1 ? " shelf" : " shelves") + "</span>" : "") + "</div>" +
      (on.length ? '<div class="wh-shelves">' + on.map(function (x) {
        return '<div class="wh-shelf-row"><div class="wh-shelf-head"><a class="wh-shelf-code" href="#/scan/loc/' + encodeURIComponent(m.warehouse || "_") + "/" + encodeURIComponent(x.loc) + '">📍 ' + e(x.loc) + "</a>" +
          '<span class="wh-shelf-cbm' + (x.cbm > (window.EZLocs && EZLocs.capOf ? EZLocs.capOf(m.warehouse, x.loc) : (W.shelfMax || 8)) + 1e-6 ? " over" : "") + '">' + n3(x.cbm) + " CBM</span>" +
          (can ? '<button type="button" class="wh-x" data-wa="shelf-del" data-id="' + e(m.id) + '" data-loc="' + e(x.loc) + '" aria-label="Take off this shelf">×</button>' : "") + "</div>" +
          shelfItems(x.lines) + (x.pids.length ? '<div class="wh-shelf-pids">🏷️ ' + e(x.pids.join(", ")) + "</div>" : "") + "</div>";
      }).join("") + "</div>" : "") +
      (none ? '<div class="banner warn" style="margin:0"><b>' + n3(none.cbm) + " of " + n3(tot) + " CBM not on a shelf yet</b>" + shelfItems(none.lines) + "</div>" : "") +
      (can && none ? '<button class="btn primary block" data-wa="put-away" data-id="' + e(m.id) + '"><i class="qi">' + A.ICON.qr + "</i>📍 Put on shelves – scan the shelf</button>" +
        (window.EZLocs && EZLocs.pick ? '<button class="btn block wh-pick-btn" data-wa="put-pick" data-id="' + e(m.id) + '">🗺️ Choose a shelf from the warehouse</button>' : "") +
        '<p class="sub" style="margin:0;font-size:12.5px">Scan a shelf – or choose one from the warehouse (free shelves in green) – then scan the pallets you put there (or type how many). Repeat for the next shelf.</p>'
: on.length && can ? '<p class="sub" style="margin:0;font-size:12.5px">✓ All on shelves. To move them later to another shelf or warehouse, use <a href="#/mv">⇄ Move goods</a> – the stock follows.</p>' : "") + overCapBox(m) + movedLater(m) + "</div>";
  }
  /** 8.9.15: an emergency approval to go over the CBM limit, kept on the note */
  function overCapBox(m) {
    var o = m.overCap;
    if (!o) return "";
    return '<div class="banner warn" style="margin:0"><b>⚠ Over ' + e(o.max || 8) + " CBM – approved in an emergency</b><div>" + (o.items || []).map(e).join("<br>") +
      '</div><small>By ' + e(o.by || "") + " · " + e(A.fmtDate(A.dateOf ? A.dateOf(o.at) : "")) + " · " + e(o.reason || "") + "</small></div>";
  }
  /** 8.9.10: moves made after this note that took its goods elsewhere – so the note and the stock tell the same story */
  function movedLater(m) {
    if (m.type === "out" || !window.EZInv || !EZInv.trsFor) return "";
    var iks = (m.items || []).map(function (it) { return EZInv.keyOf(it); }), rows = [];
    EZInv.trsFor(m.customerId).forEach(function (t) {
      if (t.fromWh !== m.warehouse || (t.date || "") < (m.date || "")) return;
      (t.lines || []).forEach(function (l) {
        if (iks.indexOf(l.ik) < 0) return;
        var q = (Number(l.qty) || 0) + (Number(l.per) > 1 ? (Number(l.loose) || 0) / l.per : 0);
        rows.push('<a class="wh-moved" href="#/mv/t/' + e(t.id) + '"><b>⇄ ' + e(EZInv.fq(q, l.per)) + "</b> " + e(l.desc || "") + " · " + e(l.fromLoc || "no shelf") + " → <b>" +
          e((t.toWh !== t.fromWh ? (t.toWhName || t.toWh) + " · " : "") + (l.toLoc || "no shelf")) + "</b><small>" + e(t.no || "") + " · " + e(A.fmtDate(t.date)) + "</small></a>");
      });
    });
    return rows.length ? '<div class="wh-moved-box"><div class="eyebrow">⇄ Moved later</div>' + rows.join("") + "</div>" : "";
  }
  /** The Pallet ID of label n of a line: the barcode scanned on the goods, or the app's own P… code. */
  function pidFor(m, line, n) {
    var it = (m.items || [])[line] || {}, own = EZInv.pidList(it.pid);
    return (own.length === 1 ? own[0] : own[n - 1]) || (n ? "P" + String(m.no || "").replace(/^IN-/i, "") + "-" + (line + 1) + "-" + n : "");
  }
  /** 8.9.16: every shelf a Goods IN note uses joins the warehouse's shelf list by itself */
  function regLocs(wh, items) {
    if (!window.EZLocs || !wh) return;
    var l = [];
    (items || []).forEach(function (it) { if (it.loc) l.push(it.loc); (it.put || []).forEach(function (p) { if (p.loc) l.push(p.loc); }); });
    EZLocs.add(wh, l, "auto");
  }
  /** 8.9.129: shelves locked for another customer refuse these goods (EZ Management may put them anyway) */
  function lockNote(data, type, old) {
    if (type !== "in" || !window.EZLocs || !EZLocs.lockGuard) return Promise.resolve();
    var d = Object.assign({}, old || {}, data), locs = function (x) {
      var l = []; if (!x) return l;
      if (x.loc) l.push(String(x.loc).toUpperCase());
      (x.items || []).forEach(function (it) { if (it.loc) l.push(String(it.loc).toUpperCase()); (it.put || []).forEach(function (p) { if (p.loc) l.push(String(p.loc).toUpperCase()); }); });
      return l;
    };
    // only shelves this change adds (goods already there before a lock stay where they are)
    var had = old && old.warehouse === d.warehouse && old.customerId === d.customerId ? locs(old) : [];
    var fresh = locs(d).filter(function (c) { return had.indexOf(c) < 0; });
    // 8.9.240: a code that is no shelf of this warehouse asks first; the right shelf goes into the note before it is saved
    return EZLocs.shelfGuard(d.warehouse, fresh, { cust: d.customerId }).then(function (map) {
      var to = function (c) { return map[EZInv.locOf(c)] || c; };
      if (Object.keys(map).length) {
        if (data.loc) data.loc = to(data.loc);
        (data.items || []).forEach(function (it) { if (it.loc) it.loc = to(it.loc); if (it.put) it.put = it.put.map(function (p) { return Object.assign({}, p, { loc: to(p.loc) }); }); });
      }
      return EZLocs.lockGuard(d.warehouse, fresh.map(to), d.customerId);
    });
  }
  /** 8.9.15: Goods IN / shelf changes – a shelf over the CBM limit needs an emergency approval (resolves the overCap record or null) */
  function capNote(id, data, type) {
    if (type !== "in" || !window.EZInv || !EZInv.capGuard) return Promise.resolve(null);
    var old = id ? findMove(id) : null;
    return EZInv.capGuard({
      moves: function (list) { var l = list.filter(function (m) { return m.id !== id; }); l.push(Object.assign({}, old || {}, data, { id: id || "__new", type: "in" })); return l; },
      what: (old && old.no) || "Goods IN · " + (data.customerName || ""), href: id ? "#/wh/m/" + id : "#/wh"
    });
  }
  /** 8.9.10: refuse a note change that would leave goods already moved (⇄ Move goods) without stock behind them. */
  function guardMoves(id, data, type) {
    if (!window.EZInv || !EZInv.verify) return Promise.resolve();
    var old = id ? findMove(id) : null, cids = [old && old.customerId, data && data.customerId].filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    var edit = function (list) {
      var l = list.filter(function (m) { return m.id !== id; });
      if (data) l.push(Object.assign({}, old || {}, data, { id: id || "__new", type: (old && old.type) || type, no: (old && old.no) || "this note" }));
      return l;
    };
    return Promise.all(cids.map(function (c) { return EZInv.verify(c, { moves: edit, trOnly: true }); })).then(function (r) {
      var ps = [].concat.apply([], r);
      if (!ps.length) return;
      throw new Error("This doesn't match goods already moved: " + ps.slice(0, 3).map(EZInv.problemText).join("; ") +
        ". Fix the note so the goods are there, or cancel that move first (More → Move goods).");
    });
  }
  /** Save the note's lines with their shelves; m.loc only when the whole shipment is on one shelf. */
  function saveShelves(m, items) {
    var tmp = Object.assign({}, m, { items: items, loc: "" }), sh = shelvesOf(tmp), one = sh.length === 1 && sh[0].loc ? sh[0].loc : "";
    if (one) items = items.map(function (it) { var x = Object.assign({}, it, { loc: one }); delete x.put; return x; });
    var upd = { loc: one, items: items };
    return lockNote(upd, m.type, m).then(function () { return guardMoves(m.id, upd); }).then(function () { return capNote(m.id, upd, m.type); }).then(function (oc) {
      if (oc) upd.overCap = oc;
      return A.S.updateMove(m.id, upd);
    }).then(function () { m.loc = upd.loc; m.items = items; if (upd.overCap) m.overCap = upd.overCap; regLocs(m.warehouse, items); A.route(); });
  }
  /** Put goods of a Goods IN note on one shelf: scan the pallets there, or type how many of each line. */
  function putSheet(m, loc) {
    var left = leftOf(m), add = left.map(function () { return 0; }), pids = left.map(function () { return []; });
    var placed = {}; // Pallet IDs already on a shelf
    shelvesOf(m).forEach(function (x) { if (x.loc) x.pids.forEach(function (p) { placed[p] = x.loc; }); });
    var rows = (m.items || []).map(function (it, i) { return { it: it, i: i }; }).filter(function (x) { return left[x.i] > 0; });
    if (!rows.length) {
      // everything is on shelves already: move a whole shelf's goods here
      return A.toast("Everything is on a shelf. Tap × on a shelf to take its goods off first, then put them here.", 6000);
    }
    A.sheet('<div class="eyebrow">📍 Put on shelf</div><h2 class="wh-put-loc">' + e(loc) + '</h2><p class="sub" style="margin-top:0">' + e(m.no || "") + " · " + e(m.customerName || "") + "</p>" +
      '<button type="button" class="btn primary block" data-pu="scan"><i class="qi">' + A.ICON.qr + "</i>Scan the pallets put here</button>" +
      '<div class="stack wh-put-lines" style="margin-top:10px">' + rows.map(function (x) {
        return '<div class="wh-put-line"><div><b>' + e(x.it.desc || "") + '</b><small>' + e(EZInv.fq(left[x.i], x.it.per)) + " " + e(pkgName(x.it.pkg).toLowerCase()) + " not on a shelf" + (Number(x.it.cbm) ? " · " + n3(x.it.cbm * left[x.i] / (EZInv.units(x.it) || 1)) + " CBM" : "") + '</small><small class="wh-put-pids" data-pp="' + x.i + '"></small></div>' +
          '<input type="number" inputmode="numeric" min="0" max="' + left[x.i] + '" step="1" placeholder="0" data-pq="' + x.i + '" aria-label="How many on this shelf"></div>';
      }).join("") + "</div>" +
      '<div class="wh-put-sum" id="wh-put-sum"></div>' +
      '<button type="button" class="btn block" data-pu="all">All that is left → ' + e(loc) + "</button>" +
      '<div class="btn-row" style="margin-top:10px"><button class="btn" data-close>Cancel</button><button class="btn primary" data-pu="save">Save shelf</button></div>', function (box, close) {
      var sum = function () {
        var q = 0, c = 0;
        rows.forEach(function (x) {
          var inp = box.querySelector('[data-pq="' + x.i + '"]'), v = Math.min(Number(inp.value) || 0, left[x.i]);
          add[x.i] = v; q += v; c += (Number(x.it.cbm) || 0) * v / (EZInv.units(x.it) || 1);
          box.querySelector('[data-pp="' + x.i + '"]').textContent = pids[x.i].length ? "🏷️ " + pids[x.i].join(", ") : "";
        });
        box.querySelector("#wh-put-sum").innerHTML = q ? "On " + e(loc) + ": <b>" + q + "</b> · <b>" + n3(c) + " CBM</b>" : "";
      };
      box.addEventListener("input", sum);
      box.querySelector('[data-pu="all"]').onclick = function () { rows.forEach(function (x) { box.querySelector('[data-pq="' + x.i + '"]').value = left[x.i]; }); sum(); };
      box.querySelector('[data-pu="scan"]').onclick = function () {
        window.EZScan.open({ title: "Scan the pallets on " + loc, raw: true, multi: true, onCode: function (c) {
          var t = c.code && c.code.kind === "pid" ? c.code.pid : String(c.text || "").trim().toUpperCase().replace(/\s+/g, " "), line = -1;
          if (c.code && c.code.kind === "l") { if (c.code.note !== m.id) throw new Error("That pallet is on another note."); line = c.code.line; t = pidFor(m, line, c.code.n); }
          else if (c.code && c.code.kind === "pid") { if (c.code.noteNo !== m.no) throw new Error(t + " is on " + c.code.noteNo + ", not " + m.no + "."); line = c.code.line; }
          else (m.items || []).some(function (it, i) { if (EZInv.pidList(it.pid).indexOf(t) >= 0) { line = i; return true; } return false; });
          if (line < 0 || !(m.items || [])[line]) throw new Error(t + " is not on " + m.no + ".");
          if (placed[t]) throw new Error(t + " is already on " + placed[t] + ".");
          if (pids[line].indexOf(t) >= 0) throw new Error(t + " – already scanned.");
          var inp = box.querySelector('[data-pq="' + line + '"]');
          if (!inp) throw new Error("Line " + (line + 1) + " is all on shelves already.");
          if ((Number(inp.value) || 0) + 1 > left[line]) throw new Error("All of line " + (line + 1) + " is counted already.");
          inp.value = (Number(inp.value) || 0) + 1;
          pids[line].push(t);
          sum();
          return "🏷️ " + t + " → " + loc;
        } });
      };
      box.querySelector('[data-pu="save"]').onclick = function () {
        sum();
        if (!add.some(function (q) { return q > 0; })) { A.toast("Scan the pallets or type how many go on " + loc + "."); return; }
        var items = (m.items || []).map(function (it, i) {
          if (!(add[i] > 0)) return it;
          var x = Object.assign({}, it), put = (x.put || []).map(function (p) { return Object.assign({}, p); });
          // goods not on a shelf yet were at it.loc = "" – the line keeps its rest there
          var same = put.filter(function (p) { return EZInv.locOf(p.loc) === loc; })[0];
          if (same) { same.qty = (Number(same.qty) || 0) + add[i]; same.pids = (same.pids || []).concat(pids[i]); }
          else put.push({ loc: loc, qty: add[i], pids: pids[i] });
          x.put = put; x.loc = "";
          return x;
        });
        var btn = box.querySelector('[data-pu="save"]'); btn.disabled = true; btn.textContent = "Saving…";
        saveShelves(m, items).then(function () { close(); A.toast("📍 Saved on " + loc); }, function (x) { btn.disabled = false; btn.textContent = "Save shelf"; A.toast(x.message, 6000); });
      };
      sum();
    });
  }
  /** Take goods off a shelf (they go back to "not on a shelf yet"). */
  function shelfDel(m, loc) {
    if (!confirm("Take the goods off " + loc + "? They show as not on a shelf until you scan a shelf again.")) return;
    var items = (m.items || []).map(function (it) {
      var x = Object.assign({}, it);
      if ((x.put || []).length) {
        var q = EZInv.units(x), rest = EZInv.parts(x, q).filter(function (p) { return p.loc && p.loc !== loc; });
        x.put = rest.map(function (p) { return { loc: p.loc, qty: p.q, pids: p.pids }; });
        x.loc = "";
        if (!x.put.length) delete x.put;
      } else if (EZInv.locOf(x.loc) === loc) x.loc = "";
      return x;
    });
    saveShelves(m, items).then(function () { A.toast("Taken off " + loc); }, function (x) { A.toast(x.message, 6000); });
  }
  /** 8.9.240: a scanned / chosen shelf that is not one of this warehouse asks first, then cb(the right shelf) */
  function okShelf(wh, loc, cust, cb) {
    EZLocs.shelfGuard(wh, [loc], { cust: cust }).then(function (m) { cb(m[loc] || loc); }, function () {});
  }
  /** Location code check for the warehouse of the note / form. */
  function locFor(c, wh) {
    if (c.kind === "raw") c = c.code || {};
    if (c.kind !== "loc") throw new Error("That is not a location code.");
    notShelf(c.loc);
    if (c.wh && wh && c.wh !== wh) throw new Error(c.loc + " is a location at " + whName(c.wh) + ", not " + whName(wh) + ".");
    var no = window.EZLocs && EZLocs.check(wh, c.loc);
    if (no && no.bar) throw new Error(c.loc + " is a product barcode, not a shelf – scan the label on the shelf.");
    return c.loc;
  }
  /** 8.5: a Pallet ID scanned onto a Goods IN line → that line (null when no note has it). */
  function palletByCode(code) {
    code = String(code || "").trim().toUpperCase().replace(/\s+/g, " ");
    if (!code) return Promise.resolve(null);
    return A.S.db().collection("whmoves").where("pids", "array-contains", code).limit(1).get().then(function (q) {
      if (q.empty) return null;
      var d = q.docs[0], m = d.data(); m.id = d.id; W.extra[m.id] = m;
      var line = -1, n = 0;
      (m.items || []).some(function (it, i) { var k = cleanPids(it.pid).indexOf(code); if (k >= 0) { line = i; n = k + 1; return true; } return false; });
      return line < 0 ? null : { kind: "l", note: m.id, line: line, q: 0, n: n, of: 0, pid: code };
    }).then(function (r) { return r || palletByMove(code); });
  }
  /** 8.9.14: a new Pallet ID given while moving goods → where that pallet is now ({kind "b", cust, wh, ik, loc, key, pid}; null = not found) */
  function palletByMove(code) {
    return A.S.db().collection("whtransfers").where("newPids", "array-contains", code).limit(5).get().then(function (q) {
      var d = q.docs.filter(function (d) { return d.data().status !== "cancelled"; })[0];
      if (!d) return null;
      var t = d.data(), ln = (t.lines || []).filter(function (l) { return (l.newPids || []).indexOf(code) >= 0; })[0];
      if (!ln) return null;
      return EZInv.stockCust(t.customerId).then(function (all) {
        var b = EZInv.follow(all, ln.ik, t.toWh || t.fromWh, EZInv.locOf(ln.toLoc), code);
        if (!b) return { kind: "b", cust: t.customerId, wh: t.toWh || t.fromWh, ik: ln.ik, loc: EZInv.locOf(ln.toLoc), key: "", pid: code };
        return { kind: "b", cust: b.cust, wh: b.wh, ik: b.ik, loc: b.loc, key: b.key, pid: code };
      });
    }, function () { return null; });
  }

  // 8.9.40 (owner's paper "Damage Report – Ibiza"): a damage report from a note – summary, damaged items, observations, sign-off, photos
  var OBS = ["All damaged units came from the bottom layer of the pallet, which points to crushing from the weight of the layers above.",
    "The damage was found on arrival, before the goods were stored.", "The outer cartons were crushed / deformed; the products inside were checked.",
    "The shrink wrap was torn; some packs were loose.", "The damaged goods were kept apart and returned to the customer.",
    "Photos of every damaged item are attached."];
  function dmgAuto(m) {
    var d = damaged(m), q = A.sum(d, function (it) { return Number(it.dmgQty) || 0; }), ret = d.some(function (it) { return it.dmgRet; });
    return "Damaged products were found " + (m.type === "in" ? "on the goods received from " : "on the goods prepared for ") + (m.customerName || "the customer") +
      ". A total of " + q + (q === 1 ? " unit" : " units") + " across " + d.length + (d.length === 1 ? " item were" : " items were") + " affected" +
      (ret ? " and returned to the customer" : "") + ". The photos show the damage on each item.";
  }
  function dmgReport(m) {
    var r = m.dmgRep || {}, d = damaged(m), ret = d.some(function (it) { return it.dmgRet; });
    var type = r.type || (ret ? "Damaged goods returned to the customer" : m.type === "in" ? "Damaged goods found on arrival" : "Damaged goods found on pallet");
    A.sheet('<div class="eyebrow">⚠ ' + e(m.no) + " · " + e(m.customerName || "") + '</div><h2 style="margin:0 0 6px">📄 Damage report</h2>' +
      '<p class="sub" style="margin-top:0">' + d.length + " damaged item" + (d.length === 1 ? "" : "s") + " · " + A.sum(d, function (it) { return Number(it.dmgQty) || 0; }) + " units · photos from the note are added</p>" +
      '<div class="stack"><label class="field"><span>Report type</span><input id="dr-type" value="' + e(type) + '"></label>' +
      '<label class="field"><span>1. Summary</span><textarea id="dr-sum" rows="4">' + e(r.summary || dmgAuto(m)) + "</textarea></label>" +
      '<label class="field"><span>Observations (one per line)</span><textarea id="dr-obs" rows="3">' + e(r.obs || "") + "</textarea></label>" +
      '<div class="wh-dpre">' + OBS.map(function (t, i) { return '<button type="button" class="wh-dpre-b" data-obs="' + i + '">+ ' + e(t) + "</button>"; }).join("") + "</div>" +
      '<div class="grid2"><label class="field"><span>Prepared by</span><input id="dr-by" value="' + e(r.by || (A.st.user || {}).name || m.createdBy || "") + '"></label>' +
      '<label class="field"><span>Received by (customer)</span><input id="dr-rcv" value="' + e(r.rcv || (m.type === "out" ? m.otherName || "" : "")) + '"></label></div>' +
      '<div class="btn-row" style="margin-top:6px">' + (A.canShare() ? '<button class="btn primary" id="dr-share">↗ Share PDF</button>' : "") +
      '<button class="btn' + (A.canShare() ? "" : " primary") + '" id="dr-dl">⬇ Download PDF</button></div></div>', function (box, close) {
      box.querySelectorAll("[data-obs]").forEach(function (b) {
        b.addEventListener("click", function () {
          var ta = box.querySelector("#dr-obs"), t = OBS[+b.getAttribute("data-obs")];
          if (ta.value.indexOf(t) < 0) ta.value = (ta.value.trim() ? ta.value.trim() + "\n" : "") + t;
        });
      });
      function go(share) {
        var rep = { type: box.querySelector("#dr-type").value.trim(), summary: box.querySelector("#dr-sum").value.trim(), obs: box.querySelector("#dr-obs").value.trim(),
          by: box.querySelector("#dr-by").value.trim(), rcv: box.querySelector("#dr-rcv").value.trim(), at: Date.now() };
        if (canEdit(m)) { m.dmgRep = rep; A.S.updateMove(m.id, { dmgRep: rep }).catch(function () {}); }
        A.toast("Preparing the damage report…");
        // 8.9.41 (owner: "this format" = Photo for each item): up to 3 photos of each damaged item sit beside it in the table; more photos + the common ones follow on pages
        var list = [];
        d.forEach(function (it, k) {
          (it.dmgPhotoIds || []).concat(it.photoIds || []).forEach(function (id, j) {
            list.push(j < 3 ? { id: id, item: k } : { id: id, caption: "Item " + (k + 1) + ": " + (it.desc || "") + " – " + (it.dmgQty || 0) + " damaged" + (it.dmgType ? " (" + it.dmgType + ")" : "") });
          });
        });
        (m.photoIds || []).forEach(function (id) { list.push({ id: id, caption: "" }); });
        Promise.all(list.map(function (x) { return photo(x.id); })).then(function (data) {
          var photos = [], itemPh = d.map(function () { return []; });
          data.forEach(function (p, i) { if (!p) return; if (list[i].item !== undefined) itemPh[list[i].item].push(p); else photos.push({ img: p, caption: list[i].caption }); });
          var doc = A.P.buildDamageReport(m, rep, A.C, photos, itemPh), blob = doc.output("blob"),
            name = "Damage Report " + (m.customerName || "") + " " + (m.date || "") + ".pdf";
          if (share) A.shareFile(blob, name, "Damage report · " + (m.customerName || "") + " · " + m.no); else A.saveFile(blob, name);
          close();
        }).catch(function (x) { A.toast("Couldn't make the PDF: " + x.message); });
      }
      var sb = box.querySelector("#dr-share");
      if (sb) sb.addEventListener("click", function () { go(true); });
      box.querySelector("#dr-dl").addEventListener("click", function () { go(false); });
    });
  }

  /** 8.9.211 op = what this copy shows (EZInv.repOpts; none = everything, as before). Only the PDF, the saved note never changes; damage is always shown */
  function pdfOf(m, op) {
    if (op) m = Object.assign({}, m, { noCbm: op.vol !== "cbm" && op.vol !== "both", showSqm: op.vol === "sqm" || op.vol === "both", noCode: !op.codes.sku, photoIds: op.photos ? m.photoIds : [],
      items: (m.items || []).map(function (it) { return Object.assign({}, it, op.codes.sku ? {} : { sku: "" }, op.codes.pid ? {} : { pid: "" }, op.loc ? {} : { loc: "" }, op.photos ? {} : { photoIds: [] }); }) });
    // damage photos first (with the line they prove), then the note's other photos
    var list = [];
    (m.items || []).forEach(function (it, i) {
      if (it.dmg) (it.dmgPhotoIds || []).forEach(function (id) { list.push({ id: id, caption: "DAMAGE – line " + (i + 1) + ": " + (it.desc || "") + " (" + (it.dmgQty || 0) + " " + (it.dmgType || "") + ")" }); });
    });
    (m.photoIds || []).forEach(function (id) { list.push({ id: id, caption: "" }); });
    // 8.7.8: each line's own photos go beside that line (section "Goods with photos")
    // Standard format (App settings): item photos go to the photo pages with their line as the caption
    (m.items || []).forEach(function (it, i) { (it.photoIds || []).forEach(function (id) { list.push(linePhotosOn() ? { id: id, line: i } : { id: id, caption: "Line " + (i + 1) + ": " + (it.desc || ""), item: true }); }); });
    return Promise.all(list.map(function (x) { return photo(x.id); })).then(function (data) {
      var photos = [], lines = {};
      data.forEach(function (d, i) {
        if (!d) return;
        if (list[i].line !== undefined) (lines[list[i].line] = lines[list[i].line] || []).push(d);
        else photos.push({ img: d, caption: list[i].caption, item: !!list[i].item });
      });
      return A.P.buildWhNote(m, A.C, photos, lines);
    });
  }

  // ------------------------------------------------------------------ customers

  function viewCustomers() {
    var q = W.cq.toLowerCase();
    var list = W.customers.slice().sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); }).filter(function (c) {
      return !q || [c.name, c.contact, c.phone, c.email].join(" ").toLowerCase().indexOf(q) >= 0;
    });
    var counts = {};
    W.moves.forEach(function (m) { counts[m.customerId] = (counts[m.customerId] || 0) + 1; });
    return back("#/wh", "Warehouse") + '<div class="spread"><h1>Customers</h1><button class="btn small primary" data-wa="cust-new">+ New customer</button></div>' +
      '<p class="sub">Everyone whose goods you keep. Tap a customer for their details and all their IN / OUT notes.</p>' +
      '<input type="search" class="wh-search" data-wa-input="cq" placeholder="Search name, contact, phone…" value="' + e(W.cq) + '">' +
      (list.length ? '<div class="card flush list">' + list.map(function (c) {
        return '<a class="item" href="#/wh/customer/' + e(c.id) + '"><span class="avatar">' + e(A.initials(c.name)) + '</span><div class="main"><b>' + e(c.name) +
          (c.active === false ? " (inactive)" : "") + "</b><span>" + e([c.contact, c.phone].filter(Boolean).join(" · ") || "No contact details") + "</span></div>" +
          '<div class="side"><span class="sub" style="margin:0;font-size:12px">' + (counts[c.id] || 0) + " notes (3 months)</span></div></a>";
      }).join("") + "</div>" : '<div class="card empty"><b>' + (W.customers.length ? "No matching customers" : "No customers yet") + "</b>Tap + New customer to add one.</div>");
  }

  function viewCustomer(id) {
    var c = findCust(id);
    if (!c) return back("#/wh/customers", "Customers") + '<div class="card empty"><b>' + (W.loaded ? "Customer not found" : "Loading…") + "</b></div>";
    var hist = W.history[id];
    if (!hist) {
      W.history[id] = "loading";
      A.S.customerMoves(id).then(function (list) {
        W.history[id] = list;
        list.forEach(function (m) { W.extra[m.id] = m; });
        A.refresh();
      }).catch(function (x) { W.history[id] = { err: x.message }; A.refresh(); });
    }
    var list = Array.isArray(hist) ? hist.slice().sort(function (a, b) { return (b.date + (b.time || "")).localeCompare(a.date + (a.time || "")); }) : [];
    var ins = list.filter(function (m) { return m.type === "in"; }), outs = list.filter(function (m) { return m.type === "out"; });
    var cb = function (l) { return A.sum(l, function (m) { return (m.totals || {}).cbm || 0; }); };
    var kv = function (k, val) { return "<div><span>" + e(k) + "</span><b>" + e(val || "—") + "</b></div>"; };
    return back("#/wh/customers", "Customers") + '<div class="spread"><h1>' + e(c.name) + '</h1><button class="btn small" data-wa="cust-edit" data-id="' + e(c.id) + '">Edit</button></div>' +
      '<div class="card"><div class="kv">' + kv("Contact person", c.contact) + kv("Phone", c.phone) + kv("Email", c.email) + kv("Address", c.address) +
      kv("CR / Civil ID", c.crNo) + kv("Status", c.active === false ? "Inactive" : "Active") +
      kv("WhatsApp", c.waAuto ? "✅ Notes sent automatically to " + (c.waPhone || c.phone || "") : (c.waPhone || "") + (c.waPhone ? " · " : "") + "Not automatic") + "</div>" +
      (c.notes ? '<p class="sub" style="margin:12px 0 0;white-space:pre-wrap">' + e(c.notes) + "</p>" : "") + "</div>" +
      '<div class="btn-row" style="margin:14px 0"><a class="btn primary" href="#/wh/new/in/' + e(c.id) + '">+ Goods IN</a><a class="btn primary" href="#/wh/new/out/' + e(c.id) + '">+ Goods OUT</a>' +
      '<a class="btn" href="#/wh/reports/' + A.lastMonths(1)[0] + "/" + e(c.id) + '">Monthly report</a>' +
      (itemsOn() ? '<a class="btn" href="#/wh/items/' + e(c.id) + '">📋 Item codes list · ' + (W.itemsUp ? custItems(c.id, true).length + " codes" : "…") + "</a>" : "") +
      (window.EZCharges && window.EZCharges.canSee() ? '<a class="btn" href="#/charges/c/' + e(c.id) + '">💰 Storage charges</a>' : "") +
      (window.EZWa && EZWa.can() ? '<button class="btn wa-btn" data-wa="stock-wa" data-id="' + e(c.id) + '">💬 Send stock report (WhatsApp)</button>' : "") + "</div>" +
      custStock(c) +
      (window.EZCustOrders ? EZCustOrders.card(c) : "") +
      '<div class="kpis">' + A.kpi("Goods IN", ins.length, "notes", n3(cb(ins)) + " CBM") + A.kpi("Goods OUT", outs.length, "notes", n3(cb(outs)) + " CBM") + "</div>" +
      (Array.isArray(hist) ? custReportCard(c, hist) : "") +
      '<div class="section-title"><h2>All notes</h2></div>' +
      (hist === "loading" || !hist ? '<div class="card empty"><b>Loading…</b></div>' : hist.err ? '<div class="banner bad">' + e(hist.err) + "</div>" :
        list.length ? '<div class="card flush list">' + list.map(moveRow).join("") + "</div>" : '<div class="card empty"><b>No notes yet</b></div>');
  }

  // ------------------------------------------------------------------ 8.9.11 the customer's goods now: warehouse → shelf → item, since when, moves
  function custStock(c) {
    if (!window.EZInv || !EZInv.stockCust || !(A.canMove && A.canMove())) return "";
    var k = W.cstk;
    if (!k || k.cid !== c.id || (Date.now() - k.at > 30000 && !k.loading)) {
      W.cstk = k = { cid: c.id, at: Date.now(), loading: true, list: k && k.cid === c.id ? k.list : null };
      EZInv.stockCust(c.id).then(function (l) { if (W.cstk === k) { k.list = l; k.loading = false; A.refresh(); } }, function (x) { if (W.cstk === k) { k.loading = false; k.err = x.message; A.refresh(); } });
    }
    var h = '<div class="section-title"><h2>📦 Goods in store now</h2>' + (k.list ? '<span class="sub" style="margin:0">as of ' + e(A.fmtDate(A.today())) + "</span>" : "") + "</div>";
    if (!k.list) return h + '<div class="card empty"><b>' + (k.err ? e(k.err) : "Working out the stock…") + "</b></div>";
    var list = k.list.filter(function (b) { return Math.abs(b.qty) > 1e-9; }), d = EZInv.whRepData(list, c.id);
    var mv = (EZInv.trsFor ? EZInv.trsFor(c.id) : []).slice().sort(function (a, b) { return (b.date + (b.time || "")).localeCompare(a.date + (a.time || "")); });
    if (!list.length) h += '<div class="card empty"><b>No goods in store now</b>Everything received has gone out.</div>';
    else {
      var shelves = 0; d.whs.forEach(function (w) { shelves += w.shelves; });
      h += '<div class="cs-hero"><div><small>In store</small><b>' + n3(d.tot.cbm) + '<i> CBM</i></b></div><div><small>Quantity</small><b>' + EZInv.fq(d.tot.qty) + "</b></div>" +
        "<div><small>Warehouses</small><b>" + d.whs.length + "</b></div><div><small>Shelves</small><b>" + shelves + "</b></div></div>";
      h += d.whs.map(function (w) {
        var byShelf = [];
        w.custs.forEach(function (cc) { cc.list.forEach(function (b) { var g = byShelf.filter(function (x) { return x.loc === b.loc; })[0]; if (!g) byShelf.push(g = { loc: b.loc, list: [], cbm: 0 }); g.list.push(b); g.cbm += b.cbm; }); });
        return '<div class="card cs-wh"><div class="cs-wh-h"><b>🏢 ' + e(w.name) + "</b><span>" + EZInv.fq(w.qty) + " · <b>" + n3(w.cbm) + " CBM</b></span></div>" +
          byShelf.map(function (g) {
            return '<div class="cs-shelf"><a class="cs-loc" href="#/scan/loc/' + encodeURIComponent(w.id) + "/" + encodeURIComponent(g.loc || "") + '">📍 ' + e(g.loc || "Not on a shelf") + '</a>' + (g.list.length > 1 ? '<span class="cs-sc">' + g.list.length + " items · " + n3(g.cbm) + " CBM</span>" : "") +
              g.list.map(function (b) {
                // 8.9.33 (owner: "clear, not too much downward, easy to read"): one line name + CBM, one row of chips, one short move line
                var lm = EZInv.lastMove(b), age = EZInv.ageDays(b.first);
                var sd = function (d) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || ""); return m ? Number(m[3]) + " " + "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[Number(m[2]) - 1] + (m[1] !== A.today().slice(0, 4) ? " " + m[1] : "") : A.fmtDate(d); };
                return '<a class="cs-item" href="#/inv/i/' + encodeURIComponent(b.key) + '"><span class="cs-q' + (b.qty < 0 ? " neg" : "") + '">' + e(EZInv.fq(b.qty, b.per)) + '</span><span class="cs-d">' +
                  '<span class="cs-l1"><b>' + e(b.desc || "") + "</b> <small>" + e(pkgName(b.pkg)) + '</small><em>' + n3(b.cbm) + " CBM</em></span>" +
                  '<span class="cs-chips">' + (b.exp ? EZInv.expChip(b.exp) : "") + '<span class="cs-c">📥 In ' + e(sd(b.first)) + " · " + (age === 0 ? "today" : age + (age === 1 ? " day" : " days")) + "</span>" +
                  ((b.pids || []).length ? '<span class="cs-c">🏷️ ' + e(b.pids.join(", ")) + "</span>" : "") + "</span>" +
                  (lm ? '<span class="cs-mv">⇄ <b>' + e(lm.from || "") + "</b> → here · " + e(sd(lm.date)) + ' <i>' + e(lm.no || "") + "</i></span>" : "") + "</span></a>";
              }).join("") + "</div>";
          }).join("") + "</div>";
      }).join("");
    }
    h += '<div class="btn-row" style="margin:4px 0 12px">' + (list.length && window.EZMove && EZMove.canSee() ? '<a class="btn mvx-btn" href="#/mv/new/loc/_/_/' + e(c.id) + '">⇄ Move goods</a>' : "") +
      (list.length ? '<button class="btn" data-wa="cs-pdf" data-id="' + e(c.id) + '">📄 Stock PDF</button>' + (A.canShare() ? '<button class="btn wa" data-wa="cs-pdf" data-share="1" data-id="' + e(c.id) + '">Share PDF</button>' : "") +
        '<button class="btn" data-wa="cs-xls" data-id="' + e(c.id) + '">⬇ Excel</button>' : "") + "</div>";
    if (mv.length) h += '<div class="card stack"><b>⇄ Moves of ' + e(c.name) + "’s goods</b>" + mv.slice(0, 10).map(function (t) {
      return '<a class="wh-moved" href="#/mv/t/' + e(t.id) + '">' + e(EZInv.mvText(t)) + (t.status === "cancelled" ? " · cancelled" : "") + "<small>" + e(t.no || "") + " · " + e(A.fmtDate(t.date)) + " " + e(t.time || "") + " · " + e(t.createdByName || "") + "</small></a>";
    }).join("") + (mv.length > 10 ? '<a class="link" href="#/mv">All moves →</a>' : "") + "</div>";
    return h;
  }
  // 8.9.92 company WhatsApp: a new note goes to the customer by itself (customer ticked "send automatically"); the server checks and sends once
  function autoWa(m) {
    var c = findCust(m.customerId);
    if (!c || !c.waAuto || !A.S.callFn) return;
    // 8.10 a customer order's note is not final yet (cross-check + approval): it is not sent by itself
    if (m.schedId && !m.schedOk) {
      A.S.db().collection("schedorders").doc(m.schedId).get().then(function (s) { if (!(s.exists && (s.data().custOrderId || s.data().flow))) autoWa(Object.assign({ schedOk: true }, m)); }, function () {});
      return;
    }
    pdfOf(m).then(function (doc) { return blobB64(doc.output("blob")); }).then(function (b64) {
      return A.S.callFn("whatsapp", { op: "note", noteId: m.id, b64: b64, fileName: m.no + " " + (m.customerName || "") + ".pdf" });
    }).then(function (r) {
      if (r && r.ok) A.toast("💬 " + m.no + " sent to " + (m.customerName || "the customer") + " on WhatsApp");
      else if (r && r.error) A.toast("WhatsApp: " + m.no + " not sent – " + r.error);
    }).catch(function (x) { if (!x.noServer) A.toast("WhatsApp: " + m.no + " not sent – " + (x.message || "")); });
  }
  /** 8.9.219 a schedule job is signed: now its note is final and may go to the customer by itself */
  function autoSend(id) {
    A = window.EZApp;
    if (id) A.S.db().collection("whmoves").doc(id).get().then(function (s) { if (s.exists) autoWa(Object.assign({ schedOk: true }, s.data(), { id: id })); }, function () {});
  }
  function blobB64(blob) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(",")[1] || ""); }; r.onerror = rej; r.readAsDataURL(blob); }); }
  function stockBlob(cid, op) {
    var c = findCust(cid) || {};
    return EZInv.stockCust(cid).then(function (l) {
      var list = l.filter(function (b) { return Math.abs(b.qty) > 1e-9; }), d = EZInv.whRepData(list, cid);
      var o = { title: "CUSTOMER STOCK", filter: "Customer: " + (c.name || ""), today: A.today(), by: (A.st.user || {}).name || "", pkgName: pkgName, whName: function (id) { return (A.tcfg().warehouses || []).filter(function (w) { return w.id === id; }).map(function (w) { return w.name; })[0] || id; },
        fq: EZInv.fq, lastMove: EZInv.lastMove, ageDays: EZInv.ageDays, mvText: EZInv.mvText, vol: op && op.vol, codes: op && op.codes, customer: c.name ? c : null };
      return A.P.buildWhStock(d, A.C, o).output("blob");
    });
  }
  function custStockFile(cid, kind, share, op) {
    var c = findCust(cid), k = W.cstk;
    if (!c || !k || !k.list) return;
    var list = k.list.filter(function (b) { return Math.abs(b.qty) > 1e-9; }), d = EZInv.whRepData(list, cid), base = c.name + " – stock " + A.today();
    if (kind === "pdf") {
      try {
        var o = { title: "CUSTOMER STOCK", filter: "Customer: " + c.name, today: A.today(), by: (A.st.user || {}).name || "", pkgName: pkgName, whName: function (id) { return (A.tcfg().warehouses || []).filter(function (w) { return w.id === id; }).map(function (w) { return w.name; })[0] || id; },
          fq: EZInv.fq, lastMove: EZInv.lastMove, ageDays: EZInv.ageDays, mvText: EZInv.mvText, vol: op && op.vol, codes: op && op.codes, customer: c };
        var blob = A.P.buildWhStock(d, A.C, o).output("blob");
        if (share) A.shareFile(blob, base + ".pdf", base); else A.saveFile(blob, base + ".pdf");
      } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
      return;
    }
    var rows = [["Warehouse", "Shelf", "Item code", "Item", "Package", "Pallet IDs", "Qty", "CBM", "SQM", "Received", "Days in store", "Expiry", "Last move", "Moved from"]];
    d.whs.forEach(function (w) { w.custs.forEach(function (cc) { cc.list.forEach(function (b) { var lm = EZInv.lastMove(b); rows.push([w.name, b.loc || "", b.sku || "", b.desc, pkgName(b.pkg), (b.pids || []).join(", "), EZInv.fq(b.qty, b.per), Math.round(b.cbm * 1000) / 1000, EZInv.sqmB(b), b.first, EZInv.ageDays(b.first), b.exp || "", lm ? lm.date : "", lm ? lm.from || "" : ""]); }); }); });
    var mvs = [["Date", "Time", "No", "From warehouse", "To warehouse", "Item", "From shelf", "To shelf", "Qty", "CBM", "By", "Status"]];
    (EZInv.trsFor ? EZInv.trsFor(cid) : []).forEach(function (t) { (t.lines || []).forEach(function (l) { mvs.push([t.date, t.time || "", t.no || "", t.fromWhName || "", t.toWhName || "", l.desc || "", l.fromLoc || "", l.toLoc || "", EZInv.fq(EZInv.units(l), l.per), l.cbm, t.createdByName || "", t.status || ""]); }); });
    var xb = window.EZBackup.xlsx([{ name: "Goods now", rows: EZInv.pickCols(rows, op) }, { name: "Moves", rows: EZInv.pickCols(mvs, op) }]);
    if (share) A.shareFile(xb, base + ".xlsx", base); else A.saveFile(xb, base + ".xlsx");
  }

  // ------------------------------------------------------------------ 7.12 customer movement report (any period, PDF / share / Excel)

  var CR_PERIODS = [["month", "This month"], ["last", "Last month"], ["3m", "Last 3 months"], ["year", "This year"], ["all", "All time"], ["custom", "Choose dates"]];
  function addMonthsW(mk, n) { var y = Number(mk.slice(0, 4)), m = Number(mk.slice(5, 7)) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + "-" + ("0" + (m + 1)).slice(-2); }
  function lastDay(mk) { return mk + "-" + ("0" + new Date(Number(mk.slice(0, 4)), Number(mk.slice(5, 7)), 0).getDate()).slice(-2); }
  function crRange(hist) {
    var p = W.crep.period, mk = A.monthOf(A.today());
    if (p === "last") { var lm = addMonthsW(mk, -1); return { from: lm + "-01", to: lastDay(lm), label: A.monthLabel(lm) }; }
    if (p === "3m") { var f3 = addMonthsW(mk, -2); return { from: f3 + "-01", to: A.today(), label: A.monthLabel(f3) + " – " + A.fmtDate(A.today()) }; }
    if (p === "year") return { from: mk.slice(0, 4) + "-01-01", to: A.today(), label: "Year " + mk.slice(0, 4) + " (to " + A.fmtDate(A.today()) + ")" };
    if (p === "all") { var first = hist.map(function (m) { return m.date; }).filter(Boolean).sort()[0] || A.today(); return { from: first, to: A.today(), label: "All time (" + A.fmtDate(first) + " – " + A.fmtDate(A.today()) + ")" }; }
    if (p === "custom" && W.crep.from && W.crep.to) { var a = W.crep.from <= W.crep.to ? W.crep.from : W.crep.to, b = W.crep.from <= W.crep.to ? W.crep.to : W.crep.from; return { from: a, to: b, label: A.fmtDate(a) + " – " + A.fmtDate(b) }; }
    return { from: mk + "-01", to: lastDay(mk), label: A.monthLabel(mk) };
  }
  /** opening balance (before the period), the period's notes in date order with running balance, and totals */
  function crData(c, hist) {
    var r = crRange(hist), sorted = hist.slice().sort(function (a, b) { return (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")) || (a.no || "").localeCompare(b.no || ""); });
    var t = function (m) { return m.totals || {}; }, sg = function (m) { return m.type === "out" ? -1 : 1; };
    var op = { qty: 0, cbm: 0 };
    sorted.forEach(function (m) { if (m.date < r.from) { op.qty += sg(m) * (t(m).qty || 0); op.cbm += sg(m) * (t(m).cbm || 0); } });
    var bq = op.qty, bc = op.cbm, tot = { inN: 0, outN: 0, inQ: 0, outQ: 0, inC: 0, outC: 0, dmg: 0 };
    var rows = sorted.filter(function (m) { return m.date >= r.from && m.date <= r.to; }).map(function (m) {
      var q = t(m).qty || 0, cc = t(m).cbm || 0;
      bq += sg(m) * q; bc += sg(m) * cc;
      if (m.type === "out") { tot.outN++; tot.outQ += q; tot.outC += cc; } else { tot.inN++; tot.inQ += q; tot.inC += cc; }
      tot.dmg += t(m).dmgQty || 0;
      return { m: m, bq: bq, bc: bc };
    });
    return { c: c, range: r, open: op, rows: rows, tot: tot, close: { qty: bq, cbm: bc } };
  }
  function custReportCard(c, hist) {
    if (!W.crep || W.crep.cid !== c.id) W.crep = { cid: c.id, period: "month", from: "", to: "" };
    var d = crData(c, hist), T = d.tot;
    return '<div class="section-title"><h2>Customer report</h2><span class="sub" style="margin:0">' + e(d.range.label) + "</span></div>" +
      '<div class="card stack wh-crep"><div class="chips">' + CR_PERIODS.map(function (p) { return '<button class="chip' + (W.crep.period === p[0] ? " on" : "") + '" data-wa="cr-p" data-v="' + p[0] + '">' + e(p[1]) + "</button>"; }).join("") + "</div>" +
      (W.crep.period === "custom" ? '<div class="grid2"><div class="field"><label>From</label><input type="date" data-wa-cr="from" value="' + e(W.crep.from) + '"></div><div class="field"><label>To</label><input type="date" data-wa-cr="to" value="' + e(W.crep.to) + '"></div></div>' : "") +
      '<div class="kpis">' + A.kpi("Opening", n3(d.open.cbm), "CBM", Math.round(d.open.qty) + " pcs") +
      tint(A.kpi("IN", n3(T.inC), "CBM", T.inN + " notes · " + T.inQ + " pcs"), "in") + tint(A.kpi("OUT", n3(T.outC), "CBM", T.outN + " notes · " + T.outQ + " pcs"), "out") +
      A.kpi("Closing", n3(d.close.cbm), "CBM", Math.round(d.close.qty) + " pcs") + "</div>" +
      (T.dmg ? '<p class="warnline" style="margin:0">⚠ ' + T.dmg + " pcs recorded as damaged in this period</p>" : "") +
      '<div class="btn-row">' + (A.canShare() ? '<button class="btn good" data-wa="cr-share" data-id="' + e(c.id) + '">' + (A.ICON.whatsapp || "") + "Share report</button>" : "") +
      '<button class="btn primary" data-wa="cr-pdf" data-id="' + e(c.id) + '">⬇ Download PDF</button><button class="btn" data-wa="cr-xlsx" data-id="' + e(c.id) + '">Excel</button></div>' +
      (!d.rows.length ? '<p class="sub" style="margin:0">No IN / OUT notes in this period – the report shows the balance only.</p>' : "") + "</div>";
  }
  function custReport(cid, kind) {
    var c = findCust(cid), hist = W.history[cid];
    if (!c || !Array.isArray(hist)) return;
    var d = crData(c, hist), fn = "Customer report " + c.name + " " + d.range.from + " to " + d.range.to;
    if (kind === "xlsx") {
      var rows = [["Date", "Time", "Note No", "IN/OUT", "Warehouse", "Job order", "Vehicle", "Container", "Customer ref", "Pcs IN", "Pcs OUT", "CBM IN", "CBM OUT", "Balance pcs", "Balance CBM", "Damaged pcs"]];
      rows.push(["Opening balance", "", "", "", "", "", "", "", "", "", "", "", "", Math.round(d.open.qty), Math.round(d.open.cbm * 1000) / 1000, ""]);
      d.rows.forEach(function (x) { var m = x.m, t = m.totals || {};
        rows.push([m.date, m.time || "", m.no || "", m.type === "out" ? "OUT" : "IN", m.warehouseName || "", m.jobNo || "", m.vehicleNo || "", m.containerNo || "", m.customerRef || "",
          m.type === "out" ? "" : t.qty || 0, m.type === "out" ? t.qty || 0 : "", m.type === "out" ? "" : t.cbm || 0, m.type === "out" ? t.cbm || 0 : "", Math.round(x.bq), Math.round(x.bc * 1000) / 1000, t.dmgQty || ""]); });
      rows.push(["Closing balance", "", "", "", "", "", "", "", "", d.tot.inQ, d.tot.outQ, Math.round(d.tot.inC * 1000) / 1000, Math.round(d.tot.outC * 1000) / 1000, Math.round(d.close.qty), Math.round(d.close.cbm * 1000) / 1000, d.tot.dmg || ""]);
      var lines = [["Date", "Note No", "IN/OUT", "Description", "Package", "Qty", "L cm", "W cm", "H cm", "CBM", "Damaged"]];
      d.rows.forEach(function (x) { (x.m.items || []).forEach(function (it) { lines.push([x.m.date, x.m.no || "", x.m.type === "out" ? "OUT" : "IN", it.desc || "", pkgName(it.pkg), it.qty || 0, it.l || "", it.w || "", it.h || "", it.cbm || 0, it.dmg ? it.dmgQty || 0 : ""]); }); });
      if (window.EZBackup) A.saveFile(window.EZBackup.xlsx([{ name: "Movements", rows: rows }, { name: "Goods lines", rows: lines }]), fn + ".xlsx");
      return;
    }
    try {
      var blob = A.P.buildWhCustomer(d, A.C, { by: (A.st.user || {}).name || "", pkgName: pkgName, today: A.today() }).output("blob");
      if (kind === "share") A.shareFile(blob, fn + ".pdf", c.name + " · " + d.range.label); else A.saveFile(blob, fn + ".pdf");
    } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
  }

  /** Add / edit customer in a sheet. onSaved(id) after saving. */
  // ------------------------------------------------------------------ 8.7.19 item list (SKU) per customer – demo
  // EZ Management: "try this as a demo before going final". App settings → Item list: off | owner (main EZ Management account only) | all.
  // whitems/{id} {customerId, code, name, pkg, per, l, w, h, note, active, at, by, byUid}. A goods line picked from the list
  // carries sku = code; stock is then kept per customer + item code (EZInv.keyOf), whatever the description says.
  function itemsOn() { return W.itemsMode === "all" || (W.itemsMode === "office" && (!!(A.isOffice && A.isOffice()) || (W.itemsTl && (A.st.user || {}).tl === true))) || (W.itemsMode === "owner" && !!(A.isMainOwner && A.isMainOwner())); }
  function watchItems() {
    if (itemsOn()) {
      if (W.itemsUnsub) return;
      W.itemsUnsub = A.S.db().collection("whitems").onSnapshot(function (q) {
        W.items = q.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); W.itemsUp = true;
        W.itemsErr = ""; A.refresh(); skuRefresh();
      }, function (x) { W.items = []; W.itemsErr = x.message; A.refresh(); });
    } else if (W.itemsUnsub) { W.itemsUnsub(); W.itemsUnsub = null; W.items = []; W.itemsUp = false; }
  }
  function custItems(cid, all) {
    return (W.items || []).filter(function (x) { return x.customerId === cid && (all || x.active !== false); })
      .sort(function (a, b) { return String(a.code).localeCompare(String(b.code), undefined, { numeric: true }); });
  }
  function itemByCode(cid, code) { var c = String(code || "").trim().toUpperCase(); return (W.items || []).filter(function (x) { return x.customerId === cid && String(x.code).toUpperCase() === c; })[0] || null; }
  function itemByScan(cid, txt) {
    var t = String(txt || "").split(/\s*\|\s*|[\r\n]+/)[0].trim().toUpperCase(); // 8.7.25 label QRs: "CODE | Customer … | Item …"
    if (!t) return null;
    return custItems(cid).filter(function (x) { return String(x.barcode || "").toUpperCase() === t; })[0] || itemByCode(cid, t);
  }
  /** 8.7.21 (owner: "location code too – work with both"): one scan button on the line takes the item barcode / QR
      AND the location code, in any order; after one, the camera opens again for the other one still missing. */
  function skuScan(row, step) {
    var isOut = W.formType === "out", locIn = isOut ? row.querySelector('[data-k="loc"]') : document.getElementById("f-shelf");
    var ssel = row.querySelector('select[data-k="sku"]'), wsel = document.querySelector('#wh-form [name="warehouse"]');
    var locSet = function () { return !locIn || !!locIn.value.trim() || (locIn.readOnly); };
    window.EZScan.open({ title: step === "loc" ? "Now scan the location code" : step === "item" ? "Now scan the item's barcode / QR" : "Scan the item's barcode / QR or the location code", raw: true, onCode: function (c) {
      var t = String(c.text || "").trim(), x = itemByScan(W.formCust, c.code && c.code.kind === "pid" ? c.code.pid : t);
      var isLocQr = c.code && c.code.kind === "loc" && /#\/scan\/loc\//.test(t);
      var known = c.code && c.code.kind === "loc" && knownLocs().indexOf(c.code.loc) >= 0;
      if (x && !isLocQr) {
        ssel.value = x.code; skuFill(row, x.code); saveSoon();
        if (!locSet()) setTimeout(function () { skuScan(row, "loc"); }, 350);
        else { var q = row.querySelector('[data-k="qty"]'); if (q) setTimeout(function () { q.focus(); }, 300); }
        return "📋 " + x.code + " · " + x.name;
      }
      if (isLocQr || known) {
        if (!locIn) throw new Error("This line takes its location from the stock.");
        var loc = locFor(c.code, wsel && wsel.value);
        locIn.value = loc; if (!isOut) locIn.placeholder = "e.g. A-01-02";
        locIn.dispatchEvent(new Event("input", { bubbles: true })); saveSoon();
        if (!ssel.value) setTimeout(function () { skuScan(row, "item"); }, 350);
        else { var q2 = row.querySelector('[data-k="qty"]'); if (q2) setTimeout(function () { q2.focus(); }, 300); }
        return "📍 " + loc;
      }
      throw new Error("“" + t.slice(0, 40) + "” is not in " + ((findCust(W.formCust) || {}).name || "this customer") + "'s item list and is not a location code – add the item on the customer's 📋 Item list.");
    } });
  }
  /** CBM of ONE package of an item: from L × W × H, or (8.9.157, owner) the CBM typed straight in when there are no sizes */
  function sizeCbm(x) { return (Number(x.l) || 0) * (Number(x.w) || 0) * (Number(x.h) || 0) / 1e6; }
  function itemCbm(x) { return sizeCbm(x) || Math.max(0, Number(x.cbm) || 0); }
  /** the typed CBM each for a goods line – nothing when the sizes already give it */
  function itemEa(x) { return x && !(sizeCbm(x) > 0) && Number(x.cbm) > 0 ? Number(x.cbm) : ""; }
  function cbmTxt(v) { return v >= 0.01 ? n3(v) : String(parseFloat(v.toFixed(6))); }
  function skuOptions(cid, cur) {
    var list = custItems(cid);
    if (cur && !list.some(function (x) { return String(x.code).toUpperCase() === String(cur).toUpperCase(); })) list = list.concat([{ code: cur, name: "(not in the list now)" }]);
    return '<option value="">' + (list.length ? "— Type it (no item code) —" : cid ? "No items for this customer yet" : "Choose the customer first") + "</option>" +
      list.map(function (x) { return '<option value="' + e(x.code) + '"' + (String(cur || "").toUpperCase() === String(x.code).toUpperCase() ? " selected" : "") + ">" + e(x.code + " · " + (x.name || "")) + "</option>"; }).join("");
  }
  /** 8.7.37 (owner: "Goods IN item list needs search"): search the customer's item list by code, name, barcode or note and pick one */
  function skuFind(row) {
    var list = custItems(W.formCust), sel = row && row.querySelector('select[data-k="sku"]');
    if (!sel) return;
    if (!list.length) { A.toast("No items for this customer yet – add them on the customer's 📋 Item list."); return; }
    A.sheet('<h2 style="margin:0 0 8px">🔍 Find the item</h2><input id="sf-q" type="search" autocomplete="off" placeholder="Type code, name or barcode" style="width:100%">' +
      '<div class="list" id="sf-l" style="margin-top:10px;max-height:55vh;overflow:auto"></div><div class="btn-row" style="margin-top:10px"><button class="btn" data-close>Close</button></div>', function (box, close) {
      var q = box.querySelector("#sf-q"), out = box.querySelector("#sf-l");
      var draw = function () {
        var words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        var hits = list.filter(function (x) { var t = (x.code + " " + (x.name || "") + " " + (x.barcode || "") + " " + (x.note || "")).toLowerCase(); return words.every(function (w) { return t.indexOf(w) >= 0; }); });
        out.innerHTML = hits.slice(0, 60).map(function (x) {
          return '<button type="button" class="item" data-code="' + e(x.code) + '" style="width:100%;text-align:left"><div><b class="wh-code">' + e(x.code) + "</b> " + e(x.name || "") +
            '<div class="sub" style="margin:2px 0 0">' + e(pkgName(x.pkg)) + (Number(x.per) > 1 ? " · " + e(x.per) + " each" : "") + (x.barcode ? " · ▮▮ " + e(x.barcode) : "") + (x.fefo ? " · 📅 FEFO" : "") + "</div></div></button>";
        }).join("") + (hits.length > 60 ? '<p class="sub">+ ' + (hits.length - 60) + " more – type more letters</p>" : "") + (hits.length ? "" : '<p class="sub">Nothing matches “' + e(q.value) + "”</p>");
      };
      q.addEventListener("input", draw);
      out.addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-code]"); if (!b) return;
        sel.value = b.getAttribute("data-code"); sel.dispatchEvent(new Event("change", { bubbles: true }));
        close();
      });
      draw();
      setTimeout(function () { try { q.focus(); } catch (er) {} }, 150);
    });
  }
  /** 8.7.32: an item ticked "Has an expiry date (FEFO)" must have the expiry date typed on Goods IN */
  function skuFefo(it) { var x = it && it.sku && itemsOn() ? itemByCode(W.formCust, it.sku) : null; return !!(x && x.fefo); }
  // ------------------------------------------------------------------ 8.9.217 item CODE on Goods IN + item list filled from Goods IN
  // EZ Management: "customers give code and qty, no dimensions; when Goods IN gives them the item list must get them, and new goods go to
  // the item list by themselves". One switch for everybody (settings/appcfg.itemsAuto), changed only by the main account.
  /** new goods and missing sizes go from Goods IN to the item list ("Only me" demo: only on the main account's notes) */
  function autoList() { return W.itemsAuto === true && (W.itemsMode === "all" || W.itemsMode === "office" || itemsOn()); }
  function codeOn() { return itemsOn() || autoList(); }
  function cleanCode(c) { return String(c || "").trim().toUpperCase().replace(/[|~]/g, "").replace(/\s+/g, "-"); }
  function codeBox(it) {
    // 8.9.224 (owner): Goods OUT has the same box – typed code picks the item; goods from stock show their own code (it can't be changed)
    if (it.stk) return W.formType === "out" && itemsOn() ? '<label class="wh-code-l">🔢 Item code<input readonly aria-label="Item code" value="' + e(it.sku || "") + '" placeholder="These goods have no code"></label>' : "";
    if (W.formType === "out") return itemsOn() ? '<label class="wh-code-l">🔢 Item code<input data-k="code" maxlength="40" autocomplete="off" autocapitalize="characters" placeholder="Type it (if the goods have one)" value="' + e(it.sku || it.code || "") + '"><small data-codeh></small></label>' : "";
    if (!codeOn() || (it.sku && !itemsOn())) return "";
    return '<label class="wh-code-l">🔢 Item code<input data-k="code" maxlength="40" autocomplete="off" autocapitalize="characters" placeholder="' + (autoList() ? "Type it – empty = our next number" : "Type it (if the goods have one)") + '" value="' + e(it.sku || it.code || "") + '"><small data-codeh></small></label>';
  }
  function autoListBox() {
    if (W.itemsMode === "off" || !W.itemsMode) return "";
    var a = autoList();
    if (!(A.isMainOwner && A.isMainOwner())) return a ? '<p class="sub wh-alist-i">📋 New goods and missing sizes go to the customer\'s item list when you save.</p>' : "";
    return '<label class="card ai-auto wh-alist' + (a ? " on" : "") + '"><span><b>📋 Add to item list</b><small>' + (a ? "ON – new goods and missing sizes go to the customer's item list when a Goods IN is saved (for everyone)" : "OFF – Goods IN changes nothing on the item list") +
      '</small></span><input type="checkbox" role="switch" data-wh-alist' + (a ? " checked" : "") + "></label>";
  }
  function setAutoList(t) {
    var on = t.checked;
    A.S.db().collection("settings").doc("appcfg").set({ itemsAuto: on, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, { merge: true }).then(function () {
      W.itemsAuto = on;
      var b = document.querySelector(".wh-alist"); if (b) b.outerHTML = autoListBox();
      document.querySelectorAll('#wh-items [data-k="code"]').forEach(function (c) { c.placeholder = on ? "Type it – empty = our next number" : "Type it (if the goods have one)"; codeHint(c.closest(".wh-item")); });
      A.toast(on ? "Goods IN fills the item list now" : "Goods IN no longer changes the item list");
    }).catch(function (x) { t.checked = !on; A.toast(x.message); });
  }
  function codeHint(row) {
    var c = row.querySelector('[data-k="code"]'), h = row.querySelector("[data-codeh]"); if (!c || !h) return;
    var v = cleanCode(c.value), x = v && itemsOn() ? itemByCode(W.formCust, v) : null;
    if (W.formType === "out") { h.textContent = !v || !W.formCust || !W.itemsUp ? "" : x ? "✓ On the item list" : "Not on the item list – use 📦 Pick from stock"; return; }
    h.textContent = !v || !itemsOn() || !W.formCust ? "" : x ? (itemCbm(x) > 0 ? "✓ On the item list" : autoList() ? "✓ On the item list – no size yet, type it here once" : "✓ On the item list – no size yet") : autoList() ? "＋ New – goes to the item list when you save" : "Not on the item list";
  }
  /** the CODE box and the item picker always say the same item */
  function syncCode(row) {
    var c = row.querySelector('[data-k="code"]'), sel = row.querySelector('select[data-k="sku"]'); if (!c) return;
    var v = c.value = cleanCode(c.value);
    if (sel && W.formCust) {
      var x = v ? itemByScan(W.formCust, v) : null;
      if (x) { if (sel.value !== x.code) { sel.innerHTML = skuOptions(W.formCust, x.code); sel.value = x.code; skuFill(row, x.code, true); } c.value = x.code; }
      else if (sel.value && String(sel.value).toUpperCase() !== v) {
        // another code than the item picked before: that item's name and sizes don't belong to it
        sel.value = ""; skuFill(row, "");
        ["desc", "l", "w", "h"].forEach(function (k) { var i = row.querySelector('[data-k="' + k + '"]'); if (i) i.value = ""; });
        c.value = v; updateTotals();
      }
    }
    codeHint(row);
  }
  function syncCodes() { document.querySelectorAll("#wh-items .wh-item").forEach(syncCode); }
  function nm0(x) { return String(x || "").trim().toLowerCase().replace(/\s+/g, " "); }
  /** Before a Goods IN is saved: reads the customer's item list fresh, checks the codes and gives a code to new goods without one.
      → {codes: {line key: code}, list: [items]} ; rejects with {stop: true} when the person must change something. */
  function resolveCodes(cid, items, old) {
    var stop = function (t) { var x = new Error(t); x.stop = true; throw x; };
    var oldBy = {}, keyed = true;
    if (old) (old.items || []).forEach(function (i) { if (i.key) oldBy[i.key] = i; else keyed = false; });
    return A.S.db().collection("whitems").where("customerId", "==", cid).get().then(function (q) {
      var list = q.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }), codes = {}, fresh = {}, want = [], same = {}, rep = [];
      var nk = function (name, pkg, per) { return nm0(name) + "|" + (pkg || "pallet") + "|" + (Number(per) > 1 ? Number(per) : 0); };
      var byCode = function (c) { return list.filter(function (x) { return String(x.code).toUpperCase() === c; })[0]; };
      items.forEach(function (it, i) {
        var c = cleanCode(it.sku || it.code), n = i + 1;
        if (c) {
          if (looksPid(c)) stop("Line " + n + ": " + c + " is a Pallet ID, not an item code.");
          var x = byCode(c), f = fresh[c];
          if (x) {
            if (!it.sku && (x.pkg || "pallet") !== it.pkg) stop("Line " + n + ": code " + x.code + " (" + x.name + ") is counted in " + pkgName(x.pkg) + ", this line says " + pkgName(it.pkg) + ". Choose the same package, or use another code.");
            if (Number(x.per) > 1 && Number(it.per) > 1 && Number(x.per) !== Number(it.per) && !oldBy[it.key]) stop("Line " + n + ": code " + x.code + " has " + x.per + " inside each on the item list, this line says " + it.per + ". Correct it, or use another code.");
            if (x.fefo && !(window.EZInv && EZInv.expOk(it.exp))) stop("Please type the 📅 expiry date for line " + n + " (" + it.desc + ") – this item is kept by expiry date (FEFO).");
            c = x.code;
          } else if (f && (nm0(f.it.desc) !== nm0(it.desc) || f.it.pkg !== it.pkg || (Number(f.it.per) || 0) !== (Number(it.per) || 0))) stop("Code " + c + " is on line " + f.n + " and line " + n + " with a different name or package – one code for one item.");
          else if (!f) {
            fresh[c] = { it: it, n: n };
            // 8.9.217 the same goods are already on the list under another code: never add them twice without asking
            var o = oldBy[it.key], tw = autoList() && !(o && String(o.sku || "").toUpperCase() === c) ? list.filter(function (x) { return nk(x.name, x.pkg, x.per) === nk(it.desc, it.pkg, it.per); })[0] : null;
            if (tw) rep.push({ n: n, c: c, x: tw });
          }
          codes[it.key] = c;
        } else if (autoList() && !(old && (!keyed || oldBy[it.key]))) {
          // new goods without a code: the item of the same name and package, else our next number (saved lines keep what they have)
          var k = nm0(it.desc) + "|" + it.pkg + "|" + (Number(it.per) > 1 ? Number(it.per) : 0);
          var hit = list.filter(function (x) { return nm0(x.name) + "|" + (x.pkg || "pallet") + "|" + (Number(x.per) > 1 ? Number(x.per) : 0) === k; });
          if (hit.length === 1) {
            if (hit[0].fefo && !(window.EZInv && EZInv.expOk(it.exp))) stop("Please type the 📅 expiry date for line " + n + " (" + it.desc + ") – this item is kept by expiry date (FEFO).");
            codes[it.key] = hit[0].code;
          } else if (!hit.length) { if (!same[k]) want.push(same[k] = []); same[k].push(it.key); }
        }
      });
      if (rep.length) {
        var sig = cid + "|" + rep.map(function (r) { return r.c + ">" + r.x.code; }).join("|");
        if (W.repOk !== sig) {
          W.repOk = sig;
          stop(rep.map(function (r) { return "Line " + r.n + ": “" + r.x.name + "” is already on the item list with code " + r.x.code + "."; }).join(" ") + " Same item? Type that code. Really another item? Tap Save again.");
        }
      }
      // a typed code on this same note for the same goods is used for the line without a code too
      Object.keys(same).forEach(function (k) {
        var t = Object.keys(fresh).filter(function (c) { var f = fresh[c].it; return nm0(f.desc) + "|" + f.pkg + "|" + (Number(f.per) > 1 ? Number(f.per) : 0) === k; });
        if (t.length === 1) { same[k].forEach(function (key) { codes[key] = t[0]; }); want.splice(want.indexOf(same[k]), 1); }
      });
      // a line saved before: its code can't change once goods of it went out or were moved (the stock is kept under the old code)
      var chg = items.filter(function (it) { var o = oldBy[it.key]; return o && String(o.sku || "").toUpperCase() !== String(codes[it.key] || "").toUpperCase(); });
      var chk = !chg.length || !window.EZInv ? Promise.resolve() : EZInv.stockFor(cid, old.warehouse, old.id).then(function (st) {
        chg.forEach(function (it) {
          var ik = EZInv.keyOf(oldBy[it.key]);
          if (st.some(function (b) { return b.ik === ik && b.qty < -1e-6; })) stop("“" + (oldBy[it.key].desc || it.desc) + "”: some of these goods already went out or were moved, so the item code of this line can't be changed any more.");
        });
      });
      return chk.then(function () {
        return !want.length ? [] : takeCodes(cid, want.length, list.map(function (x) { return x.code; }).concat(Object.keys(fresh)));
      }).then(function (nos) {
        want.forEach(function (keys, i) { keys.forEach(function (k) { codes[k] = nos[i]; }); });
        return { codes: codes, list: list };
      });
    });
  }
  /** our own next numbers for a customer (OTIS-001 …), taken from a counter so two phones never get the same one */
  function takeCodes(cid, n, used) {
    var ref = A.S.db().collection("whcounters").doc("item-" + cid), p = codePrefix(cid), has = {}, max = 0;
    used.concat(custItems(cid, true).map(function (x) { return x.code; })).forEach(function (c) {
      c = String(c).toUpperCase(); has[c] = 1;
      if (c.indexOf(p + "-") === 0 && /^\d{1,6}$/.test(c.slice(p.length + 1))) max = Math.max(max, Number(c.slice(p.length + 1)));
    });
    return A.S.db().runTransaction(function (tx) {
      return tx.get(ref).then(function (d) {
        var a = Math.max(max, d.exists ? Number(d.data().n) || 0 : 0), out = [], c;
        while (out.length < n) { a++; c = p + "-" + ("00" + a).slice(-Math.max(3, String(a).length)); if (!has[c]) out.push(c); }
        tx.set(ref, { n: a }, { merge: true });
        return out;
      });
    });
  }
  /** the size the form fills in by itself for a carton (45 × 35 × 30 …): nobody measured it, so it is never kept as an item's size */
  function usualSize(it) {
    var p = PKGS.filter(function (x) { return x[0] === it.pkg; })[0];
    return !!p && it.pkg !== "c20" && it.pkg !== "c40" && p[2][2] !== "" && Number(it.l) === p[2][0] && Number(it.w) === p[2][1] && Number(it.h) === p[2][2];
  }
  function sameSize(a, b) {
    var f = function (x) { return [Number(x.l) || 0, Number(x.w) || 0, Number(x.h) || 0].sort(function (m, n) { return m - n; }); }, p = f(a), q = f(b);
    return p.every(function (v, i) { return Math.abs(v - q[i]) < 0.05; });
  }
  /** After a Goods IN is saved: new goods and missing sizes go to the item list; a size that is there already is never changed by itself. */
  function learnItems(cid, info, lines, old, no) {
    if (!autoList() || !info) return;
    var col = A.S.db().collection("whitems"), who = { at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, by = {}, todo = {}, diff = {}, nNew = 0, nSize = 0, oldBy = {}, noSize = {};
    (old ? old.items || [] : []).forEach(function (i) { if (i.key) oldBy[i.key] = i; });
    info.list.forEach(function (x) { by[String(x.code).toUpperCase()] = Object.assign({}, x); });
    lines.forEach(function (it) {
      if (!it.sku) return;
      var c = String(it.sku).toUpperCase(), x = by[c], sz = sizeCbm(it) > 0;
      var ea = sz ? sizeCbm(it) : Number(it.cbmFix) > 0 && Number(it.cbmEa) > 0 ? Number(it.cbmEa) : it.qty > 0 ? Math.max(0, (Number(it.cbm) || 0) - (Number(it.cbmAdd) || 0)) / it.qty : 0;
      ea = Math.round(ea * 1e6) / 1e6;
      if (!x) {
        x = by[c] = { isNew: true, customerId: cid, code: c, name: it.desc, pkg: it.pkg, per: Number(it.per) > 1 ? Math.round(Number(it.per)) : 0, l: 0, w: 0, h: 0, cbm: 0, barcode: "", note: "", rcv: "", exp: "", fefo: false, active: true, src: no };
        todo[c] = x; nNew++;
      }
      if (!(ea > 0)) return;
      if (usualSize(it)) { if (!(itemCbm(x) > 0)) noSize[c] = 1; return; }
      if (!(itemCbm(x) > 0) || (sz && !(sizeCbm(x) > 0) && Math.abs(itemCbm(x) - ea) <= ea * 0.02)) {
        if (!x.isNew && !todo[c]) nSize++;
        x.l = sz ? it.l : x.l || 0; x.w = sz ? it.w : x.w || 0; x.h = sz ? it.h : x.h || 0; x.cbm = ea; todo[c] = x;
      } else if (sz && !(sizeCbm(x) > 0 ? sameSize(x, it) : false) && !diff[c] && !(oldBy[it.key] && sameSize(oldBy[it.key], it))) diff[c] = { x: x, it: it, ea: ea };
    });
    var run = Object.keys(todo).map(function (c) {
      var x = todo[c], ref = x.isNew ? col.doc("gi_" + cid + "_" + encodeURIComponent(c)) : col.doc(x.id);
      return A.S.db().runTransaction(function (tx) {
        return tx.get(ref).then(function (d) {
          var size = Object.assign({ l: x.l, w: x.w, h: x.h, cbm: x.cbm }, who), now = d.exists ? d.data() : null;
          if (!now) { if (x.isNew) { var v = Object.assign({}, x, who); delete v.isNew; tx.set(ref, v); } return; }
          if (x.cbm > 0 && (!(itemCbm(now) > 0) || (!(sizeCbm(now) > 0) && sizeCbm(x) > 0 && Math.abs(itemCbm(now) - x.cbm) <= x.cbm * 0.02))) tx.update(ref, size);
        });
      });
    });
    var nUs = Object.keys(noSize).filter(function (c) { return !(itemCbm(by[c]) > 0); }).length;
    Promise.all(run).then(function () {
      var t = [nNew ? A.plural(nNew, "new item") + " added to the item list" : "", nSize ? "size saved for " + A.plural(nSize, "item") : "", nUs ? A.plural(nUs, "item") + " still without a size (usual carton size is not saved – measure it)" : ""].filter(Boolean).join(" · ");
      if (t) A.toast("📋 " + t);
    }, function (x) { A.toast("The note is saved, but the item list was not updated: " + (x.message || "")); });
    var ds = Object.keys(diff).map(function (c) { return diff[c]; }).filter(function (d) { return d.x.id; });
    if (ds.length && itemsOn()) setTimeout(function () { diffSheet(ds, who); }, 900);
  }
  function diffSheet(ds, who) {
    var sz = function (o, c) { return (sizeCbm(o) > 0 ? o.l + " × " + o.w + " × " + o.h + " cm · " : "") + cbmTxt(c) + " CBM"; };
    A.sheet('<h2>📋 Different size</h2><p class="sub" style="margin-top:0">The note is saved with the size you typed. Tick an item only if its size on the item list must change too.</p><div class="stack">' +
      ds.map(function (d, i) { return '<label class="check card"><input type="checkbox" data-df="' + i + '"><span><b>' + e(d.x.code + " · " + d.x.name) + '</b><br><span class="sub" style="margin:0">Item list: ' + e(sz(d.x, itemCbm(d.x))) + "<br>This note: <b>" + e(sz(d.it, d.ea)) + "</b></span></span></label>"; }).join("") +
      '</div><div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Keep the list</button><button class="btn primary" data-dfok disabled>Update ticked</button></div>', function (box, close) {
      var ok = box.querySelector("[data-dfok]"), pick = function () { return ds.filter(function (d, i) { return box.querySelector('[data-df="' + i + '"]').checked; }); };
      box.addEventListener("change", function () { ok.disabled = !pick().length; });
      ok.addEventListener("click", function () {
        ok.disabled = true;
        Promise.all(pick().map(function (d) { return A.S.db().collection("whitems").doc(d.x.id).update(Object.assign({}, who, { at: Date.now(), l: d.it.l, w: d.it.w, h: d.it.h, cbm: d.ea })); }))
          .then(function (l) { A.toast(A.plural(l.length, "item") + " updated on the item list"); close(); }).catch(function (x) { ok.disabled = false; A.toast(x.message); });
      });
    });
  }

  function skuPick(it) {
    if (!itemsOn() || it.stk) return it.sku ? '<input type="hidden" data-k="sku" value="' + e(it.sku) + '">' : "";
    return '<label class="wh-sku">📋 Item<span class="wh-locrow"><select data-nosearch data-k="sku">' + skuOptions(W.formCust, it.sku) + "</select>" +
      '<button type="button" class="ss-btn" data-wa="sku-find" title="Search the item list" aria-label="Search the item list"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/></svg></button>' +
      (window.EZScan ? '<button type="button" class="btn small" data-wa="sku-scan" aria-label="Scan the item barcode or QR">' + A.ICON.qr + "</button>" : "") + "</span></label>";
  }
  function skuRefresh() {
    document.querySelectorAll('#wh-items select[data-k="sku"]').forEach(function (sel) { var v = sel.value; sel.innerHTML = skuOptions(W.formCust, v); if (sel.value !== v) skuFill(sel.closest(".wh-item"), sel.value); });
    // 8.9.217 a code typed before the list (or the customer) was there; not while somebody is typing it
    document.querySelectorAll("#wh-items .wh-item").forEach(function (row) { if (row.querySelector('[data-k="code"]') !== document.activeElement) syncCode(row); });
  }
  /** 8.9.157 CBM of one package from the item list → the line's CBM = that × quantity; a CBM worked out for the item before is cleared */
  function setEa(row, v) {
    var h = row.querySelector('[data-k="cbmEa"]'), c = row.querySelector('[data-k="cbmIn"]');
    if (c && c.readOnly) c.value = "";
    if (!v) { if (h) h.remove(); return; }
    if (!h) { h = document.createElement("input"); h.type = "hidden"; h.setAttribute("data-k", "cbmEa"); row.querySelector(".wh-item-grid").appendChild(h); }
    h.value = v;
  }
  function skuFill(row, code, keep) { // keep (8.9.217, a typed code): sizes typed on the line stay
    var x = code ? itemByCode(W.formCust, code) : null, q = function (k) { return row.querySelector('[data-k="' + k + '"]'); };
    var d = q("desc"), pk = q("pkg");
    if (x) {
      var own = keep && q("l") && (Number(q("l").value) * Number(q("w").value) * Number(q("h").value) > 0) && !usualSize({ pkg: pk && pk.value, l: q("l").value, w: q("w").value, h: q("h").value });
      d.value = x.name || ""; d.readOnly = true;
      if (pk) { pk.value = x.pkg || "pallet"; pk.disabled = true; pk.dispatchEvent(new Event("change", { bubbles: true })); }
      row.removeAttribute("data-usz");
      if (!own) ["l", "w", "h"].forEach(function (k) { if (q(k)) q(k).value = Number(x[k]) > 0 ? x[k] : ""; });
      if (q("cbmStk")) q("cbmStk").remove();
      if (!own) setFix(row, "");
      setEa(row, own ? "" : itemEa(x));
      if (q("code")) { q("code").value = x.code; codeHint(row); }
      var per = q("per"), pb = row.querySelector(".wh-per");
      if (per) { per.value = Number(x.per) > 1 ? x.per : ""; if (pb && Number(x.per) > 1) pb.hidden = false; }
      var el = row.querySelector(".wh-exp"); if (el && el.firstChild) el.firstChild.textContent = "📅 Expiry" + (x.fefo ? " *" : "");
    } else { d.readOnly = false; if (pk) pk.disabled = false; setEa(row, ""); }
    updateTotals();
  }
  /** 8.7.36 (owner: "release items from the item list; the item list becomes the stock list"): the item list is the catalogue –
   *  stock comes from Goods IN notes; this shows each item's stock now (all warehouses, every batch) and Receive / Release buttons. */
  function loadItemStock(cid, force) {
    if (!window.EZInv || !EZInv.stockCust) return;
    if (!force && W.istk && W.istk.cid === cid && (W.istk.busy || Date.now() - W.istk.at < 60000)) return;
    W.istk = { cid: cid, busy: true, at: Date.now(), list: (W.istk && W.istk.cid === cid && W.istk.list) || null };
    EZInv.stockCust(cid).then(function (l) { W.istk = { cid: cid, at: Date.now(), list: l }; A.refresh(); },
      function (x) { W.istk = { cid: cid, at: Date.now(), list: [], err: x.message }; A.refresh(); });
  }
  function itemBatches(x) {
    var l = W.istk && W.istk.cid === x.customerId && W.istk.list ? W.istk.list : [], k = EZInv.skuBase(x.code);
    return l.filter(function (b) { return (b.base || b.ik) === k && b.qty > 1e-9; })
      .sort(function (a, b) { return (isExpired(a) ? 1 : 0) - (isExpired(b) ? 1 : 0) || (a.exp || "9999").localeCompare(b.exp || "9999") || (a.first || "").localeCompare(b.first || "") || (a.loc || "").localeCompare(b.loc || "", undefined, { numeric: true }); });
  }
  function itemStock(x) {
    var bs = itemBatches(x);
    return { qty: A.sum(bs, function (b) { return b.qty; }), cbm: A.sum(bs, function (b) { return b.cbm; }), n: bs.length, per: bs.length ? bs[0].per : Number(x.per) || 0, first: bs[0] };
  }
  function itemStockCell(x) {
    if (!W.istk || W.istk.cid !== x.customerId || !W.istk.list) return '<span class="sub" style="margin:0">…</span>';
    var t = itemStock(x);
    if (!(t.qty > 1e-9)) return '<span class="sub" style="margin:0">0</span>';
    return "<b>" + e(EZInv.fq(t.qty, t.per)) + "</b>" + (t.per > 1 ? '<div class="sub" style="margin:0">= ' + Math.round(t.qty * t.per) + " units</div>" : "") +
      '<div class="sub" style="margin:0">' + n3(t.cbm) + " CBM" + (t.n > 1 ? " · " + t.n + " batches" : "") + "</div>" + (t.first && t.first.exp ? EZInv.expChip(t.first.exp) : "") +
      (itemBatches(x).some(isExpired) ? '<div class="wh-expret">⛔ ' + e(EZInv.fq(A.sum(itemBatches(x).filter(isExpired), function (b) { return b.qty; }), t.per)) + " expired</div>" : "");
  }
  function itemReceive(x) {
    var d = getDraft(dkFor("in", null, ""));
    if (d && (d.items || []).some(function (it) { return it.desc || it.qty; })) { A.toast("Finish or throw away your unsaved Goods IN note first."); location.hash = "#/wh/new/in"; return; }
    W.prefill = { type: "in", once: true, customerId: x.customerId, lines: [{ sku: x.code, desc: x.name || "", pkg: x.pkg || "pallet", per: Number(x.per) > 1 ? x.per : "", l: x.l || "", w: x.w || "", h: x.h || "", cbmEa: itemEa(x) }] }; // 8.9.2: no expiry from the item list – each shipment types its own
    location.hash = "#/wh/new/in/" + x.customerId;
  }
  function itemRelease(x) {
    var all = itemBatches(x), bs = all.filter(function (b) { return !isExpired(b); }), dead = all.filter(isExpired);
    if (!all.length) { A.toast("No stock of this item."); return; }
    if (!bs.length) { itemReturn(x, dead); return; }
    var whs = []; bs.forEach(function (b) { if (whs.indexOf(b.wh) < 0) whs.push(b.wh); });
    var cur = whs[0];
    A.sheet('<h2 style="margin:0">📤 Release ' + e(x.code) + '</h2><p class="sub" style="margin:2px 0 10px">' + e(x.name || "") + " · FEFO: the earliest expiry goes first</p>" +
      (whs.length > 1 ? '<div class="chips" id="ir-wh">' + whs.map(function (w) { return '<button type="button" class="chip' + (w === cur ? " on" : "") + '" data-w="' + e(w) + '">' + e(whName(w)) + "</button>"; }).join("") + "</div>" : "") +
      '<div class="field"><label for="ir-tot">How many to release</label><input id="ir-tot" type="number" inputmode="numeric" min="0" step="1" placeholder="e.g. 20"></div>' +
      '<div class="inv-pick" id="ir-list"></div><div id="ir-msg" class="sub" style="margin:6px 0 0"></div>' +
      (dead.length ? '<div class="banner bad" style="margin-top:10px">⛔ ' + e(EZInv.fq(A.sum(dead, function (b) { return b.qty; }), dead[0].per)) + " expired – not released. " +
        '<button type="button" class="btn small" id="ir-ret">Return expired to customer</button></div>' : "") +
      '<div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Cancel</button><button class="btn primary" id="ir-go" disabled>Make Goods OUT</button></div>', function (box, close) {
      var rb = box.querySelector("#ir-ret");
      if (rb) rb.addEventListener("click", function () { close(); setTimeout(function () { itemReturn(x, dead); }, 200); });
      var list = function () { return bs.filter(function (b) { return b.wh === cur; }); };
      var draw = function () {
        box.querySelector("#ir-list").innerHTML = list().map(function (b, i) {
          return '<label data-i="' + i + '"><span><b>' + (b.loc ? "📍 " + e(b.loc) : "No location") + "</b>" + (i === 0 && b.exp ? ' <span class="wh-fefo">FEFO · take first</span>' : "") +
            '<span class="sub" style="display:block;margin:2px 0 0">' + e(EZInv.fq(b.qty, b.per)) + " in stock · received " + e(A.fmtDate(b.first)) + "</span>" + (b.exp ? EZInv.expChip(b.exp) : "") +
            '</span><span class="inv-pq"><span><small>Release</small><input type="number" data-ir="q" min="0" max="' + Math.floor(b.qty + 1e-6) + '" step="1" inputmode="numeric" placeholder="0"></span></span></label>';
        }).join("");
        sync();
      };
      var sync = function () {
        var tot = 0; box.querySelectorAll('[data-ir="q"]').forEach(function (i) { tot += Number(i.value) || 0; });
        box.querySelector("#ir-go").disabled = !(tot > 0);
        box.querySelector("#ir-msg").textContent = tot > 0 ? "Going out: " + tot + " · " + whName(cur) : "";
      };
      var fill = function () { // FEFO split of the typed total
        var want = Math.floor(Number(box.querySelector("#ir-tot").value) || 0);
        list().forEach(function (b, i) { var inp = box.querySelectorAll('[data-ir="q"]')[i], t = Math.min(want, Math.floor(b.qty + 1e-6)); inp.value = t > 0 ? t : ""; want -= Math.max(t, 0); });
        sync();
        if (want > 0) box.querySelector("#ir-msg").textContent += " – only " + Math.floor(A.sum(list(), function (b) { return b.qty; })) + " in stock here";
      };
      box.querySelector("#ir-tot").addEventListener("input", fill);
      box.querySelector("#ir-list").addEventListener("input", sync);
      var chips = box.querySelector("#ir-wh");
      if (chips) chips.addEventListener("click", function (ev) { var c = ev.target.closest("[data-w]"); if (!c) return; cur = c.getAttribute("data-w"); chips.querySelectorAll(".chip").forEach(function (k) { k.classList.toggle("on", k === c); }); draw(); fill(); });
      draw();
      setTimeout(function () { try { box.querySelector("#ir-tot").focus(); } catch (er) {} }, 150);
      box.querySelector("#ir-go").addEventListener("click", function () {
        var lines = [];
        list().forEach(function (b, i) {
          var q = Math.floor(Number(box.querySelectorAll('[data-ir="q"]')[i].value) || 0);
          if (q > 0) lines.push({ desc: b.desc, pkg: b.pkg, loc: b.loc, exp: b.exp || "", stk: b.ik, sku: b.sku || x.code, qty: Math.min(q, Math.floor(b.qty + 1e-6)), per: b.per > 1 ? b.per : "",
            l: b.l || "", w: b.w || "", h: b.h || "", cbmStk: stkEa(b), cbmEa: !b.l && b.qty > 0 ? Math.round(b.cbm / b.qty * 1e6) / 1e6 : "", avail: EZInv.fq(b.qty, b.per) });
        });
        if (!lines.length) return;
        var d = getDraft(dkFor("out", null, ""));
        if (d && (d.items || []).some(function (it) { return it.desc || it.qty; })) { close(); A.toast("Finish or throw away your unsaved Goods OUT note first."); location.hash = "#/wh/new/out"; return; }
        W.prefill = { type: "out", once: true, customerId: x.customerId, warehouse: cur, lines: lines };
        close(); location.hash = "#/wh/new/out/" + x.customerId;
      });
    });
  }
  /** 8.9.2 (owner: expired goods go back to the customer): Goods OUT with the expired batches, marked "Expired – returned to customer" */
  function itemReturn(x, dead) {
    if (!dead.length) return;
    var whs = []; dead.forEach(function (b) { if (whs.indexOf(b.wh) < 0) whs.push(b.wh); });
    A.sheet('<h2 style="margin:0">⛔ Return expired goods</h2><p class="sub" style="margin:2px 0 10px">' + e(x.code) + " · " + e(x.name || "") + "</p>" +
      '<div class="list">' + dead.map(function (b) {
        return '<div class="item"><div class="grow"><b>' + e(EZInv.fq(b.qty, b.per)) + "</b> · " + (b.loc ? "📍 " + e(b.loc) : "No location") + " · " + e(whName(b.wh)) + '<div style="margin-top:3px">' + EZInv.expChip(b.exp) + "</div></div></div>";
      }).join("") + "</div>" +
      '<p class="sub">Makes a Goods OUT note ' + (whs.length > 1 ? "for " + e(whName(whs[0])) + " (do the other warehouse after)" : "") + ' with these lines marked <b>"Expired – returned to customer"</b>. Check the quantities, then save.</p>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="ret-go">Make Goods OUT (return)</button></div>', function (box, close) {
      box.querySelector("#ret-go").addEventListener("click", function () {
        var d = getDraft(dkFor("out", null, ""));
        if (d && (d.items || []).some(function (it) { return it.desc || it.qty; })) { close(); A.toast("Finish or throw away your unsaved Goods OUT note first."); location.hash = "#/wh/new/out"; return; }
        var lines = dead.filter(function (b) { return b.wh === whs[0]; }).map(function (b) {
          return { desc: b.desc, pkg: b.pkg, loc: b.loc, exp: b.exp || "", expRet: true, stk: b.ik, sku: b.sku || x.code, qty: Math.floor(b.qty + 1e-6), per: b.per > 1 ? b.per : "",
            l: b.l || "", w: b.w || "", h: b.h || "", cbmStk: stkEa(b), cbmEa: !b.l && b.qty > 0 ? Math.round(b.cbm / b.qty * 1e6) / 1e6 : "", avail: EZInv.fq(b.qty, b.per) };
        });
        W.prefill = { type: "out", once: true, customerId: x.customerId, warehouse: whs[0], lines: lines };
        close(); location.hash = "#/wh/new/out/" + x.customerId;
      });
    });
  }
  /** 8.9.200 (owner: "add the stock button also"): Stock → 📋 Item master → choose a customer. The same lists as on the customer pages. */
  function viewItemMaster() {
    if (!itemsOn()) return back("#/inv", "Stock") + '<div class="card empty"><b>Item list is not open for your account</b></div>';
    var words = (W.mq || "").toLowerCase().split(/\s+/).filter(Boolean), by = {};
    var hit = function (t) { t = t.toLowerCase(); return words.every(function (w) { return t.indexOf(w) >= 0; }); };
    (W.items || []).forEach(function (x) { (by[x.customerId] = by[x.customerId] || []).push(x); });
    var list = W.customers.map(function (c) {
      var its = by[c.id] || [];
      return { c: c, n: its.length, found: words.length ? its.filter(function (x) { return hit([x.code, x.name, x.barcode].join(" ")); }) : [], name: hit(c.name || "") };
    }).filter(function (r) { return (r.c.active !== false || r.n) && (!words.length || r.name || r.found.length); })
      .sort(function (a, b) { return (b.n > 0) - (a.n > 0) || (a.c.name || "").localeCompare(b.c.name || ""); });
    return back("#/inv", "Stock") + '<h1>📋 Item master</h1>' +
      '<p class="sub">Choose a customer to see their item list. It is the same list as on the customer page.</p>' +
      (W.itemsErr ? '<div class="banner bad">' + e(W.itemsErr) + "</div>" : "") +
      '<input type="search" class="wh-search" data-wa-input="mq" placeholder="Search customer, item code, name or barcode" value="' + e(W.mq || "") + '">' +
      (!W.itemsUp && !W.itemsErr ? '<div class="card empty"><b>Loading…</b></div>' : list.length ? '<div class="card flush list">' + list.map(function (r) {
        return '<a class="item" href="#/wh/items/' + e(r.c.id) + '/m"><span class="avatar">' + e(A.initials(r.c.name)) + '</span><div class="main"><b>' + e(r.c.name) + (r.c.active === false ? " (inactive)" : "") + "</b>" +
          (r.found.length ? r.found.slice(0, 4).map(function (x) { return '<span data-notr>' + e(x.code + " · " + (x.name || "")) + "</span>"; }).join("") + (r.found.length > 4 ? "<span>+ " + (r.found.length - 4) + " more</span>" : "") : "<span>" + (r.n ? "Tap to open" : "No items yet") + "</span>") +
          '</div><div class="side"><span class="chip' + (r.n ? " ok" : "") + '">' + A.plural(r.n, "item") + "</span></div></a>";
      }).join("") + "</div>" : '<div class="card empty"><b>Nothing matches</b></div>');
  }
  function viewItems(cid, from) {
    loadItemStock(cid);
    var c = findCust(cid);
    if (!itemsOn()) return back("#/wh/customer/" + e(cid), (c || {}).name || "Customer") + '<div class="card empty"><b>Item list is switched off</b>EZ Management switches it on in More → App settings.</div>';
    if (!c) return back("#/wh/customers", "Customers") + '<div class="card empty"><b>' + (W.loaded ? "Customer not found" : "Loading…") + "</b></div>";
    var list = custItems(cid, true), q = (W.iq || "").toLowerCase();
    var shown = q ? list.filter(function (x) { return (x.code + " " + x.name).toLowerCase().indexOf(q) >= 0; }) : list;
    return (from === "m" ? back("#/wh/items", "Item master") : back("#/wh/customer/" + e(cid), c.name)) + '<div class="spread"><h1>📋 Item list</h1><div class="row">' +
      (list.length && window.EZScan && EZScan.itemLabels ? '<button class="btn small" data-wa="item-labels" data-cid="' + e(cid) + '">🏷️ Print labels</button>' : "") +
      '<button class="btn primary small" data-wa="item-new" data-cid="' + e(cid) + '">+ Add item</button></div></div>' +
      '<p class="sub">' + e(c.name) + " · " + A.plural(list.filter(function (x) { return x.active !== false; }).length, "item") +
      ". Pick these on Goods IN / OUT – name, package, units each, size and CBM fill by themselves, and the stock is kept per item code.</p>" +
      (window.EZAI ? EZAI.autoBox("items") + EZAI.listBox(cid) : "") +
      (W.itemsErr ? '<div class="banner bad">' + (/permission/i.test(W.itemsErr) ? "The new Firebase rules are not published yet – tell EZ Management." : e(W.itemsErr)) + "</div>" : "") +
      (list.length > 3 ? '<input class="wh-isearch" data-wa-input="iq" placeholder="Search code or name" value="' + e(W.iq || "") + '">' : "") +
      (shown.length ? '<div class="card flush table-wrap"><table class="wh-items-tbl"><thead><tr><th>Code</th><th>Item</th><th>Package</th><th>Units each</th><th>Size cm</th><th>CBM each</th><th>FEFO</th><th class="r">In stock</th><th></th></tr></thead><tbody>' +
        shown.map(function (x) {
          var cb = itemCbm(x);
          return '<tr' + (x.active === false ? ' class="off"' : "") + '><td><b class="wh-code">' + e(x.code) + "</b>" + (x.barcode ? '<div class="wh-skuc">▮▮ ' + e(x.barcode) + "</div>" : "") + "</td><td>" + e(x.name || "") + (x.note ? '<div class="sub">' + e(x.note) + "</div>" : "") + (x.active === false ? ' <span class="chip">Not used</span>' : "") +
            "</td><td>" + e(pkgName(x.pkg)) + "</td><td>" + (Number(x.per) > 1 ? e(x.per) : "—") + "</td><td>" + (sizeCbm(x) > 0 ? e(x.l + " × " + x.w + " × " + x.h) : "—") + "</td><td>" + (cb > 0 ? "<b>" + cbmTxt(cb) + "</b>" : "—") + "</td><td>" + (x.fefo ? '<span class="chip">📅 FEFO</span>' : "—") +
            '</td><td class="r">' + itemStockCell(x) + '</td><td><div class="row" style="flex-wrap:nowrap;gap:6px">' +
            (x.active !== false ? '<button class="btn small" data-wa="item-in" data-id="' + e(x.id) + '">📥 Receive</button>' : "") +
            (itemStock(x).qty > 1e-9 ? '<button class="btn small primary" data-wa="item-out" data-id="' + e(x.id) + '">📤 Release</button>' : "") +
            '<button class="btn small" data-wa="item-edit" data-id="' + e(x.id) + '">Edit</button></div></td></tr>';
        }).join("") + "</tbody></table></div>"
        : '<div class="card empty"><b>' + (list.length ? "Nothing matches" : "No items yet") + "</b>" + (list.length ? "" : "Add this customer's items once – code, name, package, units in each and the size.") + "</div>");
  }
  function itemSheet(x, cid) {
    x = x || {};
    var isNew = !x.id;
    A.sheet('<h2 style="margin:0 0 12px">' + (isNew ? "New item" : "Edit item") + '</h2><form id="item-form" class="stack" novalidate>' +
      (isNew && window.EZAI ? EZAI.itemBox() : "") +
      '<div class="grid2"><div class="field"><label for="f-code">Item code (SKU)</label><span class="wh-locrow"><input id="f-code" name="code" autocapitalize="characters" autocomplete="off" required placeholder="Scan or type" value="' + e(x.code || "") + '">' +
        (window.EZScan ? '<button type="button" class="btn small" data-iscan="code" aria-label="Scan the item code">' + A.ICON.qr + "</button>" : "") + "</span></div>" +
        A.field("name", "Item name", "text", x.name || "", "required") + "</div>" +
      '<div class="grid2"><div class="field"><label for="f-ipkg">Package</label><select id="f-ipkg" name="pkg" data-nosearch>' + PKGS.map(function (p) { return '<option value="' + p[0] + '"' + ((x.pkg || "cm") === p[0] ? " selected" : "") + ">" + p[1] + "</option>"; }).join("") + "</select></div>" +
      A.field("per", "Units inside each (optional)", "number", x.per || "", 'inputmode="numeric" min="1" step="1"') + "</div>" +
      '<div class="grid2">' + A.field("l", "L cm", "number", x.l || "", 'inputmode="decimal" step="any"') + A.field("w", "W cm", "number", x.w || "", 'inputmode="decimal" step="any"') + A.field("h", "H cm", "number", x.h || "", 'inputmode="decimal" step="any"') +
        // 8.9.157 (owner): CBM on the item – worked out from the sizes, or typed straight in
        A.field("cbm", "CBM of 1 package", "number", itemEa(x), 'inputmode="decimal" min="0" step="any" placeholder="or type it"') + "</div>" +
      '<p class="sub" id="item-cbm" style="margin:-6px 0 0"></p>' +
      '<div class="field"><label for="f-barcode">Barcode / QR on the goods (optional)</label><span class="wh-locrow"><input id="f-barcode" name="barcode" autocomplete="off" placeholder="Scan or type" value="' + e(x.barcode || "") + '">' +
        (window.EZScan ? '<button type="button" class="btn small" data-iscan aria-label="Scan the barcode">' + A.ICON.qr + "</button>" : "") + "</span></div>" +
      A.field("note", "Note (optional – colour, brand)", "text", x.note || "", "") +
      // 8.9.2 (owner): no expiry date on the item – each shipment has its own, typed on the Goods IN line
      '<label class="check"><input type="checkbox" name="fefo"' + (x.fefo ? " checked" : "") + "><span>📅 Has an expiry date (FEFO) – Goods IN must type it, Goods OUT takes the earliest first</span></label>" +
      (!isNew ? '<label class="check"><input type="checkbox" name="active"' + (x.active === false ? "" : " checked") + "><span>In use (untick to hide it from Goods IN / OUT)</span></label>" : "") +
      '<div id="item-msg" class="banner bad" hidden></div>' +
      '<div class="btn-row">' + (!isNew && A.isAdmin && A.isAdmin() ? '<button type="button" class="btn bad" data-idel>Delete</button>' : "") + '<button type="button" class="btn" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>', function (box, close) {
      var f = box.querySelector("#item-form"), msg = f.querySelector("#item-msg");
      var typed = f.querySelector('[name="cbm"]').value;
      f.__cbm = function (ev) {
        var n = function (k) { return Number(f.querySelector('[name="' + k + '"]').value) || 0; }, c = f.querySelector('[name="cbm"]'), h = f.querySelector("#item-cbm"), v = sizeCbm({ l: n("l"), w: n("w"), h: n("h") });
        if (ev && ev.target === c && !c.readOnly) typed = c.value;
        if (v > 0) { c.readOnly = true; c.value = parseFloat(v.toFixed(6)); }
        else if (c.readOnly) { c.readOnly = false; c.value = typed; }
        var one = Number(c.value) || 0;
        h.textContent = one > 80 ? "⚠ " + c.value + " CBM for one package is very big – check the sizes (cm)." : v > 0 ? "Worked out from the sizes. To type the CBM yourself, clear a size." : "Type the sizes, or only the CBM. On Goods IN it is multiplied by the quantity.";
        h.classList.toggle("warnline", one > 80);
      };
      f.addEventListener("input", f.__cbm);
      f.__cbm();
      if (isNew && window.EZAI) EZAI.itemWire(f, cid);
      var del = f.querySelector("[data-idel]");
      f.querySelectorAll("[data-iscan]").forEach(function (isc) {
        isc.addEventListener("click", function () {
          var k = isc.getAttribute("data-iscan") === "code" ? "code" : "barcode";
          window.EZScan.open({ title: k === "code" ? "Scan the item code" : "Scan the item's barcode or QR", raw: true, onCode: function (c) {
            var t = String(c.text || "").split(/\s*\|\s*|[\r\n]+/)[0].trim();
            if (!t) throw new Error("Nothing read – try again.");
            if (/^https?:/i.test(t)) throw new Error("That is a link / app QR, not an item code.");
            if (k === "code" && c.code && c.code.kind === "pid") throw new Error("That is a Pallet ID – it belongs to one pallet. Scan the product's own code.");
            f.querySelector('[name="' + k + '"]').value = k === "code" ? t.toUpperCase() : t;
            return "✓ " + t;
          } });
        });
      });
      if (del) del.addEventListener("click", function () {
        if (!confirm("Delete item " + x.code + "? Notes already saved keep it.")) return;
        A.S.db().collection("whitems").doc(x.id).delete().then(function () { A.toast("Item deleted"); close(); }).catch(function (er) { msg.hidden = false; msg.textContent = er.message; });
      });
      f.addEventListener("submit", function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        var g = function (k) { var i = f.querySelector('[name="' + k + '"]'); return i ? i.value.trim() : ""; };
        var v = { customerId: cid, code: g("code").toUpperCase().replace(/\s+/g, "-"), name: g("name"), pkg: g("pkg"), per: Number(g("per")) > 1 ? Math.round(Number(g("per"))) : 0,
          l: Number(g("l")) || 0, w: Number(g("w")) || 0, h: Number(g("h")) || 0, barcode: g("barcode"), note: g("note"), rcv: "", exp: "", fefo: !!f.querySelector('[name="fefo"]').checked, active: isNew ? true : !!f.querySelector('[name="active"]').checked,
          at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid };
        v.cbm = Math.round((sizeCbm(v) || Number(g("cbm")) || 0) * 1e6) / 1e6;
        if (v.l < 0 || v.w < 0 || v.h < 0 || v.cbm < 0) { msg.hidden = false; msg.textContent = "Sizes and CBM can't be below 0."; return; }
        if (!v.code || !v.name) { msg.hidden = false; msg.textContent = "Please type the item code and the name."; return; }
        var dup = custItems(cid, true).filter(function (y) { return y.id !== x.id && String(y.code).toUpperCase() === v.code; })[0];
        if (dup) { msg.hidden = false; msg.textContent = "Code " + v.code + " is already used for " + dup.name + " – one code for one item."; return; }
        var bdup = v.barcode && custItems(cid, true).filter(function (y) { return y.id !== x.id && String(y.barcode || "").toUpperCase() === v.barcode.toUpperCase(); })[0];
        if (bdup) { msg.hidden = false; msg.textContent = "This barcode is already on " + bdup.code + " · " + bdup.name + " – one barcode for one item."; return; }
        f.querySelector("button[type=submit]").disabled = true;
        var ref = isNew ? A.S.db().collection("whitems").doc() : A.S.db().collection("whitems").doc(x.id);
        ref.set(v, { merge: true }).then(function () { A.toast("Item " + v.code + " saved"); close(); })
          .catch(function (er) { f.querySelector("button[type=submit]").disabled = false; msg.hidden = false; msg.textContent = /permission/i.test(er.message) ? "The new Firebase rules are not published yet – tell EZ Management." : er.message; });
      });
    });
  }

  function customerSheet(c, onSaved) {
    c = c || {};
    A.sheet('<h2 style="margin:0 0 12px">' + (c.id ? "Edit customer" : "New customer") + '</h2><form id="cust-form" class="stack" novalidate>' +
      A.field("name", "Customer / company name", "text", c.name || "", "required") +
      '<div class="grid2">' + A.field("contact", "Contact person", "text", c.contact || "", "") + A.field("phone", "Phone", "tel", c.phone || "", 'inputmode="tel"') + "</div>" +
      '<div class="grid2">' + A.field("email", "Email (optional)", "email", c.email || "", "") + A.field("crNo", "CR / Civil ID (optional)", "text", c.crNo || "", "") + "</div>" +
      A.field("address", "Address (optional)", "text", c.address || "", "") +
      // 8.9.92 company WhatsApp: goods notes go to the customer by themselves
      '<div class="wa-cbox"><b>💬 WhatsApp</b>' + A.field("waPhone", "WhatsApp number for goods notes (empty = the phone above)", "tel", c.waPhone || "", 'inputmode="tel" placeholder="965 5xxx xxxx"') +
      '<label class="check"><input type="checkbox" name="waAuto"' + (c.waAuto ? " checked" : "") + "><span>Send every Goods IN / OUT note to this customer on WhatsApp automatically</span></label>" +
      '<small class="sub">The PDF goes from the company WhatsApp right after the note is saved. The customer can also type STOCK to get their stock.</small></div>' +
      '<div class="field"><label for="f-cnotes">Notes (optional)</label><textarea id="f-cnotes" name="notes">' + e(c.notes || "") + "</textarea></div>" +
      (c.id ? '<label class="check"><input type="checkbox" name="active"' + (c.active === false ? "" : " checked") + "><span>Active customer</span></label>" : "") +
      (!c.id && window.EZCustOrders && EZCustOrders.canLogin() ? '<label class="check"><input type="checkbox" name="giveLogin"><span>🔑 Give this customer a login now (they see only their own goods)</span></label>' : "") +
      '<div id="cust-msg" class="banner bad" hidden></div>' +
      '<div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>', function (box, close) {
      box.querySelector("#cust-form").addEventListener("submit", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var f = ev.target, v = {};
        ["name", "contact", "phone", "email", "crNo", "address", "notes", "waPhone"].forEach(function (k) { var x = f.querySelector('[name="' + k + '"]'); v[k] = x ? x.value.trim() : ""; });
        v.waAuto = !!f.querySelector('[name="waAuto"]').checked;
        if (v.waAuto && String(v.waPhone || v.phone).replace(/\D/g, "").length < 8) { var mm = f.querySelector("#cust-msg"); mm.hidden = false; mm.textContent = "Type the customer's WhatsApp number (or phone) to send notes automatically."; return; }
        var gl = f.querySelector('[name="giveLogin"]'), lg = !!(gl && gl.checked);
        if (c.id) v.active = !!f.querySelector('[name="active"]').checked;
        else v.active = true;
        var msg = f.querySelector("#cust-msg");
        if (!v.name) { msg.hidden = false; msg.textContent = "Please enter the customer's name."; return; }
        var dup = W.customers.filter(function (x) { return x.id !== c.id && (x.name || "").trim().toLowerCase() === v.name.toLowerCase(); })[0];
        if (dup) { msg.hidden = false; msg.textContent = "There is already a customer called " + dup.name + "."; return; }
        f.querySelector("button[type=submit]").disabled = true;
        A.S.saveCustomer(c.id, v).then(function (id) {
          if (!c.id) W.customers.push(Object.assign({ id: id }, v));
          A.toast("Customer saved");
          close();
          if (onSaved) onSaved(id, v);
          if (lg) setTimeout(function () { EZCustOrders.addLogin(Object.assign({ id: id }, v)); }, 350);
        }).catch(function (x) { f.querySelector("button[type=submit]").disabled = false; msg.hidden = false; msg.textContent = x.message; });
      });
    });
  }


  // ------------------------------------------------------------------ 8.7.7 unsaved notes kept on the phone
  // EZ Management: "screen touched by accident, the app closed / went to the home screen – 10, 20 lines gone, we start again".
  // Every change on the Goods IN / OUT form is kept in this phone's storage (per person and per note) and comes back
  // when the form opens again – after the app closed, the phone restarted or someone tapped away. Cleared once saved or thrown away.
  var DRAFT_DAYS = 7;
  function dkFor(type, id, schedId) { return id ? "edit-" + id : schedId ? "sched-" + schedId : "new-" + (type === "out" ? "out" : "in"); }
  function dStore(k) { return "ezstaff-whdraft-" + ((A.st.user || {}).uid || "x") + "-" + k; }
  function getDraft(k) {
    try {
      var d = JSON.parse(localStorage.getItem(dStore(k)) || "null");
      if (d && d.at && Date.now() - d.at < DRAFT_DAYS * 864e5) return d;
      if (d) localStorage.removeItem(dStore(k));
    } catch (x) {}
    return null;
  }
  function dropDraft(k) { try { localStorage.removeItem(dStore(k)); } catch (x) {} }
  function allDrafts() {
    var out = [], pre = "ezstaff-whdraft-" + ((A.st.user || {}).uid || "x") + "-";
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (key && key.indexOf(pre) === 0) { var d = getDraft(key.slice(pre.length)); if (d) out.push(d); }
      }
    } catch (x) {}
    return out.sort(function (a, b) { return b.at - a.at; });
  }
  function lineHas(it) { return !!(it.desc || Number(it.qty) || it.stk || it.pid || it.code || Number(it.cbmIn) || Number(it.l)); }
  function draftLines(d) { return (d.items || []).filter(lineHas).length; }
  function draftTitle(d) {
    var c = findCust((d.f || {}).customerId);
    return (d.id ? "Changes to " + (d.no || "a note") : d.type === "out" ? "Goods OUT" : "Goods IN") + (c ? " · " + c.name : "");
  }
  function draftHref(d) { return d.id ? "#/wh/edit/" + d.id : d.sched ? "#/wh/draft/" + d.k : "#/wh/new/" + d.type; }
  function draftCard(list, big) {
    if (!list.length) return "";
    return '<div class="card wh-draft' + (big ? " big" : "") + '"><div class="eyebrow">📝 Not saved yet – kept on this phone</div>' + list.map(function (d) {
      return '<a class="wh-draft-row" href="' + draftHref(d) + '"><span><b>' + e(draftTitle(d)) + "</b><small>" + A.plural(draftLines(d), "line") +
        (d.ph && d.ph.length ? " · " + A.plural(d.ph.length, "photo") : "") + " · " + e(A.fmtDate(A.dateOf ? A.dateOf(d.at) : d.f.date)) + " " + e(hm(d.at)) + "</small></span><b class=\"wh-draft-go\">Continue →</b></a>";
    }).join("") + "</div>";
  }
  function hm(ms) { var t = new Date(ms); return ("0" + t.getHours()).slice(-2) + ":" + ("0" + t.getMinutes()).slice(-2); }

  var draftTimer = null;
  function saveSoon() {
    W.dirty = true;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraft, 400);
  }
  /** Writes the open form to this phone. Photos too while they fit; otherwise the lines are still kept. */
  function saveDraft() {
    clearTimeout(draftTimer);
    var f = document.getElementById("wh-form");
    if (!f || !W.dirty || !A) return;
    var k = f.getAttribute("data-dk"), v = {};
    ["date", "time", "warehouse", "customerId", "jobId", "vehicleNo", "containerNo", "customerRef", "driverSel", "driverName", "shelf", "notes", "otherName", "cbmTotal"].forEach(function (n) {
      var el = f.querySelector('[name="' + n + '"]');
      if (el) v[n] = el.value;
    });
    var items = readItems().map(function (it) {
      delete it.kept; // the saved line itself (8.9.225) is not part of the copy
      if (typeof it.put === "string") { try { it.put = JSON.parse(it.put); } catch (x) { delete it.put; } }
      return it;
    });
    var dph = {};
    items.forEach(function (it) { var dp = W.dph[it.key]; if (dp && (dp.add.length || dp.keep.length)) dph[it.key] = dp; });
    var lph = {};
    items.forEach(function (it) { var lp = W.lph[it.key]; if (lp && (lp.add.length || lp.keep.length)) lph[it.key] = lp; });
    var sig = W.pad && !W.pad.isEmpty() ? W.pad.toDataURL() : W.keepSig || "";
    var mv = f.getAttribute("data-id") ? findMove(f.getAttribute("data-id")) : null;
    var d = { v: 1, k: k, at: Date.now(), type: f.getAttribute("data-type"), id: f.getAttribute("data-id") || "", no: mv ? mv.no : "",
      sched: f.getAttribute("data-sched") || "", schedNo: (W.prefill || {}).schedNo || W.draftSchedNo || "",
      f: v, items: items, keep: W.ph.keep.slice(), ph: W.ph.add.slice(), dph: dph, lph: lph, sig: sig };
    if (!d.id && !items.some(lineHas) && !d.ph.length && !v.notes && !sig) { dropDraft(k); return; } // nothing typed yet
    var put = function (o) { localStorage.setItem(dStore(k), JSON.stringify(o)); };
    try { put(d); }
    catch (x) {
      // phone storage full (photos are big): keep the lines and the signature, the photos are taken again
      try {
        var cnt = function (o) { return Object.keys(o).reduce(function (a, kk) { return a + o[kk].add.length; }, 0); };
        var lean = Object.assign({}, d, { ph: [], dph: {}, lph: {}, photosLost: d.ph.length + cnt(dph) + cnt(lph) });
        put(lean);
      } catch (y) {}
    }
  }
  /** Leaving the form on purpose: ask first when it has lines. */
  function leaveForm(href) {
    var f = document.getElementById("wh-form"), k = f && f.getAttribute("data-dk");
    var n = readItems().filter(lineHas).length;
    if (!W.dirty || !n) { if (k) dropDraft(k); W.dirty = false; location.hash = href; return; }
    A.sheet('<h2>Leave this note?</h2><p class="sub" style="margin-top:0">' + A.plural(n, "line") + " typed and not saved.</p>" +
      '<div class="stack"><button class="btn primary" data-close>✏️ Keep working on it</button>' +
      '<button class="btn" data-lv="keep">Leave – keep it on this phone for later</button>' +
      '<button class="btn bad" data-lv="drop">🗑 Throw it away</button></div>', function (sh, close) {
      sh.addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-lv]");
        if (!b) return;
        saveDraft();
        if (b.getAttribute("data-lv") === "drop") dropDraft(k);
        W.dirty = false;
        close();
        location.hash = href;
      });
    });
  }

  // ------------------------------------------------------------------ events

  document.addEventListener("click", function (ev) {
    // 8.7.7: any tap that leaves the form (tab bar, back link, menu) first writes the note to the phone
    if (W.dirty && A && document.getElementById("wh-form") && ev.target.closest && ev.target.closest("a[href]")) saveDraft();
    var el = ev.target.closest("[data-wa]");
    if (!el || !A) return;
    var a = el.getAttribute("data-wa");
    if (a === "form-cancel") { ev.preventDefault(); leaveForm(el.getAttribute("href")); return; }
    if (a === "draft-drop") {
      A.sheet('<h2>Start fresh?</h2><p class="sub" style="margin-top:0">The unsaved note on this phone is thrown away.</p><div class="stack">' +
        '<button class="btn bad" data-df="1">🗑 Yes, start a new one</button><button class="btn" data-close>Keep it</button></div>', function (sh, close) {
        sh.querySelector("[data-df]").addEventListener("click", function () {
          var f = document.getElementById("wh-form");
          clearTimeout(draftTimer);
          if (f) dropDraft(f.getAttribute("data-dk"));
          W.dirty = false;
          close();
          A.route();
        });
      });
      return;
    }
    if (document.getElementById("wh-form") && el.closest("#wh-form")) saveSoon();
    if (a === "f-type") { W.f.type = el.getAttribute("data-v"); A.route(); }
    else if (a === "f-month") { W.f.month = el.getAttribute("data-v"); A.route(); }
    else if (a === "csv") csv();
    else if (a === "cr-p") { W.crep.period = el.getAttribute("data-v"); A.route(); }
    else if (a === "cs-pdf" || a === "cs-xls") { var csid = el.getAttribute("data-id"), csk = a === "cs-pdf" ? "pdf" : "xls", css = !!el.getAttribute("data-share"); EZInv.repOpts("Customer stock " + (csk === "pdf" ? "PDF" : "Excel"), function (op) { custStockFile(csid, csk, css, op); }); }
    else if (a === "cr-pdf" || a === "cr-share" || a === "cr-xlsx") custReport(el.getAttribute("data-id"), a === "cr-pdf" ? "pdf" : a === "cr-share" ? "share" : "xlsx");
    else if (a === "rep-day-pdf" || a === "rep-day-share") sendReport(dayReportData(), a === "rep-day-share");
    else if (a === "rep-month-pdf" || a === "rep-month-share") sendReport(monthReportData(el.getAttribute("data-m"), el.getAttribute("data-c")), a === "rep-month-share");
    else if (a === "stk-pick") pickStock();
    else if (a === "stk-scan") window.EZScan.open({ title: "Scan the pallet or the location", onCode: scanAdd });
    else if (a === "loc-scan") {
      var inp = el.closest(".wh-item-loc").querySelector('[data-k="loc"]');
      window.EZScan.open({ title: "Scan the location code", onCode: function (c) {
        if (c.kind !== "loc") throw new Error("That is not a location code.");
        notShelf(c.loc);
        var wsel = document.querySelector('#wh-form [name="warehouse"]');
        if (c.wh && wsel && wsel.value !== c.wh) throw new Error(c.loc + " is a location at " + whName(c.wh) + ", not " + whName(wsel.value) + ".");
        inp.value = c.loc;
        return "📍 " + c.loc;
      } });
    }
    else if (a === "pid-new") pidGive([el.closest(".wh-item")]);
    else if (a === "pid-scan") {
      var pin = el.closest(".wh-locrow").querySelector('[data-k="pid"]');
      window.EZScan.open({ title: "Scan the Pallet ID barcode", raw: true, onCode: function (c) {
        var t = c.code && c.code.kind === "pid" ? c.code.pid : c.text;
        if (c.code && (c.code.kind === "l" || c.code.kind === "n" || c.code.kind === "w") || /^https?:/i.test(t)) throw new Error("That is the app's QR code – scan the Pallet ID barcode, or type it.");
        var have = cleanPids(pin.value), x = cleanPids(t)[0];
        if (!x) throw new Error("Nothing read – try again.");
        var onLn = pidOnLine(x, pin.closest(".wh-item"));
        if (onLn) throw new Error("Pallet ID " + x + " is already on " + onLn + " – one Pallet ID is for one item only.");
        if (have.indexOf(x) >= 0) throw new Error("Pallet ID " + x + " is already on this line.");
        return pidInNotes(x, document.getElementById("wh-form").getAttribute("data-id")).then(function (n) {
          if (n) throw new Error("Pallet ID " + x + " is already used on " + n + " – one Pallet ID is for one item only.");
          have.push(x); pin.value = have.join(", "); pidWarn(pin); saveSoon();
          return "🏷️ " + x;
        });
      } });
    }
    else if (a === "shelf-scan") {
      var sin = document.getElementById("f-shelf");
      window.EZScan.open({ title: "Scan the shelf location code", onCode: function (c) {
        var wsel = document.querySelector('#wh-form [name="warehouse"]');
        sin.value = locFor(c, wsel && wsel.value);
        sin.placeholder = "e.g. A-01-02";
        setTimeout(function () { okShelf(wsel && wsel.value, sin.value, (document.querySelector('#wh-form [name="customerId"]') || {}).value, function (l) { if (sin.value !== l) { sin.value = l; sin.dispatchEvent(new Event("input", { bubbles: true })); } }); }, 250);
        return "📍 " + sin.value;
      } });
    }
    else if (a === "shelf-pick") {
      // 8.9.128: choose the shelf from the warehouse's shelves (like Warehouse capacity) instead of scanning
      var pin2 = document.getElementById("f-shelf"), wsel2 = document.querySelector('#wh-form [name="warehouse"]'), pw = wsel2 && wsel2.value;
      if (!pw) A.toast("Choose the warehouse first");
      else EZLocs.pick(pw, { need: totals(readItems()).cbm, cust: (document.querySelector('#wh-form [name="customerId"]') || {}).value || "", sub: "Goods IN · whole shipment", onPick: function (c) { pin2.value = c; pin2.placeholder = "e.g. A-01-02"; pin2.dispatchEvent(new Event("input", { bubbles: true })); A.toast("📍 " + c); } });
    }
    else if (a === "put-pick") {
      var pm = findMove(el.getAttribute("data-id"));
      if (pm) {
        var nn = shelvesOf(pm).filter(function (x) { return !x.loc; })[0];
        if (!nn) A.toast("Everything is on a shelf. Tap × on a shelf to take its goods off, then put them on the new shelf.", 6000);
        else EZLocs.pick(pm.warehouse, { need: nn.cbm, cust: pm.customerId || "", sub: (pm.no || "") + " · " + (pm.customerName || "") + " · not on a shelf yet", onPick: function (c) { setTimeout(function () { okShelf(pm.warehouse, c, pm.customerId, function (l) { putSheet(pm, l); }); }, 200); } });
      }
    }
    else if (a === "put-away") {
      var nm = findMove(el.getAttribute("data-id"));
      if (nm && !leftOf(nm).some(function (q) { return q > 0; })) A.toast("Everything is on a shelf. Tap × on a shelf to take its goods off, then put them on the new shelf.", 6000);
      else if (nm) window.EZScan.open({ title: "Scan the shelf location code", onCode: function (c) {
        var loc = locFor(c, nm.warehouse);
        setTimeout(function () { okShelf(nm.warehouse, loc, nm.customerId, function (l) { putSheet(nm, l); }); }, 200);
        return "";
      } });
    }
    else if (a === "shelf-del") { var dm = findMove(el.getAttribute("data-id")); if (dm) shelfDel(dm, el.getAttribute("data-loc")); }
    else if (a === "labels") window.EZScan.labels(findMove(el.getAttribute("data-id")));
    else if (a === "qm-fill") qmFill(el.getAttribute("data-id"));
    else if (a === "dmg-return") { W.dmgNext = true; if (location.hash === "#/wh/new/out") A.refresh(); else location.hash = "#/wh/new/out"; }
    else if (a === "dmg-pre") {
      var dn = el.closest(".wh-dmg").querySelector('[data-k="dmgNote"]'), tx = el.getAttribute("data-t");
      if (dn.value.indexOf(tx) < 0) dn.value = dn.value ? dn.value.replace(/[.\s]*$/, "") + ". " + tx : tx;
      var dty = el.closest(".wh-dmg").querySelector('[data-k="dmgType"]');
      if (dty && dty.selectedIndex === 0 && /crush|deform/i.test(tx)) dty.value = "Crushed / dented";
      else if (dty && /shrink/i.test(tx)) dty.value = "Torn / open packing";
      else if (dty && /leak|wet/i.test(tx)) dty.value = "Leaking";
      dn.dispatchEvent(new Event("input", { bubbles: true }));
    }
    else if (a === "dmg-rep") { var drm = findMove(el.getAttribute("data-id")); if (drm) dmgReport(drm); }
    else if (a === "item-add") {
      var box = document.getElementById("wh-items"), rows = box.querySelectorAll(".wh-item"), lastPkg = rows.length ? rows[rows.length - 1].querySelector('[data-k="pkg"]').value : "pallet";
      box.insertAdjacentHTML("beforeend", itemRow({ pkg: lastPkg }));
      box.lastElementChild.querySelector('[data-k="desc"]').focus();
      updateTotals();
    } else if (a === "fix-off") {
      var fr = el.closest(".wh-item"); setFix(fr, (W.savedLines || {})[fr.getAttribute("data-key")] ? autoCbm(readItems().filter(function (x) { return x.key === fr.getAttribute("data-key"); })[0]) : ""); W.dirty = true; fr.querySelector('[data-k="cbmIn"]').value = ""; updateTotals();
    } else if (a === "item-del") {
      var rowsAll = document.querySelectorAll("#wh-items .wh-item");
      if (rowsAll.length > 1) el.closest(".wh-item").remove();
      else el.closest(".wh-item").querySelectorAll("input").forEach(function (i) { i.value = ""; });
      updateTotals();
    } else if (a === "ph-del") {
      var pid = el.getAttribute("data-id");
      W.ph.keep = W.ph.keep.filter(function (x) { return x !== pid; });
      drawFormPhotos();
    } else if (a === "ph-del-new") {
      W.ph.add.splice(Number(el.getAttribute("data-i")), 1);
      drawFormPhotos();
    } else if (a === "lph-all") {
      var lm = findMove(el.getAttribute("data-id")), lit = lm && (lm.items || [])[Number(el.getAttribute("data-i"))];
      if (lit) { A.sheet("<h2>" + e(lit.desc || "Item") + '</h2><div class="wh-photos view">' + photoGrid(lit.photoIds || [], false) + '</div><div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Close</button></div>'); loadPhotos(document.body); }
    } else if (a === "lph-del" || a === "lph-del-new") {
      var lkey = el.closest(".wh-item").getAttribute("data-key"), lp = W.lph[lkey];
      if (a === "lph-del") { var lid = el.getAttribute("data-id"); lp.keep = lp.keep.filter(function (x) { return x !== lid; }); }
      else lp.add.splice(Number(el.getAttribute("data-i")), 1);
      drawLinePhotos(lkey);
    } else if (a === "dph-del" || a === "dph-del-new") {
      var key = el.closest(".wh-item").getAttribute("data-key"), dp = W.dph[key];
      if (a === "dph-del") { var did = el.getAttribute("data-id"); dp.keep = dp.keep.filter(function (x) { return x !== did; }); }
      else dp.add.splice(Number(el.getAttribute("data-i")), 1);
      drawDmgPhotos(key);
    } else if (a === "sig-clear") { if (W.pad) W.pad.clear(); }
    else if (a === "sig-redo") {
      el.parentNode.remove();
      document.getElementById("wh-sig").hidden = false;
      document.querySelector('[data-wa="sig-clear"]').hidden = false;
      W.pad = A.signaturePad(document.getElementById("wh-sig"));
      W.keepSig = "";
      document.querySelector("#wh-sig canvas").addEventListener("pointerup", function () { saveSoon(); });
    } else if (a === "cust-new" || a === "cust-new-inline") {
      customerSheet(null, function (id, v) {
        var sel = document.getElementById("f-customerId");
        if (a === "cust-new-inline" && sel) {
          sel.insertAdjacentHTML("beforeend", '<option value="' + e(id) + '">' + e(v.name) + "</option>");
          sel.value = id;
        } else if (a === "cust-new") location.hash = "#/wh/customer/" + id;
      });
    } else if (a === "sku-find") {
      if (!W.formCust) { A.toast("Choose the customer first"); return; }
      skuFind(el.closest(".wh-item"));
    } else if (a === "sku-scan") {
      if (!W.formCust) { A.toast("Choose the customer first"); return; }
      skuScan(el.closest(".wh-item"));
    } else if (a === "item-labels") {
      var lc = el.getAttribute("data-cid");
      window.EZScan.itemLabels(findCust(lc) || {}, custItems(lc));
    } else if (a === "item-new") {
      itemSheet(null, el.getAttribute("data-cid"));
    } else if (a === "item-in" || a === "item-out") {
      var ix2 = (W.items || []).filter(function (y) { return y.id === el.getAttribute("data-id"); })[0];
      if (ix2) (a === "item-in" ? itemReceive : itemRelease)(ix2);
    } else if (a === "item-edit") {
      var ix = (W.items || []).filter(function (y) { return y.id === el.getAttribute("data-id"); })[0];
      if (ix) itemSheet(ix, ix.customerId);
    } else if (a === "cust-edit") {
      customerSheet(findCust(el.getAttribute("data-id")), function () { A.refresh(); });
    } else if (a === "stock-wa") {
      var cs2 = findCust(el.getAttribute("data-id"));
      if (!cs2 || !window.EZWa) return;
      EZInv.repOpts("Stock report on WhatsApp", function (op) { EZWa.sendSheet({ to: cs2.waPhone || cs2.phone || "", ref: "Stock " + A.today(), fileName: cs2.name + " – stock " + A.today() + ".pdf",
        caption: "Dear " + cs2.name + ",\nYour stock report as on " + A.fmtDate(A.today()) + " is attached.\n\nType STOCK any time for your goods now.\nEZ Storage",
        params: [cs2.name, "your stock report", A.fmtDate(A.today())], make: function () { return stockBlob(cs2.id, op); } }); });
    } else if (a === "pdf-wa") {
      var mw = findMove(el.getAttribute("data-id"));
      if (!mw || !window.EZWa) return;
      var cw = findCust(mw.customerId) || {}, inW = mw.type === "in";
      EZInv.repOpts(mw.no + " PDF", function (op) { EZWa.sendSheet({ to: mw.customerPhone || cw.phone || "", ref: mw.no, fileName: mw.no + " " + (mw.customerName || "") + ".pdf",
        caption: "Dear " + (mw.customerName || "customer") + ",\n" + (inW ? "Goods received" : "Goods delivered") + " – " + mw.no + " dated " + A.fmtDate(mw.date) + " (" + (mw.warehouseName || "") + ").\nPlease find the note attached.\n\nEZ Storage",
        params: [mw.customerName || "customer", (inW ? "goods received note " : "delivery note ") + mw.no, A.fmtDate(mw.date)],
        make: function () { return pdfOf(mw, op).then(function (doc) { return doc.output("blob"); }); } }); }, true);
    } else if (a === "pdf" || a === "pdf-share") {
      var m = findMove(el.getAttribute("data-id"));
      if (!m) return;
      EZInv.repOpts(m.no + " PDF", function (op) {
        if (allPhotoIds(m).length) A.toast("Preparing PDF…");
        pdfOf(m, op).then(function (doc) {
          var blob = doc.output("blob"), name = m.no + " " + (m.customerName || "") + ".pdf";
          if (a === "pdf-share") A.shareFile(blob, name, m.no + " · " + (m.customerName || "")); else A.saveFile(blob, name);
        }).catch(function (x) { A.toast("Couldn't make the PDF: " + x.message); });
      }, true);
    } else if (a === "move-del") {
      var mid = el.getAttribute("data-id"), mv = findMove(mid);
      A.sheet('<h2 style="margin:0 0 8px">Delete ' + e(mv ? mv.no : "") + '?</h2><p class="sub">The note is removed for everyone. Its number is not used again.</p>' +
        '<div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="wh-del-go">Delete</button></div>', function (box, close) {
        box.querySelector("#wh-del-go").addEventListener("click", function () {
          guardMoves(mid, null).then(function () { return A.S.deleteMove(mid); }).then(function () { close(); A.toast("Note deleted"); location.hash = "#/wh"; }).catch(function (x) { A.toast(x.message, 9000); });
        });
      });
    }
  });

  document.addEventListener("click", function (ev) {
    var img = ev.target.closest && ev.target.closest(".wh-photos.view img[src]");
    if (!img || !A) return;
    if (A.photoViewer) { A.photoViewer(img.src, img.alt || "Photo"); return; }
    A.sheet('<img class="wh-ph-big" alt="Photo" src="' + img.src + '"><div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Close</button></div>');
  });

  document.addEventListener("change", function (ev) {
    var t = ev.target, k = t.getAttribute && t.getAttribute("data-wa-cr");
    if (k && W.crep && A) { W.crep[k] = t.value; A.route(); }
  });
  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (t.closest && t.closest("#wh-items") && /^(l|w|h|cbmIn)$/.test(t.getAttribute("data-k") || "")) t.closest(".wh-item").removeAttribute("data-usz");
    if (t.closest && t.closest("#wh-items") && /^(qty|l|w|h|cbmIn)$/.test(t.getAttribute("data-k") || "")) fixTyped(t.closest(".wh-item"), t.getAttribute("data-k"), t);
    if (t.closest && (t.closest("#wh-items") || t.id === "wh-cbmtot")) updateTotals();
    else if (t.getAttribute && t.getAttribute("data-wf") === "q") {
      W.f.q = t.value;
      clearTimeout(W.qt);
      W.qt = setTimeout(function () { A.route(); var i = document.querySelector('[data-wf="q"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 350);
    } else if (t.getAttribute && t.getAttribute("data-wa-input") === "iq") {
      W.iq = t.value;
      clearTimeout(W.qt);
      W.qt = setTimeout(function () { A.route(); var i = document.querySelector('[data-wa-input="iq"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 350);
    } else if (t.getAttribute && t.getAttribute("data-wa-input") === "mq") {
      W.mq = t.value;
      clearTimeout(W.qt);
      W.qt = setTimeout(function () { A.route(); var i = document.querySelector('[data-wa-input="mq"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 350);
    } else if (t.getAttribute && t.getAttribute("data-wa-input") === "cq") {
      W.cq = t.value;
      clearTimeout(W.qt);
      W.qt = setTimeout(function () { A.route(); var i = document.querySelector('[data-wa-input="cq"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 350);
    }
  });

  document.addEventListener("change", function (ev) {
    if (ev.target.id === "f-customerId") { var js = document.getElementById("f-jobId"); if (js) js.innerHTML = jobOptions(ev.target.value, ""); W.formCust = ev.target.value; skuRefresh(); var qf0 = document.getElementById("qm-fill"); if (qf0) qf0.innerHTML = ""; joSync(); }
    if (ev.target.id === "f-jobId") { var qf = document.getElementById("qm-fill"); if (qf) qf.innerHTML = qmFillBox(ev.target.value); joSync();
      var jx = W.jobs.filter(function (j) { return j.id === ev.target.value; })[0], fw = document.getElementById("f-warehouse"), ff = document.getElementById("wh-form");
      // the job order also says the warehouse (containers → Open Yard); only on a new Goods IN, and it can still be changed
      if (jx && window.EZJobs && EZJobs.isSet(jx) && jx.warehouse && fw && ff && ff.getAttribute("data-type") === "in" && !ff.getAttribute("data-id") && fw.value !== jx.warehouse && [].some.call(fw.options, function (o) { return o.value === jx.warehouse; })) { fw.value = jx.warehouse; fw.dispatchEvent(new Event("change", { bubbles: true })); A.toast("Warehouse: " + whName(jx.warehouse)); }
    }
    var t = ev.target;
    if (t.getAttribute && t.getAttribute("data-k") === "sku" && t.closest(".wh-item")) {
      skuFill(t.closest(".wh-item"), t.value);
      var cb = t.closest(".wh-item").querySelector('[data-k="code"]'); if (cb && !t.value) { cb.value = ""; codeHint(t.closest(".wh-item")); }
      return;
    }
    if (t.getAttribute && t.getAttribute("data-k") === "code" && t.closest("#wh-items")) { syncCode(t.closest(".wh-item")); return; }
    if (t.hasAttribute && t.hasAttribute("data-wh-alist")) { setAutoList(t); return; }
    if (t.getAttribute && t.getAttribute("data-wa-file") === "line" && t.files && t.files.length) {
      var lkey = t.closest(".wh-item").getAttribute("data-key"), lp = W.lph[lkey], lfiles = Array.prototype.slice.call(t.files);
      var lroom = MAX_LINE_PHOTOS - lp.keep.length - lp.add.length;
      if (lfiles.length > lroom) A.toast("Up to " + MAX_LINE_PHOTOS + " photos for each item");
      lfiles.slice(0, Math.max(0, lroom)).reduce(function (ch, f) {
        return ch.then(function () { return A.compressImage(f, 1280, 300000).then(function (d) { lp.add.push(d); drawLinePhotos(lkey); }); });
      }, Promise.resolve()).then(function () { if (window.EZAI && lroom > 0) EZAI.photo(lkey, lp.add); }).catch(function (x) { A.toast(x.message); });
      t.value = "";
      return;
    }
    if (t.getAttribute && t.getAttribute("data-wa-file") === "dmg" && t.files && t.files.length) {
      var dkey = t.closest(".wh-item").getAttribute("data-key"), dp = W.dph[dkey], dfiles = Array.prototype.slice.call(t.files);
      var droom = MAX_DMG_PHOTOS - dp.keep.length - dp.add.length;
      if (dfiles.length > droom) A.toast("Up to " + MAX_DMG_PHOTOS + " damage photos per line");
      dfiles.slice(0, Math.max(0, droom)).reduce(function (ch, f) {
        return ch.then(function () { return A.compressImage(f, 1280, 300000).then(function (d) { dp.add.push(d); drawDmgPhotos(dkey); }); });
      }, Promise.resolve()).catch(function (x) { A.toast(x.message); });
      t.value = "";
      return;
    }
    if (t.getAttribute && t.getAttribute("data-wa-day")) { W.day = t.value || A.today(); A.route(); return; }
    if (t.getAttribute && t.getAttribute("data-wr")) {
      var parts = (location.hash.split("/").slice(2)), mk = parts[1] || A.lastMonths(1)[0], cc = parts[2] || "all", wr = t.getAttribute("data-wr");
      if (wr === "month") mk = t.value; else if (wr === "cust") cc = t.value; else { W.rwh = t.value; A.route(); return; }
      location.hash = "#/wh/reports/" + mk + "/" + cc;
      return;
    }
    if (t.id === "f-driverSel") {
      var dn = document.getElementById("f-driverName");
      dn.hidden = t.value !== "cust";
      if (t.value === "cust") dn.focus();
      return;
    }
    if (t.getAttribute && t.getAttribute("data-k") === "dmg") {
      var drow = t.closest(".wh-item");
      drow.classList.toggle("damaged", t.checked);
      drow.querySelector(".wh-dmg").hidden = !t.checked;
      if (t.checked) {
        var dqi = drow.querySelector('[data-k="dmgQty"]');
        if (!dqi.value) dqi.focus();
      }
      updateTotals();
      return;
    }
    if (t.getAttribute && t.getAttribute("data-wa-file") && t.files && t.files.length) {
      var files = Array.prototype.slice.call(t.files), room = MAX_PHOTOS - W.ph.keep.length - W.ph.add.length;
      if (files.length > room) A.toast("Up to " + MAX_PHOTOS + " photos per note");
      files.slice(0, Math.max(0, room)).reduce(function (ch, f) {
        return ch.then(function () { return A.compressImage(f, 1280, 300000).then(function (d) { W.ph.add.push(d); drawFormPhotos(); }); });
      }, Promise.resolve()).catch(function (x) { A.toast(x.message); });
      t.value = "";
      return;
    }
    if (t.getAttribute && t.getAttribute("data-k") === "pid" && t.closest("#wh-items")) { pidWarn(t); return; }
    if (t.getAttribute && t.getAttribute("data-k") === "pkg" && t.closest("#wh-items")) {
      // fill the usual size for this package when the boxes are empty
      var p = PKGS.filter(function (x) { return x[0] === t.value; })[0], row = t.closest(".wh-item");
      if (p && p[2][2] !== "" && ["l", "w", "h", "cbmIn"].every(function (k) { return !row.querySelector('[data-k="' + k + '"]').value; })) row.setAttribute("data-usz", "");
      if (p) ["l", "w", "h"].forEach(function (k, i) { var inp = row.querySelector('[data-k="' + k + '"]'); if (!inp.value && p[2][i] !== "") inp.value = p[2][i]; });
      var perL = row.querySelector(".wh-per"); if (perL) { perL.hidden = t.value !== "pq"; if (perL.hidden) perL.querySelector("input").value = ""; else perL.querySelector("input").focus(); }
      var ql = row.querySelector("[data-qlab]"); if (ql) ql.textContent = t.value === "pq" ? "Pcs" : "Qty";
      updateTotals();
    } else if (t.getAttribute && (t.getAttribute("data-wf") === "wh" || t.getAttribute("data-wf") === "cust")) {
      W.f[t.getAttribute("data-wf")] = t.value;
      A.route();
    }
  });

  // 8.7.7: typing on the form is kept on the phone; leaving the app (home button, a call, the screen off) writes it at once
  function formEv(ev) { if (A && ev.target && ev.target.closest && ev.target.closest("#wh-form")) saveSoon(); }
  document.addEventListener("input", formEv);
  document.addEventListener("change", formEv);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") saveDraft(); });
  window.addEventListener("pagehide", saveDraft);

  document.addEventListener("submit", function (ev) {
    if (ev.target.id === "wh-form") { ev.preventDefault(); submitForm(ev.target); }
  });

  // ------------------------------------------------------------------ registration

  /** 8.9.153 (AI): goods lines from outside the form – the first empty line is replaced */
  /** 8.9.156: next free code for a customer that has no codes of its own, e.g. OTIS-001 (only a suggestion – the person can type another) */
  function codePrefix(cid) { return String((findCust(cid) || {}).name || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").trim().split(/\s+/)[0].slice(0, 8) || "ITEM"; }
  function nextCode(cid, skip) {
    var used = {}, n = 0, c, p = codePrefix(cid);
    custItems(cid, true).forEach(function (x) { used[String(x.code).toUpperCase()] = 1; });
    (skip || []).forEach(function (x) { used[String(x).toUpperCase()] = 1; });
    do { n++; c = p + "-" + ("00" + n).slice(-Math.max(3, String(n).length)); } while (used[c]);
    return c;
  }
  /** 8.9.156: saves new items read from a list (checked and ticked by the person). Codes must be new for this customer – never changes an existing item. */
  function addItems(cid, list) {
    var seen = {}, bad = "", col = A.S.db().collection("whitems");
    custItems(cid, true).forEach(function (x) { seen[String(x.code).toUpperCase()] = 1; });
    list = list.map(function (l) { return { customerId: cid, code: String(l.code || "").trim().toUpperCase().replace(/\s+/g, "-"), name: String(l.name || "").trim(), pkg: l.pkg || "other", per: l.per > 1 ? Math.round(l.per) : 0,
      l: l.l || 0, w: l.w || 0, h: l.h || 0, cbm: Math.round(sizeCbm(l) * 1e6) / 1e6, barcode: "", note: "", rcv: "", exp: "", fefo: !!l.fefo, active: true, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }; });
    list.forEach(function (v) {
      if (bad) return;
      if (!v.code || !v.name) bad = "Every ticked item needs a code and a name.";
      else if (v.code.length > 40) bad = "Code " + v.code + " is too long (40 letters at most).";
      else if (seen[v.code]) bad = "Code " + v.code + " is used two times – one code for one item.";
      seen[v.code] = 1;
    });
    if (bad) return Promise.reject(new Error(bad));
    var run = Promise.resolve();
    for (var i = 0; i < list.length; i += 400) (function (part) {
      run = run.then(function () { var b = A.S.db().batch(); part.forEach(function (v) { b.set(col.doc(), v); }); return b.commit(); });
    })(list.slice(i, i + 400));
    return run;
  }
  function addLines(list) {
    var box = document.getElementById("wh-items");
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll(".wh-item"), function (r) {
      var d = W.lph[r.getAttribute("data-key")] || { keep: [], add: [] };
      var used = Array.prototype.some.call(r.querySelectorAll("input[data-k], textarea[data-k]"), function (i) { return i.type === "checkbox" ? i.checked : i.type !== "hidden" && i.getAttribute("data-k") !== "mfg" && i.value.trim(); });
      if (!used && !d.keep.length && !d.add.length) r.remove();
    });
    box.insertAdjacentHTML("beforeend", list.map(itemRow).join(""));
    syncCodes();
    updateTotals();
  }
  /** the goods names already used for a customer (newest first), so AI writes the same item the same way */
  function custNames(cid) {
    var seen = {}, out = [];
    if (cid) W.moves.filter(function (m) { return m.customerId === cid && m.type === "in"; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).forEach(function (m) {
      (m.items || []).forEach(function (it) { var k = String(it.desc || "").trim(), l = k.toLowerCase(); if (k && !seen[l] && out.length < 80) { seen[l] = 1; out.push(k); } });
    });
    return out;
  }
  window.EZWh = { pkgKey: pkgKey, autoSend: autoSend, stkLine: function (b) { return { desc: b.desc, pkg: b.pkg, loc: b.loc, exp: b.exp || "", stk: b.ik, sku: b.sku || "", per: b.per > 1 ? b.per : "", l: b.l || "", w: b.w || "", h: b.h || "", cbmStk: stkEa(b), cbmEa: !b.l && b.qty > 0 ? Math.round(b.cbm / b.qty * 1e6) / 1e6 : "", avail: EZInv.fq(b.qty, b.per) }; }, looksPid: looksPid, pidFmtsOf: pidFmtsOf, pidReserve: function (f, k) { A = A || window.EZApp; return pidReserve(f, k); }, pidFree: pidFree, pidBatches: function (f) { A = A || window.EZApp; return pidBatches(f); }, pidFmt: pidFmt, pidNo: pidNo, pidNext: function (x) { A = A || window.EZApp; return pidNext(x); }, aiCfg: function () { return W.aiCfg; }, addLines: addLines, custNames: custNames, custItems: custItems, nextCode: nextCode, addItems: addItems, touch: function () { updateTotals(); }, linePhotos: function (k) { return (W.lph[k] || { add: [] }).add; }, shelfMax: function () { return W.shelfMax || 8; }, capOpen: function (wh) { var t = (W.capOpen || {})[wh] || ""; return t && t >= window.EZApp.today() ? t : ""; }, clearStock: function () { W.istk = null; W.cstk = null; }, customers: function () { return W.customers; }, jobs: function () { return W.jobs; }, prefill: function (p) { W.prefill = p; }, noteById: function (id) { A = A || window.EZApp; return noteById(id); }, scanAdd: function (c) { A = A || window.EZApp; return scanAdd(c); }, palletByPid: function (c) { A = A || window.EZApp; return palletByPid(c); }, palletByCode: function (c) { A = A || window.EZApp; return palletByCode(c); }, pidFor: function (m, l, n) { A = A || window.EZApp; return pidFor(m, l, n); }, pkgName: pkgName, itemsOn: function () { A = A || window.EZApp; return itemsOn(); } };
  (window.EZModules = window.EZModules || []).push({
    /** Dashboard: today's goods IN / OUT per warehouse and the latest notes. */
    dash: function () {
      A = window.EZApp;
      if (!A.hasWh()) return null;
      var day = A.today(), list = W.moves.filter(function (m) { return m.date === day; }), sites = {};
      var add = function (m) {
        var s = sites[m.warehouse] = sites[m.warehouse] || { inN: 0, outN: 0, inCbm: 0, outCbm: 0 }, t = m.totals || {};
        if (m.type === "in") { s.inN++; s.inCbm += Number(t.cbm) || 0; } else { s.outN++; s.outCbm += Number(t.cbm) || 0; }
      };
      list.forEach(add);
      var ins = list.filter(function (m) { return m.type === "in"; }), outs = list.filter(function (m) { return m.type !== "in"; });
      var cbm = function (l) { return l.reduce(function (a, m) { return a + (Number((m.totals || {}).cbm) || 0); }, 0); };
      var pcs = function (l) { return l.reduce(function (a, m) { return a + (Number((m.totals || {}).qty) || 0); }, 0); };
      return {
        tiles: [{ key: "in", label: "Goods IN today", value: n3(cbm(ins)), unit: "CBM", note: A.plural(ins.length, "note") + " · " + pcs(ins) + " pcs", href: "#/wh", icon: "box", tone: "in" },
          { key: "out", label: "Goods OUT today", value: n3(cbm(outs)), unit: "CBM", note: A.plural(outs.length, "note") + " · " + pcs(outs) + " pcs", href: "#/wh", icon: "box", tone: "out" }],
        sites: sites,
        feed: list.map(function (m) {
          return { at: m.createdAt || 0, time: m.time || "", icon: m.type === "in" ? "▼" : "▲", tone: m.type === "in" ? "in" : "out",
            text: (m.type === "in" ? "Goods IN " : "Goods OUT ") + (m.no || "") + " · " + (m.customerName || "") + " · " + n3((m.totals || {}).cbm) + " CBM", href: "#/wh/m/" + m.id };
        }),
        quick: [{ href: "#/wh/new/in", label: "Goods IN", icon: "plus" }, { href: "#/wh/new/out", label: "Goods OUT", icon: "plus" }]
      };
    },
    /** 8.7.7: unsaved Goods IN / OUT notes on this phone, on Home / the dashboard, so nobody has to start again. */
    banners: function () {
      A = window.EZApp;
      if (!A.hasWh()) return "";
      return draftCard(allDrafts(), false);
    },
    pages: {
      wh: function (parts) {
        A = window.EZApp;
        if (!A.hasWh()) return '<div class="card empty"><b>Warehouse is not switched on for your account</b>Ask the admin to tick Warehouse IN/OUT for you on the People page.</div>';
        // parts: ["wh", sub, id, extra] from #/wh/sub/id/extra
        var sub = parts[1] || "";
        if (sub === "new") return viewForm(parts[2], null, parts[3]);
        if (sub === "edit") return viewForm(null, parts[2]);
        if (sub === "draft") return viewForm(null, null, null, parts[2]);
        if (sub === "m") return viewMove(parts[2]);
        if (sub === "customers") return viewCustomers();
        if (sub === "customer") return viewCustomer(parts[2]);
        if (sub === "items") return parts[2] ? viewItems(parts[2], parts[3]) : viewItemMaster();
        if (sub === "reports") return viewReports(parts[2], parts[3]);
        return viewList();
      }
    },
    afterRender: function () {
      if (!W.itemsUnsub && itemsOn()) watchItems(); // 8.9.172 the owner can be known only after the settings arrived
      W.live = false;
      var form = document.getElementById("wh-form");
      if (form) {
        var mv = form.getAttribute("data-id") ? findMove(form.getAttribute("data-id")) : null;
        W.ph = { keep: mv ? (mv.photoIds || []).slice() : [], add: [] };
        var rs = W.restore;
        if (rs) {
          // photos from the unsaved copy: new ones, and for a saved note the ones still kept
          if (rs.keep) W.ph.keep = rs.keep.slice();
          W.ph.add = (rs.ph || []).slice();
          Object.keys(rs.dph || {}).forEach(function (k) { if (W.dph[k]) W.dph[k] = { keep: (rs.dph[k].keep || []).slice(), add: (rs.dph[k].add || []).slice() }; });
          Object.keys(rs.lph || {}).forEach(function (k) { if (W.lph[k]) W.lph[k] = { keep: (rs.lph[k].keep || []).slice(), add: (rs.lph[k].add || []).slice() }; });
          W.restore = null;
        }
        drawFormPhotos();
        Object.keys(W.dph).forEach(drawDmgPhotos);
        Object.keys(W.lph).forEach(drawLinePhotos);
      }
      loadPhotos(document.getElementById("main"));
      var host = document.getElementById("wh-sig");
      W.pad = host && !host.hidden ? A.signaturePad(host) : null;
      if (W.pad && form) host.querySelector("canvas").addEventListener("pointerup", function () { saveSoon(); });
      if (document.getElementById("wh-items")) updateTotals();
      if (form) { syncCodes(); W.live = true; }
    },
    // keep a half-filled note on screen while new data arrives
    holdRefresh: function (hash) { return /^#\/wh\/(new|edit|draft)\b/.test(hash); },
    subscribe: function (st, add) {
      A = window.EZApp;
      W.loaded = false;
      W.moves = [];
      W.customers = [];
      W.history = {};
      if (!A.hasWh()) return;
      var now = new Date(), from = new Date(now.getFullYear(), now.getMonth() - 2, 1);
      var fromIso = from.getFullYear() + "-" + ("0" + (from.getMonth() + 1)).slice(-2) + "-01";
      add(A.S.watchCustomers(function (list) { W.customers = list; A.refresh(); }));
      add(A.S.db().collection("settings").doc("appcfg").onSnapshot(function (s) {
        var d = s.exists ? s.data() : {}, f = d.whFormat || "", im = d.items || "off", tl = d.itemsTl === true; // 8.9.200 Team Leaders too
        W.shelfMax = Number(d.shelfMax) > 0 ? Number(d.shelfMax) : 8; // 8.9.15 CBM limit per shelf / pallet
        W.capOpen = d.capOpen || {}; // 8.9.212 warehouses where the shelf limit is off for a short time {whId: last day}
        W.pidFmts = Array.isArray(d.pidFmts) ? d.pidFmts : []; W.pidOld = Array.isArray(d.pidOld) ? d.pidOld : []; W.pidMust = d.pidMust === true; // 8.9.173 every Goods IN line needs a Pallet ID
        var ai = JSON.stringify(d.ai || {}), aiNew = ai !== JSON.stringify(W.aiCfg || {}); // 8.9.153 AI on / off (App settings)
        W.aiCfg = d.ai || {};
        if (f !== W.fmt || im !== W.itemsMode || tl !== !!W.itemsTl || aiNew || (d.itemsAuto === true) !== !!W.itemsAuto) { W.itemsAuto = d.itemsAuto === true; W.fmt = f; W.itemsMode = im; W.itemsTl = tl; watchItems(); A.refresh(); }
      }, function () {}));
      add(function () { if (W.itemsUnsub) { W.itemsUnsub(); W.itemsUnsub = null; } W.items = []; W.itemsUp = false; });
      add(A.S.db().collection("jobs").onSnapshot(function (s) { W.jobs = s.docs.map(function (d) { var j = d.data(); j.id = d.id; return j; }); }, function () {}));
      add(A.S.watchMoves(fromIso, function (list, err) { W.moves = list; W.err = err ? err.message : null; W.loaded = true; W.history = {}; W.months = {}; A.refresh(); }));
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
