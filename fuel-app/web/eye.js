/*
 * EZ Vision – TEST (owner: "mind blowing option … start building the EZ Vision test, only for me"). More → "EZ Vision (test)" (#/eye),
 * only the MAIN EZ Management account. Point the phone at a rack: the camera reads the shelf labels (QR / barcode) and what our records say
 * is on that shelf is drawn on the live picture, so it looks as if you see through the rack. It only reads the stock (EZInv.live): nothing is
 * stored, changed or sent, and no picture leaves the phone. It shows the records, not a real X-ray.
 */
(function () {
  "use strict";
  var A = null, V = null;
  var SHOW = 1100; // ms a label stays drawn after it was last read
  var DEF = { qr: 3.2, bar: 1.7 }; // drawn shelf width ÷ label code width, until neighbour labels give the real distance

  function e(s) { return A.esc(s); }
  function num(x) { return Number(x) || 0; }
  function n3(x) { return (Math.round(num(x) * 1000) / 1000).toFixed(3); }
  function can() { A = A || window.EZApp; return !!(A && A.st.user && !A.st.portal && A.isMainOwner && A.isMainOwner() && window.EZInv && window.EZScan); }
  function q(s) { return V.el.querySelector(s); }
  function up(s) { return String(s || "").trim().toUpperCase().replace(/\s+/g, " "); }
  function norm(s) { return String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); }
  function pkg(k) { return window.EZWh && EZWh.pkgName ? EZWh.pkgName(k) : k || ""; }
  function calm() { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (x) { return false; } }
  function mem(v) { try { if (v) localStorage.setItem("ezstaff-eye", JSON.stringify(v)); return JSON.parse(localStorage.getItem("ezstaff-eye") || "{}") || {}; } catch (x) { return {}; } }
  function whName(id) { var w = (A.tcfg().warehouses || []).filter(function (x) { return x.id === id; })[0]; return w ? w.name : id || ""; }

  // ------------------------------------------------------------------ what the records say

  /** the live stock by shelf and by pallet: {by: {"wh|LOC": [bucket]}, pid: {PID: bucket}} */
  function stock() {
    var S = { by: {}, pid: {}, all: [] };
    (EZInv.live() || []).forEach(function (b) {
      if (!(b.qty > 1e-9)) return;
      S.all.push(b);
      if (b.loc) (S.by[b.wh + "|" + b.loc] = S.by[b.wh + "|" + b.loc] || []).push(b);
      (b.pids || []).forEach(function (p) { p = up(p); S.pid[p] = S.pid[p] ? "?" : b; });
    });
    var cn = {}, i = 0; S.col = {};
    S.all.forEach(function (b) { cn[b.cust] = (cn[b.cust] || 0) + Math.max(num(b.cbm), 0) + 0.001; });
    Object.keys(cn).sort(function (a, b) { return cn[b] - cn[a] || (a < b ? -1 : 1); }).forEach(function (c) { S.col[c] = "hsl(" + Math.round(205 + 137.5 * i++) % 360 + ", 78%, 60%)"; });
    return S;
  }
  /** "SH-M11-A-005" on a label = "SH-M1-1-A-005" in the location Excel: the same letters and numbers, and only one shelf has them; "" = not clear */
  function plain(code) {
    var z = function (c) { return String(c).toUpperCase().replace(/[^A-Z0-9]/g, ""); }, k = z(code), f = [];
    if (/^\d+$/.test(k) || !window.EZLocs) return "";
    (A.tcfg().warehouses || []).forEach(function (w) { var C = EZLocs.codes(w.id) || {}; Object.keys(C).forEach(function (c) { if (C[c] && (C[c].sec || C[c].area) && z(c) === k) f.push(c); }); });
    return f.length === 1 && f[0] !== code ? f[0] : "";
  }
  /** a read code → {id, kind "shelf" | "pallet", wh, code, list, st}; null = not ours (a product barcode, an unknown code): nothing is drawn, never guessed */
  function lookup(text, again) {
    var c = EZScan.parse(text), S = V.S, wh, o = null;
    if (!c) return null;
    if (c.kind === "loc") {
      var code = up(c.loc); wh = c.wh;
      if (!wh) {
        var in1 = (A.tcfg().warehouses || []).filter(function (w) { return S.by[w.id + "|" + code] || (window.EZLocs && EZLocs.meta(w.id, code)); });
        if (in1.length === 1) wh = in1[0].id;
        else if (S.pid[code] && S.pid[code] !== "?") return pallet(code, S.pid[code]);
        else if (again !== true && (code = plain(code))) return lookup(code, true);
        else return null; // unknown, or the same code in two warehouses
      } else if (!(A.tcfg().warehouses || []).some(function (w) { return w.id === wh; })) return null;
      o = { id: wh + "|" + code, kind: "shelf", wh: wh, code: code, list: S.by[wh + "|" + code] || [] };
    } else if (c.kind === "pid") { return S.pid[up(c.pid)] && S.pid[up(c.pid)] !== "?" ? pallet(up(c.pid), S.pid[up(c.pid)]) : null; }
    else if (c.kind === "l") {
      var m = (EZInv.notes() || []).filter(function (x) { return x.id === c.note; })[0], p = m && window.EZWh && EZWh.pidFor ? up(EZWh.pidFor(m, c.line, c.n)) : "";
      return p && S.pid[p] && S.pid[p] !== "?" ? pallet(p, S.pid[p]) : null;
    } else return null;
    return finish(o);
  }
  function pallet(p, b) { return finish({ id: "p|" + p, kind: "pallet", wh: b.wh, code: p, loc: b.loc, list: [b] }); }
  function finish(o) {
    var X = window.EZLocs, m = X && o.kind === "shelf" ? X.meta(o.wh, o.code) : null;
    o.cbm = o.list.reduce(function (a, b) { return a + Math.max(num(b.cbm), 0); }, 0);
    o.cap = o.kind === "shelf" && X ? num(X.capOf(o.wh, o.code)) : 0;
    o.lock = o.kind === "shelf" && X ? X.lockOf(o.wh, o.code) : null;
    o.shut = !!(m && m.un);
    o.fill = o.list.length ? Math.max(0.08, Math.min(1, o.cap ? o.cbm / o.cap : 0.6)) : 0;
    var s = (String(m && m.size || "").match(/\d+(\.\d+)?/g) || []).map(Number);
    o.ratio = s.length === 3 && s[0] > 0 ? Math.max(0.4, Math.min(1.3, s[2] / s[0])) : 0.72; // height ÷ length of the shelf (location Excel: L × W × H)
    var d = null; o.list.forEach(function (b) { var x = b.exp ? EZInv.daysTo(b.exp) : null; if (x !== null && (d === null || x < d)) d = x; });
    o.days = d;
    o.st = d !== null && d < 0 ? "bad" : d !== null && d <= 30 ? "warn" : o.shut ? "shut" : o.list.length ? "full" : o.lock ? "lock" : "free";
    return o;
  }
  var COL = { bad: "#ff4d4d", warn: "#ffb020", full: "#5ec8ff", free: "#2fe08a", lock: "#c08bff", shut: "#9aa4b5" };
  function stText(o) {
    return o.st === "bad" ? "EXPIRED" + (o.list.length > 1 ? " GOODS INSIDE" : " " + -o.days + (o.days === -1 ? " DAY AGO" : " DAYS AGO")) : o.st === "warn" ? (o.days === 0 ? "EXPIRES TODAY" : "EXPIRES IN " + o.days + (o.days === 1 ? " DAY" : " DAYS")) :
      o.st === "free" ? "FREE" : o.st === "lock" ? "BOOKED" : o.st === "shut" ? "CLOSED" : o.cap ? Math.round(o.cbm / o.cap * 100) + "% FULL" : "";
  }

  // ------------------------------------------------------------------ find

  function hit(b, words) {
    var t = norm([b.custName, b.desc, b.sku || "", EZInv.skuBase ? EZInv.keyOf({ stk: b.ik }).replace(/^sku:|~exp:.*$/g, "") : "", b.loc, (b.pids || []).join(" ")].join(" "));
    return words.every(function (w) { return t.indexOf(w) >= 0; });
  }
  function find(text) {
    var w = norm(text).split(" ").filter(Boolean);
    V.words = w.length && norm(text).length > 1 ? w : null; V.hitId = {};
    var l = V.words ? V.S.all.filter(function (b) { return hit(b, w); }) : [], at = {}, none = 0;
    l.forEach(function (b) { if (b.loc) (at[b.wh + "|" + b.loc] = at[b.wh + "|" + b.loc] || []).push(b); else none++; });
    V.found = Object.keys(at); V.beeped = V.beeped && V.words ? V.beeped : {};
    q(".ey-f").innerHTML = !V.words ? "" : !l.length ? "Not found in the stock" :
      "<b>" + V.found.length + (V.found.length === 1 ? " shelf" : " shelves") + "</b>" + (none ? " · " + none + " without a shelf" : "") + "<div>" +
      V.found.slice(0, 12).map(function (k) { var p = k.split("|"); return "<span>" + e(p.slice(1).join("|")) + "<small>" + e(whName(p[0])) + "</small></span>"; }).join("") + (V.found.length > 12 ? "<span>+ " + (V.found.length - 12) + "</span>" : "") + "</div>";
    q(".ey-x2").hidden = !text;
    V.el.classList.toggle("fnd", !!V.words);
  }
  function isHit(o) { return !V.words || o.list.some(function (b) { return hit(b, V.words); }) || (V.words.length === 1 && norm(o.code) === V.words[0]); }

  // ------------------------------------------------------------------ reading the labels (several in one picture, with their place)

  function script(src, ok) {
    return new Promise(function (y, n) { if (ok()) return y(); var s = document.createElement("script"); s.src = src; s.onload = function () { ok() ? y() : n(new Error("reader")); }; s.onerror = function () { n(new Error("Couldn't load the label reader. Check the connection.")); }; document.head.appendChild(s); });
  }
  /** → function (source, width, height, best) → Promise [{text, pts [4 corners, source pixels], bar}] */
  function reader() {
    var js = function () {
      return script("vendor/jsQR.min.js", function () { return !!window.jsQR; }).then(function () {
        var cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true }), turn = 0;
        // jsQR mixes up the corners of several codes in one picture, so it looks at small parts: around every label it already follows,
        // and one more part of the picture each time (all of them for a photo)
        var part = function (src, r, max, out) {
          var k = Math.min(r.up || 1, max / Math.max(r.w, r.h)); cv.width = Math.max(24, Math.round(r.w * k)); cv.height = Math.max(24, Math.round(r.h * k));
          cx.fillStyle = "#888"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height);
          var d = cx.getImageData(0, 0, cv.width, cv.height), q = window.jsQR(d.data, d.width, d.height, { inversionAttempts: "dontInvert" });
          if (!q || !q.data || out.some(function (o) { return o.text === q.data; })) return;
          var L = q.location;
          out.push({ text: q.data, bar: false, pts: [L.topLeftCorner, L.topRightCorner, L.bottomRightCorner, L.bottomLeftCorner].map(function (c) { return { x: c.x / k + r.x, y: c.y / k + r.y }; }) });
        };
        var grid = function (w, h, f, n, up) { var l = [], i, j, a = Math.min(w, h) * f; var nx = Math.round(n * w / Math.min(w, h)), ny = Math.round(n * h / Math.min(w, h)); for (j = 0; j < ny; j++) for (i = 0; i < nx; i++) l.push({ x: (w - a) * (nx > 1 ? i / (nx - 1) : 0.5), y: (h - a) * (ny > 1 ? j / (ny - 1) : 0.5), w: a, h: a, up: up }); return l; };
        return function (src, w, h, best, near) {
          var out = [], all = { x: 0, y: 0, w: w, h: h };
          if (!best) {
            (near || []).forEach(function (s) { var a = s.w * 2.1; part(src, { x: s.x - a / 2, y: s.y - a / 2, w: a, h: a, up: 2 }, 420, out); });
            var l = grid(w, h, 0.5, 4, 1).concat([all]);
            part(src, l[turn++ * 7 % l.length], 760, out); if (!(near || []).length) part(src, l[turn++ * 7 % l.length], 760, out);
            return Promise.resolve(out);
          }
          var jobs = [all].concat(grid(w, h, 0.5, 4, 1), grid(w, h, 0.28, 7, 2));
          return new Promise(function (ok) { (function go() { var t = performance.now(); while (jobs.length && performance.now() - t < 60) part(src, jobs.shift(), 900, out); jobs.length ? setTimeout(go, 0) : ok(out); })(); });
        };
      });
    };
    if (!("BarcodeDetector" in window)) return js();
    return Promise.resolve(window.BarcodeDetector.getSupportedFormats ? window.BarcodeDetector.getSupportedFormats() : ["qr_code"]).then(function (has) {
      var f = ["qr_code", "code_128", "code_39", "data_matrix"].filter(function (x) { return has.indexOf(x) >= 0; });
      if (f.indexOf("qr_code") < 0) throw new Error("no qr");
      var bd = new window.BarcodeDetector({ formats: f }), cv = document.createElement("canvas"), cx = cv.getContext("2d"), n = 0;
      var map = function (l, k, x0, y0) { return l.map(function (r) { return { text: r.rawValue, bar: /^code_/.test(r.format), pts: (r.cornerPoints || []).map(function (p) { return { x: p.x / k + x0, y: p.y / k + y0 }; }) }; }).filter(function (r) { return r.pts.length === 4; }); };
      return function (src, w, h, best) {
        return bd.detect(src).then(function (l) {
          var out = map(l, 1, 0, 0);
          if (!best && (out.length || n++ % 3)) return out;
          // far labels: look again at an enlarged part of the picture (live: the middle; a photo: 9 parts)
          var parts = best ? [] : [[0.25, 0.25]], i, j, all = Promise.resolve();
          if (best) for (i = 0; i < 3; i++) for (j = 0; j < 3; j++) parts.push([i * 0.25, j * 0.25]);
          parts.forEach(function (p) {
            all = all.then(function () {
              var k = Math.min(2, 2600 / (Math.max(w, h) / 2)); cv.width = Math.round(w / 2 * k); cv.height = Math.round(h / 2 * k);
              cx.drawImage(src, w * p[0], h * p[1], w / 2, h / 2, 0, 0, cv.width, cv.height);
              return bd.detect(cv).then(function (l2) { map(l2, k, w * p[0], h * p[1]).forEach(function (r) { if (!out.some(function (o) { return o.text === r.text; })) out.push(r); }); });
            });
          });
          return all.then(function () { return out; });
        });
      };
    }).catch(js);
  }

  /** the four corners of a code → its middle, direction and width (always the right way up: a label is not hung upside down) */
  function shape(r) {
    var p = r.pts, c = { x: 0, y: 0 }; p.forEach(function (a) { c.x += a.x / 4; c.y += a.y / 4; });
    var len = function (a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }, w = (len(p[0], p[1]) + len(p[3], p[2])) / 2, h = (len(p[1], p[2]) + len(p[0], p[3])) / 2;
    var a = Math.atan2(p[1].y - p[0].y + p[2].y - p[3].y, p[1].x - p[0].x + p[2].x - p[3].x), t = Math.PI / 2;
    if (r.bar && h > w) { a += t; var z = w; w = h; h = z; } // a barcode is wider than high
    while (a > t / 2) { a -= t; if (r.bar) break; } while (a < -t / 2) { a += t; if (r.bar) break; }
    if (Math.abs(a) > 0.7) a = 0;
    return { x: c.x, y: c.y, a: a, w: Math.max(w, 4), h: Math.max(h, 2) };
  }
  function take(list) {
    var now = performance.now(), n = 0, big = 0; V.odd = "";
    list.forEach(function (r) {
      var o = lookup(r.text); big = Math.max(big, shape(r).w);
      if (!o) { V.odd = String(r.text || "").replace(/\s+/g, " ").trim().slice(0, 40); return; }
      n++;
      var s = shape(r), t = V.tr[o.id];
      if (!t) { t = V.tr[o.id] = { id: o.id, cur: s, born: now, k: 0 }; card(t); }
      t.o = o; t.text = r.text; t.to = s; t.seen = now; t.bar = r.bar;
      text(t);
    });
    // the distance between two neighbour labels of one rack = the real width of a shelf in the picture
    var l = Object.keys(V.tr).map(function (k) { return V.tr[k]; }).filter(function (t) { return t.seen === now && t.o.kind === "shelf"; });
    l.forEach(function (t) {
      var best = 0;
      l.forEach(function (u) {
        var a = /^(.*?)(\d+)$/.exec(t.o.code), b = /^(.*?)(\d+)$/.exec(u.o.code);
        if (u === t || !a || !b || a[1] !== b[1] || u.o.wh !== t.o.wh) return;
        var d = Math.abs(num(a[2]) - num(b[2])), px = Math.abs(u.to.x - t.to.x);
        if (d && d <= 3 && px > Math.abs(u.to.y - t.to.y) * 2 && (!best || px / d < best)) best = px / d;
      });
      if (best) t.k = best / t.to.w * 0.94;
    });
    V.n = n; V.other = list.length - n; V.big = big;
    status();
  }

  // ------------------------------------------------------------------ the picture

  function fitBox() {
    var c = V.cv, w = c.clientWidth, h = c.clientHeight, s = V.src, vw = s ? s.videoWidth || s.naturalWidth || 0 : 0, vh = s ? s.videoHeight || s.naturalHeight || 0 : 0;
    V.px = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(w * V.px) || c.height !== Math.round(h * V.px)) { c.width = Math.round(w * V.px); c.height = Math.round(h * V.px); }
    var k = vw ? (V.photo ? Math.min : Math.max)(w / vw, h / vh) : 1;
    V.m = { k: k, x: (w - vw * k) / 2, y: (h - vh * k) / 2, w: w, h: h, ok: vw > 0 };
  }
  function frame() {
    if (!V) return;
    V.raf = requestAnimationFrame(frame);
    var now = performance.now(), dt = Math.min(0.1, (now - (V.t || now)) / 1000), x = V.cx; V.t = now;
    if (!(V.fr = ((V.fr || 0) + 1) % 30)) V.hh = q(".ey-t").offsetHeight - 8;
    fitBox(); x.setTransform(V.px, 0, 0, V.px, 0, 0); x.clearRect(0, 0, V.m.w, V.m.h);
    if (!V.m.ok) return;
    var keep = V.photo || V.hold, l = [];
    Object.keys(V.tr).forEach(function (id) {
      var t = V.tr[id], age = keep ? 0 : now - t.seen;
      if (age > SHOW) { t.el.remove(); delete V.tr[id]; if (V.sel === id) V.sel = ""; return; }
      var f = 1 - Math.pow(0.0004, dt); // glides to where the label was last seen, so nothing trembles
      ["x", "y", "a", "w", "h"].forEach(function (k) { t.cur[k] += (t.to[k] - t.cur[k]) * f; });
      t.al = Math.min(1, (now - t.born) / 350) * Math.max(0, Math.min(1, (SHOW - age) / 350)); l.push(t);
    });
    var lv = window.matchMedia ? !calm() : true;
    // screen place of every shelf; a neighbour on the same row limits the width
    l.forEach(function (t) {
      var c = t.cur, m = V.m, d = DEF[t.bar ? "bar" : "qr"];
      t.s = { x: c.x * m.k + m.x, y: c.y * m.k + m.y, a: c.a, l: c.w * m.k, lh: c.h * m.k };
      t.s.w = t.s.l * (t.k || d) * (V.set.k || 1);
    });
    l.forEach(function (t) { l.forEach(function (u) { if (u === t || Math.abs(u.s.y - t.s.y) > Math.max(t.s.l, u.s.l) * 1.2) return; t.s.w = Math.min(t.s.w, Math.max(t.s.l, Math.abs(u.s.x - t.s.x) * 0.96)); }); });
    l.sort(function (a, b) { return a.s.l - b.s.l; }).forEach(function (t) { draw(x, t, now, lv); });
  }
  function draw(x, t, now, lively) {
    var o = t.o, s = t.s, w = s.w, h = w * (o.kind === "pallet" ? 0.9 : o.ratio), below = V.set.side === "down", col = COL[o.st], ok = isHit(o), pulse = lively ? 0.5 + 0.5 * Math.sin(now / 260) : 1;
    if (V.words && ok) col = "#2fe08a";
    x.save(); x.globalAlpha = t.al * (ok ? 1 : 0.22);
    x.translate(s.x, s.y); x.rotate(s.a);
    // the label itself
    x.strokeStyle = col; x.lineWidth = 2.5; round(x, -s.l / 2 - 5, -s.lh / 2 - 5, s.l + 10, s.lh + 10, 6); x.stroke();
    var y0 = below ? s.lh / 2 + 9 + h : -s.lh / 2 - 9; // bottom line of the goods
    // the back of the shelf goes towards the middle of the picture, as in a real rack
    var vx = (V.m.w / 2 - s.x) * 0.16, vy = (V.m.h / 2 - (s.y + y0 - h / 2)) * 0.16, B = 0.74, grow = lively ? Math.min(1, (now - t.born) / 600) : 1; grow = 1 - Math.pow(1 - grow, 3);
    var P = function (a, b, z) { var X = (a - 0.5) * w, Y = y0 - b * h, my = y0 - h / 2, f = 1 - (1 - B) * z; return [X * f + vx * z, my + (Y - my) * f + vy * z]; };
    var face = function (pts, fill, line, lw) { x.beginPath(); pts.forEach(function (p, i) { i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]); }); x.closePath(); if (fill) { x.fillStyle = fill; x.fill(); } if (line) { x.strokeStyle = line; x.lineWidth = lw || 1; x.stroke(); } };
    var F = [P(0, 0, 0), P(1, 0, 0), P(1, 1, 0), P(0, 1, 0)], K = [P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)];
    // a dark window in the real picture, then the inside walls
    face(F, "rgba(6, 14, 28, 0.62)");
    face(K, "rgba(20, 40, 70, 0.55)", mix(col, 0.5));
    [[0, 1], [1, 2], [2, 3], [3, 0]].forEach(function (p) { face([F[p[0]], F[p[1]], K[p[1]], K[p[0]]], "rgba(90, 160, 230, 0.07)", mix(col, 0.35)); });
    // the goods as boxes: as many as the shelf is full, shared by customer
    var NX = 4, NY = 3, NZ = 2, N = NX * NY * NZ, n = o.list.length ? Math.max(1, Math.round(o.fill * N)) : 0, cols = [];
    if (n) {
      var tot = o.cbm || o.list.length;
      o.list.slice().sort(function (a, b) { return (a.cust < b.cust ? -1 : 1); }).forEach(function (b) { var c = Math.max(1, Math.round(n * (o.cbm ? Math.max(num(b.cbm), 0) / tot : 1 / tot))); while (c-- && cols.length < n) cols.push({ c: V.S.col[b.cust] || col, on: !V.words || hit(b, V.words) }); });
      while (cols.length < n) cols.push(cols[cols.length - 1]);
    }
    // filled from the floor up; drawn back row first
    var cell = function (i) { var y = Math.floor(i / (NX * NZ)), r = i % (NX * NZ); return { x: r % NX, y: y, z: Math.floor(r / NX) }; };
    cols.map(function (c, i) { var p = cell(i); p.c = c; return p; }).sort(function (a, b) { return b.z - a.z || a.y - b.y; }).forEach(function (p) {
      var g = 0.018, ax = p.x / NX + g, bx = (p.x + 1) / NX - g, ay = p.y / NY * 0.92 * grow, by = ((p.y + 1) / NY * 0.92 - g) * grow, az = p.z / NZ + 0.05, bz = (p.z + 1) / NZ - 0.05, al = p.c.on ? 1 : 0.25;
      x.save(); x.globalAlpha *= al;
      face([P(ax, by, az), P(bx, by, az), P(bx, by, bz), P(ax, by, bz)], tone(p.c.c, 16, 0.75), "rgba(255,255,255,0.35)");
      if (s.x > V.m.w / 2) face([P(ax, ay, az), P(ax, by, az), P(ax, by, bz), P(ax, ay, bz)], tone(p.c.c, -22, 0.8)); else face([P(bx, ay, az), P(bx, by, az), P(bx, by, bz), P(bx, ay, bz)], tone(p.c.c, -22, 0.8));
      face([P(ax, ay, az), P(bx, ay, az), P(bx, by, az), P(ax, by, az)], tone(p.c.c, p.z ? -18 : 0, 0.82), "rgba(255,255,255,0.45)");
      x.restore();
    });
    // the scan line goes over the window
    if (lively && ok) { var yy = y0 - h * (0.5 + 0.5 * Math.sin(now / 900)), gr = x.createLinearGradient(0, yy - h * 0.12, 0, yy + h * 0.12); gr.addColorStop(0, "rgba(120,220,255,0)"); gr.addColorStop(0.5, "rgba(160,235,255,0.42)"); gr.addColorStop(1, "rgba(120,220,255,0)"); x.save(); x.beginPath(); F.forEach(function (p, i) { i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]); }); x.clip(); x.fillStyle = gr; x.fillRect(-w / 2, yy - h * 0.12, w, h * 0.24); x.restore(); }
    // the glowing frame
    x.shadowColor = col; x.shadowBlur = V.words && ok ? 18 + 22 * pulse : 14; face(F, null, col, V.words && ok ? 3 + 2.5 * pulse : 2.5); x.shadowBlur = 0;
    x.restore();
    // the words are HTML, so they stay sharp and can be tapped
    // each card stays inside its own shelf, so cards never cover a label or each other; a small shelf shows only the important part
    var cy = s.y + (y0 - h / 2) * Math.cos(s.a), mx = s.x - (y0 - h / 2) * Math.sin(s.a), top = Math.max(cy - h / 2 + 6, V.hh || 0), L = Math.max(mx - w / 2 + 6, 4), R = Math.min(mx + w / 2 - 6, V.m.w - 4), room = cy + h / 2 - top, cw = Math.min(R - L, 260);
    var show = cw > 62 && room > 40 && (ok || !V.words); t.el.hidden = !show;
    if (show) {
      var z = t.el.style, cl = "ey-c " + o.st + (cw < 104 ? " s" : cw < 165 || room < 130 ? " m" : ""); if (t.cl !== cl) t.el.className = t.cl = cl;
      z.width = Math.round(cw) + "px"; z.maxHeight = Math.round(Math.min(room - 4, Math.max(h * 0.7, 46))) + "px"; z.opacity = t.al; z.transform = "translate(" + Math.round(L) + "px," + Math.round(top) + "px)";
    }
    if (V.words && ok && !V.beeped[t.id]) { V.beeped[t.id] = 1; try { navigator.vibrate && navigator.vibrate([60, 50, 120]); } catch (z) {} }
  }
  function round(x, a, b, w, h, r) { r = Math.min(r, w / 2, h / 2); x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
  function mix(hex, al) { var n = parseInt(hex.slice(1), 16); return "rgba(" + (n >> 16) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + al + ")"; }
  function tone(c, d, al) { var m = /hsl\((\d+), (\d+)%, (\d+)%\)/.exec(c); return m ? "hsla(" + m[1] + "," + m[2] + "%," + Math.max(10, Math.min(92, num(m[3]) + d)) + "%," + al + ")" : c; }

  function card(t) { var d = document.createElement("button"); d.type = "button"; d.className = "ey-c"; d.setAttribute("data-ey", "sel"); d.setAttribute("data-id", t.id); d.hidden = true; q(".ey-l").appendChild(d); t.el = d; }
  function qty(b) { return EZInv.fq(b.qty, b.per) + " " + pkg(b.pkg); }
  function text(t) {
    var o = t.o, h = "<u>" + e(o.code) + "</u>" + '<i style="background:' + COL[o.st] + '">' + e(stText(o)) + "</i>";
    if (o.lock) h += "<em>🔒 " + e(o.lock.custName || o.lock.cname || "Booked") + "</em>";
    h += o.list.slice(0, 2).map(function (b) { return '<b style="--c:' + V.S.col[b.cust] + '">' + e(b.custName || "Customer") + "</b><span>" + e(b.desc || "") + "</span><small>" + e(qty(b)) + "</small>"; }).join("");
    if (o.list.length > 2) h += "<small>+ " + (o.list.length - 2) + " more</small>";
    if (h !== t.h) { t.h = h; t.el.innerHTML = h; }
  }
  function status() {
    var m = V.photo ? V.n ? V.n + (V.n === 1 ? " label read" : " labels read") : V.reading ? "Reading the photo…" : "No shelf label found in this photo" :
      V.n ? V.n + (V.n === 1 ? " label read" : " labels read") : Object.keys(V.tr).length ? "" : V.other ? "Not one of our shelves: " + V.odd : "Point at a shelf label";
    if (V.big) m += " · label " + Math.round(V.big) + " px"; // for the test: how small a label the camera can still read
    var s = q(".ey-s"); if (s && s.textContent !== m) s.textContent = m;
  }
  function sheet(id) {
    var t = V.tr[id]; if (!t) return;
    var o = t.o, el = q(".ey-d");
    el.innerHTML = '<button type="button" class="ey-dx" data-ey="unsel" aria-label="Close">×</button><h3>' + e(o.code) + '</h3><p><i style="background:' + COL[o.st] + '">' + e(stText(o)) + "</i> " + e(whName(o.wh)) + (o.kind === "pallet" ? " · pallet, shelf " + e(o.loc || "not on a shelf") : " · " + n3(o.cbm) + (o.cap ? " of " + n3(o.cap) : "") + " CBM") + "</p>" +
      (o.lock ? "<p>🔒 Booked for <b>" + e(o.lock.custName || o.lock.cname || "") + "</b></p>" : "") +
      (o.list.length ? o.list.map(function (b) {
        var d = b.exp ? EZInv.daysTo(b.exp) : null;
        return '<div class="ey-r"><s style="background:' + V.S.col[b.cust] + '"></s><div><b>' + e(b.custName || "Customer") + "</b><span>" + e(b.desc || "") + "</span><small>" + e([b.first ? "In since " + A.fmtDate(b.first) : "", b.exp ? (d < 0 ? "Expired " : "Expires ") + A.fmtDate(b.exp) : "", (b.pids || []).slice(0, 4).join(", ")].filter(Boolean).join(" · ")) + "</small></div><strong>" + e(qty(b)) + "<small>" + n3(Math.max(num(b.cbm), 0)) + " CBM</small></strong></div>";
      }).join("") : "<p>Nothing is recorded on this shelf.</p>") +
      (o.kind === "shelf" || o.loc ? '<a class="btn small" href="#/scan/loc/' + encodeURIComponent(o.wh) + "/" + encodeURIComponent(o.kind === "shelf" ? o.code : o.loc) + '">Open this shelf</a>' : "") +
      "<small>From our records. It is not a real X-ray.</small>";
    el.hidden = false;
  }

  // ------------------------------------------------------------------ open, camera, close

  function open() {
    var el = document.createElement("div"); el.className = "ey"; el.setAttribute("data-notr", "");
    el.innerHTML = '<video playsinline muted autoplay></video><img class="ey-p" alt="" hidden><canvas></canvas><div class="ey-l"></div>' +
      '<div class="ey-t"><div class="ey-h"><b>EZ <span>Vision</span></b><em>TEST · only you</em><button type="button" data-ey="close" aria-label="Close">×</button></div>' +
      '<div class="ey-q"><input type="search" id="ey-find" placeholder="Find: customer, item, shelf, pallet" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"><button type="button" class="ey-x2" data-ey="clear" hidden aria-label="Clear">×</button></div><div class="ey-f"></div></div>' +
      '<div class="ey-b"><div class="ey-s" aria-live="polite">Starting the camera…</div><label class="ey-z" hidden>Zoom <input type="range" id="ey-zoom"></label><div class="ey-bt">' +
      '<button type="button" data-ey="hold">⏸<small>Freeze</small></button><button type="button" data-ey="torch" hidden>🔦<small>Light</small></button><button type="button" data-ey="less">−<small>Smaller</small></button><button type="button" data-ey="more">+<small>Bigger</small></button>' +
      '<button type="button" data-ey="side">⇅<small>Above</small></button><label>🖼️<small>Photo</small><input type="file" accept="image/*" hidden></label></div></div><div class="ey-d" hidden></div>';
    document.body.appendChild(el);
    V = { el: el, tr: {}, n: 0, other: 0, big: 0, beeped: {}, words: null, found: [], set: mem(), cv: el.querySelector("canvas"), video: el.querySelector("video"), img: el.querySelector(".ey-p"), S: null };
    V.src = V.video; V.cx = V.cv.getContext("2d"); V.S = stock(); mark();
    el.addEventListener("click", click);
    el.addEventListener("input", function (ev) { if (ev.target.id === "ey-find") find(ev.target.value); else if (ev.target.id === "ey-zoom" && V.track) V.track.applyConstraints({ advanced: [{ zoom: num(ev.target.value) }] }).catch(function () {}); });
    el.addEventListener("keydown", function (ev) { if (ev.key === "Enter" && ev.target.id === "ey-find") ev.target.blur(); });
    el.querySelector("input[type=file]").addEventListener("change", function (ev) { var f = ev.target.files && ev.target.files[0]; ev.target.value = ""; if (f) photo(f); });
    document.addEventListener("visibilitychange", back);
    var me = V;
    V.rd = reader(); V.rd.then(function (r) { me.read = r; }, function (x) { if (V === me) say(x.message); });
    camera(); frame(); loop(me);
  }
  function say(t) { q(".ey-s").textContent = t; }
  function camera() {
    var me = V;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { V.nocam = true; say("No live camera here. Use Photo."); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 } }, audio: false }).then(function (s) {
      if (V !== me || V.stream) { s.getTracks().forEach(function (t) { t.stop(); }); return; } // closed in the meantime
      V.stream = s; V.track = s.getVideoTracks()[0]; V.nocam = false; V.video.srcObject = s; V.video.play().catch(function () {});
      var c = {}; try { c = V.track.getCapabilities ? V.track.getCapabilities() : {}; } catch (x) {}
      q('[data-ey="torch"]').hidden = !c.torch;
      if (c.zoom && c.zoom.max > c.zoom.min) { var z = q("#ey-zoom"); z.min = c.zoom.min; z.max = Math.min(c.zoom.max, 8); z.step = c.zoom.step || 0.1; z.value = c.zoom.min; q(".ey-z").hidden = false; }
      if (!V.photo) status();
    }).catch(function (x) {
      if (V !== me) return;
      V.nocam = true; if (!V.photo) say(x && (x.name === "NotAllowedError" || x.name === "SecurityError") ? "Camera not allowed. Allow it in the phone's settings, or use Photo." : "Couldn't open the camera. Use Photo.");
    });
  }
  function stop() { if (V.stream) V.stream.getTracks().forEach(function (t) { t.stop(); }); V.stream = V.track = null; V.video.srcObject = null; }
  function back() { if (!V) return; if (document.hidden) { if (!V.hold) stop(); } else if (!V.stream && !V.hold && !V.photo) camera(); }
  function loop(me) {
    if (V !== me) return;
    var again = function (ms) { setTimeout(function () { loop(me); }, ms); };
    if (V.photo || V.hold || !V.read || V.video.readyState < 2 || !V.video.videoWidth) return again(200);
    var t0 = performance.now();
    V.read(V.video, V.video.videoWidth, V.video.videoHeight, false, Object.keys(V.tr).map(function (k) { return V.tr[k].to; })).then(function (l) {
      if (V !== me) return;
      if (!V.photo && !V.hold) take(l);
      var ms = performance.now() - t0; V.ms = (V.ms || ms) * 0.8 + ms * 0.2; V.cnt = (V.cnt || 0) + 1;
      if (V.cnt > 12 && V.ms > 380 && !V.low && V.track) { V.low = true; V.track.applyConstraints({ width: { ideal: 1920 }, height: { ideal: 1080 } }).catch(function () {}); } // a slow phone: a smaller picture
      again(Math.max(40, Math.min(200, ms * 0.4)));
    }, function () { again(300); });
  }
  function clear() { Object.keys(V.tr).forEach(function (k) { V.tr[k].el.remove(); }); V.tr = {}; V.n = V.other = V.big = 0; q(".ey-d").hidden = true; }
  function photo(f) {
    var me = V, u = URL.createObjectURL(f), im = V.img;
    clear(); V.photo = true; V.hold = false; V.reading = true; mark(); im.hidden = false; V.src = im; status();
    im.onload = function () {
      V.rd.then(function (r) { return r(im, im.naturalWidth, im.naturalHeight, true); }).then(function (l) { if (V === me && V.photo && im.src === u) { V.reading = false; take(l); } }).catch(function () { if (V === me) { V.reading = false; say("Couldn't read this photo."); } }).then(function () { if (V !== me || im.src !== u) URL.revokeObjectURL(u); });
    };
    im.onerror = function () { V.reading = false; say("Couldn't open this photo."); };
    im.src = u;
  }
  function live() { if (V.img.src) { URL.revokeObjectURL(V.img.src); V.img.removeAttribute("src"); } V.photo = V.hold = false; V.img.hidden = true; V.src = V.video; clear(); mark(); status(); if (V.stream) V.video.play().catch(function () {}); else camera(); }
  function mark() {
    var h = q('[data-ey="hold"]'); h.innerHTML = V.photo ? "🎥<small>Camera</small>" : V.hold ? "▶<small>Go on</small>" : "⏸<small>Freeze</small>"; h.classList.toggle("on", !!(V.hold || V.photo));
    q('[data-ey="side"] small').textContent = V.set.side === "down" ? "Below" : "Above";
    q('[data-ey="torch"]').classList.toggle("on", !!V.torch);
  }
  function click(ev) {
    var b = ev.target.closest("[data-ey]"); if (!b) return;
    var k = b.getAttribute("data-ey");
    if (k === "close") location.hash = "#/more";
    else if (k === "sel") sheet(b.getAttribute("data-id"));
    else if (k === "unsel") q(".ey-d").hidden = true;
    else if (k === "clear") { q("#ey-find").value = ""; find(""); }
    else if (k === "hold") { if (V.photo) return live(); V.hold = !V.hold; if (V.hold) V.video.pause(); else if (V.stream) { V.video.play().catch(function () {}); Object.keys(V.tr).forEach(function (i) { V.tr[i].seen = performance.now(); }); } else camera(); mark(); }
    else if (k === "torch" && V.track) { V.torch = !V.torch; V.track.applyConstraints({ advanced: [{ torch: V.torch }] }).catch(function () {}); mark(); }
    else if (k === "less" || k === "more") { V.set.k = Math.max(0.3, Math.min(5, (V.set.k || 1) * (k === "more" ? 1.15 : 1 / 1.15))); mem(V.set); }
    else if (k === "side") { V.set.side = V.set.side === "down" ? "up" : "down"; mem(V.set); mark(); }
  }
  function close() {
    if (!V) return;
    stop(); cancelAnimationFrame(V.raf); document.removeEventListener("visibilitychange", back);
    if (V.img.src) URL.revokeObjectURL(V.img.src);
    V.el.remove(); V = null;
  }
  function refresh() { V.S = stock(); find(q("#ey-find").value); Object.keys(V.tr).forEach(function (k) { var t = V.tr[k], o = lookup(t.text); if (o && o.id === t.id) { t.o = o; text(t); } }); }

  window.EZEye = { state: function () { return V; }, _shape: shape };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { eye: function () { A = window.EZApp; return can() ? '<div class="card empty"><b>EZ Vision</b><span id="ey-msg">Loading the stock…</span></div>' : '<div class="card empty"><b>Only for the main EZ Management account</b></div>'; } },
    menu: function () { return can() ? [{ href: "#/eye", label: "EZ Vision (test)", icon: A.ICON.qr, note: "🔒 Only you · point the camera at a rack and see what is inside" }] : []; },
    afterRender: function (page) {
      A = window.EZApp;
      if (page !== "eye" || !can()) { close(); return; }
      if (!EZInv.notes() || !EZInv.trsReady()) return; // drawn again when the stock is here
      if (V) refresh(); else open();
    }
  });
})();
