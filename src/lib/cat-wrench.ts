// 猫が口にくわえる小さなレンチ。はさむ所を相手（つまみの縁か、歯車の軸）に掛け、柄の端を口に合わせる。
// 画面に触れない純粋な計算。座標は、猫の足もとを原点に画面の右と下を正とし、長さの単位は骨組み（cat-rig.ts）と同じ。
import type { Point } from './cat.ts';

export interface Wrench {
  /** はさむ所の位置と、そこから口へ向かう角度 */
  x: number;
  y: number;
  turn: number;
  /** はさむ所から、くわえている所まで */
  grip: number;
  /** 取り出した度合いと、相手に掛かっている度合い（0〜1） */
  size: number;
  fix: number;
  /** 歯車の軸に掛けているか */
  geared: boolean;
}

export interface Work {
  /** 使っているか。false ならしまう */
  held: boolean;
  /** 口の位置 */
  mouth: Point;
  face: 1 | -1;
  /** 相手の真ん中。離れすぎている時は null */
  mount: Point | null;
  geared: boolean;
}

/**
 * long は、はさむ所から柄の端まで。hold は、ふだんくわえている所まで。rim はつまみの半径。
 * 相手と口の間が少し伸び縮みしても、near から long の間で、くわえる所を柄の上で滑らせて合わせる
 */
export const WRENCH = { long: 38, hold: 32, near: 17, rim: 11 };
/** レンチをくわえている時の、足もとから見た口の高さと、頭の中心までと、そこから口先までの、前への長さ */
export const BITE = { up: 21.5, neck: 19.5, nose: 14 };

const TAU = Math.PI * 2;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const toward = (now: number, to: number, step: number) => now + clamp(to - now, -step, step);
/** 近い方を回る、角度の差 */
export const gap = (from: number, to: number) => ((((to - from + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

/** 相手に掛けない間は、はさむ所を前の少し上へ向ける */
const resting = (face: 1 | -1) => Math.PI / 2 + face * 1.25;

export const createWrench = (mouth: Point, face: 1 | -1, geared: boolean): Wrench => ({
  ...jaw(mouth, resting(face), WRENCH.hold),
  turn: resting(face),
  grip: WRENCH.hold,
  size: 0,
  fix: 0,
  geared,
});

const jaw = (mouth: Point, turn: number, grip: number): Point => ({ x: mouth.x - Math.cos(turn) * grip, y: mouth.y - Math.sin(turn) * grip });

/** dt 秒ぶん動かす。いつも口から離れない。しまい終わったら null を返す */
export function moveWrench(wrench: Wrench, to: Work, dt: number): Wrench | null {
  const { mouth } = to;
  const { mount, geared } = to;
  const size = toward(wrench.size, to.held ? 1 : 0, dt / (to.held ? 0.14 : 0.2));
  if (size <= 0 && !to.held) return null;
  // 口を離したら、向きは変えずに外して、そのまましまう
  if (!to.held) return { ...wrench, ...jaw(mouth, wrench.turn, wrench.grip), size, fix: 0 };
  const fix = toward(wrench.fix, mount ? 1 : 0, dt / 0.16);
  const far = mount ? Math.hypot(mouth.x - mount.x, mouth.y - mount.y) : 0;
  const turn = mount && far > 1 ? Math.atan2(mouth.y - mount.y, mouth.x - mount.x) : resting(to.face);
  // つまみは中心ではなく縁に当て、歯車は軸の真ん中に掛ける
  const grip = mount ? clamp(far - (geared ? 0 : WRENCH.rim), WRENCH.near, WRENCH.long) : WRENCH.hold;
  // 掛かったら、相手と口を結ぶ向きにぴったり合わせる。それまでは、なめらかに寄せる
  const k = mount && fix >= 1 ? 1 : 1 - Math.exp(-dt * (mount ? 26 : 14));
  const now = { turn: wrench.turn + gap(wrench.turn, turn) * k, grip: mix(wrench.grip, grip, k) };
  return { ...now, ...jaw(mouth, now.turn, now.grip), size, fix, geared };
}
