import XCTest
@testable import PokiCore

final class PendingBackupNoteLimitTests: XCTestCase {
    func testPendingBackupWithNormalizedDuplicatesSurvivesLocalSaveAndRetry() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let url = dir.appendingPathComponent("memory.json")
        let backupDir = dir.appendingPathComponent("AgentBackup")
        let backup = backupDir.appendingPathComponent(SkillStore.backupName)
        let marker = backupDir.appendingPathComponent(".last-written")
        let store = SkillStore(url: url, backupDirectory: backupDir)
        let original = try XCTUnwrap(store.remember("Existing fact", by: SkillStore.owner))
        let priorMarker = try Data(contentsOf: marker)
        let text = String(repeating: "x", count: SkillStore.maxNoteLength)
        let pending = Data("""
        {"schema":"poki.agent-backup/2","skills":[],"runs":[],"notes":[
        {"id":"duplicate","text":"  EXISTING FACT  ","by":"Poki","at":"2026-11-01T10:00:00Z"},
        {"id":"one","text":"  \(text)first  ","by":"Poki","at":"2026-11-01T10:00:00Z"},
        {"id":"two","text":"\(text.uppercased())second","by":"Poki","at":"2026-11-01T10:00:00Z"},
        {"id":"blank","text":"  ","by":"Poki","at":"2026-11-01T10:00:00Z"}]}
        """.utf8)
        try pending.write(to: backup, options: .atomic)
        _ = store.remember("Intervening local fact", by: SkillStore.owner)
        XCTAssertEqual(try Data(contentsOf: backup), pending)
        XCTAssertEqual(try Data(contentsOf: marker), priorMarker)

        let reopened = SkillStore(url: url, backupDirectory: backupDir)
        XCTAssertNotNil(reopened.importRestoredBackup())
        XCTAssertEqual(Set(reopened.notes.map(\.text)), ["Existing fact", "Intervening local fact", text])
        XCTAssertEqual(reopened.note("Existing fact")?.id, original.id)
        XCTAssertEqual(reopened.note(text)?.id, "one")
        XCTAssertEqual(try String(contentsOf: marker, encoding: .utf8),
                       SkillStore.hash(try Data(contentsOf: backup)))
        XCTAssertNil(reopened.importRestoredBackup())
        XCTAssertEqual(SkillStore(url: url).notes, reopened.notes)
    }
}
