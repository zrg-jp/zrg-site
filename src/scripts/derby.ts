// 記事の中のレース。表の 5 本を、同じ計算で同時に転がす。
import { cycloidTrack, END_Y, presets, RATE, simulate, trackFromKnobs, WIDTH } from '../lib/track.ts';
import { isCalm, need } from './env.ts';
import { log } from './garage.ts';
import { px, py } from './race/svg-view.ts';
import { clack, pluck } from './sound.ts';
import { run } from './ticker.ts';

const root = need<HTMLElement>(document, '[data-derby]');
const balls = [...root.querySelectorAll<SVGCircleElement>('[data-runner]')];
const rows = [...root.querySelectorAll<HTMLTableRowElement>('tbody tr')];
const runs = [presets.straight, presets.zigzag, presets.dive, presets.cycloid].map((k) => simulate(trackFromKnobs(k)));
runs.push(simulate(cycloidTrack()));

let begin = 0;
const place = (i: number, t: number) => {
  const { frames, frameCount, time } = runs[i];
  const k = Math.min(Math.floor(t * RATE), frameCount - 1) * 3;
  const done = t >= time!;
  balls[i].setAttribute('cx', String(px(done ? WIDTH : frames[k])));
  balls[i].setAttribute('cy', String(py(done ? END_Y : frames[k + 1]) - 8));
  if (done && !('done' in rows[i].dataset)) {
    rows[i].dataset.done = '';
    pluck(523 + i * 90, 0.2);
  }
  return done;
};
const step = () => {
  const now = performance.now();
  begin ||= now;
  // 差が見えるよう、実際の半分の速さで見せる
  const t = (now - begin) / 2000;
  return runs.map((_, i) => place(i, t)).includes(false);
};
need(root, '[data-derby-go]').addEventListener('click', () => {
  for (const r of rows) delete r.dataset.done;
  log('記事の中で、5 本のレールを同時に転がした');
  if (isCalm()) {
    runs.forEach((_, i) => place(i, 9));
    return;
  }
  clack();
  begin = 0;
  run(step);
});
