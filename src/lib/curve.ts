// ADR-20261223-1216
// レースのレールの形を、ページのほかの場所（区画の境目、見出し、記事の表紙）へ写すための計算。
import { END_Y, heightAt, MAX_Y, MIN_Y, START_Y, trackFromKnobs, WIDTH, type Track } from './track.ts';

export type Dir = 'left' | 'right';
export interface Point {
  x: number;
  y: number;
}

/** 出発点を 0、ゴールを 1 とした下がり具合。t は横の割合。つまみの範囲では -0.05〜1.27 になる */
export const sag = (track: Track, t: number) => (START_Y - heightAt(track, t * WIDTH)) / (START_Y - END_Y);

/** 直線からのずれ。まっすぐなレールなら、どこでも 0 */
export const bow = (track: Track, t: number) => sag(track, t) - Math.min(Math.max(t, 0), 1);

/** 区画の境目で、レールが出発する高さと、下がる幅（境目の高さに対する割合） */
export const EDGE_TOP = 0.1;
export const EDGE_SPAN = 0.62;

/** 境目のレール。横と縦を 0〜1 とした点を、球が進む順に並べる */
export function edgePoints(track: Track, dir: Dir, inset: number, steps = 56): Point[] {
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = inset + t * (1 - 2 * inset);
    out.push({ x: dir === 'right' ? x : 1 - x, y: EDGE_TOP + EDGE_SPAN * sag(track, t) });
  }
  return out;
}

const n = (v: number) => String(Math.round(v * 100) / 100);

/** 点の列を SVG のパスにする。幅と高さに合わせて引き伸ばす */
export const toPath = (points: readonly Point[], width: number, height: number) =>
  points.map((p, i) => `${i ? 'L' : 'M'}${n(p.x * width)} ${n(p.y * height)}`).join('');

/** 境目の上側（前の区画の色で塗る部分）の輪郭 */
export function abovePath(points: readonly Point[], width: number, height: number): string {
  const sorted = points[0].x < points[points.length - 1].x ? points : [...points].reverse();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const line = [{ x: 0, y: first.y }, ...sorted, { x: 1, y: last.y }];
  return `${toPath(line, width, height)}L${width} -2L0 -2Z`;
}

/** 記事の id から、その記事だけのレールの形を決める */
export function knobsFromText(text: string): number[] {
  let seed = 2166136261;
  for (const c of text) seed = Math.imul(seed ^ c.codePointAt(0)!, 16777619) >>> 0;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  next();
  // 越えられない山にならないよう、出発点より十分に低い範囲で決める
  return [0.35 + next() * 0.45, 0.3 + next() * 0.75, 0.1 + next() * 0.5, 0.25 + next() * 0.4];
}

export const trackFromText = (text: string) => trackFromKnobs(knobsFromText(text));

/** つまみの高さを音の高さにする。高いつまみほど高い音（五音音階なので、どの形でも濁らない） */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
export function pitch(height: number): number {
  const k = (Math.min(Math.max(height, MIN_Y), MAX_Y) - MIN_Y) / (MAX_Y - MIN_Y);
  return 392 * 2 ** (SCALE[Math.round(k * (SCALE.length - 1))] / 12);
}
