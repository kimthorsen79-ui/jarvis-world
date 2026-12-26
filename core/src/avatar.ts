import * as THREE from 'three';
import type { Phase } from './store';
/**
 * Tordenguden. Ansigtets geometri og mimikformer bygger på ICT-FaceKit (MIT, © 2020 USC ICT) og er formet om til en egen, original karakter.
 * Alt afspilles i realtid: hver mimikform er en vægt fra 0 til 1, som lægges sammen i vertex-shaderen.
 */
type Buf = [number, number, string];
type Head = { parts: number[]; nv: number; scale: number; dscale: number; targets: string[]; bufs: Record<string, Buf>; beard: [number, number]; hair: [number, number]; brow: [number, number]; eyes: [number, number, number, number][]; shard: [number, number, number, number]; clasp: [number, number, number, number] };
export type Visemes = { open: number; wide: number; round: number; shut: number; sib: number };
export const COL = { obsidian: 0x020408, deep: 0x06121f, titan: 0x26333d, thunder: 0x00c8ff, arctic: 0xddf5ff, gold: 0xc5a46d, platinum: 0xb8c5d1 };
const W = 1024, SLOTS = 12;

export const NOISE = `
float h1(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h1(i),h1(i+vec3(1,0,0)),f.x),mix(h1(i+vec3(0,1,0)),h1(i+vec3(1,1,0)),f.x),f.y),mix(mix(h1(i+vec3(0,0,1)),h1(i+vec3(1,0,1)),f.x),mix(h1(i+vec3(0,1,1)),h1(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){return vn(p)*.55+vn(p*2.1+7.)*.3+vn(p*4.3+3.)*.15;}
`;
const MORPH = `uniform highp sampler2D mT;uniform highp sampler2D mN;uniform float mI[${SLOTS}];uniform float mW[${SLOTS}];
vec3 mo(highp sampler2D s,float id){int v=int(id+.5);ivec2 c=ivec2(v%${W},v/${W});vec3 o=vec3(0.);for(int k=0;k<${SLOTS};k++){if(abs(mW[k])>.0005)o+=texelFetch(s,c+ivec2(0,int(mI[k]+.5)),0).xyz*mW[k];}return o;}
`;
/** Hvor meget af kroppen, der er opløst: nederst flosser busten altid ud i rummet. */
const GONE = `uniform float dis;float gone(vec3 p){float n=fbm(p*.62+vec3(0.,-tt*.10,0.))*.75+vn(p*3.1)*.25;float e=smoothstep(-9.5,-18.5,p.y+abs(p.x)*.10)*1.05;return n-max(dis*1.12,e*.92)+.02;}
`;

export class Avatar {
  extra: ((g: Record<string, number>, t: number) => void) | null = null; group = new THREE.Group(); face = new THREE.Group(); ready = false; tris = 0;
  surface: Float32Array = new Float32Array(0); shardAt = new THREE.Vector3(); eyeAt: THREE.Vector3[] = [];
  private names: string[] = []; private w: Record<string, number> = {}; private goal: Record<string, number> = {};
  private lidU = { value: 1 }; private eyes: THREE.Mesh[] = []; private strands: { g: THREE.BufferGeometry; n: number }[] = [];
  private blinkT = 2; private blinkP = 1; gaze = { x: 0, y: 0, tx: 0, ty: 0, t: 0, hx: 0, hy: 0, off: false }; private tm = 0; private smile = 0; private jolt = 0; private nod = 0;
  u: Record<string, THREE.IUniform>;
  constructor(shared: Record<string, THREE.IUniform>) {
    this.u = { ...shared, mT: { value: null }, mN: { value: null }, mI: { value: new Array(SLOTS).fill(0) }, mW: { value: new Array(SLOTS).fill(0) }, dis: { value: 1.1 }, f1: { value: null }, f2: { value: null }, s1: { value: null }, s2: { value: null }, sway: { value: new THREE.Vector3() } };
    this.group.add(this.face);
  }
  async load(base: string, v: string) {
    const tex = async (n: string) => { const t = await new THREE.TextureLoader().loadAsync(`${base}${n}.webp?v=${v}`); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; return t; };
    const [raw, f1, f2, s1, s2] = await Promise.all([fetch(`${base}thor.bin?v=${v}`).then((r) => { if (!r.ok) throw new Error('Ansigtet kunne ikke hentes'); return r.arrayBuffer(); }), tex('front1'), tex('front2'), tex('side1'), tex('side2')]);
    Object.assign(this.u.f1, { value: f1 }); this.u.f2.value = f2; this.u.s1.value = s1; this.u.s2.value = s2;
    this.build(raw); this.ready = true;
  }
  private build(raw: ArrayBuffer) {
    const hl = new DataView(raw).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, hl))) as Head, o0 = 4 + hl;
    const get = <T,>(n: string): T => { const [o, c, t] = H.bufs[n], A = { i2: Int16Array, u2: Uint16Array, u1: Uint8Array }[t]!; return new A(raw, o0 + o, c) as T; };
    const q = get<Int16Array>('pos'), nv = H.nv, pos = new Float32Array(nv * 3); for (let i = 0; i < pos.length; i++) pos[i] = q[i] * H.scale;
    const idx = get<Uint16Array>('idx'), base = normals(pos, idx); this.names = H.targets;
    // Mimik som to teksturer: forskydning og ændring af normal pr. punkt.
    const R = Math.ceil(nv / W), rows = R * H.targets.length, T = new Uint16Array(W * rows * 4), N = new Uint16Array(W * rows * 4), hf = THREE.DataUtils.toHalfFloat, tmp = new Float32Array(pos.length);
    H.targets.forEach((name, k) => {
      const ii = get<Uint16Array>('i_' + name), d = get<Int16Array>('d_' + name), off = k * R * W; tmp.set(pos);
      for (let j = 0; j < ii.length; j++) for (let c = 0; c < 3; c++) { const x = d[j * 3 + c] * H.dscale; T[(off + ii[j]) * 4 + c] = hf(x); tmp[ii[j] * 3 + c] += x; }
      const m = normals(tmp, idx); for (let i = 0; i < nv; i++) for (let c = 0; c < 3; c++) { const x = m[i * 3 + c] - base[i * 3 + c]; if (Math.abs(x) > .004) N[(off + i) * 4 + c] = hf(x); }
    });
    const dt = (a: Uint16Array) => { const t = new THREE.DataTexture(a, W, rows, THREE.RGBAFormat, THREE.HalfFloatType); t.needsUpdate = true; return t; };
    this.u.mT.value = dt(T); this.u.mN.value = dt(N); this.u.mI.value.fill(0); this.rowsPer = R;
    const g = new THREE.BufferGeometry(), vid = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) vid[i * 3] = i;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(base, 3)); g.setAttribute('aS', new THREE.BufferAttribute(vid, 3)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
    g.addGroup(H.parts[0], H.parts[1] - H.parts[0], 0); g.addGroup(H.parts[1], H.parts[2] - H.parts[1], 1); g.boundingSphere = new THREE.Sphere(undefined, 40);
    const skin = new THREE.Mesh(g, [this.skin(), this.teeth()]); this.add(skin);
    for (const [k, c0, c1, big] of [['beard', 0x27303a, 0x9fadb9, 1], ['hair', 0x1c242c, 0x7f8e9b, 1], ['brow', 0x2b343c, 0x77858f, 0]] as const) {
      const [n, kk] = H[k], geo = tubes(get<Int16Array>(k + '_p'), get<Uint16Array>(k + '_v'), get<Uint8Array>(k + '_w'), n, kk, H.scale); this.strands.push({ g: geo, n: n * (kk - 1) * 18 });
      this.add(new THREE.Mesh(geo, this.strand(c0, c1, big)));
    }
    // Øjnene er rigtige kugler, der drejer. Låg følger blikket.
    for (const [x, y, z, r] of H.eyes) { const e = new THREE.Mesh(new THREE.SphereGeometry(r * 1.012, 48, 32).rotateX(Math.PI / 2), this.eye()); e.position.set(x, y, z); this.eyeAt.push(new THREE.Vector3(x, y, z + r)); this.eyes.push(e); this.face.add(e); const g = new THREE.Mesh(new THREE.PlaneGeometry(r * 5.2, r * 4.2), this.halo()); g.position.set(x, y, z + r * 1.6); g.renderOrder = 4; this.face.add(g); }
    this.gold(H.clasp); this.crystal(H.shard);
    // Punkter til partiklerne: jævnt fordelt over hud, skæg og hår.
    const pts: number[] = [], st = [get<Int16Array>('beard_p'), get<Int16Array>('hair_p'), get<Int16Array>('brow_p')]; const ar: number[] = []; let sum = 0;
    for (let i = 0; i < H.parts[1]; i += 3) { const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3; if (idx[i] >= 11248) break; const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) * (pos[a + 2] > 2 && pos[a + 1] > -9 ? 2.4 : pos[a + 1] < -11 ? .5 : .9); ar.push(sum); }
    const NP = 60000; for (let k = 0; k < NP; k++) {
      if (k % 5 < 3) { const t = Math.random() * sum; let lo = 0, hi = ar.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (ar[m] < t) lo = m + 1; else hi = m; }
        let u = Math.random(), v = Math.random(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const [a, b, c] = [0, 1, 2].map((j) => idx[lo * 3 + j] * 3); for (let j = 0; j < 3; j++) pts.push(pos[a + j] + (pos[b + j] - pos[a + j]) * u + (pos[c + j] - pos[a + j]) * v); pts.push(Math.random() < .08 ? 1 : 0); }
      else { const s = st[k % 5 === 3 ? 0 : Math.random() < .86 ? 1 : 2], i = Math.floor(Math.random() * s.length / 3) * 3; pts.push(s[i] * H.scale, s[i + 1] * H.scale, s[i + 2] * H.scale, Math.random() < .3 ? 1 : 0); }
    }
    this.surface = new Float32Array(pts);
  }
  private rowsPer = 1;
  private add(m: THREE.Mesh) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.customDepthMaterial = this.depth(); this.face.add(m); }
  /** Fælles vertexdel: mimik, hårets svaj og hvileposition til teksturer. */
  private hook(s: { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }, normal = true) {
    Object.assign(s.uniforms, this.u);
    s.vertexShader = 'attribute vec3 aS;varying vec3 vR,vRN,vS;uniform float tt,wind,br;uniform vec3 sway;' + MORPH + s.vertexShader;
    if (normal) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal=normalize(normal+mo(mN,aS.x));vRN=normal;{float d=position.y+3.55,w=exp(-pow(position.x/3.1,4.)-pow(d/1.25,4.))*smoothstep(5.5,7.5,position.z)*step(aS.x,11247.5);objectNormal=normalize(objectNormal*mix(vec3(1.),vec3(.75,.50,1.),w));}');
    s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `vR=position;vS=aS;vec3 transformed=position+mo(mT,aS.x);{float k=aS.y*aS.y;transformed+=sway*k+k*.10*vec3(sin(tt*1.1+position.y*.6+aS.z*5.),0.,cos(tt*.9+position.x*.7));transformed+=wind*k*(.65+.55*sin(tt*3.1+position.y*.45+aS.z*4.)+.25*sin(tt*7.3+aS.z*9.))*vec3(1.,.10,.22);{float d=position.y+3.55,w=exp(-pow(position.x/3.1,4.)-pow(d/1.25,4.))*smoothstep(5.5,7.5,position.z)*step(aS.x,11247.5);transformed.y-=d*.46*w;transformed.z-=.26*w*exp(-d*d*1.1);if(aS.x>14061.5&&aS.y<.001){float up=aS.x>17038.5?step(aS.x,19246.5):step(-3.30,position.y);transformed.x*=.90;transformed.z-=.85;transformed.y+=mix(-.16,.20,up);}float m=step(.02,aS.y)*exp(-pow(position.x/3.6,4.)-pow((position.y+2.7)/1.3,4.))*smoothstep(6.,8.,position.z);transformed.y-=m*aS.y*.44;transformed.z+=m*aS.y*.22;}transformed+=br*smoothstep(-6.5,-13.,position.y)*vec3(position.x*.035,.42,.38);}`);
  }
  private depth() { const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); m.onBeforeCompile = (s) => { this.hook(s, false); s.vertexShader = s.vertexShader.replace('varying vec3 vR,vRN,vS;', 'varying vec3 vR,vS;'); s.fragmentShader = 'varying vec3 vR;uniform float tt;' + NOISE + GONE + s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(gone(vR)<0.)discard;'); }; m.customProgramCacheKey = () => 'dyb'; return m; }
  private skin() {
    const m = new THREE.MeshPhysicalMaterial({ color: 0x3a4854, metalness: .70, roughness: .42, clearcoat: .55, clearcoatRoughness: .30, envMapIntensity: 1 });
    m.onBeforeCompile = (s) => {
      this.hook(s); s.vertexShader = s.vertexShader.replace('void main() {', 'varying mat3 vNM;void main() {vNM=normalMatrix;');
      s.fragmentShader = `varying vec3 vR,vRN,vS;varying mat3 vNM;uniform float tear,wet;uniform float tt,lv,err,pulse,think,energy,goldP,snow,boost;uniform vec3 hot;uniform sampler2D f1,f2,s1,s2,bd;` + NOISE + GONE + s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
        float gg=gone(vR);if(gg<0.)discard;
        vec3 an=normalize(vRN);vec2 uF=vec2((vR.x+13.)/26.,1.-(14.-vR.y)/26.);float sd=step(0.,-vR.x);vec2 uS=vec2((clamp((vR.z+13.)/26.,.002,.998)+sd)*.5,uF.y);
        float bl=smoothstep(.42,.68,abs(an.x)/(abs(an.x)+max(an.z,0.)+.0001));bl=max(bl,step(an.z,-.02)*step(vR.z,3.));
        vec3 A1=texture2D(f1,uF).rgb,B1=texture2D(s1,uS).rgb,A2=texture2D(f2,uF).rgb,B2=texture2D(s2,uS).rgb;
        vec2 gF=(A1.rg*255.-128.)/53.34,gS=(B1.rg*255.-128.)/53.34;vec3 gr=mix(vec3(gF,0.),vec3(0.,gS.y,gS.x),bl);
        float gm=smoothstep(.25,.7,mix(A1.b,B1.b,bl)),en=mix(A2.r,B2.r,bl),ph=mix(A2.g,B2.g,bl),oc=mix(A2.b,B2.b,bl);
        float inn=step(11247.5,vS.x);float skull=smoothstep(8.2,10.,vR.y);float up=mix(1.,smoothstep(.80,.45,abs(an.y)),smoothstep(-6.5,-8.,vR.y));gm*=(1.-inn)*up;en*=(1.-inn)*up;gr*=up;float lo=mix(1.,1.-bl,smoothstep(-7.,-8.5,vR.y));gm*=lo;gr*=lo;en*=lo;
        float lips=exp(-pow(vR.x/2.6,4.)-pow((vR.y+3.45)/.78,4.))*step(6.,vR.z);
        diffuseColor.rgb*=mix(1.,.72+.5*fbm(vR*1.7),.8)*mix(.35,1.,oc)*(1.-inn*.93);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.085,.088,.095),lips*.62);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.95,.62,.27),gm);
        float sn=snow*.8*smoothstep(.66,1.02,vn(vR*2.3)*.38+vn(vR*9.)*.22+an.y*.72)*(1.-inn)*(1.-lips);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.90,1.),sn);`)
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor*=1.-sn;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor+.16*(vn(vR*5.)-.5)+.12*(vn(vR*31.)-.5)+lips*.22,.24,gm);roughnessFactor=mix(roughnessFactor,.85,max(inn,sn));\nfloat tB=0.,tW=0.;if(tear>.004&&vR.y<3.6&&vR.y>-3.2&&vR.z>6.5){float ax=abs(vR.x),sd=vR.x>0.?.37:0.;for(int i=0;i<2;i++){float fi=float(i);\nfloat x0=i==0?mix(2.72,2.02,smoothstep(-1.2,2.8,vR.y)):mix(4.05,3.72,smoothstep(-1.,2.8,vR.y));x0+=.07*sin(vR.y*2.1+fi*2.+sd*9.)+.03*sin(vR.y*5.3+sd*4.);float dx=ax-x0;\nfloat amt=i==0?smoothstep(.02,.35,tear):smoothstep(.45,.9,tear);float ph=fract(tt*(.23+.05*fi)+sd+fi*.45),gr=smoothstep(0.,.28,ph),sl=max(0.,(ph-.28)/.72);\nfloat yb=2.92-5.6*(pow(sl,1.5)+.035*sin(sl*19.)*sl),dy=vR.y-yb;float bead=exp(-pow(dx/(.20*gr+.02),2.)-(dy>0.?pow(dy/(.20+.55*sl),2.):pow(dy/.22,2.)))*gr;\nfloat trk=exp(-pow(dx/.12,2.))*smoothstep(3.0,2.7,vR.y)*smoothstep(-3.2,-2.2,vR.y)*(.45+.55*smoothstep(yb-.1,yb+.3,vR.y));tB=max(tB,bead*amt);tW=max(tW,trk*amt);}}\nroughnessFactor=mix(roughnessFactor,.06,clamp(tB*1.6+tW,0.,1.));\nfloat dr=0.;if(wet>.004){vec3 wp=vR*vec3(3.4,1.5,3.4)+vec3(0.,tt*1.25,0.);dr=wet*smoothstep(.66,.80,vn(wp)*.72+vn(vR*vec3(9.,5.,9.)+vec3(0.,tt*2.1,0.))*.30);roughnessFactor=mix(roughnessFactor*(1.-.45*wet),.05,dr);}')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat*=1.-lips*.9;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {float fd=smoothstep(.09,.02,length(fwidth(vR)));vec3 p=vR*13.;vec3 fine=(vec3(vn(p+vec3(.4,0,0)),vn(p+vec3(0,.4,0)),vn(p+vec3(0,0,.4)))-vn(p))*.16*fd;vec3 g3=gr*(1.-inn)+fine;g3-=an*dot(g3,an);normal=normalize(normal-vNM*g3);}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if(tear>.004||wet>.004){float hh=tB*.18+tW*.05+dr*.07;vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition),R1=cross(sy,normal),R2=cross(normal,sx);float dt=dot(sx,R1);normal=normalize(abs(dt)*normal-sign(dt)*(dFdx(hh)*R1+dFdy(hh)*R2));}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance+=vec3(.30,.50,.66)*dr*.10;totalEmissiveRadiance+=vec3(.42,.78,1.)*(pow(tB,1.5)*.85+tW*.20)*tear;
        {float bd1=texture2D(bd,vec2(clamp(ph*.9,.02,.95),.5)).r;float w1=pow(fract(ph*2.2-tt*(.16+think*.55)),7.),w2=pow(fract(ph*5.+tt*.21+vR.x*.05),16.);
        float e=en*en*(.05+.10*energy+w1*(.55+1.6*think+boost)+w2*.35+lv*(.25+bd1*1.6)*energy+pulse*.75);
        vec3 cold=mix(vec3(.0,.40,1.),vec3(.30,.82,1.),clamp(e*1.5,0.,1.));totalEmissiveRadiance+=mix(cold,hot,err)*e*2.1;
        totalEmissiveRadiance+=vec3(1.,.55,.18)*gm*(.05+.55*pow(fract(ph*3.-tt*.22),18.)+lv*.25*energy+goldP*1.6);
        totalEmissiveRadiance*=1.-inn;float rim=pow(1.-saturate(dot(normalize(normal),normalize(vViewPosition))),3.6);totalEmissiveRadiance+=mix(vec3(.0,.16,.30),hot*.4,err)*rim*(.35+.4*energy)*(1.-inn);
        totalEmissiveRadiance+=mix(vec3(.05,.65,1.),vec3(1.,.62,.25),vn(vR*2.)*.5+goldP*.5)*smoothstep(.055,.0,gg)*(.22+2.4*smoothstep(.0,.25,dis));}`);
      s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight*=mix(1.,.05,inn)*mix(.25,1.,smoothstep(.0,.16,gg+dis*4.))*mix(1.,smoothstep(-17.,-11.,vR.y),.9);\n#include <opaque_fragment>');
    }; m.customProgramCacheKey = () => 'hud'; return m;
  }
  private teeth() {
    const m = new THREE.MeshPhysicalMaterial({ color: 0xd8cfbd, metalness: 0, roughness: .42, clearcoat: .35, clearcoatRoughness: .3, envMapIntensity: .55 });
    m.onBeforeCompile = (s) => { this.hook(s); s.fragmentShader = 'varying vec3 vR,vS;uniform float tt,lv,energy;' + NOISE + GONE + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif(gone(vR)<0.)discard;float gum=step(vS.x,17038.5);diffuseColor.rgb=mix(diffuseColor.rgb*mix(vec3(.80,.70,.56),vec3(1.),smoothstep(1.7,.6,abs(vR.y+3.4)))*mix(.35,.80,smoothstep(7.,10.2,vR.z)),vec3(.17,.055,.055)*smoothstep(5.,9.5,vR.z),gum);').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(0.,.35,.8)*gum*lv*energy*.35;').replace('#include <opaque_fragment>', 'outgoingLight*=mix(.62*smoothstep(5.,10.,vR.z),.42*smoothstep(6.5,9.8,vR.z),gum);\n#include <opaque_fragment>'); };
    m.customProgramCacheKey = () => 'tand'; return m;
  }
  private strand(c0: number, c1: number, glow: number) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: .27, envMapIntensity: 1.25 }), a = new THREE.Color(c0), b = new THREE.Color(c1);
    m.onBeforeCompile = (s) => { this.hook(s); s.uniforms.ca = { value: a }; s.uniforms.cb = { value: b }; s.uniforms.gl = { value: glow };
      s.fragmentShader = 'varying vec3 vR,vS;uniform float tt,lv,err,energy,pulse,goldP,gl,snow,boost;uniform vec3 ca,cb,hot;' + NOISE + GONE + s.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\nfloat gg=gone(vR);if(gg<0.)discard;diffuseColor.rgb=mix(ca,cb,clamp(vS.z*vS.z*.9+vS.y*.22,0.,1.))*mix(.07,1.,smoothstep(0.,.6,vS.y));float au=step(.955,vS.z)*gl;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.95,.62,.27),au);float sn=snow*smoothstep(.50,.66,vn(vR*1.5)*.6+vn(vR*4.6)*.3+vS.z*.16)*smoothstep(.12,.4,vS.y);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.82,.91,1.),sn);').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor*=1.-sn;').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.9,sn);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {float r=fract(vS.z*37.);float el=step(.90-boost*.10,r)*pow(fract(vS.y*.9-tt*(.35+r*.5)+r*9.),9.)*gl;totalEmissiveRadiance+=mix(vec3(.02,.55,1.),hot,err)*el*(.35+energy*.9+lv*2.2*energy+pulse*.6+boost*1.5);
        totalEmissiveRadiance+=vec3(1.,.6,.22)*au*goldP*1.5+mix(vec3(.05,.65,1.),vec3(1.,.62,.25),r)*smoothstep(.05,0.,gg)*(.1+2.*smoothstep(0.,.25,dis));}`); };
    m.customProgramCacheKey = () => 'str' + glow + c0; return m;
  }
  /** Skæret omkring øjnene. Følger øjenfarven og slukker, når han blinker. */
  private halo() { return new THREE.ShaderMaterial({ uniforms: { ...this.u, lid: this.lidU }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, vertexShader: 'varying vec2 v;void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec2 v;uniform float eyeOn,err,energy,lv,dis,lid;uniform vec3 hot,eyeA;void main(){float r=dot(v,v);if(r>1.)discard;float g=exp(-r*5.)*(1.-r);gl_FragColor=vec4(mix(eyeA,hot,err)*g*eyeOn*lid*(1.-smoothstep(.2,.6,dis))*(.02+energy*.05+lv*.09),1.);}' }); }
  private eye() {
    const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: .2, clearcoat: 1, clearcoatRoughness: .03, envMapIntensity: .9 });
    m.onBeforeCompile = (s) => { Object.assign(s.uniforms, this.u); s.vertexShader = 'varying vec3 vE;varying vec3 vEw,vEv;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvE=normalize(position);vEw=mat3(modelMatrix)*position;').replace('#include <project_vertex>', '#include <project_vertex>\nvEv=transpose(mat3(modelViewMatrix))*(-mvPosition.xyz);');
      s.fragmentShader = 'varying vec3 vE,vEw,vEv;uniform float tt,lv,err,energy,pulse,dis,eyeOn,pup,storm,tear;uniform vec3 hot,eyeA,eyeB;' + NOISE + s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
        if(dis>.55)discard;float a0=acos(clamp(vE.z,-1.,1.));
        // Hornhinden bryder lyset: irisen ligger et stykke inde i øjet og forskyder sig, når han drejer det
        vec3 ev=normalize(vEv);vec3 ei=vE-ev*(.085/max(.35,dot(ev,vE)))*smoothstep(.46,.30,a0);ei=normalize(ei);
        float a=acos(clamp(ei.z,-1.,1.)),th=atan(ei.y,ei.x),R=.392,P=pup*(1.+.010*sin(th*5.+1.)+.006*sin(th*11.));
        float ir=smoothstep(R+.012,R-.012,a0),pu=smoothstep(P-.007,P+.010,a),q=clamp((a-P)/(R-P),0.,1.);
        // Trådene er fæstnet i pupilkanten, så de strækkes og presses sammen med den
        vec2 dir=vec2(cos(th),sin(th));float f1=vn(vec3(dir*13.,q*1.6)),f2=vn(vec3(dir*34.+q*1.5,q*2.4+4.)),f3=vn(vec3(dir*70.,q*3.+9.));float fi=f1*.40+f2*.38+f3*.22;fi=smoothstep(.22,.80,fi);
        float col=smoothstep(.10,.0,abs(q-.30-.10*(f1-.5)));float crypt=smoothstep(.62,.82,vn(vec3(dir*7.,q*3.5+20.)))*smoothstep(.2,.4,q)*smoothstep(1.,.7,q);
        float shade=smoothstep(1.25,.35,vEw.y+abs(vEw.x)*.25);
        vec3 scl=mix(vec3(.34,.37,.40),vec3(.12,.14,.17),smoothstep(.45,1.0,a0))*(.25+.75*shade);scl=mix(scl,scl*vec3(1.25,.62,.60),tear*(.35+.65*smoothstep(.4,.9,a0)));
        vec3 iri=mix(eyeA*.10,mix(eyeA,eyeB,.45)*.50,fi)*(1.-crypt*.65);
        diffuseColor.rgb=mix(scl,iri,ir);diffuseColor.rgb*=mix(1.,.0,(1.-pu)*ir);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.6,(1.-pu)*ir);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {vec3 c=mix(mix(eyeA,eyeB,fi*.55+col*.35),hot,err);
        // Lyn, der løber ud gennem irisen fra pupillen
        float bz=vn(vec3(dir*5.,q*1.5-tt*.9)),bolt=pow(1.-abs(bz-.5)*2.,18.);float run=.35+.65*pow(vn(vec3(dir*2.,tt*.8)),2.)*2.;
        float edge=smoothstep(R,R-.05,a0),limb=smoothstep(.045,.0,abs(a0-R+.035));
        float g=(.05+.52*fi*fi*(1.-.55*q)+col*.30+limb*.16+bolt*run*(.55+lv*1.2+energy*.25))*(1.-crypt*.7)*ir*pu*edge;
        g+=smoothstep(.030,.0,abs(a-P-.012))*.55*ir;
        totalEmissiveRadiance+=c*g*eyeOn*(.50+energy*.62+lv*.55*energy+pulse)*(.40+.60*shade);
        // Dybt i pupillen anes et uvejr
        float sw=th+a*9.-tt*.35;float deep=pow(fbm(vec3(cos(sw)*1.6,sin(sw)*1.6,a*12.-tt*.4)),3.);totalEmissiveRadiance+=c*(1.-pu)*ir*eyeOn*deep*(.10+storm*1.4+pulse*1.2)*smoothstep(P,P*.3,a);
        float vein=pow(1.-abs(vn(vE*7.)-.5)*2.,14.)*smoothstep(.45,.8,a0);totalEmissiveRadiance+=eyeA*.8*vein*.16*energy*eyeOn;
        // Våde lysglimt: de bliver stående, mens øjet drejer under dem
        vec3 nn=normalize(normal);vec2 h1p=(nn.xy-vec2(-.17,.20))*vec2(1.,1.15),h2p=nn.xy-vec2(.15,-.17);float w=smoothstep(.085,.060,length(h1p))*.85+smoothstep(.040,.022,length(h2p))*.35;totalEmissiveRadiance+=vec3(.90,.96,1.)*w*(.30+.70*shade)*(.35+.65*eyeOn);float pool=smoothstep(-.42,-.62,vEw.y+.03*sin(vEw.x*4.+tt*1.7));totalEmissiveRadiance+=vec3(.60,.82,1.)*tear*(pool*.34+w*.35);}`); };
    m.customProgramCacheKey = () => 'øje'; return m;
  }
  private rigid(g: THREE.BufferGeometry, vid: number, mat: THREE.Material) { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a[i * 3] = vid; g.setAttribute('aS', new THREE.BufferAttribute(a, 3)); const m = new THREE.Mesh(g, mat); this.add(m); return m; }
  private gold([x, y, z, id]: number[]) {
    const p = [[.44, -.62], [.60, -.60], [.62, -.44], [.53, -.36], [.53, -.14], [.60, -.08], [.60, .08], [.53, .14], [.53, .36], [.62, .44], [.60, .60], [.44, .62]].map(([r, h]) => new THREE.Vector2(r, h));
    const m = new THREE.MeshStandardMaterial({ color: 0xe0a95a, metalness: 1, roughness: .26 }); m.onBeforeCompile = (s) => { this.hook(s); s.fragmentShader = 'varying vec3 vR;uniform float tt,goldP;' + NOISE + GONE + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif(dis>.5)discard;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.,.55,.18)*goldP;'); }; m.customProgramCacheKey = () => 'guld';
    this.rigid(new THREE.LatheGeometry(p, 40).translate(x, y, z), id, m);
  }
  /** Splinten fra jættens hvæssesten, der i myten blev siddende i Thors pande. Her er den energiens kilde. */
  private crystal([x, y, z, id]: number[]) {
    this.shardAt.set(x, y, z + .5); const g = new THREE.CylinderGeometry(.02, .34, 1.35, 6, 1).toNonIndexed(), g2 = new THREE.CylinderGeometry(.34, .05, .7, 6, 1).toNonIndexed(); g.translate(0, .675, 0); g2.translate(0, -.35, 0);
    for (const k of [g, g2]) { k.scale(1, 1, .62); k.computeVertexNormals(); k.rotateX(.95); k.rotateZ(-.22); k.translate(x, y + .02, z + .10); }
    const m = new THREE.MeshPhysicalMaterial({ color: 0x0a4a70, metalness: .1, roughness: .08, clearcoat: 1, envMapIntensity: 1.6 });
    m.onBeforeCompile = (s) => { this.hook(s); s.fragmentShader = 'varying vec3 vR;uniform float tt,lv,err,energy,pulse,think;uniform vec3 hot;' + NOISE + GONE + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif(dis>.6)discard;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n{float f=pow(1.-saturate(dot(normalize(normal),normalize(vViewPosition))),1.6);totalEmissiveRadiance+=mix(vec3(.02,.50,1.),hot,err)*(.35+f*1.1+vn(vR*6.+tt)*.4)*(.55+energy*.6+think*.5*(.6+.4*sin(tt*7.))+lv*1.1+pulse*1.2);}'); }; m.customProgramCacheKey = () => 'splint';
    this.rigid(g, id, m); this.rigid(g2, id, m);
  }
  /** Andel af strå, der tegnes. De er blandet på forhånd, så det bare bliver tyndere, ikke skaldet. */
  density(f: number) { this.tris = 42572; for (const s of this.strands) { const n = Math.floor(s.n / 18 * f / 9) * 9 * 18; s.g.setDrawRange(0, n); this.tris += n / 3; } }
  startle(k = 1) { this.jolt = k; }
  happy() { this.smile = 1; }
  /** Ét skridt: blik, blink, mimik og læber. `vis` er målt på den lyd, der faktisk afspilles. */
  animate(s: number, phase: Phase, lv: number, vis: Visemes, look: { x: number; y: number; ax: number; ay: number; v: number; side: number }, calm: boolean, asleep: boolean) {
    if (!this.ready) return; this.tm += s; const t = this.tm, g = this.goal, talk = phase === 'taler', think = phase === 'analyse' || phase === 'henter' || phase === 'modtager', n = (f: number, o: number) => Math.sin(t * f + o) * .6 + Math.sin(t * f * 2.3 + o * 3) * .4;
    for (const k of this.names) g[k] = 0;
    // Blink med naturlig rytme, oftere under tale
    this.blinkT -= s * (talk ? 1.35 : 1); if (this.blinkT < 0) { this.blinkP = 0; this.blinkT = Math.random() < .14 ? .28 : 2.2 + Math.random() * 4.2; }
    this.blinkP = Math.min(1, this.blinkP + s / .24); const b = this.blinkP < .32 ? this.blinkP / .32 : Math.max(0, 1 - (this.blinkP - .32) / .68), lid = Math.max(b * b * (3 - 2 * b), asleep ? 1 : 0);
    // Øjenkontakt er udgangspunktet. Indimellem kigger han kort væk, som mennesker gør. Øjnene retter op for hovedets drejning.
    const z = this.gaze; z.t -= s; if (z.t < 0) { const r = Math.random; if (think) { z.off = true; z.t = .5 + r() * 1.1; z.tx = (r() < .5 ? -.24 : .18) + (r() - .5) * .16; z.ty = .10 + (r() - .5) * .14; z.hx = z.tx * .4; z.hy = -.05; }
      else if (!z.off && r() < ((phase === 'lytter') ? .05 : talk ? .18 : .30) * (calm ? .5 : 1)) { z.off = true; z.t = .45 + r() * .85; z.tx = (r() < .7 ? look.side : -look.side) * (.13 + r() * .17); z.ty = (r() - .45) * .16; z.hx = z.tx * .4; z.hy = -z.ty * .3; }
      else { z.off = false; z.t = 1.8 + r() * 3.2; z.tx = (r() - .5) * .016; z.ty = (r() - .5) * .012; z.hx = (r() - .5) * .16; z.hy = (r() - .5) * .05; } }
    const lim = (x: number, m: number) => Math.max(-m, Math.min(m, x)), gx = lim(look.ax + z.tx + (think ? 0 : look.x * .30) - this.face.rotation.y, .5), gy = lim(look.ay + z.ty - (think ? 0 : look.y * .18) + this.face.rotation.x, .35), kk = 1 - Math.exp(-s * 26); z.x += (gx - z.x) * kk; z.y += (gy - z.y) * kk;
    this.lidU.value = 1 - lid; this.eyes.forEach((e) => { e.rotation.y = z.x - e.position.x * look.v; e.rotation.x = -z.y; });
    g.lookDown = Math.max(0, -z.y) * 2.2; g.lookUp = Math.max(0, z.y) * 2.2; g.blinkL = lid * .84 + .20; g.blinkR = lid * .84 + .20;
    g.browInner = .05 + .04 * n(.31, 1); g.browDownL = .30 + .05 * n(.23, 2); g.browDownR = .30 + .05 * n(.21, 4); g.press = .26; g.frown = .14; g.squint = .20; g.cheekSquint = .05 + .03 * n(.2, 0);
    if (phase === 'lytter') { g.browOuterL = .22; g.browOuterR = .10; g.browInner += .16; g.wide = .26; g.browDownL = g.browDownR = .06; g.squint = .03; }
    if (think) { g.browDownL = .46 + .07 * n(.7, 1); g.browDownR = .38; g.squint = .34; g.press = .24; g.jawSide = .06 * n(.5, 2); }
    if (phase === 'fejl') { g.browDownL = g.browDownR = .60; g.squint = .30; g.frown = .30; }
    if (talk) { const e = Math.min(1, vis.open + vis.wide); g.browOuterL += .20 * e * (.6 + .4 * n(.9, 3)); g.browOuterR += .14 * e; g.browInner += .10 * e; g.press = 0; g.jawOpen = .50 * vis.open; g.lowerDown = .42 * vis.open + .30 * vis.sib; g.upperUp = .24 * vis.open + .26 * vis.sib; g.stretch = .38 * vis.wide; g.smileL = g.smileR = .16 * vis.wide; g.funnel = .55 * vis.round; g.pucker = .34 * vis.round; g.close = .10 * vis.shut; g.rollLower = .35 * vis.shut; g.rollUpper = .25 * vis.shut; g.cheekSquint += .12 * vis.wide; }
    this.smile = Math.max(0, this.smile - s * .34); const sm = Math.min(1, this.smile * 2) * .34; g.smileL = (g.smileL ?? 0) + sm + .04; g.smileR = (g.smileR ?? 0) + sm * .82 + .02; g.cheekSquint += sm * .5;
    this.extra?.(g, t);
    const act: [number, number][] = [];
    this.names.forEach((k, i) => { const fast = k.startsWith('blink') ? 60 : /jaw|funnel|pucker|lower|upper|roll|stretch|close/i.test(k) ? 24 : 7, v = this.w[k] = (this.w[k] ?? 0) + (g[k] - (this.w[k] ?? 0)) * (1 - Math.exp(-s * fast)); if (Math.abs(v) > .004) act.push([i, v]); });
    act.sort((a, c) => Math.abs(c[1]) - Math.abs(a[1])); const I = this.u.mI.value as number[], Wt = this.u.mW.value as number[]; for (let i = 0; i < SLOTS; i++) { I[i] = (act[i]?.[0] ?? 0) * this.rowsPer; Wt[i] = act[i]?.[1] ?? 0; }
    // Hoved: langsom egenbevægelse, nik i takt med stemmen
    this.jolt = Math.max(0, this.jolt - s * 1.6); this.nod += ((talk ? lv : 0) - this.nod) * (1 - Math.exp(-s * 9)); const c = calm ? .35 : 1, f = this.face, ky = 1 - Math.exp(-s * 3.4), ry = f.rotation.y, rx = f.rotation.x;
    f.rotation.y += ((n(.17, 0) * .045 * c + look.ax * .85 + z.hx * c + (think ? 0 : look.x * .20)) - f.rotation.y) * ky; f.rotation.x += ((n(.13, 5) * .028 * c + -look.ay * .7 + z.hy * c + (think ? 0 : look.y * .09) + this.nod * .07 - this.jolt * .10 + (phase === 'lytter' ? .035 : 0) + (asleep ? .10 : 0)) - f.rotation.x) * ky; f.rotation.z += ((n(.11, 9) * .022 * c + (phase === 'lytter' ? .045 : 0)) - f.rotation.z) * ky; f.position.y = Math.sin(t * .55) * .26 * c;
    const sw = this.u.sway.value as THREE.Vector3; sw.x += (-(f.rotation.y - ry) / Math.max(s, .004) * 1.5 - sw.x) * ky; sw.z += (((f.rotation.x - rx) / Math.max(s, .004)) * 1.5 - sw.z) * ky;
  }
}
function normals(p: Float32Array, ix: Uint16Array) {
  const n = new Float32Array(p.length);
  for (let i = 0; i < ix.length; i += 3) { const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const k of [a, b, c]) { n[k] += x; n[k + 1] += y; n[k + 2] += z; } }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; } return n;
}
/** Hvert strå bliver til et trekantet metalrør, der spidser til. */
function tubes(q: Int16Array, v: Uint16Array, w: Uint8Array, n: number, k: number, sc: number) {
  const P = new Float32Array(n * k * 9), N = new Int8Array(n * k * 12), S = new Float32Array(n * k * 9), I = new Uint32Array(n * (k - 1) * 18); let o = 0, ii = 0;
  for (let s = 0; s < n; s++) { const r0 = w[s] / 2000, rnd = Math.random(), at = (j: number, c: number) => q[(s * k + Math.max(0, Math.min(k - 1, j))) * 3 + c] * sc;
    for (let j = 0; j < k; j++) {
      const t = j / (k - 1), r = r0 * Math.min(1, (1.03 - t) * 3) * (.7 + .3 * t); let tx = at(j + 1, 0) - at(j - 1, 0), ty = at(j + 1, 1) - at(j - 1, 1), tz = at(j + 1, 2) - at(j - 1, 2); const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      let ux = ty * .93 - tz * .2, uy = tz * .31 - tx * .93, uz = tx * .2 - ty * .31; const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul; const bx = ty * uz - tz * uy, by = tz * ux - tx * uz, bz = tx * uy - ty * ux;
      for (let m = 0; m < 3; m++) { const c = Math.cos(m * 2.0944), d = Math.sin(m * 2.0944), nx = c * ux + d * bx, ny = c * uy + d * by, nz = c * uz + d * bz, e = o * 3; P[e] = at(j, 0) + nx * r; P[e + 1] = at(j, 1) + ny * r; P[e + 2] = at(j, 2) + nz * r; N[o * 4] = nx * 127; N[o * 4 + 1] = ny * 127; N[o * 4 + 2] = nz * 127; S[e] = v[s]; S[e + 1] = t; S[e + 2] = rnd;
        if (j < k - 1) { const m2 = (m + 1) % 3, a = o, b2 = o - m + m2; I[ii++] = a; I[ii++] = b2; I[ii++] = b2 + 3; I[ii++] = a; I[ii++] = b2 + 3; I[ii++] = a + 3; } o++; }
    } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('aS', new THREE.BufferAttribute(S, 3)); g.setIndex(new THREE.BufferAttribute(I, 1)); return g;
}
