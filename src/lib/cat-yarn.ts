// 猫がくわえて運ぶ毛糸玉と、そこから垂れる短い糸。画面に触れない純粋な計算。
// 座標は、画面の右と下を正とする平面で、長さの単位は骨組み（cat-rig.ts）と同じ。
// 猫が動くと糸が遅れてなびくよう、猫ではなくページに対する位置で持つ。

interface Knot {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface Yarn extends Knot {
  held: boolean;
  /** 口とのずれ。くわえると 0 になる */
  dx: number;
  dy: number;
  /** くわえに来てからの秒数 */
  caught: number;
  /** 見た目の大きさ（0〜1）と、そのばねの速さ */
  size: number;
  grow: number;
  /** 転がった角度 */
  turn: number;
  /** 放してからの秒数 */
  loose: number;
  thread: Knot[];
}

export interface Hold {
  /** 口の位置 */
  x: number;
  y: number;
  face: 1 | -1;
  /** 猫の速さと、足もとの高さ */
  vx: number;
  vy: number;
  floor: number;
  /** くわえているか。false なら放す */
  held: boolean;
  /** 猫が離れていく。描ける範囲から出る前に、しまう */
  leaving: boolean;
}

/** 玉の半径と、糸の節の数・長さ。糸は短く、尾っぽほど */
export const BALL = 6.6;
export const KNOTS = 9;
export const KNOT_GAP = 4;
/** 猫が頭を下げて、玉に届くまでの秒数 */
const REACH = 0.13;
/** 放した玉が、消え始めるまでと、消えるまでの秒数 */
const LINGER = 0.95;
const FADE = 0.25;
const GRAVITY = 620;

export const createYarn = (x: number, y: number): Yarn => ({
  x,
  y,
  vx: 0,
  vy: 0,
  held: true,
  dx: 0,
  dy: 0,
  caught: 0,
  size: 0.2,
  grow: 0,
  turn: 0,
  loose: 0,
  thread: Array.from({ length: KNOTS }, (_, i) => ({ x: x + i * 0.6, y, vx: 0, vy: 0 })),
});

/** dt 秒ぶん進める。消えたら null を返す */
export function moveYarn(yarn: Yarn, to: Hold, dt: number, time: number): Yarn | null {
  // 描画を再開した直後は、経過時間が 0 のことがある。速さを割り算で求めるので、進めない
  if (dt <= 0) return yarn;
  if (to.held) {
    // 落とした玉を、くわえ直すこともある
    if (!yarn.held) yarn.caught = 0;
    yarn.caught += dt;
    if (yarn.caught < REACH) {
      yarn.dx = yarn.x - to.x;
      yarn.dy = yarn.y - to.y;
    } else {
      const near = Math.exp(-dt * 24);
      yarn.dx *= near;
      yarn.dy *= near;
    }
    Object.assign(yarn, { held: true, loose: 0, x: to.x + yarn.dx, y: to.y + yarn.dy, vx: to.vx, vy: to.vy });
  } else {
    if (yarn.held) Object.assign(yarn, { held: false, vx: to.vx * 0.35 + to.face * 22, vy: -40 });
    yarn.loose += dt;
    yarn.vy += GRAVITY * dt;
    yarn.x += yarn.vx * dt;
    yarn.y += yarn.vy * dt;
    yarn.turn += (yarn.vx * dt) / BALL;
    const rest = to.floor + 5 - BALL;
    if (yarn.y > rest) {
      yarn.y = rest;
      // 毛糸なので、小さく 2 回ほど弾んで転がる
      yarn.vy = yarn.vy > 50 ? -yarn.vy * 0.42 : 0;
      yarn.vx *= Math.exp(-dt * 3.2);
    }
  }
  const going = yarn.loose > LINGER || (to.leaving && !to.held);
  if (going) {
    yarn.size -= dt / FADE;
    if (yarn.size <= 0) return null;
  } else {
    yarn.grow += (380 * (1 - yarn.size) - 24 * yarn.grow) * dt;
    yarn.size += yarn.grow * dt;
  }
  moveThread(yarn, to.floor + 4, dt, time);
  return yarn;
}

function moveThread(yarn: Yarn, floor: number, dt: number, time: number) {
  const { thread } = yarn;
  // 結び目は玉の下の、進む向きと反対側
  const back = Math.max(-1, Math.min(1, -yarn.vx / 160));
  const root = { x: yarn.x + back * BALL * 0.75 * yarn.size, y: yarn.y + BALL * 0.6 * yarn.size };
  const before = thread.map(({ x, y }) => [x, y]);
  const air = Math.exp(-dt * 5);
  const speed = Math.min(Math.hypot(yarn.vx, yarn.vy) / 200, 1);
  thread.forEach((k, i) => {
    if (!i) return;
    // 走るほど、先の方が上下にひらひらする
    const flutter = Math.sin(time * 17 - i * 1.1) * speed * 1500 * (i / KNOTS);
    k.vx *= air;
    k.vy = (k.vy + (GRAVITY * (1 - speed * 0.25) + flutter) * dt) * air;
    k.x += k.vx * dt;
    k.y += k.vy * dt;
  });
  thread[0].x = root.x;
  thread[0].y = root.y;
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 1; i < KNOTS; i++) {
      const [a, b] = [thread[i - 1], thread[i]];
      const [x, y] = [b.x - a.x, b.y - a.y];
      const d = Math.hypot(x, y) || 1e-6;
      if (d <= KNOT_GAP) continue;
      // 糸は伸びないが、縮むのは自由
      const pull = (d - KNOT_GAP) / d / (i === 1 ? 1 : 2);
      b.x -= x * pull;
      b.y -= y * pull;
      if (i > 1) {
        a.x += x * pull;
        a.y += y * pull;
      }
    }
  }
  // 重なりの直しの残りは、玉の側から順に詰めて、必ず短いままにする
  for (let i = 1; i < KNOTS; i++) {
    const [a, b] = [thread[i - 1], thread[i]];
    b.y = Math.min(b.y, floor);
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d <= KNOT_GAP) continue;
    b.x = a.x + ((b.x - a.x) / d) * KNOT_GAP;
    b.y = a.y + ((b.y - a.y) / d) * KNOT_GAP;
  }
  thread.forEach((k, i) => {
    k.vx = (k.x - before[i][0]) / dt;
    k.vy = (k.y - before[i][1]) / dt;
  });
}
