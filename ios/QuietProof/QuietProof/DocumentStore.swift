import Foundation
import Observation
import UIKit

/// Documents read on this iPhone. Saved only in the app's own storage with iOS file protection
/// (unreadable while the phone is locked). Nothing here is synced or uploaded.
@Observable
final class DocumentStore {
    private(set) var documents: [ReadDocument] = []
    private let folder: URL

    init(folder: URL? = nil) {
        let base = folder ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("QuietProof", isDirectory: true)
        self.folder = base
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true,
                                                 attributes: [.protectionKey: FileProtectionType.complete])
        var url = base
        var values = URLResourceValues()
        values.isExcludedFromBackup = true // private documents stay on this phone, not in iCloud backups
        try? url.setResourceValues(values)
        load()
    }

    private var indexURL: URL { folder.appendingPathComponent("documents.json") }

    private func load() {
        guard let data = try? Data(contentsOf: indexURL),
              let docs = try? JSONDecoder().decode([ReadDocument].self, from: data) else { return }
        documents = docs
    }

    private func save() throws {
        let data = try JSONEncoder().encode(documents)
        try data.write(to: indexURL, options: [.atomic, .completeFileProtection])
    }

    func add(_ doc: ReadDocument) throws {
        documents.insert(doc, at: 0)
        do { try save() } catch { documents.removeAll { $0.id == doc.id }; throw error }
    }

    func update(_ doc: ReadDocument) throws {
        guard let i = documents.firstIndex(where: { $0.id == doc.id }) else { return }
        let old = documents[i]
        documents[i] = doc
        do { try save() } catch { documents[i] = old; throw error }
    }

    func remove(_ doc: ReadDocument) {
        documents.removeAll { $0.id == doc.id }
        if let f = doc.photoFile { try? FileManager.default.removeItem(at: folder.appendingPathComponent(f)) }
        try? save()
    }

    func removeAll() {
        for d in documents { if let f = d.photoFile { try? FileManager.default.removeItem(at: folder.appendingPathComponent(f)) } }
        documents = []
        try? save()
    }

    /// Keeps a small copy of the photo (re-encoded, so camera details such as location are not kept).
    func savePhoto(_ image: UIImage) -> String? {
        guard let jpeg = PhotoShrinker.jpeg(image, maxBytes: 700_000) else { return nil }
        let name = UUID().uuidString + ".jpg"
        do { try jpeg.write(to: folder.appendingPathComponent(name), options: [.atomic, .completeFileProtection]) } catch { return nil }
        return name
    }

    func photo(_ doc: ReadDocument) -> UIImage? {
        guard let f = doc.photoFile else { return nil }
        return UIImage(contentsOfFile: folder.appendingPathComponent(f).path)
    }
}
