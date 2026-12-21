import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { bands, level, wave } from './audio';
import type { Phase } from './store';

const NOISE = `
vec3 h3(vec3 p){p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6)));return -1.+2.*fract(sin(p)*43758.5453);}
float ns(vec3 p){vec3 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);
 return mix(mix(mix(dot(h3(i),f),dot(h3(i+vec3(1,0,0)),f-vec3(1,0,0)),u.x),mix(dot(h3(i+vec3(0,1,0)),f-vec3(0,1,0)),dot(h3(i+vec3(1,1,0)),f-vec3(1,1,0)),u.x),u.y),
 mix(mix(dot(h3(i+vec3(0,0,1)),f-vec3(0,0,1)),dot(h3(i+vec3(1,0,1)),f-vec3(1,0,1)),u.x),mix(dot(h3(i+vec3(0,1,1)),f-vec3(0,1,1)),dot(h3(i+vec3(1,1,1)),f-vec3(1,1,1)),u.x),u.y),u.z);}`;
type Mood = { warm: number; turb: number; spin: number; flow: number; err: number; amp: number; glow: number };
const MOOD: Record<Phase, Mood> = {
  klar: { warm: .3, turb: .16, spin: .1, flow: 0, err: 0, amp: .35, glow: .75 },
  lytter: { warm: .06, turb: .13, spin: .16, flow: .25, err: 0, amp: 1, glow: 1 },
  analyse: { warm: .55, turb: .42, spin: .85, flow: .1, err: 0, amp: .3, glow: 1.05 },
  henter: { warm: .4, turb: .3, spin: .6, flow: -1, err: 0, amp: .3, glow: 1 },
  modtager: { warm: .2, turb: .24, spin: .5, flow: 1.3, err: 0, amp: .3, glow: 1.15 },
  udfører: { warm: .9, turb: .3, spin: .7, flow: -.7, err: 0, amp: .3, glow: 1.2 },
  taler: { warm: .62, turb: .18, spin: .2, flow: 0, err: 0, amp: 1.25, glow: 1.1 },
  fejl: { warm: .2, turb: .6, spin: .05, flow: 0, err: 1, amp: .3, glow: .9 },
};
const RINGS: [number, number, number, number, number, number][] = [ // radius, streger, bue, hældning x, hældning y, fart
  [1.62, 120, .82, 1.32, .12, .5], [1.86, 36, .55, 1.12, -.5, -.34], [2.08, 200, .94, 1.45, .42, .18], [2.42, 12, .36, .95, .85, -.6], [2.72, 72, .68, 1.52, -.12, .1]];

export class Core {
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(38, 1, .1, 60);
  private comp: EffectComposer; private bloom: UnrealBloomPass; private root = new THREE.Group(); private gyro: THREE.Group[] = []; private holo = new THREE.Group();
  private tw = new THREE.DataTexture(new Float32Array(256), 256, 1, THREE.RedFormat, THREE.FloatType); private tb = new THREE.DataTexture(bands, 64, 1, THREE.RedFormat);
  private u = { t: { value: 0 }, spin: { value: 0 }, lv: { value: 0 }, warm: { value: .3 }, turb: { value: .16 }, err: { value: 0 }, amp: { value: .4 }, glow: { value: 0 }, flow: { value: 0 }, px: { value: 1 }, born: { value: 0 }, wv: { value: this.tw }, bd: { value: this.tb }, off: { value: 0 } };
  private last = 0; private raf = 0; private dt = 16; private ratio = 1; private tick = 0; private place = { x: 0, y: 0, k: 1 }; private want = { x: 0, y: 0, k: 1 }; private mouse = { x: 0, y: 0 }; private mx = 0; private my = 0;
  phase: Phase = 'klar'; awake = false; fps = 60; calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.0; this.r.setClearColor(0);
    this.tw.magFilter = this.tw.minFilter = this.tb.magFilter = this.tb.minFilter = THREE.LinearFilter; this.tw.wrapS = THREE.RepeatWrapping;
    if (!this.r.extensions.has('OES_texture_float_linear')) this.tw.magFilter = this.tw.minFilter = THREE.NearestFilter;
    this.ratio = Math.min(devicePixelRatio || 1, 2);
    this.scene.add(this.root, this.holo); this.build();
    this.comp = new EffectComposer(this.r, new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 2 }));
    this.comp.addPass(new RenderPass(this.scene, this.cam)); this.bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), .42, .5, .34); this.comp.addPass(this.bloom); this.comp.addPass(new OutputPass());
    new ResizeObserver(() => this.size()).observe(canvas); this.size();
    addEventListener('pointermove', (e) => { this.mouse = { x: e.clientX / innerWidth - .5, y: e.clientY / innerHeight - .5 }; }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancelAnimationFrame(this.raf); else this.run(); });
  }
  private mat(vs: string, fs: string, extra: Record<string, { value: unknown }> = {}) {
    return new THREE.ShaderMaterial({ uniforms: { ...this.u, ...extra }, vertexShader: 'uniform float t,spin,lv,warm,turb,amp,flow,px,born,off;uniform sampler2D wv,bd;' + NOISE + vs,
      fragmentShader: `uniform float t,spin,lv,warm,turb,err,amp,glow,born;uniform sampler2D wv,bd;
      vec3 cy=vec3(.03,.50,1.),ice=vec3(.45,.86,1.),au=vec3(1.,.47,.09),rd=vec3(1.,.16,.08);vec3 tint(float w){return mix(mix(mix(cy,ice,.12),au,clamp(w,0.,1.)),rd,err*.85);}` + NOISE + fs,
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  }
  private build() {
    // Sværmen: punkter på en kugle, som forskydes af støj og af det rigtige lydspektrum.
    const n = 15000, p = new Float32Array(n * 3), g = new THREE.BufferGeometry();
    for (let i = 0; i < n; i++) { const y = 1 - (i + .5) / n * 2, a = i * 2.399963, q = Math.sqrt(1 - y * y); p.set([Math.cos(a) * q, y, Math.sin(a) * q], i * 3); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.boundingSphere = new THREE.Sphere(undefined, 9);
    const swarm = new THREE.Points(g, this.mat(`varying float d,z;void main(){vec3 p=position;float s=t*.22;
      float a=ns(p*1.7+vec3(0.,s,s*.6)),b=ns(p*4.2-vec3(s*1.7,0.,s));float f=texture2D(bd,vec2(abs(p.y)*.86+.02,.5)).r;
      d=a*turb*1.9+b*turb*.7+f*f*amp*.42+lv*amp*.10;float ca=cos(spin+p.y*.5),sa=sin(spin+p.y*.5);p.xz=mat2(ca,-sa,sa,ca)*p.xz;
      p*=(1.+d)*mix(3.4,1.,smoothstep(0.,1.,born-.12*abs(position.y)));vec4 m=modelViewMatrix*vec4(p,1.);z=smoothstep(-1.4,1.3,(m.z-modelViewMatrix[3].z)/length(modelMatrix[0].xyz));gl_Position=projectionMatrix*m;gl_PointSize=px*(1.3+2.6*z+max(d,0.)*5.)*7./-m.z*length(modelMatrix[0].xyz);}`,
      `varying float d,z;void main(){vec2 q=gl_PointCoord-.5;float a=smoothstep(.5,.05,length(q));gl_FragColor=vec4(tint(warm*.55+d*2.1)*(.10+z*z*.62+max(d,0.)*1.5+lv*amp*.25)*glow,a*(.12+z*.55)*born);}`));
    // Hjertet: et volumetrisk udseende lag med strålesløjfer omkring en gylden kerne.
    const heart = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 7.4), this.mat('varying vec2 v;void main(){v=uv*2.-1.;v*=3.7;vec4 m=modelViewMatrix*vec4(0.,0.,0.,1.);m.xy+=position.xy*length(modelMatrix[0].xyz);gl_Position=projectionMatrix*m;}',
      `varying vec2 v;void main(){float r=length(v),a=atan(v.y,v.x);vec3 q=vec3(v*1.5,t*.28);float n=ns(q+ns(q*1.8+t*.15)*1.4)*.5+.5;float pl=lv*amp;
      float c=exp(-r*r*(30.-14.*pl))*(1.5+pl)+exp(-r*r*5.)*(.16+.30*pl)*n*1.6;c*=.82+.36*ns(q*3.);vec2 d=vec2(cos(a),sin(a));float ray=pow(ns(vec3(d*2.6,t*.12))*.5+.5,3.)*ns(vec3(d*7.,t*.2+3.))+.0;
      float beam=max(ray,0.)*exp(-r*1.25)*(1.5+pl*2.)*smoothstep(.15,.9,r);float rim=exp(-pow((r-1.04)*6.,2.))*.10*(.6+n*.7);
      vec3 col=tint(1.05-.55*r)*c+tint(warm*.7+.12)*beam+tint(warm*.25)*rim;float fade=smoothstep(3.65,2.2,r);gl_FragColor=vec4(col*glow*born*fade,1.);}`)); heart.frustumCulled = false; heart.renderOrder = -1;
    // Lydbølgen: den faktiske bølgeform fra mikrofon eller stemme lagt om kernen.
    const wavering = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), this.mat('varying vec2 v;void main(){v=(uv*2.-1.)*3.5;vec4 m=modelViewMatrix*vec4(0.,0.,0.,1.);m.xy+=position.xy*length(modelMatrix[0].xyz);gl_Position=projectionMatrix*m;}',
      `varying vec2 v;void main(){float r=length(v);if(r<.9||r>2.6)discard;float a=atan(v.x,v.y)/6.28318;float m=abs(a)*2.;float w=texture2D(wv,vec2(m*.92+.04,.5)).r*smoothstep(0.,.1,m)*smoothstep(1.,.9,m);
      float e=0.;for(int i=0;i<3;i++){float k=float(i);float R=1.38+k*.035+w*amp*(1.25-k*.38)*(mod(k,2.)<.5?1.:-1.);e+=(.0034-.0008*k)/(abs(r-R)+.0040)*(1.-k*.28);}
      gl_FragColor=vec4(tint(warm*.5+abs(w)*1.8)*e*glow*(.30+min(1.,lv*3.)*.9)*smoothstep(0.,1.,born-.3)*smoothstep(2.55,1.75,r),1.);}`)); wavering.frustumCulled = false;
    this.root.add(heart, swarm, wavering);
    for (const [k, [R, ticks, arc, tx, ty]] of RINGS.entries()) {
      const s = R + .16, m = new THREE.Mesh(new THREE.PlaneGeometry(s * 2, s * 2), this.mat('varying vec2 v;uniform float S;void main(){v=(uv*2.-1.)*S;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        `varying vec2 v;uniform float R,N,A,K;float ln(float d,float w){float f=fwidth(d)*1.1;w=max(w,f*.55);return smoothstep(w+f,w-f*.2,abs(d));}
        void main(){float r=length(v);if(abs(r-R)>.15)discard;float a=atan(v.y,v.x)/6.28318+.5;float on=smoothstep(0.,.004,A*min(1.,born*1.4-.2)-a);
        float tk=abs(fract(a*N)-.5)/N*6.28318*r;float maj=step(.5,1.-step(.5,mod(floor(a*N),N>60.?10.:4.)));
        float e=ln(r-R,.0035)*.85+ln(tk,.0035)*step(r,R)*step(R-(.035+maj*.05),r)*.75+ln(r-R-.055,.0022)*step(fract(a*6.+K),.35)*.7+ln(r-R-.0,.017)*step(fract(a*3.+t*.03*(K-2.5)),.075)*1.5;
        float sw=pow(fract(a-t*.07*(K+1.)*.6),14.)*ln(r-R,.012)*2.;gl_FragColor=vec4(tint(mod(K,2.)*.72+warm*.4)*(e*(.62+lv*amp*.5)+sw)*glow*on,1.);}`,
        { R: { value: R }, N: { value: ticks }, A: { value: arc }, K: { value: k }, S: { value: s } }));
      const h = new THREE.Group(); h.rotation.set(tx, ty, 0); h.add(m); this.root.add(h); this.gyro.push(h);
    }
    // Støvet: driver roligt i hvile og strømmer ind eller ud, når data flytter sig.
    const dn = 2600, dp = new Float32Array(dn * 3), ds = new Float32Array(dn), dg = new THREE.BufferGeometry();
    for (let i = 0; i < dn; i++) { const z = Math.random() * 2 - 1, a = Math.random() * 6.283, q = Math.sqrt(1 - z * z); dp.set([Math.cos(a) * q, z, Math.sin(a) * q], i * 3); ds[i] = Math.random(); }
    dg.setAttribute('position', new THREE.BufferAttribute(dp, 3)); dg.setAttribute('s', new THREE.BufferAttribute(ds, 1)); dg.boundingSphere = new THREE.Sphere(undefined, 20);
    this.root.add(new THREE.Points(dg, this.mat(`attribute float s;varying float o,w;void main(){float q=fract(s-off*(.25+s*.5));float R=1.25+q*q*5.2;vec3 p=position*R;float a=t*.02*(1.+s)+q*.6;p.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*p.xz;
      vec4 m=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*m;float act=min(1.,abs(flow));o=smoothstep(0.,.1,q)*smoothstep(1.,.7,q)*mix(.32,1.,act)*step(s,mix(.5,1.,act));w=s;gl_PointSize=px*(1.2+s*2.2+act*1.4)*7./-m.z;}`,
      'varying float o,w;void main(){float a=smoothstep(.5,0.,length(gl_PointCoord-.5));gl_FragColor=vec4(tint(step(.8,w)*.9+warm*.3)*a*o*born,a*o);}')));
    this.cam.position.z = 7;
  }
  /** Hvor kernen skal være: midten, til siden for en visning, eller lille orb foran kloden. */
  move(x: number, y: number, k: number) { this.want = { x, y, k }; }
  setModel(o: THREE.Object3D | null) {
    this.holo.traverse((c) => { if (c instanceof THREE.Mesh || c instanceof THREE.LineSegments) { c.geometry.dispose(); (c.material as THREE.Material).dispose(); } }); this.holo.clear(); if (!o) return;
    const box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3()), k = 2.7 / Math.max(...box.getSize(new THREE.Vector3()).toArray(), 1e-6), g = new THREE.Group(); let edges = 0;
    o.updateMatrixWorld(true);
    o.traverse((m) => { if (!(m instanceof THREE.Mesh)) return; const geo = (m.geometry as THREE.BufferGeometry).clone().applyMatrix4(m.matrixWorld).translate(-c.x, -c.y, -c.z).scale(k, k, k); if (!geo.attributes.normal) geo.computeVertexNormals();
      g.add(new THREE.Mesh(geo, this.mat('varying vec3 n,p,e;void main(){n=normalize(normalMatrix*normal);p=position;vec4 m=modelViewMatrix*vec4(position,1.);e=-normalize(m.xyz);gl_Position=projectionMatrix*m;}',
        'varying vec3 n,p,e;void main(){float f=pow(1.-abs(dot(normalize(n),normalize(e))),1.8);float s=.55+.45*sin(p.y*90.-t*3.);float b=exp(-pow((p.y-(fract(t*.12)*4.-2.))*7.,2.));gl_FragColor=vec4(tint(b)*(f*.85+.05)*s+tint(.9)*b*.35,1.);}')));
      if (geo.attributes.position.count < 300000 && edges++ < 40) g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 24), new THREE.LineBasicMaterial({ color: 0x39cfff, transparent: true, opacity: .5, blending: THREE.AdditiveBlending, depthWrite: false }))); });
    this.holo.add(g);
  }
  turn(dx: number, dy: number) { this.holo.rotation.y += dx * .008; this.holo.rotation.x = Math.max(-1.2, Math.min(1.2, this.holo.rotation.x + dy * .008)); }
  private size() {
    const w = Math.max(2, this.canvas.clientWidth), h = Math.max(2, this.canvas.clientHeight), px = Math.min(this.ratio, Math.sqrt(8.4e6 / (w * h)));
    this.r.setPixelRatio(px); this.r.setSize(w, h, false); this.comp.setPixelRatio(px); this.comp.setSize(w, h); this.bloom.setSize(w * px * .5, h * px * .5);
    this.cam.aspect = w / h; this.cam.position.z = w < h ? 7 * Math.min(1.75, .5 + .62 * h / w) : 7; this.cam.updateProjectionMatrix(); this.u.px.value = px * h / 900 * (w < h ? .8 : 1);
  }
  run = () => { cancelAnimationFrame(this.raf); this.last = performance.now(); const f = (now: number) => { this.raf = requestAnimationFrame(f); this.step(Math.min(100, now - this.last)); this.last = now; }; this.raf = requestAnimationFrame(f); };
  step(ms: number) {
    const s = ms / 1000, m = MOOD[this.phase], u = this.u, k = 1 - Math.exp(-s * 3.2), q = 1 - Math.exp(-s * 14), lv = level(), slow = this.calm ? .3 : 1;
    u.t.value += s * slow; for (const key of ['warm', 'turb', 'err', 'amp', 'flow'] as const) u[key].value += (m[key] - u[key].value) * k;
    u.glow.value += ((this.awake ? m.glow : .4) - u.glow.value) * k; u.lv.value += (lv - u.lv.value) * (lv > u.lv.value ? q : k * 1.6); u.spin.value += s * (this.speed += (m.spin - this.speed) * k) * slow; u.off.value += s * u.flow.value * .55 + s * .012;
    u.born.value = Math.min(1.25, u.born.value + s * (this.awake ? .55 : .3) * (u.born.value < (this.awake ? 1.25 : .55) ? 1 : 0));
    (this.tw.image.data as unknown as Float32Array).set(wave); this.tw.needsUpdate = this.tb.needsUpdate = true;
    this.gyro.forEach((g, i) => { const [, , , tx, ty, v] = RINGS[i]; g.children[0].rotation.z += s * v * (.25 + this.speed * 1.9) * slow; g.rotation.x = tx + Math.sin(u.t.value * .13 + i) * .16; g.rotation.y = ty + Math.cos(u.t.value * .11 + i * 1.7) * .2; });
    const c = 1 - Math.exp(-s * 2.6), b = 1 + Math.sin(u.t.value * .9) * .012 + u.lv.value * .05 * m.amp; for (const key of ['x', 'y', 'k'] as const) this.place[key] += (this.want[key] - this.place[key]) * c;
    const hh = Math.tan(this.cam.fov * Math.PI / 360) * this.cam.position.z; this.root.position.set(this.place.x * hh * this.cam.aspect, this.place.y * hh, 0); this.root.scale.setScalar(this.place.k * b);
    this.mx += (this.mouse.x - this.mx) * c; this.my += (this.mouse.y - this.my) * c; this.root.rotation.set(this.my * .3 + .1, this.mx * .5, 0); this.holo.rotation.y += s * .25 * slow;
    if (this.holo.children.length) this.holo.position.set(.12 * hh * this.cam.aspect, 0, 0);
    this.comp.render(); this.adapt(ms);
  }
  private speed = .1;
  /** Holder billedhastigheden oppe ved at skrue på opløsningen, ikke på bevægelserne. */
  private adapt(ms: number) {
    this.dt += (ms - this.dt) * .04; this.fps = 1000 / this.dt;
    if (++this.tick < 150) return; this.tick = 0; const top = Math.min(devicePixelRatio || 1, 2);
    if (this.dt > 20 && this.ratio > .5) { this.ratio = Math.max(.5, this.ratio * .82); this.size(); } else if (this.dt < 11 && this.ratio < top) { this.ratio = Math.min(top, this.ratio * 1.1); this.size(); }
  }
}
