package com.alshalfa.tasks;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * "Credentials register" PDF of chosen vault entries, A4 portrait (595 × 842 points).
 * Layout only – the drawing goes through Pen, so it can be checked on a PC too.
 * Page 1: company title, confidential notice, summary table. Then one block per login with
 * every detail in its groups. Passwords / codes are printed only when the person chose that.
 */
public final class VaultPdf {
    public interface Pen {
        void page();                                   // start a new page

        void rect(float x, float y, float w, float h, int argb);

        void text(String s, float x, float y, float size, boolean bold, int argb);   // y = baseline

        float width(String s, float size, boolean bold);

        void end();                                    // finish the last page
    }

    static final float W = 595, H = 842, M = 36, TOP = 92, BOTTOM = 800;
    static final int RED = 0xFFC8102E, INK = 0xFF1A1A1A, GREY = 0xFF6B6B6B, LINE = 0xFFD9D9D9, TINT = 0xFFFBEAEC, ZEBRA = 0xFFF6F6F6;

    private final Pen p;
    private final String company, ref;
    private final boolean secrets;
    private float y;
    private String cont = "";      // entry running onto the next page
    private int page;

    private VaultPdf(Pen p, String company, boolean secrets) {
        this.p = p;
        this.company = company;
        this.secrets = secrets;
        this.ref = "CR-" + new SimpleDateFormat("yyyyMMdd-HHmm", Locale.ENGLISH).format(new Date());
    }

    /** Returns the number of pages. */
    public static int build(Pen pen, List<JSONObject> list, boolean secrets, String company, String madeBy) {
        VaultPdf d = new VaultPdf(pen, company, secrets);
        d.run(list, madeBy);
        return d.page;
    }

    private void newPage() {
        if (page > 0) footer();
        p.page();
        page++;
        if (page == 1) {
            p.rect(0, 0, W, 6, RED);
            p.text(company.toUpperCase(Locale.ROOT), M, 40, 17, true, RED);
            p.text("CREDENTIALS REGISTER", M, 62, 12, true, INK);
            String r = "Ref " + ref;
            p.text(r, W - M - p.width(r, 9, false), 40, 9, false, GREY);
            String c = "CONFIDENTIAL";
            p.rect(W - M - p.width(c, 9, true) - 14, 50, p.width(c, 9, true) + 14, 16, RED);
            p.text(c, W - M - p.width(c, 9, true) - 7, 61.5f, 9, true, 0xFFFFFFFF);
            p.rect(M, 74, W - 2 * M, 1.2f, RED);
            y = TOP;
        } else {
            p.text(company + " · Credentials register · " + ref, M, 30, 8.5f, false, GREY);
            p.text("CONFIDENTIAL", W - M - p.width("CONFIDENTIAL", 8.5f, true), 30, 8.5f, true, RED);
            p.rect(M, 36, W - 2 * M, 0.8f, LINE);
            y = 54;
            if (cont.length() > 0) {
                p.text(cont + " (continued)", M + 10, y + 8, 9, true, GREY);
                y += 18;
            }
        }
    }

    private void footer() {
        p.rect(M, 812, W - 2 * M, 0.8f, LINE);
        p.text("Confidential – keep only in the company Handover box. Do not forward.", M, 826, 7.5f, false, GREY);
        String s = "Page " + page;
        p.text(s, W - M - p.width(s, 7.5f, false), 826, 7.5f, false, GREY);
    }

    private void need(float h) {
        if (y + h > BOTTOM) newPage();
    }

    /** Splits text to lines that fit the width (long words are cut). */
    List<String> wrap(String s, float width, float size, boolean bold) {
        List<String> out = new ArrayList<>();
        for (String para : s.replace("\r", "").split("\n", -1)) {
            StringBuilder line = new StringBuilder();
            for (String word : para.split(" ", -1)) {
                String tryLine = line.length() == 0 ? word : line + " " + word;
                if (p.width(tryLine, size, bold) <= width) {
                    line.setLength(0);
                    line.append(tryLine);
                    continue;
                }
                if (line.length() > 0) out.add(line.toString());
                line.setLength(0);
                String w = word;
                while (p.width(w, size, bold) > width && w.length() > 1) {
                    int n = w.length();
                    while (n > 1 && p.width(w.substring(0, n), size, bold) > width) n--;
                    out.add(w.substring(0, n));
                    w = w.substring(n);
                }
                line.append(w);
            }
            out.add(line.toString());
        }
        return out;
    }

    private void run(List<JSONObject> list, String madeBy) {
        newPage();
        String when = new SimpleDateFormat("d MMM yyyy, HH:mm", Locale.ENGLISH).format(new Date());
        int cctv = 0;
        List<String> placesSeen = new ArrayList<>();
        for (JSONObject e : list) {
            if ("cctv".equals(e.optString("cat"))) cctv++;
            String w = e.optString("wh");
            if (w.length() > 0 && !placesSeen.contains(w)) placesSeen.add(w);
        }
        // info boxes
        String[][] boxes = {{"Logins", String.valueOf(list.size())}, {"CCTV", String.valueOf(cctv)},
                {"Places", String.valueOf(placesSeen.size())}, {"Passwords", secrets ? "INCLUDED" : "HIDDEN"}};
        float bw = (W - 2 * M - 3 * 8) / 4;
        for (int i = 0; i < 4; i++) {
            float x = M + i * (bw + 8);
            p.rect(x, y, bw, 40, i == 3 && secrets ? TINT : ZEBRA);
            p.text(boxes[i][0].toUpperCase(Locale.ROOT), x + 8, y + 14, 7.5f, true, GREY);
            p.text(boxes[i][1], x + 8, y + 32, 13, true, i == 3 && secrets ? RED : INK);
        }
        y += 50;
        p.text("Made " + when + (madeBy.length() > 0 ? " by " + madeBy : "") + " from the Password Vault (Always On Tasks).", M, y + 8, 8.5f, false, GREY);
        y += 14;
        if (secrets) {
            p.rect(M, y, W - 2 * M, 20, TINT);
            p.text("This copy shows passwords and codes. Print it only for the Handover box and shred old copies.", M + 8, y + 13.5f, 8.5f, true, RED);
            y += 26;
        }
        y += 8;

        // summary table
        p.text("A. SUMMARY", M, y + 10, 10, true, RED);
        y += 18;
        float[] cx = {M, M + 26, M + 200, M + 300, M + 400};
        String[] hd = {"No.", "Name", "Kind", "Warehouse / place", "Username / IP"};
        p.rect(M, y, W - 2 * M, 18, INK);
        for (int i = 0; i < hd.length; i++) p.text(hd[i], cx[i] + 5, y + 12.5f, 8, true, 0xFFFFFFFF);
        y += 18;
        for (int i = 0; i < list.size(); i++) {
            JSONObject e = list.get(i);
            String user = "cctv".equals(e.optString("cat")) ? e.optString("url") : e.optString("user");
            String[] cell = {String.valueOf(i + 1), e.optString("title"), VaultActivity.catOf(e.optString("cat"))[2], e.optString("wh"), user};
            need(16);
            if (i % 2 == 1) p.rect(M, y, W - 2 * M, 16, ZEBRA);
            for (int k = 0; k < cell.length; k++) {
                float colW = (k + 1 < cx.length ? cx[k + 1] : W - M) - cx[k] - 10;
                String t = cell[k];
                while (t.length() > 1 && p.width(t, 8, k == 1) > colW) t = t.substring(0, t.length() - 2) + "…";
                p.text(t, cx[k] + 5, y + 11, 8, k == 1, INK);
            }
            y += 16;
        }
        p.rect(M, y, W - 2 * M, 0.8f, LINE);
        y += 22;

        // details
        need(40);
        p.text("B. DETAILS", M, y + 10, 10, true, RED);
        y += 20;
        for (int i = 0; i < list.size(); i++) entry(i + 1, list.get(i));

        // sign-off
        need(70);
        y += 10;
        p.text("C. SIGN-OFF", M, y + 10, 10, true, RED);
        y += 22;
        float sw = (W - 2 * M - 20) / 2;
        String[] who = {"Prepared by (IT)", "Checked by (Management)"};
        for (int i = 0; i < 2; i++) {
            float x = M + i * (sw + 20);
            p.rect(x, y + 34, sw, 0.8f, INK);
            p.text(who[i] + " – name, signature, date", x, y + 46, 8, false, GREY);
        }
        y += 56;
        footer();
        p.end();
    }

    private void entry(int no, JSONObject e) {
        String cat = VaultActivity.catOf(e.optString("cat"))[0];
        List<String[]> rows = new ArrayList<>();      // {group or "", label, value}
        String group = "";
        for (String f : VaultActivity.spec(cat)) {
            if (f.startsWith("#")) {
                group = f.substring(1);
                continue;
            }
            String[] fp = f.split("\\|", -1);
            String v = e.optString(fp[0]);
            if (v.length() == 0) continue;
            if (fp[2].contains("s") && !secrets) v = "•••••••• (hidden)";
            rows.add(new String[]{group, fp[1], v});
            group = "";
        }
        float labW = 150, valX = M + 10 + labW, valW = W - M - 8 - valX;
        // keep the head with at least two rows
        need(30 + 2 * 15);
        p.rect(M, y, W - 2 * M, 22, TINT);
        p.rect(M, y, 3, 22, RED);
        String head = no + ".  " + e.optString("title");
        cont = "";
        p.text(head, M + 10, y + 15, 10.5f, true, INK);
        String tag = VaultActivity.catOf(cat)[2] + (e.optString("wh").length() > 0 ? " · " + e.optString("wh") : "");
        p.text(tag, W - M - 8 - p.width(tag, 8.5f, true), y + 15, 8.5f, true, RED);
        y += 26;
        cont = head;
        if (rows.isEmpty()) {
            p.text("No details saved.", M + 10, y + 10, 8.5f, false, GREY);
            y += 16;
        }
        for (String[] r : rows) {
            if (r[0].length() > 0 && !r[0].equals(r[1])) {
                need(28);
                p.text(r[0].toUpperCase(Locale.ROOT), M + 10, y + 11, 7.5f, true, RED);
                y += 15;
            }
            List<String> lines = wrap(r[2], valW, 9, true);
            need(Math.min(lines.size(), 3) * 12 + 3);
            p.text(r[1], M + 10, y + 10, 8.5f, false, GREY);
            for (String l : lines) {
                if (y + 12 > BOTTOM) newPage();
                p.text(l, valX, y + 10, 9, true, INK);
                y += 12;
            }
            y += 3;
            p.rect(M + 10, y, W - 2 * M - 18, 0.5f, LINE);
            y += 2;
        }
        String meta = "Changed " + day(e.optLong("updated")) + (e.optLong("passAt") > 0 ? " · password changed " + day(e.optLong("passAt")) : "");
        need(16);
        p.text(meta, M + 10, y + 10, 7.5f, false, GREY);
        y += 22;
        cont = "";
    }

    private static String day(long ms) {
        return ms == 0 ? "-" : new SimpleDateFormat("d MMM yyyy", Locale.ENGLISH).format(new Date(ms));
    }
}
