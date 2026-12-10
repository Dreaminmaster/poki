import Foundation
import XCTest
@testable import PokiCore
@testable import AdaptiveShadowResearch

final class TaskObservationLedgerTests: XCTestCase {
    private let app = "com.apple.Preferences"
    private func read(_ core: PokiCore, full: Bool = true) async -> PokiCore.ToolAnswer {
        await core.callTool("look", arguments: full ? #"{"full":true}"# : "{}", localSession: "ledger-fixture")
    }

    func testConsentRequiredAndTaskEndClears() async throws {
        let task = UUID()
        XCTAssertNil(TaskObservationLedger(task: task, expectedBundleID: app, optedIn: false))
        let ledger = try XCTUnwrap(TaskObservationLedger(task: task, expectedBundleID: app, optedIn: true))
        let (core, _, _) = makeCore()
        let answer = await read(core)
        let recorded = await ledger.record(answer, task: task, sequence: 0, fullRequested: true)
        XCTAssertEqual(recorded, .accepted)
        let wrongTask = await ledger.summary(task: UUID())
        XCTAssertNil(wrongTask)
        await ledger.close()
        let after = await ledger.summary(task: task)
        XCTAssertNil(after)
        let late = await ledger.record(answer, task: task, sequence: 1, fullRequested: true)
        XCTAssertEqual(late, .closed)
    }

    func testCoreGeneratedSequenceAndNoExtraRequests() async throws {
        let task = UUID()
        let ledger = try XCTUnwrap(TaskObservationLedger(task: task, expectedBundleID: app, optedIn: true))
        let (core, wda, _) = makeCore()
        wda.source([("Button", "Search"), ("Cell", "PRIVATE_FIRST")])
        let first = await read(core)
        let before = wda.sent
        let one = await ledger.record(first, task: task, sequence: 0, fullRequested: true)
        XCTAssertEqual(one, .accepted)
        XCTAssertEqual(wda.sent, before)
        wda.source([("SearchField", "Search"), ("Cell", "PRIVATE_SECOND")])
        let second = await read(core)
        let two = await ledger.record(second, task: task, sequence: 1, fullRequested: true)
        XCTAssertEqual(two, .accepted)
        wda.source([("Button", "Find"), ("Cell", "PRIVATE_THIRD")])
        let third = await read(core)
        let three = await ledger.record(third, task: task, sequence: 2, fullRequested: true)
        XCTAssertEqual(three, .accepted)
        let stored = await ledger.summary(task: task)
        let summary = try XCTUnwrap(stored)
        XCTAssertEqual(summary.shapes.count, 2)
        XCTAssertEqual(summary.adjacentSamples.map { [$0.from, $0.to, $0.count] }, [[0,1,1],[1,0,1]])
        let encoded = String(decoding: try JSONEncoder().encode(summary), as: UTF8.self)
        XCTAssertFalse(encoded.contains("PRIVATE_"))
        XCTAssertFalse(encoded.contains(app))
        XCTAssertFalse(encoded.contains(task.uuidString))
        XCTAssertTrue(wda.sent.filter { $0.contains("/wda/tap") || $0.contains("/wda/keys") || $0.contains("/actions") }.isEmpty)
    }

    func testRejectedReadAndSequenceGapDoNotConnectSamples() async throws {
        let task = UUID()
        let ledger = try XCTUnwrap(TaskObservationLedger(task: task, expectedBundleID: app, optedIn: true))
        let (core, _, _) = makeCore()
        let a = await read(core)
        let lean = await read(core, full: false)
        let b = await read(core)
        for (index, answer) in [(0,a),(1,lean),(2,b),(4,b),(4,b),(5,b)] {
            _ = await ledger.record(answer, task: task, sequence: index, fullRequested: true)
        }
        let stored = await ledger.summary(task: task)
        let summary = try XCTUnwrap(stored)
        XCTAssertEqual(summary.accepted, 4)
        XCTAssertEqual(summary.skipped, 2)
        XCTAssertTrue(summary.adjacentSamples.isEmpty)
    }

    func testForeignAppWipesAndCloses() async throws {
        let task = UUID()
        let ledger = try XCTUnwrap(TaskObservationLedger(task: task, expectedBundleID: app, optedIn: true))
        let (core, wda, _) = makeCore()
        let answer = await read(core)
        _ = await ledger.record(answer, task: task, sequence: 0, fullRequested: true)
        wda.set("GET /wda/activeAppInfo") { _ in
            (200, ["value": ["bundleId": "com.apple.calculator", "name": "Calculator"]])
        }
        wda.source([("Button", "Search")], app: "Calculator")
        let foreign = await read(core)
        XCTAssertEqual(foreign.readApp, "com.apple.calculator")
        let status = await ledger.record(foreign, task: task, sequence: 1, fullRequested: true)
        XCTAssertEqual(status, .closed)
        let summary = await ledger.summary(task: task)
        XCTAssertNil(summary)
    }

    func testSecureObservationWipesAndCloses() async throws {
        let task = UUID()
        let ledger = try XCTUnwrap(TaskObservationLedger(task: task, expectedBundleID: app, optedIn: true))
        let (core, wda, _) = makeCore()
        let answer = await read(core)
        _ = await ledger.record(answer, task: task, sequence: 0, fullRequested: true)
        wda.tree([Node("Button", "Search", [16, 100, 100, 44]),
                  Node("SecureTextField", "Password", [16, 180, 350, 44], value: "PRIVATE_PASSWORD")], app: "Settings")
        let secure = await read(core)
        XCTAssertTrue(secure.numberedScreen?.elements.values.contains(where: { $0.isSecure }) == true)
        let status = await ledger.record(secure, task: task, sequence: 1, fullRequested: true)
        XCTAssertEqual(status, .closed)
        let summary = await ledger.summary(task: task)
        XCTAssertNil(summary)
    }

    func testBoundedSamplesAndDistinctShapes() async throws {
        let task = UUID()
        let ledger = try XCTUnwrap(TaskObservationLedger(task: task, expectedBundleID: app, optedIn: true))
        let (core, wda, _) = makeCore()
        // Construct different observations through the real Core path, not manual ToolAnswer values.
        for i in 0..<10 {
            wda.tree((0...i).map { n in Node("Button", "Search", [16, Double(50+n*45), 100, 40]) }, app: "Settings")
            let a = await read(core)
            _ = await ledger.record(a, task: task, sequence: i, fullRequested: true)
        }
        let stored = await ledger.summary(task: task)
        let summary = try XCTUnwrap(stored)
        XCTAssertEqual(summary.shapes.count, 8)
        XCTAssertEqual(summary.accepted, 8)
        XCTAssertEqual(summary.skipped, 2)
        let next = await read(core)
        for i in 10..<32 {
            _ = await ledger.record(next, task: task, sequence: i, fullRequested: true)
        }
        let exhausted = await ledger.record(next, task: task, sequence: 32, fullRequested: true)
        XCTAssertEqual(exhausted, .budget)
        let final = await ledger.summary(task: task)
        XCTAssertEqual(final?.accepted ?? -1, 8)
        XCTAssertEqual(final?.skipped ?? -1, 24)
    }
}
