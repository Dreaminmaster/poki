import XCTest

/// True black-box verification of the Memory → Recent Updates → Source path.
/// Unlike a hosted XCTest/UIView walk, XCUIApplication sees SwiftUI's virtual
/// accessibility controls and taps the same navigation links as the owner.
final class MemorySourceNavigationUITests: XCTestCase {
    private let marker = "Synthetic saved source transcript"
    private let draft = "Synthetic unsent composer draft"

    private func launchFixture(liveTask: Bool = false) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += ["-pokiUITestMemorySource", "YES", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        if liveTask { app.launchArguments += ["-pokiUITestLiveTask", "YES"] }
        app.launch()
        return app
    }

    private func screenshot(_ app: XCUIApplication, name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    private func openSource(_ app: XCUIApplication) {
        let row = app.descendants(matching: .any)
            .matching(NSPredicate(format: "identifier BEGINSWITH %@", "memory.openChange.")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20), "Recent Updates must show the synthetic memory row")
        XCTAssertTrue(row.isHittable, "The real Recent Updates row must be available for a tap")
        screenshot(app, name: "Memory Recent Updates before opening row")
        row.tap()

        var source = app.descendants(matching: .any)["memory.source.conversation"].firstMatch
        if !source.waitForExistence(timeout: 6) {
            // If the first synthesized tap did not navigate, tap the actual
            // visible note text, not an arbitrary point or a test-only route.
            let note = app.staticTexts["Synthetic source memory"].firstMatch
            if note.exists, !note.frame.isEmpty, app.frame.contains(note.frame),
               app.navigationBars["Recent Updates"].exists {
                app.coordinate(withNormalizedOffset: .zero)
                    .withOffset(CGVector(dx: note.frame.midX - app.frame.minX,
                                         dy: note.frame.midY - app.frame.minY)).tap()
            }
        }
        if !source.waitForExistence(timeout: 4) {
            // Run #52 exposed the actual About You page and its source button,
            // but SwiftUI inherited the page's accessibility identifier on
            // every child. Require the note and source field, then use the
            // one conversation button with the observed label and page ID.
            let note = app.staticTexts["Synthetic source memory"]
            let field = app.staticTexts["Source"]
            let candidates = app.buttons.matching(NSPredicate(format:
                "identifier == %@ AND label BEGINSWITH %@", "memory.page.about", "Poki, "))
            if note.exists, field.exists, candidates.count == 1 {
                source = candidates.firstMatch
            }
        }
        guard source.waitForExistence(timeout: 12) else {
            screenshot(app, name: "Memory item missing Source link")
            XCTFail("The actual Memory Source link must appear on the item: \(app.debugDescription)")
            return
        }
        for _ in 0..<6 where !source.isHittable && !app.frame.contains(source.frame) { app.swipeUp() }
        guard !source.frame.isEmpty, app.frame.contains(source.frame) else {
            XCTFail("The owner must be able to reach the actual Source link")
            return
        }
        app.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: source.frame.midX - app.frame.minX,
                                 dy: source.frame.midY - app.frame.minY)).tap()

        let target = app.staticTexts[marker]
        XCTAssertTrue(target.waitForExistence(timeout: 12), "Opening Source must reveal the saved message, not merely its title")
        screenshot(app, name: "Memory Source actual saved transcript")
        XCTAssertTrue(target.exists)
    }

    private func verifyDraftAfterClosing(_ app: XCUIApplication, expectRunning: Bool) {
        let close = app.buttons["details.done"]
        // The read-only source preview is pushed on Settings' own stack.
        // Return through real back buttons until its Close button is exposed;
        // don't assume a root-only toolbar stays visible on a pushed page.
        for _ in 0..<6 where !close.isHittable {
            // SwiftUI may expose its navigation BackButton in the global
            // accessibility tree, not as a child of a UIKit navigationBar
            // (observed on iPhone after opening the saved transcript).
            let back = app.buttons["BackButton"]
            guard back.exists && back.isHittable else { break }
            back.tap()
        }
        XCTAssertTrue(close.waitForExistence(timeout: 10), "Settings must stay presented until the owner closes it")
        XCTAssertTrue(close.isHittable, "The source preview must let the owner return and close Settings")
        close.tap()
        let original = app.staticTexts["Active synthetic chat"]
        XCTAssertTrue(original.waitForExistence(timeout: 12), "The active chat must remain after the source preview")
        let editor = app.textViews.matching(NSPredicate(format: "value CONTAINS %@", draft)).firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 10), "The unsent draft must survive the Memory navigation")
        XCTAssertTrue(editor.value as? String == draft)
        // The narrow preview must not cancel the *genuine* held model task.
        // A wide idle view must not spuriously start one either.
        XCTAssertEqual(app.buttons["composer.main"].label, expectRunning ? "Stop" : "Send")
    }


    /// End-to-end search: use the real Settings row, system search field, and
    /// search-result button. No direct navigation or test-only scroll invocation.
    private func searchForMessage(_ phrase: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += ["-pokiUITestConversationSearch", "YES",
                                "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let conversations = app.descendants(matching: .any)["details.searchConversations"]
        // Settings gained more rows in 0.5.0. SwiftUI's lazy list may not
        // expose Archived Conversations until the owner scrolls it into view.
        guard app.navigationBars["Settings"].waitForExistence(timeout: 20) else {
            screenshot(app, name: "Settings failed to open")
            XCTFail("Settings must open before searching")
            return app
        }
        for _ in 0..<6 {
            if conversations.exists && conversations.isHittable { break }
            // Scroll within the presented Settings content, not the underlying
            // conversations collection view (which is also in the accessibility tree).
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.78))
            let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.35))
            start.press(forDuration: 0.05, thenDragTo: end)
        }
        screenshot(app, name: "Settings Archived Conversations entry")
        guard conversations.exists && conversations.isHittable else {
            XCTFail("Archived Conversations must be reachable by scrolling Settings")
            return app
        }
        conversations.tap()
        // On iPhone the native SwiftUI .searchable control can start collapsed.
        // Exercise the owner's pull-to-reveal gesture before treating it as absent.
        let search = app.searchFields.firstMatch
        if !search.waitForExistence(timeout: 3) {
            let list = app.collectionViews.firstMatch
            if list.exists { list.swipeDown() } else { app.swipeDown() }
        }
        // Newer iOS navigation layouts can also expose an explicit Search action.
        if !search.exists {
            let reveal = app.buttons.matching(
                NSPredicate(format: "label ==[c] %@", "Search")
            ).firstMatch
            if reveal.exists && reveal.isHittable { reveal.tap() }
        }
        screenshot(app, name: "Conversations native search control")
        guard search.waitForExistence(timeout: 10) else {
            XCTFail("Conversations must expose native search after the owner's reveal gestures")
            return app
        }
        search.tap()
        search.typeText(phrase)
        let result = app.buttons["search.message"].firstMatch
        XCTAssertTrue(result.waitForExistence(timeout: 20), "A full-text matching message must be listed")
        screenshot(app, name: "Conversation search matching result")
        result.tap()
        let target = app.staticTexts[phrase]
        XCTAssertTrue(target.waitForExistence(timeout: 15), "Search must open the matching transcript message")
        // Run #51 screenshots and accessibility frames show the exact static
        // text fully visible at y=170, despite isHittable being false. A
        // noninteractive message is not required to accept a tap.
        let visible = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            guard target.exists, target.identifier.hasPrefix("chat.entry."),
                  app.keyboards.count == 0 else { return false }
            let frame = target.frame
            let window = app.frame
            let composer = app.textViews["capsule.field"]
            let top = window.minY + 120
            let bottom = composer.exists ? min(window.maxY - 60, composer.frame.minY - 8) : window.maxY - 90
            guard bottom > top, !frame.isEmpty else { return false }
            let viewport = CGRect(x: window.minX, y: top, width: window.width, height: bottom - top)
            return viewport.contains(frame)
        }, object: target)
        let settled = XCTWaiter.wait(for: [visible], timeout: 12)
        if settled != .completed {
            let diagnostics = XCTAttachment(string: """
                target: \(target.debugDescription)
                target frame: \(target.frame)
                app frame: \(app.frame)
                keyboards: \(app.keyboards.count)
                hierarchy:
                \(app.debugDescription)
                """)
            diagnostics.name = "Exact search target viewport diagnostics"
            diagnostics.lifetime = .keepAlways
            add(diagnostics)
        }
        XCTAssertEqual(settled, .completed,
                       "The exact matching message must settle within the viewport")
        screenshot(app, name: "Conversation search exact message in viewport")
        return app
    }

    func testConversationSearchOpensNormalMessageAtExactHit() throws {
        let app = searchForMessage("Synthetic ordinary search needle")
        defer { app.terminate() }
        XCTAssertFalse(app.staticTexts["Synthetic unrelated approval greeting"].exists,
                       "An ordinary result must not expose the hidden opening greeting")
    }

    func testConversationSearchRevealsSelectedGreetingOnly() throws {
        let app = searchForMessage("Synthetic greeting search needle")
        defer { app.terminate() }
        XCTAssertFalse(app.staticTexts["Synthetic unrelated approval greeting"].exists,
                       "Selecting an opening greeting must not expose unrelated opening content")
    }

    func testOwnerBackupSystemPickerImportsArchivedConversation() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-pokiUITestOwnerBackupPicker", "YES",
                                "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        defer { app.terminate() }

        let more = app.buttons["memory.more"]
        guard more.waitForExistence(timeout: 20) else {
            XCTFail("Memory must expose its real More menu")
            return
        }
        XCTAssertFalse(app.staticTexts["Synthetic owner backup import marker"].exists,
                       "The fixture must not import the backup before the owner selects it")
        more.tap()
        let importAction = app.buttons["Import Memory"].firstMatch
        // #51's actual recording showed the menu open for 15s while the
        // virtual button failed its hittability predicate. Use its rendered
        // frame for a real touch, requiring the resulting picker to appear.
        func tapVisibleFrame(_ element: XCUIElement) -> Bool {
            guard element.exists else { return false }
            let frame = element.frame
            let bounds = app.frame
            guard !frame.isEmpty, bounds.contains(frame) else { return false }
            app.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: frame.midX - bounds.minX, dy: frame.midY - bounds.minY)).tap()
            return true
        }
        let importText = app.staticTexts["Import Memory"].firstMatch
        guard importAction.waitForExistence(timeout: 15) || importText.exists else {
            screenshot(app, name: "Import Memory action missing")
            XCTFail("Memory must expose its real Import Memory action: \(app.debugDescription)")
            return
        }
        screenshot(app, name: "Owner Memory import menu")
        guard tapVisibleFrame(importText) || tapVisibleFrame(importAction) else {
            XCTFail("The visible Import Memory action must have a usable frame")
            return
        }

        // The independent PickerProbe control imported a real JSON on
        // iOS 27.0; the identical test failed on 27.2. Reuse its successful
        // native grid-cell navigation, without search or list-mode changes.
        let fileName = "Poki-owner-backup-fixture"
        let filePredicate = NSPredicate(format: "identifier BEGINSWITH[c] %@ OR label BEGINSWITH[c] %@",
                                       fileName, fileName)
        let folderPredicate = NSPredicate(format: "identifier == %@ OR label BEGINSWITH %@",
                                          "Poki, Container", "Poki, ")
        func cell(_ predicate: NSPredicate) -> XCUIElement {
            app.collectionViews.matching(identifier: "File View").cells.matching(predicate).firstMatch
        }
        let browse = app.tabBars.buttons["Browse"]
        guard browse.waitForExistence(timeout: 20) else {
            XCTFail("Import Memory must present the real system picker: \(app.debugDescription)")
            return
        }
        screenshot(app, name: "Owner backup system document picker")
        if browse.isHittable { browse.tap() }
        if !cell(folderPredicate).exists && !cell(filePredicate).exists {
            let location = app.cells.matching(NSPredicate(format: "label BEGINSWITH %@", "On My iPhone")).firstMatch
            if location.waitForExistence(timeout: 8) {
                _ = tapVisibleFrame(location)
            } else if app.buttons["On My iPhone"].exists {
                _ = tapVisibleFrame(app.buttons["On My iPhone"])
            }
        }
        if !cell(filePredicate).exists {
            let folder = cell(folderPredicate)
            guard folder.waitForExistence(timeout: 15), tapVisibleFrame(folder) else {
                screenshot(app, name: "Owner backup local container unavailable")
                XCTFail("The real local Poki folder must be visible: \(app.debugDescription)")
                return
            }
        }
        let file = cell(filePredicate)
        guard file.waitForExistence(timeout: 20) else {
            screenshot(app, name: "Owner backup file unavailable after folder navigation")
            XCTFail("The verified JSON must be visible in the system picker: \(app.debugDescription)")
            return
        }
        screenshot(app, name: "Owner backup real JSON before selection")
        guard tapVisibleFrame(file) else {
            XCTFail("The actual file must have a visible touch target")
            return
        }

        let note = app.staticTexts["Synthetic owner backup import marker"]
        guard note.waitForExistence(timeout: 20) else {
            screenshot(app, name: "Owner backup after selection")
            XCTFail("Selecting the file must import its Memory note")
            return
        }
        let summary = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "app's saved sessions")).firstMatch
        for _ in 0..<5 where !summary.exists { app.swipeUp() }
        XCTAssertTrue(summary.waitForExistence(timeout: 10), "The owner import should report that saved sessions were restored")
        screenshot(app, name: "Owner backup successful import")

        // Find the newly imported conversation through the actual archive search.
        let back = app.buttons["BackButton"]
        guard back.waitForExistence(timeout: 10), back.isHittable else {
            XCTFail("The owner must be able to return to Settings")
            return
        }
        back.tap()
        let archive = app.descendants(matching: .any)["details.searchConversations"]
        // Run #58 recorded a successful import and a return to Settings,
        // but the archive row was below the initial viewport. SwiftUI List
        // virtualizes its off-screen rows; scroll before requiring existence.
        screenshot(app, name: "Settings after successful owner import")
        for _ in 0..<8 {
            if archive.exists && archive.isHittable { break }
            let list = app.collectionViews.firstMatch
            if list.exists && list.isHittable { list.swipeUp() } else { app.swipeUp() }
        }
        guard archive.waitForExistence(timeout: 10), archive.isHittable else {
            screenshot(app, name: "Archive row unavailable after Settings scrolling")
            XCTFail("Settings must expose archived conversations after scrolling: \(app.debugDescription)")
            return
        }
        screenshot(app, name: "Owner opens Archived Conversations")
        archive.tap()
        // Run #61 actually sent "continue", but ChatContinuation intentionally
        // excludes archived rows from resume candidates. This synthetic backup
        // is archived. Exercise the owner's existing Unarchive action, rather
        // than silently changing archive policy or altering the backup.
        let archivedRows = app.buttons.matching(identifier: "archived.row")
        let archivedTask = archivedRows.firstMatch
        guard archivedTask.waitForExistence(timeout: 15),
              archivedRows.count == 1,
              archivedTask.label.contains("Synthetic archived owner backup task") ||
              archivedTask.staticTexts["Synthetic archived owner backup task"].exists else {
            screenshot(app, name: "Imported archive row not uniquely identified")
            XCTFail("Expected the single synthetic archived task: \(app.debugDescription)")
            return
        }
        archivedTask.swipeLeft()
        let unarchive = app.buttons.matching(NSPredicate(format: "label == %@", "Unarchive")).firstMatch
        guard unarchive.waitForExistence(timeout: 10), unarchive.isHittable else {
            screenshot(app, name: "Unarchive action unavailable")
            XCTFail("The owner must be able to unarchive the selected task: \(app.debugDescription)")
            return
        }
        screenshot(app, name: "Owner explicitly unarchives imported task")
        unarchive.tap()
        let removedFromArchive = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == false"), object: archivedTask)
        guard XCTWaiter.wait(for: [removedFromArchive], timeout: 15) == .completed else {
            XCTFail("Explicit unarchive must remove the task from the archived list: \(app.debugDescription)")
            return
        }
        XCTAssertFalse(app.staticTexts["Synthetic manual continuation received."].exists)
        let search = app.searchFields.firstMatch
        if !search.waitForExistence(timeout: 3) {
            let list = app.collectionViews.firstMatch
            if list.exists { list.swipeDown() } else { app.swipeDown() }
        }
        if !search.exists {
            let reveal = app.buttons.matching(NSPredicate(format: "label ==[c] %@", "Search")).firstMatch
            if reveal.exists && reveal.isHittable { reveal.tap() }
        }
        guard search.waitForExistence(timeout: 10) else {
            XCTFail("The archive must expose native search")
            return
        }
        search.tap()
        search.typeText("Synthetic archived owner backup task")
        let hit = app.buttons["search.message"].firstMatch
        guard hit.waitForExistence(timeout: 20) else {
            XCTFail("The conversation imported through Files must be searchable")
            return
        }
        hit.tap()
        let transcript = app.staticTexts["Synthetic archived owner backup task"]
        XCTAssertTrue(transcript.waitForExistence(timeout: 15))
        let interrupted = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label == %@", "Task interrupted")).firstMatch
        for _ in 0..<3 where !interrupted.isHittable { app.swipeUp() }
        XCTAssertTrue(interrupted.waitForExistence(timeout: 15), "The restored task must visibly be interrupted")
        screenshot(app, name: "Imported owner backup interrupted task")

        let modelReply = app.staticTexts["Synthetic manual continuation received."]
        XCTAssertFalse(modelReply.exists, "Importing or opening the task must not produce a model reply")
        let composer = app.textViews["capsule.field"]
        // Run #59 reached the real interrupted transcript and found this
        // UITextView, but XCTest's hit-point query rejected it. The video
        // shows the empty Message Poki field on screen. Touch its current
        // visible frame, as for the successful system picker. Do not inject
        // a draft or call the model; prove that the owner's typed text landed.
        guard composer.waitForExistence(timeout: 15), tapVisibleFrame(composer) else {
            screenshot(app, name: "Restored composer before typing")
            XCTFail("The restored composer must have a visible touch target: \(app.debugDescription)")
            return
        }
        // Run #60 established real keyboard focus and the Send control, but
        // the bulk keyboard event dropped one character ("coninue"). Wait for
        // the keyboard, then verify each real keystroke before entering the next.
        // Retry only an unchanged prefix; unexpected text is a test failure.
        guard app.keyboards.firstMatch.waitForExistence(timeout: 15) else {
            screenshot(app, name: "Restored composer keyboard unavailable")
            XCTFail("The actual software keyboard must appear: \(app.debugDescription)")
            return
        }
        func editorText() -> String {
            let value = composer.value as? String ?? ""
            return value == "Message Poki" ? "" : value
        }
        guard editorText().isEmpty else {
            XCTFail("A restored conversation must start with an empty continuation draft")
            return
        }
        var prefix = ""
        for character in "continue" {
            let next = prefix + String(character)
            for _ in 0..<2 {
                guard editorText() == prefix else { break }
                app.typeText(String(character))
                let accepted = XCTNSPredicateExpectation(
                    predicate: NSPredicate(format: "value == %@", next), object: composer)
                if XCTWaiter.wait(for: [accepted], timeout: 3) == .completed { break }
            }
            guard editorText() == next else {
                screenshot(app, name: "Restored composer keystroke mismatch")
                XCTFail("Expected typed prefix \(next), got \(editorText()): \(app.debugDescription)")
                return
            }
            prefix = next
        }
        guard editorText() == "continue" else {
            XCTFail("The exact manual continuation must be present before Send")
            return
        }
        let send = app.buttons["composer.main"]
        let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label == %@", "Send"), object: send)
        guard XCTWaiter.wait(for: [ready], timeout: 10) == .completed else {
            screenshot(app, name: "Manual continuation send not ready")
            XCTFail("Typing must expose the real Send control: \(app.debugDescription)")
            return
        }
        screenshot(app, name: "Owner chooses to continue the interrupted task")
        guard tapVisibleFrame(send) else {
            XCTFail("The real Send button must have a visible touch target: \(app.debugDescription)")
            return
        }
        guard modelReply.waitForExistence(timeout: 45) else {
            screenshot(app, name: "Manual continuation response missing")
            XCTFail("The owner's manual send must receive the synthetic model response: \(app.debugDescription)")
            return
        }
        screenshot(app, name: "Owner's manual continuation completed")
    }

    func testNarrowMemorySourceOpensActualTranscriptWithoutReplacingDraft() throws {
        // Starts a genuine ChatModel.send using a held HTTP fixture request.
        // A narrow idle chat intentionally restores the saved conversation
        // instead, so using an idle fixture here would test the wrong policy.
        let app = launchFixture(liveTask: true)
        defer { app.terminate() }
        try XCTSkipUnless(app.frame.width < 750, "Run on an iPhone-size simulator")
        let composer = app.buttons["composer.main"]
        XCTAssertTrue(composer.waitForExistence(timeout: 15), "The real chat composer must be loaded")
        XCTAssertEqual(composer.label, "Stop", "The fixture must start a real in-flight chat before any Memory navigation")
        openSource(app)
        verifyDraftAfterClosing(app, expectRunning: true)
    }

    func testWideMemorySourceOpensActualTranscriptWithoutReplacingDraft() throws {
        let app = launchFixture()
        defer { app.terminate() }
        try XCTSkipUnless(app.frame.width >= 750, "Run on an iPad-size simulator")
        openSource(app)
        verifyDraftAfterClosing(app, expectRunning: false)
    }
    /// Adapted from Dreaminmaster/poki commit 62ef6c2 for issue #918.
    /// Keep the explicitly opened archive after the real Send action.
    func testArchivedContinuationKeepsSelectedConversation() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-pokiUITestArchivedContinuation918", "YES",
                                "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        defer { app.terminate() }
        func touch(_ element: XCUIElement) -> Bool {
            guard element.exists else { return false }
            let frame = element.frame, bounds = app.frame
            guard !frame.isEmpty, bounds.contains(frame) else { return false }
            app.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: frame.midX - bounds.minX, dy: frame.midY - bounds.minY)).tap()
            return true
        }
        let archive = app.descendants(matching: .any)["details.searchConversations"]
        for _ in 0..<8 {
            if archive.exists && archive.isHittable { break }
            let list = app.collectionViews.firstMatch
            if list.exists && list.isHittable { list.swipeUp() } else { app.swipeUp() }
        }
        guard archive.waitForExistence(timeout: 15), archive.isHittable else {
            XCTFail("Archive navigation unavailable: \(app.debugDescription)")
            return
        }
        archive.tap()
        let row = app.buttons.matching(identifier: "archived.row").firstMatch
        guard row.waitForExistence(timeout: 15),
              row.label.contains("Synthetic task A WiFi") || row.staticTexts["Synthetic task A WiFi"].exists else {
            XCTFail("Expected the synthetic archived A row: \(app.debugDescription)")
            return
        }
        screenshot(app, name: "918 owner explicitly opens archived A")
        row.tap()
        let a = app.staticTexts["Synthetic receipt A only"].firstMatch
        let b = app.staticTexts["Synthetic receipt B only"].firstMatch
        let reply = app.staticTexts["Synthetic routing probe reply."].firstMatch
        guard a.waitForExistence(timeout: 15), !b.exists, !reply.exists else {
            XCTFail("Must start in A, not B, with no model reply: \(app.debugDescription)")
            return
        }
        screenshot(app, name: "918 selected conversation A before send")
        let composer = app.textViews["capsule.field"]
        guard composer.waitForExistence(timeout: 15), touch(composer),
              app.keyboards.firstMatch.waitForExistence(timeout: 15) else {
            XCTFail("Real editor keyboard unavailable: \(app.debugDescription)")
            return
        }
        func editorText() -> String {
            let value = composer.value as? String ?? ""
            return value == "Message Poki" ? "" : value
        }
        guard editorText().isEmpty else {
            XCTFail("Unexpected existing draft")
            return
        }
        var prefix = ""
        for character in "continue" {
            let next = prefix + String(character)
            for _ in 0..<2 {
                guard editorText() == prefix else { break }
                app.typeText(String(character))
                let accepted = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", next), object: composer)
                if XCTWaiter.wait(for: [accepted], timeout: 3) == .completed { break }
            }
            guard editorText() == next else {
                XCTFail("Keyboard input mismatch: \(app.debugDescription)")
                return
            }
            prefix = next
        }
        let send = app.buttons["composer.main"]
        let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label == %@", "Send"), object: send)
        guard editorText() == "continue", XCTWaiter.wait(for: [ready], timeout: 10) == .completed else {
            XCTFail("Exact continuation not ready")
            return
        }
        screenshot(app, name: "918 owner requests continue while viewing A")
        guard touch(send) else {
            XCTFail("Actual Send button unavailable")
            return
        }
        let clarification = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Which task would you like to continue?")).firstMatch
        guard clarification.waitForExistence(timeout: 15), a.exists, !b.exists, !reply.exists else {
            screenshot(app, name: "918 observed continuation outcome")
            XCTFail("Archived A must remain selected without executing B: \(app.debugDescription)")
            return
        }
        screenshot(app, name: "918 retained A and requested clarification without B")
    }

}
