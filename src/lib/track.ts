// ADR-20261223-0447
// レールの形と、その上を転がる球の計算。描画にもページにも依存しない。
//
// 球は滑らずに転がり、レールから離れないものとする。中身の詰まった球は
// 運動エネルギーの 2/7 が回転に回るため、斜面方向の加速度は g·sinθ の 5/7 になる。

export const WIDTH = 3;
export const START_Y = 1.45;
export const END_Y = 0.35;
export const MIN_Y = 0.06;
export const MAX_Y = 1.5;

/** つまみの横位置。出だしの傾きが効くので、左ほど間隔を詰めている。 */
export const KNOB_X = [0.2, 0.7, 1.35, 2.2] as const;

const G = 9.80665;
const ROLL = 5 / 7;
/** 転がり抵抗。これがないと、谷で止まるはずの球が永久に揺れ続ける。 */
const RESISTANCE = 0.003;
const STEP = 1 / 2400;
export const RATE = 120;
export const TIME_LIMIT = 5;

export interface Track {
  /** 等間隔の x に対する高さ */
  heights: Float64Array;
  /** 始点からの道のり */
  distance: Float64Array;
  length: number;
}

export interface Run {
  /** ゴールまでの秒数。たどり着けなければ null */
  time: number | null;
  /** 1/RATE 秒ごとの [x, y, 転がった距離] */
  frames: Float32Array;
  frameCount: number;
}

const SAMPLES = 900;

const straightY = (x: number) => START_Y + ((END_Y - START_Y) * x) / WIDTH;

function measure(heights: Float64Array): Track {
  const distance = new Float64Array(heights.length);
  const dx = WIDTH / (heights.length - 1);
  for (let i = 1; i < heights.length; i++) {
    distance[i] = distance[i - 1] + Math.hypot(dx, heights[i] - heights[i - 1]);
  }
  return { heights, distance, length: distance[distance.length - 1] };
}

/** つまみを通る滑らかな曲線（PCHIP）。つまみの間で勝手に膨らまない。 */
export function trackFromKnobs(knobs: readonly number[]): Track {
  const xs = [0, ...KNOB_X, WIDTH];
  const ys = [START_Y, ...knobs, END_Y];
  const n = xs.length;
  const h = xs.slice(1).map((x, i) => x - xs[i]);
  const slope = h.map((width, i) => (ys[i + 1] - ys[i]) / width);
  const m = new Array<number>(n);
  m[0] = slope[0];
  m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slope[i - 1] * slope[i] <= 0) m[i] = 0;
    else {
      const a = 2 * h[i] + h[i - 1];
      const b = h[i] + 2 * h[i - 1];
      m[i] = (a + b) / (a / slope[i - 1] + b / slope[i]);
    }
  }
  const heights = new Float64Array(SAMPLES + 1);
  let k = 0;
  for (let i = 0; i <= SAMPLES; i++) {
    const x = (WIDTH * i) / SAMPLES;
    while (k < n - 2 && x > xs[k + 1]) k++;
    const t = (x - xs[k]) / h[k];
    const t2 = t * t;
    const t3 = t2 * t;
    heights[i] =
      (2 * t3 - 3 * t2 + 1) * ys[k] +
      (t3 - 2 * t2 + t) * h[k] * m[k] +
      (3 * t2 - 2 * t3) * ys[k + 1] +
      (t3 - t2) * h[k] * m[k + 1];
  }
  return measure(heights);
}

export const straightKnobs = () => KNOB_X.map(straightY);
export const straightTrack = () => trackFromKnobs(straightKnobs());

/** 始点とゴールを結ぶサイクロイド（摩擦がなければ最も早く着く曲線）の高さ */
export function cycloidY(): (x: number) => number {
  const drop = START_Y - END_Y;
  // (θ - sinθ) / (1 - cosθ) = 横 / 縦 となる θ を二分法で求める
  let lo = 1e-6;
  let hi = 2 * Math.PI - 1e-6;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if ((mid - Math.sin(mid)) / (1 - Math.cos(mid)) < WIDTH / drop) lo = mid;
    else hi = mid;
  }
  const r = drop / (1 - Math.cos(lo));
  return (x) => {
    let a = 0;
    let b = 2 * Math.PI;
    for (let i = 0; i < 60; i++) {
      const mid = (a + b) / 2;
      if (r * (mid - Math.sin(mid)) < x) a = mid;
      else b = mid;
    }
    return START_Y - r * (1 - Math.cos(a));
  };
}

export function cycloidTrack(): Track {
  const y = cycloidY();
  const heights = new Float64Array(SAMPLES + 1);
  for (let i = 0; i <= SAMPLES; i++) heights[i] = y((WIDTH * i) / SAMPLES);
  heights[SAMPLES] = END_Y;
  return measure(heights);
}

export const presets = {
  straight: straightKnobs(),
  zigzag: [0.7, 0.98, 0.3, 0.62],
  dive: [0.4, 0.12, 0.08, 0.12],
  cycloid: KNOB_X.map(cycloidY()),
} satisfies Record<string, number[]>;

export type PresetName = keyof typeof presets;

export function heightAt(track: Track, x: number): number {
  const u = (Math.min(Math.max(x, 0), WIDTH) / WIDTH) * (track.heights.length - 1);
  const i = Math.min(Math.floor(u), track.heights.length - 2);
  return track.heights[i] + (track.heights[i + 1] - track.heights[i]) * (u - i);
}

export function simulate(track: Track): Run {
  const { heights, distance, length } = track;
  const dx = WIDTH / (heights.length - 1);
  const every = Math.round(1 / STEP / RATE);
  const frames = new Float32Array((TIME_LIMIT * RATE + 2) * 3);
  let frameCount = 0;
  let s = 0;
  let v = 0;
  let i = 0;
  let time: number | null = null;

  const push = () => {
    const f = (s - distance[i]) / (distance[i + 1] - distance[i]);
    frames[frameCount * 3] = (i + f) * dx;
    frames[frameCount * 3 + 1] = heights[i] + (heights[i + 1] - heights[i]) * f;
    frames[frameCount * 3 + 2] = s;
    frameCount++;
  };

  push();
  const steps = TIME_LIMIT / STEP;
  for (let n = 1; n <= steps; n++) {
    const ds = distance[i + 1] - distance[i];
    const sin = (heights[i + 1] - heights[i]) / ds;
    const drag = RESISTANCE * G * (dx / ds);
    const pull = -G * sin;
    // 止まっている球は、傾きが転がり抵抗に勝つまで動き出さない
    const net = v === 0 && Math.abs(pull) <= drag ? 0 : pull - drag * Math.sign(v || pull);
    const next = v + ROLL * net * STEP;
    v = v !== 0 && Math.sign(next) !== Math.sign(v) && Math.abs(pull) <= drag ? 0 : next;
    const before = s;
    s += v * STEP;
    if (s < 0) {
      s = 0;
      v = 0;
    }
    if (s >= length) {
      time = (n - 1 + (length - before) / (s - before)) * STEP;
      s = length;
      i = distance.length - 2;
      push();
      break;
    }
    while (s > distance[i + 1]) i++;
    while (i > 0 && s < distance[i]) i--;
    if (n % every === 0) push();
  }
  return { time, frames, frameCount };
}

/** 寄り道率 = 道のり ÷ 直線距離 */
export const detour = (track: Track) => track.length / Math.hypot(WIDTH, START_Y - END_Y);

/** 「締める」が試す、1 つのつまみの動かし方（m） */
const ADJUST = [-0.16, -0.08, -0.04, -0.02, -0.01, 0.01, 0.02, 0.04, 0.08, 0.16];

/** 到着秒数。ゴールに届かない形は Infinity（引き算が NaN にならないよう、数として扱う） */
export const arrival = (knobs: readonly number[]) => simulate(trackFromKnobs(knobs)).time ?? Infinity;

/**
 * 1 つのつまみだけを動かして、いちばん早くなる調整を選ぶ。
 * どの 1 か所を動かしても今より良くならない時（ゴールに届かない形のまま、全候補が届かない時を含む）は pick が null。
 */
export function tighten(knobs: readonly number[]): { now: number; pick: { i: number; d: number; time: number } | null } {
  const now = arrival(knobs);
  let pick: { i: number; d: number; time: number } | null = null;
  let best = now;
  for (let i = 0; i < KNOB_X.length; i++)
    for (const d of ADJUST) {
      const y = knobs[i] + d;
      if (y < MIN_Y || y > MAX_Y) continue;
      const time = arrival(knobs.map((k, j) => (j === i ? y : k)));
      if (time < best) {
        best = time;
        pick = { i, d, time };
      }
    }
  return { now, pick };
}
