import QuartzCore
import Vision

/// Cuándo se miran las manos y qué cuesta. Las encuentra `HandFinder`, en el chip de Apple.
final class HandTracker {
    /// La lectura, ya escrita en JSON.
    var onHands: ((String) -> Void)?
    var hot = false

    private let finder = HandFinder()
    private let lock = NSLock()
    private var enabled = false
    private var number = 0
    private var seenAt: CFTimeInterval = 0
    private var reads = 0
    private var spent = 0.0
    private(set) var failure: String?

    func set(enabled: Bool) {
        lock.withLock {
            self.enabled = enabled
            seenAt = CACurrentMediaTime()
            finder.forget()
        }
    }

    func set(count: Int) {
        lock.withLock { finder.count = max(1, min(2, count)) }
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
        let sideways = [.left, .right, .leftMirrored, .rightMirrored].contains(orientation)
        let (w, h) = (Double(CVPixelBufferGetWidth(buffer)), Double(CVPixelBufferGetHeight(buffer)))
        var hands: [HandFinder.Hand] = []
        var ended = began
        do {
            let looked: Bool = try lock.withLock {
                guard enabled, !skip(at: began) else { return false }
                hands = try finder.find(VNImageRequestHandler(cvPixelBuffer: buffer, orientation: orientation, options: [:]), ratio: sideways ? h / w : w / h, now: began)
                ended = CACurrentMediaTime()
                if !hands.isEmpty { seenAt = ended }
                reads += 1
                spent += (ended - began) * 1000
                return true
            }
            guard looked else { return }
        } catch {
            failure = error.localizedDescription
            return
        }
        onHands?("{\"age\":\(Self.short((ended - captured) * 1000)),\"ms\":\(Self.short((ended - began) * 1000)),\"hands\":[\(HandFinder.write(hands))]}")
    }

    private static func short(_ value: Double) -> String {
        String(format: "%.1f", locale: Locale(identifier: "en_US_POSIX"), max(0, min(9999, value)))
    }
}
