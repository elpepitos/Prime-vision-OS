/**
 * Sonidos breves del juego, sintetizados al momento: no hay archivos que descargar.
 * iOS solo deja sonar si `unlock` se llama dentro de un toque real.
 */
export function createSounds({ enabled = () => true, make = () => new (globalThis.AudioContext ?? globalThis.webkitAudioContext)() } = {}) {
  let context = null;

  function unlock() {
    if (!enabled()) return;
    try {
      context ??= make();
      context.resume?.();
    } catch {
      context = null;
    }
  }

  /** Un tono que se apaga solo. */
  function tone(from, to, seconds, { type = 'sine', gain = 0.16, delay = 0 } = {}) {
    if (!enabled() || context?.state !== 'running') return;
    const t = context.currentTime + delay;
    const wave = context.createOscillator();
    const volume = context.createGain();
    wave.type = type;
    wave.frequency.setValueAtTime(from, t);
    wave.frequency.exponentialRampToValueAtTime(to, t + seconds);
    volume.gain.setValueAtTime(0.0001, t);
    volume.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    volume.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    wave.connect(volume).connect(context.destination);
    wave.start(t);
    wave.stop(t + seconds + 0.02);
  }

  const SCALE = [523.25, 587.33, 659.26, 783.99, 880];
  return {
    unlock,
    /** Cada corte de la racha sube un peldaño. */
    cut(streak) {
      const note = SCALE[Math.min(SCALE.length, Math.max(1, streak)) - 1];
      tone(note, note * 1.02, 0.28);
      tone(note * 2, note * 2.02, 0.16, { gain: 0.06 });
    },
    red() {
      tone(150, 52, 0.42, { type: 'triangle', gain: 0.3 });
    },
    count() {
      tone(440, 440, 0.12, { gain: 0.12 });
    },
    /** El visor de Stark al armarse: un barrido y tres notas, a la vez que las piezas. */
    visor() {
      tone(110, 520, 0.75, { type: 'triangle', gain: 0.07 });
      [659.26, 987.77, 1318.5].forEach((note, i) => tone(note, note, 0.3, { gain: 0.045, delay: 0.55 + i * 0.16 }));
    },
    /** Algo ha quedado marcado. */
    lock() {
      tone(1174.7, 1174.7, 0.09, { gain: 0.05 });
      tone(1760, 1760, 0.16, { gain: 0.05, delay: 0.08 });
    },
    end() {
      [392, 523.25, 659.26].forEach((note, i) => tone(note, note, 0.55, { gain: 0.11, delay: i * 0.12 }));
    },
  };
}
