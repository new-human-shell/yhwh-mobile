package expo.modules.video

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessingPipeline
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.util.UnstableApi
import com.google.common.collect.ImmutableList
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

@androidx.annotation.OptIn(UnstableApi::class)
class VideoGainTest {
  @Test fun pollingBeforeFirstSampleWorksOnOpenAndReopen() {
    val gain = VideoGain()
    val pipeline = AudioProcessingPipeline(ImmutableList.of(gain))
    repeat(2) {
      pipeline.configure(AudioProcessor.AudioFormat(48000, 2, C.ENCODING_PCM_16BIT))
      pipeline.flush(AudioProcessor.StreamMetadata.DEFAULT)
      assertTrue(pipeline.isOperational)
      // Media3 queues its shared EMPTY_BUFFER when the player polls before decoding.
      assertFalse(pipeline.output.hasRemaining())

      fun playFrame(left: Int, right: Int) {
        val input = ByteBuffer.allocateDirect(4).order(ByteOrder.nativeOrder())
        input.putShort(1000).putShort(-20000).flip()
        pipeline.queueInput(input)
        assertFalse(input.hasRemaining())
        val output = pipeline.output
        assertEquals(left, output.short.toInt())
        assertEquals(right, output.short.toInt())
        assertFalse(pipeline.output.hasRemaining())
      }
      playFrame(1000, -20000)
      gain.multiplier = 2f
      playFrame(2000, -32768)
      gain.multiplier = 1f
      pipeline.queueEndOfStream()
      assertTrue(pipeline.isEnded)
      pipeline.reset()
    }
  }
}
