/*
 * 8.9.168 Strict working day (App settings → "Automatic sign out", settings/appcfg.autoOut {on, from, ranges: [{from, to}]}):
 * 10 hours after the shift start (8 am → 6 pm, 6 am → 4 pm) every person with overtime is signed out by the server, also when their
 * phone is off or the app is closed. Overtime starts only when they sign in again. The app works out the hours with the same rule
 * (web/app.js strictDay / dayCalc). Managers, admins and Regular (no-OT) shifts are never signed out by this.
 */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");

const TZ = 3 * 3600000, DAY = 86400000, WORK_MIN = 600; // Kuwait time is always UTC+3
const SHIFTS = [{ id: "morning", start: "06:00" }, { id: "day", start: "08:00" }]; // the app's own defaults
const NO_OT = [{ id: "regular", start: "08:00", noOt: true }, { id: "regular6", start: "06:00", noOt: true }];
const mins = (t) => { const p = String(t || "0:0").split(":"); return Number(p[0]) * 60 + Number(p[1] || 0); };
const minOfDay = (ms) => Math.floor((((ms + TZ) % DAY) + DAY) % DAY / 60000);
const midnight = (date) => Date.parse(date + "T00:00:00Z") - TZ;

function inRange(cfg, date) {
  return ((cfg && cfg.ranges) || []).some((r) => r && r.from && r.from <= date && (!r.to || date <= r.to));
}
function shiftList(settings) {
  const s = ((settings && settings.shifts && settings.shifts.length && settings.shifts) || SHIFTS).slice();
  NO_OT.forEach((r) => { if (!s.some((x) => x.id === r.id)) s.push(r); });
  return s;
}
/** Only people who can earn overtime (staff, team leaders, supervisors on an overtime shift). */
function applies(u, shifts) {
  if (!u || u.mainOwner === true || u.role === "manager" || u.role === "admin") return false;
  if (u.ceo === true && u.clockOn !== true) return false;
  const own = u.shiftId && shifts.filter((x) => x.id === u.shiftId)[0];
  return !(own && own.noOt);
}
/** First clock-in of the working day; one between midnight and 4 am is the end of last night's work, not the start of a day. */
function firstIn(list) {
  const t = list.map((e) => e.inAt).filter(Boolean).sort((a, b) => a - b);
  return t.filter((x) => minOfDay(x) >= 240)[0] || t[0] || 0;
}
/** The moment the 10 hours end: nearest overtime shift start to the first clock-in (a tie = the later start) + 10 hours. */
function cutoff(date, first, shifts) {
  const m = minOfDay(first);
  let best = null, bd = 1e9;
  shifts.forEach((x) => {
    if (x.noOt || !x.start) return;
    let k = Math.abs(mins(x.start) - m); k = Math.min(k, 1440 - k);
    if (k < bd || (k === bd && mins(x.start) > mins(best.start))) { best = x; bd = k; }
  });
  return best ? midnight(date) + (mins(best.start) + WORK_MIN) * 60000 : 0;
}
function hhmm(ms) {
  const m = minOfDay(ms), h = Math.floor(m / 60);
  return (h % 12 || 12) + ":" + ("0" + (m % 60)).slice(-2) + (h < 12 ? " am" : " pm");
}

async function run(now) {
  now = now || Date.now();
  const db = admin.firestore();
  const cs = await db.collection("settings").doc("appcfg").get();
  const cfg = (cs.exists && cs.data().autoOut) || null;
  if (!cfg || !(cfg.ranges || []).length) return 0;
  const open = (await db.collection("attendance").where("outAt", "==", null).get()).docs.map((d) => Object.assign({}, d.data(), { id: d.id }))
    .filter((e) => e.inAt && e.date && e.ownerUid && inRange(cfg, e.date));
  if (!open.length) return 0;
  const ss = await db.collection("settings").doc("company").get(), set = ss.exists ? ss.data() : {};
  if (set.ot && set.ot.calc !== undefined && set.ot.calc !== "" && Number(set.ot.calc) !== 1) return 0;
  const shifts = shiftList(set), ot = shifts.filter((x) => !x.noOt && x.start);
  if (!ot.length) return 0;
  const early = Math.min(...ot.map((x) => mins(x.start))) + WORK_MIN;
  let n = 0;
  for (const e of open) {
    try {
      if (now < midnight(e.date) + early * 60000) continue; // nobody's 10 hours are over yet: no more reads
      const us = await db.collection("users").doc(e.ownerUid).get();
      if (!us.exists || !applies(us.data(), shifts)) continue;
      const day = (await db.collection("attendance").where("ownerUid", "==", e.ownerUid).where("date", "==", e.date).get()).docs.map((d) => d.data());
      const cut = cutoff(e.date, firstIn(day), shifts);
      if (!cut || e.inAt >= cut || now < cut) continue; // signed in again after the 10 hours = overtime, stays open
      const ref = db.collection("attendance").doc(e.id);
      const done = await db.runTransaction(async (t) => {
        const s = await t.get(ref);
        if (!s.exists || s.data().outAt) return false;
        t.update(ref, { outAt: cut, outServer: admin.firestore.FieldValue.serverTimestamp(), outLoc: { auto: "end" }, updatedAt: now });
        return true;
      });
      if (!done) continue;
      n++;
      await db.collection("ping").doc(e.ownerUid).set({ at: now, items: admin.firestore.FieldValue.arrayUnion({ at: now, byUid: "app", byName: "EZ-STORAGES",
        title: "⏰ Signed out at " + hhmm(cut), body: "Your 10 working hours are finished. Working overtime? Open the app and sign in again – overtime counts only from then.", href: "#/", prio: "high" }) }, { merge: true });
    } catch (x) { console.error("autoOut", e.id, x.message); } // one bad record never stops the others
  }
  return n;
}
exports.autoOut = functions.pubsub.schedule("*/5 * * * *").timeZone("Asia/Kuwait").onRun(() => run());
exports._run = run;
exports._pure = { cutoff, firstIn, applies, shiftList, inRange, hhmm };
