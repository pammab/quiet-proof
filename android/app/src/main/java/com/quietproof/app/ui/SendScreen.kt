package com.quietproof.app.ui

import android.content.ActivityNotFoundException
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning

/** Send a locked photo to Quiet Proof on the computer (same relay as the web phone page). */
@Composable
fun SendScreen(vm: AppViewModel) {
    val context = LocalContext.current
    val st by vm.send.collectAsState()
    var pasted by rememberSaveable { mutableStateOf("") }
    var cameraUri by rememberSaveable { mutableStateOf<Uri?>(null) }
    val takePicture = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok -> cameraUri?.takeIf { ok }?.let(vm::prepare) }
    val pickPhoto = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri -> uri?.let(vm::prepare) }

    fun scan() {
        // Google code scanner: runs on this phone and needs no camera permission for this app.
        val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
        GmsBarcodeScanning.getClient(context, options).startScan()
            .addOnSuccessListener { code -> code.rawValue?.let(vm::connect) }
            .addOnFailureListener { vm.showSendMessage("The code scanner could not start on this phone. Paste the link from the code instead.") }
    }

    Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("On your computer, open Quiet Proof and choose “Take a photo with your phone…”. Scan the code it shows here. The photo is made smaller, its hidden details (such as location) are removed, and it is locked with the key from the code. The server only passes on scrambled data; your computer unlocks it, deletes it from the server and reads it there.",
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        val target = st.target
        if (target == null) {
            Text("1. Connect to your computer", style = MaterialTheme.typography.titleMedium)
            FilledTonalButton(onClick = ::scan, modifier = Modifier.fillMaxWidth()) { Text("Scan the code") }
            OutlinedTextField(pasted, { pasted = it }, label = { Text("Or paste the link from the code") }, modifier = Modifier.fillMaxWidth())
            OutlinedButton(enabled = pasted.isNotBlank(), onClick = { vm.connect(pasted); pasted = "" }) { Text("Connect") }
        } else {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("1. Connected", style = MaterialTheme.typography.titleMedium)
                    Text("Connected to your computer. The code works for about 15 minutes from when your computer showed it.")
                    TextButton(onClick = vm::disconnect) { Text("Disconnect", color = MaterialTheme.colorScheme.error) }
                }
            }
            Text("2. Photo of an invoice, receipt or statement page", style = MaterialTheme.typography.titleMedium)
            val jpeg = st.jpeg
            if (jpeg != null) {
                val bmp = remember(jpeg) { BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size) }
                bmp?.let { Image(it.asImageBitmap(), "The photo you chose", contentScale = ContentScale.Fit, modifier = Modifier.fillMaxWidth().heightIn(max = 300.dp)) }
                Text("${jpeg.size / 1024} KB after making it smaller", style = MaterialTheme.typography.bodySmall)
                Button(enabled = !st.sending, onClick = { vm.sendPhoto() }, modifier = Modifier.fillMaxWidth()) {
                    Icon(Icons.Filled.Lock, null); Text(if (st.sending) "  Sending…" else "  Send to my computer")
                }
                TextButton(enabled = !st.sending, onClick = vm::clearPhoto) { Text("Choose another") }
            } else if (st.preparing) {
                Text("Making the photo smaller and removing its hidden details…")
                androidx.compose.material3.LinearProgressIndicator(Modifier.fillMaxWidth())
            } else {
                FilledTonalButton(onClick = {
                    try { newCameraUri(context).also { cameraUri = it; takePicture.launch(it) } }
                    catch (e: ActivityNotFoundException) { vm.showSendMessage("No camera app was found on this phone. Choose a photo instead.") }
                }, modifier = Modifier.fillMaxWidth()) { Text("Take a photo") }
                OutlinedButton(onClick = { pickPhoto.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }, modifier = Modifier.fillMaxWidth()) {
                    Text("Choose from my photos")
                }
            }
        }
        st.message?.let { msg ->
            Card(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }) {
                androidx.compose.foundation.layout.Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(if (st.ok) Icons.Filled.CheckCircle else Icons.Filled.Warning, null)
                    Text(msg)
                }
            }
        }
    }
}
