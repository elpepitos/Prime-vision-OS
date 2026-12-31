const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await check()) return Date.now() - t || 1; } catch {} await wait(80); } return 0; };
const out = {}; const ask = (cmd, args) => webkit.messageHandlers.prime.postMessage({ cmd, ...args }).catch((e) => String(e));
out.ready = await until(() => document.documentElement.classList.contains('is-ready'), 40000);
out.sabe = window.__primeInfo.features;
const url = 'https://web.whatsapp.com/';
for (const [id, args] of Object.entries({
  grande: { width: 1280, desktop: true, own: false }, propio: { width: 940, desktop: true, own: true }, movil: { width: 940, desktop: false, own: false },
})) {
  out[id] = { abrir: await ask('web.open', { id, url, ...args }) };
  await wait(16000); out[id].dice = await ask('web.words', { id }); await ask('web.photo', { id, name: id });
  await ask('web.close', { id });
}
return out;
