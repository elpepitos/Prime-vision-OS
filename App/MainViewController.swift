import AVFoundation
import UIKit
import WebKit

/// Una sola pantalla: la cámara al fondo y, encima, la página transparente.
final class MainViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private static let home = URL(string: "https://elpepitos.github.io/Prime-vision-OS/")!

    private let bridge = Bridge()
    private let camera = CameraController()
    private let hands = HandTracker()
    private let ear = Ear()
    private let voice = Voice()
    private let phone = PhoneState()
    private var webView: WKWebView!
    private var rehearsal: Rehearsal?
    private var retry: UIStackView?
    private var stateTimer: Timer?
    private var measuredAt = CACurrentMediaTime()
    private let startedAt = Date()
    private var crashes = 0

    private var page: URL {
        ProcessInfo.processInfo.environment["PRIME_URL"].flatMap(URL.init(string:)) ?? Self.home
    }

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }
    // Un roce de la cinta con el borde no debe sacar de la app.
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        view.layer.addSublayer(camera.preview)
        makeWebView()
        connect()
        if let folder = ProcessInfo.processInfo.environment["PRIME_ENSAYO"] {
            rehearsal = Rehearsal(folder: URL(fileURLWithPath: folder), under: webView, camera: camera, ear: ear)
        }
        load()
        // Al girar de un lado al otro el tamaño no cambia, así que nadie más avisa.
        NotificationCenter.default.addObserver(forName: UIDevice.orientationDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { self?.followScreen() }
        }
        stateTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.report() }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        camera.preview.frame = view.bounds
        CATransaction.commit()
        webView.frame = view.bounds
        followScreen()
    }

    private func followScreen() {
        if let screen = view.window?.windowScene?.interfaceOrientation { camera.turn(to: screen) }
    }

    private func makeWebView() {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        // Aquí la música empieza cuando se pide, no cuando se toca.
        config.mediaTypesRequiringUserActionForPlayback = []
        config.allowsPictureInPictureMediaPlayback = false
        config.applicationNameForUserAgent = "Version/27.0 Mobile/15E148 Safari/604.1 PrimeVision/\(version)"
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: Bridge.name)
        if let bytes = try? JSONSerialization.data(withJSONObject: info) {
            config.userContentController.addUserScript(WKUserScript(source: "window.__primeInfo=\(String(decoding: bytes, as: UTF8.self));", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        let web = WKWebView(frame: view.bounds, configuration: config)
        web.isOpaque = false
        web.backgroundColor = .clear
        web.underPageBackgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isInspectable = true
        view.addSubview(web)
        webView = web
        bridge.webView = web
        bridge.trustedHosts = Set([Self.home.host, page.host].compactMap { $0 })
    }

    private var version: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "" }

    private var info: Payload {
        [
            "version": version, "ios": UIDevice.current.systemVersion, "model": PhoneState.model,
            "battery": phone.battery, "thermal": phone.thermalLevel, "lowPower": ProcessInfo.processInfo.isLowPowerModeEnabled,
            "otherAudio": AVAudioSession.sharedInstance().secondaryAudioShouldBeSilencedHint,
            "cameras": (CameraController.hasUltra || rehearsing ? [["id": "ultra", "label": "Cámara ultra gran angular posterior"]] : []) + [["id": "wide", "label": "Cámara trasera"]],
        ]
    }

    private var rehearsing: Bool { ProcessInfo.processInfo.environment["PRIME_ENSAYO"] != nil }

    // MARK: - Órdenes de la página

    private func connect() {
        bridge.on("hello") { [unowned self] _, answer in
            answer(self.info)
            self.bridge.send("thermal", self.phone.thermal)
        }
        bridge.on("camera.start") { [unowned self] args, answer in
            let lens = args["lens"] as? String ?? "ultra"
            if let rehearsal = self.rehearsal {
                rehearsal.start(answer: answer)
                return
            }
            self.camera.start(lens: lens, fps: args["fps"] as? Int ?? 30, answer: answer)
        }
        bridge.on("camera.stop") { [unowned self] _, answer in
            self.rehearsal?.stop()
            self.camera.stop()
            answer([:])
        }
        bridge.on("camera.fps") { [unowned self] args, answer in self.camera.setFps(args["fps"] as? Int ?? 30, answer: answer) }
        bridge.on("camera.zoom") { [unowned self] args, answer in
            self.camera.setZoom(args["value"] as? Double ?? 1)
            answer([:])
        }
        bridge.on("camera.torch") { [unowned self] args, answer in self.camera.setTorch(args["on"] as? Bool ?? false, answer: answer) }
        bridge.on("camera.frame") { [unowned self] args, answer in self.camera.snapshot(width: max(64, min(1280, args["width"] as? Int ?? 320)), answer: answer) }

        bridge.on("hands.start") { [unowned self] args, answer in
            self.hands.set(count: args["count"] as? Int ?? 2)
            self.hands.set(enabled: true)
            answer(["ok": true])
        }
        bridge.on("hands.count") { [unowned self] args, answer in
            self.hands.set(count: args["count"] as? Int ?? 2)
            answer([:])
        }
        bridge.on("hands.stop") { [unowned self] _, answer in
            self.hands.set(enabled: false)
            answer([:])
        }

        bridge.on("ear.start") { [unowned self] _, answer in self.ear.start(answer: answer) }
        bridge.on("ear.stop") { [unowned self] _, answer in
            self.ear.stop()
            answer([:])
        }
        bridge.on("ear.journal") { [unowned self] _, answer in answer(["steps": self.ear.journal]) }
        bridge.on("ear.hush") { [unowned self] args, answer in
            self.ear.hush(args["on"] as? Bool ?? false)
            answer([:])
        }
        bridge.on("ear.pause") { [unowned self] args, answer in
            self.ear.set(pause: args["ms"] as? Double ?? 700)
            answer([:])
        }

        bridge.on("voice.list") { [unowned self] _, answer in answer(["voices": self.voice.list]) }
        bridge.on("voice.play") { [unowned self] args, answer in
            guard let id = args["id"] as? Int, let text = args["audio"] as? String, let data = Data(base64Encoded: text) else {
                answer(["outcome": "error"])
                return
            }
            self.voice.play(id: id, data: data, answer: answer)
        }
        bridge.on("voice.stop") { [unowned self] args, answer in
            if let id = args["id"] as? Int { self.voice.stop(id: id) }
            answer([:])
        }
        bridge.on("voice.say") { [unowned self] args, answer in
            self.voice.say(args["text"] as? String ?? "", voice: args["voice"] as? String ?? "", rate: args["rate"] as? Double ?? 0.91, pitch: args["pitch"] as? Double ?? 0.86, answer: answer)
        }
        bridge.on("voice.hush") { [unowned self] _, answer in
            self.voice.hush()
            answer([:])
        }

        camera.onFrame = { [hands] buffer, orientation, time in hands.process(buffer, orientation: orientation, captured: time) }
        camera.onState = { [bridge] state in bridge.send("camera", ["state": state]) }
        hands.onHands = { [bridge] json in bridge.send("hands", json: json) }
        ear.onEvent = { [bridge] event in bridge.send("ear", event) }
        phone.onChange = { [weak self] type, data in
            guard let self else { return }
            self.bridge.send(type, data)
            self.hands.hot = self.phone.thermalLevel >= 2
        }
    }

    /// Una vez por segundo, los números de verdad: para la página y para el diagnóstico.
    private func report() {
        let now = CACurrentMediaTime()
        let seconds = now - measuredAt
        measuredAt = now
        followScreen()
        let fps = camera.measuredFps()
        let read = hands.measured(over: seconds)
        if fps > 0.5 { bridge.send("tick", ["fps": fps]) }
        func short(_ value: Double) -> Double { (value * 10).rounded() / 10 }
        bridge.send("state", [
            "thermal": ["normal", "algo caliente", "caliente", "al límite"][phone.thermalLevel],
            "lowPower": ProcessInfo.processInfo.isLowPowerModeEnabled,
            "minutes": short(Date().timeIntervalSince(startedAt) / 60),
            "camera": short(fps), "hands": short(read.hz), "handMs": short(read.ms), "handError": hands.failure ?? "",
            "screen": view.window?.windowScene?.interfaceOrientation.rawValue ?? 0,
            "memory": PhoneState.memory.rounded(), "ear": ear.status, "crashes": crashes,
        ])
    }

    // MARK: - La página

    private func load() {
        retry?.removeFromSuperview()
        retry = nil
        // Siempre la última publicada, sin reinstalar nada.
        webView.load(URLRequest(url: page, cachePolicy: .reloadRevalidatingCacheData, timeoutInterval: 25))
    }

    private func offerRetry(_ error: Error) {
        guard retry == nil, (error as NSError).code != NSURLErrorCancelled else { return }
        let label = UILabel()
        label.text = "No llego a internet. La primera vez hace falta."
        label.textColor = .white
        label.font = .systemFont(ofSize: 19, weight: .medium)
        var look = UIButton.Configuration.filled()
        look.title = "Probar otra vez"
        look.cornerStyle = .capsule
        let button = UIButton(configuration: look, primaryAction: UIAction { [weak self] _ in self?.load() })
        let stack = UIStackView(arrangedSubviews: [label, button])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 18
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([stack.centerXAnchor.constraint(equalTo: view.centerXAnchor), stack.centerYAnchor.constraint(equalTo: view.centerYAnchor)])
        retry = stack
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { offerRetry(error) }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { offerRetry(error) }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if rehearsing { Rehearsal.runScript(in: webView) }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // Se quedó sin memoria: vuelve sola, y consta.
        crashes += 1
        ear.stop()
        camera.stop()
        hands.set(enabled: false)
        load()
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // Los marcos (YouTube, TikTok) van a lo suyo. La página principal no se mueve de aquí.
        guard action.targetFrame?.isMainFrame != false, let url = action.request.url else {
            decisionHandler(.allow)
            return
        }
        if action.targetFrame != nil, let host = url.host, bridge.trustedHosts.contains(host) {
            decisionHandler(.allow)
            return
        }
        if ["https", "http"].contains(url.scheme), action.navigationType == .linkActivated { UIApplication.shared.open(url) }
        decisionHandler(action.targetFrame == nil ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        nil
    }

    func webView(_ webView: WKWebView, requestDeviceOrientationAndMotionPermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(bridge.trustedHosts.contains(origin.host) ? .grant : .deny)
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        // La cámara y el micrófono los lleva la app: ninguna web los abre por su cuenta.
        decisionHandler(.deny)
    }
}
