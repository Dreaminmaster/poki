import Foundation

/// In-memory research-only semantic hints. No action targets, dispatch or persistent memory.
/// All evidence and family attribution must be provided by an independent fixture evaluator.
public actor ShadowHintIndex {
    public enum Intent: String, Sendable { case openSearch, openLibrary }
    public enum Context: String, Sendable { case home, library }
    public enum Decision: Equatable, Sendable {
        case hint(Intent), insufficientEvidence, conflict, closed
    }
    public struct Evidence: Sendable {
        public let goalVerified: Bool
        public let requestSent: Bool
        public let effectObserved: Bool
        public let independentlyReadOnly: Bool
        public init(goalVerified: Bool, requestSent: Bool, effectObserved: Bool, independentlyReadOnly: Bool) {
            self.goalVerified = goalVerified
            self.requestSent = requestSent
            self.effectObserved = effectObserved
            self.independentlyReadOnly = independentlyReadOnly
        }
        fileprivate var verified: Bool {
            goalVerified && requestSent && effectObserved && independentlyReadOnly
        }
    }
    private struct Entry: Sendable {
        let shape: ObservationShape
        let context: Context
        let intent: Intent
        let family: UUID
        let episode: UUID
    }
    private var entries: [Entry] = []
    private var active = true
    private let limit = 32

    public init?(optedIn: Bool) {
        guard optedIn else { return nil }
    }

    /// A demonstration is externally attributed; a sequence of adjacent observations alone is
    /// insufficient. Shape equality is only a retrieval hint and does not identify a screen.
    public func record(shape: ObservationShape, context: Context, intent: Intent,
                       family: UUID, episode: UUID, evidence: Evidence) -> Bool {
        guard active, entries.count < limit, evidence.verified, shape.schema == 1,
              !shape.counts.isEmpty,
              !entries.contains(where: { $0.episode == episode }) else { return false }
        entries.append(Entry(shape: shape, context: context, intent: intent, family: family, episode: episode))
        return true
    }

    /// Exclude the evaluation family from positive support. Any recorded contradictory intent
    /// blocks a hint, including a contradiction observed in that family. A hint never authorizes input.
    public func retrieve(shape: ObservationShape, context: Context, excluding family: UUID) -> Decision {
        guard active else { return .closed }
        let matches = entries.filter { $0.shape == shape && $0.context == context }
        guard let first = matches.first else { return .insufficientEvidence }
        guard matches.allSatisfy({ $0.intent == first.intent }) else { return .conflict }
        let independent = Set(matches.filter { $0.family != family }.map(\.family))
        guard independent.count >= 2 else { return .insufficientEvidence }
        return .hint(first.intent)
    }

    /// No persistence/export. End the research session on consent revocation.
    public func close() {
        active = false
        entries.removeAll(keepingCapacity: false)
    }
}
