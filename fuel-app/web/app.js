/* Staff app (attendance, overtime, fuel claims): screens and behaviour. Company details come from config.js. */
(function () {
  "use strict";

  var S = window.EZStore, C = window.EZ_CONFIG, P = window.EZPdf;
  var APP = C.appName || "EZ Staff", CO = C.companyName || "";
  try { document.title = APP; } catch (e) {}
  var LOCAL = S.mode === "local"; // one driver per phone, no server
  // Online, the office account (role "admin") sees every driver; drivers see their own bills.
  var $main, $nav;
  var st = {
    user: null, ready: false, mine: [], all: [], users: [], allError: null,
    unsub: [], filter: { status: "all", month: "all", driver: "all", q: "" }, officeTab: "queue",
    draft: null, step: 1, photoCache: {}, loginTab: "in", bills: [], allBills: [], office: { driver: "all", month: "all", timeStaff: "all" },
    att: [], allAtt: [], ot: [], allOt: [], pay: {}, settings: null, live: [], attLoaded: false, trackKey: "", trackMsg: ""
  };

  // ------------------------------------------------------------------ helpers

  function esc(s) {
    return String(s === undefined || s === null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function kd(n) { return (Number(n) || 0).toFixed(3); }
  function lit(n) { return (Number(n) || 0).toFixed(2); }
  function today() {
    var d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }
  function fmtDate(iso) {
    if (!iso) return "—";
    var d = new Date(String(iso).slice(0, 10) + "T00:00:00");
    return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  function fmtTime(ms) {
    if (!ms) return "";
    var d = new Date(ms);
    return d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) + ", " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }
  function monthKey(c) {
    var iso = c.submissionDate || c.periodTo || dateOf(c.createdAt || Date.now());
    return String(iso).slice(0, 7);
  }
  function monthLabel(key) {
    var p = key.split("-");
    return new Date(+p[0], +p[1] - 1, 1).toLocaleDateString(undefined, { month: "short", year: "numeric" });
  }
  function initials(name) {
    return String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0].toUpperCase(); }).join("");
  }
  function statusChip(s) {
    var m = S.STATUS[s] || { label: s, tone: "muted" };
    return '<span class="status ' + m.tone + '">' + esc(m.label) + "</span>";
  }
  /** 8.9.99: a paid claim the driver has not signed for yet shows "Paid, to confirm" */
  function claimChip(c) {
    if (c && c.status === "paid" && !LOCAL && (c.receivedAt || rcvWait(c))) return c.receivedAt ? '<span class="status good">Paid ✓ received</span>' : '<span class="status warn">Paid, to confirm</span>';
    return statusChip(c.status);
  }
  function amountOf(c) {
    return c.amountApproved !== undefined && c.amountApproved !== null && ["approved", "paid"].indexOf(c.status) >= 0
      ? Number(c.amountApproved) : (c.totals ? c.totals.amount : 0);
  }
  // Online roles: driver (staff) < supervisor (verifies) < manager (approves, pays) < admin (also manages people)
  function role() { return !LOCAL && st.user ? st.user.role || "driver" : "driver"; }
  function isAdmin() { return role() === "admin"; }
  /** Fuel allowance: people without it only use attendance. Accounts from before this setting keep fuel. */
  /** Only EZ Management (one admin) changes people's access and settings; before an EZ Management account is set, every admin can. */
  /** Salaries and payroll: only EZ Management, the CEO and HR (other admins don't see them). HR and EZ Management set salaries. */
  function canSalary() { return LOCAL ? isAdmin() : isCEO() || isHR() || canPeople(); }
  function canSetSalary() { return LOCAL ? isAdmin() : isHR() || canPeople(); }
  function ensurePay() {
    if (true) return; // 7.16: no payroll in the app any more – salaries are not loaded
    if (st.payOn || LOCAL || !canSalary() || !st.unsub) return;
    st.payOn = true;
    st.unsub.push(S.watchPay(function (m) { st.pay = m; refresh(); }));
  }
  /** Live location map, team contacts, other people's photos and staff details: admins and above only (admin, CEO, owner). */
  function canSeeStaff() { return !LOCAL && isAdmin(); }
  /** Management (EZ Management, the CEO, and people EZ Management ticks "Management – monitors only"): they watch the staff, they are not staff –
   *  no clock in / out, not in staff lists, counts, task / team pickers or the staff master file, and their number is never shown. */
  function isMgmt(u) { return !LOCAL && !!u && ((u.monitor === true && ["supervisor", "manager", "admin"].indexOf(u.role) >= 0) || u.ceo === true || (!!st.owner && !st.owner.hidden && st.owner.uid === u.uid)); }
  /** 8.6.3 (owner): everyone clocks in / out except the main EZ Management account – managers, admins, the CEO and the second EZ Management accounts too.
   *  EZ Management's device marks its own account `mainOwner: true`, so other admins (who can't read owner/main) also know. */
  function isMainOwnerU(u) { return !!u && ((!!st.owner && !st.owner.hidden && st.owner.uid === u.uid) || u.mainOwner === true); }
  // 8.6.7 (owner: "the CEO only monitors, no IN and OUT"): the CEO never clocks in either; an old open clock-in of the CEO is hidden too
  // 8.9.7 (owner: "give clock in and out for Harichandra"): EZ Management may tick "⏱ Clocks in / out" (users.clockOn) for the CEO
  function clocks(u) { return !LOCAL && !!u && !isMainOwnerU(u) && (u.ceo !== true || u.clockOn === true); }
  /** 8.6.3 (owner): managers and admins (CEO and second EZ Management accounts included) never get overtime, however long they work. */
  //  8.6.4: and anyone on a "Regular" shift (a shift with noOt: fixed working time, no overtime payment).
  function noOt(u) { return !LOCAL && !!u && (u.role === "manager" || u.role === "admin" || !!(u.shiftId && shiftOf(u).noOt)); }
  /** 8.9.43 (owner: "whoever works on Friday, it comes under OT automatically"): managers / admins never get OT; a Regular (no-OT) shift
   *  gets no OT on normal days, but Friday (rest day) and public holidays are overtime for everyone who clocks in. */
  function noOtRole(u) { return !LOCAL && !!u && (u.role === "manager" || u.role === "admin"); }
  function regShift(u) { return !!(u && u.shiftId && shiftOf(u).noOt); }
  function otDay(u, date) { return LOCAL || (clocks(u) && !noOtRole(u) && (!regShift(u) || dayType(date) !== "normal")); }
  /** Management's own clock-ins (e.g. from before they were marked management) and overtime never show anywhere: Who's in, counts, OT, payroll. */
  function dropMgmt() {
    var mg = {}, no = {};
    (st.users || []).forEach(function (u) { if (!clocks(u)) mg[u.uid] = true; if (!clocks(u) || noOtRole(u)) no[u.uid] = true; });
    if (st.owner && !st.owner.hidden && st.owner.uid) mg[st.owner.uid] = no[st.owner.uid] = true;
    if (st.allAttRaw) st.allAtt = st.allAttRaw.filter(function (e) { return !mg[e.ownerUid]; });
    if (st.allOtRaw) st.allOt = st.allOtRaw.filter(function (o) { return !no[o.ownerUid]; });
    otSweepSoon();
    roleFix();
  }
  /** 8.9.62 (owner: Lal Chand's role on the server was "staff" – not a real role, so overtime was refused, and People showed him as
   *  "Driver / Staff" so picking it again changed nothing): EZ Management's app sets any unknown role back to "driver" (= Staff) by itself. */
  var roleFixed = {};
  function badRole(u) { return !!u && !!u.uid && u.role !== undefined && ["driver", "supervisor", "manager", "admin"].indexOf(u.role) < 0; }
  function roleFix() {
    if (LOCAL || !st.user || !canPeople() || !S.setUser) return;
    (st.users || []).forEach(function (u) {
      if (!badRole(u) || roleFixed[u.uid]) return;
      roleFixed[u.uid] = 1;
      S.setUser(u.uid, { role: "driver" }).catch(function () { roleFixed[u.uid] = 0; });
    });
  }
  function staffOnly(list) { return (list || []).filter(function (u) { return !isMgmt(u); }); }
  /** A management person's number is shown only to EZ Management and to themselves. */
  function showPhoneOf(u) { return !isMgmt(u) || canPeople() || (u && st.user && u.uid === st.user.uid); }
  /** 7.16.23 EZ Management turns off / deletes staff accounts (never their own, never EZ Management's). */
  function canDel(u) { return !LOCAL && canPeople() && !!u && !!u.uid && u.uid !== (st.user || {}).uid && !isOwnerUid(u.uid); }
  function canPeople() { return isAdmin() && (!st.owner || isOwnerUid((st.user || {}).uid)); }
  /** 8.6.2: EZ Management and the second EZ Management accounts (owner/main.co) – the same powers; only the main EZ Management account adds / removes second EZ Management accounts. */
  function isOwnerUid(uid) { return !!uid && !!st.owner && !st.owner.hidden && (st.owner.uid === uid || (st.owner.co || []).indexOf(uid) >= 0); }
  function isMainOwner() { return !!st.owner && !st.owner.hidden && st.owner.uid === (st.user || {}).uid; }
  function ownerUids() { return st.owner && !st.owner.hidden && st.owner.uid ? [st.owner.uid].concat(st.owner.co || []) : []; }
  function hasFuel(u) { return LOCAL || !u || u.fuel !== false; }
  /** Warehouse IN/OUT: supervisors and above, and people the admin ticked on the People page. */
  function hasWh(u) { u = u || st.user; return !LOCAL && !!u && u.active !== false && (["supervisor", "manager", "admin"].indexOf(u.role) >= 0 || u.wh === true); }
  /** Extra sections in their own files (warehouse.js ...) register here: { pages, nav, subscribe, holdRefresh }. */
  function mods() { return window.EZModules || []; }
  /** Live location while on duty (Android app), switched on per person by the admin. */
  // 8.5 (owner): everyone who clocks in shares their location while on duty (management never clocks in)
  function hasTrack(u) { return clocks(u); }
  function canTrackHere() { return !!(window.EZAndroid && window.EZAndroid.startTracking); }
  function isOffice() { return ["supervisor", "manager", "admin"].indexOf(role()) >= 0; }
  function canApprove() { return role() === "manager" || role() === "admin"; }
  /** New accounts: managers and admins may allow them (as staff); roles and other settings stay with EZ Management. */
  function canAllow() { return !LOCAL && canApprove(); }
  /** What the signed-in person may do with a claim (never on their own claim). */
  function claimActions(c) {
    var a = [];
    if (LOCAL || !isOffice() || c.ownerUid === st.user.uid) return a;
    if (c.status === "submitted") a.push("verify");
    if ((c.status === "submitted" || c.status === "verified") && canApprove()) a.push("approve");
    if (c.status === "submitted" || (c.status === "verified" && canApprove())) a.push("return");
    if ((c.status === "submitted" || c.status === "verified") && canApprove()) a.push("reject");
    if (c.status === "approved" && canApprove()) a.push("pay");
    if (c.status === "paid" && canApprove()) a.push("reopen");
    return a;
  }
  function myHref(page) { return isOffice() ? "#/my-" + page : "#/" + page; }
  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
  function isStaff() { return isOffice(); }
  function go(hash) {
    if (location.hash === hash) route();
    else location.hash = hash;
  }
  function toast(msg, ms) {
    var t = document.createElement("div");
    t.className = "toast";
    t.setAttribute("role", "status");
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, ms || 2600);
  }
  function findClaim(id) {
    return st.mine.concat(st.all).filter(function (c) { return c.id === id; })[0] || null;
  }

  var ICON = {
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="11" r="2"/><path d="M5.5 16c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4M14 10h4M14 13h4"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    cube: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.8l8 4.4v9.6l-8 4.4-8-4.4V7.2z"/><path d="M4 7.2l8 4.4 8-4.4M12 11.6v9.6"/><path d="M7.5 3.9L15.5 8.3" stroke-dasharray="1.6 1.8"/></svg>',
    qr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h2.5v2.5"/><path d="M21 14v2.5"/><path d="M14 21h2.5"/><path d="M19 19h2v2"/><rect x="5.6" y="5.6" width="1.8" height="1.8" fill="currentColor" stroke="none"/><rect x="16.6" y="5.6" width="1.8" height="1.8" fill="currentColor" stroke="none"/><rect x="5.6" y="16.6" width="1.8" height="1.8" fill="currentColor" stroke="none"/></svg>',
    scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="4" height="4"/><rect x="13" y="13" width="4" height="4"/><path d="M13 7h4v2"/><path d="M7 15v2h2"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    car: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17h14v-5l-2-5H7l-2 5z"/><path d="M5 12h14"/><circle cx="7.5" cy="17.5" r="1.5"/><circle cx="16.5" cy="17.5" r="1.5"/></svg>',
    receipt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    office: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.6.8 2.6 2.6 3 5.2"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
    fuel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M3 21h13M15 10h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V9l-3-3M7 7h5v4H7z"/></svg>',
    camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/></svg>',
    pdf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
    whatsapp: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    money: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5v5M18 9.5v5"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>'
  };

  // ------------------------------------------------------------------ files: download / share

  function blobToBase64(blob) {
    return new Promise(function (res) {
      var r = new FileReader();
      r.onload = function () { res(String(r.result).split(",")[1]); };
      r.readAsDataURL(blob);
    });
  }

  function saveFile(blob, filename) {
    // Inside a Claude artifact, files are saved through the viewer.
    if (window.claude && window.claude.use) {
      return window.claude.use("downloads").then(function (d) {
        if (!d) return anchorSave(blob, filename);
        return d.save({ filename: filename, data: blob }).then(function () {
          toast("Saved " + filename);
        }).catch(function (e) {
          toast(e && e.code === "declined" ? "Download cancelled" : "Couldn't save the file here. Open the app in a browser to download.");
        });
      });
    }
    return anchorSave(blob, filename);
  }

  /** iPhone / iPad: a Home Screen app has no back button, so files go through the share sheet ("Save to Files"). */
  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  function anchorSave(blob, filename) {
    if (isIOS() && !window.EZAndroid) {
      var f;
      try { f = new File([blob], filename, { type: blob.type }); } catch (e) { f = null; }
      if (f && navigator.canShare && navigator.canShare({ files: [f] })) {
        return navigator.share({ files: [f], title: filename }).catch(function () {});
      }
    }
    if (window.EZAndroid && window.EZAndroid.saveFile) {
      return blobToBase64(blob).then(function (b64) {
        var ok = window.EZAndroid.saveFile(b64, filename, blob.type || "application/octet-stream");
        toast(ok ? "Saved to Downloads: " + filename : "Couldn't save the file.");
      });
    }
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
    toast("Downloading " + filename);
    return Promise.resolve();
  }

  function shareFile(blob, filename, title) {
    if (window.EZAndroid && window.EZAndroid.shareFile) {
      return blobToBase64(blob).then(function (b64) {
        if (window.EZAndroid.shareWhatsApp) window.EZAndroid.shareWhatsApp(b64, filename, blob.type);
        else window.EZAndroid.shareFile(b64, filename, blob.type);
      });
    }
    var file;
    try { file = new File([blob], filename, { type: blob.type }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      return navigator.share({ files: [file], title: title }).catch(function () {});
    }
    return saveFile(blob, filename);
  }

  /**
   * Full-screen photo viewer (announcement photos, staff photos): pinch or double-tap to zoom, drag to move, − / + / Fit,
   * Save / Share. The phone's Back button closes it (one history entry while open; listeners only while it is open).
   */
  function photoViewer(src, title) {
    if (!src) return;
    var old = document.querySelector(".pv");
    if (old) old.remove();
    var box = document.createElement("div");
    box.className = "pv";
    box.innerHTML = '<div class="pv-top"><b class="pv-t">' + esc(title || "") + '</b><button class="pv-b" data-pv="save" aria-label="Save">⬇</button>' +
      (canShare() ? '<button class="pv-b" data-pv="share" aria-label="Share">↗</button>' : "") + '<button class="pv-b pv-x" data-pv="close" aria-label="Close">✕</button></div>' +
      '<div class="pv-s"><img alt="" draggable="false"></div>' +
      '<div class="pv-bot"><button class="pv-b" data-pv="out">−</button><button class="pv-b pv-fit" data-pv="fit">Fit</button><button class="pv-b" data-pv="in">+</button></div>' +
      '<div class="pv-hint">Pinch or double-tap to zoom · drag to move</div>';
    document.body.appendChild(box);
    var sc = box.querySelector(".pv-s"), img = box.querySelector("img"), z = 1, nat = { w: 1, h: 1 }, pushed = false;
    function fitW() { var r = sc.clientWidth / nat.w, h = sc.clientHeight / nat.h; return nat.w * Math.min(r, h); }
    function setZ(nz, cx, cy) {
      nz = Math.max(1, Math.min(8, nz));
      var w0 = img.offsetWidth || 1;
      if (cx == null) { cx = sc.clientWidth / 2; cy = sc.clientHeight / 2; }
      var fx = (sc.scrollLeft + cx - img.offsetLeft) / w0, fy = (sc.scrollTop + cy - img.offsetTop) / (img.offsetHeight || 1);
      z = nz;
      img.style.width = Math.round(fitW() * z) + "px";
      box.classList.toggle("zoomed", z > 1.01);
      sc.scrollLeft = img.offsetLeft + fx * img.offsetWidth - cx;
      sc.scrollTop = img.offsetTop + fy * img.offsetHeight - cy;
    }
    img.onload = function () { nat = { w: img.naturalWidth || 1, h: img.naturalHeight || 1 }; setZ(1); };
    img.src = src;
    function onPop() { close(true); }
    function onResize() { setZ(z); }
    function close(fromBack) {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("resize", onResize);
      box.remove();
      if (pushed && !fromBack) { pushed = false; try { history.back(); } catch (e) {} }
    }
    try { history.pushState({ pv: 1 }, "", location.href); pushed = true; window.addEventListener("popstate", onPop); } catch (e) {}
    window.addEventListener("resize", onResize);
    // pinch and double tap: listeners on the viewer only
    var pinch = null, lastTap = 0;
    function mid(t) { var r = sc.getBoundingClientRect(); return { x: (t[0].clientX + t[1].clientX) / 2 - r.left, y: (t[0].clientY + t[1].clientY) / 2 - r.top }; }
    function dist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }
    sc.addEventListener("touchstart", function (e) {
      if (e.touches.length === 2) { pinch = { d: dist(e.touches), z: z }; e.preventDefault(); return; }
      if (e.touches.length === 1) {
        var n = Date.now(), r = sc.getBoundingClientRect(), t = e.touches[0];
        if (n - lastTap < 300) { e.preventDefault(); setZ(z > 1.01 ? 1 : 2.5, t.clientX - r.left, t.clientY - r.top); lastTap = 0; } else lastTap = n;
      }
    }, { passive: false });
    sc.addEventListener("touchmove", function (e) {
      if (pinch && e.touches.length === 2) { e.preventDefault(); var m = mid(e.touches); setZ(pinch.z * dist(e.touches) / pinch.d, m.x, m.y); }
    }, { passive: false });
    sc.addEventListener("touchend", function (e) { if (e.touches.length < 2) pinch = null; });
    sc.addEventListener("dblclick", function (e) { var r = sc.getBoundingClientRect(); setZ(z > 1.01 ? 1 : 2.5, e.clientX - r.left, e.clientY - r.top); });
    sc.addEventListener("wheel", function (e) { if (!e.ctrlKey && Math.abs(e.deltaY) < 40 && z === 1) return; e.preventDefault(); var r = sc.getBoundingClientRect(); setZ(z * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    // mouse drag on PC
    var drag = null;
    sc.addEventListener("mousedown", function (e) { drag = { x: e.clientX, y: e.clientY, l: sc.scrollLeft, t: sc.scrollTop }; e.preventDefault(); });
    sc.addEventListener("mousemove", function (e) { if (drag) { sc.scrollLeft = drag.l - (e.clientX - drag.x); sc.scrollTop = drag.t - (e.clientY - drag.y); } });
    sc.addEventListener("mouseup", function () { drag = null; });
    sc.addEventListener("mouseleave", function () { drag = null; });
    box.addEventListener("click", function (e) {
      var b = e.target.closest("[data-pv]");
      if (!b) return;
      var k = b.getAttribute("data-pv"), name = (String(title || "photo").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 40) || "photo") + ".jpg";
      if (k === "close") close();
      else if (k === "in") setZ(z * 1.5);
      else if (k === "out") setZ(z / 1.5);
      else if (k === "fit") setZ(1);
      else if (k === "save" || k === "share") {
        fetch(src).then(function (r) { return r.blob(); }).then(function (bl) { return k === "save" ? saveFile(bl, name) : shareFile(bl, name, title || ""); })
          .catch(function () { toast("Couldn't open the photo file."); });
      }
    });
  }

  function canShare() {
    if (window.EZAndroid && window.EZAndroid.shareFile) return true;
    if (window.claude) return false; // sharing is blocked inside an artifact
    try {
      return !!(navigator.canShare && navigator.canShare({ files: [new File(["x"], "x.pdf", { type: "application/pdf" })] }));
    } catch (e) {
      return false;
    }
  }

  function getPhoto(claimId, photoId) {
    if (!photoId) return Promise.resolve(null);
    if (st.photoCache[photoId]) return Promise.resolve(st.photoCache[photoId]);
    return S.getPhoto(claimId, photoId).then(function (d) {
      if (d) st.photoCache[photoId] = d;
      return d;
    });
  }

  function makePdf(claim) {
    try { stampSync(); } catch (x) {}
    toast("Preparing PDF…");
    return Promise.all((claim.receipts || []).map(function (r) { return getPhoto(claim.id, r.photoId); }))
      .then(function (photos) {
        var withMileage = JSON.parse(JSON.stringify(claim));
        withMileage.mileage = claimMileage(claim);
        withMileage.vehGroups = claimVeh(claim);
        var doc = P.build(withMileage, photos, C, S.STATUS);
        return doc.output("blob");
      });
  }

  function pdfName(c) {
    return (c.claimNo || "Fuel-claim") + " " + (c.driverName || "").replace(/[^\w\- ]+/g, "").trim() + ".pdf";
  }

  // ------------------------------------------------------------------ photos & signature

  /** Photo file → JPEG data URL, at most `max` px on its longest side and about `limit` characters. */
  /** 8.9.203 opens a file kept as a data URL: a photo on the screen, anything else is saved / opened by the phone */
  function openData(data, name) {
    if (/^data:image\//.test(data)) return photoViewer(data, name);
    var bin = atob(data.split(",")[1]), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return saveFile(new Blob([u], { type: data.slice(5, data.indexOf(";")) }), name);
  }
  function compressImage(file, max, limit, q0) {
    max = max || 1400;
    limit = limit || 850000;
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight;
        var s = Math.min(1, max / Math.max(w, h));
        var cv = document.createElement("canvas");
        cv.width = Math.round(w * s);
        cv.height = Math.round(h * s);
        var g = cv.getContext("2d");
        g.fillStyle = "#fff";
        g.fillRect(0, 0, cv.width, cv.height);
        g.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        var q = q0 || 0.72, out = cv.toDataURL("image/jpeg", q);
        while (out.length > limit && q > 0.3) {
          q -= 0.12;
          out = cv.toDataURL("image/jpeg", q);
        }
        res(out);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        rej(new Error("That file isn't a photo the app can read. Try a JPG or PNG."));
      };
      img.src = url;
    });
  }

  // ------------------------------------------------------------------ stamp (9.0: owner's stamp beside every signature they make)
  var stampC = {};
  function imgOf(url) {
    if (!url) return null;
    var c = stampC[url];
    if (!c) { c = stampC[url] = { ok: false, img: new Image() }; c.img.onload = function () { c.ok = true; }; c.img.src = url; }
    return c.ok ? c.img : null;
  }
  /** Loads the signed-in person's stamp (and saved signature) so signing can add it at once. */
  function stampReady() { var u = st.user; if (!u || !u.stamp) return null; if (u.signature) imgOf(u.signature); return imgOf(u.stamp); }
  function composeStamp(src, sw, sh) {
    var stp = stampReady();
    if (!stp || !sw || !sh) return "";
    var tH = Math.min(220, Math.max(130, Math.round(sh * 1.5))), tW = Math.round(stp.naturalWidth * tH / stp.naturalHeight);
    if (tW > 320) { tH = Math.round(tH * 320 / tW); tW = 320; }
    var sx = Math.round(sw * 0.55), W = Math.max(sw, sx + tW), H = Math.max(sh, tH);
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var g = cv.getContext("2d");
    g.globalAlpha = 0.9; g.drawImage(stp, sx, Math.round((H - tH) / 2), tW, tH);
    g.globalAlpha = 1; g.drawImage(src, 0, Math.round((H - sh) / 2), sw, sh);
    return cv.toDataURL("image/png");
  }
  /** A saved signature with my stamp next to it (when I have one); otherwise the signature as it is. */
  function withStamp(url) {
    return url; // 9.0: the company stamp is drawn by the PDFs on the signature section
    /* eslint-disable no-unreachable */
    if (!url || !st.user || !st.user.stamp) return url;
    var img = imgOf(url);
    if (!img || !stampReady()) return url;
    return composeStamp(img, img.naturalWidth, img.naturalHeight) || url;
  }
  /** Same, waiting for the pictures to load (for a signature just drawn). */
  function stampP(url) {
    return Promise.resolve(url); // 9.0: see withStamp
    /* eslint-disable no-unreachable */
    if (!url || !st.user || !st.user.stamp) return Promise.resolve(url);
    function ld(u) { return new Promise(function (res) { var i = imgOf(u); if (i) return res(i); var c = stampC[u]; c.img.addEventListener("load", function () { res(c.img); }); c.img.addEventListener("error", function () { res(null); }); }); }
    return Promise.all([ld(url), ld(st.user.stamp)]).then(function (r) { return r[0] && r[1] ? composeStamp(r[0], r[0].naturalWidth, r[0].naturalHeight) || url : url; });
  }
  /** Photo of a stamp → PNG with the paper made see-through, trimmed, at most 420 px. */
  function stampFromFile(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error("That file isn't a photo the app can read. Try a JPG or PNG.")); };
      img.onload = function () {
        URL.revokeObjectURL(url);
        var s = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.round(img.naturalWidth * s), h = Math.round(img.naturalHeight * s);
        var cv = document.createElement("canvas"); cv.width = w; cv.height = h;
        var g = cv.getContext("2d"); g.drawImage(img, 0, 0, w, h);
        var id = g.getImageData(0, 0, w, h), d = id.data, minX = w, minY = h, maxX = -1, maxY = -1;
        for (var i = 0; i < d.length; i += 4) {
          var r = d[i], gg = d[i + 1], b = d[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), lum = 0.3 * r + 0.59 * gg + 0.11 * b;
          // paper (light, grey-ish) → see-through; ink keeps its colour, faded edges stay soft
          var a = mx - mn > 60 ? Math.min(255, (255 - lum) * 2.2 + (mx - mn)) : Math.max(0, Math.min(255, (205 - lum) * 3));
          if (a < 24) a = 0;
          d[i + 3] = a;
          if (a) { var p = i / 4, x = p % w, y = (p - x) / w; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
        }
        if (maxX < 0) { rej(new Error("No stamp found in the photo – take it on white paper, close up.")); return; }
        g.putImageData(id, 0, 0);
        var tw = maxX - minX + 1, th = maxY - minY + 1, k = Math.min(1, 420 / Math.max(tw, th));
        var out = document.createElement("canvas"); out.width = Math.max(1, Math.round(tw * k)); out.height = Math.max(1, Math.round(th * k));
        out.getContext("2d").drawImage(cv, minX, minY, tw, th, 0, 0, out.width, out.height);
        res(out.toDataURL("image/png"));
      };
      img.src = url;
    });
  }
  function stampSheet() {
    var u = st.user, data = u.stamp || "";
    sheet('<h2>Company stamp</h2><p class="sub" style="margin-top:-6px">Stamp it on white paper and take a close photo. The app removes the paper and puts the stamp on the signature section of every report and PDF – claims, goods notes, damage reports, expenses, leave, invoices, proposals, maintenance and the other reports.</p><div class="stack">' +
      '<div class="stp-prev" id="stp-prev"></div>' +
      '<div class="btn-row"><label class="btn">📷 Take photo<input type="file" accept="image/*" capture="environment" hidden data-stp></label><label class="btn">🖼️ Choose<input type="file" accept="image/*" hidden data-stp></label></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button>' + (u.stamp ? '<button class="btn danger" id="stp-del">Remove stamp</button>' : "") + '<button class="btn primary" id="stp-save">Save stamp</button></div></div>', function (el, close) {
      function show() {
        var sg = u.signature ? '<img alt="" src="' + esc(u.signature) + '" style="height:46px">' : '<span class="sub" style="margin:0">Your signature</span>';
        el.querySelector("#stp-prev").innerHTML = data ? '<div class="stp-demo">' + sg + '<img alt="Stamp" src="' + esc(data) + '" class="stp-img"></div><div class="hint">This is how it looks on the signature section.</div>' : '<div class="sub" style="margin:0">No stamp yet.</div>';
      }
      show();
      Array.prototype.forEach.call(el.querySelectorAll("[data-stp]"), function (inp) {
        inp.onchange = function () {
          var f = inp.files && inp.files[0]; inp.value = "";
          if (!f) return;
          stampFromFile(f).then(function (x) { data = x; show(); }, function (e) { toast(e.message); });
        };
      });
      var del = el.querySelector("#stp-del");
      function pub(x) { return S.db().collection("settings").doc("stamp").set({ data: x, at: Date.now(), by: u.name || "", byUid: u.uid }); }
      if (del) del.onclick = function () { Promise.all([S.updateProfile({ stamp: "" }), pub("")]).then(function () { close(); toast("Stamp removed"); route(); }, function (e) { toast(e.message || "Couldn't remove"); }); };
      el.querySelector("#stp-save").onclick = function () {
        if (!data) { toast("Take a photo of the stamp first."); return; }
        Promise.all([S.updateProfile({ stamp: data }), pub(data)]).then(function () { window.EZStamp = data; close(); toast("Stamp saved – it goes on every report's signature section"); route(); }, function (e) { toast(e.message || "Couldn't save"); });
      };
    });
  }

  function signaturePad(host, mine) {
    var cv = host.querySelector("canvas");
    var g = cv.getContext("2d");
    var drawn = false, last = null;
    function size() {
      var r = cv.getBoundingClientRect(), k = window.devicePixelRatio || 1;
      cv.width = Math.round(r.width * k);
      cv.height = Math.round(r.height * k);
      g.setTransform(k, 0, 0, k, 0, 0);
      g.lineWidth = 2.4;
      g.lineCap = "round";
      g.lineJoin = "round";
      g.strokeStyle = "#0b1a3a";
    }
    size();
    function pt(e) {
      var r = cv.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    cv.addEventListener("pointerdown", function (e) {
      cv.setPointerCapture(e.pointerId);
      last = pt(e);
      g.beginPath();
      g.arc(last.x, last.y, 1.1, 0, 7);
      g.fillStyle = "#0b1a3a";
      g.fill();
      drawn = true;
      host.querySelector(".ph").hidden = true;
    });
    cv.addEventListener("pointermove", function (e) {
      if (!last) return;
      var p = pt(e);
      g.beginPath();
      g.moveTo(last.x, last.y);
      g.lineTo(p.x, p.y);
      g.stroke();
      last = p;
    });
    function up() { last = null; }
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
    return {
      clear: function () {
        g.clearRect(0, 0, cv.width, cv.height);
        drawn = false;
        host.querySelector(".ph").hidden = false;
      },
      isEmpty: function () { return !drawn; },
      toDataURL: function () {
        // trim to the drawn area and scale to a small PNG
        var data = g.getImageData(0, 0, cv.width, cv.height).data, minX = cv.width, minY = cv.height, maxX = 0, maxY = 0;
        for (var y = 0; y < cv.height; y += 2) {
          for (var x = 0; x < cv.width; x += 2) {
            if (data[(y * cv.width + x) * 4 + 3] > 0) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX <= minX) return "";
        var pad = 8, w = maxX - minX + pad * 2, h = maxY - minY + pad * 2;
        var s = Math.min(1, 420 / w);
        var out = document.createElement("canvas");
        out.width = Math.round(w * s);
        out.height = Math.round(h * s);
        out.getContext("2d").drawImage(cv, minX - pad, minY - pad, w, h, 0, 0, out.width, out.height);
        return out.toDataURL("image/png");
      }
    };
  }

  // ------------------------------------------------------------------ sheet (dialog)

  function sheet(html, onReady) {
    var scrim = document.createElement("div");
    scrim.className = "scrim";
    scrim.innerHTML = '<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>' + html + "</div>";
    document.body.appendChild(scrim);
    function close() {
      scrim.remove();
      refresh(); // updates that arrived while the dialog was open
    }
    scrim.addEventListener("click", function (e) {
      if (e.target === scrim || e.target.closest("[data-close]")) close();
    });
    if (onReady) onReady(scrim.querySelector(".sheet"), close);
    try { searchSelects(scrim); } catch (x) {}
    var f = scrim.querySelector("input:not([type=checkbox]):not([type=file]), textarea");
    if (f && !("ontouchstart" in window)) f.focus();
    return close;
  }

  // ------------------------------------------------------------------ shell

  /** 7.5 phone tab bar: a gradient pill that slides from the last open tab to the new one (hidden on PC by CSS). */
  var pillAt = null;
  function movePill() {
    var on = $nav.querySelector("a.on"), pill = document.createElement("i");
    pill.className = "nav-pill";
    $nav.insertBefore(pill, $nav.firstChild);
    if (!on) { pill.style.opacity = "0"; return; }
    function place() {
      var r = on.getBoundingClientRect(), n = $nav.getBoundingClientRect();
      return { x: r.left - n.left - $nav.clientLeft, w: r.width };
    }
    function set(p) { pill.style.transform = "translateX(" + p.x + "px)"; pill.style.width = p.w + "px"; }
    var to = place();
    if (pillAt && (Math.abs(pillAt.x - to.x) > 1 || Math.abs(pillAt.w - to.w) > 1)) {
      pill.style.transition = "none"; set(pillAt); pill.getBoundingClientRect();
      pill.style.transition = "";
      requestAnimationFrame(function () { set(place()); pillAt = place(); });
    } else set(to);
    pillAt = to;
    // the open tab grows a little (CSS transition): follow it once it has settled
    setTimeout(function () { if (pill.isConnected) { pillAt = place(); set(pillAt); } }, 330);
  }
  window.addEventListener("resize", function () { if ($nav && !$nav.hidden) { pillAt = null; var p = $nav.querySelector(".nav-pill"), on = $nav.querySelector("a.on"); if (p && on) { var r = on.getBoundingClientRect(), n = $nav.getBoundingClientRect(); p.style.transform = "translateX(" + (r.left - n.left - $nav.clientLeft) + "px)"; p.style.width = r.width + "px"; } } });

  function renderNav() {
    if (!st.user) {
      $nav.hidden = true;
      return;
    }
    $nav.hidden = false;
    var r = (location.hash || "#/home").split("/")[1] || "home";
    var items;
    if (isOffice()) {
      items = [["home", "Dashboard", NAVI.dash], ["time", "Time", NAVI.time], ["claims", "Fuel", NAVI.fuel]];
      if (hasWh()) items.push(["wh", "Warehouse", NAVI.wh]);
      items.push(["cbm", "Calculator", NAVI.calc]);
      if (isAdmin()) items.push(["users", "People", NAVI.people]);
      items.push(["more", "More", NAVI.more]);
    } else if (LOCAL) {
      items = [["home", "Home", NAVI.home], ["bills", "Bills", NAVI.bills], ["add", "Add bill", '<span class="plus">' + ICON.plus + "</span>"],
        ["claims", "Claims", NAVI.list], ["reports", "Monthly", NAVI.chart]];
    } else if (!hasFuel(st.user)) {
      items = [["home", "Home", NAVI.home], ["time", "My time", NAVI.time]];
      if (hasWh()) items.push(["wh", "Warehouse", NAVI.wh]);
      items.push(["cbm", "Calculator", NAVI.calc]);
      items.push(["more", "More", NAVI.more]);
    } else if (true) {
      items = [["home", "Home", NAVI.home], ["time", "My time", NAVI.time], ["add", "Add bill", '<span class="plus">' + ICON.plus + "</span>"],
        ["bills", "Bills", NAVI.bills], ["claims", "Claims", NAVI.list]];
      if (hasWh()) items.push(["wh", "Warehouse", NAVI.wh]);
      else items.push(["cbm", "Calculator", NAVI.calc]);
      items.push(["more", "More", NAVI.more]);
    } else {
      items = [["home", "Home", NAVI.home], ["claims", "My claims", NAVI.list], ["new", "New claim", '<span class="plus">' + ICON.plus + "</span>"]];
      if (isStaff()) items.push(["office", "Office", NAVI.chart]);
      if (st.user.role === "admin") items.push(["users", "Staff", NAVI.people]);
      items.push(["profile", "Profile", NAVI.user]);
    }
    $nav.classList.toggle("many", items.length > 6);
    $nav.innerHTML = items.map(function (it) {
      var on = r === it[0] || (it[0] === "claims" && r === "claim") || (it[0] === "office" && r === "review");
      if (it[0] === "claims" && r === "make-claim" && !isOffice()) on = true;
      if (it[0] === "mine" && ["bills", "make-claim", "my-claims", "my-reports", "my-time"].indexOf(r) >= 0) on = true;
      if (it[0] === "claims" && isOffice() && ["all-bills", "reports", "review", "claim", "gen"].indexOf(r) >= 0) on = true;
      if (it[0] === "more" && r === "gen" && !isOffice()) on = true;
      if (it[0] === "users" && r === "settings") on = true;
      if (it[0] === "more" && (["mine", "profile", "my-time", "my-claims", "my-reports"].indexOf(r) >= 0 || mods().some(function (md) { return md.under === "more" && md.pages && md.pages[r]; }))) on = true;
      return '<a href="#/' + it[0] + '" class="' + (on ? "on " : "") + (it[0] === "new" || it[0] === "add" ? "new" : "") + '"><i class="ni">' + it[2] + "</i><span>" + it[1] + "</span></a>";
    }).join("");
    movePill();
  }


  // 7.16.17 iPhone-style tab bar icons (SF Symbols look): thin outline when not selected, solid when selected (.o / .f groups);
  // "K" = knock-out colour cut into a solid icon (white on the light bar, see --nav-knock)
  var K = 'style="stroke:var(--nav-knock)"', KF = 'style="fill:var(--nav-knock)"';
  function ti(o, f) { return '<svg class="ti" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g class="o">' + o + '</g><g class="f">' + f + "</g></svg>"; }
  var NAVI = {
    dash: ti('<rect x="3.2" y="3.2" width="17.6" height="17.6" rx="5"/><path d="M8 16.2v-3.4M12 16.2V7.8M16 16.2v-5.6"/>',
      '<rect x="3.2" y="3.2" width="17.6" height="17.6" rx="5" fill="currentColor"/><path d="M8 16.2v-3.4M12 16.2V7.8M16 16.2v-5.6" stroke-width="2.2" ' + K + '/>'),
    home: ti('<path d="M3.5 10.6 12 3.8l8.5 6.8V19a2 2 0 0 1-2 2h-3.3v-5.6a1.2 1.2 0 0 0-1.2-1.2h-4a1.2 1.2 0 0 0-1.2 1.2V21H5.5a2 2 0 0 1-2-2z"/>',
      '<path d="M3.5 10.6 12 3.8l8.5 6.8V19a2 2 0 0 1-2 2h-3.3v-5.6a1.2 1.2 0 0 0-1.2-1.2h-4a1.2 1.2 0 0 0-1.2 1.2V21H5.5a2 2 0 0 1-2-2z" fill="currentColor"/>'),
    time: ti('<circle cx="12" cy="12" r="8.8"/><path d="M12 7.2V12l3.2 2.1"/>',
      '<circle cx="12" cy="12" r="9.2" fill="currentColor"/><path d="M12 7.2V12l3.2 2.1" stroke-width="2.1" ' + K + '/>'),
    fuel: ti('<path d="M5 21V5.5A2.5 2.5 0 0 1 7.5 3h5A2.5 2.5 0 0 1 15 5.5V21M3.5 21h13"/><rect x="7.6" y="5.8" width="4.8" height="4" rx="1"/><path d="M15 9.5h1.6a1.6 1.6 0 0 1 1.6 1.6v5.2a1.4 1.4 0 0 0 2.8 0V8.6L18.4 6"/>',
      '<path d="M5 21V5.5A2.5 2.5 0 0 1 7.5 3h5A2.5 2.5 0 0 1 15 5.5V21z" fill="currentColor"/><path d="M3.5 21h13M15 9.5h1.6a1.6 1.6 0 0 1 1.6 1.6v5.2a1.4 1.4 0 0 0 2.8 0V8.6L18.4 6"/><rect x="7.6" y="5.8" width="4.8" height="4" rx="1" stroke="none" ' + KF + '/>'),
    wh: ti('<path d="M2.8 9.6 12 4l9.2 5.6V19.5a1.5 1.5 0 0 1-1.5 1.5H4.3a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M7.2 21v-7.4h9.6V21M7.2 16.2h9.6M7.2 18.7h9.6"/>',
      '<path d="M2.8 9.6 12 4l9.2 5.6V19.5a1.5 1.5 0 0 1-1.5 1.5H4.3a1.5 1.5 0 0 1-1.5-1.5z" fill="currentColor"/><path d="M7.2 21v-7.4h9.6V21M7.2 16.2h9.6M7.2 18.7h9.6" stroke-width="1.6" ' + K + '/>'),
    calc: ti('<rect x="4.8" y="2.6" width="14.4" height="18.8" rx="3.6"/><rect x="7.8" y="5.6" width="8.4" height="3.6" rx="1"/><g fill="currentColor" stroke="none"><circle cx="8.9" cy="12.9" r="1.05"/><circle cx="12" cy="12.9" r="1.05"/><circle cx="15.1" cy="12.9" r="1.05"/><circle cx="8.9" cy="16.6" r="1.05"/><circle cx="12" cy="16.6" r="1.05"/><circle cx="15.1" cy="16.6" r="1.05"/></g>',
      '<rect x="4.8" y="2.6" width="14.4" height="18.8" rx="3.6" fill="currentColor"/><g stroke="none" ' + KF + '><rect x="7.8" y="5.6" width="8.4" height="3.6" rx="1"/><circle cx="8.9" cy="12.9" r="1.15"/><circle cx="12" cy="12.9" r="1.15"/><circle cx="15.1" cy="12.9" r="1.15"/><circle cx="8.9" cy="16.6" r="1.15"/><circle cx="12" cy="16.6" r="1.15"/><circle cx="15.1" cy="16.6" r="1.15"/></g>'),
    people: ti('<circle cx="9.2" cy="8.2" r="3.4"/><path d="M3 19.6c.5-3.4 3-5.4 6.2-5.4s5.7 2 6.2 5.4z"/><path d="M15.6 5.2a3 3 0 0 1 0 6M17.4 14.6c2 .6 3.3 2.3 3.6 5"/>',
      '<circle cx="9.2" cy="8.2" r="3.6" fill="currentColor"/><path d="M3 19.6c.5-3.4 3-5.4 6.2-5.4s5.7 2 6.2 5.4z" fill="currentColor"/><circle cx="16.6" cy="8.4" r="2.8" fill="currentColor" stroke="none"/><path d="M16.9 13.8c2.4.4 3.9 2.4 4.1 5.8h-4.2c-.1-2.4-.9-4.3-2.4-5.6.7-.2 1.6-.3 2.5-.2z" fill="currentColor" stroke="none"/>'),
    more: ti('<rect x="3.4" y="3.4" width="7.2" height="7.2" rx="2.2"/><rect x="13.4" y="3.4" width="7.2" height="7.2" rx="2.2"/><rect x="3.4" y="13.4" width="7.2" height="7.2" rx="2.2"/><circle cx="17" cy="17" r="3.7"/>',
      '<g fill="currentColor"><rect x="3.4" y="3.4" width="7.2" height="7.2" rx="2.2"/><rect x="13.4" y="3.4" width="7.2" height="7.2" rx="2.2"/><rect x="3.4" y="13.4" width="7.2" height="7.2" rx="2.2"/><circle cx="17" cy="17" r="3.7"/></g>'),
    list: ti('<path d="M7 3h7.5L19 7.5V19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14.5 3v4.5H19M8.5 12.5h7M8.5 16h5"/>',
      '<path d="M7 3h7.5L19 7.5V19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="currentColor"/><path d="M8.5 12.5h7M8.5 16h5" stroke-width="1.9" ' + K + '/>'),
    bills: ti('<path d="M6 3h12v18l-2.5-1.6L13 21l-2.5-1.6L8 21l-2-1.4z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>',
      '<path d="M6 3h12v18l-2.5-1.6L13 21l-2.5-1.6L8 21l-2-1.4z" fill="currentColor"/><path d="M9 8h6M9 11.5h6M9 15h3.5" stroke-width="1.9" ' + K + '/>'),
    chart: ti('<path d="M4 4v15.5A.5.5 0 0 0 4.5 20H20"/><path d="M7.5 15.5l3.8-4.3 3 2.6 4.7-5.8"/>',
      '<rect x="3" y="3" width="18" height="18" rx="5" fill="currentColor"/><path d="M7 16l3.6-4 3 2.6L17.5 9" stroke-width="2" ' + K + '/>'),
    user: ti('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="10" r="3.2"/><path d="M6.3 18.6c1.2-2.3 3.2-3.5 5.7-3.5s4.5 1.2 5.7 3.5"/>',
      '<circle cx="12" cy="12" r="9.2" fill="currentColor"/><circle cx="12" cy="10" r="3.3" stroke="none" ' + KF + '/><path d="M6.3 18.6c1.2-2.3 3.2-3.5 5.7-3.5s4.5 1.2 5.7 3.5c-1.6 1.5-3.6 2.3-5.7 2.3s-4.1-.8-5.7-2.3z" stroke="none" ' + KF + '/>')
  };

  function renderTop() {
    var top = document.getElementById("topbar");
    if (!st.user) {
      top.hidden = true;
      return;
    }
    top.hidden = false;
    top.innerHTML = '<img class="logo" src="img/logo.png" alt="' + esc(CO) + '">' +
      '<div class="title"><b>' + esc(APP) + '</b><span>' + esc(st.user.name) + (function (x) { return x ? " · " + esc(x) : ""; })(isOffice() || st.user.tl === true ? roleName(roleKey(st.user)) : st.user.vehicle || "") + "</span></div>" +
      (!LOCAL && st.user.active !== false && window.EZScan ? '<button type="button" class="bell scan-top" data-scan="go" aria-label="Scan a barcode or QR code">' + ICON.qr + "</button>" : "") +
      (!LOCAL && st.user.active !== false && window.EZBell ? (function (n) {
        return '<a class="bell" href="#/notif" aria-label="Notifications' + (n ? ", " + n + " new" : "") + '">' + ICON.bell + (n ? '<span class="bell-n">' + (n > 99 ? "99+" : n) + "</span>" : "") + "</a>";
      })(window.EZBell.count()) : "") +
      (fsOk() ? '<button type="button" class="bell fs-top" data-fs="1" aria-label="Full screen" title="Full screen (F11)">' + (document.fullscreenElement ? FS_OFF : FS_ON) + "</button>" : "") +
      avatar(st.user, "a", ' href="#/profile" aria-label="Your profile"');
    var fb = top.querySelector("[data-fs]");
    if (fb) fb.addEventListener("click", function () { fsToggle(); });
  }
  // 8.9.32 (owner: "web page full screen display, always keep"): PC only – ⛶ button in the top bar; the choice is remembered,
  // and since a browser only allows full screen after a click, the first click on the page brings it back.
  var FS_ON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  var FS_OFF = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
  function fsOk() { return !window.EZAndroid && document.fullscreenEnabled && window.matchMedia && matchMedia("(hover: hover) and (pointer: fine)").matches; }
  function fsToggle() {
    try {
      if (document.fullscreenElement) { localStorage.setItem("ezstaff-fs", "0"); document.exitFullscreen(); }
      else { localStorage.setItem("ezstaff-fs", "1"); document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(function () {}); }
    } catch (x) {}
  }
  document.addEventListener("fullscreenchange", function () { var b = document.querySelector("[data-fs]"); if (b) b.innerHTML = document.fullscreenElement ? FS_OFF : FS_ON; });
  (function () {
    var again = function () {
      try { if (fsOk() && !document.fullscreenElement && localStorage.getItem("ezstaff-fs") === "1") document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(function () {}); } catch (x) {}
    };
    document.addEventListener("click", function (ev) { if (!ev.target.closest || !ev.target.closest("[data-fs]")) again(); }, { once: true, capture: true });
  })();

  // ------------------------------------------------------------------ "More": sections that don't fit the bottom bar

  function viewMore() {
    var tiles = [];
    mods().forEach(function (md) { if (md.menu) (md.menu() || []).forEach(function (t) { tiles.push(t); }); });
    if (isOffice() && clocks(st.user)) tiles.push({ href: "#/mine", label: "My time & fuel", icon: ICON.user, note: "Your own attendance, bills and claims" });
    else if (isOffice() && hasFuel(st.user)) tiles.push({ href: "#/mine", label: "My fuel bills", icon: ICON.user, note: "Your own fuel bills and claims" });
    if (isAdmin()) tiles.push({ href: "#/settings", label: "Company settings", icon: ICON.office, note: "Warehouses, shifts, overtime, holidays" });
    if (!LOCAL) tiles.push({ href: "#/team", label: "Team contacts", icon: ICON.users, note: "Call or WhatsApp anyone in the team" });
    tiles.push({ href: "#/profile", label: "Profile", icon: ICON.user, note: "Your details, signature, language" });
    return "<h1>More</h1>" + '<div class="tiles">' + tiles.map(function (t) {
      return '<a class="tile" href="' + t.href + '">' + (t.badge ? '<span class="tile-badge">' + esc(t.badge) + "</span>" : "") + '<span class="tile-ic">' + t.icon + "</span><b>" + esc(t.label) + "</b>" +
        (t.note ? "<span>" + esc(t.note) + "</span>" : "") + "</a>";
    }).join("") + "</div>";
  }
  /** Alerts from the sections (vehicle service due, expenses to approve...) shown on the home screen. */
  /** 8.9.99 fuel claims: paid, waiting for the driver to confirm receiving the money */
  var RCV_FROM = new Date("2026-12-10T00:00:00+03:00").getTime(); // claims paid before this never asked for a signature
  function rcvWait(c) { return c && c.status === "paid" && !c.receivedAt && !LOCAL && (c.paidAt || 0) >= RCV_FROM; }
  function rcvBanner() {
    if (LOCAL || !st.user) return "";
    var w = (st.mine || []).filter(function (c) { return rcvWait(c) && c.ownerUid === st.user.uid; });
    return w.map(function (c) {
      return '<a class="banner warn" href="#/claim/' + esc(c.id) + '" style="display:block;margin-bottom:12px;text-decoration:none"><b>💵 Fuel claim ' + esc(c.claimNo || "") + " paid " + kd(paidAmt(c)) + " KD</b> – please confirm you received the money · <b>Confirm and sign →</b></a>";
    }).join("");
  }
  /** 8.9.100: the company stamp = settings/stamp; the main EZ Management account's app publishes his Profile stamp when it is missing there
   *  (a stamp saved before the rules were published never reached settings/stamp, so no PDF showed it). Run on every render. */
  function stampSync() {
    if (LOCAL || !st.user || !st.stampLoaded) return;
    var me = st.user, mainU = (st.users || []).filter(function (x) { return x.stamp && (x.mainOwner === true || (st.owner && st.owner.uid === x.uid)); })[0];
    var mine = (isMainOwner() || me.mainOwner === true) && me.stamp ? me.stamp : "";
    // fall-backs so the stamp still shows if settings/stamp is empty: the main EZ Management account's own stamp (his phone, or his users doc), then an EZ Management account's own
    window.EZStamp = st.stampPub || mine || (mainU && mainU.stamp) || (canPeople() && me.stamp ? me.stamp : "") || "";
    if (mine && st.stampPub !== mine && !st.stampPushing) {
      st.stampPushing = true;
      S.db().collection("settings").doc("stamp").set({ data: mine, at: Date.now(), by: st.user.name || "", byUid: st.user.uid })
        .catch(function () {}).then(function () { setTimeout(function () { st.stampPushing = false; }, 60000); });
    }
  }
  function banners() {
    stampSync();
    var h = rcvBanner() + profileBanner();
    var top = "", high = "";
    mods().forEach(function (md) { if (md.banners) { try { var b = md.banners() || ""; if (md.bannersFirst) top += b; else if (md.bannersHigh) high += b; else h += b; } catch (x) {} } });
    h = top + high + h; // the announcement slider comes first, then urgent cards (8.9.30: customer goods expiring)
    return h;
  }

  // ------------------------------------------------------------------ language

  function curLang() { return window.EZ_I18N ? EZ_I18N.lang : "en"; }
  /** English / العربية switch (the Arabic label is never translated). */
  function langPicker() {
    return '<div class="lang-pick" data-notr>' + [["en", "English"], ["ar", "العربية"]].map(function (l) {
      return '<button type="button" class="chip' + (curLang() === l[0] ? " on" : "") + '" data-act="lang" data-v="' + l[0] + '">' + l[1] + "</button>";
    }).join("") + "</div>";
  }
  function setLang(l, save) {
    if (!window.EZ_I18N) return;
    // keep what was typed on the sign-up form
    var keep = {};
    document.querySelectorAll("#auth-form input, #auth-form select").forEach(function (x) { if (x.name && x.type !== "password") keep[x.name] = x.value; });
    EZ_I18N.set(l);
    if (save && st.user && !LOCAL && st.user.lang !== l) S.updateProfile({ lang: l }).catch(function () {});
    route();
    Object.keys(keep).forEach(function (k) { var x = document.querySelector('#auth-form [name="' + k + '"]'); if (x) x.value = keep[k]; });
  }

  // ------------------------------------------------------------------ login

  function viewLogin() {
    var demo = S.mode === "demo";
    var h = '<div class="login"><div class="box"><div class="brand"><img src="img/logo.png" alt="' + esc(CO) + '">' +
      "<h1>" + (LOCAL ? "Fuel Expense Claims" : esc(APP)) + "</h1><p class=\"sub\" style=\"margin:4px 0 0\">" + (LOCAL ? "Submit fuel receipts, track approval and get reimbursed." : "Attendance, overtime and fuel claims for " + esc(CO) + " staff.") + "</p></div>";
    if (demo) {
      h += '<div class="banner warn" style="margin-bottom:14px">Demo mode: the app isn\'t connected to the company database yet. Pick a person to try it. Data stays on this device.</div><div class="stack">';
      S.demoUsers().forEach(function (u) {
        h += '<button class="person" data-act="demo-login" data-uid="' + esc(u.uid) + '"><span class="avatar">' + esc(initials(u.name)) + '</span><span class="grow"><b>' + esc(u.name) + "</b><span>" + esc(S.ROLE_LABELS[u.role]) + (u.role === "driver" ? " · " + esc(u.vehicle) : "") + "</span></span></button>";
      });
      h += "</div></div></div>";
      return h;
    }
    var t = st.loginTab;
    h += langPicker() + '<div class="card"><div class="tabs"><button data-act="login-tab" data-tab="in" class="' + (t === "in" ? "on" : "") + '">Sign in</button><button data-act="login-tab" data-tab="up" class="' + (t === "up" ? "on" : "") + '">Create account</button></div>';
    h += '<form id="auth-form" class="stack" novalidate>';
    if (t === "up") {
      var mg = !!st.signupMgmt;
      h += (LOCAL ? "" : mg ? '<div class="banner info spread"><span><b>Management / CEO account.</b> Photo and mobile number can be added later on Profile.</span><button type="button" class="link" data-act="signup-mgmt">Undo</button></div>'
          : signPhotoPicker() + '<button type="button" class="link" data-act="signup-mgmt" style="align-self:flex-start;font-size:13px">Management / CEO? Skip photo and number</button>') +
        field("name", "Full name", "text", "", 'autocomplete="name" required placeholder="First and last name"') +
        (LOCAL || mg ? "" : phoneField("phone", "Mobile number (WhatsApp)", "", 'autocomplete="tel-national" required placeholder="e.g. 9999 9999"')) +
        (mg ? '<input type="hidden" name="mgmt" value="1">' : "") + selectField("department", "Department", C.departments, "") +
        field("vehicle", "Vehicle number (optional)", "text", "", 'placeholder="e.g. KWT 12-34567"') +
        '<input type="hidden" name="lang" value="' + curLang() + '">';
    }
    h += field("email", "Work email", "email", "", 'autocomplete="email" required inputmode="email"') +
      field("password", "Password", "password", "", 'autocomplete="' + (t === "up" ? "new-password" : "current-password") + '" required minlength="6"') +
      '<div id="auth-msg" class="banner bad" hidden></div>' +
      '<button class="btn primary block" type="submit">' + (t === "up" ? "Create account" : "Sign in") + "</button>" +
      (t === "in" ? '<button type="button" class="link" data-act="forgot">Forgot password?</button>' : '<p class="sub" style="margin:0;font-size:13px">New accounts start as Driver. An administrator can give office roles.</p>') +
      "</form></div></div></div>";
    return h;
  }

  // ---- mobile numbers with country code; call and WhatsApp ----
  var CC = [["+965", "Kuwait"], ["+91", "India"], ["+94", "Sri Lanka"], ["+977", "Nepal"], ["+880", "Bangladesh"], ["+92", "Pakistan"], ["+63", "Philippines"], ["+20", "Egypt"], ["+93", "Afghanistan"], ["+355", "Albania"], ["+213", "Algeria"], ["+376", "Andorra"], ["+244", "Angola"], ["+1", "Antigua and Barbuda"], ["+54", "Argentina"], ["+374", "Armenia"], ["+61", "Australia"], ["+43", "Austria"], ["+994", "Azerbaijan"], ["+1", "Bahamas"], ["+973", "Bahrain"], ["+1", "Barbados"], ["+375", "Belarus"], ["+32", "Belgium"], ["+501", "Belize"], ["+229", "Benin"], ["+975", "Bhutan"], ["+591", "Bolivia"], ["+387", "Bosnia and Herzegovina"], ["+267", "Botswana"], ["+55", "Brazil"], ["+673", "Brunei"], ["+359", "Bulgaria"], ["+226", "Burkina Faso"], ["+257", "Burundi"], ["+855", "Cambodia"], ["+237", "Cameroon"], ["+1", "Canada"], ["+238", "Cape Verde"], ["+236", "Central African Republic"], ["+235", "Chad"], ["+56", "Chile"], ["+86", "China"], ["+57", "Colombia"], ["+269", "Comoros"], ["+242", "Congo"], ["+243", "Congo (DR)"], ["+506", "Costa Rica"], ["+225", "Côte d'Ivoire"], ["+385", "Croatia"], ["+53", "Cuba"], ["+357", "Cyprus"], ["+420", "Czechia"], ["+45", "Denmark"], ["+253", "Djibouti"], ["+1", "Dominica"], ["+1", "Dominican Republic"], ["+593", "Ecuador"], ["+503", "El Salvador"], ["+240", "Equatorial Guinea"], ["+291", "Eritrea"], ["+372", "Estonia"], ["+268", "Eswatini"], ["+251", "Ethiopia"], ["+679", "Fiji"], ["+358", "Finland"], ["+33", "France"], ["+241", "Gabon"], ["+220", "Gambia"], ["+995", "Georgia"], ["+49", "Germany"], ["+233", "Ghana"], ["+30", "Greece"], ["+1", "Grenada"], ["+502", "Guatemala"], ["+224", "Guinea"], ["+245", "Guinea-Bissau"], ["+592", "Guyana"], ["+509", "Haiti"], ["+504", "Honduras"], ["+852", "Hong Kong"], ["+36", "Hungary"], ["+354", "Iceland"], ["+62", "Indonesia"], ["+98", "Iran"], ["+964", "Iraq"], ["+353", "Ireland"], ["+972", "Israel"], ["+39", "Italy"], ["+1", "Jamaica"], ["+81", "Japan"], ["+962", "Jordan"], ["+7", "Kazakhstan"], ["+254", "Kenya"], ["+686", "Kiribati"], ["+383", "Kosovo"], ["+996", "Kyrgyzstan"], ["+856", "Laos"], ["+371", "Latvia"], ["+961", "Lebanon"], ["+266", "Lesotho"], ["+231", "Liberia"], ["+218", "Libya"], ["+423", "Liechtenstein"], ["+370", "Lithuania"], ["+352", "Luxembourg"], ["+853", "Macau"], ["+261", "Madagascar"], ["+265", "Malawi"], ["+60", "Malaysia"], ["+960", "Maldives"], ["+223", "Mali"], ["+356", "Malta"], ["+692", "Marshall Islands"], ["+222", "Mauritania"], ["+230", "Mauritius"], ["+52", "Mexico"], ["+691", "Micronesia"], ["+373", "Moldova"], ["+377", "Monaco"], ["+976", "Mongolia"], ["+382", "Montenegro"], ["+212", "Morocco"], ["+258", "Mozambique"], ["+95", "Myanmar"], ["+264", "Namibia"], ["+674", "Nauru"], ["+31", "Netherlands"], ["+64", "New Zealand"], ["+505", "Nicaragua"], ["+227", "Niger"], ["+234", "Nigeria"], ["+850", "North Korea"], ["+389", "North Macedonia"], ["+47", "Norway"], ["+968", "Oman"], ["+680", "Palau"], ["+970", "Palestine"], ["+507", "Panama"], ["+675", "Papua New Guinea"], ["+595", "Paraguay"], ["+51", "Peru"], ["+48", "Poland"], ["+351", "Portugal"], ["+1", "Puerto Rico"], ["+974", "Qatar"], ["+40", "Romania"], ["+7", "Russia"], ["+250", "Rwanda"], ["+1", "Saint Kitts and Nevis"], ["+1", "Saint Lucia"], ["+1", "Saint Vincent and the Grenadines"], ["+685", "Samoa"], ["+378", "San Marino"], ["+239", "São Tomé and Príncipe"], ["+966", "Saudi Arabia"], ["+221", "Senegal"], ["+381", "Serbia"], ["+248", "Seychelles"], ["+232", "Sierra Leone"], ["+65", "Singapore"], ["+421", "Slovakia"], ["+386", "Slovenia"], ["+677", "Solomon Islands"], ["+252", "Somalia"], ["+27", "South Africa"], ["+82", "South Korea"], ["+211", "South Sudan"], ["+34", "Spain"], ["+249", "Sudan"], ["+597", "Suriname"], ["+46", "Sweden"], ["+41", "Switzerland"], ["+963", "Syria"], ["+886", "Taiwan"], ["+992", "Tajikistan"], ["+255", "Tanzania"], ["+66", "Thailand"], ["+670", "Timor-Leste"], ["+228", "Togo"], ["+676", "Tonga"], ["+1", "Trinidad and Tobago"], ["+216", "Tunisia"], ["+90", "Turkey"], ["+993", "Turkmenistan"], ["+688", "Tuvalu"], ["+971", "UAE"], ["+256", "Uganda"], ["+44", "UK"], ["+380", "Ukraine"], ["+598", "Uruguay"], ["+1", "USA"], ["+998", "Uzbekistan"], ["+678", "Vanuatu"], ["+39", "Vatican City"], ["+58", "Venezuela"], ["+84", "Vietnam"], ["+967", "Yemen"], ["+260", "Zambia"], ["+263", "Zimbabwe"]];
  var CC_TOP = 8; // the first ones are listed at the top
  /** "+91 9876543210" → {cc: "+91", num: "9876543210"}; numbers saved without a code are Kuwaiti. */
  function splitPhone(ph) {
    ph = String(ph || "").trim();
    if (ph.charAt(0) !== "+") return { cc: "+965", num: ph.replace(/[^0-9]/g, "") };
    var d = ph.replace(/[^0-9]/g, ""), best = null;
    CC.forEach(function (c) { var k = c[0].slice(1); if (d.indexOf(k) === 0 && (!best || k.length > best.length)) best = k; });
    return best ? { cc: "+" + best, num: d.slice(best.length) } : { cc: "+" + d.slice(0, 3), num: d.slice(3) };
  }
  function joinPhone(cc, num) {
    num = String(num || "").trim();
    if (!num) return "";
    if (num.charAt(0) === "+") { var p = splitPhone(num); return p.cc + " " + p.num; }
    num = num.replace(/[^0-9]/g, "").replace(/^0+/, "");
    return (cc || "+965") + " " + num;
  }
  /** Digits for wa.me / tel: (international, no +). */
  function intlDigits(ph) { var p = splitPhone(ph); return p.num ? p.cc.slice(1) + p.num : ""; }
  function phoneField(name, label, value, extra) {
    var p = splitPhone(value), done = false;
    var cc = CC.some(function (c) { return c[0] === p.cc; }) ? p.cc : "+965";
    var opt = function (c) {
      var sel = !done && c[0] === cc;
      if (sel) done = true;
      return '<option value="' + c[0] + '"' + (sel ? " selected" : "") + ">" + c[0] + " " + esc(c[1]) + "</option>";
    };
    return '<div class="field" data-f="' + name + '"><label for="f-' + name + '">' + esc(label) + '</label><div class="phone-in"><select name="' + name + 'Cc" aria-label="Country code">' +
      CC.slice(0, CC_TOP).map(opt).join("") + '<option disabled>──────────</option>' + CC.slice(CC_TOP).map(opt).join("") +
      '</select><input id="f-' + name + '" name="' + name + '" type="tel" inputmode="tel" value="' + esc(p.num) + '" ' + (extra || "") + "></div></div>";
  }
  /** Call and WhatsApp buttons for a number. */
  function contactBtns(ph) {
    var d = intlDigits(ph);
    if (d.length < 8) return "";
    return '<span class="contact-btns"><a class="btn small" href="tel:+' + d + '">📞 Call</a><a class="btn small wa" href="https://wa.me/' + d + '" target="_blank" rel="noopener">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.2.3-.9.9-.9 2.2s.9 2.5 1 2.7c.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg> WhatsApp</a></span>';
  }

  /** Sign-up: the profile photo, taken with the camera or chosen from the phone (required). */
  function signPhotoPicker() {
    var ph = st.signupPhoto;
    return '<label class="sign-photo' + (ph ? " has" : "") + '">' + (ph ? '<img alt="Your photo" src="' + esc(ph) + '">' : '<span class="sp-cam">📷</span>') +
      "<span><b>" + (ph ? "Change photo" : "Add your photo") + '</b><span class="sub" style="display:block;margin:0;font-size:12.5px">Take a photo or choose one</span></span>' +
      '<input type="file" accept="image/*" hidden data-crop data-signphoto="1"></label>';
  }

  /** A person's round picture: their photo, or their initials. */
  function avatar(u, tag, extra) {
    tag = tag || "span";
    var own = u && st.user && u.uid === st.user.uid;
    var ph = u && (own || canSeeStaff()) && typeof u.photo === "string" && u.photo.indexOf("data:image/") === 0 ? u.photo : "";
    var av = u && u.uid && st.avatars && (own || canSeeStaff()) ? st.avatars[u.uid] : null;
    if (!ph && av && typeof av.photo === "string" && av.photo.indexOf("data:image/") === 0) ph = av.photo;
    return "<" + tag + ' class="avatar' + (ph ? " has-photo" : "") + '"' + (extra || "") + ">" + (ph ? '<img alt="" src="' + esc(ph) + '">' : esc(initials(u && u.name))) + "</" + tag + ">";
  }
  /** What a person still has to fill in on their profile. */
  function profileMissing(u) {
    if (LOCAL || !u) return [];
    if (roleKey(u) === "ceo" || u.ceo === true || isMgmt(u) || isOwnerUid(u.uid)) return []; // management, the CEO and EZ Management are never asked
    var m = [];
    if (!u.name || u.name.trim().length < 3 || u.name.trim().indexOf(" ") < 0) m.push("full name");
    if (!u.phone) m.push("mobile number");
    if (!u.photo && !((st.avatars || {})[u.uid] || {}).photo) m.push("profile photo");
    if (!u.emergencyPhone) m.push("emergency contact");
    return m;
  }
  function profileBanner() {
    var m = profileMissing(st.user);
    if (!m.length) return "";
    return '<div class="banner warn spread" style="margin-bottom:12px"><span><b>Please complete your profile:</b> ' + esc(m.join(", ")) + '.</span><a class="btn small primary" href="#/profile">Complete profile</a></div>';
  }
  function field(name, label, type, value, extra) {
    return '<div class="field" data-f="' + name + '"><label for="f-' + name + '">' + esc(label) + '</label><input id="f-' + name + '" name="' + name + '" type="' + type + '" value="' + esc(value) + '" ' + (extra || "") + "></div>";
  }
  function selectField(name, label, options, value) {
    var opts = options.slice();
    if (value && opts.indexOf(value) < 0) opts.unshift(value);
    return '<div class="field" data-f="' + name + '"><label for="f-' + name + '">' + esc(label) + '</label><select id="f-' + name + '" name="' + name + '"><option value="">Choose…</option>' +
      opts.map(function (o) { return "<option" + (o === value ? " selected" : "") + ">" + esc(o) + "</option>"; }).join("") + "</select></div>";
  }

  // ------------------------------------------------------------------ home

  function kpi(label, value, unit, note, accent) {
    return '<div class="kpi' + (accent ? " accent" : "") + '"><div class="label">' + esc(label) + '</div><div class="value">' + value + (unit ? "<small>" + unit + "</small>" : "") + "</div>" + (note ? '<div class="note">' + note + "</div>" : "") + "</div>";
  }

  function sum(list, fn) {
    return list.reduce(function (a, c) { return a + (fn ? fn(c) : amountOf(c)); }, 0);
  }

  function claimItem(c, staffView, showDriver) {
    var who = staffView || showDriver ? esc(c.driverName) + " · " : "";
    var t = c.totals || { count: 0, amount: 0 };
    return '<a class="item" href="#/' + (staffView ? "review" : "claim") + "/" + esc(c.id) + '"><div class="main"><b>' + who + esc(c.claimNo || "Draft claim") + "</b><span>" +
      esc(fmtDate(c.periodFrom)) + " – " + esc(fmtDate(c.periodTo)) + " · " + plural(t.count, "bill") +
      (c.sample ? " · Example" : "") + '</span></div><div class="side"><span class="amt">' + kd(amountOf(c)) + ' KD</span>' + claimChip(c) + "</div></a>";
  }

  function viewHome() {
    if (isOffice()) return viewOfficeOnline();
    return viewHomeLocal();
    var mine = st.mine, now = new Date(), month = monthOf(today());
    var waiting = mine.filter(function (c) { return c.status === "submitted" || c.status === "verified"; });
    var toPay = mine.filter(function (c) { return c.status === "approved"; });
    var paidMonth = mine.filter(function (c) { return c.status === "paid" && c.paidAt && dateOf(c.paidAt).slice(0, 7) === month; });
    var year = mine.filter(function (c) { return c.status !== "draft" && c.status !== "rejected" && monthKey(c).slice(0, 4) === String(now.getFullYear()); });
    var attention = mine.filter(function (c) { return c.status === "returned" || c.status === "draft"; });
    var first = (st.user.name || "").split(" ")[0];

    var h = "<h1>Hello, " + esc(first) + '</h1><p class="sub">' + now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) + "</p>";
    h += '<a class="cta" href="#/new"><span class="ic">' + ICON.fuel + "</span><span><b>New fuel claim</b><span>Add receipts, sign and submit for approval</span></span></a>";

    if (isStaff()) {
      var q = officeQueue();
      h += '<div class="section-title"><h2>Office queue</h2><a href="#/office">Open dashboard</a></div><div class="kpis">' +
        kpi("To verify", q.verify.length, "", kd(sum(q.verify)) + " KD", q.verify.length && st.user.role !== "approver") +
        kpi("To approve", q.approve.length, "", kd(sum(q.approve)) + " KD", q.approve.length && st.user.role !== "verifier") +
        kpi("To pay", q.pay.length, "", kd(sum(q.pay)) + " KD") +
        kpi("Paid this month", kd(sum(st.all.filter(function (c) { return c.status === "paid" && c.paidAt && dateOf(c.paidAt).slice(0, 7) === month; }))), "KD") + "</div>";
    }

    h += '<div class="section-title"><h2>My reimbursements</h2></div><div class="kpis">' +
      kpi("Waiting for approval", kd(sum(waiting)), "KD", waiting.length + (waiting.length === 1 ? " claim" : " claims")) +
      kpi("Approved, to be paid", kd(sum(toPay)), "KD", toPay.length + (toPay.length === 1 ? " claim" : " claims")) +
      kpi("Paid this month", kd(sum(paidMonth)), "KD", paidMonth.length + (paidMonth.length === 1 ? " claim" : " claims")) +
      kpi("This year", kd(sum(year)), "KD", lit(sum(year, function (c) { return c.totals ? c.totals.litres : 0; })) + " litres") + "</div>";

    if (attention.length) {
      h += '<div class="section-title"><h2>Needs your action</h2></div><div class="card flush list">' + attention.map(function (c) { return claimItem(c); }).join("") + "</div>";
    }
    var recent = mine.filter(function (c) { return attention.indexOf(c) < 0; }).slice(0, 5);
    h += '<div class="section-title"><h2>Recent claims</h2><a href="#/claims">See all</a></div>';
    h += recent.length ? '<div class="card flush list">' + recent.map(function (c) { return claimItem(c); }).join("") + "</div>"
      : '<div class="card empty"><b>No claims yet</b>Tap "New fuel claim" to submit your first receipts.</div>';
    return h;
  }

  function viewHomeLocal() {
    var mine = st.mine, now = new Date(), month = monthOf(today());
    var waiting = mine.filter(function (c) { return c.status === "submitted" || c.status === "verified" || c.status === "approved"; });
    var returned = mine.filter(function (c) { return c.status === "returned"; });
    var paidMonth = mine.filter(function (c) { return c.status === "paid" && c.paidAt && monthOf(dateOf(c.paidAt)) === month; });
    var all = billsWithMileage(), open = all.filter(toClaimF);
    var thisMonth = all.filter(function (b) { return monthOf(b.date) === month; });
    var first = (st.user.name || "").split(" ")[0];
    var n = open.length;
    var cur = open.slice(0, CLAIM_MAX), m = mileageOf(cur);
    var curAmount = sum(cur, function (b) { return Number(b.amount) || 0; }), curLitres = sum(cur, function (b) { return Number(b.litres) || 0; });
    var last = mine.filter(function (c) { return c.status !== "draft"; }).sort(function (x, y) { return (y.submittedAt || 0) - (x.submittedAt || 0); })[0];
    var h = "<h1>Hello, " + esc(first) + '</h1><p class="sub">' + now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) + "</p>" + (LOCAL || isOffice() ? "" : banners()) + uploadBanner() + attendanceCard();
    if (!hasFuel(st.user)) {
      var mk = monthOf(today()), myAtt = st.att.filter(function (e) { return monthOf(e.date) === mk; }), dset = {};
      myAtt.forEach(function (e) { dset[e.date] = 1; });
      var wk = 0;
      Object.keys(dset).forEach(function (d) { wk += dayCalc(myAtt, st.user, d, false).regular; }); // 8.9.45: regular hours; overtime in its own boxes
      var myOt = st.ot.filter(function (o) { return monthOf(o.date) === mk; });
      return h + '<div class="section-title" style="margin-top:18px"><h2>This month</h2><a href="' + myHref("time") + '">Details</a></div><div class="kpis">' +
        kpi("Days worked", Object.keys(dset).length, "", "") + kpi("Regular hours", hm(wk), "", "") +
        kpi("My overtime approved", hm(sum(myOt.filter(function (o) { return o.status === "approved"; }), function (o) { return o.approvedMin || 0; })), "", "") +
        kpi("My overtime waiting", hm(sum(myOt.filter(function (o) { return OT_WAIT.indexOf(o.status) >= 0; }), function (o) { return otMinOf(o) || 0; })), "", "") + "</div>";
    }
    if (!LOCAL) h += '<div class="section-title" style="margin-top:18px"><h2>Fuel</h2></div>';

    // 8.9.122 own-money bills waiting for a claim (any number); fuel card bills are not claimed
    h += '<div class="card stack progress-card"><div class="spread"><div><div class="eyebrow">My own money · to claim</div><div class="big num">' + n + "<small> " + (n === 1 ? "bill" : "bills") + "</small></div></div>" +
      (n ? '<span class="status good">' + kd(curAmount) + " KD</span>" : '<span class="status muted">Nothing to claim</span>') + "</div>" +
      (n ? '<div class="mini"><div><span>Amount</span><b>' + kd(curAmount) + " KD</b></div><div><span>Distance</span><b>" + (m && m.km ? m.km.toLocaleString() + " km" : "—") + "</b></div>" +
        "<div><span>Litres</span><b>" + lit(curLitres) + "</b></div><div><span>Mileage</span><b>" + (m && m.kmpl ? m.kmpl.toFixed(1) + " km/L" : "—") + "</b></div></div>" : "") +
      (n
        ? '<p class="sub" style="margin:0">Bills you paid yourself. Make the claim at the end of the month' + (n > CLAIM_MAX ? " (" + CLAIM_MAX + " bills per claim)" : "") + ".</p>" +
          '<div class="btn-row"><a class="btn primary" href="#/make-claim">Create claim (' + Math.min(n, CLAIM_MAX) + ')</a><button class="btn" data-act="add-bill">' + ICON.camera + "Add fuel bill</button></div>"
        : '<p class="sub" style="margin:0">Paid with the fuel card? Just add the bill – no claim needed. Paid with your own money? It comes here for your claim.</p>' +
          '<button class="btn primary block" data-act="add-bill">' + ICON.camera + "Add fuel bill</button>") + "</div>";

    // claims already made
    h += '<div class="section-title"><h2>My claims</h2><a href="' + myHref("claims") + '">See all</a></div><div class="kpis">' +
      kpi(LOCAL ? "Waiting for payment" : "Waiting (approval / payment)", kd(sum(waiting)), "KD", plural(waiting.length, "claim"), waiting.length > 0) +
      kpi("Paid this month", kd(sum(paidMonth, paidAmt)), "KD", plural(paidMonth.length, "claim")) + "</div>";
    if (returned.length) {
      h += '<div class="banner warn" style="margin-top:10px"><b>' + plural(returned.length, "claim") + " returned by the admin.</b> Open it to see why.</div>" +
        '<div class="card flush list" style="margin-top:10px">' + returned.map(function (c) { return claimItem(c); }).join("") + "</div>";
    } else if (last) {
      h += '<div class="card flush list" style="margin-top:10px">' + claimItem(last) + "</div>";
    }

    // the whole month, claimed and new bills together
    h += '<div class="section-title"><h2>This month · all bills</h2><a href="' + myHref("reports") + "/" + month + '">Monthly report</a></div><div class="kpis">' +
      kpi("Distance driven", sum(thisMonth, function (b) { return b.distance || 0; }).toLocaleString(), "km", plural(thisMonth.length, "bill")) +
      kpi("Fuel cost", kd(sum(thisMonth, function (b) { return Number(b.amount) || 0; })), "KD", lit(sum(thisMonth, function (b) { return Number(b.litres) || 0; })) + " litres") + "</div>";

    var recent = all.filter(function (b) { return !b.claimId; }).slice().reverse().slice(0, 5);
    h += '<div class="section-title"><h2>Latest bills</h2><a href="#/bills">All bills</a></div>';
    h += recent.length ? '<div class="card flush">' + recent.map(billRow).join("") + "</div>"
      : '<div class="card empty"><b>No new bills</b>Tap "Add fuel bill" after you fill up, and take a photo of the bill.</div>';
    return h;
  }

  function paidAmt(c) {
    return c.paidAmount !== undefined && c.paidAmount !== null && !isNaN(c.paidAmount) ? Number(c.paidAmount) : amountOf(c);
  }

  // ------------------------------------------------------------------ my claims

  function viewClaims() {
    if (isOffice() && (location.hash || "").indexOf("#/my-claims") !== 0) return (location.hash || "").indexOf("#/claims/all") === 0 ? viewAllClaims() : viewFuelOffice();
    var f = st.filter.status;
    var keys = ["all", "draft", "submitted", "verified", "approved", "paid", "returned", "rejected"];
    var counts = {};
    st.mine.forEach(function (c) { counts[c.status] = (counts[c.status] || 0) + 1; });
    var list = st.mine.filter(function (c) { return f === "all" || c.status === f; });
    var h = '<h1>My claims</h1><p class="sub">' + plural(st.mine.length, "claim") + " · " + kd(sum(st.mine.filter(function (c) { return c.status === "paid"; }))) + ' KD reimbursed</p><div class="chips" style="margin-bottom:14px">';
    keys.forEach(function (k) {
      if (k !== "all" && !counts[k]) return;
      h += '<button class="chip' + (f === k ? " on" : "") + '" data-act="filter-status" data-v="' + k + '">' + (k === "all" ? "All" : S.STATUS[k].label) + '<span class="n">' + (k === "all" ? st.mine.length : counts[k]) + "</span></button>";
    });
    h += "</div>";
    h += list.length ? '<div class="card flush list">' + list.map(function (c) { return claimItem(c); }).join("") + "</div>"
      : '<div class="card empty"><b>Nothing here</b>No claims with this status.</div>';
    return h;
  }

  // ------------------------------------------------------------------ claim detail (driver & office)

  function tracker(c) {
    var steps = [["Submitted", c.submittedAt], ["Verified", c.verifiedAt], ["Approved", c.approvedAt], ["Paid", c.paidAt]];
    var reached = { submitted: 1, verified: 2, approved: 3, paid: 4 }[c.status];
    var stopped = c.status === "returned" || c.status === "rejected";
    if (stopped) reached = c.verifiedAt ? 2 : 1;
    return '<div class="track">' + steps.map(function (s, i) {
      var n = i + 1, cls = n <= reached ? "done" : (!stopped && n === reached + 1 ? "now" : "");
      return '<div class="step ' + cls + '"><div class="bar"></div>' + s[0] + "<small>" + (n <= reached && s[1] ? esc(fmtTime(s[1])) : n === reached + 1 && !stopped ? "Waiting" : "&nbsp;") + "</small></div>";
    }).join("") + "</div>";
  }

  function receiptWarnings(receipts, c) {
    // odometer should rise with the date; dates should sit inside the period
    var w = {};
    var sorted = receipts.map(function (r, i) { return { r: r, i: i }; }).sort(function (a, b) { return (a.r.date || "").localeCompare(b.r.date || ""); });
    var lastBy = {}; // 8.2: compare with the previous fill-up of the same vehicle only
    sorted.forEach(function (x) {
      var key = x.r.vehicleId || "", p = lastBy[key];
      if (p && Number(x.r.odometer) && Number(p.r.odometer) && Number(x.r.odometer) <= Number(p.r.odometer)) w[x.i] = "Odometer is not higher than the previous fill-up.";
      lastBy[key] = x;
    });
    receipts.forEach(function (r, i) {
      if (c && c.periodFrom && r.date && (r.date < c.periodFrom || (c.periodTo && r.date > c.periodTo))) w[i] = (w[i] ? w[i] + " " : "") + "Date is outside the submission period.";
      if (Number(r.litres) > 0 && Number(r.amount) > 0) {
        var ppl = Number(r.amount) / Number(r.litres);
        if (ppl > 0.25 || ppl < 0.05) w[i] = (w[i] ? w[i] + " " : "") + "Price per litre looks unusual (" + ppl.toFixed(3) + " KD).";
      }
    });
    return w;
  }

  function efficiency(receipts) {
    var s = receipts.filter(function (r) { return Number(r.odometer); }).slice().sort(function (a, b) { return Number(a.odometer) - Number(b.odometer); });
    if (s.length < 2) return null;
    var km = Number(s[s.length - 1].odometer) - Number(s[0].odometer);
    var litres = s.slice(1).reduce(function (a, r) { return a + (Number(r.litres) || 0); }, 0);
    return km > 0 && litres > 0 ? { km: km, kmpl: km / litres } : null;
  }

  function receiptsBlock(c, editable) {
    var rs = c.receipts || [];
    if (!rs.length) return '<div class="card empty"><b>No receipts yet</b>' + (editable ? "Tap \"Add receipt\" to add your first fuel receipt." : "") + "</div>";
    var warn = receiptWarnings(rs, c);
    var gs = editable ? [] : claimVeh(c), order = gs.length > 1 ? [] : rs.map(function (r, i) { return i; }), heads = {};
    if (gs.length > 1) gs.forEach(function (g) { heads[g.rows[0]] = g; g.rows.forEach(function (i) { order.push(i); }); });
    return '<div class="card flush">' + order.map(function (i, n) {
      var r = rs[i], g = heads[i];
      return (g ? '<div class="vg-sub in">' + (g.own ? "🚗 " : "🚚 ") + esc(g.label) + "<span>" + plural(g.count, "bill") + (g.km ? " · " + Number(g.km).toLocaleString() + " km" : "") + (g.kmpl ? " · " + Number(g.kmpl).toFixed(1) + " km/L" : "") + " · " + kd(g.amount) + " KD</span></div>" : "") +
        '<div class="receipt"><span class="no">' + (n + 1) + '</span><button class="thumb" data-act="view-photo" data-claim="' + esc(c.id || "") + '" data-photo="' + esc(r.photoId || "") + '" data-thumb="' + esc(r.photoId || "") + '" aria-label="View receipt ' + (i + 1) + ' photo">' + (r.photoId ? "" : "No photo") + "</button>" +
        '<div class="main"><b>' + esc(r.station || "—") + "</b><span>" + esc(fmtDate(r.date)) + " · " + esc(r.odometer ? Number(r.odometer).toLocaleString() + " km" : "no odometer") + (r.vehiclePlate ? " · 🚚 " + esc(r.vehiclePlate) : "") + (r.fuelType ? " · " + esc(fuelName(r.fuelType)) : "") + "</span>" +
        (warn[i] ? '<div class="warnline">⚠ ' + esc(warn[i]) + "</div>" : "") + '</div><div class="amt">' + kd(r.amount) + " KD<small>" + lit(r.litres) + " L</small></div>" +
        (editable ? '<div class="row" style="flex-direction:column;gap:2px"><button class="btn small" data-act="edit-receipt" data-i="' + i + '">Edit</button></div>' : "") + "</div>";
    }).join("") + "</div>";
  }

  function totalsBar(c) {
    var t = S.totals(c.receipts);
    return '<div class="card flush totals"><div><span>Receipts</span><b>' + t.count + "</b></div><div><span>Litres</span><b>" + lit(t.litres) + "</b></div><div><span>Total</span><b>" + kd(t.amount) + " KD</b></div></div>";
  }

  function viewClaim(id, staffView) {
    return viewClaimLocal(id);
    var c = findClaim(id);
    if (!c) return '<div class="card empty"><b>Claim not found</b>It may have been deleted. <a href="#/home">Go home</a></div>';
    var u = st.user, eff = efficiency(c.receipts || []);
    var h = '<div class="spread" style="margin-bottom:4px"><h1>' + esc(c.claimNo || "Draft claim") + "</h1>" + claimChip(c) + "</div>" +
      '<p class="sub">' + esc(c.driverName) + " · " + esc(c.vehicle || "No vehicle") + (c.sample ? " · Example data" : "") + "</p>";

    if (c.status === "returned") h += '<div class="banner warn" style="margin-bottom:14px"><b>Returned for correction.</b> ' + esc(c.remarks || "") + "</div>";
    if (c.status === "rejected") h += '<div class="banner bad" style="margin-bottom:14px"><b>Rejected.</b> ' + esc(c.remarks || "") + "</div>";
    if (c.status === "paid") h += '<div class="banner good" style="margin-bottom:14px"><b>Paid ' + kd(c.amountApproved) + " KD</b> on " + esc(fmtTime(c.paidAt)) + (c.paidRef ? " · Ref. " + esc(c.paidRef) : "") + "</div>";
    if (c.status !== "draft") h += '<div class="card" style="margin-bottom:14px">' + tracker(c) + "</div>";

    // actions
    var acts = [];
    if (c.ownerUid === u.uid && (c.status === "draft" || c.status === "returned")) acts.push('<a class="btn primary" href="#/edit/' + esc(c.id) + '">' + (c.status === "draft" ? "Continue claim" : "Fix and resubmit") + "</a>");
    if (S.can(u, "verify", c)) acts.push('<button class="btn good" data-act="do" data-a="verify" data-id="' + esc(c.id) + '">Verify</button>');
    if (S.can(u, "approve", c)) acts.push('<button class="btn good" data-act="do" data-a="approve" data-id="' + esc(c.id) + '">Approve</button>');
    if (S.can(u, "pay", c)) acts.push('<button class="btn good" data-act="do" data-a="pay" data-id="' + esc(c.id) + '">Mark as paid</button>');
    if (S.can(u, "return", c)) acts.push('<button class="btn warn" data-act="do" data-a="return" data-id="' + esc(c.id) + '">Return to driver</button>');
    if (S.can(u, "reject", c)) acts.push('<button class="btn bad" data-act="do" data-a="reject" data-id="' + esc(c.id) + '">Reject</button>');
    acts.push('<button class="btn" data-act="pdf" data-id="' + esc(c.id) + '">' + ICON.pdf + "Download PDF</button>");
    if (canShare()) acts.push('<button class="btn" data-act="share" data-id="' + esc(c.id) + '">' + ICON.share + "Share PDF</button>");
    h += '<div class="btn-row" style="margin-bottom:6px">' + acts.join("") + "</div>";

    h += '<div class="section-title"><h2>Details</h2></div><div class="card"><div class="kv">' +
      kvp("Driver", c.driverName) + kvp("Employee ID", c.employeeId) + kvp("Department", c.department) + kvp("Vehicle number", c.vehicle) +
      kvp("Period", fmtDate(c.periodFrom) + " – " + fmtDate(c.periodTo)) + kvp("Submission date", fmtDate(c.submissionDate)) +
      (eff ? kvp("Distance", eff.km.toLocaleString() + " km") + kvp("Fuel economy", eff.kmpl.toFixed(1) + " km/L") : "") +
      (c.amountApproved !== undefined && c.amountApproved !== null ? kvp("Amount approved", kd(c.amountApproved) + " KD") : "") + "</div></div>";

    var gsL = claimVeh(c);
    if (gsL.length > 1) h += '<div class="section-title"><h2>By vehicle</h2></div>' + vehSummary(gsL);
    h += '<div class="section-title"><h2>Fuel receipts</h2></div>' + receiptsBlock(c, false) + '<div style="height:10px"></div>' + totalsBar(c);

    if (c.driverSignature || c.approverSignature) {
      h += '<div class="section-title"><h2>Signatures</h2></div><div class="card"><div class="grid2">' +
        (c.driverSignature ? '<div><div class="eyebrow">Driver</div><img class="sig-img" alt="Driver signature" src="' + esc(c.driverSignature) + '"></div>' : "<div></div>") +
        (c.approverSignature ? '<div><div class="eyebrow">Approved by ' + esc(c.approvedBy || "") + '</div><img class="sig-img" alt="Approver signature" src="' + esc(c.approverSignature) + '"></div>' : "") + "</div></div>";
    }

    var hist = (c.history || []).slice().reverse();
    if (hist.length) {
      h += '<div class="section-title"><h2>History</h2></div><div class="card"><ul class="timeline">' + hist.map(function (x) {
        return "<li><b>" + esc((S.STATUS[x.status] || {}).label || x.status) + "</b><span>" + esc(x.byName) + " · " + esc(fmtTime(x.at)) + "</span>" + (x.note ? "<p>" + esc(x.note) + "</p>" : "") + "</li>";
      }).join("") + "</ul></div>";
    }
    if (c.ownerUid === u.uid && c.status === "draft") {
      h += '<div style="margin-top:18px"><button class="btn bad block" data-act="delete-claim" data-id="' + esc(c.id) + '">Delete draft</button></div>';
    }
    return h;
  }

  function viewClaimLocal(id) {
    var c = findClaim(id);
    if (!c) return '<div class="card empty"><b>Claim not found</b>It may have been deleted. <a href="#/home">Go home</a></div>';
    var admin = isOffice() && c.ownerUid !== st.user.uid, own = c.ownerUid === st.user.uid || LOCAL, acts0 = claimActions(c);
    var h = '<div class="spread" style="margin-bottom:4px"><h1>' + esc(c.claimNo || "Claim") + "</h1>" + claimChip(c) + "</div>" +
      '<p class="sub">' + (admin ? esc(c.driverName) + " · " : "") + esc(fmtDate(c.periodFrom)) + " – " + esc(fmtDate(c.periodTo)) + " · " + esc(c.vehicle || "") + "</p>";

    // status message
    var msg = "";
    if (st.justFinished === c.id && c.status === "submitted") msg = '<div class="banner good"><b>Claim created ✓</b> ' + (LOCAL ? "Now send the PDF to the office on WhatsApp." : "The admin can see it now and will check it.") + "</div>";
    else if (c.status === "submitted") msg = '<div class="banner info">' + (admin ? (canApprove() ? "Check the bills and photos, then verify or approve, return or reject this claim." : "Check the bills and photos, then verify it for the manager, or return it to the driver.") : LOCAL ? "Send the PDF to the office. When the money arrives, tap <b>Mark as paid</b>." : "Waiting for the admin to check and approve it.") + "</div>";
    else if (c.status === "verified") msg = '<div class="banner info"><b>Verified</b> by ' + esc(c.verifiedBy || "") + " on " + esc(fmtTime(c.verifiedAt)) + (admin && canApprove() ? ". Approve it, return it or reject it." : ". Waiting for the manager to approve it.") + (c.remarks ? "<br>" + esc(c.remarks) : "") + "</div>";
    else if (c.status === "approved") msg = '<div class="banner good"><b>Approved ' + kd(c.amountApproved) + " KD</b> by " + esc(c.approvedBy || "") + " on " + esc(fmtTime(c.approvedAt)) + (admin ? ". Mark it paid when the money is sent." : ". Waiting for payment.") + (c.remarks ? "<br>" + esc(c.remarks) : "") + "</div>";
    else if (c.status === "paid") msg = '<div class="banner good"><b>Paid ' + kd(paidAmt(c)) + " KD</b> on " + esc(fmtDate(dateOf(c.paidAt))) + (c.paidMethod ? " · " + esc(c.paidMethod) : "") + (c.paidRef ? " · Ref. " + esc(c.paidRef) : "") + (c.paidBy ? " · by " + esc(c.paidBy) : "") + "</div>" + claimRcv(c);
    else if (c.status === "returned") msg = '<div class="banner warn"><b>Returned by the admin:</b> ' + esc(c.remarks || "") + (own && !admin ? "<br>Delete this claim to fix the bills, then create it again." : "") + "</div>";
    else if (c.status === "rejected") msg = '<div class="banner bad"><b>Rejected:</b> ' + esc(c.remarks || "") + "</div>";
    if (msg) h += msg.replace('class="banner', 'style="margin-bottom:14px" class="banner');

    var acts = [];
    if (acts0.indexOf("verify") >= 0 && !canApprove()) acts.push('<button class="btn good" data-act="do" data-a="verify" data-id="' + esc(c.id) + '">Verify</button>');
    if (acts0.indexOf("approve") >= 0) acts.push('<button class="btn good" data-act="approve" data-id="' + esc(c.id) + '">Approve</button>');
    if (acts0.indexOf("verify") >= 0 && canApprove()) acts.push('<button class="btn" data-act="do" data-a="verify" data-id="' + esc(c.id) + '">Verify only</button>');
    if (acts0.indexOf("return") >= 0) acts.push('<button class="btn warn" data-act="do" data-a="return" data-id="' + esc(c.id) + '">Return to driver</button>');
    if (acts0.indexOf("reject") >= 0) acts.push('<button class="btn bad" data-act="do" data-a="reject" data-id="' + esc(c.id) + '">Reject</button>');
    if (acts0.indexOf("pay") >= 0 || (LOCAL && c.status === "submitted")) acts.push('<button class="btn good" data-act="mark-paid" data-id="' + esc(c.id) + '">Mark as paid</button>');
    if (acts0.indexOf("reopen") >= 0 || (LOCAL && c.status === "paid")) acts.push('<button class="btn" data-act="reopen" data-id="' + esc(c.id) + '">Not paid yet</button>');
    if (isOffice() && c.ownerUid === st.user.uid && c.status !== "paid") h += '<p class="sub" style="font-size:12.5px">This is your own claim, so someone else must verify and approve it.</p>';
    acts.push('<button class="btn' + (acts.length ? "" : " primary") + '" data-act="share" data-id="' + esc(c.id) + '">' + (canShare() ? ICON.whatsapp + "Share on WhatsApp" : ICON.share + "Share PDF") + "</button>");
    acts.push('<button class="btn" data-act="pdf" data-id="' + esc(c.id) + '">' + ICON.pdf + "Download PDF</button>");
    h += '<div class="btn-row" style="margin-bottom:6px">' + acts.join("") + "</div>";

    h += '<div class="section-title"><h2>Details</h2></div><div class="card"><div class="kv">' +
      kvp("Driver", c.driverName) + kvp("Employee ID", c.employeeId) + kvp("Department", c.department) + kvp("Vehicle number", c.vehicle) +
      kvp("Period", fmtDate(c.periodFrom) + " – " + fmtDate(c.periodTo)) + kvp("Submission date", fmtDate(c.submissionDate)) +
      kvp("Amount claimed", kd(c.totals ? c.totals.amount : 0) + " KD") +
      (c.amountApproved !== undefined && c.amountApproved !== null && c.approvedAt ? kvp("Amount approved", kd(c.amountApproved) + " KD") : "") +
      (c.status === "paid" ? kvp("Amount paid", kd(paidAmt(c)) + " KD") : "") + "</div></div>";
    var cm = claimMileage(c), gsC = claimVeh(c);
    if (gsC.length > 1) h += '<div class="section-title"><h2>By vehicle · ' + gsC.length + ' vehicles</h2></div>' + vehSummary(gsC);
    else if (cm) h += '<div class="section-title"><h2>Mileage</h2></div>' + mileageCard(cm).replace('style="margin-top:10px"', "");
    h += '<div class="section-title"><h2>Fuel bills</h2></div>' + receiptsBlock(c, false) + '<div style="height:10px"></div>' + totalsBar(c);
    if (c.driverSignature || c.approverSignature) {
      h += '<div class="section-title"><h2>Signatures</h2></div><div class="card"><div class="grid2">' +
        (c.driverSignature ? '<div><div class="eyebrow">Driver</div><img class="sig-img" alt="Driver signature" src="' + esc(c.driverSignature) + '"></div>' : "<div></div>") +
        (c.approverSignature ? '<div><div class="eyebrow">Approved by ' + esc(c.approvedBy || "") + '</div><img class="sig-img" alt="Admin signature" src="' + esc(c.approverSignature) + '"></div>' : "") + "</div></div>";
    }
    var hist = (c.history || []).slice().reverse();
    if (hist.length && !LOCAL) {
      h += '<div class="section-title"><h2>History</h2></div><div class="card"><ul class="timeline">' + hist.map(function (x) {
        return "<li><b>" + esc((S.STATUS[x.status] || {}).label || x.status) + "</b><span>" + esc(x.byName) + " · " + esc(fmtTime(x.at)) + "</span>" + (x.note ? "<p>" + esc(x.note) + "</p>" : "") + "</li>";
      }).join("") + "</ul></div>";
    }
    var canDelete = LOCAL ? c.status !== "paid" : isAdmin() || (own && (c.status === "submitted" || c.status === "returned"));
    if (canDelete) {
      h += '<div style="margin-top:22px"><button class="btn bad block" data-act="delete-claim" data-id="' + esc(c.id) + '">Delete claim</button><p class="sub" style="font-size:12.5px;margin-top:6px">Deleting the claim puts its bills back in the list.</p></div>';
    }
    return h;
  }

  /** 8.9.99: after payment the driver signs that they received the money (like expenses). */
  function claimRcv(c) {
    if (LOCAL || c.status !== "paid") return "";
    if (!c.receivedAt && !rcvWait(c)) return "";
    if (c.receivedAt) return '<div class="card stack received" style="margin-top:12px"><div class="eyebrow">Payment received</div><div>✓ <b>' + esc(c.receivedName || c.driverName) + "</b> confirmed receiving <b>" + kd(paidAmt(c)) + " KD</b>" + (c.paidMethod ? " (" + esc(c.paidMethod) + ")" : "") + " on " +
      esc(new Date(c.receivedAt).toLocaleString()) + "</div>" + (c.receivedSig ? '<img class="sig-img" alt="Signature" src="' + esc(c.receivedSig) + '">' : "") + "</div>";
    if (c.ownerUid === st.user.uid) return '<div class="card stack" style="margin-top:12px;border-left:4px solid var(--warn)"><b>You were paid ' + kd(paidAmt(c)) + " KD" + (c.paidMethod ? " by " + esc(c.paidMethod) : "") + "</b>" +
      '<span class="sub" style="margin:0">Please confirm with your signature once you have received the money.</span><button class="btn primary" data-act="claim-rcv" data-id="' + esc(c.id) + '" style="align-self:flex-start">Confirm and sign</button></div>';
    return '<div class="banner warn" style="margin-top:12px">Waiting for ' + esc(c.driverName || "the driver") + " to confirm receiving the money.</div>";
  }
  function claimRcvSheet(id) {
    var c = findClaim(id);
    if (!c || !rcvWait(c)) return;
    sheet('<h2 style="margin:0 0 6px">Confirm payment received</h2><p class="sub">' + esc(c.claimNo || "") + " · <b>" + kd(paidAmt(c)) + " KD</b>" + (c.paidMethod ? " by " + esc(c.paidMethod) : "") + (c.paidRef ? " · " + esc(c.paidRef) : "") + "</p>" +
      '<div class="field"><label>Your signature</label><div class="sig" id="r-sig"><canvas></canvas><div class="base"></div><div class="ph">Sign here with your finger</div></div><button type="button" class="link" id="r-clear">Clear signature</button></div>' +
      '<label class="check"><input type="checkbox" id="r-ok"><span>I received ' + kd(paidAmt(c)) + " KD for this fuel claim.</span></label>" +
      '<div id="r-msg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Not yet</button><button class="btn primary" id="r-go">Confirm</button></div>', function (box, close) {
      var pad = signaturePad(box.querySelector("#r-sig"));
      box.querySelector("#r-clear").addEventListener("click", function () { pad.clear(); });
      box.querySelector("#r-go").addEventListener("click", function () {
        var m = box.querySelector("#r-msg"), b = this;
        if (pad.isEmpty()) { m.hidden = false; m.textContent = "Please sign."; return; }
        if (!box.querySelector("#r-ok").checked) { m.hidden = false; m.textContent = "Please tick that you received the money."; return; }
        b.disabled = true;
        S.receiveClaim(c, pad.toDataURL()).then(function () { close(); toast("Thank you, payment confirmed"); })
          .catch(function (er) { b.disabled = false; m.hidden = false; m.textContent = er.message; });
      });
    });
  }

  /** Admin approval: amount, remarks and the admin's signature (saved once, like the driver's). */
  function approveSheet(id) {
    var c = findClaim(id), u = st.user;
    if (!c) return;
    var h = '<h2>Approve claim</h2><p class="sub" style="margin-top:-6px">' + esc(c.claimNo) + " · " + esc(c.driverName) + " · " + kd(c.totals.amount) + ' KD claimed</p><div class="stack">' +
      '<div class="banner info">Check that every bill photo matches its date, litres and amount before approving.</div>' +
      '<div class="field"><label for="a-amount">Amount approved (KD)</label><input id="a-amount" type="number" step="0.001" min="0" inputmode="decimal" value="' + kd(c.totals.amount) + '"><span class="hint">Lower it if part of the claim isn\'t accepted, and say why in the remarks.</span></div>' +
      '<div class="field"><label for="a-note">Remarks (optional)</label><textarea id="a-note"></textarea></div>' +
      '<div class="field"><label>Signature / stamp</label>' + (window.EZStamp ? '<img class="sig-img" alt="Company stamp" src="' + esc(window.EZStamp) + '" style="max-height:80px;object-fit:contain"><span class="hint">The company stamp goes on the form – no signature needed.</span>' : u.signature ? '<img class="sig-img" alt="Your saved signature" src="' + esc(u.signature) + '"><span class="hint">Your saved signature goes on the form. Change it in Profile.</span>'
        : '<div class="sig" id="a-sig"><canvas></canvas><div class="base"></div><div class="ph">Sign here</div></div><span class="hint">Saved for the next approvals.</span>') + "</div>" +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn good" id="a-go">Approve</button></div></div>';
    sheet(h, function (el, close) {
      var useStamp = !!window.EZStamp, pad = useStamp || u.signature ? null : signaturePad(el.querySelector("#a-sig"));
      el.querySelector("#a-go").onclick = function () {
        var amt = parseFloat(el.querySelector("#a-amount").value);
        if (isNaN(amt) || amt < 0) { toast("Enter the amount approved."); return; }
        var sig = useStamp ? "" : u.signature || (pad && !pad.isEmpty() ? pad.toDataURL() : "");
        if (!sig && !useStamp) { toast("Please sign to approve."); return; }
        this.disabled = true;
        (useStamp || u.signature ? Promise.resolve() : S.updateProfile({ signature: sig })).then(function () {
          if (useStamp) return S.act(c, "approve", { amountApproved: Math.round(amt * 1000) / 1000, signature: "", note: el.querySelector("#a-note").value.trim() });
          return stampP(sig).then(function (sx) { return S.act(c, "approve", { amountApproved: Math.round(amt * 1000) / 1000, signature: sx, note: el.querySelector("#a-note").value.trim() }); });
        }).then(function () { close(); toast("Claim approved"); }).catch(function (e) { toast(e.message); });
      };
    });
  }

  function markPaid(id) {
    var c = findClaim(id);
    if (!c) return;
    var h = '<h2>Mark as paid</h2><p class="sub" style="margin-top:-6px">' + esc(c.claimNo) + " · " + kd(c.totals.amount) + ' KD claimed</p><div class="stack">' +
      '<div class="grid2"><div class="field"><label for="p-amount">Amount received (KD)</label><input id="p-amount" type="number" step="0.001" min="0" inputmode="decimal" value="' + kd(c.approvedAt ? c.amountApproved : c.totals.amount) + '"></div>' +
      '<div class="field"><label for="p-date">Date paid</label><input id="p-date" type="date" value="' + today() + '" max="' + today() + '"></div></div>' +
      (LOCAL ? "" : '<div class="field"><label>How was it paid?</label><div class="chips" id="p-how">' + ["Cash", "Link paid", "WAMD transfer", "Bank transfer"].map(function (x, i) { return '<button type="button" class="chip' + (i ? "" : " on") + '" data-v="' + x + '">' + x + "</button>"; }).join("") + "</div></div>") +
      '<div class="field"><label for="p-ref">Reference (optional)</label><input id="p-ref" placeholder="e.g. salary, cash voucher number"></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn good" id="p-go">Mark as paid</button></div></div>';
    sheet(h, function (el, close) {
      var how = el.querySelector("#p-how");
      if (how) how.addEventListener("click", function (ev) { var t = ev.target.closest(".chip"); if (!t) return; how.querySelectorAll(".chip").forEach(function (x) { x.classList.toggle("on", x === t); }); });
      el.querySelector("#p-go").onclick = function () {
        var amt = parseFloat(el.querySelector("#p-amount").value), d = el.querySelector("#p-date").value || today();
        if (isNaN(amt) || amt < 0) { toast("Enter the amount you received."); return; }
        S.act(c, "markPaid", { amount: Math.round(amt * 1000) / 1000, paidAt: new Date(d + "T12:00:00").getTime(), reference: el.querySelector("#p-ref").value.trim(), method: how ? ((how.querySelector(".chip.on") || {}).getAttribute ? how.querySelector(".chip.on").getAttribute("data-v") : "") : "" })
          .then(function () { close(); toast("Marked as paid"); })
          .catch(function (e) { toast(e.message); });
      };
    });
  }

  function viewSetup() {
    return '<div class="login"><div class="box"><div class="brand"><img src="img/logo.png" alt="' + esc(CO) + '">' +
      '<h1>Fuel Expense Claims</h1><p class="sub" style="margin:4px 0 0">Add your fuel receipts, sign, and send the claim PDF to the office on WhatsApp.</p></div>' +
      '<form id="setup-form" class="card stack" novalidate><div class="eyebrow">Your details (once)</div>' +
      field("name", "Full name", "text", "", 'autocomplete="name" required') +
      '<div class="grid2">' + field("employeeId", "Employee ID", "text", "", "required") + selectField("department", "Department", C.departments, "") + "</div>" +
      field("vehicle", "Vehicle number", "text", "", 'placeholder="e.g. KWT 12-34567" required') +
      '<div id="setup-msg" class="banner bad" hidden></div>' +
      '<button class="btn primary block" type="submit">Start</button>' +
      '<p class="sub" style="margin:0;font-size:12.5px">These go on every claim form. You can change them later in Profile. Your claims are saved on this phone only.</p></form></div></div>';
  }

  function kvp(k, v) {
    return "<div><span>" + esc(k) + "</span><b>" + esc(v || "—") + "</b></div>";
  }

  function loadThumbs() {
    document.querySelectorAll("[data-thumb]").forEach(function (b) {
      var pid = b.getAttribute("data-thumb");
      if (!pid) return;
      getPhoto(b.getAttribute("data-claim"), pid).then(function (d) {
        if (!d) return;
        b.innerHTML = "";
        b.style.backgroundImage = "url('" + d.replace(/'/g, "%27") + "')";
        b.style.backgroundSize = "cover";
        b.style.backgroundPosition = "center";
      });
    });
  }

  // ------------------------------------------------------------------ actions on a claim

  function doAction(id, action) {
    var c = findClaim(id);
    if (!c) return;
    var labels = { verify: "Verify claim", approve: "Approve claim", pay: "Mark as paid", "return": "Return to driver", reject: "Reject claim" };
    var h = "<h2>" + labels[action] + "</h2><p class=\"sub\" style=\"margin-top:-6px\">" + esc(c.claimNo) + " · " + esc(c.driverName) + " · " + kd(c.totals.amount) + " KD submitted</p><div class=\"stack\">";
    if (action === "verify") {
      h += '<div class="banner info">Check that every receipt photo matches the amounts, dates and vehicle before verifying.</div>' +
        '<div class="field"><label for="a-note">Note (optional)</label><textarea id="a-note" placeholder="Anything the approver should know"></textarea></div>';
    } else if (action === "approve") {
      h += '<div class="field"><label for="a-amount">Amount approved (KD)</label><input id="a-amount" type="number" step="0.001" min="0" inputmode="decimal" value="' + kd(c.totals.amount) + '"><span class="hint">Change it if part of the claim isn\'t accepted, and explain in the remarks.</span></div>' +
        '<div class="field"><label for="a-note">Remarks (optional)</label><textarea id="a-note"></textarea></div>' +
        '<div class="field"><label>Signature / stamp</label><div class="sig" id="a-sig"><canvas></canvas><div class="base"></div><div class="ph">Sign here with your finger</div></div><button type="button" class="link" data-sig-clear>Clear signature</button></div>';
    } else if (action === "pay") {
      h += '<div class="field"><label for="a-ref">Payment reference</label><input id="a-ref" placeholder="e.g. bank transfer or cash voucher number"></div>' +
        '<div class="field"><label for="a-note">Note (optional)</label><textarea id="a-note"></textarea></div>';
    } else {
      h += '<div class="field"><label for="a-note">' + (action === "return" ? "What should the driver fix?" : "Reason for rejecting") + '</label><textarea id="a-note" required></textarea><span class="msg" id="a-err" hidden>Please write a short reason.</span></div>';
    }
    h += '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn ' + (action === "reject" ? "bad" : action === "return" ? "warn" : "good") + '" id="a-go">' + labels[action] + "</button></div></div>";
    sheet(h, function (el, close) {
      var pad = action === "approve" ? signaturePad(el.querySelector("#a-sig"), true) : null;
      var clr = el.querySelector("[data-sig-clear]");
      if (clr) clr.onclick = function () { pad.clear(); };
      el.querySelector("#a-go").onclick = function () {
        var note = (el.querySelector("#a-note") || {}).value || "";
        var data = { note: note.trim() };
        if ((action === "return" || action === "reject") && !data.note) {
          el.querySelector("#a-err").hidden = false;
          return;
        }
        if (action === "approve") {
          var amt = parseFloat(el.querySelector("#a-amount").value);
          if (isNaN(amt) || amt < 0) {
            toast("Enter the amount approved.");
            return;
          }
          if (pad.isEmpty()) {
            toast("Please sign to approve.");
            return;
          }
          data.amountApproved = Math.round(amt * 1000) / 1000;
          data.signature = pad.toDataURL();
        }
        if (action === "pay") data.reference = el.querySelector("#a-ref").value.trim();
        this.disabled = true;
        S.act(c, action, data).then(function () {
          close();
          toast({ verify: "Claim verified", approve: "Claim approved", pay: "Marked as paid", "return": "Returned to driver", reject: "Claim rejected" }[action]);
        }).catch(function (e) {
          toast(e.message);
        });
      };
    });
  }

  // ------------------------------------------------------------------ claim form (3 steps)

  function startDraft(id) {
    if (id) {
      var c = findClaim(id);
      if (!c) return false;
      st.draft = JSON.parse(JSON.stringify(c));
    } else {
      var u = st.user, d = new Date();
      var first = new Date(d.getFullYear(), d.getMonth(), 1);
      st.draft = {
        ownerUid: u.uid, driverName: u.name, employeeId: u.employeeId || "", department: u.department || "", vehicle: u.vehicle || "",
        periodFrom: new Date(first.getTime() - first.getTimezoneOffset() * 60000).toISOString().slice(0, 10), periodTo: today(),
        submissionDate: today(), receipts: [], declaration: false, driverSignature: "", status: "draft", history: []
      };
    }
    st.step = 1;
    return true;
  }

  function viewForm() {
    var d = st.draft;
    if (!d) return "";
    var steps = ["Details", "Receipts", "Review & sign"];
    var h = '<div class="spread"><h1>' + (d.id ? esc(d.claimNo || "Draft claim") : "New fuel claim") + '</h1><button class="link" data-act="save-draft">Save draft</button></div>' +
      '<div class="steps">' + steps.map(function (s, i) { return '<div class="' + (st.step === i + 1 ? "on" : st.step > i + 1 ? "done" : "") + '">' + (i + 1) + ". " + s + "</div>"; }).join("") + "</div>";
    if (d.status === "returned" && d.remarks) h += '<div class="banner warn" style="margin-bottom:14px"><b>Office note:</b> ' + esc(d.remarks) + "</div>";

    if (st.step === 1) {
      h += '<div class="card stack"><div class="eyebrow">A. Driver & submission details</div>' +
        '<div class="grid2">' + field("driverName", "Driver name", "text", d.driverName, 'data-draft="driverName" required') + field("employeeId", "Employee ID", "text", d.employeeId, 'data-draft="employeeId" required') + "</div>" +
        '<div class="grid2">' + field("vehicle", "Vehicle number", "text", d.vehicle, 'data-draft="vehicle" required placeholder="e.g. KWT 12-34567"') +
        selectField("department", "Department", C.departments, d.department).replace("<select ", '<select data-draft="department" ') + "</div>" +
        '<div class="grid2">' + field("periodFrom", "Period from", "date", d.periodFrom, 'data-draft="periodFrom" required') + field("periodTo", "Period to", "date", d.periodTo, 'data-draft="periodTo" required') + "</div>" +
        '<p class="sub" style="margin:0;font-size:13px">These come from your profile. Change them here if this claim is for a different vehicle.</p></div>' +
        '<div class="sticky-actions"><a class="btn" href="#/home">Cancel</a><button class="btn primary" data-act="step" data-to="2">Next: receipts</button></div>';
    } else if (st.step === 2) {
      h += '<div class="spread" style="margin-bottom:10px"><div class="eyebrow">B. Fuel receipt details</div><button class="btn small primary" data-act="add-receipt">' + ICON.plus + "Add receipt</button></div>" +
        receiptsBlock(d, true) + '<div style="height:10px"></div>' + totalsBar(d) +
        '<p class="sub" style="font-size:13px;margin-top:10px">Add every fuel receipt for ' + esc(fmtDate(d.periodFrom)) + " – " + esc(fmtDate(d.periodTo)) + ", with a clear photo of each one.</p>" +
        '<div class="sticky-actions"><button class="btn" data-act="step" data-to="1">Back</button><button class="btn primary" data-act="step" data-to="3">Next: review</button></div>';
    } else {
      var t = S.totals(d.receipts);
      h += '<div class="card stack"><div class="eyebrow">C. Submission summary</div><div class="kv">' +
        kvp("Driver", d.driverName) + kvp("Vehicle", d.vehicle) + kvp("Period", fmtDate(d.periodFrom) + " – " + fmtDate(d.periodTo)) +
        kvp("Number of receipts", String(t.count)) + kvp("Total litres", lit(t.litres)) + kvp("Total amount", kd(t.amount) + " KD") + "</div></div>" +
        '<div class="card stack" style="margin-top:14px"><div class="eyebrow">D. Driver declaration</div>' +
        '<label class="check"><input type="checkbox" id="decl" ' + (d.declaration ? "checked" : "") + '><span>I confirm that all fuel receipts listed above relate to the company vehicle and that the information provided is correct. All original receipts are attached.</span></label>' +
        '<div class="field"><label>Driver signature</label>' + (d.driverSignature ? '<img class="sig-img" alt="Your signature" src="' + esc(d.driverSignature) + '"><button type="button" class="link" data-act="resign">Sign again</button>' :
          '<div class="sig" id="d-sig"><canvas></canvas><div class="base"></div><div class="ph">Sign here with your finger</div></div><button type="button" class="link" data-act="sig-clear">Clear signature</button>') + "</div></div>" +
        '<div id="submit-msg" class="banner bad" style="margin-top:14px" hidden></div>' +
        '<div class="sticky-actions"><button class="btn" data-act="step" data-to="2">Back</button><button class="btn primary" data-act="submit-claim">' + (LOCAL ? (d.status === "submitted" ? "Save changes" : "Finish claim") : "Submit claim") + "</button></div>";
    }
    return h;
  }

  var draftPad = null;

  function readStep1() {
    document.querySelectorAll("[data-draft]").forEach(function (el) { st.draft[el.getAttribute("data-draft")] = el.value.trim(); });
  }

  function checkStep1() {
    var d = st.draft, bad = [];
    ["driverName", "employeeId", "vehicle", "department", "periodFrom", "periodTo"].forEach(function (k) { if (!d[k]) bad.push(k); });
    if (d.periodFrom && d.periodTo && d.periodFrom > d.periodTo) bad.push("periodTo");
    document.querySelectorAll(".field").forEach(function (f) {
      f.classList.toggle("err", bad.indexOf(f.getAttribute("data-f")) >= 0);
    });
    if (bad.length) toast(bad.indexOf("periodTo") >= 0 && d.periodTo ? "\"Period to\" must be after \"Period from\"." : "Please fill in the highlighted fields.");
    return !bad.length;
  }

  function persistDraft(quiet) {
    var d = st.draft;
    var p = d.claimNo ? Promise.resolve(d.claimNo) : S.newClaimNo();
    return p.then(function (no) {
      d.claimNo = no;
      return S.saveClaim(d);
    }).then(function (saved) {
      st.draft.id = saved.id;
      if (!quiet) toast("Draft saved");
      return saved;
    });
  }

  function receiptSheet(index) {
    var d = st.draft;
    var r = index >= 0 ? JSON.parse(JSON.stringify(d.receipts[index])) : { date: today(), station: "", odometer: "", litres: "", amount: "", photoId: "" };
    var stations = {};
    st.mine.concat([d]).forEach(function (c) { (c.receipts || []).forEach(function (x) { if (x.station) stations[x.station] = 1; }); });
    var newPhoto = null;
    var h = "<h2>" + (index >= 0 ? "Receipt " + (index + 1) : "Add receipt") + "</h2><div class=\"stack\">" +
      '<div class="photo-pick"><span id="r-prev">' + (r.photoId ? '<img alt="Receipt photo" id="r-img">' : '<span class="ph">' + ICON.camera + "</span>") + '</span><div class="grow"><b>Receipt photo</b><div class="hint" style="font-size:12.5px;color:var(--muted)">Lay the receipt flat in good light.</div>' +
      '<div class="row" style="margin-top:8px"><label class="btn small primary">' + ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" id="r-cam" hidden></label><label class="btn small">Choose<input type="file" accept="image/*" id="r-file" hidden></label></div></div></div>' +
      '<div class="grid2">' + field("r-date", "Fuel date", "date", r.date, 'max="' + today() + '"') + field("r-odo", "Odometer (km)", "number", r.odometer, 'inputmode="numeric" min="0" step="1"') + "</div>" +
      '<div class="field" data-f="r-station"><label for="f-r-station">Fuel station</label><input id="f-r-station" list="stations" value="' + esc(r.station) + '" placeholder="e.g. KNPC Salmiya"><datalist id="stations">' +
      Object.keys(stations).map(function (s) { return '<option value="' + esc(s) + '">'; }).join("") + "</datalist></div>" +
      '<div class="grid2">' + field("r-litres", "Litres", "number", r.litres, 'inputmode="decimal" min="0" step="0.01"') + field("r-amount", "Amount (KD)", "number", r.amount, 'inputmode="decimal" min="0" step="0.001"') + "</div>" +
      '<div class="hint" id="r-ppl" style="font-size:13px;color:var(--muted)"></div><div id="r-msg" class="banner bad" hidden></div>' +
      '<div class="btn-row">' + (index >= 0 ? '<button class="btn bad" id="r-del">Remove</button>' : '<button class="btn" data-close>Cancel</button>') + '<button class="btn primary" id="r-save">Save receipt</button></div></div>';
    sheet(h, function (el, close) {
      if (r.photoId) getPhoto(d.id, r.photoId).then(function (src) { var i = el.querySelector("#r-img"); if (i && src) i.src = src; });
      function ppl() {
        var l = parseFloat(el.querySelector("#f-r-litres").value), a = parseFloat(el.querySelector("#f-r-amount").value);
        el.querySelector("#r-ppl").textContent = l > 0 && a > 0 ? "Price: " + (a / l).toFixed(3) + " KD per litre" : "";
      }
      el.addEventListener("input", ppl);
      ppl();
      function onFile(e) {
        var f = e.target.files && e.target.files[0];
        if (!f) return;
        compressImage(f).then(function (data) {
          newPhoto = data;
          el.querySelector("#r-prev").innerHTML = '<img alt="Receipt photo" src="' + data + '">';
        }).catch(function (err) { toast(err.message); });
      }
      el.querySelector("#r-cam").onchange = onFile;
      el.querySelector("#r-file").onchange = onFile;
      var del = el.querySelector("#r-del");
      if (del) del.onclick = function () {
        d.receipts.splice(index, 1);
        close();
        persistDraft(true).then(route);
      };
      el.querySelector("#r-save").onclick = function () {
        var btn = this;
        r.date = el.querySelector("#f-r-date").value;
        r.station = el.querySelector("#f-r-station").value.trim();
        r.odometer = el.querySelector("#f-r-odo").value ? Math.round(Number(el.querySelector("#f-r-odo").value)) : "";
        r.litres = el.querySelector("#f-r-litres").value ? Math.round(Number(el.querySelector("#f-r-litres").value) * 100) / 100 : "";
        r.amount = el.querySelector("#f-r-amount").value ? Math.round(Number(el.querySelector("#f-r-amount").value) * 1000) / 1000 : "";
        var miss = [];
        if (!r.date) miss.push("fuel date");
        if (!r.station) miss.push("fuel station");
        if (!(r.litres > 0)) miss.push("litres");
        if (!(r.amount > 0)) miss.push("amount");
        if (!newPhoto && !r.photoId) miss.push("receipt photo");
        if (miss.length) {
          var m = el.querySelector("#r-msg");
          m.hidden = false;
          m.textContent = "Please add the " + miss.join(", ") + ".";
          return;
        }
        btn.disabled = true;
        btn.textContent = "Saving…";
        var ready = d.id ? Promise.resolve() : persistDraft(true);
        ready.then(function () {
          return newPhoto ? S.savePhoto(d.id, newPhoto).then(function (pid) { st.photoCache[pid] = newPhoto; r.photoId = pid; }) : null;
        }).then(function () {
          if (!r.id) r.id = "r" + Date.now().toString(36);
          if (index >= 0) d.receipts[index] = r;
          else d.receipts.push(r);
          d.receipts.sort(function (a, b) { return (a.date || "").localeCompare(b.date || ""); });
          return persistDraft(true);
        }).then(function () {
          close();
          toast("Receipt saved");
          route();
        }).catch(function (e) {
          btn.disabled = false;
          btn.textContent = "Save receipt";
          toast(e.message);
        });
      };
    });
  }

  function submitDraft() {
    var d = st.draft, msg = document.getElementById("submit-msg"), problems = [];
    d.declaration = document.getElementById("decl").checked;
    if (draftPad && !draftPad.isEmpty()) d.driverSignature = draftPad.toDataURL();
    if (!d.receipts.length) problems.push("Add at least one fuel receipt.");
    d.receipts.forEach(function (r, i) { if (!r.photoId) problems.push("Receipt " + (i + 1) + " has no photo."); });
    if (!d.declaration) problems.push("Tick the declaration to confirm.");
    if (!d.driverSignature) problems.push("Sign in the signature box.");
    if (problems.length) {
      msg.hidden = false;
      msg.innerHTML = problems.map(esc).join("<br>");
      return;
    }
    var btn = document.querySelector('[data-act="submit-claim"]');
    btn.disabled = true;
    btn.textContent = "Submitting…";
    var already = d.status === "submitted";
    if (!already) d.submissionDate = today();
    persistDraft(true).then(function (saved) {
      return already ? saved : S.act(saved, "submit", {});
    }).then(function (c) {
      st.draft = null;
      st.justFinished = LOCAL ? c.id : null;
      toast(LOCAL ? (already ? "Claim updated" : "Claim finished") : "Claim submitted for approval");
      go("#/claim/" + c.id);
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = LOCAL ? "Finish claim" : "Submit claim";
      toast(e.message);
    });
  }

  // ------------------------------------------------------------------ office dashboard

  function officeQueue() {
    var r = st.user.role;
    return {
      verify: st.all.filter(function (c) { return c.status === "submitted"; }),
      approve: st.all.filter(function (c) { return c.status === "verified"; }),
      pay: st.all.filter(function (c) { return c.status === "approved"; }),
      mine: st.all.filter(function (c) {
        return (c.status === "submitted" && (r === "verifier" || r === "admin")) ||
          (c.status === "verified" && (r === "approver" || r === "admin")) ||
          (c.status === "approved" && (r === "approver" || r === "admin"));
      })
    };
  }

  function filteredAll() {
    var f = st.filter, q = f.q.toLowerCase();
    return st.all.filter(function (c) {
      if (f.status !== "all" && c.status !== f.status) return false;
      if (f.month !== "all" && monthKey(c) !== f.month) return false;
      if (f.driver !== "all" && c.ownerUid !== f.driver) return false;
      if (q && (c.driverName + " " + c.claimNo + " " + c.vehicle + " " + c.employeeId).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }

  function chart(claims) {
    var months = [], d = new Date();
    for (var i = 5; i >= 0; i--) {
      var m = new Date(d.getFullYear(), d.getMonth() - i, 1);
      months.push(m.getFullYear() + "-" + ("0" + (m.getMonth() + 1)).slice(-2));
    }
    var sub = {}, paid = {};
    claims.forEach(function (c) {
      var k = monthKey(c);
      sub[k] = (sub[k] || 0) + (c.totals ? c.totals.amount : 0);
      if (c.status === "approved" || c.status === "paid") paid[k] = (paid[k] || 0) + amountOf(c);
    });
    var max = Math.max.apply(null, months.map(function (k) { return sub[k] || 0; }).concat([1]));
    var nice = Math.pow(10, Math.floor(Math.log10(max)));
    max = Math.ceil(max / nice) * nice;
    var W = 600, H = 220, L = 46, B = 28, T = 12, cw = (W - L - 8) / 6;
    var s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Fuel claims by month, last 6 months">';
    for (var g = 0; g <= 4; g++) {
      var y = T + (H - T - B) * g / 4, v = max * (1 - g / 4);
      s += '<line x1="' + L + '" x2="' + (W - 4) + '" y1="' + y + '" y2="' + y + '" stroke="var(--line)" stroke-width="1"/>' +
        '<text x="' + (L - 6) + '" y="' + (y + 4) + '" text-anchor="end" font-size="11" fill="var(--muted)">' + (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + "</text>";
    }
    months.forEach(function (k, i) {
      var x = L + i * cw + cw * 0.18, bw = cw * 0.3;
      var h1 = (H - T - B) * (sub[k] || 0) / max, h2 = (H - T - B) * (paid[k] || 0) / max;
      s += '<rect x="' + x + '" y="' + (H - B - h1) + '" width="' + bw + '" height="' + h1 + '" rx="3" fill="var(--brand)"><title>' + monthLabel(k) + ": " + kd(sub[k] || 0) + " KD submitted</title></rect>";
      s += '<rect x="' + (x + bw + 3) + '" y="' + (H - B - h2) + '" width="' + bw + '" height="' + h2 + '" rx="3" fill="var(--good)"><title>' + monthLabel(k) + ": " + kd(paid[k] || 0) + " KD approved</title></rect>";
      s += '<text x="' + (L + i * cw + cw / 2) + '" y="' + (H - 9) + '" text-anchor="middle" font-size="11.5" fill="var(--muted)">' + esc(monthLabel(k).split(" ")[0]) + "</text>";
    });
    return '<div class="chart">' + s + '</svg><div class="legend"><span><i style="background:var(--brand)"></i>Submitted (KD)</span><span><i style="background:var(--good)"></i>Approved & paid (KD)</span></div></div>';
  }

  function viewOffice() {
    if (!isStaff()) return '<div class="card empty"><b>Office only</b>This page is for verifiers, approvers and administrators.</div>';
    var q = officeQueue(), month = monthOf(today());
    var paidMonth = st.all.filter(function (c) { return c.status === "paid" && c.paidAt && dateOf(c.paidAt).slice(0, 7) === month; });
    var h = '<h1>Office dashboard</h1><p class="sub">All fuel claims from staff · ' + plural(st.all.length, "claim") + " in total</p>";
    if (st.allError) h += '<div class="banner bad" style="margin-bottom:14px">' + esc(st.allError) + "</div>";
    h += '<div class="kpis">' +
      kpi("To verify", q.verify.length, "", kd(sum(q.verify)) + " KD", true) +
      kpi("To approve", q.approve.length, "", kd(sum(q.approve)) + " KD", true) +
      kpi("Approved, unpaid", kd(sum(q.pay)), "KD", plural(q.pay.length, "claim")) +
      kpi("Paid this month", kd(sum(paidMonth)), "KD", plural(paidMonth.length, "claim")) + "</div>";

    var tabs = [["queue", "My queue (" + q.mine.length + ")"], ["all", "All claims"], ["drivers", "By driver"], ["trend", "Trend"]];
    h += '<div class="chips" style="margin:18px 0 12px">' + tabs.map(function (t) { return '<button class="chip' + (st.officeTab === t[0] ? " on" : "") + '" data-act="office-tab" data-v="' + t[0] + '">' + t[1] + "</button>"; }).join("") + "</div>";

    if (st.officeTab === "queue") {
      h += q.mine.length ? '<div class="card flush list">' + q.mine.map(function (c) { return claimItem(c, true); }).join("") + "</div>"
        : '<div class="card empty"><b>All caught up</b>No claims are waiting for you.</div>';
    } else if (st.officeTab === "all") {
      var months = {}, drivers = {};
      st.all.forEach(function (c) { months[monthKey(c)] = 1; drivers[c.ownerUid] = c.driverName; });
      var f = st.filter;
      h += '<div class="card stack" style="margin-bottom:12px"><div class="grid3">' +
        '<div class="field"><label for="of-status">Status</label><select id="of-status" data-filter="status"><option value="all">All</option>' +
        Object.keys(S.STATUS).filter(function (k) { return k !== "draft"; }).map(function (k) { return '<option value="' + k + '"' + (f.status === k ? " selected" : "") + ">" + S.STATUS[k].label + "</option>"; }).join("") + "</select></div>" +
        '<div class="field"><label for="of-month">Month</label><select id="of-month" data-filter="month"><option value="all">All months</option>' +
        Object.keys(months).sort().reverse().map(function (k) { return '<option value="' + k + '"' + (f.month === k ? " selected" : "") + ">" + esc(monthLabel(k)) + "</option>"; }).join("") + "</select></div>" +
        '<div class="field"><label for="of-driver">Driver</label><select id="of-driver" data-filter="driver"><option value="all">All drivers</option>' +
        Object.keys(drivers).map(function (k) { return '<option value="' + esc(k) + '"' + (f.driver === k ? " selected" : "") + ">" + esc(drivers[k]) + "</option>"; }).join("") + "</select></div></div>" +
        '<div class="field"><label for="of-q">Search</label><input id="of-q" data-filter="q" type="search" placeholder="Name, claim number, vehicle…" value="' + esc(f.q) + '"></div></div>';
      var list = filteredAll();
      h += '<div class="spread" style="margin-bottom:8px"><span class="sub" style="margin:0">' + plural(list.length, "claim") + " · " + kd(sum(list, function (c) { return c.totals ? c.totals.amount : 0; })) + ' KD submitted</span><button class="btn small" data-act="csv">' + ICON.pdf + "Export Excel (CSV)</button></div>";
      h += list.length ? '<div class="card flush list">' + list.map(function (c) { return claimItem(c, true); }).join("") + "</div>" : '<div class="card empty"><b>No matching claims</b>Try other filters.</div>';
    } else if (st.officeTab === "drivers") {
      var by = {};
      st.all.forEach(function (c) {
        if (c.status === "rejected") return;
        var b = by[c.ownerUid] = by[c.ownerUid] || { name: c.driverName, vehicle: c.vehicle, claims: 0, litres: 0, amount: 0, paid: 0, receipts: [] };
        b.claims++;
        b.litres += c.totals ? c.totals.litres : 0;
        b.amount += c.totals ? c.totals.amount : 0;
        if (c.status === "paid") b.paid += amountOf(c);
        b.receipts = b.receipts.concat(c.receipts || []);
      });
      var rows = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.amount - a.amount; });
      h += '<div class="card flush table-wrap"><table><thead><tr><th>Driver</th><th>Vehicle</th><th class="r">Claims</th><th class="r">Litres</th><th class="r">Submitted KD</th><th class="r">Paid KD</th><th class="r">km/L</th></tr></thead><tbody>' +
        rows.map(function (b) {
          var e = efficiency(b.receipts);
          return "<tr><td>" + esc(b.name) + "</td><td>" + esc(b.vehicle) + '</td><td class="r">' + b.claims + '</td><td class="r">' + lit(b.litres) + '</td><td class="r">' + kd(b.amount) + '</td><td class="r">' + kd(b.paid) + '</td><td class="r">' + (e ? e.kmpl.toFixed(1) : "—") + "</td></tr>";
        }).join("") + "</tbody></table></div>" + (rows.length ? "" : '<div class="card empty"><b>No data yet</b></div>');
    } else {
      h += '<div class="card">' + chart(st.all.filter(function (c) { return c.status !== "rejected"; })) + "</div>";
    }
    return h;
  }

  function exportCsv() {
    var list = filteredAll();
    var head = ["Claim No", "Driver", "Employee ID", "Vehicle", "Department", "Period From", "Period To", "Submission Date", "Receipts", "Litres", "Amount KD", "Approved KD", "Status", "Verified By", "Approved By", "Paid On", "Payment Ref", "Remarks"];
    var rows = list.map(function (c) {
      return [c.claimNo, c.driverName, c.employeeId, c.vehicle, c.department, c.periodFrom, c.periodTo, c.submissionDate,
        c.totals.count, lit(c.totals.litres), kd(c.totals.amount), c.amountApproved !== undefined && c.amountApproved !== null ? kd(c.amountApproved) : "",
        (S.STATUS[c.status] || {}).label, c.verifiedBy || "", c.approvedBy || "", c.paidAt ? dateOf(c.paidAt) : "", c.paidRef || "", c.remarks || ""];
    });
    var csv = [head].concat(rows).map(function (r) {
      return r.map(function (v) {
        v = String(v === undefined || v === null ? "" : v);
        if (/^[=+\-@]/.test(v)) v = "'" + v;
        return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      }).join(",");
    }).join("\r\n");
    saveFile(new Blob(["﻿" + csv], { type: "text/csv" }), "Fuel claims " + today() + ".csv");
  }

  // ------------------------------------------------------------------ staff (admin)

  /** People row for an admin who isn't EZ Management: everything shown, nothing changeable. */
  function lockRow(html) {
    return html.replace(/<(select|input)(?=\s)/g, "<$1 disabled").replace(canAllow() ? /<button[^>]*data-act="(toggle-active|delete-user)"[^>]*>[\s\S]*?<\/button>/g : /<button[^>]*data-act="(allow-user|toggle-active|delete-user)"[^>]*>[\s\S]*?<\/button>/g, "");
  }

  /** CEO and HR are managers with the CEO / HR tick; the People list shows them as their own choices. */
  function roleKey(u) {
    var r = u.role || "driver";
    if (r === "admin" && u.ceo === true) return "ceo";
    if (r === "manager" && u.hr === true) return "hr";
    if (r === "driver" && u.tl === true) return "tl"; // 7.16.26 Team Leader = staff + tl tick (and the warehouse / schedule ticks)
    return r;
  }
  function roleName(r) { return r === "ceo" ? "CEO" : r === "hr" ? "HR" : r === "tl" ? "Team Leader" : S.ROLE_LABELS[r] || r; }
  function roleOf(u) { return u ? roleName(roleKey(u)) : ""; }

  /** 8.6.2 People: who EZ Management are; the main EZ Management account adds / removes second EZ Management accounts (admins only). */
  function coOwnerBox() {
    var o = st.owner || {}, co = o.co || [], name = function (uid) { var u = st.users.filter(function (x) { return x.uid === uid; })[0]; return u ? u.name || u.email : (o.coNames || {})[uid] || "?"; };
    var h = '<div class="card stack" style="margin-bottom:12px;border-left:4px solid var(--brand)"><b>🔒 EZ Management – only they change people\'s access and settings</b>' +
      '<div class="sub" style="margin:0">👑 ' + esc(name(o.uid)) + " (main EZ Management account)" + co.map(function (u) { return '<br>👑 ' + esc(name(u)) + " (second EZ Management account)" + (isMainOwner() ? ' <button class="link bad-link" data-act="co-del" data-uid="' + esc(u) + '">Remove</button>' : ""); }).join("") + "</div>";
    if (isMainOwner() && co.length < 3) h += '<button class="btn small" data-act="co-add" style="align-self:flex-start">👑 Add a second EZ Management account</button>';
    else if (!isMainOwner()) h += '<div class="sub" style="margin:0;font-size:12.5px">You have every EZ Management option. Only the main EZ Management account adds or removes EZ Management accounts.</div>';
    return h + "</div>";
  }
  function coOwnerSet(co, toastMsg) {
    var names = {};
    co.forEach(function (uid) { var u = st.users.filter(function (x) { return x.uid === uid; })[0]; if (u) names[uid] = u.name || u.email || ""; });
    return S.setCoOwners(co, names).then(function () { toast(toastMsg); }).catch(function (x) {
      toast(/permission/i.test(x.message) ? "The new Firebase rules are not published yet – publish them first." : x.message);
    });
  }

  function viewUsers() {
    if (!isAdmin()) return '<div class="card empty"><b>Admin only</b></div>';
    var order = function (u) { return u.pending && u.active === false ? 0 : u.active === false ? 2 : 1; };
    var users = st.users.slice().sort(function (a, b) { return order(a) - order(b) || (a.name || "").localeCompare(b.name || ""); });
    var offCount = st.users.filter(function (x) { return x.active === false && !x.pending; }).length, lock = !canPeople();
    var ownerNote = !st.owner ? '<div class="banner info stack" style="margin-bottom:12px"><div><b>Who may change people\'s access?</b> Right now every admin can. Make yourself EZ Management and only you can change roles, Allow / Turn on / Turn off, fuel allowance, live location, warehouse and sales, shifts and leave days. Other admins can still see them.</div>' +
        '<button class="btn small primary" data-act="claim-owner" style="align-self:flex-start">Make me EZ Management</button></div>'
      : isOwnerUid(st.user.uid) ? coOwnerBox()
      : '<div class="banner warn" style="margin-bottom:12px">🔒 Only EZ Management can change people\'s access and settings. You can see them here.</div>';
    var h = ownerNote + (offCount > 1 && !lock ? '<div class="banner warn spread" style="margin-bottom:12px"><span>' + plural(offCount, "account") + ' turned off.</span><button class="btn small primary" data-act="all-on">Turn everyone back on</button></div>' : "") +
      '<div class="spread"><h1>People</h1><a class="btn small" href="#/settings">Company settings</a></div>' + masterBar() + '<p class="sub">Everyone who has created an account. New accounts can\'t use the app until you allow them. Choose each person\'s role and shift here. Tick Fuel allowance only for people who claim fuel; everyone else uses attendance only.</p><div class="card flush list people">';
    h += users.map(function (u) {
      var me = u.uid === st.user.uid, state = u.pending && u.active === false ? '<span class="status warn">Waiting to be allowed</span>'
        : u.active === false ? '<span class="status bad">Turned off</span>' + (u.offBy ? ' <span class="sub" style="margin:0;font-size:12px">by ' + esc(u.offBy) + (u.offAt ? ", " + esc(new Date(u.offAt).toLocaleString()) : "") + "</span>" : "") : '<span class="status good">Allowed</span>';
      if (u.deleteRequested && !me) state += ' <span class="status bad">Asked to delete account</span>' + (canDel(u) ? ' <button class="btn small bad" data-act="delete-user" data-uid="' + esc(u.uid) + '">Delete account</button>' : "");
      var cur = roleKey(u);
      var pick = me ? "" : '<select aria-label="Role for ' + esc(u.name) + '" data-role="' + esc(u.uid) + '">' + (LOCAL ? S.ROLES : ["driver", "tl"].concat(S.ROLES.slice(1), ["ceo", "hr"])).map(function (r) {
        return '<option value="' + r + '"' + (cur === r ? " selected" : "") + ">" + esc(roleName(r)) + "</option>";
      }).join("") + "</select>";
      var btn = me ? "" : u.pending && u.active === false ? '<button class="btn small good" data-act="allow-user" data-uid="' + esc(u.uid) + '">Allow</button>'
        : '<button class="link" data-act="toggle-active" data-uid="' + esc(u.uid) + '">' + (u.active === false ? "Turn on" : "Turn off") + "</button>";
      if (canDel(u)) btn += ' <button class="link bad-link" data-act="delete-user" data-uid="' + esc(u.uid) + '">🗑 Delete</button>';
      var shiftPick = '<select aria-label="Shift for ' + esc(u.name) + '" data-shift="' + esc(u.uid) + '">' + tcfg().shifts.map(function (sh) {
        return '<option value="' + esc(sh.id) + '"' + (shiftOf(u).id === sh.id ? " selected" : "") + ">" + esc(shiftLabel(sh)) + "</option>";
      }).join("") + "</select>";
      var fuelTog = '<label class="fuel-tog"><input type="checkbox" data-fuel="' + esc(u.uid) + '"' + (hasFuel(u) ? " checked" : "") + "> Fuel allowance</label>";
      var trackTog = hasTrack(u) ? '<label class="fuel-tog" title="Everyone shares their location while clocked in"><input type="checkbox" checked disabled> Live location on duty (everyone)</label>' : "";
      // supervisors, managers and the admin always have the warehouse (IN/OUT, dashboard, reports); staff only when ticked
      var whTog = ["supervisor", "manager", "admin"].indexOf(u.role) < 0
        ? '<label class="fuel-tog"><input type="checkbox" data-whtog="' + esc(u.uid) + '"' + (u.wh === true ? " checked" : "") + "> Warehouse IN/OUT</label>"
        : '<label class="fuel-tog" title="Supervisors and managers always have the warehouse"><input type="checkbox" checked disabled> Warehouse IN/OUT (included)</label>';
      var salesTog = ["manager", "admin"].indexOf(u.role) < 0
        ? '<label class="fuel-tog"><input type="checkbox" data-salestog="' + esc(u.uid) + '"' + (u.sales === true ? " checked" : "") + "> Sales / inquiries</label>"
        : '<label class="fuel-tog" title="Managers and the admin always have inquiries"><input type="checkbox" checked disabled> Sales / inquiries (included)</label>';
      var office = ["supervisor", "manager", "admin"].indexOf(u.role) >= 0;
      var ceoTog = office ? '<label class="fuel-tog"><input type="checkbox" data-flag="ceo" data-uid="' + esc(u.uid) + '"' + (u.ceo === true ? " checked" : "") + "> CEO – approves overtime</label>" : "";
      var hrTog = office ? '<label class="fuel-tog"><input type="checkbox" data-flag="hr" data-uid="' + esc(u.uid) + '"' + (u.hr === true ? " checked" : "") + "> HR – final approval of overtime, Hours & OT report</label>" : "";
      var monTog = office ? '<label class="fuel-tog" title="Watches the staff: clocks in, but not in staff pickers or the team list, number hidden"><input type="checkbox" data-flag="monitor" data-uid="' + esc(u.uid) + '"' + (isMgmt(u) ? " checked" : "") + (u.ceo === true ? " disabled" : "") + "> 👔 Management – monitors only" + (u.ceo === true ? " (CEO)" : "") + "</label>" : "";
      var invTog = false && office && !(u.ceo === true) ? // 8.7.31: Stock is for everyone – the tick is gone
        '<label class="fuel-tog" title="More → Stock: remaining stock by customer and warehouse, PDF and Excel (EZ Management and the CEO always have it)"><input type="checkbox" data-flag="inv" data-uid="' + esc(u.uid) + '"' + (u.inv === true ? " checked" : "") + "> 📦 Stock reports</label>" : "";
      var sheetTog = u.role === "admin" ? '<label class="fuel-tog" title="May add or change the Google Sheet link on the Operations schedule card"><input type="checkbox" data-flag="sheet" data-uid="' + esc(u.uid) + '"' + (u.sheet === true ? " checked" : "") + "> 📊 Changes the schedule sheet link</label>" : "";
      var genTog = !office ? '<label class="fuel-tog" title="Logs the generator running hours and diesel each day (the office always can)"><input type="checkbox" data-flag="gen" data-uid="' + esc(u.uid) + '"' + (u.gen === true ? " checked" : "") + "> ⚡ Generator log</label>" : "";
      var updTog = '<label class="fuel-tog" title="Always gets the newest app version straight away (Android)"><input type="checkbox" data-updtog="' + esc(u.uid) + '"' + (u.upd === true ? " checked" : "") + "> Early app updates</label>";
      var empId = '<input class="emp-id" aria-label="Employee ID for ' + esc(u.name) + '" placeholder="Employee ID" data-empid="' + esc(u.uid) + '" value="' + esc(u.employeeId || "") + '" maxlength="20">';
      var pwBtn = canSetPw(u) ? '<button class="btn small" data-act="pw-help" data-uid="' + esc(u.uid) + '">🔑 Password</button>' : "";
      var schTog = false && u.ceo !== true ? // 8.7.30: only the responsible person works on an order – the tick is gone
        '<label class="fuel-tog" title="Starts and finishes any schedule operation (otherwise only the responsible person and the person who booked it can)"><input type="checkbox" data-flag="schedop" data-uid="' + esc(u.uid) + '"' + (u.schedop === true ? " checked" : "") + "> 🗓️ Updates the schedule</label>" : "";
      var clkTog = u.ceo === true && !isMainOwnerU(u) ? '<label class="fuel-tog" title="The CEO normally only monitors; tick to let them clock in / out like everyone"><input type="checkbox" data-flag="clockOn" data-uid="' + esc(u.uid) + '"' + (u.clockOn === true ? " checked" : "") + "> ⏱ Clocks in / out (CEO)</label>" : "";
      // 8.9.12 (owner): Move goods + warehouse reports = supervisors and above, and staff EZ Management ticks here
      // 8.9.13 (owner): only the people EZ Management ticks – any role, supervisors and above too; EZ Management always can
      var mvTog = !isOwnerUid(u.uid) ? '<label class="fuel-tog" title="Move goods between shelves / warehouses, customer stock and warehouse reports – only people you tick"><input type="checkbox" data-flag="mvgo" data-uid="' + esc(u.uid) + '"' + (u.mvgo === true ? " checked" : "") + "> ⇄ Move goods &amp; warehouse reports</label>" : "";
      var joTog = !isOwnerUid(u.uid) ? '<label class="fuel-tog" title="Opens job orders (2PL / 3PL, how they are charged) and adds them to goods notes – never sees prices"><input type="checkbox" data-flag="jobop" data-uid="' + esc(u.uid) + '"' + (u.jobop === true ? " checked" : "") + "> 📑 Opens job orders</label>" : "";
      btn = empId + pick + shiftPick + clkTog + fuelTog + trackTog + whTog + salesTog + ceoTog + hrTog + monTog + invTog + sheetTog + genTog + mvTog + joTog + schTog + updTog + btn;
      var contact = [u.phone && showPhoneOf(u) ? "📞 " + esc(u.phone) + contactBtns(u.phone) : "", u.civilId ? "Civil ID " + esc(u.civilId) : "", u.nationality ? esc(u.nationality) : "",
        u.emergencyPhone ? "Emergency: " + esc(u.emergencyName || "") + " " + esc(u.emergencyPhone) : ""].filter(Boolean).join(" · ");
      return '<div class="item"><a href="#/staff/' + esc(u.uid) + '" aria-label="Staff file">' + avatar(u) + '</a><div class="main"><b><a href="#/staff/' + esc(u.uid) + '" style="color:inherit">' + esc(u.name) + "</a>" + (me ? " (you)" : "") + "</b>" + (contact ? "<span>" + contact + "</span>" : "") + "<span>" + esc(u.email || "") +
        " · " + esc(u.employeeId || "no ID") + " · " + esc(u.vehicle || "no vehicle") + '</span></div><div class="side">' + state + (lock || (st.owner && !isMainOwner() && st.owner.uid === u.uid && !me) ? lockRow(btn) : btn) + pwBtn + "</div></div>";
    }).join("");
    return h + "</div>" + '<div class="card" style="margin-top:14px;font-size:13.5px"><b>Roles</b><br>' +
      "<b>Driver / Staff:</b> adds their own fuel bills and claims.<br>" +
      "<b>Supervisor:</b> also sees everyone's bills and claims, and verifies claims.<br>" +
      "<b>Manager:</b> also approves claims and marks them paid.<br>" +
      "<b>Admin:</b> everything in the office; EZ Management allows people and chooses roles.<br>" +
      "<b>CEO:</b> more than anyone except EZ Management: everything an admin does, approves overtime hours and amounts and gives the final approval. Only People and app updates stay with EZ Management.<br>" +
      "<b>👔 Management – monitors only:</b> EZ Management, the CEO and anyone ticked. They watch all staff activity: not in task / schedule pickers, the team list or the staff master file, and their number is not shown to anyone.<br>" +
      "<b>🕒 Clock in / out:</b> everyone except EZ Management and the CEO (they only monitor) – managers, admins and second EZ Management accounts too. <b>Managers and admins never get overtime</b>, however long they work (supervisors and staff do).<br>" +
      "<b>Regular shift:</b> fixed working time – they clock in and out, but never get overtime. Pick \"Regular\" as the person's shift (times in Company settings).<br>" +
      "<b>HR:</b> a manager who gives the final approval of CEO-approved overtime and gets the Hours & OT report (gets a notification when the CEO approves).<br>" +
      
      '<span class="sub" style="font-size:12.5px">Nobody can verify or approve their own claim.</span></div>';
  }

  // ------------------------------------------------------------------ profile

  function popupSetting() {
    if (window.EZAndroid) {
      return window.EZAndroid.startNotify ? "<div>New tasks, approvals, decisions and announcements pop up on this phone, also when the app is closed (checked about every 15 minutes).</div>" +
        '<button class="btn small" data-act="notif-test" style="align-self:flex-start">Check now</button>'
        : "<div>Update the " + esc(APP) + " app to get pop-ups on this phone.</div>";
    }
    if (C.vapidKey && isIOS() && !standalone()) return "<div>To get notifications on this iPhone even when the app is closed: open this page in <b>Safari</b> → Share → <b>Add to Home Screen</b>, open " + esc(APP) + " from the Home Screen, then turn notifications on here.</div>";
    if (canPush()) {
      if (Notification.permission === "granted") return "<div>✓ Notifications are on for this device: tasks, approvals and announcements arrive within seconds, even when " + esc(APP) + " is closed.</div>" +
        '<button class="btn small" data-act="push-on" style="align-self:flex-start">Refresh</button>';
      if (Notification.permission === "denied") return "<div>Notifications are blocked for this site. Allow them in the browser / phone settings, then come back here.</div>";
      return "<div>Get notifications within seconds on this device, even when " + esc(APP) + " is closed.</div>" +
        '<button class="btn small primary" data-act="push-on" style="align-self:flex-start">Turn on notifications</button>';
    }
    if (!canPopup()) return "<div>Pop-ups show inside the app while it is open. On iPhone, add the app to the Home Screen.</div>";
    if (Notification.permission === "granted") return "<div>✓ Pop-ups are on for this computer while " + esc(APP) + " is open (also in a background tab).</div>";
    if (Notification.permission === "denied") return "<div>Pop-ups are blocked in this browser. Allow notifications for this site in the browser settings (padlock next to the address).</div>";
    return "<div>Get a pop-up on this computer when something new comes in, while " + esc(APP) + " is open in a tab.</div>" +
      '<button class="btn small primary" data-act="notif-on" style="align-self:flex-start">Turn on pop-ups</button>';
  }

  /** Everyone in the team with their picture and mobile: one tap to call or WhatsApp. */
  function viewTeam() {
    var av = st.avatars || {}, ct = st.contacts || {}, ids = {};
    Object.keys(ct).forEach(function (k) { ids[k] = true; });
    if (canSeeStaff()) Object.keys(av).forEach(function (k) { ids[k] = true; });
    // the office also sees people who haven't opened the newest app yet (from People)
    (st.users || []).forEach(function (u) { if (!u.pending && u.active !== false && u.phone) ids[u.uid] = true; });
    var offIds = {};
    (st.users || []).forEach(function (u) { if (u.active === false || isMgmt(u)) offIds[u.uid] = true; }); // management is not in the team list
    var list = Object.keys(ids).filter(function (k) { return k !== st.user.uid && !offIds[k]; }).map(function (k) {
      var u = userById(k) || {}, a = av[k] || {}, c = ct[k] || {};
      return { uid: k, name: c.name || a.name || u.name || "", phone: c.phone || a.phone || u.phone || "", photo: canSeeStaff() ? a.photo || u.photo || "" : "" };
    }).filter(function (x) { return x.name; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var q = (st.teamQ || "").toLowerCase();
    var shown = q ? list.filter(function (x) { return (x.name + " " + x.phone).toLowerCase().indexOf(q) >= 0; }) : list;
    return '<h1>Team contacts</h1><p class="sub">Tap to call or open WhatsApp. Everyone adds their own number and photo on Profile.</p>' + masterBar() +
      '<div class="field" style="margin-bottom:12px"><input type="search" id="team-q" aria-label="Search" placeholder="Search name or number…" value="' + esc(st.teamQ || "") + '"></div>' +
      (shown.length ? '<div class="card flush list team">' + shown.map(function (x) {
        var open = canSeeStaff() ? ' data-href="#/staff/' + esc(x.uid) + '" role="link" tabindex="0" style="cursor:pointer"' : "";
        return '<div class="item"' + open + ">" + avatar(x) + '<div class="main"><b>' + esc(x.name) + (canSeeStaff() ? ' <span class="sub" style="display:inline;font-size:12px">· details ›</span>' : "") + "</b><span>" + (x.phone ? esc(x.phone) : "No number yet") + '</span></div><div class="side">' + contactBtns(x.phone) + "</div></div>";
      }).join("") + "</div>" : '<div class="card empty"><b>' + (list.length ? "Nobody found" : "No contacts yet") + "</b>People appear here once they add their mobile number on Profile.</div>");
  }

  /** Admins: the staff master file (everyone, all details) as PDF or Excel, saved or shared (WhatsApp …). */
  function masterBar() {
    if (!canSeeStaff()) return "";
    return '<div class="card stack" style="margin-bottom:14px"><div><b>📁 Staff master file</b><div class="sub" style="margin:0;font-size:13px">All staff (supervisors, managers, admins, HR – not management) with photo, contact, Civil ID, passport and all details.</div></div>' +
      '<div class="btn-row"><button class="btn small primary" data-act="master" data-kind="pdf">⬇ PDF</button><button class="btn small primary" data-act="master" data-kind="xlsx">⬇ Excel</button>' +
      '<button class="btn small wa" data-act="master" data-kind="pdf" data-share="1">Share PDF</button><button class="btn small wa" data-act="master" data-kind="xlsx" data-share="1">Share Excel</button></div></div>';
  }
  function staffMaster(kind, share) {
    if (!canSeeStaff()) return;
    var docs = window.EZDocs ? EZDocs.all() : [], av = st.avatars || {}, ct = st.contacts || {};
    var docOf = function (uid, type) { return docs.filter(function (x) { return x.ownerUid === uid && x.type === type; }).sort(function (a, b) { return (b.expiry || "").localeCompare(a.expiry || ""); })[0] || null; };
    var expired = function (x) { return !!(x && x.expiry && x.expiry < today()); };
    var people = staffOnly(st.users).filter(function (u) { return !u.pending && u.active !== false; })
      .sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    var rows = people.map(function (u) {
      var civ = docOf(u.uid, "Civil ID"), pas = docOf(u.uid, "Passport"), res = docOf(u.uid, "Residency (iqama)"), lic = docOf(u.uid, "Driving licence");
      var photo = (typeof u.photo === "string" && u.photo.indexOf("data:image/") === 0 && u.photo) || ((av[u.uid] || {}).photo || "");
      return { u: u, photo: photo, name: u.name || "", role: roleName(roleKey(u)), dept: u.department || "", empId: u.employeeId || "", phone: u.phone || (ct[u.uid] || {}).phone || "",
        email: u.email || "", nationality: u.nationality || "", shift: shiftLabel(shiftOf(u)), vehicle: u.vehicle || "", emergencyName: u.emergencyName || "", emergencyPhone: u.emergencyPhone || "",
        civil: civ ? civ.number || "" : "", civilExp: civ ? civ.expiry || "" : "", civilExpired: expired(civ), passport: pas ? pas.number || "" : "", passportExp: pas ? pas.expiry || "" : "", passportExpired: expired(pas),
        resExp: res ? res.expiry || "" : "", licExp: lic ? lic.expiry || "" : "", joined: u.createdAt ? dateOf(u.createdAt) : "",
        access: [hasFuel(u) ? "Fuel" : "", hasTrack(u) ? "Live location" : "", u.wh ? "Warehouse" : "", u.sales ? "Sales" : "", u.ceo ? "CEO" : "", u.hr ? "HR" : ""].filter(Boolean).join(", ") };
    });
    var fname = (C.companyName || "Staff") + " staff master file " + today();
    var out = function (blob, name) { return share ? shareFile(blob, name, "Staff master file") : saveFile(blob, name); };
    try {
      if (kind === "xlsx") {
        if (!window.EZBackup) { toast("Excel is not available"); return; }
        var head = ["No.", "Name", "Role", "Department", "Employee ID", "Mobile", "Email", "Nationality", "Shift", "Vehicle", "Emergency contact", "Emergency phone",
          "Civil ID no.", "Civil ID expiry", "Passport no.", "Passport expiry", "Residency expiry", "Driving licence expiry", "Access", "Joined"];
        var sheet1 = [head].concat(rows.map(function (r, i) {
          return [i + 1, r.name, r.role, r.dept, r.empId, r.phone, r.email, r.nationality, r.shift, r.vehicle, r.emergencyName, r.emergencyPhone, r.civil, r.civilExp, r.passport, r.passportExp, r.resExp, r.licExp, r.access, r.joined];
        }));
        var names = {}; people.forEach(function (u) { names[u.uid] = u.name; });
        var sheet2 = [["Who", "Document", "Number", "Issued", "Expires", "Status"]].concat(docs.filter(function (x) { return names[x.ownerUid]; })
          .sort(function (a, b) { return (names[a.ownerUid] || "").localeCompare(names[b.ownerUid] || "") || (a.type || "").localeCompare(b.type || ""); })
          .map(function (x) { return [names[x.ownerUid], x.type, x.number || "", x.issued || "", x.expiry || "", window.EZDocs ? EZDocs.state(x).text : ""]; }));
        out(EZBackup.xlsx([{ name: "Staff", rows: sheet1 }, { name: "Documents", rows: sheet2 }]), fname + ".xlsx");
      } else {
        out(P.buildStaffMaster({ label: fmtDate(today()), rows: rows }, C).output("blob"), fname + ".pdf");
      }
    } catch (x) { toast("Couldn't make the file: " + x.message); }
  }

  /** Tables wider than the screen scroll sideways; show "Swipe to see more" above them while there is more to see. */
  function markWideTables() {
    document.querySelectorAll("#main .table-wrap").forEach(function (w) {
      var prev = w.previousElementSibling, hint = prev && prev.classList && prev.classList.contains("swipe-hint") ? prev : null;
      var wide = w.scrollWidth > w.clientWidth + 4;
      w.classList.toggle("wide", wide);
      if (wide) w.classList.add("wt"); // 8.9.31: lets the PC page grow wider (CSS main:has(.wt)), kept so it never flickers
      var pc = window.matchMedia && matchMedia("(hover: hover) and (pointer: fine)").matches;
      if (wide && !hint) {
        hint = document.createElement("div");
        hint.className = "swipe-hint";
        // 8.9.31 (owner: "on the computer I can't move with the arrow keys"): PC gets ‹ › buttons and the ← → keys
        if (pc) hint.innerHTML = '<button type="button" class="tw-btn" data-tw="-1" aria-label="Scroll left">‹</button><span>Click the table, then use the ← → keys (or Shift + mouse wheel) to see all columns</span><button type="button" class="tw-btn" data-tw="1" aria-label="Scroll right">›</button>';
        else hint.textContent = "← Swipe the table to see all columns →";
        w.parentNode.insertBefore(hint, w);
        hint.querySelectorAll("[data-tw]").forEach(function (b) {
          b.addEventListener("click", function () { w.scrollBy({ left: Number(b.getAttribute("data-tw")) * Math.max(200, w.clientWidth * 0.6), behavior: "smooth" }); w.focus({ preventScroll: true }); });
        });
      } else if (!wide && hint) hint.remove();
      if (wide && !w.__swipe) {
        w.__swipe = true;
        var upd = function () { w.classList.toggle("at-end", w.scrollLeft + w.clientWidth >= w.scrollWidth - 4); w.classList.toggle("at-start", w.scrollLeft <= 4); };
        w.addEventListener("scroll", upd, { passive: true });
        upd();
        // keyboard: the table can take focus (click on it / Tab); ← → move sideways, Home / End jump to the first / last column
        w.setAttribute("tabindex", "0");
        w.addEventListener("keydown", function (ev) {
          var t = ev.target; if (t !== w && /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(t.tagName)) return;
          var k = ev.key, dx = k === "ArrowRight" ? 80 : k === "ArrowLeft" ? -80 : 0;
          if (k === "Home" || k === "End") { if (ev.ctrlKey) return; w.scrollTo({ left: k === "Home" ? 0 : w.scrollWidth, behavior: "smooth" }); ev.preventDefault(); return; }
          if (!dx) return;
          w.scrollBy({ left: dx * (ev.shiftKey ? 4 : 1) }); ev.preventDefault();
        });
        w.addEventListener("mousedown", function (ev) { if (!/^(INPUT|SELECT|TEXTAREA|BUTTON|A)$/.test(ev.target.tagName) && !ev.target.closest("button,a,input,select,textarea")) setTimeout(function () { w.focus({ preventScroll: true }); }, 0); });
      }
    });
  }
  window.addEventListener("resize", function () { markWideTables(); });

  /** 8.9.6 "since 08:10 · 9h 5m"; a clock-in from an earlier day shows its date and a red "not clocked out" warning. */
  function sinceTxt(e) {
    var t = "since " + (dateOf(e.inAt) !== today() ? new Date(e.inAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + " " : "") + clock(e.inAt) + " · " + hm((Date.now() - e.inAt) / 60000);
    return dateOf(e.inAt) !== today() || Date.now() - e.inAt > 16 * 3600000 ? t + ' · <em class="warnline">⚠ forgot to clock out?</em>' : t;
  }
  /** 8.9.3 long drop-down lists (customers, people, items …) get a 🔍 button: search by any words, tap to choose. */
  function searchSelects(root) {
    (root || document).querySelectorAll("select").forEach(function (sel) {
      if (sel.__ss || sel.multiple || sel.hasAttribute("data-nosearch")) return;
      var n = 0;
      for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value !== "") n++;
      if (n < 9 && !/customer|cust/i.test(sel.id + " " + sel.name)) return;
      if (n < 4) return;
      sel.__ss = true;
      var b = document.createElement("button");
      b.type = "button"; b.className = "ss-btn"; b.title = "Search the list"; b.setAttribute("aria-label", "Search the list");
      b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/></svg>';
      var par = sel.parentNode, cs = par && getComputedStyle(par), flex = cs && cs.display.indexOf("flex") >= 0 && cs.flexDirection.indexOf("column") < 0 && par.children.length > 1; // 8.9.171 beside the list, not under it
      if (flex) par.insertBefore(b, sel.nextSibling);
      else { var w = document.createElement("span"); w.className = "ss-wrap"; par.insertBefore(w, sel); w.appendChild(sel); w.appendChild(b); }
      b.addEventListener("click", function () { if (!sel.disabled) selectSearch(sel); });
      // 8.9.193 tapping the box itself opens the search list too (long type lists)
      if (sel.hasAttribute("data-ssbar") && !flex) { sel.style.pointerEvents = "none"; sel.tabIndex = -1; w.style.cursor = "pointer"; w.addEventListener("click", function (ev) { if (!b.contains(ev.target) && !sel.disabled) selectSearch(sel); }); }
    });
  }
  function selectSearch(sel) {
    var lab = sel.id && document.querySelector('label[for="' + sel.id + '"]'), title = lab ? lab.textContent.trim() : "Choose";
    var opts = [];
    for (var i = 0; i < sel.options.length; i++) { var o = sel.options[i]; if (o.value !== "" && !o.disabled) opts.push({ v: o.value, t: o.textContent, g: o.parentNode.tagName === "OPTGROUP" ? o.parentNode.label : "" }); }
    sheet('<h3 style="margin:0 0 8px">' + esc(title) + '</h3><div class="ss-qw"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/></svg><input type="search" class="ss-q" placeholder="Search…" autocomplete="off"></div><div class="ss-list"></div><button class="btn block" data-close style="margin-top:10px">Close</button>',
      function (el, close) {
        var q = el.querySelector(".ss-q"), list = el.querySelector(".ss-list");
        function draw() {
          var words = q.value.toLowerCase().split(/\s+/).filter(Boolean), out = [], shown = 0;
          opts.forEach(function (o, k) {
            var hay = (o.t + " " + o.g).toLowerCase();
            if (words.every(function (w) { return hay.indexOf(w) >= 0; }) && shown < 200) {
              shown++;
              out.push('<button type="button" class="ss-row' + (o.v === sel.value ? " on" : "") + '" data-k="' + k + '">' + esc(o.t) + (o.g ? ' <small>' + esc(o.g) + "</small>" : "") + "</button>");
            }
          });
          list.innerHTML = out.join("") || '<p class="muted" style="padding:10px">Nothing found</p>';
        }
        q.addEventListener("input", draw);
        list.addEventListener("click", function (e) {
          var r = e.target.closest(".ss-row"); if (!r) return;
          sel.value = opts[+r.getAttribute("data-k")].v;
          close();
          sel.dispatchEvent(new Event("input", { bubbles: true }));
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        });
        draw();
        setTimeout(function () { q.focus(); }, 50);
      });
  }

  /** Admins: help someone who forgot their password – reset email, or a temporary password shared on WhatsApp (needs the server). */
  function canSetPw(u) { return canSeeStaff() && u && u.uid !== st.user.uid && (u.role !== "admin" || canPeople()); }
  function pwSheet(uid) {
    var u = userById(uid);
    if (!canSetPw(u)) return;
    var tmp = "EZ" + Math.floor(1000 + Math.random() * 9000) + String.fromCharCode(97 + Math.floor(Math.random() * 26)) + String.fromCharCode(97 + Math.floor(Math.random() * 26));
    sheet('<h2 style="margin:0 0 6px">🔑 Password for ' + esc(u.name || "") + '</h2><p class="sub">' + esc(u.email || "") + "</p>" +
      '<div class="card stack" style="box-shadow:none"><b>1. Send a reset email</b><span class="sub" style="margin:0;font-size:13px">They get a link by email and choose a new password.</span>' +
      '<button class="btn" id="pw-mail"' + (u.email ? "" : " disabled") + '>Send reset email</button></div>' +
      '<div class="card stack" style="box-shadow:none;margin-top:10px"><b>2. Give a new password now (no email)</b><span class="sub" style="margin:0;font-size:13px">They sign in with it and must choose their own straight away.</span>' +
      field("tmppw", "Temporary password", "text", tmp, 'minlength="6" autocomplete="off"') + '<button class="btn primary" id="pw-set">Set password</button></div>' +
      '<div class="btn-row"><button class="btn" data-close>Close</button></div>', function (el, close) {
      el.querySelector("#pw-mail").onclick = function () {
        S.resetPassword(u.email).then(function () { close(); toast("Reset email sent to " + u.email); }).catch(function (x) { toast(x.message); });
      };
      el.querySelector("#pw-set").onclick = function () {
        var pw = el.querySelector("#f-tmppw").value.trim(), b = this;
        if (pw.length < 6) { toast("The password needs at least 6 characters."); return; }
        b.disabled = true; b.textContent = "Setting…";
        S.setUserPassword(uid, pw).then(function () {
          close();
          var msg = "Hello " + (u.name || "") + ", your " + APP + " password was reset.\nEmail: " + (u.email || "") + "\nTemporary password: " + pw + "\nPlease sign in and choose your own password.";
          var d = intlDigits(u.phone || "");
          sheet('<h2 style="margin:0 0 6px">✓ Password set</h2><p>Send it to ' + esc(u.name || "") + ':</p><pre class="pw-msg">' + esc(msg) + "</pre>" +
            '<div class="btn-row">' + (d.length >= 8 ? '<a class="btn wa" href="https://wa.me/' + d + "?text=" + encodeURIComponent(msg) + '" target="_blank" rel="noopener">Send on WhatsApp</a>' : "") +
            '<button class="btn" id="pw-copy">Copy</button><button class="btn" data-close>Done</button></div>', function (el2) {
            el2.querySelector("#pw-copy").onclick = function () { try { navigator.clipboard.writeText(msg).then(function () { toast("Copied"); }); } catch (e) { toast("Couldn't copy"); } };
          });
        }).catch(function (x) { b.disabled = false; b.textContent = "Set password"; toast(x.message); });
      };
    });
  }

  /** Admins: one person's full staff file – photo, contact, work details, documents. */
  function viewStaff(uid) {
    if (!canSeeStaff()) return '<div class="card empty"><b>Admins only</b></div>';
    // the full-quality photo (loaded once, then kept for this session)
    st.fullPhotos = st.fullPhotos || {};
    if (!(uid in st.fullPhotos) && S.getPhotoFull) {
      st.fullPhotos[uid] = "";
      S.getPhotoFull(uid).then(function (d) {
        if (!d) return;
        st.fullPhotos[uid] = d;
        var im = document.querySelector('.staff-photo[data-uid="' + uid + '"]');
        if (im) im.src = d;
      }).catch(function () {});
    }
    var u = (st.users || []).filter(function (x) { return x.uid === uid; })[0] || (uid === st.user.uid ? st.user : null);
    var a = (st.avatars || {})[uid] || {}, c = (st.contacts || {})[uid] || {};
    loadNotes(uid);
    if (!u) u = { uid: uid, name: c.name || a.name || "", phone: c.phone || a.phone || "" };
    var photo = (typeof u.photo === "string" && u.photo.indexOf("data:image/") === 0 && u.photo) || (typeof a.photo === "string" && a.photo.indexOf("data:image/") === 0 && a.photo) || "";
    var phone = showPhoneOf(u) ? u.phone || c.phone || "" : "";
    var row = function (k, v) { return v ? "<div><span>" + esc(k) + "</span><b>" + v + "</b></div>" : ""; };
    var on = openEntry(st.allAtt || [], uid);
    var status = u.pending && u.active === false ? '<span class="status warn">Waiting to be allowed</span>' : u.active === false ? '<span class="status bad">Turned off</span>' : '<span class="status good">Allowed</span>';
    var ticks = [hasFuel(u) ? "Fuel allowance" : "", hasTrack(u) ? "Live location on duty" : "", u.wh ? "Warehouse IN/OUT" : "", u.sales ? "Sales / inquiries" : "", u.ceo ? "CEO" : "", u.hr ? "HR" : ""].filter(Boolean).join(", ");
    return '<div class="spread"><a class="link" href="javascript:history.back()">← Back</a>' + (canPeople() && u.uid ? '<a class="btn small primary" href="#/staff/' + esc(uid) + '/edit">✏️ Edit details</a>' : "") + "</div>" +
      '<div class="card staff-head">' + (photo ? '<img class="staff-photo" alt="' + esc(u.name) + '" src="' + esc((st.fullPhotos || {})[uid] || photo) + '" data-act="photo-big" data-uid="' + esc(uid) + '">' : avatar(u, "span", ' style="width:120px;height:120px;font-size:40px"')) +
      "<h1>" + esc(u.name || "—") + '</h1><div class="sub" style="margin:0">' + esc(roleName(roleKey(u))) + (u.department ? " · " + esc(u.department) : "") + "</div>" +
      '<div style="margin-top:6px">' + status + (on ? ' <span class="status good">At work now · ' + esc(whName(on.warehouse)) + "</span>" : "") + "</div>" +
      (phone ? '<div class="staff-phone"><b>' + esc(phone) + "</b>" + contactBtns(phone) + "</div>" : isMgmt(u) ? '<div class="sub">👔 Management</div>' : '<div class="sub">No number yet</div>') + "</div>" +
      '<div class="section-title"><h2>Details</h2></div><div class="card"><div class="kv">' +
        row("Email", u.email ? '<a href="mailto:' + esc(u.email) + '">' + esc(u.email) + "</a>" : "") + row("Employee ID", esc(u.employeeId || "")) +
        row("Nationality", esc(u.nationality || "")) + row("Vehicle", esc(u.vehicle || "")) + row("Shift", u.uid ? esc(shiftLabel(shiftOf(u))) : "") +
        row("Leave days a year", u.leaveDays != null ? esc(String(u.leaveDays)) : "") + row("Access", esc(ticks)) +
        row("Joined", u.createdAt ? esc(fmtDate(dateOf(u.createdAt))) : "") + row("Allowed by", esc(u.allowedBy || "")) +
        (u.mgmt ? row("Signed up as", "Management / CEO") : "") + row("Job title", esc(u.jobTitle || "")) + (u.homeWh ? row("Fixed warehouse", esc(whName(u.homeWh))) : "") + (u.joinedOn ? row("Joining date", esc(fmtDate(u.joinedOn))) : "") + "</div>" +
        (st.staffNotes && st.staffNotes[uid] ? '<p style="margin:12px 0 0;white-space:pre-wrap"><span class="sub" style="margin:0">Office notes: </span>' + esc(st.staffNotes[uid]) + "</p>" : "") + "</div>" +
      '<div class="section-title"><h2>Emergency contact</h2></div><div class="card">' +
        (u.emergencyPhone || u.emergencyName ? '<div class="staff-phone"><b>' + esc(u.emergencyName || "") + " " + esc(u.emergencyPhone || "") + "</b>" + contactBtns(u.emergencyPhone) + "</div>" : '<span class="sub">Not added yet</span>') + "</div>" +
      '<div class="section-title"><h2>Civil ID, passport and documents</h2><a href="#/docs">All documents</a></div>' +
        (window.EZDocs ? EZDocs.staffSection(uid) : '<div class="card spread"><a class="btn small primary" href="#/docs/new/' + esc(uid) + '">+ Add</a></div>') +
      (canSetPw(u) ? '<div class="section-title"><h2>Password</h2></div><div class="card spread"><span class="sub" style="margin:0">Forgot their password?</span><button class="btn small" data-act="pw-help" data-uid="' + esc(uid) + '">🔑 Reset password</button></div>' : "") +
      (canDel(u) && !u.pending ? '<div class="section-title"><h2>Account</h2></div><div class="card"><div class="btn-row" style="margin:0">' +
        '<button class="btn" data-act="toggle-active" data-uid="' + esc(uid) + '">' + (u.active === false ? "▶ Turn on (activate)" : "⏸ Turn off (deactivate)") + "</button>" +
        '<button class="btn bad" data-act="delete-user" data-uid="' + esc(uid) + '">🗑 Delete account + email</button></div>' +
        '<p class="sub" style="margin:8px 0 0">Turn off = can\'t use the app, everything kept, can be turned on again. Delete = sign-in email and personal details removed for good.</p></div>' : "") +
      (canPeople() ? '<p class="sub" style="margin-top:14px">Change role, shift and access on <a href="#/users">People</a>.</p>' : "");
  }

  function loadNotes(uid) {
    st.staffNotes = st.staffNotes || {};
    if (uid in st.staffNotes || !S.getStaffNotes || !isOffice()) return;
    st.staffNotes[uid] = "";
    S.getStaffNotes(uid).then(function (t) { if (t) { st.staffNotes[uid] = t; refresh(); } });
  }
  /** 7.9 EZ Management edits everything in a staff member's profile (rules: only EZ Management may change other people's details and employee ID). */
  function viewStaffEdit(uid) {
    if (!canPeople()) return '<a class="link" href="#/staff/' + esc(uid) + '">← Back</a><div class="card empty"><b>Only EZ Management edits staff details.</b></div>';
    var u = (st.users || []).filter(function (x) { return x.uid === uid; })[0];
    if (!u) return '<a class="link" href="#/users">← People</a><div class="card empty"><b>Person not found</b></div>';
    st.staffPh = st.staffPh && st.staffPh.uid === uid ? st.staffPh : { uid: uid };
    loadNotes(uid);
    var cur = st.staffPh.thumb || (typeof u.photo === "string" && u.photo.indexOf("data:image/") === 0 ? u.photo : "");
    return '<a class="link" href="#/staff/' + esc(uid) + '">← ' + esc(u.name || "Staff file") + "</a><h1>Edit staff details</h1>" +
      '<p class="sub">Changes show in their profile, the team list and the staff master file at once.</p>' +
      '<form id="staffedit-form" class="stack" data-uid="' + esc(uid) + '" novalidate><div class="card stack">' +
      '<div class="row" style="gap:14px;align-items:center"><span id="se-photo">' + (cur ? '<img class="se-photo" alt="" src="' + esc(cur) + '">' : avatar(u, "span", ' style="width:84px;height:84px;font-size:28px"')) + "</span>" +
      '<div class="stack" style="gap:6px"><b>Profile photo</b><div class="row"><label class="btn small primary">' + ICON.camera + 'Take photo<input type="file" accept="image/*" capture="user" data-se-photo="1" hidden></label>' +
      '<label class="btn small">Choose<input type="file" accept="image/*" data-se-photo="1" hidden></label></div></div></div>' +
      field("name", "Full name", "text", u.name || "", 'required minlength="3"') +
      '<div class="grid2">' + field("employeeId", "Employee ID", "text", u.employeeId || "", "") + field("jobTitle", "Job title / position", "text", u.jobTitle || "", 'placeholder="e.g. Forklift operator"') + "</div>" +
      '<div class="grid2">' + selectField("department", "Department", C.departments, u.department || "") + field("joinedOn", "Joining date", "date", u.joinedOn || (u.createdAt ? dateOf(u.createdAt) : ""), "") + "</div>" +
      phoneField("phone", "Mobile number (WhatsApp)", u.phone || "", "") +
      '<div class="grid2">' + field("nationality", "Nationality", "text", u.nationality || "", "") + field("vehicle", "Vehicle number", "text", u.vehicle || "", "") + "</div>" +
      '<div class="grid2">' + field("emergencyName", "Emergency contact name", "text", u.emergencyName || "", "") + phoneField("emergencyPhone", "Emergency contact phone", u.emergencyPhone || "", "") + "</div>" +
      '<div class="field"><label for="f-staffNotes">Office notes (only the office sees them)</label><textarea id="f-staffNotes" name="staffNotes" rows="3">' + esc((st.staffNotes || {})[uid] || "") + "</textarea></div></div>" +
      '<p class="sub" style="margin:0">Role, shift, access ticks and leave days are on <a href="#/users">People</a>; Civil ID and passport in the staff file → Documents.</p>' +
      '<div class="sticky-actions"><a class="btn" href="#/staff/' + esc(uid) + '">Cancel</a><button class="btn primary" type="submit">Save changes</button></div></form>';
  }

  function viewProfile() {
    var u = st.user;
    var h = '<h1>Profile</h1><p class="sub">' + (LOCAL ? "These details go on every claim form." : esc(u.email || "") + " · " + esc(roleName(roleKey(u)))) + "</p>" +
      (LOCAL ? "" : profileBanner() + '<div class="card spread" style="margin-bottom:12px"><div class="row" style="gap:14px">' + avatar(u, "span", ' style="width:64px;height:64px;font-size:22px"') +
        '<div><b>Your photo</b><div class="sub" style="margin:0;font-size:13px">Helps the office know who is who.</div></div></div>' +
        '<label class="btn small">' + (u.photo ? "Change photo" : "Add photo") + '<input type="file" accept="image/*" data-act-file="profile-photo" data-crop hidden></label></div>') +
      '<form id="profile-form" class="card stack">' + field("name", "Full name", "text", u.name, 'required minlength="3" placeholder="First and last name"') +
      '<div class="grid2">' + (LOCAL ? field("employeeId", "Employee ID", "text", u.employeeId || "", "")
        : '<div class="field"><label>Employee ID</label><input value="' + esc(u.employeeId || "Not set yet") + '" disabled title="Set by the office"><span class="sub" style="margin:0;font-size:12px">Set by the office</span></div>') +
        selectField("department", "Department", C.departments, u.department || "") + "</div>" +
      (LOCAL ? "" : phoneField("phone", "Mobile number (WhatsApp)", u.phone || "", 'placeholder="e.g. 9999 9999"') + field("nationality", "Nationality", "text", u.nationality || "", 'placeholder="e.g. Indian"') +
        field("emergencyName", "Emergency contact name", "text", u.emergencyName || "", "") + phoneField("emergencyPhone", "Emergency contact phone", u.emergencyPhone || "", "") +
        (isOffice() ? field("officeEmail", "Office email – customers see this one on their orders", "email", u.officeEmail || "", 'placeholder="name@company.com"') : "")) +
      field("vehicle", "Vehicle number (optional)", "text", u.vehicle || "", 'placeholder="e.g. KWT 12-34567"') +
      '<button class="btn primary" type="submit">Save profile</button></form>' +
      (LOCAL ? "" : '<div class="section-title"><h2>Civil ID and documents</h2></div><a class="card spread" href="#/docs" style="text-decoration:none;color:inherit"><span><b>🪪 My documents</b>' +
        '<span class="sub" style="display:block;margin:0;font-size:13px">Add your Civil ID (front and back), residency, passport and licence with expiry dates. Only you and the office can see them.</span></span><span class="btn small">Open</span></a>') +
      (LOCAL || !canPeople() ? "" : '<div class="section-title"><h2>Sign-in email</h2></div><form id="myemail-form" class="card stack" novalidate>' +
        '<div class="sub" style="margin:0;font-size:13px">Now: <b data-notr>' + esc(u.email || "") + '</b>. Your account, role and all records stay the same – only the email you sign in with changes.</div>' +
        '<div class="grid2">' + field("email", "New email", "email", "", 'autocomplete="email" placeholder="e.g. office@company.com"') + field("pw", "Your current password", "password", "", 'autocomplete="current-password"') + "</div>" +
        '<div class="banner bad" hidden></div><button class="btn" type="submit" style="align-self:flex-start">Send confirmation link</button></form>') +
      (LOCAL ? "" : '<div class="section-title"><h2>Change password</h2></div><form id="mypw-form" class="card stack" novalidate>' +
        '<div class="grid2">' + field("pw1", "New password", "password", "", 'autocomplete="new-password" minlength="6"') + field("pw2", "Type it again", "password", "", 'autocomplete="new-password" minlength="6"') + "</div>" +
        '<div class="banner bad" hidden></div><button class="btn" type="submit" style="align-self:flex-start">Change password</button></form>') +
      '<div class="section-title"><h2>Language</h2></div>' + langPicker() +
      (true ? '<div class="section-title"><h2>Signature</h2></div><div class="card spread">' +
        (u.signature ? '<img class="sig-img" alt="Your saved signature" src="' + esc(u.signature) + '">' : '<span class="sub" style="margin:0">Not set yet. You sign once, on your first claim.</span>') +
        '<div class="row" style="gap:8px;flex-wrap:wrap">' + (u.signature ? '<button class="btn small danger" data-act="del-sig">Remove</button>' : "") +
        '<button class="btn small" data-act="change-sig">' + (u.signature ? "Change" : "Add signature") + "</button></div></div>" : "") +
      (!LOCAL && isMainOwner() ? '<div class="section-title"><h2>Company stamp</h2></div><div class="card spread">' +
        (u.stamp ? '<img class="sig-img" alt="Company stamp" src="' + esc(u.stamp) + '" style="max-height:70px">' : '<span class="sub" style="margin:0">Add the stamp once – it goes on the signature section of every report and PDF the app makes.</span>') +
        '<button class="btn small" data-act="stamp">' + (u.stamp ? "Change" : "Add stamp") + "</button></div>" : "") +
      (LOCAL ? "" : '<div class="section-title"><h2>Notifications</h2></div><div class="card stack" style="font-size:14px">' + popupSetting() + "</div>") + updatePart() +
      '<div class="section-title"><h2>Install on your phone</h2></div><div class="card stack" style="font-size:14px">' +
      "<div><b>iPhone:</b> open this page in Safari → tap Share → <b>Add to Home Screen</b>.</div>" +
      "<div><b>Android:</b> install the " + esc(APP) + " app, or in Chrome tap ⋮ → <b>Add to Home screen</b>.</div></div>" +
      '<div class="section-title"><h2>Appearance</h2></div><div class="chips">' +
      ["system", "light", "dark"].map(function (t) { return '<button class="chip' + ((localStorage.getItem("ezfuel-theme") || "system") === t ? " on" : "") + '" data-act="theme" data-v="' + t + '">' + t[0].toUpperCase() + t.slice(1) + "</button>"; }).join("") + "</div>" +
      (LOCAL ? '<div class="banner info" style="margin-top:24px">Your claims and receipt photos are saved on this phone only. Uninstalling the app or clearing its data deletes them, so keep the PDFs you send on WhatsApp.</div>'
        : '<div style="margin-top:24px" class="stack"><button class="btn block" data-act="signout">Sign out</button>' +
          (st.user.deleteRequested ? '<div class="banner warn">You asked for your account to be deleted on ' + esc(new Date(st.user.deleteRequested).toLocaleDateString()) +
            '. The admin will delete it within 30 days. <button class="link" data-act="delete-cancel">Cancel the request</button></div>'
            : '<button class="link" data-act="delete-me" style="color:var(--bad)">Delete my account</button>') +
          '<a class="link" href="privacy.html" target="_blank" rel="noopener">Privacy policy</a></div>') +
      (window.EZAndroid && window.EZAndroid.checkUpdate && C.updateUrl ? '<p class="sub" style="text-align:center;margin-top:20px;font-size:12px">App files: ' +
        esc((window.EZAndroid.webVersion && window.EZAndroid.webVersion()) || "as installed") + ' · <button class="link" data-act="upd-now">Check for updates</button></p>'
        : !window.EZAndroid && st.webVer ? '<p class="sub" style="text-align:center;margin-top:20px;font-size:12px">App version: ' + esc(st.webVer) + ' · updates by itself · <button class="link" data-act="web-upd-now">Check now</button></p>' : "") +
      '<p class="sub" style="text-align:center;margin-top:20px;font-size:12px">Form ' + esc(C.docNo) + " · Version " + esc(C.docVersion) + "</p>";
    return h;
  }

  function applyTheme() {
    var t = localStorage.getItem("ezfuel-theme") || "system";
    if (t === "system") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", t);
  }

  // ------------------------------------------------------------------ fuel bills (on the phone)

  var CLAIM_SIZE = C.billsPerClaim || 10;
  // 8.9.122 (owner): a claim takes any number of bills paid with the driver's own money (up to CLAIM_MAX); bills paid with a fuel card are never claimed
  var CLAIM_MAX = 40;
  function toClaimF(b) { return !b.claimId && b.payBy !== "card"; }

  function monthOf(iso) { return String(iso || "").slice(0, 7); }

  function billOrder(a, b) {
    return (a.date || "").localeCompare(b.date || "") || (Number(a.odometer) || 0) - (Number(b.odometer) || 0) || (a.createdAt || 0) - (b.createdAt || 0);
  }

  /** All bills, oldest first, with km since the previous fill-up, km per litre and price per litre. */
  /* 8.9.51 (owner: "track each vehicle with all the bills drivers add on it"): a company vehicle's km run from its previous fill-up by ANY driver,
     so two drivers sharing a lorry never count the same km twice. New bills keep that reading (prevOdo, prevBy, prevDate – the vehicle's last km when
     the bill was saved; staff can only read their own bills); the office works it out from every driver's bills. Own cars stay per person. */
  var vpCache = { src: null, n: -1, map: {} };
  function vehPrevMap() {
    var all = st.allBills || [];
    if (vpCache.src === all && vpCache.n === all.length) return vpCache.map;
    var map = {}, last = {};
    all.filter(function (b) { return b.vehicleId; }).slice().sort(billOrder).forEach(function (b) {
      var p = last[b.vehicleId];
      if (p) map[b.id] = { odo: Number(p.odometer) || 0, by: p.driverName || "", date: p.date || "", own: p.ownerUid === b.ownerUid };
      last[b.vehicleId] = b;
    });
    vpCache = { src: all, n: all.length, map: map };
    return map;
  }
  function billsWithMileage(source) {
    // 8.2: km since the previous fill-up of the SAME vehicle (a company vehicle, or the person's own car = "")
    var prevBy = {}, vp = isOffice() ? vehPrevMap() : {};
    return (source || st.bills).slice().sort(billOrder).map(function (b) {
      var x = {};
      for (var k in b) x[k] = b[k];
      var key = b.vehicleId ? "v|" + b.vehicleId : (b.ownerUid || "") + "|", prev = prevBy[key];
      var odo = Number(b.odometer), litres = Number(b.litres), amount = Number(b.amount);
      var prevOdo = prev ? Number(prev.odometer) : null;
      if (b.vehicleId) {
        var o = vp[b.id];
        if (o) { prevOdo = o.odo; x.prevByOther = !o.own ? o.by : ""; }
        else if (Number(b.prevOdo) > 0 && (prevOdo == null || Number(b.prevOdo) > prevOdo)) { prevOdo = Number(b.prevOdo); x.prevByOther = b.prevBy && b.prevBy !== b.driverName ? b.prevBy : ""; }
      }
      x.distance = prevOdo != null && odo > prevOdo ? odo - prevOdo : null;
      x.kmpl = x.distance && litres > 0 ? x.distance / litres : null;
      x.ppl = litres > 0 && amount > 0 ? amount / litres : null;
      prevBy[key] = b;
      return x;
    });
  }

  /* ---------- 8.2 fuel prices and company vehicles on fuel bills ---------- */
  var FUELS = [["petrol", "Petrol"], ["super", "Super petrol"], ["diesel", "Diesel"], ["superDiesel", "Super diesel"]];
  function fuelName(k) { var f = FUELS.filter(function (x) { return x[0] === k; })[0]; return f ? f[1] : ""; }
  function fuelPrice(k) { var p = Number((st.fuelPrices || {})[k]); return p > 0 ? p : 0; }
  function companyVehicles() { return window.EZVeh && !LOCAL ? EZVeh.list() : []; }
  function vehById(id) { return id && window.EZVeh ? EZVeh.find(id) : null; }

  /** Fuel tab card: the 4 fuel prices; admins change them, everyone in the office sees them. */
  function fuelPricesCard() {
    if (LOCAL) return "";
    var p = st.fuelPrices || {}, edit = isAdmin();
    var any = FUELS.some(function (f) { return fuelPrice(f[0]); });
    return '<div class="card stack fuel-prices"><div class="spread"><div><div class="eyebrow">⛽ Fuel prices</div><span class="sub" style="margin:0;font-size:12.5px">KD per litre – litres on fuel bills are worked out from these' +
      (p.at ? " · set by " + esc(p.by || "") + " on " + esc(fmtDate(dateOf(p.at))) : "") + "</span></div></div>" +
      (!any ? '<div class="banner warn" style="margin:0">No fuel prices yet' + (edit ? ": type them below and save." : " – an admin sets them here.") + "</div>" : "") +
      '<div class="fp-grid">' + FUELS.map(function (f) {
        return '<label class="fp"><small>' + esc(f[1]) + '</small>' + (edit ? '<input type="number" inputmode="decimal" step="0.001" min="0" data-fp="' + f[0] + '" value="' + (fuelPrice(f[0]) ? fuelPrice(f[0]).toFixed(3) : "") + '" placeholder="0.000">'
          : "<b>" + (fuelPrice(f[0]) ? fuelPrice(f[0]).toFixed(3) : "—") + "</b>") + "</label>";
      }).join("") + "</div>" +
      (edit ? '<div class="row" style="justify-content:flex-end"><button class="btn small primary" data-act="fp-save">Save prices</button></div>' : "") + "</div>";
  }
  function saveFuelPrices(btn) {
    var p = {};
    document.querySelectorAll("[data-fp]").forEach(function (i) { var v = Number(i.value); p[i.getAttribute("data-fp")] = v > 0 ? Math.round(v * 1000) / 1000 : ""; });
    btn.disabled = true;
    S.saveFuelPrices(p).then(function () { toast("Fuel prices saved"); }).catch(function (e) { btn.disabled = false; toast(e.message); });
  }

  /** Distance, average km per litre and price per litre for a set of bills (from the odometer readings). */
  function mileageOf(list) {
    if (!list.length) return null;
    var vk = {};
    list.forEach(function (b) { vk[b.vehicleId || ""] = 1; });
    if (Object.keys(vk).length > 1) return vehMileage(vehGroupsOf(list, "", function (b) { return b.distance == null ? null : b.distance; }));
    var withKm = list.filter(function (b) { return b.distance; });
    var km = sum(withKm, function (b) { return b.distance; });
    var kmLitres = sum(withKm, function (b) { return Number(b.litres) || 0; });
    var litres = sum(list, function (b) { return Number(b.litres) || 0; }), amount = sum(list, function (b) { return Number(b.amount) || 0; });
    var first = list[0], last = list[list.length - 1];
    return {
      km: km,
      kmpl: kmLitres > 0 && km > 0 ? Math.round(km / kmLitres * 10) / 10 : null,
      ppl: litres > 0 ? Math.round(amount / litres * 1000) / 1000 : null,
      costPerKm: km > 0 ? Math.round(amount / km * 1000) / 1000 : null,
      startOdo: Number(first.odometer) - (first.distance || 0),
      endOdo: Number(last.odometer)
    };
  }

  /** Mileage stored on a claim, or worked out from its receipts for older claims. */
  function claimMileage(c) {
    var vk = {};
    (c.receipts || []).forEach(function (r) { vk[r.vehicleId || ""] = 1; });
    if (Object.keys(vk).length > 1) return vehMileage(claimVeh(c));
    if (c.mileage) return c.mileage;
    var e = efficiency(c.receipts || []);
    if (!e) return null;
    var rs = (c.receipts || []).filter(function (r) { return Number(r.odometer); }).sort(function (a, b) { return Number(a.odometer) - Number(b.odometer); });
    var t = S.totals(c.receipts);
    return { km: e.km, kmpl: Math.round(e.kmpl * 10) / 10, ppl: t.litres > 0 ? Math.round(t.amount / t.litres * 1000) / 1000 : null,
      costPerKm: null, startOdo: Number(rs[0].odometer), endOdo: Number(rs[rs.length - 1].odometer) };
  }

  /* ---------- 8.9.50 one claim, several vehicles: every vehicle on its own (owner: "Indika drove 4 vehicles – each separate") ---------- */
  function ownPlateOf(uid, c) {
    if (c && c.ownVehicle) return c.ownVehicle;
    var u = (st.users || []).filter(function (x) { return x.uid === uid; })[0] || (st.user && st.user.uid === uid ? st.user : null);
    return u && (u.vehicle || (u.myCar && u.myCar.plate)) ? (u.vehicle || u.myCar.plate) : "";
  }
  /** 8.9.53 whose own car it is (the person who added the bills) */
  function ownerNameOf(uid, b) {
    var u = (st.users || []).filter(function (x) { return x.uid === uid; })[0] || (st.user && st.user.uid === uid ? st.user : null);
    return (u && (u.name || u.fullName)) || (b && b.driverName) || "";
  }
  function vehLabel(g) { return (g.own ? "Own vehicle" + (g.plate ? " " + g.plate : "") : (g.plate || "Company vehicle")) + (g.name ? " · " + g.name : "") + (g.own && g.who ? " (" + g.who + ")" : ""); }
  /** 8.9.52 vehicle name next to the number: company vehicle = make / model (else its type), own car = the person's "My car" model. */
  function vehNameOf(key, uid) {
    if (key) { var v = vehById(key); return v ? String(v.model || v.type || "").trim() : ""; }
    var u = (st.users || []).filter(function (x) { return x.uid === uid; })[0] || (st.user && st.user.uid === uid ? st.user : null);
    return u && u.myCar && u.myCar.model ? String(u.myCar.model).trim() : "";
  }
  /** Bills / receipts (in date order) → one group per vehicle: bills, litres, KD, km (from the odometer of the same vehicle), km/L, odometer from → to.
   *  dist(b) = km since the previous bill of that vehicle (null = unknown); without it the km come from the bills inside the group. */
  function vehGroupsOf(list, ownPlate, dist) {
    var by = {}, order = [];
    list.forEach(function (b, i) {
      var k = b.vehicleId || "";
      if (!by[k]) { by[k] = { key: k, own: !k, plate: k ? (b.vehiclePlate || ((vehById(k) || {}).plate) || "") : (ownPlate || ""), fuelType: b.fuelType || "", name: vehNameOf(k, b.ownerUid), who: k ? "" : ownerNameOf(b.ownerUid, b), rows: [], ids: [] }; order.push(k); }
      if (!by[k].fuelType && b.fuelType) by[k].fuelType = b.fuelType;
      by[k].rows.push(i); by[k].ids.push(b.id || "");
    });
    return order.map(function (k) {
      var g = by[k], bs = g.rows.map(function (i) { return list[i]; }), km = 0, kmL = 0, prev = null, first = null;
      bs.forEach(function (b, j) {
        var o = Number(b.odometer) || 0, d = dist ? dist(b) : null;
        if (d == null && prev != null && o > prev) d = o - prev;
        if (j === 0) first = d;
        if (d) { km += d; kmL += Number(b.litres) || 0; }
        if (o) prev = o;
      });
      var odos = bs.map(function (b) { return Number(b.odometer) || 0; }).filter(Boolean);
      g.count = bs.length;
      g.litres = Math.round(sum(bs, function (b) { return Number(b.litres) || 0; }) * 100) / 100;
      g.amount = Math.round(sum(bs, function (b) { return Number(b.amount) || 0; }) * 1000) / 1000;
      g.km = km;
      g.kmpl = km > 0 && kmL > 0 ? Math.round(km / kmL * 10) / 10 : null;
      g.startOdo = odos.length ? odos[0] - (first || 0) : null;
      g.endOdo = odos.length ? odos[odos.length - 1] : null;
      g.from = bs[0].date || ""; g.to = bs[bs.length - 1].date || "";
      g.label = vehLabel(g);
      return g;
    });
  }
  /** A claim's vehicles: what was saved with the claim, else worked out from its receipts and the driver's bill history. */
  function claimVeh(c) {
    var rs = c.receipts || [], own = ownPlateOf(c.ownerUid, c), pool = {}, dist = {};
    (st.allBills || []).concat(st.bills || []).forEach(function (b) { if (b && (LOCAL || b.ownerUid === c.ownerUid)) pool[b.id] = b; });
    billsWithMileage(Object.keys(pool).map(function (k) { return pool[k]; })).forEach(function (b) { dist[b.id] = b.distance; });
    var gs = vehGroupsOf(rs, own, function (r) { return r.id && (r.id in dist) ? dist[r.id] : null; });
    var saved = {};
    (c.byVeh || []).forEach(function (s) { saved[s.key || ""] = s; });
    gs.forEach(function (g) {
      var s = saved[g.key];
      if (s) { g.km = Number(s.km) || 0; g.kmpl = s.kmpl || null; g.startOdo = s.startOdo; g.endOdo = s.endOdo; if (s.plate) g.plate = s.plate; if (!g.name && s.name) g.name = s.name; if (g.own && s.who) g.who = s.who; g.label = vehLabel(g); }
    });
    return gs;
  }
  /** What is saved on a claim: groups without the row numbers. */
  function vehSave(gs) {
    return gs.map(function (g) {
      return { key: g.key, own: g.own, plate: g.plate, name: g.name || "", who: g.who || "", label: g.label, fuelType: g.fuelType, ids: g.ids, count: g.count, litres: g.litres, amount: g.amount,
        km: g.km, kmpl: g.kmpl, startOdo: g.startOdo, endOdo: g.endOdo, from: g.from, to: g.to };
    });
  }
  /** Whole-claim mileage from its vehicles: km = each vehicle's own km added up (never one odometer across vehicles). */
  function vehMileage(gs) {
    var km = sum(gs, function (g) { return g.km || 0; }), litres = sum(gs, function (g) { return g.litres; }), amount = sum(gs, function (g) { return g.amount; });
    var kmL = sum(gs, function (g) { return g.km && g.kmpl ? g.km / g.kmpl : 0; });
    var one = gs.length === 1 ? gs[0] : null;
    return { km: km, kmpl: km > 0 && kmL > 0 ? Math.round(km / kmL * 10) / 10 : null, ppl: litres > 0 ? Math.round(amount / litres * 1000) / 1000 : null,
      costPerKm: km > 0 ? Math.round(amount / km * 1000) / 1000 : null, startOdo: one ? one.startOdo : null, endOdo: one ? one.endOdo : null, vehicles: gs.length };
  }
  /** One card per vehicle (claim page, create claim page, reports). */
  function vehCards(gs) {
    if (!gs || !gs.length) return "";
    return '<div class="vg-list">' + gs.map(function (g, i) {
      return '<div class="vg-card' + (g.own ? " own" : "") + '"><div class="vg-head"><span class="vg-ico">' + (g.own ? "🚗" : "🚚") + '</span><div><b>' + esc(g.plate || (g.own ? "Own vehicle" : "Company vehicle")) + "</b>" + (g.name ? '<i class="vg-name">' + esc(g.name) + "</i>" : "") + "<small>" +
        (g.own ? "Own vehicle" + (g.who ? " of " + esc(g.who) : "") : "Company vehicle") + (g.fuelType ? " · " + esc(fuelName(g.fuelType)) : "") + " · " + plural(g.count, "bill") + "</small></div>" +
        '<span class="vg-n">' + (i + 1) + "/" + gs.length + "</span></div>" +
        '<div class="vg-kpis"><div><span>Distance</span><b>' + (g.km ? Number(g.km).toLocaleString() + " km" : "—") + "</b></div><div><span>km/L</span><b>" + (g.kmpl ? Number(g.kmpl).toFixed(1) : "—") + "</b></div>" +
        "<div><span>Litres</span><b>" + lit(g.litres) + "</b></div><div><span>Amount</span><b>" + kd(g.amount) + " KD</b></div></div>" +
        '<div class="vg-odo">Odometer ' + (g.startOdo != null ? Number(g.startOdo).toLocaleString() : "—") + " → " + (g.endOdo != null ? Number(g.endOdo).toLocaleString() : "—") + " km · " +
        esc(fmtDate(g.from)) + (g.to !== g.from ? " – " + esc(fmtDate(g.to)) : "") + "</div></div>";
    }).join("") + "</div>";
  }
  function vehSummary(gs) {
    var m = vehMileage(gs);
    return '<div class="card flush totals"><div><span>Vehicles</span><b>' + gs.length + "</b></div><div><span>Distance (all)</span><b>" + Number(m.km).toLocaleString() + " km</b></div>" +
      "<div><span>Average</span><b>" + (m.kmpl ? m.kmpl.toFixed(1) + " km/L" : "—") + "</b></div></div>" +
      '<p class="sub" style="font-size:12.5px;margin:6px 0 10px">Each vehicle is counted on its own odometer – km are never taken across two vehicles.</p>' + vehCards(gs);
  }

  function mileageCard(m) {
    if (!m) return "";
    return '<div class="card flush totals" style="margin-top:10px"><div><span>Distance driven</span><b>' + Number(m.km).toLocaleString() + " km</b></div>" +
      "<div><span>Average mileage</span><b>" + (m.kmpl ? m.kmpl.toFixed(1) + " km/L" : "—") + "</b></div>" +
      "<div><span>Average price</span><b>" + (m.ppl ? m.ppl.toFixed(3) + " KD/L" : "—") + "</b></div></div>" +
      '<p class="sub" style="font-size:12.5px;margin:6px 0 0">' + (m.vehicles > 1 || m.startOdo == null ? plural(m.vehicles || 2, "vehicle") + " – km counted on each vehicle's own odometer"
        : "Odometer " + Number(m.startOdo).toLocaleString() + " → " + Number(m.endOdo).toLocaleString() + " km") +
      (m.costPerKm ? " · " + m.costPerKm.toFixed(3) + " KD per km" : "") + "</p>";
  }

  function claimNoOf(id) {
    var c = findClaim(id);
    return c ? c.claimNo : "";
  }

  function billRow(b) {
    var mil = [];
    if (b.distance) mil.push("+" + b.distance.toLocaleString() + " km" + (b.prevByOther ? " (since " + b.prevByOther.split(" ")[0] + "'s fill)" : ""));
    if (b.kmpl) mil.push(b.kmpl.toFixed(1) + " km/L");
    if (b.vehiclePlate) { var bvn = vehNameOf(b.vehicleId); mil.unshift("🚚 " + b.vehiclePlate + (bvn ? " · " + bvn : "")); }
    if (b.fuelType) mil.push(fuelName(b.fuelType));
    return '<button class="receipt bill" data-act="open-bill" data-id="' + esc(b.id) + '"><span class="thumb" data-thumb="' + esc(b.photoId || "") + '" data-claim="">' + (b.photoId ? "" : "No photo") + "</span>" +
      '<span class="main"><b>' + (isOffice() && b.ownerUid && b.ownerUid !== st.user.uid ? esc(b.driverName || "") + " · " : "") + esc(b.station || "—") + "</b><span>" + esc(fmtDate(b.date)) + " · " + (b.odometer ? Number(b.odometer).toLocaleString() + " km" : "") + "</span>" +
      (mil.length ? '<span class="mil">' + esc(mil.join(" · ")) + "</span>" : "") +
      '<span class="tag ' + (b.claimId ? "in" : b.payBy === "card" ? "fc" : "") + '">' + (b.claimId ? "In " + esc(claimNoOf(b.claimId)) : b.payBy === "card" ? esc(window.EZFuelCard ? EZFuelCard.billTag(b) : "💳 Fuel card") : "Not claimed yet") + "</span></span>" +
      '<span class="amt">' + kd(b.amount) + " KD<small>" + lit(b.litres) + " L</small></span></button>";
  }

  function viewBills() {
    var all = billsWithMileage(), open = all.filter(toClaimF).length;
    var h = '<div class="spread"><h1>Fuel bills</h1><button class="btn small primary" data-act="add-bill">' + ICON.plus + "Add bill</button></div>" +
      '<p class="sub">' + plural(all.length, "bill") + " · " + open + " to claim (own money)</p>";
    if (!all.length) return h + '<div class="card empty"><b>No fuel bills yet</b>Tap "Add bill" after you fill up, and take a photo of the bill.</div>';
    var months = {};
    all.forEach(function (b) { (months[monthOf(b.date)] = months[monthOf(b.date)] || []).push(b); });
    Object.keys(months).sort().reverse().forEach(function (m) {
      var list = months[m];
      h += '<div class="section-title"><h2>' + esc(monthLabel(m)) + '</h2><a href="' + myHref("reports") + "/" + m + '">Report</a></div>' +
        '<p class="sub" style="margin:-4px 0 8px;font-size:13px">' + plural(list.length, "bill") + " · " + sum(list, function (b) { return b.distance || 0; }).toLocaleString() + " km · " +
        lit(sum(list, function (b) { return Number(b.litres) || 0; })) + " L · " + kd(sum(list, function (b) { return Number(b.amount) || 0; })) + " KD</p>" +
        '<div class="card flush">' + list.slice().reverse().map(billRow).join("") + "</div>";
    });
    return h;
  }

  function billSheet(id) {
    var all = billsWithMileage(), other = false;
    if (id && isOffice() && !st.bills.some(function (x) { return x.id === id; })) {
      var owner = (st.allBills.filter(function (x) { return x.id === id; })[0] || {}).ownerUid;
      all = billsWithMileage(st.allBills.filter(function (x) { return x.ownerUid === owner; }));
      other = true;
    }
    var b = id ? all.filter(function (x) { return x.id === id; })[0] : null;
    if (id && !b) return;
    var locked = !!(b && b.claimId) || other;
    var r = b ? { id: b.id, date: b.date, station: b.station, odometer: b.odometer, litres: b.litres, amount: b.amount, photoId: b.photoId, createdAt: b.createdAt, claimId: b.claimId,
        vehicleId: b.vehicleId || "", vehiclePlate: b.vehiclePlate || "", fuelType: b.fuelType || "", price: b.price || "",
        payBy: b.payBy || "", cardId: b.cardId || "", cardLast4: b.cardLast4 || "", prevOdo: b.prevOdo || "", prevBy: b.prevBy || "", prevDate: b.prevDate || "" }
      : { date: today(), station: "", odometer: "", litres: "", amount: "", photoId: "", vehicleId: "", vehiclePlate: "", fuelType: "", price: "", payBy: "", cardId: "", cardLast4: "" };
    var wasCard = !!(b && b.payBy === "card"), payPick = b ? (b.payBy === "card" ? b.cardId : "own") : null; // 8.9.122 fuel card or own money
    // 8.2 which vehicle: a company vehicle, or the person's own car ("regular" bill). New bill: the vehicle of my last bill, else the one assigned to me.
    var vehs = companyVehicles();
    if (!b) {
      var lastB = st.bills.slice().sort(function (x, y) { return (y.createdAt || 0) - (x.createdAt || 0); })[0];
      var mineV = window.EZVeh && !LOCAL ? EZVeh.mine() : null;
      r.vehicleId = lastB && lastB.vehicleId && vehById(lastB.vehicleId) ? lastB.vehicleId : mineV ? mineV.id : "";
      var v0 = vehById(r.vehicleId);
      r.fuelType = v0 && v0.fuelType ? v0.fuelType : lastB && lastB.fuelType && !lastB.vehicleId ? lastB.fuelType : "petrol";
    }
    if (r.vehicleId && !vehs.some(function (v) { return v.id === r.vehicleId; }) && vehById(r.vehicleId)) vehs = vehs.concat([vehById(r.vehicleId)]);
    var stations = {};
    all.forEach(function (x) { if (x.station) stations[x.station] = 1; });
    var newPhoto = null;
    var dis = locked ? " disabled" : "";
    var h = "<h2>" + (b ? (locked ? "Fuel bill" : "Edit fuel bill") : "Add fuel bill") + "</h2>" +
      (locked ? '<div class="banner info" style="margin-bottom:12px">' + (other ? esc(b.driverName || "") + (b.claimId ? " · in claim " + esc(claimNoOf(b.claimId)) : " · not claimed yet") + (b.distance ? " · " + b.distance.toLocaleString() + " km since the previous bill" : "") : "This bill is in claim " + esc(claimNoOf(b.claimId)) + ", so it can't be changed.") + "</div>" : "") +
      '<div class="stack"><div class="photo-pick"><span id="r-prev">' + (r.photoId ? '<img alt="Bill photo" id="r-img">' : '<span class="ph">' + ICON.camera + "</span>") + "</span>" +
      '<div class="grow"><b>Bill photo</b><div style="font-size:12.5px;color:var(--muted)">Lay the bill flat in good light.</div>' +
      (locked ? "" : '<div class="row" style="margin-top:8px"><label class="btn small primary">' + ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" id="r-cam" hidden></label><label class="btn small">Choose<input type="file" accept="image/*" id="r-file" hidden></label></div>') + "</div></div>" +
      (vehs.length || r.vehicleId ? '<div class="field"><label for="f-r-veh">Vehicle</label><select id="f-r-veh"' + dis + '><option value="">🚗 My own vehicle (regular bill)</option>' + vehs.map(function (v) {
        return '<option value="' + esc(v.id) + '"' + (v.id === r.vehicleId ? " selected" : "") + ">🚚 " + esc(v.plate) + esc([v.type, v.model].filter(Boolean).length ? " · " + [v.type, v.model].filter(Boolean).join(" · ") : "") + "</option>";
      }).join("") + '</select><span class="hint" style="font-size:12.5px">Company vehicle? Choose it here. Your own car: leave "My own vehicle".</span></div>' : "") +
      '<div class="field" id="r-payw" hidden></div>' +
      (LOCAL ? "" : '<div class="field"><label for="f-r-fuel">Fuel</label><select id="f-r-fuel"' + dis + ">" + FUELS.map(function (f) {
        return '<option value="' + f[0] + '"' + ((r.fuelType || "petrol") === f[0] ? " selected" : "") + ">" + esc(f[1]) + (fuelPrice(f[0]) ? " · " + fuelPrice(f[0]).toFixed(3) + " KD/L" : "") + "</option>";
      }).join("") + "</select></div>") +
      '<div class="grid2">' + field("r-date", "Date", "date", r.date, 'max="' + today() + '"' + dis) + field("r-odo", "Odometer (km)", "number", r.odometer, 'inputmode="numeric" min="0" step="1"' + dis) + "</div>" +
      '<div class="hint" id="r-odo-hint" style="font-size:12.5px;color:var(--muted);margin-top:-6px"></div>' +
      '<div class="field" data-f="r-station"><label for="f-r-station">Fuel station</label><input id="f-r-station" list="stations" value="' + esc(r.station) + '" placeholder="e.g. KNPC Salmiya"' + dis + '><datalist id="stations">' +
      Object.keys(stations).map(function (x) { return '<option value="' + esc(x) + '">'; }).join("") + "</datalist></div>" +
      '<div class="grid2">' + field("r-amount", "Amount (KD)", "number", r.amount, 'inputmode="decimal" min="0" step="0.001"' + dis) + field("r-litres", "Litres", "number", r.litres, 'inputmode="decimal" min="0" step="0.01"' + dis) + "</div>" +
      '<div class="hint" id="r-lit-hint" style="font-size:12.5px;color:var(--muted);margin-top:-6px"></div>' +
      '<div class="calc" id="r-calc"></div><div id="r-msg" class="banner bad" hidden></div>' +
      '<div class="btn-row">' + (locked ? '<button class="btn" data-close>Close</button>' :
        (b ? '<button class="btn bad" id="r-del">Delete</button>' : '<button class="btn" data-close>Cancel</button>') + '<button class="btn primary" id="r-save">Save bill</button>') + "</div></div>";

    // previous and next bill around a date (ignoring this bill) for the odometer check
    function curVeh() { var s2 = document.getElementById("f-r-veh"); return s2 ? s2.value : r.vehicleId || ""; }
    function neighbours(date) {
      var vk = curVeh();
      var others = all.filter(function (x) { return (!b || x.id !== b.id) && (x.vehicleId || "") === vk; });
      var before = others.filter(function (x) { return (x.date || "") <= date; }), after = others.filter(function (x) { return (x.date || "") > date; });
      return { prev: before[before.length - 1] || null, next: after[0] || null };
    }

    sheet(h, function (el, close) {
      if (r.photoId) getPhoto(null, r.photoId).then(function (src) { var i = el.querySelector("#r-img"); if (i && src) i.src = src; });
      // litres = amount ÷ the fuel price (8.2); typed by hand only when no price is set
      function autoLitres(ev) {
        var fs = el.querySelector("#f-r-fuel"), li = el.querySelector("#f-r-litres"), lh = el.querySelector("#r-lit-hint");
        if (!fs || locked) return;
        var pr = fuelPrice(fs.value), amount = Number(el.querySelector("#f-r-amount").value);
        li.readOnly = pr > 0;
        if (pr > 0) {
          if (ev !== "init" || !r.litres) li.value = amount > 0 ? (Math.round(amount / pr * 100) / 100).toFixed(2) : "";
          lh.textContent = "Litres worked out: amount ÷ " + pr.toFixed(3) + " KD per litre (" + fuelName(fs.value) + ").";
        } else lh.textContent = "No price set for " + fuelName(fs.value) + " – type the litres from the bill.";
      }
      function calc(ev) {
        if (ev && ev.target && ev.target.id === "f-r-veh") {
          var vv = vehById(ev.target.value), fs2 = el.querySelector("#f-r-fuel");
          if (vv && vv.fuelType && fs2) fs2.value = vv.fuelType;
        }
        if (!ev || !ev.target || ["f-r-amount", "f-r-fuel", "f-r-veh"].indexOf(ev.target.id) >= 0) autoLitres(ev ? "" : "init");
        var date = el.querySelector("#f-r-date").value, odo = Number(el.querySelector("#f-r-odo").value);
        var litres = Number(el.querySelector("#f-r-litres").value), amount = Number(el.querySelector("#f-r-amount").value);
        var nb = neighbours(date), hint = el.querySelector("#r-odo-hint"), out = [], veh = vehById(curVeh());
        var vo = veh && window.EZVeh ? EZVeh.odometer(veh) : null;
        hint.textContent = (nb.prev ? "Your last bill on this vehicle: " + Number(nb.prev.odometer).toLocaleString() + " km on " + fmtDate(nb.prev.date) : veh ? "Your first bill on " + veh.plate + "." : "This is your first bill.") +
          (vo && vo.km ? " · " + veh.plate + " last odometer: " + vo.km.toLocaleString() + " km" + (vo.date ? " (" + fmtDate(vo.date) + ")" : "") : "");
        if (veh && Number(veh.tankL) > 0 && litres > Number(veh.tankL) * 1.05) out.push('<span class="warnline">⚠ More than the ' + esc(String(veh.tankL)) + " L tank</span>");
        if (nb.prev && odo > Number(nb.prev.odometer)) {
          var dist = odo - Number(nb.prev.odometer);
          out.push("<b>" + dist.toLocaleString() + " km</b> since the last bill");
          if (litres > 0) out.push("<b>" + (dist / litres).toFixed(1) + " km/L</b>");
        }
        if (litres > 0 && amount > 0) out.push((amount / litres).toFixed(3) + " KD per litre");
        el.querySelector("#r-calc").innerHTML = out.join(" · ");
      }
      el.addEventListener("input", calc);
      el.addEventListener("change", function (ev) { if (ev.target && (ev.target.id === "f-r-veh" || ev.target.id === "f-r-fuel")) calc(ev); if (ev.target && ev.target.id === "f-r-veh") drawPay(); });
      calc();
      // 8.9.122 paid with the fuel card (the vehicle's card, or the card I hold for my own car) or my own money (goes into a claim)
      var payOpts = [];
      function drawPay() {
        var w = el.querySelector("#r-payw");
        if (!w) return;
        payOpts = window.EZFuelCard ? EZFuelCard.optionsFor(curVeh(), b && b.ownerUid ? b.ownerUid : st.user.uid) : [];
        if (wasCard && r.cardId && !payOpts.some(function (o) { return o.id === r.cardId; })) payOpts.push({ id: r.cardId, last4: r.cardLast4, name: "", bal: null });
        if (!payOpts.length) { w.hidden = true; w.innerHTML = ""; return; }
        if (payPick === null || (payPick !== "own" && !payOpts.some(function (o) { return o.id === payPick; }))) payPick = payOpts[0].id;
        w.hidden = false;
        w.innerHTML = '<label>Paid with</label><div class="chips fc-pay">' + payOpts.map(function (o) {
          return '<button type="button" class="chip' + (payPick === o.id ? " on" : "") + '" data-pay="' + esc(o.id) + '"' + dis + ">💳 Fuel card …" + esc(o.last4) + (o.bal != null ? " · " + kd(o.bal) + " KD left" : "") + "</button>";
        }).join("") + '<button type="button" class="chip' + (payPick === "own" ? " on" : "") + '" data-pay="own"' + dis + ">💵 My own money (claim)</button></div>" +
          '<span class="hint" id="r-payh" style="font-size:12.5px"></span>';
        payHint();
      }
      function payHint() {
        var hh = el.querySelector("#r-payh");
        if (!hh) return;
        var o = payOpts.filter(function (x) { return x.id === payPick; })[0], amount = Number(el.querySelector("#f-r-amount").value) || 0;
        if (!o) { hh.innerHTML = "Paid from your own pocket – this bill goes into your fuel claim."; return; }
        var left = o.bal == null ? null : o.bal + (wasCard && b && b.cardId === o.id ? Number(b.amount) || 0 : 0) - amount;
        hh.innerHTML = "Paid with the fuel card – not claimed. Still add the bill photo and odometer." +
          (left != null && amount > 0 ? (left < 0 ? ' <b style="color:var(--bad,#c62828)">⚠ The card shows only ' + kd(left + amount) + " KD – save anyway, the office may not have recorded the last recharge.</b>" : " Card after this bill: <b>" + kd(left) + " KD</b>.") : "");
      }
      el.addEventListener("click", function (ev) {
        var pb = ev.target && ev.target.closest ? ev.target.closest("[data-pay]") : null;
        if (!pb || locked) return;
        payPick = pb.getAttribute("data-pay");
        drawPay();
      });
      el.addEventListener("input", function (ev) { if (ev.target && ev.target.id === "f-r-amount") payHint(); });
      drawPay();
      function onFile(e) {
        var f = e.target.files && e.target.files[0];
        if (!f) return;
        compressImage(f).then(function (data) {
          newPhoto = data;
          el.querySelector("#r-prev").innerHTML = '<img alt="Bill photo" src="' + data + '">';
        }).catch(function (err) { toast(err.message); });
      }
      if (!locked) {
        el.querySelector("#r-cam").onchange = onFile;
        el.querySelector("#r-file").onchange = onFile;
      }
      var del = el.querySelector("#r-del");
      if (del) del.onclick = function () {
        S.deleteBill(b.id).then(function () { if (window.EZFuelCard) EZFuelCard.dropBill(b); close(); toast("Bill deleted"); }).catch(function (e) { toast(e.message); });
      };
      var save = el.querySelector("#r-save");
      if (save) save.onclick = function () {
        var btn = this, m = el.querySelector("#r-msg");
        r.date = el.querySelector("#f-r-date").value;
        r.station = el.querySelector("#f-r-station").value.trim();
        r.odometer = el.querySelector("#f-r-odo").value ? Math.round(Number(el.querySelector("#f-r-odo").value)) : "";
        r.litres = el.querySelector("#f-r-litres").value ? Math.round(Number(el.querySelector("#f-r-litres").value) * 100) / 100 : "";
        r.amount = el.querySelector("#f-r-amount").value ? Math.round(Number(el.querySelector("#f-r-amount").value) * 1000) / 1000 : "";
        var vsel = el.querySelector("#f-r-veh"), fsel = el.querySelector("#f-r-fuel"), vsv = vsel ? vehById(vsel.value) : null;
        if (vsel) { r.vehicleId = vsv ? vsv.id : ""; r.vehiclePlate = vsv ? vsv.plate : ""; }
        if (fsel) { r.fuelType = fsel.value; r.price = fuelPrice(fsel.value) || ""; }
        var po = payOpts.filter(function (x) { return x.id === payPick; })[0];
        if (po) { r.payBy = "card"; r.cardId = po.id; r.cardLast4 = po.last4 || ""; } else { r.payBy = ""; r.cardId = ""; r.cardLast4 = ""; }
        var miss = [];
        if (!newPhoto && !r.photoId) miss.push("bill photo");
        if (!r.date) miss.push("date");
        if (!(r.odometer > 0)) miss.push("odometer");
        if (!r.station) miss.push("fuel station");
        if (!(r.litres > 0)) miss.push("litres");
        if (!(r.amount > 0)) miss.push("amount");
        m.hidden = true;
        if (miss.length) {
          m.hidden = false;
          m.textContent = "Please add the " + miss.join(", ") + ".";
          return;
        }
        if (r.date > today()) { m.hidden = false; m.textContent = "The date can't be in the future."; return; }
        var nb = neighbours(r.date);
        if (nb.prev && r.odometer <= Number(nb.prev.odometer)) {
          m.hidden = false;
          m.textContent = "The odometer must be higher than your last bill (" + Number(nb.prev.odometer).toLocaleString() + " km on " + fmtDate(nb.prev.date) + "). Check the reading.";
          return;
        }
        if (nb.next && r.odometer >= Number(nb.next.odometer)) {
          m.hidden = false;
          m.textContent = "The odometer must be lower than the later bill (" + Number(nb.next.odometer).toLocaleString() + " km on " + fmtDate(nb.next.date) + "). Check the date and reading.";
          return;
        }
        // 8.6.11 (owner: "vehicles tracked by the fuel bills, accurate"): a company vehicle's reading must not go below what any driver
        // already gave for it, and a big jump (typing slip, e.g. 54000 for 5400) is asked once before it moves the vehicle's km for good
        var cv = vehById(r.vehicleId), cvo = cv && window.EZVeh ? EZVeh.odometer(cv) : null;
        if (cv && !b && cvo && cvo.km && (!cvo.date || cvo.date <= r.date) && r.odometer < cvo.km) {
          m.hidden = false;
          m.textContent = cv.plate + " was already at " + cvo.km.toLocaleString() + " km" + (cvo.date ? " on " + fmtDate(cvo.date) : "") + ". The odometer can't be lower – check the reading on the dashboard.";
          return;
        }
        var base = Math.max(nb.prev ? Number(nb.prev.odometer) || 0 : 0, cvo && (!cvo.date || cvo.date <= r.date) ? cvo.km : 0), jump = base ? r.odometer - base : 0;
        if (jump > 1500 && btn.__jumpOk !== r.odometer) {
          btn.__jumpOk = r.odometer;
          m.hidden = false;
          m.textContent = "⚠ That is " + jump.toLocaleString() + " km more than the last reading (" + base.toLocaleString() + " km). Is " + r.odometer.toLocaleString() + " km right? Check the number, then tap Save bill again.";
          return;
        }
        // 8.9.51: remember the vehicle's last reading (any driver) so this bill's km start there
        if (!r.vehicleId) { r.prevOdo = ""; r.prevBy = ""; r.prevDate = ""; }
        else if ((!b || b.vehicleId !== r.vehicleId) && cvo && cvo.km && cvo.km < r.odometer && (!cvo.date || cvo.date <= r.date)) {
          r.prevOdo = cvo.km; r.prevBy = String(cvo.src || "").replace(/^fuel bill · /, ""); r.prevDate = cvo.date || "";
        }
        btn.disabled = true;
        btn.textContent = "Saving…";
        (newPhoto ? S.savePhoto(null, newPhoto).then(function (pid) { st.photoCache[pid] = newPhoto; r.photoId = pid; }) : Promise.resolve())
          .then(function () { return S.saveBill(r); })
          .then(function (saved) {
            if (window.EZFuelCard && saved) EZFuelCard.syncBill(saved, wasCard).then(function () { if (saved.payBy === "card") setTimeout(function () { EZFuelCard.checkLow(saved.cardId); }, 2500); });
            // the company vehicle's odometer follows its newest fuel bill
            var vv = vehById(r.vehicleId);
            if (vv && S.bumpVehicleOdo && r.odometer > (Number(vv.odometer) || 0)) S.bumpVehicleOdo(vv.id, r.odometer, r.date);
            close();
            toast(r.payBy === "card" ? "Bill saved · paid with fuel card …" + r.cardLast4 : "Bill saved");
          })
          .catch(function (e) {
            btn.disabled = false;
            btn.textContent = "Save bill";
            toast(e.message);
          });
      };
    });
  }

  // ---- create a claim from 10 bills ----

  function viewMakeClaim() {
    var open = billsWithMileage().filter(toClaimF);
    if (!open.length) {
      return '<h1>Create claim</h1><div class="card empty"><b>No bills to claim</b>Only bills you paid with your own money go into a claim. Bills paid with the fuel card are not claimed.<div style="margin-top:14px"><button class="btn primary" data-act="add-bill">Add fuel bill</button></div></div>';
    }
    var chosen = open.slice(0, CLAIM_MAX), u = st.user;
    var litres = sum(chosen, function (b) { return Number(b.litres) || 0; }), amount = sum(chosen, function (b) { return Number(b.amount) || 0; });
    var h = "<h1>Create claim</h1><p class=\"sub\">" + (chosen.length < open.length ? "Your oldest " + chosen.length + " bills" : plural(chosen.length, "bill") + " paid with your own money") + ", " + esc(fmtDate(chosen[0].date)) + " – " + esc(fmtDate(chosen[chosen.length - 1].date)) + "</p>" +
      '<div class="card flush totals"><div><span>Bills</span><b>' + chosen.length + "</b></div><div><span>Litres</span><b>" + lit(litres) + "</b></div><div><span>Total</span><b>" + kd(amount) + " KD</b></div></div>" +
      (function () {
        var gs = vehGroupsOf(chosen, st.user.vehicle || "", function (b) { return b.distance == null ? null : b.distance; });
        if (gs.length < 2) return mileageCard(mileageOf(chosen)) + '<div class="section-title"><h2>Bills in this claim</h2></div><div class="card flush">' + chosen.map(billRow).join("") + "</div>";
        return '<div class="section-title"><h2>By vehicle · ' + gs.length + ' vehicles</h2></div>' + vehSummary(gs) +
          '<div class="section-title"><h2>Bills in this claim</h2></div>' + gs.map(function (g) {
            return '<div class="vg-sub">' + (g.own ? "🚗 " : "🚚 ") + esc(g.label) + " · " + plural(g.count, "bill") + '</div><div class="card flush">' + g.rows.map(function (i) { return billRow(chosen[i]); }).join("") + "</div>";
          }).join("");
      })() +
      '<div class="card stack" style="margin-top:14px"><div class="eyebrow">Driver declaration</div>' +
      '<label class="check"><input type="checkbox" id="decl"><span>I confirm that all fuel receipts listed above relate to the company vehicle and that the information provided is correct. All original receipts are attached.</span></label>' +
      '<div class="field"><label>Your signature</label>' +
      (u.signature ? '<div class="row"><img class="sig-img" alt="Your saved signature" src="' + esc(u.signature) + '"><button type="button" class="link" data-act="change-sig">Change</button></div><span class="hint">Your saved signature is added to the claim.</span>'
        : '<div class="sig" id="d-sig"><canvas></canvas><div class="base"></div><div class="ph">Sign here with your finger</div></div><div class="spread"><span class="hint">Saved for your next claims, so you only sign once.</span><button type="button" class="link" data-act="sig-clear">Clear</button></div>') +
      "</div></div>" +
      '<div id="submit-msg" class="banner bad" style="margin-top:14px" hidden></div>' +
      '<div class="sticky-actions"><a class="btn" href="#/home">Cancel</a><button class="btn primary" data-act="create-claim">Create claim &amp; PDF</button></div>';
    return h;
  }

  function createClaim() {
    var open = billsWithMileage().filter(toClaimF).slice(0, CLAIM_MAX);
    var msg = document.getElementById("submit-msg"), problems = [];
    var sig = st.user.signature || (draftPad && !draftPad.isEmpty() ? draftPad.toDataURL() : "");
    if (!document.getElementById("decl").checked) problems.push("Tick the declaration to confirm.");
    if (!sig) problems.push("Sign in the signature box.");
    if (problems.length) {
      msg.hidden = false;
      msg.innerHTML = problems.map(esc).join("<br>");
      return;
    }
    var btn = document.querySelector('[data-act="create-claim"]');
    btn.disabled = true;
    btn.textContent = "Creating…";
    var gs = vehGroupsOf(open, st.user.vehicle || "", function (b) { return b.distance == null ? null : b.distance; });
    (st.user.signature ? Promise.resolve() : S.updateProfile({ signature: sig })).then(function () {
      return stampP(sig);
    }).then(function (sig) {
      return S.createClaim(open.map(function (b) { return b.id; }), { signature: sig, mileage: mileageOf(open), byVeh: vehSave(gs),
        vehicle: gs.length > 1 ? gs.map(function (g) { return g.label; }).join(", ") : "" }, st.bills);
    }).then(function (c) {
      st.justFinished = c.id;
      toast("Claim created");
      go("#/claim/" + c.id);
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = "Create claim & PDF";
      toast(e.message);
    });
  }

  function signatureSheet() {
    sheet('<h2>Your signature</h2><p class="sub" style="margin-top:-6px">It goes on every claim you create.</p><div class="stack">' +
      '<div class="sig" id="s-sig"><canvas></canvas><div class="base"></div><div class="ph">Sign here with your finger</div></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="s-save">Save signature</button></div></div>', function (el, close) {
      var pad = signaturePad(el.querySelector("#s-sig"));
      el.querySelector("#s-save").onclick = function () {
        if (pad.isEmpty()) { toast("Please sign first."); return; }
        S.updateProfile({ signature: pad.toDataURL() }).then(function () { close(); toast("Signature saved"); route(); });
      };
    });
  }

  // ---- monthly report ----

  function monthReport(m, source, claimsSource) {
    var all = billsWithMileage(source), list = all.filter(function (b) { return monthOf(b.date) === m; });
    var t = {
      count: list.length,
      km: sum(list, function (b) { return b.distance || 0; }),
      litres: sum(list, function (b) { return Number(b.litres) || 0; }),
      amount: sum(list, function (b) { return Number(b.amount) || 0; }),
      claimed: list.filter(function (b) { return b.claimId; }).length
    };
    var withKm = list.filter(function (b) { return b.distance; });
    var kmLitres = sum(withKm, function (b) { return Number(b.litres) || 0; });
    t.kmpl = kmLitres > 0 ? t.km / kmLitres : null;
    t.ppl = t.litres > 0 ? t.amount / t.litres : null;
    var claims = (claimsSource || st.mine).filter(function (c) { return monthOf(c.submissionDate) === m || list.some(function (b) { return b.claimId === c.id; }); });
    var own = list[0] ? ownPlateOf(list[0].ownerUid) : "";
    if (!own && !source && st.user) own = st.user.vehicle || "";
    return { month: m, label: monthLabel(m), bills: list, totals: t, claims: claims,
      byVeh: vehGroupsOf(list, own, function (b) { return b.distance == null ? null : b.distance; }) };
  }

  function viewReports(m) {
    var months = {};
    st.bills.forEach(function (b) { if (b.date) months[monthOf(b.date)] = 1; });
    var keys = Object.keys(months).sort().reverse();
    if (!keys.length) return '<h1>Monthly report</h1><div class="card empty"><b>No bills yet</b>Your monthly fuel report appears here once you add fuel bills.</div>';
    if (!m || keys.indexOf(m) < 0) m = keys[0];
    var rep = monthReport(m), t = rep.totals;
    var h = '<h1>Monthly report</h1><p class="sub">All your fuel bills for a month, as a PDF to share.</p>' +
      '<div class="chips" style="margin-bottom:14px">' + keys.map(function (k) { return '<a class="chip' + (k === m ? " on" : "") + '" href="' + myHref("reports") + "/" + k + '">' + esc(monthLabel(k)) + "</a>"; }).join("") + "</div>" +
      '<div class="kpis">' + kpi("Distance driven", t.km.toLocaleString(), "km", plural(t.count, "bill")) + kpi("Fuel cost", kd(t.amount), "KD", lit(t.litres) + " litres") +
      kpi("Average", t.kmpl ? t.kmpl.toFixed(1) : "—", "km/L", t.ppl ? t.ppl.toFixed(3) + " KD per litre" : "") +
      kpi("Claimed", t.claimed + " / " + t.count, "", plural(rep.claims.length, "claim")) + "</div>" +
      (rep.byVeh.length > 1 ? '<div class="section-title"><h2>By vehicle · ' + rep.byVeh.length + ' vehicles</h2></div>' + vehCards(rep.byVeh) : "") +
      '<div class="card stack" style="margin-top:14px"><label class="check"><input type="checkbox" id="rep-photos" checked><span>Include the bill photos in the PDF</span></label>' +
      '<div class="btn-row"><button class="btn primary" data-act="report-share" data-m="' + m + '">' + (canShare() ? ICON.whatsapp + "Share on WhatsApp" : ICON.share + "Share PDF") + "</button>" +
      '<button class="btn" data-act="report-pdf" data-m="' + m + '">' + ICON.pdf + "Download PDF</button></div></div>" +
      '<div class="section-title"><h2>Bills in ' + esc(rep.label) + '</h2></div><div class="card flush">' + rep.bills.slice().reverse().map(billRow).join("") + "</div>";
    return h;
  }

  function makeReportPdf(m, driverUid) {
    var profile = st.user, rep;
    if (driverUid && isOffice()) {
      rep = monthReport(m, st.allBills.filter(function (b) { return b.ownerUid === driverUid; }), st.all.filter(function (c) { return c.ownerUid === driverUid; }));
      profile = st.users.filter(function (u) { return u.uid === driverUid; })[0] || { name: (rep.bills[0] || {}).driverName || "" };
    } else {
      rep = monthReport(m);
    }
    var withPhotos = document.getElementById("rep-photos") ? document.getElementById("rep-photos").checked : true;
    toast("Preparing PDF…");
    return Promise.all(rep.bills.map(function (b) { return withPhotos ? getPhoto(null, b.photoId) : null; })).then(function (photos) {
      rep.bills.forEach(function (b) { b.claimNo = b.claimId ? claimNoOf(b.claimId) : ""; });
      return P.buildMonthly(rep, photos, profile, C, S.STATUS).output("blob");
    });
  }

  // ------------------------------------------------------------------ office (online, role "admin")

  function drivers() {
    var byUid = {};
    st.users.forEach(function (u) { if (!u.pending && (hasFuel(u) || st.allBills.some(function (b) { return b.ownerUid === u.uid; }))) byUid[u.uid] = { uid: u.uid, name: u.name, vehicle: u.vehicle, employeeId: u.employeeId, active: u.active !== false }; });
    st.allBills.forEach(function (b) { if (!byUid[b.ownerUid]) byUid[b.ownerUid] = { uid: b.ownerUid, name: b.driverName || "Driver", vehicle: "", active: true }; });
    return Object.keys(byUid).map(function (k) { return byUid[k]; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
  }

  function driverStats(d) {
    var month = monthOf(today());
    var bills = billsWithMileage(st.allBills.filter(function (b) { return b.ownerUid === d.uid; }));
    var open = bills.filter(toClaimF);
    var monthBills = bills.filter(function (b) { return monthOf(b.date) === month; });
    var waiting = st.all.filter(function (c) { return c.ownerUid === d.uid && (c.status === "submitted" || c.status === "verified" || c.status === "approved"); });
    var last = bills[bills.length - 1];
    var lastPlate = last ? (last.vehicleId ? (last.vehiclePlate || ((vehById(last.vehicleId) || {}).plate) || "") : (d.vehicle ? "own " + d.vehicle : "own vehicle")) : "";
    return {
      lastPlate: lastPlate, vehicles: vehGroupsOf(bills.filter(function (b) { return monthOf(b.date) === month; }), d.vehicle || "", function (b) { return b.distance == null ? null : b.distance; }).length,
      open: open.length, openKd: sum(open, function (b) { return Number(b.amount) || 0; }), openMileage: mileageOf(open.slice(0, CLAIM_MAX)),
      month: mileageOf(monthBills), monthKd: sum(monthBills, function (b) { return Number(b.amount) || 0; }), monthCount: monthBills.length,
      waiting: waiting.length, waitingKd: sum(waiting), lastOdo: last ? Number(last.odometer) : null, lastDate: last ? last.date : null
    };
  }

  /** The office person's own clock in / out and fuel bills, at the top of the dashboard (same as staff have on Home). */
  function myCorner() { return !clocks(st.user) ? "" : '<div class="section-title"><h2>My attendance</h2></div>' + attendanceCard(); }
  /** The person's own fuel bills (office accounts with Fuel allowance); shown at the top of the Fuel tab. */
  function myFuelCard() {
    var h = "";
    if (hasFuel(st.user)) {
      var open = st.bills.filter(toClaimF).length;
      h += '<div class="card spread my-fuel"><div><div class="eyebrow">My fuel bills</div><b>' + open + "</b> " +
        '<span class="sub" style="margin:0">own-money ' + (open === 1 ? "bill" : "bills") + " to claim</span></div><div class=\"row\">" +
        (open ? '<a class="btn small primary" href="#/make-claim">Create claim</a>' : "") +
        '<button class="btn small' + (open ? "" : " primary") + '" data-act="add-bill">' + ICON.camera + 'Add fuel bill</button><a class="btn small" href="#/mine">My fuel</a></div></div>';
    } else if (isAdmin()) {
      h += '<p class="sub" style="font-size:13px">Want to add your own fuel bills? Tick <b>Fuel allowance</b> for yourself on <a href="#/users">People</a>.</p>';
    }
    return h;
  }

  /**
   * Office dashboard (7.4): an operations overview in the style of logistics apps – header with today's headline numbers,
   * announcements, "Needs your action", today's KPIs, sites (warehouses), live activity and quick actions. Fuel lives in the Fuel tab.
   */
  function viewOfficeOnline() {
    var td = today(), c = tcfg(), d = { tiles: [], actions: [], feed: [], sites: {}, stats: [], quick: [] };
    mods().forEach(function (md) {
      if (!md.dash) return;
      try { var x = md.dash(); if (!x) return; ["tiles", "actions", "feed", "stats", "quick"].forEach(function (k) { if (x[k]) d[k] = d[k].concat(x[k]); }); if (x.sites) d.sites = x.sites; } catch (e) {}
    });
    var inNow = st.allAtt.filter(function (e) { return !e.outAt; });
    var people = (st.users || []).filter(function (u) { return clocks(u) && !u.pending && u.active !== false; }).length;
    var otMine = st.allOt.filter(function (o) { return otStep(o) && o.ownerUid !== st.user.uid; });
    var forMe = st.all.filter(function (cl) { var a = claimActions(cl); return a.indexOf("verify") >= 0 || a.indexOf("approve") >= 0; });
    var toPay = canApprove() ? st.all.filter(function (cl) { return cl.status === "approved"; }) : [];
    var pending = canAllow() ? st.users.filter(function (u) { return u.pending && u.active === false && u.role !== "admin"; }) : [];
    // things waiting for this person, most urgent first
    var acts = [];
    if (pending.length) acts.push({ n: pending.length, text: "new account" + (pending.length > 1 ? "s" : "") + " to allow", href: "#/home", tone: "bad", icon: "users", anchor: "waiting" });
    if (otMine.length) acts.push({ n: otMine.length, text: "overtime day" + (otMine.length > 1 ? "s" : "") + " to " + (otStep(otMine[0]) === "pay" ? "give final approval" : otStep(otMine[0]) === "ceo" ? "approve" : "check"), href: "#/time/ot", tone: "warn", icon: "clock" });
    if (forMe.length) acts.push({ n: forMe.length, text: "fuel claim" + (forMe.length > 1 ? "s" : "") + " to " + (canApprove() ? "approve" : "verify"), href: "#/claims", tone: "warn", icon: "fuel" });
    if (toPay.length) acts.push({ n: toPay.length, text: "fuel claim" + (toPay.length > 1 ? "s" : "") + " to pay", href: "#/claims", tone: "", icon: "money" });
    var li = locIssues(), lo = li.filter(function (x) { return x.why === "off"; }).length;
    if (li.length) acts.unshift({ n: li.length, text: (lo ? "location OFF" : "no location 20+ min") + (lo && lo < li.length ? " / no signal" : "") + ": " + li.map(function (x) { return x.name.split(" ")[0]; }).slice(0, 3).join(", ") + (li.length > 3 ? "…" : ""), href: "#/time/map", tone: "bad", icon: "pin" });
    acts = acts.concat(d.actions);
    var now = new Date();
    var head = '<div class="ops-hero"><div class="ops-top"><div><div class="ops-eyebrow">Operations schedule</div><h1>' + esc(now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })) + "</h1>" +
      '<div class="ops-sub">' + esc(CO || APP) + " · " + esc(roleName(roleKey(st.user))) + '</div></div><span class="ops-live"><i></i>Live</span></div>' +
      (window.EZSched ? EZSched.hero() : "") + "</div>";
    // 7.16.27 (owner): supervisors, managers and admins clock in / out too – their own card right under the schedule (management ticks stay out)
    // 8.9.144 (owner): people allowed on the business dashboard see only the BI card (+ their own clock in / out card) on Home
    if (window.EZBiz && EZBiz.only && EZBiz.only()) return EZBiz.home() + myCorner();
    // 8.9.220 (owner): a new customer order stays at the very top until somebody accepts it
    var h = (window.EZCustOrders && EZCustOrders.top ? EZCustOrders.top() : "") + head + (window.EZBiz && window.EZBiz.home ? window.EZBiz.home() : "") + myCorner() + payBanner() + banners();
    // needs your action
    h += '<div class="section-title" id="ops-act"><h2>Needs your action</h2></div>';
    h += acts.length ? '<div class="ops-acts">' + acts.map(function (a) {
      return '<a class="ops-act ' + (a.tone || "") + '" href="' + a.href + '"><span class="ops-ic">' + (ICON[a.icon] || ICON.bell) + '</span><b>' + a.n + "</b><span>" + esc(a.text) + "</span></a>";
    }).join("") + "</div>" : '<div class="card ops-clear">✓ All clear – nothing is waiting for you.</div>';
    if (pending.length) {
      h += '<div class="card stack" id="waiting" style="margin-top:12px;border-left:4px solid var(--warn)"><div class="spread"><h2>' + plural(pending.length, "person").replace("persons", "people") + " waiting to be allowed</h2></div>" +
        pending.map(function (u) {
          return '<div class="spread"><div class="row" style="gap:10px;align-items:center">' + avatar(u, "span", ' style="width:48px;height:48px"') + '<div><b>' + esc(u.name) + '</b><div class="sub" style="margin:0;font-size:13px">' + esc(u.phone && canSeeStaff() ? u.phone + " · " : "") + esc(u.email || "") + (u.department ? " · " + esc(u.department) : "") + (u.mgmt ? ' · <b>says: management / CEO</b>' : "") + "</div></div></div>" +
            '<div class="row"><button class="btn small good" data-act="allow-user" data-uid="' + esc(u.uid) + '">Allow</button>' + (isAdmin() ? '<a class="btn small" href="#/users">Details</a>' : "") + "</div></div>";
        }).join("") + "</div>";
    }
    if (st.allError) h += '<div class="banner bad" style="margin-top:12px">' + esc(st.allError) + "</div>";
    // today's numbers
    var tiles = [{ label: "Staff on site", value: inNow.length, unit: "of " + people, note: d.stats.map(function (x) { return x.label + ": " + x.value; }).join(" · ") || "clocked in now", href: "#/time/now", icon: "users", tone: "" }].concat(d.tiles);
    h += '<div class="section-title"><h2>Today</h2><a href="#/time/now">Who\'s in</a></div><div class="ops-tiles">' + tiles.map(function (t) {
      return '<a class="ops-tile ' + (t.tone || "") + '" href="' + t.href + '"><span class="ops-ic">' + (ICON[t.icon] || ICON.grid) + '</span><span class="lbl">' + esc(t.label) + '</span><b>' + esc(String(t.value)) + (t.unit ? "<small> " + esc(t.unit) + "</small>" : "") + "</b><span class=\"note\">" + esc(t.note || "") + "</span></a>";
    }).join("") + "</div>";
    // sites
    h += '<div class="section-title"><h2>Sites</h2></div><div class="ops-sites">' + c.warehouses.map(function (w) {
      var here = inNow.filter(function (e) { return e.warehouse === w.id; }), s = d.sites[w.id] || { inN: 0, outN: 0, inCbm: 0, outCbm: 0 };
      var names = here.slice(0, 4).map(function (e) { return avatar(userById(e.ownerUid).uid ? userById(e.ownerUid) : { name: e.staffName }, "span", ' title="' + esc(e.staffName || "") + '"'); }).join("");
      return '<div class="ops-site"><div class="spread"><b>' + esc(w.name) + '</b><span class="ops-dot ' + (here.length ? "on" : "") + '">' + (here.length ? "Active" : "Quiet") + "</span></div>" +
        '<div class="ops-ppl">' + (names || '<span class="sub" style="margin:0">Nobody clocked in</span>') + (here.length > 4 ? '<span class="more">+' + (here.length - 4) + "</span>" : "") + "</div>" +
        '<div class="ops-flow"><span class="in">▼ IN ' + s.inN + " · " + s.inCbm.toFixed(1) + ' CBM</span><span class="out">▲ OUT ' + s.outN + " · " + s.outCbm.toFixed(1) + " CBM</span></div></div>";
    }).join("") + (function () {
      var lv = inNow.filter(function (e) { return e.warehouse === LIVE_WH; });
      if (!lv.length) return "";
      return '<a class="ops-site ops-site-live" href="' + (canSeeStaff() ? "#/time/map" : "#/time/now") + '"><div class="spread"><b><i class="lv-dot"></i>LIVE · outside</b><span class="ops-dot on">' + lv.length + "</span></div>" +
        '<div class="ops-ppl" style="flex-direction:column;align-items:flex-start;gap:4px">' + lv.slice(0, 5).map(function (e) {
          return '<span class="sub" style="margin:0;font-size:13px">' + avatar(userById(e.ownerUid).uid ? userById(e.ownerUid) : { name: e.staffName }, "span") + " " + esc(e.staffName || "") + (e.inLoc && e.inLoc.place ? " · " + esc(e.inLoc.place) : "") + "</span>";
        }).join("") + (lv.length > 5 ? '<span class="more">+' + (lv.length - 5) + "</span>" : "") + "</div>" +
        (canSeeStaff() ? '<div class="ops-flow"><span>📍 See them on the Live map →</span></div>' : "") + "</a>";
    })() + "</div>";
    // live activity
    var feed = [];
    st.allAtt.filter(function (e) { return e.date === td; }).forEach(function (e) {
      feed.push({ at: e.inAt, icon: "●", tone: "good", text: (e.staffName || "") + " clocked in · " + whName(e.warehouse), href: "#/time/now" });
      if (e.outAt) feed.push({ at: e.outAt, icon: "○", tone: "", text: (e.staffName || "") + " clocked out · " + (e.outWarehouse ? outName(e) : whName(e.warehouse)), href: "#/time/entries" });
    });
    feed = feed.concat(d.feed).filter(function (x) { return x.at; }).sort(function (a, b) { return b.at - a.at; }).slice(0, 12);
    h += '<div class="section-title"><h2>Live activity</h2><span class="sub" style="margin:0">today</span></div>';
    h += feed.length ? '<div class="card ops-feed">' + feed.map(function (x) {
      return '<a class="ops-ev" href="' + x.href + '"><span class="t">' + clock(x.at) + '</span><span class="i ' + (x.tone || "") + '">' + esc(x.icon) + '</span><span class="x">' + esc(x.text) + "</span></a>";
    }).join("") + "</div>" : '<div class="card empty"><b>No activity yet today</b>Clock-ins, goods notes and finished tasks show here as they happen.</div>';
    // quick actions
    var quick = d.quick.concat([{ href: "#/news", label: "Announcement", icon: "bell" }, { href: "#/time/now", label: "Who's in", icon: "clock" }, { href: "#/claims", label: "Fuel", icon: "fuel" }])
      .concat(canSeeStaff() ? [{ href: "#/time/map", label: "Live map", icon: "pin" }, { href: "#/team", label: "Team", icon: "users" }] : []);
    h += '<div class="section-title"><h2>Quick actions</h2></div><div class="ops-quick">' + quick.map(function (q) {
      return '<a class="ops-q" href="' + q.href + '"><span class="ops-ic">' + (ICON[q.icon] || ICON.plus) + "</span>" + esc(q.label) + "</a>";
    }).join("") + "</div>";
    return h;
  }

  /** Fuel tab (office): fuel KPIs, drivers, claims to verify / approve / pay, latest bills (moved here from the dashboard in 7.4). */
  function viewFuelOffice() {
    var month = monthOf(today()), ds = drivers();
    var waiting = st.all.filter(function (c) { return c.status === "submitted"; });
    var verified = st.all.filter(function (c) { return c.status === "verified"; });
    var toPay = st.all.filter(function (c) { return c.status === "approved"; });
    var forMe = st.all.filter(function (c) { var a = claimActions(c); return a.indexOf("verify") >= 0 || a.indexOf("approve") >= 0; });
    var pending = canAllow() ? st.users.filter(function (u) { return u.pending && u.active === false && u.role !== "admin"; }) : [];
    var paidMonth = st.all.filter(function (c) { return c.status === "paid" && c.paidAt && monthOf(dateOf(c.paidAt)) === month; });
    var monthBills = billsWithMileage(st.allBills).filter(function (b) { return monthOf(b.date) === month; });
    var h = '<div class="spread"><h1>Fuel</h1><span class="row"><a class="btn small" href="#/reports">Monthly reports</a><a class="btn small" href="#/claims/all">All claims</a></span></div>' +
      '<p class="sub">Fuel bills and claims from drivers · ' + esc(monthLabel(month)) + "</p>";
    if (window.EZGen) h += EZGen.card(); // 8.6.18 the animated Generator tile right at the top of Fuel
    if (window.EZFuelCard) h += EZFuelCard.tile(); // 8.9.122 fuel cards: balance, recharges, low alerts
    h += myFuelCard();
    h += fuelPricesCard();

    if (st.allError) h += '<div class="banner bad" style="margin-bottom:14px">' + esc(st.allError) + "</div>";
    h += '<div class="kpis">' +
      kpi("Drivers", ds.filter(function (d) { return d.active; }).length, "", ds.filter(function (d) { return driverStats(d).open > 0; }).length + " with bills to claim") +
      kpi("To verify", waiting.length, "", kd(sum(waiting)) + " KD", waiting.length > 0 && !canApprove()) +
      kpi("Verified, to approve", verified.length, "", kd(sum(verified)) + " KD", verified.length > 0 && canApprove()) +
      kpi("Approved, to pay", kd(sum(toPay)), "KD", plural(toPay.length, "claim")) + "</div><div class=\"kpis\" style=\"margin-top:10px\">" +
      kpi("Fuel this month", kd(sum(monthBills, function (b) { return Number(b.amount) || 0; })), "KD", plural(monthBills.length, "bill")) +
      kpi("Claims paid this month", kd(sum(paidMonth, paidAmt)), "KD", plural(paidMonth.length, "claim")) + "</div>";

    h += '<div class="section-title"><h2>Drivers</h2><span class="row"><button class="btn small" data-act="bills-csv">' + ICON.pdf + 'Bills (Excel)</button><button class="btn small" data-act="claims-csv">' + ICON.pdf + "Claims (Excel)</button></span></div>";
    if (!ds.length) {
      h += '<div class="card empty"><b>No drivers yet</b>Drivers appear here once they create their account in the app.</div>';
    } else {
      h += '<div class="card flush table-wrap"><table><thead><tr><th>Driver</th><th>To claim (own money)</th><th class="r">To claim KD</th><th class="r">Last odometer</th><th class="r">Km this month</th><th class="r">km/L this month</th><th class="r">Waiting KD</th></tr></thead><tbody>' +
        ds.map(function (d) {
          var x = driverStats(d);
          return '<tr><td><a href="#/all-bills/' + esc(d.uid) + '"><b>' + esc(d.name) + "</b></a><br><span class=\"sub\" style=\"font-size:12px\">" + esc(d.vehicle || "") + (d.active ? "" : " · turned off") + "</span></td>" +
            '<td><span style="font-size:12.5px">' + (x.open ? plural(x.open, "bill") : "—") + "</span></td>" +
            '<td class="r">' + kd(x.openKd) + '</td><td class="r">' + (x.lastOdo ? x.lastOdo.toLocaleString() + "<br><span class=\"sub\" style=\"font-size:12px\">" + esc(x.lastPlate ? x.lastPlate + " · " : "") + esc(fmtDate(x.lastDate)) + "</span>" : "—") + "</td>" +
            '<td class="r">' + (x.month ? x.month.km.toLocaleString() : "0") + '</td><td class="r">' + (x.month && x.month.kmpl ? x.month.kmpl.toFixed(1) : "—") + "</td>" +
            '<td class="r">' + (x.waiting ? kd(x.waitingKd) + "<br><span class=\"sub\" style=\"font-size:12px\">" + plural(x.waiting, "claim") + "</span>" : "—") + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    h += '<div class="section-title"><h2>' + (canApprove() ? "Claims to verify and approve" : "Claims to verify") + '</h2><a href="#/claims/all">All claims</a></div>';
    h += forMe.length ? '<div class="card flush list">' + forMe.map(function (c) { return claimItem(c, false, true); }).join("") + "</div>"
      : '<div class="card empty"><b>Nothing waiting for you</b>New claims from drivers appear here straight away.</div>';
    if (toPay.length && canApprove()) {
      h += '<div class="section-title"><h2>Approved, to pay</h2></div><div class="card flush list">' + toPay.map(function (c) { return claimItem(c, false, true); }).join("") + "</div>";
    }
    var latest = billsWithMileage(st.allBills).slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); }).slice(0, 8);
    h += '<div class="section-title"><h2>Latest bills</h2><a href="#/all-bills">All bills</a></div>';
    h += latest.length ? '<div class="card flush">' + latest.map(billRow).join("") + "</div>" : '<div class="card empty"><b>No bills yet</b></div>';
    return h;
  }

  function viewAllBills(uid) {
    var ds = drivers(), sel = uid || "all";
    var pool = sel === "all" ? st.allBills : st.allBills.filter(function (b) { return b.ownerUid === sel; });
    // mileage is worked out per driver
    var withKm = [];
    ds.forEach(function (d) { withKm = withKm.concat(billsWithMileage(st.allBills.filter(function (b) { return b.ownerUid === d.uid; }))); });
    var list = withKm.filter(function (b) { return pool.indexOf(st.allBills.filter(function (x) { return x.id === b.id; })[0]) >= 0; })
      .sort(function (a, b) { return (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0); });
    var h = '<div class="spread"><h1>All bills</h1><button class="btn small" data-act="bills-csv">' + ICON.pdf + "Export Excel (CSV)</button></div>" +
      '<p class="sub">' + plural(list.length, "bill") + " · " + kd(sum(list, function (b) { return Number(b.amount) || 0; })) + " KD · " + list.filter(toClaimF).length + " to claim (own money)</p>" +
      '<div class="chips" style="margin-bottom:12px"><a class="chip' + (sel === "all" ? " on" : "") + '" href="#/all-bills">All drivers</a>' +
      ds.map(function (d) { return '<a class="chip' + (sel === d.uid ? " on" : "") + '" href="#/all-bills/' + esc(d.uid) + '">' + esc(d.name) + "</a>"; }).join("") + "</div>";
    if (sel !== "all") {
      var x = driverStats(ds.filter(function (d) { return d.uid === sel; })[0] || { uid: sel });
      h += '<div class="kpis" style="margin-bottom:12px">' + kpi("To claim (own money)", x.open, "", kd(x.openKd) + " KD") +
        kpi("Last odometer", x.lastOdo ? x.lastOdo.toLocaleString() : "—", "km", (x.lastPlate ? x.lastPlate + " · " : "") + (x.lastDate ? fmtDate(x.lastDate) : "")) +
        kpi("This month", x.month ? x.month.km.toLocaleString() : "0", "km", (x.month && x.month.kmpl ? x.month.kmpl.toFixed(1) + " km/L" : "") + (x.vehicles > 1 ? " · " + x.vehicles + " vehicles" : "")) +
        kpi("Waiting for payment", kd(x.waitingKd), "KD", plural(x.waiting, "claim")) + "</div>" +
        '<div style="margin-bottom:12px"><a class="btn small" href="#/reports/' + monthOf(today()) + "/" + esc(sel) + '">Monthly report for this driver</a></div>';
    }
    h += list.length ? '<div class="card flush">' + list.map(billRow).join("") + "</div>" : '<div class="card empty"><b>No bills</b></div>';
    return h;
  }

  function viewAllClaims() {
    var f = st.filter.status, keys = ["all", "submitted", "verified", "approved", "paid", "returned", "rejected"];
    var counts = {};
    st.all.forEach(function (c) { counts[c.status] = (counts[c.status] || 0) + 1; });
    var list = st.all.filter(function (c) { return f === "all" || c.status === f; });
    var h = '<div class="spread"><h1>All claims</h1><button class="btn small" data-act="claims-csv">' + ICON.pdf + "Export Excel (CSV)</button></div>" +
      '<p class="sub">' + plural(st.all.length, "claim") + " · " + kd(sum(st.all.filter(function (c) { return c.status === "paid"; }), paidAmt)) + ' KD paid</p><div class="chips" style="margin-bottom:14px">';
    keys.forEach(function (k) {
      h += '<button class="chip' + (f === k ? " on" : "") + '" data-act="filter-status" data-v="' + k + '">' + (k === "all" ? "All" : k === "submitted" ? "To verify" : k === "verified" ? "Verified, to approve" : k === "approved" ? "Approved, to pay" : S.STATUS[k].label) + '<span class="n">' + (k === "all" ? st.all.length : counts[k] || 0) + "</span></button>";
    });
    h += "</div>";
    return h + (list.length ? '<div class="card flush list">' + list.map(function (c) { return claimItem(c, false, true); }).join("") + "</div>" : '<div class="card empty"><b>No claims</b></div>');
  }

  function viewOfficeReports(m, uid) {
    var ds = drivers();
    if (!ds.length) return '<h1>Reports</h1><div class="card empty"><b>No drivers yet</b></div>';
    uid = uid || ds[0].uid;
    var src = st.allBills.filter(function (b) { return b.ownerUid === uid; });
    var months = {};
    src.forEach(function (b) { if (b.date) months[monthOf(b.date)] = 1; });
    var keys = Object.keys(months).sort().reverse();
    if (!m || keys.indexOf(m) < 0) m = keys[0] || monthOf(today());
    var rep = monthReport(m, src, st.all.filter(function (c) { return c.ownerUid === uid; })), t = rep.totals;
    var h = '<h1>Monthly reports</h1><p class="sub">Pick a driver and a month, then download or share the PDF.</p>' +
      '<div class="chips" style="margin-bottom:10px">' + ds.map(function (d) { return '<a class="chip' + (d.uid === uid ? " on" : "") + '" href="#/reports/' + m + "/" + esc(d.uid) + '">' + esc(d.name) + "</a>"; }).join("") + "</div>" +
      '<div class="chips" style="margin-bottom:14px">' + (keys.length ? keys.map(function (k) { return '<a class="chip' + (k === m ? " on" : "") + '" href="#/reports/' + k + "/" + esc(uid) + '">' + esc(monthLabel(k)) + "</a>"; }).join("") : '<span class="sub">No bills yet</span>') + "</div>" +
      '<div class="kpis">' + kpi("Distance driven", t.km.toLocaleString(), "km", plural(t.count, "bill")) + kpi("Fuel cost", kd(t.amount), "KD", lit(t.litres) + " litres") +
      kpi("Average", t.kmpl ? t.kmpl.toFixed(1) : "—", "km/L", t.ppl ? t.ppl.toFixed(3) + " KD per litre" : "") + kpi("Claimed", t.claimed + " / " + t.count, "", plural(rep.claims.length, "claim")) + "</div>" +
      (rep.byVeh.length > 1 ? '<div class="section-title"><h2>By vehicle · ' + rep.byVeh.length + ' vehicles</h2></div>' + vehCards(rep.byVeh) : "") +
      '<div class="card stack" style="margin-top:14px"><label class="check"><input type="checkbox" id="rep-photos" checked><span>Include the bill photos in the PDF</span></label>' +
      '<div class="btn-row"><button class="btn primary" data-act="report-pdf" data-m="' + m + '" data-driver="' + esc(uid) + '">' + ICON.pdf + "Download PDF</button>" +
      (canShare() ? '<button class="btn" data-act="report-share" data-m="' + m + '" data-driver="' + esc(uid) + '">' + ICON.share + "Share PDF</button>" : "") + "</div></div>" +
      '<div class="section-title"><h2>Bills in ' + esc(rep.label) + '</h2></div><div class="card flush">' + (rep.bills.length ? rep.bills.slice().reverse().map(billRow).join("") : '<div class="empty">No bills this month</div>') + "</div>";
    return h;
  }

  function csvLine(r) {
    return r.map(function (v) {
      v = String(v === undefined || v === null ? "" : v);
      if (/^[=+\-@]/.test(v)) v = "'" + v;
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }).join(",");
  }

  function exportBillsCsv() {
    var rows = [["Driver", "Employee ID", "Vehicle", "Company / own", "Date", "Fuel Station", "Odometer (km)", "Distance since previous (km)", "Litres", "Amount (KD)", "km/L", "KD per litre", "Claim No", "Photo"]];
    drivers().forEach(function (d) {
      billsWithMileage(st.allBills.filter(function (b) { return b.ownerUid === d.uid; })).forEach(function (b) {
        rows.push([d.name, d.employeeId || "", (b.vehicleId ? (b.vehiclePlate || ((vehById(b.vehicleId) || {}).plate) || "") : (d.vehicle || "")) + (vehNameOf(b.vehicleId || "", b.ownerUid) ? " · " + vehNameOf(b.vehicleId || "", b.ownerUid) : ""), b.vehicleId ? "Company" : "Own", b.date, b.station, b.odometer, b.distance || "", lit(b.litres), kd(b.amount),
          b.kmpl ? b.kmpl.toFixed(1) : "", b.ppl ? b.ppl.toFixed(3) : "", b.claimId ? claimNoOf(b.claimId) : "", b.photoId ? "Yes" : "No"]);
      });
    });
    saveFile(new Blob(["\ufeff" + rows.map(csvLine).join("\r\n")], { type: "text/csv" }), "Fuel bills " + today() + ".csv");
  }

  function exportClaimsCsv() {
    var rows = [["Claim No", "Driver", "Employee ID", "Vehicle", "Period From", "Period To", "Submitted", "Bills", "Litres", "Amount (KD)", "Distance (km)", "Average km/L", "Vehicles", "By vehicle", "Status", "Verified By", "Approved KD", "Approved By", "Paid On", "Paid Amount (KD)", "Payment Ref", "Remarks"]];
    st.all.forEach(function (c) {
      var m = claimMileage(c);
      rows.push([c.claimNo, c.driverName, c.employeeId, c.vehicle, c.periodFrom, c.periodTo, c.submissionDate, c.totals.count, lit(c.totals.litres), kd(c.totals.amount),
        m ? m.km : "", m && m.kmpl ? m.kmpl.toFixed(1) : "", (function () { var g = claimVeh(c); return g.length; })(),
        claimVeh(c).map(function (g) { return g.label + ": " + g.count + " bills, " + (g.km || 0) + " km, " + lit(g.litres) + " L, " + kd(g.amount) + " KD" + (g.kmpl ? ", " + g.kmpl.toFixed(1) + " km/L" : ""); }).join(" | "),
        (S.STATUS[c.status] || {}).label || c.status,
        c.verifiedBy || "", c.approvedAt ? kd(c.amountApproved) : "", c.approvedBy || "",
        c.paidAt ? dateOf(c.paidAt) : "", c.status === "paid" ? kd(paidAmt(c)) : "", c.paidRef || "", c.remarks || ""]);
    });
    saveFile(new Blob(["\ufeff" + rows.map(csvLine).join("\r\n")], { type: "text/csv" }), "Fuel claims " + today() + ".csv");
  }

  // ---- upload what a driver saved on the phone before the app went online ----

  function uploadBanner() {
    if (LOCAL || !S.localData) return "";
    var d = S.localData();
    if (!d) return "";
    return '<div class="banner info stack" style="margin-bottom:14px"><div><b>' + plural(d.bills.length, "bill") + " and " + plural(d.claims.length, "claim") +
      "</b> saved on this phone aren't online yet. Upload them so the office can see them.</div>" +
      '<div class="btn-row"><button class="btn primary" data-act="upload-local">Upload now</button><button class="btn" data-act="skip-upload">Not these</button></div></div>';
  }

  function uploadLocal(btn) {
    btn.disabled = true;
    S.uploadLocal(function (done, total) { btn.textContent = "Uploading " + done + " / " + total + "…"; })
      .then(function (n) { toast("Uploaded " + n + " items"); route(); })
      .catch(function (e) { btn.disabled = false; btn.textContent = "Upload now"; toast(e.message); });
  }

  // ------------------------------------------------------------------ attendance & overtime (online only)

  var TIME_DEFAULTS = {
    // each company's starting values come from config.js; the admin changes them later in Company settings
    warehouses: C.warehouses || [{ id: "ardiya", name: "Ardiya" }, { id: "shuaiba", name: "Shuaiba" }, { id: "mina", name: "Mina Abdulla" }, { id: "yard", name: "Open Yard" }],
    shifts: C.shifts || [{ id: "morning", name: "Morning", start: "06:00", end: "16:00", otFrom: "16:00" }, { id: "day", name: "Day", start: "08:00", end: "18:00", otFrom: "18:00" }],
    // calc 1 = overtime is the time worked after the shift's "OT from" time, paid hourKD per hour (Friday / holidays: every hour),
    // rounded down to roundTo minutes; calc 0 = the older rule (hours beyond standardHours, salary-based rates ×normal/rest/holiday)
    ot: Object.assign({ calc: 1, hourKD: 1.5, roundTo: 30, standardHours: 10, daysPerMonth: 26, hoursPerDay: 8, normal: 1.25, rest: 1.5, holiday: 2, restDay: 5, roundMin: 15 }, C.ot || {}),
    holidays: []
  };

  var WORK_MIN = 600; // 8.9.72: the normal working day is 10 hours
  function hhmmOf(min) { min = ((min % 1440) + 1440) % 1440; return ("0" + Math.floor(min / 60)).slice(-2) + ":" + ("0" + (min % 60)).slice(-2); }
  var REG_SHIFTS = [{ id: "regular", name: "Regular", start: "08:00", end: "17:00", noOt: true }, { id: "regular6", name: "Regular", start: "06:00", end: "17:00", noOt: true }];
  function tcfg() {
    var s = st.settings || {}, d = TIME_DEFAULTS;
    var ot = {};
    for (var k in d.ot) ot[k] = s.ot && s.ot[k] !== undefined && s.ot[k] !== "" ? Number(s.ot[k]) : d.ot[k];
    var shifts = (s.shifts && s.shifts.length ? s.shifts : d.shifts).slice();
    // 8.6.4 (owner): a "Regular" shift is always offered – fixed working time, clock in / out, never overtime
    // 8.6.5 (owner): also "Regular 6 to 5 pm, no O/T". Built-in ones are added when missing (name / times can be changed, not removed).
    REG_SHIFTS.forEach(function (r) { if (!shifts.some(function (x) { return x.id === r.id; })) shifts.push(Object.assign({}, r)); });
    // 8.9.72 (owner: "regular working is 10 hours – 8 am starts → OT from 6 pm, 6 am starts → OT from 4 pm"): every shift with overtime
    // ends, and its overtime starts, exactly 10 hours after its start time (a saved "Overtime from" / end time no longer counts)
    ot.hourKD = 1.5; // 8.9.74 (owner): overtime is paid 1.500 KD per hour
    shifts = shifts.map(function (x) { if (x.noOt) return x; var e = hhmmOf(minsOf(x.start) + WORK_MIN); return Object.assign({}, x, { end: e, otFrom: e }); });
    return { warehouses: s.warehouses && s.warehouses.length ? s.warehouses : d.warehouses, shifts: shifts,
      ot: ot, holidays: s.holidays || [], mapsKey: s.mapsKey || C.mapsKey || "" };
  }
  function hm(min) {
    min = Math.max(0, Math.round(min || 0));
    var h = Math.floor(min / 60), m = min % 60;
    return h ? h + "h " + ("0" + m).slice(-2) + "m" : m + "m";
  }
  function hours(min) { return (Math.round((min || 0) / 60 * 100) / 100).toFixed(2); }
  function clock(ms) { return ms ? new Date(ms).toTimeString().slice(0, 5) : "--:--"; }
  function dateOf(ms) { var d = new Date(ms); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function minsOf(hhmm) { var p = String(hhmm || "0:0").split(":"); return Number(p[0]) * 60 + Number(p[1] || 0); }
  function whName(id) { if (id === "other") return "LIVE"; var w = tcfg().warehouses.filter(function (x) { return x.id === id; })[0]; return w ? w.name : id || "—"; }
  /** Where the person finished: a warehouse, or "Other place: what they typed". */
  function outName(e) { return e.outWarehouse === "other" ? "LIVE" + (e.outLoc && e.outLoc.place ? ": " + e.outLoc.place : "") : whName(e.outWarehouse); }
  /** "2.4 km from Shuaiba" for the nearest warehouse with a location set. */
  function nearestText(loc) {
    if (!loc || !loc.lat) return "";
    var best = null;
    tcfg().warehouses.forEach(function (w) { if (w.lat) { var d = distM(loc, w); if (!best || d < best.d) best = { d: d, w: w }; } });
    return best ? (best.d >= 1000 ? (best.d / 1000).toFixed(1) + " km" : best.d + " m") + " from " + best.w.name : "";
  }
  /** 8.9.46 (owner: "only at the added warehouse location; out of range only LIVE"): is this location inside the warehouse's range?
   *  A little of the phone's accuracy (up to 150 m) is allowed, so a weak signal inside the building still works. A warehouse without a saved GPS
   *  location can't be checked (allowed – set its location in Company settings). */
  function whRange(whId, loc) {
    var w = tcfg().warehouses.filter(function (x) { return x.id === whId; })[0];
    if (!w || !w.lat) return { ok: true, noGps: true, w: w };
    if (!loc || !loc.lat) return { ok: false, noLoc: true, w: w };
    // 8.9.60 (owner: "some people can't clock in at Mina Abdulla – allow whatever they tap, as long as they are within range"):
    // at least 300 m, plus the phone's own accuracy up to 300 m (big yards / steel buildings give rough fixes).
    var d = distM(loc, w), r = Math.max(Number(w.radius) || 300, 300);
    return { ok: d <= r + Math.min(Number(loc.acc) || 0, 300), d: d, r: r, w: w, near: nearestWarehouse(loc) };
  }
  /** 8.9.60: out of range on the first reading → take one fresh, accurate GPS reading (up to 15 s) and use whichever is in range / closer. */
  function rangeCheck(whId, loc) {
    var rg = whRange(whId, loc);
    if (rg.ok || rg.noGps || !navigator.geolocation) return Promise.resolve({ loc: loc, rg: rg });
    toast("Checking your location again (GPS)…");
    return new Promise(function (res) {
      var done = false, fin = function (l2) {
        if (done) return; done = true;
        if (!l2) return res({ loc: loc, rg: rg });
        var r2 = whRange(whId, l2);
        res(r2.ok || !loc || (r2.d != null && rg.d != null && r2.d < rg.d) || rg.noLoc ? { loc: l2, rg: r2 } : { loc: loc, rg: rg });
      };
      setTimeout(function () { fin(null); }, 16000);
      navigator.geolocation.getCurrentPosition(function (p) {
        fin({ lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6, acc: Math.round(p.coords.accuracy) });
      }, function () { fin(null); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    }).then(function (x) {
      // still refused: tell the office once a day per person + warehouse, so a wrong warehouse pin is noticed quickly
      if (!x.rg.ok && !x.rg.noLoc && x.rg.w) {
        var k = "ezstaff-oor-" + st.user.uid + "-" + whId + "-" + today();
        try { if (!localStorage.getItem(k)) { localStorage.setItem(k, "1"); ping(["_managers"], { title: "📍 " + (st.user.name || "Someone") + " couldn't clock in at " + x.rg.w.name,
          body: farTxt(x.rg.d) + " from the saved " + x.rg.w.name + " location (GPS ±" + (x.loc.acc || "?") + " m, allowed " + x.rg.r + " m). If they really were there, set the warehouse location again in Company settings.",
          href: "#/settings" }); } } catch (e) {}
      }
      return x;
    });
  }
  function farTxt(d) { return d >= 1000 ? (d / 1000).toFixed(1) + " km" : d + " m"; }
  /** Out of range: says where they are and offers LIVE (working outside) instead. */
  function outOfRange(whId, rg, loc, retry) {
    var near = rg.near && rg.near !== whId ? whName(rg.near) : "";
    sheet('<h2 style="margin:0 0 6px">📍 You are not at ' + esc(rg.w ? rg.w.name : whName(whId)) + "</h2>" +
      '<div class="banner bad" style="font-size:14px">' + (rg.noLoc ? "Your location could not be found. " + esc(locHelp()) + "<br>You can clock in only at the warehouse, with location on."
        : "You are <b>" + farTxt(rg.d) + "</b> from " + esc(rg.w.name) + " (allowed: " + rg.r + " m)." + (near ? "<br>Your location shows you at <b>" + esc(near) + "</b> – tap " + esc(near) + " instead." : "") +
          (!near ? '<br><span style="font-size:13px">Really at ' + esc(rg.w.name) + "? Step outside / near a door and tap ↻ Try again. The office has been told, in case the warehouse location needs fixing.</span>" : "")) + "</div>" +
      '<p class="sub" style="margin:10px 0">Working outside a warehouse (delivery, customer site, errand)? Clock in on <b>LIVE</b> – your location is shared with the office.</p>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn" id="oor-again">↻ Try again</button>' +
      (near ? '<button class="btn primary" id="oor-near">' + esc(near) + "</button>" : "") + '<button class="btn bad" id="oor-live"><i class="lv-dot"></i>LIVE</button></div>', function (box, close) {
      box.querySelector("#oor-again").onclick = function () { close(); retry(whId); };
      var nb = box.querySelector("#oor-near"); if (nb) nb.onclick = function () { close(); retry(rg.near); };
      box.querySelector("#oor-live").onclick = function () { close(); retry(LIVE_WH); };
    });
  }
  function mapLink(loc) { return loc && loc.lat ? "https://www.google.com/maps?q=" + loc.lat + "," + loc.lng : ""; }
  function userById(uid) { return uid === st.user.uid ? st.user : st.users.filter(function (u) { return u.uid === uid; })[0] || { uid: uid, name: "" }; }
  function shiftOf(u) { var sh = tcfg().shifts; return sh.filter(function (x) { return x.id === (u && u.shiftId); })[0] || sh[0]; }
  function shiftMin(sh) { var m = minsOf(sh.end) - minsOf(sh.start); return m <= 0 ? m + 1440 : m; }
  function shiftLabel(sh) { return sh.name + " " + sh.start + "–" + sh.end + (sh.noOt ? " · no OT" : ""); }
  /** When overtime starts for a shift: its "Overtime from" time, or when the shift ends. */
  function otFromOf(sh) { return sh && sh.otFrom ? sh.otFrom : sh && sh.end ? sh.end : "18:00"; }
  /** 8.9.72: the moment overtime starts on this date = shift start + 10 h (past midnight goes to the next day) */
  function otFromMs(date, sh) {
    var base = new Date(date + "T00:00:00").getTime();
    if (sh && !sh.noOt && sh.start) return base + (minsOf(sh.start) + WORK_MIN) * 60000;
    return new Date(date + "T" + otFromOf(sh) + ":00").getTime();
  }
  function fixedOt() { return Number(tcfg().ot.calc) === 1; }
  /** 8.9.73 (owner: "full shift 10 hrs, start times 8 am and 6 am – follow from there"): the shift of a day follows the first clock-in –
   *  the overtime shift whose start is nearest (6 am shift when in before 7:00, else 8 am shift). A Regular (no OT) person keeps their shift. */
  function shiftAt(u, inAt) {
    var own = shiftOf(u);
    if ((u && u.shiftId && own.noOt) || !inAt) return own;
    var d = new Date(inAt), m = d.getHours() * 60 + d.getMinutes(), best = null, bd = 1e9;
    tcfg().shifts.forEach(function (x) {
      if (x.noOt || !x.start) return;
      var k = Math.abs(minsOf(x.start) - m); k = Math.min(k, 1440 - k);
      if (k < bd || (k === bd && minsOf(x.start) > minsOf(best.start))) { best = x; bd = k; }
    });
    return best || own;
  }
  function firstIn(entries, date) {
    var t = entries.filter(function (e) { return e.date === date && e.inAt; }).map(function (e) { return e.inAt; }).sort(function (a, b) { return a - b; });
    // 8.9.168: on strict days a sign-in between midnight and 4 am is the end of last night's work, not the start of the day
    if (strictRange(date)) { var d = t.filter(function (x) { return new Date(x).getHours() >= 4; }); if (d.length) return d[0]; }
    return t[0] || 0;
  }

  // ---- 8.9.168 (owner: "very strict: 8 am → 6 pm automatically signed out; overtime only after they sign in again; forgot = no OT") ----
  // settings/appcfg.autoOut {on, from, ranges: [{from, to}]} – switched on by the main owner in App settings with a start date. Days before
  // the start date (and after switching off) keep the old calculation. The server does the same every 5 minutes (functions/autoout.js).
  function strictRange(date) {
    return !LOCAL && fixedOt() && ((st.autoCfg && st.autoCfg.ranges) || []).some(function (r) { return r && r.from && r.from <= date && (!r.to || date <= r.to); });
  }
  /** Is this day strict for this person? Only people with overtime: not managers / admins, not Regular (no-OT) shifts. */
  function strictDay(u, date) { return strictRange(date) && clocks(u) && !noOt(u); }
  /** The moment the app signs this person out on that day (0 = not on this day). */
  function autoCut(u, date, entries) { var f = strictDay(u, date) ? firstIn(entries, date) : 0; return f ? otFromMs(date, shiftAt(u, f)) : 0; }
  /** Overtime / attendance by hand that gives overtime: on strict days only EZ Management. */
  function handOt(u, date) { return canPeople() || !strictDay(u, date); }
  /** The day a new stay belongs to: switching warehouse after midnight stays on the day the work started. */
  function dutyDate(open) { return open && open.date < today() && Date.now() - open.inAt < 20 * 3600000 ? open.date : today(); }
  var autoBusy = {};
  function autoOutTick() {
    if (LOCAL || !st.user || !st.autoCfg || !st.setLoaded || !S.autoOut) return;
    var t = Date.now(), me = st.user.uid;
    var due = function (list, u, wait) {
      return list.filter(function (e) { return e.ownerUid === u.uid && !e.outAt && e.inAt && !autoBusy[e.id]; }).map(function (e) {
        var c = autoCut(u, e.date, list.filter(function (x) { return x.ownerUid === u.uid; }));
        return c && e.inAt < c && t >= c + wait ? { e: e, cut: c } : null;
      }).filter(Boolean);
    };
    if (st.attLoaded) due(st.att, st.user, 0).forEach(function (x) {
      if (t - x.cut > 11.9 * 3600000) return; // too late for the person's own phone (rules: 12 hours) – the server / office does it
      autoBusy[x.e.id] = 1;
      S.autoOut(x.e.id, x.cut, true).then(function () {
        syncOtDay(me, x.e.date, st.att.map(function (y) { return y.id === x.e.id ? Object.assign({}, y, { outAt: x.cut }) : y; }));
      }).catch(function () { setTimeout(function () { delete autoBusy[x.e.id]; }, 60000); });
      if (t - x.cut < 30 * 60000) autoOutSheet(x.cut);
    });
    if (!isOffice()) return;
    (st.users || []).forEach(function (u) {
      if (u.uid === me) return;
      due(st.allAtt, u, 120000).forEach(function (x) { // two minutes later: the person's phone or the server normally did it already
        autoBusy[x.e.id] = 1;
        S.autoOut(x.e.id, x.cut, false).then(function (did) {
          if (did) ping([u.uid], { title: "⏰ Signed out at " + ampm(x.cut), body: "Your 10 working hours are finished. Working overtime? Open the app and sign in again – overtime counts only from then.", href: "#/", prio: "high" });
        }).catch(function () { setTimeout(function () { delete autoBusy[x.e.id]; }, 60000); });
      });
    });
  }
  setInterval(function () { try { autoOutTick(); } catch (e) {} }, 15000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) { try { autoOutTick(); } catch (e) {} } });
  function autoOutSheet(cut) {
    sheet('<h2 style="margin:0 0 8px">⏰ Your 10 working hours are finished</h2><p style="margin:0 0 6px">You are signed out at <b>' + ampm(cut) + '</b>.</p>' +
      '<div class="banner warn"><b>Working overtime?</b> <span>Sign in again now. Overtime counts only from the time you sign in again.</span></div>' +
      '<div class="btn-row" style="margin-top:12px"><button class="btn" data-close>I am finished</button><button class="btn primary" id="ao-again">Sign in again</button></div>', function (box, close) {
      box.querySelector("#ao-again").onclick = function () {
        close(); if (location.hash !== "#/") location.hash = "#/";
        setTimeout(function () { var c = document.querySelector(".att-card"); if (c) c.scrollIntoView({ block: "center" }); }, 500);
      };
    });
  }

  // ---- overtime approval in three steps: supervisor/manager checks (customer + details) → CEO approves (hours, KD) → HR/admin adds to payroll
  var OT_WAIT = ["pending", "checked", "ceo"];
  function isCEO() { return !LOCAL && isOffice() && (st.user.ceo === true || (canPeople() && !!st.owner)); }
  function isHR() { return !LOCAL && isOffice() && (st.user.hr === true || st.user.ceo === true || (canPeople() && !!st.owner)); }
  /** What this person should do with an overtime day now: "check", "ceo", "pay" or "". Never their own. */
  function otStep(o) {
    if (!o || o.ownerUid === st.user.uid) return "";
    if (o.status === "pending" && !(o.otMin > 0) && !o.manual) return ""; // 8.9.72: recalculated to no overtime
    if (o.status === "pending" && isOffice()) return "check";
    if (o.status === "checked" && isCEO()) return "ceo";
    if (o.status === "ceo" && isHR()) return "pay";
    return "";
  }
  function otMinOf(o) { return o.status === "approved" ? o.approvedMin : o.status === "ceo" ? o.ceoMin : o.status === "checked" ? o.checkedMin : o.otMin; }
  function otKD(min) { return Math.round((min || 0) / 60 * Number(tcfg().ot.hourKD) * 1000) / 1000; }
  function dayType(date) {
    var c = tcfg();
    if (c.holidays.some(function (h) { return h.date === date; })) return "holiday";
    return new Date(date + "T12:00:00").getDay() === Number(c.ot.restDay) ? "rest" : "normal";
  }
  var DAY_LABEL = { normal: "", rest: "Friday / rest day", holiday: "Public holiday" };
  function holidayName(date) { var h = tcfg().holidays.filter(function (x) { return x.date === date; })[0]; return h ? h.name : ""; }

  /** Normal working minutes before overtime starts (company setting, 10 hours by default). */
  function standardMin() { return Math.round((Number(tcfg().ot.standardHours) || 10) * 60); }

  /** Worked minutes and overtime for one person on one day. OT = time beyond the normal working hours; on rest days and holidays all of it. */
  function dayCalc(entries, u, date, closedOnly) {
    var t = Date.now(), worked = 0, after = 0, sh0 = shiftAt(u, firstIn(entries, date));
    var from = otFromMs(date, sh0), strict = strictDay(u, date); // this day's overtime start = shift start + 10 h (phone's local time = Kuwait)
    entries.forEach(function (e) {
      if (e.date !== date || (closedOnly && !e.outAt)) return;
      var end = e.outAt || t;
      if (strict && e.inAt < from) end = Math.min(end, from); // 8.9.168: the normal day ends after 10 hours; overtime needs its own sign-in
      worked += Math.max(0, (end - e.inAt) / 60000);
      after += Math.max(0, (end - Math.max(e.inAt, from)) / 60000);
    });
    worked = Math.round(worked);
    if (fixedOt()) {
      var ty = dayType(date), rt = Math.max(1, Number(tcfg().ot.roundTo) || 30), rawF = ty === "normal" ? Math.min(worked, Math.round(after)) : worked;
      if (!otDay(u, date)) rawF = 0;
      // 8.9.43: regular = worked − the time that counts for overtime (before rounding), so regular + OT time = worked
      return { worked: worked, scheduled: 0, regular: worked - rawF, otRaw: rawF, ot: Math.floor(rawF / rt) * rt, round: rt, type: ty, shift: shiftLabel(sh0), otFrom: otFromOf(sh0), strict: strict };
    }
    var sh = sh0, sched = standardMin(), type = dayType(date), round = Math.max(1, tcfg().ot.roundMin);
    var raw = type === "normal" ? Math.max(0, worked - sched) : worked;
    if (!otDay(u, date)) raw = 0;
    return { worked: worked, scheduled: type === "normal" ? sched : 0, regular: worked - raw, otRaw: raw, ot: Math.floor(raw / round) * round, round: round, type: type, shift: shiftLabel(sh) };
  }

  function openEntry(entries, uid) {
    return entries.filter(function (e) { return e.ownerUid === uid && !e.outAt; }).sort(function (a, b) { return b.inAt - a.inAt; })[0] || null;
  }

  /** Why the last location attempt failed: "denied", "off" or "slow" (shown to staff so they can fix it). */
  var locWhy = "";
  function getLocation() {
    function once(high, wait) {
      return new Promise(function (res) {
        var done = false, timer = setTimeout(function () { if (!done) { done = true; res({ err: 3 }); } }, wait + 1000);
        navigator.geolocation.getCurrentPosition(function (p) {
          if (done) return;
          done = true; clearTimeout(timer);
          res({ loc: { lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6, acc: Math.round(p.coords.accuracy) } });
        }, function (e) { if (!done) { done = true; clearTimeout(timer); res({ err: e && e.code }); } },
        { enableHighAccuracy: high, timeout: wait, maximumAge: high ? 5000 : 60000 });
      });
    }
    if (!navigator.geolocation) { locWhy = "off"; return Promise.resolve(null); }
    // GPS first; inside a warehouse it can be slow, so then fall back to the phone's Wi-Fi / mobile network location
    return once(true, 10000).then(function (r) {
      if (r.loc || r.err === 1) return r;
      return once(false, 10000);
    }).then(function (r) {
      locWhy = r.loc ? "" : r.err === 1 ? "denied" : r.err === 2 ? "off" : "slow";
      return r.loc || null;
    });
  }
  function locHelp() {
    return locWhy === "denied" ? "Location is blocked for " + APP + ": allow it in the phone's Settings → Apps → " + APP + " → Permissions → Location"
      : locWhy === "off" ? "Location is off: turn on Location in the phone's quick settings"
      : "Location wasn't found in time: turn on Location (and Wi-Fi) and try outside or near a door";
  }
  function distM(a, b) {
    var R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)));
  }
  /** "at Ardiya (80 m)", "2.4 km from Ardiya", or "no location". */
  function locNote(whId, loc) {
    if (!loc) return { text: "No location", warn: true };
    var w = tcfg().warehouses.filter(function (x) { return x.id === whId; })[0];
    if (!w || !w.lat) return { text: "Location saved", warn: false };
    var d = distM(loc, w), radius = Number(w.radius) || 300;
    return d <= radius ? { text: "At site (" + d + " m)", warn: false } : { text: (d >= 1000 ? (d / 1000).toFixed(1) + " km" : d + " m") + " from " + w.name, warn: true };
  }
  function lateSync(e, which) {
    if ((e[which + "Loc"] || {}).auto) return false; // 8.9.46: an automatic switch is dated when they arrived, on purpose
    var srv = e[which + "Server"], t = e[which + "At"];
    var ms = srv && srv.toMillis ? srv.toMillis() : srv && srv.seconds ? srv.seconds * 1000 : null;
    return ms && t && ms - t > 10 * 60000;
  }

  /** Saves the day's worked time and OT so a supervisor can approve it. */
  function syncOtDay(uid, date, entries) {
    var u = userById(uid);
    if (!otDay(u, date)) return Promise.resolve(); // 8.6.3: managers / admins / owners: no overtime; 8.9.43 Regular shift: Friday / holidays only
    var c = dayCalc(entries.filter(function (e) { return e.ownerUid === uid; }), u, date, true);
    var pool = uid === st.user.uid ? st.ot : st.allOtRaw || st.allOt;
    var ex = pool.filter(function (o) { return o.id === uid + "_" + date; })[0];
    if (ex && ex.manual) return Promise.resolve(); // 8.9.43: overtime the office typed in by hand stays as they typed it
    if (ex && ex.workedMin === c.worked && ex.otMin === c.ot && ex.dayType === c.type) return Promise.resolve();
    if (!ex && c.ot <= 0) return Promise.resolve();
    if (ex && ex.status !== "pending" && uid === st.user.uid) return Promise.resolve();
    var doc = { ownerUid: uid, staffName: u.name || "", date: date, workedMin: c.worked, scheduledMin: c.scheduled, otMin: c.ot,
      dayType: c.type, shift: c.shift, status: "pending" };
    if (ex && ex.status !== "pending") doc.note = "Hours changed after the decision; please check again.";
    return S.saveOtDay(doc).then(function () {
      if (!ex && uid === st.user.uid) ping(["_office"], { title: "Overtime to approve: " + (u.name || ""), body: fmtDate(date) + " · " + hm(c.ot), href: "#/time/ot" });
    });
  }

  // ---- staff: clock in / out card ----

  function attendanceCard() {
    if (!clocks(st.user)) return ""; // 8.6.3: only the main EZ Management account doesn't clock in
    var c = tcfg(), td = today(), open = openEntry(st.att, st.user.uid), sh = shiftAt(st.user, firstIn(st.att.filter(function (e) { return e.ownerUid === st.user.uid; }), td));
    var dc = dayCalc(st.att, st.user, td, false), type = dayType(td), cut = autoCut(st.user, open ? open.date : td, st.att.filter(function (e) { return e.ownerUid === st.user.uid; }));
    var autoNote = !cut ? "" : open ? (open.inAt < cut ? '<div class="banner" style="margin:0"><b>⏰ Automatic sign out at ' + ampm(cut) + '</b> <span>For overtime, sign in again after that. No sign in = no overtime.</span></div>'
        : '<div class="banner good" style="margin:0"><b>✅ Overtime is running</b> <span>Clock out when you finish.</span></div>')
      : Date.now() >= cut ? '<div class="banner warn" style="margin:0"><b>⏰ Your 10 working hours are finished</b> <span>Working overtime? Sign in again below. No sign in = no overtime.</span></div>' : "";
    var h = '<div class="card stack att-card' + (open ? " on" : "") + '"><div class="spread"><div><div class="eyebrow">Attendance · ' + esc(shiftLabel(sh)) + "</div>";
    if (open) {
      h += (open.warehouse === LIVE_WH ? '<div class="att-where"><b class="live-tag">● LIVE</b> outside' + (open.inLoc && open.inLoc.place ? " · " + esc(open.inLoc.place) : "") + " since " + clock(open.inAt) + "</div></div>"
        : '<div class="att-where">At <b>' + esc(whName(open.warehouse)) + '</b> since ' + clock(open.inAt) + "</div></div>") +
        '<span class="status good">Clocked in</span></div>' +
        '<div class="mini"><div><span>Today</span><b data-tick-day="' + td + '">' + hm(dc.worked) + "</b></div>" + (!otDay(st.user, td) ? "<div><span>Overtime</span><b>" + (regShift(st.user) && !noOtRole(st.user) ? "None – Regular shift (Friday counts)" : "Not for managers / admins") + "</b></div></div>" :
        (fixedOt() ? "<div><span>Overtime from</span><b>" + esc(otFromOf(sh)) + "</b></div>" : "<div><span>Normal day</span><b>" + hm(standardMin()) + "</b></div>") +
        "<div><span>Overtime</span><b>" + (dc.ot ? hm(dc.ot) : "—") + "</b></div></div>") +
        (type !== "normal" && otDay(st.user, td) ? '<div class="banner warn">' + esc(holidayName(td) || DAY_LABEL[type]) + ": all hours today count as overtime.</div>" : "") + autoNote +
        '<div class="btn-row"><button class="btn" data-act="att-switch">Switch warehouse</button><button class="btn bad" data-act="att-out">Clock out</button></div>';
    } else {
      h += '<div class="att-where">' + (dc.worked ? "Clocked out · worked " + hm(dc.worked) + " today" : "Not clocked in") + "</div></div>" +
        '<span class="status muted">Off</span></div>' + autoNote + '<div class="sub" style="margin:0;font-size:13px">Tap where you are working to clock in:</div>' +
        '<div class="wh-grid">' + c.warehouses.map(function (w) {
          return '<button class="wh-btn" data-act="att-in" data-wh="' + esc(w.id) + '"><b>' + esc(w.name) + "</b><span>Clock in</span></button>";
        }).join("") + liveBtn("att-in") + "</div>";
    }
    var lw = open ? locWarn() : "";
    if (lw) {
      h += lw;
    } else if (open && open.warehouse === LIVE_WH) {
      h += '<div class="track-note">' + ICON.pin + "<span>" + (canTrackHere()
        ? (st.trackMsg || "LIVE: your location is shared with the office until you clock out or go back to a warehouse.")
        : st.webLiveMsg || "LIVE: your location is shared with the office while this app is open. Keep it open on the road.") + "</span></div>";
    } else if (hasTrack(st.user) && open) {
      h += '<div class="track-note">' + ICON.pin + "<span>" + (canTrackHere()
        ? (st.trackMsg || "Your location is shared with the office until you clock out.")
        : st.webLiveMsg || "Your location is shared with the office while this app is open. On iPhone keep the app open – in the Android app it works even when closed.") + "</span></div>";
    }
    return h + '<a class="link" href="' + myHref("time") + '" style="text-align:left">My time and overtime →</a></div>';
  }

  /** 8.5: location switched off / blocked while clocked in – a red box with a button to the right settings page. */
  function locWarn() {
    var s = "";
    try { s = window.EZAndroid && window.EZAndroid.locState ? String(window.EZAndroid.locState()) : ""; } catch (e) {}
    if (!s && st.webLiveDenied) s = "web";
    if (!s || s === "ok") return "";
    var txt = s === "off" ? "Your phone's location is switched OFF. Location must stay on during working hours – the office is told when it is off."
      : s === "no-permission" ? "Location access for " + APP + " is turned off. Allow it (Permissions → Location → Allow) – it must stay on during working hours."
      : "Location is blocked for this app, so the office can't see you. Allow location for this website / app in the phone's Settings – it must stay on during working hours.";
    return '<div class="banner bad loc-off" style="margin:0"><b>📍 Turn your location ON</b><div style="margin:4px 0 8px;font-size:13.5px">' + esc(txt) + "</div>" +
      (s === "off" || s === "no-permission" ? '<button class="btn small" data-act="loc-settings" data-why="' + s + '">Open settings</button>' : "") + "</div>";
  }

  /** 8.9.48 (owner: "once clocked in they can't switch off their location – this must"): no app can stop the phone's own
   *  location switch, so while a person is clocked in and the location is off / blocked the whole app is locked behind a red
   *  screen until it is on again (Open settings / Check again / Clock out). The office is still told (locOff, 8.5). */
  function locLockState() {
    // 8.9.49 (owner: "our app can't allow sign in while location is off"): everyone who clocks in can't use the app with the location off,
    // clocked in or not (the main EZ Management account and the CEO don't clock in, so they are never locked)
    if (!st.user || LOCAL || st.user.active === false || st.user.pending || !clocks(st.user)) return "";
    var s = "";
    if (window.EZAndroid && window.EZAndroid.locState) { try { s = String(window.EZAndroid.locState()); } catch (e) {} }
    else if (st.webLiveDenied || st.webPerm === "denied") s = "web";
    else if (st.webLocOff) s = "weboff";
    else if (st.webPerm === "prompt") s = "ask";
    return !s || s === "ok" ? "" : s;
  }
  function locLock() {
    var s = locLockState(), el = document.getElementById("loc-lock");
    if (!s) { if (el) el.remove(); document.documentElement.classList.remove("loc-locked"); return; }
    var on = !!(st.attLoaded && openEntry(st.att, st.user.uid)), key = s + (on ? ":in" : "");
    if (el && el.getAttribute("data-s") === key) return;
    var txt = s === "off" || s === "weboff" ? "Your phone's location is switched <b>OFF</b>. " + esc(APP) + " works only with the location on."
      : s === "no-permission" ? esc(APP) + " needs your location to work. Tap <b>Allow location</b> – if nothing asks, open settings → Permissions → Location → <b>Allow</b>."
      : s === "ask" ? esc(APP) + " needs your location to work. Tap <b>Allow location</b> and choose Allow."
      : "Location is blocked for this app. Allow location for this app / website in the phone's Settings, then tap Check again.";
    if (!el) { el = document.createElement("div"); el.id = "loc-lock"; el.className = "loc-lock"; document.body.appendChild(el); }
    el.setAttribute("data-s", key);
    el.innerHTML = '<div class="ll-card"><div class="ll-pin">📍</div><h2>Turn your location ON</h2><p>' + txt + "</p>" +
      '<p class="ll-small">' + (on ? "You are clocked in. The app stays locked until the location is on again, and the office is told it is off."
        : "Your location is saved when you clock in and out, and shared with the office only while you are clocked in.") + "</p>" +
      (s === "no-permission" || s === "ask" || s === "web" ? '<button class="btn ll-go" data-act="loc-check">📍 Allow location</button>' : "") +
      (s === "off" || s === "no-permission" ? '<button class="btn ' + (s === "off" ? "ll-go" : "ll-again") + '" data-act="loc-settings" data-why="' + s + '">⚙️ Open location settings</button>' : "") +
      (s === "ask" ? "" : '<button class="btn ll-again" data-act="loc-check">↻ Check again</button>') +
      (on ? '<p class="ll-small">Finished work? Turn the location on first – clock in and clock out need your location.</p>' : "") +
      '<button class="link ll-out" data-act="signout">Sign out</button></div>';
    document.documentElement.classList.add("loc-locked");
  }
  /** web: is the location really on? (permission granted but the phone's location switched off gives an error 2) */
  function webLocProbe(force) {
    if (window.EZAndroid || !navigator.geolocation || !st.user || !clocks(st.user) || st.webPerm === "prompt") return;
    var n = Date.now();
    if (!force && n - (st.probeAt || 0) < 60000) return;
    st.probeAt = n;
    navigator.geolocation.getCurrentPosition(function () {
      var ch = st.webLocOff || st.webLiveDenied; st.webLocOff = false; st.webLiveDenied = false; WL.denied = false;
      if (ch) { if (WL.watch != null) { try { navigator.geolocation.clearWatch(WL.watch); } catch (e) {} WL.watch = null; } webLive(); }
      locLock();
    }, function (e) {
      if (e && e.code === 1) st.webLiveDenied = true; else if (e && e.code === 2) st.webLocOff = true;
      locLock();
    }, { enableHighAccuracy: false, maximumAge: 120000, timeout: 20000 });
  }
  setInterval(function () { try { webLocProbe(); locLock(); } catch (e) {} }, 10000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) { try { webLocProbe(true); locLock(); } catch (e) {} } });
  if (navigator.permissions && navigator.permissions.query && !window.EZAndroid) {
    try {
      navigator.permissions.query({ name: "geolocation" }).then(function (ps) {
        function upd() {
          st.webPerm = ps.state;
          if (ps.state === "denied") { if (!st.webLiveDenied) { st.webLiveDenied = true; if (st.user && st.attLoaded && openEntry(st.att, st.user.uid) && S.setLocOff) S.setLocOff(true, "no-permission", "web").catch(function () {}); } }
          else if (st.webLiveDenied) { st.webLiveDenied = false; WL.denied = false; if (WL.watch != null) { try { navigator.geolocation.clearWatch(WL.watch); } catch (e) {} WL.watch = null; } webLive(); }
          if (ps.state === "granted") webLocProbe(true);
          locLock();
        }
        ps.onchange = upd; upd();
      }, function () {});
    } catch (e) {}
  }

  /** Google Play: tell people clearly how location is used before the app first asks for it (once per phone). */
  function withLocationNotice(go) {
    var ok = false;
    try { ok = localStorage.getItem("ezstaff-loc-notice") === "1"; } catch (e) {}
    if (ok) return go();
    sheet('<h2 style="margin:0 0 10px">📍 How ' + esc(APP) + " uses your location</h2>" +
      '<div class="stack" style="font-size:14.5px;line-height:1.5"><p style="margin:0">When you <b>clock in or out</b>, the app saves where you are, so the office can see you were at the warehouse.</p>' +
      (hasTrack(st.user) ? "<p style=\"margin:0\"><b>Live location on duty:</b> while you are clocked in, the app shares your location with the office about every 2 minutes – in the Android app <b>even when the app is closed</b> (a notification shows while this is on). Location must stay on during working hours; if it is switched off the office is told. It stops when you clock out.</p>" : "") +
      '<p style="margin:0">If you clock in on <b>LIVE</b> (working outside: delivery, customer site), your location is shared with the office while you stay on LIVE.</p>' +
      '<p style="margin:0">Location is never collected when you are not clocked in. Only supervisors, managers and the admin of ' + esc(CO) + ' can see it. <a href="privacy.html" target="_blank" rel="noopener">Privacy policy</a></p></div>' +
      '<div class="btn-row" style="margin-top:14px"><button class="btn" data-close>Not now</button><button class="btn primary" id="loc-ok">I understand</button></div>', function (box, close) {
      box.querySelector("#loc-ok").addEventListener("click", function () {
        try { localStorage.setItem("ezstaff-loc-notice", "1"); } catch (e) {}
        close();
        go();
      });
    });
  }

  /** 7.16.29 LIVE = working outside (delivery, customer, errand): clocked in with warehouse "other", location shared with the office. */
  var LIVE_WH = "other";
  function liveBtn(act) {
    return '<button class="wh-btn wh-other wh-live" data-act="' + act + '" data-wh="' + LIVE_WH + '"><b><i class="lv-dot"></i>LIVE</b><span>Outside · delivery / on the road</span></button>';
  }
  /** Asks where they are going (optional) and tells them their location is shared; then go(place). */
  function liveAsk(title, go) {
    sheet('<h2 style="margin:0 0 6px"><i class="lv-dot"></i>' + esc(title) + '</h2><p class="sub" style="margin:0 0 12px">For work outside a warehouse: delivery, customer site, errand.</p>' +
      '<div class="field"><label for="lv-place">Where are you going? (optional)</label><input id="lv-place" maxlength="80" placeholder="e.g. Delivery to Shuwaikh · Customer site · Ministry"></div>' +
      '<div class="banner" style="font-size:13.5px">📍 While you are on LIVE, your exact location is shared with the office (GPS, about every minute while you move) until you clock out or go back to a warehouse.</div>' +
      '<div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Cancel</button><button class="btn primary" id="lv-go">Start LIVE</button></div>', function (box, close) {
      box.querySelector("#lv-go").addEventListener("click", function () {
        this.disabled = true;
        var place = (box.querySelector("#lv-place").value || "").trim().slice(0, 80);
        go(place).then(close, function (e) { close(); toast(e.message); });
      });
    });
  }

  function attIn(wh, btn) {
    if (wh === LIVE_WH && !btn.getAttribute("data-asked")) {
      return withLocationNotice(function () {
        liveAsk("Clock in on LIVE", function (place) {
          toast("Getting your location…");
          return getLocation().then(function (loc) {
            if (!loc) throw new Error("LIVE needs your location: " + locHelp() + ". Then try again."); // 8.9.46: no clock-in without a location
            return S.clockIn(LIVE_WH, Object.assign({}, loc, { place: place }), today()).then(function () {
              toast("Clocked in on LIVE" + (place ? ": " + place : ""));
            });
          });
        });
      });
    }
    if (!btn.getAttribute("data-noticed")) {
      return withLocationNotice(function () { btn.setAttribute("data-noticed", "1"); attIn(wh, btn); });
    }
    btn.disabled = true;
    toast("Getting your location…");
    getLocation().then(function (l0) { return rangeCheck(wh, l0); }).then(function (x) {
      var loc = x.loc, rg = x.rg;
      if (!rg.ok) {
        btn.disabled = false;
        return outOfRange(wh, rg, loc, function (to) {
          var b2 = document.createElement("button"); b2.setAttribute("data-noticed", "1");
          attIn(to, b2);
        });
      }
      return S.clockIn(wh, loc, today()).then(function () {
        toast("Clocked in at " + whName(wh));
      });
    }).catch(function (e) { btn.disabled = false; toast(e.message); });
  }

  /** The nearest warehouse with a saved location, within its allowed distance. */
  function nearestWarehouse(loc) {
    if (!loc) return null;
    var best = null;
    tcfg().warehouses.forEach(function (w) {
      if (!w.lat) return;
      var d = distM(loc, w);
      if (d <= (Number(w.radius) || 300) && (!best || d < best.d)) best = { id: w.id, d: d };
    });
    return best ? best.id : null;
  }

  function attOut() {
    var open = openEntry(st.att, st.user.uid);
    if (!open) return;
    var chosen = open.warehouse, loc = null;
    var h = "<h2>Clock out</h2><p class=\"sub\" style=\"margin-top:-6px\">Clocked in at " + esc(whName(open.warehouse)) + " at " + clock(open.inAt) + " · " + hm((Date.now() - open.inAt) / 60000) + " so far.</p>" +
      '<div class="stack"><div class="eyebrow">Where are you now?</div><div class="wh-grid">' + tcfg().warehouses.map(function (w) {
        return '<button class="wh-btn' + (w.id === chosen ? " sel" : "") + '" data-out="' + esc(w.id) + '"><b>' + esc(w.name) + "</b><span>" + (w.id === open.warehouse ? "Same place" : "Finishing here") + "</span></button>";
      }).join("") + '<button class="wh-btn wh-other" data-out="other"><b>LIVE</b><span>Not at a warehouse</span></button></div>' +
      '<div class="field" id="o-place-f" hidden><label for="o-place">Where are you? (optional)</label><input id="o-place" maxlength="80" placeholder="e.g. Customer site, Shuwaikh · Ministry · Port"><span class="hint">Your phone\'s location is saved too.</span></div>' +
      '<div class="hint" id="o-hint" style="font-size:12.5px;color:var(--muted)">Checking your location…</div>' +
      '<p class="sub" style="margin:0;font-size:12.5px">' + (strictDay(st.user, open.date) ? "Overtime counts only when you sign in again after your 10 hours." : "All your hours count for overtime, wherever you finish.") + '</p>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn bad" id="o-go">Clock out</button></div></div>';
    sheet(h, function (el, close) {
      function pick(id) {
        chosen = id;
        el.querySelectorAll("[data-out]").forEach(function (b) { b.classList.toggle("sel", b.getAttribute("data-out") === id); });
        el.querySelector("#o-place-f").hidden = id !== "other";
      }
      el.querySelectorAll("[data-out]").forEach(function (b) { b.onclick = function () { pick(b.getAttribute("data-out")); }; });
      getLocation().then(function (l) {
        loc = l;
        var near = nearestWarehouse(l), hint = el.querySelector("#o-hint");
        if (!hint) return;
        var withGps = tcfg().warehouses.some(function (w) { return w.lat; });
        if (near) { pick(near); hint.textContent = "Your location shows you at " + whName(near) + "."; }
        else if (l && withGps) { pick("other"); hint.textContent = "You are not at a warehouse (" + nearestText(l) + "). Your location is saved."; }
        else if (l) hint.textContent = "Choose where you are now.";
        else { hint.textContent = "📍 Location is OFF – turn it on to clock out (" + locHelp() + ")."; hint.style.color = "var(--bad, #c0392b)"; hint.style.fontWeight = "700"; }
      });
      el.querySelector("#o-go").onclick = function () {
        var btn = this;
        btn.disabled = true;
        (loc && loc.lat ? Promise.resolve(loc) : getLocation()).then(function (l) {
          // 8.9.49 (owner): no clock out while the location is off
          if (!l || !l.lat) { loc = null; throw new Error("📍 Location is OFF – turn it on to clock out. " + locHelp() + "."); }
          var place = chosen === "other" ? (el.querySelector("#o-place").value || "").trim().slice(0, 80) : "";
          // the typed place goes with the location (outLoc), so no new field is needed in the rules
          if (chosen === "other") l = Object.assign({}, l || {}, { place: place });
          return S.clockOut(open.id, l, chosen !== open.warehouse ? chosen : null).then(function () {
            close();
            toast("Clocked out" + (chosen === "other" ? (place ? " at LIVE: " + place : " at LIVE") : chosen !== open.warehouse ? " at " + whName(chosen) : ""));
            var copy = st.att.map(function (e) { return e.id === open.id ? Object.assign({}, e, { outAt: Date.now() }) : e; });
            syncOtDay(st.user.uid, open.date, copy);
          });
        }).catch(function (e) { btn.disabled = false; toast(e.message); });
      };
    });
  }

  function attSwitch() {
    var open = openEntry(st.att, st.user.uid);
    if (!open) return;
    sheet("<h2>Switch warehouse</h2><p class=\"sub\">Leaving " + (open.warehouse === LIVE_WH ? "LIVE (outside)" : esc(whName(open.warehouse))) + '. Where are you now?</p><div class="wh-grid">' +
      tcfg().warehouses.filter(function (w) { return w.id !== open.warehouse; }).map(function (w) {
        return '<button class="wh-btn" data-to="' + esc(w.id) + '"><b>' + esc(w.name) + "</b><span>Move here</span></button>";
      }).join("") + (open.warehouse !== LIVE_WH ? liveBtn("att-live-switch") : "") + '</div><button class="btn block" data-close style="margin-top:12px">Cancel</button>', function (el, close) {
      var lv = el.querySelector("[data-act=att-live-switch]");
      if (lv) lv.onclick = function (ev) {
        ev.stopPropagation();
        close();
        liveAsk("Go out on LIVE", function (place) {
          return getLocation().then(function (loc) {
            if (!loc) throw new Error("LIVE needs your location: " + locHelp() + ". Then try again.");
            return S.switchWarehouse(open.id, LIVE_WH, Object.assign({}, loc, { place: place }), dutyDate(open));
          })
            .then(function () { toast("Now on LIVE" + (place ? ": " + place : "")); });
        });
      };
      el.querySelectorAll("[data-to]").forEach(function (b) {
        b.onclick = function () {
          var to = b.getAttribute("data-to");
          b.disabled = true;
          getLocation().then(function (l0) { return rangeCheck(to, l0); }).then(function (x) {
            var loc = x.loc, rg = x.rg;
            if (!rg.ok) {
              b.disabled = false; close();
              return outOfRange(to, rg, loc, function (to2) { if (to2 === LIVE_WH) attSwitch(); else switchTo(open, to2); });
            }
            return S.switchWarehouse(open.id, to, loc, dutyDate(open)).then(function () { close(); toast("Now at " + whName(to)); });
          }).catch(function (e) { b.disabled = false; toast(e.message); });
        };
      });
    });
  }

  function switchTo(open, to) {
    toast("Getting your location…");
    getLocation().then(function (l0) { return rangeCheck(to, l0); }).then(function (x) {
      var loc = x.loc, rg = x.rg;
      if (!rg.ok) return outOfRange(to, rg, loc, function (t2) { if (t2 === LIVE_WH) attSwitch(); else switchTo(open, t2); });
      return S.switchWarehouse(open.id, to, loc, dutyDate(open)).then(function () { toast("Now at " + whName(to)); });
    }).catch(function (e) { toast(e.message); });
  }

  // 8.9.47 (owner: "auto change was not accurate – don't switch automatically"): the 8.9.46 automatic warehouse switch was removed.
  // Staff switch by hand as before; clock-in / switch at a warehouse still needs the phone inside its range (whRange).

  /** EZ Scan (7.14): the warehouse's clock-in QR poster was scanned. Not clocked in → clock in here; clocked in elsewhere → move here;
   *  clocked in here → the clock-out sheet. GPS is saved as always; the scan is kept inside inLoc / outLoc (qr, qrDist) – no new rule. */
  function qrClock(wh) {
    var w = tcfg().warehouses.filter(function (x) { return x.id === wh; })[0];
    if (!w) return Promise.reject(new Error("This QR is for a warehouse that is not in the app any more."));
    if (!clocks(st.user)) return Promise.reject(new Error("EZ Management doesn't clock in."));
    var open = openEntry(st.att, st.user.uid);
    if (open && open.warehouse === wh) { attOut(); return Promise.resolve({ kind: "out-sheet", wh: w }); }
    return new Promise(function (ok, bad) {
      withLocationNotice(function () {
        getLocation().then(function (loc) {
          var d = loc && w.lat ? distM(loc, w) : null, far = d != null && d > Math.max(500, (Number(w.radius) || 300) * 2);
          var l = Object.assign({}, loc || {}, { qr: wh });
          if (d != null) l.qrDist = d;
          if (far) l.qrFar = true;
          var go = open ? S.switchWarehouse(open.id, wh, l, dutyDate(open)) : S.clockIn(wh, l, today());
          return go.then(function () { ok({ kind: open ? "switch" : "in", wh: w, dist: d, far: far, from: open ? whName(open.warehouse) : "" }); });
        }).catch(bad);
      });
    });
  }

  // ---- staff: my time ----

  function monthChips(base, m, keys) {
    return '<div class="chips" style="margin-bottom:14px">' + keys.map(function (k) {
      return '<a class="chip' + (k === m ? " on" : "") + '" href="' + base + k + '">' + esc(monthLabel(k)) + "</a>";
    }).join("") + "</div>";
  }
  function lastMonths(n) {
    var out = [], d = new Date();
    for (var i = 0; i < n; i++) { var x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push(x.getFullYear() + "-" + ("0" + (x.getMonth() + 1)).slice(-2)); }
    return out;
  }
  function otChip(o) {
    if (!o) return "";
    if (o.recalc && o.status !== "pending" && o.status !== "rejected") return otChip(Object.assign({}, o, { recalc: null })).replace("</span>", " · 🔄 corrected (was " + hm(o.recalc.old || 0) + ")</span>");
    if (o.status === "approved") return '<span class="status good">OT ' + hm(o.approvedMin) + (o.direct ? " ⚡ final approved" : " approved") + "</span>";
    if (o.status === "rejected") return '<span class="status bad">OT rejected</span>';
    if (o.status === "ceo") return '<span class="status info">OT ' + hm(o.ceoMin) + " CEO approved</span>";
    if (o.status === "checked") return '<span class="status info">OT ' + hm(o.checkedMin) + " checked</span>";
    return '<span class="status warn">OT ' + hm(o.otMin) + " waiting</span>";
  }

  function viewMyTime(m) {
    if (LOCAL) return '<div class="card empty"><b>Time tracking needs the online app</b></div>';
    var keys = lastMonths(3);
    if (!m || keys.indexOf(m) < 0) m = keys[0];
    var entries = st.att.filter(function (e) { return monthOf(e.date) === m; });
    var days = {};
    entries.forEach(function (e) { (days[e.date] = days[e.date] || []).push(e); });
    var ots = st.ot.filter(function (o) { return monthOf(o.date) === m; });
    ots.forEach(function (o) { days[o.date] = days[o.date] || []; }); // 8.9.43: a day with overtime the office added by hand
    var worked = 0, regular = 0;
    Object.keys(days).forEach(function (d) { var dc = dayCalc(days[d], st.user, d, false); worked += dc.worked; regular += dc.regular; });
    var appr = sum(ots.filter(function (o) { return o.status === "approved"; }), function (o) { return o.approvedMin || 0; });
    var wait = sum(ots.filter(function (o) { return OT_WAIT.indexOf(o.status) >= 0; }), function (o) { return otMinOf(o) || 0; });
    // 8.9.76 (owner: "attractive like now but well organised – easy to read and understand for staff"): red month hero, one clear card per day
    var noOtMe = noOtRole(st.user);
    var h = '<h1>My time</h1>' + attendanceCard() + monthChips(myHref("time") + "/", m, keys) +
      '<div class="ots-hero mtm-hero"><div class="ots-hl"><span class="ots-k">MY TIME</span><b class="ots-m">' + esc(monthLabel(m)) + '</b>' +
      '<span class="ots-meta">' + (regShift(st.user) ? esc(shiftLabel(shiftOf(st.user))) : "Normal day = 10 hours") + "</span></div>" +
      '<div class="ots-stats mtm-stats"><div><b>' + Object.keys(days).length + "</b><span>Days</span></div><div><b>" + hm(regular) + "</b><span>Regular</span></div>" +
      (noOtMe ? "<div><b>—</b><span>No overtime</span></div>" : '<div class="ots-kd"><b>' + hm(appr) + "</b><span>OT approved</span></div>" + (wait ? "<div><b>" + hm(wait) + "</b><span>OT waiting</span></div>" : "")) + "</div></div>" +
      (fixedOt() && !noOtMe && !regShift(st.user) ? '<div class="mtm-rule"><span>🕕 Start 6 am → OT from <b>4 pm</b></span><span>🕗 Start 8 am → OT from <b>6 pm</b></span><span>🗓️ Friday / holiday → <b>all hours OT</b></span>' + (strictDay(st.user, today()) ? '<span>⏰ Signed out after 10 hours · <b>sign in again for OT</b></span>' : "") + '</div>' : "");
    var list = Object.keys(days).sort().reverse();
    h += '<div class="section-title"><h2>My days</h2></div>';
    if (!list.length) return h + '<div class="card empty"><b>No time recorded this month</b>Clock in on the Home screen when you start work.</div>';
    var WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    function otWord(o) {
      return o.status === "approved" ? "✅ Approved" : o.status === "ceo" ? "✔ CEO approved · HR next" : o.status === "checked" ? "👀 Checked · CEO next"
        : o.status === "rejected" ? "❌ Not approved" : "⏳ Waiting for supervisor";
    }
    h += '<div class="mtm-list">' + list.map(function (d) {
      var c = dayCalc(days[d], st.user, d, false), o = ots.filter(function (x) { return x.date === d; })[0], dt = new Date(d + "T12:00:00");
      var open = days[d].some(function (e) { return !e.outAt; }), sp = c.type !== "normal";
      var otMin = o ? otMinOf(o) || 0 : c.ot, cls = o ? (o.status === "approved" ? " ok" : o.status === "rejected" ? " bad" : " wait") : "";
      var rows = days[d].sort(function (a, b) { return a.inAt - b.inAt; }).map(function (e) {
        return '<div class="mtm-in"><span class="mtm-wh">' + (e.inLoc && e.inLoc.auto ? "🔄 " : "") + esc(whName(e.warehouse)) + (e.outWarehouse ? " → " + esc(outName(e)) : "") + "</span>" +
          '<span class="mtm-t">' + ampm(e.inAt) + " → " + (e.outAt ? ampm(e.outAt) + (e.outLoc && e.outLoc.auto === "end" ? " ⏰" : "") : '<b class="mtm-now">● now</b>') + "</span></div>" +
          (e.source === "supervisor" || e.editedBy ? '<div class="mtm-by">✍ added by ' + esc(e.editedBy || "supervisor") + "</div>" : "");
      }).join("");
      return '<div class="mtm-day' + (sp ? " fri" : "") + (open ? " live" : "") + '"><div class="mtm-date"><b>' + dt.getDate() + "</b><span>" + WD[dt.getDay()] + "</span></div>" +
        '<div class="mtm-body">' + (sp ? '<div class="mtm-tag">' + esc(holidayName(d) || "Friday") + " · all hours are overtime</div>" : "") + rows +
        (o && o.manual ? '<div class="mtm-by">✍ Overtime added by ' + esc(o.manualBy || "the office") + (o.manualNote ? " · " + esc(o.manualNote) : "") + "</div>" : "") +
        '<div class="mtm-nums"><div class="mtm-n reg"><span>Regular</span><b>' + hm(c.regular) + "</b></div>" +
        (noOtMe ? "" : '<div class="mtm-n ot' + (otMin ? " on" : "") + cls + '"><span>Overtime</span><b>' + (otMin ? hm(otMin) : "—") + "</b>" +
          (o ? "<em>" + otWord(o) + (o.recalc ? " · 🔄 corrected" : "") + "</em>" : otMin && open ? "<em>so far</em>" : "") + "</div>") + "</div></div></div>";
    }).join("") + "</div>";
    return h;
  }

  // ---- office: time ----

  function staffList() {
    return (st.users || []).filter(function (u) { return clocks(u) && !u.pending && u.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
  }

  function viewTimeOffice(tab, m) {
    tab = tab || "now";
    var tabs = [["now", "Who's in"], ["map", "Live map"], ["ot", "Overtime to approve"], ["entries", "Time entries"], ["otsheet", "📋 OT sheet"], ["sites", "Warehouses"]].filter(function (t) { return t[0] !== "map" || canSeeStaff(); });
    if (tab === "map" && !canSeeStaff()) tab = "now";
    var h = '<div class="spread"><h1>Time</h1><button class="btn small primary" data-act="entry-add">+ Add attendance</button></div>' +
      (canPeople() && tab === "now" ? '<button class="btn block" style="margin:0 0 10px" data-act="clock-for">👆 Clock in for a staff member (forgot)</button>' : "") + '<p class="sub">Live attendance from all warehouses · ' + esc(fmtDate(today())) + "</p>" +
      '<div class="chips" style="margin-bottom:14px">' + tabs.map(function (t) {
        var n = t[0] === "ot" ? st.allOt.filter(function (o) { return !!otStep(o); }).length : 0;
        return '<a class="chip' + (tab === t[0] ? " on" : "") + '" href="#/time/' + t[0] + '">' + t[1] + (n ? '<span class="n">' + n + "</span>" : "") + "</a>";
      }).join("") + "</div>";
    if (tab === "now") return h + timeNow();
    if (tab === "map") return h + viewMap(m);
    if (tab === "ot") return h + timeOtQueue();
    if (tab === "entries") return h + timeEntries(m);
    if (tab === "otsheet") return h + otSheet(m);
    return h + timeSites(m);
  }

  function timeNow() {
    var td = today(), c = tcfg(), h = '<div class="sites">';
    var open = st.allAtt.filter(function (e) { return !e.outAt; });
    var lv = open.filter(function (e) { return e.warehouse === LIVE_WH; });
    if (lv.length) {
      h += '<div class="card site"><div class="spread"><h2><i class="lv-dot"></i>LIVE · outside</h2><span class="status good">' + plural(lv.length, "person").replace("persons", "people") + "</span></div>" +
        lv.map(function (e) {
          return '<div class="who"><div><b>' + esc(e.staffName) + "</b><span>" + sinceTxt(e) + (e.inLoc && e.inLoc.place ? " · " + esc(e.inLoc.place) : "") + (e.inLoc && e.inLoc.lat && nearestText(e.inLoc) ? " · started " + esc(nearestText(e.inLoc)) : "") + "</span></div>" +
            (canSeeStaff() ? '<a class="btn small" href="#/time/map">Map</a>' : "") + "</div>";
        }).join("") + "</div>";
    }
    c.warehouses.forEach(function (w) {
      var here = open.filter(function (e) { return e.warehouse === w.id; });
      h += '<div class="card site"><div class="spread"><h2>' + esc(w.name) + '</h2><span class="status ' + (here.length ? "good" : "muted") + '">' + plural(here.length, "person").replace("persons", "people") + "</span></div>" +
        (here.length ? here.map(function (e) {
          var ln = locNote(e.warehouse, e.inLoc);
          return '<div class="who"><div><b>' + esc(e.staffName) + "</b><span>" + sinceTxt(e) + (e.inLoc && e.inLoc.qr ? ' · <i class="qi">' + ICON.qr + "</i>QR" : "") + (e.source === "supervisor" ? " · ✍ by " + esc(e.editedBy || "office") : ln.warn ? ' · <em class="warnline">⚠ ' + esc(ln.text) + "</em>" : "") + "</span></div>" +
            (e.ownerUid !== st.user.uid ? '<div class="row" style="gap:6px;flex:none">' + (window.EZLeave && EZLeave.canPut(e.ownerUid) && dateOf(e.inAt) !== today() ? '<button class="btn small" data-la="put" data-uid="' + esc(e.ownerUid) + '">🌴 Off</button>' : "") +
              '<button class="btn small" data-act="entry-edit" data-id="' + esc(e.id) + '">Edit</button></div>' : "") + "</div>";
        }).join("") : '<div class="sub" style="margin:6px 0 0;font-size:13px">Nobody clocked in</div>') + "</div>";
    });
    h += "</div>";
    var seen = {};
    st.allAtt.forEach(function (e) { if (e.date === td) seen[e.ownerUid] = 1; });
    var absent = staffList().filter(function (u) { return !seen[u.uid]; });
    var offs = {}; // 8.9.167: who is off, and until when
    if (window.EZLeave && EZLeave.offOn) absent.forEach(function (u) { var o = EZLeave.offOn(u.uid, td); if (o) offs[u.uid] = o; });
    h += '<div class="section-title"><h2>Not clocked in today</h2><span class="sub" style="margin:0">' + absent.length + "</span></div>";
    h += absent.length ? '<div class="card flush list">' + absent.map(function (u) {
      return '<div class="item">' + avatar(u) + '<div class="main"><b>' + esc(u.name) + "</b><span>" + (offs[u.uid] ? "<b>" + esc(EZLeave.offText(offs[u.uid])) + "</b>" : esc(shiftLabel(shiftOf(u)))) + "</span></div>" +
        (u.uid !== st.user.uid ? '<div class="row" style="gap:6px;flex:none">' + (canPeople() ? '<button class="btn small primary" data-act="clock-for" data-uid="' + esc(u.uid) + '">👆 Clock in</button>' : "") +
          '<button class="btn small" data-act="entry-add" data-uid="' + esc(u.uid) + '">Add time</button></div>' : "") + "</div>";
    }).join("") + "</div>" : '<div class="card empty"><b>Everyone has clocked in today</b></div>';
    return h;
  }

  /** HR (and the CEO / owner): overtime the CEO approved, waiting to be added to payroll. */
  function payBanner() {
    if (!isHR()) return "";
    var w = (st.allOt || []).filter(function (o) { return otStep(o) === "pay"; });
    if (!w.length) return "";
    var min = w.reduce(function (a, o) { return a + otMinOf(o); }, 0);
    return '<div class="banner bad spread" style="margin-bottom:12px"><span><b>🔔 ' + plural(w.length, "overtime day") + " approved by the CEO</b> – " + hm(min) + " · " + kd(otKD(min)) +
      ' KD waiting for your final approval.</span><a class="btn small primary" href="#/time/ot">Final approval</a></div>';
  }

  function timeOtQueue() {
    var mine = st.allOt.filter(function (o) { return !!otStep(o); }).sort(function (a, b) { return a.date.localeCompare(b.date) || (a.staffName || "").localeCompare(b.staffName || ""); });
    var flow = st.allOt.filter(function (o) { return OT_WAIT.indexOf(o.status) >= 0 && !otStep(o); }).sort(function (a, b) { return a.date.localeCompare(b.date); });
    var done = st.allOt.filter(function (o) { return o.status === "approved" || o.status === "rejected"; }).sort(function (a, b) { return (b.decidedAt || 0) - (a.decidedAt || 0); }).slice(0, 15);
    var showKD = isCEO() || isHR();
    var h = '<p class="sub" style="font-size:13px">Steps: <b>1</b> supervisor / manager checks (customer and details) → <b>2</b> CEO approves → <b>3</b> HR gives the final approval (then it is in the Hours &amp; OT report).</p>';
    var payNow = mine.filter(function (o) { return otStep(o) === "pay"; });
    h += '<div class="section-title"><h2>For you</h2>' + (payNow.length > 1 ? '<button class="btn small good" data-act="ot-pay-all">✔ Approve all ' + payNow.length + "</button>" : "") + "</div>" + (mine.length ? '<div class="card flush">' + mine.map(function (o) { return otRow(o, otStep(o), showKD); }).join("") + "</div>"
      : '<div class="card empty"><b>Nothing waiting for you</b>' + (isCEO() ? "Checked overtime appears here for your approval." : isHR() ? "Overtime the CEO approved appears here for your final approval." : "Overtime appears here when staff clock out after their overtime time.") + "</div>");
    if (flow.length) h += '<div class="section-title"><h2>On the way</h2></div><div class="card flush">' + flow.map(function (o) { return otRow(o, "", showKD); }).join("") + "</div>";
    if (done.length) {
      h += '<div class="section-title"><h2>Recently decided</h2></div><div class="card flush">' + done.map(function (o) {
        return '<div class="day-row"><div class="main"><b>' + esc(o.staffName) + " · " + esc(fmtDate(o.date)) + "</b><span>" + (o.customer ? esc(o.customer) + " · " : "") + "by " + esc(o.decidedBy || "") + (o.decisionNote ? " · " + esc(o.decisionNote) : "") + "</span></div>" +
          '<div class="side">' + otChip(o) + (showKD && o.status === "approved" ? '<span class="sub" style="margin:0;font-size:12.5px">' + kd(otKD(o.approvedMin)) + " KD</span>" : "") + "</div></div>";
      }).join("") + "</div>";
    }
    return h;
  }
  function otRow(o, step, showKD) {
    var min = otMinOf(o);
    var trail = [o.checkedBy ? "Checked by " + o.checkedBy + (o.checkedMin !== undefined && o.checkedMin !== o.otMin ? " (" + hm(o.checkedMin) + ")" : "") : "", o.ceoBy ? "CEO: " + o.ceoBy + (o.ceoMin !== undefined && o.ceoMin !== o.checkedMin ? " (" + hm(o.ceoMin) + ")" : "") : ""].filter(Boolean).join(" · ");
    var btns = step === "check" ? '<button class="btn small good" data-act="ot-check" data-id="' + esc(o.id) + '">Check</button><button class="btn small bad" data-act="ot-no" data-id="' + esc(o.id) + '">Reject</button>'
      : step === "ceo" ? '<button class="btn small good" data-act="ot-ceo" data-id="' + esc(o.id) + '">Approve</button><button class="btn small" data-act="ot-ceo-change" data-id="' + esc(o.id) + '">Change</button><button class="btn small bad" data-act="ot-no" data-id="' + esc(o.id) + '">Reject</button>'
      : step === "pay" ? '<button class="btn small good" data-act="ot-pay" data-id="' + esc(o.id) + '">✔ Final approve</button><button class="btn small bad" data-act="ot-no" data-id="' + esc(o.id) + '">Reject</button>' : otChip(o);
    return '<div class="day-row ot-row"><div class="ot-top"><div class="ot-who"><b>' + esc(o.staffName) + "</b><span>" + esc(fmtDate(o.date)) +
      (o.dayType !== "normal" ? ' <span class="status info">' + esc(holidayName(o.date) || DAY_LABEL[o.dayType]) + "</span>" : "") + "</span></div>" +
      '<div class="ot-amt"><b>OT ' + hm(min) + "</b>" + (showKD ? "<span>" + kd(otKD(min)) + " KD · " + kd(tcfg().ot.hourKD) + "/h</span>" : "") + "</div></div>" +
      '<div class="ot-facts"><span>⏱ Worked <b>' + hm(o.workedMin) + "</b></span>" + (o.shift ? "<span>🕘 " + esc(o.shift) + "</span>" : "") + "</div>" +
      (o.customer || o.details ? '<div class="ot-job">' + (o.customer ? "<b>" + esc(o.customer) + "</b>" : "") + (o.details ? "<span>" + esc(o.details) + "</span>" : "") + "</div>" : "") +
      (o.manual ? '<div class="ot-trail">✍ Added by hand by ' + esc(o.manualBy || "office") + (o.manualNote ? " · " + esc(o.manualNote) : "") + (o.direct ? " · ⚡ final approved at once" : "") + "</div>" : "") +
      (trail ? '<div class="ot-trail">✔ ' + esc(trail) + "</div>" : "") + (o.note ? '<span class="warnline">' + esc(o.note) + "</span>" : "") +
      '<div class="ot-foot"><a class="link" href="#/time/entries/' + monthOf(o.date) + '">See time entries</a><div class="row ot-btns">' + btns + "</div></div></div>";
  }

  /** The three steps (and reject at any of them). */
  function otDecide(id, kind) {
    var o = st.allOt.filter(function (x) { return x.id === id; })[0];
    if (!o) return;
    var me = st.user, t = Date.now(), min = otMinOf(o);
    var hoursFields = function (v) {
      return '<div class="grid2"><div class="field"><label for="ot-h">Hours</label><input id="ot-h" type="number" min="0" max="24" inputmode="numeric" value="' + Math.floor(v / 60) + '"></div>' +
        '<div class="field"><label for="ot-m">Minutes</label><input id="ot-m" type="number" min="0" max="59" step="5" inputmode="numeric" value="' + (v % 60) + '"></div></div>';
    };
    var readMin = function (el) { return (Number(el.querySelector("#ot-h").value) || 0) * 60 + (Number(el.querySelector("#ot-m").value) || 0); };
    var head = '<p class="sub" style="margin-top:-6px">' + esc(o.staffName) + " · " + esc(fmtDate(o.date)) + " · worked " + hm(o.workedMin) + " · overtime " + hm(min) + "</p>";
    if (kind === "check") {
      var custs = (st.whCustomers || []).map(function (c) { return c.name; });
      sheet("<h2>Check overtime</h2>" + head + '<div class="stack">' + hoursFields(min) +
        '<div class="field"><label for="ot-cust">Customer / for whom</label><input id="ot-cust" list="ot-custs" placeholder="e.g. Gulf Foods, or Internal" value="' + esc(o.customer || "") + '">' +
        '<datalist id="ot-custs">' + custs.map(function (n) { return '<option value="' + esc(n) + '">'; }).join("") + "</datalist></div>" +
        '<div class="field"><label for="ot-det">Work details</label><textarea id="ot-det" rows="3" placeholder="e.g. Offloading 2 containers, late truck">' + esc(o.details || "") + "</textarea></div>" +
        '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn good" id="ot-go">Checked – send to CEO</button></div></div>', function (el, close) {
        el.querySelector("#ot-go").onclick = function () {
          var cust = el.querySelector("#ot-cust").value.trim(), det = el.querySelector("#ot-det").value.trim();
          if (!cust || !det) { toast("Please add the customer and the work details."); return; }
          var f = { status: "checked", checkedMin: readMin(el), customer: cust, details: det, checkedBy: me.name, checkedByUid: me.uid, checkedAt: t };
          S.decideOt(id, f, true).then(function () { close(); toast("Checked: sent to the CEO"); pingCEO(o, f.checkedMin); }).catch(function (e) { toast(e.message); });
        };
      });
      return;
    }
    if (kind === "ceo") {
      S.decideOt(id, { status: "ceo", ceoMin: min, ceoBy: me.name, ceoByUid: me.uid, ceoAt: t }, true).then(function () { toast("Approved: " + hm(min) + " · " + kd(otKD(min)) + " KD"); pingHR(o, min); }).catch(function (e) { toast(e.message); });
      return;
    }
    if (kind === "ceo-change") {
      sheet("<h2>Change overtime</h2>" + head + '<div class="stack">' + hoursFields(min) + '<div class="field"><label for="ot-note">Reason (optional)</label><input id="ot-note"></div>' +
        '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn good" id="ot-go">Approve this amount</button></div></div>', function (el, close) {
        el.querySelector("#ot-go").onclick = function () {
          var v = readMin(el), f = { status: "ceo", ceoMin: v, ceoBy: me.name, ceoByUid: me.uid, ceoAt: t, ceoNote: el.querySelector("#ot-note").value.trim() };
          S.decideOt(id, f, true).then(function () { close(); toast("Approved: " + hm(v) + " · " + kd(otKD(v)) + " KD"); pingHR(o, v); }).catch(function (e) { toast(e.message); });
        };
      });
      return;
    }
    if (kind === "pay") {
      S.decideOt(id, { status: "approved", approvedMin: min, note: "" }).then(function () { toast("Final approved: " + hm(min) + " · " + kd(otKD(min)) + " KD"); }).catch(function (e) { toast(e.message); });
      return;
    }
    sheet("<h2>Reject overtime</h2>" + head + '<div class="stack"><div class="field"><label for="ot-note">Reason</label><input id="ot-note" placeholder="e.g. not approved by the customer"></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn bad" id="ot-go">Reject</button></div></div>', function (el, close) {
      el.querySelector("#ot-go").onclick = function () {
        var note = el.querySelector("#ot-note").value.trim();
        if (!note) { toast("Please write the reason."); return; }
        S.decideOt(id, { status: "rejected", approvedMin: 0, decisionNote: note }).then(function () { close(); toast("Overtime rejected"); }).catch(function (e) { toast(e.message); });
      };
    });
  }
  /** HR: adds every CEO-approved day to payroll at once (the hours the CEO approved). */
  function otPayAll() {
    var w = st.allOt.filter(function (o) { return otStep(o) === "pay"; });
    if (!w.length) return;
    var min = w.reduce(function (a, o) { return a + otMinOf(o); }, 0);
    sheet("<h2>Give final approval to all?</h2><p>" + plural(w.length, "overtime day") + " · " + hm(min) + " · <b>" + kd(otKD(min)) + " KD</b>, as the CEO approved them.</p>" +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn good" id="pay-all-go">✔ Approve all</button></div>', function (el, close) {
      el.querySelector("#pay-all-go").onclick = function () {
        this.disabled = true;
        Promise.all(w.map(function (o) { return S.decideOt(o.id, { status: "approved", approvedMin: otMinOf(o), note: "" }); }))
          .then(function () { close(); toast("Final approved: " + plural(w.length, "day") + " · " + kd(otKD(min)) + " KD"); })
          .catch(function (e) { close(); toast(e.message); });
      };
    });
  }
  function pingCEO(o, min) {
    var to = st.users.filter(function (u) { return u.ceo === true && u.uid !== o.ownerUid; }).map(function (u) { return u.uid; });
    ownerUids().forEach(function (x) { if (to.indexOf(x) < 0) to.push(x); });
    ping(to, { title: "Overtime to approve: " + o.staffName, body: fmtDate(o.date) + " · " + hm(min), href: "#/time/ot" });
  }
  function pingHR(o, min) {
    var to = st.users.filter(function (u) { return u.hr === true && u.uid !== o.ownerUid; }).map(function (u) { return u.uid; });
    ownerUids().forEach(function (x) { if (to.indexOf(x) < 0) to.push(x); });
    ping(to, { title: "CEO approved overtime: " + o.staffName, body: fmtDate(o.date) + " · " + hm(min) + " · " + kd(otKD(min)) + " KD – approved by " + st.user.name + ". Please give the final approval.", href: "#/time/ot", prio: "high" });
  }

  /** 8.9.43 one row per person per day: the clock-ins, regular hours, overtime (separate), its status and amount. */
  function teDays(m, who) {
    var g = {};
    st.allAtt.forEach(function (e) {
      if (monthOf(e.date) !== m || (who !== "all" && e.ownerUid !== who)) return;
      var k = e.ownerUid + "_" + e.date;
      (g[k] = g[k] || { uid: e.ownerUid, date: e.date, name: e.staffName, entries: [] }).entries.push(e);
    });
    st.allOt.forEach(function (o) {
      if (monthOf(o.date) !== m || (who !== "all" && o.ownerUid !== who)) return;
      var k = o.ownerUid + "_" + o.date;
      g[k] = g[k] || { uid: o.ownerUid, date: o.date, name: o.staffName, entries: [] };
      g[k].ot = o;
    });
    return Object.keys(g).map(function (k) {
      var d = g[k], u = userById(d.uid), c = dayCalc(d.entries, u, d.date, false), o = d.ot, can = otDay(u, d.date);
      var open = d.entries.some(function (e) { return !e.outAt; });
      // the overtime of the day: the approval's hours when there is one, otherwise what the clock-ins give
      var otm = o ? (o.status === "rejected" ? 0 : otMinOf(o) || 0) : can ? c.ot : 0;
      var reg = o && o.manual && !d.entries.length ? 0 : c.regular;
      return { uid: d.uid, date: d.date, name: d.name || u.name || "", u: u, entries: d.entries.sort(function (a, b) { return a.inAt - b.inAt; }), c: c, ot: o, otMin: otm, regMin: reg, can: can, open: open,
        approved: o && o.status === "approved" ? o.approvedMin || 0 : 0, type: c.type };
    }).sort(function (a, b) { return b.date.localeCompare(a.date) || a.name.localeCompare(b.name); });
  }
  function teStatus(r) {
    if (r.ot) return otChip(r.ot);
    if (!r.can) return '<span class="status muted">' + (noOtRole(r.u) ? "No OT · manager / admin" : "No OT · Regular shift") + "</span>";
    if (r.open) return '<span class="status good">still in</span>';
    return r.c.ot ? '<span class="status muted">not sent yet</span>' : "";
  }
  function timeEntries(m) {
    var keys = lastMonths(2);
    if (!m || keys.indexOf(m) < 0) m = keys[0];
    var who = st.office.timeStaff || "all", showKD = isCEO() || isHR(), fx = fixedOt();
    var rows = teDays(m, who);
    var T = function (f) { return sum(rows, f); };
    var regT = T(function (r) { return r.regMin; }), otT = T(function (r) { return r.otMin; }), apT = T(function (r) { return r.approved; });
    var friT = T(function (r) { return r.type !== "normal" ? r.otMin : 0; }), waitT = T(function (r) { return r.ot && OT_WAIT.indexOf(r.ot.status) >= 0 ? r.otMin : 0; });
    var h = monthChips("#/time/entries/", m, keys) + '<div class="spread" style="margin-bottom:10px;gap:8px;flex-wrap:wrap"><select id="time-staff" aria-label="Staff"><option value="all">Everyone</option>' +
      staffList().map(function (u) { return '<option value="' + esc(u.uid) + '"' + (who === u.uid ? " selected" : "") + ">" + esc(u.name) + "</option>"; }).join("") +
      '</select><div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn small" data-act="ot-add">⏱ + Add overtime</button><button class="btn small" data-act="att-csv" data-m="' + m + '">' + ICON.pdf + "Excel (CSV)</button></div></div>";
    h += '<div class="te-sum"><div class="te-box reg"><span>Regular hours</span><b>' + hm(regT) + "</b><em>" + plural(rows.filter(function (r) { return r.entries.length; }).length, "day") + " worked</em></div>" +
      '<div class="te-box ot"><span>Overtime</span><b>' + hm(otT) + "</b><em>" + (friT ? "Friday / holiday " + hm(friT) : "normal days") + "</em></div>" +
      '<div class="te-box ap"><span>OT approved</span><b>' + hm(apT) + "</b><em>" + (waitT ? hm(waitT) + " waiting" : "nothing waiting") + "</em></div>" +
      (showKD && fx ? '<div class="te-box kd"><span>OT amount</span><b>' + kd(otKD(otT)) + " KD</b><em>" + hm(otT) + " × " + kd(tcfg().ot.hourKD) + " KD / h · approved " + kd(otKD(apT)) + "</em></div>" : "") + "</div>" +
      '<p class="sub te-rule">' + (fx ? "Overtime = time after the shift's overtime time, rounded down to " + tcfg().ot.roundTo + " min. " : "Overtime = time over " + hm(standardMin()) + " a day. ") +
      "<b>Friday and public holidays: every hour is overtime.</b> Managers / admins: no overtime.</p>" +
      (canHours() ? '<a class="btn block" style="margin-bottom:12px" href="#/hours/' + m + '">📊 Hours &amp; OT report (for HR)</a>' : "");
    if (!rows.length) return h + '<div class="card empty"><b>No time entries</b>Use “+ Add attendance” for someone who forgot to clock in.</div>';
    var last = "";
    h += '<div class="te-list">';
    rows.forEach(function (r) {
      if (r.date !== last) {
        last = r.date;
        var ty = dayType(r.date);
        h += '<div class="te-date' + (ty !== "normal" ? " fri" : "") + '"><b>' + esc(fmtDate(r.date)) + "</b>" + (ty !== "normal" ? '<span>' + esc(holidayName(r.date) || "Friday") + " · all hours are overtime</span>" : "") + "</div>";
      }
      var flags = [];
      r.entries.forEach(function (e) {
        var li = locNote(e.warehouse, e.inLoc);
        if (li.warn && e.source !== "supervisor") flags.push("In: " + li.text);
        if (e.outLoc && e.outLoc.auto === "end") { if (lateSync(e, "in")) flags.push("Sent late (no signal?)"); return; }
        if (e.outAt && e.source !== "supervisor" && e.outWarehouse === "other") flags.push("Out at LIVE" + (nearestText(e.outLoc) ? " (" + nearestText(e.outLoc) + ")" : e.outLoc && e.outLoc.lat ? "" : " – no location"));
        else if (e.outAt && e.source !== "supervisor") { var lo = locNote(e.outWarehouse || e.warehouse, e.outLoc); if (lo.warn) flags.push("Out: " + lo.text); }
        if (lateSync(e, "in") || lateSync(e, "out")) flags.push("Sent late (no signal?)");
      });
      var o = r.ot, kdTxt = showKD && fx && r.otMin ? kd(otKD(r.otMin)) + " KD" : "";
      h += '<div class="te-row' + (r.type !== "normal" ? " fri" : "") + '"><div class="te-who"><b>' + esc(r.name) + "</b>" +
        r.entries.map(function (e) {
          return '<span class="te-ent">' + esc(whName(e.warehouse)) + (e.outWarehouse ? " → " + esc(outName(e)) : "") + " · <b>" + clock(e.inAt) + " – " + (e.outAt ? clock(e.outAt) : '<em class="good">in</em>') + "</b>" +
            (e.source === "supervisor" ? ' <i class="te-tag">✍ added by ' + esc(e.editedBy || "office") + "</i>" : e.editedBy ? ' <i class="te-tag">edited by ' + esc(e.editedBy) + "</i>" : "") +
            (e.note ? ' <i class="te-tag">' + esc(e.note) + "</i>" : "") + (e.inLoc && e.inLoc.auto ? ' <i class="te-tag">🔄 switched by itself</i>' : "") + (e.outAt && e.outLoc && e.outLoc.auto === "end" ? ' <i class="te-tag">⏰ signed out by the app</i>' : "") + (e.inLoc && e.inLoc.qr ? ' <span class="qr-chip"><i class="qi">' + ICON.qr + "</i>QR</span>" : "") +
            (e.outAt && e.outLoc && e.outLoc.lat && (e.outWarehouse === "other" || locNote(e.outWarehouse || e.warehouse, e.outLoc).warn) ? ' <a href="' + esc(mapLink(e.outLoc)) + '" target="_blank" rel="noopener">Map</a>' : "") +
            (e.ownerUid !== st.user.uid ? ' <button class="te-edit" data-act="entry-edit" data-id="' + esc(e.id) + '">Edit</button>' : "") + "</span>";
        }).join("") +
        (!r.entries.length ? '<span class="te-ent muted">No clock-in – overtime only</span>' : "") +
        (o && o.manual ? '<span class="te-tag">✍ Overtime added by ' + esc(o.manualBy || "office") + (o.manualNote ? " · " + esc(o.manualNote) : "") + "</span>" : "") +
        (flags.length ? '<span class="te-flag">⚠ ' + esc(flags.join(" · ")) + "</span>" : "") + "</div>" +
        '<div class="te-nums"><div class="te-n reg"><span>Regular</span><b>' + (r.entries.length ? hm(r.regMin) : "—") + "</b></div>" +
        '<div class="te-n ot' + (r.otMin ? " on" : "") + '"><span>Overtime</span><b>' + (r.otMin ? hm(r.otMin) : "—") + "</b>" + (kdTxt ? "<em>" + kdTxt + "</em>" : "") + "</div></div>" +
        '<div class="te-st">' + teStatus(r) + (r.uid !== st.user.uid && otDay(r.u, r.date) && handOt(r.u, r.date) && (!o || o.status === "pending" || o.status === "rejected") ? '<button class="te-edit" data-act="ot-add" data-uid="' + esc(r.uid) + '" data-date="' + r.date + '">' + (o && o.manual ? "Change OT" : "Set OT by hand") + "</button>" : "") + "</div></div>";
    });
    h += "</div>";
    return h;
  }

  /** 8.9.54 (owner's Excel "OT sheet": Date / Employee / Work details / From / To / Total hours / OT rate / OT amount) – from the clock-in records + OT approvals. */
  function ampm(ms) {
    if (ms == null) return "";
    var d = new Date(ms), h = d.getHours(), mi = d.getMinutes();
    return ((h % 12) || 12) + ":" + (mi < 10 ? "0" : "") + mi + " " + (h < 12 ? "AM" : "PM");
  }
  function tAmpm(t) { if (!t) return ""; var p = t.split(":"); var d = new Date(2000, 0, 1, Number(p[0]) || 0, Number(p[1]) || 0); return ampm(d.getTime()); }
  var MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function dMonY(d) { var p = d.split("-"); return Number(p[2]) + "-" + MON3[Number(p[1]) - 1] + "-" + p[0].slice(2); }
  function mY(m) { var p = m.split("-"); return MON3[Number(p[1]) - 1] + "-" + p[0].slice(2); }
  /** when the overtime of a day started and ended: typed on a by-hand day, else from the clock-ins (normal day from the shift's overtime time) */
  function otSpan(r) {
    var o = r.ot;
    if (o && o.fromT && o.toT) return { from: tAmpm(o.fromT), to: tAmpm(o.toT) };
    var es = r.entries.filter(function (e) { return e.inAt; });
    if (!es.length) return { from: "", to: "" };
    var first = es[0].inAt, last = es.reduce(function (a, e) { return e.outAt ? Math.max(a, e.outAt) : a; }, 0), open = es.some(function (e) { return !e.outAt; });
    var start = first;
    if (r.type === "normal") {
      var of = otFromMs(r.date, shiftAt(r.u, firstIn(es, r.date)));
      start = Math.max(first, of);
      if (strictDay(r.u, r.date)) { var o1 = es.filter(function (e) { return e.inAt >= of; })[0]; if (o1) start = o1.inAt; } // overtime starts at its own sign-in
      if (!fixedOt() && last) start = Math.max(first, last - r.otMin * 60000);
    }
    return { from: ampm(start), to: open ? "still in" : last ? ampm(last) : "" };
  }
  function otSheetData(m) {
    var who = st.office.timeStaff || "all", only = st.office.otsAp === "ap";
    var rows = teDays(m, who).filter(function (r) { return r.otMin > 0 && (!only || (r.ot && r.ot.status === "approved")); })
      .sort(function (a, b) { return a.date.localeCompare(b.date) || a.name.localeCompare(b.name); });
    var rate = Number(tcfg().ot.hourKD) || 0, whs = {}, deps = {};
    rows.forEach(function (r) {
      r.span = otSpan(r);
      r.hrs = Math.round(r.otMin / 60 * 100) / 100;
      // 8.9.59 (owner): the OT amount is added only once the CEO has approved (CEO approved / final approved); before that it stays empty.
      r.paid = !!(r.ot && (r.ot.status === "ceo" || r.ot.status === "approved"));
      r.kd = r.paid ? otKD(r.otMin) : 0;
      r.work = r.ot ? [r.ot.customer, r.ot.details].filter(Boolean).join(" - ") : "";
      r.entries.forEach(function (e) { whs[e.warehouse] = 1; if (e.outWarehouse && e.outWarehouse !== "other") whs[e.outWarehouse] = 1; });
      if (r.u && r.u.department) deps[r.u.department] = 1;
    });
    var all = tcfg().warehouses.filter(function (w) { return w.id !== "other"; }), wl = Object.keys(whs).filter(function (k) { return k !== "other"; });
    var loc = !wl.length ? "—" : wl.length >= all.length ? "ALL - " + all.length + " WAREHOUSE" : wl.map(whName).join(", ");
    var dl = Object.keys(deps);
    return { rows: rows, rate: rate, loc: loc, dept: dl.length === 1 ? dl[0] : dl.length ? dl.join(", ") : "—", month: mY(m),
      hrs: Math.round(sum(rows, function (r) { return r.otMin; }) / 60 * 100) / 100, kd: Math.round(sum(rows, function (r) { return r.kd; }) * 1000) / 1000,
      apHrs: Math.round(sum(rows, function (r) { return r.paid ? r.otMin : 0; }) / 60 * 100) / 100, wait: rows.filter(function (r) { return !r.paid; }).length };
  }
  function otSheet(m) {
    var keys = lastMonths(3);
    if (!m || keys.indexOf(m) < 0) m = keys[0];
    var who = st.office.timeStaff || "all", showKD = (isCEO() || isHR()) && fixedOt(), d = otSheetData(m), only = st.office.otsAp === "ap";
    var h = monthChips("#/time/otsheet/", m, keys) + '<div class="spread" style="margin-bottom:10px;gap:8px;flex-wrap:wrap"><select id="time-staff" aria-label="Staff"><option value="all">Everyone</option>' +
      staffList().map(function (u) { return '<option value="' + esc(u.uid) + '"' + (who === u.uid ? " selected" : "") + ">" + esc(u.name) + "</option>"; }).join("") +
      '</select><div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn small primary" data-act="ot-add">⏱ + Add missing OT</button>' +
      '<button class="btn small" data-act="ots-xls" data-m="' + m + '">⬇ Excel</button><button class="btn small" data-act="ots-xls" data-share="1" data-m="' + m + '">↗ Share</button></div></div>' +
      '<div class="chips" style="margin-bottom:10px"><button class="chip' + (only ? "" : " on") + '" data-act="ots-f" data-v="">All overtime</button><button class="chip' + (only ? " on" : "") + '" data-act="ots-f" data-v="ap">✅ Approved only</button></div>';
    // 8.9.58 (owner: "not stylish – make it nice"): red hero card + phone cards, table on wide screens; works in dark mode.
    h += '<div class="ots-hero"><div class="ots-hl"><span class="ots-k">OT SHEET · ' + esc(d.month) + '</span><b class="ots-m">' + esc(monthLabel(m)) + '</b>' +
      '<span class="ots-meta">📍 ' + esc(d.loc) + '</span><span class="ots-meta">🏢 ' + esc(d.dept) + "</span></div>" +
      '<div class="ots-stats"><div><b>' + d.hrs + '</b><span>OT hours</span></div><div><b>' + d.rows.length + "</b><span>" + (d.rows.length === 1 ? "line" : "lines") + "</span></div>" +
      (showKD ? '<div class="ots-kd"><b>' + kd(d.kd) + '</b><span>KD · CEO approved' + (d.wait ? " · " + d.wait + " waiting" : "") + "</span></div>" : "") + "</div></div>";
    if (!d.rows.length) return h + '<div class="card empty"><b>No overtime in ' + esc(monthLabel(m)) + "</b>Missed someone? Tap “⏱ + Add missing OT”.</div>";
    h += '<div class="ots-cards">' + d.rows.map(function (r) {
      var o = r.ot, can = r.uid !== st.user.uid && (!o || o.status === "pending" || o.status === "rejected"), fri = r.type !== "normal";
      return '<div class="ots-c' + (fri ? " fri" : "") + '"><div class="ots-c1"><span class="ots-d">' + esc(dMonY(r.date)) + (fri ? " · " + esc(holidayName(r.date) || "Friday") : "") + '</span>' + teStatus(r) + "</div>" +
        '<div class="ots-c2"><b class="ots-n">' + esc((r.name || "").toUpperCase()) + '</b><span class="ots-h">' + r.hrs + "<small> h</small></span></div>" +
        '<div class="ots-c3"><span class="ots-t">🕘 ' + esc(r.span.from || "—") + " → " + esc(r.span.to || "—") + "</span>" + (showKD ? (r.paid ? '<span class="ots-a">' + kd(r.kd) + " KD</span>" : '<span class="ots-a wait">KD after CEO approval</span>') : "") + "</div>" +
        '<div class="ots-w">' + (r.work ? esc(r.work) : '<span class="ots-nw">Work details – not checked yet</span>') + (o && o.manual ? ' <i class="te-tag">✍ by hand</i>' : "") + "</div>" +
        (can ? '<button class="te-edit" data-act="ot-add" data-uid="' + esc(r.uid) + '" data-date="' + r.date + '">✏️ Edit</button>' : "") + "</div>";
    }).join("") + '<div class="ots-c ots-ctot"><b>TOTAL · ' + plural(d.rows.length, "line") + "</b><span>" + d.hrs + " h" + (showKD ? " · " + kd(d.kd) + " KD" : "") + "</span></div></div>";
    h += '<div class="card flush table-wrap ots-tw"><table class="ots"><thead><tr><th>Date</th><th>Employee Name</th><th>Work Details</th><th>From</th><th>To</th><th class="r">Total Hours</th>' +
      (showKD ? '<th class="r">OT Rate</th><th class="r">OT Amount</th>' : "") + "<th>Status</th><th></th></tr></thead><tbody>" +
      d.rows.map(function (r) {
        var o = r.ot, can = r.uid !== st.user.uid && (!o || o.status === "pending" || o.status === "rejected");
        return '<tr class="' + (r.type !== "normal" ? "fri" : "") + '"><td>' + esc(dMonY(r.date)) + (r.type !== "normal" ? '<i class="ots-fri">' + esc(holidayName(r.date) || "Friday") + "</i>" : "") + "</td><td><b>" + esc((r.name || "").toUpperCase()) + "</b></td>" +
          "<td>" + (r.work ? esc(r.work) : '<span class="sub" style="margin:0">— not checked yet</span>') + (o && o.manual ? ' <i class="te-tag">✍ by hand</i>' : "") + "</td>" +
          "<td>" + esc(r.span.from || "—") + "</td><td>" + esc(r.span.to || "—") + '</td><td class="r"><b>' + r.hrs + "</b></td>" +
          (showKD ? '<td class="r">' + d.rate + '</td><td class="r">' + (r.paid ? "<b>" + kd(r.kd) + "</b>" : '<span class="sub" style="margin:0" title="Added after CEO approval">—</span>') + "</td>" : "") +
          "<td>" + teStatus(r) + "</td><td>" + (can ? '<button class="te-edit" data-act="ot-add" data-uid="' + esc(r.uid) + '" data-date="' + r.date + '">Edit</button>' : "") + "</td></tr>";
      }).join("") +
      '<tr class="ots-tot"><td colspan="5">TOTAL · ' + plural(d.rows.length, "line") + '</td><td class="r">' + d.hrs + "</td>" + (showKD ? '<td></td><td class="r">' + kd(d.kd) + "</td>" : "") + "<td></td><td></td></tr></tbody></table></div>" +
      '<p class="sub" style="font-size:12.5px;margin-top:8px">From the clock-in / out records. Normal days: 10 hours, then overtime – clocked in around 6 am → from 4 pm, around 8 am → from 6 pm; Friday and holidays: all hours. Work details come from the supervisor\'s check. Total hours = the hours of the latest approval step.' + (showKD ? " <b>OT Amount is added only after the CEO approves</b> (CEO approved / Final approved); waiting lines show —." : "") + "</p>";
    return h;
  }
  var OTS_ST = { pending: ["Waiting check", "amb"], checked: ["Waiting CEO", "amb"], ceo: ["CEO approved", "ok"], approved: ["Final approved", "ok"], rejected: ["Rejected", "bad"] };
  /** 8.9.59 (owner: "Excel more professional, well designed"): styled OT sheet – red title band, info boxes, dark red header, zebra rows, status colours, total row. */
  function otSheetXls(m, share) {
    if (!window.EZBackup) { toast("Excel isn't available."); return; }
    var d = otSheetData(m), showKD = (isCEO() || isHR()) && fixedOt(), X = EZBackup.col;
    var RED = "C8102E", DRK = "7F0A1D", HD = "9E0B24", LN = "D9D9D9", FRI = "FFF1E0", ZB = "F8F8F8";
    var heads = ["Date", "Employee Name", "Work Details", "From", "To", "Total Hours"].concat(showKD ? ["OT Rate (KD)", "OT Amount (KD)"] : []).concat(["Status"]);
    var n = heads.length, last = X(n - 1), rows = [], merges = [], H = {};
    function c(v, st) { return { v: v, st: st }; }
    function line(arr) { while (arr.length < n) arr.push(""); rows.push(arr); return rows.length - 1; }
    var tSt = { b: 1, sz: 18, color: "FFFFFF", bg: RED, h: "left" }, sSt = { i: 1, sz: 10, color: "FFFFFF", bg: DRK, h: "left" };
    var r0 = line([c((C.companyName || "EZ Storage").toUpperCase() + "  ·  OVERTIME SHEET", tSt)].concat(Array(n - 1).fill(c("", tSt))));
    H[r0] = 34; merges.push("A1:" + last + "1");
    var r1 = line([c(monthLabel(m) + "  ·  from the clock-in / out records  ·  made " + fmtDate(today()), sSt)].concat(Array(n - 1).fill(c("", sSt))));
    H[r1] = 20; merges.push("A2:" + last + "2");
    H[line([])] = 8;
    var lab = { b: 1, sz: 10, color: "555555", bg: "F2F2F2", border: LN, h: "left" }, val = { b: 1, sz: 11, color: "222222", border: LN, h: "left" };
    var valN = { b: 1, sz: 11, color: "222222", border: LN, h: "right", fmt: "0.00" }, valK = { b: 1, sz: 12, color: RED, border: LN, h: "right", fmt: "#,##0.000" };
    var info = [["Location", d.loc], ["Department", d.dept], ["Month", d.month]].concat(showKD ? [["OT Hourly Rate (KWD)", d.rate]] : []);
    var sum2 = [["Total OT hours", d.hrs, valN], ["OT lines", d.rows.length, { b: 1, sz: 11, color: "222222", border: LN, h: "right" }]]
      .concat(showKD ? [["OT amount (CEO approved)", d.kd, valK], ["Waiting approval (no amount yet)", d.wait + (d.wait === 1 ? " line" : " lines"), { b: 1, sz: 11, color: "8A5A00", border: LN, h: "right" }]] : []);
    var lc = n - 3; // right block: label over 2 columns, value in the last
    for (var i = 0; i < Math.max(info.length, sum2.length); i++) {
      var a = info[i], b2 = sum2[i], arr = [];
      arr[0] = a ? c(a[0], lab) : ""; arr[1] = a ? c(a[1], typeof a[1] === "number" ? { b: 1, sz: 11, border: LN, h: "left", fmt: "0.000" } : val) : ""; arr[2] = a ? c("", val) : "";
      if (b2) { arr[lc] = c(b2[0], lab); arr[lc + 1] = c("", lab); arr[n - 1] = c(b2[1], b2[2]); }
      var ri = line(arr); H[ri] = 20;
      if (a) merges.push("B" + (ri + 1) + ":C" + (ri + 1));
      if (b2) merges.push(X(lc) + (ri + 1) + ":" + X(lc + 1) + (ri + 1));
    }
    H[line([])] = 10;
    var hSt = { b: 1, sz: 10, color: "FFFFFF", bg: HD, border: "7F0A1D", h: "center", wrap: 1 };
    var hr = line(heads.map(function (t, k) { return c(t, k === 1 || k === 2 ? Object.assign({}, hSt, { h: "left" }) : hSt); }));
    H[hr] = 28;
    d.rows.forEach(function (r, k) {
      var bg = r.type !== "normal" ? FRI : k % 2 ? ZB : null, base = { sz: 10, color: "222222", border: LN };
      if (bg) base.bg = bg;
      var S = function (o) { return Object.assign({}, base, o); };
      var stt = r.ot ? (OTS_ST[r.ot.status] || [r.ot.status, "amb"]) : ["Not sent", "grey"];
      var sc = { ok: ["E2F4E8", "1B7A3D"], amb: ["FFF4DB", "8A5A00"], bad: ["FDE3E6", "B00020"], grey: ["EFEFEF", "666666"] }[stt[1]];
      var row = [c(dMonY(r.date) + (r.type !== "normal" ? "  (" + (holidayName(r.date) || "Fri") + ")" : ""), S({ h: "left", color: r.type !== "normal" ? "C45A00" : "222222", b: r.type !== "normal" ? 1 : 0 })),
        c((r.name || "").toUpperCase(), S({ b: 1, h: "left" })), c(r.work || "—", S({ h: "left", wrap: 1, color: r.work ? "222222" : "999999" })),
        c(r.span.from || "—", S({ h: "center" })), c(r.span.to || "—", S({ h: "center" })), c(r.hrs, S({ h: "right", b: 1, fmt: "0.00" }))];
      if (showKD) row.push(c(d.rate, S({ h: "right", fmt: "0.000", color: "555555" })), r.paid ? c(r.kd, S({ h: "right", b: 1, fmt: "#,##0.000", color: "1B7A3D" })) : c("—", S({ h: "center", color: "AAAAAA" })));
      row.push(c(stt[0], { b: 1, sz: 10, color: sc[1], bg: sc[0], border: LN, h: "center" }));
      H[line(row)] = 20;
    });
    var tS = { b: 1, sz: 11, color: "FFFFFF", bg: RED, border: DRK };
    var tot = [c("TOTAL  ·  " + d.rows.length + (d.rows.length === 1 ? " line" : " lines"), Object.assign({}, tS, { h: "left" })), c("", tS), c("", tS), c("", tS), c("", tS), c(d.hrs, Object.assign({}, tS, { h: "right", fmt: "0.00" }))];
    if (showKD) tot.push(c("", tS), c(d.kd, Object.assign({}, tS, { h: "right", fmt: "#,##0.000" })));
    tot.push(c("", tS));
    var tr = line(tot); H[tr] = 24; merges.push("A" + (tr + 1) + ":E" + (tr + 1));
    line([]);
    var note = { i: 1, sz: 9, color: "777777", h: "left" };
    [showKD ? "OT Amount is added only after the CEO approves the hours (CEO approved / Final approved). Lines still waiting show — and are not in the total amount." : "",
      "Normal days: overtime from the shift's overtime time; Friday and public holidays: all hours (orange rows). Work details come from the supervisor's check.",
      "Total hours = the hours of the latest approval step. Prepared with " + (C.appName || "EZ Staff") + "."].filter(Boolean).forEach(function (t) {
      var ri = line([c(t, note)]); merges.push("A" + (ri + 1) + ":" + last + (ri + 1));
    });
    var cols = [21, 30, 48, 11, 11, 11].concat(showKD ? [12, 15] : []).concat([16]);
    var blob = EZBackup.xlsx([{ name: "OT " + d.month, rows: rows, cols: cols, merges: merges, heights: H, freeze: hr + 1, grid: false, landscape: true }]), fn = "OT sheet " + d.month + ".xlsx";
    if (share) shareFile(blob, fn, "OT sheet " + d.month); else saveFile(blob, fn);
  }

  /** 8.9.63 (owner: "add attendance / OT for whoever missed – straight to final approval and payment"): the CEO, HR and EZ Management may
   *  save a by-hand day as final approved at once (all three steps by them, `direct: true`). */
  function canDirect() { return !LOCAL && isHR(); }
  /** 8.9.75 (owner: "enter again one by one, everyone, from the beginning – full options, only me and Harichandra"): EZ Management
   *  (main + second EZ Management accounts) add / change any person's attendance and overtime on any day, also final approved days and people turned off */
  function ownAll() { return !LOCAL && canPeople() && isHR(); }
  function handStaff(otOnly) {
    if (!ownAll()) return staffList().filter(function (u) { return u.uid !== st.user.uid && (!otOnly || !noOtRole(u)); });
    return (st.users || []).filter(function (u) { return u.uid !== st.user.uid && !u.pending && !isMainOwnerU(u) && (!otOnly || !noOtRole(u)); })
      .sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
  }
  function staffOpt(u, sel) { return '<option value="' + esc(u.uid) + '"' + (sel ? " selected" : "") + ">" + esc(u.name) + (u.active === false ? " (turned off)" : "") + "</option>"; }
  function directFields(min, note) {
    var me = st.user, t = Date.now();
    return { status: "approved", direct: true, checkedMin: min, checkedBy: me.name || "", checkedByUid: me.uid, checkedAt: t, ceoMin: min, ceoBy: me.name || "", ceoByUid: me.uid, ceoAt: t,
      approvedMin: min, decidedBy: me.name || "", decidedByUid: me.uid, decidedAt: t, note: "", directNote: note || "" };
  }
  function directBox(id) {
    return canDirect() ? '<label class="check ot-direct"><input type="checkbox" id="' + id + '" checked> <span><b>⚡ Final approve now – goes straight to payment</b><br><small>Skips check → CEO → HR (you approve it). Untick to send it through the normal steps.</small></span></label>' : "";
  }

  /** 8.9.43 the office types a person's overtime by hand (forgot to clock in / out, phone broken or repaired, worked outside the app). */
  function otAddSheet(uidPreset, datePreset) {
    if (!isOffice()) { toast("Only supervisors and above add overtime by hand."); return; }
    var staff = handStaff(true);
    if (!staff.length) { toast("There is nobody to add overtime for."); return; }
    var uid = uidPreset || (st.office.timeStaff && st.office.timeStaff !== "all" ? st.office.timeStaff : staff[0].uid), date = datePreset || today();
    var REASONS = ["Forgot to clock in / out", "Phone repaired / no phone", "No signal / app problem", "Worked outside the app", "Correction"];
    var h = '<h2>⏱ Add overtime by hand</h2><p class="sub" style="margin-top:-6px">For someone who forgot to clock out, had no phone or worked outside the app. Only supervisors and above can do this, never for themselves. ' + (canDirect() ? "CEO / HR / EZ Management: tick “Final approve now” to send it straight to payment." : "It still goes through the approval steps.") + '</p><div class="stack">' +
      (ownAll() ? '<div class="banner good" style="font-size:13px">👑 EZ Management – full options: any person, any day since the start, also days already final approved (saving replaces them).</div>' : "") +
      '<div class="field"><label for="oa-staff">Staff</label><select id="oa-staff">' + staff.map(function (u) { return staffOpt(u, u.uid === uid); }).join("") + "</select></div>" +
      '<div class="field"><label for="oa-date">Date</label><input id="oa-date" type="date" value="' + date + '" max="' + today() + '"></div>' +
      '<div id="oa-info" class="banner" style="font-size:13.5px"></div>' +
      '<div class="grid2"><div class="field"><label for="oa-from">OT from</label><input id="oa-from" type="time"></div><div class="field"><label for="oa-to">OT to</label><input id="oa-to" type="time"><span class="hint">After midnight is fine (e.g. 6:00 PM → 1:00 AM = 7 h).</span></div></div>' +
      '<div class="grid2"><div class="field"><label for="oa-h">Overtime hours</label><input id="oa-h" type="number" min="0" max="24" inputmode="numeric" value="0"></div>' +
      '<div class="field"><label for="oa-m">Minutes</label><input id="oa-m" type="number" min="0" max="59" step="5" inputmode="numeric" value="0"></div></div>' +
      '<div id="oa-kd" class="sub" style="margin:-4px 0 0;font-size:13px"></div>' +
      '<div class="field"><label>Why by hand?</label><div class="chips">' + REASONS.map(function (x) { return '<button type="button" class="chip" data-oar="' + esc(x) + '">' + esc(x) + "</button>"; }).join("") + "</div>" +
      '<input id="oa-note" maxlength="120" placeholder="Reason" style="margin-top:6px"></div>' +
      '<div class="field"><label for="oa-cust">Customer / for whom (optional)</label><input id="oa-cust" maxlength="80" placeholder="e.g. Gulf Foods, or Internal"></div>' +
      '<div class="field"><label for="oa-det">Work details (optional)</label><input id="oa-det" maxlength="200" placeholder="e.g. Offloading 2 containers"></div>' + directBox("oa-direct") +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="oa-save">Save overtime</button></div></div>';
    sheet(h, function (el, close) {
      var ex = null, cur = null;
      function look() {
        var u = userById(el.querySelector("#oa-staff").value), d = el.querySelector("#oa-date").value, info = el.querySelector("#oa-info");
        ex = (st.allOtRaw || st.allOt).filter(function (o) { return o.id === u.uid + "_" + d; })[0] || null;
        var es = st.allAtt.filter(function (e) { return e.ownerUid === u.uid && e.date === d; });
        cur = dayCalc(es, u, d, true);
        var ty = dayType(d), t = (ty !== "normal" ? "<b>" + esc(holidayName(d) || "Friday") + ": all hours are overtime.</b> " : "") +
          (es.length ? "Clock-ins that day: " + es.map(function (e) { return clock(e.inAt) + "–" + (e.outAt ? clock(e.outAt) : "open"); }).join(", ") + " · regular " + hm(cur.regular) + " · app overtime " + hm(cur.ot) + "." : "No clock-in that day. You can also add the attendance with “+ Add attendance”.") +
          (ex ? "<br>Already: " + otChip(ex) + (ex.status === "approved" && !ownAll() ? " – already final approved." : ex.status === "approved" ? " – saving with “Final approve now” replaces it." : ex.status !== "pending" && ex.status !== "rejected" && !canDirect() ? " – it is past the first step, change it in the approval steps." : " – saving replaces it.") : "");
        if (!otDay(u, d)) t += "<br><b>" + esc(u.name) + " doesn't get overtime on this day</b> (" + (noOtRole(u) ? "manager / admin" : "Regular shift – only Friday and holidays") + ").";
        if (!handOt(u, d)) t += "<br><b>No sign in = no overtime.</b> On this day only EZ Management can add overtime by hand.";
        info.innerHTML = t;
        var v = ex && (ex.status === "pending" || ownAll()) ? otMinOf(ex) || 0 : cur.ot;
        el.querySelector("#oa-h").value = Math.floor(v / 60); el.querySelector("#oa-m").value = v % 60;
        if (ex && ex.manualNote) el.querySelector("#oa-note").value = ex.manualNote;
        if (ex && ex.customer) el.querySelector("#oa-cust").value = ex.customer;
        if (ex && ex.details) el.querySelector("#oa-det").value = ex.details;
        el.querySelector("#oa-from").value = ex && ex.fromT || ""; el.querySelector("#oa-to").value = ex && ex.toT || "";
        kdLine();
      }
      function mins() { return Math.min(1440, (Number(el.querySelector("#oa-h").value) || 0) * 60 + (Number(el.querySelector("#oa-m").value) || 0)); }
      function kdLine() { var v = mins(); el.querySelector("#oa-kd").textContent = "= " + hm(v) + ((isCEO() || isHR()) && fixedOt() ? " · " + kd(otKD(v)) + " KD" : ""); }
      el.querySelector("#oa-staff").onchange = look; el.querySelector("#oa-date").onchange = look;
      el.querySelector("#oa-h").oninput = kdLine; el.querySelector("#oa-m").oninput = kdLine;
      function span() {
        var f = el.querySelector("#oa-from").value, t = el.querySelector("#oa-to").value;
        if (!f || !t) return;
        var a = f.split(":"), b = t.split(":"), v = (Number(b[0]) * 60 + Number(b[1])) - (Number(a[0]) * 60 + Number(a[1]));
        if (v <= 0) v += 1440;
        el.querySelector("#oa-h").value = Math.floor(v / 60); el.querySelector("#oa-m").value = v % 60; kdLine();
      }
      el.querySelector("#oa-from").onchange = span; el.querySelector("#oa-to").onchange = span;
      el.querySelectorAll("[data-oar]").forEach(function (b) { b.onclick = function () { el.querySelector("#oa-note").value = b.getAttribute("data-oar"); el.querySelectorAll("[data-oar]").forEach(function (x) { x.classList.toggle("on", x === b); }); }; });
      look();
      el.querySelector("#oa-save").onclick = function () {
        var u = userById(el.querySelector("#oa-staff").value), d = el.querySelector("#oa-date").value, v = mins(), note = el.querySelector("#oa-note").value.trim();
        if (!d || d > today()) { toast("Choose the date (today or before)."); return; }
        if (!otDay(u, d)) { toast(u.name + " doesn't get overtime on this day."); return; }
        if (!handOt(u, d)) { toast("No sign in = no overtime. Only EZ Management can add it by hand."); return; }
        if (!v) { toast("Type the overtime hours / minutes."); return; }
        if (!note) { toast("Write why it is added by hand."); return; }
        var dir = !!(el.querySelector("#oa-direct") && el.querySelector("#oa-direct").checked);
        if (ex && ex.status === "approved" && !(ownAll() && dir)) { toast(ownAll() ? "This day is final approved – tick “Final approve now” to replace it." : "This day is already final approved."); return; }
        if (ex && ex.status !== "pending" && ex.status !== "rejected" && !dir) { toast("This day is already " + ex.status + " – change it in the approval steps."); return; }
        var doc = { ownerUid: u.uid, staffName: u.name || "", date: d, workedMin: cur.worked, scheduledMin: cur.scheduled || 0, otMin: v, dayType: dayType(d), shift: shiftLabel(shiftOf(u)), status: "pending",
          manual: true, manualBy: st.user.name || "", manualByUid: st.user.uid, manualAt: Date.now(), manualNote: note };
        var cu = el.querySelector("#oa-cust").value.trim(), de = el.querySelector("#oa-det").value.trim();
        if (cu) doc.customer = cu;
        if (de) doc.details = de;
        var fT = el.querySelector("#oa-from").value, tT = el.querySelector("#oa-to").value;
        if (fT && tT) { doc.fromT = fT; doc.toT = tT; }
        if (dir) Object.assign(doc, directFields(v, note));
        this.disabled = true;
        var btn = this;
        (badRole(u) && canPeople() ? S.setUser(u.uid, { role: "driver" }).then(function () { u.role = "driver"; }) : Promise.resolve()).then(function () { return S.saveOtDay(doc, true); }).then(function () {
          close();
          if (dir) { toast("✅ Final approved: " + u.name + " · " + fmtDate(d) + " · " + hm(v) + (fixedOt() ? " · " + kd(otKD(v)) + " KD" : "") + " – goes to payment"); directPing(u, d, v, note); return; }
          toast("Overtime saved: " + u.name + " · " + fmtDate(d) + " · " + hm(v) + " – waiting for the check");
          ping(["_office"], { title: "Overtime added by hand: " + (u.name || ""), body: fmtDate(d) + " · " + hm(v) + " · " + note + " (by " + st.user.name + ")", href: "#/time/ot" });
        }).catch(function (x) { btn.disabled = false; otWhy(u, d, x); });
      };
    });
  }
  function directPing(u, d, v, note) {
    ping([u.uid], { title: "Overtime approved: " + fmtDate(d), body: hm(v) + " · " + (note || "added by the office"), href: "#/time" });
    ping(ownerUids().concat(["_admin"]).filter(function (x, i, a) { return x && x !== st.user.uid && a.indexOf(x) === i; }), { title: "⚡ Overtime final approved by hand: " + (u.name || ""), body: fmtDate(d) + " · " + hm(v) + (fixedOt() ? " · " + kd(otKD(v)) + " KD" : "") + " · " + (note || "") + " (by " + st.user.name + ")", href: "#/time/ot" });
  }
  /** 8.9.61 (owner: "why does it say I don't have permission?"): explain a refused overtime save – who is signed in, the person's role on the
   *  server and what is already saved for that day – so the reason is clear instead of a bare "permission" message. */
  function otWhy(u, d, x) {
    if (!/permission/i.test(x && x.message || "") || !S.db) { toast(x.message); return; }
    var db = S.db(), me = st.user;
    Promise.all([db.collection("users").doc(u.uid).get().catch(function () { return null; }), db.collection("ot").doc(u.uid + "_" + d).get().catch(function (e) { return { err: e }; })]).then(function (r) {
      var ud = r[0] && r[0].exists ? r[0].data() : null, od = r[1] && r[1].exists ? r[1].data() : null, why = [];
      if (["supervisor", "manager", "admin"].indexOf(me.role) < 0 || me.active !== true) why.push("You are signed in as <b>" + esc(me.name) + "</b> (" + esc(me.role || "?") + (me.active === true ? "" : ", turned off") + ") – only supervisors and above add overtime.");
      if (!ud) why.push("<b>" + esc(u.name) + "</b> has no account record on the server any more.");
      else if (["driver", "supervisor"].indexOf(ud.role || "driver") < 0) why.push("On the server <b>" + esc(u.name) + "</b> has the role <b>" + esc(ud.role) + "</b>" + (["manager", "admin"].indexOf(ud.role) < 0 ? " – not a real role. EZ Management's app fixes it to Staff by itself (open the app as EZ Management, then save again)." : ". Overtime is only for Staff, Team Leaders and Supervisors – choose the right role on People, then save again."));
      if (od && od.ownerUid !== u.uid) why.push("The saved overtime record for that day belongs to someone else (" + esc(od.staffName || od.ownerUid) + ").");
      if (!why.length) why.push("Everything looks right on this phone, so the <b>Firebase rules on the server are out of date</b>. Publish the latest rules (Firebase console → Firestore Database → Rules → paste → Publish), then try again.");
      sheet('<h2>⚠ Overtime not saved</h2><div class="banner bad" style="font-size:14px">' + why.join("<br><br>") + '</div><p class="sub" style="font-size:12.5px;margin-top:8px">Details: ' + esc(u.name) + " · " + esc(d) +
        " · role on server: " + esc(ud ? ud.role || "driver" : "none") + " · saved for that day: " + esc(od ? (od.status || "?") + (od.manual ? " (by hand)" : "") : "nothing") + " · you: " + esc(me.role || "?") + '</p><button class="btn block" data-close>OK</button>');
    });
  }

  /** 8.9.43: an office phone makes the overtime day for anyone whose closed clock-ins give overtime but who has no overtime record yet
   *  (e.g. Friday, or they clocked out on an old app). Only creates missing ones – never changes a decision. */
  var otSweepT = null, otSwept = {};
  function otSweepSoon() {
    if (LOCAL || !isOffice() || !st.allAttRaw || !st.allOtRaw || !(st.users || []).length || !st.autoCfg || !st.setLoaded) return; // 8.9.168: never work out days before the rules are known
    clearTimeout(otSweepT);
    otSweepT = setTimeout(otSweep, 8000);
  }
  function otSweep() {
    var has = {}, g = {}, td = today();
    // 8.9.74 (owner: "put this change on the system from the beginning – whoever missed OT"): every day from 1 Dec 2026 (the start), not only 31 days
    var from = "2026-12-01", boss = isCEO() && isHR();
    st.allOtRaw.forEach(function (o) { has[o.id] = o; });
    st.allAtt.forEach(function (e) { if (e.date >= from && e.date <= td) (g[e.ownerUid + "_" + e.date] = g[e.ownerUid + "_" + e.date] || []).push(e); });
    Object.keys(g).forEach(function (k) {
      var ex = has[k];
      if ((ex && (ex.manual || ex.direct || ex.status === "rejected"))) return;
      var es = g[k], e0 = es[0], u = userById(e0.ownerUid);
      if (u.uid === st.user.uid || !u.name || !otDay(u, e0.date) || es.some(function (e) { return !e.outAt; })) return;
      var c = dayCalc(es, u, e0.date, true), sig = c.ot + "|" + c.worked; // once per result: overtime signed in later the same day is worked out again
      if (otSwept[k] === sig) return;
      if (ex && ex.status !== "pending") {
        // 8.9.74: a day already checked / CEO approved / final approved is corrected in place (status kept) by EZ Management's / CEO's app,
        // only when nobody changed the hours by hand on the way (every step kept the app's hours)
        if (!boss || ex.otMin === c.ot) return;
        var steps = ["checkedMin", "ceoMin", "approvedMin"].filter(function (f) { return ex[f] !== undefined && ex[f] !== null; });
        if (steps.some(function (f) { return Number(ex[f]) !== Number(ex.otMin); })) return;
        otSwept[k] = sig;
        var f = { otMin: c.ot, workedMin: c.worked, shift: c.shift, dayType: c.type, recalc: { at: Date.now(), by: st.user.name || "", old: ex.otMin || 0, rule: "10 hours from the first clock-in" } };
        steps.forEach(function (x) { f[x] = c.ot; });
        S.decideOt(k, f, true).catch(function () { otSwept[k] = 0; });
        return;
      }
      if (ex ? ex.otMin === c.ot && ex.workedMin === c.worked && ex.shift === c.shift : c.ot <= 0) return;
      otSwept[k] = sig;
      S.saveOtDay({ ownerUid: u.uid, staffName: u.name || "", date: e0.date, workedMin: c.worked, scheduledMin: c.scheduled, otMin: c.ot, dayType: c.type, shift: c.shift, status: "pending" });
    });
  }

  function timeSites(m) {
    var keys = lastMonths(2);
    if (!m || keys.indexOf(m) < 0) m = keys[0];
    var c = tcfg(), list = st.allAtt.filter(function (e) { return monthOf(e.date) === m; });
    var by = {}, people = {};
    list.forEach(function (e) {
      var mins = ((e.outAt || Date.now()) - e.inAt) / 60000;
      by[e.warehouse] = (by[e.warehouse] || 0) + mins;
      (people[e.ownerUid] = people[e.ownerUid] || { name: e.staffName, w: {} }).w[e.warehouse] = (people[e.ownerUid].w[e.warehouse] || 0) + mins;
    });
    var h = monthChips("#/time/sites/", m, keys) + '<div class="kpis">' + c.warehouses.map(function (w) { return kpi(w.name, hm(by[w.id] || 0), "", "worked this month"); }).join("") + "</div>";
    var rows = Object.keys(people).map(function (k) { return people[k]; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    if (!rows.length) return h;
    return h + '<div class="section-title"><h2>Hours per person and warehouse</h2></div><div class="card flush table-wrap"><table><thead><tr><th>Staff</th>' +
      c.warehouses.map(function (w) { return '<th class="r">' + esc(w.name) + "</th>"; }).join("") + '<th class="r">Total</th></tr></thead><tbody>' +
      rows.map(function (p) {
        var tot = 0;
        return "<tr><td>" + esc(p.name) + "</td>" + c.warehouses.map(function (w) { tot += p.w[w.id] || 0; return '<td class="r">' + (p.w[w.id] ? hours(p.w[w.id]) : "—") + "</td>"; }).join("") + '<td class="r"><b>' + hours(tot) + "</b></td></tr>";
      }).join("") + "</tbody></table></div>";
  }

  /** Supervisor adds or corrects a time entry (never their own). */
  /** 8.9.169 (owner: "who forgot to clock in – I clock in for them and set the location, then we know this person is working there"):
   *  EZ Management opens a clock-in for someone who is at work now. The person clocks out as always (or the app / the office does). */
  function clockForSheet(uidPreset) {
    if (LOCAL || !canPeople()) return;
    var staff = staffList().filter(function (u) { return u.uid !== st.user.uid && !openEntry(st.allAtt, u.uid); });
    if (uidPreset && !staff.some(function (u) { return u.uid === uidPreset; })) { toast(userById(uidPreset).name + " is already clocked in."); return; }
    if (!staff.length) { toast("Everyone is already clocked in."); return; }
    var wh = "", hm2 = function (ms) { var d = new Date(ms); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); };
    sheet('<h2 style="margin:0 0 4px">👆 Clock in for a staff member</h2><p class="sub" style="margin:0 0 10px">For someone who is at work now but forgot to clock in.</p><div class="stack">' +
      '<div class="field"><label for="cf-staff">Staff (not clocked in now)</label><select id="cf-staff"><option value="">Choose…</option>' + staff.map(function (u) { return staffOpt(u, u.uid === uidPreset); }).join("") + "</select></div>" +
      '<div class="eyebrow">Where is this person working?</div><div class="wh-grid">' + tcfg().warehouses.map(function (w) {
        return '<button type="button" class="wh-btn" data-cf="' + esc(w.id) + '"><b>' + esc(w.name) + "</b><span>Warehouse</span></button>"; }).join("") +
      '<button type="button" class="wh-btn wh-other" data-cf="' + LIVE_WH + '"><b>LIVE</b><span>Outside · customer site</span></button></div>' +
      '<div class="field" id="cf-place-f" hidden><label for="cf-place">Which place?</label><input id="cf-place" maxlength="80" placeholder="e.g. Customer site, Shuwaikh"></div>' +
      '<div class="field"><label for="cf-in">Started work today at</label><div class="chips" id="cf-times" style="margin-bottom:6px"></div><input id="cf-in" type="time" value="' + hm2(Date.now()) + '"></div>' +
      '<div class="field"><label for="cf-note">Reason</label><div class="chips" style="margin-bottom:6px">' + ["Forgot to clock in", "Phone repaired / no phone", "No signal / app problem"].map(function (x) {
        return '<button type="button" class="chip" data-cfn="' + esc(x) + '">' + esc(x) + "</button>"; }).join("") + '</div><input id="cf-note" maxlength="120" value="Forgot to clock in"></div>' +
      '<div id="cf-info"></div><div id="cf-msg" class="banner bad" hidden></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="cf-go">Clock in</button></div></div>', function (el, close) {
      var q = function (x) { return el.querySelector(x); }, say = function (t) { q("#cf-msg").hidden = !t; q("#cf-msg").textContent = t || ""; };
      var at = function () { var t = q("#cf-in").value; return t ? new Date(today() + "T" + t + ":00").getTime() : 0; };
      function info() {
        var id = q("#cf-staff").value, u = id && userById(id), t = at(), h = "";
        if (u) {
          var off = window.EZLeave && EZLeave.offOn && EZLeave.offOn(id, today());
          if (off) h += '<div class="banner warn">⚠ ' + esc(u.name) + ": " + esc(EZLeave.offText(off)) + "</div>";
          var day = st.allAtt.filter(function (x) { return x.ownerUid === id && x.date === today(); }), cut = t ? autoCut(u, today(), day.concat([{ date: today(), inAt: t }])) : 0;
          if (cut && t >= cut) h += '<div class="banner warn">⏰ After ' + ampm(cut) + ": this time counts as overtime.</div>";
          else if (cut) h += '<div class="sub" style="margin:0;font-size:12.5px">Signed out by the app at ' + ampm(cut) + ".</div>";
        }
        q("#cf-info").innerHTML = h;
      }
      function times() {
        var id = q("#cf-staff").value, l = [["Now", hm2(Date.now())]], sh = id ? shiftOf(userById(id)).start : "";
        if (sh && new Date(today() + "T" + sh + ":00").getTime() < Date.now()) l.push(["Shift start " + sh, sh]);
        q("#cf-times").innerHTML = l.map(function (x) { return '<button type="button" class="chip" data-cft="' + esc(x[1]) + '">' + esc(x[0]) + "</button>"; }).join("");
        q("#cf-times").querySelectorAll("[data-cft]").forEach(function (b) { b.onclick = function () { q("#cf-in").value = b.getAttribute("data-cft"); info(); }; });
      }
      q("#cf-staff").addEventListener("change", function () { times(); info(); });
      ["change", "input"].forEach(function (x) { q("#cf-in").addEventListener(x, info); });
      el.querySelectorAll("[data-cfn]").forEach(function (b) { b.onclick = function () { q("#cf-note").value = b.getAttribute("data-cfn"); }; });
      el.querySelectorAll("[data-cf]").forEach(function (b) { b.onclick = function () {
        wh = b.getAttribute("data-cf");
        el.querySelectorAll("[data-cf]").forEach(function (x) { x.classList.toggle("sel", x === b); });
        q("#cf-place-f").hidden = wh !== LIVE_WH;
      }; });
      times(); info();
      q("#cf-go").onclick = function () {
        var btn = this, id = q("#cf-staff").value, u = id && userById(id), t = at(), place = q("#cf-place").value.trim(), note = q("#cf-note").value.trim();
        if (!u) return say("Choose the staff member.");
        if (!wh) return say("Choose where this person is working.");
        if (wh === LIVE_WH && !place) return say("Write which place.");
        if (!t) return say("Enter the time.");
        if (t > Date.now() + 60000) return say("The time can't be in the future.");
        if (openEntry(st.allAtt, id)) return say(u.name + " is already clocked in.");
        var last = st.allAtt.filter(function (x) { return x.ownerUid === id && x.outAt > t && x.inAt < Date.now(); }).sort(function (a, b) { return b.outAt - a.outAt; })[0];
        if (last) return say(u.name + " already has time until " + clock(last.outAt) + ". Choose a later time.");
        say(""); btn.disabled = true;
        S.saveAttendance({ ownerUid: id, staffName: u.name || "", date: today(), warehouse: wh, inAt: t, outAt: null, inLoc: wh === LIVE_WH ? { place: place } : null, outLoc: null, note: note }).then(function () {
          var where = wh === LIVE_WH ? place : whName(wh);
          close(); toast("✅ " + u.name + " is clocked in · " + where + " · " + clock(t));
          ping([id], { title: "👆 You are clocked in at " + where, body: "Since " + ampm(t) + ", by " + (st.user.name || "EZ Management") + ". Please clock out yourself when you finish.", href: "#/" });
        }).catch(function (x) { btn.disabled = false; say(x.message); });
      };
    });
  }

  function entrySheet(id, uidPreset) {
    if (!isOffice()) { toast("Only supervisors and above add or change attendance."); return; }
    var e = id ? st.allAtt.filter(function (x) { return x.id === id; })[0] : null;
    var staff = handStaff(false);
    if (e && !staff.some(function (u) { return u.uid === e.ownerUid; })) staff.push(userById(e.ownerUid));
    if (!staff.length) { toast("There is nobody else to add time for yet."); return; }
    var uid = e ? e.ownerUid : uidPreset || staff[0].uid, date = e ? e.date : today();
    var h = "<h2>" + (e ? "Edit time entry" : "Add time entry") + '</h2><div class="stack">' +
      (ownAll() ? '<div class="banner good" style="font-size:13px">👑 EZ Management – full options: any person, any day since the start. Tick “Final approve now” to set the overtime of the day, also on days already final approved.</div>' : "") +
      '<div class="field"><label for="en-staff">Staff</label><select id="en-staff"' + (e ? " disabled" : "") + ">" + staff.map(function (u) { return staffOpt(u, u.uid === uid); }).join("") + "</select></div>" +
      '<div class="grid2"><div class="field"><label for="en-date">Date</label><input id="en-date" type="date" value="' + date + '" max="' + today() + '"></div>' +
      '<div class="field"><label for="en-wh">Started at</label><select id="en-wh">' + tcfg().warehouses.map(function (w) {
        return '<option value="' + esc(w.id) + '"' + (e && e.warehouse === w.id ? " selected" : "") + ">" + esc(w.name) + "</option>";
      }).join("") + (e && e.warehouse === LIVE_WH ? '<option value="' + LIVE_WH + '" selected>LIVE (not a warehouse)</option>' : "") + "</select></div></div>" +
      '<div class="field"><label for="en-owh">Finished at</label><select id="en-owh"><option value="">Same warehouse</option>' + tcfg().warehouses.map(function (w) {
        return '<option value="' + esc(w.id) + '"' + (e && e.outWarehouse === w.id ? " selected" : "") + ">" + esc(w.name) + "</option>";
      }).join("") + '<option value="other"' + (e && e.outWarehouse === "other" ? " selected" : "") + ">LIVE (not a warehouse)</option></select></div>" +
      '<div class="grid2"><div class="field"><label for="en-in">Clock in</label><input id="en-in" type="time" value="' + (e ? clock(e.inAt) : shiftOf(userById(uid)).start) + '"></div>' +
      '<div class="field"><label for="en-out">Clock out</label><input id="en-out" type="time" value="' + (e && e.outAt ? clock(e.outAt) : e ? clock((function () { var c0 = autoCut(userById(e.ownerUid), e.date, st.allAtt.filter(function (x) { return x.ownerUid === e.ownerUid; })); return c0 && e.inAt < c0 ? Math.min(c0, Date.now()) : Date.now(); })()) : shiftOf(userById(uid)).end) + '"><span class="hint">Leave empty if still working.</span></div></div>' +
      '<div id="en-calc" class="te-prev"></div>' +
      '<div class="field"><label for="en-note">Reason / note</label><div class="chips" style="margin-bottom:6px">' + ["Forgot to clock in", "Forgot to clock out", "Phone repaired / no phone", "No signal / app problem"].map(function (x) {
        return '<button type="button" class="chip" data-enr="' + esc(x) + '">' + esc(x) + "</button>"; }).join("") + '</div><input id="en-note" value="' + esc(e && e.note || "") + '" placeholder="e.g. forgot to clock out"></div>' +
      '<div id="en-dirw">' + directBox("en-direct") + "</div>" +
      '<div class="btn-row">' + (e ? '<button class="btn bad" id="en-del">Delete</button>' : '<button class="btn" data-close>Cancel</button>') + '<button class="btn primary" id="en-save">Save</button></div></div>';
    sheet(h, function (el, close) {
      // 8.9.43: show at once how the day comes out – regular hours and overtime apart (Friday: all overtime)
      function prev() {
        var u = userById(el.querySelector("#en-staff").value), d = el.querySelector("#en-date").value, tin = el.querySelector("#en-in").value, tout = el.querySelector("#en-out").value, box = el.querySelector("#en-calc");
        if (!d || !tin || !tout) { box.innerHTML = ""; return; }
        var inAt = new Date(d + "T" + tin + ":00").getTime(), outAt = new Date(d + "T" + tout + ":00").getTime();
        if (outAt <= inAt) outAt += 86400000;
        var others = st.allAtt.filter(function (x) { return x.ownerUid === u.uid && x.date === d && (!e || x.id !== e.id); });
        var c = dayCalc(others.concat([{ date: d, inAt: inAt, outAt: outAt }]), u, d, true), ty = dayType(d);
        var dw = el.querySelector("#en-dirw"), exo = (st.allOtRaw || st.allOt).filter(function (o) { return o.id === u.uid + "_" + d; })[0];
        if (dw) dw.style.display = otDay(u, d) && c.ot > 0 && !(exo && exo.status === "approved" && !ownAll()) ? "" : "none";
        var cutE = autoCut(u, d, others.concat([{ date: d, inAt: inAt }]));
        box.innerHTML = (cutE && inAt < cutE && outAt > cutE ? '<div class="banner warn" style="font-size:13px;margin-bottom:6px">⏰ This time counts only until ' + ampm(cutE) + ". Overtime needs its own sign in" + (canPeople() ? " – add a second entry, or use “+ Add overtime”." : ".") + "</div>" : "") +
          (ty !== "normal" ? '<div class="te-prev-fri">' + esc(holidayName(d) || "Friday") + ": all hours are overtime</div>" : "") +
          '<div class="te-nums"><div class="te-n reg"><span>Regular</span><b>' + hm(c.regular) + '</b></div><div class="te-n ot' + (c.ot ? " on" : "") + '"><span>Overtime</span><b>' + (c.ot ? hm(c.ot) : "—") + "</b>" +
          ((isCEO() || isHR()) && fixedOt() && c.ot ? "<em>" + kd(otKD(c.ot)) + " KD</em>" : "") + "</div></div>" +
          (!otDay(u, d) ? '<div class="sub" style="margin:4px 0 0;font-size:12.5px">' + esc(u.name) + ": no overtime (" + (noOtRole(u) ? "manager / admin" : "Regular shift") + ")</div>" : others.length ? '<div class="sub" style="margin:4px 0 0;font-size:12.5px">Whole day, with the other ' + plural(others.length, "clock-in") + "</div>" : "");
      }
      ["#en-staff", "#en-date", "#en-in", "#en-out"].forEach(function (q) { var x = el.querySelector(q); x.addEventListener("change", prev); x.addEventListener("input", prev); });
      el.querySelectorAll("[data-enr]").forEach(function (b) { b.onclick = function () { el.querySelector("#en-note").value = b.getAttribute("data-enr"); }; });
      prev();
      var del = el.querySelector("#en-del");
      if (del) del.onclick = function () {
        S.deleteAttendance(e.id).then(function () {
          close(); toast("Entry deleted");
          syncOtDay(e.ownerUid, e.date, st.allAtt.filter(function (x) { return x.id !== e.id; }));
        }).catch(function (x) { toast(x.message); });
      };
      el.querySelector("#en-save").onclick = function () {
        var u = userById(el.querySelector("#en-staff").value), d = el.querySelector("#en-date").value, tin = el.querySelector("#en-in").value, tout = el.querySelector("#en-out").value;
        if (!d || !tin) { toast("Enter the date and the clock-in time."); return; }
        var inAt = new Date(d + "T" + tin + ":00").getTime(), outAt = tout ? new Date(d + "T" + tout + ":00").getTime() : null;
        if (outAt && outAt <= inAt) outAt += 86400000; // past midnight
        if (outAt && outAt - inAt > 20 * 3600000) { toast("That is more than 20 hours. Check the times."); return; }
        if (!handOt(u, d)) {
          // 8.9.168: supervisors may close an open sign-in, but nothing they type may give more overtime than the person's own sign-ins
          var oth = st.allAtt.filter(function (x) { return x.ownerUid === u.uid && x.date === d && (!e || x.id !== e.id); });
          var was = dayCalc(e && e.date === d ? oth.concat([Object.assign({}, e, { outAt: e.outAt || outAt || inAt + 7200000 })]) : oth, u, d, true).ot;
          // left open: counted as two hours, so an open evening entry is refused too
          if (dayCalc(oth.concat([{ date: d, inAt: inAt, outAt: outAt || inAt + 7200000 }]), u, d, true).ot > was) { toast("This would add overtime without a sign in. Only EZ Management can do that."); return; }
        }
        var entry = e ? JSON.parse(JSON.stringify(e)) : { ownerUid: u.uid, staffName: u.name, inLoc: null, outLoc: null };
        entry.id = e ? e.id : undefined;
        if (e && e.inServer) entry.inServer = e.inServer; // keep Google's original timestamps
        if (e && e.outServer) entry.outServer = e.outServer;
        entry.date = d;
        entry.warehouse = el.querySelector("#en-wh").value;
        var owh = el.querySelector("#en-owh").value;
        if (owh && owh !== entry.warehouse) entry.outWarehouse = owh; else delete entry.outWarehouse;
        entry.inAt = inAt;
        entry.outAt = outAt;
        entry.note = el.querySelector("#en-note").value.trim();
        if (!e) delete entry.id;
        this.disabled = true;
        var btn = this;
        var data = {};
        for (var k in entry) if (k !== "inServer" && k !== "outServer") data[k] = entry[k];
        if (e) data.id = e.id;
        var dirEl = el.querySelector("#en-direct"), dir = !!(dirEl && dirEl.checked && el.querySelector("#en-dirw").style.display !== "none" && outAt);
        S.saveAttendance(data).then(function (newId) {
          close();
          // the live list may already hold the new entry: count it once
          var all = st.allAtt.filter(function (x) { return x.id !== newId && x.id !== (e && e.id); }).concat([Object.assign({}, data, { id: newId })]);
          if (dir) {
            // 8.9.63: CEO / HR / EZ Management – the day's overtime is final approved at once (goes to payment)
            var c = dayCalc(all.filter(function (x) { return x.ownerUid === u.uid; }), u, d, true), note = entry.note || "Attendance added by hand";
            if (c.ot > 0) {
              var od = Object.assign({ ownerUid: u.uid, staffName: u.name || "", date: d, workedMin: c.worked, scheduledMin: c.scheduled || 0, otMin: c.ot, dayType: c.type, shift: c.shift,
                manual: true, manualBy: st.user.name || "", manualByUid: st.user.uid, manualAt: Date.now(), manualNote: note }, directFields(c.ot, note));
              (badRole(u) && canPeople() ? S.setUser(u.uid, { role: "driver" }) : Promise.resolve()).then(function () { return S.saveOtDay(od, true); }).then(function () {
                toast("✅ Time saved · overtime " + hm(c.ot) + (fixedOt() ? " · " + kd(otKD(c.ot)) + " KD" : "") + " final approved – goes to payment"); directPing(u, d, c.ot, note);
              }).catch(function (x) { otWhy(u, d, x); });
            } else toast("Time saved");
            if (e && e.date !== d) syncOtDay(u.uid, e.date, all);
            return;
          }
          toast("Time saved");
          syncOtDay(u.uid, d, all);
          if (e && e.date !== d) syncOtDay(u.uid, e.date, all);
        }).catch(function (x) { btn.disabled = false; toast(x.message); });
      };
    });
  }

  /** 8.9.43 one line per person per day: clock-ins, regular hours and overtime in their own columns. */
  function exportAttendanceCsv(m) {
    var showKD = (isCEO() || isHR()) && fixedOt();
    var rows = [["Date", "Day", "Staff", "Employee ID", "Clock-ins", "Worked", "Regular hours", "Regular (decimal)", "Overtime", "Overtime (decimal)", "OT status", "OT approved (decimal)"].concat(showKD ? ["OT KD (approved)"] : []).concat(["Added / edited by", "Note"])];
    teDays(m, st.office.timeStaff || "all").reverse().forEach(function (r) {
      var o = r.ot, ty = r.type;
      rows.push([r.date, ty === "normal" ? new Date(r.date + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long" }) : holidayName(r.date) || "Friday (all overtime)", r.name, r.u.employeeId || "",
        r.entries.map(function (e) { return whName(e.warehouse) + " " + clock(e.inAt) + "-" + (e.outAt ? clock(e.outAt) : "open"); }).join(" / "),
        hm(r.c.worked), hm(r.regMin), Math.round(r.regMin / 60 * 100) / 100, r.otMin ? hm(r.otMin) : "", Math.round(r.otMin / 60 * 100) / 100, o ? o.status + (o.manual ? " (added by hand)" : "") : r.can ? (r.c.ot ? "not sent yet" : "") : "no OT",
        Math.round(r.approved / 60 * 100) / 100].concat(showKD ? [otKD(r.approved)] : [])
        .concat([r.entries.map(function (e) { return e.source === "supervisor" ? "added by " + (e.editedBy || "office") : e.editedBy ? "edited by " + e.editedBy : ""; }).filter(Boolean).concat(o && o.manual ? ["OT by " + (o.manualBy || "")] : []).join(" / "),
          r.entries.map(function (e) { return e.note || ""; }).concat(o && o.manualNote ? [o.manualNote] : []).filter(Boolean).join(" / ")]));
    });
    saveFile(new Blob(["\ufeff" + rows.map(csvLine).join("\r\n")], { type: "text/csv" }), "Attendance and OT " + monthLabel(m) + ".csv");
  }

  // ---- Hours & OT report for HR (7.16: replaces payroll – HR makes the payroll themselves from these numbers) ----

  /** HR's report: EZ Management, the CEO, HR and admins. */
  function canHours() { return canSalary() || isAdmin(); }
  function attMin(e) { return e.outAt ? Math.max(0, (e.outAt - e.inAt) / 60000) : 0; }
  function hoursRows(m) {
    var c = tcfg().ot;
    return staffList().map(function (u) {
      var att = st.allAtt.filter(function (e) { return e.ownerUid === u.uid && monthOf(e.date) === m; });
      var days = {}, open = 0;
      att.forEach(function (e) { days[e.date] = 1; if (!e.outAt) open++; });
      var ots = st.allOt.filter(function (o) { return o.ownerUid === u.uid && monthOf(o.date) === m; });
      var mins = { normal: 0, rest: 0, holiday: 0 }, reg = 0, dd = {};
      att.forEach(function (e) { if (e.outAt) (dd[e.date] = dd[e.date] || []).push(e); });
      Object.keys(dd).forEach(function (d) { reg += dayCalc(dd[d], u, d, true).regular; });
      ots.filter(function (o) { return o.status === "approved"; }).forEach(function (o) { mins[o.dayType || "normal"] += o.approvedMin || 0; });
      var ot = mins.normal + mins.rest + mins.holiday;
      var pend = sum(ots.filter(function (o) { return OT_WAIT.indexOf(o.status) >= 0; }), function (o) { return otMinOf(o) || o.otMin || 0; });
      return { uid: u.uid, name: u.name, employeeId: u.employeeId || "", shift: shiftOf(u).name, days: Object.keys(days).length, workedMin: sum(att, attMin), regMin: reg, open: open,
        mins: mins, ot: ot, pending: pend, otKD: Number(c.calc) === 1 ? Math.round(ot / 60 * Number(c.hourKD) * 1000) / 1000 : null };
    });
  }
  function hoursKeys() { return lastMonths(3); }
  function viewHours(m) {
    if (!canHours()) return '<div class="card empty"><b>HR, CEO, EZ Management and admins</b>The Hours &amp; OT report is for the office.</div>';
    var keys = hoursKeys();
    if (!m || keys.indexOf(m) < 0) m = keys[0];
    var rows = hoursRows(m), c = tcfg().ot, fx = Number(c.calc) === 1;
    var T = function (f) { return sum(rows, f); };
    var otTot = T(function (r) { return r.ot; }), pend = T(function (r) { return r.pending; }), open = T(function (r) { return r.open; });
    var h = '<a class="link back-link" href="#/time">← Time</a><h1>Hours &amp; OT report</h1><p class="sub">For HR: days and hours worked and the overtime approved in ' + esc(monthLabel(m)) +
      ". Only finally approved overtime counts; the rest shows as waiting.</p>" + monthChips("#/hours/", m, keys) +
      '<div class="kpis">' + kpi("Staff", rows.length, "") + kpi("Regular hours", hours(T(function (r) { return r.regMin; })), "h", "worked " + hours(T(function (r) { return r.workedMin; })) + " h") +
      kpi("Overtime approved", hours(otTot), "h", fx ? kd(otTot / 60 * Number(c.hourKD)) + " KD at " + kd(c.hourKD) + " KD/h" : "", true) + kpi("OT waiting", hm(pend), "", "not approved yet", pend > 0) + "</div>";
    if (pend) h += '<div class="banner warn" style="margin-top:12px">' + hm(pend) + ' of overtime is still waiting for approval and isn\'t counted yet. <a href="#/time/ot">Approve overtime</a></div>';
    if (open) h += '<div class="banner warn" style="margin-top:8px">' + plural(open, "clock-in") + ' without a clock-out this month (not counted in the hours). <a href="#/time/entries/' + m + '">Check time entries</a></div>';
    h += '<div class="btn-row" style="margin:14px 0"><button class="btn primary" data-act="hrs-share" data-m="' + m + '">' + (canShare() ? ICON.whatsapp + "Share PDF" : ICON.share + "Share PDF") + "</button>" +
      '<button class="btn" data-act="hrs-pdf" data-m="' + m + '">' + ICON.pdf + 'PDF</button><button class="btn" data-act="hrs-xls" data-m="' + m + '">' + ICON.pdf + "Excel</button></div>" +
      '<p class="sub" style="font-size:12.5px;margin:-6px 0 10px">Tap a name to see every day: clock in / out, hours and overtime.</p>';
    h += '<div class="card flush table-wrap"><table><thead><tr><th>Staff</th><th>Emp. ID</th><th class="r">Days</th><th class="r">Regular h</th><th class="r">Worked h</th><th class="r">OT h</th><th class="r">Friday h</th><th class="r">Holiday h</th><th class="r">OT total</th>' +
      (fx ? '<th class="r">OT KD</th>' : "") + '<th class="r">Waiting</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td><a href="#/hours/' + m + "/" + esc(r.uid) + '"><b>' + esc(r.name) + "</b></a></td><td>" + esc(r.employeeId) + '</td><td class="r">' + r.days + '</td><td class="r"><b>' + hours(r.regMin) + '</b></td><td class="r">' + hours(r.workedMin) +
          '</td><td class="r">' + hours(r.mins.normal) + '</td><td class="r">' + hours(r.mins.rest) + '</td><td class="r">' + hours(r.mins.holiday) + '</td><td class="r"><b>' + hours(r.ot) + "</b></td>" +
          (fx ? '<td class="r">' + kd(r.otKD) + "</td>" : "") + '<td class="r">' + (r.pending ? '<span class="warnline">' + hm(r.pending) + "</span>" : "—") + "</td></tr>";
      }).join("") + '<tr class="tot"><td><b>Total</b></td><td></td><td class="r"><b>' + T(function (r) { return r.days; }) + '</b></td><td class="r"><b>' + hours(T(function (r) { return r.regMin; })) + '</b></td><td class="r"><b>' + hours(T(function (r) { return r.workedMin; })) +
      '</b></td><td class="r">' + hours(T(function (r) { return r.mins.normal; })) + '</td><td class="r">' + hours(T(function (r) { return r.mins.rest; })) + '</td><td class="r">' + hours(T(function (r) { return r.mins.holiday; })) +
      '</td><td class="r"><b>' + hours(otTot) + "</b></td>" + (fx ? '<td class="r"><b>' + kd(otTot / 60 * Number(c.hourKD)) + "</b></td>" : "") + '<td class="r">' + (pend ? hm(pend) : "—") + "</td></tr></tbody></table></div>";
    return h;
  }

  /** One person's month, day by day: every clock in / out with hours, and the overtime of that day. */
  function hoursDays(m, uid) {
    var att = st.allAtt.filter(function (e) { return e.ownerUid === uid && monthOf(e.date) === m; }).sort(function (a, b) { return a.inAt - b.inAt; });
    var ots = {};
    st.allOt.forEach(function (o) { if (o.ownerUid === uid && monthOf(o.date) === m) ots[o.date] = o; });
    var dates = {};
    att.forEach(function (e) { (dates[e.date] = dates[e.date] || []).push(e); });
    Object.keys(ots).forEach(function (d) { dates[d] = dates[d] || []; });
    return Object.keys(dates).sort().map(function (d) {
      var es = dates[d], o = ots[d];
      return { date: d, entries: es, worked: sum(es, attMin), reg: dayCalc(es.filter(function (e) { return e.outAt; }), userById(uid), d, true).regular, ot: o || null, type: o ? o.dayType || "normal" : dayType(d) };
    });
  }
  function viewHoursPerson(m, uid) {
    if (!canHours()) return '<div class="card empty"><b>HR, CEO, EZ Management and admins</b></div>';
    var u = userById(uid), r = hoursRows(m).filter(function (x) { return x.uid === uid; })[0], days = hoursDays(m, uid);
    if (!r) return '<div class="card empty"><b>Not found</b></div>';
    var h = '<a class="link back-link" href="#/hours/' + m + '">← Hours &amp; OT report</a><div class="spread" style="margin-top:6px"><h1>' + esc(r.name) + '</h1><span class="status info">' + esc(monthLabel(m)) + "</span></div>" +
      '<p class="sub">' + esc(u.employeeId || "No employee ID") + " · " + esc(u.department || "") + " · " + esc(shiftLabel(shiftOf(u))) + "</p>" +
      '<div class="btn-row" style="margin-bottom:14px"><button class="btn primary" data-act="hrs-share" data-m="' + m + '" data-uid="' + esc(uid) + '">' + ICON.share + "Share PDF</button>" +
      '<button class="btn" data-act="hrs-pdf" data-m="' + m + '" data-uid="' + esc(uid) + '">' + ICON.pdf + "PDF</button></div>" +
      '<div class="kpis">' + kpi("Days worked", r.days, "") + kpi("Regular hours", hours(r.regMin), "h", "worked " + hm(r.workedMin)) + kpi("Overtime approved", hours(r.ot), "h", r.otKD != null ? kd(r.otKD) + " KD" : "", true) +
      kpi("OT waiting", hm(r.pending), "", "", r.pending > 0) + "</div>";
    if (!days.length) return h + '<div class="card empty" style="margin-top:12px"><b>No attendance this month</b></div>';
    h += '<div class="section-title"><h2>Every day</h2></div><div class="card flush table-wrap"><table><thead><tr><th>Date</th><th>Warehouse</th><th>In</th><th>Out</th><th class="r">Worked</th><th class="r">Regular</th><th class="r">OT asked</th><th class="r">OT approved</th><th>Status</th></tr></thead><tbody>' +
      days.map(function (d) {
        var o = d.ot, wh = d.entries.map(function (e) { return whName(e.warehouse) + (e.outWarehouse && e.outWarehouse !== e.warehouse ? " → " + outName(e) : ""); }).join(", ");
        return "<tr><td>" + esc(fmtDate(d.date)) + (d.type && d.type !== "normal" ? '<br><span class="warnline">' + esc(holidayName(d.date) || DAY_LABEL[d.type]) + "</span>" : "") + "</td><td>" + esc(wh || "—") + "</td><td>" +
          d.entries.map(function (e) { return clock(e.inAt); }).join("<br>") + "</td><td>" + d.entries.map(function (e) { return e.outAt ? clock(e.outAt) : '<span class="warnline">open</span>'; }).join("<br>") +
          '</td><td class="r">' + hm(d.worked) + '</td><td class="r"><b>' + hm(d.reg) + '</b></td><td class="r">' + (o ? hm(o.otMin || 0) + (o.manual ? " ✍" : "") : "—") + '</td><td class="r">' + (o && o.status === "approved" ? "<b>" + hm(o.approvedMin || 0) + "</b>" : "—") + "</td><td>" + (o ? otChip(o) : "") + "</td></tr>";
      }).join("") + '<tr class="tot"><td><b>Total</b></td><td></td><td></td><td></td><td class="r"><b>' + hm(r.workedMin) + '</b></td><td class="r"><b>' + hm(r.regMin) + '</b></td><td></td><td class="r"><b>' + hm(r.ot) + "</b></td><td></td></tr></tbody></table></div>";
    return h;
  }

  function hoursFile(m, uid, share) {
    var rows = hoursRows(m).filter(function (r) { return !uid || r.uid === uid; });
    var att = st.allAtt.filter(function (e) { return monthOf(e.date) === m && (!uid || e.ownerUid === uid); }).sort(function (a, b) { return a.inAt - b.inAt; });
    var last = m + "-" + ("0" + new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate()).slice(-2);
    var name = "Hours and OT " + monthLabel(m) + (uid && rows[0] ? " " + rows[0].name.replace(/[^\w\- ]+/g, "").trim() : "") + ".pdf";
    try {
      var blob = P.buildAttendanceReport({
        title: "Hours & overtime - " + monthLabel(m) + (uid && rows[0] ? " - " + rows[0].name : ""), from: m + "-01", to: last, by: st.user.name,
        summary: rows.map(function (r) { return [r.name, r.employeeId, r.days, hm(r.workedMin), hm(r.ot), r.pending ? hm(r.pending) : "-"]; }),
        rows: att.map(function (e) { return [fmtDate(e.date), e.staffName || "", whName(e.warehouse) + (e.outWarehouse && e.outWarehouse !== e.warehouse ? " > " + outName(e) : ""), clock(e.inAt), e.outAt ? clock(e.outAt) : "open", e.outAt ? hm(attMin(e)) : "-"]; })
      }, C).output("blob");
      if (share) shareFile(blob, name, "Hours & OT " + monthLabel(m)); else saveFile(blob, name);
    } catch (x) { toast("Couldn't make the PDF: " + x.message); }
  }
  function hoursXls(m) {
    if (!window.EZBackup) { toast("Excel isn't available."); return; }
    var c = tcfg().ot, fx = Number(c.calc) === 1, rows = hoursRows(m);
    var sheets = [
      { name: "Summary", rows: [["Month", "Staff", "Employee ID", "Shift", "Days worked", "Hours worked", "Hours (decimal)", "Regular h", "OT normal h", "OT Friday h", "OT holiday h", "OT total h"].concat(fx ? ["OT KD"] : []).concat(["OT waiting h", "Open clock-ins"])]
        .concat(rows.map(function (r) {
          return [monthLabel(m), r.name, r.employeeId, r.shift, r.days, hm(r.workedMin), Math.round(r.workedMin / 60 * 100) / 100, Math.round(r.regMin / 60 * 100) / 100, Number(hours(r.mins.normal)), Number(hours(r.mins.rest)), Number(hours(r.mins.holiday)), Number(hours(r.ot))]
            .concat(fx ? [r.otKD] : []).concat([Number(hours(r.pending)), r.open]);
        })) },
      { name: "Attendance", rows: [["Date", "Staff", "Employee ID", "Clock-in warehouse", "Clock-out warehouse", "In", "Out", "Hours", "Hours (decimal)", "Source", "Edited by", "Note"]]
        .concat(st.allAtt.filter(function (e) { return monthOf(e.date) === m; }).sort(function (a, b) { return a.inAt - b.inAt; }).map(function (e) {
          return [e.date, e.staffName || "", (userById(e.ownerUid) || {}).employeeId || "", whName(e.warehouse), e.outWarehouse ? outName(e) : whName(e.warehouse), clock(e.inAt), e.outAt ? clock(e.outAt) : "",
            e.outAt ? hm(attMin(e)) : "", e.outAt ? Math.round(attMin(e) / 60 * 100) / 100 : "", e.source || "", e.editedBy || "", e.note || ""];
        })) },
      { name: "Overtime", rows: [["Date", "Staff", "Employee ID", "Day", "Worked", "OT asked h", "OT approved h", "Status", "Customer", "Details", "Checked by", "CEO", "Final approval"]]
        .concat(st.allOt.filter(function (o) { return monthOf(o.date) === m; }).sort(function (a, b) { return a.date.localeCompare(b.date); }).map(function (o) {
          var t = o.dayType || "normal";
          return [o.date, o.staffName || "", (userById(o.ownerUid) || {}).employeeId || "", t === "normal" ? "Normal" : holidayName(o.date) || DAY_LABEL[t], hm(o.workedMin || 0), Number(hours(o.otMin || 0)),
            o.status === "approved" ? Number(hours(o.approvedMin || 0)) : "", o.status, o.customer || "", o.details || "", o.checkedBy || "", o.ceoBy || "", o.decidedBy || ""];
        })) }
    ];
    saveFile(EZBackup.xlsx(sheets), "Hours and OT " + monthLabel(m) + ".xlsx");
  }

  // ---- company settings (admin) ----

  function viewSettings() {
    if (!isAdmin()) return '<div class="card empty"><b>Admin only</b></div>';
    var c = tcfg();
    var h = '<h1>Company settings</h1><p class="sub">Warehouses, shifts, overtime rules and public holidays.</p><form id="settings-form" class="stack">' +
      '<div class="card stack"><div class="eyebrow">Warehouses</div><p class="sub" style="margin:0;font-size:13px">Stand at the warehouse and tap <b>Use my location here</b>. If someone clocks in or out further away than the <b>allowed distance</b>, the supervisor sees a warning (it doesn\'t block them). Use a bigger distance for large sites.</p>' +
      c.warehouses.map(function (w, i) {
        return '<div class="set-row" data-wh="' + i + '"><label class="mini-field">Warehouse<input aria-label="Warehouse name" data-k="name" value="' + esc(w.name) + '"></label>' +
          '<label class="mini-field">Allowed distance (metres)<input aria-label="Allowed distance in metres" data-k="radius" type="number" min="50" step="50" value="' + esc(w.radius || 300) + '"></label>' +
          '<button type="button" class="btn small" data-act="wh-here" data-i="' + i + '">' + (w.lat ? "📍 Set again here" : "Use my location here") + "</button>" +
          (w.lat ? '<a class="btn small" href="' + esc(mapLink(w)) + '" target="_blank" rel="noopener">🗺️ Check on map</a>' : "") + "</div>";
      }).join("") + "</div>" +
      '<div class="card stack"><div class="eyebrow">Shifts</div>' + c.shifts.map(function (sh, i) {
        return '<div class="set-row" data-sh="' + i + '"><input aria-label="Shift name" data-k="name" value="' + esc(sh.name) + '"><input aria-label="Start" type="time" data-k="start" value="' + esc(sh.start) + '"><input aria-label="End" type="time" data-k="end" value="' + esc(sh.end) + '"' + (sh.noOt ? "" : " readonly title=\"Start + 10 hours\"") + '><label class="mini-field">Overtime from<input aria-label="Overtime from" type="time" value="' + esc(otFromOf(sh)) + '" readonly></label>' +
          '<label class="check" style="margin:0"><input type="checkbox" data-k="noOt"' + (sh.noOt ? " checked" : "") + "> No overtime (Regular)</label>" +
          (c.shifts.length > 1 && !REG_SHIFTS.some(function (r) { return r.id === sh.id; }) ? '<button type="button" class="btn small bad" data-act="sh-del" data-i="' + i + '">Remove</button>' : "") + "</div>";
      }).join("") + '<button type="button" class="btn small" data-act="sh-add">+ Add shift</button><p class="sub" style="margin:0;font-size:12.5px">Normal working time is <b>10 hours</b>: each shift ends and its overtime starts 10 hours after its start (start 08:00 → overtime from 18:00, start 06:00 → from 16:00). Change only the start; Regular (no overtime) shifts keep their own end. Choose each person\'s shift on the People page.</p></div>' +
      '<div class="card stack"><div class="eyebrow">Overtime pay</div><div class="grid3">' +
      '<div class="field"><label for="ot-calc">How overtime is worked out</label><select id="ot-calc" data-ot="calc"><option value="1"' + (Number(c.ot.calc) === 1 ? " selected" : "") + ">After the shift's overtime time, fixed KD per hour</option>" +
      '<option value="0"' + (Number(c.ot.calc) === 1 ? "" : " selected") + ">Hours beyond the normal day, salary × rate (Labour Law)</option></select></div>" +
      '<div class="field"><label for="ot-hourKD">Overtime KD per hour</label><input id="ot-hourKD" data-ot="hourKD" type="number" step="0.001" min="0" value="' + c.ot.hourKD + '" readonly><span class="hint">Fixed: 1.500 KD per hour.</span></div>' +
      '<div class="field"><label for="ot-roundTo">Round down to (minutes)</label><input id="ot-roundTo" data-ot="roundTo" type="number" step="5" min="1" value="' + c.ot.roundTo + '"></div></div>' +
      '<p class="sub" style="margin:0;font-size:12.5px">With the fixed rate: on normal days only the time after each shift\'s <b>Overtime from</b> time counts (see Shifts); on the weekly rest day and public holidays every hour counts. Rounded down, e.g. 1h 20m → 1h 00m with 30 minutes.</p></div>' +
      '<div class="card stack"><div class="eyebrow">Labour Law rule (used only when chosen above)</div><div class="grid3">' +
      [["standardHours", "Normal hours per day (OT after)"], ["daysPerMonth", "Days per month (wage)"], ["hoursPerDay", "Hours per day (wage)"], ["roundMin", "Count OT in blocks of (min)"], ["normal", "Normal day ×"], ["rest", "Rest day ×"], ["holiday", "Public holiday ×"]].map(function (f) {
        return '<div class="field"><label for="ot-' + f[0] + '">' + f[1] + '</label><input id="ot-' + f[0] + '" data-ot="' + f[0] + '" type="number" step="0.01" min="0" value="' + c.ot[f[0]] + '"></div>';
      }).join("") + '</div><div class="field"><label for="ot-restDay">Weekly rest day</label><select id="ot-restDay" data-ot="restDay">' +
      ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map(function (d, i) { return '<option value="' + i + '"' + (Number(c.ot.restDay) === i ? " selected" : "") + ">" + d + "</option>"; }).join("") + "</select></div>" +
      '<p class="sub" style="margin:0;font-size:12.5px">Overtime = hours worked in a day beyond the normal hours, wherever the person worked. On the rest day and public holidays every hour worked is overtime. Hourly wage = salary ÷ days per month ÷ hours per day.</p></div>' +
      '<div class="card stack"><div class="eyebrow">Public holidays</div>' + (c.holidays.length ? c.holidays.slice().sort(function (a, b) { return a.date.localeCompare(b.date); }).map(function (x) {
        return '<div class="spread"><span><b>' + esc(fmtDate(x.date)) + "</b> · " + esc(x.name) + '</span><button type="button" class="link" data-act="hol-del" data-d="' + esc(x.date) + '">Remove</button></div>';
      }).join("") : '<span class="sub" style="margin:0">None yet</span>') +
      '<div class="set-row"><input id="hol-date" type="date" aria-label="Holiday date"><input id="hol-name" placeholder="e.g. National Day" aria-label="Holiday name"><button type="button" class="btn small" data-act="hol-add">Add</button></div></div>' +
      '<div class="card stack"><div class="eyebrow">Google Maps</div><div class="field"><label for="maps-key">Google Maps key</label>' +
      '<input id="maps-key" data-notr autocomplete="off" spellcheck="false" placeholder="AIza…" value="' + esc(c.mapsKey || "") + '"></div>' +
      '<p class="sub" style="margin:0;font-size:12.5px">Paste the key from Google Cloud (Keys &amp; Credentials). With a key, the Live map uses Google Maps and shows place names. Without one, it uses the free map.</p></div>' +
      '<div class="sticky-actions"><a class="btn" href="#/users">Back</a><button class="btn primary" type="submit">Save settings</button></div></form>';
    return h;
  }

  /** Reads the settings form into a settings object (keeping warehouse locations). */
  function readSettings() {
    var c = JSON.parse(JSON.stringify(tcfg())), f = document.getElementById("settings-form");
    if (!f) return c;
    f.querySelectorAll("[data-wh]").forEach(function (row) {
      var w = c.warehouses[Number(row.getAttribute("data-wh"))];
      w.name = row.querySelector('[data-k="name"]').value.trim() || w.name;
      w.radius = Number(row.querySelector('[data-k="radius"]').value) || 300;
    });
    f.querySelectorAll("[data-sh]").forEach(function (row) {
      var sh = c.shifts[Number(row.getAttribute("data-sh"))];
      sh.name = row.querySelector('[data-k="name"]').value.trim() || sh.name;
      sh.start = row.querySelector('[data-k="start"]').value || sh.start;
      sh.end = row.querySelector('[data-k="end"]').value || sh.end;
      var no = row.querySelector('[data-k="noOt"]');
      if (no) { if (no.checked) sh.noOt = true; else delete sh.noOt; }
    });
    f.querySelectorAll("[data-ot]").forEach(function (i) { c.ot[i.getAttribute("data-ot")] = Number(i.value); });
    var mk = document.getElementById("maps-key");
    if (mk) c.mapsKey = mk.value.trim();
    return c;
  }
  function saveSettingsNow(c, msg) {
    st.settings = c;
    return S.saveSettings(c).then(function () { toast(msg || "Settings saved"); route(); }).catch(function (e) { toast(e.message); });
  }

  // ------------------------------------------------------------------ router

  // 8.9.149 (owner: "it's jumping – fix it permanently"): when the same page is drawn again (new data, timers, other people's changes)
  // and something above grows or shrinks, the screen used to stay at the same pixel and the content slid. Now the last heading at /
  // above the top of the screen is found again in the new page and the screen is moved so that heading sits exactly where it was.
  function heads() { return $main.querySelectorAll("h1,h2,h3,h4"); }
  function headKey(h) { return (h.textContent || "").replace(/[\d.,:%]+/g, "#").replace(/\s+/g, " ").trim().slice(0, 80); }
  function pageAnchor() {
    var hs = heads(), best = null, seen = {};
    for (var i = 0; i < hs.length; i++) {
      var k = headKey(hs[i]); if (!k) continue;
      seen[k] = (seen[k] || 0) + 1;
      var t = hs[i].getBoundingClientRect().top;
      if (t <= 140) best = { k: k, n: seen[k], top: t }; else break;
    }
    return best;
  }
  function holdAnchor(a) {
    var hs = heads(), seen = {};
    for (var i = 0; i < hs.length; i++) {
      var k = headKey(hs[i]); if (!k) continue;
      seen[k] = (seen[k] || 0) + 1;
      if (k === a.k && seen[k] === a.n) {
        var d = hs[i].getBoundingClientRect().top - a.top;
        if (Math.abs(d) > 2) { window.scrollBy(0, d); st.wantY = null; }
        return;
      }
    }
  }
  /** 8.9.206 (owner: "while I type the email everything gets deleted by itself"): forms that stay on a page which is drawn
   *  again when new data comes. What was typed and not saved yet is put back, with the cursor; [data-keep] = one box. */
  var KEEP = "#profile-form, #staffedit-form, #myemail-form, #mypw-form, [data-keep]";
  function keepTyped() {
    var a = document.activeElement, l = [];
    $main.querySelectorAll("input[id], textarea[id], select[id]").forEach(function (x) {
      if (!x.closest(KEEP) || /^(file|checkbox|radio|hidden|button|submit)$/.test(x.type)) return;
      var d = x.tagName === "SELECT" ? x.querySelector("option[selected]") || x.options[0] : null;
      var ch = x.tagName === "SELECT" ? !!d && d.value !== x.value : x.value !== x.defaultValue;
      if (!ch && x !== a) return;
      var o = { id: x.id, v: x.value, ch: ch, f: x === a };
      if (o.f) { try { o.s = x.selectionStart; o.e = x.selectionEnd; } catch (er) {} }
      l.push(o);
    });
    return l;
  }
  function putTyped(l) {
    l.forEach(function (o) {
      var x = document.getElementById(o.id);
      if (!x || !x.closest(KEEP)) return;
      if (o.ch) x.value = o.v;
      if (o.f) { x.focus({ preventScroll: true }); try { if (o.s != null) x.setSelectionRange(o.s, o.e); } catch (er) {} }
    });
  }
  function typing() { var a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !!a.closest(KEEP); }
  function route() {
    if (st.portal) { window.EZPortal.render(); return; } // 8.10 a customer is signed in: only the customer pages
    stampReady();
    try { stampSync(); } catch (x) {}
    renderTop();
    renderNav();
    if (!st.ready) {
      $main.innerHTML = '<div class="spinner" aria-label="Loading"></div>';
      return;
    }
    if (!st.user) {
      document.getElementById("demo").hidden = true;
      $main.innerHTML = LOCAL ? viewSetup() : viewLogin();
      return;
    }
    document.getElementById("demo").hidden = true;
    if (st.user.active === false) {
      $main.innerHTML = st.user.pending
        ? '<div class="login"><div class="box card stack" style="text-align:center"><img src="img/logo.png" alt="' + esc(CO) + '" style="width:150px;margin:0 auto">' +
          '<h1>Waiting for approval</h1><p class="sub" style="margin:0">Your account (' + esc(st.user.email || "") + ') was created. The admin needs to allow it before you can use the app. This page opens by itself once you are allowed.</p>' +
          '<button class="btn" data-act="signout">Sign out</button></div></div>'
        : '<div class="card empty"><b>Your account is turned off</b>Ask the admin to turn it back on.<div style="margin-top:14px"><button class="btn" data-act="signout">Sign out</button></div></div>';
      return;
    }
    if (!LOCAL && st.user.mustChangePw === true) {
      $main.innerHTML = '<div class="login"><div class="box card stack"><h1>Choose your own password</h1><p class="sub" style="margin:0">' + esc(st.user.pwSetBy || "The office") +
        ' gave you a temporary password. Please choose your own now. Only you will know it.</p><form id="newpw-form" class="stack" novalidate>' +
        field("pw1", "New password", "password", "", 'autocomplete="new-password" minlength="6" required') + field("pw2", "Type it again", "password", "", 'autocomplete="new-password" minlength="6" required') +
        '<div id="newpw-msg" class="banner bad" hidden></div><button class="btn primary block" type="submit">Save my password</button></form>' +
        '<button class="link" data-act="signout">Sign out</button></div></div>';
      return;
    }
    var parts = (location.hash || "#/home").slice(2).split("/");
    var page = parts[0] || "home", id = parts[1];
    var html;
    draftPad = null;
    if (!hasFuel(st.user) && (["bills", "add", "new", "make-claim", "my-claims", "my-reports"].indexOf(page) >= 0 ||
        (!isOffice() && ["claims", "claim", "reports", "edit"].indexOf(page) >= 0))) {
      page = isOffice() ? "mine" : "home";
    }
    switch (page) {
      case "claims": html = viewClaims(); break;
      case "claim": html = viewClaim(id, false); break;
      case "review": html = viewClaim(id, true); break;
      case "bills": html = viewBills(); break;
      case "add": html = viewBills(); break;
      case "mine": html = viewHomeLocal(); break;
      case "time": html = isOffice() ? viewTimeOffice(id, parts[2]) : viewMyTime(id); break;
      case "my-time": html = viewMyTime(id); break;
      case "payroll":
      case "hours": html = parts[2] ? viewHoursPerson(id, parts[2]) : viewHours(id); break;
      case "settings": html = viewSettings(); break;
      case "my-claims": html = viewClaims(); break;
      case "my-reports": html = viewReports(id); break;
      case "all-bills": html = viewAllBills(id); break;
      case "make-claim": html = viewMakeClaim(); break;
      case "reports": html = isOffice() ? viewOfficeReports(id, parts[2]) : viewReports(id); break;
      case "new":
        if (true) { html = viewBills(); page = "add"; break; }
        if (!st.draft) startDraft(null);
        html = viewForm();
        break;
      case "edit":
        if (!st.draft || st.draft.id !== id) {
          if (!startDraft(id)) { html = '<div class="card empty"><b>Claim not found</b></div>'; break; }
        }
        html = viewForm();
        break;
      case "office": html = viewOffice(); break;
      case "users": html = viewUsers(); break;
      case "profile": html = viewProfile(); break;
      case "team": html = viewTeam(); break;
      case "staff": html = parts[2] === "edit" ? viewStaffEdit(id) : viewStaff(id); break;
      case "more": html = viewMore(); break;
      default:
        var mp = null;
        mods().forEach(function (md) { if (!mp && md.pages && md.pages[page]) mp = md.pages[page]; });
        html = mp ? mp(parts) : viewHome();
    }
    if (mapState.map) closeMap();
    // 8.9.126 (owner: "I open or select a place and within 2 sec it moves to another place"): a new page opens at the top;
    // a redraw of the same page (new data, a choice) keeps the place the person was looking at – also when the page was
    // shorter for a moment (still loading) and the phone had to move up.
    var rh = location.hash || "#/home", ry = window.scrollY || 0, rsame = st.rtHash === rh;
    if (rsame && st.wantY != null && Math.abs(ry - st.clampY) < 3) ry = st.wantY;
    var anc = rsame && ry > 40 ? pageAnchor() : null; // 8.9.149: keep the heading the person is reading in the same place
    var kept = rsame ? keepTyped() : [];
    $main.innerHTML = html;
    if (kept.length) putTyped(kept);
    if (!rsame) { window.scrollTo(0, 0); st.wantY = null; }
    else {
      if (Math.abs((window.scrollY || 0) - ry) > 2) window.scrollTo(0, ry);
      var ny = window.scrollY || 0;
      if (Math.abs(ny - ry) > 2) { st.wantY = ry; st.clampY = ny; } else st.wantY = null;
    }
    st.rtHash = rh;
    mods().forEach(function (md) { if (md.afterRender) { try { md.afterRender(page); } catch (x) {} } });
    markWideTables();
    try { searchSelects($main); } catch (x) {}
    try { locLock(); } catch (x) {}
    if (anc) { try { holdAnchor(anc); } catch (x) {} }
    var ul = document.getElementById("upd-latest");
    if (ul) latestWeb().then(function (j) {
      var u = st.appUpd || {}, rel = document.getElementById("upd-release");
      ul.textContent = j.version;
      if (rel) rel.innerHTML = u.mode === "pin" && u.version === j.version ? '<div class="banner good" style="margin:0">✓ Everyone is on the newest version</div>' :
        '<button class="btn good block big" data-act="upd-allow">✅ Release ' + esc(j.version) + " to everyone</button>";
    }).catch(function () { ul.textContent = "couldn't check"; });
    if (document.getElementById("map")) openMap();
    var sig = document.getElementById("d-sig");
    if (sig) draftPad = signaturePad(sig, true);
    loadThumbs();
    if (page === "add") {
      history.replaceState(null, "", "#/bills");
      renderNav();
      billSheet(null);
    }
  }

  // ------------------------------------------------------------------ events

  document.addEventListener("click", function (e) {
    // whole rows that open a page (e.g. a person in Team contacts), but not their own buttons / links
    var row = e.target.closest("[data-href]");
    if (row && !e.target.closest("a, button, input, select, label")) { location.hash = row.getAttribute("data-href"); return; }
    var el = e.target.closest("[data-act]");
    if (!el) return;
    var a = el.getAttribute("data-act");
    switch (a) {
      case "demo-login": S.signInDemo(el.getAttribute("data-uid")); break;
      case "login-tab": st.loginTab = el.getAttribute("data-tab"); route(); break;
      case "forgot":
        var em = document.getElementById("f-email").value.trim();
        if (!em) { toast("Type your email first, then tap Forgot password."); break; }
        S.resetPassword(em).then(function () { toast("Password reset email sent to " + em); }).catch(function (x) { toast(x.message); });
        break;
      case "map-sel": selectOnMap(el.getAttribute("data-uid")); break;
      case "lang": setLang(el.getAttribute("data-v"), true); break;
      case "delete-me":
        sheet('<h2 style="margin:0 0 10px">Delete your account?</h2><p class="sub">The admin of ' + esc(CO) + " deletes your account and your personal details within 30 days. " +
          "Work records the company must keep by law (attendance, payroll, claims) are kept for the legal period.</p>" +
          '<div class="btn-row"><button class="btn" data-close>Keep my account</button><button class="btn bad" id="del-me-go">Ask to delete</button></div>', function (box, close) {
          box.querySelector("#del-me-go").addEventListener("click", function () {
            S.updateProfile({ deleteRequested: Date.now() }).then(function () { close(); toast("Request sent to the admin"); }).catch(function (x) { toast(x.message); });
          });
        });
        break;
      case "co-add": {
        var cands = st.users.filter(function (u) { return u.role === "admin" && u.active !== false && !u.pending && !isOwnerUid(u.uid); });
        sheet('<h2 style="margin:0 0 8px">👑 Add a second EZ Management account</h2><p class="sub">They get every EZ Management option: People access, roles, allow / turn off, ticks, staff details, app updates, CEO / HR steps, deleting accounts. ' +
          'They can\'t change your account or add / remove EZ Management accounts. Only <b>admins</b> can be EZ Management accounts – make the person Admin first.</p>' +
          (cands.length ? '<div class="field"><label>Admin</label><select id="co-pick">' + cands.map(function (u) { return '<option value="' + esc(u.uid) + '">' + esc(u.name || u.email) + "</option>"; }).join("") + "</select></div>" +
            '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="co-go">Make second EZ Management account</button></div>'
            : '<div class="banner warn">No other admin yet. On People, set the person\'s role to Admin, then come back.</div><div class="btn-row"><button class="btn" data-close>Close</button></div>'), function (box, close) {
          var go = box.querySelector("#co-go");
          if (go) go.addEventListener("click", function () {
            var uid = box.querySelector("#co-pick").value, u = st.users.filter(function (x) { return x.uid === uid; })[0];
            close(); coOwnerSet((st.owner.co || []).concat([uid]), "👑 " + ((u && u.name) || "They") + " is now a second EZ Management account");
          });
        });
        break;
      }
      case "co-del": {
        var cu = el.getAttribute("data-uid"), cn = (st.users.filter(function (x) { return x.uid === cu; })[0] || {}).name || "this person";
        sheet('<h2 style="margin:0 0 8px">Remove ' + esc(cn) + ' as EZ Management?</h2><p class="sub">They stay an admin but lose EZ Management options.</p><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn bad" id="co-x">Remove</button></div>', function (box, close) {
          box.querySelector("#co-x").addEventListener("click", function () {
            close(); coOwnerSet((st.owner.co || []).filter(function (x) { return x !== cu; }), cn + " is no longer an EZ Management account");
          });
        });
        break;
      }
      case "claim-owner":
        sheet('<h2 style="margin:0 0 8px">Make yourself EZ Management?</h2><p class="sub">Only you will be able to change roles, Allow / Turn on / Turn off, fuel allowance, live location, warehouse and sales access, shifts and leave days. This can only be undone in the Firebase console.</p>' +
          '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="own-go">Make me EZ Management</button></div>', function (box, close) {
          box.querySelector("#own-go").addEventListener("click", function () {
            S.claimOwner().then(function () { close(); toast("You are EZ Management now"); }).catch(function (x) { toast(x.message); });
          });
        });
        break;
      case "delete-cancel": S.updateProfile({ deleteRequested: 0 }).then(function () { toast("Request cancelled"); }); break;
      case "delete-user":
        var du = st.users.filter(function (x) { return x.uid === el.getAttribute("data-uid"); })[0];
        if (!du || !canDel(du)) break;
        sheet('<h2 style="margin:0 0 8px">🗑 Delete ' + esc(du.name || "this person") + "'s account?</h2>" +
          '<p class="sub">This removes for good:</p><ul class="sub" style="margin:0 0 8px;padding-left:20px"><li>the sign-in' + (du.email ? " <b>" + esc(du.email) + "</b>" : "") + " (the email can be used to sign up again)</li>" +
          "<li>profile, photo, phone, contact, salary, office notes, notifications</li></ul>" +
          '<p class="sub">Kept for the company: attendance, overtime, fuel bills and claims, warehouse notes, tasks and other work records (with their name on them).</p>' +
          '<p class="sub" style="margin-bottom:6px">Only want to stop them for now? Use <b>Turn off</b> instead.</p>' +
          '<label>Type DELETE to confirm<input id="del-word" autocomplete="off" autocapitalize="characters" placeholder="DELETE"></label>' +
          '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn bad" id="del-user-go" disabled>Delete for good</button></div><div id="del-more"></div>', function (box, close) {
          var go = box.querySelector("#del-user-go"), w = box.querySelector("#del-word");
          w.addEventListener("input", function () { go.disabled = w.value.trim().toUpperCase() !== "DELETE"; });
          go.addEventListener("click", function () {
            go.disabled = true; go.textContent = "Deleting…";
            S.deleteAccount(du.uid).then(function () {
              close(); toast(du.name + "'s account and email deleted");
              if (/^#\/staff\//.test(location.hash)) location.hash = "#/users";
            }).catch(function (x) {
              go.disabled = false; go.textContent = "Delete for good";
              var more = box.querySelector("#del-more");
              if (x.noServer) more.innerHTML = '<div class="banner warn stack" style="margin-top:10px"><div><b>The server is not updated yet.</b> To delete the email too, EZ Management runs once on the PC: <code>firebase deploy --only functions</code> (new server zip). Until then you can remove them from the app only – the email stays in Firebase (Authentication → Users → delete it there).</div>' +
                '<button class="btn small bad" id="del-app-only">Remove from the app only</button></div>';
              else more.innerHTML = '<div class="banner bad" style="margin-top:10px">' + esc(x.message) + "</div>";
              var ao = box.querySelector("#del-app-only");
              if (ao) ao.addEventListener("click", function () {
                S.deleteUser(du.uid).then(function () { close(); toast("Removed from the app – delete the email in Firebase → Authentication"); if (/^#\/staff\//.test(location.hash)) location.hash = "#/users"; }).catch(function (y) { toast(y.message); });
              });
            });
          });
        });
        break;
      case "signout": S.signOut(); location.hash = "#/home"; break;
      case "upd-now":
        toast("Checking for updates…");
        maybeUpdate(true);
        break;
      case "upd-allow":
        latestWeb().then(function (j) { return S.setAppUpdate({ mode: "pin", version: j.version }).then(function () { toast("Released " + j.version + " – phones update by themselves"); }); })
          .catch(function (x) { toast(x.message || "Couldn't read the newest version"); });
        break;
      case "upd-mode":
        S.setAppUpdate({ mode: el.getAttribute("data-v"), version: "" }).then(function () { toast(el.getAttribute("data-v") === "off" ? "Online updates paused" : "Phones always take the newest version"); }).catch(function (x) { toast(x.message); });
        break;
      case "push-on":
        Notification.requestPermission().then(function (p) { if (p === "granted") return registerPush(true); toast("Notifications not allowed"); }).then(function () { route(); });
        break;
      case "notif-on":
        if (canPopup()) Notification.requestPermission().then(function () { route(); });
        break;
      case "notif-test":
        try { window.EZAndroid.checkNotify(); toast("Checking for new notifications…"); } catch (e) {}
        break;
      case "reset-demo": S.resetDemo(); toast("Demo data reset"); break;
      case "theme": localStorage.setItem("ezfuel-theme", el.getAttribute("data-v")); applyTheme(); route(); break;
      case "filter-status": st.filter.status = el.getAttribute("data-v"); route(); break;
      case "office-tab": st.officeTab = el.getAttribute("data-v"); route(); break;
      case "csv": exportCsv(); break;
      case "pdf":
      case "share":
        var c = findClaim(el.getAttribute("data-id"));
        el.disabled = true;
        makePdf(c).then(function (blob) {
          el.disabled = false;
          return a === "pdf" ? saveFile(blob, pdfName(c)) : shareFile(blob, pdfName(c), c.claimNo);
        }).catch(function (x) { el.disabled = false; toast("Couldn't make the PDF: " + x.message); });
        break;
      case "do": doAction(el.getAttribute("data-id"), el.getAttribute("data-a")); break;
      case "mark-paid": if (LOCAL || canApprove()) markPaid(el.getAttribute("data-id")); break;
      case "claim-rcv": claimRcvSheet(el.getAttribute("data-id")); break;
      case "approve": if (canApprove()) approveSheet(el.getAttribute("data-id")); break;
      case "photo-big": case "photo-view": photoViewer(el.getAttribute("data-src") || el.getAttribute("src"), el.getAttribute("data-title") || el.getAttribute("alt") || ""); break;
      case "web-upd-now": if (st.webCheck) st.webCheck(true); break;
      case "pw-help": pwSheet(el.getAttribute("data-uid")); break;
      case "master": staffMaster(el.getAttribute("data-kind"), !!el.getAttribute("data-share")); break;
      case "signup-mgmt": {
        // keep what was typed, then switch between staff and management sign-up
        var keep = {};
        document.querySelectorAll("#auth-form input, #auth-form select").forEach(function (x) { if (x.name && x.type !== "file" && x.type !== "hidden") keep[x.name] = x.value; });
        st.signupMgmt = !st.signupMgmt;
        route();
        Object.keys(keep).forEach(function (k) { var x = document.querySelector('#auth-form [name="' + k + '"]'); if (x) x.value = keep[k]; });
        break;
      }
      case "allow-user":
        S.setUser(el.getAttribute("data-uid"), { active: true, pending: false, allowedAt: Date.now(), allowedBy: st.user.name })
          .then(function () { toast("Account allowed"); }).catch(function (x) { toast(x.message); });
        break;
      case "office-driver": st.office.driver = el.getAttribute("data-v"); route(); break;
      case "bills-csv": exportBillsCsv(); break;
      case "claims-csv": exportClaimsCsv(); break;
      case "upload-local": uploadLocal(el); break;
      case "skip-upload": S.skipUpload(); route(); break;
      case "add-bill": billSheet(null); break;
      case "fp-save": saveFuelPrices(el); break;
      case "loc-check":
        try { localStorage.setItem("ezstaff-loc-notice", "1"); } catch (x) {}
        st.webLiveDenied = false; st.webLocOff = false; WL.denied = false;
        if (!window.EZAndroid && WL.watch != null) { try { navigator.geolocation.clearWatch(WL.watch); } catch (x) {} WL.watch = null; }
        el.disabled = true;
        getLocation().then(function (l) {
          if (!window.EZAndroid) {
            if (l) { st.webPerm = st.webPerm === "prompt" ? "granted" : st.webPerm; }
            else if (locWhy === "denied") st.webLiveDenied = true; else if (locWhy === "off") st.webLocOff = true;
            webLive();
          }
          try { syncTracking(); } catch (x) {}
          locLock();
          if (!locLockState()) { toast("📍 Location is on – thank you"); refresh(); }
          else { el.disabled = false; toast(l ? "📍 Location found, but it is still off for the app – check the settings" : "📍 " + locHelp()); }
        });
        break;
      case "loc-settings": try { if (window.EZAndroid && window.EZAndroid.openLocationSettings) window.EZAndroid.openLocationSettings(el.getAttribute("data-why")); } catch (e) {} break;
      case "att-in": attIn(el.getAttribute("data-wh"), el); break;
      case "att-out": attOut(); break;
      case "att-switch": attSwitch(); break;
      case "clock-for": clockForSheet(el.getAttribute("data-uid")); break;
      case "entry-add": entrySheet(null, el.getAttribute("data-uid")); break;
      case "ot-add": otAddSheet(el.getAttribute("data-uid"), el.getAttribute("data-date")); break;
      case "entry-edit": entrySheet(el.getAttribute("data-id")); break;
      case "ot-check": otDecide(el.getAttribute("data-id"), "check"); break;
      case "ot-ceo": otDecide(el.getAttribute("data-id"), "ceo"); break;
      case "ot-ceo-change": otDecide(el.getAttribute("data-id"), "ceo-change"); break;
      case "ot-pay": otDecide(el.getAttribute("data-id"), "pay"); break;
      case "ot-pay-all": otPayAll(); break;
      case "ot-no": otDecide(el.getAttribute("data-id"), "no"); break;
      case "att-csv": exportAttendanceCsv(el.getAttribute("data-m")); break;
      case "ots-xls": otSheetXls(el.getAttribute("data-m"), el.getAttribute("data-share") === "1"); break;
      case "ots-f": st.office.otsAp = el.getAttribute("data-v"); route(); break;
      case "hrs-pdf":
      case "hrs-share": hoursFile(el.getAttribute("data-m"), el.getAttribute("data-uid") || "", a === "hrs-share"); break;
      case "hrs-xls": hoursXls(el.getAttribute("data-m")); break;
      case "wh-here":
        var wi = Number(el.getAttribute("data-i")), sc = readSettings();
        el.disabled = true;
        el.textContent = "Getting location…";
        getLocation().then(function (l0) {
          // 8.9.60: a rough (network) fix makes a wrong pin – wait for an accurate GPS reading first
          if (l0 && (l0.acc || 999) <= 60) return l0;
          el.textContent = "Waiting for GPS…";
          return new Promise(function (res) {
            navigator.geolocation.getCurrentPosition(function (p) { res({ lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6, acc: Math.round(p.coords.accuracy) }); },
              function () { res(l0); }, { enableHighAccuracy: true, timeout: 30000, maximumAge: 0 });
          }).then(function (l1) { return l1 && l0 && (l0.acc || 999) < (l1.acc || 999) ? l0 : l1 || l0; });
        }).then(function (loc) {
          if (!loc) { el.disabled = false; el.textContent = "Use my location here"; toast("Couldn't get the location. Allow location for this app and try again."); return; }
          if ((loc.acc || 0) > 150) { el.disabled = false; el.textContent = "Use my location here"; toast("GPS is too rough (±" + loc.acc + " m). Step outside the building and try again."); return; }
          sc.warehouses[wi].lat = loc.lat;
          sc.warehouses[wi].lng = loc.lng;
          saveSettingsNow(sc, sc.warehouses[wi].name + " location saved (±" + loc.acc + " m)");
        });
        break;
      case "sh-add": var sa = readSettings(); sa.shifts.push({ id: "s" + Date.now().toString(36), name: "New shift", start: "07:00", end: "16:00" }); st.settings = sa; route(); break;
      case "sh-del": var sd = readSettings(); sd.shifts.splice(Number(el.getAttribute("data-i")), 1); st.settings = sd; route(); break;
      case "hol-add":
        var hd = document.getElementById("hol-date").value, hn = document.getElementById("hol-name").value.trim();
        if (!hd || !hn) { toast("Enter the holiday date and name."); break; }
        var ha = readSettings(); ha.holidays = ha.holidays.filter(function (x) { return x.date !== hd; }).concat([{ date: hd, name: hn }]); st.settings = ha; route();
        break;
      case "hol-del": var hr = readSettings(), dd = el.getAttribute("data-d"); hr.holidays = hr.holidays.filter(function (x) { return x.date !== dd; }); st.settings = hr; route(); break;
      case "open-bill": billSheet(el.getAttribute("data-id")); break;
      case "create-claim": createClaim(); break;
      case "change-sig": signatureSheet(); break;
      case "stamp": stampSheet(); break;
      case "del-sig":
        sheet('<h2>Remove your signature?</h2><p class="sub">Your saved signature is deleted from your profile. Papers you already signed stay as they are. Next time you approve or create a claim, you sign again with your finger.</p>' +
          '<div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn danger" id="ds-ok">Remove signature</button></div>', function (el, close) {
          el.querySelector("#ds-ok").onclick = function () { this.disabled = true; S.updateProfile({ signature: "" }).then(function () { close(); toast("Signature removed"); route(); }, function (e) { toast(e.message || "Couldn't remove"); }); };
        });
        break;
      case "report-pdf":
      case "report-share":
        var rm = el.getAttribute("data-m"), ruid = el.getAttribute("data-driver") || "";
        var rwho = ruid ? (st.users.filter(function (u) { return u.uid === ruid; })[0] || {}).name || "" : st.user.name || "";
        var rname = "Fuel report " + monthLabel(rm) + " " + rwho.replace(/[^\w\- ]+/g, "").trim() + ".pdf";
        el.disabled = true;
        makeReportPdf(rm, ruid).then(function (blob) {
          el.disabled = false;
          return a === "report-pdf" ? saveFile(blob, rname) : shareFile(blob, rname, "Fuel report " + monthLabel(rm));
        }).catch(function (x) { el.disabled = false; toast("Couldn't make the PDF: " + x.message); });
        break;
      case "reopen":
        S.act(findClaim(el.getAttribute("data-id")), "reopen", {}).then(function () { toast("Marked as not paid"); });
        break;
      case "view-photo":
        var pid = el.getAttribute("data-photo");
        if (!pid) break;
        getPhoto(el.getAttribute("data-claim") || (st.draft && st.draft.id), pid).then(function (src) {
          if (!src) return;
          var v = document.createElement("div");
          v.className = "viewer";
          v.innerHTML = '<img alt="Receipt photo"><button>Close</button>';
          v.querySelector("img").src = src;
          v.onclick = function () { v.remove(); };
          document.body.appendChild(v);
        });
        break;
      case "delete-claim":
        var dc = findClaim(el.getAttribute("data-id"));
        sheet("<h2>Delete this claim?</h2><p class=\"sub\">" + esc(dc.claimNo) + " will be deleted. " + "Its bills go back to the bills list." + "</p><div class=\"btn-row\"><button class=\"btn\" data-close>Keep it</button><button class=\"btn bad\" id=\"del-go\">Delete</button></div>", function (s, close) {
          s.querySelector("#del-go").onclick = function () { S.deleteClaim(dc.id).then(function () { close(); toast("Claim deleted"); go("#/claims"); }); };
        });
        break;
      // form
      case "step":
        var to = Number(el.getAttribute("data-to"));
        if (st.step === 1) { readStep1(); if (to > 1 && !checkStep1()) break; }
        if (st.step === 3 && draftPad && !draftPad.isEmpty()) st.draft.driverSignature = draftPad.toDataURL();
        if (st.step === 3) st.draft.declaration = document.getElementById("decl").checked;
        if (to === 3 && !st.draft.receipts.length) { toast("Add at least one receipt first."); break; }
        st.step = to;
        route();
        window.scrollTo(0, 0);
        break;
      case "save-draft":
        if (st.step === 1) readStep1();
        persistDraft(false);
        break;
      case "add-receipt":
        if (st.draft.receipts.length >= C.maxReceipts) { toast("A claim can have up to " + C.maxReceipts + " receipts. Start a new claim for the rest."); break; }
        receiptSheet(-1);
        break;
      case "edit-receipt": receiptSheet(Number(el.getAttribute("data-i"))); break;
      case "sig-clear": if (draftPad) draftPad.clear(); break;
      case "resign": st.draft.driverSignature = ""; route(); break;
      case "submit-claim": submitDraft(); break;
      case "toggle-active":
        var uid = el.getAttribute("data-uid"), uu = st.users.filter(function (x) { return x.uid === uid; })[0];
        if (uu.active === false) {
          S.setUser(uid, { active: true, pending: false }).then(function () { toast(uu.name + " can use the app again"); }).catch(function (x) { toast(x.message); });
          break;
        }
        // turning off locks the person out at once, so ask first (it is easy to tap by mistake next to the ticks)
        sheet('<h2 style="margin:0 0 8px">Turn off ' + esc(uu.name) + "?</h2>" +
          '<p class="sub">They can\'t use the app until you turn them back on. Their records are kept.</p>' +
          '<div class="btn-row"><button class="btn" data-close>Keep on</button><button class="btn bad" id="off-go">Turn off</button></div>', function (box, close) {
          box.querySelector("#off-go").addEventListener("click", function () {
            S.setUser(uid, { active: false, pending: false, offBy: st.user.name, offAt: Date.now() }).then(function () { close(); toast("Account turned off"); }).catch(function (x) { toast(x.message); });
          });
        });
        break;
      case "all-on":
        var offs = st.users.filter(function (x) { return x.active === false && !x.pending; });
        Promise.all(offs.map(function (x) { return S.setUser(x.uid, { active: true, pending: false }); }))
          .then(function () { toast(plural(offs.length, "account") + " turned back on"); }).catch(function (x) { toast(x.message); });
        break;
    }
  });

  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.hasAttribute("data-signphoto") && t.files && t.files[0]) {
      var sf = t.files[0];
      Promise.all([compressImage(sf, 400, 75000, 0.85), compressImage(sf, 1600, 700000, 0.9)]).then(function (r) {
        var img = r[0];
        st.signupPhoto = img;
        st.signupPhotoFull = r[1];
        // redraw only the photo, so nothing typed on the form is lost
        var box = document.querySelector("#auth-form .sign-photo");
        if (box) box.outerHTML = signPhotoPicker();
        var msg = document.getElementById("auth-msg");
        if (msg) msg.hidden = true;
      }).catch(function (x) { toast(x.message); });
      return;
    }
    if (t.getAttribute("data-act-file") === "profile-photo" && t.files && t.files[0]) {
      // a small copy for lists (fast) and the full-quality photo for the staff file
      var pf = t.files[0];
      toast("Saving photo…");
      Promise.all([compressImage(pf, 400, 75000, 0.85), compressImage(pf, 1600, 700000, 0.9)])
        .then(function (r) { return S.updateProfile({ photo: r[0] }).then(function () { return S.savePhotoFull(r[1]); }); })
        .then(function () { toast("Photo saved"); route(); }).catch(function (x) { toast(x.message); });
      return;
    }
    if (t.hasAttribute("data-role")) {
      var rv = t.value, rf = rv === "ceo" ? { role: "admin", ceo: true, hr: false, tl: false } : rv === "hr" ? { role: "manager", hr: true, ceo: false, tl: false }
        // Team Leader: a staff member with the tl tick; also gets Warehouse IN/OUT and "Updates the schedule" (ticks EZ Management can still change)
        : rv === "tl" ? { role: "driver", tl: true, ceo: false, hr: false, monitor: false, wh: true, schedop: true } : rv === "driver" ? { role: rv, ceo: false, hr: false, tl: false, monitor: false } : { role: rv, ceo: false, hr: false, tl: false };
      S.setUser(t.getAttribute("data-role"), rf).then(function () { toast("Role changed to " + roleName(rv)); }).catch(function (x) { toast(x.message); });
    } else if (t.hasAttribute("data-mapdate")) {
      if (t.value) { mapState.sel = mapState.sel || null; location.hash = "#/time/map/" + t.value; }
    } else if (t.hasAttribute("data-flag")) {
      var fl = t.getAttribute("data-flag"), fo = {};
      fo[fl] = t.checked;
      var fuid = t.getAttribute("data-uid");
      S.setUser(fuid, fo).then(function () {
        if (fl === "monitor" || fl === "ceo") { var fu = userById(fuid); if (fu) { fu[fl] = t.checked; if (S.syncContact) S.syncContact(fu, isMgmt(fu)); } }
        if (fl === "clockOn") { var cu = userById(fuid); if (cu) cu.clockOn = t.checked; dropMgmt(); toast(t.checked ? "Clocks in / out now" : "Monitors only – no clock in"); return; }
        if (fl === "mvgo") { toast(t.checked ? "Move goods & warehouse reports on" : "Move goods & warehouse reports off"); return; }
        if (fl === "jobop") { toast(t.checked ? "Can open job orders" : "Can’t open job orders any more"); return; }
        if (fl === "gen") { toast(t.checked ? "Generator log on" : "Generator log off"); return; }
        if (fl === "schedop") { toast(t.checked ? "May update the schedule" : "Schedule: view only"); return; }
        if (fl === "sheet") { toast(t.checked ? "May change the schedule sheet link" : "Schedule sheet link: EZ Management only"); return; }
        toast(fl === "monitor" ? (t.checked ? "Management: monitors only – number hidden" : "Staff again: attendance and team list") : (fl === "ceo" ? "CEO approval " : "HR final approval ") + (t.checked ? "on" : "off"));
      }).catch(function (x) { toast(x.message); });
    } else if (t.hasAttribute("data-empid")) {
      S.setUser(t.getAttribute("data-empid"), { employeeId: t.value.trim() }).then(function () { toast("Employee ID saved"); }).catch(function (x) { toast(x.message); });
    } else if (t.hasAttribute("data-updtog")) {
      S.setUser(t.getAttribute("data-updtog"), { upd: t.checked }).then(function () { toast(t.checked ? "Gets the newest app version straight away" : "Follows the version you allow"); }).catch(function (x) { toast(x.message); });
    } else if (t.hasAttribute("data-salestog")) {
      S.setUser(t.getAttribute("data-salestog"), { sales: t.checked }).then(function () { toast(t.checked ? "Sales / inquiries on" : "Sales / inquiries off"); }).catch(function (x) { toast(x.message); });
    } else if (t.hasAttribute("data-whtog")) {
      S.setUser(t.getAttribute("data-whtog"), { wh: t.checked }).then(function () { toast(t.checked ? "Warehouse IN/OUT on" : "Warehouse IN/OUT off"); }).catch(function (x) { toast(x.message); });
    } else if (t.hasAttribute("data-track")) {
      S.setUser(t.getAttribute("data-track"), { track: t.checked }).then(function () { toast(t.checked ? "Live location on: shared while on duty (Android app)" : "Live location off"); }).catch(function (x) { toast(x.message); });
    } else if (t.hasAttribute("data-fuel")) {
      S.setUser(t.getAttribute("data-fuel"), { fuel: t.checked }).then(function () { toast(t.checked ? "Fuel allowance on" : "Fuel allowance off: attendance only"); }).catch(function (x) { toast(x.message); });
    } else if (t.hasAttribute("data-shift")) {
      S.setUser(t.getAttribute("data-shift"), { shiftId: t.value }).then(function () { toast("Shift changed"); }).catch(function (x) { toast(x.message); });
    } else if (t.id === "team-q") {
      st.teamQ = t.value;
      route();
    } else if (t.id === "time-staff") {
      st.office.timeStaff = t.value;
      route();
    } else if (t.hasAttribute("data-filter") && t.tagName === "SELECT") {
      st.filter[t.getAttribute("data-filter")] = t.value;
      route();
    }
  });

  var searchTimer;
  document.addEventListener("input", function (e) {
    var t = e.target;
    if (t.getAttribute("data-filter") === "q") {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        st.filter.q = t.value;
        route();
        var s = document.getElementById("of-q");
        if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
      }, 300);
    }
  });

  document.addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target;
    if (f.id === "settings-form") {
      saveSettingsNow(readSettings());
      return;
    }
    if (f.id === "setup-form") {
      var sv = {};
      new FormData(f).forEach(function (val, k) { sv[k] = String(val).trim(); });
      var miss = ["name", "employeeId", "department", "vehicle"].filter(function (k) { return !sv[k]; });
      f.querySelectorAll(".field").forEach(function (x) { x.classList.toggle("err", miss.indexOf(x.getAttribute("data-f")) >= 0); });
      if (miss.length) {
        var sm = document.getElementById("setup-msg");
        sm.hidden = false;
        sm.textContent = "Please fill in all four details.";
        return;
      }
      S.createProfile(sv);
      location.hash = "#/home";
      return;
    }
    if (f.id === "auth-form") {
      var v = {};
      new FormData(f).forEach(function (val, k) { v[k] = String(val).trim(); });
      var msg = document.getElementById("auth-msg");
      msg.hidden = true;
      var btn = f.querySelector("button[type=submit]");
      if (st.loginTab === "up") {
        // simple details only; Civil ID and other documents are added later (More → Documents)
        var mg = !LOCAL && !!st.signupMgmt; // management / CEO: photo and number later
        var bad = !LOCAL && !mg && !st.signupPhoto ? "Please add your profile photo (take one or choose one)." : !v.name ? "Please enter your full name."
          : !LOCAL && !mg && (v.phone || "").replace(/\D/g, "").replace(/^0+/, "").length < 7 ? "Please enter your mobile number (at least 8 digits)." : "";
        if (!bad && !LOCAL && !mg) { v.phone = joinPhone(v.phoneCc, v.phone); delete v.phoneCc; }
        if (bad) { msg.hidden = false; msg.textContent = bad; return; }
      }
      btn.disabled = true;
      (st.loginTab === "up" ? S.signUp(v, st.signupMgmt ? "" : st.signupPhoto, st.signupMgmt ? "" : st.signupPhotoFull) : S.signIn(v.email, v.password)).catch(function (x) {
        btn.disabled = false;
        msg.hidden = false;
        msg.textContent = x.message;
      });
    } else if (f.id === "newpw-form" || f.id === "mypw-form") {
      var p1 = f.querySelector('[name="pw1"]').value, p2 = f.querySelector('[name="pw2"]').value, m = f.querySelector(".banner");
      var show = function (t) { if (m) { m.hidden = false; m.textContent = t; } else toast(t); };
      if (p1.length < 6) { show("The password needs at least 6 characters."); return; }
      if (p1 !== p2) { show("The two passwords are not the same."); return; }
      var sbtn = f.querySelector("button[type=submit]"); sbtn.disabled = true;
      S.changePassword(p1).then(function () { return st.user.mustChangePw ? S.updateProfile({ mustChangePw: false }) : null; })
        .then(function () { toast("Password saved ✓"); f.reset(); if (f.id === "newpw-form") { location.hash = "#/home"; route(); } })
        .catch(function (x) { sbtn.disabled = false; show(x.message); });
    } else if (f.id === "myemail-form") {
      if (!canPeople()) return;
      var ne = f.querySelector('[name="email"]').value.trim().toLowerCase(), epw = f.querySelector('[name="pw"]').value, em = f.querySelector(".banner");
      var eshow = function (t, ok) { em.hidden = false; em.className = "banner " + (ok ? "good" : "bad"); em.textContent = t; };
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ne)) { eshow("That email address doesn't look right."); return; }
      if (ne === String(st.user.email || "").toLowerCase()) { eshow("That is already your sign-in email."); return; }
      if (!epw) { eshow("Please type your current password."); return; }
      var ebtn = f.querySelector("button[type=submit]"); ebtn.disabled = true;
      S.changeEmail(ne, epw).then(function () {
        f.reset(); ebtn.disabled = false;
        eshow("✓ Link sent to " + ne + ". Open that mailbox (check Spam too) and tap the link. Then sign in here with " + ne + " and the same password.", true);
      }).catch(function (x) { ebtn.disabled = false; eshow(x.message); });
    } else if (f.id === "staffedit-form") {
      var q = {}, suid = f.getAttribute("data-uid");
      new FormData(f).forEach(function (val, k) { q[k] = String(val).trim(); });
      if (!q.name || q.name.length < 3) { toast("Please add the full name."); return; }
      if (q.phone && q.phone.replace(/\D/g, "").replace(/^0+/, "").length < 7) { toast("Please check the mobile number."); return; }
      q.phone = joinPhone(q.phoneCc, q.phone); delete q.phoneCc;
      q.emergencyPhone = joinPhone(q.emergencyPhoneCc, q.emergencyPhone); delete q.emergencyPhoneCc;
      q.editedBy = st.user.name || ""; q.editedAt = Date.now();
      var ph = st.staffPh && st.staffPh.uid === suid ? st.staffPh : {};
      if (ph.thumb) q.photo = ph.thumb;
      var eb = f.querySelector("button[type=submit]");
      eb.disabled = true; eb.textContent = "Saving…";
      S.editStaff(suid, q, ph.full || "", isMgmt(userById(suid))).then(function () {
        st.staffPh = null;
        if (st.fullPhotos && ph.full) st.fullPhotos[suid] = ph.full;
        if (st.staffNotes && "staffNotes" in q) st.staffNotes[suid] = q.staffNotes;
        toast("Saved ✓"); location.hash = "#/staff/" + suid;
      }).catch(function (x) { eb.disabled = false; eb.textContent = "Save changes"; toast(x.message); });
    } else if (f.id === "profile-form") {
      var p = {};
      new FormData(f).forEach(function (val, k) { p[k] = String(val).trim(); });
      if (p.phone && p.phone.replace(/\D/g, "").replace(/^0+/, "").length < 7) { toast("Please check the mobile number."); return; }
      if (p.emergencyPhone && p.emergencyPhone.replace(/\D/g, "").replace(/^0+/, "").length < 7) { toast("Please check the emergency contact phone."); return; }
      if ("phoneCc" in p) { p.phone = joinPhone(p.phoneCc, p.phone); delete p.phoneCc; }
      if ("emergencyPhoneCc" in p) { p.emergencyPhone = joinPhone(p.emergencyPhoneCc, p.emergencyPhone); delete p.emergencyPhoneCc; }
      var sb = f.querySelector("button[type=submit]");
      if (sb) { sb.disabled = true; sb.textContent = "Saving…"; }
      S.updateProfile(p).then(function () {
        toast("Profile saved ✓");
        location.hash = "#/home"; // done: back to the home screen
      }).catch(function (x) { if (sb) { sb.disabled = false; sb.textContent = "Save profile"; } toast(x.message); });
    }
  });

  // 7.9 staff edit: new profile photo (small copy for lists + full quality for the staff file)
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!t.getAttribute || !t.getAttribute("data-se-photo") || !t.files || !t.files[0]) return;
    var fl = t.files[0], f = t.closest("form"), uid = f && f.getAttribute("data-uid");
    t.value = "";
    Promise.all([compressImage(fl, 400, 75000, 0.85), compressImage(fl, 1600, 700000, 0.9)]).then(function (r) {
      st.staffPh = { uid: uid, thumb: r[0], full: r[1] };
      var box = document.getElementById("se-photo");
      if (box) box.innerHTML = '<img class="se-photo" alt="" src="' + r[0] + '">';
    }).catch(function (x) { toast(x.message); });
  });

  window.addEventListener("hashchange", function () {
    // a picture opened large on the staff file closes when you go to another page
    document.querySelectorAll(".scrim.photo-view").forEach(function (x) { x.remove(); });
    var page = (location.hash || "").slice(2).split("/")[0];
    if (page !== "new" && page !== "edit") st.draft = null;
    if (page !== "claim") st.justFinished = null;
    route();
  });

  // ------------------------------------------------------------------ start


  /* ---------- pop-up notifications ---------- */

  /** Tells people (uids, or groups "_all", "_staff", "_office", "_managers", "_admin") about something. */
  function ping(to, item) {
    if (LOCAL || !S.ping) return Promise.resolve();
    return S.ping(to, item);
  }
  function canPopup() { return !window.EZAndroid && "Notification" in window; }
  function isIOS() { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
  function standalone() { return window.matchMedia && matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; }
  /** Instant notifications (web push): only with a VAPID key, outside the Android app, in a browser that supports it. */
  function canPush() { return !LOCAL && !window.EZAndroid && !!C.vapidKey && !!window.firebase && !!firebase.messaging && "serviceWorker" in navigator && "PushManager" in window; }
  /** Gets this browser's push token and saves it (after the person allowed notifications). */
  function registerPush(show) {
    if (!canPush() || Notification.permission !== "granted") return Promise.resolve(false);
    return navigator.serviceWorker.register("sw.js").then(function (reg) {
      return firebase.messaging().getToken({ vapidKey: C.vapidKey, serviceWorkerRegistration: reg });
    }).then(function (tok) {
      if (!tok) throw new Error("no token");
      st.pushOn = true;
      return S.savePushToken(tok).then(function () { if (show) toast("Instant notifications are on for this device"); return true; });
    }).catch(function (e) { if (show) toast("Couldn't turn on instant notifications: " + (e && e.message || e)); return false; });
  }

  /** Urgent notification while the app is open: a sheet that stays until it is closed, with a button to the page. */
  function urgentPing(it) {
    try { if (navigator.vibrate) navigator.vibrate([300, 150, 300]); } catch (e) {}
    // several at once (e.g. the CEO approving a list): one pop-up, the newest, with how many more came
    var open = st.urg && document.body.contains(st.urg.el);
    var n = open ? st.urg.n + 1 : 1;
    if (open) st.urg.close();
    var more = n > 1 ? '<p class="sub">+ ' + (n - 1) + " more like this</p>" : "";
    sheet('<h2>🔔 ' + esc(it.title) + '</h2><p>' + esc(it.body || "") + "</p>" + more + '<div class="btn-row"><button class="btn" data-close>Later</button><button class="btn primary" id="urg-go">Open</button></div>', function (el, close) {
      st.urg = { el: el, close: close, n: n };
      el.querySelector("#urg-go").onclick = function () { close(); location.hash = it.href || "#/notif"; };
    });
  }

  /** Starts the background check on Android and the in-app pop-ups everywhere. */
  function syncNotify() {
    if (st.unPing) { try { st.unPing(); } catch (e) {} st.unPing = null; }
    if (st.user && st.user.active !== false && canPush() && Notification.permission === "granted") registerPush(false);
    if (LOCAL || !st.user || !S.watchPings) return;
    st.unPing = S.watchPings(function (it) {
      if (it.prio === "high") urgentPing(it); else toast("🔔 " + it.title);
      if (canPopup() && Notification.permission === "granted" && document.hidden) {
        try {
          var n = new Notification(it.title, { body: it.body || "", icon: "img/icon-192.png", tag: it.at + "_" + it.byUid, requireInteraction: it.prio === "high" });
          n.onclick = function () { window.focus(); if (it.href) location.hash = it.href; n.close(); };
        } catch (e) {}
      }
      if (window.EZBell) refresh();
    });
    if (window.EZAndroid && window.EZAndroid.startNotify) {
      try {
        var info = S.notifyInfo && S.notifyInfo();
        if (info) window.EZAndroid.startNotify(JSON.stringify(info));
      } catch (e) {}
    }
  }

  /* ---------- LIVE on iPhone / PC: share the location while the app is open (no background tracking there) ---------- */
  var WL = { watch: null, last: null, lastAt: 0, best: null, sending: false };
  function webLive() {
    var open = st.user && st.user.active !== false && st.attLoaded && !LOCAL ? openEntry(st.att, st.user.uid) : null;
    var on = !!(open && hasTrack(st.user) && navigator.geolocation && S.sendLive), isLive = !!(open && open.warehouse === LIVE_WH);
    WL.every = isLive ? 30000 : 120000;
    if (!on) {
      WL.denied = false; st.webLiveDenied = false;
      if (WL.watch != null) { try { navigator.geolocation.clearWatch(WL.watch); } catch (e) {} }
      WL.watch = null; WL.best = null; st.webLiveMsg = "";
      return;
    }
    if (WL.watch != null) return;
    WL.watch = navigator.geolocation.watchPosition(function (p) {
      var l = { lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6, acc: Math.round(p.coords.accuracy), t: Date.now() };
      if (!WL.best || l.t - WL.best.t > 60000 || l.acc <= WL.best.acc) WL.best = l;
      if (st.webLiveMsg || st.webLiveDenied) { st.webLiveMsg = ""; st.webLiveDenied = false; WL.denied = false; WL.lastAt = 0; refresh(); }
      var n = Date.now(), moved = !WL.last || distM(WL.best, WL.last) >= 20;
      if (WL.sending || n - WL.lastAt < (WL.every || 30000) || (!moved && n - WL.lastAt < 5 * 60000)) return;
      var fix = WL.best;
      WL.sending = true;
      S.sendLive(fix, today()).then(function () { WL.last = fix; WL.lastAt = n; }, function () {}).then(function () { WL.sending = false; });
    }, function (e) {
      var m = e && e.code === 1 ? "Location is blocked on this phone, so the office can't see you. Allow location for this app in Settings." : "";
      if (e && e.code === 1 && !WL.denied) { WL.denied = true; st.webLiveDenied = true; if (S.setLocOff) S.setLocOff(true, "no-permission", "web").catch(function () {}); refresh(); }
      if (m !== (st.webLiveMsg || "")) { st.webLiveMsg = m; refresh(); }
    }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 60000 });
  }

  /* ---------- live location (Android) ---------- */

  /** Starts sharing location at clock in and stops at clock out (or sign out, or when the admin switches it off). */
  function syncTracking() {
    if (!canTrackHere()) return webLive();
    var open = st.user && st.attLoaded ? openEntry(st.att, st.user.uid) : null, live = !!(open && open.warehouse === LIVE_WH);
    var on = !!(st.user && st.user.active !== false && (hasTrack(st.user) || live) && open);
    if (on && window.EZAndroid.locState) {
      // 8.5: the service watches location while it runs; if it can't start (no permission) tell the office from here
      try { var ls = String(window.EZAndroid.locState()); if (ls === "no-permission" && st.locSeen !== ls && S.setLocOff) S.setLocOff(true, ls, "android").catch(function () {}); st.locSeen = ls; } catch (e) {}
    }
    var key = on ? "on:" + st.user.uid + (live ? ":live" : "") : (st.user && !st.attLoaded && hasTrack(st.user) ? st.trackKey : "off");
    if (key === st.trackKey) return;
    st.trackKey = key;
    try {
      if (on) {
        var info = S.trackingInfo && S.trackingInfo();
        if (!info) { st.trackKey = ""; return; }
        if (live) info.intervalSec = 30; // LIVE: GPS about every 30–60 s while moving (older apps: every 60 s)
        var r = window.EZAndroid.startTracking(JSON.stringify(info));
        st.trackMsg = r === "ok" ? "" : r === "no-permission"
          ? "Location is blocked, so the office can't see where you are. Allow it in Settings → Apps → " + APP + " → Permissions → Location."
          : "Live location couldn't start (" + r + ").";
        if (r !== "ok") st.trackKey = "";
      } else {
        st.trackMsg = "";
        window.EZAndroid.stopTracking();
      }
    } catch (e) {}
  }

  var mapState = { map: null, layers: null, sel: null, date: null, route: null, unRoute: null, fitted: false };

  function viewMap(date) {
    date = date || today();
    mapState.date = date;
    var hint = !tcfg().mapsKey && isAdmin() ? '<p class="sub" style="font-size:13px;margin:0 0 10px">Want Google Maps? Add your Google Maps key in <a href="#/settings">Company settings</a>.</p>' : "";
    return hint + '<div class="card flush map-wrap"><div id="map" class="map" data-notr></div></div>' +
      '<div class="spread" style="margin:14px 0 8px"><h2 style="margin:0">People on the map</h2>' +
      '<input type="date" class="mini-date" data-mapdate="1" aria-label="Route date" value="' + esc(date) + '" max="' + esc(today()) + '"></div>' +
      '<div class="card flush list" id="map-list"></div>' +
      '<p class="sub" style="font-size:13px">Live location is shared from the ' + esc(APP) + ' Android app while people are clocked in, if you ticked ' +
      '<b>Live location on duty</b> for them on the People page. Tap a person to see their route for the day.</p>';
  }

  function loadLeaflet() {
    if (window.L) return Promise.resolve();
    if (loadLeaflet.p) return loadLeaflet.p;
    loadLeaflet.p = new Promise(function (res, rej) {
      var css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = "vendor/leaflet/leaflet.css";
      document.head.appendChild(css);
      var js = document.createElement("script");
      js.src = "vendor/leaflet/leaflet.js";
      js.onload = function () { res(); };
      js.onerror = function () { loadLeaflet.p = null; rej(new Error("The map couldn't load. Check the connection.")); };
      document.head.appendChild(js);
    });
    return loadLeaflet.p;
  }

  function openMap() {
    var key = tcfg().mapsKey;
    if (key && !mapState.gmFailed) openGoogle(key); else openLeaflet();
  }

  /** Google Maps (when the admin saved a key in Company settings). Falls back to the free map if Google refuses the key. */
  function loadGoogle(key) {
    if (window.google && google.maps && google.maps.Map) return Promise.resolve();
    if (loadGoogle.p) return loadGoogle.p;
    loadGoogle.p = new Promise(function (res, rej) {
      window.__ezGmReady = function () { res(); };
      window.gm_authFailure = function () {
        mapState.gmFailed = true;
        toast("Google refused the Maps key. Check it in Company settings. Showing the free map.", 8000);
        if (mapState.engine === "google" && document.getElementById("map")) { closeMap(); route(); }
      };
      var sc = document.createElement("script");
      sc.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(key) + "&language=" + (curLang() === "ar" ? "ar" : "en") +
        "&region=KW&loading=async&callback=__ezGmReady";
      sc.async = true;
      sc.onerror = function () { loadGoogle.p = null; rej(new Error("Google Maps couldn't load. Check the connection.")); };
      document.head.appendChild(sc);
    });
    return loadGoogle.p;
  }

  function openGoogle(key) {
    var el = document.getElementById("map");
    mapState.map = "loading";
    loadGoogle(key).then(function () {
      if (mapState.gmFailed) return;
      if (!document.getElementById("map") || document.getElementById("map") !== el) return;
      var m = new google.maps.Map(el, {
        center: { lat: 29.2, lng: 48.0 }, zoom: 10, streetViewControl: false, fullscreenControl: true, clickableIcons: false,
        mapTypeControl: true, mapTypeControlOptions: { mapTypeIds: ["roadmap", "hybrid"] }
      });
      mapState.map = m;
      mapState.engine = "google";
      mapState.gobjs = [];
      mapState.fitted = false;
      if (mapState.sel) watchSelRoute();
      drawMap();
    }).catch(function () {
      mapState.gmFailed = true;
      mapState.map = null;
      openLeaflet();
    });
  }

  function openLeaflet() {
    var el = document.getElementById("map");
    mapState.map = "loading";
    mapState.engine = "leaflet";
    loadLeaflet().then(function () {
      if (!document.getElementById("map") || document.getElementById("map") !== el) return;
      var m = L.map(el, { zoomControl: true, attributionControl: true });
      var osm = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
      // street names: English map (Esri) for English, local Arabic map (OpenStreetMap) for Arabic
      var english = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {
        maxZoom: 19, attribution: "Map &copy; Esri, HERE, Garmin, " + osm
      });
      var arabic = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: osm });
      var sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
        maxZoom: 19, attribution: "Imagery &copy; Esri"
      });
      var saved = "";
      try { saved = localStorage.getItem("ezstaff-maplayer") || ""; } catch (e) {}
      var layers = { "Map (English)": english, "Map (العربية)": arabic, "Satellite": sat };
      var first = layers[saved] || (curLang() === "ar" ? arabic : english);
      first.addTo(m);
      L.control.layers(layers, null, { position: "topright" }).addTo(m);
      m.on("baselayerchange", function (e) { try { localStorage.setItem("ezstaff-maplayer", e.name); } catch (x) {} });
      m.setView([29.2, 48.0], 10); // Kuwait
      mapState.map = m;
      mapState.layers = L.layerGroup().addTo(m);
      mapState.fitted = false;
      if (mapState.sel) watchSelRoute();
      drawMap();
    }).catch(function (e) {
      mapState.map = null;
      el.innerHTML = '<div class="empty" style="padding:30px">' + esc(e.message) + "</div>";
    });
  }

  function closeMap() {
    if (mapState.unRoute) { mapState.unRoute(); mapState.unRoute = null; }
    if (mapState.map && mapState.map.remove) { try { mapState.map.remove(); } catch (e) {} }
    (mapState.gobjs || []).forEach(function (o) { o.setMap(null); });
    mapState.gobjs = [];
    mapState.map = null;
    mapState.layers = null;
  }

  function watchSelRoute() {
    if (mapState.unRoute) mapState.unRoute();
    mapState.route = null;
    mapState.unRoute = mapState.sel ? S.watchRoute(mapState.sel, mapState.date || today(), function (r) {
      mapState.route = r;
      mapState.fitRoute = true;
      drawMap();
    }) : null;
  }

  function ago(t) {
    var min = Math.round((Date.now() - t) / 60000);
    return min < 1 ? "just now" : min < 60 ? min + " min ago" : hm(min) + " ago";
  }

  function mapPeople() {
    var date = mapState.date || today(), isToday = date === today();
    var byUid = {};
    st.users.forEach(function (u) { if (hasTrack(u) && !u.pending) byUid[u.uid] = { uid: u.uid, name: u.name || u.email, live: null, open: null }; });
    st.live.forEach(function (l) {
      if (!byUid[l.ownerUid]) byUid[l.ownerUid] = { uid: l.ownerUid, name: l.name || "", live: null, open: null };
      byUid[l.ownerUid].live = l;
    });
    st.allAtt.forEach(function (e) {
      if (!e.outAt && e.warehouse === LIVE_WH && !byUid[e.ownerUid]) byUid[e.ownerUid] = { uid: e.ownerUid, name: e.staffName || "", live: null, open: null };
    });
    Object.keys(byUid).forEach(function (k) { byUid[k].open = openEntry(st.allAtt, k); });
    return Object.keys(byUid).map(function (k) {
      var p = byUid[k], l = p.live;
      p.fresh = isToday && l && l.date === date && p.open && Date.now() - l.t < 15 * 60000;
      p.locOff = isToday && p.open && l && l.locOff === true;
      var vt = isToday && window.EZTrips ? EZTrips.outBy(p.uid) : null; // 8.9.64: driving a company vehicle (scanned out)
      p.status = (vt ? "🚚 " + vt.plate + " · " : "") + (!isToday ? "" : p.locOff ? "⚠ Location OFF" + (l.offAt ? " since " + clock(l.offAt) : "") + (l.offReason === "no-permission" ? " (app access removed)" : "") : p.open ? (p.open.warehouse === LIVE_WH ? "● LIVE" + (p.open.inLoc && p.open.inLoc.place ? " (" + p.open.inLoc.place + ")" : "") + " · " : "") + (l && l.date === date ? (p.fresh ? "On duty · " + ago(l.t) : "No signal · last " + ago(l.t)) : "On duty · no location yet") : "Off duty");
      return p;
    }).sort(function (a, b) { return (b.open ? 1 : 0) - (a.open ? 1 : 0) || a.name.localeCompare(b.name); });
  }

  /**
   * 8.5: clocked-in people the office can't see: location switched off / blocked (locOff), or an Android phone that sent nothing for
   * 20+ minutes (phone off, no signal, app killed). iPhone / PC only share while the app is open, so their silence is not counted.
   */
  function locIssues() {
    if (!canSeeStaff()) return [];
    var live = {}, out = [], now = Date.now(), td = today();
    (st.live || []).forEach(function (l) { live[l.ownerUid] = l; });
    var seen = {};
    st.allAtt.forEach(function (e) {
      if (e.outAt || seen[e.ownerUid] || !(Date.now() - e.inAt < 16 * 3600000)) return;
      seen[e.ownerUid] = true;
      var u = userById(e.ownerUid);
      if (u && !hasTrack(u)) return;
      var l = live[e.ownerUid], name = (u && u.name) || e.staffName || "";
      if (l && l.locOff === true) out.push({ uid: e.ownerUid, name: name, why: "off", at: l.offAt });
      else if (l && l.dev !== "web" && l.date === td && now - (l.t || 0) > 20 * 60000 && now - e.inAt > 20 * 60000) out.push({ uid: e.ownerUid, name: name, why: "silent", at: l.t });
    });
    return out;
  }

  /** "2.3 km from Shuaiba" / "At Shuaiba": works without Google. */
  function nearWarehouse(lat, lng) {
    var best = null;
    tcfg().warehouses.forEach(function (w) {
      if (!w.lat) return;
      var d = distM({ lat: lat, lng: lng }, w);
      if (!best || d < best.d) best = { w: w, d: d };
    });
    if (!best) return "";
    if (best.d <= (Number(best.w.radius) || 300)) return "At " + best.w.name;
    return (best.d >= 1000 ? (best.d / 1000).toFixed(1) + " km" : best.d + " m") + " from " + best.w.name;
  }

  // place names from Google, only for the person you tap (keeps within Google's free allowance)
  var placeCache = {};
  try { placeCache = JSON.parse(localStorage.getItem("ezstaff-places") || "{}"); } catch (e) {}
  function placeName(lat, lng) {
    var k = lat.toFixed(3) + "," + lng.toFixed(3) + "," + curLang();
    if (placeCache[k] !== undefined) return placeCache[k];
    if (mapState.engine !== "google" || !(window.google && google.maps && google.maps.Geocoder)) return "";
    placeCache[k] = "";
    new google.maps.Geocoder().geocode({ location: { lat: lat, lng: lng } }, function (res, status) {
      if (status !== "OK" || !res || !res.length) return;
      var want = ["route", "neighborhood", "sublocality_level_1", "sublocality", "locality"], parts = [];
      want.forEach(function (t) {
        res.forEach(function (r) {
          r.address_components.forEach(function (c) {
            if (c.types.indexOf(t) >= 0 && parts.indexOf(c.long_name) < 0 && parts.length < 3 && !/^\+|Unnamed/.test(c.long_name)) parts.push(c.long_name);
          });
        });
      });
      placeCache[k] = parts.join(", ") || res[0].formatted_address.replace(/,?\s*(Kuwait|الكويت)$/, "");
      try {
        var keys = Object.keys(placeCache);
        if (keys.length > 300) keys.slice(0, keys.length - 300).forEach(function (x) { delete placeCache[x]; });
        localStorage.setItem("ezstaff-places", JSON.stringify(placeCache));
      } catch (e) {}
      drawMap();
    });
    return "";
  }

  function drawMap() {
    var list = document.getElementById("map-list");
    var people = mapPeople(), isToday = (mapState.date || today()) === today();
    if (list) {
      list.innerHTML = people.length ? people.map(function (p) {
        var l = p.live, where = isToday && p.open && l && l.date === today() ? nearWarehouse(l.lat, l.lng) : "";
        return '<button class="item map-row' + (mapState.sel === p.uid ? " sel" : "") + '" data-act="map-sel" data-uid="' + esc(p.uid) + '">' +
          '<span class="dot ' + (p.fresh ? "on" : p.open ? "warn" : "") + '"></span><span class="grow"><b>' + esc(p.name) + "</b>" +
          (p.status ? '<span class="sub">' + esc(p.status) + "</span>" : "") + (where ? '<span class="sub">' + esc(where) + "</span>" : "") + "</span>" +
          '<span class="link">' + (mapState.sel === p.uid ? "Showing route" : "Route") + "</span></button>";
      }).join("") : '<div class="empty" style="padding:20px">Nobody has live location yet. Tick <b>Live location on duty</b> for drivers on the People page.</div>';
    }
    var m = mapState.map;
    var r = mapState.route && mapState.route.points ? mapState.route.points.slice().sort(function (a, b) { return a.t - b.t; }) : [];
    if (m && mapState.engine === "google" && m.fitBounds) drawGoogle(m, people, isToday, r);
    else if (m && m.addLayer) drawLeaflet(m, people, isToday, r);
    else return;
    var info = document.getElementById("map-info");
    if (info) info.remove();
    if (mapState.sel) {
      var who = people.filter(function (p) { return p.uid === mapState.sel; })[0];
      var km = 0;
      for (var i = 1; i < r.length; i++) km += distM(r[i - 1], r[i]);
      var last = who && isToday && who.live && who.live.date === today() ? who.live : (r.length ? r[r.length - 1] : null);
      var name = last ? placeName(last.lat, last.lng) : "";
      var div = document.createElement("div");
      div.id = "map-info";
      div.className = "map-info";
      div.innerHTML = "<b>" + esc(who ? who.name : "") + "</b> · " + esc(fmtDate(mapState.date || today())) + "<br>" +
        (r.length ? plural(r.length, "point") + " · " + hhmm(r[0].t) + "–" + hhmm(r[r.length - 1].t) + " · about " + (km / 1000).toFixed(1) + " km" : "No route for this day") +
        (last ? "<br><span>" + esc(name || nearWarehouse(last.lat, last.lng)) + '</span> · <a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' +
          last.lat + "," + last.lng + '">Open in Google Maps</a>' : "");
      var wrap = document.querySelector(".map-wrap");
      if (wrap) wrap.appendChild(div);
    }
  }

  /** Pin with the person's name above it (the same look on Google and the free map). */
  function pinHtml(p) {
    var nm = p.name.length > 18 ? p.name.slice(0, 17) + "…" : p.name;
    return '<div class="pin-name">' + esc(nm) + '</div><div class="pin' + (p.fresh ? "" : " stale") + (mapState.sel === p.uid ? " sel" : "") + '"><b>' + esc(initials(p.name)) + "</b></div>";
  }
  /** Warehouse label just below its circle, so a driver standing there doesn't cover it. */
  function whLabelPos(w) { return { lat: w.lat - (Number(w.radius) || 300) / 111320, lng: w.lng }; }

  /** HTML marker on Google Maps. */
  function gHtml(m, pos, cls, html, onClick, z) {
    var ov = new google.maps.OverlayView(), div = null;
    ov.onAdd = function () {
      div = document.createElement("div");
      div.className = cls;
      div.innerHTML = html;
      div.style.position = "absolute";
      if (z) div.style.zIndex = z;
      if (onClick) {
        div.style.cursor = "pointer";
        div.addEventListener("click", function (e) { e.stopPropagation(); onClick(); });
      }
      this.getPanes()[onClick ? "overlayMouseTarget" : "overlayLayer"].appendChild(div);
    };
    ov.draw = function () {
      var pt = this.getProjection().fromLatLngToDivPixel(new google.maps.LatLng(pos.lat, pos.lng));
      if (pt && div) { div.style.left = pt.x + "px"; div.style.top = pt.y + "px"; }
    };
    ov.onRemove = function () { if (div) div.remove(); div = null; };
    ov.setMap(m);
    return ov;
  }

  function drawGoogle(m, people, isToday, r) {
    (mapState.gobjs || []).forEach(function (o) { o.setMap(null); });
    var objs = mapState.gobjs = [], b = new google.maps.LatLngBounds(), n = 0;
    tcfg().warehouses.forEach(function (w) {
      if (!w.lat) return;
      objs.push(new google.maps.Circle({ map: m, center: { lat: w.lat, lng: w.lng }, radius: Number(w.radius) || 300, strokeColor: "#6b7280", strokeWeight: 1, fillColor: "#6b7280", fillOpacity: 0.08, clickable: false }));
      objs.push(gHtml(m, whLabelPos(w), "wh-label below", esc(w.name)));
      b.extend({ lat: w.lat, lng: w.lng }); n++;
    });
    if (isToday) {
      people.forEach(function (p) {
        var l = p.live;
        if (!l || l.date !== today() || !p.open) return;
        objs.push(gHtml(m, { lat: l.lat, lng: l.lng }, "pin-wrap", pinHtml(p), function () { selectOnMap(p.uid); }, mapState.sel === p.uid ? 20 : 10));
        b.extend({ lat: l.lat, lng: l.lng }); n++;
      });
    }
    if (mapState.sel && r.length) {
      var path = r.map(function (x) { return { lat: x.lat, lng: x.lng }; });
      objs.push(new google.maps.Polyline({ map: m, path: path, strokeColor: "#c8102e", strokeWeight: 4, strokeOpacity: 0.85 }));
      objs.push(new google.maps.Marker({ map: m, position: path[0], title: "Start " + hhmm(r[0].t),
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: 6, fillColor: "#15803d", fillOpacity: 1, strokeColor: "#ffffff", strokeWeight: 2 } }));
      objs.push(new google.maps.Marker({ map: m, position: path[path.length - 1], title: "Last " + hhmm(r[r.length - 1].t),
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: 6, fillColor: "#ffffff", fillOpacity: 1, strokeColor: "#c8102e", strokeWeight: 3 } }));
      if (mapState.fitRoute) {
        var rb = new google.maps.LatLngBounds();
        path.forEach(function (x) { rb.extend(x); });
        fitGoogle(m, rb);
        mapState.fitRoute = false;
        mapState.fitted = true;
      }
    } else if (!mapState.fitted && n) {
      fitGoogle(m, b);
      mapState.fitted = true;
    }
  }
  function fitGoogle(m, b) {
    m.fitBounds(b, 40);
    google.maps.event.addListenerOnce(m, "idle", function () { if (m.getZoom() > 16) m.setZoom(16); });
  }

  function drawLeaflet(m, people, isToday, r) {
    mapState.layers.clearLayers();
    var pts = [];
    tcfg().warehouses.forEach(function (w) {
      if (!w.lat) return;
      L.circle([w.lat, w.lng], { radius: Number(w.radius) || 300, color: "#6b7280", weight: 1, fillOpacity: 0.08 }).addTo(mapState.layers);
      var lp = whLabelPos(w);
      L.marker([lp.lat, lp.lng], { interactive: false, icon: L.divIcon({ className: "wh-label below", html: esc(w.name), iconSize: null }) }).addTo(mapState.layers);
      pts.push([w.lat, w.lng]);
    });
    if (isToday) {
      people.forEach(function (p) {
        var l = p.live;
        if (!l || l.date !== today() || !p.open) return;
        var ll = [l.lat, l.lng];
        L.marker(ll, { zIndexOffset: mapState.sel === p.uid ? 1000 : 0, icon: L.divIcon({ className: "pin-wrap", iconSize: null, html: pinHtml(p) }) })
          .on("click", function () { selectOnMap(p.uid); }).addTo(mapState.layers);
        pts.push(ll);
      });
    }
    if (mapState.sel && r.length) {
      var line = r.map(function (x) { return [x.lat, x.lng]; });
      L.polyline(line, { color: "#c8102e", weight: 4, opacity: 0.8 }).addTo(mapState.layers);
      L.circleMarker(line[0], { radius: 6, color: "#15803d", fillColor: "#15803d", fillOpacity: 1 }).bindTooltip("Start " + hhmm(r[0].t)).addTo(mapState.layers);
      L.circleMarker(line[line.length - 1], { radius: 6, color: "#c8102e", fillColor: "#fff", fillOpacity: 1, weight: 3 })
        .bindTooltip("Last " + hhmm(r[r.length - 1].t)).addTo(mapState.layers);
      if (mapState.fitRoute) { m.fitBounds(L.latLngBounds(line).pad(0.2), { maxZoom: 16 }); mapState.fitRoute = false; mapState.fitted = true; }
    } else if (!mapState.fitted && pts.length) {
      m.fitBounds(L.latLngBounds(pts).pad(0.2), { maxZoom: 15 });
      mapState.fitted = true;
    }
  }

  function selectOnMap(uid) {
    mapState.sel = mapState.sel === uid ? null : uid;
    if (!mapState.sel) mapState.fitted = false;
    watchSelRoute();
    drawMap();
  }

  function hhmm(t) {
    var d = new Date(t);
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function subscribe() {
    st.unsub.forEach(function (u) { try { u(); } catch (e) {} });
    st.unsub = [];
    st.mine = [];
    st.bills = [];
    st.allBills = []; st.allBillsOk = false;
    st.att = [];
    st.allAtt = []; st.allAttRaw = null;
    st.ot = [];
    st.allOt = []; st.allOtRaw = null;
    st.live = [];
    st.attLoaded = false;
    st.autoCfg = null; st.setLoaded = false;
    st.pay = {};
    st.payOn = false;
    st.all = [];
    st.users = [];
    syncNotify();
    if (!st.user || st.user.active === false) { syncTracking(); return; }
    if (!LOCAL && S.watchAppUpdate) st.unsub.push(S.watchAppUpdate(function (u) {
      var first = !st.appUpd, changed = st.appUpd && (st.appUpd.mode !== u.mode || st.appUpd.version !== u.version);
      st.appUpd = u;
      if (first) maybeUpdate(false); else if (changed) maybeUpdate(false, true); // EZ Management just allowed a version: take it now
      refresh();
    }));
    if (!LOCAL && S.watchContacts && st.user.active !== false) st.unsub.push(S.watchContacts(function (m) {
      st.contacts = m;
      var mine = m[st.user.uid] || {};
      var mg = isMgmt(st.user);
      if (!st.avSynced && ((mine.phone || "") !== (mg ? "" : st.user.phone || "") || (mine.name || "") !== (mg ? "" : st.user.name || ""))) { st.avSynced = true; S.syncAvatar(mg); }
      refresh();
    }));
    if (!LOCAL && !canSeeStaff() && st.user.active !== false && !st.avSynced && S.syncAvatar && st.user.photo) { st.avSynced = true; S.syncAvatar(isMgmt(st.user)); } // keep my photo for the office
    if (canSeeStaff() && S.watchAvatars) st.unsub.push(S.watchAvatars(function (m) {
      st.avatars = m;
      // first time after being allowed (or an older entry): put this person's picture and number in the team list
      var mine = m[st.user.uid] || {};
      var mg2 = isMgmt(st.user);
      if (st.user.active !== false && (mine.phone || "") !== (mg2 ? "" : st.user.phone || "") || (st.user.photo && mine.photo !== st.user.photo) || (mine.name || "") !== (st.user.name || "")) S.syncAvatar(mg2);
      refresh();
    }));
    st.unsub.push(S.watchClaims("mine", function (list) { st.mine = list; refresh(); }));
    st.unsub.push(S.watchBills(function (list) { st.bills = list; refresh(); }));
    if (!LOCAL) {
      st.unsub.push(S.watchSettings(function (x) { st.settings = x; st.setLoaded = true; if (isOffice()) otSweepSoon(); refresh(); }));
      // 8.9.168 strict working day (App settings → Automatic sign out)
      st.unsub.push(S.db().collection("settings").doc("appcfg").onSnapshot(function (d) {
        var was = JSON.stringify(st.autoCfg || null); st.autoCfg = (d.exists && d.data().autoOut) || {};
        if (was !== JSON.stringify(st.autoCfg)) { if (isOffice()) otSweepSoon(); refresh(); setTimeout(autoOutTick, 1500); }
      }, function () {}));
      if (S.watchFuelPrices) st.unsub.push(S.watchFuelPrices(function (x) { st.fuelPrices = x || {}; refresh(); }));
      // 9.0: company stamp (settings/stamp, set by the main EZ Management account) on the signature section of every report PDF
      st.unsub.push(S.db().collection("settings").doc("stamp").onSnapshot(function (d) {
        st.stampPub = d.exists ? (d.data().data || "") : ""; st.stampLoaded = true; stampSync();
      }, function () { st.stampLoaded = true; stampSync(); }));
      st.unsub.push(S.watchAttendance("mine", null, function (list) { st.att = list; st.attLoaded = true; syncTracking(); refresh(); }));
      st.unsub.push(S.watchOt("mine", function (list) { st.ot = list; refresh(); }));
    }
    if (isOffice()) {
      var from = new Date(); from = new Date(from.getFullYear(), from.getMonth() - 2, 1); // the 3 months the Time and Payroll pages offer
      st.unsub.push(S.watchAttendance("all", dateOf(from.getTime()), function (list) { st.allAttRaw = list; dropMgmt(); refresh(); }));
      st.unsub.push(S.watchOt("all", function (list) { st.allOtRaw = list; dropMgmt(); refresh(); }));
      ensurePay();
      if (S.watchOwner) st.unsub.push(S.watchOwner(function (o) {
        st.owner = o; dropMgmt();
        // EZ Management is management: once, mark it on their account so every screen (also other admins') leaves them out of the staff lists
        if (o && !o.hidden && o.uid === st.user.uid && (st.user.monitor === undefined || st.user.mainOwner !== true) && !st.monSet) {
          st.monSet = true;
          var mo = { mainOwner: true }; if (st.user.monitor === undefined) mo.monitor = true;
          S.setUser(st.user.uid, mo).then(function () { st.user.mainOwner = true; if (mo.monitor) { st.user.monitor = true; S.syncAvatar(true); } }).catch(function () {});
        }
        ensurePay(); refresh();
      }));
      st.unsub.push(S.watchBills(function (list) { st.allBills = list; st.allBillsOk = true; refresh(); }, "all"));
      st.unsub.push(S.watchClaims("all", function (list, err) { st.all = list; st.allError = err ? err.message : null; refresh(); }));
      st.unsub.push(S.watchUsers(function (list) { st.users = list; dropMgmt(); refresh(); }));
      if (S.watchCustomers) st.unsub.push(S.watchCustomers(function (list) { st.whCustomers = list; }));
      if (canSeeStaff()) st.unsub.push(S.watchLive(function (list) { st.live = list; if (mapState.map) drawMap(); var lk = locIssues().map(function (x) { return x.uid + x.why; }).join(); if (lk !== (st.locKey || "")) { st.locKey = lk; refresh(); } }));
    }
    if (!LOCAL && st.user && st.user.active !== false) {
      mods().forEach(function (md) { if (md.subscribe) md.subscribe(st, function (u) { st.unsub.push(u); }); });
    }
  }

  var refreshTimer;
  function refresh() {
    if (st.portal) return;
    // don't redraw while the person is filling in the claim form or a dialog is open
    var page = (location.hash || "").slice(2).split("/")[0];
    if (page === "new" || page === "edit" || page === "make-claim" || page === "settings") return;
    // 8.9.220 a pop-up or sheet is open: draw as soon as it is closed (before, new data that came meanwhile was not shown until the next change)
    if (document.querySelector(".scrim, .crp")) { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 250); return; }
    if (mapState.map && document.getElementById("map")) { drawMap(); return; }
    if (mods().some(function (md) { return md.holdRefresh && md.holdRefresh(location.hash); })) return;
    clearTimeout(refreshTimer);
    if (typing()) { refreshTimer = setTimeout(refresh, 1500); return; } // 8.9.206 draw again when they finished typing
    refreshTimer = setTimeout(route, 60);
  }

  setInterval(function () {
    var page = (location.hash || "#/home").slice(2).split("/")[0] || "home";
    if (st.user && ["home", "mine", "time", "my-time"].indexOf(page) >= 0 && (openEntry(st.att, st.user.uid) || st.allAtt.some(function (e) { return !e.outAt; }))) refresh();
  }, 60000);

  // helpers the section files (warehouse.js ...) use
  /** 8.9.12 (owner): Move goods, customer stock view and warehouse reports – supervisors and above, or people EZ Management ticks (users.mvgo) */
  function canMove() { var u = st.user; return !!u && !u.pending && u.active !== false && (canPeople() || u.mvgo === true); }
  window.EZApp = {
    searchSelects: searchSelects, syncOtDay: syncOtDay, canMove: canMove, getLocation: getLocation, hm: hm, clock: clock, userById: userById,
    isMainOwner: isMainOwner, ownerUids: ownerUids, hoursRows: function (m) { return hoursRows(m); },
    photoViewer: photoViewer, openData: openData, stampFromFile: stampFromFile, isOwnerUid: isOwnerUid,
    isMgmt: isMgmt, clocks: clocks, noOt: noOt, staffOnly: staffOnly, showPhoneOf: showPhoneOf,
    st: st, S: S, C: C, P: P, ICON: ICON, esc: esc, toast: toast, saveFile: saveFile, shareFile: shareFile, canShare: canShare, sheet: sheet,
    signaturePad: signaturePad, withStamp: withStamp, stampP: stampP, field: field, selectField: selectField, kpi: kpi, sum: sum, fmtDate: fmtDate, today: today, monthOf: monthOf,
    monthLabel: monthLabel, lastMonths: lastMonths, tcfg: tcfg, isOffice: isOffice, isAdmin: isAdmin, hasWh: hasWh, refresh: refresh, route: route, busy: function () { return updBusy(); },
    csvLine: csvLine, plural: plural, initials: initials, monthChips: monthChips, compressImage: compressImage, kd: kd, hasFuel: hasFuel, ping: ping, dateOf: dateOf, canPeople: canPeople, otStep: otStep, canAllow: canAllow, avatar: avatar, canApprove: canApprove, qrClock: qrClock, roleOf: roleOf
  };

  /** The newest version published on the website (update.json). */
  function latestWeb() {
    return fetch(C.updateUrl + "update.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.json(); });
  }
  /** Android: download a newer version only if EZ Management allowed it (always the latest, or one chosen version). */
  /** now = the person tapped "Check for updates"; instant = EZ Management just allowed something (check at once, quietly). */
  function maybeUpdate(now, instant) {
    if (!window.EZAndroid || !window.EZAndroid.checkUpdate || !C.updateUrl) return;
    // 7.12.1: EZ Management always gets the newest version first (no ticking needed); people ticked "Early app updates" too
    var cfg = st.appUpd, early = (st.user && st.user.upd === true) || canPeople();
    // 8.9.111: never two downloads at the same time – two at once mixed the app files (the phone ran old code while
    // Profile showed the new version). One check per 3 minutes; a later request waits and then runs by itself.
    var go = function () {
      var last = 0; try { last = +localStorage.getItem("ezstaff-updlock") || 0; } catch (e) {}
      var wait = last + 180000 - Date.now();
      if (wait > 0 && wait <= 180000) {
        if (now) toast("Already checking for updates – one moment");
        clearTimeout(st.updRetry);
        st.updRetry = setTimeout(function () { st.updRetry = null; go(); }, wait + 3000);
        return;
      }
      try { localStorage.setItem("ezstaff-updlock", String(Date.now())); } catch (e) {}
      st.quietUpd = !now; try { window.EZAndroid.checkUpdate(C.updateUrl, !!(now || instant)); } catch (e) {}
    };
    // people EZ Management ticked "Early app updates" always get the newest version
    if (early || (cfg && cfg.mode === "latest")) { go(); return; }
    if (!cfg || cfg.mode === "off") { if (now) toast(cfg && cfg.none ? "Updates wait until EZ Management allows a version" : "Updates are paused by EZ Management"); return; }
    latestWeb().then(function (j) {
      var mine = window.EZAndroid.webVersion ? window.EZAndroid.webVersion() : "";
      if (j.version === cfg.version && j.version !== mine) go();
      else if (now) toast(j.version === mine ? "You have the version EZ Management allowed" : "A newer version is waiting for EZ Management's approval");
    }).catch(function () { if (now) toast("Couldn't check for updates: no connection?"); });
  }
  /** EZ Management only: one simple choice – "I check first, then release" (pin) or "everyone at once" (latest). EZ Management always gets the newest first. */
  function updatePart() {
    if (!canPeople() || !C.updateUrl) return "";
    var u = st.appUpd || { mode: "off" }, check = u.mode === "pin" || u.mode === "off";
    return '<div class="section-title"><h2>App updates</h2></div><div class="card stack upd-card" style="font-size:14px">' +
      '<div class="upd-choice"><button class="' + (check ? "on" : "") + '" data-act="upd-allow"><b>🧪 I check first, then release</b><span>You get every new version first. Staff phones wait until you tap Release.</span></button>' +
      '<button class="' + (u.mode === "latest" ? "on" : "") + '" data-act="upd-mode" data-v="latest"><b>⚡ Everyone at once</b><span>Every new version goes to all phones straight away.</span></button></div>' +
      (check ? '<div class="upd-state">Staff phones have: <b>' + esc(u.mode === "off" ? "paused" : u.version || "—") + '</b> · Newest: <b id="upd-latest">checking…</b></div><div id="upd-release"></div>' :
        '<div class="upd-state">Newest version: <b id="upd-latest">checking…</b> – everyone gets it automatically.</div>') +
      '<p class="sub" style="margin:0;font-size:12.5px">Only you see this. You always get the newest version first – no need to tick anyone. When you tap <b>Release</b>, every Android phone updates by itself within minutes (open ones at once). iPhone and PC open the website, which always shows what has been released.' +
      (u.mode !== "off" ? ' <button class="link" data-act="upd-mode" data-v="off">Pause all updates</button>' : "") + "</p></div>";
  }

  /** Someone is filling in a form / a sheet is open: don't reload under their fingers. */
  function updBusy() {
    var h = location.hash || "", a = document.activeElement;
    if (document.querySelector(".scrim, .crp")) return true;
    if (st.portal && window.EZPortal.busy()) return true;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
    if (/\/(new|edit)\b/.test(h) || /^#\/(new|edit)\b/.test(h)) return true;
    return mods().some(function (md) { try { return md.holdRefresh && md.holdRefresh(h); } catch (e) { return false; } });
  }
  /** 8.6.6 (owner: "update everyone without touching Reload"): a downloaded / newer version switches over by itself –
   *  at once when nobody is filling in a form (or the app is in the background), otherwise as soon as they finish. */
  function autoApply() {
    if (st.autoApply) return;
    st.autoApply = setInterval(function () { if (document.hidden || !updBusy()) location.reload(); }, 3000);
  }
  /** Android: a new version was downloaded in the background. */
  window.EZUpdateReady = function (v) {
    if (document.hidden || !updBusy()) { location.reload(); return; }
    autoApply();
    if (document.getElementById("upd-bar")) return;
    var bar = document.createElement("div");
    bar.id = "upd-bar";
    bar.className = "upd-bar";
    bar.innerHTML = "<span>New version of " + esc(APP) + ' ready – it opens by itself when you finish</span><button class="btn small primary" type="button">Reload</button>';
    bar.querySelector("button").addEventListener("click", function () { location.reload(); });
    document.body.appendChild(bar);
  };
  window.EZUpdateNone = function (err) { if (st.quietUpd) return; toast(err ? "Couldn't check for updates: " + String(err).slice(0, 140) : "You have the latest version"); };

  function start() {
    $main = document.getElementById("main");
    $nav = document.getElementById("nav");
    applyTheme();
    route();
    S.init().then(function () {
      S.onAuth(function (user) {
        // 8.10 customers have their own pages (portal.js); nothing of the staff app is loaded for them
        if (user && user.cust) {
          st.user = null; st.ready = true; st.portal = user;
          window.EZPortal.nav(NAVI); window.EZPortal.start(user);
          return;
        }
        if (st.portal) { st.portal = null; window.EZPortal.stop(); }
        var roleChanged = !st.user || !user || st.user.uid !== user.uid || st.user.role !== user.role || st.user.active !== user.active || st.user.fuel !== user.fuel || st.user.track !== user.track || st.user.wh !== user.wh || st.user.sales !== user.sales || st.user.ceo !== user.ceo || st.user.hr !== user.hr;
        var updChanged = st.user && user && st.user.upd !== user.upd;
        st.user = user;
        st.ready = true;
        if (user && user.lang && window.EZ_I18N && user.lang !== EZ_I18N.lang) EZ_I18N.set(user.lang);
        if (roleChanged) subscribe();
        else if (updChanged) maybeUpdate(false, true);
        route();
      });
    }).catch(function (e) {
      $main.innerHTML = '<div class="card empty"><b>The app couldn\'t start</b>' + esc(e.message) + "</div>";
    });
    // Android: newer app files are downloaded from the website (see WebUpdate.java); checked on start and when reopened
    // only the version EZ Management allowed (appupdate/main) is taken; checked once signed in, and when reopened
    if (window.EZAndroid && window.EZAndroid.checkUpdate && C.updateUrl) {
      // 8.9.110: the files this page started with; if newer ones were swapped in but the page never reloaded
      // (the "ready" call was missed), switch over by itself – Profile showed the new version while the old screens ran
      try { st.bootVer = String((window.EZAndroid.webVersion && window.EZAndroid.webVersion()) || ""); } catch (e) { st.bootVer = ""; }
      var verCheck = function () {
        try {
          var v = String((window.EZAndroid.webVersion && window.EZAndroid.webVersion()) || "");
          if (st.bootVer && v && v !== st.bootVer && !st.verSeen) { st.verSeen = true; window.EZUpdateReady(v); }
        } catch (e) {}
      };
      setInterval(verCheck, 60 * 1000);
      setInterval(function () { if (st.user) maybeUpdate(false); }, 31 * 60 * 1000); // 8.6.6: also while the app stays open all day
      document.addEventListener("visibilitychange", function () {
        if (document.hidden) return;
        verCheck();
        maybeUpdate(false);
        // 8.5: back from the location settings – redraw only when the location state changed
        try { var ls = window.EZAndroid.locState ? String(window.EZAndroid.locState()) : ""; if (st.user && ls !== st.lastLocState) { st.lastLocState = ls; refresh(); } } catch (e) {}
      });
    }
    if ("serviceWorker" in navigator && location.protocol === "https:" && !window.EZAndroid) {
      navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(function () {});
    }
    webAutoUpdate();
  }

  /**
   * iPhone / PC (Home Screen app or browser): the app checks for a newer version when it is opened again and every 20 minutes,
   * and reloads itself (or shows "New version ready" while someone is filling in a form). Android has its own updater.
   */
  function webAutoUpdate() {
    if (window.EZAndroid || LOCAL && !C.updateUrl) return;
    var get = function () { return fetch("update.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : {}; }); };
    var busy = updBusy;
    var check = function (manual) {
      if (document.hidden && !manual && st.webVer) return;
      get().then(function (j) {
        if (!j.version) { if (manual) toast("Couldn't check for updates: no connection?"); return; }
        if (!st.webVer) { st.webVer = j.version; if (manual) toast("You have the latest version"); return; }
        if (j.version === st.webVer) { if (manual) toast("You have the latest version"); return; }
        if (!busy()) { location.reload(); return; }
        if (window.EZUpdateReady) window.EZUpdateReady(j.version);
      }).catch(function () { if (manual) toast("Couldn't check for updates: no connection?"); });
    };
    st.webCheck = check;
    check();
    document.addEventListener("visibilitychange", function () { if (!document.hidden) check(); });
    window.addEventListener("focus", function () { check(); });
    setInterval(check, 20 * 60 * 1000);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();

/* 8.9.111: full refresh of the app files on every phone */
