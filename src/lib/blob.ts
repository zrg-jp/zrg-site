// 丸や円すいを 1 つの体に溶け合わせ、継ぎ目のない輪郭を取り出す。
// 形ごとに「輪郭までの距離」を求め、なめらかな最小値で混ぜ、0 の等高線を格子の上でたどる。

export type Shape =
  /** 両端の太さが違う、丸い棒 */
  | { kind: 'cone'; ax: number; ay: number; ar: number; bx: number; by: number; br: number }
  /** 楕円。u と v は中心からの半径の向き（直交しなくてもよい、Q = uuᵀ + vvᵀ の楕円） */
  | { kind: 'oval'; x: number; y: number; xx: number; xy: number; yy: number }
  /** 角の丸い三角 */
  | { kind: 'tri'; p: readonly [number, number, number, number, number, number]; r: number };

/** 立体の楕円を真横から見た輪郭。axes は画面に写した 3 本の半径 */
export function oval(x: number, y: number, axes: readonly (readonly [number, number])[]): Shape {
  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (const [a, b] of axes) {
    xx += a * a;
    xy += a * b;
    yy += b * b;
  }
  return { kind: 'oval', x, y, xx, xy, yy };
}

/**
 * 点から輪郭までの距離（内側は負）を求める関数を、形ごとに作る。1 コマに何千回も呼ぶので、
 * 点によらない値は先に計算し、遅い Math.hypot は使わない。
 */
type Field = (x: number, y: number) => number;

function line(ax: number, ay: number, bx: number, by: number, ar = 0, br = 0): Field {
  const vx = bx - ax;
  const vy = by - ay;
  const k = 1 / (vx * vx + vy * vy || 1);
  const dr = br - ar;
  return (x, y) => {
    const px = x - ax;
    const py = y - ay;
    let h = (px * vx + py * vy) * k;
    h = h < 0 ? 0 : h > 1 ? 1 : h;
    const qx = px - vx * h;
    const qy = py - vy * h;
    return Math.sqrt(qx * qx + qy * qy) - ar - dr * h;
  };
}

function fieldOf(s: Shape): Field {
  switch (s.kind) {
    case 'cone':
      return line(s.ax, s.ay, s.bx, s.by, s.ar, s.br);
    case 'oval': {
      // pᵀQ⁻¹p = 1 が輪郭。勾配で割って、おおよその距離にする
      const det = s.xx * s.yy - s.xy * s.xy || 1e-6;
      const [a, b, c] = [s.yy / det, -s.xy / det, s.xx / det];
      return (x, y) => {
        const px = x - s.x;
        const py = y - s.y;
        const gx = a * px + b * py;
        const gy = b * px + c * py;
        const k = Math.sqrt(Math.max(px * gx + py * gy, 1e-9));
        return (k * (k - 1)) / (Math.sqrt(gx * gx + gy * gy) || 1e-6);
      };
    }
    case 'tri': {
      const [ax, ay, bx, by, cx, cy] = s.p;
      const [ab, bc, ca] = [line(ax, ay, bx, by), line(bx, by, cx, cy), line(cx, cy, ax, ay)];
      return (x, y) => {
        const p = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
        const q = (cx - bx) * (y - by) - (cy - by) * (x - bx);
        const r = (ax - cx) * (y - cy) - (ay - cy) * (x - cx);
        const d = Math.min(ab(x, y), bc(x, y), ca(x, y));
        return ((p >= 0 && q >= 0 && r >= 0) || (p <= 0 && q <= 0 && r <= 0) ? -d : d) - s.r;
      };
    }
  }
}

/** 溶け合わせた体の、輪郭までの距離を求める関数。soft は溶け合う幅 */
export function blend(shapes: readonly Shape[], soft: number): Field {
  const fields = shapes.map(fieldOf);
  const n = fields.length;
  return (x, y) => {
    let d = n ? fields[0](x, y) : Infinity;
    for (let i = 1; i < n; i++) {
      const e = fields[i](x, y);
      const gap = d < e ? e - d : d - e;
      if (e < d) d = e;
      if (gap < soft) d -= ((soft - gap) * (soft - gap)) / (4 * soft);
    }
    return d;
  };
}

function reach(s: Shape): [number, number, number, number] {
  switch (s.kind) {
    case 'cone': {
      const r = Math.max(s.ar, s.br);
      return [Math.min(s.ax, s.bx) - r, Math.min(s.ay, s.by) - r, Math.max(s.ax, s.bx) + r, Math.max(s.ay, s.by) + r];
    }
    case 'oval': {
      const w = Math.sqrt(s.xx);
      const h = Math.sqrt(s.yy);
      return [s.x - w, s.y - h, s.x + w, s.y + h];
    }
    case 'tri': {
      const [ax, ay, bx, by, cx, cy] = s.p;
      return [Math.min(ax, bx, cx) - s.r, Math.min(ay, by, cy) - s.r, Math.max(ax, bx, cx) + s.r, Math.max(ay, by, cy) + s.r];
    }
  }
}

const BLOCK = 5;

/** 格子の 1 マスを横切る線。辺は 0 上、1 右、2 下、3 左。内側を左手に見て進む */
const CROSS: readonly (readonly number[])[] = [
  [], [3, 0], [0, 1], [3, 1], [1, 2], [3, 0, 1, 2], [0, 2], [3, 2],
  [2, 3], [2, 0], [0, 1, 2, 3], [2, 1], [1, 3], [1, 0], [0, 3], [],
];

const edgeOf = (e: number, c: number, w: number, flat: number) => (e === 0 ? c : e === 2 ? c + w : e === 3 ? flat + c : flat + c + 1);

/**
 * 溶け合わせた輪郭。閉じた線ごとに [x0, y0, x1, y1, …] を返す。
 * soft は溶け合う幅、grid は格子の細かさ。
 */
export function outline(shapes: readonly Shape[], soft: number, grid: number): Float32Array[] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of shapes) {
    const [a, b, c, d] = reach(s);
    x0 = Math.min(x0, a);
    y0 = Math.min(y0, b);
    x1 = Math.max(x1, c);
    y1 = Math.max(y1, d);
  }
  const pad = soft / 2 + grid * 2;
  x0 -= pad;
  y0 -= pad;
  const w = Math.ceil((x1 + pad - x0) / grid) + 1;
  const h = Math.ceil((y1 + pad - y0) / grid) + 1;
  if (!(w * h > 0) || w * h > 40000) return [];

  // 輪郭から離れたマスは、内か外かさえ分かればよい。BLOCK 角のかたまりの中心で測り、
  // 輪郭が通りうるかたまりだけ、細かく計算する
  const at = blend(shapes, soft);
  const field = new Float32Array(w * h);
  const half = (BLOCK - 1) / 2;
  const far = half * grid * Math.SQRT2 * 1.3;
  for (let bj = 0; bj < h; bj += BLOCK) {
    for (let bi = 0; bi < w; bi += BLOCK) {
      const middle = at(x0 + (bi + half) * grid, y0 + (bj + half) * grid);
      const near = Math.abs(middle) < far;
      const jEnd = Math.min(bj + BLOCK, h);
      const iEnd = Math.min(bi + BLOCK, w);
      for (let j = bj; j < jEnd; j++) {
        for (let i = bi; i < iEnd; i++) field[j * w + i] = near ? at(x0 + i * grid, y0 + j * grid) : middle;
      }
    }
  }

  // 辺の番号。横の辺が先、縦の辺が後
  const flat = w * h;
  const next = new Int32Array(flat * 2).fill(-1);
  const starts: number[] = [];
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const c = j * w + i;
      const code =
        (field[c] < 0 ? 1 : 0) | (field[c + 1] < 0 ? 2 : 0) | (field[c + w + 1] < 0 ? 4 : 0) | (field[c + w] < 0 ? 8 : 0);
      const cross = CROSS[code];
      for (let n = 0; n < cross.length; n += 2) {
        const from = edgeOf(cross[n], c, w, flat);
        next[from] = edgeOf(cross[n + 1], c, w, flat);
        starts.push(from);
      }
    }
  }
  const loops: Float32Array[] = [];
  for (const start of starts) {
    if (next[start] < 0) continue;
    const points: number[] = [];
    for (let e = start; e >= 0 && next[e] >= 0; ) {
      const down = e >= flat;
      const c = down ? e - flat : e;
      const a = field[c];
      const b = field[down ? c + w : c + 1];
      const k = a / (a - b);
      const i = c % w;
      const j = (c - i) / w;
      points.push(x0 + (i + (down ? 0 : k)) * grid, y0 + (j + (down ? k : 0)) * grid);
      const to = next[e];
      next[e] = -1;
      e = to;
    }
    if (points.length >= 6) loops.push(Float32Array.from(points));
  }
  return loops;
}
