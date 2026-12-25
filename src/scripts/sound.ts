// 音はすべてその場で合成する。最初は切ってあり、ヘッダーのボタンで入れる。
import { isCalm, recall, store } from './env.ts';

let ctx: AudioContext | null = null;
let out: GainNode;
let room: GainNode;
let noise: AudioBuffer;
let on = recall('sound') === 'on';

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
  else stopRoll();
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

/** 猫の声。声帯の代わりののこぎり波を、口の形を表す帯域フィルターに通し、音の高さを上げ下げする */
export type Mew = 'wake' | 'swat' | 'sleep';
const MEWS: Record<Mew, { from: number; peak: number; to: number; length: number; volume: number; mouth: number }> = {
  // 「にゃあ」。起きた時
  wake: { from: 520, peak: 840, to: 600, length: 0.42, volume: 0.16, mouth: 1250 },
  // 「みっ」。パンチの時は短く控えめに
  swat: { from: 640, peak: 900, to: 760, length: 0.16, volume: 0.1, mouth: 1500 },
  // 「ふにゃ」。寝床へ戻る時は低く小さく
  sleep: { from: 420, peak: 520, to: 340, length: 0.5, volume: 0.09, mouth: 900 },
};
let lastMew = -10;

export function mew(kind: Mew) {
  const c = ready();
  if (!c) return;
  // 連打してもうるさくならないよう、間をあける
  const now = c.currentTime;
  if (now - lastMew < (kind === 'swat' ? 1.6 : 0.4)) return;
  lastMew = now;
  const m = MEWS[kind];
  const osc = c.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(m.from, now);
  osc.frequency.exponentialRampToValueAtTime(m.peak, now + m.length * 0.35);
  osc.frequency.exponentialRampToValueAtTime(m.to, now + m.length);
  const mouth = c.createBiquadFilter();
  mouth.type = 'bandpass';
  mouth.Q.value = 3;
  mouth.frequency.setValueAtTime(m.mouth * 0.7, now);
  mouth.frequency.linearRampToValueAtTime(m.mouth, now + m.length * 0.4);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(m.volume, now + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + m.length);
  osc.connect(mouth).connect(gain);
  send(gain, 0.25);
  osc.start(now);
  osc.stop(now + m.length + 0.05);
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
