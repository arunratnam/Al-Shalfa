/*
 * 8.9.138 Outside labour & contractors (owner / IT: "under expenses – sometimes we pay outside labours hours wise or day wise, and contractors for
 * electrical work, concrete, welding, maintenance; one technician may do welding, cement and carpenter work at one time; sometimes a company,
 * sometimes an individual or a freelancer, sometimes they give a quotation; printable / sharable report, payment wise, with the pictures").
 * Owner's answers: its own card under Expenses; same steps as company expenses (supervisor adds → manager checks → EZ Management approves →
 * the accountant pays and settles); advance + balance (part payments); a saved list of contractors / labour suppliers.
 *
 * Expenses page → "👷 Outside labour & contractors" card → #/lb, #/lb/new/<labour|contract>, #/lb/edit/<id>, #/lb/j/<id>, #/lb/p/<partyId>
 *   lbparties/{id} {name, kind company|person|freelance, phone, idNo (CR / Civil ID), trades [], rateHr, rateDay, rateLump (usual fixed amount), note, active, at, by, byUid}
 *   lbjobs/{id}    LB-YYYY-NNNN {kind labour|contract, partyId, partyName, partyKind, partyPhone, wh, whName, whSplit [{wh, name, amount}] (2+ warehouses, each its own amount), whs [ids] (2+ warehouses with one total, not divided), custId, custName (optional: which customer the work was for), title, desc, date, dateTo, ym,
 *                  lines [{trade, basis hour|day|lump, workers, qty, rate, amount, note, days (optional day by day)}], total, quote {no, date, amount} | null, quotePhotoIds,
 *                  photoIds, status submitted → checked → approved → part → paid | returned | rejected, checkedBy…, approvedBy…,
 *                  payments [{id, date, amount, method, ref, note, type advance|part|final, photoIds, rcvName, rcvSig, by, byUid, at}], paidTotal,
 *                  history [{at, by, byUid, act, note}], byUid, byName, at, updatedAt}
 *   lbphotos/{id}  {data, ownerUid, createdAt}
 * Access: supervisors and above, and the people on Company expenses & audit → 🔒 Access. Payments: the main EZ Management account and the
 * accountants ticked "💵 Pays and settles" there. Payments show in Expenses → 📊 Report and in the audit report (warehouse wise).
 */
(function () {
  "use strict";
  var A = null;
  var L = { parties: [], jobs: [], custs: [], pl: false, jl: false, err: "", unsub: [], jUnsub: [], mode: "", tab: "todo", ym: "", wh: "all", rep: "", phC: {},
    ph: { quote: [], work: [] }, keep: { quote: [], work: [] }, formId: null };
  var TRADES = ["General labour", "Loading / unloading", "Electrical", "Plumbing", "Welding", "Cement / concrete", "Carpentry", "Painting", "AC / cooling",
    "Civil / building", "Steel / racking", "Cleaning", "Maintenance", "Other"];
  var PKIND = { company: "🏢 Company", person: "👤 Individual", freelance: "🧑‍🔧 Freelancer" };
  var BASIS = { hour: "Per hour", day: "Per day", lump: "Fixed amount" };
  var METHODS = ["Cash", "Bank transfer", "Cheque", "WAMD", "Link", "Petty cash"];
  var PTYPE = { advance: "Advance", part: "Part payment", final: "Final payment" };
  var ST = { submitted: ["⏳ Waiting for manager check", "warn"], checked: ["👀 Checked – waiting for EZ Management", "warn"], approved: ["✔ Approved – to pay", "good"],
    part: ["💵 Part paid", "warn"], paid: ["✅ Paid in full", "good"], returned: ["↩ Returned", "bad"], rejected: ["❌ Rejected", "bad"] };
  var MAXPH = 6, MAXPAYPH = 4;

  function e(s) { return A.esc(s); }
  function num(x) { return Number(x) || 0; }
  function r3(x) { return Math.round(num(x) * 1000) / 1000; }
  function kd3(x) { var v = r3(x); return (v < 0 ? "−" : "") + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function db() { return A.S.db(); }
  function me() { return A.st.user || {}; }
  function FV() { return firebase.firestore.FieldValue; }
  function ymNow() { return A.today().slice(0, 7); }
  function live() { var u = me(); return !!(u.uid && !u.pending && u.active !== false); }
  function info() { return window.EZAudit && window.EZAudit.info ? window.EZAudit.info() : { ok: false, payer: false, pay: [], names: {}, main: "" }; }
  function isMain() { return !!(A.isMainOwner && A.isMainOwner()); }
  function aOk() { return isMain() || info().ok; }
  function mgr() { return !!A.canApprove(); }
  function sup() { return !!A.isOffice(); }
  function can() { A = A || window.EZApp; return !!(A && live() && (sup() || aOk())); }
  function seeAll() { return aOk() || mgr(); }
  function payer() { return isMain() || info().payer; }
  function errText(er) { var m = (er && er.message) || String(er || ""); return /permission/i.test(m) ? "Not allowed – the month may be closed, or the new Firebase rules are not published yet (tell EZ Management)." : m; }
  function monName(ym) { return ym && ym.length === 7 ? new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : ym || ""; }
  function sd(ds) { return ds ? A.fmtDate(ds) : ""; }
  function hist(act, note) { var h = { at: Date.now(), by: me().name || "", byUid: me().uid || "", act: act }; if (note) h.note = note; return h; }
  function back(h, l) { return '<a class="link back-link" href="' + h + '">← ' + l + "</a>"; }
  function places() {
    return (window.EZVeh && window.EZVeh.whOpts ? window.EZVeh.whOpts() : ((A.tcfg().warehouses || []).map(function (w) { return [w.id, w.name]; })
      .concat([["office", "Office"], ["accom", "Staff accommodation"]])));
  }
  function plName(id) { if (!id) return ""; var p = places().filter(function (x) { return x[0] === id; })[0]; return p ? p[1] : id; }
  // 8.9.161 one job at several warehouses: whSplit [{wh, name, amount}] (only when 2 or more; the amounts add up to the total)
  // 8.9.162 or one total for all of them (whs [ids], no whSplit): one row "Ardiya + Shuaiba", place id "multi" – never put on one warehouse
  function oneTotal(j) { return !!(j.whs && j.whs.length > 1 && !(j.whSplit && j.whSplit.length > 1)); }
  function placeIds(j) { return oneTotal(j) ? j.whs : j.whSplit && j.whSplit.length > 1 ? j.whSplit.map(function (x) { return x.wh; }) : j.wh ? [j.wh] : []; }
  function splitOf(j) { return j.whSplit && j.whSplit.length > 1 ? j.whSplit : [{ wh: oneTotal(j) ? "multi" : j.wh || "", name: j.whName || plName(j.wh) || "", amount: num(j.total) }]; }
  /** money (of the job's total) shared over its warehouses; the parts always add up exactly */
  function shareOut(j, money) {
    var sp = splitOf(j), t = num(j.total), left = r3(money);
    return sp.map(function (x, i) { var a = i === sp.length - 1 ? left : t > 0 ? r3(num(x.amount) * money / t) : 0; left = r3(left - a); return a; });
  }
  function inWh(j, w) { return placeIds(j).indexOf(w) >= 0; }
  function placeRows(j) { return splitOf(j).map(function (x) { return e(x.name) + " " + kd3(x.amount) + " KD"; }).join(" · "); }
  /** the amount boxes: typed ones stay, the others share the rest of the total equally */
  function drawSplit(f, total) {
    var box = f.querySelector("#lb-split"); if (!box) return;
    var ids = f.querySelector('[name="wh"]').value.split("|").filter(Boolean), j0 = job(f.getAttribute("data-id"));
    if (!box.__old) { box.__old = {}; if (j0 && j0.whSplit && j0.whSplit.length > 1 && !evenSplit(j0)) j0.whSplit.forEach(function (x) { box.__old[x.wh] = String(x.amount); }); }
    if (!box.getAttribute("data-mode")) box.setAttribute("data-mode", j0 && oneTotal(j0) ? "one" : "each");
    var one = box.getAttribute("data-mode") === "one", sig = (one ? "one:" : "each:") + ids.join("|");
    if (box.getAttribute("data-sig") !== sig) {
      var was = box.querySelectorAll("[data-sw]"), old = box.__old;
      if (was.length) { old = box.__old = {}; was.forEach(function (i) { if (i.getAttribute("data-own")) old[i.getAttribute("data-sw")] = i.value; }); }
      box.setAttribute("data-sig", sig); box.hidden = ids.length < 2;
      box.innerHTML = ids.length < 2 ? "" : '<label><b>How do you want to give the amount?</b></label><div class="chips lb-whs">' + [["one", "💰 One total amount"], ["each", "🏢 Each warehouse"]].map(function (m) {
        return '<button type="button" class="chip' + (one === (m[0] === "one") ? " on" : "") + '" data-lb="swmode" data-v="' + m[0] + '">' + m[1] + "</button>"; }).join("") + "</div>" + (one ?
        '<div class="field" style="margin-top:10px"><label for="lb-one">Total amount for all these places (KD)</label><input id="lb-one" type="number" min="0" step="0.001" inputmode="decimal"><span class="hint" id="lb-onem"></span></div>' :
        '<div class="grid2">' + ids.map(function (w) {
        return '<div class="field"><label>' + e(plName(w)) + '</label><input data-sw="' + e(w) + '" type="number" min="0" step="0.001" inputmode="decimal" value="' + e(old[w] || "") + '"' + (old[w] ? ' data-own="1"' : "") + "></div>";
      }).join("") + '</div><div class="spread"><span class="hint" id="lb-swm"></span><button type="button" class="link" data-lb="equal">Share equally</button></div>');
    }
    if (ids.length < 2) return;
    if (one) {
      var ob = box.querySelector("#lb-one"), can1 = !!oneLine(f);
      if (document.activeElement !== ob || !can1) ob.value = total ? String(total) : "";
      ob.readOnly = !can1;
      box.querySelector("#lb-onem").textContent = can1 ? "Type the total here, or fill the work below – it is the same amount." : "Worked out from the work lines below.";
      return;
    }
    var ins = Array.prototype.slice.call(box.querySelectorAll("[data-sw]")), auto = ins.filter(function (i) { return !i.getAttribute("data-own"); }), sum = 0;
    ins.forEach(function (i) { if (i.getAttribute("data-own")) sum += num(i.value); });
    var rest = Math.max(0, r3(total - sum)), left = rest;
    auto.forEach(function (i, k) { var a = k === auto.length - 1 ? left : r3(rest / auto.length); left = r3(left - a); i.value = a ? String(a) : ""; });
    var all = ins.reduce(function (t, i) { return t + num(i.value); }, 0), m = box.querySelector("#lb-swm"), good = Math.abs(all - total) < 0.0005;
    m.textContent = good ? "Shared equally – type an amount to change it." : "⚠ These come to " + kd3(all) + " KD, the total is " + kd3(total) + " KD.";
    if (good && ins.length !== auto.length) m.textContent = "✓ Adds up to " + kd3(total) + " KD";
  }
  /** the total can be typed in the box only when there is one work line with no hours / days on it (it becomes a fixed amount) */
  function oneLine(f) {
    var l = f.querySelectorAll(".lbw-line"); if (l.length !== 1) return null;
    var x = readLines(f)[0]; return x.basis === "lump" || (x.days ? !x.amount : !num(x.qty)) ? l[0] : null;
  }
  function evenSplit(j) { var n = j.whSplit.length, a = r3(num(j.total) / n); return j.whSplit.every(function (x) { return Math.abs(num(x.amount) - a) < 0.0015 * n; }); }
  function readSplit(f) { return Array.prototype.map.call(f.querySelectorAll("#lb-split [data-sw]"), function (i) { var w = i.getAttribute("data-sw"); return { wh: w, name: plName(w), amount: r3(i.value) }; }); }
  // 8.9.161 which customer the work was for (optional)
  function custOpts(cur, curName) {
    var l = (L.custs || []).filter(function (c) { return c.active !== false || c.id === cur; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    if (cur && !l.some(function (c) { return c.id === cur; })) l.unshift({ id: cur, name: curName || cur });
    return '<option value="">No customer – our own work</option>' + l.map(function (c) { return '<option value="' + e(c.id) + '"' + (c.id === cur ? " selected" : "") + ">" + e(c.name || "") + "</option>"; }).join("");
  }
  function custName(id, old) { var c = (L.custs || []).filter(function (x) { return x.id === id; })[0]; return c ? c.name || "" : old && old.custId === id ? old.custName || "" : ""; }
  function fillCust() { // the customers arrived while the form is already open
    var s = document.getElementById("f-lbcust"); if (!s) return;
    s.innerHTML = custOpts(s.value, custName(s.value, job(document.getElementById("lb-form").getAttribute("data-id"))));
    if (A.searchSelects) A.searchSelects(s.closest(".field"));
  }
  function party(id) { return L.parties.filter(function (p) { return p.id === id; })[0] || null; }
  function job(id) { return L.jobs.filter(function (j) { return j.id === id; })[0] || null; }
  function paidOf(j) { return r3((j.payments || []).reduce(function (s, p) { return s + num(p.amount); }, 0)); }
  function balOf(j) { return r3(num(j.total) - paidOf(j)); }
  function live2(j) { return j.status !== "rejected"; }
  function owed(j) { return ["approved", "part", "checked", "submitted"].indexOf(j.status) >= 0 ? Math.max(0, balOf(j)) : 0; }
  function stChip(j) { var s = j.status === "submitted" && emOf(j) ? ["⏳ Waiting for EZ Management", "warn"] : ST[j.status] || [j.status, ""]; return '<span class="status ' + s[1] + '">' + e(s[0]) + "</span>"; }
  function kindName(j) { return j.kind === "labour" ? "👷 Outside labour" : "🏗️ Contractor job"; }
  function tradesOf(j) { var t = []; (j.lines || []).forEach(function (l) { if (l.trade && t.indexOf(l.trade) < 0) t.push(l.trade); }); return t; }
  // 8.9.163 day by day (optional) on a work line: days [{date, workers, from, to, qty (hours / days of each worker), rate (empty = the line's rate), amount, note}]
  function daysOf(l) { return (l && l.days) || []; }
  function dayAmt(l, d) { return l.basis === "lump" ? 0 : r3((num(d.workers) || 1) * num(d.qty) * (num(d.rate) || num(l.rate))); }
  function timeH(a, b) { // hours between two times; past midnight counts to the next day
    if (!/^\d\d:\d\d$/.test(a || "") || !/^\d\d:\d\d$/.test(b || "") || a === b) return 0;
    var m = Number(b.slice(0, 2)) * 60 + Number(b.slice(3)) - Number(a.slice(0, 2)) * 60 - Number(a.slice(3)); return Math.round((m < 0 ? m + 1440 : m) / 60 * 100) / 100;
  }
  function timeText(d) { var h = timeH(d.from, d.to); return d.from || d.to ? (d.from || "…") + " – " + (d.to || "…") + (h ? " (" + h + " h)" : "") : ""; }
  function dayText(l, d) {
    var w = num(d.workers) || 1, t = w + (w === 1 ? " worker" : " workers");
    if (l.basis !== "lump") t += " × " + num(d.qty) + (l.basis === "hour" ? " h" : num(d.qty) === 1 ? " day" : " days") + " × " + kd3(num(d.rate) || num(l.rate)) + " KD";
    return t;
  }
  function nextDay(ds) { var d = new Date(Number(ds.slice(0, 4)), Number(ds.slice(5, 7)) - 1, Number(ds.slice(8, 10)) + 1, 12), z = function (n) { return (n < 10 ? "0" : "") + n; }; return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()); }
  function lineText(l) {
    var ds = daysOf(l), nd = ds.length + (ds.length === 1 ? " entry" : " entries") + " day by day";
    if (l.basis === "lump") return "Fixed amount" + (ds.length ? " · " + nd : "");
    if (ds.length) return nd + " · " + num(l.qty) + (l.basis === "hour" ? " work hours" : " work days") + " in total";
    var w = num(l.workers) || 1;
    return (w > 1 ? w + " workers × " : "") + num(l.qty) + (l.basis === "hour" ? " h" : " day" + (num(l.qty) === 1 ? "" : "s")) + " × " + kd3(l.rate) + " KD";
  }
  function lineAmt(l) { return l.basis === "lump" ? r3(l.amount) : daysOf(l).length ? r3(daysOf(l).reduce(function (t, d) { return t + dayAmt(l, d); }, 0)) : r3((num(l.workers) || 1) * num(l.qty) * num(l.rate)); }
  function userName(uid) { var u = (A.st.users || []).filter(function (x) { return x.uid === uid; })[0]; return u ? u.name || "" : ""; }

  /* ---------- who does what ---------- */
  // 8.9.213 (owner): no manager check for EZ Management's own jobs (em); the main account's own are approved at once, see audit.js
  function emUids() { return A.ownerUids ? A.ownerUids() : []; }
  function isEm() { return isMain() || emUids().indexOf(me().uid) >= 0; }
  function emOf(j) { return !!j && (j.em === true || (isMain() && emUids().indexOf(j.byUid) >= 0)); }
  /** new or sent again: tell whoever is next */
  function sent(j) {
    var body = (j.no || "") + " · " + j.partyName + " · " + j.title + " · " + kd3(j.total) + " KD · by " + (me().name || ""), what = j.kind === "labour" ? "Outside labour" : "Contractor job";
    if (isMain() && j.byUid === me().uid) {
      var t = Date.now();
      return db().collection("lbjobs").doc(j.id).update({ status: paidOf(j) > 0 ? "part" : "approved", note: "", approvedBy: me().name || "", approvedByUid: me().uid, approvedAt: t, updatedAt: t,
        history: (j.history || []).concat([hist("approved", "EZ Management’s own entry – no approval needed")]) })
        .then(function () { pingTo(info().pay.filter(function (u) { return u !== me().uid; }), "💵 To pay: " + (j.no || "") + " " + j.partyName, body, j.id); }).catch(function () {}).then(function () { return j.id; });
    }
    pingTo(j.em ? mainTo() : ["_managers"].concat(mainTo()), "👷 " + what + (j.em ? " to approve" : " to check"), body, j.id);
    return Promise.resolve(j.id);
  }
  function myStep(j) {
    var mine = j.byUid === me().uid;
    if (j.status === "returned" && mine) return "fix";
    if ((j.status === "submitted" || j.status === "checked") && isMain()) return "approve";
    if (j.status === "submitted" && !emOf(j) && mgr() && !mine) return "check";
    if ((j.status === "approved" || j.status === "part") && payer()) return "pay";
    return "";
  }
  function todo() { return L.jobs.filter(function (j) { return !!myStep(j); }); }
  function canEdit(j) {
    if (isMain()) return j.status !== "paid" && j.status !== "rejected";
    return j.byUid === me().uid && (j.status === "submitted" || j.status === "returned");
  }

  /* ---------- data ---------- */
  function listOf(s) { return s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); }
  function stopAll() {
    L.unsub.concat(L.jUnsub).forEach(function (f) { try { f(); } catch (x) {} });
    L.unsub = []; L.jUnsub = []; L.mode = ""; L.parties = []; L.jobs = []; L.custs = []; L.pl = L.jl = false; L.err = ""; L.phC = {};
  }
  function start() {
    if (L.unsub.length || !can()) return;
    L.unsub.push(db().collection("lbparties").onSnapshot(function (s) { L.parties = listOf(s); L.pl = true; A.refresh(); },
      function (x) { L.pl = true; L.err = errText(x); A.refresh(); }));
    L.unsub.push(A.S.watchCustomers(function (l) { L.custs = l || []; fillCust(); }));
    watchJobs();
  }
  function watchJobs() {
    if (!can()) return;
    var mode = seeAll() ? "all" : "mine";
    if (mode === L.mode) return;
    L.jUnsub.forEach(function (f) { try { f(); } catch (x) {} });
    L.jUnsub = []; L.mode = mode; L.jl = false;
    var q = mode === "all" ? db().collection("lbjobs") : db().collection("lbjobs").where("byUid", "==", me().uid);
    L.jUnsub.push(q.onSnapshot(function (s) { L.jobs = listOf(s); L.jl = true; L.err = ""; A.refresh(); },
      function (x) { L.jl = true; L.err = errText(x); A.refresh(); }));
  }
  function loaded() { return L.pl && L.jl; }
  function photo(id) {
    if (L.phC[id] !== undefined) return Promise.resolve(L.phC[id]);
    return db().collection("lbphotos").doc(id).get().then(function (s) { L.phC[id] = s.exists ? s.data().data : ""; return L.phC[id]; }).catch(function () { return ""; });
  }
  function uploadPh(list) {
    var ids = [];
    return list.reduce(function (pr, d) {
      return pr.then(function () { var r = db().collection("lbphotos").doc(); ids.push(r.id); L.phC[r.id] = d; return r.set({ data: d, ownerUid: me().uid, createdAt: Date.now() }); });
    }, Promise.resolve()).then(function () { return ids; });
  }
  function pingTo(to, title, body, id, high) { to = (to || []).filter(function (u, i, a) { return u && u !== me().uid && a.indexOf(u) === i; }); if (A.ping && to.length) A.ping(to, { title: title, body: body, href: id ? "#/lb/j/" + id : "#/lb", prio: high ? "high" : "" }); }
  function mainTo() { var m = info().main; return m ? [m] : []; }

  /* ---------- Expenses card ---------- */
  function card() {
    A = window.EZApp; if (!can()) return "";
    start();
    var t = todo().length, ow = L.jobs.reduce(function (s, j) { return s + owed(j); }, 0);
    var mon = L.jobs.filter(function (j) { return j.ym === ymNow() && live2(j); });
    return '<a class="card rn-exp" href="#/lb"><span class="rn-exp-i">👷</span><span class="rn-exp-t"><b>Outside labour &amp; contractors</b><small>' +
      (!loaded() ? "Loading…" : mon.length || ow ? e(monName(ymNow())) + " · " + kd3(A.sum(mon, function (j) { return num(j.total); })) + " KD · still to pay " + kd3(ow) + " KD" : "Labour by hour / day, contractors, quotations, advances") + "</small>" +
      (t ? "<em>📝 " + t + " to do</em>" : "") + '</span><span class="rn-exp-a">›</span></a>';
  }

  /* ---------- main page ---------- */
  function jobRow(j) {
    var p = paidOf(j), t = num(j.total), pct = t > 0 ? Math.min(100, p / t * 100) : 0;
    return '<a class="card lb-row" href="#/lb/j/' + e(j.id) + '"><div class="spread"><b>' + e(j.title || "") + '</b><b class="lb-amt">' + kd3(t) + ' KD</b></div>' +
      '<div class="sub">' + (j.kind === "labour" ? "👷 " : "🏗️ ") + e(j.partyName || "") + " · " + e(j.whName || plName(j.wh)) + " · " + e(sd(j.date)) + (j.no ? " · " + e(j.no) : "") + "</div>" +
      (j.custName ? '<div class="sub">👤 For customer: <b>' + e(j.custName) + "</b></div>" : "") +
      '<div class="lb-tr">' + tradesOf(j).map(function (x) { return '<span class="lb-chip">' + e(x) + "</span>"; }).join("") + "</div>" +
      '<div class="spread" style="margin-top:6px">' + stChip(j) + '<span class="sub">Paid ' + kd3(p) + (balOf(j) > 0.0005 && live2(j) ? " · owed <b>" + kd3(balOf(j)) + "</b>" : "") + "</span></div>" +
      (p > 0 ? '<div class="lb-bar"><i style="width:' + pct + '%"></i></div>' : "") + "</a>";
  }
  function list(l, empty) {
    l = l.slice().sort(function (a, b) { return (b.date || "").localeCompare(a.date || "") || (b.at || 0) - (a.at || 0); });
    return l.length ? l.map(jobRow).join("") : '<div class="card empty">' + e(empty) + "</div>";
  }
  function view() {
    if (!can()) return back("#/exp", "Expenses") + '<div class="card empty"><b>Outside labour &amp; contractors</b>For supervisors and above.</div>';
    start(); watchJobs();
    var h = back("#/exp", "Expenses") + '<div class="spread"><h1>👷 Outside labour &amp; contractors</h1></div>' +
      '<p class="sub">Labour paid by the hour or the day, and contractor jobs (electrical, concrete, welding, carpentry, maintenance…). One job can have several kinds of work. Steps: supervisor adds → manager checks → EZ Management approves → the accountant pays (advance, part, final) with a receipt photo.</p>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap;margin:6px 0 12px"><a class="btn primary" href="#/lb/new/labour">＋ 👷 Outside labour</a><a class="btn primary" href="#/lb/new/contract">＋ 🏗️ Contractor job</a></div>';
    if (L.err) h += '<div class="banner bad">' + e(L.err) + "</div>";
    if (!loaded()) return h + '<div class="card empty">Loading…</div>';
    var ym = ymNow(), mon = L.jobs.filter(function (j) { return j.ym === ym && live2(j); });
    var paidM = 0; L.jobs.forEach(function (j) { (j.payments || []).forEach(function (p) { if ((p.date || "").slice(0, 7) === ym) paidM += num(p.amount); }); });
    var ow = L.jobs.reduce(function (s, j) { return s + owed(j); }, 0), t = todo();
    h += '<div class="card lb-hero"><div class="lb-hk"><div><small>' + e(monName(ym)) + " jobs</small><b>" + kd3(A.sum(mon, function (j) { return num(j.total); })) + "</b><small>KD · " + mon.length + " job" + (mon.length === 1 ? "" : "s") + "</small></div>" +
      "<div><small>Paid this month</small><b>" + kd3(paidM) + "</b><small>KD</small></div><div><small>Still to pay</small><b>" + kd3(ow) + "</b><small>KD · all jobs</small></div>" +
      "<div><small>For you</small><b>" + t.length + "</b><small>to do</small></div></div></div>";
    var tabs = [["todo", "📝 To do" + (t.length ? " (" + t.length + ")" : "")], ["jobs", "🧾 Jobs"], ["owed", "💵 Still to pay"], ["parties", "👥 Contractors"], ["report", "📊 Report"]];
    h += '<div class="chips lb-tabs">' + tabs.map(function (x) { return '<button class="chip' + (L.tab === x[0] ? " on" : "") + '" data-lb="tab" data-v="' + x[0] + '">' + x[1] + "</button>"; }).join("") + "</div>";
    if (L.tab === "todo") {
      var mine = L.jobs.filter(function (j) { return j.byUid === me().uid && ["submitted", "checked", "approved", "part"].indexOf(j.status) >= 0 && !myStep(j); });
      return h + list(t, "Nothing waiting for you.") + (mine.length ? '<div class="section-title"><h2>Added by me – in progress</h2></div>' + list(mine, "") : "");
    }
    if (L.tab === "owed") return h + list(L.jobs.filter(function (j) { return owed(j) > 0.0005; }), "Nothing owed.");
    if (L.tab === "parties") return h + partiesHtml();
    if (L.tab === "report") return h + reportHtml();
    var ms = A.lastMonths(12); if (!L.ym || ms.indexOf(L.ym) < 0) L.ym = ms[0];
    var l = L.jobs.filter(function (j) { return j.ym === L.ym && (L.wh === "all" || inWh(j, L.wh)); });
    return h + '<div class="chips">' + ms.map(function (k) { return '<button class="chip' + (L.ym === k ? " on" : "") + '" data-lb="ym" data-v="' + k + '">' + e(A.monthLabel(k)) + "</button>"; }).join("") + "</div>" +
      '<div class="chips"><button class="chip' + (L.wh === "all" ? " on" : "") + '" data-lb="wh" data-v="all">All places</button>' + places().map(function (p) { return '<button class="chip' + (L.wh === p[0] ? " on" : "") + '" data-lb="wh" data-v="' + e(p[0]) + '">' + e(p[1]) + "</button>"; }).join("") + "</div>" +
      list(l, "No jobs in " + monName(L.ym) + ".");
  }

  /* ---------- contractors ---------- */
  function partyStats(pid) {
    var js = L.jobs.filter(function (j) { return j.partyId === pid && live2(j); });
    return { n: js.length, total: A.sum(js, function (j) { return num(j.total); }), paid: A.sum(js, paidOf), owed: A.sum(js, owed), jobs: js };
  }
  function partiesHtml() {
    var ps = L.parties.slice().sort(function (a, b) { return (a.active === false) - (b.active === false) || (a.name || "").localeCompare(b.name || ""); });
    return '<div class="row" style="margin-bottom:10px"><button class="btn small primary" data-lb="pnew">＋ Add contractor / labour supplier</button></div>' +
      (ps.length ? ps.map(function (p) {
        var s = partyStats(p.id);
        return '<a class="card lb-row' + (p.active === false ? " off" : "") + '" href="#/lb/p/' + e(p.id) + '"><div class="spread"><b>' + e(p.name) + '</b><span class="lb-chip">' + e(PKIND[p.kind] || "") + "</span></div>" +
          '<div class="sub">' + e((p.trades || []).join(" · ") || "—") + (p.phone ? " · 📞 " + e(p.phone) : "") + "</div>" +
          '<div class="sub">' + s.n + " job" + (s.n === 1 ? "" : "s") + " · " + kd3(s.total) + " KD · paid " + kd3(s.paid) + (s.owed > 0.0005 ? " · <b>owed " + kd3(s.owed) + " KD</b>" : "") + (p.active === false ? " · not used now" : "") + "</div></a>";
      }).join("") : '<div class="card empty">No contractors yet. Add one, or add it while making a job.</div>');
  }
  function partySheet(id, onSaved) {
    var p = id ? party(id) || {} : { kind: "person", trades: [] };
    var tr = (p.trades || []).slice(), kind = p.kind || "person";
    A.sheet('<h2 style="margin:0 0 6px">' + (id ? "Edit contractor" : "＋ Contractor / labour supplier") + '</h2><form id="lb-pf" class="stack" novalidate>' +
      '<div class="field"><label>Who are they?</label><div class="chips" id="lb-pk">' + Object.keys(PKIND).map(function (k) { return '<button type="button" class="chip' + (kind === k ? " on" : "") + '" data-k="' + k + '">' + PKIND[k] + "</button>"; }).join("") + "</div></div>" +
      A.field("lbp-name", "Name (company or person)", "text", p.name || "", 'required autocomplete="off"') +
      '<div class="grid2">' + A.field("lbp-phone", "Mobile", "tel", p.phone || "", 'autocomplete="off"') + A.field("lbp-id", "CR no. / Civil ID (optional)", "text", p.idNo || "", 'autocomplete="off"') + "</div>" +
      '<div class="field"><label>What work do they do? (tick all)</label><div class="chips" id="lb-ptr">' + TRADES.map(function (t) { return '<button type="button" class="chip' + (tr.indexOf(t) >= 0 ? " on" : "") + '" data-t="' + e(t) + '">' + e(t) + "</button>"; }).join("") + "</div></div>" +
      '<div class="grid2">' + A.field("lbp-rh", "Usual rate per hour (KD)", "number", p.rateHr || "", 'step="0.001" min="0" inputmode="decimal"') + A.field("lbp-rd", "Usual rate per day (KD)", "number", p.rateDay || "", 'step="0.001" min="0" inputmode="decimal"') + "</div>" +
      A.field("lbp-rl", "Usual fixed amount (KD) – paid by the job, not hours / days (optional)", "number", p.rateLump || "", 'step="0.001" min="0" inputmode="decimal"') +
      A.field("lbp-note", "Note (optional)", "text", p.note || "", 'autocomplete="off"') +
      (id ? '<label class="check"><input type="checkbox" id="lbp-act"' + (p.active !== false ? " checked" : "") + "><span>Still used (untick to hide from the list)</span></label>" : "") +
      '<div id="lbp-m" class="banner bad" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></div></form>', function (box, close) {
      box.querySelectorAll("#lb-pk [data-k]").forEach(function (b) { b.addEventListener("click", function () { kind = b.getAttribute("data-k"); box.querySelectorAll("#lb-pk .chip").forEach(function (c) { c.classList.toggle("on", c === b); }); }); });
      box.querySelectorAll("#lb-ptr [data-t]").forEach(function (b) { b.addEventListener("click", function () { var t = b.getAttribute("data-t"), i = tr.indexOf(t); if (i >= 0) tr.splice(i, 1); else tr.push(t); b.classList.toggle("on", i < 0); }); });
      box.querySelector("#lb-pf").addEventListener("submit", function (ev) {
        ev.preventDefault();
        var g = function (k) { var el = box.querySelector("#f-" + k); return el ? el.value.trim() : ""; }, m = box.querySelector("#lbp-m");
        var name = g("lbp-name");
        if (!name) { m.hidden = false; m.textContent = "Type the name."; return; }
        var dup = L.parties.filter(function (x) { return x.id !== id && (x.name || "").trim().toLowerCase() === name.toLowerCase(); })[0];
        if (dup) { m.hidden = false; m.textContent = "“" + dup.name + "” is already on the list."; return; }
        var d = { name: name, kind: kind, phone: g("lbp-phone"), idNo: g("lbp-id"), trades: tr, rateHr: r3(g("lbp-rh")), rateDay: r3(g("lbp-rd")), rateLump: r3(g("lbp-rl")), note: g("lbp-note"), updatedAt: Date.now(), updBy: me().name || "" };
        if (id) d.active = box.querySelector("#lbp-act").checked; else { d.active = true; d.at = Date.now(); d.by = me().name || ""; d.byUid = me().uid; }
        var btn = box.querySelector("button[type=submit]"); btn.disabled = true;
        var ref = id ? db().collection("lbparties").doc(id) : db().collection("lbparties").doc();
        (id ? ref.update(d) : ref.set(d)).then(function () {
          d.id = ref.id;
          if (!id && !party(ref.id)) L.parties.push(d);
          close(); A.toast("Saved"); if (onSaved) onSaved(d);
        }).catch(function (er) { btn.disabled = false; m.hidden = false; m.textContent = errText(er); });
      });
    });
  }
  function viewParty(id) {
    if (!can()) return view();
    start(); watchJobs();
    if (!loaded()) return back("#/lb", "Outside labour") + '<div class="card empty">Loading…</div>';
    var p = party(id); if (!p) return back("#/lb", "Outside labour") + '<div class="card empty">Not found.</div>';
    var s = partyStats(id), pays = [];
    s.jobs.forEach(function (j) { (j.payments || []).forEach(function (q) { pays.push({ j: j, p: q }); }); });
    pays.sort(function (a, b) { return (b.p.date || "").localeCompare(a.p.date || ""); });
    var ph = (p.phone || "").replace(/[^\d+]/g, ""), wa = ph.replace(/^\+/, "");
    if (wa && wa.length <= 8) wa = "965" + wa;
    return back("#/lb", "Outside labour") + '<div class="spread"><h1>' + e(p.name) + '</h1><button class="btn small" data-lb="pedit" data-v="' + e(id) + '">✏️ Edit</button></div>' +
      '<p class="sub">' + e(PKIND[p.kind] || "") + " · " + e((p.trades || []).join(" · ") || "—") + (p.idNo ? " · ID " + e(p.idNo) : "") + "</p>" +
      (ph ? '<div class="row" style="gap:8px;margin-bottom:10px"><a class="btn small" href="tel:' + e(ph) + '">📞 Call</a><a class="btn small" href="https://wa.me/' + e(wa) + '" target="_blank" rel="noopener">💬 WhatsApp</a></div>' : "") +
      '<div class="kpis">' + A.kpi("Jobs", s.n, "", "") + A.kpi("Total", kd3(s.total), "KD", "") + A.kpi("Paid", kd3(s.paid), "KD", "") + A.kpi("Still to pay", kd3(s.owed), "KD", "", s.owed > 0.0005) + "</div>" +
      ((p.rateHr || p.rateDay || p.rateLump) ? '<p class="sub">Usual rate: ' + [p.rateHr ? kd3(p.rateHr) + " KD / hour" : "", p.rateDay ? kd3(p.rateDay) + " KD / day" : "", p.rateLump ? kd3(p.rateLump) + " KD fixed amount" : ""].filter(Boolean).join(" · ") + "</p>" : "") +
      '<div class="row" style="gap:8px;flex-wrap:wrap;margin:10px 0"><button class="btn" data-lb="ppdf" data-v="' + e(id) + '">⬇ Statement PDF</button>' + (A.canShare && A.canShare() ? '<button class="btn" data-lb="ppdf" data-share="1" data-v="' + e(id) + '">↗ Share statement</button>' : "") + "</div>" +
      '<div class="section-title"><h2>Jobs</h2></div>' + list(s.jobs, "No jobs yet.") +
      '<div class="section-title"><h2>Payments (' + pays.length + ")</h2></div>" + (pays.length ? '<div class="card flush">' + pays.map(function (x) {
        return '<a class="lb-pay" href="#/lb/j/' + e(x.j.id) + '"><span><b>' + kd3(x.p.amount) + " KD</b> · " + e(PTYPE[x.p.type] || "") + "<small>" + e(sd(x.p.date)) + " · " + e(x.p.method || "") + " · " + e(x.j.no || "") + " " + e(x.j.title || "") + "</small></span><span>›</span></a>";
      }).join("") + "</div>" : '<div class="card empty">No payments yet.</div>');
  }

  /* ---------- job form ---------- */
  function dayRow(d) {
    d = d || {}; var own = d.qty && num(d.qty) !== timeH(d.from, d.to);
    return '<div class="lbw-day"><div class="lbd-a"><div class="field"><label>Date</label><input data-d="date" type="date" max="' + A.today() + '" value="' + e(d.date || "") + '"></div>' +
      '<div class="field"><label>Workers</label><input data-d="workers" type="number" min="1" step="1" inputmode="numeric" value="' + e(d.workers || 1) + '"></div>' +
      '<div class="field lbd-q"><label class="lbd-ql">Days</label><input data-d="qty" type="number" min="0" step="0.25" inputmode="decimal" value="' + e(d.qty || "") + '"' + (own ? ' data-own="1"' : "") + "></div></div>" +
      '<div class="lbd-b"><div class="field"><label>From (optional)</label><input data-d="from" type="time" value="' + e(d.from || "") + '"></div>' +
      '<div class="field"><label>To (optional)</label><input data-d="to" type="time" value="' + e(d.to || "") + '"></div></div>' +
      '<div class="lbd-c"><div class="field lbd-r"><label>Rate (optional)</label><input data-d="rate" type="number" min="0" step="0.001" inputmode="decimal" value="' + e(d.rate || "") + '"></div>' +
      '<div class="field lbd-n"><label>Note (optional)</label><input data-d="note" type="text" autocomplete="off" value="' + e(d.note || "") + '"></div></div>' +
      '<div class="spread"><span class="hint" data-d="sum"></span><button type="button" class="link" data-lb="ddel">Remove this day</button></div></div>';
  }
  function lineRow(l, i) {
    l = l || {};
    var b = l.basis || "day";
    return '<div class="lbw-line" data-i="' + i + '"><div class="spread"><b>Work ' + (i + 1) + '</b><button type="button" class="link" data-lb="ldel">Remove</button></div>' +
      '<div class="grid2"><div class="field"><label>Kind of work</label><select data-l="trade" data-nosearch>' + TRADES.map(function (t) { return '<option' + (t === (l.trade || "") ? " selected" : "") + ">" + e(t) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label>Paid</label><select data-l="basis" data-nosearch>' + Object.keys(BASIS).map(function (k) { return '<option value="' + k + '"' + (k === b ? " selected" : "") + ">" + BASIS[k] + "</option>"; }).join("") + "</select></div></div>" +
      '<div class="grid3 lb-hd"' + (b === "lump" ? " hidden" : "") + '><div class="field lb-wf"><label>Workers</label><input data-l="workers" type="number" min="1" step="1" inputmode="numeric" value="' + e(l.workers || 1) + '"></div>' +
      '<div class="field lb-qf"><label class="lb-ql">' + (b === "hour" ? "Hours" : "Days") + '</label><input data-l="qty" type="number" min="0" step="0.25" inputmode="decimal" value="' + e(l.qty || "") + '"></div>' +
      '<div class="field"><label class="lb-rl">KD ' + (b === "hour" ? "per hour" : "per day") + '</label><input data-l="rate" type="number" min="0" step="0.001" inputmode="decimal" value="' + e(l.rate || "") + '"></div></div>' +
      '<div class="field lb-lp"' + (b === "lump" ? "" : " hidden") + '><label>Amount (KD)</label><input data-l="amount" type="number" min="0" step="0.001" inputmode="decimal" value="' + e(b === "lump" ? l.amount || "" : "") + '"></div>' +
      '<div class="lb-days">' + daysOf(l).map(dayRow).join("") + '</div><button type="button" class="btn small" data-lb="dadd">📅 Record day by day (optional)</button>' +
      '<div class="field" style="margin-top:8px"><label>Details (optional)</label><input data-l="note" type="text" autocomplete="off" value="' + e(l.note || "") + '" placeholder="e.g. welding the rack legs, 3 bags cement"></div>' +
      '<div class="lb-lt">= <b data-l="tot">' + kd3(lineAmt({ basis: b, workers: l.workers || 1, qty: l.qty, rate: l.rate, amount: l.amount, days: l.days })) + "</b> KD</div></div>";
  }
  function viewForm(kind, id) {
    if (!can()) return view();
    start();
    var j = id ? job(id) : null;
    if (id && !loaded()) return '<div class="card empty">Loading…</div>';
    if (id && (!j || !canEdit(j))) return back("#/lb", "Outside labour") + '<div class="card empty">This job can\'t be changed now.</div>';
    j = j || { kind: kind === "contract" ? "contract" : "labour", lines: [{ trade: kind === "contract" ? "Maintenance" : "General labour", basis: kind === "contract" ? "lump" : "day", workers: 1 }], date: A.today() };
    if (L.formId !== (id || "new-" + j.kind)) { L.formId = id || "new-" + j.kind; L.ph = { quote: [], work: [] }; L.keep = { quote: (j.quotePhotoIds || []).slice(), work: (j.photoIds || []).slice() }; }
    var ps = L.parties.filter(function (p) { return p.active !== false || p.id === j.partyId; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    var q = j.quote || null;
    return back(id ? "#/lb/j/" + id : "#/lb", id ? j.no : "Outside labour") + "<h1>" + (id ? "Edit " + e(j.no) : j.kind === "labour" ? "👷 Outside labour" : "🏗️ Contractor job") + "</h1>" +
      (!id && window.EZPetty && window.EZPetty.myFunds().length ? '<a class="banner warn" style="display:block" href="#/exp/new/_pc">💵 Paid from the petty cash you hold? Add it there instead →</a>' : "") +
      '<form id="lb-form" class="stack" novalidate data-id="' + e(id || "") + '">' +
      '<div class="field"><label>Type</label><div class="chips" id="lb-kind">' + [["labour", "👷 Outside labour (hours / days)"], ["contract", "🏗️ Contractor job"]].map(function (k) { return '<button type="button" class="chip' + (j.kind === k[0] ? " on" : "") + '" data-v="' + k[0] + '">' + k[1] + "</button>"; }).join("") + '</div><input type="hidden" name="kind" value="' + e(j.kind) + '"></div>' +
      '<div class="card stack"><div class="field"><label for="f-party">Contractor / labour supplier</label><div class="row" style="gap:8px"><select id="f-party" name="partyId" style="flex:1"><option value="">Choose…</option>' +
      ps.map(function (p) { return '<option value="' + e(p.id) + '"' + (p.id === j.partyId ? " selected" : "") + ">" + e(p.name + " · " + (PKIND[p.kind] || "").replace(/^\S+\s/, "")) + "</option>"; }).join("") +
      '</select><button type="button" class="btn small" data-lb="pnewf">＋ New</button></div><span class="hint" id="lb-pinfo"></span></div>' +
      '<div class="field"><label>Where (warehouse / place) – tap one or more</label><div class="chips lb-whs" id="lb-whs">' + places().map(function (p) { return '<button type="button" class="chip' + (inWh(j, p[0]) ? " on" : "") + '" data-v="' + e(p[0]) + '">' + e(p[1]) + "</button>"; }).join("") + '</div><input type="hidden" name="wh" value="' + e(placeIds(j).join("|")) + '"></div>' +
      '<div id="lb-split" class="lb-split" hidden></div>' +
      '<div class="field"><label for="f-lbcust">For which customer? (optional)</label><div><select id="f-lbcust" name="custId">' + custOpts(j.custId || "", j.custName || "") + "</select></div></div>" +
      A.field("title", "What work (short)", "text", j.title || "", 'required autocomplete="off" placeholder="e.g. Repair loading bay door, unloading 2 containers"') +
      '<div class="field"><label for="f-desc">Details (optional)</label><textarea id="f-desc" name="desc">' + e(j.desc || "") + "</textarea></div>" +
      '<div class="grid2">' + A.field("date", "Work date (from)", "date", j.date || A.today(), 'required') + A.field("dateTo", "To (optional)", "date", j.dateTo || "", "") + '</div><span class="hint" id="lb-span"></span></div>' +
      '<div class="section-title"><h2>Work and price</h2></div><p class="sub" style="margin-top:-6px">One line for each kind of work – e.g. the same technician did welding, cement work and carpentry: add three lines.</p>' +
      '<div id="lbw-lines">' + (j.lines || []).map(lineRow).join("") + "</div>" +
      '<button type="button" class="btn small" data-lb="ladd">＋ Add another kind of work</button>' +
      '<div class="card lb-total"><span>Total</span><b id="lb-tot">0.000</b><span>KD</span></div>' +
      '<div class="card stack"><label class="check"><input type="checkbox" id="f-hasq"' + (q ? " checked" : "") + "><span>📄 They gave a quotation</span></label>" +
      '<div id="lb-q"' + (q ? "" : " hidden") + '><div class="grid3">' + A.field("qno", "Quotation no.", "text", (q && q.no) || "", 'autocomplete="off"') + A.field("qdate", "Date", "date", (q && q.date) || "", "") + A.field("qamt", "Quoted amount (KD)", "number", (q && q.amount) || "", 'step="0.001" min="0" inputmode="decimal"') + "</div>" +
      '<label><b>Photo of the quotation</b></label><div class="au-phs" data-lbph="quote"></div><div class="row" style="gap:8px;flex-wrap:wrap"><label class="btn small">📷 Take photo<input type="file" accept="image/*" capture="environment" data-lbpick="quote" hidden></label><label class="btn small">🖼 Choose<input type="file" accept="image/*" multiple data-lbpick="quote" hidden></label></div>' +
      '<div class="hint" id="lb-qdiff"></div></div></div>' +
      '<div class="card stack"><label><b>📷 Photos – the work, bill / invoice, timesheet (at least one photo here or of the quotation)</b></label><div class="au-phs" data-lbph="work"></div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap"><label class="btn small">📷 Take photo<input type="file" accept="image/*" capture="environment" data-lbpick="work" hidden></label><label class="btn small">🖼 Choose<input type="file" accept="image/*" multiple data-lbpick="work" hidden></label></div></div>' +
      '<div id="lb-msg" class="banner bad" hidden></div>' +
      '<div class="sticky-actions"><a class="btn" href="' + (id ? "#/lb/j/" + e(id) : "#/lb") + '">Cancel</a><button class="btn primary" type="submit">' + (id ? "Save" : isMain() ? "Save – send to accountant" : "Send for approval") + "</button></div></form>";
  }
  function readLines(f) {
    return Array.prototype.map.call(f.querySelectorAll(".lbw-line"), function (r) {
      var g = function (k) { var el = r.querySelector('[data-l="' + k + '"]'); return el ? el.value.trim() : ""; };
      var l = { trade: g("trade"), basis: g("basis"), workers: g("basis") === "lump" ? 0 : Math.max(1, Math.round(num(g("workers")) || 1)), qty: g("basis") === "lump" ? 0 : r3(g("qty")), rate: g("basis") === "lump" ? 0 : r3(g("rate")), amount: 0, note: g("note") };
      var days = Array.prototype.map.call(r.querySelectorAll(".lbw-day"), function (x) {
        var v = function (k) { return x.querySelector('[data-d="' + k + '"]').value.trim(); }, lump = l.basis === "lump";
        var d = { date: v("date"), workers: Math.max(1, Math.round(num(v("workers")) || 1)), from: v("from"), to: v("to"), qty: lump ? 0 : r3(v("qty")), rate: lump ? 0 : r3(v("rate")), amount: 0, note: v("note") };
        d.amount = dayAmt(l, d); return d;
      });
      if (days.length) { l.days = days; if (l.basis !== "lump") { l.workers = 1; l.qty = r3(days.reduce(function (t, d) { return t + d.workers * d.qty; }, 0)); } }
      l.amount = g("basis") === "lump" ? r3(g("amount")) : lineAmt(l);
      return l;
    });
  }
  function daySpan(lines) { // first and last date of the day by day record
    var d = []; lines.forEach(function (l) { daysOf(l).forEach(function (x) { if (x.date) d.push(x.date); }); });
    d.sort(); return d.length ? [d[0], d[d.length - 1]] : null;
  }
  function calc(f) {
    var tot = 0;
    f.querySelectorAll(".lbw-line").forEach(function (r, i) {
      var b = r.querySelector('[data-l="basis"]').value;
      r.querySelector(".lb-hd").hidden = b === "lump"; r.querySelector(".lb-lp").hidden = b !== "lump";
      r.querySelector(".lb-ql").textContent = b === "hour" ? "Hours" : "Days";
      r.querySelector(".lb-rl").textContent = "KD " + (b === "hour" ? "per hour" : "per day");
      r.querySelector("b").textContent = "Work " + (i + 1);
      var rows = r.querySelectorAll(".lbw-day"), dd = rows.length > 0;
      if (b !== "lump") { // hours <-> days: a quantity or rate typed for the other unit must not be counted
        var was = r.getAttribute("data-unit"); r.setAttribute("data-unit", b);
        if (was && was !== b) rows.forEach(function (x) { var q = x.querySelector('[data-d="qty"]'); q.value = ""; q.removeAttribute("data-own"); x.querySelector('[data-d="rate"]').value = ""; });
      }
      r.querySelector(".lb-wf").hidden = r.querySelector(".lb-qf").hidden = dd;
      r.querySelector('[data-lb="dadd"]').textContent = dd ? "＋ Add another day" : "📅 Record day by day (optional)";
      rows.forEach(function (x) {
        var q = x.querySelector('[data-d="qty"]'), h = timeH(x.querySelector('[data-d="from"]').value, x.querySelector('[data-d="to"]').value);
        x.querySelector(".lbd-q").hidden = x.querySelector(".lbd-r").hidden = b === "lump";
        x.querySelector(".lbd-ql").textContent = b === "hour" ? "Hours" : "Days";
        if (!q.getAttribute("data-own")) q.value = b === "hour" ? h || "" : "1";
        x.querySelector('[data-d="rate"]').placeholder = num(r.querySelector('[data-l="rate"]').value) ? kd3(r.querySelector('[data-l="rate"]').value) : "";
      });
      var l = readLines(f)[i]; tot += l.amount;
      rows.forEach(function (x, k) { var d = l.days[k], h = timeH(d.from, d.to); x.querySelector('[data-d="sum"]').textContent = b === "lump" ? (h ? h + " h" : "") : d.amount ? "= " + kd3(d.amount) + " KD" : ""; });
      r.querySelector('[data-l="tot"]').textContent = kd3(l.amount);
    });
    var t = f.querySelector("#lb-tot"); if (t) t.textContent = kd3(tot);
    var span = daySpan(readLines(f)), sh = f.querySelector("#lb-span");
    if (sh) sh.textContent = span ? "📅 The work dates follow the day by day record: " + sd(span[0]) + (span[1] !== span[0] ? " – " + sd(span[1]) : "") : "";
    drawSplit(f, r3(tot));
    var qa = num((f.querySelector("#f-qamt") || {}).value), qd = f.querySelector("#lb-qdiff");
    if (qd) qd.textContent = qa > 0 && Math.abs(qa - tot) > 0.0005 ? "⚠ The quotation is " + kd3(qa) + " KD and the work lines come to " + kd3(tot) + " KD (" + (tot > qa ? "+" : "−") + kd3(Math.abs(tot - qa)) + "). Write why in Details if this is right." : "";
    var p = party(f.querySelector("#f-party").value), pi = f.querySelector("#lb-pinfo");
    if (pi) pi.textContent = p ? (PKIND[p.kind] || "") + (p.phone ? " · 📞 " + p.phone : "") + ((p.trades || []).length ? " · " + p.trades.join(", ") : "") + (p.rateHr || p.rateDay || p.rateLump ? " · usual " + [p.rateHr ? kd3(p.rateHr) + "/h" : "", p.rateDay ? kd3(p.rateDay) + "/day" : "", p.rateLump ? kd3(p.rateLump) + " fixed" : ""].filter(Boolean).join(" ") : "") : "";
    return r3(tot);
  }
  function fillRates(f) {
    var p = party(f.querySelector("#f-party").value); if (!p) return;
    f.querySelectorAll(".lbw-line").forEach(function (r) {
      var b = r.querySelector('[data-l="basis"]').value, rt = r.querySelector('[data-l="rate"]');
      if (!rt.value && b === "hour" && p.rateHr) rt.value = p.rateHr;
      if (!rt.value && b === "day" && p.rateDay) rt.value = p.rateDay;
      var am = r.querySelector('[data-l="amount"]');
      if (am && !am.value && b === "lump" && p.rateLump) am.value = p.rateLump;
    });
  }
  function drawPh(kind) {
    var box = document.querySelector('[data-lbph="' + kind + '"]'); if (!box) return;
    box.innerHTML = L.keep[kind].map(function (id, i) { return '<span class="au-pht"><img data-k="' + i + '" alt=""><button type="button" data-lb="phx" data-kind="' + kind + '" data-v="k' + i + '">×</button></span>'; }).join("") +
      L.ph[kind].map(function (d, i) { return '<span class="au-pht"><img src="' + d + '" alt=""><button type="button" data-lb="phx" data-kind="' + kind + '" data-v="n' + i + '">×</button></span>'; }).join("");
    L.keep[kind].forEach(function (id, i) { photo(id).then(function (d) { var im = box.querySelector('img[data-k="' + i + '"]'); if (im && d) im.src = d; }); });
  }
  function fail(t) { var m = document.getElementById("lb-msg"); if (m) { m.hidden = false; m.textContent = t; m.scrollIntoView({ block: "center" }); } }
  function saveForm(f) {
    var id = f.getAttribute("data-id") || "", old = id ? job(id) : null;
    var v = {}; new FormData(f).forEach(function (val, k) { v[k] = String(val).trim(); });
    var lines = readLines(f).filter(function (l) { return l.amount > 0 || l.note || l.days; }), total = calc(f), p = party(v.partyId);
    if (!p) return fail("Choose the contractor / labour supplier (or tap ＋ New).");
    if (!v.wh) return fail("Choose where the work was done.");
    var cName = v.custId ? custName(v.custId, old) : "";
    if (!v.title) return fail("Write what work it is.");
    for (var li = 0; li < lines.length; li++) {
      var ln = lines[li], seen = {};
      for (var di = 0; di < daysOf(ln).length; di++) {
        var dy = ln.days[di], nm = ln.trade + ", day " + (di + 1) + (dy.date ? " (" + sd(dy.date) + ")" : "") + ": ", key = [dy.date, dy.from, dy.to, dy.workers, dy.rate, dy.note].join("|");
        if (!dy.date) return fail(nm + "choose the date.");
        if (dy.date > A.today()) return fail(nm + "the date can't be in the future.");
        if (dy.date < "2020-01-01") return fail(nm + "check the year of the date.");
        if (seen[key]) return fail(nm + "this day is recorded twice. Remove one, or write in the note what is different.");
        seen[key] = 1;
        if (ln.basis !== "lump" && !(dy.qty > 0)) return fail(nm + (ln.basis === "hour" ? "type the hours (or the time from – to)." : "type the days (1 = full day, 0.5 = half day)."));
        if (ln.basis !== "lump" && !(dy.amount > 0)) return fail(nm + "there is no rate. Type a rate, or choose Paid: “Fixed amount” and type only the amount.");
      }
    }
    var span = daySpan(lines); if (span) { v.date = span[0]; v.dateTo = span[1] !== span[0] ? span[1] : ""; }
    if (!v.date || v.date > A.today()) return fail("Choose the work date (not in the future).");
    if (v.dateTo && v.dateTo < v.date) return fail("The 'To' date is before the 'From' date.");
    if (!lines.length || lines.some(function (l) { return !(l.amount > 0); })) return fail("Every work line needs an amount (workers × hours / days × rate, or the fixed price). Remove empty lines.");
    if (!(total > 0)) return fail("The total must be more than 0.");
    var whs = v.wh.split("|").filter(Boolean), one = whs.length > 1 && f.querySelector("#lb-split").getAttribute("data-mode") === "one", split = whs.length > 1 && !one ? readSplit(f) : [];
    if (split.length) {
      if (split.some(function (x) { return !(x.amount > 0); })) return fail("Every warehouse you chose needs an amount (or tap it again to take it off).");
      var ss = r3(split.reduce(function (t, x) { return t + x.amount; }, 0));
      if (Math.abs(ss - total) > 0.0005) return fail("The warehouse amounts come to " + kd3(ss) + " KD but the total is " + kd3(total) + " KD. Fix them or tap “Share equally”.");
    }
    var hasQ = f.querySelector("#f-hasq").checked, quote = null;
    if (hasQ) {
      quote = { no: v.qno || "", date: v.qdate || "", amount: r3(v.qamt) };
      if (!(quote.amount > 0) && !L.keep.quote.length && !L.ph.quote.length) return fail("Add the quoted amount or a photo of the quotation (or untick 'They gave a quotation').");
    }
    var nPh = L.keep.work.length + L.ph.work.length + (hasQ ? L.keep.quote.length + L.ph.quote.length : 0);
    if (!nPh) return fail("Add at least one photo – the work, the bill / invoice, a timesheet or the quotation.");
    if (old && paidOf(old) > total + 0.0005) return fail("The total can't be less than what was already paid (" + kd3(paidOf(old)) + " KD).");
    var info0 = info(); if (!id && info0.locked && info0.locked(v.date.slice(0, 7))) return fail(monName(v.date.slice(0, 7)) + " is closed in Expenses → Company expenses. Ask EZ Management to reopen it, or use the right date.");
    var btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Saving…";
    var qIds = L.keep.quote.slice(), wIds = L.keep.work.slice();
    uploadPh(hasQ ? L.ph.quote : []).then(function (ids) { qIds = hasQ ? qIds.concat(ids) : []; return uploadPh(L.ph.work); }).then(function (ids) {
      wIds = wIds.concat(ids);
      var now = Date.now(), data = { kind: v.kind === "contract" ? "contract" : "labour", partyId: p.id, partyName: p.name, partyKind: p.kind || "", partyPhone: p.phone || "",
        wh: whs[0], whName: whs.map(plName).join(" + "), whSplit: split, whs: one ? whs : [], custId: v.custId || "", custName: cName, title: v.title, desc: v.desc || "", date: v.date, dateTo: v.dateTo || "", ym: v.date.slice(0, 7), lines: lines, total: total,
        quote: quote, quotePhotoIds: qIds, photoIds: wIds, updatedAt: now };
      if (old) {
        data.status = isMain() ? old.status : "submitted";
        if (old.byUid === me().uid && isEm()) data.em = true;
        data.history = (old.history || []).concat([hist(old.status === "returned" ? "fixed and sent again" : "changed", "")]);
        return db().collection("lbjobs").doc(id).update(data).then(function () {
          return old.status === "returned" && old.byUid === me().uid ? sent(Object.assign({}, old, data, { id: id })) : id;
        });
      }
      var ref = db().collection("lbjobs").doc(), y = v.date.slice(0, 4);
      Object.assign(data, { status: "submitted", payments: [], paidTotal: 0, byUid: me().uid, byName: me().name || "", at: now, history: [hist("added", "")] });
      if (isEm()) data.em = true;
      return A.S.nextNo("expcounters", "lb-" + y, "LB", y, ref, data).then(function (no) {
        return sent(Object.assign({}, data, { id: ref.id, no: no }));
      });
    }).then(function (jid) { L.ph = { quote: [], work: [] }; L.formId = null; A.toast("Saved"); location.hash = "#/lb/j/" + jid; })
      .catch(function (er) { btn.disabled = false; btn.textContent = id ? "Save" : isMain() ? "Save – send to accountant" : "Send for approval"; fail(errText(er)); });
  }

  /* ---------- job page ---------- */
  function steps(j) {
    var s = [["Added", j.byName, j.at], [emOf(j) ? "Manager check (not needed – EZ Management)" : "Checked by manager", j.checkedBy, j.checkedAt], ["Approved by EZ Management", j.approvedBy, j.approvedAt]];
    (j.payments || []).forEach(function (p) { s.push(["💵 " + (PTYPE[p.type] || "Payment") + " " + kd3(p.amount) + " KD", p.by, p.at]); });
    if (j.status !== "paid") s.push([j.status === "rejected" ? "❌ Rejected" : j.status === "returned" ? "↩ Returned to fix" : "Paid in full", "", 0]);
    return '<div class="card au-steps">' + s.map(function (r, i) { return '<div class="au-st' + (r[2] ? " on" : "") + '"><i>' + (r[2] ? "✓" : i + 1) + "</i><div><b>" + e(r[0]) + "</b><span>" + (r[2] ? e(r[1] || "") + " · " + e(A.fmtDate(A.dateOf(r[2]))) : "") + "</span></div></div>"; }).join("") + "</div>";
  }
  function phStrip(ids, tag) {
    if (!ids || !ids.length) return "";
    return '<div class="au-phs" data-lbshow="' + e(tag) + '">' + ids.map(function (p, i) { return '<img alt="Photo ' + (i + 1) + '" data-id="' + e(p) + '">'; }).join("") + "</div>";
  }
  function viewJob(id) {
    if (!can()) return view();
    start(); watchJobs();
    if (!loaded()) return back("#/lb", "Outside labour") + '<div class="card empty">Loading…</div>';
    var j = job(id); if (!j) return back("#/lb", "Outside labour") + '<div class="card empty">Not found (or not yours to see).</div>';
    var p = paidOf(j), bal = balOf(j), t = num(j.total), pct = t > 0 ? Math.min(100, p / t * 100) : 0, st = myStep(j), pt = party(j.partyId) || {};
    var ph = (j.partyPhone || pt.phone || "").replace(/[^\d+]/g, ""), wa = ph.replace(/^\+/, "");
    if (wa && wa.length <= 8) wa = "965" + wa;
    var h = back("#/lb", "Outside labour") + '<div class="spread"><h1>' + e(j.no || "") + "</h1>" + stChip(j) + "</div>" +
      '<p class="sub">' + kindName(j) + " · " + e(j.whName || plName(j.wh)) + " · " + e(sd(j.date)) + (j.dateTo && j.dateTo !== j.date ? " – " + e(sd(j.dateTo)) : "") + "</p>" +
      '<div class="card lb-head"><b>' + e(j.title || "") + "</b>" + (splitOf(j).length > 1 ? '<p>🏢 ' + placeRows(j) + "</p>" : oneTotal(j) ? '<p>🏢 ' + e(j.whName) + " – one total</p>" : "") + (j.custName ? '<p>👤 For customer: <b>' + e(j.custName) + "</b></p>" : "") + (j.desc ? "<p>" + e(j.desc) + "</p>" : "") +
      '<a class="lb-party" href="#/lb/p/' + e(j.partyId) + '">' + e(PKIND[j.partyKind] || "") + " · <b>" + e(j.partyName || "") + "</b>" + (ph ? " · 📞 " + e(j.partyPhone || pt.phone) : "") + " ›</a>" +
      (ph ? '<div class="row" style="gap:8px;margin-top:8px"><a class="btn small" href="tel:' + e(ph) + '">📞 Call</a><a class="btn small" href="https://wa.me/' + e(wa) + "?text=" + encodeURIComponent(waText(j)) + '" target="_blank" rel="noopener">💬 WhatsApp summary</a></div>' : "") + "</div>" +
      '<div class="card lb-money"><div><small>Total</small><b>' + kd3(t) + "</b></div><div><small>Paid</small><b>" + kd3(p) + "</b></div><div class=\"" + (bal > 0.0005 && live2(j) ? "owe" : "") + '"><small>Still to pay</small><b>' + kd3(Math.max(0, bal)) + "</b></div>" +
      '<div class="lb-bar big"><i style="width:' + pct + '%"></i></div></div>';
    if (j.note && (j.status === "returned" || j.status === "rejected")) h += '<div class="banner bad">' + e(j.note) + "</div>";
    // actions
    var b = [];
    if (st === "check") b.push('<button class="btn primary" data-lb="act" data-a="check">✔ Checked – send to EZ Management</button>');
    if (st === "approve") b.push('<button class="btn primary" data-lb="act" data-a="approve">✅ Approve</button>');
    if (st === "pay") b.push('<button class="btn primary" data-lb="pay">💵 Record a payment</button>');
    if (st === "check" || st === "approve") b.push('<button class="btn" data-lb="act" data-a="return">↩ Return to fix</button><button class="btn bad" data-lb="act" data-a="reject">❌ Reject</button>');
    if (canEdit(j)) b.push('<a class="btn" href="#/lb/edit/' + e(j.id) + '">✏️ ' + (j.status === "returned" ? "Fix and send again" : "Edit") + "</a>");
    if ((j.status === "approved" || j.status === "part") && !payer()) b.push('<span class="sub">💵 Waiting for the accountant to pay' + (info().pay.length ? " (" + e(info().pay.map(function (u) { return info().names[u] || userName(u); }).join(", ")) + ")" : "") + "</span>");
    if (j.status === "submitted" && !st) b.push('<span class="sub">⏳ Waiting for ' + (emOf(j) ? "EZ Management to approve" : "a manager to check") + '</span>');
    if (j.status === "checked" && !st) b.push('<span class="sub">⏳ Waiting for EZ Management to approve</span>');
    h += '<div class="row lb-acts" data-id="' + e(j.id) + '" style="gap:8px;flex-wrap:wrap;margin:10px 0">' + b.join("") + "</div>";
    h += '<div class="row" style="gap:8px;flex-wrap:wrap;margin:6px 0 12px"><button class="btn" data-lb="jpdf" data-v="' + e(j.id) + '">⬇ PDF report</button>' + (A.canShare && A.canShare() ? '<button class="btn" data-lb="jpdf" data-share="1" data-v="' + e(j.id) + '">↗ Share PDF</button>' : "") + "</div>";
    h += '<div class="section-title"><h2>Work and price</h2></div><div class="card flush">' + (j.lines || []).map(function (l, i) {
      return '<div class="lb-li"><span><b>' + (i + 1) + ". " + e(l.trade || "") + "</b><small>" + e(lineText(l)) + (l.note ? " · " + e(l.note) : "") + "</small></span><b>" + kd3(l.amount) + "</b></div>" + daysOf(l).map(function (d) {
        return '<div class="lb-dli"><span><b>' + e(sd(d.date)) + "</b>" + (timeText(d) ? " · 🕘 " + e(timeText(d)) : "") + "<small>" + e(dayText(l, d)) + (d.note ? " · " + e(d.note) : "") + "</small></span>" + (l.basis === "lump" ? "" : "<b>" + kd3(d.amount) + "</b>") + "</div>"; }).join("");
    }).join("") + '<div class="lb-li tot"><span><b>Total</b></span><b>' + kd3(t) + " KD</b></div></div>";
    if (j.quote) h += '<div class="section-title"><h2>📄 Quotation</h2></div><div class="card"><div class="sub">' + [j.quote.no ? "No. " + e(j.quote.no) : "", j.quote.date ? e(sd(j.quote.date)) : "", j.quote.amount ? "<b>" + kd3(j.quote.amount) + " KD</b>" : ""].filter(Boolean).join(" · ") +
      (j.quote.amount && Math.abs(num(j.quote.amount) - t) > 0.0005 ? ' · <span class="status warn">job total ' + kd3(t) + " KD</span>" : "") + "</div>" + phStrip(j.quotePhotoIds, "Quotation") + "</div>";
    h += '<div class="section-title"><h2>📷 Photos (' + (j.photoIds || []).length + ")</h2></div>" + ((j.photoIds || []).length ? '<div class="card">' + phStrip(j.photoIds, "Work / bill") + "</div>" : '<div class="card empty">No photos.</div>');
    h += '<div class="section-title"><h2>💵 Payments (' + (j.payments || []).length + ")</h2></div>" + ((j.payments || []).length ? (j.payments || []).map(function (q, i) {
      return '<div class="card lb-pc"><div class="spread"><b>' + e(PTYPE[q.type] || "Payment") + " · " + kd3(q.amount) + ' KD</b><span class="sub">' + e(sd(q.date)) + "</span></div>" +
        '<div class="sub">' + e(q.method || "") + (q.ref ? " · " + e(q.ref) : "") + " · paid by " + e(q.by || "") + (q.rcvName ? " · received by " + e(q.rcvName) : "") + (q.note ? " · " + e(q.note) : "") + "</div>" +
        phStrip(q.photoIds, "Payment " + (i + 1)) + (q.rcvSig ? '<img class="sig-img" alt="Signature" src="' + e(q.rcvSig) + '">' : "") + "</div>";
    }).join("") : '<div class="card empty">No payments yet.</div>');
    h += '<div class="section-title"><h2>Steps</h2></div>' + steps(j);
    var hh = j.history || [];
    h += '<details class="card au-log"><summary>🗂 Record of changes (' + hh.length + ")</summary>" + hh.slice().reverse().map(function (r) {
      return "<div><b>" + e(A.fmtDate(A.dateOf(r.at))) + " " + e(new Date(r.at).toTimeString().slice(0, 5)) + "</b> · " + e(r.by || "") + " – " + e(r.act || "") + (r.note ? ": " + e(r.note) : "") + "</div>";
    }).join("") + "</details>";
    return h;
  }
  function waText(j) {
    return "EZ Storage – " + (j.no || "") + "\n" + (j.title || "") + "\n" + (j.lines || []).map(function (l) { return "• " + l.trade + ": " + lineText(l) + " = " + kd3(l.amount) + " KD"; }).join("\n") +
      "\nTotal " + kd3(j.total) + " KD · paid " + kd3(paidOf(j)) + " KD · balance " + kd3(Math.max(0, balOf(j))) + " KD";
  }
  function actSheet(a, id) {
    var j = job(id); if (!j) return;
    var T = { check: "✔ Checked – send to EZ Management", approve: "✅ Approve", "return": "↩ Return to fix", reject: "❌ Reject" };
    var need = a === "return" || a === "reject";
    A.sheet('<h2 style="margin:0 0 6px">' + e(T[a]) + '</h2><p class="sub">' + e((j.no || "") + " · " + j.partyName + " · " + j.title + " · " + kd3(j.total) + " KD") + "</p>" +
      '<div class="field"><label for="lb-an">' + (need ? "Reason (required)" : "Note (optional)") + '</label><textarea id="lb-an"></textarea></div><div id="lb-am" class="banner bad" hidden></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="lb-ago">' + e(T[a]) + "</button></div>", function (box, close) {
      box.querySelector("#lb-ago").addEventListener("click", function () {
        var note = box.querySelector("#lb-an").value.trim(), m = box.querySelector("#lb-am"), u = me(), now = Date.now(), btn = this;
        if (need && !note) { m.hidden = false; m.textContent = "Please write the reason."; return; }
        var d = { updatedAt: now };
        if (a === "check") Object.assign(d, { status: "checked", checkedBy: u.name || "", checkedByUid: u.uid, checkedAt: now });
        if (a === "approve") Object.assign(d, { status: "approved", approvedBy: u.name || "", approvedByUid: u.uid, approvedAt: now });
        if (a === "return") d.status = "returned";
        if (a === "reject") d.status = "rejected";
        d.note = note;
        d.history = (j.history || []).concat([hist({ check: "checked", approve: "approved", "return": "returned", reject: "rejected" }[a], note)]);
        btn.disabled = true;
        db().collection("lbjobs").doc(id).update(d).then(function () {
          close(); A.toast("Done");
          var body = (j.no || "") + " · " + j.partyName + " · " + kd3(j.total) + " KD · " + (u.name || "") + (note ? " – " + note : "");
          if (a === "check") pingTo(mainTo(), "👷 To approve: " + j.title, body, id);
          if (a === "approve") { pingTo(info().pay, "💵 To pay: " + (j.no || "") + " " + j.partyName, body, id); pingTo([j.byUid], "✅ Approved: " + (j.no || ""), body, id); }
          if (a === "return" || a === "reject") pingTo([j.byUid], (a === "return" ? "↩ Returned: " : "❌ Rejected: ") + (j.no || ""), body, id, a === "return");
        }).catch(function (er) { btn.disabled = false; m.hidden = false; m.textContent = errText(er); });
      });
    });
  }
  function paySheet(id) {
    var j = job(id); if (!j) return;
    var bal = Math.max(0, balOf(j)), first = !(j.payments || []).length, add = [], how = METHODS[0], type = first ? "advance" : "final", pad = null;
    A.sheet('<h2 style="margin:0 0 6px">💵 Record a payment</h2><p class="sub">' + e((j.no || "") + " · " + j.partyName) + " · total " + kd3(j.total) + " · paid " + kd3(paidOf(j)) + " · <b>still to pay " + kd3(bal) + " KD</b></p>" +
      '<div class="field"><label>Payment</label><div class="chips" id="lb-pt">' + Object.keys(PTYPE).map(function (k) { return '<button type="button" class="chip' + (k === type ? " on" : "") + '" data-v="' + k + '">' + PTYPE[k] + "</button>"; }).join("") + "</div></div>" +
      '<div class="grid2">' + A.field("lb-pa", "Amount (KD)", "number", type === "final" ? bal : "", 'step="0.001" min="0" inputmode="decimal"') + A.field("lb-pd", "Paid on", "date", A.today(), "") + "</div>" +
      '<div class="field"><label>How was it paid?</label><div class="chips" id="lb-pm">' + METHODS.map(function (m, i) { return '<button type="button" class="chip' + (i === 0 ? " on" : "") + '" data-v="' + e(m) + '">' + e(m) + "</button>"; }).join("") + "</div></div>" +
      '<div class="banner warn" id="lb-ppc" hidden>💵 The person who holds the cash adds the same bill in Petty cash. The audit counts the money from there, once.</div>' +
      A.field("lb-pr", "Reference / cheque no. (optional)", "text", "", 'autocomplete="off"') +
      '<label><b>📷 Receipt / voucher / transfer photo (required)</b></label><div class="au-phs" id="lb-pph"></div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap"><label class="btn small">📷 Take photo<input type="file" accept="image/*" capture="environment" data-ppick hidden></label><label class="btn small">🖼 Choose<input type="file" accept="image/*" multiple data-ppick hidden></label></div>' +
      A.field("lb-prn", "Received by (name, optional)", "text", j.partyKind === "company" ? "" : j.partyName || "", 'autocomplete="off"') +
      '<div class="field"><label>Signature of the person who received it (optional – for cash)</label><div class="sig" id="lb-sig"><canvas></canvas><div class="base"></div><div class="ph">Sign here with the finger</div></div><button type="button" class="link" id="lb-sigc">Clear</button></div>' +
      A.field("lb-pn", "Note (optional)", "text", "", 'autocomplete="off"') +
      '<div id="lb-pmsg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="lb-pok">Save payment</button></div>', function (box, close) {
      pad = A.signaturePad(box.querySelector("#lb-sig"));
      box.querySelector("#lb-sigc").addEventListener("click", function () { pad.clear(); });
      var amt = box.querySelector("#f-lb-pa");
      box.querySelectorAll("#lb-pt [data-v]").forEach(function (b) { b.addEventListener("click", function () { type = b.getAttribute("data-v"); box.querySelectorAll("#lb-pt .chip").forEach(function (c) { c.classList.toggle("on", c === b); }); if (type === "final") amt.value = bal; }); });
      box.querySelectorAll("#lb-pm [data-v]").forEach(function (b) { b.addEventListener("click", function () { how = b.getAttribute("data-v"); box.querySelector("#lb-ppc").hidden = how !== "Petty cash"; box.querySelectorAll("#lb-pm .chip").forEach(function (c) { c.classList.toggle("on", c === b); }); }); });
      var draw = function () { box.querySelector("#lb-pph").innerHTML = add.map(function (d, i) { return '<span class="au-pht"><img src="' + d + '" alt=""><button type="button" data-px="' + i + '">×</button></span>'; }).join(""); };
      box.addEventListener("click", function (ev) { var x = ev.target.closest("[data-px]"); if (x) { add.splice(Number(x.getAttribute("data-px")), 1); draw(); } });
      box.querySelectorAll("[data-ppick]").forEach(function (inp) {
        inp.addEventListener("change", function () {
          var files = Array.prototype.slice.call(inp.files || []), pr = Promise.resolve();
          files.forEach(function (fl) { pr = pr.then(function () { if (add.length >= MAXPAYPH) return; return A.compressImage(fl, 1400, 320000).then(function (d) { add.push(d); draw(); }); }); });
          inp.value = "";
        });
      });
      box.querySelector("#lb-pok").addEventListener("click", function () {
        var m = box.querySelector("#lb-pmsg"), a = r3(amt.value), date = box.querySelector("#f-lb-pd").value, btn = this;
        var bad = function (t) { m.hidden = false; m.textContent = t; };
        if (!(a > 0)) return bad("Type the amount paid.");
        if (a > bal + 0.0005) return bad("That is more than what is still to pay (" + kd3(bal) + " KD). If the job cost more, EZ Management edits the job total first.");
        if (!date || date > A.today()) return bad("Choose the payment date (not in the future).");
        if (!add.length) return bad("Add a photo of the receipt / voucher / transfer.");
        var fresh = job(id) || j;
        if (a > Math.max(0, balOf(fresh)) + 0.0005) return bad("Someone just recorded a payment – close and open again.");
        btn.disabled = true; btn.textContent = "Saving…";
        uploadPh(add).then(function (ids) {
          var u = me(), now = Date.now(), sig = pad && !pad.isEmpty() ? pad.toDataURL() : "";
          var pay = { id: "p" + now.toString(36), date: date, amount: a, method: how, ref: box.querySelector("#f-lb-pr").value.trim(), note: box.querySelector("#f-lb-pn").value.trim(),
            type: type, photoIds: ids, rcvName: box.querySelector("#f-lb-prn").value.trim(), rcvSig: sig, by: u.name || "", byUid: u.uid, at: now };
          var pays = (fresh.payments || []).concat([pay]), paid = r3(pays.reduce(function (s, q) { return s + num(q.amount); }, 0));
          var full = paid >= num(fresh.total) - 0.0005;
          return db().collection("lbjobs").doc(id).update({ payments: pays, paidTotal: paid, status: full ? "paid" : "part", updatedAt: now,
            history: (fresh.history || []).concat([hist("paid " + kd3(a) + " KD (" + PTYPE[type] + ", " + how + ")" + (full ? " – paid in full" : ""), pay.note)]) }).then(function () {
            close(); A.toast(full ? "Paid in full" : "Payment saved");
            pingTo([fresh.byUid].concat(mainTo()), "💵 " + (full ? "Paid in full" : PTYPE[type]) + ": " + (fresh.no || ""), fresh.partyName + " · " + kd3(a) + " KD · " + how + " · by " + (u.name || "") + (full ? "" : " · still " + kd3(num(fresh.total) - paid) + " KD"), id);
          });
        }).catch(function (er) { btn.disabled = false; btn.textContent = "Save payment"; bad(errText(er)); });
      });
    });
  }

  /* ---------- PDFs ---------- */
  function loadAll(ids) { return Promise.all((ids || []).map(photo)); }
  function jobPdfData(j) {
    var p = paidOf(j), kp = [["Job no.", j.no || ""], ["Type", kindName(j).replace(/^\S+\s/, "")], ["Contractor", j.partyName || ""], ["Who", (PKIND[j.partyKind] || "").replace(/^\S+\s/, "")],
      ["Mobile", j.partyPhone || ""], ["CR / Civil ID", (party(j.partyId) || {}).idNo || ""], ["Place", j.whName || plName(j.wh)], ["Work date", sd(j.date) + (j.dateTo && j.dateTo !== j.date ? " – " + sd(j.dateTo) : "")],
      ["Customer", j.custName || "Our own work"], ["Added by", j.byName || ""],
      ["Total", kd3(j.total) + " KD"], ["Paid", kd3(p) + " KD"], ["Still to pay", kd3(Math.max(0, balOf(j))) + " KD"], ["Status", (ST[j.status] || [j.status])[0].replace(/^\S+\s/, "")]];
    var secs = [{ title: "WORK: " + (j.title || "").toUpperCase(), cols: [["No", 10, "center"], ["Kind of work", 40, "left"], ["How", 62, "left"], ["Details", 44, "left"], ["KD", 24, "right"]],
      rows: (j.lines || []).map(function (l, i) { return [String(i + 1), l.trade || "", lineText(l), l.note || "", kd3(l.amount)]; }).concat([["", "TOTAL", "", "", kd3(j.total)]]), boldLast: true,
      note: j.desc || "" }];
    var dr = []; (j.lines || []).forEach(function (l, i) { daysOf(l).forEach(function (d) { dr.push([sd(d.date), String(i + 1) + ". " + (l.trade || ""), timeText(d), dayText(l, d), d.note || "", l.basis === "lump" ? "-" : kd3(d.amount)]); }); });
    if (dr.length) secs.push({ title: "DAY BY DAY", cols: [["Date", 24, "left"], ["Kind of work", 34, "left"], ["Time", 32, "left"], ["Workers / rate", 40, "left"], ["Note", 30, "left"], ["KD", 20, "right"]], rows: dr, wrap: true });
    if (splitOf(j).length > 1) secs.push({ title: "COST BY WAREHOUSE", cols: [["Warehouse / place", 120, "left"], ["KD", 60, "right"]],
      rows: splitOf(j).map(function (x) { return [x.name, kd3(x.amount)]; }).concat([["TOTAL", kd3(j.total)]]), boldLast: true });
    if (j.quote) secs.push({ title: "QUOTATION", cols: [["Quotation no.", 50, "left"], ["Date", 40, "left"], ["Quoted KD", 40, "right"], ["Job total KD", 50, "right"]],
      rows: [[j.quote.no || "", sd(j.quote.date), j.quote.amount ? kd3(j.quote.amount) : "", kd3(j.total)]] });
    secs.push({ title: "PAYMENTS", cols: [["Date", 22, "left"], ["Payment", 24, "left"], ["How", 30, "left"], ["Ref", 26, "left"], ["Received by", 30, "left"], ["Paid by", 26, "left"], ["KD", 22, "right"]],
      rows: (j.payments || []).map(function (q) { return [sd(q.date), PTYPE[q.type] || "", q.method || "", q.ref || "", q.rcvName || "", q.by || "", kd3(q.amount)]; })
        .concat((j.payments || []).length ? [["", "TOTAL PAID", "", "", "", "", kd3(p)], ["", "STILL TO PAY", "", "", "", "", kd3(Math.max(0, balOf(j)))]] : []), boldLast: true, empty: "No payments yet." });
    secs.push({ title: "APPROVALS", cols: [["Step", 70, "left"], ["By", 60, "left"], ["Date", 50, "left"]],
      rows: [["Added", j.byName || "", j.at ? A.fmtDate(A.dateOf(j.at)) : ""], [emOf(j) ? "Manager check (not needed)" : "Checked by manager", j.checkedBy || "", j.checkedAt ? A.fmtDate(A.dateOf(j.checkedAt)) : ""], ["Approved by EZ Management", j.approvedBy || "", j.approvedAt ? A.fmtDate(A.dateOf(j.approvedAt)) : ""]] });
    return { title: j.kind === "labour" ? "OUTSIDE LABOUR – JOB REPORT" : "CONTRACTOR JOB REPORT", period: (j.no || "") + " · " + sd(j.date), sub: (j.partyName || "") + " · " + (j.whName || ""),
      kpis: kp, sections: secs, by: j.byName || "", foot: j.kind === "labour" ? "Outside labour job" : "Contractor job", photoTitle: "PHOTOS – " + (j.no || "") };
  }
  function jobPdf(id, share) {
    var j = job(id); if (!j) return;
    A.toast("Making the PDF…");
    var caps = [], ids = [];
    (j.quotePhotoIds || []).forEach(function (x, i) { ids.push(x); caps.push("Quotation" + (j.quote && j.quote.no ? " " + j.quote.no : "") + " – photo " + (i + 1)); });
    (j.photoIds || []).forEach(function (x, i) { ids.push(x); caps.push("Work / bill – photo " + (i + 1)); });
    (j.payments || []).forEach(function (q, k) { (q.photoIds || []).forEach(function (x, i) { ids.push(x); caps.push("Payment " + (k + 1) + " · " + PTYPE[q.type] + " · " + kd3(q.amount) + " KD · " + sd(q.date) + " – receipt " + (i + 1)); }); });
    loadAll(ids).then(function (ds) {
      var d = jobPdfData(j), ph = [];
      ds.forEach(function (x, i) { if (x) ph.push({ data: x, cap: caps[i] }); });
      (j.payments || []).forEach(function (q, k) { if (q.rcvSig) ph.push({ data: q.rcvSig, cap: "Payment " + (k + 1) + " · " + kd3(q.amount) + " KD – signature of " + (q.rcvName || "the receiver") }); });
      d.photos = ph;
      var blob = A.P.buildGenMonthly(d).output("blob"), name = (j.no || "Labour job") + ".pdf";
      if (share) A.shareFile(blob, name, (j.no || "") + " " + (j.partyName || "")); else A.saveFile(blob, name);
    }).catch(function (x) { A.toast("Couldn't make the PDF: " + (x && x.message)); });
  }
  function partyPdf(pid, share) {
    var p = party(pid); if (!p) return;
    var s = partyStats(pid), pays = [];
    s.jobs.forEach(function (j) { (j.payments || []).forEach(function (q) { pays.push([j, q]); }); });
    pays.sort(function (a, b) { return (a[1].date || "").localeCompare(b[1].date || ""); });
    var d = { title: "CONTRACTOR STATEMENT", period: p.name, sub: (PKIND[p.kind] || "").replace(/^\S+\s/, "") + (p.phone ? " · " + p.phone : "") + (p.idNo ? " · ID " + p.idNo : ""),
      kpis: [["Jobs", String(s.n)], ["Work", (p.trades || []).join(", ")], ["Total", kd3(s.total) + " KD"], ["Paid", kd3(s.paid) + " KD"], ["Still to pay", kd3(s.owed) + " KD"], ["Date", A.fmtDate(A.today())]],
      sections: [
        { title: "JOBS", cols: [["Job no.", 26, "left"], ["Date", 20, "left"], ["Work", 54, "left"], ["Place", 26, "left"], ["Total", 18, "right"], ["Paid", 18, "right"], ["Owed", 18, "right"]],
          rows: s.jobs.slice().sort(function (a, b) { return (a.date || "").localeCompare(b.date || ""); }).map(function (j) { return [j.no || "", sd(j.date), j.title + " (" + tradesOf(j).join(", ") + ")", j.whName || "", kd3(j.total), kd3(paidOf(j)), kd3(owed(j))]; })
            .concat([["TOTAL", "", "", "", kd3(s.total), kd3(s.paid), kd3(s.owed)]]), boldLast: true },
        { title: "PAYMENTS", cols: [["Date", 22, "left"], ["Job no.", 28, "left"], ["Payment", 26, "left"], ["How", 30, "left"], ["Ref", 30, "left"], ["Paid by", 22, "left"], ["KD", 22, "right"]],
          rows: pays.map(function (x) { return [sd(x[1].date), x[0].no || "", PTYPE[x[1].type] || "", x[1].method || "", x[1].ref || "", x[1].by || "", kd3(x[1].amount)]; }).concat(pays.length ? [["TOTAL", "", "", "", "", "", kd3(s.paid)]] : []), boldLast: true, empty: "No payments yet." }],
      by: me().name || "", foot: "Statement " + p.name };
    var blob = A.P.buildGenMonthly(d).output("blob"), name = "Statement " + p.name + ".pdf";
    if (share) A.shareFile(blob, name, "Statement · " + p.name); else A.saveFile(blob, name);
  }

  /* ---------- report ---------- */
  function repData(per) {
    var inP = function (d) { return (d || "").indexOf(per) === 0; };
    var jobs = L.jobs.filter(function (j) { return live2(j) && inP(j.date); }), pays = [];
    L.jobs.forEach(function (j) { if (j.status === "rejected") return; (j.payments || []).forEach(function (q) { if (inP(q.date)) pays.push({ j: j, p: q }); }); });
    pays.sort(function (a, b) { return (a.p.date || "").localeCompare(b.p.date || ""); });
    var grp = function (keyOf) { var g = {}; jobs.forEach(function (j) { keyOf(j).forEach(function (k) { var x = g[k[0]] = g[k[0]] || { name: k[0], n: 0, total: 0, paid: 0 }; x.n++; x.total += k[1]; x.paid += k[2]; }); }); return Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return b.total - a.total; }); };
    var byParty = grp(function (j) { return [[j.partyName || "—", num(j.total), paidOf(j)]]; });
    var byWh = grp(function (j) { var pd = shareOut(j, paidOf(j)); return splitOf(j).map(function (x, i) { return [x.name || "—", num(x.amount), pd[i]]; }); });
    var byCust = grp(function (j) { return [[j.custName || "Our own work (no customer)", num(j.total), paidOf(j)]]; });
    var byTrade = {}; jobs.forEach(function (j) { (j.lines || []).forEach(function (l) { var x = byTrade[l.trade] = byTrade[l.trade] || { name: l.trade, n: 0, total: 0 }; x.n++; x.total += num(l.amount); }); });
    byTrade = Object.keys(byTrade).map(function (k) { return byTrade[k]; }).sort(function (a, b) { return b.total - a.total; });
    return { per: per, jobs: jobs, pays: pays, byParty: byParty, byWh: byWh, byCust: byCust, byTrade: byTrade, total: A.sum(jobs, function (j) { return num(j.total); }), paid: A.sum(pays, function (x) { return num(x.p.amount); }),
      owed: L.jobs.reduce(function (s, j) { return s + owed(j); }, 0), labour: A.sum(jobs.filter(function (j) { return j.kind === "labour"; }), function (j) { return num(j.total); }) };
  }
  function perName(p) { return p.length === 4 ? "Year " + p : monName(p); }
  function reportHtml() {
    var ms = A.lastMonths(12), yr = A.today().slice(0, 4);
    if (!L.rep) L.rep = ms[0];
    var d = repData(L.rep), bar = function (v, m) { return '<div class="lb-bar"><i style="width:' + (m > 0 ? Math.max(2, v / m * 100) : 0) + '%"></i></div>'; };
    var tbl = function (title, l, extra) {
      if (!l.length) return "";
      var mx = l[0].total;
      return '<div class="section-title"><h2>' + title + '</h2></div><div class="card flush">' + l.map(function (x) { return '<div class="lb-li"><span><b>' + e(x.name) + "</b><small>" + x.n + (extra ? " " + extra : "") + (x.paid != null ? " · paid " + kd3(x.paid) : "") + "</small>" + bar(x.total, mx) + "</span><b>" + kd3(x.total) + "</b></div>"; }).join("") + "</div>";
    };
    return '<div class="chips">' + [yr].concat(ms).map(function (k) { return '<button class="chip' + (L.rep === k ? " on" : "") + '" data-lb="rep" data-v="' + k + '">' + e(k.length === 4 ? "Year " + k : A.monthLabel(k)) + "</button>"; }).join("") + "</div>" +
      '<div class="kpis">' + A.kpi("Work done", kd3(d.total), "KD", d.jobs.length + " jobs") + A.kpi("Paid out", kd3(d.paid), "KD", d.pays.length + " payments") + A.kpi("Labour", kd3(d.labour), "KD", "contractors " + kd3(d.total - d.labour)) + A.kpi("Still to pay", kd3(d.owed), "KD", "all jobs", d.owed > 0.0005) + "</div>" +
      '<div class="row" style="gap:8px;flex-wrap:wrap;margin:10px 0"><button class="btn" data-lb="rpdf">⬇ PDF report</button>' + (A.canShare && A.canShare() ? '<button class="btn" data-lb="rpdf" data-share="1">↗ Share PDF</button>' : "") + '<button class="btn" data-lb="rxls">⬇ Excel</button></div>' +
      tbl("By contractor", d.byParty, "jobs") + tbl("By kind of work", d.byTrade, "lines") + tbl("By place", d.byWh, "jobs") + tbl("By customer", d.byCust, "jobs") +
      '<div class="section-title"><h2>Payments in ' + e(perName(d.per)) + " (" + d.pays.length + ")</h2></div>" + (d.pays.length ? '<div class="card flush">' + d.pays.map(function (x) {
        return '<a class="lb-pay" href="#/lb/j/' + e(x.j.id) + '"><span><b>' + kd3(x.p.amount) + " KD</b> · " + e(x.j.partyName || "") + "<small>" + e(sd(x.p.date)) + " · " + e(PTYPE[x.p.type] || "") + " · " + e(x.p.method || "") + " · " + e(x.j.no || "") + " " + e(x.j.title || "") + "</small></span><span>›</span></a>";
      }).join("") + "</div>" : '<div class="card empty">No payments.</div>');
  }
  function repPdf(share) {
    var d = repData(L.rep), pn = perName(d.per);
    var owing = L.jobs.filter(function (j) { return owed(j) > 0.0005; });
    var doc = { title: "OUTSIDE LABOUR & CONTRACTORS", period: pn, sub: "Work done, payments and amounts still to pay",
      kpis: [["Work done", kd3(d.total) + " KD"], ["Jobs", String(d.jobs.length)], ["Paid out", kd3(d.paid) + " KD"], ["Payments", String(d.pays.length)], ["Labour (hours / days)", kd3(d.labour) + " KD"], ["Contractor jobs", kd3(d.total - d.labour) + " KD"], ["Still to pay (all jobs)", kd3(d.owed) + " KD"], ["Made", A.fmtDate(A.today())]],
      sections: [
        { title: "BY CONTRACTOR", cols: [["Contractor", 80, "left"], ["Jobs", 20, "right"], ["Work KD", 40, "right"], ["Paid KD", 40, "right"]], rows: d.byParty.map(function (x) { return [x.name, String(x.n), kd3(x.total), kd3(x.paid)]; }).concat([["TOTAL", String(d.jobs.length), kd3(d.total), kd3(A.sum(d.byParty, function (x) { return x.paid; }))]]), boldLast: true, empty: "No jobs." },
        { title: "BY KIND OF WORK", cols: [["Kind of work", 100, "left"], ["Lines", 30, "right"], ["KD", 50, "right"]], rows: d.byTrade.map(function (x) { return [x.name, String(x.n), kd3(x.total)]; }), empty: "No jobs." },
        { title: "BY PLACE", cols: [["Place", 100, "left"], ["Jobs", 30, "right"], ["KD", 50, "right"]], rows: d.byWh.map(function (x) { return [x.name, String(x.n), kd3(x.total)]; }), empty: "No jobs." },
        { title: "BY CUSTOMER", cols: [["Customer", 100, "left"], ["Jobs", 30, "right"], ["KD", 50, "right"]], rows: d.byCust.map(function (x) { return [x.name, String(x.n), kd3(x.total)]; }), empty: "No jobs." },
        { title: "JOBS", cols: [["Job no.", 24, "left"], ["Date", 19, "left"], ["Contractor", 27, "left"], ["Work", 34, "left"], ["Place", 19, "left"], ["Customer", 25, "left"], ["Total", 16, "right"], ["Paid", 16, "right"]], wrap: true,
          rows: d.jobs.slice().sort(function (a, b) { return (a.date || "").localeCompare(b.date || ""); }).map(function (j) { return [j.no || "", sd(j.date), j.partyName || "", j.title + "\n" + tradesOf(j).join(", "), splitOf(j).map(function (x) { return x.name.split(" + ").join("\n"); }).join("\n"), j.custName || "", kd3(j.total), kd3(paidOf(j))]; }), empty: "No jobs." },
        { title: "PAYMENTS", cols: [["Date", 20, "left"], ["Job no.", 24, "left"], ["Contractor", 36, "left"], ["Payment", 22, "left"], ["How", 24, "left"], ["Ref", 32, "left"], ["KD", 22, "right"]],
          rows: d.pays.map(function (x) { return [sd(x.p.date), x.j.no || "", x.j.partyName || "", PTYPE[x.p.type] || "", x.p.method || "", x.p.ref || "", kd3(x.p.amount)]; }).concat(d.pays.length ? [["TOTAL", "", "", "", "", "", kd3(d.paid)]] : []), boldLast: true, empty: "No payments." },
        { title: "STILL TO PAY (ALL JOBS)", cols: [["Job no.", 26, "left"], ["Contractor", 44, "left"], ["Work", 54, "left"], ["Total", 18, "right"], ["Paid", 18, "right"], ["Owed", 20, "right"]],
          rows: owing.map(function (j) { return [j.no || "", j.partyName || "", j.title || "", kd3(j.total), kd3(paidOf(j)), kd3(owed(j))]; }).concat(owing.length ? [["TOTAL", "", "", "", "", kd3(d.owed)]] : []), boldLast: true, empty: "Nothing owed." }],
      by: me().name || "", foot: "Outside labour & contractors" };
    var blob = A.P.buildGenMonthly(doc).output("blob"), name = "Outside labour " + d.per + ".pdf";
    if (share) A.shareFile(blob, name, "Outside labour & contractors · " + pn); else A.saveFile(blob, name);
  }
  function repXls() {
    var d = repData(L.rep);
    var jobs = [["Job no", "Type", "Date", "To", "Contractor", "Who", "Mobile", "Place", "KD per place", "Customer", "Work", "Kinds of work", "Total KD", "Paid KD", "Still to pay KD", "Status", "Quotation no", "Quoted KD", "Added by", "Checked by", "Approved by"]];
    d.jobs.forEach(function (j) { jobs.push([j.no || "", j.kind === "labour" ? "Outside labour" : "Contractor job", j.date || "", j.dateTo || "", j.partyName || "", (PKIND[j.partyKind] || "").replace(/^\S+\s/, ""), j.partyPhone || "", j.whName || "", splitOf(j).length > 1 ? splitOf(j).map(function (x) { return x.name + " " + kd3(x.amount); }).join(", ") : oneTotal(j) ? "One total" : "", j.custName || "", j.title || "", tradesOf(j).join(", "), num(j.total), paidOf(j), Math.max(0, balOf(j)), (ST[j.status] || [j.status])[0].replace(/^\S+\s/, ""), (j.quote && j.quote.no) || "", (j.quote && num(j.quote.amount)) || "", j.byName || "", j.checkedBy || "", j.approvedBy || ""]); });
    var lines = [["Job no", "Date", "Contractor", "Kind of work", "Paid", "Workers", "Hours / days", "Rate KD", "Amount KD", "Details"]];
    d.jobs.forEach(function (j) { (j.lines || []).forEach(function (l) { lines.push([j.no || "", j.date || "", j.partyName || "", l.trade || "", BASIS[l.basis] || "", l.basis === "lump" || daysOf(l).length ? "" : num(l.workers), l.basis === "lump" ? "" : num(l.qty), l.basis === "lump" ? "" : num(l.rate) || "", num(l.amount), l.note || ""]); }); });
    var dayR = [["Date", "Job no", "Contractor", "Place", "Customer", "Kind of work", "Workers", "From", "To", "Hours by time", "Paid", "Hours / days", "Rate KD", "Amount KD", "Note"]];
    d.jobs.forEach(function (j) { (j.lines || []).forEach(function (l) { daysOf(l).forEach(function (x) { var lp = l.basis === "lump"; dayR.push([x.date, j.no || "", j.partyName || "", j.whName || "", j.custName || "", l.trade || "", num(x.workers), x.from || "", x.to || "", timeH(x.from, x.to) || "", BASIS[l.basis] || "", lp ? "" : num(x.qty), lp ? "" : num(x.rate) || num(l.rate), lp ? "" : num(x.amount), x.note || ""]); }); }); });
    var pays = [["Date", "Job no", "Contractor", "Payment", "How", "Ref", "Amount KD", "Received by", "Signed", "Receipt photos", "Paid by", "Note"]];
    d.pays.forEach(function (x) { pays.push([x.p.date || "", x.j.no || "", x.j.partyName || "", PTYPE[x.p.type] || "", x.p.method || "", x.p.ref || "", num(x.p.amount), x.p.rcvName || "", x.p.rcvSig ? "Yes" : "", (x.p.photoIds || []).length, x.p.by || "", x.p.note || ""]); });
    var ps = [["Contractor", "Who", "Mobile", "CR / Civil ID", "Work", "Rate / hour", "Rate / day", "Fixed amount", "Jobs (all)", "Total KD (all)", "Paid KD (all)", "Still to pay KD"]];
    L.parties.forEach(function (p) { var s = partyStats(p.id); ps.push([p.name, (PKIND[p.kind] || "").replace(/^\S+\s/, ""), p.phone || "", p.idNo || "", (p.trades || []).join(", "), num(p.rateHr), num(p.rateDay), num(p.rateLump), s.n, r3(s.total), r3(s.paid), r3(s.owed)]); });
    try { A.saveFile(window.EZBackup.xlsx([{ name: "Jobs", rows: jobs }, { name: "Work lines", rows: lines }, { name: "Day by day", rows: dayR }, { name: "Payments", rows: pays }, { name: "Contractors", rows: ps }]), "Outside labour " + d.per + ".xlsx"); }
    catch (x) { A.toast("Couldn't make the Excel: " + x.message); }
  }

  /** rows for Expenses → 📊 Report and the audit report: each payment in the period (paid), and what is still owed on jobs dated in the period */
  function paidRows(period) {
    A = window.EZApp; if (!can() || !loaded()) return [];
    var out = [], inP = function (d) { return (d || "").indexOf(period) === 0; };
    L.jobs.forEach(function (j) {
      if (j.status === "rejected") return;
      var cat = (j.kind === "labour" ? "Outside labour: " : "Contractor: ") + (tradesOf(j).join(", ") || "work");
      // a job at several warehouses gives one row per warehouse; after the last payment each has exactly its own amount
      var sp = splitOf(j), many = sp.length > 1, cum = 0, before = sp.map(function () { return 0; });
      var tag = function (k) { return many ? " (" + (k + 1) + "/" + sp.length + ")" : ""; }, forC = (oneTotal(j) ? " · " + j.whName : "") + (j.custName ? " · for " + j.custName : "");
      (j.payments || []).forEach(function (q, i) {
        cum = r3(cum + num(q.amount));
        var now = shareOut(j, cum), part = now.map(function (x, k) { return r3(x - before[k]); }); before = now;
        if (!inP(q.date) || q.method === "Petty cash") return; // 8.9.192 counted from the petty cash bill
        sp.forEach(function (w, k) {
          if (many && Math.abs(part[k]) < 0.0005) return;
          out.push({ ref: (j.no || "LB") + "-P" + (i + 1) + tag(k), date: j.date, paidOn: q.date, kind: "Outside labour & contractors", category: cat, who: j.partyName || "", plate: "", place: w.name,
            desc: (j.title || "") + forC + " · " + (PTYPE[q.type] || "payment") + (many ? " · share of " + kd3(q.amount) : "") + (q.rcvName ? " · received by " + q.rcvName : ""), method: (q.method || "") + (q.ref ? " · " + q.ref : ""), approvedBy: j.approvedBy || "", verifiedBy: j.checkedBy || "",
            paidBy: q.by || "", receipts: (q.photoIds || []).length, confirmed: q.rcvSig ? "Signed" : "", status: "paid", amount: part[k], paid: true, wh: w.wh });
        });
      });
      var ow = owed(j);
      if (ow > 0.0005 && inP(j.date)) sp.forEach(function (w, k) {
        var am = r3(num(w.amount) - before[k]); if (am < 0.0005) return;
        out.push({ ref: (j.no || "") + tag(k), date: j.date, paidOn: "", kind: "Outside labour & contractors", category: cat, who: j.partyName || "", plate: "", place: w.name,
          desc: (j.title || "") + forC + " · still to pay", method: "", approvedBy: j.approvedBy || "", verifiedBy: j.checkedBy || "", paidBy: "", receipts: (j.photoIds || []).length + (j.quotePhotoIds || []).length,
          confirmed: "", status: j.status, amount: am, paid: false, wh: w.wh });
      });
    });
    return out;
  }

  /** payments marked "Petty cash" in the period (audit check) */
  function pettyPays(period) {
    A = window.EZApp; if (!can() || !loaded()) return [];
    var out = [];
    L.jobs.forEach(function (j) { if (j.status !== "rejected") (j.payments || []).forEach(function (q, i) { if (q.method === "Petty cash" && (q.date || "").indexOf(period) === 0) out.push({ ref: (j.no || "LB") + "-P" + (i + 1), amount: num(q.amount) }); }); });
    return out;
  }

  /* ---------- events ---------- */
  function onForm() { return /^#\/lb\/(new|edit)\b/.test(location.hash); }
  document.addEventListener("click", function (ev) {
    var t = ev.target.closest("[data-lb]"); if (!t || !A) return;
    var a = t.getAttribute("data-lb"), v = t.getAttribute("data-v"), f = document.getElementById("lb-form");
    if (a === "tab") { L.tab = v; A.refresh(); }
    else if (a === "ym") { L.ym = v; A.refresh(); }
    else if (a === "wh") { L.wh = v; A.refresh(); }
    else if (a === "swmode") { document.getElementById("lb-split").setAttribute("data-mode", v); calc(f); }
    else if (a === "rep") { L.rep = v; A.refresh(); }
    else if (a === "pnew") partySheet(null, function () { A.refresh(); });
    else if (a === "pedit") partySheet(v, function () { A.refresh(); });
    else if (a === "pnewf" && f) partySheet(null, function (p) {
      var s = f.querySelector("#f-party"), o = document.createElement("option");
      o.value = p.id; o.textContent = p.name + " · " + (PKIND[p.kind] || "").replace(/^\S+\s/, ""); s.appendChild(o); s.value = p.id;
      fillRates(f); calc(f);
    });
    else if (a === "equal" && f) { f.querySelectorAll("[data-sw]").forEach(function (i) { i.removeAttribute("data-own"); }); calc(f); }
    else if (a === "ladd" && f) {
      var box = f.querySelector("#lbw-lines"), n = box.querySelectorAll(".lbw-line").length, kind = f.querySelector('[name="kind"]').value;
      if (n >= 20) return A.toast("Up to 20 lines");
      box.insertAdjacentHTML("beforeend", lineRow({ trade: "General labour", basis: kind === "contract" ? "lump" : "day", workers: 1 }, n));
      fillRates(f); calc(f);
    }
    else if (a === "dadd" && f) {
      var ln = t.closest(".lbw-line"), db0 = ln.querySelector(".lb-days"), ls = db0.querySelectorAll(".lbw-day"), last = ls[ls.length - 1], g = function (k) { return last ? last.querySelector('[data-d="' + k + '"]').value : ""; };
      if (ls.length >= 62) return A.toast("Up to 62 days on one work line");
      var nx = last ? (g("date") ? nextDay(g("date")) : "") : f.querySelector('[name="date"]').value;
      db0.insertAdjacentHTML("beforeend", dayRow({ date: nx > A.today() ? "" : nx, workers: last ? g("workers") : ln.querySelector('[data-l="workers"]').value, from: g("from"), to: g("to"), rate: g("rate"),
        qty: last && last.querySelector('[data-d="qty"]').getAttribute("data-own") ? g("qty") : "" }));
      calc(f);
    }
    else if (a === "ddel" && f) { t.closest(".lbw-day").remove(); calc(f); }
    else if (a === "ldel" && f) { var rows = f.querySelectorAll(".lbw-line"); if (rows.length <= 1) return A.toast("Keep at least one line"); t.closest(".lbw-line").remove(); calc(f); }
    else if (a === "phx") { var k = t.getAttribute("data-kind"), i = Number(v.slice(1)); if (v[0] === "k") L.keep[k].splice(i, 1); else L.ph[k].splice(i, 1); drawPh(k); }
    else if (a === "act") actSheet(t.getAttribute("data-a"), t.closest(".lb-acts").getAttribute("data-id"));
    else if (a === "pay") paySheet(t.closest(".lb-acts").getAttribute("data-id"));
    else if (a === "jpdf") jobPdf(v, !!t.getAttribute("data-share"));
    else if (a === "ppdf") partyPdf(v, !!t.getAttribute("data-share"));
    else if (a === "rpdf") repPdf(!!t.getAttribute("data-share"));
    else if (a === "rxls") repXls();
  });
  document.addEventListener("click", function (ev) {
    var k = ev.target.closest("#lb-kind [data-v]"); if (!k) return;
    var f = document.getElementById("lb-form"); if (!f) return;
    f.querySelector('[name="kind"]').value = k.getAttribute("data-v");
    f.querySelectorAll("#lb-kind .chip").forEach(function (c) { c.classList.toggle("on", c === k); });
  });
  document.addEventListener("click", function (ev) {
    var c = ev.target.closest("#lb-whs [data-v]"), f = document.getElementById("lb-form"); if (!c || !f) return;
    var inp = f.querySelector('[name="wh"]'), l = inp.value.split("|").filter(Boolean), v = c.getAttribute("data-v"), i = l.indexOf(v);
    if (i >= 0) l.splice(i, 1); else l.push(v);
    inp.value = l.join("|"); c.classList.toggle("on", i < 0); calc(f);
  });
  document.addEventListener("click", function (ev) {
    var im = ev.target.closest("[data-lbshow] img"); if (!im || !A) return;
    var src = im.getAttribute("src"); if (src && A.photoViewer) A.photoViewer(src, im.closest("[data-lbshow]").getAttribute("data-lbshow"));
  });
  document.addEventListener("input", function (ev) { var f = ev.target.closest && ev.target.closest("#lb-form"); if (!f) return;
    if (ev.target.id === "lb-one") { var ln = oneLine(f); if (ln) { ln.querySelector('[data-l="basis"]').value = "lump"; ln.querySelector('[data-l="amount"]').value = ev.target.value; } }
    if (ev.target.getAttribute("data-d") === "qty") { if (ev.target.value === "") ev.target.removeAttribute("data-own"); else ev.target.setAttribute("data-own", "1"); if (ev.target.value === "") return; }
    if (ev.target.hasAttribute("data-sw")) { if (ev.target.value === "") ev.target.removeAttribute("data-own"); else ev.target.setAttribute("data-own", "1"); }
    calc(f); });
  document.addEventListener("change", function (ev) {
    var f = ev.target.closest && ev.target.closest("#lb-form"); if (!f) return;
    if (ev.target.id === "f-hasq") f.querySelector("#lb-q").hidden = !ev.target.checked;
    if (ev.target.id === "f-party" || ev.target.getAttribute("data-l") === "basis") fillRates(f);
    var pk = ev.target.getAttribute("data-lbpick");
    if (pk) {
      var files = Array.prototype.slice.call(ev.target.files || []), pr = Promise.resolve(), inp = ev.target;
      files.forEach(function (fl) { pr = pr.then(function () { if (L.keep[pk].length + L.ph[pk].length >= MAXPH) return A.toast("Up to " + MAXPH + " photos"); return A.compressImage(fl, 1400, 320000).then(function (d) { L.ph[pk].push(d); drawPh(pk); }); }); });
      inp.value = "";
    }
    calc(f);
  });
  document.addEventListener("submit", function (ev) { if (ev.target.id === "lb-form") { ev.preventDefault(); saveForm(ev.target); } });

  window.EZLabour = { can: function () { return can(); }, card: card, paidRows: paidRows, pettyPays: pettyPays, names: function () { return L.parties.filter(function (p) { return p.active !== false && p.name; }).map(function (p) { return p.name; }); }, todo: function () { A = window.EZApp; return can() ? todo().length : 0; } };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    menu: function () { return []; }, // opened from the Expenses page
    pages: {
      lb: function (parts) {
        A = window.EZApp;
        if (parts[1] === "new") return viewForm(parts[2] || "labour", null);
        if (parts[1] === "edit" && parts[2]) return viewForm(null, parts[2]);
        if (parts[1] === "j" && parts[2]) return viewJob(parts[2]);
        if (parts[1] === "p" && parts[2]) return viewParty(parts[2]);
        L.formId = null;
        return view();
      }
    },
    afterRender: function () {
      var f = document.getElementById("lb-form");
      if (f) { drawPh("quote"); drawPh("work"); calc(f); }
      document.querySelectorAll("[data-lbshow] img[data-id]").forEach(function (im) { if (im.getAttribute("src")) return; photo(im.getAttribute("data-id")).then(function (d) { if (d) im.src = d; }); });
    },
    banners: function () {
      A = window.EZApp; if (!can()) return "";
      start();
      var t = todo();
      return t.length ? '<a class="card banner" href="#/lb">👷 Outside labour &amp; contractors: ' + t.length + " job" + (t.length === 1 ? "" : "s") + " waiting for you →</a>" : "";
    },
    notify: function () {
      A = window.EZApp; if (!can()) return { todo: [] };
      var t = todo();
      return { todo: t.length ? [{ n: t.length, text: "outside labour / contractor job" + (t.length > 1 ? "s" : "") + " to check / approve / pay", href: t.length === 1 ? "#/lb/j/" + t[0].id : "#/lb" }] : [] };
    },
    subscribe: function (st, add) { A = window.EZApp; add(function () { stopAll(); }); },
    holdRefresh: function () { return onForm() && !!document.getElementById("lb-form"); }
  });
})();
