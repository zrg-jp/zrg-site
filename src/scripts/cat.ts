// 画面の左下で寝ている猫。押すと起きて、カーソルを追いかける。動きの計算は src/lib/cat.ts。
import {
  advance,
  bedtime,
  canFollow,
  hasMoved,
  isAwake,
  keep,
  moved,
  needsFrame,
  poke,
  restore,
  toggle,
  type Cat,
  type Point,
  type Scene,
} from '../lib/cat.ts';
import { isCalm, isFine, need, recall, store } from './env.ts';
import { mew } from './sound.ts';
import { run } from './ticker.ts';

export function setupCat() {
  const el = need<HTMLElement>(document, '[data-cat]');
  const bedButton = need<HTMLButtonElement>(document, '[data-cat-bed]');

  /** 寝床の上の、猫の足もと */
  const bedPoint = (): Point => {
    const r = bedButton.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height * 0.78 };
  };
  const follow = () => canFollow({ fine: isFine(), calm: isCalm() });

  let pointer: Point | null = null;
  const scene = (): Scene => ({
    bed: bedPoint(),
    pointer,
    follow: follow(),
    width: document.documentElement.clientWidth,
    height: innerHeight,
  });

  let cat: Cat = restore(recall('cat'), bedPoint());
  let shown = '';

  const paint = () => {
    el.style.setProperty('--x', cat.x.toFixed(1));
    el.style.setProperty('--y', cat.y.toFixed(1));
    if (el.dataset.mode !== cat.mode) el.dataset.mode = cat.mode;
    el.dataset.face = String(cat.face);
    const awake = isAwake(cat);
    const label = awake ? '猫を寝床へ戻す' : '寝ている猫を起こす';
    if (shown !== label) {
      shown = label;
      bedButton.setAttribute('aria-label', label);
      bedButton.dataset.tip = awake ? '寝かせる' : '起こす';
    }
  };

  const step = (dt: number) => {
    const before = cat.mode;
    cat = advance(cat, scene(), dt);
    paint();
    if (before === 'home' && cat.mode === 'sleep') mew('sleep');
    return needsFrame(cat, scene());
  };
  const start = () => run(step);

  bedButton.addEventListener('click', () => {
    const was = cat.mode;
    cat = toggle(cat, bedPoint());
    store('cat', keep(cat));
    if (was === 'sleep') mew('wake');
    // 寝床にいたまま寝かせた時は、戻る道のりがないので、ここで鳴く
    if (was !== 'sleep' && cat.mode === 'sleep') mew('sleep');
    paint();
    start();
  });

  // カーソル。指（touch）の動きは追わない
  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      const at = { x: e.clientX, y: e.clientY };
      if (!hasMoved(pointer, at)) return;
      pointer = at;
      if (!isAwake(cat)) return;
      cat = moved(cat);
      start();
    },
    { passive: true },
  );
  // 画面の外へ出たら、止まったものとして昼寝を待つ
  document.documentElement.addEventListener('pointerleave', () => {
    pointer = null;
    if (isAwake(cat)) start();
  });

  // ページのどこをクリックしても、猫パンチ。寝床のボタンは除く
  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' || !isAwake(cat)) return;
    if ((e.target as Element).closest('[data-cat-bed]')) return;
    const next = poke(cat, { x: e.clientX, y: e.clientY }, follow());
    if (next === cat) return;
    cat = next;
    mew('swat');
    paint();
    start();
  });

  // Escape で寝床へ戻す。入力欄やダイアログの Escape は、そちらを優先する
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !isAwake(cat) || cat.mode === 'home') return;
    if ((e.target as Element).closest('input, textarea, dialog') || document.querySelector('dialog[open]')) return;
    cat = bedtime(cat, bedPoint());
    store('cat', keep(cat));
    // 歩いて戻る時は、着いて寝る時に鳴く
    if (cat.mode === 'sleep') mew('sleep');
    paint();
    start();
  });

  // 寝床は画面に固定なので、画面の大きさが変われば足もとも変わる
  addEventListener('resize', () => {
    cat = advance(cat, scene(), 0);
    paint();
  });
  addEventListener('pagehide', () => store('cat', keep(cat)));

  paint();
  if (cat.mode !== 'sleep') start();
}
