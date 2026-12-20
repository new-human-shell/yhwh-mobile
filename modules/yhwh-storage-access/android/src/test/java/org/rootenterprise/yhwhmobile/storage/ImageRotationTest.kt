package org.rootenterprise.yhwhmobile.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.DataOutputStream
import java.io.File
import java.io.IOException

class ImageRotationTest {
  @get:Rule val files = TemporaryFolder()

  @Test fun turnsComposeWithBothMirroredAndOrdinaryExif() {
    for (cycle in listOf(listOf(1, 6, 3, 8), listOf(2, 7, 4, 5))) {
      for ((index, orientation) in cycle.withIndex()) {
        for (turns in 1..3) {
          assertEquals(cycle[(index + turns) % 4], rotatedOrientation(orientation, turns))
        }
      }
    }
    assertEquals(6, rotatedOrientation(0, 1))
    assertThrows(IllegalArgumentException::class.java) { rotatedOrientation(9, 1) }
    assertThrows(IllegalArgumentException::class.java) { rotatedOrientation(1, 4) }
  }

  // The platform decoder verifies the actual PNG. Only the pre-IDAT chunk
  // headers and bit depth are needed by the animation and precision checks.
  private fun pngHeader(depth: Int, vararg chunks: String): File {
    val file = files.newFile()
    DataOutputStream(file.outputStream()).use { out ->
      out.writeLong(0x89504E470D0A1A0AuL.toLong())
      out.writeInt(13)
      out.writeBytes("IHDR")
      out.writeInt(2)
      out.writeInt(3)
      out.writeByte(depth)
      out.writeLong(0)
      for (type in chunks) {
        out.writeInt(8)
        out.writeBytes(type)
        out.writeLong(0)
        out.writeInt(0)
      }
    }
    return file
  }

  @Test fun stillPngCanBeRotatedWithoutFlatteningAnimatedOrHighDepthPng() {
    checkStaticPng(pngHeader(8, "iTXt", "IDAT"))
    assertThrows(IOException::class.java) { checkStaticPng(pngHeader(8, "iTXt", "acTL", "IDAT")) }
    assertThrows(IllegalArgumentException::class.java) { checkStaticPng(pngHeader(16, "IDAT")) }
    assertThrows(IOException::class.java) { checkStaticPng(pngHeader(8, "tEXt")) }
  }
}
