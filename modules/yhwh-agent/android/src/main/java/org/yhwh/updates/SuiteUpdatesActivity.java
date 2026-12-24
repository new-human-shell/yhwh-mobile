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
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

import java.lang.ref.WeakReference;

/** Opens from any suite app. Incoming links never start an installation. */
public final class SuiteUpdatesActivity extends Activity {
    private static final int SOURCE = 470;
    private static WeakReference<SuiteUpdatesActivity> visible = new WeakReference<>(null);
    private Button update, check;
    private Switch automatic;
    private TextView status;
    private ProgressBar progress;
    private int sourceAction;
    private boolean initialCheck = true;
    private boolean rendering;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        sourceAction = state == null ? 0 : state.getInt("sourceAction");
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
        check.setOnClickListener(v -> SuiteInstaller.check(this, false, null));
        column.addView(check);
        automatic = new Switch(this);
        automatic.setText("Automatically update installed apps");
        automatic.setPadding(0, gap, 0, gap);
        automatic.setOnCheckedChangeListener((v, enabled) -> {
            if (rendering) return;
            if (enabled && !SuiteInstaller.allowed(this)) requestSource(2);
            else setAutomatic(enabled);
        });
        column.addView(automatic);
        TextView details = new TextView(this);
        details.setText("Automatic updates check the CEO release catalog twice a day on an unmetered connection. Android may ask you to approve individual apps.");
        column.addView(details);
        setContentView(scroll);
        render();
    }
    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putInt("sourceAction",sourceAction);
    }
    @Override protected void onResume() {
        super.onResume();
        visible = new WeakReference<>(this);
        render();
        SharedPreferences prefs = SuiteInstaller.prefs(this);
        int next = prefs.getInt("approvalSession",-1);
        if (next >= 0 && next != prefs.getInt("deliveredApproval",-1) && prefs.getBoolean("waiting",false)) {
            PendingIntent pending = SuiteInstaller.pending(this);
            if (pending != null) {
                prefs.edit().putInt("deliveredApproval",next).commit();
                try { pending.send(); return; } catch (PendingIntent.CanceledException ignored) {}
            }
        }
        if (initialCheck && sourceAction == 0) {
            initialCheck = false;
            SuiteInstaller.check(this,false,null);
        }
    }
    @Override protected void onPause() {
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
    private void render() {
        SharedPreferences p = SuiteInstaller.prefs(this);
        boolean waiting = p.getBoolean("waiting",false);
        boolean active = p.getInt("session",-1) >= 0;
        boolean working = SuiteInstaller.working();
        status.setText(p.getString("message","Checking for updates…"));
        progress.setVisibility(working ? View.VISIBLE : View.GONE);
        update.setText(waiting ? "Finish update" : "Update all");
        update.setEnabled(waiting || (!active && !working && p.getInt("available",-1) != 0));
        check.setEnabled(!working && !active);
        rendering = true;
        automatic.setChecked(SuiteUpdateJob.enabled(this) || sourceAction == 2);
        rendering = false;
    }
    private void install() {
        if (SuiteInstaller.prefs(this).getBoolean("waiting",false)) {
            PendingIntent pending = SuiteInstaller.pending(this);
            if (pending != null) {
                try { pending.send(); return; } catch (PendingIntent.CanceledException ignored) {}
            }
            SuiteInstaller.retryMissingConfirmation(this);
        } else if (SuiteInstaller.allowed(this)) {
            SuiteInstaller.check(this,true,null);
        } else {
            requestSource(1);
        }
    }
    private void requestSource(int action) {
        sourceAction = action;
        try {
            startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getPackageName())), SOURCE);
        } catch (RuntimeException unavailable) {
            sourceAction = 0;
            SuiteInstaller.message(this,"In Android Settings, open Install unknown apps and allow YHWH Mobile.");
            render();
        }
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request,result,data);
        if (request != SOURCE) return;
        int action = sourceAction;
        sourceAction = 0;
        if (!SuiteInstaller.allowed(this)) {
            SuiteInstaller.message(this,"Android needs “Allow from this source” for YHWH Mobile to install updates.");
        } else if (action == 1) {
            SuiteInstaller.check(this,true,null);
        } else if (action == 2) {
            setAutomatic(true);
        }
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
