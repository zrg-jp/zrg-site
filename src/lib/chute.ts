// ADR-20261223-1216
// ゴールの鐘から、ページの最初のレールまで球を運ぶ 1 本の筒。ゆるい下り、曲がり、まっすぐな落下の順に続く。
import type { Point } from './curve.ts';

/** 下りの傾き（縦 ÷ 横）。ふだんは MAX で、曲がりが floor までに終わらない時だけ MIN まで緩める */
const SLOPE = { min: 0.08, max: 0.2 };
/** 曲がりを始める前に残す、まっすぐな口の長さ */
const LEAD = 6;

/**
 * 筒の下端（口金の下）からレールまでの高さ。球 1 個ぶんが通って、レールの上へ落ちる。
 * global.css の --pipe-gap と同じ値にする
 */
export const PIPE_GAP = 54;

export interface Chute {
  /** 筒の中心線。口から出口まで、球が進む順 */
  points: Point[];
  /** まっすぐ落ちる部分が始まる点の番号 */
  fall: number;
}

/**
 * from の口から右下へ下り、横位置 x で真下へ曲がって bottom で終わる。
 * 曲がりは floor より上で終える（操作パネルの文字に掛けないため）。半径は、口との間に入る分まで小さくする
 */
export function chutePath(from: Point, x: number, bottom: number, radius: number, floor = bottom): Chute {
  const run = Math.max(x - from.x, LEAD + 1);
  // 先に傾きを緩め、それでも足りなければ半径を 6 割まで縮める
  const room = floor - from.y;
  const want = Math.min(radius, Math.max(room - run * SLOPE.min, radius * 0.6));
  const slope = Math.min(Math.max((room - want) / run, SLOPE.min), SLOPE.max);
  const turn = Math.PI / 2 - Math.atan(slope);
  const cut = Math.tan(turn / 2);
  const n = Math.hypot(1, slope);
  const r = Math.min(want, (run * n - LEAD) / cut);
  const dir = { x: 1 / n, y: slope / n };
  const corner = { x: from.x + run, y: from.y + run * slope };
  // 曲がりの中心は、落ちる線から左へ r
  const center = { x: corner.x - r, y: corner.y + r * cut };
  const points: Point[] = [from];
  const STEPS = 18;
  for (let i = 0; i <= STEPS; i++) {
    const a = turn * (1 - i / STEPS);
    points.push({ x: center.x + r * Math.cos(a), y: center.y - r * Math.sin(a) });
  }
  // 口と曲がりの間は直線なので、向きだけがそろっていればよい
  points[1] = { x: corner.x - dir.x * r * cut, y: corner.y - dir.y * r * cut };
  const fall = points.length - 1;
  points.push({ x: corner.x, y: Math.max(bottom, points[fall].y + 1) });
  return { points, fall };
}

/** 中心線から、進む向きの左手へ d だけ離した線 */
export function beside(points: readonly Point[], d: number): Point[] {
  return points.map((p, i) => {
    const a = points[Math.max(i - 1, 0)];
    const b = points[Math.min(i + 1, points.length - 1)];
    // 直線と曲がりのつなぎ目で線が寄らないよう、前後の向きを同じ重さで混ぜる
    const u = unit(a, p);
    const v = unit(p, b);
    const n = Math.hypot(u.x + v.x, u.y + v.y) || 1;
    return { x: p.x + ((u.y + v.y) / n) * d, y: p.y - ((u.x + v.x) / n) * d };
  });
}
const unit = (a: Point, b: Point) => {
  const n = Math.hypot(b.x - a.x, b.y - a.y);
  return n ? { x: (b.x - a.x) / n, y: (b.y - a.y) / n } : { x: 0, y: 0 };
};

export const lengthOf = (points: readonly Point[]) =>
  points.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) : 0), 0);

/** 終わりから back だけ戻った所の位置と、進む向き */
export function fromEnd(points: readonly Point[], back: number): Point & { dx: number; dy: number } {
  let rest = Math.max(back, 0);
  for (let i = points.length - 1; i > 0; i--) {
    const a = points[i - 1];
    const b = points[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (!d || (rest > d && i > 1)) {
      rest -= d;
      continue;
    }
    const f = Math.min(rest / d, 1);
    return { x: b.x + (a.x - b.x) * f, y: b.y + (a.y - b.y) * f, dx: (b.x - a.x) / d, dy: (b.y - a.y) / d };
  }
  return { ...points[points.length - 1], dx: 0, dy: 1 };
}
