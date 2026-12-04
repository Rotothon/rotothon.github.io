// v2-three-tree: a low-poly 3D Christmas tree tuner.
// Six tree tiers = six guitar strings (bottom = string 6, low E). Ornament height/colour = cents.
// Harmonic lights spiral up the tree, star ignites when in tune. Data comes from window.RotoUI.
import * as THREE from '../vendor/three.module.min.js';

const R = window.RotoUI;
const G = R.GUITAR;
const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = id => document.getElementById(id);

// Deterministic pseudo-random hash in [0,1) (no non-deterministic randomness).
function hash(i, k) {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- renderer / scene
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x060c1c, 0.045);
document.body.style.background = 'radial-gradient(ellipse at 50% 0%, #13254a 0%, #070d1f 45%, #03050b 100%)';

const camera = new THREE.PerspectiveCamera(44, 1, 0.1, 100);
const CAM_DIST = 12.5;
const LOOK_Y = 1.7;

scene.add(new THREE.HemisphereLight(0x9cc0ff, 0x0b1020, 0.9));
const moon = new THREE.DirectionalLight(0xbfd4ff, 1.1);
moon.position.set(-4, 8, 6);
scene.add(moon);
const starLight = new THREE.PointLight(0xffd36b, 0, 9, 1.6);
scene.add(starLight);

// Soft radial glow texture used by all glow sprites / points.
function glowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.35)') {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.25, mid);
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const GLOW = glowTexture();
const SNOWTEX = glowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.8)');

function glowSprite(color, scale) {
  const m = new THREE.SpriteMaterial({ map: GLOW, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(scale);
  return s;
}

// ---------------------------------------------------------------- ground
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(14, 40),
  new THREE.MeshStandardMaterial({ color: 0xdfe8ff, roughness: 1, emissive: 0x1a2440, emissiveIntensity: 0.6 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = 0;
scene.add(ground);
// Low snow mounds around the tree.
for (let i = 0; i < 7; i++) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xe8efff, roughness: 1, flatShading: true, emissive: 0x141c33 })
  );
  const a = i / 7 * Math.PI * 2 + 0.4;
  const rr = 3.4 + hash(i, 4) * 3;
  m.position.set(Math.cos(a) * rr, 0, Math.sin(a) * rr - 1);
  m.scale.set(0.8 + hash(i, 5), 0.25 + hash(i, 6) * 0.35, 0.8 + hash(i, 7));
  scene.add(m);
}

// ---------------------------------------------------------------- tree
const TREE_BASE = 0.55;
const TIER_STEP = 0.86;
const TIERS = G.map((s, i) => ({ y: TREE_BASE + 0.35 + i * TIER_STEP, r: 2.05 - i * 0.29, h: 1.45 - i * 0.05 }));
const TREE_TOP = TIERS[5].y + TIERS[5].h * 0.62;

const tree = new THREE.Group();
scene.add(tree);
const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.9, 7), new THREE.MeshStandardMaterial({ color: 0x4a2c18, roughness: 1, flatShading: true }));
trunk.position.y = TREE_BASE + 0.1;
tree.add(trunk);

const tierMats = [];
TIERS.forEach((t, i) => {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(0.37 + i * 0.006, 0.55, 0.2 + i * 0.012),
    emissive: new THREE.Color(0x0c3a22), emissiveIntensity: 0.55, roughness: 0.85, flatShading: true,
  });
  tierMats.push(mat);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(t.r, t.h, 9, 1), mat);
  cone.position.y = t.y + t.h / 2 - 0.25;
  cone.rotation.y = i * 0.35;
  tree.add(cone);
  // Snow cap rim on each tier.
  const rim = new THREE.Mesh(new THREE.ConeGeometry(t.r * 0.55, t.h * 0.32, 9, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xf2f6ff, roughness: 1, flatShading: true, emissive: 0x1b2440, side: THREE.DoubleSide }));
  rim.position.y = cone.position.y + t.h * 0.34;
  rim.rotation.y = cone.rotation.y;
  tree.add(rim);
});
function radiusAt(y) {
  // Outer radius of the stacked cones at height y (approx: max over tiers).
  let r = 0;
  for (const t of TIERS) {
    const y0 = t.y - 0.25, y1 = y0 + t.h;
    if (y >= y0 && y <= y1) r = Math.max(r, t.r * (1 - (y - y0) / t.h));
  }
  return r;
}

// Fairy lights (twinkling points spiralling on the tree).
const FAIRY = 90;
const fairyPos = new Float32Array(FAIRY * 3);
const fairyCol = new Float32Array(FAIRY * 3);
const fairyBase = [];
const PALETTE = [new THREE.Color(0xffd36b), new THREE.Color(0xff6b6b), new THREE.Color(0x7ec8ff), new THREE.Color(0xfff4dc)];
for (let i = 0; i < FAIRY; i++) {
  const u = i / FAIRY;
  const y = TREE_BASE + 0.25 + u * (TREE_TOP - TREE_BASE - 0.5);
  const a = u * Math.PI * 2 * 5.5 + hash(i, 1) * 0.3;
  const r = radiusAt(y) + 0.04;
  fairyPos.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
  fairyBase.push(PALETTE[i % PALETTE.length]);
}
const fairyGeo = new THREE.BufferGeometry();
fairyGeo.setAttribute('position', new THREE.BufferAttribute(fairyPos, 3));
fairyGeo.setAttribute('color', new THREE.BufferAttribute(fairyCol, 3));
const fairy = new THREE.Points(fairyGeo, new THREE.PointsMaterial({
  size: 0.22, map: GLOW, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
}));
tree.add(fairy);

// Harmonic lights 1x..6x: bigger glowing bulbs spiralling up the tree.
const harmLights = [];
for (let k = 0; k < 6; k++) {
  const y = TREE_BASE + 0.55 + (k + 0.3) / 6 * (TREE_TOP - TREE_BASE - 0.9);
  const a = 0.6 + k * 2.2;
  const r = radiusAt(y) + 0.08;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff2c4 }));
  bulb.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
  const glow = glowSprite(0xffe7a0, 1.0);
  glow.position.copy(bulb.position);
  tree.add(bulb, glow);
  harmLights.push({ bulb, glow, v: 0 });
}

// ---------------------------------------------------------------- ornaments (one per string, fixed at the front)
function labelTexture(text, sub) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.font = '700 38px -apple-system, system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.fillText(text, 48, 34);
  g.font = '600 22px -apple-system, system-ui, sans-serif';
  g.fillStyle = 'rgba(200,215,255,0.75)';
  g.fillText(sub, 100, 38);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const ornGroup = new THREE.Group();
scene.add(ornGroup);
const ornaments = G.map((s, i) => {
  const t = TIERS[i];
  const side = i % 2 === 0 ? -1 : 1;
  const y0 = t.y + 0.08;
  const x = side * t.r * 0.52;
  const z = t.r * 0.62 + 0.25;
  const mat = new THREE.MeshStandardMaterial({ color: 0xb8c4dd, emissive: 0x000000, roughness: 0.25, metalness: 0.6, flatShading: true });
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.19, 1), mat);
  mesh.position.set(x, y0, z);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.07, 6), new THREE.MeshStandardMaterial({ color: 0xd9b45a, metalness: 0.8, roughness: 0.3 }));
  const glow = glowSprite(0xffffff, 1.2);
  // Gold "in tune" mark: a thin bar at the target height.
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.025, 0.025), new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0.35 }));
  bar.position.set(x, y0, z - 0.02);
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(s.name, s.label), transparent: true, depthWrite: false, opacity: 0.55 }));
  label.scale.set(0.7, 0.35, 1);
  label.position.set(x + side * 0.62, y0, z);
  ornGroup.add(mesh, cap, glow, bar, label);
  return { s, mesh, cap, glow, bar, label, mat, x, y0, z, side, cents: 0, active: 0, tuned: 0, col: new THREE.Color(0xb8c4dd) };
});

// ---------------------------------------------------------------- star + celebration particles
function starShape(ro, ri, n = 5) {
  const sh = new THREE.Shape();
  for (let i = 0; i <= n * 2; i++) {
    const r = i % 2 === 0 ? ro : ri;
    const a = Math.PI / 2 + i * Math.PI / n;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) sh.moveTo(x, y); else sh.lineTo(x, y);
  }
  return sh;
}
const starGeo = new THREE.ExtrudeGeometry(starShape(0.42, 0.18), { depth: 0.1, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 1 });
starGeo.center();
const starMat = new THREE.MeshStandardMaterial({ color: 0x8a7440, emissive: 0xffc64a, emissiveIntensity: 0.15, metalness: 0.7, roughness: 0.3, flatShading: true });
const star = new THREE.Mesh(starGeo, starMat);
const STAR_Y = TREE_TOP + 0.38;
star.position.y = STAR_Y;
scene.add(star);
starLight.position.set(0, STAR_Y, 0.6);
const starGlow = glowSprite(0xffd36b, 3.2);
starGlow.position.set(0, STAR_Y, 0.1);
const starHalo = glowSprite(0xfff4d0, 7.5);
starHalo.position.set(0, STAR_Y, 0);
scene.add(starGlow, starHalo);

const SPARK = 140;
const sparkPos = new Float32Array(SPARK * 3);
const sparkGeo = new THREE.BufferGeometry();
sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
const sparkMat = new THREE.PointsMaterial({ size: 0.16, map: GLOW, color: 0xffe3a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
scene.add(new THREE.Points(sparkGeo, sparkMat));

// ---------------------------------------------------------------- snow
const SNOW = REDUCED ? 260 : 650;
const snowPos = new Float32Array(SNOW * 3);
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({ size: 0.08, map: SNOWTEX, color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }));
scene.add(snow);
function updateSnow(t) {
  const H = 12;
  for (let i = 0; i < SNOW; i++) {
    const sp = (REDUCED ? 0.15 : 0.35) + hash(i, 2) * 0.5;
    const y = ((hash(i, 1) * H - t * sp) % H + H) % H - 1.5;
    const x = (hash(i, 3) - 0.5) * 18 + Math.sin(t * 0.6 + i) * 0.25;
    const z = (hash(i, 4) - 0.5) * 14 - 1;
    snowPos[i * 3] = x; snowPos[i * 3 + 1] = y; snowPos[i * 3 + 2] = z;
  }
  snowGeo.attributes.position.needsUpdate = true;
}

// ---------------------------------------------------------------- resize / touch rotation
let W = 0, H = 0;
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  // Keep the tree fully visible on narrow portrait screens.
  camera.fov = camera.aspect < 0.6 ? 50 : 44;
  camera.updateProjectionMatrix();
  sizeSpectrum();
}
window.addEventListener('resize', resize);

let spin = 0, spinVel = 0, dragX = null, camTilt = 0;
canvas.addEventListener('pointerdown', e => { dragX = e.clientX; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (dragX == null) return;
  const dx = e.clientX - dragX; dragX = e.clientX;
  spinVel = dx * 0.006; spin += spinVel;
});
const endDrag = () => { dragX = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

// ---------------------------------------------------------------- 2D spectrum (#spectrum, read by the jury)
const spec = $('spectrum');
const sctx = spec.getContext('2d');
let SW = 0, SH = 0, SDPR = 1;
function sizeSpectrum() {
  SDPR = Math.min(2, window.devicePixelRatio || 1);
  SW = spec.clientWidth; SH = spec.clientHeight;
  spec.width = Math.round(SW * SDPR); spec.height = Math.round(SH * SDPR);
}
const F_LO = 60, F_HI = 1000;
const STRING_COLS = ['#ff7b7b', '#ffb36b', '#ffe27a', '#8ef0a6', '#7ec8ff', '#c9a2ff'];
const centsCol = c => (Math.abs(c) <= R.IN_TUNE_CENTS ? '#ffd36b' : c < 0 ? '#5fb4ff' : '#ff5a5f');

function peakDb(sp, f0, f1) {
  const b0 = Math.max(0, Math.floor(f0 / sp.binHz)), b1 = Math.min(sp.db.length - 1, Math.ceil(f1 / sp.binHz));
  let m = -200;
  for (let b = b0; b <= b1; b++) if (sp.db[b] > m) m = sp.db[b];
  return m;
}

function drawSpectrum(f, st) {
  const c = sctx;
  c.setTransform(SDPR, 0, 0, SDPR, 0, 0);
  c.clearRect(0, 0, SW, SH);
  const sp = f.spectrum;
  const mainW = Math.round(SW * 0.66), gap = 8, zx = mainW + gap, zw = SW - zx;
  const top = 14, bot = SH - 4, hh = bot - top;
  const X = hz => Math.log(hz / F_LO) / Math.log(F_HI / F_LO) * mainW;

  // Target markers for all six strings.
  c.font = '600 10px -apple-system, system-ui, sans-serif';
  c.textAlign = 'center';
  G.forEach((s, i) => {
    const x = X(s.hz);
    const hot = st.activeStrings[i];
    c.strokeStyle = hot ? 'rgba(255,211,107,0.7)' : 'rgba(255,255,255,0.14)';
    c.lineWidth = 1;
    c.setLineDash([2, 3]);
    c.beginPath(); c.moveTo(x, top); c.lineTo(x, bot); c.stroke();
    c.setLineDash([]);
    c.fillStyle = hot ? '#ffd36b' : 'rgba(220,230,255,0.55)';
    c.fillText(s.name + s.label, x, 10);
  });

  // Spectrum curve (peak-preserving on the log axis).
  if (sp) {
    const grd = c.createLinearGradient(0, top, 0, bot);
    grd.addColorStop(0, 'rgba(255,240,200,0.55)');
    grd.addColorStop(1, 'rgba(110,170,255,0.05)');
    c.beginPath(); c.moveTo(0, bot);
    for (let px = 0; px <= mainW; px += 1.5) {
      const f0 = F_LO * Math.pow(F_HI / F_LO, px / mainW), f1 = F_LO * Math.pow(F_HI / F_LO, (px + 1.5) / mainW);
      const y = bot - R.norm(sp, peakDb(sp, f0, f1)) * hh;
      c.lineTo(px, y);
    }
    c.lineTo(mainW, bot); c.closePath();
    c.fillStyle = grd; c.fill();
    c.strokeStyle = 'rgba(235,242,255,0.85)'; c.lineWidth = 1.2; c.stroke();
  }

  // Harmonic cursor families.
  const fams = [];
  if (f.mode === 'single' || f.mode === 'beat') {
    if (f.harmonics && f.harmonics.length) fams.push({ hs: f.harmonics, col: st.tuned ? '#ffd36b' : '#ffffff' });
    if (f.mode === 'beat' && f.pair && f.pair[1]) fams.push({ hs: [1, 2, 3, 4, 5, 6].map(k => f.pair[1].hz * k), col: '#ff9ecb' });
  } else if (f.pitches) {
    f.pitches.forEach(p => fams.push({ hs: [1, 2, 3, 4, 5, 6].map(k => p.hz * k), col: STRING_COLS[p.string ? p.string.index : 0] }));
  }
  fams.forEach(fam => {
    fam.hs.forEach((h, k) => {
      if (h < F_LO || h > F_HI) return;
      const x = X(h);
      c.globalAlpha = k === 0 ? 0.95 : 0.55 - k * 0.05;
      c.strokeStyle = fam.col; c.lineWidth = k === 0 ? 1.6 : 1;
      c.beginPath(); c.moveTo(x, top + 2); c.lineTo(x, bot); c.stroke();
      c.fillStyle = fam.col;
      c.font = '600 8px -apple-system, system-ui, sans-serif';
      c.fillText((k + 1) + '×', x, bot - 2 - hh + 10);
    });
  });
  c.globalAlpha = 1;

  // Right panel: zoom band / envelope / per-string cents.
  c.fillStyle = 'rgba(255,255,255,0.04)';
  c.fillRect(zx, top - 10, zw, bot - top + 10);
  c.font = '600 9px -apple-system, system-ui, sans-serif';
  c.textAlign = 'left';
  c.fillStyle = 'rgba(220,230,255,0.55)';
  if (f.mode === 'beat' && f.envelope) {
    c.fillText('Verhokäyrä 0–5 Hz', zx + 4, top - 1);
    const env = f.envelope, n = Math.min(env.db.length, Math.floor(5 / env.binHz));
    let lo = Infinity, hi = -Infinity;
    for (let b = 0; b < n; b++) { lo = Math.min(lo, env.db[b]); hi = Math.max(hi, env.db[b]); }
    if (hi - lo < 10) hi = lo + 10;
    c.beginPath();
    for (let b = 0; b < n; b++) {
      const x = zx + b / (n - 1) * zw, y = bot - (env.db[b] - lo) / (hi - lo) * (hh - 6);
      if (b === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.strokeStyle = '#ff9ecb'; c.lineWidth = 1.4; c.stroke();
    if (f.beatHz) {
      const x = zx + Math.min(1, f.beatHz / 5) * zw;
      c.strokeStyle = '#ffd36b'; c.beginPath(); c.moveTo(x, top); c.lineTo(x, bot); c.stroke();
    }
  } else if ((f.mode === 'strum' || f.mode === 'chord') && f.pitches && f.pitches.length) {
    c.fillText('Sentit / kieli', zx + 4, top - 1);
    const mid = top + hh / 2;
    c.strokeStyle = 'rgba(255,211,107,0.5)'; c.beginPath(); c.moveTo(zx, mid); c.lineTo(zx + zw, mid); c.stroke();
    f.pitches.forEach((p, i) => {
      const x = zx + (i + 0.5) / f.pitches.length * zw;
      const y = mid - clamp(p.cents, -50, 50) / 50 * (hh / 2 - 6);
      c.fillStyle = centsCol(p.cents);
      c.beginPath(); c.arc(x, y, 4, 0, Math.PI * 2); c.fill();
    });
  } else if (st.string && sp) {
    // Zoom band +-50 cents around the current string: small detuning is clearly visible here.
    const s = st.string;
    c.fillText('Zoom ±50 c · ' + s.name + ' ' + s.label, zx + 4, top - 1);
    const cx = zx + zw / 2;
    const tw = 5 / 50 * zw / 2;
    c.fillStyle = 'rgba(255,211,107,0.14)';
    c.fillRect(cx - tw, top, tw * 2, hh);
    c.strokeStyle = 'rgba(255,211,107,0.8)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(cx, top); c.lineTo(cx, bot); c.stroke();
    c.beginPath();
    for (let px = 0; px <= zw; px += 1) {
      const cents = (px / zw - 0.5) * 100;
      const hz = s.hz * Math.pow(2, cents / 1200);
      const y = bot - R.norm(sp, R.dbAt(sp, hz)) * hh;
      if (px === 0) c.moveTo(zx + px, y); else c.lineTo(zx + px, y);
    }
    c.strokeStyle = 'rgba(235,242,255,0.9)'; c.lineWidth = 1.3; c.stroke();
    if (st.cents != null) {
      const x = cx + clamp(st.cents, -50, 50) / 50 * zw / 2;
      c.strokeStyle = centsCol(st.cents); c.lineWidth = 2;
      c.beginPath(); c.moveTo(x, top); c.lineTo(x, bot); c.stroke();
    }
  } else {
    c.fillText('Kuuntelen…', zx + 4, top - 1);
  }
}

// ---------------------------------------------------------------- HUD
const card = $('card');
const strumRow = $('strum-row');
const srCells = G.map(s => {
  const d = document.createElement('div');
  d.className = 'sr off';
  d.innerHTML = `<b>${s.name}</b><i>${s.label}</i><span>–</span>`;
  strumRow.appendChild(d);
  return { d, v: d.querySelector('span'), cls: 'sr off', txt: '–' };
});
const MODE_FI = { single: 'Yksi kieli', beat: 'Huojunta', strum: 'Rämpytys', chord: 'Sointu', silent: 'Kuuntelen…' };
const fmtC = c => (c > 0 ? '+' : c < 0 ? '−' : '±') + Math.abs(Math.round(c));
function setText(el, v) { if (el.textContent !== v) el.textContent = v; }
function setClass(el, k, on) { if (el.classList.contains(k) !== on) el.classList.toggle(k, on); }

// ---------------------------------------------------------------- state + frame handling
const st = {
  frame: null, cents: null, string: null, tuned: false, tunedHold: 0, starGlow: 0,
  stringCents: new Array(6).fill(null), activeStrings: new Array(6).fill(false), chordGlow: 0,
  beatHz: 0, level: 0, harmV: new Array(6).fill(0), burstT: -10,
};
R.subscribe(f => { st.frame = f; });

let last = performance.now();
const t0 = performance.now();
const tmpCol = new THREE.Color();
const C_FLAT = new THREE.Color(0x5fb4ff), C_GOLD = new THREE.Color(0xffd36b), C_SHARP = new THREE.Color(0xff5a5f), C_IDLE = new THREE.Color(0xb8c4dd);
function colourForCents(c, out) {
  const a = clamp(Math.abs(c) / 25, 0, 1);
  return out.copy(C_GOLD).lerp(c < 0 ? C_FLAT : C_SHARP, a);
}

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const t = (now - t0) / 1000;
  const f = st.frame;
  const k = 1 - Math.exp(-dt / 0.12);     // light smoothing (~0.12 s)

  // ---- interpret frame
  const active = st.activeStrings.fill(false);
  const target = new Array(6).fill(null);
  let mode = 'silent';
  if (f) {
    mode = f.mode;
    R.fillJuryFields(f);
    st.level = lerp(st.level, f.level || 0, k);
    if ((mode === 'single' || mode === 'beat') && f.string && f.cents != null) {
      if (!st.string || st.string.index !== f.string.index) { st.string = f.string; st.cents = f.cents; }
      st.cents = lerp(st.cents ?? f.cents, f.cents, k);
      target[f.string.index] = st.cents;
      active[f.string.index] = true;
    } else if ((mode === 'strum' || mode === 'chord') && f.pitches) {
      for (const p of f.pitches) {
        if (!p.string) continue;
        const i = p.string.index;
        active[i] = true;
        if (target[i] == null || Math.abs(p.cents) < Math.abs(target[i])) target[i] = p.cents;
      }
    }
    if (mode === 'silent') st.string = null;
  }
  for (let i = 0; i < 6; i++) {
    if (target[i] == null) { st.stringCents[i] = null; continue; }
    st.stringCents[i] = st.stringCents[i] == null ? target[i] : lerp(st.stringCents[i], target[i], k);
  }

  // In tune (display): smoothed cents within the window; for strum all heard strings must be in tune.
  let tunedNow = false;
  if (mode === 'single' && st.cents != null) tunedNow = Math.abs(st.cents) <= R.IN_TUNE_CENTS && !!f.inTune;
  else if (mode === 'beat') tunedNow = !!(f && f.inTune);
  else if (mode === 'strum') tunedNow = active.filter(Boolean).length >= 4 && st.stringCents.every((c, i) => !active[i] || Math.abs(c) <= R.IN_TUNE_CENTS);
  if (mode !== st.lastMode) { st.tunedHold = 0; st.lastMode = mode; }
  st.tunedHold = tunedNow ? Math.min(1, st.tunedHold + dt * 4) : Math.max(0, st.tunedHold - dt * 2.5);
  const wasTuned = st.tuned;
  st.tuned = st.tunedHold > 0.5;
  if (st.tuned && !wasTuned) st.burstT = t;

  // ---- HUD
  setText($('mode-line'), MODE_FI[mode] || '');
  const multi = mode === 'strum' || mode === 'chord';
  setClass(card, 'multi', multi);
  if (multi) {
    G.forEach((s, i) => {
      const c = st.stringCents[i], cell = srCells[i];
      const cls = c == null ? 'sr off' : Math.abs(c) <= R.IN_TUNE_CENTS ? 'sr ok' : c < 0 ? 'sr fl' : 'sr sh';
      const txt = c == null ? '–' : fmtC(c);
      if (cell.cls !== cls) { cell.d.className = cls; cell.cls = cls; }
      if (cell.txt !== txt) { cell.v.textContent = txt; cell.txt = txt; }
    });
  } else if (st.string && st.cents != null && mode !== 'silent') {
    setText($('hero-name'), st.string.name);
    setText($('hero-num'), 'kieli ' + st.string.label);
    setText($('cents-big'), fmtC(st.cents));
    setText($('cents-sub'), st.tuned ? 'Vireessä ✓' : st.cents < 0 ? 'matala – kiristä' : 'korkea – löysää');
  } else {
    setText($('hero-name'), '–');
    setText($('hero-num'), 'kieli –');
    setText($('cents-big'), '–');
    setText($('cents-sub'), 'Soita kieltä');
  }
  setClass(card, 'held', !!(f && f.held));
  setClass(card, 'tuned', st.tuned && !multi);
  setClass(card, 'flat', !st.tuned && !multi && st.cents != null && st.cents < 0 && mode !== 'silent');
  setClass(card, 'sharp', !st.tuned && !multi && st.cents != null && st.cents > 0 && mode !== 'silent');

  const chordOn = mode === 'chord' && f && f.chord;
  setClass($('chord-label'), 'on', !!chordOn);
  if (chordOn) {
    setText($('chord-name'), f.chord.name);
    const strs = G.filter((s, i) => active[i]).map(s => s.label + ' ' + s.name).join(' · ');
    setText($('chord-notes'), (f.chord.notes || []).length + ' säveltä · kielet ' + strs);
  }
  const beatOn = mode === 'beat';
  setClass($('beat-label'), 'on', beatOn);
  if (beatOn && f) {
    st.beatHz = f.beatHz || 0;
    setText($('beat-big'), f.beatHz != null ? f.beatHz.toFixed(1) : '–');
    const pr = f.pair ? f.pair.map(p => p.label + ' ' + p.hz.toFixed(1) + ' Hz').join('  ·  ') : 'Huojunta';
    setText($('beat-sub'), st.tuned ? 'Ei huojuntaa – vireessä ✓' : pr);
  }
  if (f) drawSpectrum(f, { activeStrings: active, string: st.string, cents: st.cents, tuned: st.tuned });

  // ---- 3D
  if (!REDUCED) spin += dt * 0.18;
  spinVel *= 0.9;
  tree.rotation.y = spin;
  let pulse = 1;
  if (mode === 'beat' && st.beatHz > 0.05) pulse = 1 + 0.035 * Math.cos(2 * Math.PI * st.beatHz * t) * (REDUCED ? 0.4 : 1);
  tree.scale.set(pulse, 1 + (pulse - 1) * 0.5, pulse);
  const beatGlow = mode === 'beat' ? 0.5 + 0.5 * Math.cos(2 * Math.PI * st.beatHz * t) : 0;
  tierMats.forEach((m, i) => { m.emissiveIntensity = 0.5 + beatGlow * 0.5 + (active[i] ? 0.25 : 0); });

  // Ornaments.
  ornaments.forEach((o, i) => {
    const c = st.stringCents[i];
    const on = active[i] && c != null;
    o.active = lerp(o.active, on ? 1 : 0, k);
    const tuned = on && Math.abs(c) <= R.IN_TUNE_CENTS;
    o.tuned = lerp(o.tuned, tuned ? 1 : 0, k);
    const off = on ? clamp(c / 50, -1, 1) * 0.42 : 0;
    o.cents = lerp(o.cents, off, k);
    const y = o.y0 + o.cents + Math.sin(t * 1.3 + i) * 0.015;
    o.mesh.position.y = y;
    o.cap.position.set(o.x, y + 0.2, o.z);
    o.glow.position.set(o.x, y, o.z + 0.05);
    if (on) colourForCents(c, tmpCol); else tmpCol.copy(C_IDLE);
    if (mode === 'chord' && on) tmpCol.copy(C_GOLD);
    o.col.lerp(tmpCol, k);
    o.mat.color.copy(o.col);
    o.mat.emissive.copy(o.col).multiplyScalar(o.active * 0.9);
    o.glow.material.color.copy(o.col);
    o.glow.material.opacity = o.active * (0.55 + 0.35 * o.tuned + 0.1 * Math.sin(t * 4));
    o.glow.scale.setScalar(0.9 + o.active * 0.5 + o.tuned * 0.4);
    o.mesh.rotation.y = t * 0.6 + i;
    o.bar.material.opacity = 0.18 + o.active * 0.6;
    o.label.material.opacity = 0.35 + o.active * 0.6;
    o.label.position.y = o.y0;
  });

  // Harmonic lights: brightness = spectrum dB at k x f0.
  const hs = f && f.harmonics && f.harmonics.length ? f.harmonics
    : f && f.pitches && f.pitches.length ? [1, 2, 3, 4, 5, 6].map(m => f.pitches[0].hz * m) : null;
  harmLights.forEach((h, j) => {
    let v = 0;
    if (hs && f.spectrum && hs[j]) v = R.norm(f.spectrum, R.dbAt(f.spectrum, hs[j]));
    h.v = lerp(h.v, v, k);
    h.glow.material.opacity = 0.15 + h.v * 0.95;
    h.glow.scale.setScalar(0.45 + h.v * 1.3);
    h.bulb.material.color.setRGB(0.5 + h.v * 0.5, 0.45 + h.v * 0.5, 0.3 + h.v * 0.4);
    if (st.tuned) h.glow.material.color.copy(C_GOLD); else h.glow.material.color.setHex(0xffe7a0);
  });

  // Fairy lights twinkle (deterministic).
  for (let i = 0; i < FAIRY; i++) {
    const tw = REDUCED ? 0.7 : 0.45 + 0.55 * Math.max(0, Math.sin(t * (1.2 + hash(i, 9) * 2) + i * 2.1));
    const b = tw * (0.6 + st.level * 0.5);
    const col = fairyBase[i];
    fairyCol[i * 3] = col.r * b; fairyCol[i * 3 + 1] = col.g * b; fairyCol[i * 3 + 2] = col.b * b;
  }
  fairyGeo.attributes.color.needsUpdate = true;

  // Star.
  st.starGlow = lerp(st.starGlow, st.tuned ? 1 : mode === 'chord' ? 0.35 : 0.05, 1 - Math.exp(-dt / 0.25));
  const sg = st.starGlow;
  starMat.emissiveIntensity = 0.15 + sg * 2.2;
  starMat.color.setRGB(0.55 + sg * 0.45, 0.45 + sg * 0.4, 0.25 + sg * 0.2);
  star.rotation.y = REDUCED ? 0 : Math.sin(t * 0.7) * 0.5;
  starGlow.material.opacity = 0.15 + sg * 0.9;
  starGlow.scale.setScalar(2.2 + sg * 1.6 + (REDUCED ? 0 : Math.sin(t * 3) * 0.15 * sg));
  starHalo.material.opacity = sg * 0.35;
  starLight.intensity = sg * 14;

  // Celebration sparks: burst from the star, gently falling.
  const age = t - st.burstT;
  const sparkOn = !REDUCED && st.tuned;
  sparkMat.opacity = lerp(sparkMat.opacity, sparkOn ? 0.95 : 0, 1 - Math.exp(-dt / 0.3));
  if (sparkMat.opacity > 0.01) {
    for (let i = 0; i < SPARK; i++) {
      const life = 2.2 + hash(i, 11) * 1.2;
      const a = ((age + hash(i, 12) * life) % life);
      const th = hash(i, 13) * Math.PI * 2, ph = hash(i, 14) * Math.PI;
      const v = 1.2 + hash(i, 15) * 1.6;
      sparkPos[i * 3] = Math.cos(th) * Math.sin(ph) * v * a;
      sparkPos[i * 3 + 1] = STAR_Y + Math.cos(ph) * v * a * 0.7 - 0.9 * a * a;
      sparkPos[i * 3 + 2] = Math.sin(th) * Math.sin(ph) * v * a * 0.6 + 0.3;
    }
    sparkGeo.attributes.position.needsUpdate = true;
  }

  updateSnow(t);

  // Camera: slow breathing drift.
  camTilt = lerp(camTilt, REDUCED ? 0 : Math.sin(t * 0.15) * 0.25, 0.02);
  camera.position.set(Math.sin(camTilt) * CAM_DIST, 3.6, Math.cos(camTilt) * CAM_DIST);
  camera.lookAt(0, LOOK_Y, 0);
  ornGroup.rotation.y = camTilt;   // ornaments always face the camera

  renderer.render(scene, camera);
}

// ---------------------------------------------------------------- start
async function go(demo) {
  $('start').classList.add('gone');
  try {
    const src = demo ? await R.startDemo() : await R.start();
    setText($('src-pill'), src === 'mic' ? 'Mikrofoni' : 'Demo');
  } catch (e) {
    const src = await R.startDemo();
    setText($('src-pill'), src === 'demo' ? 'Demo (ei mikrofonia)' : 'Mikrofoni');
  }
}
$('start-btn').addEventListener('click', () => go(false));
$('demo-btn').addEventListener('click', () => go(true));

resize();
requestAnimationFrame(tick);
