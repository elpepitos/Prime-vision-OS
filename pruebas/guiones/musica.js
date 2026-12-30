const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await check()) return Date.now() - t || 1; } catch {} await wait(80); } return 0; };
const out = { sesion: navigator.audioSession?.type ?? null };
out.ready = await until(() => document.documentElement.classList.contains('is-ready'), 40000);
for (const [k, v] of Object.entries({ bootSequence: false, startupVoice: false, ear: false, lastMode: 'spatial', calibrated: true, handsLearned: true, songsAllowed: true, lyricsAllowed: true, youtubeAllowed: true, lyrics: true })) pvos.settings.set(k, v);
document.querySelector('.power').click();
out.live = await until(() => pvos.camera.state === 'live', 15000);
const events = [];
addEventListener('message', (e) => { if (/youtube/.test(e.origin)) { try { const d = JSON.parse(e.data); if (d.event !== 'infoDelivery' || d.info?.playerState !== undefined || d.info?.currentTime > 0) events.push([Math.round(performance.now()), d.event, d.info?.playerState ?? null, d.info?.currentTime ?? null, d.event === 'onError' ? d.info : null]); } catch {} } });
out.ajustes = { songs: pvos.settings.get('songsAllowed'), youtube: pvos.settings.get('youtubeAllowed') };
out.version = pvos.status().version ?? document.querySelector('.version')?.textContent ?? null; out.direccion = location.href;
const track = () => { const s = pvos.status().media; return s && { status: s.status, muted: s.muted, error: s.error, posicion: Math.round(pvos.cantani.state.position ?? -1), linea: document.querySelectorAll('.lyric.is-active').length }; };
out.canciones = [];
for (const song of ['Bohemian Rhapsody Queen']) {
  const orden = await pvos.tools.execute('cantani.play', { song }, { source: 'voice' }).catch((e) => String(e));
  await wait(4000); const a = track(); await wait(5000);
  out.canciones.push({ song, orden: orden.value ?? orden, a, b: track() });
}
// Uno que su dueño deja ver en cualquier parte: dice si el teléfono deja sonar sin tocar.
const { createPlayer } = await import(new URL('src/apps/media/players.js', document.baseURI).href);
const libre = createPlayer('youtube'); document.body.append(libre.element); libre.element.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:99999;transform:none';
libre.load({ kind: 'video', id: 'aqz-KE-bpKQ' });
out.libre = { orden: await libre.play({ silently: false }) }; const t0 = libre.state.time; await wait(14000);
Object.assign(out.libre, { status: libre.state.status, muted: libre.state.muted, avanza: libre.state.time - t0, error: libre.state.error }); libre.destroy();
out.pantalla = { angulo: screen.orientation?.angle, tipo: screen.orientation?.type, vieja: window.orientation, nativa: pvos.status().native?.screen, muesca: getComputedStyle(document.documentElement).getPropertyValue('--safe-l') };
out.letra = [...document.querySelectorAll('.lyric, .lyrics *')].length; out.cantani = pvos.cantani?.state ?? null;
out.frames = [...document.querySelectorAll('iframe')].map((f) => ({ src: f.src.slice(0, 120), allow: f.allow }));
out.events = events.slice(0, 60);
out.texto = document.querySelector('.window')?.innerText?.slice(0, 600) ?? null;
out.log = pvos.log.entries().map((e) => `${e.level} ${e.area} ${e.message} ${typeof e.detail === 'object' ? JSON.stringify(e.detail) : e.detail ?? ''}`);
return out;
