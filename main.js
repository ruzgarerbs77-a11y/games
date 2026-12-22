// main.js — character.glb + yürütme/koşturma + eldeki silah + kan + noclip fix + hava/kalite + online oda

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CollisionSystem } from './collision.js';
import { AudioManager } from './audio.js';
import { WeaponSystem, WEAPON_CONFIG } from './weapons.js';
import { HUD } from './ui-hud.js';

window.addEventListener('error', (e) => HUD.showError('Hata: ' + (e.message || 'Bilinmeyen hata')));
window.addEventListener('unhandledrejection', (e) => HUD.showError('Promise hatası: ' + (e.reason?.message || e.reason)));
document.getElementById('error-close')?.addEventListener('click', () => document.getElementById('error-banner')?.classList.add('hidden'));

const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87a9c9);
scene.fog = new THREE.Fog(0x87a9c9, 25, 75);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 140);
camera.rotation.order = 'YXZ';
scene.add(camera);

const hemi = new THREE.HemisphereLight(0xffffff, 0x334455, 1.15); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.7); sun.position.set(30, 50, 20); scene.add(sun);

// Yağmur / Kar parçacıkları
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
    clear:   { bg: 0x87a9c9, fogNear: 28, fogFar: 80, sun: 1.7, hemi: 1.15, pColor: 0xdbeafe, pSize: 0.14, rain: false },
    morning: { bg: 0xf4c095, fogNear: 24, fogFar: 75, sun: 1.5, hemi: 1.1,  pColor: 0xffffff, pSize: 0.12, rain: false },
    evening: { bg: 0x2b2d42, fogNear: 16, fogFar: 55, sun: 0.65,hemi: 0.65, pColor: 0xffaa66, pSize: 0.12, rain: false },
    rain:    { bg: 0x475569, fogNear: 14, fogFar: 48, sun: 0.55,hemi: 0.7,  pColor: 0x93c5fd, pSize: 0.18, rain: true },
    snow:    { bg: 0xcbd5e1, fogNear: 14, fogFar: 46, sun: 0.9, hemi: 1.0,  pColor: 0xffffff, pSize: 0.22, rain: true }
  };
  const p = presets[mode] || presets.clear;
  scene.background = new THREE.Color(p.bg);
  scene.fog = new THREE.Fog(p.bg, p.fogNear, p.fogFar);
  sun.intensity = p.sun; hemi.intensity = p.hemi;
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
  if (q === 'low') { renderer.setPixelRatio(1); renderer.toneMappingExposure = 0.95; }
  else if (q === 'high') { renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); renderer.toneMappingExposure = 1.18; }
  else { renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5)); renderer.toneMappingExposure = 1.05; }
}

// Kan parçacıkları
const bloodParticles = [];
function spawnBloodEffect(pos) {
  const mat = new THREE.MeshBasicMaterial({ color: 0xb91c1c });
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), mat);
    m.position.copy(pos);
    const vel = new THREE.Vector3((Math.random() - 0.5) * 5, Math.random() * 4 + 1, (Math.random() - 0.5) * 5);
    scene.add(m);
    bloodParticles.push({ m, vel, life: 0.55 });
  }
}

const SPAWNS = { blue: new THREE.Vector3(-10, 0.2, 0), red: new THREE.Vector3(10, 0.2, 0) };
const matchState = { playerName: 'Oyuncu', team: 'blue', targetScore: 10, scores: { blue: 0, red: 0 }, ended: false, isHost: true };

const player = {
  pos: SPAWNS.blue.clone(), vel: new THREE.Vector3(), yaw: -Math.PI / 2, pitch: 0,
  onGround: false, hp: 100, score: 0, spawn: SPAWNS.blue.clone(), respawnY: -15,
  speedWalk: 4.2, speedRun: 6.8, jumpVel: 5.2, gravity: -16, eyeHeight: 1.65,
  joyX: 0, joyY: 0, shake: 0, weaponId: 'glock'
};

let collision = new CollisionSystem(scene, [], null, player.respawnY);
let mapMeshes = []; let mapLoaded = false;

const loader = new GLTFLoader();
let sharedCharGLTF = null;
(async function loadCharTemplate() {
  for (const path of ['./character.glb', './Game/character.glb']) {
    try { const gltf = await loader.loadAsync(encodeURI(path)); if (gltf?.scene) { sharedCharGLTF = gltf; break; } } catch (e) {}
  }
})();

(async function loadMap() {
  try {
    const gltf = await loader.loadAsync('./map.glb');
    scene.add(gltf.scene);
    const colliders = [];
    gltf.scene.traverse(o => {
      if (o.isMesh) {
        mapMeshes.push(o);
        if (o.material?.map) o.material.map.colorSpace = THREE.SRGBColorSpace;
      }
    });
    mapMeshes.forEach(mesh => {
      mesh.updateWorldMatrix(true, false);
      const box = new THREE.Box3().setFromObject(mesh), size = box.getSize(new THREE.Vector3());
      if (size.y > 0.5 && (size.x < 16 || size.z < 16) && !(size.y < 0.7 && Math.abs(box.min.y) < 0.4)) colliders.push(box);
    });
    const overall = new THREE.Box3().setFromObject(gltf.scene);
    collision = new CollisionSystem(scene, colliders, { min: new THREE.Vector3(overall.min.x + 0.5, overall.min.y, overall.min.z + 0.5), max: new THREE.Vector3(overall.max.x - 0.5, overall.max.y + 10, overall.max.z - 0.5) }, player.respawnY);
    const gy = collision.sampleGround(new THREE.Vector3(0, overall.max.y, 0), mapMeshes) ?? (overall.min.y + 1);
    SPAWNS.blue.set(-8, gy, 0); SPAWNS.red.set(8, gy, 0);
    respawnLocalPlayer(); mapLoaded = true;
  } catch (e) {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x445544 }));
    ground.rotation.x = -Math.PI / 2; scene.add(ground); mapMeshes.push(ground);
    const colliders = [];
    for (let i = 0; i < 8; i++) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2.5, 2), new THREE.MeshStandardMaterial({ color: 0x887766 }));
      const a = (i / 8) * Math.PI * 2; box.position.set(Math.cos(a) * 8, 1.25, Math.sin(a) * 8);
      scene.add(box); mapMeshes.push(box); colliders.push(new THREE.Box3().setFromObject(box));
    }
    collision = new CollisionSystem(scene, colliders, { min: new THREE.Vector3(-28, -5, -28), max: new THREE.Vector3(28, 20, 28) }, player.respawnY);
    SPAWNS.blue.set(-10, 0.01, 0); SPAWNS.red.set(10, 0.01, 0);
    respawnLocalPlayer(); mapLoaded = true;
  }
})();

// ---------- KARAKTER (character.glb + ELDEKİ SİLAH + DUVAR ARKASI ÇİZGİ) ----------
function buildHandWeaponMesh(weaponId) {
  const g = new THREE.Group();
  const col = weaponId === 'knife' ? 0xe2e8f0 : weaponId === 'akm' ? 0x334155 : 0x1e293b;
  const len = weaponId === 'knife' ? 0.25 : weaponId === 'akm' ? 0.65 : 0.32;
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, len), new THREE.MeshStandardMaterial({ color: col, metalness: 0.7, roughness: 0.3 }));
  m.position.set(0, 0, -len * 0.45);
  g.add(m);
  return g;
}

function createTeamCharacter(team, weaponId = 'glock') {
  const root = new THREE.Group();
  const tint = team === 'blue' ? 0x2563eb : 0xdc2626;
  const outlineMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthTest: false, depthWrite: false });
  const parts = [];
  let mixer = null, legL, legR, armR;

  if (sharedCharGLTF) {
    const model = sharedCharGLTF.scene.clone(true);
    model.traverse(o => {
      if (o.isMesh) {
        o.material = o.material.clone();
        o.material.color.lerp(new THREE.Color(tint), 0.45);
        const line = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry), outlineMat);
        line.visible = false; o.add(line);
        parts.push({ mesh: o, line });
      }
    });
    const box = new THREE.Box3().setFromObject(model), h = box.getSize(new THREE.Vector3()).y || 1.7;
    model.scale.setScalar(1.75 / h);
    root.add(model);
    if (sharedCharGLTF.animations?.length) {
      mixer = new THREE.AnimationMixer(model);
      const act = mixer.clipAction(sharedCharGLTF.animations[0]); act.play();
    }
  } else {
    const fillMat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.55 });
    const addPart = (w, h, d, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), fillMat);
      m.position.set(x, y, z);
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), outlineMat);
      line.visible = false; m.add(line);
      root.add(m); parts.push({ mesh: m, line }); return m;
    };
    addPart(0.56, 0.72, 0.3, 0, 1.05, 0);
    addPart(0.34, 0.34, 0.34, 0, 1.62, 0);
    legL = addPart(0.2, 0.7, 0.22, -0.14, 0.35, 0);
    legR = addPart(0.2, 0.7, 0.22, 0.14, 0.35, 0);
    armR = addPart(0.18, 0.58, 0.18, 0.38, 1.12, 0);
  }

  const handSlot = new THREE.Group();
  handSlot.position.set(0.36, 1.18, -0.18);
  handSlot.add(buildHandWeaponMesh(weaponId));
  root.add(handSlot);

  const hitBoxMesh = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.9, 0.85), new THREE.MeshBasicMaterial({ visible: false }));
  hitBoxMesh.position.set(0, 0.95, 0);
  root.add(hitBoxMesh);

  root.userData = { team, weaponId, parts, legL, legR, armR, handSlot, hitBoxMesh, mixer };
  scene.add(root);
  return root;
}

function setCharacterWeapon(charRoot, weaponId) {
  if (!charRoot || charRoot.userData.weaponId === weaponId) return;
  charRoot.userData.weaponId = weaponId;
  const hs = charRoot.userData.handSlot;
  hs.clear(); hs.add(buildHandWeaponMesh(weaponId));
}

function updateCharacterVisuals(charRoot, dt, speed, isTeammate) {
  const { parts, legL, legR, armR, mixer } = charRoot.userData;
  if (mixer) mixer.update(dt * Math.max(0.2, speed / 4));
  const t = performance.now() * (speed > 5 ? 0.016 : 0.01);
  const amp = speed > 0.4 ? (speed > 5 ? 0.75 : 0.42) : 0;
  if (legL && legR) { legL.rotation.x = Math.sin(t) * amp; legR.rotation.x = -Math.sin(t) * amp; }
  if (armR) armR.rotation.x = -0.7 - Math.sin(t) * amp * 0.25;

  const dir = charRoot.position.clone().add(new THREE.Vector3(0, 1.1, 0)).sub(camera.position);
  const dist = dir.length();
  let occluded = false;
  if (dist > 0.5 && mapMeshes.length > 0) {
    occluded = new THREE.Raycaster(camera.position, dir.normalize(), 0.2, dist - 0.4).intersectObjects(mapMeshes, true).length > 0;
  }
  const showOutline = isTeammate && occluded;
  for (const p of parts) { p.mesh.visible = !showOutline; p.line.visible = showOutline; }
}

// ---------- SES & HUD & SİLAHLAR ----------
const audio = new AudioManager();
if (!audio.playKnife) {
  audio.playKnife = () => {
    try {
      const ctx = audio.ctx || (window.AudioContext && new AudioContext()); if (!ctx) return;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(520, ctx.currentTime); o.frequency.exponentialRampToValueAtTime(140, ctx.currentTime + 0.11);
      g.gain.setValueAtTime(0.18, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
      o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.12);
    } catch (e) {}
  };
}
window.__fpsAudio = audio;

const hud = new HUD(); window.__fpsUI = hud;
const weapons = new WeaponSystem(scene, camera, audio, collision);
weapons.onWeaponEquipped = (id) => { player.weaponId = id; broadcastNet({ type: 'weapon', weaponId: id }); };

hud.onQualityChange = (q) => applyQuality(q);
hud.onWeatherChange = (w) => applyWeather(w);
hud.onNameChange = (n) => { matchState.playerName = n || 'Oyuncu'; };

weapons.loadAll().then(() => { weapons.equip('glock'); refreshBagItems(); });
function refreshBagItems() {
  window.__bagItems = Object.keys(WEAPON_CONFIG).map(id => {
    const inst = weapons.weapons[id], cfg = WEAPON_CONFIG[id];
    return { id, name: cfg.displayName, ammo: cfg.isMelee ? '∞' : (inst ? inst.ammo : cfg.magSize), maxAmmo: cfg.isMelee ? '∞' : cfg.magSize };
  });
  window.__currentWeapon = weapons.currentId; hud.refreshBag();
}

// ---------- NPC BOTLAR ----------
const bots = [];
function spawnBots(count) {
  bots.forEach(b => scene.remove(b.mesh)); bots.length = 0;
  for (let i = 0; i < count; i++) {
    const team = i % 2 === 0 ? 'red' : 'blue';
    const wId = i % 3 === 0 ? 'akm' : 'glock';
    const mesh = createTeamCharacter(team, wId);
    const spawn = (team === 'blue' ? SPAWNS.blue : SPAWNS.red).clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 6));
    mesh.position.copy(spawn);
    bots.push({ id: 'bot_' + i, team, hp: 100, mesh, pos: spawn.clone(), speed: 2.5, fireCd: 1.2 + Math.random(), dirTimer: 0, moveDir: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize() });
  }
}

// ---------- ONLINE (PEERJS) ----------
let peer = null; const connections = new Map(); const remotePlayers = new Map();
function broadcastNet(msg) { connections.forEach(c => { if (c.open) { try { c.send(msg); } catch (e) {} } }); }
function bindPeerEvents(p, code, isHost) {
  matchState.isHost = isHost;
  p.on('open', () => hud.setRoomStatus(`Oda: ${code} (${isHost ? 'Host' : 'Misafir'})`));
  p.on('connection', (c) => setupConn(c));
  p.on('error', (err) => hud.setRoomStatus('Hata: ' + (err.type || err.message)));
}
function setupConn(conn) {
  connections.set(conn.peer, conn);
  conn.on('open', () => conn.send({ type: 'hello', name: matchState.playerName, team: matchState.team, weaponId: player.weaponId, pos: player.pos.toArray(), yaw: player.yaw, hp: player.hp, scores: matchState.scores, targetScore: matchState.targetScore }));
  conn.on('data', (data) => {
    if (!data?.type) return;
    if (data.type === 'hello' || data.type === 'state') {
      let rp = remotePlayers.get(conn.peer);
      if (!rp) { rp = { team: data.team || 'red', hp: data.hp ?? 100, mesh: createTeamCharacter(data.team || 'red', data.weaponId || 'glock'), lastPos: new THREE.Vector3(...(data.pos || [0, 0, 0])), speed: 0 }; remotePlayers.set(conn.peer, rp); }
      if (rp.team !== data.team) { scene.remove(rp.mesh); rp.mesh = createTeamCharacter(data.team, data.weaponId || 'glock'); rp.team = data.team; }
      if (data.weaponId) setCharacterWeapon(rp.mesh, data.weaponId);
      if (Array.isArray(data.pos)) {
        const np = new THREE.Vector3(...data.pos);
        rp.speed = np.distanceTo(rp.lastPos) / 0.07; rp.lastPos.copy(np);
        rp.mesh.position.copy(np);
      }
      rp.mesh.rotation.y = data.yaw || 0;
      if (data.scores && !matchState.isHost) { matchState.scores = data.scores; hud.updateTeamScores(matchState.scores.blue, matchState.scores.red, matchState.targetScore); }
    } else if (data.type === 'weapon') {
      const rp = remotePlayers.get(conn.peer); if (rp) setCharacterWeapon(rp.mesh, data.weaponId);
    } else if (data.type === 'hit' && data.targetPeer === peer?.id) {
      applyLocalDamage(data.damage || 25, data.attackerTeam || 'red', data.attackerName || 'Rakip');
    } else if (data.type === 'score') {
      matchState.scores = data.scores; hud.updateTeamScores(matchState.scores.blue, matchState.scores.red, matchState.targetScore); checkMatchEnd();
    } else if (data.type === 'start') {
      matchState.targetScore = data.targetScore || 10; resetMatch(); hud.closeLobby();
    }
  });
  conn.on('close', () => { const rp = remotePlayers.get(conn.peer); if (rp) scene.remove(rp.mesh); remotePlayers.delete(conn.peer); connections.delete(conn.peer); });
}
function createRoom(code, targetScore, botCount) {
  const roomCode = (code || Math.random().toString(36).slice(2, 7)).toUpperCase();
  hud.setRoomCodeInput(roomCode); matchState.targetScore = targetScore;
  if (peer) peer.destroy(); peer = new Peer('FPSARENA_' + roomCode);
  bindPeerEvents(peer, roomCode, true); spawnBots(botCount);
}
function joinRoom(code) {
  if (!code) return hud.setRoomStatus('Önce oda kodu gir.');
  if (peer) peer.destroy(); peer = new Peer(); bindPeerEvents(peer, code, false);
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
  if (matchState.scores.blue >= matchState.targetScore) { matchState.ended = true; hud.showMatchEnd('MAVİ TAKIM KAZANDI!'); }
  else if (matchState.scores.red >= matchState.targetScore) { matchState.ended = true; hud.showMatchEnd('KIRMIZI TAKIM KAZANDI!'); }
}
function resetMatch() {
  matchState.ended = false; matchState.scores = { blue: 0, red: 0 }; player.score = 0;
  hud.updateScore(0); hud.updateTeamScores(0, 0, matchState.targetScore); respawnLocalPlayer();
}
function respawnLocalPlayer() {
  player.spawn.copy(SPAWNS[matchState.team] || SPAWNS.blue);
  player.pos.copy(player.spawn); player.vel.set(0, 0, 0); player.hp = 100;
  player.yaw = matchState.team === 'blue' ? -Math.PI / 2 : Math.PI / 2;
  hud.updateHP(100);
}
function applyLocalDamage(dmg, attackerTeam, attackerName) {
  if (matchState.ended) return;
  player.hp -= dmg; hud.updateHP(player.hp); hud.showDamageFlash(); player.shake = 0.09;
  spawnBloodEffect(camera.position.clone().add(new THREE.Vector3(0, -0.3, 0)));
  if (player.hp <= 0) {
    hud.pushKillFeed(`${attackerName} seni vurdu`);
    addTeamScore(attackerTeam); respawnLocalPlayer();
  }
}

weapons.onHitScan = (cfg) => {
  if (matchState.ended) return;
  const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(0, 0), camera); ray.far = cfg.range || 100;
  for (const bot of bots) {
    if (bot.team === matchState.team || bot.hp <= 0) continue;
    const hits = ray.intersectObject(bot.mesh.userData.hitBoxMesh, false);
    if (hits.length > 0) {
      bot.hp -= cfg.damage; hud.showHitMarker(); player.score += 10; hud.updateScore(player.score);
      spawnBloodEffect(hits[0].point);
      if (bot.hp <= 0) {
        bot.hp = 100; bot.pos.copy(SPAWNS[bot.team]).add(new THREE.Vector3((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 5));
        bot.mesh.position.copy(bot.pos); hud.pushKillFeed(`${matchState.playerName} -> Bot`); addTeamScore(matchState.team);
      }
      return;
    }
  }
  remotePlayers.forEach((rp, peerId) => {
    if (rp.team === matchState.team) return;
    const hits = ray.intersectObject(rp.mesh.userData.hitBoxMesh, false);
    if (hits.length > 0) {
      hud.showHitMarker(); player.score += 10; hud.updateScore(player.score);
      spawnBloodEffect(hits[0].point);
      const c = connections.get(peerId);
      if (c?.open) c.send({ type: 'hit', targetPeer: peerId, damage: cfg.damage, attackerTeam: matchState.team, attackerName: matchState.playerName });
    }
  });
};

// ---------- HUD CALLBACK'LERİ ----------
hud.onTeamSelect = (t) => { matchState.team = t; respawnLocalPlayer(); };
hud.onCreateRoom = (code, target, b) => createRoom(code, target, b);
hud.onJoinRoom = (code) => joinRoom(code);
hud.onStartMatch = (target, b) => { matchState.targetScore = target; spawnBots(b); resetMatch(); broadcastNet({ type: 'start', targetScore: target }); };
hud.onRematch = () => resetMatch();
hud.onShoot = () => {
  if (hud.bagOpen || hud.settingsOpen || hud.lobbyOpen) return;
  const inst = weapons.getCurrent();
  if (weapons.tryShoot(performance.now() * 0.001) && inst) {
    hud.updateAmmo(inst.cfg.isMelee ? '∞' : inst.ammo, inst.cfg.isMelee ? '∞' : inst.maxAmmo);
    player.pitch += inst.cfg.recoilPitch; player.yaw += (Math.random() - 0.5) * inst.cfg.recoilYaw * 2;
  }
};
hud.onReload = () => { if (!hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen) weapons.reload(); };
hud.onJump = () => { if (!hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen && player.onGround) { player.vel.y = player.jumpVel; player.onGround = false; weapons.setMovementState('jump'); } };
hud.onADS = (a) => { if (hud.bagOpen || hud.settingsOpen || hud.lobbyOpen) return; weapons.setADS(a); const inst = weapons.getCurrent(); if (inst) { camera.fov = a ? inst.cfg.adsFov : inst.cfg.normalFov; camera.updateProjectionMatrix(); } };
hud.onMove = (dx, dy) => { player.joyX = dx; player.joyY = dy; };
hud.onLook = (dx, dy) => { if (hud.bagOpen || hud.settingsOpen || hud.lobbyOpen) return; const s = hud.settings.sensitivity * 0.0025; player.yaw -= dx * s; player.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, player.pitch - dy * s)); };
hud.onEquip = (id) => weapons.equip(id);
hud.onDrop = () => { const inst = weapons.getCurrent(); if (!inst) return; weapons.dropWeaponAt(inst.id, player.pos.clone().addScaledVector(new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw)), 1.2)); hud.closeBag(); };
hud.onUIBlock = (b) => { if (b) { hud.fireHeld = false; hud.adsHeld = false; } };

// ---------- DÖNGÜ ----------
let lastTime = performance.now(), accum = 0, walkCycle = 0, netTick = 0;
const FIXED_DT = 1 / 90;

function updatePlayer(dt) {
  const f = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw)), r = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  const dir = new THREE.Vector3().addScaledVector(f, -(player.joyY || 0)).addScaledVector(r, player.joyX || 0);
  if (dir.lengthSq() > 1) dir.normalize();
  const moving = dir.lengthSq() > 0.001, running = Math.abs(player.joyY || 0) > 0.7 || Math.abs(player.joyX || 0) > 0.7;
  const speed = running ? player.speedRun : player.speedWalk;
  player.vel.x += (dir.x * speed - player.vel.x) * Math.min(1, 12 * dt);
  player.vel.z += (dir.z * speed - player.vel.z) * Math.min(1, 12 * dt);
  player.vel.y += player.gravity * dt;

  const np = collision.moveWithSlide(player.pos, new THREE.Vector3(player.vel.x * dt, player.vel.y * dt, player.vel.z * dt), mapMeshes);
  const gy = collision.sampleGround(np, mapMeshes);
  if (gy !== null && np.y <= gy + 0.01) { np.y = gy; player.vel.y = 0; player.onGround = true; } else player.onGround = false;
  player.pos.copy(np);
  if (collision.checkFall(player.pos)) respawnLocalPlayer();

  player.shake = Math.max(0, player.shake - dt * 0.45);
  camera.position.set(player.pos.x + (Math.random() - 0.5) * player.shake, player.pos.y + player.eyeHeight + (Math.random() - 0.5) * player.shake, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');

  if (moving && player.onGround) { walkCycle += dt * (running ? 12 : 8); weapons.setMovementState(running ? 'run' : 'walk'); }
  else if (!player.onGround) weapons.setMovementState('jump'); else weapons.setMovementState('idle');

  const bp = weapons.basePos;
  if (weapons.rigRoot && bp) {
    if (moving && player.onGround) weapons.rigRoot.position.set(bp.x + Math.cos(walkCycle * 2) * 0.008, bp.y + Math.abs(Math.sin(walkCycle)) * 0.012, bp.z);
    else weapons.rigRoot.position.lerp(bp, 0.12);
  }
}

function updateBots(dt) {
  for (const bot of bots) {
    bot.dirTimer -= dt;
    if (bot.dirTimer <= 0) { bot.dirTimer = 1.5 + Math.random() * 2; bot.moveDir.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize(); }
    const np = collision.moveWithSlide(bot.pos, bot.moveDir.clone().multiplyScalar(bot.speed * dt), mapMeshes);
    bot.pos.copy(np); bot.mesh.position.copy(bot.pos);
    bot.mesh.rotation.y = Math.atan2(bot.moveDir.x, bot.moveDir.z);
    if (bot.team !== matchState.team && !matchState.ended) {
      bot.fireCd -= dt;
      if (bot.pos.distanceTo(player.pos) < 18 && bot.fireCd <= 0) { bot.fireCd = 1.3 + Math.random(); if (Math.random() < 0.3) applyLocalDamage(9, bot.team, 'Bot'); }
    }
    updateCharacterVisuals(bot.mesh, dt, bot.speed, bot.team === matchState.team);
  }
}

function animate() {
  requestAnimationFrame(animate);
  const now = performance.now(), dt = Math.min((now - lastTime) / 1000, 0.1); lastTime = now;
  accum += dt;
  while (accum >= FIXED_DT) { if (mapLoaded && !hud.lobbyOpen) updatePlayer(FIXED_DT); accum -= FIXED_DT; }

  weapons.update(dt);
  if (mapLoaded) { updateBots(dt); weapons.updatePickups(dt, player.pos, (id) => weapons.equip(id)); }
  remotePlayers.forEach(rp => updateCharacterVisuals(rp.mesh, dt, rp.speed, rp.team === matchState.team));

  for (let i = bloodParticles.length - 1; i >= 0; i--) {
    const bp = bloodParticles[i]; bp.life -= dt; bp.vel.y -= 12 * dt; bp.m.position.addScaledVector(bp.vel, dt);
    if (bp.life <= 0) { scene.remove(bp.m); bloodParticles.splice(i, 1); }
  }
  if (weatherPoints.visible) {
    const arr = weatherPoints.geometry.attributes.position.array, fall = weatherMode === 'snow' ? 5 : 22;
    for (let i = 1; i < arr.length; i += 3) { arr[i] -= fall * dt; if (arr[i] < 0) arr[i] = 22; }
    weatherPoints.geometry.attributes.position.needsUpdate = true;
  }

  if (hud.fireHeld && !hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen) {
    const inst = weapons.getCurrent();
    if (weapons.tryShoot(now * 0.001) && inst) { hud.updateAmmo(inst.cfg.isMelee ? '∞' : inst.ammo, inst.cfg.isMelee ? '∞' : inst.maxAmmo); player.pitch += inst.cfg.recoilPitch; }
  }
  if (hud.adsHeld && !weapons.isADS) hud.onADS(true); else if (!hud.adsHeld && weapons.isADS) hud.onADS(false);

  netTick += dt;
  if (netTick >= 0.07) {
    netTick = 0;
    broadcastNet({ type: 'state', name: matchState.playerName, team: matchState.team, weaponId: player.weaponId, pos: player.pos.toArray(), yaw: player.yaw, hp: player.hp, scores: matchState.scores, targetScore: matchState.targetScore });
  }
  renderer.render(scene, camera);
}

window.addEventListener('resize', () => { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); });
spawnBots(2); hud.updateTeamScores(0, 0, matchState.targetScore);
applyQuality(hud.settings.quality); applyWeather(hud.settings.weather);
animate(); setInterval(refreshBagItems, 2000);
