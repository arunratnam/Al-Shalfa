/* EZ-STORAGES – App settings (8.7.9, owner: "two formats selectable, only me and Harichandra, a separate settings option").
   Only the main owner opens it (8.7.10: not the second owners); rules: settings/appcfg write isMainOwner().
   settings/appcfg {whFormat: "photos" | "standard", at, by, byUid} – read by every active person (warehouse.js watches it). */
(function () {
  "use strict";
  var A;
  var K = { cfg: null, unsub: null, uid: "", err: "" };
  var FMT = [
    { id: "standard", n: "1", title: "Standard", text: "Common photos of the goods only (as before). PDF: goods table, then the photos 2 per page.",
      art: '<div class="as-art"><i class="t"></i><i class="t"></i><i class="t"></i><i class="t"></i><b class="p"></b><b class="p"></b></div>' },
    { id: "photos", n: "2", title: "Photo for each item", text: "Every goods line has its own 📷 photo. The note and the PDF show each item's photo beside it, plus the common photos.",
      art: '<div class="as-art two"><span><b class="p s"></b><i class="t"></i></span><span><b class="p s"></b><i class="t"></i></span><span><b class="p s"></b><i class="t"></i></span></div>' }
  ];
  function e(s) { return A.esc(s); }
  function can() { return !!(A && A.isMainOwner && A.isMainOwner()); } // owner: "only me" (not the second owners)
  function watch() {
    var uid = (A.st.user || {}).uid || "";
    if (K.unsub && K.uid === uid) return;
    if (K.unsub) K.unsub();
    K.uid = uid;
    K.unsub = A.S.db().collection("settings").doc("appcfg").onSnapshot(function (s) { K.cfg = s.exists ? s.data() : {}; K.err = ""; A.refresh(); },
      function (x) { K.err = x.message; K.cfg = {}; A.refresh(); });
  }
  function view() {
    if (!can()) return '<div class="card empty"><b>Only the owner can open App settings</b></div>';
    watch();
    if (!K.cfg) return '<h1>⚙️ App settings</h1><div class="card empty">Loading…</div>';
    var cur = K.cfg.whFormat === "standard" ? "standard" : "photos";
    return '<h1>⚙️ App settings</h1><p class="sub">🔒 Only you (the owner) see this page. Changes reach every phone at once.</p>' +
      (K.err ? '<div class="banner bad">' + e(K.err) + "</div>" : "") +
      '<div class="section-title"><h2>📦 Goods IN / OUT note format</h2></div>' +
      '<div class="as-fmts">' + FMT.map(function (f) {
        return '<button type="button" class="card as-fmt' + (cur === f.id ? " on" : "") + '" data-as="fmt" data-v="' + f.id + '">' +
          '<span class="as-num">' + f.n + "</span>" + f.art + '<b class="as-tt">' + e(f.title) + "</b><span class=\"as-tx\">" + e(f.text) + "</span>" +
          '<span class="as-pick">' + (cur === f.id ? "✓ In use" : "Use this format") + "</span></button>";
      }).join("") + "</div>" +
      (K.cfg.at ? '<p class="sub" style="font-size:12.5px">Last changed by ' + e(K.cfg.by || "") + " · " + e(A.fmtDate(A.dateOf(K.cfg.at))) + "</p>" : "") +
      '<p class="sub" style="font-size:12.5px">Notes already saved keep their item photos. With Standard, item photos of older notes go to the photo pages of the PDF.</p>' +
      shelfCard() + mfgCard() + itemsCard() + smCard() + qmCard() +
      '<div class="section-title"><h2>💬 WhatsApp connection</h2></div><a class="card item" href="#/wa/set"><div class="main"><b>Company WhatsApp inside the app</b><span>Connect Meta\'s WhatsApp Business Platform: chats, auto-reply, goods notes to customers</span></div><div class="side">›</div></a>';
  }
  // 8.9.102 Morning stock email (mailkeys/stock – main owner only; server: functions/stockmail.js, 08:00 Kuwait time, read-only)
  var M = { cfg: null, unsub: null, uid: "" };
  function smWatch() {
    var uid = (A.st.user || {}).uid;
    if (M.unsub && M.uid === uid) return;
    if (M.unsub) M.unsub();
    M.uid = uid; M.cfg = null;
    M.unsub = A.S.db().collection("mailkeys").doc("stock").onSnapshot(function (s) { M.cfg = s.exists ? s.data() : {}; A.refresh(); },
      function () { M.cfg = { rulesErr: true }; A.refresh(); });
  }
  function smCard() {
    smWatch();
    var c = M.cfg, h = '<div class="section-title"><h2>📧 Morning stock email</h2></div>';
    if (!c) return h + '<div class="card empty">Loading…</div>';
    if (c.rulesErr) return h + '<div class="card banner bad">The new Firebase rules are not published yet – run EZ-server-update.bat on the PC.</div>';
    var on = c.on === true;
    return h + '<div class="card stack">' +
      '<p class="sub" style="margin:0">Every morning at <b>8:00</b> the server emails a stock summary: <b>expired / expiring goods</b>, <b>❄ frozen goods</b> per warehouse and <b>📉 low stock</b> (items below the minimum on each customer\'s Item list). Read-only – it changes nothing. The subject says <b>ACTION NEEDED</b> or <b>All OK</b>.</p>' +
      '<div class="as-fmts">' + [[true, "On", "Email every morning at 8:00."], [false, "Off", "No email."]].map(function (f) {
        return '<button type="button" class="card as-fmt' + (on === f[0] ? " on" : "") + '" data-sm="on" data-v="' + (f[0] ? "1" : "0") + '"><b class="as-tt">' + f[1] + '</b><span class="as-tx">' + f[2] + '</span><span class="as-pick">' + (on === f[0] ? "✓ In use" : "Use this") + "</span></button>";
      }).join("") + "</div>" +
      '<div class="field"><label for="sm-from">Gmail address that sends it</label><input id="sm-from" type="email" autocomplete="off" name="sm-from-x" value="' + e(c.from || "") + '" placeholder="name@gmail.com"></div>' +
      '<div class="field"><label for="sm-pass">Gmail app password (16 letters)' + (c.pass ? " · saved ✓ – leave empty to keep it" : "") + '</label><input id="sm-pass" type="password" autocomplete="new-password" name="sm-pass-x" placeholder="' + (c.pass ? "•••• •••• •••• ••••" : "abcd efgh ijkl mnop") + '"></div>' +
      '<p class="sub" style="font-size:12.5px;margin:0">Make it once: Google account → Security → 2-Step Verification on → <b>myaccount.google.com/apppasswords</b> → name it "EZ stock" → copy the 16 letters here. Never send it in chat.</p>' +
      '<div class="field"><label for="sm-to">Send to (one or more emails, comma)</label><input id="sm-to" type="text" autocomplete="off" value="' + e(c.to || "") + '" placeholder="same as the Gmail address"></div>' +
      '<div class="field"><label for="sm-days">Expiring = within how many days</label><input id="sm-days" type="number" inputmode="numeric" min="1" max="180" value="' + e(c.days || 30) + '"></div>' +
      '<div class="btn-row"><button type="button" class="btn primary" data-sm="save">Save</button><button type="button" class="btn" data-sm="test">📧 Send a test now</button></div>' +
      (c.lastAt ? '<div class="banner ' + (c.lastOk ? "good" : "bad") + '" style="font-size:13px">' + (c.lastOk ? "✅ Last sent " : "⚠ Last try ") + e(A.fmtDate(A.dateOf(c.lastAt))) + " " + e(new Date(c.lastAt).toTimeString().slice(0, 5)) + " – " + e(c.lastMsg || "") + "</div>" : "") +
      "</div>";
  }
  function smSave(o, msg) {
    o.at = Date.now(); o.by = (A.st.user || {}).name || "";
    return A.S.db().collection("mailkeys").doc("stock").set(o, { merge: true }).then(function () { if (msg) A.toast(msg); })
      .catch(function (x) { A.toast(/permission/i.test(x.message) ? "The new Firebase rules are not published yet" : x.message); throw x; });
  }
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-sm]");
    if (!el || !A || !can()) return;
    var a = el.getAttribute("data-sm");
    if (a === "on") return void smSave({ on: el.getAttribute("data-v") === "1" }, el.getAttribute("data-v") === "1" ? "📧 Morning stock email on (8:00)" : "Morning stock email off").catch(function () {});
    var from = (document.getElementById("sm-from").value || "").trim(), pass = (document.getElementById("sm-pass").value || "").replace(/\s+/g, ""),
      to = (document.getElementById("sm-to").value || "").trim(), days = Math.min(180, Math.max(1, Math.round(Number(document.getElementById("sm-days").value) || 30)));
    if (from && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(from)) { A.toast("Type the full Gmail address"); return; }
    if (pass && pass.length !== 16) { A.toast("The app password is 16 letters – not your normal Gmail password"); return; }
    if (to && to.split(/[,;\s]+/).filter(Boolean).some(function (x) { return !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x); })) { A.toast("Check the 'Send to' emails"); return; }
    var o = { from: from, to: to, days: days };
    if (pass) o.pass = pass;
    var p = smSave(o, a === "save" ? "Saved" : "");
    if (a !== "test") return void p.catch(function () {});
    p.then(function () {
      A.toast("Sending…");
      return A.S.callFn("stockMail", { op: "test" });
    }).then(function (r) {
      if (r && r.ok) A.toast("📧 Sent to " + (r.to || []).join(", ") + " – check the inbox", 6000);
      else A.toast("⚠ " + ((r && r.msg) || "Not sent"), 7000);
    }).catch(function (x) { if (x) A.toast(x.noServer ? "The server part is not deployed yet – run EZ-server-update.bat" : x.message || "Not sent"); });
  });
  // 8.9.1 QuickMove connection (qmkeys/main, qmout, qmlog – main owner only; server: functions/quickmove.js)
  var Q = { cfg: null, out: [], log: [], subs: [], uid: "" };
  function qmWatch() {
    var uid = (A.st.user || {}).uid || "";
    if (Q.subs.length && Q.uid === uid) return;
    Q.subs.forEach(function (f) { f(); });
    Q.uid = uid;
    var d = A.S.db();
    Q.subs = [
      d.collection("qmkeys").doc("main").onSnapshot(function (s) { Q.cfg = s.exists ? s.data() : {}; A.refresh(); }, function () { Q.cfg = {}; Q.err = "rules"; A.refresh(); }),
      d.collection("qmout").orderBy("at", "desc").limit(15).onSnapshot(function (s) { Q.out = s.docs.map(function (x) { var o = x.data(); o.id = x.id; return o; }); A.refresh(); }, function () {}),
      d.collection("qmlog").orderBy("at", "desc").limit(10).onSnapshot(function (s) { Q.log = s.docs.map(function (x) { return x.data(); }); A.refresh(); }, function () {})
    ];
  }
  function hookUrl() { var c = (window.EZ_CONFIG || {}).firebase || {}; return "https://us-central1-" + (c.projectId || "ezfuel-20933") + ".cloudfunctions.net/qmWebhook"; }
  function newKey() { var a = new Uint8Array(24); crypto.getRandomValues(a); return "ezqm_" + Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }
  var SAMPLE = JSON.stringify({ customer: { id: "C-0012", code: "OTIS", name: "OTIS Kuwait", contact: "Mr. Ali", phone: "+965 5000 0000", email: "ali@example.com" },
    jobOrder: { id: "5501", jobNo: "EZ-JO-00079-YM", type: "Inbound", status: "Open", warehouse: "Shuaiba", storageType: "General", plannedDate: "2026-12-12",
      containerNo: "MSCU1234567", containerSize: "40HC", sealNo: "123456", vehicleNo: "KWT 12-34567", customerRef: "BL-998877", remarks: "" },
    lines: [{ itemCode: "A-100", barcode: "6291000000001", description: "Lift motor", uom: "Pallet", quantity: 4, unitsPerPackage: 0, length: 120, width: 100, height: 150, cbm: 7.2, weight: 900, location: "", expiryDate: "" }] }, null, 2);
  function qmCard() {
    qmWatch();
    var c = Q.cfg;
    var h = '<div class="section-title"><h2>🔗 QuickMove connection</h2></div>';
    if (!c) return h + '<div class="card empty">Loading…</div>';
    if (Q.err === "rules") return h + '<div class="banner bad">The new Firebase rules are not published yet – publish them, then open this page again.</div>';
    var waiting = Q.out.filter(function (o) { return o.status !== "sent"; }).length;
    var st = !c.inKey ? ["warn", "Not set up yet"] : c.on === false ? ["bad", "Switched off"] : ["ok", "On" + (c.outUrl ? " · both ways" : " · receiving job orders")];
    return h + '<div class="card stack qm-card">' +
      '<div class="spread"><b>Status</b><span class="chip ' + st[0] + '">' + e(st[1]) + "</span></div>" +
      '<p class="sub" style="font-size:12.5px;margin:0">QuickMove sends a job order (customer + item lines) → it appears in the app on Goods IN / OUT. ' +
      "Goods IN / OUT saved against a QuickMove job order go back to QuickMove. Give part 1 to QuickMove's developer; type part 2 when they send their address.</p>" +
      '<h3 style="margin:6px 0 0">1 · QuickMove → EZ app (give this to QuickMove)</h3>' +
      '<div class="field"><label>Address (HTTPS POST, JSON)</label><div class="wh-cust"><input readonly value="' + e(hookUrl()) + '"><button type="button" class="btn small" data-qm="copy" data-v="' + e(hookUrl()) + '">Copy</button></div></div>' +
      (c.inKey ? '<div class="field"><label>Secret key (header x-ez-key)</label><div class="wh-cust"><input readonly value="' + e(c.inKey) + '"><button type="button" class="btn small" data-qm="copy" data-v="' + e(c.inKey) + '">Copy</button></div></div>' +
        '<div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn small" data-qm="sample">📄 Example message</button><button type="button" class="btn small" data-qm="share">↗ Share with QuickMove</button>' +
        '<button type="button" class="btn small" data-qm="key">🔄 New key</button><button type="button" class="btn small" data-qm="onoff">' + (c.on === false ? "▶ Switch on" : "⏸ Switch off") + "</button></div>"
        : '<button type="button" class="btn primary" data-qm="key">🔑 Make the secret key</button>') +
      '<h3 style="margin:10px 0 0">2 · EZ app → QuickMove (from QuickMove\'s developer)</h3>' +
      '<div class="field"><label for="qm-url">QuickMove address for our Goods IN / OUT</label><input id="qm-url" type="url" placeholder="https://… (they give it)" value="' + e(c.outUrl || "") + '"></div>' +
      '<div class="grid2"><div class="field"><label for="qm-okey">Their API key / token</label><input id="qm-okey" type="password" autocomplete="off" value="' + e(c.outKey || "") + '"></div>' +
      '<div class="field"><label for="qm-ohdr">Key goes in header</label><input id="qm-ohdr" placeholder="Authorization" value="' + e(c.outHeader || "") + '"></div></div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn small primary" data-qm="save">Save</button>' + (c.outUrl ? '<button type="button" class="btn small" data-qm="test">📡 Send a test</button>' : "") +
      (waiting ? '<button type="button" class="btn small" data-qm="retry">↻ Send the ' + waiting + " waiting now</button>" : "") + "</div>" +
      (Q.log.length ? '<h3 style="margin:10px 0 0">Received from QuickMove</h3><div class="list">' + Q.log.map(function (l) {
        return '<div class="item"><div class="grow"><b>' + (l.ok ? "✅ " + e(l.jobNo || "") + " · " + e(l.company || "") : "❌ " + e(l.error || "Refused")) + "</b>" +
          '<div class="sub" style="font-size:12px">' + e(A.fmtDate(A.dateOf(l.at))) + " " + e(new Date(l.at).toTimeString().slice(0, 5)) + (l.ok ? " · " + (l.isNew ? "new" : "updated") + " · " + (l.lines || 0) + " lines · " + e(l.status || "") : "") + "</div></div></div>";
      }).join("") + "</div>" : "") +
      (Q.out.length ? '<h3 style="margin:10px 0 0">Sent to QuickMove</h3><div class="list">' + Q.out.map(function (o) {
        return '<div class="item"><div class="grow"><b>' + (o.status === "sent" ? "✅ " : o.status === "error" ? "❌ " : "⏳ ") + e(o.noteNo || o.id) + " → " + e(o.jobNo || "") + (o.qmNo ? " · QuickMove " + e(o.qmNo) : "") + (o.action === "cancel" ? " · cancelled" : "") + "</b>" +
          '<div class="sub" style="font-size:12px">' + e(o.company || "") + (o.error ? " · " + e(o.error) : "") + "</div></div></div>";
      }).join("") + "</div>" : "") + "</div>";
  }
  function qmSet(o, msg) {
    o.at = Date.now(); o.by = A.st.user.name || ""; o.byUid = A.st.user.uid;
    return A.S.db().collection("qmkeys").doc("main").set(o, { merge: true }).then(function () { if (msg) A.toast(msg); })
      .catch(function (x) { A.toast(/permission/i.test(x.message) ? "The new Firebase rules are not published yet" : x.message); });
  }
  function qmText() { var c = Q.cfg || {}; return "EZ-STORAGES ↔ QuickMove connection\n\nSend each job order (HTTPS POST, JSON) to:\n" + hookUrl() + "\n\nHeader:  x-ez-key: " + c.inKey + "\n\nWe answer {ok: true, ref, ...}. Send the same job order again when it changes, is cancelled or closed.\n\nExample message:\n" + SAMPLE; }
  function qmCall(op) {
    A.toast(op === "test" ? "Sending a test…" : "Sending…");
    return A.S.callFn("quickmove", { op: op }).then(function (r) {
      A.toast(op === "test" ? (r.ok ? "✅ QuickMove answered (" + r.status + ")" : "❌ QuickMove answered " + r.status + (r.body ? ": " + r.body.slice(0, 120) : "")) : "Sent " + r.sent + (r.failed ? " · " + r.failed + " still failing" : ""));
    }).catch(function (x) { A.toast(x.noServer ? "The server part is not deployed yet – firebase deploy --only functions" : x.message); });
  }
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-qm]");
    if (!el || !A || !can()) return;
    var a = el.getAttribute("data-qm"), c = Q.cfg || {};
    if (a === "copy") { try { navigator.clipboard.writeText(el.getAttribute("data-v")).then(function () { A.toast("Copied"); }); } catch (x) { A.toast("Couldn't copy"); } }
    else if (a === "key") {
      if (c.inKey && !confirm("Make a new key? QuickMove must then use the new key – the old one stops working at once.")) return;
      qmSet({ inKey: newKey(), on: true }, "Secret key made – give it to QuickMove");
    } else if (a === "onoff") qmSet({ on: c.on === false }, c.on === false ? "QuickMove connection on" : "QuickMove connection switched off");
    else if (a === "sample") A.sheet('<h2>Example message from QuickMove</h2><p class="sub">QuickMove posts this to the address with the key in the header <b>x-ez-key</b>. Other field names are understood too (jobNo / job_no / number…).</p><pre style="white-space:pre-wrap;font-size:11.5px;max-height:55vh;overflow:auto">' + e(SAMPLE) + '</pre><button type="button" class="btn" data-qm="copy" data-v="' + e(SAMPLE) + '">Copy</button>');
    else if (a === "share") {
      var t = qmText();
      if (navigator.share) navigator.share({ title: "EZ-STORAGES ↔ QuickMove", text: t }).catch(function () {});
      else { try { navigator.clipboard.writeText(t).then(function () { A.toast("Copied – paste it in WhatsApp / email to QuickMove"); }); } catch (x) { A.toast("Couldn't copy"); } }
    } else if (a === "save") {
      var url = (document.getElementById("qm-url").value || "").trim();
      if (url && !/^https:\/\//i.test(url)) { A.toast("The address must start with https://"); return; }
      qmSet({ outUrl: url, outKey: (document.getElementById("qm-okey").value || "").trim(), outHeader: (document.getElementById("qm-ohdr").value || "").trim() }, "Saved");
    } else if (a === "test") qmCall("test");
    else if (a === "retry") qmCall("retry");
  });
  // 8.7.19 demo: item list (SKU) per customer – Off / Only me / Everyone (settings/appcfg.items)
  var ITEMS = [
    { id: "off", title: "Off", text: "Goods lines are typed as before." },
    { id: "owner", title: "🧪 Only me (demo)", text: "Only you see the Item list on customers and pick items on Goods IN / OUT. Try it first." },
    { id: "all", title: "Everyone", text: "Warehouse staff pick items from each customer's list. Stock is counted by item code." }
  ];
  /** 8.9.15 (owner: "all our shelves are 8 CBM maximum"): the limit per shelf */
  function shelfCard() {
    var cur = Number(K.cfg.shelfMax) > 0 ? Number(K.cfg.shelfMax) : 8;
    return '<div class="section-title"><h2>📍 Shelf limit</h2></div><div class="card stack">' +
      '<p class="sub" style="margin:0">Most CBM on one shelf. Putting more on a shelf (Goods IN, put on shelves, Move goods) shows a red alert; only a manager, admin or the owner can approve it in an emergency (with a reason, the managers are told).</p>' +
      '<div class="row" style="gap:8px;align-items:end"><label class="field" style="flex:1;margin:0"><span>CBM per shelf</span><input id="as-shelf" type="number" inputmode="decimal" min="0.1" step="0.1" value="' + cur + '"></label>' +
      '<button class="btn primary" data-as="shelf">Save</button></div></div>';
  }
  /** 8.9.29 (owner: "too many dates, staff get confused – keep it in App settings"): the 🏭 MFG date box on Goods IN, off by default */
  function mfgCard() {
    var on = K.cfg.mfg === true;
    return '<div class="section-title"><h2>🏭 Manufacturing (MFG) date</h2></div><div class="card stack">' +
      '<p class="sub" style="margin:0">Shows a 🏭 MFG date box on each Goods IN line (information only – stock age uses the Received date, release order the Expiry). Off = staff see only Received and Expiry.</p>' +
      '<div class="as-fmts">' + [[false, "Off", "No MFG box on Goods IN."], [true, "On", "Goods IN lines have an optional 🏭 MFG date."]].map(function (f) {
        return '<button type="button" class="card as-fmt' + (on === f[0] ? " on" : "") + '" data-as="mfg" data-v="' + (f[0] ? "1" : "0") + '"><b class="as-tt">' + f[1] + '</b><span class="as-tx">' + f[2] + '</span><span class="as-pick">' + (on === f[0] ? "✓ In use" : "Use this") + "</span></button>";
      }).join("") + "</div></div>";
  }
  function itemsCard() {
    var cur = K.cfg.items === "owner" || K.cfg.items === "all" ? K.cfg.items : "off";
    return '<div class="section-title"><h2>📋 Item list (SKU) per customer <span class="chip">Demo</span></h2></div>' +
      '<p class="sub" style="font-size:12.5px">Each customer gets a list of their items (code, name, package, units each, size). On Goods IN / OUT you pick the item – ' +
      "name, package, units each and size fill by themselves, and stock is kept per item code, so the same item can't be typed two ways.</p>" +
      '<div class="as-fmts">' + ITEMS.map(function (f) {
        return '<button type="button" class="card as-fmt' + (cur === f.id ? " on" : "") + '" data-as="items" data-v="' + f.id + '">' +
          '<b class="as-tt">' + e(f.title) + '</b><span class="as-tx">' + e(f.text) + '</span><span class="as-pick">' + (cur === f.id ? "✓ In use" : "Use this") + "</span></button>";
      }).join("") + "</div>";
  }
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-as]");
    if (!el || !A || !can()) return;
    var v = el.getAttribute("data-v");
    if (el.getAttribute("data-as") === "shelf") {
      var n = Math.round((Number((document.getElementById("as-shelf") || {}).value) || 0) * 1000) / 1000;
      if (!(n > 0)) { A.toast("Type the CBM per shelf"); return; }
      A.S.db().collection("settings").doc("appcfg").set({ shelfMax: n, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, { merge: true })
        .then(function () { A.toast("📍 Shelf limit: " + n + " CBM"); })
        .catch(function (x) { A.toast(/permission/i.test(x.message) ? "The new Firebase rules are not published yet" : x.message); });
      return;
    }
    if (el.getAttribute("data-as") === "mfg") {
      var mv = v === "1";
      if (((K.cfg || {}).mfg === true) === mv) return;
      A.S.db().collection("settings").doc("appcfg").set({ mfg: mv, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, { merge: true })
        .then(function () { A.toast(mv ? "🏭 MFG date box is on for Goods IN" : "🏭 MFG date box is off"); })
        .catch(function (x) { A.toast(/permission/i.test(x.message) ? "The new Firebase rules are not published yet" : x.message); });
      return;
    }
    if (el.getAttribute("data-as") === "items") {
      if (((K.cfg || {}).items || "off") === v) return;
      A.S.db().collection("settings").doc("appcfg").set({ items: v, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, { merge: true })
        .then(function () { A.toast(v === "off" ? "Item list switched off" : v === "owner" ? "Item list on – only for you (demo)" : "Item list on for everyone"); })
        .catch(function (x) { A.toast(/permission/i.test(x.message) ? "The new Firebase rules are not published yet" : x.message); });
      return;
    }
    if ((K.cfg || {}).whFormat === v || (!(K.cfg || {}).whFormat && v === "photos")) return;
    A.S.db().collection("settings").doc("appcfg").set({ whFormat: v, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, { merge: true })
      .then(function () { A.toast("Format " + (v === "standard" ? "1 · Standard" : "2 · Photo for each item") + " is now used by everyone"); })
      .catch(function (x) { A.toast(/permission/i.test(x.message) ? "The new Firebase rules are not published yet" : x.message); });
  });
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { appset: function () { A = window.EZApp; return view(); } },
    menu: function () {
      A = window.EZApp;
      return can() ? [{ href: "#/appset", label: "App settings", icon: A.ICON.grid || A.ICON.list, note: "🔒 Only you · shelf limit · MFG date · goods note format · item list · QuickMove" }] : [];
    },
    holdRefresh: function () { return false; }
  });
})();
