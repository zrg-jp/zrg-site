// 動いているものがある間だけ、1 本の requestAnimationFrame を回す。
// 何も動いていなければ止まるので、眺めているだけの間は CPU を使わない。

/** 続けるなら true を返す。dt は前のコマからの秒数で、最大 0.25 */
type Step = (dt: number, now: number) => boolean;

const active = new Set<Step>();
let frame = 0;
let last = 0;

function tick(now: number) {
  // 端末が重くても、実際の時間どおりに進める。計算が跳ねないよう、刻みは各自で細かくする
  const dt = Math.min(Math.max((now - last) / 1000, 0), 1 / 4);
  last = now;
  for (const step of [...active]) if (!step(dt, now)) active.delete(step);
  // 処理の途中で run() が呼ばれても二重に予約しないよう、frame は最後まで空けない
  frame = active.size ? requestAnimationFrame(tick) : 0;
}

export function run(step: Step) {
  active.add(step);
  if (frame) return;
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

export const halt = (step: Step) => active.delete(step);

export interface Spring {
  value: number;
  speed: number;
}
/** ばねで目標へ寄せる。行きすぎてから戻る量は damping で決まる。still より小さい動きは止まったとみなす */
export function pull(s: Spring, goal: number, dt: number, stiffness: number, damping: number, still = 0.0005): boolean {
  // 固いばねでも発散しないよう、細かく刻む
  const steps = Math.max(1, Math.ceil(dt * 120));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    s.speed += (stiffness * (goal - s.value) - damping * s.speed) * h;
    s.value += s.speed * h;
  }
  return Math.abs(goal - s.value) > still || Math.abs(s.speed) > still * 10;
}
