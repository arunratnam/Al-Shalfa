/*
 * 8.9.18 Maintenance (owner: "any kind of maintenance work to do or report, follow it and re-confirm it is done or not, at all our
 * facilities, including the staff accommodation"). More → "🛠️ Maintenance" (#/mt) for every active person.
 *
 * mtjobs/{id}: no MT-YYYY-NNNN (expcounters/mt-YYYY), place (warehouse id | "office" | "accom" | "other"), placeName, area, cat, prio
 *   normal | urgent, title, desc, photoIds (mtphotos), status open → assigned → working → done (fixed, waiting for the check) → closed
 *   (confirmed) | cancelled; "Not fixed" sends a done job back to assigned (reopened +1). reportedByUid / reportedBy / at,
 *   assignUid / assignName (app person) or vendor (outside company), due, assignedBy / assignedByUid / assignedAt, startedAt,
 *   doneAt / doneBy / doneByUid / doneNote / donePhotoIds / cost, confirmedAt / confirmedBy / confirmedByUid / confirmNote, history [{at, by, what}].
 * Who: everyone reports and sees all jobs; the office (supervisor+) assigns, changes, cancels; the assigned person starts / marks fixed;
 * the reporter or the office (not the person who fixed it) confirms or says "Not fixed".
 * mtphotos/{id}: {data, ownerUid, createdAt} – readable by every active person so the worker sees the reporter's photos.
 * 8.9.19 (owner: "any financial thing has to be my side" – every cost, only he sees KD, approval only, no payment record):
 * "💰 Needs money" (assigned person or office) → mtcost/{id} {jobId, jobNo, title, placeName, amount, forWhat, note, photos [≤ 2 data URLs], by, byUid, at,
 *   status waiting | approved | rejected, decidedAt, reason} – read / decide only by the main owner (rules isMainOwner()). The job itself carries no KD, only
 *   money "" | waiting | approved | rejected (+ moneyNote); while waiting the work can't start / be marked fixed. The owner's app writes settings/appcfg.mtOwner
 *   (its uid) so the request pings reach only him.
 */
(function () {
  "use strict";

  var A;
  var T = { list: [], loaded: false, tab: "open", place: "all", q: "", ph: [], phCache: {}, costs: [], mtOwner: "", qph: [] };
  var FOR = ["Parts / materials", "Outside company / labour", "Tools / equipment", "Other"];
  var MAXPH = 6;
  var CATS = [["elec", "⚡ Electrical"], ["plumb", "🚰 Plumbing / water"], ["ac", "❄️ AC / cooling"], ["door", "🚪 Doors / shutters / locks"],
    ["rack", "🗄️ Racks / shelves"], ["equip", "🚜 Forklift / equipment"], ["civil", "🧱 Building / roof / floor"], ["clean", "🧹 Cleaning / pest control"],
    ["fire", "🧯 Fire safety"], ["it", "📹 CCTV / IT / network"], ["furn", "🛏️ Furniture / appliances"], ["other", "🔧 Other"]];
  var ST = { open: ["New", "warn"], assigned: ["Assigned", "info"], working: ["In progress", "info"], done: ["Fixed – check it", "warn"], closed: ["✓ Done", "good"], cancelled: ["Cancelled", ""] };

  function e(s) { return A.esc(s); }
  function db() { return A.S.db(); }
  function user() { return A.st.user || {}; }
  function me() { return user().uid; }
  function can() { return !!(A && A.st.user && !user().pending && user().active !== false); }
  function office() { return A.isOffice(); }
  function catName(k) { var c = CATS.filter(function (x) { return x[0] === k; })[0]; return c ? c[1] : "🔧 Other"; }
  function places() {
    return (A.tcfg().warehouses || []).map(function (w) { return [w.id, "🏢 " + w.name]; })
      .concat([["accom", "🏠 Staff accommodation"], ["office", "🏬 Office"], ["other", "📍 Other place"]]);
  }
  function placeLabel(j) { return j.placeName || (places().filter(function (p) { return p[0] === j.place; })[0] || ["", j.place || ""])[1].replace(/^\S+\s/, ""); }
  function job(id) { return T.list.filter(function (j) { return j.id === id; })[0] || null; }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function addDays(n) { var d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function live(j) { return ["open", "assigned", "working"].indexOf(j.status) >= 0; }
  function overdue(j) { return live(j) && j.due && j.due < A.today(); }
  function isWorker(j) { return j.assignUid && j.assignUid === me(); }
  function canWork(j) { return isWorker(j) || (office() && (!j.assignUid || j.vendor)); }
  function owner() { return !!(A.isMainOwner && A.isMainOwner()); }
  function canAsk(j) { return live(j) && j.money !== "waiting" && (canWork(j) || office()); }
  function costsOf(j) { return T.costs.filter(function (c) { return c.jobId === j.id; }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); }); }
  function waitingMoney() { return T.list.filter(function (j) { return j.money === "waiting" && live(j); }); }
  function kd(x) { return (Number(x) || 0).toFixed(3); }
  function moneyChip(j) {
    return j.money === "waiting" ? '<span class="status warn">💰 Waiting for owner</span>' : j.money === "approved" ? '<span class="status good">💰 Approved</span>' :
      j.money === "rejected" ? '<span class="status bad">💰 Not approved</span>' : "";
  }
  function canCheck(j) { return j.status === "done" && (j.reportedByUid === me() || office()) && j.doneByUid !== me(); }
  function hist(j, what) { return (j.history || []).concat([{ at: Date.now(), by: user().name || "", what: what }]); }
  function errText(er) {
    if (er && /permission/i.test((er.code || "") + " " + (er.message || ""))) return "Firebase refused this – the new rules for Maintenance are not published yet. Tell the owner.";
    return A.S.friendly(er).message;
  }
  function chip(j) { var s = ST[j.status] || ["", ""]; return '<span class="status ' + s[1] + '">' + e(s[0]) + "</span>"; }
  function whoFix(j) { return j.vendor ? "🏗️ " + j.vendor : j.assignName ? "👷 " + j.assignName : "Not assigned yet"; }

  // ------------------------------------------------------------------ lists

  function counts() {
    var c = { open: 0, check: 0, mine: 0, over: 0 };
    T.list.forEach(function (j) {
      if (live(j)) c.open++;
      if (overdue(j)) c.over++;
      if (canCheck(j)) c.check++;
      if (live(j) && isWorker(j)) c.mine++;
    });
    c.money = owner() ? waitingMoney().length : 0;
    return c;
  }
  function filtered() {
    var q = String(T.q || "").toLowerCase().trim();
    return T.list.filter(function (j) {
      if (T.place !== "all" && j.place !== T.place) return false;
      if (T.tab === "open" && !live(j)) return false;
      if (T.tab === "check" && j.status !== "done") return false;
      if (T.tab === "money" && !(j.money === "waiting" && live(j))) return false;
      if (T.tab === "mine" && !(isWorker(j) || j.reportedByUid === me())) return false;
      if (T.tab === "closed" && j.status !== "closed" && j.status !== "cancelled") return false;
      if (q && [j.no, j.title, j.desc, j.area, placeLabel(j), catName(j.cat), j.assignName, j.vendor, j.reportedBy].join(" ").toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) {
      var u = function (j) { return (j.prio === "urgent" && live(j) ? 0 : 1) * 10 + (overdue(j) ? 0 : 1); };
      return u(a) - u(b) || (b.at || 0) - (a.at || 0);
    });
  }
  function row(j) {
    return '<a class="item mt-row' + (j.prio === "urgent" && live(j) ? " urgent" : "") + '" href="#/mt/j/' + e(j.id) + '"><div class="main"><div class="t">' +
      (j.prio === "urgent" ? "🚨 " : "") + e(j.title || catName(j.cat)) + '</div><div class="s">' + e(j.no || "") + " · " + e(placeLabel(j)) + (j.area ? " · " + e(j.area) : "") + " · " + e(catName(j.cat)) + "</div>" +
      '<div class="s">' + e(whoFix(j)) + (j.due && live(j) ? " · due " + e(A.fmtDate(j.due)) : "") + (overdue(j) ? ' <b class="warnline">· overdue</b>' : "") + (j.reopened ? " · ↩ reopened " + j.reopened + "×" : "") + "</div></div>" +
      '<div class="amt">' + chip(j) + (j.money ? "<br>" + moneyChip(j) : "") + "</div></a>";
  }
  function viewMain() {
    if (!can()) return '<div class="card empty"><b>Maintenance</b>Sign in to report or follow maintenance work.</div>';
    var c = counts(), list = filtered();
    var tabs = (c.money ? [["money", "💰 Approve (" + c.money + ")"]] : []).concat([["open", "🔧 Open" + (c.open ? " (" + c.open + ")" : "")], ["check", "✅ To check" + (c.check ? " (" + c.check + ")" : "")], ["mine", "👤 Mine"], ["closed", "✓ Done"], ["all", "All"]]);
    var mk = A.today().slice(0, 7), apprMonth = owner() ? T.costs.filter(function (x) { return x.status === "approved" && x.decidedAt && (A.dateOf ? A.dateOf(x.decidedAt) : "").slice(0, 7) === mk; }) : [];
    return '<div class="mt-hero"><div><div class="mt-hero-t">🛠️ Maintenance</div><div class="mt-hero-s">Report any problem at the warehouses, office or staff accommodation – follow it until it is checked and done.</div></div>' +
      '<a class="btn mt-add" href="#/mt/new">+ Report a problem</a></div>' +
      '<div class="kpis" style="margin:12px 0">' + A.kpi("Open", c.open, "", "not fixed yet") + A.kpi("Overdue", c.over, "", "past the due date") +
      A.kpi("To check", c.check, "", "fixed – confirm") + A.kpi("For me", c.mine, "", "jobs to do") + "</div>" +
      (c.money ? '<div class="banner bad banner-link" data-mt-tab="money">💰 ' + c.money + (c.money > 1 ? " jobs need" : " job needs") + " your money approval →</div>" : "") +
      (owner() ? '<p class="sub" style="margin:0 0 10px">🔒 Only you: approved this month <b>' + kd(apprMonth.reduce(function (a, x) { return a + (Number(x.amount) || 0); }, 0)) + " KD</b> (" + apprMonth.length + (apprMonth.length === 1 ? " cost" : " costs") + ")</p>" : "") +
      (c.check ? '<div class="banner warn banner-link" data-mt-tab="check">✅ ' + c.check + (c.check > 1 ? " jobs say" : " job says") + " fixed – please check and confirm →</div>" : "") +
      '<div class="chips" style="margin-bottom:10px">' + tabs.map(function (t) { return '<button class="chip' + (T.tab === t[0] ? " on" : "") + '" data-mt-tab="' + t[0] + '">' + t[1] + "</button>"; }).join("") + "</div>" +
      '<div class="grid2 wh-filters" style="margin-bottom:12px"><select data-mt-place aria-label="Place"><option value="all">All places</option>' +
      places().map(function (p) { return '<option value="' + e(p[0]) + '"' + (T.place === p[0] ? " selected" : "") + ">" + e(p[1]) + "</option>"; }).join("") + "</select>" +
      '<input type="search" data-mt-q placeholder="Search job, place, worker…" value="' + e(T.q) + '"></div>' +
      (office() ? '<div class="btn-row" style="margin-bottom:12px"><button class="btn small" data-mt="xlsx">⬇ Excel</button>' + (A.canShare() ? '<button class="btn small" data-mt="share">Share list</button>' : "") + "</div>" : "") +
      (!T.loaded ? '<div class="card empty"><b>Loading…</b></div>' : list.length ? '<div class="card flush list">' + list.map(row).join("") + "</div>" :
        '<div class="card empty"><b>Nothing here</b>' + (T.tab === "open" ? "No open maintenance work. Tap + Report a problem when something needs fixing." : "") + "</div>");
  }

  // ------------------------------------------------------------------ report form

  function viewForm(id) {
    var j = id ? job(id) : null;
    if (id && !j) return back("#/mt", "Maintenance") + '<div class="card empty"><b>Not found</b></div>';
    if (j && !(office() || (j.reportedByUid === me() && j.status === "open"))) return back("#/mt/j/" + e(id), j.no) + '<div class="card empty"><b>Only the office changes a job after it is assigned.</b></div>';
    j = j || { prio: "normal", place: "", cat: "" };
    if (!id) T.ph = [];
    return back(id ? "#/mt/j/" + e(id) : "#/mt", id ? j.no : "Maintenance") + "<h1>" + (id ? "Change " + e(j.no) : "Report a problem") + '</h1><p class="sub">What needs fixing and where. Add a photo – it helps the person who fixes it.</p>' +
      '<form id="mt-form" class="stack" novalidate' + (id ? ' data-id="' + e(id) + '"' : "") + '><div class="card stack">' +
      '<div class="field"><label>Where</label><div class="mt-chips">' + places().map(function (p) {
        return '<label class="mt-pick"><input type="radio" name="place" value="' + e(p[0]) + '"' + (j.place === p[0] ? " checked" : "") + "><span>" + e(p[1]) + "</span></label>"; }).join("") + "</div></div>" +
      '<div class="field" data-mt-other' + (j.place === "other" ? "" : " hidden") + '><label for="f-placeName">Which place</label><input id="f-placeName" name="placeName" value="' + e(j.place === "other" ? j.placeName || "" : "") + '" placeholder="e.g. Jleeb accommodation, Fahaheel site"></div>' +
      A.field("area", "Exact spot (room, door, rack…)", "text", j.area || "", 'placeholder="e.g. Room 12 bathroom, Shutter 3, Rack B-04"') +
      '<div class="field"><label>What kind</label><div class="mt-chips">' + CATS.map(function (c) {
        return '<label class="mt-pick"><input type="radio" name="cat" value="' + c[0] + '"' + (j.cat === c[0] ? " checked" : "") + "><span>" + e(c[1]) + "</span></label>"; }).join("") + "</div></div>" +
      A.field("title", "Short title", "text", j.title || "", 'placeholder="e.g. AC not cooling, water leak under the sink" maxlength="80"') +
      '<div class="field"><label for="f-desc">Details (optional)</label><textarea id="f-desc" name="desc" placeholder="What happened, since when, is it dangerous…">' + e(j.desc || "") + "</textarea></div>" +
      '<div class="field"><label>How urgent</label><div class="mt-chips"><label class="mt-pick"><input type="radio" name="prio" value="normal"' + (j.prio !== "urgent" ? " checked" : "") + "><span>Normal</span></label>" +
      '<label class="mt-pick urgent"><input type="radio" name="prio" value="urgent"' + (j.prio === "urgent" ? " checked" : "") + "><span>🚨 Urgent – stops work / unsafe</span></label></div></div>" +
      (!id ? '<div class="stack"><div class="eyebrow">Photos (up to ' + MAXPH + ")</div><div class=\"wh-photos\" id=\"mt-ph\"></div>" +
        '<div class="row"><label class="btn small primary">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-mt-file hidden></label>' +
        '<label class="btn small">Choose<input type="file" accept="image/*" multiple data-mt-file hidden></label></div></div>' : "") +
      '</div><div id="mt-msg" class="banner bad" hidden></div>' +
      '<div class="sticky-actions"><a class="btn" href="' + (id ? "#/mt/j/" + e(id) : "#/mt") + '">Cancel</a><button class="btn primary" type="submit">' + (id ? "Save changes" : "Send report") + "</button></div></form>";
  }
  function phDraw() {
    var box = document.getElementById("mt-ph");
    if (!box) return;
    box.innerHTML = T.ph.map(function (d, i) { return '<div class="wh-ph"><img alt="Photo" src="' + d + '"><button type="button" class="wh-ph-x" data-mt="ph-x" data-i="' + i + '" aria-label="Remove photo">×</button></div>'; }).join("");
  }
  function upPhotos(list) {
    var ids = [];
    return list.reduce(function (ch, d) {
      return ch.then(function () {
        var ref = db().collection("mtphotos").doc();
        return ref.set({ data: d, ownerUid: me(), createdAt: Date.now() }).then(function () { T.phCache[ref.id] = d; ids.push(ref.id); });
      });
    }, Promise.resolve()).then(function () { return ids; });
  }
  function saveForm(f) {
    var msg = document.getElementById("mt-msg"), btn = f.querySelector("button[type=submit]"), v = {};
    new FormData(f).forEach(function (val, k) { v[k] = String(val).trim(); });
    var bad = [];
    if (!v.place) bad.push("where");
    if (v.place === "other" && !v.placeName) bad.push("which place");
    if (!v.cat) bad.push("what kind");
    if (!v.title) bad.push("a short title");
    if (bad.length) { msg.hidden = false; msg.textContent = "Please add: " + bad.join(", ") + "."; return; }
    msg.hidden = true;
    var pl = places().filter(function (p) { return p[0] === v.place; })[0];
    var data = { place: v.place, placeName: v.place === "other" ? v.placeName : (pl ? pl[1].replace(/^\S+\s/, "") : v.place), area: v.area || "", cat: v.cat,
      title: v.title, desc: v.desc || "", prio: v.prio === "urgent" ? "urgent" : "normal" };
    var id = f.getAttribute("data-id");
    btn.disabled = true; btn.textContent = "Saving…";
    if (id) {
      var j = job(id);
      return db().collection("mtjobs").doc(id).update(Object.assign(data, { updatedAt: Date.now(), history: hist(j, "Details changed") }))
        .then(function () { A.toast("Saved"); location.hash = "#/mt/j/" + id; })
        .catch(function (er) { btn.disabled = false; btn.textContent = "Save changes"; msg.hidden = false; msg.textContent = errText(er); });
    }
    var ref = db().collection("mtjobs").doc(), year = A.today().slice(0, 4);
    upPhotos(T.ph).then(function (ids) {
      Object.assign(data, { photoIds: ids, status: "open", reportedByUid: me(), reportedBy: user().name || "", at: Date.now(), reopened: 0,
        history: [{ at: Date.now(), by: user().name || "", what: "Reported" }] });
      return A.S.nextNo("expcounters", "mt-" + year, "MT", year, ref, data);
    }).then(function (no) {
      T.ph = [];
      A.ping(["_office"], { title: (data.prio === "urgent" ? "🚨 Urgent maintenance: " : "🛠️ Maintenance: ") + data.title, body: no + " · " + data.placeName + (data.area ? " · " + data.area : "") + " · by " + (user().name || ""), href: "#/mt/j/" + ref.id, prio: data.prio === "urgent" ? "high" : "" });
      A.toast("Sent as " + no + " – the office is told");
      location.hash = "#/mt/j/" + ref.id;
    }).catch(function (er) { btn.disabled = false; btn.textContent = "Send report"; msg.hidden = false; msg.textContent = errText(er); });
  }

  // ------------------------------------------------------------------ one job

  function photoRow(ids) {
    return (ids || []).length ? '<div class="wh-photos view">' + ids.map(function (id) { return '<div class="wh-ph"><img alt="Photo" data-mtph="' + e(id) + '"' + (T.phCache[id] ? ' src="' + T.phCache[id] + '"' : "") + "></div>"; }).join("") + "</div>" : "";
  }
  function steps(j) {
    var s = ["open", "assigned", "working", "done", "closed"], at = s.indexOf(j.status);
    var names = ["Reported", "Assigned", "Working", "Fixed", "Checked ✓"];
    return '<div class="mt-steps">' + s.map(function (x, i) { return '<div class="mt-step' + (i < at ? " past" : i === at ? " now" : "") + '"><i></i><span>' + names[i] + "</span></div>"; }).join("") + "</div>";
  }
  function viewJob(id) {
    var j = job(id);
    if (!j) return back("#/mt", "Maintenance") + '<div class="card empty"><b>' + (T.loaded ? "Not found" : "Loading…") + "</b></div>";
    var kv = function (k, val) { return "<div><span>" + e(k) + "</span><b>" + (val || "—") + "</b></div>"; };
    var acts = [];
    if (office() && live(j)) acts.push('<button class="btn' + (j.status === "open" ? " primary" : "") + '" data-mt="assign" data-id="' + e(j.id) + '">👷 ' + (j.status === "open" ? "Assign" : "Change who / due") + "</button>");
    var hold = j.money === "waiting";
    if (canWork(j) && j.status === "assigned" && !hold) acts.push('<button class="btn primary" data-mt="start" data-id="' + e(j.id) + '">▶ Start work</button>');
    if (canWork(j) && (j.status === "assigned" || j.status === "working") && !hold) acts.push('<button class="btn primary" data-mt="fixed" data-id="' + e(j.id) + '">✅ Mark as fixed</button>');
    if (canAsk(j)) acts.push('<button class="btn" data-mt="money" data-id="' + e(j.id) + '">💰 Needs money</button>');
    if (canCheck(j)) acts.push('<button class="btn primary" data-mt="ok" data-id="' + e(j.id) + '">👍 Yes, it is fixed</button><button class="btn bad" data-mt="notok" data-id="' + e(j.id) + '">↩ Not fixed</button>');
    if (office() && live(j)) acts.push('<button class="btn" data-mt="cancel" data-id="' + e(j.id) + '">Cancel job</button>');
    if (office() && (j.status === "closed" || j.status === "cancelled")) acts.push('<button class="btn" data-mt="reopen" data-id="' + e(j.id) + '">↺ Open again</button>');
    if ((office() || (j.reportedByUid === me() && j.status === "open")) && live(j)) acts.push('<a class="btn" href="#/mt/edit/' + e(j.id) + '">Edit</a>');
    acts.push('<button class="btn" data-mt="wa" data-id="' + e(j.id) + '">Share on WhatsApp</button>');
    var wait = j.status === "done" ? (canCheck(j) ? '<div class="banner warn">✅ ' + e(j.doneBy || "") + " says this is fixed. Please go and check it, then confirm below.</div>" :
      '<div class="banner info">✅ Marked fixed – waiting for ' + e(j.reportedBy || "the reporter") + " or the office to check it.</div>") : "";
    var mon = hold ? '<div class="banner warn">💰 A cost was sent to the owner for approval – the work waits until he approves.</div>' :
      j.money === "rejected" ? '<div class="banner bad">💰 The owner did not approve the cost' + (j.moneyNote ? ": " + e(j.moneyNote) : "") + ". Ask again with a new cost, or go on without it.</div>" :
      j.money === "approved" ? '<div class="banner good">💰 The owner approved the cost – go ahead.</div>' : "";
    return back("#/mt", "Maintenance") + '<div class="spread"><h1>' + (j.prio === "urgent" ? "🚨 " : "") + e(j.title || "") + "</h1>" + chip(j) + "</div>" +
      '<p class="sub">' + e(j.no || "") + " · " + e(placeLabel(j)) + (j.area ? " · " + e(j.area) : "") + " · " + e(catName(j.cat)) + "</p>" + steps(j) + wait +
      mon + (owner() ? ownerCosts(j) : "") +
      (overdue(j) ? '<div class="banner bad">⏰ Overdue – it was due ' + e(A.fmtDate(j.due)) + ".</div>" : "") +
      '<div class="btn-row" style="margin:12px 0">' + acts.join("") + "</div>" +
      '<div class="card"><div class="kv">' + kv("Place", e(placeLabel(j))) + kv("Exact spot", e(j.area || "")) + kv("Kind", e(catName(j.cat))) + kv("Urgent", j.prio === "urgent" ? "🚨 Yes" : "No") +
      kv("Reported by", e(j.reportedBy || "") + " · " + e(A.fmtDate(A.dateOf ? A.dateOf(j.at) : "")) ) + kv("Fixed by", e(whoFix(j))) + kv("Due", j.due ? e(A.fmtDate(j.due)) : "") +
      (j.cost && owner() ? kv("Cost (old)", kd(j.cost) + " KD") : "") + (j.reopened ? kv("Sent back", j.reopened + "×") : "") + "</div></div>" +
      (j.desc ? '<div class="section-title"><h2>Details</h2></div><div class="card" style="white-space:pre-wrap">' + e(j.desc) + "</div>" : "") +
      ((j.photoIds || []).length ? '<div class="section-title"><h2>Photos of the problem</h2></div><div class="card">' + photoRow(j.photoIds) + "</div>" : "") +
      (j.doneAt ? '<div class="section-title"><h2>Work done</h2></div><div class="card stack"><div><b>' + e(j.doneBy || "") + "</b> · " + e(new Date(j.doneAt).toLocaleString()) + "</div>" +
        (j.doneNote ? '<div style="white-space:pre-wrap">' + e(j.doneNote) + "</div>" : "") + photoRow(j.donePhotoIds) + "</div>" : "") +
      (j.confirmedAt ? '<div class="section-title"><h2>Checked</h2></div><div class="card">👍 ' + e(j.confirmedBy || "") + " · " + e(new Date(j.confirmedAt).toLocaleString()) + (j.confirmNote ? "<br>" + e(j.confirmNote) : "") + "</div>" : "") +
      '<div class="section-title"><h2>History</h2></div><div class="card flush list">' + (j.history || []).slice().reverse().map(function (h) {
        return '<div class="item"><div class="main"><div class="t">' + e(h.what) + '</div><div class="s">' + e(h.by || "") + " · " + e(new Date(h.at).toLocaleString()) + "</div></div></div>"; }).join("") + "</div>" +
      (A.isAdmin() ? '<button class="btn bad block" style="margin-top:12px" data-mt="del" data-id="' + e(j.id) + '">Delete job</button>' : "");
  }

  // ------------------------------------------------------------------ actions

  function upd(j, data, what, okMsg) {
    data.updatedAt = Date.now();
    data.history = hist(j, what);
    return db().collection("mtjobs").doc(j.id).update(data).then(function () { Object.assign(j, data); A.toast(okMsg || "Saved"); A.route(); })
      .catch(function (er) { A.toast(errText(er), 6000); throw er; });
  }
  function people() {
    return (A.st.users || []).filter(function (u) { return !u.pending && u.active !== false && u.name; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
  }
  function assignSheet(j) {
    var ps = people(), due = j.due || addDays(j.prio === "urgent" ? 0 : 3);
    A.sheet('<h2 style="margin:0 0 4px">👷 Who fixes it</h2><p class="sub" style="margin:0 0 10px">' + e(j.no) + " · " + e(j.title) + "</p>" +
      '<div class="field"><label>Our staff</label><select id="mt-who"><option value="">— Outside company / contractor —</option>' + ps.map(function (u) {
        return '<option value="' + e(u.uid) + '"' + (j.assignUid === u.uid ? " selected" : "") + ">" + e(u.name) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field" id="mt-vend-f"' + (j.assignUid ? " hidden" : "") + '><label>Company / person name</label><input id="mt-vend" value="' + e(j.vendor || "") + '" placeholder="e.g. Al Noor AC Services"></div>' +
      '<div class="field"><label>Fix by</label><input type="date" id="mt-due" value="' + e(due) + '" min="' + e(A.today()) + '"></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="mt-go">Assign</button></div>', function (box, close) {
      var who = box.querySelector("#mt-who");
      who.onchange = function () { box.querySelector("#mt-vend-f").hidden = !!who.value; };
      box.querySelector("#mt-go").onclick = function () {
        var uid = who.value, u = ps.filter(function (x) { return x.uid === uid; })[0], vend = box.querySelector("#mt-vend").value.trim(), d = box.querySelector("#mt-due").value;
        if (!uid && !vend) { A.toast("Choose a person or type the company name."); return; }
        if (!d) { A.toast("Choose the date to fix it by."); return; }
        close();
        var name = u ? u.name : vend;
        upd(j, { status: j.status === "open" ? "assigned" : j.status, assignUid: uid || "", assignName: u ? u.name : "", vendor: uid ? "" : vend, due: d,
          assignedBy: user().name || "", assignedByUid: me(), assignedAt: Date.now() }, "Assigned to " + name + " · fix by " + A.fmtDate(d), "Assigned to " + name).then(function () {
          if (uid && uid !== me()) A.ping([uid], { title: "🛠️ Maintenance for you: " + j.title, body: j.no + " · " + placeLabel(j) + (j.area ? " · " + j.area : "") + " · fix by " + A.fmtDate(d), href: "#/mt/j/" + j.id, prio: j.prio === "urgent" ? "high" : "" });
        }).catch(function () {});
      };
    });
  }
  function fixedSheet(j) {
    T.ph = [];
    A.sheet('<h2 style="margin:0 0 4px">✅ Mark as fixed</h2><p class="sub" style="margin:0 0 10px">' + e(j.no) + " · " + e(j.title) + " – " + e(j.reportedBy || "the reporter") + " will be asked to check it.</p>" +
      '<div class="field"><label>What was done</label><textarea id="mt-note" placeholder="e.g. Changed the capacitor, AC cooling again"></textarea></div>' +
      '<div class="eyebrow">Photo after the work</div><div class="wh-photos" id="mt-ph"></div>' +
      '<div class="row" style="margin-bottom:10px"><label class="btn small primary">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-mt-file hidden></label>' +
      '<label class="btn small">Choose<input type="file" accept="image/*" multiple data-mt-file hidden></label></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="mt-go">Send – fixed</button></div>', function (box, close) {
      phDraw();
      box.querySelector("#mt-go").onclick = function () {
        var note = box.querySelector("#mt-note").value.trim();
        if (!note && !T.ph.length) { A.toast("Write what was done or add a photo."); return; }
        var b = box.querySelector("#mt-go"); b.disabled = true; b.textContent = "Sending…";
        upPhotos(T.ph).then(function (ids) {
          close();
          var d = { status: "done", doneAt: Date.now(), doneBy: user().name || "", doneByUid: me(), doneNote: note, donePhotoIds: ids };
          return upd(j, d, "Marked fixed" + (note ? ": " + note : ""), "Sent – waiting for the check");
        }).then(function () {
          var to = [j.reportedByUid, j.assignedByUid].filter(function (x, i, a) { return x && x !== me() && a.indexOf(x) === i; });
          A.ping(to.length ? to : ["_office"], { title: "✅ Fixed – please check: " + j.title, body: j.no + " · " + placeLabel(j) + " · by " + (user().name || ""), href: "#/mt/j/" + j.id });
        }).catch(function (er) { b.disabled = false; b.textContent = "Send – fixed"; A.toast(errText(er), 6000); });
      };
    });
  }
  function checkSheet(j, ok) {
    A.sheet('<h2 style="margin:0 0 4px">' + (ok ? "👍 Fixed – close the job" : "↩ Not fixed – send it back") + '</h2><p class="sub" style="margin:0 0 10px">' + e(j.no) + " · " + e(j.title) + "</p>" +
      '<div class="field"><label>' + (ok ? "Note (optional)" : "What is still wrong") + '</label><textarea id="mt-note"></textarea></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn ' + (ok ? "primary" : "bad") + '" id="mt-go">' + (ok ? "Confirm – done" : "Send back") + "</button></div>", function (box, close) {
      box.querySelector("#mt-go").onclick = function () {
        var note = box.querySelector("#mt-note").value.trim();
        if (!ok && !note) { A.toast("Write what is still wrong."); return; }
        close();
        var data = ok ? { status: "closed", confirmedAt: Date.now(), confirmedBy: user().name || "", confirmedByUid: me(), confirmNote: note }
          : { status: "assigned", reopened: (j.reopened || 0) + 1, doneAt: null, confirmNote: note };
        upd(j, data, ok ? "Checked – fixed ✓" + (note ? ": " + note : "") : "Not fixed – sent back: " + note, ok ? "Closed – thank you" : "Sent back to " + (j.assignName || j.vendor || "the office")).then(function () {
          var to = [j.doneByUid, j.assignUid, j.assignedByUid].filter(function (x, i, a) { return x && x !== me() && a.indexOf(x) === i; });
          if (!ok && !to.length) to = ["_office"];
          if (to.length) A.ping(to, { title: ok ? "👍 Confirmed fixed: " + j.title : "↩ Not fixed: " + j.title, body: j.no + " · " + (note || "") + " · " + (user().name || ""), href: "#/mt/j/" + j.id, prio: ok ? "" : "high" });
        }).catch(function () {});
      };
    });
  }
  /** 8.9.19: ask the owner for money – KD goes only to mtcost (owner-only), the job just says "waiting". */
  function moneySheet(j) {
    T.qph = [];
    A.sheet('<h2 style="margin:0 0 4px">💰 Needs money</h2><p class="sub" style="margin:0 0 10px">' + e(j.no) + " · " + e(j.title) + " – goes to the owner for approval. Only the owner sees the amount; the work waits until he approves.</p>" +
      '<div class="field"><label>Amount KD</label><input id="mt-kd" type="number" inputmode="decimal" min="0" step="0.001" placeholder="e.g. 45.000"></div>' +
      '<div class="field"><label>For</label><select id="mt-for" data-nosearch>' + FOR.map(function (f) { return "<option>" + e(f) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label>Details (what, which shop / company)</label><textarea id="mt-mnote" placeholder="e.g. New AC compressor from Al Ghanim, fitting included"></textarea></div>' +
      '<div class="eyebrow">Quotation / bill photo (up to 2)</div><div class="wh-photos" id="mt-qph"></div>' +
      '<div class="row" style="margin-bottom:10px"><label class="btn small">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-mt-qfile hidden></label>' +
      '<label class="btn small">Choose<input type="file" accept="image/*" data-mt-qfile hidden></label></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="mt-go">Send to the owner</button></div>', function (box, close) {
      qDraw();
      box.querySelector("#mt-go").onclick = function () {
        var amt = Number(box.querySelector("#mt-kd").value), forWhat = box.querySelector("#mt-for").value, note = box.querySelector("#mt-mnote").value.trim();
        if (!(amt > 0)) { A.toast("Type the amount in KD."); return; }
        if (!note) { A.toast("Write what the money is for."); return; }
        var b = box.querySelector("#mt-go"); b.disabled = true; b.textContent = "Sending…";
        var ref = db().collection("mtcost").doc();
        ref.set({ jobId: j.id, jobNo: j.no || "", title: j.title || "", placeName: placeLabel(j), amount: Math.round(amt * 1000) / 1000, forWhat: forWhat, note: note,
          photos: T.qph.slice(), by: user().name || "", byUid: me(), at: Date.now(), status: "waiting" }).then(function () {
          close();
          return upd(j, { money: "waiting", moneyNote: "", moneyAt: Date.now() }, "💰 Cost sent to the owner for approval", "Sent to the owner – the work waits for his OK");
        }).then(function () {
          T.qph = [];
          if (T.mtOwner && T.mtOwner !== me()) A.ping([T.mtOwner], { title: "💰 Approve " + kd(amt) + " KD: " + j.title, body: j.no + " · " + placeLabel(j) + " · " + forWhat + " · " + note + " · asked by " + (user().name || ""), href: "#/mt/j/" + j.id, prio: "high" });
        }).catch(function (er) { b.disabled = false; b.textContent = "Send to the owner"; A.toast(errText(er), 6000); });
      };
    });
  }
  function qDraw() {
    var box = document.getElementById("mt-qph");
    if (box) box.innerHTML = T.qph.map(function (d, i) { return '<div class="wh-ph"><img alt="Quotation" src="' + d + '"><button type="button" class="wh-ph-x" data-mt="qph-x" data-i="' + i + '" aria-label="Remove">×</button></div>'; }).join("");
  }
  /** the owner's own card on the job page: every money request with Approve / Not approved */
  function ownerCosts(j) {
    var list = costsOf(j);
    if (!list.length) return "";
    return '<div class="card stack mt-cost"><div class="spread"><div class="eyebrow">💰 Money – only you see this</div><b>' + kd(list.filter(function (c) { return c.status === "approved"; }).reduce(function (a, c) { return a + (Number(c.amount) || 0); }, 0)) + " KD approved</b></div>" +
      list.map(function (c) {
        return '<div class="mt-cost-row ' + e(c.status) + '"><div class="spread"><b class="mt-kd">' + kd(c.amount) + ' KD</b><span class="status ' + (c.status === "approved" ? "good" : c.status === "rejected" ? "bad" : "warn") + '">' +
          (c.status === "approved" ? "Approved" : c.status === "rejected" ? "Not approved" : "Waiting for you") + "</span></div>" +
          '<div>' + e(c.forWhat || "") + " · " + e(c.note || "") + '</div><div class="sub" style="margin:0;font-size:12.5px">Asked by ' + e(c.by || "") + " · " + e(new Date(c.at).toLocaleString()) + (c.reason ? " · Reason: " + e(c.reason) : "") + "</div>" +
          ((c.photos || []).length ? '<div class="wh-photos view">' + c.photos.map(function (d, i) { return '<div class="wh-ph"><img alt="Quotation" src="' + d + '" data-mt-qview="' + e(c.id) + '" data-i="' + i + '" style="cursor:zoom-in"></div>'; }).join("") + "</div>" : "") +
          (c.status === "waiting" ? '<div class="btn-row"><button class="btn primary" data-mt="cost-ok" data-id="' + e(j.id) + '" data-c="' + e(c.id) + '">✅ Approve</button><button class="btn bad" data-mt="cost-no" data-id="' + e(j.id) + '" data-c="' + e(c.id) + '">❌ Not approved</button></div>' : "") + "</div>";
      }).join("") + "</div>";
  }
  function decide(j, c, ok) {
    var go = function (reason) {
      db().collection("mtcost").doc(c.id).update({ status: ok ? "approved" : "rejected", decidedAt: Date.now(), reason: reason || "" }).then(function () {
        c.status = ok ? "approved" : "rejected"; c.decidedAt = Date.now(); c.reason = reason || "";
        return upd(j, { money: ok ? "approved" : "rejected", moneyNote: reason || "" }, ok ? "💰 Cost approved by the owner" : "💰 Cost not approved by the owner" + (reason ? ": " + reason : ""), ok ? "Approved – they can go ahead" : "Not approved");
      }).then(function () {
        var to = [c.byUid, j.assignUid, j.assignedByUid].filter(function (x, i, a) { return x && x !== me() && a.indexOf(x) === i; });
        if (to.length) A.ping(to, { title: ok ? "💰 Cost approved – go ahead: " + j.title : "💰 Cost not approved: " + j.title, body: j.no + (reason ? " · " + reason : ""), href: "#/mt/j/" + j.id, prio: ok ? "" : "high" });
      }).catch(function (er) { A.toast(errText(er), 6000); });
    };
    if (ok) return go("");
    A.sheet('<h2 style="margin:0 0 8px">❌ Not approved</h2><div class="field"><label>Reason / what to do instead</label><textarea id="mt-why" placeholder="e.g. Too expensive – get another quotation"></textarea></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn bad" id="mt-go">Send</button></div>', function (box, close) {
      box.querySelector("#mt-go").onclick = function () { var r = box.querySelector("#mt-why").value.trim(); if (!r) { A.toast("Write the reason."); return; } close(); go(r); };
    });
  }
  function ownerSide() {
    if (!A || !A.st.user || !owner()) return;
    // the main owner's app tells the others where money requests go (his uid only, no other detail)
    if (T.mtOwner !== me() && !T.mtSet) { T.mtSet = true; db().collection("settings").doc("appcfg").set({ mtOwner: me() }, { merge: true }).catch(function () { T.mtSet = false; }); }
    if (!T.costUnsub) T.costUnsub = db().collection("mtcost").onSnapshot(function (s) {
      T.costs = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); A.refresh();
    }, function () {});
  }
  function waText(j) {
    return "🛠️ " + (j.no || "") + " – " + (j.title || "") + "\nPlace: " + placeLabel(j) + (j.area ? " · " + j.area : "") + "\nKind: " + catName(j.cat).replace(/^\S+\s/, "") +
      (j.prio === "urgent" ? "\nURGENT" : "") + "\nStatus: " + (ST[j.status] || [""])[0] + "\nFixed by: " + whoFix(j).replace(/^\S+\s/, "") + (j.due ? "\nDue: " + A.fmtDate(j.due) : "") +
      (j.desc ? "\n\n" + j.desc : "") + "\n\n" + (A.C.updateUrl || location.origin + location.pathname).replace(/[#?].*$/, "") + "#/mt/j/" + j.id;
  }
  function xlsx() {
    if (!window.EZBackup) return;
    var rows = [["No", "Reported", "Reported by", "Place", "Exact spot", "Kind", "Title", "Urgent", "Status", "Fixed by", "Due", "Overdue", "Fixed on", "Work done", "Money", "Checked by", "Checked on", "Sent back"]]
      .concat(filtered().map(function (j) {
        return [j.no, j.at ? new Date(j.at).toLocaleString() : "", j.reportedBy, placeLabel(j), j.area, catName(j.cat).replace(/^\S+\s/, ""), j.title, j.prio === "urgent" ? "Yes" : "",
          (ST[j.status] || [""])[0], whoFix(j).replace(/^\S+\s/, ""), j.due || "", overdue(j) ? "Yes" : "", j.doneAt ? new Date(j.doneAt).toLocaleString() : "", j.doneNote || "",
          ({ waiting: "Waiting for owner", approved: "Approved", rejected: "Not approved" })[j.money] || "", j.confirmedBy || "", j.confirmedAt ? new Date(j.confirmedAt).toLocaleString() : "", j.reopened || ""];
      }));
    var sheets = [{ name: "Maintenance", rows: rows }];
    if (owner()) sheets.push({ name: "Costs (owner only)", rows: [["Job", "Title", "Place", "Asked", "By", "For", "KD", "Note", "Status", "Decided", "Reason"]].concat(T.costs.map(function (c) {
      return [c.jobNo, c.title, c.placeName, c.at ? new Date(c.at).toLocaleString() : "", c.by, c.forWhat, Number(c.amount) || 0, c.note || "", c.status, c.decidedAt ? new Date(c.decidedAt).toLocaleString() : "", c.reason || ""];
    })) });
    A.saveFile(window.EZBackup.xlsx(sheets), "Maintenance " + A.today() + ".xlsx");
  }

  document.addEventListener("click", function (ev) {
    if (!A) return;
    var qv = ev.target.closest && ev.target.closest("[data-mt-qview]");
    if (qv && A.photoViewer) { A.photoViewer(qv.getAttribute("src"), "Quotation"); return; }
    var t = ev.target.closest && ev.target.closest("[data-mt],[data-mt-tab]");
    if (!t) return;
    if (t.hasAttribute("data-mt-tab")) { T.tab = t.getAttribute("data-mt-tab"); if (location.hash !== "#/mt") location.hash = "#/mt"; else A.route(); return; }
    var a = t.getAttribute("data-mt"), j = job(t.getAttribute("data-id"));
    if (a === "ph-x") { T.ph.splice(Number(t.getAttribute("data-i")), 1); phDraw(); return; }
    if (a === "qph-x") { T.qph.splice(Number(t.getAttribute("data-i")), 1); qDraw(); return; }
    if (a === "xlsx") return xlsx();
    if (a === "share") {
      var txt = "🛠️ Maintenance – open jobs\n" + filtered().filter(live).map(function (x) { return "• " + x.no + " " + x.title + " – " + placeLabel(x) + " – " + whoFix(x).replace(/^\S+\s/, "") + (overdue(x) ? " (OVERDUE)" : ""); }).join("\n");
      window.open("https://wa.me/?text=" + encodeURIComponent(txt), "_blank"); return;
    }
    if (!j) return;
    if (a === "assign") assignSheet(j);
    else if (a === "start") upd(j, { status: "working", startedAt: Date.now() }, "Work started", "Started").catch(function () {});
    else if (a === "fixed") fixedSheet(j);
    else if (a === "money") moneySheet(j);
    else if (a === "cost-ok" || a === "cost-no") { var cc = T.costs.filter(function (x) { return x.id === t.getAttribute("data-c"); })[0]; if (cc && owner()) decide(j, cc, a === "cost-ok"); }
    else if (a === "ok") checkSheet(j, true);
    else if (a === "notok") checkSheet(j, false);
    else if (a === "cancel") { var why = prompt("Why cancel this job?"); if (why !== null) upd(j, { status: "cancelled" }, "Cancelled" + (why ? ": " + why : ""), "Cancelled").catch(function () {}); }
    else if (a === "reopen") upd(j, { status: j.assignUid || j.vendor ? "assigned" : "open", reopened: (j.reopened || 0) + 1 }, "Opened again", "Opened again").catch(function () {});
    else if (a === "wa") window.open("https://wa.me/?text=" + encodeURIComponent(waText(j)), "_blank");
    else if (a === "del" && confirm("Delete " + j.no + " for good?")) db().collection("mtjobs").doc(j.id).delete().then(function () { A.toast("Deleted"); location.hash = "#/mt"; }).catch(function (er) { A.toast(errText(er)); });
  });
  document.addEventListener("change", function (ev) {
    if (!A) return;
    var t = ev.target;
    if (t.matches && t.matches("[data-mt-place]")) { T.place = t.value; A.route(); return; }
    if (t.name === "place" && t.closest && t.closest("#mt-form")) { var o = document.querySelector("[data-mt-other]"); if (o) o.hidden = t.value !== "other"; return; }
    if (t.hasAttribute && t.hasAttribute("data-mt-qfile") && t.files && t.files.length) {
      if (T.qph.length >= 2) { A.toast("Up to 2 photos"); t.value = ""; return; }
      A.compressImage(t.files[0], 1000, 200000).then(function (d) { T.qph.push(d); qDraw(); }).catch(function (x) { A.toast(x.message); });
      t.value = ""; return;
    }
    if (!t.hasAttribute || !t.hasAttribute("data-mt-file") || !t.files || !t.files.length) return;
    var files = Array.prototype.slice.call(t.files), room = MAXPH - T.ph.length;
    if (files.length > room) A.toast("Up to " + MAXPH + " photos");
    files.slice(0, Math.max(0, room)).reduce(function (ch, f) {
      return ch.then(function () { return A.compressImage(f, 1280, 300000).then(function (d) { T.ph.push(d); phDraw(); }); });
    }, Promise.resolve()).catch(function (x) { A.toast(x.message); });
    t.value = "";
  });
  document.addEventListener("input", function (ev) {
    if (!A || !ev.target.matches || !ev.target.matches("[data-mt-q]")) return;
    T.q = ev.target.value; clearTimeout(T.qt);
    T.qt = setTimeout(function () { A.route(); var s = document.querySelector("[data-mt-q]"); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }, 350);
  });
  document.addEventListener("submit", function (ev) { if (ev.target.id === "mt-form") { ev.preventDefault(); saveForm(ev.target); } });

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      mt: function (parts) {
        A = window.EZApp;
        ownerSide();
        if (parts[1] === "new") return viewForm();
        if (parts[1] === "edit") return viewForm(parts[2]);
        if (parts[1] === "j") return viewJob(parts[2]);
        return viewMain();
      }
    },
    menu: function () {
      A = window.EZApp;
      if (!can()) return [];
      ownerSide();
      var c = counts(), n = (office() ? c.open : 0) + c.check + c.mine + c.money;
      return [{ href: "#/mt", label: "Maintenance", icon: A.ICON.home, note: "Report a problem, follow it until it is fixed and checked", badge: n || "" }];
    },
    banners: function () {
      A = window.EZApp;
      if (!can() || !T.loaded) return "";
      ownerSide();
      var c = counts(), out = "";
      if (c.money) out += '<a class="banner bad banner-link" href="#/mt" data-mt-tab="money">💰 ' + c.money + " maintenance cost" + (c.money > 1 ? "s" : "") + " waiting for your approval →</a>";
      if (c.mine) out += '<a class="banner warn banner-link" href="#/mt">🛠️ ' + c.mine + " maintenance job" + (c.mine > 1 ? "s" : "") + " for you →</a>";
      if (c.check) out += '<a class="banner warn banner-link" href="#/mt" data-mt-tab="check">✅ ' + c.check + " maintenance job" + (c.check > 1 ? "s" : "") + " fixed – please check →</a>";
      return out;
    },
    dash: function () {
      A = window.EZApp;
      if (!can() || !office()) return null;
      var c = counts(), newOnes = T.list.filter(function (j) { return j.status === "open"; }).length, urgent = T.list.filter(function (j) { return live(j) && j.prio === "urgent"; }).length;
      var acts = [];
      if (newOnes) acts.push({ n: newOnes, text: "maintenance report" + (newOnes > 1 ? "s" : "") + " to assign", href: "#/mt", tone: urgent ? "bad" : "warn", icon: "home" });
      if (c.money) acts.push({ n: c.money, text: "maintenance cost" + (c.money > 1 ? "s" : "") + " to approve", href: "#/mt", tone: "bad", icon: "money" });
      if (c.over) acts.push({ n: c.over, text: "maintenance job" + (c.over > 1 ? "s" : "") + " overdue", href: "#/mt", tone: "bad", icon: "home" });
      return { actions: acts, stats: [{ label: "Maintenance open", value: c.open, href: "#/mt" }], quick: [{ href: "#/mt/new", label: "Report a problem", icon: "home" }] };
    },
    notify: function () {
      A = window.EZApp;
      var todo = [], events = [], c = counts();
      if (office()) { var n = T.list.filter(function (j) { return j.status === "open"; }).length; if (n) todo.push({ n: n, text: n > 1 ? "maintenance reports to assign" : "maintenance report to assign", href: "#/mt" }); }
      if (c.mine) todo.push({ n: c.mine, text: c.mine > 1 ? "maintenance jobs for you" : "maintenance job for you", href: "#/mt" });
      if (c.money) todo.push({ n: c.money, text: c.money > 1 ? "maintenance costs to approve" : "maintenance cost to approve", href: "#/mt" });
      if (c.check) todo.push({ n: c.check, text: c.check > 1 ? "maintenance jobs to check" : "maintenance job to check", href: "#/mt" });
      T.list.forEach(function (j) {
        if (j.reportedByUid === me() && j.confirmedAt && j.confirmedByUid !== me()) events.push({ at: j.confirmedAt, icon: "🛠️", text: j.no + " " + j.title + " – checked and closed by " + (j.confirmedBy || ""), href: "#/mt/j/" + j.id });
      });
      return { todo: todo, events: events };
    },
    afterRender: function () {
      A = window.EZApp;
      if (document.getElementById("mt-ph")) phDraw();
      document.querySelectorAll("img[data-mtph]:not([src])").forEach(function (img) {
        var id = img.getAttribute("data-mtph");
        (T.phCache[id] ? Promise.resolve(T.phCache[id]) : db().collection("mtphotos").doc(id).get().then(function (s) { var d = s.exists ? s.data().data : null; if (d) T.phCache[id] = d; return d; }))
          .then(function (d) { if (d) { img.src = d; img.style.cursor = "zoom-in"; img.onclick = function () { if (A.photoViewer) A.photoViewer(d, "Maintenance photo"); }; } }).catch(function () {});
      });
    },
    holdRefresh: function (hash) { return /^#\/mt\/(new|edit)\b/.test(hash); },
    subscribe: function (st, add) {
      A = window.EZApp;
      T.list = []; T.loaded = false;
      if (!can()) return;
      var since = Date.now() - 400 * 864e5;
      add(db().collection("mtjobs").where("at", ">=", since).onSnapshot(function (s) {
        T.list = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        T.loaded = true; A.refresh();
      }, function () { T.loaded = true; A.refresh(); }));
      add(db().collection("settings").doc("appcfg").onSnapshot(function (d) {
        T.mtOwner = (d.exists && d.data().mtOwner) || "";
        ownerSide();
      }, function () {}));
      T.costs = [];
      if (T.costUnsub) { T.costUnsub(); T.costUnsub = null; }
      add(function () { if (T.costUnsub) { T.costUnsub(); T.costUnsub = null; } });
    }
  });
  window.EZMaint = { counts: function () { return counts(); } };
})();
