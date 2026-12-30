/**
 * Traduce los fallos de cámara a algo que una persona puede resolver.
 * `action` indica qué botón ofrece la interfaz: "retry", "tap" o ninguno.
 */
const CATALOG = Object.freeze({
  insecure: {
    title: 'La cámara necesita una dirección HTTPS',
    detail: 'Abre la app desde su dirección publicada. En el ordenador también vale http://localhost.',
    action: null,
  },
  unsupported: {
    title: 'Este navegador no da acceso a la cámara',
    detail: 'En iPhone, abre la dirección con Safari y actualiza iOS si es antiguo.',
    action: null,
  },
  denied: {
    title: 'No hay permiso para usar la cámara',
    detail: 'En los Ajustes del iPhone, entra en Safari, luego en Cámara, y elige Permitir o Preguntar. Después vuelve a intentarlo.',
    action: 'retry',
  },
  'needs-tap': {
    title: 'La cámara está en pausa',
    detail: 'Safari pide que la enciendas con un toque.',
    action: 'tap',
  },
  missing: {
    title: 'No se encuentra ninguna cámara',
    detail: 'Comprueba que el dispositivo tiene cámara y que no está restringida en Tiempo de uso.',
    action: 'retry',
  },
  busy: {
    title: 'La cámara está ocupada',
    detail: 'Cierra otras apps o pestañas que la usen, como una videollamada, y vuelve a intentarlo.',
    action: 'retry',
  },
  constraints: {
    title: 'La cámara no admite esta configuración',
    detail: 'Elige calidad Automática en los ajustes y vuelve a intentarlo.',
    action: 'retry',
  },
  timeout: {
    title: 'La cámara no ha respondido',
    detail: 'Se ha esperado 10 segundos sin recibir imagen. Vuelve a intentarlo; si se repite, cierra y abre la app.',
    action: 'retry',
  },
  stalled: {
    title: 'La cámara dejó de enviar imagen',
    detail: 'Se intentó recuperar tres veces. Vuelve a encenderla.',
    action: 'retry',
  },
  unknown: {
    title: 'No se pudo encender la cámara',
    detail: 'Vuelve a intentarlo. Si se repite, copia el diagnóstico en Ajustes, Datos.',
    action: 'retry',
  },
});

const BY_NAME = Object.freeze({
  NotAllowedError: 'denied',
  SecurityError: 'denied',
  PermissionDeniedError: 'denied',
  NotFoundError: 'missing',
  DevicesNotFoundError: 'missing',
  NotReadableError: 'busy',
  TrackStartError: 'busy',
  AbortError: 'busy',
  OverconstrainedError: 'constraints',
  ConstraintNotSatisfiedError: 'constraints',
  TimeoutError: 'timeout',
});

export function errorCode(error) {
  if (typeof error === 'string') return error in CATALOG ? error : 'unknown';
  return BY_NAME[error?.name] ?? 'unknown';
}

export function describeCameraError(error, { automatic = false } = {}) {
  let code = errorCode(error);
  // Una reanudación automática rechazada no es una negativa de la persona.
  if (code === 'denied' && automatic) code = 'needs-tap';
  return Object.freeze({
    code,
    ...CATALOG[code],
    cause: typeof error === 'string' ? null : `${error?.name ?? 'Error'}: ${error?.message ?? ''}`.trim(),
  });
}
