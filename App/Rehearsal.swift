import AVFoundation
import UIKit
import WebKit

/// Ensayo sin iPhone: en el simulador no hay cámara, así que las imágenes salen de una carpeta.
/// En el teléfono no se usa: solo existe si se arranca con `PRIME_ENSAYO`.
final class Rehearsal {
    private let pictures: [CVPixelBuffer]
    private let camera: CameraController
    private let queue = DispatchQueue(label: "prime.ensayo", qos: .userInteractive)
    private var timer: DispatchSourceTimer?
    private var at = 0
    /// Las imágenes se grabaron a 25; se pueden pasar más deprisa para ver si aguanta el ritmo.
    private let rate = ProcessInfo.processInfo.environment["PRIME_RITMO"].flatMap(Double.init) ?? 25

    init(folder: URL, camera: CameraController, ear: Ear, hands: HandTracker) {
        self.camera = camera
        ear.testFile = ProcessInfo.processInfo.environment["PRIME_VOZ"].map { URL(fileURLWithPath: $0) }
        let files = ((try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []).filter { $0.pathExtension == "jpg" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
        pictures = files.compactMap { UIImage(contentsOfFile: $0.path)?.cgImage }.compactMap(Self.buffer)
        let seen = ProcessInfo.processInfo.environment["PRIME_MANOS"].flatMap { try? String(contentsOfFile: $0, encoding: .utf8) }?.split(separator: "\n").map(Self.hands) ?? []
        if seen.count >= pictures.count {
            hands.rehearsed = { [pictures] buffer in pictures.firstIndex { $0 === buffer }.map { seen[$0] } ?? [] }
        }
    }

    /// Una línea de las que escribe `pruebas/medir.swift`.
    private static func hands(_ line: Substring) -> [HandFinder.Hand] {
        let read = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? Payload
        return (read?["hands"] as? [Payload] ?? []).map { hand in
            let p = hand["p"] as? [Double] ?? []
            let points = stride(from: 0, to: p.count - 2, by: 3).map { HandFinder.Point(x: p[$0], y: p[$0 + 1], sure: p[$0 + 2]) }
            return HandFinder.Hand(points: points, confidence: hand["c"] as? Double ?? 1, left: hand["s"] as? String == "l", id: hand["id"] as? Int ?? 0)
        }
    }

    func start(answer: Answer) {
        guard !pictures.isEmpty else {
            answer(["ok": false, "name": "NotFoundError", "message": "Ensayo sin imágenes"])
            return
        }
        timer?.cancel()
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now(), repeating: 1.0 / rate)
        timer.setEventHandler { [weak self] in self?.step() }
        timer.resume()
        self.timer = timer
        answer(["ok": true, "lens": "ultra", "fps": rate, "torch": true, "maxZoom": 6, "fov": ["ultra": 102, "wide": 63]])
    }

    func stop() {
        timer?.cancel()
        timer = nil
    }

    private func step() {
        at = (at + 1) % pictures.count
        camera.feed(pictures[at], orientation: .up, at: CACurrentMediaTime())
    }

    /// Un guion en JavaScript que maneja la página, y dónde dejar lo que devuelva.
    static func runScript(in web: WKWebView) {
        let environment = ProcessInfo.processInfo.environment
        guard let path = environment["PRIME_GUION"], let out = environment["PRIME_SALIDA"], let script = try? String(contentsOfFile: path, encoding: .utf8) else { return }
        web.callAsyncJavaScript("const r = await (async () => {\(script)\n})(); return JSON.stringify(r);", arguments: [:], in: nil, in: .page) { result in
            let text: String
            switch result {
            case .success(let value): text = value as? String ?? "null"
            case .failure(let error): text = "{\"error\":\"\((error as NSError).userInfo.description.replacingOccurrences(of: "\"", with: "'").replacingOccurrences(of: "\n", with: " "))\"}"
            }
            try? text.write(toFile: out, atomically: true, encoding: .utf8)
        }
    }

    private static func buffer(_ image: CGImage) -> CVPixelBuffer? {
        var made: CVPixelBuffer?
        let options = [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary
        CVPixelBufferCreate(nil, image.width, image.height, kCVPixelFormatType_32BGRA, options, &made)
        guard let made else { return nil }
        CVPixelBufferLockBaseAddress(made, [])
        defer { CVPixelBufferUnlockBaseAddress(made, []) }
        CGContext(data: CVPixelBufferGetBaseAddress(made), width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(made), space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)?.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        return made
    }
}
