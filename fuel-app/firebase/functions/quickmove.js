/*
 * EZ-STORAGES ↔ QuickMove (8.9.1)
 *
 * Part A – QuickMove → EZ app: QuickMove POSTs a job order (JSON) to the HTTPS function `qmWebhook` with the secret key
 * in the header `x-ez-key` (or `Authorization: Bearer <key>`). The key is made by the main owner in App settings →
 * QuickMove (qmkeys/main.inKey). We create / update the warehouse customer and the job order (`jobs/qm_<id>`, with the
 * expected item lines), so warehouse staff pick it on Goods IN / OUT. Every call is logged in `qmlog`.
 *
 * Part B – EZ app → QuickMove: every goods note linked to a QuickMove job order is put in `qmout/{noteId}` and, once the
 * owner has typed QuickMove's address (qmkeys/main.outUrl), POSTed there as JSON (our own note number = duplicate
 * protection). When QuickMove's real API differs, only `outPayload` / `postOut` change.
 */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const crypto = require("crypto");
const { FieldValue } = require("firebase-admin/firestore");

const S = (v, n) => String(v == null ? "" : v).trim().slice(0, n || 200);
const N = (v) => { const x = parseFloat(String(v == null ? "" : v).replace(/,/g, "")); return isFinite(x) ? x : 0; };
const pick = (o, keys) => { for (const k of keys) { if (o && o[k] != null && o[k] !== "") return o[k]; } return ""; };
const low = (s) => S(s).toLowerCase();

/** Same text, compared in constant time. */
function keyOk(given, want) {
  if (!given || !want) return false;
  const a = Buffer.from(String(given)), b = Buffer.from(String(want));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** QuickMove's job status / type in our words. */
function jobStatus(s) {
  s = low(s);
  if (/cancel|void|reject/.test(s)) return "cancelled";
  if (/close|complete|finish|done|deliver/.test(s)) return "completed";
  if (/receiv|progress|start|work/.test(s)) return "receiving";
  if (/stor/.test(s)) return "storing";
  return "confirmed";
}
function jobType(s) {
  s = low(s);
  if (/stor/.test(s)) return "storage";
  if (/out|deliv|dispatch|release|do\b/.test(s)) return "out";
  if (/in|receiv|grn/.test(s)) return "in";
  return s ? S(s, 30) : "";
}
function storageType(s) {
  s = low(s);
  if (/frozen|freez/.test(s)) return "frozen";
  if (/food|chill|cold/.test(s)) return "food";
  if (/contain|yard/.test(s)) return "container";
  return s ? "general" : "";
}
function pkgOf(s) {
  s = low(s);
  if (/pallet|plt/.test(s)) return "pallet";
  if (/box|ctn|carton/.test(s)) return "box";
  if (/crate/.test(s)) return "crate";
  if (/pcs|piece|nos|ea|unit/.test(s)) return "pcs";
  return s ? "box" : "pallet";
}
function ymd(v) {
  const s = S(v, 40);
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + "-" + m[2] + "-" + m[3];
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/); // day first (Kuwait)
  if (m) return m[3] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2);
  return "";
}

/**
 * Reads QuickMove's message (any of the usual shapes: {customer, jobOrder, lines}, {job: {..., customer, items}},
 * or flat fields) into {cust, job, lines}. Throws when the job order has no id / number.
 */
function parseJob(body) {
  const b = body && typeof body === "object" ? body : {};
  const j = b.jobOrder || b.job_order || b.job || b.data || b;
  const c = b.customer || j.customer || j.organisation || j.organization || {};
  const rawLines = b.lines || b.items || j.lines || j.items || j.details || [];
  const id = S(pick(j, ["id", "jobId", "job_id", "jobOrderId", "job_order_id", "uuid"]) || pick(j, ["jobNo", "job_no", "number", "jobOrderNo", "job_order_no"]), 80);
  const no = S(pick(j, ["jobNo", "job_no", "number", "jobOrderNo", "job_order_no", "code"]) || id, 80);
  if (!id) throw new Error("The job order has no id or number (jobOrder.id / jobOrder.jobNo).");
  const cust = {
    qmId: S(pick(c, ["id", "customerId", "customer_id", "code", "customerCode"]) || pick(j, ["customerId", "customer_id", "customerCode"]), 80),
    code: S(pick(c, ["code", "customerCode", "customer_code"]), 60),
    name: S(pick(c, ["name", "companyName", "company", "company_name"]) || pick(j, ["customerName", "customer_name", "company"]), 160),
    contact: S(pick(c, ["contact", "contactPerson", "contact_person", "contactName"]), 120),
    phone: S(pick(c, ["phone", "mobile", "tel", "telephone"]), 40),
    email: S(pick(c, ["email", "mail"]), 120),
    address: S(pick(c, ["address", "addr"]), 300),
    crNo: S(pick(c, ["crNo", "cr_no", "cr", "commercialRegistration"]), 60)
  };
  if (!cust.name) throw new Error("The job order has no customer name (customer.name).");
  const refs = j.refs || j.references || {};
  const job = {
    qmId: id, jobNo: no,
    jobType: jobType(pick(j, ["type", "jobType", "job_type"])),
    jobStatus: jobStatus(pick(j, ["status", "jobStatus", "job_status"])),
    qmStatus: S(pick(j, ["status", "jobStatus", "job_status"]), 40),
    warehouse: S(pick(j, ["warehouse", "site", "location", "warehouseName"]), 80),
    storageType: storageType(pick(j, ["storageType", "storage_type", "storage"])),
    startDate: ymd(pick(j, ["plannedDate", "planned_date", "date", "startDate", "start_date", "createdAt", "created_at"])),
    containerNo: S(pick(j, ["containerNo", "container_no", "container"]), 40),
    containerSize: S(pick(j, ["containerSize", "container_size"]), 20),
    sealNo: S(pick(j, ["sealNo", "seal_no", "seal"]), 40),
    vehicleNo: S(pick(j, ["vehicleNo", "vehicle_no", "truckNo", "vehicle"]), 40),
    ref: S(pick(refs, ["bl", "do", "po", "customerRef"]) || pick(j, ["customerRef", "customer_ref", "reference", "ref", "blNo", "doNo", "poNo"]), 80),
    remarks: S(pick(j, ["remarks", "notes", "note", "comments"]), 1000)
  };
  const lines = (Array.isArray(rawLines) ? rawLines : []).slice(0, 300).map((l) => {
    const o = {
      sku: S(pick(l, ["sku", "itemCode", "item_code", "code"]), 60),
      barcode: S(pick(l, ["barcode", "ean"]), 60),
      desc: S(pick(l, ["description", "desc", "name", "itemName", "item_name"]), 200),
      pkg: pkgOf(pick(l, ["package", "uom", "unit", "pkg"])),
      qty: N(pick(l, ["quantity", "qty", "expectedQty", "expected_qty"])),
      per: N(pick(l, ["unitsPerPackage", "units_per_package", "per", "pcsPerPkg"])),
      l: N(pick(l, ["length", "l"])), w: N(pick(l, ["width", "w"])), h: N(pick(l, ["height", "h"])),
      cbm: N(pick(l, ["cbm", "volume"])),
      weight: N(pick(l, ["weight", "kg", "grossWeight"])),
      loc: S(pick(l, ["location", "loc", "bin"]), 40).toUpperCase(),
      exp: ymd(pick(l, ["expiry", "expiryDate", "expiry_date", "exp"])),
      qmLineId: S(pick(l, ["id", "lineId", "line_id", "lineNo", "line_no"]), 60)
    };
    if (!o.desc) o.desc = o.sku;
    return o;
  }).filter((o) => o.desc || o.qty);
  return { cust, job, lines };
}

/** Our warehouse customer for QuickMove's customer: same QuickMove id, else same name, else a new one. */
function matchCustomer(list, c) {
  const byId = c.qmId && list.find((x) => x.qmId && x.qmId === c.qmId);
  if (byId) return byId;
  const n = low(c.name);
  return list.find((x) => low(x.name) === n) || null;
}

/** What we send to QuickMove for one goods note (our own note number is the duplicate key). */
function outPayload(noteId, m, job, action) {
  return {
    source: "EZ-STORAGES", action: action || "upsert",
    kind: m.type === "out" ? "outbound" : "inbound", docType: m.type === "out" ? "DO" : "GRN",
    ezNoteId: noteId, ezNoteNo: m.no || "",
    jobOrderId: (job && job.qmId) || String(m.jobId || "").replace(/^qm_/, ""), jobOrderNo: m.jobNo || (job && job.jobNo) || "",
    customerId: (job && job.qmCustId) || "", customerName: m.customerName || "",
    date: m.date || "", time: m.time || "", timeZone: "Asia/Kuwait",
    warehouse: m.warehouseName || m.warehouse || "", vehicleNo: m.vehicleNo || "", containerNo: m.containerNo || "", customerRef: m.customerRef || "",
    lines: (m.items || []).map((it, i) => ({
      lineNo: i + 1, itemCode: it.sku || "", description: it.desc || "", package: it.pkg || "", quantity: N(it.qty), loosePieces: N(it.loose),
      unitsPerPackage: N(it.per), length: N(it.l), width: N(it.w), height: N(it.h), cbm: N(it.cbm),
      palletId: it.pid || "", location: it.loc || "", expiry: it.exp || "", received: it.rcv || "",
      damagedQty: it.dmg ? N(it.dmgQty) : 0, damageType: it.dmg ? it.dmgType || "" : "", damageNote: it.dmg ? it.dmgNote || "" : ""
    })),
    totals: { quantity: N((m.totals || {}).qty), cbm: N((m.totals || {}).cbm), damaged: N((m.totals || {}).dmgQty) },
    notes: m.notes || "", by: m.createdByName || m.staffName || ""
  };
}
function hashOf(o) { return crypto.createHash("sha256").update(JSON.stringify(o)).digest("hex").slice(0, 24); }

/** POSTs to QuickMove; returns {ok, status, body, qmNo}. `fetchFn` can be replaced in tests. */
async function postOut(cfg, payload, fetchFn) {
  const headers = { "Content-Type": "application/json", "Idempotency-Key": payload.ezNoteId + ":" + payload.action };
  if (cfg.outKey) { if (cfg.outHeader && low(cfg.outHeader) !== "authorization") headers[cfg.outHeader] = cfg.outKey; else headers.Authorization = "Bearer " + cfg.outKey; }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await (fetchFn || fetch)(cfg.outUrl, { method: "POST", headers, body: JSON.stringify(payload), signal: ctl.signal });
    const text = await r.text().catch(() => "");
    let j = {};
    try { j = JSON.parse(text); } catch (x) { /* not JSON */ }
    const qmNo = S(pick(j, ["grnNo", "doNo", "number", "no", "id", "reference", "ref"]) || pick(j.data || {}, ["grnNo", "doNo", "number", "no", "id"]), 80);
    return { ok: r.ok, status: r.status, body: S(text, 500), qmNo };
  } catch (x) {
    return { ok: false, status: 0, body: x.name === "AbortError" ? "QuickMove did not answer in 20 seconds" : S(x.message, 300), qmNo: "" };
  } finally { clearTimeout(t); }
}

function db() { return admin.firestore(); }
async function config() { const d = await db().collection("qmkeys").doc("main").get(); return d.exists ? d.data() : {}; }
function log(o) { return db().collection("qmlog").add(Object.assign({ at: Date.now() }, o)).catch(() => {}); }

/** Part A: one job order from QuickMove. Returns [httpStatus, json]. */
async function receive(req) {
  if (req.method !== "POST") return [405, { ok: false, error: "Use POST" }];
  const cfg = await config();
  const given = req.get("x-ez-key") || String(req.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!cfg.inKey || cfg.on === false) return [503, { ok: false, error: "The QuickMove connection is switched off in the EZ app" }];
  if (!keyOk(given, cfg.inKey)) { await log({ dir: "in", ok: false, error: "Wrong or missing key", ip: S(req.ip, 60) }); return [401, { ok: false, error: "Wrong or missing key" }]; }
  let p;
  try { p = parseJob(req.body); } catch (x) { await log({ dir: "in", ok: false, error: x.message }); return [400, { ok: false, error: x.message }]; }
  const now = Date.now();
  // the warehouse customer
  const cs = await db().collection("customers").get();
  const found = matchCustomer(cs.docs.map((d) => Object.assign({ id: d.id }, d.data())), p.cust);
  const cfields = { qmId: p.cust.qmId, qmCode: p.cust.code, updatedAt: now };
  ["contact", "phone", "email", "address", "crNo"].forEach((k) => { if (p.cust[k]) cfields[k] = p.cust[k]; });
  let custId;
  if (found) { custId = found.id; await db().collection("customers").doc(custId).set(cfields, { merge: true }); }
  else {
    const ref = db().collection("customers").doc();
    custId = ref.id;
    await ref.set(Object.assign({ name: p.cust.name, active: true, notes: "From QuickMove", createdAt: now, createdByName: "QuickMove" }, cfields));
  }
  // the job order
  const jobId = "qm_" + p.job.qmId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 100);
  const jref = db().collection("jobs").doc(jobId);
  const before = await jref.get();
  await jref.set(Object.assign({}, p.job, {
    source: "quickmove", company: found ? found.name : p.cust.name, contact: p.cust.contact, phone: p.cust.phone, customerId: custId, qmCustId: p.cust.qmId,
    lines: p.lines, lineCount: p.lines.length, updatedAt: now, receivedAt: now
  }, before.exists ? {} : { createdAt: now }), { merge: true });
  await log({ dir: "in", ok: true, jobId, jobNo: p.job.jobNo, company: p.cust.name, status: p.job.jobStatus, lines: p.lines.length, isNew: !before.exists });
  // tell the warehouse
  if (!before.exists && p.job.jobStatus !== "cancelled") {
    const item = { at: now, byUid: "_quickmove", byName: "QuickMove", title: "📥 New job order from QuickMove: " + p.job.jobNo,
      body: p.cust.name + (p.lines.length ? " · " + p.lines.length + " lines" : "") + (p.job.startDate ? " · " + p.job.startDate : ""), href: "#/wh" };
    await db().collection("ping").doc("_office").set({ items: FieldValue.arrayUnion(item), at: now }, { merge: true }).catch(() => {});
  }
  return [200, { ok: true, ref: jobId, customerRef: custId, jobNo: p.job.jobNo, status: p.job.jobStatus, lines: p.lines.length }];
}

/** Part B: a goods note changed. Queues it in qmout and sends it when QuickMove's address is set. */
async function noteChanged(noteId, before, after, fetchFn) {
  const m = after || before;
  if (!m || !/^qm_/.test(String(m.jobId || "")) && !(before && /^qm_/.test(String(before.jobId || "")))) return "skip";
  const action = !after ? "cancel" : (before && /^qm_/.test(String(before.jobId || "")) && !/^qm_/.test(String(after.jobId || ""))) ? "cancel" : "upsert";
  const note = action === "cancel" ? (before || after) : after;
  const jd = await db().collection("jobs").doc(note.jobId).get();
  const payload = outPayload(noteId, note, jd.exists ? jd.data() : null, action);
  const h = hashOf(payload);
  const oref = db().collection("qmout").doc(noteId);
  const old = await oref.get();
  if (old.exists && old.data().hash === h && old.data().status === "sent") return "same";
  await oref.set({ noteNo: note.no || "", type: note.type || "", jobId: note.jobId, jobNo: payload.jobOrderNo, company: payload.customerName,
    action, payload, hash: h, status: "waiting", at: Date.now() }, { merge: true });
  return send(noteId, fetchFn);
}

/** Sends one queued note. */
async function send(noteId, fetchFn) {
  const oref = db().collection("qmout").doc(noteId);
  const d = await oref.get();
  if (!d.exists) return "gone";
  const cfg = await config();
  if (!cfg.outUrl || cfg.on === false) { await oref.set({ status: "waiting", error: "QuickMove's address is not set yet (App settings → QuickMove)" }, { merge: true }); return "waiting"; }
  const r = await postOut(cfg, d.data().payload, fetchFn);
  const tries = (d.data().tries || 0) + 1;
  await oref.set(r.ok ? { status: "sent", sentAt: Date.now(), qmNo: r.qmNo || d.data().qmNo || "", reply: r.body, error: "", tries }
    : { status: "error", error: "HTTP " + r.status + (r.body ? ": " + r.body : ""), tries, lastTry: Date.now() }, { merge: true });
  if (r.ok && r.qmNo && d.data().action !== "cancel") await db().collection("whmoves").doc(noteId).set({ qmNo: r.qmNo, qmSentAt: Date.now() }, { merge: true }).catch(() => {});
  return r.ok ? "sent" : "error";
}

/** Callable for the main owner: retry the queue, or send a test message. */
async function ownerCall(uid, data) {
  if (!uid) throw new functions.https.HttpsError("unauthenticated", "Please sign in again.");
  const o = await db().collection("owner").doc("main").get();
  if (!o.exists || o.data().uid !== uid) throw new functions.https.HttpsError("permission-denied", "Only the owner can do this.");
  const op = data && data.op;
  if (op === "retry") {
    const q = await db().collection("qmout").where("status", "in", ["waiting", "error"]).limit(100).get();
    let sent = 0, failed = 0;
    for (const d of q.docs) { const r = await send(d.id); if (r === "sent") sent++; else failed++; }
    return { sent, failed };
  }
  if (op === "test") {
    const cfg = await config();
    if (!cfg.outUrl) throw new functions.https.HttpsError("failed-precondition", "Type QuickMove's address first.");
    const r = await postOut(cfg, { source: "EZ-STORAGES", action: "test", ezNoteId: "test", at: new Date().toISOString() });
    return { ok: r.ok, status: r.status, body: r.body };
  }
  throw new functions.https.HttpsError("invalid-argument", "Unknown op");
}

exports.qmWebhook = functions.https.onRequest(async (req, res) => {
  try { const [code, j] = await receive(req); res.status(code).json(j); }
  catch (x) { await log({ dir: "in", ok: false, error: S(x.message, 300) }); res.status(500).json({ ok: false, error: "Server error – please send again" }); }
});
exports.qmNoteOut = functions.firestore.document("whmoves/{id}").onWrite((change, ctx) =>
  noteChanged(ctx.params.id, change.before.exists ? change.before.data() : null, change.after.exists ? change.after.data() : null).catch(() => null));
exports.quickmove = functions.https.onCall((data, ctx) => ownerCall(ctx.auth && ctx.auth.uid, data));
exports._qm = { parseJob, matchCustomer, outPayload, postOut, keyOk, jobStatus, receive, noteChanged, send };
