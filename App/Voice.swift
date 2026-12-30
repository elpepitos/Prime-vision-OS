import AVFoundation

/// La voz de JARVIS. Suena aunque el iPhone esté en silencio, por encima de la música y con el
/// micrófono abierto: desde la página no se pueden las tres cosas a la vez.
final class Voice: NSObject, AVAudioPlayerDelegate, AVSpeechSynthesizerDelegate {
    private var players: [Int: (player: AVAudioPlayer, answer: Answer)] = [:]
    private var spoken: [ObjectIdentifier: (words: AVSpeechUtterance, answer: Answer)] = [:]
    private lazy var synthesizer: AVSpeechSynthesizer = {
        let made = AVSpeechSynthesizer()
        made.usesApplicationAudioSession = true
        made.delegate = self
        return made
    }()

    /// Las voces en español instaladas en el teléfono, las mejores delante.
    var list: [Payload] {
        AVSpeechSynthesisVoice.speechVoices()
            .filter { $0.language.hasPrefix("es") }
            .sorted { $0.quality.rawValue > $1.quality.rawValue }
            .map { ["id": $0.identifier, "name": $0.name, "lang": $0.language, "best": $0.quality != .default] }
    }

    /// Con el oído abierto la sesión ya sirve para todo; sin él, basta con la de sonar.
    private func prepare() {
        let session = AVAudioSession.sharedInstance()
        if session.category != .playAndRecord { try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers]) }
        try? session.setActive(true)
    }

    // MARK: - Grabaciones

    func play(id: Int, data: Data, answer: @escaping Answer) {
        prepare()
        do {
            let player = try AVAudioPlayer(data: data)
            player.delegate = self
            guard player.prepareToPlay(), player.play() else { throw NSError(domain: "prime", code: 4) }
            players[id] = (player, answer)
        } catch {
            answer(["outcome": "error", "message": error.localizedDescription])
        }
    }

    func stop(id: Int) {
        guard let entry = players.removeValue(forKey: id) else { return }
        entry.player.stop()
        entry.answer(["outcome": "cancelled"])
    }

    private func finish(_ player: AVAudioPlayer, _ outcome: String) {
        DispatchQueue.main.async {
            guard let id = self.players.first(where: { $0.value.player === player })?.key else { return }
            self.players.removeValue(forKey: id)?.answer(["outcome": outcome])
        }
    }

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) { finish(player, flag ? "ended" : "error") }
    func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) { finish(player, "error") }

    // MARK: - Lo que no está grabado

    func say(_ text: String, voice id: String, rate: Double, pitch: Double, answer: @escaping Answer) {
        prepare()
        let words = AVSpeechUtterance(string: text)
        words.voice = AVSpeechSynthesisVoice(identifier: id) ?? AVSpeechSynthesisVoice(language: "es-MX") ?? AVSpeechSynthesisVoice(language: "es-ES")
        words.rate = Float(max(0.2, min(1, rate))) * AVSpeechUtteranceDefaultSpeechRate
        words.pitchMultiplier = Float(max(0.5, min(2, pitch)))
        spoken[ObjectIdentifier(words)] = (words, answer)
        synthesizer.speak(words)
    }

    func hush() {
        synthesizer.stopSpeaking(at: .immediate)
        let left = spoken
        spoken = [:]
        for entry in left.values { entry.answer(["outcome": "cancelled"]) }
    }

    private func finish(_ words: AVSpeechUtterance, _ outcome: String) {
        DispatchQueue.main.async { self.spoken.removeValue(forKey: ObjectIdentifier(words))?.answer(["outcome": outcome]) }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) { finish(utterance, "ended") }
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) { finish(utterance, "cancelled") }
}
