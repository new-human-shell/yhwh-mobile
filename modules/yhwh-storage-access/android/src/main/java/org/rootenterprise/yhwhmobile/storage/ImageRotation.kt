package org.rootenterprise.yhwhmobile.storage

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.system.Os
import android.system.OsConstants
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile

private const val changedMessage = "This image changed on disk. Reopen it before rotating."
private const val animatedMessage = "Animated images cannot be rotated without losing frames."

// Clockwise in displayed coordinates, including cameras that mirror selfies.
// The two cycles are [1,6,3,8] and [2,7,4,5] in EXIF orientation numbers.
internal fun rotatedOrientation(orientation: Int, turns: Int): Int {
  val clockwise = intArrayOf(6, 6, 7, 8, 5, 2, 3, 4, 1)
  require(orientation in 0..8 && turns in 1..3) { "Invalid image orientation." }
  var result = orientation
  repeat(turns) { result = clockwise[result] }
  return result
}

private fun rotateJpeg(original: File, output: File, turns: Int) {
  original.inputStream().use { input -> output.outputStream().use { input.copyTo(it) } }
  val exif = ExifInterface(output.path)
  val tag = ExifInterface.TAG_ORIENTATION
  val old = exif.getAttributeInt(tag, ExifInterface.ORIENTATION_NORMAL)
  val next = rotatedOrientation(old, turns)
  // Where possible, change only the two existing bytes. This also preserves
  // unknown manufacturer tags, embedded previews and trailing motion data.
  val range = if (Build.VERSION.SDK_INT >= 29) exif.getAttributeRange(tag) else null
  if (range != null && range[1] == 2L && old in 1..8) {
    RandomAccessFile(output, "rw").use { file ->
      file.seek(range[0])
      val value = file.readUnsignedShort()
      require(value == old || value == (old shl 8)) { "Cannot safely update this JPEG's orientation." }
      file.seek(range[0])
      file.writeShort(if (value == old) next else next shl 8)
    }
  } else {
    exif.setAttribute(tag, next.toString())
    exif.saveAttributes()
  }
  if (ExifInterface(output.path).getAttributeInt(tag, 0) != next) throw IOException("Could not save JPEG orientation.")
}

// Android may decode only frame one of an APNG. acTL must precede IDAT.
internal fun checkStaticPng(file: File) {
  RandomAccessFile(file, "r").use { input ->
    input.seek(8)
    while (input.filePointer < input.length()) {
      val size = input.readInt()
      val type = input.readInt()
      require(size >= 0 && size.toLong() + 4 <= input.length() - input.filePointer) { "Incomplete PNG image." }
      when (type) {
        0x6163544c -> throw IOException(animatedMessage) // acTL
        0x49444154 -> return // IDAT
        0x49484452 -> { // IHDR
          require(size == 13) { "Invalid PNG header." }
          input.skipBytes(8)
          require(input.readUnsignedByte() <= 8) { "Rotating a 16-bit PNG would reduce its color depth." }
          input.skipBytes(8)
        }
        else -> input.seek(input.filePointer + size + 4)
      }
    }
    throw IOException("Incomplete PNG image.")
  }
}

private fun imageBounds(file: File): BitmapFactory.Options {
  val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  BitmapFactory.decodeFile(file.path, bounds)
  require(bounds.outWidth > 0 && bounds.outHeight > 0) { "Unable to read the image." }
  return bounds
}

private fun rotatePixels(original: File, output: File, bounds: BitmapFactory.Options, turns: Int) {
  val format = if (bounds.outMimeType == "image/png") {
    checkStaticPng(original)
    Bitmap.CompressFormat.PNG
  } else {
    require(Build.VERSION.SDK_INT >= 30) { "Lossless WebP rotation needs Android 11 or newer." }
    Bitmap.CompressFormat.WEBP_LOSSLESS
  }
  // Two full-size bitmaps coexist briefly. Never downsample the user's original.
  require(bounds.outWidth.toLong() * bounds.outHeight <= Runtime.getRuntime().maxMemory() / 10) {
    "This image is too large to rotate at full resolution."
  }
  val image = if (Build.VERSION.SDK_INT >= 28) {
    ImageDecoder.decodeBitmap(ImageDecoder.createSource(original)) { decoder, info, _ ->
      require(!info.isAnimated) { animatedMessage }
      decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    }
  } else BitmapFactory.decodeFile(original.path) ?: throw IOException("Unable to decode the image.")
  try {
    val matrix = Matrix().apply { setRotate(90f * turns) }
    val rotated = Bitmap.createBitmap(image, 0, 0, image.width, image.height, matrix, false)
    try {
      output.outputStream().use {
        if (!rotated.compress(format, 100, it)) throw IOException("Unable to encode the rotated image.")
      }
      val result = imageBounds(output)
      require(result.outMimeType == bounds.outMimeType && result.outWidth == rotated.width && result.outHeight == rotated.height) {
        "Could not verify the rotated image."
      }
    } finally {
      rotated.recycle()
    }
  } finally {
    image.recycle()
  }
}

internal fun rotateLocalImage(
  context: Context, uri: Uri, turns: Int, expectedSize: Long?, expectedModified: Long?
): Map<String, Any> {
  require(turns in 1..3) { "Choose a quarter, half or three-quarter turn." }
  val path = mutablePath(uri, "file")
  val original = File(path)
  val before = Os.lstat(path)
  require(OsConstants.S_ISREG(before.st_mode) && before.st_nlink == 1L && original.canWrite()) {
    "Choose a writable local image, not a link."
  }
  val modified = original.lastModified()
  require((expectedSize == null || before.st_size == expectedSize) &&
    (expectedModified == null || modified == expectedModified)) { changedMessage }

  // Stage on the same filesystem. Neither a failed write nor a failed rename
  // should ever leave the original truncated or temporarily missing.
  val output = File.createTempFile(".yhwh-rotate-", ".tmp", original.parentFile)
  try {
    val bounds = imageBounds(original)
    when (bounds.outMimeType) {
      "image/jpeg" -> {
        rotateJpeg(original, output, turns)
        val result = imageBounds(output)
        require(result.outMimeType == "image/jpeg" && result.outWidth == bounds.outWidth && result.outHeight == bounds.outHeight) {
          "Could not verify the rotated JPEG."
        }
      }
      "image/png", "image/webp" -> rotatePixels(original, output, bounds, turns)
      else -> throw IOException("Rotation supports JPEG, PNG and still WebP images.")
    }
    RandomAccessFile(output, "rw").use { it.fd.sync() }
    val result = pathMetadata(uri, path, before.st_mode, output.length(), output.lastModified())
    val now = Os.lstat(path)
    require(before.st_ino == now.st_ino && before.st_dev == now.st_dev && before.st_size == now.st_size &&
      before.st_ctime == now.st_ctime && modified == original.lastModified()) { changedMessage }
    Os.rename(output.path, path)
    // Do not publish private app files, or report failure after committing.
    if (!path.startsWith(context.applicationInfo.dataDir + "/")) {
      runCatching { MediaScannerConnection.scanFile(context, arrayOf(path), null, null) }
    }
    return result
  } catch (error: OutOfMemoryError) {
    throw IOException("There is not enough memory to rotate this image at full resolution.", error)
  } finally {
    output.delete()
  }
}
