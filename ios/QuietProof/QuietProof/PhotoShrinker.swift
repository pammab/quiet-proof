import UIKit

enum PhotoShrinker {
    /// Re-draws the photo and encodes a JPEG no larger than `maxBytes` (same steps as the web phone page).
    /// Drawing into a new bitmap applies the rotation and drops the file's hidden details (location, camera, time).
    static func jpeg(_ image: UIImage, maxBytes: Int = 700_000) -> Data? {
        for (side, quality) in [(2200.0, 0.85), (1800, 0.8), (1500, 0.75), (1200, 0.7), (1000, 0.65)] {
            let longest = max(image.size.width, image.size.height)
            guard longest > 0 else { return nil }
            let scale = min(1, side / longest)
            let size = CGSize(width: (image.size.width * scale).rounded(), height: (image.size.height * scale).rounded())
            let format = UIGraphicsImageRendererFormat.default()
            format.scale = 1
            format.opaque = true
            let redrawn = UIGraphicsImageRenderer(size: size, format: format).image { ctx in
                UIColor.white.setFill()
                ctx.fill(CGRect(origin: .zero, size: size))
                image.draw(in: CGRect(origin: .zero, size: size))
            }
            if let data = redrawn.jpegData(compressionQuality: quality), data.count <= maxBytes { return data }
        }
        return nil
    }
}
