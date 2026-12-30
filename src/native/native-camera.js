const SIZE = { width: 1280, height: 720 };
const STALE_MS = 2200;

const bytes = (base64) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

/**
 * La cámara del iPhone con la forma que espera `CameraService`.
 *
 * La imagen no pasa por aquí: el teléfono la pinta debajo de la página, sin copiarla. Este
 * «vídeo» es un lienzo invisible que dice que hay imagen y a qué ritmo. Quien necesite
 * mirarla de verdad (la luz, los objetos) pide un cuadro con `refresh`, y solo entonces viaja.
 *
 * @returns {{ video: HTMLCanvasElement, media: object, fov: (lens) => number|null }}
 */
export function createNativeCamera(native, { scope = globalThis, makeCanvas = () => scope.document.createElement('canvas') } = {}) {
  const video = makeCanvas();
  const context = video.getContext('2d', { alpha: false });
  let stream = null;
  let ready = 0;
  let beat = { at: -Infinity, fps: 30 };
  let shown = 0;
  let fovs = {};
  let refreshing = null;
  let painted = false;
  const waiting = new Map();
  let serial = 0;
  let looping = false;
  let last = -Infinity;

  const alive = () => ready > 0 && scope.performance.now() - beat.at < STALE_MS;
  native.on('tick', ({ fps }) => { beat = { at: scope.performance.now(), fps: Math.max(1, fps) }; });

  /** Un aviso por cada imagen que enseña la cámara, al ritmo que mide el teléfono. */
  function loop(now) {
    if (!waiting.size) {
      looping = false;
      return;
    }
    scope.requestAnimationFrame(loop);
    if (!alive() || now - last < 1000 / beat.fps - 5) return;
    last = now;
    shown += 1;
    const calls = [...waiting.values()];
    waiting.clear();
    for (const fn of calls) fn(now, { presentedFrames: shown, mediaTime: now / 1000, width: SIZE.width, height: SIZE.height });
  }

  const define = (name, get, set) => Object.defineProperty(video, name, { configurable: true, get, ...(set ? { set } : {}) });
  define('srcObject', () => stream, (next) => {
    stream = next;
    ready = next ? 4 : 0;
    painted = false;
    if (!next) return;
    beat = { ...beat, at: scope.performance.now() };
    queueMicrotask(() => video.dispatchEvent(new Event('loadedmetadata')));
  });
  define('readyState', () => ready);
  define('videoWidth', () => (ready ? SIZE.width : 0));
  define('videoHeight', () => (ready ? SIZE.height : 0));
  // Si el teléfono deja de mandar imagen, el reloj se para y `CameraService` reinicia.
  define('currentTime', () => (alive() ? scope.performance.now() : beat.at) / 1000);
  video.play = async () => {};
  video.pause = () => {};
  video.requestVideoFrameCallback = (fn) => {
    serial += 1;
    waiting.set(serial, fn);
    if (!looping) {
      looping = true;
      scope.requestAnimationFrame(loop);
    }
    return serial;
  };
  video.cancelVideoFrameCallback = (id) => waiting.delete(id);
  /** Trae la imagen de ahora al lienzo. Varias peticiones a la vez son una sola. */
  video.refresh = ({ width = 320 } = {}) => {
    if (!ready) return Promise.resolve(false);
    refreshing ??= (async () => {
      const { jpeg } = await native.ask('camera.frame', { width });
      if (!jpeg || !ready) return false;
      const image = await scope.createImageBitmap(new Blob([bytes(jpeg)], { type: 'image/jpeg' }));
      if (video.width !== SIZE.width) Object.assign(video, SIZE);
      context.drawImage(image, 0, 0, SIZE.width, SIZE.height);
      image.close?.();
      painted = true;
      return true;
    })().catch(() => false).finally(() => { refreshing = null; });
    return refreshing;
  };
  define('painted', () => painted);

  function makeTrack(answer, label) {
    const track = new EventTarget();
    const now = { zoom: 1, torch: false, frameRate: answer.fps ?? 30, deviceId: answer.lens };
    const off = native.on('camera', ({ state }) => {
      if (state === 'interrupted') track.dispatchEvent(new Event('mute'));
      if (state === 'resumed') track.dispatchEvent(new Event('unmute'));
      if (state === 'ended') {
        track.readyState = 'ended';
        track.dispatchEvent(new Event('ended'));
      }
    });
    return Object.assign(track, {
      kind: 'video',
      label,
      enabled: true,
      muted: false,
      readyState: 'live',
      getSettings: () => ({ ...SIZE, ...now }),
      getCapabilities: () => ({ zoom: { min: 1, max: answer.maxZoom ?? 6 }, torch: Boolean(answer.torch), torchAnyLens: true }),
      getConstraints: () => ({}),
      async applyConstraints({ frameRate, advanced = [] } = {}) {
        const fps = Number(frameRate?.ideal ?? frameRate?.max ?? frameRate);
        if (fps && fps !== now.frameRate) now.frameRate = (await native.ask('camera.fps', { fps })).fps ?? fps;
        for (const item of advanced) {
          if (Number.isFinite(item.zoom)) {
            now.zoom = item.zoom;
            await native.ask('camera.zoom', { value: item.zoom });
          }
          if (typeof item.torch === 'boolean') now.torch = Boolean((await native.ask('camera.torch', { on: item.torch })).on);
        }
      },
      stop() {
        if (track.readyState === 'ended') return;
        track.readyState = 'ended';
        off();
        native.ask('camera.stop').catch(() => {});
      },
    });
  }

  const cameras = () => native.info.cameras ?? [{ id: 'ultra', label: 'Cámara ultra gran angular posterior' }, { id: 'wide', label: 'Cámara trasera' }];
  const media = {
    enumerateDevices: async () => cameras().map(({ id, label }) => ({ kind: 'videoinput', deviceId: id, label })),
    async getUserMedia({ audio, video: wants } = {}) {
      if (audio) throw Object.assign(new Error('El micrófono lo lleva la app'), { name: 'NotSupportedError' });
      const lens = wants?.deviceId?.exact ?? cameras()[0]?.id ?? 'wide';
      const answer = await native.ask('camera.start', { lens, fps: Number(wants?.frameRate?.ideal ?? 30) || 30 });
      if (!answer.ok) throw Object.assign(new Error(answer.message ?? 'La cámara no arranca'), { name: answer.name ?? 'NotReadableError' });
      fovs = answer.fov ?? fovs;
      const track = makeTrack(answer, cameras().find((camera) => camera.id === answer.lens)?.label ?? 'Cámara trasera');
      return { getTracks: () => [track], getVideoTracks: () => [track], getAudioTracks: () => [] };
    },
  };

  return { video, media, fov: (lens) => fovs[lens] ?? null };
}
