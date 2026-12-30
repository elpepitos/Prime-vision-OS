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

        /// Solo cuentan los puntos que de verdad ve.
        var box: CGRect {
            let seen = points.filter { $0.sure > 0.2 }
            let list = seen.count > 4 ? seen : points
            let (xs, ys) = (list.map(\.x), list.map(\.y))
            return CGRect(x: xs.min()!, y: ys.min()!, width: xs.max()! - xs.min()!, height: ys.max()! - ys.min()!)
        }
    }

    private struct Track {
        var hand: Hand
        var move = CGVector.zero
        /// Positivo, izquierda; negativo, derecha. Una lectura suelta no la cambia de lado.
        var side: Double
        var missed = 0
    }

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
    private var tracks: [Track] = []
    private var lookedAt = -10.0
    private let whole = VNDetectHumanHandPoseRequest()
    private let crops = [VNDetectHumanHandPoseRequest(), VNDetectHumanHandPoseRequest()]

    init() {
        for request in [whole] + crops {
            request.maximumHandCount = 2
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

    /// - Parameters:
    ///   - ratio: ancho entre alto de la imagen ya derecha.
    ///   - now: segundos, con cualquier origen.
    func find(_ handler: VNImageRequestHandler, ratio: Double, now: Double) throws -> [Hand] {
        var found: [Hand] = []
        if !tracks.isEmpty {
            let requests = zip(tracks, crops).map { track, request in
                request.regionOfInterest = Self.around(track, ratio: ratio)
                return request
            }
            try handler.perform(requests)
            found = requests.flatMap { request in (request.results ?? []).compactMap { Self.read($0, in: request.regionOfInterest) } }
        }
        let lost = Self.unique(found, ratio: ratio).count < tracks.count
        if tracks.isEmpty || lost || (tracks.count < count && now - lookedAt > Self.lookAround) {
            lookedAt = now
            try handler.perform([whole])
            found += (whole.results ?? []).compactMap { Self.read($0, in: Self.all) }
        }
        follow(Self.unique(found, ratio: ratio), ratio: ratio)
        return tracks.filter { $0.missed == 0 }.map { track in
            var hand = track.hand
            hand.left = track.side > 0
            return hand
        }
    }

    /// Un cuadrado de imagen con la mano en medio y sitio alrededor, hacia donde se movía.
    private static func around(_ track: Track, ratio: Double) -> CGRect {
        let box = track.hand.box
        let side = min(1, max(0.36, max(box.height, box.width * ratio) * 2.1))
        let width = min(1, side / ratio)
        let (x, y) = (box.midX + track.move.dx, box.midY + track.move.dy)
        // Vision cuenta la altura desde abajo.
        return CGRect(x: min(max(x - width / 2, 0), 1 - width), y: min(max(1 - y - side / 2, 0), 1 - side), width: width, height: side)
    }

    /// Con un recorte, los puntos vienen medidos sobre el recorte.
    private static func read(_ seen: VNHumanHandPoseObservation, in region: CGRect) -> Hand? {
        guard let all = try? seen.recognizedPoints(.all) else { return nil }
        let points = joints.map { joint -> Point in
            guard let point = all[joint], point.confidence > 0 else { return Point() }
            return Point(x: region.minX + point.location.x * region.width, y: 1 - (region.minY + point.location.y * region.height), sure: Double(point.confidence))
        }
        guard points[0].sure > 0.05 || points[5].sure > 0.05, points.filter({ $0.sure > 0.1 }).count > 6 else { return nil }
        return Hand(points: points, confidence: Double(seen.confidence), left: seen.chirality == .left)
    }

    private static func apart(_ a: Hand, _ b: Hand, ratio: Double) -> Double {
        let (p, q) = (a.box, b.box)
        let size = max(0.02, max(p.height, p.width * ratio, q.height, q.width * ratio))
        return hypot((p.midX - q.midX) * ratio, p.midY - q.midY) / size
    }

    /// La misma mano vista dos veces cuenta una: se queda la que mejor se ve.
    private static func unique(_ hands: [Hand], ratio: Double) -> [Hand] {
        let ranked = hands.sorted { $0.points.map(\.sure).reduce(0, +) > $1.points.map(\.sure).reduce(0, +) }
        return ranked.reduce(into: []) { kept, hand in
            if !kept.contains(where: { apart($0, hand, ratio: ratio) < 0.4 }) { kept.append(hand) }
        }
    }

    private func follow(_ hands: [Hand], ratio: Double) {
        var free = hands
        var next: [Track] = []
        for var track in tracks {
            let near = free.enumerated().min { Self.apart($0.element, track.hand, ratio: ratio) < Self.apart($1.element, track.hand, ratio: ratio) }
            if let near, Self.apart(near.element, track.hand, ratio: ratio) < 1.4 {
                let hand = free.remove(at: near.offset)
                let (was, now) = (track.hand.box, hand.box)
                track.move = CGVector(dx: (now.midX - was.midX) * 0.7, dy: (now.midY - was.midY) * 0.7)
                track.side = max(-8, min(8, track.side + (hand.left ? 1 : -1)))
                track.hand = hand
                track.missed = 0
                next.append(track)
            } else if track.missed < 4 {
                track.missed += 1
                track.move = .zero
                next.append(track)
            }
        }
        for hand in free where next.count < count {
            next.append(Track(hand: hand, side: hand.left ? 2 : -2))
        }
        // Dos izquierdas no hay: cede la que menos claro lo tiene.
        if next.count == 2, (next[0].side > 0) == (next[1].side > 0) {
            let weak = abs(next[0].side) < abs(next[1].side) ? 0 : 1
            next[weak].side = next[weak].side > 0 ? -1 : 1
        }
        tracks = next
    }

    /// Lo que se manda a la página.
    static func write(_ hands: [Hand]) -> String {
        let english = Locale(identifier: "en_US_POSIX")
        return hands.map { hand in
            let points = hand.points.map { String(format: "%.4f,%.4f,%.2f", locale: english, $0.x, $0.y, $0.sure) }.joined(separator: ",")
            return "{\"s\":\"\(hand.left ? "l" : "r")\",\"c\":\(String(format: "%.2f", locale: english, hand.confidence)),\"p\":[\(points)]}"
        }.joined(separator: ",")
    }
}
