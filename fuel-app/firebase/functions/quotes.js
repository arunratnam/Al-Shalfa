/*
 * 8.9.250 "Get a quotation" in the customer portal (owner: "customer also request in there").
 * A request becomes a normal inquiry (inquiries/{key}, the office works on it in Inquiries & jobs) with portal {cid, uid, name, st, req, quote}:
 *   req   = what the customer sent (the only lines they ever see; our own changes, notes, prices and follow-ups stay with us)
 *   quote = the quotation PDF somebody of us sent with a tap {fid, at, by, monthly, n}; never sent by itself
 *   st    = sent | quoted | change | accepted | cancelled. Accepting only tells us: the job order is still made by the office.
 *   sign  = {name, sig, stamp}: who accepted; signature and stamp are optional (file ids). contractAt / contractBy: the paper contract is signed (set by the office)
 *   docs  = the company documents of this customer (custfiles with doc: key; kept for the company, so they are asked once, not for every request)
 * Files are in custfiles with inqId (quote: true = our quotation). Needs the tick perms.quote of the login.
 */
module.exports = (h) => {
  const { db, stop, txt, list, kuwait, addDays, warehouses, ping, supers, FV, fileKind, savePdf, keepFile, takeFile, readFile } = h;
  const REF = "EZ-JO-";
  const TYPES = ["general", "food", "chilled", "frozen", "container"], FOOD = { food: "Dry", chilled: "Chilled", frozen: "Frozen" };
  const UNITS = { general: ["pallet", "cbm", "sqm"], container: ["c20", "c40", "c40hc", "c45hc"] };
  const UNAME = { pallet: "pallet(s)", cbm: "CBM", sqm: "SQM", c20: "× 20 ft", c40: "× 40 ft", c40hc: "× 40 ft HC", c45hc: "× 45 ft HC" };
  const TNAME = { general: "General goods", food: "Dry food", chilled: "Chilled food", frozen: "Frozen food", container: "Containers" };
  const DOCS = ["lic", "moa", "cid", "sign", "cert", "ids", "letter", "food", "other"];
  const PER = { container: 1, pallet: 1, cbm: 1, sqm: 1, carton: 1, trip: 1, hour: 1, once: 1 };
  const num = (v, max, dec) => { const n = Number(v); return v === "" || v === undefined || v === null || !isFinite(n) || n <= 0 ? "" : Math.min(max, dec ? Math.round(n * 1000) / 1000 : Math.round(n)); };
  const hist = (what, by, note) => FV().arrayUnion({ at: Date.now(), what, by: txt(by, 80), note: txt(note, 500) });
  const allowed = (me) => { if (!me.perms.quote) stop("Quotations are not switched on for your login.", "permission-denied"); };
  const col = () => db().collection("inquiries");
  const dmy = (d) => d.slice(8) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4);
  const href = (id) => "#/sales/i/" + id;

  /** the same letters as the app uses for the proposal reference (sales.js initials) */
  function initials(name) {
    const w = String(name || "").toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").split(/\s+/).filter((x) => x && ["CO", "COMPANY", "WLL", "W", "L", "KSCP", "KSC", "K", "S", "C", "P", "LLC", "THE", "AND", "OF", "FOR", "GROUP", "INTL"].indexOf(x) < 0);
    return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "XX").slice(0, 2)).toUpperCase();
  }
  /** managers and admins, and the staff ticked "Sales / inquiries" */
  async function salesIds() {
    return ["_managers"].concat(list(await db().collection("users").where("sales", "==", true).get()).filter((u) => u.active === true && u.role !== "manager" && u.role !== "admin").map((u) => u.id));
  }

  // ---- what a customer sees of their requests (never our lines, notes, reasons or history)
  function stOf(x) {
    const p = x.portal;
    if (x.status === "won") return "won";
    if (p.st === "cancelled") return "cancelled";
    if (x.status === "lost") return "closed";
    if (p.st === "accepted" && p.contractAt) return "contract";
    return p.st !== "sent" ? p.st : (x.updatedAt || 0) > (x.createdAt || 0) ? "check" : "sent";
  }
  function out(x) {
    const p = x.portal, q = p.quote;
    return Object.assign({ id: x.id, no: x.no, at: x.createdAt, byName: p.name || "", st: stOf(x), req: p.req, msg: p.msg || "" }, q ? { quote: { at: q.at, n: q.n, monthly: q.monthly, fid: q.fid, charges: q.charges || [], wh: q.wh || "", ref: q.ref || "" } } : {}, p.sign ? { sign: p.sign } : {}, p.contractAt ? { contractAt: p.contractAt } : {}, p.acceptedAt ? { acceptedAt: p.acceptedAt, acceptedBy: p.acceptedBy || "" } : {});
  }
  const mine = async (cid) => list(await col().where("portal.cid", "==", cid).get());
  const docsOf = (files) => files.filter((f) => DOCS.indexOf(f.doc) >= 0).sort((a, b) => a.at - b.at).map((f) => ({ id: f.id, key: f.doc, name: f.name, size: f.size, mime: f.mime, at: f.at }));
  const files = async (cid) => list(await db().collection("custfiles").where("customerId", "==", cid).get());
  const all = async (me) => {
    if (!me.perms.quote) return { list: [], docs: [] };
    const [m, f] = await Promise.all([mine(me.customerId), files(me.customerId)]);
    return { list: m.map(out).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 100), docs: docsOf(f) };
  };

  // ---- customer: company documents for the contract
  async function docSet(me, d) {
    allowed(me);
    const had = docsOf(await files(me.customerId)), ms = (await mine(me.customerId)).filter((x) => ["cancelled", "closed"].indexOf(stOf(x)) < 0);
    if (!ms.length) stop("Send a request for a quotation first.");
    let add = null;
    if (d.op === "docAdd") {
      if (DOCS.indexOf(d.doc) < 0) stop("Choose the document.");
      if (had.filter((f) => f.key === d.doc).length >= 4) stop("Up to 4 files for each document. Remove one first.");
      const { b, k, name } = takeFile(d);
      if (["jpg", "png", "pdf"].indexOf(k) < 0) stop("Send the document as a PDF or photo.");
      add = await keepFile(b, k, { customerId: me.customerId, doc: d.doc, name, byUid: me.uid });
    } else {
      const s = await db().collection("custfiles").doc(txt(d.fid, 60) || "x").get();
      if (!s.exists || s.data().customerId !== me.customerId || !s.data().doc) stop("File not found.", "not-found");
      if (ms.some((x) => x.portal.contractAt && s.data().at <= x.portal.contractAt)) stop("This document belongs to a signed contract. Please call us to change it.");
      await h.dropFile(Object.assign({ id: s.id }, s.data()));
    }
    const now = docsOf(await files(me.customerId)), t = Date.now(), say = ms.filter((x) => add && ["accepted", "contract", "won"].indexOf(stOf(x)) >= 0 && t - ((x.portal || {}).docPing || 0) > 30 * 60000)[0];
    await Promise.all(ms.map((x) => col().doc(x.id).update(Object.assign({ "portal.docs": now }, say && say.id === x.id ? { "portal.docPing": t } : {})).catch((er) => console.error("docs", er.message))));
    if (say) await ping(await salesIds(), me, { title: "📎 Company documents from " + say.company, body: say.no + " · open it to see them", href: href(say.id) });
    return { docs: now };
  }

  // ---- customer: new request
  async function ask(me, d) {
    allowed(me);
    const key = String(d.key || "");
    if (!/^[A-Za-z0-9]{16,30}$/.test(key)) stop("Please try again.", "invalid-argument");
    const type = TYPES.indexOf(d.type) >= 0 ? d.type : stop("Choose the kind of goods."), food = !!FOOD[type], whs = await warehouses(), k = kuwait();
    const ard = whs.filter((w) => /ardiya/i.test(w.id + " " + w.name)), yard = whs.filter((w) => /yard/i.test(w.id + " " + w.name)), gen = whs.filter((w) => ard.indexOf(w) < 0 && yard.indexOf(w) < 0);
    const fit = food ? ard : type === "container" ? yard : gen, ok = fit.length ? fit : whs;
    const wh = d.wh === "?" ? { id: "", name: "" } : ok.filter((w) => w.id === d.wh)[0];
    if (!wh) stop("Choose the warehouse.");
    const units = type === "container" ? UNITS.container : UNITS.general, raw = Array.isArray(d.lines) ? d.lines : [];
    if (raw.length > 20) stop("Up to 20 lines. Please attach a packing list for more.");
    const lines = raw.map((l) => {
      l = l || {};
      const unit = units.indexOf(l.unit) >= 0 ? l.unit : units[0], x = { desc: txt(l.desc, 200), qty: num(l.qty, 1e6, true), unit, rate: "" };
      if (!x.desc) stop("Write the goods on each line.");
      if (food) { x.st = FOOD[l.st] ? l.st : type; const t = txt(l.temp, 30).replace(/[\u2212\u2013]/g, "-"); if (x.st !== "food" && t) x.temp = /^[-+]?\d+([.,]\d+)?(\s*(to|-|\/)\s*[-+]?\d+([.,]\d+)?)?$/i.test(t) ? t + " °C" : t; }
      if (type !== "container" && num(l.cnt, 1e7)) x.cnt = num(l.cnt, 1e7);
      if (unit === "pallet") {
        ["pl", "pw", "ph"].forEach((f) => { const n = num(l[f], 1e5); if (n === "") return; if (n < 10 || n > 400) stop("Pallet length, width and height are in cm (for example 120 × 100 × 180)."); x[f] = n; });
        if (num(l.kg, 1e5)) x.kg = num(l.kg, 1e5);
      }
      return x;
    });
    const fids = Array.from(new Set((Array.isArray(d.files) ? d.files : []).map((x) => txt(x, 60)).filter(Boolean)));
    if (fids.length > 5) stop("Up to 5 files.");
    if (!lines.length && !fids.length) stop("Write the goods, or attach a packing list.");
    if (!fids.length && lines.some((l) => l.qty === "" && !l.cnt)) stop("Type how many of each item.");
    const day = (v, name) => {
      if (!v) return "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v))) stop("Check the date: " + name + ".");
      if (v < k.date || v > addDays(730)) stop("The date has already passed or is too far away: " + name + ".");
      return v;
    };
    const start = day(d.start, "storage needed from"), arrive = day(d.arrive, "container arrives");
    const months = num(d.months, 120), flow = txt(d.flow, 200), note = txt(d.note, 1000), help = [d.transport === true ? "transport" : "", d.offload === true ? "offloading" : ""].filter(Boolean);
    // a mixed request: the storage type of the inquiry is a kind that is really in it
    const main = food && lines.length && !lines.some((l) => l.st === type) ? lines[0].st : type;
    const ref = col().doc(key), yr = k.date.slice(0, 4), ci = db().collection("salescounters").doc("inq-" + yr), cr = db().collection("salescounters").doc("ref"), c = me.co;
    const cdocs = docsOf(await files(me.customerId));
    const r = await db().runTransaction(async (tx) => {
      // the counter is read and written by every request, so two at the same moment run one after the other
      const [old, a, b, ms] = await Promise.all([tx.get(ref), tx.get(ci), tx.get(cr), tx.get(col().where("portal.cid", "==", me.customerId))]);
      if (old.exists) { if (!old.data().portal || old.data().portal.cid !== me.customerId) stop("Please try again."); return Object.assign({ again: true }, old.data()); }
      if (list(ms).filter((x) => ["sent", "check"].indexOf(stOf(x)) >= 0).length >= 10) stop("You already have 10 requests waiting. Please call us.");
      const fs = fids.length ? await tx.getAll(...fids.map((x) => db().collection("custfiles").doc(x))) : [];
      if (fs.some((f) => !f.exists || f.data().customerId !== me.customerId || f.data().key !== key || f.data().orderId || f.data().quote)) stop("A file is missing. Remove it and add it again.");
      const ni = (a.exists ? a.data().n || 0 : 0) + 1, nr = (b.exists ? b.data().n || 0 : 0) + 1, now = Date.now();
      const files = fs.map((f) => ({ id: f.id, name: f.data().name, size: f.data().size, mime: f.data().mime }));
      const x = { no: "INQ-" + yr + "-" + ("000" + ni).slice(-4), ref: REF + ("0000" + nr).slice(-5) + "-" + initials(c.name), status: "new", date: k.date, source: "Customer portal",
        company: c.name || "", contact: me.name || c.contact || "", phone: me.phone || c.phone || "", email: me.email || c.email || "", area: c.address || "", crNo: c.crNo || "", customerId: me.customerId,
        storageType: main, warehouse: wh.id, startDate: start, arrive, months, commodity: "", flow, notes: "", lines, monthly: 0,
        needs: [wh.id ? "" : "Warehouse: not sure – the customer asks us to suggest.", help.length ? "Also needs " + help.join(" and ") + "." : "", note].filter(Boolean).join("\n"),
        files: files.map((f) => ({ name: f.name, size: f.size, mime: f.mime, kind: /^image\//.test(f.mime) ? "photo" : "file", cf: f.id })),
        ownerUid: "", ownerName: "Customer portal", createdAt: now, updatedAt: now, nextDate: k.date, followups: [], history: [{ what: "Asked by the customer in the portal", by: me.name || "", at: now }],
        portal: { cid: me.customerId, uid: me.uid, name: me.name || "", st: "sent", docs: cdocs, req: { type: main, wh: wh.id, lines: lines.map((l) => { const y = Object.assign({}, l); delete y.rate; return y; }), start, arrive, months, flow, note, transport: d.transport === true, offload: d.offload === true, files: files.map((f) => ({ id: f.id, name: f.name })) } } };
      tx.set(ci, { n: ni }, { merge: true }); tx.set(cr, { n: nr }, { merge: true });
      tx.set(ref, x);
      fs.forEach((f) => tx.update(f.ref, { inqId: key }));
      return x;
    });
    if (!r.again) {
      const kinds = food && r.lines.length ? Array.from(new Set(r.lines.map((l) => FOOD[l.st]))).join(" + ") + " food" : TNAME[type];
      const vol = r.lines.slice(0, 3).map((l) => (l.qty !== "" ? l.qty + " " + UNAME[l.unit] + " " : l.cnt ? l.cnt + " pcs " : "") + l.desc).join(", ") || "packing list attached", body = r.no + " · " + kinds + " · " + (wh.name || "warehouse: please suggest") + " · " + vol + (arrive ? " · container arrives " + dmy(arrive) : "");
      const s = await salesIds();
      await ping(s, me, { title: "💬 Quotation asked: " + r.company, body, href: href(key), high: true });
      // the supervisors chosen for that warehouse: to check the space; no prices, and no link (they don't open inquiries)
      const sup = wh.id ? await supers(wh.id) : [];
      if (sup.length) {
        const us = await db().getAll(...sup.map((i) => db().collection("users").doc(i))), to = us.filter((u) => u.exists && u.data().active === true && u.data().role !== "manager" && u.data().role !== "admin" && s.indexOf(u.id) < 0).map((u) => u.id);
        await ping(to, me, { title: "📐 New storage request – please check the space at " + wh.name, body: r.company + " · " + kinds + " · " + vol + (start ? " · from " + dmy(start) : "") + (arrive ? " · container arrives " + dmy(arrive) : "") + ". Tell a manager if there is space.", href: "#/notif" });
      }
    }
    return { id: key, no: r.no };
  }

  // ---- customer: accept, ask for a change, withdraw
  async function answer(me, d) {
    allowed(me);
    const ref = col().doc(txt(d.id, 60) || "x"), what = d.act, msg = txt(d.msg, 500), k = kuwait();
    if (["yes", "change", "cancel"].indexOf(what) < 0) stop("Unknown request.", "invalid-argument");
    if (what === "change" && !msg) stop("Write what you want to change.");
    // signature and stamp are optional; they are pictures made on the customer's phone
    const who = txt(d.name, 80) || me.name || "", pics = {};
    if (what === "yes") for (const p of ["sig", "stamp"]) if (d[p]) {
      const b = Buffer.from(String(d[p]).replace(/^data:[^,]*,/, ""), "base64");
      if (!b.length || b.length > 600000 || fileKind(b, "x.png") !== "png") stop(p === "sig" ? "The signature could not be read. Clear it and sign again." : "The stamp photo could not be read. Choose it again.");
      pics[p] = b;
    }
    const first = await ref.get();
    if (!first.exists || !first.data().portal || first.data().portal.cid !== me.customerId) stop("Request not found.", "not-found");
    const kept = {};
    for (const p of Object.keys(pics)) kept[p] = await keepFile(pics[p], "png", { customerId: me.customerId, inqId: ref.id, sign: true, name: (p === "sig" ? "Signature" : "Stamp") + ".png", byUid: me.uid });
    const x = await db().runTransaction(async (tx) => {
      const s = await tx.get(ref), y = s.exists ? Object.assign({ id: s.id }, s.data()) : null;
      if (!y || !y.portal || y.portal.cid !== me.customerId) stop("Request not found.", "not-found");
      const st = stOf(y), now = Date.now();
      if (what === "cancel") {
        if (["sent", "check", "quoted", "change"].indexOf(st) < 0) stop("This request is already finished. Please call us.");
        tx.update(ref, { "portal.st": "cancelled", status: "lost", lostReason: "Withdrawn by the customer", nextDate: "", updatedAt: now, history: hist("Withdrawn by the customer", me.name) });
        return y;
      }
      if (st !== "quoted" || !y.portal.quote) stop("There is no open quotation to answer. Please refresh the page.");
      if (y.portal.quote.fid !== d.fid) stop("We have sent a newer quotation. Please open it first.");
      const f = { status: "follow", nextDate: k.date, updatedAt: now };
      if (what === "yes") Object.assign(f, { "portal.st": "accepted", "portal.acceptedAt": now, "portal.acceptedBy": who, "portal.sign": { name: who, sig: kept.sig ? kept.sig.id : "", stamp: kept.stamp ? kept.stamp.id : "" }, "portal.msg": "", history: hist("✅ Quotation accepted by the customer", who, "KD " + Number(y.portal.quote.monthly).toFixed(3) + " per month" + (kept.sig ? " · signed" : "") + (kept.stamp ? " · stamped" : "")) });
      else Object.assign(f, { "portal.st": "change", "portal.msg": msg, history: hist("Customer asks for a change", me.name, msg) });
      tx.update(ref, f);
      return y;
    }).catch(async (er) => { await Promise.all(Object.keys(kept).map((p) => h.dropFile(kept[p]))).catch(() => {}); throw er; });
    const t = { yes: "✅ Quotation accepted: ", change: "✏️ Change asked on a quotation: ", cancel: "✖ Quotation request withdrawn: " }[what];
    await ping(await salesIds(), me, { title: t + x.company, body: x.no + (msg && what === "change" ? " · " + msg : what === "yes" ? " · check the documents and make the paper contract" : ""), href: href(ref.id), high: what !== "cancel" });
    return { ok: true };
  }
  /** the customer's own files of a request, and only the newest quotation */
  async function custFile(me, d) {
    allowed(me);
    const s = await col().doc(txt(d.id, 60) || "x").get(), x = s.exists ? s.data() : null;
    if (!x || !x.portal || x.portal.cid !== me.customerId) stop("File not found.", "not-found");
    return readFile(d.fid, (f) => f.customerId === me.customerId && (!!f.doc || f.inqId === s.id) && (!f.quote || (!!x.portal.quote && x.portal.quote.fid === d.fid)));
  }

  // ---- our side (custdesk): managers, admins and staff ticked Sales / inquiries
  async function desk(me, d) {
    if (!me.mgr && !me.sales) stop("Only managers and sales staff.", "permission-denied");
    const id = txt(d.id, 60) || "x", ref = col().doc(id);
    if (d.op === "quoteClean") { // the inquiry was deleted: its files go too
      if (!me.mgr || (await ref.get()).exists) stop("The inquiry is still there.");
      await Promise.all(list(await db().collection("custfiles").where("inqId", "==", id).get()).map(h.dropFile));
      return { ok: true };
    }
    const s = await ref.get(), x = s.exists ? s.data() : null;
    if (!x || !x.portal) stop("Inquiry not found.", "not-found");
    if (d.op === "quoteFile") return readFile(d.fid, (f) => f.inqId === id || (!!f.doc && f.customerId === x.portal.cid));
    if (d.op !== "quoteSend") stop("Unknown request.", "invalid-argument");
    const check = (y) => {
      if (["new", "sent", "follow"].indexOf(y.status) < 0) stop("This inquiry is closed. Open it again first.");
      if ((y.updatedAt || 0) !== d.updatedAt) stop("The inquiry was changed in the meantime. Open it again and check the quotation.");
      const ls = y.lines || [];
      if (!ls.length || ls.some((l) => l.rate === "" || l.rate === undefined || l.qty === "" || l.qty === undefined) || !(Number(y.monthly) > 0)) stop("Add the quantity and rate of every line first (Edit).");
      if (!y.warehouse) stop("Choose the warehouse first (Edit).");
      if (y.portal.contractAt) stop("The contract is already signed. For a new price make a new inquiry.");
    };
    check(x);
    const b = Buffer.from(String(d.data || ""), "base64");
    if (!b.length || b.length > 5 * 1024 * 1024 || fileKind(b, "q.pdf") !== "pdf") stop("The quotation PDF could not be read.");
    const f = await savePdf(b, { customerId: x.portal.cid, inqId: id, quote: true, name: "Quotation " + (x.ref || x.no) + ".pdf", byUid: me.uid });
    try {
      await db().runTransaction(async (tx) => {
        const y = (await tx.get(ref)).data();
        if (!y) stop("Inquiry not found.", "not-found");
        check(y);
        const now = Date.now(), n = ((y.portal.quote || {}).n || 0) + 1, t = kuwait().date;
        const ch = (Array.isArray(y.charges) ? y.charges : []).slice(0, 20).map((c) => ({ desc: txt(c.desc, 120), per: PER[c.per] ? c.per : "once", rate: Number(c.rate) || 0 })).filter((c) => c.desc);
        const u = { "portal.sign": FV().delete(), "portal.acceptedAt": FV().delete(), "portal.acceptedBy": FV().delete(), "portal.quote": { charges: ch, wh: y.warehouse, ref: y.ref || y.no, fid: f.id, at: now, by: me.name, byUid: me.uid, monthly: Number(y.monthly), n }, "portal.st": "quoted", "portal.msg": "", updatedAt: now, sentAt: now, sentDate: y.sentDate || t, history: hist("Quotation " + (n > 1 ? "no. " + n + " " : "") + "sent to the customer portal", me.name, "KD " + Number(y.monthly).toFixed(3) + " per month") };
        if (y.status === "new") u.status = "sent";
        if (!y.nextDate || y.nextDate <= t) u.nextDate = addDays(3);
        tx.update(ref, u);
      });
    } catch (er) { await h.dropFile(f).catch(() => {}); throw er; }
    return { ok: true };
  }
  return { all, docSet, ask, answer, custFile, desk };
};
