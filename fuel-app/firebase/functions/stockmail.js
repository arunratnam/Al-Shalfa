/*
 * 8.9.102 Morning stock summary email (owner / IT: "every morning a stock summary – expiring food, low stock and frozen items for each
 * warehouse – emailed to me; read-only").
 *
 *  - mailkeys/stock {on, from (Gmail address), pass (Gmail app password), to (one or more addresses, comma), days (expiry window, default 30),
 *    lastAt, lastOk, lastMsg} – written by the main owner only (App settings → "📧 Morning stock email"). The password never leaves
 *    Firestore / this server.
 *  - stockMailDaily (scheduled, 08:00 Kuwait time): reads goods notes (whmoves), moves (whtransfers), approved stock counts (stockadj),
 *    item codes (whitems), jobs and customers – never changes any of them – works out the stock exactly like the app (inventory.js) and
 *    emails: per warehouse expired + expiring goods and frozen goods; low stock = item codes with a minimum (whitems.min) below it.
 *    Frozen = the goods note's job order is "frozen" (jobs.storageType) OR the item code is ticked frozen (whitems.frozen).
 *  - stockMail (callable, main owner): op "test" sends the email now.
 * The subject always starts with "[EZ Stock]" and says "ACTION NEEDED" or "All OK", so a mail filter / assistant can tell at a glance.
 */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const nodemailer = require("nodemailer");

function db() { if (!admin.apps.length) admin.initializeApp(); return admin.firestore(); }
const TZ = "Asia/Kuwait";
const DEF_WH = [{ id: "ardiya", name: "Ardiya" }, { id: "shuaiba", name: "Shuaiba" }, { id: "mina", name: "Mina Abdulla" }, { id: "yard", name: "Open Yard" }];
const PKG = { pallet: "Pallet", box: "Box", pcs: "Pieces", pq: "Pcs / Qty", crate: "Crate", cs: "Carton (small)", cm: "Carton (medium)", cl: "Carton (large)", c20: "Container 20ft", c40: "Container 40ft", other: "Other" };

// ---- the stock engine: the same rules as web/inventory.js build() (keep the two in step) ----
const EXPK = "~exp:";
const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const locOf = (x) => String(x || "").trim().toUpperCase().replace(/\s+/g, " ");
const expOk = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d || "")) ? String(d) : "");
const itemKey = (desc, pkg) => norm(desc) + "|" + (pkg || "");
const keyOf = (it) => it.stk || ((it.sku ? "sku:" + norm(it.sku) : itemKey(it.desc, it.pkg)) + (expOk(it.exp) ? EXPK + expOk(it.exp) : ""));
const baseOf = (ik) => String(ik || "").split(EXPK)[0];
const expOfKey = (ik) => String(ik || "").split(EXPK)[1] || "";
function units(it) { const per = Number(it.per) || 0; return (Number(it.qty) || 0) + (per > 1 && Number(it.loose) > 0 ? Number(it.loose) / per : 0); }
function pidList(v) { const o = []; String(v || "").split(/[,;\n]+/).forEach((x) => { x = x.trim().toUpperCase().replace(/\s+/g, " "); if (x && o.indexOf(x) < 0) o.push(x); }); return o; }
function parts(it, q) {
  const out = []; let left = q;
  (it.put || []).forEach((p) => {
    const pq = Math.min(Math.max(Number(p.qty) || 0, 0), left);
    if (!(pq > 0)) return;
    left -= pq;
    const same = out.filter((x) => x.loc === locOf(p.loc))[0];
    if (same) same.q += pq; else out.push({ loc: locOf(p.loc), q: pq });
  });
  if (left > 1e-9) { const same2 = out.filter((x) => x.loc === locOf(it.loc))[0]; if (same2) same2.q += left; else out.push({ loc: locOf(it.loc), q: left }); }
  return out;
}
function sortMoves(list) {
  return list.slice().sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.time || "").localeCompare(b.time || "") || (a.createdAt || 0) - (b.createdAt || 0));
}
/** moves = whmoves, trs = whtransfers + stockadj (kind "adj"). Buckets also keep `jobs` (job ids of the IN notes) for the frozen check. */
function build(moves, trs) {
  const B = {};
  function bucket(m, it, wh, ik, loc) {
    const k = m.customerId + "|" + wh + "|" + ik + "|" + loc;
    if (!B[k]) B[k] = { key: k, cust: m.customerId, custName: m.customerName || "", wh, ik, desc: it.desc || "", pkg: it.pkg || "", loc, qty: 0, cbm: 0,
      first: "", per: Number(it.per) > 1 ? Number(it.per) : 0, sku: it.sku || "", base: baseOf(ik), exp: expOfKey(ik), jobs: [] };
    return B[k];
  }
  const tl = (trs || []).filter((x) => x && x.status !== "cancelled" && x.customerId && x.date).map((t) => Object.assign({ isTr: true }, t));
  sortMoves(moves.concat(tl)).forEach((m) => {
    if (m.isTr) return m.kind === "adj" ? adjTr(m) : moveTr(m);
    if (!m.customerId || !m.date) return;
    const wh = m.warehouse || "";
    (m.items || []).forEach((it) => {
      const q = units(it);
      if (!(q > 0)) return;
      const c = Number(it.cbm) || 0, ik = keyOf(it), loc = locOf(it.loc);
      if (m.type !== "out") {
        parts(it, q).forEach((p) => {
          const b = bucket(m, it, wh, ik, p.loc), pc = (c * p.q) / q;
          b.qty += p.q; b.cbm += pc;
          const d0 = expOk(it.rcv) ? it.rcv : m.date;
          if (!b.first || d0 < b.first) b.first = d0;
          if (!b.per && Number(it.per) > 1) b.per = Number(it.per);
          if (m.customerName) b.custName = m.customerName;
          if (m.jobId && b.jobs.indexOf(m.jobId) < 0) b.jobs.push(m.jobId);
        });
        return;
      }
      const per = c / q; let rem = q; const exact = B[m.customerId + "|" + wh + "|" + ik + "|" + loc]; let list;
      if (it.stk || exact) list = [exact || bucket(m, it, wh, ik, loc)];
      else {
        const bs = baseOf(ik), ex = expOfKey(ik), dead = (x) => (x.exp && x.exp < m.date ? (it.expRet ? 0 : 1) : (it.expRet ? 1 : 0));
        list = Object.keys(B).map((k) => B[k]).filter((x) => x.cust === m.customerId && x.wh === wh && (x.ik === ik || (!ex && x.base === bs)) && x.qty > 0)
          .sort((a, b2) => dead(a) - dead(b2) || (a.exp || "9999").localeCompare(b2.exp || "9999") || (a.first || "").localeCompare(b2.first || ""));
        if (!list.length) list = [bucket(m, it, wh, ik, loc)];
      }
      list.forEach((x, i) => {
        if (rem <= 0) return;
        const take = i === list.length - 1 ? rem : Math.min(rem, Math.max(x.qty, 0));
        if (take <= 0) return;
        const pp = per > 0 ? per : x.qty > 0 ? x.cbm / x.qty : 0;
        x.qty -= take; x.cbm -= take * pp;
        if (Math.abs(x.qty) < 1e-9) { x.qty = 0; x.cbm = 0; }
        rem -= take;
      });
    });
  });
  function adjTr(t) {
    (t.lines || []).forEach((ln) => {
      const d = Number(ln.diff) || 0;
      if (!ln.ik || Math.abs(d) < 1e-9) return;
      const wh = ln.wh || "", loc = locOf(ln.loc), b = B[t.customerId + "|" + wh + "|" + ln.ik + "|" + loc] || bucket(t, ln, wh, ln.ik, loc);
      const pp = b.qty > 1e-9 && b.cbm > 0 ? b.cbm / b.qty : Number(ln.cbmEa) || 0, c = Math.abs(d) * pp;
      if (d > 0) { b.qty += d; b.cbm += c; if (!b.first) b.first = t.date; } else { b.qty += d; b.cbm -= c; if (Math.abs(b.qty) < 1e-9) { b.qty = 0; b.cbm = 0; } }
    });
  }
  function moveTr(t) {
    (t.lines || []).forEach((ln) => {
      const q = units(ln);
      if (!(q > 0) || !ln.ik) return;
      const fl = locOf(ln.fromLoc), tl2 = locOf(ln.toLoc), fw = t.fromWh || "", tw = t.toWh || fw;
      if (fw === tw && fl === tl2) return;
      const src = B[t.customerId + "|" + fw + "|" + ln.ik + "|" + fl] || bucket(t, ln, fw, ln.ik, fl);
      const pp = src.qty > 1e-9 ? src.cbm / src.qty : Number(ln.cbm) / q || 0, mc = q * pp;
      src.qty -= q; src.cbm -= mc;
      if (Math.abs(src.qty) < 1e-9) { src.qty = 0; src.cbm = 0; }
      const dst = bucket(t, { desc: src.desc || ln.desc, pkg: src.pkg || ln.pkg, per: src.per || ln.per, sku: src.sku || ln.sku }, tw, ln.ik, tl2);
      dst.qty += q; dst.cbm += mc;
      if (src.first && (!dst.first || src.first < dst.first)) dst.first = src.first;
      if (!dst.per && src.per) dst.per = src.per;
      if (!dst.desc) dst.desc = src.desc || ln.desc || "";
      if (!dst.pkg) dst.pkg = src.pkg || ln.pkg || "";
      src.jobs.forEach((j) => { if (dst.jobs.indexOf(j) < 0) dst.jobs.push(j); });
    });
  }
  return Object.keys(B).map((k) => B[k]);
}

// ---- the summary ----
function kwToday(now) { return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now || new Date()); }
function daysBetween(a, b) { return Math.round((new Date(b + "T12:00:00Z") - new Date(a + "T12:00:00Z")) / 864e5); }
function fmtDate(d) { if (!expOk(d)) return d || ""; const m = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]; return Number(d.slice(8)) + " " + m[Number(d.slice(5, 7)) - 1] + " " + d.slice(0, 4); }
function fq(q, per) {
  q = Number(q) || 0; per = Number(per) || 0;
  if (!(per > 1)) return String(Math.round(q * 100) / 100);
  let whole = Math.floor(q + 1e-6), loose = Math.round((q - whole) * per);
  if (loose >= per) { whole += 1; loose = 0; }
  return loose ? whole + " + " + loose + " pcs" : String(whole);
}
const n3 = (x) => (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3);

/** data = {moves, trs, items, jobs: {id: job}, whs: [{id, name}], custs: {id: name}}, today "YYYY-MM-DD", days = expiry window. Pure (testable). */
function summary(data, today, days) {
  days = Number(days) > 0 ? Number(days) : 30;
  const stock = build(data.moves || [], data.trs || []).filter((b) => b.qty > 1e-9);
  const items = data.items || [], jobs = data.jobs || {};
  const itemOf = {}; items.forEach((x) => { if (x.customerId && x.code) itemOf[x.customerId + "|sku:" + norm(x.code)] = x; });
  const whName = (id) => ((data.whs || DEF_WH).filter((w) => w.id === id)[0] || {}).name || id || "No warehouse";
  const cName = (b) => (data.custs || {})[b.cust] || b.custName || b.cust;
  const row = (b) => ({ customer: cName(b), item: b.desc + (b.sku ? " (" + b.sku + ")" : ""), pkg: PKG[b.pkg] || b.pkg || "", qty: fq(b.qty, b.per), cbm: n3(b.cbm), loc: b.loc || "—",
    exp: b.exp, days: b.exp ? daysBetween(today, b.exp) : null, since: b.first });
  const W = {};
  const wh = (id) => (W[id] = W[id] || { id, name: whName(id), expired: [], expiring: [], frozen: [] });
  stock.forEach((b) => {
    if (b.exp) {
      const d = daysBetween(today, b.exp);
      if (d < 0) wh(b.wh).expired.push(row(b));
      else if (d <= days) wh(b.wh).expiring.push(row(b));
    }
    const it = itemOf[b.cust + "|" + b.base];
    const fz = (it && it.frozen === true) || b.jobs.some((j) => jobs[j] && jobs[j].storageType === "frozen");
    if (fz) wh(b.wh).frozen.push(row(b));
  });
  Object.keys(W).forEach((k) => {
    W[k].expired.sort((a, b) => a.exp.localeCompare(b.exp));
    W[k].expiring.sort((a, b) => a.exp.localeCompare(b.exp));
    W[k].frozen.sort((a, b) => a.customer.localeCompare(b.customer) || a.item.localeCompare(b.item));
  });
  // low stock: item codes with a minimum (packages, all warehouses together) and less than that in store
  const low = items.filter((x) => x.active !== false && Number(x.min) > 0).map((x) => {
    const base = "sku:" + norm(x.code), mine = stock.filter((b) => b.cust === x.customerId && b.base === base);
    const qty = mine.reduce((s, b) => s + b.qty, 0), byWh = {};
    mine.forEach((b) => { byWh[b.wh] = (byWh[b.wh] || 0) + b.qty; });
    return { customer: (data.custs || {})[x.customerId] || x.customerId, code: x.code, item: x.name || "", pkg: PKG[x.pkg] || x.pkg || "", min: Number(x.min), qty, per: Number(x.per) || 0,
      where: Object.keys(byWh).map((w) => whName(w) + " " + fq(byWh[w], x.per)).join(", ") || "none in store" };
  }).filter((x) => x.qty < x.min - 1e-9).map((x) => Object.assign(x, { qtyTxt: fq(x.qty, x.per) }))
    .sort((a, b) => a.qty / a.min - b.qty / b.min);
  const order = (data.whs || DEF_WH).map((w) => w.id);
  const whs = Object.keys(W).map((k) => W[k]).sort((a, b) => (order.indexOf(a.id) < 0 ? 99 : order.indexOf(a.id)) - (order.indexOf(b.id) < 0 ? 99 : order.indexOf(b.id)));
  const tot = { expired: 0, expiring: 0, frozen: 0, low: low.length };
  whs.forEach((w) => { tot.expired += w.expired.length; tot.expiring += w.expiring.length; tot.frozen += w.frozen.length; });
  // action needed: anything expired, expiring within 7 days, or low stock
  const soon = whs.reduce((s, w) => s + w.expiring.filter((r) => r.days <= 7).length, 0);
  return { today, days, whs, low, tot, soon, action: tot.expired > 0 || soon > 0 || low.length > 0 };
}

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function subjectOf(s) {
  const bits = [];
  if (s.tot.expired) bits.push(s.tot.expired + " expired");
  if (s.tot.expiring) bits.push(s.tot.expiring + " expiring");
  if (s.tot.low) bits.push(s.tot.low + " low stock");
  bits.push(s.tot.frozen + " frozen");
  return "[EZ Stock] " + fmtDate(s.today) + " – " + (s.action ? "ACTION NEEDED: " : "All OK: ") + bits.join(", ");
}
function table(head, rows) {
  const th = 'style="background:#b3141c;color:#fff;text-align:left;padding:6px 8px;font-size:12px"';
  const td = 'style="border-bottom:1px solid #eee;padding:6px 8px;font-size:13px;vertical-align:top"';
  return '<table cellspacing="0" style="border-collapse:collapse;width:100%;margin:4px 0 14px"><tr>' + head.map((h) => "<th " + th + ">" + esc(h) + "</th>").join("") + "</tr>" +
    rows.map((r, i) => '<tr style="background:' + (i % 2 ? "#fafafa" : "#fff") + '">' + r.map((c) => "<td " + td + ">" + c + "</td>").join("") + "</tr>").join("") + "</table>";
}
function html(s, company) {
  const daysTxt = (r) => (r.days < 0 ? '<b style="color:#b3141c">' + -r.days + " days ago</b>" : r.days === 0 ? '<b style="color:#b3141c">today</b>' : r.days <= 7 ? '<b style="color:#d9480f">' + r.days + " days</b>" : r.days + " days");
  const expRows = (l) => l.map((r) => [esc(r.customer), "<b>" + esc(r.item) + "</b><br><span style='color:#777'>" + esc(r.pkg) + "</span>", esc(r.qty), esc(r.loc), esc(fmtDate(r.exp)), daysTxt(r)]);
  const box = (n, t, c) => '<td style="padding:10px;text-align:center;background:' + c + ';color:#fff;border-radius:8px"><div style="font-size:22px;font-weight:700">' + n + '</div><div style="font-size:12px">' + t + "</div></td>";
  let h = '<div style="font-family:Arial,Helvetica,sans-serif;max-width:860px;color:#222">' +
    '<div style="background:#b3141c;color:#fff;padding:14px 16px;border-radius:10px 10px 0 0"><div style="font-size:12px;opacity:.85">' + esc(company || "EZ STORAGE") + ' · MORNING STOCK SUMMARY</div><div style="font-size:20px;font-weight:700">' + esc(fmtDate(s.today)) + "</div></div>" +
    '<div style="padding:12px 0"><b style="font-size:15px;color:' + (s.action ? "#b3141c" : "#2b8a3e") + '">' + (s.action ? "⚠ ACTION NEEDED" : "✅ All OK – nothing urgent") + "</b>" +
    '<table cellspacing="6" style="width:100%;margin-top:6px"><tr>' + box(s.tot.expired, "Expired", "#b3141c") + box(s.tot.expiring, "Expiring ≤ " + s.days + " days", "#d9480f") + box(s.tot.low, "Low stock", "#7048e8") + box(s.tot.frozen, "Frozen lines", "#1971c2") + "</tr></table></div>";
  if (s.low.length) h += '<h2 style="font-size:16px;margin:14px 0 4px">📉 Low stock (below the minimum on the item list)</h2>' +
    table(["Customer", "Item", "In store", "Minimum", "Where"], s.low.map((x) => [esc(x.customer), "<b>" + esc(x.code) + "</b> " + esc(x.item) + "<br><span style='color:#777'>" + esc(x.pkg) + "</span>", '<b style="color:#7048e8">' + esc(x.qtyTxt) + "</b>", esc(x.min), esc(x.where)]));
  if (!s.whs.length) h += '<p style="color:#777">No expiring or frozen goods in any warehouse.</p>';
  s.whs.forEach((w) => {
    h += '<h2 style="font-size:17px;margin:18px 0 4px;border-bottom:2px solid #b3141c;padding-bottom:4px">🏭 ' + esc(w.name) + "</h2>";
    if (w.expired.length) h += '<h3 style="font-size:14px;color:#b3141c;margin:8px 0 2px">⛔ Expired – return to the customer (' + w.expired.length + ")</h3>" + table(["Customer", "Item", "Qty", "Location", "Expiry", "Expired"], expRows(w.expired));
    if (w.expiring.length) h += '<h3 style="font-size:14px;color:#d9480f;margin:8px 0 2px">⏳ Expiring within ' + s.days + " days – send out first (" + w.expiring.length + ")</h3>" + table(["Customer", "Item", "Qty", "Location", "Expiry", "Days left"], expRows(w.expiring));
    if (w.frozen.length) h += '<h3 style="font-size:14px;color:#1971c2;margin:8px 0 2px">❄ Frozen goods in store (' + w.frozen.length + ")</h3>" +
      table(["Customer", "Item", "Qty", "CBM", "Location", "In since", "Expiry"], w.frozen.map((r) => [esc(r.customer), "<b>" + esc(r.item) + "</b><br><span style='color:#777'>" + esc(r.pkg) + "</span>", esc(r.qty), esc(r.cbm), esc(r.loc), esc(fmtDate(r.since)), r.exp ? esc(fmtDate(r.exp)) : "—"]));
  });
  return h + '<p style="color:#888;font-size:11px;margin-top:18px">Sent automatically every morning by EZ-STORAGES (read-only – nothing in the app was changed). Change it in the app: More → ⚙️ App settings → 📧 Morning stock email.</p></div>';
}
function text(s) {
  const L = [subjectOf(s), ""];
  if (s.low.length) { L.push("LOW STOCK:"); s.low.forEach((x) => L.push("- " + x.customer + ": " + x.code + " " + x.item + " – " + x.qtyTxt + " of minimum " + x.min + " (" + x.where + ")")); L.push(""); }
  s.whs.forEach((w) => {
    L.push("== " + w.name + " ==");
    w.expired.forEach((r) => L.push("EXPIRED: " + r.customer + " – " + r.item + " " + r.qty + " at " + r.loc + " (expired " + fmtDate(r.exp) + ")"));
    w.expiring.forEach((r) => L.push("EXPIRING: " + r.customer + " – " + r.item + " " + r.qty + " at " + r.loc + " (" + fmtDate(r.exp) + ", " + r.days + " days)"));
    w.frozen.forEach((r) => L.push("FROZEN: " + r.customer + " – " + r.item + " " + r.qty + " (" + r.cbm + " CBM) at " + r.loc));
    L.push("");
  });
  return L.join("\n");
}

async function load() {
  const d = db();
  const all = async (c) => (await d.collection(c).get()).docs.map((x) => Object.assign({ id: x.id }, x.data()));
  const [moves, trs, adj, items, jobsL, custL, co] = await Promise.all([all("whmoves"), all("whtransfers"), all("stockadj"), all("whitems"), all("jobs"), all("customers"),
    d.collection("settings").doc("company").get()]);
  const jobs = {}; jobsL.forEach((j) => { jobs[j.id] = j; });
  const custs = {}; custL.forEach((c) => { custs[c.id] = c.name || ""; });
  const cs = co.exists ? co.data() : {};
  return { moves, trs: trs.concat(adj.map((x) => Object.assign({}, x, { kind: "adj" }))), items, jobs, custs, whs: cs.warehouses && cs.warehouses.length ? cs.warehouses : DEF_WH, company: cs.name || "" };
}

/** Builds and sends the email. transport = optional nodemailer transport (tests). Returns {ok, subject, to}. */
async function run(opts) {
  opts = opts || {};
  const ref = db().collection("mailkeys").doc("stock");
  const c = (await ref.get()).data() || {};
  if (!opts.force && c.on !== true) return { ok: false, skipped: true, msg: "Switched off" };
  const to = String(c.to || c.from || "").split(/[,;\s]+/).filter((x) => /@/.test(x));
  if (!c.from || !c.pass || !to.length) { await ref.set({ lastAt: Date.now(), lastOk: false, lastMsg: "Gmail address, app password or 'send to' missing" }, { merge: true }); return { ok: false, msg: "Gmail address, app password or 'send to' missing" }; }
  const data = await load();
  const s = summary(data, kwToday(opts.now), c.days);
  const tr = opts.transport || nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: c.from, pass: String(c.pass).replace(/\s+/g, "") } });
  const subject = subjectOf(s);
  try {
    await tr.sendMail({ from: '"EZ-STORAGES" <' + c.from + ">", to: to.join(", "), subject, text: text(s), html: html(s, data.company) });
  } catch (e) {
    const msg = /Invalid login|535|BadCredentials/i.test(e.message) ? "Gmail refused the login – check the address and the 16-letter app password" : e.message;
    await ref.set({ lastAt: Date.now(), lastOk: false, lastMsg: String(msg).slice(0, 300) }, { merge: true });
    return { ok: false, msg };
  }
  await ref.set({ lastAt: Date.now(), lastOk: true, lastMsg: subject }, { merge: true });
  return { ok: true, subject, to };
}

async function isMainOwner(uid) {
  if (!uid) return false;
  const o = await db().collection("owner").doc("main").get();
  return o.exists && o.data().uid === uid;
}
async function call(uid, data) {
  if (!(await isMainOwner(uid))) throw new functions.https.HttpsError("permission-denied", "Only the owner can do this");
  if ((data || {}).op !== "test") throw new functions.https.HttpsError("invalid-argument", "Unknown op");
  return run({ force: true });
}

exports.stockMailDaily = functions.runWith({ memory: "512MB", timeoutSeconds: 300 }).pubsub.schedule("0 8 * * *").timeZone(TZ).onRun(() => run().then(() => null));
exports.stockMail = functions.runWith({ memory: "512MB", timeoutSeconds: 120 }).https.onCall((data, ctx) => call(ctx.auth && ctx.auth.uid, data));
exports._summary = summary;
exports._run = run;
exports._call = call;
exports._subject = subjectOf;
