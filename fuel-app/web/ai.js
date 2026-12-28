/* EZ-STORAGES – AI (8.9.153, owner: "I take the photo and AI writes the description itself, very short").
   Server: functions/ai.js (callable "ai"; the secret key lives only there). Switched on in App settings (main EZ Management account):
   settings/appcfg.ai {who: "off" | "owner" | "some" (8.9.170: uids = the people chosen by name) | "wh", cap}.
   Goods IN: 1) "Photo of this item" → AI fills the line's empty description; quantity, package, printed size and expiry are only suggestions to tap.
             2) "Read a packing list" → a review list; ticked lines go into the form. AI never saves a note – the person checks and taps Save. */
(function () {
  "use strict";
  var A, Z = { st: null, err: "", loading: false, busy: false, list: null };
  function app() { A = A || window.EZApp; return A; }
  function e(s) { return A.esc(s); }
  function cfg() { return (window.EZWh && EZWh.aiCfg && EZWh.aiCfg()) || {}; }
  function chosen() { return cfg().uids || []; }
  function on() { app(); var w = cfg().who; return !!(A && A.S && A.S.callFn && (((w === "owner" || w === "some") && A.isMainOwner()) || (w === "wh" && A.hasWh()) || (w === "some" && A.hasWh() && chosen().indexOf(A.st.user.uid) >= 0))); }
  // 8.9.155 (owner): "Auto" tick at the top of Goods IN – ticked = AI works, unticked = manual, no AI at all. Remembered per person on this phone; starts unticked.
  function autoKey() { return "ezstaff-ai-auto-" + ((A.st.user && A.st.user.uid) || ""); }
  function auto() { try { return on() && localStorage.getItem(autoKey()) === "1"; } catch (x) { return false; } }
  function autoTxt(a, items) { return !a ? "OFF – manual, you type everything" : items === "veh" ? "ON – take the photo of the registration card, the boxes fill by themselves" : items ? "ON – tap + Add item and take the photo, it fills by itself" : "ON – take the photo, the name and quantity fill by themselves"; }
  function autoBox(kind) {
    if (!on()) return "";
    var a = auto();
    return '<label class="card ai-auto' + (a ? " on" : "") + '"><span><b>✨ Auto</b><small>' + autoTxt(a, kind) + '</small></span><input type="checkbox" role="switch" data-ai-auto' + (kind ? '="' + kind + '"' : "") + (a ? " checked" : "") + "></label>";
  }
  function setAuto(t) {
    var a = t.checked, box = t.closest(".ai-auto");
    try { localStorage.setItem(autoKey(), a ? "1" : "0"); } catch (x) { /* storage full: stays as before */ }
    box.classList.toggle("on", a);
    box.querySelector("small").textContent = autoTxt(a, t.getAttribute("data-ai-auto"));
    var l = document.querySelector(".ai-list");
    if (l) l.classList.toggle("off", !a);
    if (Z.card) Z.card();
    Array.prototype.forEach.call(document.querySelectorAll(".wh-item"), function (row) {
      if (!a) { row.__aiTok = (row.__aiTok || 0) + 1; row.__aiBusy = false; var b = row.querySelector(".ai-box"); if (b) b.innerHTML = ""; } // an answer still on its way is thrown away
      else if (!inp(row, "desc").readOnly && EZWh.linePhotos(row.getAttribute("data-key")).length) again(row);
    });
  }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  /** 8.9.166 (owner: "Auto only, remove the AI"): the work screens say only "Auto"; server messages lose the word too (App settings keep it) */
  function plain(x, o) {
    if (o.op !== "item" && o.op !== "list" && o.op !== "vehcard" && o.op !== "incident" && o.op !== "cbm" || !x.message) return x;
    x.message = x.message.replace(/^AI didn't answer/, "No answer").replace(/^AI couldn't/, "Couldn't").replace(/^AI is/, "Auto is").replace(/\bAI (?=key|account|limit)/g, "").replace(/\bAI\b/g, "Auto");
    return x;
  }
  function call(o) {
    return A.S.callFn("ai", o).catch(function (x) { throw x.noServer ? new Error("The server part is not installed yet (EZ-server-update.bat).") : /^internal$/i.test(x.message) ? new Error("No answer. Try again, or type it.") : plain(x, o); });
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
  function again(row) { if (!row.__aiBusy) boxOf(row).innerHTML = '<button type="button" class="ai-chip" data-ai="read">✨ Describe from the photo</button>'; }
  function read(row, photos) {
    var tok = row.__aiTok = (row.__aiTok || 0) + 1, before = inp(row, "desc").value, q0 = inp(row, "qty").value, box = boxOf(row);
    row.__aiBusy = true;
    box.innerHTML = '<span class="ai-wait"><i></i>✨ Looking at the photo…</span>';
    call({ op: "item", files: photos.slice(0, 3), names: EZWh.custNames((document.getElementById("f-customerId") || {}).value) }).then(function (r) {
      if (tok !== row.__aiTok || !row.isConnected) return;
      row.__aiBusy = false;
      var it = (r.items || [])[0], d = inp(row, "desc");
      if (!it) { box.innerHTML = '<span class="ai-note">Not sure what this is – please type it.</span> <button type="button" class="ai-chip" data-ai="read">↻ Try again</button>'; return; }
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
    boxOf(row).innerHTML = '<span class="ai-note">✨ Written automatically – check it.' + (row.__aiQty && Number(v("qty")) === row.__aiQty ? " <b>Qty " + row.__aiQty + " is a guess – count the goods.</b>" : "") + (h.length ? " Tap what is right:" : "") + '</span><div class="ai-chips">' + h.join("") + "</div>";
  }

  // ------------------------------------------------------------------ 2. packing list → goods lines
  function listBox(cid) {
    var at = cid ? ' data-cid="' + e(cid) + '"' : "";
    return on() ? '<div class="card ai-list' + (auto() ? "" : " off") + '"><div>' + (cid ? "<b>✨ Read an item list</b><span>Photo or PDF of the customer’s list – the items are made for you, you check and save.</span>" : "<b>✨ Read a packing list</b><span>Photo or PDF – the goods lines fill by themselves, you check them.</span>") + '</div><div class="row">' +
      '<label class="btn small primary">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-ai-file' + at + ' hidden></label>' +
      '<label class="btn small">Choose photo / PDF<input type="file" accept="image/*,application/pdf" multiple data-ai-file' + at + ' hidden></label></div></div>' : "";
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
  function readList(files, cid) {
    if (Z.busy) return;
    if (files.length > 6) { A.toast("Up to 6 pages at one time"); return; }
    Z.busy = true;
    var form = cid ? document.body : document.getElementById("wh-form"), body, close, gone = false;
    A.sheet('<h2>✨ ' + (cid ? "Item list" : "Packing list") + '</h2><div class="ai-body"><p class="ai-wait"><i></i>Reading the list… this can take up to a minute.</p><div class="btn-row"><button class="btn" data-close>Cancel</button></div></div>',
      function (el, c) { body = el.querySelector(".ai-body"); close = c; });
    Promise.all(files.map(asUrl)).then(function (u) { return call({ op: "list", files: u }); }).then(function (r) {
      Z.busy = false;
      gone = !body.isConnected || !form.isConnected;
      if (gone) return;
      if (!r.lines.length) throw new Error(r.isList ? "Couldn't read any goods line. Take a clearer photo, from straight above." : "This doesn't look like a list of goods.");
      if (cid && r.lines[0].name === undefined) throw new Error("The server part is old – run EZ-server-update.bat once, then try again.");
      Z.list = { r: r, close: close, cid: cid };
      body.innerHTML = cid ? reviewItems(r, cid) : review(r);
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
      if (l.code) o.code = l.code; // 8.9.217 the CODE box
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

  // ------------------------------------------------------------------ 3. Item list (8.9.156, owner: "we need here also the auto option")
  function norm(c) { return String(c || "").trim().toUpperCase().replace(/\s+/g, "-"); }
  /** one of our own shelf labels in the photo is not the item's barcode */
  function shelf(s) { return !!(window.EZLocs && EZLocs.meta("", s)); }
  function same(a, b) { return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase(); }
  /** top of the "New item" sheet while Auto is on */
  function itemBox() {
    return auto() ? '<div class="ai-item"><div class="row"><label class="btn small primary">' + A.ICON.camera + 'Photo of the item<input type="file" accept="image/*" capture="environment" data-ai-item hidden></label>' +
      '<label class="btn small">Choose<input type="file" accept="image/*" multiple data-ai-item hidden></label></div><div class="ai-box" aria-live="polite"><span class="ai-note">✨ Take the photo with the label in view – the boxes fill by themselves, you check and save.</span></div></div>' : "";
  }
  function itemWire(f, cid) {
    var box = f.querySelector(".ai-item .ai-box"), tok = 0, mine = {}, files = [], chips = {};
    if (!box) return;
    var el = function (k) { return f.querySelector('[name="' + k + '"]'); };
    // fills only an empty box, or one that still holds what AI wrote before – never what the person typed
    var free = function (k) { var i = el(k); return k === "pkg" ? i.value === (mine.pkg || "cm") && !i.__hand : !i.value.trim() || i.value === mine[k]; };
    var put = function (k, v) {
      if (!v || !free(k)) return false;
      var i = el(k); i.value = v; mine[k] = i.value; i.classList.add("ai-guess");
      return true;
    };
    f.addEventListener("input", function (ev) { if (ev.target.classList) ev.target.classList.remove("ai-guess"); });
    el("pkg").addEventListener("change", function () { this.__hand = true; this.classList.remove("ai-guess"); });
    function show(h) { box.innerHTML = h; }
    function readNow() {
      var t = ++tok, l = files.slice(0, 3);
      show('<span class="ai-wait"><i></i>✨ Looking at the photo…</span>');
      Promise.all([
        Promise.all(l.map(function (x) { return A.compressImage(x, 1568, 450000); })).then(function (u) { return call({ op: "item", files: u, names: EZWh.custItems(cid, true).map(function (x) { return x.name; }).slice(0, 80) }); }),
        // the barcode is read by the scanner in the phone (exact), not by AI
        window.EZScan && EZScan.readFile ? Promise.all(l.map(EZScan.readFile)) : []
      ]).then(function (a) {
        if (t !== tok || !f.isConnected) return;
        var it = (a[0].items || [])[0], more = (a[0].items || []).slice(1);
        var bar = a[1].map(function (s) { return String(s || "").split(/\s*\|\s*|[\r\n]+/)[0].trim(); }).filter(function (s) { return s && s.length <= 60 && !/^https?:/i.test(s) && (EZScan.parse(s) || {}).kind !== "pid" && !shelf(s); })[0] || "";
        var all = EZWh.custItems(cid, true), h = [], warn = [];
        if (!it && !bar) { show('<span class="ai-note">Not sure what this is – please type it.</span> <button type="button" class="ai-chip" data-aii="again">↻ Try again</button>'); return; }
        it = it || { desc: "" };
        put("name", it.desc); put("code", norm(it.code)); put("barcode", bar); put("pkg", it.pkg); put("per", it.per > 1 ? it.per : "");
        var cb = el("cbm"), hand = !cb.readOnly && cb.value.trim(); // a CBM the person typed stays
        if (it.l && it.w && it.h && !hand && free("l") && free("w") && free("h")) { put("l", it.l); put("w", it.w); put("h", it.h); if (f.__cbm) f.__cbm(); }
        all.forEach(function (x) {
          if ((it.code && norm(x.code) === norm(it.code)) || (bar && same(x.barcode, bar)) || (it.desc && same(x.name, it.desc))) warn.push(x.code + " · " + x.name);
        });
        chips = { bar: norm(bar).slice(0, 40), next: EZWh.nextCode(cid), code: norm(it.code), name: it.desc };
        if (chips.name && el("name").value !== chips.name) h.push('<button type="button" class="ai-chip" data-aii="name">Use “' + e(chips.name) + "”</button>");
        if (chips.code && el("code").value !== chips.code) h.push('<button type="button" class="ai-chip" data-aii="code">Code ' + e(chips.code) + "?</button>");
        if (!el("code").value) {
          if (chips.bar) h.push('<button type="button" class="ai-chip" data-aii="bar">Use the barcode as the code</button>');
          h.push('<button type="button" class="ai-chip" data-aii="next">Use the next number: ' + e(chips.next) + "</button>");
        }
        if (it.exp && !el("fefo").checked) h.push('<button type="button" class="ai-chip" data-aii="fefo">An expiry date is printed – switch on FEFO</button>');
        show((warn.length ? '<div class="banner warn">⚠ Looks like it is already on the list: <b>' + e(warn.slice(0, 3).join(", ")) + "</b></div>" : "") +
          '<span class="ai-note">✨ Filled automatically – check the orange boxes.' + (more.length ? " Also in the photo: " + e(more.map(function (x) { return x.desc; }).join(", ")) + "." : "") + (el("code").value ? "" : " <b>No item code seen – type it, or tap:</b>") +
          '</span><div class="ai-chips">' + h.join("") + "</div>");
      }).catch(function (x) {
        if (t === tok && f.isConnected) show('<span class="ai-note bad">' + e(x.message) + '</span> <button type="button" class="ai-chip" data-aii="again">↻ Try again</button>');
      });
    }
    f.addEventListener("change", function (ev) {
      var i = ev.target;
      if (!i.hasAttribute || !i.hasAttribute("data-ai-item") || !i.files.length) return;
      files = Array.prototype.slice.call(i.files, 0, 3); i.value = "";
      readNow();
    });
    box.addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-aii]"), a = b && b.getAttribute("data-aii");
      if (!a) return;
      if (a === "again") { readNow(); return; }
      if (a === "fefo") el("fefo").checked = true;
      else if (a === "name") el("name").value = mine.name = chips.name;
      else { el("code").value = mine.code = chips[a]; Array.prototype.forEach.call(box.querySelectorAll('[data-aii="bar"],[data-aii="next"],[data-aii="code"]'), function (x) { x.remove(); }); }
      b.remove();
    });
  }

  // ------------------------------------------------------------------ 4. registration card photo → vehicle form (8.9.158)
  var CARD = [["plate", "Plate"], ["model", "Make / model"], ["type", "Type"], ["year", "Year"], ["color", "Colour"], ["licPurpose", "License purpose"], ["regIssued", "Issued on"], ["regOwner", "Owner"], ["regOwnerNo", "Owner no."],
    ["insCo", "Insurance company"], ["insNo", "Policy no."], ["regExpiry", "Expiry date"], ["chassis", "Chassis no."], ["engineNo", "Engine no."], ["shape", "Body"], ["seats", "Passengers"], ["weight", "Weight"], ["payload", "Load"]];
  /** o: {isNew, id, company, purposes [], vehicles(), fresh() → photos added now, saved() → Promise of the photos already on the vehicle}. Returns read(): called after a photo was added. */
  function cardWire(f, o) {
    var box = f.querySelector(".ai-card"), tok = 0, mine = {}, last = {}, shot = "";
    if (!box) return null;
    var el = function (k) { return f.querySelector('[name="' + k + '"]'); };
    var plain = function (s) { s = String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9\u0600-\u06ff.]/g, ""); return s && !isNaN(s) ? String(Number(s)) : s; };
    // only an empty box, AI's own earlier value, or an untouched starting value of a new vehicle – never what a person typed or saved
    var free = function (k) { var i = el(k); return !i.value.trim() || (mine[k] !== undefined && i.value === mine[k]) || (o.isNew && !i.__hand && (k === "type" || (k === "regOwner" && i.value === o.company))); };
    var set = function (k, v) { var i = el(k); i.value = v; mine[k] = i.value; i.classList.add("ai-guess"); };
    var label = function (k) { return CARD.filter(function (c) { return c[0] === k; })[0][1]; };
    var show = function (h) { box.innerHTML = h; };
    var hand = function (ev) { if (ev.target.classList) { ev.target.classList.remove("ai-guess"); ev.target.__hand = true; } };
    f.addEventListener("input", hand); f.addEventListener("change", hand);
    function idle() {
      tok++;
      if (!auto()) { show(""); return; }
      show('<span class="ai-note">✨ Take a clear, straight photo of the whole card – the boxes fill by themselves, you check and save.</span>' + (o.fresh().length || o.hasSaved ? '<div class="ai-chips"><button type="button" class="ai-chip" data-aiv="read">✨ Fill the boxes from the card photo</button></div>' : ""));
    }
    function read() {
      if (!auto()) return;
      var t = ++tok, l = o.fresh().slice(-3);
      show('<span class="ai-wait"><i></i>✨ Reading the card…</span>');
      (l.length ? Promise.resolve(l) : o.saved()).then(function (u) {
        u = u.filter(Boolean).slice(-3);
        if (!u.length) throw new Error("Take a photo of the card first.");
        shot = u[0];
        return call({ op: "vehcard", files: u });
      }).then(function (r) {
        if (t !== tok || !f.isConnected) return;
        if (!r.v) throw new Error("Unknown request.");
        if (!r.isCard) { show('<span class="ai-note bad">This doesn’t look like a registration card. Take the photo again, or type it.</span> <button type="button" class="ai-chip" data-aiv="read">↻ Try again</button>'); return; }
        r.v.licPurpose = o.purposes[r.v.licPurpose] || "";
        last = r;
        var fuel = el("fuelType"), typeFree = free("type");
        CARD.forEach(function (c) { var k = c[0]; if (r.v[k] && free(k)) set(k, r.v[k]); });
        if (o.isNew && r.v.type && typeFree && !fuel.__hand) { fuel.value = /lorry|truck|bus|forklift/i.test(r.v.type) ? "diesel" : "petrol"; fuel.classList.add("ai-guess"); }
        draw();
      }).catch(function (x) {
        if (t !== tok || !f.isConnected) return;
        show('<span class="ai-note bad">' + e(/unknown request/i.test(x.message) ? "The server part is old – run EZ-server-update.bat once, then try again." : x.message) + '</span> <button type="button" class="ai-chip" data-aiv="read">↻ Try again</button>');
      });
    }
    function draw() {
      var v = last.v, warn = [], diff = [], none = [], today = A.today();
      CARD.forEach(function (c) {
        var k = c[0];
        if (!v[k]) { if (!el(k).value && k !== "engineNo") none.push(c[1]); } else if (plain(el(k).value) !== plain(v[k])) diff.push(k);
      });
      var un = last.unsure.filter(function (k) { return v[k]; }).map(label);
      if (un.length) warn.push("Hard to read – check well: <b>" + e(un.join(", ")) + "</b>");
      if (v.chassis && !/^[A-HJ-NPR-Z0-9]{17}$/.test(v.chassis)) warn.push("Chassis no. is normally 17 letters / numbers without I, O, Q – this one has " + v.chassis.length + ". Compare it with the card.");
      if (v.regExpiry && v.regExpiry < today) warn.push("This card expired on " + e(A.fmtDate(v.regExpiry)) + ".");
      if (v.regIssued && (v.regIssued > today || (v.regExpiry && v.regExpiry <= v.regIssued))) warn.push("The issue date and expiry date don’t fit together – check both.");
      o.vehicles().forEach(function (x) {
        if (x.id === o.id) return;
        if (v.plate && plain(x.plate).replace(/\D/g, "") === v.plate.replace(/\D/g, "")) warn.push("Plate " + e(v.plate) + " is already in the app: <b>" + e(x.plate + " " + (x.model || "")) + "</b>");
        else if (v.chassis && plain(x.chassis) === plain(v.chassis)) warn.push("This chassis no. is already on <b>" + e(x.plate) + "</b>");
      });
      show((warn.length ? '<div class="banner warn">⚠ ' + warn.join("<br>⚠ ") + "</div>" : "") +
        '<span class="ai-note">✨ Filled automatically – check the orange boxes. <b>Compare the plate, chassis no., policy no. and expiry date with the card.</b>' + (o.isNew ? " Fuel is not on the card – choose it yourself." : "") +
        (none.length ? "<br>Not found on the photo: " + e(none.join(", ")) + "." : "") + (diff.length ? "<br>The card says something different – tap to use it:" : "") + '</span><div class="ai-chips">' +
        diff.map(function (k) { return '<button type="button" class="ai-chip" data-aiv="use" data-k="' + k + '">' + e(label(k) + ": " + (/^reg(Expiry|Issued)$/.test(k) ? A.fmtDate(v[k]) : v[k])) + "</button>"; }).join("") +
        '<button type="button" class="ai-chip add" data-aiv="open">🔍 Open the card</button><button type="button" class="ai-chip add" data-aiv="read">↻ Read again</button></div>');
    }
    box.addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-aiv]"), a = b && b.getAttribute("data-aiv");
      if (a === "read") read();
      else if (a === "open") A.photoViewer(shot, "Registration card");
      else if (a === "use") { set(b.getAttribute("data-k"), last.v[b.getAttribute("data-k")]); draw(); }
    });
    Z.card = function () { if (f.isConnected) idle(); };
    idle();
    return read;
  }

  /** a customer's list → new items: every line with its own code, nothing saved before the tap */
  function reviewItems(r, cid) {
    var have = {}, seen = {}, skip = [], old = 0, twice = 0, rows = [];
    EZWh.custItems(cid, true).forEach(function (x) { have[norm(x.code)] = x; });
    r.lines.forEach(function (l) { if (l.code) skip.push(norm(l.code)); });
    r.lines.forEach(function (l, i) {
      var c = norm(l.code), key = c || "n:" + l.name.toLowerCase(), f = [], own = !!c, ex = have[c];
      if (seen[key]) { twice++; return; } // the same item on two lines of a packing list = one item
      seen[key] = 1;
      if (!c) ex = EZWh.custItems(cid, true).filter(function (x) { return same(x.name, l.name); })[0];
      if (ex) { old++; rows.push('<div class="ai-line done"><span><b>' + e(ex.code + " · " + ex.name) + "</b><small>✓ Already on the list</small></span></div>"); return; }
      if (!c) { c = EZWh.nextCode(cid, skip); skip.push(c); }
      if (!own) f.push("no code on the paper – " + c + " is only our next number");
      if (l.unsure) f.push("hard to read");
      if (!l.name) f.push("no name");
      rows.push('<div class="ai-line it' + (f.length ? " chk" : "") + '" data-ai-r="' + i + '"><input type="checkbox" aria-label="Add this item"' + (l.name ? " checked" : "") + '><span><span class="ai-two"><input data-r="code" aria-label="Item code" autocapitalize="characters" autocomplete="off" maxlength="40" class="' + (own ? "" : "ai-guess") + '" value="' + e(c) + '"><input data-r="name" aria-label="Item name" autocomplete="off" value="' + e(l.name) + '"></span><small>' +
        e([l.pkg ? EZWh.pkgName(l.pkg) : "package: Other", l.per > 1 ? l.per + " in each" : "", l.l && l.w && l.h ? l.l + " × " + l.w + " × " + l.h + " cm" : "", l.exp ? "FEFO (has an expiry date)" : ""].filter(Boolean).join(" · ")) +
        "</small>" + (f.length ? "<em>⚠ " + e(f.join(" · ")) + "</em>" : "") + "</span></div>");
    });
    var n = rows.length - old;
    return '<p class="sub">' + A.plural(n, "new item") + (old ? " · " + old + " already on the list" : "") + (twice ? " · " + twice + " repeated lines left out" : "") + ". Check the codes and names with the paper. This adds no stock.</p>" +
      '<div class="ai-lines">' + rows.join("") + '</div><div class="banner bad" data-ai-msg hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button>' + (n ? '<button type="button" class="btn primary" data-ai="saveitems">Save the ticked items</button>' : "") + "</div>";
  }
  function saveItems(btn) {
    var s = Z.list, body = btn.closest(".ai-body"), msg = body.querySelector("[data-ai-msg]");
    var pick = Array.prototype.filter.call(body.querySelectorAll("[data-ai-r]"), function (x) { return x.querySelector("input[type=checkbox]").checked; }).map(function (x) {
      var l = s.r.lines[Number(x.getAttribute("data-ai-r"))], g = function (k) { return x.querySelector('[data-r="' + k + '"]').value; };
      return { code: g("code"), name: g("name"), pkg: l.pkg, per: l.per, l: l.l && l.w && l.h ? l.l : 0, w: l.l && l.w && l.h ? l.w : 0, h: l.l && l.w && l.h ? l.h : 0, fefo: !!l.exp };
    });
    if (!pick.length) { A.toast("Tick at least one item"); return; }
    btn.disabled = true; msg.hidden = true;
    EZWh.addItems(s.cid, pick).then(function () { s.close(); Z.list = null; A.toast(A.plural(pick.length, "item") + " saved"); })
      .catch(function (x) { btn.disabled = false; msg.hidden = false; msg.textContent = x.message; });
  }

  // ------------------------------------------------------------------ App settings card (main EZ Management account)
  function load() {
    if (Z.loading) return;
    Z.loading = true;
    call({ op: "status" }).then(function (r) { Z.st = r; Z.err = ""; }).catch(function (x) { Z.err = x.message; Z.st = Z.st || {}; }).then(function () { Z.loading = false; A.refresh(); });
  }
  var WHO = [["off", "Off", "Nobody uses AI."], ["owner", "🧪 Only me", "Try it with real goods first."], ["some", "👥 People I choose", "You, and only the staff you tick by name."], ["wh", "Warehouse team", "Everyone who makes goods notes."]];
  /** 8.9.170: who can be ticked – people who may make goods notes (without that they never see the Goods IN page). */
  function canTick() { return (A.st.users || []).filter(function (u) { return u.pending !== true && A.hasWh(u) && u.uid !== A.st.user.uid; }).sort(function (a, b) { return String(a.name || "").localeCompare(String(b.name || "")); }); }
  function ppl(n) { return n === 1 ? "1 person" : n + " people"; }
  function useOf(uid) { var n = ((Z.st && Z.st.byUser) || {})[uid] || 0; return n ? A.plural(n, "time") + " this month" : ""; }
  function someList() {
    var l = canTick().filter(function (u) { return chosen().indexOf(u.uid) >= 0; });
    return '<div class="ai-some"><b>👥 ' + ppl(l.length) + " chosen</b>" + (l.length ? "<ul>" + l.map(function (u) { var c = useOf(u.uid); return "<li>" + e(u.name) + (c ? ' <span class="sub">· ' + c + "</span>" : "") + "</li>"; }).join("") + "</ul>" : "") +
      '<button type="button" class="btn small" data-ai="pick">✏️ Change people</button></div>';
  }
  function pick() {
    if (!Z.st.some) { A.toast("The server part is old – run EZ-server-update.bat once, then try again.", "error"); return; }
    var l = canTick(), was = chosen();
    if (!l.length) { A.toast("Nobody can make goods notes yet – tick “Warehouse IN/OUT” on People first.", "error"); return; }
    A.sheet("<h2>✨ Who can use Auto?</h2>" + '<p class="sub">Tick the names. You always have it. Each photo they read costs a little from your monthly limit.</p><form class="stack ai-pick"><div class="ai-ppl">' + l.map(function (u) {
      var c = useOf(u.uid);
      return '<label><input type="checkbox" value="' + e(u.uid) + '"' + (was.indexOf(u.uid) >= 0 ? " checked" : "") + "><span><b>" + e(u.name) + "</b><small>" + e(A.roleOf(u)) + (c ? " · " + c : "") + "</small></span></label>";
    }).join("") + '</div><p class="sub">Name not here? Tick “Warehouse IN/OUT” for that person on the People page first.</p><div class="banner bad" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></div></form>', function (el, close) {
      var f = el.querySelector("form"), msg = f.querySelector(".banner"), b = f.querySelector(".primary");
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var ids = Array.prototype.map.call(f.querySelectorAll("input:checked"), function (i) { return i.value; });
        msg.hidden = true;
        if (!ids.length) { msg.hidden = false; msg.textContent = "Tick at least one person – or choose “Only me”."; return; }
        b.disabled = true;
        call({ op: "setCfg", who: "some", cap: Z.st.cap, uids: ids }).then(function () {
          close(); A.toast("Saved – " + ppl(ids.length) + " can use Auto"); load();
        }).catch(function (x) { b.disabled = false; msg.hidden = false; msg.textContent = x.message; });
      });
    });
  }
  function card() {
    app();
    var h = '<div class="section-title"><h2>✨ AI (Claude)</h2></div>';
    if (!Z.st) { load(); return h + '<div class="card empty">Loading…</div>'; }
    var s = Z.st;
    return h + '<div class="card stack ai-set">' + (Z.err ? '<div class="banner bad">' + e(Z.err) + ' <button type="button" class="link" data-ai="reload">Try again</button></div>' : "") +
      '<p class="sub" style="margin:0">Goods IN and Item list: AI writes the description from the photo and reads packing lists. Vehicles: AI reads the registration card. A person always checks and saves. The photos go to Anthropic (Claude) to be read.</p>' +
      (s.hasKey ? '<div class="spread"><b>Key</b><span class="chip ok">✓ Saved</span></div>' +
        '<div class="spread"><b>Used this month</b><span>' + (s.n || 0) + " times · about $" + (s.usd || 0).toFixed(2) + " of $" + s.cap + "</span></div>" +
        '<div class="as-fmts">' + WHO.map(function (w) { return '<button type="button" class="card as-fmt' + (s.who === w[0] ? " on" : "") + '" data-ai="who" data-v="' + w[0] + '"><b class="as-tt">' + w[1] + '</b><span class="as-tx">' + w[2] + '</span><span class="as-pick">' + (s.who === w[0] ? "✓ In use" : "Use this") + "</span></button>"; }).join("") + "</div>" + (s.who === "some" ? someList() : "") +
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
    if (a === "saveitems") { saveItems(el); return; }
    if (a === "reload") { load(); return; }
    if (a === "pick" || (a === "who" && el.getAttribute("data-v") === "some")) { pick(); return; }
    if (a === "who") { if (Z.st.who !== el.getAttribute("data-v")) setting({ op: "setCfg", who: el.getAttribute("data-v"), cap: Z.st.cap }, "Saved", el); return; }
    if (a === "cap") { setting({ op: "setCfg", who: Z.st.who, uids: chosen(), cap: Number(document.getElementById("ai-cap").value) }, "Monthly limit saved", el); return; }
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
    readList(f, t.getAttribute("data-cid") || "");
  });
  // ------------------------------------------------------------------ 5. staff incident photo → a draft of what can be seen (8.9.207; only when a person taps it, never by itself)
  function incident(files, o) {
    return call({ op: "incident", files: files.slice(0, 3), kind: o.kind || "", work: o.work || "", place: o.place || "" }).catch(function (x) { throw /Unknown request/.test(x.message) ? new Error("The server part is old – run EZ-server-update.bat once, then try again.") : x; }).then(function (r) {
      if (!r.useful) throw new Error("The photo doesn't show enough. Take a clear photo of the place, or type it.");
      return "The photo shows: " + r.shows + (r.reason ? "\nPossible reason: " + r.reason : "") + (r.unsafe.length ? "\nUnsafe: " + r.unsafe.join(", ") : "");
    });
  }
  // ------------------------------------------------------------------ 6. calculator: a guess of the sizes from a photo (8.9.216; only with a tap, never saved on a note)
  function sizes(file) {
    return A.compressImage(file, 1600, 900000).then(function (d) { return call({ op: "cbm", files: [d] }); }).catch(function (x) {
      throw /Unknown request/.test(x.message) ? new Error("The server part is old – run EZ-server-update.bat once, then try again.") : x;
    }).then(function (r) {
      if (!r.goods.length) throw new Error("No goods seen. Take a clearer photo, or type the sizes.");
      return r;
    });
  }
  window.EZAI = { on: on, sizes: sizes, incident: incident, autoBox: autoBox, photo: photo, listBox: listBox, itemBox: itemBox, itemWire: itemWire, cardWire: cardWire, card: card };
})();
