import Foundation
import CryptoKit
import Security
import FirebaseFirestore

/// "Send to my computer": the same encrypted relay as the web phone page (web/capture/relay.js, firestore.rules).
/// The computer shows a QR code with a link "…/capture.html#r=<relay id>&k=<key>". The key never goes to a server:
/// this phone locks the photo with it (AES-GCM) and leaves only scrambled bytes at relays/{id}/items/{random id}.
/// The computer unlocks the photo, deletes it from the relay and reads it there, on device.
struct RelayTarget: Equatable {
    let id: String
    let key: SymmetricKey
    static func == (a: RelayTarget, b: RelayTarget) -> Bool { a.id == b.id }
}

enum Relay {
    static let maxPhotoBytes = 700_000 // a Firestore document holds at most 1 MiB; base64 adds a third
    static let timeoutSeconds = 15

    enum RelayError: LocalizedError {
        case notACode, sampleCode, noAnswer, refused
        var errorDescription: String? {
            switch self {
            case .notACode: "This is not a Quiet Proof code. On your computer choose \u{201C}Take a photo with your phone\u{2026}\u{201D} and scan the code it shows."
            case .sampleCode: "This code comes from the sample page, so nothing would reach a real computer. Open Quiet Proof without the sample and scan again."
            case .noAnswer: "No answer from the server yet. The photo may still arrive on your computer in a moment; if it does not, check the connection and send it again."
            case .refused: "The server refused the photo. Usually the code has expired (15 minutes) or was closed on your computer: open a new one there and scan it again. If this happens with a fresh code, this app is not yet allowed by the project's App Check (debug token not registered)."
            }
        }
    }

    /// Reads the link inside the QR code. Same checks as `relayFromHash` on the web.
    static func parse(_ link: String) throws -> RelayTarget {
        guard let url = URL(string: link.trimmingCharacters(in: .whitespacesAndNewlines)),
              url.scheme == "https" || url.scheme == "http",
              url.path.hasSuffix("capture.html"),
              let fragment = url.fragment else { throw RelayError.notACode }
        if URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.contains(where: { $0.name == "mock" && $0.value == "1" }) == true {
            throw RelayError.sampleCode
        }
        var parts: [String: String] = [:]
        for pair in fragment.split(separator: "&") {
            let kv = pair.split(separator: "=", maxSplits: 1)
            if kv.count == 2 { parts[String(kv[0])] = String(kv[1]) }
        }
        guard let id = parts["r"], id.range(of: #"^[A-Za-z0-9_-]{20,40}$"#, options: .regularExpression) != nil,
              let k = parts["k"], k.range(of: #"^[A-Za-z0-9_-]{43}$"#, options: .regularExpression) != nil,
              let keyBytes = Data(base64URL: k), keyBytes.count == 32 else { throw RelayError.notACode }
        return RelayTarget(id: id, key: SymmetricKey(data: keyBytes))
    }

    /// AES-GCM, 12-byte nonce. Output matches WebCrypto: `iv` = base64(nonce), `data` = base64(ciphertext + 16-byte tag).
    static func lock(_ bytes: Data, key: SymmetricKey, nonce: AES.GCM.Nonce = AES.GCM.Nonce()) throws -> (iv: String, data: String) {
        let box = try AES.GCM.seal(bytes, using: key, nonce: nonce)
        return (Data(box.nonce).base64EncodedString(), (box.ciphertext + box.tag).base64EncodedString())
    }

    static func randomId() -> String {
        var bytes = [UInt8](repeating: 0, count: 18)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return Data(bytes).base64URLEncodedString() // 24 characters
    }

    private static let db: Firestore = {
        let db = Firestore.firestore()
        let settings = db.settings
        // Memory cache only: nothing about the relay is kept on disk after the app closes.
        settings.cacheSettings = MemoryCacheSettings()
        db.settings = settings
        return db
    }()

    /// Exactly what is written (for the screen and the privacy log): sizes only, never content.
    struct Sent { let path: String; let bytes: Int }

    /// Sends one JPEG (already made smaller and stripped of hidden details by `PhotoShrinker`).
    static func send(jpeg: Data, to target: RelayTarget) async throws -> Sent {
        let sealed = try lock(jpeg, key: target.key)
        let itemId = randomId()
        let ref = db.collection("relays").document(target.id).collection("items").document(itemId)
        let fields: [String: Any] = [
            "iv": sealed.iv,
            "data": sealed.data,
            "type": "image/jpeg",
            "createdAt": FieldValue.serverTimestamp(),
            "expireAt": Timestamp(date: Date().addingTimeInterval(24 * 3600)),
        ]
        // Firestore keeps retrying a write while offline and cannot cancel it: after a while, say there is no answer yet
        // (the photo may still arrive; it is scrambled, and the rules refuse it once the code is 15 minutes old).
        try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
            let once = ResumeOnce()
            ref.setData(fields) { error in
                guard once.claim() else { return }
                if let error {
                    // Firestore PERMISSION_DENIED (7): the rules refused it (code expired or closed).
                    let ns = error as NSError
                    cont.resume(throwing: ns.domain == "FIRFirestoreErrorDomain" && ns.code == 7 ? RelayError.refused : error)
                } else { cont.resume() }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(timeoutSeconds)) {
                if once.claim() { cont.resume(throwing: RelayError.noAnswer) }
            }
        }
        return Sent(path: "relays/\(target.id)/items/\(itemId)", bytes: sealed.data.count)
    }
}

extension Data {
    init?(base64URL s: String) {
        var b = s.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while b.count % 4 != 0 { b += "=" }
        self.init(base64Encoded: b)
    }
    func base64URLEncodedString() -> String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}
