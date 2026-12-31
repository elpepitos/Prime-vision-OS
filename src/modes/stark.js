import { BRAND } from '../config/brand.js';
import { button, h, readoutList } from '../ui/dom.js';
import { OBJECTS, shortName } from '../vision/objects/names.js';
import { Dwell, verdict } from '../vision/objects/judge.js';
import { RegionSmoother } from '../vision/region-smoother.js';
import { BOOT_MS, clamp01, loudness, poseOf, Sightings, SoundTrail, turnName, wrapDegrees } from './stark/gauges.js';
import { slot } from '../apps/cantani/stage.js';
import { arcRadius, createVisor, radarRadius } from './stark/visor.js';

const LIGHT = [
  [0.12, 'Muy poca'],
  [0.24, 'Poca'],
  [0.62, 'Buena'],
  [1.01, 'Mucha'],
];
const lightName = (mean) => LIGHT.find(([limit]) => mean < limit)[1];
const SIDES = { left: 'Izquierda', right: 'Derecha' };
const RAD = Math.PI / 180;

/** Las miradas al objeto empiezan antes de los dos segundos: así la respuesta llega a tiempo. */
const LOOK_AT = [0.3, 0.55, 0.8];
/** Si no lo reconoce, un segundo intento pasado este tiempo, y ya. */
const AGAIN_MS = 2600;
/** Reconocer da mucho trabajo: tras acertar, un respiro antes de volver a mirar. */
const JUDGE_REST_MS = 6000;
/** Cuánto se queda abierta la ficha de lo que se acaba de reconocer. */
const CARD_MS = 7000;
const TAGS = 6;
const TAG_MS = 180_000;
/** Sin giroscopio no se puede dejar pegada al objeto: se quita enseguida. */
const LOOSE_TAG_MS = 5000;

/** Tu propia mano también se mueve, y ya lleva su aro: no se señala dos veces. */
function coveredByHand(area, hands, { width, height }) {
  return hands.some(({ points }) => {
    const inside = points.filter((p) => {
      const [x, y] = [p.x / width, p.y / height];
      return x > area.x - 0.02 && x < area.x + area.w + 0.02 && y > area.y - 0.02 && y < area.y + area.h + 0.02;
    });
    return inside.length >= 5;
  });
}

/**
 * Modo Stark: el visor de un casco.
 *
 * Mide y se lo pasa a `visor.js`, que dibuja. Regla: ningún trazo sin significado. Cada
 * pieza enseña un dato de verdad y lleva escrito qué es; sin dato, no sale. No hay niveles
 * de peligro, distancias ni identidades: una cámara no puede saberlos.
 */
export function createMode(ctx) {
  const canvas = h('canvas', { class: 'visor', 'aria-hidden': 'true' });
  const visor = createVisor(canvas);
  const spoken = readoutList([['light', 'Luz'], ['motion', 'Movimiento'], ['hands', 'Manos'], ['turn', 'Giro'], ['color', 'Color en el centro'], ['seen', 'Lo que miras']]);
  // Lo mismo que se dibuja, en texto, para quien usa el lector de pantalla.
  const mirror = h('section', { class: 'visually-hidden', 'aria-label': 'Lecturas del visor' }, spoken.list);
  const turnOn = button({ label: 'Encender análisis', showLabel: true, className: 'btn-quiet visor-on', onClick: () => ctx.run('analysis.set', { enabled: true }) });

  const smoother = new RegionSmoother();
  const sightings = new Sightings();
  const trail = new SoundTrail();
  const dwell = new Dwell();
  const sway = { x: 0, y: 0 };
  const smooth = { mean: null, histogram: [], near: new Map() };
  const off = [];
  let born = 0;
  let island = { above: true, half: 70, middle: 33, bottom: 58 };
  let stopTop = Infinity;
  let looked = -Infinity;
  let read = -Infinity;
  let tags = [];
  let looks = [];
  let watching = 0;
  let judging = false;
  let judgedAt = -Infinity;
  let puzzled = -Infinity;
  let progress = 0;
  let tries = 0;
  let labels = 1;

  // ---------------------------------------------------------------- lecturas

  function showAnalysis({ analysis }) {
    turnOn.hidden = ctx.settings.get('analysis');
    if (!analysis) {
      smoother.clear();
      smooth.mean = null;
      return;
    }
    const { motion } = analysis;
    if (motion.status === 'camera') {
      smoother.clear();
      return;
    }
    const stage = ctx.getStage();
    const now = performance.now();
    const regions = motion.regions.filter((area) => !coveredByHand(area, ctx.handsShown(), stage));
    smoother.update(regions, now);
    if (!ctx.space.anchored) return;
    for (const area of regions) sightings.add(ctx.space.directionAt((area.x + area.w / 2) * stage.width, (area.y + area.h / 2) * stage.height).yaw, now);
  }

  function lightNow(analysis, k) {
    if (!analysis) return null;
    const { mean, histogram } = analysis.light;
    smooth.mean = smooth.mean === null ? mean : smooth.mean + (mean - smooth.mean) * k;
    smooth.histogram = histogram.map((value, i) => {
      const before = smooth.histogram[i] ?? 0;
      return before + (value - before) * k;
    });
    return { mean: smooth.mean, histogram: smooth.histogram, name: lightName(smooth.mean), low: smooth.mean < 0.24 };
  }

  function soundNow(t, { ear, voice }) {
    const { state, progress: loaded } = ear;
    if (state === 'loading') return { title: 'Oído', text: loaded > 0 && loaded < 1 ? `Cargando ${Math.round(loaded * 100)} %` : 'Cargando' };
    const db = ctx.ear.loudness;
    if (db === null) return { title: 'Micrófono', text: 'Cerrado' };
    const level = loudness(db);
    trail.push(level, t);
    const speaking = voice.state === 'speaking';
    const text = speaking ? `Habla ${BRAND.assistant}` : level > 0.45 ? 'Te oigo' : 'Atento';
    return { title: 'Sonido', text, trail: trail.values, speaking };
  }

  function handsNow(dt) {
    const { closeAt } = ctx.frame();
    const k = 1 - Math.exp(-dt / 60);
    return ctx.handsShown().map((hand) => {
      const goal = hand.pinching ? 1 : clamp01((closeAt + 0.55 - (hand.ratio ?? 1)) / 0.55);
      const near = (smooth.near.get(hand.id) ?? 0) + (goal - (smooth.near.get(hand.id) ?? 0)) * k;
      smooth.near.set(hand.id, near);
      return { points: hand.points, name: SIDES[hand.side], pinching: hand.pinching, near };
    });
  }

  function factsNow({ hands, camera, zoom }, shown, pose) {
    const facts = [];
    const seen = { off: 'Apagadas', loading: 'Cargando', failed: 'No arrancó', ready: ['No las veo', 'Una', 'Dos'][Math.min(2, shown)] }[hands.status];
    facts.push({ name: 'Manos', value: seen ?? '–' });
    if (camera.state === 'live') facts.push({ name: 'Cámara', value: `${ctx.viewName({ camera, zoom })}, ${camera.height ?? '–'}p` });
    if (camera.torch) facts.push({ name: 'Linterna', value: 'Encendida', warn: true });
    if (navigator.onLine === false) facts.push({ name: 'Conexión', value: 'Sin internet', warn: true });
    // Sin giroscopio, o sin sitio, no hay radar: el movimiento se cuenta aquí.
    if (!pose || !island.above) facts.push({ name: 'Movimiento', value: motionName(performance.now()) });
    return facts.slice(0, 4);
  }

  function motionName(t) {
    const { analysis } = ctx.store.get();
    if (!analysis) return 'Sin análisis';
    if (analysis.motion.status === 'camera') return 'Giras la cabeza';
    const last = sightings.last(t);
    if (last === null) return 'Nada';
    return last < 2 ? 'Ahora' : `Hace ${last} s`;
  }

  // ------------------------------------------------------------- lo que miras

  /** Deja el objeto marcado en la habitación, con su ficha. */
  function mark(seen) {
    const now = performance.now();
    const { width, height } = ctx.getStage();
    const [cx, cy] = [(seen.x + seen.w / 2) * width, (seen.y + seen.h / 2) * height];
    const { focal, anchored } = ctx.space;
    const at = ctx.space.directionAt(cx, cy);
    const tag = {
      ...at,
      anchored,
      x: cx,
      y: cy,
      halfW: Math.atan((seen.w * width) / 2 / focal) / RAD,
      halfH: Math.atan((seen.h * height) / 2 / focal) / RAD,
      name: shortName(seen.id),
      detail: `${seen.sure ? '' : 'Parece. '}${Math.round(seen.score * 100)} % seguro`,
      fact: OBJECTS[seen.id][1],
      sure: seen.sure,
      born: now,
    };
    const apart = (other) => Math.hypot(wrapDegrees(other.yaw - tag.yaw), other.pitch - tag.pitch) > Math.max(5, tag.halfW * 0.8);
    tags = [...tags.filter((other) => other.anchored && apart(other)), tag].slice(-TAGS);
    ctx.sounds.lock();
  }

  function look(run) {
    ctx.eye.look().then((found) => {
      if (run === watching) looks.push(found);
    }, () => {
      if (run === watching) looks.push(null);
    });
  }

  /** Vista quieta dos segundos en algo: se marca y se dice qué es. */
  function watch(t, pose, hands) {
    const { analysis } = ctx.store.get();
    if (!ctx.settings.get('identify') || !ctx.effects.now.autoLook || ctx.eye.status === 'failed' || ctx.isBusy() || t - judgedAt < JUDGE_REST_MS) {
      progress = 0;
      return;
    }
    const { speed } = ctx.head;
    const turning = pose ? Math.hypot(speed.yaw, speed.pitch) > 9 : analysis?.motion.status !== 'ok';
    const center = { x: 0.44, y: 0.4, w: 0.12, h: 0.2 };
    // Mirar antes de que esté cargado gastaba los dos intentos en nada.
    const blocked = ctx.eye.status !== 'ready' || turning || judging || t - born < BOOT_MS + 400 || hands.some((hand) => hand.pinching) || coveredByHand(center, hands, ctx.getStage());
    const { progress: now, fresh } = dwell.update(t, pose, blocked);
    if (now === 0 && !fresh) {
      if (progress > 0) watching += 1;
      progress = 0;
      looks = [];
      if (turning) tries = 0;
      else if (tries === 1 && t - puzzled > AGAIN_MS) {
        tries = 2;
        dwell.reset();
      }
      return;
    }
    LOOK_AT.forEach((share) => {
      if (progress < share && now >= share) look(watching);
    });
    progress = now;
    if (!fresh) return;
    const run = watching;
    judging = true;
    // La última mirada puede estar volviendo todavía.
    const wait = async () => {
      for (let i = 0; i < 12 && looks.length < LOOK_AT.length && run === watching; i += 1) await new Promise((resolve) => setTimeout(resolve, 80));
      const answer = run === watching && looks.length ? verdict(looks) : null;
      judging = false;
      progress = 0;
      watching += 1;
      if (answer) {
        tries = 2;
        judgedAt = performance.now();
        ctx.settings.set('lookLearned', true);
        ctx.onSeen(answer);
      } else if (run === watching - 1) {
        puzzled = performance.now();
        tries += 1;
      }
    };
    wait();
  }

  function tagsNow(t) {
    tags = tags.filter((tag) => t - tag.born < (tag.anchored ? TAG_MS : LOOSE_TAG_MS));
    const { width, height } = ctx.getStage();
    const { focal } = ctx.space;
    return tags.flatMap((tag) => {
      const at = tag.anchored ? ctx.space.pointOf(tag.yaw, tag.pitch) : tag;
      if (!at || at.x < -width * 0.3 || at.x > width * 1.3 || at.y < -height * 0.5 || at.y > height * 1.5) return [];
      const [w, k] = [2 * focal * Math.tan(tag.halfW * RAD), 2 * focal * Math.tan(tag.halfH * RAD)];
      const aimed = Math.abs(at.x - width / 2) < Math.max(26, w / 2) && Math.abs(at.y - height / 2) < Math.max(26, k / 2);
      const age = t - tag.born;
      return [{ ...tag, x: at.x - w / 2, y: at.y - k / 2, w, h: k, lock: clamp01(age / 320), open: age < CARD_MS || aimed }];
    });
  }

  // ------------------------------------------------------------------ dibujo

  function measurePage(t) {
    if (t - looked < 300) return;
    looked = t;
    const box = document.querySelector('.island')?.getBoundingClientRect();
    // Con las barras de Safari la isla baja a una esquina: la regla se queda arriba, sola.
    const above = box?.width > 0 && box.top < 60 && Math.abs(box.left + box.width / 2 - ctx.getStage().width / 2) < 80;
    island = above ? { above, half: box.width / 2, middle: box.top + box.height / 2, bottom: box.bottom } : { above, half: 0, middle: 12, bottom: 24 };
    const lowest = [...document.querySelectorAll('.camera-switch, .mode-exit')].filter((item) => !item.hidden && !item.classList.contains('space-item')).map((item) => item.getBoundingClientRect().top);
    stopTop = Math.min(ctx.getStage().height, ...lowest);
  }

  function frame(t, passed) {
    const dt = passed;
    measurePage(t);
    const { width, height } = ctx.getStage();
    const state = ctx.store.get();
    const still = ctx.isStill();
    const k = still ? 1 : 1 - Math.exp(-dt / 140);
    const { space } = ctx;
    const pose = space.anchored ? poseOf(space.view) : null;
    const { speed } = ctx.head;
    const limit = (value) => Math.max(-20, Math.min(20, value));
    const pull = still || !pose ? { x: 0, y: 0 } : { x: limit(-speed.yaw * 0.13), y: limit(speed.pitch * 0.13) };
    const soft = 1 - Math.exp(-dt / 110);
    sway.x += (pull.x - sway.x) * soft;
    sway.y += (pull.y - sway.y) * soft;

    // Mientras se canta, los lados son para la letra. Los arcos y el centro siguen midiendo.
    labels += ((ctx.isSinging() ? 0 : 1) - labels) * (still ? 1 : 1 - Math.exp(-dt / 160));
    if (labels < 0.03) labels = 0;
    const hands = handsNow(dt);
    watch(t, pose, hands);
    const stage = { width, height };
    const main = [...hands].sort((a, b) => b.near - a.near)[0];
    const { analysis } = state;
    const area = ctx.getArea();
    const fov = (2 * Math.atan(width / 2 / space.focal)) / RAD;
    const model = {
      ...stage,
      ratio: Math.min(1.5, ctx.getPixelRatio()),
      boot: still ? Infinity : t - born,
      glow: ctx.effects.level < 1,
      textScale: ctx.settings.get('textScale'),
      box: { left: area.left, top: area.top, right: area.left + area.width * area.scale, bottom: area.top + area.height * area.scale },
      island,
      stopTop,
      sway,
      pose,
      focal: space.focal,
      fov,
      north: pose && ctx.settings.get('compass') ? ctx.northOffset(pose.yaw) : null,
      yawName: pose && turnName(pose.yaw),
      viewName: ctx.viewName({ camera: state.camera, zoom: state.zoom }),
      light: lightNow(analysis, k),
      sound: soundNow(t, state),
      colorAt: analysis?.color ?? null,
      closing: main?.near ?? 0,
      pinching: hands.some((hand) => hand.pinching),
      hands,
      zones: smoother.step(t, still ? 1000 : dt).map((zone) => ({ x: zone.x * width, y: zone.y * height, w: zone.w * width, h: zone.h * height, alpha: zone.alpha, lock: still ? 1 : clamp01(zone.age / 260) })),
      seen: sightings.list(t),
      seenName: motionName(t),
      watching: progress > 0.12 ? progress : 0,
      looking: judging,
      puzzled: t - puzzled < 1600,
      preparing: ctx.eye.status === 'loading' && progress > 0.5,
      tags: tagsNow(t),
      dials: [
        state.fpsVideo !== null && state.camera.state === 'live' && { name: 'Vídeo', value: state.fpsVideo, top: 60 },
        state.fpsRender !== null && { name: 'Interfaz', value: state.fpsRender, top: 60 },
        state.hands.status === 'ready' && { name: 'Manos', value: ctx.handRate(), top: ctx.handsWanted() },
      ].filter(Boolean),
      facts: factsNow(state, hands.length, pose),
      labels,
    };
    visor.draw(model);
    if (t - read > 1000) {
      read = t;
      spoken.set('light', model.light?.name);
      spoken.set('motion', model.seenName);
      spoken.set('hands', model.facts[0]?.value);
      spoken.set('turn', model.yawName);
      spoken.set('color', model.colorAt?.name);
      spoken.set('seen', tags.at(-1)?.name);
    }
  }

  return {
    enter() {
      born = performance.now();
      ctx.hud.replaceChildren(canvas);
      ctx.hud.hidden = false;
      ctx.modeLayer.append(mirror, turnOn);
      off.push(ctx.store.watch(['analysis'], showAnalysis, { immediate: true }));
      off.push(ctx.settings.on('change:analysis', () => showAnalysis(ctx.store.get())));
      off.push(ctx.store.watch(['seen'], ({ seen }) => { if (seen) mark(seen); }));
      off.push(ctx.loop.add('stark', frame, { fps: ctx.effects.now.visor }));
      if (!ctx.isStill()) ctx.sounds.visor();
      // Con la imagen ya en marcha y el visor armado: cargar a la vez daría tirones.
      let timer = null;
      const prepare = () => {
        if (!ctx.settings.get('identify')) return;
        const { hands, ear } = ctx.store.get();
        // De uno en uno: los tres modelos cargando a la vez no caben.
        if (hands.status === 'loading' || ear.state === 'loading' || performance.now() - born < BOOT_MS + 4000) {
          timer = setTimeout(prepare, 1000);
          return;
        }
        ctx.eye.prepare().catch(() => {});
        if (!ctx.settings.get('lookLearned')) ctx.toast('Deja algo quieto en el centro dos segundos y te digo qué es', { duration: 5200 });
      };
      timer = setTimeout(prepare, BOOT_MS + 600);
      off.push(() => clearTimeout(timer));
    },
    exit() {
      for (const fn of off.splice(0)) fn();
      watching += 1;
      judging = false;
      smoother.clear();
      sightings.clear();
      dwell.reset();
      tags = [];
      visor.clear();
      ctx.hud.hidden = true;
      ctx.hud.replaceChildren();
      mirror.remove();
      turnOn.remove();
      ctx.eye.release();
    },
    /** Los dos costados, por fuera de los arcos. El que tiene una ficha abierta no se toca. */
    lyricSlots() {
      const { width, height } = ctx.getStage();
      const R = arcRadius(width, height);
      const low = island.above ? height - 2 * radarRadius(height) - 22 : height - 78;
      const sides = [slot('left', 14, 104, width / 2 - R - 42, low), slot('right', width / 2 + R + 50, 104, width - 14, Math.min(stopTop, height) - 12)];
      const { card } = visor;
      const free = card ? sides.filter((one) => one.right < card.left || one.left > card.right || one.bottom < card.top || one.top > card.bottom) : sides;
      return free.length ? free : sides;
    },
    /** Lo que hay dibujado, con su nombre, para comprobarlo. */
    get pieces() {
      return visor.pieces;
    },
  };
}
