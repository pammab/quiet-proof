package com.quietproof.app

import android.app.Application
import com.google.firebase.FirebaseApp

class QuietProofApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        FirebaseApp.initializeApp(this)
        // Debug builds: App Check debug provider (token printed in Logcat). Release builds: Play Integrity.
        // Each build type has its own AppCheckSetup.kt (src/debug and src/release).
        installAppCheck()
    }
}
