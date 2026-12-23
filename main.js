import * as THREE from 'three';
import { CollisionSystem } from './collision.js';
import { AudioManager } from './audio.js';
import { WeaponSystem, WEAPON_CONFIG } from './weapons.js';
import { HUD } from './ui-hud.js';

const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87a9c9);
scene.fog = new THREE.Fog(0x87a9c9, 35, 130);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 220);
camera.rotation.order = 'YXZ';
scene.add(camera);
scene.add(new THREE.HemisphereLight(0xffffff, 0x475569, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.3);
sun.position.set(30, 50, 20);
scene.add(sun);

const BASE_SPAWNS = {
  blue: { pos: new THREE.Vector3(-12, 1.2, -4), yaw: -Math.PI / 2 },
  red:  { pos: new THREE.Vector3(12,  1.2,  4), yaw:  Math.PI / 2 }
};
const HAT_OPTIONS = ['none', 'cap', 'beanie', 'helmet', 'crown'];
const HAT_LABELS = { none: 'Şapkasız', cap: 'Kasket', beanie: 'Bere', helmet: 'Taktik Kask', crown: 'Taç' };
const STORAGE_KEY = 'fps_mobile_settings_v1';

const matchState = {
  playerName: 'Oyuncu',
  team: 'blue',
  hat: 'cap',
  weather: 'clear',
  targetScore: 10,
  scores: { blue: 0, red: 0 },
  ended: false,
  isHost: true
};

const player = {
  pos: BASE_SPAWNS.blue.pos.clone(),
  vel: new THREE.Vector3(),
  yaw: BASE_SPAWNS.blue.yaw,
  pitch: 0,
  onGround: false,
  hp: 100,
  score: 0,
  respawnY: -15,
  speedWalk: 4.5,
  speedRun: 7,
  jumpVel: 5.6,
  gravity: -16,
  eyeHeight: 1.65,
  radius: 0.3,
  joyX: 0,
  joyY: 0,
  shake: 0,
  weaponId: 'glock',
  spawnSlot: 0
};

let wallBoxes = [];
let collision = new CollisionSystem(scene, [], null, player.respawnY);
let mapMeshes = [];
let mapLoaded = false;

// ---------- TELEFONA GÖRE AYAR KAYDI ----------
function loadSavedSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function saveMobileSettings() {
  try {
    const payload = {
      playerName: matchState.playerName,
      team: matchState.team,
      hat: matchState.hat,
      weather: matchState.weather,
      sensitivity: hud?.settings?.sensitivity ?? 1,
      aimAssist: hud?.settings?.aimAssist ?? true
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (_) {}
}

// ---------- SES MOTORU (GİRİŞTE TAM SESSİZ) ----------
const audio = new AudioManager();
window.__fpsAudio = audio;
const bootAt = performance.now();
let sfxCtx = null, globalVolume = 0.9, lastSfxTime = 0, userInteracted = false;
const soundBuffers = { glock: null, akm: null };
let soundLoadStarted = false;

if (audio) {
  ['playShoot', 'playShot', 'playGun'].forEach((fn) => {
    if (typeof audio[fn] === 'function') {
      const orig = audio[fn].bind(audio);
      audio[fn] = (...a) => (!userInteracted || performance.now() - bootAt < 1200 ? undefined : orig(...a));
    }
  });
}

async function loadBuf(urls, key) {
  if (!sfxCtx || soundBuffers[key]) return;
  for (const u of urls) {
    try {
      const r = await fetch(u);
      if (!r.ok) continue;
      soundBuffers[key] = await sfxCtx.decodeAudioData(await r.arrayBuffer());
      return;
    } catch (_) {}
  }
}

function unlockAudio() {
  if (!userInteracted) return;
  try { audio?.unlock?.(); } catch (_) {}
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!sfxCtx) sfxCtx = new AC();
  if (sfxCtx.state === 'suspended') sfxCtx.resume().catch(() => {});
  if (!soundLoadStarted) {
    soundLoadStarted = true;
    loadBuf(['./glockses.mp3'], 'glock');
    loadBuf(['./akmses.mp3', './akm.mp3'], 'akm');
  }
}

['pointerdown', 'touchstart', 'keydown'].forEach((ev) =>
  window.addEventListener(ev, () => { userInteracted = true; unlockAudio(); }, { passive: true })
);

function playGunSound(weaponId = 'glock', scale = 1) {
  if (!userInteracted || performance.now() - bootAt < 1200) return;
  if (!sfxCtx || sfxCtx.state !== 'running') return;
  const nowMs = performance.now();
  if (nowMs - lastSfxTime < (weaponId === 'akm' ? 85 : 65)) return;
  lastSfxTime = nowMs;
  const vol = Math.max(0.08, Math.min(1, globalVolume * scale));
  const key = weaponId === 'akm' ? 'akm' : weaponId === 'glock' ? 'glock' : null;
  if (key && soundBuffers[key]) {
    const src = sfxCtx.createBufferSource(), g = sfxCtx.createGain();
    src.buffer = soundBuffers[key]; g.gain.value = vol;
    src.connect(g); g.connect(sfxCtx.destination); src.start();
    return;
  }
  const now = sfxCtx.currentTime, len = weaponId === 'akm' ? 0.2 : 0.1;
  const buf = sfxCtx.createBuffer(1, Math.floor(sfxCtx.sampleRate * len), sfxCtx.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ch.length * 0.25));
  const src = sfxCtx.createBufferSource(), flt = sfxCtx.createBiquadFilter(), g = sfxCtx.createGain();
  src.buffer = buf; flt.type = 'lowpass'; flt.frequency.value = weaponId === 'akm' ? 1100 : 2400;
  g.gain.setValueAtTime(0.6 * vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + len);
  src.connect(flt); flt.connect(g); g.connect(sfxCtx.destination); src.start(now);
}

// ---------- KAN EFEKTİ ----------
const bloodBursts = [];
function spawnBloodEffect(point, normal = null) {
  const count = 18;
  const positions = new Float32Array(count * 3);
  const velocities = [];
  const baseDir = normal ? normal.clone().normalize() : new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = point.x;
    positions[i * 3 + 1] = point.y;
    positions[i * 3 + 2] = point.z;
    const v = new THREE.Vector3(
      baseDir.x + (Math.random() - 0.5) * 2.4,
      Math.max(0.2, baseDir.y + (Math.random() - 0.3) * 1.8),
      baseDir.z + (Math.random() - 0.5) * 2.4
    ).multiplyScalar(1.8 + Math.random() * 3.2);
    velocities.push(v);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({ color: 0xb91c1c, size: 0.14, transparent: true, opacity: 0.95, depthWrite: false });
  const pts = new THREE.Points(geo, mat);
  scene.add(pts);
  bloodBursts.push({ pts, geo, mat, velocities, age: 0, maxAge: 0.55 });
}

function updateBloodEffects(dt) {
  for (let i = bloodBursts.length - 1; i >= 0; i--) {
    const b = bloodBursts[i];
    b.age += dt;
    if (b.age >= b.maxAge) {
      scene.remove(b.pts); b.geo.dispose(); b.mat.dispose();
      bloodBursts.splice(i, 1);
      continue;
    }
    const arr = b.geo.attributes.position.array;
    for (let j = 0; j < b.velocities.length; j++) {
      b.velocities[j].y -= 9.8 * dt;
      arr[j * 3] += b.velocities[j].x * dt;
      arr[j * 3 + 1] += b.velocities[j].y * dt;
      arr[j * 3 + 2] += b.velocities[j].z * dt;
    }
    b.geo.attributes.position.needsUpdate = true;
    b.mat.opacity = Math.max(0, 1 - b.age / b.maxAge);
  }
}

// ---------- YÜZ KAPLAMASI (GALERİ + YEDEK) ----------
function makeFallbackFaceTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#eab692'; ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#111827'; ctx.fillRect(28, 44, 22, 14); ctx.fillRect(78, 44, 22, 14); ctx.fillRect(46, 86, 36, 10);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

let faceTexture = makeFallbackFaceTexture();
let customFaceDataUrl = null;
const faceListeners = new Set();

function applyFaceFromDataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = 192; c.height = 192;
    const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, 192, 192);
    const smallUrl = c.toDataURL('image/jpeg', 0.65);
    customFaceDataUrl = smallUrl;
    try { localStorage.setItem('fps_custom_face_v1', smallUrl); } catch (_) {}
    const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.flipY = true; t.needsUpdate = true;
    faceTexture = t;
    faceListeners.forEach((fn) => fn(t));
    broadcastNet({ type: 'face', peerId: peer?.id || '', dataUrl: smallUrl });
  };
  img.src = dataUrl;
}

(() => {
  try {
    const saved = localStorage.getItem('fps_custom_face_v1');
    if (saved) { applyFaceFromDataUrl(saved); return; }
  } catch (_) {}
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => {
    const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.flipY = true; t.needsUpdate = true;
    faceTexture = t; faceListeners.forEach((fn) => fn(t));
  };
  img.onerror = () => {};
  img.src = './IMG_9419.jpeg';
})();

// ---------- KİŞİYE ÖZEL HAVA DURUMU (KAMERAYA BAĞLI) ----------
const weatherCount = 1500;
const weatherPos = new Float32Array(weatherCount * 3);
for (let i = 0; i < weatherCount; i++) {
  weatherPos[i * 3] = (Math.random() - 0.5) * 28;
  weatherPos[i * 3 + 1] = (Math.random() - 0.35) * 16;
  weatherPos[i * 3 + 2] = -2 - Math.random() * 26;
}
const weatherGeo = new THREE.BufferGeometry();
weatherGeo.setAttribute('position', new THREE.BufferAttribute(weatherPos, 3));
const weatherMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.24, transparent: true, opacity: 0.88, depthWrite: false });
const weatherPoints = new THREE.Points(weatherGeo, weatherMat);
weatherPoints.visible = false;
weatherPoints.renderOrder = 40;
camera.add(weatherPoints);

function setWeatherMode(mode) {
  matchState.weather = ['clear', 'snow', 'rain'].includes(mode) ? mode : 'clear';
  saveMobileSettings();
  if (matchState.weather === 'clear') {
    weatherPoints.visible = false; scene.background = new THREE.Color(0x87a9c9); scene.fog = new THREE.Fog(0x87a9c9, 35, 130);
  } else if (matchState.weather === 'snow') {
    weatherPoints.visible = true; weatherMat.color.setHex(0xf8fafc); weatherMat.size = 0.28;
    scene.background = new THREE.Color(0xcbd5e1); scene.fog = new THREE.Fog(0xcbd5e1, 22, 95);
  } else {
    weatherPoints.visible = true; weatherMat.color.setHex(0x93c5fd); weatherMat.size = 0.14;
    scene.background = new THREE.Color(0x475569); scene.fog = new THREE.Fog(0x475569, 20, 85);
  }
}

function updateWeather(dt) {
  if (!weatherPoints.visible) return;
  const pos = weatherGeo.attributes.position.array;
  const speedY = matchState.weather === 'rain' ? 28 : 5.5;
  for (let i = 0; i < weatherCount; i++) {
    pos[i * 3 + 1] -= speedY * dt;
    if (matchState.weather === 'snow') pos[i * 3] += Math.sin(performance.now() * 0.002 + i) * 0.025;
    if (pos[i * 3 + 1] < -6) {
      pos[i * 3] = (Math.random() - 0.5) * 28;
      pos[i * 3 + 1] = 8 + Math.random() * 5;
      pos[i * 3 + 2] = -2 - Math.random() * 26;
    }
  }
  weatherGeo.attributes.position.needsUpdate = true;
}

// ---------- HARİTA & ORTA AÇIK DUVAR ÇARPIŞMASI ----------
function groundAt(pos) {
  const gy = collision?.sampleGround?.(pos, mapMeshes);
  return typeof gy === 'number' && Number.isFinite(gy) ? gy : null;
}

function pushOutOfWalls(pos, radius = 0.3) {
  for (let i = 0; i < wallBoxes.length; i++) {
    const b = wallBoxes[i];
    if (pos.y + 1.55 < b.min.y || pos.y > b.max.y) continue;
    const cx = Math.max(b.min.x, Math.min(pos.x, b.max.x));
    const cz = Math.max(b.min.z, Math.min(pos.z, b.max.z));
    const dx = pos.x - cx, dz = pos.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < radius * radius) {
      const d = Math.sqrt(d2) || 0.001;
      const push = radius - d;
      pos.x += (dx / d) * push; pos.z += (dz / d) * push;
    }
  }
}

(async () => {
  try {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync('./map.glb');
    scene.add(gltf.scene);
    const colliders = [];
    wallBoxes = [];
    gltf.scene.traverse((o) => { if (o.isMesh) mapMeshes.push(o); });
    const overall = new THREE.Box3().setFromObject(gltf.scene);
    const overallSize = overall.getSize(new THREE.Vector3());
    const center = overall.getCenter(new THREE.Vector3());

    mapMeshes.forEach((m) => {
      m.updateWorldMatrix(true, true);
      const b = new THREE.Box3().setFromObject(m);
      const s = b.getSize(new THREE.Vector3());
      const c = b.getCenter(new THREE.Vector3());
      const coversWholeArena = s.x > overallSize.x * 0.7 && s.z > overallSize.z * 0.7;
      const isFlatFloor = s.y < 1.1;
      const distFromCenter = Math.hypot(c.x - center.x, c.z - center.z);
      const isOuterOrSideWall =
        !coversWholeArena &&
        !isFlatFloor &&
        s.y > 1.8 &&
        Math.min(s.x, s.z) < 2.2 &&
        distFromCenter > Math.min(overallSize.x, overallSize.z) * 0.14;
      if (isOuterOrSideWall) {
        colliders.push(b);
        wallBoxes.push(b);
      }
    });

    collision = new CollisionSystem(
      scene,
      colliders,
      { min: new THREE.Vector3(overall.min.x + 0.5, overall.min.y, overall.min.z + 0.5), max: new THREE.Vector3(overall.max.x - 0.5, overall.max.y + 10, overall.max.z - 0.5) },
      player.respawnY
    );
    const spanX = Math.max(8, (overall.max.x - overall.min.x) * 0.28), midZ = (overall.min.z + overall.max.z) * 0.5;
    const bY = groundAt(new THREE.Vector3(-spanX, overall.max.y, midZ - 4)) ?? (overall.min.y + 1);
    const rY = groundAt(new THREE.Vector3( spanX, overall.max.y, midZ + 4)) ?? (overall.min.y + 1);
    BASE_SPAWNS.blue.pos.set(-spanX, bY + 0.15, midZ - 4);
    BASE_SPAWNS.red.pos.set( spanX, rY + 0.15, midZ + 4);
  } catch (_) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x445544 }));
    g.rotation.x = -Math.PI / 2; scene.add(g); mapMeshes.push(g);
  }
  respawnLocalPlayer();
  mapLoaded = true;
})();

// ---------- İSİM ETİKETİ, KARAKTER, SADECE SİYAH GLOCK & ŞAPKA ----------
function createNameTagSprite(name, team) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.fillRect(10, 10, 236, 44);
  ctx.strokeStyle = team === 'blue' ? '#3b82f6' : '#ef4444';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 236, 44);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((name || 'Oyuncu').slice(0, 14), 128, 33);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat); sp.scale.set(1.3, 0.34, 1); sp.position.set(0, 2.38, 0);
  return sp;
}

function buildHandWeapon(weaponId) {
  const g = new THREE.Group();
  if (weaponId === 'knife') {
    const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.032, 0.075), new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.75 }));
    hilt.position.set(0, 0, 0.03);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.032, 0.145), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.2 }));
    blade.position.set(0, 0, 0.135);
    g.add(hilt, blade); return g;
  }
  if (weaponId === 'glock') {
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.72, roughness: 0.34 });
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.078, 0.27), blackMat); slide.position.set(0, 0.015, 0.135);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.12, 0.072), blackMat); grip.position.set(0, -0.06, 0.02); grip.rotation.x = -0.22;
    g.add(slide, grip); return g;
  }
  const rec = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.56), new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.35 }));
  rec.position.set(0, 0, 0.28);
  const wood = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.08, 0.2), new THREE.MeshStandardMaterial({ color: 0x854d0e, roughness: 0.65 }));
  wood.position.set(0, -0.02, 0.44);
  g.add(rec, wood); return g;
}

function buildHatMesh(hatId, teamColor) {
  const g = new THREE.Group();
  if (!hatId || hatId === 'none') return g;
  const dark = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7 });
  const teamMat = new THREE.MeshStandardMaterial({ color: teamColor, roughness: 0.45, metalness: 0.25 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.8 });
  if (hatId === 'cap') {
    const dome = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.42), teamMat); dome.position.set(0, 0.24, 0);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.04, 0.22), dark); brim.position.set(0, 0.18, 0.26);
    g.add(dome, brim);
  } else if (hatId === 'beanie') {
    const dome = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.22, 0.44), dark); dome.position.set(0, 0.27, 0);
    const pom = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), teamMat); pom.position.set(0, 0.43, 0);
    g.add(dome, pom);
  } else if (hatId === 'helmet') {
    const dome = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.2, 0.48), teamMat); dome.position.set(0, 0.26, 0);
    const earL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.22), dark); earL.position.set(-0.25, 0.16, 0);
    const earR = earL.clone(); earR.position.x = 0.25; g.add(dome, earL, earR);
  } else if (hatId === 'crown') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.4), gold); base.position.set(0, 0.25, 0);
    [[-0.14, 0.14], [0.14, 0.14], [-0.14, -0.14], [0.14, -0.14]].forEach(([x, z]) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.09), gold); p.position.set(x, 0.36, z); g.add(p);
    });
    g.add(base);
  }
  return g;
}

function createSquareCharacter(team, weaponId = 'glock', hatId = 'cap', playerName = 'Oyuncu') {
  const root = new THREE.Group(); root.frustumCulled = false;
  const col = team === 'blue' ? 0x2563eb : 0xef4444;
  const bodyMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.55, side: THREE.DoubleSide });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7, side: THREE.DoubleSide });
  const faceMat = new THREE.MeshBasicMaterial({ map: faceTexture, side: THREE.DoubleSide });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.36), bodyMat); torso.position.y = 1.12;
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.44, 0.4), vestMat); chest.position.y = 1.18;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), bodyMat); head.position.y = 1.68;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), faceMat); face.position.set(0, 1.68, 0.22);
  const nameTag = createNameTagSprite(playerName, team);

  const hatSlot = new THREE.Group(); hatSlot.position.set(0, 1.68, 0); hatSlot.add(buildHatMesh(hatId, col));
  const armR = new THREE.Group(); armR.position.set(0.42, 1.38, 0);
  const armMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.58, 0.22), bodyMat); armMesh.position.set(0, -0.26, 0.04); armR.add(armMesh);
  const handSlot = new THREE.Group(); handSlot.position.set(0, -0.48, 0.12); handSlot.add(buildHandWeapon(weaponId)); armR.add(handSlot);
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.76, 0.26), bodyMat); legL.position.set(-0.17, 0.38, 0);
  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.76, 0.26), bodyMat); legR.position.set(0.17, 0.38, 0);
  const hitBoxMesh = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.4, 1.2), new THREE.MeshBasicMaterial({ visible: false })); hitBoxMesh.position.y = 1.15;

  root.add(torso, chest, head, face, nameTag, hatSlot, armR, legL, legR, hitBoxMesh);
  const onFace = (t) => { faceMat.map = t; faceMat.needsUpdate = true; };
  faceListeners.add(onFace);
  root.userData = { team, weaponId, hatId, hatSlot, handSlot, armR, faceMat, nameTag, recoil: 0, hitBoxMesh, dispose: () => { faceListeners.delete(onFace); nameTag.material.map?.dispose(); nameTag.material.dispose(); } };
  scene.add(root); return root;
}

function setCharacterHat(charRoot, hatId) {
  if (!charRoot || !hatId || charRoot.userData.hatId === hatId) return;
  const col = charRoot.userData.team === 'blue' ? 0x2563eb : 0xef4444;
  charRoot.userData.hatId = hatId; charRoot.userData.hatSlot.clear(); charRoot.userData.hatSlot.add(buildHatMesh(hatId, col));
}

const glockOriginalMats = new WeakMap();
function tintEquippedGlockBlack() {
  if (!weapons?.rigRoot) return;
  const isGlock = weapons.currentId === 'glock';
  weapons.rigRoot.traverse((o) => {
    if (!o.isMesh || !o.material || /skin|hand|arm/i.test(o.name || '')) return;
    if (isGlock) {
      if (!glockOriginalMats.has(o)) glockOriginalMats.set(o, o.material);
      const m = o.material.clone(); m.color.setHex(0x111827); m.metalness = 0.75; m.roughness = 0.32; o.material = m;
    } else if (glockOriginalMats.has(o)) {
      o.material = glockOriginalMats.get(o);
    }
  });
}

// ---------- HUD, ÇANTA, GALERİ YÜZÜ, HAVA & SAĞDA X ÇIKIŞ ----------
const hud = new HUD();
window.__fpsUI = hud;
const savedMobile = loadSavedSettings();
hud.settings = Object.assign({ aimAssist: true, sensitivity: 1 }, savedMobile || {}, hud.settings || {});
if (savedMobile?.playerName) matchState.playerName = savedMobile.playerName;
if (savedMobile?.team === 'red' || savedMobile?.team === 'blue') matchState.team = savedMobile.team;
if (HAT_OPTIONS.includes(savedMobile?.hat)) matchState.hat = savedMobile.hat;
if (['clear', 'snow', 'rain'].includes(savedMobile?.weather)) matchState.weather = savedMobile.weather;

function refreshBagItems() {
  window.__bagItems = Object.keys(WEAPON_CONFIG).map((id) => {
    const inst = weapons.weapons?.[id], cfg = WEAPON_CONFIG[id];
    return { id, name: cfg.displayName, ammo: cfg.isMelee ? '∞' : (inst ? inst.ammo : cfg.magSize), maxAmmo: cfg.isMelee ? '∞' : cfg.magSize };
  });
  window.__currentWeapon = weapons.currentId;
  if (typeof hud.refreshBag === 'function') hud.refreshBag();
  const bagPanel = document.getElementById('bag-panel') || document.querySelector('#bag-modal, .bag-panel');
  const list = bagPanel?.querySelector('#bag-list, .bag-items, ul, div[class*="list"]') || bagPanel;
  if (list && !list.querySelector('[data-bag-btn]')) {
    window.__bagItems.forEach((it) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.dataset.bagBtn = it.id;
      btn.textContent = `${it.name} — ${it.ammo}/${it.maxAmmo}`;
      btn.style.cssText = 'display:block;width:100%;margin:6px 0;padding:10px;border-radius:10px;background:#1e293b;color:#fff;border:1px solid rgba(255,255,255,.18);font-weight:800;text-align:left';
      btn.onclick = () => { weapons.equip?.(it.id); tintEquippedGlockBlack(); refreshBagItems(); hud.closeBag?.(); };
      list.prepend(btn);
    });
  }
}

function continueMatch() {
  resetMatch();
  document.getElementById('match-end-banner')?.classList.add('hidden');
  hud.closeLobby?.();
  broadcastNet({ type: 'rematch', targetScore: matchState.targetScore });
}

function leaveRoomOnly() {
  connections.forEach((c) => { try { c.close(); } catch (_) {} });
  connections.clear();
  remotePlayers.forEach((rp) => { try { rp.mesh.userData?.dispose?.(); scene.remove(rp.mesh); } catch (_) {} });
  remotePlayers.clear();
  try { peer?.destroy(); } catch (_) {}
  peer = null;
  matchState.isHost = true; matchState.ended = false; matchState.scores = { blue: 0, red: 0 };
  hud.updateTeamScores?.(0, 0, matchState.targetScore);
  hud.setRoomStatus?.('Odadan çıkıldı.');
  syncPlayerListUI();
  hud.closeLobby?.();
  document.getElementById('lobby-panel')?.classList?.add('hidden');
}

function wireContinueButtons() {
  const selectors = ['#btn-continue', '#btn-rematch', '#match-end-banner button', '[data-action="continue"]', '[data-action="rematch"]'];
  document.querySelectorAll(selectors.join(',')).forEach((btn) => {
    if (btn.dataset.continueWired) return;
    btn.dataset.continueWired = '1';
    btn.addEventListener('click', (e) => { e.preventDefault(); continueMatch(); });
  });
}

function addTopRightX(container, id, onClick) {
  if (!container || document.getElementById(id)) return;
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  const btn = document.createElement('button');
  btn.id = id; btn.type = 'button'; btn.textContent = '✕';
  btn.style.cssText = 'position:absolute;top:10px;right:10px;z-index:30;width:34px;height:34px;border-radius:8px;background:#7f1d1d;color:#fff;border:1px solid rgba(255,255,255,.25);font-weight:900;font-size:16px;line-height:1;cursor:pointer';
  btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onClick(); });
  container.appendChild(btn);
}

function ensureExtrasUI() {
  const nameInput = document.getElementById('player-name') || document.querySelector('#lobby-panel input[type="text"]');
  if (nameInput && !nameInput.value) nameInput.value = matchState.playerName;
  if (nameInput && nameInput.parentElement && !document.getElementById('hat-select')) {
    const sel = document.createElement('select');
    sel.id = 'hat-select';
    sel.style.cssText = 'padding:8px 10px;border-radius:8px;background:#0f172a;color:#fff;border:1px solid rgba(255,255,255,.2);font-weight:700';
    HAT_OPTIONS.forEach((k) => { const o = document.createElement('option'); o.value = k; o.textContent = HAT_LABELS[k]; if (k === matchState.hat) o.selected = true; sel.appendChild(o); });
    sel.addEventListener('change', () => { matchState.hat = sel.value; saveMobileSettings(); broadcastNet({ type: 'hat', peerId: peer?.id || '', hat: matchState.hat }); });
    nameInput.parentElement.appendChild(sel);

    const fileInput = document.createElement('input');
    fileInput.type = 'file'; fileInput.accept = 'image/*'; fileInput.id = 'face-file-input'; fileInput.style.display = 'none';
    const pickBtn = document.createElement('button');
    pickBtn.type = 'button'; pickBtn.textContent = 'Yüz Seç';
    pickBtn.style.cssText = 'padding:8px 10px;border-radius:8px;background:#2563eb;color:#fff;border:none;font-weight:800';
    pickBtn.onclick = () => fileInput.click();
    fileInput.onchange = () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => applyFaceFromDataUrl(rd.result);
      rd.readAsDataURL(f);
    };
    nameInput.parentElement.append(pickBtn, fileInput);
  }

  const lobby = document.getElementById('lobby-panel') || document.querySelector('.lobby-modal, #lobby');
  addTopRightX(lobby, 'btn-lobby-x', leaveRoomOnly);

  const settings = document.getElementById('settings-panel');
  if (settings && !document.getElementById('set-weather')) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 0;color:#fff;font-size:13px;font-weight:700';
    row.innerHTML = '<span>Grafik (Kişiye Özel)</span><select id="set-weather" style="background:#0f172a;color:#fff;padding:6px;border-radius:6px"><option value="clear">Normal</option><option value="snow">Kar Yağmurlu</option><option value="rain">Yağmurlu</option></select>';
    settings.appendChild(row);
    const sel = row.querySelector('#set-weather');
    sel.value = matchState.weather;
    sel.onchange = () => setWeatherMode(sel.value);
  }
  addTopRightX(settings, 'btn-settings-x', () => { settings?.classList?.add('hidden'); hud.settingsOpen = false; });
  wireContinueButtons();
}
ensureExtrasUI();
setWeatherMode(matchState.weather);

function applyGentleAimAssist() {
  if (!hud.settings?.aimAssist) return;
  let bestYaw = null, bestPitch = null, bestAngle = 0.14;
  const camPos = camera.position, dir = new THREE.Vector3();
  remotePlayers.forEach((rp) => {
    if (rp.team === matchState.team) return;
    const tp = rp.mesh.position.clone().add(new THREE.Vector3(0, 1.35, 0));
    dir.subVectors(tp, camPos); const dist = dir.length();
    if (dist < 1 || dist > 95) return; dir.normalize();
    const tYaw = Math.atan2(-dir.x, -dir.z), tPitch = Math.asin(Math.max(-0.99, Math.min(0.99, dir.y)));
    let dYaw = tYaw - player.yaw; while (dYaw > Math.PI) dYaw -= Math.PI * 2; while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    const dPitch = tPitch - player.pitch, ang = Math.hypot(dYaw, dPitch);
    if (ang < bestAngle) { bestAngle = ang; bestYaw = dYaw; bestPitch = dPitch; }
  });
  if (bestYaw !== null) {
    player.yaw += bestYaw * 0.035;
    player.pitch = Math.max(-1.5, Math.min(1.5, player.pitch + bestPitch * 0.035));
  }
}

// ---------- SİLAHLAR ----------
const weapons = new WeaponSystem(scene, camera, audio, collision);
weapons.onWeaponEquipped = (id) => { player.weaponId = id; tintEquippedGlockBlack(); refreshBagItems(); broadcastNet({ type: 'weapon', weaponId: id }); };
weapons.loadAll().then(() => { try { weapons.equip('glock'); } catch (_) {} tintEquippedGlockBlack(); refreshBagItems(); }).catch(() => {});

// ---------- AĞ (PEERJS) ----------
let peer = null;
const connections = new Map(), remotePlayers = new Map();
const syncPlayerListUI = () => hud.updatePlayerList?.([
  { name: matchState.playerName, team: matchState.team, isSelf: true, isHost: matchState.isHost },
  ...[...remotePlayers.values()].map((r) => ({ name: r.name, team: r.team, isSelf: false, isHost: r.isHost }))
]);
const broadcastNet = (m) => connections.forEach((c) => { if (c?.open) { try { c.send(m); } catch (_) {} } });

function broadcastStateNow() {
  broadcastNet({
    type: 'state',
    peerId: peer?.id || '',
    name: matchState.playerName,
    team: matchState.team,
    hat: matchState.hat,
    isHost: matchState.isHost,
    weaponId: player.weaponId,
    pos: player.pos.toArray(),
    yaw: player.yaw,
    scores: matchState.scores,
    targetScore: matchState.targetScore
  });
}

function upsertRemote(key, d) {
  const team = d.team === 'red' ? 'red' : 'blue';
  const hat = HAT_OPTIONS.includes(d.hat) ? d.hat : 'cap';
  const pName = d.name || 'Oyuncu';
  let rp = remotePlayers.get(key);
  if (!rp) {
    rp = { name: pName, team, hat, isHost: !!d.isHost, mesh: createSquareCharacter(team, d.weaponId || 'glock', hat, pName), lastPos: new THREE.Vector3(), speed: 0 };
    remotePlayers.set(key, rp);
  } else if (rp.team !== team) {
    rp.mesh.userData.dispose(); scene.remove(rp.mesh);
    rp.mesh = createSquareCharacter(team, d.weaponId || 'glock', hat, pName); rp.team = team;
  }
  if (rp.name !== pName && rp.mesh.userData.nameTag) {
    rp.mesh.remove(rp.mesh.userData.nameTag);
    rp.mesh.userData.nameTag.material.map?.dispose(); rp.mesh.userData.nameTag.material.dispose();
    const tag = createNameTagSprite(pName, team); rp.mesh.add(tag); rp.mesh.userData.nameTag = tag;
  }
  rp.name = pName; rp.hat = hat; rp.isHost = !!d.isHost;
  setCharacterHat(rp.mesh, hat);
  if (d.weaponId && rp.mesh.userData.weaponId !== d.weaponId) {
    rp.mesh.userData.weaponId = d.weaponId; rp.mesh.userData.handSlot.clear(); rp.mesh.userData.handSlot.add(buildHandWeapon(d.weaponId));
  }
  if (Array.isArray(d.pos)) {
    const np = new THREE.Vector3(...d.pos);
    const gy = groundAt(np);
    if (gy !== null) np.y = Math.min(np.y, gy + 0.05);
    rp.speed = np.distanceTo(rp.lastPos) / 0.07; rp.lastPos.copy(np); rp.mesh.position.copy(np);
  }
  rp.mesh.rotation.y = (Number(d.yaw) || 0) + Math.PI;
  syncPlayerListUI();
}

function setupConn(conn) {
  connections.set(conn.peer, conn);
  conn.on('open', () => {
    conn.send({ type: 'hello', peerId: peer?.id || '', name: matchState.playerName, team: matchState.team, hat: matchState.hat, isHost: matchState.isHost, weaponId: player.weaponId, pos: player.pos.toArray(), yaw: player.yaw, scores: matchState.scores, targetScore: matchState.targetScore });
    if (customFaceDataUrl) conn.send({ type: 'face', peerId: peer?.id || '', dataUrl: customFaceDataUrl });
    syncPlayerListUI();
  });
  conn.on('data', (d) => {
    if (!d?.type) return; const key = d.peerId || conn.peer;
    if (d.type === 'hello' || d.type === 'state') upsertRemote(key, d);
    else if (d.type === 'hat') { const rp = remotePlayers.get(key); if (rp) setCharacterHat(rp.mesh, d.hat); }
    else if (d.type === 'face' && d.dataUrl) {
      const rp = remotePlayers.get(key);
      const img = new Image();
      img.onload = () => {
        const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.flipY = true; t.needsUpdate = true;
        if (rp?.mesh?.userData?.faceMat) { rp.mesh.userData.faceMat.map = t; rp.mesh.userData.faceMat.needsUpdate = true; }
      };
      img.src = d.dataUrl;
    } else if (d.type === 'shoot') { const rp = remotePlayers.get(key); if (rp) rp.mesh.userData.recoil = 0.22; playGunSound(d.weaponId || 'glock', 0.7); }
    else if (d.type === 'hit' && d.attackerTeam !== matchState.team && (!d.targetPeer || d.targetPeer === peer?.id || !peer?.id)) {
      spawnBloodEffect(camera.position.clone().add(new THREE.Vector3(0, -0.2, 0)));
      player.hp -= d.damage || 25; hud.updateHP?.(player.hp); hud.showDamageFlash?.();
      if (player.hp <= 0) { addTeamScore(d.attackerTeam || 'red'); respawnLocalPlayer(); }
    } else if (d.type === 'score') { matchState.scores = d.scores; hud.updateTeamScores?.(matchState.scores.blue, matchState.scores.red, matchState.targetScore); }
    else if (d.type === 'start' || d.type === 'rematch') { resetMatch(); document.getElementById('match-end-banner')?.classList.add('hidden'); hud.closeLobby?.(); }
  });
  conn.on('close', () => {
    const rp = remotePlayers.get(conn.peer); if (rp) { rp.mesh.userData.dispose(); scene.remove(rp.mesh); }
    remotePlayers.delete(conn.peer); connections.delete(conn.peer); syncPlayerListUI();
  });
}

function bindPeer(p, code, isHost) {
  matchState.isHost = isHost; hud.setHostCanStart?.(isHost);
  p.on('open', () => { hud.setRoomStatus?.(`Oda: ${code} (${isHost ? 'Host' : 'Misafir'})`); syncPlayerListUI(); });
  p.on('connection', setupConn); p.on('error', (e) => hud.setRoomStatus?.('Hata: ' + (e?.type || e?.message)));
}
function createRoom(code, target) { const rc = (code || Math.random().toString(36).slice(2, 7)).toUpperCase(); hud.setRoomCodeInput?.(rc); matchState.targetScore = target; peer?.destroy(); peer = new Peer('FPSARENA_' + rc); bindPeer(peer, rc, true); }
function joinRoom(code) { if (!code) return; peer?.destroy(); peer = new Peer(); bindPeer(peer, code, false); peer.on('open', () => setupConn(peer.connect('FPSARENA_' + code))); }
function addTeamScore(team) { if (matchState.ended) return; matchState.scores[team] = (matchState.scores[team] || 0) + 1; hud.updateTeamScores?.(matchState.scores.blue, matchState.scores.red, matchState.targetScore); broadcastNet({ type: 'score', scores: matchState.scores }); if (matchState.scores[team] >= matchState.targetScore) { matchState.ended = true; hud.showMatchEnd?.(team === 'blue' ? 'MAVİ TAKIM KAZANDI!' : 'KIRMIZI TAKIM KAZANDI!'); wireContinueButtons(); } }
function resetMatch() { matchState.ended = false; matchState.scores = { blue: 0, red: 0 }; player.score = 0; hud.updateScore?.(0); hud.updateTeamScores?.(0, 0, matchState.targetScore); Object.values(weapons.weapons || {}).forEach((i) => { if (i && !i.cfg?.isMelee) i.ammo = i.cfg.magSize; }); respawnLocalPlayer(); }

function respawnLocalPlayer() {
  const team = matchState.team === 'red' ? 'red' : 'blue';
  const b = BASE_SPAWNS[team];
  player.spawnSlot = (player.spawnSlot + 1) % 4;
  const offsets = [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]][player.spawnSlot];
  player.pos.set(b.pos.x + offsets[0], b.pos.y, b.pos.z + offsets[1]);
  player.vel.set(0, 0, 0);
  player.hp = 100;
  player.yaw = b.yaw;
  player.pitch = 0;
  camera.position.set(player.pos.x, player.pos.y + player.eyeHeight, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
  hud.updateHP?.(100);
  broadcastStateNow();
}

weapons.onHitScan = (cfg) => {
  if (matchState.ended) return;
  const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(0, 0), camera); ray.far = Math.max(cfg.range || 160, 160);
  remotePlayers.forEach((rp, id) => {
    if (rp.team === matchState.team) return;
    const targets = [rp.mesh.userData.hitBoxMesh, rp.mesh].filter(Boolean);
    const hits = ray.intersectObjects(targets, true);
    if (hits.length > 0) {
      const h = hits[0];
      spawnBloodEffect(h.point, h.face?.normal || null);
      hud.showHitMarker?.(); player.score += 10; hud.updateScore?.(player.score);
      const payload = { type: 'hit', targetPeer: id, damage: cfg.damage || 25, attackerTeam: matchState.team, attackerName: matchState.playerName };
      const direct = connections.get(id);
      if (direct?.open) direct.send(payload);
      else broadcastNet(payload);
    }
  });
};

const canPlay = () => !hud.bagOpen && !hud.settingsOpen && !hud.buttonEditMode && !matchState.ended;
function triggerShoot(nowSec) {
  userInteracted = true;
  if (!canPlay()) return;
  if (hud.lobbyOpen) hud.closeLobby?.();
  applyGentleAimAssist();
  const inst = weapons.getCurrent?.();
  if (inst && !inst.cfg?.isMelee && inst.ammo <= 0) { weapons.reload?.(); return; }
  const fired = weapons.tryShoot?.(nowSec);
  if (!fired && !inst) return;
  if (inst) hud.updateAmmo?.(inst.cfg.isMelee ? '∞' : inst.ammo, inst.cfg.isMelee ? '∞' : inst.maxAmmo);
  playGunSound(inst?.id || player.weaponId || 'glock', 1);
  broadcastNet({ type: 'shoot', peerId: peer?.id || '', weaponId: inst?.id || player.weaponId, pos: player.pos.toArray() });
}

hud.onTeamSelect = (t) => { matchState.team = t === 'red' ? 'red' : 'blue'; saveMobileSettings(); respawnLocalPlayer(); syncPlayerListUI(); };
hud.onNameChange = (n) => { matchState.playerName = n || 'Oyuncu'; saveMobileSettings(); syncPlayerListUI(); broadcastStateNow(); };
hud.onCreateRoom = createRoom; hud.onJoinRoom = joinRoom;
hud.onStartMatch = (t) => { if (!matchState.isHost) return; matchState.targetScore = t; resetMatch(); broadcastNet({ type: 'start', targetScore: t }); };
hud.onRematch = () => continueMatch();
hud.onShoot = () => triggerShoot(performance.now() * 0.001);
hud.onReload = () => { if (canPlay()) weapons.reload?.(); };
hud.onJump = () => { if (canPlay() && player.onGround) { player.vel.y = player.jumpVel; player.onGround = false; } };
hud.onADS = (a) => { if (!canPlay()) return; weapons.setADS?.(a); if (a) applyGentleAimAssist(); const i = weapons.getCurrent?.(); if (i) { camera.fov = a ? i.cfg.adsFov : i.cfg.normalFov; camera.updateProjectionMatrix(); } };
hud.onMove = (dx, dy) => { player.joyX = dx; player.joyY = dy; };
hud.onLook = (dx, dy) => { if (!canPlay()) return; const s = (hud.settings?.sensitivity ?? 1) * 0.0025; player.yaw -= dx * s; player.pitch = Math.max(-1.5, Math.min(1.5, player.pitch - dy * s)); };
hud.onEquip = (id) => { weapons.equip?.(id); tintEquippedGlockBlack(); refreshBagItems(); };

let last = performance.now(), accum = 0, netTick = 0;
function animate() {
  requestAnimationFrame(animate);
  const now = performance.now(), dt = Math.min((now - last) / 1000, 0.1); last = now; accum += dt;
  while (accum >= 1 / 90) {
    if (mapLoaded && !hud.lobbyOpen && !matchState.ended) {
      const f = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw)), r = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
      const dir = new THREE.Vector3().addScaledVector(f, -(player.joyY || 0)).addScaledVector(r, player.joyX || 0);
      if (dir.lengthSq() > 1) dir.normalize();
      const sp = (Math.abs(player.joyY || 0) > 0.7 || Math.abs(player.joyX || 0) > 0.7) ? player.speedRun : player.speedWalk;
      player.vel.x = dir.x * sp; player.vel.z = dir.z * sp; player.vel.y += player.gravity * (1 / 90);
      const step = new THREE.Vector3(player.vel.x / 90, player.vel.y / 90, player.vel.z / 90);
      const np = collision.moveWithSlide(player.pos, step, mapMeshes);
      pushOutOfWalls(np, player.radius);
      const gy = groundAt(np);
      if (gy !== null && np.y <= gy + 0.05) { np.y = gy; player.vel.y = 0; player.onGround = true; } else player.onGround = false;
      player.pos.copy(np);
      if (collision.checkFall(player.pos)) respawnLocalPlayer();
      camera.position.set(player.pos.x, player.pos.y + player.eyeHeight, player.pos.z); camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    }
    accum -= 1 / 90;
  }
  updateWeather(dt);
  updateBloodEffects(dt);
  weapons.update?.(dt);
  remotePlayers.forEach((rp) => { rp.mesh.userData.recoil = Math.max(0, rp.mesh.userData.recoil - dt * 1.4); rp.mesh.userData.armR.rotation.x = -0.95 - rp.mesh.userData.recoil; });
  if (hud.fireHeld && canPlay()) triggerShoot(now * 0.001);
  if ((netTick += dt) >= 0.07) {
    netTick = 0;
    broadcastStateNow();
  }
  renderer.render(scene, camera);
}
window.addEventListener('resize', () => { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); });
syncPlayerListUI(); hud.updateTeamScores?.(0, 0, matchState.targetScore); animate();
setInterval(() => { ensureExtrasUI(); refreshBagItems(); wireContinueButtons(); saveMobileSettings(); }, 1500);
