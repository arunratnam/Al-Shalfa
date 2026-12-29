/* Cargo Calculator (7.16.2 – the simple one, for quick answers):
 *  📦 CBM: L × W × H (cm / m / inch) × qty, more sizes if needed → big total CBM + how many 20ft / 40ft / 40ft HC containers it fills.
 *  ⬛ SQM (8.9.215): L × W (m / cm / inch) × qty → total square metres and square feet (own sizes and unit, K.sq / K.su).
 *  🚢 Containers: 20ft / 40ft / 40ft HC with − / + → CBM, pallets, max weight and inside size, per type and in total.
 * Estimates only: nothing is saved online (the last inputs stay on the phone, localStorage "ezstaff-cbm").
 */
(function () {
  "use strict";
  var A = null;
  // inside sizes (cm), payload (kg), pallets on the floor (standard 120 × 100 / Euro 120 × 80), practical load ≈ 85 %
  var CONT = [
    { id: "c20", name: "20ft", L: 589.8, W: 235.2, H: 239.3, kg: 28000, std: 10, euro: 11 },
    { id: "c40", name: "40ft", L: 1203.2, W: 235.2, H: 239.3, kg: 26700, std: 21, euro: 24 },
    { id: "c40hc", name: "40ft HC", L: 1203.2, W: 235.2, H: 269.8, kg: 26500, std: 21, euro: 24 }
  ];
  var FILL = 0.85;
  var UNIT = { cm: 1, m: 100, in: 2.54 };
  var KEY = "ezstaff-cbm";
  var K = load();

  function blank() { return { l: "", w: "", h: "", q: "1" }; }
  function load() {
    var d = { tab: "cbm", fit: "all", unit: "cm", n: { c20: 1, c40: 0, c40hc: 0 }, lines: [blank()], su: "m", sq: [blank()] };
    try {
      var x = JSON.parse(localStorage.getItem(KEY) || "null");
      if (x) {
        if (x.tab) d.tab = x.tab;
        if (x.fit) d.fit = x.fit;
        if (UNIT[x.unit]) d.unit = x.unit;
        if (x.n) d.n = x.n;
        if (UNIT[x.su]) d.su = x.su;
        if (x.sq && x.sq.length) d.sq = x.sq.map(function (l) { return { l: l.l || "", w: l.w || "", h: "", q: l.q || "1" }; });
        if (x.lines && x.lines.length) d.lines = x.lines.map(function (l) { return { l: l.l || "", w: l.w || "", h: l.h || "", q: l.q || "1", nm: l.nm || "", g: l.g ? 1 : 0 }; });
        if (x.gs && x.gs.cbm > 0) d.gs = { cbm: Number(x.gs.cbm), q: Number(x.gs.q) || 1, by: String(x.gs.by || "") };
      }
    } catch (e) {}
    return d;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(K)); } catch (e) {} }
  function e(s) { return A.esc(s); }
  function num(v) { var n = parseFloat(String(v == null ? "" : v).replace(",", ".")); return isFinite(n) && n > 0 ? n : 0; }
  function f(n, d) { return (Math.round((Number(n) || 0) * Math.pow(10, d) + 1e-6) / Math.pow(10, d)).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function i0(n) { return Math.round(n || 0).toLocaleString("en-US"); }
  function cbmOf(c) { return c.L * c.W * c.H / 1e6; }

  // ------------------------------------------------------------------ maths

  function isSq() { return K.tab === "sqm"; }
  /** the sizes of the open tab */
  function lines() { return isSq() ? K.sq : K.lines; }
  /** the line's CBM – or its square metres on the SQM tab (the height counts as 1 m) */
  function lineCbm(x) {
    var u = UNIT[isSq() ? K.su : K.unit] || 1, l = num(x.l) * u, w = num(x.w) * u, h = isSq() ? 100 : num(x.h) * u;
    if (!(l && w && h)) return null;
    // 8.9.134: quantity must be a whole number 1, 2, 3… – blank, 0, −1 or 1.5 never count
    var qs = String(x.q == null ? "" : x.q).trim();
    if (!/^\d+$/.test(qs) || Number(qs) < 1) return { bad: true };
    var one = l * w * h / 1e6, q = Number(qs);
    return { one: one, q: q, cbm: one * q };
  }
  function total() {
    var t = { cbm: 0, q: 0, n: 0, bad: [] };
    lines().forEach(function (x, i) { var r = lineCbm(x); if (r && r.bad) t.bad.push(i + 1); else if (r) { t.cbm += r.cbm; t.q += r.q; t.n++; } });
    return t;
  }

  // ------------------------------------------------------------------ 8.9.216 ✨ a guess of the sizes from a photo (ai.js; only with a tap)
  // the quantity is filled in, one line per size (line.nm = what it saw, line.g = quantity still a guess); of the sizes only the total is shown (owner), kept in K.gs {cbm, q, by}; typed sizes always win and give the real figure
  var G = { n: 0, busy: false, msg: "", bad: false };
  function autoOn() { return !!(window.EZAI && EZAI.sizes && EZAI.on()); }
  function drawAuto() {
    var b = document.getElementById("cq-auto");
    if (!b) return;
    b.innerHTML = G.busy ? '<span class="ai-wait"><i></i>✨ Looking at the photo…</span>' :
      '<div class="cq-au"><span>✨ Guess from a photo</span><label class="ai-chip">📷 Take photo<input type="file" accept="image/*" capture="environment" data-cq-photo hidden></label><label class="ai-chip">Choose<input type="file" accept="image/*" data-cq-photo hidden></label></div>' +
      (G.msg ? '<p class="ai-note' + (G.bad ? " bad" : "") + '">' + e(G.msg) + "</p>" : "");
  }
  function guess(file) {
    var n = ++G.n;
    G.busy = true; G.msg = ""; drawAuto();
    EZAI.sizes(file).then(function (r) {
      if (n !== G.n) return;
      var t = 0, q = 0;
      r.goods.forEach(function (g) { t += g.l * g.w * g.h / 1e6 * g.q; q += g.q; });
      K.gs = { cbm: t, q: q, by: r.scale || "" };
      // sizes the person already typed are never touched
      if (!K.lines.some(function (x) { return x.l || x.w || x.h; })) K.lines = r.goods.map(function (g) { return { l: "", w: "", h: "", q: String(g.q), nm: g.name, g: 1 }; });
      G.busy = false; G.bad = false; save();
      if (onPage()) {
        A.route(); var o = document.getElementById("cq-out"); if (o) o.scrollIntoView({ block: "nearest" }); }
    }).catch(function (x) {
      if (n !== G.n) return;
      G.busy = false; G.bad = true; G.msg = x.message; drawAuto();
    });
  }
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!A || !onPage() || !t.hasAttribute("data-cq-photo") || !t.files || !t.files[0]) return;
    var f0 = t.files[0]; t.value = ""; if (!G.busy) guess(f0);
  });
  /** goods from the photo that still have no size are not in the real total – say so */
  function left() {
    var l = []; K.lines.forEach(function (x, i) { if (x.nm && !lineCbm(x)) l.push(i + 1); });
    return l.length ? '<p class="cq-gn">⚠ Size ' + l.join(", ") + " is not counted yet – type its sizes or remove it.</p>" : "";
  }
  /** a guess is never shown with three decimals: it would look exact */
  function about(v) { return f(v, v >= 1 ? 1 : 2); }

  // ------------------------------------------------------------------ page

  function view() {
    A = window.EZApp;
    var tab = K.tab === "cont" ? "cont" : isSq() ? "sqm" : "cbm";
    return '<div class="cq">' +
      '<div class="cq-top"><div class="cq-tabs three"><button type="button" class="' + (tab === "cbm" ? "on" : "") + '" data-cq="tab" data-v="cbm">📦 CBM</button>' +
      '<button type="button" class="' + (tab === "sqm" ? "on" : "") + '" data-cq="tab" data-v="sqm">⬛ SQM</button>' +
      '<button type="button" class="' + (tab === "cont" ? "on" : "") + '" data-cq="tab" data-v="cont">🚢 Containers</button></div><button type="button" class="cq-new" data-cq="clearall">↺ Clear all</button></div>' +
      (tab === "cont" ? viewCont() : viewCbm()) + "</div>";
  }

  function viewCbm() {
    var sq = isSq(), u = sq ? K.su : K.unit, L = lines();
    return '<div class="cq-card">' +
      '<div class="cq-row"><b class="cq-lbl">Size in</b><div class="cq-seg">' + (sq ? [["m", "m"], ["cm", "cm"], ["in", "inch"]] : [["cm", "cm"], ["m", "m"], ["in", "inch"]]).map(function (o) {
        return '<button type="button" class="' + (u === o[0] ? "on" : "") + '" data-cq="unit" data-v="' + o[0] + '">' + o[1] + "</button>";
      }).join("") + "</div></div>" +
      (!sq && autoOn() ? '<div id="cq-auto"></div>' : "") +
      L.map(function (x, i) {
        var inp = function (k, ph) { return '<input type="number" ' + (k === "q" ? 'min="1" step="1" inputmode="numeric"' : 'min="0" step="any" inputmode="decimal"') + ' enterkeyhint="next" data-cql="' + i + '" data-k="' + k + '"' + (k === "q" && x.g ? ' class="ai-guess"' : "") + ' placeholder="' + ph + '" value="' + e(x[k] || "") + '">'; };
        return '<div class="cq-line">' + (L.length > 1 ? '<div class="cq-line-h"><span>Size ' + (i + 1) + (x.nm ? ' · <span data-notr>' + e(x.nm) + '</span>' : "") + '</span><button type="button" data-cq="del" data-v="' + i + '" aria-label="Remove">✕</button></div>' : "") +
          '<div class="cq-dims' + (sq ? " two" : "") + '"><label><small>Length</small>' + inp("l", "L") + '</label><i>×</i><label><small>Width</small>' + inp("w", "W") + "</label>" + (sq ? "" : '<i>×</i><label><small>Height</small>' + inp("h", "H") + "</label>") + "</div>" +
          '<div class="cq-qrow"><small>Quantity</small><div class="cq-step"><button type="button" data-cq="qm" data-v="' + i + '">−</button>' + inp("q", "1") + '<button type="button" data-cq="qp" data-v="' + i + '">+</button></div>' +
          '<span class="cq-each" data-each="' + i + '"></span></div></div>';
      }).join("") +
      '<div class="cq-acts"><button type="button" class="cq-link" data-cq="add">+ Add another size</button></div></div>' +
      '<div id="cq-out"></div>';
  }
  // 7.16.19 decorative art (owner: "more attractive"): a 3D box for the total, a corrugated container for each container card
  var BOXART = '<svg class="cq-art" viewBox="0 0 120 120" aria-hidden="true"><path d="M60 14 104 36v50L60 108 16 86V36z" fill="rgba(255,255,255,.10)" stroke="rgba(255,255,255,.35)" stroke-width="2.5" stroke-linejoin="round"/><path d="M16 36l44 22 44-22M60 58v50" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="2.5" stroke-linejoin="round"/><path d="M38 25l44 22v14" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="5" stroke-linecap="round"/><path d="M16 36 60 58v50L16 86z" fill="rgba(255,255,255,.07)"/></svg>';
  function contArt() {
    var ribs = ""; for (var x = 14; x < 150; x += 9) ribs += '<path d="M' + x + ' 14v52"/>';
    return '<svg class="cq-cart" viewBox="0 0 170 80" aria-hidden="true"><rect x="6" y="8" width="150" height="64" rx="5" fill="rgba(255,255,255,.10)" stroke="rgba(255,255,255,.32)" stroke-width="2.5"/>' +
      '<g stroke="rgba(255,255,255,.22)" stroke-width="2">' + ribs + '</g><path d="M128 18v44M140 18v44" stroke="rgba(255,255,255,.45)" stroke-width="3" stroke-linecap="round"/></svg>';
  }
  function outCbm() {
    var sq = isSq(), U = sq ? "SQM" : "CBM";
    lines().forEach(function (x, i) {
      var el = document.querySelector('[data-each="' + i + '"]'), r = lineCbm(x);
      if (el) { el.textContent = r ? (r.bad ? "⚠ Quantity must be a whole number (1, 2, 3…)" : f(r.cbm, 3) + " " + U) : ""; el.classList.toggle("bad", !!(r && r.bad)); }
    });
    var t = total();
    if (t.bad.length) return '<div class="cq-result empty bad"><small>Total ' + U + '</small><b>—</b><em>Fix the quantity on size ' + t.bad.join(", ") + " – whole numbers only (1, 2, 3…)</em></div>";
    var g = !sq && K.gs;
    if (!t.n && g) return '<div class="cq-result">' + BOXART + '<small>About (guess)</small><b>≈ ' + about(g.cbm) + '</b><em>' + i0(g.q) + " piece" + (g.q === 1 ? "" : "s") + " seen · CBM</em></div>" +
      '<p class="cq-gn">⚠ Only a guess. Check the quantity and type the sizes to see the real CBM.</p>' +
      '<p class="cq-note">' + (g.by ? "Judged from: " + e(g.by) + "." : "Nothing of a known size in the photo, so this guess is weak.") + "</p>" + fitsView({ cbm: g.cbm, q: g.q });
    if (!t.n) return '<div class="cq-result empty"><small>Total ' + U + '</small><b>0.000</b><em>' + (sq ? "Type length and width" : "Type length, width and height") + "</em></div>";
    if (sq) return '<div class="cq-result">' + BOXART + '<small>Total SQM</small><b>' + f(t.cbm, 3) + '</b><em>' + i0(t.q) + " piece" + (t.q === 1 ? "" : "s") + " · " + f(t.cbm * 10.7639, 1) + ' sq ft</em></div><p class="cq-note">Floor space side by side, not stacked.</p>';
    return '<div class="cq-result">' + BOXART + '<small>Total CBM</small><b>' + f(t.cbm, 3) + '</b><em>' + i0(t.q) + " piece" + (t.q === 1 ? "" : "s") + " · " + f(t.cbm * 35.3147, 1) + " CFT</em></div>" +
      (g ? '<p class="cq-note">The guess from the photo was ≈ ' + about(g.cbm) + " CBM.</p>" + left() : "") +
      fitsView(t);
  }
  // 7.16.7 (owner): choose the container – All shows the three, one type shows just that one, big, with how many are needed
  function fitsView(t) {
    var sel = K.fit && K.fit !== "all" && CONT.some(function (c) { return c.id === K.fit; }) ? K.fit : "all";
    var pick = '<div class="cq-fitrow"><span class="cq-sub">Fits in</span><div class="cq-seg cq-fitsel">' + [["all", "All"]].concat(CONT.map(function (c) { return [c.id, c.name]; })).map(function (o) {
      return '<button type="button" class="' + (sel === o[0] ? "on" : "") + '" data-cq="fit" data-v="' + o[0] + '">' + o[1] + "</button>";
    }).join("") + "</div></div>";
    function fit(c) {
      var cap = cbmOf(c) * FILL, need = Math.max(1, Math.ceil(t.cbm / cap - 1e-9)), pct = Math.min(100, t.cbm / (cap * need) * 100);
      return { cap: cap, need: need, pct: pct, last: Math.min(100, (t.cbm - cap * (need - 1)) / cap * 100), left: cap * need - t.cbm };
    }
    if (sel === "all") return pick + '<div class="cq-fits">' + CONT.map(function (c) {
      var r = fit(c);
      return '<button type="button" class="cq-fit cq-' + c.id + '" data-cq="fit" data-v="' + c.id + '">' + contArt() + '<div class="cq-fit-h"><b>' + c.name + '</b><span><b>' + r.need + "</b> × </span></div>" +
        '<div class="cq-bar"><i style="width:' + Math.max(3, r.pct).toFixed(0) + '%"></i></div><small>' + f(r.pct, 0) + "% full" + (r.need > 1 ? " each" : "") + "</small></button>";
    }).join("") + "</div>";
    var c = CONT.filter(function (x) { return x.id === sel; })[0], r = fit(c);
    return pick + '<div class="cq-fit cq-big cq-' + c.id + '">' + contArt() + '<div class="cq-big-n"><b>' + r.need + "</b><span>× " + c.name + "<br>container" + (r.need === 1 ? "" : "s") + " needed</span></div>" +
      '<div class="cq-bar"><i style="width:' + Math.max(3, r.need > 1 ? r.last : r.pct).toFixed(0) + '%"></i></div>' +
      "<small>" + (r.need > 1 ? (r.need - 1) + " full + last one " + f(r.last, 0) + "% full" : f(r.pct, 0) + "% full") + "</small>" +
      '<div class="cq-big-k"><span><b>' + f(r.cap, 1) + "</b> Load CBM each</span><span><b>" + f(r.left, 1) + "</b> CBM space left</span><span><b>" + i0(c.std * r.need) + "</b> pallets</span></div></div>";
  }


  function viewCont() {
    var tot = { n: 0, cbm: 0, pal: 0, kg: 0 };
    var rows = CONT.map(function (c) {
      var n = Math.max(0, Math.floor(Number(K.n[c.id]) || 0)), cb = cbmOf(c) * FILL;
      tot.n += n; tot.cbm += cb * n; tot.pal += c.std * n; tot.kg += c.kg * n;
      return '<div class="cq-ct cq-' + c.id + (n ? "" : " off") + '">' + contArt() +
        '<div class="cq-ct-l"><b>' + c.name + ' <i class="cq-t">max ' + f(c.kg / 1000, 1) + ' t</i></b><span><b>' + f(cb, 1) + '</b> CBM · <b>' + c.std + '</b> pallets</span>' +
        (n > 1 ? '<em>× ' + n + " = " + f(cb * n, 1) + " CBM · " + i0(c.std * n) + " pallets</em>" : "") + "</div>" +
        '<div class="cq-step light"><button type="button" data-cq="cm" data-v="' + c.id + '">−</button><input type="number" min="0" step="1" inputmode="numeric" data-cqn="' + c.id + '" value="' + n + '" aria-label="How many ' + c.name + '"><button type="button" data-cq="cp" data-v="' + c.id + '">+</button></div></div>';
    }).join("");
    return '<div class="cq-tot">' + BOXART + '<div><small>' + tot.n + " container" + (tot.n === 1 ? "" : "s") + '</small><b>' + f(tot.cbm, 1) + '</b><small>Load CBM</small></div>' +
      '<div class="cq-tot-r"><span><b>' + i0(tot.pal) + '</b> pallets</span><span><b>' + f(tot.kg / 1000, 1) + '</b> tons max</span></div></div>' +
      '<div class="cq-conts">' + rows + "</div>" +
      '<p class="cq-note">Load CBM = what really goes in (about 85% of the container). Pallets 120 × 100 (Euro: 11 / 24 / 24).</p>';
  }

  function calc() { var o = document.getElementById("cq-out"); if (o) o.innerHTML = outCbm(); save(); }

  // ------------------------------------------------------------------ events

  function onPage() { return /^#\/cbm/.test(location.hash) && document.querySelector(".cq"); }
  document.addEventListener("input", function (ev) {
    if (!A || !onPage()) return;
    var t = ev.target;
    if (t.hasAttribute("data-cql")) { var l = lines()[Number(t.getAttribute("data-cql"))]; if (l) { l[t.getAttribute("data-k")] = t.value; if (t.getAttribute("data-k") === "q") { l.g = 0; t.classList.remove("ai-guess"); } } calc(); }
    else if (t.hasAttribute("data-cqn")) { K.n[t.getAttribute("data-cqn")] = Math.max(0, Math.floor(Number(t.value) || 0)); save(); }
  });
  // 7.16.22 owner (PC): move with the keyboard – Enter / → / ↓ = next box (Length → Width → Height → Quantity → next size), ← / ↑ = back;
  // Enter on the last Quantity adds a new size. A box's number is selected when you arrive, so typing replaces it.
  var kb = false;
  document.addEventListener("keydown", function (ev) {
    if (!A || !onPage()) return;
    var t = ev.target;
    if (!t || !t.hasAttribute || !t.hasAttribute("data-cql") || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    var fwd = ev.key === "Enter" || ev.key === "ArrowRight" || ev.key === "ArrowDown", back = ev.key === "ArrowLeft" || ev.key === "ArrowUp";
    if (!fwd && !back) return;
    if (ev.key === "Enter" && ev.shiftKey) { fwd = false; back = true; }
    var all = [].slice.call(document.querySelectorAll(".cq input[data-cql]")), i = all.indexOf(t);
    if (i < 0) return;
    ev.preventDefault();
    var n = all[i + (fwd ? 1 : -1)];
    if (n) { kb = true; n.focus(); kb = false; try { n.select(); } catch (x) {} return; }
    if (fwd && ev.key === "Enter") { lines().push(blank()); save(); A.route(); setTimeout(function () { var x = document.querySelectorAll('.cq [data-k="l"]'); if (x.length) x[x.length - 1].focus(); }, 30); }
  });
  document.addEventListener("focusin", function (ev) {
    // a tap / click selects the number once (keyboard moves already selected it – selecting again later would eat fast typing)
    if (!kb && A && onPage() && ev.target && ev.target.hasAttribute && ev.target.hasAttribute("data-cql")) { var t = ev.target, v0 = t.value; setTimeout(function () { try { if (document.activeElement === t && t.value === v0) t.select(); } catch (x) {} }, 0); }
  });
  // container counts typed by hand: redraw when the box is left
  document.addEventListener("change", function (ev) { if (A && onPage() && ev.target.hasAttribute("data-cqn")) A.route(); });
  document.addEventListener("click", function (ev) {
    if (!A || !onPage()) return;
    var b = ev.target.closest("[data-cq]");
    if (!b) return;
    var k = b.getAttribute("data-cq"), v = b.getAttribute("data-v");
    if (k === "qm" || k === "qp") {
      var l = lines()[Number(v)]; if (!l) return;
      l.q = String(Math.max(1, (Math.floor(num(l.q)) || 1) + (k === "qp" ? 1 : -1)));
      var inp = document.querySelector('[data-cql="' + v + '"][data-k="q"]'); l.g = 0; if (inp) { inp.value = l.q; inp.classList.remove("ai-guess"); }
      calc(); return;
    }
    if (k === "cm" || k === "cp") K.n[v] = Math.max(0, (Number(K.n[v]) || 0) + (k === "cp" ? 1 : -1));
    else if (k === "tab") K.tab = v;
    else if (k === "fit") K.fit = v;
    else if (k === "unit") { if (isSq()) K.su = v; else K.unit = v; }
    else if (k === "add") lines().push(blank());
    else if (k === "del") lines().splice(Number(v), 1);
    else if (k === "clear" || k === "clearall") { G.n++; G.busy = false; G.msg = ""; K.gs = null; K.lines = [blank()]; K.sq = [blank()]; if (k === "clearall") { K.n = { c20: 0, c40: 0, c40hc: 0 }; K.fit = "all"; } }
    save(); A.route();
    if (k === "add" || (k === "clearall" && K.tab !== "cont")) setTimeout(function () { var x = document.querySelectorAll('[data-k="l"]'); if (x.length) x[x.length - 1].focus(); }, 30);
  });

  (window.EZModules = window.EZModules || []).push({
    pages: { cbm: function () { A = window.EZApp; return view(); } },
    menu: function () {
      A = window.EZApp;
      return A.st.user && A.st.user.active !== false && !A.st.user.pending ? [{ href: "#/cbm", label: "Cargo Calculator", icon: A.ICON.cube || A.ICON.box, note: "CBM, SQM and 20ft / 40ft containers" }] : [];
    },
    // keep the page still while someone is typing
    holdRefresh: function (hash) { var a = document.activeElement; return /^#\/cbm/.test(hash) && !!a && a.tagName === "INPUT"; },
    afterRender: function (page) { A = window.EZApp; if (page === "cbm") { drawAuto(); calc(); } }
  });
  window.EZCbm = { CONT: CONT };
})();

/* 8.9.111: full refresh of the app files on every phone */
