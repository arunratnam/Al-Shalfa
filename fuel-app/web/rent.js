/*
 * 8.9.80 Accommodation rent (owner: "we pay our accommodation rent every month – it just goes into the 100 expenses; how do we track it?").
 * Owner's answers: owners + people he allows see it; only staff accommodation; paid by cheque, bank transfer / WAMD or cash;
 * list the staff living in each place and the cost per person.
 *
 * More → "Accommodation rent" (#/rent) – only EZ Management (main + second EZ Management accounts) and the people they add on the 🔒 Access tab.
 *   rentcfg/main        {uids [], names {uid: name}, at, by}                       – who else may use it (owners write)
 *   rentplaces/{id}     {name, area, address, landlord, landlordPhone, collector haris|landlord|office, harisName, harisPhone, rates [{from "YYYY-MM", amount}], dueDay 1–28, from "YYYY-MM"
 *                        (track payments from), start / end (contract dates), deposit, payHow, bank, staff [uid], staffNames {uid: name},
 *                        others (typed names without an account), note, active, photoIds (contract), notified ["ym|level"], history, at, by…}
 *   rentpays/{placeId_ym} {placeId, placeName, ym, due, amount, paidOn, method cheque|transfer|cash, chequeNo, bank, chequeDate, ref,
 *                        handedBy, note, photoIds (receipts), by, byUid, at}
 *   rentphotos/{id}     {data (JPEG data URL), at, byUid}
 * A rent change is a new rate "from month" (older months keep the old amount). Each month's bill is worked out by the app
 * (nothing to type); "Mark paid" saves the payment. Reminders: Home card + pop-ups 3 days before the due day and when overdue,
 * contract end within 60 days.
 */
(function () {
  "use strict";
  var A = null;
  var R = { ok: false, cfg: null, places: [], pays: {}, ym: "", tab: "month", loaded: false, unsub: [], retry: null, photos: {}, notifyRan: "" };
  var METHODS = { cheque: "🧾 Cheque", transfer: "🏦 Bank transfer / WAMD", cash: "💵 Cash" };
  var SOON = 3, END_WARN = 60;

  function e(s) { return A.esc(s); }
  function num(x) { return Number(x) || 0; }
  function r3(x) { return Math.round(num(x) * 1000) / 1000; }
  function kd3(x) { return r3(x).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function db() { return A.S.db(); }
  function me() { return A.st.user || {}; }
  function FV() { return firebase.firestore.FieldValue; }
  function ymNow() { return A.today().slice(0, 7); }
  function addYm(ym, n) { var d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2); }
  function monName(ym) { return new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" }); }
  function monShort(ym) { return new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString("en-GB", { month: "short" }); }
  function daysBetween(a, b) { return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5); }
  function sd(ds) { return ds ? ds.slice(8, 10) + "/" + ds.slice(5, 7) + "/" + ds.slice(0, 4) : ""; }
  function hist(text) { return { at: Date.now(), by: me().name || "", byUid: me().uid || "", text: text }; }
  function errText(er) { var m = (er && er.message) || String(er || ""); return /permission/i.test(m) ? "Not allowed – the new Firebase rules may not be published yet (tell EZ Management)." : m; }
  function owner() { return !!(A && A.canPeople && A.canPeople() && A.st.owner && !A.st.owner.hidden); }
  function can() {
    A = A || window.EZApp;
    if (!A || !A.st.user || A.st.user.pending || A.st.user.active === false) return false;
    return owner() || R.ok;
  }
  function place(id) { return R.places.filter(function (p) { return p.id === id; })[0] || null; }

  /* ---------- rent of a month ---------- */
  function rates(p) { return (p.rates || []).slice().sort(function (a, b) { return (a.from || "").localeCompare(b.from || ""); }); }
  function rentFor(p, ym) { var r = 0; rates(p).forEach(function (x) { if ((x.from || "") <= ym) r = num(x.amount); }); return r; }
  function endYm(p) { return p.end ? p.end.slice(0, 7) : ""; }
  function inMonth(p, ym) {
    if (!p.from || p.from > ym) return false;
    if (p.active === false && p.stopYm && ym > p.stopYm) return false;
    return rentFor(p, ym) > 0;
  }
  function dueDate(p, ym) { var d = Math.min(28, Math.max(1, num(p.dueDay) || 1)); return ym + "-" + ("0" + d).slice(-2); }
  function payOf(p, ym) { return R.pays[p.id + "_" + ym] || null; }
  /** {due, paid, left, state paid|part|over|soon|wait, days (to the due date, minus = late)} */
  function stateOf(p, ym) {
    var pay = payOf(p, ym), due = pay && pay.due != null ? num(pay.due) : rentFor(p, ym), paid = pay ? num(pay.amount) : 0;
    var dd = dueDate(p, ym), days = daysBetween(A.today(), dd), st;
    if (paid > 0 && paid >= due - 0.0005) st = "paid";
    else if (days < 0) st = "over";
    else if (paid > 0) st = "part";
    else if (days <= SOON) st = "soon";
    else st = "wait";
    return { due: r3(due), paid: r3(paid), left: r3(Math.max(0, due - paid)), state: st, days: days, dd: dd, pay: pay };
  }
  var ST = { paid: ["good", "✅ Paid"], part: ["warn", "◐ Part paid"], over: ["bad", "⛔ Overdue"], soon: ["warn", "⏰ Due soon"], wait: ["muted", "Not due yet"] };
  function pill(s) { var x = ST[s.state]; return '<span class="status ' + x[0] + '">' + x[1] + (s.state === "over" ? " · " + (-s.days) + " day" + (s.days === -1 ? "" : "s") : s.state === "soon" ? (s.days === 0 ? " · today" : " · in " + s.days + " day" + (s.days === 1 ? "" : "s")) : "") + "</span>"; }
  var XK = { maint: "🛠️ Maintenance", docs: "📄 Staff documents", util: "💡 Electricity / water", other: "✏️ Other" };
  function extrasOf(p, ym) { var q = payOf(p, ym); return (q && q.extras) || []; }
  function extraSum(p, ym) { return r3(extrasOf(p, ym).reduce(function (a, x) { return a + num(x.amount); }, 0)); }
  function xName(x) { return (XK[x.kind] || "✏️ Other").replace(/^\S+\s/, "") + (x.what ? " – " + x.what : ""); }
  function people(p) { return (p.staff || []).length + (p.others || []).filter(Boolean).length; }
  function perHead(p, ym) { var n = people(p); return n ? rentFor(p, ym || ymNow()) / n : 0; }
  function staffNames(p) {
    var nm = p.staffNames || {};
    return (p.staff || []).map(function (u) { var x = A.userById ? A.userById(u) : null; return (x && x.name) || nm[u] || "?"; }).concat((p.others || []).filter(Boolean));
  }
  /** every unpaid month of a place up to this month */
  function unpaid(p) {
    var out = [], ym = p.from, stop = ymNow();
    if (!ym) return out;
    for (var i = 0; i < 60 && ym <= stop; i++, ym = addYm(ym, 1)) {
      if (!inMonth(p, ym)) continue;
      var s = stateOf(p, ym);
      if (s.state !== "paid" && (ym < stop || s.state === "over" || s.state === "soon" || s.state === "part")) out.push({ ym: ym, s: s });
    }
    return out;
  }
  function contractLeft(p) { return p.end && p.active !== false ? daysBetween(A.today(), p.end) : null; }

  /* ---------- data ---------- */
  function unsubAll() { R.unsub.forEach(function (f) { try { f(); } catch (x) {} }); R.unsub = []; R.dataOn = false; }
  function watchData() {
    if (R.dataOn) return;
    R.dataOn = true;
    var n = 0, f = [true, true], done = function (i) { if (f[i]) { f[i] = false; if (++n >= 2) { R.loaded = true; setTimeout(notify, 4000); setTimeout(seed, 1500); } } A.refresh(); };
    R.unsub.push(db().collection("rentplaces").onSnapshot(function (s) {
      R.places = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
      done(0);
    }, function () { done(0); }));
    R.unsub.push(db().collection("rentpays").onSnapshot(function (s) {
      var m = {}; s.docs.forEach(function (d) { var x = d.data(); x.id = d.id; m[d.id] = x; }); R.pays = m;
      done(1);
    }, function () { done(1); }));
  }
  function start() {
    A = window.EZApp;
    var u = me();
    if (!u.uid || u.pending || u.active === false || !A.S.db) return;
    clearTimeout(R.retry);
    R.unsubCfg = db().collection("rentcfg").doc("main").onSnapshot(function (s) {
      R.cfg = s.exists ? s.data() : { uids: [] };
      var was = R.ok;
      R.ok = owner() || (R.cfg.uids || []).indexOf(u.uid) >= 0;
      if (R.ok && !R.dataOn) watchData();
      if (!R.ok && was) { unsubAll(); R.loaded = false; }
      A.refresh();
    }, function () {
      // not allowed (yet), or EZ Management's details are still loading: look again in a while
      R.cfg = R.cfg || { uids: [] };
      if (!owner()) { R.ok = false; unsubAll(); R.loaded = false; }
      R.retry = setTimeout(start, owner() ? 5000 : 120000);
    });
  }
  /** 8.9.90 (owner: "add the accommodation from the contract I shared – that's it"): EZ Management's app adds our current flat once by itself
   *  (doc rentplaces/flat22, then rentcfg/main.seeded = true, so deleting it never brings it back). Details = DEF + anything saved by EZ Management (tpl). */
  function seed() {
    if (!owner() || !R.loaded || R.places.length || (R.cfg && R.cfg.seeded) || R.seeding) return;
    R.seeding = true;
    var o = defaults(), ref = db().collection("rentplaces").doc("flat22"), cfg = db().collection("rentcfg").doc("main");
    db().runTransaction(function (tx) {
      return tx.get(ref).then(function (d) {
        if (d.exists) return false;
        var p = { name: o.name, area: o.area || "", address: o.address || "", landlord: o.landlord || "", landlordPhone: o.landlordPhone || "", collector: o.collector || "haris",
          harisName: o.harisName || "", harisPhone: o.harisPhone || "", paci: o.paci || "", flatNo: o.flatNo || "", floor: o.floor || "", block: o.block || "", plot: o.plot || "",
          use: o.use || "Staff housing", tenant: o.tenant || "", tenantRep: o.tenantRep || "", landlordRep: o.landlordRep || "", landlordCid: o.landlordCid || "", ctRent: r3(o.ctRent),
          notice: num(o.notice) || 1, util: o.util || "landlord", dueDay: num(o.dueDay) || 1, payHow: o.payHow || "cheque", bank: o.bank || "", start: o.start || "", end: o.end || "",
          deposit: r3(o.deposit), from: SEED_FROM, note: "", photoIds: [], rates: [{ from: SEED_FROM, amount: r3(o.rent) || 300 }], staff: [], staffNames: {}, others: [], active: true, notified: [],
          at: Date.now(), by: me().name || "", byUid: me().uid, updatedAt: Date.now(), updatedBy: me().name || "", history: [hist("Added from the rent contract · " + kd3(r3(o.rent) || 300) + " KD a month from " + monName(SEED_FROM))] };
        tx.set(ref, p); tx.set(cfg, { seeded: true }, { merge: true }); return true;
      });
    }).then(function (made) { R.seeding = false; if (made) A.toast("🏠 " + o.name + " added – mark each month’s rent as paid"); }).catch(function () { R.seeding = false; });
  }
  var SEED_FROM = "2026-12";
  /** 8.9.90 payment receipt PDF (rent or one extra) with the proof photos – download / share */
  function rcptPdf(p, ym, xid) {
    var q = payOf(p, ym) || {}, x = xid ? ((q.extras || []).filter(function (z) { return z.id === xid; })[0] || {}) : q;
    var jsPDF = window.jspdf.jsPDF, doc = new jsPDF({ unit: "mm", format: "a4" }), M = 16, W = 210 - 2 * M, RED = [200, 16, 46];
    var ref = "RENT-" + ym.replace("-", "") + "-" + (p.name || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase();
    if (xid) ref += "-X" + ((q.extras || []).map(function (z) { return z.id; }).indexOf(xid) + 1);
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 10, 42, 42 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (er) {} }
    doc.setTextColor.apply(doc, RED); doc.setFont("helvetica", "bold"); doc.setFontSize(17); doc.text("PAYMENT RECEIPT", 210 - M, 17, { align: "right" });
    doc.setFontSize(9.5); doc.setTextColor(90); doc.setFont("helvetica", "normal");
    doc.text((xid ? "Accommodation – extra payment" : "Accommodation rent") + "  ·  " + ref, 210 - M, 23, { align: "right" });
    doc.text(((A.C || {}).companyName || "EZ Storage") + "  ·  made " + sd(A.today()), 210 - M, 28, { align: "right" });
    doc.setDrawColor.apply(doc, RED); doc.setLineWidth(0.8); doc.line(M, 34, 210 - M, 34);
    var amt = num(x.amount), y = 44;
    doc.setFillColor(252, 238, 240); doc.roundedRect(M, y - 6, W, 22, 3, 3, "F");
    doc.setTextColor(60); doc.setFontSize(9); doc.text("AMOUNT PAID", M + 5, y); doc.setTextColor.apply(doc, RED); doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.text(kd3(amt) + " KD", M + 5, y + 9);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(80); doc.text(doc.splitTextToSize(A.P.kdWords ? A.P.kdWords(amt) : "", W / 2), 210 - M - 5, y, { align: "right" });
    y += 24;
    var rows = [["Accommodation", p.name || ""], ["Address", addrLine(p) || p.area || ""], ["For", xid ? (XK[x.kind] || "Extra").replace(/^\S+\s/, "") + (x.what ? " – " + x.what : "") + " (" + monName(ym) + ")" : "Rent for " + monName(ym) + (num(q.due) && amt < num(q.due) - 0.0005 ? "  (part of " + kd3(q.due) + " KD)" : "")],
      ["Paid on", sd(x.paidOn)], ["Payment mode", (METHODS[x.method] || x.method || "").replace(/^\S+\s/, "") + (x.chequeNo ? " · cheque no. " + x.chequeNo : "") + (x.bank ? " · " + x.bank : "") + (x.chequeDate && x.chequeDate !== x.paidOn ? " · dated " + sd(x.chequeDate) : "") + (x.ref ? " · ref " + x.ref : "")],
      ["Paid to", (xid ? x.paidTo || "" : q.paidTo || collText(p)) || ""], ["Their mobile", xid ? "" : q.paidPhone || ""], ["Receipt no.", (x.rcptNo || "") + (x.rcptDate ? "  (" + sd(x.rcptDate) + ")" : "")],
      ["Handed over by", x.handedBy || ""], ["Note", x.note || ""], ["Recorded by", (x.by || "") + (x.at ? "  ·  " + sd(new Date(x.at).toISOString().slice(0, 10)) : "")], ["Proof attached", (x.photoIds || []).length ? (x.photoIds || []).length + " photo(s) – next page" : "None"]].filter(function (r) { return r[1]; });
    doc.setFontSize(10);
    rows.forEach(function (r, i) {
      var t = doc.splitTextToSize(String(r[1]), W - 52), h = Math.max(8, t.length * 4.6 + 3.5);
      if (i % 2 === 0) { doc.setFillColor(247, 247, 249); doc.rect(M, y, W, h, "F"); }
      doc.setTextColor(110); doc.setFont("helvetica", "normal"); doc.text(r[0], M + 3, y + 5.4);
      doc.setTextColor(r[0] === "Proof attached" && r[1] === "None" ? 200 : 25, 25, 25); doc.setFont("helvetica", "bold"); doc.text(t, M + 50, y + 5.4); y += h;
    });
    y += 14; doc.setDrawColor(150); doc.setLineWidth(0.3); doc.line(M, y + 18, M + 70, y + 18); doc.line(210 - M - 70, y + 18, 210 - M, y + 18);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(90); doc.text("Received by (signature)", M, y + 23); doc.text("For " + ((A.C || {}).companyName || "EZ Storage") + " – stamp", 210 - M - 70, y + 23);
    if (A.P.coStamp) A.P.coStamp(doc, 210 - M - 35, y + 8, 26);
    return Promise.all((x.photoIds || []).map(loadPhoto)).then(function (ph) {
      ph.filter(Boolean).forEach(function (d, i) {
        doc.addPage(); doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor.apply(doc, RED); doc.text("PROOF " + (i + 1) + " · " + ref, M, 16);
        try { var ip = doc.getImageProperties(d), k = Math.min(W / ip.width, 250 / ip.height); doc.addImage(d, M + (W - ip.width * k) / 2, 22, ip.width * k, ip.height * k); } catch (er) {}
      });
      return { blob: doc.output("blob"), name: "Payment receipt " + ref + ".pdf", ref: ref };
    });
  }
  function rcptSheet(pid, ym, xid) {
    var p = place(pid); if (!p) return;
    A.sheet('<h2>🧾 Payment receipt</h2><p class="sub" style="margin:-4px 0 10px">' + e(p.name) + " · " + e(monName(ym)) + (xid ? " · extra payment" : "") + " – PDF with the payment details and the attached proof.</p>" +
      '<div class="btn-row"><button class="btn" id="rc-dl">⬇ Download PDF</button>' + (A.canShare() ? '<button class="btn primary" id="rc-sh">↗ Share</button>' : "") + "</div>" +
      '<div class="btn-row"><button class="btn" data-close>Close</button></div>', function (el, close) {
      function go(share) { A.toast("Making the PDF…"); rcptPdf(p, ym, xid).then(function (r) { if (share) A.shareFile(r.blob, r.name, "Payment receipt " + r.ref).catch(function () {}); else A.saveFile(r.blob, r.name); close(); }).catch(function () { A.toast("Couldn't make the PDF"); }); }
      el.querySelector("#rc-dl").onclick = function () { go(false); };
      var sh = el.querySelector("#rc-sh"); if (sh) sh.onclick = function () { go(true); };
    });
  }
  function ensure() { if (owner() && !R.dataOn) { R.ok = true; watchData(); } }
  /** everyone who may see the rent (owners + allowed people) – for the pop-ups */
  function team() {
    var l = (A.ownerUids ? A.ownerUids() : []).concat((R.cfg && R.cfg.uids) || []);
    if (A.st.owner && !A.st.owner.hidden && A.st.owner.uid) l.push(A.st.owner.uid);
    return l.filter(function (x, i) { return x && l.indexOf(x) === i; });
  }
  /** pop-ups: 3 days before the due day, overdue, contract ending within 60 / 30 days – once each (kept in rentplaces.notified) */
  function notify() {
    if (!R.loaded || R.notifyRan === A.today()) return;
    R.notifyRan = A.today();
    var to = team(); if (!to.length) return;
    R.places.forEach(function (p) {
      if (p.active === false) return;
      var sent = p.notified || [], add = [];
      var cur = unpaid(p).filter(function (x) { return x.s.state === "soon" || x.s.state === "over" || x.s.state === "part"; });
      cur.forEach(function (x) {
        var lvl = x.s.state === "over" ? "over" : "soon", tag = x.ym + "|" + lvl;
        if (sent.indexOf(tag) >= 0 || add.indexOf(tag) >= 0) return;
        add.push(tag);
        A.ping(to.concat([me().uid]).filter(function (v) { return v !== me().uid; }), {
          title: lvl === "over" ? "⛔ Rent overdue: " + p.name : "🏠 Rent due soon: " + p.name,
          body: monName(x.ym) + " rent " + kd3(x.s.left) + " KD – due " + A.fmtDate(x.s.dd) + " · to " + collText(p),
          href: "#/rent", prio: lvl === "over" ? "high" : ""
        });
      });
      var cl = contractLeft(p);
      if (cl != null && cl <= END_WARN) {
        var lv = cl < 0 ? "ended" : cl <= 30 ? "30" : "60", tg = "end|" + p.end + "|" + lv;
        if (sent.indexOf(tg) < 0) {
          add.push(tg);
          A.ping(to.filter(function (v) { return v !== me().uid; }), { title: "📄 Rent contract " + (cl < 0 ? "ended" : "ends in " + cl + " days") + ": " + p.name, body: "Contract end " + A.fmtDate(p.end) + (p.landlord ? " · " + toEn(p.landlord) : "") + " – renew or give notice.", href: "#/rent/p/" + p.id, prio: cl <= 30 ? "high" : "" });
        }
      }
      if (add.length) db().collection("rentplaces").doc(p.id).update({ notified: FV().arrayUnion.apply(null, add) }).catch(function () {});
    });
  }

  /* ---------- views ---------- */
  function monthTotals(ym) {
    var t = { due: 0, paid: 0, left: 0, n: 0, over: 0, people: 0, extra: 0 };
    R.places.forEach(function (p) { t.extra += extraSum(p, ym); if (!inMonth(p, ym)) return; var s = stateOf(p, ym); t.n++; t.due += s.due; t.paid += s.paid; t.left += s.left; if (s.state === "over") t.over++; t.people += people(p); });
    t.extra = r3(t.extra); t.all = r3(t.due + t.extra);
    return t;
  }
  function hero() {
    var ym = R.ym, t = monthTotals(ym);
    return '<div class="cm-hero rn-hero"><div class="cm-h1"><span>🏠 Accommodation rent</span><em>🔒 ' + (owner() ? "EZ Management + people you allow" : "Confidential") + "</em></div>" +
      '<div class="cm-mon"><button class="cm-nav" data-rn="prev" aria-label="Previous month">‹</button><b>' + e(monName(ym)) + '</b><button class="cm-nav" data-rn="next" aria-label="Next month">›</button></div>' +
      '<div class="cm-big">' + kd3(t.due) + ' <small>KD rent</small></div><div class="cm-st">' + (t.n ? t.n + " accommodation" + (t.n === 1 ? "" : "s") + " · " + t.people + " staff living" : "No accommodation yet") + (t.over ? " · ⛔ " + t.over + " overdue" : "") + "</div>" +
      (t.extra ? '<div class="cm-st rn-xtot">➕ Extras ' + kd3(t.extra) + " KD · <b>Total spent " + kd3(t.all) + " KD</b></div>" : "") +
      '<div class="cm-k"><div><small>Paid</small><b>' + kd3(t.paid) + '</b></div><div><small>Still to pay</small><b>' + kd3(t.left) + '</b></div><div><small>Places</small><b>' + t.n + '</b></div><div><small>Per person</small><b>' + (t.people ? kd3(t.due / t.people) : "—") + "</b></div></div></div>";
  }
  function tabs() {
    var t = [["month", "📅 Month"], ["places", "🏠 Accommodations"], ["year", "📊 Year"]];
    if (owner()) t.push(["access", "🔒 Access"]);
    return '<div class="chips cm-tabs">' + t.map(function (x) { return '<button class="chip' + (R.tab === x[0] ? " on" : "") + '" data-rn="tab" data-v="' + x[0] + '">' + x[1] + "</button>"; }).join("") + "</div>";
  }
  // who collects the rent: in Kuwait usually the building's Haris (guard / caretaker)
  var COLL = { haris: "🛡️ Haris (building guard)", landlord: "👤 Landlord", office: "🏢 Real estate office" };
  function collOf(p) { return p.collector || (p.harisName || p.harisPhone ? "haris" : "landlord"); }
  function collName(p) { var c = collOf(p); return c === "haris" ? toEn(p.harisName) : toEn(p.landlord); }
  function collPhone(p) { var c = collOf(p); return c === "haris" ? p.harisPhone || "" : p.landlordPhone || ""; }
  function collText(p) { var c = collOf(p), n = collName(p); return (c === "haris" ? "Haris" : c === "office" ? "Real estate office" : "Landlord") + (n ? " " + n : ""); }
  var FLOORS = { "الارضي": "Ground", "الأرضي": "Ground", "الاول": "1st", "الأول": "1st", "الثاني": "2nd", "الثالث": "3rd", "الرابع": "4th", "الخامس": "5th", "السادس": "6th", "السابع": "7th", "الثامن": "8th", "التاسع": "9th", "العاشر": "10th", "الميزانين": "Mezzanine", "السرداب": "Basement" };
  function addrLine(p) {
    return [p.flatNo ? "Flat " + p.flatNo : "", p.floor ? p.floor + (/^\d/.test(p.floor) ? " floor" : /floor/i.test(p.floor) ? "" : " floor") : "", p.block ? "Block " + p.block : "", p.plot ? "Plot " + p.plot : "", p.paci ? "PACI " + p.paci : ""].filter(Boolean).join(" · ");
  }
  /** reads the standard Kuwaiti rent contract (Arabic Word file) → fields */
  function parseContract(t) {
    t = String(t || "").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ");
    var o = {}, m, d2 = function (d, mo, y) { return y + "-" + ("0" + mo).slice(-2) + "-" + ("0" + d).slice(-2); }, ar = function (x) { return String(x).replace(/[٠-٩]/g, function (c) { return "٠١٢٣٤٥٦٧٨٩".indexOf(c); }); };
    t = ar(t);
    if ((m = /(?:الساده|السادة)\s*[:：]\s*([^\n]{3,})/.exec(t))) o.landlord = m[1].trim();
    if ((m = /(?:وتمثلها|ويمثلها)\s*(?:السيدة|السيد)?\s*[:：]\s*(.+?)\s+الرقم المدن[ىي]\s*[:：]\s*(\d{8,12})/.exec(t))) { o.landlordRep = m[1].trim(); o.landlordCid = m[2]; }
    if ((m = /ثانيا\s*[:：]?\s*\n?\s*(?:الساده|السادة)\s*[:：]\s*\n?\s*([^\n]{3,})/.exec(t))) o.tenant = m[1].replace(/[،,]\s*$/, "").trim();
    if ((m = /ويمثل(?:ها|ه)\s*(?:ف[ىي])?\s*هذا العقد\s*([^\n]+)/.exec(t))) o.tenantRep = m[1].replace(/^(?:ال)?(?:شيخ|سيد|السيد|الشيخ)\s*\/?\s*/, "").replace(/^\/\s*/, "").trim();
    if ((m = /شق[هة]\s*رقم\s*(\d+)/.exec(t))) o.flatNo = m[1];
    if ((m = /الرقم الال[يى]\s*\(?\s*(\d{5,})/.exec(t))) o.paci = m[1];
    if ((m = /بالدور\s+(\S+)/.exec(t))) o.floor = FLOORS[m[1]] || m[1];
    if ((m = /منطقة\s+([^–\-،,\n]+?)\s*[–\-]\s*قطعة\s*(.+?)\s*[–\-]\s*قسيمة\s*(\d+)/.exec(t))) { o.area = areaEn(m[1].trim()); o.block = m[2].replace(/\s+/g, "").replace(/أ|ا/g, "A").replace(/ب/g, "B").replace(/ج/g, "C").replace(/د/g, "D").trim(); o.plot = m[3]; }
    if ((m = /لاستعمال[هها]*\s*["“]?([^"”.\n]+)/.exec(t))) o.use = /سكن/.test(m[1]) ? "Staff housing" : m[1].trim();
    if ((m = /تبدأ\s*في\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})\s*وتنتهي\s*في\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})/.exec(t))) { o.start = d2(m[1], m[2], m[3]); o.end = d2(m[4], m[5], m[6]); }
    if ((m = /([\d.,]+)\s*د\.?\s*ك\.?\s*شهري/.exec(t))) o.ctRent = Number(m[1].replace(/,/g, ""));
    if ((m = /التأمين[\s\S]{0,120}?وقدره\s*([\d.,]+)\s*د/.exec(t))) o.deposit = Number(m[1].replace(/,/g, ""));
    if (/أول كل شهر/.test(t)) o.dueDay = 1;
    if ((m = /قبل انتهاء[^.]{0,80}?ب(شهر واحد|شهرين|ثلاثة أشهر|(\d+)\s*(?:شهر|أشهر))/.exec(t))) o.notice = m[2] ? Number(m[2]) : m[1] === "شهرين" ? 2 : m[1] === "ثلاثة أشهر" ? 3 : 1;
    if (/يتحمل الطرف الا?ول قيمة استهلاك الكهرباء/.test(t.replace(/أ/g, "ا"))) o.util = "landlord"; else if (/يتحمل الطرف الثان[يى] قيمة استهلاك الكهرباء/.test(t)) o.util = "us";
    ["landlord", "landlordRep", "tenant", "tenantRep"].forEach(function (k) { if (o[k]) o[k] = toEn(o[k]); });
    if (o.area) o.area = toEn(o.area);
    return o;
  }
  var AREAS = { "مهبولة": "Mahboula", "فنطاس": "Fintas", "ابو حليفة": "Abu Halifa", "أبو حليفة": "Abu Halifa", "منقف": "Mangaf", "فحيحيل": "Fahaheel", "صباحية": "Sabahiya", "رقة": "Riqqa", "جليب الشيوخ": "Jleeb Al-Shuyoukh", "جليب": "Jleeb Al-Shuyoukh", "خيطان": "Khaitan", "فروانية": "Farwaniya", "حولي": "Hawalli", "سالمية": "Salmiya", "شويخ": "Shuwaikh", "احمدي": "Ahmadi", "أحمدي": "Ahmadi", "مرقاب": "Mirqab", "شرق": "Sharq", "جهراء": "Jahra", "صليبية": "Sulaibiya", "عارضية": "Ardiya", "اندلس": "Andalus", "رابية": "Rabiya", "صبحان": "Subhan", "عديلية": "Adailiya", "ري": "Rai", "شعيبة": "Shuaiba", "صباح السالم": "Sabah Al-Salem", "مسيلة": "Messila", "عقيلة": "Egaila" };
  function areaEn(a) { var k = String(a || "").replace(/^ال/, "").trim(); return AREAS[k] || AREAS[a] || a; }
  /** Arabic names / company names → English (known words first, then letter by letter) */
  var PHR = [["للتخزين في المستودعات", "Warehousing"], ["لتشييد المباني", "Building Construction"], ["للتجارة العامة والمقاولات", "General Trading & Contracting"], ["للتجارة العامة", "General Trading"], ["العقارية", "Real Estate"], ["للعقارات", "Real Estate"], ["عبد الله", "Abdullah"], ["عبد ال", "Abdul-"]];
  var WORDS = { "شركة": "", "شركه": "", "مؤسسة": "", "ايزي": "Easy", "إيزي": "Easy", "جلوبال": "Global", "ستوريج": "Storage", "البنت": "Al Bint", "المصرية": "Al Masriya", "المصريه": "Al Masriya", "ذ.م.م": "W.L.L.", "ش.م.ك": "K.S.C.",
    "محمد": "Mohammed", "احمد": "Ahmed", "أحمد": "Ahmed", "الاحمد": "Al-Ahmad", "الأحمد": "Al-Ahmad", "خالد": "Khaled", "الخالد": "Al-Khaled", "الصباح": "Al-Sabah", "ابراهيم": "Ibrahim", "إبراهيم": "Ibrahim", "نبوية": "Nabawiya", "نبويه": "Nabawiya",
    "البندارى": "Al-Bandari", "البنداري": "Al-Bandari", "علي": "Ali", "على": "Ali", "عبدالله": "Abdullah", "عبد الله": "Abdullah", "حسن": "Hassan", "حسين": "Hussain", "مصطفى": "Mustafa", "يوسف": "Yousef", "سالم": "Salem", "سعد": "Saad",
    "فهد": "Fahad", "ناصر": "Nasser", "جاسم": "Jassim", "صالح": "Saleh", "عمر": "Omar", "فاطمة": "Fatima", "مريم": "Mariam", "سارة": "Sara", "عادل": "Adel", "طارق": "Tareq", "وليد": "Waleed", "سليمان": "Sulaiman", "عبدالرحمن": "Abdulrahman",
    "عبدالعزيز": "Abdulaziz", "عبدالرحمن": "Abdulrahman", "المطيري": "Al-Mutairi", "العنزي": "Al-Enezi", "العجمي": "Al-Ajmi", "الرشيدي": "Al-Rashidi", "الشمري": "Al-Shammari", "الكندري": "Al-Kandari", "الهاجري": "Al-Hajri", "محمود": "Mahmoud", "بدر": "Badr", "منصور": "Mansour", "الدوسري": "Al-Dosari", "الخليج": "Al-Khaleej", "النور": "Al-Noor", "الكويت": "Kuwait", "الكويتية": "Kuwaiti", "المتحدة": "United", "الوطنية": "National", "الدولية": "International", "للنقل": "Transport", "والتخزين": "& Storage" };
  var TL = { "ا": "a", "أ": "a", "إ": "i", "آ": "a", "ء": "", "ؤ": "u", "ئ": "i", "ب": "b", "ت": "t", "ث": "th", "ج": "j", "ح": "h", "خ": "kh", "د": "d", "ذ": "dh", "ر": "r", "ز": "z", "س": "s", "ش": "sh", "ص": "s", "ض": "d", "ط": "t", "ظ": "z", "ع": "a", "غ": "gh", "ف": "f", "ق": "q", "ك": "k", "ل": "l", "م": "m", "ن": "n", "ه": "h", "ة": "a", "و": "w", "ي": "i", "ى": "a", "ـ": "" };
  function tlWord(w) {
    var pre = "";
    if (/^ال/.test(w) && w.length > 3) { pre = "Al-"; w = w.slice(2); }
    var o = "";
    for (var i = 0; i < w.length; i++) {
      var c = w[i], t = TL[c];
      if (t == null) { o += c; continue; }
      if (c === "و") t = i === 0 ? "w" : /[aiu]$/.test(o) ? "w" : "o";
      if (c === "ي") t = i === 0 ? "y" : i === w.length - 1 ? "i" : /[aiu]$/.test(o) ? "y" : "ee";
      o += t;
    }
    o = o.replace(/aa+/g, "a");
    return pre + (o.charAt(0).toUpperCase() + o.slice(1));
  }
  function hasAr(s) { return /[؀-ۿ]/.test(String(s || "")); }
  function toEn(s) {
    s = String(s || "").trim(); if (!hasAr(s)) return s;
    var co = /^(?:شركة|شركه)\s/.test(s);
    PHR.forEach(function (p) { s = s.split(p[0]).join(" " + p[1] + " "); });
    var out = s.split(/\s+/).map(function (w) {
      if (!w) return ""; if (!hasAr(w)) return w;
      var k = w.replace(/[،,.]+$/, "");
      if (WORDS[k] != null) return WORDS[k];
      if (/^ل/.test(k) && WORDS[k.slice(1)] != null) return WORDS[k.slice(1)];
      return tlWord(k);
    }).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    return co && !/\b(Co\.|W\.L\.L\.|K\.S\.C\.)$/.test(out) ? out + " Co." : out;
  }
  var UTIL = { landlord: "Landlord pays electricity & water", us: "We pay electricity & water" };
  function readFile(f) { return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = no; r.readAsDataURL(f); }); }
  function openFile(id, name) {
    A.toast("Opening…");
    db().collection("rentphotos").doc(id).get().then(function (d) {
      var x = d.exists ? d.data() : null; if (!x || !x.data) { A.toast("File not found"); return; }
      if (/^data:image\//.test(x.data)) { A.photoViewer(x.data, name || "Contract"); return; }
      fetch(x.data).then(function (r) { return r.blob(); }).then(function (b) {
        var fn = name || x.name || "contract";
        if (A.canShare() && navigator.canShare && navigator.canShare({ files: [new File([b], fn, { type: b.type })] })) A.sheet("<h2>📎 " + e(fn) + '</h2><div class="btn-row"><button class="btn" id="rn-fd">⬇ Download</button><button class="btn primary" id="rn-fs">↗ Share / open</button></div>', function (el, close) {
          el.querySelector("#rn-fd").onclick = function () { A.saveFile(b, fn); close(); };
          el.querySelector("#rn-fs").onclick = function () { A.shareFile(b, fn, fn).catch(function () {}); close(); };
        }); else A.saveFile(b, fn);
      });
    }).catch(function (er) { A.toast(errText(er)); });
  }
  function contractCard(p, r, row) {
    var has = p.paci || p.flatNo || p.landlordRep || p.tenant || p.ctRent || p.cfile;
    var diff = p.ctRent > 0 && Math.abs(p.ctRent - r) > 0.0005 ? '<div class="rn-ctdiff">Contract says <b>' + kd3(p.ctRent) + " KD</b> · we pay <b>" + kd3(r) + " KD</b> (" + (r > p.ctRent ? "+" : "") + kd3(r - p.ctRent) + " KD a month)</div>" : "";
    var nd = p.end ? addDays(p.end, -30 * num(p.notice || 1)) : "";
    return '<div class="card stack rn-ct"><div class="eyebrow">📄 Contract</div>' + (has ? "" : '<p class="sub" style="margin:0">Not filled yet – tap ✏️ Edit and choose the contract file (a Word contract fills the details by itself).</p>') +
      (addrLine(p) ? '<div class="rn-ctad">🏠 ' + e(addrLine(p)) + (p.area ? " · " + e(p.area) : "") + "</div>" : "") +
      row("Use", e(p.use || "")) + row("Landlord", e(toEn(p.landlord))) + row("Landlord's representative", e([toEn(p.landlordRep), p.landlordCid ? "Civil ID " + p.landlordCid : ""].filter(Boolean).join(" · "))) +
      row("Tenant", e(toEn(p.tenant))) + row("Signed for us by", e(toEn(p.tenantRep))) +
      row("Rent in contract", p.ctRent ? kd3(p.ctRent) + " KD a month" + (p.dueDay ? ", due on the " + num(p.dueDay) + ordinal(num(p.dueDay)) : "") : "") + diff +
      row("Electricity & water", e(p.util ? UTIL[p.util] : "")) +
      row("Period", p.start ? e(A.fmtDate(p.start) + " → " + (p.end ? A.fmtDate(p.end) : "…")) + " · renews by itself" : "") +
      row("To leave", p.end ? "Tell them in writing before <b>" + e(A.fmtDate(nd)) + "</b> (" + num(p.notice || 1) + " month" + (num(p.notice || 1) > 1 ? "s" : "") + " notice)" : "") +
      (p.cfile ? '<button class="btn small" data-rn="cfile" data-v="' + e(p.id) + '">📎 ' + e(p.cfile.name) + "</button>" : "") + "</div>";
  }
  function addDays(d, n) { var x = new Date(d + "T12:00:00"); x.setDate(x.getDate() + n); return x.getFullYear() + "-" + ("0" + (x.getMonth() + 1)).slice(-2) + "-" + ("0" + x.getDate()).slice(-2); }
  function telBtn(ph, lbl) { return ph ? '<a class="btn small" href="tel:' + e(ph.replace(/[^\d+]/g, "")) + '">📞 ' + lbl + "</a>" : ""; }
  function payLine(s) {
    var p = s.pay; if (!p || !num(p.amount)) return "";
    return '<div class="rn-paid">✅ ' + kd3(p.amount) + " KD paid " + e(A.fmtDate(p.paidOn)) + " · " + e(METHODS[p.method] || p.method || "") +
      (p.method === "cheque" && p.chequeNo ? " no. " + e(p.chequeNo) + (p.bank ? " (" + e(p.bank) + ")" : "") + (p.chequeDate && p.chequeDate !== p.paidOn ? " dated " + e(A.fmtDate(p.chequeDate)) : "") : "") +
      (p.method === "transfer" && p.ref ? " · ref " + e(p.ref) : "") + (p.method === "cash" && p.handedBy ? " · handed by " + e(p.handedBy) : "") + (p.paidTo ? " · to " + e(p.paidTo) + (p.paidPhone ? " (" + e(p.paidPhone) + ")" : "") : "") + (p.rcptNo ? " · 🧾 receipt " + e(p.rcptNo) + (p.rcptDate ? " (" + e(A.fmtDate(p.rcptDate)) + ")" : "") : "") +
      ((p.photoIds || []).length ? ' · <button class="link" data-rn="rcpt" data-v="' + e(p.id) + '">📷 Proof (' + p.photoIds.length + ")</button>" : "") + ' · <button class="link" data-rn="rpdf" data-v="' + e(p.placeId) + '" data-ym="' + e(p.ym) + '">🧾 Receipt PDF</button>' + (p.note ? "<br><i>" + e(p.note) + "</i>" : "") + "</div>";
  }
  function viewMonth() {
    var ym = R.ym, list = R.places.filter(function (p) { return inMonth(p, ym); });
    var add = '<div class="row cm-acts"><button class="btn small primary" data-rn="place">+ Add accommodation</button></div>';
    if (!R.places.length) return '<div class="card empty"><b>No accommodation yet</b>Tap “+ Add accommodation”: name, who collects the rent (Haris / landlord), monthly rent, the day it is due and who lives there. After that the app makes every month’s rent by itself.</div>' + add;
    // earlier months still not paid
    var back = [];
    R.places.forEach(function (p) { unpaid(p).forEach(function (x) { if (x.ym < ym) back.push({ p: p, ym: x.ym, s: x.s }); }); });
    var bh = back.length ? '<div class="card rn-back"><b>⛔ Not paid from earlier months: ' + back.length + " · " + kd3(back.reduce(function (a, x) { return a + x.s.left; }, 0)) + " KD</b>" +
      back.map(function (x) { return '<button class="rn-bk" data-rn="goym" data-v="' + x.ym + '"><span>' + e(x.p.name) + " · " + e(monName(x.ym)) + "</span><b>" + kd3(x.s.left) + " KD</b></button>"; }).join("") + "</div>" : "";
    if (!list.length) return bh + '<div class="card empty"><b>No rent in ' + e(monName(ym)) + "</b>Each accommodation starts from its “Track payments from” month.</div>" + add;
    var order = { over: 0, part: 1, soon: 2, wait: 3, paid: 4 };
    list.sort(function (a, b) { return order[stateOf(a, ym).state] - order[stateOf(b, ym).state] || (a.name || "").localeCompare(b.name || ""); });
    var h = list.map(function (p) {
      var s = stateOf(p, ym), n = people(p);
      return '<div class="card rn-card rs-' + s.state + '"><div class="rn-top"><div><a class="rn-name" href="#/rent/p/' + e(p.id) + '">🏠 ' + e(p.name) + "</a>" +
        '<div class="rn-sub">' + e([p.area, "Rent to: " + collText(p)].filter(Boolean).join(" · ")) + "</div></div>" +
        '<div class="rn-amt">' + kd3(s.due) + " <small>KD</small></div></div>" +
        '<div class="rn-mid">' + pill(s) + '<span class="rn-chip">📅 Due ' + e(A.fmtDate(s.dd)) + "</span>" + '<span class="rn-chip">👥 ' + n + " living" + (n ? " · " + kd3(s.due / n) + " KD each" : "") + "</span>" +
        (p.payHow ? '<span class="rn-chip">' + e(METHODS[p.payHow] || "") + "</span>" : "") + "</div>" +
        (s.state === "part" || (s.state === "over" && s.paid) ? '<div class="rn-left">Still to pay: <b>' + kd3(s.left) + " KD</b></div>" : "") +
        payLine(s) + extrasBox(p, ym) +
        '<div class="row rn-btns">' + (s.state !== "paid" ? '<button class="btn small good" data-rn="pay" data-v="' + e(p.id) + '">💵 Mark paid</button>' : (!((s.pay || {}).photoIds || []).length ? '<button class="btn small good" data-rn="pay" data-v="' + e(p.id) + '">📎 Add proof</button>' : "") + '<button class="link" data-rn="pay" data-v="' + e(p.id) + '">✏️ Change payment</button><button class="link" data-rn="unpay" data-v="' + e(p.id) + '">Undo</button>') +
        '<button class="btn small" data-rn="extra" data-v="' + e(p.id) + '">➕ Extra payment</button>' +
        telBtn(collPhone(p), collOf(p) === "haris" ? "Haris" : collOf(p) === "office" ? "Office" : "Landlord") + "</div></div>";
    }).join("");
    var acts = '<div class="row cm-acts"><button class="btn small" data-rn="pdf">⬇ PDF</button>' + (A.canShare() ? '<button class="btn small" data-rn="share">↗ Share</button>' : "") + '<button class="btn small" data-rn="xls">⬇ Excel</button></div>';
    return bh + h + acts + add;
  }
  function extrasBox(p, ym) {
    var xs = extrasOf(p, ym); if (!xs.length) return "";
    return '<div class="rn-xs"><div class="rn-xh"><span>➕ Extras this month</span><b>' + kd3(extraSum(p, ym)) + " KD</b></div>" + xs.map(function (x) {
      return '<div class="rn-x"><span>' + e(XK[x.kind] || "✏️ Other") + (x.what ? " · " + e(x.what) : "") + '<small>' + e(A.fmtDate(x.paidOn)) + " · " + e((METHODS[x.method] || "").replace(/^\S+\s/, "")) + (x.note ? " · " + e(x.note) : "") + (x.rcptNo ? " · 🧾 " + e(x.rcptNo) : "") +
        ((x.photoIds || []).length ? ' · <button class="link" data-rn="xph" data-v="' + e(p.id) + '" data-x="' + e(x.id) + '">📷</button>' : "") + ' · <button class="link" data-rn="rpdf" data-v="' + e(p.id) + '" data-ym="' + e(ym) + '" data-x="' + e(x.id) + '">🧾 PDF</button>' + "</small></span><b>" + kd3(x.amount) +
        '</b><button class="rn-xdel" data-rn="xdel" data-v="' + e(p.id) + '" data-x="' + e(x.id) + '" aria-label="Remove">×</button></div>';
    }).join("") + '<div class="rn-xall">Rent ' + kd3(stateOf(p, ym).due) + " + extras " + kd3(extraSum(p, ym)) + " = <b>" + kd3(stateOf(p, ym).due + extraSum(p, ym)) + " KD</b></div></div>";
  }
  function endChip(p) {
    var cl = contractLeft(p); if (cl == null) return "";
    return '<span class="rn-chip' + (cl < 0 ? " bad" : cl <= END_WARN ? " warn" : "") + '">📄 Contract ' + (cl < 0 ? "ended " + A.fmtDate(p.end) : "until " + A.fmtDate(p.end) + (cl <= END_WARN ? " · " + cl + " days left" : "")) + "</span>";
  }
  function viewPlaces() {
    var h = '<div class="row cm-acts"><button class="btn small primary" data-rn="place">+ Add accommodation</button></div>';
    if (!R.places.length) return h + '<div class="card empty"><b>No accommodation yet</b></div>';
    var tot = 0, ppl = 0;
    R.places.forEach(function (p) { if (p.active !== false) { tot += rentFor(p, ymNow()); ppl += people(p); } });
    return '<div class="card rn-sum"><div><small>Rent every month</small><b>' + kd3(tot) + ' KD</b></div><div><small>Staff living</small><b>' + ppl + '</b></div><div><small>Average per person</small><b>' + (ppl ? kd3(tot / ppl) : "—") + "</b></div></div>" + h +
      R.places.map(function (p) {
        var nm = staffNames(p), r = rentFor(p, ymNow());
        return '<a class="card rn-card rn-pl' + (p.active === false ? " off" : "") + '" href="#/rent/p/' + e(p.id) + '"><div class="rn-top"><div><b class="rn-name">🏠 ' + e(p.name) + "</b>" +
          '<div class="rn-sub">' + e([p.area, collText(p)].filter(Boolean).join(" · ")) + (p.active === false ? " · stopped" : "") + '</div></div><div class="rn-amt">' + kd3(r) + " <small>KD / month</small></div></div>" +
          '<div class="rn-mid"><span class="rn-chip">📅 Due on the ' + num(p.dueDay || 1) + ordinal(num(p.dueDay || 1)) + '</span><span class="rn-chip">👥 ' + nm.length + (nm.length ? " · " + kd3(r / nm.length) + " KD each" : "") + "</span>" + endChip(p) + "</div>" +
          (nm.length ? '<div class="rn-ppl">' + nm.slice(0, 12).map(function (x) { return "<span>" + e(x) + "</span>"; }).join("") + (nm.length > 12 ? "<span>+" + (nm.length - 12) + "</span>" : "") + "</div>" : "") + "</a>";
      }).join("");
  }
  function ordinal(n) { return n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"; }
  function yearMonths() { var y = R.ym.slice(0, 4), l = []; for (var i = 1; i <= 12; i++) l.push(y + "-" + ("0" + i).slice(-2)); return l; }
  function viewYear() {
    var ms = yearMonths(), y = R.ym.slice(0, 4), tot = {}, grand = 0, paidAll = 0, xAll = 0;
    R.places.forEach(function (p) { ms.forEach(function (m) { xAll += extraSum(p, m); }); });
    var rows = R.places.filter(function (p) { return ms.some(function (m) { return inMonth(p, m); }); }).map(function (p) {
      var sum = 0;
      var cells = ms.map(function (m) {
        if (!inMonth(p, m)) return '<td class="rn-y na">–</td>';
        var s = stateOf(p, m); sum += s.due; paidAll += s.paid; tot[m] = (tot[m] || 0) + s.due;
        var cls = s.state === "paid" ? "ok" : s.state === "over" ? "bad" : s.state === "part" || s.state === "soon" ? "warn" : "";
        return '<td class="rn-y ' + cls + '" data-rn="goym" data-v="' + m + '">' + (s.state === "paid" ? "✓" : s.state === "over" ? "✗" : s.state === "part" ? "◐" : "·") + "<small>" + Math.round(s.due) + "</small></td>";
      }).join("");
      grand += sum;
      return '<tr><td class="rn-yn"><b>' + e(p.name) + '</b></td>' + cells + '<td class="r"><b>' + kd3(sum) + "</b></td></tr>";
    }).join("");
    if (!rows) return '<div class="card empty"><b>No rent in ' + y + "</b></div>";
    return '<div class="row cm-acts"><button class="btn small" data-rn="yprev">‹ ' + (Number(y) - 1) + '</button><b style="align-self:center">' + y + '</b><button class="btn small" data-rn="ynext">' + (Number(y) + 1) + " ›</button></div>" +
      '<div class="card rn-sum"><div><small>Rent in ' + y + '</small><b>' + kd3(grand) + ' KD</b></div><div><small>Paid</small><b>' + kd3(paidAll) + '</b></div><div><small>Not paid</small><b>' + kd3(grand - paidAll) + "</b></div></div>" +
      (xAll ? '<div class="card rn-sum"><div><small>➕ Extras in ' + y + '</small><b>' + kd3(xAll) + ' KD</b></div><div><small>Rent + extras</small><b>' + kd3(grand + xAll) + " KD</b></div><div></div></div>" : "") +
      '<div class="card flush table-wrap"><table class="rn-ytbl"><thead><tr><th>Accommodation</th>' + ms.map(function (m) { return "<th>" + monShort(m) + "</th>"; }).join("") + '<th class="r">Total KD</th></tr></thead><tbody>' + rows +
      '<tr class="tot"><td><b>Total</b></td>' + ms.map(function (m) { return '<td class="rn-y">' + (tot[m] ? Math.round(tot[m]) : "") + "</td>"; }).join("") + '<td class="r"><b>' + kd3(grand) + "</b></td></tr></tbody></table></div>" +
      '<p class="sub cm-note">✓ paid · ◐ part paid · ✗ overdue · · not due yet. Numbers are KD. Tap a month to open it.</p>' +
      '<div class="row cm-acts"><button class="btn small" data-rn="ypdf">⬇ Year PDF</button>' + (A.canShare() ? '<button class="btn small" data-rn="yshare">↗ Share</button>' : "") + '<button class="btn small" data-rn="yxls">⬇ Year Excel</button></div>';
  }
  function viewAccess() {
    var cf = R.cfg || {}, uids = cf.uids || [], names = cf.names || {};
    return '<div class="card"><h3 style="margin:0 0 6px">🔒 Who can see Accommodation rent</h3><p class="sub" style="margin:0 0 10px">EZ Management always. Add the people who pay or follow the rent (accounts, HR). Nobody else sees the option, and the data is locked for them.</p>' +
      (uids.length ? uids.map(function (u) { return '<div class="cm-acc"><span>👤 ' + e(names[u] || u) + '</span><button class="btn small bad" data-rn="accdel" data-v="' + e(u) + '">Remove</button></div>'; }).join("") : '<p class="sub">Only EZ Management for now.</p>') +
      '<button class="btn small primary" data-rn="accadd" style="margin-top:10px">+ Allow a person</button></div>';
  }
  function view() {
    if (!can()) return '<div class="card empty"><b>Not available</b></div>';
    ensure();
    if (!R.ym) R.ym = ymNow();
    if (!R.loaded) return '<div class="card empty"><b>Loading…</b></div>';
    var body = R.tab === "places" ? viewPlaces() : R.tab === "year" ? viewYear() : R.tab === "access" && owner() ? viewAccess() : viewMonth();
    return '<a class="link back-link" href="#/exp">← Expenses</a><div class="cm rn">' + hero() + tabs() + body + "</div>";
  }
  /** one accommodation: details, people, rent history, last 12 months */
  function viewPlace(id) {
    if (!can()) return '<div class="card empty"><b>Not available</b></div>';
    ensure();
    if (!R.loaded) return '<div class="card empty"><b>Loading…</b></div>';
    var p = place(id);
    if (!p) return '<a class="back" href="#/rent">‹ Accommodation rent</a><div class="card empty"><b>Not found</b></div>';
    var r = rentFor(p, ymNow()), nm = staffNames(p), ms = [], ym = ymNow();
    for (var i = 0; i < 12; i++) { if (inMonth(p, ym)) ms.push(ym); ym = addYm(ym, -1); }
    var row = function (k, v) { return v ? '<div class="rn-kv"><span>' + k + "</span><b>" + v + "</b></div>" : ""; };
    return '<a class="back" href="#/rent">‹ Accommodation rent</a>' +
      '<div class="cm-hero rn-hero"><div class="cm-h1"><span>🏠 ' + e(p.name) + "</span><em>" + (p.active === false ? "Stopped" : "Active") + '</em></div><div class="cm-big">' + kd3(r) + ' <small>KD / month</small></div>' +
      '<div class="cm-st">' + e([p.area, p.address].filter(Boolean).join(" · ")) + '</div><div class="cm-k"><div><small>Due day</small><b>' + num(p.dueDay || 1) + ordinal(num(p.dueDay || 1)) + '</b></div><div><small>Living</small><b>' + nm.length + '</b></div><div><small>Per person</small><b>' + (nm.length ? kd3(r / nm.length) : "—") + '</b></div><div><small>Not paid</small><b>' + kd3(unpaid(p).filter(function (x) { return x.s.state !== "soon" || x.s.paid; }).reduce(function (a, x) { return a + x.s.left; }, 0)) + "</b></div></div></div>" +
      '<div class="row cm-acts"><button class="btn small primary" data-rn="place" data-v="' + e(p.id) + '">✏️ Edit</button><button class="btn small" data-rn="rate" data-v="' + e(p.id) + '">💱 Change rent</button><button class="btn small" data-rn="ppl" data-v="' + e(p.id) + '">👥 Who lives here</button>' +
      '<button class="btn small" data-rn="stop" data-v="' + e(p.id) + '">' + (p.active === false ? "▶ Start again" : "⏹ Stop (left the place)") + "</button></div>" +
      contractCard(p, r, row) +
      '<div class="card stack"><div class="eyebrow">Details</div>' + row("Rent paid to", e(COLL[collOf(p)])) + row("Haris (building guard)", e(p.harisName || "")) + row("Haris mobile", p.harisPhone ? '<a href="tel:' + e(p.harisPhone.replace(/[^\d+]/g, "")) + '">' + e(p.harisPhone) + "</a>" : "") +
      row("Landlord / owner", e(toEn(p.landlord))) + row("Landlord mobile", p.landlordPhone ? '<a href="tel:' + e(p.landlordPhone.replace(/[^\d+]/g, "")) + '">' + e(p.landlordPhone) + "</a>" : "") +
      row("Usually paid by", e(METHODS[p.payHow] || "")) + row("Bank / account", e(p.bank || "")) + row("Contract", p.start ? e(A.fmtDate(p.start) + " → " + (p.end ? A.fmtDate(p.end) : "…")) + (p.end ? "<br>" + endChip(p) : "") : p.end ? endChip(p) : "") +
      row("Deposit", p.deposit ? kd3(p.deposit) + " KD" : "") + row("Payments tracked from", e(monName(p.from || ymNow()))) + row("Note", e(p.note || "")) +
      ((p.photoIds || []).length ? '<button class="btn small" data-rn="cphotos" data-v="' + e(p.id) + '">📄 Contract photos (' + p.photoIds.length + ")</button>" : "") + "</div>" +
      '<div class="card stack"><div class="eyebrow">👥 Living here (' + nm.length + ")" + (nm.length ? " · " + kd3(r / nm.length) + " KD each" : "") + "</div>" +
      (nm.length ? '<div class="rn-ppl">' + nm.map(function (x) { return "<span>" + e(x) + "</span>"; }).join("") + "</div>" : '<p class="sub" style="margin:0">Nobody added yet – tap “👥 Who lives here”.</p>') + "</div>" +
      (rates(p).length > 1 ? '<div class="card stack"><div class="eyebrow">💱 Rent changes</div>' + rates(p).map(function (x) { return "<div>From " + e(monName(x.from)) + ": <b>" + kd3(x.amount) + " KD</b></div>"; }).join("") + "</div>" : "") +
      '<div class="section-title"><h2>Last 12 months</h2></div><div class="card flush list">' + (ms.length ? ms.map(function (m) {
        var s = stateOf(p, m);
        return '<div class="item"><div class="main"><div class="t">' + e(monName(m)) + " " + pill(s) + '</div><div class="s">Due ' + e(A.fmtDate(s.dd)) + (s.pay && num(s.pay.amount) ? " · paid " + kd3(s.pay.amount) + " KD on " + e(A.fmtDate(s.pay.paidOn)) + " · " + e(METHODS[s.pay.method] || "") + (s.pay.chequeNo ? " " + e(s.pay.chequeNo) : "") + (s.pay.ref ? " " + e(s.pay.ref) : "") : "") + (extraSum(p, m) ? " · ➕ extras " + kd3(extraSum(p, m)) + " KD (" + e(extrasOf(p, m).map(xName).join(", ")) + ")" : "") + "</div></div>" +
          '<div class="amt"><b>' + kd3(s.due) + "</b>" + (s.state !== "paid" ? '<button class="btn small good" data-rn="pay" data-v="' + e(p.id) + '" data-ym="' + m + '">Pay</button>' : (s.pay.photoIds || []).length ? '<button class="link" data-rn="rcpt" data-v="' + e(s.pay.id) + '">📷</button>' : "") + "</div></div>";
      }).join("") : '<div class="item"><div class="main">No months yet.</div></div>') + "</div>" +
      ((p.history || []).length ? '<details class="card cm-log"><summary>🗂 Record of changes (' + p.history.length + ")</summary>" + p.history.slice().reverse().map(function (x) { return "<div><b>" + e(A.fmtDate(A.dateOf(x.at))) + "</b> · " + e(x.by || "") + " – " + e(x.text || "") + "</div>"; }).join("") + "</details>" : "") +
      (A.isAdmin() && owner() ? '<p style="text-align:center;margin-top:14px"><button class="link" data-rn="pdel" data-v="' + e(p.id) + '" style="color:#c8102e">🗑 Delete this accommodation</button></p>' : "");
  }

  /* ---------- photos ---------- */
  function photoBox(ids, label) {
    return '<div class="field"><label>' + label + '</label><div class="rn-ph" id="rn-ph"></div><div class="row" style="gap:8px;flex-wrap:wrap"><label class="btn small">📷 Take photo<input type="file" accept="image/*" capture="environment" data-rnph hidden></label><label class="btn small">🖼 Choose<input type="file" accept="image/*" multiple data-rnph hidden></label></div></div>';
  }
  function wirePhotos(el, keep, max) {
    var st = { keep: (keep || []).slice(), add: [] };
    function draw() {
      var h = st.keep.map(function (id, i) { return '<div class="rn-th"><img src="' + e(R.photos[id] || "") + '" alt=""><button type="button" data-rk="' + i + '">×</button></div>'; }).join("") +
        st.add.map(function (d, i) { return '<div class="rn-th"><img src="' + e(d) + '" alt=""><button type="button" data-ra="' + i + '">×</button></div>'; }).join("");
      el.querySelector("#rn-ph").innerHTML = h || '<span class="sub">No photo yet</span>';
    }
    st.keep.forEach(function (id) { if (!R.photos[id]) loadPhoto(id).then(draw); });
    el.querySelectorAll("[data-rnph]").forEach(function (inp) {
      inp.onchange = function () {
        var fs = Array.prototype.slice.call(inp.files || []); inp.value = "";
        fs.slice(0, Math.max(0, max - st.keep.length - st.add.length)).reduce(function (pr, f) {
          return pr.then(function () { return A.compressImage(f, 1400, 320000).then(function (d) { st.add.push(d); draw(); }); });
        }, Promise.resolve()).catch(function () { A.toast("Couldn't read that photo"); });
        if (st.keep.length + st.add.length + fs.length > max) A.toast("Up to " + max + " photos");
      };
    });
    el.querySelector("#rn-ph").addEventListener("click", function (ev) {
      var b = ev.target.closest("button"); if (!b) return;
      if (b.hasAttribute("data-rk")) st.keep.splice(Number(b.getAttribute("data-rk")), 1); else st.add.splice(Number(b.getAttribute("data-ra")), 1);
      draw();
    });
    draw();
    return function save(old) {
      var gone = (old || []).filter(function (id) { return st.keep.indexOf(id) < 0; });
      return Promise.all(st.add.map(function (d) { return db().collection("rentphotos").add({ data: d, at: Date.now(), byUid: me().uid }).then(function (r) { return r.id; }); })).then(function (ids) {
        gone.forEach(function (id) { db().collection("rentphotos").doc(id).delete().catch(function () {}); });
        return st.keep.concat(ids);
      });
    };
  }
  function loadPhoto(id) {
    if (R.photos[id]) return Promise.resolve(R.photos[id]);
    return db().collection("rentphotos").doc(id).get().then(function (d) { R.photos[id] = d.exists ? d.data().data || "" : ""; return R.photos[id]; }).catch(function () { return ""; });
  }
  function showPhotos(ids, title) {
    if (!ids || !ids.length) return;
    A.toast("Opening…");
    Promise.all(ids.map(loadPhoto)).then(function (l) {
      l = l.filter(Boolean); if (!l.length) { A.toast("Photo not found"); return; }
      if (l.length === 1) { A.photoViewer(l[0], title); return; }
      A.sheet("<h2>" + e(title) + '</h2><div class="rn-gal">' + l.map(function (d, i) { return '<img src="' + e(d) + '" data-i="' + i + '" alt="">'; }).join("") + '</div><div class="btn-row"><button class="btn" data-close>Close</button></div>', function (el) {
        el.querySelector(".rn-gal").onclick = function (ev) { var im = ev.target.closest("img"); if (im) A.photoViewer(l[Number(im.getAttribute("data-i"))], title); };
      });
    });
  }

  /* ---------- sheets ---------- */
  // 8.9.89 (owner: "fill these details always by default"): New accommodation starts filled with the default details –
  // our current flat (company-level facts only here; the code is public) + what EZ Management saved last (rentcfg/main.tpl, owners / allowed people only).
  var DEF = { name: "Mahboula flat 22", rent: 300, dueDay: 1, collector: "haris", payHow: "cheque", area: "Mahboula", flatNo: "22", floor: "6th", block: "1/A", plot: "92",
    use: "Staff housing", tenant: "Easy Global Storage Warehousing Co.", landlord: "Al Bint Al Masriya Building Construction Co.", ctRent: 280, notice: 1, util: "landlord",
    start: "2026-07-01", end: "2027-06-30" };
  var TPL_KEYS = ["name", "rent", "dueDay", "collector", "harisName", "harisPhone", "payHow", "area", "address", "paci", "flatNo", "floor", "block", "plot", "use", "tenant", "tenantRep",
    "landlord", "landlordPhone", "landlordRep", "landlordCid", "ctRent", "notice", "util", "start", "end", "bank", "deposit"];
  function defaults() {
    var o = Object.assign({}, DEF), t = (R.cfg && R.cfg.tpl) || {};
    TPL_KEYS.forEach(function (k) { if (t[k] != null && t[k] !== "") o[k] = t[k]; });
    return o;
  }
  function saveTpl(o) {
    if (!A.canPeople || !A.canPeople()) return Promise.resolve();
    var t = {}; TPL_KEYS.forEach(function (k) { if (o[k] != null && o[k] !== "") t[k] = o[k]; });
    t.at = Date.now();
    return db().collection("rentcfg").doc("main").set({ tpl: t }, { merge: true }).catch(function () {});
  }
  function placeSheet(id, pre) {
    if (!id && !pre) pre = defaults();
    var p = id ? place(id) || {} : (pre || {}), r = id ? rentFor(p, ymNow()) : (p.rent || "");
    var f = function (k, lbl, v, extra) { return '<div class="field"><label>' + lbl + '</label><input id="rn-' + k + '" value="' + e(v == null ? "" : v) + '"' + (extra || "") + "></div>"; };
    var months = []; for (var i = -24; i <= 2; i++) months.push(addYm(ymNow(), i));
    var ctN = ["area", "paci", "flatNo", "floor", "block", "plot", "tenant", "landlord", "landlordRep", "start", "end"].filter(function (k) { return p[k]; }).length;
    // 8.9.88 (owner): the form is short – name, rent, due day, who gets it. The contract details are fixed data, filled once (Word upload) and folded away.
    A.sheet("<h2>" + (id ? "Edit accommodation" : "New accommodation") + '</h2><div class="stack">' +
      (pre && !id ? '<div class="rn-pre">✅ Default details are filled in – change anything that is different, then tap <b>Save</b>.</div>' : "") +
      f("nm", "Name (for example “Mahboula flat 12”)", p.name) +
      (id ? '<div class="grid2">' : '<div class="grid2">' + f("rt", "Monthly rent (KD)", r, ' inputmode="decimal"')) +
      '<div class="field"><label>Due on day</label><select id="rn-dd" data-nosearch>' + Array.apply(null, Array(28)).map(function (_, i) { return '<option value="' + (i + 1) + '"' + (num(p.dueDay || 1) === i + 1 ? " selected" : "") + ">" + (i + 1) + ordinal(i + 1) + " of the month</option>"; }).join("") + "</select></div>" +
      (id ? '<div class="field"><label>Monthly rent</label><input value="' + kd3(r) + ' KD – use 💱 Change rent" disabled></div>' : "") + "</div>" +
      '<div class="field"><label>Rent is paid to</label><div class="chips" id="rn-col">' + Object.keys(COLL).map(function (k) { return '<button type="button" class="chip' + ((id ? collOf(p) : p.collector || "haris") === k ? " on" : "") + '" data-v="' + k + '">' + COLL[k] + "</button>"; }).join("") + "</div></div>" +
      '<div class="grid2">' + f("hn", "Name (optional)", p.harisName) + f("hp", "Mobile number", p.harisPhone, ' inputmode="tel"') + "</div>" +
      '<details class="rn-more"' + '><summary>📄 Contract details' + (ctN ? " · " + ctN + " filled ✓" : " – upload the Word contract, it fills them") + '</summary><div class="stack" style="margin-top:8px">' +
      '<div class="field"><label>📎 Contract file – Word, PDF or photo (a Word contract fills the details below by itself)</label><div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><label class="btn small">📎 Choose file<input type="file" id="rn-cf" accept=".docx,.pdf,.doc,image/*,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden></label><span class="sub" id="rn-cfn">' + (p.cfile ? "📎 " + e(p.cfile.name) + ' <button type="button" class="link" id="rn-cfx">Remove</button>' : "No file yet") + "</span></div></div>" +
      '<div class="grid2">' + f("ar", "Area", p.area) + f("pc", "PACI no. (الرقم الآلي)", p.paci, ' inputmode="numeric"') + "</div>" +
      '<div class="grid2">' + f("fn", "Flat no.", p.flatNo) + f("fl", "Floor", p.floor) + "</div>" +
      '<div class="grid2">' + f("bl", "Block (قطعة)", p.block) + f("pl", "Plot (قسيمة)", p.plot) + "</div>" +
      f("ad", "Street / address (optional)", p.address) + f("us", "Use", p.use || "Staff housing") +
      f("tn", "Tenant (our company on the contract)", toEn(p.tenant), ' dir="auto"') + f("tr", "Signed for us by", toEn(p.tenantRep), ' dir="auto"') +
      '<div class="grid2">' + f("ll", "Landlord / owner / company", toEn(p.landlord), ' dir="auto"') + f("lp", "Landlord mobile (optional)", p.landlordPhone, ' inputmode="tel"') + "</div>" +
      f("lr", "Landlord's representative", toEn(p.landlordRep), ' dir="auto"') + f("lc", "Representative Civil ID", p.landlordCid, ' inputmode="numeric"') +
      '<div class="grid2">' + f("cr", "Rent written in the contract (KD)", p.ctRent || "", ' inputmode="decimal"') + f("no", "Notice to leave (months before the end)", p.notice || 1, ' inputmode="numeric"') + "</div>" +
      '<div class="grid2">' + f("cs", "Contract start", p.start, ' type="date"') + f("ce", "Contract end (reminder 60 days before)", p.end, ' type="date"') + "</div>" +
      '<div class="field"><label>Electricity & water</label><div class="chips" id="rn-ut">' + Object.keys(UTIL).map(function (k) { return '<button type="button" class="chip' + ((p.util || "landlord") === k ? " on" : "") + '" data-v="' + k + '">' + UTIL[k] + "</button>"; }).join("") + "</div></div>" +
      '<div class="field"><label>Usually paid by</label><div class="chips" id="rn-how">' + Object.keys(METHODS).map(function (k) { return '<button type="button" class="chip' + ((p.payHow || "cheque") === k ? " on" : "") + '" data-v="' + k + '">' + METHODS[k] + "</button>"; }).join("") + "</div></div>" +
      f("bk", "Bank / account / IBAN (optional)", p.bank) +
      '<div class="grid2">' + f("dp", "Deposit KD (optional)", p.deposit || "", ' inputmode="decimal"') +
      '<div class="field"><label>Track payments from</label><select id="rn-fm" data-nosearch>' + months.map(function (m) { return '<option value="' + m + '"' + ((p.from || ymNow()) === m ? " selected" : "") + ">" + monName(m) + "</option>"; }).join("") + "</select></div></div>" +
      '<p class="sub" style="margin:0">Months before “Track payments from” are not counted.</p>' +
      f("nt", "Note (optional)", p.note) + photoBox(id ? p.photoIds : [], "📄 Contract photos (up to 4)") + "</div></details>" +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="rn-go">Save</button></div></div>', function (el, close) {
      var how = p.payHow || "cheque", col = id ? collOf(p) : p.collector || "haris";
      var util = p.util || "landlord", cfile = p.cfile || null, cnew = null, cgone = false;
      el.querySelector("#rn-ut").onclick = function (ev) { var b = ev.target.closest("[data-v]"); if (!b) return; util = b.getAttribute("data-v"); Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle("on", x === b); }); };
      function cfName() { var n = el.querySelector("#rn-cfn"), c = cnew || (!cgone && cfile); n.innerHTML = c ? "📎 " + e(c.name) + ' <button type="button" class="link" id="rn-cfx">Remove</button>' : "No file yet"; var x = el.querySelector("#rn-cfx"); if (x) x.onclick = function () { cnew = null; cgone = true; cfName(); }; }
      cfName();
      el.querySelector("#rn-cf").onchange = function () {
        var file = this.files && this.files[0]; this.value = ""; if (!file) return;
        var isImg = /^image\//.test(file.type), isDocx = /\.docx$/i.test(file.name);
        if (!isImg && file.size > 650000) { A.toast("File too big (max 650 KB) – save it as a smaller PDF or take photos"); return; }
        (isImg ? A.compressImage(file, 1600, 600000) : readFile(file)).then(function (d) {
          cnew = { name: file.name, mime: file.type || (isDocx ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : ""), size: file.size, data: d }; cgone = false; cfName();
          if (!isDocx || !window.EZSheet || !EZSheet.docxText) return;
          return file.arrayBuffer().then(EZSheet.docxText).then(function (txt) {
            var o = parseContract(txt), map = { landlord: "ll", landlordRep: "lr", landlordCid: "lc", tenant: "tn", tenantRep: "tr", flatNo: "fn", paci: "pc", floor: "fl", area: "ar", block: "bl", plot: "pl", use: "us", start: "cs", end: "ce", ctRent: "cr", deposit: "dp", notice: "no" }, n = 0;
            Object.keys(map).forEach(function (k) { var inp = el.querySelector("#rn-" + map[k]); if (inp && o[k] != null && o[k] !== "" && (!inp.value || k === "use" || k === "notice")) { inp.value = o[k]; n++; } });
            if (o.dueDay) { el.querySelector("#rn-dd").value = String(o.dueDay); n++; }
            if (o.util) { util = o.util; Array.prototype.forEach.call(el.querySelector("#rn-ut").children, function (x) { x.classList.toggle("on", x.getAttribute("data-v") === util); }); }
            var rt = el.querySelector("#rn-rt"); if (rt && !rt.value && o.ctRent) rt.placeholder = "Contract: " + o.ctRent + " – type what you really pay";
            var nm = el.querySelector("#rn-nm"); if (nm && !nm.value && o.area) nm.value = o.area + (o.flatNo ? " flat " + o.flatNo : "");
            A.toast(n ? "Filled " + n + " details from the contract – please check them" : "Couldn't read details from this file – type them");
          });
        }).catch(function () { A.toast("Couldn't read that file"); });
      };
      el.querySelector("#rn-col").onclick = function (ev) { var b = ev.target.closest("[data-v]"); if (!b) return; col = b.getAttribute("data-v"); Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle("on", x === b); }); };
      el.querySelector("#rn-how").onclick = function (ev) { var b = ev.target.closest("[data-v]"); if (!b) return; how = b.getAttribute("data-v"); Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle("on", x === b); }); };
      var savePh = wirePhotos(el, id ? p.photoIds : [], 4);
      el.querySelector("#rn-go").onclick = function () {
        var g = function (k) { var x = el.querySelector("#rn-" + k); return x ? x.value.trim() : ""; };
        var d = { name: g("nm"), area: g("ar"), address: g("ad"), landlord: g("ll"), landlordPhone: g("lp"), collector: col, harisName: g("hn"), harisPhone: g("hp"),
          paci: g("pc"), flatNo: g("fn"), floor: g("fl"), block: g("bl"), plot: g("pl"), use: g("us"), tenant: g("tn"), tenantRep: g("tr"), landlordRep: g("lr"), landlordCid: g("lc"),
          ctRent: r3(g("cr")), notice: num(g("no")) || 1, util: util, dueDay: num(g("dd")) || 1, payHow: how, bank: g("bk"),
          start: g("cs"), end: g("ce"), deposit: r3(g("dp")), from: g("fm"), note: g("nt"), updatedAt: Date.now(), updatedBy: me().name || "" };
        if (!d.name) { A.toast("Type the name"); return; }
        if (R.places.some(function (q) { return q.id !== id && (q.name || "").trim().toLowerCase() === d.name.toLowerCase(); })) { A.toast("“" + d.name + "” is already saved – give this one another name"); return; }
        if (d.start && d.end && d.end < d.start) { A.toast("The contract end is before its start"); return; }
        if (!id) { var rt = num(g("rt")); if (!(rt > 0)) { A.toast("Type the monthly rent"); return; } d.rates = [{ from: d.from, amount: r3(rt) }]; }
        if (id && p.end !== d.end) d.notified = (p.notified || []).filter(function (x) { return x.indexOf("end|") !== 0; });
        var btn = this; btn.disabled = true; btn.textContent = "Saving…";
        var cfSave = cnew ? db().collection("rentphotos").add({ data: cnew.data, name: cnew.name, mime: cnew.mime, size: cnew.size, at: Date.now(), byUid: me().uid, kind: "contract" }).then(function (r) { return { id: r.id, name: cnew.name, mime: cnew.mime, size: cnew.size, at: Date.now(), by: me().name || "" }; }) : Promise.resolve(cgone ? null : cfile);
        var oldCf = id && p.cfile && p.cfile.id;
        cfSave.then(function (cf) { d.cfile = cf; if (oldCf && (!cf || cf.id !== oldCf)) db().collection("rentphotos").doc(oldCf).delete().catch(function () {}); return savePh(id ? p.photoIds : []); }).then(function (ids) {
          d.photoIds = ids;
          if (id) { d.history = FV().arrayUnion(hist("Details changed")); return db().collection("rentplaces").doc(id).update(d); }
          Object.assign(d, { staff: [], staffNames: {}, others: [], active: true, notified: [], at: Date.now(), by: me().name || "", byUid: me().uid, history: [hist("Added · " + kd3(d.rates[0].amount) + " KD a month from " + monName(d.from))] });
          return db().collection("rentplaces").add(d).then(function (ref) { id = ref.id; });
        }).then(function () { saveTpl(Object.assign({}, d, { rent: id ? rentFor(place(id) || d, ymNow()) : d.rates ? d.rates[0].amount : "" })); close(); A.toast("Saved"); if (!p.id || !place(p.id)) location.hash = "#/rent/p/" + id; }).catch(function (er) { btn.disabled = false; btn.textContent = "Save"; A.toast(errText(er)); });
      };
    });
  }
  function rateSheet(id) {
    var p = place(id); if (!p) return;
    var months = []; for (var i = -12; i <= 6; i++) months.push(addYm(ymNow(), i));
    A.sheet("<h2>💱 Change rent · " + e(p.name) + '</h2><p class="sub" style="margin:-4px 0 10px">Now ' + kd3(rentFor(p, ymNow())) + " KD a month. Months before the change keep the old rent.</p>" +
      '<div class="stack"><div class="field"><label>New monthly rent (KD)</label><input id="rn-nr" inputmode="decimal"></div><div class="field"><label>From month</label><select id="rn-nf" data-nosearch>' +
      months.map(function (m) { return '<option value="' + m + '"' + (m === addYm(ymNow(), 1) ? " selected" : "") + ">" + monName(m) + "</option>"; }).join("") + "</select></div>" +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="rn-ngo">Save</button></div></div>', function (el, close) {
      el.querySelector("#rn-ngo").onclick = function () {
        var a = num(el.querySelector("#rn-nr").value), fm = el.querySelector("#rn-nf").value;
        if (!(a > 0)) { A.toast("Type the new rent"); return; }
        var rs = rates(p).filter(function (x) { return x.from !== fm; }).concat([{ from: fm, amount: r3(a) }]);
        db().collection("rentplaces").doc(id).update({ rates: rs, updatedAt: Date.now(), history: FV().arrayUnion(hist("Rent " + kd3(a) + " KD from " + monName(fm))) })
          .then(function () { close(); A.toast("Rent changed"); }).catch(function (er) { A.toast(errText(er)); });
      };
    });
  }
  function pplSheet(id) {
    var p = place(id); if (!p) return;
    var cur = (p.staff || []).slice(), elsewhere = {};
    R.places.forEach(function (x) { if (x.id !== id && x.active !== false) (x.staff || []).forEach(function (u) { elsewhere[u] = x.name; }); });
    var us = (A.st.users || []).filter(function (u) { return !u.pending && (u.active !== false || cur.indexOf(u.uid) >= 0); }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    A.sheet("<h2>👥 Who lives in " + e(p.name) + '</h2><div class="stack"><input id="rn-ps" placeholder="🔍 Search a name" autocomplete="off">' +
      '<div class="rn-plist">' + us.map(function (u) { return '<label class="rn-pr" data-n="' + e((u.name || u.email || "").toLowerCase()) + '"><input type="checkbox" value="' + e(u.uid) + '"' + (cur.indexOf(u.uid) >= 0 ? " checked" : "") + "> <span>" + e(u.name || u.email) + (elsewhere[u.uid] ? ' <small>· now in ' + e(elsewhere[u.uid]) + "</small>" : "") + (u.active === false ? " <small>(turned off)</small>" : "") + "</span></label>"; }).join("") + "</div>" +
      '<div class="field"><label>Others without the app (one name per line)</label><textarea id="rn-po" rows="3">' + e((p.others || []).join("\n")) + "</textarea></div>" +
      '<p class="sub" style="margin:0" id="rn-pc"></p><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="rn-pgo">Save</button></div></div>', function (el, close) {
      function count() {
        var n = el.querySelectorAll(".rn-plist input:checked").length + el.querySelector("#rn-po").value.split("\n").filter(function (x) { return x.trim(); }).length, r = rentFor(p, ymNow());
        el.querySelector("#rn-pc").innerHTML = "<b>" + n + "</b> living · " + (n ? "<b>" + kd3(r / n) + " KD</b> each" : "");
      }
      el.querySelector("#rn-ps").oninput = function () { var q = this.value.toLowerCase().trim(); el.querySelectorAll(".rn-pr").forEach(function (x) { x.hidden = q && x.getAttribute("data-n").indexOf(q) < 0; }); };
      el.addEventListener("change", count); el.querySelector("#rn-po").oninput = count; count();
      el.querySelector("#rn-pgo").onclick = function () {
        var ids = Array.prototype.map.call(el.querySelectorAll(".rn-plist input:checked"), function (x) { return x.value; }), nm = {};
        ids.forEach(function (u) { var x = us.filter(function (y) { return y.uid === u; })[0]; nm[u] = (x && (x.name || x.email)) || ""; });
        var others = el.querySelector("#rn-po").value.split("\n").map(function (x) { return x.trim(); }).filter(Boolean);
        var moved = ids.filter(function (u) { return elsewhere[u]; });
        var ops = [db().collection("rentplaces").doc(id).update({ staff: ids, staffNames: nm, others: others, updatedAt: Date.now(), history: FV().arrayUnion(hist("Living here: " + (ids.length + others.length) + " people")) })];
        // a person lives in one place: take them off the other accommodation
        R.places.forEach(function (x) { if (x.id === id) return; var keep = (x.staff || []).filter(function (u) { return moved.indexOf(u) < 0; }); if (keep.length !== (x.staff || []).length) ops.push(db().collection("rentplaces").doc(x.id).update({ staff: keep, history: FV().arrayUnion(hist("Moved to " + p.name + ": " + moved.filter(function (u) { return (x.staff || []).indexOf(u) >= 0; }).map(function (u) { return nm[u]; }).join(", "))) })); });
        Promise.all(ops).then(function () { close(); A.toast("Saved"); }).catch(function (er) { A.toast(errText(er)); });
      };
    });
  }
  function paySheet(id, ym) {
    var p = place(id); if (!p) return;
    ym = ym || R.ym;
    var s = stateOf(p, ym), old = s.pay || {}, how = old.method || p.payHow || "cheque";
    var f = function (k, lbl, v, extra) { return '<div class="field"><label>' + lbl + '</label><input id="rn-' + k + '" value="' + e(v == null ? "" : v) + '"' + (extra || "") + "></div>"; };
    A.sheet("<h2>💵 Rent paid · " + e(p.name) + '</h2><p class="sub" style="margin:-4px 0 10px">' + e(monName(ym)) + " · rent " + kd3(s.due) + " KD · due " + e(A.fmtDate(s.dd)) + "</p>" +
      '<div class="stack"><div class="grid2">' + f("pa", "Amount paid (KD)", old.amount > 0 ? r3(old.amount) : s.due, ' inputmode="decimal"') + f("pd", "Paid on", old.paidOn || A.today(), ' type="date"') + "</div>" +
      '<div class="field"><label>Payment mode</label><div class="chips" id="rn-pm">' + Object.keys(METHODS).map(function (k) { return '<button type="button" class="chip' + (how === k ? " on" : "") + '" data-v="' + k + '">' + METHODS[k] + "</button>"; }).join("") + "</div></div>" +
      '<div class="grid2">' + f("pt", "Paid to (person)", old.paidTo || collText(p)) + f("pp", "Their mobile number", old.paidPhone || collPhone(p), ' inputmode="tel"') + "</div>" +
      '<details class="rn-more"' + (old.chequeNo || old.ref || old.note || old.rcptDate || old.rcptNo || (old.photoIds || []).length ? " open" : "") + '><summary>More details (optional) – receipt, cheque no., note</summary><div class="stack" style="margin-top:8px">' +
      f("rn", "🧾 Receipt no.", old.rcptNo) + photoBox(old.photoIds, "🧾 Receipt photo") +
      '<div class="rn-m" data-m="cheque"><div class="grid2">' + f("cn", "Cheque number", old.chequeNo) + f("cb", "Bank", old.bank || p.bank) + "</div>" + f("cd", "Cheque date (if post-dated)", old.chequeDate || "", ' type="date"') + "</div>" +
      '<div class="rn-m" data-m="transfer">' + f("tr", "Transfer / WAMD reference", old.ref) + "</div>" +
      '<div class="rn-m" data-m="cash">' + f("hb", "Handed over by", old.handedBy || me().name || "") + "</div>" +
      f("rd", "Receipt date", old.rcptDate || "", ' type="date"') + f("pn", "Note", old.note) + "</div></details>" +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="rn-pgo">Save payment</button></div></div>', function (el, close) {
      function showM() { el.querySelectorAll(".rn-m").forEach(function (x) { x.hidden = x.getAttribute("data-m") !== how; }); }
      el.querySelector("#rn-pm").onclick = function (ev) { var b = ev.target.closest("[data-v]"); if (!b) return; how = b.getAttribute("data-v"); Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle("on", x === b); }); showM(); };
      showM();
      var savePh = wirePhotos(el, old.photoIds, 3);
      el.querySelector("#rn-pgo").onclick = function () {
        var g = function (k) { var x = el.querySelector("#rn-" + k); return x ? x.value.trim() : ""; };
        var amt = r3(g("pa"));
        if (!(amt > 0)) { A.toast("Type the amount paid"); return; }
        if (!g("pd")) { A.toast("Choose the date"); return; }
        var d = { placeId: p.id, placeName: p.name, ym: ym, due: s.due, amount: amt, paidOn: g("pd"), method: how,
          chequeNo: how === "cheque" ? g("cn") : "", bank: how === "cheque" ? g("cb") : "", chequeDate: how === "cheque" ? g("cd") : "", ref: how === "transfer" ? g("tr") : "",
          handedBy: how === "cash" ? g("hb") : "", paidTo: g("pt"), paidPhone: g("pp"), rcptNo: g("rn"), rcptDate: g("rd"), note: g("pn"), by: me().name || "", byUid: me().uid, at: Date.now() };
        var btn = this; btn.disabled = true; btn.textContent = "Saving…";
        savePh(old.photoIds).then(function (ids) {
          d.photoIds = ids;
          return db().collection("rentpays").doc(p.id + "_" + ym).set(d, { merge: true });
        }).then(function () {
          db().collection("rentplaces").doc(p.id).update({ history: FV().arrayUnion(hist(monName(ym) + ": paid " + kd3(amt) + " KD · " + (METHODS[how] || how).replace(/^\S+\s/, ""))) }).catch(function () {});
          A.ping(team().filter(function (u) { return u !== me().uid; }), { title: "✅ Rent paid: " + p.name, body: monName(ym) + " · " + kd3(amt) + " KD · " + (METHODS[how] || how).replace(/^\S+\s/, "") + " · by " + (me().name || ""), href: "#/rent" });
          close(); A.toast(amt >= s.due - 0.0005 ? "Marked paid" : "Part payment saved – " + kd3(s.due - amt) + " KD still to pay");
        }).catch(function (er) { btn.disabled = false; btn.textContent = "Save payment"; A.toast(errText(er)); });
      };
    });
  }
  function extraSheet(id, ym) {
    var p = place(id); if (!p) return;
    ym = ym || R.ym;
    var kind = "maint", how = p.payHow || "cash";
    var f = function (k, lbl, v, extra) { return '<div class="field"><label>' + lbl + '</label><input id="rn-' + k + '" value="' + e(v == null ? "" : v) + '"' + (extra || "") + "></div>"; };
    A.sheet("<h2>➕ Extra payment · " + e(p.name) + '</h2><p class="sub" style="margin:-4px 0 10px">' + e(monName(ym)) + " · paid on top of the rent – kept separate from the rent, added to the month's total.</p>" +
      '<div class="stack"><div class="field"><label>What for</label><div class="chips" id="rn-xk">' + Object.keys(XK).map(function (k) { return '<button type="button" class="chip' + (kind === k ? " on" : "") + '" data-v="' + k + '">' + XK[k] + "</button>"; }).join("") + "</div></div>" +
      f("xw", "Details (for example “AC repair”, “visa papers for Ravi”)", "") +
      '<div class="grid2">' + f("xa", "Amount (KD)", "", ' inputmode="decimal"') + f("xd", "Paid on", A.today(), ' type="date"') + "</div>" +
      '<div class="field"><label>How</label><div class="chips" id="rn-xm">' + Object.keys(METHODS).map(function (k) { return '<button type="button" class="chip' + (how === k ? " on" : "") + '" data-v="' + k + '">' + METHODS[k] + "</button>"; }).join("") + "</div></div>" +
      '<div class="grid2">' + f("xn", "Paid to / note (optional)", "") + f("xr", "🧾 Receipt no. (optional)", "") + "</div>" + photoBox([], "🧾 Receipt photo (up to 2)") +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="rn-xgo">Save extra</button></div></div>', function (el, close) {
      function chips(sel, set) { el.querySelector(sel).onclick = function (ev) { var b = ev.target.closest("[data-v]"); if (!b) return; set(b.getAttribute("data-v")); Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle("on", x === b); }); }; }
      chips("#rn-xk", function (v) { kind = v; }); chips("#rn-xm", function (v) { how = v; });
      var savePh = wirePhotos(el, [], 2);
      el.querySelector("#rn-xgo").onclick = function () {
        var g = function (k) { return el.querySelector("#rn-" + k).value.trim(); };
        var amt = r3(g("xa"));
        if (!(amt > 0)) { A.toast("Type the amount"); return; }
        if (kind === "other" && !g("xw")) { A.toast("Type what it was for"); return; }
        var btn = this; btn.disabled = true; btn.textContent = "Saving…";
        savePh([]).then(function (ids) {
          var x = { id: "x" + Date.now().toString(36), kind: kind, what: g("xw"), amount: amt, paidOn: g("xd") || A.today(), method: how, note: g("xn"), rcptNo: g("xr"), photoIds: ids, by: me().name || "", byUid: me().uid, at: Date.now() };
          return db().collection("rentpays").doc(p.id + "_" + ym).set({ placeId: p.id, placeName: p.name, ym: ym, extras: FV().arrayUnion(x) }, { merge: true }).then(function () { return x; });
        }).then(function (x) {
          db().collection("rentplaces").doc(p.id).update({ history: FV().arrayUnion(hist(monName(ym) + ": extra " + kd3(amt) + " KD · " + xName(x))) }).catch(function () {});
          A.ping(team().filter(function (u) { return u !== me().uid; }), { title: "➕ Extra paid: " + p.name, body: monName(ym) + " · " + xName(x) + " · " + kd3(amt) + " KD · by " + (me().name || ""), href: "#/rent" });
          close(); A.toast("Extra saved – " + kd3(amt) + " KD");
        }).catch(function (er) { btn.disabled = false; btn.textContent = "Save extra"; A.toast(errText(er)); });
      };
    });
  }
  function accAdd() {
    var cur = (R.cfg && R.cfg.uids) || [], own = team();
    var us = (A.st.users || []).filter(function (u) { return u.active !== false && !u.pending && own.indexOf(u.uid) < 0 && cur.indexOf(u.uid) < 0; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    A.sheet('<h2>Allow a person</h2><p class="sub" style="margin:-4px 0 10px">They will see Accommodation rent under More, mark rent paid and get the reminders. Only EZ Management can add or remove people.</p><div class="stack"><div class="field"><label>Person</label><select id="rn-au"><option value="">Choose…</option>' +
      us.map(function (u) { return '<option value="' + e(u.uid) + '">' + e(u.name || u.email) + "</option>"; }).join("") + '</select></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="rn-ago">Allow</button></div></div>', function (el, close) {
      el.querySelector("#rn-ago").onclick = function () {
        var uid = el.querySelector("#rn-au").value; if (!uid) { A.toast("Choose the person"); return; }
        var u = us.filter(function (x) { return x.uid === uid; })[0] || {}, names = Object.assign({}, (R.cfg && R.cfg.names) || {});
        names[uid] = u.name || u.email || "";
        db().collection("rentcfg").doc("main").set({ uids: cur.concat([uid]), names: names, at: Date.now(), by: me().name || "" }, { merge: true })
          .then(function () { close(); A.toast(names[uid] + " can now see Accommodation rent"); }).catch(function (er) { A.toast(errText(er)); });
      };
    });
  }

  /* ---------- PDF / Excel ---------- */
  function howText(pay) {
    if (!pay || !num(pay.amount)) return "";
    var m = (METHODS[pay.method] || pay.method || "").replace(/^\S+\s/, "");
    return m + (pay.chequeNo ? " " + pay.chequeNo : "") + (pay.ref ? " " + pay.ref : "") + (pay.handedBy ? " (" + pay.handedBy + ")" : "") + (pay.paidTo ? " to " + pay.paidTo : "") + (pay.rcptNo ? " · rcpt " + pay.rcptNo : "");
  }
  function monthPdfData(ym) {
    var list = R.places.filter(function (p) { return inMonth(p, ym); }), t = monthTotals(ym);
    var rows = list.map(function (p) { var s = stateOf(p, ym), n = people(p); return [p.name, collText(p), sd(s.dd), kd3(s.due), String(n), n ? kd3(s.due / n) : "-", s.paid ? kd3(s.paid) : "-", s.paid ? sd(s.pay.paidOn) : "", howText(s.pay), ST[s.state][1].replace(/^\S+\s/, "")]; });
    rows.push(["Total", "", "", kd3(t.due), String(t.people), t.people ? kd3(t.due / t.people) : "-", kd3(t.paid), "", "", ""]);
    var ppl = list.map(function (p) { return [p.name, String(people(p)), staffNames(p).join(", ")]; });
    var xrows = [];
    R.places.forEach(function (p) { extrasOf(p, ym).forEach(function (x) { xrows.push([p.name, (XK[x.kind] || "Other").replace(/^\S+\s/, ""), [x.what, x.note].filter(Boolean).join(" · "), sd(x.paidOn), (METHODS[x.method] || "").replace(/^\S+\s/, ""), kd3(x.amount)]); }); });
    xrows.push(["Total extras", "", "", "", "", kd3(t.extra)]);
    return { title: "ACCOMMODATION RENT – MONTH", sub: "Confidential", foot: "Accommodation rent", period: monName(ym), by: me().name || "",
      kpis: [["Rent this month", kd3(t.due) + " KD"], ["Paid", kd3(t.paid) + " KD"], ["Still to pay", kd3(t.left) + " KD"], ["Extras", kd3(t.extra) + " KD"], ["Rent + extras", kd3(t.all) + " KD"], ["Staff living", String(t.people)]],
      sections: [
        { title: "RENT AND PAYMENTS", boldLast: true, rows: rows, cols: [["Accommodation", 30, "left"], ["Paid to", 24, "left"], ["Due", 17, "left"], ["Rent KD", 16, "right"], ["Staff", 9, "right"], ["Each KD", 14, "right"], ["Paid KD", 16, "right"], ["Paid on", 17, "left"], ["How", 25, "left"], ["Status", 14, "left"]] },
      ].concat(xrows.length > 1 ? [{ title: "EXTRAS (MAINTENANCE, DOCUMENTS, OTHER)", boldLast: true, rows: xrows, cols: [["Accommodation", 34, "left"], ["What for", 30, "left"], ["Details", 44, "left"], ["Paid on", 20, "left"], ["How", 22, "left"], ["KD", 32, "right"]] }] : []).concat([
        { title: "WHO LIVES WHERE", rows: ppl, cols: [["Accommodation", 40, "left"], ["Staff", 12, "right"], ["Names", 130, "left"]] }
      ]) };
  }
  function yearPdfData() {
    var ms = yearMonths(), y = R.ym.slice(0, 4), grand = 0, paid = 0, xg = 0;
    var rows = R.places.filter(function (p) { return ms.some(function (m) { return inMonth(p, m); }); }).map(function (p) {
      var due = 0, pd = 0, n = 0, late = 0, xt = 0;
      ms.forEach(function (m) { xt += extraSum(p, m); if (!inMonth(p, m)) return; var s = stateOf(p, m); due += s.due; pd += s.paid; n++; if (s.state === "over") late++; });
      grand += due; paid += pd; xg += xt;
      return [p.name, String(n), kd3(due), kd3(pd), kd3(due - pd), late ? String(late) : "-", kd3(xt), kd3(due + xt)];
    });
    rows.push(["Total", "", kd3(grand), kd3(paid), kd3(grand - paid), "", kd3(xg), kd3(grand + xg)]);
    var mrows = ms.map(function (m) { var t = monthTotals(m); return [monName(m), kd3(t.due), kd3(t.paid), kd3(t.left), kd3(t.extra), kd3(t.all)]; }).filter(function (r) { return r[5] !== "0.000"; });
    return { title: "ACCOMMODATION RENT – YEAR " + y, sub: "Confidential", foot: "Accommodation rent", period: "Year " + y, by: me().name || "",
      kpis: [["Rent in " + y, kd3(grand) + " KD"], ["Paid", kd3(paid) + " KD"], ["Not paid", kd3(grand - paid) + " KD"], ["Extras", kd3(xg) + " KD"], ["Rent + extras", kd3(grand + xg) + " KD"], ["Accommodations", String(rows.length - 1)]],
      sections: [
        { title: "BY ACCOMMODATION", boldLast: true, rows: rows, cols: [["Accommodation", 42, "left"], ["Months", 14, "right"], ["Rent KD", 22, "right"], ["Paid KD", 22, "right"], ["Not paid KD", 22, "right"], ["Overdue", 15, "right"], ["Extras KD", 21, "right"], ["Total KD", 24, "right"]] },
        { title: "MONTH BY MONTH", rows: mrows, cols: [["Month", 42, "left"], ["Rent KD", 28, "right"], ["Paid KD", 28, "right"], ["Not paid KD", 28, "right"], ["Extras KD", 28, "right"], ["Total KD", 28, "right"]] }
      ] };
  }
  function pdf(share, year) {
    try {
      var d = year ? yearPdfData() : monthPdfData(R.ym), blob = A.P.buildGenMonthly(d).output("blob"), name = "Accommodation rent " + (year ? R.ym.slice(0, 4) : R.ym) + ".pdf";
      if (share) A.shareFile(blob, name, "Accommodation rent · " + d.period); else A.saveFile(blob, name);
    } catch (er) { A.toast("Couldn't make the PDF: " + er.message); }
  }
  function xls(year) {
    var ms = year ? yearMonths() : [R.ym];
    var pay = [["Month", "Accommodation", "Area", "Rent paid to", "Due date", "Rent KD", "Staff living", "KD per person", "Paid KD", "Paid on", "How", "Cheque no", "Bank", "Cheque date", "Reference", "Handed by", "Received by", "Their mobile", "Receipt no", "Receipt date", "Receipt photos", "Still to pay KD", "Status", "Note"]];
    ms.forEach(function (m) {
      R.places.forEach(function (p) {
        if (!inMonth(p, m)) return;
        var s = stateOf(p, m), q = s.pay || {}, n = people(p);
        pay.push([monName(m), p.name, p.area || "", collText(p), s.dd, s.due, n, n ? r3(s.due / n) : 0, s.paid, q.paidOn || "", (METHODS[q.method] || "").replace(/^\S+\s/, ""), q.chequeNo || "", q.bank || "", q.chequeDate || "", q.ref || "", q.handedBy || "", q.paidTo || "", q.paidPhone || "", q.rcptNo || "", q.rcptDate || "", (q.photoIds || []).length, s.left, ST[s.state][1].replace(/^\S+\s/, ""), q.note || ""]);
      });
    });
    var xs = [["Month", "Accommodation", "What for", "Details", "Amount KD", "Paid on", "How", "Receipt no", "Receipt photos", "Note", "By"]];
    ms.forEach(function (m) { R.places.forEach(function (p) { extrasOf(p, m).forEach(function (x) { xs.push([monName(m), p.name, (XK[x.kind] || "Other").replace(/^\S+\s/, ""), x.what || "", num(x.amount), x.paidOn || "", (METHODS[x.method] || "").replace(/^\S+\s/, ""), x.rcptNo || "", (x.photoIds || []).length, x.note || "", x.by || ""]); }); }); });
    var ppl = [["Accommodation", "Area", "Rent KD (now)", "Staff living", "KD per person", "Name"]];
    R.places.forEach(function (p) { var r = rentFor(p, ymNow()), nm = staffNames(p); (nm.length ? nm : [""]).forEach(function (x) { ppl.push([p.name, p.area || "", r, nm.length, nm.length ? r3(r / nm.length) : 0, x]); }); });
    var pl = [["Accommodation", "Area", "Address", "Flat", "Floor", "Block", "Plot", "PACI no", "Use", "Tenant", "Landlord rep", "Rep Civil ID", "Rent in contract KD", "Notice months", "Electricity & water", "Contract file", "Rent paid to", "Haris name", "Haris mobile", "Landlord", "Landlord mobile", "Rent KD (now)", "Due day", "Usually paid by", "Bank / account", "Contract start", "Contract end", "Deposit KD", "Tracked from", "Active"]];
    R.places.forEach(function (p) { pl.push([p.name, p.area || "", p.address || "", p.flatNo || "", p.floor || "", p.block || "", p.plot || "", p.paci || "", p.use || "", toEn(p.tenant), toEn(p.landlordRep), p.landlordCid || "", num(p.ctRent), num(p.notice || 1), p.util ? UTIL[p.util] : "", p.cfile ? p.cfile.name : "", COLL[collOf(p)].replace(/^\S+\s/, ""), p.harisName || "", p.harisPhone || "", toEn(p.landlord), p.landlordPhone || "", rentFor(p, ymNow()), num(p.dueDay || 1), (METHODS[p.payHow] || "").replace(/^\S+\s/, ""), p.bank || "", p.start || "", p.end || "", num(p.deposit), p.from || "", p.active === false ? "No" : "Yes"]); });
    try { A.saveFile(window.EZBackup.xlsx([{ name: "Rent and payments", rows: pay }, { name: "Extras", rows: xs }, { name: "Who lives where", rows: ppl }, { name: "Accommodations", rows: pl }]), "Accommodation rent " + (year ? R.ym.slice(0, 4) : R.ym) + ".xlsx"); }
    catch (er) { A.toast("Couldn't make the Excel file: " + er.message); }
  }

  /* ---------- Home card ---------- */
  function banner() {
    if (!can() || !R.loaded) return "";
    var rows = [];
    R.places.forEach(function (p) {
      if (p.active === false) return;
      unpaid(p).forEach(function (x) { if (x.s.state === "over" || x.s.state === "soon" || x.s.state === "part") rows.push({ p: p, ym: x.ym, s: x.s, k: x.s.state === "over" ? 0 : 1 }); });
      var cl = contractLeft(p);
      if (cl != null && cl <= END_WARN) rows.push({ p: p, end: cl, k: 2 });
    });
    if (!rows.length) return "";
    rows.sort(function (a, b) { return a.k - b.k; });
    var over = rows.filter(function (r) { return r.k === 0; }).length;
    return '<a class="card rn-home' + (over ? " bad" : "") + '" href="#/rent"><div class="rn-hh"><b>🏠 Accommodation rent</b><span>' + (over ? over + " overdue" : "Due soon") + "</span></div>" +
      rows.slice(0, 4).map(function (r) {
        return r.k === 2 ? '<div class="rn-hr"><span>📄 ' + e(r.p.name) + " – contract " + (r.end < 0 ? "ended" : "ends in " + r.end + " days") + "</span><b>" + e(A.fmtDate(r.p.end)) + "</b></div>"
          : '<div class="rn-hr"><span>' + (r.k === 0 ? "⛔ " : "⏰ ") + e(r.p.name) + " · " + e(monShort(r.ym)) + " – " + (r.s.state === "over" ? (-r.s.days) + " days late" : r.s.days === 0 ? "due today" : "due in " + r.s.days + " day" + (r.s.days === 1 ? "" : "s")) + "</span><b>" + kd3(r.s.left) + " KD</b></div>";
      }).join("") + (rows.length > 4 ? '<div class="rn-hr"><span>+ ' + (rows.length - 4) + " more</span></div>" : "") + "</a>";
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-rn]");
    if (!el || !A || !can()) return;
    var a = el.getAttribute("data-rn"), v = el.getAttribute("data-v");
    if (a === "tab") { R.tab = v; A.refresh(); }
    else if (a === "prev" || a === "next") { R.ym = addYm(R.ym || ymNow(), a === "prev" ? -1 : 1); if (R.ym > addYm(ymNow(), 6)) R.ym = addYm(ymNow(), 6); A.refresh(); }
    else if (a === "yprev" || a === "ynext") { R.ym = String(Number(R.ym.slice(0, 4)) + (a === "yprev" ? -1 : 1)) + R.ym.slice(4); A.refresh(); }
    else if (a === "goym") { R.ym = v; R.tab = "month"; if (location.hash !== "#/rent") location.hash = "#/rent"; else A.refresh(); window.scrollTo(0, 0); }
    else if (a === "place") placeSheet(v);
    else if (a === "rate") rateSheet(v);
    else if (a === "ppl") pplSheet(v);
    else if (a === "pay") paySheet(v, el.getAttribute("data-ym"));
    else if (a === "unpay") {
      var p = place(v); if (!p) return;
      A.sheet("<h2>Undo the payment?</h2><p class=\"sub\">" + e(p.name) + " · " + e(monName(R.ym)) + " goes back to not paid. Receipt photos are deleted.</p><div class=\"btn-row\"><button class=\"btn\" data-close>Cancel</button><button class=\"btn primary\" id=\"rn-ugo\">Undo</button></div>", function (el2, close) {
        el2.querySelector("#rn-ugo").onclick = function () {
          var pay = payOf(p, R.ym) || {};
          var ref = db().collection("rentpays").doc(p.id + "_" + R.ym);
          ((pay.extras || []).length ? ref.update({ amount: 0, paidOn: "", method: "", chequeNo: "", bank: "", chequeDate: "", ref: "", handedBy: "", paidTo: "", paidPhone: "", rcptNo: "", rcptDate: "", note: "", photoIds: [] }) : ref.delete()).then(function () {
            (pay.photoIds || []).forEach(function (id) { db().collection("rentphotos").doc(id).delete().catch(function () {}); });
            db().collection("rentplaces").doc(p.id).update({ history: FV().arrayUnion(hist(monName(R.ym) + ": payment removed")) }).catch(function () {});
            close(); A.toast("Payment removed");
          }).catch(function (er) { A.toast(errText(er)); });
        };
      });
    }
    else if (a === "extra") extraSheet(v, el.getAttribute("data-ym"));
    else if (a === "xph") { var xp = place(v), xx = xp && extrasOf(xp, R.ym).filter(function (y2) { return y2.id === el.getAttribute("data-x"); })[0]; if (xx) showPhotos(xx.photoIds, "Receipt · " + xName(xx)); }
    else if (a === "xdel") {
      var xpl = place(v), xid = el.getAttribute("data-x"), xs = xpl ? extrasOf(xpl, R.ym) : [], xr = xs.filter(function (y2) { return y2.id === xid; })[0]; if (!xr) return;
      A.sheet("<h2>Remove this extra?</h2><p class=\"sub\">" + e(xName(xr)) + " · " + kd3(xr.amount) + " KD</p><div class=\"btn-row\"><button class=\"btn\" data-close>Cancel</button><button class=\"btn danger\" id=\"rn-xr\">Remove</button></div>", function (el2, close) {
        el2.querySelector("#rn-xr").onclick = function () {
          db().collection("rentpays").doc(xpl.id + "_" + R.ym).update({ extras: xs.filter(function (y2) { return y2.id !== xid; }) }).then(function () {
            (xr.photoIds || []).forEach(function (id) { db().collection("rentphotos").doc(id).delete().catch(function () {}); });
            db().collection("rentplaces").doc(xpl.id).update({ history: FV().arrayUnion(hist(monName(R.ym) + ": extra removed – " + xName(xr) + " " + kd3(xr.amount) + " KD")) }).catch(function () {});
            close(); A.toast("Removed");
          }).catch(function (er) { A.toast(errText(er)); });
        };
      });
    }
    else if (a === "rpdf") rcptSheet(v, el.getAttribute("data-ym"), el.getAttribute("data-x") || "");
    else if (a === "rcpt") { var q = R.pays[v]; if (q) showPhotos(q.photoIds, "Receipt · " + (q.placeName || "") + " · " + monName(q.ym)); }
    else if (a === "cfile") { var pf = place(v); if (pf && pf.cfile) openFile(pf.cfile.id, pf.cfile.name); }
    else if (a === "cphotos") { var pc = place(v); if (pc) showPhotos(pc.photoIds, "Contract · " + pc.name); }
    else if (a === "stop") {
      var ps = place(v); if (!ps) return;
      if (ps.active === false) db().collection("rentplaces").doc(v).update({ active: true, stopYm: "", history: FV().arrayUnion(hist("Started again")) }).then(function () { A.toast("Started again"); }).catch(function (er) { A.toast(errText(er)); });
      else A.sheet("<h2>Stop " + e(ps.name) + '?</h2><p class="sub">For a place you have left. Rent stops after the month you choose; the records stay.</p><div class="field"><label>Last month of rent</label><select id="rn-sy" data-nosearch>' +
        [-1, 0, 1, 2].map(function (i) { var m = addYm(ymNow(), i); return '<option value="' + m + '"' + (i === 0 ? " selected" : "") + ">" + monName(m) + "</option>"; }).join("") + '</select></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="rn-sgo">Stop</button></div>', function (el2, close) {
        el2.querySelector("#rn-sgo").onclick = function () {
          var sy = el2.querySelector("#rn-sy").value;
          db().collection("rentplaces").doc(v).update({ active: false, stopYm: sy, history: FV().arrayUnion(hist("Stopped – last month " + monName(sy))) }).then(function () { close(); A.toast("Stopped"); }).catch(function (er) { A.toast(errText(er)); });
        };
      });
    }
    else if (a === "pdel" && owner()) {
      var pd = place(v); if (!pd) return;
      A.sheet("<h2>Delete " + e(pd.name) + '?</h2><p class="sub">The accommodation and all its payment records are deleted. To keep the records, use ⏹ Stop instead.</p><div class="field"><label>Type DELETE</label><input id="rn-dx"></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn danger" id="rn-dgo">Delete</button></div>', function (el2, close) {
        el2.querySelector("#rn-dgo").onclick = function () {
          if (el2.querySelector("#rn-dx").value.trim() !== "DELETE") { A.toast("Type DELETE"); return; }
          var ops = Object.keys(R.pays).filter(function (k) { return R.pays[k].placeId === v; }).map(function (k) { return db().collection("rentpays").doc(k).delete(); });
          Promise.all(ops).then(function () { return db().collection("rentplaces").doc(v).delete(); }).then(function () { close(); location.hash = "#/rent"; A.toast("Deleted"); }).catch(function (er) { A.toast(errText(er)); });
        };
      });
    }
    else if (a === "pdf") pdf(false);
    else if (a === "share") pdf(true);
    else if (a === "xls") xls(false);
    else if (a === "ypdf") pdf(false, true);
    else if (a === "yshare") pdf(true, true);
    else if (a === "yxls") xls(true);
    else if (a === "accadd" && owner()) accAdd();
    else if (a === "accdel" && owner()) {
      var cf = R.cfg || {}, names = Object.assign({}, cf.names || {}), nm = names[v] || ""; delete names[v];
      db().collection("rentcfg").doc("main").set({ uids: (cf.uids || []).filter(function (x) { return x !== v; }), names: names, at: Date.now(), by: me().name || "" })
        .then(function () { A.toast((nm || "They") + " can no longer see Accommodation rent"); }).catch(function (er) { A.toast(errText(er)); });
    }
  });

  function overCount() { var over = 0; if (R.loaded) R.places.forEach(function (p) { if (p.active !== false) over += unpaid(p).filter(function (x) { return x.s.state === "over"; }).length; }); return over; }
  /** 8.9.82: the entry card inside Expenses (owners + allowed people only) */
  function card() {
    A = window.EZApp; if (!can()) return ""; ensure();
    var ym = ymNow(), due = 0, paid = 0, n = 0, over = overCount();
    if (R.loaded) R.places.forEach(function (p) { if (p.active === false || !inMonth(p, ym)) return; var s = stateOf(p, ym); n++; due += s.due + extraSum(p, ym); paid += s.paid + extraSum(p, ym); });
    return '<a class="card rn-exp' + (over ? " over" : "") + '" href="#/rent"><span class="rn-exp-i">🏠</span><span class="rn-exp-t"><b>Accommodation rent</b><small>' +
      (R.loaded ? (n ? e(monName(ym)) + " · " + kd3(due) + " KD · paid " + kd3(paid) + " KD" : "Add your staff accommodation") : "Loading…") + "</small>" +
      (over ? '<em>⛔ ' + over + " overdue</em>" : "") + '</span><span class="rn-exp-a">🔒 ›</span></a>';
  }
  /** 8.9.82: rent + extras actually paid in a period ("YYYY-MM" or "YYYY"), for the Expenses report – owners + allowed people only */
  function paidRows(period) {
    A = window.EZApp; if (!can() || !R.loaded) return [];
    var out = [], inP = function (d) { return (d || "").indexOf(period) === 0; };
    Object.keys(R.pays).forEach(function (k) {
      var y = R.pays[k]; if (!y) return;
      var pl = place(y.placeId) || {}, nm = pl.name || y.placeName || "Accommodation";
      var how = function (o) { return ((METHODS[o.method] || o.method || "").replace(/^\S+\s/, "")) + (o.chequeNo ? " no. " + o.chequeNo : "") + (o.bank ? " · " + o.bank : "") + (o.ref ? " · " + o.ref : "") + (o.rcptNo ? " · receipt " + o.rcptNo : ""); };
      var refBase = "RENT-" + (y.ym || "").replace("-", "") + "-" + (pl.name || nm).replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase();
      if (num(y.amount) > 0 && inP(y.paidOn)) out.push({ ref: refBase, date: y.paidOn, paidOn: y.paidOn, kind: "Accommodation", category: "Accommodation rent", who: y.paidTo || collText(pl) || nm, plate: "", place: nm,
        desc: "Rent " + monName(y.ym) + " · " + nm + (num(y.amount) < num(y.due) - 0.0005 ? " (part of " + kd3(y.due) + ")" : ""), method: how(y), approvedBy: "", paidBy: y.by || "", receipts: (y.photoIds || []).length, confirmed: "", status: "paid", amount: num(y.amount), paid: true, wh: "accom" });
      (y.extras || []).forEach(function (x, i) { if (num(x.amount) > 0 && inP(x.paidOn)) out.push({ ref: refBase + "-X" + (i + 1), date: x.paidOn, paidOn: x.paidOn, kind: "Accommodation", category: "Accommodation: " + (XK[x.kind] || "Other").replace(/^\S+\s/, ""), who: x.note || nm, plate: "", place: nm,
        desc: (x.what || (XK[x.kind] || "Extra").replace(/^\S+\s/, "")) + " · " + nm, method: how(x), approvedBy: "", paidBy: x.by || "", receipts: (x.photoIds || []).length, confirmed: "", status: "paid", amount: num(x.amount), paid: true, wh: "accom" }); });
    });
    return out;
  }
  window.EZRent = { can: function () { return can(); }, card: card, paidRows: paidRows };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      rent: function (parts) {
        A = window.EZApp; if (parts && parts[1] === "p" && parts[2]) return viewPlace(parts[2]);
        if (parts && parts[1] === "fill" && parts[2]) { // 8.9.88: a private link (sent to EZ Management, never in the code) opens New accommodation filled in
          var raw = parts.slice(2).join("/");
          var tries = 0;
          (function go() {
            if (!R.loaded && tries++ < 25) { setTimeout(go, 300); return; }
            try { history.replaceState(null, "", "#/rent"); } catch (x) {}
            if (!can()) { A.toast("Only EZ Management and allowed people"); return; }
            var o; try { o = JSON.parse(decodeURIComponent(escape(atob(raw.replace(/-/g, "+").replace(/_/g, "/"))))); } catch (x) { A.toast("This link is broken"); return; }
            saveTpl(o);
            var dup = R.places.filter(function (q) { return q.name === o.name; })[0];
            if (dup) { A.toast("“" + o.name + "” is already saved"); location.hash = "#/rent/p/" + dup.id; return; }
            placeSheet(null, o);
          })();
        }
        return view();
      }
    },
    menu: function () {
      A = window.EZApp;
      if (!can()) return [];
      return []; // 8.9.82: opened from inside Expenses only (EZRent.card)
    },
    banners: function () { A = window.EZApp; ensure(); return ""; }, // 8.9.82: only inside Expenses (data still loads for the pop-ups)
    subscribe: function (st, add) {
      A = window.EZApp;
      R.ok = false; R.loaded = false; R.cfg = null; R.notifyRan = ""; unsubAll(); clearTimeout(R.retry);
      if (R.unsubCfg) { try { R.unsubCfg(); } catch (x) {} R.unsubCfg = null; }
      start();
      add(function () { unsubAll(); clearTimeout(R.retry); if (R.unsubCfg) { try { R.unsubCfg(); } catch (x) {} R.unsubCfg = null; } R.ok = false; });
    },
    holdRefresh: function () { return false; }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
