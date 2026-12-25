import XCTest

final class WorkshopUITests: XCTestCase {
    func testOpenWorkshopFromWelcome() {
        let app = XCUIApplication()
        app.launch()
        let connect = app.buttons["Connect agent"]
        XCTAssertTrue(connect.waitForExistence(timeout: 40), app.debugDescription)
        connect.tap()
        let workshop = app.webViews.firstMatch
        XCTAssertTrue(workshop.waitForExistence(timeout: 15), app.debugDescription)
        let title = workshop.descendants(matching: .any).matching(NSPredicate(format: "label == 'Agent workshop'")).firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 15), app.debugDescription)
        let done = workshop.buttons["Done"].firstMatch
        XCTAssertTrue(done.exists)
        done.tap()
        let home = workshop.descendants(matching: .any).matching(NSPredicate(format: "label == 'My tools'")).firstMatch
        XCTAssertTrue(home.waitForExistence(timeout: 10), app.debugDescription)
    }
}
