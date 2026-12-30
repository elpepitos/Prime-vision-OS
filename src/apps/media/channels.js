/**
 * Canales para tener algo que ver sin pegar nada. Lo que sube un canal es una lista
 * pública («UU…»), y el reproductor oficial la abre sin cuenta ni clave.
 * Comprobadas una a una contra YouTube el 30 de diciembre de 2026.
 */
export const CHANNELS = Object.freeze([
  { id: 'UUyQqzYXQBUWgBTn4pw_fFSQ', title: 'AuronPlay', heard: /^(?:el )?auron ?play$|^auron$/ },
  { id: 'UUaY_-ksFSQtTGk0y1HA_3YQ', title: 'Ibai', heard: /^(?:a )?ibai(?: llanos)?$/ },
  { id: 'UUX6OQ3DkcsbYNE6H8uQQuVA', title: 'MrBeast', heard: /^(?:mr|mister|míster|m r) ?beast$|^mrbeast$/ },
  { id: 'UUXazgXDIYyWH-yXLAkcrFxw', title: 'elrubiusOMG', heard: /^(?:el )?rubius(?: ?omg)?$/ },
  { id: 'UUV4xOVpbcV8SdueDCOxLXtQ', title: 'Fernanfloo', heard: /^fernan ?(?:floo|flu|flo)$/ },
  { id: 'UUbdSYaPD-lr1kW27UJuk8Pw', title: 'QuantumFracture', heard: /^(?:quantum ?fracture|cuantum fracture|videos? de ciencia|ciencia)$/ },
  { id: 'UUT4Jg8h03dD0iN3Pb5L0PMA', title: 'DW Español', heard: /^(?:(?:las )?noticias|dw(?: español)?|de uve doble)$/ },
  { id: 'UUSJ4gkVC6NrvII8umztf0Ow', title: 'Lofi Girl', heard: /^lo ?fi(?: girl)?$|^musica (?:tranquila|para estudiar|relajante)$/ },
].map((item) => Object.freeze({ kind: 'list', ...item })));

/** @param clean texto ya normalizado: sin tildes ni signos */
export const channelNamed = (clean) => CHANNELS.find((item) => item.heard.test(clean)) ?? null;
