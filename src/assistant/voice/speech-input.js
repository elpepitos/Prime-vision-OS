/**
 * Reconocimiento de voz del navegador, detrás del contrato `speechIn`.
 *
 * `local: false` porque es la verdad: el navegador puede enviar el audio a los
 * servidores de su fabricante (Apple en Safari, Google en Chrome). La app nunca
 * toca ese audio; solo recibe texto. ModuleRack exige permiso para activarlo.
 *
 * Una instancia nueva por escucha y una sola frase cada vez (`continuous: false`):
 * en Safari de iOS es la única forma que aguanta varias escuchas seguidas.
 */
export function createSpeechInput({ scope = globalThis } = {}) {
  const Recognition = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
  let current = null;

  return {
    id: 'navegador',
    name: 'Dictado del navegador',
    local: false,
    supported: typeof Recognition === 'function',

    /**
     * @param handlers
     *   onOpen()  el micrófono está abierto de verdad
     *   onSound() ha llegado algún sonido
     *   onPartial(text)
     *   onFinal(alternatives) lista de textos, del más al menos probable
     *   onError(code)
     *   onEnd()   el micrófono se ha cerrado. Siempre llega, y siempre el último
     */
    start({ lang = 'es-ES', onOpen, onSound, onPartial, onFinal, onError, onEnd } = {}) {
      if (typeof Recognition !== 'function') throw new Error('Este navegador no reconoce voz');
      if (current) throw new Error('Ya hay una escucha en marcha');
      const recognition = new Recognition();
      recognition.lang = lang;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 3;

      let opened = false;
      let partial = '';
      let delivered = false;
      const open = () => {
        if (opened) return;
        opened = true;
        onOpen?.();
      };
      const deliver = (texts) => {
        if (delivered) return;
        delivered = true;
        onFinal?.(texts);
      };

      recognition.onstart = open;
      recognition.onaudiostart = open;
      recognition.onsoundstart = () => onSound?.();
      recognition.onspeechstart = () => onSound?.();
      recognition.onresult = (event) => {
        const results = [...event.results];
        const last = results.at(-1);
        if (!last) return;
        if (last.isFinal) {
          deliver([...last].map((option) => option.transcript.trim()).filter(Boolean));
          return;
        }
        partial = results.map((result) => result[0].transcript).join(' ').trim();
        onSound?.();
        onPartial?.(partial);
      };
      recognition.onerror = (event) => onError?.(event.error);
      recognition.onend = () => {
        if (current === recognition) current = null;
        // Safari cierra a veces sin marcar nada como definitivo: vale lo último oído.
        if (partial) deliver([partial]);
        onEnd?.();
      };
      current = recognition;
      try {
        recognition.start();
      } catch (error) {
        current = null;
        throw error;
      }
    },

    /** Cierra el micrófono y descarta lo que estuviera a medias. */
    stop() {
      try {
        current?.abort();
      } catch {
        // Ya estaba cerrado.
      }
    },

    get open() {
      return current !== null;
    },
  };
}
