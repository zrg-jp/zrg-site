// ADR-20261223-1216
// 見出しの文字。レールの形に沿って上下し、触れたり衝撃を受けたりすると揺れて戻る。
import { bow } from '../lib/curve.ts';
import { isCalm, isFine, need } from './env.ts';
import { board, flash, on, shape, tune } from './garage.ts';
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
  const panel = document.querySelector<HTMLElement>('[data-board]');
  if (panel) setupBoard(panel);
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
  area.addEventListener('pointermove', push);
}

function setupBoard(panel: HTMLElement) {
  const strip = need<HTMLElement>(panel, '.board__strip');
  const lights = need<HTMLInputElement>(panel, '#lights');
  const offset = need<HTMLInputElement>(panel, '#offset');
  const keys = [...panel.querySelectorAll<HTMLButtonElement>('[data-key]')];
  const faces = keys.map((key) => need<HTMLElement>(key, 'span'));
  const motions = new Map<HTMLElement, Animation>();
  const count = need<HTMLOutputElement>(panel, 'output[for=lights]');
  const shift = need<HTMLOutputElement>(panel, 'output[for=offset]');
  const stop = () => {
    motions.forEach((a) => a.cancel());
    motions.clear();
  };
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', stop);
  const paint = () => {
    stop();
    [...strip.children].forEach((el, i) => el.toggleAttribute('data-lens', i < board.lights));
    count.value = String(board.lights);
    shift.value = String(board.offset);
    lights.setAttribute('aria-valuetext', `${board.lights} 灯`);
    faces.forEach((face, i) => face.style.setProperty('--lean', `${(i - 1) * board.offset * 1.6}deg`));
  };
  on('board', paint);
  const update = () => tune(2 ** lights.valueAsNumber, offset.valueAsNumber);
  update();
  lights.addEventListener('input', () => {
    update();
    flash(strip);
  });
  offset.addEventListener('input', update);

  function release(index: number, dx: number) {
    keys.forEach((key, i) => key.toggleAttribute('data-selected', i === index));
    if (isCalm()) return;
    flash(strip);
    faces.forEach((face, i) => {
      const self = i === index;
      if (!self && (!board.offset || Math.abs(index - i) > 1 || keys[i].hasAttribute('data-held'))) return;
      motions.get(face)?.cancel();
      const frames = self
        ? [`translate(${dx}px, 9px) scaleY(0.96)`, 'translateY(-8px)', 'translateY(2px)', 'none']
        : ['none', `translateY(6px) rotate(${board.offset * 3}deg)`, 'none'];
      motions.set(face, face.animate(frames.map((transform) => ({ transform })), {
        delay: self ? 0 : Math.abs(board.offset) * 45, duration: 380, easing: 'ease-out',
      }));
    });
  }

  keys.forEach((key, i) => {
    let held: number | undefined;
    let start = 0;
    let dx = 0;
    key.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      held = e.pointerId;
      start = e.clientX;
      dx = 0;
      motions.get(faces[i])?.cancel();
      key.dataset.held = '';
      key.setPointerCapture(held);
    });
    key.addEventListener('pointermove', (e) => {
      if (held !== e.pointerId || isCalm()) return;
      dx = Math.max(-18, Math.min(18, (e.clientX - start) / 3));
      key.style.setProperty('--pull', `${dx}px`);
    });
    function finish(e: PointerEvent) {
      if (held !== e.pointerId) return;
      held = undefined;
      delete key.dataset.held;
      key.style.removeProperty('--pull');
      if (e.type === 'pointerup') release(i, dx);
    }
    key.addEventListener('pointerup', finish);
    key.addEventListener('pointercancel', finish);
    key.addEventListener('lostpointercapture', finish);
    // ポインター操作は離した時に済んでいる。キーと支援技術の click だけ受ける。
    key.addEventListener('click', (e) => e.detail === 0 && release(i, 0));
  });
  panel.dataset.ready = '';
}
