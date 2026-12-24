package org.rootenterprise.yhwhmobile.storage

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import org.rootenterprise.yhwhmobile.storage.YhwhSharedFileProvider.VLC

@Suppress("DEPRECATION")
private fun vlcPermissions(context: Context): List<String>? = try {
  context.packageManager.getPackageInfo(VLC, PackageManager.GET_PERMISSIONS)
    .requestedPermissions?.toList() ?: emptyList()
} catch (_: PackageManager.NameNotFoundException) {
  null
}

internal fun hasVlc(context: Context) = vlcPermissions(context) != null

// Android doesn't expose another app's isExternalStorageManager(). Offer setup
// once for a potential VLC user without ordinary video access. Never block play.
@Suppress("DEPRECATION")
internal fun offerVlcAccess(context: Context, view: Intent, chooser: Boolean): Boolean {
  if (view.type?.startsWith("video/") != true ||
      view.data?.authority != "${context.packageName}.shared-files") return false
  val pm = context.packageManager
  val prefs = context.getSharedPreferences("video-access", Context.MODE_PRIVATE)
  val permission = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_VIDEO
    else Manifest.permission.READ_EXTERNAL_STORAGE
  if (pm.checkPermission(permission, VLC) == PackageManager.PERMISSION_GRANTED) {
    if (prefs.contains("offered")) prefs.edit().remove("offered").apply()
    return false
  }
  if (prefs.getBoolean("offered", false)) return false
  if (!chooser) {
    val handler = pm.resolveActivity(view, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName
    if (handler != VLC && handler != "android") return false
  }
  if (pm.resolveActivity(Intent(view).setPackage(VLC), PackageManager.MATCH_DEFAULT_ONLY) == null) return false
  prefs.edit().putBoolean("offered", true).apply()
  return true
}

internal fun openStorageSettings(activity: Activity, target: String, code: Int) {
  require(target in setOf("yhwh", "vlc", "vlc-details"))
  val own = target == "yhwh"
  val permissions = if (own) emptyList() else checkNotNull(vlcPermissions(activity)) { "VLC is not installed." }
  val uri = Uri.fromParts("package", if (own) activity.packageName else VLC, null)
  val candidates = mutableListOf<Intent>()
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && target != "vlc-details" &&
      (own || Manifest.permission.MANAGE_EXTERNAL_STORAGE in permissions)) {
    candidates.add(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, uri))
    candidates.add(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
  }
  candidates.add(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, uri))
  for (intent in candidates) {
    try {
      activity.startActivityForResult(intent, code)
      return
    } catch (_: ActivityNotFoundException) {
      // Some device settings apps only offer the list.
    } catch (_: SecurityException) {
      // A device policy may block a specific settings page.
    }
  }
  throw ActivityNotFoundException("Open Android Settings → Apps → ${if (own) "YHWH" else "VLC"} to allow storage access.")
}
