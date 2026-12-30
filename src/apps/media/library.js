/** Los vídeos que la persona ha ido pegando. Se guardan en el teléfono y en ningún otro sitio. */
export const VIDEOS_KEY = 'pvos.videos';
const MAX = 40;

const same = (a, b) => a.kind === b.kind && a.id === b.id;
const valid = (item) => item && typeof item.id === 'string' && (item.kind === 'profile' ? /^@[\w.]{2,24}$/ : /^[\w-]{9,64}$/).test(item.id) && ['video', 'list', 'profile'].includes(item.kind);

export function createLibrary(storage, site) {
  const read = () => {
    try {
      return JSON.parse(storage?.getItem(VIDEOS_KEY) ?? '{}') ?? {};
    } catch {
      return {};
    }
  };
  const stored = read()[site];
  let items = (Array.isArray(stored) ? stored : []).filter(valid).slice(0, MAX);

  function save() {
    try {
      storage?.setItem(VIDEOS_KEY, JSON.stringify({ ...read(), [site]: items }));
    } catch {
      // Sin sitio donde guardar, la lista vale mientras la app siga abierta.
    }
  }

  return {
    get items() {
      return [...items];
    },
    /** Lo último que se pega va primero. */
    add({ kind, id, title = '', start = 0 }) {
      const known = items.find((item) => same(item, { kind, id }));
      const item = { kind, id, title: title || known?.title || '', ...(start ? { start } : {}) };
      items = [item, ...items.filter((other) => !same(other, item))].slice(0, MAX);
      save();
      return item;
    },
    /** El título lo da el reproductor cuando carga. */
    name(item, title) {
      const found = items.find((other) => same(other, item));
      if (!found || !title || found.title === title) return false;
      found.title = String(title).slice(0, 90);
      save();
      return true;
    },
    remove(item) {
      items = items.filter((other) => !same(other, item));
      save();
    },
    /** El que toca después o antes, dando la vuelta. */
    beside(item, step) {
      if (!items.length) return null;
      const at = item ? items.findIndex((other) => same(other, item)) : -1;
      return items[(((at + step) % items.length) + items.length) % items.length];
    },
  };
}
