/* EZ-STORAGES – AI (8.9.153, owner: "I take the photo and AI writes the description itself, very short").
   Server: functions/ai.js (callable "ai"; the secret key lives only there). Switched on in App settings (main EZ Management account):
   settings/appcfg.ai {who: "off" | "owner" | "wh", cap}.
   Goods IN: 1) "Photo of this item" → AI fills the line's empty description; quantity, package, printed size and expiry are only suggestions to tap.
             2) "Read a packing list" → a review list; ticked lines go into the form. AI never saves a note – the person checks and taps Save. */
(function () {
  "use strict";
  var A, Z = { st: null, err: "", loading: false, busy: false, list: null };
  function app() { A = A || window.EZApp; return A; }
  function e(s) { return A.esc(s); }
  function cfg() { return (window.EZWh && EZWh.aiCfg && EZWh.aiCfg()) || {}; }
  function on() { app(); var w = cfg().who; return !!(A && A.S && A.S.callFn && ((w === "owner" && A.isMainOwner()) || (w === "wh" && A.hasWh()))); }
  // 8.9.155 (owner): "Auto" tick at the top of Goods IN – ticked = AI works, unticked = manual, no AI at all. Remembered per person on this phone; starts unticked.
  function autoKey() { return "ezstaff-ai-auto-" + ((A.st.user && A.st.user.uid) || ""); }
  function auto() { try { return on() && localStorage.getItem(autoKey()) === "1"; } catch (x) { return false; } }
  function autoTxt(a) { return a ? "ON – take the photo, AI writes the name and quantity" : "OFF – manual, you type everything"; }
  function autoBox() {
    if (!on()) return "";
    var a = auto();
    return '<label class="card ai-auto' + (a ? " on" : "") + '"><span><b>✨ Auto (AI)</b><small>' + autoTxt(a) + '</small></span><input type="checkbox" role="switch" data-ai-auto' + (a ? " checked" : "") + "></label>";
  }
  function setAuto(t) {
    var a = t.checked, box = t.closest(".ai-auto");
    try { localStorage.setItem(autoKey(), a ? "1" : "0"); } catch (x) { /* storage full: stays as before */ }
    box.classList.toggle("on", a);
    box.querySelector("small").textContent = autoTxt(a);
    var l = document.querySelector(".ai-list");
    if (l) l.classList.toggle("off", !a);
    Array.prototype.forEach.call(document.querySelectorAll(".wh-item"), function (row) {
      if (!a) { row.__aiTok = (row.__aiTok || 0) + 1; row.__aiBusy = false; var b = row.querySelector(".ai-box"); if (b) b.innerHTML = ""; } // an answer still on its way is thrown away
      else if (!inp(row, "desc").readOnly && EZWh.linePhotos(row.getAttribute("data-key")).length) again(row);
    });
  }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function call(o) {
    return A.S.callFn("ai", o).catch(function (x) { throw x.noServer ? new Error("The AI server part is not installed yet (EZ-server-update.bat).") : /^internal$/i.test(x.message) ? new Error("AI didn't answer. Try again, or type it.") : x; });
  }

  // ------------------------------------------------------------------ 1. photo of an item → description
  function rowOf(key) { return document.querySelector('.wh-item[data-key="' + key + '"]'); }
  function inp(row, k) { return row.querySelector('[data-k="' + k + '"]'); }
  function boxOf(row) {
    var b = row.querySelector(".ai-box");
    if (!b) { b = document.createElement("div"); b.className = "ai-box"; b.setAttribute("aria-live", "polite"); (row.querySelector(".wh-lph") || row).appendChild(b); }
    return b;
  }
  /** Called by warehouse.js after a photo was added to a Goods IN line. */
  function photo(key, photos) {
    var row = rowOf(key);
    if (!auto() || !row || !photos.length || document.getElementById("wh-form").getAttribute("data-type") === "out") return;
    var d = inp(row, "desc");
    if (d.readOnly) return; // picked from the item list
    if (d.value.trim() && d.value !== row.__ai) { again(row); return; } // typed by the person: only offer
    read(row, photos);
  }
  function again(row) { if (!row.__aiBusy) boxOf(row).innerHTML = '<button type="button" class="ai-chip" data-ai="read">✨ Describe with AI</button>'; }
  function read(row, photos) {
    var tok = row.__aiTok = (row.__aiTok || 0) + 1, before = inp(row, "desc").value, q0 = inp(row, "qty").value, box = boxOf(row);
    row.__aiBusy = true;
    box.innerHTML = '<span class="ai-wait"><i></i>✨ AI is looking at the photo…</span>';
    call({ op: "item", files: photos.slice(0, 3), names: EZWh.custNames((document.getElementById("f-customerId") || {}).value) }).then(function (r) {
      if (tok !== row.__aiTok || !row.isConnected) return;
      row.__aiBusy = false;
      var it = (r.items || [])[0], d = inp(row, "desc");
      if (!it) { box.innerHTML = '<span class="ai-note">AI is not sure what this is – please type it.</span> <button type="button" class="ai-chip" data-ai="read">↻ Try again</button>'; return; }
      row.__aiItems = r.items;
      if (d.readOnly) { box.innerHTML = ""; return; }
      if (d.value === before) { d.value = it.desc; row.__ai = it.desc; d.classList.add("ai-in"); setTimeout(function () { d.classList.remove("ai-in"); }, 1600); EZWh.touch(); fillQty(row, it, q0); }
      draw(row);
    }).catch(function (x) {
      if (tok !== row.__aiTok || !row.isConnected) return;
      row.__aiBusy = false;
      box.innerHTML = '<span class="ai-note bad">' + e(x.message) + '</span> <button type="button" class="ai-chip" data-ai="read">↻ Try again</button>';
    });
  }
  /** 8.9.154 (owner): AI's quantity goes into the box too, with its package – only while the box is empty (or still AI's own number); marked until the person changes it */
  function fillQty(row, it, q0) {
    var q = inp(row, "qty"), p = inp(row, "pkg");
    if (!it.qty || q.readOnly || q.value !== q0 || (q.value && Number(q.value) !== row.__aiQty)) return;
    if (it.pkg && p && !p.disabled && (p.value === "pallet" || p.value === row.__aiPkg)) { p.value = it.pkg; row.__aiPkg = it.pkg; p.dispatchEvent(new Event("change", { bubbles: true })); }
    q.value = it.qty; row.__aiQty = it.qty;
    q.classList.add("ai-guess");
    q.addEventListener("input", function () { q.classList.remove("ai-guess"); }, { once: true });
    EZWh.touch();
  }
  /** what AI saw, as small buttons – nothing but the description is filled without a tap */
  function draw(row) {
    var l = row.__aiItems || [], it = l[0], h = [];
    if (!it) return;
    var v = function (k) { var i = inp(row, k); return i ? i.value : ""; };
    if (v("desc") !== it.desc) h.push('<button type="button" class="ai-chip" data-ai="desc">Use “' + e(it.desc) + "”</button>");
    if (it.qty && Number(v("qty")) !== it.qty) h.push('<button type="button" class="ai-chip" data-ai="qty">Qty ' + it.qty + "?</button>");
    if (it.pkg && v("pkg") !== it.pkg) h.push('<button type="button" class="ai-chip" data-ai="pkg">' + e(EZWh.pkgName(it.pkg)) + "?</button>");
    if (it.l && it.w && it.h && !(Number(v("l")) === it.l && Number(v("w")) === it.w && Number(v("h")) === it.h)) h.push('<button type="button" class="ai-chip" data-ai="size">Printed size ' + it.l + " × " + it.w + " × " + it.h + " cm?</button>");
    if (it.exp && v("exp") !== it.exp) h.push('<button type="button" class="ai-chip" data-ai="exp">Expiry ' + e(A.fmtDate(it.exp)) + "?</button>");
    l.slice(1).forEach(function (x, i) { if (!x.added) h.push('<button type="button" class="ai-chip add" data-ai="add" data-i="' + (i + 1) + '">+ New line: ' + e(x.desc) + "</button>"); });
    boxOf(row).innerHTML = '<span class="ai-note">✨ Written by AI – check it.' + (row.__aiQty && Number(v("qty")) === row.__aiQty ? " <b>Qty " + row.__aiQty + " is a guess – count the goods.</b>" : "") + (h.length ? " Tap what is right:" : "") + '</span><div class="ai-chips">' + h.join("") + "</div>";
  }

  // ------------------------------------------------------------------ 2. packing list → goods lines
  function listBox() {
    return on() ? '<div class="card ai-list' + (auto() ? "" : " off") + '"><div><b>✨ Read a packing list</b><span>Photo or PDF – AI fills the goods lines, you check them.</span></div><div class="row">' +
      '<label class="btn small primary">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-ai-file hidden></label>' +
      '<label class="btn small">Choose photo / PDF<input type="file" accept="image/*,application/pdf" multiple data-ai-file hidden></label></div></div>' : "";
  }
  function asUrl(f) {
    if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) return A.compressImage(f, 2200, 1400000);
    return new Promise(function (ok, no) {
      if (f.size > 5.5e6) { no(new Error("The PDF is too big (5 MB at most).")); return; }
      var r = new FileReader();
      r.onload = function () { ok("data:application/pdf;base64," + String(r.result).split(",")[1]); };
      r.onerror = function () { no(new Error("Couldn't open the file.")); };
      r.readAsDataURL(f);
    });
  }
  function readList(files) {
    if (Z.busy) return;
    if (files.length > 6) { A.toast("Up to 6 pages at one time"); return; }
    Z.busy = true;
    var form = document.getElementById("wh-form"), body, close, gone = false;
    A.sheet('<h2>✨ Packing list</h2><div class="ai-body"><p class="ai-wait"><i></i>AI is reading the list… this can take up to a minute.</p><div class="btn-row"><button class="btn" data-close>Cancel</button></div></div>',
      function (el, c) { body = el.querySelector(".ai-body"); close = c; });
    Promise.all(files.map(asUrl)).then(function (u) { return call({ op: "list", files: u }); }).then(function (r) {
      Z.busy = false;
      gone = !body.isConnected || !form.isConnected;
      if (gone) return;
      if (!r.lines.length) throw new Error(r.isList ? "AI couldn't read any goods line. Take a clearer photo, from straight above." : "This doesn't look like a packing list.");
      Z.list = { r: r, close: close };
      body.innerHTML = review(r);
    }).catch(function (x) {
      Z.busy = false;
      if (body.isConnected) body.innerHTML = '<div class="banner bad">' + e(x.message) + '</div><div class="btn-row"><button class="btn" data-close>Close</button></div>';
    });
  }
  function sizeCbm(l) { return l.l && l.w && l.h ? Math.round(l.l * l.w * l.h / 1e6 * l.qty * 1000) / 1000 : 0; }
  /** our own checks (not AI's): sizes against the printed CBM, line sums against the printed totals */
  function flags(l) {
    var f = [], c = sizeCbm(l);
    if (!l.qty) f.push("no quantity");
    else if (l.qty % 1) f.push("quantity is not a whole number");
    if (l.unsure) f.push("hard to read");
    if (c && l.cbm && Math.abs(c - l.cbm) > Math.max(0.02, l.cbm * 0.05)) f.push("sizes give " + n3(c) + " CBM, the list says " + n3(l.cbm));
    return f;
  }
  function review(r) {
    var q = r.lines.reduce(function (a, l) { return a + l.qty; }, 0), c = r.lines.reduce(function (a, l) { return a + (sizeCbm(l) || l.cbm); }, 0);
    var bad = r.lines.filter(function (l) { return flags(l).length; }).length;
    var chk = function (name, mine, doc, tol, f) { return doc ? '<div class="banner ' + (Math.abs(mine - doc) <= tol ? "ok" : "bad") + '">' + (Math.abs(mine - doc) <= tol ? "✓ " + name + " matches the list: " + f(doc) : "⚠ " + name + ": lines add up to " + f(mine) + ", the list says " + f(doc)) + "</div>" : ""; };
    return '<p class="sub">' + A.plural(r.lines.length, "line") + " found. Compare with the paper, then add them. You can still change everything on the form.</p>" +
      chk("Total quantity", q, r.totalQty, 0.001, String) + chk("Total CBM", c, r.totalCbm, Math.max(0.05, r.totalCbm * 0.01), n3) +
      (bad ? '<div class="banner warn">⚠ ' + A.plural(bad, "line") + " to check (marked below)</div>" : "") +
      '<div class="ai-lines">' + r.lines.map(function (l, i) {
        var f = flags(l);
        return '<label class="ai-line' + (f.length ? " chk" : "") + '"><input type="checkbox" data-ai-l="' + i + '" checked><span><b>' + e(l.desc || "(no description)") + "</b><small>" +
          e([l.qty + " × " + (l.pkg ? EZWh.pkgName(l.pkg) : "package?"), l.per > 1 ? l.per + " in each" : "", l.l && l.w && l.h ? l.l + " × " + l.w + " × " + l.h + " cm" : "", sizeCbm(l) || l.cbm ? n3(sizeCbm(l) || l.cbm) + " CBM" : "", l.exp ? "Expiry " + A.fmtDate(l.exp) : ""].filter(Boolean).join(" · ")) +
          "</small>" + (f.length ? "<em>⚠ " + e(f.join(" · ")) + "</em>" : "") + "</span></label>";
      }).join("") + '</div><div class="btn-row"><button class="btn" data-close>Cancel</button><button type="button" class="btn primary" data-ai="use">Add to the form</button></div>';
  }
  function useList(btn) {
    var s = Z.list, pick = Array.prototype.filter.call(btn.closest(".ai-body").querySelectorAll("[data-ai-l]"), function (c) { return c.checked; }).map(function (c) { return s.r.lines[Number(c.getAttribute("data-ai-l"))]; });
    if (!pick.length) { A.toast("Tick at least one line"); return; }
    EZWh.addLines(pick.map(function (l) {
      var o = { desc: l.desc, pkg: l.pkg || "other", qty: l.qty % 1 ? "" : l.qty || "", exp: l.exp || "" };
      if (l.l && l.w && l.h) { o.l = l.l; o.w = l.w; o.h = l.h; } else if (l.cbm) o.cbmIn = l.cbm;
      // "units inside" lives on our Pcs / Qty package; other packages keep it too when the list gives it
      if (l.per > 1 && l.pkg !== "pcs") o.per = l.per;
      return o;
    }));
    [["f-containerNo", s.r.containerNo], ["f-vehicleNo", s.r.vehicleNo], ["f-customerRef", s.r.ref]].forEach(function (p) { var i = document.getElementById(p[0]); if (i && !i.value && p[1]) i.value = p[1]; });
    EZWh.touch();
    s.close(); Z.list = null;
    A.toast(A.plural(pick.length, "line") + " added – count the real goods, then save");
  }

  // ------------------------------------------------------------------ App settings card (main EZ Management account)
  function load() {
    if (Z.loading) return;
    Z.loading = true;
    call({ op: "status" }).then(function (r) { Z.st = r; Z.err = ""; }).catch(function (x) { Z.err = x.message; Z.st = Z.st || {}; }).then(function () { Z.loading = false; A.refresh(); });
  }
  var WHO = [["off", "Off", "Nobody uses AI."], ["owner", "🧪 Only me", "Try it with real goods first."], ["wh", "Warehouse team", "Everyone who makes goods notes."]];
  function card() {
    app();
    var h = '<div class="section-title"><h2>✨ AI (Claude)</h2></div>';
    if (!Z.st) { load(); return h + '<div class="card empty">Loading…</div>'; }
    var s = Z.st;
    return h + '<div class="card stack ai-set">' + (Z.err ? '<div class="banner bad">' + e(Z.err) + ' <button type="button" class="link" data-ai="reload">Try again</button></div>' : "") +
      '<p class="sub" style="margin:0">Goods IN: AI writes the description from the photo and reads packing lists. A person always checks and saves. The photos go to Anthropic (Claude) to be read.</p>' +
      (s.hasKey ? '<div class="spread"><b>Key</b><span class="chip ok">✓ Saved</span></div>' +
        '<div class="spread"><b>Used this month</b><span>' + (s.n || 0) + " times · about $" + (s.usd || 0).toFixed(2) + " of $" + s.cap + "</span></div>" +
        '<div class="as-fmts">' + WHO.map(function (w) { return '<button type="button" class="card as-fmt' + (s.who === w[0] ? " on" : "") + '" data-ai="who" data-v="' + w[0] + '"><b class="as-tt">' + w[1] + '</b><span class="as-tx">' + w[2] + '</span><span class="as-pick">' + (s.who === w[0] ? "✓ In use" : "Use this") + "</span></button>"; }).join("") + "</div>" +
        '<div class="row" style="gap:8px;align-items:end"><label class="field" style="flex:1;margin:0"><span>Most to spend in a month (USD)</span><input id="ai-cap" type="number" inputmode="numeric" min="1" max="1000" value="' + s.cap + '"></label><button type="button" class="btn primary" data-ai="cap">Save</button></div>' : "") +
      '<div class="field"><label for="ai-key">' + (s.hasKey ? "Change the key" : "Claude API key (from platform.claude.com)") + '</label><div class="wh-cust"><input id="ai-key" name="ai-secret" type="password" autocomplete="new-password" placeholder="sk-ant-…"><button type="button" class="btn small primary" data-ai="key">Save key</button></div></div>' +
      (s.hasKey ? '<button type="button" class="link" data-ai="nokey">Remove the key (AI off)</button>' : "") + "</div>";
  }
  function setting(o, msg, btn) {
    if (btn) btn.disabled = true;
    call(o).then(function () { A.toast(msg); var k = document.getElementById("ai-key"); if (k) k.value = ""; load(); }).catch(function (x) { A.toast(x.message); }).then(function () { if (btn) btn.disabled = false; });
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-ai]");
    if (!el || !app()) return;
    var a = el.getAttribute("data-ai"), row = el.closest(".wh-item");
    if (a === "use") { useList(el); return; }
    if (a === "reload") { load(); return; }
    if (a === "who") { if (Z.st.who !== el.getAttribute("data-v")) setting({ op: "setCfg", who: el.getAttribute("data-v"), cap: Z.st.cap }, "Saved", el); return; }
    if (a === "cap") { setting({ op: "setCfg", who: Z.st.who, cap: Number(document.getElementById("ai-cap").value) }, "Monthly limit saved", el); return; }
    if (a === "key") { setting({ op: "setKey", key: document.getElementById("ai-key").value.trim() }, "✓ The key works – AI is ready", el); return; }
    if (a === "nokey") { if (confirm("Remove the key? AI stops for everyone.")) setting({ op: "removeKey" }, "Key removed – AI is off", el); return; }
    if (!row) return;
    if (a === "read") {
      var ph = EZWh.linePhotos(row.getAttribute("data-key"));
      if (ph.length) read(row, ph); else A.toast("Take a photo of the item first");
      return;
    }
    var l = row.__aiItems || [], it = l[0], set = function (k, v) { var i = inp(row, k); if (i && !i.readOnly && !i.disabled) { i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); } };
    if (!it) return;
    if (a === "desc") { set("desc", it.desc); row.__ai = it.desc; }
    else if (a === "qty") set("qty", it.qty);
    else if (a === "pkg") set("pkg", it.pkg);
    else if (a === "exp") set("exp", it.exp);
    else if (a === "size") { set("l", it.l); set("w", it.w); set("h", it.h); }
    else if (a === "add") { var x = l[Number(el.getAttribute("data-i"))]; x.added = true; EZWh.addLines([{ desc: x.desc, pkg: x.pkg || "other", qty: x.qty || "" }]); A.toast("New line added: " + x.desc + (x.qty ? " – qty " + x.qty + " is a guess, count it" : "")); }
    EZWh.touch();
    draw(row);
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (t.hasAttribute && t.hasAttribute("data-ai-auto")) { setAuto(t); return; }
    if (!t.hasAttribute || !t.hasAttribute("data-ai-file") || !t.files.length) return;
    var f = Array.prototype.slice.call(t.files);
    t.value = "";
    readList(f);
  });
  window.EZAI = { on: on, autoBox: autoBox, photo: photo, listBox: listBox, card: card };
})();
