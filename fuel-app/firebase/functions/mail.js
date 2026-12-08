/*
 * 8.7 Email for "other" mailboxes (Namecheap Private Email, Yahoo, Zoho, company mail …) over IMAP / SMTP.
 * Owner's rule: each person reads and writes ONLY their own mailbox. The phone sends the person's own mail login with every request;
 * this function opens that mailbox, does the one job and closes it. Nothing is stored here or in Firestore, nothing is logged.
 * Only active supervisors / managers / admins of the app may use it (same as the Email page).
 */
const { ImapFlow } = require("imapflow");
const nodemailer = require("nodemailer");
const { simpleParser } = require("mailparser");

const PAGE = 25;

function bad(msg) { const e = new Error(msg); e.userMsg = true; return e; }

function acctOf(a, test) {
  a = a || {};
  const user = String(a.user || "").trim(), pass = String(a.pass || "");
  const host = String(a.imapHost || "").trim().toLowerCase(), smtp = String(a.smtpHost || "").trim().toLowerCase() || host;
  if (!user || !pass || !host) throw bad("Type the email address, password and mail server.");
  if (!test && (!/^[a-z0-9.-]+$/.test(host) || !/^[a-z0-9.-]+$/.test(smtp) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(smtp)))
    throw bad("Check the mail server name.");
  const imapPort = Number(a.imapPort) || 993, smtpPort = Number(a.smtpPort) || 465;
  return { user, pass, host, smtp, imapPort, smtpPort, name: String(a.name || "").slice(0, 80) };
}

async function withImap(acct, fn, test) {
  const c = new ImapFlow({ host: acct.host, port: acct.imapPort, secure: acct.imapPort !== 143, auth: { user: acct.user, pass: acct.pass }, logger: false,
    tls: test ? { rejectUnauthorized: false } : undefined, socketTimeout: 40000, greetingTimeout: 15000 });
  try { await c.connect(); }
  catch (e) {
    if (e && (e.authenticationFailed || /auth/i.test(e.responseText || e.message || ""))) throw bad("The email or password is wrong (some providers need an \"app password\").");
    throw bad("Couldn't reach the mail server " + acct.host + ":" + acct.imapPort + ".");
  }
  try { return await fn(c); } finally { try { await c.logout(); } catch (x) { /* already closed */ } }
}

async function special(c, use, names) {
  const list = await c.list();
  const f = list.find((x) => x.specialUse === use) || list.find((x) => names.some((n) => x.path.toLowerCase() === n || x.name.toLowerCase() === n));
  return f ? f.path : null;
}
async function boxPath(c, box) {
  if (box === "SENT") return (await special(c, "\\Sent", ["sent", "sent items", "sent messages", "inbox.sent"])) || "INBOX";
  return "INBOX";
}

function addrList(v) { return v && v.value ? v.value.map((x) => (x.name ? x.name + " <" + x.address + ">" : x.address)).join(", ") : (v && v.text) || ""; }
function envAddr(list) { return (list || []).map((x) => (x.name ? x.name + " <" + x.address + ">" : x.address)).join(", "); }

async function list(acct, d, test) {
  return withImap(acct, async (c) => {
    const box = String(d.box || "INBOX"), path = await boxPath(c, box);
    const lock = await c.getMailboxLock(path);
    try {
      const q = {};
      if (box === "UNREAD") q.seen = false;
      if (box === "STARRED") q.flagged = true;
      if (d.q) q.text = String(d.q).slice(0, 100);
      let uids = await c.search(Object.keys(q).length ? q : { all: true }, { uid: true });
      uids = (uids || []).sort((a, b) => b - a);
      const from = Number(d.page) || 0, part = uids.slice(from, from + PAGE);
      const items = [];
      if (part.length) {
        for await (const m of c.fetch(part.join(","), { uid: true, envelope: true, flags: true, internalDate: true, bodyStructure: false, size: true }, { uid: true })) {
          items.push({ id: path + "\n" + m.uid, from: envAddr(m.envelope.from), to: envAddr(m.envelope.to), subject: m.envelope.subject || "",
            date: (m.internalDate || m.envelope.date || new Date()).getTime(), unread: !m.flags.has("\\Seen"), starred: m.flags.has("\\Flagged"), snippet: "" });
        }
      }
      items.sort((a, b) => b.date - a.date);
      return { items, next: from + PAGE < uids.length ? String(from + PAGE) : "", total: uids.length };
    } finally { lock.release(); }
  }, test);
}

function splitId(id) { const i = String(id || "").lastIndexOf("\n"); if (i < 1) throw bad("Unknown email."); return [id.slice(0, i), Number(id.slice(i + 1))]; }

async function parsed(c, id) {
  const [path, uid] = splitId(id);
  const lock = await c.getMailboxLock(path);
  try {
    const m = await c.fetchOne(String(uid), { source: true, flags: true, internalDate: true }, { uid: true });
    if (!m) throw bad("That email is not there any more.");
    return { m, p: await simpleParser(m.source), path, uid };
  } finally { lock.release(); }
}

async function get(acct, d, test) {
  return withImap(acct, async (c) => {
    const { m, p, path, uid } = await parsed(c, d.id);
    if (!m.flags.has("\\Seen")) {
      const lock = await c.getMailboxLock(path);
      try { await c.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true }); } finally { lock.release(); }
    }
    return { id: d.id, from: addrList(p.from), to: addrList(p.to), cc: addrList(p.cc), replyTo: addrList(p.replyTo), subject: p.subject || "",
      date: (p.date || m.internalDate || new Date()).getTime(), html: p.html || "", text: p.text || "", msgId: p.messageId || "",
      refs: [].concat(p.references || []).concat(p.messageId ? [p.messageId] : []).join(" "), starred: m.flags.has("\\Flagged"),
      files: (p.attachments || []).filter((a) => !a.related || a.contentDisposition === "attachment").map((a, i) => ({ name: a.filename || "file-" + (i + 1), mime: a.contentType, size: a.size, key: String(i) })) };
  }, test);
}

async function att(acct, d, test) {
  return withImap(acct, async (c) => {
    const { p } = await parsed(c, d.id);
    const list = (p.attachments || []).filter((a) => !a.related || a.contentDisposition === "attachment");
    const a = list[Number(d.key)];
    if (!a) throw bad("Attachment not found.");
    return { name: a.filename, mime: a.contentType, b64: a.content.toString("base64") };
  }, test);
}

async function flag(acct, d, test) {
  return withImap(acct, async (c) => {
    const [path, uid] = splitId(d.id);
    if (d.op === "trash") {
      const bin = await special(c, "\\Trash", ["trash", "deleted items", "deleted messages", "bin", "inbox.trash"]);
      const lock = await c.getMailboxLock(path);
      try {
        if (bin && bin !== path) await c.messageMove(String(uid), bin, { uid: true });
        else await c.messageDelete(String(uid), { uid: true });
      } finally { lock.release(); }
      return { ok: true };
    }
    const lock = await c.getMailboxLock(path);
    try {
      if (d.on) await c.messageFlagsAdd(String(uid), ["\\Flagged"], { uid: true }); else await c.messageFlagsRemove(String(uid), ["\\Flagged"], { uid: true });
    } finally { lock.release(); }
    return { ok: true, starred: !!d.on };
  }, test);
}

async function send(acct, d, test) {
  const files = (d.files || []).slice(0, 20).map((f) => ({ filename: String(f.name || "file"), contentType: f.mime || "application/octet-stream", content: Buffer.from(String(f.b64 || ""), "base64") }));
  const msg = { from: acct.name ? { name: acct.name, address: acct.user } : acct.user, to: String(d.to || ""), cc: String(d.cc || "") || undefined,
    subject: String(d.subject || ""), text: String(d.body || ""), attachments: files };
  if (d.msgId) { msg.inReplyTo = d.msgId; msg.references = d.refs || d.msgId; }
  if (!msg.to) throw bad("Type who it goes to.");
  const tr = nodemailer.createTransport({ host: acct.smtp, port: acct.smtpPort, secure: acct.smtpPort === 465, auth: { user: acct.user, pass: acct.pass },
    tls: test ? { rejectUnauthorized: false } : undefined, connectionTimeout: 15000, socketTimeout: 40000 });
  let raw;
  try {
    const info = await tr.sendMail(msg);
    raw = await new Promise((ok, no) => nodemailer.createTransport({ streamTransport: true, buffer: true }).sendMail(Object.assign({}, msg, { messageId: info.messageId }), (e, r) => (e ? no(e) : ok(r.message))));
  } catch (e) {
    if (e && (e.code === "EAUTH" || e.responseCode === 535)) throw bad("The mail server refused the password for sending.");
    throw bad("Couldn't send: " + (e.response || e.message || e));
  }
  // keep a copy in Sent (most IMAP providers don't do it for SMTP); a failure here doesn't undo the sending
  try {
    await withImap(acct, async (c) => { const p = await special(c, "\\Sent", ["sent", "sent items", "sent messages", "inbox.sent"]); if (p) await c.append(p, raw, ["\\Seen"]); }, test);
  } catch (x) { /* sent anyway */ }
  return { ok: true };
}

async function run(data, test) {
  const acct = acctOf(data && data.acct, test), op = String((data && data.op) || "");
  if (op === "test") return withImap(acct, async (c) => { const s = await c.status("INBOX", { messages: true, unseen: true }); return { ok: true, messages: s.messages, unseen: s.unseen }; }, test);
  if (op === "list") return list(acct, data, test);
  if (op === "get") return get(acct, data, test);
  if (op === "att") return att(acct, data, test);
  if (op === "star" || op === "trash") return flag(acct, Object.assign({}, data, { op }), test);
  if (op === "send") return send(acct, data, test);
  throw bad("Unknown request.");
}

module.exports = { run };
