import { END_Y, START_Y, WIDTH, type Track } from '../../lib/track.ts';
import type { BallState, RaceView, Scene, ToolName } from './view.ts';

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

/** 道具の名札の位置。つまみや名札どうしが重ならないよう、3D と同じく模型の左の余白に縦に並べる */
export const TOOL_PLACE: Record<ToolName, { x: number; y: number }> = {
  tape: { x: -0.34, y: 0.84 },
  spanner: { x: -0.34, y: 0.48 },
  driver: { x: -0.34, y: 0.12 },
};

/** 3D を読み込む前と、WebGL が使えない環境で使う */
export function createSvgView(svg: SVGSVGElement): RaceView {
  const get = (name: string) => svg.querySelector<SVGElement>(`[data-svg="${name}"]`)!;
  const parts = {
    mine: get('mine'),
    mineBall: get('mine-ball'),
    straightBall: get('straight-ball'),
    trail: get('trail'),
    ghost: get('ghost'),
    knobs: [...svg.querySelectorAll<SVGElement>('[data-svg="knob"]')],
  };
  const place = (el: SVGElement, b: BallState) => {
    el.setAttribute('cx', String(px(b.x)));
    el.setAttribute('cy', String(py(b.y) - 8));
  };
  const project = (x: number, y: number) => {
    const box = svg.getBoundingClientRect();
    const k = Math.min(box.width / VIEW.width, box.height / VIEW.height);
    return {
      left: box.width / 2 + (px(x) - VIEW.left - VIEW.width / 2) * k,
      top: box.height / 2 + (py(y) - VIEW.top - VIEW.height / 2) * k,
    };
  };
  return {
    update(scene: Scene) {
      if (scene.ghost) parts.ghost.setAttribute('d', trackPath(scene.ghost));
      else parts.ghost.removeAttribute('d');
      parts.mine.setAttribute('d', trackPath(scene.mine));
      if (scene.mineBall.x < WIDTH) parts.mineBall.removeAttribute('visibility');
      place(parts.mineBall, scene.mineBall);
      place(parts.straightBall, scene.straightBall);
      parts.knobs.forEach((k, i) => k.setAttribute('cy', String(py(scene.knobs[i]))));
      parts.trail.setAttribute(
        'd',
        [...scene.straightTrail, ...scene.mineTrail].map((b) => `M${px(b.x)} ${py(b.y) - 8}h.01`).join(''),
      );
    },
    project,
    toolAt: (tool) => project(TOOL_PLACE[tool].x, TOOL_PLACE[tool].y),
    outlet: () => project(WIDTH + 0.27, END_Y + 0.08),
    ring() {},
    highlight() {},
    use: () => Promise.resolve(),
    leave: () => parts.mineBall.setAttribute('visibility', 'hidden'),
    mark() {},
  };
}
