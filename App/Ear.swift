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
    private var hushed = false
    private var pause = 0.7
    private var timer: Timer?
    private var playback: DispatchSourceTimer?

    private var text = ""
    private var options: [String] = []
    private var changedAt = 0.0
    private var startedAt = 0.0
    private var firstAt = 0.0
    private var failures: [Double] = []
    private var reopened = 0
    private var levelSentAt = 0.0

    private let lock = NSLock()
    private var bufferAt = 0.0
    private var level: Float = -100
    private var loudAt = 0.0
    private var floorDb: Float = -60

    /// Palabras que un reconocedor corriente no espera. Con esto acierta con el nombre.
    private static let hints = [
        "Jarvis", "Jarvis enciende la linterna", "Jarvis apaga la linterna", "Jarvis activa el modo Stark", "Jarvis sal", "Jarvis qué hora es",
        "Jarvis pon la canción", "Jarvis abre Cantani", "Jarvis abre la calculadora", "Jarvis toma nota", "Jarvis oculta todo", "Jarvis siguiente canción",
        "Stark", "Spatial", "Reality", "Immersive", "Cinema", "Cantani", "Estela", "TikTok", "YouTube", "Spotify", "linterna", "inicio",
    ]
    private static let languages = ["es-US", "es-MX", "es-419", "es-ES"]

    private var now: Double { ProcessInfo.processInfo.systemUptime }

    override init() {
        super.init()
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(interruption), name: AVAudioSession.interruptionNotification, object: nil)
        center.addObserver(self, selector: #selector(reset), name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
        center.addObserver(self, selector: #selector(changed), name: .AVAudioEngineConfigurationChange, object: nil)
    }

    var status: Payload {
        ["open": wanted, "running": playback != nil || engine.isRunning, "reopened": reopened, "onDevice": recognizer?.supportsOnDeviceRecognition ?? false, "locale": recognizer?.locale.identifier ?? "", "level": Double(lock.withLock { level })]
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
        guard wanted else { return }
        if on { drop() } else { begin() }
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
        lock.withLock { hushed ? nil : request }?.append(buffer)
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
            if db > floorDb + 9 { loudAt = now }
        }
    }

    // MARK: - Reconocedor

    private func begin() {
        guard wanted, !hushed, let recognizer else { return }
        drop()
        turn += 1
        let mine = turn
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition
        request.contextualStrings = Self.hints
        request.taskHint = .confirmation
        request.addsPunctuation = false
        lock.withLock { self.request = request }
        startedAt = now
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
            let heard = result.bestTranscription.formattedString
            if !heard.isEmpty, heard != text {
                if text.isEmpty {
                    firstAt = now
                    onEvent?(["type": "sound"])
                }
                text = heard
                options = result.transcriptions.prefix(4).map(\.formattedString)
                changedAt = now
                onEvent?(["type": "partial", "text": heard])
            }
            if result.isFinal { finish() }
            return
        }
        guard let error = error as NSError? else { return }
        if !text.isEmpty {
            finish()
            return
        }
        // 1110 es «nadie ha dicho nada»: no es un fallo.
        if error.code != 1110 {
            failures = failures.filter { now - $0 < 20 } + [now]
            if failures.count > 6 {
                wanted = false
                stop()
                onEvent?(["type": "lost", "message": "El reconocedor de Apple falla: \(error.localizedDescription) (\(error.domain) \(error.code))"])
                return
            }
        }
        turn += 1
        let wait = error.code == 1110 ? 0.05 : 0.4 * Double(failures.count)
        DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in
            guard let self, self.wanted, !self.hushed else { return }
            self.begin()
        }
    }

    /// La frase está completa: se entrega y se empieza otra enseguida.
    private func finish() {
        let (said, list, seconds, wait) = (text, options, changedAt - firstAt, now - changedAt)
        begin()
        guard !said.isEmpty else { return }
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
        } else if !hushed, task != nil, now - startedAt > 50, now - loud > 1 {
            // Una escucha muy larga se hace pesada, y la de los servidores caduca al minuto.
            begin()
        }
    }

    private func reopen(_ why: String) {
        guard wanted else { return }
        reopened += 1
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
