// 寝床の猫がどこにいて、何をしているか。画面にも時間にも触れない純粋な計算で、
// 体つきは cat-rig.ts、絵は src/scripts/cat-draw.ts、操作と音は src/scripts/cat.ts が受け持つ。
//
//   sleep ──起こす──▶ wake ──▶ sit ◀──▶ walk（カーソルを追う）
//                              │ ▲         │
//                      止まって 4 秒│ │動いた   └─ 近くをクリック ──▶ swat ──▶ sit
//                              ▼ │
//                              nap
//   sit / walk ──ページをドラッグし始めた──▶ drag ──離した──▶ drop（置く）──▶ sit
//   寝床にいる猫は hop で跳んで出る。寝かせると home（歩いて戻る）──▶ hop ──▶ sleep

export interface Point {
  x: number;
  y: number;
}

export type Mode = 'sleep' | 'wake' | 'sit' | 'walk' | 'swat' | 'nap' | 'home' | 'hop' | 'drag' | 'drop';

/** ドラッグ中の付き合い方。毛糸玉を運ぶ、レンチで押す、軸にレンチを掛けて回す、眺める、のぞき込む */
export type Drag = 'carry' | 'push' | 'wrench' | 'watch' | 'peek';

/** つかんでいる部品の、画面での中心と大きさ（px）、回っている角度（ラジアン） */
export interface Part extends Point {
  w: number;
  h: number;
  turn: number;
}

/** レンチで押している所の、直前の位置と速さ。lean は押す向きで、-1 が上へ、1 が下へ */
interface Shove extends Point {
  vx: number;
  vy: number;
  lean: number;
}

interface Hop {
  from: Point;
  to: Point;
  /** 着いたら何をするか。寝床へ跳んだ時は sleep か sit、外へ跳んだ時は walk か home */
  then: 'sleep' | 'sit' | 'walk' | 'home';
}

export interface Cat {
  mode: Mode;
  /** 足もとの位置（画面の px）と速度（px/秒） */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 向き。1 が右 */
  face: 1 | -1;
  /** 今の状態になってからの秒数 */
  t: number;
  /** カーソルが止まっている秒数 */
  still: number;
  /** 着いてから立ち止まっている秒数。すぐには座らない */
  rest: number;
  /** 寝床の中にいる */
  inBed: boolean;
  /** 猫パンチの相手と、これまでに打った回数（左右の前足を交互に出す） */
  aim: Point | null;
  swats: number;
  hop: Hop | null;
  /** ドラッグに付き合っている間の種類。置き終わるまで残る */
  drag: Drag | null;
  shove: Shove | null;
}

export interface Scene {
  /** 寝床の中の、猫の足もとの位置 */
  bed: Point;
  /** ポインターの位置。画面の外やまだ動かしていない時は null */
  pointer: Point | null;
  /** 追いかけてよいか。細かく指せるポインターで、動きを減らす設定ではない時だけ */
  follow: boolean;
  /** ページの上で続いているドラッグ */
  drag: Drag | null;
  /** カーソルではなく、つかんだ部品そのものに付き合う時の、その部品 */
  part: Part | null;
  /** 猫の大きさの倍率。狭い画面では小さい */
  scale: number;
  width: number;
  height: number;
}

/** 起きて、あくびをして、座るまでの秒数 */
export const WAKE_TIME = 1.15;
/** 猫パンチの秒数。溜め、打つ、戻す */
export const SWAT_TIME = 0.48;
/** 寝床へ跳んで出入りする秒数。はじめの HOP_CROUCH 秒は身をかがめる */
export const HOP_TIME = 0.5;
export const HOP_CROUCH = 0.13;
const HOP_HEIGHT = 34;
/** カーソルが止まってから、うとうとするまで、昼寝するまでの秒数 */
export const DROWSY_AFTER = 2.5;
export const NAP_AFTER = 4;
/** 追いかける最高速度（px/秒）。近づくほどゆっくりになる */
export const SPEED = 620;
/** 遠くへ走り出す前に、身を沈める秒数と、そうする距離 */
const CROUCH = 0.12;
const DASH = 220;
/** 着いたとみなす距離と、離れたら歩き出す距離 */
export const ARRIVE = 5;
export const LEAVE = 30;
/** 着いてから座るまでの秒数 */
const REST = 0.25;
/** この距離より小さなカーソルの揺れは、動いたことにしない */
export const JITTER = 3;
/** カーソルから見た猫の足もと。少し後ろの斜め下 */
export const OFFSET: Point = { x: 44, y: 46 };
/** のぞき込む時の立ち位置。つかんでいる所を隠さない */
const PEEK_AT: Point = { x: 58, y: 58 };
/** レンチで押す時の立ち位置。レンチの長さだけ離れ、上へ押す時は下に、下へ押す時は上に寄る */
const PUSH_AT = { x: 64, y: 33, lean: 18 };
/** 歯車を回す時の、軸から見た足もと。前足がレンチに届く近さ */
const WRENCH_AT: Point = { x: 24, y: 28 };
/** 天体模型を眺める時、絵の横の縁から外へ出る幅。絵の下の角の脇に座る */
const SEAT_OUT = 20;
/** 猫パンチが届くとみなす、足もとからの距離（px） */
export const PUNCH_RANGE = 90;
/** 押したまま、これだけ動いたらドラッグとみなす（px） */
export const DRAG_FROM = 8;
/** くわえた物を放して、座るまでの秒数 */
export const DROP_TIME = 0.5;
/** 毛糸玉を運ぶ時の最高速度。駆け足にせず、トコトコ運ぶ */
const CARRY_SPEED = 430;
/** ドラッグ中に立ち止まった猫が、また動き出す距離 */
const SHUFFLE = 14;
/** レンチで押す間の最高速度と、押す位置から離れたとみなして走って追う距離 */
const PUSH_SPEED = 900;
const PUSH_FAR = 130;
/** 押す向きが、上から下へすっかり変わるまでに動く距離 */
const PUSH_TURN = 60;
/** 猫の大きさ（px）。画面の端から出さないための余白 */
export const SIZE = { w: 76, h: 72 };
/** 寝床の横の、跳んで出入りする場所 */
const DOORSTEP = 84;

export const asleep = (bed: Point): Cat => ({
  mode: 'sleep',
  x: bed.x,
  y: bed.y,
  vx: 0,
  vy: 0,
  face: 1,
  t: 0,
  still: 0,
  rest: 0,
  inBed: true,
  aim: null,
  swats: 0,
  hop: null,
  drag: null,
  shove: null,
});

export const isAwake = (cat: Cat) => cat.mode !== 'sleep';
/** 寝床へ戻る途中か */
export const goingHome = (cat: Cat) => cat.mode === 'home' || cat.hop?.then === 'sleep' || cat.hop?.then === 'home';

/** 追いかけてよい端末か。指の端末と、動きを減らす設定では追いかけない */
export const canFollow = (env: { fine: boolean; calm: boolean }) => env.fine && !env.calm;

/** 保存する値。寝床へ戻る途中は、寝かせたものとして保存する。初めての人は何も保存されておらず、寝たまま */
export const keep = (cat: Cat) => (cat.mode === 'sleep' || goingHome(cat) ? 'asleep' : 'awake');
export const wasAwake = (stored: string | null) => stored === 'awake';

const go = (cat: Cat, mode: Mode): Cat => ({ ...cat, mode, t: 0, rest: 0, drag: null, shove: null });
const stop = (cat: Cat): Cat => ({ ...cat, vx: 0, vy: 0 });

/** 保存から戻した猫。起きていた猫は、起きる動きを省いて寝床に座っている */
export const restore = (stored: string | null, bed: Point): Cat =>
  wasAwake(stored) ? go(asleep(bed), 'sit') : asleep(bed);

export const wake = (cat: Cat): Cat => (cat.mode === 'sleep' ? { ...go(cat, 'wake'), still: 0 } : cat);

/** 寝かせる。寝床にいるなら、その場で寝る */
export function bedtime(cat: Cat, bed: Point): Cat {
  if (cat.mode === 'sleep' || goingHome(cat)) return cat;
  if (cat.hop) return { ...cat, hop: { ...cat.hop, then: cat.hop.then === 'sit' ? 'sleep' : 'home' } };
  if (cat.inBed) return { ...asleep(bed), face: cat.face };
  return go(cat, 'home');
}

/** 寝床のボタンを押した時。寝ていれば起こし、起きていれば寝かせ、戻る途中なら引き止める */
export function toggle(cat: Cat, bed: Point): Cat {
  if (cat.mode === 'sleep') return wake(cat);
  if (!goingHome(cat)) return bedtime(cat, bed);
  if (cat.hop) return { ...cat, still: 0, hop: { ...cat.hop, then: cat.hop.then === 'sleep' ? 'sit' : 'walk' } };
  return { ...stop(go(cat, 'sit')), still: 0 };
}

const busy = (cat: Cat) => ['sleep', 'wake', 'home', 'hop', 'drag'].includes(cat.mode);

/** 前足を出してよい近さか。足もとの近くか、もうほとんど追いついている所 */
export const inReach = (cat: Cat, at: Point, scene: Scene) =>
  near(cat, at, PUNCH_RANGE) || near(cat, goal(cat, { ...scene, pointer: at })!, LEAVE);

/**
 * ページのどこかをクリックした。近ければ猫パンチをする。遠ければ空振りせず、そのまま追いかける。
 * 追いかけない時と、寝ている・起きる・戻る・ドラッグに付き合う途中は何もしない。
 */
export function poke(cat: Cat, at: Point, scene: Scene): Cat {
  if (!scene.follow || busy(cat)) return cat;
  if (!inReach(cat, at, scene)) return moved(cat);
  return { ...go(cat, 'swat'), still: 0, face: at.x >= cat.x ? 1 : -1, aim: at, swats: cat.swats + 1 };
}

/** 押した所から、ドラッグと言えるほど動いたか */
export const isDrag = (from: Point, to: Point) => Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_FROM;

/**
 * つかむと、毛糸玉を運ぶ以外の付き合い方をする部品。どこにも当てはまらなければ毛糸玉。
 * grabbed は、部品がポインターを実際につかんだ（capture した）時だけ当てはまる、という印。
 * stay は、カーソルを追わずに、部品のそばに居続ける、という印。
 * bar は、つかんだ所の代わりに押す、横に長い棒。横はカーソルに、縦は棒に合わせる。
 */
export interface Grip {
  parts: string;
  drag: Drag;
  grabbed?: boolean;
  stay?: boolean;
  bar?: string;
}
export const GRIPS: readonly Grip[] = [
  // レールの境目は広いので、つまみをつかめた時だけ
  { parts: '[data-edge]', drag: 'push', grabbed: true },
  // レースのつまみ。端まで動かした後は、カーソルではなく、つまみのそばに残る
  { parts: '[data-knob]', drag: 'push', stay: true },
  // シャッターの取っ手と下端の棒。どちらをつかんでも、棒を押して上げ下げする
  { parts: '[data-pull], [data-lift]', drag: 'push', bar: '[data-lift]' },
  { parts: '[data-gear]', drag: 'wrench', stay: true },
  // 天体模型
  { parts: '[data-view]', drag: 'watch', stay: true },
  // 折れ尺、字形の境目、シャッターの落書き
  { parts: '.ruler canvas, .glyphs__sheet, [data-shutter] canvas', drag: 'peek' },
];
/** つかんだ所に当てはまる付き合い方。within は、その部品の中か（grabbed なら、つかめたか）を答える */
export const gripOf = (within: (parts: string, grabbed: boolean) => boolean): Grip =>
  GRIPS.find(({ parts, grabbed }) => within(parts, grabbed === true)) ?? { parts: '', drag: 'carry' };

export const hasMoved = (from: Point | null, to: Point) => !from || Math.hypot(to.x - from.x, to.y - from.y) >= JITTER;

/** カーソルが動いた。止まっている時間を数え直し、昼寝していれば起こす */
export function moved(cat: Cat): Cat {
  if (cat.mode === 'sleep' || goingHome(cat)) return cat;
  return { ...(cat.mode === 'nap' ? go(cat, 'sit') : cat), still: 0 };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** ドラッグの相手。歯車と天体模型では、カーソルがどこへ行っても部品だけを見る */
export function partner(cat: Cat, scene: Scene): Point | null {
  if (cat.drag === 'wrench' || cat.drag === 'watch') return scene.part;
  return (cat.drag && scene.part) || scene.pointer;
}

/** 相手から見た、猫の足もと。x は相手から離れる向き */
function standAt(cat: Cat, scene: Scene): Point {
  const k = scene.scale;
  switch (cat.drag) {
    case 'push':
      return { x: PUSH_AT.x * k, y: (PUSH_AT.y - PUSH_AT.lean * (cat.shove?.lean ?? 0)) * k };
    case 'wrench':
      return { x: WRENCH_AT.x * k, y: WRENCH_AT.y * k };
    case 'watch':
      return { x: scene.part!.w / 2 + SEAT_OUT * k, y: scene.part!.h / 2 };
    case 'peek':
      return PEEK_AT;
    default:
      return OFFSET;
  }
}

/** 猫がいたい場所。相手の少し後ろの斜め下で、来た側にとどまる。画面の外へは出さない */
export function goal(cat: Cat, scene: Scene): Point | null {
  const p = partner(cat, scene);
  if (!p) return null;
  const side = cat.x <= p.x ? -1 : 1;
  const half = SIZE.w / 2;
  const off = standAt(cat, scene);
  return {
    x: clamp(p.x + side * off.x, half, Math.max(half, scene.width - half)),
    y: clamp(p.y + off.y, SIZE.h, Math.max(SIZE.h, scene.height - 6)),
  };
}

/** 寝床の横の、跳んで出入りする場所。相手が上にいるほど、少し奥に立つ */
export const doorstep = (bed: Point, toward: Point): Point => ({
  x: bed.x + DOORSTEP,
  y: bed.y + clamp((toward.y - bed.y) * 0.05, -12, 6),
});

const jump = (cat: Cat, to: Point, then: Hop['then']): Cat => ({
  ...stop(go(cat, 'hop')),
  face: to.x >= cat.x ? 1 : -1,
  hop: { from: { x: cat.x, y: cat.y }, to, then },
});

/** 跳んでいる間の、地面からの高さ（px） */
export function height(cat: Cat): number {
  if (cat.mode !== 'hop') return 0;
  const p = clamp((cat.t - HOP_CROUCH) / (HOP_TIME - HOP_CROUCH), 0, 1);
  return HOP_HEIGHT * 4 * p * (1 - p);
}

/** 目標へ寄せる。速さは残りの距離で決まり、急には変わらない */
function chase(cat: Cat, to: Point, dt: number, top = SPEED, eager = 4.2): Cat {
  const dx = to.x - cat.x;
  const dy = to.y - cat.y;
  const d = Math.hypot(dx, dy);
  const crouching = cat.t < CROUCH && d > DASH && Math.hypot(cat.vx, cat.vy) < 60;
  const want = crouching ? 0 : clamp(d * eager, 34, top);
  const grip = 1 - Math.exp(-dt * 9);
  let vx = cat.vx + ((d ? dx / d : 0) * want - cat.vx) * grip;
  let vy = cat.vy + ((d ? dy / d : 0) * want - cat.vy) * grip;
  // 目標を通り過ぎない
  const step = Math.hypot(vx, vy) * dt;
  if (step > d) {
    vx *= d / step;
    vy *= d / step;
  }
  const face = Math.abs(vx) > 24 ? (vx > 0 ? 1 : -1) : cat.face;
  return { ...cat, x: cat.x + vx * dt, y: cat.y + vy * dt, vx, vy, face };
}

const near = (cat: Cat, to: Point, within: number) => Math.hypot(to.x - cat.x, to.y - cat.y) <= within;

/** すべりながら止まる */
function slide(cat: Cat, dt: number): Cat {
  const slow = Math.exp(-dt * 12);
  return { ...cat, x: cat.x + cat.vx * dt, y: cat.y + cat.vy * dt, vx: cat.vx * slow, vy: cat.vy * slow };
}

/** 押している所の動きを感じ取る。速さは少しならし、向きは、ある程度動いてから変える */
function feel(cat: Cat, at: Point, dt: number): Shove {
  const was = cat.shove ?? { ...at, vx: 0, vy: 0, lean: 0 };
  const soft = Math.exp(-dt * 18);
  const gain = dt > 0 ? (1 - soft) / dt : 0;
  const speed = (v: number, moved: number) => clamp(v * soft + moved * gain, -PUSH_SPEED, PUSH_SPEED);
  return {
    x: at.x,
    y: at.y,
    vx: speed(was.vx, at.x - was.x),
    vy: speed(was.vy, at.y - was.y),
    lean: clamp(was.lean + ((at.y - was.y) * 2) / PUSH_TURN, -1, 1),
  };
}

/** レンチがつまみから離れないよう、つまみと同じ速さで進みながら、押す位置へ寄せる */
function shoveAlong(cat: Cat, to: Point, dt: number): Cat {
  const { vx: fx, vy: fy } = cat.shove!;
  let [wx, wy] = [fx + (to.x - cat.x) * 9, fy + (to.y - cat.y) * 9];
  const over = Math.max(1, Math.hypot(wx, wy) / PUSH_SPEED);
  [wx, wy] = [wx / over, wy / over];
  const hold = 1 - Math.exp(-dt * 24);
  const vx = cat.vx + (wx - cat.vx) * hold;
  const vy = cat.vy + (wy - cat.vy) * hold;
  return { ...cat, x: cat.x + vx * dt, y: cat.y + vy * dt, vx, vy };
}

/** ドラッグに付き合って動く。着いたら、小さな動きでは足を動かさず、相手の方を向く */
function accompany(cat: Cat, scene: Scene, dt: number): Cat {
  const p = partner(cat, scene);
  const next: Cat = { ...cat, still: cat.still + dt, shove: cat.drag === 'push' && p ? feel(cat, p, dt) : null };
  const to = goal(next, scene);
  if (!p || !to) return { ...slide(next, dt), rest: cat.rest + dt };
  const face = Math.abs(p.x - cat.x) > SHUFFLE ? (p.x > cat.x ? 1 : -1) : cat.face;
  if (cat.drag === 'push' && near(cat, to, PUSH_FAR)) return { ...shoveAlong(next, to, dt), face, rest: cat.rest + dt };
  // 歯車では前足がレンチに届くよう、立つ所をきちんと合わせる
  const slack = cat.rest > 0 && cat.drag !== 'wrench' ? SHUFFLE : ARRIVE;
  if (near(cat, to, slack)) return { ...slide(next, dt), face, rest: cat.rest + dt };
  if (cat.drag === 'carry') return chase({ ...next, rest: 0 }, to, dt, CARRY_SPEED);
  // 運ぶ時のほかは、相手から目を離さず、後ずさりもする
  const walked = chase({ ...next, rest: 0 }, to, dt, SPEED, 7);
  return near(cat, p, 150) ? { ...walked, face } : walked;
}

/** 1 コマが長くても走り方が変わらないよう、細かく刻む */
const STEP = 1 / 60;

/** dt 秒ぶん進める */
export function advance(cat: Cat, scene: Scene, dt: number): Cat {
  let next = cat;
  for (let left = dt; left > STEP + 1e-9; left -= STEP) {
    next = tick(next, scene, STEP);
    dt = left - STEP;
  }
  return tick(next, scene, dt);
}

/** ドラッグに付き合い始めるか。寝床の中の猫は、先に跳んで出る */
const joins = (cat: Cat, scene: Scene) => scene.drag !== null && scene.follow && !cat.inBed;
const join = (cat: Cat, scene: Scene): Cat => ({ ...go(cat, 'drag'), drag: scene.drag, still: 0 });

function tick(cat: Cat, scene: Scene, dt: number): Cat {
  const next: Cat = { ...cat, t: cat.t + dt };
  // 画面の大きさが変わって寝床が動いても、中の猫は寝床にいる
  if (cat.inBed && cat.mode !== 'hop') Object.assign(next, scene.bed);
  switch (cat.mode) {
    case 'sleep':
      return next;
    case 'wake':
      return next.t >= WAKE_TIME ? go(next, 'sit') : next;
    case 'swat': {
      // 走っている最中に打った時は、すべりながら止まる
      const slid = slide(next, dt);
      return next.t >= SWAT_TIME ? stop(go(slid, 'sit')) : slid;
    }
    case 'nap':
      return { ...next, still: cat.still + dt };
    case 'drag':
      if (scene.drag && scene.follow) return accompany(next, scene, dt);
      return { ...go(next, 'drop'), drag: cat.drag, still: 0 };
    case 'drop': {
      // 置き終わる前に次のドラッグが始まったら、すぐ付き合う
      if (joins(cat, scene)) return join(next, scene);
      const slid = slide(next, dt);
      return next.t >= DROP_TIME ? stop(go(slid, 'sit')) : slid;
    }
    case 'hop': {
      const { from, to, then } = cat.hop!;
      const p = clamp((next.t - HOP_CROUCH) / (HOP_TIME - HOP_CROUCH), 0, 1);
      const at = { x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p };
      if (next.t < HOP_TIME) return { ...next, ...at };
      const intoBed = then === 'sleep' || then === 'sit';
      // 着地のつぶれが溜めを兼ねるので、続けて走る時は、もう一度かがまない
      const landed: Cat = { ...go(next, then), ...at, t: then === 'walk' ? CROUCH : 0, hop: null, inBed: intoBed };
      return then === 'sleep' ? { ...asleep(scene.bed), face: cat.face, swats: cat.swats } : landed;
    }
    case 'home': {
      const step = doorstep(scene.bed, cat);
      // 寝床のすぐそばにいれば、回り込まずに跳び込む
      if (near(cat, step, 8) || near(cat, scene.bed, DOORSTEP)) return jump(next, scene.bed, 'sleep');
      return chase(next, step, dt);
    }
    case 'sit': {
      if (joins(cat, scene)) return join(next, scene);
      // 追いかけない時は昼寝もしないので、眠気をためない
      const still = scene.follow ? cat.still + dt : 0;
      const to = scene.follow ? goal(cat, scene) : null;
      if (to && !near(cat, to, cat.inBed ? DOORSTEP : LEAVE)) {
        return cat.inBed ? jump(next, doorstep(scene.bed, to), 'walk') : go(next, 'walk');
      }
      const p = scene.pointer;
      const face = scene.follow && p && Math.abs(p.x - cat.x) > 14 ? (p.x > cat.x ? 1 : -1) : cat.face;
      const sleepy = still >= NAP_AFTER && next.t >= 0.8;
      return sleepy ? { ...go(next, 'nap'), still } : { ...next, still, face };
    }
    case 'walk': {
      if (joins(cat, scene)) return join(next, scene);
      const still = cat.still + dt;
      const to = scene.follow ? goal(cat, scene) : null;
      const walked: Cat = { ...(to ? chase(next, to, dt) : { ...next, vx: 0, vy: 0 }), still };
      if (to && !near(walked, to, ARRIVE)) return { ...walked, rest: 0 };
      const rest = cat.rest + dt;
      return rest >= REST ? stop(go(walked, 'sit')) : { ...walked, vx: walked.vx * 0.7, vy: walked.vy * 0.7, rest };
    }
  }
}

/** 次のコマも進める必要があるか。座っていて昼寝を待つ間も数える。昼寝・睡眠・追いかけない時と、つかんだまま手が止まった時は止める */
export function needsFrame(cat: Cat, scene: Scene): boolean {
  if (cat.mode === 'sleep' || cat.mode === 'nap') return false;
  // つかんだまま手が止まれば、猫も落ち着く。動けば pointermove がまた呼ぶ
  if (cat.mode === 'drag') return cat.still < NAP_AFTER || Math.hypot(cat.vx, cat.vy) > 1;
  return cat.mode !== 'sit' || scene.follow;
}
