import QuartzCore
import UIKit

/// De la cámara a la pantalla. Aquí se decide qué imagen sale, cuándo y con qué puntos.
///
/// Sin manos a la vista, la imagen sale en cuanto llega. Con una mano, las imágenes hacen una cola
/// muy corta, de una o dos: lo justo para saber dónde está cada dedo en **esa** imagen. Sale una
/// por cada una que entra, así que el ritmo es el de la cámara, sin tirones.
///
/// A 60 por segundo se mira una de cada dos. En la de en medio, los dedos van a mitad de camino
/// entre la anterior y la siguiente, que ya se conoce.
final class Pipeline {
    let screen: Screen
    let dots: FingerDots
    private let hands: HandTracker
    private let looking = DispatchQueue(label: "prime.manos", qos: .userInteractive)
    private let lock = NSLock()

    private struct Frame {
        let buffer: CVPixelBuffer
        let orientation: CGImagePropertyOrientation
        let time: CFTimeInterval
    }

    private var line: [Frame] = []
    /// Segundos entre dos imágenes de la cámara, suavizados.
    private var beat = 1.0 / 30
    private var tookAt: CFTimeInterval = 0
    private var waiting: (frame: Frame, hands: [HandFinder.Hand])?
    private var scheduled = false
    private var busy = false
    private var stopped = true
    /// Suma y número de los retrasos entre tomarse una imagen y enseñarse.
    private var delays = (sum: 0.0, count: 0)
    /// Cada cuánto cambia la pantalla: cuántas veces y la espera más larga.
    private var paces = (last: 0.0, count: 0, late: 0, worst: 0.0)

    init(screen: Screen, dots: FingerDots, hands: HandTracker) {
        (self.screen, self.dots, self.hands) = (screen, dots, hands)
    }

    func start() { lock.withLock { stopped = false } }

    func stop() {
        lock.withLock {
            stopped = true
            waiting = nil
            line = []
        }
        DispatchQueue.main.async {
            self.screen.isHidden = true
            self.dots.draw([], image: CGSize(width: 16, height: 9))
        }
    }

    /// Milisegundos de media entre tomarse la imagen y entregarla a la pantalla.
    func delay() -> Double {
        lock.withLock {
            defer { delays = (0, 0) }
            return delays.count == 0 ? 0 : delays.sum / Double(delays.count)
        }
    }

    /// Imágenes dibujadas, cuántas llegaron tarde y la espera más larga, desde la última pregunta.
    func pace() -> (drawn: Int, late: Int, worst: Double) {
        lock.withLock {
            defer { paces = (paces.last, 0, 0, 0) }
            return (paces.count, paces.late, paces.worst)
        }
    }

    /// Cada imagen de la cámara. No puede entretenerse: la siguiente viene en 16 milisegundos.
    func take(_ buffer: CVPixelBuffer, _ orientation: CGImagePropertyOrientation, _ time: CFTimeInterval) {
        let frame = Frame(buffer: buffer, orientation: orientation, time: time)
        look(frame)
        let following = hands.following
        let usual = hands.usualMs
        var out: Frame?
        lock.withLock {
            let step = time - tookAt
            if step > 0.004, step < 0.1 { beat += (step - beat) * 0.1 }
            tookAt = time
            // A 60, dos: cada imagen sale cuando ya se sabe dónde estaba la mano antes y después.
            // A 30, una, si la lectura cabe en ella.
            let queue = !following ? 0 : beat < 0.025 || usual > 28 ? 2 : 1
            line.append(frame)
            // Si la cola baja de golpe, las viejas ya no interesan.
            while line.count > queue { out = line.removeFirst() }
        }
        if let out { show(out) }
    }

    /// Mira la mano aparte, sin parar a la cámara. Si la anterior no ha acabado, esta no se mira.
    private func look(_ frame: Frame) {
        guard hands.due(frame.time), lock.withLock({ busy ? false : { busy = true; return true }() }) else { return }
        looking.async {
            self.hands.look(frame.buffer, orientation: frame.orientation, captured: frame.time)
            self.lock.withLock { self.busy = false }
        }
    }

    private func show(_ frame: Frame) {
        let seen = hands.following ? hands.hands(at: frame.time) : []
        let ask: Bool = lock.withLock {
            guard !stopped else { return false }
            waiting = (frame, seen)
            delays.sum += (CACurrentMediaTime() - frame.time) * 1000
            delays.count += 1
            defer { scheduled = true }
            return !scheduled
        }
        // Si la pantalla va atrasada solo sale la última: nunca se hace cola.
        if ask { DispatchQueue.main.async { self.draw() } }
    }

    private func draw() {
        let next = lock.withLock {
            defer { waiting = nil; scheduled = false }
            return waiting
        }
        guard let next, UIApplication.shared.applicationState != .background else { return }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        screen.draw(next.frame.buffer, next.frame.orientation)
        dots.draw(next.hands, image: Screen.upright(next.frame.buffer, next.frame.orientation))
        CATransaction.commit()
        let now = CACurrentMediaTime()
        lock.withLock {
            let gap = (now - paces.last) * 1000
            if gap < 1000 {
                paces.count += 1
                paces.worst = max(paces.worst, gap)
                if gap > 25 { paces.late += 1 }
            }
            paces.last = now
        }
    }
}
