/*
 * 8.7 Email (owner: "login option for my email, read and send mail – not only Gmail, other mail as well";
 * "supervisor and above; whoever signs in, only that person can read and write – no one can access others' email").
 *
 * Three kinds of mailbox, one Email page (#/mail, #/mail/m/<id>, #/mail/new):
 *  - gmail   – "Sign in with Google" (Google Identity Services token client, gmail.modify + gmail.send) → Gmail API from the phone / PC.
 *              Setup: settings/company.gmailClientId (Google Cloud OAuth client, Web, origin https://app.ez-storages.com).
 *  - outlook – "Sign in with Microsoft" (MSAL browser 3.27, vendor/msal-browser.min.js, loaded only when used) → Microsoft Graph
 *              (Outlook.com / Hotmail / Microsoft 365). Setup: settings/company.msClientId (Azure app registration, SPA, redirect = the app address).
 *  - imap    – any other mailbox (Namecheap Private Email, Yahoo, Zoho, GoDaddy, Hostinger, company mail): the person's own mail login goes
 *              with each request to the server function `mailbox` (functions/mail.js, IMAP + SMTP), which opens that mailbox for that one
 *              job and keeps nothing. The login stays on this phone only (memory, or "Remember on this phone" = localStorage per app user).
 * Privacy: nothing from any mailbox is written to Firebase; Google / Microsoft passes live in this phone's memory / session only; changing
 * the app user on a phone wipes them (guard()). Android: Google and Microsoft block their sign-in inside an app WebView → those two open
 * the email page in the phone's browser; "Other email" works inside the app.
 */
(function () {
  "use strict";
  var A = null;
  var GSCOPES = "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send";
  var MSCOPES = ["User.Read", "Mail.ReadWrite", "Mail.Send"];
  var GAPI = "https://gmail.googleapis.com/gmail/v1/users/me/", GRAPH = "https://graph.microsoft.com/v1.0/me/";
  var M = { uid: "", prov: "", email: "", tok: null, exp: 0, box: "INBOX", q: "", list: null, next: "", loading: false, err: "", msgs: {}, draft: null, files: [],
    acct: null, msal: null, msAcct: null, busy: false, setup: "" };
  var LS = "ezstaff-mail";
  var PRESETS = [
    ["Gmail (app password)", "imap.gmail.com", 993, "smtp.gmail.com", 465],
    ["Namecheap Private Email", "mail.privateemail.com", 993, "mail.privateemail.com", 465],
    ["Yahoo Mail", "imap.mail.yahoo.com", 993, "smtp.mail.yahoo.com", 465],
    ["Zoho Mail", "imap.zoho.com", 993, "smtp.zoho.com", 465],
    ["GoDaddy (Workspace email)", "imap.secureserver.net", 993, "smtpout.secureserver.net", 465],
    ["Hostinger", "imap.hostinger.com", 993, "smtp.hostinger.com", 465],
    ["iCloud Mail", "imap.mail.me.com", 993, "smtp.mail.me.com", 587],
    ["AOL Mail", "imap.aol.com", 993, "smtp.aol.com", 465],
    ["Other / company server", "", 993, "", 465]
  ];

  function e(s) { return A.esc(s); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function isAndroid() { return !!window.EZAndroid || /EZFuelAndroid/.test(navigator.userAgent); }
  function cfg() { return A.st.settings || {}; }
  function gId() { return (cfg().gmailClientId || (A.C || {}).gmailClientId || "").trim(); }
  function mId() { return (cfg().msClientId || (A.C || {}).msClientId || "").trim(); }
  function appUrl() { return String((A.C || {}).updateUrl || "https://app.ez-storages.com/").replace(/#.*$/, "") + "#/mail"; }
  function can() { guard(); return !!(A && A.st.user && A.isOffice()); }

  // remembered per app user on this phone: {prov, email, acct (imap, only when "remember")}
  function saved() { try { return JSON.parse(localStorage.getItem(LS + "-" + M.uid) || "null") || {}; } catch (x) { return {}; } }
  function save(o) { try { if (o) localStorage.setItem(LS + "-" + M.uid, JSON.stringify(o)); else localStorage.removeItem(LS + "-" + M.uid); } catch (x) {} }

  /** the mailbox belongs to the app user who opened it: another app account on this phone (or signing out) wipes everything in memory */
  function guard() {
    var uid = A && A.st.user ? A.st.user.uid : "";
    if (M.uid === uid) return;
    wipe(true);
    M.uid = uid;
    var s = saved();
    if (uid && s.prov === "imap" && s.acct) { M.prov = "imap"; M.acct = s.acct; M.email = s.acct.user; }
  }
  function wipe(revoke) {
    if (revoke && M.prov === "gmail" && M.tok && window.google && google.accounts) try { google.accounts.oauth2.revoke(M.tok, function () {}); } catch (x) {}
    if (M.msal) try { M.msal.clearCache(); } catch (x) {}
    M.prov = ""; M.email = ""; M.tok = null; M.exp = 0; M.acct = null; M.msAcct = null; M.list = null; M.next = ""; M.msgs = {}; M.draft = null; M.files = []; M.err = "";
  }
  function signedIn() {
    if (M.prov === "gmail") return !!M.tok && Date.now() < M.exp - 60000;
    if (M.prov === "outlook") return !!M.msAcct;
    if (M.prov === "imap") return !!M.acct;
    return false;
  }
  function authErr(msg) { return Object.assign(new Error(msg || "Signed out – please sign in again."), { auth: true }); }

  // ------------------------------------------------------------------ helpers
  function who(v) { var m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>/.exec(v || ""); return m ? (m[1].trim() || m[2]) : String(v || "").split(",")[0]; }
  function addr(v) { var m = /<([^>]+)>/.exec(v || ""); return (m ? m[1] : v || "").trim(); }
  function splitAddr(v) { return String(v || "").split(/[,;]/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function when(ms) {
    var d = new Date(Number(ms)), ds = A.dateOf ? A.dateOf(Number(ms)) : "";
    if (ds === A.today()) return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    return d.toLocaleDateString("en-US", { day: "numeric", month: "short" }) + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : "");
  }
  function b64bytes(s) {
    var b = atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), u = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }
  function decodeTxt(data, cs) { var u = b64bytes(data); try { return new TextDecoder(cs || "utf-8").decode(u); } catch (x) { return new TextDecoder("utf-8").decode(u); } }
  function decodeEnt(s) { var t = document.createElement("textarea"); t.innerHTML = s; return t.value; }
  function b64(str) { return btoa(unescape(encodeURIComponent(str))); }
  function bufB64(buf) { var u = new Uint8Array(buf), s = "", CH = 0x8000; for (var i = 0; i < u.length; i += CH) s += String.fromCharCode.apply(null, u.subarray(i, i + CH)); return btoa(s); }
  function fileB64(f) { return new Promise(function (ok, bad) { var r = new FileReader(); r.onload = function () { ok(bufB64(r.result)); }; r.onerror = function () { bad(new Error("Couldn't read " + f.name)); }; r.readAsArrayBuffer(f); }); }
  function loadScript(src, test) {
    if (test()) return Promise.resolve();
    return new Promise(function (ok, bad) {
      var s = document.createElement("script"); s.src = src; s.async = true;
      s.onload = function () { ok(); }; s.onerror = function () { bad(new Error("Couldn't load the sign-in – check the internet connection.")); };
      document.head.appendChild(s);
    });
  }

  // ------------------------------------------------------------------ Gmail
  var G = {
    signIn: function () {
      var id = gId();
      if (!id) return Promise.reject(new Error("Gmail is not set up yet."));
      return loadScript("https://accounts.google.com/gsi/client", function () { return window.google && google.accounts && google.accounts.oauth2; }).then(function () {
        return new Promise(function (ok, bad) {
          var s = saved();
          google.accounts.oauth2.initTokenClient({
            client_id: id, scope: GSCOPES, hint: s.prov === "gmail" ? s.email : undefined,
            callback: function (r) {
              if (r.error) return bad(new Error(r.error_description || r.error));
              if (!google.accounts.oauth2.hasGrantedAllScopes(r, "https://www.googleapis.com/auth/gmail.modify", "https://www.googleapis.com/auth/gmail.send"))
                return bad(new Error("Please allow the app to read and send your email (tick both boxes on the Google page)."));
              M.tok = r.access_token; M.exp = Date.now() + (Number(r.expires_in) || 3600) * 1000; ok();
            },
            error_callback: function (er) { bad(new Error(er && er.type === "popup_failed_to_open" ? "Allow pop-ups for this site, then try again." : "Sign in didn't finish.")); }
          }).requestAccessToken({ prompt: s.prov === "gmail" ? "" : "select_account" });
        });
      }).then(function () { return G.api("profile"); }).then(function (p) { M.email = p.emailAddress || ""; });
    },
    api: function (path, opt) {
      opt = opt || {};
      if (!M.tok || Date.now() > M.exp - 30000) return Promise.reject(authErr());
      var h = { Authorization: "Bearer " + M.tok };
      if (opt.body) h["Content-Type"] = opt.type || "application/json";
      return fetch((opt.upload ? "https://gmail.googleapis.com/upload/gmail/v1/users/me/" : GAPI) + path, { method: opt.method || (opt.body ? "POST" : "GET"), headers: h,
        body: opt.body ? (typeof opt.body === "string" ? opt.body : JSON.stringify(opt.body)) : undefined }).then(function (r) {
        if (r.status === 401) { M.tok = null; throw authErr(); }
        if (r.status === 204) return {};
        return r.json().then(function (j) { if (!r.ok) throw new Error((j.error && j.error.message) || "Gmail error " + r.status); return j; });
      });
    },
    hdr: function (m, n) { var hs = (m.payload && m.payload.headers) || []; n = n.toLowerCase(); for (var i = 0; i < hs.length; i++) if (hs[i].name.toLowerCase() === n) return hs[i].value; return ""; },
    list: function (box, q, next) {
      var p = "messages?maxResults=25" + (box ? "&labelIds=" + box : "") + (q ? "&q=" + encodeURIComponent(q) : "") + (next ? "&pageToken=" + next : ""), nx = "";
      return G.api(p).then(function (r) {
        nx = r.nextPageToken || "";
        return Promise.all((r.messages || []).map(function (x) {
          return G.api("messages/" + x.id + "?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject").catch(function () { return null; });
        }));
      }).then(function (ms) {
        return { next: nx, items: ms.filter(Boolean).map(function (m) {
          var L = m.labelIds || [];
          return { id: m.id, from: G.hdr(m, "From"), to: G.hdr(m, "To"), subject: G.hdr(m, "Subject"), snippet: decodeEnt(m.snippet || ""), date: Number(m.internalDate), unread: L.indexOf("UNREAD") >= 0, starred: L.indexOf("STARRED") >= 0 };
        }) };
      });
    },
    get: function (id) {
      return G.api("messages/" + id + "?format=full").then(function (m) {
        var out = { id: id, from: G.hdr(m, "From"), to: G.hdr(m, "To"), cc: G.hdr(m, "Cc"), replyTo: G.hdr(m, "Reply-To"), subject: G.hdr(m, "Subject"), date: Number(m.internalDate),
          msgId: G.hdr(m, "Message-ID"), refs: (G.hdr(m, "References") + " " + G.hdr(m, "Message-ID")).trim(), threadId: m.threadId, html: "", text: "", files: [],
          starred: (m.labelIds || []).indexOf("STARRED") >= 0, snippet: decodeEnt(m.snippet || "") };
        (function walk(p) {
          if (!p) return;
          var mt = (p.mimeType || "").toLowerCase(), cs = (/charset="?([^";]+)/i.exec(G.hdr({ payload: p }, "Content-Type")) || [])[1];
          if (p.filename && p.body && (p.body.attachmentId || p.body.data)) out.files.push({ name: p.filename, mime: p.mimeType, size: p.body.size || 0, key: p.body.attachmentId || "", data: p.body.data });
          else if (mt === "text/html" && p.body && p.body.data && !out.html) out.html = decodeTxt(p.body.data, cs);
          else if (mt === "text/plain" && p.body && p.body.data && !out.text) out.text = decodeTxt(p.body.data, cs);
          (p.parts || []).forEach(walk);
        })(m.payload);
        if ((m.labelIds || []).indexOf("UNREAD") >= 0) G.api("messages/" + id + "/modify", { body: { removeLabelIds: ["UNREAD"] } }).catch(function () {});
        return out;
      });
    },
    att: function (id, f) {
      if (f.data) return Promise.resolve(f.data.replace(/-/g, "+").replace(/_/g, "/"));
      return G.api("messages/" + id + "/attachments/" + f.key).then(function (r) { return r.data.replace(/-/g, "+").replace(/_/g, "/"); });
    },
    star: function (id, on) { return G.api("messages/" + id + "/modify", { body: on ? { addLabelIds: ["STARRED"] } : { removeLabelIds: ["STARRED"] } }); },
    trash: function (id) { return G.api("messages/" + id + "/trash", { method: "POST" }); },
    send: function (d, files) {
      var bd = "ez" + Date.now().toString(36), CR = "\r\n", wrap = function (s) { return s.replace(/(.{76})/g, "$1\r\n"); };
      var encH = function (s) { return /^[\x20-\x7e]*$/.test(s) ? s : "=?UTF-8?B?" + b64(s) + "?="; };
      var head = ["From: " + M.email, "To: " + d.to].concat(d.cc ? ["Cc: " + d.cc] : []).concat(["Subject: " + encH(d.subject), "MIME-Version: 1.0"])
        .concat(d.msgId ? ["In-Reply-To: " + d.msgId, "References: " + (d.refs || d.msgId)] : []);
      var text = ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(b64(d.body))].join(CR);
      var raw = files.length ? head.concat(['Content-Type: multipart/mixed; boundary="' + bd + '"', "", "--" + bd, text].concat(files.map(function (x) {
        return ["--" + bd, "Content-Type: " + x.mime + '; name="' + encH(x.name) + '"', 'Content-Disposition: attachment; filename="' + encH(x.name) + '"', "Content-Transfer-Encoding: base64", "", wrap(x.b64)].join(CR);
      })).concat(["--" + bd + "--", ""])).join(CR) : head.concat([text]).join(CR);
      if (d.threadId) return G.api("messages/send", { body: { raw: btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), threadId: d.threadId } });
      return G.api("messages/send?uploadType=media", { upload: true, body: raw, type: "message/rfc822" });
    }
  };

  // ------------------------------------------------------------------ Outlook / Microsoft 365 (Graph)
  var O = {
    init: function () {
      if (M.msal) return Promise.resolve(M.msal);
      var id = mId();
      if (!id) return Promise.reject(new Error("Outlook is not set up yet."));
      return loadScript("vendor/msal-browser.min.js", function () { return window.msal && msal.PublicClientApplication; }).then(function () {
        var p = new msal.PublicClientApplication({ auth: { clientId: id, authority: "https://login.microsoftonline.com/common", redirectUri: location.origin + location.pathname },
          cache: { cacheLocation: "sessionStorage" } });
        return p.initialize().then(function () { M.msal = p; return p; });
      });
    },
    signIn: function () {
      var s = saved();
      return O.init().then(function (p) {
        return p.loginPopup({ scopes: MSCOPES, prompt: "select_account", loginHint: s.prov === "outlook" ? s.email : undefined });
      }).then(function (r) { M.msAcct = r.account; M.email = r.account.username || ""; });
    },
    token: function () {
      if (!M.msal || !M.msAcct) return Promise.reject(authErr());
      return M.msal.acquireTokenSilent({ scopes: MSCOPES, account: M.msAcct }).catch(function () {
        return M.msal.acquireTokenPopup({ scopes: MSCOPES, account: M.msAcct });
      }).then(function (r) { return r.accessToken; }, function () { M.msAcct = null; throw authErr(); });
    },
    api: function (path, opt) {
      opt = opt || {};
      return O.token().then(function (t) {
        var h = { Authorization: "Bearer " + t };
        if (opt.body) h["Content-Type"] = "application/json";
        return fetch(/^https:/.test(path) ? path : GRAPH + path, { method: opt.method || (opt.body ? "POST" : "GET"), headers: h, body: opt.body ? JSON.stringify(opt.body) : undefined });
      }).then(function (r) {
        if (r.status === 202 || r.status === 204) return {};
        return r.json().then(function (j) { if (!r.ok) throw new Error((j.error && j.error.message) || "Outlook error " + r.status); return j; });
      });
    },
    ea: function (x) { return x && x.emailAddress ? (x.emailAddress.name && x.emailAddress.name !== x.emailAddress.address ? x.emailAddress.name + " <" + x.emailAddress.address + ">" : x.emailAddress.address) : ""; },
    eas: function (l) { return (l || []).map(O.ea).join(", "); },
    rcp: function (v) { return splitAddr(v).map(function (x) { var n = who(x), a = addr(x); return { emailAddress: n && n !== a ? { address: a, name: n } : { address: a } }; }); },
    list: function (box, q, next) {
      var sel = "$top=25&$select=id,subject,from,toRecipients,receivedDateTime,bodyPreview,isRead,flag";
      var url = next || (box === "" ? "messages?" : "mailFolders/" + (box === "SENT" ? "sentitems" : "inbox") + "/messages?") + sel +
        (q ? "&$search=" + encodeURIComponent('"' + q.replace(/"/g, "") + '"') : box === "UNREAD" ? "&$filter=isRead eq false" : box === "STARRED" ? "&$filter=flag/flagStatus eq 'flagged'" : "&$orderby=receivedDateTime desc");
      return O.api(url).then(function (r) {
        return { next: r["@odata.nextLink"] || "", items: (r.value || []).map(function (m) {
          return { id: m.id, from: O.ea(m.from), to: O.eas(m.toRecipients), subject: m.subject || "", snippet: m.bodyPreview || "", date: Date.parse(m.receivedDateTime),
            unread: !m.isRead, starred: !!(m.flag && m.flag.flagStatus === "flagged") };
        }) };
      });
    },
    get: function (id) {
      var eid = encodeURIComponent(id);
      return Promise.all([O.api("messages/" + eid + "?$select=subject,from,toRecipients,ccRecipients,replyTo,receivedDateTime,body,internetMessageId,flag,isRead,bodyPreview"),
        O.api("messages/" + eid + "/attachments?$select=id,name,contentType,size,isInline").catch(function () { return { value: [] }; })]).then(function (r) {
        var m = r[0], html = m.body && m.body.contentType === "html" ? m.body.content : "";
        if (!m.isRead) O.api("messages/" + eid, { method: "PATCH", body: { isRead: true } }).catch(function () {});
        return { id: id, from: O.ea(m.from), to: O.eas(m.toRecipients), cc: O.eas(m.ccRecipients), replyTo: O.eas(m.replyTo), subject: m.subject || "", date: Date.parse(m.receivedDateTime),
          html: html, text: html ? "" : (m.body && m.body.content) || "", msgId: m.internetMessageId || "", starred: !!(m.flag && m.flag.flagStatus === "flagged"), snippet: m.bodyPreview || "",
          files: (r[1].value || []).filter(function (a) { return !a.isInline; }).map(function (a) { return { name: a.name, mime: a.contentType, size: a.size, key: a.id }; }) };
      });
    },
    att: function (id, f) { return O.api("messages/" + encodeURIComponent(id) + "/attachments/" + encodeURIComponent(f.key)).then(function (a) { return a.contentBytes; }); },
    star: function (id, on) { return O.api("messages/" + encodeURIComponent(id), { method: "PATCH", body: { flag: { flagStatus: on ? "flagged" : "notFlagged" } } }); },
    trash: function (id) { return O.api("messages/" + encodeURIComponent(id) + "/move", { body: { destinationId: "deleteditems" } }); },
    send: function (d, files) {
      var atts = files.map(function (x) { return { "@odata.type": "#microsoft.graph.fileAttachment", name: x.name, contentType: x.mime, contentBytes: x.b64 }; });
      var msg = { toRecipients: O.rcp(d.to), ccRecipients: O.rcp(d.cc) };
      if (atts.length) msg.attachments = atts;
      if (d.replyId) return O.api("messages/" + encodeURIComponent(d.replyId) + "/" + (d.all ? "replyAll" : "reply"), { body: { message: msg, comment: d.body } });
      if (d.fwdId) return O.api("messages/" + encodeURIComponent(d.fwdId) + "/forward", { body: { message: msg, comment: d.body, toRecipients: msg.toRecipients } });
      msg.subject = d.subject; msg.body = { contentType: "Text", content: d.body };
      return O.api("sendMail", { body: { message: msg, saveToSentItems: true } });
    }
  };

  // ------------------------------------------------------------------ other mail (IMAP / SMTP through the server function)
  var I = {
    call: function (op, d) {
      if (!M.acct) return Promise.reject(authErr());
      return A.S.callFn("mailbox", Object.assign({ op: op, acct: M.acct }, d || {})).catch(function (er) {
        if (/password is wrong|refused the password/.test(er.message || "")) { if (!saved().acct) M.acct = null; }
        throw er;
      });
    },
    list: function (box, q, next) { return I.call("list", { box: box, q: q, page: next || 0 }); },
    get: function (id) { return I.call("get", { id: id }); },
    att: function (id, f) { return I.call("att", { id: id, key: f.key }).then(function (r) { return r.b64; }); },
    star: function (id, on) { return I.call("star", { id: id, on: on }); },
    trash: function (id) { return I.call("trash", { id: id }); },
    send: function (d, files) { return I.call("send", { to: d.to, cc: d.cc, subject: d.subject, body: d.body, msgId: d.msgId, refs: d.refs, files: files }); }
  };
  function P() { return M.prov === "gmail" ? G : M.prov === "outlook" ? O : I; }

  // ------------------------------------------------------------------ loading

  function fail(er) {
    if (er && er.auth) { if (M.prov === "gmail") M.tok = null; if (M.prov === "outlook") M.msAcct = null; }
    M.err = (er && er.message) || "Something went wrong.";
  }
  function load(more) {
    if (!signedIn() || M.loading) return;
    M.loading = true; M.err = "";
    A.refresh();
    P().list(M.box, M.q, more ? M.next : "").then(function (r) {
      M.next = r.next || ""; M.list = more ? (M.list || []).concat(r.items) : r.items;
      M.loading = false; A.refresh();
    }).catch(function (er) { M.loading = false; fail(er); if (!M.list) M.list = []; A.refresh(); });
  }
  function open(id) {
    if (M.msgs[id]) return;
    M.msgs[id] = { loading: true };
    P().get(id).then(function (m) {
      M.msgs[id] = m;
      (M.list || []).forEach(function (x) { if (x.id === id) x.unread = false; });
      A.refresh();
    }).catch(function (er) { fail(er); M.msgs[id] = { err: M.err }; A.refresh(); });
  }

  // ------------------------------------------------------------------ pages

  function provCard(key, logo, title, sub) {
    var off = (key === "gmail" && !gId() && !isAndroid()) || (key === "outlook" && !mId());
    return '<button class="ml-prov ml-' + key + (off ? " off" : "") + '" data-ml="pick" data-v="' + key + '"><span class="ml-plogo">' + logo + "</span><span><b>" + title + "</b><small>" +
      (off ? "Not set up yet" + (A.isAdmin() ? " – tap to set up" : " – ask EZ Management / admin") : sub) + "</small></span><i>›</i></button>";
  }
  var LOGO = {
    gmail: '<svg viewBox="0 0 48 48"><path fill="#4285f4" d="M6 40h7V22L3 15v22c0 1.7 1.3 3 3 3z"/><path fill="#34a853" d="M35 40h7c1.7 0 3-1.3 3-3V15l-10 7z"/><path fill="#fbbc04" d="M35 9v13l10-7v-3c0-3.7-4.2-5.8-7.2-3.6z"/><path fill="#ea4335" d="M13 22V9l11 8 11-8v13l-11 8z"/><path fill="#c5221f" d="M3 12v3l10 7V9l-2.8-2.1C7.2 4.7 3 6.8 3 10.5z"/></svg>',
    outlook: '<svg viewBox="0 0 48 48"><rect x="16" y="8" width="28" height="32" rx="3" fill="#28a8ea"/><path d="M16 22l14 9 14-9v15c0 1.7-1.3 3-3 3H19c-1.7 0-3-1.3-3-3z" fill="#0078d4"/><rect x="4" y="13" width="22" height="22" rx="3" fill="#0a5aa8"/><ellipse cx="15" cy="24" rx="5.5" ry="6.5" fill="none" stroke="#fff" stroke-width="3"/></svg>',
    imap: '<svg viewBox="0 0 48 48"><rect x="4" y="10" width="40" height="28" rx="5" fill="#c8102e"/><path d="M6 13l18 13 18-13" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg>'
  };
  function viewPick() {
    var s = saved(), h = '<div class="ml-top"><h1>📧 Email</h1></div>';
    if (M.err) h += '<div class="banner bad">' + e(M.err) + "</div>";
    if (s.prov && s.email) h += '<button class="ml-again" data-ml="pick" data-v="' + e(s.prov) + '">' + LOGO[s.prov] + "<span>Continue as <b>" + e(s.email) + "</b><small>Signed out after a while – tap to sign in again</small></span><i>›</i></button>";
    h += '<p class="sub">Sign in to <b>your own</b> mailbox. Only you can open it – the app keeps none of your emails and no one else in the company can see them.</p>' +
      '<div class="ml-provs">' + provCard("gmail", LOGO.gmail, "Gmail / Google Workspace", isAndroid() ? "Inside the app, with an app password" : "Sign in with Google") +
      provCard("outlook", LOGO.outlook, "Outlook / Hotmail / Microsoft 365", "Sign in with Microsoft") +
      provCard("imap", LOGO.imap, "Other email", "Namecheap, Yahoo, Zoho, GoDaddy, company mail…") + "</div>";
    return h;
  }
  function viewSetup(k) {
    var h = back("#/mail", "Email");
    if (!A.isAdmin()) return h + '<div class="card empty"><b>Not set up yet</b>Ask EZ Management or an admin to set up ' + (k === "gmail" ? "Gmail" : "Outlook") + " sign-in.</div>";
    if (k === "gmail") h += '<h1>Set up Gmail sign-in</h1><div class="card stack"><ol class="ml-steps">' +
      "<li>console.cloud.google.com → project <b>ezfuel-20933</b> → APIs &amp; Services → Library → <b>Gmail API</b> → Enable.</li>" +
      "<li>OAuth consent screen: app name EZ-STORAGES, support email. User type <b>Internal</b> (Google Workspace) or <b>External</b> – then add each person's Gmail as a <b>Test user</b>.</li>" +
      "<li>Credentials → Create credentials → <b>OAuth client ID</b> → Web application. Authorised JavaScript origins: <code>https://app.ez-storages.com</code></li>" +
      "<li>Copy the <b>Client ID</b> (…apps.googleusercontent.com) and paste it below.</li></ol>" +
      A.field("ml-cid", "Google OAuth Client ID", "text", gId(), 'data-notr autocomplete="off" spellcheck="false" placeholder="1234…apps.googleusercontent.com"') +
      '<button class="btn primary" data-ml="cid" data-v="gmail">Save</button></div>';
    else h += '<h1>Set up Outlook sign-in</h1><div class="card stack"><ol class="ml-steps">' +
      "<li>portal.azure.com (sign in with any Microsoft account) → <b>App registrations</b> → New registration.</li>" +
      "<li>Name EZ-STORAGES. Supported account types: <b>Accounts in any organisational directory and personal Microsoft accounts</b>.</li>" +
      "<li>Redirect URI: platform <b>Single-page application (SPA)</b>, address <code>https://app.ez-storages.com/</code> → Register.</li>" +
      "<li>API permissions → Add → Microsoft Graph → Delegated: <b>Mail.ReadWrite</b>, <b>Mail.Send</b>, <b>User.Read</b>.</li>" +
      "<li>Copy the <b>Application (client) ID</b> from Overview and paste it below.</li></ol>" +
      A.field("ml-cid", "Application (client) ID", "text", mId(), 'data-notr autocomplete="off" spellcheck="false" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"') +
      '<button class="btn primary" data-ml="cid" data-v="outlook">Save</button></div>';
    return h;
  }
  function gmailHelp(show) {
    return '<div class="banner" id="mi-ghelp"' + (show ? "" : " hidden") + ' style="font-size:13px;line-height:1.5"><b>Gmail inside the app – make an app password once:</b><br>' +
      '1. Open <a href="https://myaccount.google.com/signinoptions/twosv" target="_blank" rel="noopener">Google Account → 2-Step Verification</a> and turn it ON (if it is off).<br>' +
      '2. Open <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener">App passwords</a>, type the name <b>EZ-STORAGES</b>, tap <b>Create</b>.<br>' +
      '3. Google shows 16 letters (like <b>abcd efgh ijkl mnop</b>). Type them below as the password.<br>' +
      'Your normal Gmail password will not work here.</div>';
  }
  function viewImapForm(want) {
    var s = saved(), a = M.acct || s.acct || {}, pre = (want === "gmail" && !a.imapHost ? PRESETS[0] : null) || PRESETS.filter(function (p) { return p[1] && p[1] === a.imapHost; })[0] || (a.imapHost ? PRESETS[PRESETS.length - 1] : PRESETS[1]);
    return back("#/mail", "Email") + '<h1>' + (pre === PRESETS[0] ? LOGO.gmail.replace("<svg", '<svg class="ml-h-ic"') + " Gmail</h1>" : LOGO.imap.replace("<svg", '<svg class="ml-h-ic"') + " Other email</h1>") +
      '<form id="ml-imap" class="card stack">' +
      '<div class="field"><label for="f-mi-pre">Email provider</label><select id="f-mi-pre">' + PRESETS.map(function (p, i) { return '<option value="' + i + '"' + (p === pre ? " selected" : "") + ">" + e(p[0]) + "</option>"; }).join("") + "</select></div>" +
      gmailHelp(pre === PRESETS[0]) +
      A.field("mi-user", "Your email address", "email", a.user || "", 'data-notr autocomplete="username" required') +
      A.field("mi-pass", "Password (or app password)", "password", "", 'data-notr autocomplete="current-password" required') +
      A.field("mi-name", "Your name on emails you send", "text", a.name || (A.st.user || {}).name || "", "") +
      '<details class="ml-adv"' + (pre[1] ? "" : " open") + '><summary>Mail server settings</summary><div class="grid2">' +
      A.field("mi-ih", "Incoming (IMAP) server", "text", a.imapHost || pre[1], 'data-notr spellcheck="false"') + A.field("mi-ip", "IMAP port", "number", a.imapPort || pre[2], 'inputmode="numeric"') +
      A.field("mi-sh", "Outgoing (SMTP) server", "text", a.smtpHost || pre[3], 'data-notr spellcheck="false"') + A.field("mi-sp", "SMTP port", "number", a.smtpPort || pre[4], 'inputmode="numeric"') + "</div></details>" +
      '<label class="fuel-tog"><input type="checkbox" id="f-mi-rem"' + (s.acct ? " checked" : "") + "> Remember on this phone (only for my app account)</label>" +
      '<p class="sub" style="margin:0;font-size:12.5px">Yahoo, iCloud, AOL and mailboxes with 2-step login need an <b>app password</b> from the provider\'s security page. Your login is used only to open your own mailbox and is never saved on the company\'s server.</p>' +
      '<div id="mi-msg" class="banner bad" hidden></div><button class="btn primary block" type="submit">Sign in</button></form>';
  }
  function viewInbox() {
    if (!M.prov) return viewPick();
    if (!signedIn()) { wipe(false); M.err = "Signed out – please sign in again."; return viewPick(); }
    if (M.list === null && !M.loading && !M.err) setTimeout(function () { load(); }, 0);
    var h = '<div class="ml-top"><h1>📧 Email</h1><a class="btn small primary" href="#/mail/new" data-ml="new">✏️ Write</a></div>' +
      '<div class="ml-me">' + LOGO[M.prov] + '<span><b>' + e(M.email) + '</b></span><button class="link" data-ml="signout">Sign out</button></div>';
    h += '<div class="chips ml-tabs">' + [["INBOX", "📥 Inbox"], ["UNREAD", "● Unread"], ["STARRED", M.prov === "outlook" ? "🚩 Flagged" : "⭐ Starred"], ["SENT", "📤 Sent"]].concat(M.prov === "imap" ? [] : [["", "All"]]).map(function (t) {
      return '<button class="chip' + (M.box === t[0] ? " on" : "") + '" data-ml="box" data-v="' + t[0] + '">' + t[1] + "</button>";
    }).join("") + "</div>";
    h += '<form class="ml-search" data-ml-search><input type="search" id="ml-q" placeholder="Search mail" value="' + e(M.q) + '"><button class="btn small">Search</button></form>';
    if (M.err) h += '<div class="banner bad">' + e(M.err) + ' <button class="link" data-ml="reload">Try again</button></div>';
    if (!M.list) return h + '<div class="card empty"><b>Loading your mail…</b></div>';
    if (!M.list.length) return h + '<div class="card empty"><b>No emails here</b></div>';
    h += '<div class="card flush ml-list">' + M.list.map(function (m) {
      var sent = M.box === "SENT", nm = who(sent ? m.to : m.from) || "?";
      return '<a class="ml-row' + (m.unread ? " un" : "") + '" href="#/mail/m/' + encodeURIComponent(m.id) + '"><span class="ml-av" style="--h:' + (nm.charCodeAt(0) * 37 % 360) + '">' + e(nm.charAt(0).toUpperCase()) + "</span>" +
        '<span class="ml-mid"><b>' + (sent ? "To: " : "") + e(nm) + "</b><i>" + e(m.subject || "(no subject)") + "</i>" + (m.snippet ? "<small>" + e(m.snippet) + "</small>" : "") + "</span>" +
        '<span class="ml-when">' + e(when(m.date)) + (m.starred ? "<br>" + (M.prov === "outlook" ? "🚩" : "⭐") : "") + "</span></a>";
    }).join("") + "</div>";
    if (M.next) h += '<button class="btn block" data-ml="more" style="margin-top:10px"' + (M.loading ? " disabled" : "") + ">" + (M.loading ? "Loading…" : "Show more") + "</button>";
    return h;
  }
  function viewMsg(id) {
    var h = back("#/mail", "Email");
    if (!signedIn()) return viewInbox();
    var m = M.msgs[id];
    if (!m) { open(id); m = M.msgs[id]; }
    if (m.loading) return h + '<div class="card empty"><b>Opening…</b></div>';
    if (m.err) { delete M.msgs[id]; return h + '<div class="banner bad">' + e(m.err) + "</div>"; }
    var from = who(m.from) || "?";
    h += '<h1 class="ml-subj">' + e(m.subject || "(no subject)") + "</h1>" +
      '<div class="card ml-head"><span class="ml-av" style="--h:' + (from.charCodeAt(0) * 37 % 360) + '">' + e(from.charAt(0).toUpperCase()) + "</span><div><b>" + e(from) + "</b>" +
      "<small>" + e(addr(m.from)) + "</small><small>To: " + e(m.to) + (m.cc ? " · Cc: " + e(m.cc) : "") + "</small><small>" + e(new Date(m.date).toLocaleString("en-GB")) + "</small></div></div>";
    var ei = e(id);
    h += '<div class="ml-acts"><button class="btn primary" data-ml="reply" data-v="' + ei + '">↩ Reply</button><button class="btn" data-ml="replyall" data-v="' + ei + '">↩↩ All</button>' +
      '<button class="btn" data-ml="fwd" data-v="' + ei + '">↪ Forward</button><button class="btn" data-ml="star" data-v="' + ei + '">' + (M.prov === "outlook" ? (m.starred ? "🚩 Flagged" : "⚐ Flag") : (m.starred ? "★ Starred" : "☆ Star")) + "</button>" +
      '<button class="btn bad" data-ml="trash" data-v="' + ei + '" aria-label="Delete">🗑</button></div>';
    if (m.files && m.files.length) h += '<div class="ml-files">' + m.files.map(function (f, i) {
      return '<button class="ml-file" data-ml="att" data-v="' + ei + '" data-i="' + i + '">📎 ' + e(f.name) + " <small>" + Math.max(1, Math.round((f.size || 0) / 1024)) + " KB</small></button>";
    }).join("") + "</div>";
    if (m.html) h += '<iframe class="ml-body" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" srcdoc="' +
      e('<!doctype html><meta charset="utf-8"><base target="_blank"><meta name="viewport" content="width=device-width"><style>body{font:15px/1.45 -apple-system,Segoe UI,Roboto,sans-serif;margin:12px;word-wrap:break-word;color:#111;background:#fff}img{max-width:100%;height:auto}table{max-width:100%}</style>' + m.html) + '"></iframe>';
    else h += '<div class="card ml-text">' + e(m.text || m.snippet || "").replace(/\n/g, "<br>") + "</div>";
    return h;
  }
  function viewNew() {
    if (!signedIn()) return viewInbox();
    var d = M.draft || (M.draft = { to: "", cc: "", subject: "", body: "" });
    return back("#/mail", "Email") + "<h1>" + (d.replyId ? "↩ Reply" : d.fwdId ? "↪ Forward" : "✏️ New email") + '</h1><form id="ml-form" class="card stack">' +
      '<div class="ml-from">From: <b>' + e(M.email) + "</b></div>" +
      A.field("ml-to", "To", "text", d.to, 'data-notr autocomplete="email" inputmode="email" placeholder="name@company.com, other@…"') +
      A.field("ml-cc", "Cc (optional)", "text", d.cc, 'data-notr autocomplete="email" inputmode="email"') +
      A.field("ml-subject", "Subject", "text", d.subject, "data-notr" + (M.prov === "outlook" && (d.replyId || d.fwdId) ? " readonly" : "")) +
      '<div class="field"><label for="f-ml-body">Message</label><textarea id="f-ml-body" rows="10" data-notr>' + e(d.body) + "</textarea></div>" +
      (M.prov === "outlook" && (d.replyId || d.fwdId) ? '<p class="sub" style="margin:0;font-size:12.5px">Outlook adds the earlier email' + (d.fwdId ? " and its attachments" : "") + " below your message.</p>" : "") +
      '<div class="ml-files" id="ml-files"></div><label class="btn small">📎 Attach files<input type="file" multiple data-ml-file hidden></label>' +
      (d.fwdFiles && d.fwdFiles.length && M.prov !== "outlook" ? '<p class="sub" style="margin:0">The original attachments go with it (' + d.fwdFiles.length + ").</p>" : "") +
      '<div id="ml-msg" class="banner bad" hidden></div><div class="btn-row"><a class="btn" href="#/mail" data-ml="discard">Cancel</a><button class="btn primary" type="submit">📤 Send</button></div></form>';
  }
  function drawFiles() {
    var box = document.getElementById("ml-files"); if (!box) return;
    box.innerHTML = M.files.map(function (f, i) { return '<span class="ml-file">📎 ' + e(f.name) + " <small>" + Math.max(1, Math.round(f.size / 1024)) + ' KB</small><button type="button" data-ml="unatt" data-i="' + i + '">×</button></span>'; }).join("");
  }

  // ------------------------------------------------------------------ actions

  function startReply(id, all, fwd) {
    var m = M.msgs[id]; if (!m || m.loading || m.err) return;
    var subj = m.subject || "", me = M.email.toLowerCase(), ms = M.prov === "outlook";
    var plain = m.text || (m.html ? (new DOMParser().parseFromString(m.html, "text/html").body.innerText || "") : "");
    var quote = ms ? "" : "\n\n\nOn " + new Date(m.date).toLocaleString("en-GB") + ", " + m.from + " wrote:\n" + plain.split("\n").map(function (l) { return "> " + l; }).join("\n");
    if (fwd) {
      M.draft = { to: "", cc: "", subject: /^fwd?:/i.test(subj) ? subj : "Fwd: " + subj, fwdId: id, fwdFiles: m.files || [],
        body: ms ? "" : "\n\n---------- Forwarded message ----------\nFrom: " + m.from + "\nDate: " + new Date(m.date).toLocaleString("en-GB") + "\nSubject: " + subj + "\nTo: " + m.to + "\n\n" + plain };
    } else {
      var to = m.replyTo || m.from, cc = "";
      if (addr(to).toLowerCase() === me) to = m.to;
      if (all) cc = splitAddr([m.to, m.cc].join(",")).filter(function (x) { var a = addr(x).toLowerCase(); return a !== me && a !== addr(to).toLowerCase(); }).join(", ");
      M.draft = { to: to, cc: cc, subject: /^re:/i.test(subj) ? subj : "Re: " + subj, body: quote, replyId: id, all: all, threadId: m.threadId, msgId: m.msgId, refs: m.refs || m.msgId };
    }
    M.files = [];
    location.hash = "#/mail/new";
  }
  function send(f) {
    var d = M.draft || {}, val = function (n) { return f.querySelector("#f-ml-" + n).value.trim(); };
    var o = { to: val("to").replace(/[\r\n]/g, " "), cc: val("cc").replace(/[\r\n]/g, " "), subject: val("subject").replace(/[\r\n]/g, " "), body: f.querySelector("#f-ml-body").value,
      replyId: d.replyId, all: d.all, fwdId: d.fwdId, threadId: d.threadId, msgId: d.msgId, refs: d.refs };
    var msg = f.querySelector("#ml-msg"), bad = function (t) { msg.hidden = false; msg.textContent = t; };
    var ok = function (v) { return splitAddr(v).every(function (x) { return /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(addr(x)); }); };
    if (!o.to || !ok(o.to)) return bad("Check the To address.");
    if (o.cc && !ok(o.cc)) return bad("Check the Cc address.");
    var fwdF = M.prov === "outlook" ? [] : (d.fwdFiles || []);
    var size = M.files.reduce(function (s, x) { return s + x.size; }, 0) + fwdF.reduce(function (s, x) { return s + (x.size || 0); }, 0);
    var lim = M.prov === "outlook" ? 3 : M.prov === "imap" ? 7 : 24;
    if (size > lim * 1024 * 1024) return bad("Attachments are too big (up to " + lim + " MB here).");
    var btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Sending…";
    Promise.all(M.files.map(function (x) { return fileB64(x).then(function (b) { return { name: x.name, mime: x.type || "application/octet-stream", b64: b }; }); })
      .concat(fwdF.map(function (x) { return P().att(d.fwdId, x).then(function (b) { return { name: x.name, mime: x.mime || "application/octet-stream", b64: b }; }); })))
      .then(function (files) { return P().send(o, files); })
      .then(function () { M.draft = null; M.files = []; M.list = null; A.toast("📤 Sent"); location.hash = "#/mail"; })
      .catch(function (er) { btn.disabled = false; btn.textContent = "📤 Send"; fail(er); bad(M.err); });
  }
  function download(id, i) {
    var m = M.msgs[id], f = m && m.files && m.files[i]; if (!f) return;
    A.toast("Opening " + f.name + "…");
    P().att(id, f).then(function (b) { A.saveFile(new Blob([b64bytes(b)], { type: f.mime || "application/octet-stream" }), f.name); }).catch(function (er) { A.toast(er.message); });
  }
  function signedInNow(prov) {
    M.prov = prov; M.list = null; M.msgs = {}; M.err = ""; M.box = "INBOX"; M.q = "";
    var s = saved();
    save({ prov: prov, email: M.email, acct: prov === "imap" && s.acct ? M.acct : undefined });
    A.route();
  }
  function pick(k, opts) {
    M.err = "";
    if (k === "imap") { location.hash = "#/mail/imap"; return; }
    if (k === "gmail" && isAndroid()) { location.hash = "#/mail/imap/gmail"; return; }
    if (k === "gmail" && !opts) {
      A.sheet('<h2 style="margin:0 0 8px">Gmail</h2><p class="sub">How do you want to open your Gmail?</p><div class="stack">' +
        '<a class="btn primary block" href="#/mail/imap/gmail" data-close>📧 Inside the app (app password)</a>' +
        '<button class="btn block" data-ml="gsign" data-close>Sign in with Google (Google window)</button></div>');
      return;
    }
    if (!(k === "gmail" ? gId() : mId())) { location.hash = "#/mail/setup/" + k; return; }
    if (isAndroid()) { A.sheet('<h2 style="margin:0 0 8px">Open in the browser</h2><p class="sub">' + (k === "gmail" ? "Google" : "Microsoft") + " allows its sign-in only in a real browser. The email page opens in Chrome – same EZ-STORAGES account.</p>" +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><a class="btn primary" href="' + e(appUrl()) + '" target="_blank" rel="noopener">Open ↗</a></div>'); return; }
    if (M.busy) return;
    M.busy = true;
    (k === "gmail" ? G.signIn() : O.signIn()).then(function () { M.busy = false; signedInNow(k); })
      .catch(function (er) { M.busy = false; M.err = er.message || "Sign in didn't finish."; A.route(); });
  }

  // ------------------------------------------------------------------ events

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-ml]");
    if (!el || !A) return;
    var a = el.getAttribute("data-ml"), v = el.getAttribute("data-v");
    if (a === "pick") pick(v);
    else if (a === "gsign") pick("gmail", true);
    else if (a === "signout") {
      if (!confirm("Sign out of " + M.email + " on this phone?")) return;
      wipe(true); save(null); A.route();
    } else if (a === "box") { M.box = v; M.list = null; M.err = ""; A.route(); }
    else if (a === "more") load(true);
    else if (a === "reload") { M.list = null; M.err = ""; A.route(); }
    else if (a === "new" || a === "discard") { M.draft = null; M.files = []; }
    else if (a === "reply" || a === "replyall" || a === "fwd") startReply(v, a === "replyall", a === "fwd");
    else if (a === "att") download(v, Number(el.getAttribute("data-i")));
    else if (a === "unatt") { M.files.splice(Number(el.getAttribute("data-i")), 1); drawFiles(); }
    else if (a === "star") {
      var m = M.msgs[v]; if (!m) return;
      P().star(v, !m.starred).then(function () { m.starred = !m.starred; M.list = null; A.route(); }).catch(function (er) { A.toast(er.message); });
    } else if (a === "trash") {
      if (!confirm("Delete this email (move it to the Bin)?")) return;
      P().trash(v).then(function () { delete M.msgs[v]; M.list = null; A.toast("Moved to the Bin"); location.hash = "#/mail"; }).catch(function (er) { A.toast(er.message); });
    } else if (a === "cid") {
      var id = ((document.getElementById("f-ml-cid") || {}).value || "").trim();
      if (v === "gmail" && !/\.apps\.googleusercontent\.com$/.test(id)) return A.toast("That doesn't look like a Google Client ID (it ends with .apps.googleusercontent.com)");
      if (v === "outlook" && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return A.toast("That doesn't look like an Application (client) ID");
      var o = {}; o[v === "gmail" ? "gmailClientId" : "msClientId"] = id;
      A.S.db().collection("settings").doc("company").set(o, { merge: true }).then(function () { M.msal = null; A.toast("Saved – sign-in is ready"); location.hash = "#/mail"; }).catch(function (er) { A.toast(er.message); });
    }
  });
  document.addEventListener("submit", function (ev) {
    var t = ev.target;
    if (t.id === "ml-form") { ev.preventDefault(); send(t); }
    else if (t.hasAttribute && t.hasAttribute("data-ml-search")) { ev.preventDefault(); M.q = t.querySelector("#ml-q").value.trim(); M.list = null; M.err = ""; A.route(); }
    else if (t.id === "ml-imap") {
      ev.preventDefault();
      var g = function (n) { return t.querySelector("#f-mi-" + n).value.trim(); }, msg = t.querySelector("#mi-msg"), btn = t.querySelector("button[type=submit]");
      var acct = { user: g("user"), pass: t.querySelector("#f-mi-pass").value, name: g("name"), imapHost: g("ih"), imapPort: Number(g("ip")) || 993, smtpHost: g("sh") || g("ih"), smtpPort: Number(g("sp")) || 465 };
      if (!acct.user || !acct.pass || !acct.imapHost) { msg.hidden = false; msg.textContent = "Type your email, password and the mail server."; return; }
      btn.disabled = true; btn.textContent = "Checking…"; msg.hidden = true;
      var rem = t.querySelector("#f-mi-rem").checked;
      A.S.callFn("mailbox", { op: "test", acct: acct }).then(function () {
        M.acct = acct; M.email = acct.user;
        save({ prov: "imap", email: acct.user, acct: rem ? acct : undefined });
        M.prov = "imap"; M.list = null; M.msgs = {}; M.err = ""; M.box = "INBOX"; M.q = "";
        location.hash = "#/mail";
      }).catch(function (er) { btn.disabled = false; btn.textContent = "Sign in"; msg.hidden = false; msg.textContent = er.message; });
    }
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (t.id === "f-mi-pre") {
      var p = PRESETS[Number(t.value)], f = t.form, set = function (n, v) { var x = f.querySelector("#f-mi-" + n); if (x) x.value = v; };
      set("ih", p[1]); set("ip", p[2]); set("sh", p[3]); set("sp", p[4]);
      var gh = f.querySelector("#mi-ghelp"); if (gh) gh.hidden = p !== PRESETS[0];
      var adv = f.querySelector(".ml-adv"); if (adv) adv.open = !p[1];
      return;
    }
    if (!t.hasAttribute || !t.hasAttribute("data-ml-file") || !t.files) return;
    Array.prototype.forEach.call(t.files, function (x) { M.files.push(x); });
    t.value = ""; drawFiles();
  });
  document.addEventListener("input", function (ev) {
    var f = ev.target.closest && ev.target.closest("#ml-form");
    if (!f || !M.draft) return;
    M.draft.to = f.querySelector("#f-ml-to").value; M.draft.cc = f.querySelector("#f-ml-cc").value;
    M.draft.subject = f.querySelector("#f-ml-subject").value; M.draft.body = f.querySelector("#f-ml-body").value;
  });

  (window.EZModules = window.EZModules || []).push({
    pages: {
      mail: function (parts) {
        A = window.EZApp;
        if (!can()) return back("#/more", "More") + '<div class="card empty"><b>Email is for supervisors, managers and admins</b></div>';
        if (parts[1] === "m" && parts[2]) return viewMsg(decodeURIComponent(parts.slice(2).join("/")));
        if (parts[1] === "new") return viewNew();
        if (parts[1] === "imap") return viewImapForm(parts[2]);
        if (parts[1] === "setup") return viewSetup(parts[2] === "outlook" ? "outlook" : "gmail");
        return viewInbox();
      }
    },
    menu: function () {
      A = window.EZApp;
      if (!can()) return [];
      return [{ href: "#/mail", label: "Email", icon: A.ICON.mail, note: signedIn() ? M.email : "Your own Gmail, Outlook or other email" }];
    },
    afterRender: function () { A = window.EZApp; if (/^#\/mail\/new/.test(location.hash)) drawFiles(); },
    holdRefresh: function (hash) { return /^#\/mail\/(new|imap|setup)/.test(hash); }
  });
  window.EZMail = { compose: function (o) { M.draft = Object.assign({ to: "", cc: "", subject: "", body: "" }, o || {}); M.files = (o && o.files) || []; location.hash = "#/mail/new"; } };
})();

/* 8.9.111: full refresh of the app files on every phone */
