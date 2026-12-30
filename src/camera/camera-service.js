import { Emitter } from '../core/emitter.js';
import { describeCameraError } from './errors.js';
import { classifyLabel, listCameras, nextCamera, pickCamera } from './device-classifier.js';
import { PROFILES, videoConstraints } from './profiles.js';
import { clampZoom, zoomModel } from './zoom.js';

export const CameraState = Object.freeze({
  OFF: 'off',
  REQUESTING: 'requesting',
  LIVE: 'live',
  INTERRUPTED: 'interrupted',
  SUSPENDED: 'suspended',
  ERROR: 'error',
});

const START_TIMEOUT_MS = 10_000;
const WATCHDOG_MS = 1_000;
const STALL_MS = 4_000;
const MUTE_GRACE_MS = 5_000;
const STABLE_MS = 10_000;
const MAX_RETRIES = 3;

const defaultClock = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
};

function stopStream(stream) {
  for (const track of stream?.getTracks?.() ?? []) track.stop();
}

function discard(stream) {
  stopStream(stream);
  return false;
}

/**
 * Dueño único de la cámara.
 *
 * Reglas que mantiene:
 *  - Nunca hay dos capturas abiertas: iOS corta la primera al abrir la segunda.
 *  - Cada arranque lleva un testigo. Si llega `stop()` mientras el permiso está
 *    pendiente, la captura que llegue tarde se cierra sin mostrarse.
 *  - `stop()` es síncrono: al volver, las pistas ya están paradas.
 *  - No usa la barra de direcciones ni el historial: en apps instaladas, cambiar
 *    la ruta hace que iOS vuelva a pedir permiso (WebKit 215884).
 *
 * Eventos: "change" (estado o datos) y "zoom".
 */
export class CameraService extends Emitter {
  #video;
  #media;
  #log;
  #clock;
  #isSecure;

  #token = 0;
  #stream = null;
  #track = null;
  #baseConstraints = {};
  #cameras = [];
  #lens = 'wide';
  #profile = PROFILES.high;
  #fps = 30;

  #zoomModel = zoomModel(null);
  #zoom = 1;
  #zoomTarget = null;
  #zoomBusy = false;
  #torch = false;
  #lensBeforeTorch = null;

  #retries = 0;
  #retryTimer = null;
  #watchTimer = null;
  #muteTimer = null;
  #lastAliveAt = 0;
  #lastMediaTime = -1;
  #liveSince = 0;
  #detach = [];

  state = CameraState.OFF;
  error = null;

  constructor({ video, mediaDevices, log, clock = defaultClock, isSecure = () => globalThis.isSecureContext }) {
    super();
    this.#video = video;
    this.#media = mediaDevices;
    this.#log = log;
    this.#clock = clock;
    this.#isSecure = isSecure;
    // El tamaño real cambia un poco después de pedirlo: se avisa cuando llega.
    video.addEventListener('resize', () => {
      if (this.state === CameraState.LIVE) this.emit('change', this.info);
    });
    // Safari de iOS 27 detiene el vídeo cuando la síntesis de voz habla (WebKit 218815).
    video.addEventListener('pause', () => {
      if (this.state !== CameraState.LIVE || globalThis.document?.hidden) return;
      this.#log?.warn('cámara', 'El sistema detuvo la imagen; se reanuda');
      Promise.resolve(video.play()).catch((error) => this.#log?.warn('cámara', 'No se pudo reanudar', error?.name));
    });
  }

  /** Datos medidos o declarados por la cámara. Nada se rellena a ojo. */
  get info() {
    const settings = this.#track?.getSettings?.() ?? {};
    return Object.freeze({
      state: this.state,
      error: this.error,
      lens: this.#track ? classifyLabel(this.#track.label) : null,
      label: this.#track?.label || null,
      width: this.#track ? this.#video.videoWidth || null : null,
      height: this.#track ? this.#video.videoHeight || null : null,
      declaredFps: settings.frameRate ? Math.round(settings.frameRate) : null,
      profile: this.#profile.id,
      cameras: this.#cameras,
      zoom: this.#zoom,
      zoomModel: this.#zoomModel,
      torch: this.#torch,
    });
  }

  get capturing() {
    return this.#stream !== null;
  }

  get wanted() {
    return { lens: this.#lens, profile: this.#profile.id };
  }

  async start({ lens = this.#lens, profile = this.#profile.id, automatic = false } = {}) {
    if (!automatic) this.#retries = 0;
    return this.#open({ lens, profile, deviceId: null, automatic });
  }

  /** Detiene la captura ahora mismo y olvida cualquier reintento pendiente. */
  stop(reason = 'usuario') {
    this.#token += 1;
    this.#retries = 0;
    this.#release();
    this.error = null;
    this.#setState(CameraState.OFF);
    this.#log?.info('cámara', 'Detenida', reason);
  }

  /** Suelta la cámara recordando que estaba en uso (segundo plano o modo sin cámara). */
  suspend(reason) {
    const inUse = [CameraState.LIVE, CameraState.REQUESTING, CameraState.INTERRUPTED].includes(this.state);
    if (!inUse) return false;
    this.#token += 1;
    this.#release();
    this.#setState(CameraState.SUSPENDED);
    this.#log?.info('cámara', 'En pausa', reason);
    return true;
  }

  async resume() {
    if (this.state !== CameraState.SUSPENDED) return false;
    this.#retries = 0;
    return this.#open({ lens: this.#lens, profile: this.#profile.id, deviceId: null, automatic: true });
  }

  async switchCamera(lens = null) {
    if (this.state !== CameraState.LIVE) return false;
    const currentId = this.#track.getSettings?.().deviceId;
    const target = lens ? pickCamera(this.#cameras, lens) : nextCamera(this.#cameras, currentId);
    if (!target || target.deviceId === currentId) return false;
    const previous = this.#lens;
    const lit = this.#torch;
    const ok = await this.#open({
      lens: target.lens === 'unknown' ? this.#lens : target.lens,
      profile: this.#profile.id,
      deviceId: target.deviceId,
      automatic: false,
    });
    if (!ok && this.state === CameraState.ERROR) this.#lens = previous;
    // La linterna sigue como estaba, si la otra cámara puede con ella.
    if (ok && lit) {
      await this.#pause(350);
      if (await this.#applyTorch(true)) this.emit('change', this.info);
    }
    return ok;
  }

  /** Cambia la resolución sin reabrir la cámara. */
  async applyProfile(id) {
    const profile = PROFILES[id];
    if (!profile || profile.id === this.#profile.id) return false;
    this.#profile = profile;
    if (this.state !== CameraState.LIVE) return false;
    const track = this.#track;
    this.#baseConstraints = { ...this.#baseConstraints, ...videoConstraints(profile, {}, this.#rate()) };
    try {
      await track.applyConstraints(this.#constraintsWithZoom());
      await this.#relight();
      this.#log?.info('cámara', `Calidad ${profile.name}`, `${profile.width}x${profile.height}`);
      this.emit('change', this.info);
      return true;
    } catch (error) {
      this.#log?.warn('cámara', 'No se pudo cambiar la calidad', error?.name);
      return false;
    }
  }

  /** 60 da un movimiento mucho más natural; 30 gasta menos y ve mejor a oscuras. */
  async setFps(fps) {
    if (fps === this.#fps) return false;
    this.#fps = fps;
    if (this.state !== CameraState.LIVE) return false;
    this.#baseConstraints = { ...this.#baseConstraints, ...videoConstraints(this.#profile, {}, this.#rate()) };
    try {
      await this.#track.applyConstraints(this.#constraintsWithZoom());
      await this.#relight();
      this.#log?.info('cámara', 'Ritmo pedido', this.#rate());
      this.emit('change', this.info);
      return true;
    } catch (error) {
      this.#log?.warn('cámara', 'No se pudo cambiar el ritmo', error?.name);
      return false;
    }
  }

  /** La calidad baja es para ahorrar: ahí no se piden 60. */
  #rate() {
    return this.#profile.id === 'low' ? 30 : this.#fps;
  }

  setZoom(value) {
    if (this.state !== CameraState.LIVE) return this.#zoom;
    const next = clampZoom(this.#zoomModel, value);
    if (next === this.#zoom) return next;
    this.#zoom = next;
    if (this.#zoomModel.mode === 'native') this.#queueNativeZoom(next);
    this.emit('zoom', { value: next, model: this.#zoomModel });
    return next;
  }

  /**
   * Enciende o apaga el flash. En Safari lo maneja la cámara principal: con la 0,5×
   * abierta, encenderlo congela la imagen. Se pasa primero a la 1× y, al apagarlo, se
   * vuelve a la que había.
   * @returns {Promise<{ on: boolean, lensChanged: boolean, sure: boolean }>} `sure` es
   *   falso si la cámara aceptó la orden pero no confirma que haya luz
   */
  async setTorch(on) {
    if (this.state !== CameraState.LIVE) {
      if (!on) return { on: false, lensChanged: false, sure: true };
      throw new Error('Enciende la cámara para usar la linterna');
    }
    let lensChanged = false;
    let result = null;
    if (on) {
      const before = this.#lens;
      // En la app de iPhone el flash enciende con cualquier lente: no hay que mover la imagen.
      const main = before === 'wide' || this.#track?.getCapabilities?.().torchAnyLens ? null : pickCamera(this.#cameras, 'wide');
      if (main && main.lens !== before && main.deviceId !== this.#track?.getSettings?.().deviceId) {
        lensChanged = await this.switchCamera('wide');
        if (lensChanged) {
          this.#lensBeforeTorch = before;
          // Recién abierta, la cámara aún se está ajustando y descarta la orden.
          await this.#pause(350);
        }
      }
      result = await this.#applyTorch(true);
      if (!result) {
        if (lensChanged) await this.#restoreLens();
        throw new Error('Este navegador no deja usar el flash. En iPhone hace falta iOS 17.4 o posterior');
      }
    } else {
      result = await this.#applyTorch(false);
      if (!result) throw new Error('La linterna no responde. Detén la cámara para apagarla');
      lensChanged = await this.#restoreLens();
    }
    this.#log?.info('cámara', on ? 'Linterna encendida' : 'Linterna apagada', result);
    this.emit('change', this.info);
    return { on, lensChanged, sure: result === 'sure' };
  }

  async #restoreLens() {
    const lens = this.#lensBeforeTorch;
    this.#lensBeforeTorch = null;
    if (!lens || this.#lens !== 'wide') return false;
    return this.switchCamera(lens);
  }

  /**
   * La linterna viaja SOLA. En iPhone, cambiar tamaño o zoom en la misma petición
   * reconfigura la cámara y el flash se apaga en el acto (WebKit 277128): se pedía, la
   * cámara decía que sí y no se encendía nada.
   * @returns {Promise<"sure"|"asked"|null>} encendida según la cámara, pedida sin
   *   confirmar, o nada
   */
  async #applyTorch(on) {
    const track = this.#track;
    // Si la cámara dice que no tiene flash, se la cree.
    if (on && this.#readCapabilities()?.torch === false) return null;
    try {
      await track.applyConstraints({ advanced: [{ torch: on }] });
      // El dato tarda un poco en ponerse al día, y a veces no llega (WebKit 280970).
      for (let i = 0; i < 6 && track.getSettings?.().torch !== on; i += 1) await this.#pause(90);
      if (track !== this.#track) return null;
      const sure = track.getSettings?.().torch === on;
      if (on && !sure && this.#readCapabilities()?.torch === undefined) throw new Error('sin flash');
      this.#torch = on;
      return sure ? 'sure' : 'asked';
    } catch (error) {
      this.#log?.warn('cámara', 'La linterna no respondió', error?.name);
      return null;
    }
  }

  #pause(ms) {
    return new Promise((resolve) => this.#clock.setTimeout(resolve, ms));
  }

  /** Tras cambiar tamaño, ritmo o zoom iOS apaga el flash: se vuelve a pedir. */
  async #relight() {
    if (this.#torch && this.#track) await this.#applyTorch(true);
  }

  /** El contador de vídeo avisa aquí de cada fotograma: alimenta al vigilante. */
  notifyFrame() {
    this.#lastAliveAt = this.#clock.now();
  }

  // ---------------------------------------------------------------- interno

  async #open({ lens, profile, deviceId, automatic }) {
    const token = (this.#token += 1);
    this.#release();
    this.#lens = lens;
    this.#profile = PROFILES[profile] ?? PROFILES.high;
    this.error = null;
    this.#setState(automatic && this.#retries > 0 ? CameraState.INTERRUPTED : CameraState.REQUESTING);

    if (!this.#isSecure()) return this.#fail('insecure');
    if (typeof this.#media?.getUserMedia !== 'function') return this.#fail('unsupported');

    try {
      let stream = await this.#acquire(deviceId ?? pickCamera(this.#cameras, lens)?.deviceId);
      if (token !== this.#token) return discard(stream);

      await this.#refreshCameras();
      if (token !== this.#token) return discard(stream);

      // Las etiquetas solo existen tras el permiso: si la primera captura no es
      // la lente pedida, se corrige una única vez.
      if (!deviceId) {
        const got = classifyLabel(stream.getVideoTracks()[0]?.label);
        const target = pickCamera(this.#cameras, lens);
        if (target && got !== lens) {
          stopStream(stream);
          stream = await this.#acquire(target.deviceId);
          if (token !== this.#token) return discard(stream);
        }
      }

      // Desde aquí la captura pertenece al servicio: cualquier stop() la cierra.
      this.#stream = stream;
      this.#track = stream.getVideoTracks()[0];
      this.#watchTrack(this.#track, token);
      this.#zoomModel = zoomModel(this.#readCapabilities());
      this.#zoom = clampZoom(this.#zoomModel, this.#zoomModel.mode === 'native' ? this.#track.getSettings?.().zoom ?? 1 : 1);

      await this.#play(stream);
      if (token !== this.#token) return false;

      this.#liveSince = this.#clock.now();
      this.#lastAliveAt = this.#liveSince;
      this.#lastMediaTime = -1;
      this.#setState(CameraState.LIVE);
      this.emit('zoom', { value: this.#zoom, model: this.#zoomModel });
      this.#log?.info('cámara', 'Encendida', `${this.#track.label || 'sin etiqueta'} ${this.#video.videoWidth}x${this.#video.videoHeight}`);
      this.#armWatchdog(token);
      return true;
    } catch (error) {
      if (token !== this.#token) return false;
      return this.#fail(error, { automatic });
    }
  }

  async #acquire(deviceId) {
    const base = videoConstraints(this.#profile, {}, this.#rate());
    const attempts = [];
    if (deviceId) attempts.push({ ...base, deviceId: { exact: deviceId } });
    const facing = this.#lens === 'front' ? 'user' : 'environment';
    attempts.push({ ...base, facingMode: { ideal: facing } }, true);

    let lastError;
    for (const video of attempts) {
      try {
        const stream = await this.#media.getUserMedia({ audio: false, video });
        this.#baseConstraints = video === true ? base : video;
        return stream;
      } catch (error) {
        lastError = error;
        // Sin permiso o con la cámara ocupada, insistir solo repite el aviso.
        if (!['OverconstrainedError', 'NotFoundError', 'ConstraintNotSatisfiedError'].includes(error?.name)) throw error;
      }
    }
    throw lastError;
  }

  async #refreshCameras() {
    try {
      this.#cameras = listCameras(await this.#media.enumerateDevices());
    } catch (error) {
      this.#log?.warn('cámara', 'No se pudieron listar las cámaras', error?.name);
    }
  }

  #readCapabilities() {
    try {
      return this.#track.getCapabilities?.() ?? null;
    } catch {
      return null;
    }
  }

  async #play(stream) {
    const video = this.#video;
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = this.#clock.setTimeout(() => {
        const error = new Error('sin imagen');
        error.name = 'TimeoutError';
        reject(error);
      }, START_TIMEOUT_MS);
    });
    const metadata = new Promise((resolve) => {
      if (video.readyState >= 1 && video.srcObject === stream) resolve();
      else video.addEventListener('loadedmetadata', resolve, { once: true });
    });
    video.srcObject = stream;
    try {
      await Promise.race([Promise.all([metadata, video.play()]), timeout]);
    } finally {
      this.#clock.clearTimeout(timer);
    }
  }

  #watchTrack(track, token) {
    const guard = (fn) => () => {
      if (token === this.#token) fn();
    };
    const handlers = {
      ended: guard(() => this.#recover('la pista terminó')),
      mute: guard(() => {
        // Una llamada entrante silencia la cámara; suele volver sola.
        this.#setState(CameraState.INTERRUPTED);
        this.#clock.clearTimeout(this.#muteTimer);
        this.#muteTimer = this.#clock.setTimeout(guard(() => this.#recover('sin señal')), MUTE_GRACE_MS);
      }),
      unmute: guard(() => {
        this.#clock.clearTimeout(this.#muteTimer);
        if (this.state !== CameraState.INTERRUPTED) return;
        this.#lastAliveAt = this.#clock.now();
        this.#setState(CameraState.LIVE);
      }),
    };
    for (const [type, fn] of Object.entries(handlers)) {
      track.addEventListener(type, fn);
      this.#detach.push(() => track.removeEventListener(type, fn));
    }
  }

  #armWatchdog(token) {
    this.#watchTimer = this.#clock.setTimeout(() => {
      if (token !== this.#token) return;
      const now = this.#clock.now();
      if (this.#video.currentTime !== this.#lastMediaTime) {
        this.#lastMediaTime = this.#video.currentTime;
        this.#lastAliveAt = now;
      }
      if (this.state === CameraState.LIVE) {
        if (now - this.#lastAliveAt > STALL_MS) {
          this.#recover('sin fotogramas');
          return;
        }
        if (this.#retries > 0 && now - this.#liveSince > STABLE_MS) this.#retries = 0;
      }
      this.#armWatchdog(token);
    }, WATCHDOG_MS);
  }

  #recover(reason) {
    if (this.#retries >= MAX_RETRIES) {
      this.#token += 1;
      this.#log?.error('cámara', 'No se pudo recuperar', reason);
      this.#fail('stalled');
      return;
    }
    this.#retries += 1;
    const token = (this.#token += 1);
    const delay = 800 * 2 ** (this.#retries - 1);
    this.#release();
    this.#setState(CameraState.INTERRUPTED);
    this.#log?.warn('cámara', `Reintento ${this.#retries} de ${MAX_RETRIES}`, reason);
    this.#retryTimer = this.#clock.setTimeout(() => {
      if (token !== this.#token) return;
      this.#open({ lens: this.#lens, profile: this.#profile.id, deviceId: null, automatic: true });
    }, delay);
  }

  /** Ajustes completos y zoom: applyConstraints sustituye todo lo anterior. La linterna va aparte. */
  #constraintsWithZoom() {
    return this.#zoomModel.mode === 'native' ? { ...this.#baseConstraints, advanced: [{ zoom: this.#zoom }] } : { ...this.#baseConstraints };
  }

  /** Solo viaja el último valor: arrastrar un deslizador no encola 60 peticiones. */
  async #queueNativeZoom(value) {
    this.#zoomTarget = value;
    if (this.#zoomBusy) return;
    this.#zoomBusy = true;
    try {
      while (this.#zoomTarget !== null && this.#track) {
        const track = this.#track;
        this.#zoomTarget = null;
        await track.applyConstraints(this.#constraintsWithZoom());
      }
      await this.#relight();
    } catch (error) {
      this.#log?.warn('cámara', 'El zoom de la cámara falló; se usa el digital', error?.name);
      this.#zoomTarget = null;
      this.#zoomModel = zoomModel(null);
      this.#zoom = clampZoom(this.#zoomModel, value);
      this.emit('zoom', { value: this.#zoom, model: this.#zoomModel });
    } finally {
      this.#zoomBusy = false;
    }
  }

  #release() {
    for (const timer of [this.#retryTimer, this.#watchTimer, this.#muteTimer]) this.#clock.clearTimeout(timer);
    this.#retryTimer = null;
    this.#watchTimer = null;
    this.#muteTimer = null;
    for (const off of this.#detach) off();
    this.#detach = [];
    this.#zoomTarget = null;
    stopStream(this.#stream);
    this.#stream = null;
    this.#track = null;
    this.#torch = false;
    if (this.#video.srcObject) {
      this.#video.pause();
      this.#video.srcObject = null;
    }
  }

  #fail(error, { automatic = false } = {}) {
    this.#release();
    this.error = describeCameraError(error, { automatic });
    this.#log?.error('cámara', this.error.title, this.error.cause ?? this.error.code);
    this.#setState(CameraState.ERROR);
    return false;
  }

  #setState(state) {
    this.state = state;
    this.emit('change', this.info);
  }
}
