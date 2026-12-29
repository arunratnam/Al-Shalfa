/*
 * 8.9.184 Billing by job order (owner, 2026-12-25: "we are charging based on their job order … once select that job order then the rest will be there";
 * starts 1 January 2027). #/jo job orders, #/jo/old goods without a job order.
 *
 * jobs/{id} (existing collection; read by the warehouse) gets, when opened here – NO PRICES:
 *   svc "2pl" | "3pl", per "month" | "week" | "day", bill [{k "cbm" | "c20" | "c40" | "c40hc" | "c45" | "sqm" | "shelf" | "loc" | "fix" (q = the CBM shown, one amount for the whole job order), q, to}],
 *   startDate (received / start; empty = its first Goods IN note), endDate (when finished), startCbm + startCbmDate (goods there before the app), ref, note, log
 * whmoves: jobId / jobNo (as before) + lineJobs {<line key>: {id, no}} when a note holds goods of several job orders. Stock is never touched.
 * storagerates/{customerId} (EZ Management only): byJob, jobFrom "YYYY-MM" (never before 2027-01), jobMode "cal" (billing period, first month by days) |
 *   "rcv" (each job order from its received date), jobInv "one" | "each", jr2 (CBM up to 2 decimals), plist [{id, svc "" = both, k, per, r, basis end|max|avg, jobId "" = every job order}]
 * customers/{id}.byJob = true: the warehouse is asked for the job order on Goods IN / OUT (never blocked).
 */
(function () {
  "use strict";
  var A = null, FIRST = "2027-01";
  var J = { jobs: null, custs: [], notes: null, nerr: "", f: "", cust: "", done: false, old: null };
  var KINDS = [["cbm", "CBM", "cbm"], ["sqm", "SQM", "sqm"], ["shelf", "Shelf", "shelf"], ["loc", "Location", "loc"], ["c20", "20 ft container", "cont"], ["c40", "40 ft container", "cont"], ["c40hc", "40 ft HC container", "cont"], ["c45", "45 ft container", "cont"], ["fix", "Fixed price", "fix"]];
  var PERS = [["month", "a month"], ["week", "a week"], ["day", "a day"]];
  var SVC = { "2pl": "2PL", "3pl": "3PL" };
  var BASIS = [["end", "Last day of the period"], ["max", "Highest day"], ["avg", "Daily average"]];

  function num(x) { return Number(x) || 0; }
  function r3(x) { return Math.round(num(x) * 1000) / 1000; }
  function r6(x) { return Math.round(num(x) * 1e6) / 1e6; }
  function up2(x) { return Math.ceil(Math.round(num(x) * 1000) / 10 - 1e-6) / 100; }
  function k3(x) { return r3(x).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function pad(n) { return ("0" + n).slice(-2); }
  function addDays(ds, n) { var d = new Date(ds + "T12:00:00"); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function daysN(a, b) { return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5) + 1; }
  function addYm(ym, n) { var d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1); return d.getFullYear() + "-" + pad(d.getMonth() + 1); }
  function dmy(ds) { return ds ? ds.slice(8, 10) + "-" + ds.slice(5, 7) + "-" + ds.slice(0, 4) : ""; }
  function kindOf(k) { return KINDS.filter(function (x) { return x[0] === k; })[0] || ["", "Space", "loc"]; }
  function perTxt(p) { return (PERS.filter(function (x) { return x[0] === p; })[0] || PERS[0])[1]; }
  function volTxt(x) { return x.k === "fix" ? num(x.q) + " CBM" : qtyTxt(x); }
  /** 8.9.186 "fix": one fixed amount for the whole job order; its CBM is only shown, never multiplied */
  function qtyTxt(x) { var n = num(x.q), k = kindOf(x.k); return k[2] === "fix" ? n + " CBM, fixed price" : k[2] === "cbm" ? "CBM" : k[2] === "cont" ? n + " × " + k[1] : k[2] === "sqm" ? n + " SQM" : n + " " + (k[2] === "shelf" ? (n === 1 ? "shelf" : "shelves") : n === 1 ? "location" : "locations"); }
  function maxD(a, b) { return !a ? b : !b ? a : a > b ? a : b; }
  function minD(a, b) { return !a ? b : !b ? a : a < b ? a : b; }
  function isSet(j) { return !!(j && Array.isArray(j.bill) && j.bill.length); }

  /* ================================================================ the calculation – pure, tested on its own */

  /**
   * Which CBM belongs to which job order. evs = [{d, c (signed CBM), q, ik (item key), wh, t in|out|adj, id, no, li, job, n (order)}].
   * IN: the job order of the line. OUT with a job order: off that job order's goods. OUT without one: off the oldest goods of the same item
   * (same warehouse first) and listed in "auto". When the last pieces of an item leave a job order, its CBM of that item becomes exactly 0 – like the stock.
   */
  function ledger(evs, jobs) {
    var L = { by: {}, auto: [], short: [], left: {} }, lots = {}, known = {};
    (jobs || []).forEach(function (j) { known[j.id] = j; if (num(j.startCbm) > 0 && j.startCbmDate) (L.by[j.id] = L.by[j.id] || []).push({ d: j.startCbmDate, c: num(j.startCbm), t: "in", id: "_start", no: "Opening CBM" }); });
    var add = function (jid, e, c) { if (Math.abs(c) < 1e-9) return; (L.by[jid] = L.by[jid] || []).push({ d: e.d, c: c, t: e.t, id: e.id, no: e.no }); };
    (evs || []).filter(function (e) { return e && e.d; }).slice().sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : num(a.n) - num(b.n); }).forEach(function (e) {
      var q = num(e.q), c = Math.abs(num(e.c)), list = lots[e.ik] || (lots[e.ik] = []);
      if (e.t === "in" || (e.t === "adj" && num(e.c) >= 0 && e.sg !== -1)) {
        var last = list[list.length - 1], jid = e.t === "adj" && !e.job ? (last ? last.job : "") : e.job || "";
        list.push({ job: jid, wh: e.wh || "", q: q, c: c, d: e.d });
        add(jid, e, c);
        return;
      }
      var own = e.job || "", cand = list.filter(function (x) { return x.q > 1e-9 && (own ? x.job === own : true); });
      if (!own) cand = cand.filter(function (x) { return x.wh === (e.wh || ""); }).concat(cand.filter(function (x) { return x.wh !== (e.wh || ""); }));
      var rem = q, pp = q > 0 ? c / q : 0, parts = {}, order = [];
      cand.forEach(function (x) {
        if (rem <= 1e-9) return;
        var t = Math.min(rem, x.q), cc = t >= x.q - 1e-9 ? x.c : Math.min(t * pp, x.c);
        x.q = r6(x.q - t); x.c = x.q <= 1e-9 ? 0 : x.c - cc; rem -= t;
        if (!parts[x.job]) { parts[x.job] = { q: 0, c: 0 }; order.push(x.job); }
        parts[x.job].q += t; parts[x.job].c += cc;
      });
      order.forEach(function (jid) { add(jid, e, -parts[jid].c); });
      if (rem > 1e-9) { // more goes out than this job order (or the customer) has of the item
        add(own, e, -rem * pp);
        if (own && !(known[own] && num(known[own].startCbm) > 0)) L.short.push({ id: e.id, no: e.no, d: e.d, job: own, q: r3(rem), ik: e.ik });
      }
      if (!own && e.t === "out") L.auto.push({ id: e.id, no: e.no, d: e.d, li: e.li, parts: order.map(function (jid) { return { job: jid, q: r3(parts[jid].q) }; }) });
    });
    Object.keys(lots).forEach(function (ik) { lots[ik].forEach(function (x) { if (x.q > 1e-9) { var k = x.job + "|" + ik; L.left[k] = r3((L.left[k] || 0) + x.q); } }); });
    return L;
  }
  function holdOf(evs) { return function (D) { var s = 0; (evs || []).forEach(function (x) { if (x.d <= D) s += x.c; }); return Math.max(0, r3(s)); }; }
  /** the customer's price for a job order's line: a price for that job order first, then its service, then "2PL and 3PL" */
  function priceOf(plist, j, k) {
    var l = (plist || []).filter(function (p) { return p.k === k && p.per === (j.per || "month") && num(p.r) > 0 && (k === "fix" ? p.jobId === j.id : !p.jobId || p.jobId === j.id) && (!p.svc || p.svc === j.svc); });
    l.sort(function (a, b) { return (b.jobId ? 2 : 0) + (b.svc ? 1 : 0) - (a.jobId ? 2 : 0) - (a.svc ? 1 : 0); });
    return l[0] || null;
  }
  /** the same day next month(s); the 29th–31st become the last day of a short month */
  function anniv(ds, ym) { var last = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate(); return ym + "-" + pad(Math.min(Number(ds.slice(8, 10)), last)); }
  /** month-priced pieces of a job order billed in ym: [{a, b, all}] – days a…b of a period of "all" days */
  function segments(mode, P, ym, start, first) {
    var o = [];
    if (mode !== "rcv") { if (start <= P.to) o.push({ a: maxD(start, P.from), b: P.to, all: daysN(P.from, P.to) }); return o; }
    var a = anniv(start, ym), b = addDays(anniv(start, addYm(ym, 1)), -1);
    // first = the owner said our last invoices stop at the end of the month before (card.jobPre "charge"): then the days up to the received day are charged by days.
    // Otherwise the last invoice already covers them (e.g. 16-12 to 15-01) and charging them again would bill the customer twice.
    if (first && start < P.from && a > P.from) o.push({ a: P.from, b: addDays(a, -1), all: daysN(anniv(start, addYm(ym, -1)), addDays(a, -1)) });
    if (a >= start) o.push({ a: first && start < P.from ? maxD(a, P.from) : a, b: b, all: daysN(a, b) });
    return o;
  }
  /** evs, card = the customer's price card (norm'ed), jobs = the customer's job orders, ym, P = the customer's billing period {from, to} */
  function calcJobs(evs, card, jobs, ym, P) {
    var L = ledger(evs, jobs), lines = [], warn = [], from = card.jobFrom > FIRST ? card.jobFrom : FIRST, f0 = from + "-01", mode = card.jobMode === "rcv" ? "rcv" : "cal", per = [];
    var rc = function (x) { return card.jr2 === false ? r3(x) : up2(x); }, names = {};
    jobs = (jobs || []).filter(function (j) { return j.jobStatus !== "cancelled" || (L.by[j.id] || []).length; });
    jobs.forEach(function (j) { names[j.id] = j; });
    var got = function (j) { return j.startDate || ((L.by[j.id] || []).filter(function (x) { return x.c > 0; }).map(function (x) { return x.d; }).sort()[0]) || "9"; };
    jobs.slice().sort(function (a, b) { return got(a).localeCompare(got(b)) || String(a.jobNo || "").localeCompare(String(b.jobNo || "")); }).forEach(function (j) {
      var ev = L.by[j.id] || [], hold = holdOf(ev), fin = ev.filter(function (x) { return x.c > 0; }).map(function (x) { return x.d; }).sort()[0] || "";
      var recv = j.startDate || fin, no = j.jobNo || "Job order", svc = SVC[j.svc] || "", mine = [];
      var anyNow = ev.some(function (x) { return x.d <= P.to; }) && (hold(P.from) > 0.0005 || hold(P.to) > 0.0005 || ev.some(function (x) { return x.d >= P.from && x.d <= P.to; }));
      if (!isSet(j)) { if (anyNow) warn.push({ k: "set", job: j.id, t: no + " has goods (" + k3(hold(P.to)) + " CBM) but is not set up: choose 2PL / 3PL and how it is charged" }); return; }
      if (j.jobStatus === "completed" && !j.endDate && j.bill.some(function (b) { return b.k !== "cbm" && !b.to; })) warn.push({ k: "end", job: j.id, t: no + " is finished but has no end date – it is still charged" });
      var push = function (b, a, z, what, qty, rate, amount, how) {
        if (b.k === "fix") { qty = null; how = "Fixed price: " + String(how).replace(what + " × ", ""); }
        mine.push({ jid: j.id, a: a, z: z, jobNo: no, svc: svc, desc: no + (svc ? " · " + svc : "") + " · STORAGE CHARGES " + dmy(a) + " TO " + dmy(z) + " - " + what, qty: qty, unit: kindOf(b.k)[1], rate: rate, amount: r3(amount),
          iv: "JOB ORDER " + no + (svc ? " - " + svc : "") + "\nSTORAGE CHARGES " + dmy(a) + " TO " + dmy(z) + " - " + what.toUpperCase().replace("×", "X"), iq: qty === null ? "" : qty, ir: qty === null ? "" : rate, note: how });
        per.push(a, z);
      };
      j.bill.forEach(function (b) {
        var isC = b.k === "cbm", pr = priceOf(card.plist, j, b.k), start = isC ? fin : recv, end = isC ? "" : minD(b.to || "", j.endDate || "");
        var what0 = volTxt(b);
        if (!start) { if (!isC) warn.push({ k: "date", job: j.id, t: no + " (" + what0 + ") has no received date yet – not charged" }); return; }
        if (start > addDays(P.to, 0) || (end && end < P.from)) return;
        if (isC && !anyNow) return;
        if (!pr) { warn.push({ k: "price", job: j.id, t: "No price for " + (svc ? svc + " · " : "") + kindOf(b.k)[1] + " " + perTxt(j.per) + " (" + no + ") – not charged" }); return; }
        var rt = num(pr.r), pd = j.per || "month", dr = r3(rt / 7), q = b.k === "fix" ? 1 : num(b.q), a, z, n;
        if (pd === "day") {
          a = maxD(start, P.from); z = end ? minD(end, P.to) : P.to; if (a > z) return;
          n = daysN(a, z);
          if (isC) { var sum = 0; for (var d = a; d <= z; d = addDays(d, 1)) sum += hold(d); if (sum > 0) push(b, a, z, "closing volume " + k3(hold(z)) + " CBM", null, rt, sum * rt, n + " days · each day's CBM × " + k3(rt) + " KD (" + k3(sum) + " CBM-days)"); }
          else push(b, a, z, what0, q, r3(rt * n), q * r3(rt * n), what0 + " × " + n + " days × " + k3(rt) + " KD");
        } else if (pd === "week") {
          if (mode === "rcv") {
            // every shipment (or the received date) has its own 7-day weeks; a week belongs to the period it starts in
            var ship = isC ? ev.filter(function (x) { return x.c > 0; }).reduce(function (o, x) { var h = o.filter(function (y) { return y.id === x.id; })[0]; if (h) h.c += x.c; else o.push({ id: x.id, no: x.no, d: x.d, c: x.c }); return o; }, []) : [{ id: "", no: "", d: start, c: 0 }];
            ship.sort(function (x, y) { return x.d < y.d ? -1 : x.d > y.d ? 1 : 0; });
            var leftAt = function (D, i) {
              var lf = ship.map(function (s) { return s.d <= D ? s.c : 0; });
              ev.forEach(function (x) { if (x.d > D || x.c >= 0) return; var tk = -x.c; for (var y = 0; y < ship.length && tk > 1e-9; y++) { if (ship[y].d > x.d) continue; var t = Math.min(lf[y], tk); lf[y] -= t; tk -= t; } });
              return rc(Math.max(0, r3(lf[i])));
            };
            ship.forEach(function (s, i) {
              for (var cs = s.d; cs <= P.to; cs = addDays(cs, 7)) {
                var ce = addDays(cs, 6), cut = cs;
                if (ce < P.from || (cs < P.from && !(ym === from && card.jobPre === "charge" && card.method !== "ship"))) continue;
                if (cs < P.from) cut = P.from;
                if (end && cut > end) break;
                var nn = daysN(cut, ce), v = isC ? leftAt(cut, i) : q, wr = nn >= 7 ? rt : r3(dr * nn);
                if (!(v > 0)) break;
                push(b, cut, ce, isC ? v + " CBM" : what0, v, wr, v * wr, (isC ? v + " CBM" : what0) + (nn >= 7 ? " × " + k3(rt) + " KD a week" : " × " + nn + " days × " + k3(dr) + " KD") + (isC && s.no ? " · " + s.no : ""));
              }
            });
          } else {
            z = end ? minD(end, P.to) : P.to;
            for (a = maxD(start, P.from); a <= z; a = addDays(a, 7)) {
              var we = minD(addDays(a, 6), z), wn = daysN(a, we), wv = isC ? rc(hold(a)) : q, w2 = wn >= 7 ? rt : r3(dr * wn);
              if (wv > 0) push(b, a, we, isC ? wv + " CBM" : what0, wv, w2, wv * w2, (isC ? wv + " CBM on " + dmy(a) : what0) + (wn >= 7 ? " × " + k3(rt) + " KD a week" : " × " + wn + " days × " + k3(dr) + " KD"));
            }
          }
        } else {
          segments(mode, P, ym, isC && mode === "rcv" ? recv : start, ym === from && card.jobPre === "charge").forEach(function (s) {
            var x1 = isC ? maxD(s.a, start) : s.a, x2 = end ? minD(end, s.b) : s.b, all = s.all;
            if (x1 > x2) return;
            var m = daysN(x1, x2), u = m >= all ? rt : r3(rt * m / all), v = q, bn = "";
            if (isC) {
              var bs = pr.basis || "end", mx = 0, sm = 0;
              for (var d2 = x1; d2 <= x2; d2 = addDays(d2, 1)) { var h = hold(d2); if (h > mx) mx = h; sm += h; }
              if (mx <= 0) return;
              v = rc(bs === "max" ? mx : bs === "avg" ? sm / m : hold(x2)); bn = (BASIS.filter(function (y) { return y[0] === bs; })[0] || BASIS[0])[1].toLowerCase();
              if (!(v > 0)) { warn.push({ k: "zero", job: j.id, t: no + ": all goods left before " + dmy(x2) + ", so the last day is 0 CBM and nothing is charged (it held up to " + k3(mx) + " CBM)" }); return; }
            }
            push(b, x1, x2, isC ? v + " CBM" : what0, v, u, v * u, (isC ? v + " CBM (" + bn + ")" : what0) + " × " + k3(u) + " KD" + (m >= all ? " a month" : " (" + m + " of " + all + " days of " + k3(rt) + ")"));
          });
        }
      });
      lines = lines.concat(mine);
    });
    // goods that belong to no job order
    var no0 = holdOf(L.by[""] || []), loose = Math.max(no0(P.from), no0(P.to));
    if (loose > 0.0005) warn.unshift({ k: "none", t: k3(loose) + " CBM of goods have no job order – not charged. Add the job order first" });
    Object.keys(L.by).forEach(function (id) { if (id && !names[id] && holdOf(L.by[id])(P.to) > 0.0005) warn.push({ k: "gone", t: "Goods of a job order that is not in the list any more: " + k3(holdOf(L.by[id])(P.to)) + " CBM – not charged" }); });
    var au = L.auto.filter(function (x) { return x.d >= f0 && x.d <= P.to && x.parts.some(function (p) { return p.job; }); }).map(function (x) { return x.no; }).filter(function (x, i, l) { return l.indexOf(x) === i; });
    if (au.length) warn.push({ k: "auto", t: au.length + " Goods OUT without a job order (" + au.slice(0, 4).join(", ") + (au.length > 4 ? " …" : "") + ") – the oldest goods were taken first. Please check" });
    L.short.filter(function (x) { return x.d >= f0 && x.d <= P.to; }).slice(0, 5).forEach(function (x) { warn.push({ k: "short", job: x.job, t: x.no + ": " + x.q + " more went out than " + ((names[x.job] || {}).jobNo || "the job order") + " has – check the job order on that note" }); });
    per.sort();
    return { lines: lines, warn: warn, ledger: L, storage: r3(lines.reduce(function (s, l) { return s + l.amount; }, 0)), period: { from: per[0] || P.from, to: per[per.length - 1] || P.to } };
  }

  /* ================================================================ data */
  function me() { return (A.st || {}).user || {}; }
  function can() { A = A || window.EZApp; var u = me(); return !!u.uid && !u.pending && u.active !== false && (A.canPeople() || u.jobop === true); }
  function main() { A = A || window.EZApp; return !!(A.isMainOwner && A.isMainOwner()); }
  function mayAssign() { return can() ; }
  function db() { return A.S.db(); }
  function e(s) { return A.esc(s); }
  function jobs() { return J.jobs || (window.EZWh && EZWh.jobs && EZWh.jobs()) || []; }
  function custs() { return J.custs.length ? J.custs : (window.EZWh && EZWh.customers && EZWh.customers()) || []; }
  function cust(id) { return custs().filter(function (c) { return c.id === id; })[0]; }
  function jobById(id) { return jobs().filter(function (j) { return j.id === id; })[0]; }
  function low(s) { return String(s || "").trim().toLowerCase(); }
  function jobsOf(cid) { var c = cust(cid) || {}; return jobs().filter(function (j) { return cid && (j.customerId === cid || (!j.customerId && c.name && low(j.company) === low(c.name))); }); }
  function errText(x) { var m = (x && x.message) || String(x || ""); return /permission/i.test(m) ? "Not allowed – the new Firebase rules may not be published yet." : m; }
  function yardId() { var w = whs().filter(function (x) { return x.id === "yard" || /open\s*yard/i.test(x.name || ""); })[0]; return w ? w.id : ""; }
  function whs() { return A.tcfg().warehouses || []; }
  function whName(id) { return (whs().filter(function (w) { return w.id === id; })[0] || {}).name || ""; }
  /** "3PL · 2 × 40 ft container a day" – never a price */
  function jobText(j) { return isSet(j) ? (SVC[j.svc] ? SVC[j.svc] + " · " : "") + j.bill.map(qtyTxt).join(" + ") + " " + perTxt(j.per) : ""; }
  function byJob(cid) { return !!(cust(cid) || {}).byJob; }
  function lineKey(it, i) { return (it && it.key) || "#" + i; }
  function lineJob(m, it, i) { var l = (m.lineJobs || {})[lineKey(it, i)]; return l ? { id: l.id || "", no: l.no || "" } : { id: m.jobId || "", no: m.jobNo || "" }; }
  /** some goods of this note have no job order, and the customer is charged by job order */
  function missing(m) { return !!m && byJob(m.customerId) && (m.items || []).some(function (it, i) { return !lineJob(m, it, i).id; }); }

  /* ================================================================ screens */
  function back(h, l) { return '<a class="link back-link" href="' + h + '">← ' + l + "</a>"; }
  /** the owner is known a moment after sign-in, so the lists are read when first needed */
  function ensure() {
    if (!can() || (J.un && J.un.length)) return;
    J.un = [db().collection("jobs").onSnapshot(function (s) { J.jobs = s.docs.map(function (d) { var j = d.data(); j.id = d.id; return j; }); A.refresh(); }, function () { J.jobs = J.jobs || []; }),
      db().collection("settings").doc("jobcfg").onSnapshot(function (d) { J.cfg = d.exists ? d.data() : {}; A.refresh(); }, function () { }),
      A.S.watchCustomers(function (l) { J.custs = l; A.refresh(); })];
  }
  /** notes whose goods are still (partly) in store */
  function stillIn(bs) { var o = {}; (bs || []).forEach(function (b) { if (b.qty > 1e-9) (b.ev || []).forEach(function (v) { if (v.type === "in") o[v.id] = 1; }); }); return o; }
  function missList() {
    var n = ((window.EZInv && EZInv.notes && EZInv.notes()) || []).filter(missing); if (!n.length) return n;
    var s = stillIn(EZInv.live()), f = FIRST + "-01"; // goods gone before the start need nothing
    return n.filter(function (m) { return String(m.date || "") >= f || (m.type === "in" && s[m.id]); });
  }
  function viewList() {
    var l = jobs().slice(), q = low(J.f), ms = missList();
    l = l.filter(function (j) { var fin = j.jobStatus === "completed" || j.jobStatus === "cancelled"; return J.done ? fin : !fin; })
      .filter(function (j) { return !q || low([j.jobNo, j.company, (cust(j.customerId) || {}).name, jobText(j)].join(" ")).indexOf(q) >= 0; })
      .sort(function (a, b) { return num(b.createdAt || b.updatedAt) - num(a.createdAt || a.updatedAt); });
    var h = back("#/more", "More") + '<div class="page-head"><h1>📑 Job orders</h1><p class="sub">Open the job order once. Then on Goods IN and Goods OUT the warehouse only chooses it. Prices are never shown here.</p></div>' +
      '<div class="btn-row jo-top"><button class="btn primary" data-jo="new">+ Open job order</button><a class="btn" href="#/jo/old">Goods without job order' + (ms.length ? ' <b class="jo-n">' + ms.length + "</b>" : "") + "</a>" + (A.canPeople() ? '<button class="btn" data-jo="man">🔢 Who can type the number</button>' : "") + "</div>";
    h += '<input type="search" id="jo-f" class="jo-s" placeholder="Search job order or customer" value="' + e(J.f) + '"><div class="chips"><button class="chip' + (J.done ? "" : " on") + '" data-jo="tab" data-v="0">Open</button><button class="chip' + (J.done ? " on" : "") + '" data-jo="tab" data-v="1">Finished</button></div>';
    if (!J.jobs) return h + '<div class="card"><p class="sub">Loading…</p></div>';
    if (!l.length) return h + '<div class="card empty"><b>' + (J.f ? "Nothing found" : J.done ? "No finished job orders" : "No open job orders") + "</b></div>";
    return h + '<div class="list card flush">' + l.slice(0, 150).map(function (j) {
      var t = jobText(j), c = cust(j.customerId);
      return '<button type="button" class="item jo-i" data-jo="edit" data-v="' + e(j.id) + '"><div class="main"><b>' + e(j.jobNo || "—") + "</b><span>" + e((c && c.name) || j.company || "") + '</span><span class="jo-t">' + (t ? e(t) : '<i class="jo-w">⚠ Not set up: 2PL / 3PL and how it is charged</i>') + "</span><span>" +
        [j.warehouse ? whName(j.warehouse) + (j.goods && j.goods !== "general" ? " · " + GOODS[j.goods] : "") : "", j.startDate ? "received " + dmy(j.startDate) : "", j.endDate ? "ended " + dmy(j.endDate) : "", j.source === "quickmove" ? "from QuickMove" : ""].filter(Boolean).map(e).join(" · ") + '</span></div><div class="side">' + (j.svc ? '<span class="jo-svc ' + e(j.svc) + '">' + SVC[j.svc] + "</span>" : "") + "</div></button>";
    }).join("") + "</div>" + (l.length > 150 ? '<p class="sub">Showing 150 of ' + l.length + " – search to find the others.</p>" : "");
  }
  function opt(l, v) { return l.map(function (x) { return '<option value="' + e(x[0]) + '"' + (x[0] === v ? " selected" : "") + ">" + e(x[1]) + "</option>"; }).join(""); }
  // 8.9.226 (owner: "first select the warehouse; Ardiya = food (dry) or frozen, the other three = general; we give the first number, the next is counted
  // from the previous one"; numbers counted per warehouse, Ardiya dry and frozen apart): jobs.goods "food" | "frozen" | "general"
  var GOODS = { food: "Food (dry)", frozen: "Frozen", general: "General" };
  function isArd(wh) { return /ardiya/i.test(wh + " " + whName(wh)); }
  function noParts(no) { var m = /^(.*?)(\d{1,9})$/.exec(String(no || "").trim()); return m ? { a: m[1], n: Number(m[2]), w: m[2].length } : null; }
  function noPlus(p, n) { var t = String(n); while (t.length < p.w) t = "0" + t; return p.a + t; }
  /** the next free number of this warehouse + kind of goods; "" = none yet (the first one is typed). used = numbers just taken by somebody else */
  function nextNo(wh, goods, used) {
    var l = jobs().filter(function (j) { return j.source === "joborder" && j.goods === goods && (j.noWh || j.warehouse) === wh && noParts(j.jobNo); })
      .sort(function (a, b) { return num(b.createdAt) - num(a.createdAt); });
    if (!l.length) return "";
    var p = noParts(l[0].jobNo), n = p.n, have = {};
    l.forEach(function (j) { var x = noParts(j.jobNo); if (low(x.a) === low(p.a) && x.n > n) n = x.n; });
    jobs().forEach(function (j) { have[low(j.jobNo)] = 1; }); (used || []).forEach(function (x) { have[low(x)] = 1; });
    do n++; while (have[low(noPlus(p, n))]);
    return noPlus(p, n);
  }
  function firstNo(wh, goods) { var t = whName(wh); return (isArd(wh) ? "ARD-" + (goods === "frozen" ? "FRZ" : "DRY") : /yard/i.test(wh + t) ? "YRD" : t.replace(/[^a-z]/gi, "").slice(0, 3).toUpperCase() || "JO") + "-001"; }
  // 8.9.227 (owner: "I can set it manual also – only me and Hari, in Ardiya Safdar"): the number is typed only by the owners and the people chosen
  // for that warehouse: settings/jobcfg {man {whId: [uid]}, names {uid: name}}; everybody else takes the number the app counts
  function manOf(wh) { return ((J.cfg && J.cfg.man) || {})[wh] || []; }
  function mayType(wh) { return A.canPeople() || (!!wh && manOf(wh).indexOf(me().uid) >= 0); }
  function typers(wh) { var n = (J.cfg && J.cfg.names) || {}; return ["EZ Management"].concat(manOf(wh).map(function (u) { return n[u] || ""; }).filter(Boolean)).join(" or "); }
  function manSheet() {
    var us = (A.st.users || []).filter(function (u) { return u.jobop === true && !u.pending && u.active !== false; }).sort(function (a, b) { return String(a.name || "").localeCompare(String(b.name || "")); });
    A.sheet('<h2>🔢 Who can type the number?</h2><p class="sub">The app counts the numbers. EZ Management can always type or change one. Tick who else may do it, for each warehouse.</p><div class="stack">' + (us.length ? whs().map(function (w) {
      return '<div class="field"><label>' + e(w.name) + '</label><div class="ai-ppl">' + us.map(function (u) { return '<label><input type="checkbox" data-w="' + e(w.id) + '" value="' + e(u.uid) + '"' + (manOf(w.id).indexOf(u.uid) >= 0 ? " checked" : "") + "><span><b>" + e(u.name) + "</b><small>" + e(A.roleOf(u)) + "</small></span></label>"; }).join("") + "</div></div>"; }).join("") : "") +
      '<p class="sub">Name not here? Tick “📑 Opens job orders” for that person on the People page first.</p><div class="error-text" id="jm-msg" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="jm-save"' + (us.length ? "" : " disabled") + ">Save</button></div></div>", function (el, close) {
      el.querySelector("#jm-save").onclick = function () {
        var b = this, man = {}, names = {}; b.disabled = true;
        whs().forEach(function (w) { man[w.id] = []; });
        [].forEach.call(el.querySelectorAll("input:checked"), function (i) { var u = us.filter(function (x) { return x.uid === i.value; })[0]; man[i.getAttribute("data-w")].push(i.value); names[i.value] = u.name || ""; });
        db().collection("settings").doc("jobcfg").set({ man: man, names: names, at: Date.now(), by: me().name || "", byUid: me().uid }).then(function () { close(); A.toast("Saved"); })
          .catch(function (x) { b.disabled = false; var m = el.querySelector("#jm-msg"); m.hidden = false; m.textContent = errText(x); });
      };
    });
  }
  /** open / change one job order */
  function jobSheet(id, cid, after) {
    var j = id ? jobById(id) || {} : { customerId: cid || "", per: "month", bill: [{ k: "cbm" }] }, own = !id || j.source === "joborder", typ = mayType(j.noWh || j.warehouse);
    var row = function (b) { b = b || {}; return '<div class="jo-row"><select class="jb-k" data-nosearch aria-label="Charged by">' + opt(KINDS, b.k || "cbm") + '</select><input class="jb-q" type="number" step="0.01" min="0" inputmode="decimal" placeholder="How many" aria-label="How many" value="' + (num(b.q) || "") + '"><button type="button" class="btn small jb-x" aria-label="Remove">×</button><label class="jb-tl">Left on (optional)<input class="jb-t" type="date" value="' + e(b.to || "") + '"></label></div>'; };
    var cl = custs().filter(function (c) { return c.active !== false || c.id === j.customerId; }).slice().sort(function (a, b) { return String(a.name || "").localeCompare(String(b.name || "")); });
    var mc = j.customerId || (cl.filter(function (c) { return j.company && low(c.name) === low(j.company); })[0] || {}).id || "";
    A.sheet("<h2>" + (id ? "✏️ " + e(j.jobNo) : "+ Open job order") + '</h2><div class="stack">' +
      '<div class="field"><label>Warehouse</label><select id="jo-wh" data-nosearch><option value="">' + (id ? "Any" : "Choose…") + "</option>" + opt(whs().map(function (w) { return [w.id, w.name]; }), j.warehouse || "") + "</select></div>" +
      '<div class="field" id="jo-gf" hidden><label>Kind of goods</label><div class="chips" id="jo-g"></div></div>' +
      '<div class="field"><label>Customer</label><select id="jo-c"' + (id && mc ? " disabled" : "") + '><option value="">Choose…</option>' + cl.map(function (c) { return '<option value="' + e(c.id) + '"' + (c.id === mc ? " selected" : "") + ">" + e(c.name) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label>Job order number</label><input id="jo-no" maxlength="60" autocapitalize="characters" value="' + e(j.jobNo || "") + '"' + (own && (!id || typ) ? "" : " disabled") + ' placeholder="' + (id ? "As on your paper" : "Choose the warehouse first") + '"><span class="sub jo-h" id="jo-noh">' + (id && own && !typ ? "Only " + e(typers(j.noWh || j.warehouse)) + " can change the number." : "") + '</span></div>' +
      '<div class="field"><label>Service</label><div class="chips" id="jo-svc">' + ["2pl", "3pl"].map(function (s) { return '<button type="button" class="chip' + (j.svc === s ? " on" : "") + '" data-s="' + s + '">' + SVC[s] + "</button>"; }).join("") + "</div></div>" +
      '<div class="field"><label>Charged by</label><div id="jo-rows">' + (isSet(j) ? j.bill : [{ k: "cbm" }]).map(row).join("") + '</div><button type="button" class="btn small" id="jo-add">+ Add another</button></div>' +
      '<div class="field"><label>For each</label><select id="jo-per" data-nosearch>' + opt([["month", "Month"], ["week", "Week"], ["day", "Day"]], j.per || "month") + "</select></div>" +
      '<div class="field"><label>Received date (optional)</label><input id="jo-sd" type="date" value="' + e(j.startDate || "") + '"><span class="sub jo-h">Empty = the date of its first Goods IN note.</span></div>' +
      '<details class="jo-more"' + (num(j.startCbm) || j.note || j.endDate ? " open" : "") + '><summary>More (goods from before the app, note, finished)</summary><div class="stack">' +
      '<div class="field"><label>Starting CBM (only goods with no Goods IN note)</label><div class="grid2"><input id="jo-sc" type="number" step="0.001" inputmode="decimal" placeholder="CBM" value="' + (num(j.startCbm) || "") + '"><input id="jo-scd" type="date" aria-label="Starting CBM date" value="' + e(j.startCbmDate || "") + '"></div></div>' +
      '<div class="field"><label>Note</label><input id="jo-n" maxlength="200" value="' + e(j.note || "") + '"></div>' +
      (id ? '<div class="field"><label>Finished on (stops SQM, shelf and container charges)</label><input id="jo-ed" type="date" value="' + e(j.endDate || "") + '"></div>' : "") + "</div></details>" +
      '<div class="error-text" id="jo-msg" hidden></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="jo-save">' + (id ? "Save" : "Open job order") + "</button></div></div>", function (el, close) {
      var g = function (s) { return el.querySelector(s); }, svc = j.svc || "";
      var sync = function () {
        [].forEach.call(el.querySelectorAll(".jo-row"), function (r) { var c = r.querySelector(".jb-k").value === "cbm"; r.querySelector(".jb-q").style.display = c ? "none" : ""; r.querySelector(".jb-tl").style.display = c ? "none" : ""; r.querySelector(".jb-q").placeholder = r.querySelector(".jb-k").value === "fix" ? "CBM" : "How many"; });
        g("#jo-rows").classList.toggle("one", el.querySelectorAll(".jo-row").length === 1);
      };
      g("#jo-svc").onclick = function (ev) { var b = ev.target.closest("[data-s]"); if (!b) return; svc = b.getAttribute("data-s"); [].forEach.call(this.children, function (x) { x.classList.toggle("on", x === b); }); };
      g("#jo-add").onclick = function () { g("#jo-rows").insertAdjacentHTML("beforeend", row({ k: "c40" })); if (!g("#jo-wh").value) { g("#jo-wh").value = yardId(); place(); } sync(); };
      g("#jo-rows").addEventListener("click", function (ev) { var x = ev.target.closest(".jb-x"); if (x && el.querySelectorAll(".jo-row").length > 1) { x.closest(".jo-row").remove(); sync(); } });
      g("#jo-rows").addEventListener("change", function (ev) { if (ev.target.classList.contains("jb-k")) { if (kindOf(ev.target.value)[2] === "cont" && yardId() && g("#jo-wh").value !== yardId()) { g("#jo-wh").value = yardId(); place(); A.toast("Containers stand in " + whName(yardId()) + ": the warehouse" + (auto ? " and the number are" : " is") + " changed"); } sync(); } });
      sync();
      var goods = j.goods || "", auto = !id, used = [];
      var hint = function () {
        if (id) return;
        var may = mayType(g("#jo-wh").value), wh = g("#jo-wh").value, no = g("#jo-no").value.trim(), ok = wh && goods, nx = ok ? nextNo(wh, goods, used) : "", p = noParts(no), nm = ok ? whName(wh) + (isArd(wh) ? " · " + GOODS[goods] : "") : "";
        g("#jo-no").placeholder = ok ? "e.g. " + firstNo(wh, goods) : isArd(wh) ? "Choose dry or frozen first" : "Choose the warehouse first";
        g("#jo-no").readOnly = !may;
        if (!may && ok) g("#jo-no").placeholder = "";
        g("#jo-noh").textContent = !ok ? "" : !may ? (nx ? "Counted by the app: next number of " + nm + ". Only " + typers(wh) + " can type another one." : "The first number of " + nm + " is typed by " + typers(wh) + ". After that the app counts.") : nx ? (low(no) === low(nx) ? "Counted by the app: next number of " + nm : "Next number of " + nm + " is " + nx) :
          "First job order of " + nm + ": type the number. " + (p ? "The next one will be " + noPlus(p, p.n + 1) + "." : "End it with a number (like 001), then the app counts the next ones.");
      };
      var place = function () {
        var wh = g("#jo-wh").value, ard = !!wh && isArd(wh);
        if (ard) { if (goods === "general") goods = ""; } else goods = wh ? "general" : "";
        g("#jo-gf").hidden = !wh;
        g("#jo-g").innerHTML = (ard ? ["food", "frozen"] : ["general"]).map(function (k) { return '<button type="button" class="chip' + (goods === k ? " on" : "") + '" data-g="' + k + '">' + GOODS[k] + "</button>"; }).join("");
        if (!id && !mayType(wh)) auto = true;
        if (auto) g("#jo-no").value = wh && goods ? nextNo(wh, goods, used) : "";
        hint();
      };
      g("#jo-wh").onchange = place;
      g("#jo-g").onclick = function (ev) { var b = ev.target.closest("[data-g]"); if (b) { goods = b.getAttribute("data-g"); place(); } };
      g("#jo-no").oninput = function () { auto = !id && !this.value.trim(); hint(); };
      place();
      g("#jo-save").onclick = function () {
        var msg = g("#jo-msg"), bad = function (t) { msg.hidden = false; msg.textContent = t; }, c = mc && id ? mc : g("#jo-c").value, no = own ? g("#jo-no").value.trim().replace(/\s+/g, " ") : j.jobNo;
        msg.hidden = true;
        var wh = g("#jo-wh").value;
        if (!id && !wh) return bad("Choose the warehouse.");
        if (wh && isArd(wh) && !goods && (!id || wh !== j.warehouse)) return bad("Choose Food (dry) or Frozen.");
        if (!c) return bad("Choose the customer.");
        if (!no) return bad(!id && !mayType(wh) ? "The first number is typed by " + typers(wh) + ". Ask them to open the first job order." : "Type the job order number.");
        var dup = jobs().filter(function (x) { return x.id !== id && low(x.jobNo) === low(no); })[0];
        if (dup) return bad("Job order " + no + " is already open for " + (dup.company || "another customer") + ".");
        if (!svc) return bad("Choose 2PL or 3PL.");
        var bill = [], er = "", seen = {};
        [].forEach.call(el.querySelectorAll(".jo-row"), function (r) {
          var k = r.querySelector(".jb-k").value, q = num(r.querySelector(".jb-q").value), t = r.querySelector(".jb-t").value;
          if (k === "cbm") { if (seen.cbm) er = "CBM is there twice."; seen.cbm = 1; bill.push({ k: "cbm" }); return; }
          if (!(q > 0)) er = k === "fix" ? "Type the CBM of the fixed price." : "Type how many (" + kindOf(k)[1] + ").";
          if (k === "fix") { if (seen.fix) er = "Fixed price is there twice."; seen.fix = 1; }
          bill.push({ k: k, q: q, to: t });
        });
        if (er) return bad(er);
        var sd = g("#jo-sd").value, sc = num(g("#jo-sc").value), scd = g("#jo-scd").value, ed = g("#jo-ed") ? g("#jo-ed").value : "";
        if (sc < 0) return bad("The starting CBM can't be below 0.");
        if ((sc > 0) !== !!scd) return bad("The starting CBM needs both the CBM and its date.");
        if (scd && scd > A.today()) return bad("The starting CBM date can't be in the future.");
        if (sd && ed && ed < sd) return bad("“Finished on” is before the received date.");
        if (sd && bill.some(function (b) { return b.to && b.to < sd; })) return bad("“Left on” is before the received date.");
        var cu = cust(c) || {}, now = Date.now(), wasDone = j.jobStatus === "completed" && !!j.endDate;
        var data = { svc: svc, bill: bill, per: g("#jo-per").value, warehouse: wh, goods: goods, startDate: sd, startCbm: sc, startCbmDate: scd, note: g("#jo-n").value.trim(), customerId: c, company: cu.name || j.company || "", updatedAt: now };
        if (id) { data.endDate = ed; if (ed && ed <= A.today()) data.jobStatus = "completed"; else if (!ed && wasDone) data.jobStatus = "confirmed"; }
        else { data.jobNo = no; data.jobStatus = "confirmed"; data.source = "joborder"; data.createdAt = now; data.endDate = ""; data.noWh = wh; }
        if (id && own) data.jobNo = no;
        var logIt = function () { data.log = (j.log || []).slice(-30).concat([{ at: now, by: me().name || "", byUid: me().uid || "", t: (id ? "Changed: " : "Opened: ") + no + " · " + jobText(data) + (ed ? " · finished " + dmy(ed) : "") }]); };
        var btn = this, col = db().collection("jobs"), ref = id ? col.doc(id) : null; btn.disabled = true;
        // the number is asked from the server again before saving; the document of a new job order is named after its number, so two people
        // at the same moment can never get the same one (the second gets the next number, or is told when it was typed by hand)
        var taken = function () { return col.where("jobNo", "==", no).get({ source: "server" }).then(function (s) { return s.docs.some(function (d) { return d.id !== id; }); }); };
        var put = function (left) {
          return taken().then(function (t) {
            if (t) return false;
            logIt();
            if (id) return ref.set(A.S.clean(data), { merge: true }).then(function () { return true; });
            ref = col.doc("jo_" + encodeURIComponent(low(no)));
            return db().runTransaction(function (tx) { return tx.get(ref).then(function (d) { if (d.exists) return false; tx.set(ref, A.S.clean(data)); return true; }); });
          }).then(function (ok) {
            if (ok) return;
            used.push(no);
            if (!auto || !left) throw new Error("Job order " + no + " was just opened by somebody else. " + (auto ? "Try again." : "Type another number."));
            no = data.jobNo = nextNo(wh, goods, used); g("#jo-no").value = no;
            return put(left - 1);
          });
        };
        (id && (!own || low(no) === low(j.jobNo)) ? (logIt(), ref.set(A.S.clean(data), { merge: true })) : put(20)).then(function () { close(); A.toast(id ? "Job order saved" : "Job order " + no + " is open"); if (after) after(ref.id, data); A.refresh(); })
          .catch(function (x) { btn.disabled = false; bad(x && (x.code === "unavailable" || /offline|from server/i.test(x.message || "")) ? "No connection: the number needs internet. Try again when online." : errText(x)); });
      };
    });
  }

  /* ---------- goods without a job order ---------- */
  function loadOld(cid, force) {
    if (J.old && J.old.cid === cid && !force) return;
    J.old = { cid: cid, notes: null, err: "" };
    var o = J.old;
    Promise.all([db().collection("whmoves").where("customerId", "==", cid).get(), window.EZInv.fetchTrs(cid)]).then(function (r) {
      o.notes = r[0].docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); o.stock = window.EZInv.build(o.notes, null, r[1]); A.refresh();
    }).catch(function (x) { o.notes = []; o.err = errText(x); A.refresh(); });
  }
  /** stock engine buckets → events for the ledger */
  function evOf(bs) {
    var ev = [];
    (bs || []).forEach(function (b) { (b.ev || []).forEach(function (v) {
      if (v.tr && !v.adj) return; // a move between shelves / warehouses: nothing in or out
      var out = v.type === "out" || v.type === "mvout";
      ev.push({ d: v.date || "", c: (out ? -1 : 1) * num(v.cbm), q: num(v.qty), ik: b.ik, wh: b.wh, t: v.adj ? "adj" : out ? "out" : "in", sg: out ? -1 : 1, id: v.id || "", no: v.no || "", li: v.li, job: v.job || "", n: v.n || 0 });
    }); });
    return ev;
  }
  function noteLine(m, cb, sug) {
    var it = m.items || [], none = it.filter(function (x, i) { return !lineJob(m, x, i).id; }).length;
    return '<div class="jo-on">' + (cb ? '<input type="checkbox" class="jo-ck" value="' + e(m.id) + '" aria-label="' + e(m.no) + '">' : "") + '<div class="main"><b><a class="link" href="#/wh/m/' + e(m.id) + '">' + e(m.no) + "</a> · " + e(dmy(m.date)) + "</b><span>" + e(m.warehouseName || "") + " · " + k3((m.totals || {}).cbm) + " CBM</span><span>" + it.slice(0, 3).map(function (x) { return e(num(x.qty) + " " + (x.desc || "")); }).join(", ") + (it.length > 3 ? " + " + (it.length - 3) + " more" : "") + "</span>" +
      (none < it.length ? '<span class="jo-w">' + none + " of " + it.length + " lines still have none</span>" : "") + (sug || "") + '</div><button type="button" class="btn small" data-jo="one" data-v="' + e(m.id) + '">By line</button></div>';
  }
  function suggest(m, L) {
    var r = {}, full = true;
    (m.items || []).forEach(function (it, i) {
      if (lineJob(m, it, i).id) return;
      var a = L.auto.filter(function (x) { return x.id === m.id && x.li === lineKey(it, i); }), js = {};
      a.forEach(function (x) { x.parts.forEach(function (p) { js[p.job] = 1; }); });
      var k = Object.keys(js); if (k.length === 1 && k[0] && jobById(k[0])) r[lineKey(it, i)] = { id: k[0], no: jobById(k[0]).jobNo || "" }; else full = false;
    });
    return { map: r, full: full, n: Object.keys(r).length };
  }
  function viewOld(cid) {
    var h = back("#/jo", "Job orders") + '<div class="page-head"><h1>Goods without job order</h1><p class="sub">Only the job order number is added. Quantity, CBM, shelf, Pallet ID and dates never change.</p></div>';
    if (!cid) {
      var ms = missList(), by = {};
      ms.forEach(function (m) { by[m.customerId] = (by[m.customerId] || 0) + 1; });
      var l = custs().filter(function (c) { return c.byJob || by[c.id] || jobsOf(c.id).some(isSet); }).slice().sort(function (a, b) { return (by[b.id] || 0) - (by[a.id] || 0) || String(a.name || "").localeCompare(String(b.name || "")); });
      return h + (l.length ? '<div class="list card flush">' + l.map(function (c) { return '<a class="item" href="#/jo/old/' + e(c.id) + '"><div class="main"><b>' + e(c.name) + "</b><span>" + (c.byJob ? "Charged by job order" : "Not switched to job orders yet") + '</span></div><div class="side">' + (by[c.id] ? '<b class="jo-n">' + by[c.id] + "</b>" : "→") + "</div></a>"; }).join("") + "</div>" : '<div class="card empty"><b>No customer uses job orders yet</b>Open a job order first.</div>');
    }
    loadOld(cid);
    var o = J.old, js = jobsOf(cid).filter(function (j) { return j.jobStatus !== "cancelled"; }), c = cust(cid) || {};
    h = back("#/jo/old", "All customers") + '<div class="page-head"><h1>' + e(c.name || "Customer") + '</h1><p class="sub">Goods without job order. Only the number is added – quantity, CBM, shelf, Pallet ID and dates never change.</p></div>';
    if (!o.notes) return h + '<div class="card"><p class="sub">Reading the goods notes…</p></div>';
    if (o.err) return h + '<div class="banner bad">' + e(o.err) + "</div>";
    var L = ledger(evOf(o.stock), js), srt = function (a, b) { return String(a.date).localeCompare(String(b.date)); }, free = o.notes.filter(function (m) { return (m.items || []).some(function (it, i) { return !lineJob(m, it, i).id; }); });
    var sin = stillIn(o.stock), ins = free.filter(function (m) { return m.type === "in"; }).sort(function (a, b) { return (sin[b.id] ? 1 : 0) - (sin[a.id] ? 1 : 0) || srt(a, b); }), outs = free.filter(function (m) { return m.type === "out"; }).sort(srt);
    h += '<div class="bl-kpis"><div><b>' + ins.length + "</b><span>Goods IN without</span></div><div><b>" + outs.length + "</b><span>Goods OUT without</span></div><div><b>" + k3(holdOf(L.by[""] || [])(A.today())) + "</b><span>CBM in store without</span></div></div>";
    if (!js.length) h += '<div class="banner">Open this customer’s job order first. <button class="btn small primary" data-jo="new" data-v="' + e(cid) + '">+ Open job order</button></div>';
    h += '<div class="section-title"><h2>1. Goods IN (' + ins.length + ")</h2></div>" + (ins.length ? '<div class="card jo-olds">' + (js.length ? '<div class="jo-bar field"><select id="jo-bulk"><option value="">Choose the job order…</option>' + js.map(function (j) { return '<option value="' + e(j.id) + '">' + e(j.jobNo + (jobText(j) ? " · " + jobText(j) : "")) + '</option>'; }).join("") + '</select><button class="btn primary" data-jo="bulk">Add to ticked notes</button></div>' : "") + ins.map(function (m) { return noteLine(m, !!js.length, sin[m.id] ? "" : "<span>✓ Already all gone – you can leave it</span>"); }).join("") + "</div>" : '<div class="card"><p class="sub">✓ Every Goods IN note has a job order.</p></div>');
    h += '<div class="section-title"><h2>2. Goods OUT (' + outs.length + ")</h2></div>";
    if (outs.length) {
      h += '<p class="sub">' + (ins.length ? "First finish the Goods IN above. " : "") + "The app suggests the job order: the oldest goods of the same item go first. Check, then confirm.</p><div class=\"card jo-olds\">" + outs.map(function (m) {
        var s = suggest(m, L), t = Object.keys(s.map).map(function (k) { return s.map[k].no; }).filter(function (x, i, l) { return l.indexOf(x) === i; });
        return noteLine(m, false, s.n ? '<span class="jo-sug">💡 ' + e(t.join(", ")) + (s.full ? "" : " (not every line)") + ' <button type="button" class="btn small primary" data-jo="sug" data-v="' + e(m.id) + '">✓ Confirm</button></span>' : '<span class="jo-w">No suggestion – use “By line”</span>');
      }).join("") + "</div>";
    } else h += '<div class="card"><p class="sub">✓ Every Goods OUT note has a job order.</p></div>';
    return h;
  }
  /** writes only jobId / jobNo / lineJobs (+ who did it) – never the goods. map = {lineKey: {id, no}} for lines that had none */
  function putJobs(m, map, all) {
    var it = m.items || [], lj = {}, ids = {};
    it.forEach(function (x, i) { var k = lineKey(x, i), cur = all ? map[k] || { id: "", no: "" } : lineJob(m, x, i).id ? lineJob(m, x, i) : map[k] || { id: "", no: "" }; lj[k] = { id: cur.id, no: cur.no || "" }; ids[cur.id] = cur.no || ""; });
    var ks = Object.keys(ids), one = ks.length === 1, up = { updatedAt: Date.now(), updatedBy: me().name || "" };
    if (one) { up.jobId = ks[0]; up.jobNo = ids[ks[0]]; up.lineJobs = {}; }
    else { up.jobId = ""; up.jobNo = ks.filter(Boolean).map(function (k) { return ids[k]; }).join(", "); up.lineJobs = lj; }
    up.jobLog = (m.jobLog || []).slice(-20).concat([{ at: Date.now(), by: me().name || "", byUid: me().uid || "", from: m.jobNo || "", to: up.jobNo }]);
    return { ref: db().collection("whmoves").doc(m.id), up: up };
  }
  function write(list) {
    var b = Promise.resolve();
    for (var i = 0; i < list.length; i += 300) (function (part) { b = b.then(function () { var bt = db().batch(); part.forEach(function (x) { bt.update(x.ref, x.up); }); return bt.commit(); }); })(list.slice(i, i + 300));
    return b.then(function () { J.old = null; if (window.EZWh && EZWh.clearStock) EZWh.clearStock(); if (window.EZBill && main()) EZBill.reload(); [].forEach.call(document.querySelectorAll(".jo-ck:checked"), function (x) { x.checked = false; }); A.refresh(); });
  }
  function noteSheet(m, after) {
    var js = jobsOf(m.customerId).filter(function (j) { return j.jobStatus !== "cancelled"; });
    if (!js.length) { A.toast("Open this customer's job order first."); return jobSheet("", m.customerId); }
    var sel = function (v, first) { return '<option value="">' + first + "</option>" + js.map(function (j) { return '<option value="' + e(j.id) + '"' + (j.id === v ? " selected" : "") + ">" + e(j.jobNo + (jobText(j) ? " · " + jobText(j) : "")) + "</option>"; }).join(""); };
    A.sheet("<h2>📑 Job order · " + e(m.no) + '</h2><p class="sub">Only the job order number is saved. The goods stay the same.</p><div class="stack"><div class="field"><label>For all lines</label><select id="jl-all">' + sel("", "Choose…") + '</select></div>' + (m.items || []).map(function (it, i) {
      return '<div class="field"><label>' + (i + 1) + ". " + e(num(it.qty) + " × " + (it.desc || "")) + " · " + k3(it.cbm) + ' CBM</label><select class="jl" data-nosearch data-k="' + e(lineKey(it, i)) + '">' + sel(lineJob(m, it, i).id, "No job order") + "</select></div>"; }).join("") +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="jl-go">Save</button></div></div>', function (el, close) {
      el.querySelector("#jl-all").onchange = function () { var v = this.value; if (v) [].forEach.call(el.querySelectorAll(".jl"), function (s) { s.value = v; }); };
      el.querySelector("#jl-go").onclick = function () {
        var map = {}, b = this; [].forEach.call(el.querySelectorAll(".jl"), function (s) { var j = jobById(s.value); map[s.getAttribute("data-k")] = { id: s.value, no: j ? j.jobNo || "" : "" }; });
        b.disabled = true; var w = putJobs(m, map, true);
        write([w]).then(function () { close(); A.toast("Job order saved"); if (after) after(w.up); }).catch(function (x) { b.disabled = false; A.toast(errText(x)); });
      };
    });
  }
  /** on a goods note's page */
  function noteBox(m) {
    A = A || window.EZApp;
    var mi = missing(m), lj = m.lineJobs && Object.keys(m.lineJobs).length, h = "";
    if (lj) h += '<div class="card jo-lj"><b>📑 Job orders on this note</b>' + (m.items || []).map(function (it, i) { var j = lineJob(m, it, i); return "<span>" + (i + 1) + ". " + e(it.desc || "") + " → <b>" + e(j.no || "none") + "</b></span>"; }).join("") + "</div>";
    if (mi) h += '<div class="banner bad jo-mb">⚠ <span><b>Job order missing</b> – this customer is charged by job order.</span></div>';
    if (can() && (mi || lj || (byJob(m.customerId) && m.jobId))) h += '<button type="button" class="btn small" data-jo="note" data-v="' + e(m.id) + '">📑 ' + (mi && !lj ? "Add job order" : "Change job order") + "</button>";
    return h;
  }
  /** under the job order select on Goods IN / OUT */
  function formBox(cid, jid) {
    A = A || window.EZApp;
    var j = jid && jobById(jid);
    if (j && isSet(j)) return '<div class="jo-fb">✓ <b>' + e(jobText(j)) + "</b>" + (j.warehouse ? " · " + e(whName(j.warehouse)) : "") + (j.startDate ? " · received " + e(dmy(j.startDate)) : "") + (j.jobStatus === "completed" ? " · <b>finished</b>" : "") + "</div>";
    if (!jid && cid && byJob(cid)) return '<div class="jo-fb no">⚠ This customer is charged by job order. Choose it, or ask the office to open it.' + (can() ? ' <button type="button" class="link" data-jo="new" data-v="' + e(cid) + '">+ Open job order</button>' : "") + "</div>";
    return "";
  }
  /** Goods OUT: what this job order does not have (text), "" = fine. stock = EZInv buckets of the customer (all warehouses, without this note) */
  function shortText(stock, jid, items) {
    var j = jobById(jid); if (!j || !byJob(j.customerId) || num(j.startCbm) > 0) return "";
    var L = ledger(evOf(stock), jobsOf(j.customerId)), need = {}, nm = {};
    items.forEach(function (it) { var k = window.EZInv.keyOf(it); need[k] = (need[k] || 0) + window.EZInv.units(it); nm[k] = it.desc; });
    return Object.keys(need).map(function (k) { var base = window.EZInv.baseOf(k), have = Object.keys(L.left).filter(function (x) { var i = x.indexOf("|"), ik = x.slice(i + 1); return x.slice(0, i) === jid && (ik === k || (k === base && window.EZInv.baseOf(ik) === base)); }).reduce(function (s, x) { return s + L.left[x]; }, 0);
      return need[k] > have + 1e-6 ? nm[k] + ": " + r3(need[k]) + " going out, " + r3(have) + " in " + j.jobNo : ""; }).filter(Boolean).join("\n");
  }

  /* ---------- the owner's prices (Billing check) ---------- */
  function billCard(cid, cd) {
    var on = cd.byJob, pl = cd.plist || [];
    var h = '<div class="card bl-card"><div class="bl-ch"><div><b>📑 Billing by job order</b><span>' + (on ? "ON from " + e(dmy((cd.jobFrom || FIRST) + "-01")) + " · " + (cd.jobMode === "rcv" ? "each job order from its received date" : "by billing period, first month by days") + " · " + (cd.jobMode === "rcv" ? (cd.jobPre === "charge" ? "first days before the received day are charged" : "first days before the received day are already invoiced") + " · " : "") + (cd.jobInv === "each" ? "one invoice for each job order" : "one invoice for all") : "OFF – for customers with different job orders, services or prices") + '</span></div><button class="btn small" data-jo="price" data-v="' + e(cid) + '">' + (on ? "✏️ Change" : "Switch on") + "</button></div>";
    if (on) h += '<div class="jo-pl">' + pl.map(function (p) { return "<div><span>" + (p.jobId ? e((jobById(p.jobId) || {}).jobNo || "?") + " · " : "") + (SVC[p.svc] || "2PL + 3PL") + " · " + e(kindOf(p.k)[1]) + "</span><b>" + k3(p.r) + " KD " + perTxt(p.per) + "</b></div>"; }).join("") + "</div><p class=\"sub\" style=\"margin:8px 0 0\">" + jobsOf(cid).filter(function (j) { return isSet(j) && j.jobStatus !== "cancelled"; }).length + ' job orders set up · <a class="link" href="#/jo">Job orders →</a> · <a class="link" href="#/jo/old/' + e(cid) + '">Goods without job order →</a></p>';
    return h + "</div>";
  }
  function priceSheet(cid) {
    if (!main() || !window.EZBill) return;
    var cd = window.EZBill.card(cid), js = jobsOf(cid).filter(isSet);
    var row = function (p) { p = p || {};
      return '<div class="jo-pr" data-id="' + e(p.id || "") + '"><div class="jo-p1"><select class="jp-s" data-nosearch aria-label="Service">' + opt([["2pl", "2PL"], ["3pl", "3PL"], ["", "2PL and 3PL"]], p.svc === undefined ? "3pl" : p.svc) + '</select><select class="jp-k" data-nosearch aria-label="Charged by">' + opt(KINDS, p.k || "cbm") + '</select><button type="button" class="btn small jp-x" aria-label="Remove">×</button></div>' +
        '<div class="jo-p2"><label>KD each<input class="jp-r" type="number" step="0.001" min="0" inputmode="decimal" value="' + (num(p.r) || "") + '"></label><label>For<select class="jp-p" data-nosearch>' + opt(PERS, p.per || "month") + "</select></label></div>" +
        '<label class="jp-bl">Which CBM of the month<select class="jp-b" data-nosearch><option value="">Choose…</option>' + opt(BASIS, p.basis || "") + "</select></label>" +
        (js.length ? '<label>Only for<select class="jp-j" data-nosearch><option value="">Every job order</option>' + js.map(function (j) { return '<option value="' + e(j.id) + '"' + (j.id === p.jobId ? " selected" : "") + ">" + e(j.jobNo) + "</option>"; }).join("") + "</select></label>" : "") + "</div>"; };
    // one empty price for every way this customer's job orders are charged
    var need = [], have = cd.plist || [];
    js.forEach(function (j) { if (j.jobStatus === "cancelled") return; j.bill.forEach(function (b) { if (!priceOf(have, j, b.k) && !need.some(function (x) { return x.svc === j.svc && x.k === b.k && x.per === j.per && (b.k !== "fix" || x.jobId === j.id); })) need.push({ svc: j.svc, k: b.k, per: j.per, jobId: b.k === "fix" ? j.id : "" }); }); });
    var mons = []; for (var i = 0; i < 6; i++) mons.push(addYm(FIRST, i));
    if (cd.jobFrom && mons.indexOf(cd.jobFrom) < 0) mons.push(cd.jobFrom);
    A.sheet("<h2>📑 Billing by job order</h2><p class=\"sub\"><b>" + e((cust(cid) || {}).name || "") + '</b> · only you see the prices</p><div class="stack">' +
      '<label class="fuel-tog"><input type="checkbox" id="jp-on"' + (cd.byJob || !have.length ? " checked" : "") + "> Charge this customer by job order</label>" +
      '<div class="field"><label>Start from</label><select id="jp-from" data-nosearch>' + opt(mons.map(function (m) { return [m, "1 " + new Date(m + "-01T12:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" })]; }), cd.jobFrom || FIRST) + '</select><span class="sub jo-h">Months before this stay on the old price card.</span></div>' +
      '<div class="field"><label>The month of a job order starts</label><select id="jp-mode" data-nosearch>' + opt([["", "Choose…"], ["cal", "From the 1st (or the billing day) – first month by days"], ["rcv", "From its received date, e.g. 12th to 11th"]], cd.jobMode || "") + "</select></div>" +
      '<div class="field" id="jp-prew"><label>First month: the days before the received day (e.g. 1st to 11th)</label><select id="jp-pre" data-nosearch>' + opt([["", "Choose…"], ["inv", "Already invoiced – do not charge"], ["charge", "Not invoiced – charge by days"]], cd.jobPre || "") + "</select></div>" +
      '<div class="field"><label>Invoices</label><select id="jp-inv" data-nosearch>' + opt([["", "Choose…"], ["one", "One invoice with all job orders"], ["each", "One invoice for each job order"]], cd.jobInv || "") + "</select></div>" +
      '<label class="fuel-tog"><input type="checkbox" id="jp-r2"' + (cd.jr2 === false ? "" : " checked") + "> Round the CBM up to 2 decimals (month and week prices)</label>" +
      '<div class="field"><label>Prices</label><div id="jp-rows">' + have.concat(need.length || have.length ? need : [{}]).map(row).join("") + '</div><button type="button" class="btn small" id="jp-add">+ Add price</button></div>' +
      '<div class="error-text" id="jp-msg" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="jp-save">Save</button></div></div>', function (el, close) {
      var g = function (s) { return el.querySelector(s); };
      var sync = function () { [].forEach.call(el.querySelectorAll(".jo-pr"), function (r) { r.querySelector(".jp-bl").style.display = r.querySelector(".jp-k").value === "cbm" && r.querySelector(".jp-p").value === "month" ? "" : "none"; }); };
      g("#jp-add").onclick = function () { g("#jp-rows").insertAdjacentHTML("beforeend", row()); sync(); };
      g("#jp-rows").addEventListener("click", function (ev) { var x = ev.target.closest(".jp-x"); if (x) x.closest(".jo-pr").remove(); });
      g("#jp-rows").addEventListener("change", sync); sync();
      var preS = function () { g("#jp-prew").style.display = g("#jp-mode").value === "rcv" ? "" : "none"; }; g("#jp-mode").addEventListener("change", preS); preS();
      g("#jp-save").onclick = function () {
        var msg = g("#jp-msg"), bad = function (t) { msg.hidden = false; msg.textContent = t; msg.scrollIntoView({ block: "center" }); }, on = g("#jp-on").checked, pl = [], er = "", seen = {}, btn = this;
        msg.hidden = true;
        [].forEach.call(el.querySelectorAll(".jo-pr"), function (r, i) {
          var v = function (s) { var x = r.querySelector(s); return x ? x.value : ""; }, p = { id: r.getAttribute("data-id") || "p" + Date.now().toString(36) + i, svc: v(".jp-s"), k: v(".jp-k"), per: v(".jp-p"), r: num(v(".jp-r")), basis: "", jobId: v(".jp-j") };
          var nm = (SVC[p.svc] || "2PL and 3PL") + " · " + kindOf(p.k)[1] + " " + perTxt(p.per);
          if (p.k === "cbm" && p.per === "month") { p.basis = v(".jp-b"); if (!p.basis) er = er || "Choose which CBM of the month for " + nm + "."; }
          if (p.k === "fix" && !p.jobId) er = er || "A fixed price belongs to one job order: choose it in “Only for”.";
          if (!(p.r > 0)) er = er || "Type the KD for " + nm + ", or remove it (×).";
          var k = [p.svc, p.k, p.per, p.jobId].join("|"); if (seen[k]) er = er || nm + " is there twice."; seen[k] = 1; pl.push(p);
        });
        if (on) { if (!g("#jp-mode").value) er = er || "Choose when the month of a job order starts."; if (g("#jp-mode").value === "rcv" && !g("#jp-pre").value) er = er || "Choose if the days before the received day are already invoiced."; if (!g("#jp-inv").value) er = er || "Choose one invoice or one for each job order."; if (!pl.length) er = er || "Add at least one price."; }
        if (er) return bad(er);
        btn.disabled = true;
        window.EZBill.save(cid, { byJob: on, jobFrom: g("#jp-from").value, jobMode: g("#jp-mode").value, jobPre: g("#jp-mode").value === "rcv" ? g("#jp-pre").value : "", jobInv: g("#jp-inv").value, jr2: g("#jp-r2").checked, plist: pl, customerName: (cust(cid) || {}).name || "" })
          .then(function () { return db().collection("customers").doc(cid).update({ byJob: on, updatedAt: Date.now() }); })
          .then(function () { close(); A.toast(on ? "Charged by job order" : "Job order billing is off"); A.refresh(); }).catch(function (x) { btn.disabled = false; bad(errText(x)); });
      };
    });
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-jo]"); if (!el) return;
    A = window.EZApp; var a = el.getAttribute("data-jo"), v = el.getAttribute("data-v") || "";
    if (a === "price") return priceSheet(v);
    if (!can()) return;
    if (a === "man") { if (A.canPeople()) manSheet(); return; }
    if (a === "new") jobSheet("", v, function (id, d) { var s = document.getElementById("f-jobId"), c = document.getElementById("f-customerId"); if (s && c && c.value === d.customerId) { if (![].some.call(s.options, function (o) { return o.value === id; })) { var o = document.createElement("option"); o.value = id; o.textContent = d.jobNo; s.appendChild(o); } setTimeout(function () { s.value = id; s.dispatchEvent(new Event("change", { bubbles: true })); }, 400); } });
    else if (a === "edit") jobSheet(v);
    else if (a === "tab") { J.done = v === "1"; A.refresh(); }
    else if (a === "note") { window.EZWh.noteById(v).then(function (m) { noteSheet(m, function (up) { Object.assign(m, up); A.refresh(); }); }).catch(function (x) { A.toast(errText(x)); }); }
    else if (a === "one") { var m1 = J.old && (J.old.notes || []).filter(function (m) { return m.id === v; })[0]; if (m1) noteSheet(m1); }
    else if (a === "sug") {
      var m2 = J.old && (J.old.notes || []).filter(function (m) { return m.id === v; })[0]; if (!m2) return;
      var s2 = suggest(m2, ledger(evOf(J.old.stock), jobsOf(m2.customerId)));
      el.disabled = true; write([putJobs(m2, s2.map)]).then(function () { A.toast("Job order saved"); }).catch(function (x) { el.disabled = false; A.toast(errText(x)); });
    } else if (a === "bulk") {
      var jid = (document.getElementById("jo-bulk") || {}).value, jb = jobById(jid), ids = [].map.call(document.querySelectorAll(".jo-ck:checked"), function (x) { return x.value; });
      if (!jb) return A.toast("Choose the job order.");
      if (!ids.length) return A.toast("Tick the notes first.");
      if (!window.confirm("Add job order " + jb.jobNo + " to " + ids.length + " note" + (ids.length === 1 ? "" : "s") + "? Only the number is added.")) return;
      el.disabled = true;
      write(J.old.notes.filter(function (m) { return ids.indexOf(m.id) >= 0; }).map(function (m) { var mp = {}; (m.items || []).forEach(function (it, i) { mp[lineKey(it, i)] = { id: jid, no: jb.jobNo || "" }; }); return putJobs(m, mp); }))
        .then(function () { A.toast(ids.length + " notes saved"); }).catch(function (x) { el.disabled = false; A.toast(errText(x)); });
    }
  });
  document.addEventListener("input", function (ev) { if (ev.target.id !== "jo-f") return; J.f = ev.target.value; clearTimeout(J.t); J.t = setTimeout(function () { var p = ev.target.selectionStart; A.route(); var n = document.getElementById("jo-f"); if (n) { n.focus(); try { n.setSelectionRange(p, p); } catch (x) {} } }, 250); });

  window.EZJobs = { ledger: ledger, calc: calcJobs, evOf: evOf, isSet: isSet, text: function (j) { return jobText(j); }, byJob: byJob, missing: missing, lineKey: lineKey, noteBox: noteBox, formBox: formBox, shortText: shortText, jobsOf: function (c) { A = A || window.EZApp; return jobsOf(c); }, job: jobById, billCard: billCard, qtyTxt: qtyTxt, volTxt: volTxt, kindOf: kindOf, can: can, FIRST: FIRST };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { jo: function (p) {
      A = window.EZApp;
      if (!can()) return back("#/more", "More") + '<div class="card empty"><b>Only EZ Management and the people it chooses open job orders</b></div>';
      ensure(); return (p || [])[1] === "old" ? viewOld(p[2] ? decodeURIComponent(p[2]) : "") : viewList();
    } },
    menu: function () { A = window.EZApp; return can() ? [{ href: "#/jo", label: "Job orders", icon: A.ICON.list, note: "2PL / 3PL, CBM, SQM, shelf, container · goods without a job order" }] : []; },
    banners: function () {
      A = window.EZApp; if (!can()) return ""; ensure();
      var n = missList().length;
      return n ? '<a class="card jo-ban" href="#/jo/old"><b>📑 ' + n + " goods note" + (n === 1 ? "" : "s") + " without a job order</b><span>Add the job order so it can be charged →</span></a>" : "";
    },
    subscribe: function (st, add) {
      A = window.EZApp; J.jobs = null; J.cfg = null; J.custs = []; J.old = null; J.un = [];
      add(function () { (J.un || []).forEach(function (f) { try { f(); } catch (x) {} }); J.un = []; });
    },
    holdRefresh: function (h) { return /^#\/jo\/old\//.test(h || "") && !!document.querySelector(".jo-ck:checked"); }
  });
})();
