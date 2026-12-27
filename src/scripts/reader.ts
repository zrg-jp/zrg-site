// 記事の読み進みを、その記事だけのレールで見せる。章の留め具を球が通ると鳴る。
import { edgePoints, pitch, toPath, trackFromText } from '../lib/curve.ts';
import { readingLine } from '../lib/route.ts';
import { isCalm, need } from './env.ts';
import { find, isFound, log } from './garage.ts';
import { clack, pluck } from './sound.ts';
import { pull, run, type Spring } from './ticker.ts';

const root = need<HTMLElement>(document, '[data-reader]');
const article = need<HTMLElement>(document, '[data-article]');
const toc = document.querySelector<HTMLElement>('[data-reader-toc]');
const ball = need<HTMLElement>(root, '[data-reader-ball]');
const paint = need<SVGElement>(root, '[data-paint]');
const track = trackFromText(root.dataset.reader!);
const stops = [...root.querySelectorAll<HTMLAnchorElement>('a')].map((link) => ({
  link,
  title: document.getElementById(decodeURIComponent(link.hash.slice(1)))!,
  at: 0,
}));

let points = edgePoints(track, 'right', 0.03, 120);
let top = 0;
let length = 1;
let width = 1;
const spot: Spring = { value: 0, speed: 0 };
const FINISH = 0.985;
let finished = false;

const place = (t: number) => {
  const f = Math.min(Math.max(t, 0), 1) * (points.length - 1);
  const i = Math.min(Math.floor(f), points.length - 2);
  const mix = (k: 'x' | 'y') => points[i][k] + (points[i + 1][k] - points[i][k]) * (f - i);
  return { x: mix('x') * width, y: mix('y') * root.offsetHeight };
};

/** レールの上で、横位置 x（px）にあたる高さ */
function railAt(x: number) {
  const f = x / width;
  const i = Math.max(0, points.findIndex((p) => p.x >= f));
  const a = points[Math.max(0, i - 1)];
  const b = points[i];
  const k = b.x === a.x ? 0 : Math.min(1, Math.max(0, (f - a.x) / (b.x - a.x)));
  return (a.y + (b.y - a.y) * k) * root.offsetHeight;
}

/** 隣の留め具との中心間隔の下限。指で押し分けられる大きさ */
const GAP = 44;

function measure() {
  width = root.offsetWidth;
  points = edgePoints(track, 'right', 22 / width, 120);
  for (const path of root.querySelectorAll('[data-rail]')) path.setAttribute('d', toPath(points, 1000, 100));
  const box = article.getBoundingClientRect();
  top = box.top + scrollY;
  length = box.height;
  for (const s of stops) s.at = (s.title.getBoundingClientRect().top + scrollY - top) / length;
  // 球は実際の位置を通る。留め具だけ、隣と GAP 以上離して並べる
  const xs = stops.map((s) => place(s.at).x);
  const min = 22;
  const max = width - 22;
  for (let i = 0; i < xs.length; i++) xs[i] = Math.max(xs[i], i ? xs[i - 1] + GAP : min);
  for (let i = xs.length - 1; i >= 0; i--) xs[i] = Math.min(xs[i], i < xs.length - 1 ? xs[i + 1] - GAP : max);
  // 並べきれない記事は、章名を選べる目次に切り替える
  const crowded = xs.length > 0 && xs[0] < min - 0.5;
  root.toggleAttribute('data-crowded', crowded);
  if (toc) toc.hidden = !crowded;
  stops.forEach((s, i) => (s.link.style.translate = `${xs[i].toFixed(1)}px ${railAt(xs[i]).toFixed(1)}px`));
  run(step);
}

const goal = () => {
  const page = document.documentElement.scrollHeight;
  // フッターが見え始めたら、記事は読み終わり
  const line = readingLine(scrollY, innerHeight, Math.min(page, top + length + innerHeight * 0.2));
  return Math.min(Math.max((line - top) / length, 0), 1);
};

function step(dt: number): boolean {
  const before = spot.value;
  const to = goal();
  let moving = false;
  if (isCalm()) spot.value = to;
  else moving = pull(spot, to, dt, 70, 15, 0.0004);
  const now = Math.min(Math.max(spot.value, 0), 1);
  const p = place(now);
  ball.style.translate = `${p.x.toFixed(1)}px ${(p.y - 14).toFixed(1)}px`;
  paint.style.clipPath = `inset(-20% ${(100 - (p.x / width) * 100).toFixed(2)}% -20% 0)`;
  for (const s of stops) {
    s.link.toggleAttribute('data-past', now >= s.at);
    if (before < s.at && now >= s.at && scrollY > 20) pluck(pitch(1.4 - s.at), 0.2);
  }
  // 別タブで記録を消したときも、末尾に留まるだけでは再登録しない。
  if (before <= FINISH && now > FINISH && (!finished || !isFound('note'))) {
    finished = true;
    clack(0.4);
    const box = ball.getBoundingClientRect();
    find('note', { x: box.left + 13, y: box.top + 13 });
    log('記事を最後まで読んだ');
  }
  return moving;
}

addEventListener('scroll', () => run(step), { passive: true });
new ResizeObserver(measure).observe(article);
addEventListener('resize', measure);
measure();
