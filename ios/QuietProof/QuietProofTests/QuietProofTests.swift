import XCTest
import CryptoKit
@testable import QuietProof

final class ValidatorTests: XCTestCase {
    let text = "ANA REYES DESIGN (fictional)\nINVOICE INV-1050\nDate: 2026-05-04\nBill to: Bloom Studio LLC\nTOTAL DUE USD 2,400.00"

    func testGoodAnswerIsGreen() {
        let r = DocumentValidator.check(#"```json {"kind":"invoice","party":"Bloom Studio LLC","number":"INV-1050","date":"2026-05-04","total":2400,"currency":"usd"} ```"#,
                                        sourceText: text, today: "2026-11-23")
        XCTAssertEqual(r.problems, [])
        XCTAssertEqual(r.warnings, [])
        XCTAssertEqual(r.reading?.amountCents, 240_000)
        XCTAssertEqual(r.reading?.currency, "USD")
    }

    func testTotalNotInTextIsYellow() {
        let r = DocumentValidator.check(#"{"kind":"invoice","party":"Bloom","number":"1","date":"2026-05-04","total":2500,"currency":"USD"}"#,
                                        sourceText: text, today: "2026-11-23")
        XCTAssertEqual(r.problems, [])
        XCTAssertTrue(r.warnings.contains("The total was not found in the text of the photo."))
    }

    func testBadAnswersAreProblems() {
        XCTAssertFalse(DocumentValidator.check("no json here", sourceText: text).problems.isEmpty)
        XCTAssertFalse(DocumentValidator.check(#"{"kind":"invoice","date":"2026-02-30","total":10,"currency":"USD"}"#, sourceText: text).problems.isEmpty)
        XCTAssertFalse(DocumentValidator.check(#"{"kind":"invoice","date":"2026-02-03","total":-5,"currency":"USD"}"#, sourceText: text).problems.isEmpty)
        XCTAssertFalse(DocumentValidator.check(#"{"kind":"invoice","date":"2026-02-03","total":"$5","currency":"USD"}"#, sourceText: text).problems.isEmpty)
        XCTAssertFalse(DocumentValidator.check(#"{"kind":"other","date":"2026-02-03","total":5,"currency":"USD"}"#, sourceText: text).problems.isEmpty)
        XCTAssertFalse(DocumentValidator.check(#"{"kind":"receipt","date":"2026-02-03","total":5,"currency":"$"}"#, sourceText: text).problems.isEmpty)
    }

    func testDateAndCurrencyMustBeInTheText() {
        XCTAssertTrue(DocumentValidator.dateAppears("2026-05-20", in: "Issued May 20, 2026"))
        XCTAssertTrue(DocumentValidator.dateAppears("2026-05-04", in: "Date: 05/04/2026"))
        XCTAssertTrue(DocumentValidator.dateAppears("2026-05-04", in: "4 May 2026"))
        XCTAssertFalse(DocumentValidator.dateAppears("2026-05-04", in: "Date: 2026-05-14"))
        XCTAssertTrue(DocumentValidator.currencyAppears("USD", in: "Total: $950.00"))
        XCTAssertTrue(DocumentValidator.currencyAppears("EUR", in: "Total 950,00 €"))
        XCTAssertFalse(DocumentValidator.currencyAppears("EUR", in: "Total $950.00"))
        XCTAssertTrue(DocumentValidator.dateOrderIsAmbiguous("2026-05-04", in: "Date: 05/04/2026"))
        XCTAssertFalse(DocumentValidator.dateOrderIsAmbiguous("2026-05-04", in: "Date: 2026-05-04"))
        XCTAssertFalse(DocumentValidator.dateOrderIsAmbiguous("2026-05-20", in: "Date: 05/20/2026"))
        let r = DocumentValidator.check(#"{"kind":"invoice","party":"Bloom","number":"1","date":"2026-05-05","total":2400,"currency":"EUR"}"#,
                                        sourceText: text, today: "2026-11-23")
        XCTAssertTrue(r.warnings.contains("The date was not found in the text of the photo."))
        XCTAssertTrue(r.warnings.contains("The currency was not found in the text of the photo."))
    }

    func testFutureDateWarns() {
        let r = DocumentValidator.check(#"{"kind":"receipt","party":"Shop","date":"2027-01-01","total":2400,"currency":"USD"}"#, sourceText: text, today: "2026-11-23")
        XCTAssertTrue(r.warnings.contains("The date is in the future."))
    }
}

final class MoneyTests: XCTestCase {
    func testCents() {
        XCTAssertEqual(Money.cents(from: 0.1 + 0.2), 30)
        XCTAssertEqual(Money.cents(from: 1250.5), 125_050)
        XCTAssertNil(Money.cents(from: 0))
        XCTAssertEqual(Money.cents(fromTyped: "1,250.50"), 125_050)
        XCTAssertEqual(Money.cents(fromTyped: "64.5"), 6_450)
        XCTAssertNil(Money.cents(fromTyped: "12abc"))
        XCTAssertEqual(Money.cents(fromTyped: "1250,50"), 125_050) // comma as decimal mark
        XCTAssertEqual(Money.cents(fromTyped: "1,25"), 125)
        XCTAssertEqual(Money.cents(fromTyped: "1,250"), 125_000)   // comma as thousands separator
        XCTAssertNil(Money.cents(fromTyped: "1,25,0"))
    }

    func testAppearsOnlyAsWholeNumber() {
        XCTAssertTrue(Money.appears(240_000, in: "TOTAL 2,400.00"))
        XCTAssertTrue(Money.appears(240_000, in: "Amount due 2400.00"))
        XCTAssertTrue(Money.appears(240_000, in: "Total 2.400,00 EUR"))
        XCTAssertTrue(Money.appears(6_450, in: "TOTAL USD 64.50"))
        XCTAssertFalse(Money.appears(6_450, in: "TOTAL 164.50"))
        XCTAssertFalse(Money.appears(240_000, in: "Total 12,400.00"))
        XCTAssertFalse(Money.appears(240_000, in: "Total 2,400.50"))
        XCTAssertFalse(Money.appears(105_000, in: "INVOICE INV-1050  Date: 2026-05-04")) // an invoice number is not a total
        XCTAssertFalse(Money.appears(202_600, in: "Date: 2026-05-04"))                   // nor a year
        XCTAssertTrue(Money.appears(105_000, in: "Total: $1,050.00"))
    }
}

final class ProofEngineTests: XCTestCase {
    func doc(_ date: String, _ cents: Int, _ party: String?, _ kind: DocumentKind = .invoice, currency: String = "USD",
             status: ReadStatus = .green, evidence: EvidenceLevel = .documented) -> ReadDocument {
        ReadDocument(kind: kind, party: party, number: nil, date: date, amountCents: cents, currency: currency, status: status,
                     warnings: [], evidence: evidence, ranOn: .device)
    }

    func testSummaryCountsEveryMonthInThePeriod() throws {
        let s = try XCTUnwrap(ProofEngine.summary([
            doc("2026-05-04", 240_000, "Bloom Studio LLC"),
            doc("2026-05-20", 95_000, "Juniper Lane Co."),
            doc("2026-07-02", 240_000, "bloom studio llc", evidence: .selfReported),
            doc("2026-06-10", 999_999, "Shop", .receipt),               // receipts are not income
            doc("2026-06-11", 500_000, "X", status: .red),              // unreadable: not counted
            doc("2026-06-12", 10_000, "Y", currency: "EUR"),            // listed, not converted
            doc("2026-06-13", 700_000, "Z", status: .yellow),           // "Check this": not counted until confirmed
        ]))
        XCTAssertEqual(s.toCheckCount, 1)
        XCTAssertEqual(s.monthsCovered, 3)          // May, June (none), July
        XCTAssertEqual(s.monthsWithIncome, 2)
        XCTAssertEqual(s.totalCents, 575_000)
        XCTAssertEqual(s.averageMonthlyCents, 191_667) // 575,000 / 3 = 191,666.67 → half up
        XCTAssertEqual(s.largestClientPercent, 83)  // 480,000 / 575,000
        XCTAssertEqual(s.documentedCount, 2)
        XCTAssertEqual(s.selfReportedCount, 1)
        XCTAssertEqual(s.otherCurrencies, ["EUR": 10_000])
    }

    func testPayloadHasNoNamesAndUnknownNumbersAreCaught() throws {
        let s = try XCTUnwrap(ProofEngine.summary([doc("2026-05-04", 240_000, "Bloom Studio LLC")]))
        let payload = ProofEngine.explainPayload(s)
        XCTAssertFalse(payload.contains("Bloom"))
        XCTAssertEqual(ProofEngine.unknownNumbers(in: "About $2,400.00 a month in 2026.", payload: payload), [])
        XCTAssertEqual(ProofEngine.unknownNumbers(in: "About $3,000 a month.", payload: payload), ["3000"])
    }

    func testNoInvoicesNoSummary() {
        XCTAssertNil(ProofEngine.summary([doc("2026-05-04", 100, "Shop", .receipt)]))
    }
}

final class RelayTests: XCTestCase {
    // Same fixed example as shared/relay-vector.json (checked by the web tests too).
    let link = "https://quietproof.example/capture.html#r=abcdefghijklmnopqrstuvwx&k=AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"

    func testLockMatchesTheWebExample() throws {
        let target = try Relay.parse(link)
        XCTAssertEqual(target.id, "abcdefghijklmnopqrstuvwx")
        let nonce = try AES.GCM.Nonce(data: Data([0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xab]))
        let sealed = try Relay.lock(Data("Quiet Proof relay test".utf8), key: target.key, nonce: nonce)
        XCTAssertEqual(sealed.iv, "oKGio6Slpqeoqaqr")
        XCTAssertEqual(sealed.data, "t20VSDHrUs0NCuHzdR+svwmMLXXhw051D1+yY0bf1voo7WUhM7A=")
    }

    func testBadLinksAreRefused() {
        for bad in ["", "hello", "https://x.example/capture.html#r=short&k=x",
                    "https://x.example/other.html#r=abcdefghijklmnopqrstuvwx&k=AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
                    "https://x.example/capture.html?mock=1#r=abcdefghijklmnopqrstuvwx&k=AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"] {
            XCTAssertThrowsError(try Relay.parse(bad), bad)
        }
    }

    func testRandomIdsFitTheRules() {
        let id = Relay.randomId()
        XCTAssertEqual(id.count, 24)
        XCTAssertNotNil(id.range(of: #"^[A-Za-z0-9_-]{20,40}$"#, options: .regularExpression))
        XCTAssertNotEqual(id, Relay.randomId())
    }
}
