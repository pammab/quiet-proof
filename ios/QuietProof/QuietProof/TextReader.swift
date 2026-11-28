import Vision
import UIKit

/// Recognises the printed text of a photo ON THIS PHONE (Apple Vision, no AI model, no network).
/// The on-device language model cannot take images, so it reads this text instead.
enum TextReader {
    static func text(in image: UIImage) async throws -> String {
        guard let cg = image.cgImage else { throw ReaderError.noImage }
        let orientation = CGImagePropertyOrientation(image.imageOrientation)
        return try await withCheckedThrowingContinuation { cont in
            let once = ResumeOnce()
            let request = VNRecognizeTextRequest { req, err in
                guard once.claim() else { return }
                if let err { cont.resume(throwing: err); return }
                let lines = (req.results as? [VNRecognizedTextObservation] ?? [])
                    .sorted { a, b in
                        // top to bottom, then left to right (Vision's origin is bottom-left)
                        abs(a.boundingBox.midY - b.boundingBox.midY) > 0.01 ? a.boundingBox.midY > b.boundingBox.midY : a.boundingBox.minX < b.boundingBox.minX
                    }
                    .compactMap { $0.topCandidates(1).first?.string }
                cont.resume(returning: lines.joined(separator: "\n"))
            }
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = false // keep numbers and codes exactly as printed
            request.automaticallyDetectsLanguage = true
            let handler = VNImageRequestHandler(cgImage: cg, orientation: orientation)
            DispatchQueue.global(qos: .userInitiated).async {
                do { try handler.perform([request]) } catch { if once.claim() { cont.resume(throwing: error) } }
            }
        }
    }

    enum ReaderError: LocalizedError {
        case noImage
        var errorDescription: String? { "This photo could not be opened." }
    }
}

/// A continuation must be resumed exactly once; Vision may report an error both ways.
final class ResumeOnce: @unchecked Sendable {
    private let lock = NSLock()
    private var done = false
    func claim() -> Bool { lock.lock(); defer { lock.unlock() }; if done { return false }; done = true; return true }
}

extension CGImagePropertyOrientation {
    init(_ o: UIImage.Orientation) {
        switch o {
        case .up: self = .up
        case .down: self = .down
        case .left: self = .left
        case .right: self = .right
        case .upMirrored: self = .upMirrored
        case .downMirrored: self = .downMirrored
        case .leftMirrored: self = .leftMirrored
        case .rightMirrored: self = .rightMirrored
        @unknown default: self = .up
        }
    }
}
