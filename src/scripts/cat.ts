// 寝床の猫の操作と音。動きの計算は src/lib/cat.ts、体つきは src/lib/cat-rig.ts、絵は cat-draw.ts。
import {
  WAKE_TIME,
  advance,
  asleep,
  bedtime,
  canFollow,
  goingHome,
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
import { UNIT, createRig, move, twitch, type Cue } from '../lib/cat-rig.ts';
import { FRAME, drawCat, type Coat } from './cat-draw.ts';
import { cssVar, isCalm, isFine, need, recall, store } from './env.ts';
import { watchOverlap } from './shy.ts';
import { mew } from './sound.ts';
import { run } from './ticker.ts';

/** 寝床の絵の中の、猫の足もと。幅と高さに対する割合 */
const SEAT = { x: 0.5, y: 0.5 };
const small = matchMedia('(max-width: 700px)');

export function setupCat() {
  const el = need<HTMLElement>(document, '[data-cat]');
  const canvas = need<HTMLCanvasElement>(el, 'canvas');
  const lip = need<SVGElement>(document, '[data-cat-lip]');
  const bedButton = need<HTMLButtonElement>(document, '[data-cat-bed]');
  const g = canvas.getContext('2d')!;

  const bedPoint = (): Point => ({
    x: bedButton.offsetLeft + bedButton.offsetWidth * SEAT.x,
    y: bedButton.offsetTop + bedButton.offsetHeight * SEAT.y,
  });
  const follow = () => canFollow({ fine: isFine(), calm: isCalm() });

  let pointer: Point | null = null;
  /** 指で触れた所。追いかけはしないが、しばらく見つめる */
  let touched: Point | null = null;
  let peek = false;
  /** 寝床が押す所に重なっている。戻って来る間は、入る所を見せる */
  let covering = false;
  let unit = UNIT;
  let coat = readCoat();
  let bed = bedPoint();
  const scene = (): Scene => ({
    bed,
    pointer,
    follow: follow(),
    width: document.documentElement.clientWidth,
    height: innerHeight,
  });
  const cue = (): Cue => ({ pointer: pointer ?? touched, peek, follow: follow(), calm: isCalm(), unit, random: Math.random });

  let cat: Cat = restore(recall('cat'), bed);
  const rig = createRig(cat);
  let shown = '';
  let placed = '';

  const fit = () => {
    unit = UNIT * (small.matches ? 0.7 : 1);
    const w = FRAME.side * 2 * unit;
    const h = (FRAME.up + FRAME.down) * unit;
    const k = Math.min(Math.max(devicePixelRatio, 1), 3);
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    canvas.style.cssText = `width:${w}px;height:${h}px;left:calc(50% - ${w / 2}px);bottom:${-FRAME.down * unit}px`;
  };

  const paint = () => {
    // 変わった時だけ書く。寝ている間に描いても、スタイルを計算し直させない
    const at = `${cat.x.toFixed(1)} ${cat.y.toFixed(1)}`;
    if (placed !== at) {
      placed = at;
      el.style.setProperty('--x', cat.x.toFixed(1));
      el.style.setProperty('--y', cat.y.toFixed(1));
    }
    if (el.dataset.mode !== cat.mode) el.dataset.mode = cat.mode;
    if (el.dataset.face !== String(cat.face)) el.dataset.face = String(cat.face);
    // 跳んで縁を越えるまでは、縁の後ろにいる
    lip.toggleAttribute('data-over', cat.inBed && (cat.mode !== 'hop' || cat.t < 0.24));
    const hidden = covering && !goingHome(cat);
    for (const e of [bedButton, lip]) e.toggleAttribute('data-shy', hidden);
    el.toggleAttribute('data-shy', hidden && cat.inBed);
    const k = canvas.width / (FRAME.side * 2);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(k, 0, 0, k, FRAME.side * k, FRAME.up * k);
    drawCat(g, rig, cat, coat, unit);
    const awake = isAwake(cat) && !goingHome(cat);
    const label = awake ? '猫を寝床へ戻す' : '寝ている猫を起こす';
    if (shown !== label) {
      shown = label;
      bedButton.setAttribute('aria-label', label);
      bedButton.dataset.tip = awake ? '寝かせる' : '起こす';
    }
  };

  let idle = 0;
  let scrolled = 0;
  addEventListener('scroll', () => (scrolled = performance.now()), { passive: true });
  const step = (dt: number) => {
    const before = cat.mode;
    const now = scene();
    cat = advance(cat, now, dt);
    const busy = move(rig, cat, cue(), dt);
    paint();
    if (before === 'hop' && cat.mode === 'sleep') mew('sleep');
    if (needsFrame(cat, now) || busy) return true;
    rest();
    return false;
  };
  const start = () => {
    clearTimeout(idle);
    run(step);
  };
  /** 操作された。次のコマを待たずに、今の状態を見た目と読み上げの名前に映す */
  const react = () => {
    paint();
    start();
  };
  /**
   * 止まっている間も、ときどき耳を振り、まばたきをする。それ以外の時間は何も描かない。
   * 眺めている間は描画のタイマーを止めておく約束なので、ここだけは 1 秒に十数回の setTimeout で足りる分だけ描く。
   */
  const rest = () => {
    clearTimeout(idle);
    if (isCalm()) return;
    const awake = cat.mode === 'sit';
    const wait = awake ? 2200 + Math.random() * 2600 : 8000 + Math.random() * 9000;
    idle = window.setTimeout(() => {
      // 見えない時と、読み進めている最中は、次の機会に回す
      if (document.hidden || (covering && cat.inBed) || performance.now() - scrolled < 1000) return rest();
      if (awake) rig.nextBlink = 0;
      if (!awake || Math.random() < 0.4) twitch(rig, Math.random() < 0.5 ? 1 : -1);
      fidget(awake ? 40 : 66);
    }, wait);
  };
  const fidget = (every: number) => {
    const busy = move(rig, cat, cue(), every / 1000);
    paint();
    if (busy) idle = window.setTimeout(fidget, every, every);
    else rest();
  };

  /** 動きを減らす設定では、起きる途中も、歩いて戻る途中も見せない */
  const skip = () => {
    if (isCalm()) cat = goingHome(cat) ? asleep(bed) : advance(cat, scene(), WAKE_TIME);
  };
  bedButton.addEventListener('click', () => {
    const was = cat;
    cat = toggle(cat, bed);
    // 寝かせた直後は、カーソルがまだ上にあっても、そのまま寝入る
    if (was.mode !== 'sleep') peek = false;
    skip();
    store('cat', keep(cat));
    if (was.mode === 'sleep') mew('wake');
    // 寝床にいたまま寝かせた時は、戻る道のりがないので、ここで鳴く
    if (was.mode !== 'sleep' && cat.mode === 'sleep') mew('sleep');
    react();
  });
  // 近づくと、耳を立てて薄目を開ける
  const notice = (near: boolean) => {
    if (peek === near) return;
    peek = near;
    if (cat.mode === 'sleep') start();
  };
  bedButton.addEventListener('pointerenter', (e) => e.pointerType !== 'touch' && notice(true));
  bedButton.addEventListener('pointerleave', () => notice(false));
  bedButton.addEventListener('focus', () => notice(bedButton.matches(':focus-visible')));
  bedButton.addEventListener('blur', () => notice(false));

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
  let forget = 0;
  addEventListener('pointerdown', (e) => {
    if (!isAwake(cat) || (e.target as Element).closest('[data-cat-bed]')) return;
    const at = { x: e.clientX, y: e.clientY };
    if (!isFine()) {
      // 指の端末では、触れた所を見つめるだけ
      touched = at;
      clearTimeout(forget);
      forget = window.setTimeout(() => {
        touched = null;
        start();
      }, 2500);
      return start();
    }
    const next = poke(cat, at, follow());
    if (next === cat) return;
    cat = next;
    mew('swat');
    react();
  });

  // Escape で寝床へ戻す。入力欄やダイアログの Escape は、そちらを優先する
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !isAwake(cat) || goingHome(cat)) return;
    if ((e.target as Element).closest('input, textarea, dialog') || document.querySelector('dialog[open]')) return;
    cat = bedtime(cat, bed);
    skip();
    store('cat', keep(cat));
    // 歩いて戻る時は、着いて寝る時に鳴く
    if (cat.mode === 'sleep') mew('sleep');
    react();
  });

  // 寝床は画面に固定なので、画面の大きさが変われば足もとも変わる
  addEventListener('resize', () => {
    bed = bedPoint();
    cat = advance(cat, scene(), 0);
    fit();
    paint();
  });
  // 昼夜と、レールの形で、毛の色と首輪の色が変わる
  new MutationObserver(() => {
    coat = readCoat();
    paint();
  }).observe(document.documentElement, { attributeFilter: ['data-light', 'data-shape'] });
  addEventListener('pagehide', () => store('cat', keep(cat)));

  fit();
  watchOverlap(
    () => ({ left: bedButton.offsetLeft, top: bedButton.offsetTop, width: bedButton.offsetWidth, height: bedButton.offsetHeight }),
    (over) => {
      covering = over;
      paint();
    },
    'main label, main textarea',
  );

  move(rig, cat, cue(), 0);
  paint();
  if (cat.mode === 'sleep') rest();
  else start();
}

function readCoat(): Coat {
  const c = (name: string) => cssVar(`--cat-${name}`);
  return {
    fur: c('fur'),
    shade: c('shade'),
    ginger: c('ginger'),
    dark: c('dark'),
    ink: c('ink'),
    pink: c('pink'),
    eye: c('eye'),
    pupil: c('pupil'),
    glint: c('glint'),
    collar: cssVar('--rail'),
    bell: c('bell'),
    floor: c('floor'),
  };
}
