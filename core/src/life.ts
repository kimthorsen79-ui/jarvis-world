// @ts-nocheck
/** Livet i Thor: udtryk, pupiller, tårer, vejr og himmel. Lægger sig oven på kernen uden at ændre, hvad den viser eller gør.
    live(core) kobler det på. mood.ts bestemmer hvilken følelse og hvilket vejr. */
import * as THREE from 'three';
import { visemes } from './audio';
import { NOISE } from './avatar';
const sin = Math.sin, cos = Math.cos, rnd = Math.random;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const wob = (t, o = 0) => sin(t * .9 + o) * .6 + sin(t * 2.17 + o * 2) * .4;   // langsom, uregelmæssig variation
const BLUE = [[0, .45, 1], [.45, .92, 1]], GOLD = [[1, .42, .02], [1, .74, .22]], RED = [[1, .10, .0], [1, .42, .08]], PALE = [[.20, .34, .52], [.5, .66, .82]], ICE = [[.10, .70, 1], [.75, .98, 1]];

/* ---------- Udtryk ----------
   f(g, t, T): g = vægte 0-1 pr. ansigtsbevægelse, t = tid, T = sekunder siden udtrykket begyndte.
   Returnerer hovedets stilling: rx (+ ned), ry, rz (hæld), z (frem), blik [x, y], skuldre. */
const brow = (g, l, r = l) => { g.browDownL = l; g.browDownR = r; };
const FACE = {
  glad: { pup: 0.205, eye: GOLD, gold: .16, f(g, t) { brow(g, .02); g.smileL = 1.12 + .05 * wob(t); g.smileR = 1.04; g.cheekSquint = .62; g.squint = .20; g.browOuterL = .24; g.browOuterR = .20; g.browInner = .16; g.press = 0; g.upperUp = 0; g.lowerDown = 0; g.jawOpen = 0; g.press = 0; g.frown = 0; return { rz: .05 * sin(t * .8), rx: -.03 }; } },
  griner: { pup: 0.18, eye: GOLD, gold: .22, f(g, t, T) {
    const run = T % 5.2, on = ease(run / .35) * (1 - ease((run - 3.3) / 1.1)), ha = on * Math.pow(.5 + .5 * sin(run * 29 - run * run * 1.6), 1.4);   // grinet ruller og taber farten
    brow(g, .06); g.smileL = .8 + .38 * on; g.smileR = .76 + .38 * on; g.cheekSquint = .5 + .45 * on; g.squint = .2 + .42 * on; g.press = 0; g.jawOpen = .08 + on * .24 + ha * .30; g.upperUp = .16 + .30 * on; g.lowerDown = .10 + .25 * on; g.stretch = .16 * on; g.browInner = .22 * on; g.browOuterL = .20; g.browOuterR = .16;
    g.blinkL += .34 * on; g.blinkR += .34 * on; return { rx: -.17 * on - ha * .035, rz: .07 * sin(t * 1.1) * on, br: ha * 1.6, y: ha * .22, shake: 1 }; } },
  sur: { pup: 0.108, eye: RED, boost: .5, f(g, t) { brow(g, .92 + .05 * wob(t, 2), .88); g.press = .78; g.frown = .80; g.squint = .30; g.sneer = .34; g.jawSide = .08 * wob(t, 1); g.browInner = 0; g.rollLower = .18; return { rx: .11, z: 2.5, look: [0, .16] }; } },
  rasende: { pup: 0.078, phase: 'advarer', eye: RED, boost: 1, storm: .75, f(g, t, T) {
    const c = T % 4.6, roar = ease(c / .22) * (1 - ease((c - 1.7) / .4)), v = .5 + .5 * sin(t * 27);   // brøler, og knurrer så med sammenbidte tænder
    brow(g, 1.12); g.sneer = .95; g.jawOpen = .10 + roar * (.62 + .07 * v); g.upperUp = .72; g.lowerDown = .86 - .2 * roar; g.stretch = .72 - .35 * roar; g.squint = .10; g.wide = .22; g.frown = .55; g.press = 0; g.browInner = 0; g.cheekSquint = .10; g.blinkL -= .16; g.blinkR -= .16; return { rx: .10 - .20 * roar, z: 4 + 3 * roar, rz: .016 * sin(t * 33) * (.4 + roar), br: .5 + roar + .3 * v, look: [0, .08], quick: 1 }; } },
  undrende: { pup: 0.185, eye: ICE, f(g, t) { brow(g, .0, .46); g.browOuterL = .98; g.browOuterR = 0; g.browInner = .30; g.jawSide = .34; g.pucker = .24; g.press = .18; g.wide = .10; g.squint = .06; g.blinkR += .12; return { rz: .17 + .02 * wob(t), ry: .10, look: [.10 * sin(t * .7), .12] }; } },
  overrasket: { pup: 0.245, eye: ICE, boost: .4, jolt: 1, f(g, t, T) { const k = .72 + .28 * Math.exp(-T * .9); brow(g, 0); g.wide = 1 * k; g.browOuterL = g.browOuterR = .95 * k; g.browInner = .75 * k; g.jawOpen = .46 * k; g.funnel = .26 * k; g.press = 0; g.squint = 0; g.blinkL -= .20; g.blinkR -= .20; return { rx: -.09 * k, z: -3 * k }; } },
  trist: { pup: 0.215, eye: PALE, dim: .16, f(g, t) { brow(g, 0); g.browInner = 1; g.frown = .85; g.press = .16; g.rollLower = .22 + .05 * wob(t); g.squint = .10; g.blinkL += .22; g.blinkR += .22; return { rx: .15, rz: -.07, z: -1, look: [-.10, -.16], slow: 1 }; } },
  græder: { pup: .225, eye: PALE, dim: .22, f(g, t, T) {
    const c = T % 6.4, on = ease(c / .5) * (1 - ease((c - 3.6) / .9)), sob = on * Math.pow(.5 + .5 * sin(c * 15 - c * c * .9), 1.6), gasp = ease((c - 4.6) / .3) * (1 - ease((c - 5.1) / .9)), q = .5 + .5 * sin(t * 17) * sin(t * 3.1);   // hulk, gisp og en stille stund
    brow(g, .34 + .22 * on); g.browInner = 1.1; g.frown = .95; g.stretch = .16 + .30 * on; g.press = .34 * (1 - on); g.rollLower = .16 + .16 * q; g.jawOpen = .05 + .16 * on + .16 * sob + .16 * gasp; g.lowerDown = .28 * on; g.upperUp = .24 * on; g.sneer = .22 * on; g.squint = .32 + .30 * on; g.cheekSquint = .22 + .40 * on;
    const l = .20 + .42 * on + .10 * sob - .16 * gasp; g.blinkL += l; g.blinkR += l; return { rx: .17 + .03 * sob - .10 * gasp, rz: -.05 + .02 * sin(t * .7), z: -1, br: sob * 1.3 + gasp * 1.8, y: sob * .10, look: on > .5 ? [0, .12] : [-.08, .06], shake: 1 }; } },
  træt: { pup: 0.2, eye: PALE, dim: .22, f(g, t, T) {
    const c = T % 9, y = ease((c - .5) / 1.3) * (1 - ease((c - 3.3) / 1.0)), nod = ease((c - 5) / 2.6) * (1 - ease((c - 8.2) / .35)); brow(g, .10 + .3 * y); g.browInner = .30; g.browOuterL = g.browOuterR = .22 * (1 - y) + .15 * y; g.jawOpen = .98 * y; g.funnel = .22 * y; g.squint = .55 * y; g.stretch = .10 * y; g.press = 0; g.cheekSquint = .4 * y; g.sneer = .25 * y; const l = .42 + .30 * y + .30 * nod; g.blinkL += l; g.blinkR += l; return { rx: .06 - .20 * y + .24 * nod, rz: .05, br: 1.4 * y, slow: 1 }; } },
  skeptisk: { pup: 0.112, eye: BLUE, f(g, t) { brow(g, .12, .85); g.browOuterL = .66; g.squint = .74; g.press = .42; g.jawSide = -.26; g.smileR = .24; g.smileL = 0; g.blinkL += .14; g.blinkR += .20; return { ry: -.26, rz: -.05, rx: .03, look: [.30, .0] }; } },
  stolt: { pup: 0.15, eye: GOLD, gold: .34, runes: 1, f(g, t) { brow(g, .22); g.smileL = .70; g.smileR = .40; g.press = .30; g.squint = .30; g.cheekSquint = .20; g.browOuterL = .20; g.blinkL += .12; g.blinkR += .12; return { rx: -.15, ry: .10, br: 1.1, look: [-.05, -.14] }; } },
};

/* ---------- Når han lytter og tænker ---------- */
const TALK = {
  lytter: { f(g, t) { g.browOuterL = .44; g.browOuterR = .30; g.wide = .34; g.smileL += .10; return { rz: .07, z: 4 }; }, pup: .20 },
  tænker: { boost: .9, runes: 2, f(g) { g.browDownL = .62; g.browDownR = .20; g.browOuterR = .52; g.press = .40; g.jawSide = .20; g.squint = .30; return { rx: -.05, ry: .09, rz: -.05, look: [.26, .20] }; } },
};
export function live(core) {
const u = core.u, scene = core.scene, root = core.root, av = core.avatar, G = av.group;
const st = { expr: null, T: 0, talk: null, phase: 'klar', sky: 'stille', gold: 0, runes: 0, prog: 0, storm: 0, snow: 0, rain: 0, aur: 0, wind: 0, warm: 0, shake: 0, beat: 0, beatT: 0, vis: 0, slow: 0, gale: .14, sun: 0, skyFirst: false, emph: 0, up: false, poke: 0 };
const pose = { rx: 0, ry: 0, rz: 0, z: 0, y: 0, br: 0 }; let want = {}, ph = 0, real = 'klar';
const own = [];
const add = (o, order = 0, to = scene) => { o.frustumCulled = false; o.renderOrder = order; to.add(o); own.push(o); return o; };
const glow = (vs, fs, uni = {}, o = {}) => new THREE.ShaderMaterial({ uniforms: { tt: u.tt, px: u.px, ...uni }, vertexShader: 'uniform float tt,px;' + NOISE + vs, fragmentShader: 'uniform float tt;' + NOISE + fs, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, ...o });

// Nordlys: gardiner af lys bag ham
const aurU = { k: { value: 0 } };
const aurora = add(new THREE.Mesh(new THREE.PlaneGeometry(260, 110), glow('varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', `varying vec2 v;uniform float k;
  float band(vec2 p,float o){float y=.36+.13*sin(p.x*5.+tt*.16+o)+.06*sin(p.x*13.-tt*.23+o*2.);float d=p.y-y;float ray=.15+1.05*vn(vec3(p.x*70.+o*9.+sin(tt*.2)*2.,tt*.5,o));return smoothstep(-.012,.03,d)*exp(-max(d,0.)*10.)*ray*(.35+.65*vn(vec3(p.x*6.-tt*.12,o,tt*.09)));}
  void main(){float a=band(v,0.),b=band(v+vec2(.13,-.10),2.4),c=band(v+vec2(-.2,-.2),4.4);float h=smoothstep(.35,.85,v.y);vec3 g=vec3(.05,.95,.52),p=vec3(.42,.16,.95),q=vec3(.05,.55,.95);vec3 col=mix(g,p,h)*a+mix(q,p,h)*b*.7+g*c*.5;gl_FragColor=vec4(col*k*.66*smoothstep(0.,.12,v.x)*smoothstep(1.,.88,v.x),1.);}`, aurU)), -8);
aurora.position.set(0, 14, -60);

// Sne: tre dybder, de nærmeste flager er store og bløde
const snowU = { k: { value: 0 }, w: { value: 0 } };
{
  const n = 1700, p = new Float32Array(n * 3), g = new THREE.BufferGeometry(); for (let i = 0; i < n * 3; i++) p[i] = rnd(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  add(new THREE.Points(g, glow(`uniform float k,w;varying float o,b;void main(){vec3 p=position;float r=fract(p.x*91.7),sp=.05+.05*r;float y=1.-fract(p.y+tt*sp);vec3 q=vec3((fract(p.x+w*tt*.07*(.6+r))-.5)*90.,(y-.5)*66.,-26.+p.z*70.);q.x+=sin(tt*(.6+r)+r*40.)*1.3;q.z+=cos(tt*.5+r*30.);vec4 m=modelViewMatrix*vec4(q,1.);gl_Position=projectionMatrix*m;b=smoothstep(26.,44.,q.z);o=k*(r<k?1.:0.)*mix(1.,.26,b)*smoothstep(-26.,-10.,q.z);gl_PointSize=px*(2.8+r*3.2+b*9.)*64./-m.z;}`,
    'varying float o,b;void main(){float l=length(gl_PointCoord-.5);float a=mix(smoothstep(.5,.12,l),smoothstep(.5,.0,l),b);gl_FragColor=vec4(vec3(.80,.91,1.)*a*o,1.);}', snowU)), 6);
}
// Regn: skrå streger
const rainU = { k: { value: 0 }, w: { value: 0 } };
{
  const n = 900, p = new Float32Array(n * 6), e = new Float32Array(n * 2), g = new THREE.BufferGeometry(); for (let i = 0; i < n; i++) { const a = [rnd(), rnd(), rnd()]; p.set(a, i * 6); p.set(a, i * 6 + 3); e[i * 2 + 1] = 1; } g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 1));
  add(new THREE.LineSegments(g, glow(`attribute float e;uniform float k,w;varying float o;void main(){vec3 p=position;float r=fract(p.x*57.3);float y=1.-fract(p.y+tt*(1.1+r*.5));vec3 q=vec3((p.x-.5)*100.,(y-.5)*74.,-24.+p.z*62.);vec3 d=vec3(-w*.42,1.,0.);q.x+=w*(1.-y)*28.-w*14.;q+=d*e*(2.2+r*2.4);o=k*(.10+.26*r)*(1.-e*.8);gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);}`,
    'varying float o;void main(){gl_FragColor=vec4(vec3(.55,.78,1.)*o,1.);}', rainU)), 6);
}
// Gløder, der stiger op, når han er vred eller stolt
const emberU = { k: { value: 0 } };
{
  const n = 260, p = new Float32Array(n * 3), g = new THREE.BufferGeometry(); for (let i = 0; i < n * 3; i++) p[i] = rnd(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  add(new THREE.Points(g, glow(`uniform float k;varying float o;void main(){vec3 p=position;float r=fract(p.x*71.3),y=fract(p.y+tt*(.07+.09*r));vec3 q=vec3((p.x-.5)*40.,-20.+y*42.,-10.+p.z*34.);q.x+=sin(tt*(1.+r*2.)+r*50.)*1.6*y;vec4 m=modelViewMatrix*vec4(q,1.);gl_Position=projectionMatrix*m;o=k*smoothstep(0.,.1,y)*smoothstep(1.,.45,y)*(.5+.5*sin(tt*(4.+r*9.)+r*60.));gl_PointSize=px*(1.4+r*2.4)*64./-m.z;}`,
    'varying float o;void main(){float l=length(gl_PointCoord-.5);gl_FragColor=vec4(mix(vec3(1.,.30,.05),vec3(1.,.82,.45),smoothstep(.3,.0,l))*smoothstep(.5,.05,l)*o*1.5,1.);}', emberU)), 6, root);
}
// Ånden, der damper i kulden, i takt med vejrtrækningen
const breathU = { k: { value: 0 }, ph: { value: 0 } };
{
  const n = 26, p = new Float32Array(n * 3), g = new THREE.BufferGeometry(); for (let i = 0; i < n * 3; i++) p[i] = rnd(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  add(new THREE.Points(g, glow(`uniform float k,ph;varying float o;void main(){vec3 p=position;float a=(ph-.45)*4.6-p.x*1.0;float l=clamp(a/1.7,0.,1.);vec3 q=vec3(0.,-3.6,10.6)+vec3((p.y-.5)*3.2*l,-1.6*l+l*l*2.6+(p.z-.5)*1.6*l,7.*l*(.6+.4*p.y));vec4 m=modelViewMatrix*vec4(q,1.);gl_Position=projectionMatrix*m;o=k*step(0.,a)*smoothstep(0.,.12,l)*(1.-l)*(1.-l);gl_PointSize=px*(10.+l*34.)*64./-m.z;}`,
    'varying float o;void main(){float l=length(gl_PointCoord-.5);gl_FragColor=vec4(vec3(.62,.76,.88)*pow(smoothstep(.5,0.,l),1.6)*o*.085,1.);}', breathU, { depthTest: false })), 7, av.face);
}
// Runekransen: de 24 tegn i den ældre futhark, tegnet som streger
const RUNES = ['02 00|02 20|12 0a', '00 0a|02 26|26 2a', '00 0a|02 25|25 08', '00 0a|02 24|06 28', '00 0a|00 22|22 05|05 2a', '22 05|05 28', '00 2a|20 0a', '00 0a|00 23|23 06', '00 0a|20 2a|03 27', '10 1a|03 27', '10 1a', '10 05|05 18|12 25|25 1a', '10 1a|10 23|1a 07', '00 0a|00 13|13 20|0a 17|17 2a', '10 1a|10 03|10 23', '20 04|04 26|26 0a', '10 1a|10 04|10 24', '00 0a|00 23|23 05|05 28|28 0a', '00 0a|20 2a|00 14|14 20', '00 0a|20 2a|00 26|20 06', '00 0a|00 24', '10 24|24 18|18 04|04 10', '00 0a|20 2a|00 2a|20 0a', '10 24|24 0a|10 04|04 2a'];
const runeU = { map: { value: null }, prog: { value: 0 }, k: { value: 0 }, all: { value: 0 }, vu: { value: 0 }, warm: { value: 0 } };
{
  const c = document.createElement('canvas'), S = c.width = c.height = 2048, x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, S, S); x.strokeStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round';
  RUNES.forEach((r, i) => { const a = (i + .5) / 24 * Math.PI * 2; for (const [w, o] of [[22, .16], [9, 1]]) { x.save(); x.translate(S / 2, S / 2); x.rotate(a); x.translate(0, -S * .447); x.lineWidth = w; x.globalAlpha = o; x.beginPath(); for (const s of r.split('|')) { const [p, q] = s.split(' ').map((h) => [(parseInt(h[0], 16) - 1) * 27, (parseInt(h[1], 16) - 5) * 14]); x.moveTo(...p); x.lineTo(...q); } x.stroke(); x.restore(); } });
  const t = runeU.map.value = new THREE.CanvasTexture(c); t.anisotropy = 8;
  const m = add(new THREE.Mesh(new THREE.PlaneGeometry(31, 31), glow('varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', `varying vec2 v;uniform sampler2D map;uniform float prog,k,all,vu,warm;void main(){vec2 p=v-.5;float r=length(p);if(r<.36||r>.499)discard;float a=fract(atan(p.x,p.y)/6.28318+1.);float i=floor(a*24.);float d=prog-i;float on=smoothstep(0.,.7,d);float now=on*exp(-max(d,0.)*.55);float s=abs(i-11.5)/12.;float v2=step(s,vu);float e=.075+k*(on*.42+now*1.9)+all*(.55+.3*sin(tt*2.+i*.8))+v2*.85*step(.02,vu);vec3 c=mix(vec3(.12,.62,1.),vec3(1.,.62,.22),clamp(warm+all*.9,0.,1.));gl_FragColor=vec4(c*texture2D(map,v).r*e+vec3(.7,.9,1.)*texture2D(map,v).r*now*k*.5,1.);}`, runeU)), 1, root);
  m.position.set(0, 1.5, -7);
}

/* ---------- Hugin og Munin ---------- */
const ravenMat = new THREE.MeshPhysicalMaterial({ color: 0x0b1016, metalness: .55, roughness: .36, clearcoat: .7, clearcoatRoughness: .35, side: THREE.DoubleSide, envMapIntensity: 2.6, emissive: 0x0b2740, emissiveIntensity: .9 });
function raven() {
  const g = new THREE.Group(), body = new THREE.Mesh(new THREE.LatheGeometry([[0, -2.5], [.22, -2.2], [.46, -1.3], [.58, -.3], [.50, .7], [.33, 1.25], [.36, 1.6], [.30, 1.95], [.13, 2.2], [.10, 2.5], [0, 2.95]].map((p) => new THREE.Vector2(...p)), 20).rotateX(Math.PI / 2), ravenMat); body.scale.y = .86; g.add(body);
  const shape = (pts) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); return new THREE.ShapeGeometry(s).rotateX(Math.PI / 2); };
  const tail = new THREE.Mesh(shape([[-.18, -1.9], [.18, -1.9], [.75, -3.6], [.5, -3.9], [.25, -4.05], [0, -4.15], [-.25, -4.05], [-.5, -3.9], [-.75, -3.6]]), ravenMat); g.add(tail);
  const wings = [1, -1].map((s) => { const a = new THREE.Group(), b = new THREE.Group(); a.position.set(.35 * s, .22, .3); b.position.set(2.3 * s, 0, 0);
    a.add(new THREE.Mesh(shape([[0, .75], [2.3, 1.05], [2.4, -1.25], [1.9, -1.15], [1.7, -1.4], [1.2, -1.2], [1, -1.4], [.5, -1.15], [0, -1]].map(([x, y]) => [x * s, y])), ravenMat));
    b.add(new THREE.Mesh(shape([[0, 1.05], [1.2, .75], [2.4, .05], [3.5, -1.0], [2.75, -.75], [3.15, -1.65], [2.3, -1.15], [2.45, -2.05], [1.7, -1.35], [1.6, -2.1], [1, -1.4], [.7, -1.75], [.1, -1.25]].map(([x, y]) => [x * s, y])), ravenMat)); a.add(b); g.add(a); return { a, b, s }; });
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(.07, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(.6, 3, 5) })); e.position.set(.27 * s, .14, 1.72); g.add(e); }
  g.visible = false; g.scale.setScalar(1.4); root.add(g); return { g, wings, t: -1 };
}
const ravens = [raven(), raven()], RT = 11;
const flight = (i, t, v) => { const q = t / RT, a = (i ? 2.3 : -.6) + (i ? -1 : 1) * q * Math.PI * 4.3, far = Math.pow(Math.abs(q * 2 - 1), 5), R = 13.5 + i * 1.6 + far * 60; return v.set(cos(a) * R * .92, (i ? 6.5 : 2.5) + sin(a * 1.4 + i) * 2.6 + far * 26, sin(a) * R * .95 + 2); };
const V = new THREE.Vector3(), V2 = new THREE.Vector3();
function fly(s) {
  ravens.forEach((r, i) => { if (r.t < -5) return; r.t += s; if (r.t < 0) return; if (r.t > RT) { r.t = -9; r.g.visible = false; return; }
    r.g.visible = true; flight(i, r.t, r.g.position); flight(i, r.t + .08, V); root.localToWorld(V); r.g.up.set(0, 1, 0); r.g.lookAt(V); r.g.rotateZ((i ? 1 : -1) * -.38);
    const glide = clamp(.5 + .9 * sin(r.t * 1.3 + i * 2), .12, 1), w = r.t * 11 + i; for (const k of r.wings) { k.a.rotation.z = k.s * (.12 + sin(w) * .62 * glide); k.b.rotation.z = k.s * (-.10 + sin(w - .9) * .60 * glide); } r.g.position.y += -sin(w) * .16 * glide; });
}
ravens.forEach((r) => r.t = -9);

const NAMES = ['jawOpen', 'lowerDown', 'upperUp', 'stretch', 'funnel', 'pucker', 'press', 'rollLower'], lip = new Array(8).fill(0);
/* ---------- Små spontane ryk ----------
   Hvert 1.-4. sekund gør han noget lille, som ingen har bedt om. Aldrig det samme to gange i træk. */
const TICS = [
  (g, k) => { g.press += .55 * k; g.browDownL += .22 * k; g.browDownR += .22 * k; return { rx: .03 * k }; },            // bider tænderne sammen
  (g, k) => { g.sneer += .42 * k; g.upperUp += .10 * k; return { rx: -.035 * k, br: .7 * k }; },                          // fnyser
  (g, k) => { g.browOuterL += .55 * k; g.browDownL *= 1 - k; return { rz: .035 * k }; },                                  // løfter et bryn
  (g, k) => { g.smileR += .55 * k; g.cheekSquint += .22 * k; return { ry: .04 * k, rz: -.03 * k }; },                     // skævt smil
  (g, k) => { g.squint += .42 * k; g.browDownL += .3 * k; g.browDownR += .3 * k; return { z: 1.6 * k }; },                // fokuserer på dig
  (g, k) => { g.jawSide += .34 * k; g.press += .2 * k; return { rz: .02 * k }; },                                         // ruller kæben
  (g, k) => { g.browInner += .3 * k; g.browOuterL += .3 * k; g.browOuterR += .3 * k; return { rx: -.05 * k, br: 1 * k }; }, // dyb indånding
  (g, k) => ({ ry: .20 * k, look: k > .3 ? [.34, .03] : null }), (g, k) => ({ ry: -.20 * k, look: k > .3 ? [-.34, .02] : null }), // holder øje med omgivelserne
];
const eye = { x: 0, y: 0, tx: 0, ty: 0, wait: 0, near: 0, p: .15, v: 0, glare: 0 };
const tic = { i: 0, t: 0, d: 1, wait: 1, amp: 1 };

/* ---------- Mimik oven på motorens egen ---------- */
av.extra = (g, t) => {
  want = {}; const e = st.expr, talk = real === 'taler'; if (e?.f) want = e.f(g, t, st.T) || {};
  if (talk) { const q = visemes(), m = [.74 * q.open + .06 * q.round, .20 * q.open + .38 * q.wide + .52 * q.sib, .10 * q.open + .22 * q.wide + .32 * q.sib, .52 * q.wide + .26 * q.sib, .58 * q.round, .42 * q.round, .62 * q.shut, .36 * q.shut];
    const f = { up: (g.smileL + g.smileR) * .28, sn: g.sneer }; NAMES.forEach((n, i) => { lip[i] += (m[i] - lip[i]) * .62; g[n] = lip[i]; }); g.smileL = f.up; g.smileR = f.up * .8; g.frown *= .35; g.close = lip[6] * .35; g.rollUpper = lip[7] * .25; g.sneer = Math.max(f.sn, .10 + .16 * st.emph);
    if (st.up) { g.browOuterL += .55 * st.emph; g.browOuterR += .42 * st.emph; g.browDownL *= 1 - .7 * st.emph; g.browDownR *= 1 - .7 * st.emph; } else { g.browDownL += .42 * st.emph; g.browDownR += .42 * st.emph; g.squint += .18 * st.emph; }
    want.rx = (want.rx || 0) + (st.up ? -.05 : .085) * st.emph; want.z = (want.z || 0) + 1.4 * st.emph; want.rz = (want.rz || 0) + .035 * wob(t * 1.6, 3); want.ry = (want.ry || 0) + .06 * wob(t * 1.2, 1); want.quick = 1; }
  else if (st.phase !== 'advarer' && !want.shake) { const k = sin(clamp(tic.t / tic.d) * Math.PI) * tic.amp * (e?.f ? .55 : 1), w = tic.t < tic.d ? TICS[tic.i](g, k) || {} : {}; for (const n of ['rx', 'ry', 'rz', 'z', 'br']) if (w[n]) want[n] = (want[n] || 0) + w[n]; if (w.look && !want.look) want.look = w.look; }
  // Næseborene følger åndedrættet
  g.sneer = (g.sneer || 0) + .10 * clamp(1 - Math.abs(ph - .2) * 5);
  if (st.beat > 0) { const b = Math.pow(Math.max(0, 1 - (st.beatT % .5) * 2.2), 1.5); want.rx = (want.rx || 0) + b * .085; want.rz = (want.rz || 0) + .05 * sin(st.beatT * Math.PI); g.smileL += .3; g.smileR += .2; }
  if (want.look) { const z = av.gaze; z.t = .3; z.off = true; z.tx = want.look[0]; z.ty = want.look[1]; z.hx = z.tx * .25; z.hy = 0; }
  // Blikket springer mellem dit ene øje, det andet og munden, og øjnene samler sig, når han fokuserer
  const y = eye; if (y.wait <= 0) { y.wait = rnd() < .3 ? .12 + rnd() * .2 : .5 + rnd() * 1.3; const p = [[-.040, .012], [.040, .012], [0, -.045], [0, .02]][Math.floor(rnd() * 4)]; y.tx = p[0] + (rnd() - .5) * .018; y.ty = p[1] + (rnd() - .5) * .014; }
  av.eyes.forEach((m) => { m.rotation.y += y.x - Math.sign(m.position.x) * y.near; m.rotation.x -= y.y; });
  const low = .05 * sin(t * 1.3) * sin(t * .47); g.blinkL += low; g.blinkR += low; g.squint = (g.squint || 0) + y.glare * .5; g.browDownL += y.glare * .25; g.browDownR += y.glare * .25;
};

const fill = new THREE.DirectionalLight(0xd6e8f6, 1.5); fill.position.set(10, 6, 46); root.add(fill, fill.target);   // blødt lys forfra, så mimikken kan læses
/* ---------- Følelsernes baggrund ----------
   Hver følelse har sin egen levende himmel bag ham. p = afstand fra hovedet (1 = et halvt hoved), bt = kroppens ryk (grin, hulk, brøl). */
const MOOD = { glad: [1, 0xffb050, 1.1], griner: [2, 0xffc060, 1.5], sur: [3, 0xff3a14, .9], rasende: [4, 0xff4a0c, 2.6], undrende: [5, 0x8a5cff, 1.1], overrasket: [6, 0x9fe6ff, 1.3], trist: [7, 0x3f6fae, .8], græder: [8, 0x4f86cc, 1.0], træt: [9, 0x3a4a9a, .6], skeptisk: [10, 0x3fd8c8, 1.0], stolt: [11, 0xffa63a, 2.0], lytter: [12, 0x35c4ff, 1.0], tænker: [13, 0x9a5cff, 1.3] };
let sheet;
const backU = { A: { value: 0 }, B: { value: 0 }, mx: { value: 1 }, T: { value: 0 }, bt: { value: 0 }, vis: { value: 0 }, asp: { value: 1 }, c: { value: new THREE.Vector3(0, 0, 1) } };
{
  const m = glow('varying vec2 v;void main(){v=position.xy;gl_Position=vec4(position.xy,.99999,1.);}', `varying vec2 v;uniform float A,B,mx,T,bt,asp,vis;uniform vec3 c;
  float h1(float x){return fract(sin(x*127.1)*43758.5);}float h2(vec2 x){return fract(sin(dot(x,vec2(127.1,311.7)))*43758.5);}
  float rays(vec2 d,float s){return pow(vn(vec3(d*4.5,tt*.16*s))*.6+vn(vec3(d*10.,3.-tt*.22*s))*.4,2.2)*2.;}
  float rain(vec2 p,float n,float sp,float sl){p.x+=p.y*sl;float x=p.x*n,i=floor(x),h=h1(i),f=fract(p.y*(.28+.12*h)+tt*sp*(.8+.4*h)+h*7.);return smoothstep(.80,.99,1.-f)*step(.02,f)*smoothstep(.5,.1,abs(fract(x)-.5)*3.)*(.35+.65*h1(i+9.));}
  vec4 sky(int m,vec2 p){float r=length(p),t=tt;vec2 d=p/max(r,.001);vec3 o=vec3(0.);float al=.55;
    if(m==1||m==2){float ry=rays(d,m==2?3.:1.);o=vec3(1.,.50,.13)*ry*exp(-r*.50)*(.42+.35*bt)+vec3(1.,.40,.10)*exp(-r*r*.45)*(.16+.14*bt)+vec3(.10,.035,.008);
      if(m==2)for(int i=0;i<3;i++){float f=fract(t*.55+float(i)/3.);o+=vec3(1.,.66,.24)*exp(-pow((r-.7-f*3.2)*9.,2.))*(1.-f)*(.10+.30*bt);}
      vec2 g=p*2.6+vec2(0.,-t*.22),i=floor(g),q=fract(g)-.5;float h=h2(i);q+=vec2(sin(t*.7+h*20.),cos(t*.5+h*9.))*.18;float R=.07+.20*h;o+=vec3(1.,.62,.22)*step(.55,h)*smoothstep(R,R*.72,length(q))*(.05+.05*sin(t*1.6+h*40.));}
    else if(m==3){float n=fbm(vec3(p*vec2(.75,1.25)+vec2(t*.13,0.),t*.07)),n2=fbm(vec3(p*1.9-vec2(t*.21,0.),4.+t*.1));float k=smoothstep(.30,.78,n*.7+n2*.35);o=vec3(.030,.034,.045)*k*1.5+vec3(1.,.13,.025)*pow(k,2.6)*smoothstep(1.5,-1.3,p.y)*(.30+.10*sin(t*1.1));al=.85;}
    else if(m==4){vec2 q=vec2(p.x*1.25,p.y*.85-t*1.35);float w=vn(vec3(q*1.4,t*.6));float n=fbm(vec3(q.x*1.5+(w-.5)*1.1,q.y*1.2,t*.45));float n3=vn(vec3(q.x*4.2+w*1.5,q.y*2.6-t*.8,t*.9));float f=smoothstep(.16,1.02,(n*.78+n3*.30)*1.72-max(p.y+1.35,-.1)*(.42-.12*bt)-.16+bt*.08);f*=.30+.95*smoothstep(.28,.72,n*.6+n3*.4);o=mix(vec3(.34,.006,0.),vec3(1.,.17,.008),f)*f*1.25+vec3(1.,.60,.14)*pow(f,4.)*.75+vec3(.045,.004,0.);o*=.45+.55*smoothstep(-2.8,-1.,p.y);al=.9;}
    else if(m==5){float s=atan(p.y,p.x)+1.5*log(r+.25)-t*.22;vec2 q=vec2(cos(s),sin(s))*r;float n=fbm(vec3(q*1.15,t*.10)),n2=fbm(vec3(q*2.2+7.,-t*.12));o=vec3(.34,.12,.95)*pow(n,2.4)*1.25+vec3(.05,.62,.85)*pow(n2,3.2)*1.3;o*=exp(-r*.32);vec2 g=p*5.,i=floor(g);float h=h2(i);o+=vec3(.75,.8,1.)*step(.88,h)*smoothstep(.10,.0,length(fract(g)-.5+vec2(h1(h),h1(h+3.))*.3-.15))*(.35+.35*sin(t*2.+h*60.));}
    else if(m==6){float e=exp(-T*.55);float l=smoothstep(.62,.92,vn(vec3(d*24.,floor(t*7.)*1.7)))*smoothstep(1.0,2.3,r);o=vec3(.55,.88,1.)*l*(.10+.42*e);for(int i=0;i<3;i++){float a=T-float(i)*.22;o+=vec3(.5,.9,1.)*step(0.,a)*exp(-pow((r-.6-a*3.2)*11.,2.))*exp(-a*1.0)*1.3;}o+=vec3(.05,.13,.18)*exp(-r*r*.3);}
    else if(m==7||m==8){bool w=m==8;float n=fbm(vec3(p*vec2(.55,.95)+vec2(t*.045,t*.02),t*.05));o=vec3(.050,.105,.20)*pow(n,1.6)*(w?2.0:1.7)*(1.+.35*bt)+vec3(.05,.10,.17)*exp(-length(p-vec2(.75,1.7))*1.5);
      float a=rain(p,9.,.42,.03)*.5+rain(p+3.,17.,.60,.03)*.28;if(w)a=a*1.5+rain(p+5.,5.5,.85,.03)*.75+rain(p+8.,26.,.7,.03)*.25;o+=vec3(.36,.58,.86)*a*(w?.36:.22);al=.8;}
    else if(m==9){float b=.75+.25*sin(t*.7);o=mix(vec3(.012,.010,.035),vec3(.045,.022,.085),smoothstep(1.6,-1.6,p.y))*b;vec2 g=p*6.5+vec2(t*.03,0.),i=floor(g);float h=h2(i);o+=vec3(.75,.82,1.)*step(.80,h)*smoothstep(.09,.0,length(fract(g)-.5+vec2(h1(h),h1(h+3.))*.5-.25))*(.45+.45*sin(t*(.8+h)+h*80.));
      vec2 mo=p-vec2(.98,1.42);float disc=smoothstep(.235,.222,length(mo)),bite=smoothstep(.215,.235,length(mo-vec2(-.095,.055)));o+=vec3(.95,.90,.74)*disc*bite*.85+vec3(.30,.30,.50)*exp(-length(mo)*3.2)*.38;float n=fbm(vec3(p*vec2(.5,1.5)+vec2(t*.05,0.),t*.03));o=mix(o,vec3(.035,.032,.075),smoothstep(.48,.75,n)*.75);al=.92;}
    else if(m==10){float n=fbm(vec3(p*1.1,t*.12));for(int i=0;i<2;i++){float s=i==0?-1.:1.;vec2 q=p-vec2(s*1.9,-2.5);float an=atan(q.x,q.y)+s*(.52+.40*sin(t*.55+float(i)*2.1));float bw=.085;o+=vec3(.10,.85,.78)*exp(-pow(an/bw,2.))*exp(-length(q)*.22)*(.16+.36*n);}o+=vec3(.004,.030,.034)+vec3(.05,.6,.55)*exp(-pow(fract(p.y*.25-t*.10)-.5,2.)*900.)*.09;al=.75;}
    else if(m==11){float ry=rays(d,.6);float gl=exp(-length(p-vec2(0.,-.3))*.62);o=mix(vec3(.05,.022,.045),vec3(.95,.40,.08),gl)*.42+vec3(1.,.62,.20)*ry*exp(-r*.42)*.42;for(int i=0;i<3;i++){float f=float(i),y=-1.45+.42*(2.-f)+.75*(vn(vec3(p.x*(.9+f*.55)+f*7.,f,0.))-.35)+.16*abs(fract(p.x*(1.3+f*.8)+f*.3)-.5);o=mix(o,mix(vec3(.30,.115,.035),vec3(.022,.010,.012),f*.5),smoothstep(y+.012,y-.012,p.y));}al=.92;}
    else if(m==12){for(int i=0;i<4;i++){float f=fract(t*.32+float(i)*.25),R=3.4-f*2.7;o+=vec3(.10,.60,1.)*exp(-pow((r-R+.05*sin(atan(p.y,p.x)*3.+t*2.))*15.,2.))*f*(1.-f)*1.25;}al=.3;}
    else if(m==13){float n=vn(vec3(p*1.7,t*.35)),n2=vn(vec3(p*3.1+5.,t*.5));float w=pow(1.-abs(n-.5)*2.,34.)*1.1+pow(1.-abs(n2-.5)*2.,44.)*.6;o=vec3(.40,.14,1.)*w*(.35+.65*vn(vec3(p*.9,t*1.1)))*.55+vec3(.05,.02,.13)*exp(-r*.5);al=.4;}
    else if(m==14){vec2 su=vec2(.92,1.38);float ds=length(p-su),hz=-1.12;vec2 sd=(p-su)/max(ds,.001);
      o=mix(vec3(.95,.62,.34),vec3(.10,.36,.80),smoothstep(-1.2,1.3,p.y));o=mix(o,vec3(.035,.16,.50),smoothstep(1.2,2.8,p.y));
      float n=fbm(vec3(p*vec2(.62,1.5)+vec2(t*.045,0.),t*.02)),n2=fbm(vec3(p*vec2(1.5,3.)+vec2(t*.07,3.),t*.03));float cl=smoothstep(.47,.72,n*.72+n2*.33);o=mix(o,mix(vec3(.62,.60,.66),vec3(1.5,1.25,.98),exp(-ds*.6)+.35),cl*.75);
      o+=vec3(1.7,1.15,.55)*exp(-ds*1.9)+vec3(6.,5.,3.4)*smoothstep(.235,.205,ds)+vec3(1.3,.85,.40)*rays(sd,.8)*exp(-ds*.75)*.55;
      if(p.y<hz){float dp=hz-p.y;float wv=vn(vec3(p.x*7./(.35+dp),dp*22.-t*.5,t*.7));o=mix(vec3(.50,.50,.52),vec3(.015,.10,.20),smoothstep(0.,.9,dp));o+=vec3(2.6,1.8,.95)*pow(wv,7.)*4.*smoothstep(1.7,.2,dp)*exp(-pow((p.x-su.x)/(.28+dp*.55),2.));o+=vec3(.12,.22,.30)*pow(wv,3.)*.5*smoothstep(2.6,.3,dp);}al=1.;}
    else if(m==15){float n=fbm(vec3(p*vec2(.6,1.1)+vec2(t*.06,0.),t*.04)),n2=fbm(vec3(p*vec2(1.3,2.2)+vec2(t*.10,5.),t*.05));o=mix(vec3(.10,.14,.18),vec3(.30,.37,.43),smoothstep(.28,.78,n*.65+n2*.4))*(.55+.45*smoothstep(-1.8,1.6,p.y));o+=vec3(.42,.52,.60)*(rain(p,8.,.75,.02)*.32+rain(p+3.,15.,1.,.02)*.22+rain(p+7.,28.,.85,.02)*.14);al=.95;}
    else return vec4(0.);
    float gain=m==14?.20:m==15?.32:m==4?.30:m==6?.20:m==3?.34:m==1||m==2?.34:m==11?.46:m==13?.30:m==10?.42:m==12?.45:m==9?.62:.44;o*=gain*mix(.55,1.,smoothstep(.2,1.5,r))*(1.-.45*smoothstep(1.6,3.6,r));return vec4(o,al);}
  void main(){vec2 p=(v-c.xy)*vec2(asp,1.)/c.z;vec4 q=sky(int(B+.5),p)*mx;if(mx<.999)q+=sky(int(A+.5),p)*(1.-mx);gl_FragColor=q*vis;}`, backU, { side: THREE.FrontSide });
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendEquation = THREE.AddEquation; sheet = add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), -9);
}
const under = new THREE.DirectionalLight(0xffffff, 0), over = new THREE.DirectionalLight(0xffffff, 0), tint = new THREE.Color(); under.position.set(4, -26, 20); over.position.set(-6, 30, -24); root.add(under, under.target, over, over.target);   // himlens farve falder på ansigtet
function backdrop(s, k) {
  const id = Object.keys(MOOD).find((n) => st.expr && (st.expr === FACE[n] || st.expr === TALK[n])), m = MOOD[id] || { sol: [14, 0xffc27a, 1.7], regn: [15, 0x7f9db5, .7] }[st.sky] || [0, 0x35c4ff, 0], b = backU;
  if (b.B.value !== m[0]) { b.A.value = b.B.value; b.B.value = m[0]; b.mx.value = m[0] === 6 ? .6 : 0; } b.mx.value = Math.min(1, b.mx.value + s / .9); b.vis.value = st.vis * (core.night ? .45 : 1) * (core.q === 'eco' ? 0 : 1); sheet.visible = b.vis.value > .01; b.T.value = st.T; b.bt.value += (clamp((want.br || 0) / 1.6) - b.bt.value) * k(14); b.asp.value = core.cam.aspect;
  root.localToWorld(V.set(0, 1.5, 0)).project(core.cam); const y = V.y, x = V.x; root.localToWorld(V.set(0, 11.5, 0)).project(core.cam); b.c.value.set(x, y, Math.max(.05, V.y - y));
  tint.setHex(m[1]); for (const l of [under, over]) l.color.lerp(tint, k(3)); const fl = id === 'rasende' ? .75 + .35 * sin(u.tt.value * 11) * sin(u.tt.value * 6.3) : 1; under.intensity += (st.vis * m[2] * fl * (core.calm ? .8 : 1) + b.bt.value * m[2] * .3 - under.intensity) * k(12); over.intensity = under.intensity * 1.3;
}
// Dråber, der slipper skægget
const dropU = { k: { value: 0 } };
{
  const n = 12, p = new Float32Array(n * 3), g = new THREE.BufferGeometry(); for (let i = 0; i < n * 3; i++) p[i] = rnd(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  add(new THREE.Points(g, glow(`uniform float k;varying float o;void main(){vec3 p=position;float f=fract(tt*(.30+.12*p.y)+p.x*7.),h=max(0.,f-.35)/.65;vec3 q=vec3((p.x<.5?-1.:1.)*(1.2+2.4*p.z),-3.2-p.y*4.,12.4-p.y*1.2);q.y-=h*h*22.;vec4 m=modelViewMatrix*vec4(q,1.);gl_Position=projectionMatrix*m;o=k*step(p.y,k)*smoothstep(.0,.3,f)*smoothstep(1.,.8,f);gl_PointSize=px*12.*64./-m.z;}`,
    'varying float o;void main(){vec2 q=(gl_PointCoord-.5)*vec2(1.,-1.);float w=.13*smoothstep(.42,-.18,q.y);float l=length(vec2(q.x/max(w,.01)*.13,min(q.y+.16,0.)));float a=smoothstep(.13,.09,l)*step(q.y,.40);gl_FragColor=vec4((vec3(.16,.34,.50)*a+vec3(.9,.97,1.)*smoothstep(.055,.02,length(q-vec2(-.04,-.14))))*o,1.);}', dropU, { depthTest: false })), 7, av.face);
}
/* ---------- Ét billede ---------- */
const step0 = core.step.bind(core), P = new THREE.Vector3(0, -9, -2), E = new THREE.Euler(); let lightning = 3;
core.step = (ms) => {
  const s = ms / 1000, k = (r) => 1 - Math.exp(-s * r), e = st.expr, to = (o, n, v, r) => o[n] += (v - o[n]) * k(r); st.T += s; real = core.phase; st.phase = real === 'klar' ? e?.phase || 'klar' : real;
  const face = core.to === 'ansigt' && core.awake; st.vis += ((face ? 1 : 0) - st.vis) * k(face ? 2.2 : 6); for (const o of own) o.visible = st.vis > .02; const vis = st.vis;
  // Tryk på ord hører man som et pludseligt løft i stemmen
  const lv = u.lv.value; st.emph *= Math.exp(-s * 5); st.slow += (lv - st.slow) * k(3); if (real === 'taler' && lv - st.slow > .16 && st.emph < .25) { st.emph = 1; st.up = rnd() < .45; }
  if (st.beat > 0) { st.beat -= s; st.beatT += s; }
  if ((tic.t += s) > tic.d + tic.wait) { let i; do i = Math.floor(rnd() * TICS.length); while (i === tic.i); Object.assign(tic, { i, t: 0, d: i > 6 ? 1.6 + rnd() : .7 + rnd() * .9, wait: .5 + rnd() * 2.6, amp: .7 + rnd() * .5 }); }
  ph = (ph + s / (want.slow ? 6.2 : st.phase === 'advarer' ? 2.4 : 4.6)) % 1; const chest = ph < .42 ? ease(ph / .42) : 1 - ease((ph - .42) / .5); u.br.value = chest * .8 + pose.br; breathU.ph.value = ph;
  const f = (core.calm ? .5 : 1); for (const n of ['rx', 'ry', 'rz', 'z', 'y']) to(pose, n, (want[n] || 0) * f, want.shake || st.beat > 0 ? 16 : want.quick ? 10 : 5); to(pose, 'br', want.br || 0, 14);
  E.set(pose.rx, pose.ry, pose.rz); G.rotation.copy(E); G.position.copy(V.copy(P).applyEuler(E).multiplyScalar(-1).add(P)); G.position.z += pose.z; G.position.y += pose.y + chest * .10;
  const sky = st.sky, on = (x) => +(sky === x) * vis;
  to(st, 'snow', on('sne'), on('sne') ? .28 : 1.1); to(st, 'rain', on('storm') + on('regn') * .85, 1.2); to(st, 'gale', on('storm') ? .8 : .14, 1.5); to(st, 'sun', on('sol'), 1.8); to(u.wet, 'value', on('regn') + on('storm') * .8, sky === 'regn' || sky === 'storm' ? .5 : .35); to(st, 'aur', on('nordlys'), .8); to(st, 'wind', on('storm') ? 1.15 : on('sne') ? .34 : on('sol') ? .22 : on('regn') ? .12 : .06, 1); to(st, 'gold', e?.gold || 0, 3); to(st, 'warm', st.phase === 'advarer' ? 1 : 0, 3); to(st, 'storm', Math.max(e?.storm || 0, on('storm') * .55), 2.5);
  const gust = .75 + .45 * sin(u.tt.value * .7) * sin(u.tt.value * .31 + 1); snowU.k.value = st.snowNow = (st.snowNow || 0) + (on('sne') - (st.snowNow || 0)) * k(1.4); snowU.w.value = .5; rainU.k.value = st.rain; rainU.w.value = st.gale; aurU.k.value = st.aur; u.snow.value = st.snow; u.wind.value = core.calm ? 0 : st.wind * gust; breathU.k.value = st.snowNow; emberU.k.value = clamp(st.warm + st.gold * 1.6);
  to(u.boost, 'value', (e?.boost || 0) * vis, 3); u.goldP.value = Math.max(u.goldP.value, st.gold); u.storm.value = Math.max(u.storm.value, st.storm); if (e?.dim) u.energy.value = Math.min(u.energy.value, Math.max(e.dim, u.energy.value - s));
  // Runer: søgning tænder dem én ad gangen, tale og musik får dem til at slå ud
  if (e?.runes === 2 ) st.prog = (st.prog + s * 7) % 34; else st.prog = 0; to(runeU.k, 'value', e?.runes === 2  ? 1 : 0, 4); to(runeU.all, 'value', e?.runes === 1 ? 1 : 0, 2.5); runeU.prog.value = st.prog; const beat = st.beat > 0 ? .25 + .75 * Math.pow(Math.max(0, 1 - (st.beatT % .5) * 2), 1.3) : 0; to(runeU.vu, 'value', Math.max(lv, beat), 14); runeU.warm.value = Math.max(st.warm, st.beat > 0 ? .6 : 0);
  if ((sky === 'storm' || e?.storm) && core.bolts && !core.calm && vis > .5 && (lightning -= s) < 0) { lightning = 3.5 + rnd() * 5; const x = (rnd() - .5) * 46; core.bolt(new THREE.Vector3(x, 40, -26), new THREE.Vector3(x + (rnd() - .5) * 22, -14, -24), .34, .5); u.storm.value = 1.15; u.pulse.value = Math.max(u.pulse.value, .10); }
  // Pupillerne: følelse sætter størrelsen, lys får dem til at trække sig sammen, og de står aldrig helt stille
  { const y = eye, tm = u.tt.value; y.wait -= s; y.x += (y.tx - y.x) * k(45); y.y += (y.ty - y.y) * k(45); to(y, 'near', clamp((want.z || 0) * .006, 0, .035) + .006, 5);
    const light = clamp(u.storm.value - .62, 0, .6) * 1.5 + clamp(u.pulse.value - .05) * .6 + st.sun * .30; to(y, 'glare', clamp(light), light > y.glare ? 18 : 2.2);
    let goal = e?.pup || (sky === 'nordlys' ? .20 : .155); if (e === TALK.tænker) goal = .15 + .045 * sin(st.T * 2.1); if (e === FACE.overrasket && st.T < .22) goal = .085;
    goal += .010 * wob(tm * 1.7, 2) + .006 * sin(tm * 5.3) + st.emph * .022 + (tic.t < tic.d && tic.i === 4 ? -.035 : 0); goal = clamp(goal * (1 - .62 * clamp(y.glare)), .060, .26);
    y.v += ((goal - y.p) * (goal < y.p ? 130 : 48) - y.v * 11) * Math.min(s, .034); y.p = clamp(y.p + y.v * Math.min(s, .034), .055, .27); u.pup.value = y.p; }
  fly(s); const r = ravens[0]; if (r.g.visible) { V.copy(r.g.position); core.mouse = { x: clamp(V.x / 26, -.5, .5), y: clamp((3 - V.y) / 26, -.4, .4) }; core.touched = performance.now(); }
  fill.color.setRGB(.68 + .32 * st.sun, .81 + .02 * st.sun, .93 - .37 * st.sun); fill.position.set(10 + 14 * st.sun, 6 + 22 * st.sun, 46 - 8 * st.sun); fill.intensity = 1.5 + 2.2 * st.sun;
  // Tårer samler sig langsomt og tørrer langsomt; trist giver kun en enkelt
  to(u.tear, 'value', e === FACE.græder && st.T > .5 ? 1 : e === FACE.trist && st.T > 2.2 ? .34 : 0, u.tear.value < .3 && e !== FACE.græder && e !== FACE.trist ? .7 : 1.1); dropU.k.value = clamp(u.tear.value * 1.6 - .6); backdrop(s, k);
  if (st.phase === 'advarer') core.phase = 'advarer'; step0(ms); core.phase = real;
};


const EYES = new Set(['sur', 'rasende', 'glad', 'griner', 'stolt', 'trist', 'græder']);
return {
  /** Udtryk ved navn, 'lytter', 'tænker' eller '' for ro. eyes: må følelsen også farve øjnene? */
  feel(n, eyes = false) { const e = FACE[n] || TALK[n] || null; if (e !== st.expr) { st.expr = e; st.T = 0; av.gaze.t = 0; av.gaze.off = false; if (e?.jolt) { av.startle(1.2); u.pulse.value = .35; } if (e === FACE.rasende) lightning = .25; } if (eyes && EYES.has(n) && e.eye) { core.eyeTo.a.setRGB(...e.eye[0]); core.eyeTo.b.setRGB(...e.eye[1]); } },
  sky(n) { if (n !== st.sky) { st.sky = n; lightning = 1.2; } },
  /** Hugin og Munin: kun når der faktisk er nyt. */
  ravens() { if (core.calm || st.vis < .5) return; ravens[0].t = 0; ravens[1].t = -.9; },
  music(on) { if (on && st.beat <= 0) st.beatT = 0; st.beat = on ? 1e9 : 0; },
};
}
export const FEELINGS = Object.keys(FACE);
