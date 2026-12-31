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
    /// Lo que tarda una lectura, en milisegundos y suavizado.
    private var usual = 12.0
    private var tooSlow = false
    private var last: (hands: [HandFinder.Hand], at: CFTimeInterval) = ([], 0)
    private var before: (hands: [HandFinder.Hand], at: CFTimeInterval) = ([], 0)
    private(set) var failure: String?
    /// Ensayo: lo que Vision vio en cada imagen, medido en el Mac. El simulador no sabe ver manos.
    var rehearsed: ((CVPixelBuffer) -> [HandFinder.Hand])?

    /// Hay una mano a la vista: la imagen espera a saber dónde está.
    var following: Bool { lock.withLock { enabled && CACurrentMediaTime() - seenAt < 0.5 && !last.hands.isEmpty } }
    /// Tan despacio que esperar dejaría la imagen a saltos. No debería pasar en un iPhone 13.
    var slow: Bool { lock.withLock { tooSlow } }

    func set(enabled: Bool) {
        lock.withLock {
            self.enabled = enabled
            seenAt = CACurrentMediaTime()
            last = ([], 0)
            before = ([], 0)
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

    /// Dónde estarán las manos en una imagen que no se ha mirado, según iban.
    func guess(at time: CFTimeInterval) -> [HandFinder.Hand] {
        lock.withLock {
            guard time - last.at < 0.25 else { return [] }
            let step = last.at - before.at
            guard step > 0.005, step < 0.2 else { return last.hands }
            let ahead = min(1.5, (time - last.at) / step)
            return last.hands.map { hand in
                guard let old = before.hands.first(where: { $0.id == hand.id }) else { return hand }
                // Se mueve la mano entera: la velocidad de cada dedo por separado es puro ruido.
                let palm = [0, 5, 17]
                let dx = palm.reduce(0) { $0 + hand.points[$1].x - old.points[$1].x } / 3 * ahead
                let dy = palm.reduce(0) { $0 + hand.points[$1].y - old.points[$1].y } / 3 * ahead
                var next = hand
                next.points = hand.points.map { HandFinder.Point(x: $0.x + dx, y: $0.y + dy, sure: $0.sure) }
                return next
            }
        }
    }

    /// Mira una imagen. Devuelve las manos de esa misma imagen, o nada si esta no tocaba.
    /// - Parameter held: la imagen no se ha enseñado todavía, está esperando a esto.
    @discardableResult
    func look(_ buffer: CVPixelBuffer, orientation: CGImagePropertyOrientation, captured: CFTimeInterval, held: Bool) -> [HandFinder.Hand]? {
        let began = CACurrentMediaTime()
        let sideways = [.left, .right, .leftMirrored, .rightMirrored].contains(orientation)
        let (w, h) = (Double(CVPixelBufferGetWidth(buffer)), Double(CVPixelBufferGetHeight(buffer)))
        var hands: [HandFinder.Hand] = []
        var ended = began
        do {
            let looked: Bool = try lock.withLock {
                guard enabled, !skip(at: began) else { return false }
                if let rehearsed {
                    Thread.sleep(forTimeInterval: 0.014)
                    hands = rehearsed(buffer)
                } else {
                    hands = try finder.find(VNImageRequestHandler(cvPixelBuffer: buffer, orientation: orientation, options: [:]), ratio: sideways ? h / w : w / h, now: began)
                }
                ended = CACurrentMediaTime()
                if !hands.isEmpty { seenAt = ended }
                before = last
                last = (hands, captured)
                let ms = (ended - began) * 1000
                reads += 1
                spent += ms
                usual += (ms - usual) * 0.12
                tooSlow = tooSlow ? usual > 32 : usual > 45
                return true
            }
            guard looked else { return nil }
        } catch {
            failure = error.localizedDescription
            return nil
        }
        // `late`: cuánto hace que se ve esa imagen. Si estaba esperando, sale ahora mismo.
        let late = held ? 0 : (ended - began) * 1000
        onHands?("{\"age\":\(Self.short((ended - captured) * 1000)),\"late\":\(Self.short(late)),\"ms\":\(Self.short((ended - began) * 1000)),\"hands\":[\(HandFinder.write(hands))]}")
        return hands
    }

    private static func short(_ value: Double) -> String {
        String(format: "%.1f", locale: Locale(identifier: "en_US_POSIX"), max(0, min(9999, value)))
    }
}
