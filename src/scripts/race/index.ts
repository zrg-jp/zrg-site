// ADR-20261223-0447
import { pitch } from '../../lib/curve.ts';
import {
  cycloidTrack,
  END_Y,
  KNOB_X,
  MAX_Y,
  MIN_Y,
  presets,
  RATE,
  simulate,
  START_Y,
  straightTrack,
  tighten,
  arrival,
  WIDTH,
  type PresetName,
  type Run,
  type Track,
} from '../../lib/track.ts';
import { isCalm, isNight, need, recall, setNight, store, whenNear } from '../env.ts';
import { bend, emit, find, jolt, log, name, on, shape } from '../garage.ts';
import { bell, buzz, clack, pluck, setRoll, stopRoll } from '../sound.ts';
import { halt, run } from '../ticker.ts';
import { measurePipe } from './pipe.ts';
import { createSvgView } from './svg-view.ts';
import type { BallState, RaceView, ToolName } from './view.ts';

const root = need<HTMLElement>(document, '[data-race]');
const stage = need<HTMLElement>(root, '[data-stage]');
const canvas = need<HTMLCanvasElement>(root, 'canvas');
const svg = need<SVGSVGElement>(root, '[data-svg-view]');
const panel = need<HTMLElement>(root, '.race__panel');
const go = need<HTMLButtonElement>(root, '[data-go]');
const slow = need<HTMLInputElement>(root, '[data-slow]');
const knobButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-knob]')];
const toolButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-tool]')];
const presetInputs = [...root.querySelectorAll<HTMLInputElement>('[name="preset"]')];
const clocks = {
  straight: need<HTMLElement>(root, '[data-clock="straight"]'),
  mine: need<HTMLElement>(root, '[data-clock="mine"]'),
};
const verdict = need<HTMLElement>(root, '[data-verdict]');
const bestLine = need<HTMLElement>(root, '[data-best]');
const calmNote = need<HTMLElement>(root, '[data-calm-note]');

let view: RaceView = createSvgView(svg);
const pipe = need<SVGSVGElement>(root, '[data-first]');
const straight = straightTrack();
const straightRun = simulate(straight);
const fastest = simulate(cycloidTrack()).time!;
let mineRun: Run | null = null;
let best = Number(recall('best')) || null;
/** テープで壁に残した形と、その到着時刻 */
let ghost: { track: Track; time: number | null } | null = null;

const START: BallState = { x: 0, y: START_Y, s: 0 };
let mineBall = START;
let straightBall = START;
let mineTrail: BallState[] = [];
let straightTrail: BallState[] = [];
let playing: ((dt: number) => boolean) | null = null;
let touched = false;
/** 球が鐘を抜けるのを待って、ゴールを知らせる予約 */
let handover = 0;

/** 傾けた名札（高さ 44px）どうしが触れない間隔 */
const TAG_GAP = 54;

const sec = (t: number) => t.toFixed(2);

function draw() {
  view.update({
    // 転がっている間は、計算に使った形を見せる
    mine: playing ? shape.track : shape.soft,
    straight,
    ghost: ghost?.track ?? null,
    knobs: playing ? shape.knobs : shape.softKnobs,
    mineBall,
    straightBall,
    mineTrail,
    straightTrail,
  });
}

// 配置を測るのは枠や名札の寸法が変わった時だけ。カメラの追従中は投影だけを更新する。
function measureStage() {
  const box = stage.getBoundingClientRect();
  return {
    left: box.left + scrollX,
    top: box.top + scrollY,
    halves: toolButtons.map((b) => b.offsetWidth / 2),
    layPipe: measurePipe(pipe, panel.getBoundingClientRect().top + scrollY),
  };
}
let layout = measureStage();

function placeButtons() {
  const positions = knobButtons.map((b, i) => view.project(Number(b.dataset.x), shape.knobs[i]));
  const mouth = view.outlet();
  placeTags(positions[0].left);
  layout.layPipe({ left: layout.left + mouth.left, top: layout.top + mouth.top });
  knobButtons.forEach((b, i) => {
    const p = positions[i];
    b.style.translate = `${p.left}px ${p.top}px`;
    b.setAttribute('aria-valuenow', String(Math.round(shape.knobs[i] * 100)));
    b.setAttribute('aria-valuetext', `高さ ${Math.round(shape.knobs[i] * 100)} センチ`);
  });
}

/** 名札は道具の脇が基本。模型が小さい時も、名札どうし・左端のつまみと重ならず、画面の外へも出ないように寄せる */
function placeTags(knob: number) {
  const tags = toolButtons
    .map((b, i) => ({ b, half: layout.halves[i], ...view.toolAt(b.dataset.tool as ToolName) }))
    .sort((p, q) => p.top - q.top);
  if (!tags.length) return;
  const middle = tags.reduce((sum, t) => sum + t.top, 0) / tags.length;
  const gap = Math.max((tags[tags.length - 1].top - tags[0].top) / Math.max(tags.length - 1, 1), TAG_GAP);
  tags.forEach(({ b, half, left }, i) => {
    const x = Math.max(Math.min(left, knob - half - 24), half + 8 - layout.left);
    b.style.setProperty('--x', `${x.toFixed(1)}px`);
    b.style.setProperty('--y', `${(middle + (i - (tags.length - 1) / 2) * gap).toFixed(1)}px`);
  });
}

function at(result: Run, t: number): BallState {
  const f = Math.min(t * RATE, result.frameCount - 1);
  const i = Math.min(Math.floor(f), result.frameCount - 2);
  const k = i * 3;
  const mix = (o: number) => result.frames[k + o] + (result.frames[k + 3 + o] - result.frames[k + o]) * (f - i);
  if (result.time !== null && t >= result.time) return { x: WIDTH, y: END_Y, s: result.frames[(result.frameCount - 1) * 3 + 2] };
  return { x: mix(0), y: mix(1), s: mix(2) };
}

function trailUntil(result: Run, t: number) {
  const out: BallState[] = [];
  const end = Math.min(t, result.time ?? 2.5);
  for (let i = 1; i * 0.1 <= end; i++) out.push(at(result, i * 0.1));
  return out;
}

function stop() {
  if (playing) halt(playing);
  playing = null;
  stopRoll();
}

function reset() {
  stop();
  mineBall = straightBall = START;
  mineTrail = [];
  straightTrail = [];
  clocks.mine.textContent = clocks.straight.textContent = '0.00';
  clocks.mine.removeAttribute('data-short');
}

function finish() {
  const time = mineRun!.time;
  const base = straightRun.time!;
  clocks.straight.textContent = sec(base);
  clocks.mine.textContent = time === null ? '届かず' : sec(time);
  clocks.mine.toggleAttribute('data-short', time === null);
  const rate = shape.detour.toFixed(2);
  if (time === null) {
    verdict.textContent = '出発点より高い山は越えられず途中で勢いが足りなくなりました';
  } else {
    const gap = Math.abs(base - time);
    if (gap < 0.005) verdict.textContent = '直線と同じ速さです';
    else if (time < base) verdict.textContent = `直線の ${rate} 倍の道のりを走って ${sec(gap)} 秒早く着きました`;
    else verdict.textContent = `直線の ${rate} 倍の道のりで ${sec(gap)} 秒遅れました`;
    if (ghost?.time && ghost.track !== shape.track) {
      const d = ghost.time - time;
      verdict.textContent +=
        Math.abs(d) < 0.005
          ? '（壁に残した形と同じ速さです）'
          : `（壁に残した形より ${sec(Math.abs(d))} 秒${d > 0 ? '早い' : '遅い'}です）`;
    }
    if (touched) recordBest(time);
  }
  if (time !== null) {
    if (!isCalm()) view.leave();
    // 球が鐘を抜ける時間を待って、筒の口からページの球に引き継ぐ
    handover = window.setTimeout(() => emit('goal', null), isCalm() ? 0 : 110);
  }
  showBest();
}

function recordBest(time: number) {
  // 別タブの更新と、保存できずこのタブにだけ残った記録の両方を比べる。
  const saved = Number(recall('best'));
  if (saved && (!best || saved < best)) best = saved;
  if (best && time >= best) return;
  best = time;
  store('best', String(time));
  log(`自己ベスト ${time.toFixed(3)} 秒を出した`);
}

function showBest() {
  if (!best) return;
  const left = best - fastest;
  bestLine.textContent =
    left < 0.0125
      ? `自己ベスト ${best.toFixed(3)} 秒（理論上の最速まであと ${left.toFixed(3)} 秒でほぼ縮みません）`
      : `自己ベスト ${best.toFixed(3)} 秒（理論上の最速は ${fastest.toFixed(3)} 秒です）`;
}

/** explicit: 「転がす」を押した時。動きを減らす設定でも、この 1 回だけは球を転がして見せる（自動では転がさない） */
function roll(explicit = false) {
  reset();
  // 直前のゴールの知らせが残っていると、転がし始めた球と、筒から出る球が同時に見える
  clearTimeout(handover);
  const mine = (mineRun = simulate(shape.track));
  const end = Math.max(straightRun.time!, mine.time ?? 3.2);
  emit('start', null);

  if (isCalm() && !explicit) {
    // 動かさずに、0.1 秒ごとの位置を並べた 1 枚で見せる
    mineBall = at(mine, end);
    straightBall = at(straightRun, end);
    mineTrail = trailUntil(mine, end);
    straightTrail = trailUntil(straightRun, end);
    draw();
    finish();
    return;
  }

  verdict.textContent = '転がっています';
  clack();
  const speed = slow.checked ? 0.25 : 1;
  let begin = 0;
  let lastS = 0;
  let lastT = 0;
  let lastX = 0;
  const rung = { mine: false, straight: false };
  // 端末が重くても秒数が狂わないよう、経過時間は時計で測る
  playing = () => {
    const now = performance.now();
    begin ||= now;
    const t = ((now - begin) / 1000) * speed;
    mineBall = at(mine, t);
    straightBall = at(straightRun, t);
    mineTrail = trailUntil(mine, t);
    straightTrail = trailUntil(straightRun, t);
    clocks.straight.textContent = sec(Math.min(t, straightRun.time!));
    clocks.mine.textContent = sec(Math.min(t, mine.time ?? Infinity));
    if (t > lastT) setRoll((Math.abs(mineBall.s - lastS) / (t - lastT)) * speed);
    lastS = mineBall.s;
    lastT = t;
    // つまみを通るたびに、その高さの音が鳴る。レールの形がそのまま節になる
    KNOB_X.forEach((x, i) => {
      if (lastX < x && mineBall.x >= x) pluck(pitch(shape.knobs[i]), 0.35);
    });
    lastX = mineBall.x;
    for (const [who, which] of [
      ['mine', 0],
      ['straight', 1],
    ] as const) {
      const done = (who === 'mine' ? mine : straightRun).time;
      if (rung[who] || done === null || t < done) continue;
      rung[who] = true;
      ringAt(which, who === 'mine' ? 620 : 260);
    }
    draw();
    if (t < end) return true;
    playing = null;
    stopRoll();
    finish();
    return false;
  };
  run(playing);
}

function moved(i: number, y: number) {
  touched = true;
  const next = Math.min(MAX_Y, Math.max(MIN_Y, y));
  if (pitch(next) !== pitch(shape.knobs[i])) pluck(pitch(next), 0.18);
  bend(shape.knobs.map((k, j) => (j === i ? next : k)));
  verdict.textContent = `いまの道のりは直線の ${shape.detour.toFixed(2)} 倍です`;
}

// --- 操作 ---
let later = 0;
/** 揺れが収まってから転がす */
const rollSoon = (wait = 420) => {
  clearTimeout(later);
  later = window.setTimeout(roll, isCalm() ? 0 : wait);
};
const curved = () => {
  if (document.documentElement.dataset.shape === 'straight') find('straight');
  else find('rail');
  log(`レールを曲げた（${shape.detour.toFixed(2)} 倍）`);
};

let dragging = 0;
knobButtons.forEach((button, i) => {
  let grab: { startY: number; from: number; perMeter: number } | null = null;
  button.addEventListener('pointerdown', (e) => {
    if (grab || e.button !== 0) return;
    button.setPointerCapture(e.pointerId);
    const x = Number(button.dataset.x);
    const perMeter = view.project(x, 0).top - view.project(x, 1).top;
    dragging++;
    grab = { startY: e.clientY, from: shape.knobs[i], perMeter };
    clearTimeout(later);
    view.highlight(i);
    root.dataset.touched = '';
    clack(0.3);
  });
  button.addEventListener('pointermove', (e) => {
    if (grab) moved(i, grab.from - (e.clientY - grab.startY) / grab.perMeter);
  });
  const release = () => {
    if (!grab) return;
    const changed = Math.abs(grab.from - shape.knobs[i]) > 0.001;
    dragging--;
    grab = null;
    view.highlight(null);
    if (!changed) return;
    curved();
    rollSoon(120);
  };
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
  button.addEventListener('pointerenter', () => view.highlight(i));
  button.addEventListener('pointerleave', () => !grab && view.highlight(null));
  button.addEventListener('focus', () => view.highlight(i));
  button.addEventListener('blur', () => view.highlight(null));
  button.addEventListener('keydown', (e) => {
    const step = { ArrowUp: 0.02, ArrowRight: 0.02, ArrowDown: -0.02, ArrowLeft: -0.02, PageUp: 0.1, PageDown: -0.1 }[e.key];
    const to = e.key === 'Home' ? MIN_Y : e.key === 'End' ? MAX_Y : step ? shape.knobs[i] + step : null;
    if (to === null) return;
    e.preventDefault();
    moved(i, to);
    curved();
    rollSoon(700);
  });
});

for (const input of presetInputs) {
  input.addEventListener('change', () => {
    touched = false;
    bend(presets[input.value as PresetName]);
    curved();
    verdict.textContent =
      input.value === 'straight' ? 'レールもページもまっすぐになりました' : 'レールの形を変えました';
    rollSoon(isCalm() ? 0 : 620);
  });
}
go.addEventListener('click', () => {
  clearTimeout(later);
  roll(true);
});

// --- 壁の道具 ---

const centimeters = (d: number) => `${Math.max(1, Math.round(Math.abs(d) * 100))} cm ${d > 0 ? '上げて' : '下げて'}`;

const tools: Record<ToolName, () => Promise<void>> = {
  /** ゆるめる: 4 つのつまみが勝手な高さへ動く。転がりきれる形だけを選ぶ */
  async spanner() {
    let next: number[];
    do next = KNOB_X.map((_, i) => MIN_Y + Math.random() * (i ? 0.95 : 0.75));
    while (arrival(next) === Infinity);
    await view.use('spanner', 1);
    touched = true;
    bend(next);
    verdict.textContent = `ボルトをゆるめたら勝手な形になりました（直線の ${shape.detour.toFixed(2)} 倍です）`;
    log('スパナでボルトをゆるめた');
  },
  /** 締める: 1 つのつまみを少しだけ動かして、いちばん縮む調整を選ぶ */
  async driver() {
    let chosen = { knobs: shape.knobs, ...tighten(shape.knobs) };
    await view.use('driver', chosen.pick?.i ?? 0);
    // 道具が動いている間に形が変わったら、古い候補は捨てて選び直す
    if (shape.knobs !== chosen.knobs) chosen = { knobs: shape.knobs, ...tighten(shape.knobs) };
    const { now, pick } = chosen;
    // 動かさずに終えるのは、どの 1 か所を動かしても良くならない時。全候補が届かない形（差が NaN になる）もここに入る
    if (!pick || (now !== Infinity && now - pick.time < 0.0005)) {
      verdict.textContent =
        now === Infinity
          ? '1 か所ずつ動かしても届かないため複数のつまみを調整する必要があります'
          : 'もう締めるところはなく 1 か所ずつの調整ではこれがいちばん速い形です';
      return;
    }
    touched = true;
    bend(shape.knobs.map((k, j) => (j === pick.i ? k + pick.d : k)));
    const gain = now === Infinity ? 'ゴールに届くようになりました' : ` ${(now - pick.time).toFixed(3)} 秒縮みました`;
    verdict.textContent = `左から ${pick.i + 1} 番目を ${centimeters(pick.d)}${gain}`;
    log('ドライバーでレールを締めた');
  },
  /** 残す: いまの形を壁に貼る。もう一度押すとはがす */
  async tape() {
    await view.use('tape', 2);
    ghost = ghost ? null : { track: shape.track, time: simulate(shape.track).time };
    toolButtons.find((b) => b.dataset.tool === 'tape')!.textContent = ghost ? 'はがす' : '形を残す';
    verdict.textContent = ghost ? 'いまの形をテープで壁に残しました（次の形と比べられます）' : '壁のテープをはがしました';
    draw();
    log(ghost ? 'レールの形をテープで残した' : '壁のテープをはがした');
  },
};
let working = false;
for (const button of toolButtons) {
  button.addEventListener('click', async () => {
    if (working) return;
    working = true;
    clearTimeout(later);
    reset();
    draw();
    clack(0.4, 1200);
    await tools[button.dataset.tool as ToolName]();
    find('tool');
    working = false;
    if (button.dataset.tool !== 'tape') rollSoon(900);
  });
}

// --- 3D の部品に直接触れた時 ---
function ringAt(which: 0 | 1, power: number) {
  view.ring(which);
  bell(which ? 990 : 1320);
  // 鐘の響きが、見出しとページのレールを揺らす
  const box = stage.getBoundingClientRect();
  const p = view.project(WIDTH, END_Y);
  emit('knock', { x: box.left + p.left, y: box.top + p.top, power });
  jolt(power / 560);
  buzz(20);
}
canvas.addEventListener('race:touch', (e) => {
  const part = (e as CustomEvent<string>).detail;
  if (part === 'lamp') {
    clack(0.6, 900);
    setNight(!isNight());
    log(isNight() ? '作業灯を点けて夜にした' : '作業灯を消して昼にした');
    return;
  }
  ringAt(part === 'bell-0' ? 0 : 1, 620);
  log('鐘を鳴らした');
});

// --- 状態とのつながり ---
const markPreset = () => {
  for (const p of presetInputs) p.checked = presets[p.value as PresetName].every((v, i) => Math.abs(v - shape.knobs[i]) < 0.004);
};
on('shape', () => {
  // 形が変わった瞬間に、前の形でのレースを打ち切る。次のコマまで待つと、始まったばかりの次のレースを止めかねない
  reset();
  mineRun = null;
  placeButtons();
  markPreset();
});
on('soft', () => {
  // 転がっている最中の揺れ（鐘の衝撃）では、描き直しをレースに任せる
  if (!playing) draw();
});
on('name', () => {
  view.mark(name.mark);
  draw();
});

// --- 起動 ---
markPreset();
placeButtons();
draw();
showBest();
calmNote.hidden = !isCalm();
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', (e) => (calmNote.hidden = !e.matches));
root.dataset.ready = 'svg';
// 結果の文で操作パネルの高さが変わると筒の長さも変わるので、レース全体の大きさも見る
function remeasure() {
  layout = measureStage();
  placeButtons();
}
const sized = new ResizeObserver(remeasure);
for (const el of [document.body, stage, root, panel, pipe, ...toolButtons]) sized.observe(el);
// 最大幅で中央寄せされた枠は、寸法が変わらなくてもページ上の位置が変わる。
window.addEventListener('resize', remeasure);

/** 見えている間に 1 度だけ自動で転がす。よそで形を変えて戻って来た時も転がす */
function rollWhenSeen() {
  if (isCalm()) return;
  let seen = false;
  new IntersectionObserver((entries) => {
    seen = entries[entries.length - 1].isIntersecting;
    if (!seen || mineRun || playing) return;
    const wait = 'opening' in document.documentElement.dataset ? 1500 : 700;
    setTimeout(() => seen && !mineRun && !playing && !document.querySelector('dialog[open]') && roll(), wait);
  }, { threshold: 0.4 }).observe(stage);
}

function fallBack() {
  view = createSvgView(svg);
  root.dataset.ready = 'svg';
  placeButtons();
  draw();
}

// 図で操作できるまま、描画と入力の合間に 3D の準備を進める。
async function nextPart() {
  do {
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    const box = stage.getBoundingClientRect();
    if (box.bottom < 0 || box.top > innerHeight) await new Promise<void>((resolve) => whenNear(stage, resolve, '0px'));
  } while (dragging || working || playing);
}

whenNear(stage, async () => {
  await nextPart();
  // 実際に描く canvas を使い、判定だけのために別のコンテキストを作らない
  try {
    if (canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'low-power' })) {
      const { createThreeView } = await import('./three-view.ts');
      await nextPart();
      view = await createThreeView(canvas, stage, nextPart);
      view.mark(name.mark);
      canvas.addEventListener('race:frame', placeButtons);
      canvas.addEventListener('race:lost', fallBack, { once: true });
      placeButtons();
      draw();
      if (mineBall.x >= WIDTH) view.leave();
      root.dataset.ready = '3d';
    }
  } catch (error) {
    console.warn('3D 表示を使えないため、図で表示します。', error);
    fallBack();
  }
  rollWhenSeen();
}, '0px');
