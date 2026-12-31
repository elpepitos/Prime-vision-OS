import AVFoundation
import UIKit
import Vision

/// Prueba de los ojos. Enciende a la vez la cámara de la habitación y la de los ojos, con el
/// teléfono ya puesto en las gafas, y hace seis fotos mientras se mira a puntos conocidos.
///
/// Es lo que hace falta saber antes de apuntar con los ojos: si el iPhone aguanta las dos cámaras,
/// si los ojos caben en la imagen y si hay luz. Las fotos solo salen del teléfono si la persona
/// las comparte.
final class EyeProbe: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
    static var possible: Bool { AVCaptureMultiCamSession.isMultiCamSupported }

    private struct Shot {
        let name: String
        let at: CGPoint
        let light: CGFloat
    }

    private struct Look {
        let name: String
        let picture: UIImage
        let light: Double
        let face: Bool
        let eyes: Int
        let ms: Double
    }

    private static let shots = [
        Shot(name: "centro", at: CGPoint(x: 0.5, y: 0.5), light: 0.2),
        Shot(name: "izquierda", at: CGPoint(x: 0.14, y: 0.5), light: 0.2),
        Shot(name: "derecha", at: CGPoint(x: 0.86, y: 0.5), light: 0.2),
        Shot(name: "arriba", at: CGPoint(x: 0.5, y: 0.14), light: 0.2),
        Shot(name: "abajo", at: CGPoint(x: 0.5, y: 0.86), light: 0.2),
        Shot(name: "centro con luz", at: CGPoint(x: 0.5, y: 0.5), light: 0.95),
    ]

    private let queue = DispatchQueue(label: "prime.ojos")
    private let frames = DispatchQueue(label: "prime.ojos.imagenes", qos: .userInitiated)
    private let context = CIContext()
    private let eyeOutput = AVCaptureVideoDataOutput()
    private let roomOutput = AVCaptureVideoDataOutput()
    private var session: AVCaptureMultiCamSession?
    private var latest: CVPixelBuffer?
    private var counts = (eyes: 0, room: 0)
    private var startedAt = CACurrentMediaTime()
    private var looks: [Look] = []
    private var facts: Payload = [:]
    private var answer: Answer?
    private weak var host: UIViewController?
    private let cover = UIView()
    private let words = UILabel()
    private let dot = UIView()
    private var done: (() -> Void)?

    // MARK: - Empezar

    func run(from host: UIViewController, whenDone done: @escaping () -> Void, answer: @escaping Answer) {
        guard self.answer == nil else { return answer(["ok": false, "message": "Ya hay una prueba en marcha"]) }
        (self.host, self.done, self.answer) = (host, done, answer)
        (looks, facts) = ([], [:])
        let upsideDown = host.view.window?.windowScene?.interfaceOrientation == .landscapeRight
        layCover(on: host.view)
        AVCaptureDevice.requestAccess(for: .video) { granted in
            guard granted else { return self.finish(error: "Sin permiso de cámara") }
            self.queue.async {
                do {
                    try self.open(turned: upsideDown)
                    DispatchQueue.main.async { self.count(from: 15) }
                } catch {
                    self.finish(error: error.localizedDescription)
                }
            }
        }
    }

    private func trouble(_ text: String) -> NSError { NSError(domain: "prime", code: 2, userInfo: [NSLocalizedDescriptionKey: text]) }

    private func open(turned: Bool) throws {
        guard Self.possible else { throw trouble("Este iPhone no puede usar dos cámaras a la vez") }
        guard let eyes = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front),
              let room = AVCaptureDevice.default(.builtInUltraWideCamera, for: .video, position: .back) ?? AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) else {
            throw trouble("Falta una de las dos cámaras")
        }
        let session = AVCaptureMultiCamSession()
        session.automaticallyConfiguresApplicationAudioSession = false
        session.beginConfiguration()
        for (device, output, angle) in [(room, roomOutput, CGFloat(0)), (eyes, eyeOutput, turned ? 180 : 0)] {
            let input = try AVCaptureDeviceInput(device: device)
            guard session.canAddInput(input) else { throw trouble("El sistema no deja abrir las dos cámaras juntas") }
            session.addInputWithNoConnections(input)
            output.alwaysDiscardsLateVideoFrames = true
            output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange]
            output.setSampleBufferDelegate(self, queue: frames)
            guard session.canAddOutput(output), let port = input.ports(for: .video, sourceDeviceType: device.deviceType, sourceDevicePosition: device.position).first else { throw trouble("El sistema no da la imagen de las dos cámaras") }
            session.addOutputWithNoConnections(output)
            let connection = AVCaptureConnection(inputPorts: [port], output: output)
            guard session.canAddConnection(connection) else { throw trouble("El sistema no da la imagen de las dos cámaras") }
            session.addConnection(connection)
            if connection.isVideoRotationAngleSupported(angle) { connection.videoRotationAngle = angle }
            // La más pequeña de 720 líneas que admita dos cámaras: más no hace falta y calienta.
            let good = device.formats.filter { $0.isMultiCamSupported && CMVideoFormatDescriptionGetDimensions($0.formatDescription).height == 720 }
            if let format = good.first(where: { $0.videoSupportedFrameRateRanges.contains { $0.maxFrameRate >= 30 } }) {
                try device.lockForConfiguration()
                device.activeFormat = format
                device.activeVideoMinFrameDuration = CMTime(value: 1, timescale: 30)
                device.activeVideoMaxFrameDuration = CMTime(value: 1, timescale: 30)
                device.unlockForConfiguration()
            }
        }
        session.commitConfiguration()
        facts["cost"] = Double(session.hardwareCost)
        facts["pressure"] = Double(session.systemPressureCost)
        facts["fov"] = Double(eyes.activeFormat.videoFieldOfView)
        guard session.hardwareCost <= 1 else { throw trouble("Las dos cámaras juntas piden más de lo que da el iPhone (\(session.hardwareCost))") }
        self.session = session
        session.startRunning()
        guard session.isRunning else { throw trouble("Las dos cámaras no han arrancado") }
    }

    // MARK: - Los seis puntos

    private func layCover(on view: UIView) {
        cover.frame = view.bounds
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.backgroundColor = .black
        cover.subviews.forEach { $0.removeFromSuperview() }
        words.frame = view.bounds.insetBy(dx: 90, dy: 30)
        words.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        (words.numberOfLines, words.textAlignment, words.textColor) = (0, .center, .white)
        words.font = .systemFont(ofSize: 26, weight: .semibold)
        words.text = "Encendiendo las dos cámaras…"
        dot.bounds = CGRect(x: 0, y: 0, width: 26, height: 26)
        dot.layer.cornerRadius = 13
        dot.backgroundColor = UIColor(red: 0.37, green: 0.84, blue: 1, alpha: 1)
        dot.isHidden = true
        cover.addSubview(words)
        cover.addSubview(dot)
        view.addSubview(cover)
    }

    private func count(from seconds: Int) {
        guard answer != nil else { return }
        guard seconds > 0 else { return shoot(0) }
        words.text = "Pon el teléfono en las gafas.\nMira cada punto sin mover la cabeza.\n\n\(seconds)"
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.count(from: seconds - 1) }
    }

    private func shoot(_ index: Int) {
        guard index < Self.shots.count else {
            frames.async {
                let seconds = max(0.1, CACurrentMediaTime() - self.startedAt)
                self.facts["eyesFps"] = (Double(self.counts.eyes) / seconds).rounded()
                self.facts["roomFps"] = (Double(self.counts.room) / seconds).rounded()
                self.queue.async {
                    self.session?.stopRunning()
                    self.session = nil
                    DispatchQueue.main.async { self.showResult() }
                }
            }
            return
        }
        let shot = Self.shots[index]
        words.text = ""
        cover.backgroundColor = UIColor(white: shot.light, alpha: 1)
        dot.isHidden = false
        dot.center = CGPoint(x: cover.bounds.width * shot.at.x, y: cover.bounds.height * shot.at.y)
        if index == 0 { frames.async { (self.counts, self.startedAt) = ((0, 0), CACurrentMediaTime()) } }
        // El ojo llega enseguida; la cámara tarda algo más en ajustarse a la luz.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) {
            self.frames.async {
                if let buffer = self.latest, let look = self.study(buffer, name: shot.name) { self.looks.append(look) }
                DispatchQueue.main.async { self.shoot(index + 1) }
            }
        }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard let buffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        if output === eyeOutput {
            latest = buffer
            counts.eyes += 1
        } else {
            counts.room += 1
        }
    }

    private func study(_ buffer: CVPixelBuffer, name: String) -> Look? {
        let from = CACurrentMediaTime()
        let request = VNDetectFaceLandmarksRequest()
        try? VNImageRequestHandler(cvPixelBuffer: buffer, orientation: .up).perform([request])
        let ms = (CACurrentMediaTime() - from) * 1000
        let marks = request.results?.first?.landmarks
        let image = CIImage(cvPixelBuffer: buffer)
        guard let made = context.createCGImage(image, from: image.extent) else { return nil }
        return Look(name: name, picture: UIImage(cgImage: made), light: Self.brightness(buffer), face: request.results?.isEmpty == false, eyes: [marks?.leftPupil, marks?.rightPupil].compactMap { $0 }.count, ms: ms)
    }

    /// Luz media de la imagen, de 0 a 1.
    static func brightness(_ buffer: CVPixelBuffer) -> Double {
        CVPixelBufferLockBaseAddress(buffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddressOfPlane(buffer, 0)?.assumingMemoryBound(to: UInt8.self) else { return 0 }
        let (width, height, row) = (CVPixelBufferGetWidthOfPlane(buffer, 0), CVPixelBufferGetHeightOfPlane(buffer, 0), CVPixelBufferGetBytesPerRowOfPlane(buffer, 0))
        var (sum, count) = (0, 0)
        for y in stride(from: 0, to: height, by: 16) {
            for x in stride(from: 0, to: width, by: 16) { (sum, count) = (sum + Int(base[y * row + x]), count + 1) }
        }
        return Double(sum) / Double(max(1, count)) / 255
    }

    // MARK: - El resultado

    /// Las seis fotos en una, con lo medido debajo de cada una.
    private func sheet() -> UIImage {
        let cell = CGSize(width: 640, height: 404)
        let head: CGFloat = 56
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: cell.width * 3, height: cell.height * 2 + head), format: format).image { _ in
            UIColor.black.setFill()
            UIRectFill(CGRect(x: 0, y: 0, width: cell.width * 3, height: cell.height * 2 + head))
            let style: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 24, weight: .semibold), .foregroundColor: UIColor.white]
            let number = { (key: String) in String(format: "%.2f", self.facts[key] as? Double ?? 0) }
            ("\(PhoneState.model), iOS \(UIDevice.current.systemVersion). Ojos \(number("eyesFps")) fps, habitación \(number("roomFps")) fps, coste \(number("cost")), esfuerzo \(number("pressure"))" as NSString).draw(at: CGPoint(x: 14, y: 12), withAttributes: style)
            for (n, look) in looks.enumerated() {
                let at = CGPoint(x: CGFloat(n % 3) * cell.width, y: head + CGFloat(n / 3) * cell.height)
                look.picture.draw(in: CGRect(origin: at, size: CGSize(width: cell.width - 4, height: 358)))
                ("\(look.name): cara \(look.face ? "sí" : "no"), pupilas \(look.eyes), luz \(String(format: "%.2f", look.light)), \(Int(look.ms)) ms" as NSString).draw(at: CGPoint(x: at.x + 10, y: at.y + 364), withAttributes: style)
            }
        }
    }

    private func showResult() {
        guard let host else { return finish(error: "Prueba interrumpida") }
        dot.isHidden = true
        cover.backgroundColor = .black
        words.text = ""
        let picture = sheet()
        let view = UIImageView(image: picture)
        view.contentMode = .scaleAspectFit
        let note = UILabel()
        (note.text, note.textColor, note.numberOfLines, note.textAlignment) = ("Esto es lo que ve la cámara de los ojos. La imagen solo está en tu teléfono: sale de aquí si la compartes tú.", .white, 0, .center)
        note.font = .systemFont(ofSize: 14)
        let share = Self.button("Compartir") { [weak host] button in
            let sheet = UIActivityViewController(activityItems: [picture], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = button
            host?.present(sheet, animated: true)
        }
        let back = Self.button("Volver a las gafas") { [weak self] _ in self?.finish(error: nil) }
        let buttons = UIStackView(arrangedSubviews: [share, back])
        buttons.spacing = 14
        let column = UIStackView(arrangedSubviews: [view, note, buttons])
        (column.axis, column.spacing, column.alignment) = (.vertical, 10, .center)
        column.translatesAutoresizingMaskIntoConstraints = false
        cover.addSubview(column)
        NSLayoutConstraint.activate([
            column.leadingAnchor.constraint(equalTo: cover.safeAreaLayoutGuide.leadingAnchor, constant: 10),
            column.trailingAnchor.constraint(equalTo: cover.safeAreaLayoutGuide.trailingAnchor, constant: -10),
            column.topAnchor.constraint(equalTo: cover.topAnchor, constant: 14),
            column.bottomAnchor.constraint(equalTo: cover.safeAreaLayoutGuide.bottomAnchor, constant: -8),
            view.widthAnchor.constraint(equalTo: column.widthAnchor),
        ])
        view.setContentHuggingPriority(.defaultLow, for: .vertical)
        view.setContentCompressionResistancePriority(.defaultLow, for: .vertical)
        host.view.bringSubviewToFront(cover)
    }

    private static func button(_ title: String, _ run: @escaping (UIView) -> Void) -> UIButton {
        var look = UIButton.Configuration.filled()
        look.title = title
        look.cornerStyle = .capsule
        look.baseBackgroundColor = .white
        look.baseForegroundColor = .black
        look.contentInsets = NSDirectionalEdgeInsets(top: 12, leading: 24, bottom: 12, trailing: 24)
        return UIButton(configuration: look, primaryAction: UIAction { action in (action.sender as? UIView).map(run) })
    }

    private func finish(error: String?) {
        DispatchQueue.main.async {
            guard let answer = self.answer else { return }
            self.answer = nil
            self.queue.async {
                self.session?.stopRunning()
                self.session = nil
                DispatchQueue.main.async {
                    self.cover.removeFromSuperview()
                    self.done?()
                    self.done = nil
                }
            }
            var result = self.facts
            result["ok"] = error == nil
            result["message"] = error ?? ""
            result["shots"] = self.looks.map { ["name": $0.name, "light": ($0.light * 100).rounded() / 100, "face": $0.face, "pupils": $0.eyes, "ms": $0.ms.rounded()] as Payload }
            self.looks = []
            self.latest = nil
            answer(result)
        }
    }
}
