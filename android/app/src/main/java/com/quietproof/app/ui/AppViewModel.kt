package com.quietproof.app.ui

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.quietproof.app.ai.DocumentReader
import com.quietproof.app.ai.PrivateAI
import com.quietproof.app.core.DocumentKind
import com.quietproof.app.core.DocumentValidator
import com.quietproof.app.core.EvidenceLevel
import com.quietproof.app.core.ProofEngine
import com.quietproof.app.core.ProofSummary
import com.quietproof.app.core.RanOn
import com.quietproof.app.core.ReadDocument
import com.quietproof.app.core.ReadStatus
import com.quietproof.app.core.RelayCrypto
import com.quietproof.app.core.RelayLinkException
import com.quietproof.app.core.RelayTarget
import com.quietproof.app.data.DocumentStore
import com.quietproof.app.data.PhotoShrinker
import com.quietproof.app.data.PrivacyLog
import com.quietproof.app.data.SampleDocuments
import com.quietproof.app.relay.RelaySender
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

enum class AiState { CHECKING, READY, UNAVAILABLE }

data class Explanation(val text: String, val ranOn: RanOn, val note: String?)

data class SendState(
    val target: RelayTarget? = null,
    val connectedAt: Long = 0,
    val jpeg: ByteArray? = null,
    val sending: Boolean = false,
    val preparing: Boolean = false,
    val message: String? = null,
    val ok: Boolean = false,
    val sentCount: Int = 0,
)

class AppViewModel(app: Application) : AndroidViewModel(app) {
    val store = DocumentStore(app)
    val log = PrivacyLog()

    val aiState = MutableStateFlow(AiState.CHECKING)
    val busy = MutableStateFlow<String?>(null)
    val failure = MutableStateFlow<String?>(null)
    val explanation = MutableStateFlow<Explanation?>(null)
    val explaining = MutableStateFlow(false)
    val explainError = MutableStateFlow<String?>(null)
    private val _send = MutableStateFlow(SendState())
    val send: StateFlow<SendState> = _send

    init { checkAi() }

    fun checkAi() = viewModelScope.launch {
        aiState.value = AiState.CHECKING
        aiState.value = if (PrivateAI.checkReady().isSuccess) AiState.READY else AiState.UNAVAILABLE
    }

    fun readPhoto(uri: Uri) = viewModelScope.launch {
        busy.value = "Reading on this phone…"
        try { finish(DocumentReader.read(getApplication(), uri, store, log)) } finally { busy.value = null; deleteCameraCopy(uri) }
    }

    fun readSample(sample: SampleDocuments.Sample) = viewModelScope.launch {
        busy.value = "Reading the sample on this phone…"
        try { finish(DocumentReader.read(sample.text, log)) } finally { busy.value = null }
    }

    private fun finish(outcome: DocumentReader.Outcome) {
        val doc = outcome.document
        if (doc != null) {
            aiState.value = AiState.READY
            try { store.add(doc) } catch (e: Exception) { failure.value = "It was read but could not be saved on this phone." }
        } else {
            failure.value = outcome.failure ?: "It could not be read."
        }
    }

    fun blankDocument() = ReadDocument(kind = DocumentKind.INVOICE, party = null, number = null, date = DocumentValidator.today(),
        amountCents = 0, currency = "USD", status = ReadStatus.GREEN, warnings = emptyList(), evidence = EvidenceLevel.SELF_REPORTED, ranOn = RanOn.NO_AI)

    /** Typed, corrected or confirmed details count as self-reported. */
    fun saveByPerson(doc: ReadDocument, isNew: Boolean, what: String) {
        val d = doc.copy(status = ReadStatus.GREEN, warnings = emptyList(), evidence = EvidenceLevel.SELF_REPORTED, ranOn = RanOn.NO_AI)
        if (isNew) store.add(d) else store.update(d)
        log.add(what, RanOn.NO_AI)
    }

    fun summary(docs: List<ReadDocument>): ProofSummary? = ProofEngine.summary(docs)

    fun explain(prompt: String, payload: String) = viewModelScope.launch {
        explaining.value = true; explainError.value = null
        try {
            val a = PrivateAI.explainApproved(prompt)
            log.add("Proof explained (source: ${a.source})", a.ranOn, if (a.ranOn == RanOn.CLOUD) prompt else null)
            val s = ProofEngine.summary(store.documents.value)
            explanation.value = if (ProofEngine.unknownNumbers(a.text, payload).isEmpty()) Explanation(a.text.trim(), a.ranOn, null)
            else if (s != null) Explanation(ProofEngine.codeExplanation(s), a.ranOn,
                "The AI's wording added a number that is not in your figures, so this sentence was written by the app instead. The request itself ran as shown.")
            else null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            log.add("Explanation failed (${e.message ?: e.javaClass.simpleName})", RanOn.NO_AI, "Possibly sent (the approved request): $prompt")
            explainError.value = "Could not write the explanation. Your figures are unchanged."
        } finally { explaining.value = false }
    }

    // ---------- Send to my computer ----------
    fun connect(link: String) {
        try {
            _send.value = SendState(target = RelayCrypto.parse(link), connectedAt = System.currentTimeMillis())
        } catch (e: RelayLinkException) {
            _send.value = _send.value.copy(message = e.message, ok = false)
        }
    }

    fun disconnect() { _send.value = SendState() }

    fun showSendMessage(text: String) { _send.value = _send.value.copy(message = text, ok = false) }

    /** The camera writes full-size originals (with location details) into the app cache: delete each one once used. */
    private fun deleteCameraCopy(uri: Uri) {
        val app = getApplication<Application>()
        if (uri.authority != "${app.packageName}.files") return // a photo chosen from the gallery is not ours to delete
        uri.lastPathSegment?.let { java.io.File(java.io.File(app.cacheDir, "camera"), it).delete() }
    }

    private fun deleteCameraCopies() { java.io.File(getApplication<Application>().cacheDir, "camera").listFiles()?.forEach { it.delete() } }

    fun deleteAll() {
        store.removeAll(); deleteCameraCopies()
        log.add("All documents and photos deleted from this phone", RanOn.NO_AI)
    }

    fun prepare(uri: Uri) = viewModelScope.launch {
        _send.value = _send.value.copy(preparing = true, message = null)
        val jpeg = try {
            withContext(Dispatchers.Default) { PhotoShrinker.jpeg(getApplication(), uri, RelayCrypto.MAX_PHOTO_BYTES) }
        } catch (e: CancellationException) { throw e } catch (e: Exception) { null } finally { deleteCameraCopy(uri) }
        _send.value = if (jpeg != null) _send.value.copy(preparing = false, jpeg = jpeg)
        else _send.value.copy(preparing = false, message = "This photo could not be opened or is too large to send. Try again from a little further away.", ok = false)
    }

    fun clearPhoto() { _send.value = _send.value.copy(jpeg = null) }

    fun sendPhoto() = viewModelScope.launch {
        val s = _send.value
        val target = s.target ?: return@launch
        val jpeg = s.jpeg ?: return@launch
        if (System.currentTimeMillis() - s.connectedAt > 15 * 60_000) {
            _send.value = SendState(message = "The code has expired (15 minutes). Open a new one on your computer and scan it again.")
            return@launch
        }
        _send.value = s.copy(sending = true, message = null)
        try {
            val sent = RelaySender.send(jpeg, target)
            val count = s.sentCount + 1
            _send.value = _send.value.copy(sending = false, jpeg = null, ok = true, sentCount = count,
                message = "Sent, locked. Only your computer can open it." + if (count > 1) " $count photos sent so far." else "")
            log.add("Locked photo sent to your computer", RanOn.NO_AI,
                "${sent.path}: {iv, data: ${sent.characters} characters of scrambled data, type: image/jpeg, createdAt, expireAt}")
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _send.value = _send.value.copy(sending = false, ok = false,
                message = if (e is RelaySender.NoAnswer || e is RelaySender.Refused) e.message else "Could not send. Check the connection and try again.")
            if (e is RelaySender.NoAnswer) log.add("A locked photo may still reach your computer (no answer from the server yet)", RanOn.NO_AI,
                "relays/${target.id}/items/…: scrambled data only")
            else log.add("A locked photo was not accepted by the server", RanOn.NO_AI)
        }
    }
}
