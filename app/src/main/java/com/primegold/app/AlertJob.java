package com.primegold.app;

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
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

public class AlertJob extends JobService {
    static final String URL_ALERTS = "https://raw.githubusercontent.com/Mo2026-alt/Prime-Gold/main/alerts.json";
    static final int JOB_ID = 4242;

    static void schedule(Context c) {
        JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js == null) return;
        for (JobInfo j : js.getAllPendingJobs()) if (j.getId() == JOB_ID) return;
        JobInfo info = new JobInfo.Builder(JOB_ID, new ComponentName(c, AlertJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(15 * 60 * 1000L)
                .setPersisted(true)
                .build();
        js.schedule(info);
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        new Thread(new Runnable() {
            @Override public void run() {
                try { check(AlertJob.this); } catch (Exception ignored) { }
                jobFinished(params, false);
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { return true; }

    static void check(Context c) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(URL_ALERTS + "?r=" + System.currentTimeMillis()).openConnection();
        h.setConnectTimeout(15000);
        h.setReadTimeout(15000);
        BufferedReader r = new BufferedReader(new InputStreamReader(h.getInputStream(), "UTF-8"));
        StringBuilder sb = new StringBuilder();
        String line;
        while ((line = r.readLine()) != null) sb.append(line);
        r.close();
        JSONArray arr = new JSONObject(sb.toString()).getJSONArray("alerts");
        SharedPreferences sp = c.getSharedPreferences("pg", Context.MODE_PRIVATE);
        String mine = sp.getString("reseller", "");
        boolean staff = sp.getBoolean("staff", false);
        String lang = sp.getString("lang", "ar");
        int last = sp.getInt("last", -1);
        int max = 0;
        for (int i = 0; i < arr.length(); i++) max = Math.max(max, arr.getJSONObject(i).optInt("id", 0));
        if (last < 0) { sp.edit().putInt("last", max).apply(); return; }
        for (int i = 0; i < arr.length(); i++) {
            JSONObject a = arr.getJSONObject(i);
            int id = a.optInt("id", 0);
            if (id <= last) continue;
            String to = a.optString("to", "all");
            boolean ok = to.equals("all") || (to.equals("resellers") && staff) || (!mine.isEmpty() && to.equals(mine));
            if (!ok) continue;
            String text = lang.equals("en") && !a.optString("en").isEmpty() ? a.optString("en") : a.optString("ar", a.optString("en"));
            notify(c, id, text);
        }
        if (max > last) sp.edit().putInt("last", max).apply();
    }

    static void notify(Context c, int id, String text) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel("pg_alerts", "Prime Gold", NotificationManager.IMPORTANCE_HIGH));
        }
        Intent i = new Intent(c, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        android.app.Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new android.app.Notification.Builder(c, "pg_alerts")
                : new android.app.Notification.Builder(c);
        b.setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle("Prime Gold")
                .setContentText(text)
                .setStyle(new android.app.Notification.BigTextStyle().bigText(text))
                .setContentIntent(pi)
                .setAutoCancel(true);
        nm.notify(id, b.build());
    }
}
