package com.primegold.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.JavascriptInterface;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import com.google.firebase.messaging.FirebaseMessaging;

public class MainActivity extends Activity {
    private WebView web;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                String scheme = u.getScheme() == null ? "" : u.getScheme();
                if (scheme.equals("file") || scheme.equals("about")) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (ActivityNotFoundException ignored) { }
                return true;
            }
        });
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void setPrefs(String reseller, boolean staff, String lang) {
                SharedPreferences sp = getSharedPreferences("pg", Context.MODE_PRIVATE);
                String oldR = sp.getString("reseller", "");
                boolean oldS = sp.getBoolean("staff", false);
                String r = reseller == null ? "" : reseller;
                FirebaseMessaging fm = FirebaseMessaging.getInstance();
                if (!oldR.equals(r)) {
                    if (!oldR.isEmpty()) fm.unsubscribeFromTopic("res_" + oldR);
                    if (!r.isEmpty()) fm.subscribeToTopic("res_" + r);
                }
                if (oldS != staff) {
                    if (staff) fm.subscribeToTopic("staff"); else fm.unsubscribeFromTopic("staff");
                }
                sp.edit().putString("reseller", r).putBoolean("staff", staff).putString("lang", lang == null ? "ar" : lang).apply();
            }
            @JavascriptInterface
            public String getToken() {
                return getSharedPreferences("pg", Context.MODE_PRIVATE).getString("token", "");
            }
            @JavascriptInterface
            public void markSeen(int id) {
                SharedPreferences sp = getSharedPreferences("pg", Context.MODE_PRIVATE);
                if (id > sp.getInt("last", 0)) sp.edit().putInt("last", id).apply();
            }
        }, "AndroidApp");
        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1);
        }
        PgMessagingService.ensureChannel(this);
        FirebaseMessaging.getInstance().subscribeToTopic("all");
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(t -> {
            if (t.isSuccessful() && t.getResult() != null)
                getSharedPreferences("pg", Context.MODE_PRIVATE).edit().putString("token", t.getResult()).apply();
        });
        try {
            android.app.job.JobScheduler js = (android.app.job.JobScheduler) getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js != null) js.cancel(4242);
        } catch (Exception ignored) { }
        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl("file:///android_asset/index.html");
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
}
