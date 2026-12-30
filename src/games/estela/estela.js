import { button, h, setText } from '../../ui/dom.js';
import { Estela, RULES } from './engine.js';

const RAD = Math.PI / 180;
const COLORS = [['#9be4ff', '#2f9bff'], ['#c9b4ff', '#7a4dff'], ['#ffe2a0', '#ff9d2e'], ['#aef7d4', '#19b98a']];
const RED = ['#ffb0a6', '#f0364a'];
const READY_S = 3;
const TRAIL_MS = 190;
/** Más de esto sin señal de la mano y el siguiente punto empieza una estela nueva. */
const GAP_MS = 260;

/**
 * Estela: cortas luces con la mano. La mano, o el dedo, deja un trazo de luz y lo que
 * toca se parte en dos.
 *
 * Una capa sobre la habitación. Recibe los mismos eventos de puntero que los botones, por
 * eso funciona igual con la mano, con el dedo y con el ratón.
 */
export function createEstela({ space, loop, getStage, getPixelRatio, isStill, settings, sounds, onEnd = () => {}, onClose = () => {} }) {
  const canvas = h('canvas', { class: 'game-canvas', 'aria-hidden': 'true' });
  const context = canvas.getContext('2d');
  const time = h('b', { class: 'game-time', text: String(RULES.seconds) });
  const score = h('b', { text: '0' });
  const record = h('span', { class: 'game-record' });
  const board = h('div', { class: 'game-board' }, h('span', {}, time, ' s'), h('span', {}, score, ' puntos'), record);
  const center = h('div', { class: 'game-center' });
  const quit = button({ label: 'Salir', iconName: 'close', showLabel: true, className: 'game-quit', onClick: () => onClose() });
  const element = h('section', { class: 'game', 'aria-label': 'Juego Estela', hidden: true }, canvas, board, center, quit);

  let game = null;
  let base = { yaw: 0, pitch: 0 };
  let countdown = 0;
  let trail = [];
  let halves = [];
  let sparks = [];
  let labels = [];
  let flash = 0;
  let off = null;
  let sprites = new Map();
  let spriteSize = 0;

  /** Grados por paso: con 0,5× se ve el triple de habitación que con 1×, y las luces no encogen. */
  const unit = () => Math.atan(getStage().height / 2 / space.focal) / RAD / 30;
  /** Punto de pantalla → pasos desde donde se miraba al empezar. */
  const toRoom = (x, y) => {
    const at = space.directionAt(x, y);
    const k = unit();
    return { x: ((((at.yaw - base.yaw + 180) % 360) + 360) % 360 - 180) / k, y: (at.pitch - base.pitch) / k };
  };
  const toScreen = ({ x, y }) => space.pointOf(base.yaw + x * unit(), base.pitch + y * unit());

  // ------------------------------------------------------------------ dibujo
  /** Cada luz se dibuja una vez y luego se copia: 60 veces por segundo, copiar es barato. */
  function sprite(key, radius) {
    const size = Math.max(12, Math.round(radius));
    if (Math.abs(size - spriteSize) > 2) {
      sprites = new Map();
      spriteSize = size;
    }
    let image = sprites.get(key);
    if (image) return image;
    const [light, deep] = key === 'red' ? RED : COLORS[key];
    image = document.createElement('canvas');
    image.width = image.height = size * 4;
    const pen = image.getContext('2d');
    const c = size * 2;
    const glow = pen.createRadialGradient(c, c, size * 0.6, c, c, size * 1.9);
    glow.addColorStop(0, `${deep}aa`);
    glow.addColorStop(1, `${deep}00`);
    pen.fillStyle = glow;
    pen.fillRect(0, 0, size * 4, size * 4);
    if (key === 'red') {
      // Las rojas llevan púas: se distinguen también sin ver el color.
      pen.fillStyle = deep;
      pen.beginPath();
      for (let i = 0; i < 24; i += 1) {
        const r = size * (i % 2 ? 0.86 : 1.24);
        pen.lineTo(c + r * Math.cos((i * Math.PI) / 12), c + r * Math.sin((i * Math.PI) / 12));
      }
      pen.fill();
    }
    const body = pen.createRadialGradient(c - size * 0.35, c - size * 0.4, size * 0.08, c, c, size);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.28, light);
    body.addColorStop(1, deep);
    pen.fillStyle = body;
    pen.beginPath();
    pen.arc(c, c, size * (key === 'red' ? 0.84 : 1), 0, Math.PI * 2);
    pen.fill();
    if (key === 'red') {
      pen.strokeStyle = '#3a0410';
      pen.lineWidth = size * 0.17;
      pen.lineCap = 'round';
      pen.beginPath();
      pen.moveTo(c - size * 0.3, c - size * 0.3);
      pen.lineTo(c + size * 0.3, c + size * 0.3);
      pen.moveTo(c + size * 0.3, c - size * 0.3);
      pen.lineTo(c - size * 0.3, c + size * 0.3);
      pen.stroke();
    }
    sprites.set(key, image);
    return image;
  }

  const sizeOf = (light) => Math.tan(light.r * unit() * RAD) * space.focal;

  function paint(now, dt) {
    const { width, height } = getStage();
    const ratio = Math.min(1.5, getPixelRatio(), globalThis.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    if (flash > 0) {
      context.fillStyle = `rgb(240 54 74 / ${(flash * 0.34).toFixed(3)})`;
      context.fillRect(0, 0, width, height);
      flash = Math.max(0, flash - dt * 2.6);
    }

    for (const light of game?.lights ?? []) {
      if (game.time < light.born) continue;
      const at = toScreen(Estela.at(light, game.time));
      if (!at) continue;
      const r = sizeOf(light);
      const pulse = light.red && !isStill() ? 1 + Math.sin(now / 90) * 0.05 : 1;
      context.drawImage(sprite(light.red ? 'red' : light.hue, r), at.x - r * 2 * pulse, at.y - r * 2 * pulse, r * 4 * pulse, r * 4 * pulse);
    }

    halves = halves.filter((half) => (half.age += dt) < 0.55);
    for (const half of halves) {
      const k = half.age / 0.55;
      const r = half.r;
      context.save();
      context.globalAlpha = 1 - k;
      context.translate(half.x + half.vx * half.age, half.y + half.vy * half.age + 420 * half.age * half.age);
      context.rotate(half.turn + half.side * k * 0.9);
      context.beginPath();
      context.rect(-r * 2, half.side > 0 ? 0 : -r * 2, r * 4, r * 2);
      context.clip();
      context.drawImage(sprite(half.key, r), -r * 2, -r * 2, r * 4, r * 4);
      context.restore();
    }

    context.globalCompositeOperation = 'lighter';
    sparks = sparks.filter((spark) => (spark.age += dt) < spark.life);
    for (const spark of sparks) {
      const k = 1 - spark.age / spark.life;
      context.globalAlpha = k;
      context.fillStyle = spark.color;
      context.beginPath();
      context.arc(spark.x + spark.vx * spark.age, spark.y + spark.vy * spark.age + 260 * spark.age * spark.age, spark.r * k, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
    paintTrail(now);
    context.globalCompositeOperation = 'source-over';

    labels = labels.filter((label) => (label.age += dt) < 0.8);
    context.textAlign = 'center';
    for (const label of labels) {
      const k = label.age / 0.8;
      context.globalAlpha = Math.min(1, (1 - k) * 2);
      context.font = `700 ${Math.round(label.size)}px -apple-system, Saira, sans-serif`;
      context.lineWidth = 4;
      context.strokeStyle = 'rgb(8 10 20 / 0.55)';
      context.strokeText(label.text, label.x, label.y - 34 * k);
      context.fillStyle = label.color;
      context.fillText(label.text, label.x, label.y - 34 * k);
    }
    context.globalAlpha = 1;
  }

  /** La estela se afina hacia atrás: enseña por dónde acaba de pasar la mano. */
  function paintTrail(now) {
    trail = trail.filter((point) => now - point.t < TRAIL_MS);
    if (trail.length < 2) return;
    for (const [width, color] of [[24, 'rgb(47 155 255 / 0.38)'], [10, 'rgb(226 246 255 / 0.95)']]) {
      const [left, right] = [[], []];
      trail.forEach((point, i) => {
        const a = trail[Math.max(0, i - 1)];
        const b = trail[Math.min(trail.length - 1, i + 1)];
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const w = (width * (1 - (now - point.t) / TRAIL_MS)) / 2;
        const [nx, ny] = [(-(b.y - a.y) / length) * w, ((b.x - a.x) / length) * w];
        left.push([point.x + nx, point.y + ny]);
        right.unshift([point.x - nx, point.y - ny]);
      });
      context.fillStyle = color;
      context.beginPath();
      for (const [x, y] of [...left, ...right]) context.lineTo(x, y);
      context.fill();
    }
  }

  function burst({ light, points, streak }, at, angle) {
    const r = sizeOf(light);
    const key = light.red ? 'red' : light.hue;
    const [bright] = light.red ? RED : COLORS[light.hue];
    for (const side of [1, -1]) {
      halves.push({ key, r, side, turn: angle, x: at.x, y: at.y, vx: -Math.sin(angle) * side * 95, vy: Math.cos(angle) * side * 95 - 40, age: 0 });
    }
    const amount = isStill() ? 0 : light.red ? 18 : 12;
    for (let i = 0; i < amount; i += 1) {
      const way = Math.random() * Math.PI * 2;
      const speed = 70 + Math.random() * 230;
      sparks.push({ x: at.x, y: at.y, vx: Math.cos(way) * speed, vy: Math.sin(way) * speed, r: 1.6 + Math.random() * 3, life: 0.35 + Math.random() * 0.3, age: 0, color: bright });
    }
    if (light.red) {
      flash = 1;
      labels.push({ text: `−${RULES.penalty} s`, x: at.x, y: at.y, size: 30, color: '#ff8d92', age: 0 });
      sounds.red();
    } else {
      labels.push({ text: streak > 1 ? `+${points}  ×${Math.min(streak, RULES.maxStreak)}` : `+${points}`, x: at.x, y: at.y, size: 20 + Math.min(streak, 5) * 3, color: '#fff', age: 0 });
      sounds.cut(streak);
    }
  }

  // ----------------------------------------------------------------- partida
  const onMove = (event) => {
    if (!game || game.over) return;
    const now = performance.now();
    const point = { x: event.clientX, y: event.clientY, t: now };
    const before = trail.at(-1);
    trail.push(point);
    if (!before || countdown > 0 || now - before.t > GAP_MS) return;
    // Mover el ratón sin pulsar vale; un dedo o la mano siempre están tocando.
    const cuts = game.sweep(toRoom(before.x, before.y), toRoom(point.x, point.y), Math.max(0.008, (now - before.t) / 1000));
    const angle = Math.atan2(point.y - before.y, point.x - before.x);
    for (const cut of cuts) {
      const at = toScreen(cut.at);
      if (at) burst(cut, at, angle);
    }
  };
  element.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('button')) trail = [{ x: event.clientX, y: event.clientY, t: performance.now() }];
  });
  element.addEventListener('pointermove', onMove);

  function frame(now, dt) {
    const step = Math.min(dt, 80) / 1000;
    if (countdown > 0) {
      const before = Math.ceil(countdown);
      countdown = Math.max(0, countdown - step);
      if (Math.ceil(countdown) !== before) {
        if (countdown > 0) {
          setText(center.querySelector('.game-count'), String(Math.ceil(countdown)));
          sounds.count();
        } else center.replaceChildren();
      }
    } else if (game && !game.over) {
      for (const event of game.step(step)) if (event.type === 'over') finish();
      setText(time, String(Math.ceil(game.left)));
      setText(score, String(game.score));
      board.classList.toggle('is-ending', game.left <= 10 && !game.over);
    }
    paint(performance.now(), step);
  }

  function finish() {
    const before = settings.get('estelaBest');
    const isRecord = game.score > before;
    if (isRecord) settings.set('estelaBest', game.score);
    setText(time, '0');
    setText(record, `Récord ${Math.max(before, game.score)}`);
    sounds.end();
    const { cut, missed, red } = game.counts;
    center.replaceChildren(
      h('h2', { text: isRecord ? `Nuevo récord: ${game.score}` : `${game.score} puntos` }),
      h('p', { text: `${cut} de ${cut + missed} luces. ${red === 0 ? 'Ninguna roja.' : red === 1 ? 'Una roja.' : `${red} rojas.`} Mejor racha: ${game.best}.` }),
      h('div', { class: 'game-actions' }, button({ label: 'Otra vez', iconName: 'play', showLabel: true, className: 'btn-primary', onClick: begin }), button({ label: 'Salir', showLabel: true, className: 'btn-line', onClick: () => onClose() })),
    );
    element.classList.add('is-over');
    onEnd({ score: game.score, isRecord, share: game.share, red });
  }

  function begin() {
    const { width, height } = getStage();
    base = space.directionAt(width / 2, height / 2);
    base = { yaw: base.yaw, pitch: Math.min(20, Math.max(-20, base.pitch)) };
    game = new Estela();
    countdown = READY_S;
    trail = [];
    halves = [];
    sparks = [];
    labels = [];
    flash = 0;
    element.classList.remove('is-over');
    board.classList.remove('is-ending');
    setText(time, String(RULES.seconds));
    setText(score, '0');
    const best = settings.get('estelaBest');
    record.hidden = best === 0;
    setText(record, `Récord ${best}`);
    center.replaceChildren(
      h('p', { class: 'game-count', text: String(READY_S) }),
      h('p', { text: `Corta las luces pasando la mano. Las rojas quitan ${RULES.penalty} segundos.` }),
      h('p', { class: 'game-safe', text: 'Sentado y con sitio para mover el brazo' }),
    );
    sounds.count();
  }

  return {
    element,
    get active() {
      return !element.hidden;
    },
    /** Para el diagnóstico y las pruebas. */
    get state() {
      return game && { score: game.score, left: game.left, over: game.over, lights: game.lights.length, counts: { ...game.counts }, counting: countdown > 0 };
    },
    /** Dónde está cada luz en la pantalla, para poder probarlo. */
    lights: () => (game?.lights ?? []).filter((light) => game.time >= light.born).map((light) => ({ ...toScreen(Estela.at(light, game.time)), red: light.red })),
    start() {
      element.hidden = false;
      begin();
      off ??= loop.add('estela', frame);
    },
    stop() {
      off?.();
      off = null;
      element.hidden = true;
      game = null;
      center.replaceChildren();
    },
  };
}
