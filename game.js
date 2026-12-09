import * as THREE from './vendor/three.module.js';

/* ------------------------------------------------------------------
   SNOWLINE 88 — open-world winter driving
   Low-resolution rendering + flat-shaded geometry = pixel-art 3D.
------------------------------------------------------------------- */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const isCoarse = matchMedia('(pointer:coarse)').matches;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
function fbm(x, y) {
  let value = 0, amp = 0.5, freq = 1;
  for (let i = 0; i < 4; i++) { value += amp * vnoise(x * freq, y * freq); freq *= 2.03; amp *= 0.5; }
  return value;
}

/* ------------------------------------------------------------------ */
/* Renderer / scene                                                    */
/* ------------------------------------------------------------------ */

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.enabled = !isCoarse;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xb6c8d2, 170, 640);

const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 1600);
camera.position.set(0, 8, 146);

const renderScale = isCoarse ? 0.43 : 0.5;
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(Math.max(2, Math.floor(w * renderScale)), Math.max(2, Math.floor(h * renderScale)), false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

/* sky dome */
const skyMat = new THREE.ShaderMaterial({
  uniforms: {
    topColor: { value: new THREE.Color(0x27445f) },
    bottomColor: { value: new THREE.Color(0xc8d7dd) },
    offset: { value: 30 },
    exponent: { value: 0.72 }
  },
  vertexShader: `varying vec3 vWorld; void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
  fragmentShader: `uniform vec3 topColor; uniform vec3 bottomColor; uniform float offset; uniform float exponent; varying vec3 vWorld; void main(){ float h = normalize(vWorld + vec3(0.0,offset,0.0)).y; float t = pow(max(h,0.0), exponent); gl_FragColor = vec4(mix(bottomColor, topColor, t), 1.0); }`,
  side: THREE.BackSide, depthWrite: false, fog: false
});
scene.add(new THREE.Mesh(new THREE.SphereGeometry(900, 24, 14), skyMat));

/* pale winter sun */
function sunSprite() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,250,225,1)');
  grad.addColorStop(.18, 'rgba(255,234,190,.95)');
  grad.addColorStop(.45, 'rgba(255,210,150,.25)');
  grad.addColorStop(1, 'rgba(255,200,140,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const sp = new THREE.Sprite(mat); sp.position.set(240, 170, -620); sp.scale.set(150, 150, 1); scene.add(sp);
}
sunSprite();

/* lighting */
const hemi = new THREE.HemisphereLight(0xdcecf7, 0x52616a, 1.55);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe4be, 2.15);
sun.position.set(-80, 150, 70);
sun.castShadow = !isCoarse;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -95; sun.shadow.camera.right = 95;
sun.shadow.camera.top = 95; sun.shadow.camera.bottom = -95;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 380;
sun.shadow.bias = -0.0008;
scene.add(sun); scene.add(sun.target);

/* ------------------------------------------------------------------ */
/* Terrain                                                             */
/* ------------------------------------------------------------------ */

const CITY_RADIUS = 185;
const RING_R = 300;
const RING_HALF = 5.6;
const BOUNDARY = 468;
const WORLD_SIZE = 1500;

const PEAKS = [
  { x: 0, z: -420, h: 56, s: 92 },
  { x: 335, z: -245, h: 66, s: 82 },
  { x: 405, z: 120, h: 58, s: 88 },
  { x: 195, z: 380, h: 62, s: 94 },
  { x: -310, z: 300, h: 72, s: 86 },
  { x: -420, z: -100, h: 58, s: 92 }
];

function ringHeight(angle) {
  return 24 + 7 * Math.sin(angle * 2 + 0.4) + 4.5 * Math.sin(angle * 5 - 1.2);
}

function naturalHeight(x, z) {
  const r = Math.hypot(x, z);
  if (r <= 188) return 0;
  const base = smoothstep(190, 265, r);
  if (base <= 0) return 0;
  const n = fbm(x * 0.011 + 3.1, z * 0.011 - 1.7);
  const n2 = fbm(x * 0.041 - 5.3, z * 0.041 + 8.2);
  const rise = smoothstep(245, 505, r);
  let h = base * (3 + n * 16 + n2 * 4) + rise * rise * 58;
  for (const p of PEAKS) {
    const dx = x - p.x, dz = z - p.z;
    h += p.h * Math.exp(-(dx * dx + dz * dz) / (2 * p.s * p.s)) * base;
  }
  return h;
}

function terrainHeight(x, z) {
  let h = naturalHeight(x, z);
  const r = Math.hypot(x, z);
  if (r < 172 || r > 334) return h;
  const angle = Math.atan2(z, x);
  const rh = ringHeight(angle);

  const dr = Math.abs(r - RING_R);
  if (dr < 30) {
    const b = 1 - smoothstep(RING_HALF, 30, dr);
    h = lerp(h, rh, b);
  }

  if (r > 174 && r < 304) {
    const t = lerp(0, rh, smoothstep(180, RING_R, r));
    const w = RING_HALF + 0.6;
    if (Math.abs(z) < w + 15) {
      const b = 1 - smoothstep(w, w + 15, Math.abs(z));
      h = lerp(h, t, b);
    }
    if (Math.abs(x) < w + 15) {
      const b = 1 - smoothstep(w, w + 15, Math.abs(x));
      h = lerp(h, t, b);
    }
  }
  return h;
}

function terrainNormal(x, z) {
  const e = 1.25;
  const dx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e);
  const dz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
  return new THREE.Vector3(-dx, 1, -dz).normalize();
}
function terrainSlope(x, z) {
  const e = 1.6;
  const dx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e);
  const dz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
  return Math.hypot(dx, dz);
}

/* terrain mesh */
{
  const seg = 150;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = [];
  const cSnow = new THREE.Color(0xe6f0f2);
  const cSnowBlue = new THREE.Color(0xb9d1d9);
  const cRock = new THREE.Color(0x677680);
  const cRockDark = new THREE.Color(0x4b5b65);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h);
    const slope = terrainSlope(x, z);
    const n = fbm(x * 0.09 + 7, z * 0.09 - 2);
    tmp.copy(cSnow);
    tmp.multiplyScalar(0.9 + n * 0.16);
    if (h > 42) tmp.lerp(cSnowBlue, Math.min(0.42, (h - 42) / 150));
    if (slope > 0.34) {
      const rock = cRock.clone().lerp(cRockDark, n);
      tmp.lerp(rock, Math.min(0.9, (slope - 0.34) * 1.25));
    }
    colors.push(tmp.r, tmp.g, tmp.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const terrain = new THREE.Mesh(geo, mat);
  terrain.receiveShadow = true;
  scene.add(terrain);
}

/* ------------------------------------------------------------------ */
/* Shared materials / helpers                                          */
/* ------------------------------------------------------------------ */

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const snowMat = new THREE.MeshLambertMaterial({ color: 0xe7f1f3 });
const darkMat = new THREE.MeshLambertMaterial({ color: 0x22313d });
const metalMat = new THREE.MeshLambertMaterial({ color: 0x5f6e76 });
const roadMat = new THREE.MeshLambertMaterial({ color: 0x34434f });
const passRoadMat = new THREE.MeshLambertMaterial({ color: 0x3b4a55 });
const lineMat = new THREE.MeshLambertMaterial({ color: 0xd7e5e7 });
const warmMat = new THREE.MeshBasicMaterial({ color: 0xffd89a });
const redGlowMat = new THREE.MeshBasicMaterial({ color: 0xff4d46 });

function box(w, h, d, mat, x, y, z, parent = scene, cast = true, receive = true) {
  const m = new THREE.Mesh(unitBox, mat);
  m.scale.set(w, h, d); m.position.set(x, y, z);
  m.castShadow = cast; m.receiveShadow = receive;
  parent.add(m); return m;
}
function groundPlane(w, d, mat, x, z, y = 0.035) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  m.rotation.x = -Math.PI / 2; m.position.set(x, y, z);
  m.receiveShadow = true; scene.add(m); return m;
}

/* ------------------------------------------------------------------ */
/* City road network                                                   */
/* ------------------------------------------------------------------ */

const ROAD_COORDS = [-180, -120, -60, 0, 60, 120, 180];
for (const c of ROAD_COORDS) {
  groundPlane(370, 11, roadMat, 0, c, 0.04);
  groundPlane(11, 370, roadMat, c, 0, 0.041);
}

/* dashed center lines */
{
  const dashGeo = new THREE.BoxGeometry(0.23, 0.018, 3.4);
  const mats = [];
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3(1, 1, 1);
  for (const c of ROAD_COORDS) {
    for (let t = -176; t <= 176; t += 8.5) {
      if (ROAD_COORDS.some(v => Math.abs(v - t) < 4.2)) continue;
      q.setFromAxisAngle(Y_AXIS, Math.PI / 2);
      p.set(t, 0.075, c);
      mats.push(m4.clone().compose(p, q, s));
      p.set(c, 0.076, t);
      q.setFromAxisAngle(Y_AXIS, 0);
      mats.push(m4.clone().compose(p, q, s));
    }
  }
  const inst = new THREE.InstancedMesh(dashGeo, lineMat, mats.length);
  mats.forEach((m, i) => inst.setMatrixAt(i, m));
  inst.instanceMatrix.needsUpdate = true; inst.receiveShadow = true;
  scene.add(inst);
}

/* ------------------------------------------------------------------ */
/* Mountain pass: ring road + four connectors                          */
/* ------------------------------------------------------------------ */

function ribbon(points, width, mat, offset = 0, yOff = 0, closed = false) {
  const n = points.length;
  const positions = [];
  const indices = [];
  const side = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const center = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const prev = points[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const next = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    tangent.subVectors(next, prev); tangent.y = 0;
    if (tangent.lengthSq() < 0.0001) tangent.set(1, 0, 0);
    tangent.normalize();
    side.set(-tangent.z, 0, tangent.x);
    center.copy(points[i]).addScaledVector(side, offset);
    positions.push(center.x + side.x * width / 2, center.y + yOff, center.z + side.z * width / 2);
    positions.push(center.x - side.x * width / 2, center.y + yOff, center.z - side.z * width / 2);
  }
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = a + 1, c = ((i + 1) % n) * 2, d = c + 1;
    indices.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices); g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true; scene.add(mesh);
  return mesh;
}

const ringPoints = [];
for (let i = 0; i < 260; i++) {
  const a = i / 260 * TAU;
  ringPoints.push(new THREE.Vector3(Math.cos(a) * RING_R, ringHeight(a) + 0.13, Math.sin(a) * RING_R));
}
const passRoads = [{ points: ringPoints, closed: true }];
const spokeDefs = [
  { angle: 0, label: 'east' }, { angle: Math.PI / 2, label: 'south' },
  { angle: Math.PI, label: 'west' }, { angle: -Math.PI / 2, label: 'north' }
];
for (const sd of spokeDefs) {
  const pts = [];
  for (let i = 0; i <= 46; i++) {
    const r = 181 + (299 - 181) * (i / 46);
    const y = lerp(0, ringHeight(sd.angle), smoothstep(180, RING_R, r)) + 0.13;
    pts.push(new THREE.Vector3(Math.cos(sd.angle) * r, y, Math.sin(sd.angle) * r));
  }
  passRoads.push({ points: pts, closed: false });
}
for (const road of passRoads) {
  ribbon(road.points, 11.2, passRoadMat, 0, 0, road.closed);
  ribbon(road.points, 0.34, lineMat, 5.18, 0.022, road.closed);
  ribbon(road.points, 0.34, lineMat, -5.18, 0.022, road.closed);
}

/* pass center dashes + guard posts */
{
  const dashGeo = new THREE.BoxGeometry(0.28, 0.03, 2.5);
  const dashMats = [];
  const postMats = [];
  const capMats = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  for (const road of passRoads) {
    const pts = road.points;
    const n = pts.length;
    for (let i = 0; i < n; i += 6) {
      const next = pts[road.closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const prev = pts[road.closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
      const t = new THREE.Vector3().subVectors(next, prev); t.y = 0; t.normalize();
      const yaw = Math.atan2(t.x, t.z);
      q.setFromAxisAngle(up, yaw);
      p.copy(pts[i]); p.y += 0.055;
      dashMats.push(m4.clone().compose(p, q, s));
    }
    for (let i = 0; i < n; i += 5) {
      const next = pts[road.closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const prev = pts[road.closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
      const t = new THREE.Vector3().subVectors(next, prev); t.y = 0; t.normalize();
      const side = new THREE.Vector3(-t.z, 0, t.x);
      for (const sign of [-1, 1]) {
        const base = pts[i].clone().addScaledVector(side, sign * 6.35);
        p.set(base.x, base.y + 0.62, base.z);
        q.identity(); s.set(1, 1, 1);
        postMats.push(m4.clone().compose(p, q, s));
        p.set(base.x, base.y + 1.24, base.z);
        capMats.push(m4.clone().compose(p, q, s));
      }
    }
  }
  const dashInst = new THREE.InstancedMesh(dashGeo, lineMat, dashMats.length);
  dashMats.forEach((m, i) => dashInst.setMatrixAt(i, m)); dashInst.instanceMatrix.needsUpdate = true; scene.add(dashInst);

  const postGeo = new THREE.CylinderGeometry(0.075, 0.1, 1.24, 5);
  const postInst = new THREE.InstancedMesh(postGeo, snowMat, postMats.length);
  postMats.forEach((m, i) => postInst.setMatrixAt(i, m)); postInst.instanceMatrix.needsUpdate = true; scene.add(postInst);

  const capGeo = new THREE.BoxGeometry(0.19, 0.14, 0.19);
  const capInst = new THREE.InstancedMesh(capGeo, new THREE.MeshBasicMaterial({ color: 0xff7a3c }), capMats.length);
  capMats.forEach((m, i) => capInst.setMatrixAt(i, m)); capInst.instanceMatrix.needsUpdate = true; scene.add(capInst);
}

/* ------------------------------------------------------------------ */
/* City buildings                                                      */
/* ------------------------------------------------------------------ */

const buildingFootprints = [];
const colliders = [];

function makeWindowTexture(seed) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const rand = mulberry32(seed);
  g.fillStyle = '#3a4d60'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#263849'; g.fillRect(0, 0, 64, 2);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 6; x++) {
      const r = rand();
      if (r < 0.34) g.fillStyle = '#ffd48c';
      else if (r < 0.51) g.fillStyle = '#a6d5e3';
      else if (r < 0.64) g.fillStyle = '#6f8b9b';
      else g.fillStyle = '#243647';
      g.fillRect(4 + x * 9, 4 + y * 7, 5, 4);
    }
    g.fillStyle = 'rgba(16,28,38,.55)'; g.fillRect(0, 8 + y * 7, 64, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  return tex;
}
const windowTextures = Array.from({ length: 6 }, (_, i) => makeWindowTexture(1200 + i * 77));

function makeBuilding(x, z, w, d, h, seed, special = false) {
  const rand = mulberry32(seed);
  const baseTex = windowTextures[seed % windowTextures.length];
  const tex = baseTex.clone();
  tex.repeat.set(Math.max(1, Math.round(w / 5.4)), Math.max(1, Math.round(h / 4.7)));
  tex.needsUpdate = true;
  const tint = special ? 0x9db9c8 : [0x8fa5b2, 0x7890a0, 0xa7b9c0, 0x6d8596, 0xb0c0c5][seed % 5];
  const mat = new THREE.MeshLambertMaterial({
    map: tex, color: tint, emissive: 0x5c4121, emissiveMap: tex, emissiveIntensity: special ? 0.8 : 0.58
  });
  const body = box(w, h, d, mat, x, h / 2, z, scene, true, true);
  body.userData.building = true;

  box(w + 0.8, 0.62, d + 0.8, snowMat, x, h + 0.31, z, scene, true, true);
  if (h > 25) {
    box(w * 0.26, 1.1, d * 0.26, darkMat, x + (rand() - .5) * w * .3, h + 1.1, z + (rand() - .5) * d * .3, scene, true, true);
  }
  if (h > 46) {
    const ah = 4 + rand() * 7;
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.2, ah, 5), metalMat);
    ant.position.set(x, h + 1.2 + ah / 2, z); ant.castShadow = true; scene.add(ant);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 6, 5), redGlowMat);
    beacon.position.set(x, h + 1.2 + ah, z); scene.add(beacon);
  }
  buildingFootprints.push({ x, z, w, d });
  colliders.push({ minX: x - w / 2 - 0.45, maxX: x + w / 2 + 0.45, minZ: z - d / 2 - 0.45, maxZ: z + d / 2 + 0.45 });
}

for (let ix = 0; ix < 6; ix++) {
  for (let iz = 0; iz < 6; iz++) {
    const bx = -150 + ix * 60;
    const bz = -150 + iz * 60;
    if (bx === -30 && bz === 30) continue; // Frozen Park
    if (bx === 30 && bz === -30) {          // Snowline Tower
      makeBuilding(30, -30, 21, 21, 76, 4242, true);
      continue;
    }
    const rand = mulberry32(9000 + ix * 61 + iz * 977);
    const centerDist = Math.hypot(bx, bz);
    for (let a = 0; a < 2; a++) {
      for (let b = 0; b < 2; b++) {
        if (rand() < 0.14) continue;
        const lotX = bx + (a ? 11.4 : -11.4);
        const lotZ = bz + (b ? 11.4 : -11.4);
        const w = 11 + rand() * 8;
        const d = 11 + rand() * 8;
        const downtown = Math.max(0, 1 - centerDist / 230);
        let h = 8 + rand() * 17 + downtown * (16 + rand() * 27);
        h = clamp(h, 8, 61);
        makeBuilding(lotX + (rand() - .5) * 1.4, lotZ + (rand() - .5) * 1.4, w, d, h, 100 + ix * 31 + iz * 17 + a * 3 + b);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Frozen Park                                                         */
/* ------------------------------------------------------------------ */

const PARK = { x: -30, z: 30 };
{
  const ice = new THREE.Mesh(new THREE.CircleGeometry(13.4, 32), new THREE.MeshLambertMaterial({ color: 0x91c7d6, emissive: 0x0e2a36, emissiveIntensity: .4 }));
  ice.rotation.x = -Math.PI / 2; ice.position.set(PARK.x, 0.065, PARK.z); ice.receiveShadow = true; scene.add(ice);
  const rim = new THREE.Mesh(new THREE.RingGeometry(13.4, 15.2, 32), snowMat);
  rim.rotation.x = -Math.PI / 2; rim.position.set(PARK.x, 0.07, PARK.z); rim.receiveShadow = true; scene.add(rim);

  // benches
  for (const [bx, bz, rot] of [[-47, 30, Math.PI / 2], [-13, 30, -Math.PI / 2], [-30, 47, 0], [-30, 13, Math.PI]]) {
    const g = new THREE.Group(); g.position.set(bx, 0, bz); g.rotation.y = rot;
    box(4.2, .22, 1.05, new THREE.MeshLambertMaterial({ color: 0x5c4030 }), 0, .72, 0, g);
    box(4.2, .8, .18, new THREE.MeshLambertMaterial({ color: 0x5c4030 }), 0, 1.05, -.48, g);
    box(.18, .72, .7, darkMat, -1.6, .36, 0, g);
    box(.18, .72, .7, darkMat, 1.6, .36, 0, g);
    scene.add(g);
  }

  // snowman
  const sm = new THREE.Group(); sm.position.set(-45, 0, 44); scene.add(sm);
  const ballMat = new THREE.MeshLambertMaterial({ color: 0xeef7f8 });
  for (const [r, y] of [[1.5, 1.4], [1.15, 3.0], [.85, 4.3]]) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), ballMat);
    b.position.y = y; b.castShadow = true; sm.add(b);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(.18, .9, 5), new THREE.MeshLambertMaterial({ color: 0xff8a3d }));
  nose.rotation.z = -Math.PI / 2; nose.position.set(.95, 4.35, 0); sm.add(nose);
  box(.18, .18, .1, darkMat, .3, 4.6, .78, sm, false);
  box(.18, .18, .1, darkMat, -.35, 4.6, .76, sm, false);
  box(1.3, .28, 1.0, new THREE.MeshLambertMaterial({ color: 0xc84d54 }), 0, 3.72, 0, sm);
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(.75, .75, .16, 8), darkMat); hat.position.set(0, 5.06, 0); sm.add(hat);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(.52, .52, 1.0, 8), darkMat); top.position.set(0, 5.62, 0); sm.add(top);

  // park sign
  const signTex = makeSignTexture(['FROZEN PARK', 'ICE RINK · OPEN ALL NIGHT'], '#132b3b', '#dff5f4', 512, 180);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.5), new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide }));
  sign.position.set(-30, 3.6, 54); scene.add(sign);
  for (const x of [-34, -26]) box(.25, 3.4, .25, darkMat, x, 1.7, 54);
  box(10.6, .35, .4, snowMat, -30, 5.45, 54);
}

/* ------------------------------------------------------------------ */
/* Summit Lodge + radio tower + pass sign                              */
/* ------------------------------------------------------------------ */

function makeSignTexture(lines, bg, fg, w = 512, h = 180) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = fg; g.lineWidth = 8; g.strokeRect(7, 7, w - 14, h - 14);
  g.fillStyle = fg; g.textAlign = 'center';
  const sizes = lines.map((_, i) => i === 0 ? Math.floor(h * .33) : Math.floor(h * .15));
  let y = h * .47;
  lines.forEach((line, i) => {
    g.font = `900 ${sizes[i]}px ui-monospace, monospace`;
    g.fillText(line, w / 2, y);
    y += sizes[i] * 1.25;
  });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.NearestFilter;
  return tex;
}

const LODGE = { x: -255, z: -235, r: 34, name: 'SUMMIT LODGE', id: 'lodge' };
const TOWER = { x: 245, z: 245, r: 32, name: 'RADIO TOWER', id: 'tower' };
const PASS = { x: 0, z: -300, r: 30, name: 'RIDGE PASS', id: 'pass' };
const PARK_POI = { x: PARK.x, z: PARK.z, r: 29, name: 'FROZEN PARK', id: 'park' };
const POIS = [PARK_POI, PASS, LODGE, TOWER];

/* lodge */
{
  const y = terrainHeight(LODGE.x, LODGE.z);
  const g = new THREE.Group();
  g.position.set(LODGE.x, y, LODGE.z);
  g.rotation.y = Math.atan2(-LODGE.x, -LODGE.z);
  scene.add(g);
  const wood = new THREE.MeshLambertMaterial({ color: 0x6a4936 });
  const woodDark = new THREE.MeshLambertMaterial({ color: 0x3c2c24 });
  box(19, 7.5, 14, wood, 0, 3.75, 0, g);
  box(21, .9, 16, snowMat, 0, 7.9, 0, g);
  box(8, 2.6, 7, woodDark, -6, 9.3, 1.5, g);
  box(9, .6, 8, snowMat, -6, 10.8, 1.5, g);
  box(2, 7, 2, new THREE.MeshLambertMaterial({ color: 0x7e6b5c }), 5, 8.3, -3, g);
  // windows / door
  for (const x of [-6, -2, 3, 7]) box(2.1, 2.1, .14, warmMat, x, 3.5, 7.05, g, false);
  box(2.2, 3.2, .2, woodDark, 0, 1.6, 7.12, g, false);
  // deck
  box(20, .45, 4, woodDark, 0, .55, 9, g);
  box(20, .18, .18, snowMat, 0, .82, 11, g);
  // sign
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(8, 2.6), new THREE.MeshBasicMaterial({ map: makeSignTexture(['SUMMIT LODGE', 'FOOD · FIRE · VIEW'], '#2b1f17', '#ffe6b0', 512, 180), side: THREE.DoubleSide }));
  sign.position.set(0, 6.3, 7.16); g.add(sign);
  // light
  const light = new THREE.PointLight(0xffbf72, 42, 36, 2);
  light.position.set(0, 4, 10); g.add(light);
  // collider
  colliders.push({ minX: LODGE.x - 12, maxX: LODGE.x + 12, minZ: LODGE.z - 10, maxZ: LODGE.z + 10 });
  // flag
  box(.15, 8, .15, metalMat, -11, 4, 9, g);
  box(3.2, 1.8, .08, new THREE.MeshBasicMaterial({ color: 0x78e3c4 }), -9.5, 7, 9, g, false);
}

/* radio tower */
{
  const y = terrainHeight(TOWER.x, TOWER.z);
  const g = new THREE.Group(); g.position.set(TOWER.x, y, TOWER.z); scene.add(g);
  const red = new THREE.MeshLambertMaterial({ color: 0xb84444 });
  const white = new THREE.MeshLambertMaterial({ color: 0xd9e4e5 });
  let cy = 0;
  for (let i = 0; i < 4; i++) {
    const h = 7.5;
    const r0 = 1.5 - i * .27, r1 = 1.25 - i * .27;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, h, 6), i % 2 ? white : red);
    seg.position.y = cy + h / 2; seg.castShadow = true; g.add(seg);
    for (let j = 0; j < 2; j++) {
      const arm = box(3.4, .14, .14, metalMat, 0, cy + 2 + j * 3, 0, g);
      arm.rotation.y = j ? Math.PI / 2 : 0;
    }
    cy += h;
  }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(.55, 7, 6), redGlowMat);
  beacon.position.y = cy + .3; g.add(beacon);
  const glow = new THREE.PointLight(0xff3d32, 28, 50, 2); glow.position.y = cy + .3; g.add(glow);
  box(7, 4, 7, new THREE.MeshLambertMaterial({ color: 0x58666e }), 0, 2, 5, g);
  box(7.5, .5, 7.5, snowMat, 0, 4.2, 5, g);
  colliders.push({ minX: TOWER.x - 4.5, maxX: TOWER.x + 4.5, minZ: TOWER.z - 1.5, maxZ: TOWER.z + 10 });
}

/* pass sign */
{
  const y = ringHeight(-Math.PI / 2);
  const g = new THREE.Group(); g.position.set(13.5, y, -300); scene.add(g);
  for (const x of [-3.2, 3.2]) box(.3, 4.2, .3, darkMat, x, 2.1, 0, g);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 3.2), new THREE.MeshBasicMaterial({ map: makeSignTexture(['RIDGE PASS', 'ALT 1,840 M · CHAINS ADVISED'], '#153a46', '#e3f7f5', 640, 200), side: THREE.DoubleSide }));
  sign.position.set(0, 4.2, 0); g.add(sign);
  box(9.8, .35, .5, snowMat, 0, 5.9, 0, g);
}

/* ------------------------------------------------------------------ */
/* Trees, rocks, streetlights                                          */
/* ------------------------------------------------------------------ */

const treeData = [];
{
  // park pines
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * TAU + .25;
    const rad = 20 + (i % 3) * 1.4;
    treeData.push({ x: PARK.x + Math.cos(a) * rad, z: PARK.z + Math.sin(a) * rad, y: 0, s: .85 + (i % 4) * .1, r: a });
  }
  // pines lining the mountain pass
  for (let i = 0; i < 54; i++) {
    const a = i / 54 * TAU + .11;
    const rad = i % 2 ? 276 : 326;
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    if (Math.abs(x) < 12 || Math.abs(z) < 12) continue;
    if (terrainSlope(x, z) > 1.6) continue;
    treeData.push({ x, z, y: terrainHeight(x, z), s: .72 + (i % 5) * .12, r: a * 3.1 });
  }
  // mountain pines
  const rand = mulberry32(77331);
  for (let i = 0; i < 900 && treeData.length < 480; i++) {
    const a = rand() * TAU;
    const rad = 205 + rand() * 250;
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    const rr = Math.hypot(x, z);
    if (Math.abs(rr - RING_R) < 14) continue;
    if ((Math.abs(x) < 11 || Math.abs(z) < 11) && rr > 172 && rr < 310) continue;
    if (terrainSlope(x, z) > 1.45) continue;
    treeData.push({ x, z, y: terrainHeight(x, z), s: .65 + rand() * 1.0, r: rand() * TAU });
  }
}
{
  const trunkGeo = new THREE.CylinderGeometry(.18, .3, 3.2, 5);
  const lowGeo = new THREE.ConeGeometry(2.25, 6.0, 6);
  const highGeo = new THREE.ConeGeometry(1.5, 4.4, 6);
  const tipGeo = new THREE.ConeGeometry(.92, 2.3, 6);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4b382d });
  const leafMat = new THREE.MeshLambertMaterial({ color: 0x285657 });
  const leafDark = new THREE.MeshLambertMaterial({ color: 0x1d4448 });
  const meshes = [
    [trunkGeo, trunkMat, 1.55, 0], [lowGeo, leafDark, 4.0, 0],
    [highGeo, leafMat, 6.55, 0], [tipGeo, snowMat, 7.85, 0]
  ].map(([geo, mat]) => {
    const m = new THREE.InstancedMesh(geo, mat, treeData.length);
    m.castShadow = !isCoarse; m.instanceMatrix.setUsage(THREE.StaticDrawUsage); scene.add(m); return m;
  });
  const dummy = new THREE.Object3D();
  treeData.forEach((t, i) => {
    dummy.rotation.set(0, t.r, 0);
    dummy.scale.setScalar(t.s);
    meshes.forEach((mesh, k) => {
      dummy.position.set(t.x, t.y + [1.55, 4.0, 6.55, 7.85][k] * t.s, t.z);
      dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
    });
  });
  meshes.forEach(m => m.instanceMatrix.needsUpdate = true);
}

/* rocks */
{
  const rand = mulberry32(4412);
  const list = [];
  for (let i = 0; i < 160; i++) {
    const a = rand() * TAU, rad = 215 + rand() * 250;
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    if (Math.abs(Math.hypot(x, z) - RING_R) < 13) continue;
    if ((Math.abs(x) < 10 || Math.abs(z) < 10) && Math.hypot(x, z) < 310) continue;
    list.push({ x, z, y: terrainHeight(x, z), s: .6 + rand() * 2.7, r: rand() * TAU });
  }
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const mat = new THREE.MeshLambertMaterial({ color: 0x6b7880, flatShading: true });
  const inst = new THREE.InstancedMesh(geo, mat, list.length);
  inst.castShadow = !isCoarse; inst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  list.forEach((r, i) => {
    dummy.position.set(r.x, r.y + r.s * .28, r.z);
    dummy.rotation.set(r.r, r.r * 1.7, r.r * .4);
    dummy.scale.set(r.s, r.s * .7, r.s);
    dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix);
  });
  inst.instanceMatrix.needsUpdate = true; scene.add(inst);
}

/* street lights (instanced) + a few warm pools of light */
{
  const poleMats = [], lampMats = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
  const lampSpots = [];
  for (let i = 0; i < ROAD_COORDS.length; i++) {
    for (let j = 0; j < ROAD_COORDS.length; j++) {
      if ((i + j) % 2 !== 0) continue;
      const x = ROAD_COORDS[i] + 6.6, z = ROAD_COORDS[j] + 6.6;
      p.set(x, 3.2, z); poleMats.push(m4.clone().compose(p, q, s));
      p.set(x, 6.45, z); lampMats.push(m4.clone().compose(p, q, s));
      lampSpots.push([x, z]);
    }
  }
  for (const [x, z] of [[PARK.x - 16, PARK.z - 16], [PARK.x + 16, PARK.z + 16]]) {
    p.set(x, 3.2, z); poleMats.push(m4.clone().compose(p, q, s));
    p.set(x, 6.45, z); lampMats.push(m4.clone().compose(p, q, s));
  }
  const poleGeo = new THREE.CylinderGeometry(.1, .16, 6.4, 5);
  const poleInst = new THREE.InstancedMesh(poleGeo, metalMat, poleMats.length);
  poleMats.forEach((m, i) => poleInst.setMatrixAt(i, m)); poleInst.instanceMatrix.needsUpdate = true; poleInst.castShadow = !isCoarse; scene.add(poleInst);
  const lampGeo = new THREE.BoxGeometry(.9, .3, .9);
  const lampInst = new THREE.InstancedMesh(lampGeo, warmMat, lampMats.length);
  lampMats.forEach((m, i) => lampInst.setMatrixAt(i, m)); lampInst.instanceMatrix.needsUpdate = true; scene.add(lampInst);

  for (const [x, z] of [[0, 0], [60, 0], [-60, 0], [0, 60], [0, -60], [PARK.x, PARK.z]]) {
    const pl = new THREE.PointLight(0xffd49b, 38, 34, 2);
    pl.position.set(x, 6.0, z); scene.add(pl);
  }
}

/* ------------------------------------------------------------------ */
/* Snow                                                                */
/* ------------------------------------------------------------------ */

const SNOW_COUNT = isCoarse ? 1400 : 2300;
const snowPos = new Float32Array(SNOW_COUNT * 3);
const snowFall = new Float32Array(SNOW_COUNT);
const snowDriftX = new Float32Array(SNOW_COUNT);
const snowDriftZ = new Float32Array(SNOW_COUNT);
const startPos = new THREE.Vector3(0, 0, 130);
{
  const rand = mulberry32(880);
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPos[i * 3] = startPos.x + (rand() - .5) * 150;
    snowPos[i * 3 + 1] = startPos.y + rand() * 55;
    snowPos[i * 3 + 2] = startPos.z + (rand() - .5) * 150;
    snowFall[i] = 3.2 + rand() * 5.5;
    snowDriftX[i] = (rand() - .5) * 2.4;
    snowDriftZ[i] = (rand() - .5) * 2.4;
  }
}
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snowPoints = new THREE.Points(snowGeo, new THREE.PointsMaterial({
  color: 0xffffff, size: isCoarse ? .55 : .42, sizeAttenuation: true,
  transparent: true, opacity: .88, depthWrite: false, fog: true
}));
snowPoints.frustumCulled = false;
scene.add(snowPoints);

/* ------------------------------------------------------------------ */
/* Car                                                                 */
/* ------------------------------------------------------------------ */

const car = new THREE.Group();
scene.add(car);

const carState = {
  pos: startPos.clone(), yaw: 0, speed: 0, steer: 0, shake: 0, bumpCd: 0
};
const wheels = [];

{
  const paint = new THREE.MeshLambertMaterial({ color: 0xc74d56 });
  const paintDark = new THREE.MeshLambertMaterial({ color: 0x8d303b });
  const glass = new THREE.MeshLambertMaterial({ color: 0x203b4c, emissive: 0x0b1a24, emissiveIntensity: .4 });
  const tire = new THREE.MeshLambertMaterial({ color: 0x141b20 });
  const chrome = new THREE.MeshLambertMaterial({ color: 0x9baab0 });

  box(2.15, .52, 4.4, paint, 0, .72, 0, car);
  box(1.92, .34, 4.25, paintDark, 0, .42, 0, car);
  box(1.98, .32, 1.45, paint, 0, 1.04, -1.48, car);
  box(1.82, .2, 1.1, snowMat, 0, 1.22, -1.42, car);
  box(1.72, .72, 1.95, glass, 0, 1.25, .35, car);
  box(1.48, .15, 1.55, snowMat, 0, 1.66, .34, car);
  box(1.78, .12, .18, chrome, 0, .62, -2.22, car);
  box(1.8, .16, .22, paintDark, 0, .54, 2.23, car);
  // mirrors
  box(.26, .16, .42, paintDark, -1.04, 1.25, -.35, car);
  box(.26, .16, .42, paintDark, 1.04, 1.25, -.35, car);
  // headlights / tail lights
  for (const x of [-.66, .66]) {
    box(.4, .2, .08, warmMat, x, .78, -2.24, car, false);
    box(.36, .15, .07, redGlowMat, x, .76, 2.25, car, false);
  }
  // roof rack
  box(.12, .1, 1.2, metalMat, -.62, 1.78, .3, car);
  box(.12, .1, 1.2, metalMat, .62, 1.78, .3, car);

  const wheelGeo = new THREE.CylinderGeometry(.43, .43, .36, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(.17, .17, .38, 8);
  hubGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz, front] of [[-1.02, -1.38, true], [1.02, -1.38, true], [-1.02, 1.38, false], [1.02, 1.38, false]]) {
    const g = new THREE.Group(); g.position.set(wx, .44, wz); car.add(g);
    const wheel = new THREE.Mesh(wheelGeo, tire); wheel.castShadow = true; g.add(wheel);
    const hub = new THREE.Mesh(hubGeo, chrome); wheel.add(hub);
    wheels.push({ g, wheel, front });
  }

  car.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  car.position.copy(startPos);

  const headlight = new THREE.SpotLight(0xffe3b4, 260, 72, Math.PI / 6.5, .7, 1.45);
  headlight.position.set(0, .95, -1.7);
  const target = new THREE.Object3D(); target.position.set(0, .1, -36);
  car.add(target); headlight.target = target; car.add(headlight);
}

/* ------------------------------------------------------------------ */
/* Minimap                                                             */
/* ------------------------------------------------------------------ */

const mapCanvas = document.getElementById('map');
const mapCtx = mapCanvas.getContext('2d');
const MAP_SIZE = 256;
const MAP_EXTENT = 520;
const mapBase = document.createElement('canvas'); mapBase.width = mapBase.height = MAP_SIZE;
const worldToMap = v => (v + MAP_EXTENT) / (MAP_EXTENT * 2) * MAP_SIZE;
{
  const g = mapBase.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 20, 128, 128, 128);
  grad.addColorStop(0, '#dce9ec'); grad.addColorStop(.55, '#cad9de'); grad.addColorStop(.76, '#aebfc6'); grad.addColorStop(1, '#778a94');
  g.fillStyle = grad; g.fillRect(0, 0, MAP_SIZE, MAP_SIZE);
  // contour rings
  g.strokeStyle = 'rgba(88,111,123,.22)'; g.lineWidth = 1;
  for (const rad of [215, 255, 300, 345, 390, 440]) {
    g.beginPath(); g.arc(128, 128, rad / MAP_EXTENT * 128, 0, TAU); g.stroke();
  }
  // city snow pad
  g.fillStyle = '#d3e2e6';
  g.fillRect(worldToMap(-188), worldToMap(-188), worldToMap(188) - worldToMap(-188), worldToMap(188) - worldToMap(-188));
  // city roads
  g.strokeStyle = '#596d79'; g.lineWidth = 2.4;
  for (const c of ROAD_COORDS) {
    g.beginPath(); g.moveTo(worldToMap(-180), worldToMap(c)); g.lineTo(worldToMap(180), worldToMap(c)); g.stroke();
    g.beginPath(); g.moveTo(worldToMap(c), worldToMap(-180)); g.lineTo(worldToMap(c), worldToMap(180)); g.stroke();
  }
  // mountain road
  g.strokeStyle = '#5b6d78'; g.lineWidth = 2.6;
  g.beginPath(); g.arc(128, 128, RING_R / MAP_EXTENT * 128, 0, TAU); g.stroke();
  for (const sd of spokeDefs) {
    g.beginPath();
    g.moveTo(worldToMap(Math.cos(sd.angle) * 181), worldToMap(Math.sin(sd.angle) * 181));
    g.lineTo(worldToMap(Math.cos(sd.angle) * RING_R), worldToMap(Math.sin(sd.angle) * RING_R));
    g.stroke();
  }
  // buildings
  g.fillStyle = 'rgba(45,64,77,.78)';
  for (const b of buildingFootprints) {
    g.fillRect(worldToMap(b.x - b.w / 2), worldToMap(b.z - b.d / 2), b.w / MAP_EXTENT * 128, b.d / MAP_EXTENT * 128);
  }
  // park
  g.fillStyle = '#9fc8d1'; g.beginPath(); g.arc(worldToMap(PARK.x), worldToMap(PARK.z), 15 / MAP_EXTENT * 128, 0, TAU); g.fill();
  // border
  g.strokeStyle = 'rgba(230,248,249,.65)'; g.lineWidth = 2; g.strokeRect(1, 1, MAP_SIZE - 2, MAP_SIZE - 2);
}

/* ------------------------------------------------------------------ */
/* UI / audio / input                                                  */
/* ------------------------------------------------------------------ */

const ui = {
  zone: document.getElementById('zone'),
  zoneSub: document.getElementById('zoneSub'),
  alt: document.getElementById('alt'),
  found: document.getElementById('found'),
  speed: document.getElementById('speed'),
  gear: document.getElementById('gear'),
  surface: document.getElementById('surface'),
  toast: document.getElementById('toast'),
  pause: document.getElementById('pause'),
  start: document.getElementById('start'),
  pauseBtn: document.getElementById('pauseBtn'),
  mapTag: document.getElementById('mapTag')
};

let started = false, running = false, paused = false;
let discovered = new Set();
try { discovered = new Set(JSON.parse(localStorage.getItem('snowline88.landmarks') || '[]')); } catch (e) {}
let toastTimer = 0;
function toast(msg, time = 2700) {
  ui.toast.textContent = msg; ui.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('show'), time);
}
function updateLandmarks() {
  ui.found.textContent = discovered.size;
  ui.mapTag.textContent = `LANDMARKS ${discovered.size} / 4`;
  try { localStorage.setItem('snowline88.landmarks', JSON.stringify([...discovered])); } catch (e) {}
}
updateLandmarks();

/* audio */
let audioCtx = null, masterGain = null, engineOsc = null, engineGain = null, windGain = null, muted = false;
function initAudio() {
  if (audioCtx) { audioCtx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    audioCtx = new AC();
    masterGain = audioCtx.createGain(); masterGain.gain.value = .52; masterGain.connect(audioCtx.destination);
    engineOsc = audioCtx.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 38;
    const lp = audioCtx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180; lp.Q.value = 2;
    engineGain = audioCtx.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(lp); lp.connect(engineGain); engineGain.connect(masterGain); engineOsc.start();
    const buf = audioCtx.createBuffer(1, audioCtx.sampleRate * 2, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = audioCtx.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = audioCtx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 950; bp.Q.value = .55;
    windGain = audioCtx.createGain(); windGain.gain.value = 0;
    src.connect(bp); bp.connect(windGain); windGain.connect(masterGain); src.start();
  } catch (e) { audioCtx = null; }
}
function updateAudio() {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  const active = running && !paused;
  const sp = Math.abs(carState.speed);
  engineGain.gain.setTargetAtTime(active ? .018 + sp * .00055 : 0, t, .1);
  engineOsc.frequency.setTargetAtTime(34 + sp * 3.05, t, .09);
  windGain.gain.setTargetAtTime(active ? Math.min(.055, sp * .00075) : 0, t, .25);
}
function thud() {
  if (!audioCtx || muted) return;
  const t = audioCtx.currentTime;
  const o = audioCtx.createOscillator(); o.type = 'triangle';
  o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(38, t + .18);
  const g = audioCtx.createGain(); g.gain.setValueAtTime(.14, t); g.gain.exponentialRampToValueAtTime(.001, t + .24);
  o.connect(g); g.connect(masterGain); o.start(t); o.stop(t + .25);
}
function toggleMute() {
  muted = !muted;
  if (masterGain) masterGain.gain.setTargetAtTime(muted ? 0 : .52, audioCtx.currentTime, .04);
  toast(muted ? 'SOUND OFF' : 'SOUND ON', 1300);
}

/* input */
const input = { forward: false, back: false, left: false, right: false, brake: false };
const keyMap = {
  arrowup: 'forward', w: 'forward', arrowdown: 'back', s: 'back',
  arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', ' ': 'brake'
};
function clearInput() { for (const k in input) input[k] = false; }
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (keyMap[k]) { input[keyMap[k]] = true; e.preventDefault(); }
  if (e.repeat) return;
  if (k === 'p' || k === 'escape') { togglePause(); e.preventDefault(); }
  if (k === 'c' && started && !paused) cycleCamera();
  if (k === 'r' && started) resetCar();
  if (k === 'm') toggleMute();
});
addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  if (keyMap[k]) { input[keyMap[k]] = false; e.preventDefault(); }
});
addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', () => { if (document.hidden && running) setPaused(true); });

document.querySelectorAll('.tbtn').forEach(btn => {
  const act = btn.dataset.act;
  const on = e => { e.preventDefault(); input[act] = true; try { btn.setPointerCapture(e.pointerId); } catch (err) {} };
  const off = e => { e.preventDefault(); input[act] = false; };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('lostpointercapture', off);
  btn.addEventListener('contextmenu', e => e.preventDefault());
});

/* start / pause */
function startGame() {
  if (started) return;
  started = true; running = true; paused = false;
  document.body.classList.add('playing');
  ui.start.classList.add('hidden');
  initAudio();
  if (audioCtx) audioCtx.resume();
  toast('WELCOME TO SNOWLINE · CHECK THE MAP FOR LANDMARKS', 3400);
}
document.getElementById('go').addEventListener('click', startGame);
function setPaused(value) {
  if (!started) return;
  paused = value;
  clearInput();
  ui.pause.classList.toggle('hidden', !paused);
  ui.pauseBtn.textContent = paused ? '▶' : 'II';
}
function togglePause() { if (started) setPaused(!paused); }
ui.pauseBtn.addEventListener('click', togglePause);
document.getElementById('resume').addEventListener('click', () => setPaused(false));
document.getElementById('restart').addEventListener('click', () => { resetCar(); setPaused(false); });

let camMode = 0;
const camModeNames = ['CHASE', 'WIDE', 'HOOD'];
function cycleCamera() {
  camMode = (camMode + 1) % 3;
  toast('CAMERA · ' + camModeNames[camMode], 1100);
}

function resetCar(announce = true) {
  carState.pos.set(startPos.x, 0, startPos.z);
  carState.yaw = 0; carState.speed = 0; carState.steer = 0; carState.shake = 0;
  car.position.set(startPos.x, terrainHeight(startPos.x, startPos.z) + .05, startPos.z);
  car.quaternion.identity();
  clearInput();
  if (announce) toast('RETURNED TO SOUTHSIDE', 1600);
}

/* ------------------------------------------------------------------ */
/* Driving                                                             */
/* ------------------------------------------------------------------ */

function isPaved(x, z) {
  const r = Math.hypot(x, z);
  if (r < 188) {
    for (const c of ROAD_COORDS) {
      if (Math.abs(x - c) < 5.6 || Math.abs(z - c) < 5.6) return true;
    }
  }
  if (Math.abs(r - RING_R) < 6.2) return true;
  if ((Math.abs(x) < 6.2 || Math.abs(z) < 6.2) && r > 175 && r < 307) return true;
  return false;
}
function inParkRink(x, z) { return Math.hypot(x - PARK.x, z - PARK.z) < 13.4; }

function collideBuildings() {
  const R = 1.55;
  let hit = false;
  for (const b of colliders) {
    const cx = clamp(carState.pos.x, b.minX, b.maxX);
    const cz = clamp(carState.pos.z, b.minZ, b.maxZ);
    let dx = carState.pos.x - cx, dz = carState.pos.z - cz;
    let d2 = dx * dx + dz * dz;
    if (d2 < R * R) {
      if (d2 < 0.0001) {
        dx = carState.pos.x - (b.minX + b.maxX) / 2;
        dz = carState.pos.z - (b.minZ + b.maxZ) / 2;
        if (Math.abs(dx) > Math.abs(dz)) dx = Math.sign(dx) || 1; else dz = Math.sign(dz) || 1;
        d2 = dx * dx + dz * dz;
      }
      const d = Math.sqrt(d2) || 1;
      const push = R - d;
      carState.pos.x += dx / d * push;
      carState.pos.z += dz / d * push;
      hit = true;
    }
  }
  if (hit) {
    if (carState.bumpCd <= 0) {
      carState.speed *= -.16;
      carState.shake = .9;
      carState.bumpCd = .38;
      thud();
    }
  }
}

function updateCar(dt) {
  const throttle = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
  const steerIn = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const paved = isPaved(carState.pos.x, carState.pos.z);
  const onIce = inParkRink(carState.pos.x, carState.pos.z);
  const maxSpeed = onIce ? 31 : paved ? 46 : 37;
  const accel = onIce ? 7 : paved ? 13.5 : 10.5;

  if (throttle > 0) carState.speed += accel * dt * (1 - Math.max(0, carState.speed) / maxSpeed);
  else if (throttle < 0) {
    if (carState.speed > .3) carState.speed -= 22 * dt;
    else carState.speed -= 7.5 * dt;
  } else {
    carState.speed *= 1 - (onIce ? .24 : .62) * dt;
  }
  if (input.brake) carState.speed *= 1 - 2.5 * dt;
  if (!paved) carState.speed -= Math.sign(carState.speed) * Math.min(Math.abs(carState.speed), 1.2 * dt);
  carState.speed = clamp(carState.speed, -11, maxSpeed);

  const speedAbs = Math.abs(carState.speed);
  const steerRate = 1.92 * clamp(speedAbs / 3.6, 0, 1) * (1 - speedAbs / 96);
  const dir = carState.speed >= 0 ? 1 : -1;
  carState.yaw += steerIn * steerRate * dt * dir * (input.brake ? 1.45 : 1);
  carState.steer = damp(carState.steer, steerIn, 12, dt);

  const forward = new THREE.Vector3(-Math.sin(carState.yaw), 0, -Math.cos(carState.yaw));
  carState.pos.x += forward.x * carState.speed * dt;
  carState.pos.z += forward.z * carState.speed * dt;

  collideBuildings();
  const rr = Math.hypot(carState.pos.x, carState.pos.z);
  if (rr > BOUNDARY) {
    const scale = BOUNDARY / rr;
    carState.pos.x *= scale; carState.pos.z *= scale;
    carState.speed *= .5;
  }

  const ground = terrainHeight(carState.pos.x, carState.pos.z);
  car.position.set(carState.pos.x, ground + .05, carState.pos.z);
  const up = terrainNormal(carState.pos.x, carState.pos.z);
  const right = new THREE.Vector3().crossVectors(forward, up).normalize();
  const back = new THREE.Vector3().crossVectors(right, up).normalize();
  const basis = new THREE.Matrix4().makeBasis(right, up, back);
  const targetQ = new THREE.Quaternion().setFromRotationMatrix(basis);
  car.quaternion.slerp(targetQ, 1 - Math.exp(-dt * 11));

  // wheels
  for (const w of wheels) {
    w.wheel.rotation.x -= carState.speed * dt / .43;
    if (w.front) w.g.rotation.y = damp(w.g.rotation.y, carState.steer * .38, 12, dt);
  }

  carState.bumpCd = Math.max(0, carState.bumpCd - dt);
  carState.shake = Math.max(0, carState.shake - dt * 1.8);

  // discovery
  for (const p of POIS) {
    if (!discovered.has(p.id) && Math.hypot(carState.pos.x - p.x, carState.pos.z - p.z) < p.r) {
      discovered.add(p.id);
      updateLandmarks();
      toast('LANDMARK DISCOVERED · ' + p.name, 3000);
      if (discovered.size === POIS.length) setTimeout(() => toast('ALL LANDMARKS FOUND · NICE DRIVING', 3600), 900);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Camera                                                              */
/* ------------------------------------------------------------------ */

const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
let camSnap = true;
function updateCamera(dt) {
  const sp = clamp(Math.abs(carState.speed) / 46, 0, 1);
  const forward = new THREE.Vector3(-Math.sin(carState.yaw), 0, -Math.cos(carState.yaw));
  const desired = new THREE.Vector3();
  const look = new THREE.Vector3();

  if (camMode === 2) {
    desired.copy(car.position).addScaledVector(forward, 1.6);
    desired.y += 1.55;
    look.copy(car.position).addScaledVector(forward, 28);
    look.y += 1.2;
  } else {
    const wide = camMode === 1;
    const back = (wide ? 20 : 12.6) + sp * 3.2;
    const height = (wide ? 10.2 : 5.5) + sp * .7;
    const offset = new THREE.Vector3(0, height, back).applyAxisAngle(Y_AXIS, carState.yaw);
    desired.copy(car.position).add(offset);
    look.copy(car.position).addScaledVector(forward, 7 + sp * 10);
    look.y += 1.35;
  }
  const k = camSnap ? 1 : 1 - Math.exp(-dt * (camMode === 2 ? 22 : 5.4));
  camPos.lerp(desired, k);
  camLook.lerp(look, camSnap ? 1 : 1 - Math.exp(-dt * 8));
  camPos.y = Math.max(camPos.y, terrainHeight(camPos.x, camPos.z) + 1.35);
  camSnap = false;

  camera.position.copy(camPos);
  if (carState.shake > .01) {
    camera.position.x += (Math.random() - .5) * carState.shake * 1.4;
    camera.position.y += (Math.random() - .5) * carState.shake;
    camera.position.z += (Math.random() - .5) * carState.shake * 1.4;
  }
  camera.lookAt(camLook);
  const targetFov = 62 + sp * 9;
  camera.fov = damp(camera.fov, targetFov, 3, dt);
  camera.updateProjectionMatrix();
}

/* ------------------------------------------------------------------ */
/* Snow update / map draw / UI                                         */
/* ------------------------------------------------------------------ */

function updateSnow(dt) {
  const cx = car.position.x, cy = car.position.y, cz = car.position.z;
  for (let i = 0; i < SNOW_COUNT; i++) {
    let x = snowPos[i * 3], y = snowPos[i * 3 + 1], z = snowPos[i * 3 + 2];
    x += snowDriftX[i] * dt; z += snowDriftZ[i] * dt;
    y -= snowFall[i] * dt;
    if (x < cx - 75) x += 150; else if (x > cx + 75) x -= 150;
    if (z < cz - 75) z += 150; else if (z > cz + 75) z -= 150;
    if (y < cy - 6 || y > cy + 64) {
      y = cy + 20 + Math.random() * 38;
      x = cx + (Math.random() - .5) * 150;
      z = cz + (Math.random() - .5) * 150;
    }
    snowPos[i * 3] = x; snowPos[i * 3 + 1] = y; snowPos[i * 3 + 2] = z;
  }
  snowGeo.attributes.position.needsUpdate = true;
}

function zoneName() {
  const x = carState.pos.x, z = carState.pos.z;
  const r = Math.hypot(x, z);
  if (Math.hypot(x - PARK.x, z - PARK.z) < 30) return 'FROZEN PARK';
  if (r < 55) return 'CITY CENTER';
  if (r < CITY_RADIUS) {
    if (z > 65) return 'SOUTHSIDE';
    if (z < -65) return 'NORTHSIDE';
    return x > 0 ? 'EAST DISTRICT' : 'WEST DISTRICT';
  }
  if (r < 250) return 'CITY LIMITS';
  if (r < 330) return 'MOUNTAIN PASS';
  if (r < 430) return 'HIGH RIDGE';
  return 'SUMMIT';
}
function surfaceName() {
  if (inParkRink(carState.pos.x, carState.pos.z)) return 'ICE RINK';
  if (isPaved(carState.pos.x, carState.pos.z)) {
    return Math.hypot(carState.pos.x, carState.pos.z) < CITY_RADIUS ? 'CITY ASPHALT' : 'PASS ROAD';
  }
  return 'POWDER SNOW';
}

function drawMap() {
  mapCtx.clearRect(0, 0, MAP_SIZE, MAP_SIZE);
  mapCtx.drawImage(mapBase, 0, 0);
  // POIs
  for (const p of POIS) {
    const x = worldToMap(p.x), y = worldToMap(p.z);
    mapCtx.beginPath(); mapCtx.arc(x, y, 4.2, 0, TAU);
    mapCtx.fillStyle = discovered.has(p.id) ? '#ffd166' : '#f3fbfc';
    mapCtx.fill(); mapCtx.lineWidth = 1.5; mapCtx.strokeStyle = '#263b48'; mapCtx.stroke();
    if (discovered.has(p.id)) { mapCtx.beginPath(); mapCtx.arc(x, y, 1.7, 0, TAU); mapCtx.fillStyle = '#263b48'; mapCtx.fill(); }
  }
  // player
  const px = worldToMap(carState.pos.x), py = worldToMap(carState.pos.z);
  mapCtx.save(); mapCtx.translate(px, py); mapCtx.rotate(-carState.yaw);
  mapCtx.fillStyle = 'rgba(120,227,196,.16)';
  mapCtx.beginPath(); mapCtx.moveTo(0, 0); mapCtx.lineTo(-15, -26); mapCtx.lineTo(15, -26); mapCtx.closePath(); mapCtx.fill();
  mapCtx.beginPath(); mapCtx.moveTo(0, -8); mapCtx.lineTo(5.5, 6); mapCtx.lineTo(0, 3.5); mapCtx.lineTo(-5.5, 6); mapCtx.closePath();
  mapCtx.fillStyle = '#ff5b60'; mapCtx.fill(); mapCtx.lineWidth = 1.4; mapCtx.strokeStyle = '#fff7ed'; mapCtx.stroke();
  mapCtx.restore();
}

let uiTimer = 0;
function updateUI(dt) {
  uiTimer -= dt;
  if (uiTimer > 0) return;
  uiTimer = .075;
  const kmh = Math.round(Math.abs(carState.speed) * 3.6);
  ui.speed.textContent = String(kmh).padStart(3, '0');
  ui.gear.textContent = carState.speed < -.4 ? 'R' : Math.abs(carState.speed) < .4 ? 'N' : 'D';
  ui.zone.textContent = zoneName();
  ui.alt.textContent = Math.round(1240 + car.position.y * 7.8).toLocaleString('en-US');
  ui.surface.textContent = surfaceName();
  drawMap();
}

/* ------------------------------------------------------------------ */
/* Main loop                                                           */
/* ------------------------------------------------------------------ */

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (running && !paused) updateCar(dt);
  updateCamera(dt);
  updateSnow(dt);
  updateUI(dt);
  updateAudio();

  sun.position.set(car.position.x - 85, car.position.y + 155, car.position.z + 72);
  sun.target.position.copy(car.position);
  sun.target.updateMatrixWorld();

  renderer.render(scene, camera);
}

resetCar(false);
updateCamera(1);
updateUI(1);
requestAnimationFrame(frame);

/* debug hook used by automated capture */
window.__snowline = {
  carState,
  teleport(x, z, yaw = 0) {
    carState.pos.set(x, 0, z); carState.yaw = yaw; carState.speed = 0;
    car.position.set(x, terrainHeight(x, z) + .05, z);
    car.quaternion.identity(); camSnap = true;
  },
  start() { startGame(); },
  setPaused
};
