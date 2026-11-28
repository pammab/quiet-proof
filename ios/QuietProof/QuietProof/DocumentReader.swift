import Foundation
import UIKit

/// Photo → text recognised on this iPhone → on-device model → checked by code. Never uses the cloud.
@MainActor
enum DocumentReader {
    struct Outcome {
        var document: ReadDocument?
        /// Why it could not be read (shown to the person, who can then type the details).
        var failure: String?
    }

    static func read(photo: UIImage, store: DocumentStore, log: PrivacyLog) async -> Outcome {
        let text: String
        do { text = try await TextReader.text(in: photo) } catch {
            return Outcome(failure: "The text of this photo could not be recognised. Try again in better light, or type the details.")
        }
        guard text.count >= 20 else {
            return Outcome(failure: "Almost no text was found in this photo. Lay the page flat in good light, or type the details.")
        }
        log.add("Text recognised in a photo (\(text.count) characters)", ranOn: .device)
        var outcome = await read(text: text, log: log)
        if var doc = outcome.document {
            doc.photoFile = store.savePhoto(photo)
            outcome.document = doc
        }
        return outcome
    }

    /// Reads already-recognised text (also used for the fictional samples). One retry with the problems found.
    static func read(text: String, log: PrivacyLog) async -> Outcome {
        guard PrivateAI.availability == .ready else { return Outcome(failure: PrivateAI.availability.message) }
        var prompt = DocumentValidator.prompt(for: text)
        var last: ValidationResult?
        for attempt in 1...2 {
            do {
                let answer = try await PrivateAI.readOnDevice(prompt)
                log.add("Document read by the private AI (attempt \(attempt))", ranOn: .device)
                let result = DocumentValidator.check(answer.text, sourceText: text)
                if let r = result.reading {
                    let doc = ReadDocument(
                        kind: r.kind, party: r.party, number: r.number, date: r.date, amountCents: r.amountCents,
                        currency: r.currency, status: result.warnings.isEmpty ? .green : .yellow, warnings: result.warnings,
                        evidence: .documented, ranOn: .device)
                    return Outcome(document: doc)
                }
                last = result
                prompt = DocumentValidator.prompt(for: text)
                    + "\nYour previous answer had these problems: \(result.problems.joined(separator: " ")) Answer again with only the JSON object."
            } catch {
                log.add("Private AI could not read a document: \(error.localizedDescription)", ranOn: .device)
                return Outcome(failure: "The private AI on this iPhone could not read it (\(error.localizedDescription)). You can type the details.")
            }
        }
        let why = last?.problems.joined(separator: " ") ?? ""
        return Outcome(failure: "This could not be read reliably. \(why) You can type the details.")
    }
}
