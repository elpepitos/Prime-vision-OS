import CoreVideo
import Metal
import QuartzCore
import UIKit

/// La imagen de la cámara, pintada por nosotros.
///
/// Se usa en lugar de la capa de Apple por una razón: así la imagen sale en la misma pasada que
/// los puntos de los dedos (`FingerDots`). No se persiguen: van juntos.
final class Screen: UIView {
    override class var layerClass: AnyClass { CAMetalLayer.self }

    private struct Corner {
        var place: SIMD2<Float>
        var from: SIMD2<Float>
    }

    private static let shader = """
    #include <metal_stdlib>
    using namespace metal;
    struct Corner { float2 place; float2 from; };
    struct Spot { float4 position [[position]]; float2 from; };
    vertex Spot lay(uint i [[vertex_id]], constant Corner *corners [[buffer(0)]]) {
        return { float4(corners[i].place, 0, 1), corners[i].from };
    }
    constexpr sampler soft(filter::linear, address::clamp_to_edge);
    fragment float4 plain(Spot in [[stage_in]], texture2d<float> image [[texture(0)]]) {
        return float4(image.sample(soft, in.from).rgb, 1);
    }
    // Vídeo de rango completo. `wide` dice si los colores van según la norma de alta definición.
    fragment float4 video(Spot in [[stage_in]], texture2d<float> light [[texture(0)]], texture2d<float> tint [[texture(1)]], constant bool &wide [[buffer(0)]]) {
        float y = light.sample(soft, in.from).r;
        float2 c = tint.sample(soft, in.from).rg - 0.5;
        float3 k = wide ? float3(1.5748, 0.1873, 1.8556) : float3(1.402, 0.3441, 1.772);
        float g = wide ? 0.4681 : 0.7141;
        return float4(saturate(float3(y + k.x * c.y, y - k.y * c.x - g * c.y, y + k.z * c.x)), 1);
    }
    """

    private let device: MTLDevice
    private let queue: MTLCommandQueue
    private let video: MTLRenderPipelineState
    private let plain: MTLRenderPipelineState
    private var cache: CVMetalTextureCache?
    private var metal: CAMetalLayer { layer as! CAMetalLayer }

    init?(frame: CGRect, on device: MTLDevice? = MTLCreateSystemDefaultDevice()) {
        guard let device, let queue = device.makeCommandQueue(), let library = try? device.makeLibrary(source: Self.shader, options: nil) else { return nil }
        func pipeline(_ name: String) -> MTLRenderPipelineState? {
            let plan = MTLRenderPipelineDescriptor()
            plan.vertexFunction = library.makeFunction(name: "lay")
            plan.fragmentFunction = library.makeFunction(name: name)
            plan.colorAttachments[0].pixelFormat = .bgra8Unorm
            return try? device.makeRenderPipelineState(descriptor: plan)
        }
        guard let video = pipeline("video"), let plain = pipeline("plain") else { return nil }
        (self.device, self.queue, self.video, self.plain) = (device, queue, video, plain)
        super.init(frame: frame)
        CVMetalTextureCacheCreate(nil, nil, device, nil, &cache)
        metal.device = device
        metal.pixelFormat = .bgra8Unorm
        metal.framebufferOnly = true
        metal.isOpaque = true
        metal.maximumDrawableCount = 3
        // Lo que hace que la imagen y los puntos cambien a la vez.
        metal.presentsWithTransaction = true
        backgroundColor = .black
        isUserInteractionEnabled = false
        isHidden = true
    }

    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

    override func layoutSubviews() {
        super.layoutSubviews()
        // La cámara da 1280 de ancho: pintar a más solo calienta.
        metal.drawableSize = CGSize(width: bounds.width * 1.5, height: bounds.height * 1.5)
    }

    private func texture(_ buffer: CVPixelBuffer, _ plane: Int, _ format: MTLPixelFormat) -> CVMetalTexture? {
        guard let cache else { return nil }
        let planar = CVPixelBufferIsPlanar(buffer)
        let (w, h) = planar ? (CVPixelBufferGetWidthOfPlane(buffer, plane), CVPixelBufferGetHeightOfPlane(buffer, plane)) : (CVPixelBufferGetWidth(buffer), CVPixelBufferGetHeight(buffer))
        var made: CVMetalTexture?
        CVMetalTextureCacheCreateTextureFromImage(nil, cache, buffer, nil, format, w, h, plane, &made)
        return made
    }

    /// Tamaño de la imagen ya derecha.
    static func upright(_ buffer: CVPixelBuffer, _ orientation: CGImagePropertyOrientation) -> CGSize {
        let (w, h) = (CGFloat(CVPixelBufferGetWidth(buffer)), CGFloat(CVPixelBufferGetHeight(buffer)))
        return [.left, .right].contains(orientation) ? CGSize(width: h, height: w) : CGSize(width: w, height: h)
    }

    /// De un punto de la imagen derecha, de 0 a 1, a la pantalla, que la recorta para llenarse.
    static func place(_ x: Double, _ y: Double, image: CGSize, in size: CGSize) -> CGPoint {
        let scale = max(size.width / image.width, size.height / image.height)
        return CGPoint(x: size.width / 2 + (x - 0.5) * image.width * scale, y: size.height / 2 + (y - 0.5) * image.height * scale)
    }

    private func corners(_ image: CGSize, _ orientation: CGImagePropertyOrientation) -> [Corner] {
        let scale = max(bounds.width / image.width, bounds.height / image.height)
        let (w, h) = (Float(bounds.width / (image.width * scale)) / 2, Float(bounds.height / (image.height * scale)) / 2)
        return [(-1, 1), (1, 1), (-1, -1), (1, -1)].map { (x: Float, y: Float) in
            let (u, v) = (0.5 + x * w, 0.5 - y * h)
            let from: SIMD2<Float> = switch orientation {
            case .down: [1 - u, 1 - v]
            case .right: [v, 1 - u]
            case .left: [1 - v, u]
            default: [u, v]
            }
            return Corner(place: [x, y], from: from)
        }
    }

    /// Hay que llamarla en el hilo principal y dentro de la transacción que mueve los puntos.
    func draw(_ buffer: CVPixelBuffer, _ orientation: CGImagePropertyOrientation) {
        let planar = CVPixelBufferIsPlanar(buffer)
        guard bounds.width > 1,
              let first = texture(buffer, 0, planar ? .r8Unorm : .bgra8Unorm), let light = CVMetalTextureGetTexture(first),
              let drawable = metal.nextDrawable(), let commands = queue.makeCommandBuffer() else { return }
        let second = planar ? texture(buffer, 1, .rg8Unorm) : nil
        let pass = MTLRenderPassDescriptor()
        pass.colorAttachments[0].texture = drawable.texture
        pass.colorAttachments[0].loadAction = .dontCare
        pass.colorAttachments[0].storeAction = .store
        guard let pen = commands.makeRenderCommandEncoder(descriptor: pass) else { return }
        pen.setRenderPipelineState(planar ? video : plain)
        var corners = corners(Self.upright(buffer, orientation), orientation)
        pen.setVertexBytes(&corners, length: MemoryLayout<Corner>.stride * 4, index: 0)
        pen.setFragmentTexture(light, index: 0)
        if let second { pen.setFragmentTexture(CVMetalTextureGetTexture(second), index: 1) }
        let matrix = CVBufferCopyAttachment(buffer, kCVImageBufferYCbCrMatrixKey, nil) as? String
        var wide = matrix != (kCVImageBufferYCbCrMatrix_ITU_R_601_4 as String)
        pen.setFragmentBytes(&wide, length: MemoryLayout<Bool>.size, index: 0)
        pen.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
        pen.endEncoding()
        // Las texturas viven mientras la gráfica las lee.
        commands.addCompletedHandler { _ in withExtendedLifetime((first, second, buffer)) {} }
        commands.commit()
        commands.waitUntilScheduled()
        drawable.present()
        if isHidden { isHidden = false }
    }
}

/// Las yemas y, si se piden, los huesos. Va por encima de todo y no recibe toques.
final class FingerDots: UIView {
    struct Look {
        var tips = false
        var bones = false
        /// Distancia entre pulgar e índice, en palmas, a la que la pinza cuenta como cerrada o abierta.
        var close = 0.44
        var open = 0.55
    }

    var look = Look()
    private static let tips = [4, 8, 12, 16, 20]
    private static let bones = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 13, 17], [9, 10, 11, 12], [13, 14, 15, 16], [0, 17, 18, 19, 20]]

    private final class Dot {
        let halo = CALayer()
        let core = CALayer()
        var alpha = 0.0
        init(on layer: CALayer) {
            core.borderColor = UIColor(white: 1, alpha: 0.95).cgColor
            core.borderWidth = 1.6
            for one in [halo, core] {
                one.opacity = 0
                layer.addSublayer(one)
            }
        }
    }

    private struct Memory {
        var dots: [Dot]
        var closed = false
        var points: [CGPoint] = []
        var seen = 0
    }

    private var memory: [Int: Memory] = [:]
    private var spare: [[Dot]] = []
    private let shade = CAShapeLayer()
    private let line = CAShapeLayer()
    private var turn = 0
    /// Dónde está dibujada cada yema, para comprobarlo en el ensayo.
    private(set) var shown: [[CGPoint]] = []

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        for (one, width, color) in [(shade, 4.0, UIColor(red: 0.01, green: 0.04, blue: 0.08, alpha: 0.35)), (line, 1.6, UIColor(red: 0.87, green: 0.96, blue: 1, alpha: 0.7))] {
            one.fillColor = nil
            one.lineWidth = width
            one.strokeColor = color.cgColor
            one.lineCap = .round
            one.lineJoin = .round
            layer.addSublayer(one)
        }
    }

    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

    /// Dentro de la misma transacción que la imagen de la que salen los puntos.
    func draw(_ hands: [HandFinder.Hand], image: CGSize) {
        turn += 1
        let path = CGMutablePath()
        shown = []
        for hand in hands where look.tips || look.bones {
            var known = memory[hand.id] ?? Memory(dots: spare.popLast() ?? (0..<5).map { _ in Dot(on: layer) })
            known.seen = turn
            let raw = hand.points.map { Screen.place($0.x, $0.y, image: image, in: bounds.size) }
            let palm = max(1, hypot(raw[0].x - raw[9].x, raw[0].y - raw[9].y))
            // Quieta, el punto no tiembla; en cuanto se mueve de verdad, va donde está el dedo.
            let points = known.points.isEmpty ? raw : zip(known.points, raw).map { old, new in
                let k = min(1, max(0.35, hypot(new.x - old.x, new.y - old.y) / (palm * 0.045)))
                return CGPoint(x: old.x + (new.x - old.x) * k, y: old.y + (new.y - old.y) * k)
            }
            known.points = points
            let gap = hypot(raw[4].x - raw[8].x, raw[4].y - raw[8].y) / palm
            known.closed = known.closed ? gap < look.open : gap < look.close
            let size = max(5, min(11, palm * 0.075))
            for (n, i) in Self.tips.enumerated() {
                // Un dedo tapado no se adivina: mejor sin punto que con un punto falso.
                let sure = look.tips && hand.points[i].sure > 0.15
                let dot = known.dots[n]
                dot.alpha += ((sure ? 1 : 0) - dot.alpha) * 0.5
                // Solo el pulgar y el índice hacen algo. Los otros se ven, apagados, para que se note.
                let works = n < 2
                let near = known.closed && works
                let color = !works ? UIColor(red: 0.72, green: 0.79, blue: 0.86, alpha: 1) : near ? UIColor(red: 0.35, green: 0.94, blue: 0.64, alpha: 1) : UIColor(red: 0.37, green: 0.84, blue: 1, alpha: 1)
                for (one, radius, strength) in [(dot.halo, size * (near ? 1.3 : 1.7), works ? 0.32 : 0), (dot.core, size * (works ? 0.66 : 0.42), works ? 0.95 : 0.55)] {
                    one.bounds = CGRect(x: 0, y: 0, width: radius * 2, height: radius * 2)
                    one.cornerRadius = radius
                    one.position = points[i]
                    one.backgroundColor = color.cgColor
                    one.opacity = Float(dot.alpha * strength)
                }
            }
            if look.tips { shown.append(Self.tips.map { points[$0] }) }
            if look.bones { for bone in Self.bones { path.addLines(between: bone.map { points[$0] }) } }
            memory[hand.id] = known
        }
        for (id, gone) in memory where gone.seen != turn {
            for dot in gone.dots { (dot.halo.opacity, dot.core.opacity, dot.alpha) = (0, 0, 0) }
            spare.append(gone.dots)
            memory[id] = nil
        }
        shade.path = path
        line.path = path
    }
}
