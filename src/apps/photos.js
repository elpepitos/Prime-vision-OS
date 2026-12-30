import { button, h, setIcon, setText } from '../ui/dom.js';
import { chooseFiles } from '../core/files.js';

const LONGEST = 1600;
const SLIDE_MS = 5000;

/** Una foto de 12 megas llena la memoria: se guarda al tamaño que se va a ver. */
export async function shrink(file, { scope = globalThis } = {}) {
  const image = await scope.createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, LONGEST / Math.max(image.width, image.height));
  const canvas = Object.assign(scope.document.createElement('canvas'), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('foto'))), 'image/jpeg', 0.86));
}

/** Tus fotos, en grande y pasando solas. Las eliges tú: Safari no enseña la fototeca entera. */
export function mount(host, { photos, toast, desk }) {
  let items = [];
  let at = 0;
  let timer = null;
  let url = null;
  const picture = h('img', { class: 'photo', alt: '', draggable: 'false' });
  const count = h('span', { class: 'photo-count' });
  const add = button({ label: 'Añadir fotos', iconName: 'plus', showLabel: true, className: 'btn-primary', onClick: () => pick() });
  add.dataset.touch = 'Para elegir fotos toca con el dedo';
  const play = button({ label: 'Pasar solas', iconName: 'play', pressed: false, onClick: () => slide(timer === null) });
  const tools = h(
    'div',
    { class: 'app-tools' },
    button({ label: 'Foto anterior', iconName: 'left', onClick: () => step('previous') }),
    play,
    button({ label: 'Foto siguiente', iconName: 'right', onClick: () => step('next') }),
    count,
    add,
    button({ label: 'Quitar esta foto', iconName: 'trash', onClick: () => remove() }),
  );
  const empty = h('p', { class: 'media-help', text: 'Elige las fotos que quieras tener aquí. Se guardan en el teléfono y no salen de él.' });

  function show() {
    if (url) URL.revokeObjectURL(url);
    url = items[at] ? URL.createObjectURL(items[at].blob) : null;
    if (url) picture.src = url;
    host.dataset.empty = String(!items.length);
    setText(count, items.length ? `${at + 1} de ${items.length}` : '');
  }
  function step(direction) {
    if (!items.length) return { moved: false };
    at = (at + (direction === 'next' ? 1 : -1) + items.length) % items.length;
    show();
    return { moved: true };
  }
  function slide(on) {
    clearInterval(timer);
    timer = on && items.length > 1 ? setInterval(step, SLIDE_MS, 'next') : null;
    play.setAttribute('aria-pressed', String(timer !== null));
    setIcon(play, timer === null ? 'play' : 'pause');
  }
  async function pick() {
    const files = await chooseFiles('image/*');
    let failed = 0;
    for (const file of files) {
      try {
        items.push(await photos.add({ title: file.name, blob: await shrink(file) }));
      } catch {
        failed += 1;
      }
    }
    if (failed) toast(failed === 1 ? 'Una foto no se ha podido leer' : `${failed} fotos no se han podido leer`);
    if (files.length > failed) at = items.length - (files.length - failed);
    show();
  }
  async function remove() {
    if (!items.length) return;
    const [gone] = items.splice(at, 1);
    at = Math.min(at, Math.max(0, items.length - 1));
    show();
    await photos.remove(gone.id);
  }

  host.classList.add('app-photos');
  host.append(picture, empty, tools);
  show();
  photos.all().then((stored) => {
    items = stored;
    show();
  });
  desk.photos = { step };
  return () => {
    clearInterval(timer);
    if (url) URL.revokeObjectURL(url);
    delete desk.photos;
  };
}
