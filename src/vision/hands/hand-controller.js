import { GestureHold } from './gesture-hold.js';
import { facing, flatPose, handPose, handSize, isApart, isFist, isFlatFist, knuckles, palmLength, pinchRatio } from './hand-features.js';
import { HandRoster } from './hand-roster.js';
import { DEFAULT_PROFILE, PinchDetector } from './pinch-detector.js';
import { PointerFilter } from './pointer-filter.js';
import { reachMap } from './reach-map.js';

/** A partir de aquí el cursor avisa de que ha dejado de ver la mano. */
const WARN_LOST_MS = 130;
const COAST_MS = 450;
const COAST_DRAG_MS = 750;
/** Lo más que se mira atrás para saber a qué se apuntaba. */
const MAX_CLOSING_MS = 620;
/** Parte del recorrido que aún cuenta como dedos abiertos. */
const STILL_OPEN = 0.82;

/** Una mano recién aparecida puede ser un error del modelo: hasta la tercera lectura no pulsa. */
const SETTLED = 3;
/** Mientras la mano se da la vuelta los dedos se cruzan en la imagen sin juntarse, en °/s. */
const TURNING = 150;
const TURN_WINDOW_MS = 200;

const DEFAULTS = Object.freeze({
  aim: 'finger',
  dominant: 'auto',
  reach: 0,
  steadiness: 0.4,
  profile: DEFAULT_PROFILE,
  pinch: true,
  drag: true,
  scale: true,
  palm: true,
  fist: false,
});

/**
 * De los puntos de la mano a acciones sobre la pantalla. Dos maneras de apuntar:
 *
 * Con la mirada (`aim: 'gaze'`): el puntero lo mueve la cabeza y de eso se ocupa `gaze`.
 * Cualquiera de las dos manos pulsa al pellizcar, esté donde esté, y arrastra al moverse.
 *
 * Con el dedo (`aim: 'finger'`):
 *  - Índice: mueve el cursor.
 *  - Pinza: pulsa donde se apuntaba ANTES de cerrar los dedos.
 *  - Pinza y mover: arrastra. El arrastre sigue a los nudillos, no a las yemas:
 *    abrir o cerrar los dedos no desplaza lo agarrado.
 *  - Dos pinzas: escalan la ventana activa.
 *  - Palma o puño mantenidos: menú y minimizar.
 *
 * No toca el DOM: habla con un `pointer` y emite eventos.
 */
export class HandController {
  #pointer;
  #gaze;
  #view;
  #onEvent;
  #options = { ...DEFAULTS };
  #roster = new HandRoster({ coastMs: COAST_MS });
  #filter = new PointerFilter();
  #palm = new GestureHold({ pose: 'palm', holdMs: 900 });
  #fist = new GestureHold({ pose: 'fist', holdMs: 750 });
  #pinches = new Map();
  #pointerId = null;
  #trail = [];
  #grab = null;
  #scale = null;
  #present = false;
  #counts = { readings: 0, seen: 0, found: 0, lost: 0, pinches: 0, lostWhilePinching: 0 };
  /** Última foto del estado, para el dibujo y el diagnóstico. */
  frame = { t: 0, hands: [], pointerId: null, ratio: null, pose: 'other', palm: 0, fist: 0, scaling: false };

  /**
   * @param pointer VirtualPointer
   * @param gaze GazePointer, para apuntar con la cabeza
   * @param view () => ({ width, height }) en píxeles de pantalla
   * @param onEvent (nombre, datos) => void con "found", "lost", "pinch", "release",
   *   "palm", "fist", "reach", "scale-start", "scale" y "scale-end"
   */
  constructor({ pointer, gaze = null, view, onEvent = () => {} }) {
    this.#pointer = pointer;
    this.#gaze = gaze;
    this.#view = view;
    this.#onEvent = onEvent;
  }

  get counts() {
    return { ...this.#counts };
  }

  configure(options) {
    // Cambiar de manera de apuntar a media pinza dejaría algo agarrado para siempre.
    if (options.aim && options.aim !== this.#options.aim) this.release();
    const steadiness = options.steadiness;
    if (steadiness !== undefined && steadiness !== this.#options.steadiness) this.#filter.setSteadiness(steadiness);
    this.#options = { ...this.#options, ...options };
    for (const detector of this.#pinches.values()) this.#tune(detector);
  }

  /**
   * @param hands [{ points, world, side, score }] en fracción de pantalla; los
   *   puntos fuera de lo visible son válidos y se usan
   * @param delayMs tiempo entre la imagen y esta lectura
   * @param lateMs tiempo que lleva esa imagen en pantalla: lo que hay que adelantar el puntero
   */
  update(hands, t, delayMs = 0, lateMs = delayMs) {
    const { width, height } = this.#view();
    const seen = (hands ?? []).map((hand) => ({
      ...hand,
      points: hand.points.map((p) => ({ x: p.x * width, y: p.y * height, z: p.z })),
    }));
    this.#counts.readings += 1;
    if (seen.length) this.#counts.seen += 1;

    this.#roster.setCoast(this.#grab?.dragging ? COAST_DRAG_MS : COAST_MS);
    const tracks = this.#roster.update(seen, t);
    for (const id of this.#pinches.keys()) if (!tracks.some((track) => track.id === id)) this.#pinches.delete(id);

    if (this.#options.aim === 'gaze') {
      this.#look(tracks, t, delayMs);
      return;
    }

    // Quien está agarrando algo conserva el cursor aunque entre otra mano.
    const owner = tracks.find((track) => track.id === this.#pointerId);
    const main = (this.#grab || this.#scale) && owner ? owner : this.#roster.pointer(this.#options.dominant);
    if (!main) {
      this.release();
      return;
    }
    if (!this.#present) {
      this.#present = true;
      this.#counts.found += 1;
      this.#onEvent('found');
    }
    if (main.id !== this.#pointerId) this.#takeOver(main);

    const readings = tracks.map((track) => this.#read(track, t));
    const reading = readings.find((item) => item.track === main);
    this.#pointer.setLost?.(t - main.lastSeen > WARN_LOST_MS);
    this.#snapshot(t, readings, reading);
    if (main.lost && reading.change !== 'start') return;

    if (this.#twoHands(readings, t)) return;
    this.#point(reading, t, lateMs, width, height);
    this.#poses(reading, t);
  }

  /** Suelta todo: mano perdida, pausa o función apagada. */
  release() {
    if (this.#scale) this.#endScale();
    const looking = this.#options.aim === 'gaze';
    if (this.#grab) {
      this.#counts.lostWhilePinching += 1;
      this.#grab = null;
      (looking ? this.#gaze : this.#pointer).cancel({ lost: true });
    }
    this.#roster.clear();
    this.#pinches.clear();
    this.#filter.reset();
    this.#palm.reset();
    this.#fist.reset();
    this.#trail = [];
    this.#pointerId = null;
    this.frame = { ...this.frame, hands: [], pointerId: null, ratio: null, palm: 0, fist: 0, scaling: false };
    this.#pointer.setLost?.(false);
    this.#pointer.setPinch(0);
    // El puntero de la mirada sigue ahí aunque no haya manos.
    if (!looking) this.#pointer.hide();
    if (this.#present) {
      this.#present = false;
      this.#counts.lost += 1;
      this.#onEvent('lost');
    }
  }

  // ---------------------------------------------------------------- interno

  #tune(detector) {
    const { close, open } = this.#options.profile;
    detector.setThresholds(close, open);
  }

  #takeOver(track) {
    if (this.#grab) {
      this.#grab = null;
      this.#pointer.cancel({ lost: true });
    }
    this.#pointerId = track.id;
    this.#filter.reset();
    this.#trail = [];
    this.#palm.reset();
    this.#fist.reset();
  }

  /** Apuntar con la cabeza: de las manos solo interesa cuándo pellizcan y hacia dónde van. */
  #look(tracks, t, delayMs) {
    if (!tracks.length) {
      this.release();
      return;
    }
    if (!this.#present) {
      this.#present = true;
      this.#counts.found += 1;
      this.#onEvent('found');
    }
    const readings = tracks.map((track) => this.#read(track, t));
    const holding = readings.find((item) => item.track.id === this.#pointerId);
    const main = holding ?? readings.find((item) => item.detector.pinching) ?? readings[0];
    this.#pointer.setLost?.(false);
    this.#snapshot(t, readings, main);
    if (this.#twoHands(readings, t)) return;

    const taken = t - delayMs;
    if (this.#grab) {
      if (!holding) {
        this.#counts.lostWhilePinching += 1;
        this.#grab = null;
        this.#pointerId = null;
        this.#gaze.cancel({ lost: true });
      } else if (holding.change === 'end') {
        this.#grab = null;
        this.#pointerId = null;
        this.#gaze.up();
        this.#onEvent('release');
      } else if (!holding.track.lost) {
        this.#gaze.hold(knuckles(holding.track.points), taken);
        this.#push(holding.track);
      }
      return;
    }

    const first = readings.find((item) => item.change === 'start');
    this.#pointer.setPinch(first ? 1 : this.#options.pinch ? Math.max(...readings.map((item) => (item.track.lost ? 0 : item.detector.progress(item.ratio)))) : 0);
    if (first) {
      this.#counts.pinches += 1;
      this.#pointerId = first.track.id;
      this.#grab = { dragging: false, size: palmLength(first.track.points, first.track.world), reach: 1 };
      this.#gaze.down(knuckles(first.track.points), taken, { drag: this.#options.drag });
      this.#onEvent('pinch');
      return;
    }
    this.#pointerId = null;
    this.#poses(main, t);
  }

  /** Una mano que se ve más pequeña está más lejos: es la única medida de profundidad. */
  #push(track) {
    this.#grab.dragging = this.#pointer.dragging ?? true;
    this.#grab.reach += (palmLength(track.points, track.world) / this.#grab.size - this.#grab.reach) * 0.3;
    if (this.#grab.dragging) this.#onEvent('reach', { factor: this.#grab.reach });
  }

  /** ¿Puede ser una pinza? Ni un puño, ni una mano girando, ni una recién aparecida. */
  #mayPinch(track, t) {
    track.reads = (track.reads ?? 0) + 1;
    if (!track.world) return track.reads >= SETTLED && !isFlatFist(track.points);
    const now = facing(track.world);
    // Contra la de hace un momento, no contra la anterior: entre dos lecturas seguidas el
    // temblor del modelo parecería un giro.
    track.turns = (track.turns ?? []).filter((item) => t - item.t <= TURN_WINDOW_MS);
    const [first] = track.turns;
    if (first && t - first.t >= TURN_WINDOW_MS / 3) {
      const angle = Math.acos(Math.max(-1, Math.min(1, now.reduce((sum, value, i) => sum + value * first.now[i], 0)))) * (180 / Math.PI);
      track.spin = (angle / (t - first.t)) * 1000;
    } else if (!first) track.spin = 0;
    track.turns.push({ t, now });
    return track.reads >= SETTLED && (track.spin ?? 0) < TURNING && !isFist(track.world) && !isApart(track.ratio, track.world);
  }

  /** Pinza y postura de cada mano. Una mano que se espera conserva su estado. */
  #read(track, t) {
    let detector = this.#pinches.get(track.id);
    if (!detector) {
      detector = new PinchDetector();
      this.#tune(detector);
      this.#pinches.set(track.id, detector);
    }
    if (track.lost) return { track, detector, change: this.#options.pinch ? detector.confirmByLoss() : null, ratio: track.ratio ?? null, pose: track.pose ?? 'other' };
    track.ratio = pinchRatio(track.points, track.world, this.#options.profile.mix);
    track.pose = track.world ? handPose(track.world) : flatPose(track.points);
    const change = this.#options.pinch ? detector.update(track.ratio, t, this.#mayPinch(track, t), Boolean(this.#grab?.dragging)) : null;
    return { track, detector, change, ratio: track.ratio, pose: track.pose };
  }

  #point({ track, detector, change, ratio }, t, delayMs, width, height) {
    const place = (point) => {
      const mapped = reachMap(point.x / width, point.y / height, this.#options.reach);
      return { x: mapped.x * width, y: mapped.y * height };
    };
    this.#pointer.setPinch(detector.pinching ? 1 : this.#options.pinch ? detector.progress(ratio) : 0);

    if (change === 'start') {
      const aim = this.#aimed(t, ratio) ?? place(track.points[8]);
      this.#counts.pinches += 1;
      this.#grab = { from: place(knuckles(track.points)), at: aim, dragging: false, size: palmLength(track.points, track.world), reach: 1 };
      this.#filter.reset();
      this.#pointer.move(aim.x, aim.y);
      this.#pointer.down({ slack: Math.max(18, handSize(track.points) * this.#options.profile.slack), drag: this.#options.drag });
      this.#onEvent('pinch');
      return;
    }
    if (change === 'end' && this.#grab) {
      this.#grab = null;
      this.#trail = [];
      this.#filter.reset();
      this.#pointer.up();
      this.#onEvent('release');
      return;
    }
    if (this.#grab) {
      const now = place(knuckles(track.points));
      const target = { x: this.#grab.at.x + now.x - this.#grab.from.x, y: this.#grab.at.y + now.y - this.#grab.from.y };
      const smooth = this.#filter.filter(target.x, target.y, t, delayMs);
      this.#pointer.move(smooth.x, smooth.y);
      this.#push(track);
      return;
    }

    const tip = this.#filter.filter(track.points[8].x, track.points[8].y, t, delayMs);
    const cursor = place(tip);
    this.#trail.push({ t, ratio, ...cursor });
    while (this.#trail.length > 1 && t - this.#trail[0].t > 700) this.#trail.shift();
    this.#pointer.move(cursor.x, cursor.y);
  }

  /**
   * Al cerrar la pinza el índice baja, y con él el cursor. Se busca hacia atrás la
   * última lectura con los dedos todavía abiertos: ahí estaba apuntando. Un tiempo
   * fijo no basta, porque cada pinza dura lo suyo y una lenta acababa en el botón de
   * debajo. El tiempo aprendido al calibrar queda como mínimo.
   */
  #aimed(t, ratio) {
    const recent = this.#trail.filter((item) => t - item.t <= MAX_CLOSING_MS);
    if (!recent.length) return this.#trail.at(-1) ?? null;
    const open = Math.max(...recent.map((item) => item.ratio ?? 0));
    const closed = Math.min(ratio ?? 0, open);
    const limit = closed + (open - closed) * STILL_OPEN;
    let at = recent.findLastIndex((item) => (item.ratio ?? 0) >= limit);
    while (at > 0 && t - recent[at].t < this.#options.profile.aimMs) at -= 1;
    return recent[Math.max(0, at)];
  }

  #poses({ track, pose }, t) {
    const free = !this.#grab && !this.#pointer.busy;
    const at = knuckles(track.points);
    const size = handSize(track.points);
    if (this.#options.palm && this.#palm.update(pose, at, size, t, free && !this.#pointer.aiming)) this.#onEvent('palm');
    if (this.#options.fist && this.#fist.update(pose, at, size, t, free)) this.#onEvent('fist');
  }

  /** @returns true si las dos manos están escalando y el cursor debe quedarse quieto */
  #twoHands(readings, t) {
    const both = this.#options.scale && readings.length === 2 && readings.every((item) => item.detector.pinching);
    if (!both) {
      if (this.#scale) this.#endScale();
      return false;
    }
    if (readings.some((item) => item.track.lost)) return this.#scale !== null;
    const [a, b] = readings.map((item) => knuckles(item.track.points));
    const distance = Math.max(20, Math.hypot(a.x - b.x, a.y - b.y));
    if (!this.#scale) {
      this.#scale = { distance, t };
      if (this.#grab) {
        this.#grab = null;
        this.#pointerId = null;
        (this.#options.aim === 'gaze' ? this.#gaze : this.#pointer).cancel();
      }
      this.#onEvent('scale-start');
      return true;
    }
    this.#onEvent('scale', { factor: distance / this.#scale.distance });
    return true;
  }

  #endScale() {
    this.#scale = null;
    this.#filter.reset();
    this.#trail = [];
    this.#onEvent('scale-end');
  }

  #snapshot(t, readings, main) {
    this.frame = {
      t,
      hands: readings.map(({ track, detector, ratio, pose }) => ({
        id: track.id,
        side: track.side,
        points: track.points,
        lost: track.lost,
        seenAt: track.lastSeen,
        score: track.score,
        ratio,
        pose,
        pinching: detector.pinching,
      })),
      pointerId: main.track.id,
      ratio: main.ratio,
      closeAt: main.detector.closeAt,
      openAt: main.detector.openAt,
      pose: main.pose,
      palm: this.#palm.progress,
      fist: this.#fist.progress,
      scaling: this.#scale !== null,
    };
  }
}
