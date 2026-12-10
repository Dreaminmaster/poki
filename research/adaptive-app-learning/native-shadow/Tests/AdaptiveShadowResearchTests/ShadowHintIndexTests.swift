import Foundation
import XCTest
@testable import PokiCore
@testable import AdaptiveShadowResearch

final class ShadowHintIndexTests: XCTestCase {
    private let app = "com.apple.Preferences"
    private let good = ShadowHintIndex.Evidence(goalVerified: true, requestSent: true,
                                               effectObserved: true, independentlyReadOnly: true)
    private func shape(_ core: PokiCore) async throws -> ObservationShape {
        let a = await core.callTool("look", arguments: #"{"full":true}"#, localSession: "hint-research")
        return try XCTUnwrap(ShadowObservation.shape(a, optedIn: true, fullRequested: true, expectedBundleID: app))
    }
    private func record(_ index: ShadowHintIndex, _ s: ObservationShape, _ family: UUID,
                        intent: ShadowHintIndex.Intent = .openSearch, episode: UUID = UUID(),
                        evidence: ShadowHintIndex.Evidence? = nil) async -> Bool {
        await index.record(shape: s, context: .home, intent: intent, family: family,
                           episode: episode, evidence: evidence ?? good)
    }
    func testTwoIndependentFixtureFamiliesAndCoreGeneratedShape() async throws {
        let index = try XCTUnwrap(ShadowHintIndex(optedIn: true))
        let (core, wda, _) = makeCore()
        wda.source([("Button", "Search"), ("Cell", "PRIVATE_A")])
        let a = try await shape(core)
        let before = wda.sent
        let familyA = UUID(), familyB = UUID(), holdout = UUID()
        let first = await record(index, a, familyA)
        XCTAssertTrue(first)
        let repeatFamily = await record(index, a, familyA)
        XCTAssertTrue(repeatFamily)
        let insufficient = await index.retrieve(shape: a, context: .home, excluding: holdout)
        XCTAssertEqual(insufficient, .insufficientEvidence)
        XCTAssertEqual(wda.sent, before)
        wda.source([("Button", "Find"), ("Cell", "PRIVATE_B")])
        let b = try await shape(core)
        XCTAssertEqual(a, b)
        let second = await record(index, b, familyB)
        XCTAssertTrue(second)
        wda.source([("Button", "搜索"), ("Cell", "PRIVATE_C")])
        let c = try await shape(core)
        let after = wda.sent
        let hint = await index.retrieve(shape: c, context: .home, excluding: holdout)
        XCTAssertEqual(hint, .hint(.openSearch))
        XCTAssertEqual(wda.sent, after)
    }
    func testHoldoutFamilyDoesNotCountAsTrainingSupport() async throws {
        let index = try XCTUnwrap(ShadowHintIndex(optedIn: true))
        let (core, _, _) = makeCore()
        let s = try await shape(core)
        let family = UUID()
        _ = await record(index, s, family)
        _ = await record(index, s, UUID())
        let result = await index.retrieve(shape: s, context: .home, excluding: family)
        XCTAssertEqual(result, .insufficientEvidence)
    }
    func testUnverifiedEvidenceAndDuplicateEpisodeRejected() async throws {
        let index = try XCTUnwrap(ShadowHintIndex(optedIn: true))
        let (core, _, _) = makeCore()
        let s = try await shape(core)
        let failures: [ShadowHintIndex.Evidence] = [
            .init(goalVerified: false, requestSent: true, effectObserved: true, independentlyReadOnly: true),
            .init(goalVerified: true, requestSent: false, effectObserved: true, independentlyReadOnly: true),
            .init(goalVerified: true, requestSent: true, effectObserved: false, independentlyReadOnly: true),
            .init(goalVerified: true, requestSent: true, effectObserved: true, independentlyReadOnly: false)
        ]
        for evidence in failures {
            let accepted = await record(index, s, UUID(), evidence: evidence)
            XCTAssertFalse(accepted)
        }
        let id = UUID()
        let first = await record(index, s, UUID(), episode: id)
        XCTAssertTrue(first)
        let duplicate = await record(index, s, UUID(), episode: id)
        XCTAssertFalse(duplicate)
        let decision = await index.retrieve(shape: s, context: .home, excluding: UUID())
        XCTAssertEqual(decision, .insufficientEvidence)
    }
    func testContradictoryShapeCannotBecomeTrustedByMajorityVote() async throws {
        let index = try XCTUnwrap(ShadowHintIndex(optedIn: true))
        let (core, _, _) = makeCore()
        let s = try await shape(core)
        for _ in 0..<3 { _ = await record(index, s, UUID()) }
        let holdout = UUID()
        _ = await record(index, s, holdout, intent: .openLibrary)
        let result = await index.retrieve(shape: s, context: .home, excluding: holdout)
        XCTAssertEqual(result, .conflict)
    }
    func testDifferentContextAndShapeDoNotRetrieve() async throws {
        let index = try XCTUnwrap(ShadowHintIndex(optedIn: true))
        let (core, wda, _) = makeCore()
        let s = try await shape(core)
        _ = await record(index, s, UUID())
        _ = await record(index, s, UUID())
        let wrongContext = await index.retrieve(shape: s, context: .library, excluding: UUID())
        XCTAssertEqual(wrongContext, .insufficientEvidence)
        wda.source([("SearchField", "Search")])
        let different = try await shape(core)
        XCTAssertNotEqual(s, different)
        let wrongShape = await index.retrieve(shape: different, context: .home, excluding: UUID())
        XCTAssertEqual(wrongShape, .insufficientEvidence)
    }
    func testConsentCloseAndBudget() async throws {
        XCTAssertNil(ShadowHintIndex(optedIn: false))
        let index = try XCTUnwrap(ShadowHintIndex(optedIn: true))
        let (core, _, _) = makeCore()
        let s = try await shape(core)
        for _ in 0..<32 {
            let accepted = await record(index, s, UUID())
            XCTAssertTrue(accepted)
        }
        let overflow = await record(index, s, UUID())
        XCTAssertFalse(overflow)
        await index.close()
        let after = await index.retrieve(shape: s, context: .home, excluding: UUID())
        XCTAssertEqual(after, .closed)
        let late = await record(index, s, UUID())
        XCTAssertFalse(late)
    }
}
