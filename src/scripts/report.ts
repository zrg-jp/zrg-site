// 作業日報。レールの形、読んだ道のり、寄り道を 1 枚にまとめ、PNG でも保存できる。
import { sag, toPath } from '../lib/curve.ts';
import { detours } from '../lib/detours.ts';
import { cycloidTrack, simulate, type Track } from '../lib/track.ts';
import { need, recall, watchVisible } from './env.ts';
import { forget, foundCount, isFound, log, name, on, shape } from './garage.ts';
import { paintBall } from './box.ts';
import { clack } from './sound.ts';

const root = need<HTMLElement>(document, '[data-report]');
const part = (key: string) => need<SVGPathElement>(root, `[data-r="${key}"]`);
const line = (key: string) => need<HTMLElement>(root, `[data-r-text="${key}"]`);
const duty = need<HTMLElement>(root, '[data-duty]');
const today = need<HTMLTimeElement>(root, '[data-today]');
const count = need<HTMLElement>(root, '[data-r-count]');

const now = new Date();
const two = (n: number) => String(n).padStart(2, '0');
const day = `${now.getFullYear()}.${two(now.getMonth() + 1)}.${two(now.getDate())}`;
today.dateTime = day.replaceAll('.', '-');
today.textContent = day;

const curve = (track: Track, w: number, h: number) =>
  toPath(
    Array.from({ length: 61 }, (_, i) => ({ x: i / 60, y: sag(track, i / 60) })),
    w,
    h,
  );
const fastest = simulate(cycloidTrack()).time!;

function railText() {
  const time = simulate(shape.track).time;
  const best = Number(recall('best')) || null;
  const head =
    time === null
      ? `直線の ${shape.detour.toFixed(2)} 倍の道のりでゴールに届かない形です`
      : `直線の ${shape.detour.toFixed(2)} 倍の道のりを ${time.toFixed(2)} 秒で走ります`;
  const record = best ? `自己ベスト ${best.toFixed(3)} 秒 ／ 理論上の最速 ${fastest.toFixed(3)} 秒` : '';
  return { head, record };
}
function drawRail() {
  part('mine').setAttribute('d', curve(shape.soft, 300, 110));
}
function writeRail() {
  const t = railText();
  line('rail').textContent = t.record ? `${t.head}（${t.record}）` : t.head;
}

// --- 読んだ道のり。方向が変わった所だけを頂点として残すので、長くいても点が増えすぎない ---
const turns = [scrollY];
let walked = 0;
let last = scrollY;
const walkPoints = (w: number, h: number) => {
  const points = [...turns, last].slice(-80);
  // 幅が広がってページが短くなっても、以前の折り返しまで描く。
  const max = Math.max(1, document.documentElement.scrollHeight - innerHeight, ...points);
  const steps = points.map((y, i) => (i ? Math.abs(y - points[i - 1]) : 0));
  const total = steps.reduce((a, b) => a + b, 0) || 1;
  let x = 0;
  return points.map((y, i) => {
    x += steps[i] / total;
    return { x: (10 + x * (w - 20)) / w, y: (10 + (y / max) * (h - 20)) / h };
  });
};
function walkText() {
  const net = Math.abs(last - turns[0]);
  if (net < 200) return 'このページを上へ下へと読んだ道のりを線にしています';
  const rate = walked / net;
  const far = Math.round(walked).toLocaleString('ja');
  return rate < 1.02
    ? `ここまで ${far} px まっすぐ下りてきました（寄り道率 1.00）`
    : `ここまで ${far} px（まっすぐ来た場合の ${rate.toFixed(2)} 倍寄り道しています）`;
}
function drawWalk() {
  const at = walkPoints(600, 260);
  part('walk').setAttribute('d', toPath(at, 600, 260));
  part('direct').setAttribute('d', toPath([at[0], at[at.length - 1]], 600, 260));
  line('walk').textContent = walkText();
}

function fill() {
  duty.textContent = name.own || '通りすがりの人';
  count.textContent = String(foundCount());
  for (const li of root.querySelectorAll<HTMLElement>('[data-detour]')) {
    const d = detours.find((x) => x.id === li.dataset.detour)!;
    const done = isFound(d.id);
    li.toggleAttribute('data-found', done);
    li.style.setProperty('--ball', d.color);
    need<HTMLElement>(li, '[data-todo]').hidden = done;
    need<HTMLElement>(li, '[data-done]').hidden = !done;
  }
}

const seen = watchVisible(root, (v) => {
  if (!v) return;
  fill();
  drawRail();
  writeRail();
  drawWalk();
});
addEventListener(
  'scroll',
  () => {
    const d = scrollY - last;
    if (!d) return;
    walked += Math.abs(d);
    const before = turns[turns.length - 1];
    if (Math.sign(d) !== Math.sign(last - before) && Math.abs(last - before) > 60) turns.push(last);
    last = scrollY;
    if (seen.visible) requestAnimationFrame(drawWalk);
  },
  { passive: true },
);
on('soft', () => seen.visible && drawRail());
on('shape', () => seen.visible && writeRail());
on('found', fill);
on('name', fill);
// 戻る操作での復元・別のタブ・削除のあとにも、数と一覧を最新にする
document.addEventListener('zrg:refill', fill);
fill();

need(root, '[data-report-clear]').addEventListener('click', () => {
  forget();
  log('寄り道の記録を消した');
  clack(0.5);
});

// --- PNG ---
need(root, '[data-report-save]').addEventListener('click', async () => {
  const { save } = await import('./ruler.ts');
  save(await sheet(), `zrg-report-${day.replaceAll('.', '')}.png`);
});

async function sheet(): Promise<HTMLCanvasElement> {
  const W = 1200;
  const H = 630;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  const display = "'WDXL Lubrifont JP N', 'IBM Plex Sans JP', sans-serif";
  const body = "'IBM Plex Sans JP', sans-serif";
  const words = `作業日報当番${name.own}`;
  await Promise.all([document.fonts.load(`400 40px ${display}`, words), document.fonts.load(`600 24px ${body}`, words)]);
  const text = (s: string, x: number, y: number, size: number, font = body, weight = 400, color = '#16181b') => {
    c.font = `${weight} ${size}px ${font}`;
    c.fillStyle = color;
    c.fillText(s, x, y);
  };
  c.fillStyle = '#ffc420';
  c.fillRect(0, 0, W, H);
  c.fillStyle = 'rgb(138 106 80 / 0.55)';
  for (let y = 24; y < H; y += 48)
    for (let x = 24; x < W; x += 48) {
      c.beginPath();
      c.arc(x, y, 2.4, 0, 7);
      c.fill();
    }
  c.fillStyle = 'rgb(10 14 20 / 0.22)';
  c.fillRect(52, 54, W - 88, H - 88);
  c.fillStyle = '#fbfcfc';
  c.fillRect(40, 40, W - 88, H - 88);
  text('作業日報', 80, 130, 76, display);
  text(`${day}　当番　${name.own || '通りすがりの人'}`, 400, 122, 24, body, 600);
  text('Zigzag Runtime Garage　zrg.jp', 80, 548, 24, display);

  const draw = (d: string, x: number, y: number, color: string, width: number) => {
    c.save();
    c.translate(x, y);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineJoin = c.lineCap = 'round';
    c.stroke(new Path2D(d));
    c.restore();
  };
  draw('M0 0L480 170', 90, 190, '#b9c0c5', 6);
  draw(curve(shape.track, 480, 170), 90, 190, '#1f45d8', 14);
  const t = railText();
  text(t.head, 80, 452, 20, body, 600);
  text(t.record, 80, 484, 20);

  draw(toPath(walkPoints(500, 190), 500, 190), 620, 186, '#e23b22', 7);
  const net = Math.abs(last - turns[0]);
  text(`読んだ道のり ${Math.round(walked).toLocaleString('ja')} px${net < 200 ? '' : `（寄り道率 ${(walked / net).toFixed(2)}）`}`, 620, 412, 20, body, 600);
  detours.forEach((d, i) => {
    const x = 636 + (i % 12) * 41;
    if (isFound(d.id)) paintBall(c, x, 456, 16, d.color);
    else {
      c.strokeStyle = '#b9c0c5';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(x, 456, 15, 0, 7);
      c.stroke();
    }
  });
  text(`見つけた寄り道　${foundCount()} / ${detours.length}`, 620, 512, 24, body, 600);
  return canvas;
}
