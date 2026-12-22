// main.js — FPS Arena çekirdek + Online Oda + NPC + Takımlı Skor + Duvar Arkası Çizgi

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CollisionSystem } from './collision.js';
import { AudioManager } from './audio.js';
import { WeaponSystem, WEAPON_CONFIG } from './weapons.js';
import { HUD } from './ui-hud.js';

window.addEventListener('error', (e) => { HUD.showError('Hata: ' + (e.message || 'Bilinmeyen hata')); });
window.addEventListener('unhandledrejection', (e) => { HUD.showError('Promise hatası: ' + (e.reason?.message || String(e.reason))); });
document.getElementById('error-close')?.addEventListener('click', () => document.getElementById('error-banner')?.classList.add('hidden'));

const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87a9c9);
scene.fog = new THREE.Fog(0x87a9c9, 25, 70);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 120);
camera.rotation.order = 'YXZ';
scene.add(camera);

scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(30, 50, 20);
scene.add(sun);

const SPAWNS = {
  blue: new THREE.Vector3(-10, 0.2, 0),
  red: new THREE.Vector3(10, 0.2, 0)
};

const matchState = {
  team: 'blue',
  targetScore: 10,
  scores: { blue: 0, red: 0 },
  ended: false,
  isHost: true
};

const player = {
  pos: SPAWNS.blue.clone(),
  vel: new THREE.Vector3(),
  yaw: -Math.PI / 2,
  pitch: 0,
  onGround: false,
  hp: 100,
  score: 0,
  spawn: SPAWNS.blue.clone(),
  respawnY: -15,
  speedWalk: 4.2,
  speedRun: 6.8,
  jumpVel: 5.2,
  gravity: -16,
  eyeHeight: 1.65,
  joyX: 0,
  joyY: 0,
  shake: 0
};

let collision = new CollisionSystem(scene, [], null, player.respawnY);
let mapMeshes = [];
let mapLoaded = false;

const loader = new GLTFLoader();
(async function loadMap() {
  try {
    const gltf = await loader.loadAsync('./map.glb');
    scene.add(gltf.scene);
    const colliders = [];
    gltf.scene.traverse(o => {
      if (o.isMesh) {
        mapMeshes.push(o); o.castShadow = false; o.receiveShadow = false;
        if (o.material?.map) o.material.map.colorSpace = THREE.SRGBColorSpace;
      }
    });
    mapMeshes.forEach(mesh => {
      mesh.updateWorldMatrix(true, false);
      const box = new THREE.Box3().setFromObject(mesh);
      const size = box.getSize(new THREE.Vector3());
      if (size.y > 0.4 && size.x < 12 && size.z < 12 && !(size.y < 0.6 && Math.abs(box.min.y) < 0.5)) colliders.push(box);
    });
    const overall = new THREE.Box3().setFromObject(gltf.scene);
    collision = new CollisionSystem(scene, colliders, {
      min: new THREE.Vector3(overall.min.x + 0.5, overall.min.y, overall.min.z + 0.5),
      max: new THREE.Vector3(overall.max.x - 0.5, overall.max.y + 10, overall.max.z - 0.5)
    }, player.respawnY);
    const gy = collision.sampleGround(new THREE.Vector3(0, overall.max.y, 0), mapMeshes) ?? (overall.min.y + 1);
    SPAWNS.blue.set(-8, gy, 0); SPAWNS.red.set(8, gy, 0);
    respawnLocalPlayer();
    mapLoaded = true;
  } catch (e) {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x445544 }));
    ground.rotation.x = -Math.PI / 2; scene.add(ground); mapMeshes.push(ground);
    const colliders = [];
    for (let i = 0; i < 8; i++) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2.5, 2), new THREE.MeshStandardMaterial({ color: 0x887766 }));
      const a = (i / 8) * Math.PI * 2;
      box.position.set(Math.cos(a) * 8, 1.25, Math.sin(a) * 8);
      scene.add(box); mapMeshes.push(box);
      colliders.push(new THREE.Box3().setFromObject(box));
    }
    collision = new CollisionSystem(scene, colliders, { min: new THREE.Vector3(-28, -5, -28), max: new THREE.Vector3(28, 20, 28) }, player.respawnY);
    SPAWNS.blue.set(-10, 0.01, 0); SPAWNS.red.set(10, 0.01, 0);
    respawnLocalPlayer();
    mapLoaded = true;
  }
})();

// ---------- 3D KARAKTER + VALORANT DUVAR ARKASI ÇİZGİ ----------
function createTeamCharacter(team) {
  const root = new THREE.Group();
  const color = team === 'blue' ? 0x1e73ff : 0xe53935;
  const fillMat = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1 });
  // Duvar arkasında şeffaf içi, beyaz dış çizgi (Valorant takım arkadaşı silüeti)
  const outlineMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false });

  const parts = [];
  const addBox = (w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), fillMat);
    m.position.set(x, y, z);
    const edges = new THREE.EdgesGeometry(m.geometry);
    const line = new THREE.LineSegments(edges, outlineMat);
    line.visible = false;
    m.add(line);
    root.add(m);
    parts.push({ mesh: m, line });
    return m;
  };

  addBox(0.55, 0.72, 0.3, 0, 1.05, 0); // gövde
  addBox(0.34, 0.34, 0.34, 0, 1.62, 0); // kafa
  const legL = addBox(0.2, 0.7, 0.22, -0.14, 0.35, 0);
  const legR = addBox(0.2, 0.7, 0.22, 0.14, 0.35, 0);

  const hitBoxMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 1.85, 0.8),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitBoxMesh.position.set(0, 0.92, 0);
  root.add(hitBoxMesh);

  root.userData = { team, parts, legL, legR, hitBoxMesh, outlineMat };
  scene.add(root);
  return root;
}

function updateCharacterVisibility(charRoot, isTeammate) {
  const { parts, legL, legR } = charRoot.userData;
  const t = performance.now() * 0.008;
  legL.rotation.x = Math.sin(t) * 0.35;
  legR.rotation.x = -Math.sin(t) * 0.35;

  // Görüş kontrolü: takım arkadaşı duvar arkasındaysa beyaz çizgi göster
  const dir = charRoot.position.clone().add(new THREE.Vector3(0, 1.1, 0)).sub(camera.position);
  const dist = dir.length();
  let occluded = false;
  if (dist > 0.5 && mapMeshes.length > 0) {
    const ray = new THREE.Raycaster(camera.position, dir.normalize(), 0.2, dist - 0.4);
    occluded = ray.intersectObjects(mapMeshes, true).length > 0;
  }

  for (const p of parts) {
    if (isTeammate && occluded) {
      p.mesh.visible = false;
      p.line.visible = true;
    } else {
      p.mesh.visible = true;
      p.line.visible = false;
    }
  }
}

// ---------- SES ----------
const audio = new AudioManager();
if (!audio.playKnife) {
  audio.playKnife = () => {
    try {
      const ctx = audio.ctx || (window.AudioContext && new AudioContext());
      if (!ctx) return;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(520, ctx.currentTime); o.frequency.exponentialRampToValueAtTime(140, ctx.currentTime + 0.11);
      g.gain.setValueAtTime(0.18, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
      o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.12);
    } catch (e) {}
  };
}
window.__fpsAudio = audio;

// ---------- HUD & SİLAHLAR ----------
const hud = new HUD();
window.__fpsUI = hud;
const weapons = new WeaponSystem(scene, camera, audio, collision);

weapons.loadAll().then(() => {
  weapons.equip('glock');
  refreshBagItems();
});

function refreshBagItems() {
  window.__bagItems = Object.keys(WEAPON_CONFIG).map(id => {
    const inst = weapons.weapons[id];
    const cfg = WEAPON_CONFIG[id];
    return { id, name: cfg.displayName, ammo: cfg.isMelee ? '∞' : (inst ? inst.ammo : cfg.magSize), maxAmmo: cfg.isMelee ? '∞' : cfg.magSize };
  });
  window.__currentWeapon = weapons.currentId;
  hud.refreshBag();
}

// ---------- NPC (BOT) SİSTEMİ ----------
const bots = [];
function spawnBots(count) {
  bots.forEach(b => scene.remove(b.mesh));
  bots.length = 0;
  for (let i = 0; i < count; i++) {
    const team = i % 2 === 0 ? 'red' : 'blue';
    const mesh = createTeamCharacter(team);
    const spawn = (team === 'blue' ? SPAWNS.blue : SPAWNS.red).clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 6));
    mesh.position.copy(spawn);
    bots.push({
      id: 'bot_' + i, team, hp: 100, mesh,
      pos: spawn.clone(), yaw: 0, fireCd: 1 + Math.random(),
      dirTimer: 0, moveDir: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize()
    });
  }
}

// ---------- ONLINE (PEERJS ODA KODU) ----------
let peer = null;
const connections = new Map();
const remotePlayers = new Map(); // peerId -> { team, hp, mesh }

function broadcastNet(msg) {
  connections.forEach(conn => { if (conn.open) { try { conn.send(msg); } catch (e) {} } });
}

function bindPeerEvents(p, code, isHost) {
  matchState.isHost = isHost;
  p.on('open', () => hud.setRoomStatus(`Oda aktif: ${code} (${isHost ? 'Host' : 'Misafir'})`));
  p.on('connection', (conn) => setupConn(conn));
  p.on('error', (err) => hud.setRoomStatus('Bağlantı hatası: ' + (err.type || err.message)));
}

function setupConn(conn) {
  connections.set(conn.peer, conn);
  conn.on('open', () => {
    conn.send({ type: 'hello', team: matchState.team, pos: player.pos.toArray(), yaw: player.yaw, hp: player.hp, targetScore: matchState.targetScore, scores: matchState.scores });
  });
  conn.on('data', (data) => {
    if (!data || !data.type) return;
    if (data.type === 'hello' || data.type === 'state') {
      let rp = remotePlayers.get(conn.peer);
      if (!rp) {
        const mesh = createTeamCharacter(data.team || 'red');
        rp = { team: data.team || 'red', hp: data.hp || 100, mesh };
        remotePlayers.set(conn.peer, rp);
      }
      rp.team = data.team || rp.team;
      rp.hp = data.hp ?? rp.hp;
      if (Array.isArray(data.pos)) rp.mesh.position.set(data.pos[0], data.pos[1], data.pos[2]);
      rp.mesh.rotation.y = data.yaw || 0;
      if (data.targetScore && matchState.isHost) matchState.targetScore = data.targetScore;
      if (data.scores && !matchState.isHost) {
        matchState.scores = data.scores;
        hud.updateTeamScores(matchState.scores.blue, matchState.scores.red, matchState.targetScore);
      }
    } else if (data.type === 'hit' && data.targetPeer === peer?.id) {
      applyLocalDamage(data.damage || 25, data.attackerTeam || 'red');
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

function createRoom(code, targetScore, botCount) {
  const roomCode = (code || Math.random().toString(36).slice(2, 7)).toUpperCase();
  hud.setRoomCodeInput(roomCode);
  matchState.targetScore = targetScore;
  if (peer) peer.destroy();
  peer = new Peer('FPSARENA_' + roomCode);
  bindPeerEvents(peer, roomCode, true);
  spawnBots(botCount);
  hud.updateTeamScores(matchState.scores.blue, matchState.scores.red, matchState.targetScore);
}

function joinRoom(code) {
  if (!code) return hud.setRoomStatus('Önce oda kodu gir.');
  if (peer) peer.destroy();
  peer = new Peer();
  bindPeerEvents(peer, code, false);
  peer.on('open', () => {
    const conn = peer.connect('FPSARENA_' + code);
    setupConn(conn);
  });
}

// ---------- SKOR & HASAR ----------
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
  player.spawn.copy(SPAWNS[matchState.team] || SPAWNS.blue);
  player.pos.copy(player.spawn);
  player.vel.set(0, 0, 0);
  player.hp = 100;
  player.yaw = matchState.team === 'blue' ? -Math.PI / 2 : Math.PI / 2;
  hud.updateHP(100);
}

function applyLocalDamage(dmg, attackerTeam) {
  if (matchState.ended) return;
  player.hp -= dmg;
  hud.updateHP(player.hp);
  hud.showDamageFlash();
  player.shake = 0.08;
  if (player.hp <= 0) {
    hud.pushKillFeed(`${attackerTeam === 'blue' ? 'Mavi' : 'Kırmızı'} seni vurdu`);
    addTeamScore(attackerTeam);
    respawnLocalPlayer();
  }
}

// ---------- VURUŞ (RAYCAST) ----------
weapons.onHitScan = (cfg) => {
  if (matchState.ended) return;
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  raycaster.far = cfg.range || 100;

  // NPC kontrolü
  for (const bot of bots) {
    if (bot.team === matchState.team || bot.hp <= 0) continue;
    const hits = raycaster.intersectObject(bot.mesh.userData.hitBoxMesh, false);
    if (hits.length > 0) {
      bot.hp -= cfg.damage;
      hud.showHitMarker();
      player.score += 10;
      hud.updateScore(player.score);
      if (bot.hp <= 0) {
        bot.hp = 100;
        bot.pos.copy(SPAWNS[bot.team]).add(new THREE.Vector3((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 5));
        bot.mesh.position.copy(bot.pos);
        hud.pushKillFeed(`${matchState.team === 'blue' ? 'Mavi' : 'Kırmızı'} -> Bot`);
        addTeamScore(matchState.team);
      }
      return;
    }
  }

  // Online rakip kontrolü
  remotePlayers.forEach((rp, peerId) => {
    if (rp.team === matchState.team) return;
    const hits = raycaster.intersectObject(rp.mesh.userData.hitBoxMesh, false);
    if (hits.length > 0) {
      hud.showHitMarker();
      player.score += 10;
      hud.updateScore(player.score);
      const conn = connections.get(peerId);
      if (conn?.open) conn.send({ type: 'hit', targetPeer: peerId, damage: cfg.damage, attackerTeam: matchState.team });
    }
  });
};

// ---------- HUD CALLBACK'LERİ ----------
hud.onTeamSelect = (team) => { matchState.team = team; respawnLocalPlayer(); };
hud.onCreateRoom = (code, target, botsCount) => createRoom(code, target, botsCount);
hud.onJoinRoom = (code) => joinRoom(code);
hud.onStartMatch = (target, botsCount) => {
  matchState.targetScore = target;
  spawnBots(botsCount);
  resetMatch();
  broadcastNet({ type: 'start', targetScore: target });
};
hud.onRematch = () => resetMatch();

hud.onShoot = () => {
  if (hud.bagOpen || hud.settingsOpen || hud.lobbyOpen) return;
  const inst = weapons.getCurrent();
  if (weapons.tryShoot(performance.now() * 0.001) && inst) {
    hud.updateAmmo(inst.cfg.isMelee ? '∞' : inst.ammo, inst.cfg.isMelee ? '∞' : inst.maxAmmo);
    player.pitch += inst.cfg.recoilPitch;
    player.yaw += (Math.random() - 0.5) * inst.cfg.recoilYaw * 2;
  }
};
hud.onReload = () => { if (!hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen) weapons.reload(); };
hud.onJump = () => { if (!hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen && player.onGround) { player.vel.y = player.jumpVel; player.onGround = false; weapons.setMovementState('jump'); } };
hud.onADS = (active) => {
  if (hud.bagOpen || hud.settingsOpen || hud.lobbyOpen) return;
  weapons.setADS(active);
  const inst = weapons.getCurrent();
  if (inst) { camera.fov = active ? inst.cfg.adsFov : inst.cfg.normalFov; camera.updateProjectionMatrix(); }
};
hud.onMove = (dx, dy) => { player.joyX = dx; player.joyY = dy; };
hud.onLook = (dx, dy) => {
  if (hud.bagOpen || hud.settingsOpen || hud.lobbyOpen) return;
  const sens = hud.settings.sensitivity * 0.0025;
  player.yaw -= dx * sens; player.pitch -= dy * sens;
  player.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, player.pitch));
};
hud.onEquip = (id) => { weapons.equip(id); };
hud.onDrop = () => {
  const inst = weapons.getCurrent(); if (!inst) return;
  const pos = player.pos.clone().addScaledVector(new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw)), 1.2);
  weapons.dropWeaponAt(inst.id, pos); hud.closeBag();
};
hud.onUIBlock = (blocked) => { if (blocked) { hud.fireHeld = false; hud.adsHeld = false; } };

// ---------- DÖNGÜ ----------
let lastTime = performance.now(), accum = 0, walkCycle = 0, netTick = 0;
const FIXED_DT = 1 / 90;

function updatePlayer(dt) {
  const forward = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const right = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  const moveDir = new THREE.Vector3().addScaledVector(forward, -(player.joyY || 0)).addScaledVector(right, player.joyX || 0);
  if (moveDir.lengthSq() > 1) moveDir.normalize();

  const isMoving = moveDir.lengthSq() > 0.001;
  const isRunning = Math.abs(player.joyY || 0) > 0.7 || Math.abs(player.joyX || 0) > 0.7;
  const speed = isRunning ? player.speedRun : player.speedWalk;

  player.vel.x += (moveDir.x * speed - player.vel.x) * Math.min(1, 12 * dt);
  player.vel.z += (moveDir.z * speed - player.vel.z) * Math.min(1, 12 * dt);
  player.vel.y += player.gravity * dt;

  const newPos = collision.moveWithSlide(player.pos, new THREE.Vector3(player.vel.x * dt, player.vel.y * dt, player.vel.z * dt), mapMeshes);
  const gy = collision.sampleGround(newPos, mapMeshes);
  if (gy !== null && newPos.y <= gy + 0.01) { newPos.y = gy; player.vel.y = 0; player.onGround = true; } else player.onGround = false;
  player.pos.copy(newPos);
  if (collision.checkFall(player.pos)) respawnLocalPlayer();

  player.shake = Math.max(0, player.shake - dt * 0.4);
  const sx = (Math.random() - 0.5) * player.shake, sy = (Math.random() - 0.5) * player.shake;
  camera.position.set(player.pos.x + sx, player.pos.y + player.eyeHeight + sy, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');

  if (isMoving && player.onGround) { walkCycle += dt * (isRunning ? 12 : 8); weapons.setMovementState(isRunning ? 'run' : 'walk'); }
  else if (!player.onGround) weapons.setMovementState('jump');
  else weapons.setMovementState('idle');

  const bp = weapons.basePos;
  if (weapons.rigRoot && bp) {
    if (isMoving && player.onGround) {
      weapons.rigRoot.position.set(bp.x + Math.cos(walkCycle * 2) * 0.008, bp.y + Math.abs(Math.sin(walkCycle)) * 0.012, bp.z);
    } else weapons.rigRoot.position.lerp(bp, 0.12);
  }
}

function updateBots(dt) {
  for (const bot of bots) {
    bot.dirTimer -= dt;
    if (bot.dirTimer <= 0) {
      bot.dirTimer = 1.5 + Math.random() * 2;
      bot.moveDir.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
    }
    const delta = bot.moveDir.clone().multiplyScalar(2.4 * dt);
    bot.pos.copy(collision.moveWithSlide(bot.pos, delta, mapMeshes));
    bot.mesh.position.copy(bot.pos);
    bot.mesh.rotation.y = Math.atan2(bot.moveDir.x, bot.moveDir.z);

    if (bot.team !== matchState.team && !matchState.ended) {
      const dist = bot.pos.distanceTo(player.pos);
      bot.fireCd -= dt;
      if (dist < 18 && bot.fireCd <= 0) {
        bot.fireCd = 1.3 + Math.random();
        if (Math.random() < 0.35) applyLocalDamage(10, bot.team);
      }
    }
    updateCharacterVisibility(bot.mesh, bot.team === matchState.team);
  }
}

function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  let dt = (now - lastTime) / 1000; lastTime = now;
  if (dt > 0.1) dt = 0.1;

  accum += dt;
  while (accum >= FIXED_DT) { if (mapLoaded) updatePlayer(FIXED_DT); accum -= FIXED_DT; }

  weapons.update(dt);
  if (mapLoaded) {
    updateBots(dt);
    weapons.updatePickups(dt, player.pos, (id) => weapons.equip(id));
  }
  remotePlayers.forEach(rp => updateCharacterVisibility(rp.mesh, rp.team === matchState.team));

  if (hud.fireHeld && !hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen) {
    const inst = weapons.getCurrent();
    if (weapons.tryShoot(now * 0.001) && inst) {
      hud.updateAmmo(inst.cfg.isMelee ? '∞' : inst.ammo, inst.cfg.isMelee ? '∞' : inst.maxAmmo);
      player.pitch += inst.cfg.recoilPitch;
    }
  }
  if (hud.adsHeld && !weapons.isADS) hud.onADS(true);
  else if (!hud.adsHeld && weapons.isADS) hud.onADS(false);

  netTick += dt;
  if (netTick >= 0.07) {
    netTick = 0;
    broadcastNet({ type: 'state', team: matchState.team, pos: player.pos.toArray(), yaw: player.yaw, hp: player.hp, scores: matchState.scores, targetScore: matchState.targetScore });
  }

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); });
spawnBots(2);
hud.updateTeamScores(0, 0, matchState.targetScore);
animate();
setInterval(refreshBagItems, 2000);
