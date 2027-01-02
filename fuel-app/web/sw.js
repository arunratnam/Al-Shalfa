/* Keeps the app's own files on the phone so it opens without a connection. */
var CACHE = "ezfuel-v261";
var FILES = ["./", "index.html", "app.css", "app.js", "store.js", "i18n.js", "crop.js", "portal.js", "custorders.js", "warehouse.js", "vehicles.js", "vtrips.js", "notify.js", "tasks.js", "schedule.js", "inventory.js", "transfer.js", "stockcount.js", "capacity.js", "commission.js", "billing.js", "joborders.js", "ezinvoice.js", "img/invart.js", "rent.js", "pettycash.js", "labour.js", "audit.js", "biz.js", "whdash.js", "whatsapp.js", "ai.js", "appsettings.js", "guard.js", "eye.js", "scan.js", "whmap.js", "wh3d.js", "talk.js", "locations.js", "cbm.js", "generator.js", "fuelcard.js", "maintenance.js", "mail.js", "leave.js", "incident.js", "docs.js", "expiry.js", "sales.js", "backup.js", "pdf.js", "config.js", "manifest.webmanifest",
  "img/logo.png", "img/logo.js", "img/icon-192.png", "img/icon-512.png", "img/apple-touch-icon.png",
  "vendor/jspdf.umd.min.js", "vendor/qrcode.min.js", "vendor/jsQR.min.js", "vendor/zxing.min.js", "vendor/firebase-app-compat.js", "vendor/firebase-auth-compat.js", "vendor/firebase-firestore-compat.js"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    // proposal artwork is only in EZ Storage's own copy: cache it when it is there
    var optional = ["logo", "watermark", "qr", "badges"].map(function (k) { return c.add("img/proposal/" + k + ".jpg").catch(function () {}); });
    return Promise.all([c.addAll(FILES)].concat(optional));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// Network first for the app's own files (so updates arrive), cache when offline.
self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // "no-cache": always ask the website whether the file changed (no stale copies from the browser's own cache)
  e.respondWith(fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }).then(function (res) {
    var copy = res.clone();
    caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
    return res;
  }).catch(function () {
    return caches.match(e.request).then(function (r) { return r || caches.match("index.html"); });
  }));
});

// ---- instant notifications (Firebase Cloud Messaging, sent by the server function when something happens) ----
self.window = self;
try {
  importScripts("config.js");
  var CFG = self.EZ_CONFIG || {};
  if (CFG.firebase && CFG.vapidKey) {
    importScripts("vendor/firebase-app-compat.js", "vendor/firebase-messaging-compat.js");
    firebase.initializeApp(CFG.firebase);
    firebase.messaging().onBackgroundMessage(function (m) {
      var d = m.data || {};
      return self.registration.showNotification(d.title || CFG.appName || "Notification", {
        body: d.body || "", icon: "img/icon-192.png", badge: "img/icon-192.png", tag: d.tag || undefined, data: { href: d.href || "#/notif" },
        requireInteraction: d.prio === "high", renotify: d.prio === "high", vibrate: d.prio === "high" ? [300, 150, 300, 150, 300] : undefined
      });
    });
  }
} catch (e) {}

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var href = (e.notification.data && e.notification.data.href) || "#/notif";
  var url = new URL("index.html" + href, self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].url.indexOf(self.registration.scope) === 0 && "focus" in list[i]) { list[i].navigate(url); return list[i].focus(); }
    }
    return self.clients.openWindow(url);
  }));
});

/* 8.9.111: full refresh of the app files on every phone */
