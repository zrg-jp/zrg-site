// 猫の体つき。cat.ts の「どこで何をしているか」を、骨組みの形に変える純粋な計算。
// 姿勢はすべて数の組で表し、ばねで次の姿勢へ寄せる。絵を差し替えないので、どの姿勢の間もつながる。
//
// 体の座標は、f が鼻先の向き、u が上、s が猫の右手側。長さの単位は、立った猫の背の高さがおよそ 60。
import {
  DROWSY_AFTER,
  HOP_CROUCH,
  HOP_TIME,
  SWAT_TIME,
  WAKE_TIME,
  type Cat,
  type Point,
} from './cat.ts';

/** 画面を見下ろす角度。床に立つ猫を、少し上から見る */
export const PITCH = 0.36;
/** 長さの単位 1 あたりの px（PC の大きさ） */
export const UNIT = 1.12;

const POSE = {
  /** 腰と胸の位置と太さ */
  rumpF: 0, rumpU: 0, rumpR: 0, chestF: 0, chestU: 0, chestR: 0,
  /** 頭の中心と、うつむき（負）、かしげ */
  headF: 0, headU: 0, headS: 0, nod: 0, roll: 0,
  /** 太ももの丸み（座る、伏せる時に 1） */
  haunch: 0,
  /** 後ろ足と前足の置き場所 */
  hindF: 0, hindS: 0, foreF: 0, foreS: 0,
  /** しっぽの付け根の高さ、付け根と先の仰角、体に巻きつく角度 */
  tailU: 0, tailUp: 0, tipUp: 0, tailWrap: 0, tipWrap: 0,
  /** 目の開き、耳の倒し、口の開き */
  lids: 0, ears: 0, mouth: 0,
};
export type Pose = typeof POSE;
type Key = keyof Pose;
const KEYS = Object.keys(POSE) as Key[];

const STAND: Pose = {
  rumpF: -11, rumpU: 19, rumpR: 10.5, chestF: 8, chestU: 20, chestR: 10,
  headF: 17, headU: 36, headS: 0, nod: 0.05, roll: 0,
  haunch: 0, hindF: -12, hindS: 5.5, foreF: 9.5, foreS: 5,
  tailU: 24, tailUp: 0.75, tipUp: 1.6, tailWrap: 0, tipWrap: 0,
  lids: 1, ears: 0, mouth: 0,
};
const SIT: Pose = {
  rumpF: -7, rumpU: 11.5, rumpR: 12, chestF: 2, chestU: 23, chestR: 9.5,
  headF: 6, headU: 41, headS: 0, nod: 0, roll: 0,
  haunch: 1, hindF: 4.5, hindS: 9, foreF: 9.5, foreS: 4,
  tailU: 4, tailUp: 0.05, tipUp: 0.12, tailWrap: 1.25, tipWrap: 3.75,
  lids: 1, ears: 0, mouth: 0,
};
const CURL: Pose = {
  rumpF: -13, rumpU: 11, rumpR: 13, chestF: 5, chestU: 10.5, chestR: 11.5,
  headF: 15, headU: 13.5, headS: 6, nod: -0.1, roll: 0.2,
  haunch: 0.8, hindF: -2, hindS: 9, foreF: 15, foreS: 5,
  tailU: 4, tailUp: 0, tipUp: 0, tailWrap: 1.1, tipWrap: 3.5,
  lids: 0, ears: 0.12, mouth: 0,
};
/** 寝床の中では、縁にあごを乗せる */
const TUCKED: Pose = { ...CURL, rumpF: -10, headF: 9, headU: 21, headS: 9, nod: 0, roll: 0.16 };
/** 昼寝の前に、座ったまま舟をこぐ */
const DOZE: Pose = { ...SIT, headU: 35.5, headF: 10, nod: -0.24, chestU: 21.5, lids: 0, ears: 0.2 };
/** 目を覚まして、頭だけ上げる */
const RISE: Pose = { ...CURL, headU: 29, headS: 5, headF: 12, nod: 0.1, roll: 0.1, chestU: 13, lids: 0.75 };
/** 背を反らせて、大あくび */
const YAWN: Pose = { ...SIT, chestU: 26, chestF: 4, headU: 46, headF: 5, nod: 0.42, roll: 0.06, lids: 0, ears: 0.75, mouth: 1, foreF: 12 };
/** 身を沈める。跳ぶ前と、走り出す前 */
const CROUCH: Pose = { ...STAND, rumpU: 15, chestU: 13, headU: 27, headF: 19, hindF: -9, foreF: 12, tailUp: 0.2, tipUp: 0.5, ears: 0.1 };
/** 跳び上がる。頭から先に上がり、後ろ足で蹴る */
const LEAP: Pose = { ...STAND, rumpF: -12, rumpU: 16, chestF: 10, chestU: 26, headF: 18, headU: 43, nod: 0.2, hindF: -21, foreF: 18, tailUp: -0.1, tipUp: 0.1, ears: 0.5 };
/** 下りる。前足から床を探し、しっぽで釣り合いを取る */
const DROP: Pose = { ...STAND, rumpF: -11, rumpU: 25, chestF: 9, chestU: 17, headF: 20, headU: 30, nod: -0.15, hindF: -8, foreF: 17, tailUp: 1, tipUp: 1.5, ears: 0.3 };
/** 猫パンチの、身を引く溜めと、踏み込み */
const COCK: Pose = { ...SIT, chestF: 0, headF: 2, headU: 41.5, nod: -0.05, ears: 0.35 };
const JAB: Pose = { ...SIT, rumpF: -5, chestF: 5, headF: 8.5, headU: 39.5, ears: 0.1 };

export interface Foot {
  f: number;
  u: number;
  s: number;
}
export interface Vec {
  x: number;
  y: number;
  z: number;
}

/** 状態機械の外から来る合図 */
export interface Cue {
  pointer: Point | null;
  /** 寝ている猫のそばに、カーソルか焦点がある */
  peek: boolean;
  /** カーソルを追いかける端末か。追いかけない時は、座って数秒でしっぽも休め、描画を止める */
  follow: boolean;
  /** 動きを減らす設定 */
  calm: boolean;
  /** 1 単位あたりの px */
  unit: number;
  random: () => number;
}

export interface Rig {
  pose: Pose;
  speed: Pose;
  /** 体の向き（0 が右、π/2 が手前、π が左）と、頭の向き、うつむき */
  yaw: number;
  yawSpeed: number;
  look: number;
  tilt: number;
  /** 歩きの位相と、歩いている度合い（0〜1）、速さ（単位/秒）、進む向き */
  phase: number;
  gait: number;
  pace: number;
  course: number;
  /** しっぽの節ごとの方位と仰角 */
  tail: { a: number; e: number; va: number; ve: number }[];
  /** まばたき、耳を振る動きの残り秒数と、次までの秒数 */
  blink: number;
  nextBlink: number;
  flick: number;
  flickSide: 1 | -1;
  nextFlick: number;
  /** 着地や起床のつぶれ */
  squash: number;
  squashSpeed: number;
  /** 薄目 */
  peek: number;
  time: number;
  mode: Cat['mode'];
}

const TAIL = 8;
export const TAIL_SEGMENT = 5.1;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (k: number) => k * k * (3 - 2 * k);
const ramp = (t: number, from: number, to: number) => ease(clamp((t - from) / (to - from), 0, 1));

function blend(a: Pose, b: Pose, k: number): Pose {
  const out = { ...a };
  for (const key of KEYS) out[key] = mix(a[key], b[key], k);
  return out;
}

/** 今の状態で取りたい姿勢と、そこへ寄る速さ（ばねの固有振動数） */
function wanted(cat: Cat): { pose: Pose; rate: number } {
  switch (cat.mode) {
    case 'sleep':
      return { pose: TUCKED, rate: 8 };
    case 'nap':
      return { pose: cat.inBed ? TUCKED : CURL, rate: 6.5 };
    case 'wake': {
      if (cat.t < 0.24) return { pose: RISE, rate: 17 };
      if (cat.t < WAKE_TIME - 0.3) return { pose: YAWN, rate: 13 };
      return { pose: SIT, rate: 14 };
    }
    case 'sit': {
      const doze = cat.t > 0.5 ? cat.still - DROWSY_AFTER : -1;
      // こっくり → はっと顔を上げる → こっくり
      if (doze < 0) return { pose: SIT, rate: 12 };
      return doze > 0.75 && doze < 1.05 ? { pose: { ...SIT, headU: 42 }, rate: 15 } : { pose: DOZE, rate: 5 };
    }
    case 'swat':
      return cat.t < SWAT_TIME * 0.2 ? { pose: COCK, rate: 30 } : cat.t < SWAT_TIME * 0.6 ? { pose: JAB, rate: 30 } : { pose: SIT, rate: 14 };
    case 'hop': {
      if (cat.t < HOP_CROUCH) return { pose: CROUCH, rate: 26 };
      if (cat.t < HOP_CROUCH + (HOP_TIME - HOP_CROUCH) * 0.42) return { pose: LEAP, rate: 28 };
      return { pose: DROP, rate: 19 };
    }
    case 'home':
    case 'walk': {
      const v = Math.hypot(cat.vx, cat.vy);
      if (v < 20 && cat.t < 0.14) return { pose: CROUCH, rate: 20 };
      const run = ramp(v, 230, 480);
      const low: Pose = { ...STAND, headF: 20, headU: 32, chestU: 19, tailUp: 0.2, tipUp: 0.75, ears: 0.45 };
      return { pose: blend(STAND, low, run), rate: 15 };
    }
  }
}

/** 体の向き。まっすぐ奥は向かず、いつも少し手前を見せる。左右は手前を通って振り返る */
function heading(cat: Cat): number {
  const right = cat.face === 1;
  if (cat.mode === 'walk' || cat.mode === 'home') {
    if (Math.hypot(cat.vx, cat.vy) > 26) {
      const a = Math.atan2(cat.vy * 0.8 + 14, Math.abs(cat.vx) + 8);
      const slope = clamp(a, -0.36, 1.35);
      return right ? slope : Math.PI - slope;
    }
    return right ? 0.35 : Math.PI - 0.35;
  }
  const open = cat.mode === 'sleep' ? 0.5 : cat.mode === 'nap' ? 0.2 : cat.mode === 'hop' ? 0.15 : cat.mode === 'wake' ? 0.8 : 0.72;
  return right ? open : Math.PI - open;
}

/** 頭を向ける先。カーソルを見る。カーソルが無ければ、手前をぼんやり見る */
function gaze(cat: Cat, cue: Cue, yaw: number): { look: number; tilt: number } {
  const right = cat.face === 1;
  if (cat.mode === 'sleep' || cat.mode === 'nap') return { look: right ? 1.1 : Math.PI - 1.1, tilt: 0 };
  const target = cat.mode === 'swat' ? cat.aim : cat.mode === 'home' || cat.mode === 'hop' || cat.mode === 'wake' ? null : cue.pointer;
  if (!target) {
    const forward = cat.mode === 'wake' || cat.mode === 'sit' ? (right ? 1.15 : Math.PI - 1.15) : clamp(yaw, 0.55, Math.PI - 0.55);
    return { look: forward, tilt: 0 };
  }
  const dx = target.x - cat.x;
  const dy = target.y - (cat.y - 44 * cue.unit);
  const front = 85;
  const look = clamp(Math.atan2(front, dx), yaw - 1.15, yaw + 1.15);
  return { look: clamp(look, 0.42, Math.PI - 0.42), tilt: clamp(Math.atan2(-dy, Math.hypot(dx, front)), -0.22, 0.5) };
}

const spring = (value: number, speed: number, to: number, rate: number, damp: number, dt: number): [number, number] => {
  const v = speed + (rate * rate * (to - value) - 2 * damp * rate * speed) * dt;
  return [value + v * dt, v];
};

/** 節 i のしっぽの、望む方位と仰角 */
function tailGoal(rig: Rig, cat: Cat, i: number, follow = true): { a: number; e: number } {
  const k = i / (TAIL - 1);
  const p = rig.pose;
  const side = Math.cos(rig.yaw) >= 0 ? 1 : -1;
  const standing = cat.mode === 'walk' || cat.mode === 'home';
  const lying = cat.mode === 'sleep' || cat.mode === 'nap';
  const awakeSit = cat.mode === 'sit' || cat.mode === 'swat';
  // 振れは先へ行くほど遅れて、大きくなる
  const lively = follow || !awakeSit ? 1 : 1 - ramp(cat.t, 3, 5);
  const wave = lively * Math.sin(rig.time * (standing ? 5 : awakeSit ? 2.6 : 2) - k * 2.4);
  const swing = lying ? 0 : (standing ? 0.22 : awakeSit ? 0.34 : 0.12) * k * wave;
  const up = mix(p.tailUp, p.tipUp, k);
  // 先の 2 節は、かくっと折れた鍵しっぽ
  const kink = i >= TAIL - 2 ? 1 : 0;
  const raised = clamp(up / 1.2, 0, 1);
  return {
    a: rig.yaw + side * Math.PI - side * (mix(p.tailWrap, p.tipWrap, k) - kink * 0.7 * (1 - raised)) + swing,
    e: up - kink * 1.05 * raised + (awakeSit ? Math.max(0, wave) * 0.35 * k * k : 0),
  };
}

export function createRig(cat: Cat): Rig {
  const yaw = heading(cat);
  const rig: Rig = {
    pose: { ...wanted(cat).pose },
    speed: { ...POSE },
    yaw,
    yawSpeed: 0,
    look: gaze(cat, { pointer: null, peek: false, follow: true, calm: true, unit: UNIT, random: Math.random }, yaw).look,
    tilt: 0,
    phase: 0,
    gait: 0,
    pace: 0,
    course: 0,
    tail: Array.from({ length: TAIL }, () => ({ a: 0, e: 0, va: 0, ve: 0 })),
    blink: 0,
    nextBlink: 2,
    flick: 0,
    flickSide: 1,
    nextFlick: 3,
    squash: 0,
    squashSpeed: 0,
    peek: 0,
    time: 0,
    mode: cat.mode,
  };
  rig.tail.forEach((n, i) => Object.assign(n, tailGoal(rig, cat, i)));
  return rig;
}

export const BLINK = 0.16;
export const FLICK = 0.34;

/** 耳を振る */
export function twitch(rig: Rig, side: 1 | -1) {
  rig.flick = FLICK;
  rig.flickSide = side;
}

/** dt 秒ぶん体を動かす。まだ動いている間は true */
export function move(rig: Rig, cat: Cat, cue: Cue, dt: number): boolean {
  if (cue.calm) {
    // 動きを減らす設定では、途中を見せずに次の姿勢になる
    const still = cat.mode === 'wake' ? { ...cat, mode: 'sit' as const } : cat;
    const { flickSide, nextBlink } = rig;
    Object.assign(rig, createRig(still), { flickSide, nextBlink, peek: cue.peek && cat.mode === 'sleep' ? 1 : 0 });
    return false;
  }
  let busy = false;
  const steps = Math.max(1, Math.ceil(dt * 120));
  for (let n = 0; n < steps; n++) busy = step(rig, cat, cue, dt / steps);
  return busy;
}

function step(rig: Rig, cat: Cat, cue: Cue, dt: number): boolean {
  rig.time += dt;
  if (rig.mode !== cat.mode) {
    // 状態の変わり目。はずみをつける
    if (rig.mode === 'hop') rig.squashSpeed -= 5.5;
    if (cat.mode === 'wake') {
      twitch(rig, 1);
      rig.squashSpeed += 2.4;
    }
    if (cat.mode === 'nap') rig.squashSpeed -= 1.2;
    if (cat.mode === 'swat') rig.blink = 0;
    rig.mode = cat.mode;
  }

  let rest = 0;
  const { pose, rate } = wanted(cat);
  for (const key of KEYS) {
    const [v, s] = spring(rig.pose[key], rig.speed[key], pose[key], rate, 0.78, dt);
    rig.pose[key] = v;
    rig.speed[key] = s;
    rest = Math.max(rest, Math.abs(pose[key] - v), Math.abs(s) * 0.2);
  }

  const face = heading(cat);
  [rig.yaw, rig.yawSpeed] = spring(rig.yaw, rig.yawSpeed, face, cat.mode === 'hop' ? 16 : 11, 0.92, dt);
  const eye = gaze(cat, cue, rig.yaw);
  // 頭は体より先に向く
  const quick = 1 - Math.exp(-dt * (cat.mode === 'swat' ? 22 : 13));
  rig.look += (eye.look - rig.look) * quick;
  rig.tilt += (eye.tilt - rig.tilt) * quick;
  rest = Math.max(rest, Math.abs(face - rig.yaw) * 10, Math.abs(eye.look - rig.look) * 10, Math.abs(eye.tilt - rig.tilt) * 10);

  // 歩き。奥や手前へ進む時は、床が縮んで見えるぶん足を速める
  const v = Math.hypot(cat.vx, cat.vy * 1.5) / cue.unit;
  const walking = (cat.mode === 'walk' || cat.mode === 'home') && v > 8;
  rig.pace = walking ? v : rig.pace * Math.exp(-dt * 14);
  if (walking) rig.course = Math.atan2(cat.vy * 1.5, cat.vx);
  // その場で向きを変える時も、足を踏みかえる
  const turning = !walking && (cat.mode === 'walk' || cat.mode === 'sit') && Math.abs(rig.yawSpeed) > 2.2;
  const { duty, stride } = gaitOf(rig.pace);
  rig.gait += ((walking ? clamp(v / 40, 0.35, 1) : turning ? 0.3 : 0) - rig.gait) * (1 - Math.exp(-dt * 13));
  if (walking) rig.phase += Math.min((v * duty) / stride, 5.2) * dt;
  else if (rig.gait > 0.02) rig.phase += 2.6 * dt;
  rest = Math.max(rest, rig.gait * 2);

  // しっぽ。先の節ほどやわらかく、体の向きが変わると遅れてついて来る
  rig.tail.forEach((node, i) => {
    const to = tailGoal(rig, cat, i, cue.follow);
    const w = mix(15, 7.5, i / (TAIL - 1));
    // 速く進むほど、後ろへなびく
    const drag = walking ? clamp(v / 600, 0, 0.5) * (i / TAIL) : 0;
    [node.a, node.va] = spring(node.a, node.va, node.a + wrap(to.a - node.a), w, 0.62, dt);
    [node.e, node.ve] = spring(node.e, node.ve, to.e - drag, w, 0.66, dt);
    rest = Math.max(rest, Math.abs(wrap(to.a - node.a)) * 4, Math.abs(node.va));
  });

  [rig.squash, rig.squashSpeed] = spring(rig.squash, rig.squashSpeed, 0, 21, 0.42, dt);
  rest = Math.max(rest, Math.abs(rig.squash) * 20, Math.abs(rig.squashSpeed));

  // 薄目と、まばたき、耳
  const peek = cue.peek && cat.mode === 'sleep' ? 1 : 0;
  if (peek && rig.peek < 0.02) twitch(rig, 1);
  rig.peek += (peek - rig.peek) * (1 - Math.exp(-dt * 12));
  rest = Math.max(rest, Math.abs(peek - rig.peek) * 5);
  rig.blink = Math.max(0, rig.blink - dt);
  rig.flick = Math.max(0, rig.flick - dt);
  if (cat.mode !== 'sleep' && cat.mode !== 'nap') {
    rig.nextBlink -= dt;
    if (rig.nextBlink <= 0) {
      rig.blink = BLINK;
      rig.nextBlink = cue.random() < 0.2 ? 0.28 : 1.4 + cue.random() * 3;
    }
    rig.nextFlick -= dt;
    if (rig.nextFlick <= 0) {
      twitch(rig, cue.random() < 0.5 ? 1 : -1);
      rig.nextFlick = 2 + cue.random() * 4;
    }
  }
  return rest > 0.12 || rig.blink > 0 || rig.flick > 0;
}

/** 速さ（単位/秒）ごとの、接地の割合と歩幅 */
export function gaitOf(v: number): { duty: number; stride: number; run: number } {
  const trot = ramp(v, 70, 190);
  const run = ramp(v, 250, 420);
  return { duty: mix(mix(0.64, 0.5, trot), 0.34, run), stride: mix(mix(15, 25, trot), 40, run), run };
}

/** 足ごとの、位相のずれ。遅い時は 4 拍、中くらいは対角の 2 拍、速い時は後ろ → 前の弾む駆け足 */
function offsetOf(hind: boolean, right: boolean, v: number): number {
  const trot = ramp(v, 70, 190);
  const { run } = gaitOf(v);
  if (hind) return right ? mix(0.5, 0.12, run) : 0;
  return right ? mix(mix(0.75, 1, trot), 0.58, run) : mix(mix(0.25, 0.5, trot), 0.46, run);
}

/** 足先の位置。接地している間は、体が進んだぶんだけ後ろへ送られる（＝地面に対して動かない） */
export function foot(rig: Rig, hind: boolean, right: boolean): Foot {
  const p = rig.pose;
  const s = (hind ? p.hindS : p.foreS) * (right ? 1 : -1);
  const f = hind ? p.hindF : p.foreF;
  if (rig.gait < 0.01) return { f, u: 0, s };
  const { duty, stride, run } = gaitOf(rig.pace);
  const at = (((rig.phase + offsetOf(hind, right, rig.pace)) % 1) + 1) % 1;
  const amp = Math.min(1, rig.gait * 1.15);
  let along: number;
  let u = 0;
  if (at < duty) along = 0.5 - at / duty;
  else {
    const k = (at - duty) / (1 - duty);
    along = -0.5 + ease(k);
    u = Math.sin(Math.PI * k ** 0.85) * mix(5.5, 10, run);
  }
  const swing = rig.pace > 8 ? along * stride * amp : 0;
  const turn = rig.course - rig.yaw;
  return { f: f + swing * Math.cos(turn), u: u * amp, s: s + swing * Math.sin(turn) * 0.8 };
}

/** 歩きに合わせた、胸と腰の上下。駆け足では背中がしなる */
export function bounce(rig: Rig): { chest: number; rump: number; head: number; reach: number } {
  const { run } = gaitOf(rig.pace);
  const a = rig.phase * Math.PI * 2;
  const walk = Math.sin(a * 2 + 0.6) * 1.1 * (1 - run) * rig.gait;
  const gallop = run * rig.gait;
  return {
    chest: walk + Math.sin(a - 0.4) * 4 * gallop,
    rump: Math.sin(a * 2 + 2) * 1.1 * (1 - run) * rig.gait + Math.sin(a + 2.2) * 4.6 * gallop,
    // 頭は体ほど揺れない
    head: Math.sin(a * 2 - 0.4) * 0.7 * (1 - run) * rig.gait + Math.sin(a - 1) * 2.4 * gallop,
    reach: Math.sin(a + 1) * 3 * gallop,
  };
}

/** 猫パンチの、前足の伸び（0 が置いた所、負が溜め、1 が当たった所）と、当たった瞬間の強さ */
export function punch(cat: Cat): { reach: number; lift: number; hit: number; right: boolean } | null {
  if (cat.mode !== 'swat') return null;
  const k = cat.t / SWAT_TIME;
  const lift = ramp(k, 0, 0.2) * (1 - ramp(k, 0.7, 1));
  const windup = ramp(k, 0, 0.18) * (1 - ramp(k, 0.22, 0.32));
  const strike = ramp(k, 0.22, 0.35) * (1 - ramp(k, 0.56, 0.92));
  const hit = k > 0.33 && k < 0.72 ? 1 - (k - 0.33) / 0.39 : 0;
  // 相手のいる側の前足から出し、続けて打つと左右が替わる
  return { reach: strike - windup * 0.35, lift, hit, right: (cat.swats % 2 === 1) === (cat.face === 1) };
}

/** 体の座標を、猫の足もとを原点とする立体の座標へ */
export function place(rig: Rig, f: number, u: number, s: number): Vec {
  const c = Math.cos(rig.yaw);
  const n = Math.sin(rig.yaw);
  const y = 1 + rig.squash * 0.16;
  const w = 1 - rig.squash * 0.1;
  return { x: (f * c - s * n) * w, y: u * y, z: (f * n + s * c) * w };
}

const COS = Math.cos(PITCH);
const SIN = Math.sin(PITCH);
/** 立体の座標を画面へ。depth は大きいほど手前 */
export const project = (v: Vec) => ({ x: v.x, y: -v.y * COS + v.z * SIN, depth: v.y * SIN + v.z * COS });

/** 開いた目の割合。姿勢、まばたき、薄目を合わせる */
export function eyeOpen(rig: Rig, right: boolean): number {
  const blink = rig.blink > 0 ? 1 - Math.sin((rig.blink / BLINK) * Math.PI) : 1;
  const peek = right ? rig.peek * 0.8 : 0;
  return clamp(Math.max(rig.pose.lids * blink, peek), 0, 1);
}

/** 耳を振る動き。-1〜1 */
export const earFlick = (rig: Rig, side: 1 | -1) =>
  rig.flick > 0 && rig.flickSide === side ? Math.sin((rig.flick / FLICK) * Math.PI * 4) * (rig.flick / FLICK) : 0;
