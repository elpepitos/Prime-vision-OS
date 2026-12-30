import QuartzCore
import Vision

/// Las manos, con el reconocedor de Apple y en el chip que tiene para eso.
final class HandTracker {
    /// Los 21 puntos en el orden que espera la página, el mismo de MediaPipe.
    static let joints: [VNHumanHandPoseObservation.JointName] = [
        .wrist, .thumbCMC, .thumbMP, .thumbIP, .thumbTip,
        .indexMCP, .indexPIP, .indexDIP, .indexTip,
        .middleMCP, .middlePIP, .middleDIP, .middleTip,
        .ringMCP, .ringPIP, .ringDIP, .ringTip,
        .littleMCP, .littlePIP, .littleDIP, .littleTip,
    ]
    /// La lectura, ya escrita en JSON.
    var onHands: ((String) -> Void)?
    var hot = false

    private let request: VNDetectHumanHandPoseRequest
    private let lock = NSLock()
    private var enabled = false
    private var number = 0
    private var seenAt: CFTimeInterval = 0
    private var reads = 0
    private var spent = 0.0
    private(set) var failure: String?

    init() {
        request = VNDetectHumanHandPoseRequest()
        request.maximumHandCount = 2
        #if targetEnvironment(simulator)
        // El simulador no tiene ese chip.
        if let cpu = (try? request.supportedComputeStageDevices)?[.main]?.first(where: { if case .cpu = $0 { return true } else { return false } }) {
            request.setComputeDevice(cpu, for: .main)
        }
        #endif
    }

    func set(enabled: Bool) {
        lock.withLock {
            self.enabled = enabled
            seenAt = CACurrentMediaTime()
        }
    }

    func set(count: Int) {
        lock.withLock { request.maximumHandCount = max(1, min(2, count)) }
    }

    /// Lecturas por segundo y milisegundos de cada una, desde la última vez que se preguntó.
    func measured(over seconds: Double) -> (hz: Double, ms: Double) {
        lock.withLock {
            defer { reads = 0; spent = 0 }
            return (Double(reads) / max(0.001, seconds), reads == 0 ? 0 : spent / Double(reads))
        }
    }

    /// Con una mano a la vista, todas las imágenes. Sin ninguna, una de cada tres, y luego de cada seis.
    private func skip(at now: CFTimeInterval) -> Bool {
        number += 1
        let away = now - seenAt
        let every = away < 1.5 ? (hot ? 2 : 1) : away < 20 ? 3 : 6
        return number % every != 0
    }

    func process(_ buffer: CVPixelBuffer, orientation: CGImagePropertyOrientation, captured: CFTimeInterval) {
        let began = CACurrentMediaTime()
        guard lock.withLock({ enabled && !skip(at: began) }) else { return }
        do {
            try VNImageRequestHandler(cvPixelBuffer: buffer, orientation: orientation, options: [:]).perform([request])
        } catch {
            failure = error.localizedDescription
            return
        }
        let ended = CACurrentMediaTime()
        let hands = request.results ?? []
        lock.withLock {
            if !hands.isEmpty { seenAt = ended }
            reads += 1
            spent += (ended - began) * 1000
        }
        let list = hands.compactMap(Self.write).joined(separator: ",")
        onHands?("{\"age\":\(Self.short((ended - captured) * 1000)),\"ms\":\(Self.short((ended - began) * 1000)),\"hands\":[\(list)]}")
    }

    private static func short(_ value: Double) -> String {
        String(format: "%.1f", locale: Locale(identifier: "en_US_POSIX"), max(0, min(9999, value)))
    }

    static func write(_ hand: VNHumanHandPoseObservation) -> String? {
        guard let points = try? hand.recognizedPoints(.all), let wrist = points[.wrist], let index = points[.indexMCP], wrist.confidence > 0.05 || index.confidence > 0.05 else { return nil }
        var out = ""
        out.reserveCapacity(600)
        for (i, joint) in joints.enumerated() {
            let point = points[joint]
            // Vision cuenta la altura desde abajo; la página, desde arriba.
            let (x, y, c) = (point.map { Double($0.location.x) } ?? 0, point.map { 1 - Double($0.location.y) } ?? 0, Double(point?.confidence ?? 0))
            out += (i == 0 ? "" : ",") + String(format: "%.4f,%.4f,%.2f", locale: Locale(identifier: "en_US_POSIX"), x, y, c)
        }
        return "{\"s\":\"\(hand.chirality == .left ? "l" : "r")\",\"c\":\(String(format: "%.2f", locale: Locale(identifier: "en_US_POSIX"), hand.confidence)),\"p\":[\(out)]}"
    }
}
