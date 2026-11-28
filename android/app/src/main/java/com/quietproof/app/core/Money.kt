package com.quietproof.app.core

import java.math.BigDecimal
import java.math.RoundingMode
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.text.NumberFormat
import java.util.Currency
import java.util.Locale

object Money {
    private const val MAX = 10_000_000.0

    /** A model number (e.g. 1250.5) to whole cents without floating-point drift. */
    fun centsFrom(value: Double): Long? {
        if (!value.isFinite() || value <= 0 || value >= MAX) return null
        val cents = BigDecimal(value.toString()).setScale(2, RoundingMode.HALF_UP).movePointRight(2).toLong()
        return cents.takeIf { it > 0 }
    }

    /**
     * What a person types: "1250", "1250.5", "1,250.50" (comma = thousands, in groups of 3) or "1250,50" (comma = decimal
     * mark, as on many keyboards outside the US). Anything else (e.g. "1,25,0") is refused rather than guessed.
     */
    fun centsFromTyped(text: String): Long? {
        val t = text.trim()
        val normalized = when {
            Regex("""^\d{1,7}(\.\d{1,2})?$""").matches(t) -> t
            Regex("""^\d{1,3}(,\d{3}){1,2}(\.\d{1,2})?$""").matches(t) -> t.replace(",", "")
            Regex("""^\d{1,7},\d{1,2}$""").matches(t) -> t.replace(",", ".")
            else -> return null
        }
        return BigDecimal(normalized).movePointRight(2).toLong().takeIf { it > 0 }
    }

    fun format(cents: Long, currency: String): String = try {
        val f = NumberFormat.getCurrencyInstance(Locale.US)
        f.currency = Currency.getInstance(currency)
        f.format(BigDecimal.valueOf(cents, 2))
    } catch (e: IllegalArgumentException) {
        "$currency ${BigDecimal.valueOf(cents, 2).toPlainString()}"
    }

    /** Ways the amount could be printed ("1,250.00", "1250.00", "1.250,00", "1 250,00", and "1250" for whole amounts). */
    fun printedForms(cents: Long): Set<String> {
        val whole = cents / 100
        val frac = "%02d".format(cents % 100)
        val grouped = DecimalFormat("#,##0", DecimalFormatSymbols(Locale.US)).format(whole)
        val plain = whole.toString()
        val forms = mutableSetOf(
            "$grouped.$frac", "$plain.$frac",
            "${grouped.replace(",", ".")},$frac", "$plain,$frac",
            "${grouped.replace(",", " ")},$frac",
        )
        if (cents % 100 == 0L) forms += setOf(grouped, plain)
        return forms
    }

    /**
     * True when a printed form of [cents] stands alone in [text]: not part of a longer number, a code ("INV-1050",
     * "#1050"), a date ("05/2026") or a word.
     */
    fun appears(cents: Long, text: String): Boolean = printedForms(cents).any { form ->
        Regex("""(?<![\d.,/\-A-Za-z#])""" + Regex.escape(form) + """(?![\d/\-]|[.,]\d)""").containsMatchIn(text)
    }
}
