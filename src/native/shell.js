const handlerOf = (scope) => scope.webkit?.messageHandlers?.prime ?? null;

/** ¿Sabe hacer esto la app instalada? La página se actualiza sola; la app, no. */
export const can = (native, feature) => Boolean(native?.info?.features?.includes(feature));

/** ¿Esta página está abierta dentro de la app de iPhone? */
export const insideApp = (scope = globalThis) => handlerOf(scope) !== null;

/**
 * La app de iPhone. Cuando esta misma web se abre dentro de ella, la cámara, las manos, la
 * voz y la linterna las lleva el teléfono, con los chips que Apple reserva para eso, y aquí
 * solo queda la interfaz. En un navegador corriente no hay nada de esto y `connectNative`
 * devuelve null: todo sigue como siempre.
 *
 * De ida, `ask(orden, datos)`: promesa con la respuesta. De vuelta, `on(aviso, fn)`.
 */
export function connectNative(scope = globalThis) {
  const handler = handlerOf(scope);
  if (!handler) return null;
  const listeners = new Map();
  let info = Object.freeze({ ...(scope.__primeInfo ?? {}) });
  let state = {};

  const tell = (type, data) => {
    for (const fn of [...(listeners.get(type) ?? [])]) {
      try {
        fn(data);
      } catch (error) {
        scope.console?.error?.('iPhone', type, error);
      }
    }
  };
  scope.__prime = (type, data) => {
    if (type === 'state') state = data;
    tell(type, data);
  };

  const native = {
    get info() {
      return info;
    },
    /** Lo último que ha contado el teléfono: temperatura, ritmos y oído. */
    get state() {
      return state;
    },
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type).delete(fn);
    },
    async ask(cmd, args = {}) {
      return (await handler.postMessage({ cmd, ...args })) ?? {};
    },
  };
  native.ask('hello').then((answer) => { info = Object.freeze({ ...info, ...answer }); }).catch(() => {});
  return native;
}

/** Batería con la misma forma que la del navegador, que en Safari no existe. */
export function nativeBattery(native) {
  const manager = new EventTarget();
  const read = ({ battery } = {}) => battery && { level: battery.level, charging: battery.charging };
  Object.assign(manager, read(native.info) ?? { level: 1, charging: true });
  native.on('battery', (now) => {
    const [level, charging] = [manager.level, manager.charging];
    Object.assign(manager, now);
    if (now.level !== level) manager.dispatchEvent(new Event('levelchange'));
    if (now.charging !== charging) manager.dispatchEvent(new Event('chargingchange'));
  });
  return { getBattery: async () => manager };
}
