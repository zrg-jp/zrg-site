// 隠し仕掛け。部品箱の中身と、底にたまった鋼球をぶちまける。見出しやボタンに当たって跳ねる。
import { collide, paintBall } from './box.ts';
import { emit, foundList } from './garage.ts';
import { clack } from './sound.ts';

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
}

const STEEL = '#c3cbd1';
let running = false;

export function spill() {
  if (running) return;
  running = true;
  const canvas = document.createElement('canvas');
  canvas.className = 'spill';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  const g = canvas.getContext('2d')!;
  const w = innerWidth;
  const h = innerHeight;
  const k = Math.min(devicePixelRatio, 2);
  canvas.width = w * k;
  canvas.height = h * k;
  g.scale(k, k);

  const balls: Ball[] = [];
  const mine = foundList().map((d) => d.color);
  const total = w < 600 ? 45 : 90;
  const begin = performance.now();
  let last = begin;
  let shaken = 0;

  const frame = (now: number) => {
    const age = (now - begin) / 1000;
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    while (balls.length < total && balls.length < age * 45) {
      // 見つけた寄り道の球は、ひと回り大きい
      const color = balls.length % 3 === 0 ? mine[balls.length / 3] : undefined;
      balls.push({
        x: w * (0.3 + Math.random() * 0.4),
        y: -20,
        vx: (Math.random() - 0.5) * 500,
        vy: 100,
        r: color ? 17 : 7 + Math.random() * 6,
        color: color ?? STEEL,
      });
    }
    // スクロール中でも合うように、当たる相手の位置は毎回測る
    const walls = [...document.querySelectorAll('.letters__word, .button, .phone, .btw__window, .report__sheet, .orrery__view')]
      .map((el) => el.getBoundingClientRect())
      // 上端が見えていない相手に載ると、玉が画面の外にたまってしまう
      .filter((b) => b.top > 70 && b.top < h && b.width);
    for (const b of balls) {
      for (let n = 0; n < 2; n++) {
        b.vy += (1700 * dt) / 2;
        b.x += (b.vx * dt) / 2;
        b.y += (b.vy * dt) / 2;
        for (const box of walls) {
          const nx = Math.max(box.left, Math.min(b.x, box.right));
          const ny = Math.max(box.top, Math.min(b.y, box.bottom));
          const hit = bounce(b, b.x - nx, b.y - ny, b.r, 0.45);
          if (hit > 480 && now - shaken > 90) {
            shaken = now;
            clack(0.12);
            emit('knock', { x: b.x, y: b.y, power: 170 });
          }
        }
        // 少しのあいだ床にたまり、その後は抜け落ちる
        if (age < 5.5 && b.y > h - b.r) {
          b.y = h - b.r;
          b.vy *= -0.4;
          b.vx *= 0.99;
        }
        if (b.x < b.r || b.x > w - b.r) {
          b.x = Math.max(b.r, Math.min(w - b.r, b.x));
          b.vx *= -0.6;
        }
      }
    }
    for (let i = 0; i < balls.length; i++)
      for (let j = i + 1; j < balls.length; j++) collide(balls[i], balls[j], balls[i].r, balls[j].r);
    g.clearRect(0, 0, w, h);
    for (const b of balls) paintBall(g, b.x, b.y, b.r, b.color);
    if (age < 9 && (age < 5.5 || balls.some((b) => b.y < h + 40))) requestAnimationFrame(frame);
    else {
      canvas.remove();
      running = false;
    }
  };
  requestAnimationFrame(frame);
}

/** 当たった強さを返す */
function bounce(b: Ball, dx: number, dy: number, r: number, keep: number): number {
  const d = Math.hypot(dx, dy);
  if (d >= r || d === 0) return 0;
  const nx = dx / d;
  const ny = dy / d;
  b.x += nx * (r - d);
  b.y += ny * (r - d);
  const v = b.vx * nx + b.vy * ny;
  if (v >= 0) return 0;
  b.vx -= (1 + keep) * v * nx;
  b.vy -= (1 + keep) * v * ny;
  return -v;
}
