package com.quietproof.app.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class ValidatorTest {
    private val text = "ANA REYES DESIGN (fictional)\nINVOICE INV-1050\nDate: 2026-05-04\nBill to: Bloom Studio LLC\nTOTAL DUE USD 2,400.00"

    @Test fun goodAnswerIsGreen() {
        val r = DocumentValidator.check("```json {\"kind\":\"invoice\",\"party\":\"Bloom Studio LLC\",\"number\":\"INV-1050\",\"date\":\"2026-05-04\",\"total\":2400,\"currency\":\"usd\"} ```", text, "2026-11-23")
        assertEquals(emptyList<String>(), r.problems)
        assertEquals(emptyList<String>(), r.warnings)
        assertEquals(240_000L, r.reading?.amountCents)
        assertEquals("USD", r.reading?.currency)
    }

    @Test fun groundingWarnings() {
        val r = DocumentValidator.check("{\"kind\":\"invoice\",\"party\":\"Bloom\",\"number\":\"1\",\"date\":\"2026-05-05\",\"total\":2500,\"currency\":\"EUR\"}", text, "2026-11-23")
        assertEquals(emptyList<String>(), r.problems)
        assertTrue(r.warnings.contains("The total was not found in the text of the photo."))
        assertTrue(r.warnings.contains("The date was not found in the text of the photo."))
        assertTrue(r.warnings.contains("The currency was not found in the text of the photo."))
    }

    @Test fun badAnswersAreProblems() {
        val bad = listOf("no json here",
            "{\"kind\":\"invoice\",\"date\":\"2026-02-30\",\"total\":10,\"currency\":\"USD\"}",
            "{\"kind\":\"invoice\",\"date\":\"2026-02-03\",\"total\":-5,\"currency\":\"USD\"}",
            "{\"kind\":\"invoice\",\"date\":\"2026-02-03\",\"total\":\"\$5\",\"currency\":\"USD\"}",
            "{\"kind\":\"other\",\"date\":\"2026-02-03\",\"total\":5,\"currency\":\"USD\"}",
            "{\"kind\":\"receipt\",\"date\":\"2026-02-03\",\"total\":5,\"currency\":\"\$\"}",
            "{\"kind\":\"receipt\",\"date\":null,\"total\":5,\"currency\":\"USD\"}")
        for (b in bad) assertTrue(b, DocumentValidator.check(b, text).problems.isNotEmpty())
    }

    @Test fun totalAsTextIsAccepted() {
        val r = DocumentValidator.check("{\"kind\":\"invoice\",\"party\":\"B\",\"number\":\"1\",\"date\":\"2026-05-04\",\"total\":\"2400.00\",\"currency\":\"USD\"}", text, "2026-11-23")
        assertEquals(240_000L, r.reading?.amountCents)
    }

    @Test fun datesAndCurrencies() {
        assertTrue(DocumentValidator.dateAppears("2026-05-20", "Issued May 20, 2026"))
        assertTrue(DocumentValidator.dateAppears("2026-05-04", "Date: 05/04/2026"))
        assertTrue(DocumentValidator.dateAppears("2026-05-04", "4 May 2026"))
        assertFalse(DocumentValidator.dateAppears("2026-05-04", "Date: 2026-05-14"))
        assertTrue(DocumentValidator.dateOrderIsAmbiguous("2026-05-04", "Date: 05/04/2026"))
        assertFalse(DocumentValidator.dateOrderIsAmbiguous("2026-05-04", "Date: 2026-05-04"))
        assertFalse(DocumentValidator.dateOrderIsAmbiguous("2026-05-20", "Date: 05/20/2026"))
        assertTrue(DocumentValidator.currencyAppears("USD", "Total: \$950.00"))
        assertTrue(DocumentValidator.currencyAppears("EUR", "Total 950,00 €"))
        assertFalse(DocumentValidator.currencyAppears("EUR", "Total \$950.00"))
        val r = DocumentValidator.check("{\"kind\":\"receipt\",\"party\":\"Shop\",\"date\":\"2027-01-01\",\"total\":2400,\"currency\":\"USD\"}", text, "2026-11-23")
        assertTrue(r.warnings.contains("The date is in the future."))
    }
}

class MoneyTest {
    @Test fun cents() {
        assertEquals(30L, Money.centsFrom(0.1 + 0.2))
        assertEquals(125_050L, Money.centsFrom(1250.5))
        assertNull(Money.centsFrom(0.0))
        assertEquals(125_050L, Money.centsFromTyped("1,250.50"))
        assertEquals(6_450L, Money.centsFromTyped("64.5"))
        assertNull(Money.centsFromTyped("12abc"))
        assertEquals(125_050L, Money.centsFromTyped("1250,50"))   // comma as decimal mark (keyboards outside the US)
        assertEquals(125L, Money.centsFromTyped("1,25"))
        assertEquals(125_000L, Money.centsFromTyped("1,250"))     // comma as thousands separator
        assertEquals(123_456_700L, Money.centsFromTyped("1,234,567"))
        assertNull(Money.centsFromTyped("1,25,0"))
        assertNull(Money.centsFromTyped("1,2345"))
        assertEquals("\$2,400.00", Money.format(240_000, "USD"))
    }

    @Test fun appearsOnlyAsWholeNumber() {
        assertTrue(Money.appears(240_000, "TOTAL 2,400.00"))
        assertTrue(Money.appears(240_000, "Amount due 2400.00"))
        assertTrue(Money.appears(240_000, "Total 2.400,00 EUR"))
        assertTrue(Money.appears(6_450, "TOTAL USD 64.50"))
        assertFalse(Money.appears(6_450, "TOTAL 164.50"))
        assertFalse(Money.appears(240_000, "Total 12,400.00"))
        assertFalse(Money.appears(240_000, "Total 2,400.50"))
        assertFalse(Money.appears(105_000, "INVOICE INV-1050  Date: 2026-05-04"))   // an invoice number is not a total
        assertFalse(Money.appears(105_000, "Receipt #1050"))
        assertFalse(Money.appears(202_600, "Date: 2026-05-04"))                     // nor a year
        assertTrue(Money.appears(105_000, "Total: \$1,050.00"))
    }
}

class ProofEngineTest {
    private fun doc(date: String, cents: Long, party: String?, kind: DocumentKind = DocumentKind.INVOICE, currency: String = "USD",
                    status: ReadStatus = ReadStatus.GREEN, evidence: EvidenceLevel = EvidenceLevel.DOCUMENTED) =
        ReadDocument(kind = kind, party = party, number = null, date = date, amountCents = cents, currency = currency, status = status,
            warnings = emptyList(), evidence = evidence, ranOn = RanOn.DEVICE)

    @Test fun summaryCountsEveryMonthInThePeriod() {
        val s = ProofEngine.summary(listOf(
            doc("2026-05-04", 240_000, "Bloom Studio LLC"),
            doc("2026-05-20", 95_000, "Juniper Lane Co."),
            doc("2026-07-02", 240_000, "bloom studio llc", evidence = EvidenceLevel.SELF_REPORTED),
            doc("2026-06-10", 999_999, "Shop", DocumentKind.RECEIPT),
            doc("2026-06-11", 500_000, "X", status = ReadStatus.RED),
            doc("2026-06-12", 10_000, "Y", currency = "EUR"),
            doc("2026-06-13", 700_000, "Z", status = ReadStatus.YELLOW),
        ))!!
        assertEquals(3, s.monthsCovered)
        assertEquals(2, s.monthsWithInvoice)
        assertEquals(575_000L, s.totalCents)
        assertEquals(191_667L, s.averageMonthlyCents)
        assertEquals(83, s.largestClientPercent)
        assertEquals(2, s.documentedCount)
        assertEquals(1, s.selfReportedCount)
        assertEquals(1, s.toCheckCount)
        assertEquals(mapOf("EUR" to 10_000L), s.otherCurrencies)
    }

    @Test fun payloadHasNoNamesAndUnknownNumbersAreCaught() {
        val s = ProofEngine.summary(listOf(doc("2026-05-04", 240_000, "Bloom Studio LLC")))!!
        val payload = ProofEngine.explainPayload(s)
        assertFalse(payload.contains("Bloom"))
        assertTrue(payload.contains("(1 month)"))
        assertEquals(emptyList<String>(), ProofEngine.unknownNumbers("About \$2,400.00 a month in 2026.", payload))
        assertEquals(listOf("3000"), ProofEngine.unknownNumbers("About \$3,000 a month.", payload))
        assertEquals(emptyList<String>(), ProofEngine.unknownNumbers(ProofEngine.codeExplanation(s), payload))
    }

    @Test fun noInvoicesNoSummary() {
        assertNull(ProofEngine.summary(listOf(doc("2026-05-04", 100, "Shop", DocumentKind.RECEIPT))))
    }
}

class RelayCryptoTest {
    // Same fixed example as shared/relay-vector.json (also checked by the web and iOS tests).
    private val link = "https://quietproof.example/capture.html#r=abcdefghijklmnopqrstuvwx&k=AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"

    @Test fun lockMatchesTheWebExample() {
        val t = RelayCrypto.parse(link)
        assertEquals("abcdefghijklmnopqrstuvwx", t.id)
        val nonce = ByteArray(12) { (0xa0 + it).toByte() }
        val sealed = RelayCrypto.lock("Quiet Proof relay test".toByteArray(), t.key, nonce)
        assertEquals("oKGio6Slpqeoqaqr", sealed.iv)
        assertEquals("t20VSDHrUs0NCuHzdR+svwmMLXXhw051D1+yY0bf1voo7WUhM7A=", sealed.data)
    }

    @Test fun badLinksAreRefused() {
        val key = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"
        for (bad in listOf("", "hello", "https://x.example/capture.html#r=short&k=x",
            "https://x.example/other.html#r=abcdefghijklmnopqrstuvwx&k=$key",
            "https://x.example/capture.html?mock=1#r=abcdefghijklmnopqrstuvwx&k=$key",
            "ftp://x.example/capture.html#r=abcdefghijklmnopqrstuvwx&k=$key")) {
            try { RelayCrypto.parse(bad); fail(bad) } catch (e: RelayLinkException) { /* expected */ }
        }
    }

    @Test fun randomIdsFitTheRules() {
        val id = RelayCrypto.randomId()
        assertEquals(24, id.length)
        assertTrue(Regex("^[A-Za-z0-9_-]{20,40}$").matches(id))
        assertNotEquals(id, RelayCrypto.randomId())
    }
}
