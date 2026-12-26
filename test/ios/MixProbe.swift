// This app is installed only on the test simulator. It plays a continuous tone
// and counts interruptions from other processes, including the app under test.
import AVFoundation
import UIKit

@main
final class MixProbe: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let status = UILabel()
    private let runID = UUID().uuidString
    private var interruptions = 0
    private var startupError: String?
    private var timer: Timer?

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let screen = UIViewController()
        status.frame = UIScreen.main.bounds
        status.accessibilityIdentifier = "probe-status"
        status.numberOfLines = 0
        screen.view.addSubview(status)
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = screen
        window.makeKeyAndVisible()
        self.window = window
        NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)),
            name: AVAudioSession.interruptionNotification, object: nil)
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback)
            try session.setActive(true)
            let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1)!
            let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4410)!
            buffer.frameLength = buffer.frameCapacity
            for sample in 0..<Int(buffer.frameLength) {
                buffer.floatChannelData![0][sample] = 0.04 * sin(2 * Float.pi * 220 * Float(sample) / 44_100)
            }
            engine.attach(player)
            engine.connect(player, to: engine.mainMixerNode, format: format)
            try engine.start()
            player.scheduleBuffer(buffer, at: nil, options: .loops)
            player.play()
        } catch {
            startupError = error.localizedDescription
        }
        update()
        timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in self?.update() }
        return true
    }

    @objc private func interrupted(_ notification: Notification) {
        if (notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? NSNumber)?.uintValue ==
            AVAudioSession.InterruptionType.began.rawValue {
            interruptions += 1
        }
    }

    private func update() {
        if let startupError {
            status.text = startupError
        } else {
            let frame = player.lastRenderTime.flatMap { player.playerTime(forNodeTime: $0)?.sampleTime } ?? 0
            status.text = "\(runID)|\(interruptions)|\(frame)"
        }
    }
}
