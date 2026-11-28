import SwiftUI
import PhotosUI

struct DocumentsView: View {
    @Environment(DocumentStore.self) private var store
    @Environment(PrivacyLog.self) private var log
    @State private var availability = PrivateAI.availability
    @State private var pickerItem: PhotosPickerItem?
    @State private var showCamera = false
    @State private var busy: String?
    @State private var failure: String?
    @State private var manual: ReadDocument?
    @State private var confirmDeleteAll = false

    var body: some View {
        List {
            Section {
                Label {
                    Text(availability.message)
                } icon: {
                    Image(systemName: availability == .ready ? "lock.iphone" : "exclamationmark.triangle")
                }
                .font(.subheadline)
                .accessibilityElement(children: .combine)
                Text("Photos are read on this iPhone: the text is recognised here and the private AI reads it here. Documents never go to the cloud.")
                    .font(.footnote).foregroundStyle(.secondary)
            }

            Section("Add an invoice or receipt") {
                if CameraPicker.isAvailable {
                    Button { showCamera = true } label: { Label("Take a photo", systemImage: "camera") }
                }
                PhotosPicker(selection: $pickerItem, matching: .images) { Label("Choose a photo", systemImage: "photo") }
                Menu {
                    ForEach(SampleDocuments.all) { s in Button(s.title) { Task { await readSample(s) } } }
                } label: { Label("Try a sample (fictional)", systemImage: "doc.text") }
                Button { manual = blankDocument() } label: { Label("Type the details", systemImage: "keyboard") }
            }
            .disabled(busy != nil)

            if let busy {
                Section { HStack(spacing: 12) { ProgressView(); Text(busy) } }
            }

            Section(store.documents.isEmpty ? "No documents yet" : "Read on this iPhone (\(store.documents.count))") {
                ForEach(store.documents) { doc in
                    NavigationLink { DocumentDetailView(doc: doc) } label: { DocumentRow(doc: doc) }
                }
                .onDelete { idx in idx.map { store.documents[$0] }.forEach(store.remove) }
            }
        }
        .navigationTitle("Documents")
        .toolbar {
            if !store.documents.isEmpty {
                ToolbarItem(placement: .topBarLeading) {
                    Button(role: .destructive) { confirmDeleteAll = true } label: { Label("Delete all", systemImage: "trash") }
                }
            }
        }
        .confirmationDialog("Delete every document and photo from this iPhone?", isPresented: $confirmDeleteAll, titleVisibility: .visible) {
            Button("Delete all", role: .destructive) { store.removeAll(); log.add("All documents deleted from this iPhone", ranOn: .noAI) }
        }
        .alert("Could not read it", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("Type the details") { manual = blankDocument() }
            Button("OK", role: .cancel) {}
        } message: { Text(failure ?? "") }
        .sheet(item: $manual) { doc in ManualEntryView(original: doc, isNew: !store.documents.contains { $0.id == doc.id }) }
        .fullScreenCover(isPresented: $showCamera) {
            CameraPicker { image in
                showCamera = false
                if let image { Task { await readPhoto(image) } }
            }
            .ignoresSafeArea()
        }
        .onChange(of: pickerItem) { _, item in
            guard let item else { return }
            pickerItem = nil
            Task {
                guard let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) else {
                    failure = "This file could not be opened as a photo."
                    return
                }
                await readPhoto(image)
            }
        }
        .onAppear { availability = PrivateAI.availability }
    }

    private func blankDocument() -> ReadDocument {
        ReadDocument(kind: .invoice, party: nil, number: nil, date: DocumentValidator.today(), amountCents: 0, currency: "USD",
                     status: .green, warnings: [], evidence: .selfReported, ranOn: .noAI)
    }

    private func readPhoto(_ image: UIImage) async {
        busy = "Reading on this iPhone…"
        defer { busy = nil; availability = PrivateAI.availability }
        finish(await DocumentReader.read(photo: image, store: store, log: log))
    }

    private func readSample(_ s: SampleDocuments.Sample) async {
        busy = "Reading the sample on this iPhone…"
        defer { busy = nil; availability = PrivateAI.availability }
        finish(await DocumentReader.read(text: s.text, log: log))
    }

    private func finish(_ outcome: DocumentReader.Outcome) {
        if let doc = outcome.document {
            do { try store.add(doc) } catch { failure = "It was read but could not be saved on this iPhone." }
        } else {
            failure = outcome.failure ?? "It could not be read."
        }
    }
}

struct DocumentRow: View {
    let doc: ReadDocument
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(doc.party ?? doc.kind.label).font(.headline).lineLimit(1)
                Spacer()
                Text(Money.format(doc.amountCents, doc.currency)).font(.headline.monospacedDigit())
            }
            HStack(spacing: 8) {
                Text("\(doc.kind.label) · \(doc.date)").font(.subheadline).foregroundStyle(.secondary)
                Spacer()
                StatusChip(status: doc.status)
            }
            HStack(spacing: 6) { EvidenceChip(level: doc.evidence); RanOnBadge(ranOn: doc.ranOn) }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}

struct DocumentDetailView: View {
    @Environment(DocumentStore.self) private var store
    @Environment(PrivacyLog.self) private var log
    @Environment(\.dismiss) private var dismiss
    let doc: ReadDocument
    @State private var editing: ReadDocument?

    var body: some View {
        let current = store.documents.first { $0.id == doc.id } ?? doc
        List {
            if let photo = store.photo(current) {
                Section { Image(uiImage: photo).resizable().scaledToFit().frame(maxHeight: 320).accessibilityLabel("Photo of the document") }
            }
            Section("What was read") {
                LabeledContent("Kind", value: current.kind.label)
                LabeledContent(current.kind == .invoice ? "Client" : "Shop", value: current.party ?? "—")
                if current.kind == .invoice { LabeledContent("Number", value: current.number ?? "—") }
                LabeledContent("Date", value: current.date)
                LabeledContent("Total", value: Money.format(current.amountCents, current.currency))
            }
            Section("How sure") {
                StatusChip(status: current.status)
                ForEach(current.warnings, id: \.self) { Text($0).font(.subheadline) }
                HStack { EvidenceChip(level: current.evidence); RanOnBadge(ranOn: current.ranOn) }
                Text(current.evidence == .documented
                     ? "Documented: read from the document by the private AI on this iPhone and checked by code."
                     : "Self-reported: typed, corrected or confirmed by you.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            Section {
                if current.status == .yellow {
                    Button("The details are correct") {
                        var d = current
                        d.status = .green; d.warnings = []; d.evidence = .selfReported // confirmed by the person
                        try? store.update(d)
                        log.add("Details confirmed by you", ranOn: .noAI)
                    }
                }
                Button("Correct the details") { editing = current }
                Button("Delete from this iPhone", role: .destructive) { store.remove(current); dismiss() }
            } footer: {
                if current.status == .yellow { Text("Invoices marked \u{201C}Check this\u{201D} are not counted in your proof until you confirm or correct them. Confirmed or corrected details count as self-reported.") }
            }
        }
        .navigationTitle(current.kind.label)
        .sheet(item: $editing) { d in ManualEntryView(original: d, isNew: false) }
    }
}

struct ManualEntryView: View {
    @Environment(DocumentStore.self) private var store
    @Environment(PrivacyLog.self) private var log
    @Environment(\.dismiss) private var dismiss
    let original: ReadDocument
    let isNew: Bool
    @State private var kind = DocumentKind.invoice
    @State private var party = ""
    @State private var number = ""
    @State private var date = Date()
    @State private var amount = ""
    @State private var currency = "USD"
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Picker("Kind", selection: $kind) { ForEach(DocumentKind.allCases) { Text($0.label).tag($0) } }
                    .pickerStyle(.segmented)
                TextField(kind == .invoice ? "Client" : "Shop", text: $party)
                if kind == .invoice { TextField("Invoice number", text: $number) }
                DatePicker("Date", selection: $date, displayedComponents: .date)
                TextField("Total (for example 1250.00)", text: $amount).keyboardType(.decimalPad)
                TextField("Currency (3 letters)", text: $currency).textInputAutocapitalization(.characters)
                Section { Text("Typed or corrected details count as self-reported.").font(.footnote).foregroundStyle(.secondary) }
                if let error { Text(error).foregroundStyle(.red) }
            }
            .navigationTitle(isNew ? "Type the details" : "Correct the details")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save) }
            }
            .onAppear(perform: fill)
        }
    }

    private func fill() {
        kind = original.kind
        party = original.party ?? ""
        number = original.number ?? ""
        if let d = Self.dateFormatter.date(from: original.date) { date = d }
        amount = original.amountCents > 0 ? String(format: "%d.%02d", original.amountCents / 100, original.amountCents % 100) : ""
        currency = original.currency
    }

    static let dateFormatter: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    private func save() {
        guard let cents = Money.cents(fromTyped: amount) else { error = "Type the total as a number, for example 1250.00."; return }
        let cur = currency.trimmingCharacters(in: .whitespaces).uppercased()
        guard cur.range(of: #"^[A-Z]{3}$"#, options: .regularExpression) != nil else { error = "Use a 3-letter currency code like USD."; return }
        var d = original
        d.kind = kind
        d.party = party.trimmingCharacters(in: .whitespaces).nilIfEmpty
        d.number = kind == .invoice ? number.trimmingCharacters(in: .whitespaces).nilIfEmpty : nil
        d.date = Self.dateFormatter.string(from: date)
        d.amountCents = cents
        d.currency = cur
        d.status = .green
        d.warnings = []
        d.evidence = .selfReported
        d.ranOn = .noAI
        do {
            if isNew { try store.add(d) } else { try store.update(d) }
            log.add(isNew ? "Details typed by you" : "Details corrected by you", ranOn: .noAI)
            dismiss()
        } catch { self.error = "Could not save on this iPhone." }
    }
}
