#if os(iOS)
import AVKit
import UIKit.UIGestureRecognizerSubclass

// A single edge tap still belongs to AVKit. Recognize the second tap (and every
// consecutive one after it) before AVKit can toggle the controls or zoom.
@MainActor
final class VideoTapSeek: UIGestureRecognizer, UIGestureRecognizerDelegate {
  private let skipSeconds = 5
  private weak var movie: AVPlayerViewController?
  private var initialPoint = CGPoint.zero
  private var lastPoint = CGPoint.zero
  private var lastTime = -1.0
  private var lastSide = 0
  private var total = 0
  private var deadline: Timer?
  private var lastDestination: Double?
  private var seekNumber = 0
  private let badge = UILabel()

  init(movie: AVPlayerViewController) {
    self.movie = movie
    super.init(target: nil, action: nil)
    delegate = self
    delaysTouchesBegan = false
    badge.textAlignment = .center
    badge.textColor = .white
    badge.backgroundColor = UIColor.black.withAlphaComponent(0.7)
    badge.layer.cornerRadius = 12
    badge.clipsToBounds = true
    badge.isUserInteractionEnabled = false
    badge.isAccessibilityElement = false
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    guard let view, let player = movie?.player,
          let duration = player.currentItem?.duration.seconds, duration.isFinite, duration > 0 else { return false }
    let p = touch.location(in: view)
    guard side(at: p) != 0 else { return false }
    // Leave buttons, sliders and menus to AVKit, including its full-screen controls.
    var hit = touch.view
    while let node = hit, node !== view {
      if node is UIControl || node.accessibilityTraits.contains(.button) || node.accessibilityTraits.contains(.adjustable) {
        if node.bounds.width < view.bounds.width * 0.9 || node.bounds.height < view.bounds.height * 0.8 { return false }
      }
      hit = node.superview
    }
    return true
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
    other is UITapGestureRecognizer
  }

  private func side(at p: CGPoint) -> Int {
    guard let bounds = view?.bounds, bounds.contains(p) else { return 0 }
    if p.x < bounds.minX + bounds.width * 0.4 { return -1 }
    if p.x > bounds.minX + bounds.width * 0.6 { return 1 }
    return 0
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    super.touchesBegan(touches, with: event)
    guard numberOfTouches == 1, let touch = touches.first else { state = .failed; return }
    initialPoint = touch.location(in: view)
    deadline?.invalidate()
    deadline = Timer.scheduledTimer(timeInterval: 0.35, target: self, selector: #selector(failPendingTap), userInfo: nil, repeats: false)
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
    super.touchesMoved(touches, with: event)
    guard let touch = touches.first else { return }
    let p = touch.location(in: view)
    if hypot(p.x - initialPoint.x, p.y - initialPoint.y) > 12 { failPendingTap() }
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    super.touchesCancelled(touches, with: event)
    failPendingTap()
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    super.touchesEnded(touches, with: event)
    guard state == .possible, let touch = touches.first else { return }
    let p = touch.location(in: view)
    let direction = side(at: p)
    guard direction != 0, direction == side(at: initialPoint) else { failPendingTap(); return }
    deadline?.invalidate()
    let repeated = direction == lastSide && touch.timestamp - lastTime <= 0.35 &&
      hypot(p.x - lastPoint.x, p.y - lastPoint.y) <= 44
    lastSide = direction
    lastTime = touch.timestamp
    lastPoint = p
    if repeated {
      total += direction * skipSeconds
      state = .recognized
      seek(direction)
    } else {
      total = 0
      deadline = Timer.scheduledTimer(timeInterval: 0.35, target: self, selector: #selector(failPendingTap), userInfo: nil, repeats: false)
    }
  }

  @objc private func failPendingTap() {
    deadline?.invalidate()
    lastSide = 0
    if state == .possible { state = .failed }
  }

  private func seek(_ direction: Int) {
    guard let view, let player = movie?.player, let duration = player.currentItem?.duration.seconds,
          duration.isFinite, duration > 0 else { return }
    let current = lastDestination ?? player.currentTime().seconds
    guard current.isFinite else { return }
    let dest = min(duration, max(0, current + Double(direction * skipSeconds)))
    lastDestination = dest
    seekNumber += 1
    let serial = seekNumber
    player.seek(to: CMTime(seconds: dest, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
      DispatchQueue.main.async {
        guard let self, self.seekNumber == serial else { return }
        self.lastDestination = nil
      }
    }
    badge.text = total > 0 ? "+\(total) s" : "−\(-total) s"
    badge.frame.size = CGSize(width: 88, height: 36)
    badge.center = CGPoint(x: view.bounds.midX + CGFloat(direction) * view.bounds.width * 0.26, y: view.bounds.midY)
    view.addSubview(badge)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.65) { [weak self] in
      guard let self, self.seekNumber == serial else { return }
      self.badge.removeFromSuperview()
    }
  }
}
#endif
