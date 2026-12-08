/*
 * 8.7 Email (owner: "login option for my email, read and send mail" – Google / Gmail, office staff too).
 * Each supervisor / manager / admin signs in to their OWN Google mailbox with "Sign in with Google" (Google Identity Services token client,
 * scopes gmail.modify + gmail.send) and the app talks straight to the Gmail API from the phone / PC. Nothing from the mailbox is stored in
 * Firebase; the access token lives only in memory (about 1 hour, renewed by tapping "Sign in" again – usually one tap, no password).
 * Setup (once, owner / admin): Google Cloud → Gmail API on, OAuth consent screen, OAuth client ID (Web) with the app's address as an
 * authorised JavaScript origin; the client ID goes into settings/company.gmailClientId (pasted on #/mail) or config.js gmailClientId.
 * Android: Google does not allow its sign-in inside an app WebView, so the Android app opens the email page in the phone's browser.
 * Routes: #/mail (inbox), #/mail/m/<id> (read), #/mail/new (write; reply / forward fill M.draft).
 */
(function () {
  "use strict";
  var A = null;
  var SCOPES = "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send";
  var API = "https://gmail.googleapis.com/gmail/v1/users/me/";
  var M = { tok: null, exp: 0, email: "", box: "INBOX", q: "", list: null, next: "", loading: false, err: "", msgs: {}, draft: null, files: [], gisP: null };
  var LS = "ezstaff-mail-hint";

  function e(s) { return A.esc(s); }
  function can() { guard(); return !!(A && A.st.user && A.isOffice()); }
  /** owner: "only that person can read and write – no one can access others' email": the Google pass belongs to the app user who signed in;
   *  another app account on the same phone (or signing out of the app) wipes it, and the remembered address is kept per app user */
  function guard() {
    var uid = A && A.st.user ? A.st.user.uid : "";
    if (M.uid !== uid) { if (M.tok && window.google && google.accounts) try { google.accounts.oauth2.revoke(M.tok, function () {}); } catch (x) {} M.tok = null; M.exp = 0; M.email = ""; M.list = null; M.msgs = {}; M.draft = null; M.files = []; M.uid = uid; }
  }
  function isAndroid() { return !!window.EZAndroid || /EZFuelAndroid/.test(navigator.userAgent); }
  function clientId() { return ((A.st.settings || {}).gmailClientId || (A.C || {}).gmailClientId || "").trim(); }
  function signedIn() { return !!M.tok && Date.now() < M.exp - 60000; }
  function hint() { try { return localStorage.getItem(LS + "-" + M.uid) || ""; } catch (x) { return ""; } }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function appUrl() { return String((A.C || {}).updateUrl || "https://app.ez-storages.com/").replace(/#.*$/, "") + "#/mail"; }

  // ------------------------------------------------------------------ Google sign-in

  function loadGis() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if (M.gisP) return M.gisP;
    M.gisP = new Promise(function (ok, bad) {
      var s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client"; s.async = true;
      s.onload = function () { ok(); };
      s.onerror = function () { M.gisP = null; bad(new Error("Couldn't load Google sign-in – check the internet connection.")); };
      document.head.appendChild(s);
    });
    return M.gisP;
  }
  function signIn(quiet) {
    var id = clientId();
    if (!id) return Promise.reject(new Error("Email is not set up yet."));
    return loadGis().then(function () {
      return new Promise(function (ok, bad) {
        var tc = google.accounts.oauth2.initTokenClient({
          client_id: id, scope: SCOPES, hint: hint() || undefined,
          callback: function (r) {
            if (r.error) return bad(new Error(r.error_description || r.error));
            if (!google.accounts.oauth2.hasGrantedAllScopes(r, "https://www.googleapis.com/auth/gmail.modify", "https://www.googleapis.com/auth/gmail.send"))
              return bad(new Error("Please allow the app to read and send your email (tick both boxes on the Google page)."));
            M.tok = r.access_token; M.exp = Date.now() + (Number(r.expires_in) || 3600) * 1000;
            ok();
          },
          error_callback: function (er) { bad(new Error(er && er.type === "popup_closed" ? "Sign in was closed." : er && er.type === "popup_failed_to_open" ? "Allow pop-ups for this site, then try again." : "Sign in didn't finish.")); }
        });
        tc.requestAccessToken({ prompt: quiet ? "" : (hint() ? "" : "select_account") });
      });
    }).then(function () {
      return api("profile").then(function (p) { M.email = p.emailAddress || ""; try { localStorage.setItem(LS + "-" + M.uid, M.email); } catch (x) {} });
    });
  }
  function signOut() {
    var t = M.tok;
    M.tok = null; M.exp = 0; M.email = ""; M.list = null; M.msgs = {};
    try { localStorage.removeItem(LS + "-" + M.uid); } catch (x) {}
    if (t && window.google && google.accounts) try { google.accounts.oauth2.revoke(t, function () {}); } catch (x) {}
    A.route();
  }

  // ------------------------------------------------------------------ Gmail API

  function api(path, opt) {
    opt = opt || {};
    if (!signedIn()) return Promise.reject(Object.assign(new Error("Signed out – tap Sign in with Google."), { auth: true }));
    var h = { Authorization: "Bearer " + M.tok };
    if (opt.body && !opt.raw) h["Content-Type"] = "application/json";
    if (opt.type) h["Content-Type"] = opt.type;
    return fetch((opt.upload ? "https://gmail.googleapis.com/upload/gmail/v1/users/me/" : API) + path, {
      method: opt.method || (opt.body ? "POST" : "GET"), headers: h, body: opt.body ? (opt.raw ? opt.body : JSON.stringify(opt.body)) : undefined
    }).then(function (r) {
      if (r.status === 401) { M.tok = null; throw Object.assign(new Error("Signed out – tap Sign in with Google."), { auth: true }); }
      if (r.status === 204) return {};
      return r.json().then(function (j) {
        if (!r.ok) throw new Error((j.error && j.error.message) || ("Gmail error " + r.status));
        return j;
      });
    });
  }
  function hdr(m, name) {
    var hs = (m.payload && m.payload.headers) || [], n = name.toLowerCase();
    for (var i = 0; i < hs.length; i++) if (hs[i].name.toLowerCase() === n) return hs[i].value;
    return "";
  }
  function who(v) { var m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>/.exec(v || ""); return m ? (m[1].trim() || m[2]) : (v || ""); }
  function addr(v) { var m = /<([^>]+)>/.exec(v || ""); return (m ? m[1] : v || "").trim(); }
  function when(ms) {
    var d = new Date(Number(ms)), t = A.today(), ds = A.dateOf ? A.dateOf(Number(ms)) : "";
    if (ds === t) return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    return d.toLocaleDateString("en-US", { day: "numeric", month: "short" }) + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : "");
  }
  function b64bytes(s) {
    var b = atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), u = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }
  function decode(data, cs) {
    var u = b64bytes(data);
    try { return new TextDecoder(cs || "utf-8").decode(u); } catch (x) { return new TextDecoder("utf-8").decode(u); }
  }
  function charset(p) { var c = /charset="?([^";]+)/i.exec(hdr({ payload: p }, "Content-Type")); return c ? c[1] : "utf-8"; }
  /** → {html, text, files:[{name, mime, size, id}]} */
  function bodyOf(m) {
    var out = { html: "", text: "", files: [] };
    (function walk(p) {
      if (!p) return;
      var mt = (p.mimeType || "").toLowerCase();
      if (p.filename && p.body && (p.body.attachmentId || p.body.data)) out.files.push({ name: p.filename, mime: p.mimeType, size: p.body.size || 0, id: p.body.attachmentId, data: p.body.data });
      else if (mt === "text/html" && p.body && p.body.data && !out.html) out.html = decode(p.body.data, charset(p));
      else if (mt === "text/plain" && p.body && p.body.data && !out.text) out.text = decode(p.body.data, charset(p));
      (p.parts || []).forEach(walk);
    })(m.payload);
    return out;
  }

  function load(more) {
    if (!signedIn()) return;
    M.loading = true; M.err = "";
    if (!more) { M.list = M.list || null; M.next = ""; }
    var q = "maxResults=25" + (M.box ? "&labelIds=" + M.box : "") + (M.q ? "&q=" + encodeURIComponent(M.q) : "") + (more && M.next ? "&pageToken=" + M.next : "");
    A.refresh();
    api("messages?" + q).then(function (r) {
      M.next = r.nextPageToken || "";
      var ids = (r.messages || []).map(function (x) { return x.id; });
      return Promise.all(ids.map(function (id) {
        return api("messages/" + id + "?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date").catch(function () { return null; });
      }));
    }).then(function (ms) {
      ms = ms.filter(Boolean);
      M.list = more ? (M.list || []).concat(ms) : ms;
      M.loading = false; A.refresh();
    }).catch(function (er) { M.loading = false; M.err = er.message; if (!more) M.list = M.list || []; A.refresh(); });
  }
  function open(id) {
    if (M.msgs[id] && M.msgs[id].full) return;
    M.msgs[id] = { loading: true };
    api("messages/" + id + "?format=full").then(function (m) {
      m.full = true; M.msgs[id] = m; A.refresh();
      if ((m.labelIds || []).indexOf("UNREAD") >= 0) {
        api("messages/" + id + "/modify", { body: { removeLabelIds: ["UNREAD"] } }).then(function () {
          (M.list || []).forEach(function (x) { if (x.id === id) x.labelIds = (x.labelIds || []).filter(function (l) { return l !== "UNREAD"; }); });
        }).catch(function () {});
      }
    }).catch(function (er) { M.msgs[id] = { err: er.message }; A.refresh(); });
  }

  // ------------------------------------------------------------------ pages

  function setupCard() {
    var adm = A.isAdmin && A.isAdmin();
    return '<div class="card stack ml-setup"><b>📧 Email is not set up yet</b>' +
      (adm ? '<p class="sub" style="margin:0">One-time setup in Google Cloud (project <b>ezfuel-20933</b>):</p><ol class="ml-steps">' +
        "<li>APIs &amp; Services → Library → <b>Gmail API</b> → Enable.</li>" +
        "<li>OAuth consent screen: app name EZ-STORAGES, support email; user type <b>Internal</b> (Google Workspace) or <b>External</b> + add each person as a <b>Test user</b> (Gmail).</li>" +
        "<li>Credentials → Create credentials → <b>OAuth client ID</b> → Web application. Authorised JavaScript origins: <code>https://app.ez-storages.com</code></li>" +
        "<li>Copy the <b>Client ID</b> (ends with .apps.googleusercontent.com) and paste it here.</li></ol>" +
        A.field("ml-cid", "Google OAuth Client ID", "text", "", 'data-notr autocomplete="off" spellcheck="false" placeholder="1234…apps.googleusercontent.com"') +
        '<button class="btn primary" data-ml="cid">Save</button>'
        : '<p class="sub" style="margin:0">Ask the owner or an admin to finish the email setup.</p>') + "</div>";
  }
  function viewInbox() {
    var h = '<div class="spread"><h1>📧 Email</h1>' + (signedIn() ? '<a class="btn small primary" href="#/mail/new" data-ml="new">✏️ Write</a>' : "") + "</div>";
    if (!clientId()) return h + setupCard();
    if (isAndroid()) {
      return h + '<div class="card stack ml-hero"><div class="ml-g">G</div><b>Open your Gmail in the browser</b><p class="sub" style="margin:0">Google allows its sign-in only in a real browser, so the email page opens in Chrome – same app, same account.</p>' +
        '<a class="btn primary block" href="' + e(appUrl()) + '" target="_blank" rel="noopener">Open email in the browser ↗</a></div>';
    }
    if (!signedIn()) {
      return h + '<div class="card stack ml-hero"><div class="ml-g">G</div><b>' + (M.email || hint() ? "Signed out after 1 hour – sign in again" : "Your own Gmail inside EZ-STORAGES") + "</b>" +
        '<p class="sub" style="margin:0">Read, reply and send from your own mailbox. Your emails stay in Google – the app keeps nothing.' + (hint() ? " Last: " + e(hint()) : "") + "</p>" +
        '<button class="btn primary block ml-gbtn" data-ml="signin"><span class="ml-gi">G</span>Sign in with Google</button>' + (M.err ? '<div class="banner bad">' + e(M.err) + "</div>" : "") + "</div>";
    }
    if (M.list === null && !M.loading) setTimeout(function () { load(); }, 0);
    h += '<div class="ml-me"><span>Signed in as <b>' + e(M.email) + '</b></span><button class="link" data-ml="signout">Sign out</button></div>';
    h += '<div class="chips ml-tabs">' + [["INBOX", "📥 Inbox"], ["UNREAD", "● Unread"], ["STARRED", "⭐ Starred"], ["SENT", "📤 Sent"], ["", "All"]].map(function (t) {
      return '<button class="chip' + (M.box === t[0] ? " on" : "") + '" data-ml="box" data-v="' + t[0] + '">' + t[1] + "</button>";
    }).join("") + "</div>";
    h += '<form class="ml-search" data-ml-search><input type="search" id="ml-q" placeholder="Search mail (name, subject, words…)" value="' + e(M.q) + '"><button class="btn small">Search</button></form>';
    if (M.err) h += '<div class="banner bad">' + e(M.err) + ' <button class="link" data-ml="reload">Try again</button></div>';
    if (!M.list) return h + '<div class="card empty"><b>Loading your mail…</b></div>';
    if (!M.list.length) return h + '<div class="card empty"><b>No emails here</b></div>';
    h += '<div class="card flush ml-list">' + M.list.map(function (m) {
      var un = (m.labelIds || []).indexOf("UNREAD") >= 0, sent = M.box === "SENT", from = sent ? "To: " + who(hdr(m, "To")) : who(hdr(m, "From"));
      var nm = from.replace(/^To: /, "") || "?";
      return '<a class="ml-row' + (un ? " un" : "") + '" href="#/mail/m/' + e(m.id) + '"><span class="ml-av" style="--h:' + (nm.charCodeAt(0) * 37 % 360) + '">' + e(nm.charAt(0).toUpperCase()) + "</span>" +
        '<span class="ml-mid"><b>' + e(from) + "</b><i>" + e(hdr(m, "Subject") || "(no subject)") + "</i><small>" + e(m.snippet ? decodeEnt(m.snippet) : "") + "</small></span>" +
        '<span class="ml-when">' + e(when(m.internalDate)) + ((m.labelIds || []).indexOf("STARRED") >= 0 ? "<br>⭐" : "") + "</span></a>";
    }).join("") + "</div>";
    if (M.next) h += '<button class="btn block" data-ml="more" style="margin-top:10px"' + (M.loading ? " disabled" : "") + ">" + (M.loading ? "Loading…" : "Show more") + "</button>";
    return h;
  }
  function decodeEnt(s) { var t = document.createElement("textarea"); t.innerHTML = s; return t.value; }
  function viewMsg(id) {
    var h = back("#/mail", "Email");
    if (!signedIn()) return h + viewInbox();
    var m = M.msgs[id];
    if (!m || (!m.full && !m.err)) { open(id); return h + '<div class="card empty"><b>Opening…</b></div>'; }
    if (m.err) return h + '<div class="banner bad">' + e(m.err) + "</div>";
    var b = bodyOf(m), star = (m.labelIds || []).indexOf("STARRED") >= 0;
    h += '<h1 class="ml-subj">' + e(hdr(m, "Subject") || "(no subject)") + "</h1>" +
      '<div class="card ml-head"><span class="ml-av" style="--h:' + (who(hdr(m, "From")).charCodeAt(0) * 37 % 360) + '">' + e((who(hdr(m, "From")) || "?").charAt(0).toUpperCase()) + "</span><div><b>" + e(who(hdr(m, "From"))) + "</b>" +
      "<small>" + e(addr(hdr(m, "From"))) + "</small><small>To: " + e(hdr(m, "To")) + (hdr(m, "Cc") ? " · Cc: " + e(hdr(m, "Cc")) : "") + "</small><small>" + e(new Date(Number(m.internalDate)).toLocaleString("en-GB")) + "</small></div></div>";
    h += '<div class="btn-row ml-acts"><button class="btn primary" data-ml="reply" data-v="' + e(id) + '">↩ Reply</button><button class="btn" data-ml="replyall" data-v="' + e(id) + '">↩↩ All</button>' +
      '<button class="btn" data-ml="fwd" data-v="' + e(id) + '">↪ Forward</button><button class="btn" data-ml="star" data-v="' + e(id) + '">' + (star ? "★ Starred" : "☆ Star") + "</button>" +
      '<button class="btn bad" data-ml="trash" data-v="' + e(id) + '">🗑</button></div>';
    if (b.files.length) h += '<div class="ml-files">' + b.files.map(function (f, i) {
      return '<button class="ml-file" data-ml="att" data-v="' + e(id) + '" data-i="' + i + '">📎 ' + e(f.name) + " <small>" + Math.max(1, Math.round(f.size / 1024)) + " KB</small></button>";
    }).join("") + "</div>";
    if (b.html) h += '<iframe class="ml-body" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" srcdoc="' +
      e('<!doctype html><meta charset="utf-8"><base target="_blank"><meta name="viewport" content="width=device-width"><style>body{font:15px/1.45 -apple-system,Segoe UI,Roboto,sans-serif;margin:12px;word-wrap:break-word;color:#111;background:#fff}img{max-width:100%;height:auto}table{max-width:100%}</style>' + b.html) + '"></iframe>';
    else h += '<div class="card ml-text">' + e(b.text || m.snippet || "").replace(/\n/g, "<br>") + "</div>";
    return h;
  }
  function viewNew() {
    if (!signedIn()) return back("#/mail", "Email") + viewInbox();
    var d = M.draft || (M.draft = { to: "", cc: "", subject: "", body: "" });
    return back("#/mail", "Email") + "<h1>" + (d.replyTo ? "↩ Reply" : d.fwd ? "↪ Forward" : "✏️ New email") + '</h1><form id="ml-form" class="card stack">' +
      '<div class="ml-from">From: <b>' + e(M.email) + "</b></div>" +
      A.field("ml-to", "To", "text", d.to, 'data-notr autocomplete="email" inputmode="email" placeholder="name@company.com, other@…"') +
      A.field("ml-cc", "Cc (optional)", "text", d.cc, 'data-notr autocomplete="email" inputmode="email"') +
      A.field("ml-subject", "Subject", "text", d.subject, 'data-notr') +
      '<div class="field"><label for="f-ml-body">Message</label><textarea id="f-ml-body" rows="10" data-notr>' + e(d.body) + "</textarea></div>" +
      '<div class="ml-files" id="ml-files"></div><label class="btn small">📎 Attach files<input type="file" multiple data-ml-file hidden></label>' +
      (d.fwdFiles && d.fwdFiles.length ? '<p class="sub" style="margin:0">The original attachments go with it (' + d.fwdFiles.length + ").</p>" : "") +
      '<div id="ml-msg" class="banner bad" hidden></div><div class="btn-row"><a class="btn" href="#/mail" data-ml="discard">Cancel</a><button class="btn primary" type="submit">📤 Send</button></div></form>';
  }
  function drawFiles() {
    var box = document.getElementById("ml-files"); if (!box) return;
    box.innerHTML = M.files.map(function (f, i) { return '<span class="ml-file">📎 ' + e(f.name) + " <small>" + Math.max(1, Math.round(f.size / 1024)) + ' KB</small><button type="button" data-ml="unatt" data-i="' + i + '">×</button></span>'; }).join("");
  }

  // ------------------------------------------------------------------ write / send

  function quote(m) {
    var b = bodyOf(m), t = b.text || (b.html ? (new DOMParser().parseFromString(b.html, "text/html").body.innerText || "") : "");
    return "\n\n\nOn " + new Date(Number(m.internalDate)).toLocaleString("en-GB") + ", " + hdr(m, "From") + " wrote:\n" + t.split("\n").map(function (l) { return "> " + l; }).join("\n");
  }
  function startReply(id, all, fwd) {
    var m = M.msgs[id]; if (!m || !m.full) return;
    var subj = hdr(m, "Subject") || "", me = M.email.toLowerCase();
    if (fwd) {
      M.draft = { to: "", cc: "", subject: /^fwd?:/i.test(subj) ? subj : "Fwd: " + subj, fwd: id, fwdFiles: bodyOf(m).files,
        body: "\n\n---------- Forwarded message ----------\nFrom: " + hdr(m, "From") + "\nDate: " + hdr(m, "Date") + "\nSubject: " + subj + "\nTo: " + hdr(m, "To") + "\n\n" + quote(m).replace(/^\s+On [^\n]*\n/, "").replace(/^> ?/gm, "") };
    } else {
      var to = hdr(m, "Reply-To") || hdr(m, "From"), cc = "";
      if (addr(to).toLowerCase() === me) to = hdr(m, "To");
      if (all) cc = [hdr(m, "To"), hdr(m, "Cc")].join(",").split(",").map(function (x) { return x.trim(); })
        .filter(function (x) { return x && addr(x).toLowerCase() !== me && addr(x).toLowerCase() !== addr(to).toLowerCase(); }).join(", ");
      M.draft = { to: to, cc: cc, subject: /^re:/i.test(subj) ? subj : "Re: " + subj, body: quote(m), replyTo: id, threadId: m.threadId,
        msgId: hdr(m, "Message-ID"), refs: (hdr(m, "References") + " " + hdr(m, "Message-ID")).trim() };
    }
    M.files = [];
    location.hash = "#/mail/new";
  }
  function b64(str) { return btoa(unescape(encodeURIComponent(str))); }
  function wrap(s) { return s.replace(/(.{76})/g, "$1\r\n"); }
  function encH(s) { return /^[\x20-\x7e]*$/.test(s) ? s : "=?UTF-8?B?" + b64(s) + "?="; }
  function bufB64(buf) {
    var u = new Uint8Array(buf), s = "", CH = 0x8000;
    for (var i = 0; i < u.length; i += CH) s += String.fromCharCode.apply(null, u.subarray(i, i + CH));
    return btoa(s);
  }
  function fileB64(f) {
    if (f.b64) return Promise.resolve(f.b64);
    return new Promise(function (ok, bad) { var r = new FileReader(); r.onload = function () { ok(bufB64(r.result)); }; r.onerror = function () { bad(new Error("Couldn't read " + f.name)); }; r.readAsArrayBuffer(f); });
  }
  function fwdB64(msgId, f) {
    if (f.data) return Promise.resolve(f.data.replace(/-/g, "+").replace(/_/g, "/"));
    return api("messages/" + msgId + "/attachments/" + f.id).then(function (r) { return r.data.replace(/-/g, "+").replace(/_/g, "/"); });
  }
  function send(f) {
    var d = M.draft || {}, val = function (n) { return f.querySelector("#f-ml-" + n).value.trim(); };
    var to = val("to"), cc = val("cc"), subject = val("subject"), body = f.querySelector("#f-ml-body").value;
    var msg = f.querySelector("#ml-msg"), bad = function (t) { msg.hidden = false; msg.textContent = t; };
    var okAddr = function (list) { return list.split(/[,;]/).map(function (x) { return x.trim(); }).filter(Boolean).every(function (x) { return /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(addr(x)); }); };
    if (!to || !okAddr(to)) return bad("Check the To address.");
    if (cc && !okAddr(cc)) return bad("Check the Cc address.");
    var size = M.files.reduce(function (s, x) { return s + x.size; }, 0) + (d.fwdFiles || []).reduce(function (s, x) { return s + (x.size || 0); }, 0);
    if (size > 24 * 1024 * 1024) return bad("Attachments are too big (Gmail allows 25 MB).");
    var btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Sending…";
    var att = M.files.map(function (x) { return fileB64(x).then(function (b) { return { name: x.name, mime: x.type || "application/octet-stream", b: b }; }); })
      .concat((d.fwdFiles || []).map(function (x) { return fwdB64(d.fwd, x).then(function (b) { return { name: x.name, mime: x.mime || "application/octet-stream", b: b }; }); }));
    Promise.all(att).then(function (files) {
      var bd = "ez" + Date.now().toString(36) + Math.random().toString(36).slice(2), CR = "\r\n";
      var head = ["From: " + M.email, "To: " + to.replace(/[\r\n]/g, " ")].concat(cc ? ["Cc: " + cc.replace(/[\r\n]/g, " ")] : [])
        .concat(["Subject: " + encH(subject.replace(/[\r\n]/g, " ")), "MIME-Version: 1.0"])
        .concat(d.msgId ? ["In-Reply-To: " + d.msgId, "References: " + d.refs] : []);
      var text = ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(b64(body))].join(CR);
      var raw = files.length ? head.concat(['Content-Type: multipart/mixed; boundary="' + bd + '"', "", "--" + bd, text].concat(files.map(function (x) {
        return ["--" + bd, 'Content-Type: ' + x.mime + '; name="' + encH(x.name) + '"', 'Content-Disposition: attachment; filename="' + encH(x.name) + '"', "Content-Transfer-Encoding: base64", "", wrap(x.b)].join(CR);
      })).concat(["--" + bd + "--", ""])).join(CR) : head.concat([text]).join(CR);
      var path = "messages/send?uploadType=media";
      if (d.threadId) {
        // the upload endpoint can't carry threadId: send as JSON with base64url raw (fine up to ~5 MB) for replies
        var r64 = btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        return api("messages/send", { body: { raw: r64, threadId: d.threadId } });
      }
      return api(path, { upload: true, raw: true, body: raw, type: "message/rfc822" });
    }).then(function () {
      M.draft = null; M.files = []; M.list = null;
      A.toast("📤 Sent");
      location.hash = "#/mail";
    }).catch(function (er) { btn.disabled = false; btn.textContent = "📤 Send"; bad(er.message); });
  }
  function download(id, i) {
    var m = M.msgs[id], f = m && bodyOf(m).files[i]; if (!f) return;
    A.toast("Opening " + f.name + "…");
    fwdB64(id, f).then(function (b) {
      var u = b64bytes(b), blob = new Blob([u], { type: f.mime || "application/octet-stream" });
      A.saveFile(blob, f.name);
    }).catch(function (er) { A.toast(er.message); });
  }

  // ------------------------------------------------------------------ events

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-ml]");
    if (!el || !A) return;
    var a = el.getAttribute("data-ml"), v = el.getAttribute("data-v");
    if (a === "signin") {
      el.disabled = true; M.err = "";
      signIn(false).then(function () { M.list = null; A.route(); }).catch(function (er) { M.err = er.message; A.route(); });
    } else if (a === "signout") signOut();
    else if (a === "box") { M.box = v; M.list = null; A.route(); }
    else if (a === "more") load(true);
    else if (a === "reload") { M.list = null; A.route(); }
    else if (a === "new") { M.draft = null; M.files = []; }
    else if (a === "discard") { M.draft = null; M.files = []; }
    else if (a === "reply" || a === "replyall" || a === "fwd") startReply(v, a === "replyall", a === "fwd");
    else if (a === "att") download(v, Number(el.getAttribute("data-i")));
    else if (a === "unatt") { M.files.splice(Number(el.getAttribute("data-i")), 1); drawFiles(); }
    else if (a === "star") {
      var m = M.msgs[v], on = (m.labelIds || []).indexOf("STARRED") >= 0;
      api("messages/" + v + "/modify", { body: on ? { removeLabelIds: ["STARRED"] } : { addLabelIds: ["STARRED"] } }).then(function (r) { m.labelIds = r.labelIds; M.list = null; A.route(); }).catch(function (er) { A.toast(er.message); });
    } else if (a === "trash") {
      if (!confirm("Move this email to the Bin?")) return;
      api("messages/" + v + "/trash", { method: "POST" }).then(function () { delete M.msgs[v]; M.list = null; A.toast("Moved to the Bin"); location.hash = "#/mail"; }).catch(function (er) { A.toast(er.message); });
    } else if (a === "cid") {
      var id = (document.getElementById("f-ml-cid") || {}).value || "";
      id = id.trim();
      if (!/\.apps\.googleusercontent\.com$/.test(id)) return A.toast("That doesn't look like a Client ID (it ends with .apps.googleusercontent.com)");
      A.S.db().collection("settings").doc("company").set({ gmailClientId: id }, { merge: true }).then(function () { A.toast("Saved – email is ready"); }).catch(function (er) { A.toast(er.message); });
    }
  });
  document.addEventListener("submit", function (ev) {
    if (ev.target.id === "ml-form") { ev.preventDefault(); send(ev.target); }
    else if (ev.target.hasAttribute && ev.target.hasAttribute("data-ml-search")) { ev.preventDefault(); M.q = ev.target.querySelector("#ml-q").value.trim(); M.list = null; A.route(); }
  });
  document.addEventListener("input", function (ev) {
    var f = ev.target.closest && ev.target.closest("#ml-form");
    if (!f || !M.draft) return;
    M.draft.to = f.querySelector("#f-ml-to").value; M.draft.cc = f.querySelector("#f-ml-cc").value;
    M.draft.subject = f.querySelector("#f-ml-subject").value; M.draft.body = f.querySelector("#f-ml-body").value;
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!t.hasAttribute || !t.hasAttribute("data-ml-file") || !t.files) return;
    Array.prototype.forEach.call(t.files, function (f) { M.files.push(f); });
    t.value = ""; drawFiles();
  });

  (window.EZModules = window.EZModules || []).push({
    pages: {
      mail: function (parts) {
        A = window.EZApp;
        if (!can()) return back("#/more", "More") + '<div class="card empty"><b>Email is for supervisors, managers and admins</b></div>';
        if (parts[1] === "m" && parts[2]) return viewMsg(parts[2]);
        if (parts[1] === "new") return viewNew();
        return viewInbox();
      }
    },
    menu: function () {
      A = window.EZApp;
      if (!can()) return [];
      var un = signedIn() && M.list ? M.list.filter(function (m) { return (m.labelIds || []).indexOf("UNREAD") >= 0; }).length : 0;
      return [{ href: "#/mail", label: "Email", icon: A.ICON.mail, note: signedIn() ? M.email : "Your Gmail – read and send", badge: un || undefined }];
    },
    afterRender: function () { A = window.EZApp; if (/^#\/mail\/new/.test(location.hash)) drawFiles(); },
    holdRefresh: function (hash) { return /^#\/mail\/new/.test(hash); }
  });
  window.EZMail = { compose: function (o) { M.draft = Object.assign({ to: "", cc: "", subject: "", body: "" }, o || {}); M.files = (o && o.files) || []; location.hash = "#/mail/new"; } };
})();
