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
  q.forEach((d) => { if (!hit && digits(d.data().phone).slice(-8) === tail && tail.length === 8) hit = { id: d.id, name: d.data().name || "" }; });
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
  // auto-reply once a day per chat
  if (cfg.on !== false && cfg.autoOn && S(cfg.autoText) && (!prev.autoAt || Date.now() - prev.autoAt > DAY)) {
    const r = await graph(cfg, cfg.phoneId + "/messages", { messaging_product: "whatsapp", to: waId, type: "text", text: { body: S(cfg.autoText) } }, fetchFn).catch(() => ({ ok: false }));
    if (r.ok) {
      await store(waId, { dir: "out", type: "text", text: S(cfg.autoText), auto: true, waMsgId: ((r.json.messages || [])[0] || {}).id || "", status: "sent", byName: "Auto-reply" }, { autoAt: Date.now() });
    }
  }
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

async function call(uid, data, fetchFn) {
  if (!uid) throw new functions.https.HttpsError("unauthenticated", "Please sign in again.");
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
    if (!buf.length) throw new functions.https.HttpsError("invalid-argument", "No file.");
    if (buf.length > 15 * 1024 * 1024) throw new functions.https.HttpsError("invalid-argument", "The file is too big for WhatsApp.");
    const mime = S(data.mime, 80) || "application/pdf", fileName = S(data.fileName, 120) || "document.pdf";
    const fd = new FormData();
    fd.append("messaging_product", "whatsapp");
    fd.append("type", mime);
    fd.append("file", new Blob([buf], { type: mime }), fileName);
    const up = await graph(cfg, cfg.phoneId + "/media", fd, fetchFn);
    if (!up.ok || !up.json.id) throw graphErr(up);
    const caption = S(data.caption, 1000);
    // with an approved template (document header + body values) it works any time; without one only within 24 h of the customer's message
    const body = cfg.tplDoc
      ? { messaging_product: "whatsapp", to, type: "template", template: { name: cfg.tplDoc, language: { code: cfg.tplLang || "en" }, components: [
          { type: "header", parameters: [{ type: "document", document: { id: up.json.id, filename: fileName } }] },
          { type: "body", parameters: (data.params || []).slice(0, 10).map((p) => ({ type: "text", text: S(p, 300) || "-" })) }] } }
      : { messaging_product: "whatsapp", to, type: "document", document: { id: up.json.id, filename: fileName, caption } };
    const r = await graph(cfg, cfg.phoneId + "/messages", body, fetchFn);
    if (!r.ok) throw graphErr(r);
    await store(to, { dir: "out", type: "document", text: caption, fileName, mime, mediaId: up.json.id, ref: S(data.ref, 80), tpl: cfg.tplDoc || "", waMsgId: msgId(r), status: "sent", byUid: uid, byName }, { unread: 0 });
    return { ok: true, id: msgId(r) };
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
exports._wa = { hook, call, normNum, incoming, sigOk };
