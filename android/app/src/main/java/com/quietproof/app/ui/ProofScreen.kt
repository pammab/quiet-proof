package com.quietproof.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import com.quietproof.app.core.Money
import com.quietproof.app.core.ProofEngine
import com.quietproof.app.core.RanOn

@Composable
fun ProofScreen(vm: AppViewModel) {
    val docs by vm.store.documents.collectAsState()
    val ai by vm.aiState.collectAsState()
    val explanation by vm.explanation.collectAsState()
    val explaining by vm.explaining.collectAsState()
    val explainError by vm.explainError.collectAsState()
    var receipt by remember { mutableStateOf<Pair<String, String>?>(null) } // payload to prompt
    val s = vm.summary(docs)

    if (s == null) {
        Column(Modifier.fillMaxSize().padding(32.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
            Text("No invoices yet", style = MaterialTheme.typography.titleLarge)
            Text("Add invoices on the Documents tab. Invoices marked “Check this” count once you confirm them. The figures are computed here, on this phone.",
                style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 8.dp))
        }
        return
    }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Figure("Average invoiced per month", Money.format(s.averageMonthlyCents, s.currency),
                        "${Money.format(s.totalCents, s.currency)} over ${s.monthsCovered} month${if (s.monthsCovered == 1) "" else "s"} (${s.firstMonth} to ${s.lastMonth}), including months without an invoice")
                    HorizontalDivider()
                    Figure("Months with an invoice", "${s.monthsWithInvoice} of ${s.monthsCovered}", null)
                    HorizontalDivider()
                    Figure("Invoices", "${s.invoiceCount}", "${s.documentedCount} documented (read from the document) · ${s.selfReportedCount} self-reported (typed or confirmed by you)")
                    s.largestClientPercent?.let { HorizontalDivider(); Figure("Largest client", "$it% of the total", "Client names are not shown here or shared.") }
                }
            }
            Text("Amounts you invoiced, computed on this phone by the app's code (receipts are not included). Prepared by you: not payments checked against a bank. Cross-checks with bank statements and client confirmations are on Quiet Proof for your computer.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 8.dp))
        }
        if (s.toCheckCount > 0) item {
            Text("${s.toCheckCount} invoice${if (s.toCheckCount == 1) " is" else "s are"} marked “Check this” and not counted yet. Open ${if (s.toCheckCount == 1) "it" else "them"} on the Documents tab to confirm or correct.",
                style = MaterialTheme.typography.bodyMedium)
        }
        if (s.otherCurrencies.isNotEmpty()) item {
            Text("Not included (other currencies, not converted): " + s.otherCurrencies.entries.sortedBy { it.key }.joinToString { Money.format(it.value, it.key) },
                style = MaterialTheme.typography.bodyMedium)
        }
        item {
            Text("Explain it in plain words", style = MaterialTheme.typography.titleMedium, modifier = Modifier.semantics { heading() })
            FilledTonalButton(enabled = !explaining, modifier = Modifier.padding(top = 8.dp), onClick = {
                val payload = ProofEngine.explainPayload(s)
                receipt = payload to ProofEngine.explainPrompt(payload)
            }) { Text("Explain my proof…") }
            if (explaining) CircularProgressIndicator(Modifier.padding(top = 8.dp))
            explanation?.let { e ->
                Column(Modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(e.text)
                    e.note?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                    RanOnChip(e.ranOn)
                }
            }
            explainError?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 8.dp)) }
        }
    }

    receipt?.let { (payload, prompt) ->
        val onDevice = ai == AiState.READY
        AlertDialog(
            onDismissRequest = {}, // a choice is required: Approve or Cancel
            properties = DialogProperties(dismissOnClickOutside = false),
            icon = { Icon(if (onDevice) Icons.Filled.Lock else Icons.Filled.Share, null) },
            title = { Text("Before anything is sent") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Privacy receipt", style = MaterialTheme.typography.labelLarge)
                    Text(if (onDevice) "Private AI is ready, so this should run on this phone. If it fails there, this same text goes to the cloud AI."
                         else "Private AI is not available on this phone, so this text goes to the cloud AI.")
                    Text("Only these figures (computed by the app):", style = MaterialTheme.typography.labelLarge)
                    Text(payload, style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace))
                    Text("Client names, invoice numbers, dates of single invoices and your photos stay on this phone.", style = MaterialTheme.typography.bodySmall)
                    Text("Exact text of the request:", style = MaterialTheme.typography.labelLarge)
                    Text(prompt, style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace))
                }
            },
            confirmButton = { TextButton(onClick = { receipt = null; vm.explain(prompt, payload) }) { Text("Approve") } },
            dismissButton = { TextButton(onClick = { receipt = null; vm.log.add("Explanation cancelled: nothing was sent", RanOn.NO_AI) }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun Figure(title: String, value: String, detail: String?) {
    Column(Modifier.semantics(mergeDescendants = true) {}) {
        Text(title, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.headlineSmall)
        detail?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}
