import XCTest
import Foundation
@testable import PokiCore
@testable import AdaptiveShadowResearch

/// Uses the upstream FakeWDA transport unchanged. No phone, network or device access.
final class ShadowCoreReadTests: XCTestCase {
    private let bundle = "com.apple.Preferences"
    private func shape(_ answer: PokiCore.ToolAnswer, full: Bool = true) -> ObservationShape? {
        ShadowObservation.shape(answer, optedIn: true, fullRequested: full, expectedBundleID: bundle)
    }

    func testFullCoreReadProducesRedactedShapeWithoutAdditionalRunnerCalls() async throws {
        let (core, wda, _) = makeCore()
        wda.tree([Node("Button", "Search", [16, 100, 100, 44]),
                  Node("TextField", "PRIVATE_LABEL", [16, 160, 350, 44], value: "PRIVATE_VALUE")],
                 app: "Settings")
        let answer = await core.callTool("look", arguments: #"{"full":true}"#, localSession: "research-read")
        XCTAssertFalse(answer.isError, answer.text)
        XCTAssertEqual(answer.readApp, bundle)
        XCTAssertNotNil(answer.numberedScreen)
        let before = wda.sent
        let result = try XCTUnwrap(shape(answer))
        XCTAssertEqual(result.counts["Button|search|not-reported-disabled|not-selected"], 1)
        XCTAssertFalse(String(decoding: try JSONEncoder().encode(result), as: UTF8.self).contains("PRIVATE"))
        XCTAssertEqual(wda.sent, before, "The adapter must not call the runner")
        XCTAssertTrue(wda.sent.filter { $0.contains("/wda/tap") || $0.contains("/wda/keys") || $0.contains("/actions") }.isEmpty)
    }

    func testLeanCoreReadIsRejectedEvenWhenCallerClaimsFull() async {
        let (core, _, _) = makeCore()
        let answer = await core.callTool("look", arguments: "{}", localSession: "research-lean")
        XCTAssertFalse(answer.isError, answer.text)
        XCTAssertNil(answer.numberedScreen)
        XCTAssertNil(shape(answer))
    }

    func testChangedForegroundDoesNotCrossAppBoundary() async {
        let (core, wda, _) = makeCore()
        let first = await core.callTool("look", arguments: #"{"full":true}"#, localSession: "research-app")
        XCTAssertNotNil(shape(first))
        wda.set("GET /wda/activeAppInfo") { _ in
            (200, ["value": ["bundleId": "com.apple.calculator", "name": "Calculator"]])
        }
        wda.source([("Button", "Search")], app: "Calculator")
        let second = await core.callTool("look", arguments: #"{"full":true}"#, localSession: "research-app")
        XCTAssertEqual(second.readApp, "com.apple.calculator")
        XCTAssertNil(shape(second))
    }

    func testActualCoreSecureElementDoesNotProduceShape() async {
        let (core, wda, _) = makeCore()
        wda.tree([Node("Button", "Search", [16, 100, 100, 44]),
                  Node("SecureTextField", "Password", [16, 180, 350, 44], value: "PRIVATE_PASSWORD")],
                 app: "Settings")
        let answer = await core.callTool("look", arguments: #"{"full":true}"#, localSession: "research-secure")
        XCTAssertTrue(answer.numberedScreen?.elements.values.contains(where: { $0.isSecure }) == true,
                      "Fixture must exercise an actual secure element")
        XCTAssertNil(shape(answer))
    }

    func testPictureOnlyCoreReadIsRejected() async {
        let (core, wda, host) = makeCore()
        wda.set("GET /source") { _ in (500, ["value": ["error": "unknown error", "message": "no tree"]]) }
        host.texts.value = [RecognizedText(text: "Search", box: Rect(x: 0.1, y: 0.2, width: 0.3, height: 0.1))]
        let answer = await core.callTool("look", arguments: #"{"full":true}"#, localSession: "research-picture")
        XCTAssertNil(answer.screen, "Fixture must not have accessibility evidence")
        XCTAssertNil(shape(answer))
    }
}
