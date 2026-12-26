// 寝床の猫の操作と音。動きの計算は src/lib/cat.ts、体つきは src/lib/cat-rig.ts、絵は cat-draw.ts。
import {
  UNIT,
  WAKE_TIME,
  advance,
  asleep,
  bedtime,
  canErrand,
  canFollow,
  canRoam,
  drift,
  goingHome,
  gripOf,
  hasMoved,
  isAwake,
  isDrag,
  keep,
  keepIn,
  lifted,
  moved,
  needsFrame,
  partner,
  poke,
  restore,
  toggle,
  warping,
  type Cat,
  type Drag,
  type Part,
  type Point,
  type Scene,
} from '../lib/cat.ts';
import { createRig, move, twitch, type Cue } from '../lib/cat-rig.ts';
import { FRAME, drawCat, drawPuff, type Coat } from './cat-draw.ts';
import { cssVar, isCalm, isFine, need, recall, store } from './env.ts';
import { watchOverlap } from './shy.ts';
import { mew, paw } from './sound.ts';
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

  /** 寝床の、いまの画面での位置。引っ込んでいる間の translate は、寝床の居場所ではないので除く */
  const bedPoint = (): Point => {
    const r = bedButton.getBoundingClientRect();
    // translate は 'none'、'0px'（1 値）、'0px 130px'（2 値）のどれでも返る。読めない値は 0 として、四角そのものを正とする
    const [dx = 0, dy = 0] = getComputedStyle(bedButton)
      .translate.split(/\s+/)
      .map((v) => (/^-?[\d.]+px$/.test(v) ? parseFloat(v) : 0));
    return { x: r.left - dx + r.width * SEAT.x, y: r.top - dy + r.height * SEAT.y };
  };
  /** 画面の、猫が立てる範囲の右端と下端。スマホのアドレスバーが伸び縮みしても、見えている範囲に合わせる */
  const viewW = () => Math.min(document.documentElement.clientWidth, visualViewport ? visualViewport.offsetLeft + visualViewport.width : Infinity);
  const viewH = () => (visualViewport ? visualViewport.offsetTop + visualViewport.height : innerHeight);
  /** 細かく指せるポインターを使っているか。最初は端末の種類で決め、実際に触れたポインターの種類で切り替える */
  let fine = isFine();
  const follow = () => canFollow({ fine, calm: isCalm() });
  const roam = () => canRoam({ fine, calm: isCalm() });

  let pointer: Point | null = null;
  /** 指で触れた所。追いかけはしないが、しばらく見つめる */
  let touched: Point | null = null;
  let peek = false;
  /** 寝床が押す所に重なっている。戻って来る間は、入る所を見せる */
  let covering = false;
  /** 押したままのポインターと、それがドラッグになった時の付き合い方 */
  let press: { id: number; at: Point; target: Element } | null = null;
  let drag: Drag | null = null;
  /** カーソルを追わずに、そばに居続ける部品か、引っ張る棒 */
  let held: { el: Element; bar: boolean } | null = null;
  /** 指で触れた要素と、その中の位置。毎コマ、要素の今の位置から行き先を取り直すので、スクロールされても同じ所へ向かう */
  let errand: { el: Element; dx: number; dy: number } | null = null;
  const tapAt = (): Point | null => {
    if (!errand) return null;
    const { el, dx, dy } = errand;
    const r = el.isConnected && el.getClientRects().length ? el.getBoundingClientRect() : null;
    const at = r && { x: r.left + dx, y: r.top + dy };
    // 消えた、隠れた、画面の外へ出た。空振りせず、その場に座る
    if (!at || at.x < 0 || at.y < 0 || at.x > viewW() || at.y > viewH()) {
      errand = null;
      return null;
    }
    return at;
  };
  let unit = UNIT;
  let coat = readCoat();
  let bed = bedPoint();
  const scene = (): Scene => ({
    bed,
    pointer,
    follow: follow(),
    touch: roam(),
    tap: tapAt(),
    drag,
    part: held && partOf(held.el, held.bar ? pointer : null),
    scale: unit / UNIT,
    width: viewW(),
    height: viewH(),
  });
  const shutter = need<HTMLDialogElement>(document, '[data-shutter]');
  const cue = (now = scene()): Cue => ({
    pointer: pointer ?? now.tap ?? touched,
    partner: partner(cat, now),
    part: now.part,
    peek,
    follow: follow(),
    calm: isCalm(),
    unit,
    // シャッターへの落書きは、スプレーの音がする
    noisy: drag === 'peek' && shutter.open,
    random: Math.random,
  });

  let cat: Cat = restore(recall('cat'), bed);
  const rig = createRig(cat);
  let shown = '';
  let placed = '';

  /** 閉まったシャッターは、ページのいちばん手前に出る。外にいる猫は、さらにその手前に立たせる */
  let raised = false;
  const raise = (again = false) => {
    const out = isAwake(cat) && !goingHome(cat) && (!cat.inBed || cat.mode === 'hop');
    const want = shutter.open && out;
    if (typeof el.showPopover !== 'function' || (want === raised && !again)) return;
    try {
      if (raised) el.hidePopover();
      if (want) el.showPopover();
      raised = want;
    } catch {
      // 非表示の間などで拒まれても、動きは止めない。次の機会にやり直す
      raised = false;
    }
  };
  new MutationObserver(() => raise(true)).observe(shutter, { attributeFilter: ['open'] });

  let sized = '';
  const fit = () => {
    unit = UNIT * (small.matches ? 0.7 : 1);
    const w = FRAME.side * 2 * unit;
    const h = (FRAME.up + FRAME.down) * unit;
    const k = Math.min(Math.max(devicePixelRatio, 1), 3);
    // 大きさが同じなら触らない。canvas の幅を書き直すと、中の絵が消える
    if (sized === `${w} ${h} ${k}`) return;
    sized = `${w} ${h} ${k}`;
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    canvas.style.cssText = `width:${w}px;height:${h}px;left:calc(50% - ${w / 2}px);bottom:${-FRAME.down * unit}px`;
  };

  const paint = () => {
    // 変わった時だけ書く。寝ている間に描いても、スタイルを計算し直させない
    // 寝床にいる間は、いつ描いても寝床の足もとに合わせる（寝床が先に動いても、猫だけが取り残されない）
    const seat = cat.inBed && cat.mode !== 'hop' ? bed : cat;
    const at = `${seat.x.toFixed(1)} ${seat.y.toFixed(1)}`;
    if (placed !== at) {
      placed = at;
      el.style.setProperty('--x', seat.x.toFixed(1));
      el.style.setProperty('--y', seat.y.toFixed(1));
    }
    if (el.dataset.mode !== cat.mode) el.dataset.mode = cat.mode;
    if ((el.dataset.drag ?? null) !== cat.drag) {
      if (cat.drag) el.dataset.drag = cat.drag;
      else delete el.dataset.drag;
    }
    raise();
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
    const warp = warping(cat);
    g.save();
    if (warp) g.scale(warp.size, warp.size);
    drawCat(g, rig, cat, coat, unit);
    g.restore();
    if (warp) drawPuff(g, warp.puff, coat);
    const awake = isAwake(cat) && !goingHome(cat);
    const label = awake ? '猫を寝床へ戻す' : '寝ている猫を起こす';
    if (shown !== label) {
      shown = label;
      bedButton.setAttribute('aria-label', label);
    }
  };

  let idle = 0;
  let scrolled = 0;
  let top = scrollY;
  addEventListener(
    'scroll',
    () => {
      const by = scrollY - top;
      top = scrollY;
      const quiet = performance.now() - scrolled > 1000;
      scrolled = performance.now();
      // つかんだまま手を止めていても、部品が動けばついて行く
      if (held) return start();
      // 外で起きている猫は、紙と一緒に流されてから、カーソルのそばへ戻る
      const was = cat;
      cat = drift(cat, by, scene());
      if (cat !== was) return start();
      // 流されない猫は、動き始めに一度だけ耳を振る。読み進める邪魔をしないよう、待機中と同じく、少ないコマ数で描く
      // 指の端末で外にいる猫は、流されずに画面の中にいるまま、耳を振る
      const here = cat.mode === 'sleep' || cat.mode === 'nap' || (cat.mode === 'sit' && (cat.inBed || roam()));
      if (!by || !quiet || !here || isCalm() || (covering && cat.inBed)) return;
      twitch(rig, Math.random() < 0.5 ? 1 : -1);
      if (needsFrame(cat, scene())) return;
      clearTimeout(idle);
      idle = window.setTimeout(fidget, 0, 66);
    },
    { passive: true },
  );
  const step = (dt: number) => {
    const before = cat.mode;
    const swats = cat.swats;
    const now = scene();
    cat = advance(cat, now, dt);
    // 打った（用が済んだ）、戻る、ドラッグに付き合う、寝た。触れた所へ向かうのはやめる
    if (errand && ((cat.mode === 'swat' && before !== 'swat') || goingHome(cat) || cat.mode === 'drag' || cat.mode === 'warp' || cat.mode === 'sleep')) errand = null;
    if (cat.swats !== swats) mew('swat');
    const busy = move(rig, cat, cue(now), dt);
    paint();
    if (before === 'hop' && cat.mode === 'sleep') mew('sleep');
    if (before !== cat.mode && cat.drag === 'carry') paw(cat.mode === 'drag' ? 'pick' : 'put');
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

  /** 触れたポインターの種類で、入力の体系（カーソルを追う／指で触れる）を切り替える。ペンは細かく指せるので、カーソルと同じ */
  const sense = (e: PointerEvent) => {
    // ブラウザーが画面の隅に出す、動いていないマウスの合図では、切り替えない
    if (e.type === 'pointermove' && e.pointerType === 'mouse' && e.movementX === 0 && e.movementY === 0) return;
    if (fine === (e.pointerType !== 'touch')) return;
    fine = !fine;
    pointer = null;
    errand = null;
    letGo();
    start();
  };
  // 部品が先に止めても届くよう capture で聞く。見るだけで、元の操作は何も止めない
  const quiet = { capture: true, passive: true };
  // カーソル。指（touch）は追わず、部品をつかんだ間だけ、その動きに付き合う
  addEventListener(
    'pointermove',
    (e) => {
      sense(e);
      const at = { x: e.clientX, y: e.clientY };
      if (press?.id === e.pointerId) {
        // ボタンを離したことを知らされないまま、戻ってきた
        // 離したことを知らされない、はマウスだけ。指（touch）の pointermove は、触れている間も buttons が 0 の端末がある
        if (lifted(e.pointerType, e.buttons)) letGo();
        else if (!drag && isAwake(cat) && (follow() || roam()) && isDrag(press.at, at)) {
          const { target } = press;
          const grip = gripOf((parts, grabbed) => {
            const part = target.closest(parts);
            return part !== null && (!grabbed || part.hasPointerCapture(e.pointerId));
          });
          // 空白のドラッグは、指ではページのスクロールなので、毛糸玉を運ばない
          if (follow() || grip.drag !== 'carry') {
            drag = grip.drag;
            errand = null;
            const el = grip.bar ? document.querySelector(grip.bar) : grip.stay ? target.closest(grip.parts) : null;
            held = el && { el, bar: grip.bar !== undefined };
          }
        }
      }
      if (!fine) {
        // 指は、ドラッグに付き合っている間だけ追う。昼寝していれば起こす
        if (!drag) return;
        pointer = at;
        cat = moved(cat);
        return start();
      }
      if (!hasMoved(pointer, at)) return;
      pointer = at;
      if (!isAwake(cat)) return;
      cat = moved(cat);
      start();
    },
    quiet,
  );
  // 画面の外へ出たら、止まったものとして昼寝を待つ
  document.documentElement.addEventListener('pointerleave', () => {
    pointer = null;
    if (isAwake(cat)) start();
  });

  // 近くをクリックすると猫パンチ、押したまま動かすとドラッグに付き合う。寝床のボタンは除く
  let forget = 0;
  const letGo = () => {
    press = null;
    if (!drag) return;
    drag = null;
    held = null;
    // 指を離したら、そこへは行かず、その場に座る
    if (!fine) pointer = null;
    start();
  };
  addEventListener(
    'pointerdown',
    (e) => {
      sense(e);
      const target = e.target;
      if (!(target instanceof Element) || !isAwake(cat) || !e.isPrimary || e.button !== 0 || target.closest('[data-cat-bed]')) return;
      const at = { x: e.clientX, y: e.clientY };
      press = { id: e.pointerId, at, target };
      if (fine) return;
      // 指の端末では、触れた所をしばらく見つめる
      touched = at;
      clearTimeout(forget);
      forget = window.setTimeout(() => {
        touched = null;
        start();
      }, 2500);
      start();
    },
    quiet,
  );
  addEventListener(
    'pointerup',
    (e) => {
      if (press?.id !== e.pointerId) return;
      const at = { x: e.clientX, y: e.clientY };
      const { target } = press;
      const click = !drag && !isDrag(press.at, at);
      letGo();
      if (!click) return;
      if (!fine) {
        // 指で触れた要素へ歩いて行き、着いたら猫パンチ。要素と、その中の位置を覚え、いまの位置は毎コマ取り直す
        if (!roam() || !isAwake(cat) || !canErrand(cat) || goingHome(cat) || !target.isConnected) return;
        const r = target.getBoundingClientRect();
        errand = { el: target, dx: at.x - r.left, dy: at.y - r.top };
        cat = moved(cat);
        return react();
      }
      const { swats } = cat;
      cat = poke(cat, at, scene());
      if (cat.swats !== swats) mew('swat');
      if (isAwake(cat)) react();
    },
    quiet,
  );
  addEventListener('pointercancel', (e) => press?.id === e.pointerId && letGo(), quiet);
  addEventListener('blur', letGo);

  // Escape で寝床へ戻す。入力欄やダイアログの Escape は、そちらを優先する
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !isAwake(cat) || goingHome(cat)) return;
    if ((e.target instanceof Element && e.target.closest('input, textarea, dialog')) || document.querySelector('dialog[open]')) return;
    cat = bedtime(cat, bed);
    skip();
    store('cat', keep(cat));
    // 歩いて戻る時は、着いて寝る時に鳴く
    if (cat.mode === 'sleep') mew('sleep');
    react();
  });

  // 寝床は画面に固定なので、画面の大きさが変われば足もとも変わる。スマホのアドレスバーの伸び縮みや拡大は、visualViewport が知らせる。
  // ただし iOS Safari は、アドレスバーの伸び縮みを scroll の最中に起こし、resize を遅らせたり落としたりする。スクロールでも毎回確かめる
  let relaying = 0;
  let layout = '';
  const relay = () => {
    relaying = 0;
    bed = bedPoint();
    const [w, h] = [viewW(), viewH()];
    // 寝床も画面の大きさも変わっていなければ、描き直さない（スクロールのたびに Canvas を作り直さない）
    const sig = `${bed.x.toFixed(1)} ${bed.y.toFixed(1)} ${w} ${h} ${devicePixelRatio} ${small.matches}`;
    if (sig === layout) return;
    layout = sig;
    const now = scene();
    // 中にいる猫は寝床の足もとへ、外にいる猫は今の画面の中へ
    cat = keepIn(advance(cat, now, 0), now);
    fit();
    paint();
    if (cat.mode !== 'sleep' && needsFrame(cat, now)) start();
  };
  const relayLater = () => (relaying ||= requestAnimationFrame(relay));
  addEventListener('resize', relayLater);
  // カーソルの端末では、寝床は画面の下に固定のままなので、スクロールでは確かめない（毎コマの寸法の読み取りになる）
  addEventListener('scroll', () => !fine && relayLater(), { passive: true });
  visualViewport?.addEventListener('resize', relayLater);
  visualViewport?.addEventListener('scroll', relayLater);
  // 昼夜と、レールの形で、毛の色と首輪の色が変わる
  new MutationObserver(() => {
    coat = readCoat();
    paint();
  }).observe(document.documentElement, { attributeFilter: ['data-light', 'data-shape'] });
  addEventListener('pagehide', () => store('cat', keep(cat)));

  fit();
  watchOverlap(
    () => {
      if (!bedButton.offsetWidth) return null;
      const at = bedPoint();
      const [w, h] = [bedButton.offsetWidth, bedButton.offsetHeight];
      return { left: at.x - w * SEAT.x, top: at.y - h * SEAT.y, width: w, height: h };
    },
    (over) => {
      covering = over;
      paint();
    },
    'main label, main textarea',
    // 記事の本文に重なっただけでは、寝床も猫も隠さない。押す所だけを避ける
    false,
  );

  move(rig, cat, cue(), 0);
  paint();
  if (cat.mode === 'sleep') rest();
  else start();
}

/** 部品の、今の画面での中心と大きさと角度。歯車は SVG の座標変換から、歯の出入りに左右されずに読む。棒は、カーソルの真上か真下の所。隠れている間は null */
function partOf(el: Element, along: Point | null): Part | null {
  if (!el.getClientRects().length) return null;
  const { x, y, width: w, height: h } = el.getBoundingClientRect();
  const m = el instanceof SVGGraphicsElement ? el.getScreenCTM() : null;
  return m ? { x: m.e, y: m.f, w, h, turn: Math.atan2(m.b, m.a) } : { x: along?.x ?? x + w / 2, y: y + h / 2, w, h, turn: 0 };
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
    yarn: c('yarn'),
    yarnShade: c('yarn-shade'),
    steel: c('steel'),
    steelShade: c('steel-shade'),
    floor: c('floor'),
  };
}
