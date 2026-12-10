import XCTest
import Foundation
@testable import PokiCore
@testable import AdaptiveShadowResearch

final class ShadowObservationTests: XCTestCase {
    private let app = "fixture.catalog"
    private func element(_ type: String = "Button", _ label: String? = "Search",
                         value: String? = nil, identifier: String? = nil,
                         fromPicture: Bool = false, enabled: Bool = true,
                         selected: Bool = false) -> Element {
        Element(type: type, label: label, value: value, identifier: identifier,
                frame: Rect(x: 10, y: 30, width: 80, height: 44), depth: 1,
                fromPicture: fromPicture, enabled: enabled, selected: selected)
    }
    private func answer(_ elements: [Int: Element], bundle: String? = nil,
                        readApp: String? = nil, missingReadApp: Bool = false,
                        noTree: Bool = false, noNumbered: Bool = false,
                        error: Bool = false, waiting: Bool = false,
                        declined: Bool = false, locked: Bool = false,
                        needsRead: Bool = false) -> PokiCore.ToolAnswer {
        let screen = PokiCore.NumberedScreen(bundleID: bundle ?? app, elements: elements)
        return PokiCore.ToolAnswer(text: "PRIVATE_ANSWER_SENTINEL", jpeg: Data("PRIVATE_IMAGE_SENTINEL".utf8),
                                   isError: error, splitViewNeedsRead: needsRead,
                                   screen: noTree ? nil : "PRIVATE_TREE_SENTINEL", waitingForOwner: waiting,
                                   automationAuthorizationDeclined: declined, manualUnlockRequired: locked,
                                   numberedScreen: noNumbered ? nil : screen,
                                   readApp: missingReadApp ? nil : (readApp ?? app))
    }
    private func shape(_ answer: PokiCore.ToolAnswer, optIn: Bool = true, full: Bool = true) -> ObservationShape? {
        ShadowObservation.shape(answer, optedIn: optIn, fullRequested: full, expectedBundleID: app)
    }
    func testOptInAndFullRequestRequired() {
        let a = answer([1: element()])
        XCTAssertNil(shape(a, optIn: false))
        XCTAssertNil(shape(a, full: false))
        XCTAssertNotNil(shape(a))
    }
    func testPrivatePayloadExcluded() throws {
        let a = answer([19: element("Button", "PRIVATE_LABEL_SENTINEL", value: "PRIVATE_VALUE_SENTINEL", identifier: "PRIVATE_IDENTIFIER_SENTINEL"),
                        81: element("SearchField", "搜索"),
                        2: element("Cell", "PRIVATE_ROW_SENTINEL")])
        let descriptor = try XCTUnwrap(shape(a))
        let serialized = String(decoding: try JSONEncoder().encode(descriptor), as: UTF8.self)
        XCTAssertFalse(serialized.contains("PRIVATE_"))
        XCTAssertFalse(serialized.contains(app))
        XCTAssertEqual(descriptor.counts, ["Button|other|not-reported-disabled|not-selected": 1,
                                            "SearchField|search|not-reported-disabled|not-selected": 1])
    }
    func testSameStructureWithChangedReferencesAndPrivateContent() {
        XCTAssertEqual(shape(answer([3: element("Button", "Search"), 4: element("Cell", "private A")])),
                       shape(answer([101: element("Button", "Find"), 9: element("Cell", "private B")])))
    }
    func testDistinctAppOrMissingObservationRejected() {
        let elements = [1: element()]
        for a in [answer(elements, bundle: "fixture.other"),
                  answer(elements, readApp: "fixture.other"), answer(elements, missingReadApp: true),
                  answer(elements, noTree: true), answer(elements, noNumbered: true)] {
            XCTAssertNil(shape(a))
        }
    }
    func testOwnerAndErrorBoundaries() {
        let e = [1: element()]
        for a in [answer(e, error: true), answer(e, waiting: true), answer(e, declined: true),
                  answer(e, locked: true), answer(e, needsRead: true)] { XCTAssertNil(shape(a)) }
    }
    func testPictureSecureAndModalBoundaries() {
        for e in [element(fromPicture: true), element("SecureTextField"), element("Alert"),
                  element("Sheet"), element("Keyboard")] {
            XCTAssertNil(shape(answer([1: element(), 2: e])))
        }
    }
    func testDuplicateTargetsRetainMultiplicity() {
        XCTAssertEqual(shape(answer([1: element(), 2: element()]))?.counts.values.first, 2)
    }
    func testSelectedAndDisabledDistinguished() {
        let a = shape(answer([1: element()]))
        XCTAssertNotEqual(a, shape(answer([1: element(enabled: false)])))
        XCTAssertNotEqual(a, shape(answer([1: element(selected: true)])))
    }
    func testPossiblyTruncatedListingRejected() {
        XCTAssertNil(shape(answer(Dictionary(uniqueKeysWithValues: (1...1000).map { ($0, element()) }))))
    }
    func testEmptyAndUnknownStructureRejected() {
        XCTAssertNil(shape(answer([:])))
        XCTAssertNil(shape(answer([1: element("Cell", "Private")])))
    }
}
