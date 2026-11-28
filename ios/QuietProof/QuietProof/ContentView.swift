import SwiftUI

struct ContentView: View {
    @State private var showLog = false

    var body: some View {
        TabView {
            Tab("Documents", systemImage: "doc.text.viewfinder") {
                NavigationStack { DocumentsView().toolbar { logButton } }
            }
            Tab("Proof", systemImage: "checkmark.seal") {
                NavigationStack { ProofView().toolbar { logButton } }
            }
            Tab("Send", systemImage: "laptopcomputer") {
                NavigationStack { SendView().toolbar { logButton } }
            }
        }
        .sheet(isPresented: $showLog) { PrivacyLogView() }
    }

    private var logButton: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            Button { showLog = true } label: { Label("Privacy log", systemImage: "hand.raised") }
        }
    }
}

struct PrivacyLogView: View {
    @Environment(PrivacyLog.self) private var log
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text("What ran where while the app was open, and exactly what left this iPhone. Documents are read on this iPhone only.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                if log.entries.isEmpty {
                    Text("Nothing yet.").foregroundStyle(.secondary)
                }
                ForEach(log.entries) { e in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack { RanOnBadge(ranOn: e.ranOn); Spacer(); Text(e.time, style: .time).font(.caption).foregroundStyle(.secondary) }
                        Text(e.text)
                        Text(e.sent.map { "Left this iPhone: \($0)" } ?? "Nothing left this iPhone.")
                            .font(.caption.monospaced()).foregroundStyle(.secondary)
                    }
                    .padding(.vertical, 2)
                }
            }
            .navigationTitle("Privacy log")
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }
}
