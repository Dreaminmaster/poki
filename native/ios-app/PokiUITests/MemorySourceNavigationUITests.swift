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

        let source = app.buttons["memory.source.conversation"]
        XCTAssertTrue(source.waitForExistence(timeout: 10), "The actual Memory Source link must appear on the item")
        for _ in 0..<6 where !source.isHittable { app.swipeUp() }
        XCTAssertTrue(source.isHittable, "The owner must be able to tap the actual Source link")
        source.tap()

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
        XCTAssertTrue(conversations.waitForExistence(timeout: 20), "Settings must show Conversations")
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
        let visible = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hittable == true"), object: target)
        XCTAssertEqual(XCTWaiter.wait(for: [visible], timeout: 12), .completed,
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

    /// Exercise the real SwiftUI menu and system document picker. The fixture only
    /// creates a synthetic JSON file, never invokes the application's import handler.
    /// The separate hosted ChatHarness case verifies no model request before manual send.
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

        let fileName = "Poki-owner-backup-fixture"
        let filePredicate = NSPredicate(format: "identifier BEGINSWITH[c] %@ OR label BEGINSWITH[c] %@",
                                       fileName, fileName)
        let files = XCUIApplication(bundleIdentifier: "com.apple.DocumentsApp")
        let folderPredicate = NSPredicate(format: "identifier == %@ OR label BEGINSWITH %@",
                                          "Poki, Container", "Poki, ")
        // Run #47 exposed the real picker hierarchy: File View > Cell
        // "Poki, Container", while "On My iPhone" is also a static navigation
        // title. Scope file/folder matching to that collection, never the title.
        func visibleCell(_ predicate: NSPredicate) -> XCUIElement? {
            for root in (files.state == .runningForeground ? [app, files] : [app]) {
                // Search overlays a second File View on the underlying folder.
                // Examine both and require a visible matching cell.
                // Run #52 never reached the folder tap: the folder's
                // virtual cell can be visible without being isHittable.
                // Check the rendered icon/cell frame, then touch it explicitly.
                for collection in root.collectionViews.matching(identifier: "File View").allElementsBoundByIndex.reversed() {
                    for cell in collection.cells.matching(predicate).allElementsBoundByIndex {
                        let frame = cell.frame
                        guard !frame.isEmpty, app.frame.contains(frame),
                              frame.midY > 170, frame.midY < app.frame.maxY - 70 else { continue }
                        return cell
                    }
                }
            }
            return nil
        }
        func waitForCell(_ predicate: NSPredicate, timeout: TimeInterval = 15) -> XCUIElement? {
            let deadline = Date().addingTimeInterval(timeout)
            repeat {
                if let cell = visibleCell(predicate) { return cell }
                RunLoop.current.run(until: Date().addingTimeInterval(0.25))
            } while Date() < deadline
            return nil
        }
        let picker = app.descendants(matching: .any)["Browse View (Picker)"]
        let browse = app.tabBars.buttons["Browse"]
        guard browse.waitForExistence(timeout: 20) || picker.exists else {
            XCTFail("Import Memory must present the system document picker")
            return
        }
        screenshot(app, name: "Owner backup system document picker")

        if visibleCell(filePredicate) == nil && visibleCell(folderPredicate) == nil {
            if browse.exists && browse.isHittable { browse.tap() }
            if visibleCell(folderPredicate) == nil && visibleCell(filePredicate) == nil {
                // On the locations screen the row is a cell/button; only tap
                // its visible row, not a same-named navigation title.
                let location = app.cells.matching(NSPredicate(format: "label BEGINSWITH %@",
                                                               "On My iPhone")).firstMatch
                if location.waitForExistence(timeout: 5), location.isHittable {
                    location.tap()
                } else {
                    let locationButton = app.buttons["On My iPhone"]
                    if locationButton.exists && locationButton.isHittable {
                        locationButton.tap()
                    } else if !app.navigationBars.staticTexts["On My iPhone"].exists {
                        // The system picker can expose a static text row
                        // without a parent cell, but never use its nav title.
                        let locations = app.staticTexts.matching(NSPredicate(format: "label == %@", "On My iPhone"))
                        let title = app.navigationBars.staticTexts["On My iPhone"]
                        if !title.exists, let row = locations.allElementsBoundByIndex.first(where: { $0.isHittable }) {
                            row.tap()
                        }
                    }
                }
            }
        }
        if visibleCell(filePredicate) == nil, let folder = waitForCell(folderPredicate) {
            screenshot(app, name: "Owner backup Poki folder")
            // The previous run tapped the center of the large cell but the
            // picker remained at its root. Tap the actual folder icon (the
            // upper part of the observed icon-mode cell) rather than whitespace.
            let image = folder.images.firstMatch
            if !tapVisibleFrame(image) {
                folder.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.23)).tap()
            }
        }
        // Use the system's own search as a second navigation route if the
        // container has not opened. Search is scoped to the actual picker,
        // never the Poki Memory panel or an injected file URL.
        if waitForCell(filePredicate, timeout: 5) == nil {
            let search = app.navigationBars["FullDocumentManagerViewControllerNavigationBar"].searchFields.firstMatch
            if search.waitForExistence(timeout: 8), search.isHittable {
                screenshot(app, name: "Owner backup picker before file search")
                search.tap()
                // The recorded #53 picker displayed the first-use QuickPath
                // tutorial over the keyboard. Dismiss only that tutorial.
                let tutorial = app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", "Speed up your typing")).firstMatch
                if tutorial.waitForExistence(timeout: 3) {
                    let proceed = app.buttons["Continue"].firstMatch
                    if !tapVisibleFrame(proceed) {
                        _ = tapVisibleFrame(app.staticTexts["Continue"].firstMatch)
                    }
                }
                search.typeText(fileName)
                // Run #53 recorded the Recents search scope selected despite
                // starting in On My iPhone. Search the actual local provider.
                let localScope = app.buttons.matching(NSPredicate(format: "label == %@", "On My iPhone"))
                    .allElementsBoundByIndex.first(where: { $0.frame.midY > 175 && $0.frame.midY < 240 })
                if let localScope { _ = tapVisibleFrame(localScope) }
                screenshot(app, name: "Owner backup picker local search scope")
                // Run #49 reached the actual name-search suggestion, but had
                // not committed it. Choose it before checking file results.
                let suggestion = app.tables["DOCItemCollectionViewSearchSuggestionsTableViewIdentifier"]
                    .cells.containing(.staticText, identifier: "Name Contains “" + fileName + "”").firstMatch
                if suggestion.waitForExistence(timeout: 10), tapVisibleFrame(suggestion) {
                    // The visible name suggestion was selected by a real touch.
                } else {
                    let nameSuggestion = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", "Name Contains", fileName)).firstMatch
                    if tapVisibleFrame(nameSuggestion) {
                        // The visible name suggestion was selected by a real touch.
                    } else {
                        search.typeText("\n")
                    }
                }
                // Selecting a filename token can reset the search scope. Reapply
                // the actual local-scope control if its result is still absent.
                if waitForCell(filePredicate, timeout: 3) == nil {
                    let local = app.buttons.matching(NSPredicate(format: "label == %@", "On My iPhone"))
                        .allElementsBoundByIndex.first(where: { $0.frame.midY > 175 && $0.frame.midY < 240 })
                    if let local { _ = tapVisibleFrame(local) }
                }
                screenshot(app, name: "Owner backup picker after committing name search")
            }
        }
        guard let file = waitForCell(filePredicate, timeout: 20) else {
            screenshot(app, name: "Owner backup file not found in picker")
            XCTFail("The real document picker must expose the synthetic backup file: \(app.debugDescription)")
            return
        }
        screenshot(app, name: "Owner backup file before selection")
        guard tapVisibleFrame(file.images.firstMatch) || tapVisibleFrame(file) else {
            XCTFail("The real backup file must have a visible touch target")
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
        guard archive.waitForExistence(timeout: 15) else {
            XCTFail("Settings must expose archived conversations")
            return
        }
        for _ in 0..<6 where !archive.isHittable { app.swipeUp() }
        archive.tap()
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
        guard composer.waitForExistence(timeout: 15), composer.isHittable else {
            XCTFail("The owner must be able to continue the restored task in the real composer")
            return
        }
        composer.tap()
        composer.typeText("continue")
        let send = app.buttons["composer.main"]
        XCTAssertEqual(send.label, "Send")
        screenshot(app, name: "Owner chooses to continue the interrupted task")
        send.tap()
        XCTAssertTrue(modelReply.waitForExistence(timeout: 30),
                      "The owner's manual send must receive the synthetic model response")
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
}
