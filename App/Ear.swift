import AVFoundation
import Speech

/// El oído de JARVIS: el micrófono siempre abierto y el reconocedor de Apple.
///
/// El reconocedor va dando el texto según se habla. Cuando deja de cambiar un momento, la
/// frase ha terminado: se manda a la página y se empieza otra. La página decide si era para él.
final class Ear: NSObject {
    var onEvent: ((Payload) -> Void)?
    /// En las pruebas, un archivo en vez del micrófono.
    var testFile: URL?

    private var engine = AVAudioEngine()
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var turn = 0
    private var wanted = false
    /// JARVIS está hablando: solo se atiende a su nombre, para poder cortarle.
    private var hushed = false
    /// Esta frase empezó mientras hablaba él: lo que hay antes del nombre es su propia voz.
    private var overlapped = false
    /// Empezó justo cuando él acababa: puede llevar delante el final de su voz.
    private var trailing = false
    private var pause = 0.7
    private var timer: Timer?
    private var playback: DispatchSourceTimer?

    private var text = ""
    private var options: [String] = []
    private var changedAt = 0.0
    private var startedAt = 0.0
    private var firstAt = 0.0
    private var failures: [Double] = []
    /// El modelo del teléfono no está bajado: se usa el de los servidores de Apple.
    private var remote = false
    private var reopened = 0
    private var levelSentAt = 0.0

    private let lock = NSLock()
    private var bufferAt = 0.0
    private var level: Float = -100
    private var loudAt = 0.0
    private var floorDb: Float = -60
    /// El último sonido, por si el reconocedor se estaba reiniciando justo al empezar una frase.
    private var recent: [(at: Double, buffer: AVAudioPCMBuffer)] = []
    private static let memory = 8.0
    /// Cuándo empezó a oírse lo que se oye ahora.
    private var loudFrom = 0.0

    /// Palabras que un reconocedor corriente no espera. Con esto acierta con el nombre.
    private static let hints = [
        "Jarvis", "Jarvis enciende la linterna", "Jarvis apaga la linterna", "Jarvis activa el modo Stark", "Jarvis sal", "Jarvis qué hora es",
        "Jarvis pon la canción", "Jarvis abre Cantani", "Jarvis abre la calculadora", "Jarvis toma nota", "Jarvis oculta todo", "Jarvis siguiente canción",
        "Stark", "Spatial", "Reality", "Immersive", "Cinema", "Cantani", "Estela", "TikTok", "YouTube", "Spotify", "linterna", "inicio",
    ]
    private static let languages = ["es-US", "es-MX", "es-419", "es-ES"]

    /// Los últimos pasos, para saber por qué no oyó algo. Van en el diagnóstico.
    private(set) var journal: [String] = []
    private func note(_ what: String) {
        journal.append("\(Int(Date().timeIntervalSince1970 * 1000)) \(what)")
        if journal.count > 60 { journal.removeFirst(journal.count - 60) }
    }

    private var now: Double { ProcessInfo.processInfo.systemUptime }

    override init() {
        super.init()
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(interruption), name: AVAudioSession.interruptionNotification, object: nil)
        center.addObserver(self, selector: #selector(reset), name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
        center.addObserver(self, selector: #selector(changed), name: .AVAudioEngineConfigurationChange, object: nil)
    }

    var status: Payload {
        ["open": wanted, "running": playback != nil || engine.isRunning, "reopened": reopened, "onDevice": (recognizer?.supportsOnDeviceRecognition ?? false) && !remote, "locale": recognizer?.locale.identifier ?? "", "level": Double(lock.withLock { level })]
    }

    // MARK: - Órdenes

    func start(answer: @escaping Answer) {
        SFSpeechRecognizer.requestAuthorization { speech in
            guard speech == .authorized else {
                answer(["ok": false, "name": "NotAllowedError", "message": "Falta el permiso de Reconocimiento de voz. Está en Ajustes del iPhone, Prime Vision"])
                return
            }
            AVAudioApplication.requestRecordPermission { granted in
                guard granted else {
                    answer(["ok": false, "name": "NotAllowedError", "message": "Falta el permiso de micrófono. Está en Ajustes del iPhone, Prime Vision"])
                    return
                }
                DispatchQueue.main.async { self.open(answer: answer) }
            }
        }
    }

    private func open(answer: Answer) {
        if recognizer == nil {
            let all = Self.languages.compactMap { SFSpeechRecognizer(locale: Locale(identifier: $0)) }
            recognizer = all.first { $0.supportsOnDeviceRecognition } ?? all.first { $0.isAvailable } ?? all.first
        }
        guard let recognizer else {
            answer(["ok": false, "name": "NotSupportedError", "message": "Este iPhone no reconoce voz en español"])
            return
        }
        wanted = true
        do {
            try listen()
        } catch {
            wanted = false
            answer(["ok": false, "name": "NotReadableError", "message": "El micrófono no se abre: \(error.localizedDescription)"])
            return
        }
        begin()
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in self?.tick() }
        answer(["ok": true, "onDevice": recognizer.supportsOnDeviceRecognition, "locale": recognizer.locale.identifier])
    }

    func stop() {
        wanted = false
        timer?.invalidate()
        timer = nil
        drop()
        playback?.cancel()
        playback = nil
        guard testFile == nil else { return }
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
    }

    func hush(_ on: Bool) {
        guard on != hushed else { return }
        lock.withLock { hushed = on }
        note(on ? "tapado" : "destapado")
        guard wanted else { return }
        if on {
            begin()
            return
        }
        // Si le han cortado, la orden ya va a medias: no se empieza de nuevo.
        if overlapped, !text.isEmpty { return }
        // Y si ya hay alguien hablando, no se pierde el principio.
        let speaking = now - lock.withLock { loudAt } < 0.15
        begin(resume: speaking, brief: true)
        trailing = speaking
    }

    private static let name = try! NSRegularExpression(pattern: "\\b\\p{L}{0,2}[aá]r[vb]i[sz]?\\b", options: .caseInsensitive)

    /// Desde su nombre en adelante, o nada si no lo han dicho.
    private static func fromName(_ text: String) -> String? {
        let match = name.matches(in: text, range: NSRange(text.startIndex..., in: text)).last
        return match.flatMap { Range($0.range, in: text) }.map { String(text[$0.lowerBound...]) }
    }

    func set(pause ms: Double) { pause = max(0.4, min(3, ms / 1000)) }

    // MARK: - Micrófono

    static func prepareSession() throws {
        let session = AVAudioSession.sharedInstance()
        // Mezclado: si suena Spotify de fondo, sigue sonando.
        try session.setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .defaultToSpeaker, .allowBluetoothA2DP])
        try session.setActive(true)
    }

    private func listen() throws {
        if let testFile {
            try rehearse(testFile)
            return
        }
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        try Self.prepareSession()
        engine = AVAudioEngine()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            throw NSError(domain: "prime", code: 2, userInfo: [NSLocalizedDescriptionKey: "no hay micrófono"])
        }
        input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in self?.take(buffer) }
        engine.prepare()
        try engine.start()
        lock.withLock { bufferAt = now }
    }

    /// El archivo entra a la misma velocidad que entraría una voz; al acabar, silencio.
    private func rehearse(_ url: URL) throws {
        guard playback == nil else { return }
        let file = try AVAudioFile(forReading: url)
        let size = AVAudioFrameCount(file.processingFormat.sampleRate / 20)
        let clock = DispatchSource.makeTimerSource(queue: DispatchQueue(label: "prime.oido", qos: .userInitiated))
        clock.schedule(deadline: .now(), repeating: 0.05)
        clock.setEventHandler { [weak self] in
            guard let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: size) else { return }
            if file.framePosition < file.length { try? file.read(into: buffer, frameCount: size) }
            if buffer.frameLength == 0 {
                buffer.frameLength = size
                memset(buffer.floatChannelData![0], 0, Int(size) * MemoryLayout<Float>.size)
            }
            self?.take(buffer)
        }
        clock.resume()
        playback = clock
        lock.withLock { bufferAt = now }
    }

    private func take(_ buffer: AVAudioPCMBuffer) {
        measure(buffer)
        // Esto llega por el hilo del sonido, y la petición se cambia en el principal.
        lock.withLock {
            request?.append(buffer)
            if let copy = Self.copy(buffer) { recent.append((now, copy)) }
            recent.removeAll { now - $0.at > Self.memory }
        }
    }

    private static func copy(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
        guard let from = buffer.floatChannelData, let made = AVAudioPCMBuffer(pcmFormat: buffer.format, frameCapacity: buffer.frameLength), let to = made.floatChannelData else { return nil }
        made.frameLength = buffer.frameLength
        for channel in 0..<Int(buffer.format.channelCount) { memcpy(to[channel], from[channel], Int(buffer.frameLength) * buffer.stride * MemoryLayout<Float>.size) }
        return made
    }

    private func measure(_ buffer: AVAudioPCMBuffer) {
        guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
        var sum: Float = 0
        for i in 0..<Int(buffer.frameLength) { sum += samples[i] * samples[i] }
        let db = 10 * log10(sum / Float(buffer.frameLength) + 1e-10)
        lock.withLock {
            bufferAt = now
            level = db
            // El ruido de fondo sube despacio y baja deprisa.
            floorDb = db < floorDb ? db : floorDb + (db - floorDb) * 0.004
            if db > floorDb + 9 {
                if now - loudAt > 0.9 { loudFrom = now }
                loudAt = now
            }
        }
    }

    // MARK: - Reconocedor

    /// - Parameters:
    ///   - resume: sigue donde estaba, sin perder lo que sonó mientras tanto.
    ///   - brief: solo el último segundo y medio; antes hablaba él.
    private func begin(resume: Bool = false, brief: Bool = false) {
        guard wanted, let recognizer else { return }
        drop()
        overlapped = hushed
        trailing = false
        turn += 1
        let mine = turn
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition && !remote
        request.contextualStrings = Self.hints
        request.taskHint = .confirmation
        request.addsPunctuation = false
        lock.withLock {
            if resume {
                // Lo dicho hace nada, entero: a veces el reconocedor se rinde con la frase ya dentro.
                let from = !brief && now - loudAt < 4 ? min(loudFrom - 0.4, now - 1.5) : now - 1.5
                recent.removeAll { $0.at < from }
                recent.forEach { request.append($0.buffer) }
            } else {
                recent = []
            }
            self.request = request
        }
        startedAt = now
        note(resume ? "sigue" : "escucha")
        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async { self?.receive(result, error, mine) }
        }
    }

    private func drop() {
        turn += 1
        let old = lock.withLock {
            defer { request = nil }
            return request
        }
        old?.endAudio()
        task?.cancel()
        task = nil
        text = ""
        options = []
    }

    private func receive(_ result: SFSpeechRecognitionResult?, _ error: Error?, _ mine: Int) {
        guard mine == turn else { return }
        if let result {
            var heard = result.bestTranscription.formattedString
            if overlapped {
                guard let named = Self.fromName(heard) else {
                    if result.isFinal { begin() }
                    return
                }
                if text.isEmpty {
                    note("le cortan")
                    onEvent?(["type": "interrupt"])
                }
                heard = named
            } else if trailing, let named = Self.fromName(heard) {
                heard = named
            }
            if !heard.isEmpty, heard != text {
                if text.isEmpty {
                    firstAt = now
                    onEvent?(["type": "sound"])
                }
                text = heard
                options = result.transcriptions.prefix(4).map(\.formattedString).compactMap { overlapped ? Self.fromName($0) : trailing ? Self.fromName($0) ?? $0 : $0 }
                changedAt = now
                onEvent?(["type": "partial", "text": heard])
            }
            if result.isFinal { finish() }
            return
        }
        guard let error = error as NSError? else { return }
        note("fallo \(error.domain) \(error.code) \(error.localizedDescription)")
        if !text.isEmpty {
            finish()
            return
        }
        var wait = 0.03
        if error.domain == "kLSRErrorDomain", !remote {
            remote = true
        } else if !Self.harmless.contains(error.code) || now - startedAt < 0.5 {
            failures = failures.filter { now - $0 < 20 } + [now]
            wait = 0.25 * Double(failures.count)
            if failures.count > 6 || error.code == 201 {
                stop()
                onEvent?(["type": "lost", "message": error.code == 201 ? "Activa el Dictado: Ajustes del iPhone, General, Teclado" : "El reconocedor de Apple falla: \(error.localizedDescription) (\(error.domain) \(error.code))"])
                return
            }
        }
        turn += 1
        DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in
            guard let self, self.wanted, self.turn == mine + 1 else { return }
            self.begin(resume: true)
        }
    }

    /// «Nadie ha dicho nada», «prueba otra vez» y «la has cancelado tú»: pasan cada pocos
    /// segundos en una habitación callada y no son averías.
    private static let harmless: Set<Int> = [203, 209, 216, 301, 1101, 1107, 1110]

    /// La frase está completa: se entrega y se empieza otra enseguida.
    private func finish() {
        let (said, list, seconds, wait) = (text, options, changedAt - firstAt, now - changedAt)
        begin()
        guard !said.isEmpty else { return }
        note("frase de \(said.count) letras")
        onEvent?(["type": "phrase", "text": said, "options": list, "seconds": max(0, seconds), "ms": wait * 1000])
    }

    private func tick() {
        guard wanted else { return }
        let (db, last, loud) = lock.withLock { (level, bufferAt, loudAt) }
        if now - levelSentAt > 0.2 {
            levelSentAt = now
            onEvent?(["type": "level", "db": Double(max(-100, db))])
        }
        // El sonido se corta a veces sin avisar: se abre otra vez.
        if now - last > 2.5 {
            reopen("no llegaba sonido")
            return
        }
        if !text.isEmpty {
            // Que el texto no cambie no basta: puede seguir hablando.
            if now - changedAt > pause, now - loud > pause * 0.5 || now - changedAt > pause * 2.5 { finish() }
        } else if task != nil, now - startedAt > 50, now - loud > 1 {
            // Una escucha muy larga se hace pesada, y la de los servidores caduca al minuto.
            begin()
        }
    }

    private func reopen(_ why: String) {
        guard wanted else { return }
        reopened += 1
        note("reabre: \(why)")
        lock.withLock { bufferAt = now }
        do {
            try listen()
            begin()
            onEvent?(["type": "again", "message": why])
        } catch {
            if reopened % 5 == 0 { onEvent?(["type": "lost", "message": "El micrófono no vuelve: \(error.localizedDescription)"]) }
        }
    }

    // MARK: - Avisos del sistema

    @objc private func interruption(_ note: Notification) {
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt, AVAudioSession.InterruptionType(rawValue: raw) == .ended else { return }
        DispatchQueue.main.async { self.reopen("volvía de una interrupción") }
    }

    @objc private func reset() {
        DispatchQueue.main.async { self.reopen("iOS reinició el sonido") }
    }

    @objc private func changed(_ note: Notification) {
        DispatchQueue.main.async {
            guard (note.object as? AVAudioEngine) === self.engine, self.wanted, !self.engine.isRunning else { return }
            self.reopen("cambió la salida de sonido")
        }
    }
}
