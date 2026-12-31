/*
 * "Talk to the warehouse" – TEST, only for the main EZ Management account (owner, 2026-12-31: "only for me"). Never open it for anybody else before he says so.
 * More → "Talk to the warehouse (test)" (#/w3//ask) or the 🎙 button in his 3D warehouse. He asks by voice or by typing (English); the 3D flies to the goods,
 * lights them up and a voice answers.
 * - Every answer is worked out here on the phone from the live stock (EZInv) that the 3D already shows. No question and no stock goes to our server or to AI.
 * - It only looks: nothing is stored, changed or sent. A name that is not clear is asked back, never guessed.
 * - Listening: the browser's own speech recognition (Chrome sends the sound to Google), or EZAndroid.listen in an APK that has it. Speaking: speechSynthesis / EZAndroid.speak.
 * parse(text) understands the question (no side effects), run(query) answers it and moves the picture through EZ3D.act.
 */
(function () {
  "use strict";
  var A = null, W = null, on = false, box = null, last = null, wait = null, turn = 0, rec = null, spoken = null, hearing = false, typed = "";
  function act() { return window.EZ3D.act; }
  function e(s) { return A.esc(s); }
  function num(x) { return Number(x) || 0; }
  function can() { A = A || window.EZApp; return !!(A && A.st && A.st.user && !A.st.portal && A.st.user.active !== false && A.isMainOwner && A.isMainOwner()); }
  function get(k) { try { return localStorage.getItem("ezstaff-talk-" + k) || ""; } catch (x) { return ""; } }
  function put(k, v) { try { localStorage.setItem("ezstaff-talk-" + k, v); } catch (x) {} }
  function c1(x) { return num(x).toLocaleString("en-US", { maximumFractionDigits: 1 }); }
  function n0(x) { return num(x).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  function many(n, one, more) { return n0(n) + " " + (n === 1 ? one : more || one + "s"); }
  function plus(d, n) { var t = new Date(d + "T12:00:00"); t.setDate(t.getDate() + n); return A.dateOf(t.getTime()); }
  function uniq(l) { return l.filter(function (x, i) { return l.indexOf(x) === i; }); }

  // ------------------------------------------------------------------ words

  var NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90, hundred: 100 };
  var MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  var STOP = {};
  ("where wheres is are was were be the a an of in on at my our your show me find tell please can could would you what whats which who whose how many much have has had got do does did there now all goods good item items thing things product products stock stocks box boxes pallet pallets carton cartons pcs pc piece pieces crate crates container containers " +
    "shelf shelves location locations place places customer customers company for from to with and or i want need see give let us look looking locate located keep kept store stored warehouse here left remaining remain total it its they them their any ok okay hey hi hello bro boss we about that this those these right take bring go going inside still today when will by as also only just some more most every each full list check know say cbm quantity qty number amount count available holding hold hey up out if not no yes one same other current currently").split(" ").forEach(function (w) { STOP[w] = 1; });
  var GEN = {};
  ("company co general trading for and group est establishment wll llc ltd limited the al el of in kuwait international intl contracting services service store stores foods food center centre factory industries industrial customer national global shop bin abu").split(" ").forEach(function (w) { GEN[w] = 1; });
  function clean(t) {
    t = " " + String(t || "").toLowerCase().replace(/[’`]/g, "'").replace(/'s\b/g, "").replace(/'/g, "") + " ";
    t = t.replace(/\bc[\s.]*b[\s.]*[mn]\b/g, "cbm").replace(/\b(cubic|cube)s? met(er|re)s?\b|\bm3\b|\bcubics?\b/g, "cbm").replace(/\bselfs?\b|\bselves\b/g, "shelves").replace(/\bfull filled\b/g, "full");
    t = t.replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/(\d),(?=\d{3}\b)/g, "$1");
    t = t.replace(/\b[a-z]+\b/g, function (w) { return NUM[w] && w !== "one" ? String(NUM[w]) : w; });
    return t.replace(/[^\p{L}\p{N}\-\/.]+/gu, " ").replace(/\.(?!\d)|(^|\s)[\-\/.]+(?=\s)/g, " ").replace(/\s+/g, " ").trim();
  }
  function toks(t) { return clean(t).split(/[\s\-\/]+/).filter(Boolean); }
  function stem(w) { return /\d/.test(w) || w.length < 4 ? w : w.replace(/(ses|xes|ches|shes)$/, function (x) { return x.slice(0, -2); }).replace(/ies$/, "y").replace(/([^s])s$/, "$1"); }
  function dist(a, b) { // small spelling difference
    var p = [], i, j; for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++) { var d = p[0]; p[0] = i; for (j = 1; j <= b.length; j++) { var o = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, d + (a[i - 1] === b[j - 1] ? 0 : 1)); d = o; } }
    return p[b.length];
  }
  /** how a word sounds: enough to find a name the phone heard wrongly – such a name is always asked back */
  function sound(w) { return w.replace(/ph/g, "f").replace(/[ckq]+h?/g, "k").replace(/[zs]h?/g, "s").replace(/[dt]h?/g, "t").replace(/[bp]/g, "p").replace(/[vw]/g, "v").replace(/[gj]/g, "g").replace(/(.)[aeiouyh]+/g, "$1").replace(/(.)\1+/g, "$1"); }
  function near(a, b) { return a.length > 3 && b.length > 3 && (dist(a, b) <= (Math.min(a.length, b.length) > 6 ? 2 : 1) || (a[0] === b[0] && sound(a).length > 2 && sound(a) === sound(b))); }

  function all() { return window.EZInv.live(); }
  function vocab() {
    var c = {}, it = {}, df = {}, words = {};
    all().forEach(function (b) {
      if (b.custName && (!c[b.cust] || b.qty > 0)) c[b.cust] = { id: b.cust, name: b.custName };
      if (!b.desc) return;
      var k = b.desc.toLowerCase().trim(); if (!it[k]) { it[k] = { k: k, name: b.desc, t: uniq(toks(b.desc + " " + (b.sku || "")).map(stem)) }; it[k].t.forEach(function (w) { words[w] = 1; }); }
    });
    c = Object.keys(c).map(function (k) { return c[k]; });
    c.forEach(function (x) { x.t = uniq(toks(x.name)); x.u = x.t.filter(function (w) { return !GEN[w] && w.length > 1; }); if (!x.u.length) x.u = x.t; x.u.forEach(function (w) { df[w] = (df[w] || 0) + 1; }); });
    return { c: c, it: Object.keys(it).map(function (k) { return it[k]; }), df: df, words: words };
  }
  /** customers named in the question: {sure: [..], maybe: [..], used: [words]} */
  function whoIn(T, V) {
    var sq = T.join(""), best = 0, sure = [], maybe = [];
    V.c.forEach(function (x) {
      var h = x.u.filter(function (w) { return T.indexOf(w) >= 0; }), full = h.length === x.u.length, s = x.u.join("");
      if (!full && s.length > 5 && sq.indexOf(s) >= 0) { h = x.u.slice(); full = true; }
      x.h = h; x.full = full;
      if (!full) h = h.filter(function (w) { return !STOP[w] && !(V.words[stem(w)] && w !== x.u[0]) && w.length > 2; });
      x.s = h.reduce(function (n, w) { return n + 1 / (V.df[w] || 1); }, 0) + (full && h.length ? 0.5 : 0);
      best = Math.max(best, x.s);
    });
    if (best > 0) sure = V.c.filter(function (x) { return x.s > best - 1e-9; });
    else {
      var left = T.filter(function (w) { return !STOP[w] && !V.words[stem(w)] && w.length > 3; });
      maybe = V.c.filter(function (x) { x.h = left.filter(function (w) { return x.u.some(function (u) { return near(w, u); }); }); return x.h.length; });
    }
    return { sure: sure, maybe: maybe };
  }

  // ------------------------------------------------------------------ dates

  function range(t) { // → {a, b, w: "today", rest: the text without it}
    var n = A.today(), m, wd = new Date(n + "T12:00:00").getDay(), sat = plus(n, -((wd + 1) % 7)), y = num(n.slice(0, 4)), p2 = function (x) { return ("0" + x).slice(-2); };
    var out = function (a, b, w) { return { a: a, b: b > n && a <= n ? n : b, w: w, rest: t.replace(m[0], " ").replace(/\s+/g, " ").trim() }; };
    var mend = function (yy, mm) { return yy + "-" + p2(mm) + "-" + p2(new Date(yy, mm, 0).getDate()); };
    if ((m = /\b(today|tonight|this morning|just now)\b/.exec(t))) return out(n, n, "today");
    if ((m = /\bday before yesterday\b/.exec(t))) return out(plus(n, -2), plus(n, -2), "the day before yesterday");
    if ((m = /\byesterday\b/.exec(t))) return out(plus(n, -1), plus(n, -1), "yesterday");
    if ((m = /\bthis week\b/.exec(t))) return out(sat, n, "this week");
    if ((m = /\blast week\b/.exec(t))) return out(plus(sat, -7), plus(sat, -1), "last week");
    if ((m = /\bthis month\b/.exec(t))) return out(n.slice(0, 8) + "01", mend(y, num(n.slice(5, 7))), "this month");
    if ((m = /\blast month\b/.exec(t))) { var e1 = plus(n.slice(0, 8) + "01", -1); return out(e1.slice(0, 8) + "01", e1, "last month"); }
    if ((m = /\b(?:last|past) (\d+) (day|week|month)s?\b/.exec(t))) { var k = num(m[1]) * { day: 1, week: 7, month: 30 }[m[2]]; return out(plus(n, 1 - k), n, "in the last " + many(num(m[1]), m[2])); }
    if ((m = /\b(\d+) (day|week|month)s? ago\b/.exec(t))) { var g = plus(n, -num(m[1]) * { day: 1, week: 7, month: 30 }[m[2]]); return out(g, g, "on " + dayTxt(g)); }
    var mk = function (d, mo, yr) { var yy = yr ? num(yr) + (num(yr) < 100 ? 2000 : 0) : y, s = yy + "-" + p2(mo) + "-" + p2(d); if (d < 1 || d > 31 || mo < 1 || mo > 12 || A.dateOf(new Date(s + "T12:00:00").getTime()) !== s) return null; if (!yr && s > n) s = (yy - 1) + s.slice(4); return out(s, s, "on " + dayTxt(s)); };
    var MR = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
    if ((m = new RegExp("\\b(\\d{1,2}) (?:of )?" + MR + "\\b(?: (20\\d\\d))?").exec(t))) return mk(num(m[1]), MON.indexOf(m[2]) + 1, m[3]);
    if ((m = new RegExp("\\b" + MR + " (\\d{1,2})\\b(?: (20\\d\\d))?").exec(t))) return mk(num(m[2]), MON.indexOf(m[1]) + 1, m[3]);
    if ((m = /\b(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))\b/.exec(t))) return mk(num(m[1]), num(m[2]), m[3]);
    if ((m = new RegExp("\\bin (" + MONTHS.join("|").toLowerCase() + ")\\b").exec(t))) { var mo = MON.indexOf(m[1].slice(0, 3)) + 1, yy = mo > num(n.slice(5, 7)) ? y - 1 : y; return out(yy + "-" + p2(mo) + "-01", mend(yy, mo), "in " + MONTHS[mo - 1]); }
    if ((m = new RegExp("\\b(?:on |last )?(" + DAYS.join("|") + ")\\b").exec(t))) { var bk = (wd - DAYS.indexOf(m[1]) + 7) % 7 || 7, s1 = plus(n, -bk); return out(s1, s1, "on " + dayTxt(s1)); }
    return null;
  }
  function dayTxt(d) { return num(d.slice(8)) + " " + MONTHS[num(d.slice(5, 7)) - 1] + (d.slice(0, 4) === A.today().slice(0, 4) || Math.abs(new Date(d) - Date.now()) < 120 * 864e5 ? "" : " " + d.slice(0, 4)); }

  // ------------------------------------------------------------------ understanding a question (reads only)

  function whIn(t) {
    var l = A.tcfg().warehouses || [], id = /\b(sh?[uowe]+[aeiouwy]*b+[ae]*h?|shu ?ai?ba?h?|sch?r?[ei]+ba)\b/.test(t) ? "shuaiba" : /\b(m[ie]+n+ah?|abdul+ah?)\b/.test(t) ? "mina" : "";
    var w = l.filter(function (x) { return id ? x.id === id : clean(x.name).length > 3 && (" " + t + " ").indexOf(" " + clean(x.name) + " ") >= 0; })[0];
    if (!w && /\bar+di+y+ah?\b/.test(t)) w = l.filter(function (x) { return /^ard/i.test(x.name); })[0];
    if (!w && /\b(open )?yard\b/.test(t)) w = l.filter(function (x) { return /yard/i.test(x.name); })[0];
    return w || null;
  }
  function parse(text) {
    var raw = String(text || "").trim(), t = clean(raw), Q = { q: raw, k: "", ok: 1 }, m;
    if (!t) return { q: raw, k: "none", ok: 0 };
    if (/^(yes|yeah|yep|yes please|correct|right|sure|ok|okay)$/.test(t)) return { q: raw, k: "yes", ok: wait ? 2 : 0 };
    if (/^(no|nope|no thanks?|cancel)$/.test(t)) return { q: raw, k: "no", ok: wait ? 2 : 0 };
    if (/^(stop|quiet|silence|enough|shut up|be quiet|pause)\b/.test(t)) return { q: raw, k: "stop", ok: 2 };
    if (/^(thanks?|thank you|good job|very good|nice|great|wow|perfect|excellent)\b/.test(t) && t.split(" ").length < 5) return { q: raw, k: "thanks", ok: 2 };
    if (/^(help|what can (you|i) (do|ask|say)\w*)/.test(t)) return { q: raw, k: "help", ok: 2 };
    // a shelf or pallet code
    var up = raw.toUpperCase(), code = (up.match(/[A-Z]{1,4}-[A-Z0-9\-]*\d/g) || [])[0];
    if (code) { var C = act().real(code); if (W.P.cells[C]) return { q: raw, k: "shelf", code: C, ok: 3 }; }
    var pal = null; if (/\d/.test(up)) all().some(function (b) { return b.qty > 1e-9 && (b.pids || []).some(function (p) { if (p.length > 4 && (" " + up.replace(/[^A-Z0-9\-]+/g, " ") + " ").indexOf(" " + p.toUpperCase() + " ") >= 0) { pal = { b: b, p: p }; return true; } return false; }); });
    if (pal) return { q: raw, k: "pallet", pid: pal.p, ok: 3 };
    if (code && !/^\D*\d+\D*$/.test(code.replace(/-/g, ""))) return { q: raw, k: "nocode", code: code, ok: 2 };

    var V = vocab(), T0 = toks(t), wi = whoIn(T0, V), cust = null, ask = null, r = t;
    var cut = function (ws) { ws.forEach(function (w) { r = (" " + r + " ").replace(new RegExp("[ \\-/]" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=[ \\-/])", "g"), " ").replace(/\s+/g, " ").trim(); }); };
    if (wi.sure.length === 1) { cust = wi.sure[0]; cut(cust.full && cust.t.every(function (w) { return T0.indexOf(w) >= 0; }) ? cust.t : cust.h); }
    else if (wi.sure.length > 1) { ask = wi.sure; cut(wi.sure[0].h); }
    var f = V.it.filter(function (x) { return x.t.length > 1 && x.t.every(function (w) { return toks(r).map(stem).indexOf(w) >= 0; }); }).sort(function (a, b) { return b.t.length - a.t.length; })[0], full = null;
    if (f && f.t.filter(function (w) { return !STOP[w] && !/^\d+$/.test(w); }).length > 1) { full = f; toks(r).forEach(function (w) { if (f.t.indexOf(stem(w)) >= 0) cut([w]); }); } // the whole name of an item: its words are not commands
    var wh = whIn(r), d = range(r); if (d) r = d.rest;
    Q.cust = cust; Q.wh = wh; Q.d = d;
    var is = function (x) { return x.test(r); };
    var set = function (k, o) { Q.k = k; Q.ok = 2; Object.keys(o || {}).forEach(function (i) { Q[i] = o[i]; }); return Q; };
    if (ask && !is(/^\s*$/) || ask) { Q.k = "which"; Q.list = ask; Q.ok = 2; return Q; }
    if (is(/^(please |can you |could you )?(move|release|delete|remove|add|transfer|book|lock|change|edit|create|make|put|cancel)\b/) && !is(/\bput\b.*\bwhere\b/)) return set("look");
    if (is(/\b(price|prices|cost|salary|salaries|invoice|invoices|kd|dinar|dinars|money|paid|payment|payments|expenses?|revenue|profit|overtime|attendance|rent)\b/)) return set("other");
    if (is(/\b(present|presentation|introduce|guided|walk me|show the (whole )?(tour|story)|tour|tell me about (the|this|our|my)?( warehouse)?$|good (morning|afternoon|evening)|story)\b/) && !cust) return set("tour");
    if (is(/\b(turn|spin|rotate)\b/)) return set("spin");
    if (is(/\b(floors? apart|open the floors|lift|separate|explode)\b/)) return set("lift");
    if (is(/\b(whole warehouse|everything|reset|go home|home view|start again|zoom out|full view|full warehouse|whole)\b/) && !cust && !full) return set("home");
    if (is(/\bexpir\w*|\bout of date\b|\bshelf life\b/)) {
      if (is(/\bwhen\b/)) { ent(Q); if (cust || Q.items) return set("when"); }
      m = /\b(\d+) (day|week|month)s?\b/.exec(r); var dn = m ? num(m[1]) * { day: 1, week: 7, month: 30 }[m[2]] : 0;
      if (!m && (m = /\bnext (week|month)\b/.exec(r))) dn = m[1] === "week" ? 7 : 30;
      if (d && d.w === "this month") dn = Math.round((new Date(d.a.slice(0, 7) + "-" + new Date(num(d.a.slice(0, 4)), num(d.a.slice(5, 7)), 0).getDate() + "T12:00:00") - new Date(A.today() + "T12:00:00")) / 864e5);
      if (d && d.w === "this week") dn = 7;
      if (d && d.w === "today") dn = 0;
      return ent(is(/\bexpired\b|\bout of date\b/) && !m ? set("dead") : set("exp", { n: dn || (d && (d.w === "today" || d.w === "this month") ? dn : 30) }));
    }
    var date = !!d, tail = "( |$)";
    if (is(/\b(went out|go out|goes out|going out|gone|dispatch\w*|outbound|taken out|sent out|shipped|delivered|released|goods out|outgoing)\b/) || (date && is(/\b(left|leave|out)\b/))) return ent(set("move", { t: "out" }));
    if (is(/\b(came|come|comes|coming|arriv\w*|receiv\w*|inbound|brought|landed|incoming|new goods|new stock|newest)\b/) || is(new RegExp("\\bgoods in$")) || (date && is(/\bin$/) && !wh)) return ent(set("move", { t: "in" }));
    if (is(/\bmoved\b/)) return ent(set("move", { t: "mv" }));
    if (is(/\b(oldest|longest|very old|old goods|old stock|sitting|sleeping|not moving|dead stock|slow)\b/) || is(/\b(more than|over|older than|above) (\d+) (day|week|month|year)s?\b/)) { m = /\b(\d+) (day|week|month|year)s?\b/.exec(r); return ent(set("old", { n: m ? num(m[1]) * { day: 1, week: 7, month: 30, year: 365 }[m[2]] : 0 })); }
    if (is(/\b(without|no|not (on|in|have)( an?y?)?|dont have( a)?|missing) (shelf|shelves|location|place)\b/)) return ent(set("noloc"));
    if (is(/\b(over ?load\w*|over ?full|too full|over the limit|over limit|too heavy|fullest|full shelves|too much)\b/)) return set("full");
    m = /\brack (?:number |no )?([a-z](?:\d{1,2})?)\b/.exec(r);
    if (m) { var R = m[1].toUpperCase(); if (W.P.racks.indexOf(R) >= 0) { var sm = /\b(?:shelf|shelves|number|bay|no)\s+(?:number |no )?(\d+)\b/.exec(r); return set("rack", { rack: R, no: sm ? num(sm[1]) : 0, fl: floorOf(r), ok: 3 }); } return set("norack", { rack: R }); }
    if (!cust && !full && is(/\b(empty|free|vacant|available|space|spaces|room|spare|where can (i|we) (put|store|keep))\b/)) { m = /\b(\d+(?:\.\d+)?) ?(?:cbm|c)\b/.exec(r); return set("free", { fit: m ? num(m[1]) : 0 }); }
    if (!cust && is(/\b(biggest|largest|top|main|best|smallest)\b.*\b(customers?|company|clients?)\b|\bwho (has|have|is holding|keeps?|holds?)\b.*\b(most|biggest|largest|more)\b|\bhow many (customers|clients|companies)\b|\b(list|all|show|our)\b.*\b(customers|clients)\b|\bwho is (here|inside)\b/)) return set("custs");
    ent(Q);
    var cl = cust ? [] : wi.maybe.filter(function (x) { return x.h.some(function (w) { return Q.un.indexOf(w) >= 0; }); }); // "zara coffee": rather ask than show another customer's coffee
    if (cl.length && Q.items) return set("maybe", { cl: cl.slice(0, 4), il: [], ok: 1 });
    if (cust || Q.items) { Q.k = "find"; Q.ok = cust && Q.items ? 4 : 3; return Q; }
    if (is(/\b(how full|status|summary|overview|occup\w*|how (much|many) (cbm|shelves|goods|stock|pallets|boxes)|total|used|full|report|situation|busy)\b/)) return set("sum");
    if (Q.un.length) {
      var iw = Object.keys(V.words), mb = wi.maybe, sug = [];
      Q.un.forEach(function (w) { iw.forEach(function (x) { if (!STOP[x] && near(stem(w), x)) V.it.forEach(function (i) { if (i.t.indexOf(x) >= 0 && sug.indexOf(i) < 0) sug.push(i); }); }); });
      if (mb.length || sug.length) return set("maybe", { cl: mb.slice(0, 4), il: sug.slice(0, 4), ok: 1 });
      Q.k = "nothing"; Q.ok = 0; return Q;
    }
    if (d && d.a < A.today()) return set("past");
    if (d) return set("home");
    if (wh) return set("wh");
    Q.k = "none"; Q.ok = 0; return Q;

    /** the goods named in the question, and the words that mean nothing to the app */
    function ent(Q) {
      var ws = toks(r).filter(function (w) { return !STOP[w] && !(wh && whIn(w)) && !/^(expir\w*|soon|next|last|first|earliest|latest|came|come|coming|went|gone|out|in|arriv\w*|receiv\w*|moved|oldest|longest|old|older|over|above|than|days?|weeks?|months?|years?|within|before|new|newest|sent|shipped|deliver\w*|dispatch\w*|released|inbound|outbound|incoming|outgoing|sitting|sleeping|slow|stay\w*|been|time|date|dates|without|missing|dont|really|exactly|floor|ground|having|got|get|anything|something|nothing|everything|belong\w*|people|guys|how|full|status|summary|overview|report|situation|busy|used|occup\w*|tell|open|yard)$/.test(w); });
      var kn = uniq(ws.map(stem).filter(function (w) { return V.words[w]; })); Q.un = uniq(ws.filter(function (w) { return !V.words[stem(w)] && !((cust || Q.k) && /^\d+$/.test(w)); }));
      if (full && !cust) { Q.items = [full.k]; Q.iname = full.name; V.it.forEach(function (x) { if (x !== full && full.t.every(function (w) { return x.t.indexOf(w) >= 0; })) Q.items.push(x.k); }); }
      else if (full) { Q.items = [full.k]; Q.iname = full.name; }
      else if (kn.length && !(kn.every(function (w) { return /^\d+$/.test(w) || w.length < 2; }))) {
        var top = 0; V.it.forEach(function (x) { x.n = kn.filter(function (w) { return x.t.indexOf(w) >= 0; }).length; top = Math.max(top, x.n); });
        if (top < kn.length) Q.un = Q.un.concat(kn.filter(function (w) { return !V.it.some(function (x) { return x.n === top && x.t.indexOf(w) >= 0; }); }));
        var l = V.it.filter(function (x) { return x.n === top; }); Q.items = l.map(function (x) { return x.k; }); Q.iname = l.length === 1 ? l[0].name : kn.join(" ");
      }
      return Q;
    }
  }
  function floorOf(r) { return /\bground\b/.test(r) ? 0 : /\b(m1|first|mezzanine 1|floor 1)\b/.test(r) ? 1 : /\b(m2|second|mezzanine 2|floor 2)\b/.test(r) ? 2 : -1; }

  // ------------------------------------------------------------------ words for the answer

  function pk(b) { return (A.P && A.P.PKG && A.P.PKG[b.pkg]) || b.pkg || "Piece"; }
  function pname(p, n) { p = String(p).toLowerCase().replace(/ ?\/ ?qty/, "").replace(/ \((small|medium|large)\)/, ""); if (p === "other") return n === 1 ? "piece" : "pieces"; if (/^container/.test(p)) return n === 1 ? p : p.replace("container", "containers"); if (p === "pcs" || p === "pieces") return n === 1 ? "piece" : "pieces"; return n === 1 ? p : p === "box" ? "boxes" : p + "s"; }
  function qty(l) { // "60 boxes and 4 pallets"
    var o = {}; l.forEach(function (b) { // whole packages and loose pieces are added up apart: 22 boxes + 9 pcs
      var k = pname(pk(b), 2), x = o[k] || (o[k] = { p: pk(b), q: 0, s: 0 }), w = b.per > 1 ? Math.floor(b.qty + 1e-6) : b.qty, m = b.per > 1 ? Math.round((b.qty - w) * b.per) : 0;
      if (m && m >= b.per) { w++; m = 0; } x.q += w; x.s += m;
    });
    var a = Object.keys(o).map(function (k) { return o[k]; }).sort(function (x, y) { return y.q - x.q; }).map(function (x) { return x.s && !x.q ? many(x.s, "loose piece") : n0(x.q) + " " + pname(x.p, x.q) + (x.s ? " + " + n0(x.s) + " pcs" : ""); });
    if (a.length > 3) a = a.slice(0, 2).concat(["other packages"]);
    return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
  }
  function cbm(l) { return l.reduce(function (s, b) { return s + Math.max(num(b.cbm), 0); }, 0); }
  function cell(c) { return W.P.cells[c]; }
  function spot(c) { // how a person says it
    var x = cell(c); if (!x || x.other) return "shelf code " + c;
    if (x.area) return "the " + String(x.name || "loading area").toLowerCase();
    var no = (/(\d+)[A-Z]?$/.exec(c) || [])[1], v = x.lv;
    return "rack " + x.rack + (no ? ", shelf " + num(no) : "") + ", " + (v.f ? "mezzanine " + v.f + " level " + v.lvl : /level/i.test(v.name) ? "ground level " + v.lvl : "ground floor");
  }
  function places(l) { var o = {}; l.forEach(function (b) { if (b.loc) o[b.loc] = (o[b.loc] || 0) + Math.max(num(b.cbm), 0) + 1e-9; }); return Object.keys(o).sort(function (a, b) { return o[b] - o[a] || a.localeCompare(b); }); }
  function placeTxt(p) { return !p.length ? "" : p.length === 1 ? "on " + spot(p[0]) : p.length < 4 ? "on " + p.length + " shelves: " + p.map(spot).join("; ") : "on " + n0(p.length) + " shelves"; }
  function when(d) { var n = EZInv.daysTo(d); return dayTxt(d) + (n < 0 ? ", " + many(-n, "day") + " ago" : n === 0 ? ", today" : ", in " + many(n, "day")); }
  function whn() { return W.wh.name; }

  // ------------------------------------------------------------------ answering

  function here(Q) { // the goods of the question on the day shown, in the warehouse shown
    return function (b) { return (!Q.cust || b.cust === Q.cust.id) && (!Q.items || Q.items.indexOf(String(b.desc || "").toLowerCase().trim()) >= 0); };
  }
  function stock(f) { // on the shelves + without a shelf
    var a = W.S.all.filter(f), n = [];
    if (!W.date) all().forEach(function (b) { if (b.wh === W.wh.id && b.qty > 1e-9 && !b.loc && f(b)) n.push(b); });
    return { a: a, n: n, t: a.concat(n) };
  }
  function light(f, t) { act().find({ k: "fn", f: f, t: t || "" }); wide(Object.keys(W.hits).map(cell)); lower(); }
  function wide(l) { var z = l.filter(Boolean).map(function (c) { return c.z; }); if (z.length > 1 && Math.max.apply(null, z) - Math.min.apply(null, z) > 25) act().fly(act().home()); } // far apart: the whole building, a beam of light shows every place
  function lower() { if (W.cam.aspect < 1) W.goal.y -= W.goal.r * (W.goal.r > 100 ? 0.17 : 0.12); } // the answer card covers the lower part of a phone
  function whole() { act().show({}); act().fly(act().home()); }
  function subject(Q) { return Q.iname ? Q.iname + (Q.cust ? " of " + Q.cust.name : "") : Q.cust ? Q.cust.name : "goods"; }
  function other(Q, f) { // the same goods in the other warehouses
    var o = {}; all().forEach(function (b) { if (b.wh !== W.wh.id && b.qty > 1e-9 && f(b)) (o[b.wh] = o[b.wh] || []).push(b); });
    return Object.keys(o).map(function (id) { var w = (A.tcfg().warehouses || []).filter(function (x) { return x.id === id; })[0]; return { id: id, name: w ? w.name : id, l: o[id], d3: act().whs().some(function (x) { return x.id === id; }) }; }).sort(function (a, b) { return cbm(b.l) - cbm(a.l); });
  }
  function go(id) { var w = act().whs().filter(function (x) { return x.id === id; })[0]; if (w && w.id !== W.wh.id) act().swap(w); return !!w; }

  function run(Q, quiet) {
    var past = Q.k !== "move" && Q.d && Q.d.b < A.today() ? Q.d.b : "", pre = "";
    if (Q.wh && Q.wh.id !== W.wh.id && !go(Q.wh.id)) {
      if (Q.k === "find" || Q.k === "sum" || Q.k === "wh") {
        var g = all().filter(function (b) { return b.wh === Q.wh.id && b.qty > 1e-9 && here(Q)(b); }), pg = uniq(g.map(function (b) { return b.loc; }).filter(Boolean));
        return { s: g.length ? (Q.k === "find" ? subject(Q) + ": " : "") + qty(g) + " in " + Q.wh.name + ", " + c1(cbm(g)) + " CBM" + (pg.length ? ", in " + many(pg.length, "place") : "") + ". There is no 3D picture of " + Q.wh.name + " yet." : (Q.k === "find" ? subject(Q) + ": nothing" : "No goods") + " in " + Q.wh.name + " now." };
      }
      return { s: "There is no 3D picture of " + Q.wh.name + " yet. I can answer this for " + act().whs().map(function (w) { return w.name; }).join(" and ") + "." };
    }
    var goodsQ = ["yes", "no", "stop", "thanks", "help", "none", "nothing", "which", "maybe", "look", "other", "nocode", "norack"].indexOf(Q.k) < 0;
    if (goodsQ && (W.date || past)) act().date(past);
    if (W.date && goodsQ) pre = "On " + dayTxt(W.date) + ": ";
    if (["find", "when", "exp", "dead", "move", "old", "noloc", "sum", "free", "custs", "full", "rack", "past"].indexOf(Q.k) >= 0) last = Q;
    var r = DO[Q.k](Q); if (!r) return null;
    if (pre && r.s && !r.noPre) r.s = pre + r.s;
    if (Q.un && Q.un.length && Q.k !== "nothing") r.note = "I did not understand: " + Q.un.map(function (w) { return "“" + w + "”"; }).join(", ");
    return r;
  }

  var DO = {
    find: function (Q) {
      var f = here(Q), s = stock(f), o = other(Q, f), name = subject(Q);
      if (!s.t.length && !Q.wh && !W.date) { var w3 = o.filter(function (x) { return x.d3; })[0]; if (w3) { go(w3.id); s = stock(f); o = other(Q, f); } }
      if (!s.t.length) { whole(); return { s: name + ": nothing in " + whn() + (W.date ? "." : " now.") + (o.length ? " But there are " + o.map(function (x) { return qty(x.l) + " in " + x.name; }).join(", ") + "." : ""), ch: jump(Q, o) }; }
      var p = places(s.a), cs = uniq(s.t.map(function (b) { return b.custName || "Customer"; })), ex = s.t.filter(function (b) { return b.exp; }).map(function (b) { return b.exp; }).sort()[0];
      light(f, name); if (p.length === 1) one(p[0]);
      var t = Q.cust ? name.replace(/ of .*$/, Q.iname ? "$&" : "") + ": " + qty(s.t) : (Q.iname + ": " + qty(s.t) + (cs.length === 1 ? " of " + cs[0] : " of " + cs.length + " customers"));
      t += " in " + whn() + (p.length ? ", " + placeTxt(p) : "") + ". " + c1(cbm(s.t)) + " CBM.";
      if (ex && !W.date) { var n = EZInv.daysTo(ex); if (n < 0) t += " Attention: the first batch expired on " + when(ex) + "."; else if (n <= 90) t += " The first batch expires on " + when(ex) + "."; }
      if (s.n.length && p.length) t += " " + qty(s.n) + (s.n.length === 1 && s.n[0].qty === 1 ? " has" : " have") + " no shelf yet."; else if (s.n.length) t += " These goods have no shelf yet, so I can't show them.";
      if (o.length && !W.date) t += " Also " + o.map(function (x) { return qty(x.l) + " in " + x.name; }).join(", ") + ".";
      return { s: t, p: p, big: n0(p.length) + (p.length === 1 ? " place" : " places"), ch: jump(Q, o) };
    },
    when: function (Q) {
      var f = here(Q), s = stock(f).t.filter(function (b) { return b.exp; }).sort(function (a, b) { return a.exp.localeCompare(b.exp); });
      if (!s.length) return DO.find(Q) && { s: subject(Q) + ": no expiry date is recorded" + (stock(f).t.length ? "" : ", and there are no goods") + " in " + whn() + "." };
      var x = s[0].exp, l = s.filter(function (b) { return b.exp === x; }), p = places(l), g = function (b) { return f(b) && b.exp === x; };
      light(g, subject(Q)); if (p.length === 1) one(p[0]);
      return { s: subject(Q) + ": the first batch " + (EZInv.daysTo(x) < 0 ? "expired" : "expires") + " on " + when(x) + ". It is " + qty(l) + (p.length ? ", " + placeTxt(p) : ", without a shelf") + ".", p: p };
    },
    exp: function (Q) {
      var n = A.today(), to = plus(n, Q.n), f0 = here(Q), f = function (b) { return f0(b) && b.exp && b.exp >= n && b.exp <= to; };
      var s = stock(f), p = places(s.a), dead = stock(function (b) { return f0(b) && b.exp && b.exp < n; }), w = Q.n ? "in the next " + many(Q.n, "day") : "today";
      if (!s.t.length) { whole(); return { s: "Nothing" + (Q.cust || Q.items ? " of " + subject(Q) : "") + " expires " + w + " in " + whn() + "." + (dead.t.length ? " But " + qty(dead.t) + " already expired." : ""), ch: dead.t.length ? ["Show me the expired goods"] : [] }; }
      light(f, "Expiring"); if (p.length === 1) one(p[0]);
      var x = s.t.slice().sort(function (a, b) { return a.exp.localeCompare(b.exp); })[0];
      return { s: qty(s.t) + (Q.cust ? " of " + Q.cust.name : "") + " will expire " + w + (p.length ? ", " + placeTxt(p) : "") + ". The first is " + x.desc + (Q.cust ? "" : " of " + x.custName) + ", on " + when(x.exp) + "." + (dead.t.length ? " " + qty(dead.t) + " already expired." : ""), p: p, big: qty(s.t), ch: dead.t.length ? ["Show me the expired goods"] : [] };
    },
    dead: function (Q) {
      var n = A.today(), f0 = here(Q), f = function (b) { return f0(b) && b.exp && b.exp < n; }, s = stock(f), p = places(s.a);
      if (!s.t.length) { whole(); return { s: "Good news: no expired goods" + (Q.cust ? " of " + Q.cust.name : "") + " in " + whn() + "." }; }
      light(f, "Expired"); if (p.length === 1) one(p[0]);
      var cs = uniq(s.t.map(function (b) { return b.custName; }));
      return { s: qty(s.t) + " expired in " + whn() + (p.length ? ", " + placeTxt(p) : "") + ". " + (cs.length === 1 ? "The customer is " + cs[0] + "." : "They belong to " + cs.length + " customers.") + " These goods go back to the customer only.", p: p, big: qty(s.t) + " expired" };
    },
    move: function (Q) {
      var t = Q.t, d = Q.d || { a: A.today(), b: A.today(), w: "today" }, f0 = here(Q), out = t === "out", mv = t === "mv", latest = false;
      var notes = (mv ? EZInv.trsAll().filter(function (m) { return m.kind !== "adj" && m.status !== "cancelled"; }) : EZInv.notes()).filter(function (m) { return (mv ? m.fromWh === W.wh.id || m.toWh === W.wh.id : (m.type === "out") === out && m.warehouse === W.wh.id) && (!Q.cust || m.customerId === Q.cust.id) && m.date; });
      if (!Q.d && /\b(last|latest|newest)\b/i.test(Q.q) && notes.length) { var ld = notes.map(function (m) { return m.date; }).sort().pop(); d = { a: ld, b: ld, w: "on " + dayTxt(ld) }; latest = true; }
      var hit = {}, ty = out ? "out" : mv ? "mvin" : "in", o = {}, tot = [];
      notes.forEach(function (m) { if (m.date >= d.a && m.date <= d.b) hit[m.id] = m; });
      EZInv.build(EZInv.notes(), null, EZInv.trsAll()).forEach(function (b) { if (!f0(b) || b.wh !== W.wh.id) return; b.ev.forEach(function (v) { if (v.type === ty && !v.adj && hit[v.id]) { o[v.id] = 1; tot.push(Object.assign({}, b, { qty: v.qty, cbm: v.cbm, loc: act().real(b.loc || "") })); } }); });
      var ids = Object.keys(o), verb = out ? "went out" : mv ? "was moved" : "came in";
      if (!ids.length) { whole(); return { s: "Nothing" + (Q.cust || Q.items ? " of " + subject(Q) : "") + " " + verb + " " + d.w + " in " + whn() + ".", noPre: true, ch: d.w === "today" ? [(out ? "What went out" : mv ? "What was moved" : "What came in") + " this week?"] : [] }; }
      var cs = uniq(tot.map(function (b) { return b.custName; })), p;
      if (out) { p = uniq(tot.map(function (b) { return b.loc; }).filter(Boolean)); var mk = {}; p.forEach(function (c) { mk[c] = 1; }); act().show({ marks: mk }); act().flyTo(p.map(cell).filter(Boolean)); wide(p.map(cell)); if (!p.length) act().fly(act().home()); lower(); }
      else { var f = function (b) { return f0(b) && b.ev.some(function (v) { return v.type === ty && !v.adj && o[v.id]; }); }; light(f, ""); p = places(W.S.all.filter(f)); }
      if (p.length === 1) one(p[0]);
      return { s: qty(tot) + " " + (out ? "went out" : mv ? "moved to another place" : "came in") + " " + d.w + (latest ? ", the last time" : "") + ", " + c1(cbm(tot)) + " CBM, on " + many(ids.length, mv ? "move" : "goods note") + ". " + (cs.length === 1 ? "The customer is " + cs[0] + "." : cs.length + " customers: " + cs.slice(0, 3).join(", ") + (cs.length > 3 ? " and more." : ".")) + (out ? (p.length ? " The orange places are the shelves they left." : "") : p.length ? "" : " The goods are not on a shelf now."), p: p, big: c1(cbm(tot)) + " CBM " + (out ? "out" : mv ? "moved" : "in"), noPre: true };
    },
    old: function (Q) {
      var f0 = here(Q), s = stock(f0).t, ag = act().age, mx = s.reduce(function (m, b) { return Math.max(m, ag(b)); }, 0), n = Q.n;
      if (!s.length) { whole(); return { s: "No goods" + (Q.cust ? " of " + Q.cust.name : "") + " in " + whn() + "." }; }
      var f = function (b) { return f0(b) && (n ? ag(b) > n : ag(b) === mx); }, l = s.filter(f), p = places(l);
      if (!l.length) { whole(); return { s: "Nothing is older than " + many(n, "day") + " in " + whn() + ". The oldest goods are here " + many(mx, "day") + "." }; }
      light(f, ""); if (p.length === 1) one(p[0]);
      var x = l.slice().sort(function (a, b) { return ag(b) - ag(a) || b.cbm - a.cbm; })[0];
      return { s: (n ? qty(l) + " are here more than " + many(n, "day") + ", " + c1(cbm(l)) + " CBM. The oldest is " : "The oldest goods are ") + x.desc + " of " + x.custName + ", here " + many(ag(x), "day") + ", since " + dayTxt(x.first) + (p.length ? ", " + (n ? placeTxt(p).replace(/^on (?=\d)/, "all together on ") : placeTxt(p)) : ", without a shelf") + ".", p: p, big: many(mx, "day") };
    },
    noloc: function (Q) {
      var f = here(Q), n = stock(f).n, by = {}; whole();
      n.forEach(function (b) { by[b.custName] = (by[b.custName] || 0) + Math.max(num(b.cbm), 0); });
      var c = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; });
      return { s: n.length ? qty(n) + " in " + whn() + " have no shelf, " + c1(cbm(n)) + " CBM. " + c.slice(0, 3).map(function (k) { return k + " " + c1(by[k]) + " CBM"; }).join(", ") + (c.length > 3 ? " and " + many(c.length - 3, "more customer") : "") + "." : "All goods in " + whn() + " have a shelf.", big: c1(cbm(n)) + " CBM" };
    },
    full: function () {
      var S = W.S, o = {}, l = Object.keys(S.by).filter(function (c) { var x = cell(c); return x && x.cap > 0 && !x.other && cbm(S.by[c]) > x.cap + 1e-6; }).sort(function (a, b) { return cbm(S.by[b]) / cell(b).cap - cbm(S.by[a]) / cell(a).cap; });
      if (!l.length) { act().show({ mode: "fill" }); act().fly(act().home()); return { s: "No shelf in " + whn() + " is over its limit." }; }
      l.forEach(function (c) { o[c] = 1; }); light(function (b) { return o[b.loc]; }, ""); if (l.length === 1) one(l[0]);
      return { s: many(l.length, "place is", "places are") + " over the CBM limit in " + whn() + ". The fullest is " + spot(l[0]) + ": " + c1(cbm(S.by[l[0]])) + " CBM on a place for " + c1(cell(l[0]).cap) + ".", p: l, big: n0(l.length) + " over the limit" };
    },
    free: function (Q) {
      var F = frees(), l = Q.fit ? F.filter(function (c) { return c.cap >= Q.fit - 1e-9; }) : F;
      act().show({ mode: "free", fit: Q.fit }); act().fly(act().home()); lower();
      if (!l.length) return { s: Q.fit ? "No free shelf in " + whn() + " can take " + n0(Q.fit) + " CBM. The biggest free shelf has " + c1(F.reduce(function (m, c) { return Math.max(m, c.cap); }, 0)) + " CBM." : "No shelf is free in " + whn() + "." };
      if (Q.fit) { l.sort(function (a, b) { return a.cap - b.cap || a.lv.f - b.lv.f || a.code.localeCompare(b.code); }); return { s: many(l.length, "free shelf", "free shelves") + " in " + whn() + " can take " + n0(Q.fit) + " CBM. The best fit is " + spot(l[0].code) + ", with " + c1(l[0].cap) + " CBM.", p: l.slice(0, 6).map(function (c) { return c.code; }), big: n0(l.length) + " free" }; }
      return { s: many(l.length, "shelf is", "shelves are") + " free in " + whn() + ". That is " + c1(l.reduce(function (s, c) { return s + c.cap; }, 0)) + " CBM of space. The green ones are free.", big: n0(l.length) + " free" };
    },
    custs: function (Q) {
      var l = Object.keys(W.S.cust).map(function (k) { return W.S.cust[k]; }); l.forEach(function (c) { c.v = c.cbm + c.noLoc; }); l.sort(function (a, b) { return b.v - a.v; });
      if (!l.length) { whole(); return { s: "No customer has goods in " + whn() + "." }; }
      var up = /\b(smallest)\b/i.test(Q.q) ? l[l.length - 1] : l[0], tot = l.reduce(function (s, c) { return s + c.v; }, 0), only = /biggest|largest|top|most|main|best|smallest|more/i.test(Q.q);
      if (only) light(function (b) { return b.cust === up.id; }, up.name); else whole();
      return { s: (only ? "The " + (up === l[0] ? "biggest" : "smallest") + " customer in " + whn() + " is " + up.name + ", with " + c1(up.v) + " CBM" + (tot > 0 ? ", " + Math.round(up.v / tot * 100) + " percent of all goods here" : "") + "." + (up === l[0] && l[1] ? " Then " + l.slice(1, 3).map(function (c) { return c.name + " with " + c1(c.v); }).join(" and ") + "." : "") : many(l.length, "customer has", "customers have") + " goods in " + whn() + ". The biggest is " + l[0].name + " with " + c1(l[0].v) + " CBM."), p: only ? places(W.S.all.filter(function (b) { return b.cust === up.id; })) : [], big: only ? up.name : many(l.length, "customer"), ch: l.slice(0, 4).map(function (c) { return "Show " + c.name; }) };
    },
    sum: function () {
      var c = counts(); whole();
      return { s: whn() + " holds " + c1(c.cbm) + " CBM for " + many(c.cust, "customer") + ". " + n0(c.used) + " of " + n0(c.sh) + " shelves are used, " + pct(c) + ". " + n0(c.free) + " are free." + (c.noloc > 0 ? " " + c1(c.noloc) + " CBM has no shelf yet." : ""), big: pct(c) + " used" };
    },
    shelf: function (Q) { return shelf(Q.code); },
    pallet: function (Q) {
      var b = all().filter(function (x) { return x.qty > 1e-9 && (x.pids || []).indexOf(Q.pid) >= 0; })[0];
      if (!b) return { s: "I don't find pallet " + Q.pid + " in the stock." };
      if (b.wh !== W.wh.id && !go(b.wh)) return { s: "Pallet " + Q.pid + " is in " + ((A.tcfg().warehouses || []).filter(function (w) { return w.id === b.wh; })[0] || { name: b.wh }).name + (b.loc ? ", shelf " + b.loc : "") + ": " + b.desc + " of " + b.custName + "." };
      if (!b.loc) { whole(); return { s: "Pallet " + Q.pid + " is in " + whn() + " but has no shelf yet. It is " + b.desc + " of " + b.custName + "." }; }
      var c = act().real(b.loc); light(function (x) { return (x.pids || []).indexOf(Q.pid) >= 0; }, Q.pid); one(c);
      return { s: "Pallet " + Q.pid + " is on " + spot(c) + " in " + whn() + ". It is " + b.desc + " of " + b.custName + ".", p: [c], big: c };
    },
    rack: function (Q) {
      var l = Object.keys(W.P.cells).map(cell).filter(function (c) { return c.rack === Q.rack && !c.area && (Q.fl < 0 || c.lv.f === Q.fl) && (!Q.no || num((/(\d+)[A-Z]?$/.exec(c.code) || [])[1]) === Q.no); });
      if (!l.length) return { s: "Rack " + Q.rack + " has no shelf " + Q.no + " there." };
      if (l.length === 1) return shelf(l[0].code);
      var o = {}; l.forEach(function (c) { o[c.code] = 1; }); var g = W.S.all.filter(function (b) { return o[b.loc]; }), p = places(g), cs = uniq(g.map(function (b) { return b.custName; }));
      light(function (b) { return o[b.loc]; }, ""); if (!p.length) act().flyTo(l);
      return { s: "Rack " + Q.rack + (Q.no ? ", shelf " + Q.no : "") + " in " + whn() + ": " + many(l.length, "shelf", "shelves") + (Q.no ? " above each other" : "") + ", " + (p.length ? n0(p.length) + " with goods, " + c1(cbm(g)) + " CBM. " + (cs.length === 1 ? "The customer is " + cs[0] + "." : "Customers: " + cs.slice(0, 3).join(", ") + (cs.length > 3 ? " and more." : ".")) : "all empty."), p: p, big: "Rack " + Q.rack };
    },
    past: function (Q) { whole(); var c = counts(); return { s: whn() + " had " + c1(c.cbm) + " CBM for " + many(c.cust, "customer") + ", on " + n0(c.used) + " shelves.", big: dayTxt(W.date), ch: ["Back to today"] }; },
    wh: function (Q) { if (last && /^(and |what about |how about |in |same )/i.test(Q.q)) { var q = Object.assign({}, last, { wh: Q.wh }); return DO[q.k](q); } return DO.sum(); },
    home: function () { whole(); var c = counts(); return { s: "This is " + whn() + " now: " + c1(c.cbm) + " CBM, " + n0(c.free) + " free shelves.", big: whn() }; },
    spin: function () { whole(); W.tour = true; act().mark(); return { s: "Here is " + whn() + " from every side." }; },
    lift: function () { whole(); if (!W.lift) W.el.querySelector('[data-w3="lift"]').click(); return { s: "These are the floors of " + whn() + ": " + W.P.levels.map(function (v) { return v.name.replace(" · ", " "); }).join(", ") + "." }; },
    yes: function () { var w = wait; wait = null; return w ? run(parse(w)) : { s: "Ask me about a customer, an item or a shelf." }; },
    no: function () { wait = null; return { s: "OK. Please say the name again, or type it." }; },
    stop: function () { return { s: "OK.", mute: true }; },
    thanks: function () { return { s: "You are welcome, boss." }; },
    help: function () { return { s: "Ask me where the goods of a customer are, which shelves are free, what came in today, what will expire, or say: present the warehouse.", ch: EXAMPLES() }; },
    look: function () { return { s: "I only look. I never move or change anything. For that, use the normal pages of the app." }; },
    other: function () { return { s: "I only know the goods and the shelves. Money and staff are not part of this." }; },
    none: function () { return { s: "Sorry, I did not understand that. Try one of these.", ch: EXAMPLES() }; },
    nothing: function (Q) { return { s: "I don't find " + Q.un.slice(0, 4).join(" ") + " in the stock. Say the customer or the item, please.", ch: ["Show all customers", "What came in this week?"] }; },
    nocode: function (Q) { return { s: "I don't know the code " + Q.code + " in " + whn() + "." }; },
    norack: function (Q) { return { s: "There is no rack " + Q.rack + " in " + whn() + "." }; },
    which: function (Q) { return { s: "Which customer do you mean?", ch: Q.list.slice(0, 6).map(function (c) { return { t: c.name, q: redo(Q, c) }; }) }; },
    maybe: function (Q) {
      var l = Q.cl.map(function (c) { return { t: c.name, q: redo(Q, c) }; }).concat(Q.il.map(function (i) { return { t: i.name, q: "Where is " + i.name }; }));
      if (l.length === 1) wait = l[0].q;
      return { s: l.length === 1 ? "Do you mean " + l[0].t + "?" : "I am not sure about the name. Which one do you mean?", ch: l.length === 1 ? [{ t: "Yes, " + l[0].t, q: l[0].q }, { t: "No", q: "no" }] : l.slice(0, 6) };
    }
  };
  /** the same question with the right customer name */
  function redo(Q, c) { var q = Q.q; (c.h || []).forEach(function (w) { q = q.replace(new RegExp("(^|[^\\p{L}\\p{N}])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:['’]s)?(?=[^\\p{L}\\p{N}]|$)", "iu"), "$1\u0001"); }); return q.indexOf("\u0001") < 0 ? "Where is " + c.name : q.replace("\u0001", c.name).replace(/\u0001/g, " "); }
  function jump(Q, o) { return o.filter(function (x) { return x.d3; }).map(function (x) { return { t: "Show in " + x.name, q: "Show " + (Q.iname || "") + " " + (Q.cust ? Q.cust.name : "") + " in " + x.name }; }); }
  function frees() { return Object.keys(W.P.cells).map(cell).filter(function (c) { return c.rack && !c.area && !c.other && !c.un && !W.S.by[c.code] && !act().lock(c.code); }); }
  function counts() { var P = W.P, S = W.S, sh = Object.keys(P.cells).filter(function (c) { return !P.cells[c].area && !P.cells[c].other; }); return { sh: sh.length, used: sh.filter(function (c) { return S.by[c]; }).length, free: frees().length, cbm: S.cbm + S.noLoc, noloc: S.noLoc, cust: Object.keys(S.cust).length }; }
  function pct(c) { var p = c.sh ? c.used / c.sh * 100 : 0; return (p > 0 && p < 1 ? "less than 1" : Math.round(p)) + " percent"; }
  function shelf(c) {
    var l = W.S.by[c] || [], x = cell(c), lk = act().lock(c); act().show({}); act().flyTo([x]); lower(); one(c);
    return { s: spot(c).replace(/^./, function (z) { return z.toUpperCase(); }) + (l.length ? ": " + l.slice(0, 3).map(function (b) { return qty([b]) + " of " + b.desc + ", " + b.custName; }).join("; ") + (l.length > 3 ? " and " + (l.length - 3) + " more" : "") + ". " + c1(cbm(l)) + (x.cap > 0 ? " of " + c1(x.cap) : "") + " CBM." : " is empty" + (x.un ? ", but it is closed." : lk ? ", but it is booked for " + (lk.cname || lk.custName || "a customer") + "." : ". It takes " + c1(x.cap) + " CBM.")), p: [c], big: c };
  }
  var oneT = 0;
  function one(c) { clearTimeout(oneT); var w = W; oneT = setTimeout(function () { if (W && W === w && on && cell(c) && W.S.by) { W.talkPick = c; act().pick(cell(c)); } }, 900); }
  function EXAMPLES() {
    var l = W ? Object.keys(W.S.cust).map(function (k) { return W.S.cust[k]; }).sort(function (a, b) { return b.cbm - a.cbm; }) : [];
    return ["Present the warehouse"].concat(l[0] ? ["Where are the goods of " + l[0].name + "?"] : [], ["Which shelves are free?", "Where can I put 5 CBM?", "What came in this week?", "What went out this week?", "What will expire in 30 days?", "Which goods are the oldest?", "Who is the biggest customer?", "Goods without a shelf"]);
  }

  // ------------------------------------------------------------------ the presentation: the warehouse introduces itself

  function present(my) {
    var c = counts(), l = Object.keys(W.S.cust).map(function (k) { return W.S.cust[k]; }).sort(function (a, b) { return b.cbm - a.cbm; }), steps = [];
    steps.push(function () { whole(); W.goal.r *= 0.86; W.tour = true; act().mark(); return { s: "Welcome to " + whn() + ". What you see is live: " + c1(c.cbm) + " CBM of goods, for " + many(c.cust, "customer") + ".", big: c1(c.cbm) + " CBM" }; });
    if (W.P.levels.length > 1) steps.push(function () { return { s: "The building has " + n0(c.sh) + " shelves on " + W.P.levels.length + " levels. " + n0(c.used) + " are used, " + pct(c) + ".", big: n0(c.sh) + " shelves" }; });
    if (l[0]) steps.push(function () { return DO.custs({ q: "biggest customer" }); });
    steps.push(function () { return DO.free({ fit: 0 }); });
    steps.push(function () { var r = DO.move({ q: "", t: "in", d: range("this week") }); return r; });
    steps.push(function () { var r = DO.move({ q: "", t: "out", d: range("this week") }); return r; });
    steps.push(function () { return DO.exp({ n: 30 }); });
    steps.push(function () { whole(); W.tour = true; act().mark(); return { s: "Every box you see is a real record, updated live. Now, ask me anything.", big: "Ask me anything", ch: EXAMPLES().slice(1, 6) }; });
    var i = 0, next = function () {
      if (my !== turn || !W || !on || i >= steps.length) { if (my === turn && box) box.classList.remove("tour"); return; }
      if (i === 0) box.classList.add("tour");
      var r = steps[i++](); r.q = "Presentation " + i + " / " + steps.length; if (i < steps.length) { r.ch = null; r.p = null; }
      say(r).then(function () { return new Promise(function (ok) { setTimeout(ok, 900); }); }).then(next);
    };
    if (W.date) act().date("");
    next();
  }

  // ------------------------------------------------------------------ voice

  function native(k) { return window.EZAndroid && typeof window.EZAndroid[k] === "function"; }
  function Rec() { return window.SpeechRecognition || window.webkitSpeechRecognition; }
  function lang() { return get("lang") || (/^en-/i.test(navigator.language || "") ? navigator.language : "en-US"); }
  function hush() { if (spoken) { var f = spoken; spoken = null; f(); } try { if (native("hush")) EZAndroid.hush(); else if (window.speechSynthesis) speechSynthesis.cancel(); } catch (x) {} }
  function talk(t) { // → promise: finished speaking (or time to read it)
    hush();
    return new Promise(function (ok) {
      var done = function () { clearTimeout(tm); if (spoken === done) spoken = null; ok(); }, mute = get("mute") === "1", tm;
      spoken = done;
      t = t.replace(/\bCBM\b/g, "C B M").replace(/(\d+) \+ (\d+) pcs/g, "$1, plus $2 pieces,").replace(/\bEZ\b/g, "easy");
      if (!mute && native("speak")) { tm = setTimeout(done, t.length * 110 + 5000); EZAndroid.speak(t, lang()); return; }
      var S = window.speechSynthesis;
      if (mute || !S || !window.SpeechSynthesisUtterance) { tm = setTimeout(done, Math.max(1800, t.length * 62)); return; }
      var u = new SpeechSynthesisUtterance(t), v = S.getVoices().filter(function (x) { return /^en/i.test(x.lang); });
      u.lang = lang(); u.voice = v.filter(function (x) { return x.lang.replace("_", "-") === u.lang && /natural|google|online/i.test(x.name); })[0] || v.filter(function (x) { return /natural|google|online/i.test(x.name); })[0] || null; u.rate = 1.02;
      u.onend = done; u.onerror = done; talk.u = u; // kept: some browsers forget the end of a sentence otherwise
      tm = setTimeout(done, t.length * 110 + 4000); S.speak(u);
    });
  }
  window.EZTalkSpoken = function () { if (spoken) spoken(); };
  /** the words heard; several guesses → the one the app understands best */
  function heard(list) { hearing = false; paint(); list = (list || []).filter(Boolean); if (!list.length) { note("I did not hear anything. Tap the microphone and speak."); return; } ask(list.map(function (t) { return { t: t, ok: parse(t).ok }; }).sort(function (a, b) { return b.ok - a.ok; })[0].t); }
  window.EZTalkHeard = function (json) { var l = []; try { l = JSON.parse(json); } catch (x) {} if (on) heard(l); };
  function listen() {
    turn++; hush(); wait = wait || null;
    if (hearing) { hearing = false; try { if (rec) rec.stop(); } catch (x) {} paint(); return; }
    if (native("listen")) { hearing = true; paint(); EZAndroid.listen(lang()); setTimeout(function () { if (hearing && !document.hidden && !rec) { hearing = false; paint(); } }, 20000); return; }
    var R = Rec();
    if (!R) { note(window.EZAndroid ? "The microphone needs the next app version. You can type your question." : "This browser can't listen. Use Chrome, or type your question."); var i = box.querySelector("input"); i.focus(); return; }
    rec = new R(); rec.lang = lang(); rec.interimResults = true; rec.maxAlternatives = 5; hearing = true; typed = ""; paint();
    var got = null, me = rec;
    rec.onresult = function (ev) { var r = ev.results[ev.results.length - 1], q = box && box.querySelector(".wt-q"); if (r.isFinal) { got = [].map.call(r, function (x) { return x.transcript; }); } else if (q) q.textContent = r[0].transcript; };
    rec.onerror = function (ev) { if (ev.error === "not-allowed" || ev.error === "service-not-allowed") got = "x"; };
    rec.onend = function () { if (rec !== me) return; rec = null; if (!on) return; if (got === "x") { hearing = false; paint(); note("The microphone is blocked. Allow it for this page in the browser, then tap again."); return; } if (hearing || got) heard(got); };
    try { rec.start(); } catch (x) { hearing = false; rec = null; paint(); note("The microphone could not start. Try again."); }
  }

  // ------------------------------------------------------------------ screen

  function ask(t) {
    t = String(t || "").trim(); if (!t || !W || !on) return;
    turn++; hush(); clearTimeout(oneT); W.talkPick = ""; box.classList.remove("tour"); box.querySelector("input").value = "";
    var Q = parse(t); if (["yes", "maybe"].indexOf(Q.k) < 0) wait = null;
    if (Q.k === "stop") { W.tour = false; act().mark(); show({ q: t, s: "OK." }); return; }
    if (Q.k === "tour") { if (Q.wh) go(Q.wh.id); present(turn); return; }
    var r; try { r = run(Q); } catch (x) { if (window.console) console.error(x); r = { s: "Sorry, something went wrong with this question. Please ask it in another way." }; }
    if (!r) return; r.q = t; say(r);
  }
  function say(r) { show(r); return talk(r.s); }
  function note(t) { if (box) show({ s: t }); }
  function show(r) {
    if (!box) return; W.wake = Date.now() + 2500;
    var p = r.p || [], h = (r.q ? '<div class="wt-q">' + e(r.q) + "</div>" : "") + (r.big ? '<div class="wt-big">' + e(r.big) + "</div>" : "") + '<p class="wt-s">' + e(r.s) + "</p>" + (r.note ? '<p class="wt-no">⚠ ' + e(r.note) + "</p>" : "");
    if (p.length) h += '<div class="wt-p">' + p.slice(0, 8).map(function (c) { return '<button data-wt="loc" data-v="' + e(c) + '">📍 ' + e(c) + "</button>"; }).join("") + (p.length > 8 ? "<span>+ " + n0(p.length - 8) + "</span>" : "") + "</div>";
    if (r.ch && r.ch.length) h += '<div class="wt-c">' + r.ch.map(function (c) { var o = c.t ? c : { t: c, q: c }; return '<button data-wt="ask" data-v="' + e(o.q) + '">' + e(o.t) + "</button>"; }).join("") + "</div>";
    var a = box.querySelector(".wt-a"); a.innerHTML = h; a.hidden = false; a.scrollTop = 0; a.classList.remove("in"); void a.offsetWidth; a.classList.add("in"); state = r;
  }
  var state = null;
  function paint() { if (!box) return; box.classList.toggle("hear", hearing); box.querySelector('[data-wt="mute"]').textContent = get("mute") === "1" ? "🔇" : "🔊"; if (hearing) { var a = box.querySelector(".wt-a"); a.hidden = false; a.innerHTML = '<div class="wt-w"><i></i><i></i><i></i><i></i><i></i></div><div class="wt-q">Listening… speak now</div>'; } }
  function start(fresh) {
    if (!W || !can()) return;
    on = true; W.talk = true; W.el.classList.add("talk");
    if (!box || !W.el.contains(box)) {
      box = document.createElement("div"); box.className = "wt";
      box.innerHTML = '<div class="wt-a" hidden></div><form class="wt-bar"><button type="button" data-wt="off" aria-label="Close">✕</button><input type="text" placeholder="Ask the warehouse…" autocomplete="off" enterkeyhint="send"><button type="button" data-wt="lang" class="wt-l" aria-label="Language of your voice"></button><button type="button" data-wt="mute" aria-label="Voice on or off">🔊</button><button type="button" data-wt="mic" class="wt-m" aria-label="Speak">🎙</button></form>';
      W.el.querySelector(".w3-bot").appendChild(box);
      box.addEventListener("click", click); box.querySelector("form").addEventListener("submit", function (ev) { ev.preventDefault(); var i = box.querySelector("input"), v = i.value; i.blur(); ask(v); });
    }
    box.querySelector(".wt-l").textContent = /IN$/i.test(lang()) ? "🇮🇳" : /GB$/i.test(lang()) ? "🇬🇧" : "🇺🇸"; paint();
    if (fresh) show({ s: "Hello boss. I am the warehouse. Ask me anything about the goods and the shelves.", ch: EXAMPLES() });
    act().fly(W.goal); W.wake = Date.now() + 2000;
  }
  function stop() { on = false; turn++; hush(); hearing = false; try { if (rec) rec.abort(); } catch (x) {} rec = null; clearTimeout(oneT); if (box) box.remove(); box = null; if (W) { W.talk = false; W.talkPick = ""; W.el.classList.remove("talk"); act().date(""); act().show({}); act().fly(act().home()); } }
  function click(ev) {
    var b = ev.target.closest("[data-wt]"); if (!b) return; var k = b.getAttribute("data-wt"), v = b.getAttribute("data-v");
    if (k === "ask") ask(v);
    else if (k === "off") stop();
    else if (k === "mic") listen();
    else if (k === "mute") { put("mute", get("mute") === "1" ? "" : "1"); if (get("mute") === "1") hush(); paint(); }
    else if (k === "lang") { var l = ["en-US", "en-IN", "en-GB"]; put("lang", l[(l.indexOf(lang()) + 1) % 3]); start(); A.toast("Your voice: English (" + { "en-US": "US", "en-IN": "India", "en-GB": "UK" }[lang()] + ")"); }
    else if (k === "loc" && cell(v)) { turn++; box.classList.remove("tour"); clearTimeout(oneT); W.talkPick = v; act().pick(cell(v), true); lower(); talk(spot(v)); }
  }

  window.EZTalk = {
    parse: parse, ask: ask, state: function () { return state; },
    /** the 3D opened (also after changing the warehouse) */
    on: function (w) {
      W = w; if (!can()) { on = false; return; }
      var b = document.createElement("button"); b.className = "w3-b wt-open"; b.setAttribute("aria-label", "Talk to the warehouse"); b.textContent = "🎙"; b.onclick = function (ev) { ev.stopPropagation(); if (on) stop(); else start(true); };
      w.el.querySelector(".w3-side").appendChild(b);
      var a = /\/ask$/.test(location.hash || "") && !on; box = null;
      if (on || a) start(a);
    },
    off: function () { W = null; box = null; if (!/^#\/w3(\/|$)/.test(location.hash || "")) { on = false; turn++; hush(); hearing = false; try { if (rec) rec.abort(); } catch (x) {} rec = null; } }
  };
  (window.EZModules = window.EZModules || []).push({
    under: "more",
    menu: function () { A = window.EZApp; return can() && window.EZ3D && EZ3D.act.whs().length ? [{ href: "#/w3//ask", label: "Talk to the warehouse (test)", icon: A.ICON.pin, note: "🔒 Only you · ask, and the 3D shows you the answer" }] : []; }
  });
})();
