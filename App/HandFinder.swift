import Foundation
import Vision

/// Encuentra las manos en una imagen y no las suelta.
///
/// Mirando la imagen entera, el reconocedor pierde la mano justo cuando se cierra para
/// pellizcar: con las imágenes de prueba, 57 de 411. Mirando solo alrededor de donde estaba,
/// ninguna. Así que la imagen entera se usa para encontrar y el recorte, para seguir.
final class HandFinder {
    struct Point {
        var x = 0.0
        var y = 0.0
        var sure = 0.0
    }

    struct Hand {
        /// Los 21 puntos, sobre la imagen entera y contando la altura desde arriba.
        var points: [Point]
        var confidence: Double
        var left: Bool
        /// La misma mano conserva su número mientras no se pierda.
        var id = 0

        /// Solo cuentan los puntos que de verdad ve.
        var box: CGRect {
            let seen = points.filter { $0.sure > 0.2 }
            let list = seen.count > 4 ? seen : points
            let (xs, ys) = (list.map(\.x), list.map(\.y))
            return CGRect(x: xs.min()!, y: ys.min()!, width: xs.max()! - xs.min()!, height: ys.max()! - ys.min()!)
        }

        /// Lo bien que se ve, de 0 a 1.
        var clear: Double { points.map(\.sure).reduce(0, +) / Double(points.count) }

        /// El centro de la palma y lo que mide, en alturas de imagen.
        func palm(_ ratio: Double) -> (x: Double, y: Double, size: Double) {
            let base = [0, 5, 17].map { points[$0] }
            func far(_ a: Int, _ b: Int) -> Double { hypot((points[a].x - points[b].x) * ratio, points[a].y - points[b].y) }
            return (base.map(\.x).reduce(0, +) / 3 * ratio, base.map(\.y).reduce(0, +) / 3, max(0.02, far(0, 9), far(5, 17) * 1.25))
        }
    }

    private struct Track {
        var hand: Hand
        var move = CGVector.zero
        var missed = 0
        /// Lecturas en las que se ha visto. Hasta tener unas cuantas no se enseña.
        var seen = 1
        /// Lecturas seguidas sin parecer de quien lleva las gafas.
        var strange = 0
        var shown = false
    }

    /// Una sombra o un trozo de brazo engañan una imagen suelta, no varias seguidas.
    private static let sureAfter = 2
    /// Con una mano ya a la vista, a la segunda se le pide más: casi siempre es la primera otra vez.
    private static let secondAfter = 5
    private static let sameSideAfter = 14
    private static let clearEnough = 0.3

    /// Los 21 puntos en el orden que espera la página, el mismo de MediaPipe.
    static let joints: [VNHumanHandPoseObservation.JointName] = [
        .wrist, .thumbCMC, .thumbMP, .thumbIP, .thumbTip,
        .indexMCP, .indexPIP, .indexDIP, .indexTip,
        .middleMCP, .middlePIP, .middleDIP, .middleTip,
        .ringMCP, .ringPIP, .ringDIP, .ringTip,
        .littleMCP, .littlePIP, .littleDIP, .littleTip,
    ]
    /// Mientras sigue una mano, cada cuánto busca la otra en la imagen entera.
    private static let lookAround = 0.4
    private static let all = CGRect(x: 0, y: 0, width: 1, height: 1)

    var count = 2
    /// Solo las manos de quien lleva las gafas. Ver `mine`.
    var onlyMine = true
    /// Lo que mide, en alturas de imagen, una palma a un metro. Cambia con la cámara y el zoom.
    var meter = 0.064
    /// Enseñar una mano a la primera. Solo para medir.
    var quick = false
    private var tracks: [Track] = []
    private var born = 0
    private var lookedAt = -10.0
    private let whole = VNDetectHumanHandPoseRequest()
    private let crops = [VNDetectHumanHandPoseRequest(), VNDetectHumanHandPoseRequest()]
    private let cutter = Cutter()
    /// Lo que se apartan los puntos del recorte de los de la imagen entera, en palmas. Cuando se
    /// miran las dos en la misma imagen se comparan: si no coinciden, el recorte no es de fiar.
    private(set) var drift = 0.0
    private var compared = 0
    var trusted: Bool { compared < 4 || drift < 0.14 }

    init() {
        for request in [whole] + crops {
            // En la imagen entera se buscan de más: si no, las de otra persona ocupan el sitio.
            request.maximumHandCount = request === whole ? 4 : 2
            #if targetEnvironment(simulator)
            // El simulador no tiene el chip de las redes.
            if let cpu = (try? request.supportedComputeStageDevices)?[.main]?.first(where: { if case .cpu = $0 { return true } else { return false } }) {
                request.setComputeDevice(cpu, for: .main)
            }
            #endif
        }
    }

    func forget() {
        tracks = []
        lookedAt = -10
    }

    /// - Parameter now: segundos, con cualquier origen.
    func find(_ picture: Picture, now: Double) throws -> [Hand] {
        let ratio = picture.ratio
        var found: [Hand] = []
        var cut = false
        if !tracks.isEmpty, trusted {
            for (slot, (track, request)) in zip(tracks, crops).enumerated() {
                guard let (handler, region) = picture.part(Self.around(track, ratio: ratio), in: cutter, slot: slot) else { continue }
                try handler.perform([request])
                let seen = (request.results ?? []).compactMap { Self.read($0, in: region) }
                // Dedos pegados al borde del recorte: la mano se ha abierto o ha corrido más que él,
                // y lo que queda fuera se inventa dentro. Hay que mirar la imagen entera.
                cut = cut || seen.contains { Self.touches($0, region) }
                found += seen
            }
        }
        let lost = Self.unique(found, ratio: ratio).count < tracks.count
        // De vez en cuando también con todo en orden: es cuando se comprueba que el recorte acierta.
        if tracks.isEmpty || lost || cut || now - lookedAt > (tracks.count < count ? Self.lookAround : 3) {
            lookedAt = now
            try picture.whole().perform([whole])
            let all = (whole.results ?? []).compactMap { Self.read($0, in: Self.all) }
            if !cut { compare(found, with: all, ratio: ratio) }
            found = cut && !all.isEmpty ? all : found + all
        }
        follow(Self.unique(found, ratio: ratio), ratio: ratio)
        return tracks.filter { $0.missed == 0 && $0.shown }.map(\.hand)
    }

    /// ¿Es de quien lleva las gafas? No se reconoce a nadie: se mira dónde puede estar una mano propia.
    ///
    /// - El brazo no da más de sí: a más de 85 cm de los ojos, una palma es de otra persona, o está
    ///   en una pantalla o en una foto.
    /// - El brazo sale de abajo o de un lado. Una mano que cuelga con los dedos hacia abajo viene de
    ///   enfrente.
    /// - Las dos propias andan a distancias parecidas: una mucho más pequeña que la otra no lo es.
    ///
    /// El lado (izquierda o derecha) no sirve: el reconocedor lo confunde en una de cada tres.
    /// - Parameter known: ya se seguía. Se le perdona más, para no soltarla al estirar el brazo.
    private func mine(_ hand: Hand, known: Bool, beside other: Hand?, ratio: Double) -> Bool {
        guard onlyMine else { return true }
        let size = hand.palm(ratio).size
        let rise = (hand.points[0].y - hand.points[9].y) / size
        guard size > meter / (known ? 1.1 : 0.85), size < meter / 0.06, rise > (known ? -0.85 : -0.5) else { return false }
        guard let other else { return true }
        return size > other.palm(ratio).size * (known ? 0.3 : 0.4)
    }

    /// La misma mano, por los dos caminos y en la misma imagen: tiene que caer en el mismo sitio.
    private func compare(_ near: [Hand], with all: [Hand], ratio: Double) {
        for hand in near {
            guard let other = all.first(where: { $0.left == hand.left && Self.same($0, hand, ratio: ratio) }) else { continue }
            let size = other.palm(ratio).size
            let gaps = (0..<21).filter { hand.points[$0].sure > 0.4 && other.points[$0].sure > 0.4 }.map { hypot((hand.points[$0].x - other.points[$0].x) * ratio, hand.points[$0].y - other.points[$0].y) / size }.sorted()
            guard gaps.count > 8 else { continue }
            compared += 1
            drift += (gaps[gaps.count / 2] - drift) * (compared < 4 ? 1 / Double(compared) : 0.15)
        }
    }

    /// Alguna yema a menos del 4 % del borde del recorte, si ese borde no es el de la imagen.
    private static func touches(_ hand: Hand, _ region: CGRect) -> Bool {
        let (x, y) = (region.width * 0.04, region.height * 0.04)
        return [4, 8, 12, 16, 20].contains { i in
            let p = hand.points[i]
            guard p.sure > 0.1, region.insetBy(dx: -x, dy: -y).contains(CGPoint(x: p.x, y: p.y)) else { return false }
            return (region.minX > 0.001 && p.x < region.minX + x) || (region.maxX < 0.999 && p.x > region.maxX - x)
                || (region.minY > 0.001 && p.y < region.minY + y) || (region.maxY < 0.999 && p.y > region.maxY - y)
        }
    }

    /// Un cuadrado de imagen con la mano en medio y sitio alrededor, hacia donde se movía.
    private static func around(_ track: Track, ratio: Double) -> CGRect {
        let box = track.hand.box
        let side = min(1, max(0.44, max(box.height, box.width * ratio) * 2.6))
        let width = min(1, side / ratio)
        let (x, y) = (box.midX + track.move.dx, box.midY + track.move.dy)
        return CGRect(x: min(max(x - width / 2, 0), 1 - width), y: min(max(y - side / 2, 0), 1 - side), width: width, height: side)
    }

    /// Los puntos vienen medidos sobre lo que se ha mirado, y Vision cuenta la altura desde abajo.
    private static func read(_ seen: VNHumanHandPoseObservation, in region: CGRect) -> Hand? {
        guard let all = try? seen.recognizedPoints(.all) else { return nil }
        let points = joints.map { joint -> Point in
            guard let point = all[joint], point.confidence > 0 else { return Point() }
            return Point(x: region.minX + point.location.x * region.width, y: region.minY + (1 - point.location.y) * region.height, sure: Double(point.confidence))
        }
        guard points[0].sure > 0.05 || points[5].sure > 0.05, points.filter({ $0.sure > 0.1 }).count > 6 else { return nil }
        return Hand(points: points, confidence: Double(seen.confidence), left: seen.chirality == .left)
    }

    private static func apart(_ a: Hand, _ b: Hand, ratio: Double) -> Double {
        let (p, q) = (a.box, b.box)
        let size = max(0.02, max(p.height, p.width * ratio, q.height, q.width * ratio))
        return hypot((p.midX - q.midX) * ratio, p.midY - q.midY) / size
    }

    /// Dos palmas no caben en el mismo sitio.
    private static func same(_ a: Hand, _ b: Hand, ratio: Double) -> Bool {
        let (p, q) = (a.palm(ratio), b.palm(ratio))
        if hypot(p.x - q.x, p.y - q.y) < 0.9 * max(p.size, q.size) { return true }
        let (r, s) = (a.box, b.box)
        let shared = r.intersection(s)
        guard !shared.isNull else { return false }
        return shared.width * shared.height > 0.5 * max(1e-6, min(r.width * r.height, s.width * s.height))
    }

    /// La misma mano vista dos veces cuenta una: se queda la que mejor se ve.
    private static func unique(_ hands: [Hand], ratio: Double) -> [Hand] {
        hands.sorted { $0.clear > $1.clear }.reduce(into: []) { kept, hand in
            if !kept.contains(where: { same($0, hand, ratio: ratio) }) { kept.append(hand) }
        }
    }

    private func follow(_ hands: [Hand], ratio: Double) {
        var free = hands
        var next: [Track] = []
        for var track in tracks {
            let near = free.enumerated().min { Self.apart($0.element, track.hand, ratio: ratio) < Self.apart($1.element, track.hand, ratio: ratio) }
            if let near, Self.apart(near.element, track.hand, ratio: ratio) < 1.4 {
                var hand = free.remove(at: near.offset)
                hand.id = track.hand.id
                let (was, now) = (track.hand.box, hand.box)
                track.move = CGVector(dx: (now.midX - was.midX) * 0.7, dy: (now.midY - was.midY) * 0.7)
                track.hand = hand
                track.missed = 0
                track.seen += 1
                // Una lectura rara la tiene cualquiera; seis seguidas, no.
                track.strange = mine(hand, known: true, beside: next.first?.hand, ratio: ratio) ? 0 : track.strange + 1
                if track.strange < 6 { next.append(track) }
            } else if track.missed < 4 {
                track.missed += 1
                track.move = .zero
                next.append(track)
            }
        }
        // Las más grandes primero: son las más cercanas.
        for var hand in free.sorted(by: { $0.palm(ratio).size > $1.palm(ratio).size }) where next.count < count && hand.clear > Self.clearEnough && mine(hand, known: false, beside: next.first?.hand, ratio: ratio) {
            born += 1
            hand.id = born
            next.append(Track(hand: hand))
        }
        // Dos seguimientos que acaban en la misma mano son uno: queda el que lleva más tiempo.
        if next.count == 2, Self.same(next[0].hand, next[1].hand, ratio: ratio) { next.removeLast() }
        for i in next.indices where !next[i].shown {
            let other = next.indices.first { $0 != i && next[$0].shown }.map { next[$0].hand }
            let need = other.map { $0.left == next[i].hand.left ? Self.sameSideAfter : Self.secondAfter } ?? Self.sureAfter
            next[i].shown = quick || next[i].seen >= need
        }
        tracks = next
    }

    /// Lo que se manda a la página.
    static func write(_ hands: [Hand]) -> String {
        let english = Locale(identifier: "en_US_POSIX")
        return hands.map { hand in
            let points = hand.points.map { String(format: "%.4f,%.4f,%.2f", locale: english, $0.x, $0.y, $0.sure) }.joined(separator: ",")
            return "{\"id\":\(hand.id),\"s\":\"\(hand.left ? "l" : "r")\",\"c\":\(String(format: "%.2f", locale: english, hand.confidence)),\"p\":[\(points)]}"
        }.joined(separator: ",")
    }
}
