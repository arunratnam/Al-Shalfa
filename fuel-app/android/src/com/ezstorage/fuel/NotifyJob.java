package com.ezstorage.fuel;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Pop-up notifications without a server: about every 15 minutes (Android decides the exact time, also when the app is
 * closed and after a restart) this job reads the person's ping documents and shows what is new.
 */
public class NotifyJob extends JobService {
    static final String PREFS = "notify", CHANNEL = "updates", URGENT = "urgent";
    static final int JOB_ID = 7301, NOW_ID = 7302;

    /** Called from the web app after sign in: {apiKey, projectId, uid, refreshToken, docs: [..]}. */
    static void setup(Context c, String json) throws Exception {
        JSONObject j = new JSONObject(json);
        SharedPreferences p = c.getSharedPreferences(PREFS, MODE_PRIVATE);
        JSONArray d = j.getJSONArray("docs");
        StringBuilder docs = new StringBuilder();
        for (int i = 0; i < d.length(); i++) docs.append(i > 0 ? "," : "").append(d.getString(i));
        boolean newUser = !j.getString("uid").equals(p.getString("uid", ""));
        SharedPreferences.Editor e = p.edit().putString("apiKey", j.getString("apiKey")).putString("projectId", j.getString("projectId"))
                .putString("uid", j.getString("uid")).putString("refreshToken", j.getString("refreshToken")).putString("docs", docs.toString());
        if (newUser) e.putLong("since", System.currentTimeMillis()).putStringSet("seen", new HashSet<String>());
        e.apply();
        JobScheduler js = (JobScheduler) c.getSystemService(JOB_SCHEDULER_SERVICE);
        boolean scheduled = false;
        if (Build.VERSION.SDK_INT >= 24) scheduled = js.getPendingJob(JOB_ID) != null;
        else for (JobInfo ji : js.getAllPendingJobs()) if (ji.getId() == JOB_ID) scheduled = true;
        if (!scheduled) {
            js.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(c, NotifyJob.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).setPeriodic(15 * 60 * 1000L).build());
        }
    }

    /** Checks once, soon (the "Check now" button). */
    static void now(Context c) {
        JobScheduler js = (JobScheduler) c.getSystemService(JOB_SCHEDULER_SERVICE);
        js.schedule(new JobInfo.Builder(NOW_ID, new ComponentName(c, NotifyJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setOverrideDeadline(1000).build());
    }

    /** Sign out: no more checks, and forget the account. */
    static void stop(Context c) {
        JobScheduler js = (JobScheduler) c.getSystemService(JOB_SCHEDULER_SERVICE);
        js.cancel(JOB_ID);
        js.cancel(NOW_ID);
        c.getSharedPreferences(PREFS, MODE_PRIVATE).edit().clear().apply();
    }

    private Thread worker;

    @Override
    public boolean onStartJob(final JobParameters params) {
        worker = new Thread(new Runnable() {
            public void run() {
                boolean again = false;
                try {
                    check();
                } catch (TrackSender.Stop s) {
                    stop(NotifyJob.this);
                } catch (Throwable t) {
                    again = params.getJobId() == NOW_ID;
                }
                jobFinished(params, again);
            }
        });
        worker.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        if (worker != null) worker.interrupt();
        return false;
    }

    private void check() throws Exception {
        SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
        String uid = p.getString("uid", ""), rt = p.getString("refreshToken", "");
        if (uid.isEmpty() || rt.isEmpty()) return;
        TrackSender api = new TrackSender(p.getString("apiKey", ""), p.getString("projectId", ""), uid, "", rt);
        List<String> docs = new ArrayList<>(Arrays.asList(p.getString("docs", uid).split(",")));
        Set<String> seen = new HashSet<>(p.getStringSet("seen", new HashSet<String>()));
        List<NotifyCheck.Item> items = new NotifyCheck(api, uid, docs).fresh(seen, p.getLong("since", System.currentTimeMillis()));
        p.edit().putStringSet("seen", NotifyCheck.trim(seen, 400)).putString("refreshToken", api.refreshToken()).apply();
        show(items);
    }

    private void show(List<NotifyCheck.Item> items) {
        if (items.isEmpty()) return;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Tasks, approvals and announcements", NotificationManager.IMPORTANCE_DEFAULT));
            NotificationChannel u = new NotificationChannel(URGENT, "Urgent: payroll and approvals", NotificationManager.IMPORTANCE_HIGH);
            u.enableVibration(true);
            u.setVibrationPattern(new long[]{0, 300, 150, 300, 150, 300});
            nm.createNotificationChannel(u);
        }
        // newest last; at most 6 separate pop-ups, the rest are summed up
        int from = Math.max(0, items.size() - 6);
        for (int i = from; i < items.size(); i++) {
            NotifyCheck.Item it = items.get(i);
            boolean high = "high".equals(it.prio);
            b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, high ? URGENT : CHANNEL) : new Notification.Builder(this);
            if (high && Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
            String text = it.body.isEmpty() ? (it.byName.isEmpty() ? "" : "From " + it.byName) : it.body;
            b.setSmallIcon(R.drawable.ic_launcher).setContentTitle(it.title).setContentText(text).setAutoCancel(true)
                    .setWhen(it.at).setShowWhen(true).setContentIntent(open(it.href, (int) (it.at % 100000)));
            if (Build.VERSION.SDK_INT >= 16) b.setStyle(new Notification.BigTextStyle().bigText(text));
            if (Build.VERSION.SDK_INT >= 20) b.setGroup("ezstaff");
            nm.notify(it.key().hashCode(), b.build());
        }
        if (from > 0) {
            b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
            b.setSmallIcon(R.drawable.ic_launcher).setContentTitle(from + " more updates").setContentText("Open the bell in " + getString(R.string.app_name))
                    .setAutoCancel(true).setContentIntent(open("#/notif", 1));
            nm.notify(JOB_ID, b.build());
        }
    }

    private PendingIntent open(String href, int code) {
        Intent i = new Intent(this, MainActivity.class).putExtra("href", href == null || href.isEmpty() ? "#/notif" : href)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, code, i, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
    }
}
