/*
 * 8.9.112 Price cards + billing check (owner / IT: "we are a storage and space service provider – charges depend on the customer").
 * Only the MAIN EZ Management account sees it (More → "Billing check", #/bill, #/bill/c/<customerId>[/<yyyy-mm>]).
 * It only READS the goods notes / moves / stock-count adjustments (EZInv) – it never changes stock, notes or customers.
 *
 * storagerates/{customerId} (rules: isOwner(), already there – no rules change) – the customer's price card:
 *   method  day   = KD per CBM per day (each day's closing CBM × rate; like ADELCO 0.177)
 *           week  = KD per CBM per week, weeks from the 1st (or the billing day); CBM of the FIRST DAY of each week; a short last week =
 *                   (rate ÷ 7, 3 decimals) × days (East West 2 KD → 0.286 a day)
 *           ship  = KD per CBM per week, every shipment its own 7-day cycle from its Goods IN date (M Pro); goods out come off the oldest shipment
 *           month = KD per CBM a month on the real volume (basis end = last day of the period | max = highest day | avg = daily average)
 *           sqm   = KD per SQM a month × the SQM typed on the card (Multipack 1000 × 4, Bluestar 150 × 3)
 *           shelf = KD per shelf a month × shelves typed (Bibi 22 × 30)
 *   rate, qty (sqm / shelf), basis, min (KD a month minimum, e.g. 300), billDay 1–28 (1 = calendar month; else day N → day N−1 next month),
 *   r2 (round the CBM to 2 decimals before × rate, like the invoices; default on for week / ship), startCbm + startDate (the customer's CBM
 *   on that date when goods were there before the app; then + IN − OUT after it), payDays (30), note,
 *   ex {ym: [{n, q, r}]} extra charges of a month (offloading, handling, inventory, after hours …),
 *   inv {ym: amount} the amount on our real invoice – the page shows the difference (the check),
 *   more [{k c20|c40|c40hc|c45|sqm|shelf|loc, q, r, per month|week|day, from, to}] 8.9.183: fixed space charged next to (or, method "fix",
 *   instead of) the CBM charge – containers, SQM, shelves, locations; from / to optional: only the days inside them are charged
 *   svc "" | "2pl" | "3pl" (a label only, no effect on the amount)
 *   older fields daily / weekly (7.13 storage invoices) are read as day / week cards.
 */
(function () {
  "use strict";
  var A = null;
  var B = { cards: {}, loaded: false, unsub: null, stock: {}, busy: {}, ym: "", err: "" };

  var METHODS = [
    ["day", "CBM per day", "KD per CBM a day"],
    ["week", "CBM per week", "KD per CBM a week"],
    ["ship", "CBM per week · each shipment", "KD per CBM a week"],
    ["month", "CBM per month", "KD per CBM a month"],
    ["sqm", "SQM per month", "KD per SQM a month"],
    ["shelf", "Shelf per month", "KD per shelf a month"],
    ["fix", "Containers / locations / fixed space", "KD"]
  ];
  // 8.9.183 (owner: "some by SQM, some shelves, some location, container – all categories"): fixed space lines of a price card
  var KINDS = [["c20", "20 ft container", "cont"], ["c40", "40 ft container", "cont"], ["c40hc", "40 ft HC container", "cont"], ["c45", "45 ft container", "cont"], ["sqm", "SQM", "sqm"], ["shelf", "Shelf", "shelf"], ["loc", "Location", "loc"]];
  var PERS = [["month", "a month"], ["week", "a week"], ["day", "a day"]];
  var SVC = { "2pl": "2PL", "3pl": "3PL" };
  function kindOf(k) { return KINDS.filter(function (x) { return x[0] === k; })[0] || ["", "Space", "loc"]; }
  function perTxt(p) { return (PERS.filter(function (x) { return x[0] === p; })[0] || PERS[0])[1]; }
  /** "3 × 40 ft container", "120 SQM", "12 shelves" */
  function moreQty(x) { var n = num(x.q), k = kindOf(x.k); return k[2] === "cont" ? n + " × " + k[1] : k[2] === "sqm" ? n + " SQM" : n + " " + (k[2] === "shelf" ? (n === 1 ? "shelf" : "shelves") : n === 1 ? "location" : "locations"); }
  function moreOf(c) { return Array.isArray(c.more) ? c.more.filter(function (x) { return x && num(x.q) > 0 && num(x.r) > 0; }) : []; }
  function moreTxt(x) { return moreQty(x) + " × " + k3(x.r) + " KD " + perTxt(x.per) + (x.from || x.to ? " (" + (x.from ? "from " + dmy(x.from) : "") + (x.from && x.to ? " " : "") + (x.to ? "until " + dmy(x.to) : "") + ")" : ""); }
  function daysN(a, b) { return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5) + 1; }
  var BASIS = [["end", "Last day of the period"], ["max", "Highest day"], ["avg", "Daily average"]];
  var EXTRAS = [["Offloading 40 ft container", 55], ["Offloading 20 ft container", 35], ["Offloading half lorry", 15], ["Outbound handling", 0], ["Inventory charges", 0], ["After hours (per hour)", 25], ["Other", 0]];

  function num(x) { return Number(x) || 0; }
  function r2(x) { return Math.round(num(x) * 100) / 100; }
  function r3(x) { return Math.round(num(x) * 1000) / 1000; }
  /** 8.9.113 owner: "round CBM UP" (company side) – 73.641 → 73.65; a whole 2-decimal number stays */
  function up2(x) { return Math.ceil(Math.round(num(x) * 1000) / 10 - 1e-6) / 100; }
  function k3(x) { return r3(x).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function pad(n) { return ("0" + n).slice(-2); }
  function addDays(ds, n) { var d = new Date(ds + "T12:00:00"); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function lastDay(ym) { return ym + "-" + pad(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate()); }
  function addYm(ym, n) { var d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1); return d.getFullYear() + "-" + pad(d.getMonth() + 1); }
  function dmy(ds) { return ds ? ds.slice(8, 10) + "-" + ds.slice(5, 7) + "-" + ds.slice(0, 4) : ""; }
  function hasV(x) { return x !== undefined && x !== null && x !== ""; }
  function mName(m) { return (METHODS.filter(function (x) { return x[0] === m; })[0] || ["", "No price card"])[1]; }
  function unitOf(m) { return (METHODS.filter(function (x) { return x[0] === m; })[0] || ["", "", "KD"])[2]; }

  /** the card with older 7.13 fields read in */
  function norm(c) {
    c = c || {};
    var o = {}; for (var k in c) o[k] = c[k];
    if (!o.method) { if (num(c.daily) > 0) { o.method = "day"; o.rate = num(c.daily); } else if (num(c.weekly) > 0) { o.method = "week"; o.rate = num(c.weekly); } }
    if (o.r2 === undefined) o.r2 = o.method === "week" || o.method === "ship";
    o.billDay = num(o.billDay) >= 1 && num(o.billDay) <= 28 ? Math.floor(num(o.billDay)) : 1;
    o.payDays = num(o.payDays) > 0 ? num(o.payDays) : 30;
    return o;
  }
  function periodOf(card, ym) {
    var bd = card.billDay || 1;
    return bd === 1 ? { from: ym + "-01", to: lastDay(ym) } : { from: ym + "-" + pad(bd), to: addDays(addYm(ym, 1) + "-" + pad(bd), -1) };
  }

  /**
   * THE CALCULATION – pure (tested on its own). ev = [{d: "YYYY-MM-DD", c: CBM (+ in / − out), t: "in" | "out" | "adj", id, no}],
   * card = norm(card), ym = "YYYY-MM". Returns {period, lines [{desc, qty, rate, amount, note}], storage, min, extras, total, cbm {...}, days [...]}.
   */
  function calc(ev, card, ym) {
    card = norm(card);
    var p = periodOf(card, ym), m = card.method, rate = num(card.rate), sd = card.startDate || "", useStart = !!sd && hasV(card.startCbm);
    ev = (ev || []).filter(function (x) { return x && x.d; }).slice().sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; });
    var rc = function (x) { return card.r2 ? up2(x) : r3(x); };
    /** CBM in store at the end of day D */
    function hold(D) {
      var s = 0;
      if (useStart) { if (D < sd) return 0; s = num(card.startCbm); ev.forEach(function (x) { if (x.d > sd && x.d <= D) s += num(x.c); }); }
      else ev.forEach(function (x) { if (x.d <= D) s += num(x.c); });
      return Math.max(0, r3(s));
    }
    var days = [], d;
    for (d = p.from; d <= p.to && days.length < 40; d = addDays(d, 1)) {
      var inC = 0, outC = 0;
      ev.forEach(function (x) { if (x.d === d && (!useStart || d > sd)) { if (num(x.c) >= 0) inC += num(x.c); else outC -= num(x.c); } });
      days.push({ date: d, inC: r3(inC), outC: r3(outC), close: hold(d) });
    }
    var open = hold(addDays(p.from, -1)), lines = [], storage = 0;
    var maxC = 0, sum = 0; days.forEach(function (x) { if (x.close > maxC) maxC = x.close; sum += x.close; });
    var cbm = { open: open, close: days.length ? days[days.length - 1].close : open, max: r3(maxC), avg: days.length ? r3(sum / days.length) : 0,
      inC: r3(days.reduce(function (s, x) { return s + x.inC; }, 0)), outC: r3(days.reduce(function (s, x) { return s + x.outC; }, 0)) };

    if (m === "day") {
      days.forEach(function (x) { x.amount = x.close * rate; storage += x.amount; });
      storage = r3(storage);
      lines.push({ desc: "STORAGE CHARGES " + dmy(p.from) + " TO " + dmy(p.to) + " · CLOSING VOLUME " + k3(cbm.close) + " CBM", qty: r3(sum), unit: "CBM-days", rate: rate, amount: storage,
        iv: "STORAGE CHARGES\n" + dmy(p.from) + " TO " + dmy(p.to) + "\nCLOSING VOLUME - " + k3(cbm.close) + "CBM", iq: "", ir: "",
        note: days.length + " days · each day's closing CBM × " + k3(rate) + " KD" });
    } else if (m === "week") {
      var w = 0, dayRate = r3(rate / 7);
      for (d = p.from; d <= p.to; d = addDays(d, 7)) {
        w++;
        var e2 = addDays(d, 6); if (e2 > p.to) e2 = p.to;
        var n = Math.round((new Date(e2 + "T12:00:00") - new Date(d + "T12:00:00")) / 864e5) + 1;
        var c1 = rc(hold(d)), am = n >= 7 ? r3(c1 * rate) : r3(c1 * dayRate * n);
        storage += am;
        lines.push({ desc: "STORAGE CHARGES - WEEK " + w + " (" + dmy(d) + " – " + dmy(e2) + ") - " + c1 + " CBM", qty: c1, unit: "CBM", rate: n >= 7 ? rate : r3(dayRate * n), amount: am,
          iv: "STORAGE CHARGES - WEEK " + w + "\n" + dmy(d) + " TO " + dmy(e2) + (n >= 7 ? "" : " (" + n + " DAYS)") + " - " + c1 + " CBM", iq: c1, ir: n >= 7 ? rate : r3(dayRate * n),
          note: n >= 7 ? c1 + " CBM on " + dmy(d) + " × " + k3(rate) + " KD" : "Short week, " + n + " days: " + c1 + " CBM × " + k3(dayRate) + " KD a day × " + n });
      }
      storage = r3(storage);
    } else if (m === "ship") {
      // shipments = Goods IN notes (and the start CBM as one "opening" shipment); goods out come off the oldest shipment first
      var sh = [], byId = {};
      if (useStart && num(card.startCbm) > 0) sh.push({ id: "_start", no: "Opening CBM", d: sd, cbm: num(card.startCbm), left: num(card.startCbm), outs: [] });
      ev.forEach(function (x) {
        if (useStart && x.d <= sd) return;
        if (x.t === "in" && num(x.c) > 0) { var s = byId[x.id]; if (!s) { s = byId[x.id] = { id: x.id, no: x.no || "", d: x.d, cbm: 0 }; sh.push(s); } s.cbm += num(x.c); }
      });
      sh.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; });
      // remaining CBM of each shipment at the end of day D
      var leftAt = function (D) {
        var left = sh.map(function (s) { return s.d <= D ? s.cbm : 0; });
        ev.forEach(function (x) {
          if (x.d > D || (useStart && x.d <= sd) || num(x.c) >= 0) return;
          var take = -num(x.c);
          for (var i = 0; i < sh.length && take > 1e-9; i++) { if (sh[i].d > x.d) continue; var t = Math.min(left[i], take); left[i] -= t; take -= t; }
        });
        return left;
      };
      sh.forEach(function (s, i) {
        for (var cs = s.d; cs <= p.to; cs = addDays(cs, 7)) {
          if (cs < p.from) continue;
          var c2 = rc(Math.max(0, leftAt(cs)[i]));
          if (c2 <= 0) break;
          var am2 = r3(c2 * rate); storage += am2;
          lines.push({ desc: "STORAGE CHARGES " + dmy(cs) + " TO " + dmy(addDays(cs, 6)) + " · " + (s.no || "shipment") + " (in " + dmy(s.d) + ") - " + c2 + " CBM", qty: c2, unit: "CBM", rate: rate, amount: am2,
            iv: "STORAGE CHARGES - " + dmy(cs) + " TO " + dmy(addDays(cs, 6)) + "\n" + (s.no || "SHIPMENT") + " (IN " + dmy(s.d) + ") - " + c2 + " CBM", iq: c2, ir: rate,
            note: "Week from the shipment's day: " + c2 + " CBM × " + k3(rate) + " KD" });
        }
      });
      lines.sort(function (a, b) { return a.desc.slice(16, 26).split("-").reverse().join("") < b.desc.slice(16, 26).split("-").reverse().join("") ? -1 : 1; });
      storage = r3(storage);
    } else if (m === "month") {
      var basis = card.basis || "end", q = rc(basis === "max" ? cbm.max : basis === "avg" ? cbm.avg : cbm.close);
      storage = r3(q * rate);
      lines.push({ desc: "STORAGE CHARGES " + dmy(p.from) + " TO " + dmy(p.to) + " - " + q + " CBM", qty: q, unit: "CBM", rate: rate, amount: storage,
        iv: "STORAGE CHARGES\n" + dmy(p.from) + " TO " + dmy(p.to) + "\nVOLUME - " + q + " CBM", iq: q, ir: rate,
        note: q + " CBM (" + (BASIS.filter(function (b) { return b[0] === basis; })[0] || BASIS[0])[1].toLowerCase() + ") × " + k3(rate) + " KD" });
    } else if (m === "sqm" || m === "shelf") {
      var qq = num(card.qty), un = m === "sqm" ? "SQM" : "shelves";
      storage = r3(qq * rate);
      lines.push({ desc: "STORAGE CHARGES " + dmy(p.from) + " TO " + dmy(p.to) + " - " + qq + " " + un, qty: qq, unit: un, rate: rate, amount: storage,
        iv: "STORAGE CHARGES\n" + dmy(p.from) + " TO " + dmy(p.to) + " - " + qq + " " + un.toUpperCase(), iq: qq, ir: rate, note: qq + " " + un + " × " + k3(rate) + " KD a month" });
    }
    // 8.9.183 fixed space: containers, SQM, shelves, locations – by month / week / day, only for the days inside from / to
    moreOf(card).forEach(function (x) {
      var a = x.from && x.from > p.from ? x.from : p.from, b = x.to && x.to < p.to ? x.to : p.to;
      if (a > b) return;
      var n = daysN(a, b), all = daysN(p.from, p.to), rt = num(x.r), u, how;
      if (x.per === "day") { u = r3(rt * n); how = n + " days × " + k3(rt); }
      else if (x.per === "week") { var fw = Math.floor(n / 7), rs = n % 7, dr = r3(rt / 7); u = r3(fw * rt + rs * dr); how = fw + " weeks × " + k3(rt) + (rs ? " + " + rs + " days × " + k3(dr) : ""); }
      else { u = n >= all ? rt : r3(rt * n / all); how = n >= all ? k3(rt) + " a month" : n + " of " + all + " days of " + k3(rt); }
      var am3 = r3(num(x.q) * u); storage = r3(storage + am3);
      lines.push({ desc: "STORAGE CHARGES " + dmy(a) + " TO " + dmy(b) + " - " + moreQty(x), qty: num(x.q), unit: kindOf(x.k)[1], rate: u, amount: am3,
        iv: "STORAGE CHARGES\n" + dmy(a) + " TO " + dmy(b) + " - " + moreQty(x).toUpperCase().replace("×", "X"), iq: num(x.q), ir: u, note: moreQty(x) + " × " + k3(u) + " KD each (" + how + ")" });
    });
    var min = 0;
    if (m && num(card.min) > storage + 1e-9) { min = r3(num(card.min) - storage); lines.push({ desc: "MINIMUM MONTHLY CHARGE (" + k3(card.min) + " KD)", qty: 1, unit: "", rate: min, amount: min, iv: "MINIMUM MONTHLY CHARGE (" + k3(card.min) + " KD)", iq: "", ir: "", note: "Storage " + k3(storage) + " KD is under the minimum " + k3(card.min) + " KD", min: true }); }
    var extras = 0;
    ((card.ex || {})[ym] || []).forEach(function (x, i) {
      var a = r3(num(x.q) * num(x.r)); extras += a;
      lines.push({ desc: String(x.n || "Extra").toUpperCase() + (num(x.q) !== 1 ? " × " + num(x.q) : ""), qty: num(x.q), unit: "", rate: num(x.r), amount: a,
        iv: String(x.n || "Extra").toUpperCase(), iq: num(x.q) !== 1 ? num(x.q) : "", ir: num(x.q) !== 1 ? num(x.r) : "", note: "Extra charge", extra: i });
    });
    var total = r3(storage + min + extras), inv = (card.inv || {})[ym];
    return { ym: ym, period: p, method: m, rate: rate, lines: lines, storage: storage, min: min, extras: r3(extras), total: total, cbm: cbm, days: days,
      inv: hasV(inv) ? r3(inv) : null, diff: hasV(inv) ? r3(total - num(inv)) : null };
  }

  /* ---------- data ---------- */
  function can() { A = A || window.EZApp; return !!(A && A.st && A.st.user && A.isMainOwner && A.isMainOwner()); }
  function db() { return A.S.db(); }
  function custList() { return (window.EZWh && window.EZWh.customers && window.EZWh.customers()) || []; }
  function custName(id) { var c = custList().filter(function (x) { return x.id === id; })[0]; return c ? c.name : "(customer removed)"; }
  function card(cid) { return norm(B.cards[cid]); }
  function hasCard(cid) { var c = card(cid); if (jobOn(c)) return true; return !!c.method && (num(c.rate) > 0 && c.method !== "fix" || moreOf(c).length > 0); }
  /** 8.9.183 how a customer is charged, in words: "CBM per month · 14.000 KD per CBM a month + 2 × 40 ft container × 90.000 KD a month" */
  /** 8.9.184 charged by job order (joborders.js) */
  function jobOn(c) { return !!(c && c.byJob === true && window.EZJobs); }
  function jobYm(c, ym) { var f = c.jobFrom > "2027-01" ? c.jobFrom : "2027-01"; return jobOn(c) && ym >= f; }
  function cardText(cd) {
    if (jobOn(cd)) { var np = (cd.plist || []).length; return "By job order · " + np + (np === 1 ? " price" : " prices"); }
    var a = [];
    if (cd.method && cd.method !== "fix") a.push(mName(cd.method) + " · " + k3(cd.rate) + " " + unitOf(cd.method) + (cd.method === "sqm" || cd.method === "shelf" ? " × " + num(cd.qty) + (cd.method === "sqm" ? " SQM" : " shelves") : ""));
    return a.concat(moreOf(cd).map(moreTxt)).join(" + ");
  }
  /** 8.9.183 what is charged now: [{u: cbm | sqm | shelf | loc | cont, n (null = the CBM held), t: text}] ([] = no price card) */
  function units(cid) {
    if (!hasCard(cid)) return [];
    var cd = card(cid), td = (A || window.EZApp).today(), o = [], m = cd.method, more = moreOf(cd);
    if (jobOn(cd)) { // 8.9.184: the open job orders of the customer
      var js = EZJobs.jobsOf(cid).filter(function (j) { return EZJobs.isSet(j) && j.jobStatus !== "cancelled" && !(j.endDate && j.endDate < td); });
      if (js.some(function (j) { return j.bill.some(function (b) { return b.k === "cbm"; }); })) {
        var s0 = B.stock[cid], n0 = null; if (!s0) loadEv(cid);
        if (s0 && s0.jev) { var L0 = EZJobs.ledger(s0.jev, js); n0 = 0; js.forEach(function (j) { if (!j.bill.some(function (b) { return b.k === "cbm"; })) return; n0 += Math.max(0, (L0.by[j.id] || []).reduce(function (t, x) { return t + x.c; }, 0)); }); n0 = r3(n0); }
        o.push({ u: "cbm", n: n0 });
      }
      var fx = 0; js.forEach(function (j) { j.bill.forEach(function (b) { if (b.k === "fix" && !(j.startDate && j.startDate > td) && !(b.to && b.to < td)) fx += num(b.q); }); }); // fixed price: the CBM it covers
      if (fx) { if (!o.length) o.push({ u: "cbm", n: r3(fx) }); else if (o[0].n !== null) o[0].n = r3(o[0].n + fx); }
      more = []; js.forEach(function (j) { j.bill.forEach(function (b) { if (b.k !== "cbm" && b.k !== "fix") more.push({ k: b.k, q: b.q, from: j.startDate || "", to: b.to || "" }); }); });
      m = "fix";
    }
    if (m === "sqm" || m === "shelf") o.push({ u: m, n: num(cd.qty) }); else if (m !== "fix") o.push({ u: "cbm", n: null });
    more.forEach(function (x) {
      if ((x.from && x.from > td) || (x.to && x.to < td)) return;
      var u = kindOf(x.k)[2], h = o.filter(function (y) { return y.u === u; })[0];
      if (!h) { h = { u: u, n: 0 }; o.push(h); }
      h.n = r3(h.n + num(x.q)); if (u === "cont") h.t = (h.t ? h.t + " + " : "") + num(x.q) + " × " + kindOf(x.k)[1].replace(" container", "");
    });
    return o;
  }
  function watch() {
    if (B.unsub || !can()) return;
    B.unsub = db().collection("storagerates").onSnapshot(function (s) {
      B.cards = {}; s.docs.forEach(function (d) { B.cards[d.id] = d.data(); }); B.loaded = true; B.err = ""; A.refresh();
    }, function (er) { B.loaded = true; B.err = (er && er.message) || "Not allowed"; B.unsub = null; A.refresh(); });
  }
  /** the customer's CBM changes from the stock engine (goods notes + stock-count adjustments; moves between shelves / warehouses cancel out) */
  function loadEv(cid, force) {
    var s = B.stock[cid];
    if (B.busy[cid] || (!force && s && Date.now() - s.at < 120000) || !window.EZInv || !window.EZInv.stockCust) return;
    B.busy[cid] = true;
    window.EZInv.stockCust(cid).then(function (bs) {
      var ev = [], real = 0;
      bs.forEach(function (b) {
        real += num(b.cbm);
        (b.ev || []).forEach(function (v) {
          if (v.tr && !v.adj) return; // a move: off one place, on another – the customer's total stays
          var out = v.type === "out" || v.type === "mvout";
          ev.push({ d: v.date || "", c: (out ? -1 : 1) * num(v.cbm), t: v.adj ? "adj" : out ? "out" : "in", id: v.id || "", no: v.no || "" });
        });
      });
      // 8.9.183: pieces that left with less / more CBM than they came in with – the stock says 0 but the CBM sum keeps the rest
      var off = r3(ev.reduce(function (t, v) { return t + num(v.c); }, 0) - real);
      B.stock[cid] = { at: Date.now(), ev: ev, jev: window.EZJobs ? EZJobs.evOf(bs) : null, off: Math.abs(off) > 0.01 ? off : 0, real: r3(real) }; B.busy[cid] = false; A.refresh();
    }).catch(function (er) { B.busy[cid] = false; B.stock[cid] = { at: Date.now(), ev: [], err: (er && er.message) || "Could not read" }; A.refresh(); });
  }
  function result(cid, ym) {
    var s = B.stock[cid];
    if (!s) { loadEv(cid); return null; }
    var cd = card(cid);
    return jobYm(cd, ym) ? jobResult(cid, cd, s, ym) : calc(s.ev, cd, ym);
  }
  /** 8.9.184 the month worked out job order by job order; same shape as calc(). only = one job order's invoice (no minimum) */
  function jobResult(cid, cd, s, ym, only) {
    var P = periodOf(cd, ym), w = calc(s.ev, { method: "", billDay: cd.billDay }, ym), J = EZJobs.calc(s.jev || [], cd, EZJobs.jobsOf(cid), ym, P);
    var lines = J.lines.filter(function (l) { return !only || l.jid === only; }), st = r3(lines.reduce(function (t, l) { return t + l.amount; }, 0)), min = 0, ex = 0;
    if (!only && cd.jobInv !== "each" && num(cd.min) > st + 1e-9) { min = r3(num(cd.min) - st); lines.push({ desc: "MINIMUM MONTHLY CHARGE (" + k3(cd.min) + " KD)", qty: 1, unit: "", rate: min, amount: min, iv: "MINIMUM MONTHLY CHARGE (" + k3(cd.min) + " KD)", iq: "", ir: "", note: "Storage " + k3(st) + " KD is under the minimum " + k3(cd.min) + " KD", min: true }); }
    ((cd.ex || {})[ym] || []).forEach(function (x, i) {
      if (only && x.j !== only) return;
      var a = r3(num(x.q) * num(x.r)), jn = x.j ? (EZJobs.job(x.j) || {}).jobNo || "" : ""; ex += a;
      lines.push({ jid: x.j || "", desc: (jn ? jn + " · " : "") + String(x.n || "Extra").toUpperCase() + (num(x.q) !== 1 ? " × " + num(x.q) : ""), qty: num(x.q), unit: "", rate: num(x.r), amount: a,
        iv: (jn ? "JOB ORDER " + jn + "\n" : "") + String(x.n || "Extra").toUpperCase(), iq: num(x.q) !== 1 ? num(x.q) : "", ir: num(x.q) !== 1 ? num(x.r) : "", note: "Extra charge", extra: i });
    });
    if (cd.jobInv === "each" && num(cd.min) > st + 1e-9 && !only) J.warn.push({ k: "min", t: "The minimum " + k3(cd.min) + " KD a month is not reached (" + k3(st) + "). With one invoice for each job order it is not added – add it as an extra charge" });
    var total = r3(st + min + ex), inv = (cd.inv || {})[ym];
    var js = {}; lines.forEach(function (l) { if (l.jid) js[l.jid] = 1; });
    // one job order's invoice: its own first and last day
    var own = only ? lines.filter(function (l) { return l.a; }) : [], pf = own.map(function (l) { return l.a; }).sort()[0], pt = own.map(function (l) { return l.z; }).sort().pop();
    return { byJob: true, only: only || "", warn: only ? J.warn.filter(function (w) { return !w.job || w.job === only; }) : J.warn, jobs: Object.keys(js), ym: ym, period: only ? { from: pf || P.from, to: pt || P.to } : { from: P.from, to: J.period.to > P.to ? J.period.to : P.to }, method: "job", rate: 0, lines: lines, storage: st, min: min, extras: r3(ex), total: total, cbm: w.cbm, days: w.days,
      inv: hasV(inv) ? r3(inv) : null, diff: hasV(inv) ? r3(total - num(inv)) : null };
  }
  function resultJob(cid, ym, jid) { var s = B.stock[cid], cd = card(cid); if (!s) { loadEv(cid); return null; } return jobYm(cd, ym) ? jobResult(cid, cd, s, ym, jid) : null; }
  function save(cid, data) {
    data.updatedAt = Date.now(); data.updatedBy = (A.st.user || {}).name || ""; data.updatedByUid = (A.st.user || {}).uid || "";
    return db().collection("storagerates").doc(cid).set(data, { merge: true });
  }
  function errText(er) { var m = (er && er.message) || String(er || ""); return /permission/i.test(m) ? "Not allowed." : m; }

  /* ---------- screens ---------- */
  function e(s) { return A.esc(s); }
  function ymNow() { return A.today().slice(0, 7); }
  function monName(ym) { return new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" }); }
  function monBar() {
    return '<div class="bl-mon"><button class="btn small" data-bl="mon" data-v="-1" aria-label="Month before">‹</button><b>' + e(monName(B.ym)) + '</b><button class="btn small" data-bl="mon" data-v="1" aria-label="Next month">›</button></div>';
  }
  function chk(r) {
    if (!r || r.inv === null) return "";
    if (Math.abs(r.diff) < 0.0005) return '<span class="status good">✓ Same as our invoice</span>';
    return '<span class="status bad">' + (r.diff > 0 ? "App " + k3(r.diff) + " KD more" : "App " + k3(-r.diff) + " KD less") + " than our invoice (" + k3(r.inv) + ")</span>";
  }
  function viewAll() {
    if (!B.ym) B.ym = ymNow();
    watch();
    var h = '<div class="page-head"><h1>💰 Billing check</h1><p class="sub">Price card of each customer → what the app works out for the month from the goods notes. Only you see this. It only reads – nothing is changed.</p></div>' +
      '<div class="bl-safe">🔒 Open a customer → check the amount → “🧾 Make invoice” (EZ-INV, our format, every box editable).</div><div class="row bl-acts"><a class="btn small primary" href="#/binv/month">📅 Invoices to send</a><a class="btn small" href="#/binv">🧾 Invoices &amp; payments</a></div>' + monBar();
    if (B.err) return h + '<div class="card"><b>Could not read the price cards.</b><p class="sub">' + e(B.err) + "</p></div>";
    if (!B.loaded) return h + '<div class="card"><p class="sub">Loading…</p></div>';
    var cs = custList().filter(function (c) { return c.active !== false || hasCard(c.id); }).slice().sort(function (a, b) { return String(a.name || "").localeCompare(String(b.name || "")); });
    var withC = cs.filter(function (c) { return hasCard(c.id); }), without = cs.filter(function (c) { return !hasCard(c.id); });
    var tot = 0, same = 0, diff = 0, wait = 0;
    var rows = withC.map(function (c) {
      var r = result(c.id, B.ym), cd = card(c.id);
      if (!r) { wait++; return '<a class="item" href="#/bill/c/' + e(c.id) + '"><div class="main"><b>' + e(c.name) + "</b><span>" + e(mName(cd.method)) + ' · reading the goods notes…</span></div></a>'; }
      tot += r.total; if (r.inv !== null) { if (Math.abs(r.diff) < 0.0005) same++; else diff++; }
      return '<a class="item" href="#/bill/c/' + e(c.id) + '"><div class="main"><b>' + e(c.name) + "</b><span>" + (SVC[cd.svc] ? SVC[cd.svc] + " · " : "") + e(cardText(cd)) +
        (num(cd.min) ? " · min " + k3(cd.min) : "") + " · " + e(dmy(r.period.from)) + " – " + e(dmy(r.period.to)) + "</span>" + chk(r) + '</div><div class="side"><b class="bl-amt">' + k3(r.total) + '</b><span class="sub" style="margin:0;font-size:12px">KD</span></div></a>';
    }).join("");
    h += '<div class="bl-kpis"><div><b>' + withC.length + "</b><span>price cards</span></div><div><b>" + k3(tot) + "</b><span>KD worked out" + (wait ? " (" + wait + " reading…)" : "") + "</span></div><div><b>" + same + " / " + (same + diff) + "</b><span>same as invoice</span></div></div>";
    h += '<div class="section-title"><h2>Customers with a price card</h2></div>' + (withC.length ? '<div class="list card flush">' + rows + "</div>" : '<div class="card"><p class="sub">No price card yet. Add one below.</p></div>');
    h += '<div class="section-title"><h2>No price card yet (' + without.length + ")</h2></div>" + (without.length ? '<div class="list card flush">' + without.map(function (c) {
      return '<div class="item"><div class="main"><b>' + e(c.name) + '</b></div><div class="side"><button class="btn small primary" data-bl="card" data-v="' + e(c.id) + '">+ Price card</button></div></div>';
    }).join("") + "</div>" : "");
    return h;
  }
  function viewOne(cid, ym) {
    if (ym && /^\d{4}-\d{2}$/.test(ym)) B.ym = ym;
    if (!B.ym) B.ym = ymNow();
    watch();
    var h = '<a class="link back-link" href="#/bill">← Billing check</a><div class="page-head"><h1>' + e(custName(cid)) + "</h1></div>";
    if (!B.loaded) return h + '<div class="card"><p class="sub">Loading…</p></div>';
    var cd = card(cid);
    h += '<div class="card bl-card"><div class="bl-ch"><div><b>💳 Price card</b><span>' + (hasCard(cid) ? (SVC[cd.svc] ? "<b>" + SVC[cd.svc] + "</b> · " : "") + e(cardText(cd)) +
      (cd.method === "month" && !jobOn(cd) ? " · " + e((BASIS.filter(function (b) { return b[0] === (cd.basis || "end"); })[0] || BASIS[0])[1].toLowerCase()) : "") +
      (num(cd.min) ? " · minimum " + k3(cd.min) + " KD a month" : "") + " · billing " + (cd.billDay === 1 ? "calendar month" : "from day " + cd.billDay) + " · pay in " + cd.payDays + " days" +
      (cd.startDate && hasV(cd.startCbm) ? "<br>Start: " + k3(cd.startCbm) + " CBM on " + e(dmy(cd.startDate)) + " + goods IN − OUT after it" : jobOn(cd) ? "<br>Months before: " + e(cd.method ? cardText(Object.assign({}, cd, { byJob: false })) : "no old price card") : "<br>CBM from the goods notes") +
      (cd.note ? "<br>" + e(cd.note) : "") : "No price card yet") + '</span></div><button class="btn small" data-bl="card" data-v="' + e(cid) + '">' + (hasCard(cid) ? "✏️ Change" : "+ Price card") + "</button></div></div>";
    if (window.EZJobs) h += EZJobs.billCard(cid, cd);
    if (!hasCard(cid)) return h;
    h += monBar();
    if (jobOn(cd) && !jobYm(cd, B.ym)) h += '<div class="bl-safe">This month is before the start of billing by job order, so the old price card is used' + (cd.method ? "" : " – there is none") + ".</div>";
    var r = result(cid, B.ym);
    if (!r) return h + '<div class="card"><p class="sub">Reading the goods notes…</p></div>';
    if ((B.stock[cid] || {}).err) h += '<div class="card"><p class="sub bad-text">Could not read the goods notes: ' + e(B.stock[cid].err) + "</p></div>";
    var off = num((B.stock[cid] || {}).off);
    if (r.byJob) h += r.warn.map(function (w) { return '<div class="banner bad jo-wn">⚠ <span>' + e(w.t) + "." + (w.k === "none" ? ' <a href="#/jo/old/' + e(cid) + '">Add it →</a>' : w.k === "set" || w.k === "end" || w.k === "date" ? ' <button type="button" class="link" data-jo="edit" data-v="' + e(w.job) + '">Open the job order →</button>' : w.k === "price" ? ' <button type="button" class="link" data-jo="price" data-v="' + e(cid) + '">Add the price →</button>' : "") + "</span></div>"; }).join("");
    if (off && !r.byJob && cd.method !== "sqm" && cd.method !== "shelf" && cd.method !== "fix") h += '<div class="banner bad"><b>⚠ Check the CBM before you invoice</b><br>The goods really in stock now are ' + k3(B.stock[cid].real) + " CBM, but IN − OUT on the notes gives " + k3(Math.abs(off)) + " CBM " + (off > 0 ? "more" : "less") +
      ". Some goods went out with a different CBM than they came in with. Open this customer's older Goods OUT notes → Edit → Save changes, or correct the CBM on the invoice.</div>";
    h += '<div class="bl-hero"><span>' + e(dmy(r.period.from)) + " – " + e(dmy(r.period.to)) + "</span><b>" + k3(r.total) + ' KD</b><em>Storage ' + k3(r.storage) + (r.min ? " + minimum " + k3(r.min) : "") + (r.extras ? " + extras " + k3(r.extras) : "") + "</em>" +
      (r.period.to >= A.today() ? '<em class="bl-est">⏳ Period not finished – days after today are counted with today\'s CBM (estimate)</em>' : "") + "</div>";
    h += '<div class="card bl-inv"><div class="row"><label for="bl-inv"><b>Amount on our invoice</b> (to check)</label><input id="bl-inv" type="number" step="0.001" inputmode="decimal" value="' + (r.inv !== null ? r.inv : "") + '" placeholder="e.g. 867.273"><button class="btn small" data-bl="inv" data-v="' + e(cid) + '">Save</button></div>' + chk(r) + "</div>";
    h += '<div class="section-title"><h2>Lines</h2></div><div class="card flush bl-lines">' +
      r.lines.map(function (l, i) {
        return '<div class="bl-ln' + (l.min ? " bl-min" : "") + '"><div class="bl-lm"><b>' + (i + 1) + ". " + e(l.desc) + "</b><span>" + e(l.note || "") +
          (l.extra !== undefined ? ' · <button class="link bad-link" data-bl="exdel" data-v="' + e(cid) + '" data-i="' + l.extra + '">remove</button>' : "") + '</span></div><b class="bl-lk">' + k3(l.amount) + "</b></div>";
      }).join("") + '<div class="bl-ln bl-tot"><div class="bl-lm"><b>Total</b></div><b class="bl-lk">' + k3(r.total) + " KD</b></div></div>";
    var made = window.EZInvoice ? window.EZInvoice.forPeriod(cid, B.ym) : [];
    if (r.byJob && cd.jobInv === "each") {
      var rest = r.lines.filter(function (l) { return !l.jid; });
      h += '<div class="section-title"><h2>One invoice for each job order</h2></div><div class="card flush">' + r.jobs.map(function (jid) {
        var j = EZJobs.job(jid) || {}, t = r3(r.lines.filter(function (l) { return l.jid === jid; }).reduce(function (s, l) { return s + l.amount; }, 0)), mj = made.filter(function (v) { return v.jobId === jid; });
        return '<div class="bl-ln"><div class="bl-lm"><b>' + e(j.jobNo || "") + " · " + k3(t) + " KD</b><span>" + e(EZJobs.text(j)) + "</span>" + mj.map(function (v) { return '<a class="link" href="#/binv/i/' + e(v.id) + '">✓ ' + e(v.no) + " · " + k3(v.total) + " KD</a>"; }).join("") + '</div><a class="btn small' + (mj.length ? "" : " primary") + '" href="#/binv/new/' + e(cid) + "/" + e(B.ym) + "/" + e(jid) + '">🧾 ' + (mj.length ? "Another" : "Make invoice") + "</a></div>";
      }).join("") + "</div>" + (rest.length ? '<div class="banner bad">⚠ ' + rest.length + " extra charge(s) have no job order, so they are on no invoice. Remove them and add them again with the job order.</div>" : "");
    } else h += '<div class="card bl-mk">' + (made.length ? made.map(function (v) { return '<a class="link" href="#/binv/i/' + e(v.id) + '">✓ ' + e(v.no) + " · " + k3(v.total) + " KD</a>"; }).join("<br>") + "<br>" : "") +
      '<a class="btn primary" href="#/binv/new/' + e(cid) + "/" + e(B.ym) + '">🧾 ' + (made.length ? "Make another invoice" : "Make invoice") + " for " + e(monName(B.ym)) + "</a></div>";
    h += '<div class="row bl-acts"><button class="btn small" data-bl="extra" data-v="' + e(cid) + '">+ Extra charge</button><button class="btn small" data-bl="xls" data-v="' + e(cid) + '">⬇ Excel (day by day)</button><button class="btn small" data-bl="reload" data-v="' + e(cid) + '">↻ Read again</button></div>';
    h += '<div class="section-title"><h2>CBM in the period</h2></div><div class="bl-kpis"><div><b>' + k3(r.cbm.open) + "</b><span>opening</span></div><div><b>+" + k3(r.cbm.inC) + "</b><span>goods in</span></div><div><b>−" + k3(r.cbm.outC) +
      "</b><span>goods out</span></div><div><b>" + k3(r.cbm.close) + "</b><span>closing</span></div><div><b>" + k3(r.cbm.max) + "</b><span>highest day</span></div><div><b>" + k3(r.cbm.avg) + "</b><span>daily average</span></div></div>";
    h += '<details class="bl-days"><summary>📅 Day by day (' + r.days.length + ' days)</summary><div class="card flush table-wrap"><table class="bl-t"><thead><tr><th>Date</th><th class="num">In CBM</th><th class="num">Out CBM</th><th class="num">Closing CBM</th>' + (r.method === "day" ? '<th class="num">KD</th>' : "") + "</tr></thead><tbody>" +
      r.days.map(function (x) { return "<tr><td>" + e(dmy(x.date)) + '</td><td class="num">' + (x.inC ? k3(x.inC) : "") + '</td><td class="num">' + (x.outC ? k3(x.outC) : "") + '</td><td class="num">' + k3(x.close) + "</td>" + (r.method === "day" ? '<td class="num">' + k3(x.amount) + "</td>" : "") + "</tr>"; }).join("") +
      "</tbody></table></div></details>";
    return h;
  }

  /* ---------- sheets ---------- */
  function cardSheet(cid) {
    var c = card(cid), m0 = c.method || "month";
    // 8.9.183 one row of fixed space
    var mrow = function (x) {
      x = x || {};
      var op = function (l, v) { return l.map(function (k) { return '<option value="' + k[0] + '"' + (k[0] === v ? " selected" : "") + ">" + e(k[1]) + "</option>"; }).join(""); };
      return '<div class="bl-more"><div class="bl-m1"><select class="bm-k" data-nosearch aria-label="Kind">' + op(KINDS, x.k || "c40") + '</select><button type="button" class="btn small bm-x" aria-label="Remove">×</button></div>' +
        '<div class="bl-m3"><label>How many<input class="bm-q" type="number" step="0.01" inputmode="decimal" value="' + (num(x.q) || "") + '"></label><label>KD each<input class="bm-r" type="number" step="0.001" inputmode="decimal" value="' + (num(x.r) || "") + '"></label><label>For<select class="bm-p" data-nosearch>' + op(PERS, x.per || "month") + "</select></label></div>" +
        '<div class="bl-m2"><label>From (optional)<input class="bm-f" type="date" value="' + e(x.from || "") + '"></label><label>Until (optional)<input class="bm-t" type="date" value="' + e(x.to || "") + '"></label></div></div>';
    };
    A.sheet("<h2>💳 Price card</h2><p class=\"sub\" style=\"margin:-4px 0 10px\"><b>" + e(custName(cid)) + '</b></p><div class="stack">' +
      '<div class="field"><label>How we charge</label><select id="bl-m" data-nosearch>' + METHODS.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === m0 ? " selected" : "") + ">" + e(x[1]) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field bl-rw"><label id="bl-rl">Rate (' + e(unitOf(m0)) + ')</label><input id="bl-r" type="number" step="0.001" inputmode="decimal" value="' + (num(c.rate) || "") + '"></div>' +
      '<div class="field bl-q"><label id="bl-ql">How many</label><input id="bl-q" type="number" step="0.01" inputmode="decimal" value="' + (num(c.qty) || "") + '"></div>' +
      '<div class="field bl-b"><label>Which CBM of the month</label><select id="bl-b" data-nosearch>' + BASIS.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === (c.basis || "end") ? " selected" : "") + ">" + e(x[1]) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label>Containers, SQM, shelves, locations <span class="bl-opt">(optional, added to the charge above)</span></label><div id="bl-mores">' + moreOf(c).map(mrow).join("") + '</div><button type="button" class="btn small" id="bl-madd">+ Add container / SQM / shelf / location</button></div>' +
      '<div class="field"><label>Service type (optional)</label><select id="bl-svc" data-nosearch><option value="">Not set</option><option value="2pl"' + (c.svc === "2pl" ? " selected" : "") + '>2PL</option><option value="3pl"' + (c.svc === "3pl" ? " selected" : "") + ">3PL</option></select></div>" +
      '<div class="field"><label>Minimum KD a month (optional)</label><input id="bl-min" type="number" step="0.001" inputmode="decimal" value="' + (num(c.min) || "") + '"></div>' +
      '<div class="field"><label>Billing period starts on day</label><select id="bl-bd" data-nosearch>' + Array.apply(null, Array(28)).map(function (_, i) { var d = i + 1; return '<option value="' + d + '"' + (d === c.billDay ? " selected" : "") + ">" + (d === 1 ? "1 – calendar month" : d + " (to day " + (d - 1) + " next month)") + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label>Payment days</label><input id="bl-pd" type="number" step="1" inputmode="numeric" value="' + c.payDays + '"></div>' +
      '<label class="fuel-tog"><input type="checkbox" id="bl-r2"' + (c.r2 ? " checked" : "") + "> Round the CBM to 2 decimals (like our invoices)</label>" +
      '<div class="field"><label>Start CBM (optional – goods there before the app)</label><div class="row"><input id="bl-sc" type="number" step="0.001" inputmode="decimal" placeholder="CBM" value="' + (hasV(c.startCbm) ? c.startCbm : "") + '"><input id="bl-sd" type="date" value="' + e(c.startDate || "") + '"></div><span class="sub" style="font-size:12px">Empty = the CBM from the goods notes only.</span></div>' +
      '<div class="field"><label>Note (optional)</label><input id="bl-n" value="' + e(c.note || "") + '" placeholder="e.g. Agreement EZ-JO-00152"></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="bl-save">Save price card</button></div></div>', function (el, close) {
      var sync = function () {
        var m = el.querySelector("#bl-m").value;
        el.querySelector("#bl-rl").textContent = "Rate (" + unitOf(m) + ")";
        el.querySelector(".bl-q").style.display = m === "sqm" || m === "shelf" ? "" : "none";
        el.querySelector("#bl-ql").textContent = m === "sqm" ? "SQM rented" : "Number of shelves";
        el.querySelector(".bl-b").style.display = m === "month" ? "" : "none";
        el.querySelector(".bl-rw").style.display = m === "fix" ? "none" : "";
        el.querySelector(".bl-opt").style.display = m === "fix" ? "none" : "";
        if (m === "fix" && !el.querySelector(".bl-more")) el.querySelector("#bl-mores").insertAdjacentHTML("beforeend", mrow());
      };
      el.querySelector("#bl-madd").onclick = function () { el.querySelector("#bl-mores").insertAdjacentHTML("beforeend", mrow()); };
      el.querySelector("#bl-mores").addEventListener("click", function (ev) { var x = ev.target.closest(".bm-x"); if (x) x.closest(".bl-more").remove(); });
      el.querySelector("#bl-m").onchange = function () { el.querySelector("#bl-r2").checked = this.value === "week" || this.value === "ship"; sync(); };
      sync();
      el.querySelector("#bl-save").onclick = function () {
        var m = el.querySelector("#bl-m").value, r = num(el.querySelector("#bl-r").value), q = num(el.querySelector("#bl-q").value);
        var sc = el.querySelector("#bl-sc").value.trim(), sd = el.querySelector("#bl-sd").value, pd = Math.floor(num(el.querySelector("#bl-pd").value));
        if (m !== "fix" && !(r > 0)) { A.toast("Type the rate"); return; }
        var more = [], bad = "";
        [].forEach.call(el.querySelectorAll(".bl-more"), function (d) {
          var g = function (s) { return d.querySelector(s).value; }, x = { k: g(".bm-k"), q: num(g(".bm-q")), r: num(g(".bm-r")), per: g(".bm-p"), from: g(".bm-f"), to: g(".bm-t") };
          if (!(x.q > 0) || !(x.r > 0)) bad = "Type how many and the KD for " + kindOf(x.k)[1] + ", or remove it (×)";
          else if (x.from && x.to && x.to < x.from) bad = kindOf(x.k)[1] + ": “Until” is before “From”";
          more.push(x);
        });
        if (bad) { A.toast(bad); return; }
        if (m === "fix" && !more.length) { A.toast("Add a container, SQM, shelf or location"); return; }
        if ((m === "sqm" || m === "shelf") && !(q > 0)) { A.toast(m === "sqm" ? "Type the SQM" : "Type the number of shelves"); return; }
        if ((sc !== "") !== !!sd) { A.toast("Start CBM needs both the CBM and the date"); return; }
        if (sd && sd > A.today()) { A.toast("The start date can't be in the future"); return; }
        if (!(pd > 0)) { A.toast("Type the payment days"); return; }
        var data = { more: more, svc: el.querySelector("#bl-svc").value, method: m, rate: m === "fix" ? 0 : r, qty: m === "sqm" || m === "shelf" ? q : 0, basis: el.querySelector("#bl-b").value, min: num(el.querySelector("#bl-min").value),
          billDay: Number(el.querySelector("#bl-bd").value), payDays: pd, r2: el.querySelector("#bl-r2").checked, startCbm: sc === "" ? "" : num(sc), startDate: sd,
          note: el.querySelector("#bl-n").value.trim(), customerName: custName(cid) };
        this.disabled = true;
        var btn = this;
        save(cid, data).then(function () { close(); A.toast("Price card saved"); if (location.hash.indexOf("#/bill/c/") !== 0) location.hash = "#/bill/c/" + cid; }).catch(function (er) { btn.disabled = false; A.toast(errText(er)); });
      };
    });
  }
  function extraSheet(cid) {
    var xj = jobYm(card(cid), B.ym) ? EZJobs.jobsOf(cid).filter(function (j) { return EZJobs.isSet(j) && j.jobStatus !== "cancelled"; }) : [];
    A.sheet("<h2>+ Extra charge</h2><p class=\"sub\" style=\"margin:-4px 0 10px\">" + e(custName(cid)) + " · " + e(monName(B.ym)) + '</p><div class="stack"><div class="chips">' +
      EXTRAS.map(function (x, i) { return '<button class="chip" data-i="' + i + '">' + e(x[0]) + "</button>"; }).join("") + '</div>' +
      (xj.length ? '<div class="field"><label>Job order</label><select id="bx-j"><option value="">' + (card(cid).jobInv === "each" ? "Choose…" : "Not for one job order") + "</option>" + xj.map(function (j) { return '<option value="' + e(j.id) + '">' + e(j.jobNo) + "</option>"; }).join("") + "</select></div>" : "") +
      '<div class="field"><label>What for</label><input id="bx-n"></div><div class="row"><div class="field"><label>How many</label><input id="bx-q" type="number" step="0.5" value="1"></div><div class="field"><label>KD each</label><input id="bx-r" type="number" step="0.001" inputmode="decimal"></div></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="bx-s">Add</button></div></div>', function (el, close) {
      el.querySelectorAll(".chips .chip").forEach(function (b) { b.onclick = function () { var x = EXTRAS[Number(b.getAttribute("data-i"))]; el.querySelector("#bx-n").value = x[0] === "Other" ? "" : x[0]; if (x[1]) el.querySelector("#bx-r").value = x[1]; el.querySelector(x[0] === "Other" ? "#bx-n" : "#bx-r").focus(); }; });
      el.querySelector("#bx-s").onclick = function () {
        var n = el.querySelector("#bx-n").value.trim(), q = num(el.querySelector("#bx-q").value), r = num(el.querySelector("#bx-r").value);
        if (!n) { A.toast("Type what it is for"); return; }
        if (!(q > 0) || !(r > 0)) { A.toast("Type how many and the KD"); return; }
        var ex = JSON.parse(JSON.stringify(card(cid).ex || {})); var jx = (el.querySelector("#bx-j") || {}).value || ""; if (xj.length && card(cid).jobInv === "each" && !jx) { A.toast("Choose the job order"); return; }
        (ex[B.ym] = ex[B.ym] || []).push(jx ? { n: n, q: q, r: r, j: jx, at: Date.now() } : { n: n, q: q, r: r, at: Date.now() });
        save(cid, { ex: ex }).then(function () { close(); A.toast("Extra added"); }).catch(function (er) { A.toast(errText(er)); });
      };
    });
  }
  function xls(cid) {
    var r = result(cid, B.ym); if (!r || !window.EZBackup) return;
    var nm = custName(cid), cd = card(cid);
    var lines = [["#", "Description", "How", "KD"]].concat(r.lines.map(function (l, i) { return [i + 1, l.desc, l.note || "", r3(l.amount)]; }));
    lines.push(["", "Total", "", r.total]);
    if (r.inv !== null) { lines.push(["", "Our invoice", "", r.inv]); lines.push(["", "Difference (app − invoice)", "", r.diff]); }
    var days = [["Date", "In CBM", "Out CBM", "Closing CBM"].concat(r.method === "day" ? ["KD"] : [])].concat(r.days.map(function (x) { return [dmy(x.date), x.inC, x.outC, x.close].concat(r.method === "day" ? [r3(x.amount)] : []); }));
    try {
      A.saveFile(window.EZBackup.xlsx([{ name: "Billing", rows: lines, title: nm + " · " + monName(B.ym), sub: cardText(cd) + " · " + dmy(r.period.from) + " – " + dmy(r.period.to) },
        { name: "Day by day", rows: days, title: nm + " · CBM day by day" }]), "Billing " + nm + " " + B.ym + ".xlsx");
    } catch (x) { A.toast("Could not make the Excel file"); }
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-bl]");
    if (!el || !can()) return;
    var a = el.getAttribute("data-bl"), v = el.getAttribute("data-v");
    if (a === "mon") { B.ym = addYm(B.ym || ymNow(), Number(v)); if (B.ym > addYm(ymNow(), 1)) B.ym = addYm(ymNow(), 1); A.refresh(); }
    else if (a === "card") cardSheet(v);
    else if (a === "extra") extraSheet(v);
    else if (a === "xls") xls(v);
    else if (a === "reload") { loadEv(v, true); A.toast("Reading the goods notes again…"); }
    else if (a === "inv") {
      var raw = (document.getElementById("bl-inv") || {}).value, inv = JSON.parse(JSON.stringify(card(v).inv || {}));
      if (String(raw || "").trim() === "") delete inv[B.ym]; else inv[B.ym] = num(raw);
      save(v, { inv: inv }).then(function () { A.toast("Saved"); }).catch(function (er) { A.toast(errText(er)); });
    }
    else if (a === "exdel") {
      var i = Number(el.getAttribute("data-i")), ex = JSON.parse(JSON.stringify(card(v).ex || {}));
      if (!ex[B.ym] || !ex[B.ym][i]) return;
      if (!window.confirm("Remove “" + ex[B.ym][i].n + "”?")) return;
      ex[B.ym].splice(i, 1);
      save(v, { ex: ex }).then(function () { A.toast("Removed"); }).catch(function (er) { A.toast(errText(er)); });
    }
  });

  window.EZBill = { touch: loadEv, info: function (cid) { return B.stock[cid] || null; }, units: units, cardText: cardText, cards: function () { return Object.keys(B.cards); }, svc: function (cid) { return SVC[card(cid).svc] || ""; }, calc: calc, norm: norm, periodOf: periodOf, up2: up2, card: card, hasCard: hasCard, result: result, resultJob: resultJob, jobYm: function (cid, ym) { return jobYm(card(cid), ym); }, save: save, watch: watch, loaded: function () { return B.loaded; },
    reload: function (cid) { if (!cid) { B.stock = {}; return; } delete B.stock[cid]; loadEv(cid, true); } };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      bill: function (parts) {
        A = window.EZApp;
        if (!can()) return '<div class="card"><p class="sub">Only EZ Management (main account) can open this page.</p></div>';
        var p = parts || [];
        if (window.EZInvoice) window.EZInvoice.clear();
        return p[1] === "c" && p[2] ? viewOne(decodeURIComponent(p[2]), p[3]) : viewAll();
      }
    },
    menu: function () { A = window.EZApp; return can() ? [{ href: "#/bill", label: "Billing check", icon: A.ICON.list, note: "🔒 Only you · price cards → the month's amount from the goods notes" }] : []; },
    subscribe: function (st, add) {
      A = window.EZApp;
      B.cards = {}; B.loaded = false; B.stock = {}; B.busy = {};
      add(function () { if (B.unsub) { try { B.unsub(); } catch (x) {} B.unsub = null; } });
    },
    holdRefresh: function () { return false; }
  });
})();
