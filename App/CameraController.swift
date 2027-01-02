import AVFoundation
import CoreImage
import UIKit

/// La cámara trasera, a 0,5×. La imagen va directa de la cámara a la pantalla, por debajo de la
/// página: nadie la copia ni la dibuja a mano.
final class CameraController: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
    let session = AVCaptureSession()
    let preview: AVCaptureVideoPreviewLayer
    /// Cada imagen, con su hora. Se llama en `frames`.
    var onFrame: ((CVPixelBuffer, CGImagePropertyOrientation, CFTimeInterval) -> Void)?
    var onState: ((String) -> Void)?

    private let queue = DispatchQueue(label: "prime.camera")
    private let frames = DispatchQueue(label: "prime.frames", qos: .userInteractive)
    private let output = AVCaptureVideoDataOutput()
    private let context = CIContext(options: [.cacheIntermediates: false])
    private var device: AVCaptureDevice?
    private var input: AVCaptureDeviceInput?
    private var angle: CGFloat = 0
    /// Aumento de la cámara doble en el que empieza la lente principal.
    private var wideAt: CGFloat = 2
    private var base: CGFloat = 1
    private var zoom: CGFloat = 1
    private var wantsRunning = false
    private let lock = NSLock()
    private var latest: CVPixelBuffer?
    private var counted = 0
    private var dropped = 0
    /// Tamaño y tope de imágenes por segundo de lo que da la cámara, para el diagnóstico.
    private(set) var format = ""
    private var countedAt = CACurrentMediaTime()

    override init() {
        preview = AVCaptureVideoPreviewLayer(session: session)
        preview.videoGravity = .resizeAspectFill
        super.init()
        // El micrófono lo lleva el oído: que la cámara no toque el sonido.
        session.automaticallyConfiguresApplicationAudioSession = false
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(interrupted), name: AVCaptureSession.wasInterruptedNotification, object: session)
        center.addObserver(self, selector: #selector(resumed), name: AVCaptureSession.interruptionEndedNotification, object: session)
        center.addObserver(self, selector: #selector(failed), name: AVCaptureSession.runtimeErrorNotification, object: session)
    }

    private static func bestDevice() -> AVCaptureDevice? {
        // La doble pasa de 0,5× a 1× sin cortar la imagen, y deja usar el flash.
        for type in [AVCaptureDevice.DeviceType.builtInDualWideCamera, .builtInTripleCamera, .builtInUltraWideCamera, .builtInWideAngleCamera] {
            if let found = AVCaptureDevice.default(type, for: .video, position: .back) { return found }
        }
        return nil
    }

    static var hasUltra: Bool {
        [.builtInDualWideCamera, .builtInTripleCamera, .builtInUltraWideCamera].contains(bestDevice()?.deviceType)
    }

    func start(lens: String, fps: Int, answer: @escaping Answer) {
        AVCaptureDevice.requestAccess(for: .video) { granted in
            guard granted else {
                answer(["ok": false, "name": "NotAllowedError", "message": "Sin permiso de cámara"])
                return
            }
            self.queue.async { self.open(lens: lens, fps: fps, answer: answer) }
        }
    }

    private func open(lens: String, fps: Int, answer: Answer) {
        do {
            if device == nil {
                try configure()
                // Con la sesión ya cerrada: si no, el ajuste de fábrica lo pisa.
                if let device { prefer60(device) }
            }
        } catch {
            answer(["ok": false, "name": "NotReadableError", "message": error.localizedDescription])
            return
        }
        guard let device else {
            answer(["ok": false, "name": "NotFoundError", "message": "No hay cámara trasera"])
            return
        }
        base = lens == "wide" ? wideAt : 1
        zoom = 1
        apply { $0.videoZoomFactor = self.limited(self.base) }
        let real = setFps(fps)
        wantsRunning = true
        if !session.isRunning { session.startRunning() }
        guard session.isRunning else {
            answer(["ok": false, "name": "NotReadableError", "message": "La cámara la está usando otra app"])
            return
        }
        let fov = Double(device.isGeometricDistortionCorrectionEnabled ? device.activeFormat.geometricDistortionCorrectedVideoFieldOfView : device.activeFormat.videoFieldOfView)
        let half = tan(fov / 2 * .pi / 180)
        answer([
            "ok": true, "lens": lens, "fps": real, "torch": device.hasTorch,
            "maxZoom": Double(min(8, device.activeFormat.videoMaxZoomFactor / base)),
            "fov": ["ultra": fov, "wide": 2 * atan(half / Double(wideAt)) * 180 / .pi],
        ])
    }

    private func configure() throws {
        guard let found = Self.bestDevice() else { return }
        let input = try AVCaptureDeviceInput(device: found)
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        if session.canSetSessionPreset(.hd1280x720) { session.sessionPreset = .hd1280x720 }
        guard session.canAddInput(input) else { throw NSError(domain: "prime", code: 1, userInfo: [NSLocalizedDescriptionKey: "La cámara no se deja abrir"]) }
        session.addInput(input)
        output.alwaysDiscardsLateVideoFrames = true
        output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange]
        output.setSampleBufferDelegate(self, queue: frames)
        if session.canAddOutput(output) { session.addOutput(output) }
        // La estabilización retrasa la imagen, y en un visor el retraso marea.
        for connection in [output.connection(with: .video), preview.connection].compactMap({ $0 }) where connection.isVideoStabilizationSupported {
            connection.preferredVideoStabilizationMode = .off
        }
        device = found
        self.input = input
        wideAt = CGFloat(found.virtualDeviceSwitchOverVideoZoomFactors.first?.doubleValue ?? 1)
        DispatchQueue.main.async { self.turnPreview() }
    }

    /// El ajuste de fábrica de 720 líneas puede quedarse en 30 por segundo. Se elige uno que llegue
    /// a 60 sin perder campo de visión, y ya no se cambia: pasar de 60 a 30 no mueve la imagen.
    private func prefer60(_ device: AVCaptureDevice) {
        let good = device.formats.filter { one in
            let size = CMVideoFormatDescriptionGetDimensions(one.formatDescription)
            return size.width == 1280 && size.height == 720
                && CMFormatDescriptionGetMediaSubType(one.formatDescription) == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
                && one.videoSupportedFrameRateRanges.contains { $0.maxFrameRate >= 59 && $0.minFrameRate <= 30 }
        }
        if let best = good.max(by: { ($0.videoFieldOfView, -($0.videoSupportedFrameRateRanges.map(\.maxFrameRate).max() ?? 0)) < ($1.videoFieldOfView, -($1.videoSupportedFrameRateRanges.map(\.maxFrameRate).max() ?? 0)) }),
           best.videoFieldOfView >= device.activeFormat.videoFieldOfView - 1, (try? device.lockForConfiguration()) != nil {
            device.activeFormat = best
            device.unlockForConfiguration()
        }
        let now = device.activeFormat
        let size = CMVideoFormatDescriptionGetDimensions(now.formatDescription)
        format = "\(size.width)x\(size.height) hasta \(Int(now.videoSupportedFrameRateRanges.map(\.maxFrameRate).max() ?? 0)), \(Int(now.videoFieldOfView)) grados"
    }

    /// Lo que mide una palma de 9,5 cm a un metro, en alturas de imagen.
    var palmAtOneMeter: Double {
        guard let device else { return 0.064 }
        let one = device.activeFormat
        let fov = Double(device.isGeometricDistortionCorrectionEnabled ? one.geometricDistortionCorrectedVideoFieldOfView : one.videoFieldOfView)
        let size = CMVideoFormatDescriptionGetDimensions(one.formatDescription)
        guard fov > 20, fov < 150, size.width > 0 else { return 0.064 }
        let tall = 2 * tan(fov / 2 * .pi / 180) * Double(size.height) / Double(size.width) / Double(max(1, device.videoZoomFactor))
        return 0.095 / tall
    }

    /// La imagen gira con la pantalla y no con la gravedad: mirando al suelo o al techo la
    /// gravedad engaña, y en un visor la imagen daría la vuelta sola.
    func turn(to screen: UIInterfaceOrientation) {
        let next: CGFloat = switch screen {
        case .landscapeLeft: 180
        case .portrait: 90
        case .portraitUpsideDown: 270
        default: 0
        }
        guard next != angle else { return }
        angle = next
        turnPreview()
    }

    private func turnPreview() {
        if let connection = preview.connection, connection.isVideoRotationAngleSupported(angle) { connection.videoRotationAngle = angle }
    }

    private func apply(_ change: (AVCaptureDevice) -> Void) {
        guard let device, (try? device.lockForConfiguration()) != nil else { return }
        change(device)
        device.unlockForConfiguration()
    }

    private func limited(_ factor: CGFloat) -> CGFloat {
        guard let device else { return factor }
        return min(max(factor, device.minAvailableVideoZoomFactor), min(16, device.maxAvailableVideoZoomFactor))
    }

    @discardableResult
    private func setFps(_ fps: Int) -> Int {
        guard let device else { return fps }
        let top = device.activeFormat.videoSupportedFrameRateRanges.map(\.maxFrameRate).max() ?? 30
        let real = min(Double(fps), top)
        apply {
            $0.activeVideoMinFrameDuration = CMTime(value: 1, timescale: CMTimeScale(real))
            $0.activeVideoMaxFrameDuration = CMTime(value: 1, timescale: CMTimeScale(real))
        }
        return Int(real)
    }

    func setFps(_ fps: Int, answer: @escaping Answer) {
        queue.async { answer(["fps": self.setFps(fps)]) }
    }

    func setZoom(_ value: Double) {
        queue.async {
            self.zoom = CGFloat(value)
            self.apply { $0.ramp(toVideoZoomFactor: self.limited(self.base * self.zoom), withRate: 12) }
        }
    }

    /// Contesta lo que hay de verdad, no lo que se pidió.
    func setTorch(_ on: Bool, answer: @escaping Answer) {
        queue.async {
            guard let device = self.device, device.hasTorch, device.isTorchAvailable || !on else {
                answer(["on": false])
                return
            }
            self.apply { device in
                // A tope calienta mucho y no alumbra el doble.
                if on { try? device.setTorchModeOn(level: 0.7) } else { device.torchMode = .off }
            }
            self.queue.asyncAfter(deadline: .now() + 0.12) { answer(["on": device.isTorchActive]) }
        }
    }

    func stop() {
        queue.async {
            self.wantsRunning = false
            self.apply { if $0.hasTorch { $0.torchMode = .off } }
            if self.session.isRunning { self.session.stopRunning() }
            self.lock.withLock { self.latest = nil }
        }
    }

    /// Suelta la cámara un rato para otro uso, sin darla por apagada.
    func lend(then next: @escaping () -> Void) {
        queue.async {
            self.onState?("interrupted")
            self.apply { if $0.hasTorch { $0.torchMode = .off } }
            if self.session.isRunning { self.session.stopRunning() }
            DispatchQueue.main.async(execute: next)
        }
    }

    func takeBack() {
        queue.async {
            guard self.wantsRunning else { return }
            self.session.startRunning()
            self.onState?(self.session.isRunning ? "resumed" : "ended")
        }
    }

    /// Imágenes por segundo desde la última vez que se preguntó.
    func measuredFps() -> Double {
        let now = CACurrentMediaTime()
        return lock.withLock {
            let fps = Double(counted) / max(0.001, now - countedAt)
            counted = 0
            countedAt = now
            return fps
        }
    }

    /// Imágenes que la cámara tiró porque nadie las recogió a tiempo, desde la última pregunta.
    func lost() -> Int {
        lock.withLock {
            defer { dropped = 0 }
            return dropped
        }
    }

    func captureOutput(_ output: AVCaptureOutput, didDrop sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        lock.withLock { dropped += 1 }
    }

    /// La imagen de ahora mismo, en pequeño, para quien necesite mirarla.
    func snapshot(width: Int, answer: @escaping Answer) {
        frames.async {
            guard let buffer = self.lock.withLock({ self.latest }) else {
                answer([:])
                return
            }
            let image = CIImage(cvPixelBuffer: buffer).oriented(self.orientation)
            let scale = CGFloat(width) / image.extent.width
            let small = image.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
            guard let space = CGColorSpace(name: CGColorSpace.sRGB),
                  let jpeg = self.context.jpegRepresentation(of: small, colorSpace: space, options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.7]) else {
                answer([:])
                return
            }
            answer(["jpeg": jpeg.base64EncodedString()])
        }
    }

    private var orientation: CGImagePropertyOrientation {
        switch Int(angle) {
        case 90: return .right
        case 180: return .down
        case 270: return .left
        default: return .up
        }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard let buffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        feed(buffer, orientation: orientation, at: CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds)
    }

    func feed(_ buffer: CVPixelBuffer, orientation: CGImagePropertyOrientation, at time: CFTimeInterval) {
        lock.withLock {
            latest = buffer
            counted += 1
        }
        onFrame?(buffer, orientation, time)
    }

    @objc private func interrupted() { onState?("interrupted") }

    @objc private func resumed() { onState?("resumed") }

    @objc private func failed(_ note: Notification) {
        queue.async {
            guard self.wantsRunning else { return }
            self.session.startRunning()
            self.onState?(self.session.isRunning ? "resumed" : "ended")
        }
    }
}
