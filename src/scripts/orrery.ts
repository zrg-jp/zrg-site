// ADR-20261226-1609
// metal-frame-renderer の作例 orrery.py（MIT）を、WebGL2 で描き直す近似。
// 光線を 1 本ずつ重ねていくので、samples を上げるほどざらつきが減る。
import { presets } from '../lib/track.ts';
import { isCalm, isNight, need, onLight, watchVisible } from './env.ts';
import { find, gears, log, on, shape } from './garage.ts';
import { tick as click } from './sound.ts';
import { run } from './ticker.ts';

const W = 720;
const H = 405;
const SAMPLES = [1, 2, 4, 8, 16, 32, 64, 128];

const VERTEX = `#version 300 es
void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0,1);}`;

const TRACE = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 size;
uniform float frame, shutter, gate, night;
uniform vec4 lean;
uniform int pass;
out vec4 color;

const float TAU = 6.2831853;
uint seed;
float rnd(){seed=seed*747796405u+2891336453u;uint w=((seed>>((seed>>28u)+4u))^seed)*277803737u;return float((w>>22u)^w)/4294967296.;}

struct Hit{float t;vec3 n;vec3 c;float rough;float spec;float metal;float glow;};

const vec3 porcelain=vec3(.913,.879,.738), ink=vec3(.0065,.0252,.0561), teal=vec3(0.,.266,.287),
  gold=vec3(1.,.474,.078), fire=vec3(1.,.117,.0176), blue=vec3(.0343,.0865,.738), sky=vec3(.617,.753,.815);

vec3 ro, rd;
Hit best;
void put(float t,vec3 n,vec3 c,float r,float s,float m,float g){if(t>1e-3&&t<best.t)best=Hit(t,n,c,r,s,m,g);}
void ball(vec3 o,float r,vec3 c,float rough,float m,float g){
  vec3 q=ro-o;float b=dot(q,rd),k=b*b-dot(q,q)+r*r;if(k<0.)return;float s=sqrt(k),t=-b-s;if(t<1e-3)t=-b+s;
  put(t,(q+rd*t)/r,c,rough,.5,m,g);
}
// 縁を丸めた円盤の代わりに、円柱の側面と上面で受ける
void disk(float r,float z0,float z1,vec3 c,float m){
  float t=(z1-ro.z)/rd.z;vec3 p=ro+rd*t;if(dot(p.xy,p.xy)<r*r)put(t,vec3(0,0,1),c,.2,.5,m,0.);
  float a=dot(rd.xy,rd.xy),b=dot(ro.xy,rd.xy),k=b*b-a*(dot(ro.xy,ro.xy)-r*r);if(k<0.)return;
  t=(-b-sqrt(k))/a;p=ro+rd*t;
  if(p.z>z0&&p.z<z1){float u=(p.z-z0)/(z1-z0)*2.-1.;put(t,normalize(vec3(p.xy/r,u*u*u*1.2)),c,.2,.5,m,0.);}
}
// 細い輪は、輪のある平面との交点に管の丸みを付けて表す
void ring(vec3 o,mat3 m,float R,float w,vec3 c,float metal){
  vec3 q=(ro-o)*m,d=rd*m;float t=-q.z/d.z;vec3 p=q+d*t;float r=length(p.xy);
  // 斜めから見ても管の太さが残るよう、見かけの幅を補う
  float grow=w/max(abs(d.z),.25);
  float u=(r-R)/mix(w,grow,.35);if(abs(u)>1.)return;
  vec3 n=vec3(p.xy/r*u,sqrt(1.-u*u)*-sign(d.z));put(t-w*.5,m*n,c,.22,.5,metal,0.);
}
mat3 tilt(float x,float y){
  return transpose(mat3(cos(y),sin(y)*sin(x),sin(y)*cos(x),0.,cos(x),-sin(x),-sin(y),cos(y)*sin(x),cos(y)*cos(x)));
}
float sec;
vec3 spot(mat3 m,float r,float a,float turns){a+=sec*turns*TAU/6.;return m*vec3(r*cos(a),r*sin(a),0.)+vec3(0,0,1.7);}
mat3 T0,T1,T2,T3;vec3 P[8];
void place(){
  // lean はレールの 4 つのつまみ。最初の形なら 0 で、作例と同じ傾きになる
  T0=tilt(.42+lean.x,-.44);T1=tilt(-.70+lean.y,.32);T2=tilt(.21+lean.z,-.36);T3=tilt(.085+lean.w,.14);
  P[0]=spot(T0,.824,1.69,2.);P[1]=spot(T0,.824,3.34,2.);P[2]=spot(T1,1.31,2.93,-1.);P[3]=spot(T1,1.31,5.4,-1.);
  P[4]=spot(T2,1.92,.125,1.);P[5]=spot(T2,1.92,3.38,1.);P[6]=spot(T3,2.43,3.84,-1.);P[7]=spot(T3,2.43,1.49,-1.);
}
bool scene(){
  best.t=1e9;vec3 o=vec3(0,0,1.7);mat3 I=mat3(1.);
  float t=-ro.z/rd.z;if(rd.z<0.)put(t,vec3(0,0,1),sky,.61,.12,0.,0.);
  disk(1.46,0.,.21,ink,.38);disk(1.38,.145,.315,teal,.25);disk(1.26,.265,.336,porcelain,.03);
  ring(vec3(0,0,.338),I,1.11,.013,gold,.66);
  disk(.36,.33,.45,ink,.38);disk(.068,.44,1.46,gold,.66);
  // 文字盤の点は、いちばん近い 1 つだけを調べる
  {float z=.338;float tt=(z-ro.z)/rd.z;vec3 p=ro+rd*tt;float a=floor(atan(p.y,p.x)/TAU*24.+.5);bool big=mod(a,3.)<.5;
   float an=a*TAU/24.;ball(vec3(.946*cos(an),.946*sin(an),z),big?.043:.024,big?ink:gold,.22,big?.38:.66,0.);}
  ball(o,.603,fire,.19,.13,.09);
  ring(o,T0,.824,.018,gold,.66);ring(o,T1,1.31,.018,ink,.38);ring(o,T2,1.92,.018,gold,.66);ring(o,T3,2.43,.018,teal,.25);
  ball(P[0],.137,porcelain,.23,.03,0.);ball(P[1],.085,ink,.24,.38,0.);ball(P[2],.217,blue,.18,.18,0.);ball(P[3],.127,gold,.22,.66,0.);
  ball(P[4],.284,teal,.22,.25,0.);ball(P[5],.184,porcelain,.23,.03,0.);ball(P[6],.137,fire,.19,.13,.09);ball(P[7],.106,gold,.22,.66,0.);
  ring(P[2],T1,.28,.019,gold,.66);ring(P[4],T2,.366,.019,gold,.66);
  return best.t<1e8;
}
vec3 disc(){float a=rnd()*TAU,z=rnd()*2.-1.,s=sqrt(1.-z*z);return vec3(s*cos(a),s*sin(a),z)*pow(rnd(),.3333);}
// 作例と同じく、光はスタジオの面光源で固定する
vec3 studio(vec3 d){
  vec3 c=mix(vec3(.60,.70,.76),vec3(.82,.90,.97),smoothstep(-.1,.9,d.z));
  c+=2.6*smoothstep(.86,.90,dot(d,normalize(vec3(-.55,-.35,.8))));
  c+=1.3*smoothstep(.92,.95,dot(d,normalize(vec3(.75,-.45,.5))));
  return mix(c,vec3(.022,.032,.065)+.05*smoothstep(-.1,.9,d.z)*vec3(.3,.45,1.),night);
}
void main(){
  ivec2 px=ivec2(gl_FragCoord.xy);
  seed=uint(px.x)*1973u+uint(px.y)*9277u+uint(pass)*26699u+1u;rnd();rnd();
  sec=(frame+(rnd()-.5)*shutter)/30.;place();
  vec2 uv=(gl_FragCoord.xy+vec2(rnd(),rnd())-.5)/size-.5;uv.y*=size.y/size.x;uv*=gate*36./53.5;
  vec3 eye=vec3(.1,-9.4,4.88),at=vec3(0,0,1.09),f=normalize(at-eye),r=normalize(cross(f,vec3(0,0,1))),u=cross(r,f);
  float focus=length(at-eye);
  float la=rnd()*TAU,lr=sqrt(rnd())*.0067;vec3 lens=(r*cos(la)+u*sin(la))*lr;
  vec3 target=eye+(f+r*uv.x+u*uv.y)*focus;
  ro=eye+lens;rd=normalize(target-ro);
  vec3 sum=vec3(0),keep=vec3(1);
  // 反射 2 回 ×（視線、光源への影、周囲の遮り）。大きな scene の展開を 1 箇所に抑える
  Hit h;
  vec3 view, p, n, L;
  float d, power;
  bool lit;
  for(int ray=0;ray<6;ray++){
    bool hit=scene();
    if(ray%3==0){
      if(!hit){sum+=keep*studio(rd);break;}
      h=best;view=rd;p=ro+rd*h.t;n=h.n;if(dot(n,rd)>0.)n=-n;
      // 昼は面光源、夜は真ん中の球へ光線を飛ばす
      if(night<.5){L=normalize(vec3(-3.6,-3.2,8.)+disc()*1.5-p*.35);power=.62;}
      else{vec3 to=vec3(0,0,1.7)+disc()*.6-p;d=length(to);L=to/d;power=4.2/(d*d+.5);}
      ro=p+n*2e-3;rd=L;
      continue;
    }
    if(ray%3==1){
      lit=night<.5?!hit:hit&&best.glow>.05&&best.t<d+.1;
      rd=normalize(n+disc()*.98);
      continue;
    }
    bool open=!hit||best.t>1.6;
    float fres=pow(1.-max(dot(n,-view),0.),5.);
    vec3 F=mix(vec3(.04),h.c,h.metal);F+=(1.-F)*fres;
    vec3 diffuse=h.c*(1.-h.metal*.75);
    vec3 warm=mix(vec3(1.05,1.,.93)*1.02,vec3(1.,.62,.30),night),cool=mix(vec3(.42,.47,.53),vec3(.018,.026,.055),night);
    sum+=keep*(1.-F)*diffuse*((lit?max(dot(n,L),0.):0.)*warm*power+(open?cool:cool*.3)*(.8+.35*n.z));
    sum+=keep*h.glow*mix(h.c,vec3(26.,9.,2.4),night);
    if(h.rough>.5)break;
    keep*=F;
    ro=p+n*2e-3;rd=normalize(reflect(view,n)+disc()*h.rough*h.rough*1.1);
    if(ray==5){sum+=keep*studio(rd)*.8;}
  }
  color=vec4(min(sum,vec3(6.)),1.);
}`;

const SHOW = `#version 300 es
precision highp float;uniform sampler2D sum;uniform float n;uniform int scale;out vec4 color;
void main(){vec3 c=texelFetch(sum,ivec2(gl_FragCoord.xy)/scale,0).rgb/n;
c=c*(1.+c*.02)/(1.+c*.12);color=vec4(mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c)),1.);}`;

export function start(root: HTMLElement) {
  const viewBox = need<HTMLElement>(root, '[data-view]');
  const canvas = need<HTMLCanvasElement>(root, 'canvas');
  const label = need<HTMLElement>(root, '[data-label]');
  const command = need<HTMLElement>(root, '[data-command]');
  const real = need<HTMLInputElement>(root, '[data-real]');
  const input = (id: string) => need<HTMLInputElement>(root, `#o-${id}`);
  const out = (id: string) => need<HTMLElement>(root, `[data-out="${id}"]`);
  const controls = { frame: input('frame'), samples: input('samples'), shutter: input('shutter'), gate: input('gate') };

  /** 小数のフレーム。スライダーは整数しか持てないので、別に覚えておく */
  // 遅延読み込みが終わる前の入力も最初の絵に反映する
  let frame = Number(controls.frame.value);
  const read = () => ({
    frame: Math.round(frame) % 180,
    samples: SAMPLES[Number(controls.samples.value)],
    shutter: Number(controls.shutter.value) / 100,
    gate: Number(controls.gate.value) / 100,
  });
  let state = read();

  function describe() {
    out('frame').textContent = String(state.frame);
    out('samples').textContent = String(state.samples);
    out('shutter').textContent = String(state.shutter);
    out('gate').textContent = String(state.gate);
    const options = ['--size 960x540', `--samples ${state.samples}`];
    if (state.shutter) options.push('--exposures 3', `--shutter ${state.shutter}`);
    if (state.gate !== 1) options.push(`--gate 0,0,${state.gate}`);
    command.textContent = `build/mfr ${options.join(' ')} out/orbit out/frames ${state.frame}`;
  }

  // フレームを変えたことの記録は、描画の方式に関わらず共通。キーボードだけでも寄り道になる
  controls.frame.addEventListener('change', () => find('orrery'));

  /** 描き直しを使えない時。実画像のまま、スライダーでコマンドだけが変わる */
  function fallback() {
    delete root.dataset.live;
    label.textContent = 'mfr で描いた実物（この環境では描き直しを表示できません。スライダーを動かすと下のコマンドが変わります）';
    real.checked = false;
    real.disabled = true;
    root.removeAttribute('data-real-on');
    describe();
    for (const c of Object.values(controls))
      c.addEventListener('input', () => {
        frame = Number(controls.frame.value);
        state = read();
        describe();
      });
  }

  // 通過中は実画像を保つ。操作が先なら、対象のハンドラーが呼ばれる前に初期化する。
  describe();
  let timer = 0;
  const pending = new AbortController();
  let nearby = false;
  const observer = new IntersectionObserver((entries) => {
    nearby = entries[entries.length - 1].isIntersecting;
    schedule();
  });
  function schedule() {
    clearTimeout(timer);
    if (nearby) timer = window.setTimeout(init, 300);
  }
  observer.observe(root);
  addEventListener('scroll', schedule, { passive: true, signal: pending.signal });
  for (const event of ['input', 'pointerdown'])
    root.addEventListener(event, init, { capture: true, signal: pending.signal });

  function init() {
    pending.abort();
    observer.disconnect();
    clearTimeout(timer);
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' });
    const usable = gl?.getExtension('EXT_color_buffer_float') && gl.getExtension('EXT_float_blend');
    if (!gl || !usable) return fallback();
    try {
      live(gl);
    } catch (error) {
      // シェーダーのコンパイル・リンク・描画先の作成に失敗した時
      console.warn('天体模型の描き直しを始められません', error);
      fallback();
    }
  }

  function live(gl: WebGL2RenderingContext) {
  const program = (fragment: string) => {
    const p = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    return p;
  };
  canvas.width = W;
  canvas.height = H;
  const trace = program(TRACE);
  const show = program(SHOW);
  const u = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name);
  const at = {
    size: u(trace, 'size'),
    frame: u(trace, 'frame'),
    shutter: u(trace, 'shutter'),
    gate: u(trace, 'gate'),
    night: u(trace, 'night'),
    lean: u(trace, 'lean'),
    pass: u(trace, 'pass'),
    n: u(show, 'n'),
    scale: u(show, 'scale'),
  };
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, W, H);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer');
  gl.viewport(0, 0, W, H);
  gl.blendFunc(gl.ONE, gl.ONE);

  let done = 0;
  let night = isNight() ? 1 : 0;
  /** 1 コマで重ねる枚数。端末に余裕があれば増やし、動く間のざらつきを減らす */
  let batch = 1;
  let heavy = false;
  const seen = watchVisible(canvas, (v) => v && wake());
  // 重ねる枚数は mfr と同じく、samples × exposures
  const goal = () => state.samples * (state.shutter ? 3 : 1);
  const lean = () =>
    real.checked ? [0, 0, 0, 0] : shape.softKnobs.map((v, i) => (v - presets.zigzag[i]) * (i % 2 ? -0.55 : 0.55));

  /** 描画の終わりを知らせる印。前の分が終わるまで次を積まないので、遅い端末でも画面が固まらない */
  let fence: WebGLSync | null = null;
  let sent = 0;
  let preview = false;
  let refine = 0;
  let fullBatch = false;
  document.addEventListener('visibilitychange', () => { fullBatch = false; });
  function tick(_: number, now: number): boolean {
    if (fence) {
      if (gl!.clientWaitSync(fence, 0, 0) === gl!.TIMEOUT_EXPIRED) return true;
      gl!.deleteSync(fence);
      fence = null;
      // 縮小表示や別タブでの待ち時間は、仕上げの描画速度に算入しない
      if (fullBatch) {
        heavy = (now - sent) / batch > 90;
        if (now - sent < 20) batch = Math.min(batch + 1, 6);
        else if (now - sent > 34) batch = Math.max(1, Math.floor(batch / 2));
      }
    }
    if (!seen.visible || real.checked || done >= goal()) return false;
    // 最新の入力を 240×135 で 1 枚だけ描き、静止後は同じバッファを全面クリアして積み直す
    fullBatch = !refine;
    if (preview) {
      trace1(3);
      preview = false;
    } else if (refine) return false;
    else for (let i = 0; i < batch && done < goal(); i++) trace1(1);
    fence = gl!.fenceSync(gl!.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl!.flush();
    sent = now;
    return true;
  }
  function trace1(scale: number) {
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, target);
    if (done === 0) {
      gl!.clearColor(0, 0, 0, 0);
      gl!.clear(gl!.COLOR_BUFFER_BIT);
    }
    gl!.useProgram(trace);
    gl!.viewport(0, 0, W / scale, H / scale);
    gl!.uniform2f(at.size, W / scale, H / scale);
    gl!.uniform1f(at.frame, frame);
    gl!.uniform1f(at.night, night);
    gl!.uniform4fv(at.lean, lean());
    gl!.uniform1f(at.shutter, state.shutter);
    gl!.uniform1f(at.gate, state.gate);
    gl!.uniform1i(at.pass, done);
    gl!.enable(gl!.BLEND);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    gl!.disable(gl!.BLEND);
    if (scale === 1) done++;
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.useProgram(show);
    gl!.viewport(0, 0, W, H);
    gl!.uniform1i(at.scale, scale);
    gl!.uniform1f(at.n, done || 1);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    root.dataset.done = `${done}/${goal()}`;
  }
  const wake = () => run(tick);
  const change = () => {
    state = read();
    done = 0;
    root.dataset.done = `0/${goal()}`;
    clearTimeout(refine);
    preview = !real.checked;
    refine = preview ? window.setTimeout(() => {
      refine = 0;
      preview = false;
      wake();
    }, 180) : 0;
    describe();
    wake();
  };
  const turnTo = (next: number) => {
    frame = ((next % 180) + 180) % 180;
    controls.frame.value = String(Math.round(frame) % 180);
    change();
  };
  for (const c of Object.values(controls))
    c.addEventListener('input', () => {
      if (c === controls.frame) frame = Number(c.value);
      change();
    });

  // 歯車の列とつながっている。スクロールや歯車で回ると、模型の時間も進む
  let turned = gears.turned;
  on('turn', (next) => {
    const d = next - turned;
    turned = next;
    if (seen.visible && !real.checked && !heavy) turnTo(frame + d * 60);
  });
  on('soft', () => seen.visible && (!heavy || shape.soft === shape.track) && change());
  onLight(() => {
    night = isNight() ? 1 : 0;
    change();
  });
  on('lit', (zone) => zone.contains(root) && gears.push(0.8));

  const showReal = () => {
    root.toggleAttribute('data-real-on', real.checked);
    label.textContent = real.checked ? 'mfr で描いた実物' : 'ブラウザーで描いた近似';
  };
  real.addEventListener('change', () => {
    // 実物の画像はフレーム 0 なので、近似の側も条件をそろえる
    if (real.checked) {
      frame = 0;
      controls.frame.value = '0';
      controls.shutter.value = '0';
      controls.gate.value = '100';
    }
    showReal();
    change();
  });

  // 絵をなぞって時間を進める。はじくと勢いが残る。縦の動きはページのスクロールに渡す
  let from: { x: number; frame: number; speed: number; time: number; last: number } | null = null;
  viewBox.addEventListener('pointerdown', (e) => {
    if (real.checked) return;
    from = { x: e.clientX, frame, speed: 0, time: e.timeStamp, last: e.clientX };
    viewBox.setPointerCapture(e.pointerId);
  });
  viewBox.addEventListener('pointermove', (e) => {
    if (!from) return;
    const dt = Math.max((e.timeStamp - from.time) / 1000, 0.001);
    from.speed = from.speed * 0.6 + ((e.clientX - from.last) / viewBox.clientWidth / dt) * 0.4;
    from.time = e.timeStamp;
    from.last = e.clientX;
    turnTo(from.frame + ((e.clientX - from.x) / viewBox.clientWidth) * 180);
    if (Math.round(frame) % 6 === 0) click();
  });
  const drop = (e: PointerEvent) => {
    if (!from) return;
    // 止めてから離した時は、はじいたことにしない
    if (!isCalm() && e.timeStamp - from.time < 80) gears.push(from.speed * 1.5);
    if (Math.abs(e.clientX - from.x) > 4) {
      find('orrery');
      log('天体模型を回した');
    }
    from = null;
  };
  viewBox.addEventListener('pointerup', drop);
  viewBox.addEventListener('pointercancel', drop);

  canvas.addEventListener('webglcontextlost', () => {
    real.checked = true;
    real.disabled = true;
    showReal();
  });
  root.dataset.live = '';
  showReal();
  change();
  }
}
