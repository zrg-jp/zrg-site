// 歯車の形と、噛み合わせの計算。

/** 歯の大きさ。直径 = MODULE × 歯数 */
const MODULE = 18;
const TAU = Math.PI * 2;

export interface Gear {
  x: number;
  y: number;
  teeth: number;
  radius: number;
  /** 噛み合うための最初の向き（度） */
  phase: number;
  /** 列が 1 回転する間に、この歯車が回る量。隣どうしは逆に回る */
  ratio: number;
}

const layout = [
  { x: 150, y: 245, teeth: 14 },
  { x: 450, y: 185, teeth: 20 },
  { x: 750, y: 245, teeth: 14 },
];

/** 左の歯車の歯が、右の歯車の谷に入る向きを順に求める */
export const TRAIN: Gear[] = layout.reduce<Gear[]>((out, g, i) => {
  const radius = (MODULE * g.teeth) / 2;
  if (!i) return [{ ...g, radius, phase: 0, ratio: 1 }];
  const a = out[i - 1];
  const toward = Math.atan2(g.y - a.y, g.x - a.x);
  const mark = ((toward - (a.phase * Math.PI) / 180) * a.teeth) / TAU;
  const phase = toward + Math.PI - ((0.5 - mark) * TAU) / g.teeth;
  return [...out, { ...g, radius, phase: (phase * 180) / Math.PI, ratio: (-a.ratio * a.teeth) / g.teeth }];
}, []);

export function gearPath(teeth: number, inset: number): string {
  const r = (MODULE * teeth) / 2;
  const tip = r + MODULE * 0.9 - inset;
  const root = r - MODULE * 1.1 - inset;
  const step = TAU / teeth;
  const at = (radius: number, angle: number) => `${(Math.cos(angle) * radius).toFixed(1)} ${(Math.sin(angle) * radius).toFixed(1)}`;
  let d = '';
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    // 歯は角度 a を中心に、根元を太く先を細くする
    d += `${i ? 'L' : 'M'}${at(root, a - step * 0.32)}L${at(tip, a - step * 0.15)}L${at(tip, a + step * 0.15)}L${at(root, a + step * 0.32)}`;
  }
  return `${d}Z`;
}
