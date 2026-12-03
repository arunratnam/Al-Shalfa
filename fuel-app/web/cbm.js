/* CBM & container calculator (7.16; took the place of Payroll in the office tab bar, More → "CBM calculator" for everyone).
 *  1. Containers: how many 20ft / 40ft / 40ft HC → CBM (full and practical load), floor SQM, pallets (standard / Euro, stacked or not),
 *     payload – per container and for all of them (e.g. 10 × 40ft).
 *  2. Goods: cartons L × W × H (cm / m / mm / inch / ft) × qty (+ kg) → CBM, SQM, CFT, weight; cartons per pallet and per container
 *     (kept upright, best way round); pallets needed; containers needed by volume, pallets and weight; warehouse floor space.
 * Estimates only: nothing is saved online (the last inputs stay on the phone, localStorage "ezstaff-cbm").
 */
(function () {
  "use strict";
  var A = null;
  // internal sizes (cm), door opening height (cm), payload (kg), pallets on the floor (standard 120 × 100 / Euro 120 × 80)
  var CONT = [
    { id: "c20", name: "20ft", long: "20ft standard", L: 589.8, W: 235.2, H: 239.3, door: 228, kg: 28000, std: 10, euro: 11 },
    { id: "c40", name: "40ft", long: "40ft standard", L: 1203.2, W: 235.2, H: 239.3, door: 228, kg: 26700, std: 21, euro: 24 },
    { id: "c40hc", name: "40ft HC", long: "40ft high cube", L: 1203.2, W: 235.2, H: 269.8, door: 258, kg: 26500, std: 21, euro: 24 }
  ];
  var PAL = { std: { name: "Standard 120 × 100", L: 120, W: 100 }, euro: { name: "Euro 120 × 80", L: 120, W: 80 } };
  var UNIT = { cm: 1, m: 100, mm: 0.1, in: 2.54, ft: 30.48 };
  var KEY = "ezstaff-cbm";
  var K = load();

  function load() {
    var d = { n: { c20: 1, c40: 1, c40hc: 0 }, fill: 85, pal: "std", ph: 150, stack: false, unit: "cm", lines: [{ d: "", l: "", w: "", h: "", q: "", kg: "" }] };
    try { var x = JSON.parse(localStorage.getItem(KEY) || "null"); if (x && x.lines) { for (var k in d) if (x[k] != null) d[k] = x[k]; } } catch (e) {}
    return d;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(K)); } catch (e) {} }
  function e(s) { return A.esc(s); }
  function num(v) { var n = parseFloat(String(v == null ? "" : v).replace(",", ".")); return isFinite(n) && n > 0 ? n : 0; }
  function f(n, d) { return (Math.round((Number(n) || 0) * Math.pow(10, d)) / Math.pow(10, d)).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function i0(n) { return Math.round(n || 0).toLocaleString("en-US"); }

  // ------------------------------------------------------------------ maths

  function cbmOf(c) { return c.L * c.W * c.H / 1e6; }
  function sqmOf(c) { return c.L * c.W / 1e4; }
  /** pallets high: the pallet (15 cm) + goods height must go through the door; stacked only when ticked */
  function tiers(c) {
    if (!K.stack) return 1;
    var one = num(K.ph) + 15;
    return one > 0 ? Math.max(1, Math.min(3, Math.floor(c.H / one))) : 1;
  }
  function palletsIn(c) { return (K.pal === "euro" ? c.euro : c.std) * tiers(c); }
  /** cartons kept upright (height stays up), best of the two ways round on the floor */
  function fitUpright(L, W, H, b) {
    if (!(b.l > 0 && b.w > 0 && b.h > 0)) return 0;
    var a = Math.floor(L / b.l) * Math.floor(W / b.w), r = Math.floor(L / b.w) * Math.floor(W / b.l);
    return Math.max(a, r) * Math.floor(H / b.h);
  }
  function lineCm(x) {
    var u = UNIT[K.unit] || 1;
    return { d: x.d || "", l: num(x.l) * u, w: num(x.w) * u, h: num(x.h) * u, q: num(x.q), kg: num(x.kg) };
  }
  function goods() {
    var p = PAL[K.pal] || PAL.std, ph = num(K.ph) || 150;
    var rows = K.lines.map(function (x, i) { var b = lineCm(x); b.i = i; return b; }).filter(function (b) { return b.l && b.w && b.h; }).map(function (b) {
      var q = b.q || 1, cbm1 = b.l * b.w * b.h / 1e6;
      var perPal = fitUpright(p.L, p.W, ph, b);
      return { b: b, q: q, cbm: cbm1 * q, cbm1: cbm1, sqm: b.l * b.w / 1e4 * q, kg: b.kg * q, perPal: perPal, pallets: perPal ? Math.ceil(q / perPal) : 0,
        per: CONT.map(function (c) { return fitUpright(c.L, c.W, c.H, b); }) };
    });
    var t = { q: 0, cbm: 0, sqm: 0, kg: 0, pallets: 0, noPal: 0 };
    rows.forEach(function (r) { t.q += r.q; t.cbm += r.cbm; t.sqm += r.sqm; t.kg += r.kg; t.pallets += r.pallets; if (!r.perPal) t.noPal += r.q; });
    return { rows: rows, t: t };
  }

  // ------------------------------------------------------------------ page

  function view() {
    A = window.EZApp;
    var segs = function (k, opts) {
      return '<div class="cb-seg">' + opts.map(function (o) { return '<button type="button" class="' + (String(K[k]) === String(o[0]) ? "on" : "") + '" data-cb="' + k + '" data-v="' + o[0] + '">' + o[1] + "</button>"; }).join("") + "</div>";
    };
    return '<div class="cb-hero"><div class="cb-hero-ico">' + (A.ICON.cube || A.ICON.box) + '</div><div><h1>Cargo Calculator</h1><p>CBM, SQM, pallets and containers in seconds.</p></div></div>' +
      // 1. containers
      '<div class="section-title"><h2>1 · Containers</h2></div><div class="card stack">' +
      '<div class="cb-conts">' + CONT.map(function (c) {
        return '<label class="cb-cont"><span class="cb-box cb-' + c.id + '"><b>' + c.name + "</b><small>" + f(cbmOf(c), 1) + " CBM</small></span>" +
          '<span class="cb-qty"><button type="button" data-cb="minus" data-v="' + c.id + '">−</button><input type="number" min="0" step="1" inputmode="numeric" data-cbn="' + c.id + '" value="' + e(K.n[c.id] || 0) + '" aria-label="How many ' + c.name + '"><button type="button" data-cb="plus" data-v="' + c.id + '">+</button></span></label>';
      }).join("") + "</div>" +
      '<div class="cb-opts"><div><small>Pallet</small>' + segs("pal", [["std", "Standard 120×100"], ["euro", "Euro 120×80"]]) + "</div>" +
      '<div><small>Stack pallets 2 high?</small>' + segs("stack", [[false, "No"], [true, "Yes"]]) + "</div>" +
      '<div class="cb-inline"><label>Goods height on a pallet <input type="number" min="20" max="250" step="5" data-cbk="ph" value="' + e(K.ph) + '"> cm</label>' +
      '<label>Practical load <input type="number" min="50" max="100" step="1" data-cbk="fill" value="' + e(K.fill) + '"> %</label></div></div>' +
      '<div id="cb-cont"></div></div>' +
      // 2. goods
      '<div class="section-title"><h2>2 · Your goods (cartons / boxes)</h2>' + segs("unit", [["cm", "cm"], ["m", "m"], ["mm", "mm"], ["in", "inch"], ["ft", "ft"]]) + "</div>" +
      '<div class="card stack"><div id="cb-lines">' + K.lines.map(lineRow).join("") + "</div>" +
      '<div class="btn-row"><button type="button" class="btn" data-cb="add">+ Add another size</button><button type="button" class="btn" data-cb="clear">Clear</button></div>' +
      '<div id="cb-goods"></div></div>' +
      '<div id="cb-need"></div>' +
      '<div class="btn-row" style="margin-top:14px"><button type="button" class="btn primary" data-cb="share">' + (A.ICON.whatsapp || "") + "Share the result</button></div>" +
      '<p class="sub" style="font-size:12px;margin-top:10px">Estimates from standard ISO container inside sizes (20ft 5.90 × 2.35 × 2.39 m, 40ft 12.03 × 2.35 × 2.39 m, HC 2.70 m high). ' +
      "Real loading depends on the goods, the packing and the weight limits on the road.</p>";
  }
  function lineRow(x, i) {
    var inp = function (k, ph, w) { return '<input type="' + (k === "d" ? "text" : "number") + '" ' + (k === "d" ? "" : 'min="0" step="any" inputmode="decimal" ') + 'data-cbl="' + i + '" data-k="' + k + '" placeholder="' + ph + '" value="' + e(x[k] || "") + '"' + (w ? ' style="' + w + '"' : "") + ">"; };
    return '<div class="cb-line"><div class="cb-line-h"><b>Size ' + (i + 1) + "</b>" + inp("d", "What is it? (optional)") + (K.lines.length > 1 ? '<button type="button" class="link" data-cb="del" data-v="' + i + '">Remove</button>' : "") + "</div>" +
      '<div class="cb-dims"><label><small>Length</small>' + inp("l", "L") + '</label><span>×</span><label><small>Width</small>' + inp("w", "W") + '</label><span>×</span><label><small>Height</small>' + inp("h", "H") + "</label>" +
      '<label><small>Qty</small>' + inp("q", "1") + '</label><label><small>kg each</small>' + inp("kg", "—") + '</label></div><div class="cb-line-out" data-out="' + i + '"></div></div>';
  }

  function contTable() {
    var tot = { n: 0, cbm: 0, use: 0, sqm: 0, pal: 0, kg: 0 }, fill = (num(K.fill) || 85) / 100;
    var rows = CONT.map(function (c) {
      var n = Math.max(0, Math.floor(Number(K.n[c.id]) || 0)), cb = cbmOf(c), p = palletsIn(c), t = tiers(c);
      tot.n += n; tot.cbm += cb * n; tot.use += cb * fill * n; tot.sqm += sqmOf(c) * n; tot.pal += p * n; tot.kg += c.kg * n;
      return '<tr' + (n ? "" : ' class="cb-zero"') + "><td><b>" + c.name + "</b><br><small>" + f(c.L / 100, 2) + " × " + f(c.W / 100, 2) + " × " + f(c.H / 100, 2) + " m</small></td>" +
        '<td class="r">' + f(cb, 1) + '<br><small>use ≈ ' + f(cb * fill, 1) + '</small></td><td class="r">' + f(sqmOf(c), 1) + '</td><td class="r">' + p + (t > 1 ? "<br><small>" + (p / t) + " × " + t + " high</small>" : "") +
        '</td><td class="r">' + i0(c.kg) + '</td><td class="r cb-n">× ' + n + '</td><td class="r"><b>' + f(cb * n, 1) + "</b> CBM<br><small>" + i0(p * n) + " pallets · " + f(sqmOf(c) * n, 1) + " SQM</small></td></tr>";
    }).join("");
    var big = '<div class="cb-big"><div><small>Containers</small><b>' + tot.n + "</b></div><div><small>Total CBM</small><b>" + f(tot.cbm, 1) + "</b><em>practical ≈ " + f(tot.use, 1) + "</em></div>" +
      "<div><small>Pallets</small><b>" + i0(tot.pal) + "</b><em>" + e(PAL[K.pal].name) + "</em></div><div><small>Floor SQM</small><b>" + f(tot.sqm, 1) + "</b><em>" + f(tot.cbm * 35.3147, 0) + " CFT</em></div></div>";
    var hint = "";
    if (K.stack) {
      var no = CONT.filter(function (c) { return tiers(c) < 2; });
      if (no.length) hint = '<div class="banner warn" style="margin:0 0 10px">Goods ' + i0(num(K.ph)) + " cm high can\'t go 2 high in " + no.map(function (c) { return c.name; }).join(" / ") +
        ". For 2 high keep the goods under " + no.map(function (c) { return c.name + " " + Math.floor(c.H / 2 - 15) + " cm"; }).join(", ") + ".</div>";
    }
    return big + hint + '<div class="table-wrap cb-tw"><table class="cb-t"><thead><tr><th>Type</th><th class="r">CBM</th><th class="r">Floor SQM</th><th class="r">Pallets</th><th class="r">Max kg</th><th class="r">How many</th><th class="r">Total</th></tr></thead><tbody>' + rows +
      '<tr class="tot"><td><b>Total</b></td><td></td><td></td><td></td><td class="r">' + i0(tot.kg) + '</td><td class="r"><b>× ' + tot.n + '</b></td><td class="r"><b>' + f(tot.cbm, 1) + " CBM</b><br><small>" + i0(tot.pal) + " pallets · " + f(tot.sqm, 1) + " SQM</small></td></tr></tbody></table></div>";
  }

  function goodsOut(G) {
    // per line, under its inputs
    document.querySelectorAll("[data-out]").forEach(function (el) {
      var i = Number(el.getAttribute("data-out")), b = lineCm(K.lines[i] || {});
      if (!(b.l && b.w && b.h)) { el.innerHTML = '<span class="sub">Type L × W × H to see the CBM.</span>'; return; }
      var r = G.rows.filter(function (x) { return x.b.i === i; })[0];
      if (!r) return;
      el.innerHTML = '<span class="cb-pill"><b>' + f(r.cbm, 3) + "</b> CBM</span>" + (r.q > 1 ? '<span class="cb-pill">' + f(r.cbm1, 4) + " each</span>" : "") +
        '<span class="cb-pill">' + f(r.sqm, 2) + " SQM</span>" + (r.kg ? '<span class="cb-pill">' + i0(r.kg) + " kg</span>" : "") +
        '<span class="cb-pill alt">' + (r.perPal ? r.perPal + " per pallet → " + r.pallets + " pallet" + (r.pallets === 1 ? "" : "s") : "too big for one pallet") + "</span>" +
        '<span class="cb-pill alt">' + CONT.map(function (c, k) { return c.name + ": " + i0(r.per[k]); }).join(" · ") + " fit</span>";
    });
    var t = G.t;
    if (!G.rows.length) return '<div class="cb-empty">Type the carton size above – CBM, SQM, pallets and containers appear here.</div>';
    return '<div class="cb-big goods"><div><small>Total CBM</small><b>' + f(t.cbm, 3) + "</b><em>" + f(t.cbm * 35.3147, 1) + " CFT</em></div><div><small>Floor SQM</small><b>" + f(t.sqm, 2) + "</b><em>cartons side by side</em></div>" +
      "<div><small>Cartons</small><b>" + i0(t.q) + "</b><em>" + (t.kg ? i0(t.kg) + " kg" : "no weight") + "</em></div><div><small>Pallets</small><b>" + i0(t.pallets) + "</b><em>" + e(PAL[K.pal].name) + ", " + i0(num(K.ph) || 150) + " cm high</em></div></div>";
  }

  function needOut(G) {
    var t = G.t, fill = (num(K.fill) || 85) / 100;
    if (!G.rows.length) return "";
    var cards = CONT.map(function (c) {
      var cap = cbmOf(c) * fill, p = palletsIn(c);
      var byV = Math.max(1, Math.ceil(t.cbm / cap - 1e-9)), byP = t.pallets ? Math.ceil(t.pallets / p - 1e-9) : 0, byW = t.kg ? Math.ceil(t.kg / c.kg - 1e-9) : 0;
      var need = Math.max(byV, byW), needPal = Math.max(byP, byW);
      var pct = Math.min(100, t.cbm / (cbmOf(c) * need) * 100);
      return '<div class="cb-need cb-' + c.id + '"><div class="cb-need-h"><b>' + c.long + '</b><span class="cb-need-n">' + need + "</span></div>" +
        '<div class="cb-bar"><i style="width:' + f(pct, 0) + '%"></i></div><small>' + f(pct, 0) + "% full by volume" + (need > 1 ? " (" + need + " containers)" : "") + "</small>" +
        '<ul><li>Loose cartons: <b>' + byV + "</b> by CBM</li>" + (t.pallets ? "<li>On pallets: <b>" + needPal + "</b> (" + i0(t.pallets) + " pallets, " + p + " per container)</li>" : "") +
        (t.kg ? "<li>By weight: <b>" + byW + "</b> (" + i0(t.kg) + " of " + i0(c.kg) + " kg each)</li>" : "") + "</ul></div>";
    }).join("");
    var floor = t.pallets ? t.pallets * PAL[K.pal].L * PAL[K.pal].W / 1e4 : 0;
    return '<div class="section-title"><h2>3 · How many containers do these goods need?</h2></div><div class="cb-needs">' + cards + "</div>" +
      (t.noPal ? '<div class="banner warn" style="margin-top:10px">' + i0(t.noPal) + " carton(s) are bigger than a pallet – counted as loose cargo only.</div>" : "") +
      '<div class="section-title"><h2>4 · Space in our warehouse</h2></div><div class="card"><div class="cb-big goods">' +
      "<div><small>Pallet positions</small><b>" + i0(t.pallets) + "</b><em>1 pallet each</em></div><div><small>Floor for the pallets</small><b>" + f(floor, 1) + "</b><em>SQM, pallets only</em></div>" +
      "<div><small>With aisles (rough)</small><b>" + f(floor * 1.7, 1) + "</b><em>SQM × 1.7</em></div><div><small>Stored CBM</small><b>" + f(t.cbm, 2) + "</b><em>for storage charges</em></div></div></div>";
  }

  function calc() {
    var c = document.getElementById("cb-cont"); if (!c) return;
    c.innerHTML = contTable();
    var G = goods();
    document.getElementById("cb-goods").innerHTML = goodsOut(G);
    document.getElementById("cb-need").innerHTML = needOut(G);
    save();
  }

  function shareText() {
    var G = goods(), t = G.t, fill = (num(K.fill) || 85) / 100, L = ["*Cargo Calculator – CBM & container estimate*"];
    var cs = CONT.filter(function (c) { return (K.n[c.id] || 0) > 0; });
    if (cs.length) {
      L.push("", "Containers:");
      cs.forEach(function (c) { var n = K.n[c.id]; L.push("• " + n + " × " + c.name + " = " + f(cbmOf(c) * n, 1) + " CBM (practical ≈ " + f(cbmOf(c) * fill * n, 1) + "), " + i0(palletsIn(c) * n) + " pallets, " + f(sqmOf(c) * n, 1) + " SQM"); });
    }
    if (G.rows.length) {
      L.push("", "Goods:");
      G.rows.forEach(function (r) { L.push("• " + (r.b.d ? r.b.d + ": " : "") + f(r.b.l, 1) + " × " + f(r.b.w, 1) + " × " + f(r.b.h, 1) + " cm × " + i0(r.q) + " = " + f(r.cbm, 3) + " CBM"); });
      L.push("Total " + f(t.cbm, 3) + " CBM · " + f(t.sqm, 2) + " SQM · " + i0(t.pallets) + " pallets" + (t.kg ? " · " + i0(t.kg) + " kg" : ""));
      CONT.forEach(function (c) { L.push("→ " + c.name + ": " + Math.max(1, Math.ceil(t.cbm / (cbmOf(c) * fill) - 1e-9)) + " container(s)"); });
    }
    L.push("", "– " + ((A.C && A.C.companyName) || ""));
    return L.join("\n");
  }

  // ------------------------------------------------------------------ events

  function onCbm() { return /^#\/cbm/.test(location.hash) && document.getElementById("cb-cont"); }
  document.addEventListener("input", function (ev) {
    if (!A || !onCbm()) return;
    var t = ev.target;
    if (t.hasAttribute("data-cbn")) K.n[t.getAttribute("data-cbn")] = Math.max(0, Math.floor(Number(t.value) || 0));
    else if (t.hasAttribute("data-cbk")) K[t.getAttribute("data-cbk")] = t.value;
    else if (t.hasAttribute("data-cbl")) { var l = K.lines[Number(t.getAttribute("data-cbl"))]; if (l) l[t.getAttribute("data-k")] = t.value; }
    else return;
    calc();
  });
  document.addEventListener("click", function (ev) {
    if (!A || !onCbm()) return;
    var b = ev.target.closest("[data-cb]");
    if (!b) return;
    var k = b.getAttribute("data-cb"), v = b.getAttribute("data-v");
    if (k === "plus" || k === "minus") {
      K.n[v] = Math.max(0, (Number(K.n[v]) || 0) + (k === "plus" ? 1 : -1));
      var inp = document.querySelector('[data-cbn="' + v + '"]'); if (inp) inp.value = K.n[v];
      calc(); return;
    }
    if (k === "share") {
      var txt = shareText();
      if (navigator.share) navigator.share({ text: txt }).catch(function () {});
      else window.open("https://wa.me/?text=" + encodeURIComponent(txt), "_blank");
      return;
    }
    if (k === "add") K.lines.push({ d: "", l: "", w: "", h: "", q: "", kg: "" });
    else if (k === "del") K.lines.splice(Number(v), 1);
    else if (k === "clear") K.lines = [{ d: "", l: "", w: "", h: "", q: "", kg: "" }];
    else if (k === "stack") K.stack = v === "true";
    else K[k] = v; // pal, unit
    save(); A.route();
    if (k === "add") setTimeout(function () { var x = document.querySelectorAll('[data-k="l"]'); if (x.length) x[x.length - 1].focus(); }, 30);
  });

  (window.EZModules = window.EZModules || []).push({
    pages: { cbm: function () { A = window.EZApp; return view(); } },
    menu: function () {
      A = window.EZApp;
      return A.st.user && A.st.user.active !== false && !A.st.user.pending ? [{ href: "#/cbm", label: "Cargo Calculator", icon: A.ICON.cube || A.ICON.box, note: "Containers 20ft / 40ft, pallets, CBM and SQM" }] : [];
    },
    // keep the page still while someone is typing
    holdRefresh: function (hash) { var a = document.activeElement; return /^#\/cbm/.test(hash) && !!a && a.tagName === "INPUT"; },
    afterRender: function (page) { A = window.EZApp; if (page === "cbm") calc(); }
  });
  window.EZCbm = { CONT: CONT, fitUpright: fitUpright };
})();
