/*
 * Inventory (7.13): stock on hand worked out from the warehouse IN / OUT notes – per customer, warehouse, item (description + package)
 * and location (rack / row / bay, typed on each IN line). Nothing is stored twice: the stock is always the sum of the notes, so
 * changing or deleting a note corrects the stock at once.
 * - OUT notes pick their lines from the customer's stock (warehouse.js "📦 Pick from stock"; line fields stk = item key, loc);
 *   older OUT lines without stk come off the same item FIFO (oldest location first).
 * - Pages (owner + CEO, or users.inv == true ticked by EZ Management on People): #/inv (Stock on hand / Report / Locations),
 *   #/inv/i/<bucket key> (one item at one location: history with running balance).
 * - Report periods: day, week (Saturday–Friday), month or chosen dates: opening, IN, OUT, closing per customer and item, plus day by day.
 *   PDFs EZPdf.buildStock / EZPdf.buildStockReport, Excel via EZBackup.xlsx.
 * window.EZInv = { stockFor(customerId, warehouse, excludeMoveId) → Promise<[bucket]>, itemKey, locOf, canInv } for warehouse.js.
 */
(function () {
  "use strict";
  var A = null;
  var I = { moves: null, tab: "stock", wh: "all", cust: "all", q: "", per: "week", anchor: "", from: "", to: "" };

  function e(s) { return A.esc(s); }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function q0(x) { return String(Math.round((Number(x) || 0) * 100) / 100); }
  function norm(s) { return String(s || "").trim().toLowerCase().replace(/\s+/g, " "); }
  /** a line's quantity in packages: full packages + loose pieces / pieces per package */
  function units(it) { var per = Number(it.per) || 0; return (Number(it.qty) || 0) + (per > 1 && Number(it.loose) > 0 ? Number(it.loose) / per : 0); }
  /** packages (with a part package) as "24 + 9 pcs" when the package holds pieces */
  function fq(q, per) {
    q = Number(q) || 0; per = Number(per) || 0;
    if (!(per > 1)) return q0(q);
    var neg = q < 0, a = Math.abs(q), whole = Math.floor(a + 1e-6), loose = Math.round((a - whole) * per);
    if (loose >= per) { whole += 1; loose = 0; }
    return (neg ? "−" : "") + (loose ? whole + " + " + loose + " pcs" : String(whole));
  }
  function pidList(v) { var o = []; String(v || "").split(/[,;\n]+/).forEach(function (x) { x = x.trim().toUpperCase().replace(/\s+/g, " "); if (x && o.indexOf(x) < 0) o.push(x); }); return o; }
  /**
   * 8.5: where an IN line's goods are. `it.put` = [{loc, qty, pids}] parts put on shelves (one shipment over several shelves);
   * the rest of the line stays at `it.loc` ("" = not on a shelf yet). Returns [{loc, q, pids}] that add up to the line.
   */
  function parts(it, q) {
    if (q === undefined) q = units(it);
    var out = [], left = q, used = [];
    (it.put || []).forEach(function (p) {
      var pq = Math.min(Math.max(Number(p.qty) || 0, 0), left);
      if (!(pq > 0)) return;
      left -= pq;
      var ps = pidList((p.pids || []).join(","));
      used = used.concat(ps);
      var same = out.filter(function (x) { return x.loc === locOf(p.loc); })[0];
      if (same) { same.q += pq; same.pids = same.pids.concat(ps); } else out.push({ loc: locOf(p.loc), q: pq, pids: ps });
    });
    if (left > 1e-9) {
      var rest = { loc: locOf(it.loc), q: left, pids: pidList(it.pid).filter(function (x) { return used.indexOf(x) < 0; }) }, same2 = out.filter(function (x) { return x.loc === rest.loc; })[0];
      if (same2) { same2.q += rest.q; same2.pids = same2.pids.concat(rest.pids); } else out.push(rest);
    }
    return out;
  }
  /** The shelf of one pallet of an IN line (its Pallet ID), else where most of the line is. */
  function palletLoc(it, pid) {
    pid = String(pid || "").trim().toUpperCase();
    var ps = parts(it), hit = pid ? ps.filter(function (p) { return p.pids.indexOf(pid) >= 0; })[0] : null;
    if (hit) return hit.loc;
    var rest = ps.filter(function (p) { return p.loc === locOf(it.loc); })[0];
    return rest ? rest.loc : ps.length ? ps[0].loc : locOf(it.loc);
  }
  function itemKey(desc, pkg) { return norm(desc) + "|" + (pkg || ""); }
  /** 8.7.19 (demo): a line picked from the customer's item list is counted by its item code, so one item never mixes with another. */
  // 8.7.32 (owner: expiry + FEFO): goods with an expiry date are kept apart per expiry date – the item key ends with "~exp:YYYY-MM-DD"
  var EXPK = "~exp:";
  function expOk(d) { return /^\d{4}-\d{2}-\d{2}$/.test(String(d || "")) ? String(d) : ""; }
  function keyOf(it) { return it.stk || ((it.sku ? "sku:" + norm(it.sku) : itemKey(it.desc, it.pkg)) + (expOk(it.exp) ? EXPK + expOk(it.exp) : "")); }
  function baseOf(ik) { return String(ik || "").split(EXPK)[0]; }
  function expOfKey(ik) { var p = String(ik || "").split(EXPK); return p[1] || ""; }
  /** days from today to the expiry date (negative = expired) */
  function daysTo(exp) { if (!expOk(exp)) return null; var t = new Date(); t.setHours(12, 0, 0, 0); return Math.round((new Date(exp + "T12:00:00") - t) / 864e5); }
  function locOf(x) { return String(x || "").trim().toUpperCase().replace(/\s+/g, " "); }
  function user() { return A.st.user || {}; }
  function canInv() {
    A = A || window.EZApp;
    var u = user();
    return !!A.st.user && !u.pending && u.active !== false; // 8.7.31 (owner): every staff member sees the customers' stock
  }
  function whList() { return A.tcfg().warehouses || []; }
  function whName(id) { var w = whList().filter(function (x) { return x.id === id; })[0]; return w ? w.name : id || ""; }
  function pkgName(k) { return (A.P && A.P.PKG && A.P.PKG[k]) || k || ""; }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function dms(ds) { return new Date(ds + "T12:00:00"); }
  function iso(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function addDays(ds, n) { var d = dms(ds); d.setDate(d.getDate() + n); return iso(d); }
  function weekStart(ds) { var d = dms(ds); d.setDate(d.getDate() - ((d.getDay() + 1) % 7)); return iso(d); } // Saturday
  function lastDay(mk) { return mk + "-" + ("0" + new Date(Number(mk.slice(0, 4)), Number(mk.slice(5, 7)), 0).getDate()).slice(-2); }

  function sortMoves(list) {
    return list.slice().sort(function (a, b) {
      return (a.date || "").localeCompare(b.date || "") || (a.time || "").localeCompare(b.time || "") || (a.createdAt || 0) - (b.createdAt || 0);
    });
  }

  /**
   * The stock engine: every note in date order; IN lines add to their bucket (customer | warehouse | item | location),
   * OUT lines take from the bucket they were picked from (stk + loc) or, for older lines, FIFO from the same item.
   */
  // 8.9.9 (owner: move goods shelf → shelf and warehouse → warehouse): whtransfers/{id} take a batch off one bucket and put the same batch
  // (item key, expiry, received date, pallet IDs) on another – never counted as Goods IN / OUT. I.trs = live list; fresh reads fetch them too.
  function trList(t) { return (Array.isArray(t) ? t : Array.isArray(I.trs) ? I.trs : []).filter(function (x) { return x && x.status !== "cancelled" && x.customerId && x.date; }); }
  function fetchTrs(cid) {
    A = A || window.EZApp;
    var q = A.S.db().collection("whtransfers");
    if (cid) q = q.where("customerId", "==", cid);
    // rules not published yet / offline → the notes alone (never break the stock)
    var t = q.get().then(function (s) { staleOff("trs"); return s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); }, function () { staleOn("trs"); return Array.isArray(I.trs) ? I.trs : []; });
    return Promise.all([t, fetchAdj(cid)]).then(function (r) { return r[0].concat(r[1]); });
  }
  // 8.9.96 (owner: "stock count for every customer, exact stock from 1 Jan"): an approved stock count writes stockadj/{id}
  // {kind "adj", customerId, customerName, date, time, countId, no, lines [{ik, desc, pkg, per, sku, wh, loc, diff (packages, + / −), cbmEa, l, w, h}], status}.
  // The engine puts / takes the difference on the bucket like a move (events tr + adj), so every page shows the counted stock.
  function fetchAdj(cid) {
    var q = A.S.db().collection("stockadj");
    if (cid) q = q.where("customerId", "==", cid);
    return q.get().then(function (s) { staleOff("adj"); return s.docs.map(function (d) { var x = d.data(); x.id = d.id; x.kind = "adj"; return x; }); }, function () { staleOn("adj"); return Array.isArray(I.adj) ? I.adj : []; });
  }
  // 8.9.134 (review: no silent fallback): when goods moves / stock counts can't be read, the stock shown may be out of date – say so loudly
  function staleOn(k) {
    I.stale = I.stale || {}; I.stale[k] = Date.now();
    if (!I.staleToast || Date.now() - I.staleToast > 60000) { I.staleToast = Date.now(); try { A.toast("⚠ Stock NOT up to date – goods moves / stock counts could not be read. Check the internet and open the page again before releasing goods.", 9000); } catch (e) {} }
  }
  function staleOff(k) { if (I.stale) delete I.stale[k]; }
  function allTrs() { return (Array.isArray(I.trs) ? I.trs : []).concat(Array.isArray(I.adj) ? I.adj : []); }
  function build(moves, exclude, trs) {
    var B = {}, N = 0;
    // 8.9.184 the line and its job order go with every event (information only – the stock itself never looks at it)
    var jl = function (it, i) { return it.key || "#" + i; }, jo = function (m, it, i) { var l = (m.lineJobs || {})[jl(it, i)]; return l ? l.id || "" : m.jobId || ""; };
    function bucket(m, it, wh, ik, loc) {
      var k = m.customerId + "|" + wh + "|" + ik + "|" + loc;
      if (!B[k]) B[k] = { key: k, cust: m.customerId, custName: m.customerName || "", wh: wh, ik: ik, desc: it.desc || "", pkg: it.pkg || "", loc: loc,
        qty: 0, cbm: 0, inQ: 0, inC: 0, outQ: 0, outC: 0, first: "", last: "", l: 0, w: 0, h: 0, per: Number(it.per) > 1 ? Number(it.per) : 0, sku: it.sku || "", ev: [],
        base: baseOf(ik), exp: expOfKey(ik) };
      return B[k];
    }
    sortMoves(moves.concat(trList(trs).map(function (t) { return Object.assign({ isTr: true }, t); }))).forEach(function (m) {
      if (exclude && m.id === exclude) return;
      if (m.isTr) return m.kind === "adj" ? adjTr(m) : moveTr(m);
      if (!m.customerId || !m.date) return;
      var wh = m.warehouse || "";
      (m.items || []).forEach(function (it, li) {
        var q = units(it);
        if (!(q > 0)) return;
        var c = Number(it.cbm) || 0, ik = keyOf(it), loc = locOf(it.loc);
        if (m.type !== "out") {
          // 8.5: a line may be spread over several shelves
          parts(it, q).forEach(function (p) {
            var b = bucket(m, it, wh, ik, p.loc), pc = c * p.q / q;
            b.qty += p.q; b.cbm += pc; b.inQ += p.q; b.inC += pc;
            if (Number(it.cbmAdd) || Number(it.cbmFix)) b.shared = true; // 8.9.160 came in with a share of the note's total CBM, 8.9.229 or a CBM changed by hand: the same CBM goes out
            var d0 = expOk(it.rcv) ? it.rcv : m.date; // 8.7.34 the line's received date
            if (!b.first || d0 < b.first) b.first = d0;
            if (expOk(it.mfg) && (!b.mfg || it.mfg < b.mfg)) b.mfg = it.mfg; // 8.9.28 MFG date (information only)
            b.last = m.date;
            if (!b.l && it.l) { b.l = it.l; b.w = it.w; b.h = it.h; }
            if (!b.per && Number(it.per) > 1) b.per = Number(it.per);
            if (m.customerName) b.custName = m.customerName;
            b.pids = (b.pids || []).concat(p.pids.filter(function (x) { return (b.pids || []).indexOf(x) < 0; }));
            b.ev.push({ date: m.date, no: m.no || "", id: m.id, type: "in", qty: p.q, cbm: pc, n: ++N, li: jl(it, li), job: jo(m, it, li) });
          });
          return;
        }
        var per = c / q, rem = q, exact = B[m.customerId + "|" + wh + "|" + ik + "|" + loc], list;
        if (it.stk || exact) list = [exact || bucket(m, it, wh, ik, loc)];
        else {
          // older / typed lines: FEFO – the earliest expiry first, then FIFO by the first IN date.
          // 8.9.2 (owner): batches already expired on the note date go last (they leave only as "returned to customer" – it.expRet takes them first)
          var bs = baseOf(ik), ex = expOfKey(ik), dead = function (x) { return x.exp && x.exp < m.date ? (it.expRet ? 0 : 1) : (it.expRet ? 1 : 0); };
          list = Object.keys(B).map(function (k) { return B[k]; }).filter(function (x) { return x.cust === m.customerId && x.wh === wh && (x.ik === ik || (!ex && x.base === bs)) && x.qty > 0; })
            .sort(function (a, b2) { return dead(a) - dead(b2) || (a.exp || "9999").localeCompare(b2.exp || "9999") || (a.first || "").localeCompare(b2.first || ""); });
          if (!list.length) list = [bucket(m, it, wh, ik, loc)];
        }
        list.forEach(function (x, i) {
          if (rem <= 0) return;
          var take = i === list.length - 1 ? rem : Math.min(rem, Math.max(x.qty, 0));
          if (take <= 0) return;
          // a line typed without sizes takes the CBM of the goods it comes from
          var pp = per > 0 ? per : x.qty > 0 ? x.cbm / x.qty : 0;
          x.qty -= take; x.cbm -= take * pp; x.outQ += take; x.outC += take * pp;
          if (Math.abs(x.qty) < 1e-9) { x.qty = 0; x.cbm = 0; }
          x.last = m.date;
          x.ev.push({ date: m.date, no: m.no || "", id: m.id, type: "out", qty: take, cbm: take * pp, n: ++N, li: jl(it, li), job: jo(m, it, li) });
          rem -= take;
        });
      });
    });
    function adjTr(t) {
      (t.lines || []).forEach(function (ln) {
        var d = Number(ln.diff) || 0;
        if (!ln.ik || Math.abs(d) < 1e-9) return;
        var wh = ln.wh || "", loc = locOf(ln.loc), b = B[t.customerId + "|" + wh + "|" + ln.ik + "|" + loc] || bucket(t, ln, wh, ln.ik, loc);
        var pp = b.qty > 1e-9 && b.cbm > 0 ? b.cbm / b.qty : Number(ln.cbmEa) || 0, c = Math.abs(d) * pp;
        if (d > 0) {
          b.qty += d; b.cbm += c;
          if (!b.first) b.first = t.date;
          if (!b.l && ln.l) { b.l = ln.l; b.w = ln.w; b.h = ln.h; }
        } else { b.qty += d; b.cbm -= c; if (Math.abs(b.qty) < 1e-9) { b.qty = 0; b.cbm = 0; } }
        b.last = t.date;
        var lbl = "stock count " + (t.no || "");
        b.ev.push({ date: t.date, no: t.no || "", id: t.countId || t.id, tr: true, adj: true, type: d > 0 ? "mvin" : "mvout", qty: Math.abs(d), cbm: c, from: lbl, to: lbl, n: ++N });
      });
    }
    function moveTr(t) {
      (t.lines || []).forEach(function (ln) {
        var q = units(ln);
        if (!(q > 0) || !ln.ik) return;
        var fl = locOf(ln.fromLoc), tl = locOf(ln.toLoc), fw = t.fromWh || "", tw = t.toWh || fw;
        if (fw === tw && fl === tl) return;
        var src = B[t.customerId + "|" + fw + "|" + ln.ik + "|" + fl] || bucket(t, ln, fw, ln.ik, fl);
        var pp = src.qty > 1e-9 ? src.cbm / src.qty : Number(ln.cbm) / q || 0, mc = q * pp;
        src.qty -= q; src.cbm -= mc;
        if (Math.abs(src.qty) < 1e-9) { src.qty = 0; src.cbm = 0; }
        src.last = t.date;
        var pids = pidList((ln.pids || []).join(","));
        if (src.pids) src.pids = src.pids.filter(function (x) { return pids.indexOf(x) < 0; });
        var np = pidList((ln.newPids || []).join(",")); // 8.9.14: the goods got a new pallet – its new ID replaces the old ones
        if (np.length) pids = np;
        var dst = bucket(t, { desc: src.desc || ln.desc, pkg: src.pkg || ln.pkg, per: src.per || ln.per, sku: src.sku || ln.sku }, tw, ln.ik, tl);
        dst.qty += q; dst.cbm += mc;
        if (src.shared) dst.shared = true;
        if (src.first && (!dst.first || src.first < dst.first)) dst.first = src.first;
        if (src.mfg && (!dst.mfg || src.mfg < dst.mfg)) dst.mfg = src.mfg;
        dst.last = t.date;
        if (!dst.l && src.l) { dst.l = src.l; dst.w = src.w; dst.h = src.h; }
        if (!dst.per && src.per) dst.per = src.per;
        if (!dst.desc) dst.desc = src.desc || ln.desc || "";
        if (!dst.pkg) dst.pkg = src.pkg || ln.pkg || "";
        dst.pids = (dst.pids || []).concat(pids.filter(function (x) { return (dst.pids || []).indexOf(x) < 0; }));
        dst.via = (dst.via || []).concat([fw + "|" + fl]);
        var to = (tw !== fw ? (t.toWhName || tw) + " · " : "") + (tl || "no shelf"), from = (tw !== fw ? (t.fromWhName || fw) + " · " : "") + (fl || "no shelf");
        src.ev.push({ date: t.date, no: t.no || "", id: t.id, tr: true, type: "mvout", qty: q, cbm: mc, to: to });
        dst.ev.push({ date: t.date, no: t.no || "", id: t.id, tr: true, type: "mvin", qty: q, cbm: mc, from: from });
      });
    }
    return Object.keys(B).map(function (k) { return B[k]; });
  }
  /** sign of a stock event: IN / moved in = +1, OUT / moved out = −1 */
  function sgn(v) { return v.type === "out" || v.type === "mvout" ? -1 : 1; }
  /** 8.9.9: where a pallet / batch is now – the bucket at (wh, loc) while it still holds goods, else the one its pallet ID or a move took it to */
  function follow(stock, ik, wh, loc, pid) {
    var live = function (b) { return b.ik === ik && b.qty > 1e-9; };
    var at = stock.filter(function (b) { return b.ik === ik && b.wh === wh && b.loc === loc; })[0];
    pid = String(pid || "").trim().toUpperCase();
    var byPid = pid ? stock.filter(function (b) { return live(b) && (b.pids || []).indexOf(pid) >= 0; })[0] : null;
    if (byPid) return byPid;
    if (at && at.qty > 1e-9) return at;
    return stock.filter(function (b) { return live(b) && (b.via || []).indexOf(wh + "|" + loc) >= 0; })[0] || at || null;
  }

  /**
   * 8.9.10 (owner: "everything interconnected – stock, IN, OUT, moves never mismatch"): checks a change before it is saved.
   * Builds the customer's stock as it is and as it would be after the change (o.moves / o.trs edit the lists); returns the batches that
   * would drop below zero only because of the change: [{desc, loc, wh, date, no, tr, short, per}]. o.trOnly = only where a move would no
   * longer be covered (goods moved that would no longer be there). A customer with no moves and no o.trs → [] at once.
   */
  function verify(cid, o) {
    A = A || window.EZApp; o = o || {};
    if (!cid) return Promise.resolve([]);
    return Promise.all([A.S.db().collection("whmoves").where("customerId", "==", cid).get(), fetchTrs(cid)]).then(function (r) {
      var moves = r[0].docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }), trs = r[1];
      if (!o.trs && !trList(trs).length) return [];
      var neg = function (list) {
        var out = {};
        list.forEach(function (b) {
          var bal = 0;
          for (var i = 0; i < b.ev.length; i++) {
            bal += sgn(b.ev[i]) * b.ev[i].qty;
            if (bal < -1e-6) { out[b.key] = { b: b, v: b.ev[i], bal: bal }; break; }
          }
        });
        return out;
      };
      var nb = neg(build(moves, null, trs)), na = neg(build(o.moves ? o.moves(moves) : moves, null, o.trs ? o.trs(trs) : trs));
      return Object.keys(na).filter(function (k) { return !nb[k] && (!o.trOnly || na[k].v.tr); }).map(function (k) {
        var x = na[k];
        return { desc: x.b.desc, loc: x.b.loc, wh: x.b.wh, date: x.v.date, no: x.v.no, tr: !!x.v.tr, short: -x.bal, per: x.b.per };
      });
    });
  }
  function problemText(p) {
    A = A || window.EZApp;
    return (p.desc || "Goods") + " on " + (p.loc || "no shelf") + " (" + whName(p.wh) + "): " + fq(p.short, p.per) + " short on " + A.fmtDate(p.date) + (p.no ? " (" + p.no + ")" : "");
  }
  /** moves of one customer (live list) */
  function trsFor(cid) { return trList().filter(function (t) { return t.customerId === cid; }); }

  /** for warehouse.js: one customer's stock at one warehouse (fresh from the server), without the note being edited */
  function stockFor(cid, wh, exclude) {
    A = A || window.EZApp;
    return Promise.all([A.S.db().collection("whmoves").where("customerId", "==", cid).get(), fetchTrs(cid)]).then(function (r) {
      var list = r[0].docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
      return build(list, exclude, r[1]).filter(function (b) { return b.wh === wh; });
    });
  }

  /** 8.7.36: one customer's stock at every warehouse (item list page: stock per item, release) */
  function stockCust(cid) {
    A = A || window.EZApp;
    return Promise.all([A.S.db().collection("whmoves").where("customerId", "==", cid).get(), fetchTrs(cid)]).then(function (r) {
      return build(r[0].docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }), null, r[1]);
    });
  }
  function skuBase(code) { return "sku:" + norm(code); }

  /** for EZ Scan: everything stored at one warehouse (or all warehouses) – fresh from the server */
  // ------------------------------------------------------------------ 8.9.15 shelf / pallet limit (owner: "all shelves are 8 CBM maximum")

  /** the most CBM on one shelf (App settings, default 8) */
  function shelfMax() { var n = window.EZWh && EZWh.shelfMax ? Number(EZWh.shelfMax()) : 0; return n > 0 ? n : 8; }
  function shelfSums(list) {
    var o = {};
    list.forEach(function (b) { if (!b.loc || !(b.qty > 1e-9)) return; var k = b.wh + "|" + b.loc; o[k] = (o[k] || 0) + Math.max(b.cbm, 0); });
    return o;
  }
  /** shelves that would hold more than the limit after a change (and get fuller because of it): [{wh, loc, before, after}] */
  function capCheck(o) {
    A = A || window.EZApp; o = o || {};
    var max = shelfMax();
    return Promise.all([A.S.db().collection("whmoves").get(), fetchTrs()]).then(function (r) {
      var moves = r[0].docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }), trs = r[1];
      var b0 = shelfSums(build(moves, null, trs)), b1 = shelfSums(build(o.moves ? o.moves(moves) : moves, null, o.trs ? o.trs(trs) : trs));
      // 8.9.114: a shelf from the owner's location Excel has its own CBM (3.73, 7.96 …); other shelves the App settings limit
      var lim = function (k) { var p = k.split("|"); return window.EZLocs && EZLocs.capOf ? EZLocs.capOf(p[0], p.slice(1).join("|")) : max; };
      // 8.9.212: EZ Management opened this warehouse for a short time (App settings, Shelf limit)
      var open = function (k) { return !!(window.EZWh && EZWh.capOpen && EZWh.capOpen(k.split("|")[0])); };
      return Object.keys(b1).filter(function (k) { return !open(k) && b1[k] > lim(k) + 1e-6 && b1[k] > (b0[k] || 0) + 1e-6; }).map(function (k) {
        var p = k.split("|"); return { wh: p[0], loc: p.slice(1).join("|"), before: b0[k] || 0, after: b1[k], max: lim(k) };
      });
    });
  }
  function whNm(id) { var w = (A.tcfg ? (A.tcfg().warehouses || []) : []).filter(function (x) { return x.id === id; })[0]; return w ? w.name : id; }
  /** who may let a shelf go over the limit in an emergency: EZ Management, managers and admins */
  function canOver() { return !!(A.canPeople && A.canPeople()) || !!(A.canApprove && A.canApprove()); }
  /**
   * Checks shelves (o.moves / o.trs edit the lists like verify) against the limit (owner: shelves only, not pallets).
   * Nothing over → resolves null. Over → a red sheet: approvers type a reason and resolve with the overCap record to save on the
   * note / move; anyone else is stopped (rejects with Error, .quiet when they just closed it) and may alert the managers.
   */
  function capGuard(o) {
    A = A || window.EZApp; o = o || {};
    var max = shelfMax(), n3 = function (x) { return (Math.round(x * 1000) / 1000).toFixed(3); };
    return capCheck(o).catch(function () { return []; }).then(function (sh) {
      if (!sh.length) return null;
      var lines = sh.map(function (x) { return "Shelf " + x.loc + " (" + whNm(x.wh) + "): " + n3(x.after) + " CBM of " + n3(x.max) + (x.before > 1e-6 ? " (now " + n3(x.before) + ")" : ""); });
      var same = sh.every(function (x) { return Math.abs(x.max - sh[0].max) < 1e-6; });
      max = same ? sh[0].max : max;
      var head = same ? "Over " + n3(max).replace(/\.?0+$/, "") + " CBM" : "Shelf too full";
      var ok = canOver();
      return new Promise(function (res, rej) {
        var done = false;
        A.sheet('<div class="cap-al"><div class="cap-ic">⚠</div><h2>' + head + '</h2><p class="sub">' + (same ? "This shelf may hold <b>" + n3(max) + " CBM at most</b>." : "Each shelf may hold only its own CBM.") + "</p>" +
          '<ul class="cap-list">' + lines.map(function (l) { return "<li>" + A.esc(l) + "</li>"; }).join("") + "</ul>" +
          (ok ? '<label class="field"><span>Emergency – why must it go over? (required)</span><input id="cap-why" placeholder="e.g. no free shelf today, moved tomorrow"></label>' +
            '<div class="btn-row"><button class="btn" data-close>Change it</button><button class="btn primary cap-okb" id="cap-ok">⚠ Approve – emergency</button></div>'
            : '<p class="cap-no">Put the goods on another shelf. Only a manager, admin or EZ Management can approve going over in an emergency.</p>' +
            '<div class="btn-row"><button class="btn" data-close>Change it</button><button class="btn primary" id="cap-ask">📣 Ask a manager</button></div>') + "</div>", function (box, close) {
          var scrim = box.parentNode;
          scrim.addEventListener("click", function (e) { if (!done && (e.target === scrim || e.target.closest("[data-close]"))) { done = true; var x = new Error(head + " – not saved."); x.quiet = true; rej(x); } });
          var go = box.querySelector("#cap-ok"), ask = box.querySelector("#cap-ask");
          if (go) go.onclick = function () {
            var why = box.querySelector("#cap-why").value.trim();
            if (!why) { box.querySelector("#cap-why").focus(); A.toast("Type why it must go over"); return; }
            done = true; close();
            var u = A.st.user || {}, rec = { by: u.name || u.email || "", byUid: u.uid || "", at: Date.now(), reason: why, max: max, items: lines };
            if (A.ping) A.ping(["_managers"], { title: "⚠ " + head + " approved" + (o.what ? " · " + o.what : ""), body: lines.join(" · ") + " – " + why + " (" + rec.by + ")", href: o.href || "#/wh", prio: "high" });
            res(rec);
          };
          if (ask) ask.onclick = function () {
            var u = A.st.user || {};
            if (A.ping) A.ping(["_managers"], { title: "⚠ " + (u.name || "Staff") + " needs approval: " + head.toLowerCase(), body: lines.join(" · ") + (o.what ? " · " + o.what : ""), href: o.href || "#/wh", prio: "high" });
            A.toast("📣 The managers are told. Change the shelf, or a manager saves it.", 6000);
          };
        });
      });
    });
  }

  function stockAt(wh) {
    A = A || window.EZApp;
    var q = A.S.db().collection("whmoves");
    // 8.9.9: moves between warehouses need every note of the customers involved, so read them all and keep this warehouse's goods
    return Promise.all([q.get(), fetchTrs()]).then(function (r) {
      var all = build(r[0].docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }), null, r[1]);
      return wh ? all.filter(function (b) { return b.wh === wh; }) : all;
    });
  }

  // ------------------------------------------------------------------ data for the pages

  function buckets() { return Array.isArray(I.moves) ? build(I.moves, null, allTrs()) : []; }
  function match(b) {
    if (I.wh !== "all" && b.wh !== I.wh) return false;
    if (I.cust !== "all" && b.cust !== I.cust) return false;
    if (I.q) { var s = norm([b.custName, b.desc, pkgName(b.pkg), b.loc].join(" ")); if (s.indexOf(norm(I.q)) < 0) return false; }
    return true;
  }
  function byCust(list) {
    var m = {};
    list.forEach(function (b) { (m[b.cust] = m[b.cust] || { cust: b.cust, name: b.custName, list: [] }).list.push(b); });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
  }
  function sortB(l) { return l.slice().sort(function (a, b) { return (a.desc || "").localeCompare(b.desc || "") || (a.exp || "9999").localeCompare(b.exp || "9999") || (a.loc || "").localeCompare(b.loc || ""); }); }
  /** 8.7.32: expiry chip – red expired, orange ≤ 30 days, amber ≤ 60 days, green later */
  var EXP_WARN = 60, EXP_SOON = 30;
  function expLevel(exp) { var d = daysTo(exp); return d === null ? "" : d < 0 ? "bad" : d <= EXP_SOON ? "soon" : d <= EXP_WARN ? "warn" : "ok"; }
  function expChip(exp) {
    var d = daysTo(exp); if (d === null) return "";
    A = A || window.EZApp;
    var t = d < 0 ? "Expired " + (-d) + (d === -1 ? " day" : " days") + " ago" : d === 0 ? "Expires today" : d + (d === 1 ? " day" : " days") + " left";
    return '<span class="exp-chip exp-' + expLevel(exp) + '">📅 ' + e(A.fmtDate(exp)) + " · " + t + "</span>";
  }
  /** goods in stock with an expiry date within `days` (default 60) or expired, soonest first */
  function expiring(days) {
    var lim = days === undefined ? EXP_WARN : days;
    return buckets().filter(function (b) { return b.exp && b.qty > 1e-9 && daysTo(b.exp) <= lim; })
      .sort(function (a, b) { return a.exp.localeCompare(b.exp) || (a.custName || "").localeCompare(b.custName || ""); });
  }

  function range() {
    var td = A.today(), a = I.anchor || td;
    if (I.per === "day") return { from: a, to: a, label: A.fmtDate(a), kind: "Daily" };
    if (I.per === "month") { var mk = a.slice(0, 7); return { from: mk + "-01", to: lastDay(mk), label: A.monthLabel(mk), kind: "Monthly" }; }
    if (I.per === "custom") { var f = I.from || td.slice(0, 7) + "-01", t = I.to || td; if (t < f) t = f; return { from: f, to: t, label: A.fmtDate(f) + " – " + A.fmtDate(t), kind: "Period" }; }
    var ws = weekStart(a), we = addDays(ws, 6);
    return { from: ws, to: we, label: "Week " + A.fmtDate(ws) + " – " + A.fmtDate(we), kind: "Weekly" };
  }
  function shift(n) {
    var a = I.anchor || A.today();
    if (I.per === "day") I.anchor = addDays(a, n);
    else if (I.per === "week") I.anchor = addDays(a, 7 * n);
    else if (I.per === "month") { var d = dms(a.slice(0, 7) + "-15"); d.setMonth(d.getMonth() + n); I.anchor = iso(d); }
  }
  function periodOf(b, r) {
    var p = { oq: 0, oc: 0, iq: 0, ic: 0, xq: 0, xc: 0 };
    p.mq = 0; p.mc = 0;
    b.ev.forEach(function (v) {
      var s = sgn(v);
      if (v.date < r.from) { p.oq += s * v.qty; p.oc += s * v.cbm; }
      else if (v.date <= r.to) { if (v.tr) { p.mq += s * v.qty; p.mc += s * v.cbm; } else if (v.type === "out") { p.xq += v.qty; p.xc += v.cbm; } else { p.iq += v.qty; p.ic += v.cbm; } }
    });
    p.cq = p.oq + p.iq - p.xq + p.mq; p.cc = p.oc + p.ic - p.xc + p.mc;
    return p;
  }
  function addP(t, p) { ["oq", "oc", "iq", "ic", "xq", "xc", "mq", "mc", "cq", "cc"].forEach(function (k) { t[k] = (t[k] || 0) + p[k]; }); return t; }
  function reportData() {
    var r = range(), list = buckets().filter(match), tot = {};
    var custs = byCust(list).map(function (c) {
      var t = {}, rows = sortB(c.list).map(function (b) { var p = periodOf(b, r); addP(t, p); return { b: b, p: p }; })
        .filter(function (x) { var p = x.p; return Math.abs(p.oq) > 1e-9 || p.iq || p.xq || Math.abs(p.mq) > 1e-9 || Math.abs(p.cq) > 1e-9; });
      addP(tot, t);
      return { cust: c.cust, name: c.name, rows: rows, t: t };
    }).filter(function (c) { return c.rows.length; });
    // day by day (all filtered stock together)
    var days = [], bal = { q: tot.oq || 0, c: tot.oc || 0 }, d = r.from, n = 0;
    var per = {};
    list.forEach(function (b) { b.ev.forEach(function (v) { if (v.date >= r.from && v.date <= r.to) { var x = per[v.date] || (per[v.date] = { iq: 0, ic: 0, xq: 0, xc: 0, mq: 0, mc: 0 }); if (v.tr) { x.mq += sgn(v) * v.qty; x.mc += sgn(v) * v.cbm; } else if (v.type === "out") { x.xq += v.qty; x.xc += v.cbm; } else { x.iq += v.qty; x.ic += v.cbm; } } }); });
    var stop = r.to < A.today() ? r.to : A.today(); // no future days
    while (d <= stop && n < 400) {
      var x = per[d] || { iq: 0, ic: 0, xq: 0, xc: 0, mq: 0, mc: 0 };
      bal.q += x.iq - x.xq + x.mq; bal.c += x.ic - x.xc + x.mc;
      days.push({ date: d, iq: x.iq, ic: x.ic, xq: x.xq, xc: x.xc, bq: bal.q, bc: bal.c });
      d = addDays(d, 1); n++;
    }
    return { range: r, custs: custs, tot: tot, days: days };
  }
  function filterLabel() {
    return [I.wh === "all" ? "All warehouses" : whName(I.wh), I.cust === "all" ? "All customers" : custName(I.cust), I.q ? "“" + I.q + "”" : ""].filter(Boolean).join(" · ");
  }
  function custName(id) {
    var c = (window.EZWh && window.EZWh.customers ? window.EZWh.customers() : []).filter(function (x) { return x.id === id; })[0];
    if (c) return c.name;
    var b = buckets().filter(function (x) { return x.cust === id; })[0];
    return b ? b.custName : "";
  }

  // ------------------------------------------------------------------ pages

  function filters() {
    var custs = byCust(buckets());
    return '<div class="grid3 wh-filters" style="margin-bottom:14px">' +
      '<select data-inv="wh" aria-label="Warehouse"><option value="all">All warehouses</option>' + whList().map(function (w) {
        return '<option value="' + e(w.id) + '"' + (I.wh === w.id ? " selected" : "") + ">" + e(w.name) + "</option>"; }).join("") + "</select>" +
      '<select data-inv="cust" aria-label="Customer"><option value="all">All customers</option>' + custs.map(function (c) {
        return '<option value="' + e(c.cust) + '"' + (I.cust === c.cust ? " selected" : "") + ">" + e(c.name) + "</option>"; }).join("") + "</select>" +
      '<input type="search" data-inv="q" placeholder="Search item, location, customer…" value="' + e(I.q) + '"></div>';
  }
  function tabs() {
    return '<div class="chips" style="margin-bottom:12px">' + [["stock", "📦 Stock on hand"]].concat(A.canMove && A.canMove() ? [["wh", "🏢 Warehouse report"]] : []).concat([["exp", "📅 Expiry" + (expiring(EXP_SOON).length ? " (" + expiring(EXP_SOON).length + ")" : "")], ["report", "📊 Report"], ["loc", "📍 Locations"]]).map(function (t) {
      return '<button class="chip' + (I.tab === t[0] ? " on" : "") + '" data-inva="tab" data-v="' + t[0] + '">' + t[1] + "</button>"; }).join("") + "</div>";
  }
  function bar(kind) {
    return '<div class="btn-row" style="margin:6px 0 14px"><button class="btn small primary" data-inva="pdf" data-k="' + kind + '">⬇ PDF</button>' +
      (A.canShare() ? '<button class="btn small wa" data-inva="pdf" data-k="' + kind + '" data-share="1">Share PDF</button>' : "") +
      '<button class="btn small" data-inva="xlsx" data-k="' + kind + '">⬇ Excel</button>' +
      (A.canShare() ? '<button class="btn small" data-inva="xlsx" data-k="' + kind + '" data-share="1">Share Excel</button>' : "") + "</div>";
  }

  function viewMain() {
    if (!canInv()) return '<div class="card empty"><b>Stock is not available for your account.</b></div>';
    if (!I.moves) return '<h1>Stock</h1><div class="card empty"><b>Loading the stock…</b></div>';
    if (I.moves.err) return '<h1>Stock</h1><div class="banner bad">' + e(I.moves.err) + "</div>";
    var h = '<div class="spread"><h1>Stock</h1><span class="sub" style="margin:0">All staff</span></div>' +
      (I.stale && Object.keys(I.stale).length ? '<div class="banner bad"><b>⚠ Stock NOT up to date.</b> Goods moves / stock counts could not be read (internet or server rules). The numbers below may be wrong – don\'t release goods by them. Check the internet and open the page again.</div>' : "") +
      // 8.9.97: stock, stock count and customer start CBM in one place (owner: "easy access")
      ((window.EZCount && EZCount.can()) || skuOk() || (A.isMainOwner && A.isMainOwner()) ? '<div class="sc-quick">' +
        (window.EZCount && EZCount.can() ? '<a class="sc-chip" href="#/count">📋 Stock count' + (EZCount.open() ? " <i>● " + EZCount.open() + " open</i>" : "") + "</a>" : "") +
        (skuOk() && A.hasWh() ? '<a class="sc-chip" href="#/wh/items">📋 Item master</a>' : "") + // 8.9.200
        (A.isMainOwner && A.isMainOwner() ? '<a class="sc-chip alt" href="#/cap">🏁 Customer start CBM</a>' : "") + "</div>" : "") +
      '<p class="sub">Remaining stock from every Goods IN / OUT note – all customers, one customer or one warehouse. Choose below, then PDF / Excel.</p>' + tabs() + filters();
    if (I.tab === "report") return h + viewReport();
    if (I.tab === "loc") return h + viewLocations();
    if (I.tab === "exp") return h + viewExpiry();
    if (I.tab === "wh" && A.canMove && A.canMove()) return h + viewWhRep();
    return h + viewStock();
  }

  /** 8.5: totals of the stock rows by customer and by warehouse. */
  function sums(list) {
    var c = {}, w = {};
    list.forEach(function (b) {
      var x = c[b.cust] || (c[b.cust] = { name: b.custName || "", items: 0, qty: 0, cbm: 0, whs: {} });
      x.items++; x.qty += b.qty; x.cbm += b.cbm; x.whs[b.wh] = 1;
      var y = w[b.wh] || (w[b.wh] = { name: whName(b.wh), items: 0, qty: 0, cbm: 0, custs: {} });
      y.items++; y.qty += b.qty; y.cbm += b.cbm; y.custs[b.cust] = 1;
    });
    var by = function (o) { return Object.keys(o).map(function (k) { return o[k]; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); }); };
    return { custs: by(c), whs: by(w) };
  }
  function stockRows() { return buckets().filter(function (b) { return match(b) && Math.abs(b.qty) > 1e-9; }); }
  function viewStock() {
    var list = stockRows(), cs = byCust(list), neg = list.filter(function (b) { return b.qty < 0; });
    var tq = A.sum(list, function (b) { return b.qty; }), tc = A.sum(list, function (b) { return b.cbm; });
    var h = '<div class="kpis">' + A.kpi("Customers", cs.length, "", "with stock") + A.kpi("Items", list.length, "", "item × location") +
      A.kpi("Pieces", q0(tq), "pcs", "in stock") + A.kpi("Volume", n3(tc), "CBM", "in stock") + "</div>" + bar("stock");
    if (neg.length) h += '<div class="banner warn" style="margin-bottom:12px">⚠ ' + neg.length + " item(s) show more OUT than IN – an IN note is missing or an OUT line was typed wrong. They are marked in red.</div>";
    if (!cs.length) return h + '<div class="card empty"><b>No stock</b>Goods IN notes add stock; OUT notes take it away.</div>';
    var sm = sums(list);
    if (sm.custs.length > 1) h += '<div class="section-title"><h2>By customer</h2></div><div class="card flush table-wrap"><table class="inv-t"><thead><tr><th>Customer</th><th class="r">Items</th><th class="r">Qty</th><th class="r">CBM</th><th>Warehouses</th></tr></thead><tbody>' +
      sm.custs.map(function (x) { return "<tr><td><b>" + e(x.name) + '</b></td><td class="r">' + x.items + '</td><td class="r">' + q0(x.qty) + '</td><td class="r"><b>' + n3(x.cbm) + "</b></td><td>" + e(Object.keys(x.whs).map(whName).join(", ")) + "</td></tr>"; }).join("") +
      '<tr class="tot"><td><b>Total</b></td><td class="r">' + list.length + '</td><td class="r"><b>' + q0(tq) + '</b></td><td class="r"><b>' + n3(tc) + "</b></td><td></td></tr></tbody></table></div>";
    if (sm.whs.length > 1 || I.wh === "all") h += '<div class="section-title"><h2>By warehouse</h2></div><div class="card flush table-wrap"><table class="inv-t"><thead><tr><th>Warehouse</th><th class="r">Customers</th><th class="r">Items</th><th class="r">Qty</th><th class="r">CBM</th></tr></thead><tbody>' +
      sm.whs.map(function (x) { return "<tr><td><b>" + e(x.name) + '</b></td><td class="r">' + Object.keys(x.custs).length + '</td><td class="r">' + x.items + '</td><td class="r">' + q0(x.qty) + '</td><td class="r"><b>' + n3(x.cbm) + "</b></td></tr>"; }).join("") +
      (sm.whs.length > 1 ? '<tr class="tot"><td><b>Total</b></td><td class="r">' + sm.custs.length + '</td><td class="r">' + list.length + '</td><td class="r"><b>' + q0(tq) + '</b></td><td class="r"><b>' + n3(tc) + "</b></td></tr>" : "") + "</tbody></table></div>";
    h += '<div class="section-title"><h2>Items</h2></div>';
    return h + cs.map(function (c) {
      var q = A.sum(c.list, function (b) { return b.qty; }), cb = A.sum(c.list, function (b) { return b.cbm; });
      return '<div class="section-title"><h2>' + e(c.name) + '</h2><span class="sub" style="margin:0">' + q0(q) + " pcs · " + n3(cb) + " CBM</span></div>" +
        '<div class="card flush table-wrap"><table class="inv-t"><thead><tr><th>Item</th><th>Package</th><th>Location</th>' + (I.wh === "all" ? "<th>Warehouse</th>" : "") +
        '<th class="r">Qty</th><th class="r">CBM</th>' + (c.list.some(function (b) { return b.exp; }) ? "<th>Expiry</th>" : "") + '<th>Since</th></tr></thead><tbody>' + sortB(c.list).map(function (b) {
          return '<tr data-href="#/inv/i/' + encodeURIComponent(b.key) + '" style="cursor:pointer"' + (b.qty < 0 ? ' class="neg"' : "") + "><td><b>" + e(b.desc) + "</b></td><td>" + e(pkgName(b.pkg)) + "</td><td>" +
            (b.loc ? '<span class="inv-loc">' + e(b.loc) + "</span>" : '<span class="sub" style="margin:0">—</span>') + "</td>" + (I.wh === "all" ? "<td>" + e(whName(b.wh)) + "</td>" : "") +
            '<td class="r"><b>' + e(fq(b.qty, b.per)) + '</b></td><td class="r">' + n3(b.cbm) + "</td>" + (c.list.some(function (x) { return x.exp; }) ? "<td>" + (b.exp ? expChip(b.exp) : "—") + "</td>" : "") + "<td>" + e(A.fmtDate(b.first)) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }).join("");
  }

  // ------------------------------------------------------------------ 8.9.11 warehouse report (each warehouse and overall)
  /** the last move that brought a batch to where it is now: "moved 10 Dec from A-01-01" */
  function lastMove(b) {
    for (var i = b.ev.length - 1; i >= 0; i--) if (b.ev[i].type === "mvin" && !b.ev[i].adj) return b.ev[i];
    return null;
  }
  function ageDays(ds) { if (!ds) return 0; var t = new Date(); t.setHours(12, 0, 0, 0); return Math.max(0, Math.round((t - dms(ds)) / 864e5)); }
  /** list of stock rows → {whs: [{id, name, qty, cbm, items, shelves, oldest, custs: [{cust, name, list, qty, cbm, shelves, first}], moves}], tot, custs} */
  function whRepData(list, cid) {
    var W2 = {}, since = addDays(A.today(), -30), trs = trList();
    list.forEach(function (b) {
      var w = W2[b.wh] || (W2[b.wh] = { id: b.wh, name: whName(b.wh), qty: 0, cbm: 0, items: 0, sh: {}, oldest: "", cs: {} });
      w.qty += b.qty; w.cbm += b.cbm; w.items++; if (b.loc) w.sh[b.loc] = 1;
      if (b.first && (!w.oldest || b.first < w.oldest)) w.oldest = b.first;
      var c = w.cs[b.cust] || (w.cs[b.cust] = { cust: b.cust, name: b.custName || custName(b.cust), list: [], qty: 0, cbm: 0, sh: {}, first: "" });
      c.list.push(b); c.qty += b.qty; c.cbm += b.cbm; if (b.loc) c.sh[b.loc] = 1;
      if (b.first && (!c.first || b.first < c.first)) c.first = b.first;
    });
    var whs = Object.keys(W2).map(function (k) {
      var w = W2[k];
      w.shelves = Object.keys(w.sh).length;
      w.custs = Object.keys(w.cs).map(function (x) { var c = w.cs[x]; c.shelves = Object.keys(c.sh).length; c.list = c.list.slice().sort(function (a, b) { return (a.loc || "~").localeCompare(b.loc || "~", undefined, { numeric: true }) || (a.desc || "").localeCompare(b.desc || ""); }); return c; })
        .sort(function (a, b) { return b.cbm - a.cbm; });
      w.moves = trs.filter(function (t) { return t.date >= since && (t.fromWh === w.id || t.toWh === w.id) && (cid ? t.customerId === cid : I.cust === "all" || t.customerId === I.cust); })
        .sort(function (a, b) { return (b.date + (b.time || "")).localeCompare(a.date + (a.time || "")); });
      return w;
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var tot = { qty: 0, cbm: 0, items: list.length, custs: {} };
    list.forEach(function (b) { tot.qty += b.qty; tot.cbm += b.cbm; tot.custs[b.cust] = 1; });
    // customer × warehouse CBM
    var cx = {};
    list.forEach(function (b) { var r = cx[b.cust] || (cx[b.cust] = { name: b.custName || custName(b.cust), by: {}, cbm: 0, qty: 0 }); r.by[b.wh] = (r.by[b.wh] || 0) + b.cbm; r.cbm += b.cbm; r.qty += b.qty; });
    return { whs: whs, tot: tot, matrix: Object.keys(cx).map(function (k) { return cx[k]; }).sort(function (a, b) { return b.cbm - a.cbm; }) };
  }
  function mvText(t) {
    var l = t.lines || [], q = 0;
    l.forEach(function (x) { q += units(x); });
    return (t.kind === "wh" ? (t.fromWhName || whName(t.fromWh)) + " → " + (t.toWhName || whName(t.toWh)) + (t.toLoc ? " · " + t.toLoc : "") : (t.fromWhName || whName(t.fromWh)) + ": " + l.map(function (x) { return x.fromLoc || "no shelf"; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(", ") + " → " + (t.toLoc || "")) +
      " · " + q0(q) + " · " + (t.customerName || "");
  }
  function viewWhRep() {
    var list = stockRows(), d = whRepData(list);
    var h = '<p class="sub" style="margin:0 0 10px">Remaining stock in each warehouse – who has goods, on which shelf, how much, since when, and moves in the last 30 days. Pick a warehouse above for its own report, or keep “All warehouses” for the overall report.</p>' + bar("wh");
    if (!d.whs.length) return h + '<div class="card empty"><b>No stock</b></div>';
    h += '<div class="whr-grid">' + d.whs.map(function (w) {
      return '<button class="whr-card' + (I.wh === w.id ? " on" : "") + '" data-inv-wh="' + e(w.id) + '"><span class="whr-name">🏢 ' + e(w.name) + '</span><span class="whr-big">' + n3(w.cbm) + "<small> CBM</small></span>" +
        '<span class="whr-sub">' + w.custs.length + (w.custs.length === 1 ? " customer" : " customers") + " · " + w.shelves + " shelves · " + q0(w.qty) + " pcs</span>" +
        '<span class="whr-bar"><i style="width:' + Math.max(3, Math.round(w.cbm / Math.max(d.tot.cbm, 1e-9) * 100)) + '%"></i></span><span class="whr-sub">Oldest goods ' + ageDays(w.oldest) + " days · " + w.moves.length + " moves (30 days)</span></button>";
    }).join("") + "</div>";
    if (d.whs.length > 1) {
      h += '<div class="section-title"><h2>Overall – customers in each warehouse (CBM)</h2></div><div class="card flush table-wrap"><table class="inv-t"><thead><tr><th>Customer</th>' + d.whs.map(function (w) { return '<th class="r">' + e(w.name) + "</th>"; }).join("") + '<th class="r">Total</th></tr></thead><tbody>' +
        d.matrix.map(function (r) { return "<tr><td><b>" + e(r.name) + "</b></td>" + d.whs.map(function (w) { return '<td class="r">' + (r.by[w.id] ? n3(r.by[w.id]) : "—") + "</td>"; }).join("") + '<td class="r"><b>' + n3(r.cbm) + "</b></td></tr>"; }).join("") +
        '<tr class="tot"><td><b>Total</b></td>' + d.whs.map(function (w) { return '<td class="r"><b>' + n3(w.cbm) + "</b></td>"; }).join("") + '<td class="r"><b>' + n3(d.tot.cbm) + "</b></td></tr></tbody></table></div>";
    }
    h += d.whs.map(function (w) {
      return '<div class="section-title"><h2>🏢 ' + e(w.name) + '</h2><span class="sub" style="margin:0">' + q0(w.qty) + " pcs · " + n3(w.cbm) + " CBM</span></div>" +
        w.custs.map(function (c) {
          return '<div class="card flush whr-cust"><div class="whr-ch"><b>' + e(c.name) + "</b><span>" + c.shelves + " shelves · " + q0(c.qty) + " pcs · <b>" + n3(c.cbm) + " CBM</b></span></div>" +
            '<div class="table-wrap"><table class="inv-t"><thead><tr><th>Shelf</th><th>Item</th><th class="r">Qty</th><th class="r">CBM</th><th>Since</th><th>Last move</th></tr></thead><tbody>' +
            c.list.map(function (b) {
              var lm = lastMove(b);
              return '<tr data-href="#/inv/i/' + encodeURIComponent(b.key) + '" style="cursor:pointer"' + (b.qty < 0 ? ' class="neg"' : "") + "><td>" + (b.loc ? '<span class="inv-loc">' + e(b.loc) + "</span>" : "—") + "</td><td><b>" + e(b.desc) + "</b><br><small>" + e(pkgName(b.pkg)) +
                ((b.pids || []).length ? " · 🏷️ " + e(b.pids.join(", ")) : "") + "</small>" + (b.exp ? " " + expChip(b.exp) : "") + '</td><td class="r"><b>' + e(fq(b.qty, b.per)) + '</b></td><td class="r">' + n3(b.cbm) + "</td><td>" + e(A.fmtDate(b.first)) +
                "<br><small>" + ageDays(b.first) + " days</small></td><td>" + (lm ? "⇄ " + e(A.fmtDate(lm.date)) + "<br><small>from " + e(lm.from || "") + "</small>" : "—") + "</td></tr>";
            }).join("") + "</tbody></table></div></div>";
        }).join("") +
        (w.moves.length ? '<div class="card stack"><b>⇄ Moves in the last 30 days</b>' + w.moves.slice(0, 12).map(function (t) { return '<a class="wh-moved" href="#/mv/t/' + e(t.id) + '">' + e(mvText(t)) + "<small>" + e(t.no || "") + " · " + e(A.fmtDate(t.date)) + " " + e(t.time || "") + "</small></a>"; }).join("") + "</div>" : "");
    }).join("");
    return h;
  }

  /** 8.7.32: goods with an expiry date – expired, within 30 days, within 60 days, later (FEFO: the earliest goes out first) */
  function viewExpiry() {
    var all = buckets().filter(function (b) { return match(b) && b.exp && b.qty > 1e-9; }).sort(function (a, b) { return a.exp.localeCompare(b.exp); });
    var grp = { bad: [], soon: [], warn: [], ok: [] };
    all.forEach(function (b) { grp[expLevel(b.exp)].push(b); });
    var h = '<div class="kpis">' + A.kpi("Expired", grp.bad.length, "", "still in stock") + A.kpi("≤ 30 days", grp.soon.length, "", "send out first") +
      A.kpi("≤ 60 days", grp.warn.length, "", "watch") + A.kpi("With expiry", all.length, "", "items in stock") + "</div>" +
      '<p class="sub">FEFO – first expired, first out: Goods OUT “Pick from stock” lists the earliest expiry first. Expiry dates are typed on each Goods IN line.</p>';
    if (!all.length) return h + '<div class="card empty"><b>No goods with an expiry date in stock</b>Type the expiry date on the Goods IN lines (📅 Expiry date).</div>';
    var sec = function (title, list) {
      if (!list.length) return "";
      return '<div class="section-title"><h2>' + title + '</h2><span class="sub" style="margin:0">' + list.length + '</span></div><div class="card flush table-wrap"><table class="inv-t"><thead><tr><th>Expiry</th><th>Customer</th><th>Item</th><th>Location</th><th>Received</th><th>Production</th>' +
        (I.wh === "all" ? "<th>Warehouse</th>" : "") + '<th class="r">Qty</th><th class="r">CBM</th></tr></thead><tbody>' + list.map(function (b) {
          return '<tr data-href="#/inv/i/' + encodeURIComponent(b.key) + '" style="cursor:pointer"><td>' + expChip(b.exp) + "</td><td>" + e(b.custName) + "</td><td><b>" + e(b.desc) + '</b> <span class="sub" style="display:inline;margin:0">' + e(pkgName(b.pkg)) + "</span></td><td>" +
            (b.loc ? '<span class="inv-loc">' + e(b.loc) + "</span>" : "—") + "</td><td>" + e(A.fmtDate(b.first)) + "</td><td>" + (b.mfg ? e(A.fmtDate(b.mfg)) : "—") + "</td>" + (I.wh === "all" ? "<td>" + e(whName(b.wh)) + "</td>" : "") + '<td class="r"><b>' + e(fq(b.qty, b.per)) + '</b></td><td class="r">' + n3(b.cbm) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    };
    return h + sec("⛔ Expired – still in stock", grp.bad) + sec("🟠 Expires within 30 days", grp.soon) + sec("🟡 Expires within 60 days", grp.warn) + sec("🟢 Later", grp.ok);
  }

  function viewReport() {
    var d = reportData(), r = d.range, t = d.tot;
    var h = '<div class="chips" style="margin-bottom:10px">' + [["day", "Daily"], ["week", "Weekly"], ["month", "Monthly"], ["custom", "Choose dates"]].map(function (p) {
      return '<button class="chip' + (I.per === p[0] ? " on" : "") + '" data-inva="per" data-v="' + p[0] + '">' + p[1] + "</button>"; }).join("") + "</div>";
    h += I.per === "custom"
      ? '<div class="grid2" style="margin-bottom:12px"><div class="field"><label>From</label><input type="date" data-inv="from" value="' + e(r.from) + '"></div><div class="field"><label>To</label><input type="date" data-inv="to" value="' + e(r.to) + '"></div></div>'
      : '<div class="spread card" style="margin-bottom:12px;padding:10px 14px"><button class="btn small" data-inva="prev" aria-label="Earlier">‹</button><b>' + e(r.label) + '</b><button class="btn small" data-inva="next" aria-label="Later">›</button></div>';
    var tint = function (html, type) { return html.replace('class="kpi', 'class="kpi kpi-' + type); };
    h += '<div class="kpis">' + A.kpi("Opening", n3(t.oc || 0), "CBM", q0(t.oq || 0) + " pcs") + tint(A.kpi("IN", n3(t.ic || 0), "CBM", q0(t.iq || 0) + " pcs"), "in") +
      tint(A.kpi("OUT", n3(t.xc || 0), "CBM", q0(t.xq || 0) + " pcs"), "out") + A.kpi("Closing", n3(t.cc || 0), "CBM", q0(t.cq || 0) + " pcs") + "</div>" + bar("report");
    if (!d.custs.length) return h + '<div class="card empty"><b>No stock or movements in this period</b></div>';
    h += '<div class="section-title"><h2>By customer</h2></div><div class="card flush table-wrap"><table class="inv-t"><thead><tr><th>Customer</th><th class="r">Opening pcs</th><th class="r">Opening CBM</th>' +
      '<th class="r">IN pcs</th><th class="r">IN CBM</th><th class="r">OUT pcs</th><th class="r">OUT CBM</th><th class="r">Closing pcs</th><th class="r">Closing CBM</th></tr></thead><tbody>' +
      d.custs.map(function (c) { return row5(c.name, c.t, true); }).join("") + (d.custs.length > 1 ? row5("Total", t, true, "tot") : "") + "</tbody></table></div>";
    h += '<div class="section-title"><h2>By item</h2></div>' + d.custs.map(function (c) {
      return '<div class="eyebrow" style="margin:10px 0 6px">' + e(c.name) + '</div><div class="card flush table-wrap"><table class="inv-t"><thead><tr><th>Item</th><th>Location</th>' +
        '<th class="r">Opening</th><th class="r">IN</th><th class="r">OUT</th><th class="r">Closing</th><th class="r">Closing CBM</th></tr></thead><tbody>' + c.rows.map(function (x) {
          var p = x.p;
          return '<tr data-href="#/inv/i/' + encodeURIComponent(x.b.key) + '" style="cursor:pointer"><td>' + e(x.b.desc) + ' <span class="sub" style="display:inline;margin:0">' + e(pkgName(x.b.pkg)) + "</span></td><td>" + e(x.b.loc || "—") +
            '</td><td class="r">' + e(fq(p.oq, x.b.per)) + '</td><td class="r in">' + (p.iq ? e(fq(p.iq, x.b.per)) : "—") + '</td><td class="r out">' + (p.xq ? e(fq(p.xq, x.b.per)) : "—") + '</td><td class="r"><b>' + e(fq(p.cq, x.b.per)) + '</b></td><td class="r">' + n3(p.cc) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }).join("");
    if (d.days.length > 1) {
      h += '<div class="section-title"><h2>Day by day</h2></div><div class="card flush table-wrap"><table class="inv-t"><thead><tr><th>Date</th><th class="r">IN pcs</th><th class="r">IN CBM</th>' +
        '<th class="r">OUT pcs</th><th class="r">OUT CBM</th><th class="r">Balance pcs</th><th class="r">Balance CBM</th></tr></thead><tbody>' + d.days.map(function (x) {
          return "<tr><td>" + e(A.fmtDate(x.date)) + '</td><td class="r in">' + (x.iq ? q0(x.iq) : "—") + '</td><td class="r in">' + (x.iq ? n3(x.ic) : "—") + '</td><td class="r out">' + (x.xq ? q0(x.xq) : "—") +
            '</td><td class="r out">' + (x.xq ? n3(x.xc) : "—") + '</td><td class="r"><b>' + q0(x.bq) + '</b></td><td class="r">' + n3(x.bc) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    return h;
  }
  function row5(name, t, bold, cls) {
    return "<tr" + (cls ? ' class="' + cls + '"' : "") + "><td>" + (bold ? "<b>" + e(name) + "</b>" : e(name)) + '</td><td class="r">' + q0(t.oq || 0) + '</td><td class="r">' + n3(t.oc || 0) +
      '</td><td class="r in">' + q0(t.iq || 0) + '</td><td class="r in">' + n3(t.ic || 0) + '</td><td class="r out">' + q0(t.xq || 0) + '</td><td class="r out">' + n3(t.xc || 0) +
      '</td><td class="r"><b>' + q0(t.cq || 0) + '</b></td><td class="r"><b>' + n3(t.cc || 0) + "</b></td></tr>";
  }

  function viewLocations() {
    var list = stockRows().filter(function (b) { return b.qty > 0; }), by = {};
    list.forEach(function (b) { var k = b.wh + "|" + (b.loc || ""); (by[k] = by[k] || { wh: b.wh, loc: b.loc, list: [] }).list.push(b); });
    var locs = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return whName(a.wh).localeCompare(whName(b.wh)) || (a.loc ? 0 : 1) - (b.loc ? 0 : 1) || (a.loc || "").localeCompare(b.loc || "", undefined, { numeric: true }); });
    var h = '<div class="kpis">' + A.kpi("Locations used", locs.filter(function (l) { return l.loc; }).length, "", "with stock") +
      A.kpi("No location", A.sum(list.filter(function (b) { return !b.loc; }), function (b) { return b.qty; }), "pcs", "give them a location on the IN note") + "</div>" + bar("loc");
    if (!locs.length) return h + '<div class="card empty"><b>No stock</b></div>';
    return h + '<div class="inv-locs">' + locs.map(function (l) {
      return '<div class="card stack inv-locc"><div class="spread"><b>' + (l.loc ? '<span class="inv-loc">' + e(l.loc) + "</span>" : "No location") + '</b><span class="sub" style="margin:0">' + e(whName(l.wh)) + "</span></div>" +
        l.list.map(function (b) { return '<a class="inv-li" href="#/inv/i/' + encodeURIComponent(b.key) + '"><span>' + e(b.custName) + " · " + e(b.desc) + '</span><b>' + e(fq(b.qty, b.per)) + " " + e(pkgName(b.pkg)) + "</b></a>"; }).join("") + "</div>";
    }).join("") + "</div>";
  }

  function viewItem(key) {
    if (!canInv()) return '<div class="card empty"><b>Stock is for EZ Management, the CEO and people EZ Management ticks.</b></div>';
    if (!I.moves) return '<div class="card empty"><b>Loading…</b></div>';
    var b = buckets().filter(function (x) { return x.key === key; })[0];
    if (!b) return back("#/inv", "Stock") + '<div class="card empty"><b>Item not found</b></div>';
    var bq = 0, bc = 0, rows = b.ev.map(function (v) {
      var s = sgn(v); bq += s * v.qty; bc += s * v.cbm;
      return '<tr data-href="' + (v.adj ? "#/count/c/" : v.tr ? "#/mv/t/" : "#/wh/m/") + e(v.id) + '" style="cursor:pointer"><td>' + e(A.fmtDate(v.date)) + "</td><td>" + e(v.no) + "</td><td>" + (v.adj ? '<span class="status mvx-tag">📋 Stock count ' + (s < 0 ? "−" : "+") + "</span>" : v.tr ? '<span class="status mvx-tag">⇄ ' + (s < 0 ? "Moved to " + e(v.to) : "Moved from " + e(v.from)) + "</span>" : v.type === "out" ? '<span class="status mv-chip out">▲ OUT</span>' : '<span class="status mv-chip in">▼ IN</span>') +
        '</td><td class="r in">' + (s > 0 ? e(fq(v.qty, b.per)) : "") + '</td><td class="r out">' + (s < 0 ? e(fq(v.qty, b.per)) : "") + '</td><td class="r"><b>' + e(fq(bq, b.per)) + '</b></td><td class="r">' + n3(bc) + "</td></tr>";
    });
    return back("#/inv", "Stock") + "<h1>" + e(b.desc) + '</h1><p class="sub">' + e(b.custName) + " · " + e(whName(b.wh)) + " · " + (b.loc ? "Location " + e(b.loc) : "No location") + " · " + e(pkgName(b.pkg)) + "</p>" +
      '<div class="kpis">' + A.kpi("In stock", e(fq(b.qty, b.per)), "", e(pkgName(b.pkg)) + (b.per > 1 ? " of " + b.per + " pcs" : "") + " · " + n3(b.cbm) + " CBM") + A.kpi("Received", e(fq(b.inQ, b.per)), "", "since " + A.fmtDate(b.first)) + A.kpi("Delivered", e(fq(b.outQ, b.per)), "", b.last ? "last move " + A.fmtDate(b.last) : "") +
      (b.mfg ? A.kpi("Production date", e(A.fmtDate(b.mfg)), "", "printed on the goods") : "") + (b.exp ? A.kpi("Expiry", e(A.fmtDate(b.exp)), "", daysTo(b.exp) < 0 ? "expired" : daysTo(b.exp) + " days left") : "") + (b.l ? A.kpi("Size", e(q0(b.l) + "×" + q0(b.w) + "×" + q0(b.h)), "cm", "per piece") : "") + "</div>" +
      '<div class="section-title"><h2>Movements</h2></div><div class="card flush table-wrap"><table class="inv-t"><thead><tr><th>Date</th><th>Note</th><th></th><th class="r">IN</th><th class="r">OUT</th><th class="r">Balance</th><th class="r">CBM</th></tr></thead><tbody>' +
      rows.join("") + "</tbody></table></div>";
  }

  // ------------------------------------------------------------------ PDF / Excel

  function fileBase(kind) {
    var r = range();
    if (kind === "wh") return (I.wh === "all" ? "Warehouse report – all warehouses " : "Warehouse report – " + whName(I.wh) + " ") + A.today();
    return kind === "report" ? "Stock report " + r.from + " to " + r.to : kind === "loc" ? "Stock by location " + A.today() : "Stock on hand " + A.today();
  }
  /** 8.9.120 (owner): stock report options – volume CBM / SQM / both / none, and Item code (SKU) / Pallet ID columns; remembered on the phone */
  var OPT_KEY = "ezstaff-stkopt";
  // 8.9.211: goods notes use the same sheet with their own remembered choice and two more ticks (location, photos)
  function optGet(note) { var x = {}; try { x = JSON.parse(localStorage.getItem(note ? "ezstaff-noteopt" : OPT_KEY) || "{}") || {}; } catch (e) {} return { vol: x.vol || "cbm", sku: x.sku !== false, pid: x.pid !== false, loc: x.loc !== false, photos: x.photos !== false }; }
  function skuOk() { return !!(window.EZWh && EZWh.itemsOn && EZWh.itemsOn()); }
  function repOpts(title, cb, note) {
    A = A || window.EZApp;
    var o = optGet(note), sel = { cbm: o.vol === "cbm" || o.vol === "both", sqm: o.vol === "sqm" || o.vol === "both" };
    function chip(k, t) { return '<button type="button" class="chip' + (sel[k] ? " on" : "") + '" data-so="v" data-v="' + k + '">' + (sel[k] ? "✓ " : "") + t + "</button>"; }
    function volChips() { return chip("cbm", "📦 CBM") + chip("sqm", "⬛ SQM"); }
    A.sheet('<h2>' + A.esc(title) + '</h2><p class="sub">Choose what the report shows – tick as many as you want.</p>' + (note ? '<p class="sub">Damage and its photos are always shown.</p>' : "") +
      '<button type="button" class="btn small" data-so="all" style="margin-bottom:10px">☑ Select all</button>' +
      '<div class="field"><label>Volume (qty is always shown)</label><div class="chips" data-so="vol" style="flex-wrap:wrap">' + volChips() + "</div></div>" +
      '<div class="field" style="margin-bottom:8px"><label>Columns</label></div><div class="stack" style="gap:12px;margin-bottom:16px">' +
      (skuOk() ? '<label class="check"><input type="checkbox" data-so="sku"' + (o.sku ? " checked" : "") + "> Item code (SKU)</label>" : "") +
      (note ? '<label class="check"><input type="checkbox" data-so="loc"' + (o.loc ? " checked" : "") + "> Location (shelf)</label>" : "") +
      '<label class="check"><input type="checkbox" data-so="pid"' + (o.pid ? " checked" : "") + "> Pallet ID</label>" +
      (note ? '<label class="check"><input type="checkbox" data-so="photos"' + (o.photos ? " checked" : "") + "> Photos</label>" : "") + "</div>" +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" data-so="go">Make report</button></div>',
      function (sh, close) {
        sh.addEventListener("click", function (ev) {
          var c = ev.target.closest('[data-so="v"]');
          if (c) { var k = c.getAttribute("data-v"); sel[k] = !sel[k]; sh.querySelector('[data-so="vol"]').innerHTML = volChips(); return; }
          if (ev.target.closest('[data-so="all"]')) {
            sel.cbm = sel.sqm = true; sh.querySelector('[data-so="vol"]').innerHTML = volChips();
            sh.querySelectorAll("input[type=checkbox][data-so]").forEach(function (x) { x.checked = true; }); return;
          }
          if (!ev.target.closest('[data-so="go"]')) return;
          var sk = sh.querySelector('[data-so="sku"]'), pd = sh.querySelector('[data-so="pid"]');
          o.vol = sel.cbm && sel.sqm ? "both" : sel.cbm ? "cbm" : sel.sqm ? "sqm" : "none";
          o.sku = sk ? sk.checked : o.sku; o.pid = pd ? pd.checked : false;
          if (note) { o.loc = sh.querySelector('[data-so="loc"]').checked; o.photos = sh.querySelector('[data-so="photos"]').checked; }
          try { localStorage.setItem(note ? "ezstaff-noteopt" : OPT_KEY, JSON.stringify(o)); } catch (e) {}
          close();
          cb({ vol: o.vol, codes: { sku: skuOk() && o.sku, pid: o.pid }, loc: o.loc, photos: o.photos });
        });
      });
  }
  /** Excel helpers for the chosen options */
  function sqmB(b) { return Number(b.l) > 0 && Number(b.w) > 0 ? Math.round(Number(b.l) * Number(b.w) / 1e4 * (Number(b.qty) || 0) * 100) / 100 : ""; }
  function volCols(op) { var v = (op && op.vol) || "cbm"; return { cbm: v === "cbm" || v === "both", sqm: v === "sqm" || v === "both" }; }
  /** drops the columns the options leave out (header names "Item code", "Pallet IDs", "CBM", "SQM" …) */
  function pickCols(rows, op) {
    if (!op) return rows;
    var vc = volCols(op), c = op.codes || {}, h = rows[0], keep = h.map(function (n) {
      if (n === "Item code") return !!c.sku;
      if (n === "Pallet IDs") return !!c.pid;
      if (/CBM/.test(n)) return vc.cbm;
      if (/SQM/.test(n)) return vc.sqm;
      return true;
    });
    return rows.map(function (r) { return r.filter(function (x, i) { return keep[i]; }); });
  }
  /** 8.9.133: the warehouse customer record (name, contact, phone, email, crNo, address) for the report's customer details */
  function custDoc(id) { var c = (window.EZWh && window.EZWh.customers ? window.EZWh.customers() : []).filter(function (x) { return x.id === id; })[0]; return c || null; }
  function pdf(kind, share, op) {
    try {
      var o = { by: user().name || "", filter: filterLabel(), today: A.today(), pkgName: pkgName, whName: whName, fq: fq, vol: op && op.vol, codes: op && op.codes, custInfo: custDoc }, doc;
      var rws = stockRows(), cids = {}; rws.forEach(function (b) { cids[b.cust] = 1; });
      if (Object.keys(cids).length === 1) o.customer = custDoc(Object.keys(cids)[0]) || { name: rws[0].custName };
      if (kind === "report") doc = A.P.buildStockReport(reportData(), A.C, o);
      else if (kind === "wh") { o.title = I.wh === "all" ? "WAREHOUSE REPORT – ALL" : "WAREHOUSE REPORT"; o.mvText = mvText; o.lastMove = lastMove; o.ageDays = ageDays; doc = A.P.buildWhStock(whRepData(stockRows()), A.C, o); }
      else {
        var list = stockRows();
        if (kind === "loc") list = list.slice().sort(function (a, b) { return whName(a.wh).localeCompare(whName(b.wh)) || (a.loc || "~").localeCompare(b.loc || "~", undefined, { numeric: true }); });
        doc = A.P.buildStock({ custs: byCust(list).map(function (c) { return { cust: c.cust, name: c.name, list: kind === "loc" ? c.list : sortB(c.list) }; }), byLoc: kind === "loc", list: list, sums: sums(list) }, A.C, o);
      }
      var blob = doc.output("blob"), fn = fileBase(kind) + ".pdf";
      if (share) A.shareFile(blob, fn, fileBase(kind)); else A.saveFile(blob, fn);
    } catch (x) { A.toast("Couldn't make the PDF: " + x.message); }
  }
  function xlsx(kind, share, op) {
    if (!window.EZBackup) return;
    var sheets = [];
    var rowsNow = stockRows(), sm = sums(rowsNow);
    var stock = [["Customer", "Warehouse", "Item code", "Item", "Package", "Location", "Pallet IDs", "Qty", "CBM", "SQM", "Production date", "Expiry date", "Days left", "First IN", "Last move"]].concat(sortB(rowsNow).sort(function (a, b) { return (a.custName || "").localeCompare(b.custName || ""); }).map(function (b) {
      return [b.custName, whName(b.wh), b.sku || "", b.desc, pkgName(b.pkg) + (b.per > 1 ? " (" + b.per + " pcs)" : ""), b.loc, (b.pids || []).join(", "), fq(b.qty, b.per), Math.round(b.cbm * 1000) / 1000, sqmB(b), b.mfg || "", b.exp || "", b.exp ? daysTo(b.exp) : "", b.first, b.last];
    }));
    var byC = [["Customer", "Items", "Qty", "CBM", "Warehouses"]].concat(sm.custs.map(function (x) { return [x.name, x.items, r3(x.qty), r3(x.cbm), Object.keys(x.whs).map(whName).join(", ")]; }));
    var byW = [["Warehouse", "Customers", "Items", "Qty", "CBM"]].concat(sm.whs.map(function (x) { return [x.name, Object.keys(x.custs).length, x.items, r3(x.qty), r3(x.cbm)]; }));
    if (kind === "wh") {
      var wd = whRepData(rowsNow);
      var sumW = [["Warehouse", "Customers", "Shelves used", "Items", "Qty", "CBM", "Oldest goods (date)", "Oldest (days)", "Moves (30 days)"]].concat(wd.whs.map(function (w) { return [w.name, w.custs.length, w.shelves, w.items, r3(w.qty), r3(w.cbm), w.oldest, ageDays(w.oldest), w.moves.length]; }))
        .concat([["Total", Object.keys(wd.tot.custs).length, "", wd.tot.items, r3(wd.tot.qty), r3(wd.tot.cbm), "", "", ""]]);
      var mx = [["Customer"].concat(wd.whs.map(function (w) { return w.name + " CBM"; })).concat(["Total CBM", "Total qty"])].concat(wd.matrix.map(function (r) { return [r.name].concat(wd.whs.map(function (w) { return r3(r.by[w.id] || 0); })).concat([r3(r.cbm), r3(r.qty)]); }));
      var det = [["Warehouse", "Customer", "Shelf", "Item code", "Item", "Package", "Pallet IDs", "Qty", "CBM", "SQM", "Received", "Days in store", "Expiry", "Last move", "Moved from"]];
      wd.whs.forEach(function (w) { w.custs.forEach(function (c) { c.list.forEach(function (b) { var lm = lastMove(b); det.push([w.name, c.name, b.loc || "", b.sku || "", b.desc, pkgName(b.pkg), (b.pids || []).join(", "), fq(b.qty, b.per), r3(b.cbm), sqmB(b), b.first, ageDays(b.first), b.exp || "", lm ? lm.date : "", lm ? lm.from || "" : ""]); }); }); });
      var mvs = [["Date", "Time", "No", "Customer", "From warehouse", "To warehouse", "Item", "From shelf", "To shelf", "Qty", "CBM", "By"]], seen = {};
      wd.whs.forEach(function (w) { w.moves.forEach(function (t) { if (seen[t.id]) return; seen[t.id] = 1; (t.lines || []).forEach(function (l) { mvs.push([t.date, t.time || "", t.no || "", t.customerName || "", t.fromWhName || whName(t.fromWh), t.toWhName || whName(t.toWh), l.desc || "", l.fromLoc || "", l.toLoc || "", fq(units(l), l.per), r3(l.cbm), t.createdByName || ""]); }); }); });
      sheets = [{ name: "Summary", rows: pickCols(sumW, op) }].concat(volCols(op).cbm ? [{ name: "Customers x warehouse", rows: mx }] : []).concat([{ name: "Details", rows: pickCols(det, op) }, { name: "Moves 30 days", rows: pickCols(mvs, op) }]);
    } else if (kind === "report") {
      var d = reportData(), sum = [["Customer", "Opening pcs", "Opening CBM", "IN pcs", "IN CBM", "OUT pcs", "OUT CBM", "Closing pcs", "Closing CBM"]], items = [["Customer", "Item", "Package", "Location", "Warehouse", "Opening", "IN", "OUT", "Closing", "Closing CBM"]];
      d.custs.forEach(function (c) {
        var t = c.t; sum.push([c.name, t.oq, r3(t.oc), t.iq, r3(t.ic), t.xq, r3(t.xc), t.cq, r3(t.cc)]);
        c.rows.forEach(function (x) { var p = x.p, f = function (v) { return fq(v, x.b.per); }; items.push([c.name, x.b.desc, pkgName(x.b.pkg), x.b.loc, whName(x.b.wh), f(p.oq), f(p.iq), f(p.xq), f(p.cq), r3(p.cc)]); });
      });
      var days = [["Date", "IN pcs", "IN CBM", "OUT pcs", "OUT CBM", "Balance pcs", "Balance CBM"]].concat(d.days.map(function (x) { return [x.date, x.iq, r3(x.ic), x.xq, r3(x.xc), x.bq, r3(x.bc)]; }));
      sheets = [{ name: "Summary", rows: sum }, { name: "By item", rows: items }, { name: "Day by day", rows: days }, { name: "Stock now", rows: pickCols(stock, { vol: "cbm", codes: { sku: skuOk(), pid: true } }) }];
    } else sheets = [{ name: "Stock on hand", rows: pickCols(stock, op) }, { name: "By customer", rows: pickCols(byC, op) }, { name: "By warehouse", rows: pickCols(byW, op) }];
    var xb = window.EZBackup.xlsx(sheets);
    if (share) A.shareFile(xb, fileBase(kind) + ".xlsx", fileBase(kind)); else A.saveFile(xb, fileBase(kind) + ".xlsx");
  }
  function r3(x) { return Math.round((Number(x) || 0) * 1000) / 1000; }

  // ------------------------------------------------------------------ events

  document.addEventListener("click", function (ev) {
    if (ev.target.closest && ev.target.closest("[data-inv-exp]")) { I.tab = "exp"; return; }
    var wt = ev.target.closest && ev.target.closest("[data-inv-wh]");
    if (wt && A) { var wv = wt.getAttribute("data-inv-wh"); I.wh = I.wh === wv ? "all" : wv; A.route(); return; }
    var t = ev.target.closest && ev.target.closest("[data-inva]");
    if (!t || !A) return;
    var a = t.getAttribute("data-inva");
    if (a === "tab") I.tab = t.getAttribute("data-v");
    else if (a === "per") { I.per = t.getAttribute("data-v"); if (I.per !== "custom") I.anchor = I.anchor || A.today(); }
    else if (a === "prev") shift(-1);
    else if (a === "next") shift(1);
    else if (a === "pdf" || a === "xlsx") {
      var kk = t.getAttribute("data-k"), sh2 = !!t.getAttribute("data-share"), fn2 = a === "pdf" ? pdf : xlsx;
      if (kk === "report") { fn2(kk, sh2); return; }
      repOpts(a === "pdf" ? "Stock report PDF" : "Stock report Excel", function (op) { fn2(kk, sh2, op); });
      return;
    }
    A.route();
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target, k = t.getAttribute && t.getAttribute("data-inv");
    if (!k || !A || k === "q") return;
    I[k] = t.value;
    A.route();
  });
  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (!A || !t.getAttribute || t.getAttribute("data-inv") !== "q") return;
    I.q = t.value; clearTimeout(I.qt);
    I.qt = setTimeout(function () { A.route(); var s = document.querySelector('[data-inv="q"]'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }, 350);
  });

  window.EZInv = { repOpts: repOpts, pickCols: pickCols, sqmB: sqmB, shelfMax: shelfMax, capCheck: capCheck, capGuard: capGuard, lastMove: lastMove, ageDays: ageDays, mvText: function (t) { A = A || window.EZApp; return mvText(t); }, whRepData: function (l, cid) { A = A || window.EZApp; return whRepData(l, cid); }, verify: verify, problemText: problemText, trsFor: trsFor, follow: follow, sgn: sgn, live: function () { return buckets(); }, notes: function () { return Array.isArray(I.moves) ? I.moves : null; }, stockFor: stockFor, stockCust: stockCust, skuBase: skuBase, stockAt: stockAt, itemKey: itemKey, keyOf: keyOf, baseOf: baseOf, expOk: expOk, daysTo: daysTo, expChip: expChip, expiring: expiring, locOf: locOf, units: units, parts: parts, palletLoc: palletLoc, pidList: pidList, fq: fq, canInv: function () { return canInv(); }, build: function (m, x, t) { A = A || window.EZApp; return build(m, x, t); }, fetchTrs: fetchTrs, trsAll: function () { return allTrs(); }, trsReady: function () { return Array.isArray(I.trs) && Array.isArray(I.adj); }, sortB: function (l) { return sortB(l); }, pkgName: function (k) { A = A || window.EZApp; return pkgName(k); },
    locations: function (wh) { var m = {}; buckets().forEach(function (b) { if (b.loc && (!wh || b.wh === wh)) m[b.loc] = true; }); return Object.keys(m).sort(); } };

  /** 8.9.2 (owner): phone pop-ups to the managers when customer goods are 30 / 7 days from expiry and when they expire.
      Run from a manager's / admin's app; each batch + expiry + level is kept in stockalerts/{id}, so nobody gets it twice. */
  function remindStock() {
    var u = user();
    if (I.reminding || !Array.isArray(I.moves) || !(u.role === "manager" || u.role === "admin")) return;
    I.reminding = true;
    var due = {};
    buckets().forEach(function (b) {
      if (!b.exp || !(b.qty > 1e-9)) return;
      var d = daysTo(b.exp), lv = d < 0 ? "exp" : d <= 7 ? "7" : d <= 30 ? "30" : "";
      if (!lv) return;
      var tag = b.cust + "|" + b.wh + "|" + b.base + "|" + b.loc + "|" + b.exp + "|" + lv, h = 5381;
      for (var i = 0; i < tag.length; i++) h = ((h * 33) ^ tag.charCodeAt(i)) >>> 0;
      due["sa_" + h.toString(36) + "_" + tag.length] = { b: b, lv: lv, d: d };
    });
    var ids = Object.keys(due);
    if (!ids.length) { I.reminding = false; return; }
    var db = A.S.db();
    db.collection("stockalerts").get().then(function (s) {
      var seen = {};
      s.docs.forEach(function (d) { seen[d.id] = 1; });
      var fresh = ids.filter(function (id) { return !seen[id]; });
      if (!fresh.length) return;
      var batch = db.batch(), groups = { exp: [], "7": [], "30": [] };
      fresh.slice(0, 400).forEach(function (id) {
        var x = due[id];
        groups[x.lv].push(x);
        batch.set(db.collection("stockalerts").doc(id), { cust: x.b.custName || "", item: x.b.desc || "", exp: x.b.exp, level: x.lv, at: Date.now(), by: u.uid || "" });
      });
      return batch.commit().then(function () {
        [["exp", "⛔ Customer goods EXPIRED", "Return them to the customer"], ["7", "📅 Customer goods expire within 7 days", "Send these out first"], ["30", "📅 Customer goods expire within 30 days", "Plan to send these out first"]].forEach(function (g) {
          var l = groups[g[0]];
          if (!l.length) return;
          var body = l.slice(0, 4).map(function (x) { return (x.b.custName || "") + ": " + (x.b.desc || "") + " (" + fq(x.b.qty, x.b.per) + ", " + A.fmtDate(x.b.exp) + ")"; }).join(" · ") + (l.length > 4 ? " · + " + (l.length - 4) + " more" : "");
          A.ping(["_managers"], { title: g[1] + (l.length > 1 ? " (" + l.length + ")" : ""), body: body + ". " + g[2] + ".", href: "#/inv", prio: g[0] === "30" ? "" : "high" });
        });
      });
    }).catch(function () {}).then(function () { setTimeout(function () { I.reminding = false; }, 60000); });
  }

  // 8.5 (owner): back as "Stock" in More – remaining stock for all customers, one customer or one warehouse, PDF / Excel
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      inv: function (parts) {
        A = window.EZApp;
        if (parts[1] === "i") return viewItem(decodeURIComponent(parts[2] || ""));
        return viewMain();
      }
    },
    menu: function () {
      A = window.EZApp;
      return canInv() ? [{ href: "#/inv", label: "Stock", icon: A.ICON.box || A.ICON.list, note: "Remaining stock by customer and warehouse · expiry (FEFO) · stock count · PDF / Excel" + (window.EZCount && EZCount.can() && EZCount.open() ? " · ● count open" : "") }] : [];
    },
    // 8.7.32: expiry alert on Home / dashboard for warehouse people and the office (expired or ≤ 30 days)
    bannersHigh: true, // 8.9.30: right after the announcement / expiry sliders, before the task board
    banners: function () {
      A = window.EZApp;
      if (!canInv() || !Array.isArray(I.moves) || !(A.isOffice() || (A.hasWh && A.hasWh()))) return "";
      var l = expiring(EXP_SOON);
      if (!l.length) return "";
      var bad = l.filter(function (b) { return daysTo(b.exp) < 0; }).length;
      // 8.9.30 (owner: "within 30 days of expiry must show higher, in red"): red card right under the Home sliders
      return '<a class="card exp-alert red" href="#/inv" data-inv-exp="1"><div class="spread"><b><i class="exp-pulse"></i>⚠ Customer goods ' + (bad ? "expired / expiring" : "expiring within 30 days") + '</b><span class="pill">' + l.length + "</span></div>" +
        l.slice(0, 3).map(function (b) { return '<div class="exp-row"><span>' + e(b.custName) + " · <b>" + e(b.desc) + "</b>" + (b.loc ? " · " + e(b.loc) : "") + " · " + e(fq(b.qty, b.per)) + "</span>" + expChip(b.exp) + "</div>"; }).join("") +
        '<div class="sub" style="margin:6px 0 0">' + (l.length > 3 ? "+ " + (l.length - 3) + " more · " : "") + (bad ? "Expired: return to the customer · " : "") + "Expiring: send out first (FEFO) – see all →</div></a>";
    },
    subscribe: function (st, add) {
      A = window.EZApp;
      I.moves = null;
      I.trs = null;
      I.adj = null;
      if (!canInv()) return;
      add(A.S.db().collection("stockadj").onSnapshot(function (s) {
        I.adj = s.docs.map(function (d) { var x = d.data(); x.id = d.id; x.kind = "adj"; return x; });
        staleOff("adjL"); A.refresh();
      }, function () { I.adj = []; staleOn("adjL"); A.refresh(); }));
      add(A.S.db().collection("whtransfers").onSnapshot(function (s) {
        I.trs = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        staleOff("trsL"); A.refresh();
      }, function () { I.trs = []; staleOn("trsL"); A.refresh(); }));
      add(A.S.db().collection("whmoves").onSnapshot(function (s) {
        I.moves = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        A.refresh();
        clearTimeout(I.remT); I.remT = setTimeout(remindStock, 6000);
      }, function (x) { I.moves = { err: A.S.friendly ? A.S.friendly(x).message : x.message }; A.refresh(); }));
    }
  });

})();

/* 8.9.111: full refresh of the app files on every phone */
