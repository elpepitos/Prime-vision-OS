import CoreGraphics
import Foundation
import ImageIO
import Vision

/// Qué ve el reconocedor de manos de Apple en cada imagen de una carpeta. Escribe el mismo
/// JSON que la app: con él se prueban las pinzas de la página sin tener un iPhone.
@main
struct Measure {
    static func main() throws {
        let folder = URL(fileURLWithPath: CommandLine.arguments[1])
        let files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil).filter { $0.pathExtension == "jpg" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
        let request = VNDetectHumanHandPoseRequest()
        request.maximumHandCount = 2
        for file in files {
            guard let source = CGImageSourceCreateWithURL(file as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { continue }
            let began = Date()
            try VNImageRequestHandler(cgImage: image, orientation: .up).perform([request])
            let ms = Date().timeIntervalSince(began) * 1000
            let hands = (request.results ?? []).compactMap(HandTracker.write).joined(separator: ",")
            print("{\"ms\":\(String(format: "%.1f", ms)),\"hands\":[\(hands)]}")
        }
    }
}
