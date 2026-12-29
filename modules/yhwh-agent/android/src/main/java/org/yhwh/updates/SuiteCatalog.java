package org.yhwh.updates;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.io.OutputStream;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import javax.net.ssl.HttpsURLConnection;

/** The verified release feed is shared by foreground checks and scheduled updates. */
final class SuiteCatalog {
    static final String BASE = "https://ld0.org/yhwh/android/";
    static final String FEED = BASE + "mobile/updates.json";
    private static final int FEED_LIMIT = 64 * 1024;
    private static final long APK_LIMIT = 256L * 1024 * 1024;

    static final class App {
        final String pkg, label, filename, certificate;
        App(String pkg, String label, String filename, String certificate) {
            this.pkg = pkg;
            this.label = label;
            this.filename = filename;
            this.certificate = certificate;
        }
    }
    // Older clients require exactly these first eight packages in the apps array.
    private static final int ORIGINAL_COUNT = 8;
    static final App[] APPS = {
            new App("org.rootenterprise.yhwhmobile", "YHWH Mobile", "yhwh-mobile.apk", "fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c"),
            new App("com.thedynamiclinker.yhwh.weather.agent", "YHWH Weather", "weather.apk", "979d9527ac226668423366ab461bcb26fdc1bd5c20d6ae12a17fd64a7ab7927a"),
            new App("org.weboard.ime.preview", "We Board", "weboard.apk", "1b23f541f412bfd212633af47385eb7f93ec261ccefab2827cfa267b0efc4190"),
            new App("com.thedynamiclinker.yhwh.cloud.preview", "YHWH Cloud", "yhwh-cloud.apk", "e4a6f2322a08ee47fa791f3e9ed82a7b8e95deb29b7ff3c43517f08e34fec2d0"),
            new App("com.thedynamiclinker.yhwh.health.mobile", "YHWH Health · Original", "yhwh-health.apk", "84d701e4a2c03b2dce1496a2733ba51f662e91d8601574cc72e4a9b8e1461467"),
            new App("org.rootenterprise.ancestral", "Ancestral", "ancestral.apk", "e48dd44809dbb89185f923e283a41052b1b0f845094620c1c003a215538ba511"),
            new App("com.thedynamiclinker.optimal", "Optimal", "optimal.apk", "c996ea1145eca5e907f031ac751b6d77ef44c9d04476cfcfe2ff9e94009743d1"),
            new App("org.rootenterprise.nostalgia.maker", "Nostalgia", "nostalgia.apk", "f6f8e84900f3f8277e8333a43759d835109f13284176e47737d324d82b3f09c8"),
            new App("dev.rskottap.yhwhhealth.journal", "YHWH Health · Journal", "yhwh-journal.apk", "e1ccc516e740be28a6cac10feaae2d0d570071ccf4e9b399a34e876578d53465"),
            new App("org.ld0.tabulate", "Tabulate", "tabulate.apk", "814dbec83d84d89356b12ea4b38912c76761bd6af6ec3c5772fe630b1fa7ab1f"),
            new App("org.ld0.lanternduel", "TouchRis 2", "touchris-2.apk", "397bd22286a2ea260a92654ef0144b17f7e7439c68e8480036aa082be643ce71"),
            new App("org.ld0.dos", "DOS", "loom.apk", "37bc6e9ae78c2d3555eacd352b3adde9822fbb865df52631e07551790a23864e"),
            new App("com.thedynamiclinker.yhwh.tenistime.preview", "YHWH Alarm", "alarm.apk", "be5a3d89241c7eebb047f31c97dd6a7ecd7416e291cd1d04a762841372cfcdfc"),
            new App("org.ld0.yhwh.helth", "YHWH Helth", "yhwh-helth.apk", "7e9084ce773159d6257d47a731e6402691fe45e48c091dd5a3e8ae9285561bda")
    };
    static final class Release {
        final App app;
        final long version;
        final String name, hash;
        Release(App app, long version, String name, String hash) {
            this.app = app;
            this.version = version;
            this.name = name;
            this.hash = hash;
        }
    }
    static final class Report {
        final List<Release> available = new ArrayList<>();
        int installed;
        final List<String> blocked = new ArrayList<>();
        String summary() {
            String reason = blocked.isEmpty() ? "" : " Different signing certificate: "
                    + android.text.TextUtils.join(", ", blocked) + ".";
            if (available.isEmpty()) return "No updates available for your installed apps." + reason;
            return available.size() + (available.size() == 1 ? " update available." : " updates available.") + reason;
        }
    }
    private SuiteCatalog() {}

    static List<Release> parse(String json) throws JSONException, IOException {
        JSONObject data = new JSONObject(json);
        if (data.getInt("schema") != 1) throw new IOException("Unsupported release feed version.");
        JSONArray rows = data.getJSONArray("apps");
        if (rows.length() != ORIGINAL_COUNT) throw new IOException("The release feed is incomplete.");
        // The extension is absent in older cached feeds. Only locally pinned packages
        // can be updated, even when the server starts advertising more applications.
        JSONArray extra = data.has("additionalApps") ? data.getJSONArray("additionalApps") : new JSONArray();
        Map<String, App> known = new HashMap<>();
        for (int i = 0; i < ORIGINAL_COUNT; i++) known.put(APPS[i].pkg, APPS[i]);
        Set<String> seen = new HashSet<>();
        List<Release> releases = new ArrayList<>();
        for (int i = 0; i < rows.length() + extra.length(); i++) {
            if (i == ORIGINAL_COUNT) {
                for (int j = ORIGINAL_COUNT; j < APPS.length; j++) known.put(APPS[j].pkg, APPS[j]);
            }
            JSONObject row = i < ORIGINAL_COUNT ? rows.getJSONObject(i) : extra.getJSONObject(i - ORIGINAL_COUNT);
            String pkg = row.getString("packageName");
            App app = known.get(pkg);
            if (app == null && i >= ORIGINAL_COUNT) continue;
            if (app == null || !seen.add(pkg))
                throw new IOException("Unexpected package in the release feed.");
            String hash = row.getString("sha256").toLowerCase(Locale.ROOT);
            String name = row.getString("versionName");
            long code = row.getLong("versionCode");
            if (!(BASE + app.filename).equals(row.getString("url")) || !hash.matches("[0-9a-f]{64}")
                    || code < 1 || name.isEmpty() || name.length() > 80)
                throw new IOException("Invalid release metadata for " + app.label + ".");
            releases.add(new Release(app,code,name,hash));
        }
        return releases;
    }
    static HttpsURLConnection connect(String url) throws IOException {
        HttpsURLConnection c = (HttpsURLConnection)new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(45000);
        c.setUseCaches(false);
        c.setInstanceFollowRedirects(false);
        c.setRequestProperty("Cache-Control","no-cache");
        int status = c.getResponseCode();
        if (status != 200) {
            c.disconnect();
            throw new IOException("The release server returned HTTP " + status + ".");
        }
        return c;
    }
    static Report check(Context context) throws Exception {
        HttpsURLConnection c = connect(FEED);
        ByteArrayOutputStream contents = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) { copy(in,contents,null,FEED_LIMIT); }
        finally { c.disconnect(); }
        List<Release> releases = parse(contents.toString("UTF-8"));
        Report result = new Report();
        PackageManager pm = context.getPackageManager();
        for (Release r : releases) {
            PackageInfo installed;
            try { installed = pm.getPackageInfo(r.app.pkg,signatureFlags()); }
            catch (PackageManager.NameNotFoundException absent) { continue; }
            result.installed++;
            if (!signedBy(installed,r.app.certificate)) {
                result.blocked.add(r.app.label);
                continue;
            }
            if (version(installed) < r.version) result.available.add(r);
        }
        return result;
    }
    static long version(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }
    static int signatureFlags() {
        return Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    }
    static boolean signedBy(PackageInfo info,String fingerprint) {
        Signature[] chain;
        if (Build.VERSION.SDK_INT >= 28) {
            if (info.signingInfo == null || info.signingInfo.hasMultipleSigners()) return false;
            chain = info.signingInfo.getSigningCertificateHistory();
        } else { chain = info.signatures; if (chain != null && chain.length != 1) return false; }
        if (chain != null) for (Signature sig : chain)
            if (fingerprint.equals(hex(digest().digest(sig.toByteArray())))) return true;
        return false;
    }
    static File prepare(Context context, Release r) throws Exception {
        File dest = new File(context.getCacheDir(), "suite-" + r.app.filename);
        if (!matches(dest, r.hash)) {
            File temp = new File(context.getCacheDir(), "suite-download.apk");
            HttpsURLConnection connection = connect(BASE + r.app.filename);
            MessageDigest sha = digest();
            try {
                try (InputStream in = connection.getInputStream();
                        OutputStream out = new FileOutputStream(temp)) {
                    copy(in, out, sha, APK_LIMIT);
                }
                if (!r.hash.equals(hex(sha.digest())))
                    throw new IOException(r.app.label + " changed during download. Check again.");
                verifyArchive(context, r, temp);
                if (!temp.renameTo(dest)) throw new IOException("Cannot save the verified update.");
            } finally {
                connection.disconnect();
                temp.delete();
            }
        } else {
            verifyArchive(context, r, dest);
        }
        return dest;
    }

    private static boolean matches(File file, String expected) throws IOException {
        if (!file.isFile()) return false;
        MessageDigest sha = digest();
        try (FileInputStream in = new FileInputStream(file)) {
            copy(in, null, sha, APK_LIMIT);
        }
        return expected.equals(hex(sha.digest()));
    }

    private static void verifyArchive(Context c, Release r, File apk) throws IOException {
        PackageInfo archive =
                c.getPackageManager()
                        .getPackageArchiveInfo(apk.getAbsolutePath(), signatureFlags());
        if (archive == null
                || !r.app.pkg.equals(archive.packageName)
                || version(archive) != r.version
                || !java.util.Objects.equals(r.name, archive.versionName)
                || !signedBy(archive, r.app.certificate))
            throw new IOException(r.app.label + " failed the package, version or publisher check.");
    }

    static void copy(InputStream in,OutputStream out,MessageDigest sha,long limit) throws IOException {
        byte[] buffer = new byte[65536];
        long size = 0;
        int n;
        while ((n = in.read(buffer)) != -1) {
            if (Thread.currentThread().isInterrupted()) throw new InterruptedIOException();
            size += n;
            if (size > limit) throw new IOException("Download exceeded the size limit.");
            if (sha != null) sha.update(buffer,0,n);
            if (out != null) out.write(buffer,0,n);
        }
    }
    private static MessageDigest digest() {
        try { return MessageDigest.getInstance("SHA-256"); }
        catch (NoSuchAlgorithmException e) { throw new AssertionError(e); }
    }
    static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) out.append(Character.forDigit((b >>> 4) & 15,16)).append(Character.forDigit(b & 15,16));
        return out.toString();
    }
}
