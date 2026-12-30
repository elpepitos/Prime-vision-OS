/**
 * Batería, donde el navegador la enseña. Safari no lo hace en ningún iPhone, así que
 * ahí `read()` devuelve null y nadie inventa un número.
 */
const WARN_AT = [20, 10, 5];

export function createBattery({ nav = globalThis.navigator, onLow = () => {}, onChange = () => {} } = {}) {
  let manager = null;
  let warned = Infinity;

  const read = () => (manager ? { percent: Math.round(manager.level * 100), charging: manager.charging } : null);

  /** Un aviso por escalón y por descarga: repetirlo no carga el teléfono. */
  function check() {
    const now = read();
    onChange(now);
    if (now.charging) {
      warned = Infinity;
      return;
    }
    const step = WARN_AT.findLast((limit) => now.percent <= limit);
    if (step !== undefined && step < warned) {
      warned = step;
      onLow(now);
    }
  }

  return {
    supported: typeof nav?.getBattery === 'function',
    read,
    async start() {
      if (typeof nav?.getBattery !== 'function') return null;
      try {
        manager = await nav.getBattery();
      } catch {
        return null;
      }
      manager.addEventListener('levelchange', check);
      manager.addEventListener('chargingchange', check);
      onChange(read());
      return read();
    },
    /** Desde aquí se avisa. Se llama cuando la persona ya puede oírlo. */
    watch: () => manager && check(),
  };
}
