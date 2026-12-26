// 猫が両手で持つ小さなレンチ。つまみを押す時は口をつまみに当て、歯車を回す時は軸に掛けて歯車と一緒に回す。
// 画面に触れない純粋な計算。座標は、猫の足もとを原点に画面の右と下を正とし、長さの単位は骨組み（cat-rig.ts）と同じ。
import type { Point } from './cat.ts';

export interface Wrench {
  /** 口（はさむ所）の位置と、口から柄へ向かう角度 */
  x: number;
  y: number;
  turn: number;
  /** 取り出した度合いと、相手に掛かっている度合い（0〜1） */
  size: number;
  fix: number;
  /** 直前の、歯車の角度。歯車を回していない時は null */
  gear: number | null;
  /** 歯車と一緒に回る速さ（ラジアン/秒） */
  spin: number;
}

export interface Work {
  /** 使っているか。false ならしまう */
  held: boolean;
  shoulder: Point;
  face: 1 | -1;
  /** 口を掛ける所。届かない時は null */
  mount: Point | null;
  /** 歯車の角度。つまみを押す時は null */
  gear: number | null;
}

/**
 * 長さと、両手の間。hold は、つまみを押す時と歯車を回す時の、口から先の手まで。rim はつまみの半径。
 * draw・reach・lose は、取り出す、掛けられる、しまう、肩からの距離
 */
export const WRENCH = { long: 35, step: 7.5, hold: { knob: 16, gear: 12 }, rim: 11, draw: 62, reach: 70, lose: 100 };

const TAU = Math.PI * 2;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const toward = (now: number, to: number, step: number) => now + Math.max(-step, Math.min(step, to - now));
/** 近い方を回る、角度の差 */
const gap = (from: number, to: number) => ((((to - from + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

/** 使わない間は、口を前の上に向けて、胸の前に立てて持つ */
const resting = (face: 1 | -1) => Math.PI / 2 + face * 0.45;

/** 口から、先の手まで */
export const holdOf = (gear: number | null) => (gear === null ? WRENCH.hold.knob : WRENCH.hold.gear);

export const createWrench = (shoulder: Point, face: 1 | -1, gear: number | null): Wrench => ({
  ...rest(shoulder, face, resting(face), gear),
  turn: resting(face),
  size: 0,
  fix: 0,
  gear,
  spin: 0,
});

function rest(shoulder: Point, face: 1 | -1, turn: number, gear: number | null): Point {
  const hands = holdOf(gear) + WRENCH.step / 2;
  return { x: shoulder.x + face * 12 - Math.cos(turn) * hands, y: shoulder.y + 2 - Math.sin(turn) * hands };
}

/** dt 秒ぶん動かす。しまい終わったら null を返す */
export function moveWrench(wrench: Wrench, to: Work, dt: number): Wrench | null {
  const { shoulder, face } = to;
  // しまう間も、持つ所は変えない
  const gear = to.held ? to.gear : wrench.gear;
  const mount = to.held ? to.mount : null;
  const size = toward(wrench.size, to.held ? 1 : 0, dt / (to.held ? 0.14 : 0.2));
  if (size <= 0 && !to.held) return null;
  const fix = toward(wrench.fix, mount ? 1 : 0, dt / 0.16);
  let { turn } = wrench;
  const soft = Math.exp(-dt * 12);
  let spin = wrench.spin * soft;
  if (gear !== null && wrench.gear !== null && wrench.fix >= 1) {
    // 掛かったら、歯車と同じだけ回る
    const turned = gap(wrench.gear, gear);
    turn += turned;
    if (dt > 0) spin += (turned * (1 - soft)) / dt;
  } else {
    const want = mount ? Math.atan2(shoulder.y + 3 - mount.y, shoulder.x - mount.x) : resting(face);
    turn += gap(turn, want) * (1 - Math.exp(-dt * 22));
  }
  const free = rest(shoulder, face, turn, gear);
  // 押す時は、つまみの中心ではなく縁に当てる
  const rim = gear === null ? WRENCH.rim : 0;
  const k = mount ? fix * fix * (3 - 2 * fix) : 0;
  const x = mount ? mix(free.x, mount.x + Math.cos(turn) * rim, k) : mix(free.x, wrench.x, fix);
  const y = mount ? mix(free.y, mount.y + Math.sin(turn) * rim, k) : mix(free.y, wrench.y, fix);
  return { x, y, turn, size, fix, gear, spin };
}

/** 両手で握る所。0 が口に近い手 */
export const handOf = (wrench: Wrench, hand: 0 | 1): Point => {
  const far = holdOf(wrench.gear) + hand * WRENCH.step;
  return { x: wrench.x + Math.cos(wrench.turn) * far, y: wrench.y + Math.sin(wrench.turn) * far };
};
