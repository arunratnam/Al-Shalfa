/*
 * 8.10 Customer orders – our side (More → "Customer orders", #/co, #/co/o/<id>, #/co/logins, #/co/who).
 * custorders/{id} is read live and changed only through the server function `custdesk`, which checks who may do each step:
 * new → supervisor of that warehouse accepts + team → schedule order (SCH) → team makes the goods note as always → supervisor cross-checks
 * → manager or above gives the final approval → the receiver signs on the phone → finished. Customer logins: EZ Management only.
 */
(function () {
  "use strict";
  var A = null;
  var C = { list: [], loaded: false, err: "", sup: {}, tab: "todo", logins: null, moves: {}, q: "" };
  var ST = { "new": ["New", "bad"], assigned: ["Team given", "on"], working: ["Team working", "on"], picked: ["To cross-check", "warn"], fix: ["Team corrects", "bad"], checked: ["Final approval", "warn"], approved: ["Release + sign", "warn"], released: ["Finished", "ok"], declined: ["Not accepted", "off"], cancelled: ["Cancelled", "off"] };
  var PERMS = [["stock", "📦 Stock now"], ["notes", "📋 IN / OUT notes with PDF"], ["photos", "📷 Photos on the notes"], ["expiry", "📅 Expiry dates"], ["order", "🛒 Place orders"], ["loc", "📍 Shelf locations"], ["cbm", "📐 CBM (volume)"], ["d3", "🏗️ 3D warehouse (only their own goods)"], ["quote", "💬 Get a quotation (they see our prices)"]];

  function e(s) { return A.esc(s); }
  function me() { return A.st.user || {}; }
  function owner() { return !!(A.canPeople && A.canPeople()); }
  function db() { return A.S.db(); }
  function call(op, d) { return A.S.callFn("custdesk", Object.assign({ op: op }, d || {})).catch(function (x) { if (x.noServer) x = new Error("The server needs the update first (EZ-server-update.bat)."); throw x; }); }
  function pk(k) { return (A.P.PKG && A.P.PKG[k]) || k || ""; }
  function n3(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function qs(it) { return (Number(it.qty) || 0) + (Number(it.loose) > 0 ? " + " + it.loose + " pcs" : ""); }
  function small(it) { var p = Number(it.per) > 1 ? Number(it.per) : 0; return p ? Math.round((Number(it.qty) || 0) * p) + (Number(it.loose) || 0) : Number(it.qty) || 0; }
  function dt(o) { var d = o.planDate || o.date, t = o.planDate ? o.planTime : o.time; return A.fmtDate(d) + (t ? " · " + t : ""); }
  function back(h, l) { return '<a class="link back-link" href="' + h + '">← ' + l + "</a>"; }
  // 8.9.228 (owner: "goods in = Goods received, goods out = Dispatched, not Sign / Finished")
  function lastTxt(o) { return o.type === "out" ? "Dispatched" : "Goods received"; }
  function chip(o) { var s = ST[o.status] || ["", ""]; return '<span class="po-st ' + s[1] + '">' + (o.status === "released" ? lastTxt(o) : s[0]) + "</span>"; }
  function openO(o) { return ["released", "declined", "cancelled"].indexOf(o.status) < 0; }
  function find(id) { return C.list.filter(function (o) { return o.id === id; })[0]; }
  /** 8.9.205 the customer asked for a time that another booking already has */
  function asks(o) { return o.req === true && o.status === "new"; }
  /** a customer's booked hour (1 hour) that this time would run into; sid = the schedule order itself */
  function booked(wh, date, time, sid) {
    var m = function (t) { return /^\d\d:\d\d$/.test(t || "") ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : NaN; };
    return C.list.filter(function (o) { return openO(o) && !asks(o) && o.wh === wh && (!sid || o.schedId !== sid) && (o.planDate || o.date) === date && Math.abs(m(o.planDate ? o.planTime : o.time) - m(time)) < 60; })[0];
  }
  function whs() { return A.tcfg().warehouses || []; }
  function handles(o) { if (!A.isOffice()) return false; if (A.canApprove() || owner()) return true; var l = C.sup[o.wh] || []; return !l.length || l.indexOf(me().uid) >= 0; }
  /** the warehouse's own supervisor (managers can do it too, but it is not on their list while someone is chosen) */
  function mineSup(o) { var l = C.sup[o.wh] || []; return l.length ? l.indexOf(me().uid) >= 0 : A.isOffice(); }
  function inTeam(o) { return o.leadUid === me().uid || (o.team || []).indexOf(me().uid) >= 0; }
  function todo(o) {
    if (o.status === "new") return mineSup(o);
    if (o.status === "picked") return handles(o) && (mineSup(o) || o.supUid === me().uid);
    if (o.status === "checked") return (A.canApprove() || owner()) && (o.checkedByUid !== me().uid || owner());
    if (o.status === "approved") return handles(o) && mineSup(o); // the supervisor releases the truck
    if (["assigned", "working", "fix"].indexOf(o.status) >= 0) return o.leadUid === me().uid;
    return false;
  }
  /** 8.9.220 managers and EZ Management also see every order its supervisor has not accepted yet, and may accept it themselves */
  function watchNew(o) { return o.status === "new" && !todo(o) && (A.canApprove() || owner()); }
  function ago(ms) { var m = Math.max(0, Math.round((Date.now() - ms) / 6e4)); return m < 60 ? m + " min" : m < 1440 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : Math.floor(m / 1440) + " day(s)"; }
  function supNames(w) { var c = A.st.contacts || {}; return (C.sup[w] || []).map(function (u) { return (c[u] && c[u].name) || ((A.st.users || []).filter(function (x) { return x.uid === u; })[0] || {}).name || ""; }).filter(Boolean).join(", "); }
  /** the red card at the very top of the office Home: stays until the order is accepted or refused */
  function newBanner() {
    if (!C.list.length || !A) return "";
    var l = C.list.filter(function (o) { return o.status === "new" && (todo(o) || watchNew(o)); }); if (!l.length) return "";
    return '<div class="card co-ban co-new"><div class="spread"><b>🛒 New customer order' + (l.length > 1 ? "s" : "") + ' – not accepted yet</b><a href="#/co">See all</a></div>' + l.slice(0, 4).map(function (o) { var s = supNames(o.wh); return '<a href="#/co/o/' + e(o.id) + '"><span><b>' + e(o.customerName) + "</b><small>" + (o.type === "out" ? "▲ OUT" : "▼ IN") + " · " + e(o.whName) + " · " + e(dt(o)) + (s ? " · supervisor " + e(s) : "") + '</small></span><span class="po-st bad">⏳ ' + ago(o.at) + "</span></a>"; }).join("") + (l.length > 4 ? "<p>+ " + (l.length - 4) + " more</p>" : "") + "</div>";
  }
  function can() { return A.isOffice() || C.list.some(inTeam); }

  // ------------------------------------------------------------------ list

  function row(o) {
    return '<a class="card po-or ' + o.type + (todo(o) || watchNew(o) ? " todo" : "") + '" href="#/co/o/' + e(o.id) + '"><div class="spread"><b>' + e(o.customerName) + "</b>" + chip(o) + "</div><p>" + (o.type === "out" ? "▲ OUT" : "▼ IN") + " · " + e(o.no) + " · " + e(o.whName) + " · " + e(dt(o)) + (asks(o) ? " · <b>⏳ time request</b>" : "") + (o.leadName ? " · ⭐ " + e(o.leadName) : "") + "</p><small>" +
      e((o.job || o.items || []).slice(0, 3).map(function (i) { return qs(i) + " " + i.desc; }).join(" · ")) + ((o.items || []).length > 3 ? " +" + (o.items.length - 3) : "") + "</small></a>";
  }
  function viewList() {
    var t = C.list.filter(function (o) { return todo(o) || watchNew(o); }), op = C.list.filter(openO), l = C.tab === "todo" ? t : C.tab === "open" ? op : C.list.filter(function (o) { return !openO(o); });
    return "<h1>Customer orders</h1>" + '<p class="sub">Customer orders → supervisor gives the team → goods note → cross-check → final approval → signature.</p>' +
      (owner() ? '<div class="row" style="gap:8px;margin-bottom:12px;flex-wrap:wrap"><a class="btn small primary" href="#/co/logins">👤 Customer logins</a><a class="btn small" href="#/co/who">🏢 Who handles each warehouse</a></div>' : "") +
      '<div class="chips po-chips">' + [["todo", "For me", t.length], ["open", "Open", op.length], ["done", "Finished", 0]].map(function (x) { return '<button type="button" class="chip' + (C.tab === x[0] ? " on" : "") + '" data-co="tab" data-v="' + x[0] + '">' + x[1] + (x[2] ? ' <span class="n">' + x[2] + "</span>" : "") + "</button>"; }).join("") + "</div>" +
      (C.err ? '<div class="banner bad">' + e(C.err) + "</div>" : "") + (!C.loaded ? '<div class="spinner"></div>' : l.length ? l.map(row).join("") : '<div class="card empty"><b>' + (C.tab === "todo" ? "✓ Nothing is waiting for you" : "No orders here") + "</b></div>");
  }

  // ------------------------------------------------------------------ one order

  function loadMove(o) {
    if (!o.moveId) return null;
    var m = C.moves[o.moveId];
    if (!m) {
      m = C.moves[o.moveId] = { loading: true };
      C.off = C.off || [];
      C.off.push(db().collection("whmoves").doc(o.moveId).onSnapshot(function (s) { C.moves[o.moveId] = s.exists ? Object.assign({ id: s.id }, s.data()) : { gone: true }; A.refresh(); }, function () { C.moves[o.moveId] = { gone: true }; A.refresh(); }));
    }
    return m;
  }
  /** ordered against the goods note, per item */
  function compare(o, m) {
    var nm = function (x) { return String(x.desc || "").trim().toLowerCase(); }, cd = function (x) { return String(x || "").trim().toLowerCase(); }, extra = [], rows = [];
    // two lines with the same description (other customer codes) are one line on the goods note
    (o.job || o.items || []).forEach(function (i) { var s = i.ik || i.sku ? null : rows.filter(function (y) { return !y.it.ik && !y.it.sku && nm(y.it) === nm(i); })[0]; if (s) { s.want += small(i); s.codes.push(cd(i.code)); } else rows.push({ it: i, want: small(i), got: 0, codes: [cd(i.code)] }); });
    (m.items || []).forEach(function (x) {
      var k = window.EZInv ? EZInv.keyOf(x) : "", n = small(x);
      var r = rows.filter(function (y) { return y.it.ik ? y.it.ik === k : y.it.sku ? String(x.sku || "") === y.it.sku : nm(y.it) === nm(x) || (!!x.sku && y.codes.indexOf(cd(x.sku)) >= 0); })[0];
      if (r) r.got += n; else extra.push(x);
    });
    return { rows: rows, extra: extra, ok: !extra.length && rows.every(function (r) { return Math.abs(r.want - r.got) < 1e-6; }) };
  }
  function units(n, per) { return per > 1 && window.EZInv ? EZInv.fq(n / per, per) : String(Math.round(n * 100) / 100); }
  function viewOne(id) {
    var o = find(id);
    if (!o) return back("#/co", "Customer orders") + (C.loaded ? '<div class="card empty"><b>Order not found</b></div>' : '<div class="spinner"></div>');
    var m = loadMove(o), at = { "new": 0, assigned: 1, working: 1, picked: 2, fix: 2, checked: 3, approved: 4, released: 5 }[o.status], names = ["Ordered", "Team", "Cross-check", "Approve", lastTxt(o)], h = "", b = [], id2 = ' data-id="' + e(o.id) + '"';
    var kv = function (k, v) { return v ? "<div><span>" + k + "</span><b>" + e(v) + "</b></div>" : ""; }, mgr = A.canApprove() || owner(), hd = handles(o), out = o.type === "out";
    h += back("#/co", "Customer orders") + '<div class="spread"><h1>' + e(o.customerName) + "</h1>" + chip(o) + '</div><p class="sub">' + (out ? "▲ Goods OUT" : "▼ Goods IN") + " · " + e(o.no) + " · " + e(o.whName) + "</p>";
    h += at === undefined ? '<div class="banner bad">' + (ST[o.status] || [""])[0] + (o.reason ? ": " + e(o.reason) : "") + "</div>" :
      '<div class="po-steps">' + names.map(function (n, i) { return '<div class="' + (i < at ? "done" : i === at ? "on" : "") + '"><i>' + (i < at ? "✓" : i + 1) + "</i><span>" + n + "</span></div>"; }).join("") + "</div>";
    if (asks(o)) h += '<div class="banner warn">⏳ <b>Time request.</b> ' + e(A.fmtDate(o.date) + " " + o.time) + " was already booked by another job. Accept it with a free time, or after that job is finished.</div>";
    // what to do now
    var sch = '<a class="btn primary block big" href="#/sched/o/' + e(o.schedId) + '">▶ Open the job ' + e(o.schedNo) + "</a>", wait = "";
    if (o.status === "new") { if (hd) b.push('<button class="btn primary block big" data-co="accept"' + id2 + ">✅ Accept and give a team</button>", '<button class="btn block" data-co="decline"' + id2 + ">✖ Can't accept</button>"); else wait = "Waiting for the supervisor of " + o.whName; }
    else if (o.status === "assigned" || o.status === "working") {
      if (o.leadUid === me().uid) b.push(sch); else { wait = "⭐ " + (o.leadName || "The team") + " prepares the goods and makes the Goods " + (out ? "OUT" : "IN") + " note"; b.push('<a class="btn block" href="#/sched/o/' + e(o.schedId) + '">Open the job ' + e(o.schedNo) + "</a>"); }
      if (hd) b.push('<button class="btn block" data-co="cancel"' + id2 + ">✖ Cancel this order</button>");
    } else if (o.status === "picked") {
      if (hd && (!m || m.loading)) wait = "Loading the goods note…";
      else if (hd && (m.gone || m.createdByUid !== me().uid || owner())) b.push('<button class="btn good block big" data-co="check"' + id2 + ">✔ Cross-checked – all correct</button>", '<button class="btn block" data-co="back"' + id2 + ">↩ Send back to correct</button>");
      else wait = hd ? "You made this note yourself – another supervisor or manager cross-checks it" : "Waiting for the supervisor's cross-check";
    } else if (o.status === "fix") {
      h += '<div class="banner bad">↩ To correct: ' + e(o.fixNote || "") + "</div>";
      if (inTeam(o) || hd) b.push('<a class="btn primary block big" href="#/wh/edit/' + e(o.moveId) + '">✏️ Correct the goods note</a>', '<button class="btn good block" data-co="fixed"' + id2 + ">✅ Corrected – check again</button>");
      else wait = "The team corrects the goods note";
    } else if (o.status === "checked") {
      if (mgr && (o.checkedByUid !== me().uid || owner())) b.push('<button class="btn good block big" data-co="approve"' + id2 + ">✅ Final approval – " + (out ? "release the goods" : "goods accepted") + "</button>", '<button class="btn block" data-co="back"' + id2 + ">↩ Send back to correct</button>");
      else wait = mgr ? "You cross-checked it – another manager gives the final approval" : "Waiting for a manager's final approval";
    } else if (o.status === "approved") {
      if (hd) b.push('<button class="btn primary block big" data-co="release"' + id2 + ">" + (out ? "🚚 Release the truck – receiver signs" : "✍️ Driver signs – finish") + "</button>"); else wait = "Ready – waiting for the supervisor to release the truck";
      if (mgr) b.push('<button class="btn block" data-co="back"' + id2 + ">↩ Send back to correct</button>");
    }
    if (wait) h += '<div class="banner info">⏳ ' + e(wait) + "</div>";
    if (b.length) h += '<div class="t-doit stack" style="gap:8px">' + b.join("") + "</div>";
    if ((o.files || []).length) h += '<div class="section-title"><h2>Packing list from the customer</h2></div>' + files(o.id, o.files);
    // ordered / on the note
    if (!(o.items || []).length) h += '<div class="banner warn">The customer did not type the items. Compare the goods with the packing list above.</div>' + (m && !m.loading && !m.gone ? '<a class="btn block" href="#/wh/m/' + e(o.moveId) + '">Goods note ' + e(m.no) + " →</a>" : "");
    else if (m && !m.loading && !m.gone) {
      var cp = compare(o, m);
      h += '<div class="section-title"><h2>Ordered and on the note</h2><a href="#/wh/m/' + e(o.moveId) + '">' + e(m.no) + " →</a></div>" + (cp.ok ? '<div class="banner ok">✅ The goods note is the same as the order.</div>' : '<div class="banner bad">⚠ The goods note is different from the order. Look at the red lines.</div>') +
        '<div class="card flush table-wrap"><table><thead><tr><th>Item</th><th class="r">Ordered</th><th class="r">Note</th></tr></thead><tbody>' + cp.rows.map(function (r) { var bad = Math.abs(r.want - r.got) > 1e-6; return '<tr class="' + (bad ? "co-bad" : "") + '"><td style="white-space:normal"><b>' + e(r.it.desc) + "</b>" + (r.it.exp ? '<div class="sub" style="margin:0">Expiry ' + e(A.fmtDate(r.it.exp)) + "</div>" : "") + '</td><td class="r">' + units(r.want, r.it.per) + '</td><td class="r"><b>' + units(r.got, r.it.per) + "</b></td></tr>"; }).join("") +
        cp.extra.map(function (x) { return '<tr class="co-bad"><td style="white-space:normal"><b>' + e(x.desc) + '</b><div class="sub" style="margin:0">Not in the order' + (x.exp ? " · expiry " + e(A.fmtDate(x.exp)) : "") + '</div></td><td class="r">0</td><td class="r"><b>' + e(qs(x)) + "</b></td></tr>"; }).join("") + "</tbody></table></div>";
    } else {
      var ch = o.job && o.jobChanged;
      h += '<div class="section-title"><h2>Items</h2></div>' + (ch ? '<div class="banner warn">The quantities were changed when the order was accepted.</div>' : "") + '<div class="card flush list">' + (o.items || []).map(function (i) {
        var j = o.job ? o.job.filter(function (x) { return i.ik ? x.ik === i.ik : (x.sku || "") === (i.sku || "") && (x.code || "") === (i.code || "") && x.desc === i.desc && x.pkg === i.pkg; })[0] : i, df = !j || small(j) !== small(i);
        return '<div class="item"><div class="grow"><b>' + e(i.desc) + '</b><div class="sub" style="margin:2px 0 0">' + (i.sku ? e(i.sku) + " · " : i.code ? "Customer code " + e(i.code) + " · " : "") + e(pk(i.pkg)) + (i.per > 1 ? " × " + i.per : "") + (i.exp ? " · expiry " + e(A.fmtDate(i.exp)) : "") + '</div></div><div class="po-q"><b>' + (df ? "<s>" + qs(i) + "</s> " : "") + (j ? qs(j) : "0") + "</b><small>" + n3((j || {}).cbm) + " CBM" + (i.cbmBy === "customer" ? " (customer says)" : i.cbmBy === "list" ? " (item list)" : "") + "</small></div></div>";
      }).join("") + "</div>" + (out ? "" : '<p class="sub">The CBM here is only an estimate. The final CBM / SQM is what the team measures and saves on the Goods IN note.</p>');
    }
    h += '<div class="section-title"><h2>Details</h2></div><div class="card"><div class="kv">' + kv("Asked for", A.fmtDate(o.date) + " · " + o.time) + (o.planDate && (o.planDate !== o.date || o.planTime !== o.time) ? kv("Planned", dt(o)) : "") + kv("Kind of goods", { food: "🥫 Food (dry)", frozen: "❄ Frozen", general: "General goods" }[o.goods] || "") + kv("How", o.how === "deliver" ? (out ? "We deliver" : "We collect from them") : out ? "Customer collects" : "Customer brings") + kv("Address", o.address) + kv("Person", o.person) + kv("Phone", o.phone) + kv("Vehicle", o.vehicle) + kv("Customer reference", o.ref) + kv("Note", o.note) + kv("Ordered by", o.byName) +
      kv("Supervisor", o.supName) + kv("Team", (o.teamNames || []).join(", ")) + kv("Cross-checked by", o.checkedBy) + kv("Approved by", o.approvedBy) + kv(out ? "Received by" : "Signed by", o.relName ? [o.relName, o.relPhone, o.relId, o.relVehicle].filter(Boolean).join(" · ") : "") + "</div>" +
      (o.phone ? '<div class="row" style="margin-top:10px"><a class="btn small" href="tel:' + e(String(o.phone).replace(/[^\d+]/g, "")) + '">📞 Call</a></div>' : "") + (o.status === "released" && m && m.otherSig ? '<div style="margin-top:10px"><div class="eyebrow">Signature</div><img class="sig-img" alt="Signature" src="' + e(m.otherSig) + '"></div>' : "") + "</div>";
    h += '<div class="section-title"><h2>History</h2></div><div class="card co-hist">' + (o.history || []).slice().reverse().map(function (x) { return "<div><b>" + e(x.what) + "</b><span>" + e([x.by, new Date(x.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })].filter(Boolean).join(" · ")) + (x.note ? "<br>" + e(x.note) : "") + "</span></div>"; }).join("") + "</div>";
    return h;
  }

  // ------------------------------------------------------------------ the steps

  function run(btn, op, d, ok, close) {
    var t = btn.textContent; btn.disabled = true; btn.textContent = "Saving…";
    return call(op, d).then(function () { if (close) close(); A.toast(ok); return true; }, function (x) {
      btn.disabled = false; btn.textContent = t;
      var box = btn.closest(".sheet"), m = box && box.querySelector(".co-msg");
      if (m) { m.hidden = false; m.textContent = x.message; m.scrollIntoView({ block: "center" }); } else A.toast(x.message, 7000);
      return false;
    });
  }
  function people() { return A.staffOnly((A.st.users || []).filter(function (u) { return u.active !== false && !u.pending; })).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); }); }
  function mayNote(u) { return u.wh === true || ["supervisor", "manager", "admin"].indexOf(u.role) >= 0; }
  function acceptSheet(o) {
    var l = people(), leads = l.filter(mayNote);
    A.sheet('<h2 style="margin:0">Accept ' + e(o.no) + '</h2><p class="sub">' + e(o.customerName) + " · " + e(o.whName) + '</p><div class="stack"><div class="grid2">' + A.field("co-d", "Date", "date", o.date < A.today() ? A.today() : o.date, 'min="' + A.today() + '"') + A.field("co-t", "Time", "time", o.time) + "</div>" +
      '<div><div class="eyebrow">Items (lower a quantity or type 0 to leave it out)</div>' + o.items.map(function (i, k) {
        return '<div class="co-li"><span><b>' + e(i.desc) + "</b><small>" + e(pk(i.pkg)) + (i.per > 1 ? " × " + i.per : "") + " · ordered " + qs(i) + '</small></span><input type="number" inputmode="numeric" min="0" max="' + i.qty + '" data-k="' + k + '" data-f="qty" value="' + i.qty + '" aria-label="Quantity">' + (i.per > 1 ? '<input type="number" inputmode="numeric" min="0" data-k="' + k + '" data-f="loose" value="' + (i.loose || 0) + '" aria-label="Loose pieces"><em>pcs</em>' : "") + "</div>";
      }).join("") + "</div>" +
      '<div class="field"><label for="co-lead">⭐ Responsible person (makes the goods note)</label><select id="co-lead"><option value="">Choose…</option>' + leads.map(function (u) { return '<option value="' + e(u.uid) + '">' + e(u.name) + "</option>"; }).join("") + "</select></div>" +
      '<details class="co-team"><summary>👥 Team (optional) <b id="co-n"></b></summary>' + l.map(function (u) { return '<label><input type="checkbox" value="' + e(u.uid) + '"> ' + e(u.name) + "</label>"; }).join("") + "</details>" + A.field("co-note", "Instruction for the team (optional)", "text", "", 'maxlength="300"') +
      '<div class="banner bad co-msg" hidden></div><label class="po-rq" id="co-ovl" hidden><input type="checkbox" id="co-over"><span><b>Do both at the same time</b><small>Only if the team and the place are free for both jobs.</small></span></label><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="co-go">✅ Give to the team</button></div></div>', function (box, close) {
      var tick = function () { return Array.prototype.map.call(box.querySelectorAll(".co-team input:checked"), function (x) { return x.value; }); };
      box.querySelector(".co-team").addEventListener("change", function () { var n = tick().length; box.querySelector("#co-n").textContent = n ? "(" + n + ")" : ""; });
      box.querySelector("#co-go").onclick = function () {
        var items = o.items.map(function (i) { return { qty: i.qty, loose: i.loose || 0 }; });
        box.querySelectorAll("[data-k]").forEach(function (x) { items[Number(x.getAttribute("data-k"))][x.getAttribute("data-f")] = Number(x.value) || 0; });
        run(this, "accept", { id: o.id, date: box.querySelector("#f-co-d").value, time: box.querySelector("#f-co-t").value, lead: box.querySelector("#co-lead").value, team: tick(), items: items, note: box.querySelector("#f-co-note").value, over: box.querySelector("#co-over").checked }, "✅ Given to the team", close).then(function (ok) {
          if (!ok && /already booked/.test(box.querySelector(".co-msg").textContent)) box.querySelector("#co-ovl").hidden = false;
        });
      };
    });
  }
  function reasonSheet(o, op, title, label, btn, ok) {
    A.sheet("<h2>" + title + '</h2><div class="stack"><div class="field"><label for="co-r">' + label + '</label><textarea id="co-r" rows="3" maxlength="300"></textarea></div><div class="banner bad co-msg" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="co-go">' + btn + "</button></div></div>", function (box, close) {
      box.querySelector("#co-go").onclick = function () { run(this, op, { id: o.id, reason: box.querySelector("#co-r").value }, ok, close); };
    });
  }
  function askSheet(o, op, title, text, btn, ok, then) {
    A.sheet("<h2>" + title + '</h2><p>' + text + '</p><div class="banner bad co-msg" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn good" id="co-go">' + btn + "</button></div>", function (box, close) {
      box.querySelector("#co-go").onclick = function () { run(this, op, { id: o.id }, ok, close).then(function (r) { if (r && then) then(); }); };
    });
  }
  function releaseSheet(o, op, then) {
    var out = o.type === "out";
    A.sheet("<h2>" + (out ? "✍️ Release the goods" : "✍️ Driver signs") + '</h2><p class="sub">' + e(o.customerName) + " · " + e(o.moveNo) + '</p><div class="card flush list" style="margin-bottom:12px">' + ((C.moves[o.moveId] || {}).items || o.job || []).map(function (i) { return '<div class="item"><div class="grow">' + e(i.desc) + "</div><b>" + qs(i) + "</b></div>"; }).join("") + '</div><div class="stack">' +
      A.field("co-nm", out ? "Name of the person who takes the goods" : "Name of the driver", "text", o.person || "", 'maxlength="80"') + '<div class="grid2">' + A.field("co-ph", "Phone (optional)", "tel", o.phone || "", 'maxlength="30"') + A.field("co-idn", "Civil ID (optional)", "text", "", 'maxlength="30" inputmode="numeric"') + "</div>" + A.field("co-vh", "Vehicle number (optional)", "text", o.vehicle || "", 'maxlength="40"') +
      '<div class="field"><label>Signature</label><div class="sig" id="co-sig"><canvas></canvas><div class="base"></div><div class="ph">Sign here with your finger</div></div><button type="button" class="link" id="co-clr">Clear</button></div><div class="banner bad co-msg" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="co-go">✅ Finish</button></div></div>', function (box, close) {
      var pad = A.signaturePad(box.querySelector("#co-sig")), g = function (n) { return box.querySelector("#f-" + n).value.trim(); };
      box.querySelector("#co-clr").onclick = function () { pad.clear(); };
      box.querySelector("#co-go").onclick = function () {
        var m = box.querySelector(".co-msg"), bad = !g("co-nm") ? "Write the name of the person." : pad.isEmpty() ? "The person must sign with the finger." : "";
        if (bad) { m.hidden = false; m.textContent = bad; return; }
        run(this, op || "release", { id: o.id, name: g("co-nm"), phone: g("co-ph"), idNo: g("co-idn"), vehicle: g("co-vh"), sig: pad.toDataURL() }, !op ? "🏁 Finished" : out ? "🏁 Dispatched" : "🏁 Received", close).then(function (ok) { if (ok && then) then(); });
      };
    });
  }

  // ------------------------------------------------------------------ who handles each warehouse (EZ Management)

  function viewWho() {
    if (!owner()) return '<div class="card empty"><b>Only EZ Management</b></div>';
    var l = (A.st.users || []).filter(function (u) { return u.active !== false && !u.pending && ["supervisor", "manager", "admin"].indexOf(u.role) >= 0; });
    return back("#/co", "Customer orders") + "<h1>Who handles each warehouse</h1>" + '<p class="sub">A new customer order and every new schedule order of that warehouse goes to the people you tap here. For customer orders the customer sees their name, phone and office email on the order (never the personal email, never EZ Management). Nobody chosen = every supervisor and above gets it. Managers and above can always help and give the final approval. Supervisors book only for their own warehouse.</p>' + whs().map(function (w) {
      var s = C.sup[w.id] || [];
      return '<div class="card" style="margin-bottom:12px"><b>🏢 ' + e(w.name) + '</b><div class="chips" style="margin-top:8px;flex-wrap:wrap">' + l.map(function (u) { var on = s.indexOf(u.uid) >= 0; return '<button type="button" class="chip' + (on ? " on" : "") + '" data-co="who" data-w="' + e(w.id) + '" data-u="' + e(u.uid) + '">' + (on ? "✓ " : "") + e(u.name) + "</button>"; }).join("") + "</div></div>";
    }).join("") + '<div class="section-title"><h2>Office email for customers</h2></div><p class="sub">Only this email is shown to customers. Empty = no email. Each supervisor can also type it in Profile.</p><div class="card stack">' + l.filter(function (u) { return u.role === "supervisor" || Object.keys(C.sup).some(function (w) { return C.sup[w].indexOf(u.uid) >= 0; }); }).map(function (u) {
      return '<div class="field"><label for="co-oe-' + e(u.uid) + '">' + e(u.name) + '</label><div class="row" style="flex-wrap:nowrap"><input type="email" class="grow" data-keep id="co-oe-' + e(u.uid) + '" value="' + e(u.officeEmail || "") + '" placeholder="name@company.com" maxlength="120" autocomplete="off"><button type="button" class="btn small" data-co="oe" data-u="' + e(u.uid) + '">Save</button></div></div>';
    }).join("") + "</div>";
  }

  // ------------------------------------------------------------------ customer logins (EZ Management)

  function loadLogins() { C.lgBusy = true; return call("logins").then(function (r) { C.lgBusy = false; C.logins = r.list; C.lgCbm = r.cbm === true; C.lgD3 = r.d3 === true; C.lgMail = r.mail === true; C.lgQ = r.quote === true; C.lgErr = ""; A.refresh(); }, function (x) { C.lgBusy = false; C.logins = C.logins || []; C.lgErr = x.message; A.refresh(); }); }
  function loginRow(u) {
    return '<button type="button" class="item co-lg" data-co="lg" data-v="' + e(u.uid) + '"><div class="grow"><b>' + e(u.name) + "</b>" + (u.active ? "" : ' <span class="po-st bad">Off</span>') + '<div class="sub" style="margin:2px 0 0">' + e(u.email) + "</div><small>" + e(PERMS.filter(function (p) { return u.perms[p[0]] && (p[0] !== "d3" || d3Ok()); }).map(function (p) { return p[1]; }).join(" · ") || "Nothing ticked") + "</small></div><span>›</span></button>";
  }
  /** the customer's own page (warehouse.js): the logins of this company and "Add login" – EZ Management only */
  function custCard(c) {
    if (!owner()) return "";
    if (!C.logins && !C.lgBusy) loadLogins();
    var l = (C.logins || []).filter(function (u) { return u.customerId === c.id; });
    return '<div class="section-title"><h2>🔑 Customer login</h2>' + (c.active === false ? "" : '<button class="btn small primary" data-co="lg-new" data-cid="' + e(c.id) + '">+ Add login</button>') + "</div>" + (C.lgErr ? '<div class="banner bad">' + e(C.lgErr) + "</div>" : "") +
      (!C.logins ? '<div class="spinner"></div>' : l.length ? '<div class="card flush list">' + l.map(loginRow).join("") + "</div>" : C.lgErr ? "" : '<p class="sub" style="margin:0 0 12px">No login yet. With a login they see only their own goods and can place orders.</p>');
  }
  function viewLogins() {
    if (!owner()) return '<div class="card empty"><b>Only EZ Management</b></div>';
    if (!C.logins && !C.lgBusy) loadLogins();
    var by = {}, l = C.logins || [];
    l.forEach(function (u) { (by[u.customerId] = by[u.customerId] || []).push(u); });
    var ids = Object.keys(by).sort(function (a, b) { return by[a][0].customerName.localeCompare(by[b][0].customerName); });
    return back("#/co", "Customer orders") + '<div class="spread"><h1>Customer logins</h1><button class="btn primary" data-co="lg-new">+ Add login</button></div><p class="sub">Each login sees only its own company. One company can have several logins. Only EZ Management sees this page.</p>' + (C.lgErr ? '<div class="banner bad">' + e(C.lgErr) + "</div>" : "") +
      (!C.logins ? '<div class="spinner"></div>' : !l.length ? '<div class="card empty"><b>No customer logins yet</b></div>' : ids.map(function (c) {
        return '<div class="po-wt"><b>🏢 ' + e(by[c][0].customerName) + "</b><span>" + A.plural(by[c].length, "login") + '</span></div><div class="card flush list">' + by[c].map(function (u) {
          return loginRow(u);
        }).join("") + "</div>";
      }).join(""));
  }
  function permTicks(p) { return '<div class="co-perm">' + PERMS.map(function (x) { return '<label' + (x[0] === "d3" && !d3Ok() ? " hidden" : "") + '><input type="checkbox" data-p="' + x[0] + '"' + (p[x[0]] ? " checked" : "") + ((x[0] === "cbm" && C.logins && !C.lgCbm) || (x[0] === "d3" && !C.lgD3) || (x[0] === "quote" && !C.lgQ) ? " disabled" : "") + "> " + x[1] + "</label>"; }).join("") + "</div>" + (C.logins && !C.lgQ ? '<p class="sub" style="margin:6px 0 0">For "Get a quotation", first run EZ-server-update.bat once.</p>' : "") + (C.logins && !C.lgCbm ? '<p class="sub" style="margin:6px 0 0">To hide the CBM, first run EZ-server-update.bat once.</p>' : "") + (d3Ok() && C.logins ? '<p class="sub" style="margin:6px 0 0">' + (C.lgD3 ? "3D needs Stock now and Shelf locations too – they are ticked with it." : "For the 3D warehouse, first run EZ-server-update.bat once.") + "</p>" : ""); }
  /** the 3D tick shows only to people who may open the 3D warehouse themselves (a surprise until EZ Management opens it) */
  function d3Ok() { return !!(window.EZ3D && EZ3D.can()); }
  function readPerms(box) { var o = {}; box.querySelectorAll("[data-p]").forEach(function (i) { o[i.getAttribute("data-p")] = i.checked; }); return o; }
  function newPw() { var a = new Uint8Array(10), c = "abcdefghjkmnpqrstuvwxyz23456789", s = ""; crypto.getRandomValues(a); for (var i = 0; i < 10; i++) s += c.charAt(a[i] % c.length); return s; }
  function shareSheet(u, pw) {
    var t = "EZ Storage – your customer login\n\nOpen: " + (A.C.updateUrl || "") + "\nEmail: " + u.email + (pw ? "\nTemporary password: " + pw + "\n\nYou choose your own password the first time." : "\n\nYour email was changed. Your password is the same as before."), ph = String(u.phone || "").replace(/\D/g, "");
    if (ph.length === 8) ph = "965" + ph;
    A.sheet('<h2>✅ ' + (pw ? "Login ready" : "Email changed") + '</h2><p class="sub">Send it to <b>' + e(u.name) + "</b>." + (pw ? " The password is shown only now." : " The old email doesn't work any more.") + '</p><div class="card" style="white-space:pre-wrap;word-break:break-word" data-notr>' + e(t) + '</div><div class="btn-row" style="margin-top:12px"><button class="btn" id="co-cp">Copy</button><a class="btn good" target="_blank" rel="noopener" href="https://wa.me/' + e(ph) + "?text=" + encodeURIComponent(t) + '">WhatsApp</a></div><button class="btn block" style="margin-top:8px" data-close>Close</button>', function (box) {
      box.querySelector("#co-cp").onclick = function () { navigator.clipboard.writeText(t).then(function () { A.toast("Copied"); }, function () { A.toast("Press and hold the text to copy it"); }); };
    });
  }
  function loginSheet(u, cust) {
    if (!C.logins && !C.lgBusy) { loadLogins().then(function () { loginSheet(u, cust); }); return; } // the CBM tick needs to know if the server part is new enough
    var cs = (A.st.whCustomers || []).filter(function (c) { return c.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); }), p = u ? u.perms : { stock: true, notes: true, photos: true, expiry: true, order: true, cbm: true };
    if (p.cbm === undefined) p = Object.assign({}, p, { cbm: true });
    A.sheet("<h2>" + (u ? e(u.customerName) : "New customer login") + '</h2><div class="stack">' + (u ? '<p class="sub" style="margin:0">' + e(u.email) + (u.active ? "" : " · turned off") + "</p>" : cust ? '<p class="sub" style="margin:0">🏢 <b>' + e(cust.name) + '</b></p><input type="hidden" id="co-c" value="' + e(cust.id) + '">' : '<div class="field"><label for="co-c">Customer</label><select id="co-c"><option value="">Choose…</option>' + cs.map(function (c) { return '<option value="' + e(c.id) + '">' + e(c.name) + "</option>"; }).join("") + "</select></div>") +
      A.field("co-n", "Person's name", "text", u ? u.name : (cust && cust.contact) || "", 'maxlength="80"') + A.field("co-e", "Email (used to sign in)", "email", u ? u.email : (cust && cust.email) || "", 'autocomplete="off" maxlength="120"' + (u && !C.lgMail ? " readonly" : "")) + (u ? '<p class="sub" style="margin:-6px 0 0">' + (C.lgMail ? "To change it: delete the old email, type the new one, Save. The password stays the same." : "To change the email, first run EZ-server-update.bat once.") + "</p>" : "") + A.field("co-p", "Mobile (for WhatsApp)", "tel", u ? u.phone : (cust && cust.phone) || "", 'maxlength="30"') + '<div><div class="eyebrow">What this login sees</div>' + permTicks(p) + "</div>" +
      '<div class="banner bad co-msg" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="co-go">' + (u ? "Save" : "Make the login") + "</button></div>" +
      (u ? '<div class="btn-row"><button class="btn small" id="co-pw">🔑 New password</button><button class="btn small" id="co-off">' + (u.active ? "⏸ Turn off" : "▶ Turn on") + '</button><button class="btn small danger" id="co-del">🗑 Delete</button></div>' : "") + "</div>", function (box, close) {
      var g = function (n) { var i = box.querySelector("#f-" + n); return i ? i.value.trim() : ""; }, done = function (ok) { if (ok) loadLogins(); return ok; };
      var t3 = box.querySelector('[data-p="d3"]'), need = ["stock", "loc"].map(function (k) { return box.querySelector('[data-p="' + k + '"]'); });
      t3.addEventListener("change", function () { if (t3.checked) need.forEach(function (i) { i.checked = true; }); });
      need.forEach(function (i) { i.addEventListener("change", function () { if (!i.checked) t3.checked = false; }); });
      box.querySelector("#co-go").onclick = function () {
        if (u) {
          var ch = { uid: u.uid, name: g("co-n"), phone: g("co-p"), perms: readPerms(box) }, nm = g("co-e").toLowerCase();
          if (C.lgMail && nm !== u.email) ch.email = nm;
          return run(this, "loginSet", ch, "Saved", close).then(done).then(function (ok) { if (ok && ch.email) shareSheet({ name: ch.name, phone: ch.phone, email: nm }, ""); });
        }
        var pw = newPw(), d = { customerId: box.querySelector("#co-c").value, name: g("co-n"), email: g("co-e"), phone: g("co-p"), perms: readPerms(box), password: pw };
        run(this, "loginNew", d, "Login made", close).then(done).then(function (ok) { if (ok) shareSheet(d, pw); });
      };
      if (!u) return;
      box.querySelector("#co-pw").onclick = function () { var pw = newPw(); run(this, "loginPw", { uid: u.uid, password: pw }, "New password made", close).then(function (ok) { if (ok) shareSheet(u, pw); }); };
      box.querySelector("#co-off").onclick = function () { run(this, "loginSet", { uid: u.uid, active: !u.active }, u.active ? "Turned off" : "Turned on", close).then(done); };
      box.querySelector("#co-del").onclick = function () { if (this.getAttribute("data-sure")) run(this, "loginDel", { uid: u.uid }, "Login deleted", close).then(done); else { this.setAttribute("data-sure", "1"); this.textContent = "Tap again to delete"; } };
    });
  }

  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-co]");
    if (!b || !A || !A.st.user) return;
    var a = b.getAttribute("data-co"), v = b.getAttribute("data-v"), o = b.getAttribute("data-id") ? find(b.getAttribute("data-id")) : null;
    if (a === "tab") { C.tab = v; A.route(); }
    else if (a === "accept") acceptSheet(o);
    else if (a === "decline") reasonSheet(o, "decline", "Can't accept this order?", "Reason (the customer sees it)", "Send", "The customer sees the reason");
    else if (a === "cancel") reasonSheet(o, "cancel", "Cancel this order?", "Reason (the customer sees it)", "Cancel the order", "Order cancelled");
    else if (a === "back") reasonSheet(o, "back", "Send back to the team", "What must be corrected?", "↩ Send back", "Sent back to the team");
    else if (a === "fixed") askSheet(o, "fixed", "Is the goods note corrected?", "The supervisor will check it again.", "✅ Yes", "Sent to the supervisor");
    else if (a === "check") { var m = C.moves[o.moveId] || {}, ok = m.items && compare(o, m).ok; askSheet(o, "check", "Cross-check done?", ok ? "You counted the goods and they are the same as the note " + e(o.moveNo) + "." : "⚠ <b>The note is different from the order.</b> Go on only if this is correct and the customer knows.", "✔ Yes, checked", "Sent for final approval"); }
    else if (a === "approve") { var m2 = C.moves[o.moveId] || {}; askSheet(o, "approve", "Give the final approval?", (m2.items && !compare(o, m2).ok ? "⚠ <b>The note is different from the order.</b> " : "") + "Checked by " + e(o.checkedBy || "") + ". After this the goods can " + (o.type === "out" ? "leave the warehouse." : "be signed for."), "✅ Approve", "Approved"); }
    else if (a === "release") releaseSheet(o);
    else if (a === "lg-new") { var cid = b.getAttribute("data-cid"); loginSheet(null, cid ? (A.st.whCustomers || []).filter(function (c) { return c.id === cid; })[0] : null); }
    else if (a === "lg") loginSheet((C.logins || []).filter(function (u) { return u.uid === v; })[0]);
    else if (a === "oe") {
      var ou = b.getAttribute("data-u"), ov = document.getElementById("co-oe-" + ou).value.trim();
      if (ov && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ov)) { A.toast("The email doesn't look right"); return; }
      db().collection("users").doc(ou).update({ officeEmail: ov }).then(function () { A.toast("Office email saved"); }, function (x) { A.toast(A.S.friendly(x).message); });
    }
    else if (a === "who") {
      if (document.activeElement && document.activeElement.hasAttribute("data-keep")) document.activeElement.blur();
      var w = b.getAttribute("data-w"), uid = b.getAttribute("data-u"), s = JSON.parse(JSON.stringify(C.sup)), l = s[w] || []; s[w] = l.indexOf(uid) >= 0 ? l.filter(function (x) { return x !== uid; }) : l.concat([uid]);
      db().collection("settings").doc("custcfg").set({ sup: s, at: Date.now(), by: me().name || "" }).catch(function (x) { A.toast(A.S.friendly(x).message); });
    }
  });

  // ------------------------------------------------------------------ the team's Goods OUT: the ordered goods, taken from the stock shelf by shelf

  /** schedule.js makeNote: lines for the goods note from the ordered items (same batch, oldest received first) */
  function lines(o) {
    return EZInv.stockFor(o.customerId, o.warehouse).then(function (st) {
      var out = [];
      (o.items || []).forEach(function (it) {
        var per = Number(it.per) > 1 ? Number(it.per) : 0, want = small(it);
        st.filter(function (b) { return b.ik === it.ik && b.qty > 1e-9; }).sort(function (a, b) { return (a.first || "").localeCompare(b.first || "") || (a.loc || "").localeCompare(b.loc || ""); }).forEach(function (b) {
          var have = per ? Math.round(b.qty * per) : Math.floor(b.qty + 1e-6), t = Math.min(want, have);
          if (!(t > 0)) return;
          want -= t;
          out.push(Object.assign(EZWh.stkLine(b), { qty: per ? Math.floor(t / per) : t, loose: per ? t % per || "" : "" }));
        });
        if (want > 0) out.push({ desc: it.desc, pkg: it.pk || it.pkg, per: per || "", qty: per ? Math.floor(want / per) : want, loose: per ? want % per || "" : "", exp: it.exp || "" });
      });
      return out;
    });
  }
  /** 8.9.203 packing list files sent by the customer; tap = open (the server checks who may) */
  function files(id, l) {
    return '<div class="card stack">' + l.map(function (f) { return '<div class="spread"><span style="overflow-wrap:anywhere">📎 ' + e(f.name) + " <small>" + Math.max(1, Math.round((f.size || 0) / 1024)) + ' KB</small></span><button class="btn small" data-cofile="' + e(f.id) + '" data-id="' + e(id) + '">Open</button></div>'; }).join("") + "</div>";
  }
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-cofile]");
    if (!b || b.disabled) return;
    A = window.EZApp; b.disabled = true;
    A.S.callFn("custdesk", { op: "file", id: b.getAttribute("data-id"), fid: b.getAttribute("data-cofile") }).then(function (r) { b.disabled = false; A.openData(r.data, r.name); }, function (x) { b.disabled = false; A.toast(x.message); });
  });
  window.EZCustOrders = { top: function () { A = window.EZApp; return newBanner(); }, handles: handles, mineSup: mineSup, supIds: function (w) { return C.sup[w] || []; }, ui: { reason: reasonSheet, ask: askSheet, release: releaseSheet }, booked: booked, dt: dt, files: files, lines: lines, card: custCard, addLogin: function (cust) { if (owner()) loginSheet(null, cust); }, canLogin: function () { return !!A && owner(); } };

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      co: function (p) {
        A = window.EZApp;
        if (p[1] === "logins") return viewLogins();
        if (p[1] === "who") return viewWho();
        if (p[1] === "o") return viewOne(p[2]);
        return can() ? viewList() : '<div class="card empty"><b>Customer orders are for the office and the team</b></div>';
      }
    },
    menu: function () {
      A = window.EZApp;
      if (!owner() && !(C.list.length && can())) return [];
      return [{ href: "#/co", label: "Customer orders", icon: A.ICON.list || A.ICON.grid, note: "Orders from customers" + (owner() ? " · customer logins" : ""), badge: C.list.filter(function (o) { return todo(o) || watchNew(o); }).length || "" }];
    },
    bannersHigh: true,
    banners: function () {
      A = window.EZApp;
      var l = C.list.filter(function (o) { return todo(o) && o.status !== "new"; }); // new ones: top() on Home
      var sw = window.EZSched && EZSched.waitCard ? EZSched.waitCard() : ""; // 8.9.219 our own schedule jobs waiting for me
      if (!l.length) return sw;
      return sw + '<div class="card co-ban"><div class="spread"><b>🛒 Customer orders – waiting for you</b><a href="#/co">See all</a></div>' + l.slice(0, 4).map(function (o) { return '<a href="#/co/o/' + e(o.id) + '"><span><b>' + e(o.customerName) + "</b><small>" + (o.type === "out" ? "▲ OUT" : "▼ IN") + " · " + e(o.whName) + " · " + e(dt(o)) + "</small></span>" + chip(o) + "</a>"; }).join("") + (l.length > 4 ? "<p>+ " + (l.length - 4) + " more</p>" : "") + "</div>";
    },
    notify: function () { A = window.EZApp; var n = C.list.filter(todo).length, r = { todo: n ? [{ n: n, text: n > 1 ? "customer orders waiting for you" : "customer order waiting for you", href: "#/co" }] : [], events: [] }; var w = C.list.filter(watchNew).length; if (w) r.todo.push({ n: w, text: w > 1 ? "new customer orders not accepted yet" : "new customer order not accepted yet", href: "#/co" }); return r; },
    subscribe: function (st, add) {
      A = window.EZApp;
      (C.off || []).forEach(function (f) { f(); });
      Object.assign(C, { list: [], loaded: false, err: "", sup: {}, logins: null, moves: {}, off: [], tab: "todo" });
      add(db().collection("settings").doc("custcfg").onSnapshot(function (s) { C.sup = (s.exists && s.data().sup) || {}; A.refresh(); }, function () {}));
      add(db().collection("custorders").orderBy("at", "desc").limit(300).onSnapshot(function (s) { C.list = s.docs.map(function (d) { return Object.assign({}, d.data(), { id: d.id }); }); C.loaded = true; C.err = ""; A.refresh(); }, function (x) { C.loaded = true; C.err = x && x.code === "permission-denied" ? "The server needs the update first (EZ-server-update.bat)." : ""; A.refresh(); }));
      add(function () { (C.off || []).forEach(function (f) { f(); }); C.off = []; C.moves = {}; });
    }
  });
})();
