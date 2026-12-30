/**
 * Los puntos, pegados a los dedos.
 *
 * El modelo tarda: cuando dice dónde está la yema, la imagen ya va dos o tres cuadros por
 * delante y el punto queda atrás. Aquí se sigue la mano dentro de la propia imagen, comparando
 * trocitos de piel entre un cuadro y el siguiente, desde el que vio el modelo hasta el que se
 * está viendo. Cuesta décimas de milisegundo y no depende del ritmo del modelo, así que este
 * puede ir más despacio y calentar menos.
 *
 * Medido con manos grabadas, a 15 lecturas por segundo y 70 ms de retraso: con los dedos en
 * movimiento, el punto se quedaba a 25 píxeles y ahora a 11.
 */
export const GRID_W = 240;
const HALF = 3;
const SEARCH = 6;
/** Parecido mínimo de un trocito para fiarse de él. */
const TRUST = 0.25;
const SURE = 0.35;
/** Cuadros que se recuerdan: los que tarda el modelo en el peor caso, y alguno más. */
const MEMORY = 10;
const FADE_FRAMES = 24;
/** Entre dos cuadros más separados que esto ya no hay nada que comparar. */
const GAP = 4;

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

/** Dónde está en `b` lo que en `a` había alrededor de (ax, ay), empezando a buscar en (bx, by). */
export function matchPatch(a, b, w, h, ax, ay, bx, by) {
  const x0 = Math.round(ax);
  const y0 = Math.round(ay);
  if (x0 < HALF || y0 < HALF || x0 >= w - HALF || y0 >= h - HALF) return null;
  const cx = Math.round(bx);
  const cy = Math.round(by);
  const span = 2 * SEARCH + 1;
  const cost = new Float32Array(span * span).fill(Infinity);
  let best = Infinity;
  let at = -1;
  let sum = 0;
  let count = 0;
  for (let j = -SEARCH; j <= SEARCH; j += 1) {
    for (let i = -SEARCH; i <= SEARCH; i += 1) {
      const x = cx + i;
      const y = cy + j;
      if (x < HALF || y < HALF || x >= w - HALF || y >= h - HALF) continue;
      let diff = 0;
      for (let v = -HALF; v <= HALF; v += 1) {
        let p = (y0 + v) * w + x0 - HALF;
        let q = (y + v) * w + x - HALF;
        for (let u = 0; u <= 2 * HALF; u += 1, p += 1, q += 1) diff += Math.abs(a[p] - b[q]);
      }
      // A igual parecido, lo más cerca de donde se esperaba.
      diff += (Math.abs(i) + Math.abs(j)) * HALF * 0.8;
      const n = (j + SEARCH) * span + i + SEARCH;
      cost[n] = diff;
      sum += diff;
      count += 1;
      if (diff < best) {
        best = diff;
        at = n;
      }
    }
  }
  if (at < 0) return null;
  const col = at % span;
  const row = (at - col) / span;
  const edge = col === 0 || row === 0 || col === span - 1 || row === span - 1;
  // Entre píxel y píxel, por la forma del mínimo.
  const fine = (left, right) => {
    const bend = left - 2 * best + right;
    return Number.isFinite(bend) && bend > 0 ? Math.max(-0.5, Math.min(0.5, (left - right) / (2 * bend))) : 0;
  };
  return {
    dx: cx + col - SEARCH + (edge ? 0 : fine(cost[at - 1], cost[at + 1])) - x0,
    dy: cy + row - SEARCH + (edge ? 0 : fine(cost[at - span], cost[at + span])) - y0,
    quality: 1 - best / (sum / count),
    edge,
  };
}

/**
 * Un cuadro más. Los puntos que se han encontrado bien deciden cómo se ha movido la mano
 * entera (avance, giro y tamaño); encima, cada dedo pone lo suyo si se le ve claro.
 * @param points en píxeles de la rejilla; @param speed lo que se movió en el cuadro anterior
 */
export function advance(a, b, w, h, points, speed) {
  const found = points.map((p) => {
    const hit = matchPatch(a, b, w, h, p.x, p.y, p.x + speed.x, p.y + speed.y);
    return hit && !hit.edge && hit.quality > TRUST ? hit : null;
  });
  const clear = found.flatMap((hit, i) => (hit ? [i] : []));
  if (clear.length < 4) return { points: points.map((p) => ({ x: p.x + speed.x, y: p.y + speed.y })), speed, sure: false };
  const middle = { x: median(clear.map((i) => found[i].dx)), y: median(clear.map((i) => found[i].dy)) };
  const agree = clear.filter((i) => Math.hypot(found[i].dx - middle.x, found[i].dy - middle.y) < 4);
  let move = middle;
  let from = { x: 0, y: 0 };
  let grow = 0;
  let turn = 0;
  if (agree.length >= 5) {
    const mean = (pick) => agree.reduce((sum, i) => sum + pick(i), 0) / agree.length;
    from = { x: mean((i) => points[i].x), y: mean((i) => points[i].y) };
    move = { x: mean((i) => found[i].dx), y: mean((i) => found[i].dy) };
    let size = 0;
    for (const i of agree) {
      const [x, y] = [points[i].x - from.x, points[i].y - from.y];
      const [u, v] = [found[i].dx - move.x, found[i].dy - move.y];
      grow += x * u + y * v;
      turn += x * v - y * u;
      size += x * x + y * y;
    }
    grow = Math.max(-0.15, Math.min(0.15, grow / (size || 1)));
    turn = Math.max(-0.2, Math.min(0.2, turn / (size || 1)));
  }
  return {
    speed: move,
    sure: true,
    points: points.map((p, i) => {
      const [x, y] = [p.x - from.x, p.y - from.y];
      let dx = move.x + grow * x - turn * y;
      let dy = move.y + turn * x + grow * y;
      const hit = found[i];
      if (hit && hit.quality > SURE) {
        const [ex, ey] = [hit.dx - dx, hit.dy - dy];
        if (Math.hypot(ex, ey) < 7) {
          dx += ex * 0.6;
          dy += ey * 0.6;
        }
      }
      return { x: p.x + dx, y: p.y + dy };
    }),
  };
}

/** Guarda los últimos cuadros y lleva a cada mano de uno a otro. */
export class HandFollower {
  #frames = [];
  #hands = new Map();
  #w = GRID_W;
  #h = 135;
  /** Cambia cada vez que cambia algún punto. */
  version = 0;

  get size() {
    return { width: this.#w, height: this.#h };
  }

  /** Rapidez de la mano que más se mueve, en anchos de imagen por cuadro. */
  get motion() {
    let most = 0;
    for (const { speed, idle } of this.#hands.values()) if (idle < 8) most = Math.max(most, Math.hypot(speed.x, speed.y) / this.#w);
    return most;
  }

  get frames() {
    return this.#frames.length;
  }

  /**
   * Un cuadro nuevo en pantalla.
   * @param pixels RGBA de la rejilla. Basta el verde: es casi todo el brillo
   */
  push(number, pixels, width, height) {
    if (width !== this.#w || height !== this.#h) this.clear();
    [this.#w, this.#h] = [width, height];
    if (this.#frames.length && number - this.#frames.at(-1).number > GAP) this.#frames = [];
    this.version += 1;
    const spare = this.#frames.length >= MEMORY ? this.#frames.shift().gray : null;
    const gray = spare?.length === width * height ? spare : new Uint8Array(width * height);
    for (let i = 0, p = 1; i < gray.length; i += 1, p += 4) gray[i] = pixels[p];
    const last = this.#frames.at(-1);
    this.#frames.push({ number, gray });
    for (const [id, hand] of this.#hands) {
      hand.idle += 1;
      if (hand.idle > FADE_FRAMES) this.#hands.delete(id);
      else if (last) Object.assign(hand, advance(last.gray, gray, width, height, hand.points, hand.speed));
    }
  }

  /**
   * El modelo ha dicho dónde estaba la mano en el cuadro `number`. Se la trae hasta el de ahora.
   * @param points en fracción de la imagen de la cámara
   */
  set(id, points, number) {
    const before = this.#hands.get(id);
    let state = { points: points.map((p) => ({ x: p.x * this.#w, y: p.y * this.#h })), speed: before?.speed ?? { x: 0, y: 0 } };
    const start = this.#frames.findIndex((frame) => frame.number === number);
    if (start >= 0) {
      for (let i = start + 1; i < this.#frames.length; i += 1) state = advance(this.#frames[i - 1].gray, this.#frames[i].gray, this.#w, this.#h, state.points, state.speed);
    }
    this.#hands.set(id, { ...state, idle: 0 });
    this.version += 1;
  }

  /** Dónde está ahora, en fracción de la imagen, o null si no se la sigue. */
  get(id) {
    const hand = this.#hands.get(id);
    return hand ? hand.points.map((p) => ({ x: p.x / this.#w, y: p.y / this.#h })) : null;
  }

  drop(id) {
    this.#hands.delete(id);
  }

  clear() {
    this.#frames = [];
    this.#hands.clear();
    this.version += 1;
  }
}

/** Si leer la imagen cuesta más que esto, un cuadro sí y otro no; y si aun así pesa, se deja. */
const COSTLY_MS = 5;
const TOO_COSTLY_MS = 11;
const PATIENCE = 40;

/** Lee la imagen de la cámara en pequeño, una vez por cuadro y solo con una mano a la vista. */
export function createFrameReader({ video, follower = new HandFollower(), makeCanvas = () => document.createElement('canvas'), now = () => performance.now() }) {
  let canvas = null;
  let ctx = null;
  let cost = 0;
  let reads = 0;
  let every = 1;
  let off = false;

  return {
    follower,
    get stats() {
      return { ms: Math.round(cost * 10) / 10, every, off };
    },
    get active() {
      return !off;
    },
    /** @param number contador de cuadros presentados */
    read(number) {
      const { videoWidth: w, videoHeight: h } = video;
      if (off || !w || video.readyState < 2 || number % every) return false;
      const height = Math.round((GRID_W * h) / w);
      if (!canvas) {
        canvas = makeCanvas();
        ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      }
      if (canvas.width !== GRID_W || canvas.height !== height) {
        canvas.width = GRID_W;
        canvas.height = height;
      }
      const began = now();
      ctx.drawImage(video, 0, 0, GRID_W, height);
      follower.push(number, ctx.getImageData(0, 0, GRID_W, height).data, GRID_W, height);
      const spent = now() - began;
      cost = reads ? cost + (spent - cost) * 0.08 : spent;
      reads += 1;
      if (reads > PATIENCE && cost > COSTLY_MS) {
        if (cost > TOO_COSTLY_MS || every === 2) off = true;
        else every = 2;
        reads = 1;
        if (off) follower.clear();
      }
      return true;
    },
    reset() {
      follower.clear();
    },
  };
}
