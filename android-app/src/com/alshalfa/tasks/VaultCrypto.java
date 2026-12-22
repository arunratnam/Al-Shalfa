package com.alshalfa.tasks;

import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Encryption for the Password Vault. No Android UI here, so it can be tested on a PC.
 *
 * Vault file (JSON):
 *   v, kdf, iter, salt            – how the master password becomes a key (PBKDF2)
 *   pw   {iv, ct}                 – the random 256-bit data key, locked with the password key
 *   bio  {iv, ct}  (optional)     – the same data key, locked with a fingerprint key in the Android Keystore
 *   data {iv, ct}                 – the entries (JSON array), locked with the data key
 * Everything is AES-256-GCM, so any change to the file or a wrong password is detected.
 *
 * Backup file: {type: "ezvault-backup", v, kdf, iter, salt, iv, ct, n, at} – the entries locked
 * straight with a key from the backup password.
 */
public final class VaultCrypto {
    public static final String KDF256 = "PBKDF2WithHmacSHA256", KDF1 = "PBKDF2WithHmacSHA1";
    public static final int ITER256 = 210000, ITER1 = 400000;
    private static final SecureRandom RND = new SecureRandom();

    private VaultCrypto() {
    }

    public static byte[] random(int n) {
        byte[] b = new byte[n];
        RND.nextBytes(b);
        return b;
    }

    public static String b64(byte[] b) {
        return Base64.encodeToString(b, Base64.NO_WRAP);
    }

    public static byte[] unb64(String s) {
        return Base64.decode(s, Base64.NO_WRAP);
    }

    /** The best key function this phone has (SHA-256 needs Android 8). */
    public static String bestKdf() {
        try {
            SecretKeyFactory.getInstance(KDF256);
            return KDF256;
        } catch (Exception e) {
            return KDF1;
        }
    }

    public static int itersFor(String kdf) {
        return KDF256.equals(kdf) ? ITER256 : ITER1;
    }

    public static byte[] derive(char[] password, byte[] salt, String kdf, int iter) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(password, salt, iter, 256);
        try {
            return SecretKeyFactory.getInstance(kdf).generateSecret(spec).getEncoded();
        } finally {
            spec.clearPassword();
        }
    }

    public static JSONObject seal(byte[] key, byte[] plain) throws Exception {
        return seal(new SecretKeySpec(key, "AES"), plain);
    }

    public static JSONObject seal(SecretKey key, byte[] plain) throws Exception {
        byte[] iv = random(12);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, iv));
        JSONObject o = new JSONObject();
        o.put("iv", b64(iv));
        o.put("ct", b64(c.doFinal(plain)));
        return o;
    }

    /** Throws if the key is wrong or the data was changed. */
    public static byte[] open(byte[] key, JSONObject box) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, unb64(box.getString("iv"))));
        return c.doFinal(unb64(box.getString("ct")));
    }

    // ------------------------------------------------------------------ vault file

    /** A new vault with no entries. Returns {file, dataKey}. */
    public static Object[] create(char[] password) throws Exception {
        String kdf = bestKdf();
        int iter = itersFor(kdf);
        byte[] salt = random(16);
        byte[] kek = derive(password, salt, kdf, iter);
        byte[] dek = random(32);
        JSONObject f = new JSONObject();
        f.put("v", 1);
        f.put("kdf", kdf);
        f.put("iter", iter);
        f.put("salt", b64(salt));
        f.put("pw", seal(kek, dek));
        f.put("data", seal(dek, "{\"entries\":[],\"places\":[]}".getBytes(StandardCharsets.UTF_8)));
        Arrays.fill(kek, (byte) 0);
        return new Object[]{f, dek};
    }

    /** The data key, or null when the password is wrong. */
    public static byte[] unlock(JSONObject f, char[] password) throws Exception {
        byte[] kek = derive(password, unb64(f.getString("salt")), f.getString("kdf"), f.getInt("iter"));
        try {
            return open(kek, f.getJSONObject("pw"));
        } catch (javax.crypto.AEADBadTagException e) {
            return null;
        } finally {
            Arrays.fill(kek, (byte) 0);
        }
    }

    /** New master password: only the lock on the data key changes. */
    public static void rewrap(JSONObject f, byte[] dek, char[] newPassword) throws Exception {
        String kdf = bestKdf();
        int iter = itersFor(kdf);
        byte[] salt = random(16);
        byte[] kek = derive(newPassword, salt, kdf, iter);
        f.put("kdf", kdf);
        f.put("iter", iter);
        f.put("salt", b64(salt));
        f.put("pw", seal(kek, dek));
        Arrays.fill(kek, (byte) 0);
    }

    /** {entries: [...], places: [...]} – an older plain array of entries is read too. */
    public static JSONObject readData(JSONObject f, byte[] dek) throws Exception {
        return normal(new String(open(dek, f.getJSONObject("data")), StandardCharsets.UTF_8));
    }

    public static void writeData(JSONObject f, byte[] dek, JSONObject data) throws Exception {
        f.put("data", seal(dek, data.toString().getBytes(StandardCharsets.UTF_8)));
    }

    public static JSONArray readEntries(JSONObject f, byte[] dek) throws Exception {
        return readData(f, dek).getJSONArray("entries");
    }

    static JSONObject normal(String text) throws Exception {
        String t = text.trim();
        JSONObject o = t.startsWith("[") ? new JSONObject().put("entries", new JSONArray(t)) : new JSONObject(t);
        if (!o.has("entries")) o.put("entries", new JSONArray());
        if (!o.has("places")) o.put("places", new JSONArray());
        return o;
    }

    // ------------------------------------------------------------------ backup file

    public static String backup(JSONObject data, char[] password) throws Exception {
        String kdf = bestKdf();
        int iter = itersFor(kdf);
        byte[] salt = random(16);
        byte[] k = derive(password, salt, kdf, iter);
        JSONObject box = seal(k, data.toString().getBytes(StandardCharsets.UTF_8));
        Arrays.fill(k, (byte) 0);
        JSONObject o = new JSONObject();
        o.put("type", "ezvault-backup");
        o.put("v", 1);
        o.put("kdf", kdf);
        o.put("iter", iter);
        o.put("salt", b64(salt));
        o.put("iv", box.getString("iv"));
        o.put("ct", box.getString("ct"));
        o.put("n", data.getJSONArray("entries").length());
        o.put("at", System.currentTimeMillis());
        return o.toString();
    }

    public static boolean isBackup(String text) {
        try {
            return "ezvault-backup".equals(new JSONObject(text).optString("type"));
        } catch (Exception e) {
            return false;
        }
    }

    /** {entries, places}, or null when the password is wrong. Throws when the file is not a vault backup. */
    public static JSONObject restore(String text, char[] password) throws Exception {
        JSONObject o = new JSONObject(text);
        if (!"ezvault-backup".equals(o.optString("type"))) throw new IllegalArgumentException("not a backup");
        byte[] k = derive(password, unb64(o.getString("salt")), o.getString("kdf"), o.getInt("iter"));
        try {
            return normal(new String(open(k, o), StandardCharsets.UTF_8));
        } catch (javax.crypto.AEADBadTagException e) {
            return null;
        } finally {
            Arrays.fill(k, (byte) 0);
        }
    }

    /** Adds a backup to the vault data: entries as below, places that are missing. */
    public static int[] mergeData(JSONObject into, JSONObject from) throws Exception {
        JSONArray pl = into.getJSONArray("places"), fp = from.getJSONArray("places");
        for (int i = 0; i < fp.length(); i++) {
            boolean has = false;
            for (int j = 0; j < pl.length(); j++) if (pl.getString(j).equalsIgnoreCase(fp.getString(i))) has = true;
            if (!has) pl.put(fp.getString(i));
        }
        return merge(into.getJSONArray("entries"), from.getJSONArray("entries"));
    }

    /** Adds backup entries to the vault: new ones are added, the same entry keeps the newer copy. Returns {added, updated}. */
    public static int[] merge(JSONArray into, JSONArray from) throws Exception {
        int added = 0, updated = 0;
        for (int i = 0; i < from.length(); i++) {
            JSONObject b = from.getJSONObject(i);
            int at = -1;
            for (int j = 0; j < into.length(); j++) {
                if (into.getJSONObject(j).optString("id").equals(b.optString("id"))) {
                    at = j;
                    break;
                }
            }
            if (at < 0) {
                into.put(b);
                added++;
            } else if (b.optLong("updated") > into.getJSONObject(at).optLong("updated")) {
                into.put(at, b);
                updated++;
            }
        }
        return new int[]{added, updated};
    }

    // ------------------------------------------------------------------ password maker

    public static String generate(int len, boolean symbols) {
        String a = "ABCDEFGHJKLMNPQRSTUVWXYZ", l = "abcdefghijkmnopqrstuvwxyz", d = "23456789", s = "!@#$%&*?-_=+";
        String all = a + l + d + (symbols ? s : "");
        char[] out = new char[len];
        out[0] = a.charAt(RND.nextInt(a.length()));
        out[1] = l.charAt(RND.nextInt(l.length()));
        out[2] = d.charAt(RND.nextInt(d.length()));
        int start = 3;
        if (symbols) {
            out[3] = s.charAt(RND.nextInt(s.length()));
            start = 4;
        }
        for (int i = start; i < len; i++) out[i] = all.charAt(RND.nextInt(all.length()));
        for (int i = len - 1; i > 0; i--) {
            int j = RND.nextInt(i + 1);
            char t = out[i];
            out[i] = out[j];
            out[j] = t;
        }
        return new String(out);
    }
}
