package expo.modules.video

import android.view.GestureDetector
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.Window
import android.widget.FrameLayout
import android.widget.TextView
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import kotlin.math.abs

/** PlayerView receives background touches after its buttons and time bar have handled theirs. */
@androidx.annotation.OptIn(UnstableApi::class)
internal fun PlayerView.installTapSeek(window: Window, owner: VideoView) {
  val skipSeconds = 5
  val levels = VideoLevels(this, window, owner)
  val playerView = this
  val timeout = ViewConfiguration.getDoubleTapTimeout().toLong()
  val slop = ViewConfiguration.get(context).scaledDoubleTapSlop
  val badge = TextView(context).apply {
    setTextColor(android.graphics.Color.WHITE)
    setBackgroundColor(0xB3202020.toInt())
    textSize = 17f
    val padding = (8 * resources.displayMetrics.density).toInt()
    setPadding(padding * 2, padding, padding * 2, padding)
    importantForAccessibility = android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO
    visibility = android.view.View.GONE
  }
  addView(badge, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
  val hideBadge = Runnable { badge.visibility = android.view.View.GONE }
  var lastTap = -timeout
  var lastX = 0f
  var lastY = 0f
  var lastSide = 0
  var total = 0
  var multipleFingers = false
  val singleTap = Runnable { performClick(); lastSide = 0 }

  val detector = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
    override fun onDown(event: MotionEvent): Boolean {
      levels.begin(event.x, event.y)
      return true
    }

    override fun onScroll(first: MotionEvent?, event: MotionEvent, dx: Float, dy: Float): Boolean {
      if (multipleFingers) return false
      removeCallbacks(singleTap)
      lastSide = 0
      levels.drag(event.x, event.y)
      return true
    }

    override fun onSingleTapUp(event: MotionEvent): Boolean {
      if (multipleFingers) return false
      val side = when {
        event.x < width * 0.4f -> -1
        event.x > width * 0.6f -> 1
        else -> 0
      }
      val repeated = side != 0 && lastSide == side && event.eventTime - lastTap <= timeout &&
        abs(lastX - event.x) < slop && abs(lastY - event.y) < slop
      removeCallbacks(singleTap)
      if (repeated) {
        val media = playerView.player
        if (media != null && media.duration > 0 && media.isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)) {
          total += side * skipSeconds
          media.seekTo((media.currentPosition + side * skipSeconds * 1000L).coerceIn(0L, media.duration))
          badge.text = if (total > 0) "+$total s" else "−${-total} s"
          badge.translationX = side * width * 0.26f
          badge.visibility = android.view.View.VISIBLE
          removeCallbacks(hideBadge)
          postDelayed(hideBadge, 650)
        }
      } else {
        total = 0
        if (side == 0) performClick() else postDelayed(singleTap, timeout)
      }
      lastSide = side
      lastTap = event.eventTime
      lastX = event.x
      lastY = event.y
      return true
    }
  })
  detector.setIsLongpressEnabled(false)
  detector.setOnDoubleTapListener(null) // Process every valid tap, including the third and fourth.
  setOnTouchListener { _, event ->
    if (event.actionMasked == MotionEvent.ACTION_DOWN) {
      multipleFingers = false
      // Cloud previews are embedded in a vertically scrolling sheet.
      parent?.requestDisallowInterceptTouchEvent(true)
    }
    if (event.actionMasked == MotionEvent.ACTION_POINTER_DOWN || event.actionMasked == MotionEvent.ACTION_CANCEL) {
      multipleFingers = true
      lastSide = 0
      removeCallbacks(singleTap)
    }
    detector.onTouchEvent(event)
    if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) {
      parent?.requestDisallowInterceptTouchEvent(false)
      levels.end()
    }
    true
  }
}
