/*
 * EZ-STORAGES instant notifications.
 * The app writes every notification into ping/{uid} (one person) or ping/_all, _staff, _office, _managers, _admin (groups).
 * This function sends each new item at once to the devices of the people who should get it (pushtokens/{uid}.tokens,
 * saved by the app on iPhone / PC when notifications are turned on). The sender doesn't get their own notification.
 * Deploy: firebase deploy --only functions   (Blaze plan)
 */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const { newItems, recipients, canSetPassword, canDeleteAccount } = require("./logic");

admin.initializeApp();

/** Does the work; `send` can be replaced in tests. */
async function handle(id, before, after, send) {
  const fresh = newItems(before, after).filter((it) => Date.now() - (it.at || 0) < 10 * 60 * 1000);
  if (!fresh.length) return 0;
  const db = admin.firestore();
  let uids = [id];
  if (id.charAt(0) === "_") {
    const snap = await db.collection("users").get();
    uids = recipients(id, snap.docs.map((d) => Object.assign({ uid: d.id }, d.data())));
  }
  if (!uids.length) return 0;
  const refs = uids.map((u) => db.collection("pushtokens").doc(u));
  const docs = await db.getAll(...refs);
  const tokensOf = {};
  docs.forEach((d) => { if (d.exists) tokensOf[d.id] = (d.data().tokens || []).filter(Boolean); });
  let sent = 0;
  for (const it of fresh) {
    const owners = {}, tokens = [];
    uids.filter((u) => u !== it.byUid).forEach((u) => (tokensOf[u] || []).forEach((t) => { owners[t] = u; tokens.push(t); }));
    if (!tokens.length) continue;
    const data = { title: String(it.title || "").slice(0, 150), body: String(it.body || "").slice(0, 300), href: String(it.href || "#/notif"), prio: it.prio === "high" ? "high" : "", tag: String(it.at) + "_" + String(it.byUid || "") };
    for (let i = 0; i < tokens.length; i += 500) {
      const part = tokens.slice(i, i + 500);
      const res = await send({ tokens: part, data, webpush: { headers: { Urgency: "high", TTL: "86400" } } });
      sent += res.successCount || 0;
      // forget devices that no longer exist (app removed, notifications turned off)
      const dead = {};
      (res.responses || []).forEach((r, k) => {
        const code = r.error && r.error.code;
        if (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token" || code === "messaging/invalid-argument") {
          const u = owners[part[k]];
          (dead[u] = dead[u] || []).push(part[k]);
        }
      });
      await Promise.all(Object.keys(dead).map((u) => db.collection("pushtokens").doc(u).update({ tokens: admin.firestore.FieldValue.arrayRemove(...dead[u]) }).catch(() => {})));
    }
  }
  return sent;
}

exports.pingPush = functions.firestore.document("ping/{id}").onWrite((change, ctx) => {
  const before = change.before.exists ? change.before.data().items || [] : [];
  const after = change.after.exists ? change.after.data().items || [] : [];
  return handle(ctx.params.id, before, after, (m) => admin.messaging().sendEachForMulticast(m));
});

exports._handle = handle;

/**
 * An admin gives a staff member a new (temporary) password, without email: the person signs in with it and the app asks them
 * to choose their own at once (users/{uid}.mustChangePw). Called from the app (People / staff file → "Set new password").
 */
async function setPassword(callerUid, data) {
  const uid = String((data && data.uid) || ""), pw = String((data && data.password) || "");
  if (!callerUid) throw new functions.https.HttpsError("unauthenticated", "Please sign in again.");
  if (!uid || pw.length < 6 || pw.length > 64) throw new functions.https.HttpsError("invalid-argument", "The password needs at least 6 characters.");
  const db = admin.firestore();
  const [c, t, o] = await Promise.all([db.collection("users").doc(callerUid).get(), db.collection("users").doc(uid).get(), db.collection("owner").doc("main").get()]);
  const why = canSetPassword(callerUid, c.exists ? c.data() : null, uid, t.exists ? t.data() : null, o.exists ? [o.data().uid].concat(o.data().co || []) : []);
  if (why) throw new functions.https.HttpsError("permission-denied", why);
  await admin.auth().updateUser(uid, { password: pw });
  await db.collection("users").doc(uid).update({ mustChangePw: true, pwSetBy: c.data().name || "", pwSetAt: Date.now() });
  return { ok: true };
}
exports.setUserPassword = functions.https.onCall((data, ctx) => setPassword(ctx.auth && ctx.auth.uid, data));
exports._setPassword = setPassword;

/**
 * 7.16.23 The owner deletes a staff member's whole account: the sign-in (email + password, so the email can sign up again)
 * and the personal data (profile, salary, contact, photos, notes, notification tokens, live location, pop-ups).
 * Work records (attendance, overtime, fuel bills, claims, warehouse notes, tasks …) stay for the company's records.
 */
async function deleteAccount(callerUid, data) {
  const uid = String((data && data.uid) || "");
  if (!callerUid) throw new functions.https.HttpsError("unauthenticated", "Please sign in again.");
  const db = admin.firestore();
  const [c, t, o] = await Promise.all([db.collection("users").doc(callerUid).get(), uid ? db.collection("users").doc(uid).get() : null, db.collection("owner").doc("main").get()]);
  const why = canDeleteAccount(callerUid, c.exists ? c.data() : null, uid, t && t.exists ? t.data() : null, o.exists ? [o.data().uid].concat(o.data().co || []) : []);
  if (why) throw new functions.https.HttpsError("permission-denied", why);
  let email = (t && t.exists && t.data().email) || "";
  try { const a = await admin.auth().getUser(uid); email = a.email || email; await admin.auth().deleteUser(uid); }
  catch (e) { if (!(e && e.code === "auth/user-not-found")) throw new functions.https.HttpsError("internal", "Couldn't delete the sign-in: " + (e.message || e)); }
  const batch = db.batch();
  ["users", "pay", "contacts", "avatars", "photos", "pushtokens", "live", "staffnotes", "ping"].forEach((col) => batch.delete(db.collection(col).doc(uid)));
  await batch.commit();
  await db.collection("deleted").doc(uid).set({ uid: uid, name: (t && t.exists && t.data().name) || "", email: email, by: c.data().name || "", byUid: callerUid, at: Date.now() });
  return { ok: true, email: email };
}
exports.deleteUserAccount = functions.https.onCall((data, ctx) => deleteAccount(ctx.auth && ctx.auth.uid, data));
exports._deleteAccount = deleteAccount;

/**
 * 8.7 Email for other mailboxes (IMAP / SMTP – Namecheap Private Email, Yahoo, Zoho, company mail …).
 * The person's own mail login comes with each call and is used only for that call: nothing is stored or logged.
 * Only active supervisors, managers and admins (the people who have the Email page).
 */
const mailbox = require("./mail");
async function mailCall(callerUid, data, test) {
  if (!callerUid) throw new functions.https.HttpsError("unauthenticated", "Please sign in again.");
  const c = await admin.firestore().collection("users").doc(callerUid).get();
  const u = c.exists ? c.data() : null;
  if (!u || u.active === false || u.pending === true || ["supervisor", "manager", "admin"].indexOf(u.role) < 0)
    throw new functions.https.HttpsError("permission-denied", "Email is for supervisors, managers and admins.");
  try { return await mailbox.run(data, test); }
  catch (e) { throw new functions.https.HttpsError(e && e.userMsg ? "failed-precondition" : "internal", e && e.userMsg ? e.message : "The mail server didn't answer. Try again."); }
}
exports.mailbox = functions.runWith({ memory: "512MB", timeoutSeconds: 120 }).https.onCall((data, ctx) => mailCall(ctx.auth && ctx.auth.uid, data));
exports._mailCall = mailCall;

// 8.9.1 QuickMove connection: qmWebhook (job orders in), qmNoteOut (goods notes out), quickmove (owner: retry / test)
const qm = require("./quickmove");
exports.qmWebhook = qm.qmWebhook;
exports.qmNoteOut = qm.qmNoteOut;
exports.quickmove = qm.quickmove;

// 8.9.91 WhatsApp (Meta Cloud API, no other app): waHook (Meta's webhook), whatsapp (send / test / media)
const wa = require("./whatsapp");
exports.waHook = wa.waHook;
exports.whatsapp = wa.whatsapp;

// 8.9.153 AI (Claude API): reads photos of goods and packing lists for the Goods IN form; key only on the server
exports.ai = require("./ai").ai;

// 8.9.168 strict working day: every 5 minutes, sign out whoever finished their 10 hours (overtime needs a new sign in)
exports.autoOut = require("./autoout").autoOut;

// 8.10 customers: portal (what a customer sees and orders), custdesk (our steps + customer logins), coSched (schedule order → customer order)
const portal = require("./portal");
exports.portal = portal.portal;
exports.custdesk = portal.custdesk;
exports.coSched = portal.coSched;
// 8.9.220 customer orders nobody accepted yet: remind the supervisor, then the managers, until somebody acts
exports.coRemind = portal.coRemind;

// 8.9.241 EZ Guard: every morning it checks expenses, petty cash and fuel (only warns, only the main owner), guard = "Check now"
const eg = require("./guard");
exports.guardScan = eg.guardScan;
exports.guard = eg.guard;
