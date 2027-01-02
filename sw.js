/**
 * Copia sin conexión. Las líneas VERSION y FILES las escribe
 * `node tools/build-precache.mjs`; una prueba falla si no coinciden con el disco.
 *
 * Todo se sirve de la copia y cada versión va en su propia caché, así que nunca
 * se mezclan archivos de dos versiones. Solo toca peticiones del mismo origen.
 */
const VERSION = '4ce13f828200';
const FILES = [
  './',
  './css/base.css',
  './css/modes.css',
  './css/settings.css',
  './css/shell.css',
  './ear/files.json',
  './fonts/saira-pvos.woff2',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/icon.svg',
  './manifest.webmanifest',
  './src/apps/calculator-engine.js',
  './src/apps/calculator.js',
  './src/apps/cantani.js',
  './src/apps/cantani/bridge.js',
  './src/apps/cantani/conductor.js',
  './src/apps/cantani/deck.js',
  './src/apps/cantani/jukebox.js',
  './src/apps/cantani/lyrics.js',
  './src/apps/cantani/position.js',
  './src/apps/cantani/service.js',
  './src/apps/cantani/stage.js',
  './src/apps/cantani/timing.js',
  './src/apps/media/channels.js',
  './src/apps/media/desk.js',
  './src/apps/media/library.js',
  './src/apps/media/links.js',
  './src/apps/media/players.js',
  './src/apps/media/search.js',
  './src/apps/media/window.js',
  './src/apps/music.js',
  './src/apps/music/player.js',
  './src/apps/music/stations.js',
  './src/apps/notes.js',
  './src/apps/photos.js',
  './src/apps/site.js',
  './src/apps/spotify.js',
  './src/apps/system.js',
  './src/apps/tiktok.js',
  './src/apps/youtube.js',
  './src/assistant/contracts.js',
  './src/assistant/orchestrator.js',
  './src/assistant/schema.js',
  './src/assistant/startup-voice.js',
  './src/assistant/status.js',
  './src/assistant/system-tools.js',
  './src/assistant/tool-registry.js',
  './src/assistant/voice/arithmetic.js',
  './src/assistant/voice/clip-voice.js',
  './src/assistant/voice/command-provider.js',
  './src/assistant/voice/ear/ear-files.js',
  './src/assistant/voice/ear/ear.worker.js',
  './src/assistant/voice/ear/local-ear.js',
  './src/assistant/voice/ear/microphone.worklet.js',
  './src/assistant/voice/ear/phrase-detector.js',
  './src/assistant/voice/intents.js',
  './src/assistant/voice/lines.js',
  './src/assistant/voice/said.js',
  './src/assistant/voice/speech-input.js',
  './src/assistant/voice/text.js',
  './src/assistant/voice/voice-session.js',
  './src/boot-guard.js',
  './src/camera/camera-service.js',
  './src/camera/device-classifier.js',
  './src/camera/errors.js',
  './src/camera/light-probe.js',
  './src/camera/profiles.js',
  './src/camera/quality-governor.js',
  './src/camera/view.js',
  './src/camera/zoom.js',
  './src/config/apps.js',
  './src/config/brand.js',
  './src/config/modes.js',
  './src/config/sites.js',
  './src/core/benchmark.js',
  './src/core/capabilities.js',
  './src/core/emitter.js',
  './src/core/files.js',
  './src/core/fps-meter.js',
  './src/core/frame-loop.js',
  './src/core/geometry.js',
  './src/core/heat-governor.js',
  './src/core/logger.js',
  './src/core/rotation.js',
  './src/core/settings.js',
  './src/core/sounds.js',
  './src/core/store.js',
  './src/core/wake-lock.js',
  './src/games/estela/engine.js',
  './src/games/estela/estela.js',
  './src/input/dwell.js',
  './src/input/gaze-pointer.js',
  './src/input/stage-gestures.js',
  './src/input/virtual-pointer.js',
  './src/main.js',
  './src/modes/cinema.js',
  './src/modes/immersive.js',
  './src/modes/reality.js',
  './src/modes/spatial.js',
  './src/modes/stark.js',
  './src/modes/stark/gauges.js',
  './src/modes/stark/visor.js',
  './src/native/native-camera.js',
  './src/native/native-ear.js',
  './src/native/native-hands.js',
  './src/native/native-voice.js',
  './src/native/native-web.js',
  './src/native/shell.js',
  './src/pwa.js',
  './src/sensors/battery.js',
  './src/sensors/head-tracker.js',
  './src/sensors/orientation.js',
  './src/spatial/places.js',
  './src/spatial/projection.js',
  './src/spatial/room.js',
  './src/spatial/space.js',
  './src/ui/calibration-panel.js',
  './src/ui/dom.js',
  './src/ui/ear-check.js',
  './src/ui/floating.js',
  './src/ui/gesture-diagnostics.js',
  './src/ui/hand-cutout.js',
  './src/ui/hand-guide.js',
  './src/ui/hand-overlay.js',
  './src/ui/mode-selector.js',
  './src/ui/settings-panel.js',
  './src/ui/shell.js',
  './src/ui/sphere.js',
  './src/ui/start-screen.js',
  './src/ui/toasts.js',
  './src/ui/voice-ui.js',
  './src/vision/analysis-service.js',
  './src/vision/analysis.worker.js',
  './src/vision/frame-analysis.js',
  './src/vision/guardian/signals.js',
  './src/vision/hands/gesture-hold.js',
  './src/vision/hands/hand-assets.js',
  './src/vision/hands/hand-controller.js',
  './src/vision/hands/hand-engine.js',
  './src/vision/hands/hand-features.js',
  './src/vision/hands/hand-follow.js',
  './src/vision/hands/hand-pace.js',
  './src/vision/hands/hand-roster.js',
  './src/vision/hands/hand-tracker.js',
  './src/vision/hands/hand.worker.js',
  './src/vision/hands/one-euro-filter.js',
  './src/vision/hands/own-hands.js',
  './src/vision/hands/pinch-calibration.js',
  './src/vision/hands/pinch-detector.js',
  './src/vision/hands/pointer-filter.js',
  './src/vision/hands/reach-map.js',
  './src/vision/hands/search-window.js',
  './src/vision/inference-scheduler.js',
  './src/vision/objects/judge.js',
  './src/vision/objects/names.js',
  './src/vision/objects/object-engine.js',
  './src/vision/objects/object-eye.js',
  './src/vision/objects/object.worker.js',
  './src/vision/region-smoother.js',
  './src/windows/window-manager.js',
  './vendor/mediapipe-1.5.0/vision_bundle.js',
  './vendor/mediapipe-1.5.0/vision_wasm_module_internal.js',
  './vendor/sherpa-onnx-2.0.4/runtime.js',
  './vendor/sherpa-onnx-2.0.4/sherpa-onnx-asr.js',
];

const PREFIX = 'pvos-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name.startsWith(PREFIX) && name !== CACHE).map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'activate') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const key = request.mode === 'navigate' ? './' : request;
      const hit = await cache.match(key, { ignoreSearch: true });
      return hit ?? fetch(request);
    })(),
  );
});
