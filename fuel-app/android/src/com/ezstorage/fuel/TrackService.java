package com.ezstorage.fuel;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * Shares the driver's location while they are clocked in. Runs as a foreground service with a notification that
 * can't be hidden, so the driver always knows. Started by the app at clock in, stopped at clock out (and after
 * 16 hours at most, in case nobody clocks out).
 */
public class TrackService extends Service implements LocationListener {
    static final String PREFS = "track", CHANNEL = "onduty"; // was "duty" (importance can't be lowered on an existing channel)
    static final long MAX_MS = 16L * 3600 * 1000;
    private static final int NOTE_ID = 7, OFF_ID = 8;
    static final String OFF_CHANNEL = "locoff";
    private static final long CHECK_MS = 60000, PING_AFTER_MS = 3 * 60000, REMIND_MS = 10 * 60000;

    private HandlerThread thread;
    private Handler worker;
    private LocationManager lm;
    private TrackSender sender;
    private final List<TrackSender.Point> pending = new ArrayList<>();
    private Location lastSent, best;
    private long lastSentAt, intervalMs = 120000, startedAt;
    private volatile boolean sending;
    private long dutySlot; // 10.8: last 5-minute slot in which the sign-in was checked on the server
    // 8.5: location switched off / blocked while clocked in
    private final Handler main = new Handler(Looper.getMainLooper());
    private String locState = "ok";
    private long offSince, remindedAt;
    private boolean pinged;
    private final Runnable checker = new Runnable() {
        public void run() {
            check();
            main.postDelayed(this, CHECK_MS);
        }
    };

    /** "ok", "off" (location switched off in the phone's settings) or "no-permission" (the app's location access removed). */
    static String state(Context c) {
        if (Build.VERSION.SDK_INT >= 23 && c.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                && c.checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            return "no-permission";
        }
        try {
            LocationManager m = (LocationManager) c.getSystemService(LOCATION_SERVICE);
            if (m == null) return "ok";
            if (Build.VERSION.SDK_INT >= 28) return m.isLocationEnabled() ? "ok" : "off";
            boolean on = false;
            for (String prov : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                try { on |= m.isProviderEnabled(prov); } catch (Exception ignored) { }
            }
            return on ? "ok" : "off";
        } catch (Exception e) {
            return "ok";
        }
    }

    /** Starts (or updates) tracking. Returns "ok", or why it couldn't start. */
    static String start(Context c, String apiKey, String projectId, String uid, String name, String refreshToken, int intervalSec) {
        if (Build.VERSION.SDK_INT >= 23 && c.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                && c.checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            return "no-permission";
        }
        SharedPreferences p = c.getSharedPreferences(PREFS, MODE_PRIVATE);
        boolean same = uid.equals(p.getString("uid", "")) && p.getLong("since", 0) > System.currentTimeMillis() - MAX_MS;
        p.edit().putString("apiKey", apiKey).putString("projectId", projectId).putString("uid", uid).putString("name", name)
                .putString("refresh", refreshToken).putInt("interval", Math.max(20, intervalSec))
                .putLong("since", same ? p.getLong("since", System.currentTimeMillis()) : System.currentTimeMillis()).apply();
        Intent i = new Intent(c, TrackService.class);
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
            else c.startService(i);
            return "ok";
        } catch (Exception e) {
            return "error: " + e.getMessage();
        }
    }

    static void stop(Context c) {
        c.getSharedPreferences(PREFS, MODE_PRIVATE).edit().clear().apply();
        try { ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).cancel(OFF_ID); } catch (Exception ignored) { }
        c.stopService(new Intent(c, TrackService.class));
    }

    static boolean running(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREFS, MODE_PRIVATE);
        return p.contains("uid") && p.getLong("since", 0) > System.currentTimeMillis() - MAX_MS;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            goForeground();
        } catch (Throwable e) {
            // Android refused (e.g. restarted in the background without location access): the app restarts it when opened
            stopSelf();
            return START_NOT_STICKY;
        }
        SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (!p.contains("uid") || p.getLong("since", 0) < System.currentTimeMillis() - MAX_MS) {
            stop(this);
            return START_NOT_STICKY;
        }
        startedAt = p.getLong("since", System.currentTimeMillis());
        intervalMs = p.getInt("interval", 120) * 1000L;
        sender = new TrackSender(p.getString("apiKey", ""), p.getString("projectId", ""), p.getString("uid", ""),
                p.getString("name", ""), p.getString("refresh", ""));
        if (thread == null) {
            thread = new HandlerThread("track");
            thread.start();
            worker = new Handler(thread.getLooper());
        }
        listen();
        main.removeCallbacks(checker);
        main.post(checker);
        return START_STICKY;
    }

    private void goForeground() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            try { nm.deleteNotificationChannel("duty"); } catch (Exception ignored) { }
            // Android requires a notification while the app works in the background: keep it short and quiet (no sound, no status bar icon)
            NotificationChannel ch = new NotificationChannel(CHANNEL, "On duty", NotificationManager.IMPORTANCE_MIN);
            ch.setShowBadge(false);
            ch.setSound(null, null);
            nm.createNotificationChannel(ch);
            b = new Notification.Builder(this, CHANNEL);
        } else {
            b = new Notification.Builder(this);
        }
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        b.setContentTitle("On duty")
                .setContentText("Clocked in")
                .setSmallIcon(R.drawable.ic_launcher)
                .setShowWhen(false)
                .setContentIntent(pi)
                .setOngoing(true);
        if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_MIN);
        Notification n = b.build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        else startForeground(NOTE_ID, n);
    }

    @SuppressWarnings("MissingPermission")
    private void listen() {
        if (lm == null) lm = (LocationManager) getSystemService(LOCATION_SERVICE);
        lm.removeUpdates(this);
        long every = Math.max(30000, intervalMs / 2);
        boolean any = false;
        for (String prov : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
            try {
                if (lm.getAllProviders().contains(prov)) {
                    lm.requestLocationUpdates(prov, every, 0f, this, Looper.getMainLooper());
                    any = true;
                }
            } catch (SecurityException e) {
                return; // location access removed: check() warns the person and tells the office
            } catch (Exception ignored) {
                // provider not available on this phone
            }
        }
        if (!any) stop(this);
    }

    @Override
    public void onLocationChanged(Location l) {
        long now = System.currentTimeMillis();
        if (now - startedAt > MAX_MS) {
            stop(this);
            return;
        }
        // keep the more accurate of recent fixes (GPS vs network)
        if (best == null || l.getTime() - best.getTime() > 60000 || l.getAccuracy() <= best.getAccuracy()) best = l;
        if (now - lastSentAt < intervalMs) return;
        boolean moved = lastSent == null || best.distanceTo(lastSent) >= 30;
        if (!moved && now - lastSentAt < 10 * 60000) return; // standing still: an update every 10 minutes is enough
        final Location fix = best;
        lastSent = fix;
        lastSentAt = now;
        String date = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(now));
        synchronized (pending) {
            pending.add(new TrackSender.Point(now, round(fix.getLatitude()), round(fix.getLongitude()), Math.round(fix.getAccuracy()), date));
            while (pending.size() > 300) pending.remove(0); // no signal for a long time: keep the latest
        }
        flush();
    }

    private static double round(double v) {
        return Math.round(v * 1e6) / 1e6;
    }

    private void flush() {
        if (sending || worker == null) return;
        sending = true;
        worker.post(new Runnable() {
            public void run() {
                List<TrackSender.Point> batch;
                synchronized (pending) {
                    batch = new ArrayList<>(pending);
                }
                try {
                    sender.send(batch);
                    synchronized (pending) {
                        pending.removeAll(batch);
                    }
                    getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString("refresh", sender.refreshToken()).apply();
                } catch (TrackSender.Stop e) {
                    stop(TrackService.this);
                } catch (Exception e) {
                    // no signal: try again with the next location
                }
                sending = false;
            }
        });
    }

    /** Runs every minute and when a provider is switched on / off. */
    private void check() {
        if (sender == null) return;
        long now = System.currentTimeMillis();
        if (now - startedAt > MAX_MS) {
            stop(this);
            return;
        }
        onDuty(now);
        String s = state(this);
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString("locState", s).apply();
        if (!s.equals(locState)) {
            boolean wasOk = "ok".equals(locState);
            locState = s;
            if ("ok".equals(s)) {
                cancelOffNote();
                pinged = false;
                offSince = 0;
                status(false, "", now, false);
                listen();
                return;
            }
            if (wasOk) offSince = now;
            remindedAt = now;
            showOffNote(s, false);
            status(true, s, offSince, false);
            return;
        }
        if ("ok".equals(s)) return;
        if (!pinged && now - offSince >= PING_AFTER_MS) {
            pinged = true;
            status(true, s, offSince, true);
        }
        if (now - remindedAt >= REMIND_MS) {
            remindedAt = now;
            showOffNote(s, true);
        }
    }

    /**
     * 10.8: the server signs people out after 10 hours, also when the app is closed. One minute after each of its runs (every
     * 5 minutes) ask whether this person is still signed in; if not, stop sharing the location and show the message at once.
     */
    private void onDuty(long now) {
        long slot = (now - 60000) / 300000;
        if (slot == dutySlot || worker == null || sender == null) return;
        dutySlot = slot;
        final long since = getSharedPreferences(PREFS, MODE_PRIVATE).getLong("since", 0);
        if (since <= 0 || now - since < 60000) return;
        final String date = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(since));
        worker.post(new Runnable() {
            public void run() {
                try {
                    if (!sender.signedOutSince(since, date)) return;
                    // signed in again meanwhile (the app restarted tracking): leave it running
                    if (getSharedPreferences(PREFS, MODE_PRIVATE).getLong("since", 0) != since) return;
                    stop(TrackService.this);
                    try { NotifyJob.now(TrackService.this); } catch (Exception ignored) { }
                } catch (TrackSender.Stop e) {
                    stop(TrackService.this);
                } catch (Exception e) {
                    // no signal: asked again in 5 minutes
                }
            }
        });
    }

    private void status(final boolean off, final String reason, final long at, final boolean ping) {
        if (worker == null || sender == null) return;
        final String who = getSharedPreferences(PREFS, MODE_PRIVATE).getString("name", "");
        worker.post(new Runnable() {
            public void run() {
                try {
                    String title = "📍 " + (who.isEmpty() ? "Someone" : who) + ": location is OFF";
                    String body = ("no-permission".equals(reason) ? "Location access for the app was removed" : "Location was switched off in the phone settings")
                            + " while clocked in, since " + new SimpleDateFormat("HH:mm", Locale.US).format(new Date(at)) + ".";
                    sender.sendStatus(off, reason, at, ping ? title : null, body);
                    getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString("refresh", sender.refreshToken()).apply();
                } catch (TrackSender.Stop e) {
                    stop(TrackService.this);
                } catch (Exception e) {
                    if (ping) pinged = false; // no signal: try the ping again next minute
                }
            }
        });
    }

    /** A loud, sticky notice: turn location back on (opens the right settings page). */
    private void showOffNote(String s, boolean again) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(OFF_CHANNEL, "Location is off", NotificationManager.IMPORTANCE_HIGH);
                ch.enableVibration(true);
                nm.createNotificationChannel(ch);
                b = new Notification.Builder(this, OFF_CHANNEL);
            } else {
                b = new Notification.Builder(this).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
            }
            Intent go = "no-permission".equals(s)
                    ? new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + getPackageName()))
                    : new Intent(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS);
            go.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            PendingIntent pi = PendingIntent.getActivity(this, 1, go, Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT : PendingIntent.FLAG_UPDATE_CURRENT);
            String text = "no-permission".equals(s)
                    ? "You are clocked in. Location must stay on during working hours – tap, then Permissions → Location → Allow."
                    : "You are clocked in. Location must stay on during working hours – tap to turn it on. The office has been told.";
            b.setContentTitle("📍 Turn your location ON")
                    .setContentText(text)
                    .setStyle(new Notification.BigTextStyle().bigText(text))
                    .setSmallIcon(R.drawable.ic_launcher)
                    .setContentIntent(pi)
                    .setOngoing(true)
                    .setOnlyAlertOnce(false);
            nm.notify(OFF_ID, b.build());
        } catch (Exception ignored) {
            // notifications blocked: the app screen and the office still show it
        }
    }

    private void cancelOffNote() {
        try {
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(OFF_ID);
        } catch (Exception ignored) { }
    }

    @Override
    public void onStatusChanged(String provider, int status, Bundle extras) {
    }

    @Override
    public void onProviderEnabled(String provider) {
        main.post(new Runnable() { public void run() { check(); } });
    }

    @Override
    public void onProviderDisabled(String provider) {
        main.post(new Runnable() { public void run() { check(); } });
    }

    @Override
    public void onDestroy() {
        if (lm != null) lm.removeUpdates(this);
        main.removeCallbacksAndMessages(null);
        cancelOffNote();
        if (thread != null) thread.quitSafely();
        thread = null;
        super.onDestroy();
    }
}
