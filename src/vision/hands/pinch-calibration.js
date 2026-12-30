import { handSize, knuckles, pinchGap } from './hand-features.js';
import { DEFAULT_PROFILE } from './pinch-detector.js';

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[sorted.length >> 1] : 0;
};
const quantile = (values, q) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
};
const spread = (values) => {
  const middle = median(values);
  // Desviación robusta: una lectura disparatada no estropea la calibración.
  return 1.4826 * median(values.map((value) => Math.abs(value - middle)));
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const PINCHES_NEEDED = 5;
const OPEN_MS = 1500;
const LIMIT_MS = 45_000;

/**
 * Aprende la pinza de una persona concreta.
 *
 *  1. "open": mano abierta y apuntando durante 1,5 s. Da la separación en reposo.
 *  2. "pinch": cinco pinzas. No se usan los umbrales actuales, que son justo lo
 *     que se pone en duda: se detectan valles y crestas relativos a esa persona.
 *
 * De ahí salen cuatro cosas: qué medida la distingue mejor (imagen o espacio),
 * los dos umbrales, cuánto mueve la mano al pulsar y cuánto tarda en cerrar.
 */
export class PinchCalibration {
  #samples = [];
  #openSince = null;
  #restGap = null;
  #valleys = [];
  #peaks = [];
  #extreme = null;
  #direction = 'closing';
  #startedAt = null;
  step = 'waiting';
  result = null;
  problem = null;

  get count() {
    return this.#valleys.length;
  }

  /** @param hand { points, world } en píxeles, o null si no se ve */
  update(hand, t) {
    if (this.step === 'done' || this.step === 'failed') return this.step;
    this.#startedAt ??= t;
    if (t - this.#startedAt > LIMIT_MS) return this.#fail('Se acabó el tiempo');
    if (!hand) {
      if (this.step === 'open') this.#restart();
      return this.step;
    }

    const gap = pinchGap(hand.points, hand.world);
    const sample = {
      t,
      image: gap.image,
      space: gap.space,
      both: (gap.image + gap.space) / 2,
      size: handSize(hand.points),
      base: knuckles(hand.points),
    };

    if (this.step === 'waiting') {
      this.step = 'open';
      this.#openSince = t;
    }
    this.#samples.push(sample);
    if (this.step === 'open') return this.#watchOpen(t);
    return this.#watchPinches(sample);
  }

  #restart() {
    this.step = 'waiting';
    this.#samples = [];
  }

  #watchOpen(t) {
    if (t - this.#openSince < OPEN_MS) return this.step;
    const gaps = this.#samples.map((sample) => sample.both);
    // Hay quien empieza a pellizcar sin esperar: cuenta lo más abierto, no lo típico.
    this.#restGap = quantile(gaps, 0.8);
    if (this.#restGap < 0.42) {
      // Aún con los dedos juntos: se espera a que los separe.
      this.#samples.shift();
      this.#openSince = this.#samples[0]?.t ?? t;
      return this.step;
    }
    this.#extreme = { value: this.#restGap, sample: this.#samples.at(-1) };
    this.step = 'pinch';
    return this.step;
  }

  /** Un giro cuenta cuando recorre un cuarto de la separación en reposo. */
  #watchPinches(sample) {
    const swing = this.#restGap * 0.25;
    const { value } = this.#extreme;
    if (this.#direction === 'closing') {
      if (sample.both < value) this.#extreme = { value: sample.both, sample };
      else if (sample.both > value + swing && value < this.#restGap - swing) {
        this.#valleys.push(this.#extreme.sample);
        this.#extreme = { value: sample.both, sample };
        this.#direction = 'opening';
      }
    } else if (sample.both > value) {
      this.#extreme = { value: sample.both, sample };
    } else if (sample.both < value - swing) {
      this.#peaks.push(this.#extreme.sample);
      this.#extreme = { value: sample.both, sample };
      this.#direction = 'closing';
    }
    if (this.#valleys.length >= PINCHES_NEEDED && this.#direction === 'opening') this.#finish();
    return this.step;
  }

  #finish() {
    const wide = median(this.#peaks.map((sample) => sample.both)) || this.#restGap;
    const rest = this.#samples.filter((sample) => sample.t < this.#openSince + OPEN_MS && sample.both > wide * 0.85);
    const opened = [...rest.filter((_, i) => i % 3 === 0), ...this.#peaks];
    const separation = (key) => {
      const closed = this.#valleys.map((sample) => sample[key]);
      const open = opened.map((sample) => sample[key]);
      return Math.max(0, (median(open) - median(closed)) / (spread(open) + spread(closed) + 0.03));
    };
    const image = separation('image');
    const space = separation('space');
    if (Math.max(image, space) < 2.2) {
      return this.#fail('No distingo tus dedos abiertos de los cerrados. Acércate un poco, busca más luz y separa más los dedos');
    }

    // Pesa más la medida que mejor separa; ninguna se queda a cero.
    const mix = clamp(image ** 2 / (image ** 2 + space ** 2), 0.15, 0.85);
    const value = (sample) => sample.image * mix + sample.space * (1 - mix);
    const closed = quantile(this.#valleys.map(value), 0.8);
    const open = quantile(opened.map(value), 0.2);
    const range = open - closed;
    if (range < 0.1) return this.#fail('La diferencia entre abrir y cerrar es muy pequeña. Separa más los dedos entre pinza y pinza');

    this.result = Object.freeze({
      close: Math.round((closed + range * 0.38) * 1000) / 1000,
      open: Math.round((closed + range * 0.66) * 1000) / 1000,
      mix: Math.round(mix * 100) / 100,
      ...this.#habits(),
      quality: Math.round(Math.max(image, space) * 10) / 10,
      pinches: this.#valleys.length,
    });
    this.step = 'done';
    return this.step;
  }

  /** Cuánto se desplaza la mano y cuánto tarda en cerrarse en cada pinza. */
  #habits() {
    const drifts = [];
    const closings = [];
    for (const valley of this.#valleys) {
      const around = this.#samples.filter((sample) => Math.abs(sample.t - valley.t) < 260);
      drifts.push(Math.max(...around.map((s) => Math.hypot(s.base.x - valley.base.x, s.base.y - valley.base.y))) / valley.size);
      const before = this.#samples.filter((sample) => sample.t < valley.t && valley.t - sample.t < 600);
      const start = before.findLast((sample) => sample.both > this.#restGap * 0.85);
      if (start) closings.push(valley.t - start.t);
    }
    return {
      slack: Math.round(clamp(quantile(drifts, 0.8) * 1.8, 0.25, 0.7) * 100) / 100,
      aimMs: Math.round(clamp(closings.length ? median(closings) + 40 : DEFAULT_PROFILE.aimMs, 100, 320)),
    };
  }

  #fail(problem) {
    this.problem = problem;
    this.step = 'failed';
    return this.step;
  }
}
