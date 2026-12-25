/* EZ-STORAGES – crop after a camera photo (8.9.159, owner: "wherever there is a capture option, after the click I need a crop option – if I don't need it, I leave the original").
   One place for the whole app: every file input with the "capture" attribute (Take photo), and those marked data-crop (one button that offers the camera too: profile / sign-up / announcement photo). The photo is held back, the crop screen opens, and then the
   page gets either the untouched original or the cropped photo exactly as if it came from the camera. Nothing is saved or sent here.
   8.9.195 (owner: "after the crop it comes late, only when I move my finger"): the cropped photo is made at once (canvas.toBlob waits for the phone's idle time), dragging shows a small
   copy of the photo so it follows the finger, a drag may start anywhere on the full photo, and the corners stay away from the phone's swipe-back edges.
   Old phones without the needed browser parts simply keep the original. */
(function () {
  "use strict";
  var MIN = 48, passing = null, openNow = false;
  function able() { try { return !!(window.PointerEvent && new DataTransfer().items && window.atob && window.Uint8Array); } catch (x) { return false; } }

  window.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!t || t === passing || t.type !== "file" || !(t.hasAttribute("capture") || t.hasAttribute("data-crop")) || !t.files || t.files.length !== 1 || !/^image\//.test(t.files[0].type) || openNow || !able()) return;
    ev.stopImmediatePropagation();
    var file = t.files[0];
    openNow = true;
    open(file, function (out) {
      openNow = false;
      if (out) {
        try { var d = new DataTransfer(); d.items.add(out); t.files = d.files; } catch (x) { /* the original stays */ }
      }
      if (!t.isConnected) { if (window.EZApp && EZApp.toast) EZApp.toast("The page changed – please take the photo again"); return; }
      passing = t;
      try { t.dispatchEvent(new Event("change", { bubbles: true })); } finally { passing = null; }
    });
  }, true);

  function open(file, done) {
    var url = URL.createObjectURL(file), box = document.createElement("div"), pushed = false, ended = false;
    box.className = "pv crp";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Crop the photo");
    box.innerHTML = '<div class="pv-top"><b class="pv-t">Crop the photo</b><button type="button" class="pv-b crp-all">Reset</button></div>' +
      '<div class="crp-s" dir="ltr"><canvas class="crp-v"></canvas><div class="crp-f" hidden><i></i><i></i>' +
      ["nw", "n", "ne", "e", "se", "s", "sw", "w"].map(function (k) { return '<b class="crp-h ' + k + '" data-h="' + k + '"></b>'; }).join("") + "</div></div>" +
      '<div class="crp-tip">Drag the corners to crop, or keep the original</div>' +
      '<div class="pv-bot crp-bot"><button type="button" class="btn crp-o">Keep original</button><button type="button" class="btn primary crp-c" disabled>✂ Use cropped</button></div>';
    var img = new Image(), view = box.querySelector(".crp-v"), tip = box.querySelector(".crp-tip"), st = box.querySelector(".crp-s"), fr = box.querySelector(".crp-f"), use = box.querySelector(".crp-c");
    // c = the kept part as fractions of the photo (0–1), so turning the phone keeps it; r = where the photo is on the screen
    var c = { x: 0, y: 0, x2: 1, y2: 1 }, r = { x: 0, y: 0, w: 1, h: 1 }, drag = null, busy = false;

    function finish(out) {
      if (ended) return;
      ended = true;
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("resize", place);
      URL.revokeObjectURL(url);
      box.remove();
      var once = false, go = function () { if (once) return; once = true; window.removeEventListener("popstate", go); done(out); };
      if (!pushed) { go(); return; }
      // first leave the extra history step, then hand the photo over
      pushed = false;
      window.addEventListener("popstate", go);
      setTimeout(go, 400);
      try { history.back(); } catch (x) { go(); }
    }
    function onPop() { pushed = false; finish(null); } // the phone's Back button = keep the original, the photo is never lost
    function place() {
      var W = st.clientWidth - 72, H = st.clientHeight - 48, nw = img.naturalWidth || 1, nh = img.naturalHeight || 1, k = Math.min(W / nw, H / nh);
      r = { w: nw * k, h: nh * k };
      r.x = (st.clientWidth - r.w) / 2; r.y = (st.clientHeight - r.h) / 2;
      view.style.cssText = "left:" + r.x + "px;top:" + r.y + "px;width:" + r.w + "px;height:" + r.h + "px";
      draw();
    }
    function draw() {
      fr.style.cssText = "left:" + (r.x + c.x * r.w) + "px;top:" + (r.y + c.y * r.h) + "px;width:" + (c.x2 - c.x) * r.w + "px;height:" + (c.y2 - c.y) * r.h + "px";
      use.disabled = busy || !(c.x > 0.002 || c.y > 0.002 || c.x2 < 0.998 || c.y2 < 0.998);
    }
    // which part a touch takes hold of: the handle under the finger, else the nearest one close by, else the whole frame; on the full photo the corner of that quarter
    function grab(ev) {
      var h = ev.target.getAttribute("data-h");
      if (h) return h;
      var q = st.getBoundingClientRect(), px = ev.clientX - q.left, py = ev.clientY - q.top;
      var L = r.x + c.x * r.w, T = r.y + c.y * r.h, R = r.x + c.x2 * r.w, B = r.y + c.y2 * r.h;
      var inside = px > L && px < R && py > T && py < B, nx = inside ? Math.min(40, (R - L) / 3) : 40, ny = inside ? Math.min(40, (B - T) / 3) : 40;
      if (px < L - 40 || px > R + 40 || py < T - 40 || py > B + 40) return "";
      h = (Math.abs(py - T) <= ny ? "n" : Math.abs(py - B) <= ny ? "s" : "") + (Math.abs(px - L) <= nx ? "w" : Math.abs(px - R) <= nx ? "e" : "");
      if (h) return h;
      if (c.x <= 0.002 && c.y <= 0.002 && c.x2 >= 0.998 && c.y2 >= 0.998) return (py < (T + B) / 2 ? "n" : "s") + (px < (L + R) / 2 ? "w" : "e");
      return "move";
    }
    st.addEventListener("pointerdown", function (ev) {
      if (drag || busy || fr.hidden) return; // one finger at a time
      var hold = grab(ev);
      if (!hold) return;
      ev.preventDefault();
      drag = { id: ev.pointerId, h: hold, x: ev.clientX, y: ev.clientY, c: { x: c.x, y: c.y, x2: c.x2, y2: c.y2 } };
      try { st.setPointerCapture(ev.pointerId); } catch (x) { /* still follows while over the frame */ }
    });
    st.addEventListener("pointermove", function (ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      var dx = (ev.clientX - drag.x) / r.w, dy = (ev.clientY - drag.y) / r.h, o = drag.c, h = drag.h, mw = Math.min(1, MIN / r.w), mh = Math.min(1, MIN / r.h);
      var lim = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
      if (h === "move") {
        dx = lim(dx, -o.x, 1 - o.x2); dy = lim(dy, -o.y, 1 - o.y2);
        c = { x: o.x + dx, y: o.y + dy, x2: o.x2 + dx, y2: o.y2 + dy };
      } else {
        if (h.indexOf("w") >= 0) c.x = lim(o.x + dx, 0, Math.max(0, o.x2 - mw));
        if (h.indexOf("e") >= 0) c.x2 = lim(o.x2 + dx, Math.min(1, o.x + mw), 1);
        if (h.indexOf("n") >= 0) c.y = lim(o.y + dy, 0, Math.max(0, o.y2 - mh));
        if (h.indexOf("s") >= 0) c.y2 = lim(o.y2 + dy, Math.min(1, o.y + mh), 1);
      }
      draw();
    });
    var end = function (ev) { if (drag && ev.pointerId === drag.id) drag = null; };
    st.addEventListener("pointerup", end);
    st.addEventListener("pointercancel", end);
    box.querySelector(".crp-all").addEventListener("click", function () { if (busy) return; c = { x: 0, y: 0, x2: 1, y2: 1 }; draw(); });
    box.querySelector(".crp-o").addEventListener("click", function () { if (!busy) finish(null); });
    use.addEventListener("click", function () {
      if (use.disabled || busy) return;
      busy = true; drag = null; use.disabled = true;
      use.textContent = tip.textContent = "Please wait…";
      setTimeout(make, 30); // the words show first
    });
    function make() {
      if (ended) return;
      var nw = img.naturalWidth, nh = img.naturalHeight, sx = Math.round(c.x * nw), sy = Math.round(c.y * nh), sw = Math.max(1, Math.round((c.x2 - c.x) * nw)), sh = Math.max(1, Math.round((c.y2 - c.y) * nh));
      var k = Math.min(1, 3000 / Math.max(sw, sh)), cv = document.createElement("canvas"); // more than any page keeps, and quick on every phone
      cv.width = Math.max(1, Math.round(sw * k)); cv.height = Math.max(1, Math.round(sh * k));
      var fail = function () { if (window.EZApp && EZApp.toast) EZApp.toast("Couldn’t crop – the original photo is kept"); finish(null); };
      try {
        var g = cv.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
        g.drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
        // toDataURL works at once; toBlob would wait until the phone is idle or the screen is touched
        var d = cv.toDataURL("image/jpeg", 0.92), t = atob(d.split(",")[1] || ""), a = new Uint8Array(t.length), i;
        if (d.indexOf("data:image/jpeg") !== 0 || !t.length) { fail(); return; }
        for (i = 0; i < t.length; i++) a[i] = t.charCodeAt(i);
        finish(new File([a], (file.name || "photo").replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg", lastModified: Date.now() }));
      } catch (x) { fail(); }
    }
    img.onload = function () {
      if (ended) return;
      // a small copy for the screen, so moving the frame never has to work with the full photo
      var nw = img.naturalWidth || 1, nh = img.naturalHeight || 1, k = Math.min(1, Math.min(1600, Math.max(st.clientWidth, st.clientHeight) * (window.devicePixelRatio || 1)) / Math.max(nw, nh));
      view.width = Math.max(1, Math.round(nw * k)); view.height = Math.max(1, Math.round(nh * k));
      try { view.getContext("2d").drawImage(img, 0, 0, view.width, view.height); } catch (x) { finish(null); return; }
      fr.hidden = false;
      place();
      window.addEventListener("resize", place);
    };
    img.onerror = function () { finish(null); }; // not a picture this phone can show: the page says so as before
    document.body.appendChild(box);
    try { history.pushState({ pv: 1 }, "", location.href); pushed = true; window.addEventListener("popstate", onPop); } catch (x) { /* Back then works as before */ }
    img.src = url;
  }
})();
