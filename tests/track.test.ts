import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as T from '../src/lib/track.ts';

const time = (knobs: readonly number[]) => T.simulate(T.trackFromKnobs(knobs)).time;

test('直線の到着時刻が、等加速度運動の式と合う', () => {
  const length = Math.hypot(T.WIDTH, T.START_Y - T.END_Y);
  const sin = (T.START_Y - T.END_Y) / length;
  const cos = T.WIDTH / length;
  const a = (5 / 7) * 9.80665 * (sin - 0.003 * cos);
  assert.ok(Math.abs(time(T.presets.straight)! - Math.sqrt((2 * length) / a)) < 0.002);
});

test('道のりが 3 割近く長いジグザグが、直線より先に着く', () => {
  const zigzag = T.trackFromKnobs(T.presets.zigzag);
  assert.ok(T.detour(zigzag) > 1.25);
  assert.ok(T.simulate(zigzag).time! < time(T.presets.straight)! - 0.1);
});

test('ADR-20261223-0447 の表の値', () => {
  const expected = { straight: 1.634, zigzag: 1.463, cycloid: 1.204 };
  for (const [name, value] of Object.entries(expected)) {
    assert.ok(Math.abs(time(T.presets[name as T.PresetName])! - value) < 0.001, name);
  }
  assert.ok(Math.abs(T.simulate(T.cycloidTrack()).time! - 1.196) < 0.001);
});

test('どのつまみの組み合わせも、サイクロイドより早くは着かない', () => {
  const limit = T.simulate(T.cycloidTrack()).time!;
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 300; i++) {
    const t = time(T.KNOB_X.map(() => T.MIN_Y + random() * (T.MAX_Y - T.MIN_Y)));
    if (t !== null) assert.ok(t > limit);
  }
});

test('出発点より高い山は越えられない', () => {
  assert.equal(time([1.2, T.MAX_Y, 0.8, 0.5]), null);
  assert.equal(time([0.4, 0.2, T.MAX_Y, 0.4]), null);
});

test('曲線がつまみを通り、つまみの間で範囲の外へ膨らまない', () => {
  const knobs = [T.MIN_Y, T.MAX_Y, T.MIN_Y, T.MAX_Y];
  const track = T.trackFromKnobs(knobs);
  T.KNOB_X.forEach((x, i) => assert.ok(Math.abs(T.heightAt(track, x) - knobs[i]) < 0.01));
  assert.ok(Math.min(...track.heights) >= T.MIN_Y - 1e-9);
  assert.ok(Math.max(...track.heights) <= T.MAX_Y + 1e-9);
});

test('締める: 全候補がゴールに届かない形では、何も動かさず pick が null（NaN にならない）', () => {
  const stuck = [T.MAX_Y, T.MAX_Y, 0.3, 0.62];
  const r = T.tighten(stuck);
  assert.equal(r.now, Infinity);
  assert.equal(r.pick, null);
});

test('締める: 届かない形でも、1 か所で届くようになるなら、その調整を選ぶ', () => {
  const r = T.tighten([T.MAX_Y, 0.98, 0.3, 0.62]);
  assert.equal(r.now, Infinity);
  assert.ok(r.pick && Number.isFinite(r.pick.time));
});

test('締める: 選んだ調整は、必ず今より早く、動かす量は 0 でない', () => {
  for (const name of ['zigzag', 'dive', 'straight'] as const) {
    const r = T.tighten(T.presets[name]);
    if (r.pick) {
      assert.ok(r.pick.time < r.now && r.pick.d !== 0, name);
      assert.ok(!Number.isNaN(r.now - r.pick.time));
    }
  }
});
