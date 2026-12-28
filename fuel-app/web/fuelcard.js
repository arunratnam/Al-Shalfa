/*
 * 8.9.122 Fuel cards (Oula prepaid cards; owner: "from January every vehicle gets a fuel card, 15 KD now, later 35–40 KD; we recharge when it gets low;
 * each car has its card number; some cards go to the driver – whoever uses a personal vehicle").
 *
 * fuelcards/{id}  {no (card number), last4, kind "veh" | "driver", vehicleId, plate, vname, holderUid, holderName, load (KD per recharge),
 *                  active, note, lowSent, lowAt, at, by, byUid, updatedAt}                    office adds / changes; everyone active reads
 * fueltx/{id}     kind "top": a recharge {cardId, date, amount, method, ref, note, photoIds (vphotos), by, byUid, at}       office records
 *                 kind "bill": id b_<billId>, a copy of a fuel bill paid with the card {cardId, billId, amount, date, ownerUid, driverName,
 *                 plate, odometer, station, at} – written by the driver's app when the bill is saved (and kept right by office apps)
 * settings/fuelcard {low}  low-balance alert in KD (default 5, admins change it)
 *
 * Balance = recharges − card bills. The office counts the bills themselves (st.allBills, the source); others count the bill copies.
 * A fuel bill paid with the card (bills.payBy "card", cardId, cardLast4) never goes into a claim; the driver still adds the photo and odometer.
 */
(function () {
  "use strict";

  var A;
  var F = { cards: [], tx: [], cl: false, tl: false, err: "", low: 5, unsub: [], tab: "cards", fix: 0 };
  var LOW_DEF = 5;
  var METHODS = ["Cash", "Link paid", "WAMD transfer", "Bank transfer", "Company card"];

  function e(s) { return A.esc(s); }
  function me() { return A.st.user || {}; }
  function db() { return A.S.db(); }
  function live() { var u = A && A.st.user; return !!(u && u.uid && !u.pending && u.active !== false && A.S && A.S.db); }
  function off() { return !!(A && A.isOffice()); }
  function num(x) { return Number(x) || 0; }
  function r3(x) { return Math.round(num(x) * 1000) / 1000; }
  function kd3(x) { return r3(x).toFixed(3); }
  function listOf(s) { return s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }); }
  function last4(no) { var d = String(no || "").replace(/\D/g, ""); return d.slice(-4); }
  /** the end of the card number as printed ("1234-567"), to tell cards apart */
  function tail(no) { var g = String(no || "").trim().split(/[-\s]+/).filter(Boolean); return g.length >= 2 ? g.slice(-2).join("-") : last4(no); }
  function back(h, l) { return '<a class="link back-link" href="' + h + '">← ' + l + "</a>"; }
  function errText(er) {
    if (er && /permission/i.test((er.code || "") + " " + (er.message || ""))) return "Firebase refused this. The new Firebase rules may not be published yet – run EZ-server-update.bat.";
    return (A.S.friendly ? A.S.friendly(er).message : (er && er.message) || "Something went wrong");
  }

  /* ---------- data ---------- */
  function unsubAll() { F.unsub.forEach(function (f) { try { f(); } catch (x) {} }); F.unsub = []; }
  function start() {
    unsubAll();
    F.cards = []; F.tx = []; F.cl = F.tl = false; F.err = "";
    if (!live()) return;
    F.unsub.push(db().collection("fuelcards").onSnapshot(function (s) { F.cards = listOf(s); F.cl = true; later(); A.refresh(); },
      function (x) { F.cl = true; F.err = errText(x); A.refresh(); }));
    F.unsub.push(db().collection("fueltx").onSnapshot(function (s) { F.tx = listOf(s); F.tl = true; later(); A.refresh(); },
      function (x) { F.tl = true; F.err = errText(x); A.refresh(); }));
    F.unsub.push(db().collection("settings").doc("fuelcard").onSnapshot(function (d) { var v = d.exists ? Number(d.data().low) : NaN; F.low = v >= 0 ? v : LOW_DEF; A.refresh(); }, function () {}));
  }
  function loaded() { return F.cl && F.tl; }
  function cardById(id) { return F.cards.filter(function (c) { return c.id === id; })[0] || null; }
  function activeCards() { return F.cards.filter(function (c) { return c.active !== false; }); }
  function cardOfVeh(vid) { return vid ? activeCards().filter(function (c) { return c.kind !== "driver" && c.vehicleId === vid; })[0] || null : null; }
  function cardsOfHolder(uid) { return activeCards().filter(function (c) { return c.kind === "driver" && c.holderUid === uid; }); }
  function tops(c) { return F.tx.filter(function (t) { return t.kind === "top" && t.cardId === c.id; }); }
  /** the card's bills: office from the bills themselves, others from the copies */
  function billsOf(c) {
    if (off() && A.st.allBills && A.st.allBills.length) {
      return A.st.allBills.filter(function (b) { return b.payBy === "card" && b.cardId === c.id; }).map(function (b) {
        return { billId: b.id, amount: num(b.amount), date: b.date, driverName: b.driverName || "", ownerUid: b.ownerUid, plate: b.vehiclePlate || "", odometer: b.odometer, station: b.station || "", litres: b.litres };
      });
    }
    return F.tx.filter(function (t) { return t.kind === "bill" && t.cardId === c.id; });
  }
  function topSum(c, upto) { return tops(c).filter(function (t) { return !upto || (t.date || "") <= upto; }).reduce(function (s, t) { return s + num(t.amount); }, 0); }
  function usedSum(c, upto) { return billsOf(c).filter(function (t) { return !upto || (t.date || "") <= upto; }).reduce(function (s, t) { return s + num(t.amount); }, 0); }
  function bal(c) { return r3(topSum(c) - usedSum(c)); }
  // 8.9.124 (owner: card given with money on it, no recharge recorded → "−5.000 KD, no balance showing"): opening balance
  var OPEN = "Opening balance";
  function noBal(c) { return !tops(c).length; }
  function firstBillDate(c) { return billsOf(c).map(function (b) { return b.date || ""; }).filter(Boolean).sort()[0] || ""; }
  function isLow(c) { return tops(c).length > 0 && bal(c) <= F.low; }
  function nameOf(c) {
    if (c.kind === "driver") return "👤 " + (c.holderName || "Driver") + " · own car";
    var v = window.EZVeh ? EZVeh.find(c.vehicleId) : null;
    return "🚚 " + ((v && v.plate) || c.plate || "") + ((v && (v.model || v.type)) || c.vname ? " · " + ((v && (v.model || v.type)) || c.vname) : "");
  }
  function shortName(c) { return c.kind === "driver" ? (c.holderName || "Driver") + " (own car)" : (c.plate || ""); }
  /** cards a bill may be paid with: the company vehicle's card, and the cards I hold */
  function optionsFor(vehicleId, uid) {
    var o = [], vc = cardOfVeh(vehicleId);
    if (vc) o.push(vc);
    cardsOfHolder(uid || me().uid).forEach(function (c) { if (o.indexOf(c) < 0) o.push(c); });
    return o.map(function (c) { return { id: c.id, last4: tail(c.no), name: shortName(c), bal: bal(c), low: isLow(c), hasTop: tops(c).length > 0 }; });
  }

  /* ---------- bill copies (the driver's app; office apps keep them right) ---------- */
  function txOf(b) {
    return { kind: "bill", cardId: b.cardId, billId: b.id, amount: r3(b.amount), date: b.date || "", ownerUid: b.ownerUid || me().uid, driverName: b.driverName || me().name || "",
      plate: b.vehiclePlate || "", odometer: num(b.odometer), station: b.station || "", litres: num(b.litres), at: Date.now() };
  }
  function syncBill(b, wasCard) {
    A = window.EZApp;
    if (!live() || !b || !b.id) return Promise.resolve();
    var ref = db().collection("fueltx").doc("b_" + b.id);
    if (b.payBy === "card" && b.cardId) return ref.set(txOf(b)).catch(function () {});
    if (wasCard || F.tx.some(function (t) { return t.id === "b_" + b.id; })) return ref.delete().catch(function () {});
    return Promise.resolve();
  }
  function dropBill(b) {
    A = window.EZApp;
    if (!live() || !b || !b.id || b.payBy !== "card") return Promise.resolve();
    return db().collection("fueltx").doc("b_" + b.id).delete().catch(function () {});
  }
  var timer = null;
  function later() { clearTimeout(timer); timer = setTimeout(function () { reconcile(); autoOpen(); remindLow(); }, 5000); }
  /** 8.9.125 (owner: "opening balance is not added by the driver – management adds it; I already gave each card 15 KD"): the management app
   *  records the card's "Recharge amount" as its opening balance once, for every card with no recharge yet (doc o_<cardId>, so never twice) */
  var opened = {};
  function autoOpen() {
    if (!live() || !loaded() || !(A.canPeople() || A.isAdmin())) return;
    F.cards.forEach(function (c) {
      if (opened[c.id] || tops(c).length || !(num(c.load) > 0)) return;
      opened[c.id] = true;
      var fb = firstBillDate(c), cd = num(c.at) > 1e9 ? A.dateOf(num(c.at)) : "", d = [fb, cd, A.today()].filter(Boolean).sort()[0];
      var ref = db().collection("fueltx").doc("o_" + c.id);
      ref.get().then(function (x) {
        if (x.exists) return;
        return ref.set({ kind: "top", cardId: c.id, cardNo: c.no || "", last4: c.last4 || last4(c.no), plate: c.plate || "", holderName: c.holderName || "", forName: shortName(c),
          date: d, amount: r3(c.load), method: OPEN, ref: "", note: "Money on the card when it was given (recharge amount on the card)", photoIds: [], auto: true, by: me().name || "", byUid: me().uid, at: Date.now() });
      }).catch(function () { opened[c.id] = false; });
    });
  }
  /** office apps: every card bill has its copy, with the same amount / date / card; copies without a bill go */
  function reconcile() {
    if (!live() || !off() || !loaded() || !A.st.allBills || !A.st.allBills.length) return;
    var byId = {};
    A.st.allBills.forEach(function (b) { byId[b.id] = b; });
    var tx = {};
    F.tx.forEach(function (t) { if (t.kind === "bill") tx[t.id] = t; });
    A.st.allBills.forEach(function (b) {
      if (b.payBy !== "card" || !b.cardId) return;
      var t = tx["b_" + b.id];
      if (!t || t.cardId !== b.cardId || r3(t.amount) !== r3(b.amount) || t.date !== b.date || num(t.odometer) !== num(b.odometer))
        db().collection("fueltx").doc("b_" + b.id).set(txOf(b)).catch(function () {});
    });
    Object.keys(tx).forEach(function (id) {
      var t = tx[id], b = byId[t.billId];
      if ((!b || b.payBy !== "card") && Date.now() - num(t.at) > 10 * 60000) db().collection("fueltx").doc(id).delete().catch(function () {});
    });
  }
  /** low balance: one pop-up per card for each recharge (any app may send it; the card keeps lowSent) */
  function remindLow() {
    if (!live() || !loaded()) return;
    activeCards().forEach(function (c) { checkLow(c); });
  }
  function checkLow(c) {
    if (!c || !isLow(c)) return Promise.resolve();
    var tag = String(tops(c).length);
    if (c.lowSent === tag) return Promise.resolve();
    if (!off() && !(c.kind === "driver" ? c.holderUid === me().uid : true)) return Promise.resolve();
    var ref = db().collection("fuelcards").doc(c.id), b = bal(c);
    return db().runTransaction(function (tr) {
      return tr.get(ref).then(function (d) {
        if (!d.exists || d.data().lowSent === tag) throw new Error("done");
        tr.update(ref, { lowSent: tag, lowAt: Date.now() });
      });
    }).then(function () {
      var item = { title: "💳 Fuel card low: " + shortName(c), body: "Card …" + tail(c.no) + " has " + kd3(b) + " KD left. Please recharge it.", href: "#/fc/c/" + c.id, prio: "high" };
      var to = c.kind === "driver" ? c.holderUid : (window.EZVeh && EZVeh.find(c.vehicleId) || {}).assignedUid;
      A.ping(["_managers"].concat(to ? [to] : []), item);
    }).catch(function () {});
  }

  /* ---------- views ---------- */
  function balPill(c) {
    var b = bal(c);
    if (!tops(c).length) return '<span class="status warn">⚠ Balance not set</span>';
    return '<span class="status ' + (b < 0 ? "bad" : isLow(c) ? "bad" : b <= F.low * 2 ? "warn" : "good") + '">' + (isLow(c) ? "⚠ " : "") + kd3(b) + " KD</span>";
  }
  function meter(c) {
    var b = Math.max(0, bal(c)), full = Math.max(num(c.load), b, 1), p = Math.min(100, Math.round(b / full * 100));
    return '<div class="fc-bar' + (isLow(c) ? " low" : "") + '"><i style="width:' + p + '%"></i></div>';
  }
  /* 8.9.122 (owner: "make that picture I send the card, attractive graphics, animated tracking"): the card itself (the photo, its number
     taken out – each card's own number is drawn on it) + a fuel gauge whose needle swings to the balance. Animations play once per card. */
  var PLAYED = {};
  function playOnce(key) { if (PLAYED[key]) return ""; PLAYED[key] = 1; return " play"; }
  function level(c) { var full = Math.max(num(c.load), 1); return Math.max(0, Math.min(1, bal(c) / full)); }
  function gauge(c, size) {
    var lv = tops(c).length ? level(c) : 0, ang = -90 + lv * 180, low = isLow(c);
    return '<span class="fcg' + (low ? " low" : "") + playOnce("g" + c.id + size) + '" style="--a:' + ang.toFixed(1) + 'deg"><svg viewBox="0 0 120 70" aria-hidden="true">' +
      '<defs><linearGradient id="fcgr" x1="0" x2="1"><stop offset="0" stop-color="#e53935"/><stop offset=".45" stop-color="#fbc02d"/><stop offset="1" stop-color="#43a047"/></linearGradient></defs>' +
      '<path d="M12 62 A48 48 0 0 1 108 62" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="10" stroke-linecap="round"/>' +
      '<path class="fcg-arc" d="M12 62 A48 48 0 0 1 108 62" fill="none" stroke="url(#fcgr)" stroke-width="10" stroke-linecap="round" pathLength="100" style="stroke-dasharray:' + (lv * 100).toFixed(1) + ' 100"/>' +
      '<text x="10" y="69" font-size="9" fill="currentColor" opacity=".8">E</text><text x="104" y="69" font-size="9" fill="currentColor" opacity=".8">F</text>' +
      '<g class="fcg-n"><line x1="60" y1="62" x2="60" y2="22" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="60" cy="62" r="5" fill="currentColor"/></g></svg></span>';
  }
  function cardVis(c, big) {
    var no = String(c.no || "").replace(/\s+/g, " "), b = bal(c);
    return '<div class="fcv' + (big ? " big" : "") + (isLow(c) ? " low" : "") + (c.active === false ? " off" : "") + playOnce("v" + c.id + (big ? "b" : "")) + '"><div class="fcv-in">' +
      '<span class="fcv-shine"></span>' +
      '<span class="fcv-bal">' + (tops(c).length ? "KD " + kd3(b) : "Balance not set") + "</span>" +
      '<span class="fcv-band"><span class="fcv-no">' + e(big ? no : "•••• " + tail(no).split("-").pop()) + '</span><span class="fcv-who">' + e(c.kind === "driver" ? "👤 " + (c.holderName || "") + " · own car" : "🚚 " + (c.plate || "")) + "</span></span>" +
      "</div></div>";
  }
  /** Fuel tab tile (office) */
  function tile() {
    A = window.EZApp;
    if (!off() || !live()) return "";
    var cs = activeCards(), low = cs.filter(isLow), tot = cs.reduce(function (s, c) { return s + bal(c); }, 0);
    return '<a class="card rn-exp fc-tile' + (low.length ? " over" : "") + '" href="#/fc"><span class="rn-exp-i">💳</span><span class="rn-exp-t"><b>Fuel cards</b><small>' +
      (!loaded() ? "Loading…" : cs.length ? cs.length + " card" + (cs.length === 1 ? "" : "s") + " · balance " + kd3(tot) + " KD" : "Add each vehicle's fuel card") + "</small>" +
      (low.length ? "<em>⚠ " + low.length + " low – recharge</em>" : "") + '</span><span class="rn-exp-a">›</span></a>';
  }
  function cardRow(c) {
    return '<a class="item fc-row' + (isLow(c) ? " low" : "") + '" href="#/fc/c/' + e(c.id) + '">' + cardVis(c, false) + '<div class="main"><b>' + e(nameOf(c)) + "</b><span>Card " + e(c.no || "") +
      (num(c.load) ? " · recharge " + kd3(c.load) + " KD" : "") + "</span>" + meter(c) + '</div><div class="side">' + balPill(c) +
      (off() ? '<button type="button" class="btn small" data-fc="top" data-id="' + e(c.id) + '">' + (noBal(c) ? "🏁 Opening balance" : "+ Recharge") + '</button>' : "") + "</div></a>";
  }
  function view() {
    if (!live()) return back("#/claims", "Fuel") + '<div class="card empty"><b>Fuel cards</b>Needs the online app.</div>';
    var h = back(off() ? "#/claims" : "#/home", off() ? "Fuel" : "Home") + '<div class="spread"><h1>💳 Fuel cards</h1>' +
      (off() ? '<span class="row"><button class="btn small" data-fc="req">📄 Request payment</button><button class="btn small" data-fc="xls">⬇ Excel</button>' + (A.isAdmin() ? '<button class="btn small" data-fc="set">⚙ Low alert</button>' : "") + '<button class="btn small primary" data-fc="add">+ Add card</button></span>' : "") + "</div>" +
      '<p class="sub">Each company vehicle has its own fuel card; staff who use their own car can have a card too. The office records every recharge; drivers add every fuel bill (photo + odometer) and choose "Fuel card". Low alert at ' + kd3(F.low) + " KD or less.</p>";
    if (F.err) h += '<div class="banner bad">' + e(F.err) + "</div>";
    if (!loaded()) return h + '<div class="card empty">Loading…</div>';
    var cs = off() ? F.cards.slice() : F.cards.filter(function (c) { return c.active !== false && (c.holderUid === me().uid || optionsFor((window.EZVeh && EZVeh.mine() || {}).id, me().uid).some(function (o) { return o.id === c.id; })); });
    if (!cs.length) return h + '<div class="card empty"><b>No fuel cards yet</b>' + (off() ? 'Tap "+ Add card" for each vehicle.' : "The office hasn't given you a card yet.") + "</div>";
    if (off()) {
      var ym = A.today().slice(0, 7), act = cs.filter(function (c) { return c.active !== false; });
      var topM = F.tx.filter(function (t) { return t.kind === "top" && (t.date || "").slice(0, 7) === ym; }).reduce(function (s, t) { return s + num(t.amount); }, 0);
      var useM = act.reduce(function (s, c) { return s + billsOf(c).filter(function (b) { return (b.date || "").slice(0, 7) === ym; }).reduce(function (a, b) { return a + num(b.amount); }, 0); }, 0);
      h += '<div class="kpis">' + A.kpi("Cards", act.length, "", act.filter(isLow).length + " low") + A.kpi("Balance on cards", kd3(act.reduce(function (s, c) { return s + bal(c); }, 0)), "KD", "") +
        A.kpi("Recharged this month", kd3(topM), "KD", A.monthLabel(ym)) + A.kpi("Used this month", kd3(useM), "KD", "fuel bills paid by card") + "</div>";
    }
    var sorted = cs.sort(function (a, b) { return (a.active === false) - (b.active === false) || (isLow(b) - isLow(a)) || shortName(a).localeCompare(shortName(b)); });
    h += '<div class="card flush list" style="margin-top:12px">' + sorted.filter(function (c) { return c.active !== false; }).map(cardRow).join("") + "</div>";
    var gone = sorted.filter(function (c) { return c.active === false; });
    if (gone.length) h += '<div class="section-title"><h2>Not in use</h2></div><div class="card flush list">' + gone.map(cardRow).join("") + "</div>";
    return h;
  }
  function monthsOf(c) {
    var out = [], now = A.today().slice(0, 7);
    A.lastMonths(6).forEach(function (ym) {
      var y = +ym.slice(0, 4), m = +ym.slice(5, 7), pm = m === 1 ? (y - 1) + "-12" : y + "-" + ("0" + (m - 1)).slice(-2);
      var endPrev = pm + "-31", end = ym + "-31";
      var open = topSum(c, endPrev) - usedSum(c, endPrev), top = topSum(c, end) - topSum(c, endPrev), used = usedSum(c, end) - usedSum(c, endPrev);
      if (top || used || open) out.push({ ym: ym, open: r3(open), top: r3(top), used: r3(used), close: r3(open + top - used), now: ym === now });
    });
    return out;
  }
  function viewCard(id) {
    var c = cardById(id);
    var h = back("#/fc", "Fuel cards");
    if (!loaded()) return h + '<div class="card empty">Loading…</div>';
    if (!c) return h + '<div class="card empty"><b>Card not found</b></div>';
    var b = bal(c), low = isLow(c);
    h += '<div class="fc-hero' + (low ? " low" : noBal(c) ? " nobal" : "") + '">' + cardVis(c, true) +
      '<div class="fc-bal">' + gauge(c, "b") + '<small>Balance · ' + e(nameOf(c)) + '</small><b class="fc-count" data-to="' + b + '">' + kd3(b) + ' <i>KD</i></b><span>' + (tops(c).length ? (low ? "⚠ Low – please recharge" : "Recharged " + tops(c).length + " time" + (tops(c).length === 1 ? "" : "s")) : "⚠ Balance not set – the money on the card was not recorded" + (usedSum(c) ? " (used " + kd3(usedSum(c)) + " KD so far)" : "")) + "</span>" + meter(c) + "</div></div>";
    if (c.active === false) h += '<div class="banner warn">This card is not in use any more.</div>';
    if (noBal(c)) h += '<div class="banner warn">💳 This card was given with money on it, but the office has not recorded it yet. ' + (off() ? 'Tap <b>🏁 Opening balance</b> and type the KD that was on the card when it was given (e.g. 15).' : "Management records the money on your card – the balance shows here by itself.") + "</div>";
    if (off()) h += '<div class="btn-row" style="margin:10px 0"><button class="btn primary" data-fc="top" data-id="' + e(c.id) + '">' + (noBal(c) ? "🏁 Opening balance" : "+ Recharge") + '</button><button class="btn" data-fc="edit" data-id="' + e(c.id) + '">✏️ Edit card</button></div>';
    var ms = monthsOf(c);
    if (ms.length) h += '<div class="section-title"><h2>By month</h2></div><div class="card flush table-wrap"><table><thead><tr><th>Month</th><th class="r">Opening</th><th class="r">Recharged</th><th class="r">Used</th><th class="r">Closing</th></tr></thead><tbody>' +
      ms.map(function (m) { return "<tr><td>" + e(A.monthLabel(m.ym)) + '</td><td class="r">' + kd3(m.open) + '</td><td class="r">+' + kd3(m.top) + '</td><td class="r">−' + kd3(m.used) + '</td><td class="r"><b>' + kd3(m.close) + "</b></td></tr>"; }).join("") + "</tbody></table></div>";
    var hist = tops(c).map(function (t) { return { t: t, top: true, date: t.date || "", at: num(t.at) }; })
      .concat(billsOf(c).map(function (x) { return { t: x, top: false, date: x.date || "", at: num(x.at) }; }))
      .sort(function (x, y) { return y.date.localeCompare(x.date) || y.at - x.at; });
    h += '<div class="section-title"><h2>History</h2></div>';
    h += hist.length ? '<div class="card flush list">' + hist.slice(0, 200).map(function (x) {
      var t = x.t;
      if (x.top) return '<div class="item fc-h top"><div class="main"><b>' + (t.method === OPEN ? "🏁 Opening balance" : "＋ Recharge") + '</b><span>' + e(A.fmtDate(t.date)) + (t.method ? " · " + e(t.method) : "") + (t.ref ? " · " + e(t.ref) : "") + " · by " + e(t.by || "") + (t.note ? " · " + e(t.note) : "") + "</span>" +
        ((t.photoIds || []).length && off() ? '<button type="button" class="link" data-fc="ph" data-id="' + e(t.id) + '">📷 Receipt (' + t.photoIds.length + ")</button>" : "") + '</div><div class="side"><span class="amt fc-plus">+' + kd3(t.amount) + " KD</span>" +
        (A.isAdmin() ? '<button type="button" class="link" data-fc="deltop" data-id="' + e(t.id) + '">Delete</button>' : "") + "</div></div>";
      return '<div class="item fc-h"><div class="main"><b>⛽ ' + e(t.station || "Fuel") + "</b><span>" + e(A.fmtDate(t.date)) + " · " + e(t.driverName || "") + (t.plate ? " · " + e(t.plate) : "") + (num(t.odometer) ? " · " + num(t.odometer).toLocaleString() + " km" : "") + "</span></div>" +
        '<div class="side"><span class="amt">−' + kd3(t.amount) + " KD</span></div></div>";
    }).join("") + "</div>" : '<div class="card empty">Nothing yet.</div>';
    return h;
  }

  /* ---------- sheets ---------- */
  function editSheet(c) {
    var isNew = !c;
    c = c || { kind: "veh", load: 15, active: true };
    var vehs = window.EZVeh ? EZVeh.list() : [];
    var people = (A.st.users || []).filter(function (u) { return u.active !== false && !u.pending && A.hasFuel(u); }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
    var h = "<h2>" + (isNew ? "Add fuel card" : "Edit fuel card") + '</h2><form class="stack" id="fc-f">' +
      A.field("no", "Card number", "text", c.no || "", 'required autocomplete="off" inputmode="numeric" placeholder="the number printed on the card"') +
      '<div class="field"><label>Card is for</label><div class="chips"><button type="button" class="chip' + (c.kind !== "driver" ? " on" : "") + '" data-k="veh">🚚 Company vehicle</button><button type="button" class="chip' + (c.kind === "driver" ? " on" : "") + '" data-k="driver">👤 Driver (own car)</button></div></div>' +
      '<div class="field" id="fc-veh"><label for="f-veh">Vehicle</label><select id="f-veh"><option value="">Choose…</option>' + vehs.map(function (v) { return '<option value="' + e(v.id) + '"' + (v.id === c.vehicleId ? " selected" : "") + ">" + e(v.plate + (v.model || v.type ? " · " + (v.model || v.type) : "")) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field" id="fc-drv"><label for="f-drv">Driver</label><select id="f-drv"><option value="">Choose…</option>' + people.map(function (u) { return '<option value="' + e(u.uid) + '"' + (u.uid === c.holderUid ? " selected" : "") + ">" + e(u.name || u.email || "") + "</option>"; }).join("") + "</select></div>" +
      A.field("load", "Money on the card / recharge amount (KD) – e.g. 15, later 35 or 40" + (isNew ? " · recorded as the opening balance" : ""), "number", c.load || "", 'inputmode="decimal" step="0.001" min="0"') +
      A.field("note", "Note (optional)", "text", c.note || "", 'autocomplete="off"') +
      (isNew ? "" : '<label class="check"><input type="checkbox" id="f-act"' + (c.active !== false ? " checked" : "") + "><span>Card in use</span></label>") +
      '<div id="fc-m" class="banner bad" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" type="submit">Save card</button></div></form>';
    A.sheet(h, function (box, close) {
      var f = box.querySelector("#fc-f"), kind = c.kind === "driver" ? "driver" : "veh", m = f.querySelector("#fc-m");
      function show() { f.querySelector("#fc-veh").hidden = kind !== "veh"; f.querySelector("#fc-drv").hidden = kind !== "driver"; f.querySelectorAll("[data-k]").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-k") === kind); }); }
      show();
      f.querySelectorAll("[data-k]").forEach(function (b) { b.addEventListener("click", function () { kind = b.getAttribute("data-k"); show(); }); });
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var no = f.querySelector("[name=no]").value.trim().replace(/\s+/g, " "), vid = f.querySelector("#f-veh").value, hu = f.querySelector("#f-drv").value;
        var load = r3(f.querySelector("[name=load]").value), act = isNew ? true : f.querySelector("#f-act").checked;
        var fail = function (t) { m.hidden = false; m.textContent = t; };
        m.hidden = true;
        if (last4(no).length < 4) return fail("Type the card number printed on the card.");
        if (kind === "veh" && !vid) return fail("Choose the vehicle.");
        if (kind === "driver" && !hu) return fail("Choose the driver.");
        var clash = F.cards.filter(function (x) { return x.id !== c.id && x.active !== false && act; });
        if (clash.some(function (x) { return x.no.replace(/\D/g, "") === no.replace(/\D/g, ""); })) return fail("This card number is already added.");
        if (kind === "veh" && clash.some(function (x) { return x.kind !== "driver" && x.vehicleId === vid; })) return fail("This vehicle already has a card in use. Untick \"Card in use\" on the old one first.");
        if (kind === "driver" && clash.some(function (x) { return x.kind === "driver" && x.holderUid === hu; })) return fail("This driver already has a card in use.");
        var v = window.EZVeh ? EZVeh.find(vid) : null, u = A.userById ? A.userById(hu) : (A.st.users || []).filter(function (x) { return x.uid === hu; })[0];
        var o = { no: no, last4: last4(no), kind: kind, vehicleId: kind === "veh" ? vid : "", plate: kind === "veh" && v ? v.plate || "" : "", vname: kind === "veh" && v ? v.model || v.type || "" : "",
          holderUid: kind === "driver" ? hu : "", holderName: kind === "driver" && u ? u.name || "" : "", load: load, note: f.querySelector("[name=note]").value.trim(), active: act, updatedAt: Date.now(), updBy: me().name || "" };
        if (isNew) Object.assign(o, { at: Date.now(), by: me().name || "", byUid: me().uid, lowSent: "" });
        var sb = f.querySelector("button[type=submit]"); sb.disabled = true;
        (isNew ? db().collection("fuelcards").add(o) : db().collection("fuelcards").doc(c.id).set(o, { merge: true }))
          .then(function () { A.toast("💳 Card saved"); close(); }).catch(function (er) { sb.disabled = false; fail(errText(er)); });
      });
    });
  }
  function topSheet(c) {
    var b = bal(c), add = [], first = noBal(c), fb = firstBillDate(c), d0 = first && fb && fb < A.today() ? fb : A.today();
    var meths = first ? [OPEN].concat(METHODS) : METHODS;
    var h = (first ? "<h2>🏁 Opening balance</h2><p class=\"sub\" style=\"margin:0 0 6px\">Type the money that was <b>on the card when it was given</b> (before any fuel bill). The app takes the bills off it by itself.</p>" : "<h2>＋ Recharge fuel card</h2>") + "<p class=\"sub\" style=\"margin:0 0 8px\">" + e(nameOf(c)) + " · card " + e(c.no || "") + "<br>Balance now <b>" + kd3(b) + " KD</b></p>" +
      '<form class="stack" id="fc-t"><div class="grid2">' + A.field("date", first ? "Date given" : "Date", "date", d0, 'max="' + A.today() + '" required') + A.field("amount", first ? "Money on the card (KD)" : "Amount (KD)", "number", num(c.load) ? kd3(c.load) : "", 'required inputmode="decimal" step="0.001" min="0.001"') + "</div>" +
      '<div class="field"><label>Paid by</label><div class="chips">' + meths.map(function (x, i) { return '<button type="button" class="chip' + (i === 0 ? " on" : "") + '" data-m="' + e(x) + '">' + e(x === OPEN ? "🏁 " + x : x) + "</button>"; }).join("") + "</div></div>" +
      A.field("ref", "Receipt / reference no. (optional)", "text", "", 'autocomplete="off"') + A.field("note", "Note (optional)", "text", "", 'autocomplete="off"') +
      '<div class="field"><label>📷 Recharge receipt (for the audit)</label><div class="rn-ph" id="fc-ph"></div><div class="row" style="gap:8px"><label class="btn small">📷 Take photo<input type="file" accept="image/*" capture="environment" data-ph hidden></label><label class="btn small">Choose<input type="file" accept="image/*" data-ph hidden></label></div></div>' +
      '<div id="fc-after" class="calc"></div><div id="fc-m" class="banner bad" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" type="submit">' + (first ? "Save opening balance" : "Save recharge") + '</button></div></form>';
    A.sheet(h, function (box, close) {
      var f = box.querySelector("#fc-t"), m = f.querySelector("#fc-m"), meth = meths[0], host = f.querySelector("#fc-ph"), amt = f.querySelector("[name=amount]");
      function after() { f.querySelector("#fc-after").innerHTML = num(amt.value) > 0 ? "New balance: <b>" + kd3(b + num(amt.value)) + " KD</b>" : ""; }
      amt.addEventListener("input", after); after();
      f.querySelectorAll("[data-m]").forEach(function (x) { x.addEventListener("click", function () { meth = x.getAttribute("data-m"); f.querySelectorAll("[data-m]").forEach(function (y) { y.classList.toggle("on", y === x); }); }); });
      function draw() { host.innerHTML = add.map(function (d, i) { return '<span class="rn-th"><img src="' + d + '" alt=""><button type="button" data-x="' + i + '">×</button></span>'; }).join(""); }
      host.addEventListener("click", function (ev) { var t = ev.target; if (t.hasAttribute("data-x")) { add.splice(Number(t.getAttribute("data-x")), 1); draw(); } });
      f.querySelectorAll("[data-ph]").forEach(function (inp) {
        inp.addEventListener("change", function () {
          var fl = inp.files && inp.files[0]; inp.value = "";
          if (fl && add.length < 2) A.compressImage(fl, 1400, 320000).then(function (d) { add.push(d); draw(); }).catch(function (er) { A.toast(er.message || "Couldn't read the photo"); });
        });
      });
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var date = f.querySelector("[name=date]").value, amount = r3(amt.value), fail = function (t) { m.hidden = false; m.textContent = t; };
        m.hidden = true;
        if (!date || date > A.today()) return fail("Choose the date (not in the future).");
        if (meth === OPEN && fb && date > fb) return fail("The opening balance must be on or before the first card bill (" + A.fmtDate(fb) + ").");
        if (!(amount > 0)) return fail("Type the amount.");
        var sb = f.querySelector("button[type=submit]"); sb.disabled = true; sb.textContent = "Saving…";
        var ids = [];
        Promise.all(add.map(function (d) { var r = db().collection("vphotos").doc(); ids.push(r.id); return r.set({ data: d, ownerUid: me().uid, createdAt: Date.now() }); })).then(function () {
          return db().collection("fueltx").add({ kind: "top", cardId: c.id, cardNo: c.no || "", last4: c.last4 || last4(c.no), plate: c.plate || "", holderName: c.holderName || "", forName: shortName(c),
            date: date, amount: amount, method: meth, ref: f.querySelector("[name=ref]").value.trim(), note: f.querySelector("[name=note]").value.trim(), photoIds: ids, by: me().name || "", byUid: me().uid, at: Date.now() });
        }).then(function () { A.toast(meth === OPEN ? "🏁 Opening balance " + kd3(amount) + " KD saved" : "💳 Recharged " + kd3(amount) + " KD"); close(); setTimeout(function () { checkLow(cardById(c.id)); }, 1500); }).catch(function (er) { sb.disabled = false; sb.textContent = "Save recharge"; fail(errText(er)); });
      });
    });
  }
  /** 8.9.214 recharge request PDF (nothing is saved; the money counts only when "+ Recharge" is recorded) */
  function reqSheet() {
    var cs = activeCards().sort(function (a, b) { return (isLow(b) - isLow(a)) || bal(a) - bal(b); }), anyLow = cs.some(isLow), to = "";
    if (!cs.length || !loaded()) { A.toast("No fuel cards yet"); return; }
    try { to = localStorage.getItem("ezstaff-fcreq-to") || ""; } catch (x) {}
    A.sheet('<h2>📄 Request payment for fuel cards</h2><p class="sub" style="margin:0 0 8px">Tick the cards and check the amounts. You get a PDF to send for approval and payment.</p><form class="stack" id="fc-r">' +
      '<div class="fcr">' + cs.map(function (c) {
        return '<div class="fcr-l"><label><input type="checkbox" data-rc="' + e(c.id) + '"' + (isLow(c) || !anyLow ? " checked" : "") + "><span><b>" + e(nameOf(c)) + "</b><small>…" + e(tail(c.no)) + " · " + (noBal(c) ? "balance not set" : kd3(bal(c)) + " KD left" + (isLow(c) ? " · ⚠ low" : "")) + '</small></span></label><input type="number" inputmode="decimal" step="0.001" min="0" data-ra aria-label="Amount KD" value="' + (num(c.load) ? kd3(c.load) : "") + '"></div>';
      }).join("") + '</div><div class="calc" id="fc-tot"></div><div class="grid2">' + A.field("to", "Submit to (optional)", "text", to, 'autocomplete="off" placeholder="e.g. Accounts"') + A.field("note", "Note (optional)", "text", "", 'autocomplete="off"') + "</div>" +
      '<div class="banner info">After the money is on the cards, tap <b>+ Recharge</b> on each card. Don’t add it again as an expense.</div>' +
      '<div id="fc-m" class="banner bad" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn" data-rg="dl">⬇ PDF</button><button type="button" class="btn primary" data-rg="sh">↗ Share PDF</button></div></form>', function (box) {
      var f = box.querySelector("#fc-r"), m = f.querySelector("#fc-m");
      function picked() {
        return [].slice.call(f.querySelectorAll(".fcr-l")).filter(function (l) { return l.querySelector("[data-rc]").checked; }).map(function (l) { return { c: cardById(l.querySelector("[data-rc]").getAttribute("data-rc")), ask: r3(l.querySelector("[data-ra]").value) }; }).filter(function (x) { return x.c; });
      }
      function tot() { var p = picked(); f.querySelector("#fc-tot").innerHTML = p.length + " card" + (p.length === 1 ? "" : "s") + " · Total <b>" + kd3(p.reduce(function (s, x) { return s + x.ask; }, 0)) + " KD</b>"; }
      f.addEventListener("input", tot); f.addEventListener("change", tot); tot();
      f.addEventListener("submit", function (ev) { ev.preventDefault(); });
      f.addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-rg]"); if (!b) return;
        var p = picked(), fail = function (t) { m.hidden = false; m.textContent = t; }, bad = p.filter(function (x) { return !(x.ask > 0); })[0];
        m.hidden = true;
        if (!p.length) return fail("Tick at least one card.");
        if (bad) return fail("Type the amount for " + shortName(bad.c) + ".");
        var to = f.querySelector("[name=to]").value.trim();
        try { localStorage.setItem("ezstaff-fcreq-to", to); } catch (x) {}
        try {
          var blob = A.P.buildFuelReq({ to: to, note: f.querySelector("[name=note]").value.trim(), by: me().name || "", today: A.today(), cards: p.map(reqCard) }, A.C).output("blob"), name = "Fuel card request " + A.today() + ".pdf";
          if (b.getAttribute("data-rg") === "sh") A.shareFile(blob, name, "Fuel card recharge request"); else A.saveFile(blob, name);
        } catch (er) { fail("Couldn't make the PDF: " + er.message); }
      });
    });
  }
  function reqCard(x) {
    var c = x.c, last = tops(c).sort(function (a, b) { return (b.date || "").localeCompare(a.date || "") || num(b.at) - num(a.at); })[0];
    var bills = billsOf(c).filter(function (b) { return !last || (b.date || "") >= last.date; }).sort(function (a, b) { return (a.date || "").localeCompare(b.date || "") || num(a.odometer) - num(b.odometer); });
    return { no: c.no || "", name: shortName(c) + (c.kind !== "driver" && c.vname ? " · " + c.vname : ""), put: topSum(c), used: usedSum(c), bal: bal(c), low: isLow(c), last: last ? last.date : "", open: !!last && last.method === OPEN, lastKd: last ? num(last.amount) : 0, ask: x.ask,
      since: r3(bills.reduce(function (s, b) { return s + num(b.amount); }, 0)), bills: bills.map(function (b) { return { date: b.date, driver: b.driverName, plate: b.plate, station: b.station, odo: num(b.odometer), litres: num(b.litres), amount: num(b.amount) }; }) };
  }
  function setSheet() {
    A.sheet('<h2>⚙ Low balance alert</h2><form class="stack" id="fc-s"><p class="sub" style="margin:0">When a card has this much or less, the driver and the managers get a pop-up and the card turns red.</p>' +
      A.field("low", "Alert at (KD)", "number", kd3(F.low), 'required inputmode="decimal" step="0.001" min="0"') +
      '<div id="fc-m" class="banner bad" hidden></div><div class="btn-row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>', function (box, close) {
      var f = box.querySelector("#fc-s");
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var v = r3(f.querySelector("[name=low]").value);
        db().collection("settings").doc("fuelcard").set({ low: v, at: Date.now(), by: me().name || "" }, { merge: true })
          .then(function () { A.toast("Low alert at " + kd3(v) + " KD"); close(); }).catch(function (er) { var m = f.querySelector("#fc-m"); m.hidden = false; m.textContent = errText(er); });
      });
    });
  }
  function photos(t) {
    var ids = t.photoIds || [];
    A.sheet('<h2 style="margin:0 0 8px">📷 Recharge receipt</h2><div class="pc-phs">' + ids.map(function (id, i) { return '<img data-i="' + i + '" alt="Receipt">'; }).join("") + '</div><div class="btn-row"><button type="button" class="btn" data-close>Close</button></div>', function (box) {
      ids.forEach(function (id, i) { db().collection("vphotos").doc(id).get().then(function (d) { var im = box.querySelector('img[data-i="' + i + '"]'); if (im && d.exists) { im.src = d.data().data; im.addEventListener("click", function () { if (A.photoViewer) A.photoViewer(d.data().data, "Recharge receipt"); }); } }).catch(function () {}); });
    });
  }
  function xls() {
    var cards = [["Card", "Card number", "For", "Vehicle / driver", "Recharge amount", "Recharged (all)", "Used (all)", "Balance", "Low", "In use"]];
    F.cards.forEach(function (c) { cards.push([tail(c.no), c.no || "", c.kind === "driver" ? "Driver (own car)" : "Company vehicle", shortName(c), num(c.load), r3(topSum(c)), r3(usedSum(c)), bal(c), isLow(c) ? "LOW" : "", c.active === false ? "No" : "Yes"]); });
    var tp = [["Date", "Card", "For", "Amount KD", "Paid by", "Reference", "Note", "Recorded by", "Receipt photos"]];
    F.tx.filter(function (t) { return t.kind === "top"; }).sort(function (a, b) { return (a.date || "").localeCompare(b.date || ""); }).forEach(function (t) {
      var c = cardById(t.cardId) || {}; tp.push([t.date, c.no ? tail(c.no) : t.last4 || "", c.id ? shortName(c) : t.forName || "", num(t.amount), t.method || "", t.ref || "", t.note || "", t.by || "", (t.photoIds || []).length]);
    });
    var bl = [["Date", "Card", "For", "Driver", "Vehicle", "Station", "Odometer", "Litres", "Amount KD"]];
    var all = [];
    F.cards.forEach(function (c) { billsOf(c).forEach(function (b) { all.push([b.date, tail(c.no), shortName(c), b.driverName || "", b.plate || "", b.station || "", num(b.odometer), num(b.litres), num(b.amount)]); }); });
    all.sort(function (a, b) { return String(a[0]).localeCompare(String(b[0])); }).forEach(function (r) { bl.push(r); });
    try { A.saveFile(window.EZBackup.xlsx([{ name: "Cards", rows: cards }, { name: "Recharges", rows: tp }, { name: "Card bills", rows: bl }]), "Fuel cards " + A.today() + ".xlsx"); }
    catch (er) { A.toast("Couldn't make the Excel file: " + er.message); }
  }
  document.addEventListener("click", function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest("[data-fc]") : null;
    if (!t) return;
    A = window.EZApp;
    var k = t.getAttribute("data-fc"), id = t.getAttribute("data-id");
    ev.preventDefault(); ev.stopPropagation();
    if (k === "add" && off()) editSheet(null);
    else if (k === "edit" && off()) editSheet(cardById(id));
    else if (k === "top" && off() && cardById(id)) topSheet(cardById(id));
    else if (k === "set" && A.isAdmin()) setSheet();
    else if (k === "xls" && off()) xls();
    else if (k === "req" && off()) reqSheet();
    else if (k === "ph") { var tx = F.tx.filter(function (x) { return x.id === id; })[0]; if (tx) photos(tx); }
    else if (k === "deltop" && A.isAdmin()) {
      if (!confirm("Delete this recharge? Only if it was recorded by mistake.")) return;
      db().collection("fueltx").doc(id).delete().then(function () { A.toast("Recharge deleted"); }).catch(function (er) { A.toast(errText(er)); });
    }
  }, true);

  /** Expenses / audit report: recharges paid in the period. 8.9.165: not the opening balances – the money for new cards is claimed as a "Fuel card" expense */
  function paidRows(period) {
    A = window.EZApp;
    if (!off() || !live()) return [];
    return F.tx.filter(function (t) { return t.kind === "top" && t.method !== OPEN && (t.date || "").indexOf(period) === 0; }).map(function (t) {
      var c = cardById(t.cardId) || {};
      return { ref: "FC-" + (t.last4 || c.last4 || "") + "-" + String(t.date || "").replace(/-/g, ""), date: t.date, paidOn: t.date, kind: "Fuel", category: "Fuel card recharges", who: c.kind === "driver" ? c.holderName || "" : "",
        plate: c.kind === "driver" ? "" : c.plate || t.plate || "", place: "", desc: "Fuel card …" + (c.no ? tail(c.no) : t.last4 || "") + " recharge" + (t.note ? " · " + t.note : ""), method: [t.method, t.ref ? "Ref " + t.ref : ""].filter(Boolean).join(" · "),
        approvedBy: "", paidBy: t.by || "", receipts: (t.photoIds || []).length, confirmed: "", no: "", wh: "veh", status: "paid", amount: num(t.amount), paid: true };
    });
  }
  /** a line for the bill row */
  function billTag(b) { A = window.EZApp; var c = cardById(b.cardId); return "💳 Card …" + ((c && tail(c.no)) || b.cardLast4 || ""); }

  window.EZFuelCard = {
    optionsFor: function (vid, uid) { A = window.EZApp; return live() ? optionsFor(vid, uid) : []; },
    syncBill: syncBill, dropBill: dropBill, billTag: billTag, tile: tile, paidRows: paidRows,
    checkLow: function (id) { A = window.EZApp; return checkLow(cardById(id)); },
    low: function () { return F.low; }
  };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    pages: { fc: function (parts) { A = window.EZApp; if (parts[1] === "c" && parts[2]) return viewCard(parts[2]); return view(); } },
    menu: function () { return []; }, // office: Fuel tab tile; drivers: Home card
    banners: function () {
      A = window.EZApp;
      if (!live() || !loaded() || off() || !A.hasFuel(me())) return "";
      var mv = window.EZVeh && EZVeh.mine ? EZVeh.mine() : null;
      var list = optionsFor(mv ? mv.id : "", me().uid);
      if (!list.length) return "";
      return list.map(function (o) {
        var c = cardById(o.id);
        return '<a class="card fc-home' + (o.low ? " low" : "") + '" href="#/fc/c/' + e(o.id) + '">' + (c ? cardVis(c, false) : "") + '<span class="grow"><b>Fuel card …' + e(o.last4) + " · " + e(o.name) + "</b><small>" +
          (o.hasTop ? (o.low ? "⚠ Low – the office has been told" : "Use it for fuel, then add the bill") : "⏳ Management is recording the money on the card") + '</small></span><span class="fc-hb">' + (c ? gauge(c, "h") : "") + (o.hasTop ? kd3(o.bal) + " KD" : "<small>Used " + kd3(-o.bal) + " KD</small>") + "</span></a>";
      }).join("");
    },
    subscribe: function (st, add) { A = window.EZApp; start(); add(function () { unsubAll(); }); },
    holdRefresh: function () { return false; }
  });
})();
