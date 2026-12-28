// 音はすべてその場で合成する。最初は切ってあり、ヘッダーのボタンで入れる。
import { isCalm, recall, store } from './env.ts';

let ctx: AudioContext | null = null;
let out: GainNode;
let room: GainNode;
let noise: AudioBuffer;
let on = !document.body.classList.contains('home') && recall('sound') === 'on';

/** ガレージの響き。壁の近い部屋を、短く減っていく雑音で表す */
function reverb(c: AudioContext): ConvolverNode {
  const length = Math.round(c.sampleRate * 0.9);
  const impulse = c.createBuffer(2, length, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 5;
  }
  const node = c.createConvolver();
  node.buffer = impulse;
  return node;
}

function ready(): AudioContext | null {
  if (!on) return null;
  if (!ctx) {
    // 前回「入」にしていても、ブラウザーは最初の操作まで音を許さない
    if (!navigator.userActivation?.hasBeenActive) return null;
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = 0.5;
    const limiter = ctx.createDynamicsCompressor();
    out.connect(limiter).connect(ctx.destination);
    room = ctx.createGain();
    room.gain.value = 0.35;
    room.connect(reverb(ctx)).connect(out);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export const soundOn = () => on;
export function setSound(next: boolean) {
  on = next;
  store('sound', on ? 'on' : 'off');
  if (on) [392, 494, 587, 784].forEach((f, i) => pluck(f, 0.3, i * 0.09));
  else {
    stopRoll();
    hush();
  }
}

/** 手応え。音を入れている人の端末だけ、小さく震わせる */
export function buzz(ms: number | number[]) {
  if (on && !isCalm() && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms);
}

function send(node: AudioNode, wet = 1) {
  node.connect(out);
  if (!wet) return;
  const g = ctx!.createGain();
  g.gain.value = wet;
  node.connect(g).connect(room);
}

function burst(freq: number, q: number, volume: number, length: number, delay = 0, wet = 0.6) {
  const c = ready();
  if (!c) return;
  const t = c.currentTime + delay;
  const src = c.createBufferSource();
  src.buffer = noise;
  const filter = c.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = c.createGain();
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + length);
  src.connect(filter).connect(gain);
  send(gain, wet);
  src.start(t, Math.random() * 0.5, length);
}

function tone(freq: number, volume: number, length: number, delay: number, type: OscillatorType = 'sine') {
  const c = ready();
  if (!c) return;
  const t = c.currentTime + delay;
  const osc = c.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(volume, t + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain);
  send(gain);
  osc.start(t);
  osc.stop(t + length);
}

/** 鐘らしく聞こえるよう、整数倍から外した倍音を重ねる */
export function bell(freq: number, volume = 0.4) {
  tone(freq, volume, 1.8, 0);
  tone(freq * 2.76, volume * 0.5, 0.9, 0);
  tone(freq * 5.4, volume * 0.25, 0.4, 0);
}

/** オルゴールの 1 音。つまみの高さが音の高さになる */
export function pluck(freq: number, volume = 0.35, delay = 0) {
  tone(freq, volume, 0.9, delay, 'triangle');
  tone(freq * 3.01, volume * 0.3, 0.35, delay);
  tone(freq * 6.2, volume * 0.12, 0.12, delay);
}

export const clack = (volume = 0.6, freq = 1800) => burst(freq, 3, volume, 0.05);
export const hiss = () => burst(6000, 0.7, 0.12, 0.09, 0, 0);
/** 照明のスイッチと、点くときのうなり */
export function relay() {
  burst(900, 5, 0.7, 0.04);
  burst(2600, 4, 0.35, 0.03, 0.05);
  tone(120, 0.06, 0.35, 0.05, 'sawtooth');
}
export function thud(volume = 0.8) {
  tone(82, volume, 0.28, 0);
  burst(300, 1.2, volume * 0.8, 0.12);
}
/** 歯車の歯が 1 枚かみ合う音 */
export const tick = () => burst(3200, 8, 0.22, 0.025, 0, 0.3);
export function rattle(length: number) {
  for (let t = 0; t < length; t += 0.045) burst(500 + Math.random() * 700, 2, 0.5, 0.06, t);
}

/**
 * 猫の声。声帯の代わりののこぎり波を 3 本の帯域フィルターに通し、その高さ（フォルマント）を
 * 「に」→「や」→「ん」と動かして、口の開け閉めを表す。表の数は、長さに対する時刻と、その時の Hz。
 */
export type Mew = 'wake' | 'swat' | 'sleep';
type Line = readonly (readonly [at: number, hz: number])[];
const MEWS: Record<Mew, { length: number; volume: number; pitch: Line; mouth: readonly [Line, Line, Line] }> = {
  // 「にゃあ？」。起きた時。しり上がりに呼びかける
  wake: {
    length: 0.52,
    volume: 0.2,
    pitch: [[0, 560], [0.18, 690], [0.5, 820], [0.78, 760], [1, 640]],
    mouth: [
      [[0, 320], [0.16, 420], [0.42, 980], [0.75, 860], [1, 420]],
      [[0, 2500], [0.16, 2650], [0.42, 1900], [0.75, 1600], [1, 1150]],
      [[0, 3500], [0.42, 3300], [1, 2900]],
    ],
  },
  // 「みっ」。猫パンチの時。短く、口はあまり開けない
  swat: {
    length: 0.16,
    volume: 0.26,
    pitch: [[0, 760], [0.4, 980], [1, 860]],
    mouth: [[[0, 340], [0.5, 520], [1, 380]], [[0, 2300], [0.5, 2750], [1, 2500]], [[0, 3400], [1, 3600]]],
  },
  // 「ふにゃ…」。寝る時。低く下がって、口を閉じる
  sleep: {
    length: 0.6,
    volume: 0.17,
    pitch: [[0, 470], [0.25, 560], [0.6, 500], [1, 360]],
    mouth: [
      [[0, 300], [0.3, 640], [0.65, 560], [1, 300]],
      [[0, 1900], [0.3, 1700], [0.65, 1350], [1, 950]],
      [[0, 3000], [1, 2600]],
    ],
  },
};
/** 口の 3 つの響きの、鋭さと大きさ */
const MOUTH = [
  { q: 4, gain: 0.8 },
  { q: 6, gain: 1.7 },
  { q: 7, gain: 1.1 },
];
/** 折れ線の角を丸めて、声らしくなめらかに移る曲線にする */
function glide(line: Line, k: number): Float32Array<ArrayBuffer> {
  const slope = (i: number) => {
    const [a, b] = [line[Math.max(i - 1, 0)], line[Math.min(i + 1, line.length - 1)]];
    return (b[1] - a[1]) / (b[0] - a[0]);
  };
  return Float32Array.from({ length: 64 }, (_, n) => {
    const t = n / 63;
    const i = Math.min(line.findLastIndex(([at]) => at <= t), line.length - 2);
    const [[t0, v0], [t1, v1]] = [line[i], line[i + 1]];
    const w = t1 - t0;
    const u = (t - t0) / w;
    const v =
      (2 * u ** 3 - 3 * u ** 2 + 1) * v0 + (u ** 3 - 2 * u ** 2 + u) * w * slope(i) +
      (3 * u ** 2 - 2 * u ** 3) * v1 + (u ** 3 - u ** 2) * w * slope(i + 1);
    return v * k;
  });
}
let lastMew = -10;
/** 今鳴いている声の出口。続けて鳴いた時、前ののどの音が残らないよう、すべて持っておく。音を切った時に、途中で止める */
const throats = new Set<GainNode>();
function hush() {
  if (!ctx) return;
  for (const out of throats) out.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
  throats.clear();
}

/** 続けて押されてもうるさくないよう、猫パンチの声は 3 秒に 1 回まで */
export function mew(kind: Mew) {
  const c = ready();
  if (!c) return;
  const now = c.currentTime;
  // 肉球が当たる「ぽふっ」は、毎回
  if (kind === 'swat') burst(420, 1.1, 0.42, 0.07, 0.15, 0.2);
  if (now - lastMew < (kind === 'swat' ? 3 : 0.4)) return;
  lastMew = now;
  const m = MEWS[kind];
  // 同じ声が続かないよう、高さと長さを少しずつ変える
  const high = 0.95 + Math.random() * 0.1;
  const length = m.length * (0.92 + Math.random() * 0.16);
  const start = now + (kind === 'swat' ? 0.03 : 0.06);
  const draw = (param: AudioParam, line: Line, k = 1) => param.setValueCurveAtTime(glide(line, k), start, length);

  const exit = c.createGain();
  send(exit, 0.25);
  throats.add(exit);
  const throat = c.createOscillator();
  throat.type = 'sawtooth';
  draw(throat.frequency, m.pitch, high);
  // 声のふるえ。伸ばすほど大きくなる
  const shake = c.createOscillator();
  shake.frequency.value = 6.5;
  const depth = c.createGain();
  depth.gain.setValueAtTime(0, start);
  depth.gain.linearRampToValueAtTime(14, start + length);
  shake.connect(depth).connect(throat.frequency);
  // 息
  const breath = c.createBufferSource();
  breath.buffer = noise;
  const air = c.createGain();
  air.gain.value = 0.05;
  breath.connect(air);

  const voice = c.createGain();
  voice.gain.setValueAtTime(0, start);
  voice.gain.linearRampToValueAtTime(m.volume * 0.55, start + length * 0.12);
  voice.gain.linearRampToValueAtTime(m.volume, start + length * 0.4);
  voice.gain.linearRampToValueAtTime(m.volume * 0.7, start + length * 0.75);
  voice.gain.linearRampToValueAtTime(0, start + length);
  MOUTH.forEach(({ q, gain }, i) => {
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    draw(filter.frequency, m.mouth[i], high);
    const level = c.createGain();
    level.gain.value = gain;
    throat.connect(filter);
    air.connect(filter);
    filter.connect(level).connect(voice);
  });
  voice.connect(exit);
  const end = start + length + 0.02;
  for (const node of [throat, shake, breath]) {
    node.start(start);
    node.stop(end);
  }
  if (kind === 'sleep') purr(c, end + 0.05, exit);
  // 鳴き終わったら手放す（のどを鳴らす間は、音を切れるよう残す）
  setTimeout(() => throats.delete(exit), (end - now + (kind === 'sleep' ? 5 : 0.5)) * 1000);
}

/** のどを鳴らす。低い雑音を 1 秒に 25 回ほど震わせ、吸う・吐くで 2 回ふくらませる */
function purr(c: AudioContext, start: number, exit: AudioNode) {
  const src = c.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const chest = c.createBiquadFilter();
  chest.type = 'bandpass';
  chest.frequency.value = 230;
  chest.Q.value = 0.9;
  const beat = c.createOscillator();
  beat.frequency.value = 25;
  const flutter = c.createGain();
  flutter.gain.value = 0.5;
  const pulse = c.createGain();
  pulse.gain.value = 0.5;
  beat.connect(flutter).connect(pulse.gain);
  const level = c.createGain();
  level.gain.setValueAtTime(0, start);
  for (const [at, v] of [[0.3, 0.2], [0.75, 0.05], [1.15, 0.15], [1.9, 0]]) level.gain.linearRampToValueAtTime(v, start + at);
  src.connect(chest).connect(pulse).connect(level).connect(exit);
  for (const node of [src, beat]) {
    node.start(start);
    node.stop(start + 1.95);
  }
}

/** 毛糸玉をくわえる時と、床に置く時の、やわらかい音。ほかの部品の音をじゃましない大きさにする */
export function paw(kind: 'pick' | 'put') {
  if (kind === 'pick') burst(900, 0.8, 0.09, 0.06, 0.08, 0.1);
  else {
    burst(340, 1, 0.2, 0.07, 0.17, 0.2);
    burst(420, 1, 0.08, 0.05, 0.36, 0.2);
  }
}

let roll: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;

/** 転がる音。速さ（m/s）に合わせて高く、大きくする */
export function setRoll(speed: number) {
  // 非表示中は描画が止まって停止判定が走らない。ここで新しく鳴らさない
  if (document.hidden) return stopRoll();
  const c = ready();
  if (!c) return;
  if (!roll) {
    const src = c.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 4;
    const gain = c.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain);
    send(gain, 0.4);
    src.start();
    roll = { src, gain, filter };
  }
  roll.gain.gain.setTargetAtTime(Math.min(speed / 12, 0.3), c.currentTime, 0.03);
  roll.filter.frequency.setTargetAtTime(180 + speed * 170, c.currentTime, 0.03);
}

export function stopRoll() {
  if (!roll || !ctx) return;
  roll.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
  roll.src.stop(ctx.currentTime + 0.2);
  roll = null;
}
