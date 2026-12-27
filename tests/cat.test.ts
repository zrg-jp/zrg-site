// 寝床の猫の動き（起きる、追う、猫パンチ、昼寝、寝床へ戻る、保存）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ARRIVE,
  DRAG_FROM,
  DROP_TIME,
  GRIPS,
  HOP_TIME,
  LEAVE,
  NAP_AFTER,
  OFFSET,
  PUNCH_RANGE,
  SIZE,
  SPEED,
  SWAT_TIME,
  WAKE_TIME,
  WARP_FROM,
  WARP_TIME,
  advance,
  asleep,
  bedtime,
  canErrand,
  canFollow,
  canRoam,
  doorstep,
  drift,
  goal,
  gripOf,
  hasMoved,
  height,
  isAwake,
  isDrag,
  keep,
  keepIn,
  lifted,
  moved,
  needsFrame,
  poke,
  restore,
  toggle,
  wake,
  warping,
  type Cat,
  type Drag,
  type Part,
  type Point,
  type Scene,
} from '../src/lib/cat.ts';

const bed: Point = { x: 70, y: 780 };
const scene = (over: Partial<Scene> = {}): Scene => ({ bed, pointer: null, follow: true, touch: false, tap: null, drag: null, part: null, scale: 1, width: 1440, height: 900, ...over });

/** dt 秒ずつ、total 秒ぶん進める。途中の状態もすべて返す */
function run(cat: Cat, s: Scene, total: number, dt = 1 / 60): Cat[] {
  const out: Cat[] = [];
  for (let t = 0; t < total - 1e-9; t += dt) out.push((cat = advance(cat, s, dt)));
  return out;
}
const last = <T>(xs: T[]) => xs[xs.length - 1];
/** 起きて、寝床の外にいる猫 */
const awake = (over: Partial<Cat> = {}): Cat => ({ ...asleep(bed), mode: 'sit', inBed: false, ...over });
/** 起きて、まだ寝床の中にいる猫 */
const seated = (over: Partial<Cat> = {}): Cat => awake({ inBed: true, ...over });

test('はじめて来た人の猫は寝ていて、保存もされていない', () => {
  assert.equal(restore(null, bed).mode, 'sleep');
  assert.equal(restore('asleep', bed).mode, 'sleep');
  assert.equal(restore('でたらめ', bed).mode, 'sleep');
});

test('起きたまま保存した猫は、起きる動きを省いて寝床に座って戻る', () => {
  const cat = restore('awake', bed);
  assert.equal(cat.mode, 'sit');
  assert.deepEqual([cat.x, cat.y], [bed.x, bed.y]);
});

test('保存する値は、起きていれば awake、寝ていれば asleep。戻る途中は寝かせたものとする', () => {
  assert.equal(keep(asleep(bed)), 'asleep');
  assert.equal(keep(awake()), 'awake');
  assert.equal(keep(awake({ mode: 'nap' })), 'awake');
  assert.equal(keep({ ...awake(), mode: 'home' }), 'asleep');
  assert.equal(restore(keep(awake()), bed).mode, 'sit');
  assert.equal(restore(keep(asleep(bed)), bed).mode, 'sleep');
});

test('寝ている猫は、カーソルがどれだけ動いても動かない', () => {
  const cat = last(run(asleep(bed), scene({ pointer: { x: 700, y: 400 } }), 3));
  assert.equal(cat.mode, 'sleep');
  assert.deepEqual([cat.x, cat.y], [bed.x, bed.y]);
});

test('起こすと wake になり、起きる時間のあと座る', () => {
  const cat = wake(asleep(bed));
  assert.equal(cat.mode, 'wake');
  assert.equal(last(run(cat, scene(), WAKE_TIME - 0.1)).mode, 'wake');
  assert.equal(last(run(cat, scene(), WAKE_TIME + 0.1)).mode, 'sit');
});

test('起きている猫を wake しても何も変わらない', () => {
  const cat = awake();
  assert.equal(wake(cat), cat);
});

test('カーソルが遠いと歩き出し、カーソルの少し後ろの斜め下へ着いて座る', () => {
  const pointer = { x: 800, y: 300 };
  const s = scene({ pointer });
  const frames = run(awake(), s, 6);
  assert.ok(frames.some((c) => c.mode === 'walk'));
  const cat = last(frames);
  const to = goal(cat, s)!;
  assert.ok(Math.hypot(cat.x - to.x, cat.y - to.y) <= ARRIVE + 1e-6);
  // 左から来たので、カーソルの左下にいる
  assert.ok(cat.x < pointer.x && cat.y > pointer.y);
  assert.equal(cat.face, 1);
});

test('右から来た猫は、カーソルの右側にとどまる。着いた向きは進んできた向き', () => {
  const pointer = { x: 200, y: 400 };
  const cat = last(run(awake({ x: 900, y: 500 }), scene({ pointer }), 6));
  assert.ok(cat.x > pointer.x);
  assert.equal(cat.face, -1);
});

test('最高速度を超えず、走り出しも止まりぎわも、1 コマで急に速さが変わらない', () => {
  const s = scene({ pointer: { x: 1300, y: 100 } });
  let cat = awake();
  let top = 0;
  // カーソルが止まって 4 秒たつと昼寝するので、その前まで
  for (let i = 0; i < 225; i++) {
    const next = advance(cat, s, 1 / 60);
    assert.ok(Math.hypot(next.x - cat.x, next.y - cat.y) <= SPEED / 60 + 1e-6);
    const v = Math.hypot(next.vx, next.vy);
    if (next.mode === 'walk' && cat.mode === 'walk') assert.ok(Math.abs(v - Math.hypot(cat.vx, cat.vy)) < SPEED * 0.16, `${i}`);
    top = Math.max(top, v);
    cat = next;
  }
  assert.ok(top > SPEED * 0.8, `最高 ${top}`);
  assert.equal(cat.mode, 'sit');
});

test('遠くへ走り出す前に身を沈める。近くへは、すぐ歩き出す', () => {
  const s = scene({ pointer: { x: 1200, y: 300 } });
  const cat = last(run(awake({ x: 300, y: 500 }), s, 0.1));
  assert.equal(cat.mode, 'walk');
  assert.ok(Math.hypot(cat.vx, cat.vy) < 1);
  const near = last(run(awake({ x: 300, y: 500 }), scene({ pointer: { x: 440, y: 454 } }), 0.1));
  assert.ok(near.vx > 30);
});

test('描画が 1 コマ 0.25 秒まで遅れても、同じ所に着く', () => {
  const s = scene({ pointer: { x: 900, y: 400 } });
  const smooth = last(run(awake(), s, 3));
  const rough = last(run(awake(), s, 3, 0.25));
  assert.ok(Math.hypot(smooth.x - rough.x, smooth.y - rough.y) < ARRIVE * 2);
});

test('寝床の猫は、跳んで縁を越えてから歩き出す', () => {
  const s = scene({ pointer: { x: 900, y: 300 } });
  const frames = run(seated(), s, 2);
  const order = frames.map((c) => c.mode).filter((m, i, all) => m !== all[i - 1]);
  assert.deepEqual(order.slice(0, 2), ['hop', 'walk']);
  assert.ok(Math.max(...frames.map(height)) > 25);
  const landed = frames.find((c) => c.mode === 'walk')!;
  assert.equal(landed.inBed, false);
  assert.equal(height(landed), 0);
  assert.ok(Math.hypot(landed.x - doorstep(bed, s.pointer!).x, 0) < 6);
});

test('カーソルが寝床のすぐそばにあるだけなら、寝床から出ない', () => {
  const cat = last(run(seated(), scene({ pointer: { x: bed.x + 30, y: bed.y - 20 } }), 1));
  assert.equal(cat.mode, 'sit');
  assert.equal(cat.inBed, true);
});

test('座ったあとカーソルが少し動くだけなら、歩かない。LEAVE を超えると歩き出す', () => {
  const settled = last(run(awake({ x: 500 - OFFSET.x, y: 300 + OFFSET.y }), scene({ pointer: { x: 500, y: 300 } }), 1));
  assert.equal(settled.mode, 'sit');
  const near = goal(settled, scene({ pointer: { x: 500 + LEAVE - 6, y: 300 } }))!;
  const still = advance(moved(settled), scene({ pointer: { x: 500 + LEAVE - 6, y: 300 } }), 1 / 60);
  assert.equal(still.mode, 'sit');
  assert.ok(Math.hypot(near.x - settled.x, near.y - settled.y) <= LEAVE + 1);
  const far = advance(moved(settled), scene({ pointer: { x: 900, y: 300 } }), 1 / 60);
  assert.equal(far.mode, 'walk');
});

test('目標は画面の外へ出ない', () => {
  const corner = goal(awake(), scene({ pointer: { x: 1438, y: 899 } }))!;
  assert.ok(corner.x <= 1440 - SIZE.w / 2 && corner.y <= 900);
  const top = goal(awake(), scene({ pointer: { x: 2, y: 2 } }))!;
  assert.ok(top.x >= SIZE.w / 2 && top.y >= SIZE.h);
  assert.equal(goal(awake(), scene()), null);
});

test('カーソルが NAP_AFTER 秒止まると、着いた場所で昼寝する', () => {
  const s = scene({ pointer: { x: 400, y: 300 } });
  const settled = last(run(awake(), s, 5));
  assert.equal(settled.mode, 'nap');
  assert.ok(settled.still >= NAP_AFTER);
  const before = run(awake(), s, NAP_AFTER - 0.5);
  assert.ok(before.every((c) => c.mode !== 'nap'));
});

test('昼寝中はカーソルが動くと起きて、また追いかける', () => {
  const s = scene({ pointer: { x: 400, y: 300 } });
  const napping = last(run(awake(), s, 6));
  assert.equal(napping.mode, 'nap');
  const up = moved(napping);
  assert.equal(up.mode, 'sit');
  assert.equal(up.still, 0);
  const chasing = run(up, scene({ pointer: { x: 900, y: 500 } }), 0.3);
  assert.ok(chasing.some((c) => c.mode === 'walk'));
});

test('カーソルが画面の外へ出ても、数秒後に昼寝する', () => {
  assert.equal(last(run(awake(), scene({ pointer: null }), 5)).mode, 'nap');
});

test('カーソルの小さな揺れは動いたことにしない', () => {
  assert.equal(hasMoved(null, { x: 0, y: 0 }), true);
  assert.equal(hasMoved({ x: 10, y: 10 }, { x: 11, y: 11 }), false);
  assert.equal(hasMoved({ x: 10, y: 10 }, { x: 16, y: 10 }), true);
});

test('近くをクリックすると猫パンチ。クリックした側を向き、時間がたつと座りに戻る', () => {
  const cat = awake({ x: 500, y: 400 });
  const punched = poke(cat, { x: 450, y: 350 }, scene());
  assert.equal(punched.mode, 'swat');
  assert.equal(punched.face, -1);
  assert.equal(last(run(punched, scene(), SWAT_TIME - 0.1)).mode, 'swat');
  assert.equal(last(run(punched, scene(), SWAT_TIME + 0.1)).mode, 'sit');
  assert.equal(poke(cat, { x: 550, y: 350 }, scene()).face, 1);
});

test('まだ遠くにいる間のクリックでは空振りせず、そのまま追いかけて着く', () => {
  const pointer = { x: 1100, y: 300 };
  const s = scene({ pointer });
  const chasing = last(run(awake({ x: 300, y: 500 }), s, 0.4));
  assert.equal(chasing.mode, 'walk');
  const clicked = poke(chasing, pointer, s);
  assert.equal(clicked.mode, 'walk');
  assert.equal(clicked.swats, 0);
  assert.deepEqual([clicked.x, clicked.y, clicked.vx, clicked.t], [chasing.x, chasing.y, chasing.vx, chasing.t], '足取りは乱れない');
  const frames = run(clicked, s, 3);
  assert.ok(frames.every((c) => c.mode !== 'swat'));
  // 着いてからのクリックは、同じ場所でも猫パンチになる
  assert.equal(poke(last(frames), pointer, s).mode, 'swat');
});

test('猫パンチの境目は足もとから 90px。追いついていれば、画面の端で少し離れていても打つ', () => {
  const cat = awake({ x: 500, y: 400 });
  assert.equal(poke(cat, { x: 500 + PUNCH_RANGE - 1, y: 400 }, scene()).mode, 'swat');
  assert.equal(poke(cat, { x: 500 + PUNCH_RANGE + 40, y: 400 }, scene()).mode, 'sit');
  for (const pointer of [{ x: 3, y: 3 }, { x: 1437, y: 3 }, { x: 3, y: 897 }, { x: 1437, y: 897 }, { x: 700, y: 400 }]) {
    const s = scene({ pointer });
    const there = last(run(awake({ x: 720, y: 450 }), s, 3.5));
    assert.equal(poke(there, pointer, s).mode, 'swat', JSON.stringify(pointer));
  }
});

test('寝ている・起きる途中・戻る途中の猫と、追いかけない時の猫は、クリックに反応しない', () => {
  const at = { x: bed.x + 20, y: bed.y - 20 };
  for (const mode of ['sleep', 'wake', 'home', 'hop'] as const) {
    const cat = { ...awake(), mode };
    assert.equal(poke(cat, at, scene()), cat);
  }
  const cat = awake();
  assert.equal(poke(cat, at, scene({ follow: false })), cat);
});

test('昼寝中の近くのクリックでは猫パンチをして起き、遠くのクリックでは起きるだけ', () => {
  const napping = awake({ mode: 'nap' });
  assert.equal(poke(napping, { x: bed.x + 20, y: bed.y - 40 }, scene()).mode, 'swat');
  assert.equal(poke(napping, { x: 900, y: 100 }, scene()).mode, 'sit');
});

// --- ドラッグ ---
/** カーソルについて行くドラッグ。歯車（wrench）と天体模型（watch）は、部品のそばに居続ける */
const FOLLOWING: Drag[] = ['carry', 'pull', 'peek'];
const grab = { x: 600, y: 300 };
const near = () => awake({ x: grab.x - OFFSET.x, y: grab.y + OFFSET.y });

test('押したまま DRAG_FROM 以上動いた時だけ、ドラッグとみなす', () => {
  assert.equal(isDrag(grab, { x: grab.x + DRAG_FROM - 1, y: grab.y }), false);
  assert.equal(isDrag(grab, { x: grab.x + DRAG_FROM, y: grab.y }), true);
  assert.equal(isDrag(grab, { x: grab.x - 6, y: grab.y + 6 }), true);
});

test('つかんだ部品で、付き合い方が決まる。目印のない所は毛糸玉', () => {
  const grip = (mark: string) => gripOf((parts) => parts.split(', ').includes(mark));
  const on = (mark: string) => grip(mark).drag;
  for (const mark of ['[data-knob]', '[data-pull]', '[data-lift]']) assert.equal(on(mark), 'pull', mark);
  assert.equal(on('[data-gear]'), 'wrench');
  assert.equal(on('[data-view]'), 'watch');
  for (const mark of ['.ruler canvas', '.glyphs__sheet', '[data-shutter] canvas']) assert.equal(on(mark), 'peek', mark);
  assert.equal(gripOf(() => false).drag, 'carry');
  // レールの境目は、つまみをつかめた時だけ押す。余白なら毛糸玉
  const edge = (caught: boolean) => gripOf((parts, grabbed) => parts === '[data-edge]' && (!grabbed || caught)).drag;
  assert.deepEqual([edge(true), edge(false)], ['pull', 'carry']);
  assert.equal(new Set(GRIPS.map(({ drag }) => drag)).size, 4);
  // 歯車・天体模型・レースのつまみは、カーソルではなく部品に付き合う。シャッターは下端の棒を押す
  for (const mark of ['[data-gear]', '[data-view]', '[data-knob]']) assert.equal(grip(mark).stay, true, mark);
  assert.equal(grip('[data-pull]').bar, '[data-lift]');
});

for (const drag of FOLLOWING) {
  test(`ドラッグ（${drag}）: 始めると付き合い、ついて動き、離すと置いて座る`, () => {
    const begun = advance(near(), scene({ pointer: grab, drag }), 1 / 60);
    assert.deepEqual([begun.mode, begun.drag], ['drag', drag]);
    // 相手が動くと、ついて来る
    const to = { x: 1000, y: 500 };
    const frames = run(begun, scene({ pointer: to, drag }), 2);
    assert.ok(frames.every((c) => c.mode === 'drag' && c.drag === drag));
    const there = last(frames);
    assert.ok(Math.hypot(there.x - to.x, there.y - to.y) < 110, `${there.x}, ${there.y}`);
    assert.equal(there.face, 1, '相手の方を向く');
    // 離すと、置いてから座る
    const after = run(there, scene({ pointer: to }), DROP_TIME + 0.2);
    const order = after.map((c) => c.mode).filter((m, i, all) => m !== all[i - 1]);
    // レンチの長さだけ離れていた猫は、座ったあと、カーソルのそばへ寄り直す
    assert.deepEqual(order, drag === 'pull' ? ['drop', 'sit', 'walk'] : ['drop', 'sit']);
    assert.equal(after[0].drag, drag, '置き終わるまで、何をくわえていたか覚えている');
    assert.equal(last(after).drag, null);
    assert.ok(Math.hypot(last(after).x - there.x, last(after).y - there.y) < (drag === 'pull' ? 30 : 12), 'その場に座る');
  });
}

test('歩いている途中でも付き合い始め、置いている途中に次のドラッグが来ても付き合う', () => {
  const s = scene({ pointer: { x: 1200, y: 300 } });
  const walking = last(run(awake({ x: 300, y: 500 }), s, 0.5));
  const joined = advance(walking, { ...s, drag: 'carry' }, 1 / 60);
  assert.equal(joined.mode, 'drag');
  assert.ok(Math.hypot(joined.vx - walking.vx, joined.vy - walking.vy) < 90, '足は止めない');
  const dropping = advance(joined, s, 1 / 60);
  assert.equal(dropping.mode, 'drop');
  const again = advance(dropping, { ...s, pointer: { x: dropping.x + 40, y: dropping.y - 40 }, drag: 'pull' }, 1 / 60);
  assert.deepEqual([again.mode, again.drag], ['drag', 'pull']);
});

test('寝ている・起きる・戻る・跳ぶ途中の猫と、追いかけない時の猫は、ドラッグに付き合わない', () => {
  const s = scene({ pointer: grab, drag: 'carry' });
  for (const mode of ['sleep', 'wake'] as const) assert.equal(advance({ ...asleep(bed), mode }, s, 1 / 60).mode, mode);
  assert.notEqual(advance(bedtime(awake({ x: 900, y: 300 }), bed), s, 1 / 60).mode, 'drag');
  // 寝床の猫は、先に跳んで出てから付き合う
  const order = run(seated(), s, 2).map((c) => c.mode).filter((m, i, all) => m !== all[i - 1]);
  assert.deepEqual(order, ['hop', 'walk', 'drag']);
  assert.ok(run(seated(), { ...s, follow: false }, 2).every((c) => c.mode === 'sit'));
  // 途中で動きを減らす設定に替わったら、放して座る
  const begun = last(run(near(), s, 0.3));
  assert.equal(last(run(begun, { ...s, follow: false }, DROP_TIME + 0.1)).mode, 'sit');
});

test('ドラッグ中はクリックで打たず、寝床へは戻せる。起きているものとして保存する', () => {
  const cat = advance(near(), scene({ pointer: grab, drag: 'carry' }), 1 / 60);
  assert.equal(poke(cat, grab, scene({ pointer: grab, drag: 'carry' })), cat);
  assert.equal(keep(cat), 'awake');
  const home = bedtime(cat, bed);
  assert.deepEqual([home.mode, home.drag], ['home', null]);
});

// --- 追いかけるより優先する相手 ---
const gear: Part = { x: 600, y: 420, w: 300, h: 300, turn: 0 };
const view: Part = { x: 430, y: 320, w: 710, h: 400, turn: 0 };
/** 画面の端から端まで、大きく振り回すカーソル */
const wild = (t: number): Point => ({ x: 720 + Math.sin(t * 3.1) * 710, y: 450 + Math.cos(t * 2.3) * 440 });

for (const [drag, part, away] of [['wrench', gear, 75], ['watch', view, 470]] as const) {
  test(`${drag}: カーソルを画面じゅうに振り回しても、画面の外へ出しても、部品のそばから動かない`, () => {
    let cat = awake({ x: part.x + 90, y: part.y + 60 });
    const s = (pointer: Point | null) => scene({ drag, part, pointer });
    for (let t = 0; t < 1.5; t += 1 / 60) cat = advance(moved(cat), s(wild(t)), 1 / 60);
    const seat = { x: cat.x, y: cat.y };
    const { face } = cat;
    const to = goal(cat, s(null))!;
    assert.ok(Math.hypot(seat.x - to.x, seat.y - to.y) <= ARRIVE);
    assert.ok(Math.hypot(cat.x - part.x, cat.y - part.y) < away, `${cat.x}, ${cat.y}`);
    for (let t = 0; t < 8; t += 1 / 60) {
      cat = advance(moved(cat), s(t > 6 ? null : wild(t)), 1 / 60);
      assert.deepEqual([cat.mode, cat.drag, cat.face], ['drag', drag, face]);
      assert.ok(Math.hypot(cat.x - seat.x, cat.y - seat.y) < 1, `${t.toFixed(2)} 秒: ${cat.x}, ${cat.y}`);
    }
    // 離すと、また追いかける
    const pointer = { x: 1300, y: 200 };
    const after = run(cat, scene({ pointer }), 4);
    const order = after.map((c) => c.mode).filter((m, i, all) => m !== all[i - 1]);
    assert.deepEqual(order.slice(0, 3), ['drop', 'sit', 'walk']);
    assert.ok(Math.hypot(last(after).x - pointer.x, last(after).y - pointer.y) < 110);
  });
}

test('遠くにいる時に歯車や天体模型をつかむと、カーソルではなく部品へ、まっすぐ寄る', () => {
  const pointer = { x: 1400, y: 40 };
  for (const [drag, part] of [['wrench', gear], ['watch', view]] as const) {
    const s = scene({ drag, part, pointer });
    const from = awake({ x: 200, y: 850 });
    const cat = last(run(from, s, 2.5));
    const to = goal(cat, s)!;
    assert.ok(Math.hypot(cat.x - to.x, cat.y - to.y) <= ARRIVE + 1, drag);
    assert.ok(cat.x < part.x, `${drag}: 来た側にとどまる`);
  }
});

test('天体模型では、絵の横の縁の外に座る。横に余白がなければ、画面からはみ出さない', () => {
  const s = scene({ drag: 'watch', part: view, pointer: { x: 500, y: 300 } });
  const cat = last(run(awake({ x: 600, y: 400 }), s, 2));
  assert.ok(cat.x > view.x + view.w / 2 && cat.x < view.x + view.w / 2 + SIZE.w / 2);
  const wide = last(run(awake({ x: 600, y: 400 }), scene({ ...s, part: { ...view, x: 720, w: 1440 } }), 3));
  assert.ok(wide.x <= 1440 - SIZE.w / 2);
});

test('ページが動いて部品も動いたら、部品について行く', () => {
  const begun = last(run(awake({ x: 700, y: 480 }), scene({ drag: 'wrench', part: gear, pointer: grab }), 1));
  const moved2 = { ...gear, y: gear.y + 200 };
  const cat = last(run(begun, scene({ drag: 'wrench', part: moved2, pointer: grab }), 1));
  assert.ok(Math.abs(cat.y - begun.y - 200) < ARRIVE * 2);
});

const gapOf = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** つまみを x=600 の線の上で、縦に vy px/秒で seconds 秒動かす。猫は左から来る */
function tug(vy: number, seconds = 1, from = 400, cat = awake({ x: 550, y: 440 }), each: (cat: Cat, y: number) => void = () => {}): { cat: Cat; y: number } {
  let y = from;
  cat = last(run(cat, scene({ drag: 'pull', pointer: { x: 600, y } }), 0.5));
  for (let i = 0; i < seconds * 60; i++) {
    y += vy / 60;
    cat = advance(moved(cat), scene({ drag: 'pull', pointer: { x: 600, y } }), 1 / 60);
    each(cat, y);
  }
  return { cat, y };
}

test('レンチで引っ張る間は、つまみと同じ速さで進み、上へ引く時は上側に、下へ引く時は下側に回り込む', () => {
  const rest = tug(0, 0.5);
  const still = rest.cat.y - rest.y;
  const [up, down] = [-300, 300].map((vy) => {
    const { cat, y } = tug(vy);
    assert.ok(Math.abs(cat.vy - vy) < Math.abs(vy) * 0.1, `${vy}: ${cat.vy}`);
    assert.ok(Math.abs(cat.x - 600) < 95 && cat.face === 1);
    return cat.y - y;
  });
  assert.ok(still - up > 15 && down - still > 15, `上へ ${up.toFixed(1)}、止まって ${still.toFixed(1)}、下へ ${down.toFixed(1)}`);
});

test('つまみを引く間、猫は来た側にいたまま、つまみの方を向いて後ろずさる', () => {
  for (const [from, side, face] of [[550, -1, 1], [650, 1, -1]] as const) {
    let moves = 0;
    let backward = 0;
    tug(240, 1.5, 200, awake({ x: from, y: 240 }), (cat, y) => {
      assert.equal(cat.haul!.side, side);
      if (!cat.haul!.on || Math.abs(cat.vy) < 150) return;
      moves++;
      // つまみから遠ざかる向きの速さがある。体は、つまみの方を向いたまま
      const [dx, dy] = [cat.x - 600, cat.y - y];
      backward += Math.sign(dx * cat.vx + dy * cat.vy) > 0 ? 1 : 0;
      assert.equal(cat.face, face);
    });
    assert.ok(moves > 40 && backward > moves * 0.8, `${from}: 後ろずさり ${backward} / ${moves}`);
  }
});

test('つまみが小刻みに上下しても、猫は回り込まず、大きく往復したときだけ、決まった速さまでで回り込む', () => {
  const settled = tug(0, 1).cat;
  let [low, high] = [9, -9];
  let { cat } = tug(0, 0, 400, settled);
  for (let i = 0; i < 180; i++) {
    const y = 400 + Math.sin(i * 1.7) * 6;
    cat = advance(moved(cat), scene({ drag: 'pull', pointer: { x: 600, y } }), 1 / 60);
    low = Math.min(low, cat.haul!.at - settled.haul!.at);
    high = Math.max(high, cat.haul!.at - settled.haul!.at);
  }
  assert.ok(high - low < 0.08 && cat.haul!.side === settled.haul!.side, `向き ${low.toFixed(3)}〜${high.toFixed(3)}`);
  // 下へ引いてから上へ引き直すと、少し動かすあいだ向きは変わらず、あとは急に回らない
  let at = tug(300, 1).cat.haul!.at;
  let [turned, fastest] = [false, 0];
  const down = tug(300, 1);
  let y = down.y;
  cat = down.cat;
  for (let i = 0; i < 120; i++) {
    y -= 300 / 60;
    cat = advance(moved(cat), scene({ drag: 'pull', pointer: { x: 600, y } }), 1 / 60);
    if (i < 6) assert.ok(Math.abs(cat.haul!.at - at) < 0.15, '引き直しの出だしでは、まだ向きを変えない');
    fastest = Math.max(fastest, Math.abs(cat.haul!.at - at) * 60);
    turned ||= cat.haul!.lean < -0.5;
    at = cat.haul!.at;
  }
  assert.ok(turned && fastest < 5.5, `回り込む速さ ${fastest.toFixed(1)} ラジアン/秒`);
});

test('レースのつまみが端で止まったら、カーソルが先へ行っても、つまみのそばで引っ張り続ける', () => {
  const part: Part = { x: 600, y: 400, w: 44, h: 44, turn: 0 };
  const cat = last(run(awake({ x: 540, y: 430 }), scene({ drag: 'pull', part, pointer: { x: 600, y: 880 } }), 2));
  assert.equal(cat.mode, 'drag');
  assert.ok(Math.hypot(cat.x - part.x, cat.y - part.y) < 95);
});

test('つまみが画面の端にあって立つ所がない時は、反対側へ回り、画面の外へは出ない', () => {
  for (const [from, x, side] of [[20, 60, 1], [1420, 1380, -1]]) {
    const cat = last(run(awake({ x: from, y: 430 }), scene({ drag: 'pull', pointer: { x, y: 400 } }), 2));
    assert.equal(Math.sign(cat.x - x), side);
    assert.equal(cat.face, -side);
  }
  const top = last(run(awake({ x: 500, y: 200 }), scene({ drag: 'pull', pointer: { x: 600, y: 4 } }), 2));
  assert.ok(top.y >= SIZE.h - ARRIVE);
});

test('つまみを画面の上端・下端まで引いても、猫は画面の中に収まり、つまみのそばで、向きが急に変わらない', () => {
  for (const [vy, to] of [[-420, 60], [420, 894]]) {
    let before: number | null = null;
    let fastest = 0;
    const { cat } = tug(vy, Math.abs(to - 450) / Math.abs(vy), 450, awake({ x: 540, y: 490 }), (c) => {
      // 立つ所で止まる時の行き過ぎは 10px まで
      assert.ok(c.x >= SIZE.w / 2 - 1 && c.x <= 1440 - SIZE.w / 2 + 1 && c.y >= SIZE.h - 10 && c.y <= 900 - 6 + 10, `画面の中 ${c.x.toFixed(0)}, ${c.y.toFixed(0)}`);
      if (before !== null) fastest = Math.max(fastest, Math.abs(gapOf(before, c.haul!.at)) * 60);
      before = c.haul!.at;
    });
    assert.ok(Math.hypot(cat.x - 600, cat.y - to) < 95, `つまみのそば ${cat.x.toFixed(0)}, ${cat.y.toFixed(0)}`);
    assert.ok(fastest < 5.5, `端で回り込む速さ ${fastest.toFixed(1)} ラジアン/秒`);
  }
});

// --- 歯車のまわりを回る ---
/** 歯車を 1 秒に turns 回の速さで seconds 秒回す（負なら反時計回り） */
function crank(cat: Cat, turns: number, seconds: number, from = 0, each: (cat: Cat, turn: number) => void = () => {}): { cat: Cat; turn: number } {
  let turn = from;
  for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
    turn += (turns * Math.PI * 2) / 60;
    // 角度は、画面から -π〜π で読む
    cat = advance(moved(cat), scene({ drag: 'wrench', part: { ...gear, turn: Math.atan2(Math.sin(turn), Math.cos(turn)) }, pointer: wild(t) }), 1 / 60);
    each(cat, turn);
  }
  return { cat, turn };
}

for (const turns of [0.6, -0.6]) {
  test(`歯車を${turns > 0 ? '時計' : '反時計'}回りに回すと、猫も軸のまわりを同じだけ回り、進む向きを向く`, () => {
    const begun = crank(awake({ x: gear.x - 90, y: gear.y + 40 }), turns, 1.5);
    assert.equal(begun.cat.haul!.on, true);
    const from = begun.cat.haul!.at;
    const seen = { left: false, right: false, above: false, below: false };
    const faces = new Set<number>();
    const { cat } = crank(begun.cat, turns, 4, begun.turn, (c) => {
      const [x, y] = [c.x - gear.x, c.y - gear.y];
      seen.left ||= x < -35;
      seen.right ||= x > 35;
      seen.above ||= y < -10;
      seen.below ||= y > 50;
      assert.ok(Math.hypot(x, y - 22) < 80, `軸から離れない ${x.toFixed(0)}, ${y.toFixed(0)}`);
      // 体は、口が円を描いて進む向き（接線）を向く
      const { at, yaw } = c.haul!;
      const along = Math.sign(turns) * (-Math.sin(at) * Math.cos(yaw) + Math.cos(at) * Math.sin(yaw));
      assert.ok(along > 0.99, `進む向き ${along.toFixed(2)}`);
      faces.add(c.face);
    });
    assert.ok(Object.values(seen).every(Boolean), `上下左右のどこにも来る ${JSON.stringify(seen)}`);
    assert.equal(faces.size, 2, '左右の向きも替わる');
    assert.ok(Math.abs(cat.haul!.at - from - turns * 4 * Math.PI * 2) < 0.05, '歯車と同じ角度だけ回る');
  });
}

test('回す向きを逆にすると、反対側へ回り込んで押し直す。小さな揺れでは向きを変えない', () => {
  let { cat, turn } = crank(awake({ x: gear.x - 90, y: gear.y + 40 }), 0.5, 2);
  assert.equal(cat.haul!.side, 1);
  for (let i = 0; i < 8; i++) ({ cat, turn } = crank(cat, i % 2 ? 0.2 : -0.2, 0.1, turn));
  assert.equal(cat.haul!.way, 1, '手の揺れ');
  let before = cat;
  ({ cat, turn } = crank(cat, -0.5, 1, turn, (c) => {
    assert.ok(Math.hypot(c.x - before.x, c.y - before.y) < 16, '飛ばずに歩いて回り込む');
    before = c;
  }));
  assert.equal(cat.haul!.side, -1);
});

test('歯車を止めると猫も止まり、とても速く回しても決まった速さまでで付いて行く', () => {
  const begun = crank(awake({ x: gear.x - 90, y: gear.y + 40 }), 0.5, 2);
  const { cat } = crank(begun.cat, 0, 1.5, begun.turn);
  assert.ok(Math.hypot(cat.vx, cat.vy) < 1);
  let before = begun.cat;
  crank(begun.cat, 6, 2, begun.turn, (c) => {
    assert.ok(Math.hypot(c.x - before.x, c.y - before.y) < 16, `${Math.hypot(c.x - before.x, c.y - before.y).toFixed(1)}px`);
    before = c;
  });
});

// --- スクロール ---
test('外で起きている猫は、ページが動くと一緒に流され、歩いてカーソルのそばへ戻る', () => {
  const pointer = { x: 700, y: 400 };
  const s = scene({ pointer });
  const cat = last(run(awake({ x: 600, y: 440 }), s, 2));
  assert.equal(cat.mode, 'sit');
  for (const by of [120, -200]) {
    const swept = drift(cat, by, s);
    assert.deepEqual([swept.x, swept.y, swept.still], [cat.x, cat.y - by, 0]);
    const back = run(swept, s, 2);
    assert.ok(back.some((c) => c.mode === 'walk'));
    assert.equal(last(back).mode, 'sit');
    assert.ok(Math.hypot(last(back).x - cat.x, last(back).y - cat.y) < ARRIVE * 2);
  }
  // 少しなら、その場にいる
  assert.ok(run(drift(cat, 12, s), s, 0.5).every((c) => c.mode === 'sit'));
  // 歩いている途中でも流される。足取りは止めない
  const walking = last(run(awake({ x: 200, y: 600 }), s, 0.4));
  assert.equal(walking.mode, 'walk');
  const swept = drift(walking, 60, s);
  assert.deepEqual([swept.mode, swept.y, swept.vx], ['walk', walking.y - 60, walking.vx]);
});

test('大きく流されても、画面の外へ消えきらない。遠くからは走って戻る', () => {
  const s = scene({ pointer: { x: 700, y: 400 } });
  const cat = awake({ x: 656, y: 446 });
  const [up, down] = [drift(cat, 5000, s), drift(cat, -5000, s)];
  assert.ok(up.y > 0 && up.y < SIZE.h, `上 ${up.y}`);
  assert.ok(down.y > s.height && down.y < s.height + SIZE.h / 2, `下 ${down.y}`);
  const speed = (c: Cat) => Math.max(...run(c, s, 1.5).map(({ vx, vy }) => Math.hypot(vx, vy)));
  assert.ok(speed(down) > speed(drift(cat, -60, s)) * 1.8, '大きく流されるほど速い');
});

test('寝ている・寝床にいる・跳ぶ・戻る・ドラッグに付き合う猫と、追いかけない時の猫は、流されない', () => {
  const s = scene({ pointer: { x: 700, y: 400 } });
  for (const mode of ['sleep', 'wake', 'nap', 'home', 'hop', 'drag', 'drop', 'swat'] as const) {
    const cat = awake({ mode });
    assert.equal(drift(cat, 200, s), cat, mode);
  }
  for (const cat of [asleep(bed), seated()]) assert.equal(drift(cat, 200, s), cat);
  const cat = awake();
  assert.equal(drift(cat, 200, { ...s, follow: false }), cat);
});

test('つかんだまま手が止まったら、描画も止めてよい。動けばまた続ける', () => {
  const s = scene({ pointer: grab, drag: 'carry' });
  const cat = last(run(near(), s, 1));
  assert.equal(needsFrame(cat, s), true);
  const idle = last(run(cat, s, NAP_AFTER));
  assert.equal(idle.mode, 'drag');
  assert.equal(needsFrame(idle, s), false);
  assert.equal(needsFrame(moved(idle), s), true);
});

test('寝かせると寝床へ歩き、着くと寝る。着いた場所は寝床', () => {
  const away = awake({ x: 900, y: 300 });
  const home = bedtime(away, bed);
  assert.equal(home.mode, 'home');
  // カーソルが動いても、戻る途中の猫は追いかけない
  const frames = run(home, scene({ pointer: { x: 1300, y: 100 } }), 5);
  const order = frames.map((c) => c.mode).filter((m, i, all) => m !== all[i - 1]);
  assert.deepEqual(order, ['home', 'hop', 'sleep']);
  const cat = last(frames);
  assert.equal(cat.mode, 'sleep');
  assert.deepEqual([cat.x, cat.y], [bed.x, bed.y]);
});

test('寝床にいる猫を寝かせると、その場で寝る。寝ている猫は変わらない', () => {
  assert.equal(bedtime(seated(), bed).mode, 'sleep');
  const cat = asleep(bed);
  assert.equal(bedtime(cat, bed), cat);
});

test('寝床のボタンは、寝ていれば起こし、起きていれば寝かせ、戻る途中なら引き止める', () => {
  const cat = toggle(asleep(bed), bed);
  assert.equal(cat.mode, 'wake');
  const gone = awake({ x: 800, y: 300 });
  const home = toggle(gone, bed);
  assert.equal(home.mode, 'home');
  const stopped = toggle(home, bed);
  assert.equal(stopped.mode, 'sit');
  assert.equal(isAwake(stopped), true);
});

test('跳んでいる途中でも、寝かせる・引き止めるが効く', () => {
  const s = scene({ pointer: { x: 900, y: 300 } });
  const out = last(run(seated(), s, HOP_TIME * 0.6));
  assert.equal(out.mode, 'hop');
  const back = toggle(out, bed);
  assert.equal(keep(back), 'asleep');
  assert.equal(last(run(back, s, 5)).mode, 'sleep');
  // 寝床へ跳び込む途中で押すと、寝ずに座る
  const into = run(bedtime(awake({ x: 400, y: 600 }), bed), scene(), 5).find((c) => c.mode === 'hop')!;
  const stay = toggle(into, bed);
  assert.equal(keep(stay), 'awake');
  const sat = last(run(stay, scene(), HOP_TIME + 0.05));
  assert.equal(sat.mode, 'sit');
  assert.equal(sat.inBed, true);
});

test('起こして、追って、昼寝して、起きて、寝床へ戻って寝るまでを通しで行える', () => {
  const s = (pointer: Point | null) => scene({ pointer });
  let cat = toggle(asleep(bed), bed);
  assert.equal(cat.mode, 'wake');
  cat = last(run(cat, s(null), WAKE_TIME + 0.1));
  assert.equal(cat.mode, 'sit');
  cat = last(run(cat, s({ x: 600, y: 300 }), 5));
  assert.equal(cat.mode, 'nap');
  cat = moved(cat);
  cat = last(run(cat, s({ x: 700, y: 400 }), 0.2));
  assert.notEqual(cat.mode, 'nap');
  cat = toggle(cat, bed);
  assert.equal(cat.mode, 'home');
  cat = last(run(cat, s({ x: 700, y: 400 }), 5));
  assert.equal(cat.mode, 'sleep');
  assert.equal(keep(cat), 'asleep');
});

test('動きを減らす設定と、指の端末では追いかけない。猫は起きても寝床に座ったまま', () => {
  assert.equal(canFollow({ fine: true, calm: false }), true);
  assert.equal(canFollow({ fine: true, calm: true }), false);
  assert.equal(canFollow({ fine: false, calm: false }), false);
  const s = scene({ follow: false, pointer: { x: 900, y: 400 } });
  const cat = last(run(seated(), s, 8));
  assert.equal(cat.mode, 'sit');
  assert.deepEqual([cat.x, cat.y], [bed.x, bed.y]);
  assert.equal(needsFrame(cat, s), false);
});

test('寝床が動いた（画面の大きさが変わった）ら、寝ている猫と起きた直後の猫は足もとをそろえる', () => {
  const moved2 = { x: 40, y: 600 };
  const cat = advance(asleep(bed), scene({ bed: moved2 }), 0);
  assert.deepEqual([cat.x, cat.y], [moved2.x, moved2.y]);
  const waking = advance(wake(asleep(bed)), scene({ bed: moved2 }), 0.1);
  assert.deepEqual([waking.x, waking.y], [moved2.x, moved2.y]);
});

test('描画を止めてよいのは、寝ている時と昼寝、追いかけない時だけ', () => {
  const s = scene({ pointer: { x: 300, y: 300 } });
  assert.equal(needsFrame(asleep(bed), s), false);
  assert.equal(needsFrame(awake({ mode: 'nap' }), s), false);
  for (const mode of ['wake', 'walk', 'swat', 'home'] as const) assert.equal(needsFrame(awake({ mode }), s), true);
  // 座って昼寝を待つ間は描き続け、昼寝に入ったら止める
  assert.equal(needsFrame(awake({ still: 1, t: 5 }), scene({ pointer: { x: bed.x - OFFSET.x, y: bed.y - OFFSET.y } })), true);
  const napped = last(run(awake(), s, 6));
  assert.equal(needsFrame(napped, s), false);
});

test('音を切っている間は、猫パンチも毛糸玉も、音の仕組みを作らない', async () => {
  let made = 0;
  const stored: Record<string, string> = {};
  const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  put('matchMedia', () => ({ matches: false }));
  put('document', { body: { classList: { contains: () => false } } });
  put('localStorage', { getItem: (k: string) => stored[k] ?? null, setItem: (k: string, v: string) => (stored[k] = v) });
  put('navigator', { userActivation: { hasBeenActive: true } });
  put('AudioContext', class {
    constructor() {
      made++;
      throw new Error('音の仕組みを作った');
    }
  });
  const { mew, paw, setSound } = await import('../src/scripts/sound.ts');
  const all = [() => mew('wake'), () => mew('swat'), () => mew('sleep'), () => paw('pick'), () => paw('put')];
  for (const play of all) play();
  assert.equal(made, 0);
  // 入っている時は作ろうとする（この試験が空振りしていないことの確かめ）
  assert.throws(() => setSound(true), /音の仕組みを作った/);
  for (const play of all) assert.throws(play, /音の仕組みを作った/);
  setSound(false);
  made = 0;
  for (const play of all) play();
  assert.equal(made, 0);
});

// --- 指の端末 ---
/** 指の端末。猫は寝床の外へ出て動けるが、カーソルは追わない */
const finger = (over: Partial<Scene> = {}) => scene({ follow: false, touch: true, ...over });
const modesOf = (frames: Cat[]) => frames.map((c) => c.mode).filter((m, i, all) => m !== all[i - 1]);

test('指の端末では、カーソルは追わないが、寝床の外へ出て動ける。動きを減らす設定では出ない', () => {
  assert.equal(canRoam({ fine: false, calm: false }), true);
  assert.equal(canRoam({ fine: true, calm: false }), false);
  assert.equal(canRoam({ fine: false, calm: true }), false);
  assert.equal(canErrand(awake()), true);
  for (const mode of ['sleep', 'wake', 'home', 'hop', 'drag', 'warp'] as const) assert.equal(canErrand(awake({ mode })), false, mode);
});

test('触れた所へ歩いて行き、着いたら猫パンチ。打つまでは空振りしない', () => {
  const tap = { x: 900, y: 300 };
  const frames = run(awake({ x: 300, y: 500 }), finger({ tap }), 6);
  assert.deepEqual(modesOf(frames).slice(0, 3), ['walk', 'swat', 'sit']);
  const swat = frames.find((c) => c.mode === 'swat')!;
  assert.equal(swat.swats, 1);
  assert.deepEqual(swat.aim, tap);
  assert.equal(swat.face, 1, '触れた側を向いて打つ');
  assert.ok(Math.hypot(swat.x - tap.x, swat.y - tap.y) < PUNCH_RANGE, '前足が届く所まで寄ってから打つ');
  assert.ok(frames.slice(0, frames.indexOf(swat)).every((c) => c.mode !== 'swat'));
});

test('触れた所が近ければ、歩かずに打つ。打ち終わって触れた所を忘れれば、座って昼寝する', () => {
  const cat = awake({ x: 500, y: 400 });
  const near = { x: 540, y: 380 };
  const hit = run(cat, finger({ tap: near }), SWAT_TIME - 0.1);
  assert.deepEqual([modesOf(hit).join(), hit[0].swats, hit[0].face], ['swat', 1, 1]);
  // 打ち始めた時点で、触れた所は忘れる（呼び出し側が渡さなくなる）
  assert.deepEqual(modesOf(run(hit[0], finger(), 1)), ['swat', 'sit']);
  const napped = last(run(cat, finger(), NAP_AFTER + 2));
  assert.equal(napped.mode, 'nap');
  assert.equal(needsFrame(napped, finger()), false);
  assert.equal(needsFrame(cat, finger()), true, '座って昼寝を待つ間は描く');
});

test('寝床の中の猫は、先に跳んで出てから歩き、打つ。寝床のすぐそばでも、中からは打たない', () => {
  for (const tap of [{ x: 700, y: 300 }, { x: bed.x + 30, y: bed.y - 20 }]) {
    const frames = run(seated(), finger({ tap }), 4);
    assert.deepEqual(modesOf(frames).slice(0, 3), ['hop', 'walk', 'swat'], JSON.stringify(tap));
    assert.equal(frames.find((c) => c.mode === 'swat')!.inBed, false);
  }
});

test('歩いている間にページがスクロールされても、触れた要素の今の位置へ向かって打つ', () => {
  let tap: Point | null = { x: 1000, y: 700 };
  let cat = awake({ x: 200, y: 500 });
  const aims: Point[] = [];
  for (let i = 0; i < 360; i++) {
    // 要素は毎コマ、上へ流れる（指で下へ読み進めている）
    if (tap) tap = { x: tap.x, y: tap.y - 1.2 };
    const was = cat.mode;
    cat = advance(cat, finger({ tap }), 1 / 60);
    if (cat.mode === 'swat' && was !== 'swat') {
      aims.push(cat.aim!);
      tap = null;
    }
  }
  assert.equal(aims.length, 1);
  assert.ok(aims[0].y < 700 - 20, `流れた先を打つ ${aims[0].y}`);
  assert.ok(Math.hypot(cat.x - aims[0].x, cat.y - aims[0].y) < PUNCH_RANGE, '打った所のそばにいる');
});

test('触れた要素が消えたり画面の外へ出たりしたら（行き先が無くなったら）、空振りせず、その場に座る', () => {
  const walking = last(run(awake({ x: 200, y: 500 }), finger({ tap: { x: 1000, y: 300 } }), 0.5));
  assert.equal(walking.mode, 'walk');
  const frames = run(walking, finger(), 3);
  assert.ok(frames.every((c) => c.mode !== 'swat'));
  const there = last(frames);
  assert.equal(there.mode, 'sit');
  assert.ok(Math.hypot(there.x - walking.x, there.y - walking.y) < 120, '途中で座る');
  assert.equal(there.swats, 0);
});

test('指では流されず、画面の中にとどまる。画面が縮んだら、外の猫は中へ戻る', () => {
  const s = finger();
  const cat = awake({ x: 600, y: 440 });
  assert.equal(drift(cat, 300, s), cat);
  assert.equal(keepIn(cat, s), cat);
  const low = awake({ x: 600, y: 880 });
  const kept = keepIn(low, { ...s, height: 600 });
  assert.ok(kept.y <= 600 - 6 && kept.x === 600);
  assert.equal(keepIn(seated({ y: 880 }), { ...s, height: 600 }).y, 880, '寝床の猫は動かさない');
  assert.equal(keepIn(asleep(bed), { ...s, height: 300 }).y, bed.y);
});

test('スマホのアドレスバーが伸び縮みして寝床が動いても、中の猫は寝床の足もとに合い、外の猫は画面の中へ戻る', () => {
  const s = finger();
  // 縮む（アドレスバーが出る）、伸びる（消える）。どちらも、描画を待たず 1 回の同期で足もとに合う
  for (const dy of [-110, 0, 70, -300]) {
    const to = { x: bed.x, y: bed.y + dy };
    const sleeping = advance(asleep(bed), { ...s, bed: to }, 0);
    assert.deepEqual([sleeping.x, sleeping.y], [to.x, to.y], `寝ている猫 ${dy}`);
    const sitting = advance(seated(), { ...s, bed: to }, 0);
    assert.deepEqual([sitting.x, sitting.y], [to.x, to.y], `寝床で座る猫 ${dy}`);
  }
  // 跳んで出る途中は、寝床に縛られない
  const hopping = last(run(seated(), scene({ pointer: { x: 900, y: 300 } }), HOP_TIME * 0.6));
  assert.equal(hopping.mode, 'hop');
  const moved3 = advance(hopping, { ...s, bed: { x: bed.x, y: bed.y - 100 } }, 0);
  assert.deepEqual([moved3.x, moved3.y], [hopping.x, hopping.y]);
  // 画面の下端にいた外の猫は、画面が低くなっても、見える範囲の中に残る
  for (const height of [844, 700, 640]) {
    const kept = keepIn(awake({ x: 200, y: 840 }), { ...s, height });
    assert.ok(kept.y <= height - 6 && kept.y >= SIZE.h, `${height}: ${kept.y}`);
  }
});

test('指（touch）の pointermove は buttons が 0 でも、離したとは見なさない。マウスだけが、離したことを buttons で知る', () => {
  assert.equal(lifted('touch', 0), false);
  assert.equal(lifted('touch', 1), false);
  assert.equal(lifted('pen', 0), false);
  assert.equal(lifted('mouse', 0), true);
  assert.equal(lifted('mouse', 2), true);
  assert.equal(lifted('mouse', 1), false);
  assert.equal(lifted('mouse', 3), false);
});

for (const drag of ['pull', 'wrench', 'watch', 'peek'] as const) {
  test(`指でも部品（${drag}）をつかむと付き合い、離すとその場に座る`, () => {
    const part: Part = { ...grab, w: 80, h: 80, turn: 0 };
    const s = finger({ pointer: grab, drag, part });
    const begun = last(run(near(), s, 0.5));
    assert.deepEqual([begun.mode, begun.drag], ['drag', drag]);
    const after = run(begun, finger({ drag: null }), DROP_TIME + 0.3);
    assert.equal(last(after).mode, 'sit');
    assert.ok(Math.hypot(last(after).x - begun.x, last(after).y - begun.y) < 40, 'その場に座る');
  });
}

test('指の端末の猫は、動きを減らす設定と、触れていない時には、ドラッグに付き合わない', () => {
  const s = scene({ follow: false, touch: false, pointer: grab, drag: 'pull' });
  assert.ok(run(near(), s, 1).every((c) => c.mode === 'sit'));
  assert.ok(run(seated(), s, 1).every((c) => c.mode === 'sit'));
  // 空白のドラッグ（毛糸玉）は、指ではページのスクロールなので、呼び出し側が渡さない。渡されても付き合うのは drag を持つ時だけ
  assert.ok(run(near(), finger({ pointer: grab }), 1).every((c) => c.mode === 'sit'));
});

test('寝床の中の猫は、指で近くの部品をつかむと、跳んで出てから付き合う', () => {
  const part: Part = { x: bed.x + 200, y: bed.y - 20, w: 80, h: 80, turn: 0 };
  const frames = run(seated(), finger({ pointer: part, drag: 'wrench', part }), 3);
  assert.deepEqual(modesOf(frames).slice(0, 3), ['hop', 'walk', 'drag']);
});

// --- ワープ ---
test('遠くの部品をつかむと、歩かずに、縮んで消え、部品のそばへ現れて、すぐ付き合う', () => {
  for (const drag of ['pull', 'wrench', 'watch', 'peek'] as const) {
    const part: Part = { x: 1100, y: 300, w: 60, h: 60, turn: 0 };
    const s = scene({ pointer: part, drag, part });
    const cat = awake({ x: 200, y: 700 });
    const frames = run(cat, s, WARP_TIME + 0.3);
    assert.deepEqual(modesOf(frames).slice(0, 2), ['warp', 'drag'], drag);
    const warped = frames.filter((c) => c.mode === 'warp');
    assert.ok(Math.abs(warped.length / 60 - WARP_TIME) < 0.04, `${warped.length} コマ`);
    assert.ok(warped[0].x === cat.x && warped[0].y === cat.y, '前半は元の場所で縮む');
    const landed = warped[warped.length - 1];
    assert.ok(Math.hypot(landed.x - part.x, landed.y - part.y) < 130, `${drag}: 部品のそばへ ${landed.x},${landed.y}`);
    assert.equal(landed.inBed, false);
    // 歩いて来てはいない（途中の速さが出ていない）
    assert.ok(frames.every((c) => c.mode !== 'walk'));
  }
});

test('ワープは WARP_FROM 以上離れた時だけ。近ければ、これまでどおり歩いて付き合う', () => {
  const part: Part = { x: 800, y: 300, w: 60, h: 60, turn: 0 };
  const s = scene({ pointer: part, drag: 'pull', part });
  const goalAt = goal({ ...awake(), drag: 'pull' }, s)!;
  const [x0, y0] = [goalAt.x, goalAt.y];
  const at = (d: number) => awake({ x: x0 - d, y: y0 });
  assert.equal(advance(at(WARP_FROM + 1), s, 1 / 60).mode, 'warp');
  assert.equal(advance(at(WARP_FROM - 1), s, 1 / 60).mode, 'drag');
  // 毛糸玉は拾いに行くので、遠くても歩く
  const far = advance(awake({ x: 100, y: 800 }), { ...s, drag: 'carry' }, 1 / 60);
  assert.notEqual(far.mode, 'warp');
});

test('寝床の中の猫も、遠くの部品へはワープする。近くなら跳んで出る', () => {
  const far: Part = { x: 1200, y: 200, w: 60, h: 60, turn: 0 };
  const frames = run(seated(), scene({ pointer: far, drag: 'wrench', part: far }), 1);
  assert.deepEqual(modesOf(frames).slice(0, 2), ['warp', 'drag']);
  assert.equal(frames.find((c) => c.mode === 'drag')!.inBed, false);
  const close: Part = { x: bed.x + 200, y: bed.y - 20, w: 60, h: 60, turn: 0 };
  assert.deepEqual(modesOf(run(seated(), scene({ pointer: close, drag: 'wrench', part: close }), 1)).slice(0, 2), ['hop', 'walk']);
});

test('ワープの途中でドラッグが終わったら、元の場所に出て座る。動きを減らす設定ではワープしない', () => {
  const part: Part = { x: 1100, y: 300, w: 60, h: 60, turn: 0 };
  const s = scene({ pointer: part, drag: 'pull', part });
  const cat = awake({ x: 200, y: 700 });
  const started = advance(cat, s, 1 / 60);
  assert.equal(started.mode, 'warp');
  const over = last(run(started, scene(), WARP_TIME + 0.1));
  assert.equal(over.mode, 'sit');
  assert.deepEqual([over.x, over.y], [cat.x, cat.y]);
  assert.ok(run(cat, { ...s, follow: false }, 1).every((c) => c.mode === 'sit'));
  // 縮んで消え、現れる時に大きさが戻る
  const sizes = run(started, s, WARP_TIME).map((c) => warping(c)?.size ?? 1);
  assert.ok(Math.min(...sizes) < 0.1 && sizes[sizes.length - 1] > 0.85);
  assert.equal(warping(awake()), null);
  assert.ok(WARP_TIME >= 0.22 && WARP_TIME <= 0.28);
});
