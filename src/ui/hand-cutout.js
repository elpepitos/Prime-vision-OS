import { h } from './dom.js';

/** Dedos como cadenas de puntos, con su grosor en palmas. */
const FINGERS = [
  [[1, 2, 3, 4], 0.31],
  [[5, 6, 7, 8], 0.26],
  [[9, 10, 11, 12], 0.27],
  [[13, 14, 15, 16], 0.26],
  [[17, 18, 19, 20], 0.23],
];
const PALM = [0, 1, 2, 5, 9, 13, 17];

/**
 * Tu mano pasa por delante de las ventanas, en vez de quedar debajo.
 *
 * Con los 21 puntos se dibuja la silueta de la mano y se rellena con la imagen que
 * analizó el modelo. Solo se pinta donde hay interfaz: fuera, la cámara ya enseña la
 * mano, y dos imágenes tomadas en momentos distintos se verían dobles.
 */
export function createHandCutout({ getStage, getShapes, isShaded = () => false }) {
  const canvas = h('canvas', { class: 'hand-cutout', 'aria-hidden': 'true', hidden: true });
  const ctx = canvas.getContext('2d');
  let drawn = false;

  function clear() {
    if (!drawn) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.hidden = true;
    drawn = false;
  }

  function silhouette({ points }, size) {
    const [wrist, middle] = [points[0], points[9]];
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#fff';
    ctx.fillStyle = '#fff';
    // Bordes suaves: una silueta recortada a cuchillo parece una pegatina.
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = size * 0.09;

    ctx.lineWidth = size * 0.3;
    ctx.beginPath();
    PALM.forEach((i, n) => (n ? ctx.lineTo(points[i].x, points[i].y) : ctx.moveTo(points[i].x, points[i].y)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    for (const [chain, width] of FINGERS) {
      ctx.lineWidth = size * width;
      ctx.beginPath();
      chain.forEach((i, n) => (n ? ctx.lineTo(points[i].x, points[i].y) : ctx.moveTo(points[i].x, points[i].y)));
      ctx.stroke();
    }
    // Antebrazo: sigue la línea que va de los nudillos a la muñeca.
    ctx.lineWidth = size * 0.62;
    ctx.beginPath();
    ctx.moveTo(wrist.x, wrist.y);
    ctx.lineTo(wrist.x + (wrist.x - middle.x) * 2.4, wrist.y + (wrist.y - middle.y) * 2.4);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  /** La misma penumbra que `.shade` pone sobre la cámara: si no, se vería el corte. */
  function shade(width, height) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(width * 0.9, height);
    const dusk = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    dusk.addColorStop(0, 'rgba(0,0,0,.34)');
    dusk.addColorStop(1, 'rgba(0,0,0,.12)');
    ctx.fillStyle = dusk;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  return {
    element: canvas,
    clear,
    /** @param hands manos en píxeles de pantalla; @param image lo que devuelve HandTracker */
    draw(hands, image) {
      const seen = hands.filter((hand) => !hand.lost);
      const shapes = seen.length && image?.canvas?.width ? getShapes() : [];
      if (!shapes.length) {
        clear();
        return;
      }
      const { width, height } = getStage();
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, width, height);
      for (const hand of seen) {
        const size = Math.hypot(hand.points[0].x - hand.points[9].x, hand.points[0].y - hand.points[9].y);
        silhouette(hand, Math.max(size, Math.hypot(hand.points[5].x - hand.points[17].x, hand.points[5].y - hand.points[17].y) * 1.25));
      }
      ctx.globalCompositeOperation = 'source-in';
      ctx.drawImage(image.canvas, image.x * width, image.y * height, image.w * width, image.h * height);
      if (isShaded()) shade(width, height);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      for (const corners of shapes) {
        corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
      }
      ctx.fill();
      canvas.hidden = false;
      drawn = true;
    },
  };
}
