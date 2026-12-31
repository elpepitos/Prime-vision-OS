import CoreImage
import Foundation
import ImageIO
import Vision

/// ¿Sobre qué mide Vision los puntos cuando se le pide mirar solo un trozo de la imagen?
/// Se mira la misma imagen entera, por trozos con `regionOfInterest` y recortada a mano.
@main
struct Regions {
    static let context = CIContext()

    static func buffer(_ image: CGImage) -> CVPixelBuffer {
        var made: CVPixelBuffer?
        CVPixelBufferCreate(nil, image.width, image.height, kCVPixelFormatType_420YpCbCr8BiPlanarFullRange, [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &made)
        context.render(CIImage(cgImage: image), to: made!)
        return made!
    }

    static func hands(_ handler: VNImageRequestHandler, _ region: CGRect) -> [[Double]] {
        let request = VNDetectHumanHandPoseRequest()
        request.maximumHandCount = 2
        request.regionOfInterest = region
        do { try handler.perform([request]) } catch { return [[-1]] }
        return (request.results ?? []).map { seen in
            let all = (try? seen.recognizedPoints(.all)) ?? [:]
            return HandFinder.joints.flatMap { joint -> [Double] in
                guard let p = all[joint] else { return [0, 0, 0] }
                return [p.location.x, p.location.y, Double(p.confidence)].map { ($0 * 10000).rounded() / 10000 }
            }
        }
    }

    static func say(_ line: [String: Any]) {
        print(String(decoding: try! JSONSerialization.data(withJSONObject: line, options: [.sortedKeys]), as: UTF8.self))
    }

    static func main() throws {
        say(["os": ProcessInfo.processInfo.operatingSystemVersionString, "revision": VNDetectHumanHandPoseRequest().revision, "all": VNDetectHumanHandPoseRequest.supportedRevisions.map { $0 }])
        for path in CommandLine.arguments.dropFirst() {
            guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { continue }
            let pixels = buffer(image)
            let make: [(String, () -> VNImageRequestHandler)] = [("cg", { VNImageRequestHandler(cgImage: image, orientation: .up) }), ("420", { VNImageRequestHandler(cvPixelBuffer: pixels, orientation: .up) }), ("420abajo", { VNImageRequestHandler(cvPixelBuffer: pixels, orientation: .down) })]
            for (kind, handler) in make {
                let full = hands(handler(), CGRect(x: 0, y: 0, width: 1, height: 1))
                say(["image": path, "kind": kind, "region": [0, 0, 1, 1], "hands": full])
                guard let first = full.first, first.count == 63 else { continue }
                let (xs, ys) = (stride(from: 0, to: 63, by: 3).map { first[$0] }, stride(from: 1, to: 63, by: 3).map { first[$0] })
                let (cx, cy) = ((xs.min()! + xs.max()!) / 2, (ys.min()! + ys.max()!) / 2)
                for (w, h) in [(0.25, 0.44), (0.34, 0.6), (0.45, 0.8), (0.66, 0.87), (0.5625, 1.0), (0.5, 0.5)] {
                    let region = CGRect(x: min(max(cx - w / 2, 0), 1 - w), y: min(max(cy - h / 2, 0), 1 - h), width: w, height: h)
                    say(["image": path, "kind": kind, "region": [region.minX, region.minY, w, h], "hands": hands(handler(), region)])
                    if kind == "cg", let cut = image.cropping(to: CGRect(x: region.minX * Double(image.width), y: (1 - region.maxY) * Double(image.height), width: w * Double(image.width), height: h * Double(image.height))) {
                        say(["image": path, "kind": "recorte", "region": [region.minX, region.minY, w, h], "hands": hands(VNImageRequestHandler(cgImage: cut, orientation: .up), CGRect(x: 0, y: 0, width: 1, height: 1))])
                    }
                }
            }
        }
    }
}
