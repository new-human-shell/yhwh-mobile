package expo.modules.video

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.Window
import android.view.WindowManager
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.accessibility.AccessibilityManager
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.SeekBar
import android.widget.TextView
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import kotlin.math.abs
import kotlin.math.roundToInt

/** Both Expo surfaces use the same player and carry the video's brightness across windows. */
@androidx.annotation.OptIn(UnstableApi::class)
internal class VideoLevels(
  private val surface: PlayerView,
  private val window: Window,
  private val owner: VideoView
) : View.OnAttachStateChangeListener {
  private val context = surface.context
  private fun dp(value: Int) = (value * context.resources.displayMetrics.density).roundToInt()
  private fun shade() = GradientDrawable().apply {
    cornerRadius = dp(24).toFloat()
    setColor(0xB3000000.toInt())
  }

  private val speaker = ImageButton(context).apply {
    background = shade()
    setColorFilter(Color.WHITE)
    contentDescription = "Video volume"
  }
  private val slider = SeekBar(context).apply {
    contentDescription = "Video volume level"
    layoutDirection = View.LAYOUT_DIRECTION_LTR
    rotation = -90f
    background = shade()
    setPadding(dp(16), 0, dp(16), 0)
    // A fixed midpoint tick shows where ordinary volume ends.
    thumbTintList = ColorStateList.valueOf(Color.WHITE)
    progressTintList = thumbTintList
    progressBackgroundTintList = ColorStateList.valueOf(0x66FFFFFF)
    max = 200
    visibility = View.GONE
  }
  private val unity = TextView(context).apply {
    background = shade()
    textSize = 11f
    text = "100% ━"
    setTextColor(Color.WHITE)
    gravity = Gravity.CENTER
    minWidth = dp(48)
    minHeight = dp(40)
    contentDescription = "Reset video volume to 100%"
    setOnClickListener {
      setVolume(1f)
      scheduleDismiss()
    }
    visibility = View.GONE
  }
  private val hint = TextView(context).apply {
    textSize = 16f
    setTextColor(Color.WHITE)
    setPadding(dp(16), dp(8), dp(16), dp(8))
    background = shade()
    visibility = View.GONE
  }
  private val clearHint = Runnable { hint.visibility = View.GONE }
  private val dismiss = Runnable { slider.visibility = View.GONE; unity.visibility = View.GONE }
  private var tracking = false
  private var startX = 0f
  private var startY = 0f
  private var startLevel = 0f
  private var vertical: Boolean? = null
  private var previousBrightness: Float? = null
  // Only the embedded player owns these changes. Expo handles its separate
  // fullscreen activity. A cloud movie may live inside a dialog window.
  private var restoreBars: (() -> Unit)? = null

  @Suppress("DEPRECATION")
  private fun fitWindow() {
    if (surface !== owner.playerView || !surface.isAttachedToWindow) return
    val root = surface.rootView
    if (root.width <= root.height) {
      restoreBars?.invoke()
      restoreBars = null
      return
    }
    if (Build.VERSION.SDK_INT >= 30) {
      val controller = surface.windowInsetsController ?: return
      val status = WindowInsets.Type.statusBars()
      val navigation = WindowInsets.Type.navigationBars()
      if (restoreBars == null) {
        val insets = surface.rootWindowInsets ?: return
        val prior = controller.systemBarsBehavior
        val visible = (if (insets.isVisible(status)) status else 0) or
          (if (insets.isVisible(navigation)) navigation else 0)
        restoreBars = {
          controller.systemBarsBehavior = prior
          if (visible != 0) controller.show(visible)
        }
      }
      controller.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      controller.hide(status or navigation)
    } else {
      val prior = root.systemUiVisibility
      if (restoreBars == null) restoreBars = { root.systemUiVisibility = prior }
      root.systemUiVisibility = prior or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
        View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
    }
  }

  private val focusListener = android.view.ViewTreeObserver.OnWindowFocusChangeListener { focused ->
    if (focused) {
      fitWindow()
      owner.videoBrightness?.let { applyBrightness(it) }
      syncVolume()
    }
  }

  init {
    surface.addView(speaker, FrameLayout.LayoutParams(dp(48), dp(48), Gravity.TOP or Gravity.RIGHT).apply {
      rightMargin = dp(12)
      topMargin = dp(10)
    })
    // Rotate the native control, including hit testing and its accessible range.
    surface.addView(slider, FrameLayout.LayoutParams(dp(156), dp(48), Gravity.TOP or Gravity.RIGHT))
    surface.addView(unity, FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.RIGHT).apply {
      rightMargin = dp(60)
    })
    surface.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
      fitWindow()
      val length = (surface.height - dp(120)).coerceIn(dp(80), dp(156))
      if (slider.layoutParams.width != length) {
        slider.layoutParams = slider.layoutParams.apply { width = length }
      }
      val offset = (length - dp(48)) / 2f
      slider.translationX = offset - dp(12)
      slider.translationY = offset + dp(62)
      unity.translationY = length / 2f + dp(62) - unity.measuredHeight / 2f
    }
    unity.addOnLayoutChangeListener { v, _, _, _, _, _, _, _, _ ->
      v.translationY = slider.layoutParams.width / 2f + dp(62) - v.measuredHeight / 2f
    }
    surface.addView(hint, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
    surface.addOnAttachStateChangeListener(this)
    speaker.visibility = if (surface.isControllerFullyVisible) View.VISIBLE else View.GONE
    surface.setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { visibility ->
      speaker.visibility = visibility
      if (visibility == View.VISIBLE) syncVolume() else if (!tracking) dismiss.run()
    })
    speaker.setOnClickListener {
      syncVolume()
      surface.showController()
      slider.visibility = if (slider.visibility == View.VISIBLE) View.GONE else View.VISIBLE
      unity.visibility = slider.visibility
      if (slider.visibility == View.VISIBLE) show("Volume", volume())
      scheduleDismiss()
    }
    slider.setOnTouchListener { view, _ ->
      view.parent?.requestDisallowInterceptTouchEvent(true)
      false
    }
    slider.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
      override fun onStartTrackingTouch(bar: SeekBar) {
        tracking = true
        surface.removeCallbacks(dismiss)
      }
      override fun onProgressChanged(bar: SeekBar, progress: Int, fromUser: Boolean) {
        if (fromUser) setVolume(progress / 100f)
      }
      override fun onStopTrackingTouch(bar: SeekBar) {
        tracking = false
        surface.showController()
        scheduleDismiss()
      }
    })
    syncVolume()
  }

  private fun scheduleDismiss() {
    surface.removeCallbacks(dismiss)
    val accessibility = context.getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager
    if (slider.visibility == View.VISIBLE && !accessibility.isTouchExplorationEnabled) {
      surface.postDelayed(dismiss, 3500)
    }
  }

  private fun show(label: String, value: Float) {
    val boost = value > 1f
    hint.setTextColor(if (boost) 0xFFFFC060.toInt() else Color.WHITE)
    hint.text = "$label ${(value * 100).roundToInt()}%" + if (boost) " · Boost" else ""
    hint.visibility = View.VISIBLE
    surface.removeCallbacks(clearHint)
    surface.postDelayed(clearHint, 900)
  }

  private fun volume(): Float {
    val level = surface.player?.volume ?: 1f
    val gain = owner.videoPlayer?.videoGain
    return level * (gain?.takeIf { it.supported }?.multiplier ?: 1f)
  }

  private fun syncVolume() {
    val volume = volume()
    val color = ColorStateList.valueOf(if (volume > 1f) 0xFFFFC060.toInt() else Color.WHITE)
    slider.progressTintList = color
    slider.thumbTintList = color
    slider.progress = (volume * 100).roundToInt()
    if (android.os.Build.VERSION.SDK_INT >= 30) {
      speaker.stateDescription = "${slider.progress}%"
      slider.stateDescription = speaker.stateDescription
    }
    speaker.setImageResource(if (volume == 0f) android.R.drawable.ic_lock_silent_mode else android.R.drawable.ic_lock_silent_mode_off)
  }

  private fun setVolume(value: Float) {
    val player = surface.player ?: return
    val gain = owner.videoPlayer?.videoGain
    val level = value.coerceIn(0f, if (gain?.supported == true) 2f else 1f)
    gain?.multiplier = level.coerceAtLeast(1f)
    player.volume = level.coerceAtMost(1f)
    syncVolume()
    show(if (value > level) "Boost unavailable · Volume" else "Volume", level)
  }

  // A cloud preview can belong to a Dialog, whose window differs from the Activity.
  private fun brightness() = (surface.rootView.layoutParams as? WindowManager.LayoutParams)?.screenBrightness
    ?: window.attributes.screenBrightness

  private fun applyBrightness(level: Float) {
    if (previousBrightness == null) previousBrightness = brightness()
    val decor = surface.rootView
    val params = decor.layoutParams as? WindowManager.LayoutParams
    if (decor !== window.decorView && params != null) {
      if (!decor.isAttachedToWindow || decor.parent == null) return
      params.screenBrightness = level
      window.windowManager.updateViewLayout(decor, params)
    } else {
      window.attributes = window.attributes.apply { screenBrightness = level }
    }
  }

  fun begin(x: Float, y: Float) {
    dismiss.run()
    vertical = null
    startX = x
    startY = y
  }

  // GestureDetector already filtered out tap jitter. Lock the axis and side once.
  fun drag(x: Float, y: Float) {
    val light = startX < surface.width / 2f
    if (vertical == null) {
      vertical = abs(y - startY) > abs(x - startX)
      if (vertical != true) return
      startLevel = if (light) {
        brightness().takeIf { it >= 0f }
          ?: (Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128) / 255f)
      } else volume()
    }
    if (vertical != true) return
    val range = if (light) 1f else 2f
    val level = (startLevel + range * (startY - y) / (surface.height * 0.6f).coerceAtLeast(1f))
      .coerceIn(0f, range)
    startLevel = level
    startY = y
    if (light) {
      owner.videoBrightness = level
      applyBrightness(level)
      show("Brightness", level)
    } else setVolume(level)
  }

  fun end() {
    if (vertical == true) {
      surface.removeCallbacks(clearHint)
      surface.postDelayed(clearHint, 800)
    }
  }

  override fun onViewAttachedToWindow(view: View) {
    view.viewTreeObserver.addOnWindowFocusChangeListener(focusListener)
    owner.videoBrightness?.let { applyBrightness(it) }
  }

  override fun onViewDetachedFromWindow(view: View) {
    view.viewTreeObserver.removeOnWindowFocusChangeListener(focusListener)
    restoreBars?.invoke()
    restoreBars = null
    previousBrightness?.let { applyBrightness(it) }
    previousBrightness = null
    surface.removeCallbacks(dismiss)
    surface.removeCallbacks(clearHint)
    dismiss.run()
    clearHint.run()
  }
}
