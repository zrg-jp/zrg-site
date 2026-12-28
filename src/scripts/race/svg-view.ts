import { START_Y, WIDTH, type Track } from '../../lib/track.ts';

/** SVG の座標。1m を 100 とし、上下を返す */
export const VIEW = { left: -25, top: -20, width: 350, height: 185 };
export const px = (x: number) => x * 100;
export const py = (y: number) => (START_Y - y) * 100;

export function trackPath(track: Track): string {
  const last = track.heights.length - 1;
  let d = '';
  for (let i = 0; i <= last; i += 10) {
    d += `${i ? 'L' : 'M'}${px((WIDTH * i) / last).toFixed(1)} ${py(track.heights[i]).toFixed(1)}`;
  }
  return d;
}
