// ADR-20261226-1609
// ADR-20261223-1216
// ページを貫くレールと、そこを転がる球。スクロールは奪わず、読んでいる高さへ球が追いつく。
import { fromEnd, lengthOf, PIPE_GAP } from '../lib/chute.ts';
import { abovePath, EDGE_SPAN, edgePoints, pitch, toPath, type Dir, type Point } from '../lib/curve.ts';
import { readingLine, Route, type Leg } from '../lib/route.ts';
import { END_Y, KNOB_X, MAX_Y, MIN_Y, START_Y, WIDTH } from '../lib/track.ts';
import { isCalm, need, recall, store } from './env.ts';
import { bend, chute, emit, find, gears, journey, log, name, on, shape } from './garage.ts';
import { buzz, clack, pluck, relay, setRoll, stopRoll, thud } from './sound.ts';
import { pull, run, type Spring } from './ticker.ts';

interface Zone {
  el: HTMLElement;
  edge: HTMLElement;
  dir: Dir;
  tube: HTMLElement;
  above: SVGPathElement;
  rails: SVGPathElement[];
  paint: SVGElement;
  pegs: SVGGElement[];
  /** ページの左上から測った、境目の位置と大きさ */
  box: { left: number; y: number; w: number; h: number; tubeX: number };
  /** 塗り終えた割合。同じ値なら書き換えない */
  painted: number;
  points: Point[];
}

const RAIL = 6;
/** 境目を横切るのに使うスクロール量。画面の高さに対する割合 */
const SLOW = 0.16;
/** これより離れたら、間を飛ばす（ページ内リンクで移動した時） */
const JUMP = 2.2;
/** 最初の境目で待つ位置。左から 2 番目のつまみの上 */
const WAIT = 0.24;

export function setupLine() {
  const ball = need<HTMLElement>(document, '[data-ball]');
  const mark = need<HTMLElement>(ball, '[data-mark]');
  const box = document.querySelector<HTMLElement>('[data-spill]');
  const firstTube = document.querySelector('[data-first]');
  const zones: Zone[] = [...document.querySelectorAll<HTMLElement>('[data-zone]')].map((el) => ({
    el,
    edge: need<HTMLElement>(el, '[data-edge]'),
    dir: el.dataset.lane as Dir,
    tube: need<HTMLElement>(el, ':scope > [data-tube]'),
    above: need<SVGPathElement>(el, '.edge__above'),
    rails: [...el.querySelectorAll<SVGPathElement>('.edge [data-rail]')],
    paint: need<SVGElement>(el, '[data-paint]'),
    pegs: [...el.querySelectorAll<SVGGElement>('[data-peg]')],
    box: { left: 0, y: 0, w: 1, h: 1, tubeX: 0 },
    painted: -1,
    points: [],
  }));
  if (!zones.length) return;

  let radius = 16;
  let inset = 0.03;
  let route = new Route([], 0);
  let page = 1;
  let mouth: Point = { x: 0, y: 0 };

  let viewport = innerHeight;
  let top = scrollY;
  let guide: HTMLElement | undefined;
  let hintWidth = 0;
  let right = 0;
  let placeHint: (() => void) | undefined;

  // ばねで変わるのは道の形だけ。筒の横位置や案内の幅は配置が変わった時だけ読む。
  function measure() {
    top = scrollY;
    const left = scrollX;
    viewport = innerHeight;
    right = innerWidth;
    hintWidth = guide?.offsetWidth ?? 0;
    radius = ball.offsetWidth / 2;
    page = document.documentElement.scrollHeight;
    for (const z of zones) {
      const b = z.edge.getBoundingClientRect();
      const t = z.tube.getBoundingClientRect();
      z.box = { left: b.left, y: b.top + top, w: b.width, h: b.height, tubeX: t.left + left + t.width / 2 };
    }
    const middle = zones[0].box.tubeX;
    inset = Math.min(middle, zones[0].box.w - middle) / zones[0].box.w;
    if (box) {
      const b = box.getBoundingClientRect();
      mouth = { x: b.left + b.width / 2, y: b.top + top + b.height * 0.3 };
    }
    redraw();
  }

  /** レールの形が変わるたびに、境目の絵と球の道を作り直す */
  function redraw() {
    const lift = radius + RAIL;
    const legs: Leg[] = [];
    zones.forEach((z, i) => {
      const { w, h, y } = z.box;
      z.points = edgePoints(shape.soft, z.dir, inset);
      z.above.setAttribute('d', abovePath(z.points, 1000, 100));
      // ゴール側は筒の口があるので、レールを手前で止める
      const mouthAt = (radius * 1.15) / w;
      const rail = z.points.filter((p) => (z.dir === 'right' ? p.x < 1 - inset - mouthAt : p.x > inset + mouthAt));
      const d = toPath(rail, 1000, 100);
      for (const r of z.rails) r.setAttribute('d', d);
      z.pegs.forEach((peg, k) => {
        const p = z.points[Math.round((KNOB_X[k] / WIDTH) * (z.points.length - 1))];
        for (const c of peg.children) c.setAttribute('d', `M${(p.x * 1000).toFixed(1)} ${(p.y * 100).toFixed(1)}h.01`);
      });
      // 球の中心は、レールの面から垂直に浮かせる
      const px = z.points.map((p) => ({ x: p.x * w, y: p.y * h + y }));
      const path = px.map((p, k) => {
        const a = px[Math.max(k - 1, 0)];
        const b = px[Math.min(k + 1, px.length - 1)];
        const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const side = z.dir === 'right' ? 1 : -1;
        return { x: p.x + (side * (b.y - a.y) * lift) / d, y: p.y - (side * (b.x - a.x) * lift) / d };
      });
      const before = legs[legs.length - 1]?.points;
      const from = zones[i - 1];
      if (before && from) {
        // 筒は、前の境目の出口から、この境目のレールの始まりの PIPE_GAP 手前まで。下の口とレールの間を、球が通って落ちる
        const out = before[before.length - 1];
        const head = out.y + radius * 0.2;
        const foot = Math.max(head, px[0].y - PIPE_GAP);
        from.tube.style.top = `${head - from.box.y}px`;
        from.tube.style.height = `${foot - head}px`;
        // 球は、筒の中心線をまっすぐ落ちる。入口で中心へ寄り、口を出たら次のレールへ載る
        const cx = from.box.tubeX;
        const way = [out, { x: cx, y: Math.min(out.y + radius * 1.2, foot) }, { x: cx, y: foot }, path[0]];
        // 筒が短くて同じ点が続く時は、長さ 0 の区間を作らない
        legs.push({ kind: 'drop', points: way.filter((p, k) => !k || p.x !== way[k - 1].x || p.y !== way[k - 1].y) });
      } else if (before) legs.push({ kind: 'drop', points: [before[before.length - 1], path[0]] });
      legs.push({ kind: 'edge', points: path });
    });
    const last = legs[legs.length - 1].points;
    const end = last[last.length - 1];
    if (box)
      legs.push({
        kind: 'drop',
        points: [end, { x: end.x + (mouth.x - end.x) * 0.6, y: end.y + 4 }, { x: mouth.x, y: end.y + 24 }, mouth],
      });
    placeHint?.();
    route = new Route(legs, viewport * SLOW, page - 2);
    for (const z of zones) z.painted = -1;
    if (inChute) {
      // 落ちている途中で大きさが変わっても、筒の出口は新しいレールの始まりにある
      jumpTo(route.from);
      at = route.at(q);
      show();
    }
    run(step);
  }

  // --- 球 ---
  /** 球が追いかけている高さ。スクロールより少し遅れてついて来る */
  let q = -1;
  const reading: Spring = { value: 0, speed: 0 };
  const jumpTo = (next: number) => {
    q = reading.value = next;
    reading.speed = 0;
  };
  let angle = 0;
  let at: Point & { leg: number; t: number } = { x: 0, y: 0, leg: 0, t: 0 };
  let released = !firstTube;
  /** 筒から落ちてくる途中や、つついて跳ねた時の、レールからの高さ */
  let air = 0;
  let airSpeed = 0;
  /** ゴールの筒を通っている間。air は、筒の出口までの道のりになる */
  let inChute = false;
  /** 落下も跳ねもやめて、レールの上に置く */
  const settle = () => {
    inChute = false;
    air = airSpeed = 0;
  };
  /** 筒の中心線を落ちて、出口の手前からレールに載る位置へ寄る道 */
  const chuteWay = () => [...chute.points, { x: at.x, y: at.y }];
  let arrived = false;

  /** 読み始める前は、最初の境目の山の上で待つ。画面の下端に見えて、いまにも転がりそうに揺れる */
  const waiting = () => (firstTube ? route.from + (route.spans[0].to - route.from) * WAIT : route.from);
  const target = () => {
    if (firstTube && air > radius) return Math.max(q, route.from);
    return Math.min(Math.max(readingLine(top, viewport, page), waiting()), route.to);
  };

  function light(i: number, quiet: boolean) {
    const z = zones[i];
    if (!z || 'live' in z.el.dataset) return;
    z.el.dataset.live = quiet ? 'quiet' : '';
    zones[i + 1]?.edge.setAttribute('data-above-live', '');
    if (quiet) return;
    relay();
    emit('lit', z.el);
  }

  function paint(leg: number) {
    zones.forEach((z, i) => {
      const own = i * 2;
      const { w } = z.box;
      const done = leg > own ? 1 : leg < own ? 0 : z.dir === 'right' ? at.x / w : 1 - at.x / w;
      const rounded = Math.round(done * 1000) / 1000;
      if (z.painted === rounded) return;
      z.painted = rounded;
      const hide = `${((1 - rounded) * 100).toFixed(1)}%`;
      // 塗った所だけを見せる。上下は影と球のぶんだけ余らせる
      z.paint.style.clipPath = z.dir === 'right' ? `inset(-40% ${hide} -40% 0)` : `inset(-40% 0 -40% ${hide})`;
    });
  }

  function hitPeg(z: Zone, k: number) {
    pluck(pitch(shape.knobs[k]), 0.22);
    if (isCalm()) return;
    z.pegs[k].animate([{ strokeWidth: '34px' }, { strokeWidth: '' }], { duration: 300, easing: 'ease-out' });
  }

  function show() {
    const p = inChute ? fromEnd(chuteWay(), air) : { x: at.x, y: at.y - Math.max(air, 0) };
    ball.style.transform = `translate3d(${(p.x - radius).toFixed(1)}px, ${(p.y - radius).toFixed(1)}px, 0)`;
    mark.style.rotate = `${angle.toFixed(3)}rad`;
  }

  function step(dt: number): boolean {
    const goal = target();
    if (q < 0) jumpTo(firstTube && top < 40 ? route.from : goal);
    if (isCalm()) {
      // 動かさずに、いま読んでいる区画の入口へ置く
      settle();
      q = goal;
      const own = Math.max(0, route.spans.findLastIndex((s) => s.kind === 'edge' && s.from <= goal));
      at = { ...route.at(route.spans[own].to - 0.01), leg: own, t: 1 };
      paint(own + 1);
      show();
      note();
      return false;
    }
    const far = goal - q;
    if (Math.abs(far) > viewport * JUMP) jumpTo(goal - Math.sign(far) * viewport * 1.1);
    pull(reading, goal, dt, 70, 15.5, 0.2);
    q = Math.min(Math.max(reading.value, route.from), route.to);
    const before = at;
    at = route.at(q);
    const dx = at.x - before.x;
    const dy = at.y - before.y;
    const jumped = Math.abs(dy) > viewport;
    const onEdge = route.spans[at.leg].kind === 'edge';
    if (!jumped) angle += (onEdge ? dx : dx + dy * 0.35) / radius;

    if (air > 0 || airSpeed) {
      // 筒の下りでは、傾きのぶんだけ加速する
      const steep = inChute ? fromEnd(chuteWay(), air).dy : 1;
      airSpeed -= 3000 * steep * dt;
      air += airSpeed * dt;
      if (inChute) angle -= (airSpeed * dt * (1 - 0.65 * steep)) / radius;
      if (air <= 0) {
        air = 0;
        inChute = false;
        airSpeed = airSpeed < -260 ? -airSpeed * 0.34 : 0;
        clack(airSpeed ? 0.35 : 0.12, 1400);
      }
    }

    for (let i = 0; i < zones.length; i++) {
      const own = i * 2;
      const passed = at.leg > own || (at.leg === own && at.t > 0.97);
      if (passed) light(i, jumped || i * 2 < at.leg - 1);
      if (at.leg !== own || before.leg !== own || jumped) continue;
      KNOB_X.forEach((x, k) => {
        const t = x / WIDTH;
        if (before.t < t !== at.t < t) hitPeg(zones[i], k);
      });
    }
    // 球が出てくる前のレールは、まだどこも塗られていない
    paint(released ? at.leg : -1);
    ball.classList.toggle('is-waiting', !!firstTube && released && air === 0 && top < 40 && Math.abs(q - waiting()) < 1);
    show();

    const px = Math.hypot(dx, dy) / Math.max(dt, 0.001);
    if (onEdge && px > 60 && !jumped) setRoll(Math.min(px / 420, 5));
    else if (px < 40) stopRoll();

    const inBox = !!box && at.leg === route.spans.length - 1 && at.t > 0.985;
    if (inBox !== arrived) {
      arrived = inBox;
      ball.toggleAttribute('data-in', inBox);
      if (inBox) {
        thud(0.7);
        buzz(25);
        log('球が箱に着いた');
        box.dispatchEvent(new CustomEvent('zrg:arrive'));
      }
    }
    note();
    const moving = Math.abs(goal - q) > 0.2 || Math.abs(reading.speed) > 2 || air > 0 || airSpeed !== 0;
    if (!moving) stopRoll();
    return moving;
  }

  let zoneName = '';
  let percent = -1;
  function note() {
    const i = Math.min(Math.floor((at.leg + 1) / 2), zones.length) - 1;
    const el = zones[i]?.el;
    const label = el?.querySelector('[data-letters]')?.getAttribute('aria-label') ?? (el ? '最後のレール' : '出発台');
    journey.progress = (q - route.from) / Math.max(route.to - route.from, 1);
    journey.zone = label;
    const now = Math.round(Math.min(Math.max(journey.progress, 0), 1) * 100);
    if (now !== percent) emit('move', (percent = now));
    if (label === zoneName) return;
    // ヘッダーの下線を、球のいる区画へ移す
    const id = el?.closest<HTMLElement>('main > [id]')?.id;
    for (const a of document.querySelectorAll<HTMLAnchorElement>('.header nav a')) a.toggleAttribute('data-here', !!id && a.hash === `#${id}`);
    if (zoneName && el) log(`球が「${label}」に届いた`);
    zoneName = label;
  }

  /** 最初のレールへ球を出す。ゴールした時は筒の口から、先にスクロールした時は筒のまっすぐな所から落とす */
  function release(scrolled = false) {
    if (released && ball.hasAttribute('data-out')) return;
    released = true;
    ball.dataset.out = '';
    if (!isCalm() && chute.points.length && q <= waiting() + 1) {
      jumpTo(route.from);
      at = route.at(q);
      inChute = true;
      air = lengthOf(chuteWay().slice(scrolled ? chute.fall : 0));
      airSpeed = scrolled ? -300 : -520;
      // 前にいた所が一瞬見えないよう、すぐに置き直す
      show();
    }
    run(step);
  }
  on('goal', () => release());
  on('start', () => {
    // ページの上で転がし直した時は、出発台の球とページの球が 2 つ見えないようにする
    if (q > waiting() + 1 || !firstTube) return;
    ball.removeAttribute('data-out');
    released = false;
    settle();
  });
  // 筒とページのレールは別々に測り直すので、筒が動いた時にも球を中へ置き直す
  on('pipe', () => inChute && show());

  addEventListener(
    'scroll',
    () => {
      const last = top;
      top = scrollY;
      gears.push(Math.max(-0.12, Math.min(0.12, (top - last) / 2600)));
      if (!ball.hasAttribute('data-out')) release(true);
      run(step);
    },
    { passive: true },
  );
  ball.addEventListener('pointerdown', () => {
    if (isCalm() || air > 0) return;
    airSpeed = 620;
    air = 1;
    clack(0.5, 1300);
    emit('knock', { x: at.x, y: at.y - scrollY, power: 260 });
    run(step);
  });

  const showMark = () => (mark.textContent = name.mark);
  on('name', showMark);
  showMark();

  // --- 境目のつまみ。どこのつまみを動かしても、全部のレールが一緒に曲がる ---
  for (const z of zones) {
    const nearest = (e: PointerEvent | MouseEvent, reach: number) => {
      const b = z.edge.getBoundingClientRect();
      let best = -1;
      let near = reach;
      KNOB_X.forEach((x, k) => {
        const p = z.points[Math.round((x / WIDTH) * (z.points.length - 1))];
        const d = Math.hypot(b.left + p.x * b.width - e.clientX, b.top + p.y * b.height - e.clientY);
        if (d < near) {
          near = d;
          best = k;
        }
      });
      return best;
    };
    let held: { k: number; y: number; from: number; moved: boolean } | null = null;
    const mind = (k: number) => {
      z.pegs.forEach((p, i) => p.classList.toggle('is-near', i === k));
      z.edge.classList.toggle('is-held', k >= 0);
    };
    z.edge.addEventListener('pointermove', (e) => {
      if (!held) {
        if (e.pointerType === 'mouse') mind(nearest(e, 34));
        return;
      }
      const dy = e.clientY - held.y;
      if (Math.abs(dy) > 3) held.moved = true;
      if (!held.moved) return;
      // 境目の見た目の動きと指の動きがそろう量に直す
      const height = held.from - (dy / (z.box.h * EDGE_SPAN)) * (START_Y - END_Y);
      const k = held.k;
      const now = Math.min(MAX_Y, Math.max(MIN_Y, height));
      if (pitch(now) !== pitch(shape.knobs[k])) pluck(pitch(now), 0.2);
      bend(shape.knobs.map((v, i) => (i === k ? now : v)));
    });
    z.edge.addEventListener('pointerleave', () => !held && mind(-1));
    z.edge.addEventListener('pointerdown', (e) => {
      // 指でなぞった時はページのスクロールを優先し、軽く触れた時だけ click で受ける
      if (e.pointerType === 'touch' || e.button !== 0) return;
      const k = nearest(e, 34);
      if (k < 0) return;
      e.preventDefault();
      held = { k, y: e.clientY, from: shape.knobs[k], moved: false };
      z.edge.setPointerCapture(e.pointerId);
      clack(0.3);
    });
    const drop = () => {
      if (held?.moved) {
        find('rail');
        log(`境目のつまみでレールを曲げた（${shape.detour.toFixed(2)} 倍）`);
      }
      // click が後から来るので、動かした後かどうかは 1 拍だけ残す
      const moved = held?.moved;
      held = null;
      if (moved) z.edge.dataset.moved = '';
      setTimeout(() => delete z.edge.dataset.moved);
    };
    z.edge.addEventListener('pointerup', drop);
    z.edge.addEventListener('pointercancel', drop);
    z.edge.addEventListener('click', (e) => {
      if ('moved' in z.edge.dataset) return;
      const k = nearest(e, 30);
      if (k < 0) return;
      // 軽く押すと、低いつまみは高く、高いつまみは低く跳ぶ
      const next = shape.knobs[k] > 0.62 ? 0.2 : 1.05;
      bend(shape.knobs.map((v, i) => (i === k ? next : v)));
      pluck(pitch(next), 0.35);
      buzz(12);
      find('rail');
      log(`境目のつまみを押してレールを曲げた（${shape.detour.toFixed(2)} 倍）`);
    });
  }

  // --- 最初の境目のヒント。赤丸はタップで曲がることを、一度だけ知らせる ---
  if (!recall('hint-edge')) {
    const first = zones[0];
    const hint = document.createElement('p');
    guide = hint;
    hint.className = 'edge__hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = 'ここの赤丸でも曲げられます';
    first.edge.append(hint);
    const dismiss = () => {
      hint.remove();
      store('hint-edge', '1');
      io.disconnect();
      sizes.unobserve(hint);
      guide = undefined;
      placeHint = undefined;
    };
    /** つまみの赤丸（半径 13px、触れている間 18px）と重ならない位置。丸の最下点の下に置く */
    placeHint = () => {
      const b = first.box;
      const w = hintWidth;
      const pegs = KNOB_X.map((x) => {
        const p = first.points[Math.round((x / WIDTH) * (first.points.length - 1))];
        return { x: p.x * b.w, y: p.y * b.h };
      });
      // 2 番目のつまみの下を基本に、画面からはみ出さないよう左右を収める
      const left = Math.min(Math.max(pegs[1].x - w / 2, 8 - b.left), right - 8 - w - b.left);
      let top = pegs[1].y + 28;
      for (const p of pegs) if (p.x > left - 18 && p.x < left + w + 18) top = Math.max(top, p.y + 18 + 8);
      hint.style.setProperty('--hx', `${left.toFixed(1)}px`);
      hint.style.setProperty('--hy', `${top.toFixed(1)}px`);
    };
    // 案内の全体が画面に入ってから 8 秒だけ見せる。画面の外にいる間は数えない
    let remain = 8000;
    let started = 0;
    let timer = 0;
    const io = new IntersectionObserver(
      (entries) => {
        const e = entries[entries.length - 1];
        if (e.isIntersecting && e.intersectionRatio >= 0.98) {
          hint.dataset.on = '';
          if (!timer) {
            started = performance.now();
            timer = window.setTimeout(dismiss, remain);
          }
        } else if (timer) {
          clearTimeout(timer);
          timer = 0;
          remain -= performance.now() - started;
        }
      },
      { threshold: [0, 0.98] },
    );
    io.observe(hint);
    first.edge.addEventListener('pointerdown', dismiss, { once: true });
  }

  // --- 起動 ---
  // 主役の壁は、はじめから明るい
  zones[0].edge.setAttribute('data-above-live', '');
  if (isCalm()) zones.forEach((_, i) => light(i, true));
  if (!firstTube) ball.dataset.out = '';
  on('soft', redraw);
  addEventListener('resize', measure);
  const sizes = new ResizeObserver(measure);
  sizes.observe(document.body);
  sizes.observe(ball);
  for (const z of zones) {
    sizes.observe(z.el);
    sizes.observe(z.edge);
  }
  if (guide) sizes.observe(guide);
  if (box) sizes.observe(box);
  measure();
  // 途中から開いた時は、そこまでの照明を先に点けておく
  if (top > 40) release(true);
}
