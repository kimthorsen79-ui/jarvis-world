import * as THREE from 'three';
/** Mjølner som massivt metal. Egen geometri: smedet stålblok, bronzebånd og lædersvøbt skaft. Mål som hovedet, centreret om (0, 1, 0). */
type V3 = [number, number, number];
const CY = 5.7, HALF = 7.75, TALL = 4.3; // hovedets midte, halve længde og halve højde
const STEEL = 0, BRONZE = 1, LEATHER = 2, WORN = 3;
const YAW = .40, PITCH = .13;
/** Let drejet og set en anelse fra oven, så dybden kan ses. */
export function pose([x, y, z]: V3): V3 { const a = Math.sin(YAW), b = Math.cos(YAW), c = Math.sin(PITCH), d = Math.cos(PITCH), X = x * b + z * a, Z = z * b - x * a, Y = y - 1; return [X, Y * d - Z * c + 1, Y * c + Z * d]; }
type Solid = { pos: number[]; nor: number[]; obj: number[]; on: number[]; kind: number[]; sum: number[] };
let solid: Solid | null = null;

function build(): Solid {
  const s: Solid = { pos: [], nor: [], obj: [], on: [], kind: [], sum: [] }; let area = 0;
  const turn = (n: V3): V3 => { const p = pose([n[0], n[1] + 1, n[2]]); return [p[0], p[1] - 1, p[2]]; };
  const tri = (a: V3, b: V3, c: V3, k: number, na?: V3, nb?: V3, nc?: V3) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n); if (l < 1e-6) return;
    const f: V3 = [n[0] / l, n[1] / l, n[2] / l]; area += l / 2; s.sum.push(area);
    for (const [p, q] of [[a, na ?? f], [b, nb ?? f], [c, nc ?? f]] as [V3, V3][]) { s.obj.push(...p); s.on.push(...q); s.pos.push(...pose(p)); s.nor.push(...turn(q)); s.kind.push(k); }
  };
  const quad = (a: V3, b: V3, c: V3, d: V3, k: number) => { tri(a, b, c, k); tri(a, c, d, k); };
  // Hovedet: et ottekantet tværsnit trukket langs x. [x, halv højde, halv dybde, fas, materiale frem til næste snit]
  const half: [number, number, number, number, number][] = [[0, 3.72, 3.5, .8, STEEL], [3.55, 3.72, 3.5, .8, WORN], [3.68, 3.58, 3.36, .8, STEEL], [3.8, 3.98, 3.76, .85, BRONZE], [4.5, 3.98, 3.76, .85, STEEL], [4.62, 3.6, 3.38, .8, STEEL], [4.76, TALL - .14, 4.0, .95, WORN], [4.92, TALL, 4.12, 1.0, STEEL], [6.75, TALL, 4.12, 1.0, WORN], [6.92, TALL - .1, 4.02, 1.05, STEEL], [HALF - .1, 3.35, 3.15, .9, WORN], [HALF, 3.2, 3.0, .85, STEEL]];
  const ring = (x: number, h: number, d: number, c: number): V3[] => ([[h, d - c], [h - c, d], [-(h - c), d], [-h, d - c], [-h, -(d - c)], [-(h - c), -d], [h - c, -d], [h, -(d - c)]] as [number, number][]).map(([y, z]) => [x, CY + y, z]);
  for (const m of [1, -1]) {
    for (let i = 0; i < half.length - 1; i++) { const [x0, h0, d0, c0, k] = half[i], [x1, h1, d1, c1] = half[i + 1], a = ring(x0 * m, h0, d0, c0), b = ring(x1 * m, h1, d1, c1); for (let j = 0; j < 8; j++) { const n = (j + 1) % 8; if (m > 0) quad(a[j], a[n], b[n], b[j], k); else quad(a[n], a[j], b[j], b[n], k); } }
    const [x, h, d, c] = half[half.length - 1], e = ring(x * m, h, d, c), mid: V3 = [x * m, CY, 0]; for (let j = 0; j < 8; j++) { const n = (j + 1) % 8; if (m > 0) tri(mid, e[j], e[n], STEEL); else tri(mid, e[n], e[j], STEEL); }
  }
  // Drejede dele: krave, skaft og knap. [y, radius, materiale]
  const lathe = (p: [number, number, number][], seg: number, smooth: boolean) => { for (let i = 0; i < p.length - 1; i++) { const [y0, r0, k] = p[i], [y1, r1] = p[i + 1], dl = Math.hypot(r1 - r0, y1 - y0) || 1, ny = (r1 - r0) / dl, nr = (y0 - y1) / dl; for (let j = 0; j < seg; j++) { const a = (j + .5) / seg * 6.28318, b = (j + 1.5) / seg * 6.28318, P = (r: number, y: number, t: number): V3 => [Math.sin(t) * r, y, Math.cos(t) * r], N = (t: number): V3 => [Math.sin(t) * nr, ny, Math.cos(t) * nr];
    const A = P(r0, y0, a), B = P(r0, y0, b), C = P(r1, y1, b), D = P(r1, y1, a); if (smooth) { tri(A, D, C, k, N(a), N(a), N(b)); tri(A, C, B, k, N(a), N(b), N(b)); } else quad(A, D, C, B, k); } } };
  lathe([[CY + 4.5, 0, STEEL], [CY + 4.45, .9, BRONZE], [CY + 4.2, 1.7, WORN], [CY + 4.05, 1.9, BRONZE], [CY + 3.6, 1.9, BRONZE]], 8, false);
  lathe([[2.3, 2.5, BRONZE], [1.35, 2.5, WORN], [1.15, 2.3, BRONZE], [.55, 1.75, STEEL], [.3, 1.75, STEEL], [.12, 1.4, STEEL]], 8, false);
  lathe([[.4, 1.2, LEATHER], [-3.6, 1.26, LEATHER], [-7.9, 1.2, LEATHER]], 40, true);
  lathe([[-7.7, 1.3, BRONZE], [-7.85, 1.55, BRONZE], [-8.35, 1.55, BRONZE], [-8.5, 1.35, STEEL], [-8.8, 1.45, WORN], [-9.0, 1.95, STEEL], [-9.95, 1.95, WORN], [-10.15, 1.75, STEEL], [-10.6, .8, BRONZE], [-10.7, 0, BRONZE]], 8, false);
  return s;
}
const get = () => solid ??= build();
/** Et tilfældigt punkt lige under overfladen. Partiklerne samler sig der og bliver skjult, når stålet er fast. */
export function hull(): V3 { const s = get(), t = Math.random() * s.sum[s.sum.length - 1]; let a = 0, b = s.sum.length - 1; while (a < b) { const m = (a + b) >> 1; if (s.sum[m] < t) a = m + 1; else b = m; } let u = Math.random(), v = Math.random(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const i = a * 9, f = (k: number) => s.pos[i + k] + (s.pos[i + 3 + k] - s.pos[i + k]) * u + (s.pos[i + 6 + k] - s.pos[i + k]) * v - s.nor[i + k] * .22; return [f(0), f(1), f(2)]; }

/** Gravering på for- og bagside. Rød: dybde. Grøn: lys i sprækkerne. Blå: båndfletning i relief. */
function engrave(): THREE.DataTexture {
  const W = 1536, H = 852, k = W / (HALF * 2), c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'lighter'; g.lineCap = 'butt'; g.lineJoin = 'miter';
  let seed = 7; const R = () => (seed = seed * 16807 % 2147483647) / 2147483647, X = (x: number) => (x + HALF) * k, Y = (y: number) => H / 2 - y * k;
  const line = (p: [number, number][], w: number, col: string, blur = 0) => { g.strokeStyle = col; g.lineWidth = w * k; g.shadowBlur = blur; g.shadowColor = col; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))); g.stroke(); g.shadowBlur = 0; };
  const cut = (p: [number, number][], w: number) => { line(p, w, 'rgb(255,0,0)'); line(p, w * .42, 'rgb(0,255,0)', 9); };
  // Runerne ᚦᚢᚱ ᚢᛁᚴᛁ, "Thor vie": kendt fra vikingetidens sten.
  const RUNE: Record<string, [number, number][][]> = { th: [[[0, 0], [0, 1]], [[0, .78], [.42, .5], [0, .22]]], u: [[[0, 0], [0, 1], [.46, .62], [.46, 0]]], r: [[[0, 0], [0, 1], [.42, .76], [.06, .5], [.46, 0]]], i: [[[.2, 0], [.2, 1]]], k: [[[.06, 0], [.06, 1]], [[.06, .42], [.46, .86]]] };
  const write = (w: string[], y: number, h: number) => { const step = .86 * h; let x = -(w.length * step) / 2 + .2 * h; for (const r of w) { for (const p of RUNE[r] ?? []) cut(p.map(([a, b]) => [x + a * h, y + b * h]), .15); x += step; } };
  write(['th', 'u', 'r'], 1.72, 1.05); write(['u', 'i', 'k', 'i'], -2.8, 1.05);
  for (const y of [1.42, 3.02, -1.5, -3.05]) line([[-3.3, y], [3.3, y]], .07, 'rgb(210,0,0)');
  // Lynet i midten
  const bolt: [number, number][] = [[-3.2, .35], [-1.05, .62], [-1.5, -.1], [.75, .42], [.35, -.42], [3.2, -.2]]; cut(bolt, .46);
  const crack = (x: number, y: number, a: number, n: number, w: number) => { const p: [number, number][] = [[x, y]]; for (let i = 0; i < n; i++) { a += (R() - .5) * 1.5; x += Math.cos(a) * (.22 + R() * .4); y += Math.sin(a) * (.22 + R() * .4); p.push([x, y]); if (w > .05 && R() < .3) crack(x, y, a + (R() < .5 ? 1 : -1), Math.ceil(n * .5), w * .6); } line(p, w, 'rgb(230,0,0)'); line(p, w * .55, 'rgb(0,215,0)', 7); };
  crack(3.2, -.2, -.2, 9, .11); crack(3.0, -.2, .6, 6, .09); crack(-3.2, .35, 2.9, 9, .11); crack(-3.0, .35, -2.4, 6, .09);
  // Båndfletning på de to slagblokke: to bånd, der skiftevis går over og under.
  g.globalCompositeOperation = 'source-over';
  for (const m of [-1, 1]) { const cx = m * 5.85, at = (t: number, s: number): [number, number] => [cx + Math.sin(t * Math.PI * 2 + s) * .5, -3 + t * 6 / 2.5]; for (let i = 0; i < 50; i++) for (const s of (i % 20 < 10 ? [0, Math.PI] : [Math.PI, 0])) { const p = [0, 1, 2, 3].map((j) => at((i + j * .4) / 20, s)); line(p, .42, 'rgb(150,0,0)'); line(p, .26, 'rgb(0,0,255)'); } }
  const t = new THREE.DataTexture(new Uint8Array(g.getImageData(0, 0, W, H).data.buffer), W, H, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

export class Hammer {
  mesh: THREE.Mesh; u: Record<string, THREE.IUniform>;
  constructor(shared: Record<string, THREE.IUniform>, noise: string, env: THREE.Texture | null) {
    const s = get(), g = new THREE.BufferGeometry(), put = (n: string, d: number[], k: number) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(d), k));
    put('position', s.pos, 3); put('normal', s.nor, 3); put('ob', s.obj, 3); put('on', s.on, 3); put('kd', s.kind, 1);
    this.u = { tt: shared.tt, storm: shared.storm, err: shared.err, hot: shared.hot, lv: shared.lv, dis: { value: 1 }, cut: { value: engrave() } };
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: .4 }); m.envMap = env; m.envMapIntensity = 1.25;
    m.onBeforeCompile = (h) => {
      Object.assign(h.uniforms, this.u);
      h.vertexShader = 'attribute vec3 ob,on;attribute float kd;varying vec3 vO,vQ;varying float vK;\n' + h.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=ob;vQ=on;vK=kd;');
      h.fragmentShader = `varying vec3 vO,vQ;varying float vK;uniform float tt,storm,err,lv,dis;uniform vec3 hot;uniform sampler2D cut;` + noise + `
        vec3 hG;float hH,hB,hS,hL,hW,hN;
        vec3 bend(vec3 p,vec3 n,float h,float f){vec3 a=dFdx(p),b=dFdy(p),r=cross(b,n),q=cross(n,a);float d=dot(a,r)*f;return normalize(abs(d)*n-sign(d)*(dFdx(h)*r+dFdy(h)*q));}
        ` + h.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          hN=vn(vO*.8+3.)*.62+vn(vO*3.1)*.38;if(dis>.001&&hN<dis)discard;
          hB=1.-step(.5,abs(vK-1.));hL=1.-step(.5,abs(vK-2.));hW=1.-step(.5,abs(vK-3.));hS=1.-hB-hL-hW;
          vec4 hT=texture2D(cut,vec2(vO.x*sign(vQ.z+.0001)/${(HALF * 2).toFixed(2)}+.5,.5-(vO.y-${CY.toFixed(2)})/${(852 / 1536 * HALF * 2).toFixed(4)}));float front=smoothstep(.9,.97,abs(vQ.z))*step(1.35,vO.y)*max(hS,0.);hT*=front;
          float grain=vn(vec3(vO.x*1.4,vO.y*26.,vO.z*26.)),dent=fbm(vO*1.25),grime=fbm(vO*2.3+9.);float wrap=abs(sin(vO.y*2.7+atan(vO.x,vO.z)*.5)),seam=smoothstep(.0,.22,wrap);
          hG=vec3(hT.r,hT.g,hT.b);hH=(vn(vO*.9)*.30+vn(vO*2.1+5.)*.07+grain*.003-hT.r*.10+hT.b*.09)*(1.-hL)+hL*(seam*.17+vn(vO*9.)*.022);
          vec3 steel=mix(vec3(.115,.125,.145),vec3(.30,.325,.36),smoothstep(.25,.75,dent))*(.86+.24*grain),bronze=mix(vec3(.16,.075,.028),vec3(.80,.47,.19),smoothstep(.28,.62,grime)),hide=mix(vec3(.020,.009,.005),vec3(.105,.046,.020),seam*(.55+.6*grime));
          vec3 hc=steel*hS+bronze*hB+hide*hL+vec3(.66,.70,.75)*hW;hc=mix(hc,bronze*1.05,hT.b*.85);hc*=1.-.80*hT.r*(1.-hT.b);diffuseColor.rgb=hc;`)
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor=clamp((hS*(.33+.26*grime)+hB*(.30+.25*(1.-grime))+hL*(.50+.2*grime)+hW*.20)+hT.r*.3*(1.-hT.b),.16,1.);`)
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=1.-hL;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=bend(-vViewPosition,normal,hH*.55,faceDirection);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          vec3 volt=mix(vec3(.05,.48,1.),hot,err*.9),white=mix(vec3(.62,.90,1.),hot*1.5,err*.8);float beat=.62+.22*sin(tt*1.7+vO.x*.5)+.16*vn(vec3(vO.xy*2.,tt*2.4))+lv*1.2;
          totalEmissiveRadiance+=mix(volt,white,smoothstep(.55,1.,hG.g))*hG.g*(1.7*beat+storm*3.2);
          float vein=1.-abs(2.*fbm(vO*.62+vec3(0.,tt*.9,tt*.5))-1.);vein=smoothstep(.965,1.,vein)*(1.-hL);totalEmissiveRadiance+=mix(volt,white,.55)*vein*storm*2.2;
          totalEmissiveRadiance+=volt*smoothstep(.09,.0,hN-dis)*step(.001,dis)*5.;`);
    };
    this.mesh = new THREE.Mesh(g, m); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.visible = false; this.mesh.frustumCulled = false;
  }
}
