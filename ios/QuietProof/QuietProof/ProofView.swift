import SwiftUI

struct ProofView: View {
    @Environment(DocumentStore.self) private var store
    @Environment(PrivacyLog.self) private var log
    @State private var receipt: ReceiptRequest?
    @State private var explanation: (text: String, ranOn: RanOn, note: String?)?
    @State private var busy = false
    @State private var error: String?

    struct ReceiptRequest: Identifiable { let id = UUID(); let payload: String; let prompt: String }

    var body: some View {
        Group {
            if let s = ProofEngine.summary(store.documents) {
                List {
                    Section {
                        Figure(title: "Average invoiced per month", value: Money.format(s.averageMonthlyCents, s.currency),
                               detail: "\(Money.format(s.totalCents, s.currency)) over \(s.monthsCovered) month\(s.monthsCovered == 1 ? "" : "s") (\(s.firstMonth) to \(s.lastMonth)), including months without an invoice")
                        Figure(title: "Months with an invoice", value: "\(s.monthsWithIncome) of \(s.monthsCovered)", detail: nil)
                        Figure(title: "Invoices", value: "\(s.invoiceCount)",
                               detail: "\(s.documentedCount) documented (read from the document) · \(s.selfReportedCount) self-reported (typed by you)")
                        if let p = s.largestClientPercent {
                            Figure(title: "Largest client", value: "\(p)% of the total", detail: "Client names are not shown here or shared.")
                        }
                    } footer: {
                        Text("Amounts you invoiced, computed on this iPhone by the app's code (receipts are not included). Prepared by you: not payments checked against a bank. Cross-checks with bank statements and client confirmations are on Quiet Proof for your computer.")
                    }
                    if s.toCheckCount > 0 {
                        Section {
                            Label("\(s.toCheckCount) invoice\(s.toCheckCount == 1 ? " is" : "s are") marked \u{201C}Check this\u{201D} and not counted yet. Open \(s.toCheckCount == 1 ? "it" : "them") on the Documents tab to confirm or correct.",
                                  systemImage: "exclamationmark.triangle")
                        }
                    }
                    if !s.otherCurrencies.isEmpty {
                        Section("Not included (other currencies)") {
                            ForEach(s.otherCurrencies.sorted(by: { $0.key < $1.key }), id: \.key) { c, cents in
                                Text("\(Money.format(cents, c)) in \(c), not converted")
                            }
                        }
                    }
                    Section("Explain it in plain words") {
                        Button {
                            let payload = ProofEngine.explainPayload(s)
                            receipt = ReceiptRequest(payload: payload, prompt: ProofEngine.explainPrompt(payload))
                        } label: { Label("Explain my proof…", systemImage: "text.bubble") }
                        .disabled(busy)
                        if busy { HStack { ProgressView(); Text("Writing…") } }
                        if let e = explanation {
                            Text(e.text)
                            if let note = e.note { Text(note).font(.footnote).foregroundStyle(.secondary) }
                            RanOnBadge(ranOn: e.ranOn)
                        }
                        if let error { Text(error).foregroundStyle(.red).font(.footnote) }
                    }
                }
            } else {
                ContentUnavailableView("No invoices yet", systemImage: "checkmark.seal",
                                       description: Text("Add invoices on the Documents tab. Invoices marked \u{201C}Check this\u{201D} count once you confirm them. The figures are computed here, on this iPhone."))
            }
        }
        .navigationTitle("Proof")
        .sheet(item: $receipt) { r in
            PrivacyReceiptView(payload: r.payload, prompt: r.prompt) {
                receipt = nil
                Task { await explain(r) }
            } onCancel: {
                receipt = nil
                log.add("Explanation cancelled: nothing was sent", ranOn: .noAI)
            }
        }
    }

    private func explain(_ r: ReceiptRequest) async {
        busy = true; error = nil
        defer { busy = false }
        do {
            let a = try await PrivateAI.explainApproved(r.prompt)
            log.add("Proof explained (model: \(a.modelVersion.isEmpty ? "not reported" : a.modelVersion))", ranOn: a.ranOn,
                    sent: a.ranOn == .cloud ? r.prompt : nil)
            let unknown = ProofEngine.unknownNumbers(in: a.text, payload: r.payload)
            if unknown.isEmpty {
                explanation = (a.text.trimmingCharacters(in: .whitespacesAndNewlines), a.ranOn, nil)
            } else if let s = ProofEngine.summary(store.documents) {
                // The AI wrote a number that is not in the figures: show a sentence written by code instead.
                explanation = (codeExplanation(s), a.ranOn, "The AI's wording added a number that is not in your figures, so this sentence was written by the app instead. The request itself ran as shown.")
            }
        } catch {
            log.add("Explanation failed: \(error.localizedDescription)", ranOn: .noAI, sent: "Possibly sent (the approved request): \(r.prompt)")
            self.error = "Could not write the explanation (\(error.localizedDescription)). Your figures above are unchanged."
        }
    }

    private func codeExplanation(_ s: ProofSummary) -> String {
        "From \(s.firstMonth) to \(s.lastMonth) (\(s.monthsCovered) month\(s.monthsCovered == 1 ? "" : "s")), the freelancer invoiced an average of \(Money.format(s.averageMonthlyCents, s.currency)) a month, with at least one invoice in \(s.monthsWithIncome) of those months. These figures come from \(s.invoiceCount) of their own invoices read on their phone, not from payments checked with a bank."
    }
}

private struct Figure: View {
    let title: String, value: String, detail: String?
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.subheadline).foregroundStyle(.secondary)
            Text(value).font(.title2.weight(.semibold).monospacedDigit())
            if let detail { Text(detail).font(.footnote).foregroundStyle(.secondary) }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}

/// Shows the exact text before any request that may go to the cloud. Nothing is sent until "Approve".
struct PrivacyReceiptView: View {
    let payload: String
    let prompt: String
    let onApprove: () -> Void
    let onCancel: () -> Void
    private var onDevice: Bool { PrivateAI.availability == .ready }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Label(onDevice ? "Private AI is ready, so this should run on this iPhone. If it fails there, this same text goes to the cloud AI."
                                   : "Private AI is not available on this iPhone, so this text goes to the cloud AI.",
                          systemImage: onDevice ? "lock.iphone" : "cloud")
                } header: { Text("Privacy receipt") }
                Section("Only these figures (computed by the app)") {
                    Text(payload).font(.callout.monospaced()).textSelection(.enabled)
                }
                Section("No names, no documents, no photos") {
                    Text("Client names, invoice numbers, dates of single invoices and your photos stay on this iPhone.")
                        .font(.footnote)
                }
                Section("Exact text of the request") {
                    Text(prompt).font(.caption.monospaced()).textSelection(.enabled)
                }
            }
            .navigationTitle("Before anything is sent")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: onCancel) }
                ToolbarItem(placement: .confirmationAction) { Button("Approve", action: onApprove) }
            }
        }
        .interactiveDismissDisabled()
    }
}
