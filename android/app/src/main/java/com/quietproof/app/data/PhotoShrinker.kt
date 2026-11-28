package com.quietproof.app.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.roundToInt

object PhotoShrinker {
    /**
     * Re-draws the photo upright and encodes a JPEG no larger than [maxBytes] (same steps as the web phone page).
     * A freshly encoded JPEG carries none of the original file's hidden details (location, camera, time).
     */
    fun jpeg(context: Context, uri: Uri, maxBytes: Int = 700_000): ByteArray? {
        val resolver = context.contentResolver
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        // With inJustDecodeBounds the decoder returns null by design: only the sizes in `bounds` matter.
        (resolver.openInputStream(uri) ?: return null).use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sample = 1
        while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 2200) sample *= 2
        val decoded = resolver.openInputStream(uri)?.use {
            BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample })
        } ?: return null
        val rotation = resolver.openInputStream(uri)?.use { ExifInterface(it).rotationDegrees } ?: 0
        val upright = if (rotation == 0) decoded else
            Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, Matrix().apply { postRotate(rotation.toFloat()) }, true)
        try {
            for ((side, quality) in listOf(2200 to 85, 1800 to 80, 1500 to 75, 1200 to 70, 1000 to 65)) {
                val scale = minOf(1f, side.toFloat() / max(upright.width, upright.height))
                val w = (upright.width * scale).roundToInt().coerceAtLeast(1)
                val h = (upright.height * scale).roundToInt().coerceAtLeast(1)
                val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                val scaled = Bitmap.createScaledBitmap(upright, w, h, true)
                Canvas(out).apply { drawColor(Color.WHITE); drawBitmap(scaled, 0f, 0f, null) }
                if (scaled !== upright) scaled.recycle()
                val bytes = ByteArrayOutputStream().also { out.compress(Bitmap.CompressFormat.JPEG, quality, it) }.toByteArray()
                out.recycle()
                if (bytes.size <= maxBytes) return bytes
            }
            return null
        } finally {
            if (upright !== decoded) upright.recycle()
            decoded.recycle()
        }
    }
}
