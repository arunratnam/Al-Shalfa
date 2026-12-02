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
  function mine() { return A.canPeople && A.canPeople(); }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function q0(x) { var v = Math.round((Number(x) || 0) * 100) / 100; return String(v); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function month() { return L.month || A.monthOf(A.today()); }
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
      (r ? '<button class="btn bad block" style="margin-top:14px" data-la="del" data-id="' + e(r.id) + '">Delete this entry</button>' +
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
    var key = keyOf(name, c ? c.id : ""), btn = f.querySelector("button[type=submit]");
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
