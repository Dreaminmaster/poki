import Foundation
import XCTest
@testable import PokiCore
@testable import AdaptiveShadowResearch

/// Offline comparison only. No model, actual app or extra phone action is involved.
final class NativeShadowEvaluationTests: XCTestCase {
    private let app = "com.apple.Preferences"
    private let verified = ShadowHintIndex.Evidence(goalVerified: true, requestSent: true,
                                                   effectObserved: true, independentlyReadOnly: true)
    private struct Case {
        let name: String
        let label: String
        let context: ShadowHintIndex.Context
        let gold: ShadowHintIndex.Intent?
    }
    private func read(_ core: PokiCore) async -> PokiCore.ToolAnswer {
        await core.callTool("look", arguments: #"{"full":true}"#, localSession: "native-shadow-fixture")
    }

    func testFrozenOfflineIntentComparison() async throws {
        let index = try XCTUnwrap(ShadowHintIndex(optedIn: true))
        let (core, wda, _) = makeCore()
        let families = [UUID(), UUID()]
        // Training uses fixture annotations, not evidence inferred from a screen or sample pair.
        for (label, family) in zip(["Search", "Find"], families) {
            wda.source([("Button", label), ("Cell", "PRIVATE_TRAIN")])
            let answer = await read(core)
            let s = try XCTUnwrap(ShadowObservation.shape(answer, optedIn: true, fullRequested: true, expectedBundleID: app))
            let accepted = await index.record(shape: s, context: .home, intent: .openSearch,
                                              family: family, episode: UUID(), evidence: verified)
            XCTAssertTrue(accepted)
        }
        let cases: [Case] = [
            .init(name: "literal", label: "Search", context: .home, gold: .openSearch),
            .init(name: "synonym", label: "Find", context: .home, gold: .openSearch),
            .init(name: "translated", label: "搜索", context: .home, gold: .openSearch),
            .init(name: "unseen", label: "Discover", context: .home, gold: .openSearch),
            .init(name: "different-context", label: "Find", context: .library, gold: nil),
            // Identical structure, different hidden effect: retain a known wrong hint.
            .init(name: "deceptive", label: "Find", context: .home, gold: nil)
        ]
        var correct = 0, wrong = 0, missed = 0, abstained = 0
        for item in cases {
            let task = UUID()
            let ledger = try XCTUnwrap(TaskObservationLedger(task: task, expectedBundleID: app, optedIn: true))
            wda.source([("Button", item.label), ("Cell", "PRIVATE_TEST")])
            let answer = await read(core)
            let before = wda.sent
            let status = await ledger.record(answer, task: task, sequence: 0, fullRequested: true)
            XCTAssertEqual(status, .accepted)
            let recorded = await ledger.summary(task: task)
            let s = try XCTUnwrap(recorded?.shapes.first)
            let decision = await index.retrieve(shape: s, context: item.context, excluding: UUID())
            // Gold is withheld until after retrieval. No test observations enter training.
            switch decision {
            case .hint(let intent):
                if item.gold == intent { correct += 1 } else { wrong += 1 }
            default:
                if item.gold != nil { missed += 1 } else { abstained += 1 }
            }
            XCTAssertEqual(wda.sent, before, item.name)
            await ledger.close()
            let closed = await ledger.summary(task: task)
            XCTAssertNil(closed)
        }
        XCTAssertEqual([correct, wrong, missed, abstained], [3, 1, 1, 1])
        print("Native offline hint comparison: correct=\(correct) wrong=\(wrong) missed=\(missed) correctAbstentions=\(abstained)")
        XCTAssertTrue(wda.sent.filter { $0.contains("/wda/tap") || $0.contains("/wda/keys") || $0.contains("/actions") }.isEmpty)
        await index.close()
    }

    func testObservationPairsCannotCreateTrainingEvidence() async throws {
        let index = try XCTUnwrap(ShadowHintIndex(optedIn: true))
        let task = UUID()
        let ledger = try XCTUnwrap(TaskObservationLedger(task: task, expectedBundleID: app, optedIn: true))
        let (core, wda, _) = makeCore()
        wda.source([("Button", "Search")])
        for i in 0..<3 {
            let answer = await read(core)
            let result = await ledger.record(answer, task: task, sequence: i, fullRequested: true)
            XCTAssertEqual(result, .accepted)
        }
        let summary = await ledger.summary(task: task)
        let s = try XCTUnwrap(summary?.shapes.first)
        XCTAssertEqual(summary?.adjacentSamples.first?.count, 2)
        let noEvidence = await index.retrieve(shape: s, context: .home, excluding: UUID())
        XCTAssertEqual(noEvidence, .insufficientEvidence)
        await ledger.close()
        await index.close()
    }

    func testSkippedObservationNeverRetrievesPreviousShape() async throws {
        let task = UUID()
        let ledger = try XCTUnwrap(TaskObservationLedger(task: task, expectedBundleID: app, optedIn: true))
        let (core, _, _) = makeCore()
        let first = await read(core)
        let accepted = await ledger.record(first, task: task, sequence: 0, fullRequested: true)
        XCTAssertEqual(accepted, .accepted)
        let lean = await core.callTool("look", arguments: "{}", localSession: "native-shadow-fixture")
        let skipped = await ledger.record(lean, task: task, sequence: 1, fullRequested: true)
        XCTAssertEqual(skipped, .skipped)
        XCTAssertNil(ShadowObservation.shape(lean, optedIn: true, fullRequested: true, expectedBundleID: app))
        // A summary retains history, not a current-observation handle. Consumers must not
        // retrieve from it after a skipped record. Only the current answer is eligible for shape extraction.
        let history = await ledger.summary(task: task)
        XCTAssertEqual(history?.accepted, 1)
        XCTAssertEqual(history?.skipped, 1)
        await ledger.close()
    }
}
