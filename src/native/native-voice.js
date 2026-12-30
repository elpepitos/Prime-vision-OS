import { chooseVoice } from '../assistant/startup-voice.js';

/** Sin noticias del teléfono pasado este margen, se da la frase por dicha. */
const longest = (text) => 2500 + text.length * 110;

const toBase64 = (bytes) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

/** Las grabaciones de JARVIS por el altavoz del iPhone: suenan aunque esté en silencio y sobre la música. */
export function createNativeSpeaker(native) {
  let serial = 0;
  return {
    /** @returns {{ done: Promise<"ended"|"error"|"cancelled">, stop: () => void }} */
    play(bytes) {
      serial += 1;
      const id = serial;
      const done = native.ask('voice.play', { id, audio: toBase64(bytes) }).then(({ outcome }) => outcome ?? 'error', () => 'error');
      return { done, stop: () => void native.ask('voice.stop', { id }).catch(() => {}) };
    },
  };
}

/** Lo que no está grabado, con las voces del iPhone. Misma forma que `createStartupVoice`. */
export function createNativeSpeech({ native, preferred = () => '', onError = () => {}, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  let voices = [];
  let speaking = 0;
  native.ask('voice.list').then(({ voices: list }) => { voices = (list ?? []).map((voice) => ({ ...voice, localService: true })); }).catch(() => {});
  const current = () => chooseVoice(voices, preferred());

  async function say(text, { volume = 1, rate = 0.91 } = {}) {
    if (!volume) return 'ended';
    speaking += 1;
    const asked = native.ask('voice.say', { text, voice: current()?.id ?? '', rate, pitch: 0.86 }).then(({ outcome }) => outcome ?? 'error', () => 'error');
    const outcome = await Promise.race([asked, wait(longest(text)).then(() => 'timeout')]);
    speaking -= 1;
    if (outcome === 'error') onError('voz del iPhone');
    return outcome;
  }

  return {
    supported: true,
    say,
    speak(text) {
      say(text);
      return true;
    },
    voices: () => voices,
    current,
    get speaking() {
      return speaking > 0;
    },
    cancel: () => void native.ask('voice.hush').catch(() => {}),
  };
}
