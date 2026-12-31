import { APPS } from '../config/apps.js';
import { MODES } from '../config/modes.js';
import { room } from '../spatial/room.js';
import { h, icon } from '../ui/dom.js';
import { WindowManager } from '../windows/window-manager.js';


/** Cada cuánto se mira si Inicio tapa alguna ventana fijada. */
const SHADE_MS = 200;

/**
 * El espacio de trabajo: una vista de inicio con las aplicaciones y las ventanas
 * que abras, colocadas a tu alrededor.
 */
export function createMode(ctx) {
  const { space } = ctx;
  const tray = h('div', { class: 'window-tray', role: 'group', 'aria-label': 'Ventanas minimizadas' });
  const home = h('div', { class: 'home launcher', role: 'group', 'aria-label': 'Inicio' });
  let manager = null;
  let item = null;
  const off = [];

  const tile = ({ id, name, iconName, tone = id, onClick }) =>
    h(
      'button',
      { type: 'button', class: 'app-tile', data: { app: id, tone }, on: { click: onClick } },
      h('span', { class: 'app-icon' }, icon(iconName)),
      h('span', { class: 'app-name', text: name }),
    );

  function fill() {
    home.replaceChildren(
      ...APPS.map((app) => tile({ ...app, iconName: app.icon, onClick: () => launch(app) })),
      ...MODES.filter((mode) => mode.id !== 'spatial').map((mode) =>
        tile({ id: `mode-${mode.id}`, name: mode.name, iconName: mode.icon, onClick: () => ctx.run('mode.set', { mode: mode.id }) }),
      ),
    );
  }

  function launch(app) {
    if (app.opensSettings) ctx.run('ui.open_settings');
    else if (app.opensGame) ctx.run('game.start');
    else ctx.run('windows.open', { app: app.id });
  }

  /**
   * Inicio se aparta al abrir una ventana y vuelve cuando no queda ninguna a la vista. Las
   * fijadas no cuentan: son parte de la habitación.
   */
  function onWindows(ids, minimized, { why, pinned }) {
    const loose = ids.filter((id) => !minimized.includes(id) && !pinned.includes(id));
    const keeps = why === 'pin' || why === 'recall';
    ctx.store.set({ launcher: keeps ? ctx.store.get().launcher : why === 'open' ? false : loose.length === 0, windows: { open: ids, minimized, pinned } });
  }

  /** Lo que se dejó fijado vuelve a su sitio, sin quitar Inicio de delante. */
  async function recall() {
    const mine = manager;
    for (const [id, place] of await ctx.places.recall()) {
      const app = APPS.find((candidate) => candidate.id === id && candidate.load);
      if (manager !== mine) return;
      if (!app) ctx.places.forget(id);
      else if (mine.openIds.includes(id)) mine.replace(id, place);
      else await mine.open(app, ctx.appContext, place).catch(() => {});
    }
  }

  function showHome(open) {
    if (open && home.hidden) {
      // Aparece donde se mira, no donde se quedó la última vez.
      const { cx, cy } = room(ctx.getStage());
      const { yaw, pitch } = space.directionAt(cx, cy);
      space.move(item, { yaw, pitch: Math.min(25, Math.max(-25, pitch)) }, { instant: true });
      home.hidden = false;
      fit();
      item.now.scale = item.target.scale * 0.92;
    }
    home.hidden = !open;
    manager?.veil(open);
  }

  /** Entero entre la isla y los controles, aunque se agranden la interfaz o la letra. */
  function fit() {
    if (!item || home.hidden) return;
    const stage = ctx.getStage();
    const free = room(stage);
    // La muesca se come un lado, y lo de enfrente va centrado: se quita lo mismo de los dos.
    const { safeLeft, safeRight } = ctx.getSafe();
    const notch = Math.max(safeLeft, safeRight);
    const width = Math.min(free.width, stage.width - 2 * notch - 12);
    space.move(item, { scale: Math.min(ctx.getScale(), width / home.offsetWidth, free.height / home.offsetHeight) });
  }

  return {
    enter() {
      fill();
      item = space.add(home, { yaw: 0, pitch: 0, scale: ctx.getScale() });
      manager = new WindowManager({ space, getStage: ctx.getStage, getScale: ctx.getScale, roomy: () => ctx.isGazing(), tray, log: ctx.log, onChange: onWindows, onUse: ctx.onWindowUse, places: ctx.places });
      ctx.modeLayer.append(tray);
      home.hidden = true;
      ctx.store.set({ launcher: true });
      off.push(ctx.store.watch(['launcher'], ({ launcher }) => showHome(launcher), { immediate: true }));
      let checked = 0;
      off.push(ctx.loop.add('windows', (t) => {
        manager.frame();
        if (t - checked < SHADE_MS) return;
        checked = t;
        manager.shade(home.hidden ? null : home);
      }));
      ctx.setWindows(manager);
      recall();
    },
    recall,
    layout() {
      fit();
      manager?.refit();
    },
    /** Lo que tapa la cámara ahora mismo: por delante de esto pasa la mano. */
    surfaces() {
      return home.hidden ? manager.visible : [...home.children, ...manager.visible];
    },
    exit() {
      for (const fn of off.splice(0)) fn();
      ctx.setWindows(null);
      manager.destroy();
      manager = null;
      space.remove(item);
      item = null;
      tray.remove();
      ctx.store.set({ windows: { open: [], minimized: [], pinned: [] } });
    },
  };
}
