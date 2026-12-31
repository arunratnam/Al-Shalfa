/*
 * 3D live warehouse (owner: "Yes build the 3D demo of Shuaiba, only me"; not shown to anybody else until he says so). More → "3D warehouse", #/w3[/<warehouse>[/cap]] ("cap" = opened from Warehouse capacity, ✕ goes back there).
 * Who sees it: settings/appcfg.w3 "owner" (default, only the MAIN EZ Management account) | "office" | "all" (App settings). 8.9.236 customers with the tick
 * "3D warehouse" see the same building with ONLY their own goods (X below; the data comes from the server function `portal`, op "w3"; no other customer's
 * goods, no "used" / "free" / locked shelf ever reaches their phone). It only READS: the shelf list (EZLocs.codes: section, level, rack, shelf, size) and the live stock
 * (EZInv.live; an earlier day = the same stock engine with the notes and moves up to that day). Nothing is stored or changed.
 * Where each rack stands is NOT in the location Excel. Shuaiba and Mina Abdulla: from the owner's racking drawings + his numbering (LAY below). A warehouse without
 * a layout: the racks are drawn in two blocks in the order of the list (first guess, said on the screen).
 * vendor/three.min.js (three.js r149, MIT) loads only when the page opens. The stage hangs on <body>, so a redraw of the page never touches it.
 */
(function () {
  "use strict";
  var A = null, T = null; // T = THREE
  var W = null;           // the open stage
  var PAL = ["#e63946", "#2a9d8f", "#3a86ff", "#f4a261", "#8338ec", "#06a77d", "#ff006e", "#fb8500"];
  function e(s) { return A.esc(s); }
  function num(x) { return Number(x) || 0; }
  function n1(x) { return num(x).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
  function n3(x) { return num(x).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function nat(a, b) { return String(a).localeCompare(String(b), undefined, { numeric: true }); }
  function norm(s) { return String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); }
  var X = null;           // a customer is looking: {whs, codes {wh: {code: …}}, goods, vol, exp, at}
  var who = "owner";      // settings/appcfg.w3
  var some = [];          // settings/appcfg.w3Uids: the chosen people (who "some")
  function can() {
    A = A || window.EZApp;
    if (!A || !A.st) return false;
    if (A.st.portal) return !!X;
    if (X || !A.st.user || A.st.user.active === false || !A.isMainOwner) return false;
    return A.isMainOwner() || who === "all" || (who === "office" && A.isOffice()) || (who === "some" && some.indexOf(A.st.user.uid) >= 0);
  }
  function live() { return X ? X.goods : EZInv.live(); }
  function capOf(wh, c) { return X ? 0 : EZLocs.capOf(wh, c); }
  function lockOf(wh, c) { return X ? null : EZLocs.lockOf(wh, c); }
  function pkg(k) { return (A.P && A.P.PKG && A.P.PKG[k]) || k || ""; }
  function onPage() { return /^#\/w3(\/|$)/.test(location.hash || ""); }
  function calm() { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (x) { return false; } }
  function plus(d, n) { var t = new Date(d + "T12:00:00"); t.setDate(t.getDate() + n); return A.dateOf(t.getTime()); }
  function gap(a, b) { return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5); }

  // ------------------------------------------------------------------ which warehouse, which shelves

  function listOf(id) { return X ? X.codes[id] || {} : window.EZLocs && EZLocs.codes ? EZLocs.codes(id) : {}; }
  /** "MA-M2-2-A-0011" = "MA-M2-2-A-011": the letters and numbers of a code, without dashes and leading zeros (no two shelves of a location Excel become the same) */
  function keyOf(c) { return (String(c).toUpperCase().match(/[A-Z]+|\d+/g) || []).map(function (t) { return /\d/.test(t) ? t.replace(/^0+(?=\d)/, "") : t; }).join(" "); }
  function index(id) {
    var C = listOf(id), o = {};
    Object.keys(C).forEach(function (c) { if (!C[c] || !(C[c].sec || C[c].area)) return; var k = keyOf(c); o[k] = o[k] && o[k] !== c ? "?" : c; });
    return { C: C, k: o };
  }
  /** the shelf of the location Excel a stock code means – only when it can be no other one: written with other zeros or dashes, or rack and level the
   *  other way round (MA-M1-G-1-010 = MA-M1-1-G-010). Anything else stays as it is and is listed for a person: a shelf is never guessed. */
  function real(c) {
    var x = W.idx.C[c], f = x && (x.sec || x.area) ? c : W.idx.k[keyOf(c)], m;
    if (!f && (m = /^([A-Z]+)[^A-Z0-9]+([A-Z]+\d*)[^A-Z0-9]+([A-Z]\d*)[^A-Z0-9]+0?(\d)[^A-Z0-9]+(\d+)$/.exec(String(c).toUpperCase()))) f = W.idx.k[keyOf([m[1], m[2], m[4], m[3], m[5]].join("-"))];
    return f && f !== "?" ? f : c;
  }
  function hasList(w) { var c = listOf(w.id); return Object.keys(c).some(function (k) { return c[k] && c[k].sec && !c[k].area; }); }
  function whs() { return (X ? X.whs : A.tcfg().warehouses || []).filter(function (w) { return LAY[w.id] && hasList(w); }).sort(function (a, b) { return (b.id === "shuaiba") - (a.id === "shuaiba"); }); }
  function theWh() { // the one opened last on this phone, else Shuaiba
    var l = whs(), last = (location.hash || "").split("/")[2] || ""; if (!last) try { last = localStorage.getItem("ezstaff-w3wh") || ""; } catch (x) {}
    return l.filter(function (w) { return w.id === last; })[0] || l[0] || (X ? null : (A.tcfg().warehouses || []).filter(hasList)[0]) || null;
  }
  /** A … Z, then A1, B2 … R18 – the order of the location Excel */
  function rackKey(r) { var m = /^([A-Z]+)(\d+)$/i.exec(r); return m ? 1000 + num(m[2]) : r.length * 26 + (r.toUpperCase().charCodeAt(0) || 0) - 64; }
  function floorOf(s) { return /^g/i.test(s) ? 0 : num((/(\d+)/.exec(s) || [])[1]) || 1; }

  // Shuaiba in metres. Racks stand across the building, A nearest the staging area; seen from there bays 1-4 are left of the main aisle, 5-7 right.
  // I … R18 = the 36 standing racks of the drawing (their stairs fall exactly on K and E5, the two short racks of the Excel).
  // A … H: the drawing shows 12 racks 0.9 deep, the Excel has 8 racks 1.25 deep – shared over the same space (A | BC | DE | FG | H).
  var LAY = { shuaiba: {
    len: 86.6, wid: 22.7, left: 1.28, bay: 2.8, right: 13.21, aisle: 2, road: 12.21, max: 7, gates: [[9.4, 13.4]], racks: racksAt, at: bayAt,
    bays: function (r, ground, n, list) { var b = baysOf(r, ground, n); return list.map(function (c, i) { return b ? b[i] : String(i + 1); }); },
    cam: { p: { x: 2, y: 0, z: 3, r: 152, a: 0.3, p: 0.8 }, l: { x: 0, y: -2, z: 3, r: 88, a: 0.95, p: 0.92 } }, // a long building: seen from the staging corner
    s: [28.12, 29.07, 31.37, 32.32, 34.62, 35.56, 37.87, 38.82, 41.14, 42.08, 44.38, 46.69, 47.63, 49.93, 50.88, 53.18, 54.13, 56.43, 57.38, 59.69, 60.62, 62.94, 63.89, 66.78, 67.71, 70.02, 70.96, 73.27, 74.22, 76.51, 77.47, 79.78, 80.73, 83.03, 83.97, 85.87],
    y: { "GR|1": [0, 2.25], "M1|1": [2.47, 1.03], "M1|2": [3.7, 1.03], "M2|1": [4.93, 1.03], "M2|2": [6.16, 1.3] },
    stairs: [["K", 3, -1], ["E5", 3, -1], ["C", 6, 1]] // 1 = goes up to the right, -1 = to the left: all start at the main aisle (owner, 2026-12-30)
  } };

  // Mina Abdulla in metres (drawing: 38.65 × 41.70, two gates in front). Racks A … T stand across the building, A nearest the loading area; bays 1-5 are
  // left of the walking way, 6-12 right. Beside a stair a bay is half; upstairs the stair bay itself has no shelf, so the numbers after it move up by one.
  // The first pair with a stair is B / C in the Excel (B has 11 shelves upstairs and the area MA-GR-B-LA) but D / E in the drawing: the Excel is followed.
  var MB = { F: 5, R: 5, B: 6, J: 6, L: 1, N: 12 }, MH = { 2: 6.55, 4: 10.78, 6: 18.26, 7: 22.39, 11: 32.2 }; // stair bay of a rack; middle of the half bays
  function mBay(b) { return b < 6 ? 3.1 + (b - 1) * 2.79 : 18.94 + (b - 6) * 2.79; }
  LAY.mina = {
    len: 41.7, wid: 38.65, aisle: 1.9, road: 16.62, max: 12, gates: [[6.93, 12.13], [26.45, 31.45]],
    racks: function () { // pairs back to back: [racks, start from the front wall, depth of the pair]
      var o = {};
      [["A", 6.71, 0.9], ["BC", 9.02, 1.9], ["DE", 12.33, 1.9], ["FG", 15.64, 2.1], ["HI", 19.25, 1.95], ["JK", 22.71, 2], ["LM", 26.12, 2.02], ["NO", 29.65, 1.96], ["PQ", 33.12, 1.95], ["RS", 36.48, 1.95], ["T", 39.84, 0.9]].forEach(function (g) {
        o[g[0][0]] = [g[1] + 0.45, 0.9]; if (g[0][1]) o[g[0][1]] = [g[1] + g[2] - 0.45, 0.9];
      });
      return o;
    },
    bays: function (r, ground, n, list) {
      var st = MB[r], skip = st && n === 11;
      return list.map(function (c, i) {
        var s = parseInt(c.shelf, 10) || i + 1;
        if (skip && st === 5 && r === "F") return s === 5 ? "6h" : s < 5 ? s + (c.half ? "h" : "") : String(s + 1); // F: the half bay beside the post comes after the stair
        if (skip && r === "L") return s === 1 ? "2h" : s === 5 ? "6h" : String(s + 1);
        if (skip && r === "N") return s === 11 ? "11h" : String(s);
        if (skip && s >= st) s++;
        return s + (c.half && MH[s] ? "h" : c.len === 170 ? "u" : "");
      });
    },
    at: function (Y, b) { var n = parseInt(b, 10), k = b.slice(-1); return k === "h" ? [MH[n], 1.3] : k === "u" ? [mBay(n), 1.7] : [mBay(n), 2.68]; },
    cam: { p: { x: 0, y: -2, z: 1, r: 150, a: 0.42, p: 0.8 }, l: { x: 0, y: 0, z: 2, r: 68, a: 0.62, p: 0.95 } },
    y: { "GR|1": [0, 1.42], "GR|2": [1.55, 1.25], "M1|1": [3, 1.05], "M1|2": [4.2, 1.15], "M2|1": [5.5, 1.35], "M2|2": [7, 1.35] },
    stairs: Object.keys(MB).map(function (r) { return [r, MB[r], /[FRN]/.test(r) ? -1 : 1]; }), par: true, // the arrows of the drawing; both flights go the same way
    areas: { // small loading areas beside the stairs: middle from the left wall, width, racks they cover
      "B-LA": [21.03, 1.26, "B"], "F-LA-01": [19.65, 1.24, "F"], "F-LA-02": [12.19, 1.24, "FG"], "J-LA": [21.03, 1.26, "JK"], "L-LA-01": [5.19, 1.26, "LM"], "L-LA-02": [19.65, 1.24, "L"], "N-LA": [33.6, 1.24, "NO"], "R-LA": [12.19, 1.24, "RS"]
    }
  };
  function racksAt(Y) { // rack → [metres from the front wall, depth]
    var o = {}, z = 8.04, i = 0, gapA = (Y.s[0] - 0.45 - 8.04 - 8 * 1.25) / 5;
    ["A", "BC", "DE", "FG", "H"].forEach(function (g) { g.split("").forEach(function (r) { o[r] = [z + 0.625, 1.25]; z += 1.25; }); z += gapA; });
    for (var c = 9; c <= 44; c++) o[c > 26 ? String.fromCharCode(64 + c - 26) + (c - 26) : String.fromCharCode(64 + c)] = [Y.s[i++], 0.92];
    return o;
  }
  /** which bay every shelf of a rack stands in: "2a" / "2b" = the two halves of a bay (beside a stair) */
  function baysOf(rack, ground, n) {
    if ((rack === "K" || rack === "E5") && ground && n === 7) return ["1", "2a", "2b", "4", "5", "6", "7"];
    if (n === 5) return ["1", "2a", "5", "6", "7"];
    if (rack === "C") return n === 6 ? ["1", "2", "3", "4", "5", "7"] : ground ? ["1", "2", "3", "4", "5a", "5b", "7"] : null;
    if (n === 6) return ["1", "2a", "4", "5", "6", "7"];
    return null;
  }
  function bayAt(Y, b) { // → [middle, width] in metres from the left wall
    var n = parseInt(b, 10), x = n < 5 ? Y.left + (n - 1) * Y.bay : Y.right + (n - 5) * Y.bay, w = n === 4 ? 1.4 : Y.bay, h = b.slice(-1);
    if (h === "a") return [x + w / 4, w / 2 - 0.05];
    if (h === "b") return [x + w * 0.75, w / 2 - 0.05];
    return [x + w / 2, w - 0.09];
  }

  /** the building in metres: levels, one box (cell) for every shelf, loading areas and codes that are not on the location Excel */
  function plan(wh, stockCodes) {
    var C = listOf(wh), lv = {}, areas = [], other = {}, cells = {}, racks = {};
    Object.keys(C).forEach(function (code) {
      var x = C[code] || {};
      if (x.area) { areas.push({ code: code, x: x }); return; }
      if (!x.sec) { other[code] = 1; return; }
      var k = x.sec + "|" + x.lvl, v = lv[k] || (lv[k] = { key: k, sec: x.sec, lvl: x.lvl, name: (floorOf(x.sec) ? x.sec : "Ground") + " · Level " + x.lvl, f: floorOf(x.sec), list: [], h: 0 });
      var s = String(x.size || "").split("×").map(Number);
      v.list.push({ code: code, rack: x.rack || "?", shelf: x.shelf, h: num(s[2]) / 100 || num(x.cbm) / 3.3, // no size in the Excel: from its CBM
        len: num(s[0]), half: num(s[0]) === 135 || (wh === "mina" && num(s[0]) > 0 && num(s[0]) < 140), un: x.un });
      racks[x.rack || "?"] = 1;
    });
    stockCodes.forEach(function (c) { if (!C[c]) other[c] = 1; });
    var rl = Object.keys(racks).sort(function (a, b) { return rackKey(a) - rackKey(b) || nat(a, b); }), at = {}, half = Math.ceil(rl.length / 2);
    var SW = 2.71, D = 1.2, AISLE = 2.8, ROAD = 5, n = 0;
    Object.keys(lv).forEach(function (k) { var by = {}; lv[k].list.forEach(function (c) { (by[c.rack] = by[c.rack] || []).push(c); }); lv[k].by = by; Object.keys(by).forEach(function (r) { n = Math.max(n, by[r].length); }); });
    var L = n * SW, rows = 0;
    rl.forEach(function (r, i) {
      var b = i < half ? 0 : 1, j = b ? i - half : i, pair = Math.floor(j / 2); // racks stand back to back, an aisle after every second one
      at[r] = { b: b, x: b ? ROAD / 2 : -ROAD / 2 - L, z: pair * (2 * D + AISLE) + (j % 2) * D };
      rows = Math.max(rows, pair + 1);
    });
    var depth = rows * (2 * D + AISLE) - AISLE;
    rl.forEach(function (r) { at[r].z -= depth / 2; });
    var Y = LAY[wh], ra = Y && Y.racks(Y);
    if (Y && !(rl.every(function (r) { return ra[r]; }) && Object.keys(lv).every(function (k) { return Y.y[k]; }) && n <= Y.max)) Y = null; // another list than the drawing: the simple plan
    if (Y) depth = Y.len;
    var levels = Object.keys(lv).map(function (k) { return lv[k]; }).sort(function (a, b) { return a.f - b.f || nat(a.lvl, b.lvl); }), y = 0, lf = 0;
    var gr = levels.filter(function (v) { return !v.f; }); if (gr.length === 1) gr[0].name = "Ground floor";
    levels.forEach(function (v) {
      var hs = v.list.map(function (c) { return c.h; }).filter(function (h) { return h > 0; }).sort(function (a, b) { return a - b; });
      v.h = hs.length ? hs[Math.floor(hs.length / 2)] : 1.6;
      if (v.f !== lf) { y += 0.9; lf = v.f; }
      if (Y) { v.h = Y.y[v.key][1]; y = Y.y[v.key][0]; }
      v.y = y; y += v.h + 0.22;
      v.cells = [];
      Object.keys(v.by).forEach(function (r) {
        v.by[r].sort(function (a, b) { return nat(a.shelf, b.shelf); });
        var bays = Y && Y.bays(r, !v.f, v.by[r].length, v.by[r]);
        v.by[r].forEach(function (c, i) {
          var p = { code: c.code, rack: r, w: SW, d: D, h: v.h, x: at[r].x + i * SW + SW / 2, z: at[r].z + D / 2, un: c.un, cap: capOf(wh, c.code), lv: v };
          if (Y) {
            var q = Y.at(Y, bays[i]);
            p.w = c.half && q[1] > 1.4 ? q[1] / 2 : q[1]; p.d = ra[r][1]; p.x = q[0] - Y.wid / 2; p.z = Y.len / 2 - ra[r][0];
          }
          v.cells.push(p); cells[c.code] = p;
        });
      });
      delete v.by; delete v.list;
    });
    var W0 = Y ? Y.wid : 2 * L + ROAD, small = 0;
    // loading areas: painted on the floor in front (2 m high goods) – the ones of a mezzanine on its own floor
    var zg = depth / 2 + 5, zf = {}; // next free place on every floor
    areas.sort(function (a, b) { return num(b.x.cbm) - num(a.x.cbm); }).forEach(function (a) {
      var sg = a.code.split("-")[1] || "", f = floorOf(/^(m\d|gr)/i.test(sg) ? sg : a.x.lvl || "G"), v = levels.filter(function (q) { return q.f === f; })[0] || levels[0], s = num(a.x.cbm) / 2;
      var w = Math.min(W0, Math.max(3, Math.sqrt(s * 3.5))), d = Math.max(1.4, s / w), big = d > 6, st = zf[v.key] || (zf[v.key] = { x: -W0 / 2, z: zg });
      var p = { code: a.code, name: a.x.type || "Loading area", rack: "", area: true, w: w, d: d, h: 2, x: big ? 0 : st.x + w / 2, z: st.z + d / 2, cap: capOf(wh, a.code), lv: v };
      var ya = Y && Y.areas && Y.areas[a.code.split("-").slice(2).join("-")];
      if (ya) { var z1 = ra[ya[2][0]][0], z2 = ra[ya[2].slice(-1)][0]; p.w = ya[1]; p.d = z2 - z1 + 0.9; p.x = ya[0] - Y.wid / 2; p.z = Y.len / 2 - (z1 + z2) / 2; p.h = 2.7; }
      else if (Y && v.f && ra.E5) { p.w = 1.8; p.d = Math.min(17.6, s / 1.8); p.x = Y.road - Y.wid / 2; p.z = Y.len / 2 - ra.E5[0]; } // on the main aisle at E5
      else if (Y && big) { p.w = Y.wid - 2; p.d = 6; p.x = 0; p.z = Y.len / 2 - 3.4; p.h = 3; } // the staging area behind the gate
      else if (Y) { p.w = 1.35; p.d = 0.92; p.h = 1.8; p.x = -Y.wid / 2 + 2.5 + small++ * 2; p.z = Y.len / 2 - 7.2; }
      if (big) st.z += d + 2; else st.x += w + 2;
      v.cells.push(p); cells[a.code] = p;
    });
    // goods on codes that are not on the location Excel are shown too, on the floor behind – nothing may be missing
    var oc = Object.keys(other).filter(function (c) { return stockCodes.indexOf(c) >= 0; }).sort(nat);
    oc.forEach(function (c, i) {
      var per = Math.max(1, Math.floor(W0 / 3.2)), p = { code: c, rack: "", other: true, w: 2.6, d: 1.6, h: 2, x: -W0 / 2 + 1.3 + (i % per) * 3.2, z: -depth / 2 - 6 - Math.floor(i / per) * 2.6, cap: capOf(wh, c), lv: levels[0] };
      levels[0].cells.push(p); cells[c] = p;
    });
    var stairs = [];
    if (Y) {
      rl.forEach(function (r) { at[r] = { l: -Y.wid / 2 - 0.9, r: Y.wid / 2 + 0.9, z: Y.len / 2 - ra[r][0] }; });
      stairs = Y.stairs.map(function (t) { var q = Y.at(Y, String(t[1])); return { x: q[0] - Y.wid / 2, z: Y.len / 2 - ra[t[0]][0], w: q[1], d: ra[t[0]][1] - 0.1, up: t[2], back: Y.par ? 1 : -1, h: Y.y["M1|1"][0], h2: Y.y["M2|1"][0] }; });
    }
    var front = Y ? Y.len / 2 : Math.max.apply(null, [depth / 2 + 4].concat(levels[0].cells.map(function (c) { return c.z + c.d / 2; }))), back = oc.length ? depth / 2 + 6 + Math.ceil(oc.length / Math.max(1, Math.floor(W0 / 3.2))) * 2.6 : depth / 2 + 3;
    return { real: Y || null, stairs: stairs, road: Y ? Y.road - Y.wid / 2 : 0, levels: levels, cells: cells, racks: rl, at: at, L: L, W: W0, D: depth, top: y, front: front, back: back, nOther: oc.length };
  }

  // ------------------------------------------------------------------ stock on a day (the app's one stock engine)

  function stockOn(date) {
    var all;
    if (!date || date >= A.today()) all = live();
    else { var f = function (m) { return (m.date || "9999") <= date; }; all = EZInv.build((EZInv.notes() || []).filter(f), null, EZInv.trsAll().filter(f)); }
    var S = { by: {}, noLoc: 0, noN: 0, cust: {}, used: 0, cbm: 0, all: [] };
    all.forEach(function (b) {
      if (b.wh !== W.wh.id || !(b.qty > 1e-9)) return;
      var c = Math.max(num(b.cbm), 0), k = S.cust[b.cust] || (S.cust[b.cust] = { id: b.cust, name: b.custName || "Customer", cbm: 0, shelves: {}, noLoc: 0 });
      if (b.custName) k.name = b.custName;
      if (!b.loc) { S.noLoc += c; S.noN++; k.noLoc += c; return; }
      var rl = real(b.loc); if (rl !== b.loc) b = Object.assign({}, b, { loc: rl, loc0: b.loc }); // a copy: the stock itself is not touched
      if (!S.by[b.loc]) { S.by[b.loc] = []; S.used++; }
      S.by[b.loc].push(b); S.cbm += c; k.cbm += c; k.shelves[b.loc] = 1; S.all.push(b);
    });
    return S;
  }
  function firstDay() {
    var d = A.today();
    (EZInv.notes() || []).forEach(function (m) { if (m.warehouse === W.wh.id && m.date && m.date < d) d = m.date; });
    return d;
  }
  function custCol(id) {
    if (W.cols[id]) return W.cols[id];
    var h = 0; for (var j = 0; j < id.length; j++) h = (h * 31 + id.charCodeAt(j)) >>> 0;
    return "hsl(" + (h % 360) + ", 60%, 52%)";
  }
  function ageDays(b) { return b.first ? Math.max(0, gap(b.first, W.date || A.today())) : 0; }
  function ageCol(d) { return d < 30 ? "#2a9d8f" : d < 90 ? "#e9c46a" : d < 180 ? "#f4a261" : "#e63946"; }
  function expCol(d) { if (!d) return "#94a3b8"; var n = gap(A.today(), d); return n < 0 ? "#e63946" : n <= 30 ? "#fb8500" : n <= 90 ? "#e9c46a" : "#2a9d8f"; }
  function boxCol(q, p) { return W.mode === "age" ? ageCol(q.age) : W.mode === "exp" ? expCol(q.exp) : W.mode === "fill" ? fillCol(p) : custCol(q.cust); }
  function fillCol(p) { return p > 1.0001 ? "#ff2d3d" : p > 0.85 ? "#fb8500" : p > 0.5 ? "#e9c46a" : "#2a9d8f"; }

  // ------------------------------------------------------------------ drawing

  function cartons() { // stacked cartons, coloured per customer by the instance colour
    var c = document.createElement("canvas"); c.width = c.height = 256;
    var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 256, 256);
    for (var r = 0; r < 3; r++) for (var i = 0; i < 4; i++) {
      var x = i * 64, y = r * 85.4, k = 226 + ((r * 7 + i * 5) % 4) * 9;
      g.fillStyle = "rgb(" + k + "," + k + "," + k + ")"; g.fillRect(x + 1.5, y + 1.5, 61, 82.4);
      g.fillStyle = "rgba(0,0,0,.13)"; g.fillRect(x + 1.5, y + 37, 61, 8);
      g.fillStyle = "rgba(255,255,255,.95)"; g.fillRect(x + 36, y + 54, 19, 14);
      g.strokeStyle = "rgba(0,0,0,.42)"; g.lineWidth = 2.5; g.strokeRect(x + 1.2, y + 1.2, 61.6, 83);
    }
    var t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4; return t;
  }
  function label(txt, col, h, bg) {
    var c = document.createElement("canvas"), g = c.getContext("2d"), f = "800 60px system-ui, Arial, sans-serif";
    g.font = f; c.width = Math.ceil(g.measureText(txt).width) + 44; c.height = 84; g = c.getContext("2d"); g.font = f;
    if (bg) { g.fillStyle = bg; g.beginPath(); if (g.roundRect) g.roundRect(0, 0, c.width, 84, 18); else g.rect(0, 0, c.width, 84); g.fill(); }
    g.fillStyle = col; g.textBaseline = "middle"; g.fillText(txt, 22, 45);
    var t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.minFilter = T.LinearFilter;
    var s = new T.Sprite(new T.SpriteMaterial({ map: t, transparent: true, depthWrite: false })); s.scale.set(h * c.width / 84, h, 1); return s;
  }
  var tmp = null;
  function boxes(list, mat) { // [{x,y,z,w,h,d,c}] → one draw call
    if (!list.length) return null;
    tmp = tmp || new T.Object3D();
    var m = new T.InstancedMesh(W.cube, mat, list.length), col = new T.Color();
    list.forEach(function (b, i) {
      tmp.position.set(b.x, b.y, b.z); tmp.scale.set(b.w, b.h, b.d); tmp.updateMatrix(); m.setMatrixAt(i, tmp.matrix);
      if (b.c) { col.set(b.c); m.setColorAt(i, col); }
    });
    m.frustumCulled = false; return m;
  }
  function drop(o) { if (!o) return; if (o.parent) o.parent.remove(o); if (o.dispose) o.dispose(); }

  function building() {
    var P = W.P, S = W.scene;
    W.cube = new T.BoxGeometry(1, 1, 1);
    var lam = function (c, o) { return new T.MeshLambertMaterial(Object.assign({ color: c }, o || {})); };
    W.mat = { post: lam("#3f6fd8"), beam: lam("#ff8a1f"), deck: lam("#5b6680"), un: lam("#30343f"), lock: lam("#9b5de5"), free: lam("#27d17f", { emissive: "#0b5a35" }), mark: lam("#ff9f1c", { emissive: "#6b3a00" }),
      floor: lam("#7d8aa3", { transparent: true, opacity: 0.1, depthWrite: false }), area: lam("#ffcf33", { transparent: true, opacity: 0.32, depthWrite: false }),
      on: lam("#ffffff", { map: cartons() }), off: lam("#8b97ad", { transparent: true, opacity: 0.05, depthWrite: false }), wood: lam("#b98550"), ray: new T.MeshBasicMaterial({ color: "#7dd3fc", transparent: true, opacity: 0.4, depthWrite: false }) };
    var ground = new T.Mesh(new T.PlaneGeometry(P.W + 24, P.front + P.back + 24), lam("#1b2130")); ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.06, (P.front - P.back) / 2); S.add(ground);
    var grid = new T.GridHelper(Math.max(P.W, P.front + P.back) * 1.6, 60, "#3a4560", "#252d40"); grid.position.set(0, -0.04, 0); S.add(grid);
    var road = new T.Mesh(new T.PlaneGeometry(P.real ? P.real.aisle : 3.4, P.D + (P.real ? 0 : 6)), lam("#2b3449")); road.rotation.x = -Math.PI / 2; road.position.set(P.road, -0.03, 0);
    if (P.real) { // low outside walls with the gate, and the stairs
      var Y = P.real, X2 = Y.wid / 2, Z = Y.len / 2, wm = lam("#64748b", { transparent: true, opacity: 0.55 }), st = [], fw = [], x0 = -X2;
      Y.gates.concat([[Y.wid, Y.wid]]).forEach(function (g) { var a = g[0] - X2; fw.push({ x: (x0 + a) / 2, y: 0.6, z: Z, w: a - x0, h: 1.2, d: 0.2 }); x0 = g[1] - X2; });
      S.add(boxes([{ x: -X2, y: 0.6, z: 0, w: 0.2, h: 1.2, d: Y.len }, { x: X2, y: 0.6, z: 0, w: 0.2, h: 1.2, d: Y.len }, { x: 0, y: 0.6, z: -Z, w: Y.wid, h: 1.2, d: 0.2 }].concat(fw), wm));
      P.stairs.forEach(function (t) { [[0, t.h, t.up], [t.h, t.h2, t.up * t.back]].forEach(function (f) { for (var i = 0; i < 9; i++) st.push({ x: t.x + f[2] * (-t.w / 2 + t.w * (i + 0.5) / 9), y: f[0] + (f[1] - f[0]) * (i + 1) / 9 - 0.05, z: t.z, w: t.w / 9 + 0.04, h: 0.09, d: t.d }); }); });
      P.stairM = boxes(st, lam("#facc15")); S.add(P.stairM);
      Y.gates.forEach(function (g) { var gl = label("GATE", "#0b1220", 1.1, "#facc15"); gl.position.set((g[0] + g[1]) / 2 - X2, 1.2, Z + 3); S.add(gl); });
    }
    S.add(road);
    P.levels.forEach(function (v, i) {
      var g = v.g = new T.Group(); g.position.y = v.y; S.add(g);
      var deck = [], un = [], posts = [], beams = [], hit = [], cellsR = v.cells.filter(function (c) { return !c.area && !c.other; }), seen = {};
      cellsR.forEach(function (c) {
        (c.un ? un : deck).push({ x: c.x, y: 0, z: c.z, w: c.w - 0.06, h: 0.07, d: c.d });
        [-1, 1].forEach(function (s) {
          beams.push({ x: c.x, y: 0.02, z: c.z + s * c.d / 2, w: c.w, h: 0.13, d: 0.06 });
          [-1, 1].forEach(function (q) { var x = c.x + q * c.w / 2, z = c.z + s * (c.d / 2 - 0.03), k = x.toFixed(2) + "|" + z.toFixed(2); if (!seen[k]) { seen[k] = 1; posts.push({ x: x, y: v.h / 2 + 0.08, z: z, w: 0.09, h: v.h + 0.22, d: 0.09 }); } });
        });
      });
      v.rack = [boxes(deck, W.mat.deck), boxes(un, W.mat.un), boxes(posts, W.mat.post), boxes(beams, W.mat.beam)].filter(Boolean);
      v.rack.forEach(function (m) { g.add(m); });
      v.cells.forEach(function (c) { hit.push({ x: c.x, y: c.h / 2, z: c.z, w: c.w, h: c.h, d: c.d }); });
      v.hit = boxes(hit, W.mat.off); if (v.hit) { v.hit.visible = false; v.hit.userData.cells = v.cells; g.add(v.hit); }
      if (v.f && (!i || P.levels[i - 1].f !== v.f)) { // the mezzanine's own floor
        var zs = v.cells.map(function (c) { return c.z + c.d / 2; }), z1 = Math.max.apply(null, zs) + 1.5, z0 = -P.D / 2 - 1.5, fl = new T.Mesh(new T.BoxGeometry(P.W + 3, 0.18, z1 - z0), W.mat.floor);
        fl.position.set(0, -0.16, (z0 + z1) / 2); g.add(fl);
      }
      v.cells.filter(function (c) { return c.area; }).forEach(function (c) {
        var m = new T.Mesh(new T.BoxGeometry(c.w, 0.05, c.d), W.mat.area); m.position.set(c.x, 0.03, c.z); g.add(m);
        var t = label(c.name, "#ffe08a", c.w > 12 ? 2 : 0.9); t.position.set(c.x, P.real && c.w > 12 ? 4.6 : 0.9, P.real && c.w > 12 ? c.z : c.z + c.d / 2 + 0.4); g.add(t);
      });
      var nm = label(v.name, "#fff", 1, floorOf(v.sec) ? "rgba(200,16,46,.92)" : "rgba(37,99,235,.92)"); nm.position.set(-P.W / 2 - (P.real ? 6.5 : 5.5), v.h / 2, P.D / 2 - (P.real ? 6 : 1)); g.add(nm);
      v.goods = new T.Group(); g.add(v.goods);
    });
    P.racks.forEach(function (r) { var a = P.at[r]; if (P.real) { [a.l, a.r].forEach(function (x) { var t = label(r, "#cfe0ff", 0.95); t.position.set(x, 1.7, a.z); P.levels[0].g.add(t); }); return; } var s = label(r, "#cfe0ff", 1.15); s.position.set(a.x + (a.b ? P.L + 1.1 : -1.1), 1.2, a.z + 0.6); P.levels[0].g.add(s); });
    if (P.nOther) { var o = label(X ? "Other places" : "Which shelf? See the list", "#ffd0a6", 1.5, "rgba(120,53,15,.9)"); o.position.set(0, 4, -P.D / 2 - 6); P.levels[0].g.add(o); }
    W.beam = new T.Mesh(new T.CylinderGeometry(0.9, 0.9, 60, 20, 1, true), new T.MeshBasicMaterial({ color: "#7dd3fc", transparent: true, opacity: 0.28, side: T.DoubleSide, depthWrite: false })); W.beam.visible = false; S.add(W.beam);
    W.box = new T.LineSegments(new T.EdgesGeometry(W.cube), new T.LineBasicMaterial({ color: "#ffffff" })); W.box.visible = false; S.add(W.box);
  }

  function hitB(b) { // does this batch belong to what was searched / tapped?
    var f = W.find; if (!f) return true;
    if (f.k === "fn") return f.f(b); // a question to the warehouse (talk.js)
    if (f.k === "cust") return b.cust === f.v;
    if (f.k === "item") return norm(b.desc) === f.v;
    return norm([b.desc, b.sku, b.custName, b.loc].concat(b.pids || []).join(" ")).indexOf(f.v) >= 0;
  }
  function goods(fresh) {
    var S = W.S, dropped = [], rays = [], free = W.mode === "free", mk = W.marks, ghost = !!W.find || free || !!mk;
    W.hits = {};
    W.P.levels.forEach(function (v) {
      (v.meshes || []).forEach(drop); v.meshes = [];
      var on = [], off = [], wood = [], frees = [], locks = [], marks = [], deckY = 0.05;
      v.cells.forEach(function (c) {
        var l = S.by[c.code], lk = !c.area && !c.other && lockOf(W.wh.id, c.code);
        if (lk && !W.find) locks.push({ x: c.x, y: 0.06, z: c.z, w: c.w - 0.1, h: 0.08, d: c.d + 0.12 });
        if (mk && mk[c.code]) marks.push({ x: c.x, y: c.h / 2, z: c.z, w: c.w - 0.3, h: c.h * 0.72, d: c.d - 0.2 });
        if (!l) { if (free && !(W.fit > c.cap + 1e-9) && !lk && !c.un && !c.area && !c.other) frees.push({ x: c.x, y: c.h / 2, z: c.z, w: c.w - 0.3, h: c.h * 0.72, d: c.d - 0.2 }); return; }
        var by = {}, tot = 0;
        l.forEach(function (b) { var q = by[b.cust] || (by[b.cust] = { cust: b.cust, cbm: 0, hit: false, age: 0 }); q.cbm += Math.max(num(b.cbm), 0); q.age = Math.max(q.age, ageDays(b)); if (b.exp && (!q.exp || b.exp < q.exp)) q.exp = b.exp; if (W.find && hitB(b)) q.hit = true; });
        var ps = Object.keys(by).map(function (k) { return by[k]; }); ps.forEach(function (q) { tot += q.cbm; });
        var p = X ? 0.62 : c.cap > 0 ? tot / c.cap : 0.3, h = Math.max(0.16, Math.min(1, p)) * (c.h - 0.22), w = c.w - 0.24, d = c.d - 0.1, x0 = c.x - w / 2, isNew = fresh && fresh[c.code];
        if (c.area && Math.max(c.w, c.d) > 4) { // a loading area: pallets standing on the floor, one for about 1.6 CBM
          var nx = Math.floor(c.w / 1.5), nz = Math.floor(c.d / 1.5), slots = nx * nz, i = 0, one = Math.max(1.6, tot / slots), ph = Math.min(2.6, one / 1.5);
          ps.forEach(function (q) { for (var n = Math.max(1, Math.round(q.cbm / one)); n > 0 && i < slots; n--, i++) {
            var pb = { x: c.x - c.w / 2 + 0.75 + (i % nx) * 1.5, y: deckY + ph / 2, z: c.z - c.d / 2 + 0.75 + Math.floor(i / nx) * 1.5, w: 1.2, h: ph, d: 1.2, c: boxCol(q, p) };
            if (W.find ? q.hit : !free && !mk) { on.push(pb); if (W.find) W.hits[c.code] = c; } else off.push(pb);
          } });
          return;
        }
        wood.push({ x: c.x, y: deckY + 0.06, z: c.z, w: w, h: 0.12, d: d });
        ps.forEach(function (q) { // two customers on one shelf stand side by side, by their CBM
          var pw = ps.length > 1 ? w * (tot > 0 ? 0.12 + (1 - 0.12 * ps.length) * q.cbm / tot : 1 / ps.length) : w;
          var bx = { x: x0 + pw / 2, y: deckY + 0.12 + h / 2, z: c.z, w: Math.max(0.1, pw - 0.05), h: h, d: d, c: boxCol(q, p) };
          x0 += pw;
          if (W.find ? q.hit : !free && !mk) { on.push(bx); if (W.find) W.hits[c.code] = c; if (isNew) dropped.push({ v: v, b: bx, c: c }); } else off.push(bx);
        });
      });
      if (ghost) wood = [];
      var put = function (l, m) { var x = boxes(l, m); if (x) { v.goods.add(x); v.meshes.push(x); } };
      put(on.filter(function (b) { return !dropped.some(function (d) { return d.b === b; }); }), W.mat.on); put(off, W.mat.off); put(wood, W.mat.wood); put(frees, W.mat.free); put(marks, W.mat.mark); if (W.talk) rays.push([put, v.cells.filter(function (c) { return mk ? mk[c.code] : W.hits[c.code]; }).slice(0, 60).map(function (c) { return { x: c.x, y: 16, z: c.z, w: 0.7, h: 32, d: 0.7 }; })]); put(locks, W.mat.lock);
    });
    if (rays.reduce(function (n, r) { return n + r[1].length; }, 0) > 1) rays.forEach(function (r) { r[0](r[1], W.mat.ray); }); // a beam of light over every place that answers a question
    ["post", "beam", "deck", "un", "lock"].forEach(function (k) { var m = W.mat[k], g = (ghost || !!X) && k !== "lock"; m.transparent = g; m.opacity = !g ? 1 : ghost ? 0.045 : 0.2; /* a customer: the plain shelves are see-through, so their own goods stand out */ m.depthWrite = !g; m.needsUpdate = true; });
    dropped.forEach(function (d, i) { // a new Goods IN lands on its shelf
      var m = new T.Mesh(W.cube, W.mat.on.clone()); m.material.color.set(d.b.c); m.scale.set(d.b.w, d.b.h, d.b.d); m.position.set(d.b.x, d.b.y + 26, d.b.z); d.v.goods.add(m); d.v.meshes.push(m);
      W.anim.push({ t: -i * 0.25, d: 1.5, f: function (k) { m.position.y = d.b.y + 26 * Math.pow(1 - k, 3); } });
    });
    W.wake = Date.now() + 400;
  }

  // ------------------------------------------------------------------ camera (one finger turns, two fingers zoom and move, wheel zooms)

  function home() {
    var P = W.P, r = Math.max(P.W, P.D * 0.8) * (W.cam.aspect < 1 ? 2.8 : 1.32) + 12;
    if (P.real) return Object.assign({}, W.cam.aspect < 1 ? P.real.cam.p : P.real.cam.l);
    return { x: 0, y: P.top * 0.4 - (W.cam.aspect < 1 ? 3 : 0), z: (P.front - P.back) / 2, r: r, a: W.cam.aspect < 1 ? 0.32 : 0.62, p: 0.98 };
  }
  function fly(g) { Object.assign(W.goal, g); W.tour = false; mark(); W.wake = Date.now() + 2500; }
  function flyTo(list) {
    if (!list.length) return;
    var a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9];
    list.forEach(function (c) { var y = c.lv.g.position.y + c.h / 2; [c.x, y, c.z].forEach(function (v, i) { a[i] = Math.min(a[i], v); b[i] = Math.max(b[i], v); }); });
    var sp = Math.max(b[0] - a[0], (b[1] - a[1]) * 2, b[2] - a[2]);
    fly({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, z: (a[2] + b[2]) / 2, r: Math.max(17, sp * (W.cam.aspect < 1 ? 1.9 : 1.2) + 9), a: list.length === 1 ? 0.3 : 0.62, p: W.P.real ? (list.length === 1 ? 0.42 : 0.86) : list.length === 1 ? 0.95 : 0.98 });
  }
  function controls(cv) {
    var pt = {}, moved = 0, lastD = 0, lastM = null;
    var ids = function () { return Object.keys(pt); };
    var pan = function (dx, dy) { var g = W.goal, k = g.r / cv.clientHeight * 0.95; g.x -= (dx * Math.cos(g.a) + dy * Math.sin(g.a)) * k; g.z -= (-dx * Math.sin(g.a) + dy * Math.cos(g.a)) * k; var m = Math.max(W.P.W, W.P.D); g.x = Math.max(-m, Math.min(m, g.x)); g.z = Math.max(-m, Math.min(m, g.z)); };
    var zoom = function (f) { W.goal.r = Math.max(5, Math.min(home().r * 1.6, W.goal.r * f)); };
    cv.addEventListener("pointerdown", function (ev) { try { cv.setPointerCapture(ev.pointerId); } catch (x) {} pt[ev.pointerId] = { x: ev.clientX, y: ev.clientY }; if (ids().length === 1) moved = 0; else moved = 99; lastD = 0; lastM = null; if (W.tour) { W.tour = false; mark(); } });
    cv.addEventListener("pointermove", function (ev) {
      var p = pt[ev.pointerId]; if (!p) return;
      var dx = ev.clientX - p.x, dy = ev.clientY - p.y; p.x = ev.clientX; p.y = ev.clientY; moved += Math.abs(dx) + Math.abs(dy);
      var l = ids(); W.wake = Date.now() + 1200;
      if (l.length === 1) { if (ev.buttons === 2 || ev.shiftKey) pan(dx, dy); else if (moved > 5) { W.goal.a -= dx * 0.0065; W.goal.p = Math.max(0.12, Math.min(1.5, W.goal.p - dy * 0.005)); } return; }
      var a = pt[l[0]], b = pt[l[1]], d = Math.hypot(a.x - b.x, a.y - b.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (lastD) { if (d > 0) zoom(lastD / d); pan(m.x - lastM.x, m.y - lastM.y); }
      lastD = d; lastM = m;
    });
    var up = function (ev) { var had = pt[ev.pointerId]; delete pt[ev.pointerId]; lastD = 0; if (had && ev.type === "pointerup" && !ids().length && moved < 9) tap(ev); };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("wheel", function (ev) { ev.preventDefault(); W.tour = false; mark(); zoom(ev.deltaY > 0 ? 1.12 : 0.89); W.wake = Date.now() + 1200; }, { passive: false });
    cv.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });
  }
  function tap(ev) {
    var r = W.cv.getBoundingClientRect(), v = new T.Vector2((ev.clientX - r.left) / r.width * 2 - 1, 1 - (ev.clientY - r.top) / r.height * 2), rc = new T.Raycaster();
    rc.setFromCamera(v, W.cam);
    var hs = rc.intersectObjects(W.P.levels.filter(function (l) { return l.g.visible && l.hit; }).map(function (l) { return l.hit; }), false)
      .map(function (h) { return h.object.userData.cells[h.instanceId]; }).filter(Boolean);
    var c = W.find ? hs.filter(function (x) { return W.hits[x.code]; })[0] : W.mode === "free" ? hs.filter(function (x) { return !W.S.by[x.code]; })[0] : hs.filter(function (x) { return W.S.by[x.code]; })[0]; // goods first: empty shelves in front are see-through
    if (X) { pick(c && W.S.by[c.code] ? c : null); return; } // a customer can only open their own shelves
    pick(c || hs.filter(function (x) { return !x.area || W.S.by[x.code]; })[0] || hs[0] || null);
  }
  function pick(c, go) { W.sel = c; info(); place(); if (c && go) flyTo([c]); W.wake = Date.now() + 1500; }
  function place() {
    var c = W.sel; W.box.visible = W.beam.visible = !!(c && c.lv.g.visible);
    if (!c) return;
    var y = c.lv.g.position.y; W.box.position.set(c.x, y + c.h / 2, c.z); W.box.scale.set(c.w + 0.08, c.h + 0.1, c.d + 0.12); W.beam.position.set(c.x, y + 30, c.z);
  }

  function loop() {
    if (!W) return;
    if (!onPage() || !can()) { close(); return; }
    W.raf = requestAnimationFrame(loop);
    var now = performance.now(), dt = Math.min(0.1, (now - W.t) / 1000); W.t = now;
    if (document.hidden) return;
    var k = 1 - Math.pow(0.0025, dt), c = W.cur, g = W.goal, live = W.tour || W.talk || W.anim.length || W.sel || W.find || Date.now() < W.wake;
    if (W.tour) g.a += dt * 0.16;
    ["x", "y", "z", "r", "a", "p"].forEach(function (q) { c[q] += (g[q] - c[q]) * k; if (Math.abs(g[q] - c[q]) > 0.002) live = true; });
    W.P.levels.forEach(function (v, i) { var ty = v.y + (W.lift ? i * 7 : 0), d = ty - v.g.position.y; if (Math.abs(d) > 0.004) { v.g.position.y += d * k; live = true; } });
    W.anim = W.anim.filter(function (a) { a.t += dt; if (a.t >= 0) a.f(Math.min(1, a.t / a.d)); return a.t < a.d; });
    if (!live) return;
    var pulse = 0.5 + 0.5 * Math.sin(now / 260);
    W.mat.on.emissive.setScalar(W.find ? 0.02 + 0.1 * pulse : 0); if (W.talk) { W.mat.ray.opacity = 0.12 + 0.2 * pulse; W.mat.free.emissive.setRGB(0.03, 0.16 + 0.3 * pulse, 0.1); W.mat.mark.emissive.setRGB(0.25 + 0.3 * pulse, 0.12 + 0.12 * pulse, 0); } W.beam.material.opacity = 0.16 + 0.2 * pulse; place();
    W.cam.position.set(c.x + c.r * Math.sin(c.p) * Math.sin(c.a), c.y + c.r * Math.cos(c.p), c.z + c.r * Math.sin(c.p) * Math.cos(c.a)); W.cam.lookAt(c.x, c.y, c.z);
    W.ren.render(W.scene, W.cam); W.frames++;
    if (dt < 0.1) { W.slow = W.slow * 0.95 + dt * 0.05; if (W.slow > 0.05 && W.px > 1 && W.frames > 40) { W.px = 1; W.ren.setPixelRatio(1); W.slow = 0.02; } } // an older phone: fewer pixels, same picture
  }
  function size() { if (!W || !W.ren) return; var w = W.el.clientWidth, h = W.el.clientHeight; W.ren.setSize(w, h, false); W.cam.aspect = w / Math.max(1, h); W.cam.updateProjectionMatrix(); W.wake = Date.now() + 500; }

  // ------------------------------------------------------------------ screen on top of the picture

  function q(s) { return W.el.querySelector(s); }
  function skin() {
    var modes = X ? [["cust", "📦 My items"]].concat(X.exp ? [["exp", "📅 Expiry"]] : [], [["age", "⏳ Time in store"]]) : [["cust", "🎨 Customers"], ["free", "🟢 Free"], ["fill", "📦 How full"], ["age", "⏳ Age"]];
    return '<canvas class="w3-cv"></canvas><div class="w3-top"><button class="w3-b" data-w3="close" aria-label="Close">✕</button><div class="w3-ti"><b>' + e(W.wh.name) + ' 3D</b><small class="w3-live"></small></div>' + "" +
      '<div class="w3-s"><input type="search" class="w3-q" placeholder="' + (X ? (window.EZ_I18N && EZ_I18N.lang === "ar" ? EZ_I18N.tr("Find your item, pallet or shelf") : "Find your item, pallet or shelf") : "Find a customer, item, pallet or shelf") + '" autocomplete="off"><div class="w3-sg"></div></div></div>' +
      (whs().length > 1 ? '<div class="w3-row w3-wh">' + whs().map(function (w) { return '<button data-w3="gowh" data-v="' + e(w.id) + '">🏭 ' + e(w.name) + "</button>"; }).join("") + "</div>" : "") +
      '<div class="w3-k"></div><div class="w3-row w3-m">' + modes.map(function (m) { return '<button data-w3="mode" data-v="' + m[0] + '">' + m[1] + "</button>"; }).join("") + "</div>" +
      '<div class="w3-row w3-l"><button data-w3="lv" data-v="">All floors</button>' + W.P.levels.map(function (v) { return '<button data-w3="lv" data-v="' + e(v.key) + '">' + e(v.name) + "</button>"; }).join("") + "</div>" +
      '<div class="w3-side"><button class="w3-b" data-w3="tour" aria-label="Turn by itself">🎬</button><button class="w3-b" data-w3="lift" aria-label="Lift the floors apart">↕</button>' + (X ? "" : '<button class="w3-b" data-w3="time" aria-label="Go back in time">⏪</button>') + '<button class="w3-b" data-w3="home" aria-label="Whole warehouse">⌂</button></div>' +
      '<div class="w3-bot"><div class="w3-i"></div><div class="w3-t" hidden><button class="w3-b" data-w3="play" aria-label="Play">▶</button><input type="range" class="w3-r" min="0" step="1"><b class="w3-d"></b></div><div class="w3-g"></div>' +
      '<div class="w3-n"></div></div>';
  }
  function mark() {
    if (!W || !W.el) return;
    [].forEach.call(W.el.querySelectorAll("[data-w3]"), function (b) {
      var k = b.getAttribute("data-w3"), v = b.getAttribute("data-v");
      b.classList.toggle("on", k === "mode" ? v === W.mode : k === "lv" ? v === W.lv : k === "tour" ? W.tour : k === "gowh" ? v === W.wh.id : k === "lift" ? W.lift : k === "time" ? !q(".w3-t").hidden : k === "cust" ? !!(W.find && W.find.k === "cust" && W.find.v === v) : false);
    });
  }
  function panel() {
    var S = W.S, P = W.P, sh = Object.keys(P.cells).filter(function (c) { return !P.cells[c].area && !P.cells[c].other; }), used = sh.filter(function (c) { return S.by[c]; }).length;
    var closed = sh.filter(function (c) { return !S.by[c] && (P.cells[c].un || lockOf(W.wh.id, c)); }).length;
    var kp = [[n1(S.cbm), "CBM in place"], [used + " / " + sh.length, "shelves used"], [sh.length - used - closed, "free shelves"], [Object.keys(S.cust).length, "customers"]];
    if (X) { var nc = Object.keys(S.cust).length, ns = Object.keys(S.by).length; kp = (X.vol ? [[n1(S.cbm), "CBM on shelves"]] : []).concat([[ns, ns === 1 ? "place" : "places"], [nc, nc === 1 ? "item" : "items"]]); }
    q(".w3-k").innerHTML = kp.map(function (k) { return "<div><b>" + k[0] + "</b><small>" + k[1] + "</small></div>"; }).join("");
    q(".w3-live").innerHTML = W.date ? "⏪ " + e(A.fmtDate(W.date)) + " – not today" : '<i class="w3-dot"></i>' + (X ? "<span>Updated</span> " + e(new Date(X.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })) : "LIVE");
    q(".w3-live").classList.toggle("past", !!W.date);
    var cl = Object.keys(S.cust).map(function (k) { return S.cust[k]; }).sort(function (a, b) { return b.cbm - a.cbm || nat(a.name, b.name); });
    q(".w3-g").innerHTML = W.mode === "age" ? [["#2a9d8f", "Under 30 days"], ["#e9c46a", "30–89 days"], ["#f4a261", "90–179 days"], ["#e63946", "180 days and more"]].map(lg).join("") :
      W.mode === "exp" ? [["#e63946", "Expired"], ["#fb8500", "Within 30 days"], ["#e9c46a", "Within 90 days"], ["#2a9d8f", "Later"], ["#94a3b8", "No expiry date"]].map(lg).join("") :
      W.mode === "fill" ? [["#2a9d8f", "Up to 50 % full"], ["#e9c46a", "50–85 %"], ["#fb8500", "85–100 %"], ["#ff2d3d", "Over the limit"]].map(lg).join("") :
      W.mode === "free" ? [["#27d17f", "Free shelf"], ["#9b5de5", "Locked / booked"]].map(lg).join("") :
      cl.map(function (c) { return '<button data-w3="cust" data-v="' + e(c.id) + '"><i style="background:' + custCol(c.id) + '"></i>' + (X ? '<span data-notr>' + e(c.name) + "</span>" : e(c.name)) + (X && !X.vol ? "" : "<small>" + (c.cbm > 0 ? n1(c.cbm) + " CBM" : "no shelf") + "</small>") + "</button>"; }).join("") || (X ? "<span>No goods here now</span>" : "<span>No goods in " + e(W.wh.name) + " on this day</span>");
    if (X) q(".w3-n").innerHTML = "<span>Only your goods are shown. The other shelves are plain.</span>" + (S.noN ? " <b>Some of your goods are not on a shelf yet.</b>" : ""); else
    q(".w3-n").innerHTML = (P.real ? "Racks from your drawing" : "Rack positions are a first guess") + (S.noN ? " · <b>" + n1(S.noLoc) + " CBM not on a shelf yet – not drawn</b>" : "");
    var od = oddCodes(); if (!X && od.un.length + od.ok.length) q(".w3-n").innerHTML += ' <button data-w3="codes"' + (od.un.length ? ' class="bad"' : "") + ">📋 " + (od.un.length ? od.un.length + " shelf code" + (od.un.length > 1 ? "s" : "") + " to check" : "Shelf codes") + "</button>";
    mark(); info();
  }
  function lg(x) { return '<span><i style="background:' + x[0] + '"></i>' + x[1] + "</span>"; }
  function info() {
    var el = q(".w3-i"), c = W.sel, f = W.find, h = "";
    if (c) {
      var l = (W.S.by[c.code] || []).slice().sort(function (a, b) { return nat(a.custName, b.custName) || nat(a.desc, b.desc); }), t = l.reduce(function (s, b) { return s + Math.max(num(b.cbm), 0); }, 0), lk = lockOf(W.wh.id, c.code);
      h = '<div class="w3-ih"><b>' + e(c.code) + "</b><span" + (!X && t > c.cap + 1e-6 ? ' class="bad"' : "") + ">" + (X ? (X.vol ? n3(t) + " CBM" : "") : n3(t) + " of " + n3(c.cap) + " CBM") + '</span><button data-w3="unsel" aria-label="Close">✕</button></div>' +
        (lk ? '<p class="w3-lk">🔒 Booked for ' + e(lk.cname || lk.custName || "a customer") + "</p>" : "") + (c.un ? '<p class="w3-lk">⛔ Closed shelf</p>' : "") +
        (l.length ? '<div class="w3-il">' + l.map(function (b) { return '<div><i style="background:' + custCol(b.cust) + '"></i><span><b>' + (X ? '<span data-notr>' + e(b.desc || "") + "</span>" : e(b.custName || "Customer")) + "</b><small>" + (X ? xline(b) : e(b.desc || "")) + "</small></span><span><b>" + e(EZInv.fq(b.qty, b.per)) + " " + e(pkg(b.pkg)) + "</b><small>" + (X && !X.vol ? "" : n3(Math.max(num(b.cbm), 0)) + " CBM · ") + ageDays(b) + " days</small></span></div>"; }).join("") + "</div>" :
          '<p class="w3-em">Empty' + (lk || c.un ? "" : " – free for new goods") + "</p>") +
        (W.date || X || !A.hasWh() ? "" : links(c.code, l));
    } else if (f) {
      var k = f.k === "cust" ? W.S.cust[f.v] : null, ls = Object.keys(W.hits), v = 0;
      W.S.all.forEach(function (b) { if (hitB(b)) v += Math.max(num(b.cbm), 0); });
      h = '<div class="w3-ih"><b>' + e(f.t) + "</b><span>" + ls.length + " place" + (ls.length === 1 ? "" : "s") + (X && !X.vol ? "" : " · " + n3(v) + " CBM") + '</span><button data-w3="unfind" aria-label="Close">✕</button></div>' + (k && k.noLoc > 0 ? '<p class="w3-lk">+ ' + n3(k.noLoc) + " CBM not on a shelf yet</p>" : "") + (ls.length ? "" : '<p class="w3-em">Nothing on the shelves' + (W.date ? " on this day" : "") + "</p>");
    }
    el.innerHTML = h; el.hidden = !h; W.el.classList.toggle("w3-shelf", !!c && c.code !== W.talkPick);
  }
  /** the shelf page works with the code written on the goods, so goods with another spelling get their own button */
  function links(code, l) {
    var o = {}; l.forEach(function (b) { o[b.loc0 || code] = 1; });
    var k = Object.keys(o); if (!k.length) k = [code];
    return (l.some(function (b) { return b.loc0; }) ? '<p class="w3-wr">Written on the goods as ' + k.filter(function (c) { return c !== code; }).map(function (c) { return "<b>" + e(c) + "</b>"; }).join(", ") + "</p>" : "") +
      k.map(function (c) { return '<a class="w3-go" href="#/scan/loc/' + encodeURIComponent(W.wh.id) + "/" + encodeURIComponent(c) + '">' + (k.length > 1 ? "Open " + e(c) : "Open this shelf") + " →</a>"; }).join("");
  }
  /** codes in the stock that are not written like the location Excel: ok = the app knows the shelf, un = a person has to say which one */
  function oddCodes() {
    var o = {};
    W.S.all.forEach(function (b) { var c = W.P.cells[b.loc], k = b.loc0 || (c && c.other ? b.loc : ""); if (k) (o[k] = o[k] || { code: k, to: b.loc0 ? b.loc : "", l: [] }).l.push(b); });
    var all = Object.keys(o).sort(nat).map(function (k) { return o[k]; });
    return { ok: all.filter(function (x) { return x.to; }), un: all.filter(function (x) { return !x.to; }) };
  }
  /** "Rack S on this level has shelves 001 – 012" */
  function hint(code) {
    var k = keyOf(code).split(" "), n = k.pop(), l = Object.keys(W.idx.k).filter(function (x) { return /^\d+$/.test(n) && x.slice(0, x.lastIndexOf(" ")) === k.join(" "); }).map(function (x) { return W.idx.k[x]; }).sort(nat);
    return l.length ? "This rack has " + l[0] + " to " + l[l.length - 1].split("-").pop() : "Not on the location Excel";
  }
  function gtxt(b) { return (b.custName || "Customer") + " · " + (b.desc || "") + " · " + EZInv.fq(b.qty, b.per) + " " + pkg(b.pkg) + " · " + n3(Math.max(num(b.cbm), 0)) + " CBM"; }
  function codeSheet() {
    var d = oddCodes(), wh = W.wh, go = function (c) { return '<a class="btn small" data-close-go href="#/scan/loc/' + encodeURIComponent(wh.id) + "/" + encodeURIComponent(c) + '">Open →</a>'; };
    var row = function (x) { return '<div class="w3c-r"><div><b>' + e(x.code) + "</b>" + (x.to ? ' → <b class="w3c-ok">' + e(x.to) + "</b>" : '<small class="w3c-h">' + e(hint(x.code)) + "</small>") + x.l.slice(0, 4).map(function (b) { return "<small>" + e(gtxt(b)) + "</small>"; }).join("") + (x.l.length > 4 ? "<small>+ " + (x.l.length - 4) + " more</small>" : "") + "</div>" + (A.hasWh() ? go(x.code) : "") + "</div>"; };
    var text = ["Shelf codes to check – " + wh.name].concat(d.un.map(function (x) { return "\n" + x.code + " (" + hint(x.code) + ")\n" + x.l.map(function (b) { return "  " + gtxt(b); }).join("\n"); })).join("\n");
    A.sheet('<div data-notr><h2>📋 Shelf codes · ' + e(wh.name) + "</h2>" +
      (d.un.length ? "<h3>⚠ Which shelf is it? (" + d.un.length + ")</h3><p>These codes are not in the location Excel, so the goods stand behind the racks. Look where the goods really are, then open the code and use ⇄ Move goods to the right shelf.</p>" + d.un.map(row).join("") +
        '<div class="btn-row"><button class="btn" id="w3c-share">↗ Send this list</button></div>' : "<p>✅ Every shelf code is known.</p>") +
      (d.ok.length ? "<h3>✅ Put on the right shelf (" + d.ok.length + ")</h3><p>Written a little differently from the Excel, but it can only be this shelf. Nothing in the stock was changed.</p>" + d.ok.map(row).join("") : "") +
      '<div class="btn-row"><button class="btn primary" data-close>Close</button></div></div>', function (el, shut) {
      var s = el.querySelector("#w3c-share"); if (s) s.onclick = function () { if (navigator.share) navigator.share({ text: text }).catch(function () {}); else window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank"); };
      el.querySelectorAll("[data-close-go]").forEach(function (a) { a.addEventListener("click", function () { shut(); }); });
    });
  }
  function xline(b) { return '<span data-notr>' + e([b.sku, (b.pids || []).join(", ")].filter(Boolean).join(" · ")) + "</span>" + (X.exp && b.exp ? " <span>Expiry</span> " + e(A.fmtDate(b.exp)) : ""); }
  function suggest(v) {
    var t = norm(v), out = [], S = W.S, it = {};
    if (t.length > 1) {
      Object.keys(S.cust).forEach(function (k) { if (norm(S.cust[k].name).indexOf(t) >= 0) out.push(["cust", k, S.cust[k].name, X ? "Item" : "Customer"]); });
      Object.keys(X ? S.by : W.P.cells).some(function (c) { if (norm(c).indexOf(t) >= 0) out.push(["loc", c, c, S.by[c] ? "Shelf" : "Shelf · empty"]); return out.length > 7; });
      if (X) S.all.forEach(function (b) { if (b.sku && norm(b.sku).indexOf(t) >= 0 && !it[b.cust]) { it[b.cust] = 1; out.push(["cust", b.cust, b.sku + " · " + b.desc, "Item"]); } }); // a customer: every item has its own colour
      else S.all.forEach(function (b) { if (norm([b.desc, b.sku].join(" ")).indexOf(t) >= 0 && !it[norm(b.desc)]) { it[norm(b.desc)] = 1; out.push(["item", norm(b.desc), b.desc, "Item"]); } });
      S.all.forEach(function (b) { if (b.loc0 && !it["l:" + b.loc0] && norm(b.loc0).indexOf(t) >= 0) { it["l:" + b.loc0] = 1; out.push(["loc", b.loc, b.loc0, "Shelf " + b.loc]); } });
      S.all.forEach(function (b) { (b.pids || []).forEach(function (p) { if (norm(p).indexOf(t) >= 0) out.push(["loc", b.loc, p, "Pallet on " + b.loc]); }); });
    }
    q(".w3-sg").innerHTML = t.length < 2 ? "" : out.slice(0, 9).map(function (x) { return '<button data-w3="sg" data-k="' + x[0] + '" data-v="' + e(x[1]) + '" data-t="' + e(x[2]) + '"><b>' + e(x[2]) + "</b><small>" + e(x[3]) + "</small></button>"; }).join("") || "<span>Not found in " + e(W.wh.name) + "</span>";
  }
  function find(f) { W.find = f; W.marks = null; W.fit = 0; W.sel = null; if (f && W.mode === "free") W.mode = "cust"; if (f && W.lv) level(""); goods(); place(); panel(); if (f) flyTo(Object.keys(W.hits).map(function (k) { return W.hits[k]; })); else fly(home()); }
  function level(v) { W.lv = v; W.P.levels.forEach(function (l) { l.g.visible = !v || l.key === v; }); if (W.sel && !W.sel.lv.g.visible) { W.sel = null; info(); } place(); mark(); W.wake = Date.now() + 500; }
  function setDate(d) { W.date = d && d < A.today() ? d : ""; W.S = stockOn(W.date); goods(); panel(); q(".w3-d").textContent = W.date ? A.fmtDate(W.date) : "Today"; }
  function play(on) {
    clearInterval(W.pl); W.pl = null;
    var r = q(".w3-r"), b = q('[data-w3="play"]'); b.textContent = on ? "⏸" : "▶";
    if (!on) return;
    if (num(r.value) >= num(r.max)) r.value = 0;
    var st = Math.max(1, Math.round(num(r.max) / 80));
    setDate(plus(W.d0, num(r.value)));
    W.pl = setInterval(function () { if (!W) return; if (document.hidden) return; r.value = Math.min(num(r.max), num(r.value) + st); setDate(plus(W.d0, num(r.value))); if (num(r.value) >= num(r.max)) play(false); }, 380);
  }

  // ------------------------------------------------------------------ open / new data / close

  function engine() {
    if (window.THREE) return Promise.resolve(window.THREE);
    return engine.p || (engine.p = new Promise(function (ok, no) {
      var s = document.createElement("script"); s.src = "vendor/three.min.js"; s.onload = function () { ok(window.THREE); }; s.onerror = function () { engine.p = null; s.remove(); no(new Error("The 3D part could not be loaded. Check the internet and open the page again.")); };
      document.head.appendChild(s);
    }));
  }
  function msg(t) { var m = document.getElementById("w3-msg"); if (m) m.innerHTML = t; }
  function sig() { // what decides the picture: changes → draw again
    return JSON.stringify(live().filter(function (b) { return b.wh === W.wh.id && b.qty > 1e-9; }).map(function (b) { return [b.key, b.custName, Math.round(b.qty * 1e4), Math.round(b.cbm * 1e4), b.pids]; }));
  }
  function colours() {
    W.cols = {};
    if (X) { var cn = {}; live().forEach(function (b) { cn[b.cust] = (cn[b.cust] || 0) + 1; }); Object.keys(cn).sort(function (a, b) { return cn[b] - cn[a] || nat(a, b); }).forEach(function (k, i) { if (PAL[i]) W.cols[k] = PAL[i]; }); }
    else if (window.EZMap) EZMap.shape(EZInv.live().filter(function (b) { return b.wh === W.wh.id; }), "").clist.forEach(function (c) { W.cols[c.id] = String(c.color).replace(/^hsl\((\d+) (\d+%) (\d+%)\)$/, "hsl($1, $2, $3)"); }); // the same colours as on the Warehouse map
    else Object.keys(W.S ? W.S.cust : {}).forEach(function (k, i) { if (PAL[i]) W.cols[k] = PAL[i]; });
  }
  function planSig() { var c = listOf(W.wh.id); if (X) return String(Object.keys(c).length); return Object.keys(c).length + "|" + Object.keys(EZLocs.locks ? EZLocs.locks(W.wh.id) : []).length; }
  function stockCodes() { var o = {}; (X ? X.goods : EZInv.build(EZInv.notes(), null, EZInv.trsAll())).forEach(function (b) { if (b.wh === W.wh.id && b.loc) o[real(b.loc)] = 1; }); return Object.keys(o); }

  function open(wh) {
    var el = document.createElement("div"); el.className = "w3" + (whs().length > 1 ? " two" : ""); if (!X) el.setAttribute("data-notr", ""); // the customer's 3D is translated too
    W = { wh: wh, el: el, mode: "cust", lv: "", find: null, sel: null, date: "", lift: false, tour: false, anim: [], wake: 0, frames: 0, slow: 0.016, t: performance.now(), hits: {}, cols: {} };
    W.idx = index(wh.id); colours(); W.P = plan(wh.id, stockCodes()); W.S = stockOn("");
    el.innerHTML = skin(); W.cv = q("canvas");
    try { W.ren = new T.WebGLRenderer({ canvas: W.cv, antialias: true, powerPreference: "high-performance" }); }
    catch (x) { W = null; msg('<b>This phone can\'t show 3D</b>' + (X ? "" : 'Use the flat map instead.<br><a class="btn primary" href="#/map" style="margin-top:12px">Warehouse map</a>')); return; }
    document.body.appendChild(el);
    W.px = Math.min(2, window.devicePixelRatio || 1); W.ren.setPixelRatio(W.px); W.ren.outputEncoding = T.sRGBEncoding;
    W.scene = new T.Scene(); W.scene.background = new T.Color("#0f1420"); W.scene.fog = new T.Fog("#0f1420", 190, 520);
    W.scene.add(new T.HemisphereLight("#cfdcf7", "#2a3042", 0.62)); var sun = new T.DirectionalLight("#fff1dc", 0.62); sun.position.set(30, 60, 45); W.scene.add(sun);
    W.cam = new T.PerspectiveCamera(42, 1, 0.3, 900); size();
    building(); goods(); controls(W.cv); panel();
    W.goal = home(); W.cur = Object.assign({}, W.goal, calm() ? {} : { r: W.goal.r * 1.9, a: W.goal.a - 1.5, p: 0.5 });
    if (!calm()) W.P.levels.forEach(function (v, i) { v.goods.scale.y = 0.001; W.anim.push({ t: -0.7 - i * 0.28, d: 0.9, f: function (k) { v.goods.scale.y = Math.max(0.001, 1 - Math.pow(1 - k, 3)); } }); });
    W.sig = sig(); W.ps = planSig(); W.day = A.today();
    el.addEventListener("click", click);
    q(".w3-q").addEventListener("input", function () { suggest(this.value); });
    q(".w3-r").addEventListener("input", function () { play(false); setDate(plus(W.d0, num(this.value))); });
    W.lost = function (ev) { ev.preventDefault(); close(); msg("<b>The 3D view stopped</b>The phone needed the memory.<br><button class=\"btn primary\" onclick=\"location.reload()\" style=\"margin-top:12px\">Open again</button>"); };
    W.cv.addEventListener("webglcontextlost", W.lost);
    window.addEventListener("resize", size);
    if (!X && window.EZTalk) EZTalk.on(W);
    loop();
  }
  function update() {
    var ps = planSig(), s = sig(), day = A.today();
    if (ps !== W.ps || stockCodes().some(function (c) { return !W.P.cells[c]; })) { var wh = W.wh; close(); open(wh); return; } // the shelf list changed
    if (s === W.sig && day === W.day) return;
    W.sig = s; W.day = day;
    if (W.date) { setDate(W.date); return; }
    var old = W.S; colours(); W.S = stockOn("");
    var fresh = {}, first = "";
    Object.keys(W.S.by).forEach(function (c) { if (!old.by[c]) { fresh[c] = 1; first = first || c; } });
    goods(calm() ? null : fresh); panel();
    if (first && !W.find && !W.sel) { pick(W.P.cells[first]); clearTimeout(W.un); W.un = setTimeout(function () { if (W && W.sel && W.sel.code === first) pick(null); }, 9000); }
  }
  function close() {
    if (!W) return;
    var w = W; W = null;
    if (window.EZTalk) EZTalk.off();
    cancelAnimationFrame(w.raf); clearInterval(w.pl); clearTimeout(w.un); window.removeEventListener("resize", size);
    if (w.scene) w.scene.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); [].concat(o.material || []).forEach(function (m) { if (m.map) m.map.dispose(); m.dispose(); }); });
    if (w.ren) { w.cv.removeEventListener("webglcontextlost", w.lost); w.ren.dispose(); try { w.ren.forceContextLoss(); } catch (x) {} }
    w.el.remove();
  }
  function swap(nw) { // the other warehouse
    if (nw.id === W.wh.id) return;
    try { localStorage.setItem("ezstaff-w3wh", nw.id); } catch (x) {}
    history.replaceState(history.state, "", "#/w3/" + encodeURIComponent(nw.id) + (((location.hash || "").match(/^#\/w3\/[^/]*(\/(?:cap|st|ask))$/) || [])[1] || "")); close(); open(nw);
  }
  function click(ev) {
    var b = ev.target.closest("[data-w3]"); if (!b) { if (!ev.target.closest(".w3-s")) q(".w3-sg").innerHTML = ""; return; }
    var k = b.getAttribute("data-w3"), v = b.getAttribute("data-v"), i = q(".w3-q");
    if (k === "close") location.hash = X ? (/^#\/w3\/[^/]*\/st$/.test(location.hash) ? "#/stock" : "#/home") : fromCap() ? "#/cap" : "#/more";
    else if (k === "gowh") { var nw = whs().filter(function (w) { return w.id === v; })[0]; if (nw) swap(nw); }
    else if (k === "codes") codeSheet();
    else if (k === "mode") { W.mode = v; W.marks = null; W.fit = 0; if (v === "free") { W.find = null; W.sel = null; } goods(); place(); panel(); }
    else if (k === "lv") level(v);
    else if (k === "cust") find(W.find && W.find.v === v ? null : { k: "cust", v: v, t: (W.S.cust[v] || {}).name || "" });
    else if (k === "unfind") { i.value = ""; find(null); }
    else if (k === "unsel") pick(null);
    else if (k === "home") { i.value = ""; W.find = null; W.sel = null; W.marks = null; W.fit = 0; level(""); goods(); place(); panel(); fly(home()); }
    else if (k === "tour") { W.tour = !W.tour; if (W.tour) W.goal.p = Math.min(W.goal.p, 1.15); mark(); }
    else if (k === "lift") { W.lift = !W.lift; var h = home(); W.goal.y = W.lift ? W.P.top * 0.4 + W.P.levels.length * 3 : h.y; if (W.lift) W.goal.r = Math.max(W.goal.r, h.r * 1.15); mark(); W.wake = Date.now() + 2500; }
    else if (k === "time") { var t = q(".w3-t"); t.hidden = !t.hidden; if (t.hidden) { play(false); if (W.date) setDate(""); } else { W.d0 = firstDay(); var r = q(".w3-r"); r.max = Math.max(1, gap(W.d0, A.today())); r.value = r.max; q(".w3-d").textContent = "Today"; } mark(); }
    else if (k === "play") play(!W.pl);
    else if (k === "sg") {
      var kd = b.getAttribute("data-k"), tx = b.getAttribute("data-t"); i.value = tx; i.blur(); q(".w3-sg").innerHTML = "";
      if (kd === "loc") { var c = W.P.cells[v]; if (c) { if (W.find) { W.find = null; goods(); } level(c.lv.key); panel(); pick(c, true); } } else find({ k: kd, v: v, t: tx });
    }
  }

  function view() {
    A = window.EZApp;
    if (!can()) return '<div class="card empty"><b>3D warehouse</b>This page is not open for your account.</div>';
    return '<div class="card empty" id="w3-msg"><b>3D warehouse</b>Opening…</div>';
  }
  var busy = false;
  function after(page) {
    A = window.EZApp;
    if (page !== "w3" || !can()) { close(); return; }
    var n = window.EZInv && EZInv.notes();
    if (!n || !EZInv.trsReady()) return msg("<b>3D warehouse</b>Loading the stock…"); // drawn again when the notes and moves arrive
    if (W) { update(); return; }
    var wh = theWh();
    if (!wh) return msg("<b>3D warehouse</b>No location list yet. Upload the location Excel first: Warehouse capacity → Shuaiba → 📥 Upload location Excel.");
    if (busy) return; busy = true;
    engine().then(function (t) { busy = false; T = t; if (onPage() && can() && !W) open(wh); }).catch(function (x) { busy = false; close(); msg("<b>3D warehouse</b>" + e(x.message)); });
  }
  function fromCap() { return /\/cap$/.test(location.hash || ""); }
  /** button for Warehouse capacity: "all" = one for each warehouse that has a 3D picture ("" for everybody else than the main owner) */
  function button(id) {
    if (!can() || !window.EZLocs || !EZLocs.codes) return "";
    return whs().filter(function (w) { return id === "all" || w.id === id; }).map(function (w) { return '<a class="w3-open" href="#/w3/' + encodeURIComponent(w.id) + '/cap"><b>3D</b> ' + e(w.name) + " <i>›</i></a>"; }).join("");
  }
  /** a customer's own 3D (portal.js): d = answer of the server, already limited to their own goods */
  function customer(d) {
    A = window.EZApp;
    var codes = {};
    Object.keys(d.codes || {}).forEach(function (w) { var o = codes[w] = {}; d.codes[w].forEach(function (c) { o[c[0]] = { sec: c[1], lvl: c[2], rack: c[3], shelf: c[4], size: c[5], area: c[6] === 1, type: c[7] || "", cbm: c[8] || 0 }; }); });
    X = { whs: d.whs || [], codes: codes, vol: d.vol === true, exp: d.exp === true, at: d.at, goods: (d.goods || []).map(function (b, i) { var k = b.sku ? "s:" + b.sku : "d:" + norm(b.desc); return Object.assign({}, b, { key: [b.wh, b.loc, b.sku, b.desc, b.pkg, b.per, b.exp].join("|"), cust: k, custName: b.desc, cbm: num(b.cbm) }); }) };
    if (W) { update(); panel(); return; }
    var wh = theWh();
    if (!wh) return msg("<b>3D warehouse</b><span>There is no 3D picture of this warehouse yet.</span>");
    if (busy) return; busy = true;
    engine().then(function (t) { busy = false; T = t; if (onPage() && can() && !W) open(theWh()); }).catch(function (x) { busy = false; close(); msg("<b>3D warehouse</b>" + e(x.message)); });
  }
  /** what "Talk to the warehouse" (talk.js) may do with the picture: look, light up, fly – nothing else */
  var act = { find: find, pick: pick, level: level, date: setDate, fly: fly, flyTo: flyTo, home: home, whs: whs, swap: swap, mark: mark, firstDay: firstDay, real: function (c) { return real(c); }, age: ageDays, lock: function (c) { return lockOf(W.wh.id, c); },
    show: function (o) { W.find = null; W.sel = null; W.mode = o.mode || "cust"; W.fit = o.fit || 0; W.marks = o.marks || null; level(""); goods(); place(); panel(); } };
  window.EZ3D = { act: act, state: function () { return W; }, plan: plan, button: button, can: function () { return can(); }, has: function (id) { return !!LAY[id]; }, customer: customer, leave: function () { X = null; close(); } };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { w3: view },
    menu: function () { A = window.EZApp; return can() && window.EZLocs && EZLocs.codes && theWh() ? [{ href: "#/w3", label: "3D warehouse", icon: A.ICON.pin, note: (who === "all" ? "" : who === "office" ? "👔 Supervisors and above · " : who === "some" ? "🔒 Chosen people only · " : "🔒 Only you · ") + (whs().map(function (w) { return w.name; }).join(" and ") || theWh().name) + " in 3D with the live stock" }] : []; },
    afterRender: after,
    subscribe: function (st, add) {
      A = window.EZApp; who = "owner"; some = [];
      if (!(st.user && st.user.active !== false)) return;
      add(A.S.db().collection("settings").doc("appcfg").onSnapshot(function (s) { var d = s.exists ? s.data() : {}, v = d.w3 || "owner", l = v === "some" ? d.w3Uids || [] : []; if (v !== who || l.join() !== some.join()) { who = v; some = l; if (W && !can()) { close(); A.route(); } else A.refresh(); } }, function () {}));
    }
  });
})();
