// 記事の一覧。記事ごとに違う形のレールを、触れた時に球が転がる。動きはレースと同じ計算で作る。
import { trackFromText } from '../lib/curve.ts';
import { END_Y, RATE, simulate, START_Y, WIDTH, type Run } from '../lib/track.ts';
import { isCalm, need } from './env.ts';
import { on } from './garage.ts';
import { clack, pluck } from './sound.ts';
import { run } from './ticker.ts';

const plays: (() => void)[] = [];
for (const card of document.querySelectorAll<HTMLElement>('[data-note]')) {
  const ball = need<SVGCircleElement>(card, '[data-note-ball]');
  const id = card.dataset.note!;
  let result: Run | null = null;
  let time = -1;
  const place = (x: number, y: number) => {
    ball.setAttribute('cx', ((x / WIDTH) * 240).toFixed(1));
    ball.setAttribute('cy', (((START_Y - y) / (START_Y - END_Y)) * 88 - 13).toFixed(1));
  };
  const step = (dt: number) => {
    time += dt;
    const i = Math.min(Math.floor(time * RATE), result!.frameCount - 1) * 3;
    place(result!.frames[i], result!.frames[i + 1]);
    if (time < (result!.time ?? 2.5)) return true;
    pluck(660, 0.15);
    time = -1;
    return false;
  };
  const play = () => {
    // 転がっている途中で触れ直しても、最初からやり直さない
    if (isCalm() || time >= 0) return;
    result ??= simulate(trackFromText(id));
    time = 0;
    clack(0.2);
    run(step);
  };
  plays.push(play);
  card.addEventListener('pointerenter', play);
  card.addEventListener('focusin', play);
}
// 球が届いたら、上の記事から順に転がす
on('lit', (zone) => {
  if (zone.id === 'notes') plays.forEach((play, i) => setTimeout(play, 300 + i * 260));
});
