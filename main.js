// main.js — Eklemli karakter (GLB yedeği + zorunlu açma seçeneği), garanti silah sesi, sağ elde silah, Host oda kontrolü

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CollisionSystem } from './collision.js';
import { AudioManager } from './audio.js';
import { WeaponSystem, WEAPON_CONFIG } from './weapons.js';
import { HUD } from './ui-hud.js';

const FORCE_PROCEDURAL_CHAR = false; // true yaparsan GLB yerine hep eklemli karakter kullanır

window.addEventListener('error', (e) => {
  const msg = e?.message || 'Script error.';
  const file = e?.filename ? e.filename.split('/').pop() : '';
  const line = e?.lineno ? `:${e.lineno}` : '';
  HUD.showError(`Hata: ${msg}${file ? ` (${file}${line})` : ''}`);
});
window.addEventListener('unhandledrejection', (e) => {
  HUD.showError('Promise hatası: ' + (e.reason?.message || e.reason || 'Bilinmeyen'));
});
document.getElementById('error-close')?.addEventListener('click', () => {
  document.getElementById('error-banner')?.classList.add('hidden');
});

const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87a9c9);
scene.fog = new THREE.Fog(0x87a9c9, 28, 82);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 140);
camera.rotation.order = 'YXZ';
scene.add(camera);

const hemi = new THREE.HemisphereLight(0xffffff, 0x334455, 1.25);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.8);
sun.position.set(30, 50, 20);
scene.add(sun);

// Hava parçacıkları
const weatherPoints = new THREE.Points(
  new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(1200 * 3), 3)),
  new THREE.PointsMaterial({ color: 0xdbeafe, size: 0.14, transparent: true, opacity: 0.75 })
);
weatherPoints.visible = false;
scene.add(weatherPoints);
let weatherMode = 'clear';

function applyWeather(mode) {
  weatherMode = mode;
  const presets = {
    clear:   { bg: 0x87a9c9, fogNear: 28, fogFar: 82, sun: 1.8,  hemi: 1.25, pColor: 0xdbeafe, pSize: 0.14, rain: false },
    morning: { bg: 0xf4c095, fogNear: 24, fogFar: 75, sun: 1.5,  hemi: 1.1,  pColor: 0xffffff, pSize: 0.12, rain: false },
    evening: { bg: 0x2b2d42, fogNear: 16, fogFar: 55, sun: 0.65, hemi: 0.65, pColor: 0xffaa66, pSize: 0.12, rain: false },
    rain:    { bg: 0x475569, fogNear: 14, fogFar: 48, sun: 0.55, hemi: 0.7,  pColor: 0x93c5fd, pSize: 0.18, rain: true },
    snow:    { bg: 0xcbd5e1, fogNear: 14, fogFar: 46, sun: 0.9,  hemi: 1.0,  pColor: 0xffffff, pSize: 0.22, rain: true }
  };
  const p = presets[mode] || presets.clear;
  scene.background = new THREE.Color(p.bg);
  scene.fog = new THREE.Fog(p.bg, p.fogNear, p.fogFar);
  sun.intensity = p.sun;
  hemi.intensity = p.hemi;
  weatherPoints.material.color.setHex(p.pColor);
  weatherPoints.material.size = p.pSize;
  weatherPoints.visible = p.rain;
  const arr = weatherPoints.geometry.attributes.position.array;
  for (let i = 0; i < arr.length; i += 3) {
    arr[i] = (Math.random() - 0.5) * 45;
    arr[i + 1] = Math.random() * 22;
    arr[i + 2] = (Math.random() - 0.5) * 45;
  }
  weatherPoints.geometry.attributes.position.needsUpdate = true;
}

function applyQuality(q) {
  if (q === 'low') {
    renderer.setPixelRatio(1);
    renderer.toneMappingExposure = 0.98;
  } else if (q === 'high') {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMappingExposure = 1.18;
  } else {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.toneMappingExposure = 1.08;
  }
}

const bloodParticles = [];
function spawnBloodEffect(pos) {
  const mat = new THREE.MeshBasicMaterial({ color: 0xb91c1c });
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), mat);
    m.position.copy(pos);
    const vel = new THREE.Vector3((Math.random() - 0.5) * 5, Math.random() * 4 + 1, (Math.random() - 0.5) * 5);
    scene.add(m);
    bloodParticles.push({ m, vel, life: 0.55 });
  }
}

const BASE_SPAWNS = {
  blue: { pos: new THREE.Vector3(-8, 0.4, 0), yaw: -Math.PI / 2 },
  red:  { pos: new THREE.Vector3(8, 0.4, 0),  yaw: Math.PI / 2 }
};

const matchState = {
  playerName: 'Oyuncu',
  team: 'blue',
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
  spawn: BASE_SPAWNS.blue.pos.clone(),
  respawnY: -15,
  speedWalk: 4.4,
  speedRun: 7.0,
  jumpVel: 5.5,
  gravity: -16,
  eyeHeight: 1.65,
  joyX: 0,
  joyY: 0,
  shake: 0,
  weaponId: 'glock'
};

let collision = new CollisionSystem(scene, [], null, player.respawnY);
let mapMeshes = [];
let mapLoaded = false;

// ---------- GARANTİ SES MOTORU ----------
const audio = new AudioManager();
let fallbackAudioCtx = null;
let glockBuffer = null;
let globalVolume = 0.8;

function unlockAudio() {
  try {
    if (audio?.ctx && audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {});
    if (audio?.context && audio.context.state === 'suspended') audio.context.resume().catch(() => {});
  } catch (e) {}
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!fallbackAudioCtx) fallbackAudioCtx = new AC();
    if (fallbackAudioCtx.state === 'suspended') fallbackAudioCtx.resume().catch(() => {});
    if (!glockBuffer) {
      fetch('./glockses.mp3')
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((ab) => (ab ? fallbackAudioCtx.decodeAudioData(ab) : null))
        .then((buf) => { glockBuffer = buf; })
        .catch(() => {});
    }
  } catch (e) {}
}

window.addEventListener('pointerdown', unlockAudio, { passive: true });
window.addEventListener('touchstart', unlockAudio, { passive: true });

function playSynthGun(kind, volScale = 1) {
  unlockAudio();
  const vol = Math.max(0, Math.min(1, globalVolume * volScale));
  if (vol <= 0.001) return;

  if (kind === 'glock' && glockBuffer && fallbackAudioCtx) {
    try {
      const src = fallbackAudioCtx.createBufferSource();
      const g = fallbackAudioCtx.createGain();
      src.buffer = glockBuffer;
      g.gain.value = vol;
      src.connect(g);
      g.connect(fallbackAudioCtx.destination);
      src.start();
      return;
    } catch (e) {}
  }

  try {
    const ctx = fallbackAudioCtx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (kind === 'knife') {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(560, now);
      o.frequency.exponentialRampToValueAtTime(140, now + 0.11);
      g.gain.setValueAtTime(0.22 * vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      o.connect(g); g.connect(ctx.destination);
      o.start(now); o.stop(now + 0.12);
      return;
    }
    const len = kind === 'akm' ? 0.16 : 0.11;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (data.length * 0.25));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(kind === 'akm' ? 1400 : 2200, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.55 * vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + len);
    noise.connect(filter); filter.connect(g); g.connect(ctx.destination);
    noise.start(now);
  } catch (e) {}
}

function playGunSound(weaponId, volScale = 1) {
  try {
    if (weaponId === 'knife') {
      if (typeof audio.playKnife === 'function') audio.playKnife();
      else playSynthGun('knife', volScale);
      return;
    }
    if (weaponId === 'akm') {
      if (typeof audio.playAKM === 'function') audio.playAKM();
      else playSynthGun('akm', volScale);
      return;
    }
    if (typeof audio.playGlock === 'function') audio.playGlock();
    else playSynthGun('glock', volScale);
  } catch (e) {
    playSynthGun(weaponId, volScale);
  }
}

window.__fpsAudio = {
  setVolume: (v) => {
    globalVolume = v;
    try { audio.setVolume?.(v); } catch (e) {}
  }
};

function playRemoteWeaponSound(weaponId, fromPos) {
  const dist = Array.isArray(fromPos) ? camera.position.distanceTo(new THREE.Vector3(...fromPos)) : 5;
  const atten = Math.max(0.15, Math.min(1, 1 - dist / 45));
  playGunSound(weaponId, atten);
}

// ---------- KARAKTER & HARİTA YÜKLEME ----------
const loader = new GLTFLoader();
const animLibrary = { idle: null, walk: null, run: null };
let sharedCharScene = null;

async function tryLoadGLB(paths) {
  for (const p of paths) {
    try {
      const gltf = await loader.loadAsync(encodeURI(p));
      if (gltf?.scene) return gltf;
    } catch (e) {}
  }
  return null;
}

(async function loadCharAssets() {
  if (FORCE_PROCEDURAL_CHAR) return;
  const idleGltf = await tryLoadGLB(['./character.glb', './Game/character.glb']);
  if (idleGltf) {
    sharedCharScene = idleGltf.scene;
    if (idleGltf.animations?.length) animLibrary.idle = idleGltf.animations[0];
  }
  const walkGltf = await tryLoadGLB(['./walk.glb', './Game/walk.glb']);
  if (walkGltf?.animations?.length) animLibrary.walk = walkGltf.animations[0];
  const runGltf = await tryLoadGLB(['./run.glb', './Game/run.glb']);
  if (runGltf?.animations?.length) animLibrary.run = runGltf.animations[0];
})();

function createBaseMarker(team, pos) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.0, 1.45, 32),
    new THREE.MeshBasicMaterial({
      color: team === 'blue' ? 0x3b82f6 : 0xef4444,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(pos.x, pos.y + 0.05, pos.z);
  scene.add(ring);
}

(async function loadMap() {
  try {
    const gltf = await loader.loadAsync('./map.glb');
    scene.add(gltf.scene);
    const colliders = [];
    gltf.scene.traverse((o) => {
      if (o.isMesh) {
        mapMeshes.push(o);
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => {
            if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
            if (typeof m.metalness === 'number' && m.metalness > 0.85) m.metalness = 0.25;
            if (typeof m.roughness === 'number' && m.roughness < 0.15) m.roughness = 0.65;
          });
        }
      }
    });
    mapMeshes.forEach((mesh) => {
      mesh.updateWorldMatrix(true, false);
      const box = new THREE.Box3().setFromObject(mesh);
      const size = box.getSize(new THREE.Vector3());
      if (size.y > 0.5 && (size.x < 16 || size.z < 16) && !(size.y < 0.7 && Math.abs(box.min.y) < 0.4)) {
        colliders.push(box);
      }
    });
    const overall = new THREE.Box3().setFromObject(gltf.scene);
    collision = new CollisionSystem(
      scene,
      colliders,
      {
        min: new THREE.Vector3(overall.min.x + 0.5, overall.min.y, overall.min.z + 0.5),
        max: new THREE.Vector3(overall.max.x - 0.5, overall.max.y + 10, overall.max.z - 0.5)
      },
      player.respawnY
    );

    const spanX = Math.max(5, (overall.max.x - overall.min.x) * 0.22);
    const midZ = (overall.min.z + overall.max.z) * 0.5;
    const blueX = -spanX;
    const redX = spanX;
    const blueY = collision.sampleGround(new THREE.Vector3(blueX, overall.max.y, midZ), mapMeshes) ?? (overall.min.y + 1);
    const redY  = collision.sampleGround(new THREE.Vector3(redX, overall.max.y, midZ), mapMeshes) ?? (overall.min.y + 1);

    BASE_SPAWNS.blue.pos.set(blueX, blueY + 0.35, midZ);
    BASE_SPAWNS.blue.yaw = -Math.PI / 2;
    BASE_SPAWNS.red.pos.set(redX, redY + 0.35, midZ);
    BASE_SPAWNS.red.yaw = Math.PI / 2;

    createBaseMarker('blue', BASE_SPAWNS.blue.pos);
    createBaseMarker('red', BASE_SPAWNS.red.pos);

    respawnLocalPlayer();
    mapLoaded = true;
  } catch (e) {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x445544 }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    mapMeshes.push(ground);
    collision = new CollisionSystem(
      scene,
      [],
      { min: new THREE.Vector3(-28, -5, -28), max: new THREE.Vector3(28, 20, 28) },
      player.respawnY
    );
    BASE_SPAWNS.blue.pos.set(-10, 0.35, 0);
    BASE_SPAWNS.blue.yaw = -Math.PI / 2;
    BASE_SPAWNS.red.pos.set(10, 0.35, 0);
    BASE_SPAWNS.red.yaw = Math.PI / 2;
    createBaseMarker('blue', BASE_SPAWNS.blue.pos);
    createBaseMarker('red', BASE_SPAWNS.red.pos);
    respawnLocalPlayer();
    mapLoaded = true;
  }
})();

// ---------- EKLEMİ KARAKTER + SAĞ EL SİLAH ----------
function buildHandWeaponMesh(weaponId) {
  const g = new THREE.Group();
  const isKnife = weaponId === 'knife';
  const isAK = weaponId === 'akm';
  const col = isKnife ? 0xe2e8f0 : isAK ? 0x334155 : 0x1e293b;
  const len = isKnife ? 0.24 : isAK ? 0.62 : 0.30;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.075, len),
    new THREE.MeshStandardMaterial({ color: col, metalness: 0.75, roughness: 0.28 })
  );
  body.position.set(0, 0, len * 0.45);
  g.add(body);
  if (isAK) {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.09, 0.2), new THREE.MeshStandardMaterial({ color: 0x7c4a21, roughness: 0.7 }));
    stock.position.set(0, -0.02, -0.08);
    g.add(stock);
  }
  return g;
}

function buildArticulatedCharacter(team) {
  const group = new THREE.Group();
  const primary = team === 'blue' ? 0x1d4ed8 : 0xb91c1c;
  const vest = team === 'blue' ? 0x0f172a : 0x27272a;
  const skin = 0xd9a77e;

  const bodyMat = new THREE.MeshStandardMaterial({ color: primary, roughness: 0.6 });
  const vestMat = new THREE.MeshStandardMaterial({ color: vest, roughness: 0.75 });
  const skinMat = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.65 });

  // Gövde + Taktik Yelek + Sırt Çantası
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.66, 0.26), bodyMat);
  torso.position.set(0, 1.08, 0);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.53, 0.42, 0.3), vestMat);
  chest.position.set(0, 1.15, 0);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.44, 0.16), vestMat);
  pack.position.set(0, 1.14, -0.2);
  group.add(torso, chest, pack);

  // Kafa + Kask
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.46, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), skinMat);
  head.position.set(0, 0.14, 0);
  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.32), vestMat);
  helmet.position.set(0, 0.24, 0);
  headPivot.add(head, helmet);
  group.add(headPivot);

  // Eklemli Bacaklar
  const legLPivot = new THREE.Group(); legLPivot.position.set(-0.14, 0.74, 0);
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.72, 0.2), bodyMat); legL.position.y = -0.36;
  legLPivot.add(legL);

  const legRPivot = new THREE.Group(); legRPivot.position.set(0.14, 0.74, 0);
  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.72, 0.2), bodyMat); legR.position.y = -0.36;
  legRPivot.add(legR);
  group.add(legLPivot, legRPivot);

  // Eklemli Kollar
  const armLPivot = new THREE.Group(); armLPivot.position.set(-0.34, 1.36, 0);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.56, 0.16), bodyMat); armL.position.y = -0.26;
  armLPivot.add(armL);

  const armRPivot = new THREE.Group(); armRPivot.position.set(0.34, 1.36, 0);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.56, 0.16), bodyMat); armR.position.y = -0.26;
  armRPivot.add(armR);
  group.add(armLPivot, armRPivot);

  return { group, headPivot, legLPivot, legRPivot, armLPivot, armRPivot };
}

function createTeamCharacter(team, weaponId = 'glock') {
  const root = new THREE.Group();
  const tint = team === 'blue' ? 0x2563eb : 0xdc2626;
  let mixer = null, rightHandBone = null, rig = null;
  const actions = {};

  if (!FORCE_PROCEDURAL_CHAR && sharedCharScene) {
    const model = sharedCharScene.clone(true);
    model.traverse((o) => {
      if (o.isMesh) {
        o.material = o.material.clone();
        o.material.color.lerp(new THREE.Color(tint), 0.28);
      }
      if (o.isBone && /hand.*r|r.*hand|righthand|mixamorigrighthand/i.test(o.name)) {
        rightHandBone = o;
      }
    });
    const box = new THREE.Box3().setFromObject(model);
    const h = box.getSize(new THREE.Vector3()).y || 1.7;
    const clampedScale = Math.max(0.1, Math.min(5, 1.75 / Math.max(0.2, h)));
    model.scale.setScalar(clampedScale);
    root.add(model);

    mixer = new THREE.AnimationMixer(model);
    if (animLibrary.idle) actions.idle = mixer.clipAction(animLibrary.idle);
    if (animLibrary.walk) actions.walk = mixer.clipAction(animLibrary.walk);
    if (animLibrary.run)  actions.run  = mixer.clipAction(animLibrary.run);
    const startAct = actions.idle || actions.walk || actions.run;
    if (startAct) startAct.play();
  } else {
    rig = buildArticulatedCharacter(team);
    root.add(rig.group);
  }

  const handSlot = new THREE.Group();
  handSlot.add(buildHandWeaponMesh(weaponId));
  if (rightHandBone) {
    rightHandBone.add(handSlot);
  } else if (rig) {
    handSlot.position.set(0, -0.46, 0.08);
    rig.armRPivot.add(handSlot);
  } else {
    handSlot.position.set(0.36, 1.12, 0.14);
    root.add(handSlot);
  }

  const hitBoxMesh = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.85, 0.65), new THREE.MeshBasicMaterial({ visible: false }));
  hitBoxMesh.position.set(0, 0.92, 0);
  root.add(hitBoxMesh);

  root.userData = { team, weaponId, handSlot, rig, mixer, actions, activeAnim: 'idle' };
  scene.add(root);
  return root;
}

function setCharacterWeapon(charRoot, weaponId) {
  if (!charRoot || !weaponId) return;
  charRoot.userData.weaponId = weaponId;
  const hs = charRoot.userData.handSlot;
  hs.clear();
  hs.add(buildHandWeaponMesh(weaponId));
}

function switchCharacterAnim(charRoot, name) {
  const { mixer, actions } = charRoot.userData;
  if (!mixer) return;
  const next = actions[name] || actions.idle || actions.walk || actions.run;
  if (!next || charRoot.userData.activeAnim === name) return;
  Object.values(actions).forEach((a) => { if (a !== next) a.stop(); });
  next.reset().play();
  charRoot.userData.activeAnim = name;
}

function updateCharacterVisuals(charRoot, dt, speed) {
  const { rig, mixer } = charRoot.userData;
  const animState = speed > 5.2 ? 'run' : speed > 0.4 ? 'walk' : 'idle';
  switchCharacterAnim(charRoot, animState);
  if (mixer) mixer.update(dt);

  if (rig) {
    const t = performance.now() * (speed > 5.2 ? 0.016 : 0.01);
    const amp = speed > 0.4 ? (speed > 5.2 ? 0.78 : 0.46) : 0;
    rig.legLPivot.rotation.x = Math.sin(t) * amp;
    rig.legRPivot.rotation.x = -Math.sin(t) * amp;
    rig.armLPivot.rotation.x = -0.35 - Math.sin(t) * amp * 0.35;
    rig.armRPivot.rotation.x = -1.05 - Math.sin(t) * amp * 0.15;
    rig.headPivot.rotation.y = Math.sin(t * 0.25) * 0.08;
  }
}

// ---------- HUD & SİLAHLAR ----------
const hud = new HUD();
window.__fpsUI = hud;

function setHostCanStartSafe(canStart) {
  if (typeof hud.setHostCanStart === 'function') {
    hud.setHostCanStart(canStart);
    return;
  }
  const btn = document.getElementById('btn-start-match');
  if (btn) {
    btn.disabled = !canStart;
    btn.textContent = canStart ? 'MAÇI BAŞLAT' : 'ODA KURANIN BAŞLATMASI BEKLENİYOR';
  }
}
setHostCanStartSafe(true);

const weapons = new WeaponSystem(scene, camera, audio, collision);
weapons.onWeaponEquipped = (id) => {
  player.weaponId = id;
  broadcastNet({ type: 'weapon', weaponId: id });
};

hud.onQualityChange = (q) => applyQuality(q);
hud.onWeatherChange = (w) => applyWeather(w);
hud.onNameChange = (n) => { matchState.playerName = n || 'Oyuncu'; };

weapons.loadAll().then(() => {
  weapons.equip('glock');
  refreshBagItems();
});

function refreshBagItems() {
  window.__bagItems = Object.keys(WEAPON_CONFIG).map((id) => {
    const inst = weapons.weapons[id], cfg = WEAPON_CONFIG[id];
    return {
      id,
      name: cfg.displayName,
      ammo: cfg.isMelee ? '∞' : (inst ? inst.ammo : cfg.magSize),
      maxAmmo: cfg.isMelee ? '∞' : cfg.magSize
    };
  });
  window.__currentWeapon = weapons.currentId;
  hud.refreshBag();
}

// ---------- ONLINE (PEERJS — NPC YOK) ----------
let peer = null;
const connections = new Map();
const remotePlayers = new Map();

function broadcastNet(msg) {
  connections.forEach((c) => {
    if (c.open) {
      try { c.send(msg); } catch (e) {}
    }
  });
}

function bindPeerEvents(p, code, isHost) {
  matchState.isHost = isHost;
  setHostCanStartSafe(isHost);
  p.on('open', () => hud.setRoomStatus(`Oda: ${code} (${isHost ? 'Host' : 'Misafir'})`));
  p.on('connection', (c) => setupConn(c));
  p.on('error', (err) => hud.setRoomStatus('Hata: ' + (err.type || err.message)));
}

function setupConn(conn) {
  connections.set(conn.peer, conn);
  conn.on('open', () => {
    conn.send({
      type: 'hello',
      name: matchState.playerName,
      team: matchState.team,
      weaponId: player.weaponId,
      pos: player.pos.toArray(),
      yaw: player.yaw,
      hp: player.hp,
      scores: matchState.scores,
      targetScore: matchState.targetScore
    });
  });
  conn.on('data', (data) => {
    if (!data?.type) return;
    if (data.type === 'hello' || data.type === 'state') {
      let rp = remotePlayers.get(conn.peer);
      if (!rp) {
        rp = {
          team: data.team || 'red',
          hp: data.hp ?? 100,
          mesh: createTeamCharacter(data.team || 'red', data.weaponId || 'glock'),
          lastPos: new THREE.Vector3(...(data.pos || [0, 0, 0])),
          speed: 0
        };
        remotePlayers.set(conn.peer, rp);
      }
      if (rp.team !== data.team) {
        scene.remove(rp.mesh);
        rp.mesh = createTeamCharacter(data.team, data.weaponId || 'glock');
        rp.team = data.team;
      }
      setCharacterWeapon(rp.mesh, data.weaponId || rp.mesh.userData.weaponId || 'glock');
      if (Array.isArray(data.pos)) {
        const np = new THREE.Vector3(...data.pos);
        rp.speed = np.distanceTo(rp.lastPos) / 0.07;
        rp.lastPos.copy(np);
        rp.mesh.position.copy(np);
      }
      rp.mesh.rotation.y = data.yaw || 0;
      if (data.scores && !matchState.isHost) {
        matchState.scores = data.scores;
        hud.updateTeamScores(matchState.scores.blue, matchState.scores.red, matchState.targetScore);
      }
    } else if (data.type === 'weapon') {
      const rp = remotePlayers.get(conn.peer);
      if (rp) setCharacterWeapon(rp.mesh, data.weaponId);
    } else if (data.type === 'shoot') {
      const rp = remotePlayers.get(conn.peer);
      if (rp) setCharacterWeapon(rp.mesh, data.weaponId || rp.mesh.userData.weaponId || 'glock');
      playRemoteWeaponSound(data.weaponId || 'glock', data.pos);
    } else if (data.type === 'hit' && data.targetPeer === peer?.id) {
      applyLocalDamage(data.damage || 25, data.attackerTeam || 'red', data.attackerName || 'Rakip');
    } else if (data.type === 'score') {
      matchState.scores = data.scores;
      hud.updateTeamScores(matchState.scores.blue, matchState.scores.red, matchState.targetScore);
      checkMatchEnd();
    } else if (data.type === 'start') {
      matchState.targetScore = data.targetScore || 10;
      resetMatch();
      hud.closeLobby();
    }
  });
  conn.on('close', () => {
    const rp = remotePlayers.get(conn.peer);
    if (rp) scene.remove(rp.mesh);
    remotePlayers.delete(conn.peer);
    connections.delete(conn.peer);
  });
}

function createRoom(code, targetScore) {
  const roomCode = (code || Math.random().toString(36).slice(2, 7)).toUpperCase();
  hud.setRoomCodeInput(roomCode);
  matchState.targetScore = targetScore;
  if (peer) peer.destroy();
  peer = new Peer('FPSARENA_' + roomCode);
  bindPeerEvents(peer, roomCode, true);
}

function joinRoom(code) {
  if (!code) return hud.setRoomStatus('Önce oda kodu gir.');
  if (peer) peer.destroy();
  peer = new Peer();
  bindPeerEvents(peer, code, false);
  peer.on('open', () => setupConn(peer.connect('FPSARENA_' + code)));
}

// ---------- SKOR & HASAR & VURUŞ ----------
function addTeamScore(team) {
  if (matchState.ended) return;
  matchState.scores[team] = (matchState.scores[team] || 0) + 1;
  hud.updateTeamScores(matchState.scores.blue, matchState.scores.red, matchState.targetScore);
  broadcastNet({ type: 'score', scores: matchState.scores });
  checkMatchEnd();
}

function checkMatchEnd() {
  if (matchState.scores.blue >= matchState.targetScore) {
    matchState.ended = true;
    hud.showMatchEnd('MAVİ TAKIM KAZANDI!');
  } else if (matchState.scores.red >= matchState.targetScore) {
    matchState.ended = true;
    hud.showMatchEnd('KIRMIZI TAKIM KAZANDI!');
  }
}

function resetMatch() {
  matchState.ended = false;
  matchState.scores = { blue: 0, red: 0 };
  player.score = 0;
  hud.updateScore(0);
  hud.updateTeamScores(0, 0, matchState.targetScore);
  respawnLocalPlayer();
}

function respawnLocalPlayer() {
  const base = BASE_SPAWNS[matchState.team] || BASE_SPAWNS.blue;
  player.spawn.copy(base.pos);
  player.pos.copy(base.pos);
  player.vel.set(0, 0, 0);
  player.hp = 100;
  player.yaw = base.yaw;
  player.pitch = 0;
  hud.updateHP(100);
}

function applyLocalDamage(dmg, attackerTeam, attackerName) {
  if (matchState.ended) return;
  player.hp -= dmg;
  hud.updateHP(player.hp);
  hud.showDamageFlash();
  player.shake = 0.09;
  spawnBloodEffect(camera.position.clone().add(new THREE.Vector3(0, -0.3, 0)));
  if (player.hp <= 0) {
    hud.pushKillFeed(`${attackerName} seni vurdu`);
    addTeamScore(attackerTeam);
    respawnLocalPlayer();
  }
}

weapons.onHitScan = (cfg) => {
  if (matchState.ended) return;
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(0, 0), camera);
  ray.far = cfg.range || 100;
  remotePlayers.forEach((rp, peerId) => {
    if (rp.team === matchState.team) return;
    const hits = ray.intersectObject(rp.mesh.userData.hitBoxMesh, false);
    if (hits.length > 0) {
      hud.showHitMarker();
      player.score += 10;
      hud.updateScore(player.score);
      spawnBloodEffect(hits[0].point);
      const c = connections.get(peerId);
      if (c?.open) {
        c.send({
          type: 'hit',
          targetPeer: peerId,
          damage: cfg.damage,
          attackerTeam: matchState.team,
          attackerName: matchState.playerName
        });
      }
    }
  });
};

function triggerLocalShoot(nowSec) {
  const inst = weapons.getCurrent();
  if (weapons.tryShoot(nowSec) && inst) {
    playGunSound(inst.id, 1);
    hud.updateAmmo(inst.cfg.isMelee ? '∞' : inst.ammo, inst.cfg.isMelee ? '∞' : inst.maxAmmo);
    player.pitch += inst.cfg.recoilPitch;
    player.yaw += (Math.random() - 0.5) * inst.cfg.recoilYaw * 2;
    broadcastNet({ type: 'shoot', weaponId: inst.id, pos: player.pos.toArray() });
  }
}

// ---------- HUD CALLBACK'LERİ ----------
hud.onTeamSelect = (t) => { matchState.team = t; respawnLocalPlayer(); };
hud.onCreateRoom = (code, target) => createRoom(code, target);
hud.onJoinRoom = (code) => joinRoom(code);
hud.onStartMatch = (target) => {
  if (!matchState.isHost) return;
  matchState.targetScore = target;
  resetMatch();
  broadcastNet({ type: 'start', targetScore: target });
};
hud.onRematch = () => {
  if (matchState.isHost) {
    resetMatch();
    broadcastNet({ type: 'start', targetScore: matchState.targetScore });
  }
};
hud.onShoot = () => {
  if (hud.bagOpen || hud.settingsOpen || hud.lobbyOpen || hud.buttonEditMode) return;
  triggerLocalShoot(performance.now() * 0.001);
};
hud.onReload = () => { if (!hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen && !hud.buttonEditMode) weapons.reload(); };
hud.onJump = () => {
  if (!hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen && !hud.buttonEditMode && player.onGround) {
    const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    player.vel.x += fwd.x * 1.6;
    player.vel.z += fwd.z * 1.6;
    player.vel.y = player.jumpVel;
    player.onGround = false;
    weapons.setMovementState('jump');
  }
};
hud.onADS = (a) => {
  if (hud.bagOpen || hud.settingsOpen || hud.lobbyOpen || hud.buttonEditMode) return;
  weapons.setADS(a);
  const inst = weapons.getCurrent();
  if (inst) {
    camera.fov = a ? inst.cfg.adsFov : inst.cfg.normalFov;
    camera.updateProjectionMatrix();
  }
};
hud.onMove = (dx, dy) => { player.joyX = dx; player.joyY = dy; };
hud.onLook = (dx, dy) => {
  if (hud.bagOpen || hud.settingsOpen || hud.lobbyOpen || hud.buttonEditMode) return;
  const s = (hud.settings?.sensitivity ?? 1) * 0.0025;
  player.yaw -= dx * s;
  player.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, player.pitch - dy * s));
};
hud.onEquip = (id) => weapons.equip(id);
hud.onDrop = () => {
  const inst = weapons.getCurrent();
  if (!inst) return;
  weapons.dropWeaponAt(inst.id, player.pos.clone().addScaledVector(new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw)), 1.2));
  hud.closeBag();
};
hud.onUIBlock = (b) => {
  if (b) {
    hud.fireHeld = false;
    hud.adsHeld = false;
  }
};

// ---------- DÖNGÜ ----------
let lastTime = performance.now(), accum = 0, walkCycle = 0, netTick = 0;
const FIXED_DT = 1 / 90;

function updatePlayer(dt) {
  const f = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const r = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  const dir = new THREE.Vector3().addScaledVector(f, -(player.joyY || 0)).addScaledVector(r, player.joyX || 0);
  if (dir.lengthSq() > 1) dir.normalize();
  const moving = dir.lengthSq() > 0.001;
  const running = Math.abs(player.joyY || 0) > 0.7 || Math.abs(player.joyX || 0) > 0.7;
  const speed = running ? player.speedRun : player.speedWalk;
  player.vel.x += (dir.x * speed - player.vel.x) * Math.min(1, 12 * dt);
  player.vel.z += (dir.z * speed - player.vel.z) * Math.min(1, 12 * dt);
  player.vel.y += player.gravity * dt;

  const np = collision.moveWithSlide(player.pos, new THREE.Vector3(player.vel.x * dt, player.vel.y * dt, player.vel.z * dt), mapMeshes);
  const gy = collision.sampleGround(np, mapMeshes);
  if (gy !== null && np.y <= gy + 0.01) {
    np.y = gy;
    player.vel.y = 0;
    player.onGround = true;
  } else {
    player.onGround = false;
  }
  player.pos.copy(np);
  if (collision.checkFall(player.pos)) respawnLocalPlayer();

  player.shake = Math.max(0, player.shake - dt * 0.45);
  camera.position.set(
    player.pos.x + (Math.random() - 0.5) * player.shake,
    player.pos.y + player.eyeHeight + (Math.random() - 0.5) * player.shake,
    player.pos.z
  );
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');

  if (moving && player.onGround) {
    walkCycle += dt * (running ? 12 : 8);
    weapons.setMovementState(running ? 'run' : 'walk');
  } else if (!player.onGround) {
    weapons.setMovementState('jump');
  } else {
    weapons.setMovementState('idle');
  }

  const bp = weapons.basePos;
  if (weapons.rigRoot && bp) {
    if (moving && player.onGround) {
      weapons.rigRoot.position.set(bp.x + Math.cos(walkCycle * 2) * 0.008, bp.y + Math.abs(Math.sin(walkCycle)) * 0.012, bp.z);
    } else {
      weapons.rigRoot.position.lerp(bp, 0.12);
    }
  }
}

function animate() {
  requestAnimationFrame(animate);
  const now = performance.now(), dt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;
  accum += dt;
  while (accum >= FIXED_DT) {
    if (mapLoaded && !hud.lobbyOpen) updatePlayer(FIXED_DT);
    accum -= FIXED_DT;
  }

  weapons.update(dt);
  if (mapLoaded) weapons.updatePickups(dt, player.pos, (id) => weapons.equip(id));
  remotePlayers.forEach((rp) => updateCharacterVisuals(rp.mesh, dt, rp.speed));

  for (let i = bloodParticles.length - 1; i >= 0; i--) {
    const bp = bloodParticles[i];
    bp.life -= dt;
    bp.vel.y -= 12 * dt;
    bp.m.position.addScaledVector(bp.vel, dt);
    if (bp.life <= 0) {
      scene.remove(bp.m);
      bloodParticles.splice(i, 1);
    }
  }
  if (weatherPoints.visible) {
    const arr = weatherPoints.geometry.attributes.position.array;
    const fall = weatherMode === 'snow' ? 5 : 22;
    for (let i = 1; i < arr.length; i += 3) {
      arr[i] -= fall * dt;
      if (arr[i] < 0) arr[i] = 22;
    }
    weatherPoints.geometry.attributes.position.needsUpdate = true;
  }

  if (hud.fireHeld && !hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen && !hud.buttonEditMode) {
    triggerLocalShoot(now * 0.001);
  }
  if (hud.adsHeld && !weapons.isADS) hud.onADS(true);
  else if (!hud.adsHeld && weapons.isADS) hud.onADS(false);

  netTick += dt;
  if (netTick >= 0.07) {
    netTick = 0;
    broadcastNet({
      type: 'state',
      name: matchState.playerName,
      team: matchState.team,
      weaponId: player.weaponId,
      pos: player.pos.toArray(),
      yaw: player.yaw,
      hp: player.hp,
      scores: matchState.scores,
      targetScore: matchState.targetScore
    });
  }
  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

globalVolume = hud.settings?.volume ?? 0.8;
hud.updateTeamScores(0, 0, matchState.targetScore);
applyQuality(hud.settings?.quality || 'medium');
applyWeather(hud.settings?.weather || 'clear');
animate();
setInterval(refreshBagItems, 2000);
