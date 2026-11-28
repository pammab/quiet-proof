import Foundation

enum DocumentKind: String, Codable, CaseIterable, Identifiable {
    case invoice, receipt
    var id: String { rawValue }
    var label: String { self == .invoice ? "Invoice" : "Receipt" }
}

/// How much a figure can be trusted. Same words as the web app. The phone app can reach the first two;
/// "cross-checked" and "client-confirmed" happen on the computer (bank statements, client links).
enum EvidenceLevel: String, Codable {
    case selfReported = "self-reported"
    case documented
    var label: String { self == .selfReported ? "Self-reported" : "Documented" }
}

/// Traffic light for a read document.
enum ReadStatus: String, Codable {
    case green, yellow, red
    var label: String {
        switch self {
        case .green: "Read"
        case .yellow: "Check this"
        case .red: "Could not read"
        }
    }
}

/// Where a piece of AI work ran. Decided from what the SDK reports, never assumed.
enum RanOn: String, Codable {
    case device, cloud, noAI
    var label: String {
        switch self {
        case .device: "On this iPhone"
        case .cloud: "Cloud (approved)"
        case .noAI: "No AI"
        }
    }
    var symbol: String {
        switch self {
        case .device: "lock.iphone"
        case .cloud: "cloud"
        case .noAI: "hand.raised"
        }
    }
}

/// One document read on this phone. Amounts are whole cents (Int): code does all the math.
struct ReadDocument: Codable, Identifiable, Equatable {
    var id = UUID()
    var kind: DocumentKind
    /// Client (invoice) or shop (receipt), as printed.
    var party: String?
    var number: String?
    /// "YYYY-MM-DD"
    var date: String
    var amountCents: Int
    var currency: String
    var status: ReadStatus
    var warnings: [String]
    var evidence: EvidenceLevel
    var ranOn: RanOn
    var addedAt = Date()
    /// File name of the photo kept on this phone (protected storage), if any.
    var photoFile: String?

    var month: String { String(date.prefix(7)) }
}

/// What the on-device model must return (checked by `DocumentValidator`, never trusted as is).
struct ModelReading: Decodable {
    var kind: String?
    var party: String?
    var number: String?
    var date: String?
    var total: Double?
    var currency: String?

    enum CodingKeys: String, CodingKey { case kind, party, number, date, total, currency }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        kind = try? c.decodeIfPresent(String.self, forKey: .kind)
        party = try? c.decodeIfPresent(String.self, forKey: .party)
        number = (try? c.decodeIfPresent(String.self, forKey: .number)) ?? (try? c.decodeIfPresent(Int.self, forKey: .number)).map(String.init)
        date = try? c.decodeIfPresent(String.self, forKey: .date)
        currency = try? c.decodeIfPresent(String.self, forKey: .currency)
        // A plain number, or a plain number written as text ("1250.50"); anything else stays nil and fails validation.
        if let d = try? c.decodeIfPresent(Double.self, forKey: .total) {
            total = d
        } else if let s = try? c.decodeIfPresent(String.self, forKey: .total),
                  s.range(of: #"^\d+(\.\d+)?$"#, options: .regularExpression) != nil {
            total = Double(s)
        } else {
            total = nil
        }
    }
}
