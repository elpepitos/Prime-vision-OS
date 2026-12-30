/**
 * Suaviza los recuadros de movimiento entre lecturas para que no parpadeen.
 * No es seguimiento de personas: no asigna identidad ni la conserva.
 */
export class RegionSmoother {
  #items = [];
  #holdMs;

  constructor({ holdMs = 450 } = {}) {
    this.#holdMs = holdMs;
  }

  update(regions, t) {
    const free = new Set(this.#items);
    for (const region of regions) {
      const cx = region.x + region.w / 2;
      const cy = region.y + region.h / 2;
      let match = null;
      let best = 0.22;
      for (const item of free) {
        const d = Math.hypot(item.to.x + item.to.w / 2 - cx, item.to.y + item.to.h / 2 - cy);
        if (d < best) {
          best = d;
          match = item;
        }
      }
      if (match) {
        free.delete(match);
        match.to = region;
        match.seen = t;
      } else {
        this.#items.push({ now: { ...region }, to: region, seen: t, born: t });
      }
    }
  }

  /** Avanza la transición y devuelve lo que hay que dibujar. */
  step(t, dt) {
    this.#items = this.#items.filter((item) => t - item.seen < this.#holdMs);
    const k = 1 - Math.exp(-dt / 70);
    return this.#items.map((item) => {
      for (const key of ['x', 'y', 'w', 'h']) item.now[key] += (item.to[key] - item.now[key]) * k;
      const alpha = 1 - Math.max(0, (t - item.seen) / this.#holdMs - 0.4) / 0.6;
      return { ...item.now, share: item.to.share, alpha, age: t - item.born };
    });
  }

  clear() {
    this.#items = [];
  }
}
