import Foundation
import FirebaseAILogic

/// The ONLY file that talks to Firebase AI Logic (hybrid inference on iOS, experimental).
/// Docs: https://firebase.google.com/docs/ai-logic/hybrid/ios/get-started
///       https://firebase.google.com/docs/ai-logic/hybrid/ios/configuration-options
///
/// - Reading a document: ON-DEVICE ONLY (Apple's on-device model through the SDK). If it is unavailable the call throws;
///   document text is never sent to the cloud.
/// - Explaining the proof: HYBRID (prefer on device, cloud Gemini when the device model is unavailable), and only with a
///   payload of computed numbers that the person approved in the privacy receipt.
enum PrivateAI {
    /// Cloud model used only for approved, anonymised payloads (same as the web app).
    static let cloudModelName = "gemini-3.1-flash-lite"

    private static var ai: FirebaseAI { FirebaseAI.firebaseAI(backend: .googleAI()) }

    enum Availability: Equatable {
        case ready, deviceNotEligible, turnOnAppleIntelligence, downloading, unavailable(String)

        var message: String {
            switch self {
            case .ready: "Private AI is ready on this iPhone."
            case .deviceNotEligible: "This iPhone cannot run Apple Intelligence, so documents cannot be read automatically. You can type the details yourself."
            case .turnOnAppleIntelligence: "Turn on Apple Intelligence in Settings to read documents on this iPhone. Until then you can type the details yourself."
            case .downloading: "The private AI model is still downloading. Keep the iPhone on Wi-Fi and charging, then try again."
            case .unavailable(let why): "Private AI is not available (\(why)). You can type the details yourself."
            }
        }
    }

    static var availability: Availability {
        switch FirebaseAI.SystemLanguageModel.default.availability {
        case .available: return .ready
        case .unavailable(.deviceNotEligible): return .deviceNotEligible
        case .unavailable(.appleIntelligenceNotEnabled): return .turnOnAppleIntelligence
        case .unavailable(.modelNotReady): return .downloading
        case .unavailable(let reason): return .unavailable(String(describing: reason))
        default: return .unavailable("unknown")
        }
    }

    struct Answer {
        var text: String
        var ranOn: RanOn
        var modelVersion: String
    }

    enum AIError: LocalizedError {
        case notOnDevice
        var errorDescription: String? { "The answer did not come from this iPhone, so it was not used." }
    }

    /// Reads recognised document text with the on-device model only (no cloud model is given to this session).
    static func readOnDevice(_ prompt: String) async throws -> Answer {
        let session = ai.generativeModelSession(model: FirebaseAI.SystemLanguageModel.default)
        let response = try await session.respond(to: prompt)
        let version = "\(response.rawResponse.modelVersion ?? "")"
        // Belt and braces: a cloud model name here would mean document text left the phone; refuse to use it.
        if version.lowercased().contains("gemini") { throw AIError.notOnDevice }
        return Answer(text: response.content, ranOn: .device, modelVersion: version)
    }

    /// Hybrid: on this iPhone when Apple's model is available, otherwise the cloud model.
    /// Call only AFTER the person approved this exact prompt in the privacy receipt.
    static func explainApproved(_ prompt: String) async throws -> Answer {
        let cloud = ai.geminiModel(name: cloudModelName)
        // If your SDK version spells this `.hybridModel(primary:secondary:)`, change only this line (see BUILD-AND-RUN.pt.md).
        let hybrid = HybridModel(primary: FirebaseAI.SystemLanguageModel.default, secondary: cloud)
        do {
            let response = try await ai.generativeModelSession(model: hybrid).respond(to: prompt)
            return answer(response.content, version: "\(response.rawResponse.modelVersion ?? "")")
        } catch {
            // The SDK falls back only when the device model is unavailable; a runtime error on device is thrown.
            // The person already approved this payload for the cloud, so try the cloud model once.
            let response = try await ai.generativeModelSession(model: cloud).respond(to: prompt)
            return answer(response.content, version: "\(response.rawResponse.modelVersion ?? "")")
        }
    }

    private static func answer(_ text: String, version: String) -> Answer {
        // On device the SDK reports "apple-foundation-models-system-language-model"; in the cloud, the Gemini model name.
        let onDevice = version.lowercased().hasPrefix("apple")
        return Answer(text: text, ranOn: onDevice ? .device : .cloud, modelVersion: version)
    }
}
