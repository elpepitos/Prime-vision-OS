import CoreVideo
import Vision

/// Una imagen de la cámara, para mirarla entera o por trozos.
///
/// Los trozos se recortan aquí, a mano. `regionOfInterest` no sirve: con una imagen de cámara
/// (un `CVPixelBuffer`, no una foto) Vision mide los puntos sobre otro trozo, y salen encogidos y
/// corridos. Comprobado en macOS 26 y 27 con `pruebas/regiones.swift`.
struct Picture {
    let buffer: CVPixelBuffer
    let orientation: CGImagePropertyOrientation

    var ratio: Double {
        let (w, h) = (Double(CVPixelBufferGetWidth(buffer)), Double(CVPixelBufferGetHeight(buffer)))
        return [.left, .right, .leftMirrored, .rightMirrored].contains(orientation) ? h / w : w / h
    }

    func whole() -> VNImageRequestHandler { VNImageRequestHandler(cvPixelBuffer: buffer, orientation: orientation, options: [:]) }

    /// De la imagen derecha a como la da la cámara. Rectángulos de 0 a 1, contando desde arriba.
    private func raw(_ r: CGRect) -> CGRect {
        switch orientation {
        case .down: CGRect(x: 1 - r.maxX, y: 1 - r.maxY, width: r.width, height: r.height)
        case .right: CGRect(x: r.minY, y: 1 - r.maxX, width: r.height, height: r.width)
        case .left: CGRect(x: 1 - r.maxY, y: r.minX, width: r.height, height: r.width)
        default: r
        }
    }

    private func upright(_ r: CGRect) -> CGRect {
        switch orientation {
        case .down: CGRect(x: 1 - r.maxX, y: 1 - r.maxY, width: r.width, height: r.height)
        case .right: CGRect(x: 1 - r.maxY, y: r.minX, width: r.height, height: r.width)
        case .left: CGRect(x: r.minY, y: 1 - r.maxX, width: r.height, height: r.width)
        default: r
        }
    }

    /// Un trozo copiado aparte, y qué trozo es de verdad: se ajusta a píxeles enteros.
    /// - Parameter region: sobre la imagen derecha, de 0 a 1 y contando desde arriba.
    func part(_ region: CGRect, in cutter: Cutter, slot: Int) -> (handler: VNImageRequestHandler, region: CGRect)? {
        let (width, height) = (CVPixelBufferGetWidth(buffer), CVPixelBufferGetHeight(buffer))
        let r = raw(region)
        // De 16 en 16, para no fabricar un recorte nuevo con cada temblor; y en pares, que el
        // color va a la mitad de tamaño.
        let w = min(width & ~15, (Int(r.width * Double(width)) + 15) & ~15), h = min(height & ~15, (Int(r.height * Double(height)) + 15) & ~15)
        let x = max(0, min(width - w, Int(r.midX * Double(width)) - w / 2)) & ~1, y = max(0, min(height - h, Int(r.midY * Double(height)) - h / 2)) & ~1
        guard w >= 64, h >= 64, let cut = cutter.copy(buffer, x: x, y: y, width: w, height: h, slot: slot) else { return nil }
        let real = CGRect(x: Double(x) / Double(width), y: Double(y) / Double(height), width: Double(w) / Double(width), height: Double(h) / Double(height))
        return (VNImageRequestHandler(cvPixelBuffer: cut, orientation: orientation, options: [:]), upright(real))
    }
}

/// Guarda los recortes para no pedir memoria treinta veces por segundo.
final class Cutter {
    private var kept: [Int: CVPixelBuffer] = [:]

    func copy(_ from: CVPixelBuffer, x: Int, y: Int, width: Int, height: Int, slot: Int) -> CVPixelBuffer? {
        let kind = CVPixelBufferGetPixelFormatType(from)
        let planes = max(1, CVPixelBufferGetPlaneCount(from))
        guard planes == 2 || kind == kCVPixelFormatType_32BGRA else { return nil }
        var made = kept[slot]
        if made.map({ CVPixelBufferGetWidth($0) != width || CVPixelBufferGetHeight($0) != height || CVPixelBufferGetPixelFormatType($0) != kind }) ?? true {
            made = nil
            CVPixelBufferCreate(nil, width, height, kind, [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &made)
            kept[slot] = made
        }
        guard let to = made else { return nil }
        CVBufferPropagateAttachments(from, to)
        CVPixelBufferLockBaseAddress(from, .readOnly)
        CVPixelBufferLockBaseAddress(to, [])
        defer {
            CVPixelBufferUnlockBaseAddress(to, [])
            CVPixelBufferUnlockBaseAddress(from, .readOnly)
        }
        for plane in 0..<planes {
            let flat = planes == 1
            guard let a = flat ? CVPixelBufferGetBaseAddress(from) : CVPixelBufferGetBaseAddressOfPlane(from, plane),
                  let b = flat ? CVPixelBufferGetBaseAddress(to) : CVPixelBufferGetBaseAddressOfPlane(to, plane) else { return nil }
            let (rowA, rowB) = flat ? (CVPixelBufferGetBytesPerRow(from), CVPixelBufferGetBytesPerRow(to)) : (CVPixelBufferGetBytesPerRowOfPlane(from, plane), CVPixelBufferGetBytesPerRowOfPlane(to, plane))
            // El segundo plano lleva dos bytes de color por cada cuatro píxeles.
            let half = plane == 1 ? 2 : 1
            let bytes = flat ? 4 : 1
            for line in 0..<(height / half) {
                memcpy(b + line * rowB, a + (y / half + line) * rowA + x * bytes, width * bytes)
            }
        }
        return to
    }
}
