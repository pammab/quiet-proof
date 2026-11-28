package com.quietproof.app.ai

import com.google.firebase.Firebase
import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.OnDeviceConfig
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.PublicPreviewAPI
import com.quietproof.app.core.RanOn

/**
 * The ONLY file that talks to Firebase AI Logic (hybrid inference on Android, experimental / public preview).
 * Docs: https://firebase.google.com/docs/ai-logic/hybrid/android/get-started
 *       https://firebase.google.com/docs/ai-logic/hybrid/android/configuration-options
 *
 * - Reading a document: ONLY_ON_DEVICE (Gemini Nano through ML Kit's Prompt API). If it is unavailable the call throws;
 *   document text never goes to the cloud.
 * - Explaining the proof: PREFER_ON_DEVICE (cloud Gemini when Nano is unavailable), and only with computed figures that
 *   the person approved in the privacy receipt.
 */
@OptIn(PublicPreviewAPI::class)
object PrivateAI {
    /** Cloud model for approved, anonymised payloads only (same as the web app). Required by the SDK in every mode. */
    const val CLOUD_MODEL = "gemini-3.1-flash-lite"

    private val ai get() = Firebase.ai(backend = GenerativeBackend.googleAI())

    private val deviceOnly by lazy {
        ai.generativeModel(modelName = CLOUD_MODEL, onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_ON_DEVICE))
    }
    private val preferDevice by lazy {
        ai.generativeModel(modelName = CLOUD_MODEL, onDeviceConfig = OnDeviceConfig(mode = InferenceMode.PREFER_ON_DEVICE))
    }
    private val cloudOnly by lazy {
        ai.generativeModel(modelName = CLOUD_MODEL, onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_IN_CLOUD))
    }

    data class Answer(val text: String, val ranOn: RanOn, val source: String)

    class NotOnDeviceException : Exception("The answer did not come from this phone, so it was not used.")

    /** "ON_DEVICE" / "IN_CLOUD" as reported by the SDK (`response.inferenceSource`). */
    private fun ranOn(source: String) = when {
        source.contains("DEVICE", ignoreCase = true) -> RanOn.DEVICE
        else -> RanOn.CLOUD // unknown is treated as cloud: never claim "on this phone" without the SDK saying so
    }

    /**
     * Tiny request to learn if Gemini Nano is ready (the SDK throws when it is not). The first call also lets Android
     * start downloading the model in the background on phones that support it.
     */
    suspend fun checkReady(): Result<Unit> = runCatching {
        val r = deviceOnly.generateContent("Reply with the single word OK.")
        if (ranOn(r.inferenceSource.toString()) != RanOn.DEVICE) throw NotOnDeviceException()
    }

    /** Reads recognised document text on this phone only. */
    suspend fun readOnDevice(prompt: String): Answer {
        val r = deviceOnly.generateContent(prompt)
        val source = r.inferenceSource.toString()
        // Belt and braces: an answer from the cloud would mean document text left the phone; refuse to use it.
        if (ranOn(source) != RanOn.DEVICE) throw NotOnDeviceException()
        return Answer(r.text.orEmpty(), RanOn.DEVICE, source)
    }

    /** Hybrid. Call only AFTER the person approved this exact prompt in the privacy receipt. */
    suspend fun explainApproved(prompt: String): Answer {
        val r = try {
            preferDevice.generateContent(prompt)
        } catch (e: Exception) {
            // PREFER_ON_DEVICE falls back only when Nano is unavailable; a runtime error on device is thrown.
            // The person approved this payload for the cloud, so try the cloud model once.
            cloudOnly.generateContent(prompt)
        }
        val source = r.inferenceSource.toString()
        return Answer(r.text.orEmpty(), ranOn(source), source)
    }
}
