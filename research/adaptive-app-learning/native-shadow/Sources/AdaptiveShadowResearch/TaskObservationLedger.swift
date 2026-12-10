import Foundation
import PokiCore

/// Task-local, in-memory research. A shape index describes an aggregate, not a screen identity.
/// This has no input, persistence, network, or permission-grant interface.
public actor TaskObservationLedger {
    public struct Pair: Codable, Equatable, Sendable {
        public let from: Int
        public let to: Int
        public var count: Int
    }
    public struct Summary: Codable, Equatable, Sendable {
        public let shapes: [ObservationShape]
        public let adjacentSamples: [Pair]
        public let accepted: Int
        public let skipped: Int
    }
    public enum Result: Equatable, Sendable {
        case accepted, skipped, closed, budget
    }

    private let task: UUID
    private let app: String
    private var active = true
    private var lastSequence: Int?
    private var previous: Int?
    private var shapes: [ObservationShape] = []
    private var pairs: [Pair] = []
    private var accepted = 0
    private var skipped = 0
    private let budget = 32
    private let shapeLimit = 8

    public init?(task: UUID, expectedBundleID: String, optedIn: Bool) {
        guard optedIn, !expectedBundleID.isEmpty else { return nil }
        self.task = task
        self.app = expectedBundleID
    }

    /// sequence is a host-local delivery counter, NOT Core's action generation or freshness proof.
    /// Never infer a causal action, transition, or successful goal from consecutive observations.
    public func record(_ answer: PokiCore.ToolAnswer, task: UUID, sequence: Int,
                       fullRequested: Bool) -> Result {
        guard active else { return .closed }
        guard task == self.task else { close(); return .closed }
        if let front = answer.readApp, front != app {
            close(); return .closed
        }
        if let front = answer.numberedScreen?.bundleID, front != app {
            close(); return .closed
        }
        if answer.waitingForOwner || answer.manualUnlockRequired || answer.automationAuthorizationDeclined ||
            answer.splitView != nil || answer.splitViewNeedsRead ||
            answer.numberedScreen?.elements.values.contains(where: {
                ["SecureTextField", "Alert", "Sheet", "Keyboard"].contains($0.type)
            }) == true {
            close(); return .closed
        }
        guard accepted + skipped < budget else { previous = nil; return .budget }
        guard sequence >= 0, lastSequence.map({ sequence > $0 }) ?? true else {
            skipped += 1; previous = nil; return .skipped
        }
        if let last = lastSequence, sequence - last != 1 { previous = nil }
        lastSequence = sequence
        guard let shape = ShadowObservation.shape(answer, optedIn: true,
                    fullRequested: fullRequested, expectedBundleID: app) else {
            skipped += 1; previous = nil; return .skipped
        }
        let index: Int
        if let known = shapes.firstIndex(of: shape) {
            index = known
        } else {
            guard shapes.count < shapeLimit else { skipped += 1; previous = nil; return .skipped }
            index = shapes.count
            shapes.append(shape)
        }
        if let from = previous {
            if let i = pairs.firstIndex(where: { $0.from == from && $0.to == index }) {
                pairs[i].count += 1
            } else {
                pairs.append(Pair(from: from, to: index, count: 1))
            }
        }
        previous = index
        accepted += 1
        return .accepted
    }

    public func summary(task: UUID) -> Summary? {
        guard active, self.task == task else { return nil }
        return Summary(shapes: shapes, adjacentSamples: pairs, accepted: accepted, skipped: skipped)
    }

    /// Caller must invoke at task end or consent revocation. No claim of secure erasure of
    /// previously returned value copies. Do not persist or export these summaries without consent.
    public func close() {
        active = false
        lastSequence = nil
        previous = nil
        shapes.removeAll(keepingCapacity: false)
        pairs.removeAll(keepingCapacity: false)
        accepted = 0
        skipped = 0
    }
}
