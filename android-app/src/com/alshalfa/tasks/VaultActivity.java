package com.alshalfa.tasks;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Password Vault: logins for Facebook, Instagram, email, CCTV per warehouse and more.
 * Everything is kept only on this phone, encrypted (see VaultCrypto), in the no-backup folder,
 * and opens only with the master password / PIN or the fingerprint. Screenshots are blocked,
 * and it locks itself when the app leaves the screen or after 3 minutes without a touch.
 */
public class VaultActivity extends Activity {

    static final String[][] CATS = {
            {"social", "📱", "Social media"}, {"email", "✉️", "Email"}, {"cctv", "📹", "CCTV"},
            {"server", "🖥️", "Servers & apps"}, {"wifi", "📶", "Wi-Fi"}, {"bank", "🏦", "Bank"}, {"other", "🔑", "Other"}};
    static final String[] PLACES = {"Ardiya", "Shuaiba", "Mina Abdulla", "Open Yard", "Office", "Accommodation"};
    private static final String BIO_KEY = "ezvault_bio";
    private static final long IDLE_MS = 3 * 60 * 1000L, CLIP_MS = 45 * 1000L, PICK_MS = 5 * 60 * 1000L;
    private static final int REQ_SAVE = 41, REQ_OPEN = 42, REQ_PDF = 43;
    private static final long SHARE_KEEP_MS = 15 * 60 * 1000L;

    private final Handler h = new Handler(Looper.getMainLooper());
    private SharedPreferences sp;
    private JSONObject vf;          // the vault file (encrypted)
    private byte[] dek;             // the data key while open
    private JSONArray entries;      // the entries while open
    private JSONArray places;       // warehouses and places, added by the owner
    private long lastTouch;
    private long pickStarted;       // a file picker is open: don't lock
    private char[] pendingPw;       // backup password waiting for the file picker
    private String filterCat = "all", query = "";
    private LinearLayout listBox;
    private int clipToken;

    private int dp(float v) {
        return Ui.dp(this, v);
    }

    // ------------------------------------------------------------------ life cycle

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        sp = getSharedPreferences("vault", MODE_PRIVATE);
        cleanShare(SHARE_KEEP_MS);
        start();
        h.postDelayed(idle, 15000);
    }

    private void start() {
        if (!file().exists()) {
            setupScreen();
            return;
        }
        try {
            vf = new JSONObject(readFile(file()));
        } catch (Exception e) {
            errorScreen("The vault file can't be read: " + e.getMessage());
            return;
        }
        lockScreen(true);
    }

    private final Runnable idle = new Runnable() {
        public void run() {
            if (dek != null && pickStarted == 0 && System.currentTimeMillis() - lastTouch > IDLE_MS) {
                lock();
                toast("Locked after 3 minutes");
            }
            h.postDelayed(this, 15000);
        }
    };

    @Override
    public void onUserInteraction() {
        lastTouch = System.currentTimeMillis();
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (pickStarted == 0) lock();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pickStarted != 0 && System.currentTimeMillis() - pickStarted > PICK_MS) {
            pickStarted = 0;
            lock();
        }
    }

    @Override
    protected void onDestroy() {
        h.removeCallbacks(idle);
        wipe();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (dek != null && listBox == null) listScreen();
        else finish();
    }

    private void wipe() {
        if (dek != null) Arrays.fill(dek, (byte) 0);
        dek = null;
        entries = null;
        places = null;
        if (pendingPdf != null) Arrays.fill(pendingPdf, (byte) 0);
        pendingPdf = null;
        if (pendingPw != null) Arrays.fill(pendingPw, '\0');
        pendingPw = null;
    }

    private void lock() {
        boolean was = dek != null;
        wipe();
        if (was && vf != null) lockScreen(false);
    }

    private File file() {
        return new File(getNoBackupFilesDir(), "vault.json");
    }

    // ------------------------------------------------------------------ screens: helpers

    private LinearLayout page(String title) {
        listBox = null;
        ScrollView sc = new ScrollView(this);
        sc.setBackgroundColor(Color.BLACK);
        sc.setFitsSystemWindows(true);
        if (Build.VERSION.SDK_INT >= 26) sc.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(20), dp(22), dp(20), dp(60));
        sc.addView(col);
        if (title != null) col.addView(Ui.bold(this, title, 26, Ui.FG));
        setContentView(sc);
        return col;
    }

    private TextView note(LinearLayout col, String s, int color) {
        TextView t = Ui.text(this, s, 14, color);
        t.setLineSpacing(0, 1.25f);
        t.setPadding(0, dp(6), 0, dp(6));
        col.addView(t, Ui.fill());
        return t;
    }

    private TextView box(LinearLayout col, String s, int fg, int bg) {
        TextView t = Ui.text(this, s, 14, fg);
        t.setLineSpacing(0, 1.25f);
        t.setPadding(dp(14), dp(12), dp(14), dp(12));
        t.setBackground(Ui.round(this, bg, 12));
        col.addView(t, Ui.margins(Ui.fill(), this, 0, 12, 0, 0));
        return t;
    }

    private EditText input(String hint, boolean secret) {
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setTextColor(Ui.FG);
        e.setHintTextColor(Ui.MUTED);
        e.setTextSize(16);
        e.setSingleLine(true);
        e.setPadding(dp(14), dp(12), dp(14), dp(12));
        e.setBackground(Ui.outline(this, Ui.BG, Ui.FAINT, 12));
        e.setInputType(InputType.TYPE_CLASS_TEXT | (secret ? InputType.TYPE_TEXT_VARIATION_PASSWORD : InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS));
        if (Build.VERSION.SDK_INT >= 26) {
            e.setImeOptions(e.getImeOptions() | EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
            e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        }
        return e;
    }

    private TextView label(LinearLayout col, String s) {
        TextView t = Ui.bold(this, s, 13, Ui.MUTED);
        t.setPadding(0, dp(14), 0, dp(6));
        col.addView(t);
        return t;
    }

    private TextView btn(LinearLayout col, String s, int bg, int fg, View.OnClickListener l) {
        TextView t = Ui.button(this, s, bg, fg);
        t.setOnClickListener(l);
        col.addView(t, Ui.margins(Ui.fill(), this, 0, 10, 0, 0));
        return t;
    }

    private TextView link(String s, int color, View.OnClickListener l) {
        TextView t = Ui.bold(this, s, 14, color);
        t.setPadding(dp(10), dp(10), dp(10), dp(10));
        t.setOnClickListener(l);
        return t;
    }

    private void toast(String s) {
        Toast.makeText(this, s, Toast.LENGTH_SHORT).show();
    }

    private void alert(String title, String msg) {
        new AlertDialog.Builder(this).setTitle(title).setMessage(msg).setPositiveButton("OK", null).show();
    }

    interface Work {
        Object run() throws Exception;
    }

    interface Done {
        void done(Object result, Exception error);
    }

    /** The password key takes about a second: do it away from the screen. */
    private void background(final String msg, final Work w, final Done d) {
        LinearLayout col = page(null);
        TextView t = Ui.bold(this, "🔐  " + msg, 18, Ui.FG);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, dp(160), 0, 0);
        col.addView(t, Ui.fill());
        new Thread(new Runnable() {
            public void run() {
                Object r = null;
                Exception err = null;
                try {
                    r = w.run();
                } catch (Exception e) {
                    err = e;
                }
                final Object fr = r;
                final Exception fe = err;
                runOnUiThread(new Runnable() {
                    public void run() {
                        if (!isFinishing()) d.done(fr, fe);
                    }
                });
            }
        }).start();
    }

    private void errorScreen(String msg) {
        LinearLayout col = page("🔐 Password Vault");
        box(col, msg, Ui.DANGER, 0xFF2A1414);
    }

    // ------------------------------------------------------------------ setup

    private void setupScreen() {
        LinearLayout col = page("🔐 Password Vault");
        note(col, "Keep the logins for Facebook, Instagram, email, CCTV of each warehouse and more in one safe place.", Ui.MUTED);
        box(col, "• Kept only on this phone, encrypted (AES-256). Never online, never on GitHub.\n"
                + "• Opens only with your master password / PIN or your fingerprint.\n"
                + "• Screenshots are blocked. It locks itself when you leave it.\n"
                + "• Make a backup file and keep it in the Handover box.", Ui.FG, Ui.BAR);
        label(col, "Choose a master password or PIN (at least 6)");
        final EditText p1 = input("Master password / PIN", true);
        col.addView(p1, Ui.fill());
        final EditText p2 = input("Type it again", true);
        col.addView(p2, Ui.margins(Ui.fill(), this, 0, 8, 0, 0));
        box(col, "⚠ If you forget the master password, nobody can open the vault – not even Claude. Write it down and keep it in the Handover box.",
                Ui.WARN, 0xFF2A2112);
        final CheckBox ok = new CheckBox(this);
        ok.setText("I wrote my master password down and keep it safe");
        ok.setTextColor(Ui.FG);
        col.addView(ok, Ui.margins(Ui.fill(), this, 0, 10, 0, 0));
        btn(col, "Create my vault", Ui.ACCENT, 0xFF001A2B, new View.OnClickListener() {
            public void onClick(View v) {
                final String a = p1.getText().toString(), c = p2.getText().toString();
                if (a.length() < 6) {
                    toast("At least 6 characters or digits");
                    return;
                }
                if (!a.equals(c)) {
                    toast("The two don't match");
                    return;
                }
                if (!ok.isChecked()) {
                    toast("Tick the box first – write the password down");
                    return;
                }
                final char[] pw = a.toCharArray();
                p1.setText("");
                p2.setText("");
                background("Making your vault…", new Work() {
                    public Object run() throws Exception {
                        return VaultCrypto.create(pw);
                    }
                }, new Done() {
                    public void done(Object r, Exception e) {
                        Arrays.fill(pw, '\0');
                        if (e != null) {
                            errorScreen("Couldn't make the vault: " + e.getMessage());
                            return;
                        }
                        Object[] o = (Object[]) r;
                        vf = (JSONObject) o[0];
                        dek = (byte[]) o[1];
                        entries = new JSONArray();
                        places = new JSONArray();
                        for (String pl : PLACES) places.put(pl);
                        if (!saveFile()) return;
                        lastTouch = System.currentTimeMillis();
                        listScreen();
                        if (bioReady()) {
                            new AlertDialog.Builder(VaultActivity.this).setTitle("Use your fingerprint?")
                                    .setMessage("Open the vault with your fingerprint. The master password still works.")
                                    .setPositiveButton("Turn on", new DialogInterface.OnClickListener() {
                                        public void onClick(DialogInterface d, int w) {
                                            bioEnable();
                                        }
                                    }).setNegativeButton("Not now", null).show();
                        }
                    }
                });
            }
        });
    }

    // ------------------------------------------------------------------ lock screen

    private void lockScreen(boolean autoBio) {
        LinearLayout col = page(null);
        TextView big = Ui.text(this, "🔐", 54, Ui.FG);
        big.setGravity(Gravity.CENTER);
        big.setPadding(0, dp(40), 0, 0);
        col.addView(big, Ui.fill());
        TextView t = Ui.bold(this, "Password Vault", 24, Ui.FG);
        t.setGravity(Gravity.CENTER);
        col.addView(t, Ui.fill());
        TextView s = Ui.text(this, "Locked", 14, Ui.MUTED);
        s.setGravity(Gravity.CENTER);
        col.addView(s, Ui.margins(Ui.fill(), this, 0, 2, 0, 18));

        final EditText pw = input("Master password / PIN", true);
        pw.setImeOptions(EditorInfo.IME_ACTION_DONE | (Build.VERSION.SDK_INT >= 26 ? EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING : 0));
        col.addView(pw, Ui.fill());
        final TextView wait = Ui.text(this, "", 14, Ui.WARN);
        wait.setGravity(Gravity.CENTER);
        col.addView(wait, Ui.margins(Ui.fill(), this, 0, 8, 0, 0));
        final View.OnClickListener go = new View.OnClickListener() {
            public void onClick(View v) {
                long left = sp.getLong("lockUntil", 0) - System.currentTimeMillis();
                if (left > 0) {
                    wait.setText("Too many wrong tries. Wait " + (left / 1000 + 1) + " seconds.");
                    return;
                }
                String a = pw.getText().toString();
                if (a.length() == 0) return;
                pw.setText("");
                unlockWith(a.toCharArray());
            }
        };
        pw.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            public boolean onEditorAction(TextView v, int id, android.view.KeyEvent e) {
                go.onClick(v);
                return true;
            }
        });
        btn(col, "Open", Ui.ACCENT, 0xFF001A2B, go);
        if (bioOn()) {
            btn(col, "👆  Use fingerprint", Ui.BAR, Ui.FG, new View.OnClickListener() {
                public void onClick(View v) {
                    bioUnlock();
                }
            });
        }
        int fails = sp.getInt("fails", 0);
        if (fails > 0) wait.setText(fails + " wrong " + (fails == 1 ? "try" : "tries"));
        LinearLayout r = Ui.row(this);
        r.setGravity(Gravity.CENTER);
        r.addView(link("Forgot the master password?", Ui.MUTED, new View.OnClickListener() {
            public void onClick(View v) {
                forgot();
            }
        }));
        col.addView(r, Ui.margins(Ui.fill(), this, 0, 26, 0, 0));
        if (autoBio && bioOn()) h.postDelayed(new Runnable() {
            public void run() {
                if (dek == null && !isFinishing()) bioUnlock();
            }
        }, 350);
    }

    private void unlockWith(final char[] pw) {
        background("Opening…", new Work() {
            public Object run() throws Exception {
                return VaultCrypto.unlock(vf, pw);
            }
        }, new Done() {
            public void done(Object r, Exception e) {
                Arrays.fill(pw, '\0');
                if (e != null) {
                    lockScreen(false);
                    alert("Couldn't open", String.valueOf(e.getMessage()));
                    return;
                }
                if (r == null) {
                    int f = sp.getInt("fails", 0) + 1;
                    SharedPreferences.Editor ed = sp.edit().putInt("fails", f);
                    if (f >= 5) ed.putLong("lockUntil", System.currentTimeMillis() + Math.min(15 * 60000L, 30000L << Math.min(f - 5, 5)));
                    ed.apply();
                    lockScreen(false);
                    toast("Wrong master password");
                    return;
                }
                opened((byte[]) r);
            }
        });
    }

    private void opened(byte[] key) {
        try {
            JSONObject d = VaultCrypto.readData(vf, key);
            dek = key;
            entries = d.getJSONArray("entries");
            places = d.getJSONArray("places");
            if (places.length() == 0 && entries.length() == 0) for (String pl : PLACES) places.put(pl);
            sp.edit().putInt("fails", 0).putLong("lockUntil", 0).apply();
            lastTouch = System.currentTimeMillis();
            listScreen();
        } catch (Exception e) {
            Arrays.fill(key, (byte) 0);
            lockScreen(false);
            alert("Couldn't open", "The vault file is damaged: " + e.getMessage() + "\nRestore it from your backup file.");
        }
    }

    private void forgot() {
        final EditText e = input("Type DELETE", false);
        LinearLayout w = new LinearLayout(this);
        w.setPadding(dp(20), dp(8), dp(20), 0);
        w.addView(e, Ui.fill());
        new AlertDialog.Builder(this).setTitle("Forgot the master password?")
                .setMessage("Nobody can open the vault without it. You can only delete the vault and start again, then restore your backup file (it needs the backup password).\n\nThis deletes every saved password on this phone.")
                .setView(w)
                .setPositiveButton("Delete the vault", new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int which) {
                        if (!"DELETE".equals(e.getText().toString().trim())) {
                            toast("Not deleted – type DELETE");
                            return;
                        }
                        file().delete();
                        bioDeleteKey();
                        sp.edit().clear().apply();
                        vf = null;
                        wipe();
                        setupScreen();
                        toast("Vault deleted");
                    }
                }).setNegativeButton("Cancel", null).show();
    }

    // ------------------------------------------------------------------ list

    private void listScreen() {
        if (dek == null) {
            lockScreen(false);
            return;
        }
        LinearLayout col = page(null);
        LinearLayout top = Ui.row(this);
        top.addView(Ui.bold(this, "🔐 Password Vault", 24, Ui.FG), Ui.weight());
        top.addView(link("🔒 Lock", Ui.ACCENT, new View.OnClickListener() {
            public void onClick(View v) {
                lock();
            }
        }));
        col.addView(top, Ui.fill());
        note(col, entries.length() + " saved · only on this phone", Ui.MUTED);

        long last = sp.getLong("lastBackup", 0), changed = sp.getLong("changedAt", 0);
        if (entries.length() > 0 && (last == 0 || changed > last)) {
            TextView b = box(col, last == 0 ? "💾 No backup yet. Make a backup file and keep it in the Handover box →"
                    : "💾 Changed since the last backup (" + day(last) + "). Make a new backup file →", Ui.WARN, 0xFF2A2112);
            b.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    backupAsk();
                }
            });
        }

        EditText search = input("🔍  Search name, user, place…", false);
        search.setText(query);
        search.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b, int c) {
            }

            public void onTextChanged(CharSequence s, int a, int b, int c) {
            }

            public void afterTextChanged(Editable s) {
                query = s.toString();
                fillList();
            }
        });
        col.addView(search, Ui.margins(Ui.fill(), this, 0, 12, 0, 0));

        HorizontalScrollView hs = new HorizontalScrollView(this);
        hs.setHorizontalScrollBarEnabled(false);
        LinearLayout chips = Ui.row(this);
        hs.addView(chips);
        addCatChip(chips, "all", "All (" + entries.length() + ")");
        for (String[] c : CATS) {
            int n = count(c[0]);
            if (n > 0) addCatChip(chips, c[0], c[1] + " " + c[2] + " (" + n + ")");
        }
        col.addView(hs, Ui.margins(Ui.fill(), this, 0, 12, 0, 0));

        LinearLayout ar = Ui.row(this);
        TextView add = Ui.button(this, "+ Add a login", Ui.ACCENT, 0xFF001A2B);
        add.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                editScreen(null);
            }
        });
        ar.addView(add, Ui.weight());
        TextView pls = Ui.button(this, "📍 Places (" + places.length() + ")", Ui.BAR, Ui.FG);
        pls.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                placesScreen();
            }
        });
        ar.addView(pls, Ui.margins(Ui.wrap(), this, 8, 0, 0, 0));
        col.addView(ar, Ui.margins(Ui.fill(), this, 0, 10, 0, 0));

        LinearLayout lb = new LinearLayout(this);
        lb.setOrientation(LinearLayout.VERTICAL);
        col.addView(lb, Ui.margins(Ui.fill(), this, 0, 8, 0, 0));
        listBox = lb;
        fillList();

        if (entries.length() > 0) btn(col, "📄  PDF – all or chosen logins", Ui.BAR, Ui.FG, new View.OnClickListener() {
            public void onClick(View v) {
                pdfStart(null);
            }
        });

        TextView sec = Ui.bold(this, "SAFETY", 12, Ui.MUTED);
        sec.setLetterSpacing(0.08f);
        sec.setPadding(0, dp(30), 0, dp(4));
        col.addView(sec);
        note(col, last == 0 ? "No backup made yet." : "Last backup: " + day(last), Ui.MUTED);
        btn(col, "💾  Make a backup file", Ui.BAR, Ui.FG, new View.OnClickListener() {
            public void onClick(View v) {
                backupAsk();
            }
        });
        btn(col, "📥  Restore from a backup file", Ui.BAR, Ui.FG, new View.OnClickListener() {
            public void onClick(View v) {
                pickStarted = System.currentTimeMillis();
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(i, REQ_OPEN);
                } catch (Exception e) {
                    pickStarted = 0;
                    toast("No file app on this phone");
                }
            }
        });
        btn(col, "🔑  Change master password", Ui.BAR, Ui.FG, new View.OnClickListener() {
            public void onClick(View v) {
                changePw();
            }
        });
        if (bioReady()) {
            btn(col, bioOn() ? "👆  Fingerprint is ON – turn off" : "👆  Turn on fingerprint", Ui.BAR, bioOn() ? Ui.DONE : Ui.FG,
                    new View.OnClickListener() {
                        public void onClick(View v) {
                            if (bioOn()) {
                                bioOff();
                                listScreen();
                                toast("Fingerprint off – use the master password");
                            } else bioEnable();
                        }
                    });
        }
        note(col, "Locks itself when you leave the app or after 3 minutes. Copied passwords are cleared from the clipboard after 45 seconds.", Ui.MUTED);
    }

    private void addCatChip(LinearLayout chips, final String cat, String text) {
        TextView c = Ui.chip(this, text);
        Ui.select(this, c, cat.equals(filterCat), Ui.ACCENT);
        c.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                filterCat = cat;
                listScreen();
            }
        });
        chips.addView(c, Ui.margins(Ui.wrap(), this, 0, 0, 8, 0));
    }

    private int count(String cat) {
        int n = 0;
        for (int i = 0; i < entries.length(); i++) if (cat.equals(entries.optJSONObject(i).optString("cat"))) n++;
        return n;
    }

    static String[] catOf(String id) {
        for (String[] c : CATS) if (c[0].equals(id)) return c;
        return CATS[CATS.length - 1];
    }

    private void fillList() {
        if (listBox == null || entries == null) return;
        listBox.removeAllViews();
        String q = query.trim().toLowerCase(Locale.ROOT);
        List<JSONObject> shown = new ArrayList<>();
        for (int i = 0; i < entries.length(); i++) {
            JSONObject e = entries.optJSONObject(i);
            if (e == null) continue;
            if (!"all".equals(filterCat) && !filterCat.equals(e.optString("cat"))) continue;
            if (q.length() > 0) {
                StringBuilder hb = new StringBuilder(e.optString("title") + " " + e.optString("wh") + " " + catOf(e.optString("cat"))[2]);
                for (String f : spec(catOf(e.optString("cat"))[0])) {
                    if (f.startsWith("#")) continue;
                    String[] fp = f.split("\\|", -1);
                    if (!fp[2].contains("s")) hb.append(' ').append(e.optString(fp[0]));
                }
                String hay = hb.toString().toLowerCase(Locale.ROOT);
                boolean all = true;
                for (String w : q.split("\\s+")) if (!hay.contains(w)) all = false;
                if (!all) continue;
            }
            shown.add(e);
        }
        final List<String> order = new ArrayList<>();
        for (String[] c : CATS) order.add(c[0]);
        Collections.sort(shown, new Comparator<JSONObject>() {
            public int compare(JSONObject a, JSONObject b) {
                int c = order.indexOf(catOf(a.optString("cat"))[0]) - order.indexOf(catOf(b.optString("cat"))[0]);
                if (c != 0) return c;
                c = a.optString("wh").compareToIgnoreCase(b.optString("wh"));
                if (c != 0) return c;
                return a.optString("title").compareToIgnoreCase(b.optString("title"));
            }
        });
        if (shown.isEmpty()) {
            TextView t = Ui.text(this, entries.length() == 0 ? "Nothing saved yet. Tap “+ Add a login”." : "Nothing found.", 14, Ui.MUTED);
            t.setPadding(0, dp(16), 0, 0);
            listBox.addView(t);
            return;
        }
        String lastCat = "";
        for (final JSONObject e : shown) {
            String[] c = catOf(e.optString("cat"));
            String grp = "cctv".equals(c[0]) ? c[0] + "|" + e.optString("wh") : c[0];
            if (!grp.equals(lastCat)) {
                lastCat = grp;
                String head = c[1] + "  " + c[2].toUpperCase(Locale.ROOT) + ("cctv".equals(c[0]) ? " · 📍 " + e.optString("wh").toUpperCase(Locale.ROOT) : "");
                TextView hd = Ui.bold(this, head, 12, Ui.MUTED);
                hd.setLetterSpacing(0.06f);
                hd.setPadding(0, dp(14), 0, dp(6));
                listBox.addView(hd);
            }
            LinearLayout r = Ui.row(this);
            r.setPadding(dp(14), dp(10), dp(14), dp(10));
            r.setBackground(Ui.round(this, Ui.BG, 12));
            TextView ic = Ui.text(this, c[1], 22, Ui.FG);
            ic.setPadding(0, 0, dp(12), 0);
            r.addView(ic);
            LinearLayout tx = new LinearLayout(this);
            tx.setOrientation(LinearLayout.VERTICAL);
            tx.addView(Ui.bold(this, e.optString("title"), 16, Ui.FG));
            String sub = e.optString("user");
            if ("cctv".equals(c[0])) {
                String ip = e.optString("url");
                if (e.optString("httpPort").length() > 0 && ip.length() > 0) ip += ":" + e.optString("httpPort");
                sub = (e.optString("brand") + " " + e.optString("device")).trim();
                if (ip.length() > 0) sub = (sub.length() > 0 ? sub + " · " : "") + ip;
                if (e.optString("cams").length() > 0) sub += " · " + e.optString("cams") + " cams";
            } else if (e.optString("wh").length() > 0) sub = (sub.length() > 0 ? sub + " · " : "") + "📍 " + e.optString("wh");
            if (sub.length() > 0) tx.addView(Ui.text(this, sub, 13, Ui.MUTED));
            r.addView(tx, Ui.weight());
            r.addView(Ui.text(this, "›", 22, Ui.MUTED));
            r.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    viewScreen(e);
                }
            });
            listBox.addView(r, Ui.margins(Ui.fill(), this, 0, 0, 0, 8));
        }
    }

    // ------------------------------------------------------------------ fields of each kind

    /**
     * The details kept for each kind. "#Title" starts a group; "key|Label|flags|hint":
     * s = secret (hidden, copy), m = several lines, n = number, u = link / IP, e = email, p = phone.
     */
    static final String[] LOGIN_CORP = {
            "#Account owner & recovery", "owner|Responsible person||e.g. IT – Arun", "recEmail|Recovery email|e|",
            "recPhone|Recovery phone|p|", "twoFA|2-step verification||e.g. ON – SMS to +965…", "codes|2-step backup codes|sm|One per line"};

    static String[] spec(String cat) {
        String[] own;
        if ("cctv".equals(cat)) own = new String[]{
                "#Device", "device|Device type||NVR / DVR / IP camera / cloud only", "brand|Brand||e.g. Hikvision, Dahua", "model|Model||",
                "serial|Serial number||", "location|Where the recorder is||e.g. Office rack, 1st floor", "cams|Cameras / channels|n|e.g. 16",
                "#Network", "url|IP address|u|e.g. 192.168.1.64", "httpPort|HTTP / web port|n|e.g. 80", "srvPort|Server / service port|n|e.g. 8000",
                "rtspPort|RTSP port|n|e.g. 554", "extIp|Public IP / DDNS|u|", "gateway|Gateway / router IP|u|",
                "#Admin login", "user|Admin username||e.g. admin", "pass|Admin password|s|", "encCode|Encryption / verification code|s|Printed on the device label",
                "#Viewer login (optional)", "viewUser|Viewer username||", "viewPass|Viewer password|s|",
                "#Cloud & mobile app", "cloudId|Cloud / P2P ID (device serial)||", "app|Mobile app||e.g. Hik-Connect, DMSS", "appUser|App account (email / phone)||",
                "appPass|App account password|s|",
                "#Installer / support", "installer|Installer company||", "instPhone|Installer phone|p|", "warranty|Warranty until||e.g. Dec 2027"};
        else if ("email".equals(cat)) own = new String[]{
                "#Login", "user|Email address|e|", "pass|Password|s|", "url|Webmail link|u|e.g. mail.ez-storages.com",
                "#Mail server", "imap|Incoming server (IMAP / POP)||e.g. mail.privateemail.com : 993", "smtp|Outgoing server (SMTP)||e.g. mail.privateemail.com : 465"};
        else if ("social".equals(cat)) own = new String[]{
                "#Login", "user|Username / email / phone||", "pass|Password|s|", "url|Page link|u|e.g. facebook.com/ezstorage",
                "pageId|Page / business ID||", "admins|Other admins of the page|m|"};
        else if ("wifi".equals(cat)) own = new String[]{
                "#Wi-Fi", "user|Wi-Fi name (SSID)||", "pass|Wi-Fi password|s|", "guest|Guest Wi-Fi name & password|s|",
                "#Router", "url|Router IP|u|e.g. 192.168.1.1", "routerUser|Router admin username||", "routerPass|Router admin password|s|",
                "isp|Internet company / account no.||e.g. Zain – 12345", "brand|Router brand / model||"};
        else if ("bank".equals(cat)) own = new String[]{
                "#Online banking", "user|Login / customer ID||", "pass|Password|s|", "url|Bank website|u|",
                "#Account", "accNo|Account number||", "iban|IBAN||", "branch|Branch / relationship manager||"};
        else if ("server".equals(cat)) own = new String[]{
                "#Login", "url|Link / server|u|e.g. console.firebase.google.com", "user|Username / email||", "pass|Password|s|",
                "keyInfo|API key / licence key|s|", "#Billing", "billing|Plan / renewal date / card||e.g. Blaze – renews 25 Feb"};
        else own = new String[]{"#Login", "user|Username / email / phone||", "pass|Password / PIN|s|", "url|Link / IP address|u|"};
        boolean corp = !"cctv".equals(cat) && !"wifi".equals(cat);
        String[] all = new String[own.length + (corp ? LOGIN_CORP.length : 0) + 2];
        int n = 0;
        for (String x : own) all[n++] = x;
        if (corp) for (String x : LOGIN_CORP) all[n++] = x;
        all[n++] = "#Notes";
        all[n] = "notes|Notes|m|";
        return all;
    }

    static boolean isSecret(String cat, String key) {
        for (String f : spec(cat)) if (!f.startsWith("#") && f.split("\\|", -1)[0].equals(key)) return f.split("\\|", -1)[2].contains("s");
        return "pass".equals(key);
    }

    // ------------------------------------------------------------------ view one

    private void viewScreen(final JSONObject e) {
        LinearLayout col = page(null);
        final String cat = catOf(e.optString("cat"))[0];
        String[] c = catOf(cat);
        col.addView(link("‹ Back", Ui.ACCENT, new View.OnClickListener() {
            public void onClick(View v) {
                listScreen();
            }
        }), Ui.wrap());
        col.addView(Ui.bold(this, c[1] + "  " + e.optString("title"), 22, Ui.FG));
        note(col, c[2] + (e.optString("wh").length() > 0 ? " · 📍 " + e.optString("wh") : ""), Ui.MUTED);

        String group = null;
        boolean shownGroup = false;
        for (String f : spec(cat)) {
            if (f.startsWith("#")) {
                group = f.substring(1);
                shownGroup = false;
                continue;
            }
            String[] p = f.split("\\|", -1);
            String val = e.optString(p[0]);
            if (val.length() == 0) continue;
            if (!shownGroup && group != null) {
                TextView g = Ui.bold(this, group.toUpperCase(Locale.ROOT), 12, Ui.ACCENT);
                g.setLetterSpacing(0.06f);
                g.setPadding(0, dp(18), 0, 0);
                col.addView(g);
                shownGroup = true;
            }
            field(col, p[1], val, p[2].contains("s"), p[2].contains("m"));
        }
        String url = e.optString("url").trim();
        if (url.length() > 0 && !url.contains(" ")) {
            String port = "cctv".equals(cat) ? e.optString("httpPort").trim() : "";
            String u0 = url.matches("(?i)^[a-z][a-z0-9+.-]*://.*") ? url : "http://" + url + (port.length() > 0 && !url.contains(":") ? ":" + port : "");
            final String u = u0;
            if (u.matches("(?i)^https?://.*")) {
                btn(col, "🌐  Open " + u.replaceFirst("(?i)^https?://", ""), Ui.BAR, Ui.ACCENT, new View.OnClickListener() {
                    public void onClick(View v) {
                        try {
                            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u)));
                        } catch (Exception ex) {
                            toast("No app opens this link");
                        }
                    }
                });
            }
        }
        String meta = "Changed " + day(e.optLong("updated"));
        if (e.optLong("passAt") > 0) meta += "\nPassword last changed " + day(e.optLong("passAt"));
        note(col, meta, Ui.MUTED);
        btn(col, "✏️  Edit", Ui.ACCENT, 0xFF001A2B, new View.OnClickListener() {
            public void onClick(View v) {
                editScreen(e);
            }
        });
        btn(col, "📄  PDF of this login", Ui.BAR, Ui.FG, new View.OnClickListener() {
            public void onClick(View v) {
                pdfStart(e);
            }
        });
        btn(col, "📋  Copy all details", Ui.BAR, Ui.FG, new View.OnClickListener() {
            public void onClick(View v) {
                new AlertDialog.Builder(VaultActivity.this).setTitle("Copy all details?")
                        .setMessage("Passwords and codes are included. Paste them only where they are safe. The clipboard is cleared after 45 seconds.")
                        .setPositiveButton("Copy", new DialogInterface.OnClickListener() {
                            public void onClick(DialogInterface d, int w) {
                                copy(sheet(e), true);
                            }
                        }).setNegativeButton("Cancel", null).show();
            }
        });
        btn(col, "🗑  Delete", Ui.BAR, Ui.DANGER, new View.OnClickListener() {
            public void onClick(View v) {
                new AlertDialog.Builder(VaultActivity.this).setMessage("Delete \"" + e.optString("title") + "\"?")
                        .setPositiveButton("Delete", new DialogInterface.OnClickListener() {
                            public void onClick(DialogInterface d, int w) {
                                JSONArray keep = new JSONArray();
                                for (int i = 0; i < entries.length(); i++) {
                                    JSONObject x = entries.optJSONObject(i);
                                    if (x != null && !x.optString("id").equals(e.optString("id"))) keep.put(x);
                                }
                                JSONArray old = entries;
                                entries = keep;
                                if (save()) {
                                    toast("Deleted");
                                    listScreen();
                                } else entries = old;
                            }
                        }).setNegativeButton("Cancel", null).show();
            }
        });
    }

    /** All details as text, in the same order as the screen. */
    static String sheet(JSONObject e) {
        String cat = catOf(e.optString("cat"))[0];
        StringBuilder b = new StringBuilder();
        b.append(catOf(cat)[2]).append(": ").append(e.optString("title"));
        if (e.optString("wh").length() > 0) b.append(" (").append(e.optString("wh")).append(")");
        b.append('\n');
        for (String f : spec(cat)) {
            if (f.startsWith("#")) continue;
            String[] p = f.split("\\|", -1);
            String v = e.optString(p[0]);
            if (v.length() > 0) b.append(p[1]).append(": ").append(v).append('\n');
        }
        return b.toString().trim();
    }

    private void field(LinearLayout col, String name, final String value, final boolean secret, boolean multi) {
        TextView lb = Ui.text(this, name, 12, Ui.MUTED);
        lb.setPadding(dp(2), dp(10), 0, dp(4));
        col.addView(lb);
        LinearLayout r = Ui.row(this);
        r.setPadding(dp(14), dp(6), dp(4), dp(6));
        r.setBackground(Ui.round(this, Ui.BG, 12));
        final TextView v = Ui.text(this, secret ? "••••••••" : value, 16, Ui.FG);
        if (!multi) v.setTypeface(android.graphics.Typeface.MONOSPACE);
        r.addView(v, Ui.weight());
        if (secret) {
            final TextView show = link("👁", Ui.MUTED, null);
            show.setOnClickListener(new View.OnClickListener() {
                boolean on;

                public void onClick(View x) {
                    on = !on;
                    v.setText(on ? value : "••••••••");
                    show.setText(on ? "🙈" : "👁");
                }
            });
            r.addView(show);
        }
        r.addView(link("Copy", Ui.ACCENT, new View.OnClickListener() {
            public void onClick(View x) {
                copy(value, secret);
            }
        }));
        col.addView(r, Ui.fill());
    }

    private void copy(String value, boolean secret) {
        final ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
        ClipData cd = ClipData.newPlainText("Vault", value);
        if (Build.VERSION.SDK_INT >= 24) {
            PersistableBundle ex = new PersistableBundle();
            ex.putBoolean("android.content.extra.IS_SENSITIVE", true);
            cd.getDescription().setExtras(ex);
        }
        cm.setPrimaryClip(cd);
        final int token = ++clipToken;
        toast(secret ? "Copied – cleared in 45 seconds" : "Copied");
        h.postDelayed(new Runnable() {
            public void run() {
                if (token != clipToken) return;
                try {
                    if (Build.VERSION.SDK_INT >= 28) cm.clearPrimaryClip();
                    else cm.setPrimaryClip(ClipData.newPlainText("", ""));
                } catch (Exception ignored) {
                }
            }
        }, CLIP_MS);
    }

    // ------------------------------------------------------------------ add / edit

    private void editScreen(final JSONObject old) {
        LinearLayout col = page(null);
        col.addView(link("‹ Cancel", Ui.ACCENT, new View.OnClickListener() {
            public void onClick(View v) {
                if (old != null) viewScreen(old);
                else listScreen();
            }
        }), Ui.wrap());
        col.addView(Ui.bold(this, old == null ? "Add a login" : "Edit", 22, Ui.FG));

        final String[] cat = {old != null ? catOf(old.optString("cat"))[0] : ("all".equals(filterCat) ? "social" : filterCat)};
        final String[] wh = {old != null ? old.optString("wh") : ""};
        // what is typed stays when the kind changes
        final JSONObject vals = new JSONObject();
        try {
            if (old != null) for (java.util.Iterator<String> it = old.keys(); it.hasNext(); ) {
                String k = it.next();
                vals.put(k, old.get(k));
            }
        } catch (Exception ignored) {
        }

        label(col, "Kind");
        LinearLayout catWrap = new LinearLayout(this);
        catWrap.setOrientation(LinearLayout.VERTICAL);
        col.addView(catWrap, Ui.fill());
        final List<TextView> catChips = new ArrayList<>();
        LinearLayout row = null;
        for (int i = 0; i < CATS.length; i++) {
            if (i % 3 == 0) {
                row = Ui.row(this);
                catWrap.addView(row, Ui.margins(Ui.fill(), this, 0, 0, 0, 8));
            }
            TextView ch = Ui.chip(this, CATS[i][1] + " " + CATS[i][2]);
            ch.setTag(CATS[i][0]);
            catChips.add(ch);
            row.addView(ch, Ui.margins(Ui.weight(), this, 0, 0, i % 3 == 2 ? 0 : 6, 0));
        }

        final TextView whLabel = label(col, "Warehouse / place");
        final LinearLayout whWrap = new LinearLayout(this);
        whWrap.setOrientation(LinearLayout.VERTICAL);
        col.addView(whWrap, Ui.fill());

        label(col, "Name");
        final EditText title = input("", false);
        title.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        title.setText(old != null ? old.optString("title") : "");
        col.addView(title, Ui.fill());

        final LinearLayout fieldsBox = new LinearLayout(this);
        fieldsBox.setOrientation(LinearLayout.VERTICAL);
        col.addView(fieldsBox, Ui.fill());
        final List<Object[]> inputs = new ArrayList<>();   // {key, EditText}

        final Runnable[] paint = new Runnable[1];
        final Runnable readBack = new Runnable() {
            public void run() {
                try {
                    for (Object[] o : inputs) vals.put((String) o[0], ((EditText) o[1]).getText().toString());
                } catch (Exception ignored) {
                }
            }
        };
        final Runnable drawFields = new Runnable() {
            public void run() {
                fieldsBox.removeAllViews();
                inputs.clear();
                for (String f : spec(cat[0])) {
                    if (f.startsWith("#")) {
                        TextView g = Ui.bold(VaultActivity.this, f.substring(1).toUpperCase(Locale.ROOT), 12, Ui.ACCENT);
                        g.setLetterSpacing(0.06f);
                        g.setPadding(0, dp(22), 0, 0);
                        fieldsBox.addView(g);
                        continue;
                    }
                    String[] p = f.split("\\|", -1);
                    final String key = p[0], fl = p[2];
                    TextView lb = Ui.text(VaultActivity.this, p[1], 13, Ui.MUTED);
                    lb.setPadding(dp(2), dp(10), 0, dp(4));
                    fieldsBox.addView(lb);
                    final EditText ed = input(p.length > 3 ? p[3] : "", fl.contains("s"));
                    int t = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS;
                    if (fl.contains("n")) t = InputType.TYPE_CLASS_NUMBER;
                    else if (fl.contains("p")) t = InputType.TYPE_CLASS_PHONE;
                    else if (fl.contains("e")) t = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS;
                    else if (fl.contains("u")) t = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI;
                    if (fl.contains("m")) {
                        t = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
                                | (fl.contains("s") ? InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD : InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
                        ed.setSingleLine(false);
                        ed.setMinLines(3);
                        ed.setGravity(Gravity.TOP);
                    } else if (fl.contains("s")) t = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD;
                    ed.setInputType(t);
                    if (fl.contains("s")) ed.setTypeface(android.graphics.Typeface.MONOSPACE);
                    ed.setText(vals.optString(key));
                    inputs.add(new Object[]{key, ed});
                    if (fl.contains("s") && !fl.contains("m")) {
                        LinearLayout pr = Ui.row(VaultActivity.this);
                        pr.addView(ed, Ui.weight());
                        final TextView eye = link("👁", Ui.MUTED, null);
                        eye.setOnClickListener(new View.OnClickListener() {
                            boolean on;

                            public void onClick(View v) {
                                on = !on;
                                ed.setInputType(InputType.TYPE_CLASS_TEXT | (on ? InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD : InputType.TYPE_TEXT_VARIATION_PASSWORD));
                                ed.setTypeface(android.graphics.Typeface.MONOSPACE);
                                ed.setSelection(ed.length());
                                eye.setText(on ? "🙈" : "👁");
                            }
                        });
                        pr.addView(eye);
                        pr.addView(link("🎲", Ui.ACCENT, new View.OnClickListener() {
                            public void onClick(View v) {
                                ed.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
                                ed.setTypeface(android.graphics.Typeface.MONOSPACE);
                                ed.setText(VaultCrypto.generate(16, true));
                                eye.setText("🙈");
                                toast("A strong password – save it on the device / site too");
                            }
                        }));
                        fieldsBox.addView(pr, Ui.fill());
                    } else fieldsBox.addView(ed, Ui.fill());
                }
            }
        };
        final Runnable drawPlaces = new Runnable() {
            public void run() {
                whWrap.removeAllViews();
                List<String> opts = new ArrayList<>();
                for (int i = 0; i < places.length(); i++) opts.add(places.optString(i));
                if (wh[0].length() > 0 && !opts.contains(wh[0])) opts.add(wh[0]);
                opts.add("");
                opts.add("+");
                LinearLayout r = null;
                for (int i = 0; i < opts.size(); i++) {
                    if (i % 3 == 0) {
                        r = Ui.row(VaultActivity.this);
                        whWrap.addView(r, Ui.margins(Ui.fill(), VaultActivity.this, 0, 0, 0, 8));
                    }
                    final String pl = opts.get(i);
                    TextView ch = Ui.chip(VaultActivity.this, "+".equals(pl) ? "＋ New place" : pl.length() > 0 ? pl : "None");
                    if ("+".equals(pl)) ch.setTextColor(Ui.ACCENT);
                    else Ui.select(VaultActivity.this, ch, wh[0].equals(pl), Ui.WARN);
                    ch.setOnClickListener(new View.OnClickListener() {
                        public void onClick(View v) {
                            if ("+".equals(pl)) {
                                askPlace("", new NameDone() {
                                    public void done(String n) {
                                        wh[0] = n;
                                        drawPlacesLater(paint);
                                    }
                                });
                            } else {
                                wh[0] = pl;
                                paint[0].run();
                            }
                        }
                    });
                    r.addView(ch, Ui.margins(Ui.weight(), VaultActivity.this, 0, 0, i % 3 == 2 ? 0 : 6, 0));
                }
                int rest = opts.size() % 3;
                if (rest != 0) for (int k = rest; k < 3; k++) r.addView(new View(VaultActivity.this), Ui.margins(Ui.weight(), VaultActivity.this, 0, 0, k == 2 ? 0 : 6, 0));
            }
        };
        paint[0] = new Runnable() {
            public void run() {
                for (TextView ch : catChips) Ui.select(VaultActivity.this, ch, cat[0].equals(ch.getTag()), Ui.ACCENT);
                drawPlaces.run();
                boolean cctv = "cctv".equals(cat[0]);
                whLabel.setText(cctv ? "Warehouse (required for CCTV)" : "Warehouse / place (optional)");
                title.setHint(cctv ? "e.g. Shuaiba NVR – main gate" : "wifi".equals(cat[0]) ? "e.g. Ardiya office Wi-Fi"
                        : "social".equals(cat[0]) ? "e.g. Facebook – EZ Storage page" : "email".equals(cat[0]) ? "e.g. info@ mailbox"
                        : "bank".equals(cat[0]) ? "e.g. NBK – company account" : "e.g. Firebase console");
            }
        };
        for (final TextView ch : catChips) ch.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                readBack.run();
                cat[0] = (String) ch.getTag();
                paint[0].run();
                drawFields.run();
            }
        });
        paint[0].run();
        drawFields.run();

        btn(col, "Save", Ui.ACCENT, 0xFF001A2B, new View.OnClickListener() {
            public void onClick(View v) {
                readBack.run();
                String t = title.getText().toString().trim();
                if (t.length() == 0) {
                    toast("Type a name");
                    return;
                }
                if ("cctv".equals(cat[0]) && wh[0].length() == 0) {
                    toast("Choose the warehouse for this CCTV");
                    return;
                }
                try {
                    long now = System.currentTimeMillis();
                    JSONObject e = new JSONObject();
                    e.put("id", old != null ? old.optString("id") : Long.toString(now, 36) + Integer.toString((int) (Math.random() * 1e6), 36));
                    e.put("cat", cat[0]);
                    e.put("wh", wh[0]);
                    e.put("title", t);
                    for (String f : spec(cat[0])) {
                        if (f.startsWith("#")) continue;
                        String key = f.split("\\|", -1)[0];
                        String val = vals.optString(key);
                        if (!isSecret(cat[0], key)) val = val.trim();
                        if (val.length() > 0) e.put(key, val);
                    }
                    e.put("created", old != null ? old.optLong("created", now) : now);
                    e.put("updated", now);
                    boolean newPass = old == null ? e.optString("pass").length() > 0 : !e.optString("pass").equals(old.optString("pass"));
                    long passAt = old != null ? old.optLong("passAt") : 0;
                    if (newPass) passAt = now;
                    if (passAt > 0) e.put("passAt", passAt);
                    JSONArray next = new JSONArray();
                    boolean put = false;
                    for (int i = 0; i < entries.length(); i++) {
                        JSONObject x = entries.optJSONObject(i);
                        if (x == null) continue;
                        if (old != null && x.optString("id").equals(old.optString("id"))) {
                            next.put(e);
                            put = true;
                        } else next.put(x);
                    }
                    if (!put) next.put(e);
                    JSONArray prev = entries;
                    entries = next;
                    if (!save()) {
                        entries = prev;
                        return;
                    }
                    toast("Saved");
                    viewScreen(e);
                } catch (Exception ex) {
                    alert("Not saved", String.valueOf(ex.getMessage()));
                }
            }
        });
    }

    private void drawPlacesLater(final Runnable[] paint) {
        h.post(new Runnable() {
            public void run() {
                paint[0].run();
            }
        });
    }

    // ------------------------------------------------------------------ warehouses & places

    interface NameDone {
        void done(String name);
    }

    private void askPlace(final String old, final NameDone cb) {
        final EditText e = input("e.g. Jahra warehouse", false);
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        e.setText(old);
        LinearLayout w = new LinearLayout(this);
        w.setPadding(dp(20), dp(8), dp(20), 0);
        w.addView(e, Ui.fill());
        new AlertDialog.Builder(this).setTitle(old.length() == 0 ? "New warehouse / place" : "Rename " + old).setView(w)
                .setPositiveButton("Save", new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int which) {
                        String n = e.getText().toString().trim();
                        if (n.length() == 0 || n.equals(old)) return;
                        for (int i = 0; i < places.length(); i++) {
                            if (places.optString(i).equalsIgnoreCase(n)) {
                                toast(n + " is already in the list");
                                return;
                            }
                        }
                        try {
                            JSONArray pl = new JSONArray(), en = new JSONArray(entries.toString());
                            boolean done = false;
                            for (int i = 0; i < places.length(); i++) {
                                if (old.length() > 0 && places.optString(i).equals(old)) {
                                    pl.put(n);
                                    done = true;
                                } else pl.put(places.optString(i));
                            }
                            if (!done) pl.put(n);
                            if (old.length() > 0) for (int i = 0; i < en.length(); i++) {
                                JSONObject x = en.getJSONObject(i);
                                if (old.equals(x.optString("wh"))) x.put("wh", n);
                            }
                            JSONArray p0 = places, e0 = entries;
                            places = pl;
                            entries = en;
                            if (!save()) {
                                places = p0;
                                entries = e0;
                                return;
                            }
                            cb.done(n);
                        } catch (Exception ex) {
                            alert("Not saved", String.valueOf(ex.getMessage()));
                        }
                    }
                }).setNegativeButton("Cancel", null).show();
    }

    private int usedBy(String place) {
        int n = 0;
        for (int i = 0; i < entries.length(); i++) if (place.equals(entries.optJSONObject(i).optString("wh"))) n++;
        return n;
    }

    private void placesScreen() {
        LinearLayout col = page(null);
        col.addView(link("‹ Back", Ui.ACCENT, new View.OnClickListener() {
            public void onClick(View v) {
                listScreen();
            }
        }), Ui.wrap());
        col.addView(Ui.bold(this, "📍 Warehouses & places", 22, Ui.FG));
        note(col, "Add every warehouse – as many as you need. Each CCTV login belongs to one.", Ui.MUTED);
        btn(col, "＋ Add a warehouse / place", Ui.ACCENT, 0xFF001A2B, new View.OnClickListener() {
            public void onClick(View v) {
                askPlace("", new NameDone() {
                    public void done(String n) {
                        placesScreen();
                    }
                });
            }
        });
        for (int i = 0; i < places.length(); i++) {
            final String pl = places.optString(i);
            int n = usedBy(pl), cams = 0;
            for (int j = 0; j < entries.length(); j++) {
                JSONObject x = entries.optJSONObject(j);
                if (pl.equals(x.optString("wh")) && "cctv".equals(x.optString("cat"))) cams++;
            }
            LinearLayout r = Ui.row(this);
            r.setPadding(dp(14), dp(8), dp(4), dp(8));
            r.setBackground(Ui.round(this, Ui.BG, 12));
            LinearLayout tx = new LinearLayout(this);
            tx.setOrientation(LinearLayout.VERTICAL);
            tx.addView(Ui.bold(this, "📍 " + pl, 16, Ui.FG));
            tx.addView(Ui.text(this, n + " logins · " + cams + " CCTV", 13, Ui.MUTED));
            r.addView(tx, Ui.weight());
            r.addView(link("Rename", Ui.ACCENT, new View.OnClickListener() {
                public void onClick(View v) {
                    askPlace(pl, new NameDone() {
                        public void done(String x) {
                            placesScreen();
                        }
                    });
                }
            }));
            final int used = n;
            r.addView(link("Remove", Ui.DANGER, new View.OnClickListener() {
                public void onClick(View v) {
                    if (used > 0) {
                        alert("Can't remove " + pl, used + " logins belong to it. Move or delete them first.");
                        return;
                    }
                    JSONArray pl2 = new JSONArray();
                    for (int k = 0; k < places.length(); k++) if (!places.optString(k).equals(pl)) pl2.put(places.optString(k));
                    JSONArray p0 = places;
                    places = pl2;
                    if (save()) placesScreen();
                    else places = p0;
                }
            }));
            col.addView(r, Ui.margins(Ui.fill(), this, 0, 10, 0, 0));
        }
    }

    // ------------------------------------------------------------------ PDF register

    private final java.util.Set<String> picked = new java.util.HashSet<>();
    private String pdfCat = "all", pdfWh = "all";
    private boolean pdfSecrets;
    private byte[] pendingPdf;

    static void sortEntries(List<JSONObject> list) {
        final List<String> order = new ArrayList<>();
        for (String[] c : CATS) order.add(c[0]);
        Collections.sort(list, new Comparator<JSONObject>() {
            public int compare(JSONObject a, JSONObject b) {
                int c = order.indexOf(catOf(a.optString("cat"))[0]) - order.indexOf(catOf(b.optString("cat"))[0]);
                if (c != 0) return c;
                c = a.optString("wh").compareToIgnoreCase(b.optString("wh"));
                if (c != 0) return c;
                return a.optString("title").compareToIgnoreCase(b.optString("title"));
            }
        });
    }

    private List<JSONObject> all() {
        List<JSONObject> l = new ArrayList<>();
        for (int i = 0; i < entries.length(); i++) if (entries.optJSONObject(i) != null) l.add(entries.optJSONObject(i));
        sortEntries(l);
        return l;
    }

    private boolean pdfShows(JSONObject e) {
        return ("all".equals(pdfCat) || pdfCat.equals(catOf(e.optString("cat"))[0])) && ("all".equals(pdfWh) || pdfWh.equals(e.optString("wh")));
    }

    private void pdfStart(JSONObject only) {
        picked.clear();
        pdfCat = "all";
        pdfWh = "all";
        pdfSecrets = false;
        for (JSONObject e : all()) if (only == null || only.optString("id").equals(e.optString("id"))) picked.add(e.optString("id"));
        pdfScreen();
    }

    private void pdfScreen() {
        if (dek == null) {
            lockScreen(false);
            return;
        }
        LinearLayout col = page(null);
        col.addView(link("‹ Back", Ui.ACCENT, new View.OnClickListener() {
            public void onClick(View v) {
                listScreen();
            }
        }), Ui.wrap());
        col.addView(Ui.bold(this, "📄 PDF – credentials register", 22, Ui.FG));
        note(col, "Choose the logins for the PDF, then save it or share it.", Ui.MUTED);

        label(col, "Kind");
        HorizontalScrollView hs = new HorizontalScrollView(this);
        hs.setHorizontalScrollBarEnabled(false);
        LinearLayout chips = Ui.row(this);
        hs.addView(chips);
        pdfChip(chips, true, "all", "All");
        for (String[] c : CATS) if (count(c[0]) > 0) pdfChip(chips, true, c[0], c[1] + " " + c[2]);
        col.addView(hs, Ui.fill());
        List<String> used = new ArrayList<>();
        for (JSONObject e : all()) if (e.optString("wh").length() > 0 && !used.contains(e.optString("wh"))) used.add(e.optString("wh"));
        Collections.sort(used, String.CASE_INSENSITIVE_ORDER);
        if (!used.isEmpty()) {
            label(col, "Warehouse / place");
            HorizontalScrollView hs2 = new HorizontalScrollView(this);
            hs2.setHorizontalScrollBarEnabled(false);
            LinearLayout chips2 = Ui.row(this);
            hs2.addView(chips2);
            pdfChip(chips2, false, "all", "All");
            for (String w : used) pdfChip(chips2, false, w, "📍 " + w);
            col.addView(hs2, Ui.fill());
        }

        final List<JSONObject> shown = new ArrayList<>();
        for (JSONObject e : all()) if (pdfShows(e)) shown.add(e);
        LinearLayout tr = Ui.row(this);
        tr.addView(Ui.bold(this, picked.size() + " chosen", 15, Ui.FG), Ui.weight());
        tr.addView(link("Tick all shown", Ui.ACCENT, new View.OnClickListener() {
            public void onClick(View v) {
                for (JSONObject e : shown) picked.add(e.optString("id"));
                pdfScreen();
            }
        }));
        tr.addView(link("Untick all", Ui.MUTED, new View.OnClickListener() {
            public void onClick(View v) {
                picked.clear();
                pdfScreen();
            }
        }));
        col.addView(tr, Ui.margins(Ui.fill(), this, 0, 14, 0, 4));
        for (final JSONObject e : shown) {
            final CheckBox cb = new CheckBox(this);
            String[] c = catOf(e.optString("cat"));
            cb.setText(c[1] + "  " + e.optString("title") + (e.optString("wh").length() > 0 ? "  ·  " + e.optString("wh") : ""));
            cb.setTextColor(Ui.FG);
            cb.setTextSize(15);
            cb.setChecked(picked.contains(e.optString("id")));
            cb.setOnCheckedChangeListener(new android.widget.CompoundButton.OnCheckedChangeListener() {
                public void onCheckedChanged(android.widget.CompoundButton b, boolean on) {
                    if (on) picked.add(e.optString("id"));
                    else picked.remove(e.optString("id"));
                }
            });
            col.addView(cb, Ui.fill());
        }
        if (shown.isEmpty()) note(col, "Nothing here.", Ui.MUTED);

        final android.widget.Switch sw = new android.widget.Switch(this);
        sw.setText("Show passwords and codes in the PDF");
        sw.setTextColor(Ui.FG);
        sw.setTextSize(15);
        sw.setChecked(pdfSecrets);
        sw.setPadding(0, dp(14), 0, dp(6));
        col.addView(sw, Ui.fill());
        final TextView warn = box(col, "", Ui.WARN, 0xFF2A2112);
        final Runnable w = new Runnable() {
            public void run() {
                warn.setText(pdfSecrets ? "⚠ Passwords will be readable in the PDF. You'll be asked for the master password. Keep it only in the Handover box – don't send it on WhatsApp groups."
                        : "Passwords and codes are shown as “hidden”. Everything else (users, IPs, ports…) is in the PDF.");
                warn.setTextColor(pdfSecrets ? Ui.DANGER : Ui.MUTED);
            }
        };
        w.run();
        sw.setOnCheckedChangeListener(new android.widget.CompoundButton.OnCheckedChangeListener() {
            public void onCheckedChanged(android.widget.CompoundButton b, boolean on) {
                pdfSecrets = on;
                w.run();
            }
        });
        LinearLayout br = Ui.row(this);
        TextView save = Ui.button(this, "⬇ Save PDF", Ui.ACCENT, 0xFF001A2B);
        save.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                pdfGo(false);
            }
        });
        br.addView(save, Ui.weight());
        TextView share = Ui.button(this, "↗ Share PDF", Ui.BAR, Ui.FG);
        share.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                pdfGo(true);
            }
        });
        br.addView(share, Ui.margins(Ui.weight(), this, 8, 0, 0, 0));
        col.addView(br, Ui.margins(Ui.fill(), this, 0, 14, 0, 0));
    }

    private void pdfChip(LinearLayout chips, final boolean kind, final String val, String text) {
        TextView c = Ui.chip(this, text);
        Ui.select(this, c, val.equals(kind ? pdfCat : pdfWh), kind ? Ui.ACCENT : Ui.WARN);
        c.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                if (kind) pdfCat = val;
                else pdfWh = val;
                pdfScreen();
            }
        });
        chips.addView(c, Ui.margins(Ui.wrap(), this, 0, 0, 8, 0));
    }

    private void pdfGo(final boolean share) {
        final List<JSONObject> list = new ArrayList<>();
        for (JSONObject e : all()) if (picked.contains(e.optString("id"))) list.add(e);
        if (list.isEmpty()) {
            toast("Tick at least one login");
            return;
        }
        if (!pdfSecrets) {
            pdfMake(list, false, share);
            return;
        }
        final EditText p = input("Master password / PIN", true);
        LinearLayout wr = new LinearLayout(this);
        wr.setPadding(dp(20), dp(8), dp(20), 0);
        wr.addView(p, Ui.fill());
        new AlertDialog.Builder(this).setTitle("PDF with passwords").setMessage("Type your master password to confirm.").setView(wr)
                .setPositiveButton("Make PDF", new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int which) {
                        final char[] pw = p.getText().toString().toCharArray();
                        final byte[] key = dek;
                        background("Checking…", new Work() {
                            public Object run() throws Exception {
                                byte[] k = VaultCrypto.unlock(vf, pw);
                                return k != null && Arrays.equals(k, key);
                            }
                        }, new Done() {
                            public void done(Object r, Exception e) {
                                Arrays.fill(pw, '\0');
                                if (dek == null) {
                                    lockScreen(false);
                                    return;
                                }
                                if (!Boolean.TRUE.equals(r)) {
                                    pdfScreen();
                                    toast("Wrong master password");
                                    return;
                                }
                                pdfMake(list, true, share);
                            }
                        });
                    }
                }).setNegativeButton("Cancel", null).show();
    }

    static class AndroidPen implements VaultPdf.Pen {
        final android.graphics.pdf.PdfDocument doc = new android.graphics.pdf.PdfDocument();
        private android.graphics.pdf.PdfDocument.Page cur;
        private android.graphics.Canvas c;
        private int n;
        private final android.graphics.Paint pt = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Typeface reg = android.graphics.Typeface.create(android.graphics.Typeface.SANS_SERIF, android.graphics.Typeface.NORMAL),
                bold = android.graphics.Typeface.create(android.graphics.Typeface.SANS_SERIF, android.graphics.Typeface.BOLD);

        public void page() {
            if (cur != null) doc.finishPage(cur);
            cur = doc.startPage(new android.graphics.pdf.PdfDocument.PageInfo.Builder(595, 842, ++n).create());
            c = cur.getCanvas();
        }

        public void rect(float x, float y, float w, float h, int argb) {
            pt.setStyle(android.graphics.Paint.Style.FILL);
            pt.setColor(argb);
            c.drawRect(x, y, x + w, y + h, pt);
        }

        private void font(float size, boolean b) {
            pt.setTypeface(b ? bold : reg);
            pt.setTextSize(size);
        }

        public void text(String s, float x, float y, float size, boolean b, int argb) {
            font(size, b);
            pt.setColor(argb);
            c.drawText(s, x, y, pt);
        }

        public float width(String s, float size, boolean b) {
            font(size, b);
            return pt.measureText(s);
        }

        public void end() {
            if (cur != null) doc.finishPage(cur);
            cur = null;
        }
    }

    private void pdfMake(final List<JSONObject> list, final boolean secrets, final boolean share) {
        final String name = "Credentials-register-" + new SimpleDateFormat("yyyy-MM-dd-HHmm", Locale.ENGLISH).format(new Date()) + ".pdf";
        background("Making the PDF…", new Work() {
            public Object run() throws Exception {
                AndroidPen pen = new AndroidPen();
                try {
                    VaultPdf.build(pen, list, secrets, "EZ Storage", "");
                    ByteArrayOutputStream b = new ByteArrayOutputStream();
                    pen.doc.writeTo(b);
                    return b.toByteArray();
                } finally {
                    pen.doc.close();
                }
            }
        }, new Done() {
            public void done(Object r, Exception e) {
                if (dek == null) {
                    lockScreen(false);
                    return;
                }
                pdfScreen();
                if (e != null) {
                    alert("PDF not made", String.valueOf(e.getMessage()));
                    return;
                }
                byte[] pdf = (byte[]) r;
                if (share) {
                    try {
                        cleanShare(0);
                        File f = new File(VaultFiles.dir(VaultActivity.this), name);
                        FileOutputStream o = new FileOutputStream(f);
                        o.write(pdf);
                        o.close();
                        Arrays.fill(pdf, (byte) 0);
                        Uri u = Uri.parse("content://" + VaultFiles.AUTH + "/" + name);
                        Intent i = new Intent(Intent.ACTION_SEND).setType("application/pdf").putExtra(Intent.EXTRA_STREAM, u)
                                .putExtra(Intent.EXTRA_SUBJECT, "Credentials register").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        i.setClipData(ClipData.newRawUri("", u));
                        h.postDelayed(new Runnable() {
                            public void run() {
                                cleanShare(SHARE_KEEP_MS);
                            }
                        }, SHARE_KEEP_MS + 1000);
                        startActivity(Intent.createChooser(i, "Share the PDF"));
                    } catch (Exception ex) {
                        alert("Not shared", String.valueOf(ex.getMessage()));
                    }
                } else {
                    pendingPdf = pdf;
                    pickStarted = System.currentTimeMillis();
                    Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("application/pdf").putExtra(Intent.EXTRA_TITLE, name);
                    try {
                        startActivityForResult(i, REQ_PDF);
                    } catch (Exception ex) {
                        pickStarted = 0;
                        pendingPdf = null;
                        toast("No file app on this phone");
                    }
                }
            }
        });
    }

    /** Deletes shared PDFs older than keepMs (0 = all of them). */
    private void cleanShare(long keepMs) {
        File[] fs = VaultFiles.dir(this).listFiles();
        if (fs == null) return;
        long now = System.currentTimeMillis();
        for (File f : fs) if (keepMs == 0 || now - f.lastModified() >= keepMs) f.delete();
    }

    // ------------------------------------------------------------------ saving

    private JSONObject data() throws Exception {
        return new JSONObject().put("entries", entries).put("places", places);
    }

    private boolean save() {
        try {
            VaultCrypto.writeData(vf, dek, data());
        } catch (Exception e) {
            alert("Not saved", String.valueOf(e.getMessage()));
            return false;
        }
        if (!saveFile()) return false;
        sp.edit().putLong("changedAt", System.currentTimeMillis()).apply();
        return true;
    }

    /** Writes a new copy first, then swaps it in, so a crash never leaves half a file. */
    private boolean saveFile() {
        File f = file(), tmp = new File(f.getPath() + ".new");
        try {
            FileOutputStream o = new FileOutputStream(tmp);
            o.write(vf.toString().getBytes(StandardCharsets.UTF_8));
            o.getFD().sync();
            o.close();
            if (!tmp.renameTo(f)) throw new Exception("couldn't replace the file");
            return true;
        } catch (Exception e) {
            tmp.delete();
            alert("Not saved", "Couldn't write the vault: " + e.getMessage());
            return false;
        }
    }

    private static String readFile(File f) throws Exception {
        InputStream in = new java.io.FileInputStream(f);
        try {
            return readAll(in, 20 << 20);
        } finally {
            in.close();
        }
    }

    private static String readAll(InputStream in, int max) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) {
            b.write(buf, 0, n);
            if (b.size() > max) throw new Exception("file too big");
        }
        return new String(b.toByteArray(), StandardCharsets.UTF_8);
    }

    private static String day(long ms) {
        return ms == 0 ? "-" : new SimpleDateFormat("d MMM yyyy, HH:mm", Locale.ENGLISH).format(new Date(ms));
    }

    // ------------------------------------------------------------------ master password

    private void changePw() {
        LinearLayout w = new LinearLayout(this);
        w.setOrientation(LinearLayout.VERTICAL);
        w.setPadding(dp(20), dp(8), dp(20), 0);
        final EditText cur = input("Current master password", true);
        final EditText n1 = input("New master password (6+)", true);
        final EditText n2 = input("New one again", true);
        w.addView(cur, Ui.fill());
        w.addView(n1, Ui.margins(Ui.fill(), this, 0, 8, 0, 0));
        w.addView(n2, Ui.margins(Ui.fill(), this, 0, 8, 0, 0));
        new AlertDialog.Builder(this).setTitle("Change master password").setView(w)
                .setPositiveButton("Change", new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int which) {
                        final char[] c = cur.getText().toString().toCharArray();
                        final String a = n1.getText().toString();
                        if (a.length() < 6 || !a.equals(n2.getText().toString())) {
                            toast(a.length() < 6 ? "At least 6 characters" : "The new ones don't match");
                            return;
                        }
                        final char[] np = a.toCharArray();
                        final byte[] key = dek;
                        background("Changing…", new Work() {
                            public Object run() throws Exception {
                                byte[] k = VaultCrypto.unlock(vf, c);
                                if (k == null || !Arrays.equals(k, key)) return Boolean.FALSE;
                                JSONObject copy = new JSONObject(vf.toString());
                                VaultCrypto.rewrap(copy, key, np);
                                return copy;
                            }
                        }, new Done() {
                            public void done(Object r, Exception e) {
                                Arrays.fill(c, '\0');
                                Arrays.fill(np, '\0');
                                if (dek == null) {
                                    lockScreen(false);
                                    return;
                                }
                                if (e != null || r == Boolean.FALSE) {
                                    listScreen();
                                    toast(e != null ? "Not changed: " + e.getMessage() : "The current master password is wrong");
                                    return;
                                }
                                JSONObject old = vf;
                                vf = (JSONObject) r;
                                if (saveFile()) {
                                    listScreen();
                                    alert("Changed", "Use the new master password from now on. Write it down for the Handover box.\n\nOld backup files still open with the password you gave them.");
                                } else {
                                    vf = old;
                                    listScreen();
                                }
                            }
                        });
                    }
                }).setNegativeButton("Cancel", null).show();
    }

    // ------------------------------------------------------------------ backup / restore

    private void backupAsk() {
        LinearLayout w = new LinearLayout(this);
        w.setOrientation(LinearLayout.VERTICAL);
        w.setPadding(dp(20), dp(8), dp(20), 0);
        final EditText p1 = input("Backup password (6+)", true);
        final EditText p2 = input("Type it again", true);
        w.addView(p1, Ui.fill());
        w.addView(p2, Ui.margins(Ui.fill(), this, 0, 8, 0, 0));
        new AlertDialog.Builder(this).setTitle("💾 Backup file")
                .setMessage("The file is encrypted. It opens only with this backup password – you can use your master password. Keep the file on a USB in the Handover box.")
                .setView(w)
                .setPositiveButton("Choose where to save", new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int which) {
                        String a = p1.getText().toString();
                        if (a.length() < 6 || !a.equals(p2.getText().toString())) {
                            toast(a.length() < 6 ? "At least 6 characters" : "The two don't match");
                            return;
                        }
                        pendingPw = a.toCharArray();
                        pickStarted = System.currentTimeMillis();
                        String name = "EZ-Vault-backup-" + new SimpleDateFormat("yyyy-MM-dd", Locale.ENGLISH).format(new Date()) + ".ezvault";
                        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                                .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE, name);
                        try {
                            startActivityForResult(i, REQ_SAVE);
                        } catch (Exception e) {
                            pickStarted = 0;
                            Arrays.fill(pendingPw, '\0');
                            pendingPw = null;
                            toast("No file app on this phone");
                        }
                    }
                }).setNegativeButton("Cancel", null).show();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        boolean late = pickStarted != 0 && System.currentTimeMillis() - pickStarted > PICK_MS;
        pickStarted = 0;
        lastTouch = System.currentTimeMillis();
        final Uri uri = res == RESULT_OK && data != null ? data.getData() : null;
        if (late || dek == null) {
            lock();
            return;
        }
        if (req == REQ_PDF) {
            final byte[] pdf = pendingPdf;
            pendingPdf = null;
            if (uri == null || pdf == null) return;
            try {
                OutputStream o = getContentResolver().openOutputStream(uri, "wt");
                if (o == null) throw new Exception("can't write there");
                o.write(pdf);
                o.close();
                toast("✅ PDF saved");
            } catch (Exception e) {
                alert("PDF not saved", String.valueOf(e.getMessage()));
            } finally {
                Arrays.fill(pdf, (byte) 0);
            }
            return;
        }
        if (req == REQ_SAVE) {
            final char[] pw = pendingPw;
            pendingPw = null;
            if (uri == null || pw == null) {
                if (pw != null) Arrays.fill(pw, '\0');
                return;
            }
            final JSONObject list;
            try {
                list = new JSONObject(data().toString());
            } catch (Exception e) {
                Arrays.fill(pw, '\0');
                alert("Backup not made", String.valueOf(e.getMessage()));
                return;
            }
            background("Making the backup…", new Work() {
                public Object run() throws Exception {
                    String text = VaultCrypto.backup(list, pw);
                    if (VaultCrypto.restore(text, pw) == null) throw new Exception("check failed");
                    OutputStream o = getContentResolver().openOutputStream(uri, "wt");
                    if (o == null) throw new Exception("can't write there");
                    o.write(text.getBytes(StandardCharsets.UTF_8));
                    o.close();
                    return list.getJSONArray("entries").length();
                }
            }, new Done() {
                public void done(Object r, Exception e) {
                    Arrays.fill(pw, '\0');
                    if (dek == null) {
                        lockScreen(false);
                        return;
                    }
                    if (e == null) sp.edit().putLong("lastBackup", System.currentTimeMillis()).apply();
                    listScreen();
                    if (e != null) alert("Backup not made", String.valueOf(e.getMessage()));
                    else alert("✅ Backup saved", r + " logins in the file. Copy it to a USB for the Handover box and write the backup password down.");
                }
            });
        } else if (req == REQ_OPEN && uri != null) {
            final String text;
            try {
                InputStream in = getContentResolver().openInputStream(uri);
                text = readAll(in, 20 << 20);
                in.close();
            } catch (Exception e) {
                alert("Can't read the file", String.valueOf(e.getMessage()));
                return;
            }
            if (!VaultCrypto.isBackup(text)) {
                alert("Not a vault backup", "Choose a file that ends with .ezvault, made with “Make a backup file”.");
                return;
            }
            restoreAsk(text);
        }
    }

    private void restoreAsk(final String text) {
        final EditText p = input("Backup password", true);
        LinearLayout w = new LinearLayout(this);
        w.setPadding(dp(20), dp(8), dp(20), 0);
        w.addView(p, Ui.fill());
        new AlertDialog.Builder(this).setTitle("📥 Restore").setMessage("Type the password of this backup file.").setView(w)
                .setPositiveButton("Open", new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int which) {
                        final char[] pw = p.getText().toString().toCharArray();
                        background("Reading the backup…", new Work() {
                            public Object run() throws Exception {
                                return VaultCrypto.restore(text, pw);
                            }
                        }, new Done() {
                            public void done(Object r, Exception e) {
                                Arrays.fill(pw, '\0');
                                if (dek == null) {
                                    lockScreen(false);
                                    return;
                                }
                                listScreen();
                                if (e != null) {
                                    alert("Can't restore", String.valueOf(e.getMessage()));
                                    return;
                                }
                                if (r == null) {
                                    toast("Wrong backup password");
                                    return;
                                }
                                restoreChoose((JSONObject) r);
                            }
                        });
                    }
                }).setNegativeButton("Cancel", null).show();
    }

    private void restoreChoose(final JSONObject from) {
        final int nb = from.optJSONArray("entries").length();
        new AlertDialog.Builder(this).setTitle("Backup has " + nb + " logins")
                .setMessage("Add them to the " + entries.length() + " on this phone (the newer copy of the same login is kept), or replace everything?")
                .setPositiveButton("Add to my vault", new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int w) {
                        try {
                            JSONObject next = new JSONObject(data().toString());
                            int[] n = VaultCrypto.mergeData(next, from);
                            JSONArray e0 = entries, p0 = places;
                            entries = next.getJSONArray("entries");
                            places = next.getJSONArray("places");
                            if (!save()) {
                                entries = e0;
                                places = p0;
                                return;
                            }
                            listScreen();
                            alert("✅ Restored", n[0] + " added, " + n[1] + " updated.");
                        } catch (Exception e) {
                            alert("Can't restore", String.valueOf(e.getMessage()));
                        }
                    }
                })
                .setNeutralButton("Replace everything", new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int w) {
                        new AlertDialog.Builder(VaultActivity.this).setMessage("Delete the " + entries.length() + " logins on this phone and use only the " + nb + " from the backup?")
                                .setPositiveButton("Replace", new DialogInterface.OnClickListener() {
                                    public void onClick(DialogInterface d2, int w2) {
                                        JSONArray e0 = entries, p0 = places;
                                        entries = from.optJSONArray("entries");
                                        places = from.optJSONArray("places");
                                        if (places.length() == 0) for (String pl : PLACES) places.put(pl);
                                        if (!save()) {
                                            entries = e0;
                                            places = p0;
                                            return;
                                        }
                                        listScreen();
                                        toast("Replaced");
                                    }
                                }).setNegativeButton("Cancel", null).show();
                    }
                })
                .setNegativeButton("Cancel", null).show();
    }

    // ------------------------------------------------------------------ fingerprint

    private boolean bioReady() {
        if (Build.VERSION.SDK_INT < 29) return false;
        try {
            BiometricManager bm = (BiometricManager) getSystemService(BIOMETRIC_SERVICE);
            if (bm == null) return false;
            int r = Build.VERSION.SDK_INT >= 30 ? bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) : bm.canAuthenticate();
            return r == BiometricManager.BIOMETRIC_SUCCESS;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean bioOn() {
        return vf != null && vf.has("bio") && Build.VERSION.SDK_INT >= 29;
    }

    private SecretKey bioKey(boolean make) throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!make && ks.containsAlias(BIO_KEY)) return (SecretKey) ks.getKey(BIO_KEY, null);
        if (!make) return null;
        if (ks.containsAlias(BIO_KEY)) ks.deleteEntry(BIO_KEY);
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(BIO_KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setUserAuthenticationRequired(true)
                .setInvalidatedByBiometricEnrollment(true);
        if (Build.VERSION.SDK_INT >= 30) b.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(b.build());
        return kg.generateKey();
    }

    private void bioDeleteKey() {
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            if (ks.containsAlias(BIO_KEY)) ks.deleteEntry(BIO_KEY);
        } catch (Exception ignored) {
        }
    }

    private void bioOff() {
        vf.remove("bio");
        saveFile();
        bioDeleteKey();
    }

    interface CipherDone {
        void done(Cipher c);
    }

    private void bioPrompt(String title, Cipher c, final CipherDone ok) {
        BiometricPrompt.Builder b = new BiometricPrompt.Builder(this).setTitle(title)
                .setSubtitle("Password Vault")
                .setNegativeButton("Use master password", getMainExecutor(), new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int w) {
                    }
                });
        if (Build.VERSION.SDK_INT >= 29) b.setConfirmationRequired(false);
        b.build().authenticate(new BiometricPrompt.CryptoObject(c), new CancellationSignal(), getMainExecutor(),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) {
                        ok.done(r.getCryptoObject().getCipher());
                    }

                    @Override
                    public void onAuthenticationError(int code, CharSequence msg) {
                        if (code != BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED && code != BiometricPrompt.BIOMETRIC_ERROR_CANCELED
                                && code != BiometricPrompt.BIOMETRIC_ERROR_NEGATIVE_BUTTON) toast(String.valueOf(msg));
                    }
                });
    }

    private void bioEnable() {
        if (dek == null) return;
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, bioKey(true));
            bioPrompt("Confirm your fingerprint", c, new CipherDone() {
                public void done(Cipher c) {
                    if (dek == null) return;
                    try {
                        byte[] ct = c.doFinal(dek);
                        JSONObject bio = new JSONObject();
                        bio.put("iv", VaultCrypto.b64(c.getIV()));
                        bio.put("ct", VaultCrypto.b64(ct));
                        vf.put("bio", bio);
                        if (saveFile()) toast("Fingerprint is ON");
                        listScreen();
                    } catch (Exception e) {
                        alert("Fingerprint not turned on", String.valueOf(e.getMessage()));
                    }
                }
            });
        } catch (Exception e) {
            alert("Fingerprint not turned on", String.valueOf(e.getMessage()));
        }
    }

    private void bioUnlock() {
        if (sp.getLong("lockUntil", 0) > System.currentTimeMillis()) {
            toast("Too many wrong tries – wait");
            return;
        }
        try {
            SecretKey k = bioKey(false);
            if (k == null) throw new KeyPermanentlyInvalidatedException();
            final JSONObject bio = vf.getJSONObject("bio");
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(128, VaultCrypto.unb64(bio.getString("iv"))));
            bioPrompt("Open Password Vault", c, new CipherDone() {
                public void done(Cipher c) {
                    try {
                        opened(c.doFinal(VaultCrypto.unb64(bio.getString("ct"))));
                    } catch (Exception e) {
                        toast("Fingerprint didn't open it – use the master password");
                    }
                }
            });
        } catch (KeyPermanentlyInvalidatedException e) {
            bioOff();
            lockScreen(false);
            alert("Fingerprint turned off", "The fingerprints on this phone changed, so for safety the fingerprint was turned off. Open with the master password, then turn it on again.");
        } catch (Exception e) {
            toast("Fingerprint not available – use the master password");
        }
    }
}
