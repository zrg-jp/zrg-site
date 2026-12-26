// 猫を描く。骨組み（src/lib/cat-rig.ts）を画面へ写し、体・頭をそれぞれ 1 つの輪郭に溶け合わせてから、
// 平らな塗り、模様、墨の線の順に重ねる。
import type { Cat } from '../lib/cat.ts';
import { height } from '../lib/cat.ts';
import {
  TAIL_SEGMENT,
  bounce,
  earFlick,
  eyeOpen,
  foot,
  headOf,
  place,
  project,
  punch,
  reach,
  sideOf,
  sway,
  type Head,
  type Rig,
  type Vec,
} from '../lib/cat-rig.ts';
import { WRENCH, type Wrench } from '../lib/cat-wrench.ts';
import { BALL, type Yarn } from '../lib/cat-yarn.ts';
import { blend, outline, oval, type Shape } from '../lib/blob.ts';

export interface Coat {
  fur: string;
  shade: string;
  ginger: string;
  dark: string;
  ink: string;
  pink: string;
  eye: string;
  pupil: string;
  glint: string;
  collar: string;
  bell: string;
  yarn: string;
  yarnShade: string;
  steel: string;
  steelShade: string;
  floor: string;
}

/** 描く範囲（単位）。足もとの原点から、左右、上、下 */
export const FRAME = { side: 92, up: 112, down: 34 };

/** 瞬間移動の煙。足もとから輪になって広がり、薄れる。progress は 0〜1 */
export function drawPuff(g: CanvasRenderingContext2D, progress: number, coat: Coat) {
  const grow = 1 - (1 - progress) * (1 - progress);
  g.save();
  g.globalAlpha = Math.sin(Math.PI * progress) ** 0.6 * 0.9;
  g.fillStyle = coat.fur;
  g.strokeStyle = coat.ink;
  g.lineWidth = 1.6;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4;
    const r = (4 + 6 * (1 - progress)) * (0.8 + 0.4 * ((i * 5) % 3) / 2);
    const x = Math.cos(a) * (6 + grow * 24);
    const y = -14 + Math.sin(a) * (3 + grow * 10) - grow * 6;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  g.restore();
}

/** 体の座標から、足もとを原点とする立体の座標へ */
type At = (f: number, u: number, s: number) => Vec;

/** 線の太さ（輪郭の外側） */
const LINE = 2.5;
/** 体の部品どうしが溶け合う幅 */
const MELT = 6;
const add = (a: Vec, b: Vec, k = 1): Vec => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
/** 向きの足し合わせ */
const sum = (a: Vec, ka: number, b: Vec, kb: number): Vec => ({ x: a.x * ka + b.x * kb, y: a.y * ka + b.y * kb, z: a.z * ka + b.z * kb });
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const between = (a: Vec, b: Vec, k: number): Vec => sum(a, 1 - k, b, k);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function trace(loops: Float32Array[]): Path2D {
  const path = new Path2D();
  for (const p of loops) {
    const n = p.length;
    // 格子の角を消すため、中点を通る曲線でつなぐ
    path.moveTo((p[n - 2] + p[0]) / 2, (p[n - 1] + p[1]) / 2);
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n;
      path.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[j]) / 2, (p[i + 1] + p[j + 1]) / 2);
    }
    path.closePath();
  }
  return path;
}

/** 輪郭のうち、条件に合う所だけの、開いた線 */
function open(loop: Float32Array, wanted: (x: number, y: number) => boolean): Path2D {
  const path = new Path2D();
  const n = loop.length / 2;
  const seen = Array.from({ length: n }, (_, i) => wanted(loop[i * 2], loop[i * 2 + 1]));
  const start = Math.max(seen.indexOf(false), 0);
  let run: number[] = [];
  const flush = () => {
    // 短い切れ端は、点のごみに見えるので描かない
    if (run.length > 6) run.forEach((i, k) => (k ? path.lineTo(loop[i * 2], loop[i * 2 + 1]) : path.moveTo(loop[i * 2], loop[i * 2 + 1])));
    run = [];
  };
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (seen[i]) run.push(i);
    else flush();
  }
  flush();
  return path;
}

const cone = (a: Vec, ar: number, b: Vec, br: number): Shape => {
  const p = project(a);
  const q = project(b);
  return { kind: 'cone', ax: p.x, ay: p.y, ar, bx: q.x, by: q.y, br };
};

export function drawCat(g: CanvasRenderingContext2D, rig: Rig, cat: Cat, coat: Coat, unit: number) {
  const pose = rig.pose;
  const wave = bounce(rig);
  const air = height(cat) / unit;
  const at: At = (f, u, s) => place(rig, f, u, s);
  const rump = at(pose.rumpF - wave.reach * 0.6, pose.rumpU + wave.rump, sway(rig));
  const chest = at(pose.chestF + wave.reach, pose.chestU + wave.chest, 0);
  const head = headOf(rig);
  const tail = tailPoints(rig, at(pose.rumpF - pose.rumpR * 0.72, pose.tailU + wave.rump, 0));
  const legs = legsOf(rig, cat, unit, rump, chest, at);

  drawShadow(g, project(at((pose.rumpF + pose.chestF) / 2 + 2, 0, 0)), mix(23, 27, clamp(pose.haunch, 0, 1)), air, coat);
  g.save();
  g.translate(0, -air);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  // 奥から手前へ。しっぽ、奥の脚、胴と手前の脚、巻いたしっぽの先、首輪、打つ前足、頭。背中を見せている時は、しっぽが最後
  const away = Math.sin(rig.yaw) < -0.35;
  if (!away) drawTail(g, tail, coat);
  for (const l of legs.filter((l) => !l.near && !l.raised).sort((a, b) => a.depth - b.depth)) {
    const path = trace(outline(legShapes(l), 3, 2));
    ink(g, path, coat);
    g.fillStyle = coat.shade;
    g.fill(path);
  }
  drawBody(g, rig, rump, chest, head, legs.filter((l) => l.near && !l.raised), coat, at);
  if (pose.tipWrap > 1.4) {
    // 体に巻いたしっぽは、手前へ回り込んだ所から先を、体の上に描き足す
    const middle = project(rump).depth;
    const from = tail.findIndex((v, i) => i > 0 && project({ ...v, y: rump.y }).depth > middle + 2);
    if (from > 0) drawTail(g, tail, coat, from);
  }
  const neck = sub(head.o, chest);
  drawCollar(g, rig, add(chest, neck, 0.3), neck, pose.chestR * 0.95, coat);
  const yarn = rig.yarn;
  // 毛糸玉は、ページに対する位置で持っている。猫の足もとからの位置に直して描く
  const local = <T extends { x: number; y: number }>(p: T) => ({ x: p.x - cat.x / unit, y: p.y - cat.y / unit });
  if (yarn) {
    g.globalAlpha = clamp(yarn.size * 1.5, 0, 1);
    drawThread(g, yarn.thread.map(local), 2.1, coat);
    g.globalAlpha = 1;
  }
  // 打つ前足は顔より後ろに描き、顔を隠さない
  const arms = legs.filter((l) => l.raised).sort((a, b) => a.depth - b.depth);
  for (const l of arms) drawArm(g, l, coat);
  // くわえたレンチは、顔が手前を向いていれば顔の前、奥を向いていれば頭の後ろ
  const wrench = rig.wrench;
  const front = head.f.z > 0.05;
  if (wrench && !front) drawWrench(g, wrench, coat);
  drawHead(g, rig, head, coat);
  if (wrench && front) {
    // つまみでは、柄の先が相手を向くので、端は口の中に収まる
    drawWrench(g, wrench, coat, !wrench.geared);
    drawLips(g, head, coat);
  }
  if (away) drawTail(g, tail, coat);
  if (yarn) drawYarn(g, yarn, local(yarn), coat);
  g.restore();
}

/** 毛糸。墨の縁を付けて、どの色の区画でも読めるようにする */
function drawThread(g: CanvasRenderingContext2D, points: { x: number; y: number }[], width: number, coat: Coat) {
  const path = new Path2D();
  path.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]];
    path.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
  }
  const end = points[points.length - 1];
  path.lineTo(end.x, end.y);
  g.strokeStyle = coat.ink;
  g.lineWidth = width + 2.2;
  g.stroke(path);
  g.strokeStyle = coat.yarn;
  g.lineWidth = width;
  g.stroke(path);
}

function drawYarn(g: CanvasRenderingContext2D, yarn: Yarn, at: { x: number; y: number }, coat: Coat) {
  g.save();
  g.translate(at.x, at.y);
  g.scale(yarn.size, yarn.size);
  g.fillStyle = coat.ink;
  disc(g, 0, 0, BALL + LINE * 0.8);
  g.fillStyle = coat.yarnShade;
  disc(g, 0, 0, BALL);
  g.beginPath();
  g.arc(0, 0, BALL, 0, 7);
  g.clip();
  g.fillStyle = coat.yarn;
  disc(g, -1.4, -1.6, BALL);
  // 巻いた糸の筋。転がると一緒に回る
  g.rotate(yarn.turn);
  g.strokeStyle = coat.yarnShade;
  g.lineWidth = 1.15;
  for (const [x, y, r, from, to] of STRANDS) {
    g.beginPath();
    g.arc(x, y, r, from, to);
    g.stroke();
  }
  g.restore();
}
/** 斜めに巻いた 3 本と、それを横切る 2 本 */
const STRANDS = [
  [-9, 6, 9, -1.4, 0.3],
  [-9, 6, 12, -1.4, 0.3],
  [-9, 6, 15, -1.4, 0.3],
  [9, 9, 9.5, 3.2, 5],
  [9, 9, 12.5, 3.2, 5],
] as const;

/** レンチの輪郭。口（左）が開き、柄（右）の端は丸い。原点は、はさむ所の真ん中 */
const SPANNER = new Path2D('M-7.6 -4.2A8.7 8.7 0 0 1 6.6 -5.2C8.4 -2.9 10 -2.5 12 -2.5H37A2.9 2.9 0 0 1 37 2.5H12C10 2.5 8.4 2.9 6.6 5.2A8.7 8.7 0 0 1 -7.6 4.2L-6 2.9L1.2 3.5L3.2 0L1.2 -3.5L-6 -2.9Z');

function drawWrench(g: CanvasRenderingContext2D, w: Wrench, coat: Coat, inside = false) {
  if (w.geared) drawNut(g, w, coat);
  g.save();
  g.translate(w.x, w.y);
  g.rotate(w.turn);
  // くわえている所を中心に、口元から伸びて出てくる
  g.translate(w.grip, 0);
  g.scale(w.size, w.size);
  g.translate(-w.grip, 0);
  if (inside) {
    g.beginPath();
    g.rect(-20, -20, 20 + w.grip + 1.5, 40);
    g.clip();
  }
  g.strokeStyle = coat.ink;
  g.lineWidth = LINE * 1.7;
  g.stroke(SPANNER);
  g.fillStyle = coat.steel;
  g.fill(SPANNER);
  g.strokeStyle = coat.steelShade;
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(12, 0);
  g.lineTo(WRENCH.long - 3, 0);
  g.stroke();
  g.restore();
}

/** 歯車の軸のナット。レンチの口にはまり、歯車と一緒に回る */
function drawNut(g: CanvasRenderingContext2D, w: Wrench, coat: Coat) {
  const k = w.fix;
  if (k <= 0) return;
  g.save();
  g.translate(w.x, w.y);
  g.rotate(w.turn);
  g.scale(k, k);
  g.beginPath();
  for (let i = 0; i < 6; i++) g.lineTo(Math.cos((i * Math.PI) / 3) * 5.2 - 1.6, Math.sin((i * Math.PI) / 3) * 5.2);
  g.closePath();
  g.fillStyle = coat.collar;
  g.strokeStyle = coat.ink;
  g.lineWidth = LINE;
  g.stroke();
  g.fill();
  g.restore();
}

/** 影は床に残る。跳ぶと小さくなる */
function drawShadow(g: CanvasRenderingContext2D, at: { x: number; y: number }, spread: number, air: number, coat: Coat) {
  const flat = clamp(1 - air / 70, 0.5, 1);
  g.fillStyle = coat.floor;
  g.beginPath();
  g.ellipse(at.x + 3, at.y + 2, spread * flat, 9.5 * flat, 0, 0, 7);
  g.fill();
}

// --- 脚 ---
interface Leg {
  hind: boolean;
  /** 付け根、膝、足首、つま先 */
  root: Vec;
  bend: Vec;
  end: Vec;
  toe: Vec;
  /** 体の芯から見た奥行き。正なら手前 */
  depth: number;
  near: boolean;
  /** 座って、太ももに隠れている */
  folded: boolean;
  /** 持ち上げて、打っている */
  raised: boolean;
  /** 猫パンチが当たった瞬間の強さ */
  hit: number;
}

function legsOf(rig: Rig, cat: Cat, unit: number, rump: Vec, chest: Vec, at: At): Leg[] {
  const pose = rig.pose;
  const wave = bounce(rig);
  const hit = punch(cat);
  const target = cat.aim;
  return [true, false].flatMap((hind) =>
    [true, false].map((right): Leg => {
      const paw = foot(rig, hind, right);
      const side = right ? 1 : -1;
      const root = hind
        ? at(pose.rumpF + 1 - wave.reach * 0.6, pose.rumpU + wave.rump - 2, side * 5.2)
        : at(pose.chestF + 1.5 + wave.reach, pose.chestU + wave.chest - 3, side * 4.6);
      const knee = hind ? pose.rumpF - 2.5 : pose.chestF + 1.5;
      const depth = project(root).depth - project(hind ? rump : chest).depth;
      const leg: Leg = {
        hind,
        root,
        bend: at((knee + paw.f) * 0.5, paw.u + mix(pose.rumpU, 4, 0.55), mix(side * 5, paw.s, 0.6)),
        end: at(paw.f, paw.u + 3.6, paw.s),
        toe: at(paw.f + 2.6, paw.u + 3.2, paw.s),
        depth,
        near: depth > -0.6,
        folded: hind && pose.haunch > 0.55,
        raised: false,
        hit: 0,
      };
      if (!target || hind || hit?.right !== right) return leg;
      const aim = { x: (target.x - cat.x) / unit, y: (target.y - cat.y) / unit };
      return { ...leg, ...reach(leg, hit, aim, cat.face), near: true, raised: true, hit: hit.hit };
    }),
  );
}

const legShapes = (l: Leg): Shape[] =>
  l.folded
    ? [cone(l.end, 4.4, l.toe, 4)]
    : [cone(l.root, 5.4, l.bend, 4.5), cone(l.bend, 4.5, l.end, 3.9), cone(l.end, 4.2, l.toe, 4)];

/** 体の前に出した前足 */
function drawArm(g: CanvasRenderingContext2D, l: Leg, coat: Coat) {
  const path = trace(outline(legShapes(l), 3, 1.8));
  const root = project(l.root);
  // 付け根には線を引かず、体へ溶かす
  const beyond = new Path2D();
  beyond.rect(-FRAME.side, -FRAME.up, FRAME.side * 2, FRAME.up + FRAME.down);
  beyond.arc(root.x, root.y, 6.4 + LINE, 0, 7);
  g.save();
  g.clip(beyond, 'evenodd');
  ink(g, path, coat);
  g.fillStyle = coat.fur;
  g.fill(path);
  g.restore();
  const tip = project(l.toe);
  const elbow = project(l.bend);
  if (l.hit > 0) impact(g, tip.x, tip.y, Math.atan2(tip.y - elbow.y, tip.x - elbow.x), l.hit, coat);
}

// --- 胴。手前の脚まで含めて、1 つの輪郭にする ---
function drawBody(g: CanvasRenderingContext2D, rig: Rig, rump: Vec, chest: Vec, head: Head, legs: Leg[], coat: Coat, at: At) {
  const pose = rig.pose;
  const thighs = [1, -1].map((s) => at(pose.rumpF + 4, pose.rumpU - 2, s * 7.5));
  const thick = 8.8 * pose.haunch;
  const shapes: Shape[] = [
    cone(rump, pose.rumpR, chest, pose.chestR),
    cone(chest, pose.chestR * 0.86, add(head.o, head.f, -4), 8),
    ...legs.flatMap(legShapes),
    ...(pose.haunch > 0.05 ? thighs.map((t) => cone(t, thick, t, thick)) : []),
  ];
  const body = trace(outline(shapes, MELT, 2));
  ink(g, body, coat);
  g.save();
  g.clip(body);
  volume(g, body, coat, 2.4);
  bodyMarks(g, rump, chest, coat, at);
  g.strokeStyle = coat.ink;
  if (pose.haunch > 0.3) {
    // 座った太ももの丸み
    const thigh = thighs.map(project).sort((a, b) => b.depth - a.depth)[0];
    const turn = Math.cos(rig.yaw);
    const from = turn > 0 ? -2.3 : -0.8;
    g.globalAlpha = clamp((pose.haunch - 0.3) * 2, 0, 1);
    g.lineWidth = LINE * 0.72;
    g.beginPath();
    g.arc(thigh.x, thigh.y, 8.6, from, from + 1.75 + Math.abs(turn) * 0.3);
    g.stroke();
    g.globalAlpha = 1;
  }
  legLines(g, legs, blend(shapes, MELT));
  g.restore();
}

/** 胴の中に見える、手前の脚の線。付け根は体へ溶かして消し、脚が交わる時は手前の脚に隠す */
function legLines(g: CanvasRenderingContext2D, legs: Leg[], body: (x: number, y: number) => number) {
  const rank = (l: Leg) => l.depth + (l.hind ? 0 : 4);
  const order = [...legs].sort((a, b) => rank(a) - rank(b));
  const fields = order.map((l) => blend(legShapes(l), 3));
  g.lineWidth = LINE * 0.85;
  for (const [i, l] of order.entries()) {
    if (l.folded) continue;
    const root = project(l.root);
    const gone = l.hind ? 10.5 : 8;
    const seen = (x: number, y: number) =>
      (x - root.x) ** 2 + (y - root.y) ** 2 > gone * gone && body(x, y) < -0.9 && fields.every((f, n) => n <= i || f(x, y) > 0);
    for (const loop of outline(legShapes(l), 3, 2)) g.stroke(open(loop, seen));
  }
}

function ink(g: CanvasRenderingContext2D, path: Path2D, coat: Coat) {
  g.strokeStyle = coat.ink;
  g.lineWidth = LINE * 2;
  g.stroke(path);
}

/** 塗りと、右下の縁の薄い影。光は左上から当たる */
function volume(g: CanvasRenderingContext2D, path: Path2D, coat: Coat, size: number) {
  g.fillStyle = coat.shade;
  g.fill(path);
  g.save();
  g.translate(-size, -size * 1.1);
  g.fillStyle = coat.fur;
  g.fill(path);
  g.restore();
}

/** 体の表面に貼りつく丸い模様。裏を向くと消える。around は、縁を回り込んでも見える度合い */
function patch(g: CanvasRenderingContext2D, c: Vec, normal: Vec, r: number, color: string, squeeze = 1, around = 0.05) {
  const n = Math.hypot(normal.x, normal.y, normal.z) || 1;
  const facing = project(normal).depth / n;
  if (facing < 0.02 - around) return;
  const p = project(c);
  const q = project(normal);
  g.save();
  g.translate(p.x, p.y);
  g.rotate(Math.atan2(q.y, q.x));
  g.scale(Math.min(1, facing * 0.9 + around), squeeze);
  g.fillStyle = color;
  g.beginPath();
  g.arc(0, 0, r, 0, 7);
  g.fill();
  g.restore();
}

function bodyMarks(g: CanvasRenderingContext2D, rump: Vec, chest: Vec, coat: Coat, at: At) {
  const o = at(0, 0, 0);
  const side = sub(at(0, 0, 1), o);
  const spine = sub(chest, rump);
  const l = Math.hypot(spine.x, spine.y, spine.z) || 1;
  const along = { x: spine.x / l, y: spine.y / l, z: spine.z / l };
  // 背中の向き。背骨と真横に直交する
  let back = {
    x: side.y * along.z - side.z * along.y,
    y: side.z * along.x - side.x * along.z,
    z: side.x * along.y - side.y * along.x,
  };
  if (back.y < 0) back = { x: -back.x, y: -back.y, z: -back.z };
  const spot = (k: number, up: number, out: number) => {
    const normal = sum(back, up, side, out);
    return { c: add(between(rump, chest, k), normal, 9), normal };
  };
  const saddle = spot(0.72, 0.8, 0.62);
  patch(g, saddle.c, saddle.normal, 8.2, coat.ginger, 0.95);
  const hip = spot(0.02, 0.72, 0.5);
  patch(g, hip.c, hip.normal, 7.6, coat.dark);
  const left = spot(0.3, 0.75, -0.72);
  patch(g, left.c, left.normal, 9.5, coat.ginger, 1.1);
}

/** しっぽの節の位置。床より下へは行かない */
function tailPoints(rig: Rig, root: Vec): Vec[] {
  const points = [root];
  for (const node of rig.tail) {
    const p = points[points.length - 1];
    const flat = Math.cos(node.e) * TAIL_SEGMENT;
    points.push({
      x: p.x + Math.cos(node.a) * flat,
      y: Math.max(3.4, p.y + Math.sin(node.e) * TAIL_SEGMENT),
      z: p.z + Math.sin(node.a) * flat,
    });
  }
  return points;
}

/** from 番目の節から先を描く。途中から描く時は、切り口に線を出さない */
function drawTail(g: CanvasRenderingContext2D, points: Vec[], coat: Coat, from = 0) {
  const q = points.map(project);
  const end = q.length - 1;
  const curve = (start: number) => {
    const path = new Path2D();
    path.moveTo(q[start].x, q[start].y);
    for (let i = start; i < end; i++) {
      const [a, b, c, d] = [q[Math.max(i - 1, 0)], q[i], q[i + 1], q[Math.min(i + 2, end)]];
      path.bezierCurveTo(b.x + (c.x - a.x) / 6, b.y + (c.y - a.y) / 6, c.x - (d.x - b.x) / 6, c.y - (d.y - b.y) / 6, c.x, c.y);
    }
    return path;
  };
  const width = 6;
  const whole = curve(from);
  g.save();
  g.strokeStyle = g.fillStyle = coat.ink;
  g.lineWidth = width + LINE * 2;
  if (from) g.lineCap = 'butt';
  g.stroke(whole);
  disc(g, q[end].x, q[end].y, width / 2 + LINE);
  g.restore();
  g.strokeStyle = coat.ginger;
  g.lineWidth = width;
  g.stroke(whole);
  g.strokeStyle = coat.dark;
  g.stroke(curve(Math.max(end - 3, from)));
}

function drawCollar(g: CanvasRenderingContext2D, rig: Rig, c: Vec, axis: Vec, r: number, coat: Coat) {
  const n = Math.hypot(axis.x, axis.y, axis.z) || 1;
  const up = { x: axis.x / n, y: axis.y / n, z: axis.z / n };
  const side = { x: -Math.sin(rig.yaw), y: 0, z: Math.cos(rig.yaw) };
  const fore = { x: side.y * up.z - side.z * up.y, y: side.z * up.x - side.x * up.z, z: side.x * up.y - side.y * up.x };
  const sign = fore.x * Math.cos(rig.yaw) + fore.z * Math.sin(rig.yaw) < 0 ? -1 : 1;
  const ring = (a: number) => add(add(c, fore, Math.cos(a) * r * sign), side, Math.sin(a) * r);
  const mid = project(c).depth;
  const path = new Path2D();
  let pen = false;
  for (let i = 0; i <= 40; i++) {
    const p = project(ring((i / 40) * Math.PI * 2 + rig.yaw - Math.PI / 2 + Math.PI));
    if (p.depth < mid - 0.5) {
      pen = false;
      continue;
    }
    if (pen) path.lineTo(p.x, p.y);
    else path.moveTo(p.x, p.y);
    pen = true;
  }
  g.strokeStyle = coat.ink;
  g.lineWidth = 4 + LINE * 1.3;
  g.stroke(path);
  g.strokeStyle = coat.collar;
  g.lineWidth = 3.6;
  g.stroke(path);
  const bell = add(add(ring(0), fore, 1.5 * sign), up, -3.4);
  const p = project(bell);
  if (p.depth < mid - 1) return;
  g.fillStyle = coat.ink;
  disc(g, p.x, p.y, 3.9 + LINE * 0.65);
  g.fillStyle = coat.bell;
  disc(g, p.x, p.y, 3.9);
  g.fillStyle = 'rgb(255 255 255 / 0.85)';
  disc(g, p.x - 1.1, p.y - 1.2, 1);
}

function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
}

// --- 頭 ---
const SKULL = { f: 13.2, u: 13, s: 16.2 };

function drawHead(g: CanvasRenderingContext2D, rig: Rig, h: Head, coat: Coat) {
  const on = (f: number, u: number, s: number) => add(add(add(h.o, h.f, f), h.u, u), h.s, s);
  const p = (f: number, u: number, s: number) => project(on(f, u, s));
  const o = project(h.o);
  const axis = (v: Vec, r: number): [number, number] => {
    const q = project(v);
    return [q.x * r, q.y * r];
  };
  const skull = oval(o.x, o.y, [axis(h.f, SKULL.f), axis(h.u, SKULL.u), axis(h.s, SKULL.s)]);
  const jaw = p(4.5, -4.5, 0);
  const cheeks: Shape[] = [
    ...[1, -1].map((s) => {
      const c = p(4, -5, s * 8);
      return { kind: 'cone', ax: c.x, ay: c.y, ar: 7.4, bx: c.x, by: c.y, br: 7.4 } as const;
    }),
    { kind: 'cone', ax: jaw.x, ay: jaw.y, ar: 8, bx: jaw.x, by: jaw.y, br: 8 + rig.pose.mouth * 1.5 },
  ];
  const ears = ([1, -1] as const).map((s) => {
    const flick = earFlick(rig, s);
    const back = clamp(rig.pose.ears + flick * 0.35, -0.3, 1);
    const tip = [mix(1, -8, back), mix(23.5, 17.5, back) + flick, s * (mix(12.5, 16.5, back) + flick * 2.5)] as const;
    const inner = [5.5, 10.5, s * 3.6] as const;
    const outer = [-5.5, 5.5, s * 14] as const;
    const [a, b, c] = [p(...inner), p(...outer), p(...tip)];
    const facing = h.f.z + s * h.s.z * 0.35;
    return { s, tri: [a.x, a.y, b.x, b.y, c.x, c.y] as const, facing, depth: (a.depth + b.depth) / 2, inner, outer, tip };
  });
  const whole = trace(outline([skull, ...cheeks, ...ears.map((e): Shape => ({ kind: 'tri', p: e.tri, r: 1.8 }))], 5, 1.6));
  const face = trace(outline([skull, ...cheeks], 5, 1.8));
  ink(g, whole, coat);
  g.save();
  g.clip(whole);
  volume(g, whole, coat, 2.2);

  const furOf = (s: number) => (s > 0 ? coat.ginger : coat.dark);
  const paintEar = (e: (typeof ears)[number]) => {
    const [ax, ay, bx, by, cx, cy] = e.tri;
    g.fillStyle = g.strokeStyle = furOf(e.s);
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
    g.lineTo(cx, cy);
    g.closePath();
    g.fill();
    g.stroke();
    if (e.facing < 0.12) return;
    // 耳の内側
    const inside = (k: number, v: readonly [number, number, number]) => {
      const m = [0, 1, 2].map((i) => (e.inner[i] + e.outer[i] + e.tip[i]) / 3);
      return p(mix(m[0], v[0], k) + 0.5, mix(m[1], v[1], k) - 0.4, mix(m[2], v[2], k));
    };
    const [i, j, k] = [inside(0.5, e.inner), inside(0.5, e.outer), inside(0.62, e.tip)];
    g.fillStyle = g.strokeStyle = coat.pink;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(i.x, i.y);
    g.lineTo(j.x, j.y);
    g.lineTo(k.x, k.y);
    g.closePath();
    g.fill();
    g.stroke();
  };
  const [back, fore] = [...ears].sort((a, b) => a.depth - b.depth);
  const depth = o.depth;
  for (const e of [back, fore]) if (e.depth < depth + 2) paintEar(e);
  g.save();
  g.clip(face);
  g.fillStyle = coat.shade;
  g.fill(face);
  g.translate(-2.2, -2.4);
  g.fillStyle = coat.fur;
  g.fill(face);
  g.restore();
  // 三毛の、頭の模様。右耳は橙、左耳は墨
  const mark = (f: number, u: number, s: number, r: number, color: string, squeeze: number) =>
    patch(g, on(f * SKULL.f, u * SKULL.u, s * SKULL.s), add(sum(h.f, f, h.u, u), h.s, s), r, color, squeeze, 0.35);
  mark(0.2, 0.74, 0.62, 9.6, coat.ginger, 1);
  mark(0.05, 0.74, -0.68, 8.4, coat.dark, 1);
  for (const e of [back, fore]) if (e.depth >= depth + 2) paintEar(e);

  drawFace(g, rig, h, coat, on);
  g.restore();
  if (h.f.z > 0.1) whiskers(g, h, coat, on);
}

/** 頭の表面に貼りついた、小さな絵。面の傾きに合わせてつぶれる */
function decal(g: CanvasRenderingContext2D, h: Head, c: Vec, yaw: number, paint: () => void) {
  const normal = sum(h.f, Math.cos(yaw), h.s, Math.sin(yaw));
  const facing = project(normal).depth;
  if (facing < 0.14) return;
  const side = sum(h.s, Math.cos(yaw), h.f, -Math.sin(yaw));
  const [a, b, q] = [project(side), project(h.u), project(c)];
  g.save();
  g.globalAlpha *= clamp((facing - 0.14) * 7, 0, 1);
  // 正面の顔では、猫の右手側が画面の左に来る。左右を画面の向きにそろえる
  g.transform(-a.x, -a.y, -b.x, -b.y, q.x, q.y);
  paint();
  g.restore();
}

function drawFace(g: CanvasRenderingContext2D, rig: Rig, h: Head, coat: Coat, on: (f: number, u: number, s: number) => Vec) {
  const yawn = clamp(rig.pose.mouth, 0, 1);
  for (const s of [1, -1] as const) {
    const a = s * 0.5;
    const c = on(Math.cos(a) * SKULL.f, -1.2, Math.sin(a) * SKULL.s * 0.98);
    const open = eyeOpen(rig, s === sideOf(rig));
    decal(g, h, c, a * 0.8, () => {
      g.fillStyle = g.strokeStyle = coat.ink;
      if (open < 0.2) {
        // 閉じた目。眠っている時は下向きの弧、あくびの時は上向きの弧
        g.lineWidth = 1.5;
        g.beginPath();
        if (yawn > 0.4) g.arc(0, 2.6, 3.4, Math.PI * 1.15, Math.PI * 1.85);
        else g.arc(0, -1.6, 3.3, Math.PI * 0.14, Math.PI * 0.86);
        g.stroke();
        return;
      }
      // 半目は、下まぶたを残して丸いままつぶす。まぶたを水平に切ると、怒った顔に見える
      const wide = clamp(rig.pose.wide, 0, 1);
      const ew = 3.3 + (1 - open) * 0.4 + wide * 0.75;
      const eh = (4.4 + wide * 0.55) * (0.22 + 0.78 * open);
      g.translate(0, (4.4 - eh) * 0.35);
      const oval = (w: number, h: number) => {
        g.beginPath();
        g.ellipse(0, 0, w, Math.max(h, 0.3), 0, 0, 7);
        g.fill();
      };
      oval(ew, eh);
      if (coat.eye !== coat.ink && open > 0.5) {
        // 夜は、琥珀色の目に縦長の瞳。等倍でも光って見えるよう、瞳を細くする
        g.fillStyle = coat.eye;
        oval(ew - 0.2, eh - 0.25);
        g.fillStyle = coat.pupil;
        oval(ew - 1.9, eh - 1.5);
      }
      g.fillStyle = coat.glint;
      disc(g, -1, -eh * 0.36, (1.3 + wide * 0.35) * Math.min(1, open + 0.2));
    });
  }
  // 鼻と口
  decal(g, h, on(SKULL.f + 0.6, -4.6, 0), 0, () => {
    g.fillStyle = coat.pink;
    g.strokeStyle = coat.ink;
    if (yawn > 0.12) {
      g.fillStyle = coat.ink;
      g.beginPath();
      g.ellipse(0, 3.6 + yawn * 1.4, 1.6 + yawn * 2.6, 0.8 + yawn * 4.2, 0, 0, 7);
      g.fill();
      g.fillStyle = coat.pink;
      g.beginPath();
      g.ellipse(0, 5.4 + yawn * 1.8, 1 + yawn * 1.6, 0.4 + yawn * 2, 0, 0, 7);
      g.fill();
    } else {
      return muzzle(g, coat);
    }
    nose(g, coat);
  });
}

function nose(g: CanvasRenderingContext2D, coat: Coat) {
  g.fillStyle = coat.pink;
  g.beginPath();
  g.moveTo(-1.9, -0.6);
  g.quadraticCurveTo(0, -1.3, 1.9, -0.6);
  g.quadraticCurveTo(1, 1.5, 0, 1.8);
  g.quadraticCurveTo(-1, 1.5, -1.9, -0.6);
  g.fill();
}

/** 閉じた口と鼻 */
function muzzle(g: CanvasRenderingContext2D, coat: Coat) {
  g.strokeStyle = coat.ink;
  g.lineWidth = 1.15;
  g.beginPath();
  g.moveTo(-3.2, 2.3);
  g.quadraticCurveTo(-1.7, 4.2, 0, 2);
  g.quadraticCurveTo(1.7, 4.2, 3.2, 2.3);
  g.stroke();
  nose(g, coat);
}

/** くわえた物の上にかぶさる、上くちびると鼻 */
function drawLips(g: CanvasRenderingContext2D, h: Head, coat: Coat) {
  g.fillStyle = coat.fur;
  for (const s of [1, -1]) {
    const lip = project(add(add(add(h.o, h.f, 11.2), h.u, -5), h.s, s * 2.2));
    disc(g, lip.x, lip.y, 2.9);
  }
  decal(g, h, add(add(h.o, h.f, SKULL.f + 0.8), h.u, -4.2), 0, () => muzzle(g, coat));
}

function whiskers(g: CanvasRenderingContext2D, h: Head, coat: Coat, on: (f: number, u: number, s: number) => Vec) {
  g.strokeStyle = coat.ink;
  g.lineWidth = 0.9;
  for (const s of [1, -1]) {
    const facing = project(sum(h.f, 0.5, h.s, s * 0.85)).depth;
    if (facing < 0) continue;
    for (const [u, rise] of [[-4.6, 1.2], [-7, -1.8]]) {
      const a = project(on(9, u, s * 11.5));
      const b = project(on(5.5, u + rise, s * 21));
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
    }
  }
}

/** 猫パンチが当たった印。前足の先で 3 本の線がはじける */
function impact(g: CanvasRenderingContext2D, x: number, y: number, dir: number, k: number, coat: Coat) {
  g.strokeStyle = coat.bell;
  g.lineWidth = 2.4 * Math.min(1, k * 2);
  const near = 7 + (1 - k) * 5;
  const far = near + 5.5 * Math.min(1, k * 1.8);
  for (const a of [-0.75, 0, 0.75]) {
    g.beginPath();
    g.moveTo(x + Math.cos(dir + a) * near, y + Math.sin(dir + a) * near);
    g.lineTo(x + Math.cos(dir + a) * far, y + Math.sin(dir + a) * far);
    g.stroke();
  }
}
