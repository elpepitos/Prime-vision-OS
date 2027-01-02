import { BRAND } from '../config/brand.js';
import { MODES } from '../config/modes.js';
import { LENS_NAMES } from '../camera/device-classifier.js';
import { PROFILES } from '../camera/profiles.js';
import { SCHEMA } from '../core/settings.js';
import { EXAMPLES } from '../assistant/voice/intents.js';
import { button, formatNumber, h } from './dom.js';

const percent = (value) => `${Math.round(value * 100)} %`;

/**
 * Ajustes. Vive fuera de la capa escalada: aunque alguien deje la interfaz
 * diminuta o descolocada, siempre puede volver aquí y arreglarlo.
 */
export function createSettingsPanel({ settings, run, getSystem, tools, rack, bench, onClose, voiceSupported = false, voices = null, listening = { supported: false }, earCheck = () => null, onVoiceReport = () => {}, onEyeTest = null, inApp = false }) {
  let section = 'display';
  const nav = h('div', { class: 'settings-nav', role: 'tablist', 'aria-label': 'Secciones de ajustes' });
  const body = h('div', { class: 'settings-body', role: 'tabpanel', tabIndex: 0 });
  const element = h(
    'aside',
    { class: 'settings', hidden: true, 'aria-label': 'Ajustes' },
    h('div', { class: 'settings-side' }, h('h2', { text: 'Ajustes' }), nav),
    body,
    button({ label: 'Cerrar ajustes', iconName: 'close', className: 'settings-close', onClick: () => close() }),
  );

  // ------------------------------------------------------------- controles

  function range(key, name, format = percent, help = null) {
    const rule = SCHEMA[key];
    const output = h('output', { text: format(settings.get(key)) });
    const input = h('input', { type: 'range', 'aria-label': name });
    input.min = rule.min;
    input.max = rule.max;
    input.step = rule.step;
    input.value = settings.get(key);
    // El relleno del deslizador es el propio valor.
    const fill = () => input.style.setProperty('--at', `${((input.value - rule.min) / (rule.max - rule.min)) * 100}%`);
    fill();
    input.addEventListener('input', () => {
      fill();
      output.textContent = format(settings.set(key, Number(input.value)));
      element.classList.add('is-adjusting');
    });
    for (const type of ['change', 'pointerup', 'pointercancel', 'blur']) {
      input.addEventListener(type, () => element.classList.remove('is-adjusting'));
    }
    return h('div', { class: 'field' }, h('div', { class: 'field-top' }, h('span', { text: name }), output), input, help && h('p', { text: help }));
  }

  function toggle(key, name, help = null) {
    const input = h('input', { type: 'checkbox', role: 'switch', checked: settings.get(key) });
    input.addEventListener('change', () => settings.set(key, input.checked));
    return h('label', { class: 'field field-toggle' }, h('span', {}, name, help && h('small', { text: help })), input);
  }

  function choice(key, name, options, help = null) {
    const select = h('select', { 'aria-label': name });
    for (const [value, text] of options) select.append(h('option', { value, text }));
    select.value = settings.get(key);
    select.addEventListener('change', () => settings.set(key, select.value));
    return h('label', { class: 'field field-toggle' }, h('span', {}, name, help && h('small', { text: help })), select);
  }

  function position() {
    const nudge = (key, amount) => () => {
      settings.set(key, settings.get(key) + amount);
      refresh();
    };
    const refresh = () => {
      output.textContent = `${settings.get('uiX')}, ${settings.get('uiY')}`;
    };
    const output = h('output', {});
    refresh();
    const pad = h(
      'div',
      { class: 'pad' },
      button({ label: 'Subir', iconName: 'up', onClick: nudge('uiY', -SCHEMA.uiY.step) }),
      button({ label: 'Izquierda', iconName: 'left', onClick: nudge('uiX', -SCHEMA.uiX.step) }),
      button({
        label: 'Centrar',
        iconName: 'center',
        onClick: () => {
          settings.set('uiX', 0);
          settings.set('uiY', 0);
          refresh();
        },
      }),
      button({ label: 'Derecha', iconName: 'right', onClick: nudge('uiX', SCHEMA.uiX.step) }),
      button({ label: 'Bajar', iconName: 'down', onClick: nudge('uiY', SCHEMA.uiY.step) }),
    );
    return h('div', { class: 'field field-pad' }, h('div', { class: 'field-top' }, h('span', { text: 'Posición' }), output), pad);
  }

  const heading = (text) => h('h3', { text });
  const note = (text) => h('p', { class: 'settings-note', text });
  const action = (label, onClick, className = '') => button({ label, showLabel: true, className: `btn-line ${className}`, onClick });

  /** Fuera de la selección por permanencia y con la pinza mantenida. */
  const careful = (element) => {
    element.dataset.noDwell = '';
    element.dataset.hold = '900';
    return element;
  };

  // -------------------------------------------------------------- secciones

  const sections = {
    display: {
      name: 'Pantalla',
      render: () => [
        range('uiScale', 'Tamaño de la interfaz'),
        range('textScale', 'Tamaño del texto'),
        range('uiMargin', 'Margen del visor', (v) => `${v} %`, 'Mete la interfaz hacia el centro si el cartón tapa los bordes.'),
        position(),
        toggle('anchor', 'Fijar las ventanas en la habitación', 'Se quedan en su sitio al girar la cabeza. Usa el giroscopio; no detecta si te mueves de sitio.'),
        range('anchorTune', 'Ajuste del anclaje', percent, 'Gira la cabeza con una ventana abierta. Si la ventana se mueve menos que la pared, súbelo; si se mueve más, bájalo.'),
        toggle('handInFront', 'La mano pasa por delante', 'Tu mano real tapa las ventanas, como si estuvieran ahí'),
        toggle('glassBlur', 'Cristal con desenfoque', 'Se apaga solo si el teléfono no llega'),
        range('panelOpacity', 'Fondo de los paneles'),
        toggle('compass', 'Mostrar la brújula', 'También: «muestra la brújula»'),
        toggle('showClock', 'Mostrar la hora'),
        toggle('showFps', 'Mostrar los FPS', 'Vídeo e interfaz por separado'),
        toggle('bootSequence', 'Secuencia de encendido', 'El nombre y el aro al abrir la app. Un toque la adelanta'),
        toggle('reduceMotion', 'Reducir animaciones'),
        toggle('gameSound', 'Sonidos', 'Los del juego y los del visor de Stark'),
      ],
    },
    modes: {
      name: 'Modos',
      render: () => [
        toggle('selectorHidden', 'Ocultar el selector', 'Se puede cambiar de modo desde aquí o con un teclado'),
        toggle('selectorAutoCollapse', 'Plegar el selector solo'),
        heading('Modos en el selector'),
        ...MODES.map((mode) => {
          const input = h('input', { type: 'checkbox', checked: settings.get('visibleModes').includes(mode.id) });
          input.addEventListener('change', () => {
            const now = settings.get('visibleModes');
            const next = input.checked ? [...now, mode.id] : now.filter((id) => id !== mode.id);
            if (next.length === 0) input.checked = true;
            else settings.set('visibleModes', next);
          });
          return h(
            'div',
            { class: 'field field-mode' },
            h('label', {}, input, h('span', {}, mode.name, h('small', { text: `${mode.summary}. Alcance ${mode.level}.` }))),
            action('Abrir', () => {
              run('mode.set', { mode: mode.id });
              close();
            }),
          );
        }),
      ],
    },
    camera: {
      name: 'Cámara',
      render: () => {
        const { camera } = getSystem();
        const known = [...new Set(camera.cameras.map((item) => item.lens))].filter((lens) => lens !== 'unknown');
        const lenses = known.length ? known : ['wide'];
        if (!lenses.includes(settings.get('lens'))) lenses.push(settings.get('lens'));
        return [
          choice('lens', 'Lente', lenses.map((lens) => [lens, LENS_NAMES[lens]]), known.length ? null : 'La lista aparece al encender la cámara'),
          choice('quality', 'Calidad', [
            ['auto', 'Automática'],
            ...Object.values(PROFILES).map((profile) => [profile.id, `${profile.name}, ${profile.height}p`]),
          ], 'Automática baja la resolución si el teléfono no llega'),
          inApp
            ? toggle('steady60', 'Imagen a 60 por segundo', 'Más fluida. Baja a 30 si el teléfono dice que está caliente, y vuelve al enfriarse')
            : toggle('smoothVideo', 'Imagen a 60 por segundo', 'Más fluida, pero calienta mucho el teléfono. Vuelve sola a 30 si no llega'),
          note(
            camera.zoomModel.mode === 'native'
              ? `Zoom de la cámara, de ${formatNumber(camera.zoomModel.min, 1)}× a ${formatNumber(camera.zoomModel.max, 1)}×.`
              : 'El navegador no da acceso al zoom de esta cámara: se amplía la imagen, sin más detalle.',
          ),
        ];
      },
    },
    hands: {
      name: 'Mano',
      render: () => {
        const { hands } = getSystem();
        const state = {
          off: 'Apagado',
          loading: 'Cargando',
          failed: 'No pudo arrancar',
          ready: hands.present ? 'Veo tu mano' : 'Listo, no veo ninguna mano',
        }[hands.status];
        const input = h('input', { type: 'checkbox', role: 'switch', checked: settings.get('hands') });
        input.addEventListener('change', () => run('hands.set', { enabled: input.checked }));
        const master = h('label', { class: 'field field-toggle' }, h('span', { text: 'Control con la mano' }), input);
        // Apagarlo con la mano deja sin manos: hay que mantener la pinza, no basta un roce.
        for (const node of [master, input]) node.dataset.hold = '900';
        return [
          note(state),
          master,
          action(settings.get('calibrated') ? 'Volver a calibrar la pinza' : 'Calibrar la pinza', () => run('hands.calibrate'), 'is-wide'),
          note(settings.get('calibrated') ? 'Calibrada con tu mano. Repítelo si cambias de luz, de distancia o de persona.' : 'Sin calibrar: usa valores medidos con otras manos. Dura unos diez segundos.'),
          range('pinch', 'Sensibilidad de la pinza', (v) => ['Muy baja', 'Baja', 'Normal', 'Alta', 'Muy alta', 'Máxima'][Math.round((v - 0.2) / 0.05)], 'Súbela si no pulsa al juntar los dedos. Bájala si pulsa sola.'),
          range('steadiness', 'Firmeza del cursor', (v) => (v < 0.35 ? 'Ágil' : v > 0.65 ? 'Firme' : 'Equilibrada'), 'Ágil sigue antes a la mano. Firme tiembla menos.'),
          choice('aimWith', 'Cómo apuntas', [['gaze', 'Con la mirada'], ['finger', 'Con el dedo']], 'Con la mirada, el punto está en el centro: gira la cabeza hasta el botón y junta los dedos donde tengas la mano. Necesita el permiso de movimiento.'),
          toggle('fingertips', 'Puntos en los dedos', 'Las cinco yemas de cada mano. Verde cuando se tocan'),
          range('handReach', 'Alcance', (v) => (v === 0 ? 'Directo' : `${Math.round(v * 100)} %`), 'Solo al apuntar con el dedo. En Directo el punto va justo en la yema; con más, se adelanta para llegar abajo sin sacar la mano.'),
          choice('dominantHand', 'Mano que apunta', [['auto', 'La primera que vea'], ['right', 'Derecha'], ['left', 'Izquierda']]),
          inApp && toggle('onlyMine', 'Solo mis manos', 'No hace caso a las de otras personas ni a las que salen en una pantalla. Apágalo si alguna vez no ve las tuyas'),
          choice('handCount', 'Manos a seguir', [['one', 'Una'], ['two', 'Dos']], 'Dos permiten ampliar ventanas. Cuesta el doble; si el teléfono no llega, vuelve a una y avisa.'),

          onEyeTest && heading('Los ojos, a prueba'),
          onEyeTest && note('Todavía no se apunta con los ojos. Esta prueba enciende las dos cámaras a la vez y hace seis fotos de tus ojos dentro de las gafas, para saber si se puede. Tienes 15 segundos para ponértelas. Las fotos no salen del teléfono si no las compartes tú.'),
          onEyeTest && action('Probar la cámara de los ojos', () => { close(); onEyeTest(); }, 'is-wide'),

          heading('Pulsar sin pinza'),
          toggle('dwell', 'Selección por permanencia', 'Deja el cursor quieto sobre un botón hasta que el círculo se cierre'),
          range('dwellSeconds', 'Tiempo de espera', (v) => `${formatNumber(v, 1)} s`),
          note('Detener la cámara, borrar datos y apagar la mano nunca se pulsan por permanencia.'),

          heading('Gestos'),
          toggle('gesturePinch', 'Pinza para pulsar'),
          toggle('gestureDrag', 'Pinza y mover para arrastrar'),
          toggle('gestureScroll', 'Pinza y mover para desplazar listas'),
          toggle('gestureScale', 'Dos pinzas para ampliar', 'La ventana en uso o, si no hay ninguna, la imagen. Necesita seguir dos manos'),
          toggle('gesturePalm', 'Palma abierta para el menú', 'Quieta casi un segundo, sin apuntar a nada'),
          toggle('gestureFist', 'Puño para minimizar la ventana', 'Apagado de inicio: no se ha comprobado con la mano vista desde el visor'),

          heading('Lo que se ve'),
          toggle('handSkeleton', 'Dibujar la mano reconocida'),
          toggle('cursorLabel', 'Nombre junto al cursor'),
          toggle('gestureDebug', 'Diagnóstico gestual', 'Puntos, lecturas, umbrales y eventos en pantalla. Para averiguar por qué falla algo.'),
          note('La mano se sigue dentro del teléfono. La primera vez descarga 21 MB y los guarda.'),
        ];
      },
    },
    power: {
      name: 'Rendimiento',
      render: () => [
        toggle('powerSave', 'Ahorro de energía', 'Cámara a 360p, interfaz a 30 FPS y menos lecturas'),
        toggle('analysis', 'Análisis de imagen en Stark'),
        toggle('identify', 'Reconocer lo que miras', 'En Stark, con la vista quieta dos segundos en algo. Se hace dentro del teléfono. La primera vez descarga 5 MB'),
        heading('Prueba de rendimiento'),
        note('Mide 60 segundos en el modo actual. El resultado se añade al diagnóstico.'),
        benchView(),
      ],
    },
    assistant: {
      name: BRAND.assistant,
      render: () => {
        const { sphere } = getSystem();
        const listen = h('input', { type: 'checkbox', role: 'switch', checked: settings.get('voiceCommands'), disabled: !listening.supported });
        listen.addEventListener('change', () => {
          if (!listen.checked) {
            settings.set('voiceCommands', false);
            return;
          }
          // Primero se explica a dónde va la voz; el interruptor no acepta por nadie.
          listen.checked = false;
          close();
          listening.askConsent();
        });
        const installed = voices?.voices() ?? [];
        return [
          note(sphere.message),
          listening.ear && toggle('ear', `Oír «${BRAND.assistant}» sin tocar nada`, listening.earNote ?? 'El micrófono queda abierto y todo se entiende dentro del teléfono: ni el audio ni el texto salen de él. Una luz naranja lo avisa'),
          listening.ear && toggle('freeOrders', 'Obedecer también sin decir su nombre', 'Apagado, solo hace caso a las frases que empiezan por «Jarvis»'),
          listening.ear && heading('Prueba del oído'),
          listening.ear && earCheck(),
          h('label', { class: 'field field-toggle' }, h('span', {}, 'Dictado del navegador', h('small', { text: 'Toca la esfera y habla. Se usa si el otro está apagado' })), listen),
          note(
            listening.supported
              ? 'La app no recibe el audio: lo procesa el dictado del navegador, que puede enviarlo a su fabricante. El micrófono se cierra después de cada orden.'
              : 'Este navegador no ofrece reconocimiento de voz. En iPhone prueba a abrir la dirección en Safari en vez de desde el icono.',
          ),
          choice('voiceMode', 'Cuándo escucha', [
            ['button', 'Una orden cada vez'],
            ['chat', 'Conversación, varias seguidas'],
            ...(listening.canWake ? [['wake', `Al decir «${BRAND.assistant}»`]] : []),
          ], listening.canWake ? 'Con la palabra clave el micrófono queda abierto todo el rato.' : `Decir «${BRAND.assistant}» sin pulsar nada no es posible: Safari en iPhone no permite escuchar de fondo.`),
          toggle('voiceReplies', 'Responder en voz alta', 'Las respuestas salen siempre también escritas'),
          h('details', { class: 'field' }, h('summary', { text: 'Qué puedes decirle' }), h('ul', { class: 'tool-list' }, ...EXAMPLES.map((example) => h('li', { text: example })))),
          note(`${BRAND.assistant} entiende órdenes concretas con palabras distintas. No es una inteligencia general y no contesta preguntas sobre el mundo.`),

          heading('Su voz'),
          toggle('startupVoice', 'Saludo y avisos por voz', 'La hora y el estado al encender; de madrugada y con poca batería, también'),
          choice('voiceName', 'Voz', [
            ['jarvis', `${BRAND.assistant}, la incluida`],
            ['', `Del teléfono${voices?.current() ? `, ${voices.current().name}` : ''}`],
            ...installed.map((voice) => [voice.name, `${voice.name} (${voice.lang})`]),
          ]),
          toggle('humor', 'Sentido del humor', 'Una ironía de vez en cuando, y solo si algo ha salido bien'),
          note('Tiene varias maneras de decir casi todo y recuerda las que ya ha usado, para no repetirse.'),
          action('Escuchar informe de sistemas', onVoiceReport),
          note(voiceSupported ? 'La voz incluida es sintética y original: no imita a ningún actor. Lo que no tiene grabado lo dice la del teléfono.' : 'Este navegador no ofrece síntesis de voz; el informe es visual.'),
          heading('Módulos'),
          h(
            'dl',
            { class: 'readouts readouts-wide' },
            ...rack.status().map((slot) => h('div', {}, h('dt', { text: slot.name }), h('dd', { text: slot.active ?? (slot.installed ? 'Apagado' : 'Sin instalar') }))),
            h('div', {}, h('dt', { text: 'Seguimiento de manos' }), h('dd', { text: 'MediaPipe 1.5.0' })),
            h('div', {}, h('dt', { text: BRAND.guardian }), h('dd', { text: 'Solo contrato' })),
          ),
          heading('Acciones que ya puede ejecutar el sistema'),
          h(
            'ul',
            { class: 'tool-list' },
            ...tools.describe().map((tool) => h('li', {}, h('span', { text: tool.title }), h('small', { text: tool.description }))),
          ),
        ];
      },
    },
    data: {
      name: 'Datos',
      render: () => [
        note('Se guardan en este teléfono tus ajustes, tus notas, las fotos y canciones que añadas, tus listas y el sitio de las ventanas fijadas. Safari puede borrarlos si no abres la app durante mucho tiempo.'),
        heading('Conexiones con otras empresas'),
        toggle('spotifyAllowed', 'Spotify', 'Spotify recibe tu dirección de internet y qué abres aquí'),
        toggle('lyricsAllowed', 'Letras de canciones', 'lrclib.net recibe tu dirección de internet y el título de lo que suena'),
        toggle('songsAllowed', 'Canciones de Cantani', 'Para encontrar cada canción, lrclib.net, TheAudioDB y Wikidata reciben tu dirección de internet y su título. La pone YouTube, que es de Google'),
        toggle('radioAllowed', 'Radio', 'El directorio radio-browser.info y la emisora que pongas reciben tu dirección de internet'),
        toggle('youtubeAllowed', 'YouTube', 'Google recibe tu dirección de internet y qué vídeos ves aquí. No recibe la cámara ni el micrófono'),
        toggle('tiktokAllowed', 'TikTok', 'Lo mismo, con TikTok. También se le pregunta a qué vídeo lleva cada enlace corto'),
        action('Conectar Cantani con una laptop', () => {
          close();
          run('cantani.pair');
        }),
        heading('Tus datos'),
        action('Copiar diagnóstico', () => run('system.copy_diagnostics')),
        careful(action('Volver a los ajustes iniciales', () => {
          settings.reset();
          show(section);
        })),
        careful(action('Borrar todos mis datos', confirmWipe, 'is-danger')),
        note(`${BRAND.product} ${BRAND.version}`),
      ],
    },
  };

  function confirmWipe(event) {
    const target = event.currentTarget;
    if (target.dataset.armed) {
      run('system.erase_data');
      return;
    }
    target.dataset.armed = 'true';
    target.querySelector('.btn-label').textContent = 'Toca otra vez para borrarlo todo';
    setTimeout(() => {
      delete target.dataset.armed;
      target.querySelector('.btn-label').textContent = 'Borrar todos mis datos';
    }, 4000);
  }

  function benchView() {
    const host = h('div', { class: 'bench' });
    const draw = () => {
      const { running, remaining, report } = bench.state();
      host.replaceChildren(
        action(running ? `Midiendo, quedan ${remaining} s` : 'Empezar prueba', () => (running ? bench.cancel() : bench.start())),
      );
      if (report) {
        const cell = (stat) => (stat ? `${formatNumber(stat.mean, 1)} de media, ${formatNumber(stat.low, 1)} en el peor 5 %` : 'sin datos');
        host.append(
          h(
            'dl',
            { class: 'readouts readouts-wide' },
            h('div', {}, h('dt', { text: 'Vídeo' }), h('dd', { text: cell(report.video) })),
            h('div', {}, h('dt', { text: 'Interfaz' }), h('dd', { text: cell(report.render) })),
            report.handsHz && h('div', {}, h('dt', { text: 'Mano' }), h('dd', { text: `${formatNumber(report.handsHz.mean, 1)} lecturas por segundo, ${formatNumber(report.handsMs.mean)} ms cada una` })),
            h('div', {}, h('dt', { text: 'Modo' }), h('dd', { text: report.mode })),
          ),
        );
      }
    };
    bench.onChange(() => {
      if (host.isConnected) draw();
    });
    draw();
    return host;
  }

  // -------------------------------------------------------------- apertura

  let shownCamera = '';
  const cameraKey = () => {
    const { camera } = getSystem();
    return `${camera.cameras.map((item) => item.label).join()}|${camera.zoomModel.mode}`;
  };

  function show(id) {
    section = id in sections ? id : 'display';
    nav.replaceChildren(
      ...Object.entries(sections).map(([key, { name }]) => {
        const tab = button({ label: name, showLabel: true, className: 'settings-tab', onClick: () => show(key) });
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(key === section));
        return tab;
      }),
    );
    body.replaceChildren(h('h2', { class: 'settings-title', text: sections[section].name }), ...sections[section].render().filter(Boolean));
    body.scrollTop = 0;
    shownCamera = cameraKey();
  }

  function open(id = section) {
    show(id);
    element.hidden = false;
  }

  function close() {
    if (element.hidden) return;
    element.hidden = true;
    element.classList.remove('is-adjusting');
    onClose();
  }

  return {
    element,
    open,
    close,
    get isOpen() {
      return !element.hidden;
    },
    /** La lista de lentes solo se conoce al encender la cámara. */
    cameraChanged() {
      if (!element.hidden && section === 'camera' && cameraKey() !== shownCamera) show(section);
    },
  };
}
