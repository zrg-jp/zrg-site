// 寝床の猫の動き。画面にも時間にも触れない純粋な計算で、描画と音は src/scripts/cat.ts が行う。
//
//   sleep ──起こす──▶ wake ──▶ sit ◀──▶ walk（カーソルを追う）
//                              │ ▲         │
//                      止まって 4 秒│ │動いた   └─ クリック ──▶ swat ──▶ sit
//                              ▼ │
//                              nap
//   sit / walk / nap / swat ──寝かせる──▶ home（寝床へ歩く）──着く──▶ sleep

export interface Point {
  x: number;
  y: number;
}

export type Mode = 'sleep' | 'wake' | 'walk' | 'sit' | 'swat' | 'nap' | 'home';

export interface Cat {
  mode: Mode;
  /** 足もとの位置（画面の px） */
  x: number;
  y: number;
  /** 向き。1 が右 */
  face: 1 | -1;
  /** 今の状態になってからの秒数 */
  t: number;
  /** カーソルが止まっている秒数 */
  still: number;
}

export interface Scene {
  /** 寝床の上、猫の足もとの位置 */
  bed: Point;
  /** ポインターの位置。画面の外やまだ動かしていない時は null */
  pointer: Point | null;
  /** 追いかけてよいか。細かく指せるポインターで、動きを減らす設定ではない時だけ */
  follow: boolean;
  width: number;
  height: number;
}

/** 起きるまでの秒数 */
export const WAKE_TIME = 0.6;
/** 猫パンチの秒数 */
export const SWAT_TIME = 0.42;
/** カーソルが止まってから昼寝するまでの秒数 */
export const NAP_AFTER = 4;
/** 追いかける最高速度（px/秒）と、寝床へ戻る速度 */
export const SPEED = 330;
export const HOME_SPEED = 460;
/** 着いたとみなす距離と、離れたら歩き出す距離 */
export const ARRIVE = 5;
export const LEAVE = 28;
/** この距離より小さなカーソルの揺れは、動いたことにしない */
export const JITTER = 3;
/** カーソルから見た猫の足もと。少し後ろの斜め下 */
export const OFFSET: Point = { x: 44, y: 46 };
/** 猫の大きさ（px）。画面の端から出さないための余白 */
export const SIZE = { w: 84, h: 64 };

export const asleep = (bed: Point): Cat => ({ mode: 'sleep', x: bed.x, y: bed.y, face: 1, t: 0, still: 0 });

export const isAwake = (cat: Cat) => cat.mode !== 'sleep';

/** 追いかけてよい端末か。指の端末と、動きを減らす設定では追いかけない */
export const canFollow = (env: { fine: boolean; calm: boolean }) => env.fine && !env.calm;

/** 保存する値。寝床へ戻る途中は、寝かせたものとして保存する。初めての人は何も保存されておらず、寝たまま */
export const keep = (cat: Cat) => (cat.mode === 'sleep' || cat.mode === 'home' ? 'asleep' : 'awake');
export const wasAwake = (stored: string | null) => stored === 'awake';

/** 保存から戻した猫。起きていた猫は、起きる動きを省いて寝床に座っている */
export const restore = (stored: string | null, bed: Point): Cat =>
  wasAwake(stored) ? { ...asleep(bed), mode: 'sit' } : asleep(bed);

export const wake = (cat: Cat): Cat => (cat.mode === 'sleep' ? { ...cat, mode: 'wake', t: 0, still: 0 } : cat);

/** 寝かせる。寝床にいるなら、その場で寝る */
export function bedtime(cat: Cat, bed: Point): Cat {
  if (cat.mode === 'sleep') return cat;
  if (Math.hypot(cat.x - bed.x, cat.y - bed.y) <= ARRIVE) return asleep(bed);
  return { ...cat, mode: 'home', t: 0, face: bed.x >= cat.x ? 1 : -1 };
}

/** 寝床のボタンを押した時。寝ていれば起こし、起きていれば寝かせ、戻る途中なら引き止める */
export function toggle(cat: Cat, bed: Point): Cat {
  if (cat.mode === 'sleep') return wake(cat);
  if (cat.mode === 'home') return { ...cat, mode: 'sit', t: 0, still: 0 };
  return bedtime(cat, bed);
}

const busy = (cat: Cat) => cat.mode === 'sleep' || cat.mode === 'wake' || cat.mode === 'home';

/** ページのどこかをクリックした。猫パンチをする。追いかけない時と、寝ている・起きる・戻る途中は何もしない */
export function poke(cat: Cat, at: Point, follow: boolean): Cat {
  if (!follow || busy(cat)) return cat;
  return { ...cat, mode: 'swat', t: 0, still: 0, face: at.x >= cat.x ? 1 : -1 };
}

export const hasMoved = (from: Point | null, to: Point) => !from || Math.hypot(to.x - from.x, to.y - from.y) >= JITTER;

/** カーソルが動いた。止まっている時間を数え直し、昼寝していれば起こす */
export function moved(cat: Cat): Cat {
  if (cat.mode === 'sleep' || cat.mode === 'home') return cat;
  return { ...cat, still: 0, ...(cat.mode === 'nap' ? { mode: 'sit' as const, t: 0 } : {}) };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 猫がいたい場所。カーソルの少し後ろの斜め下で、来た側にとどまる。画面の外へは出さない */
export function goal(cat: Cat, scene: Scene): Point | null {
  const p = scene.pointer;
  if (!p) return null;
  const side = cat.x <= p.x ? -1 : 1;
  const half = SIZE.w / 2;
  return {
    x: clamp(p.x + side * OFFSET.x, half, Math.max(half, scene.width - half)),
    y: clamp(p.y + OFFSET.y, SIZE.h, Math.max(SIZE.h, scene.height - 4)),
  };
}

function approach(cat: Cat, to: Point, speed: number, dt: number): { cat: Cat; arrived: boolean } {
  const dx = to.x - cat.x;
  const dy = to.y - cat.y;
  const d = Math.hypot(dx, dy);
  const step = Math.min(d, speed * dt);
  const face = Math.abs(dx) > 2 ? (dx > 0 ? 1 : -1) : cat.face;
  if (step >= d) return { cat: { ...cat, x: to.x, y: to.y, face }, arrived: true };
  return { cat: { ...cat, x: cat.x + (dx / d) * step, y: cat.y + (dy / d) * step, face }, arrived: false };
}

/** 遠いほど速く、近づくとゆっくり */
const pace = (d: number) => clamp(d * 5, 70, SPEED);

/** dt 秒ぶん進める */
export function advance(cat: Cat, scene: Scene, dt: number): Cat {
  const next: Cat = { ...cat, t: cat.t + dt };
  switch (cat.mode) {
    case 'sleep':
      return { ...next, x: scene.bed.x, y: scene.bed.y, t: 0 };
    case 'wake':
      // 起きている間に寝床が動いても、足もとを寝床へそろえる
      return { ...next, x: scene.bed.x, y: scene.bed.y, ...(next.t >= WAKE_TIME ? { mode: 'sit' as const, t: 0 } : {}) };
    case 'swat':
      return next.t >= SWAT_TIME ? { ...next, mode: 'sit', t: 0 } : next;
    case 'nap':
      return { ...next, still: cat.still + dt };
    case 'home': {
      const { cat: walked, arrived } = approach(next, scene.bed, HOME_SPEED, dt);
      return arrived ? asleep(scene.bed) : walked;
    }
    case 'sit':
    case 'walk': {
      const still = cat.still + dt;
      const to = scene.follow ? goal(cat, scene) : null;
      if (!to) {
        if (cat.mode === 'walk') return { ...next, mode: 'sit', t: 0, still };
        const sleepy = scene.follow && still >= NAP_AFTER && next.t >= 0.8;
        return sleepy ? { ...next, mode: 'nap', t: 0, still } : { ...next, still };
      }
      const d = Math.hypot(to.x - cat.x, to.y - cat.y);
      if (cat.mode === 'sit') {
        if (d > LEAVE) return advance({ ...cat, mode: 'walk', t: 0 }, scene, dt);
        const sleepy = still >= NAP_AFTER && next.t >= 0.8;
        return sleepy ? { ...next, mode: 'nap', t: 0, still } : { ...next, still };
      }
      const { cat: walked } = approach({ ...next, still }, to, pace(d), dt);
      return Math.hypot(to.x - walked.x, to.y - walked.y) <= ARRIVE ? { ...walked, mode: 'sit', t: 0 } : walked;
    }
  }
}

/** 次のコマも描く必要があるか。座っていて昼寝を待つ間も数える。昼寝・睡眠・追いかけない時は止める */
export function needsFrame(cat: Cat, scene: Scene): boolean {
  switch (cat.mode) {
    case 'sleep':
    case 'nap':
      return false;
    case 'wake':
    case 'swat':
    case 'walk':
    case 'home':
      return true;
    case 'sit': {
      if (!scene.follow) return false;
      const to = goal(cat, scene);
      if (to && Math.hypot(to.x - cat.x, to.y - cat.y) > LEAVE) return true;
      return cat.still < NAP_AFTER || cat.t < 0.8;
    }
  }
}
