// 歯車の列。1 つを手で回すと、残りも歯数の比で回る。
import { TRAIN } from '../lib/gears.ts';
import { isCalm, need, watchVisible } from './env.ts';
import { find, gears, log, on } from './garage.ts';
import { tick } from './sound.ts';

const root = need<HTMLElement>(document, '[data-gears]');
const svg = need<SVGSVGElement>(root, 'svg');
const parts = [...root.querySelectorAll<SVGGElement>('[data-gear]')];
const shades = [...root.querySelectorAll<SVGPathElement>('[data-gear-shade]')];
const seen = watchVisible(root, (v) => v && draw());

let teeth = 0;
function draw() {
  if (!seen.visible) return;
  parts.forEach((g, i) => {
    const { x, y, phase, ratio } = TRAIN[i];
    const angle = (phase + gears.turned * ratio * 360).toFixed(2);
    g.setAttribute('transform', `translate(${x} ${y}) rotate(${angle})`);
    // 影は、回っても同じ向きに落ちる
    shades[i].setAttribute('transform', `translate(${x + 9} ${y + 14}) rotate(${angle})`);
  });
  const now = Math.floor(gears.turned * TRAIN[0].teeth);
  if (now !== teeth) tick();
  teeth = now;
}
on('turn', draw);

let held: { i: number; angle: number; speed: number; time: number; moved: number } | null = null;
const angleAt = (e: PointerEvent, i: number) => {
  const box = svg.getBoundingClientRect();
  const k = 900 / box.width;
  const x = (e.clientX - box.left) * k - TRAIN[i].x;
  const y = (e.clientY - box.top) * k - TRAIN[i].y;
  return Math.atan2(y, x) / (Math.PI * 2);
};

function nudge() {
  if (isCalm()) gears.move(0.08);
  else gears.push(0.5);
}

// 歯車に触れた指は、スクロールに取られない。touch-action は、Chromium では SVG の内側の要素に効かず、外側の <svg> に付けると歯車以外の所でもスクロールできなくなる。
// 取られると、縦へ動いた時点で pointercancel が来て、歯車も、付き合っている猫も止まる。歯車から始まった指だけ、touchstart で止める
svg.addEventListener(
  'touchstart',
  (e) => {
    if (e.target instanceof Element && e.target.closest('[data-gear]')) e.preventDefault();
  },
  { passive: false },
);

parts.forEach((g, i) => {
  g.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    g.setPointerCapture(e.pointerId);
    held = { i, angle: angleAt(e, i), speed: 0, time: e.timeStamp, moved: 0 };
    root.dataset.held = '';
  });
  g.addEventListener('pointermove', (e) => {
    if (!held || held.i !== i) return;
    const now = angleAt(e, i);
    let d = now - held.angle;
    if (d > 0.5) d -= 1;
    if (d < -0.5) d += 1;
    const amount = d / TRAIN[i].ratio;
    const dt = Math.max((e.timeStamp - held.time) / 1000, 0.001);
    held.speed = held.speed * 0.6 + (amount / dt) * 0.4;
    held.angle = now;
    held.time = e.timeStamp;
    held.moved += Math.abs(amount);
    gears.move(amount);
  });
  const drop = (e: PointerEvent) => {
    if (!held) return;
    const tap = held.moved < 0.004;
    const { speed } = held;
    held = null;
    delete root.dataset.held;
    if (tap && e.type === 'pointercancel') return;
    if (tap) nudge();
    else gears.push(speed);
    find('gear');
    log('歯車を回した');
  };
  g.addEventListener('pointerup', drop);
  g.addEventListener('pointercancel', drop);
});

// 球が届いて電気がつくと、歯車がひと回りする
on('lit', (zone) => zone.contains(root) && gears.push(0.9));

// 取っ手を持てない人・キーボードだけの人のための、ひと押し。動きを減らす設定では角度を直接変える
need<HTMLButtonElement>(root, '[data-gear-push]').addEventListener('click', () => {
  nudge();
  find('gear');
  log('歯車を回した');
});
