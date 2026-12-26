import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { bands, level, visemes } from './audio';
import { Avatar, NOISE } from './avatar';
import { Hammer, pose } from './hammer';
import { make, nodes, sphere, type Node, type Shape } from './shapes';
import type { Phase } from './store';
import { TASKS, type Task } from './task';

/** Tilstandene kommer fra serveren og lydkortet. Kernen finder aldrig selv på en tilstand. */
type Mood = { energy: number; think: number; spin: number; flow: number; err: number; arcs: number };
const MOOD: Record<Phase, Mood> = {
  klar: { energy: .50, think: 0, spin: .10, flow: .05, err: 0, arcs: .10 }, lytter: { energy: 1, think: 0, spin: .16, flow: 1.0, err: 0, arcs: .22 },
  analyse: { energy: .85, think: 1, spin: .95, flow: .2, err: 0, arcs: .45 }, henter: { energy: .8, think: .8, spin: .75, flow: -1, err: 0, arcs: .4 }, modtager: { energy: .9, think: .6, spin: .6, flow: 1.3, err: 0, arcs: .4 },
  udfører: { energy: 1, think: .3, spin: .8, flow: -.8, err: 0, arcs: .7 }, taler: { energy: 1, think: 0, spin: .22, flow: -.15, err: 0, arcs: .3 }, fejl: { energy: .55, think: 0, spin: .04, flow: 0, err: 1, arcs: .12 },
  advarer: { energy: 1, think: 0, spin: .7, flow: .35, err: .8, arcs: .55 },
};
export type Profile = 'eco' | 'balanced' | 'high' | 'ultra' | 'cinematic';
type Q = { ratio: number; points: number; hair: number; shadow: number; msaa: number; bloom: number; arcs: number; dust: number; mp: number };
export const PROFILES: Record<Profile, Q> = {
  eco: { ratio: .8, points: 24000, hair: .35, shadow: 0, msaa: 0, bloom: .25, arcs: 3, dust: .35, mp: 1.6e6 }, balanced: { ratio: 1, points: 52000, hair: .6, shadow: 1024, msaa: 2, bloom: .33, arcs: 3, dust: .6, mp: 3e6 },
  high: { ratio: 1.25, points: 110000, hair: 1, shadow: 2048, msaa: 4, bloom: .5, arcs: 5, dust: 1, mp: 5.5e6 }, ultra: { ratio: 1.5, points: 180000, hair: 1, shadow: 2048, msaa: 4, bloom: .5, arcs: 7, dust: 1, mp: 8.4e6 }, cinematic: { ratio: 2, points: 262144, hair: 1, shadow: 4096, msaa: 4, bloom: .5, arcs: 8, dust: 1, mp: 14e6 },
};
const ORDER: Profile[] = ['eco', 'balanced', 'high', 'ultra', 'cinematic'];
const N = 512, UNIT = 6.14; // UNIT: fra den gamle kernes mål til centimeter
const RINGS: [number, number, number, number, number, number][] = [[16.6, 180, .86, 1.36, .10, .5], [18.6, 48, .55, 1.18, -.36, -.30], [20.4, 240, .94, 1.46, .30, .16], [23.4, 16, .40, 1.06, .62, -.5], [26.5, 96, .70, 1.52, -.12, .1]];
const TILT: Partial<Record<Shape, number>> = { klode: .74, hus: .30, net: .14, fly: .34, boelge: .10 }, GAIN: Partial<Record<Shape, number>> = { emblem: .34, hammer: .26, lyn: .34, klode: .8, hus: .55, kalender: .5, net: .30, fly: .7, ansigt: .85 };
const ease = (x: number) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

export class Core {
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(26, 1, 1, 400); private comp!: EffectComposer; private bloom!: UnrealBloomPass; private grade!: ShaderPass; private rt: THREE.WebGLRenderTarget | null = null;
  private root = new THREE.Group(); private form = new THREE.Group(); private gyro: THREE.Group[] = []; private holo = new THREE.Group(); private key!: THREE.DirectionalLight; private spark!: THREE.PointLight; private rimB!: THREE.DirectionalLight; private rimG!: THREE.DirectionalLight;
  private tb = new THREE.DataTexture(bands, 64, 1, THREE.RedFormat); private smooth = { open: 0, wide: 0, round: 0, shut: 0, sib: 0 };
  private u = { tt: { value: 0 }, lv: { value: 0 }, energy: { value: 0 }, think: { value: 0 }, err: { value: 0 }, pulse: { value: 0 }, goldP: { value: 0 }, eyeOn: { value: 0 }, eyeA: { value: new THREE.Color(...TASKS.ro.a) }, eyeB: { value: new THREE.Color(...TASKS.ro.b) }, hot: { value: new THREE.Color(1, .22, .05) }, bd: { value: this.tb }, flow: { value: 0 }, off: { value: 0 }, px: { value: 1 }, born: { value: 0 }, day: { value: 1 }, storm: { value: 0 }, snow: { value: 0 }, boost: { value: 0 }, wind: { value: 0 }, br: { value: 0 }, pup: { value: .15 }, tear: { value: 0 }, wet: { value: 0 } };
  avatar = new Avatar(this.u); private pu!: Record<string, THREE.IUniform>; private points!: THREE.Points; private dust!: THREE.Points; private arcs: { m: THREE.Mesh; life: number; u: Record<string, THREE.IUniform> }[] = []; private shards!: THREE.InstancedMesh; private bif!: THREE.Mesh;
  private tex: Partial<Record<Shape, THREE.DataTexture>> = {}; private from: Shape = 'emblem'; to: Shape = 'emblem'; private next: Shape | null = null; private p = 1; private rate = 1; private ns: Node[] = []; private turnA = 0; private turnB = 0; private spinTo: number | null = null;
  private last = 0; private raf = 0; private dt = 16; private ratio = 1; private tick = 0; private place = { x: 0, y: 0, k: 1 }; private want = { x: 0, y: 0, k: 1 }; private mouse = { x: 0, y: 0 }; private mx = 0; private my = 0; private speed = .1; private exec = 0; private rift = 0; private riftGoal = 0; private slow = 0;
  phase: Phase = 'klar'; awake = false; fps = 60; low = 60; calm = matchMedia('(prefers-reduced-motion: reduce)').matches; bolts = true; night = false; q: Profile = 'high'; auto = true; gpu = ''; onStrike: (k: number) => void = () => {}; onNodes: ((n: { name: string; ok: boolean; x: number; y: number; z: number }[]) => void) | null = null; online = true;


  constructor(private canvas: HTMLCanvasElement, private base = 'static/core/', private v = '') {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.05; this.r.setClearColor(0x020408); this.r.shadowMap.type = THREE.PCFShadowMap;
    const gl = this.r.getContext(), d = gl.getExtension('WEBGL_debug_renderer_info'); this.gpu = d ? String(gl.getParameter(d.UNMASKED_RENDERER_WEBGL)).replace(/^ANGLE \([^,]*, /, '').replace(/ \(0x.*| Direct3D.*|,.*$/g, '') : '';
    this.tb.magFilter = this.tb.minFilter = THREE.LinearFilter;
    this.scene.add(this.root, this.holo); this.root.add(this.form); this.form.add(this.avatar.group); this.stage(); this.swarm(); this.lights(); this.hammer = new Hammer(this.u, NOISE, this.scene.environment); this.form.add(this.hammer.mesh);
    this.q = this.first(); this.apply();
    new ResizeObserver(() => this.size()).observe(canvas);
    addEventListener('pointermove', (e) => { this.mouse = { x: e.clientX / innerWidth - .5, y: e.clientY / innerHeight - .5 }; this.touched = performance.now(); }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancelAnimationFrame(this.raf); else this.run(); });
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); setTimeout(() => location.reload(), 1500); });
  }
  async load() { await this.avatar.load(this.base, this.v); this.avatar.density(PROFILES[this.q].hair); delete this.tex.ansigt; this.shape('ansigt'); }
  /** Startprofil efter det faktiske grafikkort. AUTO måler og retter derefter selv. */
  private first(): Profile { const g = this.gpu.toLowerCase(); if (/swiftshader|llvmpipe|basic render/.test(g)) return 'eco'; if (/rtx|radeon (rx|pro) ?[6-9]|\bm[1-9]\b|arc a7/.test(g)) return 'ultra'; if (/gtx|radeon|geforce|apple/.test(g)) return 'high'; return 'balanced'; }
  setProfile(p: Profile | 'auto') { this.auto = p === 'auto'; this.q = p === 'auto' ? this.first() : p; this.slow = 0; this.apply(); }
  private apply() {
    const q = PROFILES[this.q]; this.ratio = q.ratio; this.r.shadowMap.enabled = q.shadow > 0; this.key.castShadow = q.shadow > 0; if (this.key.shadow.mapSize.x !== (q.shadow || 1024)) { this.key.shadow.mapSize.setScalar(q.shadow || 1024); this.key.shadow.map?.dispose(); this.key.shadow.map = null; }
    this.points.geometry.setDrawRange(0, q.points); this.avatar.density(q.hair); this.dust.geometry.setDrawRange(0, Math.floor(3200 * q.dust)); this.arcs.forEach((a, i) => { if (i >= q.arcs) { a.m.visible = false; a.life = 0; } });
    this.rt?.dispose(); this.rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: q.msaa }); this.comp?.dispose(); this.comp = new EffectComposer(this.r, this.rt);
    this.comp.addPass(new RenderPass(this.scene, this.cam)); this.bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), .40, .62, .86); this.comp.addPass(this.bloom); this.comp.addPass(new OutputPass());
    this.grade = new ShaderPass({ uniforms: { tDiffuse: { value: null }, t: { value: 0 }, n: { value: 0 } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: `varying vec2 v;uniform sampler2D tDiffuse;uniform float t,n;void main(){vec2 d=v-.5;float r=dot(d,d);vec2 o=d*r*.006;vec3 c=vec3(texture2D(tDiffuse,v+o).r,texture2D(tDiffuse,v).g,texture2D(tDiffuse,v-o).b);
      c*=1.-smoothstep(.16,.62,r)*.62;float g=fract(sin(dot(gl_FragCoord.xy+t,vec2(12.9898,78.233)))*43758.5453)-.5;c+=g*.016;c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(1.,.72,.45)*.42,n);gl_FragColor=vec4(c,1.);}` }); this.comp.addPass(this.grade);
    this.size();
  }
  private lights() {
    // Et mørkt fotostudie af lysflader giver metallet noget at spejle.
    const s = new THREE.Scene(), add = (x: number, y: number, z: number, w: number, h: number, c: number, i: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    s.background = new THREE.Color(0x03070c); add(-7, 6, 6, 5, 7, 0xe6f4ff, 7.5); add(8, 2, 3, 1.6, 9, 0x38b6ff, 7); add(0, 9.5, -1, 9, 3, 0xbfe4ff, 4.5); add(-8, 0, -6, 2.0, 9, 0xffb765, 5); add(8, -1, -6, 2.6, 9, 0x0aa0ff, 5.5); add(3, -7, 6, 8, 1.4, 0x1c6fae, 3); add(2.5, 3, 9, .7, 4, 0xffffff, 3); add(0, -2, 10, 12, 3, 0x0b2436, 1.4);
    const pm = new THREE.PMREMGenerator(this.r); this.scene.environment = pm.fromScene(s, .035).texture; this.scene.environmentIntensity = .82; pm.dispose();
    this.key = new THREE.DirectionalLight(0xe4f3ff, 2.5); this.key.position.set(-26, 34, 44); const c = this.key.shadow.camera; c.left = -20; c.right = 20; c.top = 22; c.bottom = -20; c.near = 10; c.far = 110; this.key.shadow.bias = -.0012; this.key.shadow.normalBias = .10; this.key.shadow.radius = 3.5; this.key.shadow.intensity = .9;
    this.rimB = new THREE.DirectionalLight(0x1aa8ff, 3.6); this.rimB.position.set(42, 14, -24); this.rimG = new THREE.DirectionalLight(0xffa64d, 1.9); this.rimG.position.set(-40, 6, -30); this.spark = new THREE.PointLight(0x2ab4ff, 0, 70, 1.6); this.spark.position.set(3, 10, 20);
    this.root.add(this.key, this.key.target, this.rimB, this.rimB.target, this.rimG, this.rimG.target, this.spark);
  }
  private mat(vs: string, fs: string, extra: Record<string, THREE.IUniform> = {}, depthTest = true) {
    return new THREE.ShaderMaterial({ uniforms: { ...this.u, ...extra }, vertexShader: 'uniform float tt,lv,energy,think,flow,off,px,born,pulse;uniform sampler2D bd;' + NOISE + vs,
      fragmentShader: `uniform float tt,lv,energy,think,err,pulse,goldP,born,day;uniform vec3 hot;uniform sampler2D bd;vec3 cy=vec3(.0,.44,1.),ice=vec3(.55,.88,1.),au=vec3(1.,.58,.22);vec3 tint(float w){return mix(mix(cy,au,clamp(w,0.,1.)),hot,err*.9);}` + NOISE + fs, transparent: true, depthWrite: false, depthTest, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  }
  private stage() {
    // Rummet: dyb tåge og lyskegler, der bliver brudt af støv.
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthWrite: false, depthTest: false, uniforms: { ...this.u, asp: { value: 1 }, c: { value: new THREE.Vector2() } }, vertexShader: 'varying vec2 v;void main(){v=position.xy;gl_Position=vec4(position.xy,1.,1.);}', fragmentShader: `varying vec2 v;uniform float tt,energy,err,asp,born,lv,think,storm;uniform vec3 hot;uniform vec2 c;` + NOISE + `
      float cone(vec2 p,vec2 o,vec2 d,float w){vec2 q=p-o;float a=dot(q,d);float s=abs(q.x*d.y-q.y*d.x);return exp(-pow(s/(w*(.18+a)),2.))*smoothstep(-.1,.4,a)*exp(-a*.75);}
      void main(){vec2 p=vec2(v.x*asp,v.y),q=p-c;float r=length(q*vec2(1.,.92));q.x/=max(1.,asp/1.9);r=length(q*vec2(1.,.92));vec3 deep=vec3(.0024,.0088,.0165),blk=vec3(.0006,.0012,.0024);float n=fbm(vec3(q*1.5+vec2(tt*.012,0.),tt*.022)),m=fbm(vec3(q*3.6-vec2(0.,tt*.02),tt*.03+5.));
      vec3 col=mix(blk,deep,exp(-r*r*.9)*(.75+n*1.1));col+=vec3(.0,.030,.062)*pow(n,2.2)*exp(-r*r*.7)*(.55+energy*.6+lv*.8);col+=vec3(.040,.022,.008)*pow(m,3.)*exp(-pow(length(q-vec2(-.8,-.2)),2.)*2.2);
      float a=cone(p,c+vec2(-1.2,1.35),normalize(vec2(.72,-1.)),.34),b=cone(p,c+vec2(1.5,.9),normalize(vec2(-1.,-.36)),.22);col+=(vec3(.022,.034,.044)*a+vec3(.0,.032,.066)*b)*(.45+.9*m)*born;
      col+=vec3(.045,.11,.24)*storm*(pow(n,2.4)*1.5+pow(m,3.)*.9)*exp(-r*r*.32);col=mix(col,col.brg*vec3(.46,.12,.045)+hot*.010*exp(-r*r),min(1.,err*1.25));gl_FragColor=vec4(col*min(1.,.25+born),1.);}` })); bg.frustumCulled = false; bg.renderOrder = -10; bg.name = 'bg'; this.scene.add(bg);
    for (const [k, [R, ticks, arc, tx, ty]] of RINGS.entries()) {
      const s = R + 1.2, m = new THREE.Mesh(new THREE.PlaneGeometry(s * 2, s * 2), this.mat('varying vec2 v;varying vec3 w;uniform float S;void main(){v=(uv*2.-1.)*S;vec4 m=modelViewMatrix*vec4(position,1.);w=(m.xyz-modelViewMatrix[3].xyz)/length(modelViewMatrix[0].xyz);gl_Position=projectionMatrix*m;}',
        `varying vec2 v;varying vec3 w;uniform float R,N,A,K;float ln(float x,float w){float f=fwidth(x)*1.1;w=max(w,f*.55);return smoothstep(w+f,w-f*.2,abs(x));}
        void main(){float r=length(v);if(abs(r-R)>1.1)discard;float d=smoothstep(-30.,14.,w.z)*mix(1.,smoothstep(8.8,14.,length(w.xy*vec2(1.,.62)-vec2(0.,.2))),smoothstep(-3.,3.,w.z));float a=atan(v.y,v.x)/6.28318+.5;float on=smoothstep(0.,.004,A*clamp(born*1.5-.25-K*.05,0.,1.)-a);float tk=abs(fract(a*N)-.5)/N*6.28318*r;float maj=step(.5,1.-step(.5,mod(floor(a*N),N>100.?10.:4.)));
        float e=ln(r-R,.018)*.9+ln(tk,.02)*step(r,R)*step(R-(.22+maj*.34),r)*.6+ln(r-R-.42,.012)*step(fract(a*6.+K),.35)*.7+ln(r-R,.10)*step(fract(a*3.+tt*.03*(K-2.5)),.06)*1.2;float sw=pow(fract(a-tt*(.05+think*.12)*(K+1.)*.6),18.)*ln(r-R,.06)*(1.2+think*2.4);
        gl_FragColor=vec4((tint(.92)*e*(.34+goldP*1.6+lv*.25*energy)+tint(mod(K,2.)*.25)*sw)*on*d*(.45+energy*.55),1.);}`, { R: { value: R }, N: { value: ticks }, A: { value: arc }, K: { value: k }, S: { value: s } }));
      const h = new THREE.Group(); h.rotation.set(tx, ty, 0); h.add(m); this.root.add(h); this.gyro.push(h);
    }
    // Støv med dybdeskarphed: partikler uden for fokus bliver store og bløde.
    const dn = 3200, dp = new Float32Array(dn * 3), ds = new Float32Array(dn), dg = new THREE.BufferGeometry(); for (let i = 0; i < dn; i++) { const z = Math.random() * 2 - 1, a = Math.random() * 6.283, q = Math.sqrt(1 - z * z); dp.set([Math.cos(a) * q, z, Math.sin(a) * q], i * 3); ds[i] = Math.random(); }
    dg.setAttribute('position', new THREE.BufferAttribute(dp, 3)); dg.setAttribute('s', new THREE.BufferAttribute(ds, 1)); dg.boundingSphere = new THREE.Sphere(undefined, 120);
    this.dust = new THREE.Points(dg, this.mat(`attribute float s;varying float o,w,b;void main(){float q=fract(s*7.13-off*(.25+s*.5));float R=11.+q*q*36.;vec3 p=position*R;p.y+=1.;float a=tt*.03*(1.+s)+q*.7;p.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*p.xz;p+=vec3(sin(tt*.2+s*40.),cos(tt*.17+s*70.),0.)*.8;
      vec4 m=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*m;float act=min(1.,abs(flow));b=clamp(abs(m.z-modelViewMatrix[3].z-6.)/26.,0.,1.);o=smoothstep(0.,.12,q)*smoothstep(1.,.72,q)*mix(.45,1.,act)*step(fract(s*3.7),mix(.42,1.,act))/(1.+b*b*22.);w=s;gl_PointSize=px*(1.6+s*2.2+act*1.0+b*b*17.)*64./-m.z;}`,
      'varying float o,w,b;void main(){float l=length(gl_PointCoord-.5);float a=mix(smoothstep(.5,0.,l),smoothstep(.5,.42,l)*(.65+.35*smoothstep(.2,.48,l)),smoothstep(.15,.5,b));gl_FragColor=vec4(tint(step(.74,w)*.95)*a*o*born*(1.5+lv*2.*energy),1.);}')); this.dust.frustumCulled = false; this.root.add(this.dust);
    // Løsrevne titanfragmenter omkring skuldre og nakke
    const sg = new THREE.TetrahedronGeometry(1, 0); sg.scale(1, 1.5, .16); const sm = new THREE.MeshStandardMaterial({ color: 0x4b5a66, metalness: 1, roughness: .28 }); this.shards = new THREE.InstancedMesh(sg, sm, 90); this.shards.frustumCulled = false; this.root.add(this.shards);
    // Lyn: tynde buer mellem splinten og ringene
    const seg = 40, ap: number[] = [], ai: number[] = []; for (let i = 0; i <= seg; i++) { ap.push(i / seg, -1, 0, i / seg, 1, 0); if (i < seg) ai.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
    for (let k = 0; k < 8; k++) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(ap, 3)); g.setIndex(ai); const u = { A: { value: new THREE.Vector3() }, B: { value: new THREE.Vector3() }, sd: { value: 0 }, lf: { value: 0 }, wd: { value: .1 } };
      const m = new THREE.Mesh(g, this.mat(`uniform vec3 A,B;uniform float sd,lf,wd;varying float y,x;vec3 pt(float t){vec3 d=B-A;float L=length(d);vec3 n=normalize(cross(d,vec3(.3,.9,.2)))*1.,b=normalize(cross(d,n));float e=sin(t*3.14159);float s=sd;vec3 o=vec3(0.);float am=L*.16,f=2.;for(int i=0;i<5;i++){o+=am*((vn(vec3(t*f*2.,s,float(i)))-.5)*n+(vn(vec3(t*f*2.,s+9.,float(i)))-.5)*b)*2.;am*=.52;f*=2.;}return A+d*t+o*e;}
        void main(){x=position.x;y=position.y;vec4 a=modelViewMatrix*vec4(pt(x),1.),c=modelViewMatrix*vec4(pt(min(1.,x+.02)+.0001),1.);vec2 d=normalize(c.xy-a.xy+.00001);a.xy+=vec2(-d.y,d.x)*y*wd*7.;gl_Position=projectionMatrix*a;}`,
        'varying float y,x;uniform float lf;void main(){float d=abs(y);float c=smoothstep(.13,.03,d)*2.6+exp(-d*5.)*.42;gl_FragColor=vec4(mix(tint(0.),ice,smoothstep(.2,.02,d))*c*lf*smoothstep(1.,.75,x),1.);}', u)); m.visible = false; m.frustumCulled = false; this.root.add(m); this.arcs.push({ m, life: 0, u }); }
    // Bifrost: en portal af lys i husets egne farver
    this.bif = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { ...this.u, asp: { value: 1 }, k: { value: 0 }, c: { value: new THREE.Vector2() } }, vertexShader: 'varying vec2 v;void main(){v=position.xy;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: `varying vec2 v;uniform float tt,asp,k;uniform vec2 c;` + NOISE + `
      void main(){vec2 p=vec2(v.x*asp,v.y)-c;float r=length(p)+.0001,a=atan(p.y,p.x);float z=.42/r+tt*(1.4+k*2.2);float sw=a+.55*sin(z*.35)+k*1.5/(r+.35);vec3 q=vec3(cos(sw)*2.4,sin(sw)*2.4,z*.8);
      float n=fbm(q),s=pow(vn(vec3(cos(sw)*15.,sin(sw)*15.,z*.55)),5.)*3.2,s2=pow(vn(vec3(cos(sw)*34.,sin(sw)*34.,z*1.3)),9.)*7.;float hole=smoothstep(.0,.55,r);float w=max(2.6,asp*1.28);float open=smoothstep(k*w,k*w-.7,r)*smoothstep(0.,.08,k);
      vec3 col=vec3(.0,.10,.24)*n*n*2.2+vec3(.05,.55,1.)*s*n+vec3(1.,.62,.26)*s2*.75+vec3(.65,.92,1.)*pow(max(0.,1.-r*1.5),4.)*(.5+k*1.6);col*=mix(.55,1.,hole);float rim=exp(-pow((r-k*w+.35)*7.,2.))*step(k,.75);col+=vec3(.5,.88,1.)*rim*(.6+vn(vec3(a*5.,tt*6.,0.)));gl_FragColor=vec4(col*open,open*.96);}` })); this.bif.frustumCulled = false; this.bif.renderOrder = 50; this.bif.visible = false; this.scene.add(this.bif);
    this.cam.position.z = 64;
  }
  private swarm() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * N * 3), 3)); g.boundingSphere = new THREE.Sphere(undefined, 60);
    this.pu = { fA: { value: null }, fB: { value: null }, p: { value: 1 }, ra: { value: 0 }, rb: { value: 0 }, solid: { value: 0 }, wv: { value: new THREE.Vector2() }, isF: { value: new THREE.Vector2() }, hR: { value: new THREE.Vector3() }, hY: { value: 0 }, dns: { value: 1 }, ti: { value: new THREE.Vector2() }, hp: { value: new THREE.Vector4() }, gn: { value: new THREE.Vector2(1, 1) }, wild: { value: 1 } };
    this.points = new THREE.Points(g, this.mat(`uniform highp sampler2D fA,fB;uniform float p,ra,rb,solid,hY,dns,wild;uniform vec2 wv,isF,ti,gn;uniform vec3 hR;uniform vec4 hp;varying vec3 c;varying float al;
      mat3 rot(vec3 r){float a=cos(r.x),b=sin(r.x),d=cos(r.y),e=sin(r.y),f=cos(r.z),h=sin(r.z);return mat3(1,0,0,0,a,b,0,-b,a)*mat3(d,0,-e,0,1,0,e,0,d)*mat3(f,h,0,-h,f,0,0,0,1);}
      vec3 put(vec3 q,float an,float w,float f,float tl){if(f>.5)return rot(hR)*q+vec3(0.,hY,0.);if(w>.5){float r=length(q.xz);float b=texture2D(bd,vec2(clamp(r/14.,.02,.98),.5)).r;q.y+=1.+b*(5.5-r*.16)*sin(r*2.4-tt*5.)*.5+b*2.6+sin(r*1.2-tt*1.5+atan(q.z,q.x)*2.)*.32;q=vec3(q.x,q.y*.92-q.z*.36,q.z*.9+q.y*.2);}
        float s=sin(an),k=cos(an);q.xz=mat2(k,s,-s,k)*q.xz;q.y-=1.;float s2=sin(tl),k2=cos(tl);q.yz=mat2(k2,s2,-s2,k2)*q.yz;q.y+=1.;return q;}
      void main(){ivec2 uv=ivec2(gl_VertexID%${N},gl_VertexID/${N});vec4 A=texelFetch(fA,uv,0),B=texelFetch(fB,uv,0);float r=h1(vec3(float(gl_VertexID%4093),float(gl_VertexID/4093),1.7)),r2=h1(vec3(float(gl_VertexID%2039),float(gl_VertexID/2039),4.1));
      float d=r*.26+clamp((B.y+12.)/28.,0.,1.)*.20+clamp((12.-A.y)/28.,0.,1.)*.10;float q=smoothstep(d,d+.46,p);vec3 a=put(A.xyz,ra,wv.x,isF.x,ti.x),b=put(B.xyz,rb,wv.y,isF.y,ti.y);float e=sin(q*3.14159);
      vec3 s=mix(a,b,q);float an=e*(1.1+r*1.6)*wild;s.xz=mat2(cos(an),-sin(an),sin(an),cos(an))*s.xz;vec3 k=s*.13+vec3(0.,tt*.25,r2*2.);s+=(vec3(vn(k),vn(k+17.),vn(k+31.))-.5)*e*17.*wild+normalize(s+vec3(.01,0.,0.))*e*(2.+6.*r2*r2)*wild;s+=(vec3(vn(vec3(r*90.,tt*.6,1.)),vn(vec3(r*90.,tt*.6,7.)),vn(vec3(r*90.,tt*.6,3.)))-.5)*.16;
      float w=mix(A.w,B.w,step(.5,q)),br=floor(w*.5+.01),go=w-br*2.;vec4 m=modelViewMatrix*vec4(s,1.);gl_Position=projectionMatrix*m;
      float hot2=hp.w*q*smoothstep(.9962,.9990,dot(normalize(B.xyz-vec3(0.,1.,0.)),hp.xyz));go=max(go,hot2);br+=hot2*(7.+3.*sin(tt*4.));float atF=mix(isF.x,isF.y,step(.5,q));float vis=mix(1.,1.-solid,atF*(1.-e));float tw=.72+.28*sin(tt*(1.+r*3.)+r*60.);
      vec3 cy=mix(vec3(.0,.36,1.),vec3(.35,.85,1.),br*.42+r2*.2),au=vec3(1.,.60,.24);c=mix(cy,au,clamp(go,0.,1.))*(.34+br*.46+e*.7+lv*energy*.5+pulse*.5)*tw*mix(gn.x,gn.y,q);al=vis*born;gl_PointSize=min(px*(1.05+br*.42+r2*.7+e*.6)*dns*64./-m.z,px*9.);if(al<.01)gl_Position=vec4(2.,2.,2.,1.);}`,
      'varying vec3 c;varying float al;void main(){float a=smoothstep(.5,.08,length(gl_PointCoord-.5));gl_FragColor=vec4(mix(c,hot*dot(c,vec3(.34)),err*.85)*a*al,1.);}', this.pu)); this.points.frustumCulled = false; this.points.renderOrder = 5; this.root.add(this.points);
    this.shape('emblem'); this.pu.fA.value = this.pu.fB.value = this.tex.emblem;
  }
  private shape(s: Shape) { if (!this.tex[s]) { const t = new THREE.DataTexture(make(s, PROFILES.cinematic.points, N * N, this.avatar.surface.length ? this.avatar.surface : new Float32Array(4), this.ns), N, N, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; this.tex[s] = t; } return this.tex[s]!; }
  /** Laver formerne på forhånd, én pr. ledigt øjeblik, så et skift aldrig hakker. */
  warm() { const l: Shape[] = ['klode', 'hus', 'kalender', 'lyn', 'sky', 'boelge', 'hammer', 'fly']; const f = () => { const s = l.shift(); if (!s) return; this.shape(s); setTimeout(f, 350); }; setTimeout(f, 2500); }
  setNodes(l: { name: string; ok: boolean }[]) { const key = JSON.stringify(l); if (key === this.nsKey) return; this.nsKey = key; this.ns = nodes(l); const old = this.tex.net; delete this.tex.net; if (old) { if (this.pu.fA.value === old) this.pu.fA.value = this.shape('net'); if (this.pu.fB.value === old) this.pu.fB.value = this.shape('net'); old.dispose(); } }
  private nsKey = '';
  /** Opløs og saml igen. Et nyt mål undervejs venter kort; det igangværende skift bliver kørt hurtigt færdigt. */
  morph(s: Shape, fast = false) {
    if (s === 'ansigt' && !this.avatar.ready) return; if (s === (this.next ?? this.to)) return;
    if (this.p < 1) { this.next = s; this.rate = 3.2; return; }
    this.from = this.to; this.to = s; this.pu.fA.value = this.shape(this.from); this.pu.fB.value = this.shape(s); this.turnA = this.turnB; this.turnB = s === 'fly' ? -.55 : s === 'kalender' ? .18 : s === 'hus' ? -.5 : s === 'klode' ? -.35 : 0; this.p = 0; this.rate = fast || this.calm ? 1.7 : 1;
    if (this.from === 'emblem' && s === 'ansigt') this.smite(1.2);
    if (this.from === 'ansigt' || s === 'ansigt') this.onStrike(.35);
  }
  /** Bifrost. 0 lukket, 1 helt åben. */
  portal(k: number) { this.riftGoal = this.calm ? Math.min(k, .0) : k; }
  success() { this.u.goldP.value = 1; this.avatar.happy(); }
  strike(k = 1) { this.u.pulse.value = Math.max(this.u.pulse.value, k * .6); this.avatar.startle(k); if (this.bolts && !this.calm) for (let i = 0; i < 3; i++) this.arc(true); this.onStrike(k); }
  /** Drejer kloden til en destination og lader den lyse op. */
  spin(lon: number | null, lat = 0) { const v = lon === null ? null : sphere(lat, lon, 1); (this.pu.hp.value as THREE.Vector4).set(v?.[0] ?? 0, (v?.[1] ?? 1) - 1, v?.[2] ?? 0, v ? 1 : 0); this.spinTo = lon === null ? null : lon * Math.PI / 180; }
  private sky = 0; private echo = 0; private fresh = false; private up = new THREE.Vector3(0, 1, 0); private pose = pose; private hammer!: Hammer;
  /** Nedslag: lynet slår fra skyerne ned i hammeren og springer videre til ringen. */
  smite(k=1){if(!this.bolts||this.calm)return;const T=new THREE.Vector3(),at=(x:number,y:number,z:number)=>{const p=this.pose([x,y,z]);return T.set(...p).applyAxisAngle(this.up,-this.pu.rb.value).clone()},o=(Math.random()-.5)*9,hit=at(o,10.2,.5);
    this.bolt(new THREE.Vector3(o*1.6+(Math.random()-.5)*16,34,-6),hit,.22*k,.62);this.bolt(new THREE.Vector3(o+(Math.random()-.5)*26,32,-9),hit,.15*k,.42);
    for(const m of[-1,1])if(Math.random()<.8)this.bolt(hit,at(m*7.9,3+Math.random()*4,3.6),.11*k,.5);const an=Math.random()*6.283;this.bolt(hit,new THREE.Vector3(Math.cos(an)*12.6,1.2+Math.sin(an)*12.6,0),.12*k,.4);
    this.u.storm.value=k;this.echo=.13;this.u.pulse.value=Math.max(this.u.pulse.value,.22*k);this.spark.intensity=Math.max(this.spark.intensity,1100*k)}
  bolt(A:THREE.Vector3,B:THREE.Vector3,w:number,life:number){const a=this.arcs.slice(0,PROFILES[this.q].arcs).find((x)=>x.life<=0);if(!a)return;(a.u.A.value as THREE.Vector3).copy(A);(a.u.B.value as THREE.Vector3).copy(B);a.u.wd.value=w;a.life=life;a.u.sd.value=Math.random()*99;a.m.visible=true}
  private forge(s:number){const mine=(x:Shape)=>x==='emblem'||x==='hammer',h=mine(this.to),k=(h&&mine(this.from)?1:h?ease((this.p-.5)/.5):mine(this.from)?1-ease(this.p/.4):0)*ease((this.u.born.value-.25)/.8),H=this.hammer;H.u.dis.value=k>=.999?0:1.02*(1-k);H.mesh.visible=k>.004;H.mesh.rotation.y=-(h?this.pu.rb.value:this.pu.ra.value);
    this.u.storm.value*=Math.exp(-s*6);if(this.echo>0&&(this.echo-=s)<=0)this.u.storm.value=Math.max(this.u.storm.value,.7);
    if(!h||k<.98){this.sky=.35;this.fresh=true;return}
    if((this.sky-=s)<=0){this.sky=4.5+Math.random()*5;this.smite();if(this.fresh&&this.to==='hammer')this.onStrike(.6);this.fresh=false}
    if(this.bolts&&!this.calm&&Math.random()<s*.9){const e=()=>new THREE.Vector3(...this.pose([(Math.random()<.5?-1:1)*(3+Math.random()*4.6),5.7+(Math.random()-.5)*8,4.3])).applyAxisAngle(this.up,-this.pu.rb.value);this.bolt(e(),e(),.06,.3)}}
  private seen = 0; private touched = -1e9;
  /** Retningen fra hans øjne til dig, altså kameraet, uanset hvor på skærmen han står. */
  private aim() {const k=this.root.scale.x,p=this.root.position,e=this.avatar.eyeAt[0],x=this.cam.position.x-p.x,y=this.cam.position.y-p.y-(e?e.y:3)*k,z=this.cam.position.z-p.z-(e?e.z:9)*k,d=Math.hypot(x,z);return{ax:Math.atan2(x,z),ay:Math.atan2(y,d),v:k/d,side:p.x>.5?-1:p.x<-.5?1:Math.random()<.5?-1:1}}
  private arc(big = false) {
    const a = this.arcs.slice(0, PROFILES[this.q].arcs).find((x) => x.life <= 0); if (!a) return; const R = RINGS[Math.floor(Math.random() * 3)][0], an = Math.random() * 6.283, face = this.to === 'ansigt';
    (a.u.A.value as THREE.Vector3).copy(face ? this.avatar.shardAt : new THREE.Vector3((Math.random() - .5) * 8, 1 + (Math.random() - .5) * 8, 8)); if (!big && Math.random() < .6) (a.u.A.value as THREE.Vector3).set(Math.cos(an + .5) * R, 1 + Math.sin(an * 2) * 3, Math.sin(an + .5) * R);
    (a.u.B.value as THREE.Vector3).set(Math.cos(an) * R * 1.1, 1 + (Math.random() - .3) * 14, Math.sin(an) * R * .8); a.u.wd.value = big ? .16 : .085; a.life = big ? .5 : .26; a.u.sd.value = Math.random() * 99; a.m.visible = true; this.spark.intensity = Math.max(this.spark.intensity, big ? 1500 : 420);
  }
  private eyeTo = { a: new THREE.Color(...TASKS.ro.a), b: new THREE.Color(...TASKS.ro.b) };
  /** Øjnene glider over i opgavens farve. */
  look(t: Task) { this.eyeTo.a.setRGB(...TASKS[t].a); this.eyeTo.b.setRGB(...TASKS[t].b); }
  move(x: number, y: number, k: number) { this.want = { x, y, k }; }
  setModel(o: THREE.Object3D | null) {
    this.holo.traverse((c) => { if (c instanceof THREE.Mesh || c instanceof THREE.LineSegments) { c.geometry.dispose(); (c.material as THREE.Material).dispose(); } }); this.holo.clear(); if (!o) return;
    const box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3()), k = 2.7 * UNIT / Math.max(...box.getSize(new THREE.Vector3()).toArray(), 1e-6), g = new THREE.Group(); let edges = 0; o.updateMatrixWorld(true);
    o.traverse((m) => { if (!(m instanceof THREE.Mesh)) return; const geo = (m.geometry as THREE.BufferGeometry).clone().applyMatrix4(m.matrixWorld).translate(-c.x, -c.y, -c.z).scale(k, k, k); if (!geo.attributes.normal) geo.computeVertexNormals();
      g.add(new THREE.Mesh(geo, this.mat('varying vec3 n,p,e;void main(){n=normalize(normalMatrix*normal);p=position;vec4 m=modelViewMatrix*vec4(position,1.);e=-normalize(m.xyz);gl_Position=projectionMatrix*m;}',
        'varying vec3 n,p,e;void main(){float f=pow(1.-abs(dot(normalize(n),normalize(e))),1.8);float s=.55+.45*sin(p.y*15.-tt*3.);float b=exp(-pow((p.y-(fract(tt*.12)*24.-12.))*1.1,2.));gl_FragColor=vec4(tint(b)*(f*.85+.05)*s+tint(.9)*b*.35,1.);}')));
      if (geo.attributes.position.count < 300000 && edges++ < 40) g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 24), new THREE.LineBasicMaterial({ color: 0x39cfff, transparent: true, opacity: .5, blending: THREE.AdditiveBlending, depthWrite: false }))); }); this.holo.add(g);
  }
  turn(dx: number, dy: number) { this.holo.rotation.y += dx * .008; this.holo.rotation.x = Math.max(-1.2, Math.min(1.2, this.holo.rotation.x + dy * .008)); }
  size() {
    const w = Math.max(2, this.canvas.clientWidth), h = Math.max(2, this.canvas.clientHeight), px = Math.min(this.ratio * (Math.min(w, h) < 560 ? 1.7 : 1), Math.max(1, devicePixelRatio || 1) * 1.25, Math.sqrt(PROFILES[this.q].mp / (w * h)));
    this.r.setPixelRatio(px); this.r.setSize(w, h, false); this.comp.setPixelRatio(px); this.comp.setSize(w, h); const b = PROFILES[this.q].bloom; this.bloom.setSize(w * px * b, h * px * b);
    this.cam.aspect = w / h; this.cam.position.z = w < h ? 64 * Math.min(1.9, .52 + .66 * h / w) : 64; this.cam.updateProjectionMatrix(); this.u.px.value = px * h / 900 * (w < h ? .8 : 1);
  }
  halted = false; halt(on: boolean) { if (on === this.halted) return; this.halted = on; if (on) cancelAnimationFrame(this.raf); else this.run(); }
  run = () => { cancelAnimationFrame(this.raf); if (this.halted) return; this.last = performance.now(); const f = (now: number) => { this.raf = requestAnimationFrame(f); this.step(Math.min(100, now - this.last)); this.last = now; }; this.raf = requestAnimationFrame(f); };
  private o = new THREE.Object3D(); private seed = Array.from({ length: 90 }, () => [Math.random(), Math.random(), Math.random(), Math.random(), Math.random()]);
  step(ms: number) {
    const s = ms / 1000, m = MOOD[this.phase], u = this.u, k = 1 - Math.exp(-s * 3.2), lv = level(), vis = visemes(), slow = this.calm ? .3 : 1; u.tt.value += s * slow; const t = u.tt.value;
    const dim = this.awake ? (this.online ? 1 : .3) : .5; u.energy.value += (m.energy * dim - u.energy.value) * k; u.think.value += (m.think - u.think.value) * k; u.err.value += (m.err - u.err.value) * k; u.flow.value += (m.flow * slow - u.flow.value) * k; u.off.value += s * (u.flow.value * .5 + .012);
    u.lv.value += (lv - u.lv.value) * (lv > u.lv.value ? 1 - Math.exp(-s * 22) : 1 - Math.exp(-s * 7)); u.pulse.value *= Math.exp(-s * 3.6); u.goldP.value *= Math.exp(-s * 1.7); u.born.value = Math.min(1.25, u.born.value + s * .55); this.tb.needsUpdate = true;
    for (const c of ['open', 'wide', 'round', 'shut', 'sib'] as const) this.smooth[c] += (vis[c] - this.smooth[c]) * (1 - Math.exp(-s * 30));
    // Formskiftet: huden fordamper først, partiklerne overtager, og omvendt på vej tilbage.
    if (this.p < 1) { this.p = Math.min(1, this.p + s * this.rate * .62); if (this.p >= 1 && this.next) { const n = this.next; this.next = null; if (n !== this.to) { this.morph(n); } } }
    const F = this.to === 'ansigt', fg = this.avatar.ready ? (F ? ease((this.p - .52) / .48) : this.from === 'ansigt' ? 1 - ease(this.p / .42) : 0) : 0; this.exec += ((this.phase === 'udfører' ? 1 : 0) - this.exec) * k; this.avatar.u.dis.value = Math.max(1.12 * (1 - fg), this.exec * .30); this.avatar.group.visible = fg > .003;
    u.eyeOn.value += ((fg > .75 && this.awake && this.online ? 1 : fg > .75 ? .22 : 0) - u.eyeOn.value) * (1 - Math.exp(-s * 5));
    { const q = 1 - Math.exp(-s * 5); u.eyeA.value.lerp(this.eyeTo.a, q); u.eyeB.value.lerp(this.eyeTo.b, q); }
    const pu = this.pu; pu.p.value = this.p; pu.solid.value = ease((fg - .45) / .55); (pu.wv.value as THREE.Vector2).set(+(this.from === 'boelge'), +(this.to === 'boelge')); (pu.isF.value as THREE.Vector2).set(+(this.from === 'ansigt'), +F); (pu.ti.value as THREE.Vector2).set(TILT[this.from] ?? 0, TILT[this.to] ?? 0); const den = Math.sqrt(110000 / PROFILES[this.q].points); (pu.gn.value as THREE.Vector2).set((GAIN[this.from] ?? .8) * den, (GAIN[this.to] ?? .8) * den); this.points.visible = fg < .999 || this.p < 1; pu.dns.value = Math.sqrt(110000 / PROFILES[this.q].points) * .62 + .42; pu.wild.value = this.calm ? .25 : 1;
    const e = this.avatar.face.rotation; (pu.hR.value as THREE.Vector3).set(e.x, e.y, e.z); pu.hY.value = this.avatar.face.position.y;
    const rot = { klode: .16, hus: .14, net: .10, boelge: .06, sky: .05, emblem: 0, hammer: .0, fly: 0, kalender: 0, lyn: 0, ansigt: 0 } as Record<Shape, number>; this.turnB += s * rot[this.to] * slow; if (this.to === 'klode' && this.spinTo !== null) this.turnB += (Math.atan2(Math.sin(this.spinTo - this.turnB), Math.cos(this.spinTo - this.turnB))) * (1 - Math.exp(-s * 2.2)); pu.ra.value = this.turnA += s * rot[this.from] * slow; pu.rb.value = this.turnB + (['emblem', 'hammer', 'fly', 'kalender', 'lyn'].includes(this.to) ? Math.sin(t * .5) * .22 : 0);
    const c = 1 - Math.exp(-s * 2.6); this.mx += (this.mouse.x - this.mx) * c; this.my += (this.mouse.y - this.my) * c;
    this.seen+=((performance.now()-this.touched<1600?1:0)-this.seen)*(1-Math.exp(-s*3));
    this.avatar.animate(s * (this.calm ? .8 : 1), this.phase, lv, this.smooth, { x: this.mx * this.seen, y: this.my * this.seen, ...this.aim() }, this.calm, !this.awake);
    this.forge(s);
    // Ringe, fragmenter og lyn
    this.gyro.forEach((g, i) => { const [, , , tx, ty, v] = RINGS[i]; g.children[0].rotation.z += s * v * (.25 + (this.speed += (m.spin - this.speed) * k * .2) * 1.9) * slow; g.rotation.x = tx + Math.sin(t * .13 + i) * .10; g.rotation.y = ty + Math.cos(t * .11 + i * 1.7) * .14; });
    const out = 1 - fg; for (let i = 0; i < 90; i++) { const [a, b, d, f, h] = this.seed[i], side = i % 2 ? 1 : -1, l = (h + t * .012 * (1 + a)) % 1, x = side * (5.5 + a * 9.5) * (1 + l * .35 + out * .5), y = -15 + b * 7 + l * 9 + out * 3, z = -8 + d * 11; this.o.position.set(x, y, z); this.o.rotation.set(t * .16 * (a + .3) + b * 6, t * .13 * (b + .2) + d * 6, f * 6); this.o.scale.setScalar((.10 + f * f * .52) * Math.sin(l * Math.PI) * Math.min(1, u.born.value) * (1 - out * .55)); this.o.updateMatrix(); this.shards.setMatrixAt(i, this.o.matrix); } this.shards.instanceMatrix.needsUpdate = true;
    if (this.bolts && !this.calm && this.awake && this.online && (F || this.to === 'lyn') && Math.random() < s * (m.arcs * 1.6 + u.lv.value * 5 * m.arcs)) this.arc(); this.spark.intensity *= Math.exp(-s * 9); this.spark.color.setHex(m.err ? 0xff5a1e : 0x2ab4ff);
    for (const a of this.arcs) if (a.life > 0) { a.life -= s; if (Math.random() < s * 22) a.u.sd.value += 3.1; a.u.lf.value = Math.max(0, Math.min(1, a.life * 7)) * (.6 + .4 * Math.random()); if (a.life <= 0) a.m.visible = false; }
    this.rimB.color.setHex(0x1aa8ff).lerp(u.hot.value, u.err.value * .9); this.rimB.intensity = 1.7 + u.energy.value * 1.3 + u.pulse.value * 9; this.key.intensity = (this.awake ? 2.5 : 1.3) * (this.online ? 1 : .55); this.scene.environmentIntensity = (this.awake ? .82 : .5) * (this.online ? 1 : .55);
    // Placering på skærmen
    for (const key of ['x', 'y', 'k'] as const) this.place[key] += (this.want[key] - this.place[key]) * c; const hh = Math.tan(this.cam.fov * Math.PI / 360) * this.cam.position.z; this.root.position.set(this.place.x * hh * this.cam.aspect, this.place.y * hh - 1.2 * this.place.k, 0); this.root.scale.setScalar(this.place.k * (1 + Math.sin(t * .9) * .003)); this.cam.position.x = this.mx * 3.2; this.cam.position.y = -this.my * 2.2; this.cam.lookAt(0, 0, 0);
    const bg = (this.scene.getObjectByName('bg') as THREE.Mesh).material as THREE.ShaderMaterial, bf = this.bif.material as THREE.ShaderMaterial; bg.uniforms.asp.value = bf.uniforms.asp.value = this.cam.aspect; bg.uniforms.c.value.set(this.place.x * this.cam.aspect, this.place.y); bf.uniforms.c.value.copy(bg.uniforms.c.value);
    this.rift += Math.max(-s * 1.5, Math.min(s * .85, this.riftGoal - this.rift)); bf.uniforms.k.value = this.rift; this.bif.visible = this.rift > .002;
    this.holo.rotation.y += s * .25 * slow; if (this.holo.children.length) this.holo.position.set(.12 * hh * this.cam.aspect, 0, 0);
    this.grade.uniforms.t.value = t * 60 % 1000; this.grade.uniforms.n.value += ((this.night ? 1 : 0) - this.grade.uniforms.n.value) * c;
    if (this.onNodes && this.to === 'net' && this.p > .7) { const v = new THREE.Vector3(), a = pu.rb.value, S = Math.sin(a), K = Math.cos(a); this.root.updateMatrixWorld(); this.onNodes(this.ns.map((n) => { v.set(n.x * K - n.z * S, n.y, n.x * S + n.z * K); const z = v.z; this.root.localToWorld(v).project(this.cam); return { name: n.name, ok: n.ok, x: v.x * .5 + .5, y: .5 - v.y * .5, z }; })); }
    this.comp.render(); this.adapt(ms);
  }
  /** Måler billedhastigheden. AUTO skruer først på opløsning, så på profil, og hurtigere mens der tales eller lyttes. */
  private adapt(ms: number) {
    this.dt += (ms - this.dt) * .04; this.fps = 1000 / this.dt; if (ms < 95) this.low = Math.min(this.low + .05, 1000 / ms); if (!this.auto) return;
    const voice = this.phase === 'taler' || this.phase === 'lytter'; if (++this.tick < (voice ? 70 : 150)) return; this.tick = 0; const top = PROFILES[this.q].ratio;
    if (this.dt > (Math.min(innerWidth, innerHeight) < 560 ? 36 : 19.5)) { this.slow++; if (this.ratio > top * .62 && this.ratio > .5) { this.ratio *= .84; this.size(); } else if (this.slow > 1) { const i = ORDER.indexOf(this.q); if (i > 0) { this.q = ORDER[i - 1]; this.slow = 0; this.apply(); } } }
    else { this.slow = 0; if (this.dt < 12.5 && this.ratio < top * .98) { this.ratio = Math.min(top, this.ratio * 1.08); this.size(); } }
  }
  stats() { const i = this.r.info; return { fps: Math.round(this.fps), profile: this.q, auto: this.auto, ratio: +this.r.getPixelRatio().toFixed(2), px: [this.canvas.width, this.canvas.height], points: PROFILES[this.q].points, tris: this.avatar.tris, textures: i.memory.textures, gpu: this.gpu }; }
}
