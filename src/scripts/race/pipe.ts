// ADR-20261223-1216
// ゴールの鐘とページの最初のレールをつなぐ筒の描画。3D でも図でも、鐘の位置に合わせて形を決め直す。
import { beside, chutePath, fromEnd, lengthOf } from '../../lib/chute.ts';
import { toPath, type Point } from '../../lib/curve.ts';
import { chute, emit } from '../garage.ts';

/** 継ぎ目の輪の間隔と太さ。ほかの筒（global.css の .tube）と同じ */
const RING = 144;
const RING_WIDTH = 6;
/** 口金の高さ。下は、レールの丸い端と枕木が隠れるだけ上へ伸ばす */
const CAP = { mouth: [-6, 6], end: [-10, 6] } as const;

/** CSS が決めた枠の右端が落ちる線、下端が最初のレールの入口、線の太さが筒の太さになる */
export function measurePipe(svg: SVGSVGElement, floor: number) {
  const get = (name: string) => svg.querySelector<SVGElement>(`[data-pipe="${name}"]`)!;
  const parts = {
    shadow: get('shadow'),
    glass: get('glass'),
    dim: get('dim'),
    ring: get('ring'),
    shine: get('shine'),
    wall: get('wall'),
  };
  const line = (points: readonly Point[]) => toPath(points, 1, 1);

  // カメラが動いても、筒の枠はページ上で動かない
  const box = svg.getBoundingClientRect();
  const left = box.left + scrollX;
  const top = box.top + scrollY;
  const width = parseFloat(getComputedStyle(svg).strokeWidth);
  let previous: Point | undefined;

  /** mouth は鐘の背中、floor は操作パネルの上端。どちらもページ左上からの px */
  return (mouth: { left: number; top: number }) => {
    // スタイルが届く前など、大きさが決まらない間は敷かない
    if (!box.width || !Number.isFinite(width) || width <= 0) return;
    const from = { x: mouth.left - left, y: mouth.top - top };
    if (previous?.x === from.x && previous.y === from.y) return;
    previous = from;
    const { points, fall } = chutePath(from, box.width, box.height, width * 1.9, floor - top - width / 2);
    const half = width / 2;
    const length = lengthOf(points);

    parts.glass.setAttribute('d', line(points));
    parts.shadow.setAttribute('d', line(points.slice(0, fall + 1)));
    parts.dim.setAttribute('d', line(beside(points, 5 - half)) + line(beside(points, half - 5)));
    parts.wall.setAttribute('d', line(beside(points, 1 - half)) + line(beside(points, half - 1)));
    // 光は左上から当たるので、下りでは上側、落ちる所では左側に筋を入れる
    const lower = beside(points, 8.5 - half).slice(fall);
    parts.shine.setAttribute('d', line(beside(points, half - 8.5).slice(0, fall - 6)) + line(lower));
    let rings = '';
    for (let s = RING; s < length - RING / 4; s += RING) {
      const p = fromEnd(points, length - s);
      rings += line([
        { x: p.x + p.dy * half, y: p.y - p.dx * half },
        { x: p.x - p.dy * half, y: p.y + p.dx * half },
      ]);
    }
    parts.ring.setAttribute('d', rings);
    parts.ring.style.strokeWidth = `${RING_WIDTH}px`;
    for (const name of ['mouth', 'end'] as const) {
      const cap = get(name);
      const [top, bottom] = CAP[name];
      const p = fromEnd(points, name === 'mouth' ? length : 0);
      const turn = (Math.atan2(p.dy, p.dx) * 180) / Math.PI - 90;
      for (const [k, v] of Object.entries({ x: -half - 6, y: top, width: width + 12, height: bottom - top, rx: 6 })) cap.setAttribute(k, String(v));
      cap.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${turn.toFixed(2)})`);
    }

    chute.fall = fall;
    chute.points = points.map((p) => ({ x: p.x + left, y: p.y + top }));
    emit('pipe', null);
  };
}
