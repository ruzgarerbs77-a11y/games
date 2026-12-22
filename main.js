// main.js — Mavi/Kırmızı ayrı base doğuşu + karakter/vuruş ayarlamak için 1 adet NPC + garanti silah sesi

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CollisionSystem } from './collision.js';
import { AudioManager } from './audio.js';
import { WeaponSystem, WEAPON_CONFIG } from './weapons.js';
import { HUD } from './ui-hud.js';

const SPAWN_TEST_NPC = true; // Karakter/silah/vuruş ayarı bitince false yapabilirsin

function showErr(msg) {
  try { HUD.showError(String(msg || 'Bilinmeyen hata')); } catch (_) {}
}

window.addEventListener('error', (e) => {
  const file = e?.filename ? e.filename.split('/').pop() : '';
  const line = e?.lineno ? `:${e.lineno}` : '';
  const text = e?.message || 'Script error.';
  if (!file && text === 'Script error.') return;
  showErr(`${text}${file ? ` (${file}${line})` : ''}`);
});

window.addEventListener('unhandledrejection', (e) => {
  const r = e?.reason?.message || e?.reason;
  if (r) showErr('Promise: ' + r);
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
scene.fog = new THREE.Fog(0x87a9c9, 30, 90);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 140);
camera.rotation.order = 'YXZ';
scene.add(camera);

scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.3));
const sun = new THREE.DirectionalLight(0xffffff, 1.85);
sun.position.set(30, 50, 20);
scene.add(sun);

const BASE_SPAWNS = {
  blue: { pos: new THREE.Vector3(-12, 0.8, -2.5), yaw: -Math.PI / 2 },
  red:  { pos: new THREE.Vector3(12, 0.8,  2.5), yaw: Math.PI / 2 }
};

const matchState = {
  playerName: 'Oyuncu',
  team: 'blue',
  targetScore: 10,
  scores: { blue: 0, red: 0 },
  ended: false,
  isHost: true,
  roomCode: ''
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

// ---------- SES MOTORU ----------
const audio = new AudioManager();
let sfxCtx = null;
let glockBuf = null;
let globalVolume = 0.8;

function unlockAudio() {
  try { audio?.unlock?.(); } catch (_) {}
  try { audio?.ctx?.resume?.().catch?.(() => {}); } catch (_) {}
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!sfxCtx) sfxCtx = new AC();
    if (sfxCtx.state === 'suspended') sfxCtx.resume().catch(() => {});
    if (!glockBuf) {
      fetch('./glockses.mp3')
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((ab) => (ab ? sfxCtx.decodeAudioData(ab) : null))
        .then((buf) => { glockBuf = buf; })
        .catch(() => {});
    }
  } catch (_) {}
}
window.addEventListener('pointerdown', unlockAudio, { passive: true });
window.addEventListener('touchstart', unlockAudio, { passive: true });

function playGunSFX(weaponId = 'glock', scale = 1) {
  unlockAudio();
  const vol = Math.max(0, Math.min(1, globalVolume * scale));
  if (vol <= 0.01) return;

  if (weaponId === 'glock' && glockBuf && sfxCtx) {
    try {
      const src = sfxCtx.createBufferSource();
      const g = sfxCtx.createGain();
      src.buffer = glockBuf;
      g.gain.value = vol;
      src.connect(g);
      g.connect(sfxCtx.destination);
      src.start();
      return;
    } catch (_) {}
  }

  try {
    if (!sfxCtx) return;
    const now = sfxCtx.currentTime;
    if (weaponId === 'knife') {
      const o = sfxCtx.createOscillator(), g = sfxCtx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(560, now);
      o.frequency.exponentialRampToValueAtTime(140, now + 0.11);
      g.gain.setValueAtTime(0.24 * vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      o.connect(g); g.connect(sfxCtx.destination);
      o.start(now); o.stop(now + 0.12);
      return;
    }
    const len = weaponId === 'akm' ? 0.16 : 0.11;
    const buf = sfxCtx.createBuffer(1, Math.floor(sfxCtx.sampleRate * len), sfxCtx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ch.length * 0.25));
    const src = sfxCtx.createBufferSource();
    src.buffer = buf;
    const flt = sfxCtx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(weaponId === 'akm' ? 1350 : 2300, now);
    const g = sfxCtx.createGain();
    g.gain.setValueAtTime(0.5 * vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + len);
    src.connect(flt); flt.connect(g); g.connect(sfxCtx.destination);
    src.start(now);
  } catch (_) {}
}

window.__fpsAudio = {
  setVolume: (v) => {
    globalVolume = v;
    try { audio?.setVolume?.(v); } catch (_) {}
  }
};

// ---------- EKLEMİ KARAKTER + SAĞ EL SİLAH ----------
function buildHandWeaponMesh(weaponId) {
  const g = new THREE.Group();
  const isAK = weaponId === 'akm';
  const col = weaponId === 'knife' ? 0xe2e8f0 : isAK ? 0x334155 : 0x1e293b;
  const len = weaponId === 'knife' ? 0.24 : isAK ? 0.62 : 0.3;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.075, len), new THREE.MeshStandardMaterial({ color: col, metalness: 0.7, roughness: 0.3 }));
  body.position.set(0, 0, len * 0.45);
  g.add(body);
  return g;
}

function createTeamCharacter(team, weaponId = 'glock') {
  const root = new THREE.Group();
  const primary = team === 'blue' ? 0x1d4ed8 : 0xb91c1c;
  const vest = 0x18181b;
  const skin = 0xd9a77e;
  const bodyMat = new THREE.MeshStandardMaterial({ color: primary, roughness: 0.6 });
  const vestMat = new THREE.MeshStandardMaterial({ color: vest, roughness: 0.75 });
  const skinMat = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.65 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.66, 0.26), bodyMat); torso.position.y = 1.08;
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.53, 0.42, 0.3), vestMat); chest.position.y = 1.15;
  const pack  = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.44, 0.16), vestMat); pack.position.set(0, 1.14, -0.2);
  root.add(torso, chest, pack);

  const headPivot = new THREE.Group(); headPivot.position.set(0, 1.46, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), skinMat); head.position.y = 0.14;
  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.32), vestMat); helmet.position.y = 0.24;
  headPivot.add(head, helmet);
  root.add(headPivot);

  const legLPivot = new THREE.Group(); legLPivot.position.set(-0.14, 0.74, 0);
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.72, 0.2), bodyMat); legL.position.y = -0.36;
  legLPivot.add(legL);

  const legRPivot = new THREE.Group(); legRPivot.position.set(0.14, 0.74, 0);
  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.72, 0.2), bodyMat); legR.position.y = -0.36;
  legRPivot.add(legR);
  root.add(legLPivot, legRPivot);

  const armLPivot = new THREE.Group(); armLPivot.position.set(-0.34, 1.36, 0);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.56, 0.16), bodyMat); armL.position.y = -0.26;
  armLPivot.add(armL);

  const armRPivot = new THREE.Group(); armRPivot.position.set(0.34, 1.36, 0);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.56, 0.16), bodyMat); armR.position.y = -0.26;
  armRPivot.add(armR);
  root.add(armLPivot, armRPivot);

  const handSlot = new THREE.Group();
  handSlot.position.set(0, -0.46, 0.08);
  handSlot.add(buildHandWeaponMesh(weaponId));
  armRPivot.add(handSlot);

  const hitBoxMesh = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.85, 0.65), new THREE.MeshBasicMaterial({ visible: false }));
  hitBoxMesh.position.y = 0.92;
  root.add(hitBoxMesh);

  root.userData = { team, weaponId, handSlot, legLPivot, legRPivot, armLPivot, armRPivot, hitBoxMesh };
  scene.add(root);
  return root;
}

function setCharacterWeapon(charRoot, weaponId) {
  if (!charRoot || !weaponId || charRoot.userData.weaponId === weaponId) return;
  charRoot.userData.weaponId = weaponId;
  charRoot.userData.handSlot.clear();
  charRoot.userData.handSlot.add(buildHandWeaponMesh(weaponId));
}

function updateCharacterVisuals(charRoot, speed) {
  const { legLPivot, legRPivot, armLPivot, armRPivot } = charRoot.userData;
  const t = performance.now() * (speed > 5.2 ? 0.016 : 0.01);
  const amp = speed > 0.4 ? (speed > 5.2 ? 0.78 : 0.46) : 0;
  legLPivot.rotation.x = Math.sin(t) * amp;
  legRPivot.rotation.x = -Math.sin(t) * amp;
  armLPivot.rotation.x = -0.35 - Math.sin(t) * amp * 0.35;
  armRPivot.rotation.x = -1.05 - Math.sin(t) * amp * 0.15;
}

// ---------- TEST NPC (KARAKTER DÜZENLEME İÇİN) ----------
let testNpc = null;
function ensureTestNPC() {
  if (!SPAWN_TEST_NPC || testNpc) return;
  testNpc = createTeamCharacter('red', 'akm');
  testNpc.position.set(0, BASE_SPAWNS.blue.pos.y, 0);
  testNpc.rotation.y = Math.PI;
}

// ---------- HARİTA ----------
const loader = new GLTFLoader();
(async function loadMap() {
  try {
    const gltf = await loader.loadAsync('./map.glb');
    scene.add(gltf.scene);
    const colliders = [];
    gltf.scene.traverse((o) => { if (o.isMesh) mapMeshes.push(o); });
    mapMeshes.forEach((mesh) => {
      mesh.updateWorldMatrix(true, false);
      const box = new THREE.Box3().setFromObject(mesh);
      const size = box.getSize(new THREE.Vector3());
      if (size.y > 0.5 && (size.x < 16 || size.z < 16) && !(size.y < 0.7 && Math.abs(box.min.y) < 0.4)) colliders.push(box);
    });
    const overall = new THREE.Box3().setFromObject(gltf.scene);
    collision = new CollisionSystem(
      scene,
      colliders,
      { min: new THREE.Vector3(overall.min.x + 0.5, overall.min.y, overall.min.z + 0.5), max: new THREE.Vector3(overall.max.x - 0.5, overall.max.y + 10, overall.max.z - 0.5) },
      player.respawnY
    );

    const spanX = Math.max(10, (overall.max.x - overall.min.x) * 0.32);
    const midZ = (overall.min.z + overall.max.z) * 0.5;
    const blueX = overall.min.x + Math.min(spanX, 14);
    const redX  = overall.max.x - Math.min(spanX, 14);
    const blueY = collision.sampleGround(new THREE.Vector3(blueX, overall.max.y, midZ - 2.5), mapMeshes) ?? (overall.min.y + 1);
    const redY  = collision.sampleGround(new THREE.Vector3(redX,  overall.max.y, midZ + 2.5), mapMeshes) ?? (overall.min.y + 1);

    BASE_SPAWNS.blue.pos.set(blueX, blueY + 0.45, midZ - 2.5);
    BASE_SPAWNS.blue.yaw = -Math.PI / 2;
    BASE_SPAWNS.red.pos.set(redX, redY + 0.45, midZ + 2.5);
    BASE_SPAWNS.red.yaw = Math.PI / 2;

    ensureTestNPC();
    if (testNpc) {
      const midY = collision.sampleGround(new THREE.Vector3((blueX + redX) * 0.5, overall.max.y, midZ), mapMeshes) ?? blueY;
      testNpc.position.set((blueX + redX) * 0.5, midY + 0.1, midZ);
    }

    respawnLocalPlayer();
    mapLoaded = true;
  } catch (_) {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x445544 }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    mapMeshes.push(ground);
    collision = new CollisionSystem(scene, [], { min: new THREE.Vector3(-28, -5, -28), max: new THREE.Vector3(28, 20, 28) }, player.respawnY);
    ensureTestNPC();
    if (testNpc) testNpc.position.set(0, 0.1, 0);
    respawnLocalPlayer();
    mapLoaded = true;
  }
})();

// ---------- HUD & SİLAHLAR ----------
const hud = new HUD();
window.__fpsUI = hud;

const setHostCanStart = (v) => {
  if (typeof hud.setHostCanStart === 'function') hud.setHostCanStart(v);
  else {
    const b = document.getElementById('btn-start-match');
    if (b) { b.disabled = !v; b.textContent = v ? 'MAÇI BAŞLAT' : 'ODA KURANIN BAŞLATMASI BEKLENİYOR'; }
  }
};
setHostCanStart(true);

const weapons = new WeaponSystem(scene, camera, audio, collision);
weapons.onWeaponEquipped = (id) => {
  player.weaponId = id;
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

// ---------- ONLINE (PEERJS + SOL LİSTE) ----------
let peer = null;
const connections = new Map();
const remotePlayers = new Map();

function syncPlayerListUI() {
  if (typeof hud.updatePlayerList !== 'function') return;
  const list = [{ name: matchState.playerName, team: matchState.team, isSelf: true, isHost: matchState.isHost }];
  remotePlayers.forEach((rp) => {
    list.push({ name: rp.name || 'Oyuncu', team: rp.team || 'red', isSelf: false, isHost: !!rp.isHost });
  });
  hud.updatePlayerList(list);
}

function broadcastNet(msg) {
  connections.forEach((c) => {
    if (c && c.open) { try { c.send(msg); } catch (_) {} }
  });
}

function setupConn(conn) {
  if (!conn) return;
  connections.set(conn.peer, conn);
  conn.on('open', () => {
    try {
      conn.send({
        type: 'hello',
        name: matchState.playerName,
        team: matchState.team,
        isHost: matchState.isHost,
        weaponId: player.weaponId,
        pos: player.pos.toArray(),
        yaw: player.yaw,
        scores: matchState.scores,
        targetScore: matchState.targetScore
      });
    } catch (_) {}
    syncPlayerListUI();
  });

  conn.on('data', (data) => {
    try {
      if (!data?.type) return;
      if (data.type === 'hello' || data.type === 'state') {
        let rp = remotePlayers.get(conn.peer);
        if (!rp) {
          rp = {
            name: data.name || 'Oyuncu',
            team: data.team || 'red',
            isHost: !!data.isHost,
            mesh: createTeamCharacter(data.team || 'red', data.weaponId || 'glock'),
            lastPos: new THREE.Vector3(...(Array.isArray(data.pos) ? data.pos : [0, 0, 0])),
            speed: 0
          };
          remotePlayers.set(conn.peer, rp);
        } else {
          rp.name = data.name || rp.name;
          rp.isHost = !!data.isHost;
          if (rp.team !== data.team) {
            scene.remove(rp.mesh);
            rp.mesh = createTeamCharacter(data.team, data.weaponId || 'glock');
            rp.team = data.team;
          }
        }
        setCharacterWeapon(rp.mesh, data.weaponId || 'glock');
        if (Array.isArray(data.pos) && data.pos.length === 3) {
          const np = new THREE.Vector3(data.pos[0], data.pos[1], data.pos[2]);
          rp.speed = np.distanceTo(rp.lastPos) / 0.07;
          rp.lastPos.copy(np);
          rp.mesh.position.copy(np);
        }
        rp.mesh.rotation.y = Number(data.yaw) || 0;
        syncPlayerListUI();
      } else if (data.type === 'weapon') {
        const rp = remotePlayers.get(conn.peer);
        if (rp) setCharacterWeapon(rp.mesh, data.weaponId);
      } else if (data.type === 'shoot') {
        const rp = remotePlayers.get(conn.peer);
        if (rp) setCharacterWeapon(rp.mesh, data.weaponId || 'glock');
        const dist = Array.isArray(data.pos) ? camera.position.distanceTo(new THREE.Vector3(...data.pos)) : 6;
        playGunSFX(data.weaponId || 'glock', Math.max(0.2, Math.min(1, 1 - dist / 45)));
      } else if (data.type === 'hit' && data.targetPeer === peer?.id) {
        applyLocalDamage(data.damage || 25, data.attackerTeam || 'red', data.attackerName || 'Rakip');
      } else if (data.type === 'score') {
        matchState.scores = data.scores || matchState.scores;
        hud.updateTeamScores(matchState.scores.blue, matchState.scores.red, matchState.targetScore);
        checkMatchEnd();
      } else if (data.type === 'start') {
        matchState.targetScore = data.targetScore || 10;
        resetMatch();
        hud.closeLobby();
      }
    } catch (_) {}
  });

  conn.on('close', () => {
    const rp = remotePlayers.get(conn.peer);
    if (rp) scene.remove(rp.mesh);
    remotePlayers.delete(conn.peer);
    connections.delete(conn.peer);
    syncPlayerListUI();
  });
}

function bindPeer(p, code, isHost, retryCount = 0) {
  matchState.isHost = isHost;
  matchState.roomCode = code;
  setHostCanStart(isHost);
  p.on('open', () => {
    hud.setRoomStatus(`Oda: ${code} (${isHost ? 'Host' : 'Misafir'})`);
    syncPlayerListUI();
  });
  p.on('connection', (c) => setupConn(c));
  p.on('error', (err) => {
    if (err?.type === 'unavailable-id' && isHost && retryCount < 2) {
      const nextCode = `${code}_${retryCount + 1}`;
      hud.setRoomCodeInput(nextCode);
      try { p.destroy(); } catch (_) {}
      const np = new Peer('FPSARENA_' + nextCode);
      bindPeer(np, nextCode, true, retryCount + 1);
      peer = np;
      return;
    }
    hud.setRoomStatus('Bağlantı: ' + (err?.type || err?.message || 'Peer'));
  });
}

function createRoom(code, targetScore) {
  const roomCode = (code || Math.random().toString(36).slice(2, 7)).toUpperCase();
  hud.setRoomCodeInput(roomCode);
  matchState.targetScore = targetScore;
  try { peer?.destroy(); } catch (_) {}
  peer = new Peer('FPSARENA_' + roomCode);
  bindPeer(peer, roomCode, true);
}

function joinRoom(code) {
  if (!code) return hud.setRoomStatus('Önce oda kodu gir.');
  try { peer?.destroy(); } catch (_) {}
  peer = new Peer();
  bindPeer(peer, code, false);
  peer.on('open', () => {
    try { setupConn(peer.connect('FPSARENA_' + code, { reliable: true })); } catch (_) {}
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
  if (matchState.scores.blue >= matchState.targetScore) { matchState.ended = true; hud.showMatchEnd('MAVİ TAKIM KAZANDI!'); }
  else if (matchState.scores.red >= matchState.targetScore) { matchState.ended = true; hud.showMatchEnd('KIRMIZI TAKIM KAZANDI!'); }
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

  if (testNpc) {
    const npcHits = ray.intersectObject(testNpc.userData.hitBoxMesh, false);
    if (npcHits.length > 0) {
      hud.showHitMarker();
      player.score += 10;
      hud.updateScore(player.score);
    }
  }

  remotePlayers.forEach((rp, peerId) => {
    if (rp.team === matchState.team) return;
    const hits = ray.intersectObject(rp.mesh.userData.hitBoxMesh, false);
    if (hits.length > 0) {
      hud.showHitMarker();
      player.score += 10;
      hud.updateScore(player.score);
      const c = connections.get(peerId);
      if (c?.open) {
        try { c.send({ type: 'hit', targetPeer: peerId, damage: cfg.damage, attackerTeam: matchState.team, attackerName: matchState.playerName }); } catch (_) {}
      }
    }
  });
};

function triggerLocalShoot(nowSec) {
  if (hud.bagOpen || hud.settingsOpen || hud.lobbyOpen || hud.buttonEditMode) return;
  let fired = false;
  try {
    const inst = weapons.getCurrent?.();
    fired = !!weapons.tryShoot?.(nowSec);
    if (fired && inst) {
      hud.updateAmmo(inst.cfg.isMelee ? '∞' : inst.ammo, inst.cfg.isMelee ? '∞' : inst.maxAmmo);
      player.pitch += inst.cfg.recoilPitch || 0;
      playGunSFX(inst.id, 1);
      broadcastNet({ type: 'shoot', weaponId: inst.id, pos: player.pos.toArray() });
    }
  } catch (_) {}
  if (!fired) {
    try { playGunSFX(weapons.currentId || player.weaponId || 'glock', 1); } catch (_) {}
  }
}

hud.onTeamSelect = (t) => {
  matchState.team = t;
  respawnLocalPlayer();
  syncPlayerListUI();
  broadcastNet({ type: 'state', name: matchState.playerName, team: matchState.team, isHost: matchState.isHost, weaponId: player.weaponId, pos: player.pos.toArray(), yaw: player.yaw });
};
hud.onNameChange = (n) => { matchState.playerName = n || 'Oyuncu'; syncPlayerListUI(); };
hud.onCreateRoom = (code, target) => createRoom(code, target);
hud.onJoinRoom = (code) => joinRoom(code);
hud.onStartMatch = (target) => { if (!matchState.isHost) return; matchState.targetScore = target; resetMatch(); broadcastNet({ type: 'start', targetScore: target }); };
hud.onRematch = () => { if (matchState.isHost) { resetMatch(); broadcastNet({ type: 'start', targetScore: matchState.targetScore }); } };
hud.onShoot = () => triggerLocalShoot(performance.now() * 0.001);
hud.onReload = () => { try { weapons.reload?.(); } catch (_) {} };
hud.onJump = () => {
  if (player.onGround) {
    const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    player.vel.x += fwd.x * 1.6;
    player.vel.z += fwd.z * 1.6;
    player.vel.y = player.jumpVel;
    player.onGround = false;
  }
};
hud.onADS = (a) => {
  try { weapons.setADS?.(a); } catch (_) {}
  const inst = weapons.getCurrent?.();
  if (inst) { camera.fov = a ? inst.cfg.adsFov : inst.cfg.normalFov; camera.updateProjectionMatrix(); }
};
hud.onMove = (dx, dy) => { player.joyX = dx; player.joyY = dy; };
hud.onLook = (dx, dy) => {
  if (hud.bagOpen || hud.settingsOpen || hud.lobbyOpen || hud.buttonEditMode) return;
  const s = (hud.settings?.sensitivity ?? 1) * 0.0025;
  player.yaw -= dx * s;
  player.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, player.pitch - dy * s));
};
hud.onEquip = (id) => { try { weapons.equip(id); } catch (_) {} };

let lastTime = performance.now(), accum = 0, netTick = 0;
const FIXED_DT = 1 / 90;

function updatePlayer(dt) {
  const f = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const r = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  const dir = new THREE.Vector3().addScaledVector(f, -(player.joyY || 0)).addScaledVector(r, player.joyX || 0);
  if (dir.lengthSq() > 1) dir.normalize();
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

  try { weapons.update?.(dt); } catch (_) {}
  if (testNpc) updateCharacterVisuals(testNpc, 0.2);
  remotePlayers.forEach((rp) => { try { updateCharacterVisuals(rp.mesh, rp.speed); } catch (_) {} });

  if (hud.fireHeld) triggerLocalShoot(now * 0.001);

  netTick += dt;
  if (netTick >= 0.07) {
    netTick = 0;
    broadcastNet({
      type: 'state',
      name: matchState.playerName,
      team: matchState.team,
      isHost: matchState.isHost,
      weaponId: player.weaponId,
      pos: player.pos.toArray(),
      yaw: player.yaw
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
syncPlayerListUI();
hud.updateTeamScores(0, 0, matchState.targetScore);
animate();
setInterval(refreshBagItems, 2000);
