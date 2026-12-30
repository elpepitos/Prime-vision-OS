import CoreGraphics
import Foundation
import ImageIO
import Vision

/// ¿Ayuda mirar solo alrededor de la mano? ¿Y en qué medida vienen los puntos con un recorte?
@main
struct Crop {
    static func find(_ image: CGImage, _ roi: CGRect) -> (VNHumanHandPoseObservation?, Double) {
        let request = VNDetectHumanHandPoseRequest()
        request.maximumHandCount = 2
        request.regionOfInterest = roi
        let began = Date()
        try? VNImageRequestHandler(cgImage: image, orientation: .up).perform([request])
        return (request.results?.first, Date().timeIntervalSince(began) * 1000)
    }
    static func box(_ hand: VNHumanHandPoseObservation) -> CGRect {
        let points = ((try? hand.recognizedPoints(.all)) ?? [:]).values.filter { $0.confidence > 0.2 }.map(\.location)
        let (xs, ys) = (points.map(\.x), points.map(\.y))
        return CGRect(x: xs.min() ?? 0, y: ys.min() ?? 0, width: (xs.max() ?? 0) - (xs.min() ?? 0), height: (ys.max() ?? 0) - (ys.min() ?? 0))
    }
    static func main() throws {
        for folder in CommandLine.arguments.dropFirst() {
            let files = try FileManager.default.contentsOfDirectory(at: URL(fileURLWithPath: folder), includingPropertiesForKeys: nil).filter { $0.pathExtension == "jpg" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
            for side in [0.3, 0.42, 0.56, 0.75] {
                var last: CGRect?
                var (seen, whole, both, time, n) = (0, 0, 0.0, 0.0, 0)
                var note = ""
                for file in files {
                    guard let source = CGImageSourceCreateWithURL(file as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { continue }
                    let ratio = Double(image.width) / Double(image.height)
                    let (full, _) = find(image, CGRect(x: 0, y: 0, width: 1, height: 1))
                    if full != nil { whole += 1 }
                    if last == nil, let full { last = box(full) }
                    guard let near = last else { continue }
                    let (w, h) = (side / ratio * 1.0, side)
                    let roi = CGRect(x: min(max(near.midX - w / 2, 0), 1 - w), y: min(max(near.midY - h / 2, 0), 1 - h), width: w, height: h)
                    let (cut, ms) = find(image, roi)
                    time += ms
                    n += 1
                    if let cut {
                        seen += 1
                        let raw = box(cut)
                        // Si viniera en medidas del recorte, habría que devolverlo a la imagen entera.
                        let mapped = CGRect(x: roi.minX + raw.minX * w, y: roi.minY + raw.minY * h, width: raw.width * w, height: raw.height * h)
                        if let full, note.isEmpty {
                            let f = box(full)
                            note = String(format: "entera %.3f,%.3f  recorte crudo %.3f,%.3f  devuelto %.3f,%.3f", f.midX, f.midY, raw.midX, raw.midY, mapped.midX, mapped.midY)
                        }
                        let truth = full.map(box)
                        let useRaw = truth.map { abs($0.midX - raw.midX) + abs($0.midY - raw.midY) < abs($0.midX - mapped.midX) + abs($0.midY - mapped.midY) }
                        if useRaw == true { both += 1 }
                        last = (useRaw ?? (both > 5)) ? raw : mapped
                    }
                }
                print(folder.split(separator: "/").last!, "lado \(side):", "recorte \(seen) de \(n), entera \(whole) de \(files.count),", String(format: "%.0f ms.", time / Double(max(1, n))), note, "crudas mejor: \(Int(both))")
            }
        }
    }
}
