// ADR-20261223-1216
// 見出しの文字。レールの形に沿って上下し、触れたり衝撃を受けたりすると揺れて戻る。
import { bow } from '../lib/curve.ts';
import { letters as split } from '../lib/phrase.ts';
import { isCalm, isFine } from './env.ts';
import { on, shape } from './garage.ts';
import { pull, run, type Spring } from './ticker.ts';

interface Letter {
  el: HTMLElement;
  /** 見出しの左端からの位置と、見出しの中での割合 */
  x: number;
  y: number;
  t: number;
  lift: Spring;
  turn: Spring;
  /** 跳ねるまでの待ち時間（秒） */
  wait: number;
  kick: number;
}
interface Heading {
  el: HTMLElement;
  amp: number;
  size: number;
  items: Letter[];
  visible: boolean;
}

const headings: Heading[] = [];

export function setupLetters() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-letters]')) {
    const h: Heading = {
      el,
      amp: Number(el.dataset.letters),
      size: 16,
      visible: false,
      items: [...el.querySelectorAll<HTMLElement>('i')].map((i) => ({
        el: i,
        x: 0,
        y: 0,
        t: 0,
        lift: { value: 0, speed: 0 },
        turn: { value: 0, speed: 0 },
        wait: 0,
        kick: 0,
      })),
    };
    headings.push(h);
    new IntersectionObserver((entries) => {
      h.visible = entries[entries.length - 1].isIntersecting;
      if (h.visible) run(step);
    }, { rootMargin: '80px' }).observe(el);
    new ResizeObserver(() => {
      measure(h);
      run(step);
    }).observe(el);
    measure(h);
    if (el.dataset.straight) swapWhenStraight(h, el.dataset.straight.split('\n'));
    if (isFine()) nudgeByPointer(h);
  }
  on('soft', () => run(step));
  on('knock', ({ x, y, power }) => {
    if (isCalm()) return;
    for (const h of headings) {
      if (!h.visible) continue;
      const box = h.el.getBoundingClientRect();
      for (const l of h.items) {
        const d = Math.hypot(box.left + l.x - x, box.top + l.y - y);
        const force = power * Math.exp(-d / 420);
        if (force < 12) continue;
        // 衝撃は波のように、近い文字から順に届く
        l.wait = d / 2600;
        l.kick = force;
      }
    }
    run(step);
  });
  on('lit', (zone) => hop(zone));
}

/** 区画に電気がついた時、見出しの文字を左から順に跳ねさせる */
function hop(root: Element, power = 420) {
  if (isCalm()) return;
  for (const h of headings) {
    if (!root.contains(h.el)) continue;
    h.items.forEach((l, i) => {
      l.wait = Math.min(i, 24) * 0.028;
      l.kick = power * Math.min(1.5, h.size / 60);
    });
  }
  run(step);
}

function measure(h: Heading) {
  h.size = parseFloat(getComputedStyle(h.el).fontSize);
  const width = h.el.offsetWidth || 1;
  for (const l of h.items) {
    // offsetLeft は transform の影響を受けないので、揺れている間に測っても狂わない
    l.x = l.el.offsetLeft + l.el.offsetWidth / 2 - h.el.offsetLeft;
    l.y = l.el.offsetTop + l.el.offsetHeight / 2 - h.el.offsetTop;
    l.t = l.x / width;
  }
}

function step(dt: number): boolean {
  let moving = false;
  for (const h of headings) {
    if (!h.visible) continue;
    const reach = h.size * h.amp;
    for (const l of h.items) {
      const t = 0.04 + l.t * 0.92;
      const goal = (bow(shape.soft, t) - 0.22) * reach * Math.min(1, shape.detour * 12 - 12);
      const slope = (bow(shape.soft, t + 0.03) - bow(shape.soft, t - 0.03)) / 0.06;
      const lean = Math.max(-7, Math.min(7, slope * h.amp * 9));
      if (isCalm()) {
        l.lift.value = goal;
        l.turn.value = lean;
      } else {
        if (l.kick) {
          l.wait -= dt;
          if (l.wait <= 0) {
            l.lift.speed -= l.kick;
            l.turn.speed += (l.t - 0.5) * l.kick * 0.5;
            l.kick = 0;
          }
          moving = true;
        }
        const a = pull(l.lift, goal, dt, 300, 11, 0.05);
        const b = pull(l.turn, lean, dt, 220, 8, 0.05);
        moving = moving || a || b;
      }
      l.el.style.translate = `0 ${l.lift.value.toFixed(2)}px`;
      l.el.style.rotate = `${l.turn.value.toFixed(2)}deg`;
    }
  }
  return moving;
}

/** ポインターが文字をかすめると、動かした向きに押される */
function nudgeByPointer(h: Heading) {
  const area = h.el;
  const push = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || isCalm()) return;
    const box = area.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    for (const l of h.items) {
      const d = Math.hypot(l.x - x, l.y - y);
      if (d > h.size * 0.8) continue;
      const k = 1 - d / (h.size * 0.8);
      l.lift.speed += Math.max(-24, Math.min(24, e.movementY)) * k * 26;
      l.turn.speed += Math.max(-24, Math.min(24, e.movementX)) * k * 22;
    }
    run(step);
  };
  // 主役の見出しは、下の 3D に触れられるようポインターを素通しするので、親で受ける
  (area.closest<HTMLElement>('[data-race]') ?? area).addEventListener('pointermove', push);
}

/** レールをまっすぐにした間だけ、見出しの文も普通になる */
function swapWhenStraight(h: Heading, straight: string[]) {
  const rows = [...h.el.querySelectorAll<HTMLElement>('.letters__row')].map((r) => [...r.querySelectorAll<HTMLElement>('i')]);
  const bent = rows.map((r) => r.map((i) => i.textContent ?? ''));
  const flat = straight.map((line, i) => {
    const chars = split(line);
    return rows[i].map((_, k) => chars[k] ?? '');
  });
  let now = 'bent';
  const show = () => {
    const next = document.documentElement.dataset.shape!;
    if (next === now) return;
    now = next;
    const text = next === 'straight' ? flat : bent;
    h.el.setAttribute('aria-label', text.flat().join(''));
    rows.forEach((row, r) =>
      row.forEach((el, k) => {
        const put = () => (el.textContent = text[r][k]);
        if (isCalm()) {
          put();
          return;
        }
        // 駅の発車標のように、1 枚ずつめくる
        const delay = (r * 5 + k) * 35;
        el.animate([{ transform: 'rotateX(0)' }, { transform: 'rotateX(90deg)' }], { duration: 110, delay, easing: 'ease-in' }).finished.then(() => {
          put();
          el.animate([{ transform: 'rotateX(-90deg)' }, { transform: 'rotateX(0)' }], { duration: 160, easing: 'ease-out' });
        });
      }),
    );
  };
  on('shape', show);
  show();
}
