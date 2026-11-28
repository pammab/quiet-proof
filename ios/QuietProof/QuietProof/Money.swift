import Foundation

enum Money {
    /// Converts a model number (e.g. 1250.5) to whole cents without floating-point drift.
    static func cents(from value: Double) -> Int? {
        guard value.isFinite, value > 0, value < 10_000_000 else { return nil }
        let d = Decimal(string: String(format: "%.2f", value), locale: Locale(identifier: "en_US_POSIX")) ?? 0
        var scaled = d * 100
        var rounded = Decimal()
        NSDecimalRound(&rounded, &scaled, 0, .plain)
        let n = NSDecimalNumber(decimal: rounded).intValue
        return n > 0 ? n : nil
    }

    /// What a person types: "1250", "1250.5", "1,250.50" (comma = thousands, groups of 3) or "1250,50" (comma = decimal
    /// mark, as on many keyboards outside the US). Anything else (e.g. "1,25,0") is refused rather than guessed.
    static func cents(fromTyped text: String) -> Int? {
        let t = text.trimmingCharacters(in: .whitespaces)
        let normalized: String
        if t.range(of: #"^\d{1,7}(\.\d{1,2})?$"#, options: .regularExpression) != nil { normalized = t }
        else if t.range(of: #"^\d{1,3}(,\d{3}){1,2}(\.\d{1,2})?$"#, options: .regularExpression) != nil { normalized = t.replacingOccurrences(of: ",", with: "") }
        else if t.range(of: #"^\d{1,7},\d{1,2}$"#, options: .regularExpression) != nil { normalized = t.replacingOccurrences(of: ",", with: ".") }
        else { return nil }
        guard let d = Decimal(string: normalized, locale: Locale(identifier: "en_US_POSIX")) else { return nil }
        let n = NSDecimalNumber(decimal: d * 100).intValue
        return n > 0 ? n : nil
    }

    static func format(_ cents: Int, _ currency: String) -> String {
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.currencyCode = currency
        f.locale = Locale(identifier: "en_US")
        return f.string(from: NSDecimalNumber(value: cents).dividing(by: NSDecimalNumber(value: 100))) ?? "\(currency) \(cents / 100).\(String(format: "%02d", cents % 100))"
    }

    /// Every way the amount could be printed in the recognised text ("1,250.00", "1250.00", "1 250,00", "1250").
    static func printedForms(_ cents: Int) -> [String] {
        let whole = cents / 100, frac = String(format: "%02d", cents % 100)
        let g = NumberFormatter()
        g.numberStyle = .decimal
        g.locale = Locale(identifier: "en_US_POSIX")
        g.usesGroupingSeparator = true
        g.groupingSeparator = ","
        g.groupingSize = 3
        let grouped = g.string(from: NSNumber(value: whole)) ?? String(whole)
        let plain = String(whole)
        var forms = [
            "\(grouped).\(frac)", "\(plain).\(frac)",
            "\(grouped.replacingOccurrences(of: ",", with: ".")),\(frac)", "\(plain),\(frac)",
            "\(grouped.replacingOccurrences(of: ",", with: " ")),\(frac)",
        ]
        if cents % 100 == 0 { forms += [grouped, plain] }
        return Array(Set(forms))
    }

    /// True when a printed form of `cents` stands alone in `text`: not part of a longer number, a code ("INV-1050",
    /// "#1050"), a date ("05/2026") or a word.
    static func appears(_ cents: Int, in text: String) -> Bool {
        printedForms(cents).contains { form in
            let pattern = #"(?<![\d.,/\-A-Za-z#])"# + NSRegularExpression.escapedPattern(for: form) + #"(?![\d/\-]|[.,]\d)"#
            return text.range(of: pattern, options: .regularExpression) != nil
        }
    }
}
