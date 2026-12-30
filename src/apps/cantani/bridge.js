/**
 * El puente con la laptop. Cantani para Windows sabe qué suena allí (Spotify, YouTube, lo que
 * sea) y se lo cuenta a las gafas.
 *
 * Una web segura no puede hablar con otro aparato de la casa, así que el aviso pasa por ntfy.sh,
 * un servicio público de mensajes. Va cifrado con una clave que sale del código de emparejar:
 * por allí solo pasan bytes sin sentido.
 *
 * El mismo formato vive en `src/glasses.js` de Cantani para Windows. Si cambia uno, cambia el otro.
 */
export const RELAY = 'https://ntfy.sh/';
/** Sin letras que se confunden al copiarlas: ni 0 ni O, ni 1 ni I ni L. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LENGTH = 10;
const SALT = 'cantani-gafas-1';
const ROUNDS = 150_000;
/** Lo que tarda un aviso en llegar, sin contar relojes mal puestos. */
const USUAL_DELAY_MS = 200;
/** Pasado este tiempo sin noticias, lo último ya no dice qué suena. */
const OLD_MS = 20 * 60_000;

export function tidyCode(text) {
  const code = String(text ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  return code.length === LENGTH && [...code].every((char) => ALPHABET.includes(char)) ? code : null;
}
export const showCode = (code) => `${code.slice(0, 5)}-${code.slice(5)}`;

const bytes = (text) => new TextEncoder().encode(text);

export async function keysOf(code, { crypto = globalThis.crypto } = {}) {
  const base = await crypto.subtle.importKey('raw', bytes(code), 'PBKDF2', false, ['deriveBits']);
  // El canal y la clave salen de la misma cuenta lenta: conocer el canal no acorta el camino a la clave.
  const made = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(SALT), iterations: ROUNDS }, base, 512));
  const topic = `pvos${[...made.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  const key = await crypto.subtle.importKey('raw', made.slice(32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { topic, key };
}

export async function open(key, text, { crypto = globalThis.crypto } = {}) {
  const raw = Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, key, raw.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}

const text = (value, longest) => (typeof value === 'string' ? value.slice(0, longest) : '');
const number = (value) => (Number.isFinite(value) && value >= 0 ? value : 0);

/** Lo que llega de fuera se mira antes de usarlo. */
export function check(message) {
  if (message?.v !== 1 || !Number.isFinite(message.at)) return null;
  return { title: text(message.t, 200), artist: text(message.a, 200), duration: number(message.d), position: number(message.p), at: message.at, playing: message.on === true, app: text(message.app, 40) };
}

/**
 * @param onChange (estado) => void cada vez que la laptop dice algo
 */
export function createBridge({ makeStream = (url) => new EventSource(url), wall = () => Date.now(), now = () => performance.now(), onChange = () => {}, log = null } = {}) {
  let stream = null;
  let keys = null;
  let wanted = null;
  let last = null;
  let status = 'off';
  /** Diferencia más pequeña vista entre mi reloj y la hora que trae un aviso recién salido. */
  let skew = null;
  let heard = false;

  function set(next) {
    if (next === status) return;
    status = next;
    onChange(last);
  }

  async function receive(data, live) {
    let message = null;
    let sent = NaN;
    try {
      const wrapped = JSON.parse(data);
      sent = wrapped.time * 1000 + 500;
      message = check(await open(keys.key, wrapped.message));
    } catch {
      return; // De otra versión, o alguien que ha escrito en el canal sin la clave.
    }
    // Al volver a conectar, el servicio repite el último: ya se sabe.
    if (!message || (last && message.at <= last.at)) return;
    const gap = wall() - message.at;
    if (live) skew = skew === null ? gap : Math.min(skew, gap);
    // Relojes que no están de acuerdo: se corrige solo si es más de lo que tarda un aviso.
    // Sin ninguno recién salido con que comparar, vale la hora del servicio, que va por segundos.
    const off = skew !== null ? skew - USUAL_DELAY_MS : sent - message.at;
    const age = Math.max(0, gap - (Math.abs(off) > (skew !== null ? 500 : 1500) ? off : 0));
    last = { ...message, measuredAt: now() - age };
    if (!heard) log?.info('cantani', 'La laptop habla');
    heard = true;
    onChange(last);
  }

  function connect() {
    if (stream || !keys) return;
    let opened = now();
    set('connecting');
    stream = makeStream(`${RELAY}${keys.topic}/sse?since=latest`);
    stream.addEventListener('open', () => {
      opened = now();
      set('listening');
    });
    // Lo que llega nada más conectar es el último aviso guardado, no uno de ahora.
    stream.addEventListener('message', (event) => receive(event.data, now() - opened > 2500));
    stream.addEventListener('error', () => set('connecting'));
  }

  function close() {
    stream?.close();
    stream = null;
  }

  return {
    get status() {
      return status;
    },
    /** La laptop ha dicho algo desde que se puso el código. */
    get heard() {
      return heard;
    },
    async use(code) {
      wanted = code;
      close();
      keys = null;
      last = null;
      skew = null;
      heard = false;
      if (!code) {
        set('off');
        return;
      }
      const made = await keysOf(code);
      if (wanted !== code) return;
      keys = made;
      connect();
      log?.info('cantani', 'Esperando a la laptop');
    },
    /** Con la app fuera de la vista no hace falta estar conectado. */
    sleep: close,
    wake: connect,
    /** Lo que suena en la laptop, para el director. */
    source() {
      if (!last?.title || now() - last.measuredAt > Math.max(OLD_MS, last.duration)) return null;
      const passed = last.playing ? now() - last.measuredAt : 0;
      // La canción ya se acabó y nadie ha dicho nada más.
      if (last.duration && last.position + passed > last.duration + 8000) return null;
      const { title, artist, duration, position, measuredAt, playing, app } = last;
      // De un navegador puede venir cualquier vídeo: se busca su letra, pero no enciende nada solo.
      const isMusicApp = /spotify|music|deezer|tidal/i.test(app);
      return { id: `laptop:${artist}|${title}`, title, artist, duration, position, measuredAt, playing, loose: !isMusicApp, auto: isMusicApp, app };
    },
  };
}
