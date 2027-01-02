package org.rootenterprise.yhwhmobile.storage

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.system.Os
import android.system.OsConstants
import android.util.Base64
import android.util.Size
import androidx.core.content.FileProvider
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

private const val storageSettingsRequestCode = 9256
private const val permissionReviewRequestCode = 9257
private const val thumbnailPixels = 192
private val imageVariables = listOf("IMAGE_PATH", "IMAGE_PATH_IS_RECURSIVE", "PREFIX", "PREFIXES")

class YhwhStorageAccessModule : Module() {
  private var pendingRequest: Promise? = null
  private val root = RootFilesystem()

  // Only the explicit, user-submitted Shell path action calls this, under the
  // app's regular UID. Browsing as root never grants root to this process.
  private suspend fun evaluateShellPath(expression: String, cwd: String?, home: String?, environment: Map<String, String>): String {
    val context = appContext.applicationContext
    val output = File.createTempFile("shell-path-", ".out", context.cacheDir)
    try {
      val script = "exec >\"\$1\" 2>/dev/null || exit 2\n" +
        "set -- $expression\n[ \"\$#\" -eq 1 ] && [ -n \"\$1\" ] || exit 2\nprintf '%s\\000' \"\$1\"\n"
      val builder = ProcessBuilder("/system/bin/sh", "-c", script, "yhwh", output.absolutePath)
        .directory(cwd?.let(::File)?.takeIf { it.isDirectory && it.canExecute() } ?: context.filesDir)
      builder.environment()["HOME"] = home ?: context.filesDir.absolutePath
      for (name in imageVariables) environment[name]?.let { builder.environment()[name] = it }
      val process = builder.start()
      val status = try {
        process.outputStream.close()
        withTimeoutOrNull(10_000) { runInterruptible { process.waitFor() } }
          ?: throw IOException("The shell did not return a path within 10 seconds.")
      } finally {
        process.destroy()
      }
      if (status != 0 || output.length() !in 2L..4097L) {
        throw IOException("The shell expression must produce one path.")
      }
      val result = output.readText()
      if (!result.endsWith('\u0000') || result.indexOf('\u0000') != result.lastIndex) {
        throw IOException("The shell expression must produce one path.")
      }
      return result.dropLast(1)
    } finally {
      output.delete()
    }
  }

  override fun definition() = ModuleDefinition {
    Name("YhwhStorageAccess")

    AsyncFunction("imageEnvironment") {
      imageVariables.mapNotNull { name -> System.getenv(name)?.let { name to it } }.toMap()
    }

    AsyncFunction("evaluateShellPath") Coroutine { expression: String, cwd: String?, home: String?, environment: Map<String, String> ->
      withContext(Dispatchers.IO) { evaluateShellPath(expression, cwd, home, environment) }
    }

    AsyncFunction("getHome") {
      sharedStorageHome()
    }

    AsyncFunction("requestRoot") Coroutine { ->
      withContext(Dispatchers.IO) { root.request() }
    }

    AsyncFunction("releaseRoot") {
      root.release()
    }

    AsyncFunction("localFolderSummary") Coroutine { folderUri: String, showHidden: Boolean, extensions: Set<String> ->
      withContext(Dispatchers.IO) { localFolderSummary(Uri.parse(folderUri), showHidden, extensions) }
    }

    AsyncFunction("listFolder") Coroutine { folderUri: String ->
      withContext(Dispatchers.IO) {
        val uri = Uri.parse(folderUri)
        when (uri.scheme) {
          "file" -> listLocalFolder(uri)
          "content" -> listDocumentFolder(appContext.applicationContext.contentResolver, uri)
          rootScheme -> root.list(uri)
          else -> null
        }
      }
    }

    AsyncFunction("statPath") Coroutine { pathUri: String ->
      withContext(Dispatchers.IO) {
        val uri = Uri.parse(pathUri)
        if (uri.scheme == rootScheme) root.stat(uri) else localMetadata(absolutePath(uri, "file"))
      }
    }

    AsyncFunction("rotateImage") Coroutine { uri: String, turns: Int, size: Double?, modified: Double? ->
      withContext(Dispatchers.IO) {
        rotateLocalImage(appContext.applicationContext, Uri.parse(uri), turns, size?.toLong(), modified?.toLong())
      }
    }

    AsyncFunction("canonicalPath") Coroutine { pathUri: String ->
      withContext(Dispatchers.IO) {
        val uri = Uri.parse(pathUri)
        if (uri.scheme == rootScheme) root.canonical(uri) else canonicalLocalPath(uri)
      }
    }

    AsyncFunction("createPathChild") Coroutine { parentUri: String, name: String, directory: Boolean ->
      withContext(Dispatchers.IO) {
        val parent = Uri.parse(parentUri)
        if (parent.scheme == rootScheme) root.create(parent, name, directory)
        else createLocalChild(parent, name, directory)
      }
    }

    AsyncFunction("readFilePrefix") Coroutine { pathUri: String, maxBytes: Int ->
      withContext(Dispatchers.IO) {
        require(maxBytes in 1..(maxEditorBytes + 1)) { "Invalid editor size limit." }
        val uri = Uri.parse(pathUri)
        if (uri.scheme == rootScheme) root.readPrefix(uri, maxBytes)
        else inputStream(uri).use { input ->
          val buffer = ByteArray(maxBytes)
          var size = 0
          while (size < maxBytes) {
            val count = input.read(buffer, size, maxBytes - size)
            if (count == -1) break
            size += count
          }
          if (size == maxBytes) buffer else buffer.copyOf(size)
        }
      }
    }

    AsyncFunction("writeRootBytes") Coroutine { pathUri: String, bytes: ByteArray ->
      withContext(Dispatchers.IO) { root.writeEditorBytes(Uri.parse(pathUri), bytes) }
    }

    AsyncFunction("deletePath") Coroutine { pathUri: String ->
      withContext(Dispatchers.IO) {
        val uri = Uri.parse(pathUri)
        if (uri.scheme == rootScheme) root.delete(uri) else deleteLocalPath(uri)
      }
    }

    AsyncFunction("movePath") Coroutine { sourceUri: String, parentUri: String, name: String ->
      withContext(Dispatchers.IO) {
        val source = Uri.parse(sourceUri)
        val parent = Uri.parse(parentUri)
        if (source.scheme == rootScheme) root.move(source, parent, name)
        else moveLocalPath(source, parent, name)
      }
    }

    AsyncFunction("copyPathContents") Coroutine { sourceUri: String, targetUri: String ->
      withContext(Dispatchers.IO) { copyPathContents(Uri.parse(sourceUri), Uri.parse(targetUri)) }
    }

    AsyncFunction("copyPathLink") Coroutine { sourceUri: String, parentUri: String, name: String ->
      withContext(Dispatchers.IO) {
        val source = Uri.parse(sourceUri)
        val parent = Uri.parse(parentUri)
        val target = if (source.scheme == rootScheme) root.readLink(source)
        else Os.readlink(absolutePath(source, "file"))
        if (parent.scheme == rootScheme) {
          root.createLink(parent, name, target)
        } else {
          val path = childPath(absolutePath(parent, "file"), name)
          Os.symlink(target, path)
          localMetadata(path)
        }
      }
    }

    AsyncFunction("pdfPage") Coroutine { fileUri: String, page: Int ->
      withContext(Dispatchers.IO) { pdfPage(Uri.parse(fileUri), page) }
    }

    AsyncFunction("videoThumbnail") Coroutine { fileUri: String ->
      withContext(Dispatchers.IO) { videoThumbnail(Uri.parse(fileUri)) }
    }

    AsyncFunction("sharedContentUri") Coroutine { fileUri: String ->
      withContext(Dispatchers.IO) { sharedContentUri(Uri.parse(fileUri)) }
    }

    Function("createSharedChild") { parentUri: String, name: String, directory: Boolean ->
      createLocalChild(Uri.parse(parentUri), name, directory).getValue("uri") as String
    }

    // ACTION_VIEW is single-file. Only an explicit Share action uses the
    // multi-stream contract, always through the system chooser.
    AsyncFunction("shareFiles") { contentUris: List<String>, mime: String ->
      val activity = appContext.throwingActivity
      val uris = ArrayList(contentUris.map { Uri.parse(it) })
      require(uris.size > 1 && uris.all { it.scheme == "content" }) { "Choose at least two readable files." }
      val clips = ClipData.newRawUri(null, uris.first())
      for (uri in uris.drop(1)) clips.addItem(ClipData.Item(uri))
      val send = Intent(Intent.ACTION_SEND_MULTIPLE).apply {
        type = mime
        clipData = clips
        putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      try {
        activity.startActivity(Intent.createChooser(send, "Share files"))
        true
      } catch (_: ActivityNotFoundException) {
        false
      } catch (_: SecurityException) {
        throw IOException("The storage provider did not allow sharing these files. Try opening one at a time.")
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("openFile") { contentUri: String, mimeType: String, chooser: Boolean, name: String ->
      val activity = appContext.throwingActivity
      val uri = Uri.parse(contentUri)
      require(uri.scheme == "content") { "Opening a document requires a content URI." }
      val view = Intent(Intent.ACTION_VIEW).apply {
        setDataAndTypeAndNormalize(uri, mimeType)
        clipData = ClipData.newRawUri(name, uri)
        putExtra(Intent.EXTRA_TITLE, name)
        if (mimeType.startsWith("video/") || mimeType.startsWith("audio/")) {
          putExtra("title", name) // VLC's PLAY_EXTRA_ITEM_TITLE
        }
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }

      if (chooser && activity.packageManager.queryIntentActivities(view, PackageManager.MATCH_DEFAULT_ONLY).isEmpty()) {
        return@AsyncFunction "no-handler"
      }

      if (runCatching { offerVlcAccess(activity, view, chooser) }.getOrDefault(false)) {
        return@AsyncFunction "offer-vlc"
      }
      try {
        activity.startActivity(if (chooser) Intent.createChooser(view, "Open in") else view)
        "opened"
      } catch (_: ActivityNotFoundException) {
        "no-handler"
      } catch (_: SecurityException) {
        "cannot-grant"
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("hasVlc") { hasVlc(appContext.applicationContext) }

    AsyncFunction("openStorageSettings") { target: String, promise: Promise ->
      showSettings(target, permissionReviewRequestCode, promise)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("requestHome") { promise: Promise ->
      val existing = sharedStorageHome()
      if (existing != null || Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
        promise.resolve(existing)
      } else {
        showSettings("yhwh", storageSettingsRequestCode, promise)
      }
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, (requestCode) ->
      if (requestCode == storageSettingsRequestCode || requestCode == permissionReviewRequestCode) {
        val promise = pendingRequest
        pendingRequest = null
        if (requestCode == storageSettingsRequestCode) promise?.resolve(sharedStorageHome())
        else promise?.resolve()
      }
    }

    OnDestroy {
      pendingRequest?.resolve()
      pendingRequest = null
      root.release()
    }
  }

  private fun showSettings(target: String, code: Int, promise: Promise) {
    if (pendingRequest != null) {
      promise.reject("ERR_SETTINGS_IN_PROGRESS", "Storage settings are already open.", null)
      return
    }
    pendingRequest = promise
    try {
      openStorageSettings(appContext.throwingActivity, target, code)
    } catch (error: Exception) {
      pendingRequest = null
      promise.reject("ERR_STORAGE_SETTINGS_UNAVAILABLE", error.message ?: "Could not open storage settings.", error)
    }
  }

  private fun copyPathContents(source: Uri, target: Uri) {
    when {
      source.scheme == rootScheme && target.scheme == rootScheme -> root.copy(source, target)
      source.scheme == rootScheme -> root.read(source) { input ->
        outputStream(target).use { input.copyTo(it) }
      }
      target.scheme == rootScheme -> inputStream(source).use { input ->
        root.write(target) { input.copyTo(it) }
      }
      else -> throw IOException("Choose a root path for this transfer.")
    }
  }

  private fun inputStream(uri: Uri): InputStream = when (uri.scheme) {
    "file" -> regularFile(uri).inputStream()
    "content" -> appContext.applicationContext.contentResolver.openInputStream(uri)
      ?: throw IOException("Cannot read $uri.")
    else -> throw IOException("Cannot read $uri.")
  }

  private fun outputStream(uri: Uri): OutputStream = when (uri.scheme) {
    "file" -> regularFile(uri).outputStream()
    "content" -> appContext.applicationContext.contentResolver.openOutputStream(uri, "wt")
      ?: throw IOException("Cannot write $uri.")
    else -> throw IOException("Cannot write $uri.")
  }

  private fun regularFile(uri: Uri): File {
    val path = absolutePath(uri, "file")
    if (!OsConstants.S_ISREG(Os.stat(path).st_mode)) throw IOException("$path is not a regular file.")
    return File(path)
  }

  // Render only a staged cloud document, never a path supplied by the server.
  // The preview owns this temporary directory and removes it on close.
  private fun pdfPage(uri: Uri, index: Int): Map<String, Any> {
    val file = regularFile(uri).canonicalFile
    val dir = requireNotNull(file.parentFile)
    require(dir.name.startsWith("view-") && dir.parentFile == appContext.applicationContext.cacheDir.canonicalFile)
    ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
      PdfRenderer(descriptor).use { renderer ->
        require(index in 0 until renderer.pageCount) { "Page unavailable." }
        val image = File(dir, ".page-$index.png")
        if (!image.exists()) renderer.openPage(index).use { page ->
          val scale = 1920.0 / maxOf(page.width, page.height).coerceAtLeast(1)
          val bitmap = Bitmap.createBitmap((page.width * scale).toInt().coerceAtLeast(1),
            (page.height * scale).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
          try {
            bitmap.eraseColor(Color.WHITE)
            page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            image.outputStream().use {
              if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) throw IOException("Unable to render page.")
            }
          } catch (e: Exception) {
            image.delete()
            throw e
          } finally {
            bitmap.recycle()
          }
        }
        return mapOf("uri" to Uri.fromFile(image).toString(), "pages" to renderer.pageCount)
      }
    }
  }

  private fun videoThumbnail(uri: Uri): String? {
    val context = appContext.applicationContext
    val provided = if (uri.scheme == "content" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      runCatching { context.contentResolver.loadThumbnail(uri, Size(thumbnailPixels, thumbnailPixels), null) }.getOrNull()
    } else null
    val bitmap = provided ?: runCatching {
      val retriever = MediaMetadataRetriever()
      try {
        if (uri.scheme == "file") retriever.setDataSource(requireNotNull(uri.path))
        else retriever.setDataSource(context, uri)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
          retriever.getScaledFrameAtTime(-1L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, thumbnailPixels, thumbnailPixels)
        } else {
          val frame = retriever.frameAtTime ?: return null
          val scale = minOf(1.0, thumbnailPixels.toDouble() / maxOf(frame.width, frame.height))
          Bitmap.createScaledBitmap(frame, (frame.width * scale).toInt().coerceAtLeast(1),
            (frame.height * scale).toInt().coerceAtLeast(1), true).also { if (it !== frame) frame.recycle() }
        }
      } finally {
        retriever.release()
      }
    }.getOrNull() ?: return null

    return try {
      val bytes = ByteArrayOutputStream()
      if (bitmap.compress(Bitmap.CompressFormat.JPEG, 78, bytes)) {
        "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
      } else null
    } finally {
      bitmap.recycle()
    }
  }

  private fun sharedContentUri(uri: Uri): String? {
    val home = sharedStorageHome() ?: return null
    if (uri.scheme != "file" || uri.path == null) return null
    val root = File(requireNotNull(Uri.parse(home).path)).canonicalFile
    val target = File(requireNotNull(uri.path)).canonicalFile
    if (!target.path.startsWith(root.path + File.separator)) return null
    if (!target.isFile || !target.canRead()) throw IOException("${target.name} is no longer available.")
    val context = appContext.applicationContext
    return FileProvider.getUriForFile(context, "${context.packageName}.shared-files", target).toString()
  }

  @Suppress("DEPRECATION")
  private fun sharedStorageHome(): String? {
    val context = appContext.reactContext ?: return null
    val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      Environment.isExternalStorageManager()
    } else {
      context.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED &&
        context.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
    }
    if (!granted) {
      return null
    }

    val root = Environment.getExternalStorageDirectory()
    return if (root.isDirectory && root.canRead()) Uri.fromFile(root).toString() else null
  }
}
