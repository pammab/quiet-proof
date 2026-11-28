import Foundation

/// Fictional documents (Ana Reyes, a made-up freelance designer) to try the app without a camera.
/// Same story as the web app's sample data. No real people or companies.
enum SampleDocuments {
    struct Sample: Identifiable { let id: String; let title: String; let text: String }

    static let all: [Sample] = [
        Sample(id: "INV-1050", title: "Invoice INV-1050 (fictional)", text: """
        ANA REYES DESIGN (fictional)
        INVOICE  INV-1050
        Date: 2026-05-04    Due: 2026-05-18
        Bill to: Bloom Studio LLC (fictional)
        Brand refresh, phase 1          2,400.00
        TOTAL DUE  USD 2,400.00
        """),
        Sample(id: "INV-1051", title: "Invoice INV-1051 (fictional)", text: """
        ANA REYES DESIGN (fictional)
        Invoice no. INV-1051
        Issued May 20, 2026
        Client: Juniper Lane Co. (fictional)
        Packaging illustrations     $950.00
        Total: $950.00 USD
        """),
        Sample(id: "INV-1054", title: "Invoice INV-1054 (fictional)", text: """
        ANA REYES DESIGN (fictional)
        INVOICE INV-1054
        2026-07-02
        To: Bloom Studio LLC (fictional)
        Monthly design retainer (July)   2400.00
        Amount due (USD)   2400.00
        """),
        Sample(id: "RCPT-0203", title: "Receipt (fictional shop)", text: """
        PAPER & PIXEL SUPPLY (fictional)
        Receipt #88213
        2026-02-03 14:22
        Sketchbook A4      18.50
        Marker set         46.00
        TOTAL USD          64.50
        """),
    ]
}
