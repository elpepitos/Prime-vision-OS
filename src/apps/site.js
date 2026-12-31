import { addressOf } from '../config/sites.js';
import { button, h, setText } from '../ui/dom.js';

/** Lo que hay que mover la mano para que sea desplazar y no pulsar. */
const DRAG_PX = 14;
/** La mano recorre poco: la página, el doble. */
const SCROLL_GAIN = 2;

/** Lo que conviene saber antes de entrar por primera vez. */
const FIRST = {
  whatsapp: 'Para entrar: toca «Con el dedo», baja hasta «Continue to WhatsApp Web» y púlsalo. Después, vincular con tu número de teléfono, y escribe en WhatsApp el código que salga.',
  discord: 'Para entrar: toca «Con el dedo» y pon tu cuenta. Chat sí; llamadas de voz, no: el micrófono lo tiene JARVIS.',
};

/**
 * Una web entera en una ventana. Se mira y se pellizca para pulsar, se arrastra para bajar y se
 * le dicta: «Jarvis, escribe…» y «Jarvis, envía».
 */
export function mountSite(site, host, { desk, media, webs, settings, toast }) {
  const hole = h('div', { class: 'site-hole', role: 'img', 'aria-label': `Página de ${site.name}` });
  const where = h('p', { class: 'site-where' });
  const note = h('p', { class: 'site-note', text: `Abriendo ${site.name}` });
  hole.append(note);
  let page = null;
  let press = null;
  let gone = false;
  const failed = (error) => toast?.(error?.message ?? 'No se pudo', { duration: 5000 });
  const ask = (fn) => () => { if (page) Promise.resolve(fn(page)).catch(failed); };

  const finger = button({ label: 'Con el dedo', iconName: 'hand', onClick: ask((it) => it.front()) });
  const side = h('div', { class: 'site-side', role: 'toolbar', 'aria-label': `Mandos de ${site.name}` },
    button({ label: 'Atrás', iconName: 'left', onClick: ask((it) => it.back()) }),
    button({ label: 'Subir', iconName: 'up', onClick: ask((it) => it.scroll({ x: 0.5, y: 0.5 }, -0.7)) }),
    button({ label: 'Bajar', iconName: 'down', onClick: ask((it) => it.scroll({ x: 0.5, y: 0.5 }, 0.7)) }),
    finger,
  );

  function show(state) {
    // La dirección la dice el teléfono, no la página: así se sabe a quién se le da una clave.
    setText(where, state.host ? `${state.secure === false ? 'No segura: ' : ''}${state.host}` : '');
    hole.classList.toggle('is-ready', !state.loading || Boolean(state.title));
    setText(note, state.error ? `No abre: ${state.error}` : `Abriendo ${site.name}`);
    hole.classList.toggle('is-failed', Boolean(state.error));
  }

  hole.addEventListener('pointerdown', (event) => {
    if (!page || press) return;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, last: event.clientY, at: page.at(event.clientX, event.clientY), moved: false };
  });
  const move = (event) => {
    if (press?.id !== event.pointerId || !page) return;
    if (!press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_PX) return;
    press.moved = true;
    const by = ((press.last - event.clientY) * SCROLL_GAIN) / Math.max(80, hole.getBoundingClientRect().height);
    if (Math.abs(by) < 0.004) return;
    press.last = event.clientY;
    page.scroll(press.at ?? { x: 0.5, y: 0.5 }, by).catch(() => {});
  };
  const end = (event) => {
    if (press?.id !== event.pointerId) return;
    const { moved, at } = press;
    press = null;
    if (event.type !== 'pointerup' || moved || !at || !page) return;
    page.tap(at).then(({ typing }) => {
      if (typing && !settings.get('typingLearned')) {
        settings.set('typingLearned', true);
        toast?.('Di «Jarvis, escribe…» y lo que quieras poner. Para mandarlo: «Jarvis, envía»', { duration: 8000 });
      }
    }).catch(failed);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);

  host.classList.add('app-site');
  host.dataset.site = site.id;
  host.append(side, hole, where);

  const ready = webs.add(site, hole, show).then((made) => {
    if (gone) {
      made.close();
      return null;
    }
    page = made;
    const hint = `${site.id}Seen`;
    if (FIRST[site.id] && !settings.get(hint)) {
      settings.set(hint, true);
      toast?.(FIRST[site.id], { duration: 12_000 });
    }
    return made;
  });
  ready.catch((error) => show({ error: error.message }));

  const withPage = async (fn) => {
    const made = await ready;
    if (!made) throw new Error('Esa ventana ya no está');
    return fn(made);
  };
  const controls = {
    search: (query) => withPage(async (it) => {
      await it.go(addressOf(site, query));
      return { outcome: 'found' };
    }),
    // Los canales de la lista guardan sus subidas (UU…); el canal es el mismo con UC.
    playList: (list) => withPage(async (it) => {
      await it.go(`https://m.youtube.com/channel/UC${list.slice(2)}/videos`);
      return { outcome: 'opened' };
    }),
    type: (text) => withPage((it) => it.type(text)),
    send: () => withPage((it) => it.send()),
    scroll: (by) => withPage((it) => it.scroll({ x: 0.5, y: 0.5 }, by)),
    back: () => withPage((it) => it.back()),
  };
  desk[site.id] = controls;
  const leave = media.register(site.id, {
    control: (action) => withPage(async (it) => {
      if (action === 'next' || action === 'previous') return (await it.scroll({ x: 0.5, y: 0.5 }, action === 'next' ? 1 : -1)) ?? {};
      const { found } = await it.media(action);
      if (!found) throw new Error('No hay ningún vídeo en marcha');
      return {};
    }),
    get state() {
      const status = page?.state.playing;
      return status === undefined ? null : { status: status ? 'playing' : 'paused', muted: false, error: null };
    },
  });
  return () => {
    gone = true;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    leave();
    if (desk[site.id] === controls) delete desk[site.id];
    page?.close();
  };
}
