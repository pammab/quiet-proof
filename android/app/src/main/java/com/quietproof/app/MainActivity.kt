package com.quietproof.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.quietproof.app.ui.AppViewModel
import com.quietproof.app.ui.DocumentsScreen
import com.quietproof.app.ui.PrivacyLogList
import com.quietproof.app.ui.ProofScreen
import com.quietproof.app.ui.QuietProofTheme
import com.quietproof.app.ui.SendScreen

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels()

    @OptIn(ExperimentalMaterial3Api::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            QuietProofTheme {
                var tab by rememberSaveable { mutableIntStateOf(0) }
                var showLog by remember { mutableStateOf(false) }
                val titles = listOf("Documents", "Proof", "Send to my computer")
                Scaffold(
                    topBar = {
                        TopAppBar(title = { Text(titles[tab]) }, actions = {
                            IconButton(onClick = { showLog = true }) { Icon(Icons.Filled.Info, contentDescription = "Privacy log") }
                        })
                    },
                    bottomBar = {
                        NavigationBar {
                            NavigationBarItem(selected = tab == 0, onClick = { tab = 0 }, icon = { Icon(Icons.AutoMirrored.Filled.List, null) }, label = { Text("Documents") })
                            NavigationBarItem(selected = tab == 1, onClick = { tab = 1 }, icon = { Icon(Icons.Filled.CheckCircle, null) }, label = { Text("Proof") })
                            NavigationBarItem(selected = tab == 2, onClick = { tab = 2 }, icon = { Icon(Icons.AutoMirrored.Filled.Send, null) }, label = { Text("Send") })
                        }
                    },
                ) { padding ->
                    Box(Modifier.padding(padding)) {
                        when (tab) {
                            0 -> DocumentsScreen(vm)
                            1 -> ProofScreen(vm)
                            else -> SendScreen(vm)
                        }
                    }
                }
                if (showLog) {
                    ModalBottomSheet(onDismissRequest = { showLog = false }) {
                        Text("Privacy log", style = androidx.compose.material3.MaterialTheme.typography.titleLarge, modifier = Modifier.padding(16.dp))
                        PrivacyLogList(vm.log)
                    }
                }
            }
        }
    }
}
