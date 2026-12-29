/*
 * 8.9.103 Petty cash (owner / IT: "petty cash under Expenses – each warehouse its own fund; the warehouse supervisor pays and adds the bill
 * with a photo, the manager verifies, accounts / EZ Management approve and pay; once paid the supervisor confirms received and signs – same as
 * our fuel claims"). Owner's answers: a fixed fund per warehouse topped back up to its amount (200 KD) when a claim is paid; going below
 * zero is allowed with a red warning; EZ Management / accounts check every bill photo before paying.
 *
 * Expenses page → "💵 Petty cash" card → #/pc (funds), #/pc/f/<fundId> (register of one fund), #/pc/c/<claimId> (one claim).
 *   pcfunds/{warehouseId} {wh, whName, float (KD, default 200), custUid, custName, active, at, by}        – EZ Management set them up
 *   pcbills/{id}   {fundId, whName, custUid, date, vno, payee, purpose, account, amount, photoIds [], byUid, byName, at, claimId "", claimNo ""}
 *   pcphotos/{id}  {data (JPEG), ownerUid, createdAt}                                                   – bill photos (1–4 per bill)
 *   pcclaims/{id}  PC-YYYY-NNNN {fundId, whName, float, custUid, custName, opening, billIds, lines [bill snapshot], total, count, from, to,
 *                  status submitted → verified → approved → paid | returned | rejected, verifiedBy/ByUid/At, approvedBy/ByUid/At, paidAt,
 *                  paidAmount, paidMethod, paidBy, paidByUid, receivedAt, receivedSig, receivedName, remarks, history, createdAt, createdByUid}
 * Cash on hand = fund amount − bills not yet paid back (open bills + bills in claims that are not paid yet). A paid claim = the refill.
 * Returned / rejected claims give their bills back to the fund (claimId cleared) so the supervisor fixes or deletes them and claims again.
 */
(function () {
  "use strict";
  var A = null;
  var P = { funds: [], bills: [], claims: [], fl: false, bl: false, cl: false, err: "", unsub: [] };
  var FLOAT = 200, MAXPH = 4;
  var METHODS = ["Cash", "Link paid", "WAMD transfer", "Bank transfer"];
  // 8.9.192 one list of what petty cash can pay (same names as company expenses, so the audit adds them up together)
  var TYPES = ["Outside labour", "Contractor", "Supplier bill", "Container / forklift / crane hire", "Electricity / water", "Water / drinks", "Diesel / fuel", "Garbage / waste removal", "Internet", "Mobile bill",
    "Pantry: tea, coffee, sugar", "Food for overtime staff", "Meals / dinner", "Taxi / transport", "Cleaning supplies", "Cleaning / security", "Insurance / government fees",
    "Truck / lorry hire, delivery", "Packing materials", "Office supplies", "Equipment / computers / furniture", "Uniforms / safety items", "Pest control / fire safety", "Traffic fines", "Customs / port charges",
    "Vehicle service / oil change", "Vehicle emergency repair", "Tyre puncture / tyre", "Battery", "Vehicle wash", "Tolls / parking", "Staff medical", "Small purchase", "Other"];
  var FOR_STAFF = ["Mobile bill", "Internet", "Diesel / fuel", "Taxi / transport", "Uniforms / safety items", "Traffic fines", "Equipment / computers / furniture", "Staff medical"], ELSEWHERE = TYPES.slice(0, 5).concat(["Truck / lorry hire, delivery", "Customs / port charges", "Pest control / fire safety", "Diesel / fuel", "Garbage / waste removal", "Internet", "Mobile bill", "Cleaning / security", "Insurance / government fees"]);
  // 8.9.194 other company expense types that can come from the "Paid from petty cash" tick (not in the list above, but known names)
  var MORE = ["Phone / internet", "Software / subscriptions", "Customer compensation", "Lawyer / auditor / consultant", "Bank charges", "Marketing / advertising", "Warehouse / office rent"];
  var STAT = { submitted: ["warn", "⏳ Waiting for the check"], verified: ["warn", "👀 Checked · EZ Management next"], approved: ["good", "✔ Approved · to pay"],
    paid: ["good", "💵 Paid"], returned: ["bad", "↩ Returned"], rejected: ["bad", "❌ Rejected"] };

  function e(s) { return A.esc(s); }
  function num(x) { return Number(x) || 0; }
  function r3(x) { return Math.round(num(x) * 1000) / 1000; }
  function kd3(x) { var v = r3(x); return (v < 0 ? "−" : "") + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function db() { return A.S.db(); }
  function me() { return A.st.user || {}; }
  function FV() { return firebase.firestore.FieldValue; }
  function sd(ds) { return ds ? ds.slice(8, 10) + "/" + ds.slice(5, 7) + "/" + ds.slice(2, 4) : ""; }
  function hist(text) { return { at: Date.now(), by: me().name || "", byUid: me().uid || "", text: text }; }
  function errText(er) { var m = (er && er.message) || String(er || ""); return /permission/i.test(m) ? "Not allowed – the new Firebase rules may not be published yet (tell EZ Management)." : m; }
  function owner() { return !!(A.canPeople && A.canPeople()); }
  /** managers, admins and EZ Management see every fund */
  /* 8.9.213 (owner): the fund's approver checks → the main EZ Management account confirms → only the accountant ticked "Pays and settles"
     (or the main account) pays. A second EZ Management account's own claims (em) go straight to the main account; the main account's own are approved at once. */
  function isMain() { return !!(A.isMainOwner && A.isMainOwner()); }
  function au() { return window.EZAudit && window.EZAudit.info ? window.EZAudit.info() : { ok: false, payer: false, pay: [], main: "" }; }
  function mainTo() { return [au().main || (A.ownerUids ? A.ownerUids()[0] : "") || "_admin"]; }
  function seeAll() { return owner() || A.canApprove() || au().ok; }
  function canPay() { return isMain() || au().payer; }
  function live() { var u = me(); return !!(u.uid && !u.pending && u.active !== false); }
  function myFunds() { return P.funds.filter(function (f) { return f.custUid === me().uid && f.active !== false; }); }
  /** funds whose claims I check and approve (8.9.104: e.g. Safdar for Ardiya; empty = EZ Management) */
  function apprFunds() { return P.funds.filter(function (f) { return f.approverUid && f.approverUid === me().uid; }); }
  function myView() { return P.funds.filter(function (f) { return f.custUid === me().uid || (f.approverUid && f.approverUid === me().uid); }); }
  function can() { A = A || window.EZApp; if (A && live() && P.fl) watchData(); return !!(A && live() && (seeAll() || myFunds().length || apprFunds().length)); }
  /** the first check is needed: the fund has an approver, who is not the main account, and the claim is not EZ Management's own */
  function needCheck(c) { return !!c.apprUid && c.em !== true && c.apprUid !== c.custUid && c.apprUid !== au().main; }
  function apprName(c) { return needCheck(c) ? c.apprName || "the approver" : "EZ Management"; }
  function fund(id) { return P.funds.filter(function (f) { return f.id === id; })[0] || null; }
  function claim(id) { return P.claims.filter(function (c) { return c.id === id; })[0] || null; }
  function isCust(f) { return !!f && f.custUid === me().uid; }
  function canAdd(f) { return !!f && f.active !== false && (isCust(f) || owner()); }
  function whName(id) { var w = (A.tcfg().warehouses || []).filter(function (x) { return x.id === id; })[0]; return w ? w.name : id; }

  /** 8.9.194 a bill for another warehouse than the fund's, or for several: "Shuaiba 12.000 + Mina Abdulla 8.000" ("" = just the fund's own) */
  function whText(x) { var s = x.whSplit || []; return s.length > 1 ? s.map(function (w) { return w.name + " " + kd3(w.amount); }).join(" + ") : s.length ? s[0].name : ""; }
  function normSplit(s, fid) { return !s || !s.length || (s.length === 1 && s[0].wh === fid) ? [] : s; }

  /* ---------- money ---------- */
  function billsOf(fid) { return P.bills.filter(function (b) { return b.fundId === fid; }); }
  function unpaid(b) { if (!b.claimId) return true; var c = claim(b.claimId); return !c || c.status !== "paid"; }
  function openBills(fid) { return billsOf(fid).filter(function (b) { return !b.claimId; }).sort(byDate); }
  function byDate(a, b) { return (a.date || "").localeCompare(b.date || "") || (a.at || 0) - (b.at || 0); }
  function balance(f) { return r3(num(f.float) - billsOf(f.id).filter(unpaid).reduce(function (s, b) { return s + num(b.amount); }, 0)); }
  function waiting(fid) { return P.claims.filter(function (c) { return c.fundId === fid && ["submitted", "verified", "approved"].indexOf(c.status) >= 0; }); }
  function balPill(f) {
    var b = balance(f), fl = num(f.float), cls = b < 0 ? "bad" : b < fl * 0.2 ? "warn" : "good";
    return '<span class="status ' + cls + '">' + (b < 0 ? "⚠ " : "") + kd3(b) + " KD</span>";
  }
  /** what I have to do on a claim */
  function myStep(c) {
    var mine = c.custUid === me().uid;
    if (mine) return c.status === "paid" && !c.receivedAt ? "receive" : c.status === "submitted" && isMain() ? "approve" : "";
    if (c.status === "submitted" && !isMain() && needCheck(c) && c.apprUid === me().uid) return "verify";
    if (isMain() && (c.status === "verified" || (c.status === "submitted" && !needCheck(c)))) return "approve";
    if (c.status === "approved" && canPay()) return "pay";
    return "";
  }
  function todo() { return P.claims.filter(function (c) { return !!myStep(c); }); }

  /* ---------- data ---------- */
  function unsubAll() { P.unsub.forEach(function (f) { try { f(); } catch (x) {} }); P.unsub = []; }
  function listOf(s) { return s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); }
  function start() {
    unsubAll();
    P.fl = P.bl = P.cl = false; P.funds = []; P.bills = []; P.claims = []; P.err = ""; P.mode = "";
    if (!live()) return;
    P.unsub.push(db().collection("pcfunds").onSnapshot(function (s) { P.funds = listOf(s); P.fl = true; watchData(); A.refresh(); },
      function (x) { P.fl = true; P.err = errText(x); A.refresh(); }));
  }
  /** all bills / claims for managers and above; the supervisor only their own fund's */
  function watchData() {
    var mode = seeAll() ? "all" : myFunds().length || apprFunds().length ? "mine" : "";
    if (mode === P.mode) return;
    P.mode = mode;
    (P.dataUnsub || []).forEach(function (f) { try { f(); } catch (x) {} });
    P.dataUnsub = []; P.bills = []; P.claims = []; P.bl = P.cl = false;
    if (!mode) return;
    // "mine": two queries (bills / claims I hold, and those I approve), merged by id
    var watch = function (col, key, flag) {
      var parts = {}, need = mode === "all" ? 1 : 2, got = 0;
      var set = function (k, l) { if (!(k in parts)) got++; parts[k] = l; var m = {}; Object.keys(parts).forEach(function (x) { parts[x].forEach(function (d) { m[d.id] = d; }); }); P[key] = Object.keys(m).map(function (id) { return m[id]; }); if (got >= need) P[flag] = true; A.refresh(); };
      var fail = function (k) { return function (x) { if (!(k in parts)) { got++; parts[k] = []; } if (got >= need) P[flag] = true; if (mode === "all" || k === "c") P.err = errText(x); A.refresh(); }; };
      var r = db().collection(col);
      if (mode === "all") { P.dataUnsub.push(r.onSnapshot(function (s) { set("a", listOf(s)); }, fail("a"))); return; }
      P.dataUnsub.push(r.where("custUid", "==", me().uid).onSnapshot(function (s) { set("c", listOf(s)); }, fail("c")));
      P.dataUnsub.push(r.where("apprUid", "==", me().uid).onSnapshot(function (s) { set("p", listOf(s)); }, fail("p")));
    };
    watch("pcbills", "bills", "bl");
    watch("pcclaims", "claims", "cl");
  }
  function loaded() { return P.fl && (!P.mode || (P.bl && P.cl)); }
  var PH = {};
  function photo(id) {
    if (PH[id] !== undefined) return Promise.resolve(PH[id]);
    return db().collection("pcphotos").doc(id).get().then(function (d) { PH[id] = d.exists ? d.data().data : ""; return PH[id]; }, function () { return ""; });
  }

  /* ---------- 8.9.192 parts shared with the Expenses form ---------- */
  function typeName(a) { return a === "Tea, sugar & pantry items" ? "Pantry: tea, coffee, sugar" : a || ""; }
  function typeOpts(v) {
    v = typeName(v);
    return '<option value="">Choose…</option>' + (v && TYPES.indexOf(v) < 0 ? [v] : []).concat(TYPES).map(function (t) { return '<option value="' + e(t) + '"' + (t === v ? " selected" : "") + ">" + e(t) + "</option>"; }).join("");
  }
  function people() {
    var l = (A.st.users || []).filter(function (u) { return u.uid && !u.pending && u.active !== false && u.name; }).map(function (u) { return [u.uid, u.name]; });
    if (l.length < 2) { var c = A.st.contacts || {}; l = Object.keys(c).filter(function (k) { return c[k] && c[k].name; }).map(function (k) { return [k, c[k].name]; }); }
    return l.sort(function (a, b) { return a[1].localeCompare(b[1]); });
  }
  /** staff member (mobile, internet, diesel) and the "count once" note; shown by type */
  function typeExtra(x) {
    x = x || {};
    var ps = people(); if (x.forUid && !ps.some(function (p) { return p[0] === x.forUid; })) ps.push([x.forUid, x.forName || "Staff"]);
    return '<div class="field pc-for"><label>👤 For which staff member? (optional)</label><select name="forUid" data-nosearch><option value="">Nobody – for the warehouse</option>' + ps.map(function (p) { return '<option value="' + e(p[0]) + '"' + (p[0] === x.forUid ? " selected" : "") + ">" + e(p[1]) + "</option>"; }).join("") + "</select></div>" +
      '<div class="banner warn pc-once">Already saved under Outside labour or Company expenses? Then it must be marked there as paid by “Petty cash”. The audit then counts the money once.</div>';
  }
  function typeShow(root, t) {
    var a = root.querySelector(".pc-for"), b = root.querySelector(".pc-once");
    if (a) a.hidden = FOR_STAFF.indexOf(t) < 0;
    if (b) b.hidden = ELSEWHERE.indexOf(t) < 0;
  }
  function forOf(t, uid) { if (FOR_STAFF.indexOf(t) < 0 || !uid) return { forUid: "", forName: "" }; var p = people().filter(function (x) { return x[0] === uid; })[0]; return { forUid: uid, forName: p ? p[1] : "" }; }
  function names() { var l = window.EZLabour && window.EZLabour.names ? window.EZLabour.names() : []; return '<datalist id="pc-names">' + l.map(function (n) { return '<option value="' + e(n) + '">'; }).join("") + "</datalist>"; }

  /* ---------- views ---------- */
  function back(h, l) { return '<a class="link back-link" href="' + h + '">← ' + l + "</a>"; }
  function card() {
    A = window.EZApp;
    if (!can()) return "";
    var fs = seeAll() ? P.funds.filter(function (f) { return f.active !== false; }) : myView().filter(function (f) { return f.active !== false; }), t = todo().length, neg = fs.filter(function (f) { return balance(f) < 0; }).length;
    var tot = fs.reduce(function (s, f) { return s + balance(f); }, 0);
    return '<a class="card rn-exp' + (neg ? " over" : "") + '" href="#/pc"><span class="rn-exp-i">💵</span><span class="rn-exp-t"><b>Petty cash</b><small>' +
      (!P.fl ? "Loading…" : fs.length ? fs.length + " fund" + (fs.length === 1 ? "" : "s") + " · cash on hand " + kd3(tot) + " KD" : "Set up a petty cash fund for each warehouse") + "</small>" +
      (t ? "<em>📝 " + t + " to do</em>" : neg ? "<em>⚠ " + neg + " below zero</em>" : "") + '</span><span class="rn-exp-a">›</span></a>';
  }
  function view() {
    if (!can()) return back("#/exp", "Expenses") + '<div class="card empty"><b>Petty cash</b>Only the warehouse petty cash holders, managers and above.</div>';
    var h = back("#/exp", "Expenses") + '<div class="spread"><h1>💵 Petty cash</h1>' + (owner() ? '<button class="btn small" data-pc="funds">⚙ Set up funds</button>' : "") + "</div>" +
      '<p class="sub">Each warehouse has its own cash. The cash holder pays small costs, adds every bill with a photo and claims them; the fund\'s approver checks, EZ Management confirms, the accountant pays the fund back up, then the cash holder confirms and signs.</p>';
    if (P.err) h += '<div class="banner bad">' + e(P.err) + "</div>";
    if (!loaded()) return h + '<div class="card empty">Loading…</div>';
    var td = todo();
    if (td.length) h += '<div class="section-title"><h2>📝 For you to do (' + td.length + ")</h2></div>" + claimList(td);
    var fs = (seeAll() ? P.funds : myView()).slice().sort(function (a, b) { return (a.whName || "").localeCompare(b.whName || ""); });
    if (!fs.length) return h + '<div class="card empty"><b>No petty cash funds yet</b>' + (owner() ? "Tap ⚙ Set up funds: choose each warehouse, its amount and who holds the cash." : "EZ Management sets them up.") + "</div>";
    h += '<div class="section-title"><h2>Funds</h2></div><div class="pc-funds">' + fs.map(function (f) {
      var b = balance(f), fl = num(f.float), pct = fl > 0 ? Math.max(0, Math.min(100, b / fl * 100)) : 0, ob = openBills(f.id), w = waiting(f.id);
      return '<a class="card pc-fund' + (b < 0 ? " neg" : "") + (f.active === false ? " off" : "") + '" href="#/pc/f/' + e(f.id) + '"><div class="spread"><b>🏭 ' + e(f.whName || whName(f.wh)) + "</b>" + balPill(f) + "</div>" +
        '<div class="pc-bar"><i style="width:' + pct + '%"></i></div>' +
        '<div class="sub">Cash on hand ' + kd3(b) + " of " + kd3(fl) + " KD · 👤 " + e(f.custName || "no holder yet") + "</div>" +
        '<div class="sub">✔ Checks: ' + e(f.approverUid ? (f.approverName || "–") + ", then EZ Management" : "EZ Management") + "</div>" +
        '<div class="sub">' + (ob.length ? "🧾 " + ob.length + " bill" + (ob.length === 1 ? "" : "s") + " not claimed yet" : "No open bills") + (w.length ? " · ⏳ " + w.length + " claim" + (w.length === 1 ? "" : "s") + " waiting" : "") + (f.active === false ? " · switched off" : "") + "</div></a>";
    }).join("") + "</div>";
    var recent = P.claims.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); }).slice(0, 15);
    if (recent.length) h += '<div class="section-title"><h2>Claims</h2></div>' + claimList(recent);
    return h;
  }
  function claimList(list) {
    return '<div class="list">' + list.map(function (c) {
      var s = STAT[c.status] || ["muted", c.status], step = myStep(c);
      return '<a class="item" href="#/pc/c/' + e(c.id) + '"><div class="main"><b>' + e(c.no || "Claim") + " · " + e(c.whName || "") + "</b><span>" + e(c.custName || "") + " · " + c.count + " bills · " + sd(c.from) + (c.to && c.to !== c.from ? " – " + sd(c.to) : "") +
        (step ? ' · <b class="pc-todo">' + ({ verify: "Verify", approve: "Approve", pay: "Pay", receive: "Confirm and sign" }[step]) + " →</b>" : "") + '</span></div><div class="side"><b>' + kd3(c.total) + ' KD</b><span class="status ' + s[0] + '">' +
        (c.status === "paid" ? (c.receivedAt ? "💵 Paid ✓ received" : "💵 Paid, to confirm") : s[1]) + "</span></div></a>";
    }).join("") + "</div>";
  }
  function viewFund(id) {
    var f = fund(id);
    if (!loaded()) return back("#/pc", "Petty cash") + '<div class="card empty">Loading…</div>';
    if (!f || !(seeAll() || isCust(f) || f.approverUid === me().uid)) return back("#/pc", "Petty cash") + '<div class="card empty"><b>Fund not found</b></div>';
    var ob = openBills(f.id), b = balance(f), fl = num(f.float), spent = r3(ob.reduce(function (s, x) { return s + num(x.amount); }, 0));
    var h = back("#/pc", "Petty cash") + '<div class="pc-hero' + (b < 0 ? " neg" : "") + '"><div class="pc-h1">PETTY CASH · ' + e((f.whName || whName(f.wh)).toUpperCase()) + "</div>" +
      '<div class="pc-h2">' + kd3(b) + ' <small>KD on hand</small></div><div class="pc-h3">Fund ' + kd3(fl) + " KD · 👤 " + e(f.custName || "no holder") + " · ✔ " + e(f.approverUid ? f.approverName || "" : "EZ Management") + " approves</div>" +
      (b < 0 ? '<div class="pc-neg">⚠ Below zero – ' + e(f.custName || "the holder") + " paid " + kd3(-b) + " KD from their own pocket. Claim the bills so the fund is paid back.</div>" : "") + "</div>";
    if (canAdd(f)) h += '<div class="row" style="gap:8px;flex-wrap:wrap;margin:12px 0"><button class="btn primary" data-pc="add" data-f="' + e(f.id) + '">＋ Add bill</button>' +
      (ob.length && (isCust(f) || owner()) ? '<button class="btn" data-pc="claim" data-f="' + e(f.id) + '">📤 Claim ' + ob.length + " bill" + (ob.length === 1 ? "" : "s") + " · " + kd3(spent) + " KD</button>" : "") + "</div>";
    h += '<div class="section-title"><h2>🧾 Bills not claimed yet</h2></div>';
    if (!ob.length) h += '<div class="card empty">No open bills. ' + (canAdd(f) ? "Tap ＋ Add bill after paying from the petty cash." : "") + "</div>";
    else {
      var run = num(f.float) - billsOf(f.id).filter(function (x) { return x.claimId && unpaid(x); }).reduce(function (s, x) { return s + num(x.amount); }, 0);
      h += '<div class="card flush table-wrap"><table class="pc-reg"><thead><tr><th>#</th><th>Date</th><th>Voucher</th><th>Payee</th><th>Purpose</th><th class="r">Cash out</th><th class="r">Balance</th><th>Bill</th><th></th></tr></thead><tbody>' +
        ob.map(function (x, i) {
          run -= num(x.amount);
          return "<tr><td>" + (i + 1) + "</td><td>" + sd(x.date) + "</td><td>" + e(x.vno || "") + "</td><td>" + e(x.payee || "") + "</td><td>" + e(x.purpose || "") + (x.account || x.forName || whText(x) ? '<div class="sub">' + e([typeName(x.account), x.forName ? "for " + x.forName : "", whText(x)].filter(Boolean).join(" · ")) + "</div>" : "") +
            '</td><td class="r pc-out">' + kd3(x.amount) + '</td><td class="r' + (run < 0 ? " pc-negc" : "") + '">' + kd3(run) + '</td><td><button class="link" data-pc="ph" data-b="' + e(x.id) + '">📷 ' + (x.photoIds || []).length + "</button></td><td>" +
            ((x.byUid === me().uid || isCust(f) || owner()) ? '<button class="link" data-pc="edit" data-b="' + e(x.id) + '">Edit</button>' : "") + "</td></tr>";
        }).join("") + '<tr class="pc-tot"><td></td><td colspan="4"><b>Total</b></td><td class="r"><b>' + kd3(spent) + '</b></td><td class="r"><b>' + kd3(run) + "</b></td><td></td><td></td></tr></tbody></table></div>";
    }
    var cl = P.claims.filter(function (c) { return c.fundId === f.id; }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    if (cl.length) h += '<div class="section-title"><h2>Claims</h2></div>' + claimList(cl);
    return h;
  }
  function steps(c) {
    var st = ["submitted", "verified", "approved", "paid"], at = st.indexOf(c.status), bad = c.status === "returned" || c.status === "rejected";
    var L = [["📤", "Claimed", c.custName, c.createdAt, 0], ["✔", "Approved", c.approvedBy, c.approvedAt, 2], ["💵", "Paid", c.paidBy, c.paidAt, 3], ["✍", "Received", c.receivedName, c.receivedAt, 4]];
    if (c.verifiedAt) L.splice(1, 0, ["👀", "Checked", c.verifiedBy, c.verifiedAt, 1]);
    return '<div class="pc-steps" style="grid-template-columns:repeat(' + L.length + ',1fr)">' + L.map(function (s) {
      var i = s[4], done = i === 4 ? !!c.receivedAt : !bad && at >= i;
      return '<div class="pc-st' + (done ? " on" : "") + '"><span>' + s[0] + "</span><b>" + s[1] + "</b><small>" + (done ? e(s[2] || "") + (s[3] ? " · " + e(A.fmtDate(A.dateOf(s[3]))) : "") : "–") + "</small></div>";
    }).join("") + "</div>";
  }
  function viewClaim(id) {
    var c = claim(id);
    if (!loaded()) return back("#/pc", "Petty cash") + '<div class="card empty">Loading…</div>';
    if (!c) return back("#/pc", "Petty cash") + '<div class="card empty"><b>Claim not found</b></div>';
    var s = STAT[c.status] || ["muted", c.status], step = myStep(c) || (isMain() && c.custUid !== me().uid && c.status === "submitted" ? "approve" : ""), run = num(c.opening);
    var h = back("#/pc/f/" + e(c.fundId), "Petty cash · " + (c.whName || "")) + '<div class="spread"><h1>' + e(c.no || "Claim") + '</h1><span class="status ' + s[0] + '">' + (c.status === "paid" ? (c.receivedAt ? "💵 Paid ✓ received" : "💵 Paid, to confirm") : s[1]) + "</span></div>" +
      '<p class="sub">' + e(c.whName || "") + " · 👤 " + e(c.custName || "") + " · ✔ " + e(apprName(c)) + " checks · " + c.count + " bills · " + sd(c.from) + (c.to && c.to !== c.from ? " – " + sd(c.to) : "") + " · <b>" + kd3(c.total) + " KD</b></p>" + steps(c);
    if (c.remarks) h += '<div class="banner ' + (c.status === "returned" || c.status === "rejected" ? "bad" : "") + '">💬 ' + e(c.remarks) + "</div>";
    if (c.status === "paid") h += '<div class="banner good">💵 Paid ' + kd3(c.paidAmount || c.total) + " KD · " + e(c.paidMethod || "") + " · " + e(A.fmtDate(A.dateOf(c.paidAt))) + (c.paidBy ? " · by " + e(c.paidBy) : "") +
      (c.receivedAt ? "<br>✍ " + e(c.receivedName || c.custName) + " confirmed receiving it on " + e(A.fmtDate(A.dateOf(c.receivedAt))) : "<br>Waiting for " + e(c.custName || "the holder") + " to confirm and sign.") + "</div>";
    var btn = { verify: '<button class="btn primary" data-pc="act" data-a="verify">✔ Bills checked – send to EZ Management</button>', approve: '<button class="btn primary" data-pc="act" data-a="approve">✅ Confirm – send to accountant</button>',
      pay: '<button class="btn primary" data-pc="act" data-a="pay">💵 Mark as paid (refill the fund)</button>', receive: '<button class="btn primary" data-pc="rcv">✍ I received it – confirm and sign</button>' }[step];
    if (c.status === "submitted" && step !== "verify" && (!btn || needCheck(c))) h += '<div class="banner">⏳ Waiting for ' + e(apprName(c)) + " to check the bills." + (btn ? " You can also confirm it yourself." : "") + "</div>";
    if (!btn && c.status === "verified") h += '<div class="banner">👀 Checked by ' + e(c.verifiedBy || "") + " – waiting for EZ Management to confirm.</div>";
    if (!btn && c.status === "approved") h += '<div class="banner">✔ Approved by ' + e(c.approvedBy || "") + " – waiting for the accountant to pay.</div>";
    if (btn) h += '<div class="row pc-acts" data-c="' + e(c.id) + '" style="gap:8px;flex-wrap:wrap;margin:10px 0">' + btn + (step !== "receive" && c.custUid !== me().uid && (step !== "pay" || isMain()) ? '<button class="btn" data-pc="act" data-a="return">↩ Return to fix</button><button class="btn bad" data-pc="act" data-a="reject">❌ Reject</button>' : "") + "</div>";
    h += '<div class="card flush table-wrap"><table class="pc-reg"><thead><tr><th>#</th><th>Date</th><th>Voucher</th><th>Payee</th><th>Purpose</th><th>Type</th><th class="r">Cash out</th><th class="r">Balance</th><th>Bill</th></tr></thead><tbody>' +
      '<tr class="pc-open"><td></td><td colspan="6">Opening balance</td><td class="r"><b>' + kd3(run) + "</b></td><td></td></tr>" +
      (c.lines || []).map(function (x, i) {
        run -= num(x.amount);
        return "<tr><td>" + (i + 1) + "</td><td>" + sd(x.date) + "</td><td>" + e(x.vno || "") + "</td><td>" + e(x.payee || "") + "</td><td>" + e(x.purpose || "") + (whText(x) ? '<div class="sub">🏢 ' + e(whText(x)) + "</div>" : "") + "</td><td>" + e([typeName(x.account), x.forName ? "for " + x.forName : ""].filter(Boolean).join(" · ")) + '</td><td class="r pc-out">' + kd3(x.amount) +
          '</td><td class="r' + (run < 0 ? " pc-negc" : "") + '">' + kd3(run) + '</td><td><button class="link" data-pc="ph" data-cl="' + e(c.id) + '" data-i="' + i + '">📷 ' + (x.photoIds || []).length + "</button></td></tr>";
      }).join("") + '<tr class="pc-tot"><td></td><td colspan="5"><b>Total</b></td><td class="r"><b>' + kd3(c.total) + '</b></td><td class="r"><b>' + kd3(run) + "</b></td><td></td></tr></tbody></table></div>" +
      '<div class="row" style="gap:8px;flex-wrap:wrap;margin:12px 0"><button class="btn" data-pc="pdf" data-c="' + e(c.id) + '">⬇ PDF for accounts</button>' + (A.canShare && A.canShare() ? '<button class="btn" data-pc="pdf" data-share="1" data-c="' + e(c.id) + '">↗ Share PDF</button>' : "") + "</div>" +
      (c.history && c.history.length ? '<div class="section-title"><h2>History</h2></div><div class="card"><ul class="pc-hist">' + c.history.slice().reverse().map(function (x) { return "<li><b>" + e(A.fmtDate(A.dateOf(x.at))) + " " + new Date(x.at).toTimeString().slice(0, 5) + "</b> " + e(x.text) + " · " + e(x.by || "") + "</li>"; }).join("") + "</ul></div>" : "");
    return h;
  }

  /* ---------- sheets ---------- */
  function fundsSheet() {
    var whs = A.tcfg().warehouses || [], users = (A.st.users || []).filter(function (u) { return !u.pending && u.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    A.sheet('<h2 style="margin:0 0 6px">⚙ Petty cash funds</h2><p class="sub">One fund per warehouse: the amount the fund is topped back up to, who holds the cash and adds the bills, and who checks the claims first. Then EZ Management confirms and the accountant pays.</p><form id="pc-ff" class="stack">' +
      whs.map(function (w) {
        var f = fund(w.id) || {};
        return '<div class="card pc-frow" data-w="' + e(w.id) + '"><b>🏭 ' + e(w.name) + '</b><div class="grid2"><div class="field"><label>Fund amount (KD)</label><input type="number" inputmode="decimal" step="any" min="0" name="fl" value="' + e(f.float != null ? f.float : FLOAT) + '"></div>' +
          '<div class="field"><label>Holds the cash</label><select name="cu" data-nosearch><option value="">– No fund for this warehouse –</option>' + users.map(function (u) { return '<option value="' + e(u.uid) + '"' + (f.custUid === u.uid && f.active !== false ? " selected" : "") + ">" + e(u.name || u.email) + " · " + e(A.roleOf ? A.roleOf(u) : u.role) + "</option>"; }).join("") + "</select></div></div>" +
          '<div class="field"><label>✔ Checks &amp; approves the claims</label><select name="ap" data-nosearch><option value="">👑 EZ Management</option>' + users.map(function (u) { return '<option value="' + e(u.uid) + '"' + (f.approverUid === u.uid ? " selected" : "") + ">" + e(u.name || u.email) + " · " + e(A.roleOf ? A.roleOf(u) : u.role) + "</option>"; }).join("") + "</select></div></div>";
      }).join("") + '<div id="pc-fm" class="banner bad" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>', function (box, close) {
      var f = box.querySelector("#pc-ff");
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var b = db().batch(), n = 0;
        f.querySelectorAll(".pc-frow").forEach(function (r) {
          var wid = r.getAttribute("data-w"), cu = r.querySelector("[name=cu]").value, ap = r.querySelector("[name=ap]").value, au = (A.st.users || []).filter(function (x) { return x.uid === ap; })[0], fl = r3(r.querySelector("[name=fl]").value), old = fund(wid), u = (A.st.users || []).filter(function (x) { return x.uid === cu; })[0];
          if (!cu && !old) return;
          n++;
          b.set(db().collection("pcfunds").doc(wid), { wh: wid, whName: whName(wid), float: fl > 0 ? fl : FLOAT, custUid: cu || (old && old.custUid) || "", custName: u ? u.name || u.email : (old && old.custName) || "",
            approverUid: ap, approverName: au ? au.name || au.email : "", active: !!cu, at: Date.now(), by: me().name || "" }, { merge: true });
        });
        if (!n) { close(); return; }
        b.commit().then(function () { A.toast("Petty cash funds saved"); close(); }).catch(function (er) { var m = f.querySelector("#pc-fm"); m.hidden = false; m.textContent = errText(er); });
      });
    });
  }
  function billSheet(f, x) {
    x = x || {};
    var isNew = !x.id, keep = (x.photoIds || []).slice(), add = [];
    var bal = balance(f) + (isNew ? 0 : num(x.amount));
    A.sheet('<h2 style="margin:0 0 6px">' + (isNew ? "＋ Petty cash bill" : "Edit bill") + "</h2><p class=\"sub\">🏭 " + e(f.whName) + " · cash on hand " + kd3(bal) + ' KD</p><form id="pc-bf" class="stack" novalidate>' +
      '<div class="grid2">' + A.field("date", "Date", "date", x.date || A.today(), 'required max="' + A.today() + '"') + A.field("vno", "Voucher / bill no.", "text", x.vno || "", 'autocomplete="off"') + "</div>" +
      '<div class="field"><label for="f-account">Type</label><select id="f-account" name="account" data-ssbar required>' + typeOpts(x.account) + "</select></div>" + typeExtra(x) + names() +
      A.field("payee", "Paid to (company / shop / person)", "text", x.payee || "", 'autocomplete="off" list="pc-names"') + A.field("purpose", "What for", "text", x.purpose || "", 'required autocomplete="off" placeholder="e.g. 3 workers, 1 day, unloading a container"') +
      A.field("amount", "Amount (KD)", "number", x.amount || "", 'required inputmode="decimal" step="0.001" min="0.001"') +
      (window.EZAudit && window.EZAudit.split ? window.EZAudit.split.html({ wh: f.id, whSplit: x.whSplit || [], amount: x.amount }) : "") +
      '<div id="pc-low" class="banner bad" hidden></div>' +
      '<div class="field"><label>📷 Bill photo (required, up to ' + MAXPH + ')</label><div class="rn-ph" id="pc-ph"></div><div class="row" style="gap:8px;flex-wrap:wrap"><label class="btn small">📷 Take photo<input type="file" accept="image/*" capture="environment" data-pcph hidden></label><label class="btn small">🖼 Choose<input type="file" accept="image/*" multiple data-pcph hidden></label></div></div>' +
      '<div id="pc-bm" class="banner bad" hidden></div><div class="btn-row">' + (!isNew ? '<button type="button" class="btn bad" data-pcdel>Delete</button>' : "") + '<button type="button" class="btn" data-close>Cancel</button><button class="btn primary" type="submit">Save bill</button></div></form>', function (box, close) {
      var fm = box.querySelector("#pc-bf"), msg = fm.querySelector("#pc-bm"), host = fm.querySelector("#pc-ph"), amt = fm.querySelector("[name=amount]"), low = fm.querySelector("#pc-low");
      function warn() { var left = r3(bal - num(amt.value)); low.hidden = !(num(amt.value) > 0 && left < 0); low.textContent = "⚠ The petty cash goes below zero (" + kd3(left) + " KD). You can still save it – claim the bills soon so the fund is paid back."; }
      amt.addEventListener("input", warn); warn();
      var ty = fm.querySelector("[name=account]"); ty.addEventListener("change", function () { typeShow(fm, ty.value); }); typeShow(fm, ty.value);
      if (fm.querySelector(".wsp")) window.EZAudit.split.draw(fm);
      function draw() {
        host.innerHTML = keep.map(function (id, i) { return '<span class="rn-th"><img data-k="' + i + '" alt=""><button type="button" data-xk="' + i + '">×</button></span>'; }).join("") +
          add.map(function (d, i) { return '<span class="rn-th"><img src="' + d + '" alt=""><button type="button" data-xa="' + i + '">×</button></span>'; }).join("");
        keep.forEach(function (id, i) { photo(id).then(function (d) { var im = host.querySelector('img[data-k="' + i + '"]'); if (im && d) im.src = d; }); });
      }
      draw();
      host.addEventListener("click", function (ev) {
        var t = ev.target;
        if (t.hasAttribute("data-xk")) { keep.splice(Number(t.getAttribute("data-xk")), 1); draw(); }
        else if (t.hasAttribute("data-xa")) { add.splice(Number(t.getAttribute("data-xa")), 1); draw(); }
      });
      fm.querySelectorAll("[data-pcph]").forEach(function (inp) {
        inp.addEventListener("change", function () {
          var files = Array.prototype.slice.call(inp.files || []), pr = Promise.resolve();
          files.forEach(function (fl) { pr = pr.then(function () { if (keep.length + add.length >= MAXPH) return; return A.compressImage(fl, 1400, 320000).then(function (d) { add.push(d); draw(); }); }); });
          pr.catch(function (er) { A.toast(er.message || "Couldn't read the photo"); });
          inp.value = "";
        });
      });
      var del = fm.querySelector("[data-pcdel]");
      if (del) del.addEventListener("click", function () {
        if (!confirm("Delete this bill?")) return;
        db().collection("pcbills").doc(x.id).delete().then(function () { (x.photoIds || []).forEach(function (id) { db().collection("pcphotos").doc(id).delete().catch(function () {}); }); A.toast("Bill deleted"); close(); })
          .catch(function (er) { msg.hidden = false; msg.textContent = errText(er); });
      });
      fm.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var g = function (k) { return (fm.querySelector('[name="' + k + '"]').value || "").trim(); };
        var v = { date: g("date"), vno: g("vno"), payee: g("payee"), purpose: g("purpose"), account: g("account"), amount: r3(g("amount")) };
        msg.hidden = true;
        if (!v.date || v.date > A.today()) return fail("Choose the bill date (not in the future).");
        if (!v.account) return fail("Choose the type.");
        if (!v.purpose) return fail("Type what it was for.");
        Object.assign(v, forOf(v.account, g("forUid"))); if (v.forUid && !v.forName) v.forName = x.forName || "";
        if (!(v.amount > 0)) return fail("Type the amount.");
        if (fm.querySelector(".wsp")) {
          var sp = window.EZAudit.split.read(fm, v.amount);
          if (sp.none) return fail("Choose the warehouse it is for.");
          if (sp.err) return fail(sp.err);
          v.whSplit = normSplit(sp.whSplit.length ? sp.whSplit : [{ wh: sp.wh, name: sp.whName, amount: v.amount }], f.id);
        }
        if (!keep.length && !add.length) return fail("Add a photo of the bill – accounts need it.");
        var sb = fm.querySelector("button[type=submit]"); sb.disabled = true; sb.textContent = "Saving…";
        var ids = keep.slice(), removed = (x.photoIds || []).filter(function (id) { return keep.indexOf(id) < 0; });
        Promise.all(add.map(function (d) { var r = db().collection("pcphotos").doc(); ids.push(r.id); return r.set({ data: d, ownerUid: me().uid, createdAt: Date.now() }).then(function () { PH[r.id] = d; }); })).then(function () {
          var ref = isNew ? db().collection("pcbills").doc() : db().collection("pcbills").doc(x.id);
          var o = Object.assign(v, { photoIds: ids, updatedAt: Date.now() });
          if (isNew) Object.assign(o, { fundId: f.id, whName: f.whName || whName(f.wh), custUid: f.custUid, apprUid: f.approverUid || "", byUid: me().uid, byName: me().name || "", at: Date.now(), claimId: "", claimNo: "" });
          return ref.set(o, { merge: true });
        }).then(function () {
          removed.forEach(function (id) { db().collection("pcphotos").doc(id).delete().catch(function () {}); });
          A.toast("🧾 Bill saved · " + kd3(v.amount) + " KD"); close();
        }).catch(function (er) { sb.disabled = false; sb.textContent = "Save bill"; fail(errText(er)); });
        function fail(t) { msg.hidden = false; msg.textContent = t; return false; }
      });
    });
  }
  function photosSheet(ids, title) {
    if (!ids.length) { A.toast("No photo"); return; }
    A.sheet('<h2 style="margin:0 0 8px">📷 ' + e(title) + '</h2><div class="pc-phs">' + ids.map(function (id, i) { return '<img data-i="' + i + '" alt="Bill photo">'; }).join("") + '</div><div class="btn-row"><button type="button" class="btn" data-close>Close</button></div>', function (box) {
      ids.forEach(function (id, i) { photo(id).then(function (d) { var im = box.querySelector('img[data-i="' + i + '"]'); if (im && d) { im.src = d; im.addEventListener("click", function () { if (A.photoViewer) A.photoViewer(d, title); }); } }); });
    });
  }
  function claimNow(f) {
    var ob = openBills(f.id), total = r3(ob.reduce(function (s, b) { return s + num(b.amount); }, 0));
    if (!ob.length) return;
    var before = r3(num(f.float) - billsOf(f.id).filter(function (x) { return x.claimId && unpaid(x); }).reduce(function (s, x) { return s + num(x.amount); }, 0));
    A.sheet('<h2 style="margin:0 0 6px">📤 Claim the petty cash</h2><p class="sub">' + ob.length + " bill" + (ob.length === 1 ? "" : "s") + " · <b>" + kd3(total) + " KD</b> from " + sd(ob[0].date) + " to " + sd(ob[ob.length - 1].date) +
      ". " + e(f.approverUid && f.approverUid !== me().uid && !owner() ? (f.approverName || "The approver") + " checks it, then EZ Management confirms and the accountant pays the fund back up." : isMain() ? "It goes straight to the accountant." : "EZ Management confirms it and the accountant pays the fund back up.") + "</p><div class=\"btn-row\"><button type=\"button\" class=\"btn\" data-close>Cancel</button><button type=\"button\" class=\"btn primary\" id=\"pc-go\">📤 Send claim</button></div>", function (box, close) {
      box.querySelector("#pc-go").addEventListener("click", function () {
        var bt = this; bt.disabled = true; bt.textContent = "Sending…";
        var ref = db().collection("pcclaims").doc(), yr = A.today().slice(0, 4);
        var lines = ob.map(function (b) { return { id: b.id, date: b.date, vno: b.vno || "", payee: b.payee || "", purpose: b.purpose || "", account: b.account || "", forName: b.forName || "", amount: r3(b.amount), whSplit: b.whSplit || [], photoIds: b.photoIds || [] }; });
        var data = { fundId: f.id, whName: f.whName || whName(f.wh), float: num(f.float), custUid: f.custUid, custName: f.custName || "", apprUid: f.approverUid || "", apprName: f.approverUid ? f.approverName || "" : "", opening: before, billIds: ob.map(function (b) { return b.id; }), lines: lines, total: total, count: ob.length,
          from: ob[0].date, to: ob[ob.length - 1].date, status: "submitted", createdAt: Date.now(), createdByUid: me().uid, createdBy: me().name || "", history: [hist("Claimed " + ob.length + " bills · " + kd3(total) + " KD")] };
        if (owner()) data.em = true;
        A.S.nextNo("expcounters", "pc-" + yr, "PC", yr, ref, data).then(function (no) {
          var b = db().batch();
          ob.forEach(function (x) { b.update(db().collection("pcbills").doc(x.id), { claimId: ref.id, claimNo: no }); });
          return b.commit().then(function () {
            if (isMain()) return db().collection("pcclaims").doc(ref.id).update({ status: "approved", approvedBy: me().name || "", approvedByUid: me().uid, approvedAt: Date.now(), updatedAt: Date.now(), history: FV().arrayUnion(hist("Approved – EZ Management’s own claim")) }).then(function () {
              A.ping(au().pay.filter(function (v) { return v !== me().uid; }), { title: "💵 Petty cash " + no + " to pay", body: data.whName + " · " + kd3(total) + " KD", href: "#/pc/c/" + ref.id });
            }).catch(function () {});
            A.ping((needCheck(data) ? [data.apprUid] : mainTo()).filter(function (v) { return v && v !== me().uid; }), { title: "💵 Petty cash claim " + no + " · " + data.whName, body: data.custName + " · " + ob.length + " bills · " + kd3(total) + " KD – please check", href: "#/pc/c/" + ref.id });
          }).then(function () {
            A.toast("📤 " + no + " sent for approval"); close(); location.hash = "#/pc/c/" + ref.id;
          });
        }).catch(function (er) { bt.disabled = false; bt.textContent = "📤 Send claim"; A.toast(errText(er), 6000); });
      });
    });
  }
  function actSheet(c, a) {
    var T = { verify: ["✔ Bills checked", "You checked every bill photo against the register. It then goes to EZ Management.", "Checked"], approve: ["✅ Confirm", "Confirm paying " + kd3(c.total) + " KD back into the " + c.whName + " petty cash. It then goes to the accountant.", "Confirm"],
      pay: ["💵 Mark as paid", "The money given to " + (c.custName || "the holder") + " to refill the fund.", "Mark as paid"], "return": ["↩ Return to fix", "The bills go back to the fund so " + (c.custName || "the holder") + " can fix them and claim again.", "Return"],
      reject: ["❌ Reject", "The bills go back to the fund (they can be deleted or claimed again).", "Reject"] }[a];
    A.sheet('<h2 style="margin:0 0 6px">' + T[0] + " · " + e(c.no) + '</h2><p class="sub">' + e(T[1]) + "</p>" +
      (a === "pay" ? '<div class="field"><label>How was it paid?</label><div class="chips" id="pc-how">' + METHODS.map(function (m, i) { return '<button type="button" class="chip' + (i === 0 ? " on" : "") + '" data-m="' + e(m) + '">' + e(m) + "</button>"; }).join("") + "</div></div>" +
        A.field("pamt", "Amount paid (KD)", "number", c.total, 'inputmode="decimal" step="0.001"') : "") +
      A.field("rem", a === "return" || a === "reject" ? "Reason (required)" : "Note (optional)", "text", "", 'autocomplete="off"') +
      '<div id="pc-am" class="banner bad" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn ' + (a === "reject" ? "bad" : "primary") + '" id="pc-ok">' + T[2] + "</button></div>", function (box, close) {
      var how = METHODS[0];
      box.querySelectorAll("#pc-how [data-m]").forEach(function (b) { b.addEventListener("click", function () { box.querySelectorAll("#pc-how .chip").forEach(function (x) { x.classList.remove("on"); }); b.classList.add("on"); how = b.getAttribute("data-m"); }); });
      box.querySelector("#pc-ok").addEventListener("click", function () {
        var rem = (box.querySelector("[name=rem]").value || "").trim(), msg = box.querySelector("#pc-am"), nm = me().name || "", now = Date.now(), u = { updatedAt: now };
        if ((a === "return" || a === "reject") && !rem) { msg.hidden = false; msg.textContent = "Type the reason."; return; }
        if (a === "verify") Object.assign(u, { status: "verified", verifiedBy: nm, verifiedByUid: me().uid, verifiedAt: now });
        if (a === "approve") Object.assign(u, { status: "approved", approvedBy: nm, approvedByUid: me().uid, approvedAt: now });
        if (a === "pay") {
          var pa = r3(box.querySelector("[name=pamt]").value);
          if (!(pa > 0)) { msg.hidden = false; msg.textContent = "Type the amount paid."; return; }
          Object.assign(u, { status: "paid", paidAt: now, paidAmount: pa, paidMethod: how, paidBy: nm, paidByUid: me().uid });
          if (!c.approvedAt) Object.assign(u, { approvedBy: nm, approvedByUid: me().uid, approvedAt: now });
        }
        if (a === "return" || a === "reject") u.status = a === "return" ? "returned" : "rejected";
        if (rem) u.remarks = rem;
        u.history = FV().arrayUnion(hist(({ verify: "Bills checked", approve: "Approved", pay: "Paid " + kd3(u.paidAmount) + " KD · " + how, "return": "Returned", reject: "Rejected" })[a] + (rem ? " – " + rem : "")));
        var bt = this; bt.disabled = true;
        var b = db().batch();
        b.update(db().collection("pcclaims").doc(c.id), u);
        if (a === "return" || a === "reject") (c.billIds || []).forEach(function (id) { if (P.bills.some(function (x) { return x.id === id; })) b.update(db().collection("pcbills").doc(id), { claimId: "", claimNo: "" }); });
        b.commit().then(function () {
          var to = { verify: mainTo(), approve: [c.custUid].concat(au().pay), pay: [c.custUid], "return": [c.custUid], reject: [c.custUid] }[a].filter(function (v) { return v && v !== me().uid; });
          var tt = { verify: "👀 Petty cash " + c.no + " checked – please confirm", approve: "✔ Petty cash " + c.no + " approved – to pay", pay: "💵 Petty cash " + c.no + " paid – confirm and sign", "return": "↩ Petty cash " + c.no + " returned", reject: "❌ Petty cash " + c.no + " rejected" }[a];
          A.ping(to, { title: tt, body: c.whName + " · " + kd3(c.total) + " KD · by " + nm + (rem ? " – " + rem : ""), href: "#/pc/c/" + c.id, prio: a === "pay" ? "high" : "" });
          A.toast(T[2] + " ✓"); close();
        }).catch(function (er) { bt.disabled = false; msg.hidden = false; msg.textContent = errText(er); });
      });
    });
  }
  function rcvSheet(c) {
    A.sheet('<h2 style="margin:0 0 6px">✍ Confirm you received it</h2><p class="sub">' + e(c.no) + " · " + kd3(c.paidAmount || c.total) + " KD · " + e(c.paidMethod || "") + (c.paidBy ? " · from " + e(c.paidBy) : "") + "</p>" +
      '<div class="field"><label>Your signature</label><div class="sig" id="pc-sig"><canvas></canvas><div class="base"></div><div class="ph">Sign here with your finger</div></div><button type="button" class="link" id="pc-sc">Clear signature</button></div>' +
      '<label class="check"><input type="checkbox" id="pc-ag"><span>I received ' + kd3(c.paidAmount || c.total) + " KD to refill the " + e(c.whName) + " petty cash.</span></label>" +
      '<div id="pc-rm" class="banner bad" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" id="pc-rok">Confirm and sign</button></div>', function (box, close) {
      var pad = A.signaturePad(box.querySelector("#pc-sig"));
      box.querySelector("#pc-sc").addEventListener("click", function () { pad.clear(); });
      box.querySelector("#pc-rok").addEventListener("click", function () {
        var msg = box.querySelector("#pc-rm");
        if (pad.isEmpty()) { msg.hidden = false; msg.textContent = "Please sign."; return; }
        if (!box.querySelector("#pc-ag").checked) { msg.hidden = false; msg.textContent = "Tick that you received it."; return; }
        var bt = this; bt.disabled = true;
        db().collection("pcclaims").doc(c.id).update({ receivedAt: Date.now(), receivedSig: pad.toDataURL(), receivedName: me().name || "", updatedAt: Date.now(), history: FV().arrayUnion(hist("Received and signed")) }).then(function () {
          A.ping([c.paidByUid || "_managers"].filter(function (v) { return v !== me().uid; }), { title: "✍ Petty cash " + c.no + " received", body: (me().name || "") + " confirmed receiving " + kd3(c.paidAmount || c.total) + " KD", href: "#/pc/c/" + c.id });
          A.toast("Thank you – confirmed"); close();
        }).catch(function (er) { bt.disabled = false; msg.hidden = false; msg.textContent = errText(er); });
      });
    });
  }
  function pdf(c, share) {
    A.toast("Making the PDF…");
    var ids = [], cap = [];
    (c.lines || []).forEach(function (x, i) { (x.photoIds || []).forEach(function (id, k) { ids.push(id); cap.push("Bill " + (i + 1) + (x.photoIds.length > 1 ? " (" + (k + 1) + ")" : "") + ": " + (x.purpose || "") + " – " + kd3(x.amount) + " KD" + (x.vno ? " · voucher " + x.vno : "")); }); });
    Promise.all(ids.map(photo)).then(function (ph) {
      var doc = window.EZPdf.buildPettyCash(Object.assign({}, c, { lines: (c.lines || []).map(function (x) { return whText(x) ? Object.assign({}, x, { whLines: x.whSplit.length > 1 ? x.whSplit.map(function (w) { return w.name + " " + kd3(w.amount); }) : ["For " + x.whSplit[0].name] }) : x; }) }), A.C || {}, ph.map(function (d, i) { return { data: d, cap: cap[i] }; }).filter(function (p) { return p.data; }));
      var name = (c.no || "petty-cash") + "-" + (c.whName || "").replace(/\s+/g, "-") + ".pdf", blob = doc.output("blob");
      if (share) A.shareFile(blob, name, c.no + " petty cash"); else A.saveFile(blob, name);
    }).catch(function (er) { A.toast(er.message || "Couldn't make the PDF"); });
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-pc]");
    if (!el || !A) return;
    var a = el.getAttribute("data-pc"), wrap = el.closest("[data-c]"), cid = el.getAttribute("data-c") || (wrap && wrap.getAttribute("data-c"));
    if (a === "funds" && owner()) fundsSheet();
    else if (a === "add") { var f = fund(el.getAttribute("data-f")); if (f) billSheet(f); }
    else if (a === "edit") { var b = P.bills.filter(function (x) { return x.id === el.getAttribute("data-b"); })[0]; if (b && !b.claimId) billSheet(fund(b.fundId) || {}, b); }
    else if (a === "claim") { var f2 = fund(el.getAttribute("data-f")); if (f2) claimNow(f2); }
    else if (a === "ph") {
      if (el.getAttribute("data-b")) { var b2 = P.bills.filter(function (x) { return x.id === el.getAttribute("data-b"); })[0]; if (b2) photosSheet(b2.photoIds || [], b2.purpose || "Bill"); }
      else { var c0 = claim(el.getAttribute("data-cl")), ln = c0 && (c0.lines || [])[Number(el.getAttribute("data-i"))]; if (ln) photosSheet(ln.photoIds || [], ln.purpose || "Bill"); }
    } else if (a === "act") { var c1 = claim(cid); if (c1) actSheet(c1, el.getAttribute("data-a")); }
    else if (a === "rcv") { var c2 = claim(cid); if (c2) rcvSheet(c2); }
    else if (a === "pdf") { var c3 = claim(cid); if (c3) pdf(c3, el.getAttribute("data-share") === "1"); }
  });

  /** paid petty cash refills for the Expenses report ("YYYY-MM" or "YYYY") */
  function paidRows(period) {
    A = window.EZApp; if (!can()) return [];
    var out = [];
    // 8.9.192 one row per bill (type, who was paid); if another amount was paid back, the difference is its own row so the total is the money really paid
    P.claims.filter(function (c) { return c.status === "paid" && A.dateOf(c.paidAt).indexOf(period) === 0; }).forEach(function (c) {
      var sum = 0, base = { paidOn: A.dateOf(c.paidAt), kind: "Petty cash", plate: "", place: c.whName || "", method: "Petty cash" + (c.paidMethod ? " (paid back: " + c.paidMethod + ")" : ""), approvedBy: c.approvedBy || "", paidBy: c.paidBy || "",
        confirmed: c.receivedAt ? "Yes" : "No", wh: c.fundId || "", status: "paid", paid: true };
      (c.lines || []).forEach(function (x, i) {
        var t = typeName(x.account), known = TYPES.concat(MORE).indexOf(t) >= 0, sp = x.whSplit && x.whSplit.length ? x.whSplit : [{ wh: c.fundId || "", amount: x.amount }]; sum = r3(sum + num(x.amount));
        sp.forEach(function (s, k) { out.push(Object.assign({}, base, { ref: c.no + "-" + (i + 1) + (sp.length > 1 ? " (" + (k + 1) + "/" + sp.length + ")" : ""), wh: s.wh, date: x.date || c.to || base.paidOn, category: known ? t : "Petty cash: other", who: x.payee || c.custName || "", staff: x.forName || "",
          desc: [x.forName ? "for " + x.forName : "", x.purpose, known ? "" : x.account, x.vno ? "voucher " + x.vno : "", "cash held by " + (c.custName || "")].filter(Boolean).join(" · "), receipts: (x.photoIds || []).length, amount: r3(s.amount) })); });
      });
      var diff = r3(num(c.paidAmount || c.total) - sum);
      if (Math.abs(diff) >= 0.001) out.push(Object.assign({}, base, { ref: c.no + "-diff", date: c.to || base.paidOn, category: "Petty cash: other", who: c.custName || "", desc: "Paid back " + kd3(c.paidAmount || c.total) + " KD, bills " + kd3(sum) + " KD", receipts: 1, amount: diff }));
    });
    return out;
  }
  /** 8.9.192 payments marked "Petty cash" on a labour job / company bill with no petty cash bill of the same amount → they would be missing in the audit */
  function missing(list) {
    var pool = P.bills.map(function (b) { return r3(b.amount); });
    return list.filter(function (x) { var k = pool.indexOf(r3(x.amount)); if (k < 0) return true; pool.splice(k, 1); return false; });
  }
  /** 8.9.104 Expenses form "Paid from: petty cash" – saves the expense as a bill of my fund. photos = data URLs */
  function addBill(fid, v, photos) {
    var f = fund(fid);
    if (!f || !canAdd(f)) return Promise.reject(new Error("You don't hold this petty cash."));
    var ids = [];
    return Promise.all((photos || []).slice(0, MAXPH).map(function (d) { var r = db().collection("pcphotos").doc(); ids.push(r.id); return r.set({ data: d, ownerUid: me().uid, createdAt: Date.now() }).then(function () { PH[r.id] = d; }); }))
      .then(function () {
        return db().collection("pcbills").add({ date: v.date, vno: v.vno || "", payee: v.payee || "", purpose: v.purpose || "", account: v.account || "", amount: r3(v.amount), whSplit: normSplit(v.whSplit, f.id), photoIds: ids, updatedAt: Date.now(),
          fundId: f.id, whName: f.whName || whName(f.wh), custUid: f.custUid, apprUid: f.approverUid || "", byUid: me().uid, byName: me().name || "", at: Date.now(), claimId: "", claimNo: "", from: "expense", forUid: v.forUid || "", forName: v.forName || "", incId: v.incId || "" }); // 8.9.230 incId = medical cost of an incident report
      });
  }
  /** 8.9.230 the medical costs of an incident report that petty cash paid */
  function byInc(iid) { A = A || window.EZApp; can(); // starts loading the bills
    return P.bills.filter(function (b) { return b.incId === iid; }).map(function (b) { var c = b.claimId ? claim(b.claimId) : null; return { id: b.id, date: b.date, amount: num(b.amount), payTo: b.payee, fundId: b.fundId, whName: b.whName || "", state: !b.claimId ? "not claimed yet" : c ? c.no + " " + (c.status === "paid" ? "paid" : "waiting") : "claimed" }; });
  }
  window.EZPetty = { byInc: byInc, can: function () { return can(); }, myFunds: function () { A = A || window.EZApp; return A && live() ? myFunds() : []; }, addBill: addBill, addFunds: function () { A = A || window.EZApp; return A && live() ? P.funds.filter(canAdd).map(function (f) { return Object.assign({ bal: balance(f) }, f); }) : []; }, card: card, types: function () { return TYPES.slice(); }, typeOpts: typeOpts, typeExtra: typeExtra, typeShow: typeShow, forOf: forOf, names: names, missing: missing, all: function () { A = window.EZApp; return !!(A && live() && seeAll() && loaded()); }, paidRows: paidRows, todo: function () { A = window.EZApp; return can() ? todo().length : 0; } };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { pc: function (parts) { A = window.EZApp; watchData(); if (parts[1] === "f" && parts[2]) return viewFund(parts[2]); if (parts[1] === "c" && parts[2]) return viewClaim(parts[2]); return view(); } },
    menu: function () { return []; }, // opened from the Expenses page
    banners: function () {
      A = window.EZApp; if (!can()) return "";
      var mine = P.claims.filter(function (c) { return c.custUid === me().uid && c.status === "paid" && !c.receivedAt; })[0];
      if (mine) return '<a class="card banner warn" href="#/pc/c/' + e(mine.id) + '">💵 Petty cash ' + e(mine.no) + " paid · " + kd3(mine.paidAmount || mine.total) + " KD – <b>Confirm and sign →</b></a>";
      var t = todo().filter(function (c) { return c.custUid !== me().uid; });
      return t.length ? '<a class="card banner" href="#/pc">💵 Petty cash: ' + t.length + " claim" + (t.length === 1 ? "" : "s") + " waiting for you →</a>" : "";
    },
    notify: function () {
      A = window.EZApp; if (!can()) return { todo: [] };
      var t = todo();
      return { todo: t.length ? [{ n: t.length, text: "petty cash claim" + (t.length > 1 ? "s" : "") + " to " + (t.some(function (c) { return myStep(c) === "receive"; }) && t.length === 1 ? "confirm and sign" : "check / pay"), href: t.length === 1 ? "#/pc/c/" + t[0].id : "#/pc" }] : [] };
    },
    subscribe: function (st, add) { A = window.EZApp; start(); add(function () { unsubAll(); (P.dataUnsub || []).forEach(function (f) { try { f(); } catch (x) {} }); P.dataUnsub = []; P.mode = ""; }); },
    holdRefresh: function () { return false; }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
