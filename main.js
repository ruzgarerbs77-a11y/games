import * as THREE from 'three';
import { CollisionSystem } from './collision.js';
import { AudioManager } from './audio.js';
import { WeaponSystem, WEAPON_CONFIG } from './weapons.js';
import { HUD } from './ui-hud.js';

function safeHUDError(msg) {
  try {
    if (typeof HUD?.showError === 'function') HUD.showError(msg);
  } catch (_) {}
}

window.addEventListener('error', (e) => {
  const text = e?.message || 'Script error.';
  const file = e?.filename ? e.filename.split('/').pop() : '';
  const line = e?.lineno ? `:${e.lineno}` : '';
  if (!file && text === 'Script error.') return;
  safeHUDError(`Hata: ${text}${file ? ` (${file}${line})` : ''}`);
});

window.addEventListener('unhandledrejection', (e) => {
  const r = e?.reason?.message || e?.reason;
  if (!r) return;
  safeHUDError('Promise hatası: ' + String(r));
});

document.getElementById('error-close')?.addEventListener('click', () => {
  document.getElementById('error-banner')?.classList.add('hidden');
});

const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87a9c9);
scene.fog = new THREE.Fog(0x87a9c9, 35, 115);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 180);
camera.rotation.order = 'YXZ';
scene.add(camera);

scene.add(new THREE.HemisphereLight(0xffffff, 0x475569, 1.5));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(30, 50, 20);
scene.add(sun);

const BASE_SPAWNS = {
  blue: { pos: new THREE.Vector3(-12, 1.2, -4), yaw: -Math.PI / 2 },
  red:  { pos: new THREE.Vector3(12,  1.2,  4), yaw: Math.PI / 2 }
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
  respawnY: -15,
  speedWalk: 4.5,
  speedRun: 7.0,
  jumpVel: 5.6,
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

// ---------- SES MOTORU (GİRİŞTE PATLAMA YOK) ----------
const audio = new AudioManager();
window.__fpsAudio = audio;
let sfxCtx = null;
const soundBuffers = { glock: null, akm: null };
let soundLoadStarted = false;
let globalVolume = 0.9;
let lastSfxTime = 0;
let userInteracted = false;

async function loadSampleBuffer(urls, key) {
  if (!sfxCtx || soundBuffers[key]) return;
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const ab = await res.arrayBuffer();
      soundBuffers[key] = await sfxCtx.decodeAudioData(ab);
      return;
    } catch (_) {}
  }
}

function unlockAudio(forShot = false) {
  if (forShot && !userInteracted) return;
  try { audio?.unlock?.(); } catch (_) {}
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!sfxCtx) sfxCtx = new AC();
    if (sfxCtx.state === 'suspended') sfxCtx.resume().catch(() => {});
    if (!soundLoadStarted) {
      soundLoadStarted = true;
      loadSampleBuffer(['./glockses.mp3'], 'glock');
      loadSampleBuffer(['./akmses.mp3', './akm.mp3', './ak.mp3'], 'akm');
    }
  } catch (_) {}
}

window.addEventListener('pointerdown', () => { userInteracted = true; unlockAudio(false); }, { passive: true });
window.addEventListener('touchstart', () => { userInteracted = true; unlockAudio(false); }, { passive: true });
window.addEventListener('keydown', () => { userInteracted = true; unlockAudio(false); }, { passive: true });

function playGunSound(weaponId = 'glock', scale = 1) {
  if (!userInteracted) return;
  const nowMs = performance.now();
  const minGap = weaponId === 'akm' ? 85 : 65;
  if (nowMs - lastSfxTime < minGap) return;
  lastSfxTime = nowMs;

  unlockAudio(true);
  const vol = Math.max(0.08, Math.min(1, globalVolume * scale));

  const bufKey = weaponId === 'akm' ? 'akm' : weaponId === 'glock' ? 'glock' : null;
  if (bufKey && soundBuffers[bufKey] && sfxCtx && sfxCtx.state === 'running') {
    try {
      const src = sfxCtx.createBufferSource();
      const g = sfxCtx.createGain();
      src.buffer = soundBuffers[bufKey];
      g.gain.value = vol;
      src.connect(g);
      g.connect(sfxCtx.destination);
      src.onended = () => { try { src.disconnect(); g.disconnect(); } catch (_) {} };
      src.start();
      return;
    } catch (_) {}
  }

  try {
    if (!sfxCtx || sfxCtx.state !== 'running') return;
    const now = sfxCtx.currentTime;

    if (weaponId === 'knife') {
      const osc = sfxCtx.createOscillator(), g = sfxCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.09);
      g.gain.setValueAtTime(0.28 * vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(g); g.connect(sfxCtx.destination);
      osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} };
      osc.start(now); osc.stop(now + 0.1);
      return;
    }

    if (weaponId === 'akm') {
      const punch = sfxCtx.createOscillator(), pGain = sfxCtx.createGain();
      punch.type = 'sawtooth';
      punch.frequency.setValueAtTime(175, now);
      punch.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      pGain.gain.setValueAtTime(0.55 * vol, now);
      pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      punch.connect(pGain); pGain.connect(sfxCtx.destination);
      punch.onended = () => { try { punch.disconnect(); pGain.disconnect(); } catch (_) {} };
      punch.start(now); punch.stop(now + 0.16);

      const len = Math.floor(sfxCtx.sampleRate * 0.22);
      const nBuf = sfxCtx.createBuffer(1, len, sfxCtx.sampleRate);
      const ch = nBuf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
      const src = sfxCtx.createBufferSource();
      src.buffer = nBuf;
      const flt = sfxCtx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(920, now);
      flt.Q.setValueAtTime(0.75, now);
      const g = sfxCtx.createGain();
      g.gain.setValueAtTime(0.72 * vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      src.connect(flt); flt.connect(g); g.connect(sfxCtx.destination);
      src.onended = () => { try { src.disconnect(); flt.disconnect(); g.disconnect(); } catch (_) {} };
      src.start(now);
      return;
    }

    const len = Math.floor(sfxCtx.sampleRate * 0.1);
    const buf = sfxCtx.createBuffer(1, len, sfxCtx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
    const src = sfxCtx.createBufferSource();
    src.buffer = buf;
    const flt = sfxCtx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(2500, now);
    const g = sfxCtx.createGain();
    g.gain.setValueAtTime(0.55 * vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    src.connect(flt); flt.connect(g); g.connect(sfxCtx.destination);
    src.onended = () => { try { src.disconnect(); flt.disconnect(); g.disconnect(); } catch (_) {} };
    src.start(now);
  } catch (_) {}
}

// ---------- YÜZ KAPLAMASI (yuz.jpeg) ----------
let faceTexture = null;
const faceListeners = new Set();

(function loadFaceTexture() {
  const candidates = ['./yuz.jpeg', './yuz.jpg', './face.jpeg', './face.jpg'];
  let idx = 0;
  function tryNext() {
    if (idx >= candidates.length) return;
    const url = candidates[idx++];
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      faceTexture = tex;
      faceListeners.forEach((fn) => fn(tex));
    };
    img.onerror = tryNext;
    img.src = url;
  }
  tryNext();
})();

// ---------- HARİTA ----------
(async function loadMap() {
  try {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync('./map.glb');
    scene.add(gltf.scene);
    const colliders = [];
    gltf.scene.traverse((o) => { if (o.isMesh) mapMeshes.push(o); });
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

    const spanX = Math.max(8, (overall.max.x - overall.min.x) * 0.28);
    const midZ = (overall.min.z + overall.max.z) * 0.5;
    const blueY = collision.sampleGround(new THREE.Vector3(-spanX, overall.max.y, midZ - 4), mapMeshes) ?? (overall.min.y + 1);
    const redY  = collision.sampleGround(new THREE.Vector3( spanX, overall.max.y, midZ + 4), mapMeshes) ?? (overall.min.y + 1);

    BASE_SPAWNS.blue.pos.set(-spanX, blueY + 0.6, midZ - 4);
    BASE_SPAWNS.red.pos.set( spanX, redY  + 0.6, midZ + 4);
    respawnLocalPlayer();
    mapLoaded = true;
  } catch (_) {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x445544 }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    mapMeshes.push(ground);
    collision = new CollisionSystem(scene, [], { min: new THREE.Vector3(-28, -5, -28), max: new THREE.Vector3(28, 20, 28) }, player.respawnY);
    respawnLocalPlayer();
    mapLoaded = true;
  }
})();

// ---------- KARE ASKER KARAKTER (GLB YOK) ----------
function buildHandWeaponMesh(weaponId) {
  const g = new THREE.Group();
  const gunMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.78 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x854d0e, roughness: 0.68, metalness: 0.1 });

  if (weaponId === 'knife') {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.3), new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.92, roughness: 0.18 }));
    blade.position.set(0, 0, 0.16);
    g.add(blade);
    return g;
  }
  if (weaponId === 'akm') {
    const rec = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.58), gunMetal);
    rec.position.set(0, 0, 0.26);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.085, 0.22), woodMat);
    guard.position.set(0, -0.02, 0.42);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.09), woodMat);
    mag.position.set(0, -0.15, 0.34);
    mag.rotation.x = 0.28;
    g.add(rec, guard, mag);
    return g;
  }
  const slide = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.085, 0.28), gunMetal);
  slide.position.set(0, 0, 0.14);
  g.add(slide);
  return g;
}

function createSquareCharacter(team, weaponId = 'glock', addToScene = true) {
  const root = new THREE.Group();
  root.frustumCulled = false;

  const teamColor = team === 'blue' ? 0x2563eb : 0xef4444;
  const bodyMat = new THREE.MeshStandardMaterial({ color: team === 'blue' ? 0x1d4ed8 : 0xb91c1c, roughness: 0.58, metalness: 0.15, side: THREE.DoubleSide });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.72, metalness: 0.25, side: THREE.DoubleSide });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe6b892, roughness: 0.6, side: THREE.DoubleSide });
  const helmMat = new THREE.MeshStandardMaterial({ color: teamColor, roughness: 0.42, metalness: 0.35, side: THREE.DoubleSide });
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTexture || null,
    color: faceTexture ? 0xffffff : 0xe6b892,
    roughness: 0.65,
    side: THREE.DoubleSide
  });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.36), bodyMat);
  torso.position.set(0, 1.12, 0);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.44, 0.4), vestMat);
  chest.position.set(0, 1.18, 0);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.46, 0.2), vestMat);
  pack.position.set(0, 1.16, -0.25);
  root.add(torso, chest, pack);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.48, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), skinMat);
  head.position.set(0, 0.2, 0);
  const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.38), faceMat);
  facePlane.position.set(0, 0.2, 0.205);
  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.18, 0.44), helmMat);
  helmet.position.set(0, 0.35, 0);
  headPivot.add(head, facePlane, helmet);
  root.add(headPivot);

  const legLPivot = new THREE.Group();
  legLPivot.position.set(-0.17, 0.76, 0);
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.76, 0.26), bodyMat);
  legL.position.set(0, -0.38, 0);
  legLPivot.add(legL);

  const legRPivot = new THREE.Group();
  legRPivot.position.set(0.17, 0.76, 0);
  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.76, 0.26), bodyMat);
  legR.position.set(0, -0.38, 0);
  legRPivot.add(legR);
  root.add(legLPivot, legRPivot);

  const armLPivot = new THREE.Group();
  armLPivot.position.set(-0.42, 1.38, 0);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.58, 0.22), bodyMat);
  armL.position.set(0, -0.26, 0.04);
  armLPivot.add(armL);

  const armRPivot = new THREE.Group();
  armRPivot.position.set(0.42, 1.38, 0);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.58, 0.22), bodyMat);
  armR.position.set(0, -0.26, 0.04);
  armRPivot.add(armR);

  const handSlot = new THREE.Group();
  handSlot.position.set(0, -0.48, 0.12);
  handSlot.add(buildHandWeaponMesh(weaponId));
  armRPivot.add(handSlot);
  root.add(armLPivot, armRPivot);

  const marker = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.08, 0.2),
    new THREE.MeshBasicMaterial({ color: teamColor })
  );
  marker.position.set(0, 2.08, 0);

  const hitBoxMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, 2.2, 0.9),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitBoxMesh.position.set(0, 1.1, 0);

  root.add(marker, hitBoxMesh);
  root.traverse((o) => {
    if (o.isMesh) {
      o.frustumCulled = false;
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });

  const onFaceReady = (tex) => {
    faceMat.map = tex;
    faceMat.color.setHex(0xffffff);
    faceMat.needsUpdate = true;
  };
  faceListeners.add(onFaceReady);

  root.userData = {
    team,
    weaponId,
    handSlot,
    hitBoxMesh,
    articulated: { legLPivot, legRPivot, armLPivot, armRPivot, recoil: 0 },
    disposeFaceListener: () => faceListeners.delete(onFaceReady)
  };

  if (addToScene) scene.add(root);
  return root;
}

function setCharacterWeapon(charRoot, weaponId) {
  if (!charRoot || !weaponId || charRoot.userData.weaponId === weaponId) return;
  charRoot.userData.weaponId = weaponId;
  charRoot.userData.handSlot.clear();
  charRoot.userData.handSlot.add(buildHandWeaponMesh(weaponId));
}

function triggerCharacterRecoil(charRoot) {
  if (charRoot?.userData?.articulated) charRoot.userData.articulated.recoil = 0.22;
}

function updateCharacterVisuals(charRoot, dt, speed) {
  charRoot.visible = true;
  charRoot.scale.set(1, 1, 1);
  const art = charRoot.userData.articulated;
  if (!art) return;
  const t = performance.now() * (speed > 5.2 ? 0.016 : 0.01);
  const amp = speed > 0.35 ? (speed > 5.2 ? 0.72 : 0.42) : 0.03;
  art.legLPivot.rotation.x = Math.sin(t) * amp;
  art.legRPivot.rotation.x = -Math.sin(t) * amp;
  art.armLPivot.rotation.x = -0.32 - Math.sin(t) * amp * 0.35;
  art.recoil = Math.max(0, art.recoil - dt * 1.4);
  art.armRPivot.rotation.x = -0.95 - Math.sin(t) * amp * 0.15 - art.recoil;
}

// ---------- HUD, İSİM YANINDA ÖNİZLEME & AİM ASSİST ----------
const hud = new HUD();
window.__fpsUI = hud;

let previewRenderer = null, previewScene = null, previewCam = null, previewChar = null, previewHolder = null;

function updateNamePreviewTeam(team) {
  if (!previewHolder) return;
  if (previewChar) {
    previewHolder.remove(previewChar);
    previewChar.userData?.disposeFaceListener?.();
  }
  previewChar = createSquareCharacter(team, player.weaponId || 'glock', false);
  previewChar.position.set(0, -1.05, 0);
  previewHolder.add(previewChar);
}

function ensureNameCharacterPreview() {
  if (document.getElementById('name-char-preview')) return;
  const nameInput =
    document.getElementById('player-name') ||
    document.querySelector('input[placeholder*="İsim" i], input[placeholder*="Ad" i], #lobby-panel input[type="text"]');
  if (!nameInput || !nameInput.parentElement) return;

  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;align-items:center;gap:10px;width:100%';
  nameInput.parentElement.insertBefore(wrap, nameInput);
  wrap.appendChild(nameInput);

  const box = document.createElement('canvas');
  box.id = 'name-char-preview';
  box.width = 76;
  box.height = 96;
  box.style.cssText = 'width:76px;height:96px;border-radius:10px;background:rgba(15,23,42,.65);border:1px solid rgba(255,255,255,.18);flex:0 0 auto;pointer-events:none';
  wrap.appendChild(box);

  previewRenderer = new THREE.WebGLRenderer({ canvas: box, antialias: true, alpha: true });
  previewRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  previewRenderer.setSize(76, 96, false);
  previewRenderer.outputColorSpace = THREE.SRGBColorSpace;

  previewScene = new THREE.Scene();
  previewScene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.5));
  const dl = new THREE.DirectionalLight(0xffffff, 1.8);
  dl.position.set(2, 4, 3);
  previewScene.add(dl);

  previewCam = new THREE.PerspectiveCamera(42, 76 / 96, 0.1, 20);
  previewCam.position.set(0, 0.25, 3.3);
  previewCam.lookAt(0, 0.15, 0);

  previewHolder = new THREE.Group();
  previewScene.add(previewHolder);
  updateNamePreviewTeam(matchState.team);

  const renderPreview = () => {
    requestAnimationFrame(renderPreview);
    if (!previewRenderer || !previewScene || !previewCam) return;
    previewHolder.rotation.y = Math.sin(performance.now() * 0.0012) * 0.55;
    if (previewChar) updateCharacterVisuals(previewChar, 0.016, 0);
    previewRenderer.render(previewScene, previewCam);
  };
  renderPreview();
}
ensureNameCharacterPreview();

hud.settings = Object.assign({ aimAssist: true }, hud.settings || {});
try {
  const saved = JSON.parse(localStorage.getItem('fps_settings_v3') || '{}');
  if (typeof saved.aimAssist === 'boolean') hud.settings.aimAssist = saved.aimAssist;
} catch (_) {}

function ensureAimAssistControl() {
  const panel = document.getElementById('settings-panel');
  if (!panel || document.getElementById('set-aim-assist')) return;
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 0;color:#fff;font-size:13px;font-weight:700';
  row.innerHTML = '<span>Yardımcı Nişan (Aim Assist)</span><input id="set-aim-assist" type="checkbox">';
  panel.appendChild(row);
  const cb = row.querySelector('#set-aim-assist');
  cb.checked = !!hud.settings.aimAssist;
  cb.addEventListener('change', () => {
    hud.settings.aimAssist = !!cb.checked;
    try {
      const cur = JSON.parse(localStorage.getItem('fps_settings_v3') || '{}');
      cur.aimAssist = hud.settings.aimAssist;
      localStorage.setItem('fps_settings_v3', JSON.stringify(cur));
    } catch (_) {}
  });
}
ensureAimAssistControl();

function applyAimAssist(strength = 0.12) {
  if (!hud.settings?.aimAssist) return;
  let bestYaw = null, bestPitch = null, bestAngle = 0.28;
  const camPos = camera.position;
  const dirToTarget = new THREE.Vector3();

  remotePlayers.forEach((rp) => {
    if (rp.team === matchState.team) return;
    const tp = rp.mesh.position.clone().add(new THREE.Vector3(0, 1.35, 0));
    dirToTarget.subVectors(tp, camPos);
    const dist = dirToTarget.length();
    if (dist < 0.5 || dist > 65) return;
    dirToTarget.normalize();
    const targetYaw = Math.atan2(-dirToTarget.x, -dirToTarget.z);
    const targetPitch = Math.asin(Math.max(-0.99, Math.min(0.99, dirToTarget.y)));
    let dYaw = targetYaw - player.yaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    const dPitch = targetPitch - player.pitch;
    const ang = Math.hypot(dYaw, dPitch);
    if (ang < bestAngle) { bestAngle = ang; bestYaw = dYaw; bestPitch = dPitch; }
  });

  if (bestYaw !== null) {
    player.yaw += bestYaw * strength;
    player.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, player.pitch + bestPitch * strength));
  }
}

// ---------- SİLAHLAR ----------
const weapons = new WeaponSystem(scene, camera, audio, collision);
weapons.onWeaponEquipped = (id) => {
  player.weaponId = id;
  if (previewChar) setCharacterWeapon(previewChar, id);
  broadcastNet({ type: 'weapon', weaponId: id });
};
weapons.loadAll().then(() => {
  try { weapons.equip('glock'); } catch (_) {}
  refreshBagItems();
}).catch(() => {});

function refreshBagItems() {
  window.__bagItems = Object.keys(WEAPON_CONFIG).map((id) => {
    const inst = weapons.weapons?.[id], cfg = WEAPON_CONFIG[id];
    return { id, name: cfg.displayName, ammo: cfg.isMelee ? '∞' : (inst ? inst.ammo : cfg.magSize), maxAmmo: cfg.isMelee ? '∞' : cfg.magSize };
  });
  window.__currentWeapon = weapons.currentId;
  hud.refreshBag?.();
}

// ---------- AĞ (PEERJS) ----------
let peer = null;
const connections = new Map();
const remotePlayers = new Map();

function syncPlayerListUI() {
  if (typeof hud.updatePlayerList !== 'function') return;
  const all = [{ name: matchState.playerName, team: matchState.team, isSelf: true, isHost: matchState.isHost }];
  remotePlayers.forEach((rp) => all.push({ name: rp.name || 'Oyuncu', team: rp.team || 'red', isSelf: false, isHost: !!rp.isHost }));
  hud.updatePlayerList(all);
}

function broadcastNet(msg) {
  connections.forEach((c) => { if (c?.open) { try { c.send(msg); } catch (_) {} } });
}

function upsertRemotePlayer(key, data) {
  const team = data.team === 'red' ? 'red' : 'blue';
  let rp = remotePlayers.get(key);
  if (!rp) {
    rp = {
      name: data.name || 'Oyuncu',
      team,
      isHost: !!data.isHost,
      mesh: createSquareCharacter(team, data.weaponId || 'glock', true),
      lastPos: new THREE.Vector3(...(Array.isArray(data.pos) ? data.pos : [0, 0, 0])),
      speed: 0
    };
    remotePlayers.set(key, rp);
  } else if (rp.team !== team) {
    rp.mesh.userData?.disposeFaceListener?.();
    scene.remove(rp.mesh);
    rp.mesh = createSquareCharacter(team, data.weaponId || 'glock', true);
    rp.team = team;
  }
  rp.name = data.name || rp.name;
  rp.isHost = !!data.isHost;
  setCharacterWeapon(rp.mesh, data.weaponId || 'glock');
  if (Array.isArray(data.pos) && data.pos.length === 3) {
    const np = new THREE.Vector3(Number(data.pos[0]) || 0, Number(data.pos[1]) || 0, Number(data.pos[2]) || 0);
    const groundY = collision?.sampleGround?.(np, mapMeshes);
    if (groundY !== null && np.y < groundY - 0.2) np.y = groundY;
    rp.speed = np.distanceTo(rp.lastPos) / 0.07;
    rp.lastPos.copy(np);
    rp.mesh.position.copy(np);
  }
  rp.mesh.rotation.y = Number(data.yaw) || 0;
  rp.mesh.visible = true;
  syncPlayerListUI();
  return rp;
}

function bindPeerEvents(p, code, isHost) {
  matchState.isHost = isHost;
  hud.setHostCanStart?.(isHost);
  p.on('open', () => { hud.setRoomStatus(`Oda: ${code} (${isHost ? 'Host' : 'Misafir'})`); syncPlayerListUI(); });
  p.on('connection', (c) => setupConn(c));
  p.on('error', (err) => hud.setRoomStatus('Hata: ' + (err?.type || err?.message || 'Peer')));
}

function setupConn(conn) {
  if (!conn) return;
  connections.set(conn.peer, conn);
  conn.on('open', () => {
    try {
      conn.send({
        type: 'hello',
        peerId: peer?.id || '',
        name: matchState.playerName,
        team: matchState.team,
        isHost: matchState.isHost,
        weaponId: player.weaponId,
        pos: player.pos.toArray(),
        yaw: player.yaw,
        hp: player.hp,
        scores: matchState.scores,
        targetScore: matchState.targetScore
      });
    } catch (_) {}
    syncPlayerListUI();
  });
  conn.on('data', (data) => {
    if (!data?.type) return;
    const key = data.peerId || conn.peer;
    if (data.type === 'hello' || data.type === 'state') {
      upsertRemotePlayer(key, data);
      if (data.scores && !matchState.isHost) {
        matchState.scores = data.scores;
        hud.updateTeamScores(matchState.scores.blue, matchState.scores.red, matchState.targetScore);
      }
    } else if (data.type === 'weapon') {
      const rp = remotePlayers.get(key);
      if (rp) setCharacterWeapon(rp.mesh, data.weaponId);
    } else if (data.type === 'shoot') {
      const rp = remotePlayers.get(key);
      if (rp) {
        setCharacterWeapon(rp.mesh, data.weaponId || 'glock');
        triggerCharacterRecoil(rp.mesh);
      }
      const dist = Array.isArray(data.pos) ? camera.position.distanceTo(new THREE.Vector3(...data.pos)) : 6;
      playGunSound(data.weaponId || 'glock', Math.max(0.25, Math.min(1, 1 - dist / 45)));
    } else if (data.type === 'hit' && data.targetPeer === peer?.id) {
      applyLocalDamage(data.damage || 25, data.attackerTeam || 'red', data.attackerName || 'Rakip');
    } else if (data.type === 'score') {
      matchState.scores = data.scores;
      hud.updateTeamScores(matchState.scores.blue, matchState.scores.red, matchState.targetScore);
      checkMatchEnd();
    } else if (data.type === 'start' || data.type === 'rematch') {
      matchState.targetScore = data.targetScore || matchState.targetScore || 10;
      resetMatch();
      hud.closeLobby?.();
    }
  });
  conn.on('close', () => {
    remotePlayers.forEach((rp, k) => {
      if (k === conn.peer) {
        rp.mesh.userData?.disposeFaceListener?.();
        scene.remove(rp.mesh);
        remotePlayers.delete(k);
      }
    });
    connections.delete(conn.peer);
    syncPlayerListUI();
  });
}

function createRoom(code, targetScore) {
  const roomCode = (code || Math.random().toString(36).slice(2, 7)).toUpperCase();
  hud.setRoomCodeInput?.(roomCode);
  matchState.targetScore = targetScore;
  try { peer?.destroy(); } catch (_) {}
  peer = new Peer('FPSARENA_' + roomCode);
  bindPeerEvents(peer, roomCode, true);
}

function joinRoom(code) {
  if (!code) return hud.setRoomStatus?.('Önce oda kodu gir.');
  try { peer?.destroy(); } catch (_) {}
  peer = new Peer();
  bindPeerEvents(peer, code, false);
  peer.on('open', () => {
    try { setupConn(peer.connect('FPSARENA_' + code)); } catch (_) {}
  });
}

function addTeamScore(team) {
  if (matchState.ended) return;
  matchState.scores[team] = (matchState.scores[team] || 0) + 1;
  hud.updateTeamScores(matchState.scores.blue, matchState.scores.red, matchState.targetScore);
  broadcastNet({ type: 'score', scores: matchState.scores });
  checkMatchEnd();
}

function checkMatchEnd() {
  if (matchState.scores.blue >= matchState.targetScore) { matchState.ended = true; hud.showMatchEnd?.('MAVİ TAKIM KAZANDI!'); }
  else if (matchState.scores.red >= matchState.targetScore) { matchState.ended = true; hud.showMatchEnd?.('KIRMIZI TAKIM KAZANDI!'); }
}

function resetMatch() {
  matchState.ended = false;
  matchState.scores = { blue: 0, red: 0 };
  player.score = 0;
  hud.updateScore?.(0);
  hud.updateTeamScores?.(0, 0, matchState.targetScore);
  document.getElementById('match-end-banner')?.classList.add('hidden');
  Object.values(weapons.weapons || {}).forEach((inst) => {
    if (inst && !inst.cfg?.isMelee) inst.ammo = inst.cfg.magSize;
  });
  const cur = weapons.getCurrent?.();
  if (cur) hud.updateAmmo?.(cur.cfg.isMelee ? '∞' : cur.ammo, cur.cfg.isMelee ? '∞' : cur.maxAmmo);
  respawnLocalPlayer();
}

function triggerRematch() {
  resetMatch();
  broadcastNet({ type: 'rematch', targetScore: matchState.targetScore });
}

function respawnLocalPlayer() {
  const base = BASE_SPAWNS[matchState.team] || BASE_SPAWNS.blue;
  player.spawn = base.pos.clone();
  player.pos.copy(base.pos);
  player.vel.set(0, 0, 0);
  player.hp = 100;
  player.yaw = base.yaw;
  player.pitch = 0;
  camera.position.set(player.pos.x, player.pos.y + player.eyeHeight, player.pos.z);
  hud.updateHP?.(100);
}

function applyLocalDamage(dmg, attackerTeam, attackerName) {
  if (matchState.ended) return;
  player.hp -= dmg;
  hud.updateHP?.(player.hp);
  hud.showDamageFlash?.();
  player.shake = 0.09;
  if (player.hp <= 0) {
    hud.pushKillFeed?.(`${attackerName} seni vurdu`);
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
      hud.showHitMarker?.();
      player.score += 10;
      hud.updateScore?.(player.score);
      const c = connections.get(peerId);
      if (c?.open) {
        try { c.send({ type: 'hit', targetPeer: peerId, damage: cfg.damage, attackerTeam: matchState.team, attackerName: matchState.playerName }); } catch (_) {}
      }
    }
  });
};

function canPlayGame() {
  return !hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen && !hud.buttonEditMode && !matchState.ended;
}

function triggerLocalShoot(nowSec) {
  userInteracted = true;
  if (!canPlayGame()) return;
  applyAimAssist(0.12);
  const inst = weapons.getCurrent?.();
  const fired = !!weapons.tryShoot?.(nowSec);
  if (!fired || !inst) return;

  hud.updateAmmo?.(inst.cfg.isMelee ? '∞' : inst.ammo, inst.cfg.isMelee ? '∞' : inst.maxAmmo);
  player.pitch += inst.cfg.recoilPitch || 0;
  player.yaw += (Math.random() - 0.5) * (inst.cfg.recoilYaw || 0) * 2;
  playGunSound(inst.id, 1);
  broadcastNet({ type: 'shoot', peerId: peer?.id || '', weaponId: inst.id, pos: player.pos.toArray() });
}

hud.onTeamSelect = (t) => { matchState.team = t; updateNamePreviewTeam(t); respawnLocalPlayer(); syncPlayerListUI(); };
hud.onNameChange = (n) => { matchState.playerName = n || 'Oyuncu'; syncPlayerListUI(); };
hud.onCreateRoom = (code, target) => createRoom(code, target);
hud.onJoinRoom = (code) => joinRoom(code);
hud.onStartMatch = (target) => { if (!matchState.isHost) return; matchState.targetScore = target; resetMatch(); broadcastNet({ type: 'start', targetScore: target }); };
hud.onRematch = () => triggerRematch();
document.getElementById('btn-rematch')?.addEventListener('click', () => triggerRematch());

hud.onShoot = () => triggerLocalShoot(performance.now() * 0.001);
hud.onReload = () => { if (canPlayGame()) weapons.reload?.(); };
hud.onJump = () => {
  if (canPlayGame() && player.onGround) {
    const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    player.vel.x += fwd.x * 1.6;
    player.vel.z += fwd.z * 1.6;
    player.vel.y = player.jumpVel;
    player.onGround = false;
  }
};
hud.onADS = (a) => {
  if (!canPlayGame()) return;
  weapons.setADS?.(a);
  if (a) applyAimAssist(0.35);
  const inst = weapons.getCurrent?.();
  if (inst) { camera.fov = a ? inst.cfg.adsFov : inst.cfg.normalFov; camera.updateProjectionMatrix(); }
};
hud.onMove = (dx, dy) => { player.joyX = dx; player.joyY = dy; };
hud.onLook = (dx, dy) => {
  if (!canPlayGame()) return;
  const s = (hud.settings?.sensitivity ?? 1) * 0.0025;
  player.yaw -= dx * s;
  player.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, player.pitch - dy * s));
};
hud.onEquip = (id) => weapons.equip?.(id);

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
  if (gy !== null && np.y <= gy + 0.01) { np.y = gy; player.vel.y = 0; player.onGround = true; }
  else player.onGround = false;
  player.pos.copy(np);
  if (collision.checkFall(player.pos)) respawnLocalPlayer();

  player.shake = Math.max(0, player.shake - dt * 0.45);
  camera.position.set(player.pos.x + (Math.random() - 0.5) * player.shake, player.pos.y + player.eyeHeight + (Math.random() - 0.5) * player.shake, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');

  if (moving && player.onGround) { walkCycle += dt * (running ? 12 : 8); weapons.setMovementState?.(running ? 'run' : 'walk'); }
  else if (!player.onGround) weapons.setMovementState?.('jump');
  else weapons.setMovementState?.('idle');

  const bp = weapons.basePos;
  if (weapons.rigRoot && bp) {
    if (moving && player.onGround) weapons.rigRoot.position.set(bp.x + Math.cos(walkCycle * 2) * 0.008, bp.y + Math.abs(Math.sin(walkCycle)) * 0.012, bp.z);
    else weapons.rigRoot.position.lerp(bp, 0.12);
  }
}

function animate() {
  requestAnimationFrame(animate);
  const now = performance.now(), dt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;
  accum += dt;
  while (accum >= FIXED_DT) {
    if (mapLoaded && !hud.lobbyOpen && !matchState.ended) updatePlayer(FIXED_DT);
    accum -= FIXED_DT;
  }

  try { weapons.update?.(dt); } catch (_) {}
  try { if (mapLoaded) weapons.updatePickups?.(dt, player.pos, (id) => weapons.equip?.(id)); } catch (_) {}
  remotePlayers.forEach((rp) => { try { updateCharacterVisuals(rp.mesh, dt, rp.speed); } catch (_) {} });

  if (hud.fireHeld && canPlayGame()) {
    triggerLocalShoot(now * 0.001);
  }

  netTick += dt;
  if (netTick >= 0.07) {
    netTick = 0;
    broadcastNet({
      type: 'state',
      peerId: peer?.id || '',
      name: matchState.playerName,
      team: matchState.team,
      isHost: matchState.isHost,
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

globalVolume = hud.settings?.volume ?? 0.9;
syncPlayerListUI();
hud.updateTeamScores?.(0, 0, matchState.targetScore);
animate();
setInterval(refreshBagItems, 2000);
