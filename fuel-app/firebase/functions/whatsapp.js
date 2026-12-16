/*
 * EZ-STORAGES ↔ WhatsApp Business Platform (Meta Cloud API) – 8.9.91
 *
 * No other app in between: the EZ app talks to Meta's Graph API directly.
 *  - wakeys/main {phoneId, wabaId, token, verify, appSecret, on, autoOn, autoText, tplDoc, tplLang} – written by the main owner only
 *    (App settings → WhatsApp). The token never leaves Firestore / this server.
 *  - waHook (HTTPS): Meta's webhook. GET = verification (hub.verify_token == wakeys/main.verify), POST = new messages + delivery status.
 *    Messages → wachats/{waId} (one per customer number) and wamsgs/{id}; optional auto-reply once per 24 h; ping to the inbox people.
 *  - whatsapp (callable): send text / a document (PDF from the app) / the hello_world test; mark a chat read. Main owner or the
 *    people on the inbox's access list (wacfg/main.uids).
 *  - 8.9.92: op "note" (any warehouse person, right after saving a goods note): the PDF goes to the customer's WhatsApp by itself when the
 *    customer is ticked "waAuto" (customers/{id}.waPhone or phone) and wakeys/main.notesOn != false; once per note (waauto/{noteId}).
 *    Customers who write STOCK / LAST / MENU get their stock / last goods notes / the menu (wakeys/main.stockOn != false).
 *    Messages typed on the phone's WhatsApp Business app (coexistence) come in as smb_message_echoes and are kept as "out" messages.
 */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const crypto = require("crypto");
const { FieldValue } = require("firebase-admin/firestore");

const GRAPH = "https://graph.facebook.com/v21.0/";
const S = (v, n) => String(v == null ? "" : v).trim().slice(0, n || 4000);
const digits = (s) => String(s || "").replace(/\D/g, "");
const DAY = 24 * 3600 * 1000;

function db() { if (!admin.apps.length) admin.initializeApp(); return admin.firestore(); }
async function config() { const d = await db().collection("wakeys").doc("main").get(); return d.exists ? d.data() : {}; }

/** Kuwait numbers typed without the country code (8 digits) get 965. */
function normNum(s) {
  let d = digits(s);
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 8) d = "965" + d;
  return d;
}

/** Who may use the inbox: the main owner, or a uid on wacfg/main.uids (active). */
async function allowed(uid) {
  if (!uid) return false;
  const o = await db().collection("owner").doc("main").get();
  if (o.exists && o.data().uid === uid) return true;
  const c = await db().collection("wacfg").doc("main").get();
  if (!c.exists || (c.data().uids || []).indexOf(uid) < 0) return false;
  const u = await db().collection("users").doc(uid).get();
  return u.exists && u.data().active === true;
}
async function team() {
  const out = [];
  const o = await db().collection("owner").doc("main").get();
  if (o.exists && o.data().uid) out.push(o.data().uid);
  const c = await db().collection("wacfg").doc("main").get();
  if (c.exists) (c.data().uids || []).forEach((u) => { if (out.indexOf(u) < 0) out.push(u); });
  return out;
}

/** One Graph API call. Returns {ok, status, json}. */
async function graph(cfg, path, body, fetchFn) {
  const f = fetchFn || fetch;
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const r = await f(GRAPH + path, {
    method: "POST",
    headers: Object.assign({ Authorization: "Bearer " + cfg.token }, isForm ? {} : { "Content-Type": "application/json" }),
    body: isForm ? body : JSON.stringify(body)
  });
  let json = {};
  try { json = await r.json(); } catch (x) { json = {}; }
  return { ok: r.ok, status: r.status, json };
}
function graphErr(r) {
  const e = (r.json && r.json.error) || {};
  const code = e.code || r.status;
  let msg = e.error_user_msg || e.message || ("WhatsApp answered " + r.status);
  if (code === 131047 || /re-engagement|24 hours/i.test(msg)) msg = "More than 24 hours since the customer's last message – WhatsApp only allows an approved template now. Ask them to send a message first, or set a template in App settings → WhatsApp.";
  else if (code === 190 || r.status === 401) msg = "The WhatsApp access token is wrong or has expired – paste a new one in App settings → WhatsApp.";
  else if (code === 131030) msg = "This number is not on the test list – add it in Meta (WhatsApp → API Setup → To → Manage phone number list).";
  return new functions.https.HttpsError("failed-precondition", msg);
}

/** Saves an outgoing / incoming message and updates its chat. */
async function store(waId, msg, chatFields) {
  const now = Date.now();
  const ref = db().collection("wamsgs").doc();
  await ref.set(Object.assign({ chat: waId, at: now }, msg));
  await db().collection("wachats").doc(waId).set(Object.assign({ phone: waId, last: S(msg.text || msg.fileName || msg.type, 140), lastAt: now, lastDir: msg.dir }, chatFields || {}), { merge: true });
  return ref.id;
}

/** Customer of this number (warehouse customers' phone), for the inbox. */
async function custOf(waId) {
  const tail = waId.slice(-8);
  const q = await db().collection("customers").limit(800).get();
  let hit = null;
  q.forEach((d) => { const c = d.data(); if (!hit && tail.length === 8 && (digits(c.waPhone).slice(-8) === tail || digits(c.phone).slice(-8) === tail)) hit = { id: d.id, name: c.name || "" }; });
  return hit;
}

// ---------------------------------------------------------------- webhook (Meta → us)

function sigOk(req, secret) {
  if (!secret) return true; // optional until the owner pastes the App secret
  const sig = String(req.get("x-hub-signature-256") || "");
  const want = "sha256=" + crypto.createHmac("sha256", secret).update(req.rawBody || Buffer.from(JSON.stringify(req.body || {}))).digest("hex");
  const a = Buffer.from(sig), b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function hook(req, res, fetchFn) {
  const cfg = await config();
  if (req.method === "GET") {
    const q = req.query || {};
    if (q["hub.mode"] === "subscribe" && cfg.verify && q["hub.verify_token"] === cfg.verify) return res.status(200).send(String(q["hub.challenge"] || ""));
    return res.status(403).send("Forbidden");
  }
  if (req.method !== "POST") return res.status(405).send("POST only");
  if (!sigOk(req, cfg.appSecret)) return res.status(401).send("Bad signature");
  const body = req.body || {};
  for (const ent of body.entry || []) {
    for (const ch of ent.changes || []) {
      const v = ch.value || {};
      if (cfg.phoneId && v.metadata && v.metadata.phone_number_id && String(v.metadata.phone_number_id) !== String(cfg.phoneId)) continue;
      const names = {};
      (v.contacts || []).forEach((c) => { names[c.wa_id] = (c.profile && c.profile.name) || ""; });
      for (const m of v.messages || []) await incoming(cfg, m, names[m.from] || "", fetchFn);
      for (const s of v.statuses || []) await status(s);
      for (const m of v.message_echoes || []) await echo(m);
    }
  }
  return res.status(200).send("OK");
}

async function incoming(cfg, m, name, fetchFn) {
  const waId = digits(m.from);
  if (!waId) return;
  const dup = await db().collection("wamsgs").where("waMsgId", "==", m.id).limit(1).get();
  if (!dup.empty) return; // Meta may send the same message twice
  const t = m.type;
  let text = "", mediaId = "", fileName = "", mime = "";
  if (t === "text") text = (m.text && m.text.body) || "";
  else if (t === "button") text = (m.button && m.button.text) || "";
  else if (t === "interactive") text = (m.interactive && ((m.interactive.button_reply || {}).title || (m.interactive.list_reply || {}).title)) || "";
  else if (t === "location") text = "📍 Location " + (m.location.latitude + "," + m.location.longitude) + (m.location.name ? " · " + m.location.name : "");
  else if (m[t] && m[t].id) { mediaId = m[t].id; mime = m[t].mime_type || ""; fileName = m[t].filename || ""; text = m[t].caption || ""; }
  const chatRef = db().collection("wachats").doc(waId);
  const before = await chatRef.get();
  const prev = before.exists ? before.data() : {};
  const cust = prev.customerId ? null : await custOf(waId);
  await store(waId, { dir: "in", type: t, text: S(text), mediaId, mime, fileName, waMsgId: m.id, waTs: Number(m.timestamp || 0) * 1000 },
    Object.assign({ name: name || prev.name || "", lastIn: Date.now(), unread: FieldValue.increment(1) }, cust ? { customerId: cust.id, customerName: cust.name } : {}));
  // tell the inbox people
  const to = await team();
  const item = { at: Date.now(), byUid: "_whatsapp", byName: "WhatsApp", title: "💬 WhatsApp: " + (prev.customerName || (cust && cust.name) || name || "+" + waId),
    body: S(text || ("[" + t + "]"), 120), href: "#/wa/c/" + waId };
  for (const u of to) await db().collection("ping").doc(u).set({ items: FieldValue.arrayUnion(item), at: Date.now() }, { merge: true }).catch(() => {});
  // 8.9.92: STOCK / LAST / MENU – answered by the app (inside the 24 h window, so plain text is free)
  const kw = keyword(text);
  if (kw && cfg.on !== false && cfg.stockOn !== false && cfg.phoneId && cfg.token) {
    const cid = prev.customerId || (cust && cust.id) || "", cname = prev.customerName || (cust && cust.name) || "";
    const reply = kw === "menu" ? menuText() : !cid ? "This number is not linked to a customer account yet. Please contact EZ Storage and we will set it up. 🙏"
      : kw === "stock" ? await stockText(cid, cname) : await lastText(cid, cname);
    const r = await graph(cfg, cfg.phoneId + "/messages", { messaging_product: "whatsapp", to: waId, type: "text", text: { body: reply } }, fetchFn).catch(() => ({ ok: false }));
    if (r.ok) await store(waId, { dir: "out", type: "text", text: reply, auto: true, waMsgId: ((r.json.messages || [])[0] || {}).id || "", status: "sent", byName: "Auto-reply" }, { autoAt: Date.now() });
    return;
  }
  // auto-reply once a day per chat
  if (cfg.on !== false && cfg.autoOn && S(cfg.autoText) && (!prev.autoAt || Date.now() - prev.autoAt > DAY)) {
    const r = await graph(cfg, cfg.phoneId + "/messages", { messaging_product: "whatsapp", to: waId, type: "text", text: { body: S(cfg.autoText) } }, fetchFn).catch(() => ({ ok: false }));
    if (r.ok) {
      await store(waId, { dir: "out", type: "text", text: S(cfg.autoText), auto: true, waMsgId: ((r.json.messages || [])[0] || {}).id || "", status: "sent", byName: "Auto-reply" }, { autoAt: Date.now() });
    }
  }
}

// ---------------------------------------------------------------- 8.9.92 customer self-service: STOCK / LAST / MENU

function keyword(t) {
  const w = String(t || "").trim().toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").trim();
  if (/^(stock|balance|my stock|stock report|رصيد|المخزون|مخزون|الرصيد)$/.test(w)) return "stock";
  if (/^(last|notes|last notes|movement|movements|اخر|آخر)$/.test(w)) return "last";
  if (/^(menu|help|options|قائمة|القائمة|مساعدة)$/.test(w)) return "menu";
  return "";
}
function menuText() {
  return "EZ Storage – WhatsApp service 📦\n\nType:\n• STOCK – your goods in our warehouse now\n• LAST – your last goods IN / OUT notes\n• MENU – this list\n\nOr just write your message – our team will reply.";
}
const n3 = (x) => (Math.round((Number(x) || 0) * 1000) / 1000).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const nq = (x) => { const v = Math.round((Number(x) || 0) * 100) / 100; return v.toLocaleString("en-US"); };
const PK = { pallet: "pallets", box: "boxes", carton: "cartons", pcs: "pcs", pq: "pcs", bag: "bags", drum: "drums", roll: "rolls", crate: "crates", bundle: "bundles", cs: "cartons", cm: "cartons", cl: "cartons", c20: "x 20ft containers", c40: "x 40ft containers", other: "" };
/** 4.5 boxes of 4 → "4 + 2 pcs" */
function fq(q, per, pk) {
  if (per > 1) { const w = Math.floor(q + 1e-9), l = Math.round((q - w) * per); if (l > 0) return nq(w) + " " + pk + " + " + l + " pcs"; }
  return (nq(q) + " " + pk).trim();
}
function units(it) { const per = Number(it.per) || 0; return (Number(it.qty) || 0) + (per > 1 && Number(it.loose) > 0 ? Number(it.loose) / per : 0); }
function baseKey(it) {
  if (it.stk) return String(it.stk).split("~exp:")[0];
  const norm = (x) => String(x || "").trim().toLowerCase().replace(/\s+/g, " ");
  return it.sku ? "sku:" + norm(it.sku) : norm(it.desc) + "|" + (it.pkg || "");
}
/** The customer's goods now: every goods IN minus every goods OUT (moves between shelves / warehouses don't change the total). */
async function stockItems(cid) {
  const q = await db().collection("whmoves").where("customerId", "==", cid).get();
  const map = {};
  q.forEach((d) => {
    const m = d.data(), sg = m.type === "in" ? 1 : m.type === "out" ? -1 : 0;
    if (!sg || m.status === "cancelled") return;
    (m.items || []).forEach((it) => {
      const k = baseKey(it);
      const b = map[k] || (map[k] = { desc: "", pkg: it.pkg || "", per: 0, qty: 0, cbm: 0, first: "" });
      if (Number(it.per) > 1) b.per = Number(it.per);
      if (sg > 0 && !b.desc) b.desc = it.desc || "";
      if (!b.desc) b.desc = it.desc || "";
      b.qty += sg * units(it);
      b.cbm += sg * (Number(it.cbm) || 0);
      if (sg > 0 && m.date && (!b.first || m.date < b.first)) b.first = m.date;
    });
  });
  return Object.values(map).filter((b) => b.qty > 1e-6).sort((a, b) => b.cbm - a.cbm);
}
async function stockText(cid, name) {
  const list = await stockItems(cid);
  const today = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10).split("-").reverse().join("/");
  if (!list.length) return "📦 " + (name || "Your") + " – stock on " + today + "\n\nNo goods in store now.\n\nEZ Storage";
  const tc = list.reduce((a, b) => a + b.cbm, 0);
  const lines = list.slice(0, 30).map((b, i) => (i + 1) + ". " + (b.desc || "Item") + " – " + fq(b.qty, b.per, PK[b.pkg] || b.pkg || "") + " · " + n3(b.cbm) + " CBM");
  return "📦 " + (name || "Your") + " – stock on " + today + "\n\n" + lines.join("\n") + (list.length > 30 ? "\n… and " + (list.length - 30) + " more items" : "") +
    "\n\nTotal: " + list.length + " items · " + n3(tc) + " CBM\n\nFor the full PDF report just ask us. – EZ Storage";
}
async function lastText(cid, name) {
  const q = await db().collection("whmoves").where("customerId", "==", cid).get();
  const l = q.docs.map((d) => d.data()).filter((m) => m.status !== "cancelled").sort((a, b) => String(b.date + (b.time || "")).localeCompare(a.date + (a.time || ""))).slice(0, 5);
  if (!l.length) return "No goods notes yet for " + (name || "your account") + ". – EZ Storage";
  return "🧾 " + (name || "Your") + " – last goods notes\n\n" + l.map((m) => (m.type === "in" ? "📥 IN " : "📤 OUT ") + (m.no || "") + " · " + String(m.date || "").split("-").reverse().join("/") +
    " · " + nq((m.totals || {}).qty) + " pcs · " + n3((m.totals || {}).cbm) + " CBM" + (m.warehouseName ? " · " + m.warehouseName : "")).join("\n") + "\n\nType STOCK for your goods now. – EZ Storage";
}

/** A message typed on the phone's WhatsApp Business app (coexistence) – kept in the chat as ours. */
async function echo(m) {
  const waId = digits(m.to);
  if (!waId || !m.id) return;
  const dup = await db().collection("wamsgs").where("waMsgId", "==", m.id).limit(1).get();
  if (!dup.empty) return;
  const t = m.type;
  let text = "", fileName = "";
  if (t === "text") text = (m.text && m.text.body) || "";
  else if (m[t]) { text = m[t].caption || ""; fileName = m[t].filename || ""; }
  await store(waId, { dir: "out", type: t, text: S(text), fileName, waMsgId: m.id, status: "sent", byName: "📱 Phone", phone: true }, {});
}

async function status(s) {
  const q = await db().collection("wamsgs").where("waMsgId", "==", s.id).limit(1).get();
  if (q.empty) return;
  const order = { sent: 1, delivered: 2, read: 3, failed: 4 };
  const cur = q.docs[0].data().status;
  if ((order[s.status] || 0) <= (order[cur] || 0) && s.status !== "failed") return;
  const err = (s.errors || [])[0];
  await q.docs[0].ref.set({ status: s.status, statusAt: Date.now(), error: err ? S(err.title || err.message, 200) : "" }, { merge: true });
}

// ---------------------------------------------------------------- callable (app → WhatsApp)

/** Uploads a file and sends it. Within 24 h of the customer's last message: a normal document with the caption (free);
 *  otherwise the approved template (document header + body values) when one is set. Returns the message id. */
async function sendDoc(cfg, to, o, by, fetchFn) {
  const buf = o.buf;
  if (!buf || !buf.length) throw new functions.https.HttpsError("invalid-argument", "No file.");
  if (buf.length > 15 * 1024 * 1024) throw new functions.https.HttpsError("invalid-argument", "The file is too big for WhatsApp.");
  const mime = o.mime || "application/pdf", fileName = o.fileName || "document.pdf", caption = S(o.caption, 1000);
  const fd = new FormData();
  fd.append("messaging_product", "whatsapp");
  fd.append("type", mime);
  fd.append("file", new Blob([buf], { type: mime }), fileName);
  const up = await graph(cfg, cfg.phoneId + "/media", fd, fetchFn);
  if (!up.ok || !up.json.id) throw graphErr(up);
  const ch = await db().collection("wachats").doc(to).get();
  const open = ch.exists && ch.data().lastIn && Date.now() - ch.data().lastIn < DAY - 60000;
  const useTpl = !!cfg.tplDoc && !open;
  const body = useTpl
    ? { messaging_product: "whatsapp", to, type: "template", template: { name: cfg.tplDoc, language: { code: cfg.tplLang || "en" }, components: [
        { type: "header", parameters: [{ type: "document", document: { id: up.json.id, filename: fileName } }] },
        { type: "body", parameters: (o.params || []).slice(0, 10).map((p) => ({ type: "text", text: S(p, 300) || "-" })) }] } }
    : { messaging_product: "whatsapp", to, type: "document", document: { id: up.json.id, filename: fileName, caption } };
  const r = await graph(cfg, cfg.phoneId + "/messages", body, fetchFn);
  if (!r.ok) throw graphErr(r);
  const id = ((r.json.messages || [])[0] || {}).id || "";
  await store(to, Object.assign({ dir: "out", type: "document", text: caption, fileName, mime, mediaId: up.json.id, ref: S(o.ref, 80), tpl: useTpl ? cfg.tplDoc : "", waMsgId: id, status: "sent" }, by), by.auto ? {} : { unread: 0 });
  return id;
}

/** 8.9.92: a goods note's PDF goes to the customer by itself, right after it is saved (any warehouse person; once per note). */
async function autoNote(uid, data, fetchFn) {
  const u = await db().collection("users").doc(uid).get();
  const ud = u.exists ? u.data() : {};
  const o = await db().collection("owner").doc("main").get();
  const isOwner = o.exists && (o.data().uid === uid || (o.data().co || []).indexOf(uid) >= 0);
  if (!isOwner && !(ud.active === true && (["supervisor", "manager", "admin"].indexOf(ud.role) >= 0 || ud.wh === true))) throw new functions.https.HttpsError("permission-denied", "Not allowed.");
  const cfg = await config();
  if (!cfg.phoneId || !cfg.token || cfg.on === false || cfg.notesOn === false) return { skipped: "off" };
  const noteId = S(data.noteId, 60);
  const ns = noteId ? await db().collection("whmoves").doc(noteId).get() : null;
  if (!ns || !ns.exists) throw new functions.https.HttpsError("not-found", "Note not found.");
  const m = ns.data();
  if (!m.customerId) return { skipped: "no-customer" };
  const cs = await db().collection("customers").doc(m.customerId).get();
  const c = cs.exists ? cs.data() : {};
  if (c.waAuto !== true) return { skipped: "not-ticked" };
  const to = normNum(c.waPhone || c.phone);
  if (to.length < 10) return { skipped: "no-number" };
  const lock = db().collection("waauto").doc(noteId);
  try { await lock.create({ noteId, no: m.no || "", to, at: Date.now(), byUid: uid, state: "sending" }); } catch (x) { return { skipped: "already-sent" }; }
  const isIn = m.type === "in", dt = String(m.date || "").split("-").reverse().join("/");
  const kind = (isIn ? "goods received note " : "delivery note ") + (m.no || "");
  const caption = "Dear " + (m.customerName || c.name || "customer") + ",\n" + (isIn ? "📥 Goods received" : "📤 Goods delivered") + " – " + (m.no || "") + " dated " + dt +
    (m.warehouseName ? " (" + m.warehouseName + ")" : "") + ".\n" + nq((m.totals || {}).qty) + " pcs · " + n3((m.totals || {}).cbm) + " CBM.\nPlease find the note attached.\n\nType STOCK for your goods now.\nEZ Storage";
  try {
    const id = await sendDoc(cfg, to, { buf: Buffer.from(String(data.b64 || ""), "base64"), fileName: S(data.fileName, 120) || (m.no || "note") + ".pdf", caption,
      params: [m.customerName || c.name || "customer", kind, dt], ref: m.no || "" }, { byUid: uid, byName: "🤖 Auto · " + (ud.name || ""), auto: true }, fetchFn);
    await lock.set({ state: "sent", waMsgId: id, sentAt: Date.now() }, { merge: true });
    return { ok: true, to };
  } catch (x) {
    await lock.set({ state: "error", error: S(x.message, 300) }, { merge: true });
    return { ok: false, to, error: x.message };
  }
}

async function call(uid, data, fetchFn) {
  if (!uid) throw new functions.https.HttpsError("unauthenticated", "Please sign in again.");
  if (data && data.op === "note") return autoNote(uid, data, fetchFn);
  if (!(await allowed(uid))) throw new functions.https.HttpsError("permission-denied", "Only the owner and the people he allows use WhatsApp.");
  const cfg = await config();
  const op = data && data.op;
  const me = await db().collection("users").doc(uid).get();
  const byName = me.exists ? me.data().name || "" : "";
  if (op === "read") { await db().collection("wachats").doc(digits(data.to)).set({ unread: 0 }, { merge: true }); return { ok: true }; }
  if (!cfg.phoneId || !cfg.token) throw new functions.https.HttpsError("failed-precondition", "WhatsApp is not connected yet – App settings → WhatsApp.");
  if (cfg.on === false) throw new functions.https.HttpsError("failed-precondition", "WhatsApp is switched off in App settings.");
  const to = normNum(data.to);
  if (op !== "media" && to.length < 10) throw new functions.https.HttpsError("invalid-argument", "Type the number with the country code, e.g. 965 5xxx xxxx.");
  const msgId = (r) => ((r.json.messages || [])[0] || {}).id || "";

  if (op === "test") {
    const r = await graph(cfg, cfg.phoneId + "/messages", { messaging_product: "whatsapp", to, type: "template", template: { name: "hello_world", language: { code: "en_US" } } }, fetchFn);
    if (!r.ok) throw graphErr(r);
    await store(to, { dir: "out", type: "template", text: "Hello World (test template)", waMsgId: msgId(r), status: "sent", byUid: uid, byName });
    return { ok: true, id: msgId(r) };
  }
  if (op === "text") {
    const text = S(data.text);
    if (!text) throw new functions.https.HttpsError("invalid-argument", "Type a message.");
    const r = await graph(cfg, cfg.phoneId + "/messages", { messaging_product: "whatsapp", to, type: "text", text: { body: text, preview_url: true } }, fetchFn);
    if (!r.ok) throw graphErr(r);
    await store(to, { dir: "out", type: "text", text, waMsgId: msgId(r), status: "sent", byUid: uid, byName }, { unread: 0 });
    return { ok: true, id: msgId(r) };
  }
  if (op === "doc") {
    // data: {to, b64, fileName, mime, caption, params: [..] (template body values), ref}
    const buf = Buffer.from(String(data.b64 || ""), "base64");
    const id = await sendDoc(cfg, to, { buf, mime: S(data.mime, 80), fileName: S(data.fileName, 120), caption: S(data.caption, 1000), params: data.params, ref: data.ref }, { byUid: uid, byName }, fetchFn);
    return { ok: true, id };
  }
  if (op === "media") {
    // download a customer's photo / file for the inbox (max ~6 MB, returned as base64)
    const id = S(data.id, 100);
    const meta = await (fetchFn || fetch)(GRAPH + id, { headers: { Authorization: "Bearer " + cfg.token } }).then((r) => r.json());
    if (!meta.url) throw new functions.https.HttpsError("not-found", "WhatsApp no longer has this file (kept 30 days).");
    const r = await (fetchFn || fetch)(meta.url, { headers: { Authorization: "Bearer " + cfg.token } });
    const ab = Buffer.from(await r.arrayBuffer());
    if (ab.length > 6 * 1024 * 1024) throw new functions.https.HttpsError("failed-precondition", "The file is too big to open here.");
    return { mime: meta.mime_type || "", b64: ab.toString("base64") };
  }
  throw new functions.https.HttpsError("invalid-argument", "Unknown op");
}

exports.waHook = functions.https.onRequest((req, res) => hook(req, res).catch(() => res.status(200).send("OK")));
exports.whatsapp = functions.runWith({ memory: "512MB", timeoutSeconds: 60 }).https.onCall((data, ctx) => call(ctx.auth && ctx.auth.uid, data));
exports._wa = { hook, call, normNum, incoming, sigOk, keyword, stockText, lastText };
