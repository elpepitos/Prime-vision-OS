/**
 * MediaPipe Hand Landmarker. El mismo código corre en el worker y en la página.
 *
 * Usa el procesador y no la gráfica: en iOS hay informes de puntos incorrectos
 * con la gráfica (MediaPipe 6142).
 */

/**
 * MediaPipe envía estadísticas de uso a Google (odml.pa.googleapis.com). Aquí no:
 * antes de cargarla se rechaza cualquier petición que salga de la propia app. La
 * política de seguridad hace lo mismo; esto cubre también alojamientos que no
 * aplican cabeceras a los workers. La biblioteca lo admite y sigue funcionando.
 *
 * Cuando el modelo tiene que ir en la página, en vez de en un worker, solo se cierra ese
 * servidor: allí la política de `index.html` ya limita los demás, y las ventanas de la app
 * (vídeos, radio, letras) sí tienen que poder preguntar fuera.
 */
export function blockOutsideRequests(scope = globalThis) {
  if (scope.fetch.isLocalOnly) return;
  const original = scope.fetch.bind(scope);
  const guarded = (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, scope.location.href);
    const local = url.protocol === 'blob:' || url.origin === scope.location.origin;
    const allowed = local || (Boolean(scope.document) && !url.hostname.endsWith('.pa.googleapis.com'));
    return allowed ? original(input, init) : Promise.reject(new TypeError('Petición externa bloqueada'));
  };
  guarded.isLocalOnly = true;
  scope.fetch = guarded;
}

/**
 * MediaPipe lee cada fotograma a través de WebGL 2 aunque calcule en el
 * procesador. Se comprueba antes: algunos navegadores lo tienen en la página y no
 * en los workers, y entonces hay que cambiar de sitio.
 */
export function createSurface() {
  const make = () => (typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas'));
  if (!make().getContext('webgl2')) throw new Error('sin WebGL 2');
  return make();
}

/**
 * Umbrales del modelo. Con los de la V0.2 (0,55) una mano en el borde del encuadre
 * se daba por perdida; medido con una mano real, estos la conservan sin inventar
 * manos donde no las hay.
 */
const CONFIDENCE = Object.freeze({
  minHandDetectionConfidence: 0.4,
  minHandPresenceConfidence: 0.4,
  minTrackingConfidence: 0.35,
});

export async function createHandEngine({ wasm, model, hands = 1 }) {
  const canvas = createSurface();
  blockOutsideRequests();
  const [{ HandLandmarker }, loader] = await Promise.all([
    import('../../../vendor/mediapipe-1.5.0/vision_bundle.js'),
    import('../../../vendor/mediapipe-1.5.0/vision_wasm_module_internal.js'),
  ]);
  // Con el cargador ya presente, la biblioteca no intenta insertar un <script>.
  globalThis.ModuleFactory = loader.default;

  const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
  let landmarker;
  try {
    landmarker = await HandLandmarker.createFromOptions(
      { wasmLoaderPath: '', wasmBinaryPath: wasmUrl },
      {
        canvas,
        baseOptions: { modelAssetBuffer: new Uint8Array(model), delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: hands,
        ...CONFIDENCE,
      },
    );
  } finally {
    URL.revokeObjectURL(wasmUrl);
  }

  let last = 0;
  let count = hands;
  const plain = ({ x, y, z }) => ({ x, y, z });
  const engine = {
    /**
     * @returns {{ points: {x,y,z}[], world: {x,y,z}[], side: string, score: number }[]}
     * Puntos de 0 a 1 sobre la imagen recibida. El modelo ya nombra bien el lado
     * con una imagen sin espejar, como la de la cámara trasera.
     */
    detect(frame, time) {
      // La biblioteca exige tiempos siempre crecientes.
      last = Math.max(last + 1, Math.round(time));
      const { landmarks, worldLandmarks, handedness } = landmarker.detectForVideo(frame, last);
      return landmarks.map((points, i) => ({
        points: points.map(plain),
        world: worldLandmarks[i].map(plain),
        side: handedness[i]?.[0]?.categoryName === 'Left' ? 'left' : 'right',
        score: handedness[i]?.[0]?.score ?? 0,
      }));
    },
    /** Dos manos cuestan el doble aunque solo se vea una. */
    async setHands(value) {
      if (value === count) return;
      count = value;
      await landmarker.setOptions({ numHands: value });
    },
    close() {
      landmarker.close();
    },
  };
  // Una pasada en vacío: si algo no funciona aquí, se sabe al cargar y no a mitad de uso.
  engine.detect(new ImageData(64, 64), 0);
  return engine;
}
