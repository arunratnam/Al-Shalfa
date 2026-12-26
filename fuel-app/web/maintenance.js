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
 *   status waiting | approved | rejected, decidedAt, reason} – read / decide only by the main EZ Management account (rules isMainOwner()). The job itself carries no KD, only
 *   money "" | waiting | approved | rejected (+ moneyNote); while waiting the work can't start / be marked fixed. EZ Management's app writes settings/appcfg.mtOwner
 *   (its uid) so the request pings reach only him.
 */
(function () {
  "use strict";

  var A;
  var P = { list: [], loaded: false, ran: 0 };
  var PAYM = ["Cash", "Link paid", "WAMD transfer", "Bank transfer", "Card"];
  var T = { pays: [], payM: "", list: [], loaded: false, tab: "open", place: "all", q: "", ph: [], phCache: {}, costs: [], mtOwner: "", qph: [] };
  var LEAD = 3; // a service job is made this many days before it is due
  var PRESETS = [["Water dispenser – change the filter", "office", "plumb", 3, "months"], ["Frozen room – service and check", "", "ac", 1, "months"],
    ["AC – clean the filters", "", "ac", 1, "months"], ["Pest control", "", "clean", 1, "months"], ["Fire extinguishers – check", "", "fire", 12, "months"],
    ["Forklift – service", "", "equip", 3, "months"], ["Generator – check", "", "elec", 1, "months"]];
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
  // 8.9.22 (owner: "sometimes I give a check / follow-up to one person or a team; the responsible person sends the report back with evidence, then I mark or keep")
  function isChk(j) { return j.kind === "check"; }
  function inTeam(j) { return (j.team || []).indexOf(me()) >= 0; }
  function canWork(j) { return isWorker(j) || (office() && (!j.assignUid || j.vendor)); }
  function owner() { return !!(A.isMainOwner && A.isMainOwner()); }
  function canAsk(j) { return live(j) && j.money !== "waiting" && (canWork(j) || office()); }
  function costsOf(j) { return T.costs.filter(function (c) { return c.jobId === j.id; }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); }); }
  function waitingMoney() { return T.list.filter(function (j) { return j.money === "waiting" && live(j); }); }
  function kd(x) { return (Number(x) || 0).toFixed(3); }
  function moneyChip(j) {
    return j.money === "waiting" ? '<span class="status warn">💰 Waiting for EZ Management</span>' : j.money === "approved" ? '<span class="status good">💰 Approved</span>' :
      j.money === "rejected" ? '<span class="status bad">💰 Not approved</span>' : "";
  }
  // 8.9.24 (owner: "a responsible person – after the job is done he marks and submits everything"): j.respUid checks the work and submits it as done
  // 8.9.38 (owner: "Subair raised it – give him the job: team came, started, finished, then he checks, then I verify; signatures of Subair and the
  // maintenance team, photo proof, report to share / download"): the person who reported a job follows it on the spot
  function isRep(j) { return !!j.reportedByUid && j.reportedByUid === me(); }
  function canFollow(j) { return isRep(j) && !isChk(j) && live(j) && j.money !== "waiting"; }
  function canCheck(j) {
    if (j.status !== "done") return false;
    if (isRep(j) && !isChk(j)) return true; // the reporter checks the finished work and signs
    if (j.respUid) return j.respUid === me(); // only the in-charge person submits it (EZ Management can change who is in charge)
    if (j.doneByUid === me()) return false;
    return isChk(j) ? (j.reportedByUid === me() || owner()) : (j.reportedByUid === me() || office());
  }
  function checker(j) { return j.respName || (isChk(j) ? j.reportedBy || "EZ Management" : (j.reportedBy || "the reporter") + " or the office"); }
  function hist(j, what) { return (j.history || []).concat([{ at: Date.now(), by: user().name || "", what: what }]); }
  function errText(er) {
    if (er && /permission/i.test((er.code || "") + " " + (er.message || ""))) return "Firebase refused this – the new rules for Maintenance are not published yet. Tell EZ Management.";
    return A.S.friendly(er).message;
  }
  function chip(j) {
    if (j.status === "closed" && j.submittedAt) return '<span class="status good">📤 Sent to ' + e(j.submittedTo || "accounts") + "</span>";
    if (j.status === "closed" && j.verifiedAt) return '<span class="status good">✔ Verified</span>';
    if (j.status === "closed") return '<span class="status warn">✓ Done – to verify</span>';
    if (isChk(j) && j.status === "done") return '<span class="status warn">📝 Report – review it</span>';
    if (j.paused && live(j)) return '<span class="status warn">⏸ Paused' + (j.paused.back ? " · back " + e(backTxt(j.paused)) : "") + "</span>";
    var s = ST[j.status] || ["", ""]; return '<span class="status ' + s[1] + '">' + e(s[0]) + "</span>";
  }
  /** 8.9.27 (owner: "management takes over – which company or person, paid, or under service (regular or not)"): `cover` set by management only. */
  var COVER = { service: ["🔁 Under service contract / warranty", "no charge"], free: ["🆓 Free – no cost", "no charge"], paid: ["💰 Paid job", "we pay"], "": ["❓ Not decided yet", ""] };
  function coverOf(j) { return j.cover || (j.planId ? "service" : ""); }
  function coverTxt(j, plain) { var c = coverOf(j), t = (COVER[c] || COVER[""])[0]; if (plain) t = t.replace(/^\S+\s/, ""); return c ? t + (j.coverNote ? " · " + j.coverNote : "") : (plain ? "-" : t); }
  function toVerify(j) { return j.status === "closed" && !j.verifiedAt; }
  function whoFix(j) {
    var n = (j.team || []).filter(function (u) { return u !== j.assignUid; }).length;
    return j.vendor ? "🏗️ " + j.vendor + (j.assignName ? " · follow-up " + j.assignName : "") : j.assignName ? (n ? "⭐ " : "👷 ") + j.assignName + (n ? " + " + n + " (team)" : "") : "Not assigned yet";
  }

  // ------------------------------------------------------------------ lists

  function counts() {
    var c = { open: 0, check: 0, mine: 0, over: 0 };
    T.list.forEach(function (j) {
      if (live(j)) c.open++;
      if (overdue(j)) c.over++;
      if (canCheck(j)) c.check++;
      if (live(j) && (isWorker(j) || inTeam(j))) c.mine++;
    });
    c.money = owner() ? waitingMoney().length : 0;
    c.verify = owner() ? T.list.filter(toVerify).length : 0;
    c.plansDue = P.list.filter(function (x) { return x.active !== false && x.next && x.next <= A.today(); }).length;
    return c;
  }
  function filtered() {
    var q = String(T.q || "").toLowerCase().trim();
    return T.list.filter(function (j) {
      if (T.place !== "all" && j.place !== T.place) return false;
      if (T.tab === "open" && !live(j)) return false;
      if (T.tab === "check" && j.status !== "done") return false;
      if (T.tab === "money" && !(j.money === "waiting" && live(j))) return false;
      if (T.tab === "verify" && !toVerify(j)) return false;
      if (T.tab === "mine" && !(isWorker(j) || inTeam(j) || j.reportedByUid === me())) return false;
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
      (j.prio === "urgent" ? "🚨 " : "") + (isChk(j) ? "🔍 " : "") + e(j.title || catName(j.cat)) + '</div><div class="s">' + e(j.no || "") + " · " + e(placeLabel(j)) + (j.area ? " · " + e(j.area) : "") + " · " + e(catName(j.cat)) + "</div>" +
      '<div class="s">' + e(whoFix(j)) + (j.due && live(j) ? " · due " + e(A.fmtDate(j.due)) : "") + (overdue(j) ? ' <b class="warnline">· overdue</b>' : "") + (j.reopened ? " · ↩ reopened " + j.reopened + "×" : "") + (coverOf(j) && !isChk(j) ? " · " + e(coverTxt(j).split(" · ")[0]) : "") + "</div></div>" +
      '<div class="amt">' + chip(j) + (j.money ? "<br>" + moneyChip(j) : "") + "</div></a>";
  }
  function viewMain() {
    if (!can()) return '<div class="card empty"><b>Maintenance</b>Sign in to report or follow maintenance work.</div>';
    var c = counts(), list = filtered();
    var tabs = (c.money ? [["money", "💰 Approve (" + c.money + ")"]] : []).concat(c.verify ? [["verify", "🔍 Verify (" + c.verify + ")"]] : []).concat([["open", "🔧 Open" + (c.open ? " (" + c.open + ")" : "")], ["check", "✅ To check" + (c.check ? " (" + c.check + ")" : "")], ["mine", "👤 Mine"], ["closed", "✓ Done"], ["all", "All"]]);
    var mk = A.today().slice(0, 7), apprMonth = owner() ? T.costs.filter(function (x) { return x.status === "approved" && x.decidedAt && (A.dateOf ? A.dateOf(x.decidedAt) : "").slice(0, 7) === mk; }) : [];
    return '<div class="mt-hero"><div><div class="mt-hero-t">🛠️ Maintenance</div><div class="mt-hero-s">Everyone: tell management about any problem at the warehouses, office or staff accommodation. Management takes it from there – who fixes it, which company, under service or paid – until it is done and in the report.</div></div>' +
      '<a class="btn mt-add" href="#/mt/new">+ Report a problem</a></div>' +
      (office() ? '<div class="btn-row" style="margin-top:10px"><a class="btn" href="#/mt/new/check">🔍 Give a check / follow-up</a></div>' : "") +
      '<div class="btn-row" style="margin-top:10px"><a class="btn" href="#/mt/plans">🔁 Services' + (c.plansDue ? ' <b class="warnline">(' + c.plansDue + " due)</b>" : "") + "</a>" +
      (owner() ? '<button class="btn primary" data-mt="report">📄 Report to accounts / boss</button>' : "") +
      (owner() ? '<a class="btn" href="#/mt/pay">💵 Maintenance & expenses</a>' : "") +
      (owner() && c.money ? '<button class="btn" data-mt="ask-all">📨 Ask boss / accounts (' + c.money + ")</button>" : "") + "</div>" +
      (c.verify ? '<div class="banner warn banner-link" data-mt-tab="verify" style="margin-top:10px">🔍 ' + c.verify + (c.verify > 1 ? " finished jobs wait" : " finished job waits") + " for your verification →</div>" : "") +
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
    j = j || { prio: "normal", place: "", cat: "", kind: /\/check$/.test(location.hash) ? "check" : "" };
    if (!id) T.ph = [];
    return back(id ? "#/mt/j/" + e(id) : "#/mt", id ? j.no : "Maintenance") + "<h1>" + (id ? "Change " + e(j.no) : "Report a problem") + '</h1><p class="sub">' + (office() ? "What needs fixing and where. Add a photo – it helps the person who fixes it." : "Just tell management what happened and where, with a photo. Management follows it up – company, cost, service – you don't need to do anything more.") + "</p>" +
      '<form id="mt-form" class="stack" novalidate' + (id ? ' data-id="' + e(id) + '"' : "") + '><div class="card stack">' +
      (office() ? '<div class="field"><label>What is it</label><div class="mt-chips"><label class="mt-pick"><input type="radio" name="kind" value=""' + (!isChk(j) ? " checked" : "") + "><span>🔧 Something to fix</span></label>" +
        '<label class="mt-pick"><input type="radio" name="kind" value="check"' + (isChk(j) ? " checked" : "") + "><span>🔍 Check / follow-up – report back with evidence</span></label></div></div>" : "") +
      '<div class="field"><label>Where</label><div class="mt-chips">' + places().map(function (p) {
        return '<label class="mt-pick"><input type="radio" name="place" value="' + e(p[0]) + '"' + (j.place === p[0] ? " checked" : "") + "><span>" + e(p[1]) + "</span></label>"; }).join("") + "</div></div>" +
      '<div class="field" data-mt-other' + (j.place === "other" ? "" : " hidden") + '><label for="f-placeName">Which place</label><input id="f-placeName" name="placeName" value="' + e(j.place === "other" ? j.placeName || "" : "") + '" placeholder="e.g. Jleeb accommodation, Fahaheel site"></div>' +
      A.field("area", "Exact spot (room, door, rack…)", "text", j.area || "", 'placeholder="e.g. Room 12 bathroom, Shutter 3, Rack B-04"') +
      '<div class="field"><label>What kind</label><div class="mt-chips">' + CATS.map(function (c) {
        return '<label class="mt-pick"><input type="radio" name="cat" value="' + c[0] + '"' + (j.cat === c[0] ? " checked" : "") + "><span>" + e(c[1]) + "</span></label>"; }).join("") + "</div></div>" +
      A.field("title", "Short title", "text", j.title || "", 'placeholder="e.g. AC not cooling, water leak under the sink" maxlength="80"') +
      '<div class="field"><label for="f-desc">Details (optional)</label><textarea id="f-desc" name="desc" placeholder="What happened, since when, is it dangerous…">' + e(j.desc || "") + "</textarea></div>" +
      '<div class="grid2">' + A.field("sv", office() ? "Company to call (optional)" : "Company you know (optional)", "text", j.suggestVendor || "", 'placeholder="e.g. Al Noor Cooling"') +
        A.field("sp", "Their phone (optional)", "tel", j.suggestPhone || "", 'placeholder="e.g. 9xxxxxxx" inputmode="tel"') + "</div>" +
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
    if (office()) data.kind = v.kind === "check" ? "check" : "";
    data.suggestVendor = v.sv || ""; data.suggestPhone = v.sp || "";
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
        history: [{ at: Date.now(), by: user().name || "", what: data.kind === "check" ? "Check / follow-up given" : "Reported" }] });
      return A.S.nextNo("expcounters", "mt-" + year, "MT", year, ref, data);
    }).then(function (no) {
      T.ph = [];
      A.ping(["_office"], { title: (data.prio === "urgent" ? "🚨 Urgent maintenance: " : "🛠️ Maintenance: ") + data.title, body: no + " · " + data.placeName + (data.area ? " · " + data.area : "") + " · by " + (user().name || ""), href: "#/mt/j/" + ref.id, prio: data.prio === "urgent" ? "high" : "" });
      A.toast(office() ? "Saved as " + no + " – now choose who does it" : "Sent as " + no + " – the office is told");
      if (office()) T.autoAssign = ref.id;
      location.hash = "#/mt/j/" + ref.id;
    }).catch(function (er) { btn.disabled = false; btn.textContent = "Send report"; msg.hidden = false; msg.textContent = errText(er); });
  }

  // ------------------------------------------------------------------ one job

  function photoRow(ids) {
    return (ids || []).length ? '<div class="wh-photos view">' + ids.map(function (id) { return '<div class="wh-ph"><img alt="Photo" data-mtph="' + e(id) + '"' + (T.phCache[id] ? ' src="' + T.phCache[id] + '"' : "") + "></div>"; }).join("") + "</div>" : "";
  }
  function steps(j) {
    var s = ["open", "assigned", "working", "done", "closed", "verified"], at = j.verifiedAt ? 5 : s.indexOf(j.status);
    var names = isChk(j) ? ["Given", "Assigned", "Working", "Report sent", "Reviewed", "Verified ✔"] : ["Reported", "Assigned", "Working", "Fixed", "Checked", "Verified ✔"];
    return '<div class="mt-steps">' + s.map(function (x, i) { return '<div class="mt-step' + (i < at ? " past" : i === at ? " now" : "") + '"><i></i><span>' + names[i] + "</span></div>"; }).join("") + "</div>";
  }
  function steps2(j) {
    return [["📣 Reported", j.at, j.reportedBy], ["🚚 Team arrived", j.arrivedAt, j.arrivedBy], ["▶ Work started", j.startedAt, j.startedBy], ["✅ Work finished", j.doneAt, j.doneBy],
      ["👍 Checked and signed", j.confirmedAt, j.confirmedBy], ["🔍 Verified", j.verifiedAt, j.verifiedBy]]
      .concat((j.pauses || []).reduce(function (a, p) { return a.concat([["⏸ Paused (" + pauseName(p.reason).replace(/^\S+\s/, "") + ")" + (p.note ? " – " + p.note : ""), p.from, p.by], ["▶ Resumed after " + dur(p.to - p.from), p.to, ""]]); }, []))
      .concat(j.paused ? [["⏸ Paused (" + pauseName(j.paused.reason).replace(/^\S+\s/, "") + ")" + (j.paused.note ? " – " + j.paused.note : ""), j.paused.at, j.paused.by]] : [])
      .filter(function (x) { return x[1]; }).sort(function (a, b) { return a[1] - b[1]; });
  }
  function timeline(j) {
    var t = steps2(j);
    if (t.length < 2) return "";
    return '<div class="card mt-tl">' + t.map(function (x) { return '<div><b>' + x[0] + "</b><span>" + e(new Date(x[1]).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) + (x[2] ? " · " + e(x[2]) : "") + "</span></div>"; }).join("") +
      (j.arrivedAt && j.doneAt ? '<div class="mt-tl-sum">⏱ On site ' + dur(j.doneAt - j.arrivedAt - (j.pauseMs || 0)) + (j.pauseMs ? " · paused " + dur(j.pauseMs) : "") + "</div>" : "") + "</div>";
  }
  function dur(ms) { var m = Math.max(0, Math.round(ms / 6e4)), h = Math.floor(m / 60); return (h ? h + "h " : "") + (m % 60) + "m"; }
  // 8.9.42 (owner: "work not finished – they did the work and we observe if it works properly, or they come back tomorrow"): ⏸ Pause / ▶ Resume
  var PAUSE = [["obs", "👁 Observation – checking it works properly"], ["tomorrow", "📅 Team comes back tomorrow"], ["later", "🗓️ Team comes back on another day"],
    ["parts", "🔩 Waiting for spare parts"], ["approval", "💰 Waiting for approval / cost"], ["other", "✏️ Other reason"]];
  function pauseName(k) { var r = PAUSE.filter(function (x) { return x[0] === k; })[0]; return r ? r[1] : "⏸ Paused"; }
  function canPause(j) { return live(j) && !isChk(j) && (j.status === "working" || onSite(j)) && (canWork(j) || canFollow(j) || office()); }
  function backTxt(p) {
    if (!p || !p.back) return "";
    var t = A.today(), tm = new Date(Date.now() + 864e5), tom = tm.getFullYear() + "-" + String(tm.getMonth() + 1).padStart(2, "0") + "-" + String(tm.getDate()).padStart(2, "0");
    return (p.back === t ? "today" : p.back === tom ? "tomorrow" : A.fmtDate(p.back)) + (p.backTime ? " " + p.backTime : "");
  }
  function pausedMs(j) { return (j.pauseMs || 0) + (j.paused ? Date.now() - j.paused.at : 0); }
  function unpause(j) {
    var p = j.paused || {}, ms = p.at ? Date.now() - p.at : 0;
    return { paused: null, pauseMs: (j.pauseMs || 0) + ms, pauses: (j.pauses || []).concat([{ from: p.at || 0, to: Date.now(), reason: p.reason || "", note: p.note || "", by: p.by || "", back: p.back || "" }]) };
  }
  function pauseSheet(j) {
    var tm = new Date(Date.now() + 864e5), tom = tm.getFullYear() + "-" + String(tm.getMonth() + 1).padStart(2, "0") + "-" + String(tm.getDate()).padStart(2, "0");
    A.sheet('<h2 style="margin:0 0 4px">⏸ Pause the work</h2><p class="sub" style="margin:0 0 10px">' + e(j.no) + " · " + e(j.title) + " – the job stays open; tap ▶ Resume when they start again.</p>" +
      '<div class="eyebrow">Why is it paused?</div><div class="mt-pz">' + PAUSE.map(function (x, i) { return '<button type="button" class="mt-pz-b' + (i === 0 ? " on" : "") + '" data-pz="' + x[0] + '">' + e(x[1]) + "</button>"; }).join("") + "</div>" +
      '<div class="grid2"><div class="field"><label>Team back on (optional)</label><input type="date" id="mt-pzd" value="' + tom + '"></div><div class="field"><label>Time (optional)</label><input type="time" id="mt-pzt"></div></div>' +
      '<div class="field"><label>Note (optional)</label><textarea id="mt-pzn" placeholder="e.g. Compressor changed – watch the temperature overnight"></textarea></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="mt-pzgo">⏸ Pause</button></div>', function (box, close) {
      var why = "obs";
      box.querySelectorAll("[data-pz]").forEach(function (b) {
        b.onclick = function () {
          why = b.getAttribute("data-pz");
          box.querySelectorAll("[data-pz]").forEach(function (x) { x.classList.toggle("on", x === b); });
          if (why === "tomorrow") box.querySelector("#mt-pzd").value = tom;
        };
      });
      box.querySelector("#mt-pzgo").onclick = function () {
        var back = box.querySelector("#mt-pzd").value, bt = box.querySelector("#mt-pzt").value, note = box.querySelector("#mt-pzn").value.trim();
        if (why === "other" && !note) { A.toast("Write the reason in the note."); return; }
        if (back && back < A.today()) { A.toast("The return date can't be in the past."); return; }
        var p = { at: Date.now(), by: user().name || "", byUid: me(), reason: why, note: note, back: back || "", backTime: bt || "" };
        close();
        upd(j, { paused: p, status: j.status === "open" ? "assigned" : j.status }, "⏸ Paused – " + pauseName(why).replace(/^\S+\s/, "") + (back ? " · back " + backTxt(p) : "") + (note ? ": " + note : ""), "Paused").then(function () { followPing(j, "⏸ Paused – " + pauseName(why).replace(/^\S+\s/, "") + (back ? ", back " + backTxt(p) : "")); }).catch(function () {});
      };
    });
  }
  function viewJob(id) {
    var j = job(id);
    if (!j) return back("#/mt", "Maintenance") + '<div class="card empty"><b>' + (T.loaded ? "Not found" : "Loading…") + "</b></div>";
    var kv = function (k, val) { return "<div><span>" + e(k) + "</span><b>" + (val || "—") + "</b></div>"; };
    var acts = [];
    if (office() && live(j)) acts.push('<button class="btn' + (j.status === "open" ? " primary" : "") + '" data-mt="assign" data-id="' + e(j.id) + '">👷 ' + (j.status === "open" ? "Assign" : "Change who / cost / due") + "</button>");
    var hold = j.money === "waiting";
    var fol = canFollow(j) && !canWork(j);
    if ((canWork(j) || fol) && !j.arrivedAt && j.status !== "working" && !hold && !isChk(j)) acts.push('<button class="btn' + (fol ? " primary" : "") + '" data-mt="arrived" data-id="' + e(j.id) + '">🚚 Maintenance team arrived</button>');
    if ((canWork(j) || (fol && j.arrivedAt)) && (j.status === "assigned" || (fol && j.status === "open")) && !hold) acts.push('<button class="btn primary" data-mt="start" data-id="' + e(j.id) + '">▶ ' + (fol ? "Work started" : "Start work") + '</button>');
    if (fol && j.status === "working") acts.push('<button class="btn primary" data-mt="fixed" data-id="' + e(j.id) + '">✅ Work finished – photos + team signature</button>');
    if (canWork(j) && (j.status === "assigned" || j.status === "working") && !hold) acts.push('<button class="btn primary" data-mt="fixed" data-id="' + e(j.id) + '">' + (j.respUid === me() ? "✅ Done – sign and submit" : isChk(j) ? "📝 Submit report" : "✅ Mark as fixed") + "</button>");
    if (canPause(j) && !j.paused && !hold) acts.push('<button class="btn mt-pz-btn" data-mt="pause" data-id="' + e(j.id) + '">⏸ Pause – continue later</button>');
    if (j.paused && canPause(j)) acts.unshift('<button class="btn primary" data-mt="resume" data-id="' + e(j.id) + '">▶ Resume work</button>');
    if (canAsk(j)) acts.push('<button class="btn" data-mt="money" data-id="' + e(j.id) + '">💰 Needs money</button>');
    if (canCheck(j)) acts.push(isChk(j) ? '<button class="btn primary" data-mt="ok" data-id="' + e(j.id) + '">✅ Mark done</button><button class="btn" data-mt="notok" data-id="' + e(j.id) + '">↩ Keep open – follow more</button>'
      : '<button class="btn primary" data-mt="ok" data-id="' + e(j.id) + '">' + (j.respUid === me() ? "✅ Checked – submit as done" : "👍 Yes, it is fixed") + '</button><button class="btn bad" data-mt="notok" data-id="' + e(j.id) + '">↩ Not fixed</button>');
    if (inTeam(j) && !isWorker(j) && live(j)) acts.push('<span class="sub" style="margin:0;align-self:center">👥 You are in the team – ⭐ ' + e(j.assignName || "") + " sends the report.</span>");
    if (office() && live(j)) acts.push('<button class="btn" data-mt="cancel" data-id="' + e(j.id) + '">Cancel job</button>');
    if (owner() && toVerify(j)) acts.push('<button class="btn primary" data-mt="verify" data-id="' + e(j.id) + '">🔍 Verify – all correct</button><button class="btn bad" data-mt="unverify" data-id="' + e(j.id) + '">↩ Not OK – open again</button>');
    if (office() && (j.status === "cancelled" || (j.status === "closed" && !j.verifiedAt)) && !(owner() && toVerify(j))) acts.push('<button class="btn" data-mt="reopen" data-id="' + e(j.id) + '">↺ Open again</button>');
    if ((office() || (j.reportedByUid === me() && j.status === "open")) && live(j)) acts.push('<a class="btn" href="#/mt/edit/' + e(j.id) + '">Edit</a>');
    acts.push('<button class="btn" data-mt="jpdf" data-id="' + e(j.id) + '">📄 Job report PDF</button>' + (A.canShare() ? '<button class="btn" data-mt="jshare" data-id="' + e(j.id) + '">↗ Share PDF</button>' : ""));
    var vp = String(j.vendorPhone || (office() ? j.suggestPhone : "") || "").replace(/\D/g, "");
    if ((j.vendor || j.suggestVendor) && vp && (office() || isWorker(j))) acts.push('<button class="btn" data-mt="wacomp" data-id="' + e(j.id) + '">📲 WhatsApp ' + e(j.vendor || j.suggestVendor) + "</button>");
    acts.push('<button class="btn" data-mt="wa" data-id="' + e(j.id) + '">Share on WhatsApp</button>');
    var wait = j.status === "done" && isChk(j) ? (canCheck(j) ? '<div class="banner warn">📝 ' + e(j.doneBy || "") + " sent the report. Read it below, then Mark done or Keep open.</div>" :
      '<div class="banner info">📝 Report sent – waiting for ' + e(checker(j)) + " to review it.</div>") : j.status === "done" ? (canCheck(j) ? '<div class="banner warn">✅ ' + e(j.doneBy || "") + " says this is fixed. Please go and check it, then confirm below.</div>" :
      '<div class="banner info">✅ Marked fixed – waiting for ' + e(checker(j)) + " to check it.</div>") : "";
    var mon = hold ? '<div class="banner warn">💰 ' + (j.moneyAsk ? "The cost is with " + e(j.moneyAsk) + " for approval" : "A cost was sent to EZ Management for approval") + " – the work waits until it is approved.</div>" :
      j.money === "rejected" ? '<div class="banner bad">💰 EZ Management did not approve the cost' + (j.moneyNote ? ": " + e(j.moneyNote) : "") + ". Ask again with a new cost, or go on without it.</div>" :
      j.money === "approved" ? '<div class="banner good">💰 EZ Management approved the cost – go ahead.</div>' : "";
    return back("#/mt", "Maintenance") + '<div class="spread"><h1>' + (j.prio === "urgent" ? "🚨 " : "") + e(j.title || "") + "</h1>" + chip(j) + "</div>" +
      '<p class="sub">' + e(j.no || "") + " · " + e(placeLabel(j)) + (j.area ? " · " + e(j.area) : "") + " · " + e(catName(j.cat)) + "</p>" + steps(j) + wait +
      (j.paused ? '<div class="mt-pzban"><b>⏸ Paused – ' + e(pauseName(j.paused.reason).replace(/^\S+\s/, "")) + "</b><span>Since " + e(new Date(j.paused.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) + " · " + e(j.paused.by || "") +
        (j.paused.back ? " · team back <b>" + e(backTxt(j.paused)) + "</b>" : "") + "</span>" + (j.paused.note ? "<em>" + e(j.paused.note) + "</em>" : "") + "</div>" : "") +
      mon + (owner() ? ownerCosts(j) + (j.status !== "cancelled" && ((!live(j) && !isChk(j)) || approvedOf(j) || paysOf(j).length) ? ownerPays(j) : "") : "") +
      (j.planId ? '<div class="banner info">🔁 Regular service' + (planOf(j.planId) ? " – every " + e(everyTxt(planOf(j.planId))) : "") + '. <a href="#/mt/plans">See services →</a></div>' : "") +
      (j.verifiedAt ? '<div class="banner good">✔ Verified by ' + e(j.verifiedBy || "") + " · " + e(new Date(j.verifiedAt).toLocaleString()) + (j.verifyNote ? " · " + e(j.verifyNote) : "") +
        (j.submittedAt ? "<br>📤 Sent to " + e(j.submittedTo || "") + " · " + e(j.reportNo || "") + " · " + e(new Date(j.submittedAt).toLocaleString()) : "") + "</div>" :
        toVerify(j) ? '<div class="banner warn">🔍 Done and checked – waiting for EZ Management to verify.</div>' : "") +
      (office() && !isChk(j) && live(j) && j.status !== "open" && !coverOf(j) ? '<div class="banner info">❓ Cost / service not decided yet – tap 👷 Change who / cost / due to set it (under service, free or paid).</div>' : "") +
      (office() && coverOf(j) === "paid" && !j.money && live(j) ? '<div class="banner warn">💰 Paid job – send the cost with 💰 Needs money so EZ Management approves it.</div>' : "") +
      (j.status === "open" && !office() && j.reportedByUid === me() ? '<div class="banner info">📣 Sent to management – they take it from here: who fixes it, which company, under service or paid. You will be told when it moves.</div>' : "") +
      (canFollow(j) && !canWork(j) ? '<div class="banner info">👁 You reported this job – follow it here: tap 🚚 when the maintenance team arrives, ▶ when they start, ✅ when they finish (photos + their signature). Then check it and sign; EZ Management verifies.</div>' : "") +
      timeline(j) +
      (overdue(j) ? '<div class="banner bad">⏰ Overdue – it was due ' + e(A.fmtDate(j.due)) + ".</div>" : "") +
      '<div class="btn-row" style="margin:12px 0">' + acts.join("") + "</div>" +
      '<div class="card"><div class="kv">' + kv("Place", e(placeLabel(j))) + kv("Exact spot", e(j.area || "")) + kv("Kind", e(catName(j.cat))) + kv("Urgent", j.prio === "urgent" ? "🚨 Yes" : "No") + (isChk(j) ? "" : kv("Cost / service", e(coverTxt(j)))) +
      (j.suggestVendor && !j.vendor ? kv("Company suggested", e(j.suggestVendor) + (j.suggestPhone ? " · " + e(j.suggestPhone) : "")) : "") +
      (j.vendor && j.vendorPhone ? kv("Company phone", e(j.vendorPhone)) : "") +
      kv("Reported by", e(j.reportedBy || "") + " · " + e(A.fmtDate(A.dateOf ? A.dateOf(j.at) : "")) ) + kv(j.vendor ? "Company" : "Done by", e(j.vendor || j.assignName || "—")) + kv(j.vendor ? "Our person following up" : "Submits it", e(j.respName || j.assignName || "—")) + kv("Due", j.due ? e(A.fmtDate(j.due)) : "") +
      (j.cost && owner() ? kv("Cost (old)", kd(j.cost) + " KD") : "") + (j.reopened ? kv("Sent back", j.reopened + "×") : "") + "</div></div>" +
      (j.desc ? '<div class="section-title"><h2>Details</h2></div><div class="card" style="white-space:pre-wrap">' + e(j.desc) + "</div>" : "") +
      ((j.photoIds || []).length ? '<div class="section-title"><h2>Photos of the problem</h2></div><div class="card">' + photoRow(j.photoIds) + "</div>" : "") +
      (j.doneAt ? '<div class="section-title"><h2>' + (isChk(j) ? "Report and evidence" : "Work done") + '</h2></div><div class="card stack"><div><b>' + e(j.doneBy || "") + "</b> · " + e(new Date(j.doneAt).toLocaleString()) + "</div>" +
        (j.doneNote ? '<div style="white-space:pre-wrap">' + e(j.doneNote) + "</div>" : "") + photoRow(j.donePhotoIds) + "</div>" : "") +
      (j.confirmedAt || j.vendorSig ? '<div class="section-title"><h2>' + (j.confirmedAt ? "Checked and signed" : "Signed") + '</h2></div><div class="card sig-row">' +
        (j.confirmedAt ? '<div><div class="eyebrow">✅ ' + e(j.confirmedBy || "") + " · " + e(new Date(j.confirmedAt).toLocaleString()) + "</div>" + (j.confirmNote ? "<div>" + e(j.confirmNote) + "</div>" : "") +
          (j.confirmSig ? '<img class="sig-img" alt="Signature" src="' + e(j.confirmSig) + '">' : "") + "</div>" : "") +
        (j.vendorSig ? '<div><div class="eyebrow">🏗️ ' + e(teamName(j)) + " · " + e(j.vendorSigName || "") + "</div>" + '<img class="sig-img" alt="Company signature" src="' + e(j.vendorSig) + '"></div>' : "") + "</div>" : "") +
      '<div class="section-title"><h2>History</h2></div><div class="card flush list">' + (j.history || []).slice().reverse().map(function (h) {
        return '<div class="item"><div class="main"><div class="t">' + e(h.what) + '</div><div class="s">' + e(h.by || "") + " · " + e(new Date(h.at).toLocaleString()) + "</div></div></div>"; }).join("") + "</div>" +
      (A.isAdmin() ? '<button class="btn bad block" style="margin-top:12px" data-mt="del" data-id="' + e(j.id) + '">Delete job</button>' : "");
  }

  // ------------------------------------------------------------------ actions

  function upd(j, data, what, okMsg) {
    if (j.paused && data.paused === undefined && /^(done|closed|cancelled)$/.test(data.status || "")) Object.assign(data, unpause(j)); // 8.9.42 a paused job that is finished ends its pause
    data.updatedAt = Date.now();
    data.history = hist(j, what);
    return db().collection("mtjobs").doc(j.id).update(data).then(function () { Object.assign(j, data); A.toast(okMsg || "Saved"); A.route(); })
      .catch(function (er) { A.toast(errText(er), 6000); throw er; });
  }
  function people() {
    return (A.st.users || []).filter(function (u) { return !u.pending && u.active !== false && u.name; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
  }
  /** 8.9.26 (owner: "too many things, confusion – make it easy for everyone"): one question "Who does the work?" – 👷 Our staff or 🏗️ Outside company –
   *  and ONE person of ours who follows the job and submits it (assignUid = respUid). The old ⭐ / team / in-charge boxes are gone from the sheet. */
  function assignSheet(j) {
    var ps = people(), due = j.due || addDays(j.prio === "urgent" ? 0 : 3), comp = !!(j.vendor || (!j.assignUid && j.suggestVendor));
    var opts = function (cur) { return ps.map(function (u) { return '<option value="' + e(u.uid) + '"' + (cur === u.uid ? " selected" : "") + ">" + e(u.name) + "</option>"; }).join(""); };
    A.sheet('<h2 style="margin:0 0 2px">Who does the work?</h2><p class="sub" style="margin:0 0 10px">' + e(j.no) + " · " + e(j.title) + "</p>" +
      '<div class="mt-who2"><button type="button" class="mt-whob' + (comp ? "" : " on") + '" data-whok="staff"><span>👷</span><b>Our staff</b><small>one of us does it</small></button>' +
      '<button type="button" class="mt-whob' + (comp ? " on" : "") + '" data-whok="comp"><span>🏗️</span><b>Outside company</b><small>a company does it, we follow up</small></button></div>' +
      '<div id="mt-wstaff"' + (comp ? " hidden" : "") + '><div class="field"><label>Who does it</label><select id="mt-who" data-nosearch><option value="">Choose…</option>' + opts(j.vendor ? "" : j.assignUid) + "</select></div>" +
        '<details class="mt-team"' + ((j.team || []).length > 1 ? " open" : "") + '><summary>+ More people helping (optional)</summary><div class="mt-team-list">' + ps.map(function (u) {
          return '<label class="fuel-tog"><input type="checkbox" data-team="' + e(u.uid) + '"' + ((j.team || []).indexOf(u.uid) >= 0 && u.uid !== j.assignUid ? " checked" : "") + "> " + e(u.name) + "</label>"; }).join("") + "</div></details></div>" +
      '<div id="mt-wcomp"' + (comp ? "" : " hidden") + '><div class="field"><label>Company name</label><input id="mt-vend" value="' + e(j.vendor || j.suggestVendor || "") + '" placeholder="e.g. Al Noor Cooling"></div>' +
        '<div class="field"><label>Company phone (optional)</label><input id="mt-vph" type="tel" inputmode="tel" value="' + e(j.vendorPhone || j.suggestPhone || "") + '"></div>' +
        '<div class="field"><label>Our person who follows up</label><select id="mt-fol" data-nosearch><option value="">Choose…</option>' + opts(j.vendor ? j.assignUid : j.reportedByUid) + "</select></div></div>" +
      (isChk(j) ? "" : '<div class="field"><label>Cost / service</label><div class="mt-chips">' + ["service", "free", "paid", ""].map(function (k) {
        return '<label class="mt-pick"><input type="radio" name="mt-cover" value="' + k + '"' + (coverOf(j) === k ? " checked" : "") + "><span>" + e(COVER[k][0]) + "</span></label>"; }).join("") + "</div></div>" +
        '<div class="field" id="mt-cvn"' + (coverOf(j) === "service" ? "" : " hidden") + '><label>Contract / warranty with (optional)</label><input id="mt-cvnote" value="' + e(j.coverNote || "") + '" placeholder="e.g. Al Noor AMC until Dec 2027, 1-year warranty"></div>') +
      '<div class="field"><label>' + (isChk(j) ? "Report back by" : "Finish by") + '</label><input type="date" id="mt-due" value="' + e(due) + '" min="' + e(A.today()) + '"></div>' +
      '<p class="sub mt-who-note" style="margin:0 0 10px;font-size:12.5px"></p>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="mt-go">Save</button></div>', function (box, close) {
      var kind = comp ? "comp" : "staff";
      var note = function () {
        var sel = kind === "comp" ? box.querySelector("#mt-fol") : box.querySelector("#mt-who"), n = sel.value ? sel.options[sel.selectedIndex].text : "this person";
        box.querySelector(".mt-who-note").textContent = kind === "comp" ? "👉 " + n + " follows the company, and when it is done takes photos, gets the company's signature, signs and submits it to you." :
          "👉 " + n + " does the work, then takes photos, signs and submits it to you.";
      };
      box.querySelectorAll("[data-whok]").forEach(function (bt) { bt.onclick = function () {
        kind = bt.getAttribute("data-whok"); box.querySelectorAll("[data-whok]").forEach(function (x) { x.classList.toggle("on", x === bt); });
        box.querySelector("#mt-wstaff").hidden = kind !== "staff"; box.querySelector("#mt-wcomp").hidden = kind !== "comp"; note(); }; });
      box.addEventListener("change", function () { note(); var cv = box.querySelector("[name=mt-cover]:checked"), cn = box.querySelector("#mt-cvn"); if (cn) cn.hidden = !cv || cv.value !== "service"; }); note();
      box.querySelector("#mt-go").onclick = function () {
        var d = box.querySelector("#mt-due").value, uid, vend = "", vph = "", team = [];
        if (kind === "staff") {
          uid = box.querySelector("#mt-who").value;
          if (!uid) { A.toast("Choose who does it."); return; }
          box.querySelectorAll("[data-team]:checked").forEach(function (x) { if (x.getAttribute("data-team") !== uid) team.push(x.getAttribute("data-team")); });
          team.unshift(uid);
        } else {
          vend = box.querySelector("#mt-vend").value.trim(); vph = box.querySelector("#mt-vph").value.trim(); uid = box.querySelector("#mt-fol").value;
          if (!vend) { A.toast("Type the company name."); return; }
          if (!uid) { A.toast("Choose our person who follows up."); return; }
          team = [uid];
        }
        if (!d) { A.toast("Choose the date."); return; }
        var cvi = box.querySelector("[name=mt-cover]:checked"), cover = cvi ? cvi.value : coverOf(j), cnote = cover === "service" ? (box.querySelector("#mt-cvnote") || { value: "" }).value.trim() : "";
        close();
        var u = ps.filter(function (x) { return x.uid === uid; })[0] || {}, tn = team.map(function (t2) { return (ps.filter(function (y) { return y.uid === t2; })[0] || {}).name || ""; });
        upd(j, { status: j.status === "open" ? "assigned" : j.status, assignUid: uid, assignName: u.name || "", respUid: uid, respName: u.name || "", vendor: vend, vendorPhone: vph,
          due: d, team: team, teamNames: tn, cover: cover, coverNote: cnote, assignedBy: user().name || "", assignedByUid: me(), assignedAt: Date.now() },
          (vend ? "Company: " + vend + " · followed up by " + (u.name || "") : "Given to " + (u.name || "") + (team.length > 1 ? " + " + tn.slice(1).join(", ") : "")) + " · by " + A.fmtDate(d) + (cover ? " · " + coverTxt({ cover: cover, coverNote: cnote }, true) : ""),
          vend ? "Saved – " + (u.name || "") + " follows up with " + vend : "Given to " + (u.name || "")).then(function () {
          var to = team.filter(function (x) { return x !== me(); });
          if (to.length) A.ping(to, { title: (vend ? "🏗️ Follow up with " + vend + ": " : isChk(j) ? "🔍 Check for you: " : "🛠️ Maintenance for you: ") + j.title,
            body: j.no + " · " + placeLabel(j) + (j.area ? " · " + j.area : "") + " · finish by " + A.fmtDate(d), href: "#/mt/j/" + j.id, prio: j.prio === "urgent" ? "high" : "" });
          if (cover === "paid" && !j.money && canAsk(j)) setTimeout(function () { A.toast("💰 Paid job – tap 💰 Needs money to send the cost for approval.", 6000); }, 900);
        }).catch(function () {});
      };
    });
  }
  function fixedSheet(j) {
    T.ph = [];
    var ck = isChk(j), one = j.respUid === me(), rp = isRep(j) && !canWork(j) && !ck; // 8.9.26: the one person in charge finishes, signs and submits in one step
    if (rp) one = false; // 8.9.38 the reporter records the finish with the team's signature, then checks and signs
    var tsig = j.vendor || rp;
    A.sheet('<h2 style="margin:0 0 4px">' + (rp ? "✅ Work finished" : one ? "✅ Done – sign and submit" : ck ? "📝 Submit report" : "✅ Mark as fixed") + '</h2><p class="sub" style="margin:0 0 10px">' + e(j.no) + " · " + e(j.title) + " – " +
      (rp ? "photos of the finished work and the maintenance team's signature. Then you check it and sign." : one ? "it goes to EZ Management to verify." : e(j.reportedBy || "the reporter") + (ck ? " will review it." : " will be asked to check it.")) + "</p>" +
      '<div class="field"><label>' + (ck ? "What you found / did" : "What was done") + '</label><textarea id="mt-note" placeholder="' + (ck ? "e.g. Frozen room at -18 °C, door seal OK, ice on fan 2 – cleaned" : "e.g. Changed the capacitor, AC cooling again") + '"></textarea></div>' +
      '<div class="eyebrow">' + (ck ? "Evidence photos (at least 1)" : "Photo after the work") + '</div><div class="wh-photos" id="mt-ph"></div>' +
      '<div class="row" style="margin-bottom:10px"><label class="btn small primary">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-mt-file hidden></label>' +
      '<label class="btn small">Choose<input type="file" accept="image/*" multiple data-mt-file hidden></label></div>' +
      (tsig ? compSigHtml(j) : "") +
      (one ? '<div class="eyebrow" style="margin-top:8px">✍️ Your signature (' + e(user().name || "") + ")</div>" + (user().signature ? '<label class="fuel-tog"><input type="checkbox" id="mt-mysig" checked> Use my saved signature <img class="sig-img" alt="" src="' + e(user().signature) + '" style="height:34px;vertical-align:middle"></label>' : "") +
        '<div id="mt-sigwrap"' + (user().signature ? " hidden" : "") + ">" + sigBox("mt-sig", "Sign here") + "</div>" : "") +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="mt-go">' + (one ? "Sign and submit" : "Send – fixed") + "</button></div>", function (box, close) {
      phDraw();
      var vpad = box.querySelector("#mt-vsig") ? A.signaturePad(box.querySelector("#mt-vsig")) : null, pad = box.querySelector("#mt-sig") ? A.signaturePad(box.querySelector("#mt-sig"), true) : null, my = box.querySelector("#mt-mysig");
      if (my) my.onchange = function () { box.querySelector("#mt-sigwrap").hidden = my.checked; };
      box.addEventListener("click", function (ev2) { var c2 = ev2.target.getAttribute && ev2.target.getAttribute("data-sigclr"); if (c2 === "mt-vsig" && vpad) vpad.clear(); if (c2 === "mt-sig" && pad) pad.clear(); });
      box.querySelector("#mt-go").onclick = function () {
        var note = box.querySelector("#mt-note").value.trim();
        if (ck && (!note || !T.ph.length)) { A.toast("Write what you found and add at least one photo as evidence."); return; }
        if (!note && !T.ph.length) { A.toast("Write what was done or add a photo."); return; }
        if (rp && !T.ph.length) { A.toast("Add at least one photo of the finished work (proof)."); return; }
        if (rp && (!vpad || vpad.isEmpty() || !(box.querySelector("#mt-vsn").value || "").trim())) { A.toast("The maintenance team person writes their name and signs."); return; }
        var sig = "";
        if (one) {
          if (!T.ph.length) { A.toast("Add at least one photo of the finished work."); return; }
          if (vpad && (vpad.isEmpty() || !(box.querySelector("#mt-vsn").value || "").trim())) { A.toast("The company person writes their name and signs."); return; }
          sig = my && my.checked ? A.withStamp(user().signature) : pad && !pad.isEmpty() ? pad.toDataURL() : "";
          if (!sig) { A.toast("Please sign."); return; }
        }
        var b = box.querySelector("#mt-go"); b.disabled = true; b.textContent = "Sending…";
        upPhotos(T.ph).then(function (ids) {
          close();
          var t0 = Date.now(), d = { status: one ? "closed" : "done", doneAt: t0, doneBy: user().name || "", doneByUid: me(), doneNote: note, donePhotoIds: ids };
          if (vpad && !vpad.isEmpty()) { d.vendorSig = vpad.toDataURL(); d.vendorSigName = (box.querySelector("#mt-vsn").value || "").trim(); d.vendorSigAt = t0; }
          if (one) { d.confirmedAt = t0; d.confirmedBy = user().name || ""; d.confirmedByUid = me(); d.confirmNote = ""; d.confirmSig = sig; }
          return upd(j, d, one ? "✅ Done, signed and submitted" + (note ? ": " + note : "") : (ck ? "📝 Report sent" : "Marked fixed") + (note ? ": " + note : ""), one ? "Submitted – EZ Management will verify" : ck ? "Report sent" : "Sent – waiting for the check");
        }).then(function () {
          if (one) {
            if (T.mtOwner && T.mtOwner !== me()) A.ping([T.mtOwner], { title: "🔍 Verify: " + j.title, body: j.no + " · " + placeLabel(j) + " · done and submitted by " + (user().name || "") + (j.vendor ? " (" + j.vendor + ")" : ""), href: "#/mt/j/" + j.id });
            advancePlan(j);
            return;
          }
          if (rp) { followPing(j, "✅ Work finished"); return; }
          var to = (j.respUid ? [j.respUid] : [j.reportedByUid, j.assignedByUid]).filter(function (x, i, a) { return x && x !== me() && a.indexOf(x) === i; });
          A.ping(to.length ? to : ["_office"], { title: (ck ? "📝 Report back: " : "✅ Fixed – please check: ") + j.title, body: j.no + " · " + placeLabel(j) + " · by " + (user().name || ""), href: "#/mt/j/" + j.id });
        }).catch(function (er) { b.disabled = false; b.textContent = "Send – fixed"; A.toast(errText(er), 6000); });
      };
    });
  }
  // 8.9.25 (owner: "with his signature; if a company did it, their side also signs")
  function sigBox(id, ph) { return '<div class="sig" id="' + id + '"><canvas></canvas><div class="base"></div><div class="ph">' + e(ph) + "</div></div>" +
    '<button type="button" class="link" data-sigclr="' + id + '">Clear</button>'; }
  function teamName(j) { return j.vendor || "Maintenance team"; }
  function compSigHtml(j) {
    return '<div class="eyebrow" style="margin-top:8px">🏗️ ' + e(teamName(j)) + " – their person signs</div>" +
      '<div class="field"><label>Their name</label><input id="mt-vsn" placeholder="e.g. Ahmed (technician)"></div>' + sigBox("mt-vsig", e(teamName(j)) + " signs here");
  }
  /** 8.9.38 progress the reporter records goes to EZ Management and whoever assigned it */
  function followPing(j, what) {
    var to = [T.mtOwner, j.assignedByUid, j.respUid, j.assignUid].filter(function (x, i, a) { return x && x !== me() && a.indexOf(x) === i; });
    A.ping(to.length ? to : ["_office"], { title: what + ": " + j.title, body: j.no + " · " + placeLabel(j) + " · " + (user().name || ""), href: "#/mt/j/" + j.id });
  }
  function checkSheet(j, ok) {
    var ck = isChk(j);
    A.sheet('<h2 style="margin:0 0 4px">' + (ok ? (ck ? "✅ Mark done" : "👍 Fixed – close the job") : (ck ? "↩ Keep open – follow more" : "↩ Not fixed – send it back")) + '</h2><p class="sub" style="margin:0 0 10px">' + e(j.no) + " · " + e(j.title) + "</p>" +
      '<div class="field"><label>' + (ok ? "Note (optional)" : ck ? "What to follow / check more" : "What is still wrong") + '</label><textarea id="mt-note"></textarea></div>' +
      (ok ? '<div class="eyebrow">✍️ Your signature (' + e(user().name || "") + ")</div>" + (user().signature ? '<label class="fuel-tog"><input type="checkbox" id="mt-mysig" checked> Use my saved signature <img class="sig-img" alt="" src="' + e(user().signature) + '" style="height:34px;vertical-align:middle"></label>' : "") +
        '<div id="mt-sigwrap"' + (user().signature ? " hidden" : "") + ">" + sigBox("mt-sig", "Sign here") + "</div>" +
        (j.vendor && !j.vendorSig ? compSigHtml(j) : "") : "") +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn ' + (ok ? "primary" : "bad") + '" id="mt-go">' + (ok ? (j.respUid === me() ? "Sign and submit" : "Sign – done") : "Send back") + "</button></div>", function (box, close) {
      var pad = ok && box.querySelector("#mt-sig") ? A.signaturePad(box.querySelector("#mt-sig"), true) : null, vpad = ok && box.querySelector("#mt-vsig") ? A.signaturePad(box.querySelector("#mt-vsig")) : null;
      var my = box.querySelector("#mt-mysig");
      if (my) my.onchange = function () { box.querySelector("#mt-sigwrap").hidden = my.checked; };
      box.addEventListener("click", function (ev2) { var c2 = ev2.target.getAttribute && ev2.target.getAttribute("data-sigclr"); if (c2 === "mt-sig" && pad) pad.clear(); if (c2 === "mt-vsig" && vpad) vpad.clear(); });
      box.querySelector("#mt-go").onclick = function () {
        var note = box.querySelector("#mt-note").value.trim();
        if (!ok && !note) { A.toast("Write what is still wrong."); return; }
        var sig = "", vsig = "", vsn = "";
        if (ok) {
          sig = my && my.checked ? A.withStamp(user().signature) : pad && !pad.isEmpty() ? pad.toDataURL() : "";
          if (!sig) { A.toast("Please sign first."); return; }
          if (vpad) { vsn = box.querySelector("#mt-vsn").value.trim(); if (vpad.isEmpty() || !vsn) { A.toast("The company person writes their name and signs too."); return; } vsig = vpad.toDataURL(); }
        }
        close();
        var data = ok ? { status: "closed", confirmedAt: Date.now(), confirmedBy: user().name || "", confirmedByUid: me(), confirmNote: note, confirmSig: sig }
          : { status: "assigned", reopened: (j.reopened || 0) + 1, doneAt: null, confirmNote: note };
        if (vsig) { data.vendorSig = vsig; data.vendorSigName = vsn; data.vendorSigAt = Date.now(); }
        if (ok && ck && owner()) { data.verifiedAt = Date.now(); data.verifiedBy = user().name || ""; data.verifyNote = note; }
        upd(j, data, ok ? (ck ? "✅ Report accepted – done" : "Checked – fixed ✓") + (note ? ": " + note : "") : (ck ? "↩ Kept open – follow more: " : "Not fixed – sent back: ") + note, ok ? "Closed – thank you" : "Sent back to " + (j.assignName || j.vendor || "the office")).then(function () {
          var to = [j.doneByUid, j.assignUid, j.assignedByUid].filter(function (x, i, a) { return x && x !== me() && a.indexOf(x) === i; });
          if (!ok && !to.length) to = ["_office"];
          if (ok && T.mtOwner && T.mtOwner !== me()) A.ping([T.mtOwner], { title: "🔍 Verify: " + j.title, body: j.no + " · " + placeLabel(j) + " · done by " + (j.doneBy || "") + ", checked by " + (user().name || ""), href: "#/mt/j/" + j.id });
          if (ok) advancePlan(j);
          if (to.length) A.ping(to, { title: ok ? "👍 Confirmed fixed: " + j.title : "↩ Not fixed: " + j.title, body: j.no + " · " + (note || "") + " · " + (user().name || ""), href: "#/mt/j/" + j.id, prio: ok ? "" : "high" });
        }).catch(function () {});
      };
    });
  }
  /** 8.9.19: ask EZ Management for money – KD goes only to mtcost (EZ Management only), the job just says "waiting". */
  function moneySheet(j) {
    T.qph = [];
    A.sheet('<h2 style="margin:0 0 4px">💰 Needs money</h2><p class="sub" style="margin:0 0 10px">' + e(j.no) + " · " + e(j.title) + " – goes to EZ Management for approval. Only EZ Management sees the amount; the work waits until he approves.</p>" +
      '<div class="field"><label>Amount KD</label><input id="mt-kd" type="number" inputmode="decimal" min="0" step="0.001" placeholder="e.g. 45.000"></div>' +
      '<div class="field"><label>For</label><select id="mt-for" data-nosearch>' + FOR.map(function (f) { return "<option>" + e(f) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label>Details (what, which shop / company)</label><textarea id="mt-mnote" placeholder="e.g. New AC compressor from Al Ghanim, fitting included"></textarea></div>' +
      '<div class="eyebrow">Quotation / bill – photo or PDF (up to 4)</div><div class="wh-photos" id="mt-qph"></div>' +
      '<div class="row" style="margin-bottom:10px"><label class="btn small">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-mt-qfile hidden></label>' +
      '<label class="btn small">Choose photo / PDF<input type="file" accept="image/*,application/pdf,.pdf" multiple data-mt-qfile hidden></label></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="mt-go">Send to EZ Management</button></div>', function (box, close) {
      qDraw();
      box.querySelector("#mt-go").onclick = function () {
        var amt = Number(box.querySelector("#mt-kd").value), forWhat = box.querySelector("#mt-for").value, note = box.querySelector("#mt-mnote").value.trim();
        if (!(amt > 0)) { A.toast("Type the amount in KD."); return; }
        if (!note) { A.toast("Write what the money is for."); return; }
        var b = box.querySelector("#mt-go"); b.disabled = true; b.textContent = "Sending…";
        var ref = db().collection("mtcost").doc();
        saveFiles(function (t) { b.textContent = t; }).then(function (files) { return ref.set({ jobId: j.id, jobNo: j.no || "", title: j.title || "", placeName: placeLabel(j), amount: Math.round(amt * 1000) / 1000, forWhat: forWhat, note: note,
          photos: qPhotos(), files: files, by: user().name || "", byUid: me(), at: Date.now(), status: "waiting" }); }).then(function () {
          close();
          return upd(j, { money: "waiting", moneyNote: "", moneyAt: Date.now() }, "💰 Cost sent to EZ Management for approval", "Sent to EZ Management – the work waits for his OK");
        }).then(function () {
          T.qph = [];
          if (T.mtOwner && T.mtOwner !== me()) A.ping([T.mtOwner], { title: "💰 Approve " + kd(amt) + " KD: " + j.title, body: j.no + " · " + placeLabel(j) + " · " + forWhat + " · " + note + " · asked by " + (user().name || ""), href: "#/mt/j/" + j.id, prio: "high" });
        }).catch(function (er) { b.disabled = false; b.textContent = "Send to EZ Management"; A.toast(er.pdf ? er.message : errText(er), 8000); });
      };
    });
  }
  // 8.9.197 quotations / receipts: photos stay inside mtcost / mtpay, a PDF is saved in parts in mtfiles (only the main EZ Management account reads them)
  var MAXQ = 4;
  function qPhotos() { return T.qph.filter(function (d) { return typeof d === "string"; }); }
  function saveFiles(step) {
    var K = window.EZLeave.files, list = T.qph.filter(function (d) { return typeof d !== "string"; }), out = [];
    return list.reduce(function (ch, d, i) {
      return ch.then(function () {
        if (d.ids) { out.push({ name: d.name, size: d.size, ids: d.ids }); return; } // saved by an earlier try
        step("Uploading PDF " + (i + 1) + " of " + list.length + "…");
        var ids = [], parts = [];
        for (var k = 0; k < d.data.length; k += K.PART) parts.push(d.data.slice(k, k + K.PART));
        return parts.reduce(function (c2, t) {
          return c2.then(function () { var r = db().collection("mtfiles").doc(); return r.set({ data: t, ownerUid: me(), createdAt: Date.now() }).then(function () { ids.push(r.id); }); });
        }, Promise.resolve()).then(function () { d.ids = ids; out.push({ name: d.name, size: d.size, ids: ids }); });
      });
    }, Promise.resolve()).then(function () { return out; }, function (er) {
      if (er && er.code === "permission-denied") { er = new Error("PDF files need the server update first (EZ-server-update.bat). Until then remove the PDF and add a photo."); er.pdf = true; }
      throw er;
    });
  }
  function fileBtns(x, kind) {
    return (x.files || []).map(function (f, i) { return '<div class="lv-pdf"><button type="button" class="btn lv-pdfb" data-mt="q-open" data-k="' + kind + '" data-id="' + e(x.id) + '" data-i="' + i + '">📄 <span>' + e(f.name) + "</span><small>" + window.EZLeave.files.size(f.size) + "</small></button></div>"; }).join("");
  }
  function qDraw() {
    var box = document.getElementById("mt-qph");
    if (box) box.innerHTML = T.qph.map(function (d, i) { return '<div class="wh-ph">' + (typeof d === "string" ? '<img alt="Quotation" src="' + d + '">' : '<div class="lv-pdft">📄<span>' + e(d.name) + "</span></div>") + '<button type="button" class="wh-ph-x" data-mt="qph-x" data-i="' + i + '" aria-label="Remove">×</button></div>'; }).join("");
  }
  /** EZ Management's own card on the job page: every money request with Approve / Not approved */
  function paysOf(j) { return T.pays.filter(function (x) { return x.jobId === j.id; }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); }); }
  function approvedOf(j) { return costsOf(j).filter(function (c) { return c.status === "approved"; }).reduce(function (a, c) { return a + (Number(c.amount) || 0); }, 0); }
  function paidOf(j) { return paysOf(j).reduce(function (a, x) { return a + (Number(x.amount) || 0); }, 0); }
  function ownerPays(j) {
    var ps = paysOf(j), ap = approvedOf(j), pd = paidOf(j);
    return '<div class="card stack mt-cost"><div class="spread"><div class="eyebrow">💵 Payment – only you see this</div><b>' + (pd ? kd(pd) + " KD paid" : ap ? "Not paid yet" : "No cost") + "</b></div>" +
      (ap && pd < ap - 0.0005 ? '<div class="sub" style="margin:0">Approved ' + kd(ap) + " KD · still to pay " + kd(ap - pd) + " KD</div>" : "") +
      ps.map(function (x) {
        return '<div class="mt-cost-row"><div class="spread"><b>' + kd(x.amount) + " KD · " + e(x.method || "") + '</b><span class="sub" style="margin:0">' + e(A.fmtDate(x.date)) + "</span></div>" +
          "<div>Paid to " + e(x.paidTo || "—") + (x.ref ? " · Ref " + e(x.ref) : "") + (x.note ? " · " + e(x.note) : "") + "</div>" +
          ((x.photos || []).length ? '<div class="wh-photos view">' + x.photos.map(function (d) { return '<div class="wh-ph"><img alt="Receipt" src="' + d + '" data-mt-qview="1" style="cursor:zoom-in"></div>'; }).join("") + "</div>" : "") + fileBtns(x, "pay") +
          '<div><button class="link" data-mt="pay-del" data-id="' + e(j.id) + '" data-p="' + e(x.id) + '">Delete this payment</button></div></div>';
      }).join("") +
      '<div class="btn-row"><button class="btn' + (ap && !pd ? " primary" : "") + '" data-mt="pay" data-id="' + e(j.id) + '">💵 Mark paid</button><a class="btn" href="#/mt/pay">Maintenance expenses →</a></div></div>';
  }
  function paySheet(j) {
    T.qph = [];
    var ap = approvedOf(j), pd = paidOf(j);
    A.sheet('<h2 style="margin:0 0 4px">💵 Mark paid</h2><p class="sub" style="margin:0 0 10px">' + e(j.no) + " · " + e(j.title) + " – goes to your Maintenance expenses (only you see it).</p>" +
      '<div class="grid2"><div class="field"><label>Amount KD</label><input id="py-kd" type="number" inputmode="decimal" min="0" step="0.001" value="' + (ap > pd ? kd(ap - pd) : "") + '"></div>' +
      '<div class="field"><label>Date paid</label><input id="py-d" type="date" value="' + A.today() + '" max="' + A.today() + '"></div></div>' +
      '<div class="field"><label>How</label><select id="py-m" data-nosearch>' + PAYM.map(function (m) { return "<option>" + e(m) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label>Paid to</label><input id="py-to" value="' + e(j.vendor || "") + '" placeholder="e.g. Al Noor AC Services, shop name, staff name"></div>' +
      '<div class="field"><label>Invoice / reference (optional)</label><input id="py-ref"></div>' +
      '<div class="field"><label>Note (optional)</label><input id="py-note"></div>' +
      '<div class="eyebrow">Receipt / invoice – photo or PDF (up to 4)</div><div class="wh-photos" id="mt-qph"></div>' +
      '<div class="row" style="margin-bottom:10px"><label class="btn small">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-mt-qfile hidden></label>' +
      '<label class="btn small">Choose photo / PDF<input type="file" accept="image/*,application/pdf,.pdf" multiple data-mt-qfile hidden></label></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="py-go">Save payment</button></div>', function (box, close) {
      qDraw();
      box.querySelector("#py-go").onclick = function () {
        var amt = Number(box.querySelector("#py-kd").value), d = box.querySelector("#py-d").value;
        if (!(amt > 0)) { A.toast("Type the amount paid."); return; }
        if (!d) { A.toast("Choose the date."); return; }
        var b = box.querySelector("#py-go"); b.disabled = true; b.textContent = "Saving…";
        saveFiles(function (t) { b.textContent = t; }).then(function (files) { return db().collection("mtpay").add({ jobId: j.id, jobNo: j.no || "", title: j.title || "", placeName: placeLabel(j), place: j.place || "", cat: j.cat || "", service: !!j.planId,
          date: d, amount: Math.round(amt * 1000) / 1000, method: box.querySelector("#py-m").value, paidTo: box.querySelector("#py-to").value.trim(), ref: box.querySelector("#py-ref").value.trim(),
          note: box.querySelector("#py-note").value.trim(), photos: qPhotos(), files: files, at: Date.now(), by: user().name || "" }); }).then(function () {
          close(); T.qph = []; A.toast("Saved in Maintenance expenses"); A.route();
        }).catch(function (er) { b.disabled = false; b.textContent = "Save payment"; A.toast(er.pdf ? er.message : errText(er), 8000); });
      };
    });
  }
  /** 8.9.21 (owner: "paid maintenance and expenses together, what for what, month-wise and overall"): rows from mtpay + paid expenses */
  function loadExp() {
    if (T.exp && Date.now() - T.expAt < 60e3) return;
    T.expAt = Date.now();
    db().collection("expenses").where("status", "==", "paid").get().then(function (q) {
      T.exp = q.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); A.refresh();
    }).catch(function () { T.exp = []; });
  }
  function rows() {
    var out = T.pays.map(function (x) {
      return { src: "Maintenance", date: String(x.date || ""), no: x.jobNo, kind: x.service ? "Regular service" : catName(x.cat).replace(/^\S+\s/, ""), what: x.title + (x.note ? " - " + x.note : ""),
        where: x.placeName || "", to: x.paidTo || "", how: x.method || "", ref: x.ref || "", amount: Number(x.amount) || 0, href: "#/mt/j/" + x.jobId };
    });
    (T.exp || []).forEach(function (x) {
      var d = x.paidAt && A.dateOf ? A.dateOf(x.paidAt) : x.date || "";
      out.push({ src: "Expense", date: d, no: x.no || "", kind: x.category || "Other", what: x.desc || "", where: x.plate ? "Vehicle " + x.plate : x.place || "",
        to: x.ownerName || "", how: x.paidMethod || "", ref: x.paidRef || "", amount: Number(x.paidAmount || x.amount) || 0, href: "#/exp/x/" + x.id });
    });
    return out.sort(function (a, b) { return a.date.localeCompare(b.date); });
  }
  function lastMonths(n) { var m = [], d = new Date(); for (var i = 0; i < n; i++) { var x = new Date(d.getFullYear(), d.getMonth() - i, 1); m.push(x.getFullYear() + "-" + ("0" + (x.getMonth() + 1)).slice(-2)); } return m; }
  function sumBy(list, f) { var o = {}; list.forEach(function (r) { var k = f(r); o[k] = (o[k] || 0) + r.amount; }); return o; }
  function bars(o) {
    var ks = Object.keys(o), mx = Math.max.apply(null, ks.map(function (k) { return o[k]; }).concat([1]));
    return ks.sort(function (a, b) { return o[b] - o[a]; }).map(function (k) { return '<div class="mt-bar"><span>' + e(k) + '</span><i style="width:' + Math.round(o[k] / mx * 100) + '%"></i><b>' + kd(o[k]) + "</b></div>"; }).join("");
  }
  function viewPays() {
    if (!owner()) return back("#/mt", "Maintenance") + '<div class="card empty"><b>Only EZ Management sees this.</b></div>';
    loadExp();
    var mk = T.payM || A.today().slice(0, 7), all = rows(), inc = T.payInc !== false, overall = mk === "all";
    var use = all.filter(function (r) { return inc || r.src === "Maintenance"; });
    var head = back("#/mt", "Maintenance") + '<h1>💵 Maintenance & expenses</h1><p class="sub">🔒 Only you. Paid maintenance jobs' + (inc ? " and paid company expenses" : "") + " – what for, where, how paid.</p>" +
      '<div class="chips" style="margin-bottom:8px"><button class="chip' + (overall ? " on" : "") + '" data-mt-pm="all">📊 Overall (12 months)</button>' + lastMonths(6).map(function (m) {
        return '<button class="chip' + (m === mk ? " on" : "") + '" data-mt-pm="' + m + '">' + e(A.monthLabel ? A.monthLabel(m) : m) + "</button>"; }).join("") + "</div>" +
      '<label class="fuel-tog" style="margin-bottom:10px"><input type="checkbox" data-mt-inc' + (inc ? " checked" : "") + "> Add company expenses (Expenses section)</label>" +
      (T.exp ? "" : '<p class="sub">Loading expenses…</p>') +
      '<div class="btn-row" style="margin:6px 0 12px"><button class="btn primary" data-mt="pay-pdf">⬇ PDF</button>' + (A.canShare() ? '<button class="btn" data-mt="pay-share">Share PDF</button>' : "") + '<button class="btn" data-mt="pay-xlsx">⬇ Excel</button></div>';
    if (overall) {
      var ms = lastMonths(12).reverse(), mt = 0, ex = 0;
      var tbl = ms.map(function (m) {
        var r = use.filter(function (x) { return x.date.slice(0, 7) === m; }), a1 = r.filter(function (x) { return x.src === "Maintenance"; }).reduce(function (s2, x) { return s2 + x.amount; }, 0), a2 = r.filter(function (x) { return x.src === "Expense"; }).reduce(function (s2, x) { return s2 + x.amount; }, 0);
        mt += a1; ex += a2;
        return '<tr data-mt-pm="' + m + '" style="cursor:pointer"><td>' + e(A.monthLabel ? A.monthLabel(m) : m) + '</td><td class="r">' + kd(a1) + "</td>" + (inc ? '<td class="r">' + kd(a2) + "</td>" : "") + '<td class="r"><b>' + kd(a1 + a2) + "</b></td></tr>";
      }).join("");
      var yr = use.filter(function (x) { return ms.indexOf(x.date.slice(0, 7)) >= 0; });
      return head + '<div class="kpis">' + A.kpi("Maintenance", kd(mt), "KD", "12 months") + (inc ? A.kpi("Expenses", kd(ex), "KD", "12 months") : "") + A.kpi("Total", kd(mt + ex), "KD", "") + "</div>" +
        '<div class="section-title"><h2>Month by month</h2></div><div class="card flush table-wrap"><table><thead><tr><th>Month</th><th class="r">Maintenance</th>' + (inc ? '<th class="r">Expenses</th>' : "") + '<th class="r">Total KD</th></tr></thead><tbody>' + tbl +
        '<tr class="tot"><td><b>Total</b></td><td class="r"><b>' + kd(mt) + "</b></td>" + (inc ? '<td class="r"><b>' + kd(ex) + "</b></td>" : "") + '<td class="r"><b>' + kd(mt + ex) + "</b></td></tr></tbody></table></div>" +
        '<div class="grid2" style="margin-top:12px"><div class="card stack"><div class="eyebrow">What for (12 months)</div>' + bars(sumBy(yr, function (r) { return r.kind; })) + '</div><div class="card stack"><div class="eyebrow">Where</div>' + bars(sumBy(yr, function (r) { return r.where || "—"; })) + "</div></div>";
    }
    var list = use.filter(function (r) { return r.date.slice(0, 7) === mk; });
    var tm = list.filter(function (r) { return r.src === "Maintenance"; }).reduce(function (a2, r) { return a2 + r.amount; }, 0), te = list.filter(function (r) { return r.src === "Expense"; }).reduce(function (a2, r) { return a2 + r.amount; }, 0);
    var unpaid = T.list.filter(function (j) { return approvedOf(j) > paidOf(j) + 0.0005 && j.status !== "cancelled"; });
    return head + '<div class="kpis">' + A.kpi("Maintenance", kd(tm), "KD", list.filter(function (r) { return r.src === "Maintenance"; }).length + " paid") + (inc ? A.kpi("Expenses", kd(te), "KD", list.filter(function (r) { return r.src === "Expense"; }).length + " paid") : "") +
      A.kpi("Total", kd(tm + te), "KD", "") + A.kpi("Approved, not paid", kd(unpaid.reduce(function (a2, j) { return a2 + approvedOf(j) - paidOf(j); }, 0)), "KD", unpaid.length + " job" + (unpaid.length === 1 ? "" : "s")) + "</div>" +
      (list.length ? '<div class="grid2"><div class="card stack"><div class="eyebrow">What for</div>' + bars(sumBy(list, function (r) { return r.kind; })) + '</div><div class="card stack"><div class="eyebrow">Where</div>' + bars(sumBy(list, function (r) { return r.where || "—"; })) + "</div></div>" +
        '<div class="section-title"><h2>Every payment</h2></div><div class="card flush list">' + list.map(function (r) {
          return '<a class="item" href="' + e(r.href) + '"><div class="main"><div class="t">' + (r.src === "Maintenance" ? "🛠️ " : "🧾 ") + e(r.kind) + " · " + e(r.what) + '</div><div class="s">' + e(A.fmtDate(r.date)) + " · " + e(r.no) + (r.where ? " · " + e(r.where) : "") + (r.to ? " · " + (r.src === "Expense" ? "by " : "to ") + e(r.to) : "") + (r.how ? " · " + e(r.how) : "") + "</div></div>" +
            '<div class="amt"><b>' + kd(r.amount) + "</b></div></a>"; }).join("") + "</div>" : '<div class="card empty"><b>Nothing paid this month</b>Open a finished job and tap 💵 Mark paid.</div>') +
      (unpaid.length ? '<div class="section-title"><h2>Approved but not paid yet</h2></div><div class="card flush list">' + unpaid.map(function (j) {
        return '<a class="item" href="#/mt/j/' + e(j.id) + '"><div class="main"><div class="t">' + e(j.title) + '</div><div class="s">' + e(j.no) + " · " + e(placeLabel(j)) + '</div></div><div class="amt">' + kd(approvedOf(j) - paidOf(j)) + "</div></a>"; }).join("") + "</div>" : "");
  }
  function payPdf(share) {
    var jsPDF = window.jspdf && window.jspdf.jsPDF, mk = T.payM || A.today().slice(0, 7), inc = T.payInc !== false, overall = mk === "all";
    var use = rows().filter(function (r) { return inc || r.src === "Maintenance"; }), ms = overall ? lastMonths(12).reverse() : [mk];
    var list = use.filter(function (r) { return ms.indexOf(r.date.slice(0, 7)) >= 0; });
    if (!list.length) { A.toast("Nothing paid in this period."); return; }
    var doc = safeDoc(new jsPDF({ unit: "mm", format: "a4", compress: true })), W = 210, M = 14, y = 16, red = [200, 16, 46];
    var label = overall ? (A.monthLabel ? A.monthLabel(ms[0]) + " - " + A.monthLabel(ms[ms.length - 1]) : ms[0] + " - " + ms[ms.length - 1]) : (A.monthLabel ? A.monthLabel(mk) : mk);
    var tm = 0, te = 0; list.forEach(function (r) { if (r.src === "Maintenance") tm += r.amount; else te += r.amount; });
    doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.setTextColor(red[0], red[1], red[2]); doc.text(inc ? "MAINTENANCE & EXPENSES REPORT" : "MAINTENANCE EXPENSES", M, y);
    doc.setFontSize(10); doc.setTextColor(40, 40, 40); doc.text((A.C.companyName || "") + " · " + label, W - M, y, { align: "right" });
    y += 7; doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.text("Prepared by " + (user().name || "") + " · " + A.fmtDate(A.today()), M, y);
    y += 5; doc.setDrawColor(red[0], red[1], red[2]); doc.setLineWidth(0.6); doc.line(M, y, W - M, y); y += 7;
    doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text("Maintenance " + kd(tm) + " KD" + (inc ? "   ·   Expenses " + kd(te) + " KD   ·   Total " + kd(tm + te) + " KD" : ""), M, y); y += 8;
    var table = function (cols, data, bold) {
      var hd = function () { doc.setFillColor(red[0], red[1], red[2]); doc.rect(M, y, W - 2 * M, 7, "F"); doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(8.5);
        var x = M; cols.forEach(function (c) { doc.text(c[0], c[2] ? x + c[1] - 1.5 : x + 1.5, y + 4.8, c[2] ? { align: "right" } : undefined); x += c[1]; }); y += 7; doc.setTextColor(30, 30, 30); doc.setFont("helvetica", "normal"); };
      hd();
      data.forEach(function (cells, i) {
        doc.setFontSize(8); doc.setFont("helvetica", bold && i === data.length - 1 ? "bold" : "normal");
        var lines = cells.map(function (t, k) { return doc.splitTextToSize(String(t == null ? "" : t), cols[k][1] - 3); }), h = Math.max.apply(null, lines.map(function (l) { return l.length; })) * 3.6 + 3;
        if (y + h > 280) { doc.addPage(); y = 16; hd(); doc.setFontSize(8); }
        if (i % 2) { doc.setFillColor(246, 246, 246); doc.rect(M, y, W - 2 * M, h, "F"); }
        var x = M; lines.forEach(function (l, k) { doc.text(l, cols[k][2] ? x + cols[k][1] - 1.5 : x + 1.5, y + 4, cols[k][2] ? { align: "right" } : undefined); x += cols[k][1]; }); y += h;
      });
      y += 6;
    };
    var sec = function (t) { if (y > 262) { doc.addPage(); y = 16; } doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(red[0], red[1], red[2]); doc.text(t, M, y); doc.setTextColor(30, 30, 30); y += 3; };
    if (overall) {
      sec("A. MONTH BY MONTH");
      var rowsM = ms.map(function (m) { var r = list.filter(function (x) { return x.date.slice(0, 7) === m; }), a1 = 0, a2 = 0; r.forEach(function (x) { if (x.src === "Maintenance") a1 += x.amount; else a2 += x.amount; }); return [A.monthLabel ? A.monthLabel(m) : m, kd(a1)].concat(inc ? [kd(a2)] : []).concat([kd(a1 + a2)]); });
      rowsM.push(["Total", kd(tm)].concat(inc ? [kd(te)] : []).concat([kd(tm + te)]));
      table([["Month", 60], ["Maintenance KD", 40, 1]].concat(inc ? [["Expenses KD", 40, 1]] : []).concat([["Total KD", inc ? 42 : 82, 1]]), rowsM, true);
    }
    sec((overall ? "B" : "A") + ". WHAT FOR");
    var k = sumBy(list, function (r) { return r.src + " | " + r.kind; });
    table([["Type", 40], ["What for", 102], ["KD", 40, 1]], Object.keys(k).sort(function (a2, b2) { return k[b2] - k[a2]; }).map(function (x) { var p2 = x.split(" | "); return [p2[0], p2[1], kd(k[x])]; }).concat([["", "Total", kd(tm + te)]]), true);
    sec((overall ? "C" : "B") + ". EVERY PAYMENT");
    table([["Date", 18], ["Type", 20], ["No.", 22], ["What for", 50], ["Where", 28], ["To / by · how", 30], ["KD", 14, 1]], list.map(function (r) {
      return [A.fmtDate(r.date), r.src, r.no, r.kind + ": " + r.what, r.where, (r.to || "") + (r.how ? " · " + r.how : "") + (r.ref ? " · " + r.ref : ""), kd(r.amount)];
    }).concat([["", "", "", "Total", "", "", kd(tm + te)]]), true);
    if (y > 250) { doc.addPage(); y = 20; }
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.text("Prepared and verified by", M, y + 4); doc.text("Received by (Accounts / Management)", W / 2 + 4, y + 4);
    if (user().signature) { try { doc.addImage(user().signature, "PNG", M, y + 6, 40, 15); } catch (er) {} }
    EZPdf.coStamp(doc, M + 58, y + 14, 24);
    doc.line(M, y + 24, M + 70, y + 24); doc.line(W / 2 + 4, y + 24, W / 2 + 74, y + 24); doc.text(user().name || "", M, y + 29); doc.text("Name / date", W / 2 + 4, y + 29);
    var n = doc.getNumberOfPages();
    for (var pg = 1; pg <= n; pg++) { doc.setPage(pg); doc.setFontSize(7.5); doc.setTextColor(120, 120, 120); doc.text((inc ? "Maintenance & expenses " : "Maintenance expenses ") + label + " · page " + pg + " of " + n, W / 2, 292, { align: "center" }); }
    var blob = doc.output("blob"), name = (inc ? "Maintenance and expenses " : "Maintenance expenses ") + (overall ? "12 months " + A.today().slice(0, 7) : mk) + ".pdf";
    if (share) A.shareFile(blob, name, name.replace(/\.pdf$/, "")); else A.saveFile(blob, name);
  }
  function payXlsx() {
    if (!window.EZBackup) return;
    var inc = T.payInc !== false, use = rows().filter(function (r) { return inc || r.src === "Maintenance"; }), ms = lastMonths(12).reverse();
    var month = [["Month", "Maintenance KD", "Expenses KD", "Total KD"]].concat(ms.map(function (m) { var r = use.filter(function (x) { return x.date.slice(0, 7) === m; }), a1 = 0, a2 = 0; r.forEach(function (x) { if (x.src === "Maintenance") a1 += x.amount; else a2 += x.amount; }); return [m, a1, a2, a1 + a2]; }));
    var k = sumBy(use, function (r) { return r.src + " | " + r.kind; });
    var what = [["Type", "What for", "KD"]].concat(Object.keys(k).sort().map(function (x) { var p2 = x.split(" | "); return [p2[0], p2[1], k[x]]; }));
    var all = [["Date", "Month", "Type", "No.", "What for", "Details", "Where", "To / by", "How", "Reference", "KD"]].concat(use.map(function (r) { return [r.date, r.date.slice(0, 7), r.src, r.no, r.kind, r.what, r.where, r.to, r.how, r.ref, r.amount]; }));
    A.saveFile(window.EZBackup.xlsx([{ name: "Month by month", rows: month }, { name: "What for", rows: what }, { name: "Every payment", rows: all }]), (inc ? "Maintenance and expenses " : "Maintenance expenses ") + A.today() + ".xlsx");
  }
  function ownerCosts(j) {
    var list = costsOf(j);
    if (!list.length) return "";
    return '<div class="card stack mt-cost"><div class="spread"><div class="eyebrow">💰 Money – only you see this</div><b>' + kd(list.filter(function (c) { return c.status === "approved"; }).reduce(function (a, c) { return a + (Number(c.amount) || 0); }, 0)) + " KD approved</b></div>" +
      list.map(function (c) {
        return '<div class="mt-cost-row ' + e(c.status) + '"><div class="spread"><b class="mt-kd">' + kd(c.amount) + ' KD</b><span class="status ' + (c.status === "approved" ? "good" : c.status === "rejected" ? "bad" : "warn") + '">' +
          (c.status === "approved" ? "Approved" : c.status === "rejected" ? "Not approved" : "Waiting for you") + "</span></div>" +
          '<div>' + e(c.forWhat || "") + " · " + e(c.note || "") + '</div><div class="sub" style="margin:0;font-size:12.5px">Asked by ' + e(c.by || "") + " · " + e(new Date(c.at).toLocaleString()) + (c.reason ? " · Reason: " + e(c.reason) : "") + "</div>" +
          ((c.photos || []).length ? '<div class="wh-photos view">' + c.photos.map(function (d, i) { return '<div class="wh-ph"><img alt="Quotation" src="' + d + '" data-mt-qview="' + e(c.id) + '" data-i="' + i + '" style="cursor:zoom-in"></div>'; }).join("") + "</div>" : "") + fileBtns(c, "cost") +
          (c.asked ? '<div class="banner info" style="margin:0">📨 Sent to ' + e(c.asked.to) + " for approval · " + e(new Date(c.asked.at).toLocaleString()) + (c.asked.note ? " · " + e(c.asked.note) : "") + "</div>" : "") +
          (c.status === "waiting" ? '<div class="btn-row">' + (c.asked ? '<button class="btn primary" data-mt="cost-ok" data-id="' + e(j.id) + '" data-c="' + e(c.id) + '" data-by="1">✅ ' + e(c.asked.to) + ' approved</button><button class="btn bad" data-mt="cost-no" data-id="' + e(j.id) + '" data-c="' + e(c.id) + '" data-by="1">❌ ' + e(c.asked.to) + " said no</button>"
            : '<button class="btn primary" data-mt="cost-ok" data-id="' + e(j.id) + '" data-c="' + e(c.id) + '">✅ Approve</button><button class="btn bad" data-mt="cost-no" data-id="' + e(j.id) + '" data-c="' + e(c.id) + '">❌ Not approved</button>') +
            '<button class="btn" data-mt="cost-ask" data-id="' + e(j.id) + '" data-c="' + e(c.id) + '">📨 ' + (c.asked ? "Send again" : "Ask boss / accounts") + "</button></div>" : "") + "</div>";
      }).join("") + "</div>";
  }
  function decide(j, c, ok, byBoss) {
    var who = byBoss && c.asked ? c.asked.to : "";
    var go = function (reason) {
      if (who) reason = (ok ? "Approved by " : "Refused by ") + who + (reason ? ": " + reason : "");
      db().collection("mtcost").doc(c.id).update({ status: ok ? "approved" : "rejected", decidedAt: Date.now(), reason: reason || "" }).then(function () {
        c.status = ok ? "approved" : "rejected"; c.decidedAt = Date.now(); c.reason = reason || "";
        return upd(j, { money: ok ? "approved" : "rejected", moneyNote: reason || "", moneyAsk: "" }, ok ? "💰 Cost approved" + (who ? " (" + who + ")" : " by EZ Management") : "💰 Cost not approved" + (reason ? ": " + reason : ""), ok ? "Approved – they can go ahead" : "Not approved");
      }).then(function () {
        var to = [c.byUid, j.assignUid, j.assignedByUid].filter(function (x, i, a) { return x && x !== me() && a.indexOf(x) === i; });
        if (to.length) A.ping(to, { title: ok ? "💰 Cost approved – go ahead: " + j.title : "💰 Cost not approved: " + j.title, body: j.no + (reason ? " · " + reason : ""), href: "#/mt/j/" + j.id, prio: ok ? "" : "high" });
      }).catch(function (er) { A.toast(errText(er), 6000); });
    };
    if (ok) return go(who ? (prompt("Note (optional) – e.g. who approved and how:") || "") : "");
    A.sheet('<h2 style="margin:0 0 8px">❌ Not approved</h2><div class="field"><label>Reason / what to do instead</label><textarea id="mt-why" placeholder="e.g. Too expensive – get another quotation"></textarea></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn bad" id="mt-go">Send</button></div>', function (box, close) {
      box.querySelector("#mt-go").onclick = function () { var r = box.querySelector("#mt-why").value.trim(); if (!r) { A.toast("Write the reason."); return; } close(); go(r); };
    });
  }
  function ownerSide() {
    if (!A || !A.st.user || !owner()) return;
    // the main EZ Management account's app tells the others where money requests go (his uid only, no other detail)
    if (T.mtOwner !== me() && !T.mtSet) { T.mtSet = true; db().collection("settings").doc("appcfg").set({ mtOwner: me() }, { merge: true }).catch(function () { T.mtSet = false; }); }
    if (!T.payUnsub) T.payUnsub = db().collection("mtpay").onSnapshot(function (s) {
      T.pays = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); A.refresh();
    }, function () {});
    if (!T.costUnsub) T.costUnsub = db().collection("mtcost").onSnapshot(function (s) {
      T.costs = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); A.refresh();
    }, function () {});
  }
  // ------------------------------------------------------------------ 8.9.20 owner verification

  function verifySheet(j, ok) {
    A.sheet('<h2 style="margin:0 0 4px">' + (ok ? "🔍 Verify – all correct" : "↩ Not OK – open the job again") + '</h2><p class="sub" style="margin:0 0 10px">' + e(j.no) + " · " + e(j.title) + "</p>" +
      '<div class="field"><label>' + (ok ? "Note (optional)" : "What is wrong") + '</label><textarea id="mt-note"></textarea></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn ' + (ok ? "primary" : "bad") + '" id="mt-go">' + (ok ? "Verified" : "Open again") + "</button></div>", function (box, close) {
      box.querySelector("#mt-go").onclick = function () {
        var note = box.querySelector("#mt-note").value.trim();
        if (!ok && !note) { A.toast("Write what is wrong."); return; }
        close();
        var data = ok ? { verifiedAt: Date.now(), verifiedBy: user().name || "", verifyNote: note }
          : { status: j.assignUid || j.vendor ? "assigned" : "open", reopened: (j.reopened || 0) + 1, doneAt: null, confirmedAt: null, verifyNote: note };
        upd(j, data, ok ? "✔ Verified by EZ Management" + (note ? ": " + note : "") : "↩ EZ Management: not OK – opened again: " + note, ok ? "Verified" : "Opened again").then(function () {
          if (ok) advancePlan(j);
          var to = [j.doneByUid, j.assignUid, j.assignedByUid, j.confirmedByUid].filter(function (x, i, a) { return x && x !== me() && a.indexOf(x) === i; });
          if (!ok && to.length) A.ping(to, { title: "↩ EZ Management: not OK – " + j.title, body: j.no + " · " + note, href: "#/mt/j/" + j.id, prio: "high" });
        }).catch(function () {});
      };
    });
  }

  // ------------------------------------------------------------------ 8.9.20 regular services (plans)

  function planOf(id) { return P.list.filter(function (x) { return x.id === id; })[0] || null; }
  function everyTxt(p) { var n = Number(p.every) || 1, u = p.unit || "months"; return n + " " + (n === 1 ? u.replace(/s$/, "") : u); }
  function addTo(ds, n, unit) {
    var d = new Date(ds + "T12:00:00");
    if (unit === "days") d.setDate(d.getDate() + n); else if (unit === "weeks") d.setDate(d.getDate() + 7 * n); else d.setMonth(d.getMonth() + n);
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function planState(p) {
    if (p.active === false) return ["Paused", ""];
    var oj = T.list.filter(function (j) { return j.planId === p.id && live(j); })[0];
    if (oj) return ["Job open " + (oj.no || ""), "info", oj];
    if (!p.next) return ["No date", "warn"];
    if (p.next < A.today()) return ["Overdue", "bad"];
    if (p.next <= addDays(LEAD)) return ["Due " + A.fmtDate(p.next), "warn"];
    return ["Next " + A.fmtDate(p.next), "good"];
  }
  function viewPlans() {
    var list = P.list.slice().sort(function (a, b) { return (a.active === false) - (b.active === false) || String(a.next || "9").localeCompare(String(b.next || "9")); });
    return back("#/mt", "Maintenance") + '<div class="spread"><h1>🔁 Services</h1>' + (office() ? '<a class="btn primary" href="#/mt/plan/new">+ Add a service</a>' : "") + "</div>" +
      '<p class="sub">Regular work like the water dispenser filter or the frozen room service. ' + LEAD + " days before it is due the app makes the job by itself and gives it to the person; when it is done, checked and verified the next date moves on.</p>" +
      (!P.loaded ? '<div class="card empty"><b>Loading…</b></div>' : list.length ? '<div class="card flush list">' + list.map(function (p) {
        var st = planState(p);
        return '<div class="item"><a class="main" href="#/mt/plan/' + e(p.id) + '" style="color:inherit;text-decoration:none"><div class="t">' + e(p.name) + '</div><div class="s">' + e(p.placeName || "") + (p.area ? " · " + e(p.area) : "") +
          " · every " + e(everyTxt(p)) + " · " + e(p.vendor ? "🏗️ " + p.vendor : p.assignName ? "👷 " + p.assignName : "no person yet") + (p.lastDone ? " · last done " + e(A.fmtDate(p.lastDone)) : "") + "</div></a>" +
          '<div class="amt">' + (st[2] ? '<a class="status ' + st[1] + '" href="#/mt/j/' + e(st[2].id) + '">' + e(st[0]) + "</a>" : '<span class="status ' + st[1] + '">' + e(st[0]) + "</span>") +
          (office() && !st[2] && p.active !== false ? '<br><button class="btn small" style="margin-top:6px" data-mt="plan-job" data-p="' + e(p.id) + '">Make the job now</button>' : "") + "</div></div>";
      }).join("") + "</div>" : '<div class="card empty"><b>No services yet</b>' + (office() ? "Tap + Add a service – e.g. Water dispenser filter every 3 months, Frozen room service every month." : "The office adds them.") + "</div>");
  }
  function viewPlanForm(id) {
    if (!office()) return back("#/mt/plans", "Services") + '<div class="card empty"><b>Only the office adds or changes services.</b></div>';
    var p = id && id !== "new" ? planOf(id) : null;
    if (id && id !== "new" && !p) return back("#/mt/plans", "Services") + '<div class="card empty"><b>' + (P.loaded ? "Not found" : "Loading…") + "</b></div>";
    p = p || { every: 1, unit: "months", next: A.today(), cat: "", place: "", active: true };
    var ps = people();
    return back("#/mt/plans", "Services") + "<h1>" + (p.id ? "Change service" : "Add a service") + "</h1>" +
      (!p.id ? '<div class="mt-chips" style="margin-bottom:12px">' + PRESETS.map(function (x, i) { return '<button type="button" class="chip" data-mt="preset" data-i="' + i + '">' + e(x[0]) + "</button>"; }).join("") + "</div>" : "") +
      '<form id="mt-pform" class="stack" novalidate' + (p.id ? ' data-id="' + e(p.id) + '"' : "") + '><div class="card stack">' +
      A.field("pname", "Service", "text", p.name || "", 'placeholder="e.g. Water dispenser – change the filter"') +
      '<div class="field"><label>Where</label><div class="mt-chips">' + places().map(function (x) {
        return '<label class="mt-pick"><input type="radio" name="place" value="' + e(x[0]) + '"' + (p.place === x[0] ? " checked" : "") + "><span>" + e(x[1]) + "</span></label>"; }).join("") + "</div></div>" +
      '<div class="field" data-mt-other' + (p.place === "other" ? "" : " hidden") + '><label for="f-placeName">Which place</label><input id="f-placeName" name="placeName" value="' + e(p.place === "other" ? p.placeName || "" : "") + '"></div>' +
      A.field("area", "Exact spot", "text", p.area || "", 'placeholder="e.g. Ground floor pantry, Frozen room 2"') +
      '<div class="field"><label>What kind</label><div class="mt-chips">' + CATS.map(function (c) {
        return '<label class="mt-pick"><input type="radio" name="cat" value="' + c[0] + '"' + (p.cat === c[0] ? " checked" : "") + "><span>" + e(c[1]) + "</span></label>"; }).join("") + "</div></div>" +
      '<div class="grid2"><div class="field"><label for="f-every">Every</label><input id="f-every" name="every" type="number" min="1" step="1" value="' + e(p.every || 1) + '"></div>' +
      '<div class="field"><label for="f-unit">&nbsp;</label><select id="f-unit" name="unit" data-nosearch>' + [["days", "days"], ["weeks", "weeks"], ["months", "months"]].map(function (u) {
        return '<option value="' + u[0] + '"' + (p.unit === u[0] ? " selected" : "") + ">" + u[1] + "</option>"; }).join("") + "</select></div></div>" +
      A.field("next", "Next due date", "date", p.next || A.today(), "") +
      '<div class="field"><label for="f-who">Who does it</label><select id="f-who" name="who"><option value="">— Outside company / contractor —</option>' + ps.map(function (u) {
        return '<option value="' + e(u.uid) + '"' + (p.assignUid === u.uid ? " selected" : "") + ">" + e(u.name) + "</option>"; }).join("") + "</select></div>" +
      A.field("vendor", "Company name (if outside)", "text", p.vendor || "", 'placeholder="e.g. Al Noor Water Services"') +
      '<div class="field"><label for="f-resp">✅ In charge – checks the work and submits it as done</label><select id="f-resp" name="resp" data-nosearch><option value="">— the office —</option>' + ps.map(function (u) {
        return '<option value="' + e(u.uid) + '"' + (p.respUid === u.uid ? " selected" : "") + ">" + e(u.name) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="f-pnotes">What to do (checklist, optional)</label><textarea id="f-pnotes" name="notes" placeholder="e.g. Change both filters, clean the tray, write the date on the sticker">' + e(p.notes || "") + "</textarea></div>" +
      '<label class="fuel-tog"><input type="checkbox" name="active"' + (p.active !== false ? " checked" : "") + "> In use (untick to pause)</label>" +
      '</div><div id="mt-msg" class="banner bad" hidden></div><div class="sticky-actions"><a class="btn" href="#/mt/plans">Cancel</a>' +
      (p.id && A.isAdmin() ? '<button type="button" class="btn bad" data-mt="plan-del" data-p="' + e(p.id) + '">Delete</button>' : "") +
      '<button class="btn primary" type="submit">' + (p.id ? "Save" : "Add service") + "</button></div></form>";
  }
  function presetFill(i) {
    var x = PRESETS[i], f = document.getElementById("mt-pform");
    if (!x || !f) return;
    f.querySelector('[name="pname"]').value = x[0];
    var c = f.querySelector('input[name="cat"][value="' + x[2] + '"]'); if (c) c.checked = true;
    if (x[1]) { var pl = f.querySelector('input[name="place"][value="' + x[1] + '"]'); if (pl) pl.checked = true; }
    f.querySelector('[name="every"]').value = x[3]; f.querySelector('[name="unit"]').value = x[4];
  }
  function savePlan(f) {
    var v = {}, msg = document.getElementById("mt-msg");
    new FormData(f).forEach(function (val, k) { v[k] = String(val).trim(); });
    var bad = [];
    if (!v.pname) bad.push("the service name");
    if (!v.place) bad.push("where");
    if (v.place === "other" && !v.placeName) bad.push("which place");
    if (!v.cat) bad.push("what kind");
    if (!(Number(v.every) >= 1)) bad.push("how often");
    if (!v.next) bad.push("the next due date");
    if (!v.who && !v.vendor) bad.push("who does it (a person or a company)");
    if (bad.length) { msg.hidden = false; msg.textContent = "Please add: " + bad.join(", ") + "."; return; }
    var pl = places().filter(function (x) { return x[0] === v.place; })[0], u = people().filter(function (x) { return x.uid === v.who; })[0];
    var data = { name: v.pname, place: v.place, placeName: v.place === "other" ? v.placeName : (pl ? pl[1].replace(/^\S+\s/, "") : v.place), area: v.area || "", cat: v.cat,
      every: Math.round(Number(v.every)), unit: v.unit || "months", next: v.next, assignUid: v.who || "", assignName: u ? u.name : "", vendor: v.who ? "" : v.vendor,
      notes: v.notes || "", respUid: v.resp || "", respName: (people().filter(function (x) { return x.uid === v.resp; })[0] || {}).name || "", active: !!f.querySelector('[name="active"]').checked, updatedAt: Date.now(), updatedBy: user().name || "" };
    var id = f.getAttribute("data-id"), ref = id ? db().collection("mtplans").doc(id) : db().collection("mtplans").doc();
    if (!id) { data.at = Date.now(); data.by = user().name || ""; data.byUid = me(); }
    (id ? ref.update(data) : ref.set(data)).then(function () { A.toast(id ? "Saved" : "Service added"); location.hash = "#/mt/plans"; })
      .catch(function (er) { msg.hidden = false; msg.textContent = errText(er); });
  }
  /** make the job of a plan's next date (once – the job id is fixed per plan and date, so two office phones can't make it twice) */
  function makePlanJob(p, now) {
    if (!office() || !p.next) return Promise.resolve();
    var ref = db().collection("mtjobs").doc("pl_" + p.id + "_" + p.next), year = A.today().slice(0, 4), cref = db().collection("expcounters").doc("mt-" + year), out = null;
    return db().runTransaction(function (tx) {
      return tx.get(ref).then(function (ex) {
        if (ex.exists) return;
        return tx.get(cref).then(function (c) {
          var n = (c.exists ? c.data().n : 0) + 1, no = "MT-" + year + "-" + ("000" + n).slice(-4);
          out = { no: no, planId: p.id, service: true, place: p.place, placeName: p.placeName, area: p.area || "", cat: p.cat, title: p.name,
            desc: "🔁 Regular service – every " + everyTxt(p) + (p.notes ? "\n" + p.notes : ""), prio: "normal", photoIds: [],
            status: p.assignUid || p.vendor ? "assigned" : "open", assignUid: p.assignUid || "", assignName: p.assignName || "", vendor: p.vendor || "", due: p.next, respUid: p.respUid || "", respName: p.respName || "",
            assignedBy: user().name || "", assignedByUid: me(), assignedAt: Date.now(), reportedByUid: me(), reportedBy: "🔁 Service · " + (user().name || ""), at: Date.now(), reopened: 0,
            history: [{ at: Date.now(), by: user().name || "", what: "🔁 Made from the service plan (due " + p.next + ")" }] };
          tx.set(cref, { n: n });
          tx.set(ref, out);
        });
      });
    }).then(function () {
      if (out) {
        if (out.assignUid && out.assignUid !== me()) A.ping([out.assignUid], { title: "🔁 Service for you: " + p.name, body: out.no + " · " + p.placeName + (p.area ? " · " + p.area : "") + " · due " + A.fmtDate(p.next), href: "#/mt/j/" + ref.id });
        if (now) { A.toast("Job " + out.no + " made"); location.hash = "#/mt/j/" + ref.id; }
      } else if (now) A.toast("The job for " + A.fmtDate(p.next) + " is already there");
    }).catch(function (er) { if (now) A.toast(errText(er), 6000); });
  }
  function runPlans() {
    if (!office() || !P.loaded || !T.loaded) return;
    var edge = addDays(LEAD);
    P.tried = P.tried || {};
    P.list.forEach(function (p) {
      if (p.active === false || !p.next || p.next > edge) return;
      if (T.list.some(function (j) { return j.planId === p.id && (live(j) || j.id === "pl_" + p.id + "_" + p.next || j.due === p.next); })) return;
      var k = p.id + "_" + p.next;
      if (P.tried[k] && Date.now() - P.tried[k] < 60e3) return; // one try a minute per plan date (the job id is fixed, so a second phone can't double it)
      P.tried[k] = Date.now();
      makePlanJob(p, false);
    });
  }
  /** done + checked (or verified): the plan's next date moves on from the day it was done */
  function advancePlan(j) {
    var p = j.planId && planOf(j.planId);
    if (!p || !office() || (p.next && j.due && p.next !== j.due)) return;
    var done = (A.dateOf && j.doneAt ? A.dateOf(j.doneAt) : A.today()) || A.today();
    db().collection("mtplans").doc(p.id).update({ next: addTo(done, Number(p.every) || 1, p.unit || "months"), lastDone: done, lastJobId: j.id, updatedAt: Date.now() }).catch(function () {});
  }

  // ------------------------------------------------------------------ 8.9.20 report to accounts / boss (owner)

  /** 8.9.23 one job as a PDF (details, problem photos, company, work done + after photos) – to send to the company or share after it is done. No KD. */
  /** 8.9.108 (owner / IT: "this report looks messy – very attractive, well organised, highly professional"): one-job report.
   *  Page 1 = summary: header with logo, title band with status, 1 details grid, 2 problem, 3 timeline table, 4 work done, 5 sign-off
   *  (checked + signature | verified by EZ Management + company stamp). Then photo evidence pages: before / after, 3 equal framed cells a row,
   *  each photo fitted and centred with a caption. Small header + footer (company · job no · page x of y) on every page. */
  function jobPdf(j, share) {
    var jsPDF = window.jspdf && window.jspdf.jsPDF;
    if (!jsPDF) return A.toast("PDF maker not loaded");
    A.toast("Making the PDF…");
    Promise.all([Promise.all((j.photoIds || []).slice(0, 9).map(getPh)), Promise.all((j.donePhotoIds || []).slice(0, 12).map(getPh))]).then(function (ph) {
      var doc = safeDoc(new jsPDF({ unit: "mm", format: "a4", compress: true })), PW = 210, M = 14, CW = PW - 2 * M, BOT = 279, y = 0;
      var RED = [200, 16, 46], INK = [33, 37, 41], GREY = [108, 117, 125], LINE = [222, 226, 230], SOFT = [248, 249, 250], TINT = [253, 236, 239];
      var co = A.C.companyName || "EZ Storage", chk = isChk(j), title = chk ? "CHECK REPORT" : "MAINTENANCE JOB REPORT";
      var fmt = function (ms) { if (!ms) return "-"; var d = new Date(ms); return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) + ", " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); };
      var fill = function (c) { doc.setFillColor(c[0], c[1], c[2]); }, ink = function (c) { doc.setTextColor(c[0], c[1], c[2]); }, draw = function (c) { doc.setDrawColor(c[0], c[1], c[2]); };
      var font = function (st, sz) { doc.setFont("helvetica", st); doc.setFontSize(sz); };
      var smallHead = function () {
        font("bold", 9); ink(RED); doc.text(title, M, 11); ink(GREY); font("normal", 8.5); doc.text((j.no || "") + "  |  " + co, PW - M, 11, { align: "right" });
        draw(LINE); doc.setLineWidth(0.3); doc.line(M, 14, PW - M, 14); y = 20;
      };
      var newPage = function () { doc.addPage(); smallHead(); };
      var need = function (h) { if (y + h > BOT) newPage(); };
      var section = function (n, t) {
        need(16); fill(RED); doc.rect(M, y, 1.6, 6.5, "F"); font("bold", 10.5); ink(INK); doc.text((n ? n + ".  " : "") + t.toUpperCase(), M + 4, y + 4.8);
        draw(LINE); doc.setLineWidth(0.3); doc.line(M + 4 + doc.getTextWidth((n ? n + ".  " : "") + t.toUpperCase()) + 3, y + 3.3, PW - M, y + 3.3); y += 10;
      };
      var box = function (text, by) {
        font("normal", 10); var l = doc.splitTextToSize(String(text || "-"), CW - 10), h = l.length * 5 + 8 + (by ? 6 : 0);
        need(h); fill(SOFT); draw(LINE); doc.setLineWidth(0.3); doc.roundedRect(M, y, CW, h, 1.5, 1.5, "FD");
        ink(INK); doc.text(l, M + 5, y + 7); if (by) { font("italic", 8.5); ink(GREY); doc.text(by, M + 5, y + h - 4); }
        y += h + 6;
      };

      // ---- page 1 header
      var lh = 0;
      if (window.EZ_LOGO) { try { lh = 38 * (window.EZ_LOGO_RATIO || 134 / 308); doc.addImage(window.EZ_LOGO, "PNG", M, 9, 38, lh); } catch (er) { lh = 0; } }
      if (!lh) { font("bold", 16); ink(RED); doc.text(co, M, 18); }
      font("bold", 15); ink(RED); doc.text(title, PW - M, 15, { align: "right" });
      font("bold", 11); ink(INK); doc.text(j.no || "", PW - M, 21.5, { align: "right" });
      font("normal", 8.5); ink(GREY); doc.text("Report date: " + new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }), PW - M, 27, { align: "right" });
      fill(RED); doc.rect(M, 32, CW, 0.8, "F"); y = 38;

      // ---- title band with status pill
      var stTxt = ((ST[j.status] || [""])[0] || "").replace(/^\S+\s/, "") + (j.verifiedAt ? " - VERIFIED" : ""), ok = j.verifiedAt || j.status === "closed" || j.status === "done";
      font("bold", 14); var tl = doc.splitTextToSize(j.title || "-", CW - 70), bh = Math.max(20, tl.length * 6 + 12);
      fill(TINT); doc.roundedRect(M, y, CW, bh, 2, 2, "F"); fill(RED); doc.rect(M, y, 2.2, bh, "F");
      ink(INK); doc.text(tl, M + 7, y + 8.5);
      font("normal", 9); ink(GREY); doc.text(catName(j.cat) + "  |  " + placeLabel(j) + (j.prio === "urgent" ? "  |  URGENT" : ""), M + 7, y + bh - 4.5);
      font("bold", 8.5); var pw = doc.getTextWidth(stTxt.toUpperCase()) + 8, pc = ok ? [25, 135, 84] : [230, 126, 34];
      fill(pc); doc.roundedRect(PW - M - pw - 5, y + bh / 2 - 3.5, pw, 7, 3.5, 3.5, "F"); ink([255, 255, 255]); doc.text(stTxt.toUpperCase(), PW - M - 5 - pw / 2, y + bh / 2 + 1.2, { align: "center" });
      y += bh + 8;

      // ---- 1 details grid
      section(1, "Job details");
      var kv = [["Place", placeLabel(j) + (j.area ? " - " + j.area : "")], ["Kind of work", catName(j.cat)], ["Reported by", (j.reportedBy || "-")], ["Reported on", fmt(j.at)],
        ["In charge (our contact)", j.assignName || "-"], ["Due date", j.due ? A.fmtDate(j.due) : "-"],
        ["Company / team", (j.vendor || j.suggestVendor || "Our own team") + ((j.vendorPhone || j.suggestPhone) ? "  (" + (j.vendorPhone || j.suggestPhone) + ")" : "")], ["Cost / service", chk ? "-" : coverTxt(j, true)]];
      var cw = CW / 2, rh = 12.5;
      need(Math.ceil(kv.length / 2) * rh + 4);
      draw(LINE); doc.setLineWidth(0.3);
      kv.forEach(function (r, i) {
        var x = M + (i % 2) * cw, yy = y + Math.floor(i / 2) * rh;
        if (Math.floor(i / 2) % 2 === 0) { fill(SOFT); doc.rect(x, yy, cw, rh, "F"); }
        doc.rect(x, yy, cw, rh, "S");
        font("normal", 7.5); ink(GREY); doc.text(r[0].toUpperCase(), x + 3.5, yy + 4.6);
        font("bold", 9.5); ink(INK); doc.text(doc.splitTextToSize(String(r[1]), cw - 7)[0], x + 3.5, yy + 9.6);
      });
      y += Math.ceil(kv.length / 2) * rh + 8;

      // ---- 2 problem
      section(2, chk ? "What to check" : "The problem");
      box(j.desc, (ph[0].filter(Boolean).length ? ph[0].filter(Boolean).length + " photo(s) of the problem - see Photo evidence" : ""));

      // ---- 3 timeline table
      var tt = steps2(j);
      if (tt.length) {
        section(3, "Timeline");
        var c1 = 78, c2 = 52, th = 7;
        need(th * (tt.length + 1) + 12);
        fill(INK); doc.rect(M, y, CW, th, "F"); font("bold", 8.5); ink([255, 255, 255]);
        doc.text("STEP", M + 7, y + 4.8); doc.text("DATE & TIME", M + c1 + 3, y + 4.8); doc.text("BY", M + c1 + c2 + 3, y + 4.8); y += th;
        tt.forEach(function (x, i) {
          if (i % 2) { fill(SOFT); doc.rect(M, y, CW, th, "F"); }
          draw(LINE); doc.line(M, y + th, PW - M, y + th);
          var last = i === tt.length - 1; fill(last ? [25, 135, 84] : RED); doc.circle(M + 3.5, y + th / 2, 1.1, "F");
          font(last ? "bold" : "normal", 9); ink(INK);
          doc.text(doc.splitTextToSize(x[0].replace(/^\S+\s/, ""), c1 - 9)[0], M + 7, y + 4.8);
          doc.text(fmt(x[1]), M + c1 + 3, y + 4.8); doc.text(doc.splitTextToSize(x[2] || "-", CW - c1 - c2 - 5)[0], M + c1 + c2 + 3, y + 4.8);
          y += th;
        });
        if (j.arrivedAt && j.doneAt) { font("bold", 9); ink(RED); doc.text("Time on site: " + dur(j.doneAt - j.arrivedAt - (j.pauseMs || 0)) + (j.pauseMs ? "   (paused " + dur(j.pauseMs) + ")" : ""), PW - M, y + 5, { align: "right" }); y += 7; }
        y += 6;
      }

      // ---- 4 work done
      var n = tt.length ? 4 : 3;
      if (j.doneAt) { section(n++, chk ? "Report - found / done" : "Work done"); box(j.doneNote, "By " + (j.doneBy || "-") + "  |  " + fmt(j.doneAt) + (ph[1].filter(Boolean).length ? "  |  " + ph[1].filter(Boolean).length + " photo(s) - see Photo evidence" : "")); }

      // ---- 5 sign-off
      if (j.confirmedAt || j.verifiedAt || j.confirmSig || j.vendorSig) {
        section(n++, "Sign-off");
        var sh = 44, half = (CW - 6) / 2; need(sh + 4);
        var card = function (x, head, sig, name, when, stamp) {
          fill([255, 255, 255]); draw(LINE); doc.setLineWidth(0.3); doc.roundedRect(x, y, half, sh, 1.5, 1.5, "FD");
          fill(SOFT); doc.rect(x + 0.2, y + 0.2, half - 0.4, 7, "F"); font("bold", 8); ink(GREY); doc.text(head.toUpperCase(), x + 4, y + 5);
          if (sig) { try { doc.addImage(sig, "PNG", x + 4, y + 10, 48, 17); } catch (er) {} }
          if (stamp) EZPdf.coStamp(doc, x + half - 17, y + 20, 24);
          draw([150, 150, 150]); doc.line(x + 4, y + 30, x + half - 4, y + 30);
          font("bold", 9.5); ink(INK); doc.text(name || "-", x + 4, y + 35.5); font("normal", 8); ink(GREY); doc.text(when || "", x + 4, y + 40);
        };
        if (j.vendorSig && !j.confirmSig) card(M, teamName(j) + " - signature", j.vendorSig, j.vendorSigName, fmt(j.doneAt), false);
        else card(M, "Work checked & signed", j.confirmSig, j.confirmedBy, j.confirmedAt ? fmt(j.confirmedAt) + (j.confirmNote ? " - " + j.confirmNote : "") : "", false);
        card(M + half + 6, "Verified - EZ Management", null, j.verifiedAt ? (j.verifiedBy || "EZ Management") : "Waiting for verification", j.verifiedAt ? fmt(j.verifiedAt) : "", true);
        y += sh + 6;
        if (j.vendorSig && j.confirmSig) {
          need(sh + 4); card(M, teamName(j) + " - signature", j.vendorSig, j.vendorSigName, fmt(j.doneAt), false); y += sh + 6;
        }
      }

      // ---- photo evidence
      var grid = function (head, list) {
        list = list.filter(Boolean); if (!list.length) return;
        var gap = 4, w = (CW - 2 * gap) / 3, h = 66, cap = 6;
        section(0, head + "  (" + list.length + ")");
        list.forEach(function (d, i) {
          var col = i % 3; if (col === 0 && i) y += h + cap + gap;
          if (y + h + cap > BOT) { newPage(); section(0, head + " (continued)"); }
          var x = M + col * (w + gap);
          fill(SOFT); draw(LINE); doc.setLineWidth(0.3); doc.rect(x, y, w, h, "FD");
          try { var pp = doc.getImageProperties(d), r = Math.min((w - 2) / pp.width, (h - 2) / pp.height), iw = pp.width * r, ih = pp.height * r;
            doc.addImage(d, "JPEG", x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); } catch (er) {}
          font("normal", 7.5); ink(GREY); doc.text(head.split(" ")[0] + " photo " + (i + 1), x + w / 2, y + h + 4, { align: "center" });
        });
        y += h + cap + 8;
      };
      if (ph[0].filter(Boolean).length || ph[1].filter(Boolean).length) {
        if (y > 150) newPage(); else y += 4;
        font("bold", 13); ink(RED); doc.text("PHOTO EVIDENCE", M, y + 2); y += 9;
        grid(chk ? "Before - what to check" : "Before - the problem", ph[0]);
        grid(chk ? "After - found / done" : "After - work done", ph[1]);
      }

      // ---- footer on every page
      var np = doc.getNumberOfPages();
      for (var pg = 1; pg <= np; pg++) {
        doc.setPage(pg); fill(RED); doc.rect(M, 285, CW, 0.5, "F"); font("normal", 7.5); ink(GREY);
        doc.text(co + "  |  Maintenance", M, 290); doc.text(j.no || "", PW / 2, 290, { align: "center" }); doc.text("Page " + pg + " of " + np, PW - M, 290, { align: "right" });
      }
      var blob = doc.output("blob"), name = (j.no || "Maintenance") + " " + String(j.title || "").replace(/[^\w ]+/g, "").slice(0, 40) + ".pdf";
      if (share) A.shareFile(blob, name, (j.no || "") + " " + (j.title || "")); else A.saveFile(blob, name);
    }).catch(function (er) { A.toast(er.message || "Couldn't make the PDF"); });
  }
  /** 8.9.20 (owner: "before boss or accountants approve, I send them what has to be done"): an approval request PDF for one or many waiting costs */
  function askSheet(items) {
    if (!owner() || !items.length) return;
    A.sheet('<h2 style="margin:0 0 4px">📨 Ask for approval</h2><p class="sub" style="margin:0 0 10px">' + items.length + " job" + (items.length === 1 ? "" : "s") + " · " +
      kd(items.reduce(function (a, x) { return a + (Number(x.c.amount) || 0); }, 0)) + " KD – a PDF with what has to be done, the cost and the quotations. Share it, then record their answer on each job.</p>" +
      '<div class="field"><label>To</label><input id="ak-to" value="Boss" list="ak-tos"><datalist id="ak-tos"><option value="Boss"><option value="Accounts"><option value="Management"></datalist></div>' +
      '<div class="field"><label>Your note (optional)</label><textarea id="ak-note" placeholder="e.g. Urgent – staff room AC down"></textarea></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn" id="ak-dl">⬇ PDF</button>' + (A.canShare() ? '<button class="btn primary" id="ak-sh">Share</button>' : "") +
      '<button class="btn primary" id="ak-mark">✅ Mark as sent</button></div>', function (box, close) {
      var make = function (share) {
        return askPdf(items, box.querySelector("#ak-to").value.trim() || "Boss", box.querySelector("#ak-note").value.trim()).then(function (o) {
          if (!share) { A.saveFile(o.blob, o.name); return; }
          if (!items.some(function (x) { return (x.c.files || []).length; })) { A.shareFile(o.blob, o.name, o.title); return; }
          // reading the PDFs takes a moment and phones share only right after a tap
          var sb = box.querySelector("#ak-sh"); sb.textContent = "↗ Ready – tap to share"; sb.onclick = function () { A.shareFile(o.blob, o.name, o.title); };
        });
      };
      ["#ak-to", "#ak-note"].forEach(function (q) { box.querySelector(q).addEventListener("input", function () { var s = box.querySelector("#ak-sh"); if (s) { s.textContent = "Share"; s.onclick = function () { make(true).catch(function (x) { A.toast(x.message); }); }; } }); });
      box.querySelector("#ak-dl").onclick = function () { make(false).catch(function (x) { A.toast(x.message); }); };
      var sh = box.querySelector("#ak-sh"); if (sh) sh.onclick = function () { make(true).catch(function (x) { A.toast(x.message); }); };
      box.querySelector("#ak-mark").onclick = function () {
        var to = box.querySelector("#ak-to").value.trim() || "Boss", note = box.querySelector("#ak-note").value.trim(), at = Date.now();
        close();
        Promise.all(items.map(function (x) {
          return db().collection("mtcost").doc(x.c.id).update({ asked: { to: to, at: at, note: note } }).then(function () {
            x.c.asked = { to: to, at: at, note: note };
            return db().collection("mtjobs").doc(x.j.id).update({ moneyAsk: to, updatedAt: at, history: hist(x.j, "📨 Cost sent to " + to + " for approval") });
          });
        })).then(function () { A.toast("Marked as sent to " + to); A.route(); }).catch(function (er) { A.toast(errText(er), 6000); });
      };
    });
  }
  /** the quotation PDFs of these costs, opened – a locked or damaged one is named, never left out silently */
  function askFiles(items) {
    var all = [];
    items.forEach(function (x) { (x.c.files || []).forEach(function (f) { all.push({ c: x.c, f: f }); }); });
    if (!all.length) return Promise.resolve({ PL: null, all: all });
    return window.EZLeave.files.lib().then(function (PL) {
      return Promise.all(all.map(function (o) {
        return Promise.all(o.f.ids.map(function (id) { return db().collection("mtfiles").doc(id).get(); })).then(function (ds) {
          if (ds.some(function (d) { return !d.exists; })) return;
          return PL.PDFDocument.load(ds.map(function (d) { return d.data().data; }).join("")).then(function (d) { d.getPageCount(); o.doc = d; }).catch(function () {});
        });
      })).then(function () { return { PL: PL, all: all }; });
    });
  }
  function askPdf(items, to, note) {
    return askFiles(items).then(function (Q) {
      return askDoc(items, to, note, Q.all).then(function (o) {
        var good = Q.all.filter(function (x) { return x.doc; });
        if (!good.length) return o;
        return Q.PL.PDFDocument.load(o.doc.output("arraybuffer")).then(function (out) {
          return good.reduce(function (ch, x) {
            return ch.then(function () { return out.copyPages(x.doc, x.doc.getPageIndices()); }).then(function (pp) { pp.forEach(function (p) { out.addPage(p); }); });
          }, Promise.resolve()).then(function () { return out.save(); });
        }).then(function (b) { o.blob = new Blob([b], { type: "application/pdf" }); return o; });
      });
    });
  }
  function askDoc(items, to, note, files) {
    var jsPDF = window.jspdf && window.jspdf.jsPDF;
    if (!jsPDF) return Promise.reject(new Error("PDF maker not loaded"));
    return Promise.all(items.map(function (x) { return getPh((x.j.photoIds || [])[0]); })).then(function (before) {
      var doc = safeDoc(new jsPDF({ unit: "mm", format: "a4", compress: true })), W = 210, M = 14, y = 16, red = [200, 16, 46], total = 0;
      items.forEach(function (x) { total += Number(x.c.amount) || 0; });
      doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.setTextColor(red[0], red[1], red[2]); doc.text("MAINTENANCE – APPROVAL REQUEST", M, y);
      y += 7; doc.setFontSize(10); doc.setTextColor(40, 40, 40); doc.setFont("helvetica", "normal");
      doc.text("To: " + to + "     From: " + (user().name || "") + "     Date: " + A.fmtDate(A.today()) + "     " + (A.C.companyName || ""), M, y);
      y += 6; doc.setDrawColor(red[0], red[1], red[2]); doc.setLineWidth(0.6); doc.line(M, y, W - M, y); y += 8;
      doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.text(items.length + " job" + (items.length === 1 ? "" : "s") + " · total " + kd(total) + " KD for approval", M, y); y += 6;
      if (note) { doc.setFont("helvetica", "normal"); doc.setFontSize(10); var nl = doc.splitTextToSize("Note: " + note, W - 2 * M); doc.text(nl, M, y + 2); y += nl.length * 5 + 3; }
      items.forEach(function (x, i) {
        var j = x.j, c = x.c, pics = [before[i]].concat(c.photos || []).filter(Boolean);
        var qn = files.filter(function (o) { return o.c === c; }).map(function (o) { return "Quotation PDF: " + o.f.name + (o.doc ? " (added behind this page)" : " (could not be added – send it separately)"); }).join("\n");
        var body = doc.splitTextToSize("What has to be done: " + (c.note || "") + (j.desc ? "\nProblem: " + j.desc : "") + (qn ? "\n" + qn : ""), W - 2 * M - 6);
        var h = 22 + body.length * 4.6 + Math.ceil(pics.length / 3) * 52;
        if (y + h > 282) { doc.addPage(); y = 16; }
        doc.setDrawColor(200, 200, 200); doc.setLineWidth(0.3); doc.roundedRect(M, y, W - 2 * M, h, 2, 2, "S");
        doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(30, 30, 30); doc.text((i + 1) + ". " + (j.title || ""), M + 3, y + 7);
        doc.setTextColor(red[0], red[1], red[2]); doc.text(kd(c.amount) + " KD", W - M - 3, y + 7, { align: "right" }); doc.setTextColor(30, 30, 30);
        doc.setFont("helvetica", "normal"); doc.setFontSize(9);
        doc.text((j.no || "") + " · " + placeLabel(j) + (j.area ? " · " + j.area : "") + " · " + (c.forWhat || "") + " · asked by " + (c.by || "") + (j.prio === "urgent" ? " · URGENT" : ""), M + 3, y + 13);
        doc.setFontSize(9.5); doc.text(body, M + 3, y + 19);
        var py = y + 21 + body.length * 4.6;
        pics.forEach(function (d, k) { try { var pp = doc.getImageProperties(d), bw = (W - 2 * M - 12) / 3, r = Math.min(bw / pp.width, 46 / pp.height); doc.addImage(d, "JPEG", M + 3 + (k % 3) * (bw + 3), py + Math.floor(k / 3) * 50, pp.width * r, pp.height * r); } catch (er) {} });
        y += h + 4;
      });
      if (y + 36 > 285) { doc.addPage(); y = 20; } else y += 8;
      doc.setFontSize(10); doc.setFont("helvetica", "normal");
      doc.text("Approved  /  Not approved  (" + to + ")", M, y); doc.line(M, y + 18, M + 80, y + 18); doc.text("Name, signature, date", M, y + 23);
      doc.text("Requested by", W / 2 + 6, y);
      if (user().signature) { try { doc.addImage(user().signature, "PNG", W / 2 + 6, y + 2, 40, 15); } catch (er) {} }
      EZPdf.coStamp(doc, W / 2 + 62, y + 9, 24);
      doc.line(W / 2 + 6, y + 18, W - M, y + 18); doc.text(user().name || "", W / 2 + 6, y + 23);
      return { doc: doc, blob: doc.output("blob"), name: "Maintenance approval request " + A.today() + ".pdf", title: "Maintenance approval request" };
    });
  }
  function reportSheet() {
    if (!owner()) return;
    var months = [], d = new Date();
    for (var i = 0; i < 12; i++) { var x = new Date(d.getFullYear(), d.getMonth() - i, 1); months.push(x.getFullYear() + "-" + ("0" + (x.getMonth() + 1)).slice(-2)); }
    A.sheet('<h2 style="margin:0 0 4px">📄 Maintenance report</h2><p class="sub" style="margin:0 0 10px">Only jobs you verified go in. Download or share it, then mark them as sent.</p>' +
      '<div class="field"><label>Month (by the day the work was done)</label><select id="rp-m" data-nosearch>' + months.map(function (m) { return '<option value="' + m + '">' + e(A.monthLabel ? A.monthLabel(m) : m) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label>To</label><input id="rp-to" value="Accounts" list="rp-tos"><datalist id="rp-tos"><option value="Accounts"><option value="Management"><option value="Boss"></datalist></div>' +
      '<label class="fuel-tog"><input type="checkbox" id="rp-new" checked> Only jobs not sent yet</label>' +
      '<label class="fuel-tog"><input type="checkbox" id="rp-kd" checked> Show the approved costs (KD)</label>' +
      '<label class="fuel-tog"><input type="checkbox" id="rp-ph" checked> Add before / after photos</label>' +
      '<div id="rp-info" class="banner info" style="margin-top:8px"></div>' +
      '<div class="btn-row" style="margin-top:10px"><button class="btn" data-close>Close</button><button class="btn" id="rp-dl">⬇ PDF</button>' + (A.canShare() ? '<button class="btn" id="rp-sh">Share</button>' : "") +
      '<button class="btn primary" id="rp-sent">✅ Mark as sent</button></div>', function (box, close) {
      var pick = function () {
        var m = box.querySelector("#rp-m").value, onlyNew = box.querySelector("#rp-new").checked;
        return T.list.filter(function (j) { var dd = A.dateOf ? A.dateOf(j.doneAt || j.confirmedAt || j.at) : ""; return j.status === "closed" && j.verifiedAt && dd.slice(0, 7) === m && (!onlyNew || !j.submittedAt); })
          .sort(function (a, b) { return (a.doneAt || 0) - (b.doneAt || 0); });
      };
      var info = function () {
        var l = pick(), waiting = T.list.filter(function (j) { var dd = A.dateOf ? A.dateOf(j.doneAt || j.confirmedAt || j.at) : ""; return toVerify(j) && dd.slice(0, 7) === box.querySelector("#rp-m").value; }).length;
        box.querySelector("#rp-info").innerHTML = "<b>" + l.length + "</b> verified job" + (l.length === 1 ? "" : "s") + " in the report" + (waiting ? " · ⚠ " + waiting + " finished but not verified yet (left out)" : "");
      };
      box.addEventListener("change", info); info();
      var make = function (share) {
        var l = pick(); if (!l.length) { A.toast("No verified jobs for this month."); return Promise.reject(); }
        return buildPdf(l, box.querySelector("#rp-m").value, box.querySelector("#rp-to").value.trim() || "Accounts", box.querySelector("#rp-kd").checked, box.querySelector("#rp-ph").checked).then(function (o) {
          if (share) A.shareFile(o.blob, o.name, o.title); else A.saveFile(o.blob, o.name);
          return l;
        });
      };
      box.querySelector("#rp-dl").onclick = function () { make(false).catch(function () {}); };
      var sh = box.querySelector("#rp-sh"); if (sh) sh.onclick = function () { make(true).catch(function () {}); };
      box.querySelector("#rp-sent").onclick = function () {
        var l = pick(), to = box.querySelector("#rp-to").value.trim() || "Accounts", m = box.querySelector("#rp-m").value;
        if (!l.length) { A.toast("No verified jobs to mark."); return; }
        if (!confirm("Mark " + l.length + " job" + (l.length === 1 ? "" : "s") + " as sent to " + to + "?")) return;
        var no = "MR-" + m.replace("-", "") + "-" + new Date().toTimeString().slice(0, 5).replace(":", ""), at = Date.now();
        Promise.all(l.map(function (j) { return db().collection("mtjobs").doc(j.id).update({ submittedAt: at, submittedTo: to, reportNo: no, updatedAt: at, history: hist(j, "📤 Sent to " + to + " in " + no) }); }))
          .then(function () { close(); A.toast("Marked as sent to " + to + " (" + no + ")"); A.route(); }).catch(function (er) { A.toast(errText(er), 6000); });
      };
    });
  }
  /** jsPDF's built-in fonts only draw Latin-1: drop emoji and other symbols so nothing prints as garbage */
  function safeDoc(doc) {
    var t = doc.text, sp = doc.splitTextToSize, clean = function (x) {
      if (Array.isArray(x)) return x.map(clean);
      return typeof x === "string" ? x.replace(/[\u2013\u2014]/g, "-").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u2026/g, "...").replace(/\u00b7/g, "\u00b7")
        .replace(/[^\x00-\xff]/g, "").replace(/^\s+/, "") : x;
    };
    doc.text = function (x) { var a = Array.prototype.slice.call(arguments); a[0] = clean(x); return t.apply(doc, a); };
    doc.splitTextToSize = function (x) { var a = Array.prototype.slice.call(arguments); a[0] = clean(x); return sp.apply(doc, a); };
    return doc;
  }
  function getPh(id) {
    if (!id) return Promise.resolve(null);
    if (T.phCache[id]) return Promise.resolve(T.phCache[id]);
    return db().collection("mtphotos").doc(id).get().then(function (s) { var d = s.exists ? s.data().data : null; if (d) T.phCache[id] = d; return d; }).catch(function () { return null; });
  }
  function buildPdf(list, ym, to, withKd, withPh) {
    var jsPDF = window.jspdf && window.jspdf.jsPDF;
    if (!jsPDF) return Promise.reject(new Error("PDF maker not loaded"));
    var kdOf = function (j) { return T.costs.filter(function (c) { return c.jobId === j.id && c.status === "approved"; }).reduce(function (a, c) { return a + (Number(c.amount) || 0); }, 0); };
    var phs = withPh ? Promise.all(list.map(function (j) { return Promise.all([getPh((j.photoIds || [])[0]), getPh((j.donePhotoIds || [])[0])]); })) : Promise.resolve([]);
    return phs.then(function (P2) {
      var doc = safeDoc(new jsPDF({ unit: "mm", format: "a4", compress: true })), W = 210, M = 14, y = 16, red = [200, 16, 46];
      var label = A.monthLabel ? A.monthLabel(ym) : ym, total = 0, svc = 0;
      list.forEach(function (j) { total += kdOf(j); if (j.planId) svc++; });
      doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.setTextColor(red[0], red[1], red[2]); doc.text("MAINTENANCE REPORT", M, y);
      doc.setFontSize(10); doc.setTextColor(40, 40, 40); doc.text((A.C.companyName || "") + "  ·  " + label, W - M, y, { align: "right" });
      y += 7; doc.setFont("helvetica", "normal"); doc.setFontSize(9.5);
      doc.text("To: " + to + "     Prepared and verified by: " + (user().name || "") + "     Date: " + A.fmtDate(A.today()), M, y);
      y += 6; doc.setDrawColor(red[0], red[1], red[2]); doc.setLineWidth(0.6); doc.line(M, y, W - M, y); y += 7;
      doc.setFont("helvetica", "bold"); doc.setFontSize(11);
      doc.text("Jobs: " + list.length + "   ·   Regular services: " + svc + "   ·   Repairs: " + (list.length - svc) + (withKd ? "   ·   Approved cost: " + kd(total) + " KD" : ""), M, y); y += 8;
      var cols = withKd ? [["No.", 22], ["Done", 17], ["Place / spot", 30], ["Job", 34], ["Work done", 38], ["Fixed by", 24], ["KD", 0]]
        : [["No.", 22], ["Done", 18], ["Place / spot", 34], ["Job", 38], ["Work done", 44], ["Fixed by", 26]];
      var free = W - 2 * M - cols.reduce(function (a, c) { return a + c[1]; }, 0); if (withKd) cols[cols.length - 1][1] += free; else cols[4][1] += free;
      var head = function () {
        doc.setFillColor(red[0], red[1], red[2]); doc.rect(M, y, W - 2 * M, 7, "F"); doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(8.5);
        var x = M; cols.forEach(function (c) { doc.text(c[0], x + 1.5, y + 4.8); x += c[1]; }); y += 7; doc.setTextColor(30, 30, 30); doc.setFont("helvetica", "normal");
      };
      head();
      list.forEach(function (j, i) {
        var cells = [j.no || "", j.doneAt ? A.fmtDate(A.dateOf(j.doneAt)) : "", placeLabel(j) + (j.area ? " · " + j.area : ""), (j.planId ? "Service: " : isChk(j) ? "Check: " : "") + (j.title || "") + (coverOf(j) && !isChk(j) ? "\n(" + coverTxt(j, true) + ")" : ""),
          (j.doneNote || "") + (j.reopened ? " (sent back " + j.reopened + "x)" : ""), (j.vendor || j.assignName || j.doneBy || "") + (j.confirmedBy ? "\nChecked: " + j.confirmedBy : "")];
        if (withKd) cells.push((kdOf(j) ? kd(kdOf(j)) : "-") + (paidOf(j) ? "\npaid " + kd(paidOf(j)) : kdOf(j) ? "\nnot paid" : ""));
        doc.setFontSize(8);
        var lines = cells.map(function (t, k) { return doc.splitTextToSize(String(t), cols[k][1] - 3); }), h = Math.max.apply(null, lines.map(function (l) { return l.length; })) * 3.6 + 3;
        if (y + h > 280) { doc.addPage(); y = 16; head(); doc.setFontSize(8); }
        if (i % 2) { doc.setFillColor(246, 246, 246); doc.rect(M, y, W - 2 * M, h, "F"); }
        var x = M; lines.forEach(function (l, k) { doc.text(l, x + 1.5, y + 4); x += cols[k][1]; });
        doc.setDrawColor(220, 220, 220); doc.setLineWidth(0.2); doc.line(M, y + h, W - M, y + h); y += h;
      });
      if (withKd) { doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.text("Total approved: " + kd(total) + " KD", W - M, y + 6, { align: "right" }); y += 8; }
      if (withPh && P2.some(function (x) { return x[0] || x[1]; })) {
        doc.addPage(); y = 16; doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(red[0], red[1], red[2]); doc.text("PHOTOS – before / after", M, y); y += 6; doc.setTextColor(30, 30, 30);
        list.forEach(function (j, i) {
          var pr = P2[i] || []; if (!pr[0] && !pr[1]) return;
          if (y + 62 > 285) { doc.addPage(); y = 16; }
          doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.text((j.no || "") + " · " + (j.title || "") + " · " + placeLabel(j), M, y + 4); y += 6;
          [0, 1].forEach(function (k) {
            var x = M + k * ((W - 2 * M) / 2 + 2), bw = (W - 2 * M) / 2 - 2;
            doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.text(k ? "After" : "Before", x, y + 3);
            if (pr[k]) { try { var pp = doc.getImageProperties(pr[k]), r = Math.min(bw / pp.width, 50 / pp.height); doc.addImage(pr[k], "JPEG", x, y + 5, pp.width * r, pp.height * r); } catch (er) {} }
            else doc.text("No photo", x, y + 12);
          });
          y += 58;
        });
      }
      if (y + 40 > 285) { doc.addPage(); y = 20; } else y += 14;
      doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setDrawColor(60, 60, 60);
      doc.text("Verified and submitted by", M, y); doc.text("Received by (" + to + ")", W / 2 + 4, y);
      if (user().signature) { try { doc.addImage(user().signature, "PNG", M, y + 2, 40, 16); } catch (er) {} }
      EZPdf.coStamp(doc, M + 58, y + 10, 24);
      doc.line(M, y + 20, M + 70, y + 20); doc.line(W / 2 + 4, y + 20, W / 2 + 74, y + 20);
      doc.text(user().name || "", M, y + 25); doc.text("Name / date", W / 2 + 4, y + 25);
      var n = doc.getNumberOfPages();
      for (var pg = 1; pg <= n; pg++) { doc.setPage(pg); doc.setFontSize(7.5); doc.setTextColor(120, 120, 120); doc.text("Maintenance report " + label + " · " + (A.C.companyName || "") + " · page " + pg + " of " + n, W / 2, 292, { align: "center" }); }
      var name = "Maintenance report " + ym + ".pdf";
      return { blob: doc.output("blob"), name: name, title: "Maintenance report " + label };
    });
  }

  function waText(j) {
    return "🛠️ " + (j.no || "") + " – " + (j.title || "") + "\nPlace: " + placeLabel(j) + (j.area ? " · " + j.area : "") + "\nKind: " + catName(j.cat).replace(/^\S+\s/, "") +
      (j.prio === "urgent" ? "\nURGENT" : "") + "\nStatus: " + (ST[j.status] || [""])[0] + "\nFixed by: " + whoFix(j).replace(/^\S+\s/, "") + (j.suggestVendor && !j.vendor ? "\nCompany: " + j.suggestVendor : "") + (j.due ? "\nDue: " + A.fmtDate(j.due) : "") + (coverOf(j) && !isChk(j) ? "\nCost / service: " + coverTxt(j, true) : "") +
      (j.desc ? "\n\n" + j.desc : "") + "\n\n" + (A.C.updateUrl || location.origin + location.pathname).replace(/[#?].*$/, "") + "#/mt/j/" + j.id;
  }
  function xlsx() {
    if (!window.EZBackup) return;
    var rows = [["No", "Reported", "Reported by", "Place", "Exact spot", "Kind", "Title", "Urgent", "Status", "Fixed by", "Cost / service", "Due", "Overdue", "Fixed on", "Work done", "Money", "Checked by", "Checked on", "Sent back"]]
      .concat(filtered().map(function (j) {
        return [j.no, j.at ? new Date(j.at).toLocaleString() : "", j.reportedBy, placeLabel(j), j.area, catName(j.cat).replace(/^\S+\s/, ""), j.title, j.prio === "urgent" ? "Yes" : "",
          (ST[j.status] || [""])[0], whoFix(j).replace(/^\S+\s/, ""), isChk(j) ? "" : coverTxt(j, true), j.due || "", overdue(j) ? "Yes" : "", j.doneAt ? new Date(j.doneAt).toLocaleString() : "", j.doneNote || "",
          ({ waiting: "Waiting for EZ Management", approved: "Approved", rejected: "Not approved" })[j.money] || "", j.confirmedBy || "", j.confirmedAt ? new Date(j.confirmedAt).toLocaleString() : "", j.reopened || ""];
      }));
    var sheets = [{ name: "Maintenance", rows: rows }];
    if (owner()) sheets.push({ name: "Costs (EZ Management only)", rows: [["Job", "Title", "Place", "Asked", "By", "For", "KD", "Note", "Status", "Decided", "Reason"]].concat(T.costs.map(function (c) {
      return [c.jobNo, c.title, c.placeName, c.at ? new Date(c.at).toLocaleString() : "", c.by, c.forWhat, Number(c.amount) || 0, c.note || "", c.status, c.decidedAt ? new Date(c.decidedAt).toLocaleString() : "", c.reason || ""];
    })) });
    A.saveFile(window.EZBackup.xlsx(sheets), "Maintenance " + A.today() + ".xlsx");
  }

  document.addEventListener("click", function (ev) {
    if (!A) return;
    var qv = ev.target.closest && ev.target.closest("[data-mt-qview]");
    if (qv && A.photoViewer) { A.photoViewer(qv.getAttribute("src"), "Quotation"); return; }
    var t = ev.target.closest && ev.target.closest("[data-mt],[data-mt-tab],[data-mt-pm]");
    if (!t) return;
    if (t.hasAttribute("data-mt-pm")) { T.payM = t.getAttribute("data-mt-pm"); A.route(); return; }
    if (t.hasAttribute("data-mt-tab")) { T.tab = t.getAttribute("data-mt-tab"); if (location.hash !== "#/mt") location.hash = "#/mt"; else A.route(); return; }
    var a = t.getAttribute("data-mt"), j = job(t.getAttribute("data-id"));
    if (a === "ph-x") { T.ph.splice(Number(t.getAttribute("data-i")), 1); phDraw(); return; }
    if (a === "q-open") {
      var qx = (t.getAttribute("data-k") === "pay" ? T.pays : T.costs).filter(function (x) { return x.id === t.getAttribute("data-id"); })[0], qf = qx && (qx.files || [])[Number(t.getAttribute("data-i"))];
      if (qf) window.EZLeave.files.open(qf, "mtfiles");
      return;
    }
    if (a === "qph-x") { T.qph.splice(Number(t.getAttribute("data-i")), 1); qDraw(); return; }
    if (a === "xlsx") return xlsx();
    if (a === "report") return reportSheet();
    if (a === "pay-pdf" || a === "pay-share") return payPdf(a === "pay-share");
    if (a === "pay-xlsx") return payXlsx();
    if (a === "ask-all") { return askSheet(waitingMoney().map(function (jj) { var cs = costsOf(jj).filter(function (x) { return x.status === "waiting"; })[0]; return cs ? { j: jj, c: cs } : null; }).filter(Boolean)); }
    if (a === "plan-del") { var pd = t.getAttribute("data-p"); if (confirm("Delete this service plan? Jobs already made stay.")) db().collection("mtplans").doc(pd).delete().then(function () { A.toast("Deleted"); location.hash = "#/mt/plans"; }).catch(function (er) { A.toast(errText(er)); }); return; }
    if (a === "preset") { presetFill(Number(t.getAttribute("data-i"))); return; }
    if (a === "plan-job") { var pl = P.list.filter(function (x) { return x.id === t.getAttribute("data-p"); })[0]; if (pl) makePlanJob(pl, true); return; }
    if (a === "share") {
      var txt = "🛠️ Maintenance – open jobs\n" + filtered().filter(live).map(function (x) { return "• " + x.no + " " + x.title + " – " + placeLabel(x) + " – " + whoFix(x).replace(/^\S+\s/, "") + (overdue(x) ? " (OVERDUE)" : ""); }).join("\n");
      window.open("https://wa.me/?text=" + encodeURIComponent(txt), "_blank"); return;
    }
    if (!j) return;
    if (a === "assign") assignSheet(j);
    else if (a === "start") upd(j, { status: "working", startedAt: Date.now(), startedBy: user().name || "" }, "▶ Work started", "Started").then(function () { followPing(j, "▶ Work started"); }).catch(function () {});
    else if (a === "arrived") upd(j, { arrivedAt: Date.now(), arrivedBy: user().name || "", status: j.status === "open" ? "assigned" : j.status }, "🚚 Maintenance team arrived", "Team arrival saved").then(function () { followPing(j, "🚚 Team arrived"); }).catch(function () {});
    else if (a === "fixed") fixedSheet(j);
    else if (a === "pause") pauseSheet(j);
    else if (a === "resume") { var pz = j.paused || {}; upd(j, Object.assign(unpause(j), { status: "working", startedAt: j.startedAt || Date.now(), startedBy: j.startedBy || user().name || "" }), "▶ Work resumed (paused " + dur(Date.now() - (pz.at || Date.now())) + ")", "Resumed").then(function () { followPing(j, "▶ Work resumed"); }).catch(function () {}); }
    else if (a === "money") moneySheet(j);
    else if (a === "pay" && owner()) paySheet(j);
    else if (a === "pay-del" && owner()) { if (confirm("Delete this payment?")) db().collection("mtpay").doc(t.getAttribute("data-p")).delete().then(function () { A.toast("Deleted"); }).catch(function (er) { A.toast(errText(er)); }); }
    else if (a === "verify" && owner()) verifySheet(j, true);
    else if (a === "unverify" && owner()) verifySheet(j, false);
    else if (a === "cost-ok" || a === "cost-no") { var cc = T.costs.filter(function (x) { return x.id === t.getAttribute("data-c"); })[0]; if (cc && owner()) decide(j, cc, a === "cost-ok", !!t.getAttribute("data-by")); }
    else if (a === "cost-ask") { var ca = T.costs.filter(function (x) { return x.id === t.getAttribute("data-c"); })[0]; if (ca && owner()) askSheet([{ j: j, c: ca }]); }
    else if (a === "ok") checkSheet(j, true);
    else if (a === "notok") checkSheet(j, false);
    else if (a === "cancel") { var why = prompt("Why cancel this job?"); if (why !== null) upd(j, { status: "cancelled" }, "Cancelled" + (why ? ": " + why : ""), "Cancelled").catch(function () {}); }
    else if (a === "reopen") upd(j, { status: j.assignUid || j.vendor ? "assigned" : "open", reopened: (j.reopened || 0) + 1 }, "Opened again", "Opened again").catch(function () {});
    else if (a === "jpdf" || a === "jshare") jobPdf(j, a === "jshare");
    else if (a === "wacomp") { var ph = String(j.vendorPhone || j.suggestPhone || "").replace(/\D/g, ""); if (ph.length === 8) ph = "965" + ph; window.open("https://wa.me/" + ph + "?text=" + encodeURIComponent("Dear " + (j.vendor || j.suggestVendor || "") + ",\nPlease attend to this job:\n\n" + waText(j)), "_blank"); }
    else if (a === "wa") window.open("https://wa.me/?text=" + encodeURIComponent(waText(j)), "_blank");
    else if (a === "del" && confirm("Delete " + j.no + " for good?")) db().collection("mtjobs").doc(j.id).delete().then(function () { A.toast("Deleted"); location.hash = "#/mt"; }).catch(function (er) { A.toast(errText(er)); });
  });
  document.addEventListener("change", function (ev) {
    if (!A) return;
    var t = ev.target;
    if (t.matches && t.matches("[data-mt-place]")) { T.place = t.value; A.route(); return; }
    if (t.matches && t.matches("[data-mt-inc]")) { T.payInc = t.checked; A.route(); return; }
    if (t.name === "place" && t.closest && (t.closest("#mt-form") || t.closest("#mt-pform"))) { var o = document.querySelector("[data-mt-other]"); if (o) o.hidden = t.value !== "other"; return; }
    if (t.hasAttribute && t.hasAttribute("data-mt-qfile") && t.files && t.files.length) {
      var qfs = Array.prototype.slice.call(t.files), qroom = MAXQ - T.qph.length, qlist = T.qph;
      if (qfs.length > qroom) A.toast("Up to " + MAXQ + " photos / PDFs");
      qfs.slice(0, Math.max(0, qroom)).reduce(function (ch, f) {
        return ch.then(function () { return window.EZLeave.files.isPdf(f) ? window.EZLeave.files.read(f) : A.compressImage(f, 1000, 200000); })
          .then(function (d) { if (T.qph === qlist && qlist.length < MAXQ) { qlist.push(d); qDraw(); } }).catch(function (x) { A.toast(x.message, 5000); });
      }, Promise.resolve());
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
  document.addEventListener("submit", function (ev) {
    if (ev.target.id === "mt-form") { ev.preventDefault(); saveForm(ev.target); }
    if (ev.target.id === "mt-pform") { ev.preventDefault(); savePlan(ev.target); }
  });

  // 8.9.39 (owner: "when work starts, the main display shows maintenance on going with details – professional, animated")
  var GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.3 2.6a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1l.3 2.6h4l.3-2.6a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>';
  function onSite(j) { return j.status === "working" || (j.arrivedAt && (j.status === "assigned" || j.status === "open")); }
  function liveCard() {
    var list = T.list.filter(onSite).sort(function (a, b) { return (b.prio === "urgent") - (a.prio === "urgent") || (a.startedAt || a.arrivedAt || 0) - (b.startedAt || b.arrivedAt || 0); });
    if (!list.length) return "";
    var hm = function (t) { return new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); };
    var np = list.filter(function (j) { return j.paused; }).length;
    return '<div class="mtl"><div class="mtl-h"><span class="mtl-live"><i></i>LIVE</span><b>Maintenance in progress</b><em>' + list.length + "</em></div>" + (np ? '<div class="mtl-sub">' + (list.length - np) + " working · " + np + " paused</div>" : "") + list.slice(0, 4).map(function (j) {
      var st = j.status === "working", since = st ? j.startedAt || j.arrivedAt : j.arrivedAt, who = j.vendor || j.assignName || "Maintenance team", pz = j.paused;
      var steps = [["Arrived", !!j.arrivedAt], [pz ? "⏸ Paused" : "Working", st || !!pz], ["Finished", false], ["Checked", false]];
      return '<a class="mtl-job' + (j.prio === "urgent" ? " urg" : "") + (pz ? " pz" : "") + '" href="#/mt/j/' + e(j.id) + '"><div class="mtl-gear">' + GEAR + "</div>" +
        '<div class="mtl-body"><div class="mtl-t1"><b>' + e(j.title || "") + "</b>" + (j.prio === "urgent" ? '<span class="mtl-u">URGENT</span>' : "") + "</div>" +
        '<div class="mtl-t2">📍 ' + e(placeLabel(j)) + (j.area ? " · " + e(j.area) : "") + " · " + e(catName(j.cat)) + "</div>" +
        '<div class="mtl-t2">👷 ' + e(who) + (j.reportedBy ? " · reported by " + e(j.reportedBy) : "") + "</div>" +
        '<div class="mtl-st">' + steps.map(function (x) { return '<span class="' + (x[1] ? "on" : "") + '">' + x[0] + "</span>"; }).join("") + "</div>" +
        '<div class="mtl-bar"><i></i></div>' +
        (pz ? '<div class="mtl-pz">⏸ <b>' + e(pauseName(pz.reason).replace(/^\S+\s/, "")) + "</b>" + (pz.back ? (pz.reason === "tomorrow" && /^tomorrow/.test(backTxt(pz)) ? (pz.backTime ? " · " + e(pz.backTime) : "") : " · back " + e(backTxt(pz))) : "") + (pz.note ? "<br><span>" + e(pz.note) + "</span>" : "") + "</div>" +
          '<div class="mtl-t3">⏸ Paused since ' + e(hm(pz.at)) + (Date.now() - pz.at > 864e5 / 2 ? " (" + e(new Date(pz.at).toLocaleDateString([], { day: "numeric", month: "short" })) + ")" : "") + " · worked " + dur(Math.max(0, pz.at - since - (j.pauseMs || 0))) + "</div></div></a>"
        : '<div class="mtl-t3">' + (st ? "▶ Started " : "🚚 Team arrived ") + e(hm(since)) + ' · <b class="mtl-run" data-since="' + since + '" data-pm="' + (j.pauseMs || 0) + '">' + dur(Date.now() - since - (j.pauseMs || 0)) + "</b> " + (st ? "working" : "on site") + "</div></div></a>");
    }).join("") + (list.length > 4 ? '<a class="mtl-more" href="#/mt">+ ' + (list.length - 4) + " more →</a>" : "") + "</div>";
  }
  setInterval(function () { // keep the running time fresh without redrawing the page
    var els = document.querySelectorAll(".mtl-run[data-since]");
    for (var i = 0; i < els.length; i++) els[i].textContent = dur(Date.now() - Number(els[i].getAttribute("data-since")) - Number(els[i].getAttribute("data-pm") || 0));
  }, 30000);
  (window.EZModules = window.EZModules || []).push({ bannersHigh: true, banners: function () { A = window.EZApp; return can() && T.loaded ? liveCard() : ""; } });

  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      mt: function (parts) {
        A = window.EZApp;
        ownerSide();
        if (parts[1] === "new") return viewForm();
        if (parts[1] === "edit") return viewForm(parts[2]);
        if (parts[1] === "j") return viewJob(parts[2]);
        if (parts[1] === "plans") return viewPlans();
        if (parts[1] === "pay") return viewPays();
        if (parts[1] === "plan") return viewPlanForm(parts[2]);
        return viewMain();
      }
    },
    menu: function () {
      A = window.EZApp;
      if (!can()) return [];
      ownerSide();
      var c = counts(), n = (office() ? c.open : 0) + c.check + c.mine + c.money + c.verify;
      return [{ href: "#/mt", label: "Maintenance", icon: A.ICON.home, note: "Report a problem, follow it until it is fixed and checked", badge: n || "" }];
    },
    banners: function () {
      A = window.EZApp;
      if (!can() || !T.loaded) return "";
      ownerSide(); runPlans();
      var c = counts(), out = "";
      if (c.verify) out += '<a class="banner warn banner-link" href="#/mt" data-mt-tab="verify">🔍 ' + c.verify + " finished maintenance job" + (c.verify > 1 ? "s" : "") + " to verify →</a>";
      if (c.money) out += '<a class="banner bad banner-link" href="#/mt" data-mt-tab="money">💰 ' + c.money + " maintenance cost" + (c.money > 1 ? "s" : "") + " waiting for your approval →</a>";
      var todo = T.list.filter(function (j) { return live(j) || (j.status === "done" && j.respUid); }).sort(function (a2, b2) {
        var w = function (j) { return (j.prio === "urgent" ? 0 : 2) + (overdue(j) ? 0 : 1); }; return w(a2) - w(b2) || (a2.at || 0) - (b2.at || 0); });
      if (todo.length) {
        var nu = todo.filter(function (j) { return j.prio === "urgent"; }).length;
        out += '<div class="card mt-urgent' + (nu ? "" : " calm") + '"><div class="mt-urgent-h">' + (nu ? "🚨 Maintenance – " + nu + " urgent" : "🛠️ Maintenance – to do") + " <span>" + todo.length + "</span></div>" + todo.slice(0, 5).map(function (j) {
          var mineR = j.respUid === me(), mineW = isWorker(j) || inTeam(j);
          return '<a class="mt-urgent-row' + (mineR || mineW ? " mine" : "") + '" href="#/mt/j/' + e(j.id) + '">' + (j.photoIds && j.photoIds.length ? '<img alt="" data-mtph="' + e(j.photoIds[0]) + '"' + (T.phCache[j.photoIds[0]] ? ' src="' + T.phCache[j.photoIds[0]] + '"' : "") + ">" : '<span class="mt-urgent-ic">' + (j.prio === "urgent" ? "🚨" : isChk(j) ? "🔍" : "🛠️") + "</span>") +
            "<div><b>" + e(j.title) + "</b><small>" + e(placeLabel(j)) + (j.area ? " · " + e(j.area) : "") + (j.due ? " · by " + e(A.fmtDate(j.due)) : "") + (overdue(j) ? " · ⏰ overdue" : "") + "</small>" +
            "<small>" + e(whoFix(j)) + (j.respName ? " · ✅ in charge " + e(j.respName) : "") + " · " + e(j.status === "done" ? (isChk(j) ? "report sent" : "fixed – to submit") : (ST[j.status] || [""])[0]) + "</small>" +
            (mineR && j.status === "done" ? '<small class="mt-you">👉 You are in charge – open and submit it</small>' : mineR ? '<small class="mt-you">✅ You are in charge of this job</small>' : mineW ? '<small class="mt-you">👷 This job is yours</small>' : "") + "</div></a>";
        }).join("") + (todo.length > 5 ? '<a class="link" href="#/mt">See all ' + todo.length + " →</a>" : "") + "</div>";
      }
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
      if (c.verify) acts.push({ n: c.verify, text: "maintenance job" + (c.verify > 1 ? "s" : "") + " to verify", href: "#/mt", tone: "warn", icon: "home" });
      if (c.plansDue) acts.push({ n: c.plansDue, text: "regular service" + (c.plansDue > 1 ? "s" : "") + " due", href: "#/mt/plans", tone: "warn", icon: "calendar" });
      if (c.money) acts.push({ n: c.money, text: "maintenance cost" + (c.money > 1 ? "s" : "") + " to approve", href: "#/mt", tone: "bad", icon: "money" });
      if (c.over) acts.push({ n: c.over, text: "maintenance job" + (c.over > 1 ? "s" : "") + " overdue", href: "#/mt", tone: "bad", icon: "home" });
      return { actions: acts, stats: [{ label: "Maintenance open", value: c.open, href: "#/mt" }], quick: [{ href: "#/mt/new", label: "Report a problem", icon: "home" }] };
    },
    notify: function () {
      A = window.EZApp;
      var todo = [], events = [], c = counts();
      if (office()) { var n = T.list.filter(function (j) { return j.status === "open"; }).length; if (n) todo.push({ n: n, text: n > 1 ? "maintenance reports to assign" : "maintenance report to assign", href: "#/mt" }); }
      if (c.mine) todo.push({ n: c.mine, text: c.mine > 1 ? "maintenance jobs for you" : "maintenance job for you", href: "#/mt" });
      if (c.verify) todo.push({ n: c.verify, text: c.verify > 1 ? "maintenance jobs to verify" : "maintenance job to verify", href: "#/mt" });
      if (c.money) todo.push({ n: c.money, text: c.money > 1 ? "maintenance costs to approve" : "maintenance cost to approve", href: "#/mt" });
      if (c.check) todo.push({ n: c.check, text: c.check > 1 ? "maintenance jobs to check" : "maintenance job to check", href: "#/mt" });
      T.list.forEach(function (j) {
        if (j.reportedByUid === me() && j.confirmedAt && j.confirmedByUid !== me()) events.push({ at: j.confirmedAt, icon: "🛠️", text: j.no + " " + j.title + " – checked and closed by " + (j.confirmedBy || ""), href: "#/mt/j/" + j.id });
      });
      return { todo: todo, events: events };
    },
    afterRender: function () {
      A = window.EZApp;
      if (T.autoAssign && location.hash === "#/mt/j/" + T.autoAssign) { var aj = job(T.autoAssign); if (aj) { T.autoAssign = ""; setTimeout(function () { assignSheet(aj); }, 150); } }
      if (document.getElementById("mt-ph")) phDraw();
      document.querySelectorAll("img[data-mtph]:not([src])").forEach(function (img) {
        var id = img.getAttribute("data-mtph");
        (T.phCache[id] ? Promise.resolve(T.phCache[id]) : db().collection("mtphotos").doc(id).get().then(function (s) { var d = s.exists ? s.data().data : null; if (d) T.phCache[id] = d; return d; }))
          .then(function (d) { if (d) { img.src = d; img.style.cursor = "zoom-in"; img.onclick = function () { if (A.photoViewer) A.photoViewer(d, "Maintenance photo"); }; } }).catch(function () {});
      });
    },
    holdRefresh: function (hash) { return /^#\/mt\/(new|edit|plan\/)/.test(hash); },
    subscribe: function (st, add) {
      A = window.EZApp;
      T.list = []; T.loaded = false;
      if (!can()) return;
      var since = Date.now() - 400 * 864e5;
      add(db().collection("mtjobs").where("at", ">=", since).onSnapshot(function (s) {
        T.list = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        T.loaded = true; runPlans(); A.refresh();
      }, function () { T.loaded = true; A.refresh(); }));
      add(db().collection("settings").doc("appcfg").onSnapshot(function (d) {
        T.mtOwner = (d.exists && d.data().mtOwner) || "";
        ownerSide();
      }, function () {}));
      P.list = []; P.loaded = false; P.ran = 0;
      add(db().collection("mtplans").onSnapshot(function (s2) {
        P.list = s2.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); P.loaded = true; runPlans(); A.refresh();
      }, function () { P.loaded = true; }));
      T.costs = [];
      if (T.costUnsub) { T.costUnsub(); T.costUnsub = null; }
      add(function () { if (T.costUnsub) { T.costUnsub(); T.costUnsub = null; } if (T.payUnsub) { T.payUnsub(); T.payUnsub = null; } T.pays = []; });
    }
  });
  /** 8.9.83: facility maintenance paid (mtpay, main EZ Management account only) for the Expenses report */
  function paidRows(period) {
    if (!A || !owner()) return [];
    ownerSide();
    return (T.pays || []).filter(function (x) { return (x.date || "").indexOf(period) === 0 && Number(x.amount) > 0; }).map(function (x) {
      return { ref: x.jobNo || "", date: x.date, paidOn: x.date, kind: "Facility maintenance", category: "Facility maintenance" + (x.service ? " (service)" : ""), who: x.paidTo || "", plate: "",
        place: x.placeName || "", desc: (x.title || "") + (x.placeName ? " · " + x.placeName : ""), method: (x.method || "") + (x.ref ? " · " + x.ref : ""), approvedBy: "Owner", paidBy: x.by || "",
        receipts: (x.photos || []).length + (x.files || []).length, confirmed: "", status: "paid", amount: Number(x.amount) || 0, paid: true, wh: x.place || "" };
    });
  }
  window.EZMaint = { counts: function () { return counts(); }, paidRows: paidRows,
    /** 8.9.136 business dashboard: facility maintenance jobs (check jobs left out) */
    biz: function (ym) {
      if (!T.loaded) return null;
      var l = T.list.filter(function (j) { return j.kind !== "check"; }), m = function (t) { return t && A.dateOf(t).slice(0, 7) === ym; };
      return { open: l.filter(live).length, urgent: l.filter(function (j) { return live(j) && j.prio === "urgent"; }).length, over: l.filter(overdue).length,
        working: l.filter(function (j) { return j.status === "working"; }).length, reported: l.filter(function (j) { return m(j.at); }).length,
        done: l.filter(function (j) { return m(j.doneAt); }).length };
    } };
})();

/* 8.9.111: full refresh of the app files on every phone */
