import WebKit

typealias Payload = [String: Any]
typealias Answer = (Payload) -> Void

/// Une la página con el teléfono. La página pide cosas por su nombre y espera la respuesta;
/// el teléfono le manda avisos con `send`.
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    static let name = "prime"
    weak var webView: WKWebView?
    /// Solo nuestra página puede pedir la cámara o el micrófono. Ni YouTube ni nadie más.
    var trustedHosts: Set<String> = []
    private var commands: [String: (Payload, @escaping Answer) -> Void] = [:]

    func on(_ command: String, _ run: @escaping (Payload, @escaping Answer) -> Void) {
        commands[command] = run
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, trustedHosts.contains(message.frameInfo.securityOrigin.host) else {
            replyHandler(nil, "sin permiso")
            return
        }
        guard let body = message.body as? Payload, let name = body["cmd"] as? String, let run = commands[name] else {
            replyHandler(nil, "orden desconocida")
            return
        }
        var answered = false
        run(body) { answer in
            DispatchQueue.main.async {
                guard !answered else { return }
                answered = true
                replyHandler(answer, nil)
            }
        }
    }

    func send(_ type: String, _ data: Payload) {
        guard JSONSerialization.isValidJSONObject(data), let bytes = try? JSONSerialization.data(withJSONObject: data) else { return }
        send(type, json: String(decoding: bytes, as: UTF8.self))
    }

    /// Para lo que va treinta veces por segundo: el texto ya viene hecho.
    func send(_ type: String, json: String) {
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript("window.__prime&&window.__prime(\"\(type)\",\(json))", completionHandler: nil)
        }
    }
}
