// 猫の体つき。姿勢がつながること、足が滑らないこと、輪郭が閉じること
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blend, outline, type Shape } from '../src/lib/blob.ts';
import { UNIT, createRig, eyeOpen, foot, gaitOf, move, place, project, punch, twitch, type Cue, type Rig } from '../src/lib/cat-rig.ts';
import { SWAT_TIME, advance, asleep, bedtime, moved, poke, wake, type Cat, type Point, type Scene } from '../src/lib/cat.ts';

const bed: Point = { x: 70, y: 780 };
const scene = (pointer: Point | null): Scene => ({ bed, pointer, follow: true, width: 1440, height: 900 });
const cue = (over: Partial<Cue> = {}): Cue => ({ pointer: null, peek: false, follow: true, calm: false, unit: UNIT, random: () => 0.5, ...over });
const DT = 1 / 60;

/** 猫と体をいっしょに進める */
function play(cat: Cat, rig: Rig, pointer: Point | null, seconds: number, each: (cat: Cat, rig: Rig) => void = () => {}): Cat {
  for (let t = 0; t < seconds; t += DT) {
    cat = advance(cat, scene(pointer), DT);
    move(rig, cat, cue({ pointer }), DT);
    each(cat, rig);
  }
  return cat;
}

test('寝る → 起きる → 追う → 打つ → 昼寝 → 帰る まで、どのコマでも姿勢が飛ばない', () => {
  let cat = wake(asleep(bed));
  const rig = createRig(asleep(bed));
  let before = { ...rig.pose };
  let yaw = rig.yaw;
  const check = (c: Cat, r: Rig) => {
    for (const key of ['headU', 'headF', 'chestU', 'rumpU', 'haunch'] as const) {
      // 跳ぶ・着地するような速い動きでも、1 コマで体の 1 割強まで
      assert.ok(Math.abs(r.pose[key] - before[key]) < 7, `${c.mode} ${key} ${before[key]} → ${r.pose[key]}`);
    }
    assert.ok(Math.abs(r.yaw - yaw) < 0.45, `${c.mode} 向き ${yaw} → ${r.yaw}`);
    before = { ...r.pose };
    yaw = r.yaw;
  };
  cat = play(cat, rig, null, 1.6, check);
  cat = play(cat, rig, { x: 1100, y: 300 }, 4, check);
  cat = play(moved(cat), rig, { x: 300, y: 500 }, 3, check);
  cat = play(poke(cat, { x: 300, y: 500 }, true), rig, { x: 300, y: 500 }, 6, check);
  assert.equal(cat.mode, 'nap');
  cat = play(bedtime(cat, bed), rig, null, 4, check);
  assert.equal(cat.mode, 'sleep');
});

test('振り向く時は、手前（正面）を通って回る', () => {
  const rig = createRig({ ...asleep(bed), mode: 'sit', inBed: false, x: 900, y: 500 });
  let cat: Cat = { ...asleep(bed), mode: 'sit', inBed: false, x: 900, y: 500 };
  const yaws: number[] = [];
  cat = play(cat, rig, { x: 200, y: 454 }, 0.8, (_, r) => yaws.push(r.yaw));
  assert.equal(cat.face, -1);
  assert.ok(yaws.some((y) => y > 1.2 && y < 1.95), '正面（π/2）の近くを通る');
  assert.ok(yaws.every((y) => y > -0.9 && y < Math.PI + 0.9), '奥を回らない');
});

test('接地している足は、地面に対してほとんど滑らない', () => {
  for (const v of [60, 120, 260]) {
    const rig = createRig({ ...asleep(bed), mode: 'walk', inBed: false });
    let cat: Cat = { ...asleep(bed), mode: 'walk', inBed: false, x: 0, y: 500, vx: v, vy: 0, t: 1 };
    const slips: number[] = [];
    let last: { x: number; u: number } | null = null;
    for (let i = 0; i < 180; i++) {
      cat = { ...cat, x: cat.x + v * DT, t: cat.t + DT };
      move(rig, cat, cue(), DT);
      const f = foot(rig, true, true);
      const x = cat.x / UNIT + place(rig, f.f, f.u, f.s).x;
      if (last && i > 60 && f.u === 0 && last.u === 0) slips.push(Math.abs(x - last.x));
      last = { x, u: f.u };
    }
    const mean = slips.reduce((a, b) => a + b, 0) / slips.length;
    const step = (v * DT) / UNIT;
    assert.ok(slips.length > 20 && mean < step * 0.12, `${v}px/秒: 1 コマの滑り ${mean.toFixed(3)}、体の進み ${step.toFixed(3)}`);
  }
});

test('速いほど、歩幅が広く、足の着いている時間が短い', () => {
  const [slow, trot, run] = [60, 180, 500].map(gaitOf);
  assert.ok(slow.stride < trot.stride && trot.stride < run.stride);
  assert.ok(slow.duty > trot.duty && trot.duty > run.duty);
  assert.ok(slow.duty > 0.5 && run.duty < 0.5, '歩く時は必ずどれかの足が着き、駆け足では宙に浮く');
});

test('寝たあとは動きが収まり、描かなくてよくなる。近づくと片目だけ開ける', () => {
  const cat = asleep(bed);
  const rig = createRig(cat);
  let busy = true;
  for (let i = 0; i < 600 && busy; i++) busy = move(rig, cat, cue(), DT);
  assert.equal(busy, false);
  assert.equal(eyeOpen(rig, true), 0);
  for (let i = 0; i < 60; i++) move(rig, cat, cue({ peek: true }), DT);
  assert.ok(eyeOpen(rig, true) > 0.6);
  assert.equal(eyeOpen(rig, false), 0);
  twitch(rig, 1);
  assert.equal(move(rig, cat, cue(), DT), true);
});

test('指の端末で起きている猫は、いつまでも目を開けて座っている', () => {
  let cat: Cat = { ...asleep(bed), mode: 'sit' };
  const rig = createRig(cat);
  const open: number[] = [];
  let busy = 0;
  for (let t = 0; t < 12; t += DT) {
    cat = advance(cat, { ...scene(null), follow: false }, DT);
    const moving = move(rig, cat, cue({ follow: false }), DT);
    if (t <= 8) continue;
    open.push(eyeOpen(rig, true));
    if (moving) busy++;
  }
  assert.equal(cat.mode, 'sit');
  assert.ok(open.filter((v) => v > 0.9).length > open.length * 0.85, 'まばたきの間だけ閉じる');
  assert.ok(busy < open.length * 0.5, `しっぽも休み、ほとんどの間は描かなくてよい: ${busy} / ${open.length}`);
});

test('動きを減らす設定では、途中を見せずに次の姿勢になり、動き続けない', () => {
  const rig = createRig(asleep(bed));
  const sitting: Cat = { ...asleep(bed), mode: 'sit' };
  assert.equal(move(rig, sitting, cue({ calm: true }), DT), false);
  const { headU } = rig.pose;
  assert.equal(move(rig, sitting, cue({ calm: true }), DT), false);
  assert.equal(rig.pose.headU, headU);
  assert.ok(headU > 35);
});

test('猫パンチは、溜めてから 0.2 秒以内に当たり、もとの所へ戻る。続けると前足が替わる', () => {
  const sit: Cat = { ...asleep(bed), mode: 'sit', inBed: false };
  const first = poke(sit, { x: 300, y: 700 }, true);
  const at = (t: number) => punch({ ...first, t })!;
  assert.ok(at(0.07).reach < 0, '溜め');
  const hit = Array.from({ length: 48 }, (_, i) => i / 100).find((t) => at(t).hit > 0)!;
  assert.ok(hit < 0.2, `${hit} 秒`);
  assert.ok(at(hit + 0.02).reach > 0.95);
  assert.ok(Math.abs(at(SWAT_TIME).reach) < 1e-6 && at(SWAT_TIME).lift < 1e-6);
  assert.notEqual(punch(first)!.right, punch(poke({ ...first, mode: 'sit' }, { x: 300, y: 700 }, true))!.right);
});

test('輪郭は、離れた形なら 2 本、近い形なら溶けて 1 本の閉じた線になる', () => {
  const ball = (x: number): Shape => ({ kind: 'cone', ax: x, ay: 0, ar: 10, bx: x, by: 0, br: 10 });
  assert.equal(outline([ball(0), ball(60)], 6, 1.5).length, 2);
  const joined = outline([ball(0), ball(16)], 6, 1.5);
  assert.equal(joined.length, 1);
  for (let i = 0; i < joined[0].length; i += 2) {
    assert.ok(Math.abs(blend([ball(0), ball(16)], 6)(joined[0][i], joined[0][i + 1])) < 0.12, '線の上は、どこも輪郭の上');
  }
  // 円の面積に近い（格子で欠けない）
  const [one] = outline([ball(0)], 6, 1.5);
  let area = 0;
  for (let i = 0; i < one.length; i += 2) {
    const j = (i + 2) % one.length;
    area += one[i] * one[j + 1] - one[j] * one[i + 1];
  }
  assert.ok(Math.abs(Math.abs(area) / 2 - Math.PI * 100) < 6);
  assert.deepEqual(outline([], 6, 1.5), []);
});

test('画面へ写すと、手前の物は下に、高い物は上に来る', () => {
  assert.ok(project({ x: 0, y: 0, z: 10 }).y > 0);
  assert.ok(project({ x: 0, y: 10, z: 0 }).y < 0);
  assert.ok(project({ x: 0, y: 0, z: 10 }).depth > project({ x: 0, y: 0, z: -10 }).depth);
});
