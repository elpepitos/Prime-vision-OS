import UIKit
import WebKit

/// Webs enteras dentro de las gafas: WhatsApp, Discord, YouTube… Cada una es una página aparte,
/// sin acceso a la cámara, al micrófono ni al puente de la app.
///
/// Van por encima de la cámara y por debajo de nuestra página, que dibuja el marco y el puntero.
final class WebShelf: NSObject, WKNavigationDelegate, WKUIDelegate {
    /// Con más, el iPhone se queda sin memoria y las cierra él.
    private static let most = 2
    /// Sus cuentas y cookies, separadas de las nuestras. Se borran con «Borrar mis datos».
    private static let store = UUID(uuidString: "5B0F2C1E-7B0A-4C55-9E7B-3A0B7D1C9A10")!

    private final class Page {
        let id: String
        let web: WKWebView
        /// Ancho con el que la página cree que se está viendo. Cambia al ponerla en vertical.
        var wide: CGFloat
        var watch: [NSKeyValueObservation] = []
        var error: String?
        var playing: Bool?
        var restarts = 0
        var place: (transform: CATransform3D, center: CGPoint, bounds: CGRect, radius: CGFloat)?
        init(id: String, web: WKWebView, wide: CGFloat) { (self.id, self.web, self.wide) = (id, web, wide) }
    }

    var onState: ((Payload) -> Void)?
    private let layer = UIView()
    private unowned let root: UIView
    private var pages: [String: Page] = [:]
    private var front: (page: Page, bar: UIView, host: UILabel)?
    private let version: String

    /// - Parameter above: la vista de la cámara; las webs van justo encima.
    init(in root: UIView, above camera: UIView, version: String) {
        (self.root, self.version) = (root, version)
        super.init()
        layer.frame = root.bounds
        layer.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        layer.isUserInteractionEnabled = false
        root.insertSubview(layer, aboveSubview: camera)
    }

    // MARK: - Abrir y cerrar

    /// El motor es el de Safari, con la versión del sistema. Además se presenta con su nombre, salvo
    /// donde la página solo admite una lista cerrada de navegadores y el motor sí cumple.
    private static func name(desktop: Bool, own: String?) -> String {
        let system = UIDevice.current.systemVersion.split(separator: ".").prefix(2).joined(separator: ".")
        let base = desktop ? "Version/\(system) Safari/605.1.15" : "Version/\(system) Mobile/15E148 Safari/604.1"
        return own.map { "\(base) PrimeVision/\($0)" } ?? base
    }

    func open(id: String, url: URL, width: CGFloat, desktop: Bool, own: Bool) -> Payload {
        close(id: id)
        guard pages.count < Self.most else { return ["ok": false, "message": "Ya hay \(Self.most) webs abiertas. Cierra una antes."] }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = WKWebsiteDataStore(forIdentifier: Self.store)
        config.allowsInlineMediaPlayback = true
        config.allowsPictureInPictureMediaPlayback = false
        config.mediaTypesRequiringUserActionForPlayback = []
        // A pantalla completa taparía las gafas.
        config.preferences.isElementFullscreenEnabled = false
        config.defaultWebpagePreferences.preferredContentMode = desktop ? .desktop : .mobile
        config.applicationNameForUserAgent = Self.name(desktop: desktop, own: own ? version : nil)
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: width, height: width * 0.56), configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsLinkPreview = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.isHidden = true
        let page = Page(id: id, web: web, wide: width)
        page.watch = [
            web.observe(\.title) { [weak self, weak page] _, _ in page.map { self?.tell($0) } },
            web.observe(\.url) { [weak self, weak page] _, _ in page.map { self?.tell($0) } },
            web.observe(\.isLoading) { [weak self, weak page] _, _ in page.map { self?.tell($0) } },
        ]
        pages[id] = page
        layer.addSubview(web)
        web.load(URLRequest(url: url))
        return ["ok": true]
    }

    func close(id: String) {
        guard let page = pages.removeValue(forKey: id) else { return }
        if front?.page === page { dismissFront() }
        page.watch = []
        page.web.stopLoading()
        page.web.removeFromSuperview()
    }

    func closeAll() { for id in pages.keys { close(id: id) } }

    func forget(done: @escaping () -> Void) {
        closeAll()
        let store = WKWebsiteDataStore(forIdentifier: Self.store)
        store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast, completionHandler: done)
    }

    private func tell(_ page: Page) {
        guard pages[page.id] === page else { return }
        let url = page.web.url
        var state: Payload = [
            "id": page.id, "host": url?.host ?? "", "secure": url?.scheme == "https",
            "title": page.web.title ?? "", "loading": page.web.isLoading, "back": page.web.canGoBack,
            "error": page.error ?? "", "hidden": page.web.isHidden, "restarts": page.restarts,
        ]
        if let playing = page.playing { state["playing"] = playing }
        onState?(state)
        if front?.page === page { front?.host.text = Self.address(url) }
    }

    private static func address(_ url: URL?) -> String {
        guard let url, let host = url.host else { return "" }
        return url.scheme == "https" ? "🔒 \(host)" : "No segura: \(host)"
    }

    // MARK: - Dónde se ve

    /// - Parameter args: `m`, la matriz que lleva el marco a su sitio; `x`, `y`, el centro del
    ///   hueco respecto al del marco; `w`, `h`, su tamaño.
    func place(_ args: Payload) {
        guard let page = (args["id"] as? String).flatMap({ pages[$0] }) else { return }
        guard args["on"] as? Bool == true, let m = args["m"] as? [Double], m.count == 16,
              let x = args["x"] as? Double, let y = args["y"] as? Double,
              let w = args["w"] as? Double, let h = args["h"] as? Double, w > 20, h > 20 else {
            page.place = nil
            if front?.page !== page { page.web.isHidden = true }
            return
        }
        if let wide = args["wide"] as? Double, wide >= 300, wide <= 1400 { page.wide = CGFloat(wide) }
        let small = CGFloat(w) / page.wide
        let frame = CATransform3D(m11: m[0], m12: m[1], m13: m[2], m14: m[3], m21: m[4], m22: m[5], m23: m[6], m24: m[7], m31: m[8], m32: m[9], m33: m[10], m34: m[11], m41: m[12], m42: m[13], m43: m[14], m44: m[15])
        // Primero se encoge, luego va a su hueco y después, con el marco, a la habitación.
        let inFrame = CATransform3DConcat(CATransform3DMakeScale(small, small, 1), CATransform3DMakeTranslation(x, y, 0))
        page.place = (CATransform3DConcat(inFrame, frame), CGPoint(x: layer.bounds.midX, y: layer.bounds.midY), CGRect(x: 0, y: 0, width: page.wide, height: (CGFloat(h) / small).rounded()), 20 / small)
        page.web.alpha = args["dim"] as? Bool == true ? 0.14 : 1
        if front?.page !== page { settle(page) }
    }

    private func settle(_ page: Page) {
        guard let place = page.place else {
            page.web.isHidden = true
            return
        }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        if page.web.bounds.size != place.bounds.size { page.web.bounds = place.bounds }
        page.web.center = place.center
        page.web.transform3D = place.transform
        page.web.layer.cornerRadius = place.radius
        page.web.layer.masksToBounds = true
        page.web.isHidden = false
        CATransaction.commit()
    }

    // MARK: - Con el dedo, a pantalla completa

    /// Para entrar en una cuenta o escribir con el teclado. La dirección la pone la app: una
    /// página no puede cambiarla para hacerse pasar por otra.
    func bringFront(id: String) {
        guard front == nil, let page = pages[id] else { return }
        let bar = UIView()
        bar.backgroundColor = UIColor(red: 0.07, green: 0.08, blue: 0.12, alpha: 1)
        let host = UILabel()
        host.font = .systemFont(ofSize: 16, weight: .semibold)
        host.textColor = .white
        host.textAlignment = .center
        host.adjustsFontSizeToFitWidth = true
        host.text = Self.address(page.web.url)
        var look = UIButton.Configuration.filled()
        look.title = "Volver a las gafas"
        look.cornerStyle = .capsule
        look.baseBackgroundColor = .white
        look.baseForegroundColor = .black
        let done = UIButton(configuration: look, primaryAction: UIAction { [weak self] _ in self?.dismissFront() })
        root.addSubview(bar)
        bar.addSubview(host)
        bar.addSubview(done)
        root.addSubview(page.web)
        page.web.layer.cornerRadius = 0
        page.web.transform3D = CATransform3DIdentity
        page.web.alpha = 1
        page.web.isHidden = false
        page.web.isUserInteractionEnabled = true
        front = (page, bar, host)
        layoutFront()
        host.accessibilityLabel = "Dirección"
    }

    func layoutFront() {
        guard let front else { return }
        let safe = root.safeAreaInsets
        let size = root.bounds.size
        front.bar.frame = CGRect(x: 0, y: 0, width: size.width, height: 50)
        let button = front.bar.subviews.last!
        let fit = button.sizeThatFits(CGSize(width: 300, height: 40))
        button.frame = CGRect(x: max(14, safe.left), y: 6, width: fit.width, height: 38)
        front.host.frame = CGRect(x: button.frame.maxX + 12, y: 6, width: size.width - button.frame.maxX - 12 - max(14, safe.right), height: 38)
        front.page.web.bounds = CGRect(x: 0, y: 0, width: size.width - safe.left - safe.right, height: size.height - 50)
        front.page.web.center = CGPoint(x: size.width / 2, y: 50 + (size.height - 50) / 2)
    }

    var isFront: Bool { front != nil }

    func dismissFront() {
        guard let (page, bar, _) = front else { return }
        front = nil
        page.web.endEditing(true)
        bar.removeFromSuperview()
        if pages[page.id] === page {
            layer.addSubview(page.web)
            settle(page)
        }
        tell(page)
    }

    // MARK: - La mano y la voz

    func run(_ id: String, _ call: String, _ args: [String: Any] = [:], answer: @escaping Answer) {
        guard let page = pages[id] else {
            answer(["ok": false])
            return
        }
        page.web.callAsyncJavaScript(Self.hand + "\nreturn \(call);", arguments: args, in: nil, in: .defaultClient) { [weak self] result in
            guard case .success(let value) = result, let data = value as? Payload else {
                answer(["ok": false])
                return
            }
            if let playing = data["playing"] as? Bool, page.playing != playing {
                page.playing = playing
                self?.tell(page)
            }
            answer(data)
        }
    }

    func go(id: String, to url: URL) {
        guard let page = pages[id] else { return }
        page.error = nil
        page.web.load(URLRequest(url: url))
    }

    func back(id: String) { pages[id]?.web.goBack() }

    func reload(id: String) { pages[id]?.web.reload() }

    #if DEBUG
    /// Solo en el ensayo: qué dice la página y cómo se ve, para comprobarlo sin iPhone.
    func words(id: String, done: @escaping (Payload) -> Void) {
        guard let web = pages[id]?.web else { return done(["ok": false]) }
        web.callAsyncJavaScript("return { ok: true, href: location.href, text: document.body.innerText.slice(0, 900), links: [...document.querySelectorAll('a,button,[role=button]')].map((e) => `${e.innerText.trim()} -> ${e.href ?? ''}`).slice(0, 14), spots: [...document.querySelectorAll('a,button,[role=button],input')].slice(0, 14).map((e) => { const r = e.getBoundingClientRect(); return [(e.innerText || e.type || '').trim().slice(0, 40), (r.left + r.width / 2) / innerWidth, (r.top + r.height / 2) / innerHeight]; }), width: innerWidth, screen: [screen.width, screen.height], touch: navigator.maxTouchPoints, ua: navigator.userAgent }", arguments: [:], in: nil, in: .defaultClient) { result in
            done((try? result.get()) as? Payload ?? ["ok": false])
        }
    }

    func photo(id: String, to file: String, done: @escaping (Bool) -> Void) {
        guard let web = pages[id]?.web else { return done(false) }
        web.takeSnapshot(with: nil) { image, _ in
            done((try? image?.jpegData(compressionQuality: 0.8)?.write(to: URL(fileURLWithPath: file))) != nil)
        }
    }
    #endif

    /// La mano dentro de una página ajena. Corre aparte de sus programas: ni la ven ni la tocan.
    private static let hand = """
    const CLICK = 'a[href],button,input,textarea,select,label,summary,video,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=switch],[role=row],[role=listitem],[role=gridcell],[contenteditable=true],[contenteditable=""],[onclick],[tabindex]';
    const WRITE = 'textarea,[contenteditable=true],[contenteditable=""],input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=password])';
    const spot = (fx, fy) => { const v = window.visualViewport; return { x: (v?.offsetLeft ?? 0) + fx * (v?.width ?? innerWidth), y: (v?.offsetTop ?? 0) + fy * (v?.height ?? innerHeight) }; };
    const deep = (x, y) => { let at = document.elementFromPoint(x, y); while (at?.shadowRoot) { const next = at.shadowRoot.elementFromPoint(x, y); if (!next || next === at) break; at = next; } return at; };
    const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && getComputedStyle(e).visibility !== 'hidden'; };
    const editable = (e) => e?.closest?.(WRITE) ?? null;
    const videos = () => [...document.querySelectorAll('video,audio')].filter((v) => v.readyState > 0 || v.currentSrc);
    const playing = () => videos().some((v) => !v.paused && !v.ended);
    function tap(fx, fy) {
      let { x, y } = spot(fx, fy);
      let at = deep(x, y);
      if (!at) return { ok: false };
      // El dedo en el aire no acierta como en el cristal: si no da en nada que se pulse, lo más cercano.
      if (!at.closest(CLICK)) {
        search: for (const r of [10, 20]) for (let i = 0; i < 8; i += 1) {
          const [nx, ny] = [x + r * Math.cos(i * Math.PI / 4), y + r * Math.sin(i * Math.PI / 4)];
          const near = deep(nx, ny);
          if (near?.closest(CLICK)) { [x, y, at] = [nx, ny, near]; break search; }
        }
      }
      const field = editable(at);
      const common = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0 };
      const pointer = { ...common, pointerId: 1, pointerType: 'mouse', isPrimary: true };
      at.dispatchEvent(new PointerEvent('pointerover', pointer));
      at.dispatchEvent(new MouseEvent('mouseover', common));
      at.dispatchEvent(new PointerEvent('pointermove', pointer));
      at.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, buttons: 1 }));
      at.dispatchEvent(new MouseEvent('mousedown', { ...common, buttons: 1, detail: 1 }));
      (field ?? at.closest('[tabindex],a[href],button'))?.focus({ preventScroll: true });
      at.dispatchEvent(new PointerEvent('pointerup', pointer));
      at.dispatchEvent(new MouseEvent('mouseup', { ...common, detail: 1 }));
      if (typeof at.click === 'function' && !(at instanceof SVGElement)) at.dispatchEvent(new MouseEvent('click', { ...common, detail: 1 }));
      else at.dispatchEvent(new MouseEvent('click', { ...common, detail: 1 }));
      return { ok: true, typing: Boolean(field), playing: playing() };
    }
    function scroll(fx, fy, by) {
      const { x, y } = spot(fx, fy);
      const can = (e) => e.scrollHeight > e.clientHeight + 8 && /auto|scroll|overlay/.test(getComputedStyle(e).overflowY);
      let at = deep(x, y);
      while (at && at !== document.body && at !== document.documentElement && !can(at)) at = at.parentElement ?? at.getRootNode()?.host ?? null;
      const own = at && at !== document.body && at !== document.documentElement;
      const box = own ? at : document.scrollingElement;
      const step = by * (own ? at.clientHeight : innerHeight);
      box.scrollBy({ top: step, behavior: Math.abs(by) > 0.4 ? 'smooth' : 'instant' });
      return { ok: true };
    }
    function writer() {
      const active = editable(document.activeElement);
      if (active && seen(active)) return active;
      // Sin haber elegido dónde, el cuadro de escribir de abajo: el del mensaje.
      return [...document.querySelectorAll('footer [contenteditable=true],[role=textbox][contenteditable=true],textarea')].filter(seen).at(-1) ?? null;
    }
    function type(text) {
      const field = writer();
      if (!field) return { ok: false };
      field.focus({ preventScroll: true });
      if (field.isContentEditable) {
        const selection = getSelection();
        if (!field.contains(selection.anchorNode)) { selection.selectAllChildren(field); selection.collapseToEnd(); }
      }
      const before = field.isContentEditable ? field.textContent : field.value;
      const words = (before && !/\\s$/.test(before) ? ' ' : '') + text;
      if (!document.execCommand('insertText', false, words) && !field.isContentEditable) {
        const kind = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
        Object.getOwnPropertyDescriptor(kind.prototype, 'value').set.call(field, before + words);
        field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: words }));
      }
      return { ok: true };
    }
    function send() {
      const button = [...document.querySelectorAll('button,[role=button]')].filter(seen).find((e) => /^(enviar|send|mandar)( |$)/i.test((e.getAttribute('aria-label') || e.title || '').trim()) || e.querySelector('[data-icon=send],[data-icon=wds-ic-send-filled]'));
      if (button) { button.click(); return { ok: true, by: 'button' }; }
      const field = writer();
      if (!field) return { ok: false };
      const key = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
      const free = field.dispatchEvent(new KeyboardEvent('keydown', key));
      field.dispatchEvent(new KeyboardEvent('keyup', key));
      if (free && field.form) field.form.requestSubmit();
      return { ok: true, by: 'enter' };
    }
    async function media(action) {
      const list = videos().sort((a, b) => (Number(!b.paused) - Number(!a.paused)) || (b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight));
      const it = list[0];
      if (!it) return { ok: false, found: false };
      if (action === 'pause') it.pause();
      else if (action === 'play') await it.play().catch(() => {});
      else if (action === 'mute') it.muted = true;
      else if (action === 'unmute') it.muted = false;
      else if (action === 'forward') it.currentTime += 10;
      else if (action === 'back' || action === 'rewind') it.currentTime -= 10;
      return { ok: true, found: true, playing: playing() };
    }
    """

    // MARK: - Navegación

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        guard let page = page(of: webView) else { return }
        page.error = nil
        tell(page)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { page(of: webView).map(tell) }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard let page = page(of: webView), (error as NSError).code != NSURLErrorCancelled, (error as NSError).code != 102 else { return }
        page.error = error.localizedDescription
        tell(page)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard let page = page(of: webView) else { return }
        // Una web muy pesada se cae y vuelve; si se cae dos veces, se dice y no se insiste.
        page.restarts += 1
        page.error = page.restarts > 2 ? "pesa demasiado para este teléfono" : nil
        tell(page)
        if page.restarts <= 2 { webView.reload() }
    }

    /// Solo páginas. Los enlaces que abren otras apps sacarían de las gafas y apagarían la cámara.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, preferences: WKWebpagePreferences, decisionHandler: @escaping (WKNavigationActionPolicy, WKWebpagePreferences) -> Void) {
        let scheme = action.request.url?.scheme ?? ""
        decisionHandler(["https", "http", "about", "blob", "data"].contains(scheme) ? .allow : .cancel, preferences)
    }

    /// Lo que pide ventana nueva se abre en la misma.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, ["https", "http"].contains(url.scheme) { webView.load(action.request) }
        return nil
    }

    /// El micrófono lo tiene JARVIS y la cámara, las gafas.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }

    func webView(_ webView: WKWebView, requestDeviceOrientationAndMotionPermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }

    private func page(of web: WKWebView) -> Page? { pages.values.first { $0.web === web } }
}
