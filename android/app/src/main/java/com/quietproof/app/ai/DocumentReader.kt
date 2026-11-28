package com.quietproof.app.ai

import android.content.Context
import android.net.Uri
import com.quietproof.app.core.DocumentValidator
import com.quietproof.app.core.EvidenceLevel
import com.quietproof.app.core.RanOn
import com.quietproof.app.core.ReadDocument
import com.quietproof.app.core.ReadStatus
import com.quietproof.app.core.ValidationResult
import com.quietproof.app.data.DocumentStore
import com.quietproof.app.data.PhotoShrinker
import com.quietproof.app.data.PrivacyLog
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Photo → text recognised on this phone → Gemini Nano on this phone → checked by code. Never uses the cloud. */
object DocumentReader {
    data class Outcome(val document: ReadDocument? = null, val failure: String? = null)

    suspend fun read(context: Context, photo: Uri, store: DocumentStore, log: PrivacyLog): Outcome {
        val text = try { TextReader.text(context, photo) } catch (e: CancellationException) { throw e } catch (e: Exception) {
            return Outcome(failure = "The text of this photo could not be recognised. Try again in better light, or type the details.")
        }
        if (text.length < 20) return Outcome(failure = "Almost no text was found in this photo. Lay the page flat in good light, or type the details.")
        log.add("Text recognised in a photo (${text.length} characters)", RanOn.DEVICE)
        val outcome = read(text, log)
        val doc = outcome.document ?: return outcome
        val saved = withContext(Dispatchers.Default) { PhotoShrinker.jpeg(context, photo)?.let(store::savePhoto) }
        return outcome.copy(document = doc.copy(photoFile = saved))
    }

    /** Reads already-recognised text (also used for the fictional samples). One retry with the problems found. */
    suspend fun read(text: String, log: PrivacyLog): Outcome {
        var prompt = DocumentValidator.prompt(text)
        var last: ValidationResult? = null
        for (attempt in 1..2) {
            val answer = try { PrivateAI.readOnDevice(prompt) } catch (e: CancellationException) { throw e } catch (e: Exception) {
                log.add("Private AI could not read a document (${e.message ?: e.javaClass.simpleName})", RanOn.DEVICE)
                return Outcome(failure = "Private AI is not available on this phone right now (it may still be downloading, or this phone may not support it). Nothing was sent anywhere. You can type the details.")
            }
            log.add("Document read by the private AI (attempt $attempt)", RanOn.DEVICE)
            val result = DocumentValidator.check(answer.text, text)
            val r = result.reading
            if (r != null) {
                return Outcome(ReadDocument(
                    kind = r.kind, party = r.party, number = r.number, date = r.date, amountCents = r.amountCents, currency = r.currency,
                    status = if (result.warnings.isEmpty()) ReadStatus.GREEN else ReadStatus.YELLOW, warnings = result.warnings,
                    evidence = EvidenceLevel.DOCUMENTED, ranOn = RanOn.DEVICE,
                ))
            }
            last = result
            prompt = DocumentValidator.prompt(text) +
                "\nYour previous answer had these problems: ${result.problems.joinToString(" ")} Answer again with only the JSON object."
        }
        return Outcome(failure = "This could not be read reliably. ${last?.problems?.joinToString(" ").orEmpty()} You can type the details.")
    }
}
