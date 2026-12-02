/*
 * Customer movement ledger (7.10, owner only): the owner's own long-term record of every customer's goods IN and OUT,
 * month by month and job order by job order (job order numbers from QuickMove, typed). Meant for entering past
 * movements as well as new ones; every entry can be edited or deleted. Balances run from the first entry ever:
 * opening (everything before the month) + IN − OUT = closing, in pieces and CBM.
 * ledger/{id}: customerId (warehouse customer, optional), customerName, custKey, jobNo, date, type in|out, ref, desc, unit, qty, cbm, notes,
 *   createdAt/By, updatedAt/By. Rules: the owner only (isOwner()).
 * Routes: #/ledger (month summary of all customers), #/ledger/c/<custKey>[/<yyyy-mm>] (customer statement), #/ledger/new[/<custKey>[/<jobNo>]],
 *   #/ledger/edit/<id>. PDFs EZPdf.buildLedger (one customer's month) and EZPdf.buildLedgerSummary (all customers).
 */
(function () {
  "use strict";
  var A = null;
  var L = { list: [], loaded: false, month: "", find: "", job: "all" };
  var UNITS = ["pcs", "cartons", "pallets", "boxes", "bags", "rolls", "drums", "containers", "kg", "other"];

  function e(s) { return A.esc(s); }
  function user() { return A.st.user || {}; }
  function db() { return A.S.db(); }
  function now() { return Date.now(); }
  function owner() { return A.canPeople && A.canPeople(); }
  function mine() { return owner(); } // the owner only – nobody else can open it (owner's choice)
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function q0(x) { var v = Math.round((Number(x) || 0) * 100) / 100; return String(v); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function month() { return L.month || A.monthOf(A.today()); }
  /** the customer's key: a picked customer, or earlier entries with the same name (typed or picked), so one customer never splits in two */
  function keyFor(name, id) {
    var n = String(name || "").trim().toLowerCase();
    if (!id && n) {
      var c = customers().filter(function (x) { return (x.name || "").trim().toLowerCase() === n; })[0];
      if (c) id = c.id;
    }
    if (id) return keyOf("", id);
    var old = L.list.filter(function (r) { return (r.customerName || "").trim().toLowerCase() === n; })[0];
    return old ? old.custKey : keyOf(name, "");
  }
  function keyOf(name, id) { return id ? "c:" + id : "n:" + String(name || "").trim().toLowerCase().replace(/\s+/g, " "); }
  function customers() { return window.EZWh && window.EZWh.customers ? window.EZWh.customers().filter(function (c) { return c.active !== false; }) : []; }
  function addMonths(mk, n) { var y = Number(mk.slice(0, 4)), m = Number(mk.slice(5, 7)) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + "-" + ("0" + (m + 1)).slice(-2); }
  function sortE(l) { return l.slice().sort(function (a, b) { return (a.date || "").localeCompare(b.date || "") || (a.type === b.type ? 0 : a.type === "in" ? -1 : 1) || (a.createdAt || 0) - (b.createdAt || 0); }); }
  function find(id) { return L.list.filter(function (x) { return x.id === id; })[0] || null; }
  function custName(k) { var x = L.list.filter(function (r) { return r.custKey === k; })[0]; if (x) return x.customerName || ""; var c = customers().filter(function (c2) { return keyOf("", c2.id) === k; })[0]; return c ? c.name : ""; }
  function sign(r) { return r.type === "out" ? -1 : 1; }

  /** balances of a set of entries for a month: opening (before), in, out, closing – qty and CBM */
  function bal(entries, mk) {
    var b = { oq: 0, oc: 0, iq: 0, ic: 0, xq: 0, xc: 0 };
    entries.forEach(function (r) {
      var mo = (r.date || "").slice(0, 7), q = Number(r.qty) || 0, c = Number(r.cbm) || 0;
      if (mo < mk) { b.oq += sign(r) * q; b.oc += sign(r) * c; }
      else if (mo === mk) { if (r.type === "out") { b.xq += q; b.xc += c; } else { b.iq += q; b.ic += c; } }
    });
    b.cq = b.oq + b.iq - b.xq; b.cc = b.oc + b.ic - b.xc;
    return b;
  }
  function custs() {
    var m = {};
    L.list.forEach(function (r) { (m[r.custKey] = m[r.custKey] || { key: r.custKey, name: r.customerName || "", list: [] }).list.push(r); });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  }
  function jobsOf(list) {
    var m = {};
    list.forEach(function (r) { var j = r.jobNo || "—"; (m[j] = m[j] || []).push(r); });
    return Object.keys(m).sort().map(function (j) { return { jobNo: j, list: m[j] }; });
  }
  function monthsOf(list) {
    var s = {}; list.forEach(function (r) { if (r.date) s[r.date.slice(0, 7)] = 1; });
    s[A.monthOf(A.today())] = 1;
    return Object.keys(s).sort().reverse();
  }
  function monthPick(list, mk, attr) {
    return '<select ' + attr + ' aria-label="Month">' + monthsOf(list).map(function (k) { return '<option value="' + k + '"' + (k === mk ? " selected" : "") + ">" + e(A.monthLabel(k)) + "</option>"; }).join("") + "</select>";
  }
  function balCells(b) {
    return '<td class="num">' + q0(b.oq) + "<small>" + n3(b.oc) + '</small></td><td class="num in">' + (b.iq ? "+" + q0(b.iq) : "–") + "<small>" + (b.ic ? n3(b.ic) : "") + '</small></td>' +
      '<td class="num out">' + (b.xq ? "−" + q0(b.xq) : "–") + "<small>" + (b.xc ? n3(b.xc) : "") + '</small></td><td class="num"><b>' + q0(b.cq) + "</b><small>" + n3(b.cc) + "</small></td>";
  }

  // ------------------------------------------------------------------ month summary (all customers)

  function viewList() {
    if (!mine()) return '<div class="card empty"><b>This record is private to the owner.</b></div>';
    var mk = month(), q = L.find.toLowerCase();
    var cs = custs().filter(function (c) { return !q || c.name.toLowerCase().indexOf(q) >= 0 || c.list.some(function (r) { return (r.jobNo || "").toLowerCase().indexOf(q) >= 0; }); });
    var tot = { oq: 0, oc: 0, iq: 0, ic: 0, xq: 0, xc: 0, cq: 0, cc: 0 }, rows = [];
    cs.forEach(function (c) {
      var b = bal(c.list, mk);
      if (!b.oq && !b.oc && !b.iq && !b.xq && !b.ic && !b.xc) return; // nothing stored, nothing moved
      Object.keys(tot).forEach(function (k) { tot[k] += b[k]; });
      rows.push({ c: c, b: b, jobs: jobsOf(c.list).length });
    });
    var h = back("#/more", "More") + '<div class="spread"><h1>Customer movement ledger</h1><a class="btn small primary" href="#/ledger/new">+ Add movements</a></div>' +
      '<div class="card stack led-imp"><b>📥 Import from QuickMove</b><span class="sub" style="margin:0">Upload a QuickMove IN / OUT report (Excel, CSV or a Word table). The app reads every line, matches the customers and job orders, and skips lines that are already here – uploading the same report twice never counts twice.</span>' +
      '<label class="btn small primary" style="align-self:flex-start">📥 Upload report<input type="file" accept=".xlsx,.csv,.txt,.docx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document" data-la-imp="1" hidden></label></div>' +
      '<p class="sub">🔒 Only you can see this. Each customer\'s goods IN and OUT by job order, month by month – type past months too.</p>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:10px"><button class="btn small" data-la="mo" data-v="-1" aria-label="Previous month">‹</button>' +
      monthPick(L.list, mk, 'data-la-month="1"') + '<button class="btn small" data-la="mo" data-v="1" aria-label="Next month">›</button>' +
      '<input type="search" class="wh-search" style="flex:1;min-width:160px" placeholder="Search customer or job order…" data-la-find="1" value="' + e(L.find) + '"></div>' +
      '<div class="kpis">' + A.kpi("Customers", rows.length, "", e(A.monthLabel(mk))) + A.kpi("IN this month", n3(tot.ic), "CBM", q0(tot.iq) + " pcs") +
      A.kpi("OUT this month", n3(tot.xc), "CBM", q0(tot.xq) + " pcs") + A.kpi("In store at month end", n3(tot.cc), "CBM", q0(tot.cq) + " pcs") + "</div>";
    if (!rows.length) {
      h += '<div class="card empty"><b>' + (L.loaded ? (L.list.length ? "Nothing in store or moved in " + e(A.monthLabel(mk)) : "No movements yet") : "Loading…") + "</b>" +
        (L.loaded && !L.list.length ? "Tap + Add movements and type each customer's IN and OUT, with the QuickMove job order number." : "") + "</div>";
    } else {
      h += '<div class="card flush table-wrap"><table class="table led-tab"><thead><tr><th>Customer</th><th class="num">Opening<small>pcs / CBM</small></th><th class="num">IN</th><th class="num">OUT</th><th class="num">Closing</th></tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr data-href="#/ledger/c/' + e(encodeURIComponent(r.c.key)) + "/" + mk + '"><td><b>' + e(r.c.name) + '</b><small>' + r.jobs + " job order" + (r.jobs > 1 ? "s" : "") + "</small></td>" + balCells(r.b) + "</tr>";
        }).join("") +
        '<tr class="tot"><td><b>Total</b></td>' + balCells(tot) + "</tr></tbody></table></div>";
      h += '<div class="btn-row" style="margin-top:14px">' + (A.canShare() ? '<button class="btn good" data-la="sum-share">' + (A.ICON.whatsapp || "") + "Share month summary</button>" : "") +
        '<button class="btn" data-la="sum-pdf">⬇ Month summary PDF</button><button class="btn" data-la="xlsx">Excel (all entries)</button></div>';
    }
    L.rows = rows;
    return h;
  }

  // ------------------------------------------------------------------ one customer: month statement by job order

  function viewCust(key, mk) {
    if (!mine()) return '<div class="card empty"><b>This record is private to the owner.</b></div>';
    mk = mk || month();
    var all = L.list.filter(function (r) { return r.custKey === key; }), name = custName(key);
    var h = back("#/ledger", "Ledger") + '<div class="spread"><h1>' + e(name || "Customer") + '</h1><a class="btn small primary" href="#/ledger/new/' + e(encodeURIComponent(key)) + '">+ Add</a></div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:10px"><button class="btn small" data-la="cmo" data-v="-1" data-k="' + e(key) + '" data-m="' + mk + '">‹</button>' +
      monthPick(all, mk, 'data-la-cmonth="' + e(key) + '"') + '<button class="btn small" data-la="cmo" data-v="1" data-k="' + e(key) + '" data-m="' + mk + '">›</button>' +
      '<select data-la-job="1" aria-label="Job order"><option value="all">All job orders</option>' + jobsOf(all).map(function (j) { return '<option value="' + e(j.jobNo) + '"' + (L.job === j.jobNo ? " selected" : "") + ">" + e(j.jobNo) + "</option>"; }).join("") + "</select></div>";
    var jobs = jobsOf(all).filter(function (j) { return L.job === "all" || L.job === j.jobNo; });
    var b = bal(jobs.reduce(function (a, j) { return a.concat(j.list); }, []), mk);
    h += '<div class="kpis">' + A.kpi("Opening", q0(b.oq), "pcs", n3(b.oc) + " CBM") + A.kpi("IN", q0(b.iq), "pcs", n3(b.ic) + " CBM") + A.kpi("OUT", q0(b.xq), "pcs", n3(b.xc) + " CBM") + A.kpi("Closing", q0(b.cq), "pcs", n3(b.cc) + " CBM") + "</div>";
    var shown = 0;
    jobs.forEach(function (j) {
      var jb = bal(j.list, mk), moves = sortE(j.list.filter(function (r) { return (r.date || "").slice(0, 7) === mk; }));
      if (!moves.length && !jb.oq && !jb.oc) return;
      shown++;
      var rq = jb.oq, rc = jb.oc;
      h += '<div class="section-title"><h2>Job order ' + e(j.jobNo) + '</h2><a href="#/ledger/new/' + e(encodeURIComponent(key)) + "/" + e(encodeURIComponent(j.jobNo === "—" ? "" : j.jobNo)) + '">+ Add</a></div>' +
        '<div class="card flush table-wrap"><table class="table led-tab led-st"><thead><tr><th>Date</th><th>Ref / description</th><th class="num">Qty<small>CBM</small></th><th class="num">Balance<small>CBM</small></th></tr></thead><tbody>' +
        '<tr class="open"><td colspan="3">Opening balance – ' + e(A.monthLabel(mk)) + '</td><td class="num"><b>' + q0(rq) + "</b><small>" + n3(rc) + "</small></td></tr>" +
        moves.map(function (r) {
          rq += sign(r) * (Number(r.qty) || 0); rc += sign(r) * (Number(r.cbm) || 0);
          var d = new Date(r.date + "T12:00:00");
          return '<tr data-href="#/ledger/edit/' + e(r.id) + '"><td><b>' + d.getDate() + " " + e(d.toLocaleDateString(undefined, { month: "short" })) + '</b><span class="status mv-chip ' + (r.type === "out" ? "out\">▲ OUT" : "in\">▼ IN") + "</span></td>" +
            "<td><b>" + e(r.ref || "") + "</b>" + (r.desc ? "<small>" + e(r.desc) + "</small>" : "") + '</td><td class="num ' + r.type + '">' + (r.type === "out" ? "−" : "+") + q0(r.qty) +
            "<small>" + (r.unit && r.unit !== "pcs" ? e(r.unit) + " · " : "") + (r.cbm ? n3(r.cbm) : "") + '</small></td><td class="num"><b>' + q0(rq) + "</b><small>" + n3(rc) + "</small></td></tr>";
        }).join("") +
        '<tr class="tot"><td colspan="3">Closing balance</td><td class="num"><b>' + q0(jb.cq) + "</b><small>" + n3(jb.cc) + "</small></td></tr></tbody></table></div>";
    });
    if (!shown) h += '<div class="card empty"><b>Nothing for ' + e(A.monthLabel(mk)) + "</b>Pick another month, or tap + Add.</div>";
    else h += '<p class="sub" style="margin-top:8px">Tap a line to change or delete it.</p>' +
      '<div class="btn-row" style="margin-top:10px">' + (A.canShare() ? '<button class="btn good" data-la="c-share" data-k="' + e(key) + '" data-m="' + mk + '">' + (A.ICON.whatsapp || "") + "Share statement</button>" : "") +
      '<button class="btn" data-la="c-pdf" data-k="' + e(key) + '" data-m="' + mk + '">⬇ PDF</button></div>';
    return h;
  }

  // ------------------------------------------------------------------ add (many lines) / edit (one)

  function lineRow(r) {
    r = r || {};
    return '<div class="led-line"><div class="led-grid">' +
      '<label>Date<input type="date" data-l="date" value="' + e(r.date || "") + '"></label>' +
      '<label>IN / OUT<select data-l="type"><option value="in"' + (r.type !== "out" ? " selected" : "") + '>▼ IN</option><option value="out"' + (r.type === "out" ? " selected" : "") + ">▲ OUT</option></select></label>" +
      '<label>Ref (GRN / DO)<input data-l="ref" value="' + e(r.ref || "") + '"></label>' +
      '<label class="w2">Description<input data-l="desc" value="' + e(r.desc || "") + '"></label>' +
      '<label>Qty<input data-l="qty" inputmode="decimal" value="' + e(r.qty === undefined ? "" : r.qty) + '"></label>' +
      '<label>Unit<select data-l="unit">' + UNITS.map(function (u) { return "<option" + ((r.unit || "pcs") === u ? " selected" : "") + ">" + u + "</option>"; }).join("") + "</select></label>" +
      '<label>CBM<input data-l="cbm" inputmode="decimal" value="' + e(r.cbm === undefined ? "" : r.cbm) + '"></label></div>' +
      '<button type="button" class="wh-x" data-la="line-del" aria-label="Remove line">×</button></div>';
  }
  function viewForm(id, key, job) {
    if (!mine()) return '<div class="card empty"><b>This record is private to the owner.</b></div>';
    var r = id ? find(id) : null;
    if (id && !r) return back("#/ledger", "Ledger") + '<div class="card empty"><b>' + (L.loaded ? "Entry not found" : "Loading…") + "</b></div>";
    key = r ? r.custKey : key ? decodeURIComponent(key) : "";
    var cname = r ? r.customerName : key ? custName(key) : "", cid = r ? r.customerId || "" : key.indexOf("c:") === 0 ? key.slice(2) : "";
    var jobNo = r ? r.jobNo || "" : job ? decodeURIComponent(job) : "";
    var cs = customers().slice().sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    var known = {}; L.list.forEach(function (x) { if (!x.customerId) known[x.customerName] = 1; });
    var jobsAll = {}; L.list.forEach(function (x) { if (x.jobNo && (!key || x.custKey === key)) jobsAll[x.jobNo] = 1; });
    var h = back(r ? "#/ledger/c/" + e(encodeURIComponent(r.custKey)) + "/" + (r.date || "").slice(0, 7) : key ? "#/ledger/c/" + e(encodeURIComponent(key)) : "#/ledger", r ? "Statement" : key ? cname : "Ledger") +
      "<h1>" + (r ? "Change entry" : "Add movements") + "</h1>" + (r ? "" : '<p class="sub">Type as many lines as you like – old months too. Same customer and job order for all lines below.</p>') +
      '<form id="led-form" class="stack" novalidate' + (r ? ' data-id="' + e(r.id) + '"' : "") + '><div class="card stack">' +
      '<div class="field"><label for="f-lcust">Customer</label><select id="f-lcust" name="customerId"><option value="">— type the name below —</option>' +
      cs.map(function (c) { return '<option value="' + e(c.id) + '"' + (cid === c.id ? " selected" : "") + ">" + e(c.name) + "</option>"; }).join("") + "</select></div>" +
      A.field("customerName", "Customer name (if not in the list)", "text", cid ? "" : cname, 'list="led-cnames" placeholder="e.g. Gulf Trading Co"') +
      '<datalist id="led-cnames">' + Object.keys(known).map(function (n) { return '<option value="' + e(n) + '">'; }).join("") + "</datalist>" +
      A.field("jobNo", "Job order number (QuickMove)", "text", jobNo, 'list="led-jobs" placeholder="e.g. JO-2025-0143"') +
      '<datalist id="led-jobs">' + Object.keys(jobsAll).sort().map(function (j) { return '<option value="' + e(j) + '">'; }).join("") + "</datalist></div>" +
      '<div class="section-title"><h2>' + (r ? "Movement" : "Movements") + "</h2></div>" +
      '<div id="led-lines" class="stack">' + (r ? lineRow(r) : lineRow({ date: A.today() })) + "</div>" +
      (r ? "" : '<button type="button" class="btn" data-la="line-add">+ Add line</button>') +
      '<div class="card"><div class="field"><label for="f-lnotes">Notes (optional)</label><textarea id="f-lnotes" name="notes" rows="2">' + e(r ? r.notes || "" : "") + "</textarea></div></div>" +
      '<div id="led-msg" class="banner bad" hidden></div><div class="sticky-actions"><a class="btn" href="#/ledger">Cancel</a><button class="btn primary" type="submit">' + (r ? "Save" : "Save all lines") + "</button></div></form>" +
      (r && owner() ? '<button class="btn bad block" style="margin-top:14px" data-la="del" data-id="' + e(r.id) + '">Delete this entry</button>' +
        '<p class="sub" style="margin-top:8px">Added by ' + e(r.createdBy || "") + " · " + e(new Date(r.createdAt || 0).toLocaleString()) + (r.updatedBy ? " · changed by " + e(r.updatedBy) + " " + e(new Date(r.updatedAt).toLocaleString()) : "") + "</p>" : "");
    return h;
  }
  function save(f) {
    var msg = document.getElementById("led-msg"), id = f.getAttribute("data-id"), u = user();
    var cid = f.querySelector('[name="customerId"]').value, typed = f.querySelector('[name="customerName"]').value.trim();
    var c = customers().filter(function (x) { return x.id === cid; })[0];
    var name = c ? c.name : typed, jobNo = f.querySelector('[name="jobNo"]').value.trim(), notes = f.querySelector('[name="notes"]').value.trim();
    var lines = [];
    document.querySelectorAll("#led-lines .led-line").forEach(function (row) {
      var r = {}; row.querySelectorAll("[data-l]").forEach(function (i) { r[i.getAttribute("data-l")] = i.value.trim(); });
      if (!r.date && !r.qty && !r.cbm && !r.ref && !r.desc) return;
      lines.push(r);
    });
    var bad = [];
    if (!name) bad.push("the customer");
    if (!lines.length) bad.push("at least one line");
    lines.forEach(function (r, i) {
      if (!/^\d{4}-\d\d-\d\d$/.test(r.date)) bad.push("the date on line " + (i + 1));
      if (!(Number(r.qty) > 0) && !(Number(r.cbm) > 0)) bad.push("quantity or CBM on line " + (i + 1));
    });
    if (bad.length) { msg.hidden = false; msg.textContent = "Please add " + bad.join(", ") + "."; return; }
    var key = keyFor(name, c ? c.id : ""), btn = f.querySelector("button[type=submit]");
    btn.disabled = true; btn.textContent = "Saving…";
    var docs = lines.map(function (r) {
      return A.S.clean({ customerId: c ? c.id : "", customerName: name, custKey: key, jobNo: jobNo, date: r.date, type: r.type === "out" ? "out" : "in", ref: r.ref, desc: r.desc,
        unit: r.unit || "pcs", qty: Number(r.qty) || 0, cbm: Math.round((Number(r.cbm) || 0) * 1000) / 1000, notes: notes });
    });
    var p;
    if (id) p = db().collection("ledger").doc(id).update(Object.assign(docs[0], { updatedAt: now(), updatedBy: u.name || "" }));
    else {
      var batch = db().batch();
      docs.forEach(function (d) { batch.set(db().collection("ledger").doc(), Object.assign(d, { createdAt: now(), createdBy: u.name || "", createdByUid: u.uid })); });
      p = batch.commit();
    }
    p.then(function () {
      A.toast(id ? "Saved" : docs.length + " line" + (docs.length > 1 ? "s" : "") + " saved");
      L.job = "all";
      location.hash = "#/ledger/c/" + encodeURIComponent(key) + "/" + docs[0].date.slice(0, 7);
    }).catch(function (x) { btn.disabled = false; btn.textContent = id ? "Save" : "Save all lines"; msg.hidden = false; msg.textContent = A.S.friendly(x).message; });
  }

  // ------------------------------------------------------------------ PDF / Excel

  function custPdf(key, mk, share) {
    var all = L.list.filter(function (r) { return r.custKey === key; }), name = custName(key);
    var jobs = jobsOf(all).filter(function (j) { return L.job === "all" || L.job === j.jobNo; }).map(function (j) {
      var b = bal(j.list, mk), rq = b.oq, rc = b.oc;
      var moves = sortE(j.list.filter(function (r) { return (r.date || "").slice(0, 7) === mk; })).map(function (r) {
        rq += sign(r) * (Number(r.qty) || 0); rc += sign(r) * (Number(r.cbm) || 0);
        return { date: A.fmtDate(r.date), type: r.type === "out" ? "OUT" : "IN", ref: r.ref || "", desc: r.desc || "", unit: r.unit || "", qty: Number(r.qty) || 0, cbm: Number(r.cbm) || 0, bq: rq, bc: rc };
      });
      return { jobNo: j.jobNo, b: b, moves: moves };
    }).filter(function (j) { return j.moves.length || j.b.oq || j.b.oc; });
    try {
      var blob = A.P.buildLedger({ customer: name, month: A.monthLabel(mk), jobs: jobs, total: bal(jobs.length ? all.filter(function (r) { return jobs.some(function (j) { return j.jobNo === (r.jobNo || "—"); }); }) : [], mk) }, A.C).output("blob");
      var fn = "Movement " + name + " " + mk + ".pdf";
      if (share) A.shareFile(blob, fn, name + " · " + A.monthLabel(mk)); else A.saveFile(blob, fn);
    } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
  }
  function sumPdf(share) {
    var mk = month();
    try {
      var blob = A.P.buildLedgerSummary({ month: A.monthLabel(mk), rows: (L.rows || []).map(function (r) {
        return { name: r.c.name, jobs: jobsOf(r.c.list).map(function (j) { return { jobNo: j.jobNo, b: bal(j.list, mk) }; }).filter(function (j) { var b = j.b; return b.oq || b.oc || b.iq || b.xq || b.ic || b.xc; }), b: r.b };
      }) }, A.C).output("blob");
      if (share) A.shareFile(blob, "Customer movements " + mk + ".pdf", "Customer movements · " + A.monthLabel(mk)); else A.saveFile(blob, "Customer movements " + mk + ".pdf");
    } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
  }
  function xlsx() {
    if (!window.EZBackup) return;
    var rows = [["Customer", "Job order", "Date", "IN/OUT", "Ref", "Description", "Qty", "Unit", "CBM", "Notes", "Added by"]].concat(
      custs().reduce(function (a, c) { return a.concat(sortE(c.list)); }, []).map(function (r) {
        return [r.customerName || "", r.jobNo || "", r.date || "", r.type === "out" ? "OUT" : "IN", r.ref || "", r.desc || "", Number(r.qty) || 0, r.unit || "", Number(r.cbm) || 0, r.notes || "", r.createdBy || ""];
      }));
    var mk = month(), sum = [["Customer", "Job order", "Opening qty", "Opening CBM", "IN qty", "IN CBM", "OUT qty", "OUT CBM", "Closing qty", "Closing CBM"]];
    custs().forEach(function (c) { jobsOf(c.list).forEach(function (j) { var b = bal(j.list, mk); if (b.oq || b.oc || b.iq || b.xq) sum.push([c.name, j.jobNo, b.oq, b.oc, b.iq, b.ic, b.xq, b.xc, b.cq, b.cc]); }); });
    A.saveFile(window.EZBackup.xlsx([{ name: "Summary " + mk, rows: sum }, { name: "All entries", rows: rows }]), "Customer movement ledger " + mk + ".xlsx");
  }

  // ------------------------------------------------------------------ import a QuickMove report (Excel / CSV / Word table)

  var IF = [
    ["inQty", "IN quantity", /(\b(in|inward|inbound|received|receiving|receipt)\b.*\b(qty|quantity|pcs|pieces|units|nos|ctns)\b)|(\b(qty|quantity|pcs)\b.*\b(in|inward|inbound|received)\b)|^received$|^inward$|^in$/i, "num"],
    ["outQty", "OUT quantity", /(\b(out|outward|outbound|dispatch(ed)?|deliver(ed|y)|issued?|released?)\b.*\b(qty|quantity|pcs|pieces|units|nos|ctns)\b)|(\b(qty|quantity|pcs)\b.*\b(out|outward|outbound|dispatched|delivered|issued)\b)|^dispatched$|^delivered$|^issued$|^outward$|^out$/i, "num"],
    ["inCbm", "IN CBM", /\b(in|inward|inbound|received)\b.*\b(cbm|volume|m3)\b|\b(cbm|volume)\b.*\b(in|inward|received)\b/i, "num"],
    ["outCbm", "OUT CBM", /\b(out|outward|outbound|dispatched|delivered|issued)\b.*\b(cbm|volume|m3)\b|\b(cbm|volume)\b.*\b(out|outward|dispatched|delivered)\b/i, "num"],
    ["type", "IN / OUT column", /\b(type|movement|direction|transaction|trans|in\s*\/\s*out|inbound\s*\/\s*outbound|activity)\b/i, "text"],
    ["date", "Date", /date|\bdt\b|day/i, "date"],
    ["customer", "Customer", /customer|client|consignee|consignor|account|party|company/i, "text"],
    ["jobNo", "Job order", /\bjob|\bj\.?\s?o\b|work ?order|order ?no|jo ?no|job ?no/i, "text"],
    ["cbm", "CBM", /cbm|volume|\bm3\b|cubic/i, "num"],
    ["qty", "Quantity", /qty|quantity|pcs|pieces|units|cartons|ctns|packages|pkgs|\bnos\b|count/i, "num"],
    ["ref", "Ref (GRN / DO)", /\bref|grn|\bdo\b|d\.o|delivery ?(no|note)|receipt ?no|doc(ument)? ?no|voucher|note ?no|transaction ?no|\bno\.?$/i, "text"],
    ["desc", "Description", /desc|item|product|goods|commodity|material|cargo|remarks?|particulars/i, "text"],
    ["unit", "Unit", /\bunit\b|uom|pack(age)? ?type|pkg ?type/i, "text"]
  ];
  function isNum(v) { return /^-?[\d,]*\.?\d+$/.test(String(v).trim()); }
  function toNum(v) { var n = parseFloat(String(v || "").replace(/,/g, "")); return isNaN(n) ? 0 : n; }
  var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  /** a date from Excel (serial number) or text: 2026-12-01, 01/12/2026 (day first), 1-Dec-2026, Dec 1, 2026 */
  function toDate(v) {
    v = String(v || "").trim();
    if (!v) return "";
    var p2 = function (n) { return ("0" + n).slice(-2); }, yy = function (y) { y = Number(y); return y < 100 ? 2000 + y : y; }, m;
    if (/^\d{4,5}(\.\d+)?$/.test(v) && Number(v) > 20000 && Number(v) < 80000) { var d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 864e5); return d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate()); }
    if ((m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/.exec(v))) return m[1] + "-" + p2(m[2]) + "-" + p2(m[3]);
    if ((m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/.exec(v))) return yy(m[3]) + "-" + p2(m[2]) + "-" + p2(m[1]);
    if ((m = /^(\d{1,2})[-\s\/.]([a-z]{3})[a-z]*[-\s\/.,]+(\d{2,4})/i.exec(v)) && MON[m[2].toLowerCase()]) return yy(m[3]) + "-" + p2(MON[m[2].toLowerCase()]) + "-" + p2(m[1]);
    if ((m = /^([a-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{2,4})/i.exec(v)) && MON[m[1].toLowerCase()]) return yy(m[3]) + "-" + p2(MON[m[1].toLowerCase()]) + "-" + p2(m[2]);
    return "";
  }
  function typeOf(v) {
    v = String(v || "").toLowerCase();
    if (/out|dispatch|deliver|issue|release|outbound|\bdo\b|d\.o|collect/.test(v)) return "out";
    if (/\bin\b|^in|receiv|inbound|grn|receipt|inward|arriv/.test(v)) return "in";
    return "";
  }
  function share(rows, at, ci, kind) {
    var vals = rows.slice(at + 1, at + 26).map(function (r) { return String(r[ci] || "").trim(); }).filter(Boolean);
    if (!vals.length) return 0;
    var ok = vals.filter(function (v) { return kind === "num" ? isNum(v) : kind === "date" ? !!toDate(v) : !isNum(v); }).length;
    return ok / vals.length;
  }
  function guessCols(rows) {
    var best = { at: -1, map: {}, n: 0 };
    rows.slice(0, 15).forEach(function (r, ri) {
      var map = {}, used = {}, n = 0;
      IF.forEach(function (f) {
        var pick = -1, score = 0;
        for (var ci = 0; ci < r.length; ci++) {
          var h = String(r[ci] || "").trim();
          if (used[ci] || !h || h.length > 40 || !f[2].test(h)) continue;
          var sc = share(rows, ri, ci, f[3]) + 0.01;
          if (sc > score) { score = sc; pick = ci; }
        }
        if (pick >= 0 && score > 0.3) { map[f[0]] = pick; used[pick] = 1; n++; }
      });
      if (n >= 2 && n > best.n) best = { at: ri, map: map, n: n };
    });
    return best;
  }
  function dupKey(x) { return [x.custKey, (x.jobNo || "").toLowerCase(), x.date, x.type, (x.ref || "").toLowerCase(), (Math.round((Number(x.qty) || 0) * 100) / 100), (Math.round((Number(x.cbm) || 0) * 1000) / 1000)].join("|"); }
  /** the import rows as ledger entries, each marked new / already in the ledger / skipped (why) */
  function impPlan() {
    var I = L.imp, out = [], seen = {}, have = {};
    L.list.forEach(function (r) { have[dupKey(r)] = 1; });
    var cs = customers(), m = I.map, g = function (r, k) { var ci = m[k]; return ci === undefined || ci === "" || ci === null ? "" : String(r[ci] === undefined ? "" : r[ci]).trim(); };
    I.rows.slice(I.at + 1).forEach(function (r, idx) {
      var lineNo = I.at + 2 + idx;
      var desc = g(r, "desc"), ref = g(r, "ref");
      if (/^\s*(grand\s*|sub\s*)?total\b/i.test(desc) || /^\s*(grand\s*|sub\s*)?total\b/i.test(ref) || /^\s*(grand\s*|sub\s*)?total\b/i.test(String(r[0] || ""))) return;
      var date = toDate(g(r, "date"));
      var cname = g(r, "customer") || (I.cust ? (cs.filter(function (c) { return c.id === I.cust; })[0] || {}).name || "" : I.custName || "");
      var c = cs.filter(function (x) { return (x.name || "").trim().toLowerCase() === cname.trim().toLowerCase(); })[0];
      var base = { customerId: c ? c.id : "", customerName: c ? c.name : cname, custKey: keyFor(c ? c.name : cname, c ? c.id : ""), jobNo: g(r, "jobNo") || I.jobNo || "",
        date: date, ref: ref, desc: desc, unit: g(r, "unit") || "pcs", line: lineNo };
      var parts = [];
      if (m.inQty !== undefined || m.outQty !== undefined || m.inCbm !== undefined || m.outCbm !== undefined) {
        var iq = toNum(g(r, "inQty")), oq = toNum(g(r, "outQty")), ic = toNum(g(r, "inCbm")), oc = toNum(g(r, "outCbm"));
        if (iq || ic) parts.push({ type: "in", qty: iq, cbm: ic || (oq || oc ? 0 : toNum(g(r, "cbm"))) });
        if (oq || oc) parts.push({ type: "out", qty: oq, cbm: oc || (iq || ic ? 0 : toNum(g(r, "cbm"))) });
      } else {
        var t = m.type !== undefined ? typeOf(g(r, "type")) : "";
        if (!t && I.byRef) t = typeOf(ref);
        if (!t) t = I.dflt || "";
        parts.push({ type: t, qty: toNum(g(r, "qty")), cbm: toNum(g(r, "cbm")) });
      }
      if (!parts.length) { if (date || desc || ref) out.push(Object.assign({}, base, { why: "no quantity" })); return; }
      parts.forEach(function (p) {
        var x = Object.assign({}, base, p);
        x.cbm = Math.round((Number(x.cbm) || 0) * 1000) / 1000;
        if (!x.date) x.why = "no date";
        else if (!x.customerName) x.why = "no customer";
        else if (x.type !== "in" && x.type !== "out") x.why = "IN or OUT?";
        else if (!(x.qty > 0) && !(x.cbm > 0)) x.why = "no quantity";
        else { var k = dupKey(x); if (have[k] || seen[k]) x.dup = true; seen[k] = 1; }
        out.push(x);
      });
    });
    return out;
  }
  function importSheet() {
    var I = L.imp, hdr = I.rows[I.at] || [], ncol = I.rows.reduce(function (a, r) { return Math.max(a, r.length); }, 0);
    var cols = []; for (var i = 0; i < ncol; i++) cols.push(I.at >= 0 && hdr[i] ? String(hdr[i]).slice(0, 28) : "Column " + String.fromCharCode(65 + (i % 26)));
    var cs = customers().slice().sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    A.sheet('<h2 style="margin:0 0 4px">📥 Import ' + e(I.name) + '</h2><p class="sub">Check that each item points at the right column. Change any that are wrong – the preview updates.</p>' +
      '<div class="sch-map">' + IF.map(function (f) {
        return "<label>" + e(f[1]) + '<select data-la-map="' + f[0] + '"><option value="">— none —</option>' + cols.map(function (c, i) { return '<option value="' + i + '"' + (I.map[f[0]] === i ? " selected" : "") + ">" + e(c) + "</option>"; }).join("") + "</select></label>";
      }).join("") + "</div>" +
      '<div class="card stack" style="margin-top:10px"><b style="font-size:14px">For lines without these in the file</b>' +
      '<div class="sch-map"><label>Customer<select data-la-def="cust"><option value="">—</option>' + cs.map(function (c) { return '<option value="' + e(c.id) + '"' + (I.cust === c.id ? " selected" : "") + ">" + e(c.name) + "</option>"; }).join("") + "</select></label>" +
      '<label>or customer name<input data-la-def="custName" value="' + e(I.custName || "") + '"></label>' +
      '<label>Job order<input data-la-def="jobNo" value="' + e(I.jobNo || "") + '"></label>' +
      '<label>IN or OUT<select data-la-def="dflt"><option value="">— from the file —</option><option value="in"' + (I.dflt === "in" ? " selected" : "") + '>All lines are IN</option><option value="out"' + (I.dflt === "out" ? " selected" : "") + ">All lines are OUT</option></select></label></div>" +
      '<label class="check"><input type="checkbox" data-la-def="byRef"' + (I.byRef ? " checked" : "") + "><span>Tell IN / OUT from the reference (GRN = IN, DO = OUT)</span></label></div>" +
      '<div id="led-prev" style="margin-top:10px"></div>' +
      '<div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Cancel</button><button class="btn primary" id="led-imp-go">Import</button></div>', function (box, close) {
      function draw() {
        var plan = impPlan(), ok = plan.filter(function (x) { return !x.why && !x.dup; }), dup = plan.filter(function (x) { return x.dup; }), bad = plan.filter(function (x) { return x.why; });
        box.querySelector("#led-prev").innerHTML = '<div class="kpis">' + A.kpi("New lines", ok.length, "", "will be added") + A.kpi("Already in", dup.length, "", "skipped") + A.kpi("Need a fix", bad.length, "", bad.length ? "see the list" : "none") + "</div>" +
          '<div class="card flush table-wrap" style="max-height:260px;overflow:auto"><table class="table led-tab"><thead><tr><th></th><th>Date</th><th>Customer · job</th><th>Ref / description</th><th class="num">Qty</th><th class="num">CBM</th></tr></thead><tbody>' +
          plan.slice(0, 60).map(function (x) {
            return "<tr><td>" + (x.why ? '<span class="status bad">' + e(x.why) + "</span>" : x.dup ? '<span class="status muted">already in</span>' : '<span class="status mv-chip ' + x.type + '">' + (x.type === "out" ? "▲ OUT" : "▼ IN") + "</span>") + "</td><td>" + e(x.date ? A.fmtDate(x.date) : "?") + "</td><td>" + e(x.customerName || "?") + "<small>" + e(x.jobNo || "") + "</small></td><td>" + e(x.ref || "") + "<small>" + e(x.desc || "") + '</small></td><td class="num">' + q0(x.qty) + '</td><td class="num">' + (x.cbm ? n3(x.cbm) : "") + "</td></tr>";
          }).join("") + (plan.length > 60 ? '<tr><td colspan="6" class="sub">+ ' + (plan.length - 60) + " more lines</td></tr>" : "") + "</tbody></table></div>";
        var go = box.querySelector("#led-imp-go"); go.textContent = "Import " + ok.length + " new line" + (ok.length === 1 ? "" : "s"); go.disabled = !ok.length;
      }
      draw();
      box.addEventListener("change", function (ev) {
        var t = ev.target, k = t.getAttribute && t.getAttribute("data-la-map"), d = t.getAttribute && t.getAttribute("data-la-def");
        if (k) L.imp.map[k] = t.value === "" ? undefined : Number(t.value);
        else if (d) L.imp[d] = t.type === "checkbox" ? t.checked : t.value;
        else return;
        draw();
      });
      box.addEventListener("input", function (ev) { var d = ev.target.getAttribute && ev.target.getAttribute("data-la-def"); if (d && ev.target.tagName === "INPUT" && ev.target.type !== "checkbox") { L.imp[d] = ev.target.value; draw(); } });
      box.querySelector("#led-imp-go").addEventListener("click", function () {
        var b = this, ok = impPlan().filter(function (x) { return !x.why && !x.dup; }), u = user();
        b.disabled = true;
        var chunks = []; for (var i = 0; i < ok.length; i += 400) chunks.push(ok.slice(i, i + 400));
        chunks.reduce(function (ch, part, ci) {
          return ch.then(function () {
            b.textContent = "Saving " + Math.min((ci + 1) * 400, ok.length) + " of " + ok.length + "…";
            var batch = db().batch();
            part.forEach(function (x) {
              batch.set(db().collection("ledger").doc(), A.S.clean({ customerId: x.customerId, customerName: x.customerName, custKey: x.custKey, jobNo: x.jobNo, date: x.date, type: x.type, ref: x.ref, desc: x.desc,
                unit: x.unit || "pcs", qty: Number(x.qty) || 0, cbm: Number(x.cbm) || 0, notes: "Imported from " + I.name, createdAt: now(), createdBy: u.name || "", createdByUid: u.uid, imported: I.name }));
            });
            return batch.commit();
          });
        }, Promise.resolve()).then(function () {
          close(); L.imp = null; A.toast(ok.length + " lines imported");
          var mo = ok.map(function (x) { return x.date.slice(0, 7); }).sort().pop(); if (mo) L.month = mo; A.route();
        }).catch(function (x) { b.disabled = false; b.textContent = "Import"; A.toast(A.S.friendly(x).message); });
      });
    });
  }
  function loadImport(fl) {
    var nm = fl.name || "", X = window.EZSheet;
    if (!X) { A.toast("Reader not loaded – reload the app"); return; }
    if (/\.pdf$/i.test(nm) || /^image\//.test(fl.type)) { A.toast("PDF and photos can't be read line by line – export the report from QuickMove as Excel (or CSV) and upload that."); return; }
    if (/\.xls$/i.test(nm)) { A.toast("Old .xls file: open it in Excel, save as .xlsx (or CSV), then upload again."); return; }
    var rd = new FileReader();
    rd.onload = function () {
      var buf = rd.result;
      (/\.(csv|txt)$/i.test(nm) ? Promise.resolve(X.csv(new TextDecoder().decode(new Uint8Array(buf)))) : /\.docx$/i.test(nm) ? X.docx(buf) : X.xlsx(buf)).then(function (rows) {
        if (!rows || !rows.length) throw new Error("no lines found");
        var g = guessCols(rows);
        L.imp = { name: nm, rows: rows, at: g.at, map: g.map, cust: "", custName: "", jobNo: "", dflt: "", byRef: true };
        importSheet();
      }).catch(function (x) { A.toast("Couldn't read " + nm + ": " + x.message); });
    };
    rd.readAsArrayBuffer(fl);
  }

  // ------------------------------------------------------------------ events

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-la]");
    if (!el || !A) return;
    var a = el.getAttribute("data-la");
    if (a === "mo") { L.month = addMonths(month(), Number(el.getAttribute("data-v"))); A.route(); }
    else if (a === "cmo") { location.hash = "#/ledger/c/" + encodeURIComponent(el.getAttribute("data-k")) + "/" + addMonths(el.getAttribute("data-m"), Number(el.getAttribute("data-v"))); }
    else if (a === "line-add") {
      var last = document.querySelector("#led-lines .led-line:last-child"), prev = {};
      if (last) last.querySelectorAll("[data-l]").forEach(function (i) { prev[i.getAttribute("data-l")] = i.value; });
      document.getElementById("led-lines").insertAdjacentHTML("beforeend", lineRow({ date: prev.date || A.today(), type: prev.type, unit: prev.unit }));
    }
    else if (a === "line-del") { if (document.querySelectorAll("#led-lines .led-line").length > 1) el.closest(".led-line").remove(); }
    else if (a === "c-pdf" || a === "c-share") custPdf(el.getAttribute("data-k"), el.getAttribute("data-m"), a === "c-share");
    else if (a === "sum-pdf" || a === "sum-share") sumPdf(a === "sum-share");
    else if (a === "xlsx") xlsx();
    else if (a === "del") {
      var r = find(el.getAttribute("data-id"));
      if (!r) return;
      A.sheet('<h2 style="margin:0 0 8px">Delete this entry?</h2><p class="sub">' + e([r.customerName, r.jobNo, A.fmtDate(r.date), (r.type === "out" ? "OUT " : "IN ") + q0(r.qty)].filter(Boolean).join(" · ")) +
        '</p><div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="led-del">Delete</button></div>', function (box, close) {
        box.querySelector("#led-del").addEventListener("click", function () {
          db().collection("ledger").doc(r.id).delete().then(function () { close(); A.toast("Deleted"); location.hash = "#/ledger/c/" + encodeURIComponent(r.custKey) + "/" + (r.date || "").slice(0, 7); })
            .catch(function (x) { A.toast(A.S.friendly(x).message); });
        });
      });
    }
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!A || !t.getAttribute) return;
    if (t.getAttribute("data-la-month")) { L.month = t.value; A.route(); }
    else if (t.getAttribute("data-la-cmonth")) { location.hash = "#/ledger/c/" + encodeURIComponent(t.getAttribute("data-la-cmonth")) + "/" + t.value; }
    else if (t.getAttribute("data-la-job")) { L.job = t.value; A.route(); }
    else if (t.getAttribute("data-la-imp") && t.files && t.files[0]) { loadImport(t.files[0]); t.value = ""; }
    else if (t.id === "f-lcust") { var n = document.getElementById("f-customerName"); if (n && t.value) n.value = ""; }
  });
  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (A && t.getAttribute && t.getAttribute("data-la-find")) { L.find = t.value; clearTimeout(L.ft); L.ft = setTimeout(function () { A.route(); var s = document.querySelector("[data-la-find]"); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }, 350); }
  });
  document.addEventListener("submit", function (ev) { if (ev.target.id === "led-form") { ev.preventDefault(); save(ev.target); } });

  // ------------------------------------------------------------------ registration

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      ledger: function (parts) {
        A = window.EZApp;
        if (parts[1] === "c") { if (L.lastKey !== parts[2]) { L.job = "all"; L.lastKey = parts[2]; } return viewCust(decodeURIComponent(parts[2] || ""), parts[3]); }
        if (parts[1] === "new") return viewForm(null, parts[2], parts[3]);
        if (parts[1] === "edit") return viewForm(parts[2]);
        return viewList();
      }
    },
    menu: function () {
      A = window.EZApp;
      return mine() ? [{ href: "#/ledger", label: "Customer movement ledger", icon: A.ICON.box || A.ICON.list, note: "🔒 Only you · IN / OUT by job order, month by month" }] : [];
    },
    holdRefresh: function (hash) { return /^#\/ledger\/(new|edit)\b/.test(hash); },
    subscribe: function (st, add) {
      A = window.EZApp;
      L.list = []; L.loaded = false;
      if (!mine()) return;
      add(db().collection("ledger").onSnapshot(function (s) {
        L.list = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        L.loaded = true; A.refresh();
      }, function () { L.loaded = true; A.refresh(); }));
    }
  });
})();
