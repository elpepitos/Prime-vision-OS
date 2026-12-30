import AVFoundation
import UIKit
import WebKit

/// Ensayo sin iPhone: en el simulador no hay cámara, así que las imágenes salen de una carpeta.
/// En el teléfono no se usa: solo existe si se arranca con `PRIME_ENSAYO`.
final class Rehearsal {
    private let pictures: [CVPixelBuffer]
    private let shown: [CGImage]
    private let screen = UIImageView()
    private let camera: CameraController
    private let queue = DispatchQueue(label: "prime.ensayo", qos: .userInteractive)
    private var timer: DispatchSourceTimer?
    private var at = 0

    init(folder: URL, under web: UIView, camera: CameraController, ear: Ear) {
        self.camera = camera
        ear.testFile = ProcessInfo.processInfo.environment["PRIME_VOZ"].map { URL(fileURLWithPath: $0) }
        let files = ((try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []).filter { $0.pathExtension == "jpg" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
        shown = files.compactMap { UIImage(contentsOfFile: $0.path)?.cgImage }
        pictures = shown.compactMap(Self.buffer)
        screen.contentMode = .scaleAspectFill
        screen.frame = web.superview?.bounds ?? .zero
        screen.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        screen.isHidden = true
        web.superview?.insertSubview(screen, belowSubview: web)
    }

    func start(answer: Answer) {
        guard !pictures.isEmpty else {
            answer(["ok": false, "name": "NotFoundError", "message": "Ensayo sin imágenes"])
            return
        }
        screen.isHidden = false
        timer?.cancel()
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now(), repeating: 1.0 / 25)
        timer.setEventHandler { [weak self] in self?.step() }
        timer.resume()
        self.timer = timer
        answer(["ok": true, "lens": "ultra", "fps": 25, "torch": true, "maxZoom": 6, "fov": ["ultra": 102, "wide": 63]])
    }

    func stop() {
        timer?.cancel()
        timer = nil
        screen.isHidden = true
    }

    private func step() {
        at = (at + 1) % pictures.count
        let (picture, image) = (pictures[at], shown[at])
        DispatchQueue.main.async { self.screen.layer.contents = image; self.screen.layer.contentsGravity = .resizeAspectFill }
        camera.feed(picture, orientation: .up, at: CACurrentMediaTime())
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
