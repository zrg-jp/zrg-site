// 404 の仕掛け。外れたレールをはめると、球が渡って「トップへ戻る」に当たる。
import { letters as split } from '../lib/phrase.ts';
import { isCalm, need } from './env.ts';
import { log } from './garage.ts';
import { bell, clack, pluck, setRoll, stopRoll, thud } from './sound.ts';
import { pull, run, type Spring } from './ticker.ts';

const root = need<HTMLElement>(document, '[data-lost]');
const svg = need<SVGSVGElement>(root, 'svg');
const piece = need<SVGGElement>(root, '[data-piece]');
const ball = need<SVGCircleElement>(root, '[data-lost-ball]');
const say = need<HTMLElement>(document, '[data-lost-say]');
const home = need<HTMLElement>(document, '[data-lost-home]');
const heading = need<HTMLElement>(document, 'h1.letters');

/** つながったら、見出しも「外れてます」のままにしない。文字を 1 枚ずつ替える（字数は同じ） */
function mend() {
  const next = ['レールが', 'つながった'];
  heading.setAttribute('aria-label', next.join(''));
  heading.querySelectorAll<HTMLElement>('.letters__row').forEach((row, r) => {
    const chars = split(next[r]);
    row.querySelectorAll<HTMLElement>('i').forEach((el, k) => {
      const put = () => (el.textContent = chars[k] ?? '');
      if (isCalm()) return put();
      el.animate([{ transform: 'rotateX(0)' }, { transform: 'rotateX(90deg)' }], { duration: 110, delay: (r * 5 + k) * 35, easing: 'ease-in' }).finished.then(() => {
        put();
        el.animate([{ transform: 'rotateX(-90deg)' }, { transform: 'rotateX(0)' }], { duration: 160, easing: 'ease-out' });
      });
    });
  });
}

const HOLE = { x: 410, y: 170, turn: (Math.atan2(60, 190) * 180) / Math.PI };
const REST = { x: 430, y: 268, turn: -14 };
const at = { x: { value: REST.x, speed: 0 }, y: { value: REST.y, speed: 0 }, turn: { value: REST.turn, speed: 0 } } satisfies Record<string, Spring>;
let goal = { ...REST };
let fixed = false;

const show = () => piece.setAttribute('transform', `translate(${at.x.value} ${at.y.value}) rotate(${at.turn.value})`);
const settle = (dt: number) => {
  if (isCalm()) {
    for (const k of ['x', 'y', 'turn'] as const) at[k].value = goal[k];
    show();
    return false;
  }
  const moving = (['x', 'y', 'turn'] as const).map((k) => pull(at[k], goal[k], dt, 420, 22, 0.05));
  show();
  return moving.includes(true);
};

// SVG の中の要素には touch-action が効かないので、つかんだ時のスクロールをここで止める
piece.addEventListener('touchstart', (e) => !fixed && e.preventDefault(), { passive: false });
let from: { px: number; py: number; x: number; y: number } | null = null;
piece.addEventListener('pointerdown', (e) => {
  if (fixed) return;
  piece.setPointerCapture(e.pointerId);
  from = { px: e.clientX, py: e.clientY, x: goal.x, y: goal.y };
  clack(0.4);
});
piece.addEventListener('pointermove', (e) => {
  if (!from) return;
  const k = 860 / svg.getBoundingClientRect().width;
  goal = { x: from.x + (e.clientX - from.px) * k, y: from.y + (e.clientY - from.py) * k, turn: REST.turn };
  // 近づくと、磁石のように向きがそろう
  const near = 1 - Math.min(Math.hypot(goal.x - HOLE.x, goal.y - HOLE.y) / 130, 1);
  goal.turn = REST.turn + (HOLE.turn - REST.turn) * near;
  run(settle);
});
const drop = () => {
  if (!from) return;
  from = null;
  if (Math.hypot(goal.x - HOLE.x, goal.y - HOLE.y) < 60) {
    goal = { ...HOLE };
    fixed = true;
    piece.style.cursor = 'default';
    thud(0.6);
    pluck(660, 0.3);
    log('外れたレールをつないだ');
    say.textContent = 'つながりました。球が渡ります。';
    mend();
    setTimeout(cross, isCalm() ? 0 : 350);
  } else {
    // 隙間から遠い所で離すと、元の場所へ落ちる
    goal = { ...REST };
    clack(0.3);
  }
  run(settle);
};
piece.addEventListener('pointerup', drop);
piece.addEventListener('pointercancel', drop);

const ROAD = [
  [34, 38],
  [170, 205],
  [300, 62],
  [410, 142],
  [600, 203],
  [840, 243],
];
function cross() {
  let i = 0;
  let t = 0;
  let speed = 120;
  const end = () => {
    stopRoll();
    bell(990, 0.3);
    say.textContent = 'つながりました。トップへ戻れます。';
    home.focus();
    if (!isCalm()) home.animate([{ translate: '0 0' }, { translate: '14px 0' }, { translate: '0 0' }], { duration: 420, easing: 'ease-out' });
  };
  if (isCalm()) {
    ball.setAttribute('cx', '840');
    ball.setAttribute('cy', '243');
    end();
    return;
  }
  run((dt) => {
    const [x0, y0] = ROAD[i];
    const [x1, y1] = ROAD[i + 1];
    const d = Math.hypot(x1 - x0, y1 - y0);
    // 下りで速くなり、上りで遅くなる。最初の坂の高さがあるので、山は越えられる
    speed = Math.max(130, speed + ((y1 - y0) / d) * 900 * dt);
    t += (speed * dt) / d;
    setRoll(speed / 160);
    if (t >= 1) {
      t = 0;
      i++;
      clack(0.25);
      if (i >= ROAD.length - 1) {
        end();
        return false;
      }
      return true;
    }
    ball.setAttribute('cx', String(x0 + (x1 - x0) * t));
    ball.setAttribute('cy', String(y0 + (y1 - y0) * t));
    return true;
  });
}
