package com.ezstorage.fuel;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import android.content.pm.PackageManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Hosts the staff web app (bundled in assets/web) in a WebView.
 * The files are served from https://appassets.androidplatform.net/ so storage and sign-in work normally.
 */
public class MainActivity extends Activity {

    static final String HOST = "appassets.androidplatform.net";
    static final String START = "https://" + HOST + "/web/index.html";
    private static final int REQ_FILE = 1;
    private static final int REQ_LOCATION = 2;
    private static final int REQ_NOTIFY = 3;
    private static final int REQ_CAMERA = 4;
    private static final int REQ_SPEECH = 6;
    private android.speech.tts.TextToSpeech tts;
    private boolean ttsReady;
    private String[] ttsWait;
    private static final int REQ_FILE_CAMERA = 5;
    private boolean fileCapture;
    /** 8.9.222: the page also takes PDF / Excel here, so the picker must show every file, not only pictures */
    private boolean fileDocs;
    private PermissionRequest camRequest;
    private String geoOrigin;
    private GeolocationPermissions.Callback geoCallback;

    private WebView web;
    private ValueCallback<Uri[]> pendingFiles;
    private Uri cameraUri;
    private Object backCallback;   // OnBackInvokedCallback on Android 13+
    private boolean backRegistered;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        FrameLayout root = new FrameLayout(this);
        // the strip behind the status and navigation bars matches the app's top bar
        root.setBackgroundColor(night ? Color.rgb(23, 26, 31) : Color.WHITE);
        // Android 15+ always draws the app edge to edge: pad the page clear of the system bars,
        // the camera cut-out and the keyboard.
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @SuppressWarnings("deprecation")
            public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                try {
                    return applyInsets(v, in);
                } catch (Throwable t) {
                    return in;
                }
            }

            @SuppressWarnings("deprecation")
            private WindowInsets applyInsets(View v, WindowInsets in) {
                if (Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars()
                            | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                    v.setPadding(i.left, i.top, i.right, i.bottom);
                    return WindowInsets.CONSUMED;
                }
                v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(),
                        in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
                return in.consumeSystemWindowInsets();
            }
        });
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        try {
            setupSystemBars(night);
        } catch (Throwable ignored) {
            // cosmetic only
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setGeolocationEnabled(true);
        s.setUserAgentString(s.getUserAgentString() + " EZFuelAndroid/1");

        web.addJavascriptInterface(new Bridge(), "EZAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (!HOST.equals(u.getHost())) return null;
                String path = u.getPath();
                if (path == null || path.endsWith("/")) path = (path == null ? "/" : path) + "index.html";
                try {
                    // a newer copy downloaded from the website (WebUpdate), else the one inside the APK
                    File up = WebUpdate.file(MainActivity.this, path.substring(1));
                    InputStream in = up != null ? new java.io.FileInputStream(up) : getAssets().open(path.substring(1));
                    return new WebResourceResponse(mime(path), "utf-8", in);
                } catch (Exception e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null);
                }
            }

            @Override
            public void doUpdateVisitedHistory(WebView v, String url, boolean reload) {
                try {
                    updateBack();
                } catch (Throwable ignored) {
                    // onBackPressed still works as a fallback
                }
            }

            /** If Android stops the page's renderer (for example low memory), restart the screen instead of crashing. */
            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                runOnUiThread(new Runnable() {
                    public void run() {
                        Toast.makeText(MainActivity.this, getString(R.string.app_name) + " ran out of memory and restarted the screen. Your saved data is safe.", Toast.LENGTH_LONG).show();
                        recreate();
                    }
                });
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (HOST.equals(u.getHost())) return false;
                // other links (e.g. password reset) open in the browser
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (ActivityNotFoundException ignored) {
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            /** Location for clock in / out: ask Android for permission the first time. */
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                if (Build.VERSION.SDK_INT < 23 || checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                        || checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                    cb.invoke(origin, true, false);
                } else {
                    geoOrigin = origin;
                    geoCallback = cb;
                    requestPermissions(new String[]{android.Manifest.permission.ACCESS_FINE_LOCATION,
                            android.Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
                }
            }

            /** EZ Scan (7.14): the live camera for QR codes, only for the app's own pages. */
            @Override
            public void onPermissionRequest(final PermissionRequest r) {
                boolean video = false;
                for (String x : r.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(x)) video = true;
                String host = r.getOrigin() == null ? "" : String.valueOf(r.getOrigin().getHost());
                if (!video || !(host.equals("appassets.androidplatform.net") || host.equals("app.ez-storages.com"))) { r.deny(); return; }
                if (Build.VERSION.SDK_INT < 23 || checkSelfPermission(android.Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    r.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else {
                    if (camRequest != null) camRequest.deny();
                    camRequest = r;
                    requestPermissions(new String[]{android.Manifest.permission.CAMERA}, REQ_CAMERA);
                }
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest r) {
                if (r == camRequest) camRequest = null;
            }

            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                pendingFiles = cb;
                fileDocs = takesDocs(p.getAcceptTypes());
                // the app lists the CAMERA permission (7.14, EZ Scan), so Android lets the camera app take photos only once it is allowed
                if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(android.Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                    fileCapture = p.isCaptureEnabled();
                    requestPermissions(new String[]{android.Manifest.permission.CAMERA}, REQ_FILE_CAMERA);
                    return true;
                }
                return openChooser(p.isCaptureEnabled(), true);
            }
        });

        WebUpdate.onStart(this);
        String href = hrefOf(getIntent());
        // after Android closed the app in the background: open the same page again (only its address was kept, see onSaveInstanceState)
        String last = b == null ? null : b.getString("page");
        if (href == null && last != null && last.startsWith("#/") && last.length() < 300) href = last;
        web.loadUrl(href == null ? START : START + href);
        showLastCrash();
    }

    /** A page of the app from a tapped notification, e.g. "#/task/t/abc"; null if none or not a page link. */
    private static String hrefOf(Intent i) {
        String h = i == null ? null : i.getStringExtra("href");
        return h != null && h.startsWith("#/") && h.length() < 120 ? h : null;
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        String h = hrefOf(i);
        if (h != null && web != null) web.evaluateJavascript("location.hash=" + org.json.JSONObject.quote(h), null);
    }

    /** After a crash, offer to send the saved error details (e.g. on WhatsApp) so it can be fixed. */
    private void showLastCrash() {
        final File f = App.crashFile(this);
        if (!f.exists()) return;
        final StringBuilder sb = new StringBuilder();
        try {
            BufferedReader r = new BufferedReader(new FileReader(f));
            String line;
            int n = 0;
            while ((line = r.readLine()) != null && n++ < 60) sb.append(line).append('\n');
            r.close();
        } catch (Exception ignored) {
        }
        f.delete();
        try {
            new AlertDialog.Builder(this)
                    .setTitle(getString(R.string.app_name) + " closed unexpectedly")
                    .setMessage("Sorry about that. Your bills are safe. Send the error report so it can be fixed?")
                    .setPositiveButton("Send report", new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d, int w) {
                            Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
                                    .putExtra(Intent.EXTRA_SUBJECT, getString(R.string.app_name) + " crash report")
                                    .putExtra(Intent.EXTRA_TEXT, sb.toString());
                            startActivity(Intent.createChooser(send, "Send report"));
                        }
                    })
                    .setNegativeButton("Not now", null)
                    .show();
        } catch (Exception ignored) {
        }
    }

    private static boolean takesDocs(String[] types) {
        if (types == null) return false;
        for (String t : types) {
            if (t == null) continue;
            for (String x : t.split(",")) if (x.trim().length() > 0 && !x.trim().startsWith("image/")) return true;
        }
        return false;
    }

    /** Photo picker: the camera straight away (capture) or a chooser of camera + gallery; gallery only without the camera permission. */
    private boolean openChooser(boolean capture, boolean withCamera) {
        Intent camera = withCamera ? cameraIntent() : null;
        if (capture && camera != null) {
            try {
                startActivityForResult(camera, REQ_FILE);
                return true;
            } catch (Exception e) {
                // no camera app: fall through to the picker
            }
        }
        Intent pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(fileDocs ? "*/*" : "image/*");
        Intent go = Intent.createChooser(pick, fileDocs ? "Choose a file" : withCamera ? "Take or choose a photo" : "Choose a photo");
        if (camera != null) go.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
        try {
            startActivityForResult(go, REQ_FILE);
        } catch (ActivityNotFoundException e) {
            if (pendingFiles != null) pendingFiles.onReceiveValue(null);
            pendingFiles = null;
            Toast.makeText(MainActivity.this, "No camera or gallery app found.", Toast.LENGTH_LONG).show();
            return false;
        }
        return true;
    }

    private Intent cameraIntent() {
        Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        File dir = new File(getCacheDir(), "camera");
        dir.mkdirs();
        cameraUri = FilesProvider.uri(this, "camera/receipt-" + System.currentTimeMillis() + ".jpg");
        i.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
        // ClipData carries the write permission through the photo chooser to the camera app
        i.setClipData(android.content.ClipData.newRawUri("", cameraUri));
        i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        return i;
    }

    @Override
    protected void onDestroy() {
        if (tts != null) { try { tts.shutdown(); } catch (Exception ignored) { } tts = null; }
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_SPEECH) {
            java.util.ArrayList<String> l = res == RESULT_OK && data != null ? data.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS) : null;
            heard(l);
            return;
        }
        if (req != REQ_FILE || pendingFiles == null) return;
        Uri[] result = null;
        if (res == RESULT_OK) {
            if (data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            } else if (cameraUri != null && FilesProvider.file(this, cameraUri).length() > 0) {
                result = new Uri[]{cameraUri};
            }
        }
        pendingFiles.onReceiveValue(result);
        pendingFiles = null;
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        super.onRequestPermissionsResult(req, perms, results);
        if (req == REQ_FILE_CAMERA && pendingFiles != null) {
            boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            openChooser(fileCapture, ok);
            return;
        }
        if (req == REQ_CAMERA && camRequest != null) {
            boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            if (ok) camRequest.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE}); else camRequest.deny();
            camRequest = null;
        }
        if (req == REQ_LOCATION && geoCallback != null) {
            boolean ok = false;
            for (int r : results) if (r == PackageManager.PERMISSION_GRANTED) ok = true;
            geoCallback.invoke(geoOrigin, ok, false);
            geoCallback = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        // Only the page address, never web.saveState(): the WebView's full history can be larger than Android's 500 KB
        // limit (photos in pages) and then the app crashes with TransactionTooLargeException when it goes to the background.
        try {
            String u = web.getUrl();
            int i = u == null ? -1 : u.indexOf('#');
            if (i >= 0 && u.length() - i < 300) out.putString("page", u.substring(i));
        } catch (Exception ignored) {
        }
    }

    /**
     * Back goes to the previous screen of the app. On Android 13+ this uses the predictive back
     * callback (Android 16 no longer calls onBackPressed); the callback is only registered while there
     * is a page to go back to, so the system's back-to-home animation still works on the first screen.
     */
    private void updateBack() {
        if (Build.VERSION.SDK_INT < 33) return;
        boolean want = web.canGoBack();
        OnBackInvokedDispatcher d = getOnBackInvokedDispatcher();
        if (backCallback == null) {
            backCallback = new OnBackInvokedCallback() {
                public void onBackInvoked() {
                    if (web.canGoBack()) web.goBack();
                    updateBack();
                }
            };
        }
        if (want && !backRegistered) {
            d.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, (OnBackInvokedCallback) backCallback);
            backRegistered = true;
        } else if (!want && backRegistered) {
            d.unregisterOnBackInvokedCallback((OnBackInvokedCallback) backCallback);
            backRegistered = false;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // Android 12 and older
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    /** Dark status-bar icons on the light theme, light icons on the dark theme. */
    @SuppressWarnings("deprecation")
    private void setupSystemBars(boolean night) {
        android.view.Window w = getWindow();
        if (Build.VERSION.SDK_INT < 35) {
            w.setStatusBarColor(night ? Color.rgb(23, 26, 31) : Color.WHITE);
            w.setNavigationBarColor(night ? Color.rgb(23, 26, 31) : Color.WHITE);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            w.getInsetsController().setSystemBarsAppearance(night ? 0 : light, light);
        } else if (Build.VERSION.SDK_INT >= 23 && !night) {
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 26) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            w.getDecorView().setSystemUiVisibility(flags);
        }
    }

    static String mime(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json";
        if (p.endsWith(".pdf")) return "application/pdf";
        if (p.endsWith(".csv")) return "text/csv";
        return "application/octet-stream";
    }

    /** "Talk to the warehouse": the words Google's voice window understood go back to the page (talk.js). */
    private void heard(java.util.List<String> l) {
        org.json.JSONArray a = new org.json.JSONArray();
        if (l != null) for (String s : l) a.put(s);
        if (web != null) web.evaluateJavascript("window.EZTalkHeard&&EZTalkHeard(" + org.json.JSONObject.quote(a.toString()) + ")", null);
    }

    private void spoken() {
        runOnUiThread(new Runnable() {
            public void run() {
                if (web != null) web.evaluateJavascript("window.EZTalkSpoken&&EZTalkSpoken()", null);
            }
        });
    }

    /** Reads an answer aloud; the voice starts up the first time it is needed. */
    private void sayIt(final String text, final String lang) {
        if (tts == null) {
            ttsWait = new String[]{text, lang};
            tts = new android.speech.tts.TextToSpeech(getApplicationContext(), new android.speech.tts.TextToSpeech.OnInitListener() {
                public void onInit(final int status) {
                    runOnUiThread(new Runnable() {
                        public void run() {
                            String[] w = ttsWait;
                            ttsWait = null;
                            if (tts == null) return;
                            if (status != android.speech.tts.TextToSpeech.SUCCESS) { tts = null; spoken(); return; }
                            ttsReady = true;
                            tts.setOnUtteranceProgressListener(new android.speech.tts.UtteranceProgressListener() {
                                @Override public void onStart(String id) { }
                                @Override public void onDone(String id) { spoken(); }
                                @Override public void onError(String id) { spoken(); }
                            });
                            if (w != null) sayIt(w[0], w[1]);
                        }
                    });
                }
            });
            return;
        }
        if (!ttsReady) { ttsWait = new String[]{text, lang}; return; }
        try {
            java.util.Locale l = java.util.Locale.forLanguageTag(lang);
            if (tts.isLanguageAvailable(l) < android.speech.tts.TextToSpeech.LANG_AVAILABLE) l = java.util.Locale.US;
            tts.setLanguage(l);
            if (tts.speak(text, android.speech.tts.TextToSpeech.QUEUE_FLUSH, null, "ez") != android.speech.tts.TextToSpeech.SUCCESS) spoken();
        } catch (Exception e) {
            spoken();
        }
    }

    /** Called from the web app to save or share PDFs and spreadsheets. */
    class Bridge {
        /** Live location while on duty: started at clock in with the signed-in account (JSON from the web app). */
        @JavascriptInterface
        public String startTracking(String json) {
            try {
                org.json.JSONObject j = new org.json.JSONObject(json);
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(new Runnable() {
                        public void run() {
                            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTIFY);
                        }
                    });
                }
                return TrackService.start(MainActivity.this, j.getString("apiKey"), j.getString("projectId"), j.getString("uid"),
                        j.optString("name", ""), j.getString("refreshToken"), j.optInt("intervalSec", 120));
            } catch (Exception e) {
                return "error: " + e.getMessage();
            }
        }

        /** Pop-up notifications: the background check as the signed-in person (JSON from the web app). */
        @JavascriptInterface
        public String startNotify(String json) {
            try {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(new Runnable() {
                        public void run() {
                            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTIFY);
                        }
                    });
                }
                NotifyJob.setup(MainActivity.this, json);
                return "ok";
            } catch (Exception e) {
                return "error: " + e.getMessage();
            }
        }

        /** Online updates: checks the website for newer app files (at most every 30 minutes unless now is true). */
        @JavascriptInterface
        public void checkUpdate(final String base, final boolean now) {
            if (!now && !WebUpdate.due(MainActivity.this, 30 * 60 * 1000L)) return;
            new Thread(new Runnable() {
                public void run() {
                    String js;
                    try {
                        String v = WebUpdate.check(MainActivity.this, base);
                        js = v != null ? "window.EZUpdateReady&&EZUpdateReady(" + org.json.JSONObject.quote(v) + ")"
                                : now ? "window.EZUpdateNone&&EZUpdateNone()" : null;
                    } catch (Exception e) {
                        js = now ? "window.EZUpdateNone&&EZUpdateNone(" + org.json.JSONObject.quote(String.valueOf(e.getMessage())) + ")" : null;
                    }
                    if (js == null) return;
                    final String run = js;
                    runOnUiThread(new Runnable() {
                        public void run() {
                            if (web != null) web.evaluateJavascript(run, null);
                        }
                    });
                }
            }).start();
        }

        @JavascriptInterface
        public String webVersion() {
            return WebUpdate.version(MainActivity.this);
        }

        @JavascriptInterface
        public void stopNotify() {
            NotifyJob.stop(MainActivity.this);
        }

        @JavascriptInterface
        public void checkNotify() {
            NotifyJob.now(MainActivity.this);
        }

        @JavascriptInterface
        public void stopTracking() {
            TrackService.stop(MainActivity.this);
        }

        /** "Talk to the warehouse": opens the phone's own voice window (Google); no microphone permission is needed for it. */
        @JavascriptInterface
        public void listen(final String lang) {
            runOnUiThread(new Runnable() {
                public void run() {
                    try {
                        Intent i = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                        i.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                        i.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, lang);
                        i.putExtra(android.speech.RecognizerIntent.EXTRA_MAX_RESULTS, 5);
                        i.putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT, "Ask the warehouse");
                        startActivityForResult(i, REQ_SPEECH);
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "This phone has no voice input. Type your question.", Toast.LENGTH_LONG).show();
                        heard(null);
                    }
                }
            });
        }

        @JavascriptInterface
        public void speak(final String text, final String lang) {
            runOnUiThread(new Runnable() {
                public void run() {
                    sayIt(text, lang);
                }
            });
        }

        /** Stop talking. */
        @JavascriptInterface
        public void hush() {
            runOnUiThread(new Runnable() {
                public void run() {
                    ttsWait = null;
                    if (tts != null) try { tts.stop(); } catch (Exception ignored) { }
                }
            });
        }

        /** 8.5: "ok", "off" (location switched off) or "no-permission" – so the app screen can warn the person. */
        @JavascriptInterface
        public String locState() {
            return TrackService.state(MainActivity.this);
        }

        /** 8.5: opens the phone's location settings ("off") or this app's settings ("no-permission"). */
        @JavascriptInterface
        public void openLocationSettings(String why) {
            try {
                Intent go = "no-permission".equals(why)
                        ? new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + getPackageName()))
                        : new Intent(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS);
                startActivity(go);
            } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public boolean isTracking() {
            return TrackService.running(MainActivity.this);
        }

        @JavascriptInterface
        public boolean saveFile(String base64, String name, String mime) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                final Uri uri;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                    v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                    v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + getString(R.string.app_name));
                    uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    OutputStream os = getContentResolver().openOutputStream(uri);
                    os.write(bytes);
                    os.close();
                } else {
                    File dir = new File(getExternalFilesDir(null), "Downloads");
                    dir.mkdirs();
                    File f = new File(dir, name);
                    FileOutputStream os = new FileOutputStream(f);
                    os.write(bytes);
                    os.close();
                    uri = FilesProvider.uri(MainActivity.this, "ext/Downloads/" + name);
                }
                runOnUiThread(new Runnable() {
                    public void run() {
                        try {
                            startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime)
                                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK));
                        } catch (Exception ignored) {
                            // no viewer installed; the file is still saved
                        }
                    }
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        /** Opens WhatsApp (or WhatsApp Business) with the PDF attached; falls back to the share menu. */
        @JavascriptInterface
        public void shareWhatsApp(String base64, String name, final String mime) {
            final Uri uri = writeShare(base64, name);
            if (uri == null) return;
            runOnUiThread(new Runnable() {
                public void run() {
                    for (String pkg : new String[]{"com.whatsapp", "com.whatsapp.w4b"}) {
                        Intent send = new Intent(Intent.ACTION_SEND).setType(mime).setPackage(pkg)
                                .putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        try {
                            startActivity(send);
                            return;
                        } catch (ActivityNotFoundException ignored) {
                        }
                    }
                    Toast.makeText(MainActivity.this, "WhatsApp isn't installed. Choose another app.", Toast.LENGTH_LONG).show();
                    startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType(mime)
                            .putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Share claim"));
                }
            });
        }

        private Uri writeShare(String base64, String name) {
            try {
                File dir = new File(getCacheDir(), "share");
                dir.mkdirs();
                File f = new File(dir, name);
                FileOutputStream os = new FileOutputStream(f);
                os.write(Base64.decode(base64, Base64.DEFAULT));
                os.close();
                return FilesProvider.uri(MainActivity.this, "share/" + name);
            } catch (Exception e) {
                runOnUiThread(new Runnable() {
                    public void run() {
                        Toast.makeText(MainActivity.this, "Couldn't prepare the file.", Toast.LENGTH_LONG).show();
                    }
                });
                return null;
            }
        }

        @JavascriptInterface
        public void shareFile(String base64, String name, final String mime) {
            try {
                File dir = new File(getCacheDir(), "share");
                dir.mkdirs();
                File f = new File(dir, name);
                FileOutputStream os = new FileOutputStream(f);
                os.write(Base64.decode(base64, Base64.DEFAULT));
                os.close();
                final Uri uri = FilesProvider.uri(MainActivity.this, "share/" + name);
                runOnUiThread(new Runnable() {
                    public void run() {
                        Intent send = new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri)
                                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(send, "Share claim"));
                    }
                });
            } catch (Exception e) {
                runOnUiThread(new Runnable() {
                    public void run() {
                        Toast.makeText(MainActivity.this, "Couldn't share the file.", Toast.LENGTH_LONG).show();
                    }
                });
            }
        }
    }
}
