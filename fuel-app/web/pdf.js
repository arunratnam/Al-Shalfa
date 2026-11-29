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

  function receiptRow(doc, y, i, r) {
    var h = 7, x = M;
    var vals = r ? [String(i + 1), d(r.date), r.station, num(r.odometer, 0), num(r.litres, 2), kd(r.amount), ""] : [String(i + 1), "", "", "", "", "", ""];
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
    var n = doc.getNumberOfPages();
    for (var i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setFontSize(7.5);
      doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text((claim.claimNo || "") + "  ·  Generated " + dt(Date.now()) + " " + new Date().toTimeString().slice(0, 5), M, 290);
      doc.text("Page " + i + " of " + n, M + W, 290, { align: "right" });
      doc.setTextColor(INK[0], INK[1], INK[2]);
    }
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
    pairRow(doc, y, 8, [["Vehicle Number", claim.vehicle, 34, 62], ["Department", claim.department, 34, 52]]);
    y += 8;
    pairRow(doc, y, 8, [["Submission Period", "From: " + d(claim.periodFrom) + "   To: " + d(claim.periodTo), 34, 62],
      ["Submission Date", d(claim.submissionDate), 34, 52]]);
    y += 8;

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
    pairRow(doc, y, 14, [["Signature / Stamp", claim.approverSignature ? { image: claim.approverSignature } : "", 34, 62], ["Remarks", "", 34, 52]]);
    if (remarks) {
      doc.setFontSize(8.5);
      var rl = doc.splitTextToSize(remarks, 48).slice(0, 3);
      doc.text(rl, M + 34 + 62 + 34 + 2, y + 4.5);
    }
    y += 14;

    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    doc.text("Company Use Only – Attach all original fuel receipts in the same order as listed above.", 105, y + 6, { align: "center" });
    doc.setFont("helvetica", "normal");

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
      if (y + rh > 280) {
        doc.addPage();
        y = 16;
        head();
      }
      var x = M, bold = opts.boldLast && ri === rows.length - 1;
      cols.forEach(function (c, k) {
        if (bold) {
          doc.setFillColor(FILL[0], FILL[1], FILL[2]);
          doc.rect(x, y, c[1], rh, "FD");
        } else {
          cell(doc, x, y, c[1], rh, false);
        }
        doc.setFont("helvetica", bold ? "bold" : "normal");
        var v = r[k] === undefined || r[k] === null ? "" : String(r[k]);
        if (v) {
          if (c[2] === "left") fit(doc, v, x + 2, y + 4.8, c[1] - 4, 8.5);
          else if (c[2] === "right") fit(doc, v, x + c[1] - 2, y + 4.8, c[1] - 4, 8.5, { align: "right" });
          else fit(doc, v, x + c[1] / 2, y + 4.8, c[1] - 3, 8.5, { align: "center" });
        }
        x += c[1];
      });
      doc.setFont("helvetica", "normal");
      y += rh;
    });
    return y;
  }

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
    pairRow(doc, y, 8, [["Vehicle Number", profile.vehicle, 34, 62], ["Department", profile.department, 34, 52]]);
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

    y += 7;
    section(doc, "C. FUEL BILLS", y);
    y += 2;
    var cols = [["No.", 8], ["Date", 19], ["Fuel Station", 33, "left"], ["Odometer", 19], ["Distance km", 19], ["Litres", 15], ["Amount KD", 18], ["km/L", 12], ["Claim No.", 39]];
    var rows = rep.bills.map(function (b, i) {
      return [i + 1, d(b.date), b.station, num(b.odometer, 0), b.distance ? String(b.distance) : "—", num(b.litres, 2), kd(b.amount), b.kmpl ? b.kmpl.toFixed(1) : "—", b.claimNo || "Not claimed"];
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
      return [i + 1, d(x.date), x.typeLabel, hmm(x.worked), hmm(x.asked), ok ? hmm(x.approved) : "—", "×" + x.rate, ok ? kd(x.amount) : "—",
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
    });
    footer(doc, { claimNo: "Payslip " + data.label + " · " + (r.name || "") });
    return doc;
  }

  // ------------------------------------------------------------------ warehouse IN / OUT note

  var PKG = { pallet: "Pallet", box: "Box", crate: "Crate", c20: "Container 20ft", c40: "Container 40ft", cs: "Carton (small)",
    cm: "Carton (medium)", cl: "Carton (large)", other: "Other" };

  /** m: a whmoves note { type, no, date, time, warehouseName, customerName, customerPhone, vehicleNo, containerNo, customerRef,
   *  driverName, items: [{desc, pkg, qty, l, w, h, cbm, sqm}], totals, notes, createdBy, staffSig, otherName, otherSig } */
  function buildWhNote(m, cfg, photos) {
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

    var y = 40;
    section(doc, "A. DETAILS", y);
    y += 2;
    var who = isIn ? "Delivered by" : "Collected by";
    [[["Note No.", m.no], ["Date & Time", d(m.date) + (m.time ? "  " + m.time : "")]],
      [["Warehouse", m.warehouseName], ["Movement", isIn ? "IN (received)" : "OUT (delivered)"]],
      [["Customer", m.customerName], ["Contact", m.customerPhone]],
      [["Vehicle No.", m.vehicleNo], ["Container No.", m.containerNo]],
      [["Customer Ref.", m.customerRef], [who, m.driverLabel || m.driverName]]].forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1] || "", 30, 61], [r[1][0], r[1][1] || "", 30, 61]]);
      y += 8;
    });

    y += 8;
    section(doc, "B. GOODS", y);
    y += 2;
    var items = m.items || [], t = m.totals || {};
    var rows = items.map(function (it, i) {
      // sizes (L × W × H) are only used to work out the volume; the note shows the volume
      return [i + 1, it.desc || "", PKG[it.pkg] || it.pkg || "", num(it.qty, 0), num(it.cbm, 3), num(it.sqm, 2), it.dmg ? num(it.dmgQty, 0) : "-"];
    });
    rows.push(["", "Total", items.length + " line" + (items.length === 1 ? "" : "s"), num(t.qty, 0), num(t.cbm, 3), num(t.sqm, 2), t.dmgQty ? num(t.dmgQty, 0) : "-"]);
    y = table(doc, y, [["No.", 9], ["Description", 68, "left"], ["Package", 30], ["Qty", 15, "right"], ["CBM", 22, "right"], ["SQM", 20, "right"], ["Damaged", 18, "right"]],
      rows, { boldLast: true });
    y += 2;

    var dmgs = items.filter(function (it) { return it.dmg; });
    var letter = 67; // "C"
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
      if (cap) { doc.setTextColor(185, 28, 28); doc.setFont("helvetica", "bold"); } else doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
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
    var st = { submitted: "WAITING", verified: "VERIFIED", approved: "APPROVED", paid: "PAID", returned: "RETURNED", rejected: "REJECTED" }[x.status] || "";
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
    [[["Verified by", x.verifiedBy || ""], ["Approved by", x.approvedBy || ""]], [["Paid on", x.paidAt ? dt(x.paidAt) : ""], ["Paid amount", x.paidAt ? kd(x.paidAmount || x.amount) + " " + (cfg.currency || "KD") : ""]],
      [["Payment ref.", x.paidRef || ""], ["Receipts", String((x.photoIds || []).length)]]].forEach(function (r) {
      pairRow(doc, y, 8, [[r[0][0], r[0][1], 30, 61], [r[1][0], r[1][1], 30, 61]]);
      y += 8;
    });
    if (x.remarks) { doc.setFontSize(9); doc.text("Remarks: " + x.remarks, M, y + 6); }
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
      [["Registration", v.regExpiry ? "until " + d(v.regExpiry) : ""], ["Insurance", v.insExpiry ? "until " + d(v.insExpiry) : ""]]].forEach(function (r) {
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
    doc.text((x.type || "").toUpperCase() + " LEAVE", M + W, 23, { align: "right" });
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
    y += 16;
    section(doc, "B. LEAVE", y);
    y += 2;
    pairRow(doc, y, 8, [["From", d(x.from), 30, 61], ["To", d(x.to), 30, 61]]);
    y += 8;
    pairRow(doc, y, 8, [["Working days", String(x.days), 30, 61], ["Calendar days", String(x.calDays), 30, 61]]);
    y += 8;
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
    pairRow(doc, y, 8, [[x.status === "rejected" ? "Rejected by" : "Approved by", x.decidedBy || "", 30, 61], ["Date", x.decidedAt ? dt(x.decidedAt) : "", 30, 61]]);
    y += 8;
    if (x.decisionNote) { doc.setFontSize(9.5); doc.text(doc.splitTextToSize("Note: " + x.decisionNote, W - 4), M + 1, y + 6); y += 10; }
    y += 18;
    doc.setFontSize(9.5);
    [["Employee", x.ownerName], ["Approved by", x.decidedBy || ""], ["HR / Admin", ""]].forEach(function (f, i) {
      var xx = M + i * 62;
      doc.text(f[0] + ":", xx, y);
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      doc.line(xx, y + 12, xx + 54, y + 12);
      if (f[1]) doc.text(f[1], xx, y + 17);
    });
    footer(doc, { claimNo: "Leave · " + (x.ownerName || "") + " · " + d(x.from) });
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

  window.EZPdf = { build: build, buildMonthly: buildMonthly, buildPayroll: buildPayroll, buildPayslip: buildPayslip, buildWhNote: buildWhNote, buildWhReport: buildWhReport, buildExpense: buildExpense, buildTasks: buildTasks, buildLeave: buildLeave, buildDocs: buildDocs, buildVehicleHistory: buildVehicleHistory, PKG: PKG, date: d, kd: kd };
})();
