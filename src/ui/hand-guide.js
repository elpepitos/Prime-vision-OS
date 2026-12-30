/**
 * Una línea que dice qué hacer con la mano en cada momento. La dice la isla.
 * Cada indicación desaparece para siempre en cuanto se hace una vez lo que dice.
 */
export function watchHandGuide({ store, settings, onLine }) {
  const line = ({ started, clean, hands, launcher, windows, mode, ear, gazing }) => {
    if (!started || clean) return null;
    if (hands.status === 'loading') {
      return hands.progress < 1
        ? `Descargando el control con la mano, ${Math.round(hands.progress * 100)} %`
        : 'Preparando el control con la mano';
    }
    if (ear.state === 'loading') return ear.progress < 1 ? `Preparando el oído de JARVIS, ${Math.round(ear.progress * 100)} %` : 'Casi te oigo';
    if (hands.status !== 'ready') return null;
    if (settings.get('handsLearned')) {
      const open = mode === 'spatial' && !launcher && windows.open.length > windows.minimized.length;
      if (!open || settings.get('windowsLearned')) return null;
      return gazing ? 'Mira la ventana, junta los dedos y mueve la mano: va contigo' : 'Pellizca la ventana para moverla; la esquina, para agrandarla';
    }
    if (!hands.present) return 'Levanta la mano delante de la cámara';
    return gazing ? 'Pon el punto del centro sobre un botón y junta pulgar e índice' : 'Apunta con el índice y junta el pulgar para pulsar';
  };
  const render = () => onLine(line(store.get()));
  store.watch(['hands', 'started', 'clean', 'launcher', 'windows', 'mode', 'ear', 'gazing'], render, { immediate: true });
  settings.on('change:handsLearned', render);
  settings.on('change:windowsLearned', render);
}
