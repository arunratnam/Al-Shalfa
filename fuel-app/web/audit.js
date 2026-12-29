/*
 * 8.9.118 Company expenses & audit (owner: "from Jan we need to build a complete audit – every single expense covered, warehouse wise").
 * More → Expenses → "Company expenses" (#/au; 8.9.190: no More tile of its own, the audit report is also a tab on Expenses). Who: the main EZ Management account and the people he lists on the 🔒 Access tab
 * (auditcfg/main.uids); managers / admins see and check the non-private ones (salaries and staff costs stay private).
 * 8.9.119 (owner): supervisors add bills (non-private, see only their own) → manager checks & approves → EZ Management approves →
 * the accountant (Muhasiba) pays and settles: only people on Access ticked "💵 Pays and settles" (auditcfg/main.pay) and the main owner.
 *   auditcfg/main   {uids [], pay [], names {uid: name}, locks {ym: {at, by, byUid, total, paid, n, byWh {name: KD}}}, log [{at, by, text}]}
 *   coexp/{id}      CE-YYYY-NNNN {cat, catName, sub, wh, whName, date (paid / bill date), ym (the month it is for), staffUid, staffName,
 *                    payee, invNo, amount, sal {basic, allow, ot, ded}, desc, photoIds [], priv, status submitted → checked (manager, never own)
 *                    → approved (main EZ Management) → paid (method, ref) | returned | rejected, byUid, byName, at, updatedAt,
 *                    checked/approved/paid By / ByUid / At, note, history [{at, by, byUid, act, note, ch [[field, old, new]]}]}
 *                    – private ones (salary, staff costs) skip the manager step (start as checked)
 *   coexpphotos/{id} {data, ownerUid, createdAt, priv} – bill / salary sheet photos (1–6 required)
 * Rules: auditOk() = main owner or listed; a closed month (auditcfg/main.locks[ym]) refuses every add / change; history only grows; no delete.
 * The audit report = everything paid in a month / year, warehouse wise: staff expenses, petty cash, fuel claims, vehicle maintenance,
 * facility maintenance, accommodation rent, generator diesel + services, agent commission and these company expenses.
 */
(function () {
  "use strict";
  var A = null;
  var U = { ok: false, cfg: null, list: [], loaded: false, mode: "", unsub: [], cfgOff: null, retry: null, started: false, mainUid: "",
    tab: "todo", lm: "", rep: "", wh: "all", ph: [], keep: [], phC: {}, src: {}, err: "" };
  var CATS = [
    ["salary", "💼 Salary", true],
    ["staff", "🪪 Staff costs – visa, residency, medical, ticket, end of service", true],
    ["elec", "💡 Electricity / water"],
    ["water", "🚰 Water (tanker, drinking water)"],
    ["diesel", "⛽ Diesel / fuel (forklift, machines)"],
    ["garbage", "🗑️ Garbage / waste removal"],
    ["net", "🌐 Internet"],
    ["mobile", "📱 Mobile bill"],
    ["phone", "📞 Phone / internet", false, true], // 8.9.191 only older entries; new ones use Internet or Mobile bill
    ["pantry", "☕ Pantry: tea, coffee, sugar"],
    ["taxi", "🚕 Taxi / transport"],
    ["truck", "🚚 Truck / lorry hire, delivery"],
    ["supplier", "🏭 Supplier bill (pallets, materials, repairs …)"],
    ["hire", "🏗️ Container / forklift / crane hire"],
    ["food", "🍽️ Food for overtime staff"],
    ["clean", "🧹 Cleaning / security"],
    ["gov", "🏛️ Insurance / government fees"],
    ["pack", "📦 Packing materials (stretch film, labels, boxes)"],
    ["office", "🖨️ Office supplies (stationery, printing)"],
    ["equip", "🖥️ Equipment / computers / furniture"],
    ["soft", "💻 Software / subscriptions"],
    ["uniform", "🦺 Uniforms / safety items"],
    ["pest", "🧯 Pest control / fire safety"],
    ["fine", "🚦 Traffic fines"],
    ["park", "🅿️ Tolls / parking"],
    ["customs", "🛃 Customs / port charges"],
    ["comp", "🤝 Customer compensation (damaged goods)"],
    ["legal", "⚖️ Lawyer / auditor / consultant"],
    ["bank", "🏦 Bank charges"],
    ["ads", "📣 Marketing / advertising"],
    ["whrent", "🏢 Warehouse / office rent (not staff accommodation)"],
    ["other", "✏️ Other"]
  ];
  var FOR_STAFF = ["mobile", "net", "diesel", "taxi", "uniform", "fine", "equip"]; // 8.9.191 bills that can be for one staff member
  var STAFF_SUB = ["Visa", "Residency", "Medical / insurance", "Air ticket", "End of service", "Other"];
  var METHODS = ["Bank transfer", "Cash", "Cheque", "WAMD", "Link", "Petty cash"];
  var ST = { submitted: ["⏳ Waiting for manager check", "warn"], checked: ["👀 Checked – waiting for EZ Management", "warn"], approved: ["✔ Approved – to pay", "good"],
    paid: ["✅ Paid", "good"], returned: ["↩ Returned", "bad"], rejected: ["❌ Rejected", "bad"] };
  var MAXPH = 6;

  function e(s) { return A.esc(s); }
  function num(x) { return Number(x) || 0; }
  function r3(x) { return Math.round(num(x) * 1000) / 1000; }
  function kd3(x) { var v = r3(x); return (v < 0 ? "−" : "") + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function db() { return A.S.db(); }
  function me() { return A.st.user || {}; }
  function FV() { return firebase.firestore.FieldValue; }
  function ymNow() { return A.today().slice(0, 7); }
  function live() { var u = me(); return !!(u.uid && !u.pending && u.active !== false); }
  function isMain() { return !!(A && A.isMainOwner && A.isMainOwner()); }
  function mgr() { return !!(A && A.canApprove && A.canApprove()); }
  function aOk() { return isMain() || U.ok; }
  function sup() { return !!(A && A.isOffice && A.isOffice()); } // supervisors and above add bills
  function payUids() { return (U.cfg && U.cfg.pay) || []; }
  function payer() { return isMain() || (U.ok && payUids().indexOf(me().uid) >= 0); } // the accountants EZ Management ticks
  function can() {
    A = A || window.EZApp;
    if (!A || !live()) return false;
    if (isMain() && !U.ok) { U.ok = true; watchData(); } // EZ Management's details may arrive after the start
    return aOk() || mgr() || sup();
  }
  function errText(er) { var m = (er && er.message) || String(er || ""); return /permission/i.test(m) ? "Not allowed – the month may be closed, or the new Firebase rules are not published yet (tell EZ Management)." : m; }
  function back(h, l) { return '<a class="link back-link" href="' + h + '">← ' + l + "</a>"; }
  function cat(k) { return CATS.filter(function (c) { return c[0] === k; })[0] || CATS[CATS.length - 1]; }
  function catShort(k) { return cat(k)[1].replace(/^\S+\s/, "").replace(/ – .*/, "").replace(/ \(.*/, ""); }
  function isPriv(k) { return !!cat(k)[2]; }
  function places() {
    return (window.EZVeh && window.EZVeh.whOpts ? window.EZVeh.whOpts() : ((A.tcfg().warehouses || []).map(function (w) { return [w.id, w.name]; })
      .concat([["office", "Office / general"], ["accom", "Staff accommodation"], ["veh", "Vehicles"]])));
  }
  function normWh(id) { return id === "other" ? "office" : id || ""; }
  function plName(id) { id = normWh(id); if (!id) return "No warehouse given"; if (id === "multi") return "Several warehouses (one total)"; var p = places().filter(function (x) { return x[0] === id; })[0]; return p ? p[1] : id; }
  /* 8.9.194 one bill for several warehouses: whSplit [{wh, name, amount}] (2 or more, adds up to the amount; wh is then "multi"). Every amount is typed, nothing is shared equally. */
  function splitOf(x) { return x.whSplit && x.whSplit.length ? x.whSplit : [{ wh: normWh(x.wh), name: plName(x.wh), amount: num(x.amount) }]; }
  function whTxt(x) { return x.whSplit && x.whSplit.length > 1 ? x.whSplit.map(function (s) { return s.name + " " + kd3(s.amount); }).join(" + ") : plName(x.whSplit && x.whSplit.length ? x.whSplit[0].wh : x.wh); }
  function shareFor(x, w) { return w === "all" ? num(x.amount) : splitOf(x).reduce(function (t, s) { return t + (normWh(s.wh) === w ? num(s.amount) : 0); }, 0); }
  /** the picker: tap one or more places; with 2 or more each gets its own amount box. Works with the [name=amount] box of the same form. */
  function spHtml(x) {
    var ids = x.whSplit && x.whSplit.length ? x.whSplit.map(function (s) { return s.wh; }) : x.wh ? [normWh(x.wh)] : [], old = {};
    (x.whSplit || []).forEach(function (s) { old[s.wh] = s.amount; });
    return '<div class="field wsp" data-old="' + e(JSON.stringify(old)) + '"><label>🏢 For which warehouse? (tap one or more)</label><input type="hidden" name="wh" value="' + e(ids.join("|")) + '"><div class="chips wsp-c">' +
      places().map(function (p) { return '<button type="button" class="chip' + (ids.indexOf(p[0]) >= 0 ? " on" : "") + '" data-wsp="' + e(p[0]) + '">' + e(p[1]) + "</button>"; }).join("") + '</div><div class="wsp-b" hidden></div></div>';
  }
  function spDraw(f) {
    var w = f.querySelector(".wsp"); if (!w) return;
    var ids = w.querySelector("[name=wh]").value.split("|").filter(Boolean), b = w.querySelector(".wsp-b");
    if (!w.__v) { w.__v = JSON.parse(w.getAttribute("data-old") || "{}"); var a0 = f.querySelector("[name=amount]"); if (a0 && a0.value) a0.setAttribute("data-own", "1"); }
    w.querySelectorAll("[data-wsp]").forEach(function (c) { c.classList.toggle("on", ids.indexOf(c.getAttribute("data-wsp")) >= 0); });
    b.hidden = ids.length < 2;
    b.innerHTML = ids.length < 2 ? "" : '<label><b>How much for each? (KD)</b></label><div class="grid2">' + ids.map(function (i) {
      return '<div class="field"><label>' + e(plName(i)) + '</label><input type="number" min="0" step="0.001" inputmode="decimal" data-wsa="' + e(i) + '" value="' + e(w.__v[i] || "") + '"></div>'; }).join("") + '</div><div class="wsp-m"></div>';
    spSum(f);
  }
  function spSum(f) {
    var w = f.querySelector(".wsp"), a = f.querySelector("[name=amount]"), m = w && w.querySelector(".wsp-m"); if (!m || !a) return;
    var sum = 0; w.querySelectorAll("[data-wsa]").forEach(function (i) { w.__v[i.getAttribute("data-wsa")] = i.value; sum = r3(sum + num(i.value)); });
    if (!a.getAttribute("data-own")) { var nv = sum ? String(sum) : ""; if (a.value !== nv) { a.value = nv; w.__self = true; a.dispatchEvent(new Event("input", { bubbles: true })); w.__self = false; } }
    var d = r3(num(a.value) - sum), own = !!a.getAttribute("data-own");
    m.className = "wsp-m " + (sum && !d ? "ok" : "no");
    m.textContent = !sum ? "Type the amount for each warehouse." : !d ? "✓ Total " + kd3(sum) + " KD" : d > 0 ? "Total " + kd3(a.value) + " KD – still " + kd3(d) + " KD to give" : "⚠ " + kd3(-d) + " KD more than the total " + kd3(a.value) + " KD";
    m.setAttribute("data-own", own ? "1" : "");
  }
  function spPick(b) {
    var w = b.closest(".wsp"), f = b.closest("form"), h = w.querySelector("[name=wh]"), id = b.getAttribute("data-wsp"), ids = h.value.split("|").filter(Boolean), k = ids.indexOf(id);
    if (w.getAttribute("data-one")) ids = [id]; else if (k >= 0) ids.splice(k, 1); else ids.push(id);
    h.value = ids.join("|"); spDraw(f);
    h.dispatchEvent(new Event("change", { bubbles: true }));
  }
  /** what was chosen: {wh, whName, whSplit} or {err} */
  function spRead(f, total) {
    var w = f.querySelector(".wsp"), ids = w.querySelector("[name=wh]").value.split("|").filter(Boolean);
    if (!ids.length) return { none: true, wh: "", whName: "", whSplit: [] };
    if (ids.length === 1) return { wh: ids[0], whName: plName(ids[0]), whSplit: [] };
    var sp = ids.map(function (i) { return { wh: i, name: plName(i), amount: r3(w.querySelector('[data-wsa="' + i + '"]').value) }; });
    var zero = sp.filter(function (s) { return !(s.amount > 0); }), sum = r3(sp.reduce(function (t, s) { return t + s.amount; }, 0));
    var out = { wh: "multi", whName: sp.map(function (s) { return s.name; }).join(" + "), whSplit: sp };
    if (zero.length) out.err = "Type how much for " + zero.map(function (s) { return s.name; }).join(", ") + " – or tap it again to take it off.";
    else if (sum !== r3(total)) out.err = "The warehouses come to " + kd3(sum) + " KD but the total is " + kd3(total) + " KD. They must be the same.";
    return out;
  }
  function locks() { return (U.cfg && U.cfg.locks) || {}; }
  function lockOf(ym) { return locks()[ym] || null; }
  function item(id) { return U.list.filter(function (x) { return x.id === id; })[0] || null; }
  function stChip(x) { var s = x.status === "submitted" && emOf(x) ? ["⏳ Waiting for EZ Management", "warn"] : ST[x.status] || [x.status, ""]; return '<span class="status ' + s[1] + '">' + e(s[0]) + "</span>"; }
  function monName(ym) { return ym && ym.length === 7 ? new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : ym || ""; }
  function hist(act, note, ch) { var h = { at: Date.now(), by: me().name || "", byUid: me().uid || "", act: act }; if (note) h.note = note; if (ch && ch.length) h.ch = ch.map(function (c) { return { f: c[0], a: c[1], b: c[2] }; }); return h; } // 8.9.191 Firestore refuses a list inside a list
  function chOf(r) { return (r.ch || []).map(function (c) { return Array.isArray(c) ? c : [c.f, c.a, c.b]; }); }
  function staffList() {
    return (A.st.users || []).filter(function (u) { return u.uid && !u.pending && u.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
  }
  function userName(uid) { var u = (A.st.users || []).filter(function (x) { return x.uid === uid; })[0]; return u ? u.name || "" : ""; }

  /* ---------- who does what ---------- */
  /* 8.9.213 (owner): entries of EZ Management (em: true) need no manager check. The second EZ Management account's go straight to the main
     one for approval; the main account's own are approved at once (selfOk) and go straight to the accountant. */
  function isEm() { return isMain() || (A.ownerUids ? A.ownerUids() : []).indexOf(me().uid) >= 0; }
  function emOf(x) { return !!x && (x.em === true || (isMain() && (A.ownerUids ? A.ownerUids() : []).indexOf(x.byUid) >= 0)); }
  function okFields(history) { var u = me(), t = Date.now(); return { status: "approved", note: "", approvedBy: u.name || "", approvedByUid: u.uid, approvedAt: t, updatedAt: t, history: (history || []).concat([hist("approved", "EZ Management’s own entry – no approval needed")]) }; }
  /** true when it could be approved at once; false = it stays waiting and the Approve button is there */
  function selfOk(id, data) { return db().collection("coexp").doc(id).update(okFields(data.history)).then(function () { return true; }).catch(function () { return false; }); }
  function payTo() { return payUids().filter(function (v) { return v !== me().uid; }); }
  function myStep(x) {
    var mine = x.byUid === me().uid;
    if (x.status === "returned" && mine) return "fix";
    if (x.status === "submitted" && !x.priv && !emOf(x) && mgr() && !isMain() && !mine) return "check";
    if ((x.status === "checked" || (x.status === "submitted" && emOf(x))) && isMain()) return "approve";
    if (x.status === "approved" && payer()) return "pay";
    return "";
  }
  function todo() { return U.list.filter(function (x) { return !!myStep(x); }); }
  function canEdit(x) {
    if (lockOf(x.ym)) return false;
    if (isMain()) return x.status !== "paid" && x.status !== "rejected";
    return x.byUid === me().uid && (x.status === "submitted" || x.status === "returned" || (x.priv && x.status === "checked"));
  }

  /* ---------- data ---------- */
  function unsubAll() { U.unsub.forEach(function (f) { try { f(); } catch (x) {} }); U.unsub = []; }
  function watchData() {
    var mode = aOk() ? "all" : mgr() ? "mgr" : sup() ? "sup" : "";
    if (mode === U.mode) return;
    unsubAll(); U.mode = mode; U.loaded = false; U.list = []; U.err = "";
    if (!mode) return;
    var q = mode === "all" ? db().collection("coexp") : mode === "mgr" ? db().collection("coexp").where("priv", "==", false)
      : db().collection("coexp").where("priv", "==", false).where("byUid", "==", me().uid);
    U.unsub.push(q.onSnapshot(function (s) {
      U.list = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
      U.loaded = true; A.refresh();
    }, function (er) { U.loaded = true; U.err = errText(er); A.refresh(); }));
  }
  function watchCfg() {
    if (U.cfgOff) return;
    U.cfgOff = db().collection("auditcfg").doc("main").onSnapshot(function (s) {
      U.cfg = s.exists ? s.data() : { uids: [], locks: {} };
      U.ok = isMain() || (U.cfg.uids || []).indexOf(me().uid) >= 0;
      watchData(); A.refresh();
    }, function () {
      // not on the list (managers): only the non-private ones; look again every 2 minutes in case EZ Management adds this person
      U.cfgOff = null; U.cfg = null; U.ok = false; watchData();
      clearTimeout(U.retry); U.retry = setTimeout(watchCfg, 120000);
    });
  }
  function start() {
    A = window.EZApp;
    if (U.started || !live()) return;
    U.started = true;
    db().collection("settings").doc("appcfg").get().then(function (s) { U.mainUid = (s.exists && s.data().mtOwner) || ""; }).catch(function () {});
    watchCfg(); watchData();
  }
  function stop() {
    unsubAll(); if (U.cfgOff) { try { U.cfgOff(); } catch (x) {} } U.cfgOff = null; clearTimeout(U.retry);
    U.started = false; U.ok = false; U.cfg = null; U.mode = ""; U.list = []; U.loaded = false; U.src = {}; U.phC = {};
  }
  function photo(id) {
    if (U.phC[id]) return Promise.resolve(U.phC[id]);
    return db().collection("coexpphotos").doc(id).get().then(function (s) { var d = s.exists ? s.data().data : ""; U.phC[id] = d; return d; }).catch(function () { return ""; });
  }
  function mainTo() { var m = U.mainUid || ((A.ownerUids && A.ownerUids()[0]) || ""); return m && m !== me().uid ? [m] : []; }
  function pingTo(to, title, body, id, high) { if (A.ping && to.length) A.ping(to, { title: title, body: body, href: id ? "#/au/x/" + id : "#/au", prio: high ? "high" : "" }); }

  /* ---------- views ---------- */
  function hero() {
    var t = todo().length, ym = ymNow(), mon = U.list.filter(function (x) { return x.ym === ym && x.status !== "rejected"; });
    var paid = mon.filter(function (x) { return x.status === "paid"; }), wait = U.list.filter(function (x) { return ["submitted", "checked", "approved"].indexOf(x.status) >= 0; });
    return '<div class="au-hero"><div class="au-h1"><span>🏢 Company expenses</span><em>' + (aOk() ? "🔒 EZ Management + people allowed" : mgr() ? "Manager check & approval" : "Your bills") + "</em></div>" +
      '<div class="au-k"><div><small>For you</small><b>' + t + "</b></div><div><small>" + e(monName(ym)) + " paid</small><b>" + kd3(A.sum(paid, function (x) { return num(x.amount); })) + "</b></div>" +
      "<div><small>Waiting</small><b>" + wait.length + "</b></div></div></div>";
  }
  /** 8.9.190: the entry card on the Expenses page */
  function card() {
    A = window.EZApp; if (!can()) return "";
    start(); U.newOpen = false;
    var t = todo().length, wait = U.list.filter(function (x) { return ["submitted", "checked", "approved"].indexOf(x.status) >= 0; }).length;
    return '<a class="card rn-exp" href="#/au"><span class="rn-exp-i">🏢</span><span class="rn-exp-t"><b>Company expenses</b><small>' + (!U.loaded ? "Loading…" : (aOk() ? "Salaries, bills, suppliers, crane hire" : "Bills, suppliers, crane hire") + (wait ? " · " + wait + " not paid yet" : "")) + "</small>" +
      (t ? "<em>📝 " + t + " to do</em>" : "") + '</span><span class="rn-exp-a">' + (aOk() ? "🔒 " : "") + "›</span></a>";
  }
  function tabsHtml() {
    var t = [["todo", "📥 To do" + (todo().length ? " (" + todo().length + ")" : "")], ["list", "📋 Expenses"]];
    if (aOk()) t.push(["rep", "📊 Audit report"]);
    if (isMain()) t.push(["acc", "🔒 Access"]);
    if (!t.some(function (x) { return x[0] === U.tab; })) U.tab = "todo";
    return '<div class="chips au-tabs">' + t.map(function (x) { return '<button class="chip' + (U.tab === x[0] ? " on" : "") + '" data-au="tab" data-v="' + x[0] + '">' + x[1] + "</button>"; }).join("") + "</div>";
  }
  function row(x) {
    var who = [x.staffName || x.payee, x.forName ? "for " + x.forName : ""].filter(Boolean).join(" · ");
    return '<a class="item" href="#/au/x/' + e(x.id) + '"><div class="main"><b>' + e(catShort(x.cat)) + (who ? " · " + e(who) : "") + (x.sub ? " · " + e(x.sub) : "") + "</b><span>" +
      e([x.no, A.fmtDate(x.date), whTxt(x), x.ym && x.ym !== (x.date || "").slice(0, 7) ? "for " + monName(x.ym) : ""].filter(Boolean).join(" · ")) + "</span></div>" +
      '<div class="side"><span class="amt">' + kd3(x.amount) + " KD</span>" + stChip(x) + "</div></a>";
  }
  function listHtml(l, empty) {
    l = l.slice().sort(function (a, b) { return (b.date || "").localeCompare(a.date || "") || (b.at || 0) - (a.at || 0); });
    return l.length ? '<div class="card flush list">' + l.map(row).join("") + "</div>" : '<div class="card empty"><b>' + (U.loaded ? empty : "Loading…") + "</b></div>";
  }
  function whChips() {
    return '<div class="chips au-wh"><button class="chip' + (U.wh === "all" ? " on" : "") + '" data-au="wh" data-v="all">All</button>' + places().map(function (p) {
      return '<button class="chip' + (U.wh === p[0] ? " on" : "") + '" data-au="wh" data-v="' + e(p[0]) + '">' + e(p[1]) + "</button>";
    }).join("") + "</div>";
  }
  function view() {
    if (!can()) return back("#/exp", "Expenses") + '<div class="card empty"><b>Only supervisors, managers, EZ Management and the people he allows</b></div>';
    var h = back("#/exp", "Expenses") + hero() + tabsHtml() +
      '<div class="row au-acts"><a class="btn small primary" href="#/au/new">+ New expense</a>' + (aOk() ? '<a class="btn small" href="#/au/sal/' + e(ymNow()) + '">💼 Salaries for a month</a>' : "") + "</div>";
    if (U.err) h += '<div class="banner bad">' + e(U.err) + "</div>";
    if (U.tab === "acc" && isMain()) return h + viewAccess();
    if (U.tab === "rep" && aOk()) return h + viewReport();
    if (U.tab === "list") {
      var ms = A.lastMonths(13);
      if (!U.lm || ms.indexOf(U.lm) < 0) U.lm = ms[0];
      var l = U.list.filter(function (x) { return x.ym === U.lm && (U.wh === "all" || splitOf(x).some(function (s) { return normWh(s.wh) === U.wh; })); });
      var lk = lockOf(U.lm);
      return h + '<div class="chips au-mon">' + ms.map(function (k) { return '<button class="chip' + (U.lm === k ? " on" : "") + '" data-au="lm" data-v="' + k + '">' + e(A.monthLabel(k)) + (lockOf(k) ? " 🔒" : "") + "</button>"; }).join("") + "</div>" + whChips() +
        (lk ? '<div class="banner">🔒 ' + e(monName(U.lm)) + " is closed – nothing can be added or changed." + "</div>" : "") +
        '<div class="kpis">' + A.kpi("Total", kd3(A.sum(l.filter(function (x) { return x.status !== "rejected"; }), function (x) { return shareFor(x, U.wh); })), "KD", A.plural(l.length, "entry").replace("entrys", "entries")) +
        A.kpi("Paid", kd3(A.sum(l.filter(function (x) { return x.status === "paid"; }), function (x) { return shareFor(x, U.wh); })), "KD", "") + "</div>" + listHtml(l, "No company expenses in " + monName(U.lm));
    }
    var t = todo(), mine = U.list.filter(function (x) { return x.byUid === me().uid && ["submitted", "checked", "approved"].indexOf(x.status) >= 0 && !myStep(x); });
    return h + '<div class="section-title"><h2>Waiting for you</h2></div>' + listHtml(t, "Nothing waiting for you ✓") +
      (mine.length ? '<div class="section-title"><h2>Sent by you – waiting for others</h2></div>' + listHtml(mine, "") : "");
  }

  function steps(x) {
    var s = [["Added", x.byName, x.at], [x.priv ? "Manager check (not needed – private)" : emOf(x) ? "Manager check (not needed – EZ Management)" : "Checked & approved by manager", x.checkedBy, x.checkedAt], ["Approved by EZ Management", x.approvedBy, x.approvedAt], ["Paid & settled by accountant", x.paidBy, x.paidAt]];
    return '<div class="card au-steps">' + s.map(function (r) {
      return '<div class="au-st' + (r[2] ? " on" : "") + '"><i>' + (r[2] ? "✓" : "○") + "</i><div><b>" + e(r[0]) + "</b><span>" + (r[2] ? e((r[1] || "") + " · " + new Date(r[2]).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })) : "—") + "</span></div></div>";
    }).join("") + "</div>";
  }
  function viewItem(id) {
    var x = item(id);
    if (!x) return back("#/au", "Company expenses") + '<div class="card empty"><b>' + (U.loaded ? "Not found (or not yours to see)" : "Loading…") + "</b></div>";
    var st = myStep(x), lk = lockOf(x.ym);
    var rows = [["No.", x.no], ["Status", null], ["Type", catShort(x.cat) + (x.sub ? " · " + x.sub : "")], ["Warehouse", x.whSplit && x.whSplit.length > 1 ? x.whSplit.map(function (s) { return s.name + "  " + kd3(s.amount) + " KD"; }).join("\n") : plName(x.wh)], ["For month", monName(x.ym)], ["Date", A.fmtDate(x.date)],
      [x.priv ? "Staff member" : "Paid to / supplier", x.staffName || x.payee || "—"], ["Bill / invoice no.", x.invNo || "—"]];
    if (x.incId) rows.push(["Pay to", x.payTo || "Paid by the company"], ["Incident report", x.incNo]);
    if (x.forName) rows.push(["For staff member", x.forName]);
    if (x.sal) rows.push(["Salary", "Basic " + kd3(x.sal.basic) + " + allowances " + kd3(x.sal.allow) + " + overtime " + kd3(x.sal.ot) + " − deductions " + kd3(x.sal.ded)]);
    rows.push(["Amount", kd3(x.amount) + " KD"]);
    if (x.status === "paid") rows.push(["Paid", (x.paidMethod || "") + (x.paidRef ? " · " + x.paidRef : "") + (x.paidOn ? " · " + A.fmtDate(x.paidOn) : "")]);
    if (x.desc) rows.push(["Details", x.desc]);
    if (x.note) rows.push(["Last note", x.note]);
    var h = back("#/au", "Company expenses") + '<div class="spread"><h1>' + e(x.no || "Expense") + "</h1>" + (canEdit(x) ? '<a class="btn small" href="#/au/edit/' + e(x.id) + '">✏️ Edit</a>' : "") + "</div>" +
      (lk ? '<div class="banner">🔒 ' + e(monName(x.ym)) + " is closed – kept as it is.</div>" : "") +
      '<div class="card au-det">' + rows.map(function (r) { return '<div class="au-r"><span>' + e(r[0]) + "</span><b>" + (r[1] === null ? stChip(x) : e(r[1])) + "</b></div>"; }).join("") + "</div>" +
      '<div class="section-title"><h2>📷 Bill / proof (' + (x.photoIds || []).length + ')</h2></div><div class="au-phs" data-au-ph="' + e(x.id) + '">' + (x.photoIds || []).map(function (p, i) { return '<img alt="Bill ' + (i + 1) + '" data-i="' + i + '">'; }).join("") + "</div>" +
      steps(x);
    if (!lk) {
      var b = [];
      if (st === "check") b.push('<button class="btn good" data-au="act" data-a="check" data-v="' + e(x.id) + '">✔ Checked &amp; approved – send to EZ Management</button>');
      if (st === "approve" || (isMain() && x.status === "submitted" && !st)) b.push((st ? "" : '<span class="sub">⏳ Waiting for a manager. You can also approve it yourself.</span>') + '<button class="btn good" data-au="act" data-a="approve" data-v="' + e(x.id) + '">✅ Approve</button>');
      if (st === "pay") b.push('<button class="btn good" data-au="act" data-a="pay" data-v="' + e(x.id) + '">💵 Paid &amp; settled</button>');
      if (x.status === "approved" && st !== "pay") b.push('<span class="sub">💵 Waiting for the accountant to pay and settle' + (payUids().length ? " (" + e(payUids().map(function (u) { return ((U.cfg.names || {})[u]) || userName(u); }).join(", ")) + ")" : "") + "</span>");
      if (st === "check" || st === "approve" || (isMain() && ["submitted", "approved"].indexOf(x.status) >= 0)) {
        b.push('<button class="btn" data-au="act" data-a="return" data-v="' + e(x.id) + '">↩ Return</button><button class="btn bad" data-au="act" data-a="reject" data-v="' + e(x.id) + '">❌ Reject</button>');
      }
      if (canFixAmt(x)) b.push('<button class="btn" data-au="fixamt" data-v="' + e(x.id) + '">✏️ Correct the amount</button>');
      if (st === "fix") b.push('<a class="btn primary" href="#/au/edit/' + e(x.id) + '">✏️ Fix and send again</a>');
      if (b.length) h += '<div class="btn-row au-btns">' + b.join("") + "</div>";
    }
    var hh = x.history || [];
    h += '<details class="card au-log" open><summary>🗂 Record of changes (' + hh.length + ")</summary>" + hh.slice().reverse().map(function (r) {
      return "<div><b>" + e(new Date(r.at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })) + "</b> · " + e(r.by || "") + " – " + e(r.act || "") + (r.note ? ": " + e(r.note) : "") +
        (chOf(r).length ? "<ul>" + chOf(r).map(function (c) { return "<li>" + e(c[0]) + ": <s>" + e(c[1] === "" ? "—" : c[1]) + "</s> → <b>" + e(c[2] === "" ? "—" : c[2]) + "</b></li>"; }).join("") + "</ul>" : "") + "</div>";
    }).join("") + "</details>";
    return h;
  }

  /* ---------- form ---------- */
  function sel(name, opts, v, extra) {
    return '<select id="f-' + name + '" name="' + name + '" data-nosearch ' + (extra || "") + '><option value="">Choose…</option>' + opts.map(function (o) { return '<option value="' + e(o[0]) + '"' + (o[0] === v ? " selected" : "") + ">" + e(o[1]) + "</option>"; }).join("") + "</select>";
  }
  function viewForm(id) {
    var x = id ? item(id) : null;
    if (id && !x) return back("#/au", "Company expenses") + '<div class="card empty"><b>' + (U.loaded ? "Not found" : "Loading…") + "</b></div>";
    if (x && !canEdit(x)) return back("#/au/x/" + e(id), x.no) + '<div class="card empty"><b>This expense can no longer be changed.</b></div>';
    var q = (location.hash.split("?")[1] || "");
    x = x || { cat: /cat=(\w+)/.test(q) ? RegExp.$1 : "", date: A.today(), ym: ymNow(), wh: "" };
    U.keep = (x.photoIds || []).slice();
    var cats = CATS.filter(function (c) { return (!c[3] || c[0] === x.cat) && (aOk() || !c[2]) && (!id || !!c[2] === !!x.priv); }).map(function (c) { return [c[0], c[1]]; });
    var staff = staffList().map(function (u) { return [u.uid, u.name || u.email || u.uid]; });
    var sal = x.sal || {};
    return back(id ? "#/au/x/" + e(id) : "#/au", id ? x.no : "Company expenses") + "<h1>" + (id ? "Edit expense" : "New company expense") + "</h1>" +
      (x.status === "returned" && x.note ? '<div class="banner warn">Returned: ' + e(x.note) + "</div>" : "") +
      '<form id="au-form" class="stack" novalidate' + (id ? ' data-id="' + e(id) + '"' : "") + '><div class="card stack">' +
      '<div class="field"><label for="f-cat">What is it for?</label>' + sel("cat", cats, x.cat, id && x.priv ? "disabled" : "").replace("data-nosearch", "data-ssbar") + "</div>" +
      spHtml(x) + (id ? "" : pcTick()) +
      '<div class="au-priv stack"' + (isPriv(x.cat) ? "" : " hidden") + '><div class="field"><label for="f-staffUid">Staff member</label>' + sel("staffUid", staff, x.staffUid || "") + "</div>" +
        '<div class="field au-sub"' + (x.cat === "staff" ? "" : " hidden") + '><label for="f-sub">Which cost?</label>' + sel("sub", STAFF_SUB.map(function (s) { return [s, s]; }), x.sub || "") + "</div>" +
        '<div class="au-sal grid2"' + (x.cat === "salary" ? "" : " hidden") + ">" + A.field("basic", "Basic salary (KD)", "number", sal.basic || "", 'inputmode="decimal" step="0.001" data-au-sal') +
        A.field("allow", "Allowances (KD)", "number", sal.allow || "", 'inputmode="decimal" step="0.001" data-au-sal') + A.field("ot", "Overtime (KD)", "number", sal.ot || "", 'inputmode="decimal" step="0.001" data-au-sal') +
        A.field("ded", "Deductions (KD)", "number", sal.ded || "", 'inputmode="decimal" step="0.001" data-au-sal') + "</div></div>" +
      '<div class="au-pub stack"' + (isPriv(x.cat) ? " hidden" : "") + ">" + A.field("payee", "Paid to (company / shop / person)", "text", x.payee || "", 'placeholder="e.g. Ministry of Electricity, Al Ghanim crane hire"') +
        '<div class="field au-for"' + (FOR_STAFF.indexOf(x.cat) >= 0 ? "" : " hidden") + '><label for="f-forUid">👤 For which staff member? (optional)</label>' + sel("forUid", x.forUid && !staff.some(function (o) { return o[0] === x.forUid; }) ? staff.concat([[x.forUid, x.forName || "Staff"]]) : staff, x.forUid || "").replace("Choose…", "Nobody – for the warehouse") + "</div>" +
        '<div class="banner warn au-dsl"' + (x.cat === "diesel" ? "" : " hidden") + '>⛽ Generator diesel, fuel bills and fuel cards are counted from their own pages. Don’t add them here – it would count twice.</div></div>' +
      '<div class="grid2">' + A.field("invNo", "Bill / invoice no. (optional)", "text", x.invNo || "", "") + A.field("amount", "Amount (KD)", "number", x.amount || "", 'inputmode="decimal" step="0.001" required' + (x.cat === "salary" ? " readonly" : "")) + "</div>" +
      '<div class="grid2">' + A.field("date", "Bill / payment date", "date", x.date || "", "required") + A.field("ym", "For which month", "month", x.ym || "", "required") + "</div>" +
      '<div class="field"><label for="f-desc">Details</label><textarea id="f-desc" name="desc" placeholder="e.g. Crane 3 hours to unload 2 containers, Shuaiba">' + e(x.desc || "") + "</textarea></div></div>" +
      '<div class="card stack"><label><b>📷 Bill / receipt photo (required, up to ' + MAXPH + ')</b></label><div class="au-phs" id="au-ph"></div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap"><label class="btn small">📷 Take photo<input type="file" accept="image/*" capture="environment" data-auph hidden></label><label class="btn small">🖼 Choose<input type="file" accept="image/*" multiple data-auph hidden></label></div></div>' +
      '<div id="au-msg" class="banner bad" hidden></div>' +
      '<div class="sticky-actions"><a class="btn" href="' + (id ? "#/au/x/" + e(id) : "#/au") + '">Cancel</a><button class="btn primary" type="submit">' + (id ? "Save" : isMain() ? "Save – send to accountant" : "Send for approval") + "</button></div></form>";
  }
  /* 8.9.194 tick "paid from petty cash" on a new company expense: it is saved as a petty cash bill of the chosen fund (counted once, from there) */
  function pcFunds() { return window.EZPetty && window.EZPetty.addFunds ? window.EZPetty.addFunds() : []; }
  function pcTick() {
    var fs = pcFunds(), mine = fs.filter(function (f) { return f.custUid === me().uid; });
    if (!fs.length) return "";
    var d = mine.length === 1 ? mine[0].id : fs.length === 1 ? fs[0].id : "";
    return '<div class="au-pc"><label class="check"><input type="checkbox" name="pc" value="1"><span>💵 Paid from petty cash</span></label><div class="au-pcb" hidden><div class="field"><label>Whose petty cash paid it?</label>' +
      sel("pcFund", fs.map(function (f) { return [f.id, (f.whName || f.id) + " · " + (f.custName || "") + " · " + kd3(f.bal) + " KD on hand"]; }), d, d ? 'data-own="1"' : "") + '</div><span class="hint">It is saved in this petty cash and claimed from there. No tick = it goes straight for approval.</span></div></div>';
  }
  function pcShow(f) {
    var t = f.querySelector("[name=pc]"), box = f.querySelector(".au-pc"); if (!t) return;
    var p = isPriv(f.querySelector("#f-cat").value); box.hidden = p; if (p) t.checked = false;
    var on = t.checked, s = f.querySelector("[name=pcFund]"), w = f.querySelector(".wsp [name=wh]").value.split("|")[0];
    f.querySelector(".au-pcb").hidden = !on; f.querySelector("[name=ym]").closest(".field").hidden = on;
    if (on && !s.getAttribute("data-own")) s.value = pcFunds().some(function (x) { return x.id === w; }) ? w : "";
    f.querySelector("button[type=submit]").textContent = on ? "Save in petty cash" : isMain() ? "Save – send to accountant" : "Send for approval";
  }
  function drawPh() {
    var box = document.getElementById("au-ph");
    if (!box) return;
    box.innerHTML = U.keep.map(function (id, i) { return '<span class="au-pht"><img data-k="' + i + '" alt=""><button type="button" data-au="phx" data-v="k' + i + '">×</button></span>'; }).join("") +
      U.ph.map(function (d, i) { return '<span class="au-pht"><img src="' + d + '" alt=""><button type="button" data-au="phx" data-v="n' + i + '">×</button></span>'; }).join("");
    U.keep.forEach(function (id, i) { photo(id).then(function (d) { var im = box.querySelector('img[data-k="' + i + '"]'); if (im && d) im.src = d; }); });
  }
  function fail(t) { var m = document.getElementById("au-msg"); if (m) { m.hidden = false; m.textContent = t; m.scrollIntoView({ block: "center" }); } }
  function salCalc(f) {
    var g = function (n) { return num(f.querySelector("#f-" + n).value); };
    var net = r3(g("basic") + g("allow") + g("ot") - g("ded"));
    f.querySelector("#f-amount").value = net > 0 ? net.toFixed(3) : "";
  }
  function formChange(f) {
    var c = f.querySelector("#f-cat").value, p = isPriv(c);
    f.querySelector(".au-priv").hidden = !p; f.querySelector(".au-pub").hidden = p;
    f.querySelector(".au-sub").hidden = c !== "staff"; f.querySelector(".au-sal").hidden = c !== "salary";
    f.querySelector("#f-amount").readOnly = c === "salary";
    f.querySelector(".au-for").hidden = FOR_STAFF.indexOf(c) < 0; f.querySelector(".au-dsl").hidden = c !== "diesel";
    var w = f.querySelector(".wsp"), h = w.querySelector("[name=wh]"); w[p ? "setAttribute" : "removeAttribute"]("data-one", "1"); if (p && h.value.indexOf("|") > 0) { h.value = h.value.split("|")[0]; }
    spDraw(f); pcShow(f);
    if (c === "salary") salCalc(f);
  }
  function uploadPh(priv) {
    var ids = [];
    return U.ph.reduce(function (pr, d) {
      return pr.then(function () { var r = db().collection("coexpphotos").doc(); ids.push(r.id); U.phC[r.id] = d; return r.set({ data: d, ownerUid: me().uid, createdAt: Date.now(), priv: !!priv }); });
    }, Promise.resolve()).then(function () { return ids; });
  }
  function saveForm(f) {
    var id = f.getAttribute("data-id"), old = id ? item(id) : null, v = {};
    new FormData(f).forEach(function (val, k) { v[k] = String(val).trim(); });
    if (old && old.priv) v.cat = old.cat;
    var priv = isPriv(v.cat), bad = [];
    if (!v.cat) bad.push("what it is for");
    var pc = !old && !priv && v.pc === "1", sp = spRead(f, num(v.amount));
    if (sp.none) bad.push("the warehouse");
    if (pc && !v.pcFund) bad.push("whose petty cash paid it");
    if (priv && !v.staffUid) bad.push("the staff member");
    if (v.cat === "staff" && !v.sub) bad.push("which staff cost");
    if (!priv && !v.payee) bad.push("who it was paid to");
    if (!(num(v.amount) > 0)) bad.push("the amount");
    if (!v.date) bad.push("the date");
    if (!pc && !/^\d{4}-\d{2}$/.test(v.ym || "")) bad.push("the month it is for");
    if (!U.keep.length && !U.ph.length) bad.push("at least one bill / receipt photo");
    if (bad.length) return fail("Please add " + bad.join(", ") + ".");
    if (sp.err) return fail(sp.err);
    if (pc) return savePc(f, v, sp);
    if (lockOf(v.ym)) return fail(monName(v.ym) + " is closed – choose another month or ask EZ Management to reopen it.");
    var btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Saving…";
    var wn = sp.whName, sname = priv ? (staffList().filter(function (u) { return u.uid === v.staffUid; })[0] || {}).name || userName(v.staffUid) : "";
    var fu = FOR_STAFF.indexOf(v.cat) >= 0 ? v.forUid || "" : "", fn = fu ? (staffList().filter(function (u) { return u.uid === fu; })[0] || {}).name || userName(fu) || (old && old.forName) || "" : "";
    var data = { cat: v.cat, catName: catShort(v.cat), sub: v.cat === "staff" ? v.sub : "", wh: sp.wh, whName: wn, whSplit: sp.whSplit, date: v.date, ym: v.ym, staffUid: priv ? v.staffUid : "", staffName: sname,
      payee: priv ? "" : v.payee, forUid: fu, forName: fn, invNo: v.invNo || "", amount: r3(v.amount), desc: v.desc || "", priv: priv, updatedAt: Date.now() };
    if (v.cat === "salary") data.sal = { basic: r3(v.basic), allow: r3(v.allow), ot: r3(v.ot), ded: r3(v.ded) };
    uploadPh(priv).then(function (ids) {
      data.photoIds = U.keep.concat(ids);
      if (old) {
        var L = [["Type", catShort(old.cat), catShort(data.cat)], ["Warehouse", whTxt(old), whTxt(data)], ["Staff member", old.staffName || "", sname], ["Paid to", old.payee || "", data.payee], ["For staff member", old.forName || "", fn],
          ["Bill no.", old.invNo || "", data.invNo], ["Amount (KD)", kd3(old.amount), kd3(data.amount)], ["Date", old.date || "", data.date], ["Month", old.ym || "", data.ym], ["Details", old.desc || "", data.desc],
          ["Photos", String((old.photoIds || []).length), String(data.photoIds.length)], ["Cost", old.sub || "", data.sub]];
        var ch = L.filter(function (c) { return c[1] !== c[2]; });
        if (!ch.length) return id;
        var again = old.status === "returned";
        if (again) { data.status = priv ? "checked" : "submitted"; data.note = ""; }
        if (old.byUid === me().uid && isEm()) data.em = true;
        data.history = (old.history || []).concat([hist(again ? "fixed and sent again" : "changed", "", ch)]);
        return db().collection("coexp").doc(id).update(data).then(function () { return again ? sent(Object.assign({}, old, data, { id: id })) : id; });
      }
      var ref = db().collection("coexp").doc(), y = v.date.slice(0, 4);
      Object.assign(data, { status: priv ? "checked" : "submitted", byUid: me().uid, byName: me().name || "", at: Date.now(), history: [hist("added", "")] });
      if (isEm()) data.em = true;
      return A.S.nextNo("expcounters", "ce-" + y, "CE", y, ref, data).then(function () { return sent(Object.assign({}, data, { id: ref.id })); });
    }).then(function (xid) { U.ph = []; U.keep = []; A.toast(isMain() && !id ? "Saved – sent to the accountant" : "Saved"); location.hash = "#/au/x/" + xid; })
      .catch(function (er) { btn.disabled = false; btn.textContent = id ? "Save" : isMain() ? "Save – send to accountant" : "Send for approval"; fail(errText(er)); });
  }
  function savePc(f, v, sp) {
    if (v.date > A.today()) return fail("The date can't be in the future for petty cash.");
    if (U.ph.length > 4) return fail("Petty cash takes up to 4 photos – remove " + (U.ph.length - 4) + ".");
    var btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Saving…";
    var fu = FOR_STAFF.indexOf(v.cat) >= 0 ? v.forUid || "" : "", s = sp.whSplit.length ? sp.whSplit : [{ wh: sp.wh, name: sp.whName, amount: r3(v.amount) }];
    window.EZPetty.addBill(v.pcFund, { date: v.date, vno: v.invNo || "", payee: v.payee, purpose: v.desc || catShort(v.cat), account: v.cat === "water" ? "Water / drinks" : catShort(v.cat), amount: r3(v.amount), whSplit: s,
      forUid: fu, forName: fu ? (staffList().filter(function (u) { return u.uid === fu; })[0] || {}).name || userName(fu) : "" }, U.ph.slice())
      .then(function () { U.ph = []; U.keep = []; A.toast("🧾 Saved in petty cash"); location.hash = "#/pc/f/" + v.pcFund; })
      .catch(function (er) { btn.disabled = false; btn.textContent = "Save in petty cash"; fail(errText(er)); });
  }
  /* 8.9.230 medical costs of a staff incident report (incident.js): a normal private "Staff costs" entry, so it is approved, paid and counted like every other.
     The entry only names the report, never the injury. payTo = who gets the money back ("" = the company paid the hospital itself). */
  function byInc(iid) { return U.list.filter(function (x) { return x.incId === iid; }); }
  function addStaff(v, photos) {
    var ym = v.date.slice(0, 7), y = v.date.slice(0, 4), wh = places().some(function (p) { return p[0] === v.wh; }) ? v.wh : "office", ids = [];
    if (!aOk()) return Promise.reject(new Error("Only EZ Management and the people he allows can add this."));
    if (lockOf(ym)) return Promise.reject(new Error(monName(ym) + " is closed – ask EZ Management to reopen it."));
    return photos.reduce(function (pr, d) {
      return pr.then(function () { var r = db().collection("coexpphotos").doc(); return r.set({ data: d, ownerUid: me().uid, createdAt: Date.now(), priv: true }).then(function () { ids.push(r.id); U.phC[r.id] = d; }); });
    }, Promise.resolve()).then(function () {
      var ref = db().collection("coexp").doc(), t = Date.now(), data = { cat: "staff", catName: catShort("staff"), sub: "Medical / insurance", wh: wh, whName: plName(wh), whSplit: [], date: v.date, ym: ym, staffUid: v.staffUid || "", staffName: v.staffName || "",
        payee: "", payTo: v.payTo || "", payToUid: v.payToUid || "", forUid: "", forName: "", invNo: v.invNo || "", amount: r3(v.amount), desc: v.desc || "", priv: true, updatedAt: t, photoIds: ids, incId: v.incId, incNo: v.incNo || "",
        status: "checked", byUid: me().uid, byName: me().name || "", at: t, history: [hist("added", "from incident report " + (v.incNo || ""))] };
      if (isEm()) data.em = true;
      return A.S.nextNo("expcounters", "ce-" + y, "CE", y, ref, data).then(function () { return sent(Object.assign({}, data, { id: ref.id })).catch(function () { return ref.id; }); });
    }).catch(function (er) { throw new Error(errText(er)); });
  }
  /** not paid yet and the cash comes from petty cash instead: the same bill goes into the petty cash, this entry is closed (not counted) */
  function toPetty(id, fid) {
    var x = item(id), f = pcFunds().filter(function (q) { return q.id === fid; })[0];
    if (!x || !isMain() || !f || ["checked", "approved"].indexOf(x.status) < 0) return Promise.reject(new Error("This cost can no longer be moved."));
    if (lockOf(x.ym)) return Promise.reject(new Error(monName(x.ym) + " is closed."));
    return Promise.all((x.photoIds || []).map(photo)).then(function (ph) {
      ph = ph.filter(Boolean); if (!ph.length) throw new Error("The receipt photo could not be loaded. Please try again.");
      return window.EZPetty.addBill(fid, { date: x.date, vno: x.invNo || "", payee: x.payTo || "Hospital", purpose: x.desc || "Medical cost", account: "Staff medical", amount: x.amount, whSplit: [{ wh: x.wh, name: plName(x.wh), amount: r3(x.amount) }], forUid: x.staffUid || "", forName: x.staffName || "", incId: x.incId || "" }, ph);
    }).then(function (ref) {
      return db().collection("coexp").doc(id).update({ status: "rejected", note: "Moved to petty cash", updatedAt: Date.now(), history: (x.history || []).concat([hist("moved to petty cash", f.whName || "")]) }).catch(function (er) {
        return ref.delete().catch(function () {}).then(function () { throw new Error(errText(er)); }); // never counted in both places
      });
    });
  }
  /** new or sent again: the main account's own is approved at once, everything else is announced to whoever is next */
  function sent(x) {
    if (!isMain() || x.byUid !== me().uid) { notifyNew(x); return Promise.resolve(x.id); }
    return selfOk(x.id, x).then(function (ok) {
      if (ok) pingTo(payTo(), "💵 To pay and settle: " + (x.no || ""), catShort(x.cat) + " · " + kd3(x.amount) + " KD · " + (me().name || ""), x.id);
      return x.id;
    });
  }
  function notifyNew(x) {
    var body = (x.no || "") + " · " + catShort(x.cat) + " · " + whTxt(x) + " · " + kd3(x.amount) + " KD";
    if (x.priv || x.em) pingTo(mainTo(), "🧾 To approve: " + catShort(x.cat) + (x.staffName ? " – " + x.staffName : ""), body, x.id);
    else pingTo(["_managers"], "🧾 Company expense to check", body + " · by " + (me().name || ""), x.id);
  }

  /* ---------- decisions ---------- */
  function actSheet(a, id) {
    var x = item(id); if (!x) return;
    var L = { check: "✔ Checked & approved – send to EZ Management", approve: "✅ Approve", pay: "💵 Paid & settled", "return": "↩ Return", reject: "❌ Reject" };
    var need = a === "return" || a === "reject";
    A.sheet('<h2 style="margin:0 0 6px">' + e(L[a]) + "</h2><p class=\"sub\">" + e(x.no + " · " + catShort(x.cat) + " · " + (x.staffName || x.payee || "") + " · " + kd3(x.amount) + " KD") + "</p>" + (a === "pay" && x.payTo ? '<div class="banner info">Give the money back to: <b>' + e(x.payTo) + "</b></div>" : "") +
      (a === "pay" ? '<div class="field"><label>How was it paid?</label><div class="chips" id="au-how">' + METHODS.filter(function (m) { return !x.priv || m !== "Petty cash"; }).map(function (m, i) { return '<button type="button" class="chip' + (i === 0 ? " on" : "") + '" data-m="' + e(m) + '">' + e(m) + "</button>"; }).join("") + "</div></div>" + '<div class="banner warn" id="au-ppc" hidden>💵 The person who holds the cash adds the same bill in Petty cash. The audit counts the money from there, once.</div>' +
        '<div class="grid2">' + A.field("au-pon", "Paid on", "date", A.today(), "") + A.field("au-pref", "Reference / cheque no. (optional)", "text", "", "") + "</div>" : "") +
      '<div class="field"><label for="au-note">' + (need ? "Reason (required)" : "Note (optional)") + '</label><textarea id="au-note"></textarea></div><div id="au-dm" class="banner bad" hidden></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="au-go">' + e(L[a]) + "</button></div>", function (box, close) {
      var how = METHODS[0];
      box.querySelectorAll("#au-how [data-m]").forEach(function (b) { b.addEventListener("click", function () { how = b.getAttribute("data-m"); box.querySelector("#au-ppc").hidden = how !== "Petty cash"; box.querySelectorAll("#au-how .chip").forEach(function (c) { c.classList.toggle("on", c === b); }); }); });
      box.querySelector("#au-go").addEventListener("click", function () {
        var note = box.querySelector("#au-note").value.trim(), m = box.querySelector("#au-dm");
        if (need && !note) { m.hidden = false; m.textContent = "Please write the reason."; return; }
        var now = Date.now(), u = me(), d = { updatedAt: now };
        if (a === "check") Object.assign(d, { status: "checked", checkedBy: u.name || "", checkedByUid: u.uid, checkedAt: now });
        if (a === "approve") Object.assign(d, { status: "approved", approvedBy: u.name || "", approvedByUid: u.uid, approvedAt: now });
        if (a === "pay") Object.assign(d, { status: "paid", paidBy: u.name || "", paidByUid: u.uid, paidAt: now, paidMethod: how, paidRef: box.querySelector("#f-au-pref").value.trim(), paidOn: box.querySelector("#f-au-pon").value || A.today() });
        if (a === "return") d.status = "returned";
        if (a === "reject") d.status = "rejected";
        if (note || need) d.note = note;
        d.history = (x.history || []).concat([hist({ check: "checked", approve: "approved", pay: "marked paid" + (d.paidMethod ? " (" + d.paidMethod + (d.paidRef ? " " + d.paidRef : "") + ")" : ""), "return": "returned", reject: "rejected" }[a], note)]);
        var btn = this; btn.disabled = true;
        db().collection("coexp").doc(id).update(d).then(function () {
          close(); A.toast("Done");
          var body = x.no + " · " + catShort(x.cat) + " · " + kd3(x.amount) + " KD · " + (u.name || "") + (note ? " – " + note : "");
          if (a === "check") pingTo(mainTo(), "🧾 To approve: " + catShort(x.cat), body, id);
          if (a === "approve") pingTo(payUids().filter(function (v) { return v !== u.uid; }), "💵 To pay and settle: " + x.no, body, id);
          else pingTo([x.byUid].filter(function (v) { return v !== u.uid; }), { approve: "✅ Approved", pay: "💵 Paid", "return": "↩ Returned", reject: "❌ Rejected" }[a] + ": " + x.no, body, id, a === "return");
        }).catch(function (er) { btn.disabled = false; m.hidden = false; m.textContent = errText(er); });
      });
    });
  }

  /* 8.9.231 a typing mistake in the amount of a PAID entry (10,500 instead of 10.500): only the main account, only the amount, with a reason; the old amount stays in the record of changes.
     Salaries keep their sheet (the amount comes from basic + allowances …). A closed month has to be reopened first. */
  function canFixAmt(x) { return !!x && isMain() && x.status === "paid" && !x.sal && x.cat !== "salary" && !lockOf(x.ym); }
  /** "10.5" → 10.5; a comma is never guessed (10,500 could be ten and a half or ten thousand) */
  function amtOf(t) { t = String(t || "").trim(); return /^\d+(\.\d{1,3})?$/.test(t) && Number(t) > 0 ? r3(t) : null; }
  function fixAmt(id) {
    var x = item(id); if (!canFixAmt(x)) return;
    var sp = x.whSplit && x.whSplit.length > 1 ? x.whSplit : [{ name: "Correct amount (KD)", amount: x.amount }], many = sp.length > 1;
    A.sheet('<h2 style="margin:0 0 6px">✏️ Correct the amount</h2><p class="sub">' + e(x.no + " · " + catShort(x.cat) + " · " + (x.staffName || x.payee || "")) + "</p>" +
      '<div class="banner info">Saved now: <b>' + kd3(x.amount) + " KD</b>. Only the amount changes. It stays paid.</div>" +
      sp.map(function (s, i) { return '<div class="field"><label for="au-fx' + i + '">' + e(many ? s.name + " (KD)" : s.name) + '</label><input id="au-fx' + i + '" data-fx type="text" inputmode="decimal" autocomplete="off" placeholder="10.500" value="' + (many ? num(s.amount).toFixed(3) : "") + '"></div>'; }).join("") +
      '<div class="banner" id="au-fxp">Use a dot for fils, for example 10.500</div>' +
      '<div class="field"><label for="au-fxn">Reason (required)</label><textarea id="au-fxn">Typing mistake</textarea></div><div id="au-fxm" class="banner bad" hidden></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="au-fxgo">Save the correct amount</button></div>', function (box, close) {
      var inp = [].slice.call(box.querySelectorAll("[data-fx]")), p = box.querySelector("#au-fxp"), m = box.querySelector("#au-fxm");
      function read() { var v = inp.map(function (i) { return amtOf(i.value); }); return v.indexOf(null) >= 0 ? null : v; }
      function total(v) { return r3(v.reduce(function (t, n) { return t + n; }, 0)); }
      function show() { var v = read(); m.hidden = true; p.textContent = v ? "New amount: " + kd3(total(v)) + " KD (was " + kd3(x.amount) + " KD)" : "Use a dot for fils, no comma. For example 10.500"; }
      inp.forEach(function (i) { i.addEventListener("input", show); });
      box.querySelector("#au-fxgo").addEventListener("click", function () {
        var v = read(), why = box.querySelector("#au-fxn").value.trim(), btn = this, u = me();
        function bad(t) { m.hidden = false; m.textContent = t; }
        if (!v) return bad("Please type the amount with a dot, for example 10.500 (no comma).");
        if (many ? sp.every(function (s, i) { return r3(s.amount) === v[i]; }) : total(v) === r3(x.amount)) return bad("This is the same amount as now.");
        if (!why) return bad("Please write the reason.");
        btn.disabled = true;
        var ref = db().collection("coexp").doc(id);
        db().runTransaction(function (tx) {
          return tx.get(ref).then(function (s) {
            var c = s.data() || {};
            if (c.status !== "paid" || r3(c.amount) !== r3(x.amount) || JSON.stringify(c.whSplit || []) !== JSON.stringify(x.whSplit || [])) throw new Error("This entry was changed in the meantime. Please close this window and try again.");
            var h = hist("corrected the amount", why), d = { amount: total(v), updatedAt: Date.now() };
            h.ch = [{ f: "Amount", a: kd3(x.amount) + " KD", b: kd3(d.amount) + " KD" }];
            if (many) { d.whSplit = sp.map(function (q, i) { return Object.assign({}, q, { amount: v[i] }); }); h.ch.push({ f: "Warehouse", a: whTxt(x), b: whTxt({ whSplit: d.whSplit }) }); }
            d.history = (c.history || []).concat([h]);
            tx.update(ref, d);
          });
        }).then(function () {
          close(); A.toast("✓ Amount corrected: " + kd3(total(v)) + " KD");
          pingTo([x.paidByUid, x.byUid].filter(function (q, i, l) { return q && q !== u.uid && l.indexOf(q) === i; }), "✏️ Amount corrected: " + x.no, kd3(x.amount) + " KD → " + kd3(total(v)) + " KD · " + why, id);
        }).catch(function (er) { btn.disabled = false; bad(errText(er)); });
      });
    });
  }

  /* ---------- salaries for a month (one entry per person) ---------- */
  function guessWh(uid, ym) {
    var c = {};
    (A.st.allAttRaw || A.st.allAtt || []).forEach(function (en) { if (en.ownerUid === uid && A.dateOf(en.inAt || 0).slice(0, 7) === ym && en.warehouse && en.warehouse !== "other") c[en.warehouse] = (c[en.warehouse] || 0) + 1; });
    var best = ""; Object.keys(c).forEach(function (k) { if (!best || c[k] > c[best]) best = k; });
    return best;
  }
  function viewSal(ym) {
    if (!aOk()) return back("#/au", "Company expenses") + '<div class="card empty"><b>Only EZ Management and the people he allows</b></div>';
    if (!/^\d{4}-\d{2}$/.test(ym || "")) ym = ymNow();
    var done = {}; U.list.filter(function (x) { return x.cat === "salary" && x.ym === ym && x.status !== "rejected"; }).forEach(function (x) { done[x.staffUid] = x; });
    var lk = lockOf(ym), staff = staffList();
    U.keep = [];
    return back("#/au", "Company expenses") + "<h1>💼 Salaries · " + e(monName(ym)) + "</h1>" +
      '<p class="sub">One line per person – each becomes its own entry (private: only EZ Management and the people he allows). Empty = not added. Open an entry later for basic / allowances / deductions.</p>' +
      '<div class="row au-acts"><input type="month" id="au-sym" value="' + e(ym) + '" class="au-sym"><span class="sub">' + Object.keys(done).length + " of " + staff.length + " entered</span></div>" +
      (lk ? '<div class="banner">🔒 ' + e(monName(ym)) + " is closed.</div>" : "") +
      '<form id="au-salf" class="stack" novalidate data-ym="' + e(ym) + '"><div class="card flush au-sl">' + staff.map(function (u) {
        var d = done[u.uid];
        return '<div class="au-slr"><div class="au-sln"><b>' + e(u.name || u.email || "") + "</b><small>" + e(A.roleOf ? A.roleOf(u) : u.role || "") + "</small></div>" +
          (d ? '<a class="au-sld" href="#/au/x/' + e(d.id) + '">✓ ' + e(d.no) + " · " + kd3(d.amount) + " KD · " + e(plName(d.wh)) + "</a>"
            : sel("w_" + u.uid, places(), guessWh(u.uid, ym), lk ? "disabled" : "") + '<input type="number" inputmode="decimal" step="0.001" name="a_' + e(u.uid) + '" placeholder="Net KD"' + (lk ? " disabled" : "") + ">") + "</div>";
      }).join("") + "</div>" +
      (lk ? "" : '<div class="card stack">' + A.field("date", "Payment date", "date", A.today(), "") +
        '<label><b>📷 Salary sheet / bank (WPS) photo – required, used for every line</b></label><div class="au-phs" id="au-ph"></div>' +
        '<div class="row" style="gap:8px;flex-wrap:wrap"><label class="btn small">📷 Take photo<input type="file" accept="image/*" capture="environment" data-auph hidden></label><label class="btn small">🖼 Choose<input type="file" accept="image/*" multiple data-auph hidden></label></div></div>' +
        '<div id="au-msg" class="banner bad" hidden></div><div class="sticky-actions"><a class="btn" href="#/au">Cancel</a><button class="btn primary" type="submit">Save salaries</button></div>') + "</form>";
  }
  function saveSal(f) {
    var ym = f.getAttribute("data-ym"), lines = [];
    if (lockOf(ym)) return fail(monName(ym) + " is closed.");
    staffList().forEach(function (u) {
      var a = f.querySelector('[name="a_' + u.uid + '"]'), w = f.querySelector('[name="w_' + u.uid + '"]');
      if (a && num(a.value) > 0) lines.push({ u: u, amount: r3(a.value), wh: w ? w.value : "" });
    });
    if (!lines.length) return fail("Type the net salary for at least one person.");
    var nw = lines.filter(function (l) { return !l.wh; });
    if (nw.length) return fail("Choose the warehouse for: " + nw.map(function (l) { return l.u.name; }).join(", "));
    if (!U.ph.length) return fail("Add the salary sheet / bank (WPS) photo.");
    var date = f.querySelector("#f-date").value || A.today(), y = date.slice(0, 4), btn = f.querySelector("button[type=submit]");
    btn.disabled = true;
    uploadPh(true).then(function (ids) {
      var n = 0;
      return lines.reduce(function (pr, l) {
        return pr.then(function () {
          btn.textContent = "Saving " + (++n) + " of " + lines.length + "…";
          var ref = db().collection("coexp").doc();
          var data = { cat: "salary", catName: "Salary", sub: "", wh: l.wh, whName: plName(l.wh), date: date, ym: ym, staffUid: l.u.uid, staffName: l.u.name || "", payee: "", invNo: "", amount: l.amount,
            sal: { basic: 0, allow: 0, ot: 0, ded: 0 }, desc: "Salary " + monName(ym), priv: true, photoIds: ids, status: "checked", byUid: me().uid, byName: me().name || "", at: Date.now(), updatedAt: Date.now(),
            history: [hist("added", "salaries for " + monName(ym))] };
          if (isEm()) data.em = true;
          return A.S.nextNo("expcounters", "ce-" + y, "CE", y, ref, data).then(function () { return isMain() ? selfOk(ref.id, data) : false; });
        });
      }, Promise.resolve());
    }).then(function () {
      U.ph = []; A.toast(lines.length + " salaries saved – " + (isMain() ? "sent to the accountant" : "waiting for approval"));
      if (isMain()) pingTo(payTo(), "💵 Salaries " + monName(ym) + " to pay", lines.length + " people · " + kd3(A.sum(lines, function (l) { return l.amount; })) + " KD", "");
      else pingTo(mainTo(), "💼 Salaries " + monName(ym) + " to approve", lines.length + " people · " + kd3(A.sum(lines, function (l) { return l.amount; })) + " KD", "");
      location.hash = "#/au";
    }).catch(function (er) { btn.disabled = false; btn.textContent = "Save salaries"; fail(errText(er) + " (lines already saved stay – open the page again to see them)"); });
  }

  /* ---------- access ---------- */
  function viewAccess() {
    var cf = U.cfg || {}, uids = cf.uids || [], names = cf.names || {};
    return '<div class="card"><h3 style="margin:0 0 6px">🔒 Who can use Company expenses and the audit report</h3><p class="sub" style="margin:0 0 10px">You, and the people you add here (e.g. the accountant). They see everything incl. salaries and the audit report. Tick <b>💵 Pays and settles</b> for the accountant (Muhasiba) – only they (and you) mark bills paid. Steps: supervisor adds → manager checks &amp; approves → you approve → accountant pays and settles. The second EZ Management account’s entries come straight to you; your own go straight to the accountant.</p>' +
      (uids.length ? uids.map(function (u) { var p = (cf.pay || []).indexOf(u) >= 0; return '<div class="cm-acc"><span>👤 ' + e(names[u] || userName(u) || u) + '</span><span class="row" style="gap:6px"><button class="btn small' + (p ? " good" : "") + '" data-au="accpay" data-v="' + e(u) + '">' + (p ? "✓ 💵 Pays and settles" : "💵 Pays and settles") + '</button><button class="btn small bad" data-au="accdel" data-v="' + e(u) + '">Remove</button></span></div>'; }).join("") : '<p class="sub">Only you for now.</p>') +
      '<button class="btn small primary" data-au="accadd" style="margin-top:10px">+ Allow a person</button></div>' +
      ((cf.log || []).length ? '<details class="card au-log"><summary>🗂 Record (' + cf.log.length + ")</summary>" + cf.log.slice().reverse().map(function (r) { return "<div><b>" + e(A.fmtDate(A.dateOf(r.at))) + "</b> · " + e(r.by || "") + " – " + e(r.text || "") + "</div>"; }).join("") + "</details>" : "");
  }
  function cfgSet(patch, text) {
    patch.log = FV().arrayUnion({ at: Date.now(), by: me().name || "", text: text });
    return db().collection("auditcfg").doc("main").set(patch, { merge: true }).catch(function (er) { A.toast(errText(er)); });
  }
  function accAdd() {
    var have = (U.cfg && U.cfg.uids) || [];
    var opts = staffList().filter(function (u) { return have.indexOf(u.uid) < 0 && u.uid !== me().uid; });
    A.sheet('<h2>Allow a person</h2><div class="field"><label>Person</label><select id="au-acu">' + opts.map(function (u) { return '<option value="' + e(u.uid) + '">' + e(u.name || u.email) + "</option>"; }).join("") + "</select></div>" +
      '<p class="sub">They will see every company expense incl. salaries, and the audit report.</p><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="au-acok">Allow</button></div>', function (box, close) {
      box.querySelector("#au-acok").addEventListener("click", function () {
        var uid = box.querySelector("#au-acu").value; if (!uid) return;
        var nm = userName(uid), names = {}; names[uid] = nm;
        cfgSet({ uids: FV().arrayUnion(uid), names: names }, "allowed " + nm).then(close);
      });
    });
  }

  /* ---------- audit report ---------- */
  function loadSrc() {
    var s = U.src;
    if (s.busy || (s.at && Date.now() - s.at < 300000)) return;
    s.busy = true;
    var gen = db().collection("generators").get().then(function (g) {
      var gs = {}; g.docs.forEach(function (d) { var x = d.data(); x.id = d.id; gs[d.id] = x; });
      return db().collection("genlogs").where("pump", "==", true).get().then(function (l) { s.gens = gs; s.pumps = l.docs.map(function (d) { return d.data(); }); s.genErr = ""; });
    }).catch(function () { s.gens = {}; s.pumps = []; s.genErr = "Generator diesel not included (no access)"; });
    var com = db().collection("commmonths").get().then(function (q) { s.comm = q.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); s.comErr = ""; })
      .catch(function () { s.comm = []; s.comErr = "Agent commission not included (no access)"; });
    Promise.all([gen, com]).then(function () { s.busy = false; s.at = Date.now(); A.refresh(); });
  }
  function extraRows(period) {
    var s = U.src, out = [], inP = function (d) { return (d || "").indexOf(period) === 0; };
    (s.pumps || []).forEach(function (l) {
      if (!inP(l.date)) return;
      var g = (s.gens || {})[l.genId] || {}, price = l.price != null && l.price !== "" ? num(l.price) : 0.14, amt = l.amount != null && l.amount !== "" ? num(l.amount) : r3(num(l.litres) * price);
      if (amt <= 0) return;
      out.push({ ref: "GEN-" + (l.date || "").replace(/-/g, ""), date: l.date, paidOn: l.date, kind: "Generator", category: "Generator diesel", who: g.name || l.genName || "", plate: "", place: "",
        desc: num(l.litres) + " L × " + price.toFixed(3) + " KD" + (l.meter ? " · meter " + l.meter + " h" : ""), method: "", approvedBy: "", paidBy: l.byName || "", receipts: (l.photoIds || []).length,
        confirmed: "", status: "paid", amount: r3(amt), paid: true, wh: g.warehouse || l.warehouse || "" });
    });
    Object.keys(s.gens || {}).forEach(function (k) {
      var g = s.gens[k];
      (g.services || []).forEach(function (v) {
        if (!inP(v.date) || !(num(v.cost) > 0)) return;
        out.push({ ref: "GSV-" + (v.date || "").replace(/-/g, ""), date: v.date, paidOn: v.date, kind: "Generator", category: "Generator service", who: g.name || "", plate: "", place: "",
          desc: (v.kind || "Service") + (v.note ? " · " + v.note : "") + " · meter " + (v.meter || ""), method: "", approvedBy: "", paidBy: v.by || "", receipts: (v.photoIds || []).length,
          confirmed: "", status: "paid", amount: r3(v.cost), paid: true, wh: g.warehouse || "" });
      });
    });
    (s.comm || []).forEach(function (m) {
      var p = m.paid || {};
      Object.keys(p).forEach(function (aid) {
        var x = p[aid], d = x.at ? A.dateOf(x.at) : "";
        if (!inP(d) || !(num(x.amount) > 0)) return;
        var ln = (m.lines || []).filter(function (l) { return l.agentId === aid; });
        out.push({ ref: "COM-" + (m.ym || m.id || "").replace("-", "") + "-" + aid.slice(0, 4).toUpperCase(), date: d, paidOn: d, kind: "Agent commission", category: "Agent commission", who: (ln[0] && ln[0].agentName) || "Agent", plate: "", place: "",
          desc: "Commission " + monName(m.ym || m.id) + " · " + ln.map(function (l) { return l.customerName; }).join(", "), method: x.method || "", approvedBy: "", paidBy: x.by || "", receipts: 0, noRcptOk: true,
          confirmed: "", status: "paid", amount: r3(x.amount), paid: true, wh: "office" });
      });
    });
    return out;
  }
  function coRows(period) { // 8.9.194 a bill for several warehouses = one row for each, with its own amount
    var out = [];
    coList(period).forEach(function (r) { var sp = splitOf(r.co); if (sp.length < 2) { out.push(r); return; } sp.forEach(function (s, i) { out.push(Object.assign({}, r, { ref: r.ref + " (" + (i + 1) + "/" + sp.length + ")", wh: s.wh, amount: num(s.amount) })); }); });
    return out;
  }
  function coList(period) {
    return U.list.filter(function (x) { return (x.ym || "").indexOf(period) === 0 && x.status !== "rejected"; }).map(function (x) {
      var paid = x.status === "paid";
      return { ref: x.no || "", date: x.date, paidOn: paid ? x.paidOn || (x.paidAt ? A.dateOf(x.paidAt) : "") : "", kind: "Company expenses", category: catShort(x.cat) + (x.sub ? ": " + x.sub : ""), who: x.staffName || x.payee || "", plate: "", place: "",
        staff: x.staffName || x.forName || "", desc: [x.forName ? "for " + x.forName : "", x.desc, x.invNo ? "bill " + x.invNo : "", x.ym !== (x.date || "").slice(0, 7) ? "for " + monName(x.ym) : ""].filter(Boolean).join(" · "), method: paid ? (x.paidMethod || "") + (x.paidRef ? " · " + x.paidRef : "") : "",
        approvedBy: x.approvedBy || "", verifiedBy: x.checkedBy || "", paidBy: x.paidBy || "", receipts: (x.photoIds || []).length, confirmed: "", status: x.status, amount: num(x.amount), paid: paid, wh: x.wh || "", co: x };
    });
  }
  /** 8.9.192 paid from petty cash = counted from the petty cash bill */
  function pcPaid(x) { return x.status === "paid" && x.paidMethod === "Petty cash"; }
  function reportData(period) {
    var base = window.EZVeh && window.EZVeh.reportData ? window.EZVeh.reportData(period) : { rows: [], audit: { notConf: [] } };
    var rows = base.rows.concat(extraRows(period), coRows(period).filter(function (r) { return !pcPaid(r.co); })).map(function (r) { var w = normWh(r.wh); return Object.assign({}, r, { wh: w, whName: plName(w), staff: r.staff || (r.kind === "Staff expense" || r.category === "Fuel claims (paid)" ? r.who : "") }); })
      .sort(function (a, b) { return ((a.paidOn || a.date) || "").localeCompare((b.paidOn || b.date) || ""); });
    var sum = function (l) { return l.reduce(function (a, r) { return a + r.amount; }, 0); };
    var grp = function (key, two) {
      var g = {}, order = [];
      rows.forEach(function (r) { var k = r[key] || "—"; if (!g[k]) { g[k] = { name: k, n: 0, total: 0, paid: 0, unpaid: 0 }; order.push(k); } g[k].n++; g[k].total += r.amount; if (r.paid) g[k].paid += r.amount; else g[k].unpaid += r.amount; });
      return order.map(function (k) { return g[k]; }).sort(function (a, b) { return b.total - a.total; });
    };
    var unpaidRows = rows.filter(function (r) { return !r.paid; });
    var cos = U.list.filter(function (x) { return (x.ym || "").indexOf(period) === 0; });
    var extra = [
      ["Entries without a warehouse", rows.filter(function (r) { return !r.wh; }), true],
      ["Company expenses waiting for a manager check", cos.filter(function (x) { return x.status === "submitted" && !emOf(x); }).map(function (x) { return { ref: x.no, amount: num(x.amount) }; }), true],
      ["Company expenses waiting for EZ Management approval", cos.filter(function (x) { return x.status === "checked" || (x.status === "submitted" && emOf(x)); }).map(function (x) { return { ref: x.no, amount: num(x.amount) }; }), true],
      ["Company expenses returned (to fix)", cos.filter(function (x) { return x.status === "returned"; }).map(function (x) { return { ref: x.no, amount: num(x.amount) }; }), true]
    ];
    var pcAll = !!(window.EZPetty && window.EZPetty.all && window.EZPetty.all());
    if (pcAll) extra.push(["Marked “Petty cash” but no petty cash bill with the same amount", window.EZPetty.missing((window.EZLabour && window.EZLabour.pettyPays ? window.EZLabour.pettyPays(period) : [])
      .concat(cos.filter(pcPaid).map(function (x) { return { ref: x.no, amount: num(x.amount) }; }))), true]);
    if (period.length === 7 && period <= ymNow()) {
      var has = {}; cos.forEach(function (x) { if (x.cat === "salary" && x.status !== "rejected") has[x.staffUid] = 1; });
      var miss = staffList().filter(function (u) { return !has[u.uid] && (!A.clocks || A.clocks(u)); });
      extra.push(["Staff with no salary entry for " + monName(period), miss.map(function (u) { return { ref: u.name || u.email, amount: 0 }; }), true]);
    }
    var info = [U.src.genErr, U.src.comErr, pcAll ? "" : "Petty cash not fully included (only managers and above see every fund)"].filter(Boolean);
    return { rows: rows, byCat: grp("category"), byWho: grp("who").filter(function (x) { return x.name !== "—"; }), byWh: grp("whName"), byStaff: grp("staff").filter(function (x) { return x.name !== "—"; }),
      kinds: grp("kind").map(function (k) { return { name: k.name, n: k.n, paid: k.paid, unpaid: k.unpaid }; }),
      total: sum(rows), paidTotal: sum(rows.filter(function (r) { return r.paid; })), unpaid: sum(unpaidRows), info: info,
      audit: { noRcpt: rows.filter(function (r) { return r.paid && !r.receipts && !r.noRcptOk; }), notConf: (base.audit && base.audit.notConf) || [], waiting: unpaidRows, extra: extra } };
  }
  function auLine(list, bad, good) {
    if (!list.length) return '<div class="xr-ok">✓ ' + e(good) + "</div>";
    return '<div class="xr-bad">⚠ <b>' + list.length + "</b> " + e(bad) + "<small>" + list.slice(0, 10).map(function (r) { return e((r.ref || r.category || "") + (r.amount ? " · " + kd3(r.amount) + " KD" : "")); }).join(" · ") + (list.length > 10 ? " · +" + (list.length - 10) + " more" : "") + "</small></div>";
  }
  function lockState(d, ym) {
    var lk = lockOf(ym);
    if (!lk) return null;
    var diff = r3(d.paidTotal - num(lk.paid));
    return { lk: lk, diff: diff, text: "🔒 Closed " + A.fmtDate(A.dateOf(lk.at)) + " by " + (lk.by || "") + " · closed with " + kd3(lk.paid) + " KD paid" + (Math.abs(diff) >= 0.001 ? " · ⚠ changed after closing: " + (diff > 0 ? "+" : "") + kd3(diff) + " KD" : " · ✓ nothing changed since") };
  }
  function viewReport() {
    loadSrc();
    var ms = A.lastMonths(13), yr = A.today().slice(0, 4);
    if (!U.rep) U.rep = ms[0];
    var d = reportData(U.rep), per = U.rep.length === 4 ? "Year " + U.rep : monName(U.rep), ls = U.rep.length === 7 ? lockState(d, U.rep) : null;
    var whs = U.wh === "all" ? d.byWh : d.byWh.filter(function (g) { return g.name === plName(U.wh); });
    var h = '<div class="chips au-mon"><button class="chip' + (U.rep === yr ? " on" : "") + '" data-au="rep" data-v="' + yr + '">Year ' + yr + "</button>" +
      ms.map(function (k) { return '<button class="chip' + (U.rep === k ? " on" : "") + '" data-au="rep" data-v="' + k + '">' + e(A.monthLabel(k)) + (lockOf(k) ? " 🔒" : "") + "</button>"; }).join("") + "</div>";
    if (ls) h += '<div class="banner ' + (Math.abs(ls.diff) >= 0.001 ? "bad" : "good") + '">' + e(ls.text) + "</div>";
    h += '<div class="kpis">' + A.kpi("Paid out", kd3(d.paidTotal), "KD", e(per), true) + A.kpi("Not paid yet", kd3(d.unpaid), "KD", d.audit.waiting.length + " waiting") + A.kpi("Entries", d.rows.length, "", "every payment with its reference") + "</div>";
    h += '<div class="section-title"><h2>🏢 Warehouse wise</h2></div><div class="au-whs">' + d.byWh.map(function (g) {
      var pct = d.paidTotal ? Math.round(g.paid / d.paidTotal * 100) : 0, nog = g.name === "No warehouse given";
      return '<div class="card au-whc' + (nog ? " bad" : "") + '"><b>' + e(g.name) + "</b><div class=\"au-whk\">" + kd3(g.paid) + " <small>KD</small></div><span>" + g.n + " entries · " + pct + "%" + (g.unpaid ? " · " + kd3(g.unpaid) + " not paid" : "") + '</span><div class="exp-bar"><i style="width:' + pct + '%"></i></div></div>';
    }).join("") + "</div>";
    h += '<div class="card flush xr-acc"><div class="xr-h">📒 Accounts · ' + e(per) + "</div>" + d.kinds.map(function (k) {
      return '<div class="xr-r"><span>' + e(k.name) + "<small>" + A.plural(k.n, "entry").replace("entrys", "entries") + (k.unpaid ? " · " + kd3(k.unpaid) + " KD not paid yet" : "") + "</small></span><b>" + kd3(k.paid) + " KD</b></div>";
    }).join("") + '<div class="xr-r xr-t"><span>Total paid out</span><b>' + kd3(d.paidTotal) + " KD</b></div></div>";
    h += '<div class="card xr-aud"><div class="xr-h">🔎 Audit checks</div>' + auLine(d.audit.noRcpt, "paid without a bill / receipt photo", "Every payment has a bill / receipt photo") +
      auLine(d.audit.notConf, "staff payments not yet confirmed by the staff member", "Every staff payment confirmed as received") +
      d.audit.extra.map(function (c) { return auLine(c[1], c[0].charAt(0).toLowerCase() + c[0].slice(1), "No " + c[0].charAt(0).toLowerCase() + c[0].slice(1)); }).join("") +
      auLine(d.audit.waiting, "not paid yet", "Nothing waiting to be paid") + (d.info.length ? '<p class="sub" style="margin:6px 0 0">' + e(d.info.join(" · ")) + "</p>" : "") + "</div>";
    h += '<div class="btn-row" style="margin:8px 0 4px"><button class="btn small primary" data-au="file" data-v="pdf">⬇ PDF</button><button class="btn small primary" data-au="file" data-v="xlsx">⬇ Excel</button>' +
      (A.canShare() ? '<button class="btn small wa" data-au="file" data-v="pdf" data-share="1">Share PDF</button><button class="btn small wa" data-au="file" data-v="xlsx" data-share="1">Share Excel</button>' : "") + "</div>";
    if (isMain() && U.rep.length === 7) h += '<div class="btn-row">' + (lockOf(U.rep) ? '<button class="btn small" data-au="reopen">↩ Reopen ' + e(monName(U.rep)) + "</button>" : U.rep < ymNow() ? '<button class="btn small bad" data-au="close">🔒 Close ' + e(monName(U.rep)) + "</button>" : "") + "</div>";
    var tb = function (t, l) {
      return l.length ? '<div class="section-title"><h2>' + e(t) + '</h2></div><div class="card flush list">' + l.map(function (g) {
        var pct = d.total ? Math.round(g.total / d.total * 100) : 0;
        return '<div class="item"><div class="main"><b>' + e(g.name) + "</b><span>" + A.plural(g.n, "entry").replace("entrys", "entries") + " · " + pct + '%</span><div class="exp-bar"><i style="width:' + pct + '%"></i></div></div><div class="side"><span class="amt">' + kd3(g.total) + " KD</span></div></div>";
      }).join("") + "</div>" : "";
    };
    return h + (d.rows.length ? tb("By type", d.byCat) + tb("👤 Staff wise", d.byStaff) + tb("By person / paid to", d.byWho.slice(0, 30)) : '<div class="card empty"><b>Nothing in ' + e(per) + "</b></div>") +
      '<p class="sub">Paid out = money paid in the period (by the paid date). Company expenses count in the month they are for. Petty cash counts when the claim is paid back.</p>' + (whs ? "" : "");
  }
  function closeMonth(ym) {
    var d = reportData(ym), issues = d.audit.noRcpt.length + d.audit.extra.reduce(function (a, c) { return a + (c[2] ? c[1].length : 0); }, 0);
    A.sheet("<h2>🔒 Close " + e(monName(ym)) + "?</h2><p>Paid out <b>" + kd3(d.paidTotal) + " KD</b> · " + d.rows.length + " entries" + (d.unpaid ? " · <b>" + kd3(d.unpaid) + " KD not paid yet</b>" : "") + "</p>" +
      (issues ? '<div class="banner warn">⚠ ' + issues + " audit check" + (issues === 1 ? "" : "s") + " still open – you can close anyway.</div>" : '<div class="banner good">✓ All audit checks OK</div>') +
      '<p class="sub">After closing nobody can add or change company expenses of this month (only you can reopen). The totals are saved now – if anything elsewhere changes later, the report shows it.</p>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn bad" id="au-clok">🔒 Close month</button></div>', function (box, close) {
      box.querySelector("#au-clok").addEventListener("click", function () {
        var bw = {}; d.byWh.forEach(function (g) { bw[g.name] = r3(g.paid); });
        var lk = {}; lk[ym] = { at: Date.now(), by: me().name || "", byUid: me().uid, total: r3(d.total), paid: r3(d.paidTotal), n: d.rows.length, byWh: bw };
        cfgSet({ locks: lk }, "closed " + monName(ym) + " (" + kd3(d.paidTotal) + " KD paid)").then(function () { close(); A.toast("🔒 " + monName(ym) + " closed"); });
      });
    });
  }
  function reopen(ym) {
    A.sheet("<h2>↩ Reopen " + e(monName(ym)) + "?</h2><p class=\"sub\">Company expenses of this month can be changed again. It stays in the record.</p><div class=\"btn-row\"><button class=\"btn\" data-close>Cancel</button><button class=\"btn primary\" id=\"au-ro\">Reopen</button></div>", function (box, close) {
      box.querySelector("#au-ro").addEventListener("click", function () {
        db().collection("auditcfg").doc("main").update(new firebase.firestore.FieldPath("locks", ym), FV().delete(), "log", FV().arrayUnion({ at: Date.now(), by: me().name || "", text: "reopened " + monName(ym) }))
          .then(function () { close(); A.toast("Reopened"); }).catch(function (er) { A.toast(errText(er)); });
      });
    });
  }
  function repFile(kind, share) {
    var d = reportData(U.rep), label = U.rep.length === 4 ? "Year " + U.rep : monName(U.rep), name = (A.C.companyName || "") + " audit " + U.rep, ls = U.rep.length === 7 ? lockState(d, U.rep) : null;
    try {
      var blob;
      if (kind === "xlsx") {
        var run = 0, cos = coList(U.rep);
        blob = window.EZBackup.xlsx([
          { name: "Accounts", title: "Audit report · " + label, rows: [["Account", "Entries", "Paid out (KD)", "Not paid yet (KD)"]].concat(d.kinds.map(function (k) { return [k.name, k.n, r3(k.paid), r3(k.unpaid)]; })).concat([["Total", d.rows.length, r3(d.paidTotal), r3(d.unpaid)]]) },
          { name: "By warehouse", title: "Warehouse wise · " + label, rows: [["Warehouse / cost centre", "Entries", "Paid out (KD)", "Not paid yet (KD)"]].concat(d.byWh.map(function (k) { return [k.name, k.n, r3(k.paid), r3(k.unpaid)]; })).concat([["Total", d.rows.length, r3(d.paidTotal), r3(d.unpaid)]]) },
          { name: "By staff", title: "Staff wise · " + label, rows: [["Staff member", "Entries", "Paid out (KD)", "Not paid yet (KD)"]].concat(d.byStaff.map(function (k) { return [k.name, k.n, r3(k.paid), r3(k.unpaid)]; })) },
          { name: "Ledger", title: "Payments ledger · " + label, rows: [["No.", "Reference", "Date", "Paid on", "Account", "Warehouse", "Type", "Paid to / person", "Vehicle", "Details", "Method / ref", "Checked by", "Approved by", "Paid / recorded by", "Receipts", "Status", "KD", "Running total (KD)"]]
            .concat(d.rows.filter(function (r) { return r.paid; }).map(function (r, i) { run += r.amount; return [i + 1, r.ref, r.date, r.paidOn, r.kind, r.whName, r.category, r.who, r.plate, r.desc, r.method, r.verifiedBy || "", r.approvedBy, r.paidBy, r.receipts, r.status, r3(r.amount), r3(run)]; }))
            .concat([["Total", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", r3(d.paidTotal), ""]]) },
          { name: "Company expenses", rows: [["No.", "Type", "Cost", "Warehouse", "For month", "Date", "Staff / paid to", "For staff member", "Bill no.", "Basic", "Allowances", "Overtime", "Deductions", "KD", "Status", "Added by", "Checked by", "Approved by", "Paid by", "Paid", "Photos"]]
            .concat(cos.map(function (r) { var x = r.co, s = x.sal || {}; return [x.no, catShort(x.cat), x.sub || "", whTxt(x), x.ym, x.date, x.staffName || x.payee, x.forName || "", x.invNo || "", x.sal ? r3(s.basic) : "", x.sal ? r3(s.allow) : "", x.sal ? r3(s.ot) : "", x.sal ? r3(s.ded) : "", r3(x.amount), (ST[x.status] || [x.status])[0], x.byName || "", x.checkedBy || "", x.approvedBy || "", x.paidBy || "", x.status === "paid" ? (x.paidMethod || "") + " " + (x.paidRef || "") + " " + (x.paidOn || "") : "", (x.photoIds || []).length]; })) },
          { name: "Not paid yet", rows: [["Reference", "Date", "Account", "Warehouse", "Person / paid to", "Type", "Status", "KD"]].concat(d.audit.waiting.map(function (r) { return [r.ref, r.date, r.kind, r.whName, r.who, r.category, r.status, r3(r.amount)]; })).concat([["Total", "", "", "", "", "", "", r3(d.unpaid)]]) },
          { name: "Audit checks", rows: [["Check", "Count", "References"]].concat([["Paid without a bill / receipt photo", d.audit.noRcpt], ["Staff payments not confirmed as received", d.audit.notConf]].concat(d.audit.extra.map(function (c) { return [c[0], c[1]]; })).concat([["Not paid yet", d.audit.waiting]]).map(function (c) {
            return [c[0], c[1].length, c[1].map(function (r) { return (r.ref || r.category || "") + (r.amount ? " (" + r3(r.amount) + ")" : ""); }).join(", ")]; })).concat(ls ? [["Month closed", "", ls.text]] : []) },
          { name: "Change record", rows: [["No.", "When", "Who", "What", "Note", "Changes"]].concat([].concat.apply([], cos.map(function (r) {
            return (r.co.history || []).map(function (hh) { return [r.co.no, new Date(hh.at).toLocaleString("en-GB"), hh.by || "", hh.act || "", hh.note || "", chOf(hh).map(function (c) { return c[0] + ": " + c[1] + " → " + c[2]; }).join("; ")]; });
          }))) }]);
        name += ".xlsx";
      } else {
        blob = A.P.buildExpenseReport({ label: label, d: d, by: me().name || "", title: "AUDIT REPORT", lockNote: ls ? ls.text.replace(/^🔒 /, "CLOSED ").replace("⚠ ", "").replace("✓ ", "") : "", lockBad: ls && Math.abs(ls.diff) >= 0.001 }, A.C).output("blob");
        name += ".pdf";
      }
      if (share) A.shareFile(blob, name, "Audit " + label); else A.saveFile(blob, name);
    } catch (x) { A.toast("Couldn't make the file: " + x.message); }
  }

  /* ---------- events ---------- */
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-au]");
    if (!el || !A || !can()) return;
    var a = el.getAttribute("data-au"), v = el.getAttribute("data-v");
    if (a === "tab") { U.tab = v; A.refresh(); }
    else if (a === "lm") { U.lm = v; A.refresh(); }
    else if (a === "wh") { U.wh = v; A.refresh(); }
    else if (a === "rep") { U.rep = v; A.refresh(); }
    else if (a === "act") actSheet(el.getAttribute("data-a"), v);
    else if (a === "fixamt") fixAmt(v);
    else if (a === "accadd" && isMain()) accAdd();
    else if (a === "accpay" && isMain()) { var on = payUids().indexOf(v) >= 0, nm = (U.cfg && U.cfg.names && U.cfg.names[v]) || userName(v); cfgSet({ pay: on ? FV().arrayRemove(v) : FV().arrayUnion(v) }, (on ? "removed pay / settle from " : "pays and settles: ") + nm); }
    else if (a === "accdel" && isMain()) cfgSet({ uids: FV().arrayRemove(v), pay: FV().arrayRemove(v) }, "removed " + ((U.cfg && U.cfg.names && U.cfg.names[v]) || userName(v)));
    else if (a === "close" && isMain()) closeMonth(U.rep);
    else if (a === "reopen" && isMain()) reopen(U.rep);
    else if (a === "file") repFile(v, el.getAttribute("data-share") === "1");
    else if (a === "phx") { ev.preventDefault(); var i = Number(v.slice(1)); if (v[0] === "k") U.keep.splice(i, 1); else U.ph.splice(i, 1); drawPh(); }
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (t.matches && t.matches("input[data-auph]")) {
      var files = Array.prototype.slice.call(t.files || []), pr = Promise.resolve();
      files.forEach(function (fl) { pr = pr.then(function () { if (U.keep.length + U.ph.length >= MAXPH) return; return A.compressImage(fl, 1400, 320000).then(function (d) { U.ph.push(d); drawPh(); }); }); });
      t.value = "";
      return;
    }
    var f = t.closest && t.closest("#au-form");
    if (f && (t.id === "f-cat")) formChange(f);
    if (f && t.name === "pcFund") t.setAttribute("data-own", "1");
    if (f && (t.name === "pc" || (t.name === "wh" && t.type === "hidden"))) pcShow(f);
    if (t.id === "au-sym" && t.value) location.hash = "#/au/sal/" + t.value;
  });
  document.addEventListener("click", function (ev) { var b = ev.target.closest && ev.target.closest("[data-wsp]"); if (b) spPick(b); });
  document.addEventListener("input", function (ev) {
    var t = ev.target; if (!t.matches || !(t.matches("[data-wsa]") || t.name === "amount")) return;
    var f = t.closest("form"), w = f && f.querySelector(".wsp"); if (!w || w.__self) return;
    if (t.name === "amount") { if (t.value) t.setAttribute("data-own", "1"); else t.removeAttribute("data-own"); }
    spSum(f);
  });
  document.addEventListener("input", function (ev) { var t = ev.target; if (t.matches && t.matches("[data-au-sal]")) { var f = t.closest("#au-form"); if (f) salCalc(f); } });
  document.addEventListener("submit", function (ev) {
    var f = ev.target;
    if (f.id === "au-form") { ev.preventDefault(); saveForm(f); }
    else if (f.id === "au-salf") { ev.preventDefault(); saveSal(f); }
  });

  window.EZAudit = { byInc: byInc, addStaff: addStaff, toPetty: toPetty, stChip: stChip, main: function () { return isMain(); }, split: { html: function (x) { A = window.EZApp; return spHtml(x); }, draw: spDraw, read: spRead, text: whTxt }, card: card, fresh: function () { U.newOpen = false; }, reportHtml: function () { A = window.EZApp; if (!can() || !aOk()) return ""; start(); return viewReport(); }, report: function (p) { A = window.EZApp; start(); loadSrc(); return U.loaded && U.src.at ? reportData(p) : null; }, can: function () { return can(); }, todo: function () { A = window.EZApp; return can() ? todo().length : 0; },
    // 8.9.138 outside labour & contractors use the same access list, accountants and month locks
    info: function () { A = window.EZApp; if (!A || !live()) return { ok: false, payer: false, pay: [], names: {}, main: "" }; start(); return { ok: aOk(), payer: payer(), pay: payUids(), names: (U.cfg && U.cfg.names) || {}, main: U.mainUid || ((A.ownerUids && A.ownerUids()[0]) || ""), locked: function (ym) { return !!lockOf(ym); } }; } };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      au: function (parts) {
        A = window.EZApp; start();
        if (parts[1] === "x" && parts[2]) return viewItem(parts[2]);
        if (parts[1] === "new") { if (!U.newOpen) { U.ph = []; } U.newOpen = true; return viewForm(""); }
        if (parts[1] === "edit" && parts[2]) { U.ph = []; return viewForm(parts[2]); }
        if (parts[1] === "sal") { U.ph = []; return viewSal(parts[2]); }
        U.newOpen = false;
        return view();
      }
    },
    afterRender: function () {
      if (!/^#\/au\b/.test(location.hash)) return;
      if (document.getElementById("au-ph")) drawPh();
      var af = document.getElementById("au-form"); if (af) { spDraw(af); pcShow(af); }
      var box = document.querySelector("[data-au-ph]");
      if (box) {
        var x = item(box.getAttribute("data-au-ph"));
        (x && x.photoIds || []).forEach(function (id, i) { photo(id).then(function (d) { var im = box.querySelector('img[data-i="' + i + '"]'); if (im && d) { im.src = d; im.onclick = function () { if (A.photoViewer) A.photoViewer(d, x.no + " · bill " + (i + 1)); }; } }); });
      }
    },
    banners: function () {
      A = window.EZApp; if (!can()) return "";
      var t = todo();
      return t.length ? '<a class="card banner" href="#/au">🧾 ' + t.length + " company expense" + (t.length === 1 ? "" : "s") + " waiting for you →</a>" : "";
    },
    notify: function () {
      A = window.EZApp; if (!can()) return { todo: [] };
      var t = todo();
      return { todo: t.length ? [{ n: t.length, text: "company expense" + (t.length > 1 ? "s" : "") + " to check / approve / pay", href: t.length === 1 ? "#/au/x/" + t[0].id : "#/au" }] : [] };
    },
    subscribe: function (st, add) { A = window.EZApp; stop(); start(); add(function () { stop(); }); },
    holdRefresh: function (hash) { return /^#\/au\/(new|edit|sal)\b/.test(hash || ""); }
  });
})();
