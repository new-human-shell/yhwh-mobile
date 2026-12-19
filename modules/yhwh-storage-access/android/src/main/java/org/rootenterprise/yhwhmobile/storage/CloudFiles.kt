package org.rootenterprise.yhwhmobile.storage

import android.net.Uri
import android.os.Build
import android.util.LruCache
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.security.MessageDigest
import java.util.UUID

// Each operation starts at the selected directory. Never use root access or
// accept a remote path as a filesystem URL. Scans and hashing run on Dispatchers.IO.
internal class CloudFiles(uri: String) {
  companion object {
    private val hashes = LruCache<String, String>(20000)
    private const val digits = "0123456789abcdef"
  }
  private val root = File(absolutePath(Uri.parse(uri), "file"))
  init {
    require(OsConstants.S_ISDIR(Os.lstat(root.path).st_mode)) { "Cloud folder is no longer available." }
  }

  private fun type(file: File): Int? = try {
    Os.lstat(file.path).st_mode
  } catch (error: ErrnoException) {
    if (error.errno == OsConstants.ENOENT) null else throw error
  }

  private fun target(path: String, create: Boolean = false): File {
    val parts = path.split('/')
    require(parts.all { it.isNotEmpty() && !it.startsWith('.') && '\\' !in it && '\u0000' !in it })
    var folder = root
    for (name in parts.dropLast(1)) {
      folder = File(folder, name)
      if (create && type(folder) == null) Os.mkdir(folder.path, 0x1c0)
      require(OsConstants.S_ISDIR(Os.lstat(folder.path).st_mode)) { "Expected a regular folder." }
    }
    return File(folder, parts.last())
  }

  private fun sha() = MessageDigest.getInstance("SHA-256")
  private fun hex(data: ByteArray) = buildString {
    append("sha256:")
    for (byte in data) {
      append(digits[(byte.toInt() ushr 4) and 15])
      append(digits[byte.toInt() and 15])
    }
  }

  // Memoize only completed scans. Always hash again before a mutation.
  private fun scanRevision(file: File): String {
    fun stamp(): String? {
      if (Build.VERSION.SDK_INT < 27) return null
      val s = Os.lstat(file.path)
      if (!OsConstants.S_ISREG(s.st_mode) || maxOf(s.st_ctime, s.st_mtime) + 2 >= System.currentTimeMillis() / 1000) return null
      return "${s.st_dev}:${s.st_ino}:${s.st_size}:${s.st_ctime}:${s.st_ctim.tv_nsec}:${s.st_mtime}:${s.st_mtim.tv_nsec}:${file.path}"
    }
    val key = stamp()
    if (key != null) hashes.get(key)?.let { return it }
    val hash = revision(file) ?: throw IOException("File moved.")
    if (key != null && key == stamp()) hashes.put(key, hash)
    return hash
  }

  private fun revision(file: File): String? {
    val mode = type(file) ?: return null
    require(OsConstants.S_ISREG(mode)) { "Expected a regular file." }
    val digest = sha()
    val buffer = ByteArray(65536)
    FileInputStream(file).use { input ->
      while (true) {
        val n = input.read(buffer)
        if (n < 0) break
        digest.update(buffer, 0, n)
      }
    }
    return hex(digest.digest())
  }

  fun list(): List<Map<String, String>> {
    val result = mutableListOf<Map<String, String>>()
    fun visit(folder: File, prefix: String) {
      val children = folder.listFiles() ?: throw IOException("Cannot list ${folder.name}.")
      for (child in children) {
        if (child.name.startsWith('.')) continue
        val path = prefix + child.name
        val mode = Os.lstat(child.path).st_mode
        when {
          OsConstants.S_ISDIR(mode) -> visit(child, "$path/")
          OsConstants.S_ISREG(mode) ->
            result.add(mapOf("path" to path, "rev" to scanRevision(child)))
          else -> throw IOException("Cannot sync links or special files: $path")
        }
      }
    }
    visit(root, "")
    return result
  }

  fun read(path: String, expected: String): ByteArray {
    val file = target(path)
    val stat = Os.lstat(file.path)
    require(OsConstants.S_ISREG(stat.st_mode) && stat.st_size <= 64 * 1024 * 1024) { "Expected a file up to 64 MiB." }
    val bytes = file.readBytes()
    require(hex(sha().digest(bytes)) == expected) { "Changed locally. Will retry." }
    return bytes
  }

  fun write(path: String, expected: String?, bytes: ByteArray): String {
    val dest = target(path, true)
    val rev = hex(sha().digest(bytes))
    val tmp = File.createTempFile(".yhwh-", ".part", dest.parentFile)
    try {
      tmp.outputStream().use { out ->
        out.write(bytes)
        out.fd.sync()
      }
      require(revision(dest) == expected) { "Changed locally. Will retry." }
      if (expected == null) {
        // O_EXCL protects a local file created while the download was running.
        Os.close(Os.open(dest.path, OsConstants.O_WRONLY or OsConstants.O_CREAT or OsConstants.O_EXCL, 0x180))
      }
      try { Os.rename(tmp.path, dest.path) } catch (error: Exception) {
        if (expected == null && dest.length() == 0L) dest.delete()
        throw error
      }
    } finally {
      tmp.delete()
    }
    return rev
  }

  fun trash(path: String, expected: String) {
    val file = target(path)
    val trash = File(root, ".yhwh-trash")
    if (type(trash) == null) Os.mkdir(trash.path, 0x1c0)
    require(OsConstants.S_ISDIR(Os.lstat(trash.path).st_mode))
    val slot = File(trash, UUID.randomUUID().toString())
    Os.mkdir(slot.path, 0x1c0)
    require(revision(file) == expected) { "Changed locally. Will retry." }
    Os.rename(file.path, File(slot, file.name).path)
  }
}
