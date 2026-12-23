// Work の区画の色と、球の進む向き。1 つ上の区画の色と向きを順に受け継ぐ。
import type { Dir } from '../lib/curve.ts';
import type { BenchName } from './site.ts';

export const benchColor: Record<BenchName, string> = {
  orrery: 'booth',
  phone: 'blue',
  btw: 'teal',
  glyphs: 'yellow',
};
export const flip = (dir: Dir): Dir => (dir === 'left' ? 'right' : 'left');
