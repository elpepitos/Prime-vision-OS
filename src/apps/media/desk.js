/**
 * Quién tiene un vídeo abierto. La voz habla con esta mesa, no con las ventanas: así
 * «pausa» va al último que se usó, sin saber si es de YouTube o de TikTok.
 */
export function createMediaDesk() {
  const players = new Map();
  let last = null;
  let held = null;

  const going = (id) => ['playing', 'loading'].includes(players.get(id)?.state?.status);
  /** El que suena; si no suena ninguno, el último que se manejó. */
  const active = () => [...players.keys()].find(going) ?? (players.has(last) ? last : [...players.keys()].at(-1) ?? null);

  return {
    /** @returns {() => void} para darse de baja */
    register(id, player) {
      players.set(id, player);
      last = id;
      return () => {
        if (players.get(id) === player) players.delete(id);
        if (held === id) held = null;
      };
    },
    async control(action) {
      const id = active();
      if (!id) throw new Error('No hay ningún vídeo abierto');
      last = id;
      // Lo que pida la persona manda sobre la pausa automática.
      if (held) players.get(held)?.duck?.(false);
      held = null;
      return { app: id, action, ...(await players.get(id).control(action)) };
    },
    /** Mientras se escucha una orden, el vídeo calla: si no, el micrófono lo oye a él. */
    async hold() {
      const id = active();
      if (!id || !going(id) || players.get(id).state.muted) return;
      held = id;
      const player = players.get(id);
      // Callar una radio es mejor que pararla: al volver no hay que conectar otra vez.
      if (player.duck) player.duck(true);
      else await player.control('pause').catch(() => {});
    },
    async release() {
      const id = held;
      held = null;
      const player = id && players.get(id);
      if (!player) return;
      if (player.duck) player.duck(false);
      else await player.control('play').catch(() => {});
    },
    state() {
      const id = active();
      return id ? { app: id, ...players.get(id).state } : null;
    },
  };
}
