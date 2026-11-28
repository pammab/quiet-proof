package com.quietproof.app.ai

import android.content.Context
import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import kotlinx.coroutines.tasks.await

/**
 * Recognises the printed text of a photo ON THIS PHONE (ML Kit text recognition, bundled model, no network).
 * The language model then reads this text, so the photo itself is never given to any model.
 */
object TextReader {
    suspend fun text(context: Context, photo: Uri): String {
        val image = InputImage.fromFilePath(context, photo) // applies the photo's rotation
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        try {
            return recognizer.process(image).await().textBlocks.joinToString("\n") { it.text }
        } finally {
            recognizer.close()
        }
    }
}
