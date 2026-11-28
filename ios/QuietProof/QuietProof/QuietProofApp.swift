import SwiftUI
import FirebaseCore
import FirebaseAppCheck

/// App Check: App Attest on a real device in release builds, the debug provider while developing
/// (its token is printed in the Xcode console; register it in the Firebase console under App Check).
final class QuietProofAppCheckFactory: NSObject, AppCheckProviderFactory {
    func createProvider(with app: FirebaseApp) -> AppCheckProvider? {
        #if DEBUG
        return AppCheckDebugProvider(app: app)
        #else
        return AppAttestProvider(app: app)
        #endif
    }
}

@main
struct QuietProofApp: App {
    @State private var store = DocumentStore()
    @State private var privacyLog = PrivacyLog()

    init() {
        // App Check must be set before FirebaseApp.configure().
        AppCheck.setAppCheckProviderFactory(QuietProofAppCheckFactory())
        FirebaseApp.configure()
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environment(store)
                .environment(privacyLog)
                .tint(.quietTeal)
        }
    }
}

extension Color {
    /// Same teal accent as the web app (#00696E light, #80D5DA dark).
    static let quietTeal = Color(UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0x80 / 255, green: 0xD5 / 255, blue: 0xDA / 255, alpha: 1)
            : UIColor(red: 0x00 / 255, green: 0x69 / 255, blue: 0x6E / 255, alpha: 1)
    })
}
