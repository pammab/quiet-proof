import Foundation

/// Invoiced amounts computed by code from invoices read on this phone. The AI never computes any of these.
/// These are amounts the person billed, not payments seen in a bank account (that cross-check happens on the computer).
struct ProofSummary: Equatable {
    var currency: String
    var invoiceCount: Int
    var firstMonth: String     // "YYYY-MM"
    var lastMonth: String
    /// Every calendar month from the first to the last invoice, including months without one.
    var monthsCovered: Int
    var monthsWithIncome: Int
    var totalCents: Int
    /// total / monthsCovered, rounded half up to a cent.
    var averageMonthlyCents: Int
    /// Share of the total from the largest client, in whole percent (nil when no client names were read).
    var largestClientPercent: Int?
    var documentedCount: Int
    /// Invoices marked "Check this" (yellow): left out until the person confirms or corrects them.
    var toCheckCount: Int
    var selfReportedCount: Int
    /// Invoices in other currencies, not mixed into the figures above.
    var otherCurrencies: [String: Int]
}

enum ProofEngine {
    static func monthIndex(_ month: String) -> Int? {
        let p = month.split(separator: "-")
        guard p.count == 2, let y = Int(p[0]), let m = Int(p[1]), (1...12).contains(m) else { return nil }
        return y * 12 + (m - 1)
    }

    /// Uses green invoices only (yellow ones wait for the person to check them). Picks the currency with the most
    /// invoices; others are listed, not converted.
    static func summary(_ docs: [ReadDocument]) -> ProofSummary? {
        let toCheck = docs.filter { $0.kind == .invoice && $0.status == .yellow }.count
        let invoices = docs.filter { $0.kind == .invoice && $0.status == .green }
        guard !invoices.isEmpty else { return nil }
        let byCurrency = Dictionary(grouping: invoices, by: \.currency)
        guard let (currency, main) = byCurrency.max(by: { a, b in
            a.value.count != b.value.count ? a.value.count < b.value.count : a.key > b.key
        }) else { return nil }
        let months = main.compactMap { monthIndex($0.month) }
        guard let lo = months.min(), let hi = months.max() else { return nil }
        let covered = hi - lo + 1
        let total = main.reduce(0) { $0 + $1.amountCents }
        let average = (total * 2 + covered) / (covered * 2) // half up, integers only
        var byClient: [String: Int] = [:]
        for d in main {
            if let p = d.party?.lowercased().trimmingCharacters(in: .whitespaces), !p.isEmpty { byClient[p, default: 0] += d.amountCents }
        }
        let largest = byClient.values.max().map { Int((Double($0) * 100 / Double(total)).rounded()) }
        var others: [String: Int] = [:]
        for (c, list) in byCurrency where c != currency { others[c] = list.reduce(0) { $0 + $1.amountCents } }
        func label(_ i: Int) -> String { String(format: "%04d-%02d", i / 12, i % 12 + 1) }
        return ProofSummary(
            currency: currency, invoiceCount: main.count, firstMonth: label(lo), lastMonth: label(hi),
            monthsCovered: covered, monthsWithIncome: Set(months).count, totalCents: total, averageMonthlyCents: average,
            largestClientPercent: largest, documentedCount: main.filter { $0.evidence == .documented }.count,
            toCheckCount: toCheck, selfReportedCount: main.filter { $0.evidence == .selfReported }.count, otherCurrencies: others)
    }

    /// The only data the "Explain my proof" request may contain: computed figures, no names, no documents.
    static func explainPayload(_ s: ProofSummary) -> String {
        var lines = [
            "Currency: \(s.currency)",
            "Period: \(s.firstMonth) to \(s.lastMonth) (\(s.monthsCovered) month\(s.monthsCovered == 1 ? "" : "s"))",
            "Months with at least one invoice: \(s.monthsWithIncome)",
            "Invoices: \(s.invoiceCount) (documented: \(s.documentedCount), self-reported: \(s.selfReportedCount))",
            "Average invoiced per month: \(Money.format(s.averageMonthlyCents, s.currency))",
        ]
        if let p = s.largestClientPercent { lines.append("Largest client share of the invoiced total: \(p)%") }
        return lines.joined(separator: "\n")
    }

    static func explainPrompt(_ payload: String) -> String {
        """
        Write 2 or 3 short, plain English sentences for a landlord explaining what these figures show about a freelancer's work. \
        Use only the figures below; do not add, change or calculate any number. Say these are amounts the freelancer invoiced, \
        from their own invoices read on their phone, not payments checked with a bank. No advice.
        FIGURES:
        \(payload)
        """
    }

    /// Numbers in the AI's text that are not in the payload (the text is then not shown as written).
    static func unknownNumbers(in text: String, payload: String) -> [String] {
        let pattern = #"\d[\d,]*(\.\d+)?"#
        func numbers(_ s: String) -> Set<String> {
            let re = try! NSRegularExpression(pattern: pattern)
            return Set(re.matches(in: s, range: NSRange(s.startIndex..., in: s)).compactMap {
                Range($0.range, in: s).map { s[$0].replacingOccurrences(of: ",", with: "") }
            })
        }
        let allowed = numbers(payload)
        return numbers(text).subtracting(allowed).sorted()
    }
}
