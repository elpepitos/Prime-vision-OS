import { BRAND } from './config/brand.js';
import { getMode } from './config/modes.js';
import { CameraService, CameraState } from './camera/camera-service.js';
import { QualityGovernor } from './camera/quality-governor.js';
import { createBenchmark } from './core/benchmark.js';
import { detectCapabilities, isAppleMobile } from './core/capabilities.js';
import { RateMeter, VideoFrameMeter } from './core/fps-meter.js';
import { FrameLoop } from './core/frame-loop.js';
import { layoutRect, visibleSource } from './core/geometry.js';
import { createLogger } from './core/logger.js';
import { Settings, SETTINGS_KEY } from './core/settings.js';
import { createStore } from './core/store.js';
import { WakeLock } from './core/wake-lock.js';
import { LightProbe } from './camera/light-probe.js';
import { viewFactor, viewLabel } from './camera/view.js';
import { HeatGovernor } from './core/heat-governor.js';
import { HeadTracker } from './sensors/head-tracker.js';
import { createBattery } from './sensors/battery.js';
import { OrientationSensor, cardinalName } from './sensors/orientation.js';
import { focalLength } from './spatial/projection.js';
import { Space } from './spatial/space.js';
import { AnalysisService } from './vision/analysis-service.js';
import { HandController } from './vision/hands/hand-controller.js';
import { createFrameReader } from './vision/hands/hand-follow.js';
import { HandPace } from './vision/hands/hand-pace.js';
import { HandTracker } from './vision/hands/hand-tracker.js';
import { APPLE_PROFILE, DEFAULT_PROFILE } from './vision/hands/pinch-detector.js';
import { InferenceScheduler } from './vision/inference-scheduler.js';
import { ModuleRack } from './assistant/contracts.js';
import { Orchestrator } from './assistant/orchestrator.js';
import { sphereStatus } from './assistant/status.js';
import { batteryLine, createStartupVoice, greeting, startupReport } from './assistant/startup-voice.js';
import { registerSystemTools } from './assistant/system-tools.js';
import { ToolRegistry } from './assistant/tool-registry.js';
import { createClipVoice, silence } from './assistant/voice/clip-voice.js';
import { createCommandProvider, createWit } from './assistant/voice/command-provider.js';
import { addressed, bestCommand, plainOrder } from './assistant/voice/intents.js';
import { L, spokenTime } from './assistant/voice/lines.js';
import { earIsStored } from './assistant/voice/ear/ear-files.js';
import { createObjectEye } from './vision/objects/object-eye.js';
import { OBJECTS } from './vision/objects/names.js';
import { createLocalEar } from './assistant/voice/ear/local-ear.js';
import { createSpeechInput } from './assistant/voice/speech-input.js';
import { normalize, splitWake } from './assistant/voice/text.js';
import { VoiceSession } from './assistant/voice/voice-session.js';
import { attachKeyboard, attachStageGestures } from './input/stage-gestures.js';
import { GazePointer } from './input/gaze-pointer.js';
import { VirtualPointer } from './input/virtual-pointer.js';
import { appendNote, NOTES_KEY } from './apps/notes.js';
import { createMusicPlayer, LAST_KEY } from './apps/music/player.js';
import { createCantani } from './apps/cantani/service.js';
import { OFFSETS_KEY } from './apps/cantani/conductor.js';
import { CACHE_KEY as LYRICS_KEY } from './apps/cantani/lyrics.js';
import { SPOTIFY_KEY } from './apps/spotify.js';
import { createShelf } from './core/files.js';
import { createMediaDesk } from './apps/media/desk.js';
import { VIDEOS_KEY } from './apps/media/library.js';
import { createSounds } from './core/sounds.js';
import { createEstela } from './games/estela/estela.js';
import { createPlaces, meanHeading, PLACES_KEY } from './spatial/places.js';
import { createSaid, SAID_KEY } from './assistant/voice/said.js';
import { createCalibrationPanel } from './ui/calibration-panel.js';
import { h } from './ui/dom.js';
import { createDockTether, createExitTether, createFloating } from './ui/floating.js';
import { createGestureDiagnostics } from './ui/gesture-diagnostics.js';
import { createHandCutout } from './ui/hand-cutout.js';
import { createHandOverlay } from './ui/hand-overlay.js';
import { watchHandGuide } from './ui/hand-guide.js';
import { createModeSelector } from './ui/mode-selector.js';
import { createEarCheck } from './ui/ear-check.js';
import { createSettingsPanel } from './ui/settings-panel.js';
import {
  createCameraNotice,
  createCameraSwitch,
  createExitButton,
  createCompass,
  createDock,
  createIsland,
  createRotateNotice,
} from './ui/shell.js';
import { Sphere } from './ui/sphere.js';
import { createStartScreen } from './ui/start-screen.js';
import { createToasts } from './ui/toasts.js';
import { createMicLight, createVoiceBar, createVoiceButton, createVoiceConsent } from './ui/voice-ui.js';
import { registerServiceWorker } from './pwa.js';
import { can, connectNative, nativeBattery } from './native/shell.js';
import { createNativeCamera } from './native/native-camera.js';
import { NativeHandTracker, createPhoneDots } from './native/native-hands.js';
import { createOwnHands } from './vision/hands/own-hands.js';
import { createNativeSpeaker, createNativeSpeech } from './native/native-voice.js';
import { siteOf } from './config/sites.js';
import { createWebShelf } from './native/native-web.js';
import { createNativeEar } from './native/native-ear.js';

const $ = (id) => document.getElementById(id);

/** Marca que se pone mientras el oído arranca y se quita si todo va bien. */
const EAR_TRIAL = 'pvos.oido';

/** Ajustes que cambian cómo responde la mano. */
const HAND_KEYS = new Set([
  'hands', 'aimWith', 'handCount', 'dominantHand', 'handReach', 'steadiness', 'pinch', 'pinchClose', 'pinchOpen', 'pinchMix', 'pinchSlack', 'pinchAimMs',
  'gesturePinch', 'gestureDrag', 'gestureScroll', 'gestureScale', 'gesturePalm', 'gestureFist', 'dwell', 'dwellSeconds', 'cursorLabel', 'gestureDebug',
]);

function safeStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function boot() {
  const root = document.documentElement;
  /** La app de iPhone que nos lleva dentro, o null en un navegador. */
  const native = connectNative();
  // Cada reconocedor marca las yemas a su manera. Lo que mida la calibración manda sobre esto.
  const factoryPinch = native ? APPLE_PROFILE : DEFAULT_PROFILE;
  const nativeCamera = native && createNativeCamera(native);
  if (native) {
    root.classList.add('is-native');
    nativeCamera.video.id = 'camera';
    nativeCamera.video.className = 'camera';
    $('camera').replaceWith(nativeCamera.video);
  }
  const [stage, video, backdrop, hud, spaceLayer, ui, fixed, probe] = [
    'stage', 'camera', 'backdrop', 'hud', 'space', 'ui', 'fixed', 'safe-probe',
  ].map($);

  // -------------------------------------------------------------- servicios
  const log = createLogger();
  const storage = safeStorage();
  const capabilities = detectCapabilities(globalThis, native);
  const settings = new Settings({ storage, log });
  const loop = new FrameLoop({ log });
  const camera = new CameraService({ video, mediaDevices: nativeCamera?.media ?? navigator.mediaDevices, log });
  const sensors = new OrientationSensor({ log });
  const head = new HeadTracker();
  const heat = new HeatGovernor();
  const light = new LightProbe(video);
  // La app de iPhone ya deja la pantalla encendida por su cuenta.
  const wakeLock = new WakeLock({ log, ...(native ? { api: { request: async () => Object.assign(new EventTarget(), { release: async () => {} }) } } : {}) });
  const governor = new QualityGovernor();
  const renderMeter = new RateMeter();
  let videoFrames = 0;
  const frameMeter = new VideoFrameMeter(video, {
    onFrame: () => {
      videoFrames += 1;
      camera.notifyFrame();
      followHands();
    },
  });
  /** Lleva los puntos con la imagen entre una lectura del modelo y la siguiente. */
  const reader = createFrameReader({ video });
  function followHands() {
    // En la app el vídeo es un lienzo quieto: seguir la mano en él dejaba los puntos clavados.
    if (native || !store.get().hands.present || start.active || document.hidden) return;
    if (reader.read(videoFrames)) pace.moving(performance.now(), reader.follower.motion);
  }
  const scheduler = new InferenceScheduler({ log });
  const rack = new ModuleRack();
  const tools = new ToolRegistry({ log });

  const store = createStore({
    started: false,
    mode: null,
    clean: false,
    launcher: true,
    visible: !document.hidden,
    camera: camera.info,
    zoom: { value: 1, model: camera.info.zoomModel },
    fpsVideo: null,
    fpsRender: null,
    analysis: null,
    analysisHz: null,
    light: null,
    hands: { status: 'off', progress: 0, present: false },
    windows: { open: [], minimized: [], pinned: [] },
    playing: false,
    voice: { state: 'off', mic: false, text: '', from: null },
    /** El oído propio: off, asking, loading, ready o failed. */
    ear: { state: 'off', progress: 0 },
    dictating: false,
    /** Se está apuntando con la cabeza, no con el dedo. */
    gazing: false,
    sphere: { state: 'standby', message: 'Cámara apagada' },
    /** Lo último que se ha reconocido en el centro de la vista. */
    seen: null,
  });

  let area = { left: 0, top: 0, width: 0, height: 0, scale: 1 };
  let activeMode = null;
  let modeRequest = 0;
  let windows = null;
  let busy = false;
  let handsFailed = false;
  let calibrationOffered = false;
  let lastPinch = -Infinity;
  /** Aumento que había al juntar las dos pinzas; null si lo que se estira es una ventana. */
  let zoomFrom = null;

  const getStage = () => ({ width: stage.clientWidth, height: stage.clientHeight });
  /** Lo que se come la muesca del iPhone a cada lado. */
  const safeSides = () => {
    const style = getComputedStyle(root);
    return { safeLeft: Number.parseFloat(style.getPropertyValue('--safe-l')) || 0, safeRight: Number.parseFloat(style.getPropertyValue('--safe-r')) || 0 };
  };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const portrait = matchMedia('(orientation: portrait)');
  const isStill = () => settings.get('reduceMotion') || reducedMotion.matches;
  const getPixelRatio = () => (settings.get('powerSave') ? 1 : 2);
  const wantedProfile = () => {
    // En la app el tamaño de la imagen lo fija el teléfono; aquí solo se elegiría gastar menos.
    if (native) return settings.get('powerSave') ? 'low' : 'high';
    if (settings.get('powerSave')) return 'low';
    const quality = settings.get('quality');
    return quality === 'auto' ? governor.profile : quality;
  };

  // ----------------------------------------------------------------- espacio
  /** Lo que ve la cámara y lo que mide la pantalla: de ahí sale dónde cae cada cosa. */
  const space = new Space({
    layer: spaceLayer,
    head,
    anchored: () => settings.get('anchor') && camera.state === CameraState.LIVE,
    getFocal: () => {
      const { camera: info, zoom } = store.get();
      return focalLength({
        ...getStage(),
        videoWidth: info.width ?? 16,
        videoHeight: info.height ?? 9,
        lens: info.lens ?? 'wide',
        zoom: zoom.value,
        fov: nativeCamera?.fov(info.lens) ?? null,
        tune: settings.get('anchorTune'),
      });
    },
  });

  // ---------------------------------------------------------------- acciones
  const toastHost = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
  const toast = createToasts(toastHost);
  const ownVoice = () => settings.get('voiceName') === 'jarvis';
  const phoneOptions = {
    preferred: () => (ownVoice() ? '' : settings.get('voiceName')),
    onError: (reason) => log.warn('voz', 'No se pudo reproducir la voz', reason),
  };
  const phoneVoice = native ? createNativeSpeech({ native, ...phoneOptions }) : createStartupVoice(phoneOptions);
  const startupVoice = createClipVoice({
    phone: phoneVoice,
    speaker: native ? createNativeSpeaker(native) : null,
    enabled: ownVoice,
    // Mientras habla no se escucha a sí mismo.
    onSpeaking: (on) => ear.hush(on),
    onError: (reason) => log.warn('voz', 'La voz incluida no ha sonado', reason),
  });
  /** Elige entre varias maneras de decir lo mismo, sin repetir las recientes. */
  const pick = createSaid({ storage });
  let startupAnnounced = false;
  let waitingHandsAnnouncement = false;
  function announce(text, { force = false, speech = text } = {}) {
    toast(text, { duration: 6000 });
    // Con el dictado del navegador abierto se oiría a sí mismo: entonces solo se muestra. El
    // oído propio se tapa solo mientras habla.
    if ((force || settings.get('startupVoice')) && !document.hidden && (!voice.active || earInUse())) startupVoice.speak(speech);
  }
  function announceReport(wantsCamera, force = false) {
    const state = store.get();
    const facts = { camera: state.camera, hands: state.hands,
      wantsCamera, wantsHands: settings.get('hands'), persistent: settings.persistent, battery: battery.read() };
    announce(startupReport(facts), { force, speech: startupReport(facts, { spoken: true, pick }) });
    waitForHands(wantsCamera);
  }
  /** Si la mano aún se está cargando, se dirá cuando esté. */
  function waitForHands(wantsCamera) {
    const state = store.get();
    waitingHandsAnnouncement = settings.get('startupVoice') && wantsCamera &&
      state.camera.state === CameraState.LIVE && settings.get('hands') &&
      !['ready', 'failed'].includes(state.hands.status);
  }
  /** Safari no enseña la batería; en el resto se avisa al 20, al 10 y al 5 %. */
  const battery = createBattery({
    ...(native ? { nav: nativeBattery(native) } : {}),
    onLow: (now) => {
      if (startupAnnounced) announce(`Batería al ${now.percent} %, señor.`, { speech: batteryLine(now, pick) });
    },
  });
  battery.start();
  // Dentro de la app no se adivina el calor: lo dice el teléfono.
  // El teléfono sabe cuánto tarda cada imagen en salir: las ventanas giran al mismo tiempo que ella.
  native?.on('state', ({ shownAfter }) => head.setDelay(shownAfter));
  native?.on('thermal', ({ level }) => {
    const change = heat.report(level, performance.now());
    if (!change) return;
    log.info('calor', heat.now.name, `${change.why}, a los ${Math.round(change.t / 60)} min`);
    syncPower();
    if (change.to > change.from && change.to === 2) announce('El teléfono se está calentando. Bajo el ritmo para que aguante', { speech: L.powerOn[1] });
    if (change.to === 3) toast('Está muy caliente. Quítale la funda o déjalo descansar unos minutos', { duration: 9000 });
  });
  /** iOS dibuja a la mitad en modo de bajo consumo: es lo único que deja ver de la batería. */
  let lowPower = false;
  /** Toda orden de botones y teclado pasa por el registro de herramientas. */
  const run = async (name, args = {}, source = 'touch') => {
    const result = await tools.execute(name, args, { source });
    // Los fallos de cámara ya tienen su propia tarjeta.
    if (!result.ok && name !== 'camera.start') toast(result.message);
    if (result.ok && name === 'game.start') announce(pick(L.game.start));
    if (result.ok && name === 'camera.set_torch') {
      const { on, lensChanged, sure } = result.value ?? {};
      if (on && !sure) toast('He pedido el flash, pero el teléfono no confirma que haya luz', { duration: 6000 });
      else if (on && lensChanged) toast('He pasado a la cámara 1×: es la que maneja el flash', { duration: 5200 });
    }
    return result;
  };

  /** Lo que se ve en pantalla: es lo que miden el análisis y la mano. */
  const getView = () => {
    const { value, model } = store.get().zoom;
    return { ...getStage(), zoom: model.mode === 'digital' ? value : 1 };
  };
  const analysis = new AnalysisService({
    video,
    log,
    getView,
  });
  scheduler.register({
    id: 'frame',
    hz: 8,
    load: () => analysis.load(),
    run: () => analysis.run(),
    dispose: () => analysis.dispose(),
    onResult: (result) => {
      sphere.setMotion(result.motion.energy);
      store.set({ analysis: result });
    },
  });

  // -------------------------------------------------------------------- manos
  const patchHands = (patch) => store.set({ hands: { ...store.get().hands, ...patch } });
  const gestures = createGestureDiagnostics();
  const overlay = createHandOverlay({ getStage, follower: native ? null : reader.follower, toFrame: (p) => mapToFrame(p, false), toScreen: (p) => mapToFrame(p, true) });
  /** Superficies que tapan la cámara: por delante de ellas pasa la mano. */
  const cutout = createHandCutout({
    getStage,
    isShaded: () => root.classList.contains('has-surfaces'),
    getShapes: () => {
      if (store.get().clean || game.active) return [];
      const fixedOnes = [ui.querySelector('.dock'), ui.querySelector('.island'), ui.querySelector('.selector'), panel.isOpen && panel.element, ...ui.querySelectorAll('.panel')];
      return [...(activeMode?.surfaces?.() ?? []), ...fixedOnes].filter((item) => item && !item.hidden).map((item) => {
        const r = item.getBoundingClientRect();
        return [{ x: r.left, y: r.top }, { x: r.right, y: r.top }, { x: r.right, y: r.bottom }, { x: r.left, y: r.bottom }];
      });
    },
  });
  /**
   * La app nueva las aparta ella, y así ni las dibuja; con la de antes se hace aquí. En Safari no:
   * no dice qué lente es, y sin saber cuánto abarca no se sabe a qué distancia está una mano.
   */
  const ownHands = createOwnHands({ enabled: () => Boolean(native) && settings.get('onlyMine') && !can(native, 'mine'), getView: () => ({ ...getStage(), view: viewFactor(store.get().camera, store.get().zoom.value) }) });
  const tellMine = () => can(native, 'mine') && native.ask('hands.mine', { on: settings.get('onlyMine') }).catch(() => {});
  const phoneDots = can(native, 'dots') ? createPhoneDots(native, () => controller.frame) : null;
  const pace = new HandPace();
  pace.setFree(Boolean(native));
  const pointer = new VirtualPointer({
    cursor: $('cursor'),
    onEvent: (name, text) => {
      if (name === 'touch') toast(text, { duration: 5200 });
      if (name === 'air') run('mode.exit', {}, 'gesture');
      const label = { click: 'Pulsación', dwell: 'Permanencia', drag: 'Arrastre', cancel: 'Cancelado', touch: 'Exige el dedo', air: 'Mantenida en el aire' }[name];
      gestures.log(text ? `${label}: ${text}` : label);
    },
  });
  /** El centro de la vista hace de puntero: lo mueve la cabeza, sin retraso ni temblor. */
  const gaze = new GazePointer({ pointer, space, getStage });
  /** Dos pellizcos seguidos al aire: Inicio, o la interfaz de vuelta si estaba oculta. */
  function onPinch() {
    settings.set('handsLearned', true);
    const now = performance.now();
    const twice = now - lastPinch < 900;
    lastPinch = pointer.overNothing || store.get().clean ? now : -Infinity;
    if (exitTether.attached && pointer.overNothing) exitTether.raise();
    if (!twice || lastPinch === -Infinity || game.active) return;
    lastPinch = -Infinity;
    if (store.get().clean) toggleClean(false);
    else run('ui.home', {}, 'gesture');
  }
  const controller = new HandController({
    pointer,
    gaze,
    view: getStage,
    onEvent: (name, data) => {
      if (name === 'found' || name === 'lost') patchHands({ present: name === 'found' });
      if (name === 'pinch') onPinch();
      if (name === 'reach') windows?.push(data.factor);
      // Jugando, una mano abierta es una mano que corta, no un gesto.
      if (name === 'palm' && !game.active) run('ui.toggle_menu', {}, 'gesture');
      if (name === 'fist' && !game.active && windows?.activeId) run('windows.minimize', {}, 'gesture');
      // Dos pinzas que se separan: la ventana en uso o, si no hay ninguna, la imagen.
      if (name === 'scale-start') {
        lastPinch = -Infinity;
        zoomFrom = windows?.activeId || game.active ? null : camera.info.zoom;
        if (zoomFrom === null) windows?.startScale();
      }
      if (name === 'scale') {
        if (zoomFrom === null) windows?.scaleTo(data.factor);
        else camera.setZoom(zoomFrom * data.factor ** 1.4);
      }
      if (name === 'scale-end') {
        if (zoomFrom === null) windows?.endScale();
        zoomFrom = null;
      }
      const label = { found: 'Mano encontrada', lost: 'Mano perdida', pinch: 'Pinza', release: 'Pinza abierta', palm: 'Palma', fist: 'Puño', 'scale-start': 'Dos manos', 'scale-end': 'Fin de dos manos' }[name];
      if (label) gestures.log(label);
    },
  });
  const calibration = createCalibrationPanel({
    onSave: ({ close, open, mix, slack, aimMs, quality, pinches }) => {
      for (const [key, value] of Object.entries({
        pinchClose: close, pinchOpen: open, pinchMix: mix, pinchSlack: slack, pinchAimMs: aimMs, pinch: 0.3, calibrated: true,
      })) settings.set(key, value);
      log.info('manos', 'Pinza calibrada', { close, open, mix, slack, aimMs, quality, pinches });
    },
    onEnd: () => {
      overlay.clear();
      cutout.clear();
    },
  });
  const tracker = new (native ? NativeHandTracker : HandTracker)({
    native,
    video,
    log,
    getView,
    onProgress: (progress) => patchHands({ progress }),
  });

  /** Entre la pantalla, que recorta la imagen, y la imagen entera de la cámara. */
  function mapToFrame({ x, y }, back) {
    const { width, height, zoom } = getView();
    const [w, h] = [video.videoWidth || 16, video.videoHeight || 9];
    const seen = visibleSource(w, h, width, height, zoom);
    return back ? { x: ((x * w - seen.sx) / seen.sw) * width, y: ((y * h - seen.sy) / seen.sh) * height } : { x: ((x / width) * seen.sw + seen.sx) / w, y: ((y / height) * seen.sh + seen.sy) / h };
  }

  /** Mientras se calibra, la mano no maneja nada: solo se mide. */
  function onHands({ hands: all, delay, late = delay, image, spent }, t) {
    heat.spent(`${pace.hands}/${all.length}`, spent);
    const hands = ownHands.filter(all);
    // Mientras se enciende no hay nada que señalar ni nada que tapar.
    if (start.active) {
      controller.release();
      cutout.clear();
      overlay.clear();
      return;
    }
    if (!calibration.active) {
      controller.update(hands, t, delay, late);
      const { hands: seen, closeAt } = controller.frame;
      pace.read({ t, hands: hands.length, busy: pointer.busy || seen.some((hand) => hand.pinching), near: seen.some((hand) => !hand.lost && hand.ratio < closeAt + 0.22) });
      paceHands(t);
      overlay.update(controller.frame, t - late, framesSeen);
      if (image && settings.get('handInFront') && heat.handInFront) cutout.draw(controller.frame.hands, image);
      else cutout.clear();
      return;
    }
    const { width, height } = getStage();
    const wanted = settings.get('dominantHand');
    const hand = hands.find((item) => item.side === wanted) ?? hands[0] ?? null;
    const points = hand?.points.map((p) => ({ x: p.x * width, y: p.y * height, z: p.z }));
    if (store.get().hands.present !== Boolean(hand)) patchHands({ present: Boolean(hand) });
    pace.read({ t, hands: hands.length, busy: true });
    paceHands(t);
    calibration.update(hand && { points, world: hand.world }, t);
    overlay.update({ hands: hand ? [{ id: 0, points, lost: false, pinching: false }] : [] }, t - late, framesSeen);
  }

  /** Cada lectura decide cuándo hace falta la siguiente. */
  function paceHands(t) {
    pace.setFull(calibration.active || game.active);
    scheduler.setHz('hands', pace.rate(t));
    tracker.setHands(pace.hands);
  }

  let framesSeen = -1;
  let lastHandRun = 0;
  scheduler.register({
    id: 'hands',
    hz: 15,
    priority: 0.3,
    // Un fotograma, una lectura. Si el navegador deja de avisar, no se para.
    ready: () => native ? tracker.fresh :
      frameMeter.source !== 'requestVideoFrameCallback' || videoFrames !== framesSeen || performance.now() - lastHandRun > 120,
    load: () => tracker.load(),
    run: (t) => {
      framesSeen = videoFrames;
      lastHandRun = performance.now();
      return tracker.run(t);
    },
    dispose: () => tracker.dispose(),
    onResult: onHands,
  });

  /**
   * Con la mirada se maneja lo que está en la habitación. Jugando se corta con la mano, y en
   * Cinema e Immersive la pantalla no está en ningún sitio: ahí apunta el dedo.
   */
  let aimedMode = null;
  function syncAim() {
    const { started, playing, mode, hands } = store.get();
    const looking = started && settings.get('hands') && hands.status !== 'failed' && settings.get('aimWith') === 'gaze' && space.anchored && !playing
      && !start.active && !calibration.active && ['spatial', 'reality', 'stark'].includes(mode);
    if (looking === gaze.active && mode === aimedMode) return;
    aimedMode = mode;
    // Primero el controlador suelta lo que tuviera, con el puntero de antes.
    controller.configure({ aim: looking ? 'gaze' : 'finger' });
    gaze.setActive(looking);
    store.set({ gazing: looking });
    root.classList.toggle('is-gazing', looking);
    // En Stark no hay barra: lo único que baja a la habitación es la salida.
    dockTether.setAttached(looking && mode !== 'stark');
    exitTether.setAttached(looking && mode === 'stark');
    if (!looking) {
      floatingPanel.set(false);
      floatingModes.set(false);
    } else if (panel.isOpen) floatingPanel.set(true);
  }

  function syncHandOptions() {
    // Con la mano se apunta peor que con la yema: los botones crecen.
    root.classList.toggle('has-hands', settings.get('hands'));
    const get = (key) => settings.get(key);
    // El deslizador de sensibilidad corrige lo aprendido: en el centro no toca nada.
    const sensitivity = 1 + (get('pinch') - 0.3) * 2;
    controller.configure({
      dominant: get('dominantHand'),
      reach: get('handReach'),
      steadiness: get('steadiness'),
      profile: {
        close: (get('calibrated') ? get('pinchClose') : factoryPinch.close) * sensitivity,
        open: (get('calibrated') ? get('pinchOpen') : factoryPinch.open) * sensitivity,
        mix: get('pinchMix'),
        slack: get('pinchSlack'),
        aimMs: get('pinchAimMs'),
      },
      pinch: get('gesturePinch'),
      drag: get('gestureDrag'),
      scale: get('gestureScale'),
      palm: get('gesturePalm'),
      fist: get('gestureFist'),
    });
    pointer.configure({
      dwell: get('dwell'),
      dwellMs: get('dwellSeconds') * 1000,
      scroll: get('gestureScroll'),
      label: get('cursorLabel'),
    });
    pace.setWanted(get('handCount') === 'two' ? 2 : 1);
    gestures.show(get('gestureDebug') && store.get().started);
    applyHandLoad();
  }

  function applyHandLoad() {
    tellMine();
    pace.setSlowEngine(tracker.backend === 'página');
    pace.setScale(heat.now.hands);
    paceHands(performance.now());
  }

  function calibrate() {
    if (store.get().hands.status !== 'ready') throw new Error('Para calibrar, enciende la cámara y espera a que el control con la mano esté listo');
    if (calibration.active) return;
    panel.close();
    controller.release();
    calibration.start();
  }

  /** Una vez por sesión, y solo mientras no se haya hecho. En mitad de una partida, espera. */
  function offerCalibration() {
    if (gaze.active || settings.get('aimWith') === 'gaze') return;
    if (calibrationOffered || settings.get('calibrated') || store.get().playing) return;
    calibrationOffered = true;
    toast('Enséñame cómo juntas los dedos: diez segundos', {
      duration: 12_000,
      action: { label: 'Calibrar', run: () => run('hands.calibrate') },
    });
  }

  /**
   * El modelo se carga una vez con la cámara en marcha y se conserva en las
   * pausas cortas. Solo se descarga si se apaga la cámara o la función.
   */
  function syncHands() {
    const { camera: info, visible, started, hands } = store.get();
    const stopped = [CameraState.OFF, CameraState.ERROR].includes(info.state);
    const wanted = started && settings.get('hands') && !handsFailed && !stopped;
    const active = wanted && info.state === CameraState.LIVE && visible && !portrait.matches;
    scheduler.hold('hands', !active);
    if (!active) {
      controller.release();
      calibration.stop();
      overlay.clear();
      cutout.clear();
    }

    if (!wanted) {
      scheduler.disable('hands');
      if (hands.status !== 'off') patchHands({ status: 'off', progress: 0, present: false });
      return;
    }
    if (!active || scheduler.stats('hands').enabled) return;
    patchHands({ status: 'loading', progress: 0 });
    scheduler.enable('hands').then(
      () => {
        if (!scheduler.stats('hands').enabled) return;
        syncPower();
        patchHands({ status: 'ready' });
        offerCalibration();
      },
      (error) => {
        handsFailed = true;
        patchHands({ status: 'failed' });
        toast(`El control con la mano no arrancó: ${error?.message ?? 'fallo desconocido'}`, {
          duration: 0,
          action: { label: 'Reintentar', run: () => setHands(true) },
        });
      },
    );
  }

  function setHands(enabled) {
    handsFailed = false;
    settings.set('hands', enabled);
    syncHands();
    syncModeCamera();
    return { enabled };
  }

  /** Cinema e Immersive no enseñan la cámara: solo la mantienen para la mano. */
  function syncModeCamera() {
    const definition = getMode(store.get().mode);
    if (!definition) return;
    if (!definition.usesCamera && !settings.get('hands')) camera.suspend(`modo ${definition.name}`);
    else if (camera.state === CameraState.SUSPENDED && store.get().visible) camera.resume();
  }

  function syncAnalysis() {
    const { mode, clean, visible, camera: info } = store.get();
    const wanted = mode === 'stark' && settings.get('analysis') && info.state === CameraState.LIVE && visible && !clean;
    if (wanted) {
      scheduler.enable('frame').catch(() => toast('El análisis de imagen no pudo arrancar'));
    } else {
      scheduler.disable('frame');
      sphere.setMotion(0);
      store.set({ analysis: null, analysisHz: null });
    }
  }

  function syncPower() {
    const save = settings.get('powerSave');
    root.classList.toggle('is-saving', save);
    heat.setFloor(save ? 2 : 0);
    const { interface: fps, visor, sphere: globe, analysis: looks } = heat.now;
    loop.setCap(fps);
    loop.setFps('sphere', isStill() ? 2 : globe);
    // Con la cámara y las manos fuera de la página, sobra sitio para el visor a 60.
    loop.setFps('stark', native && heat.level === 0 && settings.get('steady60') ? 60 : visor);
    syncEffects();
    scheduler.setHz('frame', looks);
    applyHandLoad();
    camera.applyProfile(wantedProfile());
    layout();
  }

  let dark = false;
  /** 60 imágenes por segundo y desenfoque, mientras el teléfono y la luz den para ello. */
  function syncEffects() {
    const save = settings.get('powerSave');
    // En la app, 60 siempre, hasta que iOS diga que está caliente de verdad. En Safari, solo si se pide.
    const sixty = native ? settings.get('steady60') && heat.level < 2 : settings.get('smoothVideo') && !dark && heat.smoothVideo;
    camera.setFps(sixty && !save ? 60 : 30);
    // Dentro de la app la cámara va debajo de la página: no hay nada suyo que desenfocar.
    root.classList.toggle('no-blur', Boolean(native) || save || !settings.get('glassBlur') || !heat.blur);
  }

  function syncWakeLock() {
    const { visible, camera: info } = store.get();
    wakeLock.set(visible && (busy || info.state === CameraState.LIVE));
  }

  async function setMode(id) {
    const definition = getMode(id);
    if (!definition) throw new Error('Ese modo no existe');
    stopGame();
    if (store.get().mode === id && activeMode) return;
    const request = (modeRequest += 1);
    const { createMode } = await definition.load();
    if (request !== modeRequest) return;

    activeMode?.exit();
    activeMode = createMode(modeContext);
    root.dataset.mode = id;
    selector.setCurrent(id);
    store.set({ mode: id });
    activeMode.enter();
    settings.set('lastMode', id);
    log.info('modo', definition.name);

    syncModeCamera();
  }

  function startCamera() {
    settings.set('safetyAccepted', true);
    return camera.start({ lens: settings.get('lens'), profile: wantedProfile() });
  }

  function toggleClean(value = !store.get().clean) {
    store.set({ clean: value });
    root.classList.toggle('is-clean', value);
    if (value) toast('Para recuperarla: toca la pantalla, pellizca dos veces o di «muestra todo»', { duration: 3200 });
    return value;
  }

  /**
   * El flash. Si la cámara no confirma que haya luz, se mira si la imagen se ha aclarado:
   * es la única manera de no decir que sí por decir.
   */
  async function setTorch(on) {
    const before = light.read();
    const result = await camera.setTorch(on);
    if (on && !result.sure && !result.lensChanged && before !== null) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const after = light.read();
      if (after !== null && after - before > 0.06) return { ...result, sure: true };
    }
    return result;
  }

  /** Pasa a 0,5×, 1×, 2×…: primero la lente, después el aumento. */
  async function setView(factor) {
    if (camera.state !== CameraState.LIVE) throw new Error('Enciende la cámara para cambiar de vista');
    const lens = factor === 0.5 ? 'ultra' : 'wide';
    const { cameras, lens: now } = camera.info;
    const exists = cameras.some((item) => item.lens === lens);
    if (factor === 0.5 && !exists) throw new Error('Este teléfono no ofrece la cámara 0,5× al navegador');
    if (exists && now !== lens) {
      if (!(await camera.switchCamera(lens))) throw new Error('La cámara no ha cambiado de lente');
      settings.set('lens', lens);
    }
    camera.setZoom(Math.max(1, factor));
    return { factor };
  }

  // ------------------------------------------------------------------- juego
  const sounds = createSounds({ enabled: () => settings.get('gameSound') });
  const game = createEstela({
    space,
    loop,
    getStage,
    getPixelRatio,
    isStill,
    settings,
    sounds,
    onClose: () => stopGame(),
    onEnd: ({ isRecord, share, red }) => {
      const how = isRecord ? 'record' : share > 0.72 && red < 3 ? 'good' : share > 0.42 ? 'fair' : 'poor';
      announce(pick(L.game[how]));
    },
  });

  function startGame() {
    if (store.get().clean) toggleClean(false);
    panel.close();
    selector.setOpen(false);
    store.set({ playing: true });
    root.classList.add('is-playing');
    game.start();
    return { playing: true };
  }

  function stopGame() {
    if (!game.active) return { playing: false };
    game.stop();
    root.classList.remove('is-playing');
    store.set({ playing: false });
    if (store.get().hands.status === 'ready') offerCalibration();
    return { playing: false };
  }

  // ------------------------------------------------------- ventanas fijadas
  /** Rumbo de la brújula que corresponde al giro 0 de esta sesión, o null si no se sabe. */
  async function north() {
    if (!head.active || !['active', 'waiting', 'paused'].includes(sensors.status)) return null;
    sensors.resume();
    const seen = [];
    for (let i = 0; i < 16 && seen.length < 8; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 90));
      const heading = sensors.pose?.heading;
      const { width, height } = getStage();
      if (heading != null && space.anchored) seen.push((heading - space.directionAt(width / 2, height / 2).yaw + 720) % 360);
    }
    syncSensors();
    return seen.length >= 3 ? meanHeading(seen) : null;
  }
  const places = createPlaces({ storage, north });
  let taught = { push: false };
  /** La primera vez que se agarra, se fija o se topa con una fijada, se explica qué pasa. */
  function onWindowUse(kind) {
    settings.set('windowsLearned', true);
    if (kind === 'pinned') toast('Está fijada. Toca la chincheta para soltarla', { duration: 3600 });
    if (kind === 'pin') toast(head.active ? 'Fijada ahí. Seguirá en ese sitio la próxima vez' : 'Fijada en la pantalla. Sin permiso de movimiento no puede quedarse en la habitación', { duration: 4200 });
    if (kind === 'move' && !taught.push && store.get().hands.present) {
      taught.push = true;
      toast('Estira el brazo para alejarla, recógelo para acercarla', { duration: 4600 });
    }
  }

  function goHome() {
    stopGame();
    if (store.get().clean) toggleClean(false);
    if (store.get().mode !== 'spatial') {
      return setMode('spatial').then(() => {
        store.set({ launcher: true });
        return { open: true };
      });
    }
    store.set({ launcher: !store.get().launcher });
    return { open: store.get().launcher };
  }

  /** Modos de los que se sale manteniendo la pinza en el aire. */
  const LEAVABLE = ['stark', 'reality', 'immersive'];
  /** Salir de donde se esté, siempre a Inicio: quedarse en la cámara a secas parecía no haber salido. */
  async function exitMode() {
    if (game.active) {
      stopGame();
      return { left: 'game' };
    }
    const from = store.get().mode;
    if (from === 'spatial') {
      if (!windows?.activeId) throw new Error('Ya está en Inicio');
      windows.close(windows.activeId);
      return { left: null };
    }
    settings.set('exitLearned', true);
    await goHome();
    return { left: from };
  }

  function gather() {
    const count = windows?.gather() ?? 0;
    if (!count) throw new Error('No hay ninguna ventana a la vista');
    return { count };
  }

  /** La brújula necesita el permiso de movimiento, que se pide al encender la cámara. */
  async function setCompass(visible) {
    if (visible) {
      sensors.resume();
      if (['off', 'denied'].includes(sensors.status)) await sensors.enable();
      if (['denied', 'unsupported'].includes(sensors.status)) throw new Error('No tengo permiso para leer el movimiento del teléfono. Se da al encender la cámara, con el dedo');
      // La primera lectura tarda unas décimas.
      for (let i = 0; i < 12 && sensors.pose?.heading == null; i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    settings.set('compass', visible);
    if (!visible) syncSensors();
    return { visible };
  }

  /** El sensor de rumbo solo trabaja si alguien lo mira. */
  function syncSensors() {
    if (store.get().visible && (settings.get('compass') || store.get().mode === 'immersive')) sensors.resume();
    else sensors.pause();
  }

  function showModes(open) {
    if (open && store.get().clean) toggleClean(false);
    selector.setOpen(open);
    floatingModes.set(open && gaze.active);
    return { open: selector.isOpen };
  }

  /** La palma abierta: Inicio delante de ti, o fuera si ya estaba. */
  const toggleMenu = () => goHome();

  function status() {
    const { mode, clean, camera: info, fpsVideo, fpsRender, analysisHz, zoom } = store.get();
    const round = (value) => (value === null ? null : Math.round(value * 10) / 10);
    return {
      mode,
      clean,
      camera: {
        state: info.state,
        error: info.error?.code ?? null,
        cause: info.error?.cause ?? null,
        lens: info.lens,
        label: info.label,
        width: info.width,
        height: info.height,
        declaredFps: info.declaredFps,
        profile: info.profile,
        available: info.cameras.map(({ label, lens }) => ({ label, lens })),
      },
      zoom: { value: zoom.value, view: viewFactor(info, zoom.value), ...zoom.model },
      heading: sensors.pose?.heading == null ? null : { degrees: Math.round(sensors.pose.heading) % 360, name: cardinalName(sensors.pose.heading) },
      space: { anchored: space.anchored, focal: Math.round(space.focal), aim: gaze.active ? 'mirada' : 'dedo' },
      native: native ? { ...native.info, ...native.state } : null,
      heat: { level: heat.level, name: heat.now.name, slowdown: round(heat.slowdown), history: heat.history },
      effects: { level: heat.level, blur: !root.classList.contains('no-blur'), dark },
      fps: { video: round(fpsVideo), render: round(fpsRender), videoMethod: frameMeter.source },
      analysis: { hz: round(analysisHz), ms: round(scheduler.stats('frame').cost), backend: analysis.backend },
      hands: {
        status: store.get().hands.status,
        present: store.get().hands.present,
        hz: round(scheduler.stats('hands').hz),
        ms: round(scheduler.stats('hands').cost),
        wantedHz: pace.rate(performance.now()),
        count: pace.hands,
        follow: reader.stats,
        backend: tracker.backend,
        gestures: { ...controller.counts, ...pointer.counts },
      },
      ui: {
        clean,
        modesOpen: selector.isOpen,
        homeOpen: mode === 'spatial' && store.get().launcher,
        compass: settings.get('compass'),
        settingsOpen: panel.isOpen,
        textScale: settings.get('textScale'),
        uiScale: settings.get('uiScale'),
      },
      windows: { open: windows?.openIds ?? [], minimized: windows?.minimizedIds ?? [], pinned: windows?.pinnedIds ?? [] },
      torch: info.torch,
      power: { save: settings.get('powerSave') },
      battery: battery.read(),
      lowPower,
      game: game.active ? game.state : null,
      // Sin el título: el diagnóstico se copia y se manda.
      media: (({ track, ...rest }) => rest)(media.state() ?? { app: null }),
      voice: { state: voice.state, mic: voice.micOpen, input: speechIn.supported, output: startupVoice.supported },
      ear: { ...store.get().ear, supported: ear.supported, ...ear.stats },
      dictating: store.get().dictating,
      sensors: sensors.status,
      wakeLock: wakeLock.active,
    };
  }

  const diagnostics = () => ({
    product: `${BRAND.product} ${BRAND.version}`,
    date: new Date().toISOString(),
    userAgent: navigator.userAgent,
    screen: { ...getStage(), pixelRatio: devicePixelRatio },
    capabilities,
    status: status(),
    // La clave es de la persona: del diagnóstico no sale.
    settings: { ...settings.all(), youtubeKey: settings.get('youtubeKey') ? 'puesta' : '', laptopCode: settings.get('laptopCode') ? 'puesto' : '' },
    settingsPersist: settings.persistent,
    benchmark: bench.state().report,
    eyeTest,
    log: log.entries().slice(-60).map((entry) => ({ ...entry, time: new Date(entry.time).toISOString() })),
  });

  async function eraseData() {
    camera.stop('borrado de datos');
    ear.dispose();
    try {
      await Promise.all([songs.clear(), photos.clear(), native?.ask('web.forget')]).catch(() => {});
      storage?.removeItem(SETTINGS_KEY);
      for (const key of [NOTES_KEY, VIDEOS_KEY, PLACES_KEY, SAID_KEY, SPOTIFY_KEY, LAST_KEY, LYRICS_KEY, OFFSETS_KEY, EAR_TRIAL]) storage?.removeItem(key);
    } finally {
      location.reload();
    }
  }

  const bench = createBenchmark({
    read: () => {
      const now = status();
      return {
        mode: now.mode,
        profile: now.camera.profile,
        powerSave: settings.get('powerSave'),
        resolution: now.camera.width ? `${now.camera.width}x${now.camera.height}` : null,
        video: now.fps.video,
        render: now.fps.render,
        analysisMs: now.analysis.ms,
        handsHz: now.hands.hz,
        handsMs: now.hands.ms,
      };
    },
  });

  // --------------------------------------------------------------------- voz
  // Dentro de la app el dictado del navegador no existe, aunque diga que sí.
  const speechIn = createSpeechInput(native ? { scope: {} } : {});
  rack.install('provider', createCommandProvider({ pick, wit: createWit({ pick, enabled: () => settings.get('humor') }) }));
  rack.activate('provider', 'ordenes');
  if (startupVoice.supported) {
    rack.install('speechOut', { id: 'telefono', name: 'Voz incluida o del teléfono', local: true, say: startupVoice.say, cancel: startupVoice.cancel });
    rack.activate('speechOut', 'telefono');
  }
  /** El oído propio. Si está en uso, el dictado del navegador no se toca. */
  const patchEar = (patch) => store.set({ ear: { ...store.get().ear, ...patch } });
  const ear = (native ? createNativeEar : createLocalEar)({
    native,
    log,
    needsName: () => !voice.expecting && !store.get().dictating,
    isCalled: (text) => (settings.get('freeOrders') ? addressed(text).called || plainOrder(text) : addressed(text, { first: true }).called),
    onProgress: (value) => {
      // De uno en uno por ciento: cada aviso vuelve a pintar la isla.
      const progress = Math.floor(value * 100) / 100;
      if (progress !== store.get().ear.progress) patchEar({ progress });
    },
    onMic: (mic) => patchVoice({ mic }),
    onSound: () => sphere.pulse(),
    // Han dicho su nombre mientras hablaba: se calla y atiende.
    onInterrupt: () => startupVoice.cancel(),
    onStall: () => {
      log.warn('oído', 'No llega sonido');
      toast('Toca la pantalla una vez con el dedo para que pueda oírte', { duration: 9000 });
    },
    onLost: (reason) => {
      log.warn('oído', reason);
      patchEar({ state: 'failed' });
      voice.cancel({ force: true });
      toast('He dejado de oírte. Toca la esfera para volver a empezar', { duration: 7000 });
    },
  });
  const earInUse = () => ear.open;
  if (speechIn.supported) rack.install('speechIn', speechIn);

  const orchestrator = new Orchestrator({
    rack,
    tools,
    // La orden la ha dado la propia persona, palabra por palabra. Un motor que
    // decida por su cuenta (una IA) tendrá que preguntar; borrar datos, siempre no.
    confirm: async (tool) => rack.get('provider').id === 'ordenes' && ['camera.start', 'sensors.enable'].includes(tool.name),
  });
  const voice = new VoiceSession({
    input: () => (earInUse() ? ear : speechIn),
    output: startupVoice,
    apple: isAppleMobile(),
    speakReplies: () => settings.get('voiceReplies'),
    pick,
    handle: async (texts, { onText, onlyIfCalled, onMine }) => {
      if (store.get().dictating) return dictation(texts[0], onMine);
      let heard = texts;
      if (onlyIfCalled) {
        const free = settings.get('freeOrders');
        const mine = texts.map((text) => addressed(text, { first: !free })).find((item) => item.called)
          ?? (free && plainOrder(texts[0]) ? { text: texts[0], free: true } : null);
        if (!mine) return null;
        onMine?.(mine.text);
        if (!mine.free && !splitWake(mine.text).rest) return { text: pick(L.called), expecting: true };
        heard = [mine.text];
      } else onMine?.(texts[0]);
      const command = bestCommand(heard);
      // Se anota qué se entendió, nunca lo que se dijo.
      log.info('voz', 'Orden', command.intents.map((intent) => intent.id).join(', ') || 'sin entender');
      return orchestrator.handle(command.text, { onText });
    },
  });

  // ------------------------------------------------------------- lo que miras
  const eyeCore = createObjectEye({ video, getView, log });
  let eyeTimer = null;
  const eye = {
    get status() {
      return eyeCore.status;
    },
    prepare() {
      clearTimeout(eyeTimer);
      return eyeCore.prepare();
    },
    look: () => eyeCore.look(),
    ask: () => eyeCore.ask(),
    /** Ocupa memoria: si en un rato no se usa, se suelta. */
    release(after = 25_000) {
      clearTimeout(eyeTimer);
      eyeTimer = setTimeout(() => { if (store.get().mode !== 'stark') eyeCore.dispose(); }, after);
    },
  };
  const saidAt = new Map();
  /** Marca lo reconocido y, si no lo ha dicho hace poco, lo nombra. */
  function showSeen(seen, { asked }) {
    store.set({ seen: { ...seen, at: Date.now() } });
    log.info('objetos', 'Reconocido', { id: seen.id, score: Math.round(seen.score * 100) });
    if (asked || !seen.sure || !settings.get('voiceReplies') || document.hidden) return;
    const now = performance.now();
    if (startupVoice.speaking || now - (saidAt.get(seen.id) ?? -Infinity) < 45_000) return;
    saidAt.set(seen.id, now);
    startupVoice.speak(L.objects[seen.id]);
  }
  /** «¿Qué es esto?» */
  async function identify() {
    if (camera.state !== CameraState.LIVE) throw new Error('Enciende la cámara para ver qué es');
    if (eye.status !== 'ready') {
      const late = Symbol('tarde');
      const ready = await Promise.race([eye.prepare(), new Promise((resolve) => setTimeout(resolve, 9000, late))]);
      if (ready === late) return { outcome: 'loading' };
    }
    const seen = await eye.ask();
    if (store.get().mode !== 'stark') eye.release();
    if (!seen) return { outcome: 'unknown' };
    showSeen(seen, { asked: true });
    return { outcome: seen.sure ? 'sure' : 'maybe', id: seen.id, name: OBJECTS[seen.id][0], fact: OBJECTS[seen.id][1], percent: Math.round(seen.score * 100) };
  }

  // ----------------------------------------------------------------- dictado
  let dictated = 0;
  let dictationTimer = null;
  /** Mientras dura, cada frase es una línea. Acaba al decirlo, al tocar o tras un rato callado. */
  function dictate(on) {
    clearTimeout(dictationTimer);
    if (on && !storage) throw new Error('Este navegador no deja guardar notas');
    if (on && !earInUse() && !voice.active) throw new Error('Para dictar necesito oírte. Toca la esfera y permite el micrófono');
    const lines = dictated;
    if (on) dictated = 0;
    store.set({ dictating: on });
    ear.setPause(on ? 1100 : null);
    if (on) dictationTimer = setTimeout(() => endDictation(), 45_000);
    return { dictating: on, lines };
  }
  function endDictation() {
    if (!store.get().dictating) return;
    const { lines } = dictate(false);
    announce(pick(lines ? L.dictated : [L.dictatedNothing]));
  }
  const ENDS = /^(?:(?:jarvis )?(?:fin|fin de (?:la )?nota|fin (?:de )?(?:la |del )?(?:nota|dictado)|termina(?:r)?(?: (?:la nota|el dictado|de (?:anotar|dictar|escribir)))?|(?:ya )?(?:eso )?es todo|listo|ya esta|ya termine|para de (?:anotar|escribir)|deja de (?:anotar|escribir)|guarda(?:r)?(?: la nota)?))$/;
  function dictation(text, onMine) {
    onMine?.(text);
    const clean = normalize(text);
    const { called, rest } = splitWake(text);
    if (ENDS.test(clean) || (called && ENDS.test(rest)) || (called && !rest)) {
      const { lines } = dictate(false);
      return { text: pick(lines ? L.dictated : [L.dictatedNothing]) };
    }
    // La despedida pegada a la última frase también vale.
    const last = /^(.*?)[,.;]?\s+(?:fin de la nota|fin del dictado)[.!]?$/i.exec(text.trim());
    appendNote(storage, (last ? last[1] : text).trim().slice(0, 600));
    dictated += 1;
    if (last) {
      dictate(false);
      return { text: pick(L.dictated) };
    }
    clearTimeout(dictationTimer);
    dictationTimer = setTimeout(endDictation, 45_000);
    return null;
  }

  const patchVoice = (patch) => store.set({ voice: { ...store.get().voice, ...patch } });
  /** Con el micrófono siempre abierto, «escuchando» solo se enseña si se espera una orden. */
  const showVoice = () => {
    const { state } = voice;
    const idle = state === 'listening' && earInUse() && !voice.expecting && !store.get().dictating;
    patchVoice({ state: idle ? 'waiting' : state, mic: voice.micOpen });
    if (idle || state === 'off') media.release();
    else if (earInUse() && state === 'processing') media.hold();
  };
  voice.on('state', showVoice);
  store.watch(['dictating'], showVoice);
  voice.on('expecting', () => {
    showVoice();
    if (!voice.expecting) return;
    media.hold();
    setTimeout(showVoice, 9100);
  });
  voice.on('mic', (mic) => patchVoice({ mic }));
  voice.on('sound', () => sphere.pulse());
  voice.on('heard', ({ text }) => patchVoice({ text, from: 'user' }));
  voice.on('say', (text) => patchVoice({ text, from: 'assistant' }));
  voice.on('problem', (text) => {
    log.warn('voz', text);
    toast(text, { duration: 9000 });
  });

  /**
   * Si la página se cae con el oído recién puesto, dos veces seguidas, el teléfono no puede con
   * él y no se insiste solo. Una no basta: también pasa al cerrar la app deprisa, y dejaba a
   * JARVIS mudo para siempre.
   */
  const EAR_OK_MS = 25_000;
  const EAR_STRIKES = 2;
  const earFalls = () => {
    try {
      return Number(storage?.getItem(EAR_TRIAL)) || 0;
    } catch {
      return 0;
    }
  };
  const earCrashed = () => earFalls() >= EAR_STRIKES;
  let earTimer = null;
  const markEar = (trying) => {
    clearTimeout(earTimer);
    try {
      if (trying) storage?.setItem(EAR_TRIAL, String(earFalls() + 1));
      else storage?.removeItem(EAR_TRIAL);
    } catch {
      // Sin dónde anotarlo, se prueba cada vez.
    }
  };

  /**
   * Los modelos entran de uno en uno. La mano, el oído y los objetos cargando a la vez es el
   * peor momento de memoria de toda la sesión, y ahí es donde iOS cierra la app.
   */
  const HANDS_WAIT_MS = 12_000;
  function handsSettled() {
    const settled = () => !settings.get('hands') || ['ready', 'failed'].includes(store.get().hands.status);
    return new Promise((resolve) => {
      const began = performance.now();
      const look = () => (settled() || performance.now() - began > HANDS_WAIT_MS ? resolve() : setTimeout(look, 250));
      look();
    });
  }

  /** Abre el micrófono y se queda a la espera de su nombre. */
  async function startEar() {
    if (!ear.supported || store.get().ear.state === 'loading' || (ear.open && ear.ready)) return false;
    const fresh = !native && !(await earIsStored());
    patchEar({ state: 'loading', progress: 0 });
    if (fresh) toast('Bajo el oído de JARVIS: 82 MB, solo esta vez. Mejor con wifi', { duration: 8000 });
    markEar(true);
    try {
      if (!(await ear.listen())) return false;
    } catch (error) {
      markEar(false);
      const denied = ['NotAllowedError', 'NotFoundError', 'SecurityError'].includes(error?.name);
      log.warn('oído', error?.message);
      ear.close();
      patchEar({ state: 'failed', error: denied ? 'sin permiso de micrófono' : error?.message });
      patchVoice({ mic: false });
      toast(denied ? 'Sin permiso de micrófono no puedo oír «Jarvis». Toca la esfera para volver a pedirlo' : `No he podido preparar el oído: ${error?.message ?? 'fallo desconocido'}`, { duration: 9000 });
      return false;
    }
    earTimer = setTimeout(() => markEar(false), EAR_OK_MS);
    patchEar({ state: 'ready', progress: 1 });
    voice.start('wake');
    if (ear.stats.inPhone === false) toast('Tu idioma no está bajado en el iPhone: lo que dices lo entienden los servidores de Apple. Para que no salga, activa Ajustes, General, Teclado, Dictado', { duration: 12_000 });
    if (fresh || !settings.get('earLearned')) {
      settings.set('earLearned', true);
      announce('Ya te oigo. Di «Jarvis» y lo que quieras', { speech: pick(L.earReady) });
    }
    return true;
  }

  function closeEar() {
    if (store.get().dictating) dictate(false);
    const was = ear.open;
    ear.close();
    patchEar({ state: 'off' });
    // La despedida se termina de oír; después se suelta también la memoria.
    const finish = () => {
      if (startupVoice.speaking) return setTimeout(finish, 300);
      if (ear.open) return undefined;
      voice.cancel({ force: true });
      ear.dispose();
      return patchVoice({ state: 'off', mic: false });
    };
    setTimeout(finish, 900);
    return { closed: was };
  }

  function toggleVoice() {
    if (earInUse() && ear.ready && voice.active) {
      if (store.get().dictating) endDictation();
      else if (voice.expecting) voice.expect(0);
      else voice.expect();
      return;
    }
    // Tocar la esfera es pedirlo: se prueba aunque la última vez saliera mal.
    if (settings.get('ear') && ear.supported && store.get().ear.state !== 'loading') {
      if (ear.open && ear.ready) {
        voice.start('wake');
        voice.expect();
      } else startEar();
      return;
    }
    if (store.get().ear.state === 'loading') throw new Error('Todavía estoy preparando el oído. Un momento');
    if (voice.active) {
      voice.cancel();
      return;
    }
    if (!speechIn.supported) throw new Error('Este navegador no ofrece reconocimiento de voz. En iPhone prueba desde Safari, no desde el icono');
    if (!settings.get('voiceCommands')) {
      consent.open();
      return;
    }
    if (rack.get('speechIn') === null) rack.activate('speechIn', speechIn.id, { consent: true });
    // Safari solo abre el micrófono por primera vez a un toque de verdad. Después, en
    // la misma sesión, ya admite que lo pida la mano.
    if (isAppleMobile() && voice.opened === 0 && navigator.userActivation?.isActive === false) {
      throw new Error('La primera vez toca la esfera con el dedo: Safari no abre el micrófono de otra forma. Luego ya podrás con la mano');
    }
    media.hold();
    const wanted = settings.get('voiceMode');
    voice.start(wanted === 'wake' && !voice.canWake ? 'button' : wanted);
  }

  const media = createMediaDesk();
  const music = createMusicPlayer({ storage });
  const songs = createShelf('songs');
  const photos = createShelf('photos');
  /** Mandos de cada aplicación abierta, para la voz. */
  const desk = {};
  const cantani = createCantani({
    space,
    getStage: () => ({ ...getStage(), ...safeSides() }),
    getWindows: () => activeMode?.surfaces?.() ?? [],
    getSlots: () => activeMode?.lyricSlots?.() ?? null,
    isStill,
    settings,
    storage,
    store,
    music,
    media,
    isBusy: () => game.active || calibration.active || start.active,
    openWindow: () => {
      if (windows && !store.get().clean && !game.active) run('windows.open', { app: 'cantani' });
    },
    onLaptop: (song) => announce(`Suena en tu laptop: ${song.title}`, { speech: pick(L.lyrics.laptop) }),
    log,
  });
  const webs = can(native, 'web') ? createWebShelf({ native, getStage, isClean: () => store.get().clean }) : null;
  const appContext = { webs, store, storage, capabilities, settings, media, toast, music, songs, photos, cantani, desk, run };
  registerSystemTools(tools, {
    camera,
    media,
    startGame,
    stopGame,
    settings,
    sensors,
    toast,
    setMode,
    startCamera,
    toggleClean,
    setHands,
    status,
    diagnostics,
    eraseData,
    openSettings: () => {
      panel.open();
      floatingPanel.set(gaze.active);
    },
    closeSettings: () => panel.close(),
    setTorch,
    closeEar,
    dictate,
    showModes,
    toggleMenu,
    goHome,
    exitMode,
    gather,
    identify,
    setView,
    setCompass,
    calibrate,
    toggleVoice,
    battery: () => ({ ...battery.read(), lowPower }),
    windows: () => windows,
    toggleLauncher: () => {
      store.set({ launcher: !store.get().launcher });
      return store.get().launcher;
    },
    appContext,
  });

  // ---------------------------------------------------------------- interfaz
  const modeLayer = h('div', { class: 'mode-layer' });
  const selector = createModeSelector({ settings, onSelect: (mode) => run('mode.set', { mode }) });
  const badge = createIsland({
    store,
    settings,
    canListen: speechIn.supported || ear.supported,
    onOpen: () => (speechIn.supported || ear.supported ? run('voice.toggle') : panel.open('assistant')),
  });
  const consent = createVoiceConsent({
    appleMobile: isAppleMobile(),
    onAccept: () => {
      settings.set('voiceCommands', true);
      run('voice.toggle');
    },
  });
  watchHandGuide({ store, settings, onLine: badge.setGuide });
  const sphere = new Sphere(badge.canvas);
  /** Lo que midió la última prueba de los ojos, para el diagnóstico. Las fotos se quedan en la app. */
  let eyeTest = null;
  async function testEyes() {
    const result = await native.ask('eyes.probe').catch((error) => ({ ok: false, message: String(error?.message ?? error) }));
    eyeTest = result;
    if (result.ok) log.info('ojos', 'Prueba hecha', result);
    else log.warn('ojos', 'La prueba no salió', result);
    toast(result.ok ? 'Prueba de los ojos hecha' : `La prueba de los ojos no salió: ${result.message || 'sin motivo'}`);
  }
  const panel = createSettingsPanel({
    settings,
    run,
    tools,
    rack,
    bench,
    getSystem: () => ({ camera: camera.info, sphere: store.get().sphere, hands: store.get().hands }),
    onClose: () => floatingPanel.set(false),
    voiceSupported: startupVoice.supported,
    voices: startupVoice,
    earCheck: () => createEarCheck({
      read: () => {
        const { ear: now, voice: state } = store.get();
        const { heard } = ear;
        return { supported: ear.supported, state: now.state, progress: now.progress, error: now.error ?? ear.stats.error, mic: state.mic, db: ear.loudness, stats: ear.stats, heard };
      },
      restart: () => {
        markEar(false);
        settings.set('ear', true);
        voice.cancel({ force: true });
        ear.dispose();
        patchEar({ state: 'off', error: null });
        startEar();
      },
    }),
    listening: { supported: speechIn.supported, ear: ear.supported, canWake: !isAppleMobile(), askConsent: () => consent.open(), ...(native ? { earNote: 'El micrófono queda abierto y te entiende el reconocedor de Apple: dentro del teléfono si tu idioma está bajado; si no, en sus servidores. Una luz naranja lo avisa' } : {}) },
    onEyeTest: can(native, 'eyes') ? testEyes : null,
    inApp: Boolean(native),
    onVoiceReport: () => announceReport(camera.state !== CameraState.OFF, true),
  });
  const dock = createDock({ store, settings, run });
  const compass = createCompass({ settings, cardinalName, read: () => sensors.pose });
  ui.append(modeLayer, selector.element, badge.element, compass.element, dock);
  const dockTether = createDockTether({ space, element: dock, home: ui, getStage, getScale: () => area.scale });
  const exitButton = createExitButton({ store, run });
  const exitTether = createExitTether({ space, element: exitButton, home: fixed, getStage, onExit: () => run('mode.exit', {}, 'gesture') });
  const floatingPanel = createFloating({ space, element: panel.element, home: fixed, getStage });
  const floatingModes = createFloating({ space, element: selector.element, home: ui, getStage, getScale: () => area.scale });
  fixed.append(
    game.element,
    cutout.element,
    overlay.element,
    gestures.element,
    createVoiceBar({ store, run }),
    createMicLight({ store, run }),
    createVoiceButton({ store, settings, run }),
    createCameraNotice({ store, run }),
    createRotateNotice(),
    toastHost,
    createCameraSwitch({ store, camera, run }),
    exitButton,
    panel.element,
    calibration.element,
    consent.element,
  );

  const modeContext = {
    store,
    loop,
    sensors,
    log,
    run,
    toast,
    settings,
    modeLayer,
    backdrop,
    hud,
    space,
    head,
    places,
    appContext,
    onWindowUse,
    getStage,
    getSafe: safeSides,
    getScale: () => area.scale,
    getArea: () => area,
    /** Última lectura de la mano, para el HUD. */
    frame: () => controller.frame,
    viewName: ({ camera: info, zoom }) => viewLabel(viewFactor(info, zoom.value)),
    getPixelRatio,
    isStill,
    isGazing: () => gaze.active,
    setWindows: (manager) => {
      windows = manager;
    },
    // Para el visor de Stark.
    ear,
    eye,
    sounds,
    effects: heat,
    handsShown: () => overlay.shown,
    isSinging: () => cantani.singing,
    handRate: () => scheduler.stats('hands').hz,
    // Lleno es «todas las que se piden»: pedir pocas es ahorro, no avería.
    handsWanted: () => Math.max(4, pace.rate(performance.now())),
    isBusy: () => panel.isOpen || calibration.active || store.get().clean,
    /** Grados que separan el giro de la sesión del norte, o null si aún no hay lectura. */
    northOffset: (yaw) => (sensors.pose?.heading == null ? null : sensors.pose.heading - yaw),
    onSeen: (seen) => showSeen(seen, { asked: false }),
    setBusy: (value) => {
      busy = value;
      syncWakeLock();
    },
  };

  /** Lo que falta para poder usarlo, medido: cámara, mano y voz. Alimenta el aro. */
  function bootProgress(withCamera) {
    const { camera: info, hands } = store.get();
    const wantsHands = withCamera && settings.get('hands');
    const camera = !withCamera || ['live', 'error'].includes(info.state) ? 1 : 0;
    const hand = !wantsHands || ['ready', 'failed'].includes(hands.status) ? 1 : hands.status === 'loading' ? 0.15 + hands.progress * 0.6 : 0;
    const text = !camera ? 'Cámara' : hand < 1 ? (hands.status === 'loading' && hands.progress < 1 ? `Control con la mano, ${Math.round(hands.progress * 100)} %` : 'Control con la mano') : 'Listo';
    return { share: 0.1 + camera * 0.4 + hand * 0.5, text, done: camera === 1 && hand === 1 };
  }

  /**
   * El arranque, narrado. Cada frase sale cuando ese sistema ha respondido, no antes: si
   * la cámara falla, lo que se oye es que ha fallado.
   * @returns {Promise<void>} cuando todo está listo y dicho, o esperar más no compensa
   */
  function bootUp(withCamera, motion$) {
    const speaks = settings.get('startupVoice') && settings.get('bootSequence');
    const wantsHands = withCamera && settings.get('hands');
    // Se abre cuando EMPIEZA la última frase: la habitación aparece mientras la dice.
    let telling = Promise.resolve();
    const tell = (line) => {
      if (speaks) telling = new Promise((resolve) => startupVoice.say(line, line, { onStart: resolve }).then(resolve));
    };
    if (speaks) {
      startupVoice.chime();
      setTimeout(tell, 500, pick(L.boot.start));
      start.system('voice', 'on');
    } else start.system('voice', 'off');
    if (!withCamera) start.system('camera', 'off');
    if (!wantsHands) start.system('hands', 'off');
    if (!motion$) start.system('motion', 'off');

    const finished = new Promise((resolve) => {
      const seen = new Set();
      const once = (name, ok, line) => {
        if (seen.has(name)) return;
        seen.add(name);
        start.system(name, ok ? 'on' : 'failed');
        if (line) tell(line);
      };
      motion$?.then(async (status) => {
        // El permiso no basta: en línea es que está llegando una lectura.
        const allowed = ['waiting', 'active', 'paused'].includes(status);
        for (let i = 0; allowed && !head.active && i < 20; i += 1) await new Promise((next) => setTimeout(next, 100));
        const ok = allowed && head.active;
        // Si falta, ya lo dice un aviso: no merece parar el arranque.
        once('motion', ok);
      });
      const off = [];
      const finish = () => {
        clearTimeout(timer);
        for (const fn of off.splice(0)) fn();
        resolve();
      };
      // La primera vez se descarga el modelo de la mano: se abre igual y avisa luego.
      const timer = setTimeout(finish, 9000);
      const look = ({ camera: info, hands }) => {
        const { share, text, done } = bootProgress(withCamera);
        start.progress(share, text);
        if (withCamera && info.state === 'live') once('camera', true, pick(L.boot.camera));
        if (withCamera && info.state === 'error') once('camera', false, L.boot.cameraFailed);
        if (wantsHands && hands.status === 'ready') once('hands', true, pick(L.boot.hands));
        if (wantsHands && hands.status === 'failed') once('hands', false, L.handsNoStart);
        if (done || info.state === 'error') queueMicrotask(finish);
      };
      off.push(store.watch(['camera', 'hands'], look, { immediate: true }));
    });
    const patience = new Promise((resolve) => setTimeout(resolve, 12_000));
    return finished.then(() => Promise.race([telling, patience]));
  }

  /** Con la habitación ya a la vista: saludo, hora, batería y, si algo va mal, qué. */
  function welcome(withCamera) {
    const state = store.get();
    const facts = { camera: state.camera, hands: state.hands,
      wantsCamera: withCamera, wantsHands: settings.get('hands'), persistent: settings.persistent, battery: battery.read() };
    const now = new Date();
    const clock = now.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' });
    const charge = facts.battery ? ` Batería al ${facts.battery.percent} %.` : '';
    const fine = state.camera.state === 'live' && (!facts.wantsHands || state.hands.status === 'ready') && facts.persistent;
    const text = fine ? `Todos los sistemas en línea. ${clock}.${charge}` : startupReport(facts);
    const speech = [
      fine ? pick(L.boot.all) : startupReport({ ...facts, battery: null }, { spoken: true, pick }),
      greeting(now, { pick }),
      facts.battery && batteryLine(facts.battery, pick),
      // De madrugada ya ha dicho bastante.
      fine && now.getHours() >= 5 && pick(L.boot.close),
    ].filter(Boolean).join(' ');
    announce(text, { speech });
    waitForHands(withCamera);
  }

  async function enter(withCamera) {
    // Dentro del toque: es la única ocasión que da iOS para poder sonar después.
    startupVoice.unlock();
    sounds.unlock();
    music.unlock(URL.createObjectURL(new Blob([silence()], { type: 'audio/wav' })));
    start.boot();
    store.set({ started: true });
    root.classList.add('is-started');
    syncHandOptions();
    const last = settings.get('lastMode');
    const mode = getMode(last).usesCamera || !withCamera ? last : 'reality';
    // Los dos permisos salen del propio toque: iOS no los da de otra forma. El de
    // movimiento va delante porque su aviso caduca antes.
    const motion$ = withCamera && settings.get('anchor') ? sensors.enable() : null;
    const camera$ = withCamera ? startCamera() : null;
    // El micrófono se pide después de la cámara: dos avisos a la vez, iOS solo enseña uno.
    const listens = withCamera && settings.get('ear') && ear.supported && !earCrashed();
    const ready = bootUp(withCamera, motion$);
    motion$?.then((status) => {
      if (status === 'denied') toast('Sin permiso de movimiento las ventanas irán pegadas a la pantalla', { duration: 5200 });
      syncSensors();
    });
    try {
      await setMode(mode);
      await camera$;
      if (listens) handsSettled().then(startEar);
      await start.open(ready, () => {
        wake();
        root.classList.add('is-arriving');
        setTimeout(() => root.classList.remove('is-arriving'), 2600);
        // Se oye mientras la interfaz va entrando.
        startupAnnounced = true;
        welcome(withCamera);
      });
      if (!startupAnnounced) {
        startupAnnounced = true;
        welcome(withCamera);
      }
      battery.watch();
      // Con el giroscopio ya en marcha, las fijadas van a su sitio de verdad.
      activeMode?.recall?.();
      if (withCamera && settings.get('ear') && earCrashed()) {
        toast('El oído cerró la app dos veces seguidas, así que no lo enciendo solo', { duration: 14_000, action: { label: 'Probar otra vez', run: () => { markEar(false); startEar(); } } });
      }
      if (isAppleMobile() && settings.get('voiceCommands') && !settings.get('ear')) {
        toast('Si vas a usar la voz dentro del visor, toca ahora la esfera una vez con el dedo', { duration: 9000 });
      }
    } catch (error) {
      log.error('inicio', error?.message);
      await start.open();
      startupAnnounced = true;
      announce(`${L.attention} ${L.startFailed}`);
    }
  }
  const start = createStartScreen({
    standalone: capabilities.standalone,
    ear: ear.supported ? { on: () => settings.get('ear'), set: (value) => settings.set('ear', value), stored: native ? async () => true : earIsStored, ...(native ? { note: 'El micrófono queda abierto y te entiende el reconocedor de Apple, dentro del teléfono si tu idioma está bajado.' } : {}) } : null,
    appleMobile: isAppleMobile(),
    animate: () => settings.get('bootSequence'),
    onStart: () => enter(true),
    onSkip: () => enter(false),
  });
  fixed.append(start.element);

  function layout() {
    const { width, height } = getStage();
    const safe = getComputedStyle(probe);
    area = layoutRect({
      width,
      height,
      safe: {
        left: parseFloat(safe.paddingLeft),
        right: parseFloat(safe.paddingRight),
        top: parseFloat(safe.paddingTop),
        bottom: parseFloat(safe.paddingBottom),
      },
      margin: settings.get('uiMargin'),
      scale: settings.get('uiScale'),
      x: settings.get('uiX'),
      y: settings.get('uiY'),
    });
    ui.style.width = `${area.width}px`;
    ui.style.height = `${area.height}px`;
    ui.style.transform = `translate(${area.left}px, ${area.top}px) scale(${area.scale})`;
    dockTether.layout();
    root.style.setProperty('--text-scale', settings.get('textScale'));
    root.style.setProperty('--panel-opacity', settings.get('panelOpacity'));
    sphere.resize(badge.canvas.clientWidth || 56, Math.min(devicePixelRatio, getPixelRatio()) * area.scale);
    activeMode?.layout?.();
  }

  // --------------------------------------------------------------- conexiones
  let wasLive = false;
  camera.on('change', (info) => {
    const live = info.state === CameraState.LIVE;
    if (live !== wasLive) {
      wasLive = live;
      if (live) frameMeter.start();
      else frameMeter.stop();
      root.classList.toggle('is-live', live);
      store.set({ fpsVideo: null });
    }
    const lensChanged = store.get().camera.lens !== info.lens;
    store.set({ camera: info });
    if (lensChanged) syncHandOptions();
    syncAnalysis();
    syncHands();
    syncWakeLock();
    panel.cameraChanged();
  });
  camera.on('zoom', (zoom) => {
    store.set({ zoom });
    video.style.transform = zoom.model.mode === 'digital' && zoom.value > 1 ? `scale(${zoom.value})` : '';
  });

  sensors.on('status', (status) => {
    if (['waiting', 'active', 'paused'].includes(status)) head.start();
  });
  store.watch(['mode', 'visible'], syncSensors);
  store.watch(['mode', 'started'], ({ mode, started }) => {
    pointer.configure({ airHold: started && LEAVABLE.includes(mode) ? 650 : 0 });
    if (started && mode === 'stark' && !settings.get('exitLearned')) toast(space.anchored ? 'Para salir, mira abajo y quédate mirando «Salir»' : 'Para salir: mantén el pellizco, o di «Jarvis, sal»', { duration: 8000 });
  }, { immediate: true });
  /** Hay algo delante que leer: la cámara baja un poco de luz. */
  store.watch(['mode', 'launcher', 'windows'], ({ mode, launcher, windows: list }) => {
    root.classList.toggle('has-surfaces', mode === 'spatial' && (launcher || list.open.length > list.minimized.length));
    root.classList.toggle('is-home', mode === 'spatial' && launcher);
    // Una web va por debajo de esta página: la sombra que apaga la cámara también la apagaría.
    root.classList.toggle('has-site', Boolean(webs) && !launcher && list.open.some((id) => siteOf(id) && !list.minimized.includes(id)));
  }, { immediate: true });
  // Sin mano ni dedo durante un rato, los controles se atenúan.
  let idleTimer = null;
  const wake = () => {
    root.classList.remove('is-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => root.classList.add('is-idle'), 6000);
  };
  for (const type of ['pointerdown', 'pointermove', 'keydown']) window.addEventListener(type, wake, { passive: true });
  wake();
  // Con una mano a la vista los controles no se van, aunque esté quieta.
  setInterval(() => { if (store.get().hands.present) wake(); }, 1500);
  store.watch(['hands'], ({ hands }) => root.classList.toggle('sees-hand', hands.present));
  store.watch(['mode', 'clean', 'visible'], syncAnalysis);
  store.watch(['visible', 'started'], syncHands);
  store.watch(['hands'], () => {
    if (!startupAnnounced || !waitingHandsAnnouncement) return;
    const { hands } = store.get();
    if (hands.status === 'ready' || hands.status === 'failed') {
      waitingHandsAnnouncement = false;
      announce(hands.status === 'ready' ? pick(L.handsOperative) : `${L.attention} ${L.handsNoStart}`);
    }
  });
  settings.on('change:startupVoice', (enabled) => { if (!enabled) startupVoice.cancel(); });
  portrait.addEventListener('change', syncHands);
  store.watch(['mode', 'clean', 'visible', 'camera', 'analysisHz', 'voice'], updateSphere);
  settings.on('change', ({ key, value }) => {
    if (['uiScale', 'uiMargin', 'uiX', 'uiY', 'textScale', 'panelOpacity'].includes(key)) layout();
    if (['powerSave', 'reduceMotion'].includes(key)) syncPower();
    if (['smoothVideo', 'glassBlur'].includes(key)) syncEffects();
    if (key === 'steady60') syncPower();
    if (key === 'onlyMine') tellMine();
    if (key === 'compass') syncSensors();
    if (key === 'reduceMotion') root.classList.toggle('is-still', value);
    if (key === 'quality') camera.applyProfile(wantedProfile());
    if (key === 'analysis') syncAnalysis();
    if (HAND_KEYS.has(key)) syncHandOptions();
    if (key === 'ear') {
      if (value) markEar(false);
      if (value && store.get().started) startEar();
      if (!value && ear.open) closeEar();
    }
    if (key === 'voiceCommands' && !value) {
      voice.cancel({ force: true });
      rack.deactivate('speechIn');
    }
    if (key === 'lens' && camera.info.lens !== value) camera.switchCamera(value);
    if (!settings.persistent) toast('Este navegador no deja guardar los ajustes: se perderán al cerrar');
  });
  settings.on('change:powerSave', updateSphere);

  function updateSphere() {
    const { camera: info, analysisHz, visible, mode } = store.get();
    const definition = getMode(mode);
    const next = sphereStatus({
      camera: info,
      analysisHz,
      powerSave: settings.get('powerSave'),
      visible,
      modeUsesCamera: definition?.usesCamera ?? true,
      modeName: definition?.name ?? '',
      voice: store.get().voice.state,
      // Con poca luz la mano se pierde: vale la pena decirlo; lo demás, no.
      dark: dark && settings.get('hands'),
    });
    sphere.setState(next.state);
    const now = store.get().sphere;
    if (now.state !== next.state || now.message !== next.message) store.set({ sphere: next });
  }

  // ------------------------------------------------------------ bucle y medida
  loop.add('meter', (t) => renderMeter.tick(t));
  loop.add('vision', (t) => scheduler.tick(t));
  loop.add('sphere', (t, dt) => {
    if (!store.get().clean) sphere.draw(t, dt, { still: isStill() });
  }, { fps: 30 });
  loop.add('space', (t, dt) => {
    space.frame(t, isStill() ? 48 : dt);
    syncAim();
    dockTether.frame(t);
    exitTether.frame(t, dt);
    gaze.frame(t, dt);
    webs?.frame();
  });
  loop.add('cursor', (t, dt) => {
    pointer.animate(dt);
    const stark = store.get().mode === 'stark';
    const tips = settings.get('fingertips') && !store.get().clean;
    const bones = settings.get('handSkeleton') || calibration.active || (stark && !store.get().clean);
    // En la app nueva los pinta el teléfono, en la misma pasada que la imagen de la que salen.
    root.classList.toggle('has-phone-dots', Boolean(phoneDots) && tips);
    phoneDots?.({ tips: tips && !start.active, bones: bones && !start.active });
    overlay.draw(t, dt, { fingertips: tips && !phoneDots, skeleton: bones && !phoneDots, follow: stark, debug: settings.get('gestureDebug') });
  });
  loop.add('cantani', () => cantani.frame());
  // Con el micrófono abierto y el reconocedor listo, siempre tiene que haber alguien atendiendo.
  let deafSince = null;
  loop.add('atento', (t) => {
    const deaf = ear.open && ear.ready && !voice.active && store.get().ear.state === 'ready';
    deafSince = deaf ? deafSince ?? t : null;
    if (deaf && t - deafSince > 2500) {
      deafSince = null;
      log.warn('voz', 'Nadie atendía: vuelvo a escuchar');
      voice.start('wake');
    }
  }, { fps: 1 });
  loop.add('compass', (t) => compass.update(t));
  let lastGovernor = 0;
  let lastEffects = 0;
  let lastLight = -Infinity;
  let halved = 0;
  let lastHour = null;
  loop.add('metrics', (t) => {
    const now = performance.now();
    const fpsVideo = frameMeter.value(now);
    const fpsRender = renderMeter.value(now);
    store.set({ fpsVideo, fpsRender, analysisHz: scheduler.stats('frame').hz });
    const automatic = !native && settings.get('quality') === 'auto' && !settings.get('powerSave');
    if (automatic && camera.state === CameraState.LIVE && t - lastGovernor > 2000) {
      lastGovernor = t;
      const next = governor.sample({
        t,
        renderFps: fpsRender,
        videoFps: fpsVideo,
        // Hay cámaras que no pasan de 15 o 20 FPS: eso no es falta de potencia.
        expectedVideoFps: Math.min(30, camera.info.declaredFps ?? 30),
        luma: store.get().analysis?.light.mean ?? null,
      });
      if (next) camera.applyProfile(next);
    }
    if (camera.state === CameraState.LIVE && !start.active && t - lastEffects > 2000) {
      lastEffects = t;
      const change = heat.sample({ t, renderFps: fpsRender, cap: heat.now.interface });
      if (change) {
        log.info('calor', heat.now.name, `${change.why}, a los ${Math.round(change.t / 60)} min`);
        syncPower();
        if (change.to > change.from && change.to === 2) announce('El teléfono se está calentando. Bajo el ritmo para que aguante', { speech: L.powerOn[1] });
        if (change.to === 3) toast('Está muy caliente. Quítale la funda o déjalo descansar unos minutos', { duration: 9000 });
      }
    }
    // Clavada en 30 con 60 pedidos no es lentitud: es iOS en modo de bajo consumo.
    // Si antes iba a 60, es calor: de eso se ocupa `heat`.
    if (startupAnnounced && !start.active && fpsRender !== null && !settings.get('powerSave') && !heat.wasFast) {
      halved = fpsRender > 28.5 && fpsRender < 31.5 ? halved + 1 : Math.min(0, halved);
      if (halved === 24) {
        halved = -Infinity;
        lowPower = true;
        log.info('aspecto', 'iOS limita la interfaz a 30');
        announce('Parece que el modo de bajo consumo está activado: la interfaz va a la mitad. Si puede, cargue el teléfono y apáguelo', { speech: pick(L.battery.saver) });
      }
    }
    // De madrugada, un aviso al cambiar la hora.
    const hour = new Date().getHours();
    if (hour !== lastHour) {
      if (lastHour !== null && hour < 5 && startupAnnounced) {
        const line = `${spokenTime(hour, 0)} ${pick(L.late)}`;
        announce(line);
      }
      lastHour = hour;
    }
    if (camera.state === CameraState.LIVE && t - lastLight > 4000) {
      lastLight = t;
      const level = light.read();
      // Dos umbrales: si no, en penumbra estaría cambiando sin parar.
      const next = level === null ? dark : dark ? level < 0.24 : level < 0.16;
      if (next !== dark) {
        dark = next;
        syncEffects();
        updateSphere();
      }
      store.set({ light: level });
    }
    const reading = scheduler.stats('hands');
    // Sin lecturas nuevas también hay que decidir: nadie delante, o toca buscar la otra mano.
    if (reading.enabled) paceHands(performance.now());
    gestures.update({
      frame: controller.frame,
      counts: controller.counts,
      pointer: pointer.counts,
      hz: reading.hz,
      ms: reading.cost,
      state: pointer.state,
      target: pointer.targetName,
      level: { hz: pace.rate(performance.now()) },
    });
  }, { fps: 4 });

  // ------------------------------------------------------------- ciclo de vida
  let earPaused = false;
  document.addEventListener('visibilitychange', () => {
    const visible = !document.hidden;
    store.set({ visible });
    if (visible) {
      loop.resume('hidden');
      scheduler.resume('hidden');
      renderMeter.reset();
      syncModeCamera();
      syncSensors();
      if (earPaused) startEar();
      earPaused = false;
      cantani.wake();
      // iOS puede volver con otra referencia de giro: se corrige con la brújula.
      setTimeout(() => activeMode?.recall?.(), 900);
    } else {
      // Fuera de la vista no se escucha nada.
      earPaused = ear.open;
      if (store.get().dictating) dictate(false);
      voice.cancel({ force: true });
      ear.close();
      cantani.sleep();
      startupVoice.cancel();
      camera.suspend('segundo plano');
      loop.pause('hidden');
      scheduler.pause('hidden');
      sensors.pause();
      activeMode?.pause?.();
    }
    syncWakeLock();
  });
  window.addEventListener('pagehide', () => { markEar(false); voice.cancel({ force: true }); ear.close(); startupVoice.cancel(); camera.suspend('cierre'); });
  window.addEventListener('error', (event) => log.error('app', event.message, `${event.filename}:${event.lineno}`));
  window.addEventListener('unhandledrejection', (event) => log.error('app', 'Promesa sin atender', event.reason?.message));
  new ResizeObserver(layout).observe(stage);
  window.addEventListener('orientationchange', () => setTimeout(layout, 350));

  attachStageGestures(stage, {
    getZoom: () => store.get().zoom.value,
    onZoom: (value) => camera.setZoom(value),
    onTap: () => {
      if (store.get().clean) toggleClean(false);
      else if (panel.isOpen) panel.close();
    },
  });
  attachKeyboard((name, args) => {
    if (store.get().started) run(name, args, 'keyboard');
  });

  root.classList.toggle('is-still', settings.get('reduceMotion'));
  syncHandOptions();
  syncPower();
  updateSphere();
  if (!native) registerServiceWorker({ toast, log, inUse: () => store.get().started });
  log.info('app', `${BRAND.product} ${BRAND.version}`, native ? `app de iPhone ${native.info.version ?? ''}` : capabilities.standalone ? 'instalada' : 'en el navegador');

  // Acceso para pruebas automatizadas y para la consola de desarrollo.
  window.pvos = Object.freeze({ gaze, ear, eye, get mode() { return activeMode; }, cantani, music, pointer, overlay, game, media, hand: () => controller.frame, space, head, store, settings, camera, tools, scheduler, loop, log, rack, voice, status, diagnostics });
  if (ownVoice()) startupVoice.prepare();
  settings.on('change:voiceName', () => { if (ownVoice()) startupVoice.prepare(); });
  root.classList.add('is-ready');
  $('boot').remove();
}

boot();
