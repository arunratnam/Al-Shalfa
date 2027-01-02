/*
 * Builds the claim PDF in the layout of the paper form EZ-OPS-FUEL-002,
 * followed by the receipt photos in the same order as the table.
 */
(function () {
  "use strict";

  var RED = [200, 16, 46], INK = [25, 25, 25], LINE = [125, 125, 125], FILL = [234, 234, 234], MUTED = [95, 95, 95];
  // other companies' builds use their own colour for headings
  var BC = /^#?([0-9a-f]{6})$/i.exec((window.EZ_CONFIG || {}).brandColor || "");
  if (BC) RED = [parseInt(BC[1].slice(0, 2), 16), parseInt(BC[1].slice(2, 4), 16), parseInt(BC[1].slice(4, 6), 16)];
  var M = 14, W = 182; // page margin and content width (mm)

  function d(iso) {
    if (!iso) return "";
    var p = String(iso).slice(0, 10).split("-");
    return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : iso;
  }

  function dt(ms) {
    return ms ? d(new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString()) : "";
  }

  function kd(n) {
    return n === undefined || n === null || n === "" || isNaN(n) ? "" : Number(n).toFixed(3);
  }

  function num(n, dec) {
    return n === undefined || n === null || n === "" || isNaN(n) ? "" : Number(n).toFixed(dec);
  }

  /** Writes text that fits its box: shrinks a little, then cuts with "…". */
  function fit(doc, text, x, y, maxW, size, opts) {
    text = String(text || "");
    var s = size;
    doc.setFontSize(s);
    while (doc.getTextWidth(text) > maxW && s > size - 2) {
      s -= 0.5;
      doc.setFontSize(s);
    }
    if (doc.getTextWidth(text) > maxW) {
      while (text.length > 1 && doc.getTextWidth(text + "…") > maxW) text = text.slice(0, -1);
      text += "…";
    }
    doc.text(text, x, y, opts || {});
    doc.setFontSize(size);
  }

  function section(doc, title, y) {
    doc.setFont("helvetica", "bolditalic");
    doc.setFontSize(11.5);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text(title, M, y);
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFont("helvetica", "normal");
  }

  function cell(doc, x, y, w, h, fill) {
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.setLineWidth(0.25);
    if (fill) {
      doc.setFillColor(FILL[0], FILL[1], FILL[2]);
      doc.rect(x, y, w, h, "FD");
    } else {
      doc.rect(x, y, w, h);
    }
  }

  /** A row of label/value pairs: cols = [[label, value, labelW, valueW], ...] */
  function pairRow(doc, y, h, cols) {
    var x = M;
    cols.forEach(function (c) {
      cell(doc, x, y, c[2], h, true);
      doc.setFontSize(9.5);
      doc.setFont("helvetica", "normal");
      doc.text(c[0], x + 2, y + h / 2 + 1.2);
      x += c[2];
      cell(doc, x, y, c[3], h, false);
      if (c[1] && typeof c[1] === "object" && c[1].image) {
        try {
          var props = doc.getImageProperties(c[1].image);
          var ih = h - 2, iw = Math.min(c[3] - 4, ih * props.width / props.height);
          ih = iw * props.height / props.width;
          doc.addImage(c[1].image, "PNG", x + 2, y + (h - ih) / 2, iw, ih);
        } catch (e) {}
      } else {
        doc.setFont("helvetica", "bold");
        fit(doc, c[1], x + 2, y + h / 2 + 1.2, c[3] - 4, 9.5);
        doc.setFont("helvetica", "normal");
      }
      x += c[3];
    });
  }

  var COLS = [
    ["No.", 12], ["Fuel Date", 24], ["Fuel Station", 50], ["Odometer (KM)", 26], ["Litres", 20], ["Amount (KD)", 26], ["Receipt", 24]
  ];

  function receiptHeader(doc, y) {
    var x = M;
    COLS.forEach(function (c) {
      cell(doc, x, y, c[1], 8, true);
      doc.setFontSize(9);
      doc.text(c[0], x + c[1] / 2, y + 5.2, { align: "center" });
      x += c[1];
    });
    return y + 8;
  }

  function receiptRow(doc, y, i, r, noPlate) {
    var h = 7, x = M;
    var vals = r ? [String(i + 1), d(r.date), (r.station || "") + (r.vehiclePlate && !noPlate ? " · " + r.vehiclePlate : ""), num(r.odometer, 0), num(r.litres, 2), kd(r.amount), ""] : [String(i + 1), "", "", "", "", "", ""];
    COLS.forEach(function (c, k) {
      cell(doc, x, y, c[1], h, false);
      doc.setFontSize(9);
      if (k === 6) {
        // receipt box: filled when a photo is attached
        doc.setDrawColor(INK[0], INK[1], INK[2]);
        doc.setFillColor(INK[0], INK[1], INK[2]);
        if (r && r.photoId) doc.rect(x + c[1] / 2 - 1.6, y + 1.9, 3.2, 3.2, "F");
        else doc.rect(x + c[1] / 2 - 1.6, y + 1.9, 3.2, 3.2);
      } else if (vals[k]) {
        if (k === 2) fit(doc, vals[k], x + 2, y + 4.8, c[1] - 4, 9);
        else fit(doc, vals[k], x + c[1] / 2, y + 4.8, c[1] - 3, 9, { align: "center" });
      }
      x += c[1];
    });
    return y + h;
  }

  function stamp(doc, claim, labels) {
    var s = labels[claim.status] || { label: claim.status };
    var colors = { approved: [21, 128, 61], paid: [21, 128, 61], rejected: [185, 28, 28], returned: [180, 83, 9] };
    var c = colors[claim.status] || [55, 65, 81];
    var text = s.label.toUpperCase();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    var w = doc.getTextWidth(text) + 8;
    doc.setDrawColor(c[0], c[1], c[2]);
    doc.setTextColor(c[0], c[1], c[2]);
    doc.setLineWidth(0.6);
    doc.roundedRect(M + W - w, 12, w, 9, 1.5, 1.5);
    doc.text(text, M + W - w / 2, 18, { align: "center" });
    doc.setFontSize(7.5);
    doc.setFont("helvetica", "normal");
    if (claim.status === "paid" && claim.paidAt) doc.text("on " + dt(claim.paidAt), M + W - w / 2, 24.5, { align: "center" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setLineWidth(0.25);
  }

  function footer(doc, claim) {
    var n = doc.getNumberOfPages(), all = n + (claim.more || 0); // more = pages of other PDFs added behind (8.9.178)
    for (var i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setFontSize(7.5);
      doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text((claim.claimNo || "") + "  ·  Generated " + dt(Date.now()) + " " + new Date().toTimeString().slice(0, 5), M, 290);
      doc.text("Page " + i + " of " + all, M + W, 290, { align: "right" });
      doc.setTextColor(INK[0], INK[1], INK[2]);
    }
  }

  /** D. driver declaration and E. company verification, then the "Company Use Only" line. */
  /** 9.0: the company stamp (settings/stamp → window.EZStamp) centred at cx, cy, longest side `size` mm. */
  function coStamp(doc, cx, cy, size) {
    var s = window.EZStamp;
    if (!s) return;
    try {
      var p = doc.getImageProperties(s), k = (size || 24) / Math.max(p.width, p.height), w = p.width * k, h = p.height * k;
      doc.addImage(s, "PNG", cx - w / 2, cy - h / 2, w, h, "ezcostamp");
      doc.__ezStamped = true;
    } catch (e) {}
  }
  /** 8.9.109 (owner: "always use our stamp on every document"): any PDF made in the app that has not put the company stamp anywhere gets it
   *  at the bottom right of its last page when it is saved / shared (jsPDF "initialized" hook wraps doc.output). Labels / stickers set doc.__noStamp. */
  (function () {
    var J = window.jspdf && window.jspdf.jsPDF;
    if (!J || !J.API || !J.API.events || J.__ezStampHook) return;
    J.__ezStampHook = true;
    J.API.events.push(["initialized", function () {
      var doc = this, out = doc.output;
      doc.output = function () {
        if (window.EZStamp && !doc.__ezStamped && !doc.__noStamp) {
          try {
            var n = doc.getNumberOfPages(), ps = doc.internal.pageSize, pw = ps.getWidth(), ph = ps.getHeight();
            if (pw > 120 && ph > 120) { doc.setPage(n); coStamp(doc, pw - 32, ph - 34, 26); }
          } catch (e) {}
        }
        return out.apply(doc, arguments);
      };
    }]);
  })();
  function signOff(doc, claim, y) {
    // ---- D ----
    y += 7;
    section(doc, "D. DRIVER DECLARATION", y);
    doc.setFontSize(9.5);
    var decl = doc.splitTextToSize("I confirm that all fuel receipts listed above relate to the company vehicle and that the information provided is correct. All original receipts are attached.", W);
    doc.text(decl, M, y + 5);
    y += 5 + decl.length * 4.2 + 3;
    doc.setFont("helvetica", "bolditalic");
    doc.setFontSize(10.5);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("Driver Sign-off", M, y);
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFont("helvetica", "normal");
    y += 2;
    pairRow(doc, y, 13, [["Driver Signature", claim.driverSignature ? { image: claim.driverSignature } : "", 34, 62],
      ["Date", claim.submittedAt ? dt(claim.submittedAt) : "", 34, 52]]);
    y += 13;

    // ---- E ----
    y += 7;
    section(doc, "E. COMPANY VERIFICATION & APPROVAL", y);
    y += 2;
    pairRow(doc, y, 8, [["Verified By", claim.verifiedBy || "", 34, 62], ["Date", claim.verifiedAt ? dt(claim.verifiedAt) : "", 34, 52]]);
    y += 8;
    pairRow(doc, y, 8, [["Approved By", claim.approvedBy || "", 34, 62], ["Date", claim.approvedAt ? dt(claim.approvedAt) : "", 34, 52]]);
    y += 8;
    var remarks = claim.remarks || "";
    if (claim.status === "paid" && claim.paidRef) remarks = (remarks ? remarks + " · " : "") + "Paid, ref. " + claim.paidRef;
    // 8.9.100: with a company stamp the box shows the stamp (no signature); without one, the approver's signature
    var stampOn = !!window.EZStamp; // 8.9.109: always
    pairRow(doc, y, 14, [["Signature / Stamp", !stampOn && claim.approverSignature ? { image: claim.approverSignature } : "", 34, 62], ["Remarks", "", 34, 52]]);
    if (stampOn) coStamp(doc, M + 34 + 31, y + 7, 22);
    if (remarks) {
      doc.setFontSize(8.5);
      var rl = doc.splitTextToSize(remarks, 48).slice(0, 3);
      doc.text(rl, M + 34 + 62 + 34 + 2, y + 4.5);
    }
    y += 14;
    if (claim.status === "paid" && claim.receivedAt) {
      // 8.9.99: the driver's signed confirmation that the money was received
      pairRow(doc, y, 14, [["Received By", claim.receivedSig ? { image: claim.receivedSig } : (claim.receivedName || ""), 34, 62],
        ["Date", dt(claim.receivedAt) + (claim.paidMethod ? " · " + claim.paidMethod : ""), 34, 52]]);
      y += 14;
    }

    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    doc.text("Company Use Only – Attach all original fuel receipts in the same order as listed above.", 105, y + 6, { align: "center" });
    doc.setFont("helvetica", "normal");

    return y;
  }

  /* 8.9.50: a claim with bills of several vehicles – every vehicle on its own: its receipts, its own odometer from – to, km, km/L and money. */
  // 8.9.56 (owner: "flat – use our red theme, but professional, a blend"): soft red tint band, solid red accent, red vehicle name; subtotal light grey, KD in red.
  function tint(c, k) { return [Math.round(255 - (255 - c[0]) * k), Math.round(255 - (255 - c[1]) * k), Math.round(255 - (255 - c[2]) * k)]; }
  function vehBar(doc, y, g, n, of) {
    var bg = tint(RED, 0.09), bd = tint(RED, 0.35), H = 9;
    doc.setDrawColor(bd[0], bd[1], bd[2]);
    doc.setFillColor(bg[0], bg[1], bg[2]);
    doc.rect(M, y, W, H, "FD");
    doc.setFillColor(RED[0], RED[1], RED[2]);
    doc.rect(M, y, 1.8, H, "F");
    var x = M + 4.5, by = y + 6;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    var lead = "VEHICLE " + n + " OF " + of;
    doc.text(lead, x, by);
    x += doc.getTextWidth(lead) + 3;
    doc.setDrawColor(bd[0], bd[1], bd[2]);
    doc.line(x, y + 2, x, y + H - 2);
    x += 3;
    doc.setFontSize(11);
    doc.setTextColor(INK[0], INK[1], INK[2]);
    var head = (g.plate || (g.own ? "Own vehicle" : "Company vehicle")) + (g.name ? "  " + g.name : "");
    fit(doc, head, x, by, 70, 11);
    x += Math.min(70, doc.getTextWidth(head)) + 4;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(60, 60, 60);
    fit(doc, (g.own ? "Own vehicle" + (g.who ? " of " + g.who : "") : "Company vehicle") + (g.fuelName ? "  ·  " + g.fuelName : ""), x, by, M + W - 22 - x, 9.5);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text(g.count + (g.count === 1 ? " bill" : " bills"), M + W - 3, by, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.setFontSize(9);
    return y + H;
  }
  function vehSub(doc, y, g) {
    var H = 8;
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.setFillColor(245, 245, 246);
    doc.rect(M, y, W, H, "FD");
    var odo = g.startOdo != null ? Number(g.startOdo).toLocaleString("en-US") + " – " + Number(g.endOdo).toLocaleString("en-US") + " km" : "—";
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.text("Subtotal", M + 4.5, y + 5.4);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(50, 50, 50);
    fit(doc, odo + "   |   " + (g.km ? Number(g.km).toLocaleString("en-US") + " km run" : "no km yet") + (g.kmpl ? "   |   " + Number(g.kmpl).toFixed(1) + " km/L" : ""), M + 22, y + 5.4, 94, 9.5);
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(num(g.litres, 2) + " L", M + 12 + 24 + 50 + 26 + 10, y + 5.4, { align: "center" });
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text(kd(g.amount), M + 12 + 24 + 50 + 26 + 20 + 13, y + 5.4, { align: "center" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    return y + H;
  }
  function multiVehicle(doc, claim, gs, photos, y, t) {
    var receipts = claim.receipts || [], order = [], n = 0;
    gs.forEach(function (g) { g.fuelName = { petrol: "Petrol", super: "Super petrol", diesel: "Diesel", superDiesel: "Super diesel" }[g.fuelType] || ""; });
    function room(h, title) {
      if (y + h <= 280) return;
      doc.addPage();
      y = 18;
      if (title) { section(doc, title, y); y = receiptHeader(doc, y + 2); }
    }
    // ---- B: receipts grouped by vehicle ----
    y += 7;
    section(doc, "B. FUEL RECEIPT DETAILS – BY VEHICLE", y);
    y = receiptHeader(doc, y + 2);
    gs.forEach(function (g, gi) {
      room(9 + 7 + 8, "B. FUEL RECEIPT DETAILS (continued)");
      y = vehBar(doc, y, g, gi + 1, gs.length);
      g.rows.forEach(function (ri) {
        room(7, "B. FUEL RECEIPT DETAILS (continued)");
        order.push({ r: receipts[ri], k: ri, n: n + 1, g: g });
        y = receiptRow(doc, y, n++, receipts[ri], true);
      });
      room(8, "B. FUEL RECEIPT DETAILS (continued)");
      y = vehSub(doc, y, g);
    });
    // ---- C: summary + one line per vehicle ----
    var km = 0, kmL = 0;
    gs.forEach(function (g) { km += Number(g.km) || 0; if (g.km && g.kmpl) kmL += g.km / g.kmpl; });
    room(7 + 2 + 16 + 8 + 7 * (gs.length + 1) + 4);
    y += 7;
    section(doc, "C. SUBMISSION SUMMARY", y);
    y += 2;
    pairRow(doc, y, 8, [["Number of Receipts", String(t.count), 42, 54], ["Total Litres", num(t.litres, 2), 42, 44]]);
    y += 8;
    var approved = claim.amountApproved !== undefined && claim.amountApproved !== null && claim.amountApproved !== "" ? kd(claim.amountApproved) + " KD" : "";
    pairRow(doc, y, 8, [["Total Amount Submitted", kd(t.amount) + " KD", 42, 54], ["Amount Approved", approved, 42, 44]]);
    y += 8;
    var rows = gs.map(function (g) {
      return [g.label || g.plate, g.count, g.startOdo != null ? Number(g.startOdo).toLocaleString("en-US") + " – " + Number(g.endOdo).toLocaleString("en-US") : "—",
        g.km ? Number(g.km).toLocaleString("en-US") : "—", num(g.litres, 2), kd(g.amount), g.kmpl ? Number(g.kmpl).toFixed(1) : "—"];
    });
    rows.push(["Total · " + gs.length + " vehicles", t.count, "each vehicle on its own", km ? km.toLocaleString("en-US") : "—", num(t.litres, 2), kd(t.amount), km && kmL ? (km / kmL).toFixed(1) : "—"]);
    y = table(doc, y + 1, [["Vehicle", 44, "left"], ["Bills", 12], ["Odometer from – to", 46], ["Distance km", 22], ["Litres", 18], ["Amount KD", 22], ["km/L", 18]], rows, { boldLast: true });
    // ---- D / E ----
    if (y + 100 > 282) { doc.addPage(); y = 16; }
    y = signOff(doc, claim, y);
    // ---- photos in the same order as the table ----
    var withPhotos = order.filter(function (o) { return photos && photos[o.k]; });
    for (var p = 0; p < withPhotos.length; p++) {
      if (p % 2 === 0) { doc.addPage(); section(doc, "ATTACHED FUEL RECEIPTS  ·  " + (claim.claimNo || ""), 16); }
      var slotY = p % 2 === 0 ? 22 : 156, item = withPhotos[p], img = photos[item.k];
      doc.setFontSize(9.5);
      doc.setFont("helvetica", "bold");
      doc.text("Receipt " + item.n, M, slotY + 4);
      doc.setFont("helvetica", "normal");
      fit(doc, [(item.g.plate || (item.g.own ? "Own vehicle" : "")) + (item.g.name ? " " + item.g.name : "") + (item.g.own && item.g.who ? " (" + item.g.who + ")" : ""), d(item.r.date), item.r.station || "", kd(item.r.amount) + " KD", num(item.r.litres, 2) + " L"].join("   ·   "), M + 22, slotY + 4, W - 22, 9.5);
      try {
        var props = doc.getImageProperties(img), sc = Math.min(W / props.width, 118 / props.height), iw = props.width * sc, ih = props.height * sc;
        doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
        doc.addImage(img, "JPEG", M + (W - iw) / 2, slotY + 7, iw, ih);
        doc.rect(M + (W - iw) / 2, slotY + 7, iw, ih);
      } catch (e) { doc.text("(photo could not be added)", M, slotY + 14); }
    }
    footer(doc, claim);
    return doc;
  }

  /**
   * claim: claim object; photos: array of data URLs (same order as claim.receipts, null when none)
   * cfg: EZ_CONFIG; labels: status labels. Returns a jsPDF document.
   */
  function build(claim, photos, cfg, labels) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    doc.setProperties({ title: (cfg.formTitle || "Fuel Expense Submission Form") + " " + (claim.claimNo || ""), author: cfg.companyName || "" });
    var receipts = claim.receipts || [];
    var t = window.EZStore.totals(receipts);

    // ---- header ----
    if (window.EZ_LOGO) {
      try {
        doc.addImage(window.EZ_LOGO, "PNG", 105 - 25, 9, 50, 50 * (window.EZ_LOGO_RATIO || 134 / 308));
      } catch (e) {}
    }
    if (["approved", "paid", "returned", "rejected"].indexOf(claim.status) >= 0) stamp(doc, claim, labels);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text((cfg.formTitle || "Fuel Expense Submission Form").toUpperCase(), 105, 38, { align: "center" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.text("Document No.: " + cfg.docNo + " | Version: " + cfg.docVersion, M, 44.5);
    doc.setFont("helvetica", "bold");
    doc.text("Claim No.: " + (claim.claimNo || "—"), M + W, 44.5, { align: "right" });
    doc.setFont("helvetica", "normal");

    // ---- A ----
    var y = 51.5;
    section(doc, "A. DRIVER & SUBMISSION DETAILS", y);
    y += 2;
    pairRow(doc, y, 8, [["Driver Name", claim.driverName, 34, 62], ["Employee ID", claim.employeeId, 34, 52]]);
    y += 8;
    var gs = claim.vehGroups && claim.vehGroups.length > 1 ? claim.vehGroups : null;
    var vno = claim.vehicle;
    if (gs) { vno = gs.map(function (g) { return g.plate || (g.own ? "Own" : "?"); }).join(", "); if (vno.length > 34) vno = gs.length + " vehicles – see section B"; }
    pairRow(doc, y, 8, [[gs ? "Vehicles (" + gs.length + ")" : "Vehicle Number", vno, 34, 62], ["Department", claim.department, 34, 52]]);
    y += 8;
    pairRow(doc, y, 8, [["Submission Period", "From: " + d(claim.periodFrom) + "   To: " + d(claim.periodTo), 34, 62],
      ["Submission Date", d(claim.submissionDate), 34, 52]]);
    y += 8;

    if (gs) return multiVehicle(doc, claim, gs, photos, y, t);

    // ---- B ----
    y += 7;
    section(doc, "B. FUEL RECEIPT DETAILS", y);
    y = receiptHeader(doc, y + 2);
    for (var i = 0; i < 10; i++) y = receiptRow(doc, y, i, receipts[i]);
    if (receipts.length > 10) {
      doc.setFontSize(8);
      doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text("Receipts 11–" + receipts.length + " continue on the next page.", M, y + 3.5);
      doc.setTextColor(INK[0], INK[1], INK[2]);
    }

    // ---- C ----
    y += 7;
    section(doc, "C. SUBMISSION SUMMARY", y);
    y += 2;
    pairRow(doc, y, 8, [["Number of Receipts", String(t.count), 42, 54], ["Total Litres", num(t.litres, 2), 42, 44]]);
    y += 8;
    var approved = claim.amountApproved !== undefined && claim.amountApproved !== null && claim.amountApproved !== "" ? kd(claim.amountApproved) + " KD" : "";
    pairRow(doc, y, 8, [["Total Amount Submitted", kd(t.amount) + " KD", 42, 54], ["Amount Approved", approved, 42, 44]]);
    y += 8;
    var mi = claim.mileage;
    if (mi && mi.km) {
      pairRow(doc, y, 8, [["Distance Driven", Number(mi.km).toLocaleString("en-US") + " km (" + Number(mi.startOdo).toLocaleString("en-US") + " – " + Number(mi.endOdo).toLocaleString("en-US") + ")", 42, 54],
        ["Average Mileage", (mi.kmpl ? mi.kmpl.toFixed(1) + " km/L" : "—") + (mi.ppl ? "  ·  " + mi.ppl.toFixed(3) + " KD/L" : ""), 42, 44]]);
      y += 8;
    }

    y = signOff(doc, claim, y);

    // ---- receipts 11+ ----
    if (receipts.length > 10) {
      for (var start = 10; start < receipts.length; start += 30) {
        doc.addPage();
        section(doc, "B. FUEL RECEIPT DETAILS (continued)", 18);
        var yy = receiptHeader(doc, 20);
        for (var j = start; j < Math.min(receipts.length, start + 30); j++) yy = receiptRow(doc, yy, j, receipts[j]);
      }
    }

    // ---- photos, two per page ----
    var withPhotos = [];
    receipts.forEach(function (r, k) {
      if (photos && photos[k]) withPhotos.push({ r: r, k: k, img: photos[k] });
    });
    for (var p = 0; p < withPhotos.length; p++) {
      if (p % 2 === 0) {
        doc.addPage();
        section(doc, "ATTACHED FUEL RECEIPTS  ·  " + (claim.claimNo || ""), 16);
      }
      var slotY = p % 2 === 0 ? 22 : 156, slotH = 128;
      var item = withPhotos[p];
      doc.setFontSize(9.5);
      doc.setFont("helvetica", "bold");
      doc.text("Receipt " + (item.k + 1), M, slotY + 4);
      doc.setFont("helvetica", "normal");
      doc.text([d(item.r.date), item.r.station || "", kd(item.r.amount) + " KD", num(item.r.litres, 2) + " L"].join("   ·   "), M + 22, slotY + 4);
      try {
        var props = doc.getImageProperties(item.img);
        var maxW = W, maxH = slotH - 10;
        var s = Math.min(maxW / props.width, maxH / props.height);
        var iw = props.width * s, ih = props.height * s;
        doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
        doc.addImage(item.img, "JPEG", M + (W - iw) / 2, slotY + 7, iw, ih);
        doc.rect(M + (W - iw) / 2, slotY + 7, iw, ih);
      } catch (e) {
        doc.text("(photo could not be added)", M, slotY + 14);
      }
    }

    footer(doc, claim);
    return doc;
  }

  // ------------------------------------------------------------------ monthly report

  /** Draws a table with a header row, repeating the header on new pages. cols = [[title, width, align]] */
  function table(doc, y, cols, rows, opts) {
    opts = opts || {};
    var rh = 7;
    function head() {
      var x = M;
      if (opts.corp) {
        doc.setFillColor(CORP_HEAD[0], CORP_HEAD[1], CORP_HEAD[2]);
        doc.rect(M, y, cols.reduce(function (t, c) { return t + c[1]; }, 0), 8, "F");
        doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold");
        cols.forEach(function (c) {
          var al = c[2] === "left" ? { x: x + 2, o: {} } : c[2] === "right" ? { x: x + c[1] - 2, o: { align: "right" } } : { x: x + c[1] / 2, o: { align: "center" } };
          fit(doc, String(c[0]).toUpperCase(), al.x, y + 5.2, c[1] - 3, 7.3, al.o);
          x += c[1];
        });
        doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "normal");
        y += 8;
        return;
      }
      cols.forEach(function (c) {
        cell(doc, x, y, c[1], 8, true);
        doc.setFontSize(8.5);
        doc.setFont("helvetica", "bold");
        doc.text(c[0], x + c[1] / 2, y + 5.2, { align: "center" });
        doc.setFont("helvetica", "normal");
        x += c[1];
      });
      y += 8;
    }
    head();
    rows.forEach(function (r, ri) {
      // 8.9.120: opts.wrap – a cell with "\n" is drawn one line under the other (pallet IDs never cut); the row grows
      var nl = 1;
      if (opts.wrap) r.forEach(function (v) { if (v !== undefined && v !== null) nl = Math.max(nl, String(v).split("\n").length); });
      var rh = nl > 1 ? 3.4 + nl * 3.5 : 7;
      if (y + rh > 280) {
        doc.addPage();
        y = opts.onPage ? opts.onPage(doc) : 16;
        head();
      }
      var x = M, bold = opts.boldLast && ri === rows.length - 1;
      if (opts.corp) {
        var tw = cols.reduce(function (t, c) { return t + c[1]; }, 0);
        if (bold) doc.setFillColor(CORP_TOT[0], CORP_TOT[1], CORP_TOT[2]); else if (ri % 2) doc.setFillColor(CORP_ZEB[0], CORP_ZEB[1], CORP_ZEB[2]); else doc.setFillColor(255, 255, 255);
        doc.rect(M, y, tw, rh, "F");
        doc.setDrawColor(bold ? RED[0] : 222, bold ? RED[1] : 222, bold ? RED[2] : 222); doc.setLineWidth(bold ? 0.4 : 0.15);
        doc.line(M, y + rh, M + tw, y + rh);
        if (bold) doc.setTextColor(RED[0], RED[1], RED[2]);
      }
      cols.forEach(function (c, k) {
        if (opts.corp) {
          // drawn above
        } else if (bold) {
          doc.setFillColor(FILL[0], FILL[1], FILL[2]);
          doc.rect(x, y, c[1], rh, "FD");
        } else {
          cell(doc, x, y, c[1], rh, false);
        }
        doc.setFont("helvetica", bold ? "bold" : "normal");
        var v = r[k] === undefined || r[k] === null ? "" : String(r[k]);
        if (v && opts.wrap && v.indexOf("\n") >= 0) {
          var ls = v.split("\n"), ty = y + 4.4 + (rh - 3.4 - ls.length * 3.5) / 2;
          ls.forEach(function (ln, li) {
            var yy = ty + li * 3.5;
            if (c[2] === "left") fit(doc, ln, x + 2, yy, c[1] - 4, 7.5);
            else if (c[2] === "right") fit(doc, ln, x + c[1] - 2, yy, c[1] - 4, 7.5, { align: "right" });
            else fit(doc, ln, x + c[1] / 2, yy, c[1] - 3, 7.5, { align: "center" });
          });
        } else if (v) {
          var vy = y + 4.8 + (rh - 7) / 2;
          if (c[2] === "left") fit(doc, v, x + 2, vy, c[1] - 4, 8.5);
          else if (c[2] === "right") fit(doc, v, x + c[1] - 2, vy, c[1] - 4, 8.5, { align: "right" });
          else fit(doc, v, x + c[1] / 2, vy, c[1] - 3, 8.5, { align: "center" });
        }
        x += c[1];
      });
      doc.setFont("helvetica", "normal");
      if (opts.corp) doc.setTextColor(INK[0], INK[1], INK[2]);
      y += rh;
    });
    return y;
  }

  /* ---------- 8.9.133 corporate report parts (stock reports): letterhead, title band, customer card, KPI tiles, sign-off, footer ---------- */
  var CORP_HEAD = [38, 42, 52], CORP_ZEB = [246, 246, 248], CORP_TOT = [252, 236, 238];
  function corpCo(cfg) { var p = (cfg && cfg.proposal) || {}; return { name: p.legalName || (cfg && cfg.companyName) || "", office: p.office || [], phone: p.phone || "", email: p.email || (cfg && cfg.contactEmail) || "", web: p.web || "" }; }
  function cT(t) { return String(t === undefined || t === null ? "" : t).replace(/[−–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/·/g, "|").replace(/→/g, "->"); }
  /** full letterhead + dark title band + meta boxes; returns y */
  function corpHead(doc, cfg, title, meta) {
    var co = corpCo(cfg);
    doc.setFillColor(RED[0], RED[1], RED[2]); doc.rect(0, 0, 210, 3, "F");
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 8, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
    doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(INK[0], INK[1], INK[2]);
    fit(doc, cT(co.name), M + W, 11, 120, 9.5, { align: "right" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    var ln = co.office.map(cT).join(", "); if (ln) fit(doc, ln, M + W, 15.5, 130, 7.5, { align: "right" });
    var ct = [co.phone ? "T: " + co.phone : "", co.email, co.web].filter(Boolean).join("   |   "); if (ct) doc.text(cT(ct), M + W, 19.5, { align: "right" });
    doc.setDrawColor(225, 225, 225); doc.setLineWidth(0.3); doc.line(M, 26, M + W, 26);
    // title band
    doc.setFillColor(CORP_HEAD[0], CORP_HEAD[1], CORP_HEAD[2]); doc.rect(M, 30, W, 13, "F");
    doc.setFillColor(RED[0], RED[1], RED[2]); doc.rect(M, 30, 2.2, 13, "F");
    doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(14);
    doc.text(cT(title), M + 6, 38.6);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8);
    if (meta.ref) doc.text("Ref: " + cT(meta.ref), M + W - 4, 35.6, { align: "right" });
    doc.text(meta.tag || "CONFIDENTIAL", M + W - 4, 40.4, { align: "right" });
    // meta boxes
    var cells = meta.cells || [], cw = W / Math.max(1, cells.length), y = 46;
    cells.forEach(function (c, i) {
      var x = M + i * cw;
      doc.setFillColor(CORP_ZEB[0], CORP_ZEB[1], CORP_ZEB[2]); doc.rect(x + (i ? 1 : 0), y, cw - (i ? 1 : 0), 12, "F");
      doc.setFontSize(6.8); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]); doc.setFont("helvetica", "normal");
      doc.text(cT(c[0]).toUpperCase(), x + 3, y + 4.4);
      doc.setFont("helvetica", "bold"); doc.setTextColor(INK[0], INK[1], INK[2]);
      fit(doc, cT(c[1]), x + 3, y + 9.6, cw - 6, 9);
    });
    doc.setFont("helvetica", "normal"); doc.setTextColor(INK[0], INK[1], INK[2]);
    return y + 18;
  }
  /** small running header on later pages; returns y */
  function corpRun(doc, cfg, title) {
    doc.setFillColor(RED[0], RED[1], RED[2]); doc.rect(0, 0, 210, 2, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.text(cT(title), M, 9);
    doc.setFont("helvetica", "normal"); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text(cT(corpCo(cfg).name), M + W, 9, { align: "right" });
    doc.setDrawColor(225, 225, 225); doc.setLineWidth(0.3); doc.line(M, 11.5, M + W, 11.5);
    doc.setTextColor(INK[0], INK[1], INK[2]);
    return 16;
  }
  /** section heading: red marker + bold title + rule */
  function corpSec(doc, title, y, right) {
    doc.setFillColor(RED[0], RED[1], RED[2]); doc.rect(M, y - 3.6, 1.6, 4.6, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(INK[0], INK[1], INK[2]);
    fit(doc, cT(title).toUpperCase(), M + 4, y, right ? W - 70 : W - 6, 10);
    if (right) { doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]); fit(doc, cT(right), M + W, y, 68, 8, { align: "right" }); }
    doc.setDrawColor(RED[0], RED[1], RED[2]); doc.setLineWidth(0.3); doc.line(M, y + 2, M + W, y + 2);
    doc.setFont("helvetica", "normal"); doc.setTextColor(INK[0], INK[1], INK[2]);
    return y + 6;
  }
  /** customer details card: c = customer doc {name, contact, phone, email, crNo, address}, side = [[label, value]] */
  function corpCust(doc, y, c, side, sideTtl) {
    c = c || {};
    var addr = doc.splitTextToSize(cT(c.address || "-"), 66).slice(0, 3);
    var left = [["Customer", c.name || "-"], ["Contact person", c.contact || "-"], ["Phone", c.phone || "-"], ["Email", c.email || "-"], ["CR / Civil ID", c.crNo || "-"]];
    var h = 10 + Math.max(left.length * 5.2 + addr.length * 4 + 3, (side || []).length * 5.2) + 3;
    doc.setDrawColor(215, 215, 220); doc.setLineWidth(0.3); doc.rect(M, y, W, h);
    doc.setFillColor(CORP_TOT[0], CORP_TOT[1], CORP_TOT[2]); doc.rect(M, y, W, 7, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("CUSTOMER DETAILS", M + 3, y + 4.8); doc.text(sideTtl || "STORAGE SUMMARY", M + 104, y + 4.8);
    doc.setDrawColor(230, 230, 230); doc.line(M + 101, y + 9, M + 101, y + h - 2);
    var row = function (x, yy, l, v, lw, vw, big) {
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]); doc.text(cT(l), x, yy);
      doc.setFont("helvetica", "bold"); doc.setTextColor(INK[0], INK[1], INK[2]); fit(doc, cT(v), x + lw, yy, vw, big ? 10 : 8.5);
    };
    var yy = y + 12.5;
    left.forEach(function (r, i) { row(M + 3, yy, r[0], r[1], 24, 72, i === 0); yy += 5.2; });
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]); doc.text("Address", M + 3, yy);
    doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.setTextColor(INK[0], INK[1], INK[2]);
    addr.forEach(function (a, i) { doc.text(a, M + 27, yy + i * 4); });
    yy = y + 12.5;
    (side || []).forEach(function (r) { row(M + 104, yy, r[0], r[1], 32, 42); yy += 5.2; });
    doc.setFont("helvetica", "normal"); doc.setTextColor(INK[0], INK[1], INK[2]);
    return y + h + 6;
  }
  /** KPI tiles: t = [[label, value, sub]] */
  function corpKpi(doc, y, t) {
    var gap = 2.5, w = (W - gap * (t.length - 1)) / t.length;
    t.forEach(function (k, i) {
      var x = M + i * (w + gap);
      doc.setFillColor(i === 0 ? RED[0] : CORP_ZEB[0], i === 0 ? RED[1] : CORP_ZEB[1], i === 0 ? RED[2] : CORP_ZEB[2]);
      doc.roundedRect(x, y, w, 17, 1.5, 1.5, "F");
      if (i) { doc.setFillColor(RED[0], RED[1], RED[2]); doc.rect(x, y + 3, 0.9, 11, "F"); }
      doc.setFont("helvetica", "normal"); doc.setFontSize(6.8);
      if (i === 0) doc.setTextColor(255, 255, 255); else doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      fit(doc, cT(k[0]).toUpperCase(), x + 3, y + 5, w - 5, 6.8);
      doc.setFont("helvetica", "bold"); if (i !== 0) doc.setTextColor(INK[0], INK[1], INK[2]);
      fit(doc, cT(k[1]), x + 3, y + 12, w - 5, 13);
      if (k[2]) { doc.setFont("helvetica", "normal"); doc.setFontSize(6.5); fit(doc, cT(k[2]), x + 3, y + 15.4, w - 5, 6.5); }
    });
    doc.setFont("helvetica", "normal"); doc.setTextColor(INK[0], INK[1], INK[2]);
    return y + 23;
  }
  /** sign-off: Prepared by / Checked by / Authorised signatory (company stamp) + note */
  function corpSign(doc, y, o, note, cfg, runTitle) {
    if (y > (o.online ? 250 : 228)) { doc.addPage(); y = corpRun(doc, cfg, runTitle); }
    y = corpSec(doc, o.online ? "Notes" : "Certification", y + 4);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    var nl = doc.splitTextToSize(cT(note), W); doc.text(nl, M, y + 2); y += nl.length * 3.6 + 4;
    if (o.online) { doc.setFont("helvetica", "bold"); doc.setTextColor(INK[0], INK[1], INK[2]); doc.text("Computer generated from the customer login - no signature needed. For a signed and stamped copy please contact us.", M, y + 1); doc.setFont("helvetica", "normal"); return y + 6; }
    var bw = (W - 6) / 3, labs = [["Prepared by", o.by || ""], ["Checked by", ""], ["Authorised signatory", "Company stamp & signature"]];
    labs.forEach(function (l, i) {
      var x = M + i * (bw + 3);
      doc.setDrawColor(215, 215, 220); doc.setLineWidth(0.3); doc.rect(x, y, bw, 30);
      doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(RED[0], RED[1], RED[2]); doc.text(l[0].toUpperCase(), x + 3, y + 5);
      if (i === 2) coStamp(doc, x + bw / 2, y + 15, 20);
      doc.setDrawColor(170, 170, 170); doc.line(x + 3, y + 23, x + bw - 3, y + 23);
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(INK[0], INK[1], INK[2]);
      fit(doc, cT(l[1] || "Name / signature"), x + 3, y + 27, bw - 6, 7.5);
      if (i === 0) { doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]); doc.text("Date: " + d(o.today || ""), x + bw - 3, y + 5, { align: "right" }); }
    });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    return y + 34;
  }
  function corpFoot(doc, cfg, label) {
    var n = doc.getNumberOfPages(), co = corpCo(cfg), gen = dt(Date.now()) + " " + new Date().toTimeString().slice(0, 5);
    for (var i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setDrawColor(RED[0], RED[1], RED[2]); doc.setLineWidth(0.4); doc.line(M, 284, M + W, 284);
      doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text(cT(co.name), M, 288);
      doc.text(cT(label) + "  |  Generated " + gen, M, 291.5);
      doc.text("Page " + i + " of " + n, M + W, 288, { align: "right" });
      doc.text("System generated report", M + W, 291.5, { align: "right" });
    }
    doc.setTextColor(INK[0], INK[1], INK[2]);
  }
  function corpRef(pfx, o) { return pfx + "-" + String(o.today || "").replace(/-/g, "") + "-" + new Date().toTimeString().slice(0, 5).replace(":", ""); }

  /**
   * rep: { month, label, bills: [{date, station, odometer, distance, litres, amount, kmpl, claimNo}], totals, claims }
   * photos: data URLs in the same order as rep.bills (or nulls). profile: the driver.
   */
  function buildMonthly(rep, photos, profile, cfg, labels) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var t = rep.totals;
    doc.setProperties({ title: "Monthly fuel report " + rep.label + " " + (profile.name || ""), author: cfg.companyName || "" });

    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", 105 - 25, 9, 50, 50 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("MONTHLY FUEL REPORT", 105, 38, { align: "center" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(11);
    doc.text(rep.label.toUpperCase(), 105, 44, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text("Fuel bills summary · reference form " + cfg.docNo, 105, 49, { align: "center" });
    doc.setTextColor(INK[0], INK[1], INK[2]);

    var y = 57;
    section(doc, "A. DRIVER DETAILS", y);
    y += 2;
    pairRow(doc, y, 8, [["Driver Name", profile.name, 34, 62], ["Employee ID", profile.employeeId, 34, 52]]);
    y += 8;
    var mv = rep.byVeh && rep.byVeh.length > 1 ? rep.byVeh : null;
    pairRow(doc, y, 8, [[mv ? "Vehicles (" + mv.length + ")" : "Vehicle Number", mv ? mv.map(function (g) { return g.plate || "Own"; }).join(", ") : profile.vehicle, 34, 62], ["Department", profile.department, 34, 52]]);
    y += 8;

    y += 7;
    section(doc, "B. MONTH SUMMARY", y);
    y += 2;
    pairRow(doc, y, 8, [["Number of Bills", String(t.count), 42, 54], ["Distance Driven", t.km.toLocaleString("en-US") + " km", 42, 44]]);
    y += 8;
    pairRow(doc, y, 8, [["Total Litres", num(t.litres, 2), 42, 54], ["Total Amount", kd(t.amount) + " KD", 42, 44]]);
    y += 8;
    pairRow(doc, y, 8, [["Average Fuel Economy", t.kmpl ? t.kmpl.toFixed(1) + " km/L" : "—", 42, 54], ["Average Price", t.ppl ? t.ppl.toFixed(3) + " KD/L" : "—", 42, 44]]);
    y += 8;
    if (mv) {
      y = table(doc, y + 3, [["Vehicle", 44, "left"], ["Bills", 12], ["Odometer from – to", 46], ["Distance km", 22], ["Litres", 18], ["Amount KD", 22], ["km/L", 18]],
        mv.map(function (g) {
          return [g.label || g.plate, g.count, g.startOdo != null ? Number(g.startOdo).toLocaleString("en-US") + " – " + Number(g.endOdo).toLocaleString("en-US") : "—",
            g.km ? Number(g.km).toLocaleString("en-US") : "—", num(g.litres, 2), kd(g.amount), g.kmpl ? Number(g.kmpl).toFixed(1) : "—"];
        }));
    }

    y += 7;
    section(doc, "C. FUEL BILLS", y);
    y += 2;
    var cols = [["No.", 8], ["Date", 19], ["Fuel Station", 33, "left"], ["Odometer", 19], ["Distance km", 19], ["Litres", 15], ["Amount KD", 18], ["km/L", 12], ["Claim No.", 39]];
    var rows = rep.bills.map(function (b, i) {
      return [i + 1, d(b.date), (b.station || "") + (b.vehiclePlate ? " · " + b.vehiclePlate : ""), num(b.odometer, 0), b.distance ? String(b.distance) : "—", num(b.litres, 2), kd(b.amount), b.kmpl ? b.kmpl.toFixed(1) : "—", b.claimNo || "Not claimed"];
    });
    rows.push(["", "", "Total", "", t.km ? String(t.km) : "", num(t.litres, 2), kd(t.amount), t.kmpl ? t.kmpl.toFixed(1) : "", t.claimed + "/" + t.count + " claimed"]);
    y = table(doc, y, cols, rows, { boldLast: true });

    if (rep.claims.length) {
      if (y + 30 > 280) { doc.addPage(); y = 16; } else { y += 9; }
      section(doc, "D. CLAIMS", y);
      y += 2;
      y = table(doc, y, [["Claim No.", 46, "left"], ["Period", 46], ["Bills", 16], ["Amount KD", 24], ["Status", 22], ["Paid On", 28]],
        rep.claims.map(function (c) {
          return [c.claimNo, d(c.periodFrom) + " – " + d(c.periodTo), c.totals ? c.totals.count : "", kd(c.totals ? c.totals.amount : 0),
            (labels[c.status] || { label: c.status }).label, c.paidAt ? dt(c.paidAt) : ""];
        }));
    }

    // bill photos, two per page
    var withPhotos = [];
    rep.bills.forEach(function (b, k) { if (photos && photos[k]) withPhotos.push({ r: b, k: k, img: photos[k] }); });
    for (var p = 0; p < withPhotos.length; p++) {
      if (p % 2 === 0) {
        doc.addPage();
        section(doc, "FUEL BILL PHOTOS  ·  " + rep.label.toUpperCase(), 16);
      }
      var slotY = p % 2 === 0 ? 22 : 156, item = withPhotos[p];
      doc.setFontSize(9.5);
      doc.setFont("helvetica", "bold");
      doc.text("Bill " + (item.k + 1), M, slotY + 4);
      doc.setFont("helvetica", "normal");
      doc.text([d(item.r.date), item.r.station || "", kd(item.r.amount) + " KD", num(item.r.odometer, 0) + " km"].join("   ·   "), M + 18, slotY + 4);
      try {
        var props = doc.getImageProperties(item.img);
        var sc = Math.min(W / props.width, 118 / props.height), iw = props.width * sc, ih = props.height * sc;
        doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
        doc.addImage(item.img, "JPEG", M + (W - iw) / 2, slotY + 7, iw, ih);
        doc.rect(M + (W - iw) / 2, slotY + 7, iw, ih);
      } catch (e) {
        doc.text("(photo could not be added)", M, slotY + 14);
      }
    }

    footer(doc, { claimNo: "Monthly fuel report " + rep.label + " · " + (profile.name || "") });
    return doc;
  }

  // ------------------------------------------------------------------ payroll

  /** data: { month, label, rows: payrollRows(), ot: rules, by: name } */
  function buildPayroll(data, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var o = data.ot;
    doc.setProperties({ title: "Payroll " + data.label, author: cfg.companyName || "" });
    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", 105 - 22, 9, 44, 44 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("MONTHLY PAYROLL – SALARY & OVERTIME", 105, 34, { align: "center" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(11);
    doc.text(data.label.toUpperCase(), 105, 40, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text("Hourly wage = salary ÷ " + o.daysPerMonth + " ÷ " + o.hoursPerDay + "   ·   Overtime ×" + o.normal + ", rest day ×" + o.rest + ", public holiday ×" + o.holiday +
      "   ·   approved overtime only", 105, 45.5, { align: "center" });
    doc.setTextColor(INK[0], INK[1], INK[2]);

    var y = 52;
    section(doc, "STAFF", y);
    y += 2;
    var rows = data.rows.map(function (r, i) {
      return [i + 1, r.name, r.employeeId, r.shift, kd(r.salary), r.salary ? r.hourly.toFixed(3) : "", (r.mins.normal / 60).toFixed(2), (r.mins.rest / 60).toFixed(2),
        (r.mins.holiday / 60).toFixed(2), kd(r.otAmount), kd(r.total)];
    });
    var t = function (f) { return data.rows.reduce(function (a, r) { return a + f(r); }, 0); };
    rows.push(["", "Total", "", "", kd(t(function (r) { return r.salary; })), "", (t(function (r) { return r.mins.normal; }) / 60).toFixed(2), (t(function (r) { return r.mins.rest; }) / 60).toFixed(2),
      (t(function (r) { return r.mins.holiday; }) / 60).toFixed(2), kd(t(function (r) { return r.otAmount; })), kd(t(function (r) { return r.total; }))]);
    y = table(doc, y, [["No.", 8], ["Name", 34, "left"], ["Emp. ID", 16], ["Shift", 15], ["Salary KD", 19, "right"], ["Hourly", 14, "right"], ["OT h", 12, "right"],
      ["Rest h", 12, "right"], ["Hol. h", 12, "right"], ["OT KD", 18, "right"], ["Total KD", 22, "right"]], rows, { boldLast: true });

    if (y + 30 > 280) { doc.addPage(); y = 20; } else { y += 16; }
    doc.setFontSize(9.5);
    [["Prepared by", data.by || ""], ["Approved by", ""], ["Date", ""]].forEach(function (f, i) {
      var x = M + i * 62;
      doc.text(f[0] + ":", x, y);
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      doc.line(x, y + 9, x + 54, y + 9);
      if (f[1]) doc.text(f[1], x, y + 7);
      if (i === 0) coStamp(doc, x + 42, y + 3, 22);
    });
    footer(doc, { claimNo: "Payroll " + data.label });
    return doc;
  }

  /** One person's payslip: salary, overtime days with rate and amount, total. data from payslipData(). */
  function buildPayslip(data, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var r = data.row, u = data.user, o = data.ot;
    function hmm(min) { min = Math.round(min || 0); return Math.floor(min / 60) + "h " + ("0" + (min % 60)).slice(-2) + "m"; }
    doc.setProperties({ title: "Payslip " + data.label + " " + (r.name || ""), author: cfg.companyName || "" });
    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", 105 - 22, 9, 44, 44 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("PAYSLIP – SALARY & OVERTIME", 105, 34, { align: "center" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(11);
    doc.text(data.label.toUpperCase(), 105, 40, { align: "center" });
    doc.setFont("helvetica", "normal");

    var y = 48;
    section(doc, "A. EMPLOYEE", y);
    y += 2;
    pairRow(doc, y, 8, [["Name", r.name, 34, 62], ["Employee ID", u.employeeId || "", 34, 52]]);
    y += 8;
    pairRow(doc, y, 8, [["Department", u.department || "", 34, 62], ["Shift", r.shift, 34, 52]]);
    y += 8;
    pairRow(doc, y, 8, [["Days Worked", String(data.daysWorked), 34, 62], ["Hours Worked", hmm(data.workedMin), 34, 52]]);
    y += 8;

    y += 7;
    section(doc, "B. PAY", y);
    y += 2;
    pairRow(doc, y, 8, [["Basic Salary", kd(r.salary) + " KD", 42, 54], ["Hourly Wage", r.hourly.toFixed(3) + " KD", 42, 44]]);
    y += 8;
    pairRow(doc, y, 8, [["Overtime Hours", hmm(r.mins.normal + r.mins.rest + r.mins.holiday), 42, 54], ["Overtime Amount", kd(r.otAmount) + " KD", 42, 44]]);
    y += 8;
    pairRow(doc, y, 9, [["TOTAL TO PAY", kd(r.total) + " KD", 42, 54], ["", "", 42, 44]]);
    y += 9;
    doc.setFontSize(8);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text("Hourly wage = basic salary ÷ " + o.daysPerMonth + " ÷ " + o.hoursPerDay + "   ·   Overtime ×" + o.normal + ", rest day ×" + o.rest + ", public holiday ×" + o.holiday + "   ·   approved overtime only", M, y + 4.5);
    doc.setTextColor(INK[0], INK[1], INK[2]);
    y += 7;

    y += 7;
    section(doc, "C. OVERTIME DAYS", y);
    y += 2;
    var rows = data.days.map(function (x, i) {
      var ok = x.status === "approved";
      return [i + 1, d(x.date), x.typeLabel, hmm(x.worked), hmm(x.asked), ok ? hmm(x.approved) : "—", x.rateText || "×" + x.rate, ok ? kd(x.amount) : "—",
        ok ? "Approved" : x.status === "rejected" ? "Rejected" : "Waiting"];
    });
    if (!rows.length) rows.push(["", "No overtime this month", "", "", "", "", "", "", ""]);
    else rows.push(["", "Total", "", "", "", hmm(r.mins.normal + r.mins.rest + r.mins.holiday), "", kd(r.otAmount), ""]);
    y = table(doc, y, [["No.", 9], ["Date", 21], ["Day", 30, "left"], ["Worked", 19], ["OT asked", 19], ["Approved", 19], ["Rate", 13], ["KD", 22, "right"], ["Status", 30]], rows, { boldLast: data.days.length > 0 });

    if (y + 30 > 280) { doc.addPage(); y = 20; } else { y += 16; }
    doc.setFontSize(9.5);
    [["Prepared by", data.by || ""], ["Employee signature", ""], ["Date", ""]].forEach(function (f, i) {
      var x = M + i * 62;
      doc.text(f[0] + ":", x, y);
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      doc.line(x, y + 9, x + 54, y + 9);
      if (f[1]) doc.text(f[1], x, y + 7);
      if (i === 0) coStamp(doc, x + 42, y + 3, 22);
    });
    footer(doc, { claimNo: "Payslip " + data.label + " · " + (r.name || "") });
    return doc;
  }

  // ------------------------------------------------------------------ warehouse IN / OUT note

  var PKG = { pallet: "Pallet", box: "Box", pcs: "Pieces", pq: "Pcs / Qty", crate: "Crate", c20: "Container 20ft", c40: "Container 40ft", cs: "Carton (small)",
    cm: "Carton (medium)", cl: "Carton (large)", other: "Other" };

  /** m: a whmoves note { type, no, date, time, warehouseName, customerName, customerPhone, vehicleNo, containerNo, customerRef,
   *  driverName, items: [{desc, pkg, qty, l, w, h, cbm, sqm}], totals, notes, createdBy, staffSig, otherName, otherSig } */
  /** 8.7.12 (owner): goods table with each line's photo in the last column (like the customer's items list), photos fitted, never cropped. */
  /** 8.7.13: total pieces of a line = packages × pieces inside each (+ loose pieces). */
  function pcsN(it) { var per = Number(it.per) || 0; return per > 1 ? Math.round((Number(it.qty) || 0) * per + (Number(it.loose) || 0)) : 0; }
  /** 8.7.16 (owner): goods table with its own columns – Location, Pallet ID, Pcs, Qty each, Total qty – and each line's photo (when there are photos). */
  /** 8.9.211 floor space of one line (saved, else L x W x qty); 0 = no sizes */
  function lineSqm(it) { return Number(it.sqm) || (Number(it.l) > 0 && Number(it.w) > 0 ? Math.round(Number(it.l) * Number(it.w) / 1e4 * (Number(it.qty) || 0) * 100) / 100 : 0); }
  /** 8.9.218 (owner): item code, MFD and expiry have their own columns, only when the goods have them.
      A production date that is only the automatic one (the day the note was made) is not the goods' MFD, so it is left out.
      A code typed in front of the description ("ABR-00002 GARLIC PASTE") goes to the code column when it looks like the item codes of this note. */
  function goodsInfo(m, codes) {
    var iso = /^\d{4}-\d{2}-\d{2}$/, shape = {}, c = m.createdAt ? new Date(m.createdAt) : null;
    var made = c && !isNaN(c) ? c.getFullYear() + "-" + ("0" + (c.getMonth() + 1)).slice(-2) + "-" + ("0" + c.getDate()).slice(-2) : "";
    var sh = function (x) { return String(x).toUpperCase().replace(/\d/g, "#"); };
    if (codes) (m.items || []).forEach(function (it) { if (it.sku && /[A-Z]/i.test(it.sku) && /\d{2}/.test(it.sku)) shape[sh(it.sku)] = 1; });
    return (m.items || []).map(function (it) {
      var code = codes ? String(it.sku || "") : "", desc = String(it.desc || ""), w = /^(\S+)\s+(?:[-–:]\s+)?(\S[\s\S]*)$/.exec(desc.trim());
      if (codes && w && (code ? w[1].toUpperCase() === code.toUpperCase() : shape[sh(w[1])])) { code = code || w[1]; desc = w[2]; }
      return { code: code, desc: desc, mfd: iso.test(it.mfg || "") && it.mfg !== m.date && it.mfg !== made ? it.mfg : "", exp: iso.test(it.exp || "") ? it.exp : "" };
    });
  }
  function goodsTable(doc, y, items, linePhotos, t, noteDate, noCbm, sqm, info, codesOn) {
    linePhotos = linePhotos || {};
    var anyCode = codesOn || info.some(function (x) { return x.code; }), anyMfd = info.some(function (x) { return x.mfd; }), anyExp = info.some(function (x) { return x.exp; });
    var anyPh = items.some(function (it, i) { return (linePhotos[i] || []).length; });
    var anyLoc = items.some(function (it) { return it.loc; }), anyPid = items.some(function (it) { return it.pid; });
    var anyPer = items.some(function (it) { return Number(it.per) > 1; }), anyDmg = items.some(function (it) { return it.dmg; });
    var anyLoose = items.some(function (it) { return Number(it.loose) > 0; });
    // 8.7.17 (owner): Location + Pallet ID share one column; loose pieces their own column; Total qty only when a line has pieces inside
    // tight: 0 = normal, 1 = narrower columns, 2 = also MFD and expiry in one column and no empty damage column, 3 = also loose pcs under Qty and SQM under CBM
    var cols, di, lvl = 0, build = function (tight) {
      lvl = tight;
      var z = function (a, b) { return tight ? b : a; }, both = tight > 1 && anyMfd && anyExp;
      cols = [["No.", 7, "c", "no"]];
      if (anyCode) cols.push(["Item code", z(anyPh ? 21 : 25, 19), "c", "code"]);
      di = cols.length; cols.push(["Description", 0, "l", "desc"]);
      if (anyLoc || anyPid) cols.push([anyLoc && anyPid ? "Location / Pallet ID" : anyLoc ? "Location" : "Pallet ID", z(anyPh ? 24 : 28, 21), "c", "lp"]);
      if (both) cols.push(["MFD / Expiry", 18, "c", "dates"]);
      else {
        if (anyMfd) cols.push(["MFD", z(18, 16), "c", "mfd"]);
        if (anyExp) cols.push(["Expiry", z(18, 16), "c", "exp"]);
      }
      cols.push(["Package", z(anyPh ? 17 : 22, tight > 1 ? 16 : anyPh ? 17 : 21), "c", "pkg"]);
      cols.push(["Qty", z(anyPh ? 11 : 13, 10), "r", "qty"]);
      if (anyLoose && tight < 3) cols.push(["Loose pcs", z(anyPh ? 11 : 13, 10), "r", "loose"]);
      if (anyPer) cols.push(["Units", z(anyPh ? 13 : 15, 12), "r", "tot"]);
      var one = tight > 2 && sqm && !noCbm;
      if (!noCbm) cols.push([one ? "CBM / SQM" : "CBM", z(anyPh ? 14 : 16, 13), "r", "cbm"]);
      if (sqm && !one) cols.push(["SQM", z(anyPh ? 13 : 16, 12.5), "r", "sqm"]);
      if (tight < 2 || anyDmg) cols.push(["Dmg", z(anyPh ? 9 : 11, 9), "r", "dmg"]);
      if (anyPh) cols.push(["Photo", z(30, 26), "c", "ph"]);
      return cols[di][1] = W - cols.reduce(function (a, c) { return a + c[1]; }, 0);
    };
    if (build(0) < 42 && (anyCode || anyMfd || anyExp) && build(1) < 36 && build(2) < 30) build(3);
    var xs = [], acc = M; cols.forEach(function (c) { xs.push(acc); acc += c[1]; });
    function col(k) { for (var i = 0; i < cols.length; i++) if (cols[i][3] === k) return i; return -1; }
    function head() {
      doc.setFillColor(RED[0], RED[1], RED[2]);
      doc.rect(M, y, W, 10, "F");
      doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(7.8);
      cols.forEach(function (c, i) {
        var ln = doc.splitTextToSize(c[0], c[1] - 2);
        doc.text(ln, xs[i] + c[1] / 2, y + (ln.length > 1 ? 4.2 : 6.2), { align: "center" });
      });
      doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "normal");
      y += 10;
    }
    function place(img, x, yy, bw, bh) {
      try {
        var pr = doc.getImageProperties(img), sc = Math.min(bw / pr.width, bh / pr.height), iw = pr.width * sc, ih = pr.height * sc;
        doc.addImage(img, "JPEG", x + (bw - iw) / 2, yy + (bh - ih) / 2, iw, ih);
        doc.setDrawColor(200, 200, 200);
        doc.rect(x + (bw - iw) / 2, yy + (bh - ih) / 2, iw, ih);
      } catch (er) { doc.setFontSize(7); doc.text("(photo missing)", x + bw / 2, yy + bh / 2, { align: "center" }); }
    }
    function txt(k, lines, bold, color) {
      var i = col(k); if (i < 0) return;
      var c = cols[i], x = c[2] === "l" ? xs[i] + 1.8 : c[2] === "r" ? xs[i] + c[1] - 1.8 : xs[i] + c[1] / 2;
      doc.setFont("helvetica", bold ? "bold" : "normal");
      if (color) doc.setTextColor(color[0], color[1], color[2]);
      doc.text(lines, x, y + 5.3, { align: c[2] === "l" ? "left" : c[2] === "r" ? "right" : "center" });
      doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "normal");
    }
    // the package name on one line (a little smaller) and "15 each" under it when that fits – shorter rows
    var pkgSz = 8.5, pw0 = cols[col("pkg")][1] - 2.4;
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
    items.forEach(function (it) { var w = doc.getTextWidth(PKG[it.pkg] || it.pkg || "-"); if (w > pw0) pkgSz = Math.min(pkgSz, 8.5 * pw0 / w); });
    var pkgOne = pkgSz >= 6.8;
    function pkgLines(name, per) {
      if (pkgOne) return [name].concat(per ? ["(" + per + " each)"] : []);
      return doc.splitTextToSize(name, pw0).concat(per ? ["(" + per + " each)"] : []).slice(0, 5);
    }
    head();
    var sumTot = 0;
    items.forEach(function (it, i) {
      var imgs = linePhotos[i] || [], per = Number(it.per) > 1 ? Number(it.per) : 0;
      var tot = per ? pcsN(it) : (Number(it.qty) || 0); sumTot += tot;
      doc.setFontSize(8.5);
      var inf = info[i], dmy = function (v) { return v.split("-").reverse().join("/"); };
      var wrap = function (k, v) { var ci = col(k); return ci < 0 ? [] : doc.splitTextToSize(String(v || "-"), cols[ci][1] - 3).slice(0, k === "desc" ? 9 : 5); };
      // codes are never cut or broken: one code per line, the font shrinks until it fits
      var codes = function (v) { return String(v || "").split(/\s*,\s*/).filter(Boolean).slice(0, 6); };
      doc.setFont("helvetica", "bold");
      var dl = wrap("desc", inf.desc);
      doc.setFont("helvetica", "normal");
      var ll = codes(it.loc), pl = codes(it.pid), kl = pkgLines(PKG[it.pkg] || it.pkg || "-", per);
      var dmgT = it.dmg && it.dmgType ? doc.splitTextToSize("Damage: " + it.dmgType, cols[di][1] - 3).slice(0, 2) : [];
      var skuT = (/^\d{4}-\d{2}-\d{2}$/.test(it.rcv || "") && it.rcv !== noteDate ? ["Received: " + dmy(it.rcv)] : []).concat(it.dmgRet ? ["DAMAGED - returned to customer"] : []).concat(it.expRet ? ["EXPIRED - returned to customer"] : []);
      var nLines = Math.max(dl.length + dmgT.length + skuT.length, ll.length + pl.length, kl.length, lvl > 1 ? 2 : 1);
      var rh = Math.max(anyPh && imgs.length ? 34 : 8.5, nLines * 3.8 + 4);
      if (y + rh > 282) { doc.addPage(); y = 16; head(); }
      if (i % 2) { doc.setFillColor(248, 248, 250); doc.rect(M, y, W, rh, "F"); }
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]); doc.setLineWidth(0.25);
      cols.forEach(function (c, k) { doc.rect(xs[k], y, c[1], rh); });
      doc.setFontSize(8.5);
      txt("no", String(i + 1), true);
      txt("desc", dl, true);
      if (skuT.length) { doc.setFontSize(7); doc.setTextColor(90, 90, 100); doc.text(skuT, xs[di] + 1.8, y + 5.3 + dl.length * 3.8); doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFontSize(8.5); }
      if (dmgT.length) { doc.setFontSize(7); doc.setTextColor(185, 28, 28); doc.text(dmgT, xs[di] + 1.8, y + 5.3 + (dl.length + skuT.length) * 3.8); doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFontSize(8.5); }
      var code = function (k, list, bold) {
        var ci = col(k); if (ci < 0) return;
        var mw = cols[ci][1] - 2.4;
        doc.setFont("helvetica", bold ? "bold" : "normal");
        if (!list.length) { doc.setFontSize(8.5); doc.text("-", xs[ci] + cols[ci][1] / 2, y + 5.3, { align: "center" }); }
        list.forEach(function (c, n) {
          var sz = 8.5; doc.setFontSize(sz);
          while (doc.getTextWidth(c) > mw && sz > 5) { sz -= 0.25; doc.setFontSize(sz); }
          doc.text(c, xs[ci] + cols[ci][1] / 2, y + 5.3 + n * 3.8, { align: "center" });
        });
        doc.setFontSize(8.5); doc.setFont("helvetica", "normal");
      };
      // location (bold) on top, pallet ID(s) under it, in one column
      (function () {
        var ci = col("lp"); if (ci < 0) return;
        var mw = cols[ci][1] - 2.4, n = 0, put = function (c, bold, grey) {
          doc.setFont("helvetica", bold ? "bold" : "normal"); var sz = bold ? 8.5 : 7.8; doc.setFontSize(sz);
          while (doc.getTextWidth(c) > mw && sz > 5) { sz -= 0.25; doc.setFontSize(sz); }
          if (grey) doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
          doc.text(c, xs[ci] + cols[ci][1] / 2, y + 5.3 + n * 3.8, { align: "center" }); n++;
          doc.setTextColor(INK[0], INK[1], INK[2]);
        };
        ll.forEach(function (c) { put(c, true); });
        pl.forEach(function (c) { put(c, false, ll.length > 0); });
        if (!n) put("-", false);
        doc.setFontSize(8.5); doc.setFont("helvetica", "normal");
      })();
      code("code", inf.code ? [inf.code] : [], true);
      code("mfd", inf.mfd ? [dmy(inf.mfd)] : []);
      code("exp", inf.exp ? [dmy(inf.exp)] : []);
      code("dates", [inf.mfd ? "M " + dmy(inf.mfd) : "", inf.exp ? "E " + dmy(inf.exp) : ""].filter(Boolean));
      if (pkgOne) doc.setFontSize(pkgSz);
      txt("pkg", kl);
      doc.setFontSize(8.5);
      txt("qty", num(it.qty, 0), true);
      var under = function (k, v) { var ci = col(k); if (ci < 0 || !v) return; doc.setFontSize(6.8); doc.text(v, xs[ci] + cols[ci][1] - 1.8, y + 9.1, { align: "right" }); doc.setFontSize(8.5); };
      if (lvl > 2) { under("qty", Number(it.loose) > 0 ? "+" + it.loose + " pcs" : ""); if (sqm && col("sqm") < 0) under("cbm", lineSqm(it) ? num(lineSqm(it), 2) + " m²" : ""); }
      txt("loose", Number(it.loose) > 0 ? String(it.loose) : "-");
      txt("tot", String(tot), true, per ? [22, 128, 61] : null);
      txt("cbm", num(it.cbm, 3));
      txt("sqm", lineSqm(it) ? num(lineSqm(it), 2) : "-");
      txt("dmg", it.dmg ? num(it.dmgQty, 0) : "-", !!it.dmg, it.dmg ? [185, 28, 28] : null);
      var pi = col("ph");
      if (pi >= 0) {
        var px = xs[pi] + 1.5, py = y + 1.5, pw = cols[pi][1] - 3, ph = rh - 3;
        if (!imgs.length) { doc.setFontSize(7); doc.setTextColor(150, 150, 150); doc.text("No photo", xs[pi] + cols[pi][1] / 2, y + rh / 2 + 1, { align: "center" }); doc.setTextColor(INK[0], INK[1], INK[2]); }
        else if (imgs.length === 1) place(imgs[0], px, py, pw, ph);
        else {
          var small = imgs.slice(1, 3), sh = ph * 0.34;
          place(imgs[0], px, py, pw, ph - sh - 1);
          var sw = (pw - (small.length - 1)) / small.length;
          small.forEach(function (img, k) { place(img, px + k * (sw + 1), py + ph - sh, sw, sh); });
        }
      }
      y += rh;
    });
    if (y + (lvl > 2 ? 11 : 8) > 282) { doc.addPage(); y = 16; head(); }
    doc.setFillColor(FILL[0], FILL[1], FILL[2]); doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    var th = lvl > 2 ? 11 : 8;
    doc.rect(M, y, W, th, "FD");
    doc.setFontSize(8.5);
    var yy = y; y = y - 0.5;
    if (lvl > 2) {
      doc.setFontSize(6.8);
      if (t.loose) doc.text("+" + t.loose + " pcs", xs[col("qty")] + cols[col("qty")][1] - 1.8, y + 9.1, { align: "right" });
      if (sqm && col("sqm") < 0) doc.text(num(items.reduce(function (a, it) { return a + lineSqm(it); }, 0), 2) + " m²", xs[col("cbm")] + cols[col("cbm")][1] - 1.8, y + 9.1, { align: "right" });
      doc.setFontSize(8.5);
    }
    txt("desc", "Total · " + items.length + " line" + (items.length === 1 ? "" : "s"), true);
    txt("qty", num(t.qty, 0), true);
    txt("loose", t.loose ? String(t.loose) : "-", true);
    txt("tot", String(sumTot), true, [22, 128, 61]);
    txt("cbm", num(t.cbm, 3), true);
    txt("sqm", num(items.reduce(function (a, it) { return a + lineSqm(it); }, 0), 2), true);
    txt("dmg", t.dmgQty ? num(t.dmgQty, 0) : "-", true);
    return yy + th + 2;
  }

  function buildWhNote(m, cfg, photos, linePhotos) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var isIn = m.type === "in";
    doc.setProperties({ title: m.no + " " + (m.customerName || ""), author: cfg.companyName || "" });
    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text(isIn ? "GOODS RECEIVED NOTE" : "GOODS DELIVERY NOTE", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(10);
    doc.text((isIn ? "WAREHOUSE IN" : "WAREHOUSE OUT") + "   ·   " + (cfg.companyName || ""), M + W, 22, { align: "right" });
    doc.setFontSize(13);
    doc.text(m.no || "", M + W, 30, { align: "right" });
    doc.setFont("helvetica", "normal");
    // 7.14: QR = this note in the app (EZ Scan), so a paper copy can be checked
    if (window.EZScan && m.id) {
      try {
        window.EZScan.qrPdf(doc, window.EZScan.url("n", [m.id]), M + W / 2 - 18, 6, 26);
        doc.setFontSize(6.5); doc.setTextColor(110, 110, 110);
        doc.text("Scan to check", M + W / 2 - 5, 34, { align: "center" });
        doc.setTextColor(INK[0], INK[1], INK[2]);
      } catch (er) {}
    }

    var y = 40;
    section(doc, "A. DETAILS", y);
    y += 2;
    var who = isIn ? "Delivered by" : "Collected by";
    [[["Note No.", m.no], ["Date & Time", d(m.date) + (m.time ? "  " + m.time : "")]],
      [["Warehouse", m.warehouseName], ["Movement", isIn ? "IN (received)" : "OUT (delivered)"]],
      [["Customer", m.customerName], ["Contact", m.customerPhone]],
      [["Vehicle No.", m.vehicleNo], ["Container No.", m.containerNo]],
      [["Customer Ref.", m.customerRef], [who, m.driverLabel || m.driverName]],
      // 8.9.17 (owner): Total Qty and Total CBM in A. DETAILS too
      (function () {
        var its = m.items || [], tt = m.totals || {}, q = 0, lo = 0, un = 0, hasPer = false;
        its.forEach(function (it) { q += Number(it.qty) || 0; lo += Number(it.loose) || 0; var p = pcsN(it); if (p) { hasPer = true; un += p; } else un += Number(it.qty) || 0; });
        if (tt.qty != null && !its.length) q = Number(tt.qty) || 0;
        var cb = tt.cbm != null ? Number(tt.cbm) : its.reduce(function (a, it) { return a + (Number(it.cbm) || 0); }, 0);
        var qt = num(q, 0) + (lo ? " + " + num(lo, 0) + " loose pcs" : "") + (hasPer ? "  (= " + num(un, 0) + " units)" : "") + "  ·  " + its.length + (its.length === 1 ? " line" : " lines");
        return [["Total Qty", qt], m.noCbm && !m.showSqm ? ["", ""] : [m.noCbm ? "Total SQM" : m.showSqm ? "CBM / SQM" : "Total CBM", [m.noCbm ? "" : num(cb, 3) + " CBM", m.showSqm ? num(its.reduce(function (a, it) { return a + lineSqm(it); }, 0), 2) + " SQM" : ""].filter(Boolean).join("  ·  ")]];
      })()].concat(m.jobNo || typeof m.goodsTemp === "number" ? [[m.jobNo ? ["Job Order No.", m.jobNo] : ["Goods temp.", m.goodsTemp + " °C"], m.jobNo && typeof m.goodsTemp === "number" ? ["Goods temp.", m.goodsTemp + " °C"] : ["", ""]]] : []).forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1] || "", 30, 61], [r[1][0], r[1][1] || "", 30, 61]]);
      y += 8;
    });

    y += 8;
    section(doc, "B. GOODS", y);
    y += 2;
    var items = m.items || [], t = m.totals || {};
    var letter = 67; // "C"
    // 8.7.29: item codes only while the item list is on for this person
    var codesOn = !m.noCode && !!(window.EZWh && EZWh.itemsOn && EZWh.itemsOn()); // 8.9.224 (owner): always its own column
    y = goodsTable(doc, y, items, linePhotos, t, m.date, m.noCbm, m.showSqm, goodsInfo(m, codesOn), codesOn);
    var dmgs = items.filter(function (it) { return it.dmg; });
    if (dmgs.length) {
      if (y + 30 > 280) { doc.addPage(); y = 16; } else { y += 8; }
      section(doc, String.fromCharCode(letter++) + ". DAMAGES (photo proof on the following pages)", y);
      y += 2;
      // each damaged line in full (details are evidence, so they are never cut off)
      dmgs.forEach(function (it) {
        var head = "Line " + (items.indexOf(it) + 1) + " – " + (it.desc || "") + ":  " + num(it.dmgQty, 0) + " of " + num(it.qty, 0) + " damaged  ·  " + (it.dmgType || "");
        var body = it.dmgNote ? doc.splitTextToSize(String(it.dmgNote), W - 8) : [];
        var h = 8 + body.length * 4.4 + (body.length ? 2 : 0);
        if (y + h > 282) { doc.addPage(); y = 16; }
        doc.setDrawColor(185, 28, 28);
        doc.setLineWidth(0.6);
        doc.line(M, y + 1, M, y + h - 1);
        doc.setLineWidth(0.25);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        fit(doc, head, M + 3, y + 5, W - 4, 9.5);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        if (body.length) doc.text(body, M + 3, y + 10);
        y += h + 1.5;
      });
    }
    if (m.notes) {
      var lines = doc.splitTextToSize(String(m.notes), W - 4);
      if (y + 12 + lines.length * 4.5 > 280) { doc.addPage(); y = 16; }
      y += 8;
      section(doc, String.fromCharCode(letter++) + ". NOTES", y);
      y += 3;
      doc.setFontSize(9.5);
      doc.text(lines, M + 1, y + 4);
      y += lines.length * 4.5 + 2;
    }

    if (y + 46 > 282) { doc.addPage(); y = 16; } else { y += 10; }
    section(doc, String.fromCharCode(letter) + ". SIGNATURES", y);
    y += 3;
    [[isIn ? "Received by (" + (cfg.companyName || "warehouse") + ")" : "Issued by (" + (cfg.companyName || "warehouse") + ")", m.createdBy, m.staffSig],
      [isIn ? "Delivered by (driver / customer)" : "Received by (driver / customer)", m.otherName || m.driverName, m.otherSig]].forEach(function (b, i) {
      var x = M + i * 93, bw = 89, bh = 32;
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      doc.rect(x, y, bw, bh);
      doc.setFontSize(8.5);
      doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text(b[0], x + 2, y + 4.5);
      doc.setTextColor(INK[0], INK[1], INK[2]);
      if (b[2]) {
        try {
          var props = doc.getImageProperties(b[2]);
          var ih = 15, iw = Math.min(bw - 6, ih * props.width / props.height);
          ih = iw * props.height / props.width;
          doc.addImage(b[2], "PNG", x + 3, y + 7, iw, ih);
        } catch (e) {}
      }
      if (i === 0) coStamp(doc, x + bw - 17, y + 15, 24);
      doc.line(x + 2, y + 25, x + bw - 2, y + 25);
      doc.setFontSize(9);
      doc.text("Name: " + (b[1] || ""), x + 2, y + 29.5);
    });
    // photos: two per page
    (photos || []).forEach(function (ph, i) {
      var img = typeof ph === "string" ? ph : ph.img, cap = typeof ph === "string" ? "" : ph.caption || "";
      var slot = i % 2;
      if (slot === 0) {
        doc.addPage();
        section(doc, "PHOTOS – " + (m.no || ""), 16);
      }
      var top = slot === 0 ? 22 : 152;
      doc.setFontSize(8.5);
      if (cap && ph.item) { doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "bold"); }
      else if (cap) { doc.setTextColor(185, 28, 28); doc.setFont("helvetica", "bold"); } else doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      fit(doc, "Photo " + (i + 1) + " of " + photos.length + (cap ? "  ·  " + cap : ""), M, top + 3, W, 8.5);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(INK[0], INK[1], INK[2]);
      try {
        var props = doc.getImageProperties(img);
        var sc = Math.min(W / props.width, 122 / props.height), iw = props.width * sc, ih = props.height * sc;
        doc.addImage(img, "JPEG", M + (W - iw) / 2, top + 5, iw, ih);
        doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
        doc.rect(M + (W - iw) / 2, top + 5, iw, ih);
      } catch (x) {
        doc.text("(photo could not be added)", M, top + 12);
      }
    });
    footer(doc, { claimNo: m.no + "  ·  " + (cfg.companyName || "") });
    return doc;
  }

  /**
   * 8.9.40 Damage report (owner's paper "Damage Report – Ibiza", in the standard EZ layout).
   * m: goods note; rep: {type, summary, obs, by, rcv}; photos: [{img, caption}] (pages after); itemPh: [[img, ...]] per damaged item (8.9.41: beside the line)
   */
  function buildDamageReport(m, rep, cfg, photos, itemPh) {
    itemPh = itemPh || [];
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var clean = function (t) { return String(t == null ? "" : t).replace(/[–—−]/g, "-").replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ""); };
    rep = rep || {};
    var items = (m.items || []).filter(function (it) { return it.dmg; });
    var tq = items.reduce(function (a, it) { return a + (Number(it.dmgQty) || 0); }, 0);
    doc.setProperties({ title: "Damage Report " + (m.customerName || ""), author: cfg.companyName || "" });
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
    doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("DAMAGE REPORT", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFontSize(10);
    fit(doc, clean(m.customerName || ""), M + W, 22.5, 120, 10, { align: "right" });
    doc.setFontSize(11.5);
    doc.text(clean(m.no || ""), M + W, 30, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setDrawColor(RED[0], RED[1], RED[2]); doc.setLineWidth(0.6); doc.line(M, 35, M + W, 35); doc.setLineWidth(0.25);

    var y = 40;
    section(doc, "A. DETAILS", y);
    y += 2;
    [[["Date", d(m.date) + (m.time ? "  " + m.time : "")], ["Customer", clean(m.customerName)]],
      [["Report type", clean(rep.type || "Damaged goods")], ["Goods note", clean(m.no) + (m.type === "in" ? " (IN)" : " (OUT)")]],
      [["Warehouse", clean(m.warehouseName)], ["Customer Ref.", clean(m.customerRef || m.jobNo || "")]],
      [["Vehicle No.", clean(m.vehicleNo)], ["Container No.", clean(m.containerNo)]],
      [["Items affected", String(items.length)], ["Damaged units", String(tq)]],
      [["Photos", (function () { var n = itemPh.reduce(function (a, x) { return a + (x ? x.length : 0); }, 0), o = photos ? photos.length : 0; return (n ? n + " beside the items" : "") + (n && o ? " + " : "") + (o ? o + " on the next pages" : "") || "None"; })()], ["", ""]]].forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1] || "", 30, 61], [r[1][0], r[1][1] || "", 30, 61]]);
      y += 8;
    });

    function para(title, text) {
      doc.setFontSize(10);
      var lines = doc.splitTextToSize(clean(text), W - 4);
      if (y + 16 + lines.length * 4.8 > 280) { doc.addPage(); y = 16; } else y += 8;
      section(doc, title, y);
      y += 3;
      doc.setFontSize(10);
      doc.text(lines, M + 1, y + 4.5);
      y += lines.length * 4.8 + 2;
    }
    para("B. SUMMARY", rep.summary || "");

    // C. damaged items: No. / Description / Qty / Type / Remarks – rows grow with the text (evidence is never cut)
    if (y + 30 > 280) { doc.addPage(); y = 16; } else y += 8;
    section(doc, "C. DAMAGED ITEMS", y);
    y += 2;
    var anyPh = itemPh.some(function (a) { return a && a.length; });
    var cols = anyPh ? [["No.", 9], ["Description", 44], ["Qty", 13], ["Damage", 26], ["Remarks", 48], ["Photo", 42]] : [["No.", 11], ["Description", 58], ["Qty", 16], ["Damage", 32], ["Remarks", 65]];
    function putImg(img, x0, y0, bw, bh) {
      try {
        var pr = doc.getImageProperties(img), sc = Math.min(bw / pr.width, bh / pr.height), iw = pr.width * sc, ih = pr.height * sc;
        doc.addImage(img, "JPEG", x0 + (bw - iw) / 2, y0 + (bh - ih) / 2, iw, ih);
        doc.setDrawColor(LINE[0], LINE[1], LINE[2]); doc.rect(x0 + (bw - iw) / 2, y0 + (bh - ih) / 2, iw, ih);
      } catch (er) {}
    }
    function head() {
      var x = M;
      cols.forEach(function (c) {
        doc.setFillColor(RED[0], RED[1], RED[2]); doc.setDrawColor(RED[0], RED[1], RED[2]);
        doc.rect(x, y, c[1], 8, "FD");
        doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(8.8);
        doc.text(c[0], c[0] === "Description" || c[0] === "Remarks" ? x + 2 : x + c[1] / 2, y + 5.3, c[0] === "Description" || c[0] === "Remarks" ? {} : { align: "center" });
        x += c[1];
      });
      doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "normal");
      y += 8;
    }
    head();
    items.forEach(function (it, i) {
      doc.setFontSize(9);
      var dsc = doc.splitTextToSize(clean(it.desc || ""), cols[1][1] - 4);
      var sub = [];
      if (it.loc) sub.push("Loc: " + clean(it.loc));
      if (it.exp) sub.push("Exp: " + String(it.exp).split("-").reverse().join("/"));
      var subL = sub.length ? doc.splitTextToSize(sub.join("  ·  "), cols[1][1] - 4) : [];
      var rem = doc.splitTextToSize(clean((it.dmgNote || "").replace(/[.\s]*$/, it.dmgNote ? "." : "") + (it.dmgRet ? (it.dmgNote ? " " : "") + "Returned to the customer." : "")), cols[4][1] - 4);
      var typ = doc.splitTextToSize(clean(it.dmgType || ""), cols[3][1] - 4);
      var ph = itemPh[i] || [];
      var h = Math.max(anyPh ? 40 : 9, 2.6 + Math.max(dsc.length * 4.2 + subL.length * 3.6, rem.length * 4.2, typ.length * 4.2) + 1.6);
      if (y + h > 280) { doc.addPage(); y = 16; head(); }
      var x = M;
      if (i % 2) { doc.setFillColor(248, 244, 244); doc.rect(M, y, W, h, "F"); }
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      cols.forEach(function (c) { doc.rect(x, y, c[1], h); x += c[1]; });
      x = M;
      doc.setFontSize(9);
      doc.text(String(i + 1), x + cols[0][1] / 2, y + 5.5, { align: "center" }); x += cols[0][1];
      doc.setFont("helvetica", "bold"); doc.text(dsc, x + 2, y + 5.5); doc.setFont("helvetica", "normal");
      if (subL.length) { doc.setFontSize(7.5); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]); doc.text(subL, x + 2, y + 5.5 + dsc.length * 4.2); doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFontSize(9); }
      x += cols[1][1];
      doc.setFont("helvetica", "bold"); doc.setTextColor(185, 28, 28);
      doc.text(String(Number(it.dmgQty) || 0), x + cols[2][1] / 2, y + 5.5, { align: "center" });
      doc.setFont("helvetica", "normal"); doc.setTextColor(INK[0], INK[1], INK[2]);
      x += cols[2][1];
      doc.text(typ, x + 2, y + 5.5); x += cols[3][1];
      doc.text(rem, x + 2, y + 5.5);
      if (anyPh) {
        x += cols[4][1];
        var pw = cols[5][1] - 3, py = y + 1.5, avail = h - 3;
        if (!ph.length) { doc.setFontSize(7.5); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]); doc.text("No photo", x + cols[5][1] / 2, y + h / 2 + 1, { align: "center" }); doc.setTextColor(INK[0], INK[1], INK[2]); }
        else if (ph.length === 1) putImg(ph[0], x + 1.5, py, pw, avail);
        else {
          var big = avail - 12.5;
          putImg(ph[0], x + 1.5, py, pw, big);
          var sw = (pw - 1.5) / 2;
          ph.slice(1, 3).forEach(function (im, k) { putImg(im, x + 1.5 + k * (sw + 1.5), py + big + 1.5, sw, 11); });
        }
      }
      y += h;
    });
    // total row
    doc.setFillColor(FILL[0], FILL[1], FILL[2]); doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.rect(M, y, W, 8, "FD");
    doc.setFont("helvetica", "bold"); doc.setFontSize(9.5);
    doc.text("Total", M + cols[0][1] + 2, y + 5.4);
    doc.setTextColor(185, 28, 28);
    doc.text(String(tq), M + cols[0][1] + cols[1][1] + cols[2][1] / 2, y + 5.4, { align: "center" });
    doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.text(items.length + (items.length === 1 ? " item" : " items"), M + cols[0][1] + cols[1][1] + cols[2][1] + 2, y + 5.4);
    y += 8;

    var obs = String(rep.obs || "").split(/\n+/).map(function (t) { return t.trim(); }).filter(Boolean);
    if (obs.length) {
      doc.setFontSize(10);
      var bl = obs.map(function (t) { return doc.splitTextToSize(clean(t), W - 10); });
      var need = bl.reduce(function (a, l) { return a + l.length * 4.8 + 1.5; }, 0);
      if (y + 16 + need > 280) { doc.addPage(); y = 16; } else y += 8;
      section(doc, "D. OBSERVATIONS", y);
      y += 3;
      doc.setFontSize(10);
      bl.forEach(function (l) {
        doc.setFillColor(RED[0], RED[1], RED[2]); doc.circle(M + 2.5, y + 3.3, 0.9, "F");
        doc.text(l, M + 6, y + 4.5);
        y += l.length * 4.8 + 1.5;
      });
    }

    if (y + 46 > 282) { doc.addPage(); y = 16; } else { y += 10; }
    section(doc, (obs.length ? "E" : "D") + ". SIGN-OFF", y);
    y += 3;
    [["Prepared by (" + clean(cfg.companyName || "warehouse") + ")", rep.by || m.createdBy, m.staffSig],
      ["Received by (" + clean(m.customerName || "customer") + ")", rep.rcv || "", m.type === "out" ? m.otherSig : ""]].forEach(function (b, i) {
      var x = M + i * 93, bw = 89, bh = 34;
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      doc.rect(x, y, bw, bh);
      doc.setFontSize(8.5); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      fit(doc, b[0], x + 2, y + 4.5, bw - 4, 8.5);
      doc.setTextColor(INK[0], INK[1], INK[2]);
      if (b[2]) {
        try {
          var props = doc.getImageProperties(b[2]);
          var ih = 14, iw = Math.min(bw - 6, ih * props.width / props.height);
          ih = iw * props.height / props.width;
          doc.addImage(b[2], "PNG", x + 3, y + 7, iw, ih);
        } catch (e) {}
      }
      if (i === 0) coStamp(doc, x + bw - 17, y + 15, 24);
      doc.line(x + 2, y + 24, x + bw - 2, y + 24);
      doc.setFontSize(9);
      fit(doc, "Name: " + clean(b[1] || ""), x + 2, y + 28.5, bw - 4, 9);
      doc.text("Date: " + (i === 0 || b[2] ? d(m.date) : "____________"), x + 2, y + 32.5);
    });

    (photos || []).forEach(function (ph, i) {
      var slot = i % 2;
      if (slot === 0) { doc.addPage(); section(doc, "PHOTO PROOF - " + clean(m.customerName || "") + " - " + clean(m.no || ""), 16); }
      var top = slot === 0 ? 22 : 152;
      doc.setFontSize(8.5);
      if (ph.caption) { doc.setTextColor(185, 28, 28); doc.setFont("helvetica", "bold"); } else doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      fit(doc, "Photo " + (i + 1) + " of " + photos.length + (ph.caption ? "  ·  " + clean(ph.caption) : ""), M, top + 3, W, 8.5);
      doc.setFont("helvetica", "normal"); doc.setTextColor(INK[0], INK[1], INK[2]);
      try {
        var props = doc.getImageProperties(ph.img);
        var sc = Math.min(W / props.width, 122 / props.height), iw = props.width * sc, ih = props.height * sc;
        doc.addImage(ph.img, "JPEG", M + (W - iw) / 2, top + 5, iw, ih);
        doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
        doc.rect(M + (W - iw) / 2, top + 5, iw, ih);
      } catch (x) { doc.text("(photo could not be added)", M, top + 12); }
    });
    footer(doc, { claimNo: "Damage Report  ·  " + clean(m.no || "") + "  ·  " + clean(cfg.companyName || "") });
    return doc;
  }

  /** Daily or monthly warehouse movement. d: { title, label, sub, rows (per customer), total, notes (moves), by } */
  function buildWhReport(d, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    doc.setProperties({ title: d.title + " " + d.label, author: cfg.companyName || "" });
    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 36, 36 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text(d.title, M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(11);
    doc.text(d.label.toUpperCase(), M + W, 22.5, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text((cfg.companyName || "") + "  ·  " + d.sub, M + W, 28, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    var t = d.total;
    var y = 38;
    section(doc, "A. SUMMARY", y);
    y += 2;
    pairRow(doc, y, 8, [["Goods IN", t.inN + " notes · " + num(t.inQty, 0) + " pcs · " + num(t.inCbm, 3) + " CBM", 26, 65], ["Goods OUT", t.outN + " notes · " + num(t.outQty, 0) + " pcs · " + num(t.outCbm, 3) + " CBM", 26, 65]]);
    y += 8;
    pairRow(doc, y, 8, [["Net volume", num(t.inCbm - t.outCbm, 3) + " CBM (IN minus OUT)", 26, 65], ["Damaged", t.dmg ? num(t.dmg, 0) + " pcs" : "None", 26, 65]]);
    y += 8;
    var letter = 66;
    if (!d.customer) {
      y += 8;
      section(doc, String.fromCharCode(letter++) + ". BY CUSTOMER", y);
      y += 2;
      var rows = d.rows.map(function (r) {
        return [r.name, r.inN || "-", r.inQty || "-", r.inN ? num(r.inCbm, 3) : "-", r.outN || "-", r.outQty || "-", r.outN ? num(r.outCbm, 3) : "-", r.dmg || "-"];
      });
      rows.push(["Total", t.inN, num(t.inQty, 0), num(t.inCbm, 3), t.outN, num(t.outQty, 0), num(t.outCbm, 3), t.dmg || "-"]);
      y = table(doc, y, [["Customer", 48, "left"], ["IN notes", 17, "right"], ["IN pcs", 17, "right"], ["IN CBM", 22, "right"], ["OUT notes", 19, "right"],
        ["OUT pcs", 18, "right"], ["OUT CBM", 21, "right"], ["Damaged", 20, "right"]], rows, { boldLast: true });
    }
    if (y + 30 > 280) { doc.addPage(); y = 16; } else { y += 8; }
    section(doc, String.fromCharCode(letter++) + ". GOODS IN AND OUT", y);
    y += 2;
    var nrows = d.notes.map(function (m) {
      var mt = m.totals || {};
      return [String(m.date || "").slice(8, 10) + "/" + String(m.date || "").slice(5, 7) + (m.time ? " " + m.time : ""), m.no || "", m.type === "in" ? "IN" : "OUT",
        m.customerName || "", m.warehouseName || "", num(mt.qty, 0), num(mt.cbm, 3), mt.dmgQty ? num(mt.dmgQty, 0) : "-"];
    });
    y = table(doc, y, [["Date", 22], ["Note No.", 28], ["Type", 12], ["Customer", 44, "left"], ["Warehouse", 26, "left"], ["Pcs", 14, "right"], ["CBM", 20, "right"], ["Dmg", 16, "right"]], nrows, {});
    if (y + 24 > 282) { doc.addPage(); y = 20; } else { y += 14; }
    doc.setFontSize(9.5);
    [["Prepared by", d.by || ""], ["Checked by", ""], ["Date", ""]].forEach(function (f, i) {
      var x = M + i * 62;
      doc.text(f[0] + ":", x, y);
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      doc.line(x, y + 9, x + 54, y + 9);
      if (f[1]) doc.text(f[1], x, y + 7);
      if (i === 0) coStamp(doc, x + 42, y + 3, 22);
    });
    footer(doc, { claimNo: d.title.charAt(0) + d.title.slice(1).toLowerCase() + " · " + d.label });
    return doc;
  }

  // ------------------------------------------------------------------ expenses and vehicles

  /** Expense claim voucher with receipt photos (2 per page). */
  function buildExpense(x, cfg, photos) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    doc.setProperties({ title: (x.no || "Expense") + " " + (x.ownerName || ""), author: cfg.companyName || "" });
    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("EXPENSE CLAIM", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(13);
    doc.text(x.no || "", M + W, 24, { align: "right" });
    var st = { submitted: "WAITING", verified: "CHECKED", mgrok: "MANAGER APPROVED", approved: "APPROVED", paid: "PAID", returned: "RETURNED", rejected: "REJECTED" }[x.status] || "";
    doc.setFontSize(10);
    doc.setTextColor(x.status === "paid" || x.status === "approved" ? 21 : x.status === "rejected" || x.status === "returned" ? 185 : 90, x.status === "paid" || x.status === "approved" ? 128 : 40, 61);
    doc.text(st, M + W, 30, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFont("helvetica", "normal");
    var y = 40;
    section(doc, "A. DETAILS", y);
    y += 2;
    [[["Paid by", x.ownerName], ["Employee ID", x.employeeId]], [["Date", d(x.date)], ["Category", x.category]], [["Vehicle", x.plate], ["Odometer", x.odometer ? num(x.odometer, 0) + " km" : ""]],
      [["Where", x.place], ["Amount", kd(x.amount) + " " + (cfg.currency || "KD")]]].forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1] || "", 30, 61], [r[1][0], r[1][1] || "", 30, 61]]);
      y += 8;
    });
    if (x.desc) {
      var lines = doc.splitTextToSize(String(x.desc), W - 4);
      y += 8;
      section(doc, "B. DESCRIPTION", y);
      doc.setFontSize(9.5);
      doc.text(lines, M + 1, y + 6);
      y += 4 + lines.length * 4.5;
    }
    y += 10;
    section(doc, (x.desc ? "C" : "B") + ". APPROVAL", y);
    y += 2;
    coStamp(doc, M + W - 16, y + 9, 24);
    (x.mgrBy ? [[["Checked by", x.verifiedBy || ""], ["Manager", x.mgrBy]], [["Confirmed by", x.approvedBy || ""], ["", ""]]] : [[["Checked by", x.verifiedBy || ""], ["Approved by", x.approvedBy || ""]]]).concat([[["Paid on", x.paidAt ? dt(x.paidAt) : ""], ["Paid amount", x.paidAt ? kd(x.paidAmount || x.amount) + " " + (cfg.currency || "KD") : ""]],
      [["Payment method", x.paidAt ? (x.paidMethod || "") : ""], ["Payment ref.", x.paidRef || ""]], [["Paid out by", x.paidBy || ""], ["Receipts", String((x.photoIds || []).length)]]]).forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1], 30, 61], [r[1][0], r[1][1], 30, 61]]);
      y += 8;
    });
    if (x.remarks) { doc.setFontSize(9); doc.text("Remarks: " + x.remarks, M, y + 6); }
    if (x.status === "paid") {
      // the staff member's signed confirmation that the money was received
      y += x.remarks ? 14 : 10;
      section(doc, (x.desc ? "D" : "C") + ". PAYMENT RECEIVED", y);
      y += 2;
      cell(doc, M, y, W, 30, false);
      doc.setFontSize(9.5);
      if (x.receivedAt) {
        doc.text("I, " + (x.receivedName || x.ownerName || "") + ", received " + kd(x.paidAmount || x.amount) + " " + (cfg.currency || "KD") + " (" + (x.paidMethod || "") + ") for this expense.", M + 3, y + 6);
        doc.text("Signed on " + dt(x.receivedAt) + " " + new Date(x.receivedAt).toTimeString().slice(0, 5), M + 3, y + 26);
        if (x.receivedSig) { try { doc.addImage(x.receivedSig, "PNG", M + W - 64, y + 3, 60, 24); } catch (er) {} }
      } else {
        doc.setTextColor(185, 40, 40);
        doc.text("Waiting for " + (x.ownerName || "the staff member") + " to confirm receiving the payment.", M + 3, y + 6);
        doc.setTextColor(INK[0], INK[1], INK[2]);
      }
    }
    (photos || []).forEach(function (img, i) {
      var slot = i % 2;
      if (slot === 0) { doc.addPage(); section(doc, "RECEIPTS – " + (x.no || ""), 16); }
      var top = slot === 0 ? 22 : 152;
      doc.setFontSize(8.5);
      doc.text("Receipt " + (i + 1) + " of " + photos.length, M, top + 3);
      try {
        var props = doc.getImageProperties(img);
        var sc = Math.min(W / props.width, 122 / props.height), iw = props.width * sc, ih = props.height * sc;
        doc.addImage(img, "JPEG", M + (W - iw) / 2, top + 5, iw, ih);
      } catch (er) { doc.text("(photo could not be added)", M, top + 12); }
    });
    footer(doc, { claimNo: (x.no || "Expense") + "  ·  " + (cfg.companyName || "") });
    return doc;
  }

  /** 8.9.103 petty cash claim in the "PETTY CASH REGISTER" layout. photos: [{data, cap}] */
  function buildPettyCash(c, cfg, photos) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true }), cur = cfg.currency || "KD";
    doc.setProperties({ title: (c.no || "Petty cash") + " " + (c.whName || ""), author: cfg.companyName || "" });
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("PETTY CASH REGISTER", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(13);
    doc.text(c.no || "", M + W, 24, { align: "right" });
    var st = { submitted: "WAITING", verified: "VERIFIED", approved: "APPROVED", paid: c.receivedAt ? "PAID - RECEIVED" : "PAID", returned: "RETURNED", rejected: "REJECTED" }[c.status] || "";
    var good = c.status === "paid" || c.status === "approved", bad = c.status === "rejected" || c.status === "returned";
    doc.setFontSize(10);
    doc.setTextColor(good ? 21 : bad ? 185 : 90, good ? 128 : 40, 61);
    doc.text(st, M + W, 30, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFont("helvetica", "normal");
    var y = 40;
    section(doc, "A. DETAILS", y);
    y += 2;
    [[["Fund", (c.whName || "") + " petty cash"], ["Custodian", c.custName || ""]], [["Period", d(c.from) + (c.to && c.to !== c.from ? " - " + d(c.to) : "")], ["Fund amount", kd(c.float) + " " + cur]],
      [["Opening balance", kd(c.opening) + " " + cur], ["Bills", String(c.count || (c.lines || []).length) + " · " + kd(c.total) + " " + cur]]].forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1] || "", 30, 61], [r[1][0], r[1][1] || "", 30, 61]]);
      y += 8;
    });
    y += 8;
    section(doc, "B. REGISTER", y);
    y += 2;
    var run = Number(c.opening) || 0, neg = false, sgn = function (v) { return (v < 0 ? "-" : "") + kd(Math.abs(v)); };
    var rows = [["", "", "", "", "Opening balance", "", "", "", sgn(run)]];
    (c.lines || []).forEach(function (x, i) {
      run -= Number(x.amount) || 0; if (run < -0.0005) neg = true;
      rows.push([String(i + 1), d(x.date), x.vno || "", x.payee || "", String(x.purpose || "").replace(/\s*\n\s*/g, " ") + (x.whLines || []).map(function (w) { return "\n" + w; }).join(""), (x.account || "") + (x.forName ? " (" + x.forName + ")" : ""), kd(x.amount), "", sgn(run)]);
    });
    if (c.status === "paid") { var pa = Number(c.paidAmount || c.total) || 0; run += pa; rows.push(["", c.paidAt ? dt(c.paidAt) : "", "", c.paidBy || "", "Refill paid (" + (c.paidMethod || "") + ")", "", "", kd(pa), sgn(run)]); }
    rows.push(["", "", "", "", "TOTAL", "", kd(c.total), c.status === "paid" ? kd(c.paidAmount || c.total) : "", sgn(run)]);
    y = table(doc, y, [["#", 7, "center"], ["DATE", 17, "center"], ["VOUCHER", 17, "left"], ["PAYEE", 27, "left"], ["PURPOSE", 34, "left"], ["TYPE", 34, "left"], ["CASH OUT", 16, "right"], ["CASH IN", 14, "right"], ["BALANCE", 16, "right"]], rows, { boldLast: true, wrap: true });
    if (neg) { doc.setFontSize(9); doc.setTextColor(185, 40, 40); doc.text("Note: the balance went below zero - the custodian paid the difference and is refilled with this claim.", M, y + 5); doc.setTextColor(INK[0], INK[1], INK[2]); y += 6; }
    if (y > 200) { doc.addPage(); y = 10; }
    y += 8;
    section(doc, "C. APPROVAL", y);
    y += 2;
    coStamp(doc, M + W - 16, y + 9, 24);
    [[["Claimed by", c.custName || ""], ["Claimed on", c.createdAt ? dt(c.createdAt) : ""]], [["Verified by", c.verifiedBy || ""], ["Approved by", c.approvedBy || ""]],
      [["Paid on", c.paidAt ? dt(c.paidAt) : ""], ["Paid amount", c.paidAt ? kd(c.paidAmount || c.total) + " " + cur : ""]], [["Payment method", c.paidAt ? c.paidMethod || "" : ""], ["Paid out by", c.paidBy || ""]]].forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1], 30, 61], [r[1][0], r[1][1], 30, 61]]);
      y += 8;
    });
    if (c.remarks) { doc.setFontSize(9); doc.text("Remarks: " + c.remarks, M, y + 6); y += 4; }
    if (c.status === "paid") {
      y += 10;
      section(doc, "D. PAYMENT RECEIVED", y);
      y += 2;
      cell(doc, M, y, W, 30, false);
      doc.setFontSize(9.5);
      if (c.receivedAt) {
        doc.text("I, " + (c.receivedName || c.custName || "") + ", received " + kd(c.paidAmount || c.total) + " " + cur + " (" + (c.paidMethod || "") + ") to refill the " + (c.whName || "") + " petty cash.", M + 3, y + 6);
        doc.text("Signed on " + dt(c.receivedAt) + " " + new Date(c.receivedAt).toTimeString().slice(0, 5), M + 3, y + 26);
        if (c.receivedSig) { try { doc.addImage(c.receivedSig, "PNG", M + W - 64, y + 3, 60, 24); } catch (er) {} }
      } else {
        doc.setTextColor(185, 40, 40);
        doc.text("Waiting for " + (c.custName || "the custodian") + " to confirm receiving the payment.", M + 3, y + 6);
        doc.setTextColor(INK[0], INK[1], INK[2]);
      }
    }
    (photos || []).forEach(function (p, i) {
      var slot = i % 2;
      if (slot === 0) { doc.addPage(); section(doc, "BILLS - " + (c.no || ""), 16); }
      var top = slot === 0 ? 22 : 152;
      doc.setFontSize(8.5);
      fit(doc, p.cap || "Bill " + (i + 1), M, top + 3, W, 8.5);
      try {
        var props = doc.getImageProperties(p.data);
        var sc = Math.min(W / props.width, 122 / props.height), iw = props.width * sc, ih = props.height * sc;
        doc.addImage(p.data, "JPEG", M + (W - iw) / 2, top + 5, iw, ih);
      } catch (er) { doc.text("(photo could not be added)", M, top + 12); }
    });
    footer(doc, { claimNo: (c.no || "Petty cash") + "  ·  " + (cfg.companyName || "") });
    return doc;
  }

  /** One vehicle's service, repair and expense history. info: { odo, last, alerts } */
  function buildVehicleHistory(v, hist, info, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 36, 36 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("VEHICLE HISTORY", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(12);
    doc.text(v.plate || "", M + W, 23, { align: "right" });
    doc.setFont("helvetica", "normal");
    var y = 36;
    section(doc, "A. VEHICLE", y);
    y += 2;
    [[["Model", [v.model, v.type, v.year].filter(Boolean).join(" · ")], ["Driver", v.assignedName || ""]],
      [["Odometer", info.odo.km ? num(info.odo.km, 0) + " km" : ""], ["Last service", info.last ? [info.last.km ? num(info.last.km, 0) + " km" : "", info.last.date ? d(info.last.date) : ""].filter(Boolean).join(" · ") : ""]],
      [["Registration", v.regExpiry ? "until " + d(v.regExpiry) : ""], ["Next service", info.next && info.next.nextKm ? num(info.next.nextKm, 0) + " km" : info.next && info.next.dueDate ? d(info.next.dueDate) : ""]]].forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1] || "", 30, 61], [r[1][0], r[1][1] || "", 30, 61]]);
      y += 8;
    });
    y += 8;
    section(doc, "B. SERVICE, REPAIRS AND EXPENSES", y);
    y += 2;
    var total = hist.reduce(function (a, h) { return a + (Number(h.cost) || 0); }, 0);
    var rows = hist.map(function (h) { return [d(h.date), h.kind || "", h.odo ? num(h.odo, 0) : "", h.place || "", h.notes || "", h.cost ? kd(h.cost) : ""]; });
    rows.push(["", "Total", "", "", "", kd(total)]);
    table(doc, y, [["Date", 22], ["What", 36, "left"], ["Km", 18, "right"], ["Where", 30, "left"], ["Details", 54, "left"], ["KD", 22, "right"]], rows, { boldLast: true });
    footer(doc, { claimNo: "Vehicle " + (v.plate || "") + " history" });
    return doc;
  }

  /** A day's tasks. d: { label, tasks: [{time, title, who, where, urgent, status, done, note}], by } */
  function buildTasks(d, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 36, 36 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("TASKS OF THE DAY", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(11);
    doc.text(d.label.toUpperCase(), M + W, 22.5, { align: "right" });
    doc.setFont("helvetica", "normal");
    var done = d.tasks.filter(function (t) { return t.status === "Done"; }).length;
    doc.setFontSize(9);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text((cfg.companyName || "") + "  ·  " + d.tasks.length + " tasks  ·  " + done + " done", M + W, 28, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    // each task in full (titles and notes are never cut off)
    var y = 38;
    d.tasks.forEach(function (t, i) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      var head = doc.splitTextToSize((i + 1) + ".  " + (t.time ? t.time + "  " : "") + (t.urgent ? "URGENT: " : "") + t.title, W - 30);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      var info = doc.splitTextToSize("Who: " + (t.who || "-") + (t.where ? "   ·   Where: " + t.where : ""), W - 6);
      var res = t.done || t.note ? doc.splitTextToSize((t.done ? "Done by " + t.done : "") + (t.note ? (t.done ? "   ·   " : "") + t.note : ""), W - 6) : [];
      var h = head.length * 4.6 + info.length * 4.2 + res.length * 4.2 + 5;
      if (y + h > 282) { doc.addPage(); y = 16; }
      var c = t.status === "Done" ? [21, 128, 61] : t.status === "Overdue" || t.urgent ? [185, 28, 28] : [120, 120, 120];
      doc.setDrawColor(c[0], c[1], c[2]);
      doc.setLineWidth(0.8);
      doc.line(M, y, M, y + h - 2);
      doc.setLineWidth(0.25);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text(head, M + 3, y + 4);
      doc.setTextColor(c[0], c[1], c[2]);
      doc.text(t.status.toUpperCase(), M + W, y + 4, { align: "right" });
      doc.setTextColor(INK[0], INK[1], INK[2]);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      var yy = y + 4 + head.length * 4.6;
      doc.text(info, M + 3, yy);
      yy += info.length * 4.2;
      if (res.length) { doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]); doc.text(res, M + 3, yy); doc.setTextColor(INK[0], INK[1], INK[2]); }
      y += h + 2;
    });
    footer(doc, { claimNo: "Tasks · " + d.label + (d.by ? " · by " + d.by : "") });
    return doc;
  }

  /** One task with its done report and photos (2 per page). d: { title, details, date, warehouse, place, who, lead, by, urgent, status, started, done, note } */
  function buildTaskReport(d, cfg, photos) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    doc.setProperties({ title: "Task " + (d.title || ""), author: cfg.companyName || "" });
    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text(d.status === "Done" ? "TASK COMPLETION REPORT" : "TASK", M + W, 16, { align: "right" });
    var good = d.status === "Done", bad = d.status === "Overdue" || d.status === "Cancelled";
    doc.setFontSize(11);
    doc.setTextColor(good ? 21 : bad ? 185 : 90, good ? 128 : bad ? 28 : 90, good ? 61 : bad ? 28 : 90);
    doc.text((d.urgent ? "URGENT · " : "") + String(d.status || "").toUpperCase(), M + W, 23, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    var y = 36;
    doc.setFontSize(13);
    var tl = doc.splitTextToSize(d.title || "", W);
    doc.text(tl, M, y);
    y += tl.length * 5.6 + 2;
    doc.setFont("helvetica", "normal");
    section(doc, "A. DETAILS", y);
    y += 2;
    [[["Date", d.date], ["Warehouse", d.warehouse]], [["Place / customer", d.place], ["Given by", d.by]], [["Responsible", d.lead], ["Started", d.started]]].forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1] || "", 30, 61], [r[1][0], r[1][1] || "", 30, 61]]);
      y += 8;
    });
    var who = doc.splitTextToSize("Team: " + (d.who || "-"), W - 4);
    doc.setFontSize(9.5);
    doc.text(who, M + 1, y + 5);
    y += 3 + who.length * 4.5;
    if (d.details) {
      var dl = doc.splitTextToSize(String(d.details), W - 4);
      y += 6;
      section(doc, "B. INSTRUCTIONS", y);
      doc.setFontSize(9.5);
      doc.text(dl, M + 1, y + 6);
      y += 4 + dl.length * 4.5;
    }
    y += 8;
    section(doc, (d.details ? "C" : "B") + ". COMPLETION", y);
    y += 2;
    pairRow(doc, y, 8, [["Done by", d.done || "Not done yet", 30, 61], ["Photos", String((photos || []).length), 30, 61]]);
    y += 8;
    if (d.note) {
      var nl = doc.splitTextToSize("Report: " + d.note, W - 4);
      doc.setFontSize(9.5);
      doc.text(nl, M + 1, y + 5);
      y += nl.length * 4.5 + 4;
    }
    // first photo on page 1 when there is room, the rest 2 per page
    var list = (photos || []).slice(), i = 0;
    function put(img, top, maxH) {
      doc.setFontSize(8.5);
      doc.text("Photo " + (i + 1) + " of " + photos.length, M, top + 3);
      try {
        var props = doc.getImageProperties(img);
        var sc = Math.min(W / props.width, maxH / props.height), iw = props.width * sc, ih = props.height * sc;
        doc.addImage(img, "JPEG", M + (W - iw) / 2, top + 5, iw, ih);
      } catch (er) { doc.text("(photo could not be added)", M, top + 12); }
      i++;
    }
    if (list.length && 280 - (y + 10) >= 90) { put(list.shift(), y + 6, 280 - (y + 12)); }
    list.forEach(function (img, k) {
      var slot = k % 2;
      if (slot === 0) { doc.addPage(); section(doc, "PHOTOS – " + (d.title || "").slice(0, 60), 16); }
      put(img, slot === 0 ? 22 : 152, 122);
    });
    footer(doc, { claimNo: "Task · " + (d.date || "") + "  ·  " + (cfg.companyName || "") });
    return doc;
  }

  /** 7.8 schedule order (dock appointment) sheet. info: { warehouse, status } */
  function buildSchedOrder(o, info, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    doc.setProperties({ title: (o.no || "Schedule order") + " " + (o.customerName || ""), author: cfg.companyName || "" });
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text(o.type === "out" ? "DISPATCH APPOINTMENT" : "RECEIVING APPOINTMENT", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(12);
    doc.text(o.no || "", M + W, 23, { align: "right" });
    doc.setFontSize(9.5);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text(String(info.status || "").toUpperCase(), M + W, 29, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFont("helvetica", "normal");
    var y = 38, t = o.totals || {}, mm = function (x) { return x ? new Date(x).toTimeString().slice(0, 5) : ""; };
    section(doc, "A. APPOINTMENT", y);
    y += 2;
    var end = "";
    if (o.time) { var mi = Number(o.time.slice(0, 2)) * 60 + Number(o.time.slice(3, 5)) + (Number(o.slotMin) || 60); end = ("0" + Math.floor(mi / 60 % 24)).slice(-2) + ":" + ("0" + mi % 60).slice(-2); }
    var flags = [o.priority === "high" ? "PRIORITY" : "", o.temp && o.temp !== "ambient" ? (o.temp === "frozen" ? "Frozen" : "Chilled") + (o.tempC !== "" && o.tempC !== undefined ? " " + o.tempC + " C" : "") : "",
      o.dg ? "Dangerous goods" + (o.dgClass ? " " + o.dgClass : "") : "", o.fragile ? "Fragile" : ""].filter(Boolean).join(" / ");
    [[["Date", d(o.date)], ["Time slot", o.time ? o.time + " - " + end : ""]], [["Warehouse", info.warehouse || ""], ["Dock / bay", o.dock || ""]],
      [["Customer", o.customerName || ""], ["Job order", o.jobNo || ""]], [["Customer ref", o.customerRef || ""], ["Handling", o.handling || ""]],
      [["Special", flags], ["Booked by", o.createdBy || ""]], [["Responsible", o.leadName || ""], ["Equipment", [o.forklifts ? o.forklifts + " forklift" : "", o.labour ? o.labour + " labour" : "", o.equipment || ""].filter(Boolean).join(", ")]]].forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1] || "", 30, 61], [r[1][0], r[1][1] || "", 30, 61]]);
      y += 8;
    });
    if ((o.teamNames || []).length) { doc.setFontSize(9); var tl = doc.splitTextToSize("Team: " + o.teamNames.join(", "), W - 4); doc.text(tl, M + 1, y + 5); y += tl.length * 4.3 + 2; }
    if (o.arrivedAt || o.doneAt) {
      y += 6;
      section(doc, "B. GATE AND PERFORMANCE", y);
      y += 2;
      var turn = info.turn === undefined ? null : info.turn, act = o.actual || null, wk = info.work === undefined ? null : info.work;
      [[["Gate in", mm(o.arrivedAt) + (o.arrivedBy ? " (" + o.arrivedBy + ")" : "")], ["Gate out", mm(info.out) + (o.truckOutAt && o.drvName ? " (" + o.drvName + ")" : "")]],
        [["Turnaround", turn === null ? "" : (turn >= 60 ? Math.floor(turn / 60) + " h " : "") + (turn % 60) + " min"], ["Goods note", o.moveNo || ""]],
        [[(o.type === "out" ? "Loading" : "Offloading") + " time", wk === null ? "" : (wk >= 60 ? Math.floor(wk / 60) + " h " : "") + (wk % 60) + " min (" + mm(o.startedAt) + " - " + mm(info.workEnd) + ")"], typeof o.goodsTemp === "number" ? ["Goods temp.", o.goodsTemp + " °C"] : ["", ""]],
        [["Expected", (t.qty || 0) + " pcs / " + num(t.cbm || 0, 3) + " CBM"], ["Actual", act ? act.qty + " pcs / " + num(act.cbm || 0, 3) + " CBM" + (act.dmgQty ? " / " + act.dmgQty + " damaged" : "") : ""]]].forEach(function (r) {
        pairRow(doc, y, 8, [[r[0][0], r[0][1] || "", 30, 61], [r[1][0], r[1][1] || "", 30, 61]]);
        y += 8;
      });
    }
    var sec = o.arrivedAt || o.doneAt ? "C" : "B";
    if ((o.containers || []).length) {
      y += 6;
      section(doc, sec + ". CONTAINERS / TRUCKS", y);
      y = table(doc, y + 2, [["Container", 40, "left"], ["Size", 20], ["Seal", 26], ["Truck", 28], ["Driver", 38, "left"], ["Phone", 30]],
        o.containers.map(function (c) { return [c.no || "", c.size || "", c.seal || "", c.truck || "", c.driver || "", c.phone || ""]; })) + 2;
      sec = String.fromCharCode(sec.charCodeAt(0) + 1);
    }
    if ((o.items || []).length) {
      y += 6;
      if (y > 250) { doc.addPage(); y = 16; }
      section(doc, sec + ". EXPECTED GOODS (ADVANCE NOTICE)", y);
      var rows = o.items.map(function (it, i) { return [i + 1, it.desc || "", it.pkg || "", it.qty || "", it.l ? [it.l, it.w, it.h].join(" x ") : "", it.cbm ? num(it.cbm, 3) : "", it.weight || ""]; });
      rows.push(["", "Total", "", t.qty || 0, "", num(t.cbm || 0, 3), t.weight || ""]);
      y = table(doc, y + 2, [["#", 9], ["Description", 71, "left"], ["Package", 22], ["Qty", 16, "right"], ["L x W x H cm", 28], ["CBM", 20, "right"], ["kg", 16, "right"]], rows, { boldLast: true }) + 2;
    }
    if (o.notes) {
      y += 6;
      if (y > 260) { doc.addPage(); y = 16; }
      doc.setFontSize(9.5);
      doc.text(doc.splitTextToSize("Notes: " + o.notes, W - 4), M + 1, y);
    }
    footer(doc, { claimNo: (o.no || "Schedule order") + "  ·  " + (cfg.companyName || "") });
    return doc;
  }

  /** 7.13 storage charges for one customer, like EZ Management's sheet. d = { customer, from, to, mode, rate, basis, r: {open, lines, total, inC, outC, close}, by, today } */
  function buildCharges(dd, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var c = dd.customer, r = dd.r;
    doc.setProperties({ title: "Storage charges " + (c.name || "") + " " + dd.from + " - " + dd.to, author: cfg.companyName || "" });
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("STORAGE CHARGES STATEMENT", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(11);
    doc.text(c.name || "", M + W, 22.5, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text(dd.from + "  to  " + dd.to + "  ·  " + (dd.mode === "month" ? "monthly" : "weekly") + " billing", M + W, 28, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    var y = 36;
    section(doc, "A. DETAILS", y);
    y += 2;
    [[["Customer", c.name || ""], ["Contact", [c.contact, c.phone].filter(Boolean).join(" · ")]], [["Start date", dd.from], ["End date", dd.to]],
      [["Starting CBM", num(r.open, 3)], [dd.mode === "month" ? "Monthly rate / CBM" : "Weekly rate / CBM", num(dd.rate, 4) + " KWD"]],
      [["Daily rate / CBM", dd.mode === "month" ? "pro rata by days" : num(dd.rate / 7, 4) + " KWD"], ["Charged on", dd.basis]]].forEach(function (row) {
      pairRow(doc, y, 8, [[row[0][0], row[0][1], 30, 61], [row[1][0], row[1][1], 30, 61]]);
      y += 8;
    });
    y += 6;
    section(doc, "B. STORAGE CHARGES", y);
    var rows = r.lines.map(function (l) {
      return [l.desc.replace("STORAGE CHARGES - ", ""), num(l.open, 3), l.inC ? num(l.inC, 3) : "", l.outC ? num(l.outC, 3) : "", num(l.close, 3), num(l.basisCbm, 3), num(l.rateUsed, 4), String(l.days), num(l.amount, 3)];
    });
    rows.push(["TOTAL AMOUNT (KWD)", "", num(r.inC, 3), num(r.outC, 3), num(r.close, 3), "", "", "", num(r.total, 3)]);
    y = table(doc, y + 2, [["Period", 38, "left"], ["Opening CBM", 20, "right"], ["Received", 18, "right"], ["Removed", 18, "right"], ["Closing CBM", 20, "right"], ["Charged CBM", 19, "right"], ["Rate", 15, "right"], ["Days", 11, "right"], ["Amount", 23, "right"]], rows, { boldLast: true }) + 4;
    if (y > 250) { doc.addPage(); y = 16; }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setFillColor(FILL[0], FILL[1], FILL[2]);
    doc.rect(M + W - 90, y, 90, 10, "F");
    doc.text("TOTAL: " + num(r.total, 3) + " KWD", M + W - 3, y + 6.8, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    try { doc.text(doc.splitTextToSize("Amount in words: " + kdWords(r.total), W - 4), M + 1, y + 17); } catch (e) {}
    y += 28;
    doc.setFontSize(8);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text("Received / removed CBM are taken from the Goods IN / OUT notes. A part " + (dd.mode === "month" ? "month" : "week") + " is charged by the day.", M, y);
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(9);
    doc.text("Prepared by: " + (dd.by || ""), M, y + 10);
    coStamp(doc, M + 75, y + 8, 22);
    doc.text("Date: " + d(dd.today || ""), M + W, y + 10, { align: "right" });
    footer(doc, { claimNo: "Storage charges · " + (c.name || "") + " · " + dd.from + " - " + dd.to + "  ·  " + (cfg.companyName || "") });
    return doc;
  }
  /** 7.13 all customers' storage charges for a month. d = { month, rows: [{name, r, billing}], grand, by, today } */
  function buildChargesAll(dd, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 36, 36 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("STORAGE CHARGES", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(11);
    doc.text(String(dd.month || "").toUpperCase(), M + W, 22.5, { align: "right" });
    doc.setFont("helvetica", "normal");
    var rows = dd.rows.map(function (x) { return [x.name, num(x.r.open, 3), x.r.inC ? num(x.r.inC, 3) : "", x.r.outC ? num(x.r.outC, 3) : "", num(x.r.close, 3), x.billing, num(x.r.total, 3)]; });
    rows.push(["TOTAL (KWD)", "", "", "", "", "", num(dd.grand, 3)]);
    var y = table(doc, 34, [["Customer", 48, "left"], ["Opening CBM", 21, "right"], ["Received", 20, "right"], ["Removed", 20, "right"], ["Closing CBM", 21, "right"], ["Billing", 26, "left"], ["Amount", 26, "right"]], rows, { boldLast: true }) + 8;
    doc.setFontSize(9);
    doc.text("Prepared by: " + (dd.by || ""), M, y);
    coStamp(doc, M + 75, y - 2, 22);
    doc.text("Date: " + d(dd.today || ""), M + W, y, { align: "right" });
    footer(doc, { claimNo: "Storage charges · " + (dd.month || "") + "  ·  " + (cfg.companyName || "") });
    return doc;
  }

  /** 7.12 one customer's goods IN / OUT for a period (warehouse notes): details, summary, movement register with running balance, goods detail.
   *  d = { c: customer, range: {from, to, label}, open: {qty, cbm}, rows: [{m: note, bq, bc}], tot, close }; o = { by, pkgName } */
  function buildWhCustomer(dd, cfg, o) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var c = dd.c, T = dd.tot, q = function (x) { return String(Math.round(Number(x) || 0)); };
    doc.setProperties({ title: "Customer movement report " + (c.name || "") + " " + dd.range.label, author: cfg.companyName || "" });
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("CUSTOMER MOVEMENT REPORT", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(11);
    doc.text(String(dd.range.label || ""), M + W, 22.5, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text("Period " + d(dd.range.from) + " to " + d(dd.range.to), M + W, 28, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    var y = 36;
    section(doc, "A. CUSTOMER", y);
    y += 2;
    [[["Customer", c.name || ""], ["Contact", c.contact || ""]], [["Phone", c.phone || ""], ["Email", c.email || ""]], [["CR / Civil ID", c.crNo || ""], ["Address", c.address || ""]]].forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1], 30, 61], [r[1][0], r[1][1], 30, 61]]);
      y += 8;
    });
    y += 6;
    section(doc, "B. SUMMARY", y);
    y = table(doc, y + 2, [["", 46, "left"], ["Opening", 34, "right"], ["IN", 34, "right"], ["OUT", 34, "right"], ["Closing", 34, "right"]],
      [["Notes", "", String(T.inN), String(T.outN), ""], ["Pieces", q(dd.open.qty), q(T.inQ), q(T.outQ), q(dd.close.qty)], ["CBM", num(dd.open.cbm, 3), num(T.inC, 3), num(T.outC, 3), num(dd.close.cbm, 3)]]) + 2;
    if (T.dmg) { doc.setFontSize(9); doc.setTextColor(185, 28, 28); doc.text("Damaged in this period: " + T.dmg + " pcs (see the notes for details).", M + 1, y + 4); doc.setTextColor(INK[0], INK[1], INK[2]); y += 7; }
    y += 6;
    if (y > 250) { doc.addPage(); y = 16; }
    section(doc, "C. MOVEMENT REGISTER", y);
    var rows = [["", "", "", "Opening balance", "", "", "", "", q(dd.open.qty), num(dd.open.cbm, 3)]].concat(dd.rows.map(function (x) {
      var m = x.m, t = m.totals || {}, out = m.type === "out";
      return [d(m.date), m.no || "", out ? "OUT" : "IN", [m.jobNo, m.customerRef, m.containerNo || m.vehicleNo].filter(Boolean).join(" / "),
        out ? "" : q(t.qty), out ? q(t.qty) : "", out ? "" : num(t.cbm || 0, 3), out ? num(t.cbm || 0, 3) : "", q(x.bq), num(x.bc, 3)];
    })).concat([["", "", "", "Total / closing", q(T.inQ), q(T.outQ), num(T.inC, 3), num(T.outC, 3), q(dd.close.qty), num(dd.close.cbm, 3)]]);
    y = table(doc, y + 2, [["Date", 19], ["Note No", 23], ["", 10], ["Job / ref / container", 38, "left"], ["Pcs IN", 14, "right"], ["Pcs OUT", 15, "right"], ["CBM IN", 16, "right"], ["CBM OUT", 16, "right"], ["Bal. pcs", 15, "right"], ["Bal. CBM", 16, "right"]], rows, { boldLast: true }) + 2;
    // goods detail per note
    var gl = [];
    dd.rows.forEach(function (x) { (x.m.items || []).forEach(function (it, i) { gl.push([i ? "" : d(x.m.date), i ? "" : (x.m.no || ""), it.desc || "", (o.pkgName ? o.pkgName(it.pkg) : it.pkg) || "", q(it.qty), num(it.cbm || 0, 3), it.dmg ? String(it.dmgQty || 0) : ""]); }); });
    if (gl.length) {
      y += 6;
      if (y > 250) { doc.addPage(); y = 16; }
      section(doc, "D. GOODS DETAIL", y);
      y = table(doc, y + 2, [["Date", 19], ["Note No", 23], ["Description", 62, "left"], ["Package", 26, "left"], ["Qty", 16, "right"], ["CBM", 18, "right"], ["Damaged", 18, "right"]], gl) + 2;
    }
    if (y > 255) { doc.addPage(); y = 16; }
    y += 10;
    doc.setFontSize(9);
    doc.text("Prepared by: " + (o.by || ""), M, y);
    coStamp(doc, M + 75, y - 2, 22);
    doc.text("Date: " + d(o.today || ""), M + W, y, { align: "right" });
    doc.setFontSize(8);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text("Balances are worked out from all IN and OUT notes recorded for this customer.", M, y + 6);
    doc.setTextColor(INK[0], INK[1], INK[2]);
    footer(doc, { claimNo: "Customer movement report · " + (c.name || "") + " · " + dd.range.label + "  ·  " + (cfg.companyName || "") });
    return doc;
  }

  /** 7.10 one customer's month statement by job order. d: { customer, month, jobs: [{jobNo, b: {oq, oc, iq, ic, xq, xc, cq, cc}, moves: [{date, type, ref, desc, unit, qty, cbm, bq, bc}]}], total } */
  function buildLedger(dd, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    doc.setProperties({ title: "Movement statement " + dd.customer + " " + dd.month, author: cfg.companyName || "" });
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
    var q = function (x) { return String(Math.round((Number(x) || 0) * 100) / 100); };
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("CUSTOMER MOVEMENT STATEMENT", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(12);
    doc.text(dd.customer || "", M + W, 23, { align: "right" });
    doc.setFontSize(10);
    doc.text(String(dd.month || "").toUpperCase(), M + W, 29, { align: "right" });
    doc.setFont("helvetica", "normal");
    var y = 38, t = dd.total;
    section(doc, "SUMMARY", y);
    y = table(doc, y + 2, [["", 42, "left"], ["Opening", 35, "right"], ["IN", 35, "right"], ["OUT", 35, "right"], ["Closing", 35, "right"]],
      [["Quantity", q(t.oq), q(t.iq), q(t.xq), q(t.cq)], ["CBM", num(t.oc, 3), num(t.ic, 3), num(t.xc, 3), num(t.cc, 3)]]) + 4;
    dd.jobs.forEach(function (j) {
      if (y > 245) { doc.addPage(); y = 16; }
      y += 4;
      section(doc, "JOB ORDER " + j.jobNo, y);
      var rows = [["", "", "Opening balance", "", "", "", q(j.b.oq), num(j.b.oc, 3)]].concat(j.moves.map(function (m) {
        return [m.date, m.type, m.ref, m.desc + (m.unit && m.unit !== "pcs" ? " (" + m.unit + ")" : ""), (m.type === "OUT" ? "-" : "+") + q(m.qty), m.cbm ? num(m.cbm, 3) : "", q(m.bq), num(m.bc, 3)];
      })).concat([["", "", "Closing balance", "", "", "", q(j.b.cq), num(j.b.cc, 3)]]);
      y = table(doc, y + 2, [["Date", 22], ["", 12], ["Ref", 26, "left"], ["Description", 50, "left"], ["Qty", 17, "right"], ["CBM", 17, "right"], ["Bal. qty", 19, "right"], ["Bal. CBM", 19, "right"]], rows, { boldLast: true }) + 2;
    });
    footer(doc, { claimNo: "Movement statement · " + (dd.customer || "") + " · " + (dd.month || "") + "  ·  " + (cfg.companyName || "") });
    return doc;
  }

  /** 7.10 all customers' month summary. d: { month, rows: [{name, b, jobs: [{jobNo, b}]}] } */
  function buildLedgerSummary(dd, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 36, 36 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
    var q = function (x) { return String(Math.round((Number(x) || 0) * 100) / 100); };
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("CUSTOMER MOVEMENTS", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(11);
    doc.text(String(dd.month || "").toUpperCase(), M + W, 22.5, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text(dd.rows.length + " customers  ·  quantity / CBM", M + W, 28, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    var tot = { oq: 0, oc: 0, iq: 0, ic: 0, xq: 0, xc: 0, cq: 0, cc: 0 }, rows = [];
    dd.rows.forEach(function (r) {
      Object.keys(tot).forEach(function (k) { tot[k] += r.b[k]; });
      (r.jobs.length ? r.jobs : [{ jobNo: "", b: r.b }]).forEach(function (j, i) {
        rows.push([i ? "" : r.name, j.jobNo, q(j.b.oq) + " / " + num(j.b.oc, 3), q(j.b.iq) + " / " + num(j.b.ic, 3), q(j.b.xq) + " / " + num(j.b.xc, 3), q(j.b.cq) + " / " + num(j.b.cc, 3)]);
      });
    });
    rows.push(["Total", "", q(tot.oq) + " / " + num(tot.oc, 3), q(tot.iq) + " / " + num(tot.ic, 3), q(tot.xq) + " / " + num(tot.xc, 3), q(tot.cq) + " / " + num(tot.cc, 3)]);
    table(doc, 36, [["Customer", 42, "left"], ["Job order", 28, "left"], ["Opening", 28, "right"], ["IN", 28, "right"], ["OUT", 28, "right"], ["Closing", 28, "right"]], rows, { boldLast: true });
    footer(doc, { claimNo: "Customer movements · " + (dd.month || "") + "  ·  " + (cfg.companyName || "") });
    return doc;
  }

  /** 7.9 site visit report. info: { purpose, branch, status, arrived, left, onSite, gps, checks: [[question, answer]] }; photos: data URLs */
  function buildSiteVisit(o, info, cfg, photos) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    doc.setProperties({ title: (o.no || "Site visit") + " " + (o.customerName || ""), author: cfg.companyName || "" });
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("SITE VISIT REPORT", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(12);
    doc.text(o.no || "", M + W, 23, { align: "right" });
    doc.setFontSize(9.5);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text(String(info.purpose || "").toUpperCase() + "  ·  " + String(info.status || "").toUpperCase(), M + W, 29, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFont("helvetica", "normal");
    var y = 38;
    section(doc, "A. VISIT", y);
    y += 2;
    [[["Date", d(o.date)], ["Time", o.time || ""]], [["Customer", o.customerName || ""], ["Purpose", info.purpose || ""]],
      [["Contact", o.contactName || ""], ["Phone", o.contactPhone || ""]], [["Address", o.siteAddress || ""], ["Building / gate", o.siteNotes || ""]],
      [["Responsible", o.leadName || ""], ["Vehicle", o.vehicle || ""]], [["Booked by", o.createdBy || ""], ["Branch", info.branch || ""]]].forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1] || "", 30, 61], [r[1][0], r[1][1] || "", 30, 61]]);
      y += 8;
    });
    if ((o.teamNames || []).length) { doc.setFontSize(9); var tl = doc.splitTextToSize("Team: " + o.teamNames.join(", "), W - 4); doc.text(tl, M + 1, y + 5); y += tl.length * 4.3 + 2; }
    y += 6;
    section(doc, "B. ON SITE", y);
    y += 2;
    [[["Arrived", info.arrived || ""], ["Left", info.left || ""]], [["Time on site", info.onSite || ""], ["GPS check", info.gps || ""]]].forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1] || "", 30, 61], [r[1][0], r[1][1] || "", 30, 61]]);
      y += 8;
    });
    y += 6;
    section(doc, "C. CHECKLIST", y);
    y = table(doc, y + 2, [["Question", 92, "left"], ["Answer", 90, "left"]], (info.checks || []).map(function (c) { return [c[0], c[1] || "-"]; })) + 2;
    if (o.report) {
      y += 4;
      var rl = doc.splitTextToSize("Notes: " + o.report, W - 4);
      if (y + rl.length * 4.5 > 270) { doc.addPage(); y = 16; }
      doc.setFontSize(9.5);
      doc.text(rl, M + 1, y + 4);
      y += rl.length * 4.5 + 4;
    }
    if (o.sig || o.signName) {
      if (y + 36 > 280) { doc.addPage(); y = 16; }
      y += 4;
      section(doc, "D. CUSTOMER CONFIRMATION", y);
      y += 2;
      cell(doc, M, y, W, 30, false);
      doc.setFontSize(9.5);
      doc.text("Name: " + (o.signName || ""), M + 3, y + 7);
      if (o.doneAt) doc.text("Date: " + dt(o.doneAt) + " " + new Date(o.doneAt).toTimeString().slice(0, 5), M + 3, y + 14);
      if (o.sig) { try { doc.addImage(o.sig, "PNG", M + W - 70, y + 3, 64, 24); } catch (er) {} }
      y += 32;
    }
    (photos || []).forEach(function (img, i) {
      var slot = i % 2;
      if (slot === 0) { doc.addPage(); section(doc, "PHOTOS – " + (o.no || ""), 16); }
      var top = slot === 0 ? 22 : 152;
      doc.setFontSize(8.5);
      doc.text("Photo " + (i + 1) + " of " + photos.length, M, top + 3);
      try {
        var props = doc.getImageProperties(img);
        var sc = Math.min(W / props.width, 122 / props.height), iw = props.width * sc, ih = props.height * sc;
        doc.addImage(img, "JPEG", M + (W - iw) / 2, top + 5, iw, ih);
      } catch (er) { doc.text("(photo could not be added)", M, top + 12); }
    });
    footer(doc, { claimNo: (o.no || "Site visit") + "  ·  " + (cfg.companyName || "") });
    return doc;
  }

  /** 7.8 schedule of a week. d: { label, wh, by, rows: [{date, time, type, no, customer, wh, ctrs, qty, cbm, team, status}] } */
  function buildSchedule(dd, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 36, 36 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("RECEIVING & DISPATCH SCHEDULE", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(10.5);
    doc.text(dd.label + "  ·  " + dd.wh, M + W, 22.5, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    var ins = dd.rows.filter(function (r) { return r.type === "IN"; }).length;
    doc.text(dd.rows.length + " bookings  ·  " + ins + " IN  ·  " + (dd.rows.length - ins) + " OUT", M + W, 28, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    var rows = dd.rows.map(function (r) { return [r.date, r.time, r.type, r.no, r.customer, r.wh, r.ctrs, r.qty || "", r.cbm ? num(r.cbm, 3) : "", r.status]; });
    if (!rows.length) rows.push(["", "", "", "", "Nothing booked", "", "", "", "", ""]);
    table(doc, 36, [["Date", 20], ["Time", 11], ["", 10], ["No", 23], ["Customer", 33, "left"], ["Warehouse", 20, "left"], ["Containers", 25, "left"], ["Qty", 11, "right"], ["CBM", 14, "right"], ["Status", 15]], rows);
    footer(doc, { claimNo: "Schedule · " + dd.label + (dd.by ? " · by " + dd.by : "") });
    return doc;
  }

  /** Leave approval form. extra: { department, balance: {ent, used, left, sick} } */
  function buildLeave(x, extra, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("LEAVE APPLICATION", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(11);
    doc.text((extra.kind || x.type || "").toUpperCase() + (x.extOf ? " - EXTENSION" : ""), M + W, 23, { align: "right" });
    doc.setFontSize(10);
    doc.setTextColor(x.status === "approved" ? 21 : 185, x.status === "approved" ? 128 : 28, x.status === "approved" ? 61 : 28);
    doc.text((x.status || "").toUpperCase(), M + W, 29, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFont("helvetica", "normal");
    var y = 40, b = extra.balance || {};
    section(doc, "A. EMPLOYEE", y);
    y += 2;
    pairRow(doc, y, 8, [["Name", x.ownerName, 30, 61], ["Employee ID", x.employeeId, 30, 61]]);
    y += 8;
    pairRow(doc, y, 8, [["Department", extra.department || "", 30, 61], ["Requested on", dt(x.createdAt), 30, 61]]);
    y += 8;
    pairRow(doc, y, 8, [["Warehouse", extra.wh || "Not fixed", 30, 61], ["", "", 30, 61]]);
    y += 16;
    section(doc, "B. LEAVE", y);
    y += 2;
    pairRow(doc, y, 8, [["From", d(x.from), 30, 61], ["To", d(x.to), 30, 61]]);
    y += 8;
    pairRow(doc, y, 8, [["Working days", String(x.days), 30, 61], ["Calendar days", String(x.calDays), 30, 61]]);
    y += 8;
    if (x.extOf) { pairRow(doc, y, 8, [["Extension of", d(x.extFrom) + " - " + d(x.extTo), 30, 61], ["", "", 30, 61]]); y += 8; }
    if (extra.back) { pairRow(doc, y, 8, [["Extended until", extra.until ? d(extra.until) : "-", 30, 61], ["Back to work", d(extra.back), 30, 61]]); y += 8; }
    if (x.place || x.awayPhone) { pairRow(doc, y, 8, [["Travelling to", x.place || "-", 30, 61], ["Phone there", x.awayPhone || "-", 30, 61]]); y += 8; }
    if (x.reason) {
      var lines = doc.splitTextToSize("Reason: " + x.reason, W - 4);
      doc.setFontSize(9.5);
      doc.text(lines, M + 1, y + 6);
      y += 4 + lines.length * 4.5;
    }
    y += 10;
    section(doc, "C. ANNUAL LEAVE BALANCE " + String(x.from || "").slice(0, 4), y);
    y += 2;
    pairRow(doc, y, 8, [["Per year", String(b.ent), 30, 61], ["Used (approved)", String(b.used), 30, 61]]);
    y += 8;
    pairRow(doc, y, 8, [["Left", String(b.left), 30, 61], ["Sick days", String(b.sick), 30, 61]]);
    y += 16;
    section(doc, "D. DECISION", y);
    y += 2;
    pairRow(doc, y, 8, [[x.status === "rejected" ? "Rejected by" : extra.two ? "Prepared by" : "Approved by", x.decidedBy || "", 30, 61], ["Date", x.decidedAt ? dt(x.decidedAt) : "", 30, 61]]);
    y += 8;
    if (extra.two) { pairRow(doc, y, 8, [["Approved by", x.hrName, 30, 61], ["", "", 30, 61]]); y += 8; }
    if (extra.proof || x.type === "Sick") {
      var pl = x.type === "Sick" ? "Certificate" : "Documents";
      cell(doc, M, y, 30, 8, true); cell(doc, M + 30, y, 152, 8, false);
      doc.setFontSize(9.5); doc.setFont("helvetica", "normal"); doc.text(pl, M + 2, y + 5.2);
      doc.setFont("helvetica", "bold"); doc.text(extra.proof ? "Attached to this report: " + extra.proof : "Not attached yet", M + 32, y + 5.2);
      doc.setFont("helvetica", "normal");
      y += 8;
    }
    (extra.bad || []).forEach(function (nm) { doc.setFontSize(8.5); doc.text(doc.splitTextToSize("Not included (locked or damaged PDF, sent separately): " + nm, W - 4)[0], M + 1, y + 5); y += 5; });
    if (x.decisionNote) { doc.setFontSize(9.5); doc.text(doc.splitTextToSize("Note: " + x.decisionNote, W - 4), M + 1, y + 6); y += 10; }
    y += 18;
    doc.setFontSize(9.5);
    [["Employee", x.ownerName], [extra.two ? "Prepared by" : "Approved by", x.decidedBy || "", extra.two ? extra.byRole : ""], [extra.two ? "Approved by" : "HR / Admin", extra.two ? x.hrName : "", x.hrRole === "CEO" ? "" : x.hrRole]].forEach(function (f, i) {
      var xx = M + i * 62;
      doc.text(f[0] + ":", xx, y);
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      doc.line(xx, y + 12, xx + 54, y + 12);
      if (f[1]) doc.text(f[1], xx, y + 17);
      if (f[1] && f[2]) { doc.setFontSize(8.5); doc.setTextColor(110, 110, 110); doc.text(f[2], xx, y + 21.5); doc.setFontSize(9.5); doc.setTextColor(INK[0], INK[1], INK[2]); }
      if (i === 1 && x.decidedSig && x.decidedSig !== "pen") {
        try { var sp = doc.getImageProperties(x.decidedSig), sk = Math.min(50 / sp.width, 10 / sp.height); doc.addImage(x.decidedSig, "PNG", xx + 2, y + 11.5 - sp.height * sk, sp.width * sk, sp.height * sk); } catch (er) {}
      }
      if (i === 2) coStamp(doc, xx + 34, y + 1.5, 20); // above the line, so a long name stays readable
    });
    (extra.docs || []).forEach(function (p) {
      doc.addPage();
      section(doc, p.cap.replace(/–/g, "-").toUpperCase(), 16);
      try {
        var q = doc.getImageProperties(p.img), k = Math.min(W / q.width, 258 / q.height);
        doc.addImage(p.img, q.fileType || "JPEG", M + (W - q.width * k) / 2, 21, q.width * k, q.height * k);
      } catch (er) { doc.setFontSize(10); doc.text("This photo could not be shown.", M, 30); }
    });
    footer(doc, { more: extra.more, claimNo: "Leave · " + (x.ownerName || "") + " · " + d(x.from) });
    return doc;
  }

  /** 8.9.207 staff incident report. extra: { department, duty, adv, days(from, to), leave {status, from, end} | null, docs [{img, cap}], bad, more, proof } */
  function buildIncident(x, extra) {
    var tm = extra.team, jsPDF = window.jspdf.jsPDF, doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var T = function (s) { return String(s == null ? "" : s).replace(/[\u2013\u2014]/g, "-").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u2026/g, "..."); };
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (er) {} }
    doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text(tm ? "INCIDENT REPORT TO THE TEAM" : "STAFF INCIDENT REPORT", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFontSize(11);
    doc.text(x.no || "", M + W, 23, { align: "right" });
    var cl = x.status === "closed";
    doc.setFontSize(10); doc.setTextColor(cl ? 21 : 185, cl ? 128 : 28, cl ? 61 : 28);
    doc.text(cl ? "CLOSED" : "OPEN", M + W, 29, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "normal");
    var y = 40, n = 0;
    var room = function (h) { if (y + h > 280) { doc.addPage(); y = 18; } };
    var sec = function (t) { room(24); section(doc, "ABCDEFGH".charAt(n++) + ". " + t, y); y += 2; };
    var pair = function (a, b, c, d2) { room(8); pairRow(doc, y, 8, [[a, T(b) || "-", 32, 59], [c || "", c ? T(d2) || "-" : "", 32, 59]]); y += 8; };
    /** label on the left, the whole text on the right (as many lines as needed) */
    var wide = function (a, t) {
      doc.setFontSize(9.5); doc.setFont("helvetica", "normal");
      var ls = doc.splitTextToSize(T(t) || "-", W - 36);
      while (ls.length) {
        room(8);
        var k = Math.min(ls.length, Math.max(1, Math.floor((280 - y - 3.6) / 4.4))), part = ls.splice(0, k), h = Math.max(8, 3.6 + part.length * 4.4);
        cell(doc, M, y, 32, h, true); cell(doc, M + 32, y, W - 32, h, false);
        doc.text(a, M + 2, y + 5.2); doc.text(part, M + 34, y + 5.2);
        y += h; a = "";
      }
    };
    var rest = function (r) { return d(r.from) + " - " + d(r.to) + " (" + extra.days(r.from, r.to) + " days)"; }, hp = x.hosp || {};
    if (tm) {
      // 8.9.208 for managers and all staff: never the injury, notes, medical papers or the closing note
      sec("INCIDENT");
      if (tm.name) pair("Staff", x.name, "Department", extra.department);
      pair("Date", d(x.date), "Time", x.time); pair("Where", x.whName, "Exact place", x.spot);
      pair("Kind", x.kind, "During work", extra.duty); pair("Work", x.work, "Reported by", x.byName);
      y += 8; sec("WHAT HAPPENED"); wide("Description", tm.what);
      pair("To hospital", hp.went ? "Yes" : "No", "", ""); if (tm.now) wide("Now", tm.now);
      y += 8; sec("HOW WE PREVENT IT"); if (tm.cause) wide("Why", tm.cause); wide("What we do", tm.fix || "Being checked");
      if (tm.fix && x.fix) pair("Until", x.fixDue ? d(x.fixDue) : "", "Done", x.fixDone ? d(x.fixDone) : "Not yet");
      wide("Report", cl ? "Closed on " + dt(x.closedAt) : "Open, we are following up");
    } else {
    sec("PERSON AND INCIDENT");
    pair("Name", x.name, "Employee ID", x.employeeId);
    pair("Department", extra.department, "Reported by", x.byName);
    pair("Date", d(x.date), "Time", x.time);
    pair("Where", x.whName, "Exact place", x.spot);
    pair("Kind", x.kind, "During work", extra.duty);
    pair("Work", x.work, "Followed by", extra.to);
    y += 8;
    sec("WHAT HAPPENED");
    wide("Description", x.what); wide("Injury", x.injury); wide("Who saw it", x.witness); wide("First aid", x.firstAid);
    y += 8;
    sec("HOSPITAL AND FOLLOW-UP");
    if (hp.went) { wide("Hospital", hp.name); pair("Taken by", hp.by, "Time", hp.time); } else wide("Hospital", "Not taken to hospital");
    (x.log || []).slice().sort(function (a, b) { return a.at - b.at; }).forEach(function (l) {
      wide(d(l.date), [l.kind === "visit" ? "Doctor: " + (extra.adv[l.advice] || "") + (l.hospital ? " (" + l.hospital + ")" : "") : "Follow-up", l.from ? "Rest " + rest(l) : "", l.next ? "Next visit " + d(l.next) : "", l.note, "Written by " + l.by].filter(Boolean).join("\n"));
    });
    y += 8;
    if (x.rest || extra.leave) {
      sec("REST AND SICK LEAVE");
      if (x.rest) wide("Doctor's rest", rest(x.rest));
      wide("Leave", extra.leave ? extra.leave.status.toUpperCase() + ", " + d(extra.leave.from) + " - " + d(extra.leave.end) : "Not made yet");
      y += 8;
    }
    if ((extra.costs || []).length) { // 8.9.230 only when ticked
      sec("MEDICAL COSTS");
      extra.costs.forEach(function (c) { wide(d(c.date), c.amount.toFixed(3) + " KD" + (c.payTo ? ", paid by " + c.payTo : ", paid by the company")); });
      wide("Total", extra.costs.reduce(function (t, c) { return t + c.amount; }, 0).toFixed(3) + " KD");
      y += 8;
    }
    // 8.9.210 not typed = empty lines, the manager writes it with a pen
    if (!x.fix) room(70);
    sec("HOW WE PREVENT IT");
    if (x.cause) wide("Why", x.cause);
    if (x.fix) {
      wide("What we do", x.fix);
      if (x.fixName || x.fixDue) pair("Who", x.fixName, "Until", x.fixDue ? d(x.fixDue) : "");
      if (x.fixName || x.fixDue || x.fixDone) pair("Done", x.fixDone ? d(x.fixDone) : "Not yet", "", "");
    } else {
      room(46);
      cell(doc, M, y, 32, 46, true); cell(doc, M + 32, y, W - 32, 46, false);
      doc.setFontSize(9.5); doc.setFont("helvetica", "normal"); doc.text("What we do", M + 2, y + 5.2);
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      for (var q1 = 1; q1 <= 5; q1++) doc.line(M + 35, y + q1 * 8.6, M + W - 3, y + q1 * 8.6);
      y += 46;
    }
    if (x.closeNote) wide("Closing note", x.closeNote);
    wide("Attached", (extra.proof || "No documents") + ((extra.bad || []).length ? "\nNot included (locked or damaged PDF, sent separately): " + extra.bad.join(", ") : ""));
    }
    y += 12;
    room(30);
    doc.setFontSize(9.5);
    [["Reported by", x.byName], ["Closed by", cl ? x.closedBy : ""], [x.signName ? "Approved by" : "HR / Admin", x.signName || ""]].forEach(function (f, i) {
      var xx = M + i * 62;
      doc.text(f[0] + ":", xx, y);
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]); doc.line(xx, y + 14, xx + 54, y + 14);
      if (f[1]) doc.text(T(f[1]) + (i === 1 && x.closedAt ? "  " + dt(x.closedAt) : ""), xx, y + 19);
      if (i === 1 && cl && x.closedSig && x.closedSig !== "pen") { try { var sp = doc.getImageProperties(x.closedSig), k = Math.min(50 / sp.width, 11 / sp.height); doc.addImage(x.closedSig, "PNG", xx + 2, y + 13.5 - sp.height * k, sp.width * k, sp.height * k); } catch (er) {} }
      if (i === 2) coStamp(doc, xx + 34, y + 3, 20);
    });
    (extra.docs || []).forEach(function (p) {
      doc.addPage(); section(doc, T(p.cap).toUpperCase(), 16);
      try { var q = doc.getImageProperties(p.img), k = Math.min(W / q.width, 258 / q.height); doc.addImage(p.img, q.fileType || "JPEG", M + (W - q.width * k) / 2, 21, q.width * k, q.height * k); }
      catch (er) { doc.setFontSize(10); doc.text("This photo could not be shown.", M, 30); }
    });
    footer(doc, { more: extra.more, claimNo: (tm ? "Team report " : "Private · Incident report ") + (x.no || "") });
    return doc;
  }

  /** Documents expiring soon or expired. d: { label, rows: [{who, type, number, expiry, status, expired}], days } */
  function buildDocs(d, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 36, 36 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("DOCUMENT EXPIRY REPORT", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(10);
    doc.text(d.label.toUpperCase(), M + W, 22.5, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text((cfg.companyName || "") + "  ·  expired, or expiring within " + d.days + " days", M + W, 28, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    var rows = d.rows.map(function (r, i) { return [i + 1, r.who, r.type, r.number, r.expiry ? (r.expiry.slice(8, 10) + "/" + r.expiry.slice(5, 7) + "/" + r.expiry.slice(0, 4)) : "", (r.expired ? "EXPIRED: " : "") + r.status]; });
    if (!rows.length) rows.push(["", "Nothing expires soon", "", "", "", ""]);
    table(doc, 38, [["No.", 9], ["Who", 44, "left"], ["Document", 36, "left"], ["Number", 30, "left"], ["Expires", 22], ["Status", 41, "left"]], rows, {});
    footer(doc, { claimNo: "Document expiry · " + d.label });
    return doc;
  }

  /** Expenses and maintenance for a month or a year: totals, by type / person / vehicle, then every entry. d: { label, d: reportData } */
  /**
   * 8.9.83 audit-style expenses report (A4 landscape): A. accounts summary, B. payments ledger (every payment with reference, dates, paid to,
   * method / cheque / ref, approved by, paid / recorded by, receipts, staff confirmation, KD and running total), C. not paid yet, D. by type / person,
   * E. audit checks, F. sign-off with the company stamp. p = {label, d (reportData), by}
   */
  function buildExpenseReport(p, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape", compress: true }), d = p.d;
    var LM = 12, TW = 273, PB = 192;
    var dmy = function (iso) { return iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : ""; };
    var y = 0;
    function head1() {
      if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", LM, 8, 34, 34 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
      doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(RED[0], RED[1], RED[2]);
      doc.text(p.title || "EXPENSES REPORT", LM + TW, 15, { align: "right" });
      doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFontSize(11);
      doc.text(String(p.label).toUpperCase() + "  ·  PAYMENTS LEDGER AND AUDIT", LM + TW, 21.5, { align: "right" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text((cfg.companyName || "") + "  ·  Confidential  ·  amounts in Kuwaiti Dinar (KD)", LM + TW, 27, { align: "right" });
      doc.setTextColor(INK[0], INK[1], INK[2]);
      y = 34;
      if (p.lockNote) { doc.setFontSize(8.5); doc.setFont("helvetica", "bold"); doc.setTextColor(p.lockBad ? 200 : 40, p.lockBad ? 30 : 120, p.lockBad ? 45 : 60); doc.text(p.lockNote, LM + TW, 32, { align: "right" }); doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "normal"); y = 36; }
    }
    function sec(t) {
      if (y > PB - 22) { doc.addPage(); y = 14; }
      doc.setFont("helvetica", "bolditalic"); doc.setFontSize(11); doc.setTextColor(RED[0], RED[1], RED[2]);
      doc.text(t, LM, y); doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "normal"); y += 2;
    }
    // cols: [title, width, align]; rows: arrays; o.total (last row bold + fill), o.rh
    function tbl(cols, rows, o) {
      o = o || {}; var rh = o.rh || 6.6;
      function th() {
        var x = LM;
        cols.forEach(function (c) {
          doc.setFillColor(RED[0], RED[1], RED[2]); doc.setDrawColor(RED[0], RED[1], RED[2]); doc.rect(x, y, c[1], 7, "FD");
          doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold");
          fit(doc, c[0], x + c[1] / 2, y + 4.7, c[1] - 2, 7.5, { align: "center" }); x += c[1];
        });
        doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "normal"); y += 7;
      }
      th();
      rows.forEach(function (r, ri) {
        if (y + rh > PB) { doc.addPage(); y = 14; th(); }
        var last = o.total && ri === rows.length - 1, x = LM;
        if (last) { doc.setFillColor(FILL[0], FILL[1], FILL[2]); doc.rect(LM, y, TW_(cols), rh, "F"); }
        else if (ri % 2) { doc.setFillColor(248, 248, 250); doc.rect(LM, y, TW_(cols), rh, "F"); }
        cols.forEach(function (c, k) {
          doc.setDrawColor(LINE[0], LINE[1], LINE[2]); doc.setLineWidth(0.2); doc.rect(x, y, c[1], rh);
          doc.setFont("helvetica", last || (o.boldCol === k) ? "bold" : "normal");
          var v = r[k] == null ? "" : String(r[k]);
          if (o.red && o.red(r, k)) doc.setTextColor(200, 30, 45);
          if (v) {
            if (c[2] === "left") fit(doc, v, x + 1.5, y + rh / 2 + 1.3, c[1] - 3, 7.6);
            else if (c[2] === "right") fit(doc, v, x + c[1] - 1.5, y + rh / 2 + 1.3, c[1] - 3, 7.6, { align: "right" });
            else fit(doc, v, x + c[1] / 2, y + rh / 2 + 1.3, c[1] - 2, 7.6, { align: "center" });
          }
          doc.setTextColor(INK[0], INK[1], INK[2]); x += c[1];
        });
        y += rh;
      });
      doc.setFont("helvetica", "normal"); y += 6;
    }
    function TW_(cols) { return cols.reduce(function (a, c) { return a + c[1]; }, 0); }

    head1();
    // summary boxes
    var boxes = [["PAID OUT", kd(d.paidTotal || 0) + " KD"], ["NOT PAID YET", kd(d.unpaid || 0) + " KD"], ["PAYMENTS", String(d.rows.filter(function (r) { return r.paid; }).length)],
      ["AUDIT ISSUES", String((d.audit ? d.audit.noRcpt.length + d.audit.notConf.length + (d.audit.extra || []).reduce(function (a, c) { return a + (c[2] ? c[1].length : 0); }, 0) : 0))]];
    var bw = TW / boxes.length;
    boxes.forEach(function (b, i) {
      var x = LM + i * bw;
      doc.setFillColor(i === 0 ? RED[0] : 246, i === 0 ? RED[1] : 246, i === 0 ? RED[2] : 248); doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      doc.roundedRect(x + 1, y, bw - 2, 15, 2, 2, i === 0 ? "F" : "FD");
      doc.setTextColor(i === 0 ? 255 : MUTED[0], i === 0 ? 255 : MUTED[1], i === 0 ? 255 : MUTED[2]); doc.setFontSize(7.5); doc.setFont("helvetica", "bold");
      doc.text(b[0], x + 5, y + 5.2);
      doc.setTextColor(i === 0 ? 255 : INK[0], i === 0 ? 255 : INK[1], i === 0 ? 255 : INK[2]); doc.setFontSize(13);
      doc.text(b[1], x + 5, y + 12);
    });
    doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "normal"); y += 22;

    sec("A. ACCOUNTS SUMMARY");
    var kinds = d.kinds || [];
    tbl([["Account", 120, "left"], ["Entries", 30], ["Paid out (KD)", 50, "right"], ["Not paid yet (KD)", 45, "right"], ["Share of paid", 28]],
      kinds.map(function (k) { return [k.name, k.n, kd(k.paid), k.unpaid ? kd(k.unpaid) : "-", d.paidTotal ? Math.round(k.paid / d.paidTotal * 100) + "%" : "-"]; })
        .concat([["Total", d.rows.length, kd(d.paidTotal || 0), kd(d.unpaid || 0), "100%"]]), { total: true });

    if (d.byWh && d.byWh.length) {
      sec("A2. BY WAREHOUSE / COST CENTRE");
      tbl([["Warehouse / cost centre", 120, "left"], ["Entries", 30], ["Paid out (KD)", 50, "right"], ["Not paid yet (KD)", 45, "right"], ["Share of paid", 28]],
        d.byWh.map(function (k) { return [k.name, k.n, kd(k.paid), k.unpaid ? kd(k.unpaid) : "-", d.paidTotal ? Math.round(k.paid / d.paidTotal * 100) + "%" : "-"]; })
          .concat([["Total", d.rows.length, kd(d.paidTotal || 0), kd(d.unpaid || 0), "100%"]]), { total: true, red: function (r, k) { return k === 0 && /^No warehouse/.test(r[0]); } });
    }
    sec("B. PAYMENTS LEDGER (every payment made, in date order)");
    var run = 0, paid = d.rows.filter(function (r) { return r.paid; });
    var lrows = paid.map(function (r, i) {
      run += r.amount;
      var row = [i + 1, r.ref || "-", dmy(r.paidOn || r.date), r.kind, r.category, r.who + (r.plate ? " · " + r.plate : ""), r.desc, r.method || "-", r.approvedBy || "-", r.paidBy || "-",
        r.receipts ? String(r.receipts) : "NONE", kd(r.amount), kd(run)];
      if (d.byWh) row.splice(4, 0, r.whName || "NOT GIVEN");
      return row;
    });
    var wcol = d.byWh ? 1 : 0;
    var blank = function (at, txt) { var a = []; for (var q = 0; q < 13 + wcol; q++) a.push(""); a[at + wcol] = txt; return a; };
    if (!lrows.length) lrows.push(blank(4, "Nothing paid in this period"));
    var tr = blank(6, "Total paid out"); tr[11 + wcol] = kd(d.paidTotal || 0); lrows.push(tr);
    var lcols = d.byWh ? [["No.", 8], ["Reference", 24, "left"], ["Paid on", 17], ["Account", 22, "left"], ["Warehouse", 22, "left"], ["Type", 25, "left"], ["Paid to / person", 28, "left"], ["Details", 31, "left"],
      ["Method / ref", 22, "left"], ["Approved by", 18, "left"], ["Paid by", 17, "left"], ["Rcpt", 9], ["KD", 15, "right"], ["Running", 15, "right"]]
      : [["No.", 8], ["Reference", 26, "left"], ["Paid on", 18], ["Account", 24, "left"], ["Type", 28, "left"], ["Paid to / person", 30, "left"], ["Details", 38, "left"],
      ["Method / cheque / ref", 26, "left"], ["Approved by", 18, "left"], ["Paid / recorded by", 18, "left"], ["Rcpt", 9], ["KD", 15, "right"], ["Running", 15, "right"]];
    tbl(lcols, lrows, { total: true, red: function (r, k) { return (k === 10 + wcol && r[k] === "NONE") || (wcol && k === 4 && r[4] === "NOT GIVEN"); } });

    var waiting = d.audit ? d.audit.waiting : [];
    if (waiting.length) {
      sec("C. NOT PAID YET (" + (p.title ? "approved / waiting" : "staff expenses waiting") + ")");
      tbl([["Reference", 30, "left"], ["Date", 20], ["Person", 40, "left"], ["Type", 40, "left"], ["Details", 66, "left"], ["Status", 22], ["Approved by", 30, "left"], ["KD", 25, "right"]],
        waiting.map(function (r) { return [r.ref, dmy(r.date), r.who, r.category, r.desc, r.status, r.approvedBy || "-", kd(r.amount)]; }).concat([["Total", "", "", "", "", "", "", kd(d.unpaid || 0)]]), { total: true });
    }
    sec((waiting.length ? "D" : "C") + ". BY TYPE AND BY PERSON / PAID TO");
    var by = function (l) { return l.map(function (g) { return [g.name, g.n, kd(g.total), d.total ? Math.round(g.total / d.total * 100) + "%" : ""]; }); };
    var yy = y, pageAt = doc.getCurrentPageInfo().pageNumber;
    tbl([["Type", 70, "left"], ["Entries", 18], ["KD", 25, "right"], ["Share", 18]], by(d.byCat));
    var yEnd1 = y, pg1 = doc.getCurrentPageInfo().pageNumber;
    if (pg1 === pageAt && d.byWho.length) { // second table beside the first when it fits
      var LM0 = LM; doc.setPage(pageAt); y = yy; LM = LM0 + 140;
      tbl([["Person / paid to", 70, "left"], ["Entries", 18], ["KD", 25, "right"], ["Share", 18]], by(d.byWho));
      LM = LM0; if (doc.getCurrentPageInfo().pageNumber === pageAt) y = Math.max(y, yEnd1);
    } else if (d.byWho.length) tbl([["Person / paid to", 70, "left"], ["Entries", 18], ["KD", 25, "right"], ["Share", 18]], by(d.byWho));

    var L = waiting.length ? ["E", "F"] : ["D", "E"];
    sec(L[0] + ". AUDIT CHECKS");
    var au = d.audit || { noRcpt: [], notConf: [] };
    var chk = [["Payments without a receipt / bill photo", au.noRcpt], ["Staff payments not yet confirmed as received by the staff member", au.notConf], [p.title ? "Expenses approved / waiting, not paid yet" : "Staff expenses approved / waiting, not paid", waiting]].concat((au.extra || []).map(function (c) { return [c[0], c[1]]; }));
    tbl([["Check", 110, "left"], ["Result", 30], ["References", 133, "left"]], chk.map(function (c) {
      return [c[0], c[1].length ? c[1].length + " found" : "OK", c[1].length ? c[1].slice(0, 12).map(function (r) { return (r.ref || r.category) + " (" + kd(r.amount) + ")"; }).join(", ") + (c[1].length > 12 ? " +" + (c[1].length - 12) + " more" : "") : "-"];
    }), { red: function (r, k) { return k === 1 && r[1] !== "OK"; } });
    doc.setFontSize(8); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text("Paid out = money actually paid in the period (by the paid date). Fuel claims count when paid; rent and extras on the day they were paid. Every row comes from the app's own records.", LM, y - 1);
    doc.setTextColor(INK[0], INK[1], INK[2]); y += 6;

    if (y > PB - 34) { doc.addPage(); y = 16; }
    sec(L[1] + ". SIGN-OFF");
    y += 4; doc.setFontSize(9);
    [["Prepared by", p.by || ""], ["Checked by (accounts)", ""], ["Approved by", ""]].forEach(function (f, i) {
      var xx = LM + i * 92;
      doc.text(f[0] + ":", xx, y);
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]); doc.line(xx, y + 14, xx + 80, y + 14);
      if (f[1]) doc.text(f[1], xx, y + 19);
      doc.setFontSize(7.5); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]); doc.text("Signature / date", xx + 80, y + 19, { align: "right" }); doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFontSize(9);
      if (i === 0) coStamp(doc, xx + 58, y + 8, 22);
    });
    var n = doc.getNumberOfPages();
    for (var i = 1; i <= n; i++) {
      doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text((p.title ? "Audit report" : "Expenses report") + " · " + p.label + "  ·  " + d.rows.length + " entries  ·  generated " + dt(Date.now()) + " " + new Date().toTimeString().slice(0, 5) + (p.by ? " by " + p.by : ""), LM, 203);
      doc.text("Page " + i + " of " + n, LM + TW, 203, { align: "right" });
    }
    doc.setTextColor(INK[0], INK[1], INK[2]);
    return doc;
  }

  /**
   * Staff master file (landscape): everyone with their photo, role, department, employee ID, mobile, email, nationality, shift,
   * emergency contact, Civil ID and passport numbers with expiry dates.
   * d: { label, rows: [{photo, name, role, dept, empId, phone, email, nationality, shift, emergency, civil, civilExp, passport, passportExp, joined, expired:{civil, passport}}] }
   */
  function buildStaffMaster(d, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape", compress: true });
    var PW = 297, LM = 10, TW = PW - 2 * LM, rh = 13;
    var dmy = function (iso) { return iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : ""; };
    var cols = [["", 13], ["No.", 8], ["Name / email", 40], ["Role / department", 30], ["Employee ID", 20], ["Mobile", 28], ["Nationality", 20], ["Shift", 30],
      ["Emergency contact", 30], ["Civil ID / expiry", 27], ["Passport / expiry", 27]];
    var total = cols.reduce(function (a, c) { return a + c[1]; }, 0);
    cols[2][1] += TW - total; // fill the page width
    var title = function () {
      if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", LM, 7, 30, 30 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
      doc.setFont("helvetica", "bold"); doc.setFontSize(14); doc.setTextColor(RED[0], RED[1], RED[2]);
      doc.text("STAFF MASTER FILE", PW - LM, 13, { align: "right" });
      doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "normal"); doc.setFontSize(9);
      doc.text((cfg.companyName || "") + "  ·  " + d.rows.length + " people  ·  " + d.label, PW - LM, 19, { align: "right" });
    };
    var head = function (y) {
      var x = LM;
      cols.forEach(function (c) {
        cell(doc, x, y, c[1], 8, true);
        doc.setFontSize(8); doc.setFont("helvetica", "bold");
        doc.text(c[0], x + c[1] / 2, y + 5.2, { align: "center" });
        x += c[1];
      });
      doc.setFont("helvetica", "normal");
      return y + 8;
    };
    title();
    var y = head(26);
    d.rows.forEach(function (r, i) {
      if (y + rh > 200) { doc.addPage(); y = head(12); }
      var x = LM;
      var two = function (k, a, b, red) {
        var c = cols[k], w = c[1];
        cell(doc, x, y, w, rh, false);
        doc.setFont("helvetica", "bold");
        if (red && red[0]) doc.setTextColor(RED[0], RED[1], RED[2]);
        fit(doc, a || "", x + 1.5, y + 5, w - 3, 8.5);
        doc.setTextColor(INK[0], INK[1], INK[2]);
        doc.setFont("helvetica", "normal");
        if (b) { doc.setTextColor(red && red[1] ? RED[0] : MUTED[0], red && red[1] ? RED[1] : MUTED[1], red && red[1] ? RED[2] : MUTED[2]); fit(doc, b, x + 1.5, y + 10, w - 3, 7.5); doc.setTextColor(INK[0], INK[1], INK[2]); }
        x += w;
      };
      // photo
      cell(doc, x, y, cols[0][1], rh, false);
      if (r.photo) { try { doc.addImage(r.photo, /^data:image\/png/.test(r.photo) ? "PNG" : "JPEG", x + 1, y + 1, cols[0][1] - 2, rh - 2); } catch (e) {} }
      x += cols[0][1];
      cell(doc, x, y, cols[1][1], rh, false); doc.setFontSize(8.5); doc.text(String(i + 1), x + cols[1][1] / 2, y + 7.5, { align: "center" }); x += cols[1][1];
      two(2, r.name, r.email);
      two(3, r.role, r.dept);
      two(4, r.empId, r.joined ? "Joined " + dmy(r.joined) : "");
      two(5, r.phone, "");
      two(6, r.nationality, "");
      two(7, r.shift, "");
      two(8, r.emergencyName, r.emergencyPhone);
      two(9, r.civil, r.civilExp ? (r.civilExpired ? "EXPIRED " : "") + dmy(r.civilExp) : "", [false, r.civilExpired]);
      two(10, r.passport, r.passportExp ? (r.passportExpired ? "EXPIRED " : "") + dmy(r.passportExp) : "", [false, r.passportExpired]);
      y += rh;
    });
    var n = doc.getNumberOfPages();
    for (var i = 1; i <= n; i++) {
      doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text("Staff master file  ·  " + (cfg.companyName || "") + "  ·  confidential  ·  generated " + d.label, LM, 205);
      doc.text("Page " + i + " of " + n, PW - LM, 205, { align: "right" });
      doc.setTextColor(INK[0], INK[1], INK[2]);
    }
    return doc;
  }

  /**
   * One person's documents (Civil ID, passport, residency, licence …): their details, a table with numbers and expiry dates,
   * then each document's photos (front / back) with a caption, two to a page.
   * d: { name, employeeId, phone, nationality, department, label, docs: [{type, number, issued, expiry, status, expired, photos: [dataUrl]}] }
   */
  function buildStaffDocs(d, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var dmy = function (iso) { return iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : ""; };
    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 36, 36 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("STAFF DOCUMENTS", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(12);
    doc.text(String(d.name || "").toUpperCase(), M + W, 23, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text([d.employeeId ? "Employee ID " + d.employeeId : "", d.department || "", d.nationality || "", d.phone || ""].filter(Boolean).join("  ·  "), M + W, 29, { align: "right" });
    doc.text((cfg.companyName || "") + "  ·  made " + d.label, M + W, 34, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    var rows = d.docs.map(function (r, i) { return [i + 1, r.type, r.number || "", dmy(r.issued), dmy(r.expiry), (r.expired ? "EXPIRED: " : "") + r.status]; });
    if (!rows.length) rows.push(["", "No documents yet", "", "", "", ""]);
    table(doc, 42, [["No.", 9], ["Document", 40, "left"], ["Number", 38, "left"], ["Issued", 22], ["Expires", 22], ["Status", 51, "left"]], rows, {});
    // photos: two per page
    var slots = [], ph = 0;
    d.docs.forEach(function (r) { (r.photos || []).forEach(function (p, k) { slots.push({ img: p, cap: r.type + (r.number ? " · " + r.number : "") + ((r.photos.length > 1) ? (k === 0 ? " · front" : k === 1 ? " · back" : " · photo " + (k + 1)) : "") }); }); });
    slots.forEach(function (s) {
      if (ph % 2 === 0) doc.addPage();
      var top = ph % 2 === 0 ? 16 : 152, boxH = 122;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text(s.cap, M, top + 4);
      try {
        var pr = doc.getImageProperties(s.img), w = W, h = w * pr.height / pr.width;
        if (h > boxH) { h = boxH; w = h * pr.width / pr.height; }
        doc.addImage(s.img, /^data:image\/png/.test(s.img) ? "PNG" : "JPEG", M + (W - w) / 2, top + 8, w, h);
      } catch (e) { doc.setFont("helvetica", "normal"); doc.text("(photo could not be added)", M, top + 14); }
      ph++;
    });
    footer(doc, { claimNo: "Staff documents · " + d.name });
    return doc;
  }

  /**
   * Storage proposal for a customer, in the layout of EZ Storage's Word proposal: a cover page (address panel, presented to,
   * attention, facility, reference, date, submitted by) and a page with the storage summary, charges, notes, required documents
   * and signatures, between the letterhead and the footer.
   * p: { ref, date, company, contact, email, phone, location, commodity, volume, lines: [{desc, rate, qty, unit, amount}], total,
   *      notes: [..], docs: [..], co: {legalName, brandTitle, brandSub, storeAddress: [..], office: [..], phone, email, web},
   *      art: {logo, watermark, qr, badges} (data URLs, any may be missing) }
   */
  /** 8.9.251 page added behind the accepted quotation: who agreed in the customer portal, with the optional signature and stamp */
  function buildAccept(o, cfg) {
    var doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4", compress: true }), y = 34, W = 174;
    doc.__noStamp = true;
    doc.setFillColor(RED[0], RED[1], RED[2]); doc.rect(0, 0, 210, 5, "F");
    doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "bold"); doc.setFontSize(17);
    doc.text("QUOTATION ACCEPTED BY THE CUSTOMER", 18, 24);
    o.rows.filter(function (r) { return r[1]; }).forEach(function (r) {
      doc.setFont("helvetica", "normal"); doc.setFontSize(10.5);
      var l = doc.splitTextToSize(String(r[1]), W - 64);
      doc.setDrawColor(215, 218, 223); doc.setLineWidth(0.2); doc.line(18, y + 3.5 + (l.length - 1) * 5, 192, y + 3.5 + (l.length - 1) * 5);
      doc.setTextColor(95, 102, 112); doc.text(r[0], 18, y);
      doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "bold"); doc.text(l, 80, y);
      y += 9 + (l.length - 1) * 5;
    });
    y += 6;
    [["Signature", o.sig, 18], ["Company stamp", o.stamp, 108]].forEach(function (b) {
      doc.setDrawColor(180, 184, 190); doc.rect(b[2], y, 84, 48); doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(95, 102, 112); doc.text(b[0], b[2] + 3, y + 6);
      if (!b[1]) { doc.text("Not added - accepted online", b[2] + 42, y + 28, { align: "center" }); return; }
      var p = doc.getImageProperties(b[1]), k = Math.min(72 / p.width, 34 / p.height), w = p.width * k, h = p.height * k;
      doc.addImage(b[1], "PNG", b[2] + 42 - w / 2, y + 27 - h / 2, w, h);
    });
    y += 58; doc.setFontSize(10); doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("helvetica", "normal");
    doc.text(doc.splitTextToSize("Accepted in the customer portal of " + (cfg.companyName || "") + " with the customer's own login. Storage starts after the paper contract is signed by both sides.", W), 18, y);
    return doc;
  }
  function buildProposal(p, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var co = p.co || {}, art = p.art || {}, cur = cfg.currency || "KD";
    var T = function (t) { return String(t === undefined || t === null ? "" : t).replace(/[\u2212\u2013\u2014]/g, "-").replace(/[\u2018\u2019]/g, "'"); };
    var PINK = [230, 184, 183], BLUE = [68, 114, 196];
    var img = function (data, x, y, w, h) {
      if (!data) return false;
      try {
        if (!h) { var pr = doc.getImageProperties(data); h = w * pr.height / pr.width; }
        doc.addImage(data, /^data:image\/png/.test(data) ? "PNG" : "JPEG", x, y, w, h);
        return true;
      } catch (e) { return false; }
    };
    var logo = art.logo || window.EZ_LOGO;
    var mon = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
    var dd = String(p.date || "").split("-"), dateTxt = dd.length === 3 ? dd[2] + "-" + mon[+dd[1] - 1] + "-" + dd[0] : "";
    doc.setProperties({ title: "Proposal " + T(p.ref) + " " + T(p.company), author: co.legalName || cfg.companyName || "" });

    // ---------- page 1: cover
    doc.setFillColor(RED[0], RED[1], RED[2]);
    doc.rect(8, 16, 84, 270, "F");
    doc.setFillColor(255, 255, 255);
    doc.rect(10.5, 18.5, 79, 265, "F");
    doc.setDrawColor(200, 200, 200);
    doc.setLineWidth(0.4);
    doc.rect(12.5, 23, 75, 256);
    if (!img(art.watermark, 15, 92, 70)) img(logo, 22, 100, 56);
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFont("times", "bold");
    doc.setFontSize(11);
    doc.text("Store Address", 50, 185.5, { align: "center" });
    doc.setFont("times", "normal");
    var ly = 191.5;
    (co.storeAddress || []).forEach(function (l) { doc.text(T(l), 15.5, ly); ly += 7.3; });
    if (co.email) {
      doc.text("Email - ", 15.5, ly);
      doc.setTextColor(BLUE[0], BLUE[1], BLUE[2]);
      doc.textWithLink(co.email, 15.5 + doc.getTextWidth("Email - "), ly, { url: "mailto:" + co.email });
      doc.setTextColor(INK[0], INK[1], INK[2]);
      ly += 7.3;
    }
    if (co.web) {
      doc.text("Web - ", 15.5, ly);
      doc.setTextColor(BLUE[0], BLUE[1], BLUE[2]);
      doc.textWithLink(co.web, 15.5 + doc.getTextWidth("Web - "), ly, { url: "https://" + co.web.replace(/^https?:\/\//, "") });
      doc.setTextColor(INK[0], INK[1], INK[2]);
      ly += 7.3;
    }
    img(art.qr, 38.5, Math.max(ly + 4, 236), 23, 23);

    var X = 99;
    doc.setFont("times", "normal");
    doc.setFontSize(19);
    doc.text("PROPOSAL", X, 36);
    doc.setLineWidth(0.3);
    doc.setDrawColor(INK[0], INK[1], INK[2]);
    doc.line(X, 37.3, X + doc.getTextWidth("PROPOSAL"), 37.3);
    function label(t, x, y) {
      doc.setFont("times", "bold");
      doc.setFontSize(11);
      doc.setTextColor(RED[0], RED[1], RED[2]);
      doc.text(t, x, y);
      doc.setDrawColor(RED[0], RED[1], RED[2]);
      doc.setLineWidth(0.25);
      doc.line(x, y + 0.8, x + doc.getTextWidth(t), y + 0.8);
      doc.setTextColor(INK[0], INK[1], INK[2]);
      doc.setFont("times", "normal");
      return x + doc.getTextWidth(t);
    }
    function val(t, x, y, w) {
      doc.setFontSize(11);
      var l = doc.splitTextToSize(T(t).toUpperCase(), w || 100);
      doc.text(l, x, y);
      return l.length;
    }
    label("PRESENTED TO", X, 51.5);
    val(p.company, X, 56.5, 102);
    var ax = label("ATTN:", X + 0.5, 76.5) + 2.2;
    val(p.contact || "", ax, 76.5, 86);
    var ay = 81.5;
    if (p.email) {
      doc.setTextColor(BLUE[0], BLUE[1], BLUE[2]);
      doc.textWithLink(T(p.email), ax, ay, { url: "mailto:" + p.email });
      doc.setDrawColor(BLUE[0], BLUE[1], BLUE[2]);
      doc.line(ax, ay + 0.8, ax + doc.getTextWidth(T(p.email)), ay + 0.8);
      doc.setTextColor(INK[0], INK[1], INK[2]);
      ay += 4.8;
    }
    if (p.phone) doc.text(T(p.phone), ax, ay);
    label("FACILITY LOCATION", X, 96);
    val(p.location, X, 101, 100);
    label("REFERENCE NO", X, 121);
    val(p.ref, X, 126, 100);
    label("DATE", X, 151.5);
    val(dateTxt, X, 156.5, 100);
    label("SUBMITTED BY", 103.5, 198);
    img(logo, 108, 220, 60);
    doc.setFontSize(11);
    doc.text(doc.splitTextToSize(T(co.legalName || cfg.companyName || "").toUpperCase(), 96), 103.5, 270);

    // ---------- page 2: proposal
    doc.addPage();
    if (art.watermark) {
      try { doc.addImage(art.watermark, "JPEG", 8, 112, 196, 196 * 1181 / 1890); } catch (e) {}
    }
    img(logo, 4, 8, 42);
    doc.setFont("times", "normal");
    doc.setFontSize(23);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text(T(co.brandTitle || cfg.companyName || "").toUpperCase(), 187, 17.5, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    if (co.brandSub) doc.text(T(co.brandSub).toUpperCase(), 201, 24, { align: "right" });
    doc.setDrawColor(INK[0], INK[1], INK[2]);
    doc.setLineWidth(0.3);
    doc.line(0, 31, 204, 31);

    doc.setFont("times", "normal");
    doc.setFontSize(11);
    var ttl = "3PL Storage Proposal";
    doc.text(ttl, 105, 54, { align: "center" });
    doc.setLineWidth(0.25);
    doc.line(105 - doc.getTextWidth(ttl) / 2, 54.8, 105 + doc.getTextWidth(ttl) / 2, 54.8);

    var L = 17.5, R = 201.5, TW = R - L, y = 61.5;
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    [["COMMODITY:", p.commodity], ["ESTIMATE VOLUME:", p.volume], ["LOCATION:", p.location]].forEach(function (r) {
      doc.rect(L, y, 63.5, 6.4);
      doc.rect(L + 63.5, y, TW - 63.5, 6.4);
      doc.setFontSize(10.5);
      doc.text(r[0], L + 1.5, y + 4.6);
      fit(doc, T(r[1]).toUpperCase(), L + 65, y + 4.6, TW - 67, 10.5);
      y += 6.4;
    });

    y += 5;
    var cols = [["No", 15, "left"], ["Description", 85, "center"], ["Unit\nPrice", 23, "center"], ["VOLUME", 29, "left"], ["Total (KWD)", 32.5, "left"]];
    var x = L;
    cols.forEach(function (c) {
      doc.setFillColor(PINK[0], PINK[1], PINK[2]); // text drawing changes the fill colour, so set it for every cell
      doc.rect(x, y, c[1], 9.5, "FD");
      doc.setFontSize(10.5);
      var tl = c[0].split("\n");
      tl.forEach(function (t, i) {
        doc.text(t, c[2] === "center" ? x + c[1] / 2 : x + 2.5, y + 4.2 + i * 4.3, { align: c[2] === "center" ? "center" : "left" });
      });
      x += c[1];
    });
    y += 9.5;
    var money = function (n) {
      n = Number(n) || 0;
      return n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 3 : 0, maximumFractionDigits: 3 });
    };
    var rows = (p.lines || []).length ? p.lines : [{}];
    rows.concat([{ blank: true }]).forEach(function (r, i) {
      var vals = r.blank ? ["", "", "", "", ""] : [String(i + 1), T(r.desc || "Storage Charges"), r.rate === "" || r.rate === undefined ? "" : money(r.rate) + "kd",
        (r.qty === "" || r.qty === undefined ? "" : money(r.qty)) + (r.unit ? " " + r.unit : ""), r.amount === undefined ? "" : money(r.amount)];
      var h = 7.6;
      if (y + h > 262) { doc.addPage(); y = 40; }
      x = L;
      cols.forEach(function (c, k) {
        doc.rect(x, y, c[1], h);
        doc.setFontSize(10.5);
        if (vals[k]) {
          if (k === 4) fit(doc, vals[k], x + c[1] - 2.5, y + 5, c[1] - 4, 10.5, { align: "right" });
          else if (k === 0) doc.text(vals[k], x + 5, y + 5);
          else if (k === 2) fit(doc, vals[k], x + c[1] / 2, y + 5, c[1] - 3, 10.5, { align: "center" });
          else fit(doc, vals[k], x + 1.8, y + 5, c[1] - 3.5, 10.5);
        }
        x += c[1];
      });
      y += h;
    });
    doc.rect(L, y, TW - 32.5, 7.6);
    doc.rect(R - 32.5, y, 32.5, 7.6);
    doc.text("TOTAL", L + (TW - 32.5) / 2, y + 5, { align: "center" });
    doc.text(money(p.total), R - 2.5, y + 5, { align: "right" });
    y += 7.6 + 7;

    // 8.9.251 offloading, handling … : rates only, never in the monthly total
    if ((p.charges || []).length) {
      if (y + 16 + p.charges.length * 7.2 > 262) { doc.addPage(); y = 40; }
      doc.setFontSize(10.5);
      doc.setFillColor(PINK[0], PINK[1], PINK[2]);
      doc.rect(L, y, TW, 7.2, "FD");
      doc.text("OTHER CHARGES (only when used, invoiced separately)", L + 2.5, y + 5);
      y += 7.2;
      p.charges.forEach(function (c) {
        if (y > 255) { doc.addPage(); y = 40; }
        doc.rect(L, y, TW - 62, 7.2); doc.rect(R - 62, y, 62, 7.2);
        fit(doc, T(c.desc), L + 2.5, y + 5, TW - 66, 10.5);
        fit(doc, "KD " + Number(c.rate).toFixed(3) + " " + T(c.per), R - 2.5, y + 5, 58, 10.5, { align: "right" });
        y += 7.2;
      });
      y += 7;
    }

    doc.setFontSize(10.5);
    (p.notes || []).forEach(function (n) {
      var nl = doc.splitTextToSize(T(n), TW - 14);
      if (y + nl.length * 4.6 > 262) { doc.addPage(); y = 40; }
      doc.circle(L + 5.5, y - 1.2, 0.7, "F");
      doc.text(nl, L + 10, y);
      y += nl.length * 4.6 + 2;
    });

    if ((p.docs || []).length) {
      y += 7;
      var need = 8 + p.docs.reduce(function (a, t) { return a + doc.splitTextToSize(T(t), TW - 10).length * 5.6; }, 0);
      if (y + need > 222) { doc.addPage(); y = 40; }
      doc.text("REQUIRED DOCUMENTS", L + 2.5, y);
      doc.line(L + 2.5, y + 0.8, L + 2.5 + doc.getTextWidth("REQUIRED DOCUMENTS"), y + 0.8);
      y += 10;
      p.docs.forEach(function (t, i) {
        var dl = doc.splitTextToSize(T(t), TW - 10);
        doc.text((i + 1) + ".", L + 2.5, y);
        doc.text(dl, L + 8, y);
        y += dl.length * 5.6;
      });
    }

    // signatures, kept together
    var sy = Math.max(y + 10, 225);
    if (sy + 32 > 264) { doc.addPage(); sy = 40; }
    doc.setFontSize(11);
    [[20.5, "for " + (cfg.companyName || "")], [126, "for Client"]].forEach(function (c) {
      doc.text("Signatures:", c[0], sy);
      if (c[0] < 100) coStamp(doc, c[0] + 62, sy + 14, 28);
      doc.text(c[1], c[0] + (c[0] > 100 ? 1 : 0), sy + 9.6);
      doc.text("Name: ____________________", c[0] + 1.3, sy + 19.5);
      doc.text("Date: _____________________", c[0] + 1.3, sy + 29);
    });

    // letterhead footer on every page after the cover
    var n = doc.getNumberOfPages();
    for (var pg = 2; pg <= n; pg++) {
      doc.setPage(pg);
      if (pg > 2) {
        img(logo, 4, 8, 42);
        doc.setFont("times", "normal"); doc.setFontSize(23); doc.setTextColor(RED[0], RED[1], RED[2]);
        doc.text(T(co.brandTitle || cfg.companyName || "").toUpperCase(), 187, 17.5, { align: "right" });
        doc.setTextColor(INK[0], INK[1], INK[2]); doc.setLineWidth(0.3); doc.line(0, 31, 204, 31);
      }
      doc.setDrawColor(RED[0], RED[1], RED[2]);
      doc.setLineWidth(0.35);
      doc.line(6.5, 268, 204, 268);
      img(art.qr, 10.5, 271, 15, 15);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(RED[0], RED[1], RED[2]);
      (co.office || []).forEach(function (l, i) { doc.text(T(l), 31, 278 + i * 4.2); });
      [co.phone ? "T: " + co.phone : "", co.email, co.web].filter(Boolean).forEach(function (l, i) { doc.text(T(l), 159, 278 + i * 4.2); });
      img(art.badges, 95, 275.5, 30);
      doc.setTextColor(INK[0], INK[1], INK[2]);
    }
    return doc;
  }

  /** "One Thousand Two Hundred" for 1200 (whole numbers up to millions). */
  function words(n) {
    var ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
    var tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
    function under1000(x) {
      var h = Math.floor(x / 100), r = x % 100, o = [];
      if (h) o.push(ones[h] + " Hundred");
      if (r) o.push(r < 20 ? ones[r] : tens[Math.floor(r / 10)] + (r % 10 ? "-" + ones[r % 10] : ""));
      return o.join(" ");
    }
    n = Math.floor(n);
    if (!n) return "Zero";
    var parts = [], units = [["Million", 1e6], ["Thousand", 1e3]];
    units.forEach(function (u) { var q = Math.floor(n / u[1]); if (q) { parts.push(under1000(q) + " " + u[0]); n -= q * u[1]; } });
    if (n) parts.push(under1000(n));
    return parts.join(" ");
  }
  /** Kuwaiti Dinars One Thousand Two Hundred and Fils 500 Only */
  function kdWords(v) {
    v = Math.round((Number(v) || 0) * 1000);
    var kd = Math.floor(v / 1000), fils = v % 1000;
    return "Kuwaiti Dinars " + words(kd) + (fils ? " and Fils " + fils : "") + " Only";
  }

  /** Company letterhead (logo, name, line) at the top and contact footer at the bottom of a page. */
  function letterhead(doc, co, art, cfg) {
    var logo = art.logo || window.EZ_LOGO;
    if (logo) { try { var pr = doc.getImageProperties(logo); doc.addImage(logo, /^data:image\/png/.test(logo) ? "PNG" : "JPEG", 4, 8, 42, 42 * pr.height / pr.width); } catch (e) {} }
    doc.setFont("times", "normal"); doc.setFontSize(23); doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text(String(co.brandTitle || cfg.companyName || "").toUpperCase(), 187, 17.5, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    if (co.brandSub) { doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.text(String(co.brandSub).toUpperCase(), 201, 24, { align: "right" }); }
    doc.setDrawColor(INK[0], INK[1], INK[2]); doc.setLineWidth(0.3); doc.line(0, 31, 204, 31);
    doc.setDrawColor(RED[0], RED[1], RED[2]); doc.setLineWidth(0.35); doc.line(6.5, 268, 204, 268);
    if (art.qr) { try { doc.addImage(art.qr, "JPEG", 10.5, 271, 15, 15); } catch (e) {} }
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(RED[0], RED[1], RED[2]);
    (co.office || []).forEach(function (l, i) { doc.text(String(l).replace(/[–—]/g, "-"), 31, 278 + i * 4.2); });
    [co.phone ? "T: " + co.phone : "", co.email, co.web].filter(Boolean).forEach(function (l, i) { doc.text(l, 159, 278 + i * 4.2); });
    if (art.badges) { try { var bp = doc.getImageProperties(art.badges); doc.addImage(art.badges, "JPEG", 95, 275.5, 30, 30 * bp.height / bp.width); } catch (e) {} }
    doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont("times", "normal");
  }

  /**
   * Monthly storage invoice on the company letterhead.
   * p: { no, date, dueDate, from, to, month, jobNo, company, contact, phone, email, address, lines: [{desc, qty, unit, rate, amount}], total,
   *      notes, bank: [..], status, paidDate, paidRef, co: {...}, art: {...} }
   */
  function buildInvoice(p, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var co = p.co || {}, art = p.art || {}, PINK = [230, 184, 183];
    var T = function (t) { return String(t === undefined || t === null ? "" : t).replace(/[−–—]/g, "-").replace(/[‘’]/g, "'"); };
    var money = function (n) { n = Number(n) || 0; return n.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); };
    var rate4 = function (n) { n = Number(n) || 0; return n.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 4 }); };
    doc.setProperties({ title: "Invoice " + p.no + " " + T(p.company), author: co.legalName || cfg.companyName || "" });
    letterhead(doc, co, art, cfg);
    doc.setFontSize(16);
    doc.setFont("times", "bold");
    doc.text("INVOICE", 105, 44, { align: "center" });
    doc.setLineWidth(0.3); doc.setDrawColor(0, 0, 0);
    doc.line(105 - doc.getTextWidth("INVOICE") / 2, 45, 105 + doc.getTextWidth("INVOICE") / 2, 45);
    if (p.status === "paid" || p.status === "cancelled") {
      doc.setFontSize(20);
      doc.setTextColor(p.status === "paid" ? 21 : 185, p.status === "paid" ? 128 : 40, p.status === "paid" ? 61 : 40);
      doc.text(p.status === "paid" ? "PAID" : "CANCELLED", 196, 44, { align: "right" });
      doc.setTextColor(0, 0, 0);
    }
    // bill to / invoice details
    var L = 14, y = 52;
    doc.setLineWidth(0.25);
    doc.rect(L, y, 96, 38); doc.rect(L + 98, y, 84, 38);
    doc.setFont("times", "bold"); doc.setFontSize(10);
    doc.text("BILL TO", L + 3, y + 6);
    doc.setFontSize(11.5);
    doc.text(doc.splitTextToSize(T(p.company).toUpperCase(), 90).slice(0, 2), L + 3, y + 12);
    doc.setFont("times", "normal"); doc.setFontSize(10);
    var by = y + (doc.splitTextToSize(T(p.company).toUpperCase(), 90).length > 1 ? 23 : 18.5);
    [p.contact ? "Attn: " + T(p.contact) : "", T(p.address), [p.phone ? "Tel: " + T(p.phone) : "", T(p.email)].filter(Boolean).join("  ·  ")].filter(Boolean).forEach(function (t) { doc.text(doc.splitTextToSize(t, 90)[0], L + 3, by); by += 5; });
    [["Invoice No.", p.no], ["Invoice date", d(p.date)], ["Due date", d(p.dueDate)], p.jobNo || !p.storage ? ["Job order", T(p.jobNo)] : ["Service", "Storage charges"], ["Period", d(p.from) + " - " + d(p.to)]].forEach(function (r, i) {
      doc.setFont("times", "bold"); doc.text(r[0], L + 101, y + 7 + i * 6.8);
      doc.setFont("times", "normal"); doc.text(String(r[1] || ""), L + 128, y + 7 + i * 6.8);
    });
    // charges
    y += 46;
    var cols = [["No", 12], ["Description", 82], ["Qty", 18], ["Unit", 22], ["Rate (KWD)", 22], ["Amount (KWD)", 26]], x = L;
    cols.forEach(function (c) {
      doc.setFillColor(PINK[0], PINK[1], PINK[2]);
      doc.rect(x, y, c[1], 8, "FD");
      doc.setFont("times", "bold"); doc.setFontSize(10);
      doc.text(c[0], x + c[1] / 2, y + 5.3, { align: "center" });
      x += c[1];
    });
    y += 8;
    doc.setFont("times", "normal");
    (p.lines || []).forEach(function (l, i) {
      var dl = doc.splitTextToSize(T(l.desc), 78), h = Math.max(7.5, dl.length * 4.4 + 3);
      if (y + h > 225) { doc.addPage(); letterhead(doc, co, art, cfg); y = 40; }
      x = L;
      var vals = [String(i + 1), dl, l.qty === "" || l.qty === undefined ? "" : String(l.qty), T(l.unit), l.rate === "" ? "" : rate4(l.rate), money(l.amount)];
      cols.forEach(function (c, k) {
        doc.rect(x, y, c[1], h);
        if (k === 1) doc.text(vals[k], x + 2, y + 5);
        else if (k >= 4) doc.text(vals[k], x + c[1] - 2, y + 5, { align: "right" });
        else doc.text(vals[k], x + c[1] / 2, y + 5, { align: "center" });
        x += c[1];
      });
      y += h;
    });
    doc.setFont("times", "bold");
    doc.rect(L, y, 156, 8); doc.rect(L + 156, y, 26, 8);
    doc.text("TOTAL (KWD)", L + 154, y + 5.3, { align: "right" });
    doc.text(money(p.total), L + 180, y + 5.3, { align: "right" });
    y += 13;
    doc.setFontSize(10);
    doc.setFont("times", "italic");
    doc.text(doc.splitTextToSize("Amount in words: " + kdWords(p.total), 182), L, y);
    doc.setFont("times", "normal");
    y += 10;
    if (p.notes) {
      var nl = doc.splitTextToSize(T(p.notes), 182);
      doc.text(nl, L, y);
      y += nl.length * 4.6 + 5;
    }
    if (p.storage && (p.storage.rows || []).length) {
      // storage detail, like EZ Management's sheet: opening, received, removed, closing CBM, rate and amount per week / month
      var sc = [["Period", 50], ["Opening CBM", 22], ["Received", 20], ["Removed CBM", 22], ["Closing CBM", 22], ["Rate", 20], ["Amount (KWD)", 26]];
      if (y + 24 > 250) { doc.addPage(); letterhead(doc, co, art, cfg); y = 40; }
      doc.setFont("times", "bold"); doc.setFontSize(10.5);
      var st = "STORAGE CHARGES DETAIL (" + (p.storage.mode === "month" ? "MONTHLY" : "WEEKLY") + " RATE " + rate4(p.storage.rate) + " KWD PER CBM)";
      doc.text(st, L, y); doc.line(L, y + 0.8, L + doc.getTextWidth(st), y + 0.8);
      y += 4;
      var hdr = function () {
        x = L; doc.setFont("times", "bold"); doc.setFontSize(9);
        sc.forEach(function (c) { doc.setFillColor(PINK[0], PINK[1], PINK[2]); doc.rect(x, y, c[1], 7, "FD"); doc.text(c[0], x + c[1] / 2, y + 4.7, { align: "center" }); x += c[1]; });
        y += 7; doc.setFont("times", "normal");
      };
      hdr();
      var c3 = function (n) { return (Math.round((Number(n) || 0) * 1000) / 1000).toFixed(3); };
      p.storage.rows.forEach(function (r) {
        if (y + 6.5 > 262) { doc.addPage(); letterhead(doc, co, art, cfg); y = 40; hdr(); }
        var per = T(String(r.desc || "").replace("STORAGE CHARGES - ", "")) + (r.days < r.full ? " (" + r.days + " d)" : "");
        var vals = [per, c3(r.open), r.inC ? c3(r.inC) : "", r.outC ? c3(r.outC) : "", c3(r.close), rate4(r.rate), money(r.amount)];
        x = L;
        sc.forEach(function (c, k) { doc.rect(x, y, c[1], 6.5); if (k === 0) doc.text(vals[k], x + 1.5, y + 4.4); else doc.text(vals[k], x + c[1] - 1.5, y + 4.4, { align: "right" }); x += c[1]; });
        y += 6.5;
      });
      doc.setFontSize(10);
      y += 8;
    }
    if (p.storage && (p.storage.days || []).length) {
      // EZ Management's Excel "Invoice" sheet: shipment movement summary, one row per day
      var dc = [["Date", 19], ["Opening CBM", 20], ["New CBM", 17], ["Shipment details", 33], ["Removed CBM", 19], ["Removed details", 33], ["Closing CBM", 20], ["Amount", 21]];
      if (y + 30 > 250) { doc.addPage(); letterhead(doc, co, art, cfg); y = 40; }
      doc.setFont("times", "bold"); doc.setFontSize(10.5);
      var dt = "SHIPMENT MOVEMENT SUMMARY (DAILY RATE " + rate4(p.storage.rate) + " KWD PER CBM)";
      doc.text(dt, L, y); doc.line(L, y + 0.8, L + doc.getTextWidth(dt), y + 0.8);
      doc.setFont("times", "normal"); doc.setFontSize(9);
      doc.text("Opening CBM " + (Math.round(p.storage.open * 1000) / 1000).toFixed(3) + "   ·   Final CBM " + (Math.round(p.storage.close * 1000) / 1000).toFixed(3) +
        "   ·   Storage " + money(p.storage.storageKD) + "   ·   Offloading " + money(p.storage.offKD) + "   ·   Other " + money(p.storage.otherKD), L, y + 5);
      y += 8;
      var dh = function () {
        x = L; doc.setFont("times", "bold"); doc.setFontSize(8.5);
        dc.forEach(function (c) { doc.setFillColor(PINK[0], PINK[1], PINK[2]); doc.rect(x, y, c[1], 6.5, "FD"); doc.text(c[0], x + c[1] / 2, y + 4.4, { align: "center" }); x += c[1]; });
        y += 6.5; doc.setFont("times", "normal");
      };
      dh();
      var f3 = function (n) { return (Math.round((Number(n) || 0) * 1000) / 1000).toFixed(3); };
      p.storage.days.forEach(function (r) {
        if (y + 5.4 > 268) { doc.addPage(); letterhead(doc, co, art, cfg); y = 40; dh(); }
        var cut = function (t, w) { t = T(t || ""); while (t && doc.getTextWidth(t) > w - 2) t = t.slice(0, -1); return t; };
        var vals = [r.date.slice(8, 10) + "." + r.date.slice(5, 7) + "." + r.date.slice(0, 4), f3(r.open), r.inC ? f3(r.inC) : "", cut(r.inD, 33), r.outC ? f3(r.outC) : "", cut(r.outD, 33), f3(r.close), money(r.amount)];
        x = L;
        dc.forEach(function (c, k) {
          if (r.inC || r.outC) { doc.setFillColor(r.inC ? 232 : 252, r.inC ? 246 : 236, r.inC ? 236 : 236); doc.rect(x, y, c[1], 5.4, "FD"); } else doc.rect(x, y, c[1], 5.4);
          if (k === 0 || k === 3 || k === 5) doc.text(vals[k], x + 1, y + 3.8); else doc.text(vals[k], x + c[1] - 1, y + 3.8, { align: "right" });
          x += c[1];
        });
        y += 5.4;
      });
      doc.setFontSize(10);
      y += 8;
    }
    if ((p.bank || []).length) {
      if (y + 8 + p.bank.length * 5 > 232) { doc.addPage(); letterhead(doc, co, art, cfg); y = 40; }
      doc.setFont("times", "bold"); doc.text("PAYMENT DETAILS", L, y);
      doc.line(L, y + 0.8, L + doc.getTextWidth("PAYMENT DETAILS"), y + 0.8);
      doc.setFont("times", "normal");
      p.bank.forEach(function (b, i) { doc.text(T(b), L, y + 6 + i * 5); });
      y += 8 + p.bank.length * 5;
    }
    if (p.status === "paid") { doc.setFont("times", "italic"); doc.text("Received with thanks on " + d(p.paidDate) + (p.paidRef ? " (" + T(p.paidRef) + ")" : "") + ".", L, y + 2); doc.setFont("times", "normal"); }
    var sy = Math.max(y + 12, 236);
    if (sy + 24 > 264) { doc.addPage(); letterhead(doc, co, art, cfg); sy = 50; }
    doc.setFontSize(11);
    [[L + 6, "for " + (cfg.companyName || ""), "Authorized signature: ____________________"], [120, "Received by (customer)", "Name & signature: ____________________"]].forEach(function (c) {
      if (c[0] < 100) coStamp(doc, c[0] + 62, sy + 10, 26);
      doc.text(c[1], c[0], sy);
      doc.text(c[2], c[0], sy + 16);
    });
    return doc;
  }

  /** Attendance report: per-person summary, then every clock in / out. d: { title, from, to, by, summary: [[...]], rows: [[...]] } */
  function buildAttendanceReport(d, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    doc.setProperties({ title: d.title, author: cfg.companyName || "" });
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
    doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("ATTENDANCE REPORT", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFontSize(10);
    doc.text(String(d.title || "").replace(/[\u2013\u2014]/g, "-"), M + W, 22, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.text(dRange(d.from, d.to) + "   ·   " + (cfg.companyName || ""), M + W, 28, { align: "right" });
    var y = 40;
    section(doc, "A. SUMMARY PER PERSON", y);
    y = table(doc, y + 2, [["Staff", 62, "left"], ["Employee ID", 26], ["Days", 18, "right"], ["Hours worked", 26, "right"], ["OT approved", 25, "right"], ["OT waiting", 25, "right"]], d.summary);
    y += 10;
    if (y > 260) { doc.addPage(); y = 16; }
    section(doc, "B. EVERY CLOCK IN / OUT", y);
    table(doc, y + 2, [["Date", 26], ["Staff", 50, "left"], ["Warehouse", 46, "left"], ["In", 18], ["Out", 18], ["Hours", 24, "right"]], d.rows);
    footer(doc, { claimNo: "Attendance " + dRange(d.from, d.to) + (d.by ? "  ·  by " + d.by : "") });
    return doc;
  }
  function dRange(a, b) { return (a ? d(a) : "") + " - " + (b ? d(b) : ""); }

  /** 7.13 inventory: header shared by the stock PDFs */
  function invHead(doc, title, line2, line3) {
    if (window.EZ_LOGO) { try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {} }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text(title, M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(10.5);
    doc.text(String(line2 || ""), M + W, 22.5, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text(String(line3 || ""), M + W, 28, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    return 38;
  }
  function invQ(x) { return String(Math.round((Number(x) || 0) * 100) / 100); }
  function invEnd(doc, y, o, note) {
    if (y > 262) { doc.addPage(); y = 16; }
    y += 10;
    doc.setFontSize(9);
    doc.text("Prepared by: " + (o.by || ""), M, y);
    coStamp(doc, M + 75, y - 2, 22);
    doc.text("Date: " + d(o.today || ""), M + W, y, { align: "right" });
    doc.setFontSize(8);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text(note, M, y + 6);
    doc.setTextColor(INK[0], INK[1], INK[2]);
  }

  /** 8.9.120 stock report options: o.vol "cbm" | "sqm" | "both" | "none", o.codes {sku, pid} (item code / SKU and Pallet ID columns) */
  function stkSet(o) {
    var v = (o && o.vol) || "cbm", c = (o && o.codes) || {};
    return { cbm: v === "cbm" || v === "both", sqm: v === "sqm" || v === "both", sku: !!c.sku, pid: !!c.pid };
  }
  function bSqm(b) { return Number(b.l) > 0 && Number(b.w) > 0 ? Number(b.l) * Number(b.w) / 1e4 * (Number(b.qty) || 0) : 0; }
  function sqmSum(list) { var t = 0; (list || []).forEach(function (b) { t += bSqm(b); }); return t; }
  function sqmTxt(b) { return Number(b.l) > 0 && Number(b.w) > 0 ? num(bSqm(b), 2) : "-"; }
  /** the column at flex takes the room left (at least minFlex mm); other columns shrink when there isn't enough */
  function layCols(cols, flex, minFlex) {
    var fixed = 0;
    cols.forEach(function (c, i) { if (i !== flex) fixed += c[1]; });
    if (W - fixed < minFlex) {
      var k = (W - minFlex) / fixed; fixed = 0;
      cols.forEach(function (c, i) { if (i !== flex) { c[1] = Math.floor(c[1] * k * 10) / 10; fixed += c[1]; } });
    }
    cols[flex][1] = Math.round((W - fixed) * 10) / 10;
    return cols;
  }
  function pidTxt(b) { return (b.pids || []).join("\n") || "-"; }

  /** customer card side facts for a list of buckets */
  function custSide(list, o, S) {
    var whs = {}, locs = {}, q = 0, cb = 0, first = "";
    list.forEach(function (b) { whs[b.wh] = 1; if (b.loc) locs[b.wh + "|" + b.loc] = 1; q += b.qty; cb += b.cbm; if (b.first && (!first || b.first < first)) first = b.first; });
    return [["Warehouse(s)", Object.keys(whs).map(o.whName).join(", ") || "-"], ["Locations used", String(Object.keys(locs).length)], ["Line items", String(list.length)], ["Total quantity", o.sumQ ? o.sumQ(list) : invQ(q)]]
      .filter(function (r) { return !(o.online && r[0] === "Locations used"); })
      .concat(S.cbm ? [["Total CBM", num(cb, 3)]] : []).concat(S.sqm ? [["Total SQM", num(sqmSum(list), 2)]] : []).concat([["Goods in store since", first ? d(first) : "-"]]);
  }

  /** 8.9.248 form the customer prints, ticks and sends back.
   *  p: { no, company, contact, phone, email, area, cr, kinds [[key, title, items [], ticked []]], box (containers only), types {key: ticked}, lines [{desc, kind, qty, pl, pw, ph, kg, cnt, temp}] } */
  function buildInqForm(p, cfg) {
    var doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4", compress: true }), run = "Storage inquiry form" + (p.no ? " " + p.no : ""), co = corpCo(cfg);
    doc.__noStamp = true; doc.setProperties({ title: run, author: cfg.companyName || "" });
    var ink = function () { doc.setTextColor(INK[0], INK[1], INK[2]); }, grey = function () { doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]); };
    /** box to tick + text; returns the x after it */
    var tick = function (x, y, t, on, w) {
      doc.setDrawColor(70, 74, 84); doc.setLineWidth(0.3); doc.rect(x, y - 3, 3.4, 3.4);
      if (on) { doc.setLineWidth(0.6); doc.line(x + 0.7, y - 1.3, x + 1.5, y - 0.3); doc.line(x + 1.5, y - 0.3, x + 2.9, y - 2.6); }
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); ink();
      if (w) fit(doc, cT(t), x + 5, y, w - 6, 8.5); else doc.text(cT(t), x + 5, y);
      return x + 5 + doc.getTextWidth(cT(t)) + 6;
    };
    /** label + writing line, filled in when we know it */
    var fill = function (x, y, w, label, v) {
      doc.setFont("helvetica", "normal"); doc.setFontSize(8); grey(); doc.text(cT(label), x, y);
      var lw = doc.getTextWidth(cT(label)) + 2; doc.setDrawColor(160, 160, 166); doc.setLineWidth(0.2); doc.line(x + lw, y + 0.8, x + w, y + 0.8);
      if (v) { doc.setFont("helvetica", "bold"); ink(); fit(doc, cT(v), x + lw + 1, y, w - lw - 2, 9); }
    };
    var ask = function (y, label, opts) {
      doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); ink(); doc.text(cT(label), M, y);
      var x = M + 52; opts.forEach(function (o) { x = tick(x, y, o); }); return x;
    };
    corpHead(doc, cfg, "STORAGE INQUIRY FORM", { ref: p.no || "", tag: "PLEASE FILL IN AND SEND BACK", cells: [] });
    var y = 49, half = (W - 6) / 2;
    y = corpSec(doc, "1. Your details", y + 1) + 2;
    [["Company / name:", p.company, "Contact person:", p.contact], ["Mobile / WhatsApp:", p.phone, "Email:", p.email], ["Area / address:", p.area, "CR / Civil ID no.:", p.cr]].forEach(function (a) {
      fill(M, y, half, a[0], a[1]); fill(M + half + 6, y, half, a[2], a[3]); y += 7.5; });
    y = corpSec(doc, p.box ? "2. Containers" : "2. What do you want to store?", y + 2, "Please tick") + 1;
    if (!p.box) { var x = M; [["food", "Dry food"], ["chilled", "Chilled"], ["frozen", "Frozen"], ["general", "General goods (not food)"]].forEach(function (t) { x = tick(x, y, t[1], p.types[t[0]]); }); y += 7; }
    if (p.box || p.types.all) {
      if (!p.box) { doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); ink(); doc.text("Containers, how many:", M, y); }
      ["20 ft", "40 ft", "40 ft HC"].forEach(function (t, i) { var cx = M + (p.box ? 0 : 42) + i * 44; tick(cx, y, t, false); doc.setDrawColor(160, 160, 166); doc.setLineWidth(0.2); doc.line(cx + 22, y + 0.8, cx + 38, y + 0.8); });
      y += 7;
    }
    if (p.kinds.length) {
      y = corpSec(doc, "3. Which items?", y + 2, "Tick all that you have") + 1;
      var n = p.kinds.length, cw = W / n, sub = n === 1 ? 4 : n === 2 ? 2 : 1, rows = 0;
      p.kinds.forEach(function (k, i) {
        var x0 = M + i * cw, L = k[2], per = Math.ceil(L.length / sub);
        doc.setFillColor(CORP_TOT[0], CORP_TOT[1], CORP_TOT[2]); doc.rect(x0, y - 3, cw - 2, 6, "F");
        doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.setTextColor(RED[0], RED[1], RED[2]); doc.text(cT(k[1]), x0 + 2, y + 1.1);
        L.forEach(function (t, m) { tick(x0 + Math.floor(m / per) * (cw / sub), y + 8 + (m % per) * 4.9, t, (k[3] || []).indexOf(t) >= 0, cw / sub); });
        rows = Math.max(rows, per);
      });
      y += 8 + rows * 4.9;
      p.kinds.forEach(function (k, i) { fill(M + i * cw, y + 1, cw - 4, "Other:", ""); });
      y += 7;
    }
    // the goods, one line for each pallet size
    var cols = p.box ? [["No.", 9], ["What is inside", 73], ["Size", 24], ["How many", 24], ["Weight each (kg)", 28], ["Remarks", W - 158]]
      : [["No.", 8], ["Item", 42], [p.food ? "Dry / Chilled / Frozen" : "Remarks", 21], ["Pallets", 14], ["Length cm", 15], ["Width cm", 15], ["Height cm", 15], ["Kg per pallet", 15], ["Cartons / pcs", 16], ["Temp. °C", 0]];
    if (!p.box) cols[9][1] = W - cols.reduce(function (a, c) { return a + c[1]; }, 0);
    var rh = 7.4, min = 6, data = p.lines.slice(0, 20).map(function (l) { return p.box ? [l.desc, l.size, l.qty, l.kg, ""] : [l.desc, l.kind, l.pallets, l.pl, l.pw, l.ph, l.kg, l.cnt, l.temp]; });
    if (y + 12 + 10 + Math.max(min, data.length) * rh > 278) { doc.addPage(); y = corpRun(doc, cfg, run) + 2; }
    y = corpSec(doc, (p.kinds.length ? "4" : "3") + (p.box ? ". Goods in the containers" : ". Pallets and quantity"), y + 2, p.box ? "" : "One line for each item or pallet size");
    var head = function () {
      var x = M; doc.setFillColor(CORP_HEAD[0], CORP_HEAD[1], CORP_HEAD[2]); doc.rect(M, y, W, 9, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(7); doc.setTextColor(255, 255, 255);
      cols.forEach(function (c) { var t = doc.splitTextToSize(c[0], c[1] - 1.5); doc.text(t, x + c[1] / 2, y + (t.length > 1 ? 3.9 : 5.4), { align: "center" }); x += c[1]; });
      y += 9;
    };
    head();
    var room = Math.floor((278 - y) / rh), nrow = Math.max(data.length + 2, Math.min(10, room), min);
    for (var i = 0; i < nrow; i++) {
      if (y + rh > 280) { doc.addPage(); y = corpRun(doc, cfg, run) + 2; head(); }
      var xx = M, v = [String(i + 1)].concat(data[i] || []);
      doc.setDrawColor(190, 190, 196); doc.setLineWidth(0.2);
      cols.forEach(function (c, k) {
        doc.rect(xx, y, c[1], rh);
        if (v[k]) { doc.setFont("helvetica", k ? "bold" : "normal"); ink(); if (k === 1) fit(doc, cT(v[k]), xx + 1.5, y + 4.9, c[1] - 3, 8); else fit(doc, cT(v[k]), xx + c[1] / 2, y + 4.9, c[1] - 2, 8, { align: "center" }); }
        xx += c[1];
      });
      y += rh;
    }
    var s = p.kinds.length ? 5 : 4;
    if (y + 142 > 280) { doc.addPage(); y = corpRun(doc, cfg, run); }
    y = corpSec(doc, s + ". Storage", y + 6, "Please tick") + 2;
    fill(M, y, half, "When will the goods come (date):", p.start); fill(M + half + 6, y, half, "Total CBM, if you know it:", ""); y += 8;
    ask(y, "How long?", ["Under 1 month", "1-3 months", "3-6 months", "6-12 months", "Longer"]); y += 7.5;
    ask(y, "Goods in and out", ["Every day", "Every week", "Every month", "Once in, once out"]); y += 7.5;
    ask(y, "Can it be stacked?", ["Yes", "No"]); y += 7.5;
    ask(y, "Is any of it", ["Fragile", "Very heavy", "Dangerous / chemical", "None of these"]); y += 7.5;
    ask(y, "Transport", ["We bring the goods", "Please collect from us"]); y += 7.5;
    ask(y, "Offloading by EZ Storage", ["Yes", "No"]); y += 7.5;
    if (p.food) { ask(y, "Expiry dates", ["Yes, on the packing list", "No expiry date"]); y += 7.5; }
    y = corpSec(doc, (s + 1) + ". Please send with this form", y + 2, "Tick what you attach") + 2;
    x = tick(M, y, "Packing list (Excel, PDF or photo)"); x = tick(x, y, "Photos of the goods"); tick(x, y, "Safety sheet (dangerous goods)"); y += 7;
    y = corpSec(doc, (s + 2) + ". Anything else we should know?", y + 2) + 1;
    doc.setDrawColor(200, 200, 206); doc.setLineWidth(0.2); [5, 12, 19].forEach(function (h) { doc.line(M, y + h, M + W, y + h); }); y += 27;
    fill(M, y, 58, "Name:", ""); fill(M + 62, y, 70, "Signature / stamp:", ""); fill(M + 136, y, W - 136, "Date:", ""); y += 8;
    doc.setFillColor(CORP_ZEB[0], CORP_ZEB[1], CORP_ZEB[2]); doc.rect(M, y, W, 11, "F"); doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); ink();
    doc.text("Please send the form back: a clear photo or scan by WhatsApp, or by email" + (co.email ? " to " + co.email : "") + ".", M + 3, y + 4.6);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); grey(); doc.text("This form is for a price only. It is not a booking.", M + 3, y + 8.8);
    var np = doc.getNumberOfPages();
    for (i = 1; i <= np; i++) { doc.setPage(i); doc.setDrawColor(RED[0], RED[1], RED[2]); doc.setLineWidth(0.4); doc.line(M, 284, M + W, 284); doc.setFont("helvetica", "normal"); doc.setFontSize(7); grey();
      doc.text(cT(co.name) + (co.phone ? "  |  " + co.phone : ""), M, 288); doc.text("Page " + i + " of " + np, M + W, 288, { align: "right" }); }
    return doc;
  }

  /** 7.13 stock on hand: d = { custs: [{cust, name, list: [bucket]}], byLoc, list }; o = { by, filter, today, pkgName, whName, vol, codes, custInfo(id) }
   *  8.9.133 (owner: "professional, corporate level, customer details"): letterhead, title band, customer details card, KPI tiles, styled tables, sign-off. */
  function buildPacking(p, cfg) {
    var doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4", compress: true }), o = p.order, l = o.job || o.items || [], q = 0, lo = 0, cb = 0, run = "Packing list " + o.no + " - " + (p.co.name || "");
    doc.__noStamp = true; doc.setProperties({ title: run, author: cfg.companyName || "" });
    var onPage = function (dc) { return corpRun(dc, cfg, run); };
    l.forEach(function (i) { q += Number(i.qty) || 0; lo += Number(i.loose) || 0; cb += Number(i.cbm) || 0; });
    var y = corpHead(doc, cfg, "PACKING LIST", { ref: o.no, cells: [["Order", o.no], ["Deliver to", p.whName], ["Date and time", d(o.planDate || o.date) + " " + (o.planDate ? o.planTime : o.time)], ["Your reference", o.ref || "-"]] });
    y = corpCust(doc, y, p.co, [["Transport", o.how === "deliver" ? "Collected by EZ Storage" : "Delivered by customer"], ["Driver / contact", o.person || "-"], ["Phone", o.phone || "-"], ["Vehicle no.", o.vehicle || "-"], ["Prepared by", o.byName || "-"]], "DELIVERY DETAILS");
    y = corpKpi(doc, y, [["Total quantity", invQ(q) + (lo ? " + " + lo + " pcs" : ""), "packages"], ["Line items", String(l.length), "in this shipment"]].concat(p.vol && cb > 0 ? [["Estimated volume", num(cb, 3), "CBM"]] : []));
    y = corpSec(doc, "Goods", y + 2, l.length + " lines");
    var v = p.vol && cb > 0, sku = l.some(function (i) { return i.sku || i.code; });
    var cols = layCols([["No.", 9, "right"]].concat(sku ? [["Item code", 30]] : []).concat([["Item description", 60, "left"], ["Package", 34, "left"], ["Qty", 22, "right"]]).concat(v ? [["CBM (est.)", 22, "right"]] : []).concat([["Received", 24, "right"]]), sku ? 2 : 1, 40);
    var pad = sku ? [""] : [];
    y = table(doc, y, cols, l.map(function (i, n) { return [String(n + 1)].concat(sku ? [i.sku || i.code || "-"] : []).concat([i.desc || "", (PKG[i.pkg] || i.pkg || "") + (i.per > 1 ? " of " + i.per : ""), invQ(i.qty)]).concat(v ? [i.cbm > 0 ? num(i.cbm, 3) : "-"] : []).concat([""]); })
      .concat([[""].concat(pad).concat(["TOTAL", "", invQ(q)]).concat(v ? [num(cb, 3)] : []).concat([""])]), { corp: true, onPage: onPage, boldLast: true, wrap: sku }) + 4;
    if (y > 235) { doc.addPage(); y = onPage(doc); }
    y = corpSec(doc, "Notes", y + 4);
    doc.setFontSize(8); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    var nl = doc.splitTextToSize(cT((o.note ? o.note + "\n" : "") + "Please send this list with the driver. Quantities, sizes and volume are confirmed by EZ Storage after the goods are received and checked."), W); doc.text(nl, M, y + 2); y += nl.length * 3.6 + 6;
    var bw = (W - 4) / 2;
    ["Handed over by (customer / driver)", "Received by (warehouse)"].forEach(function (t, i) {
      var x = M + i * (bw + 4); doc.setDrawColor(215, 215, 220); doc.setLineWidth(0.3); doc.rect(x, y, bw, 24);
      doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(RED[0], RED[1], RED[2]); doc.text(t.toUpperCase(), x + 3, y + 5);
      doc.setFont("helvetica", "normal"); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]); doc.text("Name / signature / date", x + 3, y + 21);
    });
    corpFoot(doc, cfg, run);
    return doc;
  }
  /** 8.9.214 fuel card recharge request (owner: "our fuel card is getting low, I need to submit the PDF report and request a new payment").
   *  q = {ref no., to, note, by, today, cards [{no, name, put, used, bal, low, last, lastKd, since, ask, bills [{date, driver, plate, station, odo, litres, amount}]}]} */
  function buildFuelReq(q, cfg) {
    var doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4", compress: true }), run = "Fuel card recharge request " + d(q.today), k3 = function (n) { return num(n, 3); };
    var sum = function (f) { return q.cards.reduce(function (s, c) { return s + (Number(f(c)) || 0); }, 0); }, onPage = function (dc) { return corpRun(dc, cfg, run); };
    doc.setProperties({ title: run, author: cfg.companyName || "" });
    var ask = sum(function (c) { return c.ask; }), nb = sum(function (c) { return c.bills.length; });
    var y = corpHead(doc, cfg, "FUEL CARD RECHARGE REQUEST", { ref: corpRef("FCR", q), cells: [["Date", d(q.today)], ["Submitted to", q.to || "-"], ["Requested by", q.by || "-"], ["Cards", String(q.cards.length)]] });
    y = corpKpi(doc, y, [["Amount requested", k3(ask) + " KD", q.cards.length + (q.cards.length === 1 ? " card" : " cards")], ["Balance now", k3(sum(function (c) { return c.bal; })) + " KD", "left on these cards"],
      ["Fuel used", k3(sum(function (c) { return c.since; })) + " KD", nb + " bills since the last recharge"], ["Balance after", k3(ask + sum(function (c) { return c.bal; })) + " KD", "when recharged"]]);
    y = corpSec(doc, "Cards to recharge", y + 2, "All amounts in KD");
    y = table(doc, y, layCols([["No.", 9, "right"], ["Card number", 40, "left"], ["Vehicle / driver", 40, "left"], ["Put on card", 21, "right"], ["Used", 21, "right"], ["Balance", 21, "right"], ["Request", 23, "right"]], 2, 40),
      q.cards.map(function (c, i) { return [String(i + 1), c.no, cT(c.name), k3(c.put), k3(c.used), k3(c.bal) + (c.low ? " LOW" : ""), k3(c.ask)]; })
        .concat([["", "TOTAL", "", k3(sum(function (c) { return c.put; })), k3(sum(function (c) { return c.used; })), k3(sum(function (c) { return c.bal; })), k3(ask)]]), { corp: true, onPage: onPage, boldLast: true });
    doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.text("Amount requested: " + kdWords(ask), M, y + 6); doc.setFont("helvetica", "normal"); y += 8;
    if (q.note) { doc.setFontSize(9); var nl = doc.splitTextToSize("Note: " + cT(q.note), W); doc.text(nl, M, y + 3); y += nl.length * 4 + 2; }
    if (y > 245) { doc.addPage(); y = onPage(doc); }
    y = corpSec(doc, "Fuel used since the last recharge", y + 7, nb + " bills");
    q.cards.forEach(function (c) {
      if (y > 252) { doc.addPage(); y = onPage(doc); }
      doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); fit(doc, cT(c.name) + "   |   Card " + c.no, M, y + 2.5, 110, 8.5);
      doc.setFont("helvetica", "normal"); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      fit(doc, c.last ? (c.open ? "Opening balance " : "Last recharge ") + d(c.last) + " | " + k3(c.lastKd) + " KD" : "No recharge recorded", M + W, y + 2.5, 68, 8, { align: "right" }); doc.setTextColor(INK[0], INK[1], INK[2]); y += 4.5;
      if (!c.bills.length) { doc.setFontSize(8.5); doc.text("No fuel bills since the last recharge.", M + 2, y + 4); y += 10; return; }
      y = table(doc, y, layCols([["Date", 24, "left"], ["Driver", 38, "left"], ["Vehicle", 28, "left"], ["Station", 30, "left"], ["Odometer", 22, "right"], ["Litres", 18, "right"], ["KD", 20, "right"]], 3, 28),
        c.bills.map(function (b) { return [d(b.date), cT(b.driver || "-"), b.plate || "-", cT(b.station || "-"), b.odo ? num(b.odo, 0) : "-", b.litres ? num(b.litres, 2) : "-", k3(b.amount)]; })
          .concat([["TOTAL", "", "", "", "", num(c.bills.reduce(function (s, b) { return s + (Number(b.litres) || 0); }, 0), 2), k3(c.since)]]), { corp: true, onPage: onPage, boldLast: true }) + 7;
    });
    corpSign(doc, y, q, "Balance = money put on the card less the fuel bills paid with it. Every bill is recorded in the app by the driver with a photo and the odometer.", cfg, run);
    corpFoot(doc, cfg, run);
    return doc;
  }
  function buildStock(dd, cfg, o) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var S = stkSet(o), ttl = dd.byLoc ? "STOCK BY LOCATION" : "STOCK STATEMENT";
    var one = dd.custs.length === 1 ? dd.custs[0] : null, cinfo = function (c) { return (o.custInfo && c && c.cust ? o.custInfo(c.cust) : null) || { name: c ? c.name : "" }; };
    doc.setProperties({ title: (one ? one.name + " - " : "") + "Stock " + (o.today || ""), author: cfg.companyName || "" });
    var run = (one ? one.name + " - " : "") + (dd.byLoc ? "Stock by location" : "Stock statement") + " as of " + d(o.today || "");
    var onPage = function (dc) { return corpRun(dc, cfg, run); };
    var all = dd.list || [], tq = 0, tc = 0, ts = sqmSum(all), whSet = {};
    all.forEach(function (b) { tq += b.qty; tc += b.cbm; whSet[b.wh] = 1; });
    var oneWh = Object.keys(whSet).length <= 1;
    // 8.9.201 o.online = made by the customer in their own login: total qty as "24 + 9 pcs", locations only when allowed, no signature boxes
    var T = o.sumQ || function (l) { var n = 0; l.forEach(function (b) { n += b.qty; }); return invQ(n); }, showLoc = !o.noLoc;
    if (o.online) doc.__noStamp = true;
    var y = corpHead(doc, cfg, ttl, { ref: corpRef("STK", o), cells: [["Statement date", d(o.today || "")], ["Customer", one ? one.name : dd.custs.length + " customers"], ["Warehouse", oneWh && all[0] ? o.whName(all[0].wh) : Object.keys(whSet).length + " warehouses"], ["Prepared by", o.by || "-"]] });
    if (one) y = corpCust(doc, y, cinfo(one), custSide(one.list, o, S));
    var vh = function () { return (S.cbm ? [["CBM", 22, "right"]] : []).concat(S.sqm ? [["SQM", 22, "right"]] : []); };
    var vv = function (cbm, sqm) { return (S.cbm ? [num(cbm, 3)] : []).concat(S.sqm ? [typeof sqm === "string" ? sqm : num(sqm, 2)] : []); };
    var locN = {}; all.forEach(function (b) { if (b.loc) locN[b.wh + "|" + b.loc] = 1; });
    y = corpKpi(doc, y, [one ? ["Total quantity", T(all), "pieces / packages"] : ["Customers", String(dd.custs.length)], ["Line items", String(all.length), o.online ? "in stock now" : "item x location"], o.online ? ["Warehouses", String(Object.keys(whSet).length), "holding your goods"] : ["Locations", String(Object.keys(locN).length), "shelves in use"]]
      .concat(S.cbm ? [["Volume", num(tc, 3), "CBM"]] : []).concat(S.sqm ? [["Floor area", num(ts, 2), "SQM"]] : []).concat(one ? [] : [["Total quantity", invQ(tq)]]));
    var room = function (h) { if (y > 280 - h) { doc.addPage(); y = onPage(doc); } };
    var tOpt = function (x) { var r = { corp: true, onPage: onPage }; for (var k in x) r[k] = x[k]; return r; };
    if (dd.sums && !dd.byLoc) {
      var sq = function (pred) { return sqmSum(all.filter(pred)); };
      if (dd.sums.custs.length > 1) {
        room(30); y = corpSec(doc, "Summary by customer", y + 2);
        y = table(doc, y, layCols([["Customer", 60, "left"], ["Items", 18, "right"], ["Qty", 24, "right"]].concat(vh()).concat([["Warehouses", 40, "left"]]), 0, 40),
          dd.sums.custs.map(function (x) { return [x.name || "", String(x.items), invQ(x.qty)].concat(vv(x.cbm, sq(function (b) { return (b.custName || "") === (x.name || ""); }))).concat([Object.keys(x.whs).map(o.whName).join(", ")]); })
            .concat([["Total", String(all.length), invQ(tq)].concat(vv(tc, ts)).concat([""])]), tOpt({ boldLast: true })) + 7;
      }
      if (dd.sums.whs.length > 1 || !one) {
        room(30); y = corpSec(doc, "Summary by warehouse", y + 2);
        y = table(doc, y, layCols([["Warehouse", 60, "left"]].concat(o.online ? [] : [["Customers", 26, "right"]]).concat([["Items", 24, "right"], ["Qty", 30, "right"]]).concat(vh()), 0, 40),
          dd.sums.whs.map(function (x) { return [x.name || ""].concat(o.online ? [] : [String(Object.keys(x.custs).length)]).concat([String(x.items), o.online ? T(all.filter(function (b) { return o.whName(b.wh) === x.name; })) : invQ(x.qty)]).concat(vv(x.cbm, sq(function (b) { return o.whName(b.wh) === x.name; }))); })
            .concat(dd.sums.whs.length > 1 ? [["Total"].concat(o.online ? [] : [String(dd.custs.length)]).concat([String(all.length), o.online ? T(all) : invQ(tq)]).concat(vv(tc, ts))] : []), tOpt({ boldLast: dd.sums.whs.length > 1 })) + 7;
      }
    }
    // 8.9.121 (owner): Item code comes before the item / description, Pallet ID after it
    var skuH = function () { return S.sku ? [["Item code", 24]] : []; }, skuV = function (b) { return S.sku ? [b.sku || "-"] : []; };
    var codeH = function () { return S.pid ? [["Pallet ID", 30]] : []; };
    var codeV = function (b) { return S.pid ? [pidTxt(b)] : []; };
    var vol = function (b) { return (S.cbm ? [num(b.cbm, 3)] : []).concat(S.sqm ? [sqmTxt(b)] : []); };
    if (dd.byLoc) {
      room(30); y = corpSec(doc, "Stock by location", y + 2, all.length + " lines");
      var lc = layCols([["No.", 9, "right"], ["Location", 24], ["Warehouse", 24], ["Customer", 28, "left"]].concat(skuH()).concat([["Item", 40, "left"]]).concat(codeH()).concat([["Qty", 18, "right"]]).concat(vh()), S.sku ? 5 : 4, 34);
      y = table(doc, y, lc,
        all.map(function (b, i) { return [String(i + 1), b.loc || "-", o.whName(b.wh), b.custName || ""].concat(skuV(b)).concat([(b.desc || "") + " (" + (o.pkgName(b.pkg) || "") + ")"]).concat(codeV(b)).concat([o.fq(b.qty, b.per)]).concat(vol(b)); })
          .concat([["", "", "", ""].concat(skuV({}).map(function () { return ""; })).concat(["TOTAL"]).concat(codeV({}).map(function () { return ""; })).concat([invQ(tq)]).concat(vv(tc, ts))]), tOpt({ boldLast: true, wrap: S.pid })) + 2;
    } else {
      dd.custs.forEach(function (c, ci) {
        var q = 0, cb = 0;
        c.list.forEach(function (b) { q += b.qty; cb += b.cbm; });
        if (one) { room(30); y = corpSec(doc, "Goods in store", y + 2, c.list.length + " lines | " + T(c.list) + " qty" + (S.cbm ? " | " + num(cb, 3) + " CBM" : "")); }
        else {
          room(44);
          y = corpSec(doc, (ci + 1) + ". " + (c.name || ""), y + 3, c.list.length + " lines | " + invQ(q) + " qty" + (S.cbm ? " | " + num(cb, 3) + " CBM" : ""));
          var ci2 = cinfo(c), cl = [ci2.contact ? "Contact: " + ci2.contact : "", ci2.phone ? "Tel: " + ci2.phone : "", ci2.email || ""].filter(Boolean).join("   |   ");
          if (cl) { doc.setFontSize(7.5); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]); fit(doc, cT(cl), M + 4, y + 0.5, W - 4, 7.5); doc.setTextColor(INK[0], INK[1], INK[2]); y += 4; }
        }
        var cols = layCols([["No.", 9, "right"]].concat(skuH()).concat([["Item description", 60, "left"]]).concat(codeH()).concat([["Package", 26, "left"]]).concat(showLoc ? [["Location", 24]] : []).concat(oneWh ? [] : [["Warehouse", 24]]).concat([["Qty", o.online ? 24 : 18, "right"]]).concat(vh()), S.sku ? 2 : 1, 40);
        y = table(doc, y, cols,
          c.list.map(function (b, i) { return [String(i + 1)].concat(skuV(b)).concat([(b.desc || "") + (b.exp ? "  (exp " + d(b.exp) + ")" : "")]).concat(codeV(b)).concat([o.pkgName(b.pkg) + (b.per > 1 ? " of " + b.per : "")]).concat(showLoc ? [b.loc || "-"] : []).concat(oneWh ? [] : [o.whName(b.wh)]).concat([o.fq(b.qty, b.per)]).concat(vol(b)); })
            .concat([[""].concat(skuV({}).map(function () { return ""; })).concat(["TOTAL" + (one ? "" : " " + (c.name || ""))]).concat(codeV({}).map(function () { return ""; })).concat(showLoc ? ["", ""] : [""]).concat(oneWh ? [] : [""]).concat([T(c.list)]).concat(vv(cb, sqmSum(c.list)))]), tOpt({ boldLast: true, wrap: S.pid || o.online })) + 7;
      });
    }
    corpSign(doc, y, o, "We certify that the goods listed above are held in our custody as recorded in our warehouse management system (all Goods IN, Goods OUT and moves) as of " + d(o.today || "") + ". Quantities are subject to physical verification; please report any difference within 7 days of this statement." + (S.sqm ? " SQM = length x width of each package x qty (lines without sizes show -)." : ""), cfg, run);
    corpFoot(doc, cfg, run);
    return doc;
  }

  /** 8.9.11 warehouse report – each warehouse or all (overall): remaining stock per warehouse, customer, shelf, with age, expiry and moves.
   *  dd = EZInv.whRepData(list); o = {title, filter, today, by, pkgName, whName, fq, lastMove, ageDays, mvText, vol, codes} */
  function buildWhStock(dd, cfg, o) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var S = stkSet(o);
    doc.setProperties({ title: (o.title || "Warehouse report") + " " + (o.today || ""), author: cfg.companyName || "" });
    var cu = o.customer || null, run = (cu ? cu.name + " - stock statement" : cT(o.title || "Warehouse report")) + " as of " + d(o.today || "");
    var onPage = function (dc) { return corpRun(dc, cfg, run); };
    var tOpt = function (x) { var r = { corp: true, onPage: onPage }; for (var k in (x || {})) r[k] = x[k]; return r; };
    var y = corpHead(doc, cfg, cu ? "CUSTOMER STOCK STATEMENT" : (o.title || "WAREHOUSE REPORT").replace(/[–—]/g, "-"), { ref: corpRef(cu ? "CST" : "WHR", o),
      cells: [["Statement date", d(o.today || "")], ["Customer", cu ? cu.name : Object.keys(dd.tot.custs).length + " customers"], ["Warehouse", dd.whs.length === 1 ? dd.whs[0].name : dd.whs.length + " warehouses"], ["Prepared by", o.by || "-"]] });
    var room = function (h) { if (y > 280 - h) { doc.addPage(); y = onPage(doc); } };
    var wList = function (w) { var l = []; w.custs.forEach(function (c) { l = l.concat(c.list); }); return l; };
    var vh = function (wd) { return (S.cbm ? [["CBM", wd || 24, "right"]] : []).concat(S.sqm ? [["SQM", wd || 24, "right"]] : []); };
    var vv = function (cbm, list) { return (S.cbm ? [num(cbm, 3)] : []).concat(S.sqm ? [num(sqmSum(list), 2)] : []); };
    var allL = []; dd.whs.forEach(function (w) { allL = allL.concat(wList(w)); });
    if (cu) y = corpCust(doc, y, cu, custSide(allL, o, S));
    var shN = 0; dd.whs.forEach(function (w) { shN += w.shelves || 0; });
    y = corpKpi(doc, y, [cu ? ["Total quantity", invQ(dd.tot.qty), "pieces / packages"] : ["Customers", String(Object.keys(dd.tot.custs).length)], ["Line items", String(dd.tot.items), "item x location"], ["Shelves in use", String(shN)]]
      .concat(S.cbm ? [["Volume", num(dd.tot.cbm, 3), "CBM"]] : []).concat(S.sqm ? [["Floor area", num(sqmSum(allL), 2), "SQM"]] : []).concat(cu ? [] : [["Total quantity", invQ(dd.tot.qty)]]));
    y = corpSec(doc, "A. Summary by warehouse", y + 2);
    y = table(doc, y, layCols([["Warehouse", 44, "left"], ["Customers", 22, "right"], ["Shelves", 20, "right"], ["Items", 18, "right"], ["Qty", 24, "right"]].concat(vh()).concat([["Oldest (days)", 24, "right"]]), 0, 36),
      dd.whs.map(function (w) { return [w.name, String(w.custs.length), String(w.shelves), String(w.items), invQ(w.qty)].concat(vv(w.cbm, wList(w))).concat([String(o.ageDays(w.oldest))]); })
        .concat(dd.whs.length > 1 ? [["Total", String(Object.keys(dd.tot.custs).length), "", String(dd.tot.items), invQ(dd.tot.qty)].concat(vv(dd.tot.cbm, allL)).concat([""])] : []), tOpt({ boldLast: dd.whs.length > 1 })) + 7;
    var letter = "B";
    if (dd.whs.length > 1 && S.cbm) {
      room(30);
      y = corpSec(doc, "B. Customers in each warehouse (CBM)", y + 2);
      var cw = Math.floor((182 - 52) / (dd.whs.length + 1) * 10) / 10;
      y = table(doc, y, [["Customer", 182 - cw * (dd.whs.length + 1), "left"]].concat(dd.whs.map(function (w) { return [w.name, cw, "right"]; })).concat([["Total", cw, "right"]]),
        dd.matrix.map(function (r) { return [r.name].concat(dd.whs.map(function (w) { return r.by[w.id] ? num(r.by[w.id], 3) : "-"; })).concat([num(r.cbm, 3)]); })
          .concat([["Total"].concat(dd.whs.map(function (w) { return num(w.cbm, 3); })).concat([num(dd.tot.cbm, 3)])]), tOpt({ boldLast: true })) + 7;
      letter = "C";
    }
    var volTxt = function (cbm, list) { return (S.cbm ? "  ·  " + num(cbm, 3) + " CBM" : "") + (S.sqm ? "  ·  " + num(sqmSum(list), 2) + " SQM" : ""); };
    dd.whs.forEach(function (w, wi) {
      if (cu && dd.whs.length === 1) room(50); else { doc.addPage(); y = onPage(doc); }
      y = corpSec(doc, String.fromCharCode(letter.charCodeAt(0) + wi) + ". " + w.name, y + 3, invQ(w.qty) + " qty" + volTxt(w.cbm, wList(w)).replace(/  ·  /g, " | ") + " | " + (cu ? "" : w.custs.length + " customers | ") + w.shelves + " shelves") + 1;
      w.custs.forEach(function (c) {
        room(24);
        if (!cu) {
          doc.setFont("helvetica", "bold"); doc.setFontSize(9.5);
          doc.text(cT(c.name || ""), M, y + 4);
          doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
          doc.text(cT(c.shelves + " shelves | " + invQ(c.qty) + " qty" + volTxt(c.cbm, c.list).replace(/  ·  /g, " | ") + " | since " + d(c.first)), M + W, y + 4, { align: "right" });
          doc.setTextColor(INK[0], INK[1], INK[2]);
        } else y -= 5;
        var cols = layCols([["Shelf", 22]].concat(S.sku ? [["Item code", 22]] : []).concat([["Item", 50, "left"]]).concat(S.pid ? [["Pallet ID", 28]] : []).concat([["Qty", 16, "right"]]).concat(vh(18))
          .concat([["Received", 19], ["Days", 11, "right"]]).concat(S.sku || S.pid ? [] : [["Last move", 30, "left"]]), S.sku ? 2 : 1, 36);
        y = table(doc, y + 6, cols,
          c.list.map(function (b) {
            var lm = o.lastMove(b), pids = (b.pids || []).length;
            return [b.loc || "-"].concat(S.sku ? [b.sku || "-"] : []).concat([(b.desc || "") + " (" + (o.pkgName(b.pkg) || "") + ")" + (b.exp ? " exp " + d(b.exp) : "") + (!S.pid && pids ? " · " + pids + (pids === 1 ? " pallet" : " pallets") : "")])
              .concat(S.pid ? [pidTxt(b)] : []).concat([o.fq(b.qty, b.per)])
              .concat(S.cbm ? [num(b.cbm, 3)] : []).concat(S.sqm ? [sqmTxt(b)] : []).concat([d(b.first), String(o.ageDays(b.first))])
              .concat(S.sku || S.pid ? [] : [lm ? d(lm.date) + " from " + (lm.from || "") : "-"]);
          }).concat([[""].concat(S.sku ? [""] : []).concat(["Total " + (c.name || "")]).concat(S.pid ? [""] : []).concat([invQ(c.qty)]).concat(vv(c.cbm, c.list)).concat(["", ""]).concat(S.sku || S.pid ? [] : [""])]), tOpt({ boldLast: true, wrap: S.pid })) + 6;
      });
      if (w.moves.length) {
        room(24);
        doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.text("Moves in the last 30 days", M, y + 4); doc.setFont("helvetica", "normal");
        y = table(doc, y + 6, [["Date", 20], ["No", 26], ["Moved", 136, "left"]], w.moves.map(function (t) { return [d(t.date), t.no || "", cT(o.mvText(t))]; }), tOpt()) + 6;
      }
    });
    corpSign(doc, y, o, (cu ? "We certify that the goods listed above are held in our custody for the customer named above" : "This report shows the goods held in our custody") + ", as recorded in our warehouse management system (every Goods IN / OUT note and every move) as of " + d(o.today || "") + ". Quantities are subject to physical verification; please report any difference within 7 days." + (S.sqm ? " SQM = length x width x qty." : ""), cfg, run);
    corpFoot(doc, cfg, run);
    return doc;
  }

  /** 7.13 stock report for a period: d = { range: {from, to, label, kind}, custs: [{name, rows: [{b, p}], t}], tot, days } */
  function buildStockReport(dd, cfg, o) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var r = dd.range, t = dd.tot || {};
    doc.setProperties({ title: "Stock report " + r.label, author: cfg.companyName || "" });
    var y = invHead(doc, (r.kind || "").toUpperCase() + " STOCK REPORT", r.label, "Period " + d(r.from) + " to " + d(r.to) + (o.filter ? "  ·  " + o.filter : ""));
    section(doc, "A. SUMMARY BY CUSTOMER", y);
    var five = function (name, x) { return [name, invQ(x.oq), num(x.oc, 3), invQ(x.iq), num(x.ic, 3), invQ(x.xq), num(x.xc, 3), invQ(x.cq), num(x.cc, 3)]; };
    y = table(doc, y + 2, [["Customer", 38, "left"], ["Open pcs", 17, "right"], ["Open CBM", 19, "right"], ["IN pcs", 17, "right"], ["IN CBM", 19, "right"], ["OUT pcs", 17, "right"],
      ["OUT CBM", 19, "right"], ["Close pcs", 17, "right"], ["Close CBM", 19, "right"]], dd.custs.map(function (c) { return five(c.name || "", c.t); }).concat([five("Total", t)]), { boldLast: true }) + 6;
    if (y > 250) { doc.addPage(); y = 16; }
    section(doc, "B. BY ITEM AND LOCATION", y);
    y += 2;
    dd.custs.forEach(function (c) {
      if (y > 255) { doc.addPage(); y = 16; }
      doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.text(c.name || "", M, y + 4); doc.setFont("helvetica", "normal");
      y = table(doc, y + 6, [["Item", 58, "left"], ["Location", 22], ["Opening", 19, "right"], ["IN", 19, "right"], ["OUT", 19, "right"], ["Closing", 20, "right"], ["Closing CBM", 25, "right"]],
        c.rows.map(function (x) { var p = x.p, f = function (v) { return o.fq(v, x.b.per); }; return [(x.b.desc || "") + " (" + (o.pkgName(x.b.pkg) || "") + ")", x.b.loc || "—", f(p.oq), p.iq ? f(p.iq) : "", p.xq ? f(p.xq) : "", f(p.cq), num(p.cc, 3)]; })) + 4;
    });
    if ((dd.days || []).length > 1) {
      y += 2;
      if (y > 250) { doc.addPage(); y = 16; }
      section(doc, "C. DAY BY DAY", y);
      y = table(doc, y + 2, [["Date", 26], ["IN pcs", 24, "right"], ["IN CBM", 26, "right"], ["OUT pcs", 24, "right"], ["OUT CBM", 26, "right"], ["Balance pcs", 26, "right"], ["Balance CBM", 30, "right"]],
        dd.days.map(function (x) { return [d(x.date), x.iq ? invQ(x.iq) : "", x.iq ? num(x.ic, 3) : "", x.xq ? invQ(x.xq) : "", x.xq ? num(x.xc, 3) : "", invQ(x.bq), num(x.bc, 3)]; })) + 2;
    }
    invEnd(doc, y, o, "Opening = all notes before the period; closing = opening + IN − OUT. From the Goods IN / OUT notes in the app.");
    footer(doc, { claimNo: "Stock report · " + r.label + "  ·  " + (cfg.companyName || "") });
    return doc;
  }

  /** 7.16.24 Generator running hours report. d: {period, gens, by, multi, kpis: [[label, value]], days: [[...]], fills: [[...]]} */
  function buildGenReport(d, cfg) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text("GENERATOR RUNNING HOURS", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(10.5);
    doc.text(String(d.period || ""), M + W, 23, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(fitText(doc, "Generator: " + (d.gens || ""), W * 0.7), M + W, 29, { align: "right" });
    var y = 40;
    section(doc, "A. SUMMARY", y);
    y += 2;
    var k = d.kpis || [];
    for (var i = 0; i < k.length; i += 2) {
      pairRow(doc, y, 8, [[k[i][0], k[i][1], 34, 57]].concat(k[i + 1] ? [[k[i + 1][0], k[i + 1][1], 34, 57]] : []));
      y += 8;
    }
    doc.setFontSize(8);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text("Litres per hour = diesel pumped / hours the generator ran since the pump before (fill to fill).", M, y + 5);
    doc.setTextColor(INK[0], INK[1], INK[2]);
    y += 14;
    section(doc, "B. DAY BY DAY", y);
    y += 3;
    var cols = d.multi ? [["Date", 26, "left"], ["Generator", 40, "left"], ["Running h", 22], ["% of 24 h", 18], ["Diesel", 24, "right"], ["Hour meter", 22, "right"], ["Logged by", 30, "left"]]
      : [["Date", 30, "left"], ["Running hours", 30], ["% of 24 h", 24], ["Diesel pumped", 30, "right"], ["Hour meter", 30, "right"], ["Logged by", 38, "left"]];
    y = table(doc, y, cols, d.days || []);
    y += 10;
    if (y > 250) { doc.addPage(); y = 20; }
    section(doc, "C. BETWEEN DIESEL PUMPS", y);
    y += 3;
    if ((d.fills || []).length) {
      var fc = d.multi ? [["Pumped on", 24, "left"], ["Generator", 36, "left"], ["Since", 24, "left"], ["Days", 14], ["Hours ran", 28, "right"], ["Diesel", 26, "right"], ["L / hour", 30, "right"]]
        : [["Pumped on", 30, "left"], ["Since the pump on", 34, "left"], ["Days", 18], ["Hours ran", 34, "right"], ["Diesel", 32, "right"], ["L / hour", 34, "right"]];
      y = table(doc, y, fc, d.fills);
    } else {
      doc.setFontSize(9);
      doc.text("No two diesel pumps in this period yet.", M, y + 6);
      y += 10;
    }
    y += 16;
    if (y > 265) { doc.addPage(); y = 30; }
    doc.setFontSize(9.5);
    [["Prepared by", d.by || ""], ["Checked by", ""], ["Approved by", ""]].forEach(function (f, i2) {
      var xx = M + i2 * 62;
      doc.text(f[0] + ":", xx, y);
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      doc.line(xx, y + 12, xx + 54, y + 12);
      if (f[1]) doc.text(f[1], xx, y + 17);
      if (i2 === 0) coStamp(doc, xx + 42, y + 6, 22);
    });
    footer(doc, { claimNo: "Generator running hours · " + (d.period || "") });
    return doc;
  }
  /** 8.6.21 generator diesel month summary: d = {period, gens, kpis [[label, value]], sections [{title, cols, rows, boldLast, empty, note}], by} */
  function buildGenMonthly(d) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    if (window.EZ_LOGO) {
      try { doc.addImage(window.EZ_LOGO, "PNG", M, 9, 40, 40 * (window.EZ_LOGO_RATIO || 134 / 308)); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(RED[0], RED[1], RED[2]);
    doc.text(d.title || "GENERATOR DIESEL – MONTH SUMMARY", M + W, 16, { align: "right" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFontSize(10.5);
    doc.text(String(d.period || ""), M + W, 23, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(fitText(doc, d.sub != null ? d.sub : "Generators: " + (d.gens || ""), W * 0.7), M + W, 29, { align: "right" });
    var y = 40, letters = "ABCDEFGH";
    section(doc, "A. SUMMARY", y);
    y += 2;
    var k = d.kpis || [];
    for (var i = 0; i < k.length; i += 2) {
      pairRow(doc, y, 8, [[k[i][0], k[i][1], 34, 57]].concat(k[i + 1] ? [[k[i + 1][0], k[i + 1][1], 34, 57]] : []));
      y += 8;
    }
    y += 6;
    (d.sections || []).forEach(function (sc, si) {
      if (y > 250) { doc.addPage(); y = 20; }
      section(doc, letters.charAt(si + 1) + ". " + sc.title, y);
      y += 3;
      if (sc.rows && sc.rows.length) y = table(doc, y, sc.cols, sc.rows, { boldLast: sc.boldLast, wrap: sc.wrap });
      else { doc.setFontSize(9); doc.text(sc.empty || "Nothing this month.", M, y + 6); y += 8; }
      if (sc.note) {
        doc.setFontSize(8); doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
        doc.text(doc.splitTextToSize(sc.note, W), M, y + 5);
        doc.setTextColor(INK[0], INK[1], INK[2]); y += 6;
      }
      y += 8;
    });
    y += 8;
    if (y > 265 && !d.noSign) { doc.addPage(); y = 30; }
    doc.setFontSize(9.5);
    (d.noSign ? [] : [["Prepared by", d.by || ""], ["Checked by", ""], ["Approved by", ""]]).forEach(function (f, i2) {
      var xx = M + i2 * 62;
      doc.text(f[0] + ":", xx, y);
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      doc.line(xx, y + 12, xx + 54, y + 12);
      if (f[1]) doc.text(f[1], xx, y + 17);
      if (i2 === 0) coStamp(doc, xx + 42, y + 6, 22);
    });
    // 8.9.138: optional photo pages (2 per page) – outside labour / contractor job proof, quotations, payment receipts
    (d.photos || []).forEach(function (p, i) {
      var slot = i % 2;
      if (slot === 0) { doc.addPage(); section(doc, d.photoTitle || "PHOTOS", 16); }
      var top = slot === 0 ? 22 : 152;
      doc.setFontSize(8.5);
      fit(doc, p.cap || "Photo " + (i + 1), M, top + 3, W, 8.5);
      try {
        var props = doc.getImageProperties(p.data);
        var sc = Math.min(W / props.width, 122 / props.height), iw = props.width * sc, ih = props.height * sc;
        doc.addImage(p.data, /^data:image\/png/.test(p.data) ? "PNG" : "JPEG", M + (W - iw) / 2, top + 5, iw, ih);
      } catch (er) { doc.text("(photo could not be added)", M, top + 12); }
    });
    footer(doc, { claimNo: (d.foot || "Generator diesel") + " · " + (d.period || "") });
    return doc;
  }
  function fitText(doc, t, w) { t = String(t); while (t.length > 4 && doc.getTextWidth(t) > w) t = t.slice(0, -2); return t; }

  window.EZPdf = { goodsInfo: goodsInfo, buildFuelReq: buildFuelReq, buildPacking: buildPacking, buildInqForm: buildInqForm, coStamp: coStamp, buildGenReport: buildGenReport, buildGenMonthly: buildGenMonthly, build: build, buildMonthly: buildMonthly, buildPayroll: buildPayroll, buildPayslip: buildPayslip, buildWhNote: buildWhNote, buildDamageReport: buildDamageReport, buildWhReport: buildWhReport, buildExpense: buildExpense, buildPettyCash: buildPettyCash, buildTasks: buildTasks, buildTaskReport: buildTaskReport, buildSchedOrder: buildSchedOrder, buildSiteVisit: buildSiteVisit, buildLedger: buildLedger, buildWhCustomer: buildWhCustomer, buildStock: buildStock, buildWhStock: buildWhStock, buildStockReport: buildStockReport, buildCharges: buildCharges, buildChargesAll: buildChargesAll, buildLedgerSummary: buildLedgerSummary, buildSchedule: buildSchedule, buildLeave: buildLeave, buildIncident: buildIncident, buildDocs: buildDocs, buildStaffDocs: buildStaffDocs, buildStaffMaster: buildStaffMaster, buildExpenseReport: buildExpenseReport, buildProposal: buildProposal, buildAccept: buildAccept, buildInvoice: buildInvoice, buildAttendanceReport: buildAttendanceReport, kdWords: kdWords, buildVehicleHistory: buildVehicleHistory, PKG: PKG, date: d, kd: kd };
})();

/* 8.9.111: full refresh of the app files on every phone */
