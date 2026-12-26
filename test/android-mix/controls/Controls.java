package org.yhwh.mixcontrols;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.Activity;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityNodeInfo;

/** Operate Media3's transient buttons without waiting for its updating clock to go idle. */
public final class Controls extends Instrumentation {
    private static final String ID = "org.rootenterprise.yhwhmobile:id/";
    private String control;

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        control = arguments.getString("control");
        start();
    }

    private AccessibilityNodeInfo visible(AccessibilityNodeInfo root, String id) {
        for (AccessibilityNodeInfo node : root.findAccessibilityNodeInfosByViewId(ID + id)) {
            if (node.isVisibleToUser() && node.isEnabled()) return node;
        }
        return null;
    }

    @Override public void onStart() {
        UiAutomation ui = getUiAutomation();
        AccessibilityServiceInfo info = ui.getServiceInfo();
        info.flags |= AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;
        ui.setServiceInfo(info);
        long deadline = SystemClock.uptimeMillis() + 15000;
        long retry = 0;
        while (SystemClock.uptimeMillis() < deadline) {
            AccessibilityNodeInfo root = ui.getRootInActiveWindow();
            if (root != null) {
                if ("position".equals(control)) {
                    AccessibilityNodeInfo position = visible(root, "exo_position");
                    CharSequence clock = position == null ? null : position.getText();
                    if (clock == null) {
                        AccessibilityNodeInfo progress = visible(root, "exo_progress");
                        if (progress != null) clock = progress.getContentDescription();
                    }
                    if (clock != null && clock.toString().matches("(?:[0-9]+:){1,2}[0-5][0-9]")) {
                        Bundle result = new Bundle();
                        result.putString("position", clock.toString());
                        finish(Activity.RESULT_OK, result);
                        return;
                    }
                }
                AccessibilityNodeInfo button = visible(root, control);
                if (button == null && "exo_fullscreen".equals(control)) {
                    button = visible(root, "exo_minimal_fullscreen");
                }
                if (button != null && button.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                    finish(Activity.RESULT_OK, new Bundle());
                    return;
                }
                if (SystemClock.uptimeMillis() >= retry) {
                    AccessibilityNodeInfo player = visible(root, "surface_player_view");
                    if (player == null) player = visible(root, "player_view");
                    AccessibilityNodeInfo overflow = visible(root, "exo_overflow_show");
                    if (player != null && "Show player controls".contentEquals(
                            String.valueOf(player.getContentDescription()))) {
                        player.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                    } else if (overflow != null && "exo_fullscreen".equals(control)) {
                        overflow.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                    }
                    retry = SystemClock.uptimeMillis() + 700;
                }
            }
            SystemClock.sleep(75);
        }
        Bundle result = new Bundle();
        result.putString("error", "Missing native player control " + control);
        finish(Activity.RESULT_CANCELED, result);
    }
}
