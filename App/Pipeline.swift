import QuartzCore
import UIKit

/// De la cámara a la pantalla. Aquí se decide qué imagen sale y con qué puntos.
///
/// Sin manos a la vista, la imagen sale en cuanto llega. Con una mano, espera a saber dónde está
/// cada dedo en **esa** imagen, y salen juntos. La espera son los pocos milisegundos de la lectura.
final class Pipeline {
    let screen: Screen
    let dots: FingerDots
    private let hands: HandTracker
    private let looking = DispatchQueue(label: "prime.manos", qos: .userInteractive)
    private let lock = NSLock()
    private var waiting: (buffer: CVPixelBuffer, orientation: CGImagePropertyOrientation, hands: [HandFinder.Hand])?
    private var scheduled = false
    private var busy = false
    private var stopped = true
    private var drawn = 0
    /// Suma y número de los retrasos entre tomarse una imagen y enseñarse.
    private var delays = (sum: 0.0, count: 0)

    init(screen: Screen, dots: FingerDots, hands: HandTracker) {
        (self.screen, self.dots, self.hands) = (screen, dots, hands)
    }

    func start() { lock.withLock { stopped = false } }

    func stop() {
        lock.withLock {
            stopped = true
            waiting = nil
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

    func take(_ buffer: CVPixelBuffer, _ orientation: CGImagePropertyOrientation, _ time: CFTimeInterval) {
        guard hands.following else {
            show(buffer, orientation, [], time)
            hands.look(buffer, orientation: orientation, captured: time, held: false)
            return
        }
        guard hands.slow else {
            let seen = hands.look(buffer, orientation: orientation, captured: time, held: true)
            show(buffer, orientation, seen ?? hands.guess(at: time), time)
            return
        }
        show(buffer, orientation, hands.guess(at: time), time)
        guard lock.withLock({ busy ? false : { busy = true; return true }() }) else { return }
        looking.async {
            self.hands.look(buffer, orientation: orientation, captured: time, held: false)
            self.lock.withLock { self.busy = false }
        }
    }

    private func show(_ buffer: CVPixelBuffer, _ orientation: CGImagePropertyOrientation, _ seen: [HandFinder.Hand], _ time: CFTimeInterval) {
        let ask: Bool = lock.withLock {
            guard !stopped else { return false }
            waiting = (buffer, orientation, seen)
            delays.sum += (CACurrentMediaTime() - time) * 1000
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
        screen.draw(next.buffer, next.orientation)
        dots.draw(next.hands, image: Screen.upright(next.buffer, next.orientation))
        CATransaction.commit()
    }
}
