// 部品箱。見つけた寄り道の球が入り、スクロールの勢いで中身が揺れる。
import { detourById, detours } from '../lib/detours.ts';
import { isCalm, need, watchVisible } from './env.ts';
import { foundCount, foundList, log, on } from './garage.ts';
import { bell, buzz, clack } from './sound.ts';
import { run } from './ticker.ts';

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
}

/** 鋼球らしい塗り。箱の中でも、こぼれた時でも同じ見た目にする */
export function paintBall(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
  const shade = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  shade.addColorStop(0, 'rgb(255 255 255 / 0.85)');
  shade.addColorStop(0.35, 'rgb(255 255 255 / 0.12)');
  shade.addColorStop(0.75, 'rgb(10 14 20 / 0.1)');
  shade.addColorStop(1, 'rgb(10 14 20 / 0.45)');
  g.fillStyle = shade;
  g.fill();
}

export class BallBox {
  private readonly g: CanvasRenderingContext2D;
  private readonly w: number;
  private readonly h: number;
  private readonly r: number;
  private readonly balls: Ball[] = [];
  private readonly wall: { left: number; right: number; top: number; floor: number };
  visible = true;

  constructor(canvas: HTMLCanvasElement) {
    this.w = canvas.width;
    this.h = canvas.height;
    const k = Math.min(devicePixelRatio, 2);
    canvas.width = this.w * k;
    canvas.height = this.h * k;
    this.g = canvas.getContext('2d')!;
    this.g.scale(k, k);
    // 12 個入れても、縁からあふれない大きさ
    this.r = this.w * 0.088;
    this.wall = { left: this.w * 0.1, right: this.w * 0.9, top: this.h * 0.3, floor: this.h * 0.93 };
    new IntersectionObserver((e) => {
      this.visible = e[e.length - 1].isIntersecting;
      if (this.visible) run(this.step);
    }).observe(canvas);
    this.draw();
  }

  add(color: string, drop = true) {
    const { left, right, floor } = this.wall;
    const n = this.balls.length;
    const span = right - left - this.r * 2;
    this.balls.push({
      x: left + this.r + (drop ? span * (0.4 + Math.random() * 0.2) : (n * this.r * 2.05) % span),
      y: drop ? this.r : floor - this.r - Math.floor((n * this.r * 2.05) / span) * this.r * 1.8,
      vx: (Math.random() - 0.5) * 60,
      vy: drop ? 160 : 0,
      color,
    });
    run(this.step);
  }
  clear() {
    this.balls.length = 0;
    this.draw();
  }
  slosh(x: number, y: number) {
    if (isCalm() || !this.balls.length) return;
    for (const b of this.balls) {
      b.vx += x * (0.6 + Math.random() * 0.8);
      b.vy += y * (0.6 + Math.random() * 0.8);
    }
    run(this.step);
  }

  private readonly step = (dt: number): boolean => {
    if (!this.visible) return false;
    const { left, right, floor } = this.wall;
    const r = this.r;
    let energy = 0;
    const parts = Math.max(3, Math.ceil(dt * 120));
    for (let n = 0; n < parts; n++) {
      const h = dt / parts;
      for (const b of this.balls) {
        b.vy += 900 * h;
        b.x += b.vx * h;
        b.y += b.vy * h;
        if (b.x < left + r || b.x > right - r) {
          b.x = Math.min(Math.max(b.x, left + r), right - r);
          b.vx *= -0.45;
        }
        if (b.y > floor - r) {
          b.y = floor - r;
          b.vy = b.vy > 40 ? -b.vy * 0.35 : 0;
          b.vx *= 0.94;
        }
        // 縁より上へ飛び出しすぎないようにする
        if (b.y < r) {
          b.y = r;
          b.vy = Math.abs(b.vy) * 0.2;
        }
      }
      for (let i = 0; i < this.balls.length; i++)
        for (let j = i + 1; j < this.balls.length; j++) collide(this.balls[i], this.balls[j], r, r);
    }
    for (const b of this.balls) energy = Math.max(energy, Math.hypot(b.vx, b.vy));
    this.draw();
    return energy > 14;
  };

  private draw() {
    const { g, w, h } = this;
    const { left, right, top, floor } = this.wall;
    const edge = w * 0.045;
    g.clearRect(0, 0, w, h);
    g.lineJoin = 'round';
    g.fillStyle = '#343a41';
    g.beginPath();
    g.roundRect(left - edge, top, right - left + edge * 2, floor - top + edge, w * 0.05);
    g.fill();
    for (const b of this.balls) paintBall(g, b.x, b.y, this.r, b.color);
    // 手前の縁。ここに名前の Z を付ける
    g.strokeStyle = '#ffc420';
    g.lineWidth = edge;
    g.beginPath();
    g.moveTo(left - edge / 2, top);
    g.lineTo(left - edge / 2, floor + edge / 2);
    g.lineTo(right + edge / 2, floor + edge / 2);
    g.lineTo(right + edge / 2, top);
    g.stroke();
    if (this.balls.length) return;
    g.lineWidth = edge * 1.1;
    g.beginPath();
    const cx = w / 2;
    const cy = (top + floor) / 2;
    const s = w * 0.12;
    g.moveTo(cx - s, cy - s * 0.8);
    g.lineTo(cx + s, cy - s * 0.8);
    g.lineTo(cx - s, cy + s * 0.8);
    g.lineTo(cx + s, cy + s * 0.8);
    g.stroke();
  }
}

export function collide(a: { x: number; y: number; vx: number; vy: number }, b: typeof a, ra: number, rb: number, keep = 0.75) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1;
  const over = ra + rb - d;
  if (over <= 0) return;
  const nx = dx / d;
  const ny = dy / d;
  a.x -= (nx * over) / 2;
  a.y -= (ny * over) / 2;
  b.x += (nx * over) / 2;
  b.y += (ny * over) / 2;
  const v = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (v >= 0) return;
  a.vx += v * keep * nx;
  a.vy += v * keep * ny;
  b.vx -= v * keep * nx;
  b.vy -= v * keep * ny;
}

export function setupBoxes() {
  const parts = need<HTMLElement>(document, '[data-parts]');
  const count = need<HTMLElement>(parts, '[data-count]');
  const toast = need<HTMLElement>(document, '[data-toast]');
  const big = need<HTMLElement>(document, '[data-spill]');
  const small = new BallBox(need<HTMLCanvasElement>(parts, 'canvas'));
  const large = new BallBox(need<HTMLCanvasElement>(big, 'canvas'));
  const boxes = [small, large];

  const fill = () => {
    for (const b of boxes) {
      b.clear();
      for (const d of foundList()) b.add(d.color, false);
    }
    count.textContent = String(foundCount());
    document.documentElement.toggleAttribute('data-gold', foundCount() === detours.length);
  };
  fill();

  let hide = 0;
  /** 読み上げには毎回伝える。画面に出すのは全部そろった時だけで、操作部や見本に重ねない */
  const say = (text: string, visible = false) => {
    toast.textContent = text;
    clearTimeout(hide);
    // 読み上げだけの通知が、前の「全部そろった」表示を引き継いで残らないようにする
    if (!visible) return void delete toast.dataset.on;
    toast.dataset.on = '';
    hide = window.setTimeout(() => delete toast.dataset.on, 4200);
  };

  // 隅の箱が押す所に重なる間は、箱の方がしまう
  const touching = new Set<Element>();
  let shy: IntersectionObserver | null = null;
  const dodge = () => {
    shy?.disconnect();
    touching.clear();
    parts.toggleAttribute('data-shy', false);
    if (!parts.offsetWidth) return;
    // 部品数の札は箱の上へはみ出すことがあるので、箱と札を合わせた四角を守る
    const tag = need<HTMLElement>(parts, '.parts__count');
    const l = parts.offsetLeft + Math.min(0, tag.offsetLeft);
    const t = parts.offsetTop + Math.min(0, tag.offsetTop);
    const w = parts.offsetLeft + Math.max(parts.offsetWidth, tag.offsetLeft + tag.offsetWidth) - l;
    const h = parts.offsetTop + Math.max(parts.offsetHeight, tag.offsetTop + tag.offsetHeight) - t;
    // 監視する範囲を、その四角だけに切り詰める
    const margin = `${-t}px ${-(innerWidth - l - w)}px ${-(innerHeight - t - h)}px ${-l}px`;
    shy = new IntersectionObserver(
      (entries) => {
        for (const e of entries) e.isIntersecting ? touching.add(e.target) : touching.delete(e.target);
        parts.toggleAttribute('data-shy', touching.size > 0);
      },
      { rootMargin: margin },
    );
    for (const el of document.querySelectorAll('main button:not([hidden]), main .button, main input:not(.sr), main summary')) shy.observe(el);
    // 狭い画面の記事では、本文を読む間は箱をしまう。文字が箱の下に入らないようにするため
    if (document.body.classList.contains('is-article') && matchMedia('(max-width: 760px)').matches) {
      for (const el of document.querySelectorAll('main :is(p, li, td, th, pre, figcaption, h2, h3, blockquote)')) shy.observe(el);
    }
  };
  let resizing = 0;
  addEventListener('resize', () => {
    clearTimeout(resizing);
    resizing = window.setTimeout(dodge, 200);
  });
  dodge();

  // 読み始めるか、寄り道を見つけるまでは出さない。最初の画面の操作に重ねないため
  const peek = () => parts.toggleAttribute('data-idle', foundCount() === 0 && scrollY < 40);
  addEventListener('scroll', peek, { passive: true });
  peek();
  // 本物の箱が見えている間は、隅の箱をしまう
  const landed = watchVisible(big, (v) => parts.toggleAttribute('data-docked', v));

  on('found', ({ id, from }) => {
    peek();
    const d = detourById(id)!;
    const n = foundCount();
    const all = n === detours.length;
    say(all ? `寄り道 ${n} / ${detours.length}。全部見つけたので、球が金色になりました。` : `寄り道 ${n} / ${detours.length}：${d.done}`, all);
    const gen = generation;
    const drop = () => {
      // 飛んでいる間に記録が消えたり書き換わったりしたら、古い数は入れない
      if (gen !== generation) return;
      count.textContent = String(n);
      for (const b of boxes) b.add(d.color);
      bell(880 + n * 40, 0.2);
      buzz(18);
      parts.animate([{ scale: 1 }, { scale: 1.18 }, { scale: 1 }], { duration: isCalm() ? 0 : 260, easing: 'ease-out' });
      if (n === detours.length) {
        document.documentElement.dataset.gold = '';
        log('寄り道を全部見つけた');
      }
    };
    if (isCalm() || document.hidden) return drop();
    fly(from, landed.visible ? big : parts, d.color, drop);
  });

  let last = scrollY;
  addEventListener(
    'scroll',
    () => {
      const d = scrollY - last;
      last = scrollY;
      const force = Math.max(-160, Math.min(160, d * 4));
      small.slosh(force * 0.25, -Math.abs(force) * 0.7);
    },
    { passive: true },
  );
  big.addEventListener('zrg:arrive', () => {
    large.slosh(60, -260);
    big.animate([{ translate: '0 0' }, { translate: '0 10px' }, { translate: '0 0' }], { duration: 260, easing: 'ease-out' });
  });
  big.addEventListener('pointerenter', () => {
    large.slosh(120, -90);
    clack(0.15, 2400);
  });
  document.addEventListener('zrg:refill', () => {
    generation++;
    fill();
    // 記録が作り直されたら、達成の通知（タイマー・表示・文）と、隅の箱の「まだ出さない」条件も作り直す
    clearTimeout(hide);
    delete toast.dataset.on;
    toast.textContent = '';
    peek();
  });
}

/** 記録を作り直すたびに増える。飛んでいる最中の球の、古い完了処理を無効にする */
let generation = 0;

/** 見つけた場所から、弧を描いて箱へ飛ばす */
function fly(from: { x: number; y: number }, to: HTMLElement, color: string, done: () => void) {
  const canvas = document.createElement('canvas');
  const size = 34;
  canvas.className = 'flying';
  canvas.width = canvas.height = size * 2;
  const g = canvas.getContext('2d')!;
  g.scale(2, 2);
  paintBall(g, size / 2, size / 2, size / 2 - 1, color);
  document.body.append(canvas);
  // 隅の箱は、飛び出してくる途中でも、着いた後の位置を目指す
  const fixed = getComputedStyle(to).position === 'fixed';
  const box = fixed ? new DOMRect(to.offsetLeft, to.offsetTop, to.offsetWidth, to.offsetHeight) : to.getBoundingClientRect();
  const x1 = box.left + box.width / 2 - size / 2;
  const y1 = box.top + box.height * 0.2;
  const x0 = Math.min(Math.max(from.x, 20), innerWidth - 20) - size / 2;
  const y0 = Math.min(Math.max(from.y, 70), innerHeight - 20) - size / 2;
  // 山なりにするため、縦と横を別の速さで動かす
  const peak = Math.min(y0, y1) - 110;
  const duration = 780;
  const frames: Keyframe[] = Array.from({ length: 21 }, (_, i) => {
    const t = i / 20;
    const y = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * (peak * 2 - (y0 + y1) / 2) + t ** 2 * y1;
    return { transform: `translate(${x0 + (x1 - x0) * t}px, ${y}px) scale(${1 + Math.sin(t * Math.PI) * 0.35})` };
  });
  canvas.animate(frames, { duration, easing: 'linear' }).finished.finally(() => {
    canvas.remove();
    done();
  });
}
