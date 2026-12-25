import XCTest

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
    func testUnmutedVideoMixesWithBackgroundAppAndHandsOff() throws {
        continueAfterFailure = false
        let probe = XCUIApplication(bundleIdentifier: "org.rootenterprise.yhwhmobilemix.testtone")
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
        // Keep the other app in the background long enough for an interruption
        // notification and for its audio timeline to visibly advance.
        Thread.sleep(forTimeInterval: 1.5)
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
