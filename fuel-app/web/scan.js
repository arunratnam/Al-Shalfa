/* EZ Scan (7.14): one QR scanner for the whole app.
 *  - Warehouse clock-in posters (#/scan/w/<warehouse>): scan = clock in / move here / clock out, GPS saved as always.
 *  - Pallet labels from a Goods IN note (#/scan/l/<note>/<line>/<qty>/<label no>): scan = pallet card (what, whose, where,
 *    how many left, history); on a Goods OUT note, scan = the goods go on the note.
 *  - Goods note PDFs carry a QR (#/scan/n/<note>): scan = open the note.
 * The codes are plain links to the app, so a normal phone camera opens them too (sign in first).
 * window.EZScan = { open(opts), parse(text), url(kind, parts), labels(note), qrSvg(text, px) }
 */
(function () {
  "use strict";
  var A = null;
  var SC = { auto: "", pending: null, cam: null };

  function e(s) { return A.esc(s); }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  document.addEventListener("click", function (ev) {
    var a = ev.target.closest && ev.target.closest("a[data-hback]");
    if (!a) return;
    ev.preventDefault(); history.back();
  });
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function whList() { return A.tcfg().warehouses || []; }
  function whOf(id) { return whList().filter(function (w) { return w.id === id; })[0] || null; }
  function pkgName(k) { return window.EZWh && EZWh.pkgName ? EZWh.pkgName(k) : k || ""; }
  function fq(q, per) { return window.EZInv && EZInv.fq ? EZInv.fq(q, per) : String(q); }

  // ------------------------------------------------------------------ codes

  /** The app's own address: the codes open the app on any phone. */
  function base() {
    var u = A.C.updateUrl || (location.origin + location.pathname);
    return u.replace(/[#?].*$/, "").replace(/index\.html$/, "");
  }
  function url(kind, parts) { return base() + "#/scan/" + kind + "/" + parts.map(function (p) { return encodeURIComponent(p); }).join("/"); }
  /** Pallet ID printed on each label: P + Goods IN number + line + label, e.g. P2026-0901-1-3 (typed or read from a barcode). */
  function pidOf(m, line, n) { return "P" + String(m.no || "").replace(/^IN-/i, "") + "-" + (line + 1) + "-" + n; }
  /** 8.5: label k of a line → its Pallet ID (the barcode on the goods when scanned) and its shelf. */
  function pidK(m, line, k) { return window.EZWh && EZWh.pidFor ? EZWh.pidFor(m, line, k) : pidOf(m, line, k); }
  function locK(m, line, k) { var it = (m.items || [])[line] || {}; return window.EZInv && EZInv.palletLoc ? EZInv.palletLoc(it, pidK(m, line, k)) : String(it.loc || "").toUpperCase(); }
  var PID = /^P(\d{4})-(\d+)-(\d+)-(\d+)$/i;
  function parse(text) {
    text = String(text || "").trim();
    // 8.9.243: the printed yellow shelf labels hold a second, hidden line after the shelf code ("SH-GR1-A-005" + new line + "1")
    var two = /^([A-Z]{1,4}-[A-Z0-9\-]*\d)[ \t]*[\r\n]+\s*\d{1,3}$/i.exec(text);
    if (two) text = two[1];
    var lm = /#\/scan\/loc\/([^\/\s?#]*)\/([^\s?#]+)/.exec(text);
    if (lm) { var dl = function (x) { try { return decodeURIComponent(x); } catch (er) { return x; } }; return { kind: "loc", wh: dl(lm[1]) === "_" ? "" : dl(lm[1]), loc: dl(lm[2]).toUpperCase() }; }
    var pm = PID.exec(text.replace(/\s+/g, ""));
    if (pm) return { kind: "pid", noteNo: "IN-" + pm[1] + "-" + pm[2], line: Number(pm[3]) - 1, n: Number(pm[4]), pid: text.toUpperCase() };
    var m = /#\/scan\/([wnlv])\/([^\s?#]+)/.exec(text);
    // any other short code (typed, or a barcode / QR you printed yourselves) = a location code
    if (!m) return /^[A-Z0-9][A-Z0-9 \-\/._]{0,23}$/i.test(text) && !/^https?:/i.test(text) ? { kind: "loc", wh: "", loc: text.toUpperCase().replace(/\s+/g, " "), raw: text } : null;
    var p = m[2].split("/").map(function (x) { try { return decodeURIComponent(x); } catch (er) { return x; } });
    if (m[1] === "w") return { kind: "w", wh: p[0] };
    if (m[1] === "n") return { kind: "n", note: p[0] };
    if (m[1] === "v") return { kind: "v", vid: p[0] }; // 8.9.64 vehicle QR sticker
    return { kind: "l", note: p[0], line: Number(p[1]) || 0, q: Number(p[2]) || 0, n: Number(p[3]) || 0, of: Number(p[4]) || 0 };
  }
  function qr(text) {
    var q = window.qrcode(0, "M");
    q.addData(text);
    q.make();
    return q;
  }
  /** A QR code as an SVG (sharp at any size). */
  function qrSvg(text, px) {
    var q = qr(text), n = q.getModuleCount(), d = "";
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) d += "M" + (c + 4) + " " + (r + 4) + "h1v1h-1z";
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + (n + 8) + " " + (n + 8) + '" width="' + px + '" height="' + px + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }
  /** A QR code drawn into a jsPDF page as squares (vector: prints sharp on any printer). */
  function qrPdf(doc, text, x, y, size) {
    var q = qr(text), n = q.getModuleCount(), s = size / (n + 6); // 3 modules of white all round
    doc.setFillColor(255, 255, 255);
    doc.rect(x, y, size, size, "F");
    doc.setFillColor(0, 0, 0);
    for (var r = 0; r < n; r++) {
      var c = 0;
      while (c < n) {
        if (!q.isDark(r, c)) { c++; continue; }
        var c0 = c;
        while (c < n && q.isDark(r, c)) c++;
        doc.rect(x + (c0 + 3) * s, y + (r + 3) * s, (c - c0) * s + 0.02, s + 0.02, "F");
      }
    }
  }

  // ------------------------------------------------------------------ the scanner

  function beep(ok) {
    try { if (navigator.vibrate) navigator.vibrate(ok ? 60 : [80, 60, 80]); } catch (er) {}
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      SC.ac = SC.ac || new Ctx();
      var o = SC.ac.createOscillator(), g = SC.ac.createGain();
      o.frequency.value = ok ? 1250 : 330;
      g.gain.setValueAtTime(0.18, SC.ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, SC.ac.currentTime + (ok ? 0.12 : 0.3));
      o.connect(g); g.connect(SC.ac.destination);
      o.start(); o.stop(SC.ac.currentTime + (ok ? 0.13 : 0.31));
    } catch (er) {}
  }
  /** 8.9.156 barcode / QR text in a photo file ("" when there is none) – used by the item sheet's AI photo */
  function readFile(f) {
    return new Promise(function (ok) {
      var img = new Image(), done = function (t) { URL.revokeObjectURL(img.src); ok(t || ""); };
      img.onload = function () { detector().then(function (read) { return read(img); }).then(done, function () { done(""); }); };
      img.onerror = function () { done(""); };
      img.src = URL.createObjectURL(f);
    });
  }
  function loadJsQR() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    if (SC.jsqr) return SC.jsqr;
    SC.jsqr = new Promise(function (ok, bad) {
      var s = document.createElement("script");
      s.src = "vendor/jsQR.min.js";
      s.onload = function () { ok(window.jsQR); };
      s.onerror = function () { SC.jsqr = null; bad(new Error("Couldn't load the QR reader. Check the connection.")); };
      document.head.appendChild(s);
    });
    return SC.jsqr;
  }
  /** Reads QR codes from the camera: the phone's own detector when there is one, otherwise jsQR. */
  function detector() {
    if ("BarcodeDetector" in window) {
      var want = ["qr_code", "code_128", "code_39", "code_93", "ean_13", "ean_8", "upc_a", "itf", "data_matrix"];
      return Promise.resolve(window.BarcodeDetector.getSupportedFormats ? window.BarcodeDetector.getSupportedFormats() : ["qr_code"]).then(function (has) {
        var f = want.filter(function (x) { return has.indexOf(x) >= 0; });
        if (f.indexOf("qr_code") < 0 || f.indexOf("code_128") < 0) throw new Error("no barcodes"); // 8.9.68: no 1D barcodes → ZXing reads them
        var bd = new window.BarcodeDetector({ formats: f });
        return function (src) { return bd.detect(src).then(function (r) { return r.length ? r[0].rawValue : null; }); };
      }).catch(jsqrReader);
    }
    return jsqrReader();
  }
  // 8.9.68 (owner: "barcode reader for everyone"): iPhone / PC browsers have no BarcodeDetector – ZXing (Apache-2.0, loaded only
  // when needed) reads barcodes (Code 128 / 39 / 93, EAN, UPC, ITF) and QR / Data Matrix; jsQR stays as a second try for QR
  function loadZx() {
    if (window.ZXing && window.ZXing.MultiFormatReader) return Promise.resolve(window.ZXing);
    if (SC.zx) return SC.zx;
    SC.zx = new Promise(function (ok, bad) {
      var s = document.createElement("script");
      s.src = "vendor/zxing.min.js";
      s.onload = function () { window.ZXing ? ok(window.ZXing) : bad(new Error("no ZXing")); };
      s.onerror = function () { SC.zx = null; bad(new Error("Couldn't load the barcode reader. Check the connection.")); };
      document.head.appendChild(s);
    });
    return SC.zx;
  }
  function jsqrReader() {
    return loadZx().then(function (Z) {
      var F = Z.BarcodeFormat, hints = new Map();
      hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [F.QR_CODE, F.CODE_128, F.CODE_39, F.CODE_93, F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.ITF, F.DATA_MATRIX, F.CODABAR]);
      hints.set(Z.DecodeHintType.TRY_HARDER, true);
      var rd = new Z.MultiFormatReader(); rd.setHints(hints);
      var cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
      return loadJsQR().catch(function () { return null; }).then(function (jsQR) {
        return function (src) {
          var w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height;
          if (!w || !h) return Promise.resolve(null);
          var k = Math.min(1, 1280 / Math.max(w, h));
          cv.width = Math.round(w * k); cv.height = Math.round(h * k);
          cx.drawImage(src, 0, 0, cv.width, cv.height);
          try {
            var r = rd.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cv))));
            if (r && r.getText()) return Promise.resolve(r.getText());
          } catch (er) { /* nothing found in this frame */ }
          if (!jsQR) return Promise.resolve(null);
          var img = cx.getImageData(0, 0, cv.width, cv.height), q = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
          return Promise.resolve(q ? q.data : null);
        };
      });
    }, function () { return qrOnly(); });
  }
  function qrOnly() {
    return loadJsQR().then(function (jsQR) {
      var cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
      return function (src) {
        var w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height;
        if (!w || !h) return Promise.resolve(null);
        var k = Math.min(1, 800 / Math.max(w, h));
        cv.width = Math.round(w * k); cv.height = Math.round(h * k);
        cx.drawImage(src, 0, 0, cv.width, cv.height);
        var img = cx.getImageData(0, 0, cv.width, cv.height), r = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
        return Promise.resolve(r ? r.data : null);
      };
    });
  }

  /** opts: {title, multi, onCode(code) → Promise<message>} ; without onCode the code is opened (clock in, pallet, note). */
  function open(opts) {
    A = window.EZApp;
    opts = opts || {};
    close();
    var ov = document.createElement("div");
    ov.className = "scan-ov";
    ov.innerHTML = '<div class="scan-top"><b>' + e(opts.title || "Scan a barcode or QR code") + '</b><button type="button" class="scan-x" aria-label="Close">×</button></div>' +
      '<div class="scan-view"><video playsinline muted autoplay></video><div class="scan-frame"><i></i><i></i><i></i><i></i><span class="scan-line"></span></div>' +
      '<div class="scan-hint">Point the camera at the barcode or QR code</div></div>' +
      '<div class="scan-bottom"><div class="scan-msg" aria-live="polite"></div>' + (opts.multi ? '<div class="scan-log"></div>' : "") +
      '<div class="scan-btns"><button type="button" class="btn small" data-sc="torch" hidden>🔦 Light</button>' +
      '<label class="btn small">🖼️ Photo of a code<input type="file" accept="image/*" data-sc="file" hidden></label>' +
      '<button type="button" class="btn small" data-sc="type">⌨️ Type the code</button>' +
      (opts.multi ? '<button type="button" class="btn small primary" data-sc="done">Done</button>' : "") + "</div></div>";
    document.body.appendChild(ov);
    document.body.classList.add("scan-on");
    var cam = SC.cam = { ov: ov, opts: opts, last: "", lastAt: 0, busy: false, stop: false, n: 0 };
    var video = ov.querySelector("video"), msg = ov.querySelector(".scan-msg");
    function say(t, cls) { msg.className = "scan-msg " + (cls || ""); msg.textContent = t; }
    ov.querySelector(".scan-x").onclick = close;
    ov.addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-sc]");
      if (!b) return;
      var a = b.getAttribute("data-sc");
      if (a === "done") close();
      else if (a === "torch" && cam.track) {
        cam.torch = !cam.torch;
        cam.track.applyConstraints({ advanced: [{ torch: cam.torch }] }).catch(function () {});
        b.classList.toggle("primary", cam.torch);
      } else if (a === "type") {
        var t = prompt("Type or paste the code (the link under the QR):");
        if (t) got(t);
      }
    });
    ov.querySelector('[data-sc="file"]').addEventListener("change", function (ev) {
      var f = ev.target.files && ev.target.files[0];
      ev.target.value = "";
      if (!f) return;
      say("Reading the photo…");
      var img = new Image();
      img.onload = function () {
        detector().then(function (read) { return read(img); }).then(function (t) {
          URL.revokeObjectURL(img.src);
          if (t) got(t); else { beep(false); say("No barcode or QR code found in that photo. Try closer, with the whole code in view and sharp.", "bad"); }
        }).catch(function (x) { say(x.message, "bad"); });
      };
      img.src = URL.createObjectURL(f);
    });

    function got(text) {
      var now = Date.now();
      if (text === cam.last && now - cam.lastAt < 2500) return;
      cam.last = text; cam.lastAt = now;
      // 8.5: opts.raw = any barcode / QR as it is (the Pallet ID barcodes stuck on the goods)
      var code = opts.raw ? (String(text || "").trim() ? { kind: "raw", text: String(text).trim(), code: parse(text) } : null) : parse(text);
      if (!code) {
        beep(false);
        say("This QR is not from " + (A.C.appName || "the app") + ".", "bad");
        if (!opts.multi) { close(); foreign(text); }
        return;
      }
      ov.classList.add("hit");
      setTimeout(function () { ov.classList.remove("hit"); }, 450);
      if (!opts.onCode) { beep(true); close(); handle(code, true); return; }
      if (!opts.multi) {
        beep(true); close();
        new Promise(function (r) { r(opts.onCode(code)); }).then(function (m) { if (m) A.toast(m); }, function (x) { beep(false); A.toast("✗ " + x.message, 6000); });
        return;
      }
      cam.busy = true;
      say("Checking…");
      new Promise(function (r) { r(opts.onCode(code)); }).then(function (m) {
        beep(true); cam.n++;
        say(m || "✓ Added", "good");
        logLine(m || "✓ Added", true);
        if (!opts.multi) close();
      }, function (x) {
        beep(false);
        say("✗ " + x.message, "bad");
        logLine("✗ " + x.message, false);
      }).then(function () { cam.busy = false; var d = ov.querySelector('[data-sc="done"]'); if (d) d.textContent = "Done (" + cam.n + ")"; });
    }
    function logLine(t, ok) {
      var lg = ov.querySelector(".scan-log");
      if (!lg) return;
      lg.insertAdjacentHTML("afterbegin", '<div class="' + (ok ? "ok" : "no") + '">' + e(t) + "</div>");
    }
    cam.got = got;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      say("This browser can't open the live camera. Use \"Photo of a code\" below.", "bad");
      return;
    }
    say("Starting the camera…");
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }).then(function (stream) {
      if (cam.stop) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      cam.stream = stream;
      cam.track = stream.getVideoTracks()[0];
      video.srcObject = stream;
      video.play().catch(function () {});
      try {
        var caps = cam.track.getCapabilities ? cam.track.getCapabilities() : {};
        if (caps.torch) ov.querySelector('[data-sc="torch"]').hidden = false;
      } catch (er) {}
      say("");
      return detector().then(function (read) {
        var tick = function () {
          if (cam.stop) return;
          if (cam.busy || video.readyState < 2) { setTimeout(tick, 200); return; }
          read(video).then(function (t) { if (t) got(t); }, function () {}).then(function () { setTimeout(tick, 160); });
        };
        tick();
      });
    }).catch(function (x) {
      var denied = x && (x.name === "NotAllowedError" || x.name === "SecurityError");
      say(denied ? "Camera not allowed. Allow the camera for the app in the phone's settings, or use \"Photo of a code\"." : "Couldn't open the camera: " + (x && x.message || x) + ". Use \"Photo of a code\".", "bad");
    });
  }
  function close() {
    var cam = SC.cam;
    if (!cam) return;
    cam.stop = true;
    if (cam.stream) cam.stream.getTracks().forEach(function (t) { t.stop(); });
    cam.ov.remove();
    document.body.classList.remove("scan-on");
    SC.cam = null;
  }
  window.addEventListener("hashchange", function () { if (SC.cam && !SC.cam.opts.multi) close(); });

  /** 8.9.68: any barcode / QR that is not an app code (or a plain code for people outside the warehouse) – show it, copy, share, open a link. */
  function foreign(text) {
    text = String(text || "");
    var url = /^https?:\/\/\S+$/i.test(text.trim()), digits = /^\d{8,14}$/.test(text.trim());
    A.sheet('<div class="sc-res"><div class="sc-res-ico">' + A.ICON.qr + '</div><div class="sc-res-k">' + (url ? "Link" : digits ? "Barcode number" : "Scanned code") + "</div>" +
      '<div class="sc-res-v" data-notr>' + e(text.slice(0, 600)) + "</div></div>" +
      '<div class="btn-row" style="margin-top:12px;flex-wrap:wrap">' + (url ? '<button class="btn primary" id="sc-open">↗ Open link</button>' : "") +
      '<button class="btn" id="sc-copy">📋 Copy</button>' + (navigator.share ? '<button class="btn" id="sc-share">↗ Share</button>' : "") +
      '<button class="btn" id="sc-again"><i class="qi">' + A.ICON.qr + '</i>Scan again</button><button class="btn' + (url ? "" : " primary") + '" data-close>Done</button></div>', function (box) {
      box.querySelector("#sc-copy").onclick = function () { try { navigator.clipboard.writeText(text).then(function () { A.toast("✅ Copied"); }, function () { A.toast("Couldn't copy"); }); } catch (er) {} };
      var sh = box.querySelector("#sc-share"); if (sh) sh.onclick = function () { navigator.share({ text: text }).catch(function () {}); };
      var op = box.querySelector("#sc-open"); if (op) op.onclick = function () { window.open(text.trim(), "_blank", "noopener"); };
      box.querySelector("#sc-again").onclick = function () { var c = box.querySelector("[data-close]"); if (c) c.click(); setTimeout(open, 120); };
    });
  }

  // ------------------------------------------------------------------ what a code does

  function clockTime() { var d = new Date(); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
  function handle(code, fromScan) {
    // 8.9.68: outside the warehouse a plain barcode / Pallet ID is just shown (copy / share)
    if ((code.kind === "loc" && code.raw != null) || code.kind === "pid") { if (!A.hasWh()) { foreign(code.raw != null ? code.raw : code.pid); return; } }
    if (code.kind === "v") { location.hash = "#/vt/v/" + code.vid; return; }
    if (code.kind === "n") { location.hash = "#/wh/m/" + code.note; return; }
    if (code.kind === "loc" && !code.wh && !code.notPallet && window.EZWh && EZWh.palletByCode && A.hasWh()) {
      // 8.5: a plain code may be a Pallet ID scanned onto a Goods IN line – else it is a location
      EZWh.palletByCode(code.loc).then(function (c) {
        if (!c && EZWh.looksPid(code.loc)) { A.toast("🏷️ Pallet " + code.loc + " is free – no goods on it yet. Scan it on a Goods IN line.", 6000); return; }
        handle(c || Object.assign({}, code, { notPallet: true }), fromScan);
      }, function () { handle(Object.assign({}, code, { notPallet: true }), fromScan); });
      return;
    }
    if (code.kind === "loc") { var lh = "#/scan/loc/" + encodeURIComponent(code.wh || "_") + "/" + encodeURIComponent(code.loc); if (location.hash === lh) A.route(); else location.hash = lh; return; }
    if (code.kind === "pid") {
      if (!window.EZWh || !A.hasWh()) { A.toast("Only warehouse staff can open pallets."); return; }
      EZWh.palletByPid(code).then(function (c) { handle(c, fromScan); }, function (x) { if (x && x.moved) handle(x.moved, fromScan); else A.toast(x.message, 6000); });
      return;
    }
    if (code.kind === "b") { // 8.9.14: a new pallet ID from a goods move → the shelf it is on now
      A.toast("🏷️ " + (code.pid || "Pallet") + " is at " + (code.loc || "no shelf"), 4000);
      var bh = "#/scan/loc/" + encodeURIComponent(code.wh || "_") + "/" + encodeURIComponent(code.loc || "");
      if (location.hash === bh) A.route(); else location.hash = bh;
      return;
    }
    if (code.kind === "l") {
      var h = "#/scan/l/" + [code.note, code.line, code.q, code.n, code.of].join("/");
      if (location.hash === h) A.route(); else location.hash = h;
      return;
    }
    if (code.kind === "w") {
      // 7.14.2: clocking in is by tapping the warehouse on Home again (owner's choice) – an old poster just opens Home
      A.toast("Clock in by tapping your warehouse on the Home screen.", 5000);
      location.hash = "#/home";
    }
  }
  /** The big "you're clocked in" card. */
  function done(r) {
    if (!r || r.kind === "out-sheet") return;
    var t = clockTime(), gps = r.dist == null ? "Location saved" : r.far ? "⚠ Your phone shows you " + (r.dist >= 1000 ? (r.dist / 1000).toFixed(1) + " km" : r.dist + " m") + " away from " + r.wh.name + ". The office sees this."
      : "📍 GPS confirms you are at " + r.wh.name + " (" + r.dist + " m)";
    A.sheet('<div class="scan-done' + (r.far ? " far" : "") + '"><div class="scan-tick"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg></div>' +
      "<h2>" + (r.kind === "switch" ? "Moved to " + e(r.wh.name) : "Clocked in at " + e(r.wh.name)) + '</h2><div class="scan-time">' + t + "</div>" +
      (r.kind === "switch" ? '<p class="sub">Left ' + e(r.from) + " at " + t + ".</p>" : "") +
      '<p class="scan-gps">' + e(gps) + '</p><p class="sub" style="font-size:12.5px"><i class="qi">' + A.ICON.qr + '</i>QR scan saved with your clock in.</p>' +
      '<button class="btn primary block" data-close>OK</button></div>');
  }

  // ------------------------------------------------------------------ pages

  function viewHome() {
    var u = A.st.user, isAdmin = A.isAdmin(), wh = A.hasWh(), clocks = A.clocks ? A.clocks(u) : !A.isMgmt(u);
    var card = function (icon, title, text) { return '<div class="scan-use"><span>' + icon + "</span><div><b>" + title + "</b><p>" + text + "</p></div></div>"; };
    return '<div class="scan-hero"><div class="scan-hero-ico">' + A.ICON.qr + "</div><h1>EZ Scan</h1><p>One scanner for every barcode and QR code.</p>" +
      '<button class="btn big block scan-go" data-scan="go"><i class="qi">' + A.ICON.qr + '</i>Start scanning</button></div>' +
      '<div class="section-title"><h2>What you can scan</h2></div><div class="card stack">' +
      card("🔎", "Any barcode or QR code", "Product barcodes (EAN / UPC), Code 128 / 39, QR codes and links – see the code, copy or share it.") +
      card("🚚", "Company vehicle stickers", "Scan the QR on a company vehicle to take it or give it back.") +
      (wh ? card("🏷️", "Pallet labels", "See whose goods, what, where, how many are left and every movement. On a Goods OUT note, scan the pallets going out and the note fills itself.") +
        card("📍", "Location codes", "Stick one on every rack / bay. Scan it to see everything stored there, or on a Goods IN line to fill the location.") +
        card("📄", "Goods IN / OUT note PDFs", "Opens the note in the app, so anyone can check a paper note is real.") : "") + "</div>" +
      (wh ? '<div class="section-title"><h2>Warehouse</h2></div><div class="card stack">' +
        '<button class="btn primary block" data-scan="to-out">📤 Scan → Goods OUT</button>' +
        '<p class="sub" style="margin:0;font-size:12.5px">Scan a pallet or a location: the Goods OUT note opens with the customer, warehouse, date and goods filled in – you only type how many go out.</p>' +
        '<button class="btn block" data-scan="loc-labels">📍 Print location codes (QR)</button>' +
        '<button class="btn block" data-scan="pre-labels">🏷️ Print pallet stickers in advance</button></div>' : "") +
      (isAdmin ? '<div class="section-title"><h2>For the office</h2></div><div class="card stack">' +
        '<p class="sub" style="margin:0;font-size:12.5px">Pallet labels: open any Goods IN note → 🏷️ Pallet labels.</p></div>' : "");
  }

  /** Opened from a phone's own camera (link on the poster). */
  function viewClock(wh) {
    var w = whOf(wh);
    if (!w) return '<div class="card empty"><b>Unknown warehouse</b>This QR is for a warehouse that is not in the app.</div>';
    return '<div class="scan-hero"><div class="scan-hero-ico">📍</div><h1>' + e(w.name) + "</h1><p>Clock-in point</p>" +
      '<button class="btn big block scan-go" data-scan="clock" data-wh="' + e(w.id) + '"><i class="qi">' + A.ICON.qr + '</i>Clock in / out here</button></div>' +
      '<p class="sub" style="text-align:center">Your location is checked and saved with the scan.</p>';
  }

  function viewPallet(p) {
    if (!A.hasWh()) return '<div class="card empty"><b>Pallet label</b>Only warehouse staff can open pallet details.</div>';
    var code = { kind: "l", note: p[2], line: Number(p[3]) || 0, q: Number(p[4]) || 0, n: Number(p[5]) || 0, of: Number(p[6]) || 0 };
    SC.pallet = code;
    return back("#/wh", "Warehouse") + '<div id="pallet-card"><div class="card empty"><b>Loading the pallet…</b></div></div>';
  }
  function fillPallet() {
    var host = document.getElementById("pallet-card"), code = SC.pallet;
    if (!host || !code) return;
    EZWh.noteById(code.note).then(function (m) {
      var it = (m.items || [])[code.line];
      if (!it) throw new Error("This line is no longer on note " + (m.no || "") + ".");
      var ik = EZInv.keyOf ? EZInv.keyOf(it) : it.stk || EZInv.itemKey(it.desc, it.pkg), loc = EZInv.palletLoc(it, code.pid || pidK(m, code.line, code.n));
      // 8.9.9: a pallet moved to another shelf / warehouse is followed there
      return EZInv.stockCust(m.customerId).then(function (stock) {
        var b = EZInv.follow(stock, ik, m.warehouse, loc, code.pid || (code.n ? pidK(m, code.line, code.n) : ""));
        if (b) loc = b.loc;
        var movedWh = b && b.wh !== m.warehouse ? b.wh : "";
        if (!document.getElementById("pallet-card")) return;
        var left = b ? b.qty : 0, per = b ? b.per : Number(it.per) || 0, empty = left <= 1e-9;
        var ev = b ? b.ev.slice().reverse() : [];
        host.innerHTML = '<div class="pallet ' + (empty ? "empty" : "") + '"><div class="pallet-top"><span>🏷️ Pallet label' + (code.n ? " " + code.n + (code.of ? " of " + code.of : "") : "") + "</span><span>" + e(code.pid || (code.n ? pidK(m, code.line, code.n) : m.no || "")) + "</span></div>" +
          '<div class="pallet-cust">' + e(m.customerName || "") + '</div><div class="pallet-item">' + e(it.desc || "") + '</div>' +
          '<div class="pallet-tags"><span>' + e(pkgName(it.pkg)) + (per > 1 ? " · " + per + " pcs each" : "") + "</span><span>" + e(m.warehouseName || "") + "</span>" + (it.dmg ? '<span class="bad">⚠ ' + (it.dmgQty || 0) + " damaged</span>" : "") + "</div>" +
          '<div class="pallet-loc"><small>Location' + (movedWh ? " · now at " + e((A.tcfg().warehouses || []).filter(function (w) { return w.id === movedWh; }).map(function (w) { return w.name; })[0] || movedWh) : "") + "</small><b>" + e(loc || "—") + "</b></div>" +
          '<div class="pallet-nums"><div><small>Received</small><b>' + e(fq(it.qty, it.per)) + "</b><span>" + e(A.fmtDate(m.date)) + "</span></div>" +
          '<div class="' + (empty ? "zero" : "now") + '"><small>In stock now</small><b>' + e(fq(Math.max(left, 0), per)) + "</b><span>" + (b ? n3(Math.max(b.cbm, 0)) + " CBM" : "—") + "</span></div>" +
          "<div><small>Taken out</small><b>" + e(fq(b ? b.outQ : 0, per)) + "</b><span>" + (b && b.outQ ? (b.ev.filter(function (x) { return x.type === "out"; }).length) + " notes" : "none yet") + "</span></div></div>" +
          (empty ? '<div class="banner warn" style="margin:0">This pallet is finished – nothing left at this location.</div>' : "") + "</div>" +
          '<div class="btn-row" style="margin:14px 0">' + (!empty ? '<button class="btn primary" data-scan="take">📤 Goods OUT from this pallet</button>' : "") +
          '<a class="btn" href="#/wh/m/' + e(m.id) + '">📄 Open ' + e(m.no || "the IN note") + "</a>" +
          '<button class="btn" data-scan="relabel" data-id="' + e(m.id) + '">🏷️ Print label again</button></div>' +
          '<div class="section-title"><h2>Movements</h2><span class="sub" style="margin:0">' + ev.length + "</span></div>" +
          (ev.length ? '<div class="list">' + ev.map(function (x) {
            if (x.adj) return '<a class="item" href="#/count/c/' + e(x.id) + '"><div class="main"><div class="t">📋 ' + e(x.from) + '</div><div class="s">' + e(A.fmtDate(x.date)) + "</div></div>" + '<div class="amt">' + (x.type === "mvin" ? "+" : "−") + e(fq(x.qty, per)) + "</div></a>";
            if (x.tr) return '<a class="item" href="#/mv/t/' + e(x.id) + '"><div class="main"><div class="t">⇄ ' + e(x.no) + " · " + (x.type === "mvin" ? "moved from " + e(x.from) : "moved to " + e(x.to)) + '</div><div class="s">' + e(A.fmtDate(x.date)) + "</div></div>" +
              '<div class="amt">' + (x.type === "mvin" ? "+" : "−") + e(fq(x.qty, per)) + "</div></a>";
            return '<a class="item mv-' + x.type + '" href="#/wh/m/' + e(x.id) + '"><div class="main"><div class="t">' + (x.type === "in" ? "▼ IN " : "▲ OUT ") + e(x.no) + '</div><div class="s">' + e(A.fmtDate(x.date)) + "</div></div>" +
              '<div class="amt">' + (x.type === "in" ? "+" : "−") + e(fq(x.qty, per)) + "</div></a>";
          }).join("") + "</div>" : '<div class="card empty">No movements</div>');
      });
    }).catch(function (x) { if (host) host.innerHTML = '<div class="card empty"><b>Couldn\'t open this pallet</b>' + e(x.message) + "</div>"; });
  }

  // ------------------------------------------------------------------ pallet labels (PDF)

  function labels(m) {
    A = window.EZApp;
    if (!m) return;
    var items = (m.items || []).map(function (it, i) { return { it: it, i: i }; }).filter(function (x) { return Number(x.it.qty) > 0; });
    if (!items.length) { A.toast("This note has no goods lines."); return; }
    var pallets = items.every(function (x) { return x.it.pkg === "pallet"; });
    var total = items.reduce(function (a, x) { return a + (Number(x.it.qty) || 0); }, 0);
    var each = pallets && total <= 80;
    A.sheet('<h2 style="margin:0 0 4px">🏷️ Pallet labels</h2><p class="sub" style="margin:0 0 10px">' + e(m.no) + " · " + e(m.customerName || "") + ". 4 labels on each A4 page – cut on the dashed lines.</p>" +
      '<div class="lb-seg"><button class="' + (each ? "on" : "") + '" data-lb="each">One per ' + (pallets ? "pallet" : "package") + '</button><button class="' + (each ? "" : "on") + '" data-lb="line">One per line</button></div>' +
      '<div class="stack lb-lines">' + items.map(function (x) {
        return '<label class="lb-line"><span><b>' + e(x.it.desc || "Line " + (x.i + 1)) + '</b><small>' + e(fq(x.it.qty, x.it.per)) + " " + e(pkgName(x.it.pkg)) + (EZInv.parts(x.it).filter(function (p) { return p.loc; }).length ? " · " + e(EZInv.parts(x.it).map(function (p) { return p.loc; }).filter(Boolean).join(", ")) : "") + "</small></span>" +
          '<input type="number" min="0" max="500" step="1" inputmode="numeric" data-i="' + x.i + '" data-q="' + (Number(x.it.qty) || 0) + '" data-p="' + Math.max(1, EZInv.pidList(x.it.pid).length) + '" value="' + (each ? Math.min(Number(x.it.qty) || 1, 500) : Math.max(1, EZInv.pidList(x.it.pid).length)) + '" aria-label="Labels for this line"></label>';
      }).join("") + '</div><p class="sub lb-sum" style="font-size:12.5px"></p>' +
      '<div class="btn-row" style="margin-top:10px"><button class="btn" data-close>Cancel</button>' + (A.canShare() ? '<button class="btn" data-lb="share">Share</button>' : "") + '<button class="btn primary" data-lb="pdf">⬇ Labels PDF</button></div>' + zebraBox("pal"), function (box, closeSheet) {
      var sum = function () {
        var n = 0;
        box.querySelectorAll("[data-i]").forEach(function (i) { n += Number(i.value) || 0; });
        box.querySelector(".lb-sum").textContent = n + " label" + (n === 1 ? "" : "s") + " · " + Math.ceil(n / 4) + " page" + (Math.ceil(n / 4) === 1 ? "" : "s");
      };
      var buildList = function () {
        var list = [];
        box.querySelectorAll("[data-i]").forEach(function (i) {
          var n = Math.min(Number(i.value) || 0, 500), line = Number(i.getAttribute("data-i")), it = m.items[line], q = Number(it.qty) || 0;
          for (var k = 1; k <= n; k++) list.push({ it: it, line: line, k: k, n: n, q: n === 1 ? q : n === q ? 1 : 0 });
        });
        return list;
      };
      zebraWire(box, "pal", function () {
        var list = buildList();
        if (!list.length) { A.toast("Choose how many labels."); return null; }
        var its = palletItems(m, list);
        return { items: its, csv: [PCSV].concat(its.map(function (x) { return x.row; })), name: "Labels-" + (m.no || "note") };
      }, closeSheet);
      box.addEventListener("input", sum);
      box.addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-lb]");
        if (!b) return;
        var a = b.getAttribute("data-lb");
        if (a === "each" || a === "line") {
          box.querySelectorAll(".lb-seg [data-lb]").forEach(function (x) { x.classList.toggle("on", x === b); });
          box.querySelectorAll("[data-i]").forEach(function (i) { i.value = a === "each" ? Math.min(Number(i.getAttribute("data-q")) || 1, 500) : Number(i.getAttribute("data-p")) || 1; }); // 8.9.173 one for each Pallet ID of the line
          sum();
          return;
        }
        var list = buildList();
        if (!list.length) { A.toast("Choose how many labels."); return; }
        var blob = labelsPdf(m, list), name = "Labels-" + (m.no || "note") + ".pdf";
        if (a === "share") A.shareFile(blob, name, "Pallet labels " + (m.no || "")); else A.saveFile(blob, name);
        closeSheet();
      });
      sum();
    });
  }
  function fit(doc, text, maxW, size, min) {
    var s = size;
    doc.setFontSize(s);
    while (s > min && doc.getTextWidth(text) > maxW) { s -= 0.5; doc.setFontSize(s); }
    return s;
  }
  function labelsPdf(m, list) {
    var jsPDF = window.jspdf.jsPDF, doc = new jsPDF({ unit: "mm", format: "a4", compress: true }); doc.__noStamp = true;
    var CO = A.C.companyName || "", W = 105, H = 148.5;
    doc.setProperties({ title: "Pallet labels " + (m.no || ""), author: CO });
    list.forEach(function (x, i) {
      if (i && i % 4 === 0) doc.addPage();
      var ox = (i % 2) * W, oy = (Math.floor(i / 2) % 2) * H, it = x.it, pad = 6, w = W - pad * 2;
      // cut lines
      doc.setDrawColor(170, 170, 170); doc.setLineDashPattern([1.5, 1.5], 0); doc.setLineWidth(0.2);
      if (i % 2 === 0) doc.line(W, oy, W, oy + H);
      if (Math.floor(i / 2) % 2 === 0) doc.line(ox, H, ox + W, H);
      doc.setLineDashPattern([], 0);
      // top band
      doc.setFillColor(200, 16, 46); doc.rect(ox + pad, oy + pad, w, 11, "F");
      doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold");
      fit(doc, CO.toUpperCase(), w - 34, 10, 6); doc.text(CO.toUpperCase(), ox + pad + 3, oy + pad + 7.2);
      doc.setFontSize(9); doc.text((it.pkg === "pallet" ? "PALLET " : "LABEL ") + x.k + " / " + x.n, ox + pad + w - 3, oy + pad + 7.2, { align: "right" });
      doc.setTextColor(17, 17, 17);
      var y = oy + pad + 19;
      // customer
      var cust = (m.customerName || "").toUpperCase();
      var cs = fit(doc, cust, w, 20, 11); doc.text(cust, ox + pad, y); y += cs * 0.38 + 3;
      // item
      doc.setFont("helvetica", "normal");
      doc.setFontSize(12);
      var lines = doc.splitTextToSize(it.desc || "", w).slice(0, 2);
      doc.text(lines, ox + pad, y); y += lines.length * 5.2 + 1;
      doc.setFontSize(9.5); doc.setTextColor(90, 90, 90);
      var qtxt = x.q ? fq(x.q, it.per) + " " + pkgName(it.pkg) : "Line total " + fq(it.qty, it.per) + " " + pkgName(it.pkg);
      doc.text(qtxt + (it.per > 1 ? "  ·  " + it.per + " pcs each" : "") + "  ·  " + n3(x.q && it.qty ? it.cbm / it.qty * x.q : it.cbm) + " CBM", ox + pad, y);
      y += 4;
      // location box
      var loc = locK(m, x.line, x.k);
      doc.setDrawColor(17, 17, 17); doc.setLineWidth(0.6); doc.roundedRect(ox + pad, y, w, 17, 2, 2, "S");
      doc.setTextColor(90, 90, 90); doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.text("LOCATION", ox + pad + 3, y + 4.5);
      doc.setTextColor(17, 17, 17);
      if (loc) { fit(doc, loc, w - 30, 24, 12); doc.text(loc, ox + pad + w / 2 + 8, y + 12.5, { align: "center" }); }
      else { doc.setFontSize(9); doc.setFont("helvetica", "normal"); doc.text("________________", ox + pad + w / 2 + 8, y + 12, { align: "center" }); }
      y += 21;
      // QR + details
      var qs = oy + H - pad - y > 52 ? 50 : oy + H - pad - y - 2;
      qrPdf(doc, url("l", [m.id, x.line, x.q, x.k, x.n]), ox + pad - 1, y, qs);
      var tx = ox + pad + qs + 2, ty = y + 6;
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(90, 90, 90);
      [["PALLET ID", pidK(m, x.line, x.k)], ["RECEIVED", A.fmtDate(m.date)], ["GOODS IN NOTE", m.no || ""], ["WAREHOUSE", m.warehouseName || ""], m.jobNo ? ["JOB ORDER", m.jobNo] : null, m.containerNo ? ["CONTAINER", m.containerNo] : null]
        .filter(Boolean).forEach(function (r) {
          doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(110, 110, 110); doc.text(r[0], tx, ty);
          doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(17, 17, 17);
          doc.text(doc.splitTextToSize(String(r[1]), ox + W - pad - tx)[0] || "", tx, ty + 4); ty += 8.4;
        });
      doc.setFont("helvetica", "normal"); doc.setFontSize(6.5); doc.setTextColor(120, 120, 120);
      doc.text("Scan with " + (A.C.appName || "the app"), tx, Math.min(ty + 1, oy + H - pad - 1));
    });
    return doc.output("blob");
  }

  // ------------------------------------------------------------------ clock-in posters (PDF)

  function postersPdf() {
    var jsPDF = window.jspdf.jsPDF, doc = new jsPDF({ unit: "mm", format: "a4", compress: true }), CO = A.C.companyName || "", APP = A.C.appName || ""; doc.__noStamp = true;
    doc.setProperties({ title: "Clock-in QR posters", author: CO });
    whList().forEach(function (w, i) {
      if (i) doc.addPage();
      doc.setFillColor(200, 16, 46); doc.rect(0, 0, 210, 34, "F");
      if (window.EZ_LOGO) { try { doc.setFillColor(255, 255, 255); doc.roundedRect(12, 8, 46, 19, 2, 2, "F"); doc.addImage(window.EZ_LOGO, "PNG", 14, 9.5, 42, 42 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (er) {} }
      doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(26);
      doc.text("CLOCK IN / OUT", 198, 18, { align: "right" });
      doc.setFontSize(11); doc.setFont("helvetica", "normal"); doc.text(CO, 198, 27, { align: "right" });
      doc.setTextColor(17, 17, 17); doc.setFont("helvetica", "bold");
      fit(doc, w.name.toUpperCase(), 180, 44, 20); doc.text(w.name.toUpperCase(), 105, 60, { align: "center" });
      qrPdf(doc, url("w", [w.id]), 40, 70, 130);
      doc.setFontSize(15); doc.text("1. Open " + APP + "   2. Tap the scan button at the top   3. Point here", 105, 214, { align: "center", maxWidth: 186 });
      doc.setFont("helvetica", "normal"); doc.setFontSize(11.5); doc.setTextColor(80, 80, 80);
      doc.text("Not clocked in: you are clocked in here.  Clocked in at another warehouse: you move here.", 105, 228, { align: "center", maxWidth: 186 });
      doc.text("Clocked in here: clock out.  Your GPS location is checked and saved with every scan.", 105, 235, { align: "center", maxWidth: 186 });
      doc.setDrawColor(200, 16, 46); doc.setLineWidth(1); doc.line(20, 250, 190, 250);
      doc.setFontSize(9); doc.text("Keep this poster at the entrance of " + w.name + ". Do not share photos of it.", 105, 258, { align: "center" });
    });
    return doc.output("blob");
  }

  // ------------------------------------------------------------------ wiring

  document.addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-scan]");
    if (!b || !A) return;
    var a = b.getAttribute("data-scan");
    if (a === "go") open();
    else if (a === "clock") { A.toast("Getting your location…"); A.qrClock(b.getAttribute("data-wh")).then(function (r) { done(r); if (r && r.kind !== "out-sheet") location.hash = "#/home"; }, function (x) { A.toast(x.message, 6000); }); }
    else if (a === "posters" || a === "posters-share") {
      var blob = postersPdf();
      if (a === "posters-share") A.shareFile(blob, "Clock-in-QR-posters.pdf", "Clock-in QR posters"); else A.saveFile(blob, "Clock-in-QR-posters.pdf");
    } else if (a === "relabel") EZWh.noteById(b.getAttribute("data-id")).then(labels);
    else if (a === "to-out") openToOut();
    else if (a === "pre-labels") preLabels();
    else if (a === "loc-labels") locLabels();
    else if (a === "loc-relabel") locLabels(b.getAttribute("data-wh"), b.getAttribute("data-loc"));
    else if (a === "take-b" && SC.here) {
      var bk = SC.here[Number(b.getAttribute("data-i"))];
      if (bk) { SC.pending = { kind: "b", cust: bk.cust, wh: bk.wh, ik: bk.ik, loc: bk.loc }; location.hash = "#/wh/new/out"; }
    }
    else if (a === "take-c" && SC.loc) {
      var cg = b.getAttribute("data-cust"), mineL = (SC.here || []).filter(function (x) { return x.cust === cg; });
      SC.pending = mineL.length === 1 ? { kind: "b", cust: cg, wh: mineL[0].wh, ik: mineL[0].ik, loc: mineL[0].loc } : { kind: "loc", wh: SC.loc.wh || (mineL[0] || {}).wh || "", loc: SC.loc.loc, cust: cg, notPallet: true };
      location.hash = "#/wh/new/out";
    }
    else if (a === "take" && SC.pallet) {
      SC.pending = SC.pallet;
      location.hash = "#/wh/new/out";
    }
  });

  /** Scan first: a pallet / location / pallet ID opens a new Goods OUT note with it. */
  function openToOut() {
    open({ title: "Scan the pallet or the location", onCode: function (code) {
      if (["l", "pid", "loc", "b"].indexOf(code.kind) < 0) throw new Error("Scan a pallet label or a location code.");
      SC.pending = code;
      if (location.hash === "#/wh/new/out") A.route(); else location.hash = "#/wh/new/out";
      return "";
    } });
  }

  // ------------------------------------------------------------------ locations

  function viewLocation(p) {
    if (!A.hasWh()) return '<div class="card empty"><b>Location</b>Only warehouse staff can see what is stored here.</div>';
    var wh = p[2] === "_" ? "" : p[2], loc = String(p[3] || "").toUpperCase();
    SC.loc = { wh: wh, loc: loc };
    // 8.9.117: opened from inside the app (Warehouse capacity, Shelf codes, map, a note …) → "← Back" returns there; opened straight from a QR / link → EZ Scan
    var inApp = history.length > 1;
    return (inApp ? '<a class="link back-link" href="#/scan" data-hback>← Back</a>' : back("#/scan", "EZ Scan")) + '<div class="loc-head"><small>📍 Location</small><b>' + e(loc) + "</b><span>" + e(wh ? (whOf(wh) || {}).name || wh : "All warehouses") + "</span></div>" +
      '<div id="loc-card"><div class="card empty"><b>Looking at what is stored here…</b></div></div>';
  }
  function fillLocation() {
    var host = document.getElementById("loc-card"), L = SC.loc;
    if (!host || !L) return;
    EZInv.stockAt(L.wh).then(function (all) {
      if (!document.getElementById("loc-card")) return;
      var list = all.filter(function (b) { return b.loc === L.loc && b.qty > 1e-9; })
        .sort(function (a, b) { return (a.custName || "").localeCompare(b.custName || "") || (a.desc || "").localeCompare(b.desc || ""); });
      SC.here = list;
      if (window.EZLocs && L.wh) EZLocs.add(L.wh, [L.loc], "scan"); // 8.9.16 a scanned location joins its warehouse's shelf list
      var cbm = list.reduce(function (a, b) { return a + Math.max(b.cbm, 0); }, 0), custs = {};
      list.forEach(function (b) { custs[b.cust] = 1; });
      var groups = [];
      list.forEach(function (b, i) { var g = groups.filter(function (x) { return x.cust === b.cust; })[0]; if (!g) groups.push(g = { cust: b.cust, name: b.custName || "", rows: [], cbm: 0 }); g.rows.push({ b: b, i: i }); g.cbm += Math.max(b.cbm, 0); });
      host.innerHTML = (list.length ? '<div class="kpis" style="margin:12px 0">' + A.kpi("Customers", Object.keys(custs).length, "") + A.kpi("Items here", list.length, "") + A.kpi("CBM", n3(cbm), "") + "</div>" +
        groups.map(function (g) {
          return '<div class="card stack loc-cust"><div class="spread"><b class="loc-cust-name">' + e(g.name) + '</b><span class="sub" style="margin:0">' + n3(g.cbm) + " CBM</span></div>" +
            g.rows.map(function (r) {
              var b = r.b;
              return '<div class="loc-item2"><div><b>' + e(b.desc || "") + '</b><small>' + e(pkgName(b.pkg)) + " · " + n3(Math.max(b.cbm, 0)) + " CBM · in since " + e(A.fmtDate(b.first)) + (L.wh ? "" : " · " + e((whOf(b.wh) || {}).name || b.wh)) + "</small>" +
                ((b.pids || []).length ? '<small class="loc-pids">🏷️ ' + e(b.pids.join(", ")) + "</small>" : "") + '</div><span class="status good">' + e(fq(b.qty, b.per)) + "</span></div>";
            }).join("") +
            '<div class="btn-row"><button class="btn primary small" data-scan="take-c" data-cust="' + e(g.cust) + '">📤 Goods OUT' + (g.rows.length > 1 ? " – choose from all " + g.rows.length : "") + "</button>" +
              (window.EZMove && EZMove.canSee() ? '<a class="btn small mvx-btn" href="#/mv/new/loc/' + encodeURIComponent(g.rows[0].b.wh) + "/" + encodeURIComponent(L.loc) + "/" + encodeURIComponent(g.cust) + '">⇄ Move</a>' : "") + "</div></div>";
        }).join("") : '<div class="card empty" style="margin-top:12px"><b>Nothing stored here now</b>When a Goods IN note puts goods at ' + e(L.loc) + " they show here.</div>") +
        '<div class="btn-row" style="margin-top:12px"><button class="btn" data-scan="go"><i class="qi">' + A.ICON.qr + '</i>Scan another</button>' +
        '<button class="btn" data-scan="loc-relabel" data-wh="' + e(L.wh) + '" data-loc="' + e(L.loc) + '">🏷️ Print this location code</button>' +
          (window.EZMove && EZMove.canSee() ? '<a class="btn mvx-btn" href="#/mv/new/loc/' + encodeURIComponent(L.wh || "_") + "/" + encodeURIComponent(L.loc) + '">⇄ Move goods from here</a>' : "") + (window.EZMap && L.wh ? '<a class="btn" href="#/map/' + encodeURIComponent(L.wh) + "/" + encodeURIComponent(L.loc) + '">🗺️ See on the map</a>' : "") + "</div>";
    }).catch(function (x) { host.innerHTML = '<div class="card empty"><b>Couldn\'t read the stock</b>' + e(x.message) + "</div>"; });
  }
  function expand(text) {
    // "A-01-01..A-01-12" → A-01-01, A-01-02 … A-01-12 ; one code per line or comma
    var out = [];
    String(text || "").split(/[\n,;]+/).forEach(function (t) {
      t = t.trim().toUpperCase();
      if (!t) return;
      var r = /^(.*?)(\d+)\s*(?:\.\.|–|—|\bTO\b)\s*(.*?)(\d+)$/.exec(t);
      if (r && r[1] === r[3]) {
        var a = Number(r[2]), z = Number(r[4]), w = r[2].length;
        if (z >= a && z - a < 500) { for (var i = a; i <= z; i++) out.push(r[1] + ("000000" + i).slice(-w)); return; }
      }
      out.push(t);
    });
    return out.filter(function (x, i) { return out.indexOf(x) === i; });
  }
  function locLabels(wh0, one) {
    A = window.EZApp;
    var whs = whList();
    A.sheet('<h2 style="margin:0 0 4px">📍 Location codes</h2><p class="sub" style="margin:0 0 10px">One QR for each rack / bay, 4 on each A4 page. Write a range like <b>A-01-01..A-01-12</b>, or one code per line.</p>' +
      '<div class="field"><label for="ll-wh">Warehouse</label><select id="ll-wh">' + whs.map(function (w) { return '<option value="' + e(w.id) + '"' + (w.id === wh0 ? " selected" : "") + ">" + e(w.name) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="ll-codes">Location codes</label><textarea id="ll-codes" rows="5" placeholder="A-01-01..A-01-12&#10;B-01&#10;COLD-1">' + e(one || "") + "</textarea></div>" +
      '<button type="button" class="link" id="ll-used">+ Add every location in use at this warehouse</button><p class="sub ll-sum" style="font-size:12.5px"></p>' +
      '<div class="btn-row" style="margin-top:8px"><button class="btn" data-close>Cancel</button>' + (A.canShare() ? '<button class="btn" id="ll-share">Share</button>' : "") + '<button class="btn primary" id="ll-pdf">⬇ PDF (A4)</button></div>' + zebraBox("loc"), function (box, closeSheet) {
      var ta = box.querySelector("#ll-codes"), sel = box.querySelector("#ll-wh");
      var sum = function () { var n = expand(ta.value).length; box.querySelector(".ll-sum").textContent = n + " code" + (n === 1 ? "" : "s") + " · " + Math.ceil(n / 4) + " page" + (Math.ceil(n / 4) === 1 ? "" : "s"); };
      ta.addEventListener("input", sum);
      if (window.EZLocs && EZLocs.list(sel.value).length) box.querySelector("#ll-used").insertAdjacentHTML("afterend", '<button type="button" class="link" id="ll-reg">+ Add every location on the ' + e((whOf(sel.value) || {}).name || "") + ' shelf list</button>');
      var rg = box.querySelector("#ll-reg");
      if (rg) rg.onclick = function () { var have = expand(ta.value), add = EZLocs.list(sel.value).filter(function (c) { return have.indexOf(c) < 0; }); ta.value = have.concat(add).join("\n"); sum(); rg.textContent = "✓ Added " + add.length; };
      box.querySelector("#ll-used").onclick = function () {
        this.textContent = "Loading…";
        var btn = this;
        EZInv.stockAt(sel.value).then(function (all) {
          var have = expand(ta.value), add = [];
          all.forEach(function (b) { if (b.loc && have.indexOf(b.loc) < 0 && add.indexOf(b.loc) < 0) add.push(b.loc); });
          add.sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
          ta.value = have.concat(add).join("\n"); sum(); btn.textContent = "✓ Added " + add.length;
        }, function (x) { btn.textContent = x.message; });
      };
      var go = function (share) {
        var codes = expand(ta.value);
        if (!codes.length) { A.toast("Type at least one location code."); return; }
        var w = whOf(sel.value) || {}, blob = locPdf(w, codes), name = "Location-codes-" + (w.name || "") + ".pdf";
        if (share) A.shareFile(blob, name, "Location codes " + (w.name || "")); else A.saveFile(blob, name);
        closeSheet();
      };
      zebraWire(box, "loc", function () {
        var codes = expand(ta.value);
        if (!codes.length) { A.toast("Type at least one location code."); return null; }
        var w = whOf(sel.value) || {}, its = locItems(w, codes);
        return { items: its, csv: [["Location", "Warehouse", "QR"]].concat(its.map(function (x) { return x.row; })), name: "Location-codes-" + (w.name || "") };
      }, closeSheet);
      box.querySelector("#ll-pdf").onclick = function () { go(false); };
      var sh = box.querySelector("#ll-share"); if (sh) sh.onclick = function () { go(true); };
      sum();
    });
  }
  // ------------------------------------------------------------------ 8.9.174 pallet stickers printed before the goods come
  // The QR / barcode is only the Pallet ID; staff stick it on the pallet and scan it on the Goods IN line. Each number is taken once.
  function preLabels() {
    A = window.EZApp;
    if (!A.hasWh()) return;
    var ops = [], seen = {}, cur = null;
    whList().forEach(function (w) { EZWh.pidFmtsOf(w.id).forEach(function (x) { if (!x.wh) return; seen[x.id] = 1; ops.push({ wh: w.name, name: x.name, first: x.first }); }); });
    if (whList().some(function (w) { return EZWh.pidFmtsOf(w.id).some(function (x) { return !x.wh; }); }) || !ops.length) EZWh.pidFmtsOf("").forEach(function (x) { ops.push({ wh: "", name: x.name, first: x.first }); });
    A.sheet('<h2 style="margin:0 0 4px">🏷️ Pallet stickers in advance</h2><p class="sub" style="margin:0 0 10px">Print them before the goods come. Stick one on each pallet, then scan it on the Goods IN line.</p>' +
      '<div id="pl-new"><div class="field"><label for="pl-f">Warehouse and storage type</label><select id="pl-f" data-nosearch>' + (ops.length > 1 ? '<option value="">Choose…</option>' : "") +
      ops.map(function (o, i) { return '<option value="' + i + '">' + e([o.wh, o.name, EZWh.pidFmt(o.first).pre + "…"].filter(Boolean).join(" · ")) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="pl-n">How many stickers?</label><input id="pl-n" type="number" inputmode="numeric" min="1" max="500" step="1" value="20"></div><p class="sub" id="pl-next" style="margin:0 0 10px"></p>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="pl-go">Make the stickers</button></div><div id="pl-old"></div></div>' +
      '<div id="pl-print" hidden><div class="banner" id="pl-range"></div><div class="btn-row" style="margin:10px 0"><button class="btn" data-close>Close</button>' + (A.canShare() ? '<button class="btn" id="pl-share">Share</button>' : "") +
      '<button class="btn primary" id="pl-pdf">⬇ PDF (A4)</button></div>' + zebraBox("pre") + "</div>", function (box) {
      var $ = function (id) { return box.querySelector("#" + id); }, op = function () { return ops[ops.length > 1 ? $("pl-f").value : 0] || null; };
      if (ops.length === 1) $("pl-f").value = "0";
      var ready = function (o, l, again) {
        cur = { o: o, l: l };
        $("pl-new").hidden = true; $("pl-print").hidden = false;
        $("pl-range").innerHTML = "<b>" + e(l[0]) + (l.length > 1 ? " → " + e(l[l.length - 1]) : "") + "</b><br>" + l.length + " sticker" + (l.length === 1 ? "" : "s") + (again ? " – printed again. Throw away the old ones: two pallets must never carry the same number." : " – these numbers are kept for you and are never given again.");
      };
      var fail = function (b, t) { return function () { b.disabled = false; b.textContent = t; A.toast("No connection – try again.", 5000); }; };
      var show = function () {
        var o = op(); $("pl-next").textContent = ""; $("pl-old").innerHTML = "";
        if (!o) return;
        EZWh.pidNext(o.first).then(function (n) { if (op() === o) $("pl-next").textContent = "Starts from " + n; }, function () {});
        EZWh.pidBatches(o.first).then(function (bs) {
          if (op() !== o || !bs.length) return;
          var f = EZWh.pidFmt(o.first);
          $("pl-old").innerHTML = '<div class="eyebrow" style="margin:14px 0 6px">Printed before</div><div class="stack" style="gap:6px">' + bs.slice(0, 8).map(function (b, i) {
            return '<div class="lb-line"><span><b>' + e(EZWh.pidNo(f, b.a)) + " → " + e(EZWh.pidNo(f, b.b)) + "</b><small>" + (b.b - b.a + 1) + " · " + e(A.fmtDate(A.dateOf(b.at))) + " · " + e(b.by || "") + '</small></span><button class="btn small" data-again="' + i + '">Print again</button></div>';
          }).join("") + "</div>";
          $("pl-old").querySelectorAll("[data-again]").forEach(function (g) {
            g.onclick = function () {
              var b = bs[Number(g.getAttribute("data-again"))];
              g.closest(".lb-line").outerHTML = '<div class="lb-line" style="flex-wrap:wrap"><label>From <input type="number" id="pl-a" value="' + b.a + '" min="' + b.a + '" max="' + b.b + '"></label><label>To <input type="number" id="pl-b" value="' + b.b + '" min="' + b.a + '" max="' + b.b + '"></label><button class="btn small primary" id="pl-re">Continue</button></div>';
              $("pl-re").onclick = function () {
                var x = Number($("pl-a").value), y = Number($("pl-b").value);
                if (!(x >= b.a && y <= b.b && y >= x && x % 1 === 0 && y % 1 === 0)) { A.toast("Use numbers from " + b.a + " to " + b.b); return; }
                var l = []; for (var i = x; i <= y; i++) l.push(EZWh.pidNo(f, i));
                ready(o, l, true);
              };
            };
          });
        }, function () {});
      };
      $("pl-f").addEventListener("change", show); show();
      $("pl-go").onclick = function () {
        var o = op(), n = Number($("pl-n").value), b = this;
        if (!o) { A.toast("Choose the warehouse and storage type"); return; }
        if (!(n >= 1 && n <= 500 && n % 1 === 0)) { A.toast("Type how many: 1 to 500"); return; }
        b.disabled = true; b.textContent = "Please wait…";
        EZWh.pidReserve(o.first, n).then(function (r) {
          if (!r.free.length) { fail(b, "Make the stickers")(); A.toast("These numbers are already used – tap again for the next ones", 5000); return; }
          ready(o, r.free);
        }, fail(b, "Make the stickers"));
      };
      var name = function () { return "Pallet-stickers-" + cur.l[0] + "-" + cur.l[cur.l.length - 1]; };
      $("pl-pdf").onclick = function () { A.saveFile(prePdf(cur.o, cur.l), name() + ".pdf"); };
      if ($("pl-share")) $("pl-share").onclick = function () { A.shareFile(prePdf(cur.o, cur.l), name() + ".pdf", "Pallet stickers"); };
      zebraWire(box, "pre", function () {
        return { items: cur.l.map(function (x) {
          var wt = [cur.o.wh, cur.o.name].filter(Boolean);
          return { company: String(A.C.companyName || "").toUpperCase(), tag: cur.o.name.toUpperCase(), fields: [{ cap: "PALLET ID", val: x, box: true }, cur.o.wh ? { cap: "WAREHOUSE", val: cur.o.wh, big: true } : null, { cap: "STORAGE", val: cur.o.name, big: true }].filter(Boolean),
            head: wt.join(" · ").toUpperCase(), big: x, mid: "", lines: [A.C.companyName || ""], qr: x, bar: x, row: [x, cur.o.wh, cur.o.name] };
        }), csv: [["PalletID", "Warehouse", "Storage"]].concat(cur.l.map(function (x) { return [x, cur.o.wh, cur.o.name]; })), name: name() };
      }, null);
    });
  }
  /** 8 stickers (105 × 74 mm) on each A4 page; frozen / chilled have a blue band */
  function prePdf(o, l) {
    var jsPDF = window.jspdf.jsPDF, doc = new jsPDF({ unit: "mm", format: "a4", compress: true }), W = 105, H = 74.25, cold = /froz|chill|cold/i.test(o.name); doc.__noStamp = true;
    doc.setProperties({ title: "Pallet stickers " + l[0], author: A.C.companyName || "" });
    l.forEach(function (x, i) {
      if (i && i % 8 === 0) doc.addPage();
      var ox = (i % 2) * W, oy = (Math.floor(i / 2) % 4) * H, p = 6, w = W - 2 * p;
      doc.setDrawColor(170, 170, 170); doc.setLineDashPattern([1.5, 1.5], 0); doc.setLineWidth(0.2);
      if (i % 2 === 0) doc.line(W, oy, W, oy + H);
      if (oy) doc.line(ox, oy, ox + W, oy);
      doc.setLineDashPattern([], 0);
      if (cold) doc.setFillColor(20, 90, 170); else doc.setFillColor(17, 17, 17);
      doc.rect(ox + p, oy + p, w, 9, "F");
      doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold");
      var hd = [o.wh, o.name].filter(Boolean).join("  ·  ").toUpperCase(); fit(doc, hd, w - 34, 11, 6); doc.text(hd, ox + p + 3, oy + p + 6.2);
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.text(String(A.C.companyName || ""), ox + p + w - 3, oy + p + 6, { align: "right" });
      doc.setTextColor(17, 17, 17); doc.setFont("helvetica", "bold"); fit(doc, x, w, 26, 12); doc.text(x, ox + W / 2, oy + p + 19, { align: "center" });
      qrPdf(doc, x, ox + p, oy + p + 22, 40);
      doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(90, 90, 90); doc.setDrawColor(120, 120, 120);
      ["CUSTOMER", "ITEM", "DATE"].forEach(function (t, k) { var y = oy + p + 28 + k * 12; doc.text(t, ox + p + 44, y); doc.line(ox + p + 44, y + 6, ox + p + w, y + 6); });
    });
    return doc.output("blob");
  }
  function locPdf(w, codes) {
    var jsPDF = window.jspdf.jsPDF, doc = new jsPDF({ unit: "mm", format: "a4", compress: true }), CO = A.C.companyName || "", W = 105, H = 148.5; doc.__noStamp = true;
    doc.setProperties({ title: "Location codes " + (w.name || ""), author: CO });
    codes.forEach(function (c, i) {
      if (i && i % 4 === 0) doc.addPage();
      var ox = (i % 2) * W, oy = (Math.floor(i / 2) % 2) * H, pad = 6, wd = W - pad * 2;
      doc.setDrawColor(170, 170, 170); doc.setLineDashPattern([1.5, 1.5], 0); doc.setLineWidth(0.2);
      if (i % 2 === 0) doc.line(W, oy, W, oy + H);
      if (Math.floor(i / 2) % 2 === 0) doc.line(ox, H, ox + W, H);
      doc.setLineDashPattern([], 0);
      doc.setFillColor(17, 17, 17); doc.rect(ox + pad, oy + pad, wd, 10, "F");
      doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(9.5);
      doc.text("LOCATION  ·  " + String(w.name || "").toUpperCase(), ox + pad + 3, oy + pad + 6.8);
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.text(CO, ox + pad + wd - 3, oy + pad + 6.8, { align: "right" });
      doc.setTextColor(17, 17, 17); doc.setFont("helvetica", "bold");
      fit(doc, c, wd, 40, 14); doc.text(c, ox + W / 2, oy + pad + 30, { align: "center" });
      qrPdf(doc, url("loc", [w.id || "_", c]), ox + (W - 78) / 2, oy + pad + 36, 78);
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(90, 90, 90);
      doc.text("Scan with " + (A.C.appName || "the app") + " to see what is stored here", ox + W / 2, oy + H - pad - 2, { align: "center" });
    });
    return doc.output("blob");
  }


  // ------------------------------------------------------------------ Zebra label printers (ZPL + CSV)
  // ZT411 and other Zebra printers print a .zpl file as it is: no driver, no design needed.

  var ZSIZES = [["102x152", "4 × 6 in (102 × 152 mm)"], ["102x76", "4 × 3 in (102 × 76 mm)"], ["102x51", "4 × 2 in (102 × 51 mm)"], ["76x51", "3 × 2 in (76 × 51 mm)"], ["65x36", "65 × 36 mm (item label)"], ["70x40", "70 × 40 mm (vehicle sticker)"], ["51x25", "2 × 1 in (51 × 25 mm)"]];
  function zcfg(kind) {
    var c = {};
    try { c = JSON.parse(localStorage.getItem("ezstaff-zebra") || "{}")[kind] || {}; } catch (er) { c = {}; }
    return { size: c.size || (kind === "veh" ? "70x40" : kind === "item" ? "65x36" : kind === "loc" || kind === "pre" ? "102x51" : "102x152"), dpi: c.dpi || "203", code: c.code || "both", open: !!c.open };
  }
  function zsave(kind, c) {
    try { var all = JSON.parse(localStorage.getItem("ezstaff-zebra") || "{}"); all[kind] = c; localStorage.setItem("ezstaff-zebra", JSON.stringify(all)); } catch (er) {}
  }
  function zebraBox(kind) {
    var c = zcfg(kind), opt = function (list, v) { return list.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === v ? " selected" : "") + ">" + o[1] + "</option>"; }).join(""); };
    return '<details class="zb"' + (c.open ? " open" : "") + '><summary>🦓 Zebra label printer (ZPL)</summary>' +
      '<div class="zb-grid"><div class="field"><label>Label size</label><select data-zb="size">' + opt(ZSIZES, c.size) + "</select></div>" +
      '<div class="field"><label>Printer dpi</label><select data-zb="dpi">' + opt([["203", "203 dpi (8 dots/mm)"], ["300", "300 dpi (12 dots/mm)"], ["600", "600 dpi (24 dots/mm)"]], c.dpi) + "</select></div>" +
      '<div class="field"><label>Code on the label</label><select data-zb="code">' + opt([["both", "QR + barcode"], ["qr", "QR only"], ["bar", "Barcode only (Code 128)"]], c.code) + "</select></div></div>" +
      (!window.EZAndroid ? '<div class="btn-row"><button type="button" class="btn primary" data-zb-go="bp">🖨 Print on Zebra (this PC)</button></div><p class="sub zb-bp" style="font-size:12px;margin:4px 0 8px">Needs the free <b>Zebra Browser Print</b> running on this PC.</p>' : "") +
      '<div class="btn-row"><button type="button" class="btn' + (window.EZAndroid ? " primary" : "") + '" data-zb-go="share">↗ Share (WhatsApp / PC)</button><button type="button" class="btn" data-zb-go="zpl">⬇ ZPL file</button>' +
      '<button type="button" class="btn" data-zb-go="csv">⬇ CSV for ZebraDesigner</button></div>' +
      '<p class="sub" style="font-size:12px;margin:8px 0 0"><b>Phone → PC:</b> Share → WhatsApp → send it to yourself, open WhatsApp on the PC, save the .zpl file, then print it as below.<br>ZT411: copy the .zpl file to a USB stick → front USB port → Print from USB. From a PC: Zebra Setup Utilities → Open printer tools → Send file. ' +
      "On Android: share the file to the Zebra Printer Setup app. Check the dpi on the printer's settings label.</p></details>";
  }
  /** Wire the Zebra box: get() returns {items: [label], csv: [[...]], name}. */
  function zebraWire(box, kind, get, closeSheet) {
    var read = function () {
      var c = { open: true };
      box.querySelectorAll("[data-zb]").forEach(function (s) { c[s.getAttribute("data-zb")] = s.value; });
      zsave(kind, c);
      return c;
    };
    box.querySelectorAll("[data-zb]").forEach(function (s) { s.addEventListener("change", read); });
    box.querySelectorAll("[data-zb-go]").forEach(function (b) {
      b.addEventListener("click", function () {
        var d = get();
        if (!d) return;
        var c = read(), how = b.getAttribute("data-zb-go"), blob, name;
        if (how === "bp") { bpPrint(zpl(d.items, c), d.items.length, box.querySelector(".zb-bp"), b); return; }
        if (how === "csv") {
          blob = new Blob(["﻿" + d.csv.map(function (r) { return r.map(function (v) { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(","); }).join("\r\n")], { type: "text/csv" });
          name = d.name + ".csv";
        } else {
          blob = new Blob([zpl(d.items, c)], { type: "text/plain" });
          name = d.name + "-" + c.size + "-" + c.dpi + "dpi.zpl";
        }
        if (how === "share") A.shareFile(blob, name, d.name); else A.saveFile(blob, name);
        A.toast(d.items.length + " label" + (d.items.length === 1 ? "" : "s") + " · " + name);
        if (closeSheet) closeSheet();
      });
    });
  }
  // 8.7.28 Zebra Browser Print (free Zebra app for Windows / Mac): the page sends the ZPL straight to the printer through
  // its local service (https://127.0.0.1:9101, http :9100). Nothing goes online. EZ Management: "yes do it" – not tested on a real printer here.
  var BP = ["https://127.0.0.1:9101", "http://127.0.0.1:9100"];
  function bpReq(base, path, body) {
    var o = body == null ? { method: "GET" } : { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: body };
    return fetch(base + "/" + path, o).then(function (r) { if (!r.ok) throw new Error("Browser Print said " + r.status); return r.text(); });
  }
  function bpDevice() {
    var tryBase = function (i) {
      if (i >= BP.length) return Promise.reject(new Error("nobp"));
      return bpReq(BP[i], "default?type=printer").then(function (t) {
        var dv = null; try { dv = t ? JSON.parse(t) : null; } catch (er) { dv = null; }
        if (dv && dv.uid) return { base: BP[i], dev: dv };
        return bpReq(BP[i], "available").then(function (t2) {
          var a = {}; try { a = JSON.parse(t2 || "{}"); } catch (er) { a = {}; }
          var list = a.printer || [];
          if (!list.length) throw new Error("noprinter");
          return { base: BP[i], dev: list[0] };
        });
      }, function () { return tryBase(i + 1); });
    };
    return tryBase(0);
  }
  function bpPrint(data, n, note, btn) {
    var say = function (h, bad) { if (note) { note.innerHTML = h; note.style.color = bad ? "var(--bad, #b91c1c)" : ""; } };
    var old = btn.textContent;
    btn.disabled = true; btn.textContent = "Sending to the printer…";
    bpDevice().then(function (x) {
      return bpReq(x.base, "write", JSON.stringify({ device: x.dev, data: data })).then(function () {
        A.toast("🖨 " + n + " label" + (n === 1 ? "" : "s") + " sent to " + (x.dev.name || "the Zebra printer"));
        say("✓ Sent to <b>" + e(x.dev.name || "Zebra") + "</b>. Nothing printed? Check the printer is ready (not paused) and the dpi / label size above.");
      });
    }).catch(function (er) {
      if (er.message === "noprinter") say("Zebra Browser Print is running but sees no printer. Open Browser Print (icon near the clock) → Settings → <b>Add / Find printers</b>, pick the ZT411 and make it the default, then try again.", true);
      else say("Can't reach <b>Zebra Browser Print</b> on this PC. 1) Install it (zebra.com → Support → Browser Print) and start it – a Zebra icon shows near the clock. " +
        "2) Open <a href=\"https://127.0.0.1:9101/ssl_support\" target=\"_blank\" rel=\"noopener\">this link</a> once and allow it (if the browser warns, choose Advanced → Continue). " +
        "3) If the browser asks to <b>allow access to devices on your local network</b>, choose Allow. Then press Print again.", true);
    }).then(function () { btn.disabled = false; btn.textContent = old; });
  }
  function zs(t) { return String(t == null ? "" : t).replace(/[\^~\\]/g, " ").replace(/\s+/g, " ").trim(); }
  /** ZPL for a list of labels {head, big, lines[], qr, bar, mid}. */
  function zpl(items, c) {
    var sz = c.size.split("x"), d = { "203": 8, "300": 12, "600": 24 }[c.dpi] || 8;
    var W = Math.round(Number(sz[0]) * d), H = Math.round(Number(sz[1]) * d), m = 2 * d, gap = Math.round(1.5 * d);
    var useQr = c.code !== "bar", useBar = c.code !== "qr";
    var text = function (x, y, w, h, t, lines, al) { t = zs(t); return t ? "^FO" + x + "," + y + "^A0N," + h + "," + h + "^FB" + w + "," + (lines || 1) + ",0," + (al || "L") + "^FD" + t + "^FS\n" : ""; };
    var fitH = function (t, w, max, min) { var n = Math.max(1, zs(t).length); return Math.max(min, Math.min(max, Math.floor(w / (n * 0.64)))); };
    var bar = function (x, y, w, h, t) {
      t = zs(t); if (!t) return "";
      var mod = 11 * t.length + 35, bw = Math.max(1, Math.min(Math.round(d / 2.6), Math.floor(w / mod)));
      return "^FO" + (x + Math.max(0, Math.floor((w - mod * bw) / 2))) + "," + y + "^BY" + bw + ",3^BCN," + h + ",N,N,N^FD" + t + "^FS\n";
    };
    var qrc = function (x, y, s, t) {
      t = zs(t);
      var n = qr(t).getModuleCount(), mag = Math.max(1, Math.min(10, Math.floor(s / (n + 2))));
      return "^FO" + (x + Math.floor((s - n * mag) / 2) ) + "," + y + "^BQN,2," + mag + "^FDMA," + t + "^FS\n";
    };
    /** 8.7.26 (owner: "nice look like the A4 label, with my details"): band with company + tag, QR on the left,
        captioned fields on the right (CUSTOMER, the ID in a rounded box, JOB NO, GOODS IN). Any landscape size. */
    var styled = function (L) {
      var z = "", mm = Math.max(8, Math.round(1.3 * d)), g = Math.max(6, Math.round(H * 0.025));
      var bh = Math.min(Math.round(H * 0.15), Math.round(7 * d)), bt = Math.round(bh * 0.62);
      z += "^FO" + mm + "," + mm + "^GB" + (W - 2 * mm) + "," + bh + "," + bh + ",B,2^FS\n";
      z += "^FO" + (mm + g + 2) + "," + (mm + Math.round((bh - bt) / 2) + 1) + "^A0N," + bt + "," + bt + "^FR^FB" + Math.round((W - 2 * mm) * 0.6) + ",1,0,L^FD" + zs(L.company) + "^FS\n";
      z += "^FO" + (mm + Math.round((W - 2 * mm) * 0.4)) + "," + (mm + Math.round((bh - bt) / 2) + 1) + "^A0N," + bt + "," + bt + "^FR^FB" + Math.round((W - 2 * mm) * 0.6 - g - 2) + ",1,0,R^FD" + zs(L.tag) + "^FS\n";
      var y0 = mm + bh + g, qs = useQr && L.qr ? Math.min(H - y0 - mm, Math.round(W * 0.44)) : 0;
      if (qs) z += qrc(mm - Math.round(d * 0.4), y0 - 6, qs, L.qr);
      var x = mm + (qs ? qs + g : 0), rw = W - mm - x, avail = H - mm - y0;
      var cap = Math.max(Math.round(1.5 * d), Math.min(Math.round(3 * d), Math.round(H * 0.052))), val = Math.min(Math.round(5 * d), Math.round(H * 0.085)), big = Math.min(Math.round(7 * d), Math.round(H * 0.11)), pad = Math.round(g * 0.8);
      var fitS = function (t, w, max) { var n = Math.max(1, zs(t).length); return Math.max(Math.round(1.8 * d), Math.min(max, Math.floor(w / (n * 0.7)))); };
      var need = function (k) { return L.fields.reduce(function (a, f) { return a + (cap + 2 + (f.box ? Math.round(big * k) + 2 * pad : f.big ? Math.round(big * k) : Math.round(val * k)) + g); }, -g); };
      var k = 1; while (k > 0.6 && need(k) > avail) k -= 0.05;
      var y = y0 + Math.max(0, Math.round((avail - need(k)) / 2));
      L.fields.forEach(function (f) {
        var vh = f.box || f.big ? Math.round(big * k) : Math.round(val * k), inner = f.box ? rw - 2 * pad : rw;
        vh = fitS(f.val, inner, vh);
        if (f.box) {
          var hb = cap + 2 + Math.round(big * k) + 2 * pad;
          z += "^FO" + x + "," + y + "^GB" + rw + "," + hb + "," + Math.max(2, Math.round(d * 0.3)) + ",B,2^FS\n";
          z += text(x + pad, y + pad - 2, inner, cap, f.cap) + text(x + pad, y + pad + cap + 2 + Math.round((Math.round(big * k) - vh) / 2), inner, vh, f.val, 1, "C");
          y += hb + g;
        } else {
          z += text(x, y, rw, cap, f.cap) + text(x, y + cap + 2, rw, vh, f.val);
          y += cap + 2 + (f.big ? Math.round(big * k) : Math.round(val * k)) + g;
        }
      });
      if (!qs && useBar && L.bar && H - mm - y > 6 * d) z += bar(x, H - mm - Math.round(6 * d), rw, Math.round(6 * d), L.bar);
      return z;
    };
    return items.map(function (L) {
      var z = "^XA\n^CI28\n^PW" + W + "\n^LL" + H + "\n^LH0,0\n", land = W >= H * 1.25;
      if (L.fields && land) return z + styled(L) + "^PQ1\n^XZ\n";
      var hh = Math.round(Math.min(H, W) * (H < 40 * d ? 0.1 : 0.065)), small = Math.max(Math.round(2.2 * d), Math.round(hh * 0.85));
      var bh = useBar && L.bar ? Math.round(Math.min(14 * d, H * (land ? 0.24 : 0.1))) : 0;
      if (land && H < 45 * d) {
        // 8.7.23 small labels (owner's 65 × 36 mm item labels): big QR on the left, the text beside it, nothing cut
        var sm = Math.round(1.5 * d), qq = useQr && L.qr ? Math.min(H - 2 * sm, Math.round(W * (L.mid ? 0.4 : 0.47))) : 0, xt = sm + (qq ? qq + gap : 0), wt = W - sm - xt, yy2 = sm;
        if (qq) z += qrc(sm, sm, qq, L.qr);
        var hh2 = Math.round(2.6 * d), ht = Math.min(hh2, fitH(L.head, wt - 8, hh2, Math.round(1.7 * d)));
        z += "^FO" + xt + "," + yy2 + "^GB" + wt + "," + (hh2 + 6) + "," + (hh2 + 6) + "^FS\n" + "^FO" + (xt + 4) + "," + (yy2 + 4) + "^A0N," + ht + "," + ht + "^FR^FB" + (wt - 8) + ",1,0,L^FD" + zs(L.head) + "^FS\n";
        yy2 += hh2 + 6 + Math.round(d * 0.8);
        var bg = fitH(L.big, wt, Math.round(6 * d), Math.round(3 * d));
        z += text(xt, yy2, wt, bg, L.big, 1, "L"); yy2 += bg + Math.round(d * 0.6);
        var bh2 = useBar && L.bar && !qq ? Math.round(7 * d) : 0, yEnd = H - sm - bh2;
        if (L.mid) { var mh2 = Math.round(3 * d), ml = Math.min(2, Math.max(1, Math.ceil(zs(L.mid).length * mh2 * 0.55 / wt))); if (yy2 + mh2 * ml <= yEnd) { z += text(xt, yy2, wt, mh2, L.mid, ml, "L"); yy2 += mh2 * ml + Math.round(d * 0.6); } }
        (L.lines || []).forEach(function (t) { var lh = !L.mid && L.lines.length <= 2 ? Math.min(Math.round(3.4 * d), fitH(t, wt, Math.round(3.4 * d), Math.round(2.3 * d))) : Math.round(2.3 * d), rl = Math.min(2, Math.max(1, Math.ceil(zs(t).length * lh * 0.5 / wt))); if (yy2 + lh * rl > yEnd) rl = 1; if (yy2 + lh <= yEnd) { z += text(xt, yy2, wt, lh, t, rl); yy2 += lh * rl + Math.round(d * 0.5); } });
        if (bh2) z += bar(xt, H - sm - bh2, wt, bh2, L.bar);
      } else if (land) {
        var fw = W - 2 * m, y = m;
        z += "^FO" + m + "," + m + "^GB" + fw + "," + (hh + gap) + "," + (hh + gap) + "^FS\n" + "^FO" + (m + d) + "," + (m + Math.round(gap / 2)) + "^A0N," + hh + "," + hh + "^FR^FB" + (fw - 2 * d) + ",1,0,L^FD" + zs(L.head) + "^FS\n";
        y += hh + gap * 2;
        var big = fitH(L.big, fw, Math.round(H * 0.3), Math.round(2.5 * d));
        z += text(m, y, fw, big, L.big, 1, "C"); y += big + gap;
        var rest = H - m - y, qs = useQr && L.qr ? Math.min(rest, Math.round(fw * 0.42)) : 0, x0 = m + (qs ? qs + gap : 0), tw = W - m - x0;
        if (qs > 8 * d) z += qrc(m, y, qs, L.qr); else { qs = 0; x0 = m; tw = fw; }
        var yb = H - m - (bh ? bh + small + 4 : 0);
        if (L.mid) { var mh = Math.min(fitH(L.mid, tw, Math.round(H * 0.14), Math.round(2 * d)), Math.round(rest * 0.3)); if (y + mh <= yb) { z += text(x0, y, tw, mh, L.mid); y += mh + gap; } }
        (L.lines || []).forEach(function (t) { var lh = Math.min(small, fitH(t, tw, small, Math.round(1.8 * d))); if (y + lh <= yb - 2) { z += text(x0, y, tw, lh, t); y += lh + Math.round(d * 0.6); } });
        if (bh) { bh = Math.min(bh, Math.max(4 * d, H - m - y - small - 6)); z += bar(x0, H - m - bh - small - 4, tw, bh, L.bar); z += text(x0, H - m - small, tw, small, L.bar, 1, "C"); }
      } else {
        var w = W - 2 * m, yy = m;
        z += "^FO" + m + "," + m + "^GB" + w + "," + (hh + gap) + "," + (hh + gap) + "^FS\n" + "^FO" + m + "," + (m + Math.round(gap / 2)) + "^A0N," + hh + "," + hh + "^FR^FB" + w + ",1,0,C^FD" + zs(L.head) + "^FS\n";
        yy += hh + gap * 2;
        var bigp = fitH(L.big, w, Math.round(W * 0.16), Math.round(4 * d));
        z += text(m, yy, w, bigp, L.big, 2, "C"); yy += bigp * (zs(L.big).length * bigp * 0.6 > w ? 2 : 1) + gap;
        if (L.mid) { var mh = fitH(L.mid, w - 4 * d, Math.round(W * 0.12), Math.round(3 * d)); z += "^FO" + m + "," + yy + "^GB" + w + "," + (mh + 3 * d) + ",4^FS\n" + text(m, yy + Math.round(1.6 * d), w, mh, L.mid, 1, "C"); yy += mh + 3 * d + gap; }
        (L.lines || []).forEach(function (t) { var lh = Math.min(small, fitH(t, w, small, Math.round(1.8 * d))); z += text(m, yy, w, lh, t); yy += lh + Math.round(d * 0.8); });
        yy += gap;
        var bottom = H - m - (bh ? bh + small + gap * 2 : 0), qsz = useQr && L.qr ? Math.min(w * 0.7, bottom - yy) : 0;
        if (qsz > 12 * d) z += qrc(m + Math.floor((w - qsz) / 2), yy, qsz, L.qr);
        if (bh) { z += bar(m, H - m - bh - small - 2, w, bh, L.bar); z += text(m, H - m - small, w, small, L.bar, 1, "C"); }
      }
      return z + "^PQ1\n^XZ\n";
    }).join("");
  }
  function palletItems(m, list) {
    return list.map(function (x) {
      var it = x.it, pid = pidK(m, x.line, x.k), loc = locK(m, x.line, x.k);
      var qtxt = x.q ? fq(x.q, it.per) + " " + pkgName(it.pkg) : "Line total " + fq(it.qty, it.per) + " " + pkgName(it.pkg);
      var cbm = n3(x.q && it.qty ? it.cbm / it.qty * x.q : it.cbm);
      // 8.7.25 (owner): the sticker shows only the Pallet ID, customer, job number and Goods IN date – the rest is inside the QR
      var info = [url("l", [m.id, x.line, x.q, x.k, x.n]), m.no || "", (it.sku && window.EZWh && EZWh.itemsOn && EZWh.itemsOn() ? it.sku + " " : "") + (it.desc || ""), qtxt, cbm + " CBM",
        loc ? "Loc " + loc : "", m.warehouseName || "", m.containerNo ? "Cont " + m.containerNo : ""];
      return {
        company: String(A.C.companyName || "").toUpperCase(), tag: "LABEL " + x.k + " / " + x.n,
        fields: [{ cap: "CUSTOMER", val: m.customerName || "", big: true }, { cap: "PALLET ID", val: pid, box: true },
          m.jobNo ? { cap: "JOB NO", val: m.jobNo } : null, { cap: "GOODS IN", val: A.fmtDate(m.date) }].filter(Boolean),
        head: (m.customerName || "").toUpperCase(), big: pid, mid: "",
        lines: [m.jobNo ? "Job " + m.jobNo : "", "Goods IN " + A.fmtDate(m.date)].filter(Boolean),
        qr: info.filter(Boolean).join(" | ").slice(0, 600), bar: pid,
        row: [pid, m.customerName || "", it.desc || "", x.q || it.qty || "", pkgName(it.pkg), cbm, loc, m.no || "", m.date || "", m.warehouseName || "", m.jobNo || "", m.containerNo || "", x.k + "/" + x.n, url("l", [m.id, x.line, x.q, x.k, x.n])]
      };
    });
  }
  var PCSV = ["PalletID", "Customer", "Item", "Qty", "Package", "CBM", "Location", "GoodsIn", "Received", "Warehouse", "JobOrder", "Container", "Label", "QR"];
  function locItems(w, codes) {
    return codes.map(function (c) {
      return { head: "LOCATION · " + String(w.name || "").toUpperCase(), big: c, lines: [A.C.companyName || ""], qr: url("loc", [w.id || "_", c]), bar: c,
        row: [c, w.name || "", url("loc", [w.id || "_", c])] };
    });
  }

  // ------------------------------------------------------------------ 8.7.22 item labels (item list / SKU)
  // EZ Management: "yes" – a QR label for each item code, for goods that come without a barcode. The QR holds the item code as
  // plain text, so the Goods IN / OUT "📋 Item" scan button finds the item (per customer).
  function itemInfo(x) {
    var sz = Number(x.l) * Number(x.w) * Number(x.h) > 0 ? x.l + " × " + x.w + " × " + x.h + " cm" : "";
    return [pkgName(x.pkg) + (Number(x.per) > 1 ? " · " + x.per + " in each" : ""), sz].filter(Boolean).join(" · ");
  }
  function itemLabels(cust, list) {
    A = window.EZApp;
    list = (list || []).filter(function (x) { return x.active !== false; });
    if (!list.length) { A.toast("Add items to the list first"); return; }
    A.sheet('<h2 style="margin:0 0 4px">🏷️ Item labels</h2><p class="sub" style="margin:0 0 10px">' + e(cust.name || "") + ". One QR label for each item code, 4 on each A4 page – " +
      "stick them on the goods or the shelf, then scan them with the 📋 Item scan button on Goods IN / OUT.</p>" +
      '<div class="il-list">' + list.map(function (x, i) {
        return '<label class="il-row"><input type="checkbox" data-il="' + i + '" checked><span><b>' + e(x.code) + "</b> " + e(x.name || "") + '</span><input type="number" min="1" max="200" step="1" value="1" data-ilq="' + i + '" aria-label="Copies"></label>';
      }).join("") + "</div>" +
      '<div class="row" style="justify-content:space-between;margin:6px 0"><button type="button" class="link" data-il-all>Tick all / none</button><span class="sub il-sum" style="font-size:12.5px"></span></div>' +
      '<div class="btn-row" style="margin-top:8px"><button class="btn" data-close>Cancel</button>' + (A.canShare() ? '<button class="btn" id="il-share">Share</button>' : "") + '<button class="btn primary" id="il-pdf">⬇ PDF (A4)</button></div>' + zebraBox("item"), function (box, closeSheet) {
      var pick = function () {
        var out = [];
        box.querySelectorAll("[data-il]").forEach(function (c) {
          if (!c.checked) return;
          var i = Number(c.getAttribute("data-il")), q = Math.max(1, Math.min(200, Math.round(Number(box.querySelector('[data-ilq="' + i + '"]').value) || 1)));
          for (var k = 0; k < q; k++) out.push(list[i]);
        });
        return out;
      };
      var sum = function () { var n = pick().length; box.querySelector(".il-sum").textContent = n + " label" + (n === 1 ? "" : "s") + " · " + Math.ceil(n / 4) + " page" + (Math.ceil(n / 4) === 1 ? "" : "s"); };
      box.addEventListener("input", sum); box.addEventListener("change", sum);
      box.querySelector("[data-il-all]").onclick = function () { var cs = box.querySelectorAll("[data-il]"), on = Array.prototype.some.call(cs, function (c) { return !c.checked; }); cs.forEach(function (c) { c.checked = on; }); sum(); };
      var go = function (share) {
        var its = pick();
        if (!its.length) { A.toast("Tick at least one item."); return; }
        var blob = itemPdf(cust, its), name = "Item-labels-" + (cust.name || "").replace(/[^\w-]+/g, "-") + ".pdf";
        if (share) A.shareFile(blob, name, "Item labels " + (cust.name || "")); else A.saveFile(blob, name);
        closeSheet();
      };
      zebraWire(box, "item", function () {
        var its = pick();
        if (!its.length) { A.toast("Tick at least one item."); return null; }
        var zi = its.map(function (x) {
          return { company: String(A.C.companyName || "").toUpperCase(), tag: "ITEM",
            fields: [{ cap: "CUSTOMER", val: cust.name || "", big: true }, { cap: "ITEM CODE", val: x.code, box: true }],
            head: String(cust.name || "").toUpperCase(), big: x.code, mid: "", lines: [],
            qr: [x.code, "Customer " + (cust.name || ""), "Item " + (x.name || ""), itemInfo(x), x.barcode ? "Barcode " + x.barcode : ""].filter(Boolean).join(" | ").slice(0, 500), bar: x.code,
            row: [x.code, x.name || "", cust.name || "", pkgName(x.pkg), Number(x.per) > 1 ? x.per : "", x.l || "", x.w || "", x.h || "", x.barcode || "", x.code] };
        });
        return { items: zi, csv: [["ItemCode", "Item", "Customer", "Package", "UnitsEach", "L", "W", "H", "Barcode", "QR"]].concat(zi.map(function (x) { return x.row; })), name: "Item-labels-" + (cust.name || "").replace(/[^\w-]+/g, "-") };
      }, closeSheet);
      box.querySelector("#il-pdf").onclick = function () { go(false); };
      var sh = box.querySelector("#il-share"); if (sh) sh.onclick = function () { go(true); };
      sum();
    });
  }
  function itemPdf(cust, its) {
    var jsPDF = window.jspdf.jsPDF, doc = new jsPDF({ unit: "mm", format: "a4", compress: true }), CO = A.C.companyName || "", W = 105, H = 148.5; doc.__noStamp = true;
    doc.setProperties({ title: "Item labels " + (cust.name || ""), author: CO });
    its.forEach(function (x, i) {
      if (i && i % 4 === 0) doc.addPage();
      var ox = (i % 2) * W, oy = (Math.floor(i / 2) % 2) * H, pad = 6, wd = W - pad * 2;
      doc.setDrawColor(170, 170, 170); doc.setLineDashPattern([1.5, 1.5], 0); doc.setLineWidth(0.2);
      if (i % 2 === 0) doc.line(W, oy, W, oy + H);
      if (Math.floor(i / 2) % 2 === 0) doc.line(ox, H, ox + W, H);
      doc.setLineDashPattern([], 0);
      doc.setFillColor(200, 16, 46); doc.rect(ox + pad, oy + pad, wd, 10, "F");
      doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold");
      fit(doc, "ITEM  ·  " + String(cust.name || "").toUpperCase(), wd - 30, 9.5, 6);
      doc.text("ITEM  ·  " + String(cust.name || "").toUpperCase(), ox + pad + 3, oy + pad + 6.8);
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.text(CO, ox + pad + wd - 3, oy + pad + 6.8, { align: "right" });
      doc.setTextColor(17, 17, 17); doc.setFont("helvetica", "bold");
      fit(doc, String(x.code), wd, 34, 12); doc.text(String(x.code), ox + W / 2, oy + pad + 27, { align: "center" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(10.5);
      var nm = doc.splitTextToSize(String(x.name || ""), wd - 4).slice(0, 2);
      doc.text(nm, ox + W / 2, oy + pad + 35, { align: "center" });
      doc.setFontSize(8.5); doc.setTextColor(90, 90, 90);
      doc.text(itemInfo(x), ox + W / 2, oy + pad + 36 + nm.length * 4.6, { align: "center" });
      var qy = oy + pad + 41 + nm.length * 4.6, qs = Math.min(74, oy + H - pad - 11 - qy);
      qrPdf(doc, String(x.code), ox + (W - qs) / 2, qy, qs);
      doc.setFontSize(8); doc.setTextColor(90, 90, 90);
      if (x.barcode) { doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(17, 17, 17); doc.text("Barcode " + x.barcode, ox + W / 2, oy + H - pad - 6.5, { align: "center" }); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(90, 90, 90); }
      doc.text("Scan with " + (A.C.appName || "the app") + " – Item scan on Goods IN / OUT", ox + W / 2, oy + H - pad - 2, { align: "center" });
    });
    return doc.output("blob");
  }

  window.EZScan = { readFile: readFile, zebraBox: zebraBox, zebraWire: function (b, k, g, c) { A = window.EZApp; return zebraWire(b, k, g, c); }, expand: expand, locLabels: function (w, c) { A = window.EZApp; return locLabels(w, c); }, zpl: zpl, itemLabels: itemLabels, open: open, pidOf: pidOf, close: close, parse: parse, url: url, labels: labels, qrSvg: qrSvg, qrPdf: qrPdf };

  (window.EZModules = window.EZModules || []).push({
    pages: {
      scan: function (parts) {
        A = window.EZApp;
        var k = parts[1];
        if (k === "w") { setTimeout(function () { location.replace("#/home"); }, 0); return '<div class="card empty"><b>Clock in from Home</b>Tap your warehouse on the Home screen.</div>'; }
        if (k === "n") { setTimeout(function () { location.replace("#/wh/m/" + parts[2]); }, 0); return '<div class="card empty"><b>Opening the note…</b></div>'; }
        if (k === "v") { setTimeout(function () { location.replace("#/vt/v/" + parts[2]); }, 0); return '<div class="card empty"><b>Opening the vehicle…</b></div>'; }
        if (k === "l") return viewPallet(parts);
        if (k === "loc") return viewLocation(parts);
        return viewHome();
      }
    },
    menu: function () {
      A = window.EZApp;
      return [{ href: "#/scan", label: "EZ Scan – barcode reader", icon: A.ICON.qr, note: A.hasWh() ? "Barcodes · pallet labels · location codes · Goods OUT" : "Read any barcode or QR · vehicle stickers" }];
    },
    afterRender: function (page) {
      A = window.EZApp;
      if (page === "scan" && /^#\/scan\/l\//.test(location.hash)) fillPallet();
      if (page === "scan" && /^#\/scan\/loc\//.test(location.hash)) fillLocation();
      // the top-bar button / More tile: open the camera straight away (once per visit)
      if (page === "scan" && (location.hash === "#/scan" || location.hash === "#/scan/")) {
        if (SC.auto !== "done") { SC.auto = "done"; setTimeout(open, 50); }
      } else if (page !== "scan") SC.auto = "";
      // "Goods OUT from this pallet": the new note opens with this pallet on it
      if (SC.pending && document.getElementById("wh-form")) {
        var c = SC.pending;
        SC.pending = null;
        if (window.EZWh && EZWh.scanAdd) EZWh.scanAdd(c).then(function (msg) { if (msg) A.toast(msg); }, function (x) { A.toast(x.message, 6000); });
      }
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
