// Marsa Noor — scroll-driven flight from the sky into Villa 09.
// Everything is built procedurally at load: terrain, 54 villas, palms, water, sky, interior.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ============================================================ utils */
const $ = (s) => document.querySelector(s);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20271);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

const IS_TOUCH = matchMedia('(pointer: coarse)').matches;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DPR_MAX = IS_TOUCH ? 1.5 : 1.75;

// Hero villa sits on Lagoon Row (x = 0), east side, plot k = 4. Its local +z faces the lane.
const HERO = { x: 22, z: -92, rot: -Math.PI / 2 };
const H = (lx, ly, lz) => new THREE.Vector3(HERO.x - lz, 0.5 + ly, HERO.z + lx);

const SUN_DIR = new THREE.Vector3(0.8, 0.17, -0.58).normalize();
const COL = {
  zenith: new THREE.Color('#3a6aa3'),
  horizon: new THREE.Color('#f0b98c'),
  ground: new THREE.Color('#b98f6c'),
  sun: new THREE.Color('#ffc887'),
  fog: new THREE.Color('#dcb18f'),
};
const FOG_D = 0.00058;

/* ============================================================ renderer */
const canvas = $('#gl');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  if (!renderer.getContext()) throw new Error('no ctx');
} catch (err) {
  $('#fallback').hidden = false;
  $('#loader').remove();
  throw err;
}
let dpr = Math.min(devicePixelRatio || 1, DPR_MAX);
renderer.setPixelRatio(dpr);
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.82;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(COL.fog, FOG_D);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 7000);

/* ============================================================ canvas textures */
function canvasTex(w, h, draw, { srgb = true, repeat = null } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = MAX_ANISO;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
// Tileable value noise: lattice wraps with period P at each octave.
function hash2(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function pnoise(x, y, P, s) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = (a) => ((a % P) + P) % P;
  const a = hash2(m(xi), m(yi), s), b = hash2(m(xi + 1), m(yi), s);
  const c = hash2(m(xi), m(yi + 1), s), d = hash2(m(xi + 1), m(yi + 1), s);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
function fbm(x, y, P, oct, s = 1) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < oct; o++) {
    sum += amp * pnoise(x, y, P, s + o * 17);
    norm += amp; amp *= 0.5; x *= 2; y *= 2; P *= 2;
  }
  return sum / norm;
}
function pixelTex(w, h, fn, opts) {
  return canvasTex(w, h, (g) => {
    const img = g.createImageData(w, h);
    const d = img.data;
    const out = [0, 0, 0, 255];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      fn(x / w, y / h, out);
      const i = (y * w + x) * 4;
      d[i] = out[0]; d[i + 1] = out[1]; d[i + 2] = out[2]; d[i + 3] = out[3];
    }
    g.putImageData(img, 0, 0);
  }, opts);
}
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const mixc = (a, b, t, out) => { out[0] = lerp(a[0], b[0], t); out[1] = lerp(a[1], b[1], t); out[2] = lerp(a[2], b[2], t); };

let TEX = {};
function buildTextures() {
  const sandA = hex('#e7d3b3'), sandB = hex('#cdb08a');
  TEX.sand = pixelTex(512, 512, (u, v, o) => {
    const n = fbm(u * 6, v * 6, 6, 5, 3);
    const s = hash2((u * 512) | 0, (v * 512) | 0, 9);
    mixc(sandA, sandB, clamp(n * 1.3 - 0.25 + (s > 0.985 ? 0.4 : 0), 0, 1), o);
  }, { repeat: [1 / 46, 1 / 46] });

  const plA = hex('#f1e9dc'), plB = hex('#ddd0bd');
  TEX.plaster = pixelTex(256, 256, (u, v, o) => {
    const n = fbm(u * 8, v * 8, 8, 4, 5);
    mixc(plA, plB, clamp((n - 0.35) * 1.4, 0, 1) * 0.55, o);
  }, { repeat: [1, 1] });

  const trA = hex('#efe4d4'), trB = hex('#d7c4a8'), trC = hex('#bda585');
  TEX.trav = pixelTex(512, 512, (u, v, o) => {
    const band = fbm(u * 2, v * 22, 2, 4, 11);
    const pore = hash2((u * 512) | 0, (v * 512) | 0, 4);
    mixc(trA, trB, clamp((band - 0.38) * 2.0, 0, 1), o);
    if (pore > 0.992) mixc(o, trC, 0.7, o);
    const gu = (u * 2) % 1, gv = (v * 2) % 1;
    if (gu < 0.004 || gv < 0.004) mixc(o, trC, 0.35, o);
  }, { repeat: [1, 1] });

  const mA = hex('#f4f1ec'), mB = hex('#8f8a84');
  TEX.marble = pixelTex(512, 512, (u, v, o) => {
    const w = fbm(u * 3, v * 3, 3, 5, 21);
    const s = Math.abs(Math.sin((u * 2.2 + v * 0.9 + w * 3.2) * Math.PI * 2));
    const vein = Math.pow(1 - s, 26) + 0.35 * Math.pow(1 - Math.abs(Math.sin((u * 5 + w * 6) * Math.PI)), 60);
    mixc(mA, mB, clamp(vein, 0, 0.85), o);
  }, { repeat: [1, 1] });

  const wA = hex('#8b5a39'), wB = hex('#5f3a23'), wC = hex('#a8754d');
  TEX.wood = pixelTex(256, 512, (u, v, o) => {
    const n = fbm(u * 4, v * 1, 4, 4, 31);
    const grain = 0.5 + 0.5 * Math.sin((u * 40 + n * 9) * Math.PI);
    const plank = ((u * 6) % 1) < 0.02 ? 1 : 0;
    mixc(wA, wB, grain * 0.55, o);
    mixc(o, wC, clamp((n - 0.55) * 2.5, 0, 1) * 0.5, o);
    if (plank) mixc(o, wB, 0.8, o);
  }, { repeat: [1, 1] });

  TEX.rug = canvasTex(1024, 768, (g, w, h) => {
    g.fillStyle = '#e6dac7'; g.fillRect(0, 0, w, h);
    g.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      g.strokeStyle = i % 3 === 0 ? '#b2562f' : '#3a302a';
      g.lineWidth = i % 3 === 0 ? 18 : 7;
      g.beginPath(); g.arc(w * 0.18, h * 1.1, 120 + i * 62, Math.PI * 1.25, Math.PI * 1.98); g.stroke();
    }
    g.strokeStyle = '#3a302a'; g.lineWidth = 10; g.strokeRect(26, 26, w - 52, h - 52);
    const id = g.getImageData(0, 0, w, h);
    for (let i = 0; i < id.data.length; i += 4) { const k = (Math.random() - 0.5) * 18; id.data[i] += k; id.data[i + 1] += k; id.data[i + 2] += k; }
    g.putImageData(id, 0, 0);
  });

  TEX.art = canvasTex(900, 620, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#e9c79a'); gr.addColorStop(0.55, '#d98a52'); gr.addColorStop(1, '#5a2e1d');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c4431c'; g.beginPath(); g.arc(w * 0.62, h * 0.46, h * 0.24, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 6; i++) {
      g.fillStyle = `rgba(${40 + i * 12},${22 + i * 6},${16 + i * 4},${0.55 + i * 0.07})`;
      g.beginPath(); g.moveTo(0, h * (0.58 + i * 0.07));
      for (let x = 0; x <= w; x += 20) g.lineTo(x, h * (0.58 + i * 0.07) + Math.sin(x * 0.006 + i * 1.7) * 18 * (6 - i));
      g.lineTo(w, h); g.lineTo(0, h); g.fill();
    }
    const id = g.getImageData(0, 0, w, h);
    for (let i = 0; i < id.data.length; i += 4) { const k = (Math.random() - 0.5) * 26; id.data[i] += k; id.data[i + 1] += k; id.data[i + 2] += k; }
    g.putImageData(id, 0, 0);
    g.strokeStyle = '#1c1511'; g.lineWidth = 22; g.strokeRect(0, 0, w, h);
  });

  // Date palm frond: rachis down the middle, leaflets angled toward the tip.
  TEX.frond = canvasTex(256, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const cx = w / 2;
    for (let i = 0; i < 46; i++) {
      const t = i / 46, y = h * (0.04 + t * 0.94);
      const len = w * 0.48 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.95)) * (0.85 + Math.random() * 0.25);
      const shade = 70 + Math.random() * 40;
      g.strokeStyle = `rgb(${shade * 0.72 | 0},${shade + 20 | 0},${shade * 0.42 | 0})`;
      g.lineWidth = 5 + (1 - t) * 4;
      g.lineCap = 'round';
      for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(cx, y);
        g.quadraticCurveTo(cx + s * len * 0.5, y - len * 0.25, cx + s * len, y - len * 0.62);
        g.stroke();
      }
    }
    g.strokeStyle = '#6f6a3a'; g.lineWidth = 7;
    g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, h); g.stroke();
  });
  TEX.frond.colorSpace = THREE.SRGBColorSpace;

  TEX.plaque = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#2a2420'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#d7b07a'; g.font = 'italic 96px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('09', w / 2, h / 2 + 6);
  });
}

/* ============================================================ sky + water shaders */
const SKY_GLSL = /* glsl */`
uniform vec3 uSunDir, uZenith, uHorizon, uSunCol, uGround;
vec3 skyCol(vec3 d) {
  float y = d.y;
  float t = pow(clamp(y, 0.0, 1.0), 0.48);
  vec3 c = mix(uHorizon, uZenith, t);
  float sd = max(dot(d, uSunDir), 0.0);
  c += uSunCol * (pow(sd, 5.0) * 0.32 + pow(sd, 42.0) * 0.6 + pow(sd, 380.0) * 2.4);
  c += uHorizon * 0.18 * exp(-abs(y) * 18.0);
  c = mix(c, uGround, smoothstep(0.0, -0.1, y));
  return c;
}`;
const skyUniforms = {
  uSunDir: { value: SUN_DIR }, uZenith: { value: COL.zenith }, uHorizon: { value: COL.horizon },
  uSunCol: { value: COL.sun }, uGround: { value: COL.ground },
};
function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: skyUniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: /* glsl */`varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`${SKY_GLSL}
      varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); vec3 c = skyCol(d);
        float sd = dot(d, uSunDir);
        c += uSunCol * smoothstep(0.99955, 0.99975, sd) * 18.0;
        gl_FragColor = vec4(c, 1.0); }`,
  });
}
const waterTime = { value: 0 };
function makeWaterMaterial({ deep, shallow, amp, freq, opacity = 1 }) {
  return new THREE.ShaderMaterial({
    transparent: opacity < 1, fog: false,
    uniforms: {
      ...skyUniforms, uTime: waterTime, uAmp: { value: amp }, uFreq: { value: freq },
      uDeep: { value: new THREE.Color(deep) }, uShallow: { value: new THREE.Color(shallow) },
      uFog: { value: COL.fog }, uFogD: { value: FOG_D }, uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */`varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`${SKY_GLSL}
      uniform float uTime, uAmp, uFreq, uFogD, uOpacity; uniform vec3 uDeep, uShallow, uFog;
      varying vec3 vW;
      void wave(vec2 p, vec2 dir, float f, float a, float s, inout vec2 g){
        float ph = dot(p, dir) * f + uTime * s; g += dir * (a * f * cos(ph));
      }
      void main(){
        vec3 toC = cameraPosition - vW; float dist = length(toC); vec3 V = toC / dist;
        vec2 p = vW.xz; vec2 g = vec2(0.0); float F = uFreq;
        wave(p, normalize(vec2(0.8, 0.6)),  F,       0.50, 0.9, g);
        wave(p, normalize(vec2(-0.5, 0.9)), F * 1.7, 0.28, 1.3, g);
        wave(p, normalize(vec2(0.95,-0.3)), F * 2.9, 0.16, 1.9, g);
        wave(p, normalize(vec2(-0.7,-0.7)), F * 5.3, 0.08, 2.6, g);
        wave(p, normalize(vec2(0.2,-0.98)), F * 9.1, 0.045, 3.4, g);
        wave(p, normalize(vec2(-0.9,0.2)),  F * 15.7, 0.025, 4.6, g);
        float a = uAmp / (1.0 + dist * 0.006);
        vec3 N = normalize(vec3(-g.x * a, 1.0, -g.y * a));
        vec3 R = reflect(-V, N); R.y = abs(R.y);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 body = mix(uDeep, uShallow, pow(max(V.y, 0.0), 0.7) * 0.75);
        vec3 col = mix(body, skyCol(R), fres);
        float s = max(dot(R, uSunDir), 0.0);
        col += uSunCol * (pow(s, 1400.0) * 60.0 + pow(s, 120.0) * 1.6 + pow(s, 12.0) * 0.06);
        float f = 1.0 - exp(-pow(uFogD * dist, 2.0));
        col = mix(col, uFog, f);
        gl_FragColor = vec4(col, uOpacity);
      }`,
  });
}

/* ============================================================ materials */
let MAT = {};
function buildMaterials() {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  MAT.sand = std({ map: TEX.sand, roughness: 1, color: '#ffffff' });
  MAT.beach = std({ color: '#ecdcc2', roughness: 1 });
  MAT.plaster = std({ map: TEX.plaster, color: '#e4dacb', roughness: 0.92 });
  MAT.plaster2 = std({ map: TEX.plaster, color: '#dfccb3', roughness: 0.92 });
  MAT.wood = std({ color: '#93603e', roughness: 0.72 });
  MAT.woodTex = std({ map: TEX.wood, roughness: 0.65 });
  MAT.glassDark = std({ color: '#1d2a31', roughness: 0.06, metalness: 0.3, envMapIntensity: 1.6 });
  MAT.glass = std({ color: '#b9d2d4', roughness: 0.02, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 1.4 });
  MAT.frame = std({ color: '#2b2521', roughness: 0.45, metalness: 0.6 });
  MAT.grass = std({ color: '#6c8646', roughness: 1 });
  MAT.deck = std({ color: '#cdbba0', roughness: 0.9 });
  MAT.asphalt = std({ color: '#5a524c', roughness: 0.96 });
  MAT.curb = std({ color: '#dccfbb', roughness: 0.95 });
  MAT.shrub = std({ color: '#51703a', roughness: 0.95 });
  MAT.mountain = std({ color: '#a38b74', roughness: 1 });
  MAT.trunk = std({ color: '#8a6d50', roughness: 1 });
  MAT.frond = std({ map: TEX.frond, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, color: '#cfd9a8' });
  MAT.white = std({ color: '#e6e0d6', roughness: 0.6 });
  MAT.metal = std({ color: '#2a2521', roughness: 0.35, metalness: 0.8 });
  MAT.trav = std({ map: TEX.trav, color: '#ddd2c2', roughness: 0.55 });
  MAT.marble = std({ map: TEX.marble, roughness: 0.18, envMapIntensity: 0.8 });
  MAT.boucle = std({ color: '#a24f2f', roughness: 1 });
  MAT.boucle2 = std({ color: '#b65d39', roughness: 1 });
  MAT.rug = std({ map: TEX.rug, roughness: 1 });
  MAT.art = std({ map: TEX.art, roughness: 0.9 });
  MAT.plaque = std({ map: TEX.plaque, roughness: 0.4, metalness: 0.2 });
  MAT.pendant = std({ color: '#fff2dc', emissive: '#ffcf8f', emissiveIntensity: 5, roughness: 0.4 });
  MAT.downlight = std({ color: '#fff', emissive: '#ffe2b8', emissiveIntensity: 6 });
  MAT.bird = new THREE.MeshBasicMaterial({ color: '#3a2a22', side: THREE.DoubleSide, fog: true });
  MAT.sea = makeWaterMaterial({ deep: '#0a3a48', shallow: '#22777c', amp: 0.55, freq: 0.32 });
  MAT.pool = makeWaterMaterial({ deep: '#0f7685', shallow: '#68d6cf', amp: 0.22, freq: 1.3 });
}

/* ============================================================ geometry helpers */
const _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function placeMatrix(x, y, z, rotY) { return new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromAxisAngle(_up, rotY), _s); }
function bbox(B, key, w, h, d, x, y, z, M) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  if (M) g.applyMatrix4(M);
  (B[key] ||= []).push(g);
}
function bplane(B, key, w, d, x, y, z, M) {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2); g.translate(x, y, z);
  if (M) g.applyMatrix4(M);
  (B[key] ||= []).push(g);
}
const MAT_FOR = (k) => ({ plaster: MAT.plaster, plaster2: MAT.plaster2, wood: MAT.wood, glass: MAT.glassDark, frame: MAT.frame, grass: MAT.grass, deck: MAT.deck, pool: MAT.pool, asphalt: MAT.asphalt, curb: MAT.curb, woodTex: MAT.woodTex, trav: MAT.trav, white: MAT.white, metal: MAT.metal }[k]);
function flush(B, parent, { cast = true } = {}) {
  for (const k in B) {
    if (!B[k].length) continue;
    const geo = mergeGeometries(B[k]);
    B[k].forEach((g) => g.dispose());
    const m = new THREE.Mesh(geo, MAT_FOR(k));
    m.castShadow = cast && !['pool', 'grass', 'asphalt', 'curb', 'deck'].includes(k);
    m.receiveShadow = k !== 'pool';
    m.matrixAutoUpdate = false;
    parent.add(m);
  }
}
function mesh(geo, mat, x, y, z, parent, { cast = true, receive = true, ry = 0 } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.y = ry;
  m.castShadow = cast; m.receiveShadow = receive;
  parent.add(m);
  return m;
}

/* ============================================================ world: sky, sea, land */
let sky;
function buildSky() {
  sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), makeSkyMaterial());
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  scene.add(sky);
  // Environment map from the same sky (small proxy so it fits the PMREM camera range).
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), makeSkyMaterial()));
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.02, 0.1, 200).texture;
  scene.environmentIntensity = 0.5;
  pmrem.dispose();

  const sea = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), MAT.sea);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = 0.02;
  scene.add(sea);

  scene.add(new THREE.HemisphereLight('#c9dcef', '#b58e68', 0.62));
}

const sun = new THREE.DirectionalLight('#ffd3a0', 2.7);
function buildLights() {
  sun.castShadow = true;
  const sz = IS_TOUCH ? 1024 : 2048;
  sun.shadow.mapSize.set(sz, sz);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 1600;
  scene.add(sun, sun.target);
}

function chaikin(pts, iters) {
  for (let k = 0; k < iters; k++) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    pts = out;
  }
  return pts;
}
function buildLand() {
  const outline = chaikin([
    [44, 74], [44, -238], [30, -260], [-60, -272], [-150, -264], [-200, -222], [-214, -120],
    [-208, -10], [-190, 58], [-150, 92], [-70, 104], [0, 100], [30, 92],
  ], 3);
  const mkShape = (pts, s, cx, cz) => {
    const sh = new THREE.Shape();
    pts.forEach(([x, z], i) => {
      const X = cx + (x - cx) * s, Z = cz + (z - cz) * s;
      if (i === 0) sh.moveTo(X, -Z); else sh.lineTo(X, -Z);
    });
    return sh;
  };
  const land = new THREE.ExtrudeGeometry(mkShape(outline, 1, 0, 0), { depth: 2, bevelEnabled: false, curveSegments: 1 });
  land.rotateX(-Math.PI / 2); land.translate(0, -1.5, 0);
  const lm = new THREE.Mesh(land, [MAT.sand, MAT.curb]);
  lm.receiveShadow = true;
  scene.add(lm);
  const beach = new THREE.ExtrudeGeometry(mkShape(outline, 1.045, -80, -84), { depth: 1, bevelEnabled: false, curveSegments: 1 });
  beach.rotateX(-Math.PI / 2); beach.translate(0, -0.86, 0);
  const bm = new THREE.Mesh(beach, MAT.beach);
  bm.receiveShadow = true;
  scene.add(bm);
}

// Mainland dunes to the west and north, across a lagoon channel, so the community sits on a real coast.
function buildMainland() {
  const S = 6000, N = IS_TOUCH ? 200 : 280;
  const g = new THREE.PlaneGeometry(S, S, N, N);
  g.rotateX(-Math.PI / 2); g.translate(-1500, 0, 1500);
  const pos = g.attributes.position, cols = new Float32Array(pos.count * 3);
  const crest = new THREE.Color('#e2c49c'), trough = new THREE.Color('#b9875c'), wet = new THREE.Color('#9c7b5c'), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    let m = Math.max(-(x + 300), z - 215) + 55 * (fbm(x / 260, z / 260, 64, 3, 41) - 0.5);
    let y;
    if (m > 0) {
      const n = fbm(x / 180, z / 180, 64, 3, 51);
      const ridge = Math.pow(1 - Math.abs(Math.sin(x * 0.011 + z * 0.006 + n * 5)), 2.2);
      const k = smooth(0, 90, m);
      y = 0.6 + k * (ridge * 16 * (0.4 + n) + n * 10 + smooth(400, 2200, m) * 40);
      c.copy(trough).lerp(crest, clamp(ridge * 0.8 + n * 0.4, 0, 1));
      if (m < 14) c.lerp(wet, 1 - m / 14);
    } else { y = Math.max(-22, -3 + m * 0.06); c.copy(wet); }
    pos.setY(i, y);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  m.receiveShadow = true; m.matrixAutoUpdate = false;
  scene.add(m);
  // causeway from the community's cross road to the mainland
  const B = {};
  bbox(B, 'asphalt', 9, 0.4, 176, -64, 1.35, 146);
  bbox(B, 'curb', 0.4, 0.9, 176, -68.7, 1.8, 146);
  bbox(B, 'curb', 0.4, 0.9, 176, -59.3, 1.8, 146);
  for (let z = 70; z < 230; z += 16) bbox(B, 'plaster', 6, 3, 1.4, -64, -0.3, z);
  const grp = new THREE.Group(); flush(B, grp); scene.add(grp);
}

function buildMountains() {
  const A = 260, R = 9, pos = [], idx = [];
  for (let i = 0; i <= A; i++) {
    const a = (i / A) * Math.PI * 2;
    const east = smooth(0.25, 0.85, Math.cos(a)); // keep the sunrise horizon low
    const ridge = 0.55 + 0.25 * Math.sin(a * 3.1 + 1) + 0.15 * Math.sin(a * 7.3) + 0.08 * Math.sin(a * 17.9 + 2) + 0.05 * Math.sin(a * 41.3);
    const peak = (60 + 260 * ridge) * (1 - east * 0.9);
    for (let j = 0; j < R; j++) {
      const t = j / (R - 1);
      const r = 1500 + t * 420 + 120 * Math.sin(a * 2.3);
      const h = -12 + peak * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.25)), 0.85) * (0.8 + 0.2 * Math.sin(a * 23 + j));
      pos.push(Math.cos(a) * r, h, Math.sin(a) * r);
    }
  }
  for (let i = 0; i < A; i++) for (let j = 0; j < R - 1; j++) {
    const a = i * R + j, b = (i + 1) * R + j;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, MAT.mountain);
  m.matrixAutoUpdate = false;
  scene.add(m);
}

/* ============================================================ community */
const LANES = [
  { x: -128, num: '01', name: 'Dune Walk' },
  { x: -64, num: '02', name: 'Palm Court' },
  { x: 0, num: '03', name: 'Lagoon Row' },
];
const PLOT_Z = (k) => 20 - 28 * k;
const PALMS = [], SHRUBS = [], LAMPS = [];
const PINS = [];

function bgVilla(B, M, o) {
  const P = o.warm ? 'plaster2' : 'plaster';
  bbox(B, P, 18, 4.2, 14, 0, 2.1, 0, M);
  bbox(B, 'glass', 7.5, 2.8, 0.1, 4.4, 1.8, 7.03, M);
  bbox(B, 'glass', 16, 3.0, 0.1, 0, 1.8, -7.03, M);
  bbox(B, 'frame', 18.4, 0.25, 14.4, 0, 4.25, 0, M);
  if (o.v === 0) {
    bbox(B, P, 12.5, 3.3, 13, -2.75, 5.85, 0, M);
    bbox(B, 'glass', 6, 2.2, 0.1, -5, 5.85, 6.53, M);
    bbox(B, 'glass', 9, 2.2, 0.1, -2.75, 5.85, -6.53, M);
    if (o.wood) bbox(B, 'wood', 5.4, 3.3, 0.16, 0.6, 5.85, 6.55, M);
    bbox(B, P, 13.7, 0.3, 14.2, -2.75, 7.65, 0, M);
  } else {
    bbox(B, P, 11, 3.3, 12, 3.5, 5.85, -1, M);
    bbox(B, 'glass', 7, 2.2, 0.1, 4.5, 5.85, 5.03, M);
    bbox(B, 'glass', 8, 2.2, 0.1, 3.5, 5.85, -7.03, M);
    if (o.wood) bbox(B, 'wood', 3.2, 3.3, 0.16, -0.4, 5.85, 5.05, M);
    bbox(B, P, 12.2, 0.3, 13.2, 3.5, 7.65, -1, M);
    bbox(B, 'frame', 0.14, 2.9, 0.14, -7.5, 5.7, -5, M);
    bbox(B, 'wood', 6.6, 0.12, 5.2, -5, 7.15, -3.5, M);
  }
  bbox(B, P, 8, 1.8, 0.3, -9, 0.9, 12.5, M);
  bbox(B, P, 15.5, 1.8, 0.3, 5.25, 0.9, 12.5, M);
  bbox(B, P, 0.3, 1.8, 30, -13, 0.9, -2.5, M);
  bbox(B, P, 0.3, 1.8, 30, 13, 0.9, -2.5, M);
  if (!o.water) bbox(B, P, 26, 1.8, 0.3, 0, 0.9, -17.5, M);
  bbox(B, 'grass', 25.4, 0.06, 7.5, 0, 0.03, -13.4, M);
  bbox(B, 'deck', 22, 0.12, 3.2, 0, 0.06, -8.6, M);
  if (o.pool) bplane(B, 'pool', 9, 3.4, -2.5, 0.14, -12.6, M), bbox(B, 'deck', 9.8, 0.12, 4.2, -2.5, 0.06, -12.6, M);
  bbox(B, 'grass', 7.6, 0.06, 4.4, -8.6, 0.03, 10, M);
  bbox(B, 'deck', 6, 0.06, 5.2, 5, 0.03, 9.9, M);
  // planting
  for (let x = -12.2; x < -5.4; x += 1.25) SHRUBS.push([x, 0.35, 11.5, 0.55 + rnd() * 0.35, M]);
  for (let x = -1.6; x < 12.3; x += 1.35) if (x < 1.8 || x > 8.2) SHRUBS.push([x, 0.35, 11.5, 0.5 + rnd() * 0.35, M]);
  PALMS.push([10.8, 10.4, 0.8 + rnd() * 0.3, M]);
  if (o.water) { PALMS.push([-11.4, -16.3, 0.95 + rnd() * 0.2, M]); PALMS.push([11.2, -15.6, 0.85 + rnd() * 0.25, M]); }
  else PALMS.push([-11, -15.5, 0.8 + rnd() * 0.3, M]);
}

function buildCommunity() {
  const B = {};
  LANES.forEach((lane, li) => {
    for (const side of [-1, 1]) for (let k = 0; k < 9; k++) {
      const z = PLOT_Z(k), x = lane.x + side * 22;
      const isHero = li === 2 && side === 1 && k === 4;
      const num = side > 0 ? 1 + k * 2 : 2 + k * 2;
      if (li === 2) PINS.push({ pos: new THREE.Vector3(x, 11.2, z), num: String(num).padStart(2, '0'), hero: isHero });
      if (isHero) continue;
      const M = placeMatrix(x, 0.5, z, side > 0 ? -Math.PI / 2 : Math.PI / 2);
      const water = li === 2 && side === 1;
      bgVilla(B, M, { v: (k + li + (side > 0 ? 1 : 0)) % 2, wood: rnd() > 0.35, warm: rnd() > 0.6, water, pool: water || rnd() > 0.45 });
    }
    // lane surface + sidewalks
    bbox(B, 'asphalt', 9, 0.06, 296, lane.x, 0.53, -86);
    bbox(B, 'curb', 2.3, 0.12, 296, lane.x - 5.65, 0.56, -86);
    bbox(B, 'curb', 2.3, 0.12, 296, lane.x + 5.65, 0.56, -86);
    for (let z = 46; z > -232; z -= 16) for (const s of [-1, 1]) {
      if (li === 2 && s === 1 && Math.abs(z - (HERO.z - 3.6)) < 8) continue;
      PALMS.push([lane.x + s * 5.6, z, 0.9 + rnd() * 0.3, null]);
    }
    for (let z = 38; z > -232; z -= 32) for (const s of [-1, 1]) LAMPS.push([lane.x + s * 4.9, z + (s > 0 ? 16 : 0), s]);
  });
  bbox(B, 'asphalt', 150, 0.06, 9, -64, 0.535, 52);
  bbox(B, 'curb', 150, 0.12, 2.3, -64, 0.565, 46.4);
  bbox(B, 'curb', 150, 0.12, 2.3, -64, 0.565, 57.6);
  // waterfront promenade
  bbox(B, 'deck', 4.4, 0.1, 300, 41.8, 0.55, -84);
  const group = new THREE.Group();
  flush(B, group);
  scene.add(group);
}

/* ============================================================ palms, shrubs, lamps (instanced) */
const swayUniform = { value: 0 };
function palmGeometries() {
  const trunk = new THREE.CylinderGeometry(0.17, 0.28, 8, 9, 14, true);
  trunk.translate(0, 4, 0);
  const tp = trunk.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i);
    tp.setX(i, tp.getX(i) + 0.018 * y * y);
    const ring = 1 + 0.06 * Math.max(0, Math.sin(y * 9));
    tp.setX(i, tp.getX(i) * ring); tp.setZ(i, tp.getZ(i) * ring);
  }
  trunk.computeVertexNormals();
  const parts = [];
  const N = 15;
  for (let i = 0; i < N; i++) {
    const g = new THREE.PlaneGeometry(1.15, 4.6, 1, 12);
    const p = g.attributes.position;
    const upright = i >= 12;
    for (let j = 0; j < p.count; j++) {
      const u = p.getX(j), v = p.getY(j) + 2.3;
      const along = upright ? v * 0.55 : v;
      const y = upright ? v * 0.9 : 0.62 * v - 0.17 * v * v;
      p.setXYZ(j, along, y - Math.abs(u) * 0.35, u);
    }
    g.rotateZ(upright ? 0.2 : (rnd() - 0.5) * 0.25);
    g.rotateY((i / (upright ? 3 : 12)) * Math.PI * 2 + rnd() * 0.3);
    g.computeVertexNormals();
    parts.push(g);
  }
  const crown = mergeGeometries(parts);
  return { trunk, crown };
}
function buildVegetation() {
  const { trunk, crown } = palmGeometries();
  const n = PALMS.length;
  const tMesh = new THREE.InstancedMesh(trunk, MAT.trunk, n);
  const cMesh = new THREE.InstancedMesh(crown, MAT.frond, n);
  MAT.frond.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = swayUniform;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
      #else
        float ph = 0.0;
      #endif
      float rr = length(transformed.xz);
      transformed.x += sin(uTime * 1.2 + ph) * 0.05 * rr;
      transformed.z += cos(uTime * 0.95 + ph) * 0.045 * rr;
      transformed.y += sin(uTime * 2.3 + ph + rr * 1.3) * 0.035 * rr;`);
  };
  cMesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: TEX.frond, alphaTest: 0.45 });
  const m = new THREE.Matrix4(), w = new THREE.Matrix4(), top = new THREE.Matrix4().makeTranslation(1.152, 8, 0);
  PALMS.forEach(([x, z, s, M], i) => {
    const local = new THREE.Matrix4().compose(_v.set(x, M ? 0 : 0.62, z), _q.setFromAxisAngle(_up, rnd() * Math.PI * 2), new THREE.Vector3(s, s * (0.9 + rnd() * 0.25), s));
    w.copy(local);
    if (M) w.premultiply(M); else w.premultiply(new THREE.Matrix4().makeTranslation(0, 0, 0));
    if (!M) w.elements[13] = 0.62;
    tMesh.setMatrixAt(i, w);
    m.copy(w).multiply(top);
    cMesh.setMatrixAt(i, m);
  });
  tMesh.castShadow = cMesh.castShadow = true;
  tMesh.receiveShadow = cMesh.receiveShadow = true;
  scene.add(tMesh, cMesh);

  const sh = new THREE.IcosahedronGeometry(0.75, 2);
  const sp = sh.attributes.position;
  for (let i = 0; i < sp.count; i++) { const k = 1 + (hash2(i, 3, 7) - 0.5) * 0.22; sp.setXYZ(i, sp.getX(i) * k, sp.getY(i) * k * 0.8, sp.getZ(i) * k); }
  sh.computeVertexNormals();
  const sMesh = new THREE.InstancedMesh(sh, MAT.shrub, SHRUBS.length);
  SHRUBS.forEach(([x, y, z, s, M], i) => {
    w.compose(_v.set(x, y, z), _q.setFromAxisAngle(_up, rnd() * 6), new THREE.Vector3(s, s, s));
    if (M) w.premultiply(M);
    sMesh.setMatrixAt(i, w);
  });
  sMesh.castShadow = true; sMesh.receiveShadow = true;
  scene.add(sMesh);

  const pole = new THREE.CylinderGeometry(0.06, 0.08, 5.6, 6); pole.translate(0, 2.8, 0);
  const head = new THREE.BoxGeometry(0.9, 0.1, 0.22); head.translate(-0.38, 5.55, 0);
  const lamp = mergeGeometries([pole, head]);
  const lMesh = new THREE.InstancedMesh(lamp, MAT.metal, LAMPS.length);
  LAMPS.forEach(([x, z, s], i) => { w.compose(_v.set(x, 0.62, z), _q.setFromAxisAngle(_up, s > 0 ? 0 : Math.PI), _s); lMesh.setMatrixAt(i, w); });
  lMesh.castShadow = true;
  scene.add(lMesh);
}

/* ============================================================ hero villa: Villa 09 */
const hero = new THREE.Group();
let door, slider, chandelier;
const interiorLights = [];
function buildHero() {
  hero.position.set(HERO.x, 0.5, HERO.z);
  hero.rotation.y = HERO.rot;
  scene.add(hero);
  const B = {};

  // --- ground floor shell
  const floor = mesh(new THREE.BoxGeometry(18, 0.3, 14), MAT.trav.clone(), 0, 0.15, 0, hero, { cast: false });
  floor.material.map = TEX.trav.clone(); floor.material.map.repeat.set(3.6, 2.8); floor.material.map.wrapS = floor.material.map.wrapT = THREE.RepeatWrapping; floor.material.map.needsUpdate = true;
  bbox(B, 'plaster', 3.5, 3.9, 0.3, -7.25, 2.25, 7);          // front left
  bbox(B, 'plaster', 2.8, 0.3, 0.3, -4, 4.05, 7);              // door header
  bbox(B, 'plaster', 4.6, 3.9, 0.3, -0.3, 2.25, 7);           // front middle
  bbox(B, 'plaster', 6, 0.7, 0.3, 5, 0.65, 7);                 // window sill
  bbox(B, 'plaster', 6, 0.6, 0.3, 5, 3.9, 7);                  // window head
  bbox(B, 'plaster', 1, 3.9, 0.3, 8.5, 2.25, 7);
  bbox(B, 'plaster', 0.3, 3.9, 14.3, -9, 2.25, 0);             // side walls
  bbox(B, 'plaster', 0.3, 3.9, 14.3, 9, 2.25, 0);
  bbox(B, 'plaster', 18.3, 0.3, 0.3, 0, 4.05, -7);             // back header
  // ceiling slab with the entry void cut out (void: x -8.85..-1, z 1..6.85)
  bbox(B, 'plaster', 18.3, 0.3, 8, 0, 4.35, -3);
  bbox(B, 'plaster', 10, 0.3, 6.3, 4, 4.35, 4.15);
  const woodCeil = mesh(new THREE.BoxGeometry(10, 0.04, 14), MAT.woodTex.clone(), 4, 4.18, 0, hero, { cast: false });
  woodCeil.material.map = TEX.wood.clone(); woodCeil.material.map.wrapS = woodCeil.material.map.wrapT = THREE.RepeatWrapping; woodCeil.material.map.repeat.set(2, 3); woodCeil.material.map.rotation = Math.PI / 2; woodCeil.material.map.needsUpdate = true;
  // front window glass
  mesh(new THREE.BoxGeometry(6, 2.6, 0.04), MAT.glass, 5, 2.3, 7, hero, { cast: false, receive: false });
  bbox(B, 'frame', 0.06, 2.6, 0.1, 5, 2.3, 7.02);
  // pivot door + sidelight
  const pivot = new THREE.Group(); pivot.position.set(-4.4, 0.3, 7.02); hero.add(pivot);
  const doorMat = MAT.woodTex.clone(); doorMat.map = TEX.wood.clone(); doorMat.map.repeat.set(1, 1); doorMat.map.needsUpdate = true;
  mesh(new THREE.BoxGeometry(2.3, 3.6, 0.12), doorMat, 0.65, 1.8, 0, pivot);
  mesh(new THREE.BoxGeometry(0.05, 1.6, 0.08), MAT.metal, 1.55, 1.6, 0.1, pivot);
  mesh(new THREE.BoxGeometry(0.05, 1.6, 0.08), MAT.metal, 1.55, 1.6, -0.1, pivot);
  door = pivot;
  mesh(new THREE.BoxGeometry(0.5, 3.6, 0.04), MAT.glass, -5.15, 2.1, 7, hero, { cast: false, receive: false });
  // entry step + path
  bbox(B, 'trav', 3.4, 0.16, 1.3, -3.75, 0.08, 7.8);
  for (let i = 0; i < 4; i++) bbox(B, 'trav', 2.2, 0.06, 0.9, -3.75, 0.03, 9.1 + i * 1.05);

  // back glass wall: fixed panels + one slider
  const panel = (x0, x1, z) => {
    const w = x1 - x0, cx = (x0 + x1) / 2;
    mesh(new THREE.BoxGeometry(w, 3.6, 0.04), MAT.glass, cx, 2.1, z, hero, { cast: false, receive: false });
    bbox(B, 'frame', w, 0.08, 0.12, cx, 0.34, z);
    bbox(B, 'frame', w, 0.08, 0.12, cx, 3.86, z);
    bbox(B, 'frame', 0.08, 3.6, 0.12, x0 + 0.04, 2.1, z);
  };
  panel(-8.85, -4.5, -7.05); panel(-4.5, 0, -7.05); panel(4, 8.85, -7.05);
  slider = new THREE.Group(); hero.add(slider);
  mesh(new THREE.BoxGeometry(4, 3.6, 0.04), MAT.glass, 2, 2.1, -6.9, slider, { cast: false, receive: false });
  for (const [w, h, x, y] of [[4, 0.08, 2, 0.34], [4, 0.08, 2, 3.86], [0.08, 3.6, 0.04, 2.1], [0.08, 3.6, 3.96, 2.1]]) mesh(new THREE.BoxGeometry(w, h, 0.1), MAT.frame, x, y, -6.9, slider);

  // --- upper floor (x -9..3.5, z -6..7)
  bbox(B, 'plaster', 1, 3.1, 0.3, -8.5, 6.05, 7);
  bbox(B, 'plaster', 6, 0.4, 0.3, -5, 4.7, 7);
  bbox(B, 'plaster', 6, 0.4, 0.3, -5, 7.4, 7);
  mesh(new THREE.BoxGeometry(6, 2.3, 0.04), MAT.glass, -5, 6.05, 7, hero, { cast: false, receive: false });
  for (const x of [-6.5, -3.5]) bbox(B, 'frame', 0.06, 2.3, 0.1, x, 6.05, 7.02);
  const clad = mesh(new THREE.BoxGeometry(5.5, 3.1, 0.3), doorMat, 0.75, 6.05, 7.05, hero);
  clad.material = doorMat;
  for (let i = 0; i < 9; i++) bbox(B, 'wood', 0.08, 3.1, 0.22, -1.8 + i * 0.6, 6.05, 7.3);
  bbox(B, 'plaster', 12.5, 3.1, 0.3, -2.75, 6.05, -6);
  mesh(new THREE.BoxGeometry(8, 2.3, 0.05), MAT.glassDark, -3, 6.05, -6.17, hero, { cast: false });
  bbox(B, 'plaster', 0.3, 3.1, 13, -9, 6.05, 0.5);
  bbox(B, 'plaster', 0.3, 3.1, 13, 3.5, 6.05, 0.5);
  bbox(B, 'plaster', 0.2, 3.1, 5.85, -1, 6.05, 3.93);
  bbox(B, 'plaster', 7.85, 3.1, 0.2, -4.93, 6.05, 1);
  bbox(B, 'plaster', 13.9, 0.3, 14.2, -2.75, 7.75, 0.5);     // roof
  bbox(B, 'frame', 14.1, 0.12, 14.4, -2.75, 7.95, 0.5);
  // single-storey wing roof: parapet + pergola
  bbox(B, 'plaster', 5.5, 0.6, 0.2, 6.25, 4.8, 7);
  bbox(B, 'plaster', 5.5, 0.6, 0.2, 6.25, 4.8, -7);
  bbox(B, 'plaster', 0.2, 0.6, 14.3, 9, 4.8, 0);
  for (const [x, z] of [[4.2, -6.3], [8.4, -6.3], [4.2, -1.2], [8.4, -1.2]]) bbox(B, 'frame', 0.12, 2.4, 0.12, x, 5.7, z);
  for (let i = 0; i < 12; i++) bbox(B, 'wood', 4.8, 0.14, 0.12, 6.3, 6.95, -6.4 + i * 0.47);

  // --- interior
  // floating stair along left wall inside the void
  for (let i = 0; i < 13; i++) bbox(B, 'woodTex', 1.1, 0.08, 0.4, -8.28, 0.3 + (i + 1) * 0.32, 1.35 + i * 0.42);
  bbox(B, 'woodTex', 1.1, 0.08, 1.2, -8.28, 4.46, 6.2);
  mesh(new THREE.BoxGeometry(0.02, 1.0, 5.6), MAT.glass, -7.7, 3.2, 3.9, hero, { cast: false, receive: false }).rotation.x = -0.66;
  // chandelier: 1,200 glass petals in a teardrop cloud
  const petals = 1200;
  const pg = new THREE.CircleGeometry(0.075, 7); pg.scale(1, 1.7, 1);
  const pm = new THREE.MeshStandardMaterial({ color: '#fff8ec', emissive: '#ffd6a0', emissiveIntensity: 2.6, roughness: 0.25, side: THREE.DoubleSide, transparent: true, opacity: 0.92 });
  chandelier = new THREE.InstancedMesh(pg, pm, petals);
  const cm = new THREE.Matrix4(), e = new THREE.Euler();
  for (let i = 0; i < petals; i++) {
    const y = lerp(-1.35, 1.0, Math.pow(rnd(), 0.8));
    const prof = y < 0 ? Math.sqrt(1 - Math.pow(y / 1.45, 2)) * (1 + y * 0.12) : Math.sqrt(Math.max(0, 1 - Math.pow(y / 1.05, 2)));
    const r = 1.05 * prof * Math.sqrt(rnd()), a = rnd() * Math.PI * 2;
    e.set(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28);
    cm.compose(_v.set(Math.cos(a) * r, y, Math.sin(a) * r), _q.setFromEuler(e), _s);
    chandelier.setMatrixAt(i, cm);
  }
  chandelier.position.set(-4.9, 5.55, 3.95);
  chandelier.castShadow = false;
  hero.add(chandelier);
  mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.3, 4), MAT.metal, -4.9, 7.0, 3.95, hero, { cast: false });
  const cl = new THREE.PointLight('#ffcf98', 9, 14, 2); cl.position.set(-4.9, 5.4, 3.95); hero.add(cl); interiorLights.push(cl);

  // living: rug, L-sofa, coffee table, art, side table
  const rug = mesh(new THREE.BoxGeometry(6.2, 0.02, 4.8), MAT.rug, 4.8, 0.31, 0.1, hero, { cast: false });
  rug.receiveShadow = true;
  const rb = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 4, r);
  mesh(rb(4.4, 0.42, 1.05, 0.14), MAT.boucle, 4.4, 0.51, 1.35, hero);
  mesh(rb(4.4, 0.6, 0.3, 0.13), MAT.boucle, 4.4, 0.95, 1.8, hero);
  mesh(rb(1.05, 0.42, 2.5, 0.14), MAT.boucle, 7.15, 0.51, -0.4, hero);
  mesh(rb(0.3, 0.6, 3.5, 0.13), MAT.boucle, 7.6, 0.95, 0.1, hero);
  for (const x of [2.95, 4.4, 5.85]) mesh(rb(1.38, 0.16, 0.92, 0.07), MAT.boucle2, x, 0.8, 1.3, hero);
  mesh(rb(0.95, 0.16, 1.15, 0.07), MAT.boucle2, 7.12, 0.8, -0.95, hero);
  mesh(rb(2.1, 0.38, 1.15, 0.12), MAT.trav, 4.0, 0.49, -0.55, hero);
  mesh(new THREE.SphereGeometry(0.17, 20, 14), MAT.metal, 3.5, 0.85, -0.5, hero);
  mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.5, 16), MAT.white, 4.4, 0.93, -0.7, hero);
  const art = mesh(new THREE.PlaneGeometry(3.3, 2.27), MAT.art, 8.83, 2.35, 0.4, hero, { cast: false });
  art.rotation.y = -Math.PI / 2;
  mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.5, 24), MAT.trav, 2.3, 0.55, 1.5, hero);
  // kitchen
  mesh(rb(4.2, 0.95, 1.15, 0.03), MAT.marble, -4.6, 0.78, -3.6, hero);
  for (const x of [-5.9, -4.6, -3.3]) {
    mesh(new THREE.CylinderGeometry(0.23, 0.21, 0.08, 20), MAT.boucle, x, 0.98, -2.68, hero);
    mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.66, 6), MAT.metal, x, 0.63, -2.68, hero, { cast: false });
    mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 18), MAT.metal, x, 0.31, -2.68, hero, { cast: false });
    mesh(new THREE.SphereGeometry(0.17, 20, 14), MAT.pendant, x, 2.65, -3.6, hero, { cast: false });
    mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.5, 4), MAT.metal, x, 3.45, -3.6, hero, { cast: false });
  }
  const kl = new THREE.PointLight('#ffd3a0', 5, 8, 2); kl.position.set(-4.6, 2.4, -3.6); hero.add(kl); interiorLights.push(kl);
  bbox(B, 'woodTex', 0.62, 0.9, 5.2, -8.52, 0.75, -4.25);
  mesh(new THREE.BoxGeometry(0.66, 0.05, 5.2), MAT.marble, -8.5, 1.22, -4.25, hero, { cast: false });
  bbox(B, 'woodTex', 0.62, 3.6, 2.2, -8.52, 2.1, -0.4);
  mesh(new THREE.BoxGeometry(0.03, 0.8, 4.4), MAT.marble, -8.83, 1.65, -4.25, hero, { cast: false });
  // downlights
  for (const [x, z] of [[-7, -5], [-4.6, -5], [-2, -5], [-7, -1.5], [-2, -1.5], [-2.5, 2]]) {
    const d = mesh(new THREE.CircleGeometry(0.07, 14), MAT.downlight, x, 4.19, z, hero, { cast: false, receive: false });
    d.rotation.x = Math.PI / 2;
  }

  // --- terrace, pool, plot
  bbox(B, 'trav', 22, 0.3, 3, 0, 0.15, -8.5);
  bbox(B, 'trav', 22, 0.3, 1.7, 0, 0.15, -16.65);
  bbox(B, 'trav', 4, 0.3, 6, -9, 0.15, -12.8);
  bbox(B, 'trav', 4, 0.3, 6, 9, 0.15, -12.8);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(14, 5.8), MAT.pool);
  pool.rotation.x = -Math.PI / 2; pool.position.set(0, 0.26, -12.9); hero.add(pool);
  bbox(B, 'frame', 14, 0.04, 0.12, 0, 0.29, -15.79);
  for (const z of [-9.4, -11.6, -13.8]) {
    mesh(rb(2.0, 0.22, 0.78, 0.08), MAT.white, 9.1, 0.52, z, hero).rotation.y = 0;
    const back = mesh(rb(0.75, 0.16, 0.74, 0.06), MAT.white, 8.05, 0.75, z, hero);
    back.rotation.z = 0.7;
  }
  // boundary walls, gate, plaque, lawn
  bbox(B, 'plaster', 7.7, 1.8, 0.3, -9.15, 0.9, 12.5);
  bbox(B, 'plaster', 15.5, 1.8, 0.3, 5.25, 0.9, 12.5);
  bbox(B, 'plaster', 0.3, 1.8, 30, -13, 0.9, -2.5);
  bbox(B, 'plaster', 0.3, 1.8, 30, 13, 0.9, -2.5);
  bbox(B, 'grass', 7.8, 0.06, 4.4, -9, 0.03, 10);
  bbox(B, 'grass', 7.4, 0.06, 4.4, 9.1, 0.03, 10);
  bbox(B, 'deck', 3.8, 0.06, 4.4, 3.3, 0.03, 10);
  const pl = mesh(new THREE.PlaneGeometry(0.9, 0.45), MAT.plaque, -6.4, 1.15, 12.66, hero, { cast: false });
  pl.rotation.y = 0;
  for (let x = -12.2; x < -6; x += 1.2) SHRUBS.push([x, 0.35, 11.5, 0.5 + rnd() * 0.3, hero.matrixWorld]);
  PALMS.push([-10.6, 10.1, 1.05, null, 'hero'], [10.4, 10.3, 0.95, null, 'hero'], [-11.6, -16.4, 1.1, null, 'hero'], [11.5, -16.2, 0.92, null, 'hero'], [11.2, -10.2, 0.8, null, 'hero']);

  flush(B, hero);
}
// hero-local palms/shrubs need the hero matrix
function resolveHeroPlacements() {
  hero.updateMatrixWorld(true);
  const HM = hero.matrixWorld.clone();
  for (const p of PALMS) if (p[4] === 'hero') { p[3] = HM; p.length = 4; }
  for (const s of SHRUBS) if (s[4] === hero.matrixWorld) s[4] = HM;
}

/* ============================================================ boats + birds */
const boats = [];
let birds;
function buildLife() {
  const hull = new THREE.Shape();
  hull.moveTo(0, -7); hull.quadraticCurveTo(2.3, -3.5, 2.2, 3); hull.lineTo(1.8, 6.5); hull.lineTo(-1.8, 6.5); hull.lineTo(-2.2, 3); hull.quadraticCurveTo(-2.3, -3.5, 0, -7);
  const hg = new THREE.ExtrudeGeometry(hull, { depth: 1.5, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 3, curveSegments: 8 });
  hg.rotateX(-Math.PI / 2); hg.translate(0, -0.6, 0);
  const cabin = new RoundedBoxGeometry(3, 1.2, 6, 3, 0.35); cabin.translate(0, 1.5, 1.6);
  const glass = new RoundedBoxGeometry(3.06, 0.45, 4.6, 3, 0.18); glass.translate(0, 1.55, 1.2);
  for (const [x, z, r, s] of [[150, -70, 0.6, 1], [300, -190, -0.4, 1.3], [230, 50, 1.9, 0.9], [520, -40, 2.6, 1.6]]) {
    const g = new THREE.Group();
    mesh(hg, MAT.white, 0, 0, 0, g);
    mesh(cabin, MAT.white, 0, 0, 0, g);
    mesh(glass, MAT.glassDark, 0, 0, 0, g, { cast: false });
    g.position.set(x, 0, z); g.rotation.y = r; g.scale.setScalar(s);
    scene.add(g);
    boats.push({ g, x, z, r, ph: rnd() * 6 });
  }
  // a small flock crossing the morning sky
  birds = new THREE.Group();
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.25, 0, 0, 0.35, 1.3, 0.05, 0.05], 3));
  wing.computeVertexNormals();
  for (let i = 0; i < 16; i++) {
    const b = new THREE.Group();
    const L = new THREE.Mesh(wing, MAT.bird), R = new THREE.Mesh(wing, MAT.bird);
    R.scale.x = -1;
    b.add(L, R);
    const row = Math.floor(Math.sqrt(i * 2));
    b.userData = { L, R, off: new THREE.Vector3(-row * 4 + (rnd() - 0.5) * 2, (rnd() - 0.5) * 3, (i % 2 ? 1 : -1) * row * 3.2), ph: rnd() * 6 };
    b.scale.setScalar(1.4);
    birds.add(b);
  }
  scene.add(birds);
}

/* ============================================================ camera path */
const P = (x, y, z) => new THREE.Vector3(x, y, z);
const KEYS = [
  { t: 0.000, p: P(-280, 190, 480), l: P(-50, 0, -160), f: 42 },
  { t: 0.070, p: P(-210, 150, 330), l: P(-40, 0, -110), f: 42 },
  { t: 0.135, p: P(-115, 100, 210), l: P(-20, 0, -60), f: 42 },
  { t: 0.190, p: P(-30, 42, 140), l: P(0, 2, -20), f: 44 },
  { t: 0.235, p: P(0, 7, 72), l: P(0, 3, -20), f: 50 },
  { t: 0.285, p: P(-0.8, 2.5, 20), l: P(1.5, 2.4, -40), f: 50 },
  { t: 0.335, p: P(-1.6, 2.4, -55), l: P(14, 3.5, -90), f: 48 },
  { t: 0.385, p: P(-3, 2.4, -92), l: P(22, 4.0, -92), f: 46 },
  { t: 0.420, p: P(2, 2.1, -95.2), l: P(16, 2.6, -95.6), f: 48 },
  { t: 0.455, p: H(-3.6, 1.75, 13.5), l: H(-3.6, 2.0, 4), f: 50 },
  { t: 0.490, p: H(-3.6, 1.7, 8.2), l: H(-3.8, 2.4, 2), f: 52 },
  { t: 0.530, p: H(-3.6, 1.65, 4.6), l: H(-4.9, 5.6, 3.6), f: 58 },
  { t: 0.570, p: H(-3.2, 1.65, 3.2), l: H(-7.8, 2.8, 3.4), f: 56 },
  { t: 0.610, p: H(-1.2, 1.65, 2.4), l: H(5, 1.3, -3.5), f: 56 },
  { t: 0.655, p: H(2.2, 1.6, 2.6), l: H(4.8, 1.3, -14), f: 54 },
  { t: 0.700, p: H(0.8, 1.65, -0.8), l: H(-4.6, 1.0, -3.6), f: 54 },
  { t: 0.745, p: H(1.8, 1.65, -4.0), l: H(2.0, 1.4, -16), f: 52 },
  { t: 0.800, p: H(2.0, 1.65, -8.6), l: H(1.5, 1.0, -40), f: 50 },
  { t: 0.850, p: H(1.2, 2.2, -15.2), l: H(0, 0.8, -60), f: 48 },
  { t: 0.895, p: H(9, 4.5, -27), l: H(-18, 3, -22), f: 46 },
  { t: 0.945, p: H(-9, 6.5, -44), l: H(-1, 3.4, -3), f: 40 },
  { t: 1.000, p: H(-15, 6.8, -54), l: H(0, 3.6, -4), f: 36 },
];
const posCurve = new THREE.CatmullRomCurve3(KEYS.map((k) => k.p), false, 'centripetal');
const lookCurve = new THREE.CatmullRomCurve3(KEYS.map((k) => k.l), false, 'centripetal');
// Monotone cubic (Fritsch–Carlson) map from scroll progress to key index, so speed changes are C1-smooth.
const KT = KEYS.map((k) => k.t), KI = KEYS.map((_, i) => i);
const KM = (() => {
  const n = KT.length, d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((KI[i + 1] - KI[i]) / (KT[i + 1] - KT[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
  return m;
})();
function indexAt(p) {
  let i = 0;
  while (i < KT.length - 2 && p > KT[i + 1]) i++;
  const h = KT[i + 1] - KT[i], t = clamp((p - KT[i]) / h, 0, 1);
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * KI[i] + (t3 - 2 * t2 + t) * h * KM[i] + (-2 * t3 + 3 * t2) * KI[i + 1] + (t3 - t2) * h * KM[i + 1];
}
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function cameraAt(p) {
  const fi = clamp(indexAt(p), 0, KEYS.length - 1);
  const u = fi / (KEYS.length - 1);
  posCurve.getPoint(u, camPos);
  lookCurve.getPoint(u, camLook);
  const i = Math.min(Math.floor(fi), KEYS.length - 2), f = fi - i;
  return lerp(KEYS[i].f, KEYS[i + 1].f, f * f * (3 - 2 * f));
}

/* ============================================================ post */
let composer, bloom;
function buildPost() {
  const rt = new THREE.WebGLRenderTarget(innerWidth * dpr, innerHeight * dpr, { type: THREE.HalfFloatType, samples: IS_TOUCH ? 0 : 4 });
  composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(dpr);
  composer.setSize(innerWidth, innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.55, 2.1);
  composer.addPass(bloom);
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uInside: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      uniform sampler2D tDiffuse; uniform float uTime, uInside; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
      void main(){
        vec2 c = vUv - 0.5;
        float r = dot(c, c);
        vec3 col;
        col.r = texture2D(tDiffuse, vUv + c * r * 0.006).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, vUv - c * r * 0.006).b;
        // warm highlights, faintly teal shadows
        float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(col * vec3(0.96, 1.0, 1.04), col * vec3(1.05, 1.0, 0.94), smoothstep(0.05, 0.9, l));
        col *= 1.0 - r * (0.55 + uInside * 0.25);
        col += (h(vUv * 1000.0) - 0.5) * 0.018;
        gl_FragColor = vec4(max(col, 0.0), 1.0);
      }`,
  }));
  composer.addPass(new OutputPass());
}

/* ============================================================ UI */
const ui = {
  copies: [...document.querySelectorAll('.copy')].map((el) => ({ el, a: +el.dataset.a, b: +el.dataset.b, on: false })),
  laneCard: $('#laneCard'), laneNum: $('#laneNum'), laneName: $('#laneName'), laneRows: [...document.querySelectorAll('.lc-rows span')],
  chip: $('#chip'), room: $('#room'), roomK: $('#roomK'), roomV: $('#roomV'),
  rail: [...document.querySelectorAll('.rail button')], prog: $('#prog'), hint: $('#hint'),
  ask: $('#ask'), card: $('#card'), pins: $('#pins'), toast: $('#toast'),
};
document.querySelectorAll('.title').forEach((t) => [...t.children].filter((c) => c.tagName === 'SPAN').forEach((s, i) => s.style.setProperty('--i', i)));
const ROOMS = [
  { a: 0.505, b: 0.6, k: 'Entry gallery', v: '7.6 m high · 1,200 glass petals overhead' },
  { a: 0.62, b: 0.688, k: 'Living', v: '18 m of glass, facing due east' },
  { a: 0.69, b: 0.74, k: 'Kitchen', v: 'A 4.2 m Arabescato island' },
  { a: 0.79, b: 0.875, k: 'Terrace', v: 'A 14 m infinity pool over the lagoon' },
];
const pinEls = PINS.map(() => null);
function buildPins() {
  PINS.forEach((p, i) => {
    const el = document.createElement('div');
    el.className = 'pin' + (p.hero ? ' hero' : '');
    el.innerHTML = `<b>${p.num}</b>${p.hero ? 'Available' : 'Sold'}`;
    ui.pins.appendChild(el);
    pinEls[i] = el;
  });
}
let laneShown = -1, roomShown = -1, askOn = false, cardOn = false, cardWanted = false, snapWanted = false;
function setLane(i) {
  if (i === laneShown) return;
  const span = ui.laneNum;
  const first = laneShown < 0;
  laneShown = i;
  ui.laneRows.forEach((r, k) => r.classList.toggle('on', k <= i));
  if (first) { span.textContent = LANES[i].num; ui.laneName.textContent = LANES[i].name; return; }
  span.classList.add('out');
  setTimeout(() => {
    span.textContent = LANES[i].num; ui.laneName.textContent = LANES[i].name;
    span.classList.remove('out'); span.classList.add('in');
    void span.offsetWidth;
    span.classList.remove('in');
  }, 260);
}
let toastT;
function toast(msg) {
  ui.toast.textContent = msg; ui.toast.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => ui.toast.classList.remove('on'), 2600);
}
const maxScroll = () => Math.max(1, document.documentElement.scrollHeight - innerHeight);
function jumpTo(t) { window.scrollTo({ top: t * maxScroll(), behavior: REDUCED ? 'auto' : 'smooth' }); }
document.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); closeCard(); jumpTo(+b.dataset.jump); }));
$('#enquire').addEventListener('click', () => { cardWanted = true; jumpTo(1); if (progress > 0.95) openCard(); });
$('#yes').addEventListener('click', () => openCard());
$('#notyet').addEventListener('click', () => { setAsk(false); jumpTo(0); toast('Back to the shore. Take the flight again.'); });
$('#cardX').addEventListener('click', () => { closeCard(); setAsk(progress > 0.955); });
$('#again').addEventListener('click', () => { closeCard(); jumpTo(0); });
$('#again2').addEventListener('click', () => { closeCard(); jumpTo(0); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && cardOn) { closeCard(); setAsk(progress > 0.955); } });

function setAsk(on) {
  if (on === askOn) return;
  askOn = on;
  ui.ask.classList.toggle('on', on);
  ui.ask.setAttribute('aria-hidden', String(!on));
}
function openCard() {
  cardWanted = false;
  snapWanted = true;
  setAsk(false);
  cardOn = true;
  showPane('main');
  ui.card.classList.add('on');
  ui.card.setAttribute('aria-hidden', 'false');
  setTimeout(() => $('#book').focus({ preventScroll: true }), 300);
}
function closeCard() {
  if (!cardOn) return;
  cardOn = false;
  ui.card.classList.remove('on');
  ui.card.setAttribute('aria-hidden', 'true');
}
function showPane(which) {
  $('#cardMain').hidden = which !== 'main';
  $('#bookForm').hidden = which !== 'book';
  $('#booked').hidden = which !== 'done';
}

// Booking: real slots for the next six days, exports an .ics the visitor can open in any calendar.
const TIMES = ['09:30', '12:00', '16:30'];
function buildBooking() {
  const days = $('#days'), times = $('#times');
  const now = new Date();
  const fmtD = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'Asia/Dubai' });
  const fmtN = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' });
  for (let i = 1; i <= 6; i++) {
    const d = new Date(now.getTime() + i * 86400000);
    const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(d);
    days.insertAdjacentHTML('beforeend', `<label><input type="radio" name="day" value="${iso}" ${i === 1 ? 'checked' : ''}><span>${fmtD.format(d)}<small>${fmtN.format(d)}</small></span></label>`);
  }
  TIMES.forEach((t, i) => times.insertAdjacentHTML('beforeend', `<label><input type="radio" name="time" value="${t}" ${i === 0 ? 'checked' : ''}><span>${t}</span></label>`));
  let lastIcs = null;
  const download = () => {
    if (!lastIcs) return;
    const url = URL.createObjectURL(new Blob([lastIcs.text], { type: 'text/calendar' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'villa-09-viewing.ics';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $('#book').addEventListener('click', () => { showPane('book'); setTimeout(() => $('#bname').focus(), 50); });
  $('#bookBack').addEventListener('click', () => showPane('main'));
  $('#ics').addEventListener('click', download);
  $('#bookForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const name = String(f.get('name') || '').trim();
    if (name.length < 2) { $('#ferr').textContent = 'Add your name so the concierge knows who to meet.'; $('#bname').focus(); return; }
    $('#ferr').textContent = '';
    const day = String(f.get('day')), time = String(f.get('time'));
    const [Y, Mo, D] = day.split('-').map(Number), [hh, mm] = time.split(':').map(Number);
    const start = new Date(Date.UTC(Y, Mo - 1, D, hh - 4, mm)); // Gulf Standard Time is UTC+4, no DST
    const end = new Date(start.getTime() + 45 * 60000);
    const z = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const safe = name.replace(/[\\,;\n]/g, ' ');
    const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Marsa Noor//Viewing//EN', 'BEGIN:VEVENT',
      `UID:${Date.now()}-villa09@marsa-noor`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(start)}`, `DTEND:${z(end)}`,
      'SUMMARY:Private viewing · Villa 09\\, Lagoon Row', `DESCRIPTION:Viewing for ${safe}. Meet at the gate of Villa 09.`,
      'LOCATION:Villa 09\\, Lagoon Row\\, Marsa Noor', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    lastIcs = { text };
    const when = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Dubai' }).format(start);
    $('#bookedT').textContent = `${when}, ${time}.`;
    $('#bookedP').textContent = `${safe.split(' ')[0]}, we'll meet you at the gate of Villa 09. Your calendar file just downloaded.`;
    showPane('done');
    download();
  });
}

/* ============================================================ input */
let progress = 0, target = 0;
const readScroll = () => { target = clamp(scrollY / maxScroll(), 0, 1); };
addEventListener('scroll', readScroll, { passive: true });
const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
if (!IS_TOUCH) addEventListener('pointermove', (e) => { mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });

let lastW = innerWidth;
function onResize() {
  if (IS_TOUCH && innerWidth === lastW) return; // ignore URL-bar height changes on phones
  lastW = innerWidth;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(dpr);
  composer.setSize(innerWidth, innerHeight);
  readScroll();
}
addEventListener('resize', onResize);

/* ============================================================ frame */
const right = new THREE.Vector3(), upv = new THREE.Vector3(), look = new THREE.Vector3(), tmp = new THREE.Vector3();
let last = performance.now(), T = 0, slowFrames = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) { last = now; return; }
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now; T += dt;

  // adaptive resolution: if we're dropping frames for a while, shed pixels
  if (dt > 0.03) slowFrames++; else slowFrames = Math.max(0, slowFrames - 1);
  if (slowFrames > 90 && dpr > 1) { dpr = Math.max(1, dpr - 0.25); renderer.setPixelRatio(dpr); composer.setPixelRatio(dpr); composer.setSize(innerWidth, innerHeight); slowFrames = 0; }

  progress += (target - progress) * (1 - Math.exp(-dt * (REDUCED ? 12 : 3.4)));
  if (Math.abs(target - progress) < 1e-5) progress = target;
  const p = progress;

  // camera
  let fov = cameraAt(p);
  const aspect = innerWidth / innerHeight;
  if (aspect < 1.5) { const hf = 2 * Math.atan(Math.tan((fov * Math.PI) / 360) * 1.6); fov = Math.min(82, (2 * Math.atan(Math.tan(hf / 2) / aspect) * 180) / Math.PI * 0.82); }
  camera.fov = fov; camera.aspect = aspect; camera.updateProjectionMatrix();
  camera.position.copy(camPos);
  look.copy(camLook);
  const dist = camPos.distanceTo(camLook);
  mouse.sx += (mouse.x - mouse.sx) * (1 - Math.exp(-dt * 2.5));
  mouse.sy += (mouse.y - mouse.sy) * (1 - Math.exp(-dt * 2.5));
  tmp.subVectors(look, camPos).normalize();
  right.crossVectors(tmp, _up).normalize();
  upv.crossVectors(right, tmp).normalize();
  const sway = REDUCED ? 0 : dist * 0.0035;
  look.addScaledVector(right, mouse.sx * dist * 0.035 + Math.sin(T * 0.53) * sway);
  look.addScaledVector(upv, -mouse.sy * dist * 0.022 + Math.sin(T * 0.71 + 1.3) * sway * 0.7);
  camera.lookAt(look);

  // shadow frustum follows what we're looking at; tighter when we're close
  const s = clamp(camPos.y * 1.5 + 22, 30, 340);
  tmp.copy(camPos).lerp(camLook, camPos.y > 30 ? 0.6 : 0.35); tmp.y = 0;
  const snap = (s * 2) / sun.shadow.mapSize.x;
  tmp.x = Math.round(tmp.x / snap) * snap; tmp.z = Math.round(tmp.z / snap) * snap;
  sun.target.position.copy(tmp);
  sun.position.copy(tmp).addScaledVector(SUN_DIR, 700);
  const sc = sun.shadow.camera;
  if (sc.right !== s) { sc.left = -s; sc.right = s; sc.top = s; sc.bottom = -s; sc.updateProjectionMatrix(); }

  // moving parts
  door.rotation.y = smooth(0.445, 0.492, p) * 1.42;
  slider.position.x = smooth(0.712, 0.77, p) * 4.0;
  chandelier.rotation.y += dt * 0.06;
  const inside = smooth(0.47, 0.52, p) * (1 - smooth(0.77, 0.81, p));
  interiorLights.forEach((l) => (l.visible = p > 0.43 && p < 0.86));
  waterTime.value = T; swayUniform.value = T;
  sky.position.copy(camPos);
  for (const b of boats) { b.g.position.y = Math.sin(T * 0.9 + b.ph) * 0.12; b.g.rotation.z = Math.sin(T * 0.7 + b.ph) * 0.02; b.g.position.x = b.x + Math.sin(T * 0.05 + b.ph) * 6; }
  if (p < 0.3) {
    birds.visible = true;
    const bx = -260 + ((T * 7) % 420);
    birds.children.forEach((b) => {
      const u = b.userData;
      b.position.set(bx + u.off.x, 128 + u.off.y + Math.sin(T * 0.6 + u.ph) * 1.5, -40 + u.off.z);
      b.rotation.y = -Math.PI / 2;
      const flap = Math.sin(T * 7 + u.ph) * 0.55;
      u.L.rotation.z = flap; u.R.rotation.z = -flap;
    });
  } else birds.visible = false;

  composer.passes[2].uniforms.uTime.value = T % 10;
  composer.passes[2].uniforms.uInside.value = inside;
  bloom.strength = 0.3 + inside * 0.18;
  composer.render();
  if (snapWanted) { snapWanted = false; try { $('#snap').src = canvas.toDataURL('image/jpeg', 0.86); } catch { /* tainted canvas cannot happen here; keep last image */ } }

  updateUI(p);
}

function updateUI(p) {
  ui.prog.style.transform = `scaleX(${p})`;
  ui.hint.classList.toggle('on', p < 0.015);
  for (const c of ui.copies) {
    const v = (c.a < 0 ? 1 : smooth(c.a, c.a + 0.03, p)) * (1 - smooth(c.b - 0.03, c.b, p));
    c.el.style.setProperty('--v', v.toFixed(3));
    const on = v > 0.001;
    if (on !== c.on) { c.on = on; c.el.classList.toggle('on', on); }
  }
  const laneOn = p > 0.02 && p < 0.235;
  ui.laneCard.classList.toggle('on', laneOn);
  if (laneOn) {
    const x = (camPos.x + camLook.x) * 0.5;
    let best = 0;
    LANES.forEach((l, i) => { if (Math.abs(x - l.x) < Math.abs(x - LANES[best].x)) best = i; });
    setLane(best);
  }
  ui.chip.classList.toggle('on', p > 0.4 && p < 0.93);
  let r = -1;
  ROOMS.forEach((rm, i) => { if (p > rm.a && p < rm.b) r = i; });
  if (r !== roomShown) {
    roomShown = r;
    ui.room.classList.remove('on');
    if (r >= 0) setTimeout(() => { if (roomShown === r) { ui.roomK.textContent = ROOMS[r].k; ui.roomV.textContent = ROOMS[r].v; ui.room.classList.add('on'); } }, 180);
  }
  const marks = [0, 0.2, 0.36, 0.5, 0.62, 0.78, 0.94];
  let active = 0; marks.forEach((m, i) => { if (p >= m) active = i; });
  ui.rail.forEach((b, i) => b.classList.toggle('on', i === active));

  // 3D pins on Lagoon Row
  const pinPhase = smooth(0.2, 0.235, p) * (1 - smooth(0.4, 0.43, p));
  const W = innerWidth, Hh = innerHeight;
  PINS.forEach((pin, i) => {
    const el = pinEls[i];
    if (pinPhase <= 0.001) { if (el.style.opacity !== '0') el.style.opacity = '0'; return; }
    tmp.copy(pin.pos).project(camera);
    const d = camPos.distanceTo(pin.pos);
    const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.2 && Math.abs(tmp.y) < 1.2 && d < 170;
    const fade = vis ? pinPhase * (1 - smooth(110, 170, d)) * (pin.hero ? 1 : 0.85) : 0;
    el.style.opacity = fade.toFixed(3);
    if (vis) {
      const sc = clamp(28 / d, 0.62, pin.hero ? 1.25 : 1.0);
      el.style.transform = `translate3d(${((tmp.x * 0.5 + 0.5) * W).toFixed(1)}px, ${((-tmp.y * 0.5 + 0.5) * Hh).toFixed(1)}px, 0) translate(-50%, -100%) translateY(-26px) scale(${sc.toFixed(3)})`;
    }
  });

  document.body.classList.toggle('at-end', p > 0.95);
  if (p > 0.955) {
    if (cardWanted && !cardOn) openCard();
    else if (!cardOn) setAsk(true);
  } else {
    setAsk(false);
    if (p < 0.93) closeCard();
  }
}

/* ============================================================ boot */
async function boot() {
  const bar = $('#loadBar'), pct = $('#loadPct'), step = $('#loadStep');
  const steps = [
    ['Raising the sun', () => { buildTextures(); buildMaterials(); }],
    ['Filling the lagoon', () => { buildSky(); buildLights(); }],
    ['Laying the shoreline', () => { buildLand(); buildMainland(); buildMountains(); }],
    ['Building fifty-four villas', buildCommunity],
    ['Finishing Villa 09', () => { buildHero(); resolveHeroPlacements(); }],
    ['Planting date palms', () => { buildVegetation(); buildLife(); }],
    ['Grading the light', () => { buildPost(); buildPins(); buildBooking(); }],
  ];
  for (let i = 0; i < steps.length; i++) {
    step.textContent = steps[i][0];
    await nextFrame();
    steps[i][1]();
    const v = (i + 1) / (steps.length + 1);
    bar.style.transform = `scaleX(${v})`; pct.textContent = `${Math.round(v * 100)}%`;
  }
  step.textContent = 'Warming up';
  await nextFrame();
  readScroll(); progress = target;
  cameraAt(progress); camera.position.copy(camPos); camera.lookAt(camLook);
  renderer.compile(scene, camera);
  composer.render();
  bar.style.transform = 'scaleX(1)'; pct.textContent = '100%';
  await nextFrame();
  document.body.classList.add('ready');
  window.__marsa = { ready: true, get progress() { return progress; } };
  requestAnimationFrame(frame);
}
boot().catch((err) => {
  console.error(err);
  $('#fallback').hidden = false;
  $('#fallback h1').textContent = 'The flight could not start.';
  $('#fallback p:last-child').textContent = 'Something went wrong while building the scene. Reload the page, or try another browser.';
});
