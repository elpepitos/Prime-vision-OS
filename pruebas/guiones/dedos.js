const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await check()) return Date.now() - t || 1; } catch {} await wait(80); } return 0; };
const out = { sabe: window.__primeInfo.features };
out.ready = await until(() => document.documentElement.classList.contains('is-ready'), 40000);
for (const [k, v] of Object.entries({ bootSequence: false, startupVoice: false, ear: false, lastMode: 'reality', calibrated: false, handsLearned: true, fingertips: true })) pvos.settings.set(k, v);
document.querySelector('.power').click();
out.live = await until(() => pvos.camera.state === 'live', 15000);
out.medida = await until(() => pvos.diagnostics().status.native.drawn > 0, 40000);
await wait(12000); out.ritmo = [];
for (let i = 0; i < 6; i += 1) { const { camera, drawn, lateFrames, worstGap, dropped, shownAfter, handMs, hands } = pvos.diagnostics().status.native; out.ritmo.push({ camera, drawn, lateFrames, worstGap, dropped, shownAfter, handMs, hands }); await wait(1000); }
pvos.settings.set('handSkeleton', true);
await wait(8000);
const s = pvos.status();
out.nativo = pvos.diagnostics().status.native; out.native = s.native; out.hands = s.hands; out.modo = s.mode;
out.log = pvos.log.entries().map((e) => `${e.level} ${e.area} ${e.message} ${typeof e.detail === 'object' ? JSON.stringify(e.detail) : e.detail ?? ''}`);
return out;
