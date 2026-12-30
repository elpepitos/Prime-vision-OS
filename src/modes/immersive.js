import { motionTouchNote } from '../core/capabilities.js';
import { anglesOf } from '../core/rotation.js';
import { angleDelta } from '../sensors/orientation.js';
import { button, h } from '../ui/dom.js';

const RAD = Math.PI / 180;
const FOV = 78;

// Generador con semilla: el cielo es siempre el mismo.
function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const next = random(20261229);
const STARS = Array.from({ length: 420 }, () => ({
  yaw: next() * 360,
  pitch: Math.asin(next()) / RAD,
  size: 0.45 + next() ** 5 * 1.1,
  warm: next() > 0.82,
}));
// Perfil de montañas: suma de ondas enteras para que cierre sin costura a 360°.
const RIDGE = Array.from({ length: 181 }, (_, i) => {
  const a = i * 2 * RAD;
  return 4 + 2.2 * Math.sin(3 * a + 1) + 1.4 * Math.sin(7 * a) + 0.8 * Math.sin(17 * a + 2) + 0.5 * Math.sin(31 * a);
});

const MOON = { yaw: 24, pitch: 12, size: 1.7 };

/** Lago de noche dibujado en el momento. Se mira girando la cabeza o arrastrando. */
export function createMode(ctx) {
  const canvas = h('canvas', { class: 'immersive-canvas' });
  const context = canvas.getContext('2d', { alpha: false });
  const enable = button({
    label: 'Mirar girando la cabeza',
    iconName: 'compass',
    showLabel: true,
    className: 'btn-line',
    onClick: () => ctx.run('sensors.enable'),
  });
  if (motionTouchNote()) enable.dataset.touch = motionTouchNote();
  const hint = h('div', { class: 'immersive-hint' }, h('p', { text: 'Arrastra para mirar alrededor' }), enable);

  let yaw = 0;
  let pitch = 6;
  let base = null;
  let drag = null;
  const off = [];

  const down = (event) => {
    drag = { x: event.clientX, y: event.clientY, yaw, pitch };
  };
  const move = (event) => {
    if (!drag) return;
    const scale = FOV / canvas.clientWidth;
    yaw = drag.yaw - (event.clientX - drag.x) * scale;
    pitch = Math.min(80, Math.max(-60, drag.pitch + (event.clientY - drag.y) * scale));
  };
  const up = () => {
    drag = null;
    base = null;
  };

  function draw() {
    const { width: w, height: hgt } = canvas;
    const turn = ctx.head.rotation();
    const pose = turn && anglesOf(turn);
    let roll = 0;
    if (pose && !drag) {
      base ??= { sensor: pose.yaw, yaw };
      yaw = base.yaw + angleDelta(base.sensor, pose.yaw);
      pitch = pose.pitch;
      roll = pose.roll ?? 0;
    }
    const focal = w / 2 / Math.tan((FOV / 2) * RAD);
    const horizon = hgt / 2 + Math.tan(Math.max(-75, Math.min(75, pitch)) * RAD) * focal;
    const reach = Math.hypot(w, hgt);

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = '#01050d';
    context.fillRect(0, 0, w, hgt);
    context.translate(w / 2, hgt / 2);
    context.rotate(roll * RAD);
    context.translate(-w / 2, -hgt / 2);

    const unit = w / 900;
    const across = (dx) => w / 2 + Math.tan(dx * RAD) * focal;

    // El cielo y, cabeza abajo y más oscuro, su reflejo.
    const paint = (mirror) => {
      const side = mirror ? -1 : 1;
      const above = (pitchAt, dx = 0) => horizon - (side * Math.tan(pitchAt * RAD) * focal) / Math.cos(dx * RAD);
      const sky = context.createLinearGradient(0, horizon - side * hgt * 1.1, 0, horizon);
      const tones = mirror ? ['#01040a', '#051427', '#164a63'] : ['#030716', '#0b2447', '#2f7f9c'];
      sky.addColorStop(0, tones[0]);
      sky.addColorStop(0.62, tones[1]);
      sky.addColorStop(1, tones[2]);
      context.fillStyle = sky;
      context.fillRect(-reach, mirror ? horizon : horizon - reach * 2, reach * 3, reach * 2);

      for (const star of STARS) {
        const dx = angleDelta(yaw, star.yaw);
        if (Math.abs(dx) > 62 || (mirror && star.size < 0.8)) continue;
        const y = above(star.pitch * 0.98, dx);
        if (y < -hgt || y > hgt * 2) continue;
        context.globalAlpha = mirror ? 0.28 : 1;
        context.fillStyle = star.warm ? '#ffe2bd' : '#d8f1ff';
        context.beginPath();
        context.arc(across(dx), y, star.size * unit * (mirror ? 1.3 : 1), 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;

      const moon = angleDelta(yaw, MOON.yaw);
      if (Math.abs(moon) < 70) {
        const [x, y, r] = [across(moon), above(MOON.pitch, moon), Math.tan(MOON.size * RAD) * focal];
        const glow = context.createRadialGradient(x, y, r * 0.6, x, y, r * 7);
        glow.addColorStop(0, mirror ? 'rgba(190,225,255,.16)' : 'rgba(190,225,255,.34)');
        glow.addColorStop(1, 'rgba(190,225,255,0)');
        context.fillStyle = glow;
        context.fillRect(x - r * 7, y - r * 7, r * 14, r * 14);
        context.fillStyle = '#eef5fc';
        if (mirror) {
          // El agua la estira y la deshace por los bordes.
          context.save();
          context.translate(x, y);
          context.scale(1, 2.4);
          const wet = context.createRadialGradient(0, 0, 0, 0, 0, r * 1.5);
          wet.addColorStop(0, 'rgba(226,238,250,.5)');
          wet.addColorStop(1, 'rgba(226,238,250,0)');
          context.fillStyle = wet;
          context.fillRect(-r * 1.5, -r * 1.5, r * 3, r * 3);
          context.restore();
        } else {
          context.beginPath();
          context.arc(x, y, r, 0, Math.PI * 2);
          context.fill();
        }
      }

      context.fillStyle = mirror ? '#03101c' : '#041827';
      context.beginPath();
      context.moveTo(-reach, horizon);
      for (let a = -62; a <= 62; a += 2) {
        const world = (((yaw + a) % 360) + 360) % 360;
        const i = Math.floor(world / 2);
        const f = world / 2 - i;
        context.lineTo(across(a), above(RIDGE[i] * (1 - f) + RIDGE[i + 1] * f));
      }
      context.lineTo(reach * 2, horizon);
      context.fill();
    };
    paint(false);
    paint(true);

    // Bruma en la orilla: separa el agua de la montaña.
    const mist = context.createLinearGradient(0, horizon - hgt * 0.07, 0, horizon + hgt * 0.09);
    mist.addColorStop(0, 'rgba(120,190,215,0)');
    mist.addColorStop(0.45, 'rgba(140,205,228,.3)');
    mist.addColorStop(1, 'rgba(120,190,215,0)');
    context.fillStyle = mist;
    context.fillRect(-reach, horizon - hgt * 0.07, reach * 3, hgt * 0.16);
  }

  return {
    enter() {
      ctx.backdrop.append(canvas);
      ctx.modeLayer.append(hint);
      this.layout();
      canvas.addEventListener('pointerdown', down);
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
      off.push(ctx.loop.add('immersive', draw, { fps: 30 }));
      const reflect = (status) => {
        enable.hidden = !['off', 'denied'].includes(status);
      };
      off.push(ctx.sensors.on('status', reflect));
      reflect(ctx.sensors.status);
      ctx.setBusy(true);
    },
    layout() {
      const ratio = Math.min(devicePixelRatio, ctx.getPixelRatio());
      const { width, height } = ctx.getStage();
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    },
    exit() {
      for (const fn of off.splice(0)) fn();
      canvas.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      canvas.width = 0;
      canvas.height = 0;
      canvas.remove();
      hint.remove();
      ctx.setBusy(false);
    },
  };
}
