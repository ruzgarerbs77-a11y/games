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
scene.fog = new THREE.Fog(0x87a9c9, 35, 125);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 200);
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
const HAT_OPTIONS = ['none', 'cap', 'beanie', 'helmet', 'crown'];
const HAT_LABELS = { none: 'Şapkasız', cap: 'Kasket', beanie: 'Bere', helmet: 'Taktik Kask', crown: 'Taç' };

const matchState = {
  playerName: 'Oyuncu',
  team: 'blue',
  hat: 'cap',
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
  joyX: 0,
  joyY: 0,
  shake: 0,
  weaponId: 'glock'
};

let collision = new CollisionSystem(scene, [], null, player.respawnY);
let mapMeshes = [];
let mapLoaded = false;

// ---------- SES MOTORU ----------
const audio = new AudioManager();
window.__fpsAudio = audio;
let sfxCtx = null, globalVolume = 0.9, lastSfxTime = 0, userInteracted = false;
const soundBuffers = { glock: null, akm: null };
let soundLoadStarted = false;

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
  if (!userInteracted || !sfxCtx || sfxCtx.state !== 'running') return;
  const nowMs = performance.now();
  if (nowMs - lastSfxTime < (weaponId === 'akm' ? 85 : 65)) return;
  lastSfxTime = nowMs;
  const vol = Math.max(0.08, Math.min(1, globalVolume * scale));
  const key = weaponId === 'akm' ? 'akm' : weaponId === 'glock' ? 'glock' : null;
  if (key && soundBuffers[key]) {
    const src = sfxCtx.createBufferSource(), g = sfxCtx.createGain();
    src.buffer = soundBuffers[key];
    g.gain.value = vol;
    src.connect(g);
    g.connect(sfxCtx.destination);
    src.start();
    return;
  }
  const now = sfxCtx.currentTime, len = weaponId === 'akm' ? 0.2 : 0.1;
  const buf = sfxCtx.createBuffer(1, Math.floor(sfxCtx.sampleRate * len), sfxCtx.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ch.length * 0.25));
  const src = sfxCtx.createBufferSource(), flt = sfxCtx.createBiquadFilter(), g = sfxCtx.createGain();
  src.buffer = buf;
  flt.type = 'lowpass';
  flt.frequency.value = weaponId === 'akm' ? 1100 : 2400;
  g.gain.setValueAtTime(0.6 * vol, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + len);
  src.connect(flt); flt.connect(g); g.connect(sfxCtx.destination);
  src.start(now);
}

// ---------- YÜZ KAPLAMASI (IMG_9419.jpeg) ----------
let faceTexture = null;
const faceListeners = new Set();
(() => {
  const candidates = ['./IMG_9419.jpeg', './img_9419.jpeg', './IMG_9419.jpg', './yuz.jpeg'];
  let idx = 0;
  function tryNext() {
    if (idx >= candidates.length) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const t = new THREE.Texture(img);
      t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      faceTexture = t;
      faceListeners.forEach((fn) => fn(t));
    };
    img.onerror = tryNext;
    img.src = candidates[idx++];
  }
  tryNext();
})();

// ---------- HARİTA ----------
(async () => {
  try {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync('./map.glb');
    scene.add(gltf.scene);
    const colliders = [];
    gltf.scene.traverse((o) => { if (o.isMesh) mapMeshes.push(o); });
    mapMeshes.forEach((m) => {
      const b = new THREE.Box3().setFromObject(m), s = b.getSize(new THREE.Vector3());
      if (s.y > 0.5 && (s.x < 16 || s.z < 16)) colliders.push(b);
    });
    const ov = new THREE.Box3().setFromObject(gltf.scene);
    collision = new CollisionSystem(
      scene,
      colliders,
      { min: new THREE.Vector3(ov.min.x + 0.5, ov.min.y, ov.min.z + 0.5), max: new THREE.Vector3(ov.max.x - 0.5, ov.max.y + 10, ov.max.z - 0.5) },
      player.respawnY
    );
    const spanX = Math.max(8, (ov.max.x - ov.min.x) * 0.28), midZ = (ov.min.z + ov.max.z) * 0.5;
    const bY = collision.sampleGround(new THREE.Vector3(-spanX, ov.max.y, midZ - 4), mapMeshes) ?? (ov.min.y + 1);
    const rY = collision.sampleGround(new THREE.Vector3( spanX, ov.max.y, midZ + 4), mapMeshes) ?? (ov.min.y + 1);
    BASE_SPAWNS.blue.pos.set(-spanX, bY + 0.6, midZ - 4);
    BASE_SPAWNS.red.pos.set(spanX, rY + 0.6, midZ + 4);
  } catch (_) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x445544 }));
    g.rotation.x = -Math.PI / 2;
    scene.add(g);
    mapMeshes.push(g);
  }
  respawnLocalPlayer();
  mapLoaded = true;
})();

// ---------- KARAKTER + ŞAPKA ÖZELLEŞTİRME ----------
function buildHandWeapon(weaponId) {
  const g = new THREE.Group();
  if (weaponId === 'knife') {
    const hilt = new THREE.Mesh(
      new THREE.BoxGeometry(0.032, 0.032, 0.075),
      new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.75 })
    );
    hilt.position.set(0, 0, 0.03);
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.018, 0.032, 0.145),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.2 })
    );
    blade.position.set(0, 0, 0.135);
    g.add(hilt, blade);
    return g;
  }
  const len = weaponId === 'akm' ? 0.56 : 0.28;
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(0.07, 0.09, len),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.3 })
  );
  m.position.set(0, 0, len * 0.5);
  g.add(m);
  return g;
}

function buildHatMesh(hatId, teamColor) {
  const g = new THREE.Group();
  if (!hatId || hatId === 'none') return g;
  const dark = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7 });
  const teamMat = new THREE.MeshStandardMaterial({ color: teamColor, roughness: 0.45, metalness: 0.25 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.8 });

  if (hatId === 'cap') {
    const dome = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.42), teamMat);
    dome.position.set(0, 0.24, 0);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.04, 0.22), dark);
    brim.position.set(0, 0.18, 0.26);
    g.add(dome, brim);
  } else if (hatId === 'beanie') {
    const dome = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.22, 0.44), dark);
    dome.position.set(0, 0.27, 0);
    const pom = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), teamMat);
    pom.position.set(0, 0.43, 0);
    g.add(dome, pom);
  } else if (hatId === 'helmet') {
    const dome = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.2, 0.48), teamMat);
    dome.position.set(0, 0.26, 0);
    const earL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.22), dark);
    earL.position.set(-0.25, 0.16, 0);
    const earR = earL.clone();
    earR.position.x = 0.25;
    g.add(dome, earL, earR);
  } else if (hatId === 'crown') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.4), gold);
    base.position.set(0, 0.25, 0);
    const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.09), gold); p1.position.set(-0.14, 0.36, 0.14);
    const p2 = p1.clone(); p2.position.set(0.14, 0.36, 0.14);
    const p3 = p1.clone(); p3.position.set(-0.14, 0.36, -0.14);
    const p4 = p1.clone(); p4.position.set(0.14, 0.36, -0.14);
    g.add(base, p1, p2, p3, p4);
  }
  return g;
}

function createSquareCharacter(team, weaponId = 'glock', hatId = 'cap') {
  const root = new THREE.Group();
  root.frustumCulled = false;
  const col = team === 'blue' ? 0x2563eb : 0xef4444;
  const bodyMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.55, side: THREE.DoubleSide });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7, side: THREE.DoubleSide });
  const faceMat = new THREE.MeshStandardMaterial({ map: faceTexture || null, color: faceTexture ? 0xffffff : 0xe6b892, side: THREE.DoubleSide });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.36), bodyMat); torso.position.y = 1.12;
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.44, 0.4), vestMat); chest.position.y = 1.18;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), bodyMat); head.position.y = 1.68;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.38), faceMat); face.position.set(0, 1.68, 0.205);

  const hatSlot = new THREE.Group();
  hatSlot.position.set(0, 1.68, 0);
  hatSlot.add(buildHatMesh(hatId, col));

  const armR = new THREE.Group(); armR.position.set(0.42, 1.38, 0);
  const armMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.58, 0.22), bodyMat); armMesh.position.set(0, -0.26, 0.04); armR.add(armMesh);
  const handSlot = new THREE.Group(); handSlot.position.set(0, -0.48, 0.12); handSlot.add(buildHandWeapon(weaponId)); armR.add(handSlot);

  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.76, 0.26), bodyMat); legL.position.set(-0.17, 0.38, 0);
  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.76, 0.26), bodyMat); legR.position.set(0.17, 0.38, 0);

  const hitBoxMesh = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.35, 1.15), new THREE.MeshBasicMaterial({ visible: false }));
  hitBoxMesh.position.y = 1.15;

  root.add(torso, chest, head, face, hatSlot, armR, legL, legR, hitBoxMesh);
  const onFace = (t) => { faceMat.map = t; faceMat.color.setHex(0xffffff); faceMat.needsUpdate = true; };
  faceListeners.add(onFace);
  root.userData = { team, weaponId, hatId, hatSlot, handSlot, armR, recoil: 0, hitBoxMesh, dispose: () => faceListeners.delete(onFace) };
  scene.add(root);
  return root;
}

function setCharacterHat(charRoot, hatId) {
  if (!charRoot || !hatId || charRoot.userData.hatId === hatId) return;
  const col = charRoot.userData.team === 'blue' ? 0x2563eb : 0xef4444;
  charRoot.userData.hatId = hatId;
  charRoot.userData.hatSlot.clear();
  charRoot.userData.hatSlot.add(buildHatMesh(hatId, col));
}

// ---------- HUD & ŞAPKA SEÇİCİ ----------
const hud = new HUD();
window.__fpsUI = hud;
hud.settings = Object.assign({ aimAssist: true }, hud.settings || {});

function ensureHatPicker() {
  if (document.getElementById('hat-select')) return;
  const nameInput = document.getElementById('player-name') || document.querySelector('#lobby-panel input[type="text"]');
  if (!nameInput || !nameInput.parentElement) return;
  const sel = document.createElement('select');
  sel.id = 'hat-select';
  sel.style.cssText = 'padding:8px 10px;border-radius:8px;background:#0f172a;color:#fff;border:1px solid rgba(255,255,255,.2);font-weight:700';
  HAT_OPTIONS.forEach((k) => {
    const opt = document.createElement('option');
    opt.value = k;
    opt.textContent = HAT_LABELS[k];
    if (k === matchState.hat) opt.selected = true;
    sel.appendChild(opt);
  });
  sel.addEventListener('change', () => {
    matchState.hat = sel.value;
    broadcastNet({ type: 'hat', peerId: peer?.id || '', hat: matchState.hat });
  });
  nameInput.parentElement.appendChild(sel);
}
ensureHatPicker();

function applyGentleAimAssist() {
  if (!hud.settings?.aimAssist) return;
  let bestYaw = null, bestPitch = null, bestAngle = 0.14;
  const camPos = camera.position;
  const dir = new THREE.Vector3();
  remotePlayers.forEach((rp) => {
    if (rp.team === matchState.team) return;
    const tp = rp.mesh.position.clone().add(new THREE.Vector3(0, 1.35, 0));
    dir.subVectors(tp, camPos);
    const dist = dir.length();
    if (dist < 1 || dist > 95) return;
    dir.normalize();
    const tYaw = Math.atan2(-dir.x, -dir.z);
    const tPitch = Math.asin(Math.max(-0.99, Math.min(0.99, dir.y)));
    let dYaw = tYaw - player.yaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    const dPitch = tPitch - player.pitch;
    const ang = Math.hypot(dYaw, dPitch);
    if (ang < bestAngle) { bestAngle = ang; bestYaw = dYaw; bestPitch = dPitch; }
  });
  if (bestYaw !== null) {
    player.yaw += bestYaw * 0.035;
    player.pitch = Math.max(-1.5, Math.min(1.5, player.pitch + bestPitch * 0.035));
  }
}

// ---------- SİLAHLAR ----------
const weapons = new WeaponSystem(scene, camera, audio, collision);
weapons.onWeaponEquipped = (id) => { player.weaponId = id; broadcastNet({ type: 'weapon', weaponId: id }); };
weapons.loadAll().then(() => { try { weapons.equip('glock'); } catch (_) {} }).catch(() => {});

// ---------- AĞ (PEERJS) ----------
let peer = null;
const connections = new Map(), remotePlayers = new Map();
const syncPlayerListUI = () => hud.updatePlayerList?.([
  { name: matchState.playerName, team: matchState.team, isSelf: true, isHost: matchState.isHost },
  ...[...remotePlayers.values()].map((r) => ({ name: r.name, team: r.team, isSelf: false, isHost: r.isHost }))
]);
const broadcastNet = (m) => connections.forEach((c) => { if (c?.open) { try { c.send(m); } catch (_) {} } });

function upsertRemote(key, d) {
  const team = d.team === 'red' ? 'red' : 'blue';
  const hat = HAT_OPTIONS.includes(d.hat) ? d.hat : 'cap';
  let rp = remotePlayers.get(key);
  if (!rp) {
    rp = { name: d.name || 'Oyuncu', team, hat, isHost: !!d.isHost, mesh: createSquareCharacter(team, d.weaponId || 'glock', hat), lastPos: new THREE.Vector3(), speed: 0 };
    remotePlayers.set(key, rp);
  } else if (rp.team !== team) {
    rp.mesh.userData.dispose();
    scene.remove(rp.mesh);
    rp.mesh = createSquareCharacter(team, d.weaponId || 'glock', hat);
    rp.team = team;
  }
  rp.name = d.name || rp.name;
  rp.hat = hat;
  rp.isHost = !!d.isHost;
  setCharacterHat(rp.mesh, hat);
  if (d.weaponId && rp.mesh.userData.weaponId !== d.weaponId) {
    rp.mesh.userData.weaponId = d.weaponId;
    rp.mesh.userData.handSlot.clear();
    rp.mesh.userData.handSlot.add(buildHandWeapon(d.weaponId));
  }
  if (Array.isArray(d.pos)) {
    const np = new THREE.Vector3(...d.pos);
    const gy = collision?.sampleGround?.(np, mapMeshes);
    if (gy !== null && np.y > gy + 0.15) np.y = gy;
    rp.speed = np.distanceTo(rp.lastPos) / 0.07;
    rp.lastPos.copy(np);
    rp.mesh.position.copy(np);
  }
  rp.mesh.rotation.y = (Number(d.yaw) || 0) + Math.PI;
  syncPlayerListUI();
}

function setupConn(conn) {
  connections.set(conn.peer, conn);
  conn.on('open', () => {
    conn.send({
      type: 'hello',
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
    syncPlayerListUI();
  });
  conn.on('data', (d) => {
    if (!d?.type) return;
    const key = d.peerId || conn.peer;
    if (d.type === 'hello' || d.type === 'state') upsertRemote(key, d);
    else if (d.type === 'hat') { const rp = remotePlayers.get(key); if (rp) setCharacterHat(rp.mesh, d.hat); }
    else if (d.type === 'shoot') { const rp = remotePlayers.get(key); if (rp) rp.mesh.userData.recoil = 0.22; playGunSound(d.weaponId || 'glock', 0.7); }
    else if (d.type === 'hit' && d.targetPeer === peer?.id) {
      player.hp -= d.damage || 25;
      hud.updateHP?.(player.hp);
      hud.showDamageFlash?.();
      if (player.hp <= 0) { addTeamScore(d.attackerTeam || 'red'); respawnLocalPlayer(); }
    } else if (d.type === 'score') {
      matchState.scores = d.scores;
      hud.updateTeamScores?.(matchState.scores.blue, matchState.scores.red, matchState.targetScore);
    } else if (d.type === 'start' || d.type === 'rematch') {
      resetMatch();
      hud.closeLobby?.();
    }
  });
  conn.on('close', () => {
    const rp = remotePlayers.get(conn.peer);
    if (rp) { rp.mesh.userData.dispose(); scene.remove(rp.mesh); }
    remotePlayers.delete(conn.peer);
    connections.delete(conn.peer);
    syncPlayerListUI();
  });
}

function bindPeer(p, code, isHost) {
  matchState.isHost = isHost;
  hud.setHostCanStart?.(isHost);
  p.on('open', () => { hud.setRoomStatus?.(`Oda: ${code} (${isHost ? 'Host' : 'Misafir'})`); syncPlayerListUI(); });
  p.on('connection', setupConn);
  p.on('error', (e) => hud.setRoomStatus?.('Hata: ' + (e?.type || e?.message)));
}
function createRoom(code, target) { const rc = (code || Math.random().toString(36).slice(2, 7)).toUpperCase(); hud.setRoomCodeInput?.(rc); matchState.targetScore = target; peer?.destroy(); peer = new Peer('FPSARENA_' + rc); bindPeer(peer, rc, true); }
function joinRoom(code) { if (!code) return; peer?.destroy(); peer = new Peer(); bindPeer(peer, code, false); peer.on('open', () => setupConn(peer.connect('FPSARENA_' + code))); }
function addTeamScore(team) { if (matchState.ended) return; matchState.scores[team] = (matchState.scores[team] || 0) + 1; hud.updateTeamScores?.(matchState.scores.blue, matchState.scores.red, matchState.targetScore); broadcastNet({ type: 'score', scores: matchState.scores }); if (matchState.scores[team] >= matchState.targetScore) { matchState.ended = true; hud.showMatchEnd?.(team === 'blue' ? 'MAVİ TAKIM KAZANDI!' : 'KIRMIZI TAKIM KAZANDI!'); } }
function resetMatch() { matchState.ended = false; matchState.scores = { blue: 0, red: 0 }; player.score = 0; hud.updateScore?.(0); hud.updateTeamScores?.(0, 0, matchState.targetScore); Object.values(weapons.weapons || {}).forEach((i) => { if (i && !i.cfg?.isMelee) i.ammo = i.cfg.magSize; }); respawnLocalPlayer(); }
function respawnLocalPlayer() { const b = BASE_SPAWNS[matchState.team] || BASE_SPAWNS.blue; player.pos.copy(b.pos); player.vel.set(0, 0, 0); player.hp = 100; player.yaw = b.yaw; player.pitch = 0; hud.updateHP?.(100); }

weapons.onHitScan = (cfg) => {
  if (matchState.ended) return;
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(0, 0), camera);
  ray.far = Math.max(cfg.range || 140, 140);
  remotePlayers.forEach((rp, id) => {
    if (rp.team === matchState.team) return;
    const hit = ray.intersectObject(rp.mesh.userData.hitBoxMesh, false).length > 0 || ray.intersectObject(rp.mesh, true).length > 0;
    if (hit) {
      hud.showHitMarker?.();
      player.score += 10;
      hud.updateScore?.(player.score);
      const c = connections.get(id);
      if (c?.open) c.send({ type: 'hit', targetPeer: id, damage: cfg.damage, attackerTeam: matchState.team, attackerName: matchState.playerName });
    }
  });
};

const canPlay = () => !hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen && !hud.buttonEditMode && !matchState.ended;
function triggerShoot(nowSec) {
  userInteracted = true;
  if (!canPlay()) return;
  applyGentleAimAssist();
  const inst = weapons.getCurrent?.();
  if (!weapons.tryShoot?.(nowSec) || !inst) return;
  hud.updateAmmo?.(inst.cfg.isMelee ? '∞' : inst.ammo, inst.cfg.isMelee ? '∞' : inst.maxAmmo);
  playGunSound(inst.id, 1);
  broadcastNet({ type: 'shoot', peerId: peer?.id || '', weaponId: inst.id, pos: player.pos.toArray() });
}

hud.onTeamSelect = (t) => { matchState.team = t; respawnLocalPlayer(); syncPlayerListUI(); };
hud.onNameChange = (n) => { matchState.playerName = n || 'Oyuncu'; syncPlayerListUI(); };
hud.onCreateRoom = createRoom;
hud.onJoinRoom = joinRoom;
hud.onStartMatch = (t) => { if (!matchState.isHost) return; matchState.targetScore = t; resetMatch(); broadcastNet({ type: 'start', targetScore: t }); };
hud.onRematch = () => { resetMatch(); broadcastNet({ type: 'rematch', targetScore: matchState.targetScore }); };
hud.onShoot = () => triggerShoot(performance.now() * 0.001);
hud.onReload = () => { if (canPlay()) weapons.reload?.(); };
hud.onJump = () => { if (canPlay() && player.onGround) { player.vel.y = player.jumpVel; player.onGround = false; } };
hud.onADS = (a) => { if (!canPlay()) return; weapons.setADS?.(a); if (a) applyGentleAimAssist(); const i = weapons.getCurrent?.(); if (i) { camera.fov = a ? i.cfg.adsFov : i.cfg.normalFov; camera.updateProjectionMatrix(); } };
hud.onMove = (dx, dy) => { player.joyX = dx; player.joyY = dy; };
hud.onLook = (dx, dy) => { if (!canPlay()) return; const s = (hud.settings?.sensitivity ?? 1) * 0.0025; player.yaw -= dx * s; player.pitch = Math.max(-1.5, Math.min(1.5, player.pitch - dy * s)); };
hud.onEquip = (id) => weapons.equip?.(id);

let last = performance.now(), accum = 0, netTick = 0;
function animate() {
  requestAnimationFrame(animate);
  const now = performance.now(), dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  accum += dt;
  while (accum >= 1 / 90) {
    if (mapLoaded && !hud.lobbyOpen && !matchState.ended) {
      const f = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw)), r = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
      const dir = new THREE.Vector3().addScaledVector(f, -(player.joyY || 0)).addScaledVector(r, player.joyX || 0);
      if (dir.lengthSq() > 1) dir.normalize();
      const sp = (Math.abs(player.joyY || 0) > 0.7 || Math.abs(player.joyX || 0) > 0.7) ? player.speedRun : player.speedWalk;
      player.vel.x = dir.x * sp; player.vel.z = dir.z * sp; player.vel.y += player.gravity * (1 / 90);
      const np = collision.moveWithSlide(player.pos, new THREE.Vector3(player.vel.x / 90, player.vel.y / 90, player.vel.z / 90), mapMeshes);
      const gy = collision.sampleGround(np, mapMeshes);
      if (gy !== null && np.y <= gy + 0.01) { np.y = gy; player.vel.y = 0; player.onGround = true; } else player.onGround = false;
      player.pos.copy(np);
      if (collision.checkFall(player.pos)) respawnLocalPlayer();
      camera.position.set(player.pos.x, player.pos.y + player.eyeHeight, player.pos.z);
      camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    }
    accum -= 1 / 90;
  }
  weapons.update?.(dt);
  remotePlayers.forEach((rp) => { rp.mesh.userData.recoil = Math.max(0, rp.mesh.userData.recoil - dt * 1.4); rp.mesh.userData.armR.rotation.x = -0.95 - rp.mesh.userData.recoil; });
  if (hud.fireHeld && canPlay()) triggerShoot(now * 0.001);
  if ((netTick += dt) >= 0.07) {
    netTick = 0;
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
  renderer.render(scene, camera);
}
window.addEventListener('resize', () => { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); });
syncPlayerListUI();
hud.updateTeamScores?.(0, 0, matchState.targetScore);
animate();
