package com.quietproof.app.core

import kotlin.math.roundToInt

/**
 * Invoiced amounts computed by code from invoices read on this phone. The AI never computes any of these.
 * They are amounts the person billed, not payments seen in a bank account (that cross-check happens on the computer).
 */
data class ProofSummary(
    val currency: String,
    val invoiceCount: Int,
    val firstMonth: String,
    val lastMonth: String,
    /** Every calendar month from the first to the last invoice, including months without one. */
    val monthsCovered: Int,
    val monthsWithInvoice: Int,
    val totalCents: Long,
    /** total / monthsCovered, rounded half up to a cent. */
    val averageMonthlyCents: Long,
    val largestClientPercent: Int?,
    val documentedCount: Int,
    val selfReportedCount: Int,
    /** "Check this" (yellow) invoices: left out until the person confirms or corrects them. */
    val toCheckCount: Int,
    /** Invoices in other currencies, listed but not converted. */
    val otherCurrencies: Map<String, Long>,
)

object ProofEngine {
    fun monthIndex(month: String): Int? {
        val p = month.split("-")
        val y = p.getOrNull(0)?.toIntOrNull() ?: return null
        val m = p.getOrNull(1)?.toIntOrNull() ?: return null
        return if (p.size == 2 && m in 1..12) y * 12 + (m - 1) else null
    }

    /** Green invoices only. Picks the currency with the most invoices; others are listed, not converted. */
    fun summary(docs: List<ReadDocument>): ProofSummary? {
        val toCheck = docs.count { it.kind == DocumentKind.INVOICE && it.status == ReadStatus.YELLOW }
        val invoices = docs.filter { it.kind == DocumentKind.INVOICE && it.status == ReadStatus.GREEN }
        if (invoices.isEmpty()) return null
        val byCurrency = invoices.groupBy { it.currency }
        val (currency, main) = byCurrency.entries.sortedWith(compareByDescending<Map.Entry<String, List<ReadDocument>>> { it.value.size }.thenBy { it.key }).first()
        val months = main.mapNotNull { monthIndex(it.month) }
        val lo = months.minOrNull() ?: return null
        val hi = months.maxOrNull() ?: return null
        val covered = hi - lo + 1
        val total = main.sumOf { it.amountCents }
        val average = (total * 2 + covered) / (covered * 2) // half up, integers only
        val byClient = main.mapNotNull { d -> d.party?.trim()?.lowercase()?.takeIf { it.isNotEmpty() }?.let { it to d.amountCents } }
            .groupBy({ it.first }, { it.second }).mapValues { (_, v) -> v.sum() }
        val largest = byClient.values.maxOrNull()?.let { (it * 100.0 / total).roundToInt() }
        val others = byCurrency.filterKeys { it != currency }.mapValues { (_, v) -> v.sumOf { it.amountCents } }
        fun label(i: Int) = "%04d-%02d".format(i / 12, i % 12 + 1)
        return ProofSummary(
            currency = currency, invoiceCount = main.size, firstMonth = label(lo), lastMonth = label(hi), monthsCovered = covered,
            monthsWithInvoice = months.toSet().size, totalCents = total, averageMonthlyCents = average, largestClientPercent = largest,
            documentedCount = main.count { it.evidence == EvidenceLevel.DOCUMENTED },
            selfReportedCount = main.count { it.evidence == EvidenceLevel.SELF_REPORTED },
            toCheckCount = toCheck, otherCurrencies = others,
        )
    }

    private fun plural(n: Int, word: String) = "$n $word${if (n == 1) "" else "s"}"

    /** The only data the "Explain my proof" request may contain: computed figures, no names, no documents. */
    fun explainPayload(s: ProofSummary): String = buildList {
        add("Currency: ${s.currency}")
        add("Period: ${s.firstMonth} to ${s.lastMonth} (${plural(s.monthsCovered, "month")})")
        add("Months with at least one invoice: ${s.monthsWithInvoice}")
        add("Invoices: ${s.invoiceCount} (documented: ${s.documentedCount}, self-reported: ${s.selfReportedCount})")
        add("Average invoiced per month: ${Money.format(s.averageMonthlyCents, s.currency)}")
        s.largestClientPercent?.let { add("Largest client share of the invoiced total: $it%") }
    }.joinToString("\n")

    fun explainPrompt(payload: String): String =
        "Write 2 or 3 short, plain English sentences for a landlord explaining what these figures show about a freelancer's work. " +
            "Use only the figures below; do not add, change or calculate any number. Say these are amounts the freelancer invoiced, " +
            "from their own invoices read on their phone, not payments checked with a bank. No advice.\nFIGURES:\n$payload"

    /** Sentence written by code, used when the AI's wording adds a number that is not in the figures. */
    fun codeExplanation(s: ProofSummary): String =
        "From ${s.firstMonth} to ${s.lastMonth} (${plural(s.monthsCovered, "month")}), the freelancer invoiced an average of " +
            "${Money.format(s.averageMonthlyCents, s.currency)} a month, with at least one invoice in ${s.monthsWithInvoice} of those months. " +
            "These figures come from ${s.invoiceCount} of their own invoices read on their phone, not from payments checked with a bank."

    /** Numbers in the AI's text that are not in the payload. */
    fun unknownNumbers(text: String, payload: String): List<String> {
        val re = Regex("""\d[\d,]*(\.\d+)?""")
        fun numbers(s: String) = re.findAll(s).map { it.value.replace(",", "") }.toSet()
        return (numbers(text) - numbers(payload)).sorted()
    }
}
