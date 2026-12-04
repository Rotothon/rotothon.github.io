// Santa's sleigh + reindeer flying over the aurora sky (three.js overlay), and a one-shot "ho ho ho".
// Listens for the 'aurora:tuned' event from app.js. Visual flights are pure decoration; the jury reads #spectrum.
import * as THREE from './../vendor/three.module.min.js';

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
// Santa lines, two kinds; playback alternates kind and rotates within a kind so it never repeats back to back.
const CLIPS = { ho: ['santa-ho1.mp3', 'santa-ho2.mp3'], xmas: ['santa-xmas0.mp3', 'santa-xmas1.mp3', 'santa-xmas2.mp3', 'santa-xmas3.mp3'] };
// Carry the page's cache-busting version (?v=...) over to the sound files.
const ASSET_Q = new URL(import.meta.url).search;
const clipUrl = (f) => new URL(f + ASSET_Q, import.meta.url).href;
const JINGLE_URL = new URL('jingle.mp3' + new URL(import.meta.url).search, import.meta.url).href;
const JINGLE_VOL = 0.22;

// ---------- Renderer / overlay ----------
const canvas = document.createElement('canvas');
canvas.id = 'santa-sky';
canvas.setAttribute('aria-hidden', 'true');
Object.assign(canvas.style, {
  position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: '1', pointerEvents: 'none',
});
document.body.appendChild(canvas);

const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
camera.position.set(0, 0, 20);

scene.add(new THREE.HemisphereLight(0xbfe9ff, 0x1a2a3a, 1.3));
const moon = new THREE.DirectionalLight(0xfff1d6, 2.2);
moon.position.set(-6, 8, 10);
scene.add(moon);
const rim = new THREE.DirectionalLight(0x6fffd2, 1.2);   // aurora-green rim light from behind
rim.position.set(4, 3, -8);
scene.add(rim);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', () => { resize(); if (typeof buildForest === 'function') buildForest(); });
resize();

// ---------- Materials ----------
const M = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05, flatShading: true, ...extra });
const mat = {
  red: M(0xc8102e, { roughness: 0.45 }),
  darkRed: M(0x8a0b1f),
  gold: M(0xffc857, { metalness: 0.8, roughness: 0.3 }),
  white: M(0xf6f4ef),
  skin: M(0xf2c6a0),
  black: M(0x1b1b1b),
  runner: M(0x3a2a22, { metalness: 0.4 }),
  fur: M(0xa8733f),
  furDark: M(0x6e4524),
  antler: M(0xe8d6b5),
  harness: M(0xb3122b),
  sack: M(0x7a1420),
  nose: new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff2020, emissiveIntensity: 2.2 }),
  gifts: [M(0x2f9e6b), M(0x3d7bd9), M(0xf2c14e), M(0xe0457b)],
};

function mesh(geo, m, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); return o; }

// ---------- Sleigh with Santa (model faces +x) ----------
function buildSleigh() {
  const g = new THREE.Group();
  // body
  const body = mesh(new THREE.BoxGeometry(2.2, 0.75, 1.2), mat.red, 0, 0.45, 0); g.add(body);
  const back = mesh(new THREE.CylinderGeometry(0.75, 0.75, 1.2, 16, 1, false, Math.PI, Math.PI), mat.red, -0.85, 0.95, 0);
  back.rotation.x = Math.PI / 2; back.rotation.z = Math.PI / 2; g.add(back);
  const nose = mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.2, 12, 1, false, 0, Math.PI), mat.red, 1.1, 0.45, 0);
  nose.rotation.x = Math.PI / 2; g.add(nose);
  // gold trim
  for (const z of [-0.61, 0.61]) g.add(mesh(new THREE.BoxGeometry(2.3, 0.07, 0.04), mat.gold, 0, 0.83, z));
  g.add(mesh(new THREE.BoxGeometry(2.3, 0.07, 0.04), mat.gold, 0, 0.12, 0.61));
  // runners (curved tubes)
  const runnerCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.4, -0.25, 0), new THREE.Vector3(0.6, -0.3, 0), new THREE.Vector3(1.55, -0.1, 0),
    new THREE.Vector3(1.75, 0.35, 0), new THREE.Vector3(1.5, 0.55, 0),
  ]);
  for (const z of [-0.5, 0.5]) {
    const r = mesh(new THREE.TubeGeometry(runnerCurve, 24, 0.05, 6), mat.runner, 0, 0, z); g.add(r);
    for (const x of [-0.8, 0.5]) g.add(mesh(new THREE.BoxGeometry(0.06, 0.45, 0.06), mat.runner, x, -0.05, z));
  }
  // sack + gifts
  g.add(mesh(new THREE.SphereGeometry(0.55, 10, 8), mat.sack, -0.85, 1.25, 0));
  const giftSpots = [[-0.45, 1.05, 0.3], [-0.2, 1.0, -0.3], [-0.6, 1.55, -0.15], [-1.1, 1.5, 0.25]];
  giftSpots.forEach((p, i) => {
    const b = mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), mat.gifts[i % 4], ...p);
    b.rotation.set(i * 0.4, i * 0.7, i * 0.2); g.add(b);
    const ribbon = mesh(new THREE.BoxGeometry(0.34, 0.06, 0.06), mat.gold, ...p); ribbon.rotation.copy(b.rotation); g.add(ribbon);
  });
  // Santa
  const santa = new THREE.Group(); santa.position.set(0.15, 0.85, 0);
  santa.add(mesh(new THREE.SphereGeometry(0.48, 12, 10), mat.red, 0, 0.35, 0));          // belly
  santa.add(mesh(new THREE.CylinderGeometry(0.49, 0.49, 0.1, 14), mat.black, 0, 0.3, 0)); // belt
  santa.add(mesh(new THREE.BoxGeometry(0.14, 0.12, 0.05), mat.gold, 0.47, 0.3, 0));        // buckle
  santa.add(mesh(new THREE.SphereGeometry(0.27, 12, 10), mat.skin, 0.05, 0.98, 0));       // head
  const beard = mesh(new THREE.ConeGeometry(0.27, 0.5, 10), mat.white, 0.18, 0.72, 0); beard.rotation.z = Math.PI; santa.add(beard);
  const brim = mesh(new THREE.TorusGeometry(0.24, 0.07, 6, 14), mat.white, 0.05, 1.15, 0); brim.rotation.x = Math.PI / 2; santa.add(brim);
  const hat = mesh(new THREE.ConeGeometry(0.24, 0.6, 12), mat.red, -0.05, 1.45, 0); hat.rotation.z = 0.5; santa.add(hat);
  santa.add(mesh(new THREE.SphereGeometry(0.09, 8, 6), mat.white, -0.22, 1.7, 0));       // pompom
  // waving arm (pivot at shoulder)
  const arm = new THREE.Group(); arm.position.set(0.1, 0.62, 0.42);
  const sleeve = mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.6, 8), mat.red, 0, 0.3, 0); arm.add(sleeve);
  arm.add(mesh(new THREE.SphereGeometry(0.11, 8, 6), mat.white, 0, 0.64, 0));             // mitten
  santa.add(arm);
  const reinArm = mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.55, 8), mat.red, 0.35, 0.45, -0.4); reinArm.rotation.z = -1.1; santa.add(reinArm);
  g.add(santa);
  g.userData.arm = arm;
  return g;
}

// ---------- Reindeer (faces +x) ----------
function buildReindeer(lead) {
  const d = new THREE.Group();
  const torso = mesh(new THREE.CapsuleGeometry(0.26, 0.75, 4, 10), mat.fur, 0, 0, 0); torso.rotation.z = Math.PI / 2; d.add(torso);
  d.add(mesh(new THREE.SphereGeometry(0.16, 8, 6), mat.white, -0.55, 0.08, 0));          // tail
  const neck = mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.5, 8), mat.fur, 0.5, 0.3, 0); neck.rotation.z = -0.7; d.add(neck);
  const head = new THREE.Group(); head.position.set(0.72, 0.52, 0);
  head.add(mesh(new THREE.SphereGeometry(0.18, 10, 8), mat.fur, 0, 0, 0));
  const snout = mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.26, 8), mat.furDark, 0.18, -0.05, 0); snout.rotation.z = Math.PI / 2; head.add(snout);
  head.add(mesh(new THREE.SphereGeometry(lead ? 0.08 : 0.05, 8, 6), lead ? mat.nose : mat.black, 0.32, -0.04, 0));
  for (const z of [-0.08, 0.08]) head.add(mesh(new THREE.SphereGeometry(0.03, 6, 4), mat.black, 0.12, 0.07, z * 1.3));
  // antlers: main beam + two tines each side
  for (const s of [-1, 1]) {
    const a = new THREE.Group(); a.position.set(-0.02, 0.15, s * 0.08); a.rotation.x = s * -0.5;
    const beam = mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.42, 5), mat.antler, 0, 0.21, 0); a.add(beam);
    const t1 = mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.2, 5), mat.antler, 0.07, 0.25, 0); t1.rotation.z = -0.9; a.add(t1);
    const t2 = mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.18, 5), mat.antler, -0.06, 0.36, 0); t2.rotation.z = 0.8; a.add(t2);
    head.add(a);
  }
  d.add(head);
  // harness
  const band = mesh(new THREE.TorusGeometry(0.28, 0.035, 6, 16), mat.harness, 0.18, 0, 0); band.rotation.y = Math.PI / 2; d.add(band);
  d.add(mesh(new THREE.SphereGeometry(0.05, 6, 4), mat.gold, 0.18, 0.29, 0));
  // legs (pivot at hip/shoulder, geometry hangs down)
  const legGeo = new THREE.CylinderGeometry(0.05, 0.04, 0.55, 6); legGeo.translate(0, -0.275, 0);
  const legs = [];
  for (const [x, z, front] of [[0.35, 0.13, 1], [0.35, -0.13, 1], [-0.35, 0.13, 0], [-0.35, -0.13, 0]]) {
    const l = new THREE.Mesh(legGeo, mat.fur); l.position.set(x, -0.12, z);
    l.add(mesh(new THREE.SphereGeometry(0.05, 6, 4), mat.furDark, 0, -0.56, 0));
    l.userData.front = front; l.userData.side = z > 0 ? 1 : 0;
    d.add(l); legs.push(l);
  }
  d.userData.legs = legs;
  d.userData.head = head;
  return d;
}

// ---------- 3D snowy spruce forest (near tree line) ----------
// All trees are merged into two meshes (needles + snow) so the phone draws them in two calls.
const forestGroup = new THREE.Group();
scene.add(forestGroup);
const needleMat = new THREE.MeshStandardMaterial({ color: 0x173f2c, roughness: 0.9, flatShading: true });
const snowMat = new THREE.MeshStandardMaterial({ color: 0xeaf3ff, roughness: 0.7, flatShading: true, emissive: 0x1a2a40, emissiveIntensity: 0.4 });
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2b1d14, roughness: 1, flatShading: true });
const auroraLight = new THREE.PointLight(0x50f596, 30, 40, 1.2);
auroraLight.position.set(0, 4, -6);
scene.add(auroraLight);

function jagged(geo, seed, droop, jitter) {
  const pos = geo.attributes.position;
  const hgt = geo.parameters.height;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < -hgt / 2 + 1e-4) {                       // base ring: branch tips droop and vary in length
      const r = 1 + (hash(seed + i * 3.7) - 0.5) * jitter;
      pos.setX(i, pos.getX(i) * r); pos.setZ(i, pos.getZ(i) * r);
      pos.setY(i, y - droop * hgt * hash(seed + i * 1.3));
    }
  }
  return geo;
}
function mergeGeos(parts) {
  let n = 0;
  const flat = parts.map(({ geo, m }) => { const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m); n += g.attributes.position.count; return g; });
  const arr = new Float32Array(n * 3);
  let o = 0;
  for (const g of flat) { arr.set(g.attributes.position.array, o); o += g.attributes.position.array.length; g.dispose(); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  out.computeVertexNormals();
  return out;
}
function treeParts(x, y, z, h, seed, needles, snow, trunks) {
  const rotY = hash(seed) * Math.PI * 2;
  const tm = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)), new THREE.Vector3(1, 1, 1));
  trunks.push({ geo: new THREE.CylinderGeometry(h * 0.025, h * 0.035, h * 0.16, 6), m: tm.clone().multiply(new THREE.Matrix4().makeTranslation(0, h * 0.06, 0)) });
  const T = 7;
  for (let k = 0; k < T; k++) {
    const f = k / (T - 1);
    const rad = h * 0.3 * (1 - f * 0.82) * (0.92 + 0.16 * hash(seed + k));
    const th = h * (0.24 - f * 0.06);
    const ty = h * (0.16 + 0.12 * k) + th / 2;
    const tier = jagged(new THREE.ConeGeometry(rad, th, 12, 1, true), seed * 13 + k * 7, 0.22, 0.35);
    const m = tm.clone().multiply(new THREE.Matrix4().makeRotationY(k * 0.7)).multiply(new THREE.Matrix4().makeTranslation(0, ty, 0));
    needles.push({ geo: tier, m });
    // snow lying on the upper side of each tier
    const cap = jagged(new THREE.ConeGeometry(rad * 0.82, th * 0.5, 12, 1, true), seed * 17 + k * 5, 0.18, 0.45);
    snow.push({ geo: cap, m: tm.clone().multiply(new THREE.Matrix4().makeRotationY(k * 0.7 + 0.2)).multiply(new THREE.Matrix4().makeTranslation(0, ty + th * 0.27, 0)) });
  }
  // snow tip
  snow.push({ geo: new THREE.ConeGeometry(h * 0.03, h * 0.08, 6), m: tm.clone().multiply(new THREE.Matrix4().makeTranslation(0, h * 0.16 + 0.12 * (T - 1) * h + h * 0.17, 0)) });
}

function buildForest() {
  for (const c of [...forestGroup.children]) { forestGroup.remove(c); c.geometry.dispose(); }
  const H = window.innerHeight;
  const groundEl = document.getElementById('ground');
  const top = groundEl ? groundEl.getBoundingClientRect().top : H * 0.8;
  const gyPx = Math.max(H * 0.55, top - 4);              // same ground line as the 2D sky (app.js)
  const bandPx = Math.max(80, H * 0.13);                // horizon-to-ground height
  const needles = [], snow = [], trunks = [];
  let seed = 1;
  // two rows: back row smaller and slightly higher, front row tall
  for (const row of [{ z: -4, hFrac: 0.5, lift: 0.04, step: 0.11 }, { z: 1.5, hFrac: 0.74, lift: -0.04, step: 0.16 }]) {
    const hh = visibleHalfHeight(row.z), hw = visibleHalfWidth(row.z);
    const ppu = H / (2 * hh);                                  // pixels per world unit at this depth
    const baseY = (0.5 - (gyPx + row.lift * bandPx) / H) * 2 * hh;
    let x = -hw - 0.3;
    while (x < hw + 0.5) {
      const r = hash(seed * 9.1);
      const h = (bandPx * row.hFrac * (0.75 + 0.4 * r)) / ppu;
      treeParts(x, baseY - h * 0.05, row.z - r * 0.8, h, seed, needles, snow, trunks);
      x += hw * 2 * row.step * (0.7 + 0.6 * hash(seed * 3.3));
      seed++;
    }
  }
  forestGroup.add(new THREE.Mesh(mergeGeos(needles), needleMat));
  forestGroup.add(new THREE.Mesh(mergeGeos(snow), snowMat));
  forestGroup.add(new THREE.Mesh(mergeGeos(trunks), trunkMat));
}

// Aurora light on the trees follows the sounding string's colour.
const STR_RGB = [0x50f596, 0x3cd7ff, 0x6987ff, 0xb969ff, 0xff69c8, 0xffcd5f];
const targetCol = new THREE.Color(0x50f596);
if (window.RotoUI) window.RotoUI.subscribe((f) => {
  if (f && f.string && f.mode === 'single') targetCol.setHex(STR_RGB[f.string.index]);
  else if (f && f.mode === 'strum') targetCol.setHex(0xa0b4ff);
});

// ---------- Team ----------
const team = new THREE.Group();
const sleigh = buildSleigh();
team.add(sleigh);
const deer = [];
const PAIRS = 3, GAP = 1.35;
for (let p = 0; p < PAIRS; p++) {
  for (const z of [-0.38, 0.38]) {
    const lead = p === PAIRS - 1 && z < 0;   // Rudolph at the front
    const r = buildReindeer(lead);
    r.position.set(2.6 + p * GAP, 0.55, z);
    r.userData.phase = p * 0.9 + (z > 0 ? 0.4 : 0);
    team.add(r); deer.push(r);
  }
}
// reins: thin lines from Santa's hand to each harness
const reinMat = new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.85 });
const reinGeo = new THREE.BufferGeometry();
const reinPos = new Float32Array(deer.length * 2 * 3);
reinGeo.setAttribute('position', new THREE.BufferAttribute(reinPos, 3));
const reins = new THREE.LineSegments(reinGeo, reinMat);
team.add(reins);
function updateReins() {
  const hand = new THREE.Vector3(0.95, 1.4, 0);
  deer.forEach((r, i) => {
    reinPos.set([hand.x, hand.y, r.position.z * 0.3], i * 6);
    reinPos.set([r.position.x + 0.18, r.position.y + 0.25, r.position.z], i * 6 + 3);
  });
  reinGeo.attributes.position.needsUpdate = true;
}
// centre the model so the path drives its middle
const MODEL_LEN = 2.6 + (PAIRS - 1) * GAP + 1.8;
team.children.forEach(c => { c.position.x -= MODEL_LEN / 2 - 1.2; });
team.visible = false;
scene.add(team);

// ---------- Sparkle trail ----------
const TRAIL = 220;
const trailPos = new Float32Array(TRAIL * 3);
const trailLife = new Float32Array(TRAIL);
const trailGeo = new THREE.BufferGeometry();
trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
trailGeo.setAttribute('life', new THREE.BufferAttribute(trailLife, 1));
const trailMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uScale: { value: 1 } },
  vertexShader: `attribute float life; varying float vL; uniform float uScale;
    void main(){ vL = life; vec4 mv = modelViewMatrix * vec4(position,1.0);
    gl_PointSize = uScale * (2.0 + 9.0*life) * (20.0 / -mv.z); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying float vL; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d);
    float a = smoothstep(0.5, 0.0, r) * vL; gl_FragColor = vec4(mix(vec3(1.0,0.75,0.35), vec3(1.0,1.0,0.9), vL), a); }`,
});
const trail = new THREE.Points(trailGeo, trailMat);
trail.frustumCulled = false;
scene.add(trail);
let trailHead = 0;
function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function emit(p, n, spread) {
  for (let i = 0; i < n; i++) {
    const k = trailHead++ % TRAIL;
    trailPos[k * 3] = p.x + (hash(trailHead) - 0.5) * spread;
    trailPos[k * 3 + 1] = p.y + (hash(trailHead * 1.7) - 0.5) * spread;
    trailPos[k * 3 + 2] = p.z + (hash(trailHead * 2.3) - 0.5) * spread;
    trailLife[k] = 1;
  }
}

// ---------- Flights ----------
// A flight crosses the screen along a gentle arc. 'idle' = small and far; 'hero' = big swoop on a tuned string.
let flight = null;
let nextIdle = performance.now() + 600;
let idleCount = 0;

function visibleHalfWidth(z) {
  const dist = camera.position.z - z;
  return Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist * camera.aspect;
}
function visibleHalfHeight(z) {
  return Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.position.z - z);
}

function startFlight(kind, now) {
  const dir = kind === 'hero' ? 1 : (idleCount++ % 2 ? -1 : 1);
  const z = kind === 'hero' ? 2 : -5 - 9 * hash(idleCount * 3.1);
  const scale = kind === 'hero' ? 0.62 : 0.6;
  const hw = visibleHalfWidth(z) + MODEL_LEN * scale * 0.7;
  const hh = visibleHalfHeight(z);
  // stay in the upper sky (above the hero readout's centre), hero swoops a bit lower in the middle
  const yTop = hh * (kind === 'hero' ? 0.62 : 0.42 + 0.26 * hash(idleCount * 7.7));
  flight = {
    kind, t0: now, dur: kind === 'hero' ? 4200 : 10000 + 4000 * hash(idleCount * 1.9), dir, z, scale,
    x0: -dir * hw, x1: dir * hw, yTop, dip: kind === 'hero' ? hh * 0.28 : hh * 0.06,
  };
  team.visible = true;
  team.scale.setScalar(scale);
}

function flightPos(f, u, out) {
  const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;   // easeInOut for the hero swoop
  const k = f.kind === 'hero' ? e : u;
  out.x = f.x0 + (f.x1 - f.x0) * k;
  out.y = f.yTop - f.dip * Math.sin(Math.PI * k) + 0.15 * Math.sin(u * 14);
  out.z = f.z + (f.kind === 'hero' ? -3 * Math.sin(Math.PI * k) : 0);
  return out;
}

const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tail = new THREE.Vector3();
let lastT = performance.now();

function animate(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  const t = now / 1000;

  if (!flight && !REDUCED && now > nextIdle) startFlight('idle', now);

  if (flight) {
    const u = (now - flight.t0) / flight.dur;
    if (u >= 1) {
      flight = null; team.visible = false;
      nextIdle = now + 700;   // Santa is always somewhere in the sky
    } else {
      flightPos(flight, u, tmpA);
      flightPos(flight, Math.min(1, u + 0.01), tmpB);
      team.position.copy(tmpA);
      const dx = tmpB.x - tmpA.x, dy = tmpB.y - tmpA.y;
      team.rotation.y = flight.dir > 0 ? -0.25 : Math.PI + 0.25;   // three-quarter view, like the reference photo
      team.rotation.z = Math.atan2(dy, Math.abs(dx) + 1e-6) * 0.8 * flight.dir;
      team.rotation.x = 0.12;
      // gallop + wave
      deer.forEach((r) => {
        const ph = t * 9 + r.userData.phase;
        for (const l of r.userData.legs) {
          const s = l.userData.front ? 1 : -1;
          l.rotation.z = (s * 0.55 + 0.35 * Math.sin(ph + (l.userData.side ? 0.6 : 0))) * (l.userData.front ? 1 : 0.9);
        }
        r.position.y = 0.55 + 0.08 * Math.sin(ph * 0.5);
        r.userData.head.rotation.z = 0.12 * Math.sin(ph * 0.5 + 1);
      });
      sleigh.position.y = 0.06 * Math.sin(t * 4);
      sleigh.userData.arm.rotation.x = -0.4 + 0.5 * Math.sin(t * (flight.kind === 'hero' ? 9 : 4));
      updateReins();
      // sparkles from the back of the sleigh
      tail.set(-MODEL_LEN / 2 + 0.6, 0.2, 0);
      team.localToWorld(tail);
      emit(tail, flight.kind === 'hero' ? 5 : 2, flight.kind === 'hero' ? 0.6 : 0.4);
    }
  }
  for (let i = 0; i < TRAIL; i++) {
    if (trailLife[i] > 0) { trailLife[i] = Math.max(0, trailLife[i] - dt * 0.7); trailPos[i * 3 + 1] -= dt * 0.35; }
  }
  trailGeo.attributes.position.needsUpdate = true;
  trailGeo.attributes.life.needsUpdate = true;
  trailMat.uniforms.uScale.value = renderer.getPixelRatio();

  auroraLight.color.lerp(targetCol, Math.min(1, dt * 2));
  auroraLight.intensity = 26 + 8 * Math.sin(t * 0.7);
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
buildForest();
requestAnimationFrame(animate);

// ---------- Ho ho ho (once per tuned event, never overlapping) ----------
let actx = null, hoPlaying = false, pendingHo = false, cheerCount = 0;
const bufs = { ho: [], xmas: [] };
let soundOn = localStorage.getItem('santaSound') !== 'off';
const toggle = document.createElement('button');
toggle.id = 'santa-sound'; toggle.type = 'button';
function paintToggle() {
  toggle.setAttribute('aria-pressed', String(soundOn));
  toggle.textContent = soundOn ? '🎅 Ääni päällä' : '🎅 Ääni pois';
}
toggle.addEventListener('click', () => {
  soundOn = !soundOn;
  localStorage.setItem('santaSound', soundOn ? 'on' : 'off');
  paintToggle();
  if (soundOn) unlockAudio();
  updateJingle(true);
});
paintToggle();
{
  const pill = document.getElementById('mode-pill');
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;align-items:center';
  pill.replaceWith(wrap); wrap.append(pill, toggle);
}

async function unlockAudio() {
  if (actx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  actx = new AC();
  // iOS: a silent buffer started inside the tap unlocks output for later playback.
  const s = actx.createBufferSource(); s.buffer = actx.createBuffer(1, 1, 22050); s.connect(actx.destination); s.start(0);
  if (actx.state === 'suspended') actx.resume();
  const load = async (url) => {
    const res = await fetch(url);
    const data = await res.arrayBuffer();
    return new Promise((ok, bad) => actx.decodeAudioData(data, ok, bad));
  };
  await Promise.all(Object.entries(CLIPS).flatMap(([kind, files]) => files.map(async (f) => {
    try { bufs[kind].push(await load(clipUrl(f))); } catch (e) { /* skip a clip that fails to load */ }
  })));
  if (pendingHo) { pendingHo = false; hoHoHo(); }
  try { jingleBuf = await load(JINGLE_URL); startJingle(); } catch (e) { jingleBuf = null; }
}

// ---------- Background jingle ----------
// Looped sleigh-bell music. It goes through a steep high-pass (two biquads at 1.5 kHz) so only the bell sparkle
// reaches the speaker, keeping it out of the tuner's 60-1400 Hz analysis band, and it fades out whenever a string
// is sounding (or Santa is laughing), fading back in after 2 s of silence.
let jingleBuf = null, jingleGain = null, lastNoteAt = 0;
function startJingle() {
  if (!actx || !jingleBuf || jingleGain) return;
  const src = actx.createBufferSource();
  src.buffer = jingleBuf; src.loop = true;
  const hp1 = actx.createBiquadFilter(); hp1.type = 'highpass'; hp1.frequency.value = 1500; hp1.Q.value = 0.7;
  const hp2 = actx.createBiquadFilter(); hp2.type = 'highpass'; hp2.frequency.value = 1500; hp2.Q.value = 0.7;
  jingleGain = actx.createGain(); jingleGain.gain.value = 0;
  src.connect(hp1).connect(hp2).connect(jingleGain).connect(actx.destination);
  src.start();
  updateJingle(true);
}
let jingleTarget = -1;
function updateJingle(force) {
  if (!jingleGain) return;
  const quiet = performance.now() - lastNoteAt > 2000 && !hoPlaying;
  const target = soundOn && quiet ? JINGLE_VOL : 0;
  if (target === jingleTarget && !force) return;
  jingleTarget = target;
  const t = actx.currentTime;
  jingleGain.gain.cancelScheduledValues(t);
  jingleGain.gain.setValueAtTime(jingleGain.gain.value, t);
  jingleGain.gain.linearRampToValueAtTime(target, t + (target ? 1.2 : 0.25));
}
if (window.RotoUI) window.RotoUI.subscribe((f) => {
  if (f && f.mode && f.mode !== 'silent') lastNoteAt = performance.now();
  updateJingle(false);
});
setInterval(() => updateJingle(false), 250);
for (const id of ['go', 'demo']) {
  const b = document.getElementById(id);
  if (b) b.addEventListener('click', unlockAudio, { capture: true });
}

function pickClip() {
  const kind = cheerCount % 2 === 0 ? 'ho' : 'xmas';
  const list = bufs[kind].length ? bufs[kind] : bufs.ho.length ? bufs.ho : bufs.xmas;
  if (!list.length) return null;
  const clip = list[Math.floor(cheerCount / 2) % list.length];
  cheerCount++;
  return clip;
}

// Plays on every in-tune hit. If Santa is still talking, the next cheer is queued (only one) and follows
// right after, so a quick switch to the next string is never lost.
function hoHoHo() {
  if (!soundOn) return;
  if (!actx || (!bufs.ho.length && !bufs.xmas.length)) { pendingHo = true; return; }
  if (hoPlaying) { pendingHo = true; return; }
  const clip = pickClip();
  if (!clip) return;
  hoPlaying = true;
  const go = () => {
    const src = actx.createBufferSource();
    src.buffer = clip;
    const gain = actx.createGain(); gain.gain.value = 0.95;
    src.connect(gain).connect(actx.destination);
    window.__santaHoldUntil = performance.now() + clip.duration * 1000 + 150;
    src.onended = () => {
      hoPlaying = false; updateJingle(false);
      if (pendingHo) { pendingHo = false; setTimeout(hoHoHo, 250); }
    };
    src.start();
    updateJingle(false);
  };
  if (actx.state !== 'running') actx.resume().then(go, go); else go();
}

window.addEventListener('aurora:tuned', () => {
  hoHoHo();
  if (!REDUCED && (!flight || flight.kind !== 'hero')) startFlight('hero', performance.now());
});
