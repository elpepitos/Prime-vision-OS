import QuartzCore
import Vision

/// Cuándo se miran las manos y qué cuesta. Las encuentra `HandFinder`, en el chip de Apple.
final class HandTracker {
    /// La lectura, ya escrita en JSON.
    var onHands: ((String) -> Void)?
    var hot = false

    private struct Reading {
        var hands: [HandFinder.Hand] = []
        var at: CFTimeInterval = 0
    }

    private let finder = HandFinder()
    /// Protege lo que se lee desde fuera. `finder` solo lo toca quien mira.
    private let lock = NSLock()
    private let using = NSLock()
    private var enabled = false
    private var count = 2
    private var onlyMine = true
    /// Lo que mide una palma a un metro, en alturas de imagen, con la cámara y el zoom de ahora.
    var meter: (() -> Double)?
    private var seenAt: CFTimeInterval = 0
    private var askedAt: CFTimeInterval = 0
    private var reads = 0
    private var spent = 0.0
    /// Lo que tarda una lectura, en milisegundos y suavizado.
    private var usual = 14.0
    private var last = Reading()
    private var before = Reading()
    private var checked = (drift: 0.0, crop: true)
    private(set) var failure: String?
    /// Ensayo: lo que Vision vio en cada imagen, medido en el Mac. El simulador no sabe ver manos.
    var rehearsed: ((CVPixelBuffer) -> [HandFinder.Hand])?

    /// Hay una mano a la vista: la imagen espera a saber dónde está.
    var following: Bool { lock.withLock { enabled && CACurrentMediaTime() - seenAt < 0.5 && !last.hands.isEmpty } }

    /// Lo que viene tardando una lectura, en milisegundos.
    var usualMs: Double { lock.withLock { usual } }

    /// Lo que se apartan los dos caminos de mirar la mano, en palmas, y si se usa el recorte.
    var check: (drift: Double, crop: Bool) { lock.withLock { checked } }

    func set(enabled: Bool) {
        lock.withLock {
            self.enabled = enabled
            seenAt = CACurrentMediaTime()
            (last, before) = (Reading(), Reading())
        }
        using.withLock { finder.forget() }
    }

    func set(count: Int) {
        lock.withLock { self.count = max(1, min(2, count)) }
    }

    /// Solo las manos de quien lleva las gafas, o las de cualquiera.
    func set(onlyMine: Bool) {
        lock.withLock { self.onlyMine = onlyMine }
    }

    /// Lecturas por segundo y milisegundos de cada una, desde la última vez que se preguntó.
    func measured(over seconds: Double) -> (hz: Double, ms: Double) {
        lock.withLock {
            defer { reads = 0; spent = 0 }
            return (Double(reads) / max(0.001, seconds), reads == 0 ? 0 : spent / Double(reads))
        }
    }

    /// ¿Toca mirar esta imagen? Con una mano a la vista, treinta por segundo. Sin ninguna, diez, y
    /// al rato cinco: buscar donde no hay nada es lo que más calienta.
    func due(_ time: CFTimeInterval) -> Bool {
        lock.withLock {
            guard enabled else { return false }
            let away = CACurrentMediaTime() - seenAt
            let every = away < 1.5 ? (hot ? 1.0 / 20 : 1.0 / 30) : away < 20 ? 0.1 : 0.2
            // Un margen: las imágenes no llegan exactamente a tiempo.
            guard time - askedAt > every - 0.006 || time < askedAt else { return false }
            askedAt = time
            return true
        }
    }

    /// Dónde están las manos en la imagen de ese instante.
    ///
    /// Entre dos lecturas, a mitad de camino. Pasada la última, siguiendo como iba la palma.
    func hands(at time: CFTimeInterval) -> [HandFinder.Hand] {
        let (last, before) = lock.withLock { (self.last, self.before) }
        guard abs(time - last.at) > 0.001 else { return last.hands }
        guard time - last.at < 0.2, last.at - time < 0.2 else { return [] }
        let step = last.at - before.at
        guard step > 0.005, step < 0.2 else { return last.hands }
        let ahead = (time - last.at) / step
        return last.hands.map { hand in
            guard let old = before.hands.first(where: { $0.id == hand.id }) else { return hand }
            var next = hand
            if ahead <= 0 {
                let back = max(-1, ahead)
                next.points = zip(hand.points, old.points).map { now, was in
                    // Un dedo que no se vio en la otra lectura no tiene de dónde venir.
                    was.sure < 0.05 || now.sure < 0.05 ? now : HandFinder.Point(x: now.x + (now.x - was.x) * back, y: now.y + (now.y - was.y) * back, sure: now.sure)
                }
                return next
            }
            // Hacia delante se mueve la mano entera: la velocidad de cada dedo por separado es ruido.
            let palm = [0, 5, 17], much = min(1.2, ahead)
            let dx = palm.reduce(0) { $0 + hand.points[$1].x - old.points[$1].x } / 3 * much
            let dy = palm.reduce(0) { $0 + hand.points[$1].y - old.points[$1].y } / 3 * much
            next.points = hand.points.map { HandFinder.Point(x: $0.x + dx, y: $0.y + dy, sure: $0.sure) }
            return next
        }
    }

    /// Mira una imagen y se queda con lo que vea.
    /// - Parameter captured: cuándo se tomó.
    func look(_ buffer: CVPixelBuffer, orientation: CGImagePropertyOrientation, captured: CFTimeInterval) {
        let began = CACurrentMediaTime()
        var hands: [HandFinder.Hand] = []
        do {
            try using.withLock {
                if let rehearsed {
                    Thread.sleep(forTimeInterval: 0.014)
                    hands = rehearsed(buffer)
                } else {
                    (finder.count, finder.onlyMine) = lock.withLock { (count, onlyMine) }
                    if let meter { finder.meter = meter() }
                    hands = try finder.find(Picture(buffer: buffer, orientation: orientation), now: began)
                }
            }
        } catch {
            failure = error.localizedDescription
            return
        }
        let ended = CACurrentMediaTime()
        let ms = (ended - began) * 1000
        let late: Double? = lock.withLock {
            guard enabled else { return nil }
            if !hands.isEmpty { seenAt = ended }
            before = last
            last = Reading(hands: hands, at: captured)
            checked = (finder.drift, finder.trusted)
            reads += 1
            spent += ms
            usual += (ms - usual) * 0.1
            // La página dibuja encima de lo que se ve ahora, no de lo que se acaba de tomar.
            return hands.isEmpty ? ms : 0
        }
        guard let late else { return }
        onHands?("{\"age\":\(Self.short((ended - captured) * 1000)),\"late\":\(Self.short(late)),\"ms\":\(Self.short(ms)),\"hands\":[\(HandFinder.write(hands))]}")
    }

    private static func short(_ value: Double) -> String {
        String(format: "%.1f", locale: Locale(identifier: "en_US_POSIX"), max(0, min(9999, value)))
    }
}
