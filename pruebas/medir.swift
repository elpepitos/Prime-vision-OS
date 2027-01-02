import CoreImage
import Foundation
import ImageIO
import Vision

/// Pasa una carpeta de imágenes por el mismo buscador de manos que lleva la app, con el mismo tipo
/// de imagen que da la cámara, y escribe el mismo JSON.
///
/// Con `entera` mira cada imagen entera y sin seguir nada: es la medida con la que comparar. Con
/// `abajo` la da como si el teléfono estuviera girado al otro lado.
@main
struct Measure {
    static func main() throws {
        let folder = URL(fileURLWithPath: CommandLine.arguments[1])
        let ways = Set(CommandLine.arguments.dropFirst(2))
        let files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil).filter { $0.pathExtension == "jpg" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
        let finder = HandFinder()
        let context = CIContext()
        for (i, file) in files.enumerated() {
            guard var image = CIImage(contentsOf: file) else { continue }
            if ways.contains("abajo") { image = image.oriented(.down) }
            image = image.transformed(by: CGAffineTransform(translationX: -image.extent.minX, y: -image.extent.minY))
            var made: CVPixelBuffer?
            CVPixelBufferCreate(nil, Int(image.extent.width), Int(image.extent.height), kCVPixelFormatType_420YpCbCr8BiPlanarFullRange, [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &made)
            context.render(image, to: made!)
            let began = Date()
            if ways.contains("entera") { finder.forget(); finder.quick = true; finder.onlyMine = false }
            if ways.contains("todas") { finder.onlyMine = false }
            let hands = try finder.find(Picture(buffer: made!, orientation: ways.contains("abajo") ? .down : .up), now: Double(i) / 25)
            let ms = Date().timeIntervalSince(began) * 1000
            print("{\"ms\":\(String(format: "%.1f", ms)),\"drift\":\(String(format: "%.3f", finder.drift)),\"hands\":[\(HandFinder.write(hands))]}")
        }
    }
}
