import { h } from './dom.js';

/** Huesos de la mano según los 21 puntos de MediaPipe. */
export const BONES = Object.freeze([
  [0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 13, 17], [9, 10, 11, 12], [13, 14, 15, 16], [0, 17, 18, 19, 20],
]);
export const TIPS = Object.freeze([4, 8, 12, 16, 20]);

/** Sin poder seguir la imagen, lo que se adelanta cada punto para alcanzarla. */
const AHEAD_MS = 120;
const FADE_MS = 160;
const NEAR_MS = 60;

const palmOf = (points) => ({ x: (points[0].x + points[5].x + points[17].x) / 3, y: (points[0].y + points[5].y + points[17].y) / 3 });

/**
 * Las diez yemas, cada una en su dedo. Azules; el pulgar y el índice se ponen verdes al
 * tocarse, y se ve venir la pulsación.
 *
 * Entre una lectura del modelo y la siguiente, los puntos van con la imagen (`follower`): se
 * mueven cuando ella cambia, ni antes ni después. Si el teléfono no puede leerla, avanzan a la
 * velocidad de la palma, que es más estable que la de cada dedo.
 *
 * @param follower seguimiento en la imagen; `toFrame` y `toScreen` pasan de una medida a otra
 */
export function createHandOverlay({ getStage, follower = null, toFrame = (p) => p, toScreen = (p) => p }) {
  const canvas = h('canvas', { class: 'hand-overlay', 'aria-hidden': 'true', hidden: true });
  const ctx = canvas.getContext('2d');
  const hands = new Map();
  let drawn = false;
  let drawnAt = null;

  function wipe() {
    drawnAt = null;
    if (!drawn) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.hidden = true;
    drawn = false;
  }

  /**
   * @param frame lo que sabe el controlador
   * @param taken cuándo se tomó esa imagen
   * @param number qué cuadro de la cámara era
   */
  function update(frame, taken, number = null) {
    for (const id of hands.keys()) if (!frame.hands.some((hand) => hand.id === id)) hands.get(id).gone ??= taken;
    for (const hand of frame.hands) {
      const before = hands.get(hand.id);
      if (hand.lost) {
        if (before) before.gone ??= taken;
        continue;
      }
      const palm = palmOf(hand.points);
      const dt = before ? taken - before.taken : 0;
      let speed = { x: 0, y: 0 };
      if (before && dt > 5 && dt < 250) {
        speed = { x: before.speed.x + ((palm.x - before.palm.x) / dt - before.speed.x) * 0.8, y: before.speed.y + ((palm.y - before.palm.y) / dt - before.speed.y) * 0.8 };
      }
      if (follower && number !== null) follower.set(hand.id, hand.points.map(toFrame), number);
      hands.set(hand.id, { ...hand, palm, speed, taken, shown: before?.shown ?? null, near: before?.near ?? 0, gone: null });
    }
  }

  /** Dónde va cada punto ahora mismo. */
  function place(hand, t) {
    const followed = follower?.frames ? follower.get(hand.id) : null;
    if (followed) return followed.map(toScreen);
    const lead = Math.min(AHEAD_MS, Math.max(0, t - hand.taken));
    return hand.points.map((p) => ({ x: p.x + hand.speed.x * lead, y: p.y + hand.speed.y * lead }));
  }

  function draw(t, dt, { fingertips, skeleton, debug, follow = false }) {
    for (const [id, hand] of hands) {
      if (hand.gone === null || t - hand.gone <= FADE_MS + 200) continue;
      hands.delete(id);
      follower?.drop(id);
    }
    if (!hands.size || !(fingertips || skeleton || debug || follow)) {
      wipe();
      return;
    }
    const k = 1 - Math.exp(-dt / NEAR_MS);
    let settled = Boolean(follower?.frames);
    for (const hand of hands.values()) {
      const goal = hand.pinching ? 1 : 0;
      if (hand.gone !== null || Math.abs(goal - hand.near) > 0.02) settled = false;
      hand.near = Math.abs(goal - hand.near) > 0.02 ? hand.near + (goal - hand.near) * k : goal;
    }
    // Si la imagen no ha cambiado, los puntos tampoco: no se vuelve a pintar.
    const stamp = `${follower?.version}|${fingertips}|${skeleton}|${debug}|${hands.size}`;
    if (settled && stamp === drawnAt) return;
    drawnAt = stamp;
    const { width, height } = getStage();
    const ratio = Math.min(1.5, globalThis.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    canvas.hidden = false;
    drawn = true;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    for (const hand of hands.values()) {
      hand.shown = place(hand, t);
      const alpha = hand.gone === null ? 1 : Math.max(0, 1 - (t - hand.gone) / FADE_MS);
      const size = Math.max(5, Math.min(11, Math.hypot(hand.points[0].x - hand.points[9].x, hand.points[0].y - hand.points[9].y) * 0.075));
      if (skeleton || debug) bones(hand, alpha);
      if (fingertips) for (const i of TIPS) tip(hand.shown[i], size, i <= 8 ? hand.near : 0, alpha);
      if (debug) numbers(hand, alpha);
    }
    ctx.globalAlpha = 1;
  }

  /** Anillo claro con un halo: se ve sobre la piel, sobre una pared blanca y a oscuras. */
  function tip({ x, y }, size, near, alpha) {
    const tone = near > 0.5 ? '88,240,164' : '94,214,255';
    const r = size * (1 - near * 0.25);
    ctx.globalAlpha = alpha * 0.32;
    ctx.fillStyle = `rgb(${tone})`;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = alpha * 0.95;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(255,255,255,.95)';
    ctx.stroke();
  }

  function bones(hand, alpha) {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [size, color, strength] of [[4, 'rgb(2,10,20)', 0.35], [1.6, 'rgb(223,246,255)', 0.7]]) {
      ctx.globalAlpha = alpha * strength;
      ctx.lineWidth = size;
      ctx.strokeStyle = color;
      ctx.beginPath();
      for (const bone of BONES) bone.forEach((i, n) => (n ? ctx.lineTo(hand.shown[i].x, hand.shown[i].y) : ctx.moveTo(hand.shown[i].x, hand.shown[i].y)));
      ctx.stroke();
    }
  }

  function numbers(hand, alpha) {
    ctx.globalAlpha = alpha;
    ctx.font = '600 10px Saira, system-ui';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(2,10,20,.8)';
    ctx.fillStyle = '#fff';
    hand.shown.forEach((p, i) => {
      ctx.strokeText(i, p.x + 5, p.y - 4);
      ctx.fillText(i, p.x + 5, p.y - 4);
    });
  }

  return {
    element: canvas,
    update,
    draw,
    clear() {
      hands.clear();
      follower?.clear();
      wipe();
    },
    /** Cada mano como se ve ahora: adelantada y suavizada. El visor de Stark dibuja encima. */
    get shown() {
      return [...hands.values()].filter((hand) => hand.gone === null && hand.shown).map((hand) => ({ id: hand.id, side: hand.side, pinching: hand.pinching, ratio: hand.ratio, points: hand.shown }));
    },
    /** Dónde está dibujada cada yema, para comprobarlo. */
    get tips() {
      return [...hands.values()].filter((hand) => hand.gone === null && hand.shown).map((hand) => ({ side: hand.side, points: TIPS.map((i) => ({ ...hand.shown[i] })) }));
    },
  };
}
