// 寝床の猫がどこにいて、何をしているか。画面にも時間にも触れない純粋な計算で、
// 体つきは cat-rig.ts、絵は src/scripts/cat-draw.ts、操作と音は src/scripts/cat.ts が受け持つ。
//
//   sleep ──起こす──▶ wake ──▶ sit ◀──▶ walk（カーソルを追う）
//                              │ ▲         │
//                      止まって 4 秒│ │動いた   └─ 近くをクリック ──▶ swat ──▶ sit
//                              ▼ │
//                              nap
//   sit / walk ──ページをドラッグし始めた──▶ drag ──離した──▶ drop（置く）──▶ sit
//   sit / walk の間にページが動くと、紙の上に乗っているように流されて（drift）、歩いて戻る。
//   寝床にいる猫は hop で跳んで出る。寝かせると home（歩いて戻る）──▶ hop ──▶ sleep
import { BITE, WRENCH, gap } from './cat-wrench.ts';

export interface Point {
  x: number;
  y: number;
}

/** 長さの単位 1 あたりの px（PC の大きさ） */
export const UNIT = 1.12;
/** 画面を見下ろす角度。床に立つ猫を、少し上から見る */
export const PITCH = 0.36;

export type Mode = 'sleep' | 'wake' | 'sit' | 'walk' | 'swat' | 'nap' | 'home' | 'hop' | 'drag' | 'drop';

/** ドラッグ中の付き合い方。毛糸玉を運ぶ、くわえたレンチで引っ張る、軸に掛けたレンチをくわえて回る、眺める、のぞき込む */
export type Drag = 'carry' | 'pull' | 'wrench' | 'watch' | 'peek';

/** つかんでいる部品の、画面での中心と大きさ（px）、回っている角度（ラジアン） */
export interface Part extends Point {
  w: number;
  h: number;
  turn: number;
}

/** レンチをくわえて働く間の、立ち方。角度は 0 が右、π/2 が画面の下（手前）で、なめらかに増減し、一周しても戻さない */
export interface Haul extends Point {
  /** x、y は足もとの行き先。その速さ */
  vx: number;
  vy: number;
  /** 直前の、相手の位置と角度 */
  from: Point;
  gear: number;
  /** 相手から見た、くわえている口の向きと、体の向き、頭の向き */
  at: number;
  yaw: number;
  look: number;
  /** 相手のどちら側にいるか。つまみでは 1 が右で、つかみにきた側から替えない。歯車では、時計回りに回す側が 1 で、逆回りになると -1 へ移る */
  side: number;
  way: 1 | -1;
  /** つまみを引っ張る向き。-1 が上へ、1 が下へ。猫は、その向きの側に回り込む */
  lean: number;
  /** 歯車が回ったのに、まだ付いて行けていない角度と、逆向きに回った角度 */
  owe: number;
  back: number;
  /** そばに着いて、レンチを掛けている */
  on: boolean;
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
  haul: Haul | null;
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
/** つまみを引っ張る時、真横から上下へ回り込む角度。上へ引く時は少し上に、下へ引く時は少し下に回る */
const PULL_LIFT = 0.5;
/** 画面の端で、引く側に立てない時だけ、反対側へ大きく退く角度の倍率 */
const PULL_RETREAT = 2;
/** 引く向きが、上から下へすっかり変わるまでに動く距離。これより小さな往復では、猫は向きを変えない */
const PULL_TURN = 70;
/** 回り込む、いちばん速い速さ（ラジアン/秒） */
const PULL_SWING = 5;
/** 歯車のまわりを回る、いちばん速い速さ（ラジアン/秒）。これより速い分は、あとから追いつく */
const ORBIT_SPEED = 13;
/** 逆向きに、これだけ回したら、反対側へ回り込んで回し直す（ラジアン） */
const ORBIT_BACK = 0.16;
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
/** レンチをくわえている間の最高速度と、立つ所から離れたとみなして走って追う距離。歯車には、すぐそばまで寄る */
const HAUL_SPEED = 900;
const HAUL_FAR = 130;
const ORBIT_NEAR = 14;
/** ページと一緒に流される時の、足もとの上の端と、画面の下の端からはみ出す幅（px） */
const DRIFT = { top: 34, bottom: 30 };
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
  haul: null,
});

export const isAwake = (cat: Cat) => cat.mode !== 'sleep';
/** 寝床へ戻る途中か */
export const goingHome = (cat: Cat) => cat.mode === 'home' || cat.hop?.then === 'sleep' || cat.hop?.then === 'home';

/** 追いかけてよい端末か。指の端末と、動きを減らす設定では追いかけない */
export const canFollow = (env: { fine: boolean; calm: boolean }) => env.fine && !env.calm;

/** 保存する値。寝床へ戻る途中は、寝かせたものとして保存する。初めての人は何も保存されておらず、寝たまま */
export const keep = (cat: Cat) => (cat.mode === 'sleep' || goingHome(cat) ? 'asleep' : 'awake');
export const wasAwake = (stored: string | null) => stored === 'awake';

const go = (cat: Cat, mode: Mode): Cat => ({ ...cat, mode, t: 0, rest: 0, drag: null, haul: null });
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
 * bar は、つかんだ所の代わりに引っ張る、横に長い棒。横はカーソルに、縦は棒に合わせる。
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
  { parts: '[data-edge]', drag: 'pull', grabbed: true },
  // レースのつまみ。端まで動かした後は、カーソルではなく、つまみのそばに残る
  { parts: '[data-knob]', drag: 'pull', stay: true },
  // シャッターの取っ手と下端の棒。どちらをつかんでも、棒を引っ張って上げ下げする
  { parts: '[data-pull], [data-lift]', drag: 'pull', bar: '[data-lift]' },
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

/**
 * ページが by だけ動いた（下へ読み進めると正）。寝床の外で起きている猫は、紙に乗っているように一緒に流される。
 * 画面の外へは、頭か足が見えるところまで。戻りは、いつもの追いかけに任せる
 */
export function drift(cat: Cat, by: number, scene: Scene): Cat {
  if (!scene.follow || cat.inBed || (cat.mode !== 'sit' && cat.mode !== 'walk')) return cat;
  const y = clamp(cat.y - by, Math.min(cat.y, DRIFT.top), Math.max(cat.y, scene.height + DRIFT.bottom));
  return { ...cat, y, still: 0, rest: 0 };
}

/** ドラッグの相手。歯車と天体模型では、カーソルがどこへ行っても部品だけを見る */
export function partner(cat: Cat, scene: Scene): Point | null {
  if (cat.drag === 'wrench' || cat.drag === 'watch') return scene.part;
  return (cat.drag && scene.part) || scene.pointer;
}

/** 相手から見た、猫の足もと。x は相手から離れる向き */
function standAt(cat: Cat, scene: Scene): Point {
  if (cat.drag === 'watch') return { x: scene.part!.w / 2 + SEAT_OUT * scene.scale, y: scene.part!.h / 2 };
  return cat.drag === 'peek' ? PEEK_AT : OFFSET;
}

/** 画面の外へ出さない */
function inside(to: Point, scene: Scene): Point {
  const half = SIZE.w / 2;
  return { x: clamp(to.x, half, Math.max(half, scene.width - half)), y: clamp(to.y, SIZE.h, Math.max(SIZE.h, scene.height - 6)) };
}

const hauls = (cat: Cat) => cat.drag === 'pull' || cat.drag === 'wrench';

/** 猫がいたい場所。相手の少し後ろの斜め下で、来た側にとどまる。画面の外へは出さない */
export function goal(cat: Cat, scene: Scene): Point | null {
  const p = partner(cat, scene);
  if (!p) return null;
  if (hauls(cat)) return cat.haul ?? takeUp(cat, p, scene, 0);
  const side = cat.x <= p.x ? -1 : 1;
  const off = standAt(cat, scene);
  return inside({ x: p.x + side * off.x, y: p.y + off.y }, scene);
}

/** くわえている間の、頭の向き。体の向きより open だけ手前へ開き、顔を見せる */
const facing = (yaw: number, open: number) => yaw + gap(yaw, Math.atan2(Math.sin(yaw) + open, Math.cos(yaw)));

/** 口が相手から far（単位）だけ離れ、向きが at になる、足もとの位置 */
function footing(p: Point, at: number, yaw: number, look: number, far: number, unit: number): Point {
  const across = Math.cos(yaw) * BITE.neck + Math.cos(look) * BITE.nose;
  const near = Math.sin(yaw) * BITE.neck + Math.sin(look) * BITE.nose;
  return {
    x: p.x + (Math.cos(at) * far - across) * unit,
    y: p.y + (Math.sin(at) * far - Math.sin(PITCH) * near + Math.cos(PITCH) * BITE.up) * unit,
  };
}

/** レンチをくわえた猫の立ち方を、相手の動きに合わせて dt 秒ぶん進める */
function takeUp(cat: Cat, p: Point, scene: Scene, dt: number): Haul {
  const unit = UNIT * scene.scale;
  const gear = scene.part?.turn ?? 0;
  const first = !cat.haul;
  const fresh = { vx: 0, vy: 0, at: 0, yaw: 0, look: 0, side: 0, way: 1, lean: 0, owe: 0, back: 0, on: false } as const;
  const was: Haul = cat.haul ?? { ...fresh, x: cat.x, y: cat.y, from: p, gear };
  const next: Haul = { ...was, from: { x: p.x, y: p.y }, gear };
  let to: Point;
  if (cat.drag === 'wrench') {
    circle(next, was, cat, p, unit, dt);
    // 軸が画面の外へ出たら、端で待つ
    to = footing(inside(p, scene), next.at, next.yaw, next.look, WRENCH.hold, unit);
  } else {
    if (first) next.side = cat.x <= p.x ? -1 : 1;
    next.lean = clamp(was.lean + ((p.y - was.from.y) * 2) / PULL_TURN, -1, 1);
    const far = WRENCH.rim + WRENCH.hold - 2;
    /** 真横から、引く向きの側へ少し回り込む（下へ引くなら下側、上へ引くなら上側） */
    const aim = (side: number, lean: number) => (side < 0 ? Math.PI - lean * PULL_LIFT : lean * PULL_LIFT);
    const stand = (at: number, yaw = pullYaw(at)) => footing(p, at, yaw, facing(yaw, 0.35), far, unit);
    const fits = (at: number) => {
      const free = stand(at);
      const held = inside(free, scene);
      return Math.hypot(free.x - held.x, free.y - held.y) < 1;
    };
    // 画面の端で引く側に立てなければ、真横に退き、それでもなければ反対側へ大きく退く。それでもなければ左右を替える
    const { side, lean } = next;
    const retreat = -(Math.sign(lean) || 1) * PULL_RETREAT;
    const [s, l] = [[side, lean], [side, 0], [side, retreat], [-side, lean], [-side, 0], [-side, retreat]].find(([s, l]) => fits(aim(s, l))) ?? [side, lean];
    next.side = s;
    const want = aim(s, l);
    next.at = first || !was.on ? want : was.at + clamp(gap(was.at, want) * (1 - Math.exp(-dt * 9)), -PULL_SWING * dt, PULL_SWING * dt);
    next.yaw = first || !was.on ? pullYaw(next.at) : was.yaw + clamp(gap(was.yaw, pullYaw(next.at)), -9 * dt, 9 * dt);
    next.look = facing(next.yaw, 0.35);
    to = inside(stand(next.at, next.yaw), scene);
  }
  Object.assign(next, to);
  // つまみは手の細かな動きをならす。歯車は、回る角度の方をならしてあるので、輪の上にぴったり乗せる
  const soft = cat.drag === 'wrench' ? 0 : Math.exp(-dt * 36);
  const gain = dt > 0 ? (1 - soft) / dt : 0;
  const speed = (v: number, moved: number) => clamp(v * soft + moved * gain, -HAUL_SPEED, HAUL_SPEED);
  next.vx = was.on ? speed(was.vx, to.x - was.x) : 0;
  next.vy = was.on ? speed(was.vy, to.y - was.y) : 0;
  next.on = near(cat, to, was.on ? HAUL_FAR * 1.5 : cat.drag === 'pull' ? HAUL_FAR : ORBIT_NEAR);
  return next;
}

/** つまみを引っ張る時の体の向き。つまみの方を向いたまま、引く向きへ後ろずさる。顔が見えるよう、少しだけ手前へ開く */
const pullYaw = (at: number) => Math.atan2(-Math.sin(at) * 0.5 + 0.2, -Math.cos(at));

/** 歯車が回ったぶんだけ、軸のまわりを回る。体はいつも、進む向き（円の接線）を向く */
function circle(next: Haul, was: Haul, cat: Cat, axle: Point, unit: number, dt: number) {
  const turned = gap(was.gear, next.gear);
  if (!was.on) {
    // 着くまでは、まわりの輪のうち、いちばん近い所を目指す
    if (Math.abs(turned) > 1e-3) next.way = turned > 0 ? 1 : -1;
    next.side = next.way;
    next.owe = next.back = 0;
    const center = axle.y + Math.cos(PITCH) * BITE.up * unit;
    next.at = Math.atan2(cat.y - center, cat.x - axle.x) + next.side * Math.atan((BITE.neck + BITE.nose) / WRENCH.hold);
  } else {
    // 手の小さな揺れでは向きを変えず、はっきり逆へ回した時だけ、反対側へ回り込む
    next.back = turned * was.way < 0 ? was.back + Math.abs(turned) : Math.max(0, was.back - Math.abs(turned));
    if (next.back > ORBIT_BACK) Object.assign(next, { way: -was.way, back: 0 });
    const owe = was.owe + turned;
    const step = clamp(owe * (1 - Math.exp(-dt * 20)), -ORBIT_SPEED * dt, ORBIT_SPEED * dt);
    next.at = was.at + step;
    // 1 周を超えて遅れた分は、あきらめる
    next.owe = (owe - step) % (Math.PI * 2);
    next.side = was.side + clamp(next.way - was.side, -dt * 5.5, dt * 5.5);
  }
  next.yaw = next.at + Math.PI - (next.side * Math.PI) / 2;
  // 軸より手前にいる間は、柄が顔の前を縦に通る。横顔にして、目に重ねない
  next.look = facing(next.yaw, 0.35 - 0.33 * Math.max(0, Math.sin(next.at)));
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

/** くわえたレンチが相手から離れないよう、行き先と同じ速さで進みながら寄せる */
function haulAlong(cat: Cat, haul: Haul, dt: number): Cat {
  if (dt <= 0) return cat;
  const hold = cat.drag === 'wrench' ? 1 : 1 - Math.exp(-dt * 48);
  let [wx, wy] = [haul.vx + (haul.x - cat.x) * 9, haul.vy + (haul.y - cat.y) * 9];
  const over = Math.max(1, Math.hypot(wx, wy) / HAUL_SPEED);
  [wx, wy] = [wx / over, wy / over];
  const vx = cat.vx + (wx - cat.vx) * hold;
  const vy = cat.vy + (wy - cat.vy) * hold;
  const across = Math.cos(haul.yaw);
  const face = Math.abs(across) > 0.2 ? (across > 0 ? 1 : -1) : cat.face;
  return { ...cat, haul, x: cat.x + vx * dt, y: cat.y + vy * dt, vx, vy, face };
}

/** ドラッグに付き合って動く。着いたら、小さな動きでは足を動かさず、相手の方を向く */
function accompany(cat: Cat, scene: Scene, dt: number): Cat {
  const p = partner(cat, scene);
  const next: Cat = { ...cat, still: cat.still + dt, haul: hauls(cat) && p ? takeUp(cat, p, scene, dt) : null };
  const to = goal(next, scene);
  if (!p || !to) return { ...slide(next, dt), rest: cat.rest + dt };
  const face = Math.abs(p.x - cat.x) > SHUFFLE ? (p.x > cat.x ? 1 : -1) : cat.face;
  if (next.haul?.on) {
    // つまみでは、行き先で止まる時の行き過ぎで、画面の外へ出ない
    const along = haulAlong(cat, next.haul, dt);
    const held = cat.drag === 'pull' ? inside(along, scene) : along;
    const [vx, vy] = [held.x === along.x ? along.vx : 0, held.y === along.y ? along.vy : 0];
    return { ...along, ...held, vx, vy, still: next.still, rest: cat.rest + dt };
  }
  const slack = cat.rest > 0 ? SHUFFLE : ARRIVE;
  if (!next.haul && near(cat, to, slack)) return { ...slide(next, dt), face, rest: cat.rest + dt };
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
