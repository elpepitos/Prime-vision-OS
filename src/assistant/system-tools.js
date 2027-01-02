import { APPS, getApp } from '../config/apps.js';
import { MODE_IDS, getMode } from '../config/modes.js';
/** Un paso de zoom que se nota: de 1× a 1,6×, a 2,6×, a 4,1×. */
const ZOOM_STEP = 1.6;
import { SCHEMA } from '../core/settings.js';
import { appendNote, readNotes, undoNote } from '../apps/notes.js';
import { showSum } from '../apps/calculator.js';

const none = { type: 'object', properties: {} };
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
const STEP = { type: 'string', enum: ['larger', 'smaller'] };
const numberFrom = (key) => ({ type: 'number', minimum: SCHEMA[key].min, maximum: SCHEMA[key].max });

/** Registra las acciones del sistema. `app` es la fachada que construye main.js. */
export function registerSystemTools(tools, app) {
  const { camera, settings } = app;

  const step = (key, direction, amount) => {
    const before = settings.get(key);
    const value = settings.set(key, before + (direction === 'larger' ? amount : -amount));
    return { value, changed: value !== before };
  };
  const windows = () => {
    const manager = app.windows();
    if (!manager || manager.openIds.length === 0) throw new Error('No hay ninguna ventana abierta');
    return manager;
  };
  const activeWindow = () => {
    const manager = windows();
    if (!manager.activeId) throw new Error('No hay ninguna ventana a la vista');
    return manager;
  };

  const loose = (manager) => {
    if (manager.pinnedIds.includes(manager.activeId)) throw new Error('Esa ventana está fijada. Di «suéltala» para poder moverla');
    return manager;
  };

  /** Abre la aplicación, o la trae si ya estaba, y devuelve sus mandos. */
  const openApp = async (id) => {
    app.stopGame();
    if (!app.windows()) await app.setMode('spatial');
    await app.windows().open(getApp(id), app.appContext);
    return app.appContext.desk[id];
  };

  tools.register({
    name: 'mode.set',
    title: 'Cambiar de modo',
    description: 'Abre uno de los cinco modos del sistema.',
    parameters: object({ mode: { type: 'string', enum: [...MODE_IDS] } }),
    run: async ({ mode }) => {
      await app.setMode(mode);
      return { mode: getMode(mode).name };
    },
  });

  tools.register({
    name: 'mode.exit',
    title: 'Salir',
    description: 'Vuelve a Inicio desde cualquier modo. Si ya se está ahí, cierra la ventana en uso.',
    run: () => app.exitMode(),
  });

  tools.register({
    name: 'camera.start',
    title: 'Encender la cámara',
    description: 'Pide permiso si hace falta y muestra la imagen.',
    risk: 'sensitive',
    run: async () => {
      if (!(await app.startCamera())) throw new Error(camera.error?.title ?? 'La cámara no se encendió');
    },
  });

  tools.register({
    name: 'camera.stop',
    title: 'Detener la cámara',
    description: 'Corta la captura al instante.',
    run: () => camera.stop('orden directa'),
  });

  tools.register({
    name: 'camera.switch_lens',
    title: 'Cambiar de lente',
    description: 'Pasa a la siguiente cámara trasera.',
    run: async () => {
      if (camera.state !== 'live') throw new Error('Enciende la cámara para cambiar de lente');
      if (!(await camera.switchCamera())) throw new Error('No hay otra lente disponible');
      const { lens } = camera.info;
      if (lens && lens !== 'unknown') settings.set('lens', lens);
      return { lens };
    },
  });

  tools.register({
    name: 'camera.set_view',
    title: 'Cambiar a 0,5×, 1×, 2×…',
    description: 'Elige la lente y el aumento. 0,5× es el ultra gran angular.',
    parameters: object({ factor: { type: 'number', minimum: 0.5, maximum: 6 } }),
    run: ({ factor }) => app.setView(factor),
  });

  tools.register({
    name: 'camera.set_zoom',
    title: 'Fijar el zoom',
    description: 'Ajusta los aumentos. Se limita a lo que admita la cámara.',
    parameters: object({ value: { type: 'number', minimum: 0.5, maximum: 6 } }),
    run: ({ value }) => ({ zoom: camera.setZoom(value) }),
  });

  tools.register({
    name: 'camera.zoom_step',
    title: 'Acercar o alejar',
    description: 'Cambia el zoom un paso.',
    parameters: object({ direction: { type: 'string', enum: ['in', 'out'] } }),
    run: ({ direction }) => {
      const { zoom } = camera.info;
      return { zoom: camera.setZoom(zoom * (direction === 'in' ? ZOOM_STEP : 1 / ZOOM_STEP)) };
    },
  });

  tools.register({
    name: 'vision.identify',
    title: 'Reconocer lo que hay en el centro',
    description: 'Dice qué objeto se está mirando, entre ochenta clases. No identifica personas.',
    parameters: object({}),
    run: () => app.identify(),
  });

  tools.register({
    name: 'camera.set_torch',
    title: 'Encender o apagar la linterna',
    description: 'Usa el flash del teléfono. Necesita la cámara encendida.',
    parameters: object({ on: { type: 'boolean' } }),
    run: ({ on }) => app.setTorch(on),
  });

  tools.register({
    name: 'game.start',
    title: 'Jugar a Estela',
    description: 'Un minuto cortando luces con la mano.',
    run: () => app.startGame(),
  });

  tools.register({
    name: 'game.stop',
    title: 'Salir del juego',
    description: 'Cierra el juego y vuelve a la habitación.',
    run: () => app.stopGame(),
  });

  tools.register({
    name: 'media.control',
    title: 'Manejar lo que suena',
    description: 'Reproducir, pausar, pasar, saltar diez segundos o quitar el sonido.',
    parameters: object({ action: { type: 'string', enum: ['play', 'pause', 'next', 'previous', 'mute', 'unmute', 'forward', 'back'] } }),
    run: ({ action }) => app.media.control(action),
  });

  tools.register({
    name: 'ui.toggle_clean',
    title: 'Modo limpio',
    description: 'Oculta o muestra toda la interfaz.',
    run: () => ({ clean: app.toggleClean() }),
  });

  tools.register({
    name: 'ui.home',
    title: 'Ir a Inicio',
    description: 'Muestra las aplicaciones delante de ti. Si ya están, las oculta.',
    run: () => app.goHome(),
  });

  tools.register({
    name: 'ui.set_compass',
    title: 'Mostrar u ocultar la brújula',
    description: 'La brújula solo aparece cuando se pide.',
    parameters: object({ visible: { type: 'boolean' } }),
    run: ({ visible }) => app.setCompass(visible),
  });

  tools.register({
    name: 'space.recenter',
    title: 'Traer las ventanas delante',
    description: 'Coloca las ventanas abiertas frente a donde miras.',
    run: () => app.gather(),
  });

  tools.register({
    name: 'ui.set_visible',
    title: 'Mostrar u ocultar la interfaz',
    description: 'Deja solo la imagen, o devuelve los controles.',
    parameters: object({ visible: { type: 'boolean' } }),
    run: ({ visible }) => ({ clean: app.toggleClean(!visible) }),
  });

  tools.register({
    name: 'ui.show_modes',
    title: 'Mostrar los modos',
    description: 'Despliega la lista de modos.',
    run: () => app.showModes(true),
  });

  tools.register({
    name: 'ui.hide_modes',
    title: 'Plegar los modos',
    description: 'Recoge la lista de modos.',
    run: () => app.showModes(false),
  });

  tools.register({
    name: 'ui.toggle_menu',
    title: 'Abrir o cerrar el menú',
    description: 'Muestra modos y aplicaciones. Es lo que hace la palma abierta.',
    run: () => app.toggleMenu(),
  });

  tools.register({
    name: 'ui.text_step',
    title: 'Agrandar o reducir el texto',
    description: 'Cambia el tamaño de las letras un paso.',
    parameters: object({ direction: STEP }),
    run: ({ direction }) => step('textScale', direction, 0.15),
  });

  tools.register({
    name: 'ui.scale_step',
    title: 'Agrandar o reducir la interfaz',
    description: 'Cambia el tamaño de botones y paneles un paso.',
    parameters: object({ direction: STEP }),
    run: ({ direction }) => step('uiScale', direction, 0.1),
  });

  tools.register({
    name: 'ui.set_scale',
    title: 'Tamaño de la interfaz',
    description: 'Cambia el tamaño de botones y paneles.',
    parameters: object({ value: numberFrom('uiScale') }),
    run: ({ value }) => ({ value: settings.set('uiScale', value) }),
  });

  tools.register({
    name: 'ui.set_text_scale',
    title: 'Tamaño del texto',
    description: 'Cambia el tamaño de las letras.',
    parameters: object({ value: numberFrom('textScale') }),
    run: ({ value }) => ({ value: settings.set('textScale', value) }),
  });

  tools.register({
    name: 'ui.set_position',
    title: 'Mover la interfaz',
    description: 'Desplaza toda la interfaz, en puntos de pantalla.',
    parameters: object({ x: numberFrom('uiX'), y: numberFrom('uiY') }),
    run: ({ x, y }) => ({ x: settings.set('uiX', x), y: settings.set('uiY', y) }),
  });

  tools.register({
    name: 'ui.open_settings',
    title: 'Abrir ajustes',
    description: 'Muestra el panel de ajustes.',
    parameters: none,
    run: () => app.openSettings(),
  });

  tools.register({
    name: 'ui.close_settings',
    title: 'Cerrar ajustes',
    description: 'Oculta el panel de ajustes.',
    run: () => app.closeSettings(),
  });

  tools.register({
    name: 'analysis.set',
    title: 'Análisis de imagen',
    description: 'Activa o detiene las mediciones del modo Stark.',
    parameters: object({ enabled: { type: 'boolean' } }),
    run: ({ enabled }) => ({ enabled: settings.set('analysis', enabled) }),
  });

  tools.register({
    name: 'hands.set',
    title: 'Control con la mano',
    description: 'Activa o detiene el seguimiento de la mano.',
    parameters: object({ enabled: { type: 'boolean' } }),
    run: ({ enabled }) => app.setHands(enabled),
  });

  tools.register({
    name: 'hands.set_count',
    title: 'Seguir una o dos manos',
    description: 'Dos manos permiten ampliar ventanas, a cambio de más carga.',
    parameters: object({ count: { type: 'number', minimum: 1, maximum: 2 } }),
    run: ({ count }) => ({ count: settings.set('handCount', count === 2 ? 'two' : 'one') }),
  });

  tools.register({
    name: 'hands.calibrate',
    title: 'Calibrar la pinza',
    description: 'Aprende cómo junta los dedos esta persona. Dura unos diez segundos.',
    run: () => app.calibrate(),
  });

  tools.register({
    name: 'voice.toggle',
    title: 'Hablar con el asistente',
    description: 'Escucha una orden sin que haga falta decir su nombre.',
    risk: 'sensitive',
    run: () => app.toggleVoice(),
  });

  tools.register({
    name: 'voice.close',
    title: 'Dejar de escuchar',
    description: 'Cierra el micrófono hasta que se toque la esfera.',
    run: () => app.closeEar(),
  });

  tools.register({
    name: 'music.play',
    title: 'Poner música',
    description: 'Radio en directo del estilo pedido, o lo último que sonó.',
    parameters: object({ genre: { type: 'string' } }, []),
    run: async ({ genre }) => (await openApp('music')).play(genre),
  });

  /** Antes de buscar nada fuera, la persona lee a dónde va y lo acepta en la ventana. */
  const lyricsAllowed = async () => {
    if (settings.get('lyricsAllowed')) return;
    await openApp('cantani');
    throw new Error('Antes toca «Usar Cantani» en su ventana');
  };

  tools.register({
    name: 'lyrics.set',
    title: 'Poner o quitar la letra',
    description: 'Letra de lo que suena, flotando por la habitación.',
    parameters: object({ visible: { type: 'boolean' } }),
    run: async ({ visible }) => {
      if (visible) await lyricsAllowed();
      return { visible: settings.set('lyrics', visible), song: app.appContext.cantani.state.title };
    },
  });

  tools.register({
    name: 'lyrics.follow',
    title: 'Buscar la letra de una canción',
    description: 'Para música que suena fuera de las gafas. Se escribe «Artista - Canción».',
    parameters: object({ query: { type: 'string' } }),
    run: async ({ query }) => {
      await lyricsAllowed();
      settings.set('lyrics', true);
      app.appContext.cantani.follow(query);
      return { following: query };
    },
  });

  tools.register({
    name: 'cantani.play',
    title: 'Poner una canción con su letra',
    description: 'La busca, la pone en el reproductor de Cantani y su letra flota por la habitación.',
    parameters: object({ song: { type: 'string' } }),
    run: async ({ song }) => (await openApp('cantani')).put(song),
  });

  tools.register({
    name: 'cantani.pair',
    title: 'Conectar Cantani con la laptop',
    description: 'Opcional: la letra de lo que suene en Spotify en la laptop.',
    run: async () => {
      (await openApp('cantani')).open('laptop');
      return { opened: true };
    },
  });

  tools.register({
    name: 'lyrics.sync',
    title: 'La letra empieza ahora',
    description: 'Ajusta la letra: la línea más cercana empieza en este momento.',
    run: () => app.appContext.cantani.sync(),
  });

  tools.register({
    name: 'lyrics.nudge',
    title: 'Adelantar o atrasar la letra',
    description: 'Mueve la letra medio segundo en esta canción, y lo recuerda.',
    parameters: object({ direction: { type: 'string', enum: ['sooner', 'later'] } }),
    run: ({ direction }) => ({ offset: app.appContext.cantani.nudge(direction === 'sooner' ? 500 : -500) }),
  });

  tools.register({
    name: 'lyrics.color',
    title: 'Color de la letra',
    description: 'Color de lo que ya se ha cantado.',
    parameters: object({ color: { type: 'string', enum: SCHEMA.lyricsColor.options } }),
    run: ({ color }) => ({ color: settings.set('lyricsColor', color) }),
  });

  tools.register({
    name: 'youtube.play',
    title: 'Poner un canal de YouTube',
    description: 'Lo último de un canal, por la lista pública de sus vídeos.',
    parameters: object({ list: { type: 'string' } }),
    run: async ({ list }) => (await openApp('youtube')).playList(list),
  });

  tools.register({
    name: 'youtube.search',
    title: 'Buscar en YouTube',
    description: 'Busca vídeos con la clave propia de la persona.',
    parameters: object({ query: { type: 'string' } }),
    run: async ({ query }) => (await openApp('youtube')).search(query),
  });

  tools.register({
    name: 'photos.step',
    title: 'Pasar de foto',
    description: 'La siguiente o la anterior del pase.',
    parameters: object({ direction: { type: 'string', enum: ['next', 'previous'] } }),
    run: async ({ direction }) => (await openApp('photos')).step(direction),
  });

  tools.register({
    name: 'power.set_save',
    title: 'Ahorro de energía',
    description: 'Reduce resolución, ritmo de dibujo y lecturas.',
    parameters: object({ enabled: { type: 'boolean' } }),
    run: ({ enabled }) => ({ enabled: settings.set('powerSave', enabled) }),
  });

  tools.register({
    name: 'sensors.enable',
    title: 'Activar la brújula',
    description: 'Pide permiso para leer la orientación del teléfono.',
    risk: 'sensitive',
    run: async () => ({ status: await app.sensors.enable() }),
  });

  tools.register({
    name: 'windows.open',
    title: 'Abrir una ventana',
    description: 'Abre una aplicación del escritorio Spatial.',
    parameters: object({ app: { type: 'string', enum: APPS.filter((item) => item.load).map((item) => item.id) }, shape: { type: 'string', enum: ['tall', 'wide'] } }, ['app']),
    run: async ({ app: id, shape = null }) => {
      await openApp(id);
      if (shape) app.windows()?.turn(id, shape);
      return { open: app.windows()?.openIds ?? [] };
    },
  });

  tools.register({
    name: 'windows.close',
    title: 'Cerrar una ventana',
    description: 'Cierra una aplicación abierta.',
    parameters: object({ app: { type: 'string' } }),
    run: ({ app: id }) => {
      if (!app.windows()?.close(id)) throw new Error('Esa ventana no está abierta');
    },
  });

  tools.register({
    name: 'windows.close_active',
    title: 'Cerrar la ventana activa',
    description: 'Cierra la última ventana que se tocó.',
    run: () => {
      const manager = activeWindow();
      const id = manager.activeId;
      manager.close(id);
      return { app: id };
    },
  });

  tools.register({
    name: 'windows.close_all',
    title: 'Cerrar todas las ventanas',
    description: 'Cierra las aplicaciones abiertas. Las notas quedan guardadas.',
    run: () => {
      const manager = windows();
      const closed = manager.openIds.length;
      manager.closeAll();
      return { closed };
    },
  });

  tools.register({
    name: 'windows.minimize',
    title: 'Minimizar una ventana',
    description: 'La manda a la bandeja. Sin indicar cuál, la activa.',
    parameters: object({ app: { type: 'string' } }, []),
    run: ({ app: id }) => {
      const done = (id ? windows() : activeWindow()).minimize(id);
      if (!done) throw new Error('Esa ventana no está a la vista');
      return { app: done };
    },
  });

  tools.register({
    name: 'windows.minimize_all',
    title: 'Minimizar todas las ventanas',
    description: 'Despeja el escritorio sin cerrar nada.',
    run: () => windows().minimizeAll(),
  });

  tools.register({
    name: 'windows.restore_all',
    title: 'Recuperar las ventanas',
    description: 'Devuelve a la vista las minimizadas.',
    run: () => windows().restoreAll(),
  });

  tools.register({
    name: 'windows.distance',
    title: 'Alejar o acercar la ventana activa',
    description: 'Un paso más lejos o más cerca.',
    parameters: object({ direction: { type: 'string', enum: ['farther', 'closer'] } }),
    run: ({ direction }) => {
      const moved = loose(activeWindow()).stepDistance(direction);
      if (!moved.changed) throw new Error(direction === 'farther' ? 'Ya está todo lo lejos que puede' : 'Ya está todo lo cerca que puede');
      return moved;
    },
  });

  tools.register({
    name: 'windows.pin',
    title: 'Fijar o soltar la ventana activa',
    description: 'La deja clavada donde está, también la próxima vez que abras la app.',
    parameters: object({ pinned: { type: 'boolean' } }),
    run: ({ pinned }) => ({ app: activeWindow().pin(undefined, pinned), pinned }),
  });

  tools.register({
    name: 'windows.scale',
    title: 'Ampliar o reducir la ventana activa',
    description: 'Multiplica su tamaño.',
    parameters: object({ factor: { type: 'number', minimum: 0.4, maximum: 2.5 } }),
    run: ({ factor }) => {
      const manager = loose(activeWindow());
      manager.startScale();
      manager.scaleTo(factor);
      manager.endScale();
    },
  });

  tools.register({
    name: 'windows.turn',
    title: 'Poner la ventana en vertical o en horizontal',
    description: 'La ventana que se está usando. Sin decir cuál, cambia a la otra.',
    parameters: object({ shape: { type: 'string', enum: ['tall', 'wide'] } }, []),
    run: ({ shape = null } = {}) => activeWindow().turn(undefined, shape),
  });

  tools.register({
    name: 'windows.move',
    title: 'Mover la ventana activa',
    description: 'Un paso a un lado, arriba o abajo.',
    parameters: object({ direction: { type: 'string', enum: ['left', 'right', 'up', 'down'] } }),
    run: ({ direction }) => ({ app: loose(activeWindow()).nudge(direction) }),
  });

  tools.register({
    name: 'notes.append',
    title: 'Añadir a las notas',
    description: 'Escribe una línea nueva al final de las notas.',
    parameters: object({ text: { type: 'string' }, typed: { type: 'boolean' } }, ['text']),
    run: async ({ text, typed = false }) => {
      // «Escribe…» con WhatsApp delante va a WhatsApp, no a las notas.
      const desk = typed && siteInUse();
      if (desk) {
        const { ok } = await desk.type(text.slice(0, 500));
        if (!ok) throw new Error('Pellizca antes donde quieras escribir');
        return { typed: true };
      }
      if (!app.appContext.storage) throw new Error('Este navegador no deja guardar notas');
      return { saved: appendNote(app.appContext.storage, text.slice(0, 500)) };
    },
  });

  /** Los mandos de la web que se está usando, si hay alguna a la vista. */
  const siteInUse = () => {
    const id = app.appContext.webs?.current;
    const list = app.windows();
    return id && list?.openIds.includes(id) && !list.minimizedIds.includes(id) ? app.appContext.desk[id] : null;
  };
  const needSite = () => {
    const desk = siteInUse();
    if (!desk) throw new Error('No hay ninguna web abierta');
    return desk;
  };

  tools.register({
    name: 'site.send',
    title: 'Enviar lo escrito',
    description: 'Pulsa enviar en la web que se está usando. Solo lo que la persona acaba de dictar.',
    run: async () => {
      const { ok } = await needSite().send();
      if (!ok) throw new Error('No encuentro el botón de enviar');
      return { sent: true };
    },
  });

  tools.register({
    name: 'site.scroll',
    title: 'Bajar o subir la página',
    description: 'Desplaza la web que se está usando.',
    parameters: object({ by: { type: 'number', minimum: -3, maximum: 3 } }),
    run: async ({ by }) => {
      await needSite().scroll(by);
      return { by };
    },
  });

  tools.register({
    name: 'site.back',
    title: 'Página anterior',
    description: 'Vuelve atrás en la web que se está usando.',
    run: async () => {
      await needSite().back();
      return { back: true };
    },
  });

  tools.register({
    name: 'site.search',
    title: 'Buscar en una web',
    description: 'Abre Internet o TikTok con esa búsqueda.',
    parameters: object({ site: { type: 'string', enum: ['web', 'tiktok'] }, query: { type: 'string' } }),
    run: async ({ site, query }) => {
      if (!app.appContext.webs) throw new Error('Eso solo va en la app de iPhone');
      return (await openApp(site)).search(query);
    },
  });

  tools.register({
    name: 'notes.dictate',
    title: 'Dictar una nota',
    description: 'Mientras está en marcha, todo lo que se dice se escribe en las notas.',
    parameters: object({ on: { type: 'boolean' } }),
    run: async ({ on }) => {
      if (on) await openApp('notes');
      return app.dictate(on);
    },
  });

  tools.register({
    name: 'notes.undo',
    title: 'Quitar la última línea',
    description: 'Borra solo la última línea de las notas.',
    run: () => ({ removed: undoNote(app.appContext.storage) }),
  });

  tools.register({
    name: 'notes.read',
    title: 'Leer las notas',
    description: 'Lee en voz alta lo último que hay en las notas.',
    run: () => ({ text: readNotes(app.appContext.storage).slice(-600) }),
  });

  tools.register({
    name: 'calc.solve',
    title: 'Hacer una cuenta',
    description: 'La cuenta ya viene hecha: la enseña en la calculadora si está abierta.',
    parameters: object({ expression: { type: 'string' }, result: { type: 'string' } }),
    run: ({ expression, result }) => {
      showSum(expression, result);
      return { result };
    },
  });

  tools.register({
    name: 'windows.toggle_launcher',
    title: 'Mostrar aplicaciones',
    description: 'Muestra u oculta el lanzador del escritorio Spatial.',
    run: () => {
      if (!app.windows()) throw new Error('El lanzador está en el modo Spatial');
      return { open: app.toggleLauncher() };
    },
  });

  tools.register({
    name: 'system.status',
    title: 'Estado del sistema',
    description: 'Devuelve las lecturas actuales: cámara, FPS, modo y sensores.',
    run: () => app.status(),
  });

  tools.register({
    name: 'system.time',
    title: 'Decir la hora',
    description: 'Hora del teléfono.',
    run: () => {
      const now = new Date();
      return { hour: now.getHours(), minute: now.getMinutes() };
    },
  });

  tools.register({
    name: 'system.battery',
    title: 'Decir la batería',
    description: 'La carga del teléfono, si el navegador la enseña. Safari en iPhone no lo hace.',
    run: () => app.battery(),
  });

  tools.register({
    name: 'system.copy_diagnostics',
    title: 'Copiar diagnóstico',
    description: 'Copia al portapapeles un informe técnico sin imágenes ni notas.',
    risk: 'sensitive',
    run: async () => {
      await navigator.clipboard.writeText(JSON.stringify(app.diagnostics(), null, 2));
      app.toast('Diagnóstico copiado. Pégalo donde quieras compartirlo.');
    },
  });

  tools.register({
    name: 'system.erase_data',
    title: 'Borrar datos',
    description: 'Elimina ajustes y notas del teléfono.',
    risk: 'sensitive',
    run: () => app.eraseData(),
  });
}
