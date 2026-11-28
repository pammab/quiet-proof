package com.quietproof.app.core

import java.util.UUID

enum class DocumentKind(val label: String) { INVOICE("Invoice"), RECEIPT("Receipt") }

/** Same words as the web app. The phone reaches the first two; cross-checks and client confirmations happen on the computer. */
enum class EvidenceLevel(val label: String) { SELF_REPORTED("Self-reported"), DOCUMENTED("Documented") }

enum class ReadStatus(val label: String) { GREEN("Read"), YELLOW("Check this"), RED("Could not read") }

/** Where a piece of AI work ran, as reported by the SDK (never assumed). */
enum class RanOn(val label: String) { DEVICE("On this phone"), CLOUD("Cloud (approved)"), NO_AI("No AI") }

/** One document read on this phone. Amounts are whole cents (Long): code does all the math. */
data class ReadDocument(
    val id: String = UUID.randomUUID().toString(),
    val kind: DocumentKind,
    val party: String?,
    val number: String?,
    /** "YYYY-MM-DD" */
    val date: String,
    val amountCents: Long,
    val currency: String,
    val status: ReadStatus,
    val warnings: List<String>,
    val evidence: EvidenceLevel,
    val ranOn: RanOn,
    val addedAt: Long = System.currentTimeMillis(),
    /** File name of the photo kept in the app's private storage, if any. */
    val photoFile: String? = null,
) {
    val month: String get() = date.take(7)
}
