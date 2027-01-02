import { APPS } from '../../config/apps.js';
import { BRAND } from '../../config/brand.js';
import { getMode } from '../../config/modes.js';
import { EXAMPLES, parseCommand } from './intents.js';
import { L, spokenResult, spokenTime } from './lines.js';
import { createSaid } from './said.js';
import { batteryLine } from '../startup-voice.js';

/**
 * Motor de órdenes que funciona dentro del teléfono, con el mismo contrato que
 * tendrá un modelo de IA: `complete({ messages, tools }) → { text, toolCalls }`.
 *
 * Trabaja en dos turnos:
 *  1. Entiende la frase y pide las herramientas, más una lectura del estado.
 *  2. Compara lo pedido con el estado REAL y solo entonces confirma.
 *
 * Por eso no puede decir "hecho" sin que lo esté: la frase de confirmación sale de
 * la lectura, no de la orden.
 */
/**
 * Ironía de mayordomo, con medida: una de cada pocas respuestas, nunca dos seguidas y
 * nunca la misma hasta agotar las demás. `roll` decide y se puede fijar en las pruebas.
 */
export function createWit({ enabled = () => true, roll = Math.random, every = 3, pick = createSaid({ roll }) } = {}) {
  let since = every - 1;
  const used = new Set();
  return (topic) => {
    since += 1;
    if (!enabled() || since < every || roll() > 0.55) return '';
    const own = L.wit[topic] ?? [];
    // Lo que va a cuento, antes que lo que sirve para todo.
    const pool = own.length && roll() < 0.75 ? own : [...own, ...L.wit.any];
    const fresh = pool.filter((line) => !used.has(line));
    if (!fresh.length) {
      used.clear();
      return '';
    }
    const line = pick(fresh);
    used.add(line);
    since = 0;
    return line;
  };
}

const appName = (id) => APPS.find((app) => app.id === id)?.name ?? id;
const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);
const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} y ${items.at(-1)}`);
const plural = (count, one, many) => (count === 1 ? `una ${one}` : `${count} ${many}`);

/**
 * Lo escrito puede llevar cifras y textos de la persona; lo dicho sale siempre de
 * `lines.js`, que es lo que está grabado.
 */
const both = (text, speech) => ({ text, speech });
/** Donde hay varias maneras de decirlo, elige `pick`. */
const settle = (reply, pick) => (Array.isArray(reply) ? pick(reply) : reply && typeof reply === 'object' ? { ...reply, speech: pick(reply.speech) } : reply);
const percent = (value) => `${Math.round(value * 100)} %`;

/** Antes de ejecutar, solo en lo que tarda o cambia mucho lo que se ve. */
const ANNOUNCE = {
  mode: ({ args }) => L.activating[args.mode],
  'camera.on': () => L.cameraStarting,
};

/**
 * Después. Cada entrada mira el estado leído y devuelve la confirmación, o null si
 * lo pedido no se ha cumplido.
 */
const CONFIRM = {
  mode({ args }, { status }, pick) {
    if (status.mode !== args.mode) return null;
    const { usesCamera } = getMode(args.mode);
    if (args.mode === 'cinema') return `${pick(L.mode.cinema)} ${L.cinemaTouch}`;
    const note = usesCamera && L.cameraNote[status.camera.state];
    return note ? `${L.mode[args.mode][0]} ${note}` : pick(L.mode[args.mode]);
  },
  'ui.hide': (_, { status }, pick) => {
    if (!status.ui.clean) return null;
    const line = pick(L.hidden);
    return both(`${line} Para volver, diga «muestra todo» o toque la pantalla.`, line);
  },
  'ui.show': (_, { status }, pick) => (status.ui.clean ? null : pick(L.shown)),
  'modes.show': (_, { status }) => (status.ui.modesOpen ? L.modesShown : null),
  'modes.hide': (_, { status }) => (status.ui.modesOpen ? null : L.modesHidden),
  'text.more': (_, { value }) => (value?.changed ? both(`Texto al ${percent(value.value)}.`, L.textMore) : L.textMax),
  'text.less': (_, { value }) => (value?.changed ? both(`Texto al ${percent(value.value)}.`, L.textLess) : L.textMin),
  'scale.more': (_, { value }) => (value?.changed ? both(`Interfaz al ${percent(value.value)}.`, L.scaleMore) : L.scaleMax),
  'scale.less': (_, { value }) => (value?.changed ? both(`Interfaz al ${percent(value.value)}.`, L.scaleLess) : L.scaleMin),
  'power.on': (_, { status }) => (status.power.save ? L.powerOn : null),
  'power.off': (_, { status }) => (status.power.save ? null : L.powerOff),
  'app.open': ({ args }, { status }) => (status.windows.open.includes(args.app) ? L.appOpen[args.app] : null),
  // Solo se afirma lo que consta: si la cámara no confirma la luz, se dice.
  'torch.on': (_, { value }) => (!value?.sure ? L.torchAsked : value.lensChanged ? L.torchLens : L.torchOn),
  'torch.off': () => L.torchOff,
  sum: ({ args }) => both(`${args.expression} = ${args.result}`, spokenResult(args.result) ?? L.reading),
  music: (_, { value }, pick) => ({ playing: () => both(`Suena ${value.title}.`, pick(L.music)), touch: () => L.musicTouch })[value?.outcome]?.() ?? null,
  'lyrics.on': (_, { value }) => (!value?.visible ? null : value.song ? L.lyrics.on : L.lyrics.waiting),
  'lyrics.off': (_, { value }) => (value?.visible === false ? L.lyrics.off : null),
  'lyrics.follow': ({ args }, { value }) => (value?.following ? both(`Busco la letra de ${args.query}. Di «empieza ahora» justo cuando entre la voz.`, L.lyrics.follow) : null),
  song: (_, { value }, pick) => ({ playing: () => both(`Suena ${value.title}.`, pick(L.music)), touch: () => L.media.touch, consent: () => L.onScreen, missing: () => both('No sé en qué vídeo está. En la ventana tiene cómo encontrarla.', L.onScreen) })[value?.outcome]?.() ?? null,
  'lyrics.sync': (_, { value }) => (value?.started ? L.lyrics.started : L.lyrics.synced),
  'lyrics.nudge': ({ args }) => L.lyrics[args.direction],
  'lyrics.color': () => L.lyrics.color,
  'youtube.play': (_, { value }) => ({ silent: L.media.silent, touch: L.media.touch, consent: L.onScreen })[value?.outcome] ?? L.youtubePlay,
  'youtube.search': (_, { value }) => ({ found: L.youtubeFound, key: L.youtubeKey, consent: L.onScreen })[value?.outcome] ?? null,
  'site.send': (_, { value }) => (value?.sent ? both('Enviado.', L.sent) : null),
  'site.scroll': () => both('', ''),
  'site.back': () => both('', ''),
  'site.search': () => L.youtubeFound,
  'photos.step': (_, { value }) => (value?.moved ? L.photo : L.photosEmpty),
  'ear.off': () => L.earOff,
  dictate: (_, { value }) => (value?.dictating ? L.dictate : null),
  'dictate.end': (_, { value }) => (value?.lines ? L.dictated : L.dictatedNothing),
  'note.undo': (_, { value }) => (value?.removed ? both(`Borrado: ${lower(value.removed)}`, L.noteUndone) : L.notesEmpty),
  'note.read': (_, { value }) => (value?.text ? both(value.text, L.reading) : L.notesEmpty),
  'game.start': (_, { status }) => (status.game ? L.game.start : null),
  'game.stop': (_, { status }) => (status.game ? null : L.game.stopped),
  media: ({ args }, { value }) => ({ silent: L.media.silent, touch: L.media.touch, empty: L.media.empty })[value?.outcome] ?? L.media[args.action],
  'app.close': ({ args }, { status }) => (status.windows.open.includes(args.app) ? null : L.appClosed[args.app]),
  'app.minimize': ({ args }, { status }) => (status.windows.minimized.includes(args.app) ? L.appMinimized : null),
  'windows.closeAll': (_, { status, value }) => (status.windows.open.length ? null : both(`He cerrado ${plural(value.closed, 'ventana', 'ventanas')}, señor.`, value.closed === 1 ? L.windowClosed : L.windowsClosed)),
  'windows.closeActive': (_, { value }) => L.appClosed[value.app] ?? L.windowClosed,
  'windows.minimize': ({ args }, { status, value }) => (status.windows.minimized.includes(args.app ?? value.app) ? L.appMinimized : null),
  'windows.minimizeAll': (_, { status }) => (status.windows.minimized.length === status.windows.open.length ? L.windowsMinimized : null),
  'windows.restore': (_, { status }) => (status.windows.minimized.length ? null : L.windowsRestored),
  'windows.larger': () => L.windowLarger,
  'windows.turn': (_, { value }) => both(value?.changed ? `Ventana en ${value.shape === 'tall' ? 'vertical' : 'horizontal'}.` : `Ya estaba en ${value?.shape === 'tall' ? 'vertical' : 'horizontal'}.`, L.turned[value?.shape] ?? L.windowMoved),
  'windows.smaller': () => L.windowSmaller,
  'windows.move': () => L.windowMoved,
  'windows.farther': () => L.windowFarther,
  'windows.closer': () => L.windowCloser,
  'windows.pin': () => L.windowPinned,
  'windows.unpin': () => L.windowUnpinned,
  'camera.off': (_, { status }) => (status.camera.state === 'off' ? L.cameraOff : null),
  'camera.on': (_, { status }) => (status.camera.state === 'live' ? L.cameraOk : null),
  lens: (_, { status }) => both(`Cambiado a ${status.camera.label ? lower(status.camera.label) : 'la otra cámara'}.`, L.lens),
  'zoom.in': (_, { status }) => both(`Zoom a ${String(status.zoom.view).replace('.', ',')}×.`, L.zoom),
  'zoom.out': (_, { status }) => both(`Zoom a ${String(status.zoom.view).replace('.', ',')}×.`, L.zoom),
  'settings.open': (_, { status }) => (status.ui.settingsOpen ? L.settingsOpen : null),
  'settings.close': (_, { status }) => (status.ui.settingsOpen ? null : L.settingsClosed),
  'analysis.on': (_, { status }) => (status.mode === 'stark' ? L.analysisOn : L.analysisElsewhere),
  'analysis.off': () => L.analysisOff,
  'hands.on': (_, { status }) => (status.hands.status === 'off' ? L.handsLater : L.handsOn),
  'hands.off': (_, { status }) => (status.hands.status === 'off' ? L.handsOff : null),
  'hands.one': () => L.oneHand,
  'hands.two': () => L.twoHands,
  calibrate: () => L.calibrate,
  note: ({ args }, { value }) => (value?.typed ? both(`Escrito: ${args.text}`, L.written) : value?.saved ? both(`Anotado: ${lower(args.text)}.`, L.noted) : null),
  'compass.on': (_, { status }) => {
    if (!status.ui.compass) return null;
    if (status.heading === null) return L.compassSearching;
    return both(`Mira usted al ${status.heading.name.toLowerCase()}, señor. ${status.heading.degrees}°.`, L.heading[status.heading.name]);
  },
  'compass.off': (_, { status }) => (status.ui.compass ? null : L.compassOff),
  view: ({ args }, { status }) => (Math.abs(status.zoom.view - args.factor) < 0.06 ? both(`Cámara a ${String(args.factor).replace('.', ',')}×, señor.`, L.view[args.factor] ?? L.zoom) : null),
  look: (_, { value }) => {
    if (value?.outcome === 'loading') return L.look.loading;
    if (value?.outcome === 'unknown') return L.look.unknown;
    if (!value?.id) return null;
    if (value.id === 'person') return L.objects.person;
    const shown = `${value.name}, ${value.percent} % seguro. ${value.fact}.`;
    return value.outcome === 'sure' ? both(shown, L.objects[value.id]) : both(`Quizá ${lower(value.name)}, ${value.percent} % seguro.`, L.look.maybe);
  },
  gather: () => L.gathered,
  home: (_, { status }) => (status.mode === 'spatial' ? L.home : null),
  exit: (_, { status, value }) => (value?.left ? (status.mode === 'spatial' ? L.home : null) : L.windowClosed),
  time: (_, { value }) => both(`Son las ${value.hour % 12 || 12}:${String(value.minute).padStart(2, '0')}, señor.`.replace('Son las 1:', 'Es la 1:'), spokenTime(value.hour, value.minute)),
  battery(_, { status }, pick) {
    if (status.battery) return both(`Batería al ${status.battery.percent} %${status.battery.charging ? ', cargando' : ''}, señor.`, batteryLine(status.battery, pick));
    return status.lowPower ? L.battery.saver : L.battery.unknown;
  },
  status: (_, { status }, pick) => describeStatus(status, pick),
};

/** De qué se puede hacer una ironía. Lo demás se confirma y ya. */
const WIT_TOPIC = {
  'app.open': ({ args }) => args.app, music: () => 'music', song: () => 'music', 'lyrics.on': () => 'cantani', note: () => 'noted', 'ui.hide': () => 'hidden', 'windows.closeAll': () => 'windowsClosed',
  mode: ({ args }) => args.mode, time: () => 'time', 'compass.on': () => 'heading', 'windows.move': () => 'windowMoved', 'windows.pin': () => 'windowPinned', 'torch.on': () => 'torch', 'windows.larger': () => 'windowLarger',
  'windows.restore': () => 'any', gather: () => 'any', 'text.more': () => 'any', home: () => 'any', 'settings.open': () => 'any',
};

const MODE_VERB = {
  mode: 'cambiar de modo', 'ui.hide': 'ocultar la interfaz', 'ui.show': 'mostrar la interfaz', 'modes.show': 'mostrar los modos',
  'power.on': 'activar el ahorro', 'power.off': 'quitar el ahorro', 'app.open': 'abrir esa ventana', 'app.close': 'cerrar esa ventana',
  'windows.closeAll': 'cerrar todas las ventanas', 'camera.off': 'detener la cámara', 'camera.on': 'encender la cámara', note: 'guardar la nota',
  'compass.on': 'mostrar la brújula', 'windows.move': 'mover la ventana', view: 'cambiar la cámara', home: 'ir a Inicio', exit: 'salir', 'game.start': 'empezar el juego', 'game.stop': 'parar el juego', music: 'poner música', song: 'poner esa canción', 'lyrics.on': 'poner la letra', 'lyrics.off': 'quitar la letra', 'lyrics.follow': 'buscar esa letra', 'youtube.search': 'buscar en YouTube', 'site.send': 'enviarlo', 'site.scroll': 'mover la página', 'site.back': 'volver atrás', 'site.search': 'buscar eso', dictate: 'abrir el dictado',
};

/** Solo cifras leídas en ese momento. Lo que no se ha medido no se menciona. */
export function describeStatus({ mode, camera, fps, hands, power, windows, battery = null }, pick = ([first]) => first) {
  const parts = [];
  const add = (speech, text = speech) => parts.push({ speech, text });
  if (camera.state === 'live') add(L.cameraOk, fps.video === null ? L.cameraOk : `Cámara operativa a ${Math.round(fps.video)} imágenes por segundo.`);
  else if (camera.state === 'error') add(L.cameraFailed);
  else if (camera.state === 'requesting') add(L.cameraStartingShort);
  else if (camera.state === 'interrupted') add(L.cameraRecovering);
  else add(L.cameraIsOff);
  if (hands.status === 'ready') add(L.handsReady, hands.hz === null ? L.handsReady : `Control gestual listo, con ${Math.round(hands.hz)} lecturas de mano por segundo.`);
  else if (hands.status === 'failed') add(L.handsNoStartShort);
  else if (hands.status === 'loading') add(L.handsLoading);
  else add(L.handsIsOff);
  if (L.inMode[mode]) add(L.inMode[mode]);
  if (windows.open.length) add('', `${plural(windows.open.length, 'ventana abierta', 'ventanas abiertas').replace(/^u/, 'U')}.`);
  if (battery) add(batteryLine(battery, pick), `Batería al ${battery.percent} %.`);
  if (power.save) add(L.savingOn);
  const head = camera.state === 'live' && hands.status === 'ready' ? pick(L.allFine) : L.nuances;
  const join = (key) => [head, ...parts.map((part) => part[key])].filter(Boolean).join(' ');
  return both(join('text'), join('speech'));
}

/** Respuestas que no ejecutan nada. */
function talk(intent, pick) {
  switch (intent.id) {
    case 'hello': return pick(L.hello);
    case 'how': return pick(L.howAreYou);
    case 'who': return L.who;
    case 'joke': return pick(L.jokes);
    case 'thanks': return pick(L.thanks);
    case 'praise': return pick(L.praise);
    case 'scolded': return pick(L.scolded);
    case 'help': return both(`Pruebe con: ${list(EXAMPLES.slice(0, 6).map((example) => `«${lower(example)}»`))}.`, L.help);
    case 'negated': return pick(L.negated);
    case 'forbidden': return L.forbidden;
    case 'pending': return L.pending;
    case 'phoneOnly': return both('Eso solo va en la app de iPhone, señor.', L.onScreen);
    case 'bye': return pick(L.bye);
    case 'cancel': return pick(L.cancel);
    default: return '';
  }
}

const speechOf = (reply) => (typeof reply === 'string' ? reply : reply.speech);
const textOf = (reply) => (typeof reply === 'string' ? reply : reply.text);
const answer = (replies, extra = {}) => ({ text: replies.map(textOf).filter(Boolean).join(' '), speech: replies.map(speechOf).filter(Boolean).join(' '), ...extra });

export function createCommandProvider({ pick = createSaid(), wit = createWit({ pick }) } = {}) {
  return {
    id: 'ordenes',
    name: 'Órdenes locales',
    local: true,

    async complete({ messages }) {
      const at = messages.findLastIndex((message) => message.role === 'user');
      const { intents } = parseCommand(messages[at].content);
      const results = messages.slice(at + 1).filter((message) => message.role === 'tool');

      if (!intents.length) return answer([pick(L.notUnderstood)], { understood: false });
      const actions = intents.filter((intent) => intent.tool);
      if (!actions.length) return answer([talk(intents[0], pick)], { end: ['bye', 'cancel', 'thanks'].includes(intents[0].id) });

      if (!results.length) {
        const calls = actions.map((intent, i) => ({ id: String(i), name: intent.tool, args: intent.args }));
        return {
          text: actions.map((intent) => settle(ANNOUNCE[intent.id]?.(intent), pick)).filter(Boolean).join(' '),
          toolCalls: [...calls, { id: 'estado', name: 'system.status', args: {} }],
        };
      }

      const status = results.find((message) => message.callId === 'estado').content;
      let fine = true;
      const lines = actions.map((intent, i) => {
        const { content } = results.find((message) => message.callId === String(i));
        const problem = (reply) => {
          fine = false;
          return reply;
        };
        if (!content.ok) {
          const sorry = pick(L.failed);
          return problem(both(`${sorry} ${content.message}.`.replace(/\.\.$/, '.'), `${sorry} ${L.onScreen}`));
        }
        if (!status.ok) return problem(L.unreadable);
        const confirmed = settle(CONFIRM[intent.id]?.(intent, { value: content.value, status: status.value }, pick), pick);
        return confirmed ?? problem(both(`${L.unverified} No he podido ${MODE_VERB[intent.id] ?? 'completarla'}.`, L.unverified));
      });
      // Con algo que ha fallado o a medias no hay bromas.
      const smooth = fine && !(actions.at(-1).id === 'mode' && getMode(actions.at(-1).args.mode).usesCamera && status.value.camera.state !== 'live');
      const topic = smooth && status.value.camera.state !== 'error' ? WIT_TOPIC[actions.at(-1).id]?.(actions.at(-1)) : null;
      if (topic) lines.push(wit(topic));
      return answer(lines);
    },
  };
}
