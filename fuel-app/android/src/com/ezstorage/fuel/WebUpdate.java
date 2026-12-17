package com.ezstorage.fuel;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;

/**
 * Online updates of the web app without a new APK. The app's pages are served from the APK's assets; this class
 * downloads newer copies of the files that changed (listed with their SHA-256 in update.json on the website) into
 * files/webnew, checks every file, and only then makes them the files the app uses (files/web). The page address
 * stays https://appassets.androidplatform.net/web/, so sign-in and saved data are kept. A new APK clears the
 * downloaded files (they would be older than the APK's own).
 */
public class WebUpdate {
    private static final String PREFS = "webupdate";

    /** Reads a file packed in the APK (replaceable in tests on a normal computer). */
    interface Assets {
        InputStream open(String path) throws Exception;
    }

    static Assets assets;

    private static InputStream asset(Context c, String path) throws Exception {
        return assets != null ? assets.open(path) : c.getAssets().open(path);
    }

    static File dir(Context c) {
        return new File(c.getFilesDir(), "web");
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Called when the app starts: a newly installed APK brings its own files, so earlier downloads are dropped. */
    static void onStart(Context c) {
        int apk = 0;
        try {
            apk = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionCode;
        } catch (Exception ignored) {
        }
        SharedPreferences p = prefs(c);
        if (p.getInt("apk", -1) != apk) {
            delete(dir(c));
            p.edit().clear().putInt("apk", apk).apply();
        }
    }

    /** The downloaded copy of a web file ("web/app.js"), or null to use the APK's own. */
    static File file(Context c, String assetPath) {
        if (!assetPath.startsWith("web/")) return null;
        File f = new File(dir(c), assetPath.substring(4));
        return f.isFile() && prefs(c).getString("hashes", null) != null ? f : null;
    }

    /** The version of the app files in use (downloaded, or the APK's own). */
    static String version(Context c) {
        String v = prefs(c).getString("version", "");
        return v.isEmpty() ? apkVersion(c) : v;
    }

    /**
     * Checks the website and downloads what changed. Returns the new version when files were updated, null when
     * there was nothing to do. Runs on a background thread.
     */
    static synchronized String check(Context c, String base) throws Exception { // 10.4: never two downloads at once (they mixed the app files)
        if (!base.endsWith("/")) base += "/";
        if (!base.startsWith("https://") && !base.startsWith("http://127.0.0.1")) return null; // https only (127.0.0.1 for tests)
        prefs(c).edit().putLong("checked", System.currentTimeMillis()).apply();
        JSONObject remote = new JSONObject(new String(get(base + "update.json?t=" + System.currentTimeMillis()), "UTF-8"));
        String version = remote.optString("version", "");
        JSONObject files = remote.getJSONObject("files");
        if (version.isEmpty() || version.equals(version(c))) return null;
        // what the app has now: downloaded files, or the APK's own list
        JSONObject have;
        String saved = prefs(c).getString("hashes", null);
        if (saved != null) have = new JSONObject(saved);
        else {
            try {
                have = new JSONObject(new String(readAll(asset(c, "web/update.json")), "UTF-8")).getJSONObject("files");
            } catch (Exception e) {
                have = new JSONObject();
            }
        }
        if (version.equals(apkVersion(c)) && saved == null) return null;
        List<String> need = new ArrayList<>();
        for (Iterator<String> it = files.keys(); it.hasNext(); ) {
            String path = it.next();
            if (path.contains("..") || path.startsWith("/")) continue;
            if (!files.getString(path).equals(have.optString(path, ""))) need.add(path);
        }
        File stage = new File(c.getFilesDir(), "webnew");
        delete(stage);
        // start from the files the app has now, then replace the changed ones
        File cur = dir(c);
        for (Iterator<String> it = files.keys(); it.hasNext(); ) {
            String path = it.next();
            if (need.contains(path) || path.contains("..")) continue;
            File src = new File(cur, path);
            byte[] data = src.isFile() && saved != null ? readAll(new FileInputStream(src)) : readAll(asset(c, "web/" + path));
            write(new File(stage, path), data);
        }
        for (String path : need) {
            byte[] data = get(base + path + "?v=" + files.getString(path).substring(0, 12));
            if (!sha(data).equals(files.getString(path))) throw new Exception("damaged download: " + path);
            write(new File(stage, path), data);
        }
        write(new File(stage, "update.json"), remote.toString().getBytes("UTF-8"));
        // all files are complete: swap them in
        File old = new File(c.getFilesDir(), "webold");
        delete(old);
        if (cur.exists() && !cur.renameTo(old)) delete(cur);
        if (!stage.renameTo(cur)) throw new Exception("couldn't save the update");
        delete(old);
        prefs(c).edit().putString("version", version).putString("hashes", files.toString()).apply();
        return version;
    }

    /** True if the last check was more than the given time ago. */
    static boolean due(Context c, long ms) {
        return System.currentTimeMillis() - prefs(c).getLong("checked", 0) > ms;
    }

    private static String apkVersion(Context c) {
        try {
            return new JSONObject(new String(readAll(asset(c, "web/update.json")), "UTF-8")).optString("version", "");
        } catch (Exception e) {
            return "";
        }
    }

    static byte[] get(String url) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(15000);
        h.setReadTimeout(30000);
        h.setUseCaches(false);
        int code = h.getResponseCode();
        if (code != 200) throw new Exception("HTTP " + code + " " + url);
        return readAll(h.getInputStream());
    }

    static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        in.close();
        return b.toByteArray();
    }

    static String sha(byte[] data) throws Exception {
        byte[] d = MessageDigest.getInstance("SHA-256").digest(data);
        StringBuilder s = new StringBuilder();
        for (byte x : d) s.append(String.format("%02x", x & 0xff));
        return s.toString();
    }

    private static void write(File f, byte[] data) throws Exception {
        f.getParentFile().mkdirs();
        FileOutputStream o = new FileOutputStream(f);
        o.write(data);
        o.close();
    }

    static void delete(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) delete(k);
        f.delete();
    }
}
