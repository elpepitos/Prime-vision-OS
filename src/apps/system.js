import { formatNumber, readoutList } from '../ui/dom.js';

/** Lecturas del sistema. Lo que Safari no deja leer se dice, no se rellena. */
export function mount(host, { store, capabilities }) {
  const view = readoutList([
    ['video', 'FPS de vídeo'],
    ['render', 'FPS de interfaz'],
    ['size', 'Imagen'],
    ['lens', 'Cámara'],
    ['network', 'Red'],
    ['battery', 'Batería'],
    ['temperature', 'Temperatura'],
  ]);
  host.classList.add('app-system');
  host.append(view.list);

  view.set('temperature', 'La web no puede leerla');
  view.set('battery', capabilities.battery ? 'Leyendo' : 'Safari no la comparte');
  let battery = null;
  const showBattery = () => view.set('battery', `${Math.round(battery.level * 100)} %${battery.charging ? ', cargando' : ''}`);
  if (capabilities.battery) {
    navigator.getBattery().then((manager) => {
      battery = manager;
      battery.addEventListener('levelchange', showBattery);
      battery.addEventListener('chargingchange', showBattery);
      showBattery();
    }, () => view.set('battery', 'No disponible'));
  }

  const network = () => view.set('network', navigator.onLine ? 'Con conexión' : 'Sin conexión');
  window.addEventListener('online', network);
  window.addEventListener('offline', network);
  network();

  const off = store.watch(
    ['fpsVideo', 'fpsRender', 'camera'],
    ({ fpsVideo, fpsRender, camera }) => {
      view.set('video', fpsVideo === null ? null : formatNumber(fpsVideo, 1));
      view.set('render', fpsRender === null ? null : formatNumber(fpsRender, 1));
      view.set('size', camera.width ? `${camera.width}×${camera.height}` : 'Cámara apagada');
      view.set('lens', camera.label);
    },
    { immediate: true },
  );

  return () => {
    off();
    window.removeEventListener('online', network);
    window.removeEventListener('offline', network);
    battery?.removeEventListener('levelchange', showBattery);
    battery?.removeEventListener('chargingchange', showBattery);
  };
}
