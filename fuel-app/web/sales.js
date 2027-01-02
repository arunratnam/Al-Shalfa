/*
 * Customer inquiries, proposals and job orders.
 *  - inquiries/{id}: no INQ-2026-0001, date, source, company, contact, phone, email, area, needs (what they want), storageType
 *    (general | food | chilled | frozen | container), warehouse (id), startDate, months, lines [{desc, qty, unit, rate}], monthly (KD),
 *    commodity, ref (proposal reference = job order number, e.g. EZ-JO-00079-GF, editable), notes (extra lines on the proposal),
 *    rev (proposal revision), status new|sent|follow|won|lost, lostReason, followups [{at, by, how, note}],
 *    nextDate (next follow-up), sentAt, ownerUid/ownerName (handled by), history [{what, by, at, note}].
 *    8.9.246: lines also carry st (food | chilled | frozen, cold / food inquiries only: one inquiry can have both), temp ("-20 °C", "+2 to +8 °C"), pl / pw / ph (pallet
 *    length, width, height in cm, unit pallet only), kg (weight of one pallet), cnt (cartons / pieces, total); flow (how often goods go in and out); askedAt / askedBy (details asked); files [{name, size, mime, kind photo | file, ids}] = the customer's packing list (parts in vphotos, forUid = who handles the inquiry).
 *    When the customer confirms: jobNo (the reference, editable), jobStatus confirmed|receiving|storing|completed|cancelled, jobAt, jobBy.
 *  - salescounters/{inq-YYYY | ref}: {n}. salesconfig/main: proposal notes and required documents (managers and admin edit);
 *    the letterhead (addresses, phone) comes from config.js "proposal", the artwork from img/proposal/.
 * Who: managers and the admin, and people the admin ticked "Sales / inquiries" on People (users/{uid}.sales).
 * Where goods can go: containers only in the open yard; dry food and frozen (-20 °C) only in Ardiya.
 */
(function () {
  "use strict";

  var A;
  var Q = { list: [], loaded: false, cfg: null, tab: "follow", find: "", customers: [], moves: {}, invs: [] };
  var SOURCES = ["Phone call", "WhatsApp", "Walk-in", "Email", "Website", "Referral", "Existing customer", "Customer portal", "Other"];
  var HOW = ["Call", "WhatsApp", "Email", "Visit / meeting", "Site visit", "Other"];
  var TYPES = [
    ["general", "General goods", "Ambient, dry"],
    ["food", "Food – dry", "Ambient, dry (Ardiya only)"],
    ["chilled", "Chilled food", "Refrigerated, above 0 °C (Ardiya – check the free chilled space first)"],
    ["frozen", "Frozen food (−20 °C)", "Frozen −20 °C (Ardiya only)"],
    ["container", "Containers (open yard)", "Open yard (containers only)"]
  ];
  var UNITS = [["cbm", "CBM"], ["sqm", "SQM"], ["pallet", "Pallet"], ["c20", "Container 20 ft"], ["c40", "Container 40 ft"], ["c40hc", "Container 40 ft HC"],
    ["c45hc", "Container 45 ft HC"], ["lump", "Lump sum"]];
  var CONTAINER_UNITS = ["c20", "c40", "c40hc", "c45hc"];
  var STS = { "new": ["New", "info"], sent: ["Proposal sent", "warn"], follow: ["Following up", "warn"], won: ["Job confirmed", "good"], lost: ["Lost", "muted"] };
  var JOB = [["confirmed", "Confirmed"], ["receiving", "Receiving goods"], ["storing", "In storage"], ["completed", "Completed"], ["cancelled", "Cancelled"]];
  var ART = {};
  var COMMODITY = { general: "General", food: "Food - dry", chilled: "Chilled food", frozen: "Frozen food (-20 °C)", container: "Containers" };

  var KIND = { food: "Dry", chilled: "Chilled", frozen: "Frozen" }; // 8.9.246 per line, so one inquiry can have frozen and chilled pallets
  // 8.9.247 what the goods usually are: chips on the form (tap = add to / take off the line)
  var ITEMS = {
    food: ["Rice", "Cooking oil", "Sauces", "Sugar", "Flour", "Canned food", "Pasta", "Spices", "Lentils / beans", "Tea / coffee", "Juice / drinks", "Water", "Biscuits / snacks", "Milk powder"],
    chilled: ["Milk / laban", "Cheese", "Yoghurt", "Butter", "Eggs", "Fresh meat", "Fresh chicken", "Fruits", "Vegetables", "Chocolate", "Fresh juice"],
    frozen: ["Meat", "Chicken", "Fish / seafood", "Ice cream", "French fries", "Frozen vegetables", "Frozen fruits", "Bread / dough", "Ready meals"]
  };

  function e(s) { return A.esc(s); }
  function user() { return A.st.user || {}; }
  function db() { return A.S.db(); }
  function now() { return Date.now(); }
  function back(href, label) { return '<a class="link back-link" href="' + href + '">← ' + label + "</a>"; }
  function kv(k, v) { return "<div><span>" + e(k) + "</span><b>" + e(v === 0 ? "0" : v || "—") + "</b></div>"; }
  function find(id) { return Q.list.filter(function (x) { return x.id === id; })[0] || null; }
  function badge(x) { var s = STS[x.status] || [x.status, "muted"]; return '<span class="status ' + s[1] + '">' + e(s[0]) + "</span>"; }
  function jobLabel(s) { return (JOB.filter(function (j) { return j[0] === s; })[0] || ["", s || ""])[1]; }
  function unitLabel(u) { return (UNITS.filter(function (x) { return x[0] === u; })[0] || ["", u || ""])[1]; }
  function typeOf(t) { return TYPES.filter(function (x) { return x[0] === t; })[0] || TYPES[0]; }
  function isFood(t) { return !!KIND[t]; }
  function kindOf(l, x) { return isFood(x.storageType) ? (KIND[l.st] ? l.st : x.storageType) : ""; }
  /** the kinds of food in an inquiry, the chosen storage type first */
  function kindsOf(x) {
    if (!isFood(x.storageType)) return [];
    var k = (x.lines || []).map(function (l) { return kindOf(l, x); }).filter(function (v, i, a) { return a.indexOf(v) === i; });
    return k.length ? k.sort(function (a, b) { return (b === x.storageType) - (a === x.storageType); }) : [x.storageType];
  }
  function typeTxt(x) { var k = kindsOf(x); return k.length > 1 ? k.map(function (v) { return KIND[v]; }).join(" + ") + " food" : typeOf(k[0] || x.storageType)[1]; }
  function commodityOf(x) { return kindsOf(x).map(function (v) { return COMMODITY[v]; }).join(" + ") || COMMODITY[x.storageType] || ""; }
  /** "Chilled · +2 to +8 °C · pallet 180 cm high" */
  function lineInfo(l, x) {
    var k = kindOf(l, x), d = l.pl && l.pw && l.ph ? "each pallet " + l.pl + " × " + l.pw + " × " + l.ph + " cm" : [l.pl ? "pallet length " + l.pl + " cm" : "", l.pw ? "pallet width " + l.pw + " cm" : "", l.ph ? "pallet height " + l.ph + " cm" : ""].filter(Boolean).join(" · ");
    return [k ? KIND[k] : "", l.temp || "", l.cnt ? l.cnt + " cartons / pcs" : "", d, l.kg ? l.kg + " kg each pallet" : "", palCbm(l) ? "about " + palCbm(l) + " CBM" : ""].filter(Boolean).join(" · ");
  }
  /** CBM of the pallets by their sizes: information only, never used for the price */
  function palCbm(l) { var v = (Number(l.pl) || 0) * (Number(l.pw) || 0) * (Number(l.ph) || 0) * (Number(l.qty) || 0); return l.unit === "pallet" && v ? Math.round(v / 1000 + 1e-7) / 1000 : 0; }
  function tempTxt(t) { t = String(t || "").trim().replace(/[\u2212\u2013]/g, "-"); return /^[-+]?\d+([.,]\d+)?(\s*(to|-|\/)\s*[-+]?\d+([.,]\d+)?)?$/i.test(t) ? t + " °C" : t; }
  function canEditCfg() { return ["manager", "admin"].indexOf(user().role) >= 0; }
  function isOpen(x) { return x.status === "new" || x.status === "sent" || x.status === "follow"; }
  function addDays(iso, n) { var p = iso.split("-"), d = new Date(+p[0], +p[1] - 1, +p[2] + n); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function ref(x) { return x.jobNo || x.ref || x.no || ""; }
  function propCfg() { return (A.C && A.C.proposal) || {}; }
  /** Two letters from the company name for the reference: "Yiaco Medical Company" → YM. */
  function initials(name) {
    var w = String(name || "").toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").split(/\s+/).filter(function (x) {
      return x && ["CO", "COMPANY", "WLL", "W", "L", "KSCP", "KSC", "K", "S", "C", "P", "LLC", "THE", "AND", "OF", "FOR", "GROUP", "INTL"].indexOf(x) < 0;
    });
    return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "XX").slice(0, 2)).toUpperCase();
  }
  function refFor(n, company) { return (propCfg().refPrefix || "JO-") + ("0000" + n).slice(-5) + "-" + initials(company); }
  function refTaken(r, id) { r = String(r || "").trim().toUpperCase(); return Q.list.some(function (x) { return x.id !== id && [x.ref, x.jobNo].some(function (y) { return String(y || "").toUpperCase() === r; }); }); }
  function money(n) { return A.kd(n); }

  /** Who may use this section. */
  function canSales(u) { u = u || user(); return u.active !== false && !u.pending && (u.role === "manager" || u.role === "admin" || u.sales === true); }

  /** Warehouses allowed for a storage type (from Company settings): containers → open yard, food / chilled / frozen → Ardiya. */
  function whFor(type) {
    var all = (A.tcfg().warehouses || []).filter(function (w) { return w.active !== false; });
    var yard = all.filter(function (w) { return /open\s*yard|yard/i.test(w.name + " " + w.id); });
    var ardiya = all.filter(function (w) { return /ardiya/i.test(w.name + " " + w.id); });
    if (type === "container") return yard.length ? yard : all;
    if (isFood(type)) return ardiya.length ? ardiya : all;
    // 8.9.246 (owner): Ardiya is for food, the other warehouses are general
    var gen = all.filter(function (w) { return yard.indexOf(w) < 0 && ardiya.indexOf(w) < 0; });
    return gen.length ? gen : all;
  }
  /** every warehouse can be chosen; choosing one sets the storage type that belongs to it */
  function whAll() { return (A.tcfg().warehouses || []).filter(function (w) { return w.active !== false; }); }
  function typeFits(t, wh) { return whFor(t).some(function (w) { return w.id === wh; }); }
  function whOptions(cur) { return whAll().concat((A.tcfg().warehouses || []).filter(function (w) { return w.active === false && w.id === cur; })).map(function (w) { return '<option value="' + e(w.id) + '"' + (w.id === cur ? " selected" : "") + ">" + e(w.name) + "</option>"; }).join(""); }
  function whName(id) { var w = (A.tcfg().warehouses || []).filter(function (x) { return x.id === id; })[0]; return w ? w.name : id || ""; }
  function unitsFor(type) { return type === "container" ? CONTAINER_UNITS : ["cbm", "sqm", "pallet", "lump"]; }
  function monthly(lines) { return Math.round(A.sum(lines || [], function (l) { return (Number(l.qty) || 0) * (Number(l.rate) || 0); }) * 1000) / 1000; }
  function due(x) { return isOpen(x) && x.nextDate && x.nextDate <= A.today(); }
  function cfg() {
    var c = Q.cfg || {}, pc = propCfg();
    return { notes: c.notes !== undefined ? c.notes : (pc.notes || []).join("\n"), docs: c.docs !== undefined ? c.docs : (pc.docs || []).join("\n") };
  }
  function lines(t) { return String(t || "").split("\n").map(function (x) { return x.trim(); }).filter(Boolean); }

  /** The proposal artwork (logo, watermark, QR code, certificates) as data URLs; missing files are skipped. */
  function loadArt() {
    if (ART.p) return ART.p;
    ART.p = Promise.all(["logo", "watermark", "qr", "badges"].map(function (k) {
      if (propCfg().artwork === false) return null;
      return fetch("img/proposal/" + k + ".jpg").then(function (r) { if (!r.ok) throw new Error(); return r.blob(); }).then(function (b) {
        return new Promise(function (ok) { var fr = new FileReader(); fr.onload = function () { ART[k] = fr.result; ok(); }; fr.onerror = function () { ok(); }; fr.readAsDataURL(b); });
      }).catch(function () {});
    }));
    return ART.p;
  }

  // ------------------------------------------------------------------ list

  function row(x) {
    var lines = x.lines || [];
    var vol = lines.map(function (l) { return (Number(l.qty) || 0) + " " + unitLabel(l.unit); }).join(", ");
    var next = isOpen(x) && x.nextDate ? (x.nextDate < A.today() ? '<span class="warnline">Follow-up overdue (' + e(A.fmtDate(x.nextDate)) + ")</span>" :
      x.nextDate === A.today() ? '<span class="warnline">Follow up today</span>' : "<span>Next follow-up " + e(A.fmtDate(x.nextDate)) + "</span>") : "";
    return '<a class="item" href="#/sales/i/' + e(x.id) + '"><div class="main"><b>' + e(x.company || x.contact || "") + (x.portal ? " 💬" : "") + "</b><span>" +
      e(ref(x)) + " · " + e(typeTxt(x)) + (vol ? " · " + e(vol) : "") + "</span>" + next + "</div>" +
      '<div class="side">' + (x.status === "won" ? '<span class="status ' + (x.jobStatus === "cancelled" ? "muted" : x.jobStatus === "completed" ? "info" : "good") + '">' + e(jobLabel(x.jobStatus)) + "</span>" : badge(x)) +
      (x.monthly ? '<span class="sub" style="margin:0;font-size:12.5px">KD ' + e(money(x.monthly)) + "/mo</span>" : "") + "</div></a>";
  }

  function viewList() {
    var t = A.today(), month = t.slice(0, 7), all = Q.list.slice();
    var q = Q.find.trim().toLowerCase();
    if (q) all = all.filter(function (x) { return [x.company, x.contact, x.phone, x.no, x.ref, x.jobNo, x.needs].join(" ").toLowerCase().indexOf(q) >= 0; });
    var open = all.filter(isOpen), dueL = open.filter(due), jobs = all.filter(function (x) { return x.status === "won"; });
    var wonM = Q.list.filter(function (x) { return x.status === "won" && String(x.jobDate || "").slice(0, 7) === month; });
    var h = back("#/more", "More") + '<div class="spread"><h1>Inquiries &amp; jobs</h1><a class="btn small primary" href="#/sales/new">+ New inquiry</a></div>' +
      '<p class="sub">Customer inquiries, proposals, follow-ups and confirmed job orders.</p>' +
      '<div class="kpis">' + A.kpi("Open inquiries", Q.list.filter(isOpen).length, "", Q.list.filter(due).length ? Q.list.filter(due).length + " to follow up" : "follow-ups up to date", Q.list.filter(due).length > 0) +
      A.kpi("Proposals sent", Q.list.filter(function (x) { return String(x.sentDate || "").slice(0, 7) === month; }).length, "", A.monthLabel(month)) +
      A.kpi("Jobs won", wonM.length, "", A.monthLabel(month)) +
      A.kpi("Won per month", "KD " + money(A.sum(wonM, function (x) { return x.monthly || 0; })), "", "storage value " + A.monthLabel(month)) + "</div>" +
      '<div class="field" style="margin:4px 0 10px"><input type="search" id="q-find" placeholder="Search company, phone, INQ / JO number" aria-label="Search" value="' + e(Q.find) + '"></div>' +
      '<div class="chips" style="margin-bottom:12px">' + [["follow", "Follow-ups" + (dueL.length ? " (" + dueL.length + ")" : "")], ["open", "Open (" + open.length + ")"], ["jobs", "Jobs (" + jobs.filter(function (x) { return x.jobStatus !== "completed" && x.jobStatus !== "cancelled"; }).length + ")"],
        ["lost", "Lost"], ["all", "All"], ["inv", "Invoices" + (Q.invs.filter(overdue).length ? " (" + Q.invs.filter(overdue).length + " overdue)" : "")]].map(function (c) {
        return '<button class="chip' + (Q.tab === c[0] ? " on" : "") + '" data-qa="tab" data-v="' + c[0] + '">' + e(c[1]) + "</button>";
      }).join("") + '<button class="chip" data-qa="blank">📄 Form for customers</button>' + (canEditCfg() ? '<button class="chip" data-qa="cfg">⚙ Proposal settings</button>' : "") + "</div>";
    var empty = function (s) { return '<div class="card empty"><b>' + (Q.loaded ? s : "Loading…") + "</b></div>"; };
    var list = function (l) { return '<div class="card flush list">' + l.map(row).join("") + "</div>"; };
    if (Q.tab === "inv") return h + viewInvoices();
    if (Q.tab === "follow") {
      var upcoming = open.filter(function (x) { return !due(x); }).sort(function (a, b) { return (a.nextDate || "9").localeCompare(b.nextDate || "9"); });
      return h + '<div class="section-title"><h2>Due today or overdue</h2></div>' + (dueL.length ? list(dueL.sort(function (a, b) { return a.nextDate.localeCompare(b.nextDate); })) : empty("Nothing to follow up today")) +
        '<div class="section-title"><h2>Coming up</h2></div>' + (upcoming.length ? list(upcoming) : empty("No open inquiries"));
    }
    var pick = Q.tab === "open" ? open : Q.tab === "jobs" ? jobs : Q.tab === "lost" ? all.filter(function (x) { return x.status === "lost"; }) : all;
    if (Q.tab === "jobs") pick.sort(function (a, b) { return (b.jobNo || "").localeCompare(a.jobNo || ""); });
    else pick.sort(function (a, b) { return (b.no || "").localeCompare(a.no || ""); });
    return h + (pick.length ? list(pick) : empty(Q.tab === "jobs" ? "No jobs yet" : "Nothing here")) +
      (pick.length ? '<div class="btn-row" style="margin-top:14px"><button class="btn" data-qa="csv">Excel (CSV)</button></div>' : "");
  }

  // ------------------------------------------------------------------ form

  var GENERAL = ["Furniture", "Electronics", "Home appliances", "Household goods", "Clothes / textiles", "Shoes / bags", "Cosmetics", "Medical supplies", "Paper / files", "Packing material", "Building material", "Tools / machines", "Spare parts", "Toys"];
  /** the goods of a line as a list: "Rice, Sugar" */
  function descList(v) { return String(v || "").split(",").map(function (t) { return t.trim(); }).filter(function (t) { return t && !/^storage charges$/i.test(t); }); }
  function itemChips(k, desc) {
    var on = descList(desc).map(function (t) { return t.toLowerCase(); });
    return "<span>" + KIND[k] + " items – tap what they have</span>" + ITEMS[k].map(function (t) {
      return '<button type="button" class="chip' + (on.indexOf(t.toLowerCase()) >= 0 ? " on" : "") + '" data-qa="item" data-v="' + e(t) + '">' + e(t) + "</button>"; }).join("");
  }
  function lineRow(l, type) {
    l = l || {};
    var units = unitsFor(type), u = units.indexOf(l.unit) >= 0 ? l.unit : units[0];
    return '<div class="wh-item q-line"><div class="wh-item-top"><input data-k="desc" placeholder="Goods (e.g. Cartons of rice, frozen chicken, 40 ft container)" aria-label="Goods" value="' + e(l.desc || "") + '">' +
      '<button type="button" class="wh-x" data-qa="line-del" aria-label="Remove line">×</button></div>' +
      '<div class="q-items"' + (isFood(type) ? ">" + itemChips(KIND[l.st] ? l.st : type, l.desc) : " hidden>") + "</div>" +
      '<div class="q-grid"><label>Quantity<input data-k="qty" type="number" inputmode="decimal" min="0" step="any" value="' + e(l.qty === undefined ? "" : l.qty) + '"></label>' +
      '<label>Volume unit<select data-k="unit">' + units.map(function (x) { return '<option value="' + x + '"' + (x === u ? " selected" : "") + ">" + e(unitLabel(x)) + "</option>"; }).join("") + "</select></label>" +
      '<label>Rate KD / unit / month<input data-k="rate" type="number" inputmode="decimal" min="0" step="0.001" value="' + e(l.rate === undefined ? "" : l.rate) + '"></label>' +
      '<div class="wh-calc"><b data-out="amt">' + money((Number(l.qty) || 0) * (Number(l.rate) || 0)) + "</b><br>KD / month</div></div>" +
      '<div class="q-ex"' + (type === "container" ? " hidden" : "") + "><label data-x=\"food\"" + (isFood(type) ? "" : " hidden") + '>Kind<select data-k="st" data-nosearch' + (KIND[l.st] && l.st !== type ? " data-hand" : "") + ">" + Object.keys(KIND).map(function (k) {
        return '<option value="' + k + '"' + (k === (KIND[l.st] ? l.st : type) ? " selected" : "") + ">" + KIND[k] + "</option>"; }).join("") + "</select></label>" +
      '<label data-x="food"' + (isFood(type) ? "" : " hidden") + '>Temperature °C<input data-k="temp" type="text" maxlength="24" autocomplete="off" placeholder="e.g. -18 or +2 to +8" value="' + e(l.temp || "") + '"></label>' +
      '<label>Cartons / pieces (total)<input data-k="cnt" type="number" inputmode="numeric" min="0" step="1" value="' + e(l.cnt || "") + '"></label>' +
      [["pl", "Pallet length cm", "120"], ["pw", "Pallet width cm", "100"], ["ph", "Pallet height cm", "180"], ["kg", "Weight of 1 pallet kg", "600"]].map(function (k) {
        return '<label data-x="pal"' + (u === "pallet" ? "" : " hidden") + ">" + k[1] + '<input data-k="' + k[0] + '" type="number" inputmode="decimal" min="0" step="any" placeholder="e.g. ' + k[2] + '" value="' + e(l[k[0]] || "") + '"></label>';
      }).join("") + '</div><div class="sub q-pal" data-out="pal" style="margin:6px 0 0;font-size:12.5px"></div></div>';
  }

  // ---- 8.9.246 the customer's packing list: photos, PDF, Excel, Word (up to 6, 5 MB each), in parts in vphotos like the leave documents
  var MAX_FILES = 6, FILE_MAX = 5 * 1024 * 1024, PART = 900000, FILE_RE = /\.(pdf|xlsx|xls|csv|docx|doc)$/i;
  function fIcon(f) { return f.kind === "photo" ? "🖼️" : /\.pdf$/i.test(f.name) ? "📄" : /\.(xlsx?|csv)$/i.test(f.name) ? "📊" : "📎"; }
  function fSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
  function fRow(f, attr, del) {
    return '<div class="lv-pdf"><button type="button" class="btn lv-pdfb" data-qa="file-open" ' + attr + ">" + fIcon(f) + " <span>" + e(f.name) + "</span><small>" + fSize(f.size) + "</small></button>" +
      (del ? '<button type="button" class="wh-ph-x" title="Remove" aria-label="Remove file" data-qa="file-del" ' + attr + ">×</button>" : "") + "</div>";
  }
  function drawFiles() {
    var h = document.getElementById("q-files");
    if (h) h.innerHTML = Q.files.map(function (f, i) { return fRow(f, 'data-i="' + i + '"', true); }).join("");
  }
  function addFiles(input) {
    var fs = Array.prototype.slice.call(input.files || []), list = Q.files;
    input.value = "";
    Q.reading = (Q.reading || 0) + 1;
    fs.reduce(function (c, f) {
      return c.then(function () {
        if (list.length >= MAX_FILES) throw new Error("Up to " + MAX_FILES + " files on one inquiry.");
        if (FILE_RE.test(f.name || "")) {
          if (f.size > FILE_MAX) throw new Error(f.name + " is too big (" + fSize(f.size) + "). Up to 5 MB.");
          if (!f.size) throw new Error(f.name + " is empty.");
          return new Promise(function (ok, no) {
            var rd = new FileReader();
            rd.onload = function () { list.push({ name: f.name, size: f.size, mime: f.type || "", kind: "file", data: String(rd.result).split(",")[1] || "" }); ok(); };
            rd.onerror = function () { no(new Error("Couldn't read " + f.name + ".")); };
            rd.readAsDataURL(f);
          });
        }
        if (!/^image\//.test(f.type || "")) throw new Error((f.name || "This file") + ": only photos, PDF, Excel, CSV and Word files.");
        return A.compressImage(f, 2000, 700000).then(function (d) {
          list.push({ name: "Photo " + (list.filter(function (y) { return y.kind === "photo"; }).length + 1), size: Math.round(d.length * 0.75), mime: "image/jpeg", kind: "photo", data: d });
        });
      });
    }, Promise.resolve()).catch(function (er) { A.toast(er.message || "Couldn't read the file"); }).then(function () { Q.reading--; if (list === Q.files) drawFiles(); });
  }
  /** saves the new files; each keeps its ids, so trying again never uploads the same file twice */
  function uploadFiles(list, forUid, step) {
    return list.reduce(function (c, f, i) {
      return c.then(function () {
        if (f.ids || f.cf) return;
        step("Uploading file " + (i + 1) + " of " + list.length + "…");
        var parts = [], ids = [];
        if (f.kind === "photo") parts = [f.data]; else for (var k = 0; k < f.data.length; k += PART) parts.push(f.data.slice(k, k + PART));
        return parts.reduce(function (c2, t) {
          return c2.then(function () { var d = db().collection("vphotos").doc(); return d.set({ data: t, ownerUid: user().uid, forUid: forUid, createdAt: now() }).then(function () { ids.push(d.id); }); });
        }, Promise.resolve()).then(function () { f.ids = ids; });
      });
    }, Promise.resolve()).then(function () { return list.map(function (f) { return f.cf ? { name: f.name, size: f.size, mime: f.mime, kind: f.kind, cf: f.cf } : { name: f.name, size: f.size, mime: f.mime, kind: f.kind, ids: f.ids }; }); });
  }
  function dropFiles(fs) { fs.forEach(function (f) { (f.ids || []).forEach(function (id) { db().collection("vphotos").doc(id).delete().catch(function () {}); }); }); }
  function openFile(f, x) {
    if (!f) return;
    // 8.9.250 a file the customer sent from the portal comes through the server
    var got = f.data ? Promise.resolve(f.data) : f.cf ? desk("quoteFile", { id: (x && x.id) || (document.getElementById("q-form") || document.body).getAttribute("data-id"), fid: f.cf }).then(function (r) { return f.kind === "photo" ? r.data : r.data.split(",")[1]; }) : Promise.all(f.ids.map(function (id) { return db().collection("vphotos").doc(id).get(); })).then(function (ds) {
      if (ds.some(function (d) { return !d.exists; })) throw new Error("File not found");
      return ds.map(function (d) { return d.data().data; }).join("");
    });
    if (!f.data) A.toast("Opening…");
    got.then(function (data) {
      if (f.kind === "photo") { A.photoViewer(data, f.name); return; }
      var bin = atob(data), a = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
      var b = new Blob([a], { type: f.mime || (/\.pdf$/i.test(f.name) ? "application/pdf" : "application/octet-stream") });
      if (!A.canShare()) { A.saveFile(b, f.name); return; }
      A.sheet('<h2 style="margin:0 0 10px;overflow-wrap:anywhere">' + fIcon(f) + " " + e(f.name) + '</h2><div class="btn-row"><button class="btn" id="qf-dl">Download</button><button class="btn primary" id="qf-sh">Open / share</button></div>', function (box, close) {
        box.querySelector("#qf-dl").onclick = function () { A.saveFile(b, f.name); close(); };
        box.querySelector("#qf-sh").onclick = function () { A.shareFile(b, f.name, f.name); close(); };
      });
    }).catch(function (er) { A.toast(er.code === "permission-denied" ? "Only the office and the person who handles this inquiry can open it." : A.S.friendly(er).message || er.message); });
  }

  function viewForm(id) {
    var x = id ? find(id) : null;
    if (id && !x) return back("#/sales", "Inquiries") + '<div class="card empty"><b>' + (Q.loaded ? "Inquiry not found" : "Loading…") + "</b></div>";
    // 7.9: a site survey can start the inquiry (EZSales.prefill from schedule.js), used once
    x = x || Object.assign({ date: A.today(), source: "Phone call", storageType: "general", lines: [{ desc: "Storage Charges" }], nextDate: addDays(A.today(), 2) }, Q.prefill || {});
    if (!id) Q.prefill = null;
    Q.files = (x.files || []).slice();
    if (!x.warehouse) x = Object.assign({}, x, { warehouse: (whFor(x.storageType)[0] || {}).id || "" });
    return back(id ? "#/sales/i/" + id : "#/sales", id ? x.no : "Inquiries") + "<h1>" + (id ? "Edit " + e(x.no) : "New inquiry") + "</h1>" +
      '<form id="q-form" class="stack" novalidate data-id="' + e(id || "") + '">' +
      '<div class="card stack"><div class="eyebrow">Customer</div>' +
      '<div class="grid2">' + A.field("company", "Company / customer name", "text", x.company || "", 'required placeholder="e.g. Gulf Foods Co."') + A.field("contact", "Contact person", "text", x.contact || "", 'placeholder="e.g. Mr. Ahmed"') + "</div>" +
      '<div class="grid2">' + A.field("phone", "Phone / WhatsApp", "tel", x.phone || "", 'inputmode="tel" placeholder="e.g. 9999 1234"') + A.field("email", "Email", "email", x.email || "", 'placeholder="name@company.com"') + "</div>" +
      '<div class="grid2">' + A.field("area", "Area / address", "text", x.area || "", 'placeholder="e.g. Shuwaikh Industrial"') + A.selectField("source", "How they found us", SOURCES, x.source || "") + "</div>" +
      '<div class="grid2">' + A.field("date", "Inquiry date", "date", x.date || A.today(), "required") + A.field("crNo", "CR No. (optional)", "text", x.crNo || "", "") + "</div></div>" +
      '<div class="card stack"><div class="eyebrow">What they want to store</div>' +
      '<div class="field"><label>Storage type</label><div class="chips" id="q-types">' + TYPES.map(function (t) {
        return '<button type="button" class="chip' + (x.storageType === t[0] ? " on" : "") + '" data-qa="type" data-v="' + t[0] + '">' + e(t[1]) + "</button>";
      }).join("") + '</div><input type="hidden" name="storageType" value="' + e(x.storageType) + '"><span class="sub" style="margin:4px 0 0;font-size:12.5px" id="q-type-hint">' + e(typeOf(x.storageType)[2]) + "</span></div>" +
      '<div class="grid2"><div class="field"><label for="f-qwh">Warehouse</label><select id="f-qwh" name="warehouse">' + whOptions(x.warehouse) + "</select></div>" + A.field("startDate", "Expected start", "date", x.startDate || "", "") + "</div>" +
      '<div class="grid2">' + A.field("months", "Expected period (months)", "number", x.months || "", 'inputmode="numeric" min="0" placeholder="e.g. 6"') +
      A.field("commodity", "Commodity (on the proposal)", "text", x.commodity || "", 'placeholder="' + e(COMMODITY[x.storageType] || "General") + '"') + "</div>" +
      A.field("flow", "How often goods go in and out", "text", x.flow || "", 'placeholder="e.g. in once a month, out twice a week" maxlength="120"') +
      '<div class="field"><label for="f-qneeds">Details / special requirements</label><textarea id="f-qneeds" name="needs" rows="3" placeholder="e.g. 200 pallets of canned food, in and out weekly, needs forklift loading, racking preferred">' + e(x.needs || "") + "</textarea></div>" +
      '<div class="field"><label>Packing list / documents (optional)</label><div id="q-files" class="stack" style="gap:8px;margin-bottom:8px">' + Q.files.map(function (f, i) { return fRow(f, 'data-i="' + i + '"', true); }).join("") + "</div>" +
      '<div class="row" style="flex-wrap:wrap;gap:8px"><label class="btn small">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-q-file hidden></label>' +
      '<label class="btn small">📎 Choose file<input type="file" accept="image/*,application/pdf,.pdf,.xlsx,.xls,.csv,.docx,.doc" multiple data-q-file hidden></label></div>' +
      '<span class="sub" style="margin:4px 0 0;font-size:12.5px">Photo, PDF, Excel or Word, up to 5 MB each.</span></div></div>' +
      '<div class="card stack"><div class="spread"><div class="eyebrow">Volume and storage rates (per month)</div><span class="sub" style="margin:0;font-size:12.5px">Total <b id="q-total">KD ' + money(monthly(x.lines)) + "</b> / month</span></div>" +
      '<div id="q-lines" class="stack">' + (x.lines || [{}]).map(function (l) { return lineRow(l, x.storageType); }).join("") + "</div>" +
      '<button type="button" class="btn small" data-qa="line-add" style="align-self:flex-start">+ Add line</button>' +
      '<p class="sub" style="margin:0;font-size:12.5px">Leave the rate empty if you don\'t know it yet; you can add it before sending the proposal.</p></div>' + chargeBox(x) +
      '<div class="card stack"><div class="eyebrow">Proposal</div><div class="grid2">' +
      A.field("ref", "Reference / job order no.", "text", x.jobNo || x.ref || "", 'placeholder="Given automatically, e.g. ' + e(refFor(79, "Gulf Foods")) + '" autocapitalize="characters"') +
      A.field("nextDate", "Next follow-up", "date", x.nextDate || "", "") + "</div>" +
      '<div class="field"><label for="f-qnotes">Extra notes on the proposal (one per line, optional)</label><textarea id="f-qnotes" name="notes" rows="2" placeholder="e.g. Rate includes racking. Forklift loading KD 5 per pallet.">' + e(x.notes || "") + "</textarea></div>" +
      '<p class="sub" style="margin:0;font-size:12.5px">The standard notes and required documents (Proposal settings) are added too.</p></div>' +
      '<div id="q-msg" class="banner bad" hidden></div><div class="sticky-actions"><a class="btn" href="' + (id ? "#/sales/i/" + e(id) : "#/sales") + '">Cancel</a><button class="btn primary" type="submit">Save</button></div></form>';
  }

  function readLines(f) {
    return Array.prototype.map.call(f.querySelectorAll(".q-line"), function (r) {
      var g = function (k) { return r.querySelector('[data-k="' + k + '"]').value; };
      var l = { desc: g("desc").trim(), qty: g("qty") === "" ? "" : Number(g("qty")), unit: g("unit"), rate: g("rate") === "" ? "" : Number(g("rate")) }, t = f.storageType.value;
      if (isFood(t)) { l.st = g("st"); if (tempTxt(g("temp"))) l.temp = tempTxt(g("temp")); }
      if (t !== "container" && Number(g("cnt"))) l.cnt = Number(g("cnt"));
      if (l.unit === "pallet") ["pl", "pw", "ph", "kg"].forEach(function (k) { if (Number(g(k))) l[k] = Number(g(k)); });
      return l;
    }).filter(function (l) { return l.desc || l.qty !== "" || l.rate !== "" || l.temp || l.cnt || l.pl || l.pw || l.ph || l.kg; });
  }
  function recalc() {
    var f = document.getElementById("q-form");
    if (!f) return;
    f.querySelectorAll(".q-line").forEach(function (r) {
      var it = r.querySelector(".q-items"), food = isFood(f.storageType.value);
      it.hidden = !food;
      if (food) it.innerHTML = itemChips(r.querySelector('[data-k="st"]').value, r.querySelector('[data-k="desc"]').value);
      var q = Number(r.querySelector('[data-k="qty"]').value) || 0, rt = Number(r.querySelector('[data-k="rate"]').value) || 0;
      r.querySelector('[data-out="amt"]').textContent = money(q * rt);
      var val = function (k) { return r.querySelector('[data-k="' + k + '"]').value; }, pal = val("unit") === "pallet", c = pal ? palCbm({ unit: "pallet", qty: val("qty"), pl: val("pl"), pw: val("pw"), ph: val("ph") }) : 0;
      r.querySelectorAll('[data-x="pal"]').forEach(function (b) { b.hidden = !pal; });
      r.querySelector('[data-out="pal"]').textContent = pal ? (c ? "These pallets are about " + c + " CBM. " : "") + "Different pallet sizes? Use + Add line for each size." : "";
    });
    document.getElementById("q-total").textContent = "KD " + money(monthly(readLines(f)));
  }
  function setType(t) {
    var f = document.getElementById("q-form");
    if (!f) return;
    f.storageType.value = t;
    f.querySelectorAll(".q-line").forEach(function (r) {
      var k = r.querySelector('[data-k="st"]');
      r.querySelector(".q-ex").hidden = t === "container";
      r.querySelectorAll('[data-x="food"]').forEach(function (b) { b.hidden = !isFood(t); });
      if (isFood(t) && !k.hasAttribute("data-hand")) k.value = t; // a kind chosen by hand on a line stays
    });
    f.querySelectorAll('[data-qa="type"]').forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-v") === t); });
    document.getElementById("q-type-hint").textContent = typeOf(t)[2];
    f.commodity.placeholder = COMMODITY[t] || "";
    if (t === "general" && typeFits("food", f.warehouse.value) && !typeFits(t, f.warehouse.value)) // 8.9.249 rare, but possible: general goods in Ardiya
      A.toast("General goods in " + whName(f.warehouse.value) + ". If not, choose another warehouse.");
    else if (!typeFits(t, f.warehouse.value)) f.warehouse.value = (whFor(t)[0] || {}).id || f.warehouse.value;
    // units allowed for this type (containers in the open yard; volume units elsewhere)
    var units = unitsFor(t);
    f.querySelectorAll('.q-line [data-k="unit"]').forEach(function (s) {
      var v = units.indexOf(s.value) >= 0 ? s.value : units[0];
      s.innerHTML = units.map(function (x) { return '<option value="' + x + '"' + (x === v ? " selected" : "") + ">" + e(unitLabel(x)) + "</option>"; }).join("");
    });
    recalc();
  }

  /** 8.9.246 warehouse chosen: Ardiya = food (dry, chilled, frozen), open yard = containers, the others = general goods */
  function setWh(f) {
    if (typeFits(f.storageType.value, f.warehouse.value)) return;
    var t = ["general", "food", "container"].filter(function (k) { return typeFits(k, f.warehouse.value); })[0];
    if (t) { setType(t); A.toast(t === "food" ? "Ardiya: choose dry, chilled or frozen" : "Storage type: " + typeOf(t)[1]); }
  }

  function saveForm(f) {
    var id = f.getAttribute("data-id"), old = id ? find(id) : null, u = user(), msg = document.getElementById("q-msg");
    var v = {
      company: f.company.value.trim(), contact: f.contact.value.trim(), phone: f.phone.value.trim(), email: f.email.value.trim(), area: f.area.value.trim(),
      source: f.source.value, date: f.date.value, crNo: f.crNo.value.trim(), storageType: f.storageType.value, warehouse: f.warehouse.value,
      startDate: f.startDate.value, months: f.months.value === "" ? "" : Number(f.months.value), commodity: f.commodity.value.trim(),
      needs: f.needs.value.trim(), flow: f.flow.value.trim(), lines: readLines(f), nextDate: f.nextDate.value, notes: f.notes.value.trim(), ref: f.ref.value.trim().toUpperCase(), updatedAt: now()
    };
    v.monthly = monthly(v.lines);
    v.charges = readCharges(f);
    if (v.charges.some(function (c) { return !c.desc || !(c.rate > 0); })) { msg.hidden = false; msg.textContent = "Other charges: write the service and its rate in KD, or remove the line."; msg.scrollIntoView({ block: "center" }); return; }
    var bad = [];
    if (!v.company) bad.push("the company / customer name");
    if (!v.phone && !v.email) bad.push("a phone number or email");
    if (!v.date) bad.push("the inquiry date");
    if (bad.length) { msg.hidden = false; msg.textContent = "Please add " + bad.join(", ") + "."; msg.scrollIntoView({ block: "center" }); return; }
    if (v.ref && refTaken(v.ref, id)) { msg.hidden = false; msg.textContent = "Reference " + v.ref + " is already used by another inquiry."; msg.scrollIntoView({ block: "center" }); return; }
    if (v.lines.some(function (l) { return ["pl", "pw", "ph"].some(function (k) { return l[k] && (l[k] < 10 || l[k] > 400); }); })) { say("Pallet length, width and height are in cm (for example 120 × 100 × 180). Please check them."); return; }
    // phones often have no minus key: a frozen line above 0 °C is asked once
    var warm = v.lines.filter(function (l) { return l.st === "frozen" && l.temp && !/-\s*\d/.test(l.temp) && /[1-9]/.test(l.temp) && !/minus/i.test(l.temp); })[0];
    if (warm && f.getAttribute("data-warm") !== warm.temp) { f.setAttribute("data-warm", warm.temp); say("Frozen goods at " + warm.temp + "? Frozen is below zero, for example -18. Correct it, or tap Save again to keep it."); return; }
    if (Q.reading) { say("The file is still being read. Please tap Save again in a moment."); return; }
    var files = Q.files;
    if (files.some(function (y) { return !y.ids && !y.cf; }) && navigator.onLine === false) { say("No internet: the packing list can't be uploaded now. Try again when online."); return; }
    var btn = f.querySelector("button[type=submit]");
    btn.disabled = true;
    uploadFiles(files, (old && old.ownerUid) || u.uid, function (t) { btn.textContent = t; }).then(function (fl) {
      btn.textContent = "Save";
      if (fl.length || (old && (old.files || []).length)) v.files = fl;
      store(id, old, v, u, btn, msg);
    }).catch(function (er) { btn.disabled = false; btn.textContent = "Save"; say("The packing list was not uploaded, nothing saved yet: " + (A.S.friendly(er).message || er.message)); });
    function say(t) { msg.hidden = false; msg.textContent = t; msg.scrollIntoView({ block: "center" }); }
  }
  function store(id, old, v, u, btn, msg) {
    var p;
    if (old) {
      if (!v.ref) v.ref = old.ref || "";
      if (old.jobNo) v.jobNo = v.ref; // the job order number is the reference
      v.history = (old.history || []).concat([{ what: "Changed" + (v.ref !== (old.jobNo || old.ref) ? " (reference " + v.ref + ")" : ""), by: u.name, at: now() }]);
      p = db().collection("inquiries").doc(id).update(A.S.clean(v)).then(function () {
        if (v.files) dropFiles((old.files || []).filter(function (o) { return o.ids && !v.files.some(function (n) { return n.ids && n.ids[0] === o.ids[0]; }); }));
        return syncJob(old, v);
      }).then(function () { return id; });
    } else {
      var r = db().collection("inquiries").doc(), year = v.date.slice(0, 4);
      Object.assign(v, { status: "new", ownerUid: u.uid, ownerName: u.name, createdAt: now(), followups: [], history: [{ what: "Inquiry added", by: u.name, at: now() }] });
      // inquiry number and (unless typed) the proposal reference, in one go
      var iref = db().collection("salescounters").doc("inq-" + year), rref = db().collection("salescounters").doc("ref");
      p = db().runTransaction(function (tx) {
        return Promise.all([tx.get(iref), tx.get(rref)]).then(function (g) {
          var ni = (g[0].exists ? g[0].data().n : 0) + 1;
          tx.set(iref, { n: ni });
          v.no = "INQ-" + year + "-" + ("000" + ni).slice(-4);
          if (!v.ref) { var nr = (g[1].exists ? g[1].data().n : 0) + 1; tx.set(rref, { n: nr }); v.ref = refFor(nr, v.company); }
          tx.set(r, A.S.clean(v));
        });
      }).catch(function (er) { throw er && er.code === "unavailable" ? new Error("No connection: try again when online.") : er; }).then(function () {
        if (A.ping && ["manager", "admin"].indexOf(u.role) < 0) A.ping(["_managers"], { title: "New inquiry: " + v.company, body: typeTxt(v) + (v.monthly ? " · KD " + money(v.monthly) + "/month" : ""), href: "#/sales/i/" + r.id });
        return r.id;
      });
    }
    p.then(function (rid) { A.toast(old ? "Saved" : "Inquiry saved"); location.hash = "#/sales/i/" + rid; })
      .catch(function (x) { btn.disabled = false; msg.hidden = false; msg.textContent = A.S.friendly(x).message || x.message; });
  }

  // ------------------------------------------------------------------ one inquiry / job

  /** Goods IN / OUT notes made for this job (loaded when the page opens). */
  function movesPart(x) {
    var ms = Q.moves[x.id];
    var h = '<div class="section-title"><h2>Goods IN / OUT</h2><span class="sub" style="margin:0">notes with job ' + e(x.jobNo) + "</span></div>";
    if (!ms) return h + '<div class="card empty"><b>Loading…</b></div>';
    if (!ms.length) return h + '<div class="card empty"><b>No IN / OUT notes for this job yet</b>When the warehouse makes a Goods IN or OUT note, they pick this job order.</div>';
    var t = function (type, k) { return A.sum(ms.filter(function (m) { return m.type === type; }), function (m) { return (m.totals || {})[k] || 0; }); };
    var r3 = function (n) { return Math.round(n * 1000) / 1000; };
    h += '<div class="kpis">' + A.kpi("IN", t("in", "qty"), "pcs", r3(t("in", "cbm")) + " CBM · " + ms.filter(function (m) { return m.type === "in"; }).length + " notes").replace('class="kpi', 'class="kpi kpi-in') +
      A.kpi("OUT", t("out", "qty"), "pcs", r3(t("out", "cbm")) + " CBM · " + ms.filter(function (m) { return m.type === "out"; }).length + " notes").replace('class="kpi', 'class="kpi kpi-out') +
      A.kpi("IN − OUT", t("in", "qty") - t("out", "qty"), "pcs", r3(t("in", "cbm") - t("out", "cbm")) + " CBM") + "</div>";
    return h + '<div class="card flush list">' + ms.slice().sort(function (a, b) { return (b.date + (b.time || "")).localeCompare(a.date + (a.time || "")); }).map(function (m) {
      var tt = m.totals || {};
      return '<a class="item mv-' + (m.type === "in" ? "in" : "out") + '" href="#/wh/m/' + e(m.id) + '"><div class="main"><b>' + e(m.no) + " · " + e(A.fmtDate(m.date)) + "</b><span>" + e(m.warehouseName || "") + " · " + (tt.qty || 0) + " pcs · " + (tt.cbm || 0) + " CBM" +
        (m.hasDamage ? " · ⚠ damage" : "") + '</span></div><div class="side"><span class="status mv-chip ' + (m.type === "in" ? "in" : "out") + '">' + (m.type === "in" ? "▼ IN" : "▲ OUT") + "</span></div></a>";
    }).join("") + "</div>";
  }
  function loadMoves(id) {
    if (Q.moves[id] && Q.moves[id].at > now() - 4000) return;
    db().collection("whmoves").where("jobId", "==", id).get().then(function (s) {
      var l = s.docs.map(function (d) { var m = d.data(); m.id = d.id; return m; });
      l.at = now();
      Q.moves[id] = l;
      if (location.hash === "#/sales/i/" + id) A.route();
    }).catch(function () { Q.moves[id] = []; Q.moves[id].at = now(); });
  }

  function viewOne(id) {
    var x = find(id);
    if (!x) return back("#/sales", "Inquiries") + '<div class="card empty"><b>' + (Q.loaded ? "Inquiry not found" : "Loading…") + "</b></div>";
    var lines = x.lines || [];
    var h = back("#/sales", "Inquiries") + '<div class="spread"><h1>' + e(x.company) + "</h1>" + badge(x) + "</div>" +
      '<p class="sub">' + e(ref(x)) + " · " + e(x.no) + " · " + e(A.fmtDate(x.date)) + " · " + e(x.source || "") + " · handled by " + e(x.ownerName || "") + "</p>";
    if (x.status === "won") {
      h += '<div class="card stack job-card"><div class="spread"><div><div class="eyebrow">Job order</div><b style="font-size:20px">' + e(x.jobNo) + '</b> <button class="link" data-qa="jobno" data-id="' + e(x.id) + '">Change</button></div>' +
        '<span class="status ' + (x.jobStatus === "cancelled" ? "muted" : x.jobStatus === "completed" ? "info" : "good") + '">' + e(jobLabel(x.jobStatus)) + "</span></div>" +
        '<div class="kv">' + kv("Confirmed", A.fmtDate(x.jobDate)) + kv("By", x.jobBy) + kv("Start", A.fmtDate(x.startDate)) + kv("Warehouse", whName(x.warehouse)) + "</div>" +
        '<div class="spread" style="font-size:14px"><span>Warehouse customer: <b>' + e(custName(x.customerId) || "not linked") + '</b></span><button class="link" data-qa="jcust" data-id="' + e(x.id) + '">' + (x.customerId ? "Change" : "Link") + "</button></div>" +
        '<div class="job-steps">' + JOB.filter(function (j) { return j[0] !== "cancelled"; }).map(function (j, i) {
          var pos = JOB.map(function (k) { return k[0]; }).indexOf(x.jobStatus);
          return '<button class="job-step' + (i <= pos && x.jobStatus !== "cancelled" ? " done" : "") + (j[0] === x.jobStatus ? " cur" : "") + '" data-qa="job" data-v="' + j[0] + '" data-id="' + e(x.id) + '">' + e(j[1]) + "</button>";
        }).join("") + "</div>" +
        (x.jobStatus !== "cancelled" && x.jobStatus !== "completed" ? '<button class="link" data-qa="job" data-v="cancelled" data-id="' + e(x.id) + '" style="align-self:flex-start;color:var(--bad)">Cancel job</button>' : "") + "</div>";
    }
    if (x.portal) h += portalCard(x) + docsCard(x);
    if (x.status === "won") h += movesPart(x) + invoicesPart(x);
    if (x.status === "lost") h += '<div class="banner bad">Lost' + (x.lostReason ? ": " + e(x.lostReason) : "") + "</div>";
    if (due(x)) h += '<div class="banner warn">Follow-up due ' + (x.nextDate < A.today() ? "since " + e(A.fmtDate(x.nextDate)) : "today") + "</div>";
    h += '<div class="card"><div class="kv">' + kv("Contact", x.contact) + kv("Phone", x.phone) + kv("Email", x.email) + kv("Area", x.area) + (x.crNo ? kv("CR No.", x.crNo) : "") + "</div>" +
      (x.phone ? '<div class="row" style="margin-top:12px"><a class="btn small" href="tel:' + e(x.phone.replace(/[^\d+]/g, "")) + '">Call</a><a class="btn small" target="_blank" rel="noopener" href="' + e(waLink(x)) + '">' + A.ICON.whatsapp + "WhatsApp chat</a></div>" : "") + "</div>";
    h += '<div class="section-title"><h2>Requirement</h2></div><div class="card"><div class="kv">' + kv("Storage", typeTxt(x)) + kv("Warehouse", whName(x.warehouse)) + kv("Expected start", x.startDate ? A.fmtDate(x.startDate) : "") + (x.arrive ? kv("Container arrives", A.fmtDate(x.arrive)) : "") +
      kv("Period", x.months ? x.months + " months" : "") + (x.flow ? kv("In and out", x.flow) : "") + "</div>" + (x.needs ? '<p style="margin:12px 0 0;white-space:pre-wrap">' + e(x.needs) + "</p>" : "") + "</div>";
    if (isOpen(x)) h += askCard(x);
    h += '<div class="section-title"><h2>Packing list</h2></div><div class="card stack" style="gap:8px">' + (x.files || []).map(function (f, i) { return fRow(f, 'data-id="' + e(x.id) + '" data-i="' + i + '"'); }).join("") +
      ((x.files || []).length ? "" : '<a class="link" href="#/sales/edit/' + e(x.id) + '">📎 Add the packing list (Edit)</a>') + "</div>";
    h += '<div class="section-title"><h2>Proposal ' + e(ref(x)) + '</h2><span class="sub" style="margin:0">' + e(x.commodity || commodityOf(x)) + "</span></div>" +
      '<div class="card flush table-wrap"><table><thead><tr><th>Goods</th><th class="r">Qty</th><th>Unit</th><th class="r">Rate KD</th><th class="r">KD / month</th></tr></thead><tbody>' +
      (lines.length ? lines.map(function (l) {
        var inf = lineInfo(l, x);
        return "<tr><td>" + e(l.desc || "") + (inf ? '<br><span class="sub" style="margin:0;font-size:12.5px">' + e(inf) + "</span>" : "") + '</td><td class="r">' + e(l.qty === "" ? "" : l.qty) + "</td><td>" + e(unitLabel(l.unit)) + '</td><td class="r">' + (l.rate === "" ? '<span class="warnline">add</span>' : money(l.rate)) +
          '</td><td class="r">' + money((Number(l.qty) || 0) * (Number(l.rate) || 0)) + "</td></tr>";
      }).join("") : '<tr><td colspan="5" class="sub">No lines yet</td></tr>') +
      '<tr class="total"><td colspan="4"><b>Total per month</b></td><td class="r"><b>KD ' + money(x.monthly) + "</b></td></tr></tbody></table></div>" +
      ((x.charges || []).length ? '<div class="card" style="margin-top:8px"><b>Other charges</b> <span class="sub" style="margin:0">only when used</span><div class="kv" style="margin-top:8px">' + x.charges.map(function (c) { return kv(c.desc, "KD " + money(c.rate) + " " + perTxt(c.per)); }).join("") + "</div></div>" : "") +
      (x.notes ? '<div class="card" style="margin-top:8px;font-size:13.5px;white-space:pre-wrap">' + e(x.notes) + "</div>" : "");
    var noRate = lines.some(function (l) { return l.rate === "" || l.rate === undefined; }) || !lines.length;
    h += '<div class="btn-row" style="margin-top:12px">' + (A.canShare() ? '<button class="btn primary" data-qa="share" data-id="' + e(x.id) + '">' + A.ICON.whatsapp + "Send proposal</button>" : "") +
      '<button class="btn' + (A.canShare() ? "" : " primary") + '" data-qa="pdf" data-id="' + e(x.id) + '">' + A.ICON.pdf + "Proposal PDF</button>" +
      '<a class="btn" href="#/sales/edit/' + e(x.id) + '">Edit</a></div>' +
      (noRate ? '<p class="sub" style="margin-top:8px;font-size:12.5px">Some rates are missing: edit the inquiry to add them before sending.</p>' : "") +
      (x.sentAt ? '<p class="sub" style="margin-top:8px;font-size:12.5px">Proposal ' + e(ref(x)) + " last sent " + e(new Date(x.sentAt).toLocaleString()) + "</p>" : "");
    if (isOpen(x)) {
      h += '<div class="section-title"><h2>Next step</h2></div><div class="btn-row"><button class="btn primary" data-qa="fu" data-id="' + e(x.id) + '">+ Add follow-up</button>' +
        '<button class="btn good" data-qa="won" data-id="' + e(x.id) + '">✓ Customer confirmed – create job</button>' +
        '<button class="btn bad" data-qa="lost" data-id="' + e(x.id) + '">Lost</button></div>';
    } else if (x.status === "lost") {
      h += '<div class="btn-row" style="margin-top:12px"><button class="btn" data-qa="reopen" data-id="' + e(x.id) + '">Open again</button></div>';
    }
    var fus = (x.followups || []).slice().sort(function (a, b) { return b.at - a.at; });
    h += '<div class="section-title"><h2>Follow-ups</h2><span class="sub" style="margin:0">' + (x.nextDate && isOpen(x) ? "next " + e(A.fmtDate(x.nextDate)) : "") + "</span></div>" +
      (fus.length ? '<div class="card stack" style="font-size:14px">' + fus.map(function (f) {
        return "<div><b>" + e(f.how) + "</b> · " + e(f.by) + " · " + e(new Date(f.at).toLocaleString()) + (f.note ? '<br><span style="white-space:pre-wrap">' + e(f.note) + "</span>" : "") + "</div>";
      }).join("") + "</div>" : '<div class="card empty"><b>No follow-ups yet</b></div>');
    if ((x.history || []).length) h += '<div class="section-title"><h2>History</h2></div><div class="card stack" style="font-size:13.5px">' + x.history.slice().reverse().map(function (y) {
      return "<div><b>" + e(y.what) + "</b> · " + e(y.by) + " · " + e(new Date(y.at).toLocaleString()) + (y.note ? '<br><span class="sub" style="margin:0">' + e(y.note) + "</span>" : "") + "</div>";
    }).join("") + "</div>";
    if (A.isAdmin()) h += '<button class="btn bad block" style="margin-top:14px" data-qa="del" data-id="' + e(x.id) + '">Delete inquiry</button>';
    return h;
  }

  // ---- 8.9.246 what we still need from the customer, and a ready message asking for it
  /** [key, short name, missing, per kind of goods?, English, Arabic] */
  function asks(x) {
    var ls = x.lines || [], box = x.storageType === "container", food = isFood(x.storageType), pal = ls.filter(function (l) { return l.unit === "pallet"; });
    var goods = ls.filter(function (l) { return l.desc && !/^storage charges$/i.test(l.desc); });
    var noQty = !ls.length || ls.some(function (l) { return !Number(l.qty); });
    var miss = function (k) { return pal.some(function (l) { return !l[k]; }); };
    if (box) return [
      ["goods", "Goods", !goods.length, 1, "What is inside the containers", "محتويات الحاويات"],
      ["qty", "Containers", noQty, 1, "How many containers, and the size (20 ft / 40 ft / 40 ft HC)", "عدد الحاويات وحجمها (20 قدم / 40 قدم / 40 قدم HC)"],
      ["kg", "Weight", true, 1, "Weight of each container (kg)", "وزن كل حاوية (كجم)"]
    ].concat(more());
    return [
      ["goods", "Items", !goods.length, 1, "Items (names)", "الأصناف (الأسماء)"],
      ["qty", "How many pallets", noQty, 1, "How many pallets (or cartons, if not on pallets)", "عدد الطبليات (أو الكراتين إذا كانت بدون طبليات)"],
      ["dim", "Pallet sizes", pal.length ? miss("pl") || miss("pw") || miss("ph") : noQty, 1, "Size of each pallet: length × width × height in cm (if the sizes are different, please list each one)", "مقاس كل طبلية: الطول × العرض × الارتفاع بالسنتيمتر (إذا كانت المقاسات مختلفة يرجى ذكر كل مقاس)"],
      ["cnt", "Cartons / pieces", ls.length ? ls.some(function (l) { return !l.cnt; }) : true, 1, "Quantity of each item (cartons / pieces)", "كمية كل صنف (كراتين / قطع)"],
      ["kg", "Pallet weight", pal.length ? miss("kg") : noQty, 1, "Weight of each pallet (kg)", "وزن كل طبلية (كجم)"]
    ].concat(food ? [["temp", "Temperature", kindsOf(x).some(function (k) { return k !== "food"; }) && ls.some(function (l) { return kindOf(l, x) !== "food" && !l.temp; }), 2, "Temperature needed (°C)", "درجة الحرارة المطلوبة (°م)"],
      ["exp", "Expiry dates", !(x.files || []).length, 1, "Expiry dates", "تواريخ انتهاء الصلاحية"]] : []).concat(more());
    function more() {
      return [
        ["start", "Start date", !x.startDate, 0, "When will the goods come (date)", "تاريخ وصول البضاعة"],
        ["months", "Storage time", !x.months, 0, "How long do you need the storage (months)", "مدة التخزين المطلوبة (بالأشهر)"],
        ["flow", "In and out", !x.flow, 0, "How often will goods go in and out", "عدد مرات إدخال وإخراج البضاعة"],
        ["stack", "Can be stacked", false, 0, "Can the goods be put on top of each other (yes / no)", "هل يمكن وضع البضاعة فوق بعضها (نعم / لا)"],
        ["haz", "Dangerous / fragile", false, 0, "Any dangerous, fragile or very heavy goods", "هل توجد بضاعة خطرة أو قابلة للكسر أو ثقيلة جداً"],
        ["truck", "Transport / offloading", false, 0, "Do you need transport or offloading from us", "هل تحتاجون إلى نقل أو تنزيل من طرفنا"],
        ["files", "Packing list", !(x.files || []).length, 0, "Packing list (Excel, PDF or photo)", "قائمة التعبئة (إكسل أو PDF أو صورة)"]
      ];
    }
  }
  function askCard(x) {
    var m = asks(x).filter(function (a) { return a[2]; });
    return '<div class="card stack" style="margin-top:10px;gap:10px">' + (m.length ? "<div><b>Still needed from the customer</b><br><span class=\"sub\" style=\"margin:0\">" + e(m.map(function (a) { return a[1]; }).join(" · ")) + "</span></div>" : "<b>✓ The main details are here</b>") +
      (x.askedAt ? '<span class="sub" style="margin:0;font-size:12.5px">Asked ' + e(new Date(x.askedAt).toLocaleString()) + " by " + e(x.askedBy || "") + "</span>" : "") +
      '<button class="btn' + (m.length ? " primary" : "") + '" data-qa="ask" data-id="' + e(x.id) + '">' + A.ICON.whatsapp + "Ask the customer for details</button></div>";
  }
  var KTXT = { food: ["Dry food", "أغذية جافة", "for example rice, cooking oil, sauces, canned food", "مثل الأرز، زيت الطعام، الصلصات، المعلبات"],
    chilled: ["Chilled goods", "بضاعة مبردة", "for example milk, cheese, eggs, fruits, vegetables", "مثل الحليب، الجبن، البيض، الفواكه، الخضروات"],
    frozen: ["Frozen goods", "بضاعة مجمدة", "for example meat, chicken, fish, ice cream", "مثل اللحوم، الدجاج، الأسماك، الآيس كريم"] };
  function askText(x, on, kinds, ar) {
    var i = ar ? 5 : 4, L = asks(x).filter(function (a) { return on[a[0]]; }), per = L.filter(function (a) { return a[3]; }), all = L.filter(function (a) { return !a[3] && a[0] !== "files"; });
    var dot = function (a) { return "• " + a[i] + ":"; }, out = [(ar ? "مرحباً " : "Hi ") + (x.contact || x.company || "") + (ar ? "،" : ","), "",
      ar ? "شكراً لاستفساركم. للتأكد من المساحة وإرسال السعر، يرجى تزويدنا بالتفاصيل التالية:" : "Thank you for your inquiry. To check the space and give you our price, please send us these details:"];
    (kinds.length ? kinds : [""]).forEach(function (k) {
      var l = per.filter(function (a) { return !(a[3] === 2 && k === "food"); });
      if (l.length) out.push("", "*" + (k ? KTXT[k][ar ? 1 : 0] : ar ? "البضاعة" : x.storageType === "container" ? "Containers" : "Goods") + "*", l.map(function (a) { return k && a[0] === "goods" ? "• " + (ar ? "ما هي الأصناف" : "What are the items") + " (" + KTXT[k][ar ? 3 : 2] + "):" : dot(a); }).join("\n"));
    });
    if (all.length) out.push("", "*" + (ar ? "التخزين" : "Storage") + "*", all.map(dot).join("\n"));
    if (on.files) out.push("", ar ? "*قائمة التعبئة*\nيرجى أيضاً إرسال قائمة التعبئة (إكسل أو PDF أو صورة واضحة)." : "*Packing list*\nPlease also send us your packing list (Excel, PDF or a clear photo).");
    return out.concat("", ar ? "شكراً لكم" : "Thank you,", A.C.companyName || "").join("\n").trim();
  }
  function askSheet(x) {
    var L = asks(x), on = {}, kinds = {}, lang = "en";
    L.forEach(function (a) { on[a[0]] = a[2]; });
    kindsOf(x).forEach(function (k) { kinds[k] = true; });
    var chip = function (g, k, t, v) { return '<button type="button" class="chip' + (v ? " on" : "") + '" data-g="' + g + '" data-v="' + k + '">' + e(t) + "</button>"; };
    A.sheet('<h2 style="margin:0 0 4px">Ask the customer for details</h2><p class="sub">' + e(x.company) + ". What is missing is already chosen; tap to add or remove.</p>" +
      (isFood(x.storageType) ? '<div class="field"><label>Kind of goods</label><div class="chips" style="flex-wrap:wrap;overflow:visible;margin-bottom:12px">' + Object.keys(KIND).map(function (k) { return chip("kind", k, KIND[k], kinds[k]); }).join("") + "</div></div>" : "") +
      '<div class="field"><label>Ask for</label><div class="chips" style="flex-wrap:wrap;overflow:visible;margin-bottom:12px">' + L.map(function (a) { return chip("ask", a[0], a[1], on[a[0]]); }).join("") + "</div></div>" +
      '<div class="field"><label>Language</label><div class="chips" style="flex-wrap:wrap;overflow:visible;margin-bottom:12px">' + chip("lang", "en", "English", true) + chip("lang", "ar", "العربية") + "</div></div>" +
      '<div class="field"><label for="f-askt">Message (you can change it)</label><textarea id="f-askt" rows="12" dir="auto" data-notr></textarea></div>' +
      '<div class="btn-row"><button class="btn" id="ask-copy">Copy</button>' + (x.email ? '<a class="btn" id="ask-mail">Email</a>' : "") +
      (x.phone ? '<a class="btn primary" id="ask-wa" target="_blank" rel="noopener">' + A.ICON.whatsapp + "WhatsApp</a>" : "") + "</div>" +
      '<div class="field" style="margin-top:14px"><label>Or a form to print, tick and send back</label><div class="btn-row" style="margin-top:0"><button class="btn" data-form="0">⬇ Form PDF</button><button class="btn" data-form="1">↗ Share form</button></div>' +
      '<p class="sub" style="font-size:12.5px;margin:6px 0 0">What we know already is filled in. When it comes back: Edit → Packing list / documents → add the photo.</p></div>', function (box, close) {
      var ta = box.querySelector("#f-askt"), wa = box.querySelector("#ask-wa"), ml = box.querySelector("#ask-mail");
      var links = function () {
        if (wa) wa.href = "https://wa.me/" + waNo(x) + "?text=" + encodeURIComponent(ta.value);
        if (ml) ml.href = "mailto:" + x.email + "?subject=" + encodeURIComponent("Storage inquiry " + (x.no || "")) + "&body=" + encodeURIComponent(ta.value.replace(/\*/g, ""));
      };
      var fill = function () { ta.value = askText(x, on, Object.keys(KIND).filter(function (k) { return kinds[k]; }), lang === "ar"); links(); };
      var done = function (what) { upd(x, { askedAt: now(), askedBy: user().name || "" }, what || "Details asked from the customer").catch(function (er) { A.toast(A.S.friendly(er).message); }); };
      box.querySelectorAll("[data-form]").forEach(function (b) { b.addEventListener("click", function () {
        if (sendForm(x, Object.keys(KIND).filter(function (k) { return kinds[k]; }), b.getAttribute("data-form") === "1")) done("Form for the customer made (print, tick, send back)");
      }); });
      box.addEventListener("click", function (ev) {
        var c = ev.target.closest(".chip[data-g]");
        if (!c) return;
        var g = c.getAttribute("data-g"), v = c.getAttribute("data-v");
        if (g === "lang") { lang = v; box.querySelectorAll('[data-g="lang"]').forEach(function (b) { b.classList.toggle("on", b === c); }); }
        else { var o = g === "kind" ? kinds : on; o[v] = !o[v]; c.classList.toggle("on", o[v]); }
        fill();
      });
      ta.addEventListener("input", links);
      if (wa) wa.addEventListener("click", function () { done(); setTimeout(close, 300); });
      if (ml) ml.addEventListener("click", function () { done(); setTimeout(close, 300); });
      box.querySelector("#ask-copy").addEventListener("click", function () {
        var ok = function () { A.toast("Copied"); done(); close(); }, old = function () { ta.select(); if (document.execCommand("copy")) ok(); else A.toast("Hold the text to copy it"); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(ok, old); else old();
      });
      fill();
    });
  }

  /** 8.9.248 PDF the customer prints, ticks and sends back; x null = empty form, kinds = food kinds to show */
  function inqForm(x, kinds) {
    var t = x ? x.storageType : "", food = isFood(t), box = t === "container", ls = x ? x.lines || [] : [], types = { all: !x, general: t === "general" };
    var ks = !x ? ["food", "chilled", "frozen", "general"] : food ? (kinds.length ? kinds : kindsOf(x)) : box ? [] : ["general"];
    if (food) ks.forEach(function (k) { types[k] = true; });
    var said = function (k) { var o = []; ls.forEach(function (l) { if (k === "general" || kindOf(l, x) === k) o = o.concat(descList(l.desc).map(function (d) { return d.toLowerCase(); })); }); return o; };
    return A.P.buildInqForm({
      no: x ? x.no : "", company: x ? x.company : "", contact: x ? x.contact : "", phone: x ? x.phone : "", email: x ? x.email : "", area: x ? x.area : "", cr: x ? x.crNo : "",
      start: x && x.startDate ? A.fmtDate(x.startDate) : "", box: box, food: !x || food, types: types,
      kinds: ks.map(function (k) { var L = k === "general" ? GENERAL : ITEMS[k], on = said(k); return [k, k === "general" ? "GENERAL GOODS" : KTXT[k][0].toUpperCase(), L, L.filter(function (i) { return on.indexOf(i.toLowerCase()) >= 0; })]; }),
      lines: ls.map(function (l) { var n = function (v) { return v ? String(v) : ""; };
        return { desc: descList(l.desc).join(", "), kind: food ? KIND[kindOf(l, x)] : "", qty: n(l.qty), size: box && /^c\d/.test(l.unit) ? unitLabel(l.unit) : "", pallets: l.unit === "pallet" ? n(l.qty) : "", pl: n(l.pl), pw: n(l.pw), ph: n(l.ph), kg: n(l.kg), cnt: n(l.cnt), temp: String(l.temp || "").replace(/\s*°C/, "") }; })
        .filter(function (l) { return l.desc || l.pallets || l.cnt || (box && l.qty); })
    }, A.C);
  }
  function sendForm(x, kinds, share) {
    var blob, name = "Storage inquiry form" + (x ? " " + (x.no || "") + " " + String(x.company || "").replace(/[\\/:*?"<>|.]+/g, " ").trim() : "") + ".pdf";
    try { blob = inqForm(x, kinds).output("blob"); } catch (er) { A.toast("Couldn't make the PDF: " + er.message); return false; }
    if (share) A.shareFile(blob, name, "Storage inquiry form"); else A.saveFile(blob, name);
    return true;
  }
  function blankSheet() {
    A.sheet('<h2 style="margin:0 0 4px">Form for the customer</h2><p class="sub">Empty form, 2 pages. The customer prints it, ticks the items, writes the pallets and sends it back with the packing list.</p>' +
      '<div class="btn-row"><button class="btn" data-bf="0">⬇ Download PDF</button><button class="btn primary" data-bf="1">↗ Share PDF</button></div>', function (box, close) {
      box.querySelectorAll("[data-bf]").forEach(function (b) { b.addEventListener("click", function () { if (sendForm(null, [], b.getAttribute("data-bf") === "1")) close(); }); });
    });
  }

  // ---- 8.9.251 offloading, handling …: rates on the quotation, charged only when used, never in the monthly total
  var PER = [["container", "per container"], ["pallet", "per pallet"], ["cbm", "per CBM"], ["sqm", "per SQM"], ["carton", "per carton"], ["trip", "per trip"], ["hour", "per hour"], ["once", "one time"]];
  var SVC = ["Offloading", "Loading", "Handling in", "Handling out", "Transport", "Palletising / wrapping", "Labelling"];
  function perTxt(k) { return (PER.filter(function (p) { return p[0] === k; })[0] || ["", ""])[1]; }
  function chargeRow(c, type) {
    c = c || {};
    return '<div class="q-ch"><input data-c="desc" maxlength="120" list="q-svc" placeholder="Service" aria-label="Service" value="' + e(c.desc || "") + '"><input data-c="rate" type="number" inputmode="decimal" min="0" step="0.001" placeholder="KD" aria-label="Rate KD" value="' + e(c.rate === undefined ? "" : c.rate) + '"><select data-c="per" data-nosearch aria-label="Charged per">' +
      PER.map(function (p) { return '<option value="' + p[0] + '"' + ((c.per || (type === "container" ? "container" : "pallet")) === p[0] ? " selected" : "") + ">" + p[1] + "</option>"; }).join("") + '</select><button type="button" class="wh-x" data-qa="ch-del" aria-label="Remove">×</button></div>';
  }
  function chargeBox(x) {
    return '<div class="card stack"><div class="eyebrow">Other charges (offloading, handling …)</div><datalist id="q-svc">' + SVC.map(function (s) { return '<option value="' + e(s) + '">'; }).join("") + '</datalist><div id="q-chs" class="stack" style="gap:8px">' + (x.charges || []).map(function (c) { return chargeRow(c, x.storageType); }).join("") + "</div>" +
      '<div class="chips" style="flex-wrap:wrap;overflow:visible">' + SVC.map(function (s) { return '<button type="button" class="chip" data-qa="ch-add" data-v="' + e(s) + '">+ ' + e(s) + "</button>"; }).join("") + '<button type="button" class="chip" data-qa="ch-add" data-v="">+ Other</button></div>' +
      '<p class="sub" style="margin:0;font-size:12.5px">Shown on the quotation as a price list. Charged only when used, not in the monthly total.</p></div>';
  }
  function readCharges(f) {
    return Array.prototype.map.call(f.querySelectorAll(".q-ch"), function (r) { var g = function (k) { return r.querySelector('[data-c="' + k + '"]').value.trim(); }; return { desc: g("desc"), per: g("per"), rate: g("rate") === "" ? "" : Number(g("rate")) }; }).filter(function (c) { return c.desc || c.rate !== ""; });
  }

  // ---- 8.9.251 what the customer attached, the accepted quotation, and the paper contract
  /** company documents for the contract in Kuwait: our own proposal list + the food importer's registration */
  var DOCS = [["lic", "Commercial licence"], ["moa", "Company contract (memorandum of association)"], ["cid", "Company Civil ID (PACI)"], ["sign", "Authorized signature form (Chamber of Commerce)"], ["cert", "Recent Chamber of Commerce certificate"], ["ids", "Civil ID of the person who signs"],
    ["letter", "Letter: who may receive and ship goods"], ["food", "Food import registration (PAFN), if you import food"], ["other", "Other document"]];
  function docName(k) { return (DOCS.filter(function (d) { return d[0] === k; })[0] || ["", k])[1]; }
  /** the quotation that was accepted + one page with who agreed, signature and stamp. get(fid) → {name, data} */
  function signedPdf(get, i) {
    var s = i.sign || {};
    return Promise.all([get(i.quote.fid), s.sig ? get(s.sig) : null, s.stamp ? get(s.stamp) : null, EZLeave.files.lib()]).then(function (r) {
      var PL = r[3], pg = A.P.buildAccept({ sig: r[1] && r[1].data, stamp: r[2] && r[2].data, rows: [["Company", i.company], ["Quotation", i.quote.ref], ["Request", i.no], ["Quotation sent", new Date(i.quote.at).toLocaleString("en-GB")], ["Warehouse", i.whName], ["Total per month", "KD " + money(i.quote.monthly)],
        ["Other charges", (i.quote.charges || []).map(function (c) { return c.desc + " KD " + money(c.rate) + " " + perTxt(c.per); }).join("\n")], ["Accepted by", s.name || i.by], ["Accepted on", new Date(i.at).toLocaleString("en-GB")]] }, A.C);
      return Promise.all([PL.PDFDocument.load(r[0].data.split(",")[1]), PL.PDFDocument.load(pg.output("arraybuffer"))]).then(function (d) { return d[0].copyPages(d[1], d[1].getPageIndices()).then(function (p) { p.forEach(function (q) { d[0].addPage(q); }); return d[0].saveAsBase64({ dataUri: true }); }); });
    });
  }
  function docsCard(x) {
    var p = x.portal, l = p.docs || [], food = isFood(x.storageType);
    if (!l.length && p.st !== "accepted") return "";
    return '<div class="section-title"><h2>Company documents</h2><span class="sub" style="margin:0">for the contract</span></div><div class="card stack" style="gap:8px">' + DOCS.filter(function (d) { return l.some(function (f) { return f.key === d[0]; }) || (d[0] !== "other" && (d[0] !== "food" || food)); }).map(function (d) {
      var fs = l.filter(function (f) { return f.key === d[0]; });
      return '<div class="q-doc"><span>' + (fs.length ? "✅" : "▫️") + " " + e(d[1]) + "</span>" + fs.map(function (f) { return '<button type="button" class="link" data-qa="pfile" data-id="' + e(x.id) + '" data-v="' + e(f.id) + '">' + e(f.name) + "</button>"; }).join("") + "</div>";
    }).join("") + "</div>";
  }
  function contractSheet(x) {
    Q.files = (x.files || []).slice();
    A.sheet('<h2 style="margin:0 0 4px">Paper contract signed?</h2><p class="sub">' + e(x.company) + ". Save this only when both sides have signed the paper. The customer sees “Contract signed”.</p>" + A.field("cdate", "Signed on", "date", A.today(), 'max="' + A.today() + '"') +
      '<div class="field"><label>Scan or photo of the contract (optional, only we see it)</label><div id="q-files" class="stack" style="gap:8px;margin-bottom:8px"></div><div class="row"><label class="btn small">' + A.ICON.camera + 'Take photo<input type="file" accept="image/*" capture="environment" data-q-file hidden></label><label class="btn small">📎 Choose file<input type="file" accept="image/*,application/pdf,.pdf" multiple data-q-file hidden></label></div></div>' +
      '<div id="ct-m" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="ct-go">Save</button></div>', function (box, close) {
      drawFiles();
      box.querySelector("#ct-go").onclick = function () {
        var b = this, day = box.querySelector("#f-cdate").value, m = box.querySelector("#ct-m"), bad = function (t) { b.disabled = false; b.textContent = "Save"; m.hidden = false; m.textContent = t; };
        if (!day || day > A.today()) return bad("Choose the day it was signed.");
        if (Q.reading) return bad("The file is still being read. Please tap Save again in a moment.");
        b.disabled = true; m.hidden = true;
        uploadFiles(Q.files, x.ownerUid || user().uid, function (t) { b.textContent = t; }).then(function (fl) { return upd(x, { files: fl, "portal.contractAt": now(), "portal.contractDate": day, "portal.contractBy": user().name || "" }, "📄 Paper contract signed on " + A.fmtDate(day)); })
          .then(function () { close(); A.toast("Saved"); }).catch(function (er) { bad(A.S.friendly(er).message || er.message); });
      };
    });
  }

  // ---- 8.9.250 asked by the customer in the portal: the quotation goes to their page only when somebody of us taps "Send to customer"
  function desk(op, d) { return A.S.callFn("custdesk", Object.assign({ op: op }, d)); }
  function portalCard(x) {
    var p = x.portal, q = p.quote, on = isOpen(x), ch = q && (x.history || []).some(function (y) { return /^Changed/.test(y.what) && y.at > q.at; });
    var need = [(x.lines || []).length && !(x.lines || []).some(function (l) { return l.rate === "" || l.rate === undefined || l.qty === "" || l.qty === undefined; }) && Number(x.monthly) > 0 ? "" : "quantity and rate of every line", x.warehouse ? "" : "warehouse"].filter(Boolean);
    var s = { sent: ["info", "💬 Asked by the customer in the portal", "Add the rates, check the quotation PDF, then send it."], quoted: ["info", "Quotation is with the customer", "Waiting for the answer."], change: ["warn", "✏️ The customer asks for a change", p.msg || ""], accepted: ["ok", "✅ The customer accepted the quotation", p.contractAt ? "📄 Paper contract signed on " + A.fmtDate(p.contractDate) + ". Now create the job order below." : "Next: check the documents, make the paper contract and sign it. After that create the job order."], cancelled: ["bad", "✖ The customer withdrew the request", ""] }[p.st] || ["info", "", ""];
    return '<div class="card stack" style="gap:10px"><div class="banner ' + s[0] + '" style="margin:0"><b>' + s[1] + "</b>" + (s[2] ? '<br><span style="white-space:pre-wrap">' + e(s[2]) + "</span>" : "") + "</div>" +
      (q ? '<span class="sub" style="margin:0">Quotation' + (q.n > 1 ? " no. " + q.n : "") + " sent " + e(new Date(q.at).toLocaleString()) + " by " + e(q.by || "") + " · KD " + e(money(q.monthly)) + " per month" + (p.acceptedAt && p.st === "accepted" ? " · accepted " + e(new Date(p.acceptedAt).toLocaleString()) + " by " + e(p.acceptedBy || "") + ((p.sign || {}).sig ? " · signed" : "") + ((p.sign || {}).stamp ? " · stamped" : "") : "") + "</span>" : "") +
      (p.st === "accepted" && q ? '<div class="btn-row" style="margin:0"><button class="btn" data-qa="psigned" data-id="' + e(x.id) + '">📄 Accepted quotation (PDF)</button>' + (on && !p.contractAt ? '<button class="btn primary" data-qa="pcontract" data-id="' + e(x.id) + '">✍️ Paper contract signed</button>' : "") + "</div>" : "") +
      (ch && on ? '<span class="warnline">The inquiry was changed after the quotation was sent. The customer still sees the old one until you send it again.</span>' : "") +
      (on && !p.contractAt ? (need.length ? '<span class="sub" style="margin:0">Before sending, add: ' + e(need.join(", ")) + ' (<a class="link" href="#/sales/edit/' + e(x.id) + '">Edit</a>)</span>' : "") + '<button class="btn' + (need.length || p.st === "accepted" || (q && p.st !== "change" && !ch) ? "" : " primary") + '" data-qa="qsend" data-id="' + e(x.id) + '"' + (need.length ? " disabled" : "") + ">📤 " + (q ? "Send a new quotation to the customer" : "Send quotation to the customer") + "</button>" : "") + "</div>";
  }
  function portalSheet(x) {
    (ART.done ? Promise.resolve() : loadArt().then(function () { ART.done = true; })).then(function () {
      var doc;
      try { doc = proposal(x); } catch (er) { A.toast("Couldn't make the PDF: " + er.message); return; }
      var tr = function (k, v) { return kv(k, v); };
      A.sheet('<h2 style="margin:0 0 4px">Send quotation to the customer?</h2><p class="sub">' + e(x.company) + ' sees this PDF and the monthly total on their page.</p><div class="kv">' + tr("Reference", ref(x)) + tr("Warehouse", whName(x.warehouse)) + tr("Storage", typeTxt(x)) +
        (x.lines || []).map(function (l) { return tr(l.desc || "Storage Charges", l.qty + " " + unitLabel(l.unit) + " × KD " + money(l.rate)); }).join("") + tr("Total per month", "KD " + money(x.monthly)) + (x.charges || []).map(function (c) { return tr(c.desc, "KD " + money(c.rate) + " " + perTxt(c.per)); }).join("") + "</div>" + ((x.charges || []).length ? "" : '<p class="warnline" style="margin:8px 0 0">No other charges added (offloading, handling). Only the standard notes are on the PDF.</p>') +
        '<div id="qs-msg" class="banner bad" hidden></div><button class="btn block" id="qs-see" style="margin-top:12px">👁 Look at the PDF first</button><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="qs-go">Send</button></div>', function (box, close) {
        box.querySelector("#qs-see").onclick = function () { A.openData(doc.output("datauristring"), "Quotation " + ref(x) + ".pdf"); };
        box.querySelector("#qs-go").onclick = function () {
          var b = this, m = box.querySelector("#qs-msg");
          b.disabled = true; b.textContent = "Sending…"; m.hidden = true;
          desk("quoteSend", { id: x.id, updatedAt: x.updatedAt || 0, data: doc.output("datauristring").split(",")[1] }).then(function () {
            close();
            var t = "Dear " + (x.contact || x.company || "") + ",\n\nYour quotation " + ref(x) + " is ready. Please open your customer page to see it and answer:\n" + (A.C.updateUrl || "") + "\n\nThank you,\n" + (A.C.companyName || "");
            A.sheet('<h2 style="margin:0 0 4px">✅ Sent to the customer page</h2><p class="sub">The portal has no phone pop-ups yet, so tell the customer it is ready.</p><div class="btn-row"><button class="btn" data-close>Close</button>' + (x.phone ? '<a class="btn good" target="_blank" rel="noopener" href="https://wa.me/' + e(waNo(x)) + "?text=" + encodeURIComponent(t) + '">' + A.ICON.whatsapp + "WhatsApp</a>" : "") + "</div>");
          }, function (er) { b.disabled = false; b.textContent = "Send"; m.hidden = false; m.textContent = er.message; });
        };
      });
    });
  }

  function waNo(x) {
    var d = String(x.phone || "").replace(/\D/g, "");
    return d.length === 8 ? "965" + d : d; // Kuwait mobile without country code
  }
  function waLink(x) {
    var d = waNo(x), txt = "Dear " + (x.contact || x.company || "") + ", thank you for your inquiry with " + (A.C.companyName || "us") + ".";
    return "https://wa.me/" + d + "?text=" + encodeURIComponent(txt);
  }

  // ------------------------------------------------------------------ actions

  function upd(x, fields, what, note) {
    fields.updatedAt = now();
    fields.history = (x.history || []).concat([{ what: what, by: user().name, at: now(), note: note || "" }]);
    return db().collection("inquiries").doc(x.id).update(A.S.clean(fields)).then(function () { return syncJob(x, fields); });
  }
  /** jobs/{id}: what the warehouse sees of a confirmed job (no prices), for linking IN / OUT notes. */
  function syncJob(x, fields) {
    var m = Object.assign({}, x, fields || {});
    if (m.status !== "won" || !m.jobNo) return Promise.resolve();
    return db().collection("jobs").doc(x.id).set(A.S.clean({ jobNo: m.jobNo, company: m.company || "", contact: m.contact || "", phone: m.phone || "",
      customerId: m.customerId || "", storageType: m.storageType || "", warehouse: m.warehouse || "", jobStatus: m.jobStatus || "confirmed",
      startDate: m.startDate || "", updatedAt: now() }), { merge: true }).catch(function () {});
  }
  function custName(id) { var c = Q.customers.filter(function (k) { return k.id === id; })[0]; return c ? c.name : ""; }
  /** The warehouse customer for a job: an existing one, or a new one made from the inquiry ("__new"). */
  function custPicker(x, name) {
    var low = String(x.company || "").trim().toLowerCase(), match = x.customerId || (Q.customers.filter(function (c) { return String(c.name || "").trim().toLowerCase() === low; })[0] || {}).id || "";
    return '<div class="field"><label for="f-' + name + '">Warehouse customer (for IN / OUT notes)</label><select id="f-' + name + '"><option value="__new"' + (match ? "" : " selected") + ">+ New customer: " + e(x.company) + "</option>" +
      Q.customers.filter(function (c) { return c.active !== false; }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); }).map(function (c) {
        return '<option value="' + e(c.id) + '"' + (c.id === match ? " selected" : "") + ">" + e(c.name) + "</option>";
      }).join("") + "</select></div>";
  }
  function useCustomer(x, v) {
    if (v !== "__new") return Promise.resolve(v);
    var r = db().collection("customers").doc();
    return r.set(A.S.clean({ name: x.company, contact: x.contact || "", phone: x.phone || "", email: x.email || "", crNo: x.crNo || "", address: x.area || "",
      notes: "From inquiry " + x.no, active: true, createdAt: now(), updatedAt: now(), createdByUid: user().uid })).then(function () { return r.id; });
  }

  function proposal(x) {
    var c = cfg(), pc = propCfg(), ls = x.lines || [];
    var vol = ls.filter(function (l) { return l.qty !== "" && l.qty !== undefined; }).map(function (l) { return l.qty + " " + unitLabel(l.unit).toUpperCase(); }).join(" + ");
    return A.P.buildProposal({
      ref: ref(x), date: A.today(), company: x.company, contact: x.contact, email: x.email, phone: x.phone,
      location: whName(x.warehouse), commodity: x.commodity || commodityOf(x) || "General", volume: vol,
      lines: ls.map(function (l) { var k = kindOf(l, x), add = [kindsOf(x).length > 1 ? KIND[k] : "", l.temp || ""].filter(Boolean).join(" ");
        return { desc: (l.desc || "Storage Charges") + (add ? " (" + add + ")" : ""), rate: l.rate, qty: l.qty, unit: l.unit === "lump" ? "" : unitLabel(l.unit).toUpperCase(), amount: (Number(l.qty) || 0) * (Number(l.rate) || 0) }; }),
      total: x.monthly, charges: (x.charges || []).map(function (c) { return { desc: c.desc, rate: c.rate, per: perTxt(c.per) }; }), notes: lines(c.notes).filter(function (t) { return !(/^offloading charges/i.test(t) && (x.charges || []).some(function (c) { return /offload/i.test(c.desc); })); }).concat(lines(x.notes)), docs: lines(c.docs),
      co: { legalName: pc.legalName || A.C.companyName, brandTitle: pc.brandTitle || A.C.companyName, brandSub: pc.brandSub || "", storeAddress: pc.storeAddress || [],
        office: pc.office || [], phone: pc.phone || "", email: pc.email || A.C.contactEmail || "", web: pc.web || "" },
      art: ART
    }, A.C);
  }
  function sendPdf(x, share) {
    var go = function () {
      var blob;
      try { blob = proposal(x).output("blob"); } catch (er) { A.toast("Couldn't make the PDF: " + er.message); return; }
      var name = "Proposal " + ref(x) + " " + String(x.company || "").replace(/[\\/:*?"<>|.]+/g, " ").trim() + ".pdf";
      if (share) A.shareFile(blob, name, "Proposal " + ref(x) + " · " + x.company); else A.saveFile(blob, name);
      var f = { sentAt: now(), sentDate: x.sentDate || A.today() };
      if (x.status === "new") f.status = "sent";
      if (!x.nextDate || x.nextDate < A.today()) f.nextDate = addDays(A.today(), 3);
      upd(x, f, share ? "Proposal " + ref(x) + " shared" : "Proposal " + ref(x) + " downloaded").catch(function () {});
    };
    if (ART.done) go(); else loadArt().then(function () { ART.done = true; go(); });
  }

  function followSheet(x) {
    A.sheet('<h2 style="margin:0 0 10px">Follow-up · ' + e(x.company) + "</h2>" +
      '<div class="field"><label>How</label><div class="chips" id="fu-how">' + HOW.map(function (h, i) { return '<button type="button" class="chip' + (i === 0 ? " on" : "") + '" data-v="' + e(h) + '">' + e(h) + "</button>"; }).join("") + "</div></div>" +
      '<div class="field"><label for="f-funote">What did they say?</label><textarea id="f-funote" rows="3" placeholder="e.g. Comparing with another warehouse, will decide next week. Asked for 5% discount."></textarea></div>' +
      '<div class="grid2">' + A.field("funext", "Next follow-up", "date", addDays(A.today(), 3), "") + "</div>" +
      '<div class="row" style="margin:-4px 0 8px">' + [["1", "Tomorrow"], ["3", "3 days"], ["7", "1 week"], ["14", "2 weeks"]].map(function (d) { return '<button type="button" class="chip" data-fd="' + d[0] + '">' + d[1] + "</button>"; }).join("") + "</div>" +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="fu-go">Save follow-up</button></div>', function (box, close) {
      var how = HOW[0];
      box.querySelectorAll("#fu-how .chip").forEach(function (b) { b.addEventListener("click", function () { how = b.getAttribute("data-v"); box.querySelectorAll("#fu-how .chip").forEach(function (c) { c.classList.toggle("on", c === b); }); }); });
      box.querySelectorAll("[data-fd]").forEach(function (b) { b.addEventListener("click", function () { box.querySelector("#f-funext").value = addDays(A.today(), Number(b.getAttribute("data-fd"))); }); });
      box.querySelector("#fu-go").addEventListener("click", function () {
        var note = box.querySelector("#f-funote").value.trim(), next = box.querySelector("#f-funext").value;
        var f = { followups: (x.followups || []).concat([{ at: now(), by: user().name, how: how, note: note }]), nextDate: next };
        if (x.status === "new" || x.status === "sent") f.status = "follow";
        upd(x, f, "Follow-up: " + how, note).then(function () { close(); A.toast("Follow-up saved"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
      });
    });
  }

  /** The customer confirmed: the job order number is the proposal reference (can be changed here). */
  function confirmJob(x) {
    A.sheet('<h2 style="margin:0 0 6px">Create job order</h2><p class="sub">' + e(x.company) + " · " + e(typeTxt(x)) + " · KD " + e(money(x.monthly)) + " / month</p>" +
      '<div class="grid2">' + A.field("jno", "Job order no.", "text", x.ref || "", 'autocapitalize="characters"') + A.field("jstart", "Start date", "date", x.startDate || A.today(), "") + "</div>" +
      custPicker(x, "jcust") +
      '<div class="field"><label for="f-jnote">Note (optional)</label><textarea id="f-jnote" placeholder="e.g. Agreed rate KD 7.500 per CBM after discount; first container arrives Sunday"></textarea></div>' +
      '<p class="sub" style="font-size:12.5px">Agreed different rates? Edit the inquiry first so the job shows the final price.</p><div id="jo-msg" class="banner bad" hidden></div>' +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="jo-go">Create job order</button></div>', function (box, close) {
      box.querySelector("#jo-go").addEventListener("click", function () {
        var b = this, note = box.querySelector("#f-jnote").value.trim(), start = box.querySelector("#f-jstart").value, no = box.querySelector("#f-jno").value.trim().toUpperCase(), m = box.querySelector("#jo-msg");
        if (!no) { m.hidden = false; m.textContent = "Please enter the job order number."; return; }
        if (refTaken(no, x.id)) { m.hidden = false; m.textContent = no + " is already used by another inquiry or job."; return; }
        b.disabled = true;
        useCustomer(x, box.querySelector("#f-jcust").value).then(function (cid) {
          return upd(x, { status: "won", jobNo: no, ref: no, jobStatus: "confirmed", jobDate: A.today(), jobAt: now(), jobBy: user().name, startDate: start || x.startDate || "", nextDate: "", customerId: cid }, "Job order " + no + " created", note);
        }).then(function () {
          if (A.ping) A.ping(["_office"], { title: "New job " + no + ": " + x.company, body: typeTxt(x) + " · " + whName(x.warehouse) + (start ? " · starts " + A.fmtDate(start) : ""), href: "#/sales/i/" + x.id });
          close(); A.toast("Job order " + no + " created");
        }).catch(function (er) { b.disabled = false; A.toast(A.S.friendly(er).message); });
      });
    });
  }
  function jobNoSheet(x) {
    A.sheet('<h2 style="margin:0 0 10px">Change job order number</h2>' + A.field("jno2", "Job order no.", "text", x.jobNo || "", 'autocapitalize="characters"') +
      '<div id="jn-msg" class="banner bad" hidden></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="jn-go">Save</button></div>', function (box, close) {
      box.querySelector("#jn-go").addEventListener("click", function () {
        var no = box.querySelector("#f-jno2").value.trim().toUpperCase(), m = box.querySelector("#jn-msg");
        if (!no) { m.hidden = false; m.textContent = "Please enter the number."; return; }
        if (refTaken(no, x.id)) { m.hidden = false; m.textContent = no + " is already used."; return; }
        upd(x, { jobNo: no, ref: no }, "Job order number changed from " + x.jobNo + " to " + no).then(function () { close(); A.toast("Saved"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
      });
    });
  }

  function lostSheet(x) {
    A.sheet('<h2 style="margin:0 0 10px">Mark as lost · ' + e(x.company) + "</h2>" + A.selectField("lreason", "Why", ["Price too high", "Chose another warehouse", "No space / type we don't offer", "Customer postponed", "No reply", "Other"], "") +
      '<div class="field"><label for="f-lnote">Details (optional)</label><textarea id="f-lnote"></textarea></div><div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn bad" id="lo-go">Mark as lost</button></div>', function (box, close) {
      box.querySelector("#lo-go").addEventListener("click", function () {
        var r = box.querySelector("#f-lreason").value, n = box.querySelector("#f-lnote").value.trim();
        upd(x, { status: "lost", lostReason: r + (n ? ": " + n : ""), nextDate: "" }, "Marked as lost", r + (n ? ": " + n : "")).then(function () { close(); A.toast("Marked as lost"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
      });
    });
  }

  function cfgSheet() {
    var c = cfg();
    db().collection("salescounters").doc("ref").get().then(function (snap) {
      var next = (snap.exists ? snap.data().n : 0) + 1;
      A.sheet('<h2 style="margin:0 0 10px">Proposal &amp; invoice settings</h2><p class="sub">Used on every proposal PDF. Addresses and phone on the letterhead come from the app setup.</p>' +
        '<div class="field"><label for="f-cnotes">Notes under the charges (one per line, shown with •)</label><textarea id="f-cnotes" rows="3">' + e(c.notes) + "</textarea></div>" +
        '<div class="field"><label for="f-cdocs">Required documents (one per line, numbered)</label><textarea id="f-cdocs" rows="8">' + e(c.docs) + "</textarea></div>" +
        '<div class="eyebrow" style="margin-top:6px">Invoices</div><div class="field"><label for="f-cbank">Bank / payment details on invoices (one per line)</label><textarea id="f-cbank" rows="4" placeholder="Bank: …&#10;Account name: …&#10;IBAN: KW…">' + e(bank()) + "</textarea></div>" +
        '<div class="grid2">' + A.field("cpay", "Payment due after (days)", "number", payDays(), 'min="0"') + "</div>" +
        '<div class="grid2">' + A.field("cnext", "Next reference number", "number", next, 'min="1" step="1"') + '<div class="field"><label>Next reference looks like</label><b id="c-next-eg" style="padding:10px 0">' + e(refFor(next, "Gulf Foods")) + "</b></div></div>" +
        '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="cfg-go">Save</button></div>', function (box, close) {
        var nx = box.querySelector("#f-cnext");
        nx.addEventListener("input", function () { box.querySelector("#c-next-eg").textContent = refFor(Number(nx.value) || 1, "Gulf Foods"); });
        box.querySelector("#cfg-go").addEventListener("click", function () {
          var d = { notes: box.querySelector("#f-cnotes").value.trim(), docs: box.querySelector("#f-cdocs").value.trim(), bank: box.querySelector("#f-cbank").value.trim(),
            payDays: Math.max(0, Number(box.querySelector("#f-cpay").value) || 0), updatedAt: now(), by: user().name };
          var n = Math.max(1, Math.floor(Number(nx.value) || 1));
          Promise.all([db().collection("salesconfig").doc("main").set(d), n !== next ? db().collection("salescounters").doc("ref").set({ n: n - 1 }) : null])
            .then(function () { close(); A.toast("Saved"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
        });
      });
    }).catch(function (er) { A.toast(A.S.friendly(er).message); });
  }

  function csv() {
    var rows = [["Reference / job order", "Inquiry", "Date", "Company", "Contact", "Phone", "Email", "Source", "Storage", "Warehouse", "Volume", "KD per month", "Status", "Job confirmed", "Job status", "Next follow-up", "Handled by", "Lost reason", "Goods", "Files"]];
    Q.list.slice().sort(function (a, b) { return (a.no || "").localeCompare(b.no || ""); }).forEach(function (x) {
      rows.push([ref(x), x.no, x.date, x.company, x.contact, x.phone, x.email, x.source, typeTxt(x), whName(x.warehouse),
        (x.lines || []).map(function (l) { return l.qty + " " + unitLabel(l.unit); }).join("; "), money(x.monthly), (STS[x.status] || [x.status])[0], x.jobNo ? "yes" : "", x.jobNo ? jobLabel(x.jobStatus) : "", x.nextDate || "", x.ownerName, x.lostReason || "",
        (x.lines || []).map(function (l) { return [l.desc, lineInfo(l, x)].filter(Boolean).join(" - "); }).join("; "), (x.files || []).length || ""]);
    });
    A.saveFile(new Blob(["﻿" + rows.map(A.csvLine).join("\r\n")], { type: "text/csv" }), "Inquiries " + A.today() + ".csv");
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest("[data-qa]");
    if (!el || !A) return;
    var a = el.getAttribute("data-qa"), x = find(el.getAttribute("data-id"));
    if (a === "tab") { Q.tab = el.getAttribute("data-v"); A.route(); }
    else if (a === "cfg") cfgSheet();
    else if (a === "csv") csv();
    else if (a === "ask" && x) askSheet(x);
    else if (a === "qsend" && x) portalSheet(x);
    else if (a === "pfile" && x) { A.toast("Opening…"); desk("quoteFile", { id: x.id, fid: el.getAttribute("data-v") }).then(function (r) { A.openData(r.data, r.name); }, function (er) { A.toast(er.message); }); }
    else if (a === "psigned" && x) { A.toast("Opening…"); signedPdf(function (fid) { return desk("quoteFile", { id: x.id, fid: fid }); }, { quote: x.portal.quote, sign: x.portal.sign, company: x.company, no: x.no, whName: whName(x.portal.quote.wh || x.warehouse), at: x.portal.acceptedAt, by: x.portal.acceptedBy }).then(function (d) { A.openData(d, "Accepted quotation " + ref(x) + ".pdf"); }, function (er) { A.toast(er.message); }); }
    else if (a === "pcontract" && x) contractSheet(x);
    else if (a === "ch-add") { document.getElementById("q-chs").insertAdjacentHTML("beforeend", chargeRow({ desc: el.getAttribute("data-v") }, document.getElementById("q-form").storageType.value)); var cr = document.querySelectorAll("#q-chs .q-ch"); cr[cr.length - 1].querySelector('[data-c="' + (el.getAttribute("data-v") ? "rate" : "desc") + '"]').focus(); }
    else if (a === "ch-del") el.closest(".q-ch").remove();
    else if (a === "blank") blankSheet();
    else if (a === "file-open") openFile((x ? x.files || [] : Q.files)[Number(el.getAttribute("data-i"))], x);
    else if (a === "file-del") { Q.files.splice(Number(el.getAttribute("data-i")), 1); drawFiles(); }
    else if (a === "type") setType(el.getAttribute("data-v"));
    else if (a === "item") {
      var di = el.closest(".q-line").querySelector('[data-k="desc"]'), v = el.getAttribute("data-v"), L = descList(di.value), at = L.map(function (t) { return t.toLowerCase(); }).indexOf(v.toLowerCase());
      if (at >= 0) L.splice(at, 1); else L.push(v);
      di.value = L.join(", ");
      recalc();
    } else if (a === "line-add") {
      var f = document.getElementById("q-form");
      document.getElementById("q-lines").insertAdjacentHTML("beforeend", lineRow({}, f.storageType.value));
      var ins = document.querySelectorAll("#q-lines .q-line input[data-k='desc']");
      ins[ins.length - 1].focus();
    } else if (a === "line-del") {
      var r = el.closest(".q-line");
      if (document.querySelectorAll("#q-lines .q-line").length > 1) r.remove(); else r.querySelectorAll("input").forEach(function (i) { i.value = ""; });
      recalc();
    } else if (a === "pdf" && x) sendPdf(x, false);
    else if (a === "share" && x) sendPdf(x, true);
    else if (a === "fu" && x) followSheet(x);
    else if (a === "won" && x && x.portal && !x.portal.contractAt) A.sheet('<h2 style="margin:0 0 6px">The paper contract is not saved as signed yet</h2><p class="sub">First the customer accepts, then both sides sign the paper contract, then the job order.</p><div class="btn-row"><button class="btn" id="wn-any">Create the job anyway</button><button class="btn primary" data-close>Go back</button></div>', function (box, close) { box.querySelector("#wn-any").onclick = function () { close(); confirmJob(x); }; });
    else if (a === "won" && x) confirmJob(x);
    else if (a === "jobno" && x) jobNoSheet(x);
    else if (a.indexOf("inv") === 0 || a.indexOf("iline") === 0) invAction(a, el);
    else if (a === "jcust" && x) {
      A.sheet('<h2 style="margin:0 0 10px">Warehouse customer for ' + e(x.jobNo) + "</h2>" + custPicker(x, "jc2") +
        '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="jc-save">Save</button></div>', function (box, close) {
        box.querySelector("#jc-save").addEventListener("click", function () {
          useCustomer(x, box.querySelector("#f-jc2").value).then(function (cid) { return upd(x, { customerId: cid }, "Warehouse customer: " + (custName(cid) || x.company)); })
            .then(function () { close(); A.toast("Saved"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
        });
      });
    }
    else if (a === "lost" && x) lostSheet(x);
    else if (a === "reopen" && x) upd(x, { status: "follow", lostReason: "", nextDate: addDays(A.today(), 1) }, "Opened again").catch(function (er) { A.toast(A.S.friendly(er).message); });
    else if (a === "job" && x) {
      var v = el.getAttribute("data-v");
      if (v === x.jobStatus) return;
      var go = function () { upd(x, { jobStatus: v }, "Job: " + jobLabel(v)).then(function () { A.toast(jobLabel(v)); }).catch(function (er) { A.toast(A.S.friendly(er).message); }); };
      if (v === "cancelled") A.sheet('<h2 style="margin:0 0 8px">Cancel job ' + e(x.jobNo) + "?</h2>" + '<div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="jc-go">Cancel job</button></div>', function (box, close) {
        box.querySelector("#jc-go").addEventListener("click", function () { close(); go(); });
      });
      else go();
    } else if (a === "del" && x) {
      A.sheet('<h2 style="margin:0 0 8px">Delete ' + e(x.no) + "?</h2><p class=\"sub\">" + e(x.company) + '</p><div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="qd-go">Delete</button></div>', function (box, close) {
        box.querySelector("#qd-go").addEventListener("click", function () {
          db().collection("inquiries").doc(x.id).delete().then(function () { dropFiles(x.files || []); if (x.portal) desk("quoteClean", { id: x.id }).catch(function () {}); close(); A.toast("Deleted"); location.hash = "#/sales"; }).catch(function (er) { A.toast(A.S.friendly(er).message); });
        });
      });
    }
  });
  function invAction(a, el) {
    var v = findInv(el.getAttribute("data-id"));
    if (a === "iline-add") document.getElementById("i-lines").insertAdjacentHTML("beforeend", invLine({}));
    else if (a === "iline-del") { var r = el.closest(".i-line"); if (document.querySelectorAll("#i-lines .i-line").length > 1) r.remove(); else r.querySelectorAll("input").forEach(function (i) { i.value = ""; }); invRecalc(); }
    else if (a === "inv-csv") invCsv();
    else if (!v) return;
    else if (a === "inv-pdf") invPdf(v, false);
    else if (a === "inv-share") invPdf(v, true);
    else if (a === "inv-paid") paidSheet(v);
    else if (a === "inv-unpaid") invUpd(v, { status: "unpaid", paidAmount: 0, paidDate: "", paidRef: "" }, "Set back to unpaid").then(function () { A.toast("Unpaid"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
    else if (a === "inv-cancel") A.sheet('<h2 style="margin:0 0 8px">Cancel ' + e(v.no) + "?</h2>" + A.field("creason", "Reason", "text", "", 'placeholder="e.g. Wrong month, replaced by a new invoice"') +
      '<div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="ic-go">Cancel invoice</button></div>', function (box, close) {
        box.querySelector("#ic-go").addEventListener("click", function () { invUpd(v, { status: "cancelled" }, "Cancelled", box.querySelector("#f-creason").value.trim()).then(function () { close(); A.toast("Cancelled"); }).catch(function (er) { A.toast(A.S.friendly(er).message); }); });
      });
    else if (a === "inv-del") A.sheet('<h2 style="margin:0 0 8px">Delete ' + e(v.no) + '?</h2><p class="sub">Better: cancel it, so the number stays in the records.</p><div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn bad" id="id-go">Delete</button></div>', function (box, close) {
        box.querySelector("#id-go").addEventListener("click", function () { db().collection("invoices").doc(v.id).delete().then(function () { close(); A.toast("Deleted"); location.hash = "#/sales/i/" + v.jobId; }).catch(function (er) { A.toast(A.S.friendly(er).message); }); });
      });
  }

  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (t.id === "q-find") {
      Q.find = t.value;
      clearTimeout(Q.findT);
      Q.findT = setTimeout(function () { A.route(); var i = document.getElementById("q-find"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
    }
    if (t.closest && t.closest("#q-lines")) recalc();
    if (t.closest && t.closest("#i-lines")) invRecalc();
  });
  document.addEventListener("change", function (ev) {
    if (A && ev.target.hasAttribute && ev.target.hasAttribute("data-q-file")) { addFiles(ev.target); return; }
    if (A && ev.target.id === "f-qwh" && ev.target.form) { setWh(ev.target.form); return; }
    if (A && ev.target.matches && ev.target.matches('.q-line [data-k="unit"]')) recalc();
    if (A && ev.target.matches && ev.target.matches('.q-line [data-k="st"]')) { ev.target.setAttribute("data-hand", "1"); recalc(); }
    var f = ev.target.form;
    if (!f || f.id !== "inv-form") return;
    if (ev.target.name === "month" && ev.target.value) {
      var mo = ev.target.value, old = f.getAttribute("data-month") || "";
      f.from.value = mo + "-01"; f.to.value = lastDay(mo);
      f.querySelectorAll('.i-line [data-k="desc"]').forEach(function (i) { if (old && i.value.indexOf(A.monthLabel(old)) >= 0) i.value = i.value.replace(A.monthLabel(old), A.monthLabel(mo)); });
      f.setAttribute("data-month", mo);
    }
    if (ev.target.name === "date" && ev.target.value) f.dueDate.value = addDays(ev.target.value, payDays());
  });
  document.addEventListener("submit", function (ev) {
    if (ev.target.id === "q-form") { ev.preventDefault(); saveForm(ev.target); }
    if (ev.target.id === "inv-form") { ev.preventDefault(); saveInv(ev.target); }
  });

  // ------------------------------------------------------------------ monthly storage invoices
  // invoices/{id}: no INV-YYYY-NNNN (salescounters/inv-YYYY), jobId, jobNo, company, contact, phone, email, address, customerId,
  // month (yyyy-mm), from, to, date, dueDate, lines [{desc, qty, unit, rate, amount}], total, notes, status unpaid|paid|cancelled,
  // paidDate, paidAmount, paidRef, createdBy/Uid, createdAt, history.

  var IST = { unpaid: ["Unpaid", "warn"], paid: ["Paid", "good"], cancelled: ["Cancelled", "muted"] };
  function findInv(id) { return Q.invs.filter(function (v) { return v.id === id; })[0] || null; }
  function invBadge(v) { var st = v.status === "unpaid" && v.dueDate < A.today() ? ["Overdue", "bad"] : IST[v.status] || [v.status, "muted"]; return '<span class="status ' + st[1] + '">' + e(st[0]) + "</span>"; }
  function overdue(v) { return v.status === "unpaid" && v.dueDate && v.dueDate < A.today(); }
  function lastDay(month) { var p = month.split("-"), d = new Date(+p[0], +p[1], 0); return month + "-" + ("0" + d.getDate()).slice(-2); }
  function nextMonth(month) { var p = month.split("-"), d = new Date(+p[0], +p[1], 1); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2); }
  function payDays() { return Number((Q.cfg || {}).payDays) || 30; }
  function bank() { return (Q.cfg || {}).bank !== undefined ? Q.cfg.bank : (propCfg().bank || []).join("\n"); }
  function invRow(v, showCo) {
    return '<a class="item" href="#/sales/inv/' + e(v.id) + '"><div class="main"><b>' + e(v.no) + (showCo ? " · " + e(v.company) : "") + "</b><span>" + e(A.monthLabel(v.month)) + " · " + e(v.jobNo || "") +
      " · due " + e(A.fmtDate(v.dueDate)) + '</span></div><div class="side">' + invBadge(v) + '<span class="sub" style="margin:0;font-size:12.5px">KD ' + e(money(v.total)) + "</span></div></a>";
  }

  function invoicesPart(x) {
    var mine = Q.invs.filter(function (v) { return v.jobId === x.id; }).sort(function (a, b) { return (b.month || "").localeCompare(a.month || ""); });
    var owed = A.sum(mine.filter(function (v) { return v.status === "unpaid"; }), function (v) { return v.total || 0; });
    return '<div class="section-title"><h2>Invoices</h2><a class="btn small primary" href="#/sales/inv/new/' + e(x.id) + '">+ Invoice</a></div>' +
      (owed ? '<div class="banner ' + (mine.some(overdue) ? "bad" : "warn") + '">Unpaid: KD ' + e(money(owed)) + "</div>" : "") +
      (mine.length ? '<div class="card flush list">' + mine.map(function (v) { return invRow(v, false); }).join("") + "</div>" : '<div class="card empty"><b>No invoices yet</b>Make the monthly storage invoice from this job\'s rates.</div>');
  }

  function invLine(l) {
    l = l || {};
    return '<div class="wh-item q-line i-line"><div class="wh-item-top"><input data-k="desc" placeholder="Description (e.g. Storage charges – November 2026)" aria-label="Description" value="' + e(l.desc || "") + '">' +
      '<button type="button" class="wh-x" data-qa="iline-del" aria-label="Remove line">×</button></div>' +
      '<div class="q-grid"><label>Quantity<input data-k="qty" type="number" inputmode="decimal" min="0" step="any" value="' + e(l.qty === undefined ? "" : l.qty) + '"></label>' +
      '<label>Unit<input data-k="unit" value="' + e(l.unit || "") + '" placeholder="CBM, pallet, container…"></label>' +
      '<label>Rate KD<input data-k="rate" type="number" inputmode="decimal" min="0" step="0.001" value="' + e(l.rate === undefined ? "" : l.rate) + '"></label>' +
      '<div class="wh-calc"><b data-out="amt">' + money((Number(l.qty) || 0) * (Number(l.rate) || 0)) + "</b><br>KD</div></div></div>";
  }
  /** an invoice's customer when it is not linked to a job order (storage charges) */
  function jobLike(v) {
    return { id: "", jobNo: v.jobNo || "", customerId: v.customerId || "", company: v.company || "", contact: v.contact || "", phone: v.phone || "", email: v.email || "", area: v.address || "" };
  }
  function invForm(jobId, id) {
    var v = id ? findInv(id) : null, x = find(v ? v.jobId : jobId);
    var pf = !id && Q.invPf && Q.invPf.key === jobId ? Q.invPf : null;
    if (!x && v && !v.jobId) x = jobLike(v);
    if (!x && pf) x = pf.job;
    if (!x || (id && !v)) return back("#/sales", "Inquiries") + '<div class="card empty"><b>' + (Q.loaded ? "Not found" : "Loading…") + "</b></div>";
    if (v && v.status !== "unpaid") return back("#/sales/inv/" + id, v.no) + '<div class="card empty"><b>Only unpaid invoices can be changed.</b></div>';
    if (!v && pf) {
      v = { month: pf.from.slice(0, 7), from: pf.from, to: pf.to, date: A.today(), dueDate: addDays(A.today(), payDays()), lines: pf.lines };
    }
    if (!v) {
      var last = Q.invs.filter(function (k) { return k.jobId === x.id && k.status !== "cancelled"; }).map(function (k) { return k.month; }).sort().pop();
      var month = last ? nextMonth(last) : String(x.startDate || A.today()).slice(0, 7);
      v = { month: month, from: month + "-01", to: lastDay(month), date: A.today(), dueDate: addDays(A.today(), payDays()),
        lines: (x.lines || []).map(function (l) {
          return { desc: "Storage charges – " + A.monthLabel(month) + (l.desc && l.desc !== "Storage Charges" ? " (" + l.desc + ")" : ""), qty: l.qty, unit: l.unit === "lump" ? "" : unitLabel(l.unit), rate: l.rate };
        }) };
    }
    var backTo = x.id ? back("#/sales/i/" + x.id, x.jobNo) : back(pf ? "#/charges/c/" + e(x.customerId) : "#/sales/inv/" + e(id), pf ? "Storage charges" : v.no);
    return backTo + "<h1>" + (id ? "Edit " + e(v.no) : pf ? "Storage invoice" : "New invoice") + '</h1><p class="sub">' + e(x.company) + (x.jobNo ? " · job " + e(x.jobNo) : "") + (pf ? " · from the storage charges, one line per " + (pf.storage.mode === "month" ? "month" : "week") : "") + "</p>" +
      '<form id="inv-form" class="stack" novalidate data-job="' + e(x.id || (pf ? pf.key : "")) + '" data-id="' + e(id || "") + '"><div class="card stack">' +
      '<div class="grid2">' + A.field("month", "Month", "month", v.month, "required") + A.field("date", "Invoice date", "date", v.date, "required") + "</div>" +
      '<div class="grid2">' + A.field("from", "Period from", "date", v.from, "") + A.field("to", "Period to", "date", v.to, "") + "</div>" +
      '<div class="grid2">' + A.field("dueDate", "Due date", "date", v.dueDate, "") + "</div></div>" +
      '<div class="card stack"><div class="spread"><div class="eyebrow">Charges</div><span class="sub" style="margin:0;font-size:12.5px">Total <b id="i-total">KD ' + money(A.sum(v.lines || [], function (l) { return (Number(l.qty) || 0) * (Number(l.rate) || 0); })) + "</b></span></div>" +
      '<div id="i-lines" class="stack">' + (v.lines && v.lines.length ? v.lines : [{}]).map(invLine).join("") + "</div>" +
      '<button type="button" class="btn small" data-qa="iline-add" style="align-self:flex-start">+ Add line (handling, offloading…)</button></div>' +
      '<div class="card stack"><div class="field"><label for="f-inotes">Notes on the invoice (optional)</label><textarea id="f-inotes" name="notes" rows="2">' + e(v.notes || "") + "</textarea></div></div>" +
      '<div id="i-msg" class="banner bad" hidden></div><div class="sticky-actions"><a class="btn" href="' + (id ? "#/sales/inv/" + e(id) : x.id ? "#/sales/i/" + e(x.id) : "#/charges/c/" + e(x.customerId)) + '">Cancel</a><button class="btn primary" type="submit">' + (id ? "Save" : "Make invoice") + "</button></div></form>";
  }
  function readInvLines(f) {
    return Array.prototype.map.call(f.querySelectorAll(".i-line"), function (r) {
      var g = function (k) { return r.querySelector('[data-k="' + k + '"]').value; };
      var l = { desc: g("desc").trim(), qty: g("qty") === "" ? "" : Number(g("qty")), unit: g("unit").trim(), rate: g("rate") === "" ? "" : Number(g("rate")) };
      l.amount = Math.round((Number(l.qty) || 0) * (Number(l.rate) || 0) * 1000) / 1000;
      return l;
    }).filter(function (l) { return l.desc || l.qty !== "" || l.rate !== ""; });
  }
  function invRecalc() {
    var f = document.getElementById("inv-form");
    if (!f) return;
    f.querySelectorAll(".i-line").forEach(function (r) {
      r.querySelector('[data-out="amt"]').textContent = money((Number(r.querySelector('[data-k="qty"]').value) || 0) * (Number(r.querySelector('[data-k="rate"]').value) || 0));
    });
    document.getElementById("i-total").textContent = "KD " + money(A.sum(readInvLines(f), function (l) { return l.amount; }));
  }
  function saveInv(f) {
    var id = f.getAttribute("data-id"), old = id ? findInv(id) : null, x = find(f.getAttribute("data-job")), u = user(), msg = document.getElementById("i-msg");
    var pf = !old && Q.invPf && Q.invPf.key === f.getAttribute("data-job") ? Q.invPf : null;
    if (!x && old) x = jobLike(old);
    if (!x && pf) x = pf.job;
    var v = { month: f.month.value, date: f.date.value, from: f.from.value, to: f.to.value, dueDate: f.dueDate.value || addDays(f.date.value, payDays()),
      lines: readInvLines(f), notes: f.notes.value.trim(), updatedAt: now() };
    v.total = Math.round(A.sum(v.lines, function (l) { return l.amount; }) * 1000) / 1000;
    var bad = [];
    if (!v.month) bad.push("the month");
    if (!v.date) bad.push("the invoice date");
    if (!v.lines.length) bad.push("at least one line");
    v.lines.forEach(function (l, i) { if (!l.desc) bad.push("a description on line " + (i + 1)); if (l.rate === "") bad.push("the rate on line " + (i + 1)); });
    if (bad.length) { msg.hidden = false; msg.textContent = "Please add " + bad.join(", ") + "."; return; }
    var dup = Q.invs.filter(function (k) {
      if (k.status === "cancelled" || k.id === id) return false;
      if (x.id) return k.jobId === x.id && k.month === v.month;
      return !k.jobId && k.customerId === x.customerId && k.from <= v.to && k.to >= v.from; // storage invoice for the same days
    })[0];
    if (dup && !f.getAttribute("data-dup-ok")) { msg.hidden = false; msg.textContent = dup.no + " already covers " + (x.id ? A.monthLabel(v.month) : A.fmtDate(dup.from) + " – " + A.fmtDate(dup.to)) + ". Tap the button again to make another one anyway."; f.setAttribute("data-dup-ok", "1"); return; }
    var btn = f.querySelector("button[type=submit]");
    btn.disabled = true;
    var p;
    if (old) {
      v.history = (old.history || []).concat([{ what: "Changed", by: u.name, at: now() }]);
      p = db().collection("invoices").doc(id).update(A.S.clean(v)).then(function () { return id; });
    } else {
      Object.assign(v, { jobId: x.id, jobNo: x.jobNo, customerId: x.customerId || "", company: x.company, contact: x.contact || "", phone: x.phone || "", email: x.email || "",
        address: x.area || "", status: "unpaid", createdBy: u.name, createdByUid: u.uid, createdAt: now(), history: [{ what: "Invoice made", by: u.name, at: now() }] });
      if (pf) { v.storage = pf.storage; v.kind = "storage"; }
      var r = db().collection("invoices").doc(), year = v.date.slice(0, 4);
      p = A.S.nextNo("salescounters", "inv-" + year, "INV", year, r, v).then(function () { return r.id; });
    }
    p.then(function (iid) { if (pf) Q.invPf = null; A.toast(old ? "Saved" : "Invoice " + (v.no || "") + " made"); location.hash = "#/sales/inv/" + iid; })
      .catch(function (er) { btn.disabled = false; msg.hidden = false; msg.textContent = A.S.friendly(er).message || er.message; });
  }

  function viewInv(id) {
    var v = findInv(id);
    if (!v) return back("#/sales", "Inquiries") + '<div class="card empty"><b>' + (Q.loaded ? "Invoice not found" : "Loading…") + "</b></div>";
    var h = back(find(v.jobId) ? "#/sales/i/" + v.jobId : v.storage && v.customerId && window.EZCharges && window.EZCharges.canSee() ? "#/charges" : "#/sales", v.jobNo || (v.storage ? "Storage invoices" : "Invoices")) + '<div class="spread"><h1>' + e(v.no) + "</h1>" + invBadge(v) + "</div>" +
      '<p class="sub">' + e(v.company) + " · " + (v.storage ? "storage " + e(A.fmtDate(v.from)) + " – " + e(A.fmtDate(v.to)) : e(A.monthLabel(v.month))) + (v.jobNo ? " · job " + e(v.jobNo) : "") + "</p>" +
      '<div class="card"><div class="kv">' + kv("Invoice date", A.fmtDate(v.date)) + kv("Due date", A.fmtDate(v.dueDate)) + kv("Period", A.fmtDate(v.from) + " – " + A.fmtDate(v.to)) +
      kv("Total", "KD " + money(v.total)) + (v.status === "paid" ? kv("Paid", "KD " + money(v.paidAmount) + " on " + A.fmtDate(v.paidDate)) + kv("Payment ref.", v.paidRef) : "") + "</div></div>" +
      '<div class="card flush table-wrap" style="margin-top:12px"><table><thead><tr><th>Description</th><th class="r">Qty</th><th>Unit</th><th class="r">Rate</th><th class="r">KD</th></tr></thead><tbody>' +
      (v.lines || []).map(function (l) { return "<tr><td>" + e(l.desc) + '</td><td class="r">' + e(l.qty) + "</td><td>" + e(l.unit) + '</td><td class="r">' + rateTxt(l.rate) + '</td><td class="r">' + money(l.amount) + "</td></tr>"; }).join("") +
      '<tr class="total"><td colspan="4"><b>Total</b></td><td class="r"><b>KD ' + money(v.total) + "</b></td></tr></tbody></table></div>" +
      (v.storage && (v.storage.rows || []).length ? '<div class="section-title"><h2>Storage detail</h2><span class="sub" style="margin:0">' + (v.storage.mode === "month" ? "Monthly" : "Weekly") + " rate " + e(v.storage.rate) + " KD per CBM</span></div>" +
        '<div class="card flush table-wrap"><table><thead><tr><th>Period</th><th class="r">Opening CBM</th><th class="r">Received</th><th class="r">Removed CBM</th><th class="r">Closing CBM</th><th class="r">Rate</th><th class="r">KD</th></tr></thead><tbody>' +
        v.storage.rows.map(function (r) { return "<tr><td>" + e(r.desc.replace("STORAGE CHARGES - ", "")) + (r.days < r.full ? " (" + r.days + " d)" : "") + '</td><td class="r">' + n3s(r.open) + '</td><td class="r">' + (r.inC ? n3s(r.inC) : "") + '</td><td class="r">' + (r.outC ? n3s(r.outC) : "") + '</td><td class="r">' + n3s(r.close) + '</td><td class="r">' + rateTxt(r.rate) + '</td><td class="r">' + money(r.amount) + "</td></tr>"; }).join("") +
        "</tbody></table></div>" : "") +
      (v.storage && (v.storage.days || []).length ? '<div class="section-title"><h2>Shipment movement summary</h2><span class="sub" style="margin:0">Daily rate ' + e(v.storage.rate) + " KD per CBM · final CBM " + n3s(v.storage.close) + "</span></div>" +
        '<div class="card flush table-wrap"><table><thead><tr><th>Date</th><th class="r">Opening</th><th class="r">New CBM</th><th>Shipment details</th><th class="r">Removed CBM</th><th>Removed details</th><th class="r">Closing CBM</th><th class="r">KD</th></tr></thead><tbody>' +
        v.storage.days.map(function (r) { return "<tr><td>" + e(r.date.slice(8, 10) + "." + r.date.slice(5, 7) + "." + r.date.slice(0, 4)) + '</td><td class="r">' + n3s(r.open) + '</td><td class="r">' + (r.inC ? n3s(r.inC) : "") + "</td><td>" + e(r.inD || "") + '</td><td class="r">' + (r.outC ? n3s(r.outC) : "") + "</td><td>" + e(r.outD || "") + '</td><td class="r">' + n3s(r.close) + '</td><td class="r">' + money(r.amount) + "</td></tr>"; }).join("") +
        "</tbody></table></div>" : "") +
      (v.notes ? '<div class="card" style="margin-top:8px;white-space:pre-wrap;font-size:13.5px">' + e(v.notes) + "</div>" : "") +
      '<div class="btn-row" style="margin-top:12px">' + (A.canShare() ? '<button class="btn primary" data-qa="inv-share" data-id="' + e(v.id) + '">' + A.ICON.whatsapp + "Send invoice</button>" : "") +
      '<button class="btn' + (A.canShare() ? "" : " primary") + '" data-qa="inv-pdf" data-id="' + e(v.id) + '">' + A.ICON.pdf + "Invoice PDF</button>" +
      (v.status === "unpaid" ? '<a class="btn" href="#/sales/inv/edit/' + e(v.id) + '">Edit</a>' : "") + "</div>" +
      '<div class="btn-row" style="margin-top:8px">' + (v.status === "unpaid" ? '<button class="btn good" data-qa="inv-paid" data-id="' + e(v.id) + '">✓ Mark as paid</button><button class="btn bad" data-qa="inv-cancel" data-id="' + e(v.id) + '">Cancel invoice</button>' : "") +
      (v.status === "paid" ? '<button class="btn" data-qa="inv-unpaid" data-id="' + e(v.id) + '">Set back to unpaid</button>' : "") + "</div>";
    if ((v.history || []).length) h += '<div class="section-title"><h2>History</h2></div><div class="card stack" style="font-size:13.5px">' + v.history.slice().reverse().map(function (y) {
      return "<div><b>" + e(y.what) + "</b> · " + e(y.by) + " · " + e(new Date(y.at).toLocaleString()) + (y.note ? '<br><span class="sub" style="margin:0">' + e(y.note) + "</span>" : "") + "</div>";
    }).join("") + "</div>";
    if (A.isAdmin()) h += '<button class="btn bad block" style="margin-top:14px" data-qa="inv-del" data-id="' + e(v.id) + '">Delete invoice</button>';
    return h;
  }
  function rateTxt(x) { var n = Number(x) || 0; return Math.round(n * 1000) === n * 1000 ? money(n) : n.toFixed(4); }
  function n3s(x) { return (Math.round((Number(x) || 0) * 1000) / 1000).toFixed(3); }
  function invUpd(v, f, what, note) {
    f.updatedAt = now();
    f.history = (v.history || []).concat([{ what: what, by: user().name, at: now(), note: note || "" }]);
    return db().collection("invoices").doc(v.id).update(A.S.clean(f));
  }
  function invPdf(v, share) {
    var go = function () {
      var pc = propCfg(), blob;
      try {
        blob = A.P.buildInvoice({ no: v.no, date: v.date, dueDate: v.dueDate, from: v.from, to: v.to, month: A.monthLabel(v.month), jobNo: v.jobNo,
          company: v.company, contact: v.contact, phone: v.phone, email: v.email, address: v.address, lines: v.lines, total: v.total, notes: v.notes,
          bank: lines(bank()), status: v.status, storage: v.storage || null, paidDate: v.paidDate, paidRef: v.paidRef,
          co: { legalName: pc.legalName || A.C.companyName, brandTitle: pc.brandTitle || A.C.companyName, brandSub: pc.brandSub || "", office: pc.office || [], phone: pc.phone || "", email: pc.email || A.C.contactEmail || "", web: pc.web || "" },
          art: ART }, A.C).output("blob");
      } catch (er) { A.toast("Couldn't make the PDF: " + er.message); return; }
      var name = "Invoice " + v.no + " " + String(v.company || "").replace(/[\\/:*?"<>|.]+/g, " ").trim() + ".pdf";
      if (share) A.shareFile(blob, name, "Invoice " + v.no + " · " + v.company); else A.saveFile(blob, name);
      if (!v.sentAt) invUpd(v, { sentAt: now() }, share ? "Invoice shared" : "Invoice downloaded").catch(function () {});
    };
    if (ART.done) go(); else loadArt().then(function () { ART.done = true; go(); });
  }
  function paidSheet(v) {
    A.sheet('<h2 style="margin:0 0 10px">Paid · ' + e(v.no) + "</h2>" + '<div class="grid2">' + A.field("pamt", "Amount received (KD)", "number", v.total, 'step="0.001" inputmode="decimal"') + A.field("pdate", "Date received", "date", A.today(), "") + "</div>" +
      A.field("pref", "Payment reference (cheque no., transfer, cash…)", "text", "", "") +
      '<div class="btn-row"><button class="btn" data-close>Cancel</button><button class="btn good" id="pd-go">Mark as paid</button></div>', function (box, close) {
      box.querySelector("#pd-go").addEventListener("click", function () {
        var amt = Number(box.querySelector("#f-pamt").value) || v.total, ref2 = box.querySelector("#f-pref").value.trim();
        invUpd(v, { status: "paid", paidAmount: amt, paidDate: box.querySelector("#f-pdate").value || A.today(), paidRef: ref2, paidBy: user().name }, "Marked as paid: KD " + money(amt), ref2)
          .then(function () { close(); A.toast("Marked as paid"); }).catch(function (er) { A.toast(A.S.friendly(er).message); });
      });
    });
  }

  function viewInvoices() {
    var t = A.today(), month = t.slice(0, 7);
    var unpaid = Q.invs.filter(function (v) { return v.status === "unpaid"; }), od = unpaid.filter(overdue);
    var paidM = Q.invs.filter(function (v) { return v.status === "paid" && String(v.paidDate || "").slice(0, 7) === month; });
    var h = '<div class="kpis">' + A.kpi("Unpaid", "KD " + money(A.sum(unpaid, function (v) { return v.total || 0; })), "", unpaid.length + " invoice" + (unpaid.length === 1 ? "" : "s")) +
      A.kpi("Overdue", "KD " + money(A.sum(od, function (v) { return v.total || 0; })), "", od.length + " past the due date", od.length > 0) +
      A.kpi("Received", "KD " + money(A.sum(paidM, function (v) { return v.paidAmount || v.total || 0; })), "", A.monthLabel(month)) + "</div>";
    var by = {};
    unpaid.forEach(function (v) { var k = v.company || "?"; by[k] = by[k] || { n: 0, kd: 0, od: 0 }; by[k].n++; by[k].kd += v.total || 0; if (overdue(v)) by[k].od += v.total || 0; });
    var names = Object.keys(by).sort(function (a, b) { return by[b].kd - by[a].kd; });
    if (names.length) h += '<div class="section-title"><h2>Who owes money</h2></div><div class="card flush table-wrap"><table><thead><tr><th>Customer</th><th class="r">Invoices</th><th class="r">Unpaid KD</th><th class="r">Overdue KD</th></tr></thead><tbody>' +
      names.map(function (k) { return "<tr><td><b>" + e(k) + '</b></td><td class="r">' + by[k].n + '</td><td class="r">' + money(by[k].kd) + '</td><td class="r">' + (by[k].od ? '<b class="warnline">' + money(by[k].od) + "</b>" : "—") + "</td></tr>"; }).join("") + "</tbody></table></div>";
    var all = Q.invs.slice().sort(function (a, b) { return (b.no || "").localeCompare(a.no || ""); });
    h += '<div class="section-title"><h2>Unpaid</h2></div>' + (unpaid.length ? '<div class="card flush list">' + unpaid.sort(function (a, b) { return (a.dueDate || "").localeCompare(b.dueDate || ""); }).map(function (v) { return invRow(v, true); }).join("") + "</div>" : '<div class="card empty"><b>Everything is paid</b></div>') +
      '<div class="section-title"><h2>All invoices</h2></div>' + (all.length ? '<div class="card flush list">' + all.slice(0, 60).map(function (v) { return invRow(v, true); }).join("") + "</div>" +
        '<div class="btn-row" style="margin-top:14px"><button class="btn" data-qa="inv-csv">Excel (CSV)</button></div>' : '<div class="card empty"><b>No invoices yet</b>Open a confirmed job and tap + Invoice.</div>');
    return h;
  }
  function invCsv() {
    var rows = [["Invoice", "Date", "Month", "Customer", "Job order", "Total KD", "Status", "Due date", "Paid date", "Paid KD", "Payment ref."]];
    Q.invs.slice().sort(function (a, b) { return (a.no || "").localeCompare(b.no || ""); }).forEach(function (v) {
      rows.push([v.no, v.date, v.month, v.company, v.jobNo, money(v.total), (IST[v.status] || [v.status])[0], v.dueDate, v.paidDate || "", v.paidAmount ? money(v.paidAmount) : "", v.paidRef || ""]);
    });
    A.saveFile(new Blob(["﻿" + rows.map(A.csvLine).join("\r\n")], { type: "text/csv" }), "Invoices " + A.today() + ".csv");
  }

  // ------------------------------------------------------------------ registration

  window.EZSales = {
    /** 8.9.250 usual goods for the customer's own request form: food | chilled | frozen | general */
    items: function (k) { return k === "general" ? GENERAL : ITEMS[k] || []; },
    docs: DOCS, perTxt: perTxt, signedPdf: function (get, i) { A = window.EZApp; return signedPdf(get, i); },
    /** 8.9.136 business dashboard: inquiries and jobs won in a month */
    biz: function (ym) {
      if (!Q.loaded) return null;
      var won = Q.list.filter(function (x) { return x.status === "won" && String(x.jobDate || "").slice(0, 7) === ym; });
      return { open: Q.list.filter(isOpen).length, due: Q.list.filter(due).length,
        newN: Q.list.filter(function (x) { return String(x.date || "").slice(0, 7) === ym; }).length,
        sent: Q.list.filter(function (x) { return String(x.sentDate || "").slice(0, 7) === ym; }).length,
        won: won.length, wonKD: Math.round(A.sum(won, function (x) { return Number(x.monthly) || 0; }) * 1000) / 1000 };
    },
    prefill: function (p) { Q.prefill = p; },
    /** storage charges → a new invoice for the warehouse customer (linked to their open job order when there is exactly one) */
    storageInvoice: function (d) {
      var c = d.customer, jobs = Q.list.filter(function (x) { return x.jobNo && x.customerId === c.id && x.jobStatus !== "cancelled" && x.jobStatus !== "completed"; });
      var j = jobs.length === 1 ? jobs[0] : null, key = j ? j.id : "c-" + c.id;
      Q.invPf = { key: key, from: d.from, to: d.to, lines: d.lines, storage: d.storage,
        job: j || { id: "", jobNo: "", customerId: c.id, company: c.name, contact: c.contact || "", phone: c.phone || "", email: c.email || "", area: c.address || "" } };
      location.hash = "#/sales/inv/new/" + key;
    },
    /** one touch: makes the storage invoice straight away (no form); an invoice for the same customer, days and format is opened instead */
    createStorage: function (d) {
      var c = d.customer, u = user(), mode = d.storage.mode;
      var dup = Q.invs.filter(function (k) { return k.status !== "cancelled" && k.kind === "storage" && k.customerId === c.id && k.from === d.from && k.to === d.to && (k.storage || {}).mode === mode; })[0];
      if (dup) return Promise.resolve({ id: dup.id, no: dup.no, dup: true });
      var jobs = Q.list.filter(function (x) { return x.jobNo && x.customerId === c.id && x.jobStatus !== "cancelled" && x.jobStatus !== "completed"; }), j = jobs.length === 1 ? jobs[0] : null;
      var lines = d.lines.map(function (l) { return { desc: l.desc, qty: l.qty, unit: l.unit, rate: l.rate, amount: Math.round((Number(l.qty) || 0) * (Number(l.rate) || 0) * 1000) / 1000 }; });
      var v = { month: d.from.slice(0, 7), date: A.today(), from: d.from, to: d.to, dueDate: addDays(A.today(), payDays()), lines: lines, notes: "", updatedAt: now(),
        total: Math.round(A.sum(lines, function (l) { return l.amount; }) * 1000) / 1000, kind: "storage", storage: d.storage,
        jobId: j ? j.id : "", jobNo: j ? j.jobNo : "", customerId: c.id, company: j ? j.company : c.name, contact: (j && j.contact) || c.contact || "", phone: (j && j.phone) || c.phone || "",
        email: (j && j.email) || c.email || "", address: (j && j.area) || c.address || "", status: "unpaid", createdBy: u.name, createdByUid: u.uid, createdAt: now(),
        history: [{ what: "Invoice made (" + (mode === "month" ? "monthly" : "weekly") + " storage)", by: u.name, at: now() }] };
      var r = db().collection("invoices").doc(), year = v.date.slice(0, 4);
      return A.S.nextNo("salescounters", "inv-" + year, "INV", year, r, v).then(function () { return { id: r.id, no: v.no }; });
    },
    storageInvoices: function () { return Q.invs.filter(function (v) { return v.kind === "storage"; }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); }); },
    invoicesFor: function (cid) { return Q.invs.filter(function (v) { return v.customerId === cid; }).sort(function (a, b) { return String(b.from || b.month || "").localeCompare(String(a.from || a.month || "")); }); }
  };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: {
      sales: function (parts) {
        A = window.EZApp;
        if (!canSales()) return '<div class="card empty"><b>Inquiries are for managers and sales staff</b>Ask the admin to tick "Sales / inquiries" for you on the People page.</div>';
        if (parts[1] === "new") return viewForm(null);
        if (parts[1] === "edit") return viewForm(parts[2]);
        if (parts[1] === "i") return viewOne(parts[2]);
        if (parts[1] === "inv") return parts[2] === "new" ? invForm(parts[3], null) : parts[2] === "edit" ? invForm(null, parts[3]) : viewInv(parts[2]);
        return viewList();
      }
    },
    menu: function () {
      A = window.EZApp;
      if (!canSales()) return [];
      var d = Q.list.filter(due).length;
      return [{ href: "#/sales", label: "Inquiries & jobs", icon: A.ICON.office || A.ICON.list, note: "Customer inquiries, proposals, follow-ups, job orders", badge: d || "" }];
    },
    banners: function () {
      A = window.EZApp;
      if (!canSales()) return "";
      var d = Q.list.filter(function (x) { return due(x) && (x.ownerUid === user().uid || ["manager", "admin"].indexOf(user().role) >= 0); });
      var od = ["manager", "admin"].indexOf(user().role) >= 0 ? Q.invs.filter(overdue) : [];
      return (d.length ? '<a class="banner info banner-link" href="#/sales">📞 ' + A.plural(d.length, "customer follow-up") + " due today →</a>" : "") +
        (od.length ? '<a class="banner warn banner-link" href="#/sales" data-qa="tab" data-v="inv">💰 ' + A.plural(od.length, "invoice") + " overdue: KD " + money(A.sum(od, function (v) { return v.total || 0; })) + " →</a>" : "");
    },
    notify: function () {
      A = window.EZApp;
      if (!canSales()) return {};
      var d = Q.list.filter(function (x) { return due(x) && (x.ownerUid === user().uid || ["manager", "admin"].indexOf(user().role) >= 0); }).length;
      var od = ["manager", "admin"].indexOf(user().role) >= 0 ? Q.invs.filter(overdue).length : 0;
      var todo = d ? [{ n: d, text: d > 1 ? "customer follow-ups due" : "customer follow-up due", href: "#/sales" }] : [];
      if (od) todo.push({ n: od, text: od > 1 ? "invoices overdue" : "invoice overdue", href: "#/sales" });
      return { todo: todo, events: [] };
    },
    afterRender: function () {
      A = window.EZApp;
      if (document.getElementById("q-form")) recalc();
      var invf = document.getElementById("inv-form");
      if (invf) { invf.setAttribute("data-month", invf.month.value); invRecalc(); }
      if (/^#\/sales\/inv\//.test(location.hash)) loadArt().then(function () { ART.done = true; });
      if (/^#\/sales\/i\//.test(location.hash)) {
        loadArt().then(function () { ART.done = true; });
        var jx = find(location.hash.split("/")[3]);
        if (jx && jx.status === "won") loadMoves(jx.id);
      }
    },
    holdRefresh: function (hash) { return /^#\/sales\/(new|edit|inv\/new|inv\/edit)\b/.test(hash); },
    subscribe: function (st, add) {
      A = window.EZApp;
      Q.list = [];
      Q.loaded = false;
      if (!canSales()) return;
      add(db().collection("inquiries").onSnapshot(function (s) {
        Q.list = s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
        Q.loaded = true;
        A.refresh();
      }, function () { Q.loaded = true; A.refresh(); }));
      add(db().collection("salesconfig").doc("main").onSnapshot(function (s) { Q.cfg = s.exists ? s.data() : null; }, function () {}));
      add(db().collection("invoices").onSnapshot(function (s) { Q.invs = s.docs.map(function (d) { var v = d.data(); v.id = d.id; return v; }); A.refresh(); }, function () {}));
      add(db().collection("customers").onSnapshot(function (s) { Q.customers = s.docs.map(function (d) { var c = d.data(); c.id = d.id; return c; }); }, function () {}));
    }
  });
})();

/* 8.9.111: full refresh of the app files on every phone */
