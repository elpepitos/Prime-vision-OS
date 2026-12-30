import { knuckles, handSize } from './hand-features.js';

const other = (side) => (side === 'left' ? 'right' : 'left');

/**
 * Mantiene la identidad de cada mano entre lecturas.
 *
 * El modelo etiqueta izquierda o derecha en cada fotograma y a veces duda, sobre
 * todo de perfil. Aquí manda la continuidad: una mano es la misma si sigue donde
 * estaba. La etiqueta vota, y solo cambia el lado tras una mayoría clara.
 *
 * Una mano que falta en una lectura no ha desaparecido: se conserva su última
 * posición durante `coastMs`, marcada como perdida para que la interfaz lo diga.
 */
export class HandRoster {
  #tracks = [];
  #nextId = 1;
  #coastMs;

  constructor({ coastMs = 450 } = {}) {
    this.#coastMs = coastMs;
  }

  /**
   * @param hands [{ points, world, side, score }] en píxeles de pantalla
   * @returns manos vigentes, incluidas las que se están esperando
   */
  update(hands, t) {
    const found = hands.map((hand) => ({ hand, at: knuckles(hand.points), size: handSize(hand.points) }));
    const pairs = [];
    for (const track of this.#tracks) {
      for (const item of found) {
        const distance = Math.hypot(track.at.x - item.at.x, track.at.y - item.at.y) / Math.max(track.size, item.size);
        // Una mano puede cruzar varias palmas entre lecturas si se esperó por ella.
        const reach = 1.6 + (t - track.lastSeen) / 150;
        if (distance < reach) pairs.push({ track, item, cost: distance + (track.side === item.hand.side ? 0 : 0.6) });
      }
    }
    pairs.sort((a, b) => a.cost - b.cost);

    const usedTracks = new Set();
    const usedItems = new Set();
    for (const { track, item } of pairs) {
      if (usedTracks.has(track) || usedItems.has(item)) continue;
      usedTracks.add(track);
      usedItems.add(item);
      this.#refresh(track, item, t);
    }
    for (const item of found) {
      if (usedItems.has(item) || this.#tracks.length >= 2) continue;
      const track = { id: this.#nextId, votes: 0, side: this.#freeSide(item.hand.side), since: t };
      this.#nextId += 1;
      this.#refresh(track, item, t);
      this.#tracks.push(track);
    }

    for (const track of this.#tracks) track.lost = track.lastSeen !== t;
    this.#tracks = this.#tracks.filter((track) => t - track.lastSeen <= this.#coastMs);
    return this.#tracks;
  }

  /** Cuánto se espera a una mano perdida. Más si está arrastrando algo. */
  setCoast(ms) {
    this.#coastMs = ms;
  }

  clear() {
    this.#tracks = [];
  }

  /**
   * La mano que mueve el cursor. Con "auto" manda la primera que apareció, para
   * que el cursor no salte cuando entra la segunda.
   */
  pointer(preference = 'auto') {
    if (!this.#tracks.length) return null;
    const wanted = this.#tracks.find((track) => track.side === preference);
    return wanted ?? this.#tracks.reduce((first, track) => (track.since < first.since ? track : first));
  }

  #freeSide(side) {
    const taken = this.#tracks.some((track) => track.side === side);
    return taken ? other(side) : side;
  }

  #refresh(track, { hand, at, size }, t) {
    Object.assign(track, { points: hand.points, world: hand.world, score: hand.score, at, size, lastSeen: t, lost: false });
    track.votes = Math.max(-6, Math.min(6, track.votes + (hand.side === track.side ? 1 : -1)));
    if (track.votes > -4) return;
    const next = other(track.side);
    if (this.#tracks.some((item) => item !== track && item.side === next)) return;
    track.side = next;
    track.votes = 2;
  }
}
