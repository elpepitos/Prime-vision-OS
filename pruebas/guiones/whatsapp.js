const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await check()) return Date.now() - t || 1; } catch {} await wait(80); } return 0; };
const out = { pasos: [] }; const id = 'whatsapp'; const ask = (cmd, args) => webkit.messageHandlers.prime.postMessage({ cmd, id, ...args }).catch((e) => String(e));
out.ready = await until(() => document.documentElement.classList.contains('is-ready'), 40000);
for (const [k, v] of Object.entries({ bootSequence: false, startupVoice: false, ear: false, hands: false, lastMode: 'spatial', calibrated: true, handsLearned: true, whatsappSeen: true })) { try { pvos.settings.set(k, v); } catch {} }
document.querySelector('.power').click();
out.live = await until(() => pvos.camera.state === 'live', 15000); await wait(3000);
out.abrir = await pvos.tools.execute('windows.open', { app: id }).catch((e) => String(e));
const look = async (name) => { const d = await ask('web.words'); await ask('web.photo', { name }); out.pasos.push([name, d.href, d.text, d.spots]); return d; };
// Como lo haría una persona: bajar hasta el botón y pellizcarlo.
const press = async (what) => { let d = await ask('web.words'); for (let i = 0; i < 4; i += 1) { const s = d.spots?.find(([t]) => what.test(t)); if (s && s[2] > 0.05 && s[2] < 0.95) { const r = await ask('web.tap', { x: s[1], y: s[2] }); out.pasos.push(['pulsar', s, r]); return true; } await ask('web.scroll', { x: 0.5, y: 0.5, by: 0.4 }); await wait(1200); d = await ask('web.words'); } out.pasos.push(['no está', String(what), d.spots]); return false; };
await wait(16000); await look('wa-1');
await press(/continue|continuar/i); await wait(16000); await look('wa-2');
await press(/phone number|número de teléfono/i); await wait(7000); await look('wa-3');
await ask('web.front', {}); await wait(9000);
return out;
