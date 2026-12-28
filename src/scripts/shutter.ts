// シャッター。下ろすと落書きでき、上げると昼と夜が入れ替わる。取っ手をつかんで引くこともできる。
import { isCalm, isNight, need, recall, setNight } from './env.ts';
import { emit, find, log } from './garage.ts';
import { buzz, clack, hiss, rattle, thud } from './sound.ts';

const DOWN_MS = 900;
// 引っかかりながら動く、手動シャッターの速さ
const JERKY = 'linear(0, 0.08 8%, 0.12 14%, 0.31 30%, 0.36 37%, 0.62 56%, 0.68 63%, 0.94 86%, 1.012 92%, 1)';

export function setupShutter() {
  const dialog = need<HTMLDialogElement>(document, '[data-shutter]');
  const door = need<HTMLElement>(dialog, '.shutter__door');
  const canvas = need<HTMLCanvasElement>(dialog, 'canvas');
  const stencil = need<HTMLElement>(dialog, '[data-stencil]');
  const g = canvas.getContext('2d')!;
  stencil.textContent = recall('words') ?? '';
  let busy = false;
  let changed = -Infinity;
  function toggleLight() {
    const now = performance.now();
    if (now - changed < 500) return false;
    changed = now;
    setNight(!isNight());
    return true;
  }

  /** 下りている割合。0 で上がりきり、1 で閉まりきる */
  let down = 0;
  const place = (next: number) => {
    down = Math.min(Math.max(next, 0), 1);
    door.style.translate = `0 ${(down - 1) * 100}%`;
  };
  async function slide(to: number) {
    const from = down;
    const length = DOWN_MS * Math.max(0.35, Math.abs(to - from));
    if (!isCalm()) rattle(length / 1000);
    const move = door.animate([{ translate: `0 ${(from - 1) * 100}%` }, { translate: `0 ${(to - 1) * 100}%` }], {
      duration: isCalm() ? 0 : length,
      easing: JERKY,
    });
    place(to);
    await move.finished;
  }

  let original: HTMLCanvasElement | null = null;
  function fit() {
    const box = canvas.getBoundingClientRect();
    const w = Math.round(box.width * devicePixelRatio);
    const h = Math.round(box.height * devicePixelRatio);
    if (!w || !h || (canvas.width === w && canvas.height === h)) return;
    // 回転を繰り返してもぼけないよう、次に描くまでは元の絵から拡縮する
    if (painted && !original) {
      clearSpray();
      original = document.createElement('canvas');
      original.width = canvas.width;
      original.height = canvas.height;
      original.getContext('2d')!.drawImage(canvas, 0, 0);
    }
    canvas.width = w;
    canvas.height = h;
    if (original) g.drawImage(original, 0, 0, w, h);
  }

  /** 閉まりきったら、後ろを操作できない本物のダイアログに切り替える */
  async function land() {
    await slide(1);
    if (!dialog.matches(':modal')) {
      dialog.close();
      dialog.showModal();
    }
    thud(1);
    buzz(40);
    emit('knock', { x: innerWidth / 2, y: innerHeight, power: 500 });
    find('shutter');
    log('シャッターを下ろした');
    busy = false;
  }
  async function close() {
    if (busy || dialog.open) return;
    busy = true;
    place(0);
    dialog.showModal();
    fit();
    await land();
  }
  async function lift() {
    await slide(0);
    dialog.close();
    clearSpray();
    log(isNight() ? '夜にした' : '昼にした');
    busy = false;
  }
  async function open() {
    if (busy || !dialog.open) return;
    busy = true;
    toggleLight();
    await lift();
  }
  for (const b of document.querySelectorAll('[data-shutter-close]')) b.addEventListener('click', () => void close());
  need(dialog, '[data-shutter-open]').addEventListener('click', () => void open());
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    void open();
  });
  addEventListener('resize', () => dialog.open && fit());

  // --- 手で引く。取っ手は下ろす時、下端の棒は上げる時に使う ---
  const grab = (handle: HTMLElement, begin: () => boolean, end: (moved: number) => void) => {
    let startY = 0;
    let from = 0;
    let holding = false;
    let clicks = 0;
    handle.addEventListener('pointerdown', (e) => {
      if (busy || e.button !== 0 || !begin()) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      holding = true;
      startY = e.clientY;
      from = down;
      clack(0.4, 900);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!holding) return;
      place(from + (e.clientY - startY) / innerHeight);
      // 板が 1 枚送られるたびに鳴る
      const slat = Math.round(down * 22);
      if (slat !== clicks) {
        clicks = slat;
        clack(0.3, 700 + Math.random() * 500);
      }
    });
    const release = (e: PointerEvent) => {
      if (!holding) return;
      holding = false;
      end(e.clientY - startY);
    };
    handle.addEventListener('pointerup', release);
    handle.addEventListener('pointercancel', release);
  };
  const tab = need<HTMLElement>(document, '[data-pull]');
  grab(
    tab,
    () => {
      if (dialog.open) return false;
      place(0.06);
      dialog.show();
      fit();
      return true;
    },
    (moved) => {
      busy = true;
      // 押しただけでも、しっかり引いても下りる。中途半端に引いて離すと、ばねで戻る
      if (moved < 6 || down > 0.3) return void land();
      void slide(0).then(() => {
        dialog.close();
        busy = false;
      });
    },
  );
  grab(
    need<HTMLElement>(dialog, '[data-lift]'),
    () => true,
    (moved) => {
      busy = true;
      if (moved > -6 || down < 0.75) {
        toggleLight();
        return void lift();
      }
      void slide(1).then(() => {
        busy = false;
      });
    },
  );

  // --- スプレー ---
  let color = '#e23b22';
  let painted = false;
  let spraying: { x: number; y: number; still: number } | null = null;
  let drips: { x: number; y: number; left: number; r: number; color: string }[] = [];
  let dripping = 0;
  for (const input of dialog.querySelectorAll<HTMLInputElement>('[name="can"]')) {
    input.addEventListener('change', () => {
      color = input.value;
      rattle(0.3);
    });
    if (input.checked) color = input.value;
  }
  need(dialog, '[data-wipe]').addEventListener('click', () => {
    g.clearRect(0, 0, canvas.width, canvas.height);
    drips = [];
    original = null;
    painted = false;
  });
  // 閉じたら（Esc を含む）噴射・滴・描画の予約をまとめて止める
  dialog.addEventListener('close', () => clearSpray());

  const blob = (x: number, y: number, r: number, alpha: number) => {
    const s = devicePixelRatio;
    const fill = g.createRadialGradient(x * s, y * s, 0, x * s, y * s, r * s);
    fill.addColorStop(0, color);
    fill.addColorStop(0.5, color);
    fill.addColorStop(1, `${color}00`);
    g.globalAlpha = alpha;
    g.fillStyle = fill;
    g.beginPath();
    g.arc(x * s, y * s, r * s, 0, 7);
    g.fill();
    g.fillStyle = color;
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * 7;
      const d = r * (0.6 + Math.random() * 0.9);
      g.globalAlpha = alpha * Math.random();
      g.beginPath();
      g.arc((x + Math.cos(a) * d) * s, (y + Math.sin(a) * d) * s, (0.5 + Math.random()) * s, 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
  };
  const drip = (x: number, y: number) => {
    if (isCalm()) return;
    // 予約は run の末尾と押下時だけで行う。ここで予約すると run 内から二重に予約される
    drips.push({ x, y, left: 30 + Math.random() * 130, r: 1.8 + Math.random() * 2, color });
  };
  /** 描画の予約は常に 1 本以下。必ずここを通す */
  const schedule = () => {
    dripping ||= requestAnimationFrame(run);
  };
  /** 噴射・滴・予約を一括で止める */
  function clearSpray() {
    spraying = null;
    drips = [];
    cancelAnimationFrame(dripping);
    dripping = 0;
  }
  function run() {
    dripping = 0;
    if (spraying) {
      // 同じ場所に吹き続けると、塗料がたまって垂れる
      spraying.still++;
      blob(spraying.x, spraying.y, 21, 0.3);
      if (spraying.still % 22 === 0) drip(spraying.x + (Math.random() - 0.5) * 22, spraying.y + 8);
    }
    const s = devicePixelRatio;
    drips = drips.filter((d) => d.left > 0);
    for (const d of drips) {
      const v = Math.min(1.6, d.left / 30 + 0.2);
      g.fillStyle = d.color;
      g.beginPath();
      g.arc(d.x * s, d.y * s, d.r * s, 0, 7);
      g.fill();
      d.y += v;
      d.left -= v;
    }
    if (spraying || drips.length) schedule();
  }
  const where = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    if (!painted) log('シャッターに落書きした');
    original = null;
    painted = true;
    spraying = { ...where(e), still: 0 };
    hiss();
    schedule();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!spraying) return;
    const to = where(e);
    const d = Math.hypot(to.x - spraying.x, to.y - spraying.y);
    for (let i = 0; i < d; i += 5) {
      blob(spraying.x + ((to.x - spraying.x) * i) / d, spraying.y + ((to.y - spraying.y) * i) / d, 21, 0.45);
    }
    if (d > 3) hiss();
    spraying = { ...to, still: d > 2 ? 0 : spraying.still };
    if (Math.random() < 0.05) drip(to.x, to.y + 6);
    schedule();
  });
  const rest = () => (spraying = null);
  canvas.addEventListener('pointerup', rest);
  canvas.addEventListener('pointercancel', rest);
  canvas.addEventListener('lostpointercapture', rest);
}
