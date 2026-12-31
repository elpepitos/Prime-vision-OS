const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await check()) return Date.now() - t || 1; } catch {} await wait(80); } return 0; };
const out = {}; const estados = {}; const native = () => webkit.messageHandlers.prime;
out.ready = await until(() => document.documentElement.classList.contains('is-ready'), 40000);
const before = window.__prime; window.__prime = (type, data) => { if (type === 'web') estados[data.id] = data; before(type, data); };
for (const [k, v] of Object.entries({ bootSequence: false, startupVoice: false, ear: false, lastMode: 'spatial', calibrated: true, handsLearned: true, whatsappSeen: true, discordSeen: true })) pvos.settings.set(k, v);
document.querySelector('.power').click();
out.live = await until(() => pvos.camera.state === 'live', 15000);
out.inicio = [...document.querySelectorAll('.app-tile .app-name')].map((e) => e.textContent);
await wait(5000);
const go = (cmd, args) => native().postMessage({ cmd, ...args });
const foto = (id, name = id) => native().postMessage({ cmd: 'web.photo', id, name }).catch((e) => String(e));
out.webs = {};
for (const id of ['whatsapp', 'tiktok', 'discord', 'instagram']) {
  const r = await pvos.tools.execute('windows.open', { app: id }).catch((e) => String(e));
  out.webs[id] = { abrir: r.ok ?? r, carga: await until(() => estados[id] && !estados[id].loading, 25000) };
  await wait(9000);
  out.webs[id].estado = estados[id]; out.webs[id].foto = await foto(id);
  await pvos.tools.execute('windows.close', { app: id }).catch(() => {});
}
// Internet: escribir como se dicta, enviar y pulsar.
await pvos.tools.execute('windows.open', { app: 'web' });
await until(() => estados.web && !estados.web.loading, 20000); await wait(2500);
out.escribe = await pvos.tools.execute('notes.append', { text: 'receta de mofongo', typed: true }).catch((e) => String(e));
await wait(1500);
out.envia = await pvos.tools.execute('site.send').catch((e) => String(e));
await wait(7000); out.busqueda = estados.web; await foto('web', 'busqueda');
out.baja = await pvos.tools.execute('site.scroll', { by: 0.7 }).catch((e) => String(e)); await wait(2500);
await pvos.tools.execute('windows.close', { app: 'web' });
// YouTube: buscar, pulsar un resultado y ver si suena.
await pvos.tools.execute('windows.open', { app: 'youtube' });
await until(() => estados.youtube && !estados.youtube.loading, 25000); await wait(3000);
out.busca = await pvos.tools.execute('youtube.search', { query: 'big buck bunny' }).catch((e) => String(e));
await wait(10000); out.resultados = estados.youtube;
const hole = document.querySelector('.site-hole').getBoundingClientRect();
const tapAt = async (fx, fy) => { const at = { clientX: hole.left + hole.width * fx, clientY: hole.top + hole.height * fy, pointerId: 9001, bubbles: true, isPrimary: true, pointerType: 'touch' }; const e = document.querySelector('.site-hole'); e.dispatchEvent(new PointerEvent('pointerdown', at)); await wait(120); e.dispatchEvent(new PointerEvent('pointerup', at)); };
await foto('youtube', 'yt-resultados'); await tapAt(0.4, 0.55); await wait(12000); out.video = estados.youtube;
await go('web.front', { id: 'youtube' }); await wait(7000);
const s = pvos.status(); out.native = s.native;
out.log = pvos.log.entries().map((e) => `${e.level} ${e.area} ${e.message} ${typeof e.detail === 'object' ? JSON.stringify(e.detail) : e.detail ?? ''}`);
return out;
