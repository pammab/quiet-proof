import Foundation

/// Checks every answer of the on-device model. The model only reads; this code decides what is accepted.
/// `problems` = the answer cannot be used (ask once more, then red). `warnings` = usable but "Check this" (yellow).
struct ValidationResult {
    var reading: (kind: DocumentKind, party: String?, number: String?, date: String, amountCents: Int, currency: String)?
    var problems: [String]
    var warnings: [String]
}

enum DocumentValidator {
    static let maxTextCharacters = 6_000 // the on-device model accepts about 4,096 tokens per request

    /// The prompt sent to the on-device model (text recognised on this phone, never the photo).
    static func prompt(for text: String) -> String {
        """
        You read the text of ONE financial document, recognised from a photo. Decide if it is an invoice (a bill the freelancer \
        sent to a client) or a receipt (proof of a purchase). Return ONLY one JSON object, no text around it. Dates as YYYY-MM-DD. \
        The total as a plain number (no currency sign, no thousands separators). Currency as a 3-letter ISO code. \
        If a field is not in the text, use null. Never guess or calculate numbers.
        JSON: {"kind":"invoice"|"receipt"|"other","party":string|null,"number":string|null,"date":"YYYY-MM-DD","total":number,"currency":"3-letter code"}
        "party" is the client for an invoice, the shop for a receipt.
        DOCUMENT TEXT:
        \(String(text.prefix(maxTextCharacters)))
        """
    }

    /// Pulls the first {...} object out of the model's text (it sometimes adds code fences).
    static func decode(_ answer: String) -> ModelReading? {
        guard let start = answer.firstIndex(of: "{"), let end = answer.lastIndex(of: "}"), start < end else { return nil }
        return try? JSONDecoder().decode(ModelReading.self, from: Data(answer[start...end].utf8))
    }

    static func isISODate(_ s: String?) -> Bool {
        guard let s, s.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil else { return false }
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyy-MM-dd"
        f.isLenient = false
        guard let d = f.date(from: s) else { return false }
        return f.string(from: d) == s
    }

    static func today() -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: Date())
    }

    static func check(_ answer: String, sourceText: String, today: String = DocumentValidator.today()) -> ValidationResult {
        guard let r = decode(answer) else {
            return ValidationResult(reading: nil, problems: ["The answer was not a JSON object."], warnings: [])
        }
        var problems: [String] = [], warnings: [String] = []
        let kind = DocumentKind(rawValue: (r.kind ?? "").lowercased())
        if kind == nil { problems.append("This does not look like an invoice or a receipt.") }
        if !isISODate(r.date) { problems.append("The date must be a real date as YYYY-MM-DD.") }
        let cents = r.total.flatMap(Money.cents(from:))
        if cents == nil { problems.append("The total must be a number greater than 0.") }
        let currency = (r.currency ?? "").uppercased()
        if currency.range(of: #"^[A-Z]{3}$"#, options: .regularExpression) == nil {
            problems.append("The currency must be a 3-letter code like USD or EUR.")
        }
        guard problems.isEmpty, let kind, let date = r.date, let cents else {
            return ValidationResult(reading: nil, problems: problems, warnings: warnings)
        }
        // Grounding: the total must be printed in the text this phone recognised.
        if !Money.appears(cents, in: sourceText) { warnings.append("The total was not found in the text of the photo.") }
        if !dateAppears(date, in: sourceText) { warnings.append("The date was not found in the text of the photo.") }
        else if dateOrderIsAmbiguous(date, in: sourceText) { warnings.append("The date is printed with numbers only, so day and month could be swapped: check it.") }
        if !currencyAppears(currency, in: sourceText) { warnings.append("The currency was not found in the text of the photo.") }
        if date > today { warnings.append("The date is in the future.") }
        let party = r.party?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty
        if party == nil { warnings.append(kind == .invoice ? "No client name found." : "No shop name found.") }
        if kind == .invoice && r.number?.nilIfEmpty == nil { warnings.append("No invoice number found.") }
        return ValidationResult(
            reading: (kind, party.map { String($0.prefix(80)) }, r.number.map { String($0.prefix(40)) }, date, cents, currency),
            problems: [], warnings: warnings)
    }
}

extension DocumentValidator {
    /// The common ways a date is printed (2026-05-04, 05/04/2026, 4/5/2026, 04.05.2026, May 4, 2026, 4 May 2026, …).
    static func dateForms(_ iso: String) -> [String] {
        let parse = DateFormatter()
        parse.calendar = Calendar(identifier: .gregorian)
        parse.locale = Locale(identifier: "en_US_POSIX")
        parse.timeZone = TimeZone(identifier: "UTC")
        parse.dateFormat = "yyyy-MM-dd"
        guard let d = parse.date(from: iso) else { return [iso] }
        let patterns = ["yyyy-MM-dd", "yyyy/MM/dd", "MM/dd/yyyy", "M/d/yyyy", "dd/MM/yyyy", "d/M/yyyy", "dd.MM.yyyy", "d.M.yyyy",
                        "dd-MM-yyyy", "MM-dd-yyyy", "MMMM d, yyyy", "MMM d, yyyy", "MMM. d, yyyy", "MMMM d yyyy", "MMM d yyyy",
                        "d MMMM yyyy", "d MMM yyyy", "dd MMM yyyy", "MM/dd/yy", "dd/MM/yy", "M/d/yy"]
        return Array(Set(patterns.map { p in
            let f = DateFormatter()
            f.calendar = parse.calendar; f.locale = parse.locale; f.timeZone = parse.timeZone; f.dateFormat = p
            return f.string(from: d)
        }))
    }

    static func dateAppears(_ iso: String, in text: String) -> Bool {
        let flat = text.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        return dateForms(iso).contains { form in
            let pattern = #"(?<![\d])"# + NSRegularExpression.escapedPattern(for: form) + #"(?![\d])"#
            return flat.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
        }
    }

    /// True when the date is found only as numbers like 05/04/2026, where day and month could be either way round.
    static func dateOrderIsAmbiguous(_ iso: String, in text: String) -> Bool {
        let p = iso.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3, p[2] <= 12, p[1] != p[2] else { return false }
        let clear = ["yyyy-MM-dd", "yyyy/MM/dd", "MMMM d, yyyy", "MMM d, yyyy", "MMM. d, yyyy", "MMMM d yyyy", "MMM d yyyy",
                     "d MMMM yyyy", "d MMM yyyy", "dd MMM yyyy"]
        let parse = DateFormatter()
        parse.calendar = Calendar(identifier: .gregorian); parse.locale = Locale(identifier: "en_US_POSIX")
        parse.timeZone = TimeZone(identifier: "UTC"); parse.dateFormat = "yyyy-MM-dd"
        guard let d = parse.date(from: iso) else { return false }
        let flat = text.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        let foundClear = clear.contains { pattern in
            parse.dateFormat = pattern
            let form = parse.string(from: d)
            return flat.range(of: #"(?<![\d])"# + NSRegularExpression.escapedPattern(for: form) + #"(?![\d])"#,
                              options: [.regularExpression, .caseInsensitive]) != nil
        }
        return !foundClear
    }

    /// The code, or its usual symbol, is printed in the text ("$" for USD and other dollars, "€" for EUR, …).
    static func currencyAppears(_ code: String, in text: String) -> Bool {
        if text.range(of: #"(?<![A-Za-z])"# + code + #"(?![A-Za-z])"#, options: [.regularExpression, .caseInsensitive]) != nil { return true }
        let symbols: [String: [String]] = ["USD": ["$"], "CAD": ["$"], "AUD": ["$"], "NZD": ["$"], "EUR": ["€"], "GBP": ["£"],
                                           "JPY": ["¥"], "CNY": ["¥"], "INR": ["₹"], "BRL": ["R$"], "MXN": ["$"]]
        return (symbols[code] ?? []).contains { text.contains($0) }
    }
}

extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}
