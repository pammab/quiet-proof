import SwiftUI
import UIKit

/// Small "where it ran" chip (icon + words, never colour alone).
struct RanOnBadge: View {
    let ranOn: RanOn
    var body: some View {
        Label(ranOn.label, systemImage: ranOn.symbol)
            .font(.caption.weight(.medium))
            .padding(.horizontal, 8).padding(.vertical, 3)
            .background(Capsule().fill(Color.quietTeal.opacity(0.14)))
            .foregroundStyle(Color.quietTeal)
            .accessibilityLabel("Ran: \(ranOn.label)")
    }
}

struct StatusChip: View {
    let status: ReadStatus
    var body: some View {
        let (symbol, color): (String, Color) = switch status {
        case .green: ("checkmark.circle.fill", .green)
        case .yellow: ("exclamationmark.triangle.fill", .orange)
        case .red: ("xmark.octagon.fill", .red)
        }
        Label(status.label, systemImage: symbol)
            .font(.caption.weight(.medium))
            .foregroundStyle(color)
    }
}

struct EvidenceChip: View {
    let level: EvidenceLevel
    var body: some View {
        Text(level.label)
            .font(.caption)
            .padding(.horizontal, 8).padding(.vertical, 3)
            .background(Capsule().strokeBorder(.secondary.opacity(0.5)))
            .foregroundStyle(.secondary)
            .accessibilityLabel("Evidence: \(level.label)")
    }
}

/// Camera (UIKit) for SwiftUI. Returns nil when cancelled.
struct CameraPicker: UIViewControllerRepresentable {
    let onImage: (UIImage?) -> Void
    static var isAvailable: Bool { UIImagePickerController.isSourceTypeAvailable(.camera) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }
    func updateUIViewController(_ vc: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(onImage: onImage) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let onImage: (UIImage?) -> Void
        init(onImage: @escaping (UIImage?) -> Void) { self.onImage = onImage }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            onImage(info[.originalImage] as? UIImage)
        }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { onImage(nil) }
    }
}
