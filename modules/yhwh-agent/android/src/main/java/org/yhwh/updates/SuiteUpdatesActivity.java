package org.yhwh.updates;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

import java.lang.ref.WeakReference;
import java.util.concurrent.atomic.AtomicBoolean;

/** Opens from any suite app. Incoming links never start an installation. */
public final class SuiteUpdatesActivity extends Activity {
    private static final int SOURCE = 470;
    private static WeakReference<SuiteUpdatesActivity> visible = new WeakReference<>(null);
    private Button update, check;
    private Switch automatic;
    private TextView status;
    private ProgressBar progress;
    private AtomicBoolean foreground;
    private SuiteCatalog.Report displayed;

    private LinearLayout rows;
    private boolean initialCheck = true;
    private boolean rendering;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        setTitle("YHWH app updates");
        ScrollView scroll = new ScrollView(this);
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        int gap = Math.round(20 * getResources().getDisplayMetrics().density);
        column.setPadding(gap, gap, gap, gap);
        scroll.addView(column);
        TextView title = new TextView(this);
        title.setText("YHWH app updates");
        title.setTextSize(26);
        title.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        column.addView(title);
        status = new TextView(this);
        status.setTextSize(17);
        status.setPadding(0, gap, 0, gap);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        column.addView(status);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);
        column.addView(progress);
        update = new Button(this);
        update.setText("Update all");
        update.setOnClickListener(v -> install());
        column.addView(update);
        check = new Button(this);
        check.setText("Check again");
        check.setOnClickListener(v -> SuiteInstaller.check(this));
        column.addView(check);
        TextView hint = new TextView(this);
        hint.setText("Uncheck apps to skip them. Android will ask you to approve installation.");
        column.addView(hint);
        rows = new LinearLayout(this);
        rows.setOrientation(LinearLayout.VERTICAL);
        column.addView(rows);
        automatic = new Switch(this);
        automatic.setText("Automatically check and download");
        automatic.setPadding(0, gap, 0, gap);
        automatic.setOnCheckedChangeListener((v, enabled) -> {
            if (rendering) return;
            setAutomatic(enabled);
        });
        column.addView(automatic);
        TextView details = new TextView(this);
        details.setText("Checks twice a day on an unmetered connection. Automatic downloads never install apps.");
        column.addView(details);
        setContentView(scroll);
        render();
    }
    @Override protected void onResume() {
        super.onResume();
        foreground = new AtomicBoolean(true);
        visible = new WeakReference<>(this);
        render();
        if (initialCheck || SuiteInstaller.prefs(this).contains("session")) {
            initialCheck = false;
            SuiteInstaller.check(this);
        }
    }
    @Override protected void onPause() {
        foreground.set(false);
        if (visible.get() == this) visible.clear();
        super.onPause();
    }
    static void changed() {
        SuiteUpdatesActivity activity = visible.get();
        if (activity != null) activity.render();
    }
    static boolean presentConfirmation(Intent confirm) {
        SuiteUpdatesActivity activity = visible.get();
        if (activity == null || activity.isFinishing()) return false;
        try { activity.startActivity(confirm); return true; }
        catch (RuntimeException e) { return false; }
    }
    private CheckBox selection(SuiteCatalog.Release release, boolean enabled) {
        CheckBox box = new CheckBox(this);
        box.setContentDescription("Include " + release.app.label + " " + release.name);
        box.setChecked(SuiteInstaller.included(this, release));
        box.setEnabled(enabled);
        box.setOnCheckedChangeListener((v, included) -> {
            SuiteInstaller.include(this, release, included);
            render();
        });
        return box;
    }

    private void updateButton(boolean waiting, boolean idle) {
        int total = displayed == null ? 0 : displayed.available.size();
        int count = 0;
        if (displayed != null) {
            for (SuiteCatalog.Release release : displayed.available)
                if (SuiteInstaller.included(this, release)) count++;
        }
        String label = count == total ? "Update All" : "Update selected";
        if (Build.VERSION.SDK_INT < 29 && count > 1) label = "Update first selected app";
        update.setText(waiting ? "Finish update" : label);
        update.setEnabled(waiting || (idle && count > 0));
    }

    private void render() {
        SharedPreferences p = SuiteInstaller.prefs(this);
        boolean waiting = p.getBoolean("waiting",false);
        boolean active = p.getInt("session",-1) >= 0;
        boolean working = SuiteInstaller.working();
        String text = p.getString("message", "Checking for updates…");
        String notice = p.getString("installNotice", "");
        if (!notice.isEmpty()) text = notice + (text.isEmpty() ? "" : "\n" + text);
        status.setText(text);
        progress.setVisibility(working ? View.VISIBLE : View.GONE);
        boolean idle = !working && !active;
        displayed = SuiteInstaller.report();
        updateButton(waiting, idle);
        check.setEnabled(idle);
        rows.removeAllViews();
        if (displayed != null) {
            for (SuiteCatalog.Release release : displayed.available) {
                CheckBox box = selection(release, idle);
                box.setText(release.app.label + " " + release.name + " (" + release.version + ")");
                rows.addView(box);
            }
        }
        rendering = true;
        automatic.setChecked(SuiteUpdateJob.enabled(this));
        rendering = false;
    }
    private void install() {
        if (SuiteInstaller.prefs(this).getBoolean("waiting",false)) {
            PendingIntent pending = SuiteInstaller.pending(this);
            if (pending != null) {
                try { pending.send(); return; } catch (PendingIntent.CanceledException ignored) {}
            }
            SuiteInstaller.clearExpiredConfirmation(this);
        } else if (SuiteInstaller.allowed(this)) {
            SuiteInstaller.submit(this, displayed, null, foreground::get);
        } else {
            requestSource();
        }
    }
    private void requestSource() {
        try {
            startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getPackageName())), SOURCE);
        } catch (RuntimeException unavailable) {
            SuiteInstaller.notice(this, "Android cannot open installation settings for YHWH Mobile.");
            render();
        }
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request,result,data);
        if (request != SOURCE) return;
        SuiteInstaller.notice(this, SuiteInstaller.allowed(this)
                ? "Installation requests are enabled. Review the apps and tap Update to continue."
                : "Android did not grant permission. No installation was requested.");
        render();
    }
    private void setAutomatic(boolean enabled) {
        boolean scheduled = SuiteUpdateJob.configure(this,enabled);
        if (scheduled && enabled && Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},471);
        }
        render();
    }
}
