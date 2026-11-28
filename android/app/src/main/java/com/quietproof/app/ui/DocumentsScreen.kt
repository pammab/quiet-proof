package com.quietproof.app.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import com.quietproof.app.core.DocumentKind
import com.quietproof.app.core.DocumentValidator
import com.quietproof.app.core.EvidenceLevel
import com.quietproof.app.core.Money
import com.quietproof.app.core.ReadDocument
import com.quietproof.app.core.ReadStatus
import com.quietproof.app.data.SampleDocuments
import java.io.File

/** A fresh content:// address in the app's cache for the camera to write into (deleted with the cache). */
fun newCameraUri(context: Context): Uri {
    val dir = File(context.cacheDir, "camera").apply { mkdirs() }
    val file = File.createTempFile("photo-", ".jpg", dir)
    return FileProvider.getUriForFile(context, "${context.packageName}.files", file)
}

@Composable
fun DocumentsScreen(vm: AppViewModel) {
    val context = LocalContext.current
    val docs by vm.store.documents.collectAsState()
    val ai by vm.aiState.collectAsState()
    val busy by vm.busy.collectAsState()
    val failure by vm.failure.collectAsState()
    var cameraUri by rememberSaveable { mutableStateOf<Uri?>(null) }
    var samplesOpen by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<Pair<ReadDocument, Boolean>?>(null) }
    var detail by remember { mutableStateOf<String?>(null) }
    var confirmDeleteAll by remember { mutableStateOf(false) }

    val takePicture = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val uri = cameraUri
        if (ok && uri != null) vm.readPhoto(uri)
    }
    val pickPhoto = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri -> uri?.let(vm::readPhoto) }

    LazyColumn(Modifier.fillMaxWidth(), contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Card(colors = CardDefaults.cardColors(containerColor = if (ai == AiState.UNAVAILABLE) MaterialTheme.colorScheme.tertiaryContainer else MaterialTheme.colorScheme.primaryContainer)) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(if (ai == AiState.UNAVAILABLE) Icons.Filled.Warning else Icons.Filled.Lock, null)
                        Text(when (ai) {
                            AiState.CHECKING -> "Checking private AI on this phone…"
                            AiState.READY -> "Private AI is ready on this phone."
                            AiState.UNAVAILABLE -> "Private AI is not available on this phone yet. It may still be downloading (keep the phone on Wi-Fi and charging), or this phone may not support it. You can type the details meanwhile."
                        }, style = MaterialTheme.typography.bodyMedium)
                    }
                    if (ai == AiState.UNAVAILABLE) TextButton(onClick = { vm.checkAi() }) { Icon(Icons.Filled.Refresh, null); Text("  Check again") }
                    Text("Photos are read on this phone: the text is recognised here and the private AI reads it here. Documents never go to the cloud.",
                        style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        item {
            Text("Add an invoice or receipt", style = MaterialTheme.typography.titleMedium)
            Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                FilledTonalButton(enabled = busy == null, onClick = {
                    try { newCameraUri(context).also { cameraUri = it; takePicture.launch(it) } }
                    catch (e: ActivityNotFoundException) { vm.failure.value = "No camera app was found on this phone. Use \u201CChoose a photo\u201D instead." }
                },
                    modifier = Modifier.fillMaxWidth()) { Text("Take a photo") }
                OutlinedButton(enabled = busy == null, onClick = { pickPhoto.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                    modifier = Modifier.fillMaxWidth()) { Text("Choose a photo") }
                Box {
                    OutlinedButton(enabled = busy == null, onClick = { samplesOpen = true }, modifier = Modifier.fillMaxWidth()) { Text("Try a sample (fictional)") }
                    DropdownMenu(expanded = samplesOpen, onDismissRequest = { samplesOpen = false }) {
                        SampleDocuments.all.forEach { s -> DropdownMenuItem(text = { Text(s.title) }, onClick = { samplesOpen = false; vm.readSample(s) }) }
                    }
                }
                TextButton(enabled = busy == null, onClick = { editing = vm.blankDocument() to true }) { Icon(Icons.Filled.Edit, null); Text("  Type the details") }
            }
        }
        busy?.let { item { Column { Text(it); LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 8.dp)) } } }
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(if (docs.isEmpty()) "No documents yet" else "Read on this phone (${docs.size})", style = MaterialTheme.typography.titleMedium)
                if (docs.isNotEmpty()) TextButton(onClick = { confirmDeleteAll = true }) { Text("Delete all") }
            }
        }
        items(docs, key = { it.id }) { d ->
            Card(onClick = { detail = d.id }, modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(d.party ?: d.kind.label, style = MaterialTheme.typography.titleSmall, maxLines = 1)
                        Text(Money.format(d.amountCents, d.currency), style = MaterialTheme.typography.titleSmall)
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("${d.kind.label} · ${d.date}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        StatusLabel(d.status)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { EvidenceChip(d.evidence); RanOnChip(d.ranOn) }
                }
            }
        }
    }

    failure?.let { msg ->
        AlertDialog(onDismissRequest = { vm.failure.value = null }, title = { Text("Could not read it") }, text = { Text(msg) },
            confirmButton = { TextButton(onClick = { vm.failure.value = null; editing = vm.blankDocument() to true }) { Text("Type the details") } },
            dismissButton = { TextButton(onClick = { vm.failure.value = null }) { Text("OK") } })
    }
    if (confirmDeleteAll) {
        AlertDialog(onDismissRequest = { confirmDeleteAll = false }, title = { Text("Delete every document and photo from this phone?") },
            confirmButton = { TextButton(onClick = { confirmDeleteAll = false; vm.deleteAll() }) { Text("Delete all") } },
            dismissButton = { TextButton(onClick = { confirmDeleteAll = false }) { Text("Cancel") } })
    }
    detail?.let { id ->
        docs.firstOrNull { it.id == id }?.let { d ->
            DocumentDetailDialog(vm, d, onClose = { detail = null }, onEdit = { editing = d to false; detail = null })
        }
    }
    editing?.let { (doc, isNew) -> ManualEntryDialog(vm, doc, isNew, onClose = { editing = null }) }
}

@Composable
private fun DocumentDetailDialog(vm: AppViewModel, d: ReadDocument, onClose: () -> Unit, onEdit: () -> Unit) {
    val photo = remember(d.photoFile) { vm.store.photoFile(d)?.let { BitmapFactory.decodeFile(it.path) } }
    AlertDialog(onDismissRequest = onClose, title = { Text(d.kind.label) }, text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            photo?.let { Image(it.asImageBitmap(), contentDescription = "Photo of the document", contentScale = ContentScale.Fit,
                modifier = Modifier.fillMaxWidth().heightIn(max = 260.dp)) }
            ListItem(headlineContent = { Text(d.party ?: "—") }, overlineContent = { Text(if (d.kind == DocumentKind.INVOICE) "Client" else "Shop") })
            if (d.kind == DocumentKind.INVOICE) ListItem(headlineContent = { Text(d.number ?: "—") }, overlineContent = { Text("Number") })
            ListItem(headlineContent = { Text(d.date) }, overlineContent = { Text("Date") })
            ListItem(headlineContent = { Text(Money.format(d.amountCents, d.currency)) }, overlineContent = { Text("Total") })
            StatusLabel(d.status)
            d.warnings.forEach { Text(it, style = MaterialTheme.typography.bodySmall) }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { EvidenceChip(d.evidence); RanOnChip(d.ranOn) }
            Text(if (d.evidence == EvidenceLevel.DOCUMENTED) "Documented: read from the document by the private AI on this phone and checked by code."
                 else "Self-reported: typed, corrected or confirmed by you.", style = MaterialTheme.typography.bodySmall)
            if (d.status == ReadStatus.YELLOW) {
                Text("Invoices marked “Check this” are not counted in your proof until you confirm or correct them. Confirmed or corrected details count as self-reported.",
                    style = MaterialTheme.typography.bodySmall)
                FilledTonalButton(onClick = { vm.saveByPerson(d, isNew = false, what = "Details confirmed by you") }) { Text("The details are correct") }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = onEdit) { Text("Correct") }
                TextButton(onClick = { vm.store.remove(d); onClose() }) { Text("Delete from this phone", color = MaterialTheme.colorScheme.error) }
            }
        }
    }, confirmButton = { TextButton(onClick = onClose) { Text("Close") } })
}

@Composable
private fun ManualEntryDialog(vm: AppViewModel, original: ReadDocument, isNew: Boolean, onClose: () -> Unit) {
    var kind by remember { mutableStateOf(original.kind) }
    var party by remember { mutableStateOf(original.party.orEmpty()) }
    var number by remember { mutableStateOf(original.number.orEmpty()) }
    var date by remember { mutableStateOf(original.date) }
    var amount by remember { mutableStateOf(if (original.amountCents > 0) "%d.%02d".format(original.amountCents / 100, original.amountCents % 100) else "") }
    var currency by remember { mutableStateOf(original.currency) }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(onDismissRequest = onClose, title = { Text(if (isNew) "Type the details" else "Correct the details") }, text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                DocumentKind.entries.forEachIndexed { i, k ->
                    SegmentedButton(selected = kind == k, onClick = { kind = k }, shape = SegmentedButtonDefaults.itemShape(i, DocumentKind.entries.size)) { Text(k.label) }
                }
            }
            OutlinedTextField(party, { party = it }, label = { Text(if (kind == DocumentKind.INVOICE) "Client" else "Shop") }, singleLine = true)
            if (kind == DocumentKind.INVOICE) OutlinedTextField(number, { number = it }, label = { Text("Invoice number") }, singleLine = true)
            OutlinedTextField(date, { date = it }, label = { Text("Date (YYYY-MM-DD)") }, singleLine = true)
            OutlinedTextField(amount, { amount = it }, label = { Text("Total (for example 1250.00)") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                supportingText = {
                    // Show how the number was understood, so "1,250" (thousands) vs "1,25" (decimal) is visible before saving.
                    Money.centsFromTyped(amount)?.let { c -> Text("Will be saved as ${Money.format(c, currency.trim().ifEmpty { "USD" })}") }
                })
            OutlinedTextField(currency, { currency = it.uppercase().take(3) }, label = { Text("Currency (3 letters)") }, singleLine = true)
            Text("Typed or corrected details count as self-reported.", style = MaterialTheme.typography.bodySmall)
            error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.semantics { contentDescription = "Error: $it" }) }
        }
    }, confirmButton = {
        TextButton(onClick = {
            val cents = Money.centsFromTyped(amount)
            when {
                !DocumentValidator.isISODate(date.trim()) -> error = "Type the date as YYYY-MM-DD, for example 2026-05-04."
                cents == null -> error = "Type the total as a number, for example 1250.00."
                !Regex("^[A-Z]{3}$").matches(currency.trim()) -> error = "Use a 3-letter currency code like USD."
                else -> {
                    vm.saveByPerson(original.copy(kind = kind, party = party.trim().ifEmpty { null },
                        number = if (kind == DocumentKind.INVOICE) number.trim().ifEmpty { null } else null,
                        date = date.trim(), amountCents = cents, currency = currency.trim()), isNew, if (isNew) "Details typed by you" else "Details corrected by you")
                    onClose()
                }
            }
        }) { Text("Save") }
    }, dismissButton = { TextButton(onClick = onClose) { Text("Cancel") } })
}
