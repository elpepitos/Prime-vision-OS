const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await check()) return Date.now() - t || 1; } catch {} await wait(80); } return 0; };
const out = {}; const estados = {}; const native = () => webkit.messageHandlers.prime;
const foto = (id, name = id) => native().postMessage({ cmd: 'web.photo', id, name }).catch((e) => String(e));
out.ready = await until(() => document.documentElement.classList.contains('is-ready'), 40000);
const before = window.__prime; window.__prime = (type, data) => { if (type === 'web') estados[data.id] = data; before(type, data); };
// Nada de pellizcos: aquí solo se mira cómo cargan.
for (const [k, v] of Object.entries({ bootSequence: false, startupVoice: false, ear: false, hands: false, lastMode: 'spatial', calibrated: true, handsLearned: true, whatsappSeen: true, discordSeen: true })) { try { pvos.settings.set(k, v); } catch {} }
for (const id of ['whatsapp', 'instagram']) {
  await pvos.tools.execute('windows.open', { app: id }).catch((e) => { out[`error-${id}`] = String(e); });
  if (!estados[id]) await native().postMessage({ cmd: 'web.open', id, url: id === 'whatsapp' ? 'https://web.whatsapp.com/' : 'https://www.instagram.com/', width: 940, desktop: id === 'whatsapp', own: id !== 'whatsapp' }).then((r) => { out[`directo-${id}`] = r; }, (e) => { out[`directo-${id}`] = String(e); });
  for (const s of [12, 25, 45]) { await wait(s === 12 ? 12000 : s === 25 ? 13000 : 20000); await foto(id, `${id}-${s}`); out[`${id}-${s}`] = estados[id]; }
}
return out;
