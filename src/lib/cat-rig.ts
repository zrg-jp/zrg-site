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
  type Part,
  type Point,
} from './cat.ts';
import { WRENCH, createWrench, holdOf, moveWrench, type Wrench } from './cat-wrench.ts';
import { createYarn, moveYarn, type Yarn } from './cat-yarn.ts';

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
  /** 後ろ足を前後に開く幅。手前の足が後ろ */
  lunge: 0,
  /** しっぽの付け根の高さ、付け根と先の仰角、体に巻きつく角度 */
  tailU: 0, tailUp: 0, tipUp: 0, tailWrap: 0, tipWrap: 0,
  /** 目の開き、耳の倒し、口の開き、目の丸さ（驚いた時や、夢中な時に 1） */
  lids: 0, ears: 0, mouth: 0, wide: 0,
};
export type Pose = typeof POSE;
type Key = keyof Pose;
const KEYS = Object.keys(POSE) as Key[];

const STAND: Pose = {
  rumpF: -11, rumpU: 19, rumpR: 10.5, chestF: 8, chestU: 20, chestR: 10,
  headF: 17, headU: 36, headS: 0, nod: 0.05, roll: 0,
  haunch: 0, hindF: -12, hindS: 5.5, foreF: 9.5, foreS: 5, lunge: 0,
  tailU: 24, tailUp: 0.75, tipUp: 1.6, tailWrap: 0, tipWrap: 0,
  lids: 1, ears: 0, mouth: 0, wide: 0,
};
const SIT: Pose = {
  rumpF: -7, rumpU: 11.5, rumpR: 12, chestF: 2, chestU: 23, chestR: 9.5,
  headF: 6, headU: 41, headS: 0, nod: 0, roll: 0,
  haunch: 1, hindF: 4.5, hindS: 9, foreF: 9.5, foreS: 4, lunge: 0,
  tailU: 4, tailUp: 0.05, tipUp: 0.12, tailWrap: 1.25, tipWrap: 3.75,
  lids: 1, ears: 0, mouth: 0, wide: 0,
};
const CURL: Pose = {
  rumpF: -13, rumpU: 11, rumpR: 13, chestF: 5, chestU: 10.5, chestR: 11.5,
  headF: 15, headU: 13.5, headS: 6, nod: -0.1, roll: 0.2,
  haunch: 0.8, hindF: -2, hindS: 9, foreF: 15, foreS: 5, lunge: 0,
  tailU: 4, tailUp: 0, tipUp: 0, tailWrap: 1.1, tipWrap: 3.5,
  lids: 0, ears: 0.12, mouth: 0, wide: 0,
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

/** 毛糸玉を拾う。胸を下げ、鼻先を床へ */
const PICK: Pose = { ...STAND, rumpU: 20, chestF: 9, chestU: 14.5, headF: 21, headU: 19, nod: -0.42, foreF: 13, tailUp: 0.9, tipUp: 1.5, wide: 0.6 };
/** くわえて運ぶ。頭は少し低く、しっぽは得意げに立てる */
const CARRY: Pose = { ...STAND, chestU: 19, headF: 18.5, headU: 32.5, nod: 0.1, tailUp: 1.05, tipUp: 1.55, ears: 0.05 };
/** 毛糸玉を床へ置く */
const PUT: Pose = { ...SIT, chestF: 4.5, chestU: 19, headF: 13.5, headU: 28.5, nod: -0.36 };
/** レンチで押す。後ろ足で立って前のめりになり、両手でレンチを構える */
const PUSH: Pose = { ...STAND, rumpF: -11, rumpU: 16.5, rumpR: 11, chestF: 1.5, chestU: 28, chestR: 9.5, headF: 7, headU: 44.5, nod: 0.04, haunch: 0.3, hindF: -8, hindS: 7, foreF: 8, lunge: 6.5, tailU: 19, tailUp: 0.45, tipUp: 1.35, ears: 0.1, wide: 0.35 };
/** ぐっと力をこめた瞬間。頭を下げて、体ごと押し込む */
const HEAVE: Pose = { ...PUSH, rumpF: -13, rumpU: 15.5, chestF: 5.5, chestU: 26, headF: 12.5, headU: 40.5, nod: -0.12, haunch: 0.4, hindF: -11, lunge: 8.5, tailUp: 0.7, tipUp: 1.5, ears: 0.8, lids: 0.6, wide: 0 };
/** レンチを回す。座って伸び上がり、両手で持つ。体は、手の動きにつれて turning で動かす */
const CRANK: Pose = { ...SIT, rumpF: -8, chestF: 0.5, chestU: 24, headF: 2.5, headU: 43, foreF: 8, tailUp: 0.2, tipUp: 0.9, tailWrap: 0.5, tipWrap: 1.2, ears: -0.05, wide: 0.7 };
/** 天体模型を眺める。胸を起こし、少し見上げて、口元をゆるめる */
const GAZE: Pose = { ...SIT, chestF: 1, chestU: 24, headF: 4, headU: 42.5, nod: 0.1, tailWrap: 0.75, tipWrap: 1.9, tailUp: 0.1, tipUp: 0.75, ears: -0.2, mouth: 0.2, wide: 0.9 };
/** 手が止まったら、うっとりと目を細める */
const DREAMY: Pose = { ...GAZE, nod: 0.06, ears: 0.15, mouth: 0, lids: 0.42, wide: 0 };
/** そっとのぞき込む。身を伏せて、首だけ前へ伸ばす */
const STALK: Pose = { ...STAND, rumpF: -13, rumpU: 15.5, rumpR: 11.5, chestF: 7, chestU: 11.5, headF: 21.5, headU: 22, nod: 0.02, haunch: 0.45, hindF: -9, hindS: 8, foreF: 15, foreS: 5.5, tailU: 17, tailUp: -0.1, tipUp: 0.5, ears: -0.2, wide: 0.75 };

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
  /** ドラッグの相手（cat.ts の partner）と、つかんだ部品 */
  partner: Point | null;
  part: Part | null;
  /** 寝ている猫のそばに、カーソルか焦点がある */
  peek: boolean;
  /** カーソルを追いかける端末か。追いかけない時は、座って数秒でしっぽも休め、描画を止める */
  follow: boolean;
  /** 動きを減らす設定 */
  calm: boolean;
  /** 1 単位あたりの px */
  unit: number;
  /** スプレーの音がしている。耳がぴくぴくする */
  noisy: boolean;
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
  /** 見ているカーソルの位置（画面の px）と、最近の動きの激しさ（0〜1） */
  seen: Point | null;
  stir: number;
  /** レンチを押し込む動きの拍。1 で、ひと押し */
  beat: number;
  /** 眺めている星の、輪の上の位置（ラジアン） */
  orbit: number;
  /** 飛びかかる前のように、お尻を振る度合い */
  wiggle: number;
  yarn: Yarn | null;
  wrench: Wrench | null;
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
function wanted(cat: Cat, rig?: Rig): { pose: Pose; rate: number } {
  switch (cat.mode) {
    case 'drag':
      return along(cat, rig);
    case 'drop':
      if (cat.drag === 'carry') return cat.t < 0.2 ? { pose: PUT, rate: 24 } : { pose: SIT, rate: 13 };
      return { pose: SIT, rate: 12 };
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

/** 押し込む強さの波。ぐっと押して、ゆっくり戻す */
const heave = (beat: number) => {
  const k = beat - Math.floor(beat);
  return ramp(k, 0, 0.3) * (1 - ramp(k, 0.45, 1));
};

/** ドラッグに付き合う姿勢。離れている間は走って追い、着いたらそれぞれの仕草になる */
function along(cat: Cat, rig?: Rig): { pose: Pose; rate: number } {
  const v = Math.hypot(cat.vx, cat.vy);
  const run = ramp(v, 230, 480);
  const { stir, beat, orbit } = rig ?? { stir: 0, beat: 0, orbit: 0 };
  if (cat.drag === 'carry') {
    if (cat.t < 0.17) return { pose: PICK, rate: 26 };
    return { pose: blend(CARRY, { ...CARRY, headF: 21, headU: 30.5, tailUp: 0.6, tipUp: 1.1, ears: 0.3 }, run), rate: 15 };
  }
  const chase: Pose = { ...STAND, headF: 19, headU: 34, tailUp: 0.5, tipUp: 1, ears: 0.25 * run, wide: 0.5 };
  if (cat.drag === 'push') {
    const lean = cat.shove?.lean ?? 0;
    const hold = blend(PUSH, HEAVE, clamp(heave(beat) * (0.3 + stir), 0, 1));
    // 上へ押す時は伸び上がり、下へ押す時は上からのしかかる
    hold.headU -= lean * (lean < 0 ? 3 : 2);
    hold.chestU -= lean * (lean < 0 ? 2.5 : 1.5);
    hold.chestF += Math.max(lean, 0) * 2;
    return { pose: rig?.wrench ? hold : chase, rate: 17 };
  }
  if (cat.drag === 'wrench') return { pose: blend(turning(cat, rig), chase, ramp(v, 50, 170)), rate: 21 };
  if (cat.drag === 'watch') {
    const pose = blend(GAZE, DREAMY, ramp(cat.still, 0.9, 1.8));
    // 星を追って、ゆっくり首をかしげる
    pose.roll = Math.sin(orbit) * 0.2;
    pose.headF += Math.cos(orbit) * 1.2;
    return { pose: blend(pose, chase, ramp(v, 50, 170)), rate: 11 };
  }
  return { pose: blend(STALK, { ...STALK, rumpU: 17.5, chestU: 16, headU: 28, haunch: 0, tailUp: 0.2, tipUp: 0.7 }, ramp(v, 160, 380)), rate: 14 };
}

/** レンチを回す姿勢。手が軸のまわりをめぐるのにつれて、胸と頭も小さな輪を描く */
function turning(cat: Cat, rig?: Rig): Pose {
  const w = rig?.wrench;
  if (!w) return CRANK;
  const far = holdOf(w.gear) + WRENCH.step / 2;
  const fore = Math.cos(w.turn) * cat.face * far * w.fix;
  const up = -Math.sin(w.turn) * far * w.fix;
  return {
    ...CRANK,
    rumpF: CRANK.rumpF + fore * 0.12,
    chestF: CRANK.chestF + fore * 0.5,
    chestU: CRANK.chestU + up * 0.22,
    headF: CRANK.headF + fore * 0.56,
    headU: CRANK.headU + up * 0.3,
    roll: (-fore * 0.12) / far,
    // 力のいる、押し下げる間だけ耳を伏せる
    ears: CRANK.ears + clamp(-up / far, 0, 1) * 0.35 * rig.stir,
  };
}

/** 足を運んで進む状態か */
const strides = (cat: Cat) => cat.mode === 'walk' || cat.mode === 'home' || cat.mode === 'drag';
/** 座っている状態か。歯車を回す時と天体模型を眺める時も、着けば座る */
const sits = (cat: Cat) =>
  cat.mode === 'sit' || cat.mode === 'swat' || cat.mode === 'drop' || ((cat.drag === 'wrench' || cat.drag === 'watch') && Math.hypot(cat.vx, cat.vy) < 60);

/** 体の向き。まっすぐ奥は向かず、いつも少し手前を見せる。左右は手前を通って振り返る */
function heading(cat: Cat): number {
  const right = cat.face === 1;
  if (strides(cat)) {
    // 相手を見すえて付き合う間は、縦に動いても、正面や奥を向かない
    const watching = cat.mode === 'drag' && cat.drag !== 'carry';
    if (watching ? Math.abs(cat.vx) > 110 : Math.hypot(cat.vx, cat.vy) > 26) {
      const a = Math.atan2(cat.vy * 0.8 + 14, Math.abs(cat.vx) + 8);
      const slope = clamp(a, -0.36, 1.35);
      return right ? slope : Math.PI - slope;
    }
    const turn = cat.drag === 'watch' ? 0.5 : cat.drag === 'wrench' ? 0.45 : cat.drag === 'push' ? 0.3 : 0.35;
    return right ? turn : Math.PI - turn;
  }
  const open = cat.mode === 'sleep' ? 0.5 : cat.mode === 'nap' ? 0.2 : cat.mode === 'hop' ? 0.15 : cat.mode === 'wake' ? 0.8 : 0.72;
  return right ? open : Math.PI - open;
}

/** 頭を向ける先。カーソルを見る。カーソルが無ければ、手前をぼんやり見る */
function gaze(cat: Cat, cue: Cue, yaw: number, rig?: Rig): { look: number; tilt: number } {
  const right = cat.face === 1;
  if (cat.mode === 'sleep' || cat.mode === 'nap') return { look: right ? 1.1 : Math.PI - 1.1, tilt: 0 };
  // 置いた毛糸玉を、少しだけ見下ろす
  if (cat.mode === 'drop' && cat.drag === 'carry' && cat.t < 0.4) return { look: yaw, tilt: -0.2 };
  const target = cat.mode === 'swat' ? cat.aim : cat.mode === 'home' || cat.mode === 'hop' || cat.mode === 'wake' ? null : cat.mode === 'drag' ? cue.partner : cue.pointer;
  if (!target) {
    const forward = cat.mode === 'wake' || cat.mode === 'sit' ? (right ? 1.15 : Math.PI - 1.15) : clamp(yaw, 0.55, Math.PI - 0.55);
    return { look: forward, tilt: 0 };
  }
  const dx = target.x - cat.x;
  const dy = target.y - (cat.y - 44 * cue.unit);
  if (cat.mode === 'drag' && cat.drag === 'watch' && cue.part && rig) {
    // 模型の中心ではなく、輪の上をめぐる星を目で追う
    const x = dx + Math.cos(rig.orbit) * cue.part.w * 0.4;
    const y = dy - (Math.sin(rig.orbit) * 0.3 + 0.1) * cue.part.h;
    const far = 260;
    return { look: clamp(Math.atan2(far, x), 0.42, Math.PI - 0.42), tilt: clamp(Math.atan2(-y, Math.hypot(x, far)), -0.05, 0.5) };
  }
  const front = 85;
  const look = clamp(Math.atan2(front, dx), yaw - 1.15, yaw + 1.15);
  // 毛糸玉をくわえている間は、見上げて振り回さない
  // 顔は少し手前へ向け、玉に隠れないようにする
  const carrying = cat.mode === 'drag' && cat.drag === 'carry';
  const [high, side] = carrying ? [0.1, 0.98] : [0.5, 0.42];
  return { look: clamp(look, side, Math.PI - side), tilt: clamp(Math.atan2(-dy, Math.hypot(dx, front)), -0.22, high) };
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
  const standing = strides(cat) && !sits(cat);
  const lying = cat.mode === 'sleep' || cat.mode === 'nap';
  const awakeSit = sits(cat);
  // 振れは先へ行くほど遅れて、大きくなる
  const lively = cat.mode === 'drag' ? 1 - ramp(cat.still, 1.5, 3.5) : follow || !awakeSit ? 1 : 1 - ramp(cat.t, 3, 5);
  const wave = lively * Math.sin(rig.time * (standing ? 5 : awakeSit ? 2.6 : 2) - k * 2.4);
  const swing = lying ? 0 : (standing ? (cat.drag === 'peek' ? 0.42 : 0.22) : awakeSit ? 0.34 : 0.12) * k * wave;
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
    look: gaze(cat, { pointer: null, partner: null, part: null, peek: false, follow: true, calm: true, unit: UNIT, noisy: false, random: Math.random }, yaw).look,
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
    seen: null,
    stir: 0,
    beat: 0,
    orbit: 0.4,
    wiggle: 0,
    yarn: null,
    wrench: null,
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
    if (cat.mode === 'drag') {
      rig.beat = 0;
      rig.blink = 0;
    }
    // レンチをしまい、前足から着地する
    if (rig.mode === 'drag' && cat.drag === 'push') rig.squashSpeed -= 3;
    rig.mode = cat.mode;
  }

  let rest = feel(rig, cat, cue, dt);
  const { pose, rate } = wanted(cat, rig);
  for (const key of KEYS) {
    const [v, s] = spring(rig.pose[key], rig.speed[key], pose[key], rate, 0.78, dt);
    rig.pose[key] = v;
    rig.speed[key] = s;
    rest = Math.max(rest, Math.abs(pose[key] - v), Math.abs(s) * 0.2);
  }

  const face = heading(cat);
  [rig.yaw, rig.yawSpeed] = spring(rig.yaw, rig.yawSpeed, face, cat.mode === 'hop' ? 16 : 11, 0.92, dt);
  const eye = gaze(cat, cue, rig.yaw, rig);
  // 頭は体より先に向く
  const quick = 1 - Math.exp(-dt * (cat.mode === 'swat' ? 22 : 13));
  rig.look += (eye.look - rig.look) * quick;
  rig.tilt += (eye.tilt - rig.tilt) * quick;
  rest = Math.max(rest, Math.abs(face - rig.yaw) * 10, Math.abs(eye.look - rig.look) * 10, Math.abs(eye.tilt - rig.tilt) * 10);

  // 歩き。奥や手前へ進む時は、床が縮んで見えるぶん足を速める
  const v = Math.hypot(cat.vx, cat.vy * 1.5) / cue.unit;
  const walking = strides(cat) && v > 8;
  rig.pace = walking ? v : rig.pace * Math.exp(-dt * 14);
  if (walking) rig.course = Math.atan2(cat.vy * 1.5, cat.vx);
  // その場で向きを変える時も、足を踏みかえる
  const turning = !walking && (cat.mode === 'walk' || cat.mode === 'sit' || cat.mode === 'drag') && Math.abs(rig.yawSpeed) > 2.2;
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
      rig.nextFlick = cue.noisy ? 0.45 + cue.random() * 0.5 : 2 + cue.random() * 4;
    }
    if (cue.noisy) rig.nextFlick = Math.min(rig.nextFlick, 0.95);
  }
  rest = Math.max(rest, carryYarn(rig, cat, cue.unit, dt), holdWrench(rig, cat, cue, dt));
  return rest > 0.12 || rig.blink > 0 || rig.flick > 0;
}

/** カーソルの動きを感じ取り、ドラッグに付き合う動きの拍を進める */
function feel(rig: Rig, cat: Cat, cue: Cue, dt: number): number {
  const p = cue.pointer;
  const from = rig.seen;
  if (p && from && cat.mode === 'drag') {
    rig.stir = Math.min(1, rig.stir + Math.hypot(p.x - from.x, p.y - from.y) / 55);
    // 絵の幅いっぱいになぞると、外側の星がちょうど 1 周する
    if (cat.drag === 'watch' && cue.part) rig.orbit = wrap(rig.orbit + ((p.x - from.x) / cue.part.w) * Math.PI * 2);
  }
  rig.seen = p && { ...p };
  rig.stir *= Math.exp(-dt * 1.5);
  const busy = cat.mode === 'drag' && cat.drag === 'push' ? ramp(rig.stir, 0.02, 0.3) : 0;
  // 手が止まったら、拍の区切りまで進めてから休む
  if (busy > 0.05 || rig.beat % 1 > 0.04) rig.beat += dt * 1.7;
  const eyeing = cat.mode === 'drag' && cat.drag === 'peek' && cat.rest > 0.3 && cat.still < 2.2 ? 1 : 0;
  rig.wiggle += (eyeing - rig.wiggle) * (1 - Math.exp(-dt * 12));
  return Math.max(rig.wiggle, rig.stir * 0.5);
}

/** レンチを取り出し、相手に掛けて、しまう */
function holdWrench(rig: Rig, cat: Cat, cue: Cue, dt: number): number {
  const drag = cat.mode === 'drag' && (cat.drag === 'push' || cat.drag === 'wrench') ? cat.drag : null;
  if (!drag && !rig.wrench) return 0;
  const p = cue.partner;
  const shoulder = project(shoulderOf(rig));
  const at = drag && p ? { x: (p.x - cat.x) / cue.unit, y: (p.y - cat.y) / cue.unit } : null;
  const far = at ? Math.hypot(at.x - shoulder.x, at.y - shoulder.y) : Infinity;
  // 着くまでは 4 本の足で走る。取り出すのは、相手がそばに来てから
  const gear = drag === 'wrench' && cue.part ? cue.part.turn : null;
  const ready = far < WRENCH.draw && (drag === 'push' || cat.rest > 0);
  if (!rig.wrench && !ready) return 0;
  rig.wrench ??= createWrench(shoulder, cat.face, gear);
  const mount = far < WRENCH.reach ? at : null;
  rig.wrench = moveWrench(rig.wrench, { held: drag !== null && far < WRENCH.lose, shoulder, face: cat.face, mount, gear }, dt);
  const w = rig.wrench;
  return w ? Math.max(Math.abs((drag ? 1 : 0) - w.size), Math.abs((mount ? 1 : 0) - w.fix)) : 0;
}

/** 両肩の真ん中 */
export const shoulderOf = (rig: Rig): Vec => {
  const wave = bounce(rig);
  return place(rig, rig.pose.chestF + 1.5 + wave.reach, rig.pose.chestU + wave.chest - 3, 0);
};

/** 毛糸玉をくわえ、運び、放す */
function carryYarn(rig: Rig, cat: Cat, unit: number, dt: number): number {
  const held = cat.mode === 'drag' && cat.drag === 'carry';
  if (!held && !rig.yarn) return 0;
  const mouth = project(mouthOf(rig));
  const at = { x: cat.x / unit + mouth.x, y: cat.y / unit + mouth.y };
  // 毛糸玉は、鼻先の床に転がって出てくる
  rig.yarn ??= createYarn(cat.x / unit + cat.face * 27, cat.y / unit - 1);
  const leaving = Math.abs(rig.yarn.x - cat.x / unit) > 52 || Math.abs(rig.yarn.y - cat.y / unit) > 60;
  rig.yarn = moveYarn(rig.yarn, { ...at, face: cat.face, vx: cat.vx / unit, vy: cat.vy / unit, floor: cat.y / unit, held, leaving }, dt, rig.time);
  return rig.yarn && !held ? 1 : 0;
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
  const f = hind ? p.hindF - p.lunge * Math.cos(rig.yaw) * (right ? 1 : -1) : p.foreF;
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

/** 肩から出す前足の、いちばん長い時と、肩より上げてよい高さ・下げてよい高さ。子猫の脚の長さに収める */
export const ARM = { long: 21, up: 9, down: 7 };

/**
 * 前足を出す向き。x、y は肩から相手まで（画面の右と下が正）。相手が高い所や遠くにいても腕は伸ばさず、
 * 顔の高さまでで、前へちょいっと出す。
 */
export function jab(x: number, y: number, face: 1 | -1): Point {
  const far = Math.hypot(x, y) || 1;
  const dy = clamp((y / far) * ARM.long, -ARM.up, ARM.down);
  return { x: face * Math.sqrt(ARM.long ** 2 - dy ** 2), y: dy };
}

/** 前足を持ち上げて出す時の、ひじ・足首・つま先。aim は足もとから相手まで */
export function reach(leg: { root: Vec; bend: Vec; end: Vec; toe: Vec }, hit: { reach: number; lift: number }, aim: Point, face: 1 | -1) {
  const { root, bend, end, toe } = leg;
  const from = project(root);
  const { x: dx, y: dy } = jab(aim.x - from.x, aim.y - from.y, face);
  // 溜めでは、胸の前で手首を曲げて構える
  const raised = { x: root.x + dx * 0.42, y: root.y - 3, z: root.z + 8 };
  const out = { x: root.x + dx, y: root.y - dy, z: root.z + 7 };
  const wrist = between(end, between(raised, out, hit.reach), hit.lift);
  const middle = between(root, wrist, 0.5);
  const elbow = between(bend, { ...middle, y: middle.y - 5 * (1 - Math.max(hit.reach, 0)) }, hit.lift);
  const n = Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y) || 1;
  const tip = { x: wrist.x + ((wrist.x - elbow.x) / n) * 1.6, y: wrist.y + ((wrist.y - elbow.y) / n) * 1.6, z: wrist.z };
  return { bend: elbow, end: wrist, toe: between(toe, tip, hit.lift) };
}
/** レンチを握る前足の、ひじ・足首・つま先。grip は足もとから握る所まで、k は握っている度合い */
export function clasp(leg: { root: Vec; bend: Vec; end: Vec; toe: Vec }, grip: Point, k: number) {
  const { root, bend, end, toe } = leg;
  const z = root.z + 7;
  const paw = { x: grip.x, y: (z * SIN - grip.y) / COS, z };
  const middle = between(root, paw, 0.5);
  // 近いほど、ひじを深く曲げる
  const slack = Math.max(0, 18 - Math.hypot(paw.x - root.x, paw.y - root.y)) * 0.5;
  return { bend: between(bend, { ...middle, y: middle.y - 2 - slack }, k), end: between(end, paw, k), toe: between(toe, paw, k) };
}
const between = (a: Vec, b: Vec, k: number): Vec => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), z: mix(a.z, b.z, k) });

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

/** 頭の向き。中心と、鼻先、上、右手側の向き（長さ 1） */
export interface Head {
  o: Vec;
  f: Vec;
  u: Vec;
  s: Vec;
}

/** 手前になる側。1 なら猫の右手側 */
export const sideOf = (rig: Rig) => (Math.cos(rig.yaw) >= 0 ? 1 : -1);

export function headOf(rig: Rig): Head {
  const wave = bounce(rig);
  const o = place(rig, rig.pose.headF + wave.reach, rig.pose.headU + wave.head, rig.pose.headS * sideOf(rig));
  const t = rig.tilt + rig.pose.nod;
  const [cy, sy, ct, st] = [Math.cos(rig.look), Math.sin(rig.look), Math.cos(t), Math.sin(t)];
  const f = { x: cy * ct, y: st, z: sy * ct };
  const u0 = { x: -cy * st, y: ct, z: -sy * st };
  const s0 = { x: -sy, y: 0, z: cy };
  const roll = rig.pose.roll * sideOf(rig);
  const [c, s] = [Math.cos(roll), Math.sin(roll)];
  return {
    o,
    f,
    u: { x: u0.x * c + s0.x * s, y: u0.y * c + s0.y * s, z: u0.z * c + s0.z * s },
    s: { x: s0.x * c - u0.x * s, y: s0.y * c - u0.y * s, z: s0.z * c - u0.z * s },
  };
}

/** お尻の、左右の振れ */
export const sway = (rig: Rig) => Math.sin(rig.time * 15) * 2.1 * rig.wiggle;

/** 口の位置。くわえる物の芯 */
export function mouthOf(rig: Rig): Vec {
  const { o, f, u } = headOf(rig);
  return { x: o.x + f.x * 15 - u.x * 13, y: o.y + f.y * 15 - u.y * 13, z: o.z + f.z * 15 - u.z * 13 };
}

/** 開いた目の割合。姿勢、まばたき、薄目を合わせる */
export function eyeOpen(rig: Rig, right: boolean): number {
  const blink = rig.blink > 0 ? 1 - Math.sin((rig.blink / BLINK) * Math.PI) : 1;
  const peek = right ? rig.peek * 0.8 : 0;
  return clamp(Math.max(rig.pose.lids * blink, peek), 0, 1);
}

/** 耳を振る動き。-1〜1 */
export const earFlick = (rig: Rig, side: 1 | -1) =>
  rig.flick > 0 && rig.flickSide === side ? Math.sin((rig.flick / FLICK) * Math.PI * 4) * (rig.flick / FLICK) : 0;
