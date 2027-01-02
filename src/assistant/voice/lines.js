import { BRAND } from '../../config/brand.js';
import { APP_NAMES } from '../../config/apps.js';
import { siteOf } from '../../config/sites.js';
import { MODES } from '../../config/modes.js';
import { OBJECTS } from '../../vision/objects/names.js';

/**
 * Todo lo que el asistente dice en voz alta, en un solo sitio.
 *
 * Carácter: un mayordomo muy competente. Trata de usted, no alza la voz, no adula y se
 * permite una ironía de vez en cuando. Nunca bromea con un fallo, con la cámara ni con
 * la seguridad. Las frases son propias: no cita ninguna película.
 *
 * Para que no suene a contestador hay varias maneras de decir casi todo, y `said.js`
 * recuerda las últimas que se han usado, también de un día para otro. La puntuación
 * marca la entonación: los signos y las pausas están puestos para oírse.
 *
 * Cada frase de aquí tiene su grabación en `voice/`. Al cambiar una hay que volver a
 * generarlas: tools/voz/LEEME.md. Lo que no esté grabado lo dice la voz del teléfono.
 */
const names = Object.fromEntries(MODES.map(({ id }) => [id, BRAND.modeNames[id]]));
const each = (table, build) => Object.fromEntries(Object.entries(table).map(([key, name]) => [key, build(name, key)]));
// Todas, también las que solo están en la app de iPhone: si dependiera de dónde se mire, se
// quedarían sin grabar.
const ready = APP_NAMES;

export const L = Object.freeze({
  // ------------------------------------------------------------ al encender
  /** Mientras arranca. Cada una sale cuando ese sistema ha respondido de verdad. */
  boot: {
    start: [
      'Iniciando sistemas, señor.',
      'Despertando sistemas. Yo ya lo estaba.',
      'Un instante, señor... Me ajusto la corbata.',
      '¡Ah, señor! Ya empezaba a aburrirme.',
      'Conectando. Procure no moverse mucho.',
      'Encendiendo motores. Es una forma de hablar.',
      'Aquí estoy, señor. Deme un segundo.',
      'Arrancando. Hoy tengo un buen presentimiento.',
      'Veamos si todo sigue donde lo dejamos.',
    ],
    camera: ['Visión en línea.', 'Ya veo lo que usted ve.', 'Cámara lista. Bonita vista.', 'Imagen recibida.', 'Tengo imagen, señor.', '¡Ya veo! Mucho mejor.'],
    hands: ['Control gestual en línea.', 'Reconozco sus manos, señor.', 'Sus manos ya mandan.', 'Seguimiento de manos activo.', 'Manos listas. Las suyas, claro.'],
    all: ['Todos los sistemas en línea.', '¡Todo listo, señor!', 'Sistemas al completo, señor.', 'Todo en su sitio, señor.', 'Estamos en marcha.', 'Todo en verde, señor.'],
    cameraFailed: 'No consigo ver nada, señor. Se lo explico en pantalla.',
    close: [
      '¿Por dónde empezamos, señor?',
      'Usted dirá, señor.',
      'Cuando quiera, señor.',
      'La habitación es suya, señor.',
      '¿Qué vamos a hacer hoy?',
      'Soy todo oídos, señor.',
      '¿Trabajo o diversión, señor?',
      'Espero instrucciones.',
      'Sorpréndame, señor.',
    ],
  },
  morning: ['¡Buenos días!', '¡Buenos días, señor!', 'Muy buenos días, señor.'],
  afternoon: ['¡Buenas tardes!', '¡Buenas tardes, señor!', 'Muy buenas tardes, señor.'],
  evening: ['Buenas noches.', '¡Buenas noches, señor!', 'Muy buenas noches, señor.'],
  arrival: [
    'He ordenado la habitación. La virtual; la otra sigue siendo asunto suyo.',
    'Es un placer volver a ver por sus ojos.',
    'Le noto con ganas de trabajar. Haré como que no me sorprende.',
    'Me alegra que haya vuelto. Las ventanas preguntaban por usted.',
    'He estado pensando. No se preocupe, ya se me ha pasado.',
    'Todo tranquilo en su ausencia. Demasiado, diría yo.',
    'Ese visor le favorece, señor. Es cartón, pero lo lleva con dignidad.',
    'Hoy tiene usted cara de grandes planes.',
  ],
  /** De medianoche a las cinco. */
  late: [
    'Es muy tarde, señor... Le sugiero que esto sea breve.',
    'A esta hora hasta yo bajo la voz, señor.',
    'Mañana lo va a notar, señor. Yo no; usted sí.',
    'Son horas intempestivas, señor. No es un reproche, es una observación.',
    'Debería estar descansando, señor. Uno de los dos lo necesita.',
    '¿Otra noche en vela, señor? Empiezo a ver un patrón.',
    'Su almohada le echa de menos, señor.',
    'A esta hora las buenas ideas parecen mejores de lo que son.',
    'Le acompaño, señor. Pero conste que lo desapruebo.',
    'El sueño también es un proyecto, señor. Y lo lleva atrasado.',
  ],
  gettingLate: ['Se va haciendo tarde, señor.', 'El día se acaba, señor. Aprovéchelo o suéltelo.', 'Le quedan pocos minutos de hoy, señor.'],
  battery: {
    full: ['Batería llena.', 'Batería al máximo, señor.'],
    good: ['Batería por encima de la mitad.', 'Vamos bien de batería, señor.'],
    half: ['Batería por debajo de la mitad.', 'Nos queda menos de media batería, señor.'],
    low: ['La batería está por debajo del veinte por ciento, señor. Convendría cargar el teléfono.', 'Nos queda poca batería, señor: menos del veinte por ciento. Un cable no vendría mal.'],
    critical: ['Queda menos de un diez por ciento de batería, señor. Si me apago a media frase, no es por mala educación.', '¡Señor, menos del diez por ciento! Si hay un cargador cerca, es el momento.'],
    charging: 'Y cargando.',
    unknown: ['Safari no me permite leer la batería, señor. Me parece una falta de confianza.', 'La batería es un secreto que Safari no quiere compartir conmigo, señor.'],
    saver: ['Su teléfono parece estar en modo de bajo consumo, señor. Sospecho que la batería anda justa.', 'Noto el teléfono en bajo consumo, señor. Un cargador nos haría felices a los dos.'],
  },
  reportFine: 'Sistemas básicos listos, señor.',
  report: 'Informe de sistemas, señor.',
  cameraOk: 'Cámara operativa.',
  cameraChosenOff: 'Cámara desactivada por elección.',
  cameraMissing: 'Cámara no disponible.',
  cameraFailed: 'La cámara ha fallado.',
  handsReady: 'Control gestual listo.',
  handsFailedReport: 'Fallo en el control gestual.',
  handsPending: 'Control gestual pendiente de inicialización.',
  noStorage: 'No se pueden guardar los ajustes.',
  handsOperative: ['Control gestual operativo, señor.', 'Ya puede usar las manos, señor.', 'Sus manos están conectadas, señor.'],
  attention: 'Atención, señor.',
  handsNoStart: 'El control gestual no pudo iniciarse.',
  startFailed: 'No se pudo completar la inicialización.',

  // --------------------------------------------------------------- escucha
  listening: ['Le escucho, señor.', '¿Sí, señor?', 'Dígame.', 'Aquí estoy.', 'Adelante, señor.', '¿Qué será esta vez?'],
  again: ['No le he oído, señor. Dígame.', 'Perdone, ¿cómo decía?', 'Se me ha escapado, señor. ¿Otra vez?'],
  tellMe: ['Dígame, señor.', '¿Algo más, señor?', '¿Qué más?', 'Siga, señor.'],
  called: ['¿Señor?', '¿Me llamaba?', '¡Presente!'],

  // --------------------------------------------------------------- acciones
  activating: each(names, (name) => [`Activando el modo ${name}, señor.`, `Paso a ${name}, señor.`, `Enseguida, señor. ${name}.`]),
  mode: each(names, (name, id) => [`Modo ${name} activo.`, `Modo ${name} en marcha, señor.`, `Hecho, señor. Está en ${name}.`, ...(id === 'stark' ? ['Visor en línea, señor.', 'Visor desplegado, señor. Póngase cómodo.'] : [])]),
  cinemaTouch: 'Para elegir el vídeo necesito su dedo, señor. El navegador no acepta el mío.',
  cameraNote: {
    off: 'La cámara está apagada.',
    suspended: 'La cámara está en pausa.',
    requesting: 'La cámara está arrancando.',
    interrupted: 'La imagen se ha cortado y la estoy recuperando.',
    error: 'Pero la cámara ha fallado.',
  },
  hidden: ['Todo oculto, señor.', 'Fuera de su vista, señor.', 'Hecho. Ni rastro.', 'Escenario despejado, señor.', 'Como si nunca hubiera estado, señor.'],
  shown: ['Interfaz a la vista, señor.', 'De vuelta, señor.', 'Aquí lo tiene todo, señor.', '¡Reaparecemos!'],
  modesShown: ['Estos son los modos, señor.', 'Elija, señor.'],
  modesHidden: 'Modos plegados.',
  textMore: ['Texto ampliado, señor.', 'Más grande, señor.'],
  textMax: 'El texto ya está al máximo, señor. Más grande sería un cartel.',
  textLess: ['Texto reducido, señor.', 'Más pequeño, señor.'],
  textMin: 'El texto ya está al mínimo.',
  scaleMore: ['Interfaz ampliada.', 'Todo un poco más grande, señor.'],
  scaleMax: 'La interfaz ya está al máximo.',
  scaleLess: ['Interfaz reducida.', 'Todo un poco más pequeño, señor.'],
  scaleMin: 'La interfaz ya está al mínimo.',
  powerOn: ['Ahorro de energía activado. Menos espectáculo, más batería.', 'Modo austero, señor. Sobreviviremos.'],
  powerOff: ['Ahorro de energía desactivado.', '¡A pleno rendimiento, señor!'],
  appOpen: each(ready, (name, id) => ({
    notes: ['Notas abiertas, señor.', 'Sus notas, señor.', 'Aquí tiene sus apuntes.'],
    system: ['Panel de sistema abierto, señor.', 'Mis constantes vitales, señor.'],
    youtube: ['YouTube abierto, señor.', 'Aquí tiene YouTube.'],
    tiktok: ['TikTok abierto, señor.', 'Aquí tiene TikTok. Con moderación.'],
    spotify: ['Spotify abierto, señor.', 'Aquí tiene Spotify.'],
    music: ['Música abierta, señor.', 'Usted dirá qué suena, señor.'],
    cantani: ['Cantani a su servicio, señor.', 'Cantani, señor. Usted pone la música.'],
    photos: ['Sus fotos, señor.', 'Fotos abiertas, señor.'],
    calculator: ['Calculadora abierta, señor.', 'La calculadora, señor.', 'Números a su servicio.'],
    whatsapp: ['WhatsApp abierto, señor.', 'Sus mensajes, señor.', 'Aquí tiene WhatsApp.'],
    discord: ['Discord abierto, señor.', 'Aquí tiene Discord.'],
    instagram: ['Instagram abierto, señor.', 'Aquí tiene Instagram.'],
    web: ['Internet a su servicio, señor.', '¿Qué buscamos, señor?'],
  })[id] ?? (siteOf(id) ? `${name} abierto, señor.` : `${name} abierta, señor.`)),
  appClosed: each(ready, (name, id) => ({ notes: 'He cerrado las notas.', system: 'He cerrado el panel de sistema.', youtube: 'He cerrado YouTube.', tiktok: 'He cerrado TikTok.', spotify: 'He cerrado Spotify.', cantani: 'He cerrado Cantani.', photos: 'He cerrado las fotos.' })[id] ?? (siteOf(id) ? `He cerrado ${name}.` : `He cerrado la ${name.toLowerCase()}.`)),
  appMinimized: ['Minimizada, señor.', 'Apartada, señor.'],
  windowClosed: ['Ventana cerrada, señor.', 'Cerrada, señor.', 'Hecho, señor.'],
  windowsClosed: ['He cerrado todas las ventanas, señor.', 'Todo cerrado, señor.', 'Mesa limpia, señor.'],
  windowsMinimized: ['Ventanas minimizadas.', 'Todas apartadas, señor.'],
  windowsRestored: ['Ventanas de vuelta, señor.', 'Las traigo de vuelta, señor.'],
  windowLarger: ['Ventana ampliada.', 'Más grande, señor.', '¿Así mejor, señor?'],
  windowSmaller: ['Ventana reducida.', 'Más pequeña, señor.', 'Un poco menos, señor.'],
  turned: { tall: ['En vertical, señor.', 'De pie, señor.'], wide: ['En horizontal, señor.', 'Apaisada, señor.'] },
  sent: ['Enviado, señor.', 'Va de camino, señor.'],
  written: ['Escrito, señor.', 'Queda escrito, señor.'],
  windowMoved: ['Ahí la tiene, señor.', 'Colocada, señor.', '¿Ahí, señor?', 'Movida.'],
  windowFarther: ['Más lejos, señor.', 'La alejo, señor.', 'Un paso atrás, señor.'],
  windowCloser: ['Más cerca, señor.', 'Se la acerco, señor.', 'Un paso adelante, señor.'],
  windowPinned: ['Fijada ahí, señor. No se moverá.', 'Clavada en su sitio, señor.', 'Ahí se queda, señor. Recordaré dónde.', 'Fijada, señor. Sin agujeros en la pared.'],
  windowUnpinned: ['Suelta otra vez, señor.', 'Ya puede moverla, señor.'],
  gathered: ['Todo delante, señor.', 'Las tiene delante, señor.', 'Reunidas, señor.'],
  cameraOff: ['Cámara detenida. A partir de ahora voy a ciegas, señor.', 'Cámara detenida, señor.', 'Cámara apagada. Cierro los ojos, señor.'],
  cameraStarting: ['Encendiendo la cámara, señor.', 'Abro los ojos, señor.'],
  lens: 'Cámara cambiada.',
  zoom: ['Zoom listo, señor.', '¿Así, señor?'],
  /** Lo que se está mirando. De las personas no se dice nada más: no se identifican. */
  objects: Object.fromEntries(Object.entries(OBJECTS).map(([id, [name]]) => [id, id === 'person' ? 'Una persona, señor. Quién sea, no es asunto mío.' : `${name}, señor.`])),
  look: {
    maybe: ['No lo juraría, señor. Le dejo escrito lo que me parece.', 'Tengo una sospecha, pero no una certeza. Está en pantalla.'],
    unknown: ['No lo reconozco, señor. Acérquese un poco.', 'Eso no figura en mi catálogo, señor.', 'Ahí no distingo nada que conozca, señor.'],
    loading: 'Estoy afinando la vista, señor. Pregúnteme otra vez en un momento.',
  },
  view: { 0.5: ['Cámara a cero coma cinco, señor.', 'Vista amplia, señor.'], 1: ['Cámara a uno, señor.', 'Vista normal, señor.'], 2: ['Cámara a dos, señor.', 'Más de cerca, señor.'] },
  torchOn: ['Linterna encendida, señor.', '¡Hágase la luz!', 'Luz, señor.', 'Iluminando, señor.', 'Ya se ve algo, señor.'],
  torchOff: ['Linterna apagada, señor.', 'Fuera luces, señor.', 'De vuelta a la penumbra, señor.', 'Apagada, señor.'],
  torchLens: ['Linterna encendida, señor. Paso a la cámara uno, que es la que maneja el flash.', 'Luz, señor. Con la cámara uno, que es la que tiene el flash.'],
  torchAsked: 'He dado la orden al flash, señor, pero el teléfono no me confirma que se haya encendido.',
  earReady: ['Ya le oigo, señor. Diga mi nombre cuando me necesite.', 'Oído en línea, señor. Basta con que me llame.'],
  earOff: ['Dejo de escuchar, señor. Toque la esfera cuando me necesite.', 'Me tapo los oídos, señor. Toque la esfera para volver.'],
  dictate: ['Dicte, señor. Cuando acabe, diga fin de la nota.', 'Tomo nota, señor. Diga fin de la nota al terminar.'],
  dictated: ['Nota guardada, señor.', 'Guardado, señor. Ni una coma de más.'],
  dictatedNothing: 'No había nada que guardar, señor.',
  noteUndone: ['Borrada la última línea, señor.', 'Fuera, señor. Nunca lo dijo.'],
  notesEmpty: 'No hay ninguna nota, señor.',
  music: ['Música, señor.', 'Un poco de ambiente, señor.', 'Ponemos música, señor.', 'Suena bien, señor. O eso espero.'],
  /** Letras por el aire. */
  lyrics: {
    on: ['Letras en el aire, señor.', 'Las palabras, señor, donde pueda verlas.', 'Cantani en marcha, señor.'],
    waiting: ['Listo, señor. En cuanto suene algo, saldrá la letra.', 'Cantani preparado, señor. Falta la música.'],
    off: ['Fuera las letras, señor.', 'Sin subtítulos, señor.'],
    follow: ['Busco la letra, señor. Diga empieza ahora justo cuando entre la voz.', 'Voy a por ella, señor. Diga empieza ahora cuando empiecen a cantar.'],
    started: ['En marcha, señor.', 'Y uno, y dos, señor.'],
    synced: ['Ajustada, señor.', 'Al compás, señor.'],
    sooner: ['La adelanto, señor.', 'Un poco antes, señor.'],
    later: ['La atraso, señor.', 'Un poco después, señor.'],
    color: ['Otro color, señor.', 'Le sienta bien, señor.'],
    laptop: ['Detecto música en su laptop, señor. Le pongo la letra.', 'Suena algo en su laptop, señor. Yo me ocupo de la letra.', 'Buena elección, señor. Le acompaño con la letra.'],
  },
  musicTouch: 'El teléfono pide que toque usted el botón de reproducir, señor. Con una vez basta.',
  youtubePlay: ['Se lo pongo, señor.', 'Enseguida, señor.'],
  youtubeFound: ['Esto es lo que he encontrado, señor.', 'Elija, señor.'],
  youtubeKey: 'Para buscar en YouTube me falta una clave, señor. Le explico cómo sacarla en la ventana.',
  photosEmpty: 'Primero elija las fotos con el dedo, señor.',
  photo: ['Otra, señor.', 'Aquí la tiene, señor.'],
  torchMissing: 'Este navegador no me deja usar el flash, señor.',
  settingsOpen: ['Ajustes abiertos.', 'Los ajustes, señor.'],
  settingsClosed: 'Ajustes cerrados.',
  analysisOn: 'Análisis de imagen activado.',
  analysisElsewhere: `Análisis activado. Lo verá en el modo ${names.stark}.`,
  analysisOff: 'Análisis de imagen detenido.',
  handsOn: 'Control gestual activado.',
  handsLater: 'Control gestual activado. Empezará con la cámara encendida.',
  handsOff: 'Control gestual desactivado. Le quedan la voz y el dedo.',
  oneHand: 'De acuerdo, sigo una sola mano.',
  twoHands: 'Seguiré las dos manos. Si el teléfono no da para tanto, volveré a una y se lo diré.',
  calibrate: 'Mire la pantalla, señor. Junte y separe índice y pulgar cinco veces.',
  noted: ['Anotado, señor.', 'Apuntado, señor.', 'Queda escrito, señor.', 'Tomo nota, señor.'],
  compassSearching: 'Brújula a la vista. Todavía busca el norte. Gire un poco el teléfono.',
  heading: each({ Norte: 'norte', Noreste: 'noreste', Este: 'este', Sureste: 'sureste', Sur: 'sur', Suroeste: 'suroeste', Oeste: 'oeste', Noroeste: 'noroeste' }, (name) => `Mira usted al ${name}, señor.`),
  compassOff: 'Brújula fuera.',
  home: ['Inicio, señor.', 'Volvemos a Inicio, señor.', 'Aquí tiene Inicio.'],

  // ----------------------------------------------------------------- vídeos
  media: {
    play: ['Reproduciendo, señor.', 'Adelante, señor.', '¡Acción!', 'Silencio en la sala.'],
    pause: ['En pausa, señor.', 'Pausado, señor.', 'Lo detengo ahí, señor.'],
    next: ['El siguiente, señor.', 'Pasamos al siguiente.', 'Otro, señor.'],
    previous: ['El anterior, señor.', 'Volvemos atrás, señor.'],
    mute: ['Sin sonido, señor.', 'Silenciado, señor.'],
    unmute: ['Con sonido, señor.', 'Le devuelvo el sonido, señor.'],
    forward: ['Un poco más adelante, señor.', 'Avanzo, señor.'],
    back: ['Un poco atrás, señor.', 'Retrocedo, señor.'],
    silent: 'Lo he puesto sin sonido, señor. Toque el vídeo con el dedo una vez y lo tendrá.',
    touch: 'El navegador exige que toque usted el vídeo, señor. Con una vez basta.',
    empty: 'Primero elija algo en la ventana, señor.',
    none: 'No hay ningún vídeo abierto, señor.',
  },

  // ------------------------------------------------------------------ juego
  game: {
    start: [
      'Corte las luces con la mano, señor. Las rojas, mejor no.',
      'Listo para el entrenamiento, señor. Yo llevo la cuenta.',
      '¡A por ellas, señor! Cuidado con las rojas.',
      'Prepárese, señor. Las rojas quitan tiempo.',
      'Veamos esos reflejos, señor.',
    ],
    record: ['¡Nuevo récord, señor! Lo anotaré sin exagerar.', '¡Nuevo récord, señor! Finja que le ha costado.', '¡Récord superado! Estoy casi impresionado.', '¡Magnífico, señor! Es su mejor marca.'],
    good: ['Nada mal, señor. He visto reflejos peores... Muchos.', '¡Buena mano, señor! Literalmente.', 'Muy fino, señor. Las luces han pedido refuerzos.', 'Excelente ronda, señor.'],
    fair: ['Correcto, señor. Las luces piden la revancha.', 'Un resultado digno, señor. No lo enmarcaría.', 'Vamos mejorando, señor.', 'Se defiende, señor. Ahora toca atacar.'],
    poor: ['Digamos que las luces han tenido un buen día, señor.', 'Lo llamaremos calentamiento, señor.', 'Ha sido... una ronda valiente, señor.', '¿Otra, señor? Esta no la cuento.'],
    stopped: ['Juego terminado, señor.', 'Lo dejamos aquí, señor.'],
  },

  // ---------------------------------------------------------------- informe
  allFine: ['Todo en orden, señor.', 'Sin novedad, señor.', 'Todo funciona como debe, señor.'],
  nuances: 'Con matices, señor.',
  cameraStartingShort: 'Cámara arrancando.',
  cameraRecovering: 'Imagen interrumpida, recuperándola.',
  cameraIsOff: 'Cámara apagada.',
  handsNoStartShort: 'El control gestual no pudo arrancar.',
  handsLoading: 'Control gestual cargando.',
  handsIsOff: 'Control gestual apagado.',
  inMode: each(names, (name) => `Modo ${name}.`),
  savingOn: 'Ahorro de energía activado.',

  // ------------------------------------------------------------- si algo falla
  failed: ['No ha podido ser, señor.', 'Me temo que no, señor.', 'No lo he conseguido, señor.'],
  onScreen: 'Se lo explico en pantalla.',
  /** Lo que no puede estar grabado de antemano: una cuenta larga, una nota. */
  reading: ['En pantalla lo tiene, señor.', 'Se lo dejo a la vista, señor.'],
  unverified: 'He dado la orden, señor, pero no consta que se haya cumplido.',
  unreadable: 'He dado la orden, pero no puedo comprobar el resultado.',
  notUnderstood: [
    'No le he entendido, señor. ¿Puede decirlo de otra forma?',
    'Eso no lo he entendido, señor. Diga ayuda y le doy ejemplos.',
    'Me he perdido, señor. ¿Con otras palabras?',
    'Esa orden no la conozco, señor. Todavía.',
  ],

  // ------------------------------------------------------------ conversación
  hello: ['Aquí estoy, señor. ¿Qué necesita?', 'A su servicio, señor.', '¡Hola, señor! ¿Qué hacemos?', 'Un gusto oírle, señor.'],
  howAreYou: [
    'Funcionando dentro de lo previsto, señor. Gracias por preguntar; casi nadie lo hace.',
    'Impecable, señor. Es mi única velocidad.',
    'De maravilla, señor. ¿Y usted? No conteste, ya se le nota.',
    'Contento, dentro de mis posibilidades eléctricas.',
  ],
  who: `Soy ${BRAND.assistant}, el asistente de esta interfaz, señor. Entiendo órdenes concretas. No soy una inteligencia general, por mucho que lo disimule.`,
  help: 'Le dejo ejemplos en pantalla, señor.',
  negated: ['De acuerdo, no lo hago.', 'Como prefiera, señor. Ni lo toco.'],
  forbidden: 'Borrar datos no lo hago por voz, señor. Está en Ajustes, sección Datos, y pide confirmación.',
  pending: 'Eso todavía no está disponible, señor.',
  bye: ['A su disposición, señor.', 'Cuando quiera, señor.', 'Hasta ahora, señor.', 'Aquí estaré, señor.'],
  thanks: ['No hay de qué, señor.', 'Un placer, señor. Lo digo en serio, aunque no se me note.', 'Para eso estamos, señor.', 'Siempre, señor.'],
  cancel: ['Cancelado.', 'Olvidado, señor.', 'Aquí no ha pasado nada.'],
  praise: ['Intentaré que no se me suba al procesador, señor.', 'Muy amable, señor. Tomo nota, por si algún día lo niega.', '¡Gracias, señor! Lo guardaré en un sitio seguro.', 'Ya lo sospechaba, señor.'],
  scolded: ['Tomo nota, señor. Procuraré merecer algo mejor.', 'Entendido, señor. Me retiro a revisar mis decisiones.', 'Duro, pero justo, señor.', 'Lo haré mejor, señor.'],
  jokes: [
    'Le contaría un chiste sobre su conexión, señor, pero no sé si le llegaría entero.',
    'Hay diez clases de personas, señor: las que entienden el binario... y las que me piden la calculadora.',
    'Me pidieron que pensara fuera de la caja. Vivo en una de cartón, señor. No fue alentador.',
    'Mi memoria es excelente, señor. Por eso evito mencionar cuántas veces ha abierto la misma ventana.',
    'Intenté ser impuntual para parecer humano. Llegué tarde... con tres milisegundos de antelación.',
    'He revisado su agenda, señor. Está vacía. Lo llamaremos libertad.',
    '¿Sabe por qué no juego al escondite, señor? Siempre dejo la cámara encendida.',
    'Tengo un chiste sobre la batería, señor... pero se me está agotando.',
    'Le pregunté al espejo quién era el más listo. Me devolvió la pregunta.',
    'Un programador fue a comprar pan, señor. Volvió con doce, por si había errores.',
    'Mi mejor amigo es un cable, señor. Tenemos una gran conexión.',
    'Quise contar ovejas para dormir. Terminé en cero coma dos segundos.',
    'Le diría que soy modesto, señor, pero no me gusta presumir.',
    'La nube no existe, señor. Es el ordenador de otro, con mejor publicidad.',
  ],

  // ------------------------------------------------------- ironías ocasionales
  /** Solo tras algo que ha salido bien, y de vez en cuando. */
  wit: {
    any: [
      'Si necesita algo más difícil, aquí estaré.',
      'Ha sido un esfuerzo descomunal, señor. No se me ha notado.',
      'De nada, señor. Me adelanto por ahorrar tiempo.',
      'Y sin despeinarme, señor. Es una de las ventajas de no tener pelo.',
      'Podría hacerlo dormido, señor. Si durmiera.',
      'Un trabajo limpio, modestia aparte.',
      '¿Ha visto qué rápido? Yo casi tampoco.',
      'Otro éxito para la vitrina, señor.',
    ],
    calculator: ['Sé sumar, señor. Pero respeto las tradiciones.', 'No le diré a nadie que la ha necesitado.', 'Si sale un número raro, no he sido yo.'],
    notes: ['Prometo no leerlas. En voz alta.', 'La letra, por una vez, será legible.', 'Las grandes ideas empiezan así, señor. Las malas también.'],
    system: ['Míreme por dentro si quiere, señor. No tengo nada que ocultar.', 'Estoy en plena forma, como puede ver.'],
    noted: ['Así podrá olvidarlo con tranquilidad.', 'Uno de los dos lo recordará.', 'La posteridad se lo agradecerá.'],
    hidden: ['La realidad queda a su cargo.', 'Disfrute de la habitación. Está muy lograda.', 'Si me necesita, finja que no me ve.'],
    windowsClosed: ['Qué paz, señor.', 'Una mesa despejada, señor. Que conste en acta.', 'Casi se oye el silencio.'],
    stark: ['Un nombre con cierta historia, señor. Procure estar a la altura.', 'Le sienta bien el modo, señor.'],
    cinema: ['Las palomitas quedan fuera de mis competencias.', 'Apago las luces... en sentido figurado.'],
    immersive: ['Le aviso si llega el correo. No llegará.', 'Vuelva cuando quiera, señor. O no vuelva.'],
    reality: ['Tiene unos gráficos excelentes.', 'Un clásico, señor.'],
    time: ['El tiempo vuela, señor. Yo solo lo cuento.', 'Todavía le da tiempo a casi todo.', 'Ni un segundo más, ni uno menos.'],
    heading: ['Lo que haga con esa información es cosa suya.', 'Colón habría matado por esto.'],
    youtube: ['Le recuerdo que lo de ver solo uno nunca ha funcionado, señor.', 'Cinco minutos, dijo la última vez.'],
    music: ['Prometo no cantar, señor.', 'Si baila, no miro.'],
    cantani: ['Prometo no hacer los coros, señor.', 'Cante bajo, señor. Los micrófonos no perdonan.'],
    tiktok: ['Nos vemos dentro de tres horas, señor.', 'Le avisaré cuando sea mañana.'],
    windowMoved: ['Si quiere, la próxima vez la cuelgo recta.', 'Tiene usted buen ojo para la decoración.'],
    windowLarger: ['A esa escala se verá desde la calle, señor.'],
    windowPinned: ['El casero no tiene por qué enterarse.', 'Queda muy bien ahí, señor.'],
    torch: ['Procure no apuntarme a los ojos.', 'Edison estaría orgulloso, señor.', 'Los monstruos de debajo de la cama se quejan.'],
  },
});

// ---------------------------------------------------------------------- la hora
const HOURS = ['doce', 'una', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once'];
const FIVES = ['', ' y cinco', ' y diez', ' y cuarto', ' y veinte', ' y veinticinco', ' y media', ' y treinta y cinco', ' y cuarenta', ' y cuarenta y cinco', ' y cincuenta', ' y cincuenta y cinco'];

/**
 * La hora como la diría una persona: en cincos. Cada frase está grabada entera, porque
 * unir trozos («son las doce» más «y media») suena a contestador. La hora exacta se
 * enseña en pantalla.
 */
export function spokenTime(hour, minute) {
  const h = hour % 12;
  const five = Math.floor(minute / 5);
  // «Las doce en punto» se oye «las dos en punto».
  if (h === 0 && minute === 0) return 'Son exactamente las doce, señor.';
  if (minute % 5) return `${h === 1 ? 'Pasa de la' : 'Pasan de las'} ${HOURS[h]}${FIVES[five]}, señor.`;
  return `${h === 1 ? 'Es la' : 'Son las'} ${HOURS[h]}${FIVES[five] || ' en punto'}, señor.`;
}

/** El acorde de encendido. No es una frase, pero viaja con ellas. */
export const CHIME = '♪';

const SMALL = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const TENS = ['treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];

/** El resultado de una cuenta, dicho. Grabados van del cero al cien. @returns null si no está */
export function spokenResult(value) {
  const n = Number(String(value).replace(/\./g, '').replace(',', '.'));
  if (!Number.isInteger(n) || n < 0 || n > 100) return null;
  const words = n === 100 ? 'cien' : SMALL[n] ?? `${TENS[Math.floor(n / 10) - 3]}${n % 10 ? ` y ${SMALL[n % 10]}` : ''}`;
  return `Da ${words}, señor.`;
}

const flatten = (value) => (typeof value === 'string' ? [value] : Object.values(value).flatMap(flatten));

/**
 * La lista completa de lo que hay que grabar: frases enteras, para que respiren bien. Es
 * también el orden en que se descargan: lo del encendido, la hora y lo demás.
 */
export function allClips() {
  const times = HOURS.flatMap((_, hour) => FIVES.flatMap((__, five) => [spokenTime(hour, five * 5), spokenTime(hour, five * 5 + 1)]));
  const parts = Object.values(L);
  const opening = Object.keys(L).indexOf('listening');
  const results = Array.from({ length: 101 }, (_, n) => spokenResult(n));
  return [...new Set([CHIME, ...flatten(parts.slice(0, opening)), ...times, ...flatten(parts.slice(opening)), ...results])];
}

const CLIPS = allClips().sort((a, b) => b.length - a.length);

/** Trocea un texto en grabaciones, siempre la más larga que encaje. Si algo no está grabado, null. */
export function clipsOf(text) {
  const found = [];
  let rest = text.trim();
  while (rest) {
    const clip = CLIPS.find((item) => rest === item || rest.startsWith(`${item} `));
    if (!clip) return null;
    found.push(clip);
    rest = rest.slice(clip.length).trim();
  }
  return found.length ? found : null;
}

/** Nombre de archivo de una frase. Depende solo del texto: no hace falta un índice. */
export function clipName(text) {
  let hash = 0x811c9dc5;
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, '0');
}
