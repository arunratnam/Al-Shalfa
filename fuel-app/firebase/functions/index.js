/*
 * EZ-STORAGES instant notifications.
 * The app writes every notification into ping/{uid} (one person) or ping/_all, _staff, _office, _managers, _admin (groups).
 * This function sends each new item at once to the devices of the people who should get it (pushtokens/{uid}.tokens,
 * saved by the app on iPhone / PC when notifications are turned on). The sender doesn't get their own notification.
 * Deploy: firebase deploy --only functions   (Blaze plan)
 */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const { newItems, recipients } = require("./logic");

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
