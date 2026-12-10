import Foundation
import PokiCore

/// Offline research only. No tool calls, files, network, actions, or approval grants.
public struct ObservationShape: Codable, Equatable, Sendable {
    public let schema: Int
    public let counts: [String: Int]
}

public enum ShadowObservation {
    private static let roles: Set<String> = [
        "Button", "SearchField", "TextField", "NavigationBar", "TabBar", "Switch"
    ]
    private static let terms: [String: String] = [
        "search": "search", "find": "search", "搜索": "search", "查找": "search",
        "back": "back", "返回": "back", "home": "home", "首页": "home",
        "library": "library", "资料库": "library"
    ]

    /// The caller supplies task-local opt-in and expected app; these are not inferred from UI text.
    /// A result is only a redacted structural hint, not freshness, completeness, safety, or identity evidence.
    public static func shape(
        _ answer: PokiCore.ToolAnswer,
        optedIn: Bool,
        fullRequested: Bool,
        expectedBundleID: String
    ) -> ObservationShape? {
        guard optedIn, fullRequested, !expectedBundleID.isEmpty,
              !answer.isError, !answer.waitingForOwner,
              !answer.automationAuthorizationDeclined, !answer.manualUnlockRequired,
              answer.splitView == nil, !answer.splitViewNeedsRead,
              answer.screen != nil, answer.readApp == expectedBundleID,
              let screen = answer.numberedScreen,
              screen.bundleID == expectedBundleID,
              !screen.elements.isEmpty, screen.elements.count < 1000 else { return nil }
        var counts: [String: Int] = [:]
        for element in screen.elements.values {
            guard !element.fromPicture,
                  !["SecureTextField", "Alert", "Sheet", "Keyboard"].contains(element.type) else { return nil }
            guard roles.contains(element.type) else { continue }
            let label = (element.label ?? "").precomposedStringWithCompatibilityMapping
                .trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            let term = terms[label] ?? "other"
            let enabled = element.enabled ? "not-reported-disabled" : "disabled"
            let selected = element.selected ? "selected" : "not-selected"
            let key = [element.type, term, enabled, selected].joined(separator: "|")
            counts[key, default: 0] += 1
        }
        guard !counts.isEmpty else { return nil }
        return ObservationShape(schema: 1, counts: counts)
    }
}
