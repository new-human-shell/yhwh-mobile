import XCTest
import UIKit

final class WorkshopUITests: XCTestCase {
    func testOpenWorkshopFromWelcome() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()
        let connect = app.buttons["Connect agent"]
        XCTAssertTrue(connect.waitForExistence(timeout: 40), app.debugDescription)
        connect.tap()
        let workshop = app.webViews.firstMatch
        XCTAssertTrue(workshop.waitForExistence(timeout: 15), app.debugDescription)
        // A cold WebKit process can present the view before the accessibility
        // tree for its bundled document is ready.
        let title = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Agent workshop'")).firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 90), app.debugDescription)
        let done = app.buttons["Done"].firstMatch
        XCTAssertTrue(done.waitForExistence(timeout: 30), app.debugDescription)
        done.tap()
        let home = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'My tools'")).firstMatch
        XCTAssertTrue(home.waitForExistence(timeout: 45), app.debugDescription)
    }
}

final class MixedVideoUITests: XCTestCase {
    /// The fixture has eight equal-width color stripes encoding the current
    /// second. Read the displayed frames directly, independent of AVKit chrome.
    private func movieSecond(_ shot: XCUIScreenshot) -> Int? {
        guard let image = shot.image.cgImage else { return nil }
        var pixels = [UInt8](repeating: 0, count: 8 * 60 * 4)
        let sampled = pixels.withUnsafeMutableBytes { memory -> Bool in
            let bitmapInfo = CGImageAlphaInfo.noneSkipLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
            guard let ctx = CGContext(data: memory.baseAddress, width: 8, height: 60,
                                      bitsPerComponent: 8, bytesPerRow: 32, space: CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: bitmapInfo) else { return false }
            ctx.interpolationQuality = .none
            ctx.draw(image, in: CGRect(x: 0, y: 0, width: 8, height: 60))
            return true
        }
        guard sampled else { return nil }
        var counts: [Int: Int] = [:]
        for row in 15..<45 {
            let start = row * 32
            guard Int(pixels[start+1]) > max(Int(pixels[start]), Int(pixels[start+2])) + 40 else { continue }
            var value = 0
            var valid = true
            for bit in 0..<7 {
                let i = start + (bit+1) * 4
                let r = Int(pixels[i]), g = Int(pixels[i+1]), b = Int(pixels[i+2])
                if max(r, b) <= g + 40 || abs(r - b) <= 40 { valid = false; break }
                if r > b { value |= 1 << bit }
            }
            if valid { counts[value, default: 0] += 1 }
        }
        return counts.max(by: { $0.value < $1.value })?.key
    }

    private func clock(_ view: XCUIElement) throws -> (Int, TimeInterval) {
        let deadline = ProcessInfo.processInfo.systemUptime + 10
        var shot: XCUIScreenshot
        repeat {
            let start = ProcessInfo.processInfo.systemUptime
            shot = view.screenshot()
            if let seconds = movieSecond(shot) {
                return (seconds, (start + ProcessInfo.processInfo.systemUptime) / 2)
            }
            Thread.sleep(forTimeInterval: 0.2)
        } while ProcessInfo.processInfo.systemUptime < deadline
        add(XCTAttachment(screenshot: shot))
        throw NSError(domain: "Video seek test", code: 1,
                      userInfo: [NSLocalizedDescriptionKey: "No playback clock in the rendered movie"])
    }

    private func checkSeekGestures(_ view: XCUIElement) throws {
        var (before, firstTime) = try clock(view)
        for (fraction, jump) in [(CGFloat(0.77), 10.0), (CGFloat(0.23), -10.0)] {
            view.coordinate(withNormalizedOffset: CGVector(dx: fraction, dy: 0.5)).doubleTap()
            Thread.sleep(forTimeInterval: 1)
            let (after, lastTime) = try clock(view)
            let delta = Double(after - before) - (lastTime - firstTime)
            XCTAssertEqual(delta, jump, accuracy: 3,
                           "Seek moved the rendered movie from \(before)s to \(after)s")
            (before, firstTime) = (after, lastTime)
        }
    }

    private func checkLevels(_ app: XCUIApplication, _ view: XCUIElement) throws {
        let button = app.buttons["Video volume"]
        if !button.exists {
            // Restore controls if the simulator took longer than the fade delay.
            view.coordinate(withNormalizedOffset: CGVector(dx: 0.50, dy: 0.30)).tap()
        }
        XCTAssertTrue(button.waitForExistence(timeout: 5), app.debugDescription)
        let slider = app.sliders["Video volume level"]
        XCTAssertFalse(slider.exists, "Slider opened without a tap and can intercept seek gestures")
        let initial = try XCTUnwrap(button.value as? String)
        button.tap()
        XCTAssertTrue(slider.waitForExistence(timeout: 2))
        XCTAssertEqual(button.value as? String, initial, "Opening the slider muted the video")
        let top = slider.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.08))
        let middle = slider.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        middle.press(forDuration: 0.1, thenDragTo: top)
        let boosted = try XCTUnwrap(button.value as? String)
        XCTAssertGreaterThan(Int(boosted.dropLast()) ?? 0, 100)
        let reset = app.buttons["Reset video volume to 100%"]
        XCTAssertTrue(reset.exists)
        reset.tap()
        XCTAssertEqual(button.value as? String, "100%")
        let lower = slider.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.75))
        middle.press(forDuration: 0.1, thenDragTo: lower)
        let reduced = try XCTUnwrap(button.value as? String)
        XCTAssertNotEqual(reduced, initial)
        button.tap()

        func swipeUp(_ x: CGFloat) {
            let start = view.coordinate(withNormalizedOffset: CGVector(dx: x, dy: 0.68))
            let end = view.coordinate(withNormalizedOffset: CGVector(dx: x, dy: 0.26))
            start.press(forDuration: 0.05, thenDragTo: end)
        }
        swipeUp(0.22)
        XCTAssertEqual(button.value as? String, reduced, "Brightness changed the video volume")
        swipeUp(0.78)
        XCTAssertNotEqual(button.value as? String, reduced)
    }

    func testUnmutedVideoMixesWithBackgroundAppAndHandsOff() throws {
        continueAfterFailure = false
        let probe = XCUIApplication(bundleIdentifier: "org.rootenterprise.yhwhmobile.testtone")
        probe.launch()
        let status = probe.staticTexts["probe-status"]
        XCTAssertTrue(status.waitForExistence(timeout: 10), probe.debugDescription)
        let running = NSPredicate(format: "label MATCHES %@", "[^|]+\\|0\\|[1-9][0-9]{3,}")
        let initial = XCTNSPredicateExpectation(predicate: running, object: status)
        XCTAssertEqual(XCTWaiter.wait(for: [initial], timeout: 10), .completed, status.label)
        let before = status.label.components(separatedBy: "|")
        let id = try XCTUnwrap(before.first)
        let beforeFrame = try XCTUnwrap(Int64(before.last ?? ""))

        let app = XCUIApplication()
        app.launchArguments.append("-SeedMixVideo")
        app.launch()
        let home = app.buttons["~, device home"]
        XCTAssertTrue(home.waitForExistence(timeout: 45), app.debugDescription)
        home.tap()
        let movie = app.buttons["mix-check.mp4"]
        XCTAssertTrue(movie.waitForExistence(timeout: 10), app.debugDescription)
        movie.tap()
        let playing = app.descendants(matching: .any)["video-playing"].firstMatch
        XCTAssertTrue(playing.waitForExistence(timeout: 12), app.debugDescription)
        // Test the slider immediately, before a seek can hide a startup overlay.
        // Report independent seek, slider and background audio failures together.
        continueAfterFailure = true
        do { try checkLevels(app, playing) }
        catch { XCTFail("Volume controls: \(error)") }
        do { try checkSeekGestures(playing) }
        catch { XCTFail("Seek gestures: \(error)") }
        continueAfterFailure = false
        let title = app.buttons["media-title"]
        XCTAssertTrue(title.waitForExistence(timeout: 5), app.debugDescription)
        XCTAssertEqual(title.label, "mix-check.mp4")
        title.tap()
        XCTAssertTrue(title.label.hasSuffix("/Documents/TestMovies/mix-check.mp4"), title.label)
        title.tap()
        XCTAssertEqual(title.label, "mix-check.mp4")
        XCTAssertTrue(playing.exists)
        probe.activate()
        XCTAssertTrue(status.waitForExistence(timeout: 10), probe.debugDescription)
        let after = status.label.components(separatedBy: "|")
        XCTAssertEqual(after.count, 3, status.label)
        XCTAssertEqual(after.first, id, "The background app relaunched.")
        XCTAssertEqual(after.dropFirst().first, "0", "The other app was interrupted.")
        let afterFrame = try XCTUnwrap(Int64(after.last ?? ""))
        XCTAssertGreaterThan(afterFrame - beforeFrame, 44_100, "The other audio timeline stalled.")
        probe.terminate()

        app.activate()
        let handoff = app.buttons["System viewer"]
        XCTAssertTrue(handoff.waitForExistence(timeout: 10), app.debugDescription)
        handoff.tap()
        // Quick Look hides its chrome during playback. Its preview and movie
        // stay in the accessibility hierarchy when the dismiss button fades.
        let preview = app.otherElements["QLPreviewControllerView"].firstMatch
        XCTAssertTrue(preview.waitForExistence(timeout: 30), app.debugDescription)
        let video = preview.descendants(matching: .any).matching(NSPredicate(format: "label == 'Video'")).firstMatch
        XCTAssertTrue(video.waitForExistence(timeout: 30), app.debugDescription)
    }
}
