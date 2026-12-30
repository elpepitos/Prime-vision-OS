/**
 * Esfera del asistente. Dibujo propio: una nube de puntos en rotación.
 *
 * No es decorativa. Color, velocidad, órbitas y deformación salen del estado del
 * sistema; la agitación es la energía de movimiento medida o, al escuchar, el aviso
 * del navegador de que le está llegando sonido.
 */
const POINTS = 130;
const LOOKS = {
  standby: { color: [150, 130, 255], spin: 0.12, wobble: 0.0, rings: 0, light: 0.55 },
  requesting: { color: [255, 190, 90], spin: 0.9, wobble: 0.04, rings: 1, light: 0.85 },
  active: { color: [92, 225, 255], spin: 0.35, wobble: 0.02, rings: 1, light: 0.95 },
  analyzing: { color: [92, 225, 255], spin: 0.6, wobble: 0.03, rings: 2, light: 1 },
  saving: { color: [120, 200, 190], spin: 0.15, wobble: 0, rings: 0, light: 0.65 },
  paused: { color: [130, 150, 170], spin: 0, wobble: 0, rings: 0, light: 0.4 },
  recovering: { color: [255, 190, 90], spin: 1.2, wobble: 0.12, rings: 1, light: 0.9 },
  error: { color: [255, 110, 110], spin: 0.08, wobble: 0.18, rings: 0, light: 0.95 },
  listening: { color: [255, 226, 160], spin: 0.25, wobble: 0.05, rings: 2, light: 1 },
  thinking: { color: [168, 150, 255], spin: 2.2, wobble: 0.03, rings: 2, light: 1 },
  speaking: { color: [92, 225, 255], spin: 0.5, wobble: 0.14, rings: 1, light: 1 },
};

// Espiral de Fibonacci: reparte los puntos por igual en la esfera.
const cloud = Array.from({ length: POINTS }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / POINTS;
  const radius = Math.sqrt(1 - y * y);
  const angle = i * Math.PI * (3 - Math.sqrt(5));
  return { x: Math.cos(angle) * radius, y, z: Math.sin(angle) * radius, seed: (i * 7.13) % 6.28 };
});

export class Sphere {
  #canvas;
  #context;
  #look = { ...LOOKS.standby, color: [...LOOKS.standby.color] };
  #target = LOOKS.standby;
  #angle = 0;
  #agitation = 0;
  #agitationTarget = 0;
  state = 'standby';

  constructor(canvas) {
    this.#canvas = canvas;
    this.#context = canvas.getContext('2d');
  }

  resize(cssSize, ratio) {
    const pixels = Math.round(cssSize * ratio);
    if (this.#canvas.width === pixels) return;
    this.#canvas.width = pixels;
    this.#canvas.height = pixels;
  }

  setState(state) {
    this.state = state;
    this.#target = LOOKS[state] ?? LOOKS.standby;
    this.#canvas.dataset.state = state;
  }

  /** @param energy de 0 a 1, medida por el análisis de imagen */
  setMotion(energy) {
    this.#agitationTarget = Math.min(1, (energy ?? 0) * 4);
  }

  /** Un latido: el micrófono acaba de recibir sonido. Se apaga solo. */
  pulse() {
    this.#agitation = Math.max(this.#agitation, 0.9);
  }

  draw(t, dt, { still = false } = {}) {
    const ctx = this.#context;
    const size = this.#canvas.width;
    if (!ctx || !size) return;

    const k = still ? 1 : 1 - Math.exp(-dt / 220);
    const look = this.#look;
    const target = this.#target;
    for (const key of ['spin', 'wobble', 'rings', 'light']) look[key] += (target[key] - look[key]) * k;
    for (let i = 0; i < 3; i += 1) look.color[i] += (target.color[i] - look.color[i]) * k;
    this.#agitation += (this.#agitationTarget - this.#agitation) * k;
    if (!still) this.#angle += (look.spin * dt) / 1000;

    const [r, g, b] = look.color.map(Math.round);
    const mid = size / 2;
    const radius = size * 0.34;
    ctx.clearRect(0, 0, size, size);

    const glow = ctx.createRadialGradient(mid, mid, 0, mid, mid, size * 0.48);
    glow.addColorStop(0, `rgba(${r},${g},${b},${0.3 * look.light})`);
    glow.addColorStop(0.62, `rgba(${r},${g},${b},${0.1 * look.light})`);
    glow.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    const sin = Math.sin(this.#angle);
    const cos = Math.cos(this.#angle);
    const wobble = look.wobble + this.#agitation * 0.22;
    const time = still ? 0 : t / 1000;
    const dot = size / 62;
    // Tres capas de profundidad: cambia el estilo 3 veces y no 130.
    for (let layer = 0; layer < 3; layer += 1) {
      ctx.fillStyle = `rgba(${r},${g},${b},${[0.25, 0.6, 1][layer] * look.light})`;
      const px = dot * [0.7, 1, 1.35][layer];
      for (const p of cloud) {
        const z = p.z * cos - p.x * sin;
        if (Math.min(2, Math.floor((z + 1) * 1.5)) !== layer) continue;
        const x = p.x * cos + p.z * sin;
        const swell = 1 + wobble * Math.sin(time * 5 + p.seed);
        ctx.fillRect(mid + x * radius * swell - px / 2, mid + p.y * radius * swell - px / 2, px, px);
      }
    }

    ctx.lineWidth = Math.max(1, size / 90);
    for (let ring = 0; ring < 2; ring += 1) {
      const strength = Math.min(1, Math.max(0, look.rings - ring));
      if (strength < 0.02) continue;
      const start = this.#angle * (ring ? -1.6 : 1.2) + ring;
      ctx.strokeStyle = `rgba(${r},${g},${b},${0.75 * strength * look.light})`;
      ctx.beginPath();
      ctx.arc(mid, mid, radius * (1.2 + ring * 0.14), start, start + 1.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(mid, mid, radius * (1.2 + ring * 0.14), start + Math.PI, start + Math.PI + 1.1);
      ctx.stroke();
    }
  }
}
