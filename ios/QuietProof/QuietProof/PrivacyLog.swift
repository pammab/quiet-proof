import Foundation
import Observation

/// What ran where, and exactly what left the iPhone (nothing, unless the person approved it). Kept in memory only.
@Observable
final class PrivacyLog {
    struct Entry: Identifiable {
        let id = UUID()
        let time = Date()
        let text: String
        let ranOn: RanOn
        /// Exactly what was sent off the phone, or nil when nothing was.
        let sent: String?
    }

    private(set) var entries: [Entry] = []

    func add(_ text: String, ranOn: RanOn, sent: String? = nil) {
        entries.insert(Entry(text: text, ranOn: ranOn, sent: sent), at: 0)
        if entries.count > 100 { entries.removeLast() }
    }
}
