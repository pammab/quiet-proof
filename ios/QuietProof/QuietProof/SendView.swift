import SwiftUI
import PhotosUI
import VisionKit
import AVFoundation

/// Send a locked photo to Quiet Proof on the computer (same relay as the web phone page).
struct SendView: View {
    @Environment(PrivacyLog.self) private var log
    @State private var target: RelayTarget?
    @State private var connectedAt: Date?
    @State private var showScanner = false
    @State private var pasted = ""
    @State private var showCamera = false
    @State private var pickerItem: PhotosPickerItem?
    @State private var jpeg: Data?
    @State private var sending = false
    @State private var message: (ok: Bool, text: String)?
    @State private var sentCount = 0

    private var scannerSupported: Bool { DataScannerViewController.isSupported }

    /// The scanner is "available" only after camera access is granted, so ask first.
    private func openScanner() async {
        if AVCaptureDevice.authorizationStatus(for: .video) == .notDetermined {
            _ = await AVCaptureDevice.requestAccess(for: .video)
        }
        if DataScannerViewController.isAvailable { showScanner = true }
        else { message = (false, "The camera is not available to Quiet Proof. Allow it in Settings → Quiet Proof → Camera, or paste the link instead.") }
    }

    var body: some View {
        List {
            Section {
                Text("On your computer, open Quiet Proof and choose \u{201C}Take a photo with your phone\u{2026}\u{201D}. Scan the code it shows here. The photo is made smaller, its hidden details (such as location) are removed, and it is locked with the key from the code. The server only passes on scrambled data; your computer unlocks it, deletes it from the server and reads it there.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            if target == nil {
                Section("1. Connect to your computer") {
                    if scannerSupported {
                        Button { Task { await openScanner() } } label: { Label("Scan the code", systemImage: "qrcode.viewfinder") }
                    }
                    TextField("Or paste the link from the code", text: $pasted, axis: .vertical)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Connect") { connect(pasted) }.disabled(pasted.isEmpty)
                }
            } else {
                Section("1. Connected") {
                    Label("Connected to your computer. The code works for about 15 minutes from when your computer showed it.", systemImage: "checkmark.circle")
                    if let connectedAt { Text("Since \(connectedAt.formatted(date: .omitted, time: .shortened))").font(.footnote).foregroundStyle(.secondary) }
                    Button("Disconnect", role: .destructive) { target = nil; jpeg = nil; message = nil }
                }
                Section("2. Photo of an invoice, receipt or statement page") {
                    if let jpeg, let image = UIImage(data: jpeg) {
                        Image(uiImage: image).resizable().scaledToFit().frame(maxHeight: 280)
                            .accessibilityLabel("The photo you chose")
                        Text("\(jpeg.count / 1024) KB after making it smaller").font(.footnote).foregroundStyle(.secondary)
                        Button { Task { await send() } } label: { Label(sending ? "Sending…" : "Send to my computer", systemImage: "lock") }
                            .disabled(sending)
                        Button("Choose another") { self.jpeg = nil }.disabled(sending)
                    } else {
                        if CameraPicker.isAvailable { Button { showCamera = true } label: { Label("Take a photo", systemImage: "camera") } }
                        PhotosPicker(selection: $pickerItem, matching: .images) { Label("Choose from my photos", systemImage: "photo") }
                    }
                }
            }
            if let message {
                Section {
                    Label(message.text, systemImage: message.ok ? "checkmark.circle" : "exclamationmark.triangle")
                        .foregroundStyle(message.ok ? Color.primary : Color.orange)
                }
            }
        }
        .navigationTitle("Send to my computer")
        .sheet(isPresented: $showScanner) {
            QRScannerView { code in showScanner = false; connect(code) }
                .ignoresSafeArea()
                .overlay(alignment: .topTrailing) { Button("Cancel") { showScanner = false }.padding().buttonStyle(.borderedProminent) }
        }
        .fullScreenCover(isPresented: $showCamera) {
            CameraPicker { image in showCamera = false; if let image { prepare(image) } }.ignoresSafeArea()
        }
        .onChange(of: pickerItem) { _, item in
            guard let item else { return }
            pickerItem = nil
            Task {
                if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) { prepare(image) }
                else { message = (false, "This file could not be opened as a photo. Try another one.") }
            }
        }
    }

    private func connect(_ link: String) {
        do {
            target = try Relay.parse(link)
            connectedAt = Date(); pasted = ""; message = nil; sentCount = 0
        } catch { message = (false, error.localizedDescription) }
    }

    private func prepare(_ image: UIImage) {
        if let data = PhotoShrinker.jpeg(image, maxBytes: Relay.maxPhotoBytes) { jpeg = data; message = nil }
        else { message = (false, "This photo is too large to send. Try again from a little further away.") }
    }

    private func send() async {
        guard let target, let jpeg else { return }
        if let connectedAt, Date().timeIntervalSince(connectedAt) > 15 * 60 {
            message = (false, "The code has expired (15 minutes). Open a new one on your computer and scan it again.")
            self.target = nil
            return
        }
        sending = true
        defer { sending = false }
        do {
            let sent = try await Relay.send(jpeg: jpeg, to: target)
            sentCount += 1
            self.jpeg = nil
            message = (true, "Sent, locked. Only your computer can open it." + (sentCount > 1 ? " \(sentCount) photos sent so far." : ""))
            log.add("Locked photo sent to your computer", ranOn: .noAI,
                    sent: "\(sent.path): {iv, data: \(sent.bytes) characters of scrambled data, type: image/jpeg, createdAt, expireAt}")
        } catch {
            let relayError = error as? Relay.RelayError
            message = (false, relayError?.errorDescription ?? "Could not send (\(error.localizedDescription)). Check the connection and try again.")
            if relayError == .noAnswer {
                log.add("A locked photo may still reach your computer (no answer from the server yet)", ranOn: .noAI,
                        sent: "relays/\(target.id)/items/…: scrambled data only")
            } else {
                log.add("A locked photo was not accepted by the server", ranOn: .noAI)
            }
        }
    }
}

/// Live QR scanner (VisionKit, on device).
struct QRScannerView: UIViewControllerRepresentable {
    let onCode: (String) -> Void

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let vc = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], qualityLevel: .balanced,
                                           isHighlightingEnabled: true)
        vc.delegate = context.coordinator
        DispatchQueue.main.async { try? vc.startScanning() } // start once the view is on screen
        return vc
    }
    func updateUIViewController(_ vc: DataScannerViewController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(onCode: onCode) }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let onCode: (String) -> Void
        private var done = false
        init(onCode: @escaping (String) -> Void) { self.onCode = onCode }
        func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            guard !done else { return }
            for case let .barcode(code) in items {
                if let text = code.payloadStringValue { done = true; scanner.stopScanning(); onCode(text); return }
            }
        }
    }
}
