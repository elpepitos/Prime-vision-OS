import { BRAND } from '../../config/brand.js';
import { getApp } from '../../config/apps.js';
import { channelNamed } from '../../apps/media/channels.js';
import { genreNamed } from '../../apps/music/stations.js';
import { arithmetic } from './arithmetic.js';
import { normalize, sameWord, splitWake } from './text.js';

/**
 * De una frase a una intención.
 *
 * No es inteligencia artificial general ni pretende serlo: es una gramática. Busca
 * qué se pide (verbo) y sobre qué (objeto), con sinónimos y tolerancia a errores
 * del dictado. Si no le cuadra, devuelve null: es mejor preguntar que hacer otra
 * cosa. Una IA futura ocupará el mismo hueco (contrato `provider`) y elegirá
 * entre las mismas herramientas.
 */

/** Verbos por familia. El orden resuelve los empates. */
const VERBS = {
  off: ['desactiva', 'desactivar', 'desactive', 'apaga', 'apagar', 'apague', 'apagame', 'deten', 'detener', 'detenga', 'detente', 'para', 'parar', 'pare', 'corta', 'cortar', 'desconecta', 'deshabilita', 'suspende', 'termina', 'terminar', 'sal', 'salir', 'salga'],
  on: ['activa', 'activar', 'active', 'activame', 'enciende', 'encender', 'encienda', 'enciendeme', 'prende', 'prender', 'prenda', 'prendeme', 'prendela', 'enciendela', 'inicia', 'iniciar', 'inicie', 'arranca', 'conecta', 'habilita', 'usa', 'usar', 'use', 'utiliza'],
  close: ['cierra', 'cerrar', 'cierre', 'cierrame'],
  hide: ['oculta', 'ocultar', 'oculte', 'ocultame', 'esconde', 'esconder', 'esconda', 'quita', 'quitar', 'quite', 'quitame', 'elimina', 'limpia', 'despeja', 'retira'],
  minimize: ['minimiza', 'minimizar', 'minimice'],
  restore: ['restaura', 'restaurar', 'restaure', 'recupera', 'recuperar', 'recupere', 'devuelve', 'maximiza'],
  open: ['abre', 'abrir', 'abra', 'abreme', 'muestra', 'mostrar', 'muestre', 'muestrame', 'ensena', 'enseña', 'enseñame', 'enseñar', 'enseñe', 'pon', 'poner', 'ponga', 'ponme', 'cambia', 'cambiar', 'cambie', 'cambiame', 'pasa', 'pasar', 'pase', 'pasame', 've', 've a', 'vamos', 'vuelve', 'volver', 'entra', 'entrar', 'quiero', 'quisiera', 'necesito', 'dame', 'lanza', 'ver', 'deja', 'visualiza', 'carga', 'reproduce'],
  more: ['amplia', 'ampliar', 'amplie', 'aumenta', 'aumentar', 'aumente', 'agranda', 'agrandar', 'agrande', 'sube', 'subir', 'suba', 'acerca', 'acercar', 'acerque', 'mas grande', 'mas grandes', 'mas cerca', 'mayor'],
  less: ['reduce', 'reducir', 'reduzca', 'disminuye', 'disminuir', 'baja', 'bajar', 'baje', 'achica', 'encoge', 'aleja', 'alejar', 'aleje', 'mas pequeño', 'mas pequeña', 'mas pequeños', 'mas pequeñas', 'mas chico', 'mas chica', 'mas lejos', 'menor'],
  erase: ['borra', 'borrar', 'borre', 'borrame', 'formatea', 'resetea', 'restablece', 'destruye'],
  calibrate: ['calibra', 'calibrar', 'calibre', 'calibracion', 'recalibra', 'ajusta'],
};

/** Objetos. Las frases largas se buscan antes que las cortas. */
const OBJECTS = {
  stark: ['stark', 'estark', 'star', 'estar', 'starc', 'start', 'stars', 'stack', 'estarc', 'tony', 'analisis', 'modo analisis', 'modo de analisis'],
  reality: ['reality', 'realiti', 'realidad', 'reality show', 'rialiti', 'riality', 'camara normal'],
  spatial: ['spatial', 'espacial', 'spacial', 'especial', 'espeisial', 'speshal', 'escritorio', 'spatia'],
  cinema: ['cinema', 'cine', 'sinema', 'cinemas', 'cinematografico', 'pelicula', 'peliculas'],
  immersive: ['immersive', 'inmersivo', 'inmersive', 'inmersiva', 'imersivo', 'inmersion', 'entorno virtual', 'mundo virtual', 'realidad virtual'],
  modes: ['modos', 'lista de modos', 'menu', 'menu de modos', 'selector', 'opciones'],
  interface: ['interfaz', 'interface', 'interfas', 'pantalla limpia', 'modo limpio', 'pantalla', 'todo', 'hud'],
  buttons: ['botones', 'iconos', 'controles'],
  text: ['texto', 'textos', 'letra', 'letras', 'tamaño del texto', 'tamaño de la letra', 'fuente'],
  power: ['ahorro', 'ahorro de energia', 'ahorro de bateria', 'modo ahorro', 'bajo consumo', 'energia', 'bateria'],
  calculator: ['calculadora', 'calculador', 'calculadoras'],
  notes: ['notas', 'nota', 'bloc de notas', 'libreta', 'apuntes'],
  systemApp: ['ventana de sistema', 'panel de sistema', 'panel del sistema', 'app de sistema', 'aplicacion de sistema', 'monitor'],
  allWindows: ['todas las ventanas', 'todas las pestañas', 'todos los paneles', 'todas las aplicaciones', 'todas las apps', 'todas', 'todas las ventana'],
  window: ['ventana', 'ventanas', 'pestaña', 'pestañas', 'panel', 'paneles', 'aplicacion', 'aplicaciones', 'apps', 'app'],
  systems: ['sistemas', 'sistema', 'estado', 'diagnostico', 'informe', 'reporte', 'status'],
  camera: ['camara', 'camaras', 'camera'],
  lens: ['lente', 'lentes', 'objetivo', 'de camara', 'otra camara'],
  image: ['imagen', 'zoom', 'vista'],
  analysis: ['analisis de imagen', 'lecturas de imagen', 'mediciones'],
  hands: ['mano', 'manos', 'gestos', 'control gestual', 'control con la mano', 'control por gestos', 'control de manos', 'seguimiento de manos'],
  twoHands: ['dos manos', 'ambas manos', 'las dos manos', '2 manos'],
  oneHand: ['una mano', 'una sola mano', 'sola mano', '1 mano'],
  pinch: ['pinza', 'pinzas', 'pellizco'],
  settings: ['ajustes', 'ajuste', 'configuracion', 'preferencias'],
  data: ['datos', 'mis datos', 'todos mis datos', 'informacion', 'todos los datos'],
  time: ['hora', 'que hora es', 'que hora'],
  youtube: ['youtube', 'you tube', 'yutub', 'yutu', 'youtub'],
  tiktok: ['tiktok', 'tik tok', 'tictoc', 'tic toc', 'tictac'],
  spotify: ['spotify', 'espotify', 'spoti', 'spot', 'espotifai', 'spotifai'],
  photos: ['galeria', 'fotos', 'mis fotos', 'fototeca', 'carrete'],
  browser: ['navegador', 'internet', 'google', 'safari'],
  whatsapp: ['whatsapp', 'whats app', 'whatsap', 'wasap', 'guasap', 'watsap', 'wassap', 'wasapp', 'guatsap', 'wasa', 'guasa', 'wassa', 'wuasa', 'uasa', 'wasap', 'guasapp'],
  discord: ['discord', 'discor', 'diskord', 'disco rd'],
  instagram: ['instagram', 'insta', 'istagram', 'instagran'],
  cantani: ['cantani', 'cantanni', 'can tani', 'kantani', 'cantany', 'cantan y', 'cantania', 'letras flotantes'],
  music: ['musica', 'cancion', 'canciones', 'radio', 'emisora', 'emisoras'],
  translator: ['traductor', 'traduccion'],
  scanner: ['escaner'],
  torch: ['linterna', 'flash', 'flas', 'lampara', 'foco', 'antorcha', 'luz', 'luces', 'linterna del telefono'],
  game: ['juego', 'jueguito', 'juegos', 'estela', 'entrenamiento', 'partida'],
  compass: ['brujula', 'el norte', 'rumbo'],
  home: ['inicio', 'pantalla de inicio', 'el inicio', 'menu principal', 'mis aplicaciones', 'home'],
};

/** Alias que también son palabras corrientes: solo valen si no sobra nada en la frase. */
const COMMON = new Set(['estar', 'star', 'start', 'stars', 'stack', 'especial', 'tony', 'todo', 'todas', 'vista', 'estado', 'opciones', 'informacion']);

const FILLER = new Set(('a al el la los las lo un una unos unas de del en con por para que y mi mis tu tus su me te se le es esta este esto eso ese '
  + 'favor ahora ya entonces pues bueno modo oye hey ok vale señor puedes puede podrias podria quiero quisiera necesito gustaria hacer haz '
  + 'activo activado encendido apagado mas muy bien aqui ahi otra otro vez nuevo solo sola usted por favor gracias inmediatamente rapido').split(' '));

const compile = (table) =>
  Object.entries(table)
    .flatMap(([key, phrases]) => phrases.map((phrase) => ({ key, words: normalize(phrase).split(' ') })))
    .sort((a, b) => b.words.length - a.words.length);
const VERB_LIST = compile(VERBS);
const OBJECT_LIST = compile(OBJECTS);

/** Busca frases del diccionario y marca qué palabras quedan explicadas. */
function find(words, list, used) {
  const found = [];
  for (const exact of [true, false]) {
    for (const { key, words: phrase } of list) {
      for (let i = 0; i + phrase.length <= words.length; i += 1) {
        const free = phrase.every((_, n) => !used.has(i + n));
        const match = free && phrase.every((word, n) => (exact ? words[i + n] === word : sameWord(words[i + n], word)));
        if (!match) continue;
        phrase.forEach((_, n) => used.add(i + n));
        found.push({ key, at: i, common: phrase.length === 1 && COMMON.has(phrase[0]) });
      }
    }
  }
  return found.sort((a, b) => a.at - b.at);
}

const MODES = ['stark', 'reality', 'spatial', 'cinema', 'immersive'];
/** Lo que se pide a menudo y no existe: se dice, en vez de no entenderlo. */
const MISSING = ['translator', 'scanner'];
const APPS = { calculator: 'calculator', notes: 'notes', systemApp: 'system', youtube: 'youtube', tiktok: 'tiktok', spotify: 'spotify', cantani: 'cantani', photos: 'photos', whatsapp: 'whatsapp', discord: 'discord', instagram: 'instagram', browser: 'web' };

const act = (id, tool, args = {}, extra = {}) => ({ id, tool, args, ...extra });
const say = (id, extra = {}) => ({ id, tool: null, args: {}, ...extra });

/** «0,5» según cómo lo escriba el dictado: 0.5, .5, 05, punto cinco, cero coma cinco, 0.5x… */
const HALF = /(?:^| )(?:0 ?5|cero (?:punto |coma |con )?(?:5|cinco)|0 (?:punto|coma) (?:5|cinco)|(?:punto|coma) (?:5|cinco)|(?:un )?medio(?: aumento)?|un 5|(?:la )?(?:ultra )?gran angular|ultra ?(?:wide|ancha|angular)?|vista (?:amplia|ancha)|mas (?:amplio|amplia|ancho|ancha|abierto|abierta|angular))(?: ?x| por| equis)?(?= |$)/;
const ONE = /(?:^| )(?:1|uno|una|normal|principal)(?: ?x| por| equis)?(?= |$)/;
const TWO = /(?:^| )(?:2|dos)(?: ?x| por| equis)?(?= |$)/;
const MORE = { 3: 3, tres: 3, 4: 4, cuatro: 4, 5: 5, cinco: 5, 6: 6, seis: 6 };
/** Lo que puede acompañar a un aumento sin cambiar lo que se pide. */
const VIEW_WORDS = new Set(('a al en el la las lo de con por para que y me mi un una este esta sea quede quiero quisiera necesito puedes podrias favor ahora siempre otra vez '
  + 'pon ponla ponlo ponme ponmela poner ponga cambia cambiala cambiar cambie pasa pasala pasar usa usar activa activar deja dejala dejalo vuelve volver mete abre haz has baja bajala sube regresa '
  + 'camara camaras camera lente zoom vista aumento aumentos trasera imagen modo punto').split(' '));
const VIEW_NOUN = /(?:^| )(?:camara|camaras|camera|lente|zoom|vista|aumento|aumentos)(?= |$)/;

/** «Pon la cámara en 0.5», dicho de cualquier manera. */
function parseView(clean) {
  const read = (pattern, factor, needsNoun) => {
    if (!pattern.test(clean) || (needsNoun && !VIEW_NOUN.test(clean) && !/(?:^| )[12] ?x$/.test(clean))) return null;
    const rest = clean.replace(pattern, ' ').split(' ').filter(Boolean);
    return rest.every((word) => VIEW_WORDS.has(word)) ? act('view', 'camera.set_view', { factor }) : null;
  };
  // «Zoom a cuatro». Hace falta nombrar el zoom: «a las cuatro» es otra cosa.
  const big = clean.match(/(?:^| )(?:zoom|aumentos?|camara)(?: (?:a|de|en|por|al))? (3|tres|4|cuatro|5|cinco|6|seis)(?: ?x| por| equis| aumentos)?$/);
  if (big && clean.slice(0, big.index).split(' ').filter(Boolean).every((word) => VIEW_WORDS.has(word))) return act('view', 'camera.set_view', { factor: MORE[big[1]] });
  return read(HALF, 0.5, false) ?? read(TWO, 2, true) ?? read(ONE, 1, true);
}

const LYRIC_COLORS = [[/^blanc/, 'white'], [/^azul/, 'blue'], [/^ros/, 'pink'], [/^verde/, 'green'], [/./, 'amber']];
/** «Marea alta de Los Inventados»: el último «de» separa la canción de quien la canta. */
function songNamed(text) {
  const clean = text.replace(/^(?:la )?cancion (?:de )?/, '');
  const [, title, artist] = /^(.+) de (.+)$/.exec(clean) ?? [null, clean, ''];
  return artist ? `${artist} - ${title}` : title;
}

/** Frases enteras que no son órdenes de verbo y objeto. */
const PHRASES = [
  // Dentro de una web abierta: WhatsApp, Discord, Internet…
  [/^(?:envia|enviar|envialo|enviala|enviaselo|mandalo|mandala|mandaselo|dale a enviar|(?:envia|manda) (?:el |ese |este )?mensaje)$/, () => act('site.send', 'site.send')],
  [/^(?:pagina (?:anterior|atras)|(?:vuelve|regresa) a la pagina anterior)$/, () => act('site.back', 'site.back')],
  [/^(?:baja|sigue bajando|desliza|desliza hacia abajo|baja (?:un poco|mas|la pagina|la pantalla)|mas abajo en la pagina)$/, () => act('site.scroll', 'site.scroll', { by: 0.7 })],
  [/^(?:sube|sigue subiendo|desliza hacia arriba|sube (?:un poco|mas|la pagina|la pantalla)|mas arriba en la pagina)$/, () => act('site.scroll', 'site.scroll', { by: -0.7 })],
  [/^(?:busca|buscame|buscar) (.+) en (?:internet|google|la web|el navegador)$/, ([, text]) => act('site.search', 'site.search', { site: 'web', query: text })],
  [/^(?:busca|buscame|buscar) (.+) en (?:tiktok|tik tok|tictoc)$/, ([, text]) => act('site.search', 'site.search', { site: 'tiktok', query: text })],
  // Todo fuera: ventanas, controles y letreros. El dictado se come letras a menudo.
  [/^(?:(?:oculta|ocultar|oculte|ocultas|oculto|ocultalo|ocultame|ocultemos|culta|esconde|esconder|esconda|escondelo|quita|quitar|quite|quitalo|quitame|desaparece|desaparecer|limpia|limpiar|despeja|despejar|retira|saca) (?:me )?(?:lo )?(?:todo|todos|toda|todas las cosas|todo eso|todo esto|la pantalla|toda la pantalla|todo de la pantalla|todo lo (?:que hay|demas|de la pantalla))|pantalla limpia|fuera todo|todo fuera|que no se vea nada)$/, () => act('ui.hide', 'ui.set_visible', { visible: false })],
  [/^(?:(?:muestra|mostrar|muestrame|muestre|ensename|enseña|enseñame|devuelve|devuelveme|trae|regresa|vuelve a mostrar|vuelve a poner|pon|aparece) (?:lo )?(?:todo|todos)(?: otra vez| de nuevo)?|aparece|vuelve a aparecer|que vuelva todo|todo de vuelta)$/, () => act('ui.show', 'ui.set_visible', { visible: true })],
  [/^(?:(?:mueve|mover|mueva|muevela|muevelo|mueve la|mueve la la|pon|ponla|pasa|pasala|lleva|llevala|corre|correla|desplaza|sube|subela|baja|bajala)(?: (?:la|esta|esa) (?:ventana|nota|calculadora)| las notas)? )?(?:un poco |mas )*(?:a la |hacia la |para la |a mano |hacia |para )?(izquierda|derecha|arriba|abajo)(?: un poco)?$/, (match) => act('windows.move', 'windows.move', { direction: { izquierda: 'left', derecha: 'right', arriba: 'up', abajo: 'down' }[match[1]] })],
  [/^(?:hazla|hazlo|ponla|ponlo|haz la ventana|pon la ventana|la ventana|la quiero|quiero la ventana)? ?(?:un poco |mucho )?mas (?:grande|grandes)$/, () => act('windows.larger', 'windows.scale', { factor: 1.25 })],
  [/^(?:pon|ponla|ponlo|ponme|poner|gira|girala|giralo|cambia|cambiala|cambialo|voltea|volteala|hazla|quiero|la quiero)?(?: (?:la|el|esta|esa) (?:ventana|pestaña|pantalla|app|aplicacion|pagina))?(?: ?a | ?en | ?de )?(?: ?modo | ?formato )? ?(?:vertical|pie)$/, () => act('windows.turn', 'windows.turn', { shape: 'tall' })],
  [/^(?:pon|ponla|ponlo|ponme|poner|gira|girala|giralo|cambia|cambiala|cambialo|voltea|volteala|hazla|quiero|la quiero)?(?: (?:la|el|esta|esa) (?:ventana|pestaña|pantalla|app|aplicacion|pagina))?(?: ?a | ?en )?(?: ?modo | ?formato )? ?(?:horizontal|apaisada|apaisado)$/, () => act('windows.turn', 'windows.turn', { shape: 'wide' })],
  [/^(?:gira|girala|voltea|volteala)(?: (?:la|esta|esa) (?:ventana|pestaña))?$/, () => act('windows.turn', 'windows.turn')],
  [/^(?:hazla|hazlo|ponla|ponlo|haz la ventana|pon la ventana|la ventana|la quiero|quiero la ventana)? ?(?:un poco |mucho )?mas (?:pequeña|pequeñas|pequeño|chica|chiquita|chico)$/, () => act('windows.smaller', 'windows.scale', { factor: 0.8 })],
  // Lejos y cerca, sin decir qué: la ventana que se está usando.
  [/^(?:(?:alejala|alejalo|aleja|alejar|manda|mandala|llevala|ponla|muevela|empuja|empujala) ?)?(?:(?:la|esta|esa) (?:ventana|pestaña|nota|calculadora) ?)?(?:un poco |mucho )?(?:mas lejos|lejos|al fondo|hacia (?:atras|el fondo)|para atras|aleja la|alejala|alejalo)(?: un poco| mas)?$|^(?:aleja|alejar|alejala|alejalo|empuja|empujala)(?: (?:la|esta|esa) (?:ventana|pestaña|nota|calculadora))?(?: un poco| mas)?$/, () => act('windows.farther', 'windows.distance', { direction: 'farther' })],
  [/^(?:(?:acercala|acercalo|acerca|acercar|trae|traela|ponla|muevela) ?)?(?:(?:la|esta|esa) (?:ventana|pestaña|nota|calculadora) ?)?(?:un poco |mucho )?(?:mas cerca|cerca|hacia (?:mi|delante|adelante)|para (?:aca|adelante))(?: un poco| mas)?$|^(?:acerca|acercar|acerca la|acercala|acercalo|traela)(?: (?:la|esta|esa) (?:ventana|pestaña|nota|calculadora))?(?: un poco| mas)?$/, () => act('windows.closer', 'windows.distance', { direction: 'closer' })],
  [/^(?:(?:fija|fijar|fijala|fijalo|fijame|clava|clavala|ancla|anclala|pega|pegala|deja|dejala|dejalo|dejame|cuelga|cuelgala|guarda|bloquea|bloqueala)(?: (?:la|esta|esa|las) (?:ventana|ventanas|pestaña|nota|notas|calculadora|youtube|tiktok))?(?: (?:aqui|ahi|alli|alla|en (?:ese|este|su) (?:sitio|lugar)|quieta|fija|donde esta|en la pared|ahi quieta|ahi fija))?|(?:que )?(?:se quede|quedate|que no se mueva)(?: ahi| aqui| quieta)?)$/, (match) => (/^(?:deja|dejala|dejalo|dejame|guarda|pega)$/.test(match[0]) ? null : act('windows.pin', 'windows.pin', { pinned: true }))],
  [/^(?:suelta|soltar|suelta la|sueltala|sueltalo|desfija|desfijala|desancla|desanclala|despega|despegala|descuelga|descuelgala|desbloquea|desbloqueala|libera|liberala)(?: (?:la|esta|esa|las) (?:ventana|ventanas|pestaña|nota|notas|calculadora))?$/, () => act('windows.unpin', 'windows.pin', { pinned: false })],
  [/^(?:(?:quiero |vamos a |ponme a |a )?jugar|juguemos|juega|otra partida|una partida|entrename)(?: (?:un poco|algo|a algo|al juego|a estela))?$/, () => act('game.start', 'game.start')],
  [/^(?:sal|salir|al|fuera|termina|para|deja)(?: del?| el)? (?:juego|la partida|partida|jugar)$/, () => act('game.stop', 'game.stop')],
  // Salir, dicho de cualquier manera. Es lo que se pide con prisa: no se puede exigir la frase exacta.
  [/^(?:(?:quiero |ya )?(?:sal|salir|salga|salte|salirme|salgamos|sacame|sacanos)(?: ya| ahora)?(?: de (?:aqui|ahi|esto|eso|este modo|ese modo))?|(?:vuelve|volver|vuelveme|regresa|regresar|regresame|vamonos|atras|para atras|ve atras)(?: (?:atras|a la normalidad|a lo normal|al principio|como antes))?|modo normal|(?:pon |ponlo )?(?:todo )?normal|(?:(?:quita|quitame|apaga|desactiva|termina)(?:lo)?|cierra(?:lo|la)?)(?: ya)?(?: (?:el|ese|este|la|esa|esta) (?:visor|casco|traje|mascara|vista|hud))?|(?:quita|apaga|desactiva) (?:el )?(?:visor|casco|traje|hud))$/, (match) => (/^(?:quita|apaga|cierra|termina|desactiva|quitame)$/.test(match[0]) ? null : act('exit', 'mode.exit'))],
  // «El modo está», «el modo tar»: el nombre se entiende mal casi siempre, pero salir es salir.
  [/^(?:desactiva|desactivar|desactivame|quita|quitar|quitame|apaga|apagar|cierra|cerrar|termina|terminar|cancela|sal|salir|salte|sacame|para|detén|deten)(?: (?:de|del|el|la|ese|este|al))* modo(?: (?:es |de |el )?[a-z]{2,9})?$/, (match) => (/ahorro|limpio|dictado|energia|consumo/.test(match[0]) ? null : act('exit', 'mode.exit'))],
  // Cuando pide que deje de oírle, de verdad deja.
  [/^(?:deja de (?:escuchar|escucharme|oirme|oir)|no (?:me )?escuches(?: mas)?|(?:apaga|cierra|corta|desactiva|silencia) (?:el |tu )?(?:microfono|oido|oidos)|duerme|duermete|a dormir)$/, () => act('ear.off', 'voice.close')],
  // Dictado: a partir de ahí, todo lo que se diga va a la nota.
  [/^(?:(?:toma|haz|escribe|crea|empieza|quiero(?: hacer| tomar| escribir| dictar)?|dicta|dictar|voy a dictar|añade|agrega|graba)(?:me)? (?:una |la |otra )?(?:nota|notas|nueva nota|nota nueva|apunte)|(?:una )?nueva nota|nota nueva|toma nota|toma apuntes|dictado|anota|apunta|escribe|empieza a (?:anotar|escribir|dictar)|quiero (?:dictar|anotar)|modo dictado|dictar)$/, () => act('dictate', 'notes.dictate', { on: true })],
  [/^(?:fin|termina|acaba|guarda|para|deja|listo)(?: (?:de|la|el|con|ya))* (?:nota|notas|dictado|dictar|anotar|escribir)$|^fin$/, () => act('dictate.end', 'notes.dictate', { on: false })],
  [/^(?:borra|borrar|quita|elimina)(?: (?:lo|la))? (?:ultim[oa](?: (?:linea|nota|frase|cosa|que (?:dije|anote|anotaste)))?|eso(?: ultimo)?)(?: de las notas)?$/, () => act('note.undo', 'notes.undo')],
  [/^(?:lee|leer|leeme|lea|dime|que dicen|que hay en|repasa|repite)(?: (?:las|mis|la|en))* (?:notas|nota|apuntes)$/, () => act('note.read', 'notes.read')],
  [/^(?:siguiente|otra|cambia (?:de|la)|pasa (?:de|la)|proxima)(?: la)? (?:emisora|radio|cancion|musica)$/, () => act('media', 'media.control', { action: 'next' })],
  [/^(?:(?:la )?(?:emisora|cancion|radio) anterior)$/, () => act('media', 'media.control', { action: 'previous' })],
  [/^(?:para|quita|apaga|corta|deten|pausa|calla)(?:me)? (?:la |esa )?(?:musica|radio|cancion|emisora)$/, () => act('media', 'media.control', { action: 'pause' })],
  [/^(?:siguiente|otra|pasa (?:de|la)|proxima)(?: la)? foto$/, () => act('photos.step', 'photos.step', { direction: 'next' })],
  [/^(?:(?:la )?foto anterior|vuelve a la (?:foto )?anterior)$/, () => act('photos.step', 'photos.step', { direction: 'previous' })],
  // Letras de canciones. Van antes que «letra» como tamaño del texto.
  [/^(?:(?:pon|ponme|poner|muestra|muestrame|enseña|enseñame|activa|enciende|prende|quiero(?: ver)?|saca|sacame)(?: (?:la|las|una))? letras?(?: (?:de (?:la|esta|esa) cancion|flotantes?|en el aire|de lo que suena|de cantani|aqui))?|(?:letras?|cantani) (?:flotantes?|en el aire)|(?:activa|enciende|prende) cantani)$/, () => act('lyrics.on', 'lyrics.set', { visible: true })],
  [/^(?:quita|quitame|oculta|esconde|apaga|desactiva|cierra|fuera|para|saca)(?: (?:la|las))? letras?(?: (?:de (?:la|esta|esa) cancion|flotantes?|en el aire|de cantani|de ahi|de aqui))?$|^(?:apaga|desactiva|quita) cantani$/, () => act('lyrics.off', 'lyrics.set', { visible: false })],
  [/^(?:empieza (?:ahora|ya)|ahora empieza|ya empieza|ya empezo|(?:la )?letra (?:empieza )?(?:ahora|ya)|sincroniza(?:la| la letra)?)$/, () => act('lyrics.sync', 'lyrics.sync')],
  [/^(?:adelanta(?:me|le)? (?:un poco )?la letra(?: un poco| mas)?|la letra (?:va|esta|viene|sale)(?: (?:un poco|muy))? (?:atrasada|tarde|lenta|retrasada))$/, () => act('lyrics.nudge', 'lyrics.nudge', { direction: 'sooner' })],
  [/^(?:(?:atrasa|retrasa)(?:me|le)? (?:un poco )?la letra(?: un poco| mas)?|la letra (?:va|esta|viene|sale)(?: (?:un poco|muy))? (?:adelantada|pronto|rapida|temprano))$/, () => act('lyrics.nudge', 'lyrics.nudge', { direction: 'later' })],
  [/^(?:pon(?:me)? |quiero |cambia )?(?:la |las )?letras? (?:en |de (?:color )?|a |color )(blanc[oa]|azul|ros[ao]|rosad[oa]|verde|ambar|amarill[oa]|naranja)$/, (match) => act('lyrics.color', 'lyrics.color', { color: LYRIC_COLORS.find(([pattern]) => pattern.test(match[1]))[1] })],
  [/^(?:pon|ponme|busca|buscame|muestra|muestrame|enseñame|quiero)(?: (?:la|las))? letras? de (.+)$/, (match) => act('lyrics.follow', 'lyrics.follow', { query: songNamed(match[1]) })],
  // Vídeo en marcha. Van enteras para no confundir «para» o «sonido» con otra cosa.
  [/^(?:pausa|pausar|pausalo|ponlo en pausa|pon pausa|para el video|deten el video|detener el video|pausa el video|congela el video)$/, () => act('media', 'media.control', { action: 'pause' })],
  [/^(?:reproduce|reproducir|reproducelo|dale play|play|dale|continua|continuar|sigue|reanuda|reanudalo|quita la pausa|pon el video|reproduce el video|sigue el video|continua el video)$/, () => act('media', 'media.control', { action: 'play' })],
  [/^(?:siguiente|el siguiente|siguiente video|pasa el video|pasalo|otro video|proximo|proximo video|pasa al siguiente(?: video)?|salta(?:lo)?|cambia (?:de|el) video)$/, () => act('media', 'media.control', { action: 'next' })],
  [/^(?:anterior|el anterior|video anterior|el video anterior|vuelve al anterior|regresa el video)$/, () => act('media', 'media.control', { action: 'previous' })],
  [/^(?:silencia(?:lo)?(?: el video)?|sin sonido|quita(?:le)? el (?:sonido|volumen|audio)(?: al video)?|mutea(?:lo)?|mute)$/, () => act('media', 'media.control', { action: 'mute' })],
  [/^(?:con sonido|pon(?:le)? (?:el )?(?:sonido|volumen|audio)(?: al video)?|activa el (?:sonido|audio)|desmutea(?:lo)?|devuelve el sonido)$/, () => act('media', 'media.control', { action: 'unmute' })],
  [/^(?:adelanta|adelantar|adelantalo|adelanta el video|avanza|avanza el video)(?: un poco| (?:10|diez|15|quince|30|treinta) segundos)?$/, () => act('media', 'media.control', { action: 'forward' })],
  [/^(?:atrasa|atrasar|atrasalo|atrasa el video|retrocede|retrocede el video|rebobina|regresa)(?: un poco| (?:10|diez|15|quince|30|treinta) segundos)$|^(?:atrasa|atrasalo|atrasa el video|retrocede|retrocede el video|rebobina)$/, () => act('media', 'media.control', { action: 'back' })],
  [/^(?:hacia donde|a donde|donde) (?:miro|estoy mirando|esta el norte|queda el norte|apunto)$/, () => act('compass.on', 'ui.set_compass', { visible: true })],
  [/^(?:centra|recentra|reune|junta|alinea|ordena|trae)(?:me)?(?: aqui| delante)?(?: (?:las |mis )?(?:ventanas|paneles|todo))?(?: aqui| delante)?$/, () => act('gather', 'space.recenter')],
  [/^(?:(?:dime )?(?:cuanta|cuanto|que|como (?:esta|va|anda|tengo)|a cuanto (?:esta|tengo)|en cuanto (?:esta|tengo)|dime|revisa|nivel de)(?: (?:hay de|tengo de|queda de|me queda de|le queda a|nivel de|de|la|el|mi|hay|tengo|queda|tiene el))*) (?:bateria|carga|bateria (?:me queda|queda|tengo|hay|tiene(?: el telefono)?)|carga (?:me queda|queda|tengo|tiene el telefono)|telefono de bateria)(?: del telefono)?$/, () => act('battery', 'system.battery')],
  [/^bateria$/, () => act('battery', 'system.battery')],
  [/^(?:(?:haz|hazme|hazle|pon|ponle|dame|dale|mete|metele|aplica|activa|mas)(?: (?:un|un poco de|el|mas))? )?zoom(?: (?:ahi|aqui|a eso|a esto|mas|un poco(?: mas)?|adentro))?$|^acerca(?:te|rte|rme)(?: (?:mas|un poco(?: mas)?|ahi|a eso|a esto))?$|^mas cerca$/, () => act('zoom.in', 'camera.zoom_step', { direction: 'in' })],
  [/^menos zoom$|^(?:baja|reduce|bajale)(?: (?:el|al))? zoom$|^aleja(?:te|rte|rme)(?: (?:mas|un poco(?: mas)?))?$|^zoom (?:atras|afuera)$/, () => act('zoom.out', 'camera.zoom_step', { direction: 'out' })],
  [/^(?:quita|quitale|quitar|elimina|cancela|resetea|deshaz)(?: el)? zoom$|^sin zoom$|^zoom (?:normal|a cero|original)$/, () => act('zoom.out', 'camera.set_zoom', { value: 1 })],
  [/^(?:(?:pon(?:le)?|haz|dale) )?(?:el )?(?:zoom (?:al |a tope|a lo )?(?:maximo|mas alto|tope)?|maximo zoom|todo el zoom)$/, () => act('zoom.in', 'camera.set_zoom', { value: 6 })],
  [/^(?:(?:oye |dime |me dices |sabes |mira )?(?:que|como se llama|cual) (?:es|sera)? ?(?:esto|eso|aquello|lo que (?:miro|veo|estoy (?:viendo|mirando)|tengo (?:delante|enfrente|al frente))|(?:este|ese|esta|esa) (?:objeto|cosa))(?: de (?:ahi|aqui))?|(?:dime )?que (?:estoy (?:viendo|mirando)|miro|veo|ves|tengo (?:delante|enfrente|al frente)|hay (?:ahi|aqui|delante|enfrente|al frente))|(?:identifica|reconoce|analiza|escanea)(?:lo|me)?(?: (?:esto|eso|(?:el|este|ese) objeto|lo que (?:miro|veo)))?)$/, () => act('look', 'vision.identify')],
  [/^(cancela|cancelar|olvidalo|nada|dejalo|dejalo asi|dejalo estar|silencio|callate|calla|basta|deja de escuchar|no importa)( la orden| eso)?$/, () => say('cancel')],
  [/^(?:(?:muchas |mil )?gracias( por todo| señor)?|muchas)$/, () => say('thanks')],
  [/^((eso|esto) es todo|es todo|terminamos|hasta luego|adios|descansa|buenas noches y adios)$/, () => say('bye')],
  [/^(como estas|como te va|que tal|como andas|todo bien contigo|estas bien)( hoy)?$/, () => say('how')],
  [/^((?:cuentame|dime|cuenta|cuenteme|echame|hazme|tirame|sabes)( otro| un| algun| con un| mon)? ?(chiste|chistes|broma)( mas)?|hazme reir|di algo gracioso|cuentame algo gracioso|otro chiste)$/, () => say('joke')],
  [/^(bien hecho|buen trabajo|excelente|perfecto|genial|eres (?:el mejor|genial|increible|un genio|bueno)|te quedo bien|muy bien|asi me gusta)$/, () => say('praise')],
  [/^(eres (?:un )?(?:inutil|malo|tonto|desastre|lento|pesado)|que mal|muy mal|no sirves|lo haces mal)$/, () => say('scolded')],
  [/^(hola|buenos dias|buenas tardes|buenas noches|estas ahi|me escuchas|me oyes|probando)( jarvis)?$/, () => say('hello')],
  [/^(quien eres|que eres|como te llamas|eres una ia|eres inteligencia artificial)$/, () => say('who')],
  [/^(ayuda|que puedes hacer|que sabes hacer|que ordenes (hay|entiendes)|que comandos (hay|entiendes)|que puedo (decir|decirte|pedirte))$/, () => say('help')],
  [/^(que|dime|dame|cual)?( es)?( la)? ?hora( es| son)?$/, () => act('time', 'system.time')],
  [/^(que|en que) modo (esta|estamos|tienes|hay)( activo)?$/, () => act('status', 'system.status')],
  [/^(como (estan|esta|van|va)( todos)?( los| el)? (sistemas?|todo|camara|cosas)|todo (en orden|bien)|estado( de los sistemas| del sistema)?|informe( de sistemas| de estado)?|diagnostico|(dame|dime|haz)( un| el)? (informe|estado|diagnostico|reporte)( de( los)? sistemas?| del sistema)?)$/, () => act('status', 'system.status')],
];

/** Con verbo y objeto, qué herramienta. Devuelve null si la pareja no tiene sentido. */
function resolve(verb, objects, words) {
  const has = (...keys) => keys.some((key) => objects.includes(key));
  const mode = MODES.find((key) => objects.includes(key));
  const app = Object.keys(APPS).find((key) => objects.includes(key));
  const wants = ['on', 'open', 'restore', null].includes(verb);
  const stops = ['off', 'close', 'hide'].includes(verb);

  if (verb === 'erase' || (has('data') && (stops || verb === 'erase'))) return say('forbidden');
  if (verb === 'calibrate' && has('pinch', 'hands', 'oneHand', 'twoHands')) return act('calibrate', 'hands.calibrate');

  if (MISSING.some((key) => objects.includes(key))) return wants ? say('pending') : null;
  if (has('music') && !app) return stops ? act('media', 'media.control', { action: 'pause' }) : wants ? act('music', 'music.play', {}) : null;

  if (has('torch') && !has('power', 'interface')) return stops ? act('torch.off', 'camera.set_torch', { on: false }) : wants ? act('torch.on', 'camera.set_torch', { on: true }) : null;
  if (has('game')) return stops ? act('game.stop', 'game.stop') : wants ? act('game.start', 'game.start') : null;
  if (has('power')) return act(stops ? 'power.off' : 'power.on', 'power.set_save', { enabled: !stops });
  if (has('text')) {
    if (verb === 'less') return act('text.less', 'ui.text_step', { direction: 'smaller' });
    if (verb === 'more') return act('text.more', 'ui.text_step', { direction: 'larger' });
    return null;
  }

  if (has('twoHands') && !stops) return act('hands.two', 'hands.set_count', { count: 2 });
  if (has('oneHand') && !stops) return act('hands.one', 'hands.set_count', { count: 1 });
  if (has('hands', 'twoHands') && (stops || verb === 'on')) return act(stops ? 'hands.off' : 'hands.on', 'hands.set', { enabled: !stops });

  if (has('lens') && (wants || verb === 'more')) return act('lens', 'camera.switch_lens');
  if (has('analysis') && (stops || wants)) return act(stops ? 'analysis.off' : 'analysis.on', 'analysis.set', { enabled: !stops });
  if (has('camera') && !mode) {
    if (stops) return act('camera.off', 'camera.stop');
    if (verb === 'on') return act('camera.on', 'camera.start');
    if (verb === 'open' && words.includes('cambia')) return act('lens', 'camera.switch_lens');
    if (verb === 'open') return act('camera.on', 'camera.start');
  }
  if (has('image', 'camera')) {
    if (verb === 'more') return act('zoom.in', 'camera.zoom_step', { direction: 'in' });
    if (verb === 'less') return act('zoom.out', 'camera.zoom_step', { direction: 'out' });
  }
  if (has('settings')) {
    if (stops) return act('settings.close', 'ui.close_settings');
    if (wants) return act('settings.open', 'ui.open_settings');
  }

  if (app) {
    const args = { app: APPS[app] };
    if (!getApp(args.app)) return wants ? say('phoneOnly') : null;
    if (verb === 'close' || verb === 'hide' || verb === 'off') return act('app.close', 'windows.close', args);
    if (verb === 'minimize') return act('app.minimize', 'windows.minimize', args);
    // «Pon TikTok en vertical»: abrirla, si no lo está, y girarla.
    if (words.some((word) => /^(?:vertical|horizontal|apaisad[ao])$/.test(word))) args.shape = words.includes('vertical') ? 'tall' : 'wide';
    if (wants || args.shape) return act('app.open', 'windows.open', args);
  }
  if (has('allWindows', 'window')) {
    const all = has('allWindows') || words.includes('ventanas') || words.includes('pestañas') || words.includes('paneles') || words.includes('todo');
    if (stops) return all ? act('windows.closeAll', 'windows.close_all') : act('windows.closeActive', 'windows.close_active');
    if (verb === 'minimize') return all ? act('windows.minimizeAll', 'windows.minimize_all') : act('windows.minimize', 'windows.minimize');
    if (verb === 'restore' || (wants && all)) return act('windows.restore', 'windows.restore_all');
    if (verb === 'more') return act('windows.larger', 'windows.scale', { factor: 1.25 });
    if (verb === 'less') return act('windows.smaller', 'windows.scale', { factor: 0.8 });
  }

  // "Apaga el modo Stark" no dice adónde ir: se vuelve a Inicio.
  if (mode && stops) return act('exit', 'mode.exit');
  if (mode && wants) return act('mode', 'mode.set', { mode }, { mode });

  if (has('home') && wants) return act('home', 'ui.home');
  if (has('modes')) return stops ? act('modes.hide', 'ui.hide_modes') : wants ? act('modes.show', 'ui.show_modes') : null;
  if (has('buttons')) {
    if (verb === 'more') return act('scale.more', 'ui.scale_step', { direction: 'larger' });
    if (verb === 'less') return act('scale.less', 'ui.scale_step', { direction: 'smaller' });
    if (stops) return act('ui.hide', 'ui.set_visible', { visible: false });
    if (wants && verb) return act('ui.show', 'ui.set_visible', { visible: true });
  }
  if (has('interface')) {
    if (verb === 'close' && words.includes('todo')) return act('windows.closeAll', 'windows.close_all');
    if (verb === 'minimize') return act('windows.minimizeAll', 'windows.minimize_all');
    if (/modo limpio|pantalla limpia/.test(words.join(' '))) return act(stops ? 'ui.show' : 'ui.hide', 'ui.set_visible', { visible: stops });
    if (verb === 'hide' || (verb === 'off' && !words.includes('todo'))) return act('ui.hide', 'ui.set_visible', { visible: false });
    if (verb === 'more') return act('scale.more', 'ui.scale_step', { direction: 'larger' });
    if (verb === 'less') return act('scale.less', 'ui.scale_step', { direction: 'smaller' });
    if (wants && verb) return act('ui.show', 'ui.set_visible', { visible: true });
  }
  if (has('systems') && wants) return act('status', 'system.status');
  if (has('time') && wants) return act('time', 'system.time');
  if (has('compass')) return stops ? act('compass.off', 'ui.set_compass', { visible: false }) : wants ? act('compass.on', 'ui.set_compass', { visible: true }) : null;
  return null;
}

const ASK_PLAY = '(?:pon|ponme|poner|reproduce|reproduceme|busca|buscame|abre|quiero(?: ver| oir| escuchar)?|dame|enseñame|muestrame)';
const IN_YOUTUBE = new RegExp(`^${ASK_PLAY}(?: (?:un |el |los )?(?:video|videos|canal))?(?: (?:de|a|sobre|del))? (.+?) en (?:youtube|you tube)$`);
const YOUTUBE_FIRST = new RegExp(`^(?:${ASK_PLAY} )?(?:en )?(?:youtube|you tube)(?: y)?(?: (?:busca|pon|de|con))+ (.+)$`);
const SOMETHING = new RegExp(`^${ASK_PLAY}(?: (?:un |el |los |la |las )?(?:video|videos|canal|musica|radio|emisora|algo|un poco|canciones))*(?: (?:de|a|del|un|una|unas|el|la))? (.+)$`);

/** «Pon la canción…», «pon el tema…»: dicho así no puede ser otra cosa. */
const SONG_WORD = /^(?:(?:pon|ponme|poner|reproduce|reproduceme|toca|tocame|canta|cantame|busca|buscame|quiero(?: oir| escuchar)?|vamos a (?:oir|escuchar)) )?(?:la |el |una |un |esa |otra )?(?:cancion|tema|rola) (?:que se llama |llamad[ao] |titulad[ao] |de )?(.+)$/;
/** «Pon música de Fulano»: lo suyo, no la radio. */
const MUSIC_BY = /^(?:pon|ponme|poner|reproduce|toca|quiero(?: oir| escuchar)?) (?:algo|algo de musica|musica|canciones|un poco|una cancion|lo nuevo|bachata|salsa|merengue|reggaeton|regueton|dembow|rap|trap|rock|baladas?) de (.+)$/;
/** Sin decir «canción», solo si nada más lo entiende. */
const SONG_LOOSE = /^(?:(?:pon|ponme|reproduce|reproduceme) (?=.+ (?:de|por) .)|(?:toca|tocame|canta|cantame|quiero (?:oir|escuchar)|vamos a (?:oir|escuchar)) (?!algo\b))(.{4,})$/;
const song = (text) => act('song', 'cantani.play', { song: text.trim() });

/** Algo que ver o que oír, con nombre: un canal, un estilo de música o una búsqueda. */
function parsePlay(clean) {
  const asked = (IN_YOUTUBE.exec(clean) ?? YOUTUBE_FIRST.exec(clean))?.[1];
  if (asked) {
    const channel = channelNamed(asked);
    return channel ? act('youtube.play', 'youtube.play', { list: channel.id }) : act('youtube.search', 'youtube.search', { query: asked });
  }
  const titled = SONG_WORD.exec(clean)?.[1];
  if (titled && !genreNamed(titled)) return song(titled);
  const by = MUSIC_BY.exec(clean)?.[1];
  if (by && !genreNamed(by) && !channelNamed(by)) return song(by);
  const named = SOMETHING.exec(clean)?.[1];
  if (!named) return null;
  const genre = genreNamed(named);
  if (genre) return act('music', 'music.play', { genre: genre.id });
  const channel = channelNamed(named);
  return channel ? act('youtube.play', 'youtube.play', { list: channel.id }) : null;
}

/** Una sola orden, ya normalizada. Si nada la entiende y suena a título, es una canción. */
function parseOne(clean) {
  const known = parseKnown(clean);
  if (known || !clean) return known;
  const title = SONG_LOOSE.exec(clean)?.[1];
  // «Pon el modo de estar» es una orden mal oída, no un bolero.
  return title && find(clean.split(' '), OBJECT_LIST, new Set()).every((item) => item.common) ? song(title) : null;
}

function parseKnown(clean) {
  if (!clean) return null;
  for (const [pattern, build] of PHRASES) {
    const match = pattern.exec(clean);
    const built = match && build(match);
    if (built) return built;
  }
  const view = parseView(clean);
  if (view) return view;
  const play = parsePlay(clean);
  if (play) return play;

  // Dictar una nota: todo lo que sigue es el contenido, no hay que interpretarlo.
  const note = /^(?:por favor )?(?:anota|anotame|apunta|apuntame|toma nota|escribe(?: en las notas)?|añade a las notas|agrega a las notas)(?: (?:de )?que| de| esto)? (.+)$/.exec(clean);
  // «Escribe…» va a la web que se esté usando, si hay una; si no, a las notas, como siempre.
  if (note) return act('note', 'notes.append', { text: note[1], ...(/^(?:por favor )?escribe (?!en las notas)/.test(clean) ? { typed: true } : {}) }, { needsOriginal: true });

  const words = clean.split(' ');
  const used = new Set();
  // Primero los objetos: en "modo ahorro" o "para la cámara" las palabras compiten.
  const named = find(words, OBJECT_LIST, used);
  const objects = named.map((item) => item.key);
  const verbs = find(words, VERB_LIST, used).map((item) => item.key);
  // "No actives Stark" es una orden de no hacer nada, no de activarlo.
  if (/^(?:no|nunca|tampoco) /.test(clean)) return objects.length && verbs.length ? say('negated') : null;
  if (!objects.length) return null;
  const unknown = words.filter((word, i) => !used.has(i) && !FILLER.has(word));
  if (unknown.length && !words.includes('modo') && named.every((item) => item.common)) return null;

  // Sin verbo solo vale algo corto y directo: "modo Stark", "calculadora".
  if (!verbs.length && (unknown.length > 0 || words.length > 4)) return null;
  // Demasiadas palabras sin explicar: seguramente no le hablaban a él.
  if (unknown.length > 2 && unknown.length >= objects.length + verbs.length) return null;

  // "Quiero ampliar el texto": manda el verbo más concreto, no el primero.
  const strong = verbs.find((key) => key !== 'open') ?? verbs[0] ?? null;
  return resolve(strong, objects, words);
}

/**
 * Una frase puede traer varias órdenes: "activa Stark y amplía el texto". Solo se
 * separa si todas las partes se entienden; si no, se intenta como una.
 */
export function parseCommand(text) {
  const { called, rest } = splitWake(text);
  const clean = rest.replace(/^(por favor|oye|hey|vale|bueno|ok)\s+/, '').replace(/\s+(por favor|gracias)$/, '');
  if (!clean) return { called, intents: [], clean };

  // Una cuenta se lee del texto tal cual: al normalizarlo se pierden comas y signos.
  const sum = arithmetic(afterName(text));
  if (sum) return { called, intents: [act('sum', 'calc.solve', { expression: sum.expression, result: sum.text })], clean };

  const parts = clean.split(/\s+(?:y luego|y despues|y tambien|luego|despues|y)\s+/).filter(Boolean);
  if (parts.length > 1 && parts.length <= 4) {
    const several = parts.map(parseOne);
    if (several.every((intent) => intent?.tool && intent.id !== 'note')) return { called, intents: several, clean };
  }
  const single = parseOne(clean);
  if (single?.needsOriginal) single.args.text = originalNote(text, single.args.text);
  return { called, intents: single ? [single] : [], clean };
}

/** El texto original sin la llamada. */
function afterName(text) {
  const words = text.trim().split(/\s+/);
  for (let i = 1; i <= Math.min(3, words.length); i += 1) if (splitWake(words.slice(0, i).join(' ')).called) return words.slice(i).join(' ');
  return text;
}

/** La nota se guarda como se dictó, con tildes y signos, no normalizada. */
function originalNote(text, fallback) {
  const count = fallback.split(' ').length;
  const words = text.trim().split(/\s+/);
  const tail = words.slice(-count).join(' ');
  if (normalize(tail) !== fallback) return fallback;
  return tail.charAt(0).toUpperCase() + tail.slice(1);
}

/** Palabras corrientes que empiezan como el nombre. */
const NOT_A_NAME = /^(?:cuan|como|cual|creo|claro|hazme|hasta|hace|hola|hoy|quiero|quien|querer|cambia|cierra|gracias|yano|yosi|quese|queno|queel|quela)/;

/**
 * ¿Va para él? Con el micrófono siempre abierto se oye de todo, así que hace falta su
 * nombre. Pero el nombre es lo que peor entiende el reconocedor («Gaby, abre las fotos»):
 * si la primera palabra se le parece en algo y lo que sigue es una orden entera, vale.
 * @param first solo cuenta si la frase empieza por su nombre: «abre las notas, Jarvis» no
 * @returns {{ called: boolean, text: string }}
 */
export function addressed(text, { first = false } = {}) {
  const wake = splitWake(text);
  if (wake.called) return { called: wake.first || !first, text };
  const words = text.trim().split(/\s+/);
  for (const skip of [1, 2]) {
    if (words.length < skip + 2) break;
    const name = normalize(words.slice(0, skip).join(' ')).replace(/ /g, '');
    if (name.length < 4 || !/^(?:j|g|ch|c|y|h|k|que)/.test(name) || NOT_A_NAME.test(name)) continue;
    const rest = words.slice(skip).join(' ');
    if (parseCommand(rest).intents.some((intent) => intent.tool)) return { called: true, text: rest };
  }
  const whole = unglue(text);
  return whole ? { called: true, text: whole } : { called: false, text };
}

/**
 * Dicho deprisa, el nombre y la orden se funden y los cortes caen en otro sitio: «Jarvis,
 * toma nota» se oye «Jairvisto manota». Sin espacios, las letras siguen ahí. Solo vale si
 * lo que queda es, letra por letra, una orden corriente.
 */
const FUSED = /^(?:que|y|oye)?(?:j|y|g|c|k|h|ch|ll|tr)?a?[aei]r+(?:[bv]|d)i(?:s|z|x)?/;
const USUAL = ['toma nota', 'fin de la nota', 'lee mis notas', 'prende la linterna', 'enciende la linterna', 'apaga la linterna', 'prende la luz', 'apaga la luz', 'pausa', 'siguiente', 'anterior', 'haz zoom', 'quita el zoom', 'qué es esto', 'qué hora es', 'pon música', 'para la música', 'pon bachata', 'abre la calculadora', 'abre YouTube', 'abre TikTok', 'abre Spotify', 'abre Cantani', 'pon la letra', 'quita la letra', 'abre notas', 'abre las notas', 'abre las fotos', 'cierra la ventana', 'cierra todo', 'cierra todas las ventanas', 'oculta todo', 'muestra todo', 've a inicio', 'aléjala', 'acércala', 'suéltala', 'activa el modo Stark', 'modo Stark', 'desactiva el modo Stark', 'desactiva Stark', 'quita el modo Stark', 'sal', 'salir', 'sal de ahí', 'detén la cámara', 'cancela'];
const letters = (text) => normalize(text).replace(/ /g, '');
const FUSED_ORDERS = new Map(USUAL.map((order) => [letters(order), order]));
function unglue(text) {
  const joined = letters(text);
  const name = joined.match(FUSED)?.[0];
  if (!name) return null;
  // La última letra del nombre puede ser la primera de la orden: «Jarvisuéltala».
  return FUSED_ORDERS.get(joined.slice(name.length)) ?? FUSED_ORDERS.get(joined.slice(name.length - 1)) ?? null;
}

/** Órdenes que se entienden sin su nombre delante: enteras, claras y sin peligro si se cuela una. */
const PLAIN = new Set(['torch.on', 'torch.off', 'mode', 'exit', 'home', 'app.open', 'app.close', 'windows.closeAll', 'windows.closeActive', 'ui.hide', 'ui.show', 'zoom.in', 'zoom.out', 'view', 'time', 'battery', 'music', 'look', 'lyrics.on', 'lyrics.off', 'dictate', 'compass.on', 'compass.off', 'sum', 'game.start']);

/**
 * El nombre es lo que peor se entiende, y sin él no pasaba nada. Una orden completa de dos a
 * siete palabras vale por sí sola; una palabra suelta no, que se dice sin querer.
 */
export function plainOrder(text) {
  const { intents, clean } = parseCommand(text);
  const words = clean ? clean.split(' ').length : 0;
  return words >= 2 && words <= 7 && intents.length > 0 && intents.every((intent) => intent.tool && PLAIN.has(intent.id));
}

/** De varias transcripciones posibles, la primera que se entiende. */
export function bestCommand(alternatives) {
  const parsed = alternatives.map((text) => ({ text, ...parseCommand(text) }));
  return parsed.find((item) => item.intents.length > 0) ?? parsed[0] ?? { text: '', called: false, intents: [], clean: '' };
}

export const EXAMPLES = Object.freeze([
  `Activa el modo ${BRAND.modeNames.stark}`,
  'Abre la calculadora',
  'Pon la canción… y su artista',
  'Oculta todo',
  'Sal',
  'Pon la cámara en 0,5',
  'Haz zoom',
  '¿Qué es esto?',
  'Amplía el texto',
  'Cierra todas las ventanas',
  '¿Cómo están los sistemas?',
  'Mueve la ventana a la derecha',
  'Hazla más grande',
  'Ponla en vertical',
  'Aléjala',
  'Fíjala ahí',
  'Enciende la linterna',
  '¿Cuánto es 12 por 34?',
  'Toma nota',
  'Pon música',
  'Pon bachata',
  'Pon AuronPlay en YouTube',
  'Abre Spotify',
  'Pon la letra',
  'Quita la letra',
  'Pausa',
  'Quiero jugar',
  'Muestra la brújula',
  'Anota comprar pilas',
  'Detén la cámara',
  'Cuéntame un chiste',
]);
