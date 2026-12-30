import { L, spokenTime } from './voice/lines.js';

const first = (options) => (Array.isArray(options) ? options[0] : options);

/** Saluda, dice la hora y, si es muy tarde, lo comenta. */
export function greeting(date = new Date(), { pick = first, roll = Math.random } = {}) {
  const hour = date.getHours();
  const hello = hour >= 5 && hour < 12 ? L.morning : hour >= 12 && hour < 19 ? L.afternoon : L.evening;
  const parts = [pick(hello), spokenTime(hour, date.getMinutes())];
  if (hour < 5) parts.push(pick(L.late));
  else if (hour === 23) parts.push(pick(L.gettingLate));
  else if (roll() < 0.45) parts.push(pick(L.arrival));
  return parts.join(' ');
}

/** Lo que se dice de la batería según lo que queda. */
export function batteryLine({ percent, charging }, pick = first) {
  const { full, good, half, low, critical } = L.battery;
  const line = percent >= 95 ? full : percent >= 50 ? good : percent > 20 ? half : percent > 10 ? low : critical;
  return charging ? `${pick(percent > 20 ? line : half)} ${L.battery.charging}` : pick(line);
}

/**
 * Informe: solo cuenta lo que se ha comprobado. No usa el micrófono.
 * @param spoken la versión que se dice, solo con frases grabadas
 */
export function startupReport({ camera, hands, wantsCamera, wantsHands, persistent, battery = null }, { spoken = false, pick = first } = {}) {
  const parts = [];
  if (camera.state === 'live') parts.push(L.cameraOk);
  else if (camera.state === 'error') parts.push(!spoken && camera.error?.title ? `${camera.error.title}.` : L.cameraFailed);
  else if (!wantsCamera) parts.push(L.cameraChosenOff);
  else parts.push(L.cameraMissing);
  if (wantsHands && camera.state === 'live') {
    if (hands.status === 'ready') parts.push(L.handsReady);
    else if (hands.status === 'failed') parts.push(L.handsFailedReport);
    else parts.push(L.handsPending);
  }
  if (battery) parts.push(spoken ? batteryLine(battery, pick) : `Batería al ${battery.percent} %${battery.charging ? ', cargando' : ''}.`);
  if (!persistent) parts.push(L.noStorage);
  const ready = camera.state === 'live' && (!wantsHands || hands.status === 'ready') && persistent;
  return `${ready ? L.reportFine : L.report} ${parts.join(' ')}`;
}

/**
 * Voces masculinas en español que traen los sistemas de Apple, Google y Microsoft.
 * Las naturales van primero; las de la segunda lista suenan más sintéticas pero
 * vienen en cualquier iPhone sin descargar nada.
 */
const NATURAL = /\b(jorge|juan|diego|carlos|pablo|andr[eé]s|miguel|[aá]lvaro|enrique|ra[uú]l)\b/i;
const SYNTHETIC = /\b(reed|eddy|rocko|male|hombre|masculina)\b/i;

export function chooseVoice(voices, preferred = '') {
  const spanish = voices.filter((voice) => /^es([-_]|$)/i.test(voice.lang) && voice.localService);
  return (
    spanish.find((voice) => voice.name === preferred) ??
    spanish.find((voice) => NATURAL.test(voice.name)) ??
    spanish.find((voice) => SYNTHETIC.test(voice.name)) ??
    spanish[0] ??
    null
  );
}

/** Lo que tarda en decirse, por lo alto. En iOS el aviso de fin a veces no llega. */
const longest = (text) => 2500 + text.length * 110;

/**
 * Voz de salida. Usa solo voces instaladas en el teléfono: las que necesitan
 * servidor (`localService: false`) se descartan.
 */
export function createStartupVoice({ scope = globalThis, preferred = () => '', onError = () => {}, onChange = () => {} } = {}) {
  const synth = scope.speechSynthesis;
  const Utterance = scope.SpeechSynthesisUtterance;
  const supported = !!synth && typeof Utterance === 'function';
  const pending = new Map();

  function finish(utterance, outcome) {
    const entry = pending.get(utterance);
    if (!entry) return;
    pending.delete(utterance);
    clearTimeout(entry.timer);
    if (pending.size === 0) onChange(false);
    entry.resolve(outcome);
  }

  /** @returns {Promise<"ended"|"error"|"cancelled"|"timeout"|"unsupported">} */
  function say(text, { volume = 1, rate = 0.91 } = {}) {
    if (!supported) return Promise.resolve('unsupported');
    return new Promise((resolve) => {
      try {
        const utterance = new Utterance(text);
        utterance.lang = 'es-ES';
        utterance.rate = rate;
        utterance.volume = volume;
        utterance.pitch = 0.86;
        const voice = chooseVoice(synth.getVoices(), preferred());
        if (voice) {
          utterance.voice = voice;
          utterance.lang = voice.lang;
        }
        // El margen cuenta también lo que haya en cola por delante.
        const queued = [...pending.values()].reduce((sum, entry) => sum + longest(entry.text), 0);
        const timer = setTimeout(() => {
          // Sin fin de frase, iOS deja bloqueadas las siguientes: se vacía la cola.
          synth.cancel();
          finish(utterance, 'timeout');
        }, queued + longest(text));
        pending.set(utterance, { text, timer, resolve });
        utterance.onend = () => finish(utterance, 'ended');
        utterance.onerror = (event) => {
          const stopped = ['canceled', 'interrupted'].includes(event.error);
          if (!stopped) onError(event.error);
          finish(utterance, stopped ? 'cancelled' : 'error');
        };
        if (pending.size === 1) onChange(true);
        synth.speak(utterance);
      } catch (error) {
        onError(error.message);
        resolve('error');
      }
    });
  }

  return {
    supported,
    say,
    speak(text) {
      if (!supported) return false;
      say(text);
      return true;
    },
    voices: () => (supported ? synth.getVoices().filter((voice) => /^es([-_]|$)/i.test(voice.lang) && voice.localService) : []),
    current: () => (supported ? chooseVoice(synth.getVoices(), preferred()) : null),
    get speaking() {
      return pending.size > 0;
    },
    cancel() {
      if (supported) synth.cancel();
      for (const utterance of [...pending.keys()]) finish(utterance, 'cancelled');
    },
  };
}
