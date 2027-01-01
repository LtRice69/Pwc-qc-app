package com.premierwoodworking.qc;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.plugin.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * PWC Shop: the screens (www/) update themselves from our own web page, so a new screen needs no new install.
 * The address of the app does not change, so the setup, the sign-in and the reports waiting to send stay where they are.
 *
 * JS: Capacitor.Plugins.PwcUpdate
 *   check() -> {ready: version} when new screens are on the tablet, {install: true} when they need a newer APK, {} when up to date or offline
 *   apply() -> opens the new screens now (they also open by themselves at the next start)
 *   ok({version}) -> the screens started fine. New screens that never say this are thrown away and the last good ones come back.
 */
@CapacitorPlugin(name = "PwcUpdate")
public class PwcUpdatePlugin extends Plugin {

    /** Raise this by one whenever a file in native/, package.json or capacitor.config.json changes. New screens wait for an APK with this number. */
    static final int NATIVE_LEVEL = 1;
    static final String SITE = "https://ltrice69.github.io/Pwc-qc-app/";

    private static final String PREFS = "PwcUpdate";
    private static final int MAX_FILE = 8 * 1024 * 1024, MAX_ALL = 20 * 1024 * 1024, MAX_FILES = 80, MAX_STARTS = 3, WAIT_MS = 45000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final AtomicBoolean busy = new AtomicBoolean(false);
    private final Runnable tooLong = () -> { if (trial(getContext()) > 0) { back(getContext()); show(); } };

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    private static int trial(Context c) { return prefs(c).getInt("trial", 0); }
    private static File dir(Context c, String v) { return new File(c.getFilesDir(), "www-" + v); }
    private static boolean usable(Context c, String v) { return !v.isEmpty() && new File(dir(c, v), "index.html").isFile(); }

    /** Runs before the app's page opens: picks the screens to show. */
    static void prepare(Context c) {
        SharedPreferences p = prefs(c);
        long code = 0;
        try { PackageInfo i = c.getPackageManager().getPackageInfo(c.getPackageName(), 0); code = i.lastUpdateTime; } catch (Exception e) { /* keep 0 */ }
        if (p.getLong("install", -1) != code) p.edit().clear().putLong("install", code).commit();   // a new APK brings its own newer screens
        if (usable(c, p.getString("next", ""))) promote(c);
        else if (trial(c) > 0) { if (trial(c) >= MAX_STARTS) back(c); else p.edit().putInt("trial", trial(c) + 1).commit(); }
        else if (!p.getString("active", "").isEmpty() && !usable(c, p.getString("active", ""))) p.edit().putString("active", "").commit();
        String a = p.getString("active", "");
        c.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE).edit()
            .putString(WebView.CAP_SERVER_PATH, a.isEmpty() ? "" : dir(c, a).getPath()).commit();
    }

    private static void promote(Context c) {
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor e = p.edit();
        // screens that were still on trial are not a safe place to go back to
        if (trial(c) == 0) e.putString("prev", p.getString("active", ""));
        e.putString("active", p.getString("next", "")).putString("next", "").putInt("trial", 1).commit();
    }

    private static void back(Context c) {
        SharedPreferences p = prefs(c);
        String prev = p.getString("prev", "");
        p.edit().putString("bad", p.getString("active", "")).putString("active", usable(c, prev) ? prev : "").putString("prev", "").putInt("trial", 0).commit();
    }

    private void show() {
        String a = prefs(getContext()).getString("active", "");
        if (a.isEmpty()) bridge.setServerAssetPath("public"); else bridge.setServerBasePath(dir(getContext(), a).getPath());
    }

    @Override
    protected void handleOnResume() { super.handleOnResume(); watch(); }

    @Override
    protected void handleOnPause() { super.handleOnPause(); main.removeCallbacks(tooLong); }

    private void watch() { main.removeCallbacks(tooLong); if (trial(getContext()) > 0) main.postDelayed(tooLong, WAIT_MS); }

    @PluginMethod
    public void ok(PluginCall call) {
        main.post(() -> {
            Context c = getContext();
            SharedPreferences p = prefs(c);
            String a = p.getString("active", "");
            if (trial(c) > 0 && a.equals(call.getString("version", ""))) {
                p.edit().putInt("trial", 0).commit();
                main.removeCallbacks(tooLong);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void apply(PluginCall call) {
        main.post(() -> {
            if (!usable(getContext(), prefs(getContext()).getString("next", ""))) { call.reject("Nothing new to open."); return; }
            promote(getContext());
            call.resolve();
            show();
            watch();
        });
    }

    @PluginMethod
    public void check(PluginCall call) {
        if (!busy.compareAndSet(false, true)) { call.resolve(new JSObject()); return; }
        new Thread(() -> {
            JSObject r = new JSObject();
            try { look(r); } catch (Exception e) { r.put("error", String.valueOf(e.getMessage())); }
            finally { busy.set(false); }
            call.resolve(r);
        }, "pwc-update").start();
    }

    private void look(JSObject r) throws Exception {
        Context c = getContext();
        SharedPreferences p = prefs(c);
        JSONObject m = new JSONObject(new String(get("update.json?t=" + System.currentTimeMillis(), 200000), "UTF-8"));
        String v = m.getString("version"), a = p.getString("active", ""), next = p.getString("next", "");
        if (!v.matches("\\d{1,6}(\\.\\d{1,6}){1,3}")) throw new IOException("bad version");
        if (a.isEmpty()) a = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        if (!newer(v, a) || v.equals(p.getString("bad", ""))) return;
        if (m.getInt("native") > NATIVE_LEVEL) { r.put("install", true); return; }
        if (v.equals(next) && usable(c, next)) { r.put("ready", v); return; }

        JSONArray files = m.getJSONArray("files");
        if (files.length() > MAX_FILES) throw new IOException("too many files");
        File[] old = c.getFilesDir().listFiles((d, n) -> n.startsWith("www-"));
        if (old != null) for (File d : old) {
            String n = d.getName().substring(4);
            if (!n.equals(p.getString("active", "")) && !n.equals(p.getString("prev", "")) && !n.equals(next)) wipe(d);
        }
        File tmp = new File(c.getFilesDir(), "www-new");
        if (!tmp.isDirectory() && !tmp.mkdirs()) throw new IOException("no room");
        int all = 0;
        for (int i = 0; i < files.length(); i++) {
            JSONObject f = files.getJSONObject(i);
            String n = f.getString("name");
            if (!n.matches("[A-Za-z0-9_-][A-Za-z0-9._-]{0,80}")) throw new IOException("bad file name");
            byte[] b = get(n + "?v=" + v, MAX_FILE);
            if ((all += b.length) > MAX_ALL) throw new IOException("too big");
            if (!hex(MessageDigest.getInstance("SHA-256").digest(b)).equals(f.getString("sha256"))) throw new IOException(n + " did not arrive whole");
            try (FileOutputStream o = new FileOutputStream(new File(tmp, n))) { o.write(b); o.getFD().sync(); }
        }
        for (String n : new String[] { "index.html", "app.js", "build.js", "qc.html" }) if (!new File(tmp, n).isFile()) throw new IOException(n + " is missing");
        File done = dir(c, v);
        if (done.exists()) wipe(done);
        if (!tmp.renameTo(done)) throw new IOException("could not save");
        p.edit().putString("next", v).commit();
        r.put("ready", v);
    }

    private static byte[] get(String path, int max) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(SITE + path).openConnection();
        try {
            h.setConnectTimeout(15000);
            h.setReadTimeout(20000);
            h.setUseCaches(false);
            h.setInstanceFollowRedirects(false);   // only ever our own page
            if (h.getResponseCode() != 200) throw new IOException("web page said " + h.getResponseCode());
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            try (InputStream in = h.getInputStream()) {
                for (int n; (n = in.read(buf)) > 0; ) { o.write(buf, 0, n); if (o.size() > max) throw new IOException("too big"); }
            }
            return o.toByteArray();
        } finally { h.disconnect(); }
    }

    private static boolean newer(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int m = i < x.length ? Integer.parseInt(x[i]) : 0, n = i < y.length ? Integer.parseInt(y[i]) : 0;
            if (m != n) return m > n;
        }
        return false;
    }

    private static String hex(byte[] b) { StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02x", x)); return s.toString(); }

    private static void wipe(File d) { File[] in = d.listFiles(); if (in != null) for (File f : in) f.delete(); d.delete(); }
}
