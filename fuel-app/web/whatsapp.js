/* EZ-STORAGES – 💬 WhatsApp (8.9.91, owner: "connect WhatsApp to our app – automatic replies and service – no respond.io").
   Meta's WhatsApp Business Platform (Cloud API) straight from the app: server functions/whatsapp.js (waHook = Meta's webhook, whatsapp = send).
   #/wa (chats), #/wa/c/<number> (one chat), #/wa/set (connection, main EZ Management account), #/wa/access (who uses the inbox, main EZ Management account).
   wakeys/main (main EZ Management account only: phoneId, wabaId, token, verify, appSecret, on, autoOn, autoText, tplDoc, tplLang) · wacfg/main {uids, names}
   wachats/{number} {phone, name, customerId/Name, last, lastAt, lastIn, unread} · wamsgs/{id} {chat, dir in|out, type, text, fileName, mediaId, status, at}
   window.EZWa {can(), sendSheet({to, name, caption, params, ref, fileName, make})} – used by the goods note page. */
(function () {
  "use strict";
  var A;
  var Z = { cfg: null, acc: null, keys: null, chats: [], msgs: {}, subs: [], uid: "", chatSub: null, chatId: "", draft: {}, q: "", tested: false };
  function e(s) { return A.esc(s); }
  function me() { return A.st.user || {}; }
  function db() { return A.S.db(); }
  function main() { return !!(A.isMainOwner && A.isMainOwner()); }
  function can() { return main() || !!(Z.acc && (Z.acc.uids || []).indexOf(me().uid) >= 0); }
  function digits(s) { return String(s || "").replace(/\D/g, ""); }
  function norm(s) { var d = digits(s); if (d.indexOf("00") === 0) d = d.slice(2); if (d.length === 8) d = "965" + d; return d; }
  function pretty(n) { n = digits(n); return n ? "+" + n.replace(/^(965)(\d{4})(\d{4})$/, "$1 $2 $3") : ""; }
  function hookUrl() { var c = (window.EZ_CONFIG || {}).firebase || {}; return "https://us-central1-" + (c.projectId || "ezfuel-20933") + ".cloudfunctions.net/waHook"; }
  function rnd() { var a = new Uint8Array(16); crypto.getRandomValues(a); return "ezwa_" + Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }
  function tm(ms) { if (!ms) return ""; var d = new Date(ms), t = A.today(), ds = A.dateOf(ms); return (ds === t ? "" : A.fmtDate(ds) + " ") + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
  function errText(x) { return x && x.noServer ? "The WhatsApp server part is not deployed yet – deploy the functions once (firebase deploy --only functions)." : /permission/i.test((x && x.message) || "") ? "Not allowed – the new Firebase rules may not be published yet." : (x && x.message) || "Something went wrong"; }
  function call(data) { return A.S.callFn("whatsapp", data); }

  /* ---------- data ---------- */
  function start() {
    var uid = me().uid || "";
    if (!uid || !A.S.db || me().active === false) return;
    if (Z.uid === uid && Z.subs.length) return;
    stop(); Z.uid = uid;
    Z.subs.push(db().collection("wacfg").doc("main").onSnapshot(function (s) {
      Z.acc = s.exists ? s.data() : { uids: [] }; watchChats(); A.refresh();
    }, function () { Z.acc = { uids: [] }; if (main()) watchChats(); A.refresh(); }));
  }
  function stop() { Z.subs.forEach(function (f) { try { f(); } catch (x) {} }); Z.subs = []; Z.chatOn = false; if (Z.chatSub) { Z.chatSub(); Z.chatSub = null; } Z.chats = []; Z.msgs = {}; Z.keys = null; }
  function watchChats() {
    if (Z.chatOn || !can()) return;
    Z.chatOn = true;
    Z.subs.push(db().collection("wachats").orderBy("lastAt", "desc").limit(300).onSnapshot(function (s) {
      Z.chats = s.docs.map(function (d) { var o = d.data(); o.id = d.id; return o; }); A.refresh();
    }, function () { Z.chats = []; }));
    if (main()) Z.subs.push(db().collection("wakeys").doc("main").onSnapshot(function (s) { Z.keys = s.exists ? s.data() : {}; A.refresh(); }, function () { Z.keys = {}; }));
  }
  function openChat(id) {
    if (Z.chatId === id && Z.chatSub) return;
    if (Z.chatSub) Z.chatSub();
    Z.chatId = id;
    Z.chatSub = db().collection("wamsgs").where("chat", "==", id).limit(400).onSnapshot(function (s) {
      Z.msgs[id] = s.docs.map(function (d) { var o = d.data(); o.id = d.id; return o; }).sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
      A.refresh();
      setTimeout(function () { var b = document.querySelector(".wa-msgs"); if (b) b.scrollTop = b.scrollHeight; }, 30);
    }, function () { Z.msgs[id] = []; A.refresh(); });
    var c = chat(id);
    if (c && c.unread) db().collection("wachats").doc(id).update({ unread: 0 }).catch(function () {});
  }
  function chat(id) { return Z.chats.filter(function (c) { return c.id === id; })[0]; }
  function unread() { return Z.chats.reduce(function (a, c) { return a + (Number(c.unread) || 0); }, 0); }
  function windowLeft(c) { return c && c.lastIn ? c.lastIn + 24 * 3600 * 1000 - Date.now() : -1; }
  function nameOf(c) { return c.customerName || c.name || pretty(c.phone || c.id); }

  /* ---------- pages ---------- */
  function tabs(cur) {
    var t = [["", "💬 Chats" + (unread() ? " (" + unread() + ")" : "")], ["new", "✏️ New message"]];
    if (main()) t.push(["set", "⚙️ Connection"], ["access", "🔒 Access"]);
    return '<div class="chips wa-tabs">' + t.map(function (x) { return '<a class="chip' + (cur === x[0] ? " on" : "") + '" href="#/wa' + (x[0] ? "/" + x[0] : "") + '">' + x[1] + "</a>"; }).join("") + "</div>";
  }
  function hero() {
    var k = Z.keys || {}, on = main() ? !!(k.phoneId && k.token) : true;
    return '<div class="wa-hero"><div class="wa-hi"><svg viewBox="0 0 32 32" width="30" height="30"><path fill="#fff" d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3zm0 23.6c-2 0-4-.6-5.7-1.6l-.4-.2-3.9 1 1-3.8-.3-.4A10.6 10.6 0 1 1 16 26.6zm5.8-7.9c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7.1a8.7 8.7 0 0 1-4.3-3.8c-.3-.6.3-.5.9-1.7.1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6a1.2 1.2 0 0 0-.9.4 3.7 3.7 0 0 0-1.1 2.7 6.4 6.4 0 0 0 1.3 3.4 14.6 14.6 0 0 0 5.6 5c2.1.9 2.9 1 4 .8a3.4 3.4 0 0 0 2.2-1.6 2.8 2.8 0 0 0 .2-1.6c-.1-.1-.3-.2-.6-.3z"/></svg></div>' +
      '<div><b>WhatsApp</b><span>' + (on ? "Company WhatsApp inside the EZ app" + (k.on === false ? " · ⏸ switched off" : "") : "Not connected yet – ⚙️ Connection") + "</span></div></div>";
  }
  function view(parts) {
    start();
    if (!Z.acc) return '<div class="card empty">Loading…</div>';
    if (!can()) return '<div class="card empty"><b>🔒 WhatsApp</b>Only EZ Management and the people he allows use the company WhatsApp.</div>';
    watchChats();
    var p1 = parts[1] || "";
    if (p1 === "c" && parts[2]) return viewChat(parts[2]);
    if (p1 === "new") return hero() + tabs("new") + viewNew();
    if (p1 === "set" && main()) return hero() + tabs("set") + viewSet();
    if (p1 === "access" && main()) return hero() + tabs("access") + viewAccess();
    return hero() + tabs("") + viewChats();
  }
  function viewChats() {
    var q = Z.q.toLowerCase(), list = Z.chats.filter(function (c) { return !q || [nameOf(c), c.phone, c.last].join(" ").toLowerCase().indexOf(q) >= 0; });
    if (main() && Z.keys && !(Z.keys.phoneId && Z.keys.token)) return '<div class="card empty"><b>Not connected yet</b>Open ⚙️ Connection and paste the details from Meta (developers.facebook.com → your app → WhatsApp → API Setup).<br><a class="btn primary" style="margin-top:10px" href="#/wa/set">⚙️ Connect WhatsApp</a></div>';
    return '<input type="search" class="wh-search" data-wa-q placeholder="Search name, number, message…" value="' + e(Z.q) + '">' +
      (list.length ? '<div class="card flush list wa-list">' + list.map(function (c) {
        var open = windowLeft(c) > 0;
        return '<a class="item wa-row' + (c.unread ? " unread" : "") + '" href="#/wa/c/' + e(c.id) + '"><span class="avatar wa-av">' + e(A.initials(nameOf(c).replace(/^\+/, "")) || "#") + "</span>" +
          '<div class="main"><b>' + e(nameOf(c)) + (c.customerName ? ' <small class="wa-cu">🏢 customer</small>' : "") + "</b><span>" + (c.lastDir === "out" ? "✓ " : "") + e(c.last || "") + "</span></div>" +
          '<div class="side"><small>' + e(tm(c.lastAt)) + "</small>" + (c.unread ? '<span class="wa-badge">' + c.unread + "</span>" : open ? '<small class="wa-open">● open</small>' : "") + "</div></a>";
      }).join("") + "</div>" : '<div class="card empty"><b>No chats yet</b>Messages your customers send to the company WhatsApp show here. Start one with ✏️ New message.</div>');
  }
  function bubble(m) {
    var st = m.dir === "out" ? (m.status === "read" ? '<i class="wa-tk read">✓✓</i>' : m.status === "delivered" ? '<i class="wa-tk">✓✓</i>' : m.status === "failed" ? '<i class="wa-tk bad">✕</i>' : '<i class="wa-tk">✓</i>') : "";
    var file = m.type === "document" || m.type === "image" || m.type === "video" || m.type === "audio" || m.type === "sticker" ?
      (m.dir === "in" && m.mediaId ? '<button class="wa-file" data-wa-media="' + e(m.mediaId) + '" data-mime="' + e(m.mime || "") + '" data-fn="' + e(m.fileName || m.type) + '">' + (m.type === "image" ? "🖼️ Photo" : m.type === "audio" ? "🎤 Voice note" : m.type === "video" ? "🎬 Video" : "📄 " + e(m.fileName || "File")) + " · open</button>"
        : '<div class="wa-file">📄 ' + e(m.fileName || "File") + "</div>") : "";
    return '<div class="wa-b ' + (m.dir === "out" ? "out" : "in") + (m.auto ? " auto" : "") + '">' + file + (m.text ? '<div class="wa-t">' + e(m.text) + "</div>" : "") +
      '<div class="wa-m">' + (m.auto && !m.byUid ? "🤖 Auto-reply · " : m.dir === "out" && m.byName ? e(m.byName) + " · " : "") + e(tm(m.at)) + " " + st + "</div>" +
      (m.status === "failed" && m.error ? '<div class="wa-er">' + e(m.error) + "</div>" : "") + "</div>";
  }
  function viewChat(id) {
    openChat(id);
    var c = chat(id) || { id: id, phone: id }, ms = Z.msgs[id], left = windowLeft(c);
    var custs = (window.EZWh && EZWh.customers && EZWh.customers()) || [];
    return '<a class="back" href="#/wa">‹ Chats</a><div class="wa-chat card"><div class="wa-ch"><span class="avatar wa-av">' + e(A.initials(nameOf(c).replace(/^\+/, "")) || "#") + '</span><div class="grow"><b>' + e(nameOf(c)) + "</b><small>" + e(pretty(c.phone || id)) + (c.name && c.customerName ? " · " + e(c.name) : "") + "</small></div>" +
      '<a class="btn small" href="https://wa.me/' + e(digits(c.phone || id)) + '" target="_blank" rel="noopener">↗</a></div>' +
      (custs.length ? '<div class="wa-link"><label>🏢 Customer</label><select data-wa-cust="' + e(id) + '" data-nosearch><option value="">— not linked —</option>' + custs.slice().sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); }).map(function (x) { return '<option value="' + e(x.id) + '"' + (c.customerId === x.id ? " selected" : "") + ">" + e(x.name) + "</option>"; }).join("") + "</select></div>" : "") +
      '<div class="wa-msgs">' + (ms ? (ms.length ? ms.map(bubble).join("") : '<p class="sub" style="text-align:center">No messages yet.</p>') : '<p class="sub" style="text-align:center">Loading…</p>') + "</div>" +
      '<div class="wa-win ' + (left > 0 ? "ok" : "no") + '">' + (left > 0 ? "● Reply window open · " + Math.max(1, Math.round(left / 3600000)) + " h left (free replies)" : "⏳ More than 24 h since their last message – WhatsApp allows only approved templates. Ask them to message first.") + "</div>" +
      '<div class="wa-comp"><label class="btn small wa-att" title="Send a file">📎<input type="file" data-wa-file="' + e(id) + '" accept="application/pdf,image/*,.xlsx,.docx" hidden></label><textarea rows="1" data-wa-text="' + e(id) + '" placeholder="Type a message">' + e(Z.draft[id] || "") + '</textarea><button class="btn primary wa-send" data-wa-send="' + e(id) + '">➤</button></div></div>';
  }
  function viewNew() {
    var custs = ((window.EZWh && EZWh.customers && EZWh.customers()) || []).filter(function (c) { return c.phone; });
    return '<div class="card stack"><div class="field"><label>Customer (optional)</label><select id="wa-nc" data-nosearch><option value="">— type a number below —</option>' +
      custs.map(function (c) { return '<option value="' + e(c.phone) + '">' + e(c.name) + " · " + e(c.phone) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label>WhatsApp number (with country code)</label><input id="wa-nn" inputmode="tel" placeholder="965 5xxx xxxx"></div>' +
      '<div class="field"><label>Message</label><textarea id="wa-nt" rows="3" placeholder="Hello, this is EZ Storage…"></textarea></div>' +
      '<p class="sub" style="margin:0;font-size:12.5px">WhatsApp rule: a free message goes only if this person wrote to us in the last 24 hours. For a first contact use <b>Send the test template</b> (Hello World) – later your own approved template.</p>' +
      '<div class="btn-row"><button class="btn" id="wa-ntpl">🧪 Send the test template</button><button class="btn primary" id="wa-ngo">Send message</button></div></div>';
  }
  function viewSet() {
    var k = Z.keys;
    if (!k) return '<div class="card empty">Loading…</div>';
    var f = function (id, lbl, v, extra) { return '<div class="field"><label for="' + id + '">' + lbl + '</label><input id="' + id + '" value="' + e(v || "") + '"' + (extra || "") + "></div>"; };
    var copy = function (lbl, v) { return '<div class="field"><label>' + lbl + '</label><div class="wh-cust"><input readonly value="' + e(v) + '"><button type="button" class="btn small" data-wa-copy="' + e(v) + '">Copy</button></div></div>'; };
    return '<div class="card stack"><h3 style="margin:0">1 · From Meta (developers.facebook.com → your app → WhatsApp → API Setup)</h3>' +
      '<div class="grid2">' + f("wa-pid", "Phone number ID", k.phoneId, ' inputmode="numeric" autocomplete="off" name="ez-wa-pid"') + f("wa-wid", "WhatsApp Business Account ID", k.wabaId, ' inputmode="numeric" autocomplete="off" name="ez-wa-wid"') + "</div>" +
      f("wa-tok", "Access token " + (k.token ? "(saved ✓ – paste only to change)" : "(paste here – never send it in a chat)"), "", ' type="password" autocomplete="new-password" name="ez-wa-tok" placeholder="' + (k.token ? "••••••••" : "EAAG…") + '"') +
      f("wa-sec", "App secret (optional, makes the webhook safer – App settings → Basic)", "", ' type="password" autocomplete="new-password" name="ez-wa-sec" placeholder="' + (k.appSecret ? "saved ✓" : "") + '"') +
      '<div class="btn-row"><button class="btn primary" id="wa-save">Save</button><button class="btn" id="wa-onoff">' + (k.on === false ? "▶ Switch on" : "⏸ Switch off") + "</button></div></div>" +
      '<div class="card stack"><h3 style="margin:0">2 · Webhook (Meta → WhatsApp → Configuration → Edit)</h3><p class="sub" style="margin:0;font-size:12.5px">So customers\' messages come into the app. Paste these two, tap <b>Verify and save</b>, then under Webhook fields turn on <b>messages</b>.</p>' +
      copy("Callback URL", hookUrl()) + (k.verify ? copy("Verify token", k.verify) : '<button class="btn" id="wa-ver">🔑 Make the verify token</button>') + "</div>" +
      '<div class="card stack"><h3 style="margin:0">3 · Test</h3><p class="sub" style="margin:0;font-size:12.5px">Meta\'s test number can only send to numbers on its list (API Setup → To → Manage phone number list). Add your mobile there first.</p>' +
      f("wa-tn", "Your WhatsApp number", k.testTo || "", ' inputmode="tel" placeholder="965 5xxx xxxx"') + '<button class="btn primary" id="wa-test">📲 Send Hello World</button>' +
      '<p class="sub" style="margin:0;font-size:12.5px">Then reply "Hi" from your phone – it should show in 💬 Chats within seconds. After that, open a goods note → 💬 Send by WhatsApp.</p></div>' +
      '<div class="card stack"><h3 style="margin:0">4 · Automatic reply</h3><label class="tick"><input type="checkbox" id="wa-aon"' + (k.autoOn ? " checked" : "") + "> Answer every new chat automatically (once a day per person)</label>" +
      '<div class="field"><label>Auto-reply text</label><textarea id="wa-atx" rows="4">' + e(k.autoText || "Thank you for contacting EZ Storage. 🙏\nOur team will reply shortly.\nWorking hours: Saturday – Thursday, 8 am – 6 pm.\n\nType STOCK for your goods in our warehouse, LAST for your last goods notes.") + "</textarea></div>" +
      '<h3 style="margin:6px 0 0">5 · Automatic for customers</h3>' +
      '<label class="tick"><input type="checkbox" id="wa-non"' + (k.notesOn !== false ? " checked" : "") + "> Send each new Goods IN / OUT note PDF to the customer by itself (only customers ticked on their customer page)</label>" +
      '<label class="tick"><input type="checkbox" id="wa-son"' + (k.stockOn !== false ? " checked" : "") + "> Customers type <b>STOCK</b> (their goods now), <b>LAST</b> (last notes) or <b>MENU</b> – the app answers</label>" +
      '<h3 style="margin:6px 0 0">6 · Document template (needed for automatic notes)</h3><p class="sub" style="margin:0;font-size:12.5px">WhatsApp lets a business start a chat only with an approved template. Make it once in Meta (WhatsApp Manager → Message templates → Create): category <b>Utility</b>, name <b>ez_document</b>, language English, header <b>Document</b>, body:<br><i>Dear {{1}}, please find attached {{2}} dated {{3}}. Thank you – EZ Storage.</i><br>When Meta approves it, type the name here. Within 24 h of the customer\'s own message the note goes as a normal message with the full text.</p>' +
      '<div class="grid2">' + f("wa-tpl", "Template name", k.tplDoc, ' placeholder="ez_document"') + f("wa-tpll", "Language code", k.tplLang || "en", "") + "</div>" +
      '<button class="btn primary" id="wa-save2">Save</button></div>';
  }
  function viewAccess() {
    var acc = Z.acc || { uids: [] }, users = (A.st.users || []).filter(function (u) { return u.active !== false && !u.pending && u.uid !== me().uid; })
      .sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    return '<div class="card stack"><p class="sub" style="margin:0">Tick who may read and answer the company WhatsApp (and send goods notes by WhatsApp). Only you change this.</p>' +
      '<div class="list">' + users.map(function (u) { return '<label class="item tick"><input type="checkbox" data-wa-acc="' + e(u.uid) + '"' + ((acc.uids || []).indexOf(u.uid) >= 0 ? " checked" : "") + "> " + e(u.name || u.email) + ' <small class="sub">' + e(A.roleOf ? A.roleOf(u) : u.role) + "</small></label>"; }).join("") + "</div></div>";
  }

  /* ---------- sending ---------- */
  function blobB64(blob) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(",")[1] || ""); }; r.onerror = rej; r.readAsDataURL(blob); }); }
  function sendText(to, text, btn) {
    if (!text.trim()) return;
    if (btn) btn.disabled = true;
    return call({ op: "text", to: to, text: text }).then(function () { Z.draft[to] = ""; var t = document.querySelector('[data-wa-text="' + to + '"]'); if (t) t.value = ""; })
      .catch(function (x) { A.toast(errText(x)); }).then(function () { if (btn) btn.disabled = false; });
  }
  /** o: {to, name, caption, params, ref, fileName, make: () => Promise<Blob>} */
  function sendSheet(o) {
    A = A || window.EZApp;
    A.sheet('<h2>💬 Send by WhatsApp</h2><p class="sub" style="margin:-4px 0 10px">' + e(o.fileName || "") + " – from the company WhatsApp, straight to the customer.</p>" +
      '<div class="stack"><div class="field"><label>WhatsApp number</label><input id="ws-to" inputmode="tel" value="' + e(o.to ? pretty(norm(o.to)) : "") + '" placeholder="965 5xxx xxxx"></div>' +
      '<div class="field"><label>Message with it</label><textarea id="ws-cap" rows="3">' + e(o.caption || "") + "</textarea></div>" +
      '<p class="sub" style="margin:0;font-size:12.5px">' + (Z.keys && Z.keys.tplDoc ? "Sent with your approved template “" + e(Z.keys.tplDoc) + "”." : "Goes through only if this customer wrote to us in the last 24 hours (until a template is approved).") + "</p>" +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="ws-go">Send</button></div></div>', function (el, close) {
      el.querySelector("#ws-go").onclick = function () {
        var to = norm(el.querySelector("#ws-to").value), btn = this;
        if (to.length < 10) { A.toast("Type the number with the country code"); return; }
        btn.disabled = true; btn.textContent = "Sending…";
        Promise.resolve(o.make()).then(blobB64).then(function (b64) {
          return call({ op: "doc", to: to, b64: b64, fileName: o.fileName, mime: "application/pdf", caption: el.querySelector("#ws-cap").value, params: o.params || [], ref: o.ref || "" });
        }).then(function () { close(); A.toast("✅ Sent on WhatsApp"); })
          .catch(function (x) { btn.disabled = false; btn.textContent = "Send"; A.toast(errText(x)); });
      };
    });
  }

  /* ---------- events ---------- */
  document.addEventListener("click", function (ev) {
    if (!A || !location.hash.match(/^#\/wa/)) return;
    var t = ev.target, b;
    if ((b = t.closest("[data-wa-copy]"))) { var v = b.getAttribute("data-wa-copy"); (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(function () { A.toast("Copied"); }, function () { A.toast(v); }); return; }
    if ((b = t.closest("[data-wa-send]"))) { var id = b.getAttribute("data-wa-send"), ta = document.querySelector('[data-wa-text="' + id + '"]'); sendText(id, ta ? ta.value : "", b); return; }
    if ((b = t.closest("[data-wa-media]"))) {
      A.toast("Opening…");
      call({ op: "media", id: b.getAttribute("data-wa-media") }).then(function (r) {
        var url = "data:" + (r.mime || "application/octet-stream") + ";base64," + r.b64;
        if (/^image\//.test(r.mime)) A.photoViewer(url, "WhatsApp photo");
        else fetch(url).then(function (x) { return x.blob(); }).then(function (bl) { A.saveFile(bl, b.getAttribute("data-fn") || "file"); });
      }).catch(function (x) { A.toast(errText(x)); });
      return;
    }
    var k = Z.keys || {}, g = function (s) { var x = document.getElementById(s); return x ? x.value.trim() : ""; };
    function save(o, msg) { o.at = Date.now(); o.by = me().name || ""; return db().collection("wakeys").doc("main").set(o, { merge: true }).then(function () { A.toast(msg || "Saved"); }, function (x) { A.toast(errText(x)); }); }
    if (t.id === "wa-save") { if (/@/.test(g("wa-pid") + g("wa-wid")) || (g("wa-pid") && !/^\d{8,}$/.test(g("wa-pid").trim())) || (g("wa-wid") && !/^\d{8,}$/.test(g("wa-wid").trim()))) return A.toast("The IDs must be long numbers from Meta – the browser filled in an email. Clear the box and paste the ID.", "error"); if (g("wa-tok") && !/^EAA/.test(g("wa-tok").trim())) return A.toast("That is not a Meta access token (it starts with EAA…). The browser may have filled in a saved password – clear the box and paste the token.", "error"); var o = { phoneId: digits(g("wa-pid")), wabaId: digits(g("wa-wid")) }; if (g("wa-tok")) o.token = g("wa-tok"); if (g("wa-sec")) o.appSecret = g("wa-sec"); if (!k.verify) o.verify = rnd(); if (k.on === undefined) o.on = true; save(o, "Saved – now set the webhook (step 2)"); }
    else if (t.id === "wa-onoff") save({ on: k.on === false }, k.on === false ? "WhatsApp switched on" : "WhatsApp switched off");
    else if (t.id === "wa-ver") save({ verify: rnd() }, "Verify token made");
    else if (t.id === "wa-save2") save({ autoOn: document.getElementById("wa-aon").checked, notesOn: document.getElementById("wa-non").checked, stockOn: document.getElementById("wa-son").checked, autoText: g("wa-atx"), tplDoc: g("wa-tpl").replace(/\s+/g, "_").toLowerCase(), tplLang: g("wa-tpll") || "en" });
    else if (t.id === "wa-test") {
      var to = norm(g("wa-tn")); if (to.length < 10) { A.toast("Type your number with the country code"); return; }
      t.disabled = true; t.textContent = "Sending…";
      db().collection("wakeys").doc("main").set({ testTo: to }, { merge: true }).catch(function () {});
      call({ op: "test", to: to }).then(function () { A.toast("✅ Sent – check WhatsApp on your phone"); }).catch(function (x) { A.toast(errText(x)); })
        .then(function () { t.disabled = false; t.textContent = "📲 Send Hello World"; });
    } else if (t.id === "wa-ngo" || t.id === "wa-ntpl") {
      var n = norm(g("wa-nn") || g("wa-nc")); if (n.length < 10) { A.toast("Type the number with the country code"); return; }
      t.disabled = true;
      (t.id === "wa-ntpl" ? call({ op: "test", to: n }) : call({ op: "text", to: n, text: g("wa-nt") }))
        .then(function () { location.hash = "#/wa/c/" + n; }).catch(function (x) { t.disabled = false; A.toast(errText(x)); });
    }
  });
  document.addEventListener("input", function (ev) {
    if (!A) return;
    var t = ev.target;
    if (t.hasAttribute && t.hasAttribute("data-wa-q")) { Z.q = t.value; var p = t.selectionStart; A.refresh(); var n = document.querySelector("[data-wa-q]"); if (n) { n.focus(); try { n.setSelectionRange(p, p); } catch (x) {} } }
    else if (t.hasAttribute && t.hasAttribute("data-wa-text")) Z.draft[t.getAttribute("data-wa-text")] = t.value;
  });
  document.addEventListener("change", function (ev) {
    if (!A) return;
    var t = ev.target;
    if (t.id === "wa-nc") { var nn = document.getElementById("wa-nn"); if (nn) nn.value = t.value; }
    else if (t.hasAttribute("data-wa-acc")) {
      var uids = Array.prototype.filter.call(document.querySelectorAll("[data-wa-acc]"), function (x) { return x.checked; }).map(function (x) { return x.getAttribute("data-wa-acc"); });
      var names = {}; (A.st.users || []).forEach(function (u) { if (uids.indexOf(u.uid) >= 0) names[u.uid] = u.name || ""; });
      db().collection("wacfg").doc("main").set({ uids: uids, names: names, at: Date.now(), by: me().name || "" }).then(function () { A.toast("Saved"); }, function (x) { A.toast(errText(x)); });
    } else if (t.hasAttribute("data-wa-cust")) {
      var cid = t.value, cu = ((window.EZWh && EZWh.customers()) || []).filter(function (x) { return x.id === cid; })[0];
      db().collection("wachats").doc(t.getAttribute("data-wa-cust")).update({ customerId: cid, customerName: cu ? cu.name : "" }).then(function () { A.toast(cid ? "Linked to " + cu.name : "Unlinked"); }, function (x) { A.toast(errText(x)); });
    } else if (t.hasAttribute("data-wa-file")) {
      var f = t.files && t.files[0], to = t.getAttribute("data-wa-file"); t.value = "";
      if (!f) return;
      if (f.size > 15 * 1024 * 1024) { A.toast("Too big for WhatsApp"); return; }
      A.toast("Sending " + f.name + "…");
      blobB64(f).then(function (b64) { return call({ op: "doc", to: to, b64: b64, fileName: f.name, mime: f.type || "application/octet-stream", caption: "" }); })
        .then(function () { A.toast("✅ Sent"); }, function (x) { A.toast(errText(x)); });
    }
  });
  document.addEventListener("keydown", function (ev) {
    var t = ev.target;
    if (ev.key === "Enter" && !ev.shiftKey && t.hasAttribute && t.hasAttribute("data-wa-text") && window.matchMedia("(pointer: fine)").matches) { ev.preventDefault(); sendText(t.getAttribute("data-wa-text"), t.value); }
  });

  window.EZWa = { can: function () { A = A || window.EZApp; return !!A && can() && !!(Z.keys === null || !main() || (Z.keys.phoneId && Z.keys.token)); }, sendSheet: sendSheet };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { wa: function (parts) { A = window.EZApp; return view(parts || []); } },
    menu: function () {
      A = window.EZApp; start();
      return can() ? [{ href: "#/wa", label: "WhatsApp" + (unread() ? " (" + unread() + ")" : ""), icon: A.ICON.list, note: "💬 Company WhatsApp – chats, auto-reply, send goods notes" }] : [];
    },
    subscribe: function (st, add) { A = window.EZApp; Z.uid = ""; stop(); start(); add(function () { stop(); Z.uid = ""; Z.acc = null; }); },
    holdRefresh: function () { var a = document.activeElement; return !!(a && a.hasAttribute && a.hasAttribute("data-wa-text")); }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
