// ADR-20261226-1609
// ADR-20261223-0447
import {
  AmbientLight,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Raycaster,
  RepeatWrapping,
  Scene as World,
  Shape,
  SphereGeometry,
  SpotLight,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { END_Y, heightAt, KNOB_X, START_Y, WIDTH, type Track } from '../../lib/track.ts';
import { cssVar, isCalm, isNight, onLight, watchVisible } from '../env.ts';
import { name, on } from '../garage.ts';
import { run } from '../ticker.ts';
import type { BallState, RaceView, Scene, ToolName } from './view.ts';

const BALL = 0.085;
const RAIL = 0.02;
const GAUGE = 0.05;
const Z_MINE = 0.62;
const Z_STRAIGHT = 0.26;
/** 鐘の中へ転がり込む速さ（m/秒） */
const LEAVE_SPEED = 3;
const RINGS = 150;
const SIDES = 8;
/** 手前の鐘の背中に付く、ページへ続く筒の口の横位置（m） */
const OUTLET = WIDTH + 0.4;
/** 画面に必ず収める範囲（m） */
const FRAME = { left: -0.36, right: 3.44, bottom: -0.08, top: 1.72 };

/** xy 平面の曲線に沿う管。つまみを動かすたびに頂点だけを書き換える */
class RailTube {
  readonly mesh: Mesh;
  private readonly position: BufferAttribute;
  private readonly normal: BufferAttribute;
  constructor(
    material: MeshStandardMaterial,
    private readonly z: number,
  ) {
    const geometry = new BufferGeometry();
    const count = (RINGS + 1) * SIDES;
    this.position = new BufferAttribute(new Float32Array(count * 3), 3);
    this.normal = new BufferAttribute(new Float32Array(count * 3), 3);
    const index: number[] = [];
    for (let i = 0; i < RINGS; i++) {
      for (let j = 0; j < SIDES; j++) {
        const a = i * SIDES + j;
        const b = i * SIDES + ((j + 1) % SIDES);
        index.push(a, a + SIDES, b, b, a + SIDES, b + SIDES);
      }
    }
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('normal', this.normal);
    geometry.setIndex(index);
    this.mesh = new Mesh(geometry, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }
  shape(track: Track) {
    for (let i = 0; i <= RINGS; i++) {
      const p = along(track, i / RINGS);
      for (let j = 0; j < SIDES; j++) {
        const a = (j / SIDES) * Math.PI * 2;
        const n = Math.cos(a);
        const nz = -Math.sin(a);
        const k = i * SIDES + j;
        this.normal.setXYZ(k, p.nx * n, p.ny * n, nz);
        this.position.setXYZ(k, p.x + p.nx * n * RAIL, p.y + p.ny * n * RAIL, this.z + nz * RAIL);
      }
    }
    this.position.needsUpdate = true;
    this.normal.needsUpdate = true;
  }
}

/** 壁に貼ったテープ。残した形を、帯で見せる */
class Ribbon {
  readonly mesh: Mesh;
  private readonly position: BufferAttribute;
  constructor(material: MeshStandardMaterial) {
    const geometry = new BufferGeometry();
    this.position = new BufferAttribute(new Float32Array((RINGS + 1) * 6), 3);
    const normal = new Float32Array((RINGS + 1) * 6);
    for (let i = 2; i < normal.length; i += 3) normal[i] = 1;
    const index: number[] = [];
    for (let i = 0; i < RINGS; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('normal', new BufferAttribute(normal, 3));
    geometry.setIndex(index);
    this.mesh = new Mesh(geometry, material);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  shape(track: Track) {
    for (let i = 0; i <= RINGS; i++) {
      const p = along(track, i / RINGS);
      this.position.setXYZ(i * 2, p.x + p.nx * 0.035, p.y + p.ny * 0.035, 0.012);
      this.position.setXYZ(i * 2 + 1, p.x - p.nx * 0.035, p.y - p.ny * 0.035, 0.012);
    }
    this.position.needsUpdate = true;
  }
}

/** ビリヤードの球のように、白い丸の中へ 1 文字を書く */
function ballSkin(letter: string, gold: boolean): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = gold ? '#f2b632' : '#e23b22';
  g.fillRect(0, 0, 1024, 512);
  // 球の赤道で、縦横の比が 1 対 1 になる。手前と奥の 2 か所に書く
  for (const x of [256, 768]) {
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(x, 256, 96, 0, 7);
    g.fill();
    g.fillStyle = '#16181b';
    g.font = "400 150px 'WDXL Lubrifont JP N', 'IBM Plex Sans JP', sans-serif";
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(letter, x, 264, 150);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** 道のりの割合 t にある点と、上向きの法線 */
function along(track: Track, t: number) {
  const { heights, distance, length } = track;
  const target = t * length;
  let lo = 0;
  let hi = distance.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (distance[mid] <= target) lo = mid;
    else hi = mid;
  }
  const dx = WIDTH / (heights.length - 1);
  const ds = distance[hi] - distance[lo];
  const f = (target - distance[lo]) / ds;
  const dy = heights[hi] - heights[lo];
  return { x: (lo + f) * dx, y: heights[lo] + dy * f, nx: -dy / ds, ny: dx / ds };
}

function pegboard(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(255,255,255,1)';
  g.beginPath();
  g.arc(64, 65.2, 4.6, 0, 7);
  g.fill();
  g.fillStyle = '#8a6a50';
  g.beginPath();
  g.arc(64, 64, 4.4, 0, 7);
  g.fill();
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function spannerShape(): Shape {
  // 両端の口を切り欠いたスパナ。原点は吊り穴のある上端
  const s = new Shape();
  s.moveTo(-0.045, -0.2);
  s.lineTo(-0.045, -0.72);
  s.bezierCurveTo(-0.16, -0.78, -0.16, -0.94, -0.075, -1.0);
  s.lineTo(-0.06, -0.86);
  s.lineTo(0.06, -0.86);
  s.lineTo(0.075, -1.0);
  s.bezierCurveTo(0.16, -0.94, 0.16, -0.78, 0.045, -0.72);
  s.lineTo(0.045, -0.2);
  s.bezierCurveTo(0.14, -0.16, 0.14, 0.02, 0.07, 0.07);
  s.lineTo(0.05, -0.05);
  s.lineTo(-0.05, -0.05);
  s.lineTo(-0.07, 0.07);
  s.bezierCurveTo(-0.14, 0.02, -0.14, -0.16, -0.045, -0.2);
  return s;
}

interface Swinger {
  group: Group;
  home: Vector3;
  angle: number;
  speed: number;
}
/** 壁から外して使っている道具 */
interface Job {
  tool: Swinger;
  path: (t: number, out: Vector3) => void;
  /** 使う間に回す量（回転） */
  turns: number;
  time: number;
  done: (() => void) | null;
}

export async function createThreeView(
  canvas: HTMLCanvasElement,
  stage: HTMLElement,
  nextPart: () => Promise<void>,
): Promise<RaceView> {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'low-power' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  await nextPart();
  const world = new World();
  const pmrem = new PMREMGenerator(renderer);
  // 壁の色を CSS とそろえるため、映り込みは world 全体ではなく部品の素材にだけ付ける
  const environment = new RoomEnvironment();
  const room = pmrem.fromScene(environment, 0.03);
  environment.dispose();
  pmrem.dispose();
  await nextPart();

  const camera = new PerspectiveCamera(26, 1, 0.5, 40);

  // --- 光 ---
  const ambient = new AmbientLight(0xffffff);
  const key = new DirectionalLight(0xffffff);
  key.position.set(-3.2, 5.2, 6.4);
  key.target.position.set(1.6, 0.8, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -4.2, right: 4.2, top: 3.4, bottom: -3.4, near: 1, far: 16 });
  key.shadow.radius = 5;
  key.shadow.normalBias = 0.015;
  const lampLight = new SpotLight(0xffd39a, 0, 9, 0.62, 0.7, 1.1);
  lampLight.shadow.mapSize.set(1024, 1024);
  lampLight.shadow.camera.near = 0.2;
  lampLight.shadow.normalBias = 0.02;
  lampLight.shadow.radius = 4;
  world.add(ambient, key, key.target, lampLight, lampLight.target);

  // --- 素材 ---
  const paint = (color: string, roughness = 0.38, metalness = 0) =>
    new MeshStandardMaterial({ color, roughness, metalness, envMap: room.texture });
  const mat = {
    blue: paint('#1f45d8'),
    white: paint('#f6f7f5', 0.45),
    red: paint('#e23b22', 0.3),
    ink: paint('#1d2024', 0.5),
    steel: paint('#e4e8ea', 0.16, 1),
    brass: paint('#e2a63a', 0.24, 1),
    tape: paint('#3b7f78', 0.6),
    mine: paint('#ffffff', 0.28),
  };

  // --- 壁 ---
  const wallMaterial = new MeshLambertMaterial({ map: pegboard() });
  const wall = new Mesh(new PlaneGeometry(36, 24), wallMaterial);
  wallMaterial.map!.repeat.set(36 / 0.25, 24 / 0.25);
  wall.position.set(1.5, 0.8, 0);
  wall.receiveShadow = true;
  world.add(wall);

  const add = (parent: Object3D, geometry: BufferGeometry, material: MeshStandardMaterial, x = 0, y = 0, z = 0) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // --- レール ---
  const mineRails = [new RailTube(mat.blue, Z_MINE - GAUGE), new RailTube(mat.blue, Z_MINE + GAUGE)];
  const straightRails = [new RailTube(mat.white, Z_STRAIGHT - GAUGE), new RailTube(mat.white, Z_STRAIGHT + GAUGE)];
  for (const r of [...mineRails, ...straightRails]) world.add(r.mesh);
  const TIES = 26;
  const tieGeometry = new CylinderGeometry(0.011, 0.011, GAUGE * 2, 8).rotateX(Math.PI / 2);
  const makeTies = (material: MeshStandardMaterial) => {
    const m = new InstancedMesh(tieGeometry, material, TIES);
    m.castShadow = true;
    m.frustumCulled = false;
    world.add(m);
    return m;
  };
  const mineTies = makeTies(mat.blue);
  const straightTies = makeTies(mat.white);
  const dummy = new Object3D();
  const layTies = (mesh: InstancedMesh, track: Track, z: number) => {
    for (let i = 0; i < TIES; i++) {
      const p = along(track, (i + 0.5) / TIES);
      dummy.position.set(p.x - p.nx * RAIL, p.y - p.ny * RAIL, z);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  // --- つまみ ---
  const pegGeometry = new CylinderGeometry(0.02, 0.02, Z_MINE + 0.06, 12).rotateX(Math.PI / 2);
  const knobGeometry = new CylinderGeometry(0.095, 0.095, 0.075, 40).rotateX(Math.PI / 2);
  const capGeometry = new CylinderGeometry(0.052, 0.052, 0.02, 6).rotateX(Math.PI / 2);
  const haloGeometry = new TorusGeometry(0.1, 0.0125, 8, 48);
  const haloMaterial = new MeshBasicMaterial({ color: '#ffe9e3' });
  const knobs = KNOB_X.map((x) => {
    const g = new Group();
    add(g, pegGeometry, mat.steel, 0, 0, (Z_MINE + 0.06) / 2);
    const head = new Group();
    add(head, knobGeometry, mat.red);
    add(head, capGeometry, mat.steel, 0, 0, 0.045);
    // 夜の照明の外でも沈まないよう、光に左右されない細い輪を縁に添える
    const halo = new Mesh(haloGeometry, haloMaterial);
    halo.position.z = 0.02;
    head.add(halo);
    head.position.z = Z_MINE + 0.14;
    g.add(head);
    g.position.x = x;
    world.add(g);
    return { group: g, head, scale: 1, goal: 1 };
  });
  for (const x of [0.5, 1.5, 2.5]) {
    add(
      world,
      new CylinderGeometry(0.016, 0.016, Z_STRAIGHT, 10).rotateX(Math.PI / 2),
      mat.steel,
      x,
      START_Y + ((END_Y - START_Y) * x) / WIDTH - 0.03,
      Z_STRAIGHT / 2,
    );
  }

  await nextPart();
  // --- 出発台とゴールの鐘 ---
  const gate = new Group();
  add(gate, new BoxGeometry(0.1, 0.34, 0.74), mat.ink, -0.15, 0.06, 0.37);
  add(gate, new BoxGeometry(0.2, 0.04, 0.74), mat.ink, -0.07, -0.05, 0.37);
  gate.position.set(0, START_Y, 0);
  world.add(gate);

  const dome: Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * (Math.PI / 2);
    dome.push(new Vector2(Math.sin(a) * 0.15, Math.cos(a) * 0.13));
  }
  dome.push(new Vector2(0.165, -0.012), new Vector2(0.14, -0.012));
  const bellGeometry = new LatheGeometry(dome, 40);
  bellGeometry.rotateZ(Math.PI / 2);
  const bells = [Z_MINE, Z_STRAIGHT].map((z) => {
    const g = new Group();
    const b = add(g, bellGeometry, mat.brass, 0.05);
    b.rotation.y = Math.PI;
    add(g, new CylinderGeometry(0.018, 0.018, z, 10).rotateX(Math.PI / 2), mat.steel, 0.1, 0, -z / 2);
    g.position.set(WIDTH + 0.12, END_Y + BALL, z);
    world.add(g);
    return { group: g, shake: 0 };
  });
  // 手前の鐘の背中から、ページへ続く筒の口までをつなぐ短い管
  add(world, new CylinderGeometry(0.09, 0.075, 0.09, 32).rotateZ(-Math.PI / 2), mat.brass, OUTLET - 0.065, END_Y + BALL, Z_MINE);

  // --- 球と、0.1 秒ごとの残像 ---
  const ballGeometry = new SphereGeometry(BALL, 48, 32);
  const makeBall = (material: MeshStandardMaterial, band: MeshStandardMaterial) => {
    const g = new Group();
    add(g, ballGeometry, material);
    // 転がりが見えるように帯を巻く
    add(g, new TorusGeometry(BALL * 0.985, 0.008, 8, 48), band);
    world.add(g);
    return g;
  };
  const mineBall = new Group();
  add(mineBall, ballGeometry, mat.mine);
  world.add(mineBall);
  const straightBall = makeBall(mat.steel, mat.ink);
  straightBall.children[1].rotation.y = Math.PI / 2;
  const TRAIL = 48;
  const dotGeometry = new SphereGeometry(0.032, 16, 12);
  const makeTrail = (material: MeshStandardMaterial) => {
    const m = new InstancedMesh(dotGeometry, material, TRAIL);
    m.count = 0;
    m.frustumCulled = false;
    world.add(m);
    return m;
  };
  const mineTrail = makeTrail(mat.red);
  const straightTrail = makeTrail(mat.white);

  const ghost = new Ribbon(mat.tape);
  world.add(ghost.mesh);

  await nextPart();
  // --- 壁に掛けた道具。ポインターが触れると揺れ、名札を押すとレールの所へ飛んで行く ---
  const swingers: Swinger[] = [];
  const hang = (x: number, y: number, build: (g: Group) => void) => {
    const g = new Group();
    build(g);
    g.position.set(x, y, 0.09);
    add(world, new CylinderGeometry(0.018, 0.018, 0.2, 10).rotateX(Math.PI / 2), mat.steel, x, y, 0.1);
    world.add(g);
    swingers.push({ group: g, home: g.position.clone(), angle: 0, speed: 0 });
  };
  hang(0.42, 0.62, (g) => {
    const spanner = add(
      g,
      new ExtrudeGeometry(spannerShape(), { depth: 0.035, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 }),
      mat.steel,
    );
    spanner.scale.setScalar(0.62);
    spanner.position.y = 0.04;
  });
  hang(-0.16, 1.1, (g) => {
    add(g, new TorusGeometry(0.13, 0.055, 18, 48), mat.tape, 0, -0.1, 0.02);
    add(g, new TorusGeometry(0.085, 0.012, 10, 40), mat.white, 0, -0.1, 0.06);
  });
  hang(0.94, 0.5, (g) => {
    add(g, new CapsuleGeometry(0.045, 0.16, 8, 20), mat.red, 0, -0.1, 0.02);
    add(g, new CylinderGeometry(0.013, 0.013, 0.3, 10), mat.steel, 0, -0.35, 0.02);
  });

  const toolbox: Record<ToolName, { swinger: Swinger; tag: Vector3 }> = {
    // 名札は、つまみの上下する範囲（横位置 0.2・0.7・1.35・2.2 の帯）の外、模型の左の余白に縦に並べる。
    // つまみを下限 6 cm や急降下の形にしても、札がつまみを覆わない
    tape: { swinger: swingers[1], tag: new Vector3(-0.34, 0.84, 0.14) },
    spanner: { swinger: swingers[0], tag: new Vector3(-0.34, 0.48, 0.14) },
    driver: { swinger: swingers[2], tag: new Vector3(-0.34, 0.12, 0.14) },
  };
  let job: Job | null = null;

  // --- 作業灯。首がポインターを追い、夜はここだけが光源になる ---
  const lamp = new Group();
  add(lamp, new CylinderGeometry(0.07, 0.07, 0.05, 24).rotateX(Math.PI / 2), mat.ink, 0, 0, 0.025);
  const arm = add(lamp, new CylinderGeometry(0.014, 0.014, 0.62, 10), mat.ink, 0, 0, 0.33);
  arm.rotation.x = Math.PI / 2;
  const head = new Group();
  const shade = [new Vector2(0.035, 0.12), new Vector2(0.06, 0.1), new Vector2(0.15, -0.04), new Vector2(0.142, -0.04)];
  const shadeMesh = add(head, new LatheGeometry(shade, 40), mat.ink);
  (shadeMesh.material as MeshStandardMaterial).side = 2;
  const bulbMaterial = new MeshStandardMaterial({ color: '#fff4dd', emissive: '#ffdca0', emissiveIntensity: 0.4 });
  add(head, new SphereGeometry(0.055, 20, 16), bulbMaterial, 0, 0.01).castShadow = false;
  head.position.z = 0.68;
  lamp.add(head);
  lamp.position.set(0.8, 1.56, 0);
  world.add(lamp);

  // 球の模様を含むプログラムも、初回の描画より先にリンクを始める。
  await nextPart();
  let skin = name.mark;
  let gold = 'gold' in document.documentElement.dataset;
  try {
    mat.mine.map = ballSkin(skin, gold);
    key.castShadow = !isNight();
    lampLight.castShadow = isNight();
    if (renderer.extensions.has('KHR_parallel_shader_compile')) {
      await renderer.compileAsync(world, camera);
    } else {
      // 完了を非同期で照会できない端末でも、リンクの開始と最初の描画を別のタスクにする
      renderer.compile(world, camera);
    }
    await nextPart();
    if (renderer.getContext().isContextLost()) throw new Error('WebGL context lost');
  } catch (error) {
    room.dispose();
    mat.mine.map?.dispose();
    wallMaterial.map?.dispose();
    renderer.dispose();
    throw error;
  }

  // --- 明るさ ---
  const walls = {
    bent: { day: cssVar('--wall-day'), night: cssVar('--wall-night') },
    straight: { day: cssVar('--wall-straight-day'), night: cssVar('--wall-straight-night') },
  };
  const wallColor = new Color();
  const wallGoal = new Color();
  const railGoal = new Color();
  const applyLight = () => {
    const night = isNight();
    const plain = document.documentElement.dataset.shape === 'straight';
    wallColor.set(walls[plain ? 'straight' : 'bent'][night ? 'night' : 'day']);
    wallGoal.copy(wallColor);
    if (night) wallGoal.lerp(new Color('#5c6f96'), 0.35);
    // まっすぐな間は、レールからも色が抜ける
    railGoal.set(plain ? '#8d979e' : '#1f45d8');
    // 壁の色が CSS の --wall とちょうど一致する配分（Lambert の放射輝度は 照度 ÷ π）
    const cos = key.position.clone().sub(key.target.position).normalize().z;
    // 環境光を赤寄りに、主光をその残りにして、影だけを橙に寄せる（足せば白になる）
    const fill = [0.5, 0.36, 0.32] as const;
    if (night) {
      ambient.color.set('#8fa6d8');
      ambient.intensity = 0.55;
      key.color.set('#a9bfff');
      key.intensity = 0.5;
      wallMaterial.emissive.copy(wallColor).multiplyScalar(0.72);
    } else {
      ambient.color.setRGB(...fill);
      ambient.intensity = Math.PI;
      key.color.setRGB(1 - fill[0], 1 - fill[1], 1 - fill[2]);
      key.intensity = Math.PI / cos;
      wallMaterial.emissive.set(0);
    }
    key.castShadow = !night;
    lampLight.castShadow = night;
    for (const m of Object.values(mat)) m.envMapIntensity = (m.metalness ? 1 : 0.3) * (night ? 0.3 : 1);
    lampLight.intensity = night ? 46 : 0;
    bulbMaterial.emissiveIntensity = night ? 3 : 0.4;
    invalidate(true);
  };
  const paintBall = (letter: string) => {
    const nextGold = 'gold' in document.documentElement.dataset;
    if (skin === letter && gold === nextGold) return;
    skin = letter;
    gold = nextGold;
    mat.mine.map?.dispose();
    mat.mine.map = ballSkin(letter, gold);
    mat.mine.needsUpdate = true;
    invalidate();
  };

  // --- 構図 ---
  const pointer = new Vector2(0, 0);
  const drift = new Vector2(0, 0);
  const aim = new Vector3(1.6, 0.4, 0);
  const aimNow = aim.clone();
  const center = new Vector3((FRAME.left + FRAME.right) / 2, (FRAME.top + FRAME.bottom) / 2, 0.3);
  let size = { width: 1, height: 1 };
  let stageBox = { left: 0, top: 0, width: 1, height: 1 };

  const frameCamera = () => {
    const perMeter = Math.min(
      stageBox.width / (FRAME.right - FRAME.left),
      stageBox.height / (FRAME.top - FRAME.bottom),
    );
    const distance = size.height / (2 * perMeter * Math.tan((camera.fov * Math.PI) / 360));
    const yaw = -0.24 + drift.x * 0.07;
    const pitch = 0.2 + drift.y * 0.04;
    camera.position.set(
      center.x + distance * Math.sin(yaw) * Math.cos(pitch),
      center.y + distance * Math.sin(pitch),
      center.z + distance * Math.cos(yaw) * Math.cos(pitch),
    );
    camera.lookAt(center);
    camera.aspect = size.width / size.height;
    camera.setViewOffset(
      size.width,
      size.height,
      size.width / 2 - (stageBox.left + stageBox.width / 2),
      size.height / 2 - (stageBox.top + stageBox.height / 2),
      size.width,
      size.height,
    );
    camera.updateMatrixWorld();
  };

  const resize = () => {
    const box = canvas.getBoundingClientRect();
    const s = stage.getBoundingClientRect();
    if (!box.width || !box.height) return;
    size = { width: box.width, height: box.height };
    stageBox = { left: s.left - box.left, top: s.top - box.top, width: s.width, height: s.height };
    const ratio = Math.min(devicePixelRatio, 1.75);
    if (renderer.getPixelRatio() !== ratio || canvas.width !== Math.floor(box.width * ratio) || canvas.height !== Math.floor(box.height * ratio)) {
      renderer.setDrawingBufferSize(box.width, box.height, ratio);
    }
    frameCamera();
    onFrame?.();
    invalidate();
  };

  // --- 描画。変化がある間だけ回す ---
  let dirty = true;
  const visible = watchVisible(canvas, (v) => v && invalidate());

  function invalidate(shadows = false) {
    dirty = true;
    if (shadows) renderer.shadowMap.needsUpdate = true;
    if (visible.visible) run(tick);
  }

  function tick(dt: number, now: number): boolean {
    let moving = false;
    let shadows = false;

    const ease = 1 - Math.exp(-dt * 6);
    if (drift.distanceTo(pointer) > 0.002) {
      drift.lerp(pointer, ease);
      frameCamera();
      onFrame?.();
      moving = true;
    }
    if (aimNow.distanceTo(aim) > 0.004) {
      aimNow.lerp(aim, isCalm() ? 1 : ease);
      moving = true;
      shadows = true;
    }
    head.lookAt(aimNow);
    head.rotateX(-Math.PI / 2);
    head.getWorldPosition(lampLight.position);
    lampLight.target.position.copy(aimNow);

    const fading = [fade(wallMaterial.color, wallGoal, ease), fade(mat.blue.color, railGoal, ease)];
    if (fading.includes(true)) moving = true;
    if (job) {
      moving = shadows = true;
      job.time += dt;
      work(job);
      if (job.time >= 1.15) job = null;
    }
    if (leaving) {
      // 鐘を鳴らした球は、そのまま鐘の中へ転がり込む
      mineBall.position.x += LEAVE_SPEED * dt;
      mineBall.rotation.z -= (LEAVE_SPEED * dt) / BALL;
      moving = shadows = true;
      if (mineBall.position.x > WIDTH + 0.2) {
        mineBall.visible = false;
        leaving = false;
      }
    }
    for (const s of swingers) {
      if (Math.abs(s.angle) < 0.001 && Math.abs(s.speed) < 0.01) continue;
      s.speed += (-34 * s.angle - 1.1 * s.speed) * dt;
      s.angle += s.speed * dt;
      s.group.rotation.z = s.angle;
      moving = shadows = true;
    }
    for (const b of bells) {
      if (b.shake < 0.01) {
        b.group.rotation.z = 0;
        continue;
      }
      b.shake *= Math.exp(-dt * 5);
      b.group.rotation.z = Math.sin(now / 18) * 0.16 * b.shake;
      moving = shadows = true;
    }
    for (const k of knobs) {
      if (Math.abs(k.scale - k.goal) < 0.002) continue;
      k.scale += (k.goal - k.scale) * (1 - Math.exp(-dt * 18));
      k.head.scale.setScalar(k.scale);
      moving = shadows = true;
    }

    if (shadows) renderer.shadowMap.needsUpdate = true;
    if (dirty || moving) renderer.render(world, camera);
    dirty = false;
    return moving && visible.visible;
  }
  let leaving = false;

  /** 色を目標へ寄せる。まだ離れていれば true */
  function fade(color: Color, goal: Color, k: number): boolean {
    if (Math.abs(color.r - goal.r) + Math.abs(color.g - goal.g) + Math.abs(color.b - goal.b) < 0.004) {
      color.copy(goal);
      return false;
    }
    color.lerp(goal, isCalm() ? 1 : k);
    return true;
  }

  const spot = new Vector3();
  /** 行き 0.35 秒、使う 0.45 秒、帰り 0.35 秒 */
  function work(j: Job) {
    const { group, home } = j.tool;
    const smooth = (k: number) => k * k * (3 - 2 * k);
    const using = Math.min(Math.max((j.time - 0.35) / 0.45, 0), 1);
    j.path(using, spot);
    const away = j.time < 0.35 ? smooth(j.time / 0.35) : j.time < 0.8 ? 1 : 1 - smooth(Math.min((j.time - 0.8) / 0.35, 1));
    group.position.lerpVectors(home, spot, away);
    group.position.z += Math.sin(away * Math.PI) * 0.25;
    group.rotation.z = smooth(using) * j.turns * Math.PI * 2;
    if (j.time >= 0.8 && j.done) {
      j.done();
      j.done = null;
    }
    if (j.time < 1.15) return;
    group.position.copy(home);
    group.rotation.z = 0;
    j.tool.angle = 0;
    j.tool.speed = 2.4;
  }

  // --- ポインター ---
  const ray = new Raycaster();
  const ndc = new Vector2();
  const hero = canvas.parentElement!;
  let lastX = 0;
  /** 触れると反応する、道具以外の部品 */
  const touchable = [
    { group: bells[0].group, name: 'bell-0' },
    { group: bells[1].group, name: 'bell-1' },
    { group: lamp, name: 'lamp' },
  ];
  const touchTools = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
    ray.setFromCamera(ndc, camera);
    const onWall = ray.intersectObject(wall)[0];
    if (onWall) aim.copy(onWall.point);
    // ボタンや操作盤の上では、後ろの部品に反応しない
    const free = !(e.target as Element).closest('button, .race__panel');
    const part = free ? touchable.find((t) => ray.intersectObject(t.group, true).length) : undefined;
    hero.toggleAttribute('data-hot', part !== undefined);
    if (part && e.type === 'pointerdown') canvas.dispatchEvent(new CustomEvent('race:touch', { detail: part.name }));
    const dx = e.type === 'pointerdown' ? 14 : e.clientX - lastX;
    lastX = e.clientX;
    if (!isCalm()) {
      for (const s of swingers) {
        if (ray.intersectObject(s.group, true).length) {
          s.speed = Math.max(-5, Math.min(5, s.speed + dx * 0.12));
        }
      }
    }
    invalidate();
  };
  hero.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !isCalm()) {
      const box = canvas.getBoundingClientRect();
      pointer.set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
    }
    touchTools(e);
  });
  hero.addEventListener('pointerdown', touchTools);

  let onFrame: (() => void) | null = null;
  let trackNow: Track | null = null;
  let straightNow: Track | null = null;
  let ghostNow: Track | null = null;

  const placeBall = (g: Group, b: BallState, track: Track, z: number) => {
    const e = 0.004;
    const slope = (heightAt(track, b.x + e) - heightAt(track, b.x - e)) / (Math.min(b.x + e, WIDTH) - Math.max(b.x - e, 0));
    const n = Math.hypot(1, slope);
    // 2 本のレールの間に沈むぶんを引いた、中心までの高さ
    const lift = Math.sqrt((BALL + RAIL) ** 2 - GAUGE ** 2);
    g.position.set(b.x - (slope / n) * lift, b.y + lift / n, z);
    g.rotation.z = -b.s / BALL;
  };
  const placeTrail = (mesh: InstancedMesh, trail: BallState[], z: number) => {
    mesh.count = Math.min(trail.length, TRAIL);
    for (let i = 0; i < mesh.count; i++) {
      dummy.position.set(trail[i].x, trail[i].y + 0.085, z);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  const v = new Vector3();
  const toStage = (x: number, y: number, z: number) => {
    v.set(x, y, z).project(camera);
    return {
      left: ((v.x + 1) / 2) * size.width - stageBox.left,
      top: ((1 - v.y) / 2) * size.height - stageBox.top,
    };
  };
  let firstFrame = true;
  const view: RaceView = {
    update(scene: Scene) {
      if (scene.straight !== straightNow) {
        straightNow = scene.straight;
        for (const r of straightRails) r.shape(scene.straight);
        layTies(straightTies, scene.straight, Z_STRAIGHT);
      }
      if (scene.mine !== trackNow) {
        trackNow = scene.mine;
        for (const r of mineRails) r.shape(scene.mine);
        layTies(mineTies, scene.mine, Z_MINE);
        knobs.forEach((k, i) => (k.group.position.y = scene.knobs[i] - 0.045));
      }
      if (scene.ghost !== ghostNow) {
        ghostNow = scene.ghost;
        ghost.mesh.visible = ghostNow !== null;
        if (ghostNow) ghost.shape(ghostNow);
      }
      if (scene.mineBall.x < WIDTH) {
        leaving = false;
        mineBall.visible = true;
      }
      if (!leaving && mineBall.visible) placeBall(mineBall, scene.mineBall, scene.mine, Z_MINE);
      placeBall(straightBall, scene.straightBall, scene.straight, Z_STRAIGHT);
      placeTrail(mineTrail, scene.mineTrail, Z_MINE);
      placeTrail(straightTrail, scene.straightTrail, Z_STRAIGHT);
      invalidate(true);
      // 図を隠す時点で、最新の形の最初の 1 枚を描いておく
      if (firstFrame) {
        firstFrame = false;
        tick(0, performance.now());
      }
    },
    project: (x, y) => toStage(x, y - 0.045, Z_MINE + 0.17),
    toolAt: (tool) => toStage(...toolbox[tool].tag.toArray()),
    outlet: () => toStage(OUTLET, END_Y + BALL, Z_MINE),
    ring(which) {
      bells[which].shake = isCalm() ? 0 : 1;
      invalidate(true);
    },
    highlight(knob) {
      knobs.forEach((k, i) => (k.goal = i === knob ? 1.18 : 1));
      invalidate();
    },
    use(tool, knob) {
      if (isCalm()) return Promise.resolve();
      const { swinger } = toolbox[tool];
      const track = trackNow!;
      const x = KNOB_X[knob];
      // テープはレールをなぞって貼り、ほかの道具はつまみの正面で回す
      const path: Job['path'] =
        tool === 'tape'
          ? (t, out) => void out.set(t * WIDTH, heightAt(track, t * WIDTH) + 0.1, Z_MINE + 0.25)
          : (_, out) => void out.set(x, heightAt(track, x) + (tool === 'spanner' ? 0.48 : 0.42), Z_MINE + 0.32);
      return new Promise((done) => {
        job = { tool: swinger, path, turns: tool === 'tape' ? -3 : tool === 'spanner' ? 0.35 : 0, time: 0, done };
        invalidate(true);
      });
    },
    leave() {
      if (isCalm()) return;
      leaving = true;
      invalidate(true);
    },
    mark: paintBall,
  };
  // どこかで大きな衝撃があると、壁の道具も揺れる
  on('knock', ({ power }) => {
    if (isCalm() || power < 200 || !visible.visible) return;
    swingers.forEach((s, i) => (s.speed += (i % 2 ? -1 : 1) * power * 0.004));
    invalidate();
  });
  on('shape', () => {
    if (plainNow === document.documentElement.dataset.shape) return;
    plainNow = document.documentElement.dataset.shape;
    applyLight();
  });
  let plainNow = document.documentElement.dataset.shape;
  onFrame = () => canvas.dispatchEvent(new CustomEvent('race:frame'));

  const sizes = new ResizeObserver(resize);
  sizes.observe(canvas);
  sizes.observe(stage);
  onLight(applyLight);
  resize();
  applyLight();
  wallMaterial.color.copy(wallGoal);
  mat.blue.color.copy(railGoal);
  canvas.addEventListener('webglcontextlost', () => canvas.dispatchEvent(new CustomEvent('race:lost')));
  // 昼と夜で影を落とす光源が違う。最初の表示後、もう一方のプログラムだけ用意する。
  const prepareLight = () => {
    if (!visible.visible || renderer.getContext().isContextLost()) return;
    const night = isNight();
    try {
      key.castShadow = night;
      lampLight.castShadow = !night;
      renderer.compile(world, camera);
    } finally {
      key.castShadow = !night;
      lampLight.castShadow = night;
    }
  };
  requestAnimationFrame(() => {
    if (window.requestIdleCallback) window.requestIdleCallback(prepareLight, { timeout: 1500 });
    else setTimeout(prepareLight, 100);
  });
  return view;
}
