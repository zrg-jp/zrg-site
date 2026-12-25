// 寝床の猫の動き（起きる、追う、猫パンチ、昼寝、寝床へ戻る、保存）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ARRIVE,
  LEAVE,
  NAP_AFTER,
  OFFSET,
  SIZE,
  SWAT_TIME,
  WAKE_TIME,
  advance,
  asleep,
  bedtime,
  canFollow,
  goal,
  hasMoved,
  isAwake,
  keep,
  moved,
  needsFrame,
  poke,
  restore,
  toggle,
  wake,
  type Cat,
  type Point,
  type Scene,
} from '../src/lib/cat.ts';

const bed: Point = { x: 70, y: 780 };
const scene = (over: Partial<Scene> = {}): Scene => ({ bed, pointer: null, follow: true, width: 1440, height: 900, ...over });

/** dt 秒ずつ、total 秒ぶん進める。途中の状態もすべて返す */
function run(cat: Cat, s: Scene, total: number, dt = 1 / 60): Cat[] {
  const out: Cat[] = [];
  for (let t = 0; t < total - 1e-9; t += dt) out.push((cat = advance(cat, s, dt)));
  return out;
}
const last = <T>(xs: T[]) => xs[xs.length - 1];
const awake = (over: Partial<Cat> = {}): Cat => ({ ...asleep(bed), mode: 'sit', ...over });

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

test('猫の足もとは、1 コマでカーソルへ飛ばず、最高速度を超えない', () => {
  const s = scene({ pointer: { x: 1300, y: 100 } });
  let cat = awake();
  for (let i = 0; i < 120; i++) {
    const next = advance(cat, s, 1 / 60);
    assert.ok(Math.hypot(next.x - cat.x, next.y - cat.y) <= 330 / 60 + 1e-6);
    cat = next;
  }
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

test('クリックすると猫パンチ。クリックした側を向き、時間がたつと座りに戻る', () => {
  const cat = awake({ x: 500, y: 400 });
  const punched = poke(cat, { x: 100, y: 100 }, true);
  assert.equal(punched.mode, 'swat');
  assert.equal(punched.face, -1);
  assert.equal(last(run(punched, scene(), SWAT_TIME - 0.1)).mode, 'swat');
  assert.equal(last(run(punched, scene(), SWAT_TIME + 0.1)).mode, 'sit');
  assert.equal(poke(cat, { x: 900, y: 100 }, true).face, 1);
});

test('寝ている・起きる途中・戻る途中の猫と、追いかけない時の猫は、クリックに反応しない', () => {
  for (const mode of ['sleep', 'wake', 'home'] as const) {
    const cat = { ...awake(), mode };
    assert.equal(poke(cat, { x: 1, y: 1 }, true), cat);
  }
  const cat = awake();
  assert.equal(poke(cat, { x: 1, y: 1 }, false), cat);
});

test('昼寝中のクリックでは、猫パンチをして起きる', () => {
  const napping = awake({ mode: 'nap' });
  assert.equal(poke(napping, { x: 10, y: 10 }, true).mode, 'swat');
});

test('寝かせると寝床へ歩き、着くと寝る。着いた場所は寝床', () => {
  const away = awake({ x: 900, y: 300 });
  const home = bedtime(away, bed);
  assert.equal(home.mode, 'home');
  assert.equal(home.face, -1);
  // カーソルが動いても、戻る途中の猫は追いかけない
  const frames = run(home, scene({ pointer: { x: 1300, y: 100 } }), 4);
  assert.ok(frames.every((c) => c.mode === 'home' || c.mode === 'sleep'));
  const cat = last(frames);
  assert.equal(cat.mode, 'sleep');
  assert.deepEqual([cat.x, cat.y], [bed.x, bed.y]);
});

test('寝床にいる猫を寝かせると、その場で寝る。寝ている猫は変わらない', () => {
  assert.equal(bedtime(awake(), bed).mode, 'sleep');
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

test('起こして、追って、昼寝して、起きて、寝床へ戻って寝るまでを通しで行える', () => {
  const s = (pointer: Point | null) => scene({ pointer });
  let cat = toggle(asleep(bed), bed);
  assert.equal(cat.mode, 'wake');
  cat = last(run(cat, s(null), 1));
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
  const cat = last(run(awake(), s, 8));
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
