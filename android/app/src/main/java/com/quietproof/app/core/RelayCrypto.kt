package com.quietproof.app.core

import java.net.URI
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * "Send to my computer": the same encrypted relay as the web phone page (web/capture/relay.js, firestore.rules).
 * The computer's QR code holds "…/capture.html#r=<relay id>&k=<key>". The key never goes to a server: this phone locks
 * the photo with it (AES-GCM) and leaves only scrambled bytes at relays/{id}/items/{random id}.
 */
class RelayTarget(val id: String, val key: ByteArray)

class RelayLinkException(message: String) : Exception(message)

data class Sealed(val iv: String, val data: String)

object RelayCrypto {
    const val MAX_PHOTO_BYTES = 700_000 // a Firestore document holds at most 1 MiB; base64 adds a third

    fun parse(link: String): RelayTarget {
        val notACode = RelayLinkException("This is not a Quiet Proof code. On your computer choose “Take a photo with your phone…” and scan the code it shows.")
        val uri = try { URI(link.trim()) } catch (e: Exception) { throw notACode }
        if (uri.scheme != "https" && uri.scheme != "http") throw notACode
        if (uri.rawPath?.endsWith("capture.html") != true) throw notACode
        if (uri.rawQuery?.split("&")?.contains("mock=1") == true) {
            throw RelayLinkException("This code comes from the sample page, so nothing would reach a real computer. Open Quiet Proof without the sample and scan again.")
        }
        val parts = (uri.rawFragment ?: throw notACode).split("&").mapNotNull {
            val kv = it.split("=", limit = 2); if (kv.size == 2) kv[0] to kv[1] else null
        }.toMap()
        val id = parts["r"]?.takeIf { Regex("^[A-Za-z0-9_-]{20,40}$").matches(it) } ?: throw notACode
        val k = parts["k"]?.takeIf { Regex("^[A-Za-z0-9_-]{43}$").matches(it) } ?: throw notACode
        val key = try { Base64.getUrlDecoder().decode(k) } catch (e: IllegalArgumentException) { throw notACode }
        if (key.size != 32) throw notACode
        return RelayTarget(id, key)
    }

    /** AES-GCM, 12-byte nonce, 128-bit tag. Matches WebCrypto: iv = base64(nonce), data = base64(ciphertext + tag). */
    fun lock(bytes: ByteArray, key: ByteArray, nonce: ByteArray = ByteArray(12).also { SecureRandom().nextBytes(it) }): Sealed {
        require(nonce.size == 12)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
        val out = cipher.doFinal(bytes)
        val b64 = Base64.getEncoder()
        return Sealed(b64.encodeToString(nonce), b64.encodeToString(out))
    }

    fun randomId(): String {
        val bytes = ByteArray(18).also { SecureRandom().nextBytes(it) }
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes) // 24 characters
    }
}
