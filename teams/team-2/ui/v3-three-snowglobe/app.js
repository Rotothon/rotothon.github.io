// v3-three-snowglobe: the spectrum as a 3D snowy mountain waterfall inside a glass snow globe.
// x = frequency (log 60-1000 Hz), z = time (newest row at the front, rows scroll away), y = dB.
// Harmonic cursors are light pillars on the terrain; the six target strings are lanterns at the front edge.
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
scene.fog = new THREE.Fog(0x0a1530, 9, 22);
const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 100);
scene.add(new THREE.HemisphereLight(0xb8d0ff, 0x101830, 1.0));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
keyLight.position.set(-3, 6, 5);
scene.add(keyLight);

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
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  s.scale.setScalar(scale);
  return s;
}

// ---------------------------------------------------------------- snow globe (glass + stand)
const GLOBE_R = 2.9, GLOBE_Y = 1.2;
const FLOOR_R = Math.sqrt(GLOBE_R * GLOBE_R - GLOBE_Y * GLOBE_Y);
const thetaCut = Math.acos(-GLOBE_Y / GLOBE_R);
const glassGeo = new THREE.SphereGeometry(GLOBE_R, 40, 24, 0, Math.PI * 2, 0, thetaCut);
const glassBack = new THREE.Mesh(glassGeo, new THREE.MeshPhongMaterial({
  color: 0x6f9be0, transparent: true, opacity: 0.07, side: THREE.BackSide, depthWrite: false, shininess: 60,
}));
const glassFront = new THREE.Mesh(glassGeo, new THREE.MeshPhongMaterial({
  color: 0xa8c8ff, specular: 0xffffff, shininess: 140, transparent: true, opacity: 0.1, depthWrite: false,
}));
glassBack.position.y = glassFront.position.y = GLOBE_Y;
glassFront.renderOrder = 10;
scene.add(glassBack, glassFront);
// Highlight streak on the glass.
const streak = glowSprite(0xffffff, 1);
streak.scale.set(0.5, 1.6, 1);
streak.position.set(-1.7, 2.8, 1.9);
streak.material.opacity = 0.18;
scene.add(streak);

const stand = new THREE.Mesh(new THREE.CylinderGeometry(FLOOR_R + 0.05, FLOOR_R + 0.35, 0.8, 40, 1),
  new THREE.MeshStandardMaterial({ color: 0x5a1420, roughness: 0.55, metalness: 0.25 }));
stand.position.y = -0.4;
const rim = new THREE.Mesh(new THREE.TorusGeometry(FLOOR_R + 0.06, 0.05, 6, 48),
  new THREE.MeshStandardMaterial({ color: 0xd9b45a, metalness: 0.9, roughness: 0.3, emissive: 0x3a2a08 }));
rim.rotation.x = Math.PI / 2;
const rim2 = rim.clone();
rim2.scale.setScalar((FLOOR_R + 0.36) / (FLOOR_R + 0.06));
rim2.position.y = -0.78;
scene.add(stand, rim, rim2);
const floor = new THREE.Mesh(new THREE.CircleGeometry(FLOOR_R, 48), new THREE.MeshBasicMaterial({ color: 0x0c1838 }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.005;
scene.add(floor);

// ---------------------------------------------------------------- waterfall terrain
const F_LO = 60, F_HI = 1000;
const NX = 112, NZ = 60;
const TW = 3.7, TD = 3.5, HS = 1.25;
const DZ = TD / (NZ - 1);
const ROW_PERIOD = 1 / 30;           // a new time row 30 times per second (~2 s of history)
const xOf = hz => (Math.log(hz / F_LO) / Math.log(F_HI / F_LO) - 0.5) * TW;
const colHz = new Float32Array(NX + 1);
for (let c = 0; c <= NX; c++) colHz[c] = F_LO * Math.pow(F_HI / F_LO, (c - 0.5) / (NX - 1));

const hist = new Float32Array(NX * NZ);   // ring buffer of rows, values 0..1
let head = 0;
const tPos = new Float32Array(NX * NZ * 3);
const tCol = new Float32Array(NX * NZ * 3);
for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
  const v = (j * NX + i) * 3;
  tPos[v] = (i / (NX - 1) - 0.5) * TW;
  tPos[v + 1] = 0;
  tPos[v + 2] = TD / 2 - j * DZ;
}
const idx = [];
for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) {
  const a = j * NX + i, b = a + 1, c = a + NX, d = c + 1;
  idx.push(a, c, b, b, c, d);
}
const terrGeo = new THREE.BufferGeometry();
terrGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
terrGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3));
terrGeo.setIndex(idx);
const terrain = new THREE.Mesh(terrGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
scene.add(terrain);
// Faint ridge lines on top of the terrain for a crisp "contour" look.
const ridges = new THREE.Mesh(terrGeo, new THREE.MeshBasicMaterial({ color: 0x9cc4ff, wireframe: true, transparent: true, opacity: 0.06, depthWrite: false }));
scene.add(ridges);

// Height colour ramp: deep night blue -> ice blue -> white snow peaks.
const RAMP = [[0.02, 0.05, 0.16], [0.08, 0.2, 0.5], [0.35, 0.6, 0.95], [0.85, 0.93, 1.0], [1, 1, 1]];
function ramp(h, out, o) {
  const x = clamp(h, 0, 1) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x)), f = x - i;
  out[o] = lerp(RAMP[i][0], RAMP[i + 1][0], f);
  out[o + 1] = lerp(RAMP[i][1], RAMP[i + 1][1], f);
  out[o + 2] = lerp(RAMP[i][2], RAMP[i + 1][2], f);
}

function pushRow(sp) {
  head = (head + 1) % NZ;
  const prev = ((head - 1 + NZ) % NZ) * NX, row = head * NX;
  for (let c = 0; c < NX; c++) {
    let v = 0;
    if (sp) {
      const b0 = Math.max(0, Math.floor(colHz[c] / sp.binHz)), b1 = Math.min(sp.db.length - 1, Math.ceil(colHz[c + 1] / sp.binHz));
      let m = -200;
      for (let b = b0; b <= b1; b++) if (sp.db[b] > m) m = sp.db[b];
      v = R.norm(sp, m);
      v = v * v * (3 - 2 * v);              // soften the noise floor, sharpen peaks
    }
    hist[row + c] = lerp(hist[prev + c], v, 0.75);
  }
}

function updateTerrain() {
  for (let j = 0; j < NZ; j++) {
    const src = ((head - j + NZ) % NZ) * NX;
    const fade = 1 - j / NZ * 0.35;
    for (let i = 0; i < NX; i++) {
      const h = hist[src + i];
      const v = (j * NX + i) * 3;
      tPos[v + 1] = h * HS * fade;
      // Fake lighting from the slope along x (cheap, no normals needed).
      const hl = i > 0 ? hist[src + i - 1] : h;
      const shade = clamp(0.85 + (h - hl) * 3.5, 0.55, 1.25);
      ramp(h * 1.05, tCol, v);
      tCol[v] *= shade; tCol[v + 1] *= shade; tCol[v + 2] *= shade;
    }
  }
  terrGeo.attributes.position.needsUpdate = true;
  terrGeo.attributes.color.needsUpdate = true;
}
const frontHeight = hz => {
  const c = clamp(Math.round((Math.log(hz / F_LO) / Math.log(F_HI / F_LO)) * (NX - 1)), 0, NX - 1);
  return hist[head * NX + c] * HS;
};

// ---------------------------------------------------------------- light pillars (harmonic cursors)
const PILLAR_H = 2.5;
const pillarGeo = new THREE.CylinderGeometry(0.014, 0.022, 1, 6, 1, true);
pillarGeo.translate(0, 0.5, 0);
const pillars = [];
for (let n = 0; n < 24; n++) {
  const m = new THREE.Mesh(pillarGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  const halo = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 1, 8, 1, true).translate(0, 0.5, 0),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  const foot = glowSprite(0xffffff, 0.45);
  scene.add(m, halo, foot);
  pillars.push({ m, halo, foot, x: 0, o: 0, col: new THREE.Color(0xffffff), h: 1 });
}

// ---------------------------------------------------------------- lanterns (target strings at the front edge)
function labelTexture(text, sub) {
  const c = document.createElement('canvas');
  c.width = 96; c.height = 64;
  const g = c.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '800 36px -apple-system, system-ui, sans-serif';
  g.fillStyle = '#fff';
  g.fillText(text, 48, 26);
  g.font = '600 18px -apple-system, system-ui, sans-serif';
  g.fillStyle = 'rgba(200,215,255,0.8)';
  g.fillText(sub, 48, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const LANT_Z = TD / 2 + 0.12;
const lanterns = G.map((s, i) => {
  const x = xOf(s.hz);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.12, 6),
    new THREE.MeshStandardMaterial({ color: 0x223355, emissive: 0xffc860, emissiveIntensity: 0.2, roughness: 0.4 }));
  body.position.set(x, 0.07, LANT_Z);
  const glow = glowSprite(0xffd36b, 0.5);
  glow.position.set(x, 0.09, LANT_Z + 0.02);
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(s.name, s.label), transparent: true, depthWrite: false, opacity: 0.6 }));
  label.scale.set(0.3, 0.2, 1);
  label.position.set(x, -0.2, LANT_Z + 0.25);
  scene.add(body, glow, label);
  return { s, body, glow, label, on: 0, col: new THREE.Color(0xffd36b) };
});

// ---------------------------------------------------------------- snow inside the globe
const SNOW = REDUCED ? 220 : 520;
const snowPos = new Float32Array(SNOW * 3);
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snowMat = new THREE.PointsMaterial({ size: 0.055, map: SNOWTEX, color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
scene.add(new THREE.Points(snowGeo, snowMat));
let swirl = 0;
function updateSnow(t, swirlSpeed, dt) {
  swirl += swirlSpeed * dt;
  const top = GLOBE_Y + GLOBE_R - 0.15;
  for (let i = 0; i < SNOW; i++) {
    const sp = (REDUCED ? 0.06 : 0.14) + hash(i, 2) * 0.22;
    const lift = swirlSpeed > 0.3 ? Math.sin(swirl * 0.7 + i) * 0.4 : 0;
    const y = ((hash(i, 1) * top - t * sp) % top + top) % top + lift * 0.3;
    const dy = y - GLOBE_Y;
    const maxR = Math.sqrt(Math.max(0, GLOBE_R * GLOBE_R - dy * dy)) - 0.12;
    const rr = Math.sqrt(hash(i, 3)) * maxR;
    const th = hash(i, 4) * Math.PI * 2 + swirl * (0.6 + 0.8 * (1 - rr / GLOBE_R)) + Math.sin(t * 0.5 + i) * 0.05;
    snowPos[i * 3] = Math.cos(th) * rr;
    snowPos[i * 3 + 1] = Math.max(0.02, y);
    snowPos[i * 3 + 2] = Math.sin(th) * rr;
  }
  snowGeo.attributes.position.needsUpdate = true;
}

// ---------------------------------------------------------------- resize / touch tilt
let W = 0, H = 0, camDist = 12;
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camDist = Math.max((GLOBE_R + 0.35) / (tv * camera.aspect), (GLOBE_R + 0.3) / tv * 1.25);
  sizeSpectrum();
}
window.addEventListener('resize', resize);

let yaw = 0, pitch = 0.42, yawT = 0, pitchT = 0.42, drag = null;
canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (!drag) return;
  yawT = clamp(yawT - (e.clientX - drag.x) * 0.005, -0.8, 0.8);
  pitchT = clamp(pitchT + (e.clientY - drag.y) * 0.004, 0.12, 1.0);
  drag = { x: e.clientX, y: e.clientY };
});
const endDrag = () => { drag = null; };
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
const hero = $('hero');
const strumRow = $('strum-row');
const srCells = G.map(s => {
  const d = document.createElement('div');
  d.className = 'sr off';
  d.innerHTML = `<b>${s.name}</b><i>${s.label}</i><span>–</span>`;
  strumRow.appendChild(d);
  return { d, v: d.querySelector('span'), cls: 'sr off', txt: '–' };
});
const chordCells = G.map(s => {
  const d = document.createElement('div');
  d.innerHTML = `${s.name}<i>${s.label}</i>`;
  $('chord-strings').appendChild(d);
  return d;
});
const MODE_FI = { single: 'Yksi kieli', beat: 'Huojunta', strum: 'Rämpytys', chord: 'Sointu', silent: 'Kuuntelen…' };
const fmtC = c => (c > 0 ? '+' : c < 0 ? '−' : '±') + Math.abs(Math.round(c));
function setText(el, v) { if (el.textContent !== v) el.textContent = v; }
function setClass(el, k, on) { if (el.classList.contains(k) !== on) el.classList.toggle(k, on); }
const tick$ = $('meter-tick');

// ---------------------------------------------------------------- state + frame loop
const st = {
  frame: null, cents: null, string: null, tuned: false, tunedHold: 0, gold: 0,
  stringCents: new Array(6).fill(null), rowAcc: 0, swirl: 0.08,
};
R.subscribe(f => { st.frame = f; });

const C_FLAT = new THREE.Color(0x5fb4ff), C_GOLD = new THREE.Color(0xffd36b), C_SHARP = new THREE.Color(0xff5a5f), C_WHITE = new THREE.Color(0xeaf2ff);
const tmp = new THREE.Color();
function colourForCents(c, out) {
  return out.copy(C_GOLD).lerp(c < 0 ? C_FLAT : C_SHARP, clamp(Math.abs(c) / 25, 0, 1));
}

let last = performance.now();
const t0 = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const t = (now - t0) / 1000;
  const f = st.frame;
  const k = 1 - Math.exp(-dt / 0.12);

  let mode = 'silent';
  const active = new Array(6).fill(false), target = new Array(6).fill(null);
  if (f) {
    mode = f.mode;
    R.fillJuryFields(f);
    if ((mode === 'single' || mode === 'beat') && f.string && f.cents != null) {
      if (!st.string || st.string.index !== f.string.index) { st.string = f.string; st.cents = f.cents; }
      st.cents = lerp(st.cents ?? f.cents, f.cents, k);
      active[f.string.index] = true;
      target[f.string.index] = st.cents;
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
    st.stringCents[i] = target[i] == null ? null : st.stringCents[i] == null ? target[i] : lerp(st.stringCents[i], target[i], k);
  }

  let tunedNow = false;
  if (mode === 'single' && st.cents != null) tunedNow = Math.abs(st.cents) <= R.IN_TUNE_CENTS && !!f.inTune;
  else if (mode === 'beat') tunedNow = !!(f && f.inTune);
  else if (mode === 'strum') tunedNow = active.filter(Boolean).length >= 4 && st.stringCents.every((c, i) => !active[i] || Math.abs(c) <= R.IN_TUNE_CENTS);
  if (mode !== st.lastMode) { st.tunedHold = 0; st.lastMode = mode; }
  st.tunedHold = tunedNow ? Math.min(1, st.tunedHold + dt * 4) : Math.max(0, st.tunedHold - dt * 2.5);
  st.tuned = st.tunedHold > 0.5;

  // ---- HUD
  setText($('mode-line'), MODE_FI[mode] || '');
  const multi = mode === 'strum' || mode === 'chord';
  setClass(hero, 'multi', multi);
  const showSingle = !multi && mode !== 'silent' && st.string && st.cents != null;
  if (showSingle) {
    setText($('hero-name'), st.string.name);
    setText($('hero-num'), 'kieli ' + st.string.label);
    setText($('cents-big'), fmtC(st.cents));
    setText($('cents-sub'), st.tuned ? 'Vireessä ✓' : st.cents < 0 ? 'matala – kiristä' : 'korkea – löysää');
    tick$.style.left = (50 + clamp(st.cents, -50, 50)) + '%';
    tick$.style.opacity = '1';
    tick$.style.background = st.tuned ? '#ffd36b' : st.cents < 0 ? '#5fb4ff' : '#ff5a5f';
  } else if (multi) {
    setText($('hero-name'), mode === 'chord' && f.chord ? f.chord.name : '♪');
    setText($('hero-num'), mode === 'chord' ? 'sointu' : 'kaikki kielet');
    setText($('cents-big'), '');
    setText($('cents-sub'), '');
    tick$.style.opacity = '0';
  } else {
    setText($('hero-name'), '–');
    setText($('hero-num'), 'kieli –');
    setText($('cents-big'), '–');
    setText($('cents-sub'), 'Soita kieltä');
    tick$.style.opacity = '0';
  }
  setClass(hero, 'held', !!(f && f.held));
  setClass(hero, 'tuned', !!showSingle && st.tuned);
  setClass(hero, 'flat', !!showSingle && !st.tuned && st.cents < 0);
  setClass(hero, 'sharp', !!showSingle && !st.tuned && st.cents > 0);

  setClass($('panel-beat'), 'on', mode === 'beat');
  if (mode === 'beat' && f) {
    setText($('beat-big'), f.beatHz != null ? f.beatHz.toFixed(1) : '–');
    const pr = f.pair ? f.pair.map(p => p.label + ' ' + p.hz.toFixed(1) + ' Hz').join('  ·  ') : '';
    setText($('beat-sub'), st.tuned ? 'Ei huojuntaa – vireessä ✓' : 'Huojunta · ' + pr);
  }
  setClass($('panel-strum'), 'on', mode === 'strum');
  if (mode === 'strum') {
    G.forEach((s, i) => {
      const c = st.stringCents[i], cell = srCells[i];
      const cls = c == null ? 'sr off' : Math.abs(c) <= R.IN_TUNE_CENTS ? 'sr ok' : c < 0 ? 'sr fl' : 'sr sh';
      const txt = c == null ? '–' : fmtC(c);
      if (cell.cls !== cls) { cell.d.className = cls; cell.cls = cls; }
      if (cell.txt !== txt) { cell.v.textContent = txt; cell.txt = txt; }
    });
  }
  const chordOn = mode === 'chord' && f && f.chord;
  setClass($('panel-chord'), 'on', !!chordOn);
  if (chordOn) {
    setText($('chord-name'), f.chord.name);
    chordCells.forEach((d, i) => setClass(d, 'in', active[i]));
  }
  if (f) drawSpectrum(f, { activeStrings: active, string: st.string, cents: st.cents, tuned: st.tuned });

  // ---- terrain rows
  st.rowAcc += dt;
  while (st.rowAcc >= ROW_PERIOD) { st.rowAcc -= ROW_PERIOD; pushRow(f && mode !== 'silent' ? f.spectrum : (f ? f.spectrum : null)); }
  updateTerrain();
  const scroll = (st.rowAcc / ROW_PERIOD) * DZ;
  terrain.position.z = ridges.position.z = -scroll;

  // ---- pillars
  st.gold = lerp(st.gold, st.tuned ? 1 : 0, 1 - Math.exp(-dt / 0.25));
  const fams = [];
  if ((mode === 'single' || mode === 'beat') && f && f.harmonics) {
    fams.push({ hs: f.harmonics.slice(0, 6), col: tmp.copy(C_WHITE).lerp(C_GOLD, st.gold).getHex() });
    if (mode === 'beat' && f.pair && f.pair[1]) fams.push({ hs: [1, 2, 3].map(m => f.pair[1].hz * m), col: 0xff9ecb });
  } else if (multi && f && f.pitches) {
    f.pitches.forEach(p => fams.push({ hs: [1, 2, 3].map(m => p.hz * m), col: new THREE.Color(STRING_COLS[p.string ? p.string.index : 0]).getHex() }));
  }
  let n = 0;
  for (const fam of fams) {
    fam.hs.forEach((h, j) => {
      if (n >= pillars.length || h < F_LO || h > F_HI) return;
      const p = pillars[n++];
      const x = xOf(h);
      p.x = p.o < 0.05 ? x : lerp(p.x, x, k * 2);
      p.o = lerp(p.o, 1 / (1 + j * 0.35), k);
      p.col.set(fam.col);
      p.h = PILLAR_H * (j === 0 ? 1 : 0.8);
    });
  }
  for (let i = 0; i < pillars.length; i++) {
    const p = pillars[i];
    if (i >= n) p.o = lerp(p.o, 0, k);
    const vis = p.o > 0.01;
    p.m.visible = p.halo.visible = p.foot.visible = vis;
    if (!vis) continue;
    const base = frontHeight(F_LO * Math.pow(F_HI / F_LO, p.x / TW + 0.5));
    const flick = REDUCED ? 1 : 0.9 + 0.1 * Math.sin(t * 9 + i * 1.7);
    const zp = TD / 2 - 0.25;
    p.m.position.set(p.x, base, zp);
    p.halo.position.copy(p.m.position);
    p.m.scale.y = p.halo.scale.y = p.h;
    p.m.material.color.copy(p.col);
    p.halo.material.color.copy(p.col);
    p.m.material.opacity = p.o * 0.9 * flick;
    p.halo.material.opacity = p.o * (0.12 + 0.18 * st.gold) * flick;
    p.foot.position.set(p.x, base + 0.02, zp);
    p.foot.material.color.copy(p.col);
    p.foot.material.opacity = p.o * 0.8;
    p.foot.scale.setScalar(0.35 + st.gold * 0.3);
  }

  // ---- lanterns
  lanterns.forEach((l, i) => {
    const c = st.stringCents[i];
    const on = active[i] && c != null;
    l.on = lerp(l.on, on ? 1 : 0, k);
    if (on) colourForCents(c, tmp); else tmp.set(0xffd36b);
    if (mode === 'chord' && on) tmp.copy(C_GOLD);
    l.col.lerp(tmp, k);
    l.body.material.emissive.copy(l.col);
    l.body.material.emissiveIntensity = 0.25 + l.on * 1.4;
    l.glow.material.color.copy(l.col);
    l.glow.material.opacity = 0.25 + l.on * 0.75 + (REDUCED ? 0 : Math.sin(t * 2.3 + i) * 0.05);
    l.glow.scale.setScalar(0.4 + l.on * 0.45);
    l.label.material.opacity = 0.45 + l.on * 0.55;
  });

  // ---- snow swirl (celebration)
  st.swirl = lerp(st.swirl, st.tuned && !REDUCED ? 1.6 : 0.06, 1 - Math.exp(-dt / 0.6));
  updateSnow(t, st.swirl, dt);
  snowMat.color.copy(C_WHITE).lerp(C_GOLD, st.gold * 0.35);
  glassFront.material.opacity = 0.1 + st.gold * 0.06;
  glassFront.material.emissive = glassFront.material.emissive || new THREE.Color();
  glassFront.material.emissive.copy(C_GOLD).multiplyScalar(st.gold * 0.08);

  // ---- camera: touch tilt + gentle idle drift
  const drift = REDUCED ? 0 : Math.sin(t * 0.12) * 0.12;
  yaw = lerp(yaw, yawT + drift, 1 - Math.exp(-dt / 0.25));
  pitch = lerp(pitch, pitchT, 1 - Math.exp(-dt / 0.25));
  if (!drag) yawT *= 1 - dt * 0.15;
  const cy = 0.9;
  camera.position.set(Math.sin(yaw) * Math.cos(pitch) * camDist, cy + Math.sin(pitch) * camDist, Math.cos(yaw) * Math.cos(pitch) * camDist);
  camera.lookAt(0, cy - 0.35, 0);

  renderer.render(scene, camera);
}

// ---------------------------------------------------------------- start
async function go(demo) {
  $('start').classList.add('gone');
  try {
    const src = demo ? await R.startDemo() : await R.start();
    setText($('src-pill'), src === 'mic' ? 'Mikrofoni' : 'Demo');
  } catch (e) {
    await R.startDemo();
    setText($('src-pill'), 'Demo (ei mikrofonia)');
  }
}
$('start-btn').addEventListener('click', () => go(false));
$('demo-btn').addEventListener('click', () => go(true));

resize();
requestAnimationFrame(tick);
