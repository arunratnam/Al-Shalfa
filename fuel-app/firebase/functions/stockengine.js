/* MADE BY tools/make-engine.py from web/inventory.js - do not edit here. */
"use strict";
  var EXPK = "~exp:";
  function q0(x) { return String(Math.round((Number(x) || 0) * 100) / 100); }
  function norm(s) { return String(s || "").trim().toLowerCase().replace(/\s+/g, " "); }
  function units(it) { var per = Number(it.per) || 0; return (Number(it.qty) || 0) + (per > 1 && Number(it.loose) > 0 ? Number(it.loose) / per : 0); }
  function fq(q, per) {
    q = Number(q) || 0; per = Number(per) || 0;
    if (!(per > 1)) return q0(q);
    var neg = q < 0, a = Math.abs(q), whole = Math.floor(a + 1e-6), loose = Math.round((a - whole) * per);
    if (loose >= per) { whole += 1; loose = 0; }
    return (neg ? "−" : "") + (loose ? whole + " + " + loose + " pcs" : String(whole));
  }
  function pidList(v) { var o = []; String(v || "").split(/[,;\n]+/).forEach(function (x) { x = x.trim().toUpperCase().replace(/\s+/g, " "); if (x && o.indexOf(x) < 0) o.push(x); }); return o; }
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
  function itemKey(desc, pkg) { return norm(desc) + "|" + (pkg || ""); }
  function expOk(d) { return /^\d{4}-\d{2}-\d{2}$/.test(String(d || "")) ? String(d) : ""; }
  function keyOf(it) { return it.stk || ((it.sku ? "sku:" + norm(it.sku) : itemKey(it.desc, it.pkg)) + (expOk(it.exp) ? EXPK + expOk(it.exp) : "")); }
  function baseOf(ik) { return String(ik || "").split(EXPK)[0]; }
  function expOfKey(ik) { var p = String(ik || "").split(EXPK); return p[1] || ""; }
  function locOf(x) { return String(x || "").trim().toUpperCase().replace(/\s+/g, " "); }
  function sortMoves(list) {
    return list.slice().sort(function (a, b) {
      return (a.date || "").localeCompare(b.date || "") || (a.time || "").localeCompare(b.time || "") || (a.createdAt || 0) - (b.createdAt || 0);
    });
  }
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
  function trList(t) { return (Array.isArray(t) ? t : []).filter(function (x) { return x && x.status !== "cancelled" && x.customerId && x.date; }); }
module.exports = { build: build, fq: fq, units: units, keyOf: keyOf, expOk: expOk };
