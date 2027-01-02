/*
 * 8.10 Customer portal and customer orders.
 * Customers sign in to the same app but are NOT staff: their login has the claim {cust: true} and lives in custusers/{uid} (never in users/),
 * so every Firestore rule for staff refuses them. Everything a customer sees comes from here, made only from their own company's records and
 * only with the parts ticked for their login (perms). A customer never changes stock: only our Goods IN / OUT notes do.
 *
 * custorders/{id} (written only here): ORD-YYYY-NNNN
 *   new → (that warehouse's supervisor accepts, picks the team → schedule order SCH-…) assigned → working → (team saves the goods note) picked
 *   → (supervisor cross-checks) checked → (manager / admin approves) approved → (receiver signs) released.   Also fix, declined, cancelled.
 */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const { FieldValue } = require("firebase-admin/firestore");
const eng = require("./stockengine");

const HE = functions.https.HttpsError;
const stop = (msg, code) => { throw new HE(code || "failed-precondition", msg); };
const db = () => admin.firestore();
const FV = () => FieldValue;
const PERMS = ["stock", "notes", "photos", "expiry", "loc", "order", "cbm", "d3", "quote"];
/** 8.9.201: CBM is shown unless it was switched off for this login (logins made before the tick keep it) */
const hasPerm = (p, k) => (k === "cbm" ? !(p && p.cbm === false) : !!(p && p[k] === true));
const OPEN = ["new", "assigned", "working", "picked", "fix", "checked", "approved"];
const BEFORE_NOTE = ["new", "assigned", "working"];
const WHS = [{ id: "ardiya", name: "Ardiya" }, { id: "shuaiba", name: "Shuaiba" }, { id: "mina", name: "Mina Abdulla" }, { id: "yard", name: "Open Yard" }];
const PKG = { pallet: "Pallet", box: "Box", pcs: "Pieces", pq: "Pcs / Qty", crate: "Crate", c20: "Container 20ft", c40: "Container 40ft", cs: "Carton (small)", cm: "Carton (medium)", cl: "Carton (large)", other: "Other" };
const r3 = (x) => Math.round((Number(x) || 0) * 1000) / 1000;
const txt = (v, n) => String(v === undefined || v === null ? "" : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, n || 200);
const int = (v) => Math.max(0, Math.floor(Number(v) || 0));
const list = (s) => s.docs.map((d) => Object.assign({}, d.data(), { id: d.id }));
const kuwait = () => { const s = new Date(Date.now() + 3 * 3600000).toISOString(); return { date: s.slice(0, 10), time: s.slice(11, 16) }; };
const addDays = (n) => new Date(Date.now() + 3 * 3600000 + n * 864e5).toISOString().slice(0, 10);
const whenTxt = (o) => o.date.slice(8) + "/" + o.date.slice(5, 7) + "/" + o.date.slice(0, 4) + (o.time ? " " + o.time : "");
const perOf = (x) => (Number(x.per) > 1 ? Number(x.per) : 1);
/** packages + loose pieces → smallest units (pieces, or packages when the package holds no pieces) */
const small = (x) => { const p = perOf(x); return p > 1 ? Math.round((Number(x.qty) || 0) * p) + int(x.loose) : Number(x.qty) || 0; };

async function warehouses() {
  const s = await db().collection("settings").doc("company").get();
  const l = s.exists ? s.data().warehouses : null;
  return (l && l.length ? l : WHS).map((w) => ({ id: w.id, name: w.name || w.id }));
}
async function ping(ids, by, item) {
  const at = Date.now(), it = { at, byUid: by.uid, byName: txt(by.name, 80), title: txt(item.title, 150), body: txt(item.body, 300), href: txt(item.href, 100) };
  if (item.high) it.prio = "high";
  // a message that can't be sent never undoes the step itself
  await Promise.all(Array.from(new Set(ids)).filter((id) => id && id !== by.uid).map((id) =>
    db().collection("ping").doc(id).set({ items: FV().arrayUnion(it), at }, { merge: true }))).catch((e) => console.error("ping", e.message));
}
const href = (id) => "#/co/o/" + id;
const hist = (what, by, note) => FV().arrayUnion({ at: Date.now(), what, by: txt(by, 80), note: txt(note, 300) });

// ------------------------------------------------------------------ who is calling

async function customerOf(uid, mail) {
  const s = await db().collection("custusers").doc(uid).get(), u = s.exists ? s.data() : null;
  if (!u || u.active !== true || !u.customerId) stop("This login is turned off. Please contact us.", "permission-denied");
  // the email was changed: a phone still signed in with the old one is out at once (its sign-in would live up to an hour)
  if (u.emailAt && mail !== undefined && String(mail || "").toLowerCase() !== u.email) stop("The email of this login was changed, so this sign-in is turned off. Please sign out and sign in with the new email.", "permission-denied");
  const c = await db().collection("customers").doc(u.customerId).get();
  if (!c.exists) stop("Your company record was not found. Please contact us.", "permission-denied");
  return Object.assign({}, u, { uid, perms: u.perms || {}, co: Object.assign({}, c.data(), { id: c.id }) });
}
async function staffOf(uid) {
  const [s, o] = await Promise.all([db().collection("users").doc(uid).get(), db().collection("owner").doc("main").get()]);
  const u = s.exists ? s.data() : null;
  if (!u || u.active !== true || u.pending === true) stop("Your account is not active.", "permission-denied");
  const owners = o.exists ? [o.data().uid].concat(o.data().co || []).filter(Boolean) : [];
  return { uid, name: u.name || "", role: u.role || "driver", wh: u.wh === true, sales: u.sales === true, office: ["supervisor", "manager", "admin"].indexOf(u.role) >= 0,
    mgr: u.role === "manager" || u.role === "admin", owner: owners.length ? owners.indexOf(uid) >= 0 : u.role === "admin" };
}
/** the people chosen for each warehouse (settings/custcfg.sup {whId: [uid]}); nobody chosen = any supervisor */
async function supers(wh) {
  const s = await db().collection("settings").doc("custcfg").get();
  return (((s.exists && s.data().sup) || {})[wh] || []).filter(Boolean);
}
async function mayHandle(me, wh) {
  if (!me.office) return false;
  if (me.mgr || me.owner) return true;
  const l = await supers(wh);
  return !l.length || l.indexOf(me.uid) >= 0;
}
async function handlerIds(wh) { const l = await supers(wh); return l.length ? l : ["_office"]; }

// ------------------------------------------------------------------ the customer's stock

async function records(cid) {
  const q = (c) => db().collection(c).where("customerId", "==", cid).get();
  const [m, t, a, o] = await Promise.all([q("whmoves"), q("whtransfers"), q("stockadj"), q("custorders")]);
  return { moves: list(m), trs: list(t).concat(list(a).map((x) => Object.assign(x, { kind: "adj" }))), orders: list(o) };
}
/** one row per warehouse + item (+ expiry); held = already asked for in open orders that have no goods note yet */
function stockRows(rec, showLoc) {
  const rows = {};
  eng.build(rec.moves, null, rec.trs).forEach((b) => {
    const k = b.wh + "|" + b.ik, r = rows[k] = rows[k] || { wh: b.wh, ik: b.ik, desc: b.desc, sku: b.sku || "", pkg: b.pkg, per: b.per || 0, exp: b.exp || "", q: 0, cbm: 0, first: "", locs: {} };
    r.q += b.qty; r.cbm += b.cbm;
    if (!r.per && b.per) r.per = b.per;
    if (b.qty > 1e-9 && b.first && (!r.first || b.first < r.first)) r.first = b.first;
    if (b.qty > 1e-9 && b.loc) r.locs[b.loc] = 1;
  });
  const held = {};
  rec.orders.forEach((o) => {
    if (o.type !== "out" || BEFORE_NOTE.indexOf(o.status) < 0 || o.moveId) return;
    (o.job || o.items || []).forEach((it) => { const k = o.wh + "|" + it.ik; held[k] = (held[k] || 0) + small(it); });
  });
  const today = kuwait().date;
  return Object.keys(rows).map((k) => {
    const r = rows[k], p = perOf(r), tot = p > 1 ? Math.round(r.q * p) : Math.round(r.q * 100) / 100, h = held[k] || 0;
    const av = Math.max(0, p > 1 ? tot - h : Math.floor(tot - h + 1e-6));
    const x = { wh: r.wh, ik: r.ik, desc: r.desc, sku: r.sku, pkg: r.pkg, per: r.per, exp: r.exp, first: r.first, cbm: r3(r.cbm), small: tot, held: h, avail: av, dead: !!(r.exp && r.exp < today) };
    if (showLoc) x.locs = Object.keys(r.locs).sort();
    return x;
  }).filter((x) => x.small > 1e-9).sort((a, b) => a.desc.localeCompare(b.desc) || (a.exp || "9999").localeCompare(b.exp || "9999"));
}

// ------------------------------------------------------------------ what a customer may read

const waiting = (rec) => { const w = {}; rec.orders.forEach((o) => { if (o.moveId && ["picked", "fix", "checked", "approved"].indexOf(o.status) >= 0) w[o.moveId] = 1; }); return w; };
function noteRow(m, w) {
  const t = m.totals || {};
  return { id: m.id, no: m.no || "", type: m.type, date: m.date || "", time: m.time || "", wh: m.warehouse || "", qty: r3(t.qty), loose: int(t.loose), cbm: r3(t.cbm), dmg: int(t.dmgQty),
    lines: (m.items || []).length, wait: !!w[m.id] };
}
function photoIds(m) {
  const out = (m.photoIds || []).slice();
  (m.items || []).forEach((it) => out.push(...(it.photoIds || []), ...(it.dmg ? it.dmgPhotoIds || [] : [])));
  return out;
}
function noteFull(m, p, w) {
  const x = noteRow(m, w);
  x.ref = m.customerRef || ""; x.jobNo = m.jobNo || ""; x.vehicle = m.vehicleNo || ""; x.container = m.containerNo || ""; x.driver = m.driverName || ""; x.receiver = m.otherName || "";
  x.sig = m.otherSig || "";
  x.items = (m.items || []).map((it) => {
    const l = { desc: it.desc || "", sku: it.sku || "", pkg: it.pkg || "", per: Number(it.per) || 0, qty: Number(it.qty) || 0, loose: int(it.loose), l: it.l || "", w: it.w || "", h: it.h || "", cbm: r3(it.cbm),
      dmg: !!it.dmg, dmgQty: int(it.dmgQty), dmgType: it.dmg ? it.dmgType || "" : "" };
    if (p.expiry) l.exp = it.exp || "";
    if (p.loc) l.loc = it.loc || "";
    if (!hasPerm(p, "cbm")) ["cbm", "l", "w", "h"].forEach((k) => delete l[k]);
    return l;
  });
  if (!hasPerm(p, "cbm")) delete x.cbm;
  x.photos = p.photos ? photoIds(m) : [];
  return x;
}
function orderOut(o, vol) {
  const x = {};
  ["id", "no", "type", "status", "wh", "date", "time", "planDate", "planTime", "how", "address", "person", "phone", "vehicle", "ref", "note", "items", "job", "at", "byName", "reason", "moveNo", "files", "goods", "relName", "relAt", "acceptedAt", "pickedAt", "approvedAt", "req"]
    .forEach((k) => { if (o[k] !== undefined) x[k] = o[k]; });
  x.moveId = o.moveId || "";
  if (!vol) ["items", "job"].forEach((k) => { if (Array.isArray(x[k])) x[k] = x[k].map((i) => { const y = Object.assign({}, i); delete y.cbm; return y; }); });
  return x;
}

// 8.9.203 (owner): the customer's own packing list (photo, PDF, Excel, Word) sent with "Send goods to us".
// custfiles/{id} {customerId, key (the order form), name, mime, size, orderId} + parts p/{n} {d}; written and read only here
const FILE_MAX = 5 * 1024 * 1024, FILES = 5, PART = 900000;
const MIMES = { jpg: "image/jpeg", png: "image/png", pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel", doc: "application/msword", csv: "text/csv", txt: "text/plain" };
/** the kind is decided by the first bytes, not by the name the phone sends */
function fileKind(b, name) {
  const h = b.slice(0, 8).toString("latin1"), x = (/\.([a-z]+)$/i.exec(name) || [])[1], e = String(x || "").toLowerCase();
  if (h.indexOf("\xff\xd8\xff") === 0) return "jpg";
  if (h.indexOf("\x89PNG") === 0) return "png";
  if (b.slice(0, 1024).toString("latin1").indexOf("%PDF-") >= 0) return "pdf";
  if (h.indexOf("PK\x03\x04") === 0) return e === "docx" ? "docx" : e === "xlsx" ? "xlsx" : "";
  if (h.indexOf("\xd0\xcf\x11\xe0") === 0) return e === "doc" ? "doc" : e === "xls" ? "xls" : "";
  return (e === "csv" || e === "txt") && b.indexOf(0) < 0 ? e : "";
}
async function cFile(me, d) {
  if (!me.perms.order && !me.perms.quote) stop("Ordering is not switched on for your login.", "permission-denied");
  if (!/^[A-Za-z0-9]{16,30}$/.test(String(d.key || ""))) stop("Please try again.", "invalid-argument");
  const { b, k, name } = takeFile(d);
  const day = Date.now() - 864e5, old = list(await db().collection("custfiles").where("customerId", "==", me.customerId).get());
  if (old.filter((f) => f.at > day && !f.quote).length >= 60) stop("Too many files today. Please call us.");
  // files of forms that were never sent are cleared after two days
  await Promise.all(old.filter((f) => !f.orderId && !f.inqId && !f.doc && f.at < Date.now() - 2 * 864e5).slice(0, 10).map(dropFile));
  const f = await keepFile(b, k, { customerId: me.customerId, key: d.key, name, byUid: me.uid });
  return { id: f.id, name: f.name, mime: f.mime, size: f.size };
}
/** a file from a phone or PC: size and kind checked here, never by its name alone */
function takeFile(d) {
  const b = Buffer.from(String(d.data || "").replace(/^data:[^,]*,/, ""), "base64"), nm = txt(d.name, 90).replace(/[\\/:*?"<>|]/g, " ") || "File";
  if (!b.length) stop("The file is empty.");
  if (b.length > FILE_MAX) stop("The file is too big (up to 5 MB).");
  const k = fileKind(b, nm);
  if (!k) stop("Send a photo, PDF, Excel, Word or CSV file.");
  return { b, k, name: nm.replace(/\.[a-z]{2,4}$/i, "") + "." + k };
}
async function keepFile(b, k, more) {
  const ref = db().collection("custfiles").doc(), s = b.toString("base64"), f = Object.assign({ mime: MIMES[k], size: b.length, parts: Math.ceil(s.length / PART), orderId: "", at: Date.now() }, more);
  for (let i = 0; i * PART < s.length; i++) await ref.collection("p").doc(String(i)).set({ d: s.slice(i * PART, (i + 1) * PART) });
  await ref.set(f);
  return Object.assign({ id: ref.id }, f);
}
async function dropFile(f) {
  const ref = db().collection("custfiles").doc(f.id);
  for (let i = 0; i < (f.parts || 0); i++) await ref.collection("p").doc(String(i)).delete();
  await ref.delete();
}
async function readFile(fid, ok) {
  const s = await db().collection("custfiles").doc(txt(fid, 60) || "x").get();
  if (!s.exists || !ok(s.data())) stop("File not found.", "not-found");
  const f = s.data(), p = await Promise.all(Array.from({ length: f.parts }, (_, i) => s.ref.collection("p").doc(String(i)).get()));
  return { name: f.name, data: "data:" + f.mime + ";base64," + p.map((x) => x.data().d).join("") };
}

// 8.9.250 "Get a quotation"
const Q = require("./quotes")({ db, stop, txt, list, kuwait, addDays, warehouses, ping, supers, FV, fileKind, readFile, dropFile, savePdf: (b, more) => keepFile(b, "pdf", more), keepFile, takeFile });

/** 8.9.203 the customer's own item codes (item master) for "Send goods to us": only code, name, package, pieces inside – never our notes; ea = CBM of one package */
async function itemList(cid) {
  const s = await db().collection("settings").doc("appcfg").get(), mode = (s.exists && s.data().items) || "off";
  if (mode !== "office" && mode !== "all") return [];
  return list(await db().collection("whitems").where("customerId", "==", cid).get()).filter((x) => x.active !== false && x.code && x.name);
}
const eaOf = (x) => ((Number(x.l) || 0) * (Number(x.w) || 0) * (Number(x.h) || 0)) / 1e6 || Math.max(0, Number(x.cbm) || 0);
/**
 * 8.9.205 (owner): the customer sees the supervisor of the order – name, phone and the OFFICE email
 * typed for that person (users.officeEmail; never the sign-in / personal email). The person who accepted it when that is one of the
 * warehouse's chosen people (or a supervisor), else the people chosen for that warehouse. Never EZ Management's own number.
 */
async function contacts(orders) {
  const open = orders.filter((o) => OPEN.indexOf(o.status) >= 0);
  if (!open.length) return {};
  const [c, w] = await Promise.all([db().collection("settings").doc("custcfg").get(), db().collection("owner").doc("main").get()]);
  const sup = (c.exists && c.data().sup) || {}, own = w.exists ? [w.data().uid].concat(w.data().co || []) : [];
  const ids = Array.from(new Set(open.reduce((a, o) => a.concat(sup[o.wh] || [], o.supUid || []), []).filter(Boolean))), us = {}, out = {};
  if (ids.length) (await db().getAll(...ids.map((i) => db().collection("users").doc(i)))).forEach((s) => {
    const u = s.exists ? s.data() : null;
    if (u && u.active === true && own.indexOf(s.id) < 0 && u.ceo !== true && u.monitor !== true && u.mainOwner !== true) us[s.id] = { name: txt(u.name, 80), phone: txt(u.phone, 30), email: txt(u.officeEmail, 120), role: u.role };
  });
  open.forEach((o) => {
    const l = (sup[o.wh] || []).filter((i) => us[i]), one = o.supUid && us[o.supUid] && (l.indexOf(o.supUid) >= 0 || us[o.supUid].role === "supervisor");
    out[o.id] = (one ? [o.supUid] : l.slice(0, 3)).map((i) => ({ name: us[i].name, phone: us[i].phone, email: us[i].email }));
  });
  return out;
}
async function cAll(me) {
  const [rec, whs, its, quotes] = await Promise.all([records(me.customerId), warehouses(), me.perms.order ? itemList(me.customerId) : [], Q.all(me)]), p = me.perms, w = waiting(rec), c = me.co;
  const rows = p.stock || p.order ? stockRows(rec, p.loc === true) : [];
  if (!p.expiry) rows.forEach((r) => { r.exp = ""; });
  const ct = p.order ? await contacts(rec.orders) : {};
  const vol = hasPerm(p, "cbm"), hide = (x) => { if (!vol) delete x.cbm; return x; };
  rows.forEach(hide);
  return { me: { name: me.name || "", email: me.email || "", phone: me.phone || "", mustChangePw: me.mustChangePw === true },
    co: { name: c.name || "", contact: c.contact || "", phone: c.phone || "", email: c.email || "", crNo: c.crNo || "", address: c.address || "" },
    perms: cleanPerms(p), whs, stock: rows, quotes: quotes.list, qdocs: quotes.docs,
    slots: 1, // 8.9.205 this server checks the booked times
    codes: 1, // 8.9.204 this server keeps the customer's own item code of a line
    items: its.map((x) => Object.assign({ id: x.id, code: x.code, name: x.name, pkg: PKG[x.pkg] ? x.pkg : "other", per: Number(x.per) > 1 ? Number(x.per) : 0, sized: eaOf(x) > 0 }, vol && eaOf(x) > 0 ? { ea: Math.round(eaOf(x) * 1e6) / 1e6 } : {})).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 2000), at: Date.now(), today: kuwait().date,
    notes: p.notes ? rec.moves.map((m) => hide(noteRow(m, w))).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time) || b.no.localeCompare(a.no)).slice(0, 500) : [],
    orders: p.order ? rec.orders.map((o) => Object.assign(orderOut(o, vol), (ct[o.id] || []).length ? { sup: ct[o.id] } : {})).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 200) : [] };
}
/**
 * 8.9.236 the customer's own 3D warehouse: the shelves of the warehouses that hold their goods (only where a shelf is and how big – never if it is used,
 * free, locked or closed, never remarks) and only their own goods with a shelf. Needs the ticks Stock, Shelf locations and 3D.
 */
async function c3d(me) {
  const p = me.perms;
  if (!hasPerm(p, "d3") || !hasPerm(p, "loc") || !hasPerm(p, "stock")) stop("Not switched on for your login.", "permission-denied");
  const vol = hasPerm(p, "cbm"), [rec, whs] = await Promise.all([records(me.customerId), warehouses()]);
  const goods = eng.build(rec.moves, null, rec.trs).filter((b) => b.qty > 1e-9 && b.cust === me.customerId).map((b) => Object.assign(
    { wh: b.wh, loc: b.loc || "", desc: b.desc || "", sku: b.sku || "", pkg: b.pkg || "", per: Number(b.per) || 0, qty: b.qty, first: b.first || "", pids: (b.pids || []).slice(0, 60) },
    vol ? { cbm: r3(b.cbm) } : {}, p.expiry ? { exp: b.exp || "" } : {}));
  const mine = whs.filter((w) => goods.some((b) => b.wh === w.id)), codes = {};
  if (mine.length) (await db().getAll(...mine.map((w) => db().collection("whlocs").doc(w.id)))).forEach((s) => {
    const c = (s.exists && s.data().codes) || {};
    codes[s.id] = Object.keys(c).filter((k) => c[k] && typeof c[k].x === "string").map((k) => {
      const q = c[k].x.split("|"), area = q[6] === "1"; // cbm|sec|lvl|rack|shelf|size|area|type|un|rem
      return [k, q[1] || "", q[2] || "", q[3] || "", q[4] || "", q[5] || "", area ? 1 : 0, area ? q[7] || "" : "", area ? Number(q[0]) || 0 : 0];
    });
  });
  return { whs: mine, codes, goods, vol, exp: p.expiry === true, at: Date.now() };
}
async function ownNote(me, id) {
  if (!me.perms.notes) stop("Not switched on for your login.", "permission-denied");
  const s = await db().collection("whmoves").doc(txt(id, 60) || "x").get();
  if (!s.exists || s.data().customerId !== me.customerId) stop("Note not found.", "not-found");
  return Object.assign({}, s.data(), { id: s.id });
}
async function cNote(me, d) {
  const m = await ownNote(me, d.id), o = await db().collection("custorders").where("customerId", "==", me.customerId).get();
  return noteFull(m, me.perms, waiting({ orders: list(o) }));
}
async function cPhoto(me, d) {
  const m = await ownNote(me, d.id), pid = txt(d.photo, 60);
  if (!me.perms.photos || photoIds(m).indexOf(pid) < 0) stop("Photo not found.", "not-found");
  const s = await db().collection("whphotos").doc(pid).get();
  return { data: s.exists ? s.data().data || "" : "" };
}

// ------------------------------------------------------------------ booked times: first come, first served

/**
 * 8.9.205 (owner): a booking takes the warehouse for 1 hour – 10:00 is taken, the next customer can book 11:00 (or 09:00).
 * Counted: customer orders that are not finished, and our own schedule (goods in / out). A time request holds nothing until we accept it.
 */
const SLOT = 60;
const minOf = (t) => (/^\d{2}:\d{2}$/.test(t || "") ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : -1);
const hm = (m) => ("0" + Math.floor(m / 60)).slice(-2) + ":" + ("0" + (m % 60)).slice(-2);
async function booked(get, wh, date, but) {
  const col = (c) => db().collection(c), [a, b, s] = await Promise.all([get(col("custorders").where("date", "==", date)), get(col("custorders").where("planDate", "==", date)), get(col("schedorders").where("date", "==", date))]);
  const seen = {}, out = [];
  list(a).concat(list(b)).forEach((o) => {
    if (seen[o.id] || o.id === but || o.wh !== wh || OPEN.indexOf(o.status) < 0 || (o.req === true && o.status === "new")) return;
    seen[o.id] = 1;
    if ((o.planDate || o.date) === date) out.push({ at: minOf(o.planDate ? o.planTime : o.time), who: o.customerName + " " + o.no });
  });
  list(s).forEach((o) => { if (!o.custOrderId && o.id !== but && o.warehouse === wh && (o.type === "in" || o.type === "out") && o.status !== "done" && o.status !== "cancelled") out.push({ at: minOf(o.time), who: (o.customerName || "") + " " + (o.no || "") }); });
  return out.filter((x) => x.at >= 0).sort((x, y) => x.at - y.at);
}
const hit = (l, m) => l.filter((x) => Math.abs(x.at - m) < SLOT)[0];
function nextFree(l, m) { for (let x = hit(l, m); x; x = hit(l, m)) m = x.at + SLOT; return m < 1440 ? hm(m) : ""; }
async function cTimes(me, d) {
  if (!me.perms.order) stop("Ordering is not switched on for your login.", "permission-denied");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || "")) stop("Choose the date and time.");
  // only the times – never who booked them
  return { busy: Array.from(new Set((await booked((q) => q.get(), txt(d.wh, 40), d.date)).map((x) => hm(x.at)))) };
}

// ------------------------------------------------------------------ customer: place / cancel an order

async function cOrder(me, d) {
  if (!me.perms.order) stop("Ordering is not switched on for your login.", "permission-denied");
  const key = String(d.key || "");
  if (!/^[A-Za-z0-9]{16,30}$/.test(key)) stop("Please try again.", "invalid-argument");
  const type = d.type === "in" ? "in" : "out", whs = await warehouses(), k = kuwait();
  // 8.9.203 (owner): food and frozen goods go only to Ardiya, whatever the phone sends
  const goodsKind = type === "in" && ["general", "food", "frozen"].indexOf(d.goods) >= 0 ? d.goods : "", ard = whs.filter((w) => /ardiya/i.test(w.id + " " + w.name))[0];
  const wh = (goodsKind === "food" || goodsKind === "frozen") && ard ? ard : whs.filter((w) => w.id === d.wh)[0];
  if (!wh) stop("Choose the warehouse.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || "") || !/^\d{2}:\d{2}$/.test(d.time || "")) stop("Choose the date and time.");
  if (d.date < k.date || (d.date === k.date && d.time <= k.time)) stop("The date and time have already passed.");
  if (d.date > addDays(90)) stop("Choose a date within the next 90 days.");
  const how = d.how === "deliver" ? "deliver" : "collect", address = txt(d.address, 300);
  if (how === "deliver" && !address) stop("Write the address.");
  const top = type === "in" ? 300 : 60, raw = (Array.isArray(d.items) ? d.items : []).slice(0, top + 1);
  const fids = type === "in" ? Array.from(new Set((Array.isArray(d.files) ? d.files : []).map((x) => txt(x, 60)).filter(Boolean))) : [];
  if (fids.length > FILES) stop("Up to " + FILES + " files.");
  if (!raw.length && !fids.length) stop("Choose at least one item.");
  if (raw.length > top) stop("Up to " + top + " items in one order.");
  const ref = db().collection("custorders").doc(key), cnt = db().collection("whcounters").doc("ord-" + k.date.slice(0, 4));
  const [rec, mine] = await Promise.all([records(me.customerId), type === "in" && raw.some((it) => it && it.item) ? itemList(me.customerId) : []]);
  const out = await db().runTransaction(async (tx) => {
    // the counter is read and written by every order, so two orders at the same moment run one after the other
    const [old, c, os] = await Promise.all([tx.get(ref), tx.get(cnt), tx.get(db().collection("custorders").where("customerId", "==", me.customerId))]);
    if (old.exists) { if (old.data().customerId !== me.customerId) stop("Please try again."); return Object.assign({ again: true }, old.data(), { id: ref.id }); }
    const orders = list(os), fs = fids.length ? await tx.getAll(...fids.map((x) => db().collection("custfiles").doc(x))) : [];
    if (fs.some((f) => !f.exists || f.data().customerId !== me.customerId || f.data().key !== key)) stop("A file is missing. Remove it and add it again.");
    if (orders.filter((o) => o.status === "new").length >= 30) stop("You already have 30 new orders waiting. Please call us.");
    const bk = await booked((q) => tx.get(q), wh.id, d.date), taken = !!hit(bk, minOf(d.time)), nx = taken ? nextFree(bk, minOf(d.time)) : "";
    if (taken && d.request !== true) stop("This time is already booked. " + (nx ? "Next free time: " + nx : "Please choose another day."));
    let items;
    if (type === "out") {
      const rows = stockRows({ moves: rec.moves, trs: rec.trs, orders }), seen = {};
      items = raw.map((it) => {
        const s = rows.filter((r) => r.wh === wh.id && r.ik === it.ik)[0];
        if (!s) stop("An item is no longer in stock at " + wh.name + ". Open the stock again.");
        if (seen[s.ik]) stop(s.desc + " is in the order twice.");
        seen[s.ik] = 1;
        if (s.dead) stop(s.desc + " has expired. Please call us about it.");
        const x = { ik: s.ik, desc: s.desc, sku: s.sku, pkg: s.pkg, per: s.per || 0, exp: s.exp, qty: int(it.qty), loose: s.per > 1 ? int(it.loose) : 0 }, n = small(x);
        if (!(n > 0)) stop("Type how many " + s.desc + ".");
        if (n > s.avail) stop("Only " + (s.per > 1 ? eng.fq(s.avail / s.per, s.per) : s.avail) + " " + s.desc + " available now.");
        x.cbm = r3(s.cbm / s.small * n);
        return x;
      });
    } else {
      const seen = {};
      items = raw.map((it) => {
        if (it.item) { // an item code of this customer: name, package and size come from our item list, never from the phone
          const m = mine.filter((r) => r.id === it.item)[0];
          if (!m) stop("An item is no longer on your item list. Open the page again.");
          if (seen[m.id]) stop(m.name + " is in the list twice.");
          seen[m.id] = 1;
          const y = { desc: m.name, sku: m.code, item: m.id, pkg: PKG[m.pkg] ? m.pkg : "other", per: Number(m.per) > 1 ? Number(m.per) : 0, exp: "", ik: "", qty: int(it.qty), loose: 0 }, ea = eaOf(m);
          if (!(y.qty > 0) || y.qty > 1e6) stop("Type how many " + y.desc + ".");
          y.cbm = ea > 0 ? r3(ea * y.qty) : Math.min(9999, Math.max(0, r3(it.cbm))); y.cbmBy = ea > 0 ? "list" : y.cbm > 0 ? "customer" : "";
          return y;
        }
        const x = { desc: txt(it.desc, 150), code: txt(it.code, 40), pkg: PKG[it.pkg] ? it.pkg : "other", per: 0, exp: "", ik: "", sku: "", qty: int(it.qty), loose: 0, cbm: Math.min(9999, Math.max(0, r3(it.cbm))) };
        if (!x.desc) stop("Write the description of each item.");
        if (!(x.qty > 0) || x.qty > 1e6) stop("Type how many " + x.desc + ".");
        x.cbmBy = x.cbm > 0 ? "customer" : "";
        return x;
      });
    }
    const n = (c.exists ? c.data().n || 0 : 0) + 1;
    const o = { no: "ORD-" + k.date.slice(0, 4) + "-" + ("000" + n).slice(-4), type, status: "new", customerId: me.customerId, customerName: me.co.name || "", goods: goodsKind, wh: wh.id, whName: wh.name, date: d.date, time: d.time, how, address,
      person: txt(d.person, 80), phone: txt(d.phone, 30), vehicle: txt(d.vehicle, 40), ref: txt(d.ref, 60), note: txt(d.note, 500), items, at: Date.now(), byUid: me.uid, byName: me.name || "", moveId: "", req: taken,
      history: [{ at: Date.now(), what: taken ? "Order placed – time request, not confirmed" : "Order placed", by: me.name || "", note: "" }] };
    if (fs.length) o.files = fs.map((f) => ({ id: f.id, name: f.data().name, mime: f.data().mime, size: f.data().size }));
    tx.set(cnt, { n });
    tx.set(ref, o);
    fs.forEach((f) => tx.update(f.ref, { orderId: ref.id }));
    return Object.assign({ id: ref.id }, o);
  });
  if (!out.again) {
    const to = await handlerIds(out.wh), it = { title: (out.req ? "⏳ Time request – " : "") + (out.type === "out" ? "🛒 New customer order: " : out.goods === "frozen" ? "❄ Customer FROZEN goods coming: " : "🚚 Customer goods coming: ") + out.customerName, body: out.no + " · " + out.whName + " · " + whenTxt(out) + " · " + (out.items.length ? out.items.length + " item(s)" : "packing list attached"), href: href(out.id), high: true };
    await ping(to, me, it);
    // 8.9.220 managers and EZ Management see every customer order at once and may accept it too
    if (to.indexOf("_office") < 0) await ping(["_managers"], me, Object.assign({}, it, { high: false }));
  }
  return { id: out.id, no: out.no, req: out.req === true };
}
async function cCancel(me, d) {
  const ref = db().collection("custorders").doc(txt(d.id, 60) || "x");
  const o = await db().runTransaction(async (tx) => {
    const s = await tx.get(ref), x = s.exists ? s.data() : null;
    if (!x || x.customerId !== me.customerId) stop("Order not found.", "not-found");
    if (x.status !== "new") stop("We have already started this order. Please call us to change it.");
    tx.update(ref, { status: "cancelled", reason: "Cancelled by you", history: hist("Cancelled by the customer", me.name) });
    return x;
  });
  await ping(await handlerIds(o.wh), me, { title: "✖ Order cancelled by " + o.customerName, body: o.no + " · " + o.whName, href: href(ref.id) });
  return { ok: true };
}

exports.portal = functions.runWith({ memory: "512MB", timeoutSeconds: 60 }).https.onCall(async (data, ctx) => {
  if (!ctx.auth) stop("Please sign in again.", "unauthenticated");
  const d = data || {}, me = await customerOf(ctx.auth.uid, ctx.auth.token.email || "");
  if (d.op === "all") return cAll(me);
  if (d.op === "w3") return c3d(me);
  if (d.op === "note") return cNote(me, d);
  if (d.op === "photo") return cPhoto(me, d);
  if (d.op === "file") return cFile(me, d);
  if (d.op === "fileGet") return readFile(d.fid, (f) => f.customerId === me.customerId && !!f.orderId && me.perms.order);
  if (d.op === "quote") return Q.ask(me, d);
  if (d.op === "quoteAns") return Q.answer(me, d);
  if (d.op === "quoteFile") return Q.custFile(me, d);
  if (d.op === "docAdd" || d.op === "docDel") return Q.docSet(me, d);
  if (d.op === "times") return cTimes(me, d);
  if (d.op === "order") return cOrder(me, d);
  if (d.op === "cancel") return cCancel(me, d);
  if (d.op === "pwdone") { await db().collection("custusers").doc(me.uid).update({ mustChangePw: false }); return { ok: true }; }
  return stop("Unknown request.", "invalid-argument");
});

// ------------------------------------------------------------------ our side: the steps of an order

/** the goods as they are on the note: a change after the cross-check needs a new cross-check */
const goods = (m) => JSON.stringify((m.items || []).map((it) => [it.stk || "", it.desc || "", it.pkg || "", Number(it.qty) || 0, int(it.loose), it.loc || "", it.exp || ""]).concat([[m.warehouse, m.customerId]]));

async function step(me, d) {
  const ref = db().collection("custorders").doc(txt(d.id, 60) || "x"), s0 = await ref.get();
  if (!s0.exists) stop("Order not found.", "not-found");
  const wh0 = s0.data().wh, handle = await mayHandle(me, wh0), now = Date.now();
  let after = null, soft = "";
  await db().runTransaction(async (tx) => {
    after = null; soft = "";
    const s = await tx.get(ref), o = Object.assign({}, s.data(), { id: ref.id });
    const inTeam = o.leadUid === me.uid || (o.team || []).indexOf(me.uid) >= 0;
    const need = (st, msg) => { if (st.indexOf(o.status) < 0) stop(msg || "This order has already moved on. Open it again."); };
    const only = (ok, msg) => { if (!ok) stop(msg, "permission-denied"); };
    const sref = o.schedId ? db().collection("schedorders").doc(o.schedId) : null;
    /** the goods note of this order, read again every time */
    const note = async () => {
      const m = o.moveId ? await tx.get(db().collection("whmoves").doc(o.moveId)) : null;
      if (m && m.exists && m.data().customerId === o.customerId && m.data().type === o.type) return m;
      const sc = sref ? await tx.get(sref) : null;
      tx.update(ref, { status: "working", moveId: "", moveNo: "", history: hist("The goods note was deleted – back to the team", me.name) });
      if (sc && sc.exists) tx.update(sref, { status: "working", moveId: "", moveNo: "", doneAt: null });
      soft = "The goods note of this order was deleted. The order went back to the team to make it again.";
      return null;
    };
    const recheck = () => { tx.update(ref, { status: "picked", history: hist("The goods note was changed after the check", me.name) }); soft = "The goods note was changed after the cross-check. The supervisor must check it again."; };

    if (d.op === "accept") {
      only(handle, "Only the supervisor of " + o.whName + " or a manager can accept this order.");
      need(["new"]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || "") || !/^\d{2}:\d{2}$/.test(d.time || "") || d.date < kuwait().date) stop("Choose the date and time (not in the past).");
      const bk = await booked((q) => tx.get(q), o.wh, d.date, o.id), x = hit(bk, minOf(d.time));
      if (x && d.over !== true) { const nx = nextFree(bk, minOf(d.time)); stop("This time is already booked: " + hm(x.at) + " " + x.who.trim() + ". " + (nx ? "Next free time: " + nx + "." : "Choose another day.")); }
      const ids = Array.from(new Set([d.lead].concat(Array.isArray(d.team) ? d.team : []).map((x) => txt(x, 60)).filter(Boolean))).slice(0, 20);
      if (!d.lead) stop("Choose the responsible person.");
      const us = await tx.getAll(...ids.map((u) => db().collection("users").doc(u)));
      us.forEach((u) => { if (!u.exists || u.data().active !== true) stop("One of the team is not active any more."); });
      const L = us[0].data();
      if (!(L.wh === true || ["supervisor", "manager", "admin"].indexOf(L.role) >= 0)) stop((L.name || "The responsible person") + " can't make goods notes. Tick “Warehouse IN/OUT” on People, or choose someone else.");
      const job = (o.items || []).map((it, i) => {
        const w = (Array.isArray(d.items) ? d.items : [])[i] || it, x = Object.assign({}, it, { qty: int(w.qty), loose: it.per > 1 ? int(w.loose) : 0 });
        if (small(x) > small(it)) stop("More " + it.desc + " than the customer ordered.");
        x.cbm = small(it) ? r3((it.cbm || 0) * small(x) / small(it)) : 0;
        return x;
      }).filter((x) => small(x) > 0);
      if (!job.length && !((o.files || []).length && !(o.items || []).length)) stop("Keep at least one item.");
      // 8.9.203 sizes of the item codes, as they are on our item list now, go to the team's job
      const iids = Array.from(new Set(job.map((x) => x.item).filter(Boolean))), im = {};
      if (iids.length) (await tx.getAll(...iids.map((i) => db().collection("whitems").doc(i)))).forEach((q) => { if (q.exists && q.data().customerId === o.customerId) im[q.id] = q.data(); });
      const dim = (x) => { const m = im[x.item] || {}, sz = Number(m.l) > 0 && Number(m.w) > 0 && Number(m.h) > 0; return { l: sz ? Number(m.l) : 0, w: sz ? Number(m.w) : 0, h: sz ? Number(m.h) : 0, sku: x.sku || "", cbmEa: !sz && Number(m.cbm) > 0 ? Number(m.cbm) : 0 }; };
      const y = d.date.slice(0, 4), cref = db().collection("whcounters").doc("sch-" + y), c = await tx.get(cref), n = (c.exists ? c.data().n || 0 : 0) + 1;
      const sch = db().collection("schedorders").doc(), no = "SCH-" + y + "-" + ("000" + n).slice(-4), names = us.map((u) => u.data().name || "");
      const cut = job.reduce((a, x) => a + small(x), 0) !== (o.items || []).reduce((a, x) => a + small(x), 0);
      tx.set(cref, { n });
      tx.set(sch, { no, type: o.type, date: d.date, time: d.time, warehouse: o.wh, customerId: o.customerId, customerName: o.customerName, jobId: "", jobNo: "", customerRef: o.ref || o.no,
        containers: o.vehicle || o.person ? [{ no: "", size: "", seal: "", truck: o.vehicle || "", driver: o.person || "", phone: o.phone || "" }] : [],
        items: job.map((x) => Object.assign({ desc: x.desc, code: x.code || "", pkg: PKG[x.pkg] || x.pkg, pk: x.pkg, qty: x.qty, loose: x.loose, per: x.per, exp: x.exp, ik: x.ik, l: 0, w: 0, h: 0, cbm: x.cbm, weight: 0 }, o.type === "in" ? dim(x) : {})),
        totals: { qty: job.reduce((a, x) => a + x.qty, 0), cbm: r3(job.reduce((a, x) => a + (x.cbm || 0), 0)), weight: 0, lines: job.length }, team: ids, teamNames: names, leadUid: ids[0], leadName: names[0], forklifts: 0, labour: 0, equipment: "",
        notes: [o.goods === "frozen" ? "FROZEN goods" : o.goods === "food" ? "FOOD (dry)" : "", o.how === "deliver" ? "Deliver to: " + o.address : "", o.note, txt(d.note, 300)].filter(Boolean).join(" – "), slotMin: 60, dock: "", handling: "", priority: "normal", goods: o.goods || "", temp: o.goods === "frozen" ? "frozen" : "ambient", tempC: "", dg: false, dgClass: "", fragile: false,
        fileIds: [], fileNames: [], status: "scheduled", createdAt: now, updatedAt: now, createdBy: me.name, createdByUid: me.uid, custOrderId: o.id, custOrderNo: o.no, custFiles: o.files || [], history: [{ what: "Booked from customer order " + o.no, by: me.name, at: now }] });
      tx.update(ref, { status: "assigned", schedId: sch.id, schedNo: no, planDate: d.date, planTime: d.time, leadUid: ids[0], leadName: names[0], team: ids, teamNames: names, job, jobChanged: cut, supUid: me.uid, supName: me.name, acceptedAt: now, history: hist("Accepted · " + no + " · ⭐ " + names[0] + (x ? " · same time as another booking" : ""), me.name, d.note) });
      after = { to: ids, title: (o.type === "out" ? "▲ Prepare goods: " : "▼ Receive goods: ") + o.customerName, body: o.no + " · " + o.whName + " · " + whenTxt({ date: d.date, time: d.time }) + " · ⭐ " + names[0], href: "#/sched/o/" + sch.id, high: true };
    } else if (d.op === "decline" || d.op === "cancel") {
      only(handle, "Only the supervisor of " + o.whName + " or a manager can do this.");
      const reason = txt(d.reason, 300);
      if (!reason) stop("Write the reason – the customer sees it.");
      need(d.op === "decline" ? ["new"] : ["assigned", "working"], "It is too late to cancel here: the goods note is already made.");
      const sc = sref ? await tx.get(sref) : null;
      if (sc && sc.exists && sc.data().moveId) stop("The goods note is already made. Delete the note first.");
      if (sc && sc.exists) tx.update(sref, { status: "cancelled", cancelNote: "Customer order cancelled: " + reason, updatedAt: now });
      tx.update(ref, { status: d.op === "decline" ? "declined" : "cancelled", reason, history: hist(d.op === "decline" ? "Not accepted" : "Cancelled", me.name, reason) });
      after = { to: o.team || [], title: "✖ Customer order cancelled: " + o.customerName, body: o.no + " · " + reason, href: href(o.id) };
    } else if (d.op === "check") {
      only(handle, "Only the supervisor of " + o.whName + " or a manager cross-checks.");
      need(["picked"]);
      const m = await note(); if (!m) return;
      if (m.data().createdByUid === me.uid && !me.owner) stop("You made this goods note yourself. Someone else must cross-check it.", "permission-denied");
      if (m.data().warehouse !== o.wh) stop("The goods note is for another warehouse. Send it back to the team.");
      tx.update(ref, { status: "checked", checkedBy: me.name, checkedByUid: me.uid, checkedAt: now, checkGoods: goods(m.data()), moveNo: m.data().no || o.moveNo, history: hist("Cross-checked", me.name, d.note) });
      after = { to: ["_managers"], title: "✔ Final approval needed: " + o.customerName, body: o.no + " · " + (m.data().no || "") + " · checked by " + me.name, href: href(o.id), high: true };
    } else if (d.op === "back") {
      const mgr = o.status === "checked" || o.status === "approved";
      only(mgr ? me.mgr || me.owner : handle, mgr ? "Only a manager or above can send it back now." : "Only the supervisor of " + o.whName + " or a manager can do this.");
      need(["picked", "checked", "approved"]);
      const reason = txt(d.reason, 300);
      if (!reason) stop("Write what must be corrected.");
      tx.update(ref, { status: "fix", fixNote: reason, history: hist("Sent back to the team", me.name, reason) });
      after = { to: [o.leadUid, o.supUid], title: "↩ Correct the goods note: " + o.customerName, body: o.no + " · " + (o.moveNo || "") + " · " + reason, href: href(o.id), high: true };
    } else if (d.op === "fixed") {
      only(inTeam || handle, "Only the team or the supervisor can do this.");
      need(["fix"]);
      const m = await note(); if (!m) return;
      tx.update(ref, { status: "picked", fixNote: "", history: hist("Corrected – check again", me.name) });
      after = { to: [o.supUid], title: "🔎 Corrected, please check: " + o.customerName, body: o.no + " · " + (m.data().no || ""), href: href(o.id), high: true };
    } else if (d.op === "approve") {
      only(me.mgr || me.owner, "Only a manager or above gives the final approval.");
      need(["checked"]);
      if (o.checkedByUid === me.uid && !me.owner) stop("You cross-checked this order yourself. Another manager must approve it.", "permission-denied");
      const m = await note(); if (!m) return;
      if (goods(m.data()) !== o.checkGoods) return recheck();
      // 8.9.220 Goods IN: the truck was released after the offloading, so nobody is left to sign – the approval finishes the order
      const left = o.type === "in" && o.schedId ? await tx.get(db().collection("schedorders").doc(o.schedId)) : null, q = left && left.exists && left.data().truckOutAt ? left.data() : null;
      if (q) {
        tx.update(ref, { status: "released", approvedBy: me.name, approvedByUid: me.uid, approvedAt: now, relName: q.drvName || "", relAt: now, relBy: me.name, relByUid: me.uid, history: hist("Final approval – finished", me.name, d.note) });
        after = { to: [o.leadUid, o.supUid], title: "🏁 Received: " + o.customerName, body: o.no + " · " + (m.data().no || "") + " · approved by " + me.name, href: href(o.id) };
        return;
      }
      tx.update(ref, { status: "approved", approvedBy: me.name, approvedByUid: me.uid, approvedAt: now, history: hist("Final approval", me.name, d.note) });
      after = { to: [o.leadUid, o.supUid], title: "✅ Approved – " + (o.type === "out" ? "release the goods: " : "sign with the driver: ") + o.customerName, body: o.no + " · " + (m.data().no || "") + " · approved by " + me.name, href: href(o.id), high: true };
    } else if (d.op === "release") {
      only(handle, "Only the supervisor of " + o.whName + " or a manager releases the truck.");
      need(["approved"], "The goods can't be released before the final approval.");
      const name = txt(d.name, 80), sig = String(d.sig || "");
      if (!name) stop("Write the name of the person.");
      if (sig.indexOf("data:image/png;base64,") !== 0 || sig.length > 200000 || sig.length < 200) stop("The signature is missing.");
      const m = await note(); if (!m) return;
      if (goods(m.data()) !== o.checkGoods) return recheck();
      tx.update(m.ref, { otherSig: sig, otherName: name, updatedAt: now });
      tx.update(ref, { status: "released", relName: name, relPhone: txt(d.phone, 30), relId: txt(d.idNo, 30), relVehicle: txt(d.vehicle, 40), relAt: now, relBy: me.name, relByUid: me.uid, history: hist((o.type === "out" ? "Released to " : "Signed by ") + name, me.name) });
      after = { to: [o.supUid, o.approvedByUid], title: "🏁 Finished: " + o.customerName, body: o.no + " · signed by " + name, href: href(o.id) };
    } else stop("Unknown request.", "invalid-argument");
  });
  if (after) await ping(after.to, me, after);
  if (soft) stop(soft);
  return { ok: true };
}

// ------------------------------------------------------------------ 8.9.219 our own schedule orders follow the same steps

/*
 * schedorders/{id}.flow (goods IN / OUT booked in the app; site visits and customer orders have none):
 * new → the supervisor of that warehouse gives the team (assigned) → the team makes the goods note (picked) → cross-check (checked)
 * → final approval by a manager or above (approved) → signature on the phone (released). "fix" = sent back to the team.
 * Only this function and coSched change flow, team and the check / approval fields (rules keep them closed for the app).
 */
async function schedStep(me, d) {
  const op = d.op.slice(2);
  if (op === "ping") return { ok: true, sched: true };
  const ref = db().collection("schedorders").doc(txt(d.id, 60) || "x"), s0 = await ref.get();
  if (!s0.exists || !(s0.data().flow || (op === "truck" && s0.data().custOrderId))) stop("Schedule order not found.", "not-found");
  const wh0 = s0.data().warehouse, handle = await mayHandle(me, wh0), now = Date.now(), whN = ((await warehouses()).filter((w) => w.id === wh0)[0] || {}).name || wh0;
  const link = "#/sched/o/" + ref.id;
  let after = null, soft = "";
  await db().runTransaction(async (tx) => {
    after = null; soft = "";
    const o = (await tx.get(ref)).data(), inTeam = o.leadUid === me.uid || (o.team || []).indexOf(me.uid) >= 0, mgr = me.mgr || me.owner;
    if (o.warehouse !== wh0) stop("The order was changed just now. Open it again.");
    const need = (st, msg) => { if (o.status === "cancelled" || st.indexOf(o.flow) < 0) stop(msg || "This order has already moved on. Open it again."); };
    const only = (ok, msg) => { if (!ok) stop(msg, "permission-denied"); };
    const put = (f) => tx.update(ref, Object.assign({ updatedAt: now }, f));
    const info = [o.no, whN, whenTxt(o)].join(" · ");
    const note = async () => {
      const m = o.moveId ? await tx.get(db().collection("whmoves").doc(o.moveId)) : null;
      if (m && m.exists && m.data().customerId === o.customerId && m.data().type === o.type) return m;
      put({ flow: "assigned", status: "working", moveId: "", moveNo: "", doneAt: null, actual: null, history: hist("The goods note was deleted – back to the team", me.name) });
      soft = "The goods note of this order was deleted. The order went back to the team to make it again.";
      return null;
    };
    const recheck = () => { put({ flow: "picked", history: hist("The goods note was changed after the check", me.name) }); soft = "The goods note was changed after the cross-check. The supervisor must check it again."; };

    if (op === "truck") { // 8.9.220 Goods IN: the truck goes after the offloading; the team goes on with the inventory
      only(handle, "Only the supervisor of " + whN + " or a manager releases the truck.");
      if (o.type !== "in") stop("A dispatch truck is released at the end, with the signature.");
      if (o.status === "cancelled" || !o.startedAt || !(o.flow ? ["assigned", "picked", "fix", "checked"].indexOf(o.flow) >= 0 : o.status === "working")) stop("The truck can be released after the offloading has started.");
      if (o.truckOutAt) stop("The truck is already released.");
      const name = txt(d.name, 80), sig = String(d.sig || "");
      if (sig && (sig.indexOf("data:image/png;base64,") !== 0 || sig.length > 200000 || !name)) stop("Write the name of the driver and sign again.");
      const m = sig && o.moveId ? await tx.get(db().collection("whmoves").doc(o.moveId)) : null;
      if (m && m.exists && !m.data().otherSig) tx.update(m.ref, { otherSig: sig, otherName: name, updatedAt: now });
      put(Object.assign({ truckOutAt: now, truckOutBy: me.name, drvName: name, drvSig: sig, history: hist("Truck released", me.name, name ? "Driver: " + name + (sig ? " · signed" : "") : "") }, o.workEndAt || o.doneAt ? {} : { workEndAt: now, workEndBy: me.name }));
      after = { to: [o.leadUid], title: "🚚 Truck released: " + o.customerName, body: o.no + " · by " + me.name };
    } else if (op === "accept") { // also: change the team while the goods note is not made yet
      only(handle, "Only the supervisor of " + whN + " or a manager gives the team.");
      need(["new", "assigned"]);
      if (o.moveId) stop("The goods note is already made. The team can't be changed any more.");
      const date = d.date || o.date, time = d.time === undefined ? o.time || "" : String(d.time || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (time && !/^\d{2}:\d{2}$/.test(time))) stop("Choose the date and time.");
      const moved = date !== o.date || time !== (o.time || "");
      if (date !== o.date && date < kuwait().date) stop("The new date is in the past.");
      let same = false;
      if (moved && time) {
        const bk = await booked((q) => tx.get(q), wh0, date, ref.id), x = hit(bk, minOf(time));
        same = !!x;
        if (x && d.over !== true) { const nx = nextFree(bk, minOf(time)); stop("This time is already booked: " + hm(x.at) + " " + x.who.trim() + ". " + (nx ? "Next free time: " + nx + "." : "Choose another day.")); }
      }
      const lead = txt(d.lead, 60), pack = txt(d.pack, 60);
      if (!lead) stop("Choose the responsible person.");
      const ids = Array.from(new Set([lead, pack].concat(Array.isArray(d.team) ? d.team.map((x) => txt(x, 60)) : []).filter(Boolean))).slice(0, 20);
      const us = await tx.getAll(...ids.map((u) => db().collection("users").doc(u)));
      us.forEach((u) => { if (!u.exists || u.data().active !== true) stop("One of the team is not active any more."); });
      const L = us[0].data(), nameOf = (id) => us[ids.indexOf(id)].data().name || "";
      if (!(L.wh === true || ["supervisor", "manager", "admin"].indexOf(L.role) >= 0)) stop((L.name || "The responsible person") + " can't make goods notes. Tick “Warehouse IN/OUT” on People, or choose someone else.");
      const names = us.map((u) => u.data().name || ""), first = o.flow === "new", say = txt(d.note, 300), old = o.team || [];
      put(Object.assign({ flow: "assigned", date, time, team: ids, teamNames: names, leadUid: lead, leadName: names[0], packUid: pack, packName: pack ? nameOf(pack) : "", teamNote: say, supUid: me.uid, supName: me.name, acceptedAt: o.acceptedAt || now,
        history: hist((first ? "Team given · ⭐ " : "Team changed · ⭐ ") + names[0] + (pack ? " · 📦 " + nameOf(pack) : "") + (moved ? " · " + whenTxt({ date, time }) : "") + (same ? " · same time as another booking" : ""), me.name, say) }));
      after = { to: ids.filter((u) => first || moved || lead !== o.leadUid || old.indexOf(u) < 0), title: (o.type === "out" ? "▲ Prepare goods: " : "▼ Receive goods: ") + o.customerName, body: [o.no, whN, whenTxt({ date, time }), "⭐ " + names[0], pack ? "📦 Packing: " + nameOf(pack) : "", say].filter(Boolean).join(" · "), high: true };
    } else if (op === "cancel") {
      only(handle || o.createdByUid === me.uid, "Only the supervisor of " + whN + ", the person who booked it or a manager can cancel.");
      const reason = txt(d.reason, 300);
      if (!reason) stop("Write the reason.");
      need(["new", "assigned"], "It is too late to cancel: the goods note is already made.");
      if (o.moveId) stop("The goods note is already made. Delete the note first.");
      put({ status: "cancelled", cancelNote: reason, history: hist("Cancelled", me.name, reason) });
      after = { to: (o.team || []).concat([o.createdByUid, o.supUid]), title: "✖ Cancelled: " + o.customerName, body: info + " · " + reason };
    } else if (op === "reopen") {
      only(handle || o.createdByUid === me.uid, "Only the supervisor of " + whN + ", the person who booked it or a manager can do this.");
      if (o.status !== "cancelled") stop("This order is not cancelled.");
      put({ status: "scheduled", flow: "new", cancelNote: "", team: [], teamNames: [], leadUid: "", leadName: "", packUid: "", packName: "", teamNote: "", arrivedAt: null, startedAt: null, doneAt: null, goodsTemp: null, workEndAt: null, truckOutAt: null, drvName: "", drvSig: "", history: hist("Opened again", me.name) });
      after = { sup: true, title: "🗓️ Give a team: " + o.customerName, body: info, high: true };
    } else if (op === "check") {
      only(handle, "Only the supervisor of " + whN + " or a manager cross-checks.");
      need(["picked"]);
      const m = await note(); if (!m) return;
      if (m.data().createdByUid === me.uid && !me.owner) stop("You made this goods note yourself. Someone else must cross-check it.", "permission-denied");
      if (m.data().warehouse !== wh0) stop("The goods note is for another warehouse. Send it back to the team.");
      put({ flow: "checked", checkedBy: me.name, checkedByUid: me.uid, checkedAt: now, checkGoods: goods(m.data()), moveNo: m.data().no || o.moveNo, history: hist("Cross-checked", me.name, d.note) });
      after = { to: ["_managers"], title: "✔ Final approval needed: " + o.customerName, body: info + " · " + (m.data().no || "") + " · checked by " + me.name, high: true };
    } else if (op === "back") {
      const up = o.flow === "checked" || o.flow === "approved";
      only(up ? mgr : handle, up ? "Only a manager or above can send it back now." : "Only the supervisor of " + whN + " or a manager can do this.");
      need(["picked", "checked", "approved"]);
      const reason = txt(d.reason, 300);
      if (!reason) stop("Write what must be corrected.");
      put({ flow: "fix", fixNote: reason, history: hist("Sent back to the team", me.name, reason) });
      after = { to: [o.leadUid, o.supUid], title: "↩ Correct the goods note: " + o.customerName, body: o.no + " · " + (o.moveNo || "") + " · " + reason, high: true };
    } else if (op === "fixed") {
      only(inTeam || handle, "Only the team or the supervisor can do this.");
      need(["fix"]);
      const m = await note(); if (!m) return;
      put({ flow: "picked", fixNote: "", history: hist("Corrected – check again", me.name) });
      after = { to: [o.supUid], title: "🔎 Corrected, please check: " + o.customerName, body: o.no + " · " + (m.data().no || ""), high: true };
    } else if (op === "approve") {
      only(mgr, "Only a manager or above gives the final approval.");
      need(["checked"]);
      if (o.checkedByUid === me.uid && !me.owner) stop("You cross-checked this order yourself. Another manager must approve it.", "permission-denied");
      const m = await note(); if (!m) return;
      if (goods(m.data()) !== o.checkGoods) return recheck();
      if (o.type === "in" && o.truckOutAt) { // 8.9.220 the truck already left after the offloading: the approval finishes the job
        put({ flow: "released", approvedBy: me.name, approvedByUid: me.uid, approvedAt: now, relName: o.drvName || "", relAt: now, relBy: me.name, relByUid: me.uid, history: hist("Final approval – finished", me.name, d.note) });
        after = { to: [o.leadUid, o.supUid, o.createdByUid], title: "🏁 Received: " + o.customerName, body: o.no + " · " + (m.data().no || "") + " · approved by " + me.name };
        return;
      }
      put({ flow: "approved", approvedBy: me.name, approvedByUid: me.uid, approvedAt: now, history: hist("Final approval", me.name, d.note) });
      after = { to: [o.leadUid, o.supUid], title: "✅ Approved – " + (o.type === "out" ? "release the goods: " : "sign with the driver: ") + o.customerName, body: o.no + " · " + (m.data().no || "") + " · approved by " + me.name, high: true };
    } else if (op === "release") {
      only(handle, "Only the supervisor of " + whN + " or a manager releases the truck.");
      need(["approved"], "This is possible only after the final approval.");
      const name = txt(d.name, 80), sig = String(d.sig || "");
      if (!name) stop("Write the name of the person.");
      if (sig.indexOf("data:image/png;base64,") !== 0 || sig.length > 200000 || sig.length < 200) stop("The signature is missing.");
      const m = await note(); if (!m) return;
      if (goods(m.data()) !== o.checkGoods) return recheck();
      tx.update(m.ref, { otherSig: sig, otherName: name, updatedAt: now });
      put({ flow: "released", relName: name, relPhone: txt(d.phone, 30), relId: txt(d.idNo, 30), relVehicle: txt(d.vehicle, 40), relAt: now, relBy: me.name, relByUid: me.uid, history: hist((o.type === "out" ? "Released to " : "Signed by ") + name, me.name) });
      after = { to: [o.supUid, o.approvedByUid, o.createdByUid], title: (o.type === "out" ? "🏁 Dispatched: " : "🏁 Received: ") + o.customerName, body: o.no + " · signed by " + name };
    } else stop("Unknown request.", "invalid-argument");
  });
  if (after) await ping(after.sup ? await handlerIds(wh0) : after.to, me, Object.assign({ href: link }, after));
  if (soft) stop(soft);
  return { ok: true };
}
/** a booking was saved: tell the supervisor of that warehouse; the team saved the goods note: the cross-check starts */
async function schedFlow(ch, a, b) {
  const link = "#/sched/o/" + ch.after.id;
  if (!a || !a.flow || a.status === "cancelled") return null;
  if (a.flow === "new" && (!b || b.warehouse !== a.warehouse)) {
    const w = ((await warehouses()).filter((x) => x.id === a.warehouse)[0] || {}).name || a.warehouse;
    await ping(await handlerIds(a.warehouse), { uid: a.createdByUid || "server", name: a.createdBy || "" }, { title: "🗓️ New job for " + w + ": " + (a.customerName || ""), body: [a.type === "out" ? "▲ Goods OUT" : "▼ Goods IN", a.no, whenTxt(a), "give a team"].filter(Boolean).join(" · "), href: link, high: true });
    return null;
  }
  if (a.flow !== "assigned" || !a.moveId) return null;
  let o = null, by = "";
  await db().runTransaction(async (tx) => {
    o = null;
    // always the newest version: triggers can arrive late or twice
    const s = await tx.get(ch.after.ref), n = s.exists ? s.data() : null;
    if (!n || n.flow !== "assigned" || !n.moveId || n.status === "cancelled") return;
    const m = await tx.get(db().collection("whmoves").doc(n.moveId));
    by = (m.exists && m.data().createdByUid) || n.leadUid;
    tx.update(ch.after.ref, { flow: "picked", pickedAt: Date.now(), noteByUid: by });
    o = n;
  });
  if (o) {
    const l = await handlerIds(o.warehouse);
    await ping(o.supUid && o.supUid !== by ? l.filter((i) => i !== "_office").concat([o.supUid]) : l.concat(["_managers"]), { uid: by || "server", name: o.doneBy || o.leadName || "" },
      { title: "🔎 Please cross-check: " + o.customerName, body: o.no + " · " + (o.moveNo || "") + " · by " + (o.doneBy || o.leadName || ""), href: link, high: true });
  }
  return null;
}

// ------------------------------------------------------------------ our side: customer logins (EZ Management only)

const cleanPerms = (p) => PERMS.reduce((a, k) => { a[k] = hasPerm(p, k); return a; }, {});
const goodMail = (m) => { const e = txt(m, 120).toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) stop("The email doesn't look right."); return e; };
const mailErr = (e, t) => stop(e && e.code === "auth/email-already-exists" ? "This email already has a login (staff or customer). Use another email." : t + (e.message || e));
const goodPw = (pw) => { if (typeof pw !== "string" || pw.length < 8 || pw.length > 64) stop("The password needs at least 8 characters."); return pw; };
async function logins(me, d) {
  if (!me.owner) stop("Only EZ Management manages customer logins.", "permission-denied");
  const col = db().collection("custusers"), au = admin.auth();
  if (d.op === "logins") return { cbm: true, d3: true, mail: true, quote: true, list: list(await col.get()).map((u) => ({ uid: u.id, customerId: u.customerId, customerName: u.customerName || "", name: u.name || "", email: u.email || "", phone: u.phone || "", active: u.active === true, perms: cleanPerms(u.perms), lastAt: u.lastAt || 0 })) };
  if (d.op === "loginNew") {
    const email = goodMail(d.email), name = txt(d.name, 80), pw = goodPw(d.password);
    if (!name) stop("Write the person's name.");
    const c = await db().collection("customers").doc(txt(d.customerId, 60) || "x").get();
    if (!c.exists) stop("Choose the customer.");
    let u;
    try { u = await au.createUser({ email, password: pw, displayName: name }); }
    catch (e) { mailErr(e, "Couldn't create the login: "); }
    try {
      await au.setCustomUserClaims(u.uid, { cust: true });
      await col.doc(u.uid).set({ customerId: c.id, customerName: c.data().name || "", name, email, phone: txt(d.phone, 30), perms: cleanPerms(d.perms), active: true, mustChangePw: true, at: Date.now(), by: me.name, byUid: me.uid });
    } catch (e) { await au.deleteUser(u.uid).catch(() => {}); throw e; }
    return { uid: u.uid };
  }
  const uid = txt(d.uid, 60), s = uid ? await col.doc(uid).get() : null;
  if (!s || !s.exists) stop("Login not found.", "not-found");
  if (d.op === "loginSet") {
    const f = {};
    if (d.perms) f.perms = cleanPerms(d.perms);
    if (d.name !== undefined) { f.name = txt(d.name, 80); if (!f.name) stop("Write the person's name."); }
    if (d.phone !== undefined) f.phone = txt(d.phone, 30);
    if (d.email !== undefined) { // the same login gets another email: password, ticks and company stay, the old email stops working
      const m = goodMail(d.email);
      if (m !== s.data().email) {
        try { await au.updateUser(uid, { email: m }); } catch (e) { mailErr(e, "Couldn't change the email: "); }
        await au.revokeRefreshTokens(uid);
        Object.assign(f, { email: m, emailWas: s.data().email || "", emailAt: Date.now(), emailBy: me.name });
      }
    }
    if (typeof d.active === "boolean") { f.active = d.active; await au.updateUser(uid, { disabled: !d.active }); if (!d.active) await au.revokeRefreshTokens(uid); }
    await s.ref.update(f);
    return { ok: true };
  }
  if (d.op === "loginPw") { await au.updateUser(uid, { password: goodPw(d.password) }); await au.revokeRefreshTokens(uid); await s.ref.update({ mustChangePw: true }); return { ok: true }; }
  if (d.op === "loginDel") {
    try { await au.deleteUser(uid); } catch (e) { if (e.code !== "auth/user-not-found") throw e; }
    await s.ref.delete();
    return { ok: true };
  }
  return stop("Unknown request.", "invalid-argument");
}

exports.custdesk = functions.runWith({ memory: "512MB", timeoutSeconds: 60 }).https.onCall(async (data, ctx) => {
  if (!ctx.auth) stop("Please sign in again.", "unauthenticated");
  const d = data || {}, me = await staffOf(ctx.auth.uid);
  if (d.op === "file") { // supervisors and above, or the team of that order
    const o = (await db().collection("custorders").doc(txt(d.id, 60) || "x").get()).data();
    if (!o || !(me.office || o.leadUid === me.uid || (o.team || []).indexOf(me.uid) >= 0)) stop("Only the office and the team open the customer's files.", "permission-denied");
    return readFile(d.fid, (f) => f.orderId === d.id);
  }
  if (/^quote/.test(String(d.op || ""))) return Q.desk(me, d);
  if (/^s_/.test(String(d.op || ""))) return schedStep(me, d);
  return /^login/.test(String(d.op || "")) ? logins(me, d) : step(me, d);
});

// ------------------------------------------------------------------ the schedule order moves → the customer order follows

exports.coSched = functions.firestore.document("schedorders/{id}").onWrite(async (ch) => {
  const a = ch.after.exists ? ch.after.data() : null, b = ch.before.exists ? ch.before.data() : null, x = a || b;
  if (x && !x.custOrderId) return schedFlow(ch, a, b);
  if (!x) return null;
  const ref = db().collection("custorders").doc(x.custOrderId), sid = ch.after.id;
  const by = { uid: (x.leadUid) || "server", name: x.leadName || "" };
  let msg = null;
  await db().runTransaction(async (tx) => {
    msg = null;
    // always the newest version: triggers can arrive late or twice
    const [s, live] = await Promise.all([tx.get(ref), tx.get(ch.after.ref)]), o = s.exists ? s.data() : null, n = live.exists ? live.data() : null;
    if (!o || o.schedId !== sid || BEFORE_NOTE.indexOf(o.status) < 0 || o.status === "new") return;
    if (!n || n.status === "cancelled") {
      tx.update(ref, { status: "new", schedId: "", schedNo: "", leadUid: "", leadName: "", team: [], teamNames: [], job: FV().delete(), jobChanged: false, history: hist("The schedule order was cancelled – accept it again", "") });
      msg = { sup: true, title: "↩ Customer order needs a team again: " + o.customerName, body: o.no + " · " + o.whName };
      return;
    }
    const f = {};
    if (n.date !== o.planDate || (n.time || "") !== (o.planTime || "")) { f.planDate = n.date; f.planTime = n.time || ""; f.history = hist("New date and time " + whenTxt(n), n.postponedBy || ""); }
    if (n.leadUid !== o.leadUid || JSON.stringify(n.team || []) !== JSON.stringify(o.team || [])) Object.assign(f, { leadUid: n.leadUid || "", leadName: n.leadName || "", team: n.team || [], teamNames: n.teamNames || [] });
    if (n.moveId) {
      Object.assign(f, { status: "picked", moveId: n.moveId, moveNo: n.moveNo || "", pickedAt: Date.now(), history: hist("Goods note " + (n.moveNo || "") + " saved by the team", n.doneBy || n.leadName) });
      msg = { title: "🔎 Please cross-check: " + o.customerName, body: o.no + " · " + (n.moveNo || "") + " · by " + (n.doneBy || n.leadName || "") };
    } else {
      const st = n.status === "scheduled" ? "assigned" : "working";
      if (st !== o.status) f.status = st;
    }
    if (Object.keys(f).length) tx.update(ref, f);
  });
  if (msg) {
    const o = (await ref.get()).data(), l = await handlerIds(o.wh);
    // the supervisor who accepted it; when that is the same person who makes the note, everyone who may check
    const to = msg.sup ? l : o.supUid && o.supUid !== o.leadUid ? l.filter((i) => i !== "_office").concat([o.supUid]) : l.concat(["_managers"]);
    await ping(to, by, { title: msg.title, body: msg.body, href: href(ref.id), high: true });
  }
  return null;
});

/**
 * 8.9.220 (owner: "maybe the supervisor didn't notice"): a customer order nobody has accepted is reminded again and again until somebody acts:
 * the supervisors of that warehouse every 15 minutes, managers and EZ Management every 30 minutes; 6 am – 10 pm Kuwait time.
 */
const REMIND = 15 * 60000;
async function remind(now) {
  now = now || Date.now();
  const k = new Date(now + 3 * 3600000), h = k.getUTCHours(), today = k.toISOString().slice(0, 10);
  if (h < 6 || h >= 22) return 0;
  let n = 0;
  for (const s of (await db().collection("custorders").where("status", "==", "new").get()).docs) {
    try {
      const o = s.data();
      if (!o.at || now - Math.max(o.at, o.remAt || 0) < REMIND - 60000) continue;
      if (o.date < new Date(now + 3 * 3600000 - 3 * 86400000).toISOString().slice(0, 10)) continue; // forgotten for days: it stays on Home, no more messages
      const again = await db().runTransaction(async (tx) => {
        const c = (await tx.get(s.ref)).data();
        if (!c || c.status !== "new") return 0;
        tx.update(s.ref, { remAt: now, remN: (c.remN || 0) + 1 });
        return (c.remN || 0) + 1;
      });
      if (!again) continue;
      const to = await handlerIds(o.wh), m = Math.round((now - o.at) / 60000), w = m < 60 ? m + " min" : m < 1440 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : Math.floor(m / 1440) + " day(s)";
      if (again % 2 === 0 && to.indexOf("_office") < 0) to.push("_managers");
      await ping(to, { uid: "server", name: "EZ-STORAGES" }, { title: "⏰ Customer order not accepted yet: " + o.customerName, body: [o.no, o.type === "out" ? "▲ Goods OUT" : "▼ Goods IN", o.whName, whenTxt(o), (o.date < today ? "the date has passed · " : "") + "waiting " + w].join(" · "), href: href(s.id), high: true });
      n++;
    } catch (x) { console.error("coRemind", s.id, x.message); } // one bad order never stops the others
  }
  return n;
}
exports.coRemind = functions.pubsub.schedule("*/5 * * * *").timeZone("Asia/Kuwait").onRun(() => remind());
exports._remind = remind;
exports._t = { stockRows, small };
