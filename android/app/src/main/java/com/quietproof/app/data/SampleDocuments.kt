package com.quietproof.app.data

/** Fictional documents (Ana Reyes, a made-up freelance designer) to try the app without a camera. No real people or companies. */
object SampleDocuments {
    data class Sample(val id: String, val title: String, val text: String)

    val all = listOf(
        Sample("INV-1050", "Invoice INV-1050 (fictional)", """
            ANA REYES DESIGN (fictional)
            INVOICE  INV-1050
            Date: 2026-05-04    Due: 2026-05-18
            Bill to: Bloom Studio LLC (fictional)
            Brand refresh, phase 1          2,400.00
            TOTAL DUE  USD 2,400.00
        """.trimIndent()),
        Sample("INV-1051", "Invoice INV-1051 (fictional)", """
            ANA REYES DESIGN (fictional)
            Invoice no. INV-1051
            Issued May 20, 2026
            Client: Juniper Lane Co. (fictional)
            Packaging illustrations     ${'$'}950.00
            Total: ${'$'}950.00 USD
        """.trimIndent()),
        Sample("INV-1054", "Invoice INV-1054 (fictional)", """
            ANA REYES DESIGN (fictional)
            INVOICE INV-1054
            2026-07-02
            To: Bloom Studio LLC (fictional)
            Monthly design retainer (July)   2400.00
            Amount due (USD)   2400.00
        """.trimIndent()),
        Sample("RCPT-0203", "Receipt (fictional shop)", """
            PAPER & PIXEL SUPPLY (fictional)
            Receipt #88213
            2026-02-03 14:22
            Sketchbook A4      18.50
            Marker set         46.00
            TOTAL USD          64.50
        """.trimIndent()),
    )
}
