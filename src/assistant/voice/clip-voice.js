import { CHIME, clipsOf } from './lines.js';

/**
 * La voz propia del asistente: grabaciones hechas de antemano y guardadas en un solo
 * archivo. Suena igual en todos los teléfonos, no necesita red después de la primera
 * vez y no envía nada a nadie.
 *
 * JARVIS tiene una sola voz. Lo que no esté grabado, lo que aún se descargue y lo que falle
 * se queda escrito en pantalla, sin sonido: que a media conversación hable otro es peor que
 * el silencio. La voz del teléfono, con la interfaz de `createStartupVoice`, solo suena si la
 * persona la elige en Ajustes.
 */
export const VOICE_PACK = new URL('../../../voice/jarvis-5.pack', import.meta.url);
export const VOICE_CACHE = 'jarvis-voz-5';
/** Lo más que se espera a una frase que todavía se está descargando. Después, se queda en pantalla. */
const PACK_WAIT_MS = 4000;
const RETRY_MS = 200;
/** Margen sobre la duración de una grabación: si no avisa de que acaba, se sigue. */
const CLIP_LIMIT_MS = 14_000;

/** Cabecera: 4 bytes con el largo del índice, el índice en JSON y los audios seguidos. */
export function readPack(buffer) {
  const size = new DataView(buffer).getUint32(0, true);
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const base = 4 + size;
  return new Map(Object.entries(index).map(([text, [at, length]]) => [text, [base + at, length]]));
}

/**
 * El archivo según va llegando. Pesa bastante y la primera vez tarda, así que cada frase
 * sirve en cuanto están todos sus bytes; `lines.js` pone delante las del encendido.
 */
export function createPack() {
  let bytes = new Uint8Array(0);
  let received = 0;
  let index = null;
  /** Lo que medirá entero: con eso se reserva el sitio una sola vez. */
  let total = Infinity;

  function grow(size) {
    if (size <= bytes.length) return;
    const next = new Uint8Array(size);
    next.set(bytes.subarray(0, received));
    bytes = next;
  }

  return {
    get received() {
      return received;
    },
    get complete() {
      return received >= total;
    },
    add(chunk) {
      if (!received) bytes = chunk;
      else {
        grow(received + chunk.length);
        bytes.set(chunk, received);
      }
      received += chunk.length;
      if (index || received < 4) return;
      const head = 4 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
      if (received < head) return;
      index = readPack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + head));
      total = Math.max(head, ...[...index.values()].map(([at, length]) => at + length));
      grow(total);
    },
    has(text) {
      const place = index?.get(text);
      return Boolean(place) && place[0] + place[1] <= received;
    },
    /** @returns {Uint8Array} una copia: el original se mueve al crecer */
    get(text) {
      const [at, length] = index.get(text);
      return bytes.slice(at, at + length);
    },
    all: () => bytes.subarray(0, received),
  };
}

/** Un silencio mínimo en WAV. Sirve para que iOS desbloquee el reproductor con el toque. */
export function silence() {
  const bytes = new Uint8Array(44 + 400);
  const view = new DataView(bytes.buffer);
  const text = (at, value) => [...value].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + 400, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, 'data');
  view.setUint32(40, 400, true);
  bytes.fill(128, 44);
  return bytes;
}

/** @param pack donde se deja lo que llega. @param onPart () => void, con cada trozo */
async function fetchPack(pack, onPart) {
  const take = (chunk) => {
    pack.add(chunk);
    onPart();
  };
  let cache = null;
  try {
    // Las grabaciones de versiones anteriores solo ocupan sitio.
    for (const name of await caches.keys()) if (name.startsWith('jarvis-voz-') && name !== VOICE_CACHE) await caches.delete(name);
    cache = await caches.open(VOICE_CACHE);
    const hit = await cache.match(VOICE_PACK.href);
    if (hit) return take(new Uint8Array(await hit.arrayBuffer()));
  } catch {
    // Navegación privada: se descarga cada vez.
  }
  const response = await fetch(VOICE_PACK);
  if (!response.ok) throw new Error(`voz ${response.status}`);
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) take(part.value);
  } else {
    take(new Uint8Array(await response.arrayBuffer()));
  }
  if (!pack.complete) throw new Error('voz incompleta');
  await cache?.put(VOICE_PACK.href, new Response(pack.all(), { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {});
}

/**
 * @param phone la voz del teléfono: respaldo y rodeo de iOS
 * @param enabled () => boolean, si la persona quiere esta voz
 * @param onSpeaking (habla) => void al empezar y al acabar del todo
 * @param speaker en la app de iPhone, quien hace sonar las grabaciones en lugar de la página
 */
export function createClipVoice({ phone, speaker = null, enabled = () => true, makeAudio = () => new Audio(), load = fetchPack, onError = () => {}, onSpeaking = () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let audio = null;
  let clipsPack = createPack();
  let loading = null;
  const arrivals = new Set();
  let turn = 0;
  let stopNow = null;
  let queue = Promise.resolve();
  let playing = 0;

  /** Se pide al abrir la app: mientras se lee la pantalla inicial da tiempo a llegar. */
  function prepare() {
    if (loading) return loading;
    const fresh = createPack();
    loading = load(fresh, () => {
      // Tras un corte se empieza de nuevo, sin perder lo que ya servía.
      if (fresh.received >= clipsPack.received) clipsPack = fresh;
      for (const check of arrivals) check();
    }).catch((error) => {
      loading = null;
      onError(error?.message ?? 'no disponible');
    });
    return loading;
  }

  /** Se cumple cuando se pueden decir, o cuando ya no va a llegar nada más. */
  function arrived(clips) {
    return new Promise((resolve) => {
      const check = () => {
        if (!clips.every((clip) => clipsPack.has(clip))) return;
        arrivals.delete(check);
        resolve();
      };
      arrivals.add(check);
      check();
      prepare().then(() => {
        arrivals.delete(check);
        resolve();
      });
    });
  }

  const clipUrl = (text) => URL.createObjectURL(new Blob([clipsPack.get(text)], { type: 'audio/mpeg' }));

  function player() {
    audio ??= Object.assign(makeAudio(), { preload: 'auto' });
    return audio;
  }

  /** Dentro de un toque real: sin esto, iOS no deja sonar nada después. */
  function unlock() {
    if (!enabled() || speaker) return;
    const element = player();
    const url = URL.createObjectURL(new Blob([silence()], { type: 'audio/wav' }));
    element.src = url;
    Promise.resolve(element.play()).catch(() => {}).finally(() => setTimeout(() => URL.revokeObjectURL(url), 1000));
  }

  function playOutside(text, token) {
    const sound = speaker.play(clipsPack.get(text));
    return new Promise((resolve) => {
      let timer = null;
      const finish = (outcome) => {
        clearTimeout(timer);
        if (stopNow === stop) stopNow = null;
        resolve(token === turn ? outcome : 'cancelled');
      };
      const stop = () => {
        sound.stop();
        finish('cancelled');
      };
      stopNow = stop;
      timer = setTimeout(() => finish('ended'), CLIP_LIMIT_MS);
      sound.done.then(finish);
    });
  }

  /** @returns {Promise<"ended"|"error"|"cancelled">} */
  function play(text, token) {
    if (speaker) return playOutside(text, token);
    const url = clipUrl(text);
    const element = player();
    return new Promise((resolve) => {
      let timer = null;
      const finish = (outcome) => {
        clearTimeout(timer);
        element.onended = null;
        element.onerror = null;
        if (stopNow === stop) stopNow = null;
        URL.revokeObjectURL(url);
        resolve(outcome);
      };
      const stop = () => {
        element.pause();
        finish('cancelled');
      };
      stopNow = stop;
      if (token !== turn) return finish('cancelled');
      element.onended = () => finish('ended');
      element.onerror = () => finish('error');
      timer = setTimeout(() => finish('ended'), CLIP_LIMIT_MS);
      element.src = url;
      Promise.resolve(element.play()).catch(() => finish('error'));
    });
  }

  /** @param full la versión escrita, con cifras y motivos: la voz del teléfono sí puede leerla */
  async function speakNow(text, full, token, onStart) {
    if (!enabled()) {
      onStart?.();
      return phone.say(full);
    }
    const clips = clipsOf(text);
    if (!clips) {
      onStart?.();
      onError(`sin grabar: ${text.slice(0, 60)}`);
      return 'ended';
    }
    if (!clips.every((clip) => clipsPack.has(clip))) await Promise.race([arrived(clips), wait(PACK_WAIT_MS)]);
    if (token !== turn) return 'cancelled';
    onStart?.();
    if (!clips.every((clip) => clipsPack.has(clip))) {
      onError('la grabación no ha llegado todavía');
      return 'ended';
    }
    for (const clip of clips) {
      let outcome = await play(clip, token);
      // Otro sonido puede cortar el arranque: se intenta una vez más antes de callar.
      if (outcome === 'error' && token === turn) {
        await wait(RETRY_MS);
        outcome = token === turn ? await play(clip, token) : 'cancelled';
      }
      if (token !== turn || outcome === 'cancelled') return 'cancelled';
      if (outcome === 'error') {
        onError('reproducción');
        return 'ended';
      }
    }
    return 'ended';
  }

  /** @param onStart cuando empieza a sonar, no cuando se encarga */
  function say(text, full = text, { onStart } = {}) {
    const token = turn;
    playing += 1;
    if (playing === 1) onSpeaking(true);
    const done = queue.then(() => (token === turn ? speakNow(text, full, token, onStart) : 'cancelled')).finally(() => {
      playing -= 1;
      if (playing === 0) onSpeaking(false);
    });
    queue = done.catch(() => {});
    return done;
  }

  /** El acorde de encendido va por su cuenta, para que la voz entre por encima. */
  function chime() {
    if (!enabled() || !clipsPack.has(CHIME)) return false;
    if (speaker) {
      speaker.play(clipsPack.get(CHIME));
      return true;
    }
    const url = clipUrl(CHIME);
    const element = makeAudio();
    element.src = url;
    element.onended = () => URL.revokeObjectURL(url);
    Promise.resolve(element.play()).catch(() => {});
    return true;
  }

  return {
    chime,
    get supported() {
      return phone.supported || enabled();
    },
    prepare,
    unlock,
    say,
    /** Por la voz del teléfono, a propósito. */
    sayByPhone: (text) => phone.say(text),
    /**
     * iOS 27 deja sordo el micrófono si justo antes no ha hablado el sintetizador del
     * sistema. Se le hace decir algo sin volumen; `voice-session` pasa a la versión que
     * se oye si con eso no basta.
     */
    prime: () => (phone.supported ? phone.say('sí', { volume: 0, rate: 1.6 }) : Promise.resolve('unsupported')),
    speak(text) {
      say(text);
      return true;
    },
    voices: () => phone.voices(),
    current: () => phone.current(),
    get speaking() {
      return playing > 0 || phone.speaking;
    },
    cancel() {
      turn += 1;
      queue = Promise.resolve();
      stopNow?.();
      phone.cancel();
    },
  };
}
