import { button, h, setIcon, setText } from '../ui/dom.js';

const clock = (seconds) => {
  if (!Number.isFinite(seconds)) return '0:00';
  const s = Math.floor(seconds);
  const tail = String(s % 60).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${tail}` : `${Math.floor(s / 60)}:${tail}`;
};

/** Reproduce un vídeo del teléfono. El archivo no se copia ni se sube. */
export function createMode(ctx) {
  const video = h('video', { class: 'cinema-video', playsinline: true, preload: 'metadata' });
  const screen = h('div', { class: 'cinema-screen' }, video);
  const input = h('input', { type: 'file', accept: 'video/*', class: 'visually-hidden', tabIndex: -1, 'aria-label': 'Archivo de vídeo' });

  const empty = h(
    'div',
    { class: 'cinema-empty' },
    h('h2', { text: 'Elige un vídeo de tu teléfono' }),
    h('p', { text: 'Se reproduce aquí mismo. No se sube a ningún sitio.' }),
    button({ label: 'Elegir vídeo', iconName: 'folder', showLabel: true, className: 'btn-primary', onClick: () => input.click() }),
  );
  const play = button({ label: 'Reproducir', iconName: 'play', onClick: () => (video.paused ? video.play().catch(onError) : video.pause()) });
  const seek = h('input', { type: 'range', 'aria-label': 'Posición del vídeo' });
  seek.min = 0;
  seek.max = 1000;
  seek.value = 0;
  const time = h('span', { class: 'cinema-time', text: '0:00 / 0:00' });
  const smaller = button({ label: 'Pantalla más pequeña', iconName: 'minus', onClick: () => resize(-0.1) });
  const larger = button({ label: 'Pantalla más grande', iconName: 'plus', onClick: () => resize(0.1) });
  const other = button({ label: 'Elegir otro vídeo', iconName: 'folder', onClick: () => input.click() });
  for (const pick of [empty.querySelector('.btn'), other]) pick.dataset.touch = 'Para elegir un vídeo toca el botón con el dedo: el navegador no acepta la pinza';
  const controls = h('div', { class: 'cinema-controls', hidden: true }, play, seek, time, smaller, larger, other);

  let url = null;
  let size = 1;

  function resize(amount) {
    size = Math.min(1, Math.max(0.5, Math.round((size + amount) * 10) / 10));
    screen.style.setProperty('--screen', size);
  }

  function release() {
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (url) URL.revokeObjectURL(url);
    url = null;
  }

  function onError() {
    if (!url) return;
    release();
    controls.hidden = true;
    empty.hidden = false;
    ctx.toast('Este vídeo no se puede reproducir en el navegador. Prueba con MP4 o MOV.');
  }

  const refresh = () => {
    setText(time, `${clock(video.currentTime)} / ${clock(video.duration)}`);
    if (!seek.matches(':active') && video.duration) seek.value = (video.currentTime / video.duration) * 1000;
  };
  const reflect = () => {
    setIcon(play, video.paused ? 'play' : 'pause');
    play.setAttribute('aria-label', video.paused ? 'Reproducir' : 'Pausar');
    ctx.setBusy(!video.paused);
  };

  input.addEventListener('change', () => {
    const [file] = input.files;
    input.value = '';
    if (!file) return;
    release();
    url = URL.createObjectURL(file);
    video.src = url;
    empty.hidden = true;
    controls.hidden = false;
    // Si el navegador no deja arrancar solo, queda en pausa con el botón a la vista.
    video.play().catch((error) => {
      if (error?.name === 'NotSupportedError') onError();
    });
  });
  seek.addEventListener('input', () => {
    if (video.duration) video.currentTime = (seek.value / 1000) * video.duration;
  });
  video.addEventListener('timeupdate', refresh);
  video.addEventListener('loadedmetadata', refresh);
  video.addEventListener('play', reflect);
  video.addEventListener('pause', reflect);
  video.addEventListener('error', onError);

  return {
    enter() {
      ctx.backdrop.append(screen);
      ctx.modeLayer.append(empty, controls, input);
    },
    pause() {
      video.pause();
    },
    exit() {
      release();
      ctx.setBusy(false);
      for (const node of [screen, empty, controls, input]) node.remove();
    },
  };
}
