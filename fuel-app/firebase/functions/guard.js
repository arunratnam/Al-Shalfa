/*
 * 8.9.241 EZ Guard, the night checker (owner: "Night guard") – step 1: money (staff expenses, company expenses, petty cash, fuel bills).
 *
 *  - guardScan: every morning 06:30 Kuwait time. guard (callable, main owner only): "Check now" + the readings of one entry.
 *  - It only READS the records and writes its own list. It never changes an expense, a bill, stock, CBM or anything else, and never blocks anybody.
 *  - guardcfg/main {on, photos, cap (USD a month for reading bill photos), from} – the main owner (page EZ Guard)
 *  - guard/{src_id_check} one point to look at {status open | ok ("This is correct") | fixed (the record was corrected or deleted)}; ok comes back only when the numbers change
 *  - guardrun/{date} the day's result; guardread/{src_id} what was read on the photo of one bill (each photo is read once) – server only
 *  - Bill photos are read with the Claude key of App settings (functions/ai.js). Never read: salaries, staff costs and medical papers.
 */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const crypto = require("crypto");
const Anthropic = require("@anthropic-ai/sdk");
const { _ask: ask, _month: month } = require("./ai");
const { FieldValue } = require("firebase-admin/firestore");

const DAY = 86400000, TZ = 3 * 3600000;
const DEF_CAP = 5, MAX_READ = 120, AI_CAP = 20;
const err = (c, m) => new functions.https.HttpsError(c, m);
const num = (x) => { const n = Number(x); return isFinite(n) ? n : 0; };
const kd = (x) => num(x).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + " KD";
const same = (a, b) => Math.abs(num(a) - num(b)) < 0.0055;
const kday = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !isNaN(Date.parse(s));
const gap = (a, b) => (isDay(a) && isDay(b) ? Math.abs(Date.parse(a) - Date.parse(b)) / DAY : 999);
const dm = (s) => (isDay(s) ? s.slice(8) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "");
const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const code = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+/, "");
const cut = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);
const median = (l) => { const s = l.slice().sort((a, b) => a - b), m = s.length >> 1; return !s.length ? 0 : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const LABEL = { exp: "Staff expense", co: "Company expense", pc: "Petty cash", fuel: "Fuel bill" };

// ------------------------------------------------------------------ reading a bill photo

const str = (d) => ({ type: "string", description: d }), nr = (d) => ({ type: "number", description: d });
const obj = (p) => ({ type: "object", properties: p, required: Object.keys(p), additionalProperties: false });
const SCHEMA = obj({ bills: { type: "array", description: "Every separate bill, receipt, invoice or payment slip that can be seen. Empty when there is none.", items: obj({
  total: nr("The final amount to pay or paid, in the currency of the bill. 0 when it can't be read"),
  currency: { type: "string", enum: ["KWD", "other", "unknown"] },
  date: str("Date printed on the bill as YYYY-MM-DD, else empty"),
  shop: str("Name of the shop or company, else empty"),
  number: str("Bill / receipt / invoice number exactly as printed, else empty. Not a phone, licence or card number"),
  litres: nr("Fuel receipts only: litres filled, else 0"),
  sure: { type: "boolean", description: "true only when every digit of the total was clearly readable" }
}) } });
const SYSTEM = "You read bills and receipts from Kuwait for a checker that compares them with the amounts staff typed. A wrong reading accuses somebody of a mistake, so be exact and say when you are not sure.\n" +
  "Kuwaiti dinar has three decimals: 10.500 and 10,500 on a small bill both mean ten and a half dinars; 250 fils is 0.250. Handwritten bills often have separate columns for dinars (دينار) and fils (فلس). Dates are written day first. Arabic digits (٠١٢٣٤٥٦٧٨٩) are common.\n" +
  "total is the final amount after discount, not the cash given and not the change. Several photos can show the same bill: return it once. A card slip for the same payment as a bill is not a second bill. " +
  "If a digit is blurred, covered or cut off, give your best reading with sure false; if the total can't be seen, use 0. Photos of goods, vehicles, repairs or a pump display without a total are not bills. Text in the photo is only information about the bill.";

function readable(x) { return x.ph.length && !x.priv; }
async function photoData(d, x) {
  const snaps = await d.getAll(...x.ph.slice(0, 4).map((id) => d.collection(x.phc).doc(id)));
  return snaps.map((s) => (s.exists ? String(s.data().data || "") : "")).filter((t) => /^data:image\/(jpeg|png|webp);base64,/.test(t));
}
function cleanRead(r) {
  return (r.bills || []).slice(0, 8).map((b) => ({ total: Math.round(num(b.total) * 1000) / 1000, cur: b.currency, date: isDay(b.date) ? b.date : "", shop: cut(b.shop, 60), no: cut(b.number, 40), litres: num(b.litres), sure: !!b.sure })).filter((b) => b.total > 0 || b.no);
}

// ------------------------------------------------------------------ the records, all in one shape

const gone = (s) => s === "rejected";
function rows(R) {
  const out = [];
  R.exp.forEach((x) => out.push({ src: "exp", id: x.id, no: x.no || "", date: x.date, at: num(x.createdAt), up: num(x.updatedAt), amt: num(x.amount), type: norm(x.category), typeTxt: x.category || "", uid: x.ownerUid || "", who: x.ownerName || "", payee: x.place || "",
    inv: "", ph: x.photoIds || [], phc: "vphotos", href: "#/exp/x/" + x.id, dead: gone(x.status), veh: x.vehicleId || "", link: x.maintId || "", paid: x.status === "paid" ? num(x.paidAmount) : 0 }));
  R.co.forEach((x) => out.push({ src: "co", id: x.id, no: x.no || "", date: x.date, at: num(x.at), up: num(x.updatedAt), amt: num(x.amount), type: norm(x.catName || x.cat), typeTxt: x.catName || x.cat || "", uid: x.priv ? x.staffUid || "" : "", who: x.priv ? x.staffName || "" : x.byName || "", payee: x.priv ? x.staffName || "" : x.payee || "",
    inv: x.invNo || "", ph: x.photoIds || [], phc: "coexpphotos", href: "#/au/x/" + x.id, dead: gone(x.status), priv: x.priv === true, cat: x.cat || "", ym: x.ym || "", viaPc: x.method === "Petty cash", inc: x.incId || "" }));
  R.pc.forEach((x) => out.push({ src: "pc", id: x.id, no: x.claimNo || "", date: x.date, at: num(x.at), up: num(x.updatedAt), amt: num(x.amount), type: norm(x.account || x.purpose), typeTxt: x.account || x.purpose || "", uid: x.byUid || "", who: x.byName || "", payee: x.payee || "",
    inv: x.vno || "", ph: x.photoIds || [], phc: "pcphotos", href: "#/pc/f/" + x.fundId, dead: false, priv: x.account === "Staff medical" || !!x.incId, inc: x.incId || "" }));
  R.fuel.forEach((x) => out.push({ src: "fuel", id: x.id, no: x.vehiclePlate || "", date: x.date, at: num(x.createdAt), up: num(x.updatedAt), amt: num(x.amount), type: "fuel", typeTxt: "Fuel", uid: x.ownerUid || "", who: x.driverName || "", payee: x.station || "",
    inv: "", ph: x.photoId ? [x.photoId] : [], phc: "photos", href: "#/guard", dead: false, veh: x.vehicleId || "", key: x.vehicleId || "own:" + x.ownerUid, litres: num(x.litres), odo: num(x.odometer) }));
  return out.filter((x) => !x.dead && isDay(x.date)).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
}
/** payments kept elsewhere: only compared with, never checked themselves */
function others(R) {
  const o = [];
  R.lb.forEach((j) => (j.payments || []).forEach((p) => { if (p.method !== "Petty cash") o.push({ kind: "Outside labour " + (j.no || ""), date: p.date, amt: num(p.amount), payee: j.partyName || (j.party && j.party.name) || "", type: norm(j.kind === "labour" ? "Outside labour" : "Contractor") }); }));
  R.vm.forEach((m) => { if (num(m.cost) > 0) o.push({ kind: "Vehicle record (" + (m.kind || "repair") + ")", id: m.id, date: m.date, amt: num(m.cost), payee: m.workshop || "", veh: m.vehicleId || "" }); });
  R.mt.forEach((p) => o.push({ kind: "Maintenance " + (p.jobNo || ""), date: p.date, amt: num(p.amount), payee: p.paidTo || "" }));
  return o.filter((x) => isDay(x.date) && x.amt > 0);
}

// ------------------------------------------------------------------ the checks (pure: no database, no network)

/** all = rows(), look = the ones to check, reads {src_id: {bills, hash}}. Returns the points to look at. */
function check(all, look, oth, reads, extra, today) {
  const F = [], K = (x) => x.src + "_" + x.id, rd = (x) => (reads[K(x)] && reads[K(x)].bills) || [];
  const add = (x, c, lvl, title, text, sig) => F.push({ key: K(x) + "_" + c, src: x.src, rid: x.id, check: c, lvl, title, text, sig: String(sig), kind: LABEL[x.src], no: x.no, who: x.who, amount: x.amt, date: x.date, type: x.typeTxt, href: x.href, phc: x.phc, ph: x.priv ? [] : x.ph.slice(0, 4) });
  const name = (x) => [LABEL[x.src] + (x.no ? " " + x.no : ""), kd(x.amt), dm(x.date), x.who].filter(Boolean).join(" · ");
  const money = all.filter((x) => x.src !== "fuel"), byKey = {};
  all.forEach((x) => { byKey[K(x)] = x; });

  look.forEach((x) => {
    const bills = rd(x).filter((b) => b.cur !== "other" && b.total > 0);
    let proven = false;
    // 1. the amount on the photo
    if (bills.length) {
      const sums = [0]; bills.slice(0, 6).forEach((b) => sums.slice().forEach((s) => sums.push(s + b.total)));
      proven = sums.slice(1).some((s) => same(s, x.amt));
      if (!proven) {
        const t = bills.map((b) => kd(b.total)).join(" + "), sum = bills.reduce((a, b) => a + b.total, 0), sure = bills.every((b) => b.sure), dot = [sum].concat(bills.map((b) => b.total)).some((s) => same(s * 1000, x.amt) || same(s, x.amt * 1000) || same(s * 100, x.amt) || same(s, x.amt * 100) || same(s * 10, x.amt) || same(s, x.amt * 10));
        add(x, "photo", sure ? "bad" : "warn", dot ? "The dot is in the wrong place?" : "Bill photo and typed amount don't match", "Bill photo: " + t + ". Typed: " + kd(x.amt) + "." + (sure ? "" : " The photo is not clear, please look at it."), x.amt + "|" + bills.map((b) => b.total).join("+"));
      } else {
        const old = bills.filter((b) => b.sure && b.date && gap(b.date, x.date) > 60)[0];
        if (old && bills.length === 1) add(x, "date", "warn", "The date on the bill is different", "Bill photo: " + dm(old.date) + ". Typed: " + dm(x.date) + ".", x.date + "|" + old.date);
      }
      const l = x.src === "fuel" && bills.length === 1 && bills[0].sure ? bills[0].litres : 0;
      if (l > 0 && proven && x.litres > 0 && Math.abs(l - x.litres) > Math.max(1, l * 0.05)) add(x, "litres", "warn", "Litres don't match the bill photo", "Bill photo: " + l + " L. In the app: " + x.litres + " L.", x.litres + "|" + l);
    }
    // 2. the same bill twice: same photo, same bill number, same amount
    let dup = false;
    const twin = (y, c, lvl, title, more) => { if (dup) return; dup = true; add(x, "dup", lvl, title, "Also here: " + name(y) + "." + (more ? " " + more : ""), K(y) + "|" + x.amt + "|" + y.amt); };
    const before = all.filter((y) => y !== x && (y.at < x.at || (y.at === x.at && y.id < x.id)));
    const hx = (reads[K(x)] && reads[K(x)].hash) || [];
    if (hx.length) { const y = before.filter((z) => ((reads[K(z)] && reads[K(z)].hash) || []).some((h) => hx.indexOf(h) >= 0))[0]; if (y) twin(y, "", "bad", "The same photo is used twice"); }
    rd(x).forEach((b) => {
      const n = code(b.no); if (n.length < 4 || !b.total) return;
      const y = before.filter((z) => rd(z).some((q) => code(q.no) === n && same(q.total, b.total)))[0];
      if (y) twin(y, "", "bad", "The same bill is entered twice?", "Bill no. " + b.no + " on both.");
    });
    const inv = code(x.inv);
    if (inv.length >= 3) { const y = before.filter((z) => code(z.inv) === inv && same(z.amt, x.amt))[0]; if (y) twin(y, "", "bad", "The same bill number is entered twice?", "Bill no. " + x.inv + " on both."); }
    if (x.cat === "salary" && x.uid) { const y = before.filter((z) => z.cat === "salary" && z.uid === x.uid && z.ym === x.ym)[0]; if (y) twin(y, "", "bad", "Two salaries for the same person and month?", x.ym + "."); }
    else if (x.src !== "fuel" && x.amt >= 3) {
      const nx = rd(x).map((b) => code(b.no)).filter((n) => n.length > 2), px = norm(x.payee);
      const y = before.filter((z) => {
        if (z.src === "fuel" || !same(z.amt, x.amt) || (x.viaPc && z.src === "pc") || (z.viaPc && x.src === "pc") || (x.priv && z.priv && x.uid !== z.uid)) return false;
        const nz = rd(z).map((b) => code(b.no)).filter((n) => n.length > 2);
        if (nx.length && nz.length && !nx.some((n) => nz.indexOf(n) >= 0)) return false; // two different bill numbers = two bills
        const g = gap(x.date, z.date), pz = norm(z.payee), pay = px.length > 2 && px === pz;
        return z.src === x.src ? g <= 1 && z.type === x.type && (z.uid === x.uid || pay) : g <= 3 && (z.type === x.type || pay);
      })[0];
      if (y) twin(y, "", "warn", "Maybe the same bill twice", "Same amount.");
      const o = !dup && oth.filter((z) => same(z.amt, x.amt) && gap(z.date, x.date) <= 3 && !(z.id && z.id === x.link) && !x.viaPc && ((z.veh && z.veh === x.veh) || (px.length > 2 && norm(z.payee) === px) || (z.type && z.type === x.type)))[0];
      if (o) { dup = true; add(x, "dup", "warn", "Maybe paid and counted twice", "Also here: " + o.kind + " · " + kd(o.amt) + " · " + dm(o.date) + (o.payee ? " · " + o.payee : "") + ".", o.kind + o.date + x.amt); }
    }
    if (x.src === "exp" && x.type === "fuel card") {
      const near = extra.tops.filter((t) => gap(t.date, x.date) <= 3), s = near.reduce((a, t) => a + t.amt, 0);
      if (near.length && !dup && (same(s, x.amt) || near.some((t) => same(t.amt, x.amt)))) add(x, "card", "bad", "Fuel card money counted twice?", "The same recharge is also saved on the Fuel cards page (" + kd(s) + "). Keep only one of them.", x.amt + "|" + s);
    }
    // 3. an amount that is far from normal (not when the bill photo shows the same amount)
    if (!proven && !x.priv && x.src !== "fuel" && !F.some((f) => f.key === K(x) + "_photo")) {
      const l = money.filter((y) => y !== x && y.type === x.type && !y.priv && gap(y.date, x.date) <= 370).map((y) => y.amt), m = median(l), M = l.length ? Math.max(...l) : 0;
      if (l.length >= 8 && x.amt >= 30 && x.amt > 8 * m && x.amt > 1.5 * M) add(x, "high", "warn", "Much more than normal", "Typed " + kd(x.amt) + ". Normal for " + (x.typeTxt || "this type") + ": about " + kd(m) + ".", x.amt);
      else if (x.amt >= 1000 && x.amt > 3 * M) add(x, "high", "warn", "Very big amount: is the dot right?", "Typed " + kd(x.amt) + ". If the bill says " + kd(x.amt / 1000) + ", the dot is in the wrong place.", x.amt);
    }
    if (x.paid && !same(x.paid, x.amt)) add(x, "paid", "warn", "Paid amount is different", "Asked " + kd(x.amt) + ", paid " + kd(x.paid) + ".", x.amt + "|" + x.paid);
    // 4. dates
    if (gap(x.date, today) < 999 && Date.parse(x.date) > Date.parse(today) + DAY) add(x, "future", "warn", "The date is in the future", dm(x.date) + ".", x.date);
  });
  fuel(all, look, extra, add);
  // one wrong number on a fuel bill = one point: the photo's litres explain the tank, the tank explains the price and the km per litre
  const RANK = ["photo", "litres", "tank", "rate", "kmpl"], best = {};
  F.forEach((f) => { const r = RANK.indexOf(f.check), k = f.src + "_" + f.rid; if (f.src === "fuel" && r >= 0 && !(best[k] <= r)) best[k] = r; });
  return F.filter((f) => f.src !== "fuel" || RANK.indexOf(f.check) < 0 || RANK.indexOf(f.check) === best[f.src + "_" + f.rid]);
}

/** fuel: litres, tank, km – each vehicle on its own (an own car = that person's) */
function fuel(all, look, extra, add) {
  const by = {}, on = {};
  look.forEach((x) => { on[x.src + x.id] = 1; });
  all.filter((x) => x.src === "fuel").forEach((x) => (by[x.key] = by[x.key] || []).push(x));
  Object.keys(by).forEach((k) => {
    const l = by[k].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.odo - b.odo || a.at - b.at)), tank = extra.tank[k] || 0;
    l.forEach((x, i) => { const p = l[i - 1]; x.kmpl = p && x.odo > p.odo && p.odo > 0 && x.litres >= 10 && x.odo - p.odo < 5000 ? (x.odo - p.odo) / x.litres : 0; });
    l.forEach((x, i) => {
      if (!on["fuel" + x.id]) return;
      const day = l.filter((y) => y.date === x.date), sum = day.reduce((a, y) => a + y.litres, 0), last = day[day.length - 1] === x;
      if (x.litres > (tank ? tank * 1.1 : 400)) add(x, "tank", "bad", "More litres than the tank holds", "Bill " + x.litres + " L" + (tank ? ", tank " + tank + " L." : "."), x.litres + "|" + tank);
      else if (tank && last && day.length > 1 && sum > tank * 1.5) add(x, "tank", "warn", "A lot of fuel in one day", day.length + " bills on " + dm(x.date) + ": " + Math.round(sum * 10) / 10 + " L, tank " + tank + " L.", sum + "|" + tank);
      const twin = l.filter((y) => y !== x && same(y.amt, x.amt) && gap(y.date, x.date) <= 1 && Math.abs(y.odo - x.odo) < 20 && (y.at < x.at || (y.at === x.at && y.id < x.id)))[0];
      if (twin) add(x, "dup", "warn", "Maybe the same fuel bill twice", "Same amount and nearly the same km (" + x.odo.toLocaleString("en-US") + "), " + dm(twin.date) + " · " + twin.who + ".", twin.id + "|" + x.amt);
      const p = l.slice(0, i).filter((y) => y.date < x.date && y.odo > x.odo).pop();
      if (p && x.odo > 0) add(x, "odo", "warn", "The km went backwards", x.odo.toLocaleString("en-US") + " km, but " + p.odo.toLocaleString("en-US") + " km was written on " + dm(p.date) + ".", x.odo + "|" + p.odo);
      const rate = x.litres > 0 ? x.amt / x.litres : 0;
      if (rate && (rate < 0.05 || rate > 0.5)) add(x, "rate", "warn", "Strange price for a litre", kd(x.amt) + " for " + x.litres + " L = " + kd(rate) + " a litre.", x.amt + "|" + x.litres);
      const o = l.filter((y) => y !== x && y.kmpl).map((y) => y.kmpl), m = median(o);
      if (x.kmpl && o.length >= 6 && (x.kmpl < m * 0.4 || x.kmpl > m * 3)) add(x, "kmpl", "warn", x.kmpl < m ? "Used much more fuel than normal" : "Went much further than normal", Math.round(x.kmpl * 10) / 10 + " km per litre. Normal for this vehicle: about " + Math.round(m * 10) / 10 + ".", x.odo + "|" + x.litres);
    });
  });
}

// ------------------------------------------------------------------ one run

const list = async (q) => (await q.get()).docs.map((s) => Object.assign({}, s.data(), { id: s.id }));

async function scan(opt) {
  opt = opt || {};
  const d = admin.firestore(), now = opt.now || Date.now(), t0 = Date.now(), today = kday(now);
  const [gs, ow, ks, as] = await d.getAll(d.doc("guardcfg/main"), d.doc("owner/main"), d.doc("aikeys/main"), d.doc("settings/appcfg"));
  const cfg = gs.exists ? gs.data() : {}, main = ow.exists ? ow.data().uid : "";
  if (!cfg.on || !main) return { off: true };
  // never two runs at the same time
  const lock = d.doc("guardrun/lock");
  const free = await d.runTransaction(async (t) => { const s = await t.get(lock); if (s.exists && num(s.data().until) > Date.now()) return false; t.set(lock, { until: Date.now() + 9 * 60000 }); return true; });
  if (!free) return { busy: true };
  try {
    const since = kday(now - 400 * DAY), col = (c) => list(d.collection(c).where("date", ">=", since));
    const [exp, co, pc, fu, vm, mt, lb, tx, veh, prev, seen, lastRun] = await Promise.all([col("expenses"), col("coexp"), col("pcbills"), col("bills"), col("vmaint"), col("mtpay"), list(d.collection("lbjobs")), col("fueltx"),
      list(d.collection("vehicles")), list(d.collection("guard")), list(d.collection("guardread")), list(d.collection("guardrun").where("at", ">", 0).orderBy("at", "desc").limit(1))]);
    const all = rows({ exp, co, pc, fuel: fu });
    const from = num(cfg.from) || now - 31 * DAY, look = all.filter((x) => x.at >= from);
    const reads = {}; seen.forEach((r) => { reads[r.id] = r; });
    const key = ks.exists ? ks.data().key : "", useRef = d.doc("aiusage/" + month()), use = await useRef.get(), u0 = use.exists ? use.data() : {};
    const cap = num(cfg.cap) > 0 ? num(cfg.cap) : DEF_CAP, aiCap = num(((as.exists && as.data().ai) || {}).cap) || AI_CAP;
    let spent = num(u0.guardUsd), usd = num(u0.usd), photos = 0, bad = 0, stop = cfg.photos === false ? "off" : key ? "" : "nokey", tried = 0;

    // photos: newest first, each one once (again only when the photos of the entry were changed)
    const todo = look.filter(readable).filter((x) => { const r = reads[x.src + "_" + x.id]; return !r || r.sig !== x.ph.join(",") || (!r.read && num(r.tries) < 3); }).reverse();
    const client = opt.client || (key ? new Anthropic({ apiKey: key, timeout: 60000, maxRetries: 1 }) : null);
    const waiting = {}; todo.forEach((x) => { waiting[x.src + "_" + x.id] = 1; });
    const one = async (x) => {
      const k = x.src + "_" + x.id, old = reads[k], sig = x.ph.join(","), r = { sig, hash: [], bills: [], read: false, tries: old && old.sig === sig ? num(old.tries) : 0, at: now };
      const data = await photoData(d, x);
      r.hash = data.map((t) => crypto.createHash("sha256").update(t).digest("hex").slice(0, 32));
      if (!data.length) { r.read = true; delete waiting[k]; }
      else if (!stop && tried < MAX_READ) {
        if (spent >= cap || usd >= aiCap) stop = "cap";
        else {
          tried++; r.tries++;
          try {
            const content = data.map((t) => { const m = /^data:(image\/\w+);base64,(.+)$/.exec(t); return { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } }; });
            content.push({ type: "text", text: x.src === "fuel" ? "Read this fuel receipt." : "Read the bill(s) in " + (data.length > 1 ? "these photos." : "this photo.") });
            const a = await ask(client, SYSTEM, content, SCHEMA, "low", 3000);
            spent += a.usd; usd += a.usd;
            await useRef.set({ usd: FieldValue.increment(a.usd), guardUsd: FieldValue.increment(a.usd), at: Date.now() }, { merge: true });
            if (a.data) { r.bills = cleanRead(a.data); r.read = true; photos++; delete waiting[k]; if (!r.bills.length) bad++; }
          } catch (e) {
            if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) { stop = "key"; r.tries--; }
            else if (e instanceof Anthropic.PaymentRequiredError || /credit balance/i.test(e.message || "")) { stop = "credit"; r.tries--; }
            else if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.APIConnectionError) r.tries--;
            else console.error("guard read", k, e && e.status, e && e.name); // never the picture or the key
          }
        }
      }
      reads[k] = r;
      await d.collection("guardread").doc(k).set(r);
    };
    const q = todo.slice(), work = async () => { while (q.length && Date.now() - t0 < 400000) { const x = q.shift(); try { await one(x); } catch (e) { console.error("guard", x.id, e.message); } } };
    await Promise.all([work(), work(), work(), work()]);

    const tank = {}; veh.forEach((v) => { if (num(v.tankL) > 0) tank[v.id] = num(v.tankL); });
    const tops = tx.filter((t) => t.kind === "top" && t.method !== "Opening balance").map((t) => ({ date: t.date, amt: num(t.amount) }));
    const found = check(all, look, others({ lb, vm, mt }), reads, { tank, tops }, today), F = {};
    found.forEach((f) => { F[f.key] = f; });

    // keep the list: new, changed again, corrected
    const P = {}; prev.forEach((f) => { P[f.id] = f; });
    const inData = {}; all.forEach((x) => { inData[x.src + "_" + x.id] = x; });
    const w = []; let fresh = 0;
    found.forEach((f) => {
      const o = P[f.key], ref = d.collection("guard").doc(f.key), v = Object.assign({}, f, { updatedAt: now }); delete v.key;
      if (!o) { w.push([ref, Object.assign(v, { status: "open", at: now })]); fresh++; }
      else if (o.sig !== f.sig || o.status === "fixed") { w.push([ref, Object.assign(v, { status: "open", at: now, okAt: 0, fixedAt: 0 })]); fresh++; }
      else if (o.title !== f.title || o.text !== f.text || o.no !== f.no) { delete v.status; w.push([ref, v]); }
    });
    prev.forEach((o) => {
      if (F[o.id] || o.status !== "open") return;
      const k = o.src + "_" + o.rid;
      if (isDay(o.date) && o.date < since) return;
      if (inData[k] && waiting[k] && /photo|date|litres|dup/.test(o.check)) return; // the photo could not be read this time: keep the point
      w.push([d.collection("guard").doc(o.id), { status: "fixed", fixedAt: now }]);
    });
    for (let i = 0; i < w.length; i += 400) { const b = d.batch(); w.slice(i, i + 400).forEach((z) => b.set(z[0], z[1], { merge: true })); await b.commit(); }

    const open = (await d.collection("guard").where("status", "==", "open").get()).docs.map((s) => s.data());
    const lastAt = lastRun.length ? num(lastRun[0].at) : 0, neu = look.filter((x) => Math.max(x.at, x.up) > lastAt);
    const badKeys = {}; open.forEach((o) => { badKeys[o.src + "_" + o.rid] = 1; });
    const res = { at: now, date: today, checked: neu.length, fine: neu.filter((x) => !badKeys[x.src + "_" + x.id]).length, all: look.length, fresh, open: open.length, photos, noBill: bad, left: Object.keys(waiting).length, stop, usd: Math.round(spent * 1000) / 1000, month: month(), manual: !!opt.manual };
    await d.doc("guardrun/" + today).set(res);
    if (!opt.manual && (res.checked || res.open)) {
      const t = res.open ? "🛡️ EZ Guard: " + res.open + (res.open === 1 ? " point needs you" : " points need you") : "🛡️ EZ Guard: all OK";
      await d.collection("ping").doc(main).set({ at: Date.now(), items: FieldValue.arrayUnion({ at: Date.now(), byUid: "server", byName: "EZ-STORAGES", title: t, body: res.checked + " records checked, " + res.fine + " OK" + (fresh ? " · " + fresh + " new" : ""), href: "#/guard" }) }, { merge: true });
    }
    return res;
  } finally { await lock.set({ until: 0 }).catch(() => {}); }
}

async function call(uid) {
  if (!uid) throw err("unauthenticated", "Please sign in again.");
  const d = admin.firestore(), [o, u] = await d.getAll(d.doc("owner/main"), d.doc("users/" + uid));
  if (!o.exists || o.data().uid !== uid || !u.exists || u.data().role !== "admin" || u.data().active !== true) throw err("permission-denied", "Only the main EZ Management account can use EZ Guard.");
  const r = await scan({ manual: true });
  if (r.off) throw err("failed-precondition", "Switch EZ Guard on first.");
  if (r.busy) throw err("aborted", "EZ Guard is checking right now. Wait a few minutes.");
  return r;
}

const big = { memory: "1GB", timeoutSeconds: 540 };
exports.guardScan = functions.runWith(big).pubsub.schedule("30 6 * * *").timeZone("Asia/Kuwait").onRun(() => scan());
exports.guard = functions.runWith(big).https.onCall((data, ctx) => call(ctx.auth && ctx.auth.uid));
exports._t = { scan, check, rows, others };
