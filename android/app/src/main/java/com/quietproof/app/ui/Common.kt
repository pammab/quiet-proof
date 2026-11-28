package com.quietproof.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import com.quietproof.app.core.EvidenceLevel
import com.quietproof.app.core.RanOn
import com.quietproof.app.core.ReadStatus
import com.quietproof.app.data.PrivacyLog
import java.text.DateFormat
import java.util.Date

/** "Where it ran" chip: icon + words, never colour alone. */
@Composable
fun RanOnChip(ranOn: RanOn) {
    val icon = when (ranOn) { RanOn.DEVICE -> Icons.Filled.Lock; RanOn.CLOUD -> Icons.Filled.Share; RanOn.NO_AI -> Icons.Filled.Person }
    AssistChip(onClick = {}, label = { Text(ranOn.label) }, leadingIcon = { Icon(icon, null, Modifier.size(AssistChipDefaults.IconSize)) },
        modifier = Modifier.semantics { contentDescription = "Ran: ${ranOn.label}" })
}

@Composable
fun StatusLabel(status: ReadStatus) {
    val (icon, color) = when (status) {
        ReadStatus.GREEN -> Icons.Filled.CheckCircle to MaterialTheme.colorScheme.primary
        ReadStatus.YELLOW -> Icons.Filled.Warning to MaterialTheme.colorScheme.onTertiaryContainer
        ReadStatus.RED -> Icons.Filled.Clear to MaterialTheme.colorScheme.error
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Icon(icon, null, tint = color, modifier = Modifier.size(18.dp))
        Text(status.label, style = MaterialTheme.typography.labelLarge, color = color)
    }
}

@Composable
fun EvidenceChip(level: EvidenceLevel) {
    AssistChip(onClick = {}, label = { Text(level.label) }, modifier = Modifier.semantics { contentDescription = "Evidence: ${level.label}" })
}

@Composable
fun PrivacyLogList(log: PrivacyLog) {
    val entries by log.entries.collectAsState()
    LazyColumn(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Text("What ran where while the app was open, and exactly what left this phone. Documents are read on this phone only.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (entries.isEmpty()) item { Text("Nothing yet.") }
        items(entries) { e ->
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    RanOnChip(e.ranOn)
                    Text(DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(e.time)), style = MaterialTheme.typography.labelSmall)
                }
                Text(e.text)
                Text(e.sent?.let { "Left this phone: $it" } ?: "Nothing left this phone.",
                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
