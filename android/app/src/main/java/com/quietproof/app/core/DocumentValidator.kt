package com.quietproof.app.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.format.ResolverStyle
import java.util.Locale

/** What the model read, after code checks. */
data class Reading(
    val kind: DocumentKind, val party: String?, val number: String?, val date: String, val amountCents: Long, val currency: String,
)

/** problems = unusable (ask once more, then give up); warnings = usable but "Check this" (yellow). */
data class ValidationResult(val reading: Reading?, val problems: List<String>, val warnings: List<String>)

/** Checks every answer of the on-device model. The model only reads; this code decides what is accepted. */
object DocumentValidator {
    const val MAX_TEXT_CHARACTERS = 6_000

    /** Prompt for the on-device model: text recognised on this phone, never the photo itself. */
    fun prompt(text: String): String = """
        You read the text of ONE financial document, recognised from a photo. Decide if it is an invoice (a bill the freelancer sent to a client) or a receipt (proof of a purchase). Return ONLY one JSON object, no text around it. Dates as YYYY-MM-DD. The total as a plain number (no currency sign, no thousands separators). Currency as a 3-letter ISO code. If a field is not in the text, use null. Never guess or calculate numbers.
        JSON: {"kind":"invoice"|"receipt"|"other","party":string|null,"number":string|null,"date":"YYYY-MM-DD","total":number,"currency":"3-letter code"}
        "party" is the client for an invoice, the shop for a receipt.
        DOCUMENT TEXT:
    """.trimIndent() + "\n" + text.take(MAX_TEXT_CHARACTERS)

    private val json = Json { isLenient = false }

    /** The first {...} object in the model's text (it sometimes adds code fences). */
    fun decode(answer: String): JsonObject? {
        val start = answer.indexOf('{')
        val end = answer.lastIndexOf('}')
        if (start < 0 || end <= start) return null
        return try { json.parseToJsonElement(answer.substring(start, end + 1)).jsonObject } catch (e: Exception) { null }
    }

    private fun JsonObject.str(key: String): String? =
        (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content?.trim()?.ifEmpty { null }

    /** A JSON number, or a plain number written as text ("1250.50"). */
    private fun JsonObject.total(): Double? {
        val p = this["total"] as? JsonPrimitive ?: return null
        if (p is JsonNull) return null
        return if (p.isString) p.content.takeIf { Regex("""^\d+(\.\d+)?$""").matches(it) }?.toDouble() else p.content.toDoubleOrNull()
    }

    private val iso: DateTimeFormatter = DateTimeFormatter.ofPattern("uuuu-MM-dd").withResolverStyle(ResolverStyle.STRICT)

    fun isISODate(s: String?): Boolean =
        s != null && Regex("""^\d{4}-\d{2}-\d{2}$""").matches(s) && try { LocalDate.parse(s, iso); true } catch (e: DateTimeParseException) { false }

    fun today(): String = LocalDate.now().toString()

    fun check(answer: String, sourceText: String, today: String = today()): ValidationResult {
        val r = decode(answer) ?: return ValidationResult(null, listOf("The answer was not a JSON object."), emptyList())
        val problems = mutableListOf<String>()
        val warnings = mutableListOf<String>()
        val kind = when (r.str("kind")?.lowercase()) { "invoice" -> DocumentKind.INVOICE; "receipt" -> DocumentKind.RECEIPT; else -> null }
        if (kind == null) problems += "This does not look like an invoice or a receipt."
        val date = r.str("date")
        if (!isISODate(date)) problems += "The date must be a real date as YYYY-MM-DD."
        val cents = r.total()?.let(Money::centsFrom)
        if (cents == null) problems += "The total must be a number greater than 0."
        val currency = r.str("currency")?.uppercase() ?: ""
        if (!Regex("^[A-Z]{3}$").matches(currency)) problems += "The currency must be a 3-letter code like USD or EUR."
        if (problems.isNotEmpty() || kind == null || date == null || cents == null) return ValidationResult(null, problems, warnings)

        // Grounding: what the model says must be printed in the text this phone recognised.
        if (!Money.appears(cents, sourceText)) warnings += "The total was not found in the text of the photo."
        if (!dateAppears(date, sourceText)) warnings += "The date was not found in the text of the photo."
        else if (dateOrderIsAmbiguous(date, sourceText)) warnings += "The date is printed with numbers only, so day and month could be swapped: check it."
        if (!currencyAppears(currency, sourceText)) warnings += "The currency was not found in the text of the photo."
        if (date > today) warnings += "The date is in the future."
        val party = r.str("party")?.take(80)
        if (party == null) warnings += if (kind == DocumentKind.INVOICE) "No client name found." else "No shop name found."
        val number = r.str("number")?.take(40)
        if (kind == DocumentKind.INVOICE && number == null) warnings += "No invoice number found."
        return ValidationResult(Reading(kind, party, number, date, cents, currency), emptyList(), warnings)
    }

    private val numericPatterns = listOf("MM/dd/uuuu", "M/d/uuuu", "dd/MM/uuuu", "d/M/uuuu", "dd.MM.uuuu", "d.M.uuuu",
        "dd-MM-uuuu", "MM-dd-uuuu", "MM/dd/uu", "dd/MM/uu", "M/d/uu")
    private val clearPatterns = listOf("uuuu-MM-dd", "uuuu/MM/dd", "MMMM d, uuuu", "MMM d, uuuu", "MMM. d, uuuu", "MMMM d uuuu",
        "MMM d uuuu", "d MMMM uuuu", "d MMM uuuu", "dd MMM uuuu")

    private fun forms(isoDate: String, patterns: List<String>): Set<String> {
        val d = LocalDate.parse(isoDate, iso)
        return patterns.map { DateTimeFormatter.ofPattern(it, Locale.US).format(d) }.toSet()
    }

    private fun found(forms: Set<String>, text: String): Boolean {
        val flat = text.replace(Regex("""\s+"""), " ")
        return forms.any { Regex("""(?<!\d)""" + Regex.escape(it) + """(?!\d)""", RegexOption.IGNORE_CASE).containsMatchIn(flat) }
    }

    fun dateAppears(isoDate: String, text: String): Boolean =
        isISODate(isoDate) && found(forms(isoDate, clearPatterns + numericPatterns), text)

    /** True when the date is found only as numbers like 05/04/2026, where day and month could be either way round. */
    fun dateOrderIsAmbiguous(isoDate: String, text: String): Boolean {
        if (!isISODate(isoDate)) return false
        val d = LocalDate.parse(isoDate, iso)
        if (d.dayOfMonth > 12 || d.dayOfMonth == d.monthValue) return false
        return !found(forms(isoDate, clearPatterns), text)
    }

    /** The code, or its usual symbol, is printed in the text. */
    fun currencyAppears(code: String, text: String): Boolean {
        if (Regex("""(?<![A-Za-z])$code(?![A-Za-z])""", RegexOption.IGNORE_CASE).containsMatchIn(text)) return true
        val symbols = mapOf("USD" to "$", "CAD" to "$", "AUD" to "$", "NZD" to "$", "MXN" to "$", "EUR" to "€", "GBP" to "£",
            "JPY" to "¥", "CNY" to "¥", "INR" to "₹", "BRL" to "R$")
        return symbols[code]?.let { text.contains(it) } ?: false
    }
}
