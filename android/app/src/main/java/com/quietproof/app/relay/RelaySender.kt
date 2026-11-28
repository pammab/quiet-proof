package com.quietproof.app.relay

import com.google.firebase.Firebase
import com.google.firebase.Timestamp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.firestore
import com.google.firebase.firestore.memoryCacheSettings
import com.google.firebase.firestore.firestoreSettings
import com.quietproof.app.core.RelayCrypto
import com.quietproof.app.core.RelayTarget
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeout
import java.util.Date

/** Writes one locked photo to relays/{id}/items/{random id}, exactly the fields firestore.rules allows. */
object RelaySender {
    class NoAnswer : Exception("No answer from the server yet. The photo may still arrive on your computer in a moment; if it does not, check the connection and send it again.")
    class Refused : Exception("The server refused the photo. Usually the code has expired (15 minutes) or was closed on your computer: open a new one there and scan it again. If this happens with a fresh code, this app is not yet allowed by the project's App Check (debug token not registered).")

    data class Sent(val path: String, val characters: Int)

    private val db by lazy {
        Firebase.firestore.apply {
            // Memory cache only: nothing about the relay is kept on disk after the app closes.
            firestoreSettings = firestoreSettings { setLocalCacheSettings(memoryCacheSettings {}) }
        }
    }

    suspend fun send(jpeg: ByteArray, target: RelayTarget): Sent {
        val sealed = RelayCrypto.lock(jpeg, target.key)
        val itemId = RelayCrypto.randomId()
        val ref = db.collection("relays").document(target.id).collection("items").document(itemId)
        val fields = mapOf(
            "iv" to sealed.iv,
            "data" to sealed.data,
            "type" to "image/jpeg",
            "createdAt" to FieldValue.serverTimestamp(),
            "expireAt" to Timestamp(Date(System.currentTimeMillis() + 24 * 3600_000L)),
        )
        try {
            // Firestore keeps retrying a write while offline and cannot cancel it: after a while, say there is no answer
            // yet (the photo is scrambled, and the rules refuse it once the code is 15 minutes old).
            withTimeout(15_000) { ref.set(fields).await() }
        } catch (e: TimeoutCancellationException) {
            throw NoAnswer()
        } catch (e: FirebaseFirestoreException) {
            if (e.code == FirebaseFirestoreException.Code.PERMISSION_DENIED) throw Refused()
            throw e
        }
        return Sent("relays/${target.id}/items/$itemId", sealed.data.length)
    }
}
