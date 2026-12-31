/**
 * Webs enteras dentro de las gafas. Cada una es una página aparte que abre la app de iPhone, por
 * debajo de esta y por encima de la cámara: aquí solo se dibuja el marco, con un hueco, y se le
 * dice al teléfono dónde queda ese hueco en cada momento.
 */
const NUMBERS = /matrix3d\(([^)]+)\)/;

/** La matriz que `space.js` le ha puesto a la ventana. */
export function matrixOf(element) {
  const found = NUMBERS.exec(element?.style.transform ?? '');
  return found ? found[1].split(',').map(Number) : null;
}

/**
 * Punto de pantalla → punto dentro de la ventana, desde su centro.
 * @param m la matriz; @param x, y desde el centro de la pantalla
 */
export function inside(m, x, y) {
  const [a, d, g, b, e, h, c, f, i] = [m[0], m[1], m[3], m[4], m[5], m[7], m[12], m[13], m[15]];
  const u = (e * i - f * h) * x + (c * h - b * i) * y + (b * f - c * e);
  const v = (f * g - d * i) * x + (a * i - c * g) * y + (c * d - a * f);
  const w = (d * h - e * g) * x + (b * g - a * h) * y + (a * e - b * d);
  return Math.abs(w) < 1e-9 ? null : { x: u / w, y: v / w };
}

/** Las ventanas web abiertas y lo que cuenta el teléfono de cada una. */
export function createWebShelf({ native, getStage, isClean = () => false }) {
  const open = new Map();
  let last = null;
  native.on('web', ({ id, ...state }) => {
    const entry = open.get(id);
    if (!entry) return;
    entry.state = { ...entry.state, ...state };
    entry.onState(entry.state);
  });

  /** Dónde está el hueco, en la forma que lo quiere el teléfono. */
  function placeOf({ element, hole, site }) {
    const m = matrixOf(element);
    const shown = m && !element.hidden && hole.isConnected && !isClean() && !['is-behind', 'is-veiled'].some((name) => element.classList.contains(name));
    if (!shown) return { on: false };
    // Medidas sin la perspectiva: es la matriz la que la pone.
    let [x, y] = [hole.offsetWidth / 2 - element.offsetWidth / 2, hole.offsetHeight / 2 - element.offsetHeight / 2];
    for (let node = hole; node && node !== element; node = node.offsetParent) {
      x += node.offsetLeft;
      y += node.offsetTop;
    }
    return { on: true, m, x, y, w: hole.offsetWidth, h: hole.offsetHeight, dim: element.classList.contains('is-shaded'), wide: (element.classList.contains('is-tall') && site.tall) || site.width };
  }

  return {
    /**
     * @param hole el hueco del marco por el que se ve la web
     * @returns mandos de esa web
     */
    async add(site, hole, onState) {
      const element = hole.closest('.window');
      const entry = { site, hole, element, onState, state: { loading: true, host: '' }, sent: '' };
      const { ok, message } = await native.ask('web.open', { id: site.id, url: site.url, width: site.width, desktop: Boolean(site.desktop), own: !site.plain });
      if (!ok) throw new Error(message ?? 'No se pudo abrir');
      open.set(site.id, entry);
      last = site.id;
      const ask = (cmd, args = {}) => {
        last = site.id;
        return native.ask(cmd, { id: site.id, ...args });
      };
      return {
        /** Punto de pantalla → fracción del hueco, de 0 a 1; null si cae fuera. */
        at(clientX, clientY) {
          const place = placeOf(entry);
          if (!place.on) return null;
          const { width, height } = getStage();
          const p = inside(place.m, clientX - width / 2, clientY - height / 2);
          if (!p) return null;
          const [x, y] = [(p.x - place.x) / place.w + 0.5, (p.y - place.y) / place.h + 0.5];
          return x < 0 || y < 0 || x > 1 || y > 1 ? null : { x, y };
        },
        tap: ({ x, y }) => ask('web.tap', { x, y }),
        scroll: ({ x, y }, by) => ask('web.scroll', { x, y, by }),
        type: (text) => ask('web.type', { text }),
        send: () => ask('web.send'),
        media: (action) => ask('web.media', { action }),
        go: (url) => ask('web.go', { url }),
        back: () => ask('web.back'),
        reload: () => ask('web.reload'),
        /** A pantalla completa y con el dedo: para entrar en una cuenta o escribir con el teclado. */
        front: () => ask('web.front'),
        close() {
          open.delete(site.id);
          if (last === site.id) last = [...open.keys()].at(-1) ?? null;
          native.ask('web.close', { id: site.id }).catch(() => {});
        },
        get state() {
          return entry.state;
        },
      };
    },
    /** La última que se usó: a la que van «escribe…», «baja» y «atrás». */
    get current() {
      return last;
    },
    get ids() {
      return [...open.keys()];
    },
    /** Una vez por fotograma, después de colocar las ventanas. Solo se avisa si algo se ha movido. */
    frame() {
      for (const [id, entry] of open) {
        const place = placeOf(entry);
        const text = place.on ? `${place.m.map((v) => v.toFixed(6))}|${place.x}|${place.y}|${place.w}|${place.h}|${place.dim}|${place.wide}` : 'off';
        if (text === entry.sent) continue;
        entry.sent = text;
        native.ask('web.place', { id, ...place }).catch(() => { entry.sent = ''; });
      }
    },
  };
}
