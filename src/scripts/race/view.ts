import type { Track } from '../../lib/track.ts';

export interface BallState {
  x: number;
  y: number;
  /** 転がった距離 */
  s: number;
}

export interface Scene {
  mine: Track;
  straight: Track;
  /** テープで壁に残した形 */
  ghost: Track | null;
  knobs: readonly number[];
  mineBall: BallState;
  straightBall: BallState;
  /** 0.1 秒ごとの位置 */
  mineTrail: BallState[];
  straightTrail: BallState[];
}

export type ToolName = 'spanner' | 'driver' | 'tape';

/** レースの見せ方。3D と SVG で同じ約束を守る */
export interface RaceView {
  update(scene: Scene): void;
  /** レールの座標を、ステージ要素の左上からの px に直す */
  project(x: number, y: number): { left: number; top: number };
  /** 道具の名札を付ける位置。ステージ要素の左上からの px */
  toolAt(tool: ToolName): { left: number; top: number };
  /** 青いレールの鐘の背中。ページへ続く筒の口を付ける位置。ステージ要素の左上からの px */
  outlet(): { left: number; top: number };
  /** 手前のレールの鐘なら 0、直線の鐘なら 1 */
  ring(which: 0 | 1): void;
  highlight(knob: number | null): void;
  /** 道具を壁から外し、つまみの所で使う。使い終わりに resolve する */
  use(tool: ToolName, knob: number): Promise<void>;
  /** ゴールした球を、鐘の中へ送り込む。続きはページの球が筒の中を通る */
  leave(): void;
  /** 球に書く 1 文字 */
  mark(letter: string): void;
}
