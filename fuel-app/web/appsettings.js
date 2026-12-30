/* EZ-STORAGES – App settings (8.7.9, owner: "two formats selectable, only me and Harichandra, a separate settings option").
   Only the main EZ Management account opens it (8.7.10: not the second EZ Management accounts); rules: settings/appcfg write isMainOwner().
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
  function can() { return !!(A && A.isMainOwner && A.isMainOwner()); } // owner: "only me" (not the second EZ Management accounts)
  function watch() {
    var uid = (A.st.user || {}).uid || "";
    if (K.unsub && K.uid === uid) return;
    if (K.unsub) K.unsub();
    K.uid = uid;
    K.unsub = A.S.db().collection("settings").doc("appcfg").onSnapshot(function (s) { K.cfg = s.exists ? s.data() : {}; K.err = ""; A.refresh(); },
      function (x) { K.err = x.message; K.cfg = {}; A.refresh(); });
  }
  function view() {
    if (!can()) return '<div class="card empty"><b>Only EZ Management can open App settings</b></div>';
    watch();
    if (!K.cfg) return '<h1>⚙️ App settings</h1><div class="card empty">Loading…</div>';
    var cur = K.cfg.whFormat === "standard" ? "standard" : "photos";
    return '<h1>⚙️ App settings</h1><p class="sub">🔒 Only you (EZ Management) see this page. Changes reach every phone at once.</p>' +
      (K.err ? '<div class="banner bad">' + e(K.err) + "</div>" : "") +
      '<div class="section-title"><h2>📦 Goods IN / OUT note format</h2></div>' +
      '<div class="as-fmts">' + FMT.map(function (f) {
        return '<button type="button" class="card as-fmt' + (cur === f.id ? " on" : "") + '" data-as="fmt" data-v="' + f.id + '">' +
          '<span class="as-num">' + f.n + "</span>" + f.art + '<b class="as-tt">' + e(f.title) + "</b><span class=\"as-tx\">" + e(f.text) + "</span>" +
          '<span class="as-pick">' + (cur === f.id ? "✓ In use" : "Use this format") + "</span></button>";
      }).join("") + "</div>" +
      (K.cfg.at ? '<p class="sub" style="font-size:12.5px">Last changed by ' + e(K.cfg.by || "") + " · " + e(A.fmtDate(A.dateOf(K.cfg.at))) + "</p>" : "") +
      '<p class="sub" style="font-size:12.5px">Notes already saved keep their item photos. With Standard, item photos of older notes go to the photo pages of the PDF.</p>' +
      (window.EZAI ? EZAI.card() : "") + autoCard() + pidCard() + shelfCard() + itemsCard() + w3Card() + qmCard() +
      '<div class="section-title"><h2>💬 WhatsApp connection</h2></div><a class="card item" href="#/wa/set"><div class="main"><b>Company WhatsApp inside the app</b><span>Connect Meta\'s WhatsApp Business Platform: chats, auto-reply, goods notes to customers</span></div><div class="side">›</div></a>';
  }
  // 8.9.1 QuickMove connection (qmkeys/main, qmout, qmlog – main EZ Management account only; server: functions/quickmove.js)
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
    { id: "office", title: "👔 Supervisors and above", text: "Supervisors, managers and admins see the Item list on every customer and pick items on Goods IN / OUT. Other staff and customers do not." },
    { id: "all", title: "Everyone", text: "All warehouse staff pick items from each customer's list. Stock is counted by item code." }
  ];
  /** 8.9.168 strict working day: signed out after 10 hours, overtime only with a new sign in. From a start date, so earlier days never change. */
  function dayAdd(d, n) { var p = d.split("-"), x = new Date(+p[0], +p[1] - 1, +p[2] + n, 12); return A.dateOf(x.getTime()); }
  function autoCard() {
    var c = K.cfg.autoOut || {}, on = c.on === true, t = A.today();
    return '<div class="section-title"><h2>⏰ Automatic sign out after 10 hours</h2></div><div class="card stack">' +
      '<div class="spread"><b>Status</b><span class="chip ' + (on ? "ok" : "warn") + '">' + (on ? (c.from > t ? "Starts " : "On since ") + e(A.fmtDate(c.from)) : "Off") + "</span></div>" +
      '<ul class="sub" style="margin:0;padding-left:18px"><li>8 am staff are signed out at <b>6:00 pm</b>, 6 am staff at <b>4:00 pm</b> – every day, Fridays and LIVE too.</li>' +
      "<li>Overtime counts only from the time they <b>sign in again</b>. No sign in = no overtime.</li><li>Only EZ Management can add missed overtime by hand.</li>" +
      "<li>Not for managers, admins and Regular (no overtime) shifts.</li><li>Days before the start date do not change.</li></ul>" +
      (on ? '<button class="btn bad" data-as="autoff">Switch off</button>' :
        '<div class="row" style="gap:8px;align-items:end"><label class="field" style="flex:1;margin:0"><span>Start from</span><input id="as-auto" type="date" min="' + t + '" value="' + dayAdd(t, 1) + '"></label>' +
        '<button class="btn primary" data-as="auton">Switch on</button></div>') + "</div>";
  }
  function saveAuto(o, msg) {
    A.S.db().collection("settings").doc("appcfg").update({ autoOut: o, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid })
      .catch(function (x) { if (x.code !== "not-found") throw x; return A.S.db().collection("settings").doc("appcfg").set({ autoOut: o }); })
      .then(function () { A.toast(msg); }).catch(function (x) { A.toast(x.message); });
  }
  /** 8.9.15 (owner: "all our shelves are 8 CBM maximum"): the limit per shelf */
  /** 8.9.173 (owner: one pallet = one number, step 1): every new Goods IN line needs a Pallet ID */
  function pidCard() {
    var on = K.cfg.pidMust === true;
    return '<div class="section-title"><h2>🏷️ Pallet ID on every Goods IN line</h2></div><div class="card stack"><b>' + (on ? "✅ On – a note can't be saved without Pallet IDs" : "Off – the Pallet ID is optional") + "</b>" +
      '<p class="sub" style="margin:0">Pallets need one ID for each pallet; other packages need at least one ID for each line. Staff scan the sticker or tap “＋ New ID” and the app gives the next number. Notes already saved are not touched.</p>' +
      '<button class="btn' + (on ? "" : " primary") + '" data-as="pidmust" data-v="' + (on ? "0" : "1") + '">' + (on ? "Switch off" : "Switch on") + "</button>" +
      pidList() + "</div>";
  }
  var PTY = [["Dry", "DRY"], ["Frozen", "FRZ"], ["Chilled", "CHL"], ["General", "GEN"]];
  function whs() { return (A.tcfg().warehouses || []); }
  function pfs() { return Array.isArray(K.cfg.pidFmts) ? K.cfg.pidFmts : []; }
  /** Our own number formats: one line for each warehouse + storage type, each with its own running number. */
  function pidList() {
    var row = function (x) {
      return '<div class="lb-line"><span><b>' + e(x.name) + '</b><small data-pnx="' + e(x.first) + '">' + e(x.first) + '</small></span><button class="btn small" data-as="pfdel" data-v="' + e(x.id) + '" aria-label="Remove">×</button></div>';
    };
    return '<div class="eyebrow">Our number formats</div><p class="sub" style="margin:0">One for each warehouse and storage type. The last digits go up by one for each new pallet. A pallet keeps its number when it moves to another warehouse.</p>' +
      whs().concat([{ id: "", name: "Other warehouses" }]).map(function (w) {
        var l = pfs().filter(function (x) { return (x.wh || "") === w.id; });
        return "<div class=\"stack\" style=\"gap:6px\"><div class=\"row\" style=\"justify-content:space-between;align-items:center\"><b>" + e(w.name) + '</b><button class="btn small" data-as="pfadd" data-v="' + e(w.id) + '">+ Add</button></div>' +
          (l.length ? l.map(row).join("") : w.id ? '<p class="sub" style="margin:0;font-size:12.5px">Not set – uses “Other warehouses”.</p>' : row({ id: "", name: "General (standard)", first: "PL00000001" }).replace(/<button.*?<\/button>/, "")) + "</div>";
      }).join("");
  }
  /** Is this first number usable? "" = yes, else why not */
  function pidBad(t) {
    var f = t && EZWh.pidFmt(t);
    if (!f) return "The number must end with digits, like ARD-DRY-00001";
    if (!/^[A-Z0-9][A-Z0-9 \-._]*$/.test(t) || t.length > 24) return "Use only English letters, digits, - . _ (up to 24)";
    if (!f.pre) return "Start with letters, like ARD-DRY-00001";
    if (/\d$/.test(f.pre)) return "Too many digits at the end";
    if (window.EZScan && (EZScan.parse(t) || {}).kind !== "loc") return "This format is already used by the app's own labels – choose another";
    if (pfs().some(function (x) { var y = EZWh.pidFmt(x.first); return y && y.pre === f.pre; })) return "Another line already uses " + f.pre + "… – each one needs its own letters";
    if (window.EZLocs && EZLocs.all().some(function (l) { var x = EZWh.pidFmt(l); return x && x.pre === f.pre; })) return "This looks like our shelf codes – choose another, so a pallet and a shelf never mix";
    return "";
  }
  function pfSave(l, msg, old) {
    return A.S.db().collection("settings").doc("appcfg").set(Object.assign({ pidFmts: l, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, old ? { pidOld: (K.cfg.pidOld || []).filter(function (x) { return x !== old; }).concat([old]) } : {}), { merge: true }).then(function () { A.toast(msg); });
  }
  function pfAdd(wid) {
    var w = whs().filter(function (x) { return x.id === wid; })[0], ws = w ? String(w.name).toUpperCase().replace(/[^A-Z ]/g, "").trim().split(/ +/) : [];
    var code = !w ? "EZ" : ws.length > 1 ? ws.map(function (x) { return x[0]; }).join("") : (ws[0] || "WH").slice(0, 3);
    A.sheet('<h2 style="margin:0 0 4px">🏷️ Number format · ' + e(w ? w.name : "Other warehouses") + '</h2><div class="field"><label>Storage type</label><div class="chips">' +
      PTY.map(function (p) { return '<button type="button" class="btn small" data-pt="' + p[1] + '">' + p[0] + "</button>"; }).join("") + '</div><input id="pf-name" autocomplete="off" maxlength="30" placeholder="e.g. Frozen" style="margin-top:8px"></div>' +
      '<div class="field"><label for="pf-first">First number</label><input id="pf-first" autocomplete="off" autocapitalize="characters" maxlength="24" placeholder="' + code + '-DRY-00001"></div><p class="sub" id="pf-next" style="margin:0 0 10px">You can change it to any format you like.</p>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="pf-ok">Save</button></div>', function (box, close) {
      var nm = box.querySelector("#pf-name"), fi = box.querySelector("#pf-first"), nx = box.querySelector("#pf-next");
      var val = function () { return fi.value.trim().toUpperCase().replace(/\s+/g, " "); };
      var show = function () {
        var t = val(), bad = pidBad(t); if (!t) return;
        if (bad) { nx.textContent = "⚠ " + bad; return; }
        var f = EZWh.pidFmt(t);
        EZWh.pidNext(t).then(function (n) { if (val() !== t) return; var k = Number(n.slice(f.pre.length)); nx.textContent = "Will give: " + n + ", " + EZWh.pidNo(f, k + 1) + ", " + EZWh.pidNo(f, k + 2) + " …"; }, function () {});
      };
      box.querySelectorAll("[data-pt]").forEach(function (b) { b.onclick = function () { nm.value = b.textContent; fi.value = code + "-" + b.getAttribute("data-pt") + "-00001"; show(); }; });
      fi.addEventListener("input", show);
      box.querySelector("#pf-ok").onclick = function () {
        var t = val(), n = nm.value.trim(), bad = !n ? "Type the storage type" : pidBad(t);
        if (bad) { nx.textContent = "⚠ " + bad; return; }
        pfSave(pfs().concat([{ id: "f" + Date.now().toString(36), wh: wid, name: n, first: t }]), "🏷️ " + n + ": " + t).then(close, function (x) { nx.textContent = "⚠ " + x.message; });
      };
    });
  }
  /** after drawing: show the number that comes next on every line */
  function pfNext() {
    document.querySelectorAll("[data-pnx]").forEach(function (s) {
      EZWh.pidNext(s.getAttribute("data-pnx")).then(function (n) { s.textContent = "Next: " + n; }, function () {});
    });
  }
  function shelfCard() {
    var cur = Number(K.cfg.shelfMax) > 0 ? Number(K.cfg.shelfMax) : 8;
    return '<div class="section-title"><h2>📍 Shelf limit</h2></div><div class="card stack">' +
      '<p class="sub" style="margin:0">Most CBM on one shelf. Putting more on a shelf (Goods IN, put on shelves, Move goods) shows a red alert; only a manager, admin or EZ Management can approve it in an emergency (with a reason, the managers are told).</p>' +
      '<div class="row" style="gap:8px;align-items:end"><label class="field" style="flex:1;margin:0"><span>CBM per shelf</span><input id="as-shelf" type="number" inputmode="decimal" min="0.1" step="0.1" value="' + cur + '"></label>' +
      '<button class="btn primary" data-as="shelf">Save</button></div>' + capOpenBox() + "</div>";
  }
  /** 8.9.212 (owner): no shelf limit in one warehouse for a short time; it starts again by itself after the last day */
  function capOpenBox() {
    var t = A.today(), o = (K.cfg || {}).capOpen || {}, on = whs().filter(function (w) { return o[w.id] && o[w.id] >= t; }), off = whs().filter(function (w) { return on.indexOf(w) < 0; });
    return '<div class="stack" style="gap:10px;border-top:1px solid var(--line);padding-top:12px"><b>🔓 Open for a short time</b>' +
      '<p class="sub" style="margin:0">No shelf limit in that warehouse, for everyone. After the last day the limit works again by itself.</p>' +
      on.map(function (w) { return '<div class="banner warn" style="margin:0;display:flex;gap:10px;align-items:center;justify-content:space-between"><span>🔓 <b data-notr>' + e(w.name) + "</b> – no limit until " + e(A.fmtDate(o[w.id])) + '</span><button class="btn small" data-as="capclose" data-v="' + e(w.id) + '">Close now</button></div>'; }).join("") +
      (off.length ? '<div class="field" style="margin:0"><label for="as-cowh">Warehouse</label><select id="as-cowh" data-keep data-nosearch><option value="">Choose…</option>' + off.map(function (w) { return '<option value="' + e(w.id) + '">' + e(w.name) + "</option>"; }).join("") + "</select></div>" +
        '<div class="field" style="margin:0"><label for="as-cod">Last day</label><input id="as-cod" type="date" data-keep min="' + t + '"></div><button class="btn" data-as="capopen">🔓 Open this warehouse</button>' : "") + "</div>";
  }
  function itemsCard() {
    var cur = ITEMS.some(function (f) { return f.id === K.cfg.items; }) ? K.cfg.items : "off";
    return '<div class="section-title"><h2>📋 Item list (SKU) per customer</h2></div>' +
      '<p class="sub" style="font-size:12.5px">Each customer gets a list of their items (code, name, package, units each, size). On Goods IN / OUT you pick the item – ' +
      "name, package, units each and size fill by themselves, and stock is kept per item code, so the same item can't be typed two ways.</p>" +
      '<div class="as-fmts">' + ITEMS.map(function (f) {
        return '<button type="button" class="card as-fmt' + (cur === f.id ? " on" : "") + '" data-as="items" data-v="' + f.id + '">' +
          '<b class="as-tt">' + e(f.title) + '</b><span class="as-tx">' + e(f.text) + '</span><span class="as-pick">' + (cur === f.id ? "✓ In use" : "Use this") + "</span></button>";
      }).join("") + "</div>" +
      (cur === "office" ? '<label class="check card" style="margin-top:10px"><input type="checkbox" data-as="itemstl"' + (K.cfg.itemsTl === true ? " checked" : "") + '><span><b>⭐ Team Leaders too</b><br><span class="sub" style="margin:0">They see the Item list, add and edit items, and pick items on Goods IN / OUT.</span></span></label>' : "");
  }
  /** 8.9.235 (owner: "once the presentation is finished at the meeting, how to give this access to everyone") */
  var W3 = [
    { id: "owner", title: "🔒 Only me", text: "Nobody else sees that the 3D warehouse exists." },
    { id: "some", title: "👥 People I choose", text: "Only the names you tick can open it. View only. Nobody else sees that it exists." },
    { id: "office", title: "👔 Supervisors and above", text: "Supervisors, managers and admins can open it. View only." },
    { id: "all", title: "👥 All staff", text: "Every staff member can open it. View only." }
  ];
  function w3Cur() { return W3.some(function (x) { return x.id === K.cfg.w3; }) ? K.cfg.w3 : "owner"; }
  function w3Card() {
    var cur = w3Cur();
    var l = w3Ppl().filter(function (u) { return w3Ids().indexOf(u.uid) >= 0; });
    return '<div class="section-title"><h2>🏗️ 3D warehouse</h2></div><p class="sub" style="font-size:12.5px">Who can open the 3D warehouse. It changes on every phone at once, also back to “Only me”. It shows every customer\'s name, goods and CBM. Customers with their own login are not included here: they have their own tick on their login.</p>' +
      '<div class="as-fmts">' + W3.map(function (f) {
        return '<button type="button" class="card as-fmt' + (cur === f.id ? " on" : "") + '" data-as="w3" data-v="' + f.id + '"><b class="as-tt">' + e(f.title) + '</b><span class="as-tx">' + e(f.text) + '</span><span class="as-pick">' + (cur === f.id ? "✓ In use" : "Use this") + "</span></button>";
      }).join("") + "</div>" + (cur === "some" ? '<div class="card ai-some" style="margin-top:10px"><b>👥 ' + w3N(l.length) + ' chosen</b><ul>' + l.map(function (u) { return "<li>" + e(u.name) + ' <span class="sub">· ' + e(A.roleOf(u)) + "</span></li>"; }).join("") + '</ul><button type="button" class="btn small" data-as="w3ppl">✏️ Change people</button></div>' : "");
  }
  /** 8.9.239 (owner: "I give the 3D option for selected people only") – everyone with an account that is not turned off, also managers and Management */
  function w3N(n) { return n === 1 ? "1 person" : n + " people"; }
  function w3Ids() { return K.cfg.w3Uids || []; }
  function w3Ppl() { return (A.st.users || []).filter(function (u) { return u.pending !== true && u.active !== false && u.uid !== A.st.user.uid; }).sort(function (a, b) { return String(a.name || "").localeCompare(String(b.name || "")); }); }
  function w3Pick() {
    var l = w3Ppl(), was = w3Ids();
    A.sheet('<h2>🏗️ Who can open the 3D warehouse?</h2><p class="sub">Tick the names. You always have it. They see every customer\'s name, goods and CBM. View only.</p><form class="stack"><div class="field" style="margin:0"><input type="search" placeholder="🔍 Search a name" aria-label="Search a name"></div><div class="ai-ppl">' + l.map(function (u) {
      return '<label><input type="checkbox" value="' + e(u.uid) + '"' + (was.indexOf(u.uid) >= 0 ? " checked" : "") + "><span><b>" + e(u.name) + "</b><small>" + e(A.roleOf(u)) + "</small></span></label>";
    }).join("") + '</div><div class="banner bad" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></div></form>', function (box, close) {
      var f = box.querySelector("form"), msg = f.querySelector(".banner"), b = f.querySelector(".primary"), no = function (t) { b.disabled = false; msg.hidden = false; msg.textContent = t; };
      f.querySelector("[type=search]").addEventListener("input", function () { var t = this.value.toLowerCase().trim(); f.querySelectorAll(".ai-ppl label").forEach(function (x) { x.style.display = x.textContent.toLowerCase().indexOf(t) >= 0 ? "" : "none"; }); });
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var ids = Array.prototype.map.call(f.querySelectorAll("input:checked"), function (i) { return i.value; });
        if (!ids.length) { no("Tick at least one person – or choose “Only me”."); return; }
        b.disabled = true;
        A.S.db().collection("settings").doc("appcfg").set({ w3: "some", w3Uids: ids, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, { merge: true })
          .then(function () { close(); A.toast("Saved – " + w3N(ids.length) + " can open the 3D warehouse"); }).catch(function (y) { no(y.message); });
      });
    });
  }
  function w3Set(v) {
    if (v === "some") { w3Pick(); return; }
    var x = W3.filter(function (f) { return f.id === v; })[0]; if (!x || v === w3Cur()) return;
    var go = function () {
      return A.S.db().collection("settings").doc("appcfg").set({ w3: v, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, { merge: true })
        .then(function () { A.toast(v === "owner" ? "3D warehouse: only you see it now" : v === "office" ? "3D warehouse is open for supervisors and above" : "3D warehouse is open for all staff"); }).catch(function (y) { A.toast(y.message); });
    };
    if (v === "owner") { go(); return; }
    A.sheet("<h2>Open the 3D warehouse?</h2><p>" + (v === "office" ? "Supervisors, managers and admins see it" : "Every staff member sees it") + ' on their phones at once. You can close it again here.</p><div class="btn-row"><button class="btn" data-close>Not yet</button><button class="btn primary" id="w3-yes">🏗️ Open it</button></div>', function (box, close) {
      box.querySelector("#w3-yes").onclick = function () { this.disabled = true; go().then(close); };
    });
  }
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-as]");
    if (!el || !A || !can()) return;
    var v = el.getAttribute("data-v");
    if (el.getAttribute("data-as") === "w3") { w3Set(v); return; }
    if (el.getAttribute("data-as") === "w3ppl") { w3Pick(); return; }
    if (el.getAttribute("data-as") === "pfadd") { pfAdd(v); return; }
    if (el.getAttribute("data-as") === "pfdel") {
      var px = pfs().filter(function (x) { return x.id === v; })[0]; if (!px) return;
      A.sheet('<h2 style="margin:0 0 4px">Remove ' + e(px.name) + "?</h2><p>" + e(px.first) + ' – pallets that already have these numbers keep them. If you add the same letters again, the numbers continue.</p><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn danger" id="pf-del">Remove</button></div>', function (box, close) {
        box.querySelector("#pf-del").onclick = function () { pfSave(pfs().filter(function (x) { return x.id !== v; }), "Removed", px.first).then(close, function (x) { A.toast(x.message); }); };
      });
      return;
    }
    if (el.getAttribute("data-as") === "pidmust") {
      var pm = el.getAttribute("data-v") === "1"; el.disabled = true;
      A.S.db().collection("settings").doc("appcfg").set({ pidMust: pm, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, { merge: true })
        .then(function () { A.toast(pm ? "🏷️ On – every Goods IN line needs a Pallet ID" : "Pallet ID is optional again"); })
        .catch(function (x) { el.disabled = false; A.toast(x.message); });
      return;
    }
    if (el.getAttribute("data-as") === "capopen" || el.getAttribute("data-as") === "capclose") { // 8.9.212
      var cOn = el.getAttribute("data-as") === "capopen", cw = cOn ? (document.getElementById("as-cowh") || {}).value : v, cd = cOn ? (document.getElementById("as-cod") || {}).value : "", cs = {};
      if (!cw) { A.toast("Choose the warehouse"); return; }
      if (cOn && (!cd || cd < A.today())) { A.toast("Choose the last day – today or later"); return; }
      if (cOn && (Date.parse(cd) - Date.parse(A.today())) / 864e5 > 31) { A.toast("At most 31 days"); return; }
      var cn = (whs().filter(function (w) { return w.id === cw; })[0] || {}).name || cw; cs[cw] = cd;
      if (cOn) { document.getElementById("as-cowh").value = ""; document.getElementById("as-cod").value = ""; } // the redraw keeps what is in the boxes
      el.disabled = true;
      A.S.db().collection("settings").doc("appcfg").set({ capOpen: cs, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, { merge: true })
        .then(function () { A.toast(cOn ? "🔓 " + cn + " – no shelf limit until " + A.fmtDate(cd) : "🔒 " + cn + " – shelf limit is on again"); })
        .catch(function (x) { el.disabled = false; A.toast(x.message); });
      return;
    }
    if (el.getAttribute("data-as") === "shelf") {
      var n = Math.round((Number((document.getElementById("as-shelf") || {}).value) || 0) * 1000) / 1000;
      if (!(n > 0)) { A.toast("Type the CBM per shelf"); return; }
      A.S.db().collection("settings").doc("appcfg").set({ shelfMax: n, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, { merge: true })
        .then(function () { A.toast("📍 Shelf limit: " + n + " CBM"); })
        .catch(function (x) { A.toast(/permission/i.test(x.message) ? "The new Firebase rules are not published yet" : x.message); });
      return;
    }
    if (el.getAttribute("data-as") === "auton" || el.getAttribute("data-as") === "autoff") {
      var t0 = A.today(), rs = (((K.cfg || {}).autoOut || {}).ranges || []).map(function (r) { return { from: r.from, to: r.to || "" }; });
      if (el.getAttribute("data-as") === "auton") {
        var f0 = (document.getElementById("as-auto") || {}).value || "";
        if (!f0 || f0 < t0) { A.toast("Choose today or a later day"); return; }
        rs.push({ from: f0, to: "" });
        saveAuto({ on: true, from: f0, ranges: rs }, "⏰ Automatic sign out starts " + A.fmtDate(f0));
      } else if (confirm("Switch off the automatic sign out? From tomorrow overtime counts again without a new sign in.")) {
        // today stays strict, so hours already worked today don't change
        rs = rs.filter(function (r) { return r.to || r.from <= t0; }); rs.forEach(function (r) { if (!r.to) r.to = t0; });
        saveAuto({ on: false, from: "", ranges: rs }, "Automatic sign out is off from tomorrow");
      }
      return;
    }
    if (el.getAttribute("data-as") === "itemstl") { // 8.9.200
      var tlOn = K.cfg.itemsTl !== true;
      A.S.db().collection("settings").doc("appcfg").set({ itemsTl: tlOn, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, { merge: true })
        .then(function () { A.toast(tlOn ? "Team Leaders see the Item list now" : "Item list closed for Team Leaders"); })
        .catch(function (x) { A.toast(x.message); A.refresh(); });
      return;
    }
    if (el.getAttribute("data-as") === "items") {
      if (((K.cfg || {}).items || "off") === v) return;
      A.S.db().collection("settings").doc("appcfg").set({ items: v, at: Date.now(), by: A.st.user.name || "", byUid: A.st.user.uid }, { merge: true })
        .then(function () { A.toast(v === "off" ? "Item list switched off" : v === "owner" ? "Item list on – only for you (demo)" : v === "office" ? "Item list on for supervisors and above" : "Item list on for everyone"); })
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
    afterRender: function () { if (A && document.querySelector("[data-pnx]") && window.EZWh) pfNext(); },
    pages: { appset: function () { A = window.EZApp; return view(); } },
    menu: function () {
      A = window.EZApp;
      return can() ? [{ href: "#/appset", label: "App settings", icon: A.ICON.grid || A.ICON.list, note: "🔒 Only you · automatic sign out · AI · shelf limit · goods note format · item list · 3D warehouse · QuickMove" }] : [];
    },
    holdRefresh: function () { return false; }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
