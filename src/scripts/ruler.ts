// 折れ尺。節の長さは変わらず、蝶番だけが曲がる。勢いを持っているので、振ると先が遅れてついて来る。
import { sag, type Point } from '../lib/curve.ts';
import { letters as split } from '../lib/phrase.ts';
import { cssVar, isCalm, need, onLight, watchVisible } from './env.ts';
import { find, FIRST_WORDS, log, name, on, shape } from './garage.ts';
import { clack } from './sound.ts';
import { run } from './ticker.ts';

/** 1 節の長さ。実物の折れ尺と同じ 20cm とみなす */
const SEGMENT_CM = 20;

interface Joint extends Point {
  /** 1 つ前の位置。差が速さになる */
  px: number;
  py: number;
}

export function start(root: HTMLElement) {
  const canvas = need<HTMLCanvasElement>(root, 'canvas');
  const input = need<HTMLInputElement>(root, '#ruler-text');
  const fold = need<HTMLInputElement>(root, '#ruler-fold');
  const measureButton = need<HTMLButtonElement>(root, '[data-measure]');
  const note = need<HTMLElement>(root, '[data-ruler-note]');
  const defaultNote = note.textContent;
  const readPath = need<HTMLElement>(root, '[data-path]');
  const readGap = need<HTMLElement>(root, '[data-gap]');
  const readRate = need<HTMLElement>(root, '[data-rate]');
  const g = canvas.getContext('2d')!;
  const zone = root.closest<HTMLElement>('[data-zone]')!;

  let width = 0;
  let height = 0;
  /** 1 節の長さ（px）。測る時は、レール全体が入る縮尺へ変わる */
  let unit = 80;
  let unitGoal = 80;
  let letters: string[] = [];
  let joints: Joint[] = [];
  let goal: Point[] | null = null;
  let held: { index: number; along: number; to: Point } | null = null;
  /** レールの上に載せて測っている間 */
  let measuring = false;
  // 手を離した後も動くので、最初のサイズ変更までは現在の形を使う。
  let bent: 'live' | { points: Point[]; width: number; height: number; unit: number } | null = null;
  let beforeMeasure: { points: Point[]; unit: number; restoreUntil?: number } | null = null;
  // 球が届くまでは、たたんだまま置いておく
  let asleep = !isCalm() && !('live' in zone.dataset);
  const visible = watchVisible(canvas, (v) => v && wake());

  /** 「たたむ」の量から、きれいに折れた形を作る */
  function folded(): Point[] {
    const n = letters.length;
    const amount = asleep ? 0.94 : Number(fold.value) / 100;
    // いちばん伸ばしたとき、画面の幅ちょうどに収まる角度から始める
    const open = Math.acos(Math.min(1, (width - 70) / (n * unitGoal)));
    const angle = open + (1.5 - open) * amount;
    const out: Point[] = [{ x: 0, y: 0 }];
    for (let i = 0; i < n; i++) {
      const a = i % 2 ? angle : -angle;
      out.push({ x: out[i].x + Math.cos(a) * unitGoal, y: out[i].y + Math.sin(a) * unitGoal });
    }
    return centered(out);
  }
  function centered(points: Point[]): Point[] {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const dx = width / 2 - (Math.min(...xs) + Math.max(...xs)) / 2;
    const dy = height / 2 - (Math.min(...ys) + Math.max(...ys)) / 2;
    return points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
  }

  /** 節が少なくて 1 節が長い時に、太さと縁の余白まで収めるための縮み */
  let railFit = 1;
  const railScale = () => Math.min((width * 0.84) / 3, (height * 0.7) / 1.42) * railFit;
  const railPoint = (t: number): Point => ({ x: t * 3 * railScale(), y: sag(shape.soft, t) * 1.1 * railScale() });
  /** レールの上を、同じ歩幅でちょうど節の数だけ進める長さを探す */
  function alongRail(): Point[] {
    const n = letters.length;
    let fine: Point[] = [];
    const walk = (stride: number) => {
      const out = [fine[0]];
      let k = 1;
      while (out.length <= n) {
        const from = out[out.length - 1];
        while (k < fine.length && Math.hypot(fine[k].x - from.x, fine[k].y - from.y) < stride) k++;
        if (k >= fine.length) return { out, over: true };
        const b = fine[k];
        const d = Math.hypot(b.x - from.x, b.y - from.y);
        out.push({ x: from.x + ((b.x - from.x) * stride) / d, y: from.y + ((b.y - from.y) * stride) / d });
      }
      return { out, over: false };
    };
    let lo = 4;
    let out: Point[] = [];
    let box: Point[] = [];
    // 節の太さと縁の余白まで含めて、画面に収まる縮尺を探す
    railFit = 1;
    for (let tries = 0; tries < 24; tries++) {
      fine = Array.from({ length: 401 }, (_, i) => railPoint(i / 400));
      lo = 4;
      let hi = railScale() * 6;
      for (let i = 0; i < 26; i++) {
        const mid = (lo + hi) / 2;
        if (walk(mid).over) hi = mid;
        else lo = mid;
      }
      out = walk(lo).out;
      const xs = out.map((p) => p.x);
      const ys = out.map((p) => p.y);
      const room = lo * (0.36 + 0.4);
      if (Math.max(...xs) - Math.min(...xs) + room <= width && Math.max(...ys) - Math.min(...ys) + room <= height) break;
      railFit *= 0.92;
    }
    unitGoal = lo;
    const all = [...out];
    box = centered([...all, ...fine]);
    railShift = { x: box[0].x - all[0].x, y: box[0].y - all[0].y };
    return box.slice(0, n + 1);
  }
  let railShift: Point = { x: 0, y: 0 };

  function rebuild(jump: boolean) {
    letters = split(input.value.trim());
    if (!letters.length) letters = ['寄', 'り', '道'];
    if (jump && bent && bent !== 'live') {
      // 回転のたびに縮み続けないよう、曲げたときの枠を基準に縦横同じ比率で移す。
      const saved = bent;
      const scale = Math.min(width / saved.width, height / saved.height);
      unitGoal = saved.unit * scale;
      goal = saved.points.map(({ x, y }) => ({
        x: x * scale + (width - saved.width * scale) / 2,
        y: y * scale + (height - saved.height * scale) / 2,
      }));
      if (measuring) {
        beforeMeasure = { points: goal, unit: unitGoal };
        goal = alongRail();
      } else beforeMeasure = null;
    } else {
      if (jump || beforeMeasure?.points.length !== letters.length + 1) beforeMeasure = null;
      unitGoal = Math.min(190, Math.max(64, (width * 1.7) / letters.length), height * 0.58);
      goal = measuring ? alongRail() : folded();
    }
    if (jump || joints.length !== goal.length) {
      unit = unitGoal;
      joints = goal.map((p) => ({ ...p, px: p.x, py: p.y }));
    }
    canvas.setAttribute('aria-label', `「${letters.join('')}」と 1 文字ずつ節に書いた折れ尺`);
    wake();
  }

  const lengths = () => {
    const a = joints[0];
    const b = joints[joints.length - 1];
    const path = letters.length * SEGMENT_CM;
    const gap = (Math.hypot(b.x - a.x, b.y - a.y) / unit) * SEGMENT_CM;
    return { path, gap };
  };

  /** 節はまっすぐなので、カーブを測ると計算より少し短く出る。その差も隠さずに言う */
  function tellMeasure() {
    const { path, gap } = lengths();
    note.textContent = `青いレールは折れ尺で測ると直線の ${(path / gap).toFixed(2)} 倍、レースの計算では ${shape.detour.toFixed(2)} 倍です（節がまっすぐなぶんカーブで少し短く出ます）`;
  }

  /** 節の長さを守る。両端から交互に少しずつ直すと、曲がりが自然に伝わる */
  function solveLengths(constrain?: () => void) {
    for (let n = 0; n < 14; n++) {
      for (let k = 0; k < joints.length - 1; k++) {
        const i = n % 2 ? joints.length - 2 - k : k;
        const a = joints[i];
        const b = joints[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const fix = (d - unit) / d / 2;
        a.x += dx * fix;
        a.y += dy * fix;
        b.x -= dx * fix;
        b.y -= dy * fix;
      }
      constrain?.();
    }
  }
  function keepLengths() {
    solveLengths(held ? pin : undefined);
    if (!held) return;
    // 節の長さや折れ方を変えずに、はみ出した分だけ尺全体を戻す
    const edge = unit * 0.2;
    const shift = (axis: 'x' | 'y', size: number) => {
      const positions = joints.map((p) => p[axis]);
      const lo = edge - Math.min(...positions);
      const hi = size - edge - Math.max(...positions);
      return lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, 0));
    };
    const dx = shift('x', width);
    const dy = shift('y', height);
    for (const p of joints) {
      p.x += dx;
      p.y += dy;
    }
    // 指よりも枠を優先して、移動だけでは収まらない節を曲げる
    solveLengths(() => joints.forEach(keepInside));
  }
  function keepInside(p: Joint) {
    const edge = unit * 0.2;
    p.x = Math.min(Math.max(p.x, edge), width - edge);
    p.y = Math.min(Math.max(p.y, edge), height - edge);
  }
  function pin() {
    const a = joints[held!.index];
    const b = joints[held!.index + 1];
    const dx = held!.to.x - (a.x + (b.x - a.x) * held!.along);
    const dy = held!.to.y - (a.y + (b.y - a.y) * held!.along);
    // 指が大きく動いても、長さを直す前に隣の蝶番を追い越さない
    const fraction = Math.min(1, unit / 4 / Math.hypot(dx, dy));
    for (const p of [a, b]) {
      p.x += dx * fraction;
      p.y += dy * fraction;
    }
  }

  function step(dt: number): boolean {
    if (!joints.length) return false;
    if (isCalm()) {
      if (goal) {
        unit = unitGoal;
        joints = goal.map((p) => ({ ...p, px: p.x, py: p.y }));
        goal = null;
        if (measuring) tellMeasure();
        else beforeMeasure = null;
      } else if (held) {
        pin();
        keepLengths();
      }
      return false;
    }
    let fastest = 0;
    const parts = Math.max(2, Math.ceil(dt * 90));
    const h = dt / parts;
    for (let n = 0; n < parts; n++) {
      unit += (unitGoal - unit) * (1 - Math.exp(-h * 12));
      joints.forEach((p, i) => {
        const drag = goal ? Math.exp(-h * 9) : Math.exp(-h * 2.6);
        const vx = (p.x - p.px) * drag;
        const vy = (p.y - p.py) * drag;
        p.px = p.x;
        p.py = p.y;
        p.x += vx;
        p.y += vy;
        if (goal) {
          p.x += (goal[i].x - p.x) * 150 * h * h;
          p.y += (goal[i].y - p.y) * 150 * h * h;
        }
        // 自由に動かしている間だけ、画面の外へ出たら縁で跳ね返る。目標へ向かう間は、目標の位置を優先する
        if (!goal) keepInside(p);
      });
      keepLengths();
      for (const p of joints) fastest = Math.max(fastest, Math.hypot(p.x - p.px, p.y - p.py) / Math.max(h, 0.001));
    }
    if (goal) {
      const far = Math.max(...joints.map((p, i) => Math.hypot(goal![i].x - p.x, goal![i].y - p.y)));
      // 大きく曲げた形では長さの補正と引き戻す力が釣り合うことがある。最後は保存位置に揃える。
      const deadline = beforeMeasure?.points === goal ? beforeMeasure.restoreUntil : undefined;
      if ((far < 0.6 && fastest < 12) || (deadline !== undefined && performance.now() >= deadline)) {
        joints = goal.map((p) => ({ ...p, px: p.x, py: p.y }));
        unit = unitGoal;
        goal = null;
        if (measuring) tellMeasure();
        else beforeMeasure = null;
        return false;
      }
      return true;
    }
    return held !== null || fastest > 4;
  }

  function draw(c: CanvasRenderingContext2D, background?: string) {
    if (background) {
      c.fillStyle = background;
      c.fillRect(0, 0, width, height);
    }
    if (measuring) {
      c.save();
      c.translate(railShift.x, railShift.y);
      c.lineCap = 'round';
      c.beginPath();
      for (let i = 0; i <= 80; i++) {
        const p = railPoint(i / 80);
        c.lineTo(p.x, p.y);
      }
      c.strokeStyle = '#1f45d8';
      c.lineWidth = unit * 0.62;
      c.globalAlpha = 0.28;
      c.stroke();
      c.restore();
    }
    const thick = unit * 0.36;
    const plate = (i: number, fn: () => void) => {
      const a = joints[i];
      const b = joints[i + 1];
      c.save();
      c.translate(a.x, a.y);
      c.rotate(Math.atan2(b.y - a.y, b.x - a.x));
      fn();
      c.restore();
    };
    const form = () => {
      c.beginPath();
      c.roundRect(-thick / 2, -thick / 2, unit + thick, thick, thick * 0.32);
    };
    c.fillStyle = 'rgb(10 14 20 / 0.22)';
    for (let i = 0; i < letters.length; i++) {
      c.save();
      c.translate(unit * 0.07, unit * 0.11);
      plate(i, () => {
        form();
        c.fill();
      });
      c.restore();
    }
    // 奇数番目の節を奥、偶数番目を手前に重ねる
    for (const parity of [1, 0]) {
      for (let i = parity; i < letters.length; i += 2) {
        plate(i, () => {
          form();
          c.fillStyle = parity ? '#f0b310' : '#ffc420';
          c.fill();
          c.strokeStyle = '#16181b';
          c.lineWidth = Math.max(1, unit * 0.014);
          // 目盛り。1 節で 20cm
          c.beginPath();
          for (let k = 1; k < 20; k++) {
            const x = (unit * k) / 20;
            if (x < thick * 0.42 || x > unit - thick * 0.42) continue;
            c.moveTo(x, -thick / 2);
            c.lineTo(x, -thick / 2 + thick * (k % 5 ? 0.13 : 0.24));
          }
          c.stroke();
        });
        const a = joints[i];
        const b = joints[i + 1];
        // 文字は節の向きによらず、読める側に起こす
        let angle = Math.atan2(b.y - a.y, b.x - a.x);
        if (Math.abs(angle) > Math.PI / 2) angle += Math.PI;
        c.save();
        c.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
        c.rotate(angle);
        c.fillStyle = '#16181b';
        c.font = `400 ${thick * 0.82}px 'WDXL Lubrifont JP N', 'IBM Plex Sans JP', sans-serif`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(letters[i], 0, thick * 0.08, unit * 0.6);
        c.restore();
      }
    }
    for (const p of joints) {
      c.beginPath();
      c.arc(p.x, p.y, thick * 0.2, 0, 7);
      c.fillStyle = '#dfe4e7';
      c.fill();
      c.strokeStyle = '#16181b';
      c.lineWidth = Math.max(1.5, unit * 0.02);
      c.stroke();
    }
  }

  const tick = (dt: number): boolean => {
    // 大きさが決まるまでは、まだ節がない
    if (!joints.length) return false;
    const moving = step(dt);
    g.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    g.clearRect(0, 0, width, height);
    draw(g);
    const { path, gap } = lengths();
    readPath.textContent = String(path);
    readGap.textContent = gap.toFixed(0);
    readRate.textContent = gap < 1 ? '測れません' : (path / gap).toFixed(2);
    return moving && visible.visible;
  };
  const wake = () => run(tick);

  const local = (e: PointerEvent | Touch): Point => {
    const box = canvas.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const hit = (p: Point) => {
    let target: { index: number; along: number } | null = null;
    let near = Math.max(unit * 0.3, 22);
    for (let i = 0; i < letters.length; i++) {
      const a = joints[i];
      const b = joints[i + 1];
      const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / unit ** 2;
      const along = Math.min(1, Math.max(0, t));
      const d = Math.hypot(a.x + (b.x - a.x) * along - p.x, a.y + (b.y - a.y) * along - p.y);
      if (d < near) {
        near = d;
        target = { index: i, along };
      }
    }
    return target;
  };
  const setMeasuring = (active: boolean) => {
    measuring = active;
    measureButton.textContent = measuring ? '元の形に戻す' : 'レールを測る';
    note.textContent = measuring ? 'いまの青いレールに載せています' : defaultNote;
  };
  const stopMeasuring = () => {
    if (!measuring) return;
    setMeasuring(false);
    beforeMeasure = null;
  };

  // 尺に触れたときだけスクロールを止める。余白ではページがそのまま動く
  canvas.addEventListener('touchstart', (e) => hit(local(e.changedTouches[0])) && e.preventDefault(), { passive: false });
  canvas.addEventListener('pointerdown', (e) => {
    const p = local(e);
    const target = hit(p);
    if (!target) return;
    canvas.setPointerCapture(e.pointerId);
    stopMeasuring();
    asleep = false;
    beforeMeasure = null;
    bent = 'live';
    goal = null;
    held = { ...target, to: p };
    canvas.style.cursor = 'grabbing';
    clack(0.4);
    wake();
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = local(e);
    if (held) {
      held.to = {
        x: Math.min(width - 8, Math.max(8, p.x)),
        y: Math.min(height - 8, Math.max(8, p.y)),
      };
      wake();
    } else canvas.style.cursor = hit(p) ? 'grab' : '';
  });
  const drop = () => {
    if (held) {
      find('ruler');
      log('折れ尺を曲げた');
    }
    held = null;
    canvas.style.cursor = '';
    wake();
  };
  canvas.addEventListener('pointerup', drop);
  canvas.addEventListener('pointercancel', drop);

  input.value = name.words;
  input.addEventListener('input', () => {
    bent = null;
    name.set(input.value);
    if (name.words !== FIRST_WORDS) find('ruler');
    rebuild(false);
  });
  input.addEventListener('change', () => name.own && log(`折れ尺に「${name.own}」と書いた`));
  fold.addEventListener('input', () => {
    bent = null;
    stopMeasuring();
    asleep = false;
    rebuild(false);
    find('ruler');
  });
  measureButton.addEventListener('click', () => {
    if (!measuring) {
      beforeMeasure = goal
        ? { points: goal, unit: unitGoal }
        : { points: joints.map(({ x, y }) => ({ x, y })), unit };
    }
    setMeasuring(!measuring);
    asleep = false;
    if (!measuring && beforeMeasure) {
      goal = beforeMeasure.points;
      unitGoal = beforeMeasure.unit;
      beforeMeasure.restoreUntil = performance.now() + 1500;
      wake();
    } else {
      rebuild(false);
    }
    find('ruler');
    if (measuring) log(`折れ尺でレールを測った（${shape.detour.toFixed(2)} 倍）`);
  });
  on('soft', () => {
    if (!measuring) return;
    goal = alongRail();
    wake();
  });
  on('lit', (z) => {
    if (z !== zone || !asleep) return;
    asleep = false;
    goal = folded();
    wake();
  });
  on('knock', ({ power }) => {
    if (!visible.visible || held || isCalm()) return;
    joints.forEach((p, i) => (p.py += (i % 2 ? 1 : -1) * power * 0.004));
    wake();
  });
  need<HTMLFormElement>(root, 'form').addEventListener('submit', (e) => e.preventDefault());
  need<HTMLButtonElement>(root, '[data-save]').addEventListener('click', () => {
    const copy = document.createElement('canvas');
    copy.width = width * 2;
    copy.height = height * 2;
    const c = copy.getContext('2d')!;
    c.scale(2, 2);
    draw(c, cssVar('--c-floor'));
    save(copy, 'zrg-ruler.png');
  });

  new ResizeObserver(() => {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    if (Math.abs(box.width - width) < 1 && Math.abs(box.height - height) < 1) return;
    if (held) drop();
    if (bent === 'live') {
      const saved = beforeMeasure ?? { points: joints, unit };
      bent = { points: saved.points, unit: saved.unit, width, height };
    }
    width = box.width;
    height = box.height;
    canvas.width = Math.round(width * devicePixelRatio);
    canvas.height = Math.round(height * devicePixelRatio);
    rebuild(true);
  }).observe(canvas);
  onLight(wake);
  void document.fonts.ready.then(wake);
  document.fonts.addEventListener('loadingdone', wake);
}

export function save(canvas: HTMLCanvasElement, file: string) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}
