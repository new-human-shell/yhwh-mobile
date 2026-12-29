#if os(iOS)
import AVKit

// Keep AVKit's transport controls. Only the speaker and its open slider own
// touches. The pan is on the player surface so taps and scrubbing still work.
@MainActor
final class VideoLevels: UIView, UIGestureRecognizerDelegate {
  private weak var movie: AVPlayerViewController?
  private let speaker = UIButton(type: .custom)
  private let slider = UISlider()
  private let readout = UILabel()
  private lazy var pan = UIPanGestureRecognizer(target: self, action: #selector(drag(_:)))
  private var playerObserver: NSKeyValueObservation?
  private var muteObserver: NSKeyValueObservation?
  private var draggingBrightness = false
  private var initialLevel: CGFloat = 0
  private weak var adjustedScreen: UIScreen?
  private var previousBrightness: CGFloat = 0
  private var appliedBrightness: CGFloat = 0

  init(movie: AVPlayerViewController) {
    self.movie = movie
    super.init(frame: .zero)
    autoresizingMask = [.flexibleWidth, .flexibleHeight]
    pan.maximumNumberOfTouches = 1
    pan.delegate = self
    let shade = UIColor.black.withAlphaComponent(0.62)
    speaker.backgroundColor = shade
    speaker.layer.cornerRadius = 22
    speaker.tintColor = .white
    speaker.accessibilityLabel = "Video volume"
    speaker.accessibilityHint = "Show or hide the volume slider"
    speaker.addTarget(self, action: #selector(toggleVolume), for: .touchUpInside)
    slider.backgroundColor = shade
    slider.layer.cornerRadius = 22
    slider.minimumTrackTintColor = .white
    slider.maximumTrackTintColor = UIColor.white.withAlphaComponent(0.35)
    slider.accessibilityLabel = "Video volume level"
    slider.transform = CGAffineTransform(rotationAngle: -.pi / 2)
    slider.addTarget(self, action: #selector(changeVolume), for: .valueChanged)
    slider.addTarget(self, action: #selector(scheduleHide), for: [.touchUpInside, .touchUpOutside, .touchCancel])
    slider.isHidden = true
    readout.textAlignment = .center
    readout.textColor = .white
    readout.font = .monospacedDigitSystemFont(ofSize: 16, weight: .medium)
    readout.backgroundColor = shade
    readout.layer.cornerRadius = 16
    readout.clipsToBounds = true
    readout.isHidden = true
    addSubview(speaker)
    addSubview(slider)
    addSubview(readout)
    NotificationCenter.default.addObserver(self, selector: #selector(restoreBrightness),
                                           name: UIApplication.willResignActiveNotification, object: nil)
    NotificationCenter.default.addObserver(self, selector: #selector(showSpeaker),
                                           name: UIAccessibility.voiceOverStatusDidChangeNotification, object: nil)
    // AVKit can also provide a system mute control. Show the same slider
    // when it changes the mute state, without affecting the device volume.
    playerObserver = movie.observe(\.player, options: [.initial, .new]) { [weak self] _, _ in
      DispatchQueue.main.async { self?.watchPlayer() }
    }
  }

  required init?(coder: NSCoder) { fatalError("Use init(movie:)") }

  func install(in surface: UIView) {
    frame = surface.bounds
    surface.addSubview(self)
    surface.addGestureRecognizer(pan)
    showSpeaker()
  }

  private func watchPlayer() {
    refreshVolume()
    muteObserver = movie?.player?.observe(\.isMuted, options: [.old, .new]) { [weak self] player, change in
      // Expo reapplies the initial mute setting at startup. Keep the movie
      // clear for seek and volume gestures until a real mute change occurs.
      guard let old = change.oldValue, let new = change.newValue, old != new else { return }
      DispatchQueue.main.async { [weak player] in
        guard let self, let player, self.movie?.player === player, self.window != nil else { return }
        self.refreshVolume()
        self.slider.isHidden = false
        self.scheduleHide()
      }
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let area = bounds.inset(by: safeAreaInsets)
    let x = area.maxX - 30
    speaker.frame = CGRect(x: x - 22, y: area.midY - 22, width: 44, height: 44)
    slider.bounds.size = CGSize(width: min(186, max(88, area.height - 96)), height: 44)
    slider.center = CGPoint(x: x - 50, y: area.midY)
    readout.frame = CGRect(x: area.midX - 52, y: area.midY - 20, width: 104, height: 40)
  }

  override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
    (speaker.alpha > 0 && speaker.frame.contains(point)) || (!slider.isHidden && slider.frame.contains(point))
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil { restoreBrightness() }
    else {
      refreshVolume()
      showSpeaker()
    }
  }

  @objc private func restoreBrightness() {
    // Respect a manual change in Control Center made since the last drag.
    if let screen = adjustedScreen, abs(screen.brightness - appliedBrightness) < 0.01 {
      screen.brightness = previousBrightness
    }
    adjustedScreen = nil
  }

  private var volume: Float {
    guard let player = movie?.player, !player.isMuted else { return 0 }
    return player.volume
  }

  private func refreshVolume() {
    let value = volume
    let icon = value == 0 ? "speaker.slash.fill" : (value < 0.5 ? "speaker.wave.1.fill" : "speaker.wave.3.fill")
    speaker.setImage(UIImage(systemName: icon), for: .normal)
    speaker.accessibilityValue = "\(Int((value * 100).rounded()))%"
    if !slider.isTracking { slider.value = value }
  }

  @objc private func toggleVolume() {
    refreshVolume()
    slider.isHidden.toggle()
    scheduleHide()
  }

  @objc private func changeVolume() {
    setVolume(slider.value)
    scheduleHide()
  }

  private func setVolume(_ value: Float) {
    guard let player = movie?.player else { return }
    player.volume = value
    if player.isMuted && value > 0 { player.isMuted = false }
    refreshVolume()
  }

  @objc private func scheduleHide() {
    showSpeaker()
    NSObject.cancelPreviousPerformRequests(withTarget: self, selector: #selector(hideLevels), object: nil)
    perform(#selector(hideLevels), with: nil, afterDelay: slider.isHidden ? 0.85 : 3.5)
  }

  @objc private func showSpeaker() {
    speaker.layer.removeAllAnimations()
    speaker.alpha = 1
    NSObject.cancelPreviousPerformRequests(withTarget: self, selector: #selector(fadeSpeaker), object: nil)
    if !UIAccessibility.isVoiceOverRunning {
      perform(#selector(fadeSpeaker), with: nil, afterDelay: 4)
    }
  }

  @objc private func fadeSpeaker() {
    guard !slider.isTracking, !speaker.isTracking, pan.state != .changed else { return }
    UIView.animate(withDuration: 0.25) { self.speaker.alpha = 0 }
  }

  @objc private func hideLevels() {
    if slider.isTracking || pan.state == .changed { return }
    if !UIAccessibility.isVoiceOverRunning { slider.isHidden = true }
    readout.isHidden = true
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    // Even a tap that belongs to AVKit wakes the speaker. Don't add a tap
    // recognizer that would compete with native controls and double-tap seek.
    showSpeaker()
    var hit = touch.view
    while let node = hit, node !== superview {
      if node === self || node is UIControl || node.accessibilityTraits.contains(.adjustable)
          || node.accessibilityTraits.contains(.button) {
        if node === self || node.bounds.width < bounds.width * 0.9 || node.bounds.height < bounds.height * 0.8 {
          return false
        }
      }
      hit = node.superview
    }
    return true
  }

  override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    guard gestureRecognizer === pan else { return true }
    let translation = pan.translation(in: self)
    return abs(translation.y) > abs(translation.x) && movie?.player != nil
  }

  // A vertical drag starting on the movie takes precedence over a containing
  // scroll view and the native swipe-to-dismiss gesture.
  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                         shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
    other is UIPanGestureRecognizer
  }

  @objc private func drag(_ gesture: UIPanGestureRecognizer) {
    guard let screen = window?.windowScene?.screen else { return }
    let delta = gesture.translation(in: self)
    switch gesture.state {
    case .began:
      draggingBrightness = gesture.location(in: self).x - delta.x < bounds.midX
      initialLevel = draggingBrightness ? screen.brightness : CGFloat(volume)
      slider.isHidden = true
    case .changed: break
    default:
      scheduleHide()
      return
    }
    let level = min(1, max(draggingBrightness ? 0.01 : 0, initialLevel - delta.y / max(1, bounds.height * 0.65)))
    if draggingBrightness {
      if adjustedScreen == nil {
        adjustedScreen = screen
        previousBrightness = screen.brightness
      }
      screen.brightness = level
      appliedBrightness = screen.brightness
    } else {
      setVolume(Float(level))
    }
    let icon = draggingBrightness ? "☀" : "♪"
    readout.text = "\(icon)  \(Int((level * 100).rounded()))%"
    readout.isHidden = false
  }
}
#endif
