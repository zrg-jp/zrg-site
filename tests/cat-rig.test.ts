// 猫の体つき。姿勢がつながること、足が滑らないこと、輪郭が閉じること
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blend, outline, type Shape } from '../src/lib/blob.ts';
import {
  ARM,
  biteOf,
  createRig,
  eyeOpen,
  foot,
  gaitOf,
  headOf,
  jab,
  mouthOf,
  move,
  place,
  project,
  punch,
  reach,
  twitch,
  type Cue,
  type Rig,
} from '../src/lib/cat-rig.ts';
import { WRENCH } from '../src/lib/cat-wrench.ts';
import { BALL, KNOTS, KNOT_GAP } from '../src/lib/cat-yarn.ts';
import { SWAT_TIME, UNIT, advance, asleep, bedtime, moved, partner, poke, wake, type Cat, type Drag, type Part, type Point, type Scene } from '../src/lib/cat.ts';

const bed: Point = { x: 70, y: 780 };
const scene = (pointer: Point | null): Scene => ({ bed, pointer, follow: true, touch: false, tap: null, drag: null, part: null, scale: 1, width: 1440, height: 900 });
const cue = (over: Partial<Cue> = {}): Cue => ({ pointer: null, partner: over.pointer ?? null, part: null, peek: false, follow: true, calm: false, unit: UNIT, noisy: false, random: () => 0.5, ...over });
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
  cat = play(poke(cat, { x: 300, y: 500 }, scene({ x: 300, y: 500 })), rig, { x: 300, y: 500 }, 6, check);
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
  const at0 = { x: 120, y: 740 };
  const first = poke(sit, at0, scene(at0));
  const at = (t: number) => punch({ ...first, t })!;
  assert.ok(at(0.07).reach < 0, '溜め');
  const hit = Array.from({ length: 48 }, (_, i) => i / 100).find((t) => at(t).hit > 0)!;
  assert.ok(hit < 0.2, `${hit} 秒`);
  assert.ok(at(hit + 0.02).reach > 0.95);
  assert.ok(Math.abs(at(SWAT_TIME).reach) < 1e-6 && at(SWAT_TIME).lift < 1e-6);
  assert.notEqual(punch(first)!.right, punch(poke({ ...first, mode: 'sit' }, at0, scene(at0)))!.right);
});

test('猫パンチの腕は、相手がどこにいても、脚の長さほどで、肩から顔の高さに収まる', () => {
  // 向きの計算だけ。真上でも遠くでも、前へ出す
  for (let a = 0; a < 360; a += 15) {
    for (const far of [5, 40, 300]) {
      const { x, y } = jab(Math.cos((a * Math.PI) / 180) * far, Math.sin((a * Math.PI) / 180) * far, 1);
      assert.ok(Math.abs(Math.hypot(x, y) - ARM.long) < 1e-6 && y >= -ARM.up && y <= ARM.down && x > ARM.long * 0.85, `${a}° ${far}`);
    }
  }
  // 骨組みに乗せた時。追いついた猫が、斜め上のカーソルへ打つ
  const cat0: Cat = { ...asleep(bed), mode: 'sit', inBed: false, x: 656, y: 346 };
  for (const at of [{ x: 700, y: 300 }, { x: 612, y: 300 }, { x: 660, y: 262 }]) {
    let cat = poke(cat0, at, scene(at));
    assert.equal(cat.mode, 'swat');
    const rig = createRig(cat0);
    let far = 0;
    cat = play(cat, rig, at, SWAT_TIME - 0.02, (c, r) => {
      const hit = punch(c);
      if (!hit) return;
      const p = r.pose;
      const s = hit.right ? 1 : -1;
      const root = place(r, p.chestF + 1.5, p.chestU - 3, s * 4.6);
      const end = place(r, p.foreF, 3.6, s * p.foreS);
      const paw = reach({ root, bend: end, end, toe: end }, hit, { x: (at.x - c.x) / UNIT, y: (at.y - c.y) / UNIT }, c.face);
      const [from, tip, face] = [root, paw.toe, headOf(r).o].map(project);
      far = Math.max(far, Math.hypot(tip.x - from.x, tip.y - from.y));
      assert.ok(tip.y > face.y - 2, `顔より上へは上げない: ${tip.y.toFixed(1)} / ${face.y.toFixed(1)}`);
    });
    // 立った時の脚は 17 ほど。踏み込んで伸ばしても、その 1.5 倍まで
    assert.ok(far > 17 && far < 25.5, `いちばん伸びた長さ ${far.toFixed(1)}`);
  }
});

const DRAGS: Drag[] = ['carry', 'pull', 'wrench', 'watch', 'peek'];
/** つかんだ部品。歯車と天体模型はその場にあり、歯車はカーソルにつれて回る */
const partFor = (drag: Drag, at: Point): Part | null => {
  if (drag === 'watch') return { x: 600, y: 320, w: 700, h: 400, turn: 0 };
  if (drag !== 'wrench') return null;
  return { x: 600, y: 400, w: 300, h: 300, turn: Math.atan2(at.y - 400, at.x - 600) };
};

/** 相手を動かしながら、ドラッグに付き合わせる。離したあとも release 秒進める */
function dragging(drag: Drag, path: (t: number) => Point, seconds: number, release: number, each: (cat: Cat, rig: Rig, part: Part | null) => void) {
  const from = path(0);
  let cat: Cat = { ...asleep(bed), mode: 'sit', inBed: false, x: from.x - 44, y: from.y + 46 };
  const rig = createRig(cat);
  for (let t = 0; t < seconds + release; t += DT) {
    const pointer = path(Math.min(t, seconds));
    const part = t < seconds ? partFor(drag, pointer) : null;
    const s: Scene = { ...scene(pointer), drag: t < seconds ? drag : null, part };
    if (t < seconds) cat = moved(cat);
    cat = advance(cat, s, DT);
    move(rig, cat, cue({ pointer, partner: partner(cat, s), part }), DT);
    each(cat, rig, part);
  }
  return { cat, rig };
}
/** 歯車の軸のまわりを、1 秒に turns 回まわるカーソル */
const around = (turns: number) => (t: number) => ({ x: 600 + Math.cos(t * turns * Math.PI * 2) * 110, y: 400 + Math.sin(t * turns * Math.PI * 2) * 110 });

test('5 種のドラッグとも、始めから座るまで、どのコマでも姿勢が飛ばない', () => {
  for (const drag of DRAGS) {
    let before: Rig['pose'] | null = null;
    let yaw = 0;
    const { cat, rig } = dragging(drag, (t) => ({ x: 600 + Math.sin(t * 2) * 260, y: 300 + t * 40 }), 3, 1.2, (c, r) => {
      for (const key of ['headU', 'headF', 'chestU', 'rumpU', 'haunch'] as const) {
        assert.ok(!before || Math.abs(r.pose[key] - before[key]) < 7, `${drag} ${c.mode} ${key}`);
      }
      assert.ok(!before || Math.abs(r.yaw - yaw) < 0.45, `${drag} 向き`);
      before = { ...r.pose };
      yaw = r.yaw;
    });
    assert.ok(cat.mode === 'sit' || cat.mode === 'walk', `${drag}: ${cat.mode}`);
    assert.equal(rig.wrench, null, `${drag}: レンチはしまう`);
  }
});

/** 4 本の足で立っている姿勢か。座らず、背中はほぼ水平で、頭は立った時より高くない */
const onFours = ({ pose: p }: Rig) => p.haunch < 0.15 && p.chestU - p.rumpU < 3 && p.headU < 38;

test('歯車では、レンチが軸と口をいつも結び、4 本足のまま、歯車と同じだけ体ごと回る', () => {
  for (const turns of [0.4, -0.7]) {
    let held = 0;
    let total = 0;
    let yaw: number | null = null;
    let shortest = 99;
    dragging('wrench', around(turns), 5, 0, (cat, r, part) => {
      const w = r.wrench;
      if (!w || w.fix < 1 || cat.t < 1.2) return;
      const axle = { x: (part!.x - cat.x) / UNIT, y: (part!.y - cat.y) / UNIT };
      const mouth = project(biteOf(r));
      const end = { x: w.x + Math.cos(w.turn) * w.grip, y: w.y + Math.sin(w.turn) * w.grip };
      assert.ok(Math.hypot(end.x - mouth.x, end.y - mouth.y) < 0.01, '口から離れない');
      assert.ok(Math.hypot(w.x - axle.x, w.y - axle.y) < 2, `軸から離れない ${Math.hypot(w.x - axle.x, w.y - axle.y).toFixed(2)}`);
      shortest = Math.min(shortest, w.grip);
      assert.ok(onFours(r), `立ち上がらない ${JSON.stringify(r.pose)}`);
      if (yaw !== null) total += r.yaw - yaw;
      yaw = r.yaw;
      held++;
    });
    assert.ok(held > 200);
    assert.ok(Math.abs(total / ((held - 1) * DT) / (Math.PI * 2) - turns) < 0.05, `体も 1 秒に ${turns} 回まわる: ${(total / (held * DT) / (Math.PI * 2)).toFixed(2)}`);
    assert.ok(shortest > WRENCH.hold - 9, `柄の長さがほぼ保たれる ${shortest.toFixed(1)}`);
  }
});

test('つまみを引っ張る時は、レンチが縁と口をいつも結び、4 本足のまま歩き、離すとしまう', () => {
  for (const v of [60, 250, 450]) {
    let held = 0;
    let off = 0;
    let walked = 0;
    const path = (t: number) => ({ x: 600, y: 450 + Math.sin((t * v) / 90) * 90 });
    const { rig } = dragging('pull', path, 3, 0.4, (cat, r) => {
      if (cat.mode !== 'drag' || cat.t < 0.6) return;
      const p = r.seen!;
      const w = r.wrench!;
      const mouth = project(biteOf(r));
      assert.equal(w.size, 1);
      assert.ok(Math.hypot(w.x + Math.cos(w.turn) * w.grip - mouth.x, w.y + Math.sin(w.turn) * w.grip - mouth.y) < 0.01, '口から離れない');
      assert.ok(onFours(r), `${v}: 立ち上がらない ${JSON.stringify(r.pose)}`);
      off = Math.max(off, Math.abs(Math.hypot(w.x - (p.x - cat.x) / UNIT, w.y - (p.y - cat.y) / UNIT) - WRENCH.rim));
      if ([true, false].some((hind) => [true, false].some((right) => foot(r, hind, right).u > 1))) walked++;
      held++;
    });
    assert.ok(held > 120 && off < 6, `${v}px/秒: 離れた幅 ${off.toFixed(2)}`);
    assert.ok(walked > held * 0.6, `足を運ぶ ${walked} / ${held}`);
    assert.equal(rig.wrench, null);
  }
});

test('つまみを引っ張る間は、つまみの方を向いたまま、足は引く向きへ後ろずさる', () => {
  for (const [name, path] of [
    ['下へ', (t: number) => ({ x: 600, y: 300 + t * 100 })],
    ['上へ', (t: number) => ({ x: 600, y: 700 - t * 100 })],
  ] as const) {
    let moving = 0;
    let backward = 0;
    let facing = 0;
    dragging('pull', path, 4, 0, (cat, r) => {
      if (cat.t < 1.5 || !r.tread) return;
      moving++;
      // 足が床の上を進む向き（画面の右と手前）が、体の向きと逆
      const { x, z } = r.tread;
      backward += x * Math.cos(r.yaw) + z * Math.sin(r.yaw) < 0 ? 1 : 0;
      // つまみのある側へ、体が向いている
      facing += Math.sign(Math.cos(r.yaw)) === Math.sign(r.seen!.x - cat.x) ? 1 : 0;
    });
    assert.ok(moving > 100 && backward > moving * 0.9 && facing > moving * 0.9, `${name}: 後ろずさり ${backward} / 向き ${facing} / ${moving}`);
  }
});

test('つまみを上端・下端まで引いても、猫は画面の中でレンチを口から離さず、つまみの縁に掛け続ける', () => {
  for (const [name, from, to] of [['上端', 500, 70], ['下端', 400, 890]] as const) {
    let held = 0;
    let off = 0;
    let lost = 0;
    const path = (t: number) => ({ x: 600, y: from + (to - from) * Math.min(1, t / 3) });
    dragging('pull', path, 4.5, 0, (cat, r) => {
      if (cat.mode !== 'drag' || cat.t < 0.8) return;
      const p = r.seen!;
      const w = r.wrench!;
      assert.ok(cat.y >= 60 && cat.y <= 900, `${name}: 画面の中 ${cat.y.toFixed(0)}`);
      assert.ok(cat.x >= 38 && cat.x <= 1440 - 38, `${name}: 画面の中 ${cat.x.toFixed(0)}`);
      held++;
      lost += w.fix < 1 ? 1 : 0;
      off = Math.max(off, Math.abs(Math.hypot(w.x - (p.x - cat.x) / UNIT, w.y - (p.y - cat.y) / UNIT) - WRENCH.rim));
    });
    assert.ok(held > 150 && lost === 0 && off < 6, `${name}: 離れた幅 ${off.toFixed(2)}、外れたコマ ${lost}`);
  }
});

test('引っ張って後ろずさる間も、軸のまわりを回る間も、着いている足は画面の上でほとんど滑らない', () => {
  const slip = (drag: Drag, path: (t: number) => Point) => {
    let last: { x: number; y: number; at: Point; u: number }[] = [];
    let [slid, gone] = [0, 0];
    dragging(drag, path, 4, 0, (cat, r) => {
      if (cat.t < 1.5) return;
      const now = [0, 1, 2, 3].map((i) => {
        const f = foot(r, i < 2, i % 2 === 0);
        const p = project(place(r, f.f, f.u, f.s));
        return { x: cat.x / UNIT + p.x, y: cat.y / UNIT + p.y, at: { x: cat.x / UNIT, y: cat.y / UNIT }, u: f.u };
      });
      now.forEach((n, i) => {
        const b = last[i];
        if (!b || n.u > 0 || b.u > 0) return;
        slid += Math.hypot(n.x - b.x, n.y - b.y);
        gone += Math.hypot(n.at.x - b.at.x, n.at.y - b.at.y);
      });
      last = now;
    });
    return slid / gone;
  };
  const up = (v: number) => (t: number) => ({ x: 600, y: 700 - t * v });
  const cases: [string, number, number][] = [
    ['上へ 40px/秒', slip('pull', up(40)), 0.2],
    ['上へ 110px/秒', slip('pull', up(110)), 0.2],
    ['下へ 80px/秒', slip('pull', (t) => ({ x: 600, y: 300 + t * 80 })), 0.2],
    ['時計回り 0.25 回/秒', slip('wrench', around(0.25)), 0.3],
    ['反時計回り 0.5 回/秒', slip('wrench', around(-0.5)), 0.35],
  ];
  for (const [name, got, most] of cases) assert.ok(got < most, `${name}: 進みに対する滑り ${got.toFixed(2)}`);
});

test('歯車を背中向きで離しても、手前を通って振り返り、ぐるぐる回り続けない', () => {
  for (const seconds of [2, 2.4, 2.8, 3.2, 3.6]) {
    const yaws: number[] = [];
    const { cat } = dragging('wrench', around(0.7), seconds, 1.2, (c, r) => c.mode !== 'drag' && yaws.push(r.yaw));
    assert.equal(cat.haul, null);
    let turned = 0;
    for (let i = 2; i < yaws.length; i++) turned += Math.abs(yaws[i] - yaws[i - 1]);
    assert.ok(turned < Math.PI * 1.4, `${seconds} 秒: ${turned.toFixed(1)} ラジアン`);
    assert.ok(yaws.slice(-10).every((y) => y > -0.4 && y < Math.PI + 0.4));
  }
});

test('毛糸玉は口元に付いて運ばれ、糸は短いまま後ろへなびき、離すと床に落ちて消える', () => {
  let carried = 0;
  let longest = 0;
  let trailing = 0;
  let landed = false;
  const { rig } = dragging('carry', (t) => ({ x: 300 + t * 260, y: 300 }), 2, 1.6, (cat, r) => {
    const yarn = r.yarn;
    if (!yarn) return;
    const [root, tip] = [yarn.thread[0], yarn.thread[KNOTS - 1]];
    longest = Math.max(longest, Math.hypot(root.x - tip.x, root.y - tip.y));
    if (cat.mode === 'drag' && cat.t > 0.6) {
      const mouth = project(mouthOf(r));
      assert.ok(Math.hypot(yarn.x - cat.x / UNIT - mouth.x, yarn.y - cat.y / UNIT - mouth.y) < 2, '口から離れない');
      carried++;
      if (tip.x < root.x - KNOT_GAP) trailing++;
    }
    if (cat.mode === 'sit' && Math.abs(yarn.y + BALL - 5 - cat.y / UNIT) < 0.5) landed = true;
  });
  assert.ok(carried > 60);
  assert.ok(trailing > carried * 0.9, `後ろへなびく: ${trailing} / ${carried}`);
  assert.ok(longest <= KNOT_GAP * (KNOTS - 1) + 0.01 && longest > KNOT_GAP * 4, `糸の長さ ${longest.toFixed(1)}`);
  assert.ok(landed, '床に落ちる');
  assert.equal(rig.yarn, null, '残らない');
});

test('経過時間が 0 のコマ（描画を再開した直後）があっても、毛糸玉と糸は壊れない', () => {
  const { cat, rig } = dragging('carry', (t) => ({ x: 300 + t * 200, y: 300 }), 1, 0, () => {});
  move(rig, cat, cue({ pointer: { x: 500, y: 300 } }), 0);
  move(rig, cat, cue({ pointer: { x: 500, y: 300 } }), DT);
  for (const k of [rig.yarn!, ...rig.yarn!.thread]) assert.ok([k.x, k.y, k.vx, k.vy].every(Number.isFinite), JSON.stringify(k));
});

test('毛糸玉は carry、レンチは push と wrench、お尻ふりは peek だけ。どれも前足で連続して打たない', () => {
  for (const drag of DRAGS) {
    const seen = { yarn: 0, wrench: 0, wiggle: 0, low: 99, mouth: 0 };
    dragging(drag, (t) => ({ x: 600 + Math.sin(t * 5) * 6, y: 300 + Math.cos(t * 5) * 6 }), 2.5, 0, (cat, r) => {
      if (r.yarn) seen.yarn++;
      if (r.wrench) seen.wrench++;
      assert.equal(punch(cat), null, `${drag}: 打たない`);
      assert.equal(cat.swats, 0);
      seen.wiggle = Math.max(seen.wiggle, r.wiggle);
      seen.low = Math.min(seen.low, r.pose.headU);
      seen.mouth = Math.max(seen.mouth, r.pose.mouth);
    });
    assert.equal(seen.yarn > 0, drag === 'carry', `${drag} 毛糸玉`);
    assert.equal(seen.wrench > 0, drag === 'pull' || drag === 'wrench', `${drag} レンチ`);
    assert.equal(seen.wiggle > 0.5, drag === 'peek', `${drag} お尻`);
    assert.equal(seen.mouth > 0.15, drag === 'watch', `${drag} 口元`);
    if (drag === 'peek') assert.ok(seen.low < 25, '身を低くする');
  }
});

test('天体模型を眺める間は、前足を置いて座ったまま、頭としっぽだけが動く。手が止まると目を細める', () => {
  const looks: number[] = [];
  const rolls: number[] = [];
  const tails: number[] = [];
  const { cat, rig } = dragging('watch', (t) => ({ x: 640 + Math.sin(t * 1.5) * 600, y: 300 }), 7, 0, (c, r) => {
    if (c.t < 2.5) return;
    for (const right of [true, false]) {
      const paw = foot(r, false, right);
      assert.ok(paw.u < 0.01, '前足は床に置いたまま');
    }
    assert.ok(r.pose.haunch > 0.95, '座っている');
    looks.push(r.look);
    rolls.push(r.pose.roll);
    tails.push(r.tail[7].a);
  });
  const span = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
  assert.ok(span(looks) > 0.3, `目で追う幅 ${span(looks).toFixed(2)}`);
  assert.ok(span(rolls) > 0.2, `首をかしげる幅 ${span(rolls).toFixed(2)}`);
  assert.ok(span(tails) > 0.2, `しっぽの揺れ ${span(tails).toFixed(2)}`);
  const part = partFor('watch', { x: 0, y: 0 });
  const s: Scene = { ...scene({ x: 600, y: 300 }), drag: 'watch', part };
  let still = cat;
  for (let t = 0; t < 2.6; t += DT) {
    still = advance(still, s, DT);
    move(rig, still, cue({ pointer: s.pointer, partner: part, part }), DT);
  }
  assert.ok(rig.pose.lids < 0.55 && rig.pose.lids > 0.3, `うっとり ${rig.pose.lids.toFixed(2)}`);
});

test('スプレーの音がする間は、耳をよく動かす', () => {
  const flicks = (noisy: boolean) => {
    const cat: Cat = { ...asleep(bed), mode: 'drag', drag: 'peek', inBed: false };
    const rig = createRig(cat);
    let count = 0;
    let was = 0;
    for (let t = 0; t < 6; t += DT) {
      move(rig, cat, cue({ noisy }), DT);
      if (rig.flick > was) count++;
      was = rig.flick;
    }
    return count;
  };
  assert.ok(flicks(true) >= flicks(false) * 3, `${flicks(true)} / ${flicks(false)}`);
});

test('手が止まると、ドラッグの仕草も休み、描かなくてよくなる', () => {
  for (const drag of DRAGS) {
    const cat0: Cat = { ...asleep(bed), mode: 'sit', inBed: false, x: 556, y: 346 };
    const rig = createRig(cat0);
    const s: Scene = { ...scene({ x: 600, y: 300 }), drag, part: partFor(drag, { x: 600, y: 300 }) };
    let cat = cat0;
    let busy = 0;
    for (let t = 0; t < 10; t += DT) {
      cat = advance(cat, s, DT);
      if (move(rig, cat, cue({ pointer: s.pointer, partner: partner(cat, s), part: s.part }), DT) && t > 7) busy++;
    }
    assert.ok(busy < 90, `${drag}: 7 秒より後に描く必要があったコマ ${busy} / 180`);
  }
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
