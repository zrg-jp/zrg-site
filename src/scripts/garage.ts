// ADR-20261223-1216
// ページ全体で共有する状態。仕掛けどうしは直接呼び合わず、ここを通してつながる。
import type { Chute } from '../lib/chute.ts';
import { detourById, detours, type DetourId } from '../lib/detours.ts';
import { letters } from '../lib/phrase.ts';
import { detour, KNOB_X, MAX_Y, MIN_Y, presets, trackFromKnobs, type Track } from '../lib/track.ts';
import { isCalm, recall, storable, store } from './env.ts';
import { pull, run, type Spring } from './ticker.ts';

interface Events {
  /** レールの形が決まった */
  shape: Track;
  /** ばねで揺れながら動く途中の形。ページの曲がりはこちらを使う */
  soft: Track;
  /** 折れ尺に書いた言葉が変わった */
  name: string;
  found: { id: DetourId; from: { x: number; y: number } };
  /** 衝撃。文字や道具が揺れる。位置は画面の px */
  knock: { x: number; y: number; power: number };
  /** 球が区画に届いて、照明が点いた */
  lit: HTMLElement;
  /** レースが始まった・球がゴールした */
  start: null;
  goal: null;
  /** ゴールの筒を敷き直した。chute が新しい形になっている */
  pipe: null;
  log: string;
  /** 球が箱までの道のりを進んだ（%） */
  move: number;
  /** 歯車の列が回った量（回転） */
  turn: number;
}

const bus = new EventTarget();
export const on = <K extends keyof Events>(type: K, fn: (value: Events[K]) => void) =>
  bus.addEventListener(type, (e) => fn((e as CustomEvent<Events[K]>).detail));
export const emit = <K extends keyof Events>(type: K, detail: Events[K]) =>
  void bus.dispatchEvent(new CustomEvent(type, { detail }));

// --- レールの形 ---
const saved = (recall('knobs') ?? '').split(',').map(Number);
const usable = saved.length === KNOB_X.length && saved.every((v) => v >= MIN_Y && v <= MAX_Y);

let knobs: number[] = usable ? saved : [...presets.zigzag];
let track = trackFromKnobs(knobs);
let softTrack = track;
const springs: Spring[] = knobs.map((value) => ({ value, speed: 0 }));

export const shape = {
  get knobs(): readonly number[] {
    return knobs;
  },
  get track() {
    return track;
  },
  /** 揺れている途中の形 */
  get soft() {
    return softTrack;
  },
  get softKnobs(): readonly number[] {
    return springs.map((s) => s.value);
  },
  get detour() {
    return detour(track);
  },
};

const isStraight = () => knobs.every((v, i) => Math.abs(v - presets.straight[i]) < 0.012);

function dress() {
  document.documentElement.dataset.shape = isStraight() ? 'straight' : 'bent';
}
dress();

let saving = 0;
export function bend(next: readonly number[]) {
  knobs = next.map((v) => Math.min(MAX_Y, Math.max(MIN_Y, v)));
  track = trackFromKnobs(knobs);
  dress();
  clearTimeout(saving);
  saving = window.setTimeout(() => store('knobs', knobs.map((v) => v.toFixed(3)).join()), 300);
  emit('shape', track);
  if (isCalm()) {
    springs.forEach((s, i) => Object.assign(s, { value: knobs[i], speed: 0 }));
    softTrack = track;
    emit('soft', track);
  } else run(wobble);
}

function wobble(dt: number) {
  let moving = false;
  springs.forEach((s, i) => (moving = pull(s, knobs[i], dt, 520, 19) || moving));
  if (!moving) springs.forEach((s, i) => (s.value = knobs[i]));
  softTrack = moving ? trackFromKnobs(springs.map((s) => s.value)) : track;
  emit('soft', softTrack);
  return moving;
}

/** 鐘や落下の衝撃で、レールごとページをたわませる */
export function jolt(power: number) {
  if (isCalm()) return;
  springs.forEach((s, i) => (s.speed += (i % 2 ? -1 : 1) * power));
  run(wobble);
}

// --- 折れ尺の言葉 ---
export const FIRST_WORDS = 'まっすぐじゃなくても先へ進める';
let words = recall('words') || FIRST_WORDS;
export const name = {
  get words() {
    return words;
  },
  /** 最初の文のままなら空。名前としては使わない */
  get own() {
    return words === FIRST_WORDS ? '' : words;
  },
  /** 球に書く 1 文字 */
  get mark() {
    return words === FIRST_WORDS ? 'Z' : (letters(words)[0] ?? 'Z');
  },
  set(next: string) {
    words = next.trim() || FIRST_WORDS;
    store('words', words === FIRST_WORDS ? '' : words);
    emit('name', words);
  },
};

// --- 寄り道の記録 ---
const readFound = () =>
  new Set<DetourId>((recall('found') ?? '').split(',').filter((id): id is DetourId => detourById(id) !== undefined));
let found = readFound();

/** 保存に失敗したままの記録がある。試し書きは通っても、長い記録の書き込みだけ失敗することがある */
let unsaved = false;
const persist = () => {
  unsaved = !store('found', [...found].join());
};

/** 戻る操作で復元された古いページや別のタブが書いた最新の記録を取り込み、表示を作り直させる */
function resync() {
  // 保存できない環境では、このページのメモリ内の記録が正になる
  if (!storable()) return;
  // 未保存の記録があるうちは、メモリ内が正。保存値で上書きせず、書き直しを試す
  if (unsaved) return persist();
  const next = readFound();
  if (next.size === found.size && [...next].every((id) => found.has(id))) return;
  found = next;
  document.dispatchEvent(new CustomEvent('zrg:refill'));
}
addEventListener('pageshow', resync);
addEventListener('storage', (e) => (e.key === null || e.key === 'zrg:found') && resync());

let pointer = { x: innerWidth / 2, y: innerHeight / 2 };
addEventListener('pointerdown', (e) => (pointer = { x: e.clientX, y: e.clientY }), { capture: true, passive: true });

export const isFound = (id: DetourId) => found.has(id);
export const foundCount = () => found.size;
export const foundList = () => detours.filter((d) => found.has(d.id));

export function find(id: DetourId, from = pointer) {
  // 書き戻す直前にも読み直す。古いページが、ほかで増えた記録を上書きしないため
  resync();
  if (found.has(id)) return;
  found.add(id);
  persist();
  log(detourById(id)!.done);
  emit('found', { id, from });
}

export function forget() {
  found = new Set();
  persist();
  document.dispatchEvent(new CustomEvent('zrg:refill'));
}

/** ゴールの鐘から最初のレールまでの筒。レースが形を決め、球がその中を通る。座標はページの左上からの px */
export const chute: Chute = { points: [], fall: 0 };

/** 球の道中。どの区画にいて、どこまで来たか（0〜1） */
export const journey = { zone: '出発台', progress: 0 };

// --- できごとの記録。横からの質問の見本が、これを文脈として使う ---
const history: string[] = [];
export const recent = (): readonly string[] => history;
export function log(text: string) {
  if (history[history.length - 1] === text) return;
  history.push(text);
  if (history.length > 40) history.shift();
  emit('log', text);
}

// --- 歯車の列。折れ尺の下の歯車、天体模型、スクロールが同じ回転を分け合う ---
let turned = 0;
let spin = 0;
export const gears = {
  get turned() {
    return turned;
  },
  /** 回転/秒 の勢いを足す */
  push(speed: number) {
    if (isCalm()) return;
    spin = Math.max(-1.6, Math.min(1.6, spin + speed));
    run(rotate);
  },
  /** 手で回している間は、量を直に渡す */
  move(amount: number) {
    turned += amount;
    emit('turn', turned);
  },
};
function rotate(dt: number) {
  // 油の抵抗で速さに応じて減り、軸の摩擦で最後は止まりきる
  spin *= Math.exp(-dt * 1.2);
  spin -= Math.sign(spin) * Math.min(Math.abs(spin), 0.05 * dt);
  gears.move(spin * dt);
  return Math.abs(spin) > 0.002;
}
