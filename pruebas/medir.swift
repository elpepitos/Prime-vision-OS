import CoreGraphics
import Foundation
import ImageIO
import Vision

/// Pasa una carpeta de imágenes por el mismo buscador de manos que lleva la app y escribe el
/// mismo JSON: con él se prueban las pinzas de la página sin tener un iPhone.
@main
struct Measure {
    static func main() throws {
        let folder = URL(fileURLWithPath: CommandLine.arguments[1])
        let files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil).filter { $0.pathExtension == "jpg" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
        let finder = HandFinder()
        for (i, file) in files.enumerated() {
            guard let source = CGImageSourceCreateWithURL(file as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { continue }
            let began = Date()
            let hands = try finder.find(VNImageRequestHandler(cgImage: image, orientation: .up), ratio: Double(image.width) / Double(image.height), now: Double(i) / 25)
            let ms = Date().timeIntervalSince(began) * 1000
            print("{\"ms\":\(String(format: "%.1f", ms)),\"hands\":[\(HandFinder.write(hands))]}")
        }
    }
}
