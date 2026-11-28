package com.quietproof.app.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Teal seed, same tokens as the web app (web/tokens.css).
private val Light = lightColorScheme(
    primary = Color(0xFF00696E), onPrimary = Color.White, primaryContainer = Color(0xFF9CF0F5), onPrimaryContainer = Color(0xFF002022),
    secondary = Color(0xFF4A6365), secondaryContainer = Color(0xFFCCE8E9), onSecondaryContainer = Color(0xFF051F21),
    tertiaryContainer = Color(0xFFFFDDB5), onTertiaryContainer = Color(0xFF2A1800),
    background = Color(0xFFF4FAFA), surface = Color(0xFFF4FAFA), surfaceContainer = Color(0xFFE9EFEF),
    onSurface = Color(0xFF161D1D), onSurfaceVariant = Color(0xFF3F4949), outline = Color(0xFF6F7979),
)
private val Dark = darkColorScheme(
    primary = Color(0xFF80D5DA), onPrimary = Color(0xFF003739), primaryContainer = Color(0xFF004F53), onPrimaryContainer = Color(0xFF9CF0F5),
    secondary = Color(0xFFB0CCCD), secondaryContainer = Color(0xFF324B4D), onSecondaryContainer = Color(0xFFCCE8E9),
    tertiaryContainer = Color(0xFF5E4100), onTertiaryContainer = Color(0xFFFFDDB5),
    background = Color(0xFF0E1415), surface = Color(0xFF0E1415), surfaceContainer = Color(0xFF1A2121),
    onSurface = Color(0xFFDDE4E4), onSurfaceVariant = Color(0xFFBEC8C9), outline = Color(0xFF899393),
)

@Composable
fun QuietProofTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) Dark else Light, content = content)
}
