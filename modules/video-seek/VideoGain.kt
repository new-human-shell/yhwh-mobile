package expo.modules.video

import android.content.Context
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import java.nio.ByteBuffer
import kotlin.math.roundToInt

// Each video owns its own decoder and gain. Never amplify the device mix.
// ExoPlayer handles 0–100%. Above unity, scale signed samples before playback.
@androidx.annotation.OptIn(UnstableApi::class)
internal class VideoGain : BaseAudioProcessor() {
  @Volatile var multiplier = 1f
  @Volatile private var pcm = false
  val supported get() = pcm

  override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
    pcm = inputAudioFormat.encoding == C.ENCODING_PCM_16BIT
    return if (pcm) inputAudioFormat else AudioProcessor.AudioFormat.NOT_SET
  }

  override fun queueInput(inputBuffer: ByteBuffer) {
    // Before the first sample or after reset, Media3 can use the same
    // EMPTY_BUFFER for input and output. ByteBuffer forbids even an empty self-copy.
    if (!inputBuffer.hasRemaining()) return

    val output = replaceOutputBuffer(inputBuffer.remaining())
    val gain = multiplier
    if (gain == 1f) output.put(inputBuffer)
    else while (inputBuffer.remaining() >= 2) {
      val sample = (inputBuffer.short * gain).roundToInt()
      output.putShort(sample.coerceIn(-32768, 32767).toShort())
    }
    output.flip()
  }

  override fun onReset() {
    pcm = false
  }
}

@androidx.annotation.OptIn(UnstableApi::class)
internal class VideoRenderers(context: Context, private val gain: VideoGain) : DefaultRenderersFactory(context) {
  override fun buildAudioSink(context: Context, enableFloatOutput: Boolean,
                              enableAudioOutputPlaybackParams: Boolean): AudioSink =
    DefaultAudioSink.Builder(context)
      .setEnableFloatOutput(false)
      .setEnableAudioOutputPlaybackParameters(enableAudioOutputPlaybackParams)
      .setAudioProcessors(arrayOf<AudioProcessor>(gain))
      .build()
}
