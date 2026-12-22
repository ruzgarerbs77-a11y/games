import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CollisionSystem } from './collision.js';
import { AudioManager } from './audio.js';
import { WeaponSystem, WEAPON_CONFIG } from './weapons.js';
import { HUD } from './ui-hud.js';

window.addEventListener('error', (e) => {
  const loc = e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno || 0})` : '';
  HUD.showError('Hata: ' + (e.message || 'Script error.') + loc);
});
window.addEventListener('unhandledrejection', (e) => {
  HUD.showError('Promise hatası: ' + (e.reason?.message || e.reason));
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
scene.fog = new THREE.Fog(0x87a9c9, 25, 75);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 140);
camera.rotation.order = 'YXZ';
scene.add(camera);

scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.75);
sun.position.set(30, 50, 20);
scene.add(sun);

const BASE_SPAWNS = {
  blue: { pos: new THREE.Vector3(-10, 0.4, -2), yaw: -Math.PI / 2 },
  red:  { pos: new THREE.Vector3(10, 0.4,  2), yaw: Math.PI / 2 }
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

const loader = new GLTFLoader();
const animLibrary = { idle: null, walk: null, run: null };
let sharedCharScene = null;

async function tryLoadGLB(paths) {
  for (const p of paths) {
    try {
      const gltf = await loader.loadAsync(encodeURI(p));
      if (gltf?.scene) return gltf;
    } catch (_) {}
  }
  return null;
}

(async function loadCharAssets() {
  const idle = await tryLoadGLB(['./character.glb', './Game/character.glb']);
  if (idle) {
    sharedCharScene = idle.scene;
    if (idle.animations?.[0]) animLibrary.idle = idle.animations[0];
  }
  const walk = await tryLoadGLB(['./walk.glb', './Game/walk.glb']);
  if (walk?.animations?.[0]) animLibrary.walk = walk.animations[0];
  const run = await tryLoadGLB(['./run.glb', './Game/run.glb']);
  if (run?.animations?.[0]) animLibrary.run = run.animations[0];
})();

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

    const spanX = Math.max(6, (overall.max.x - overall.min.x) * 0.25);
    const midZ = (overall.min.z + overall.max.z) * 0.5;
    const blueY = collision.sampleGround(new THREE.Vector3(-spanX, overall.max.y, midZ - 2), mapMeshes) ?? (overall.min.y + 1);
    const redY  = collision.sampleGround(new THREE.Vector3(spanX,  overall.max.y, midZ + 2), mapMeshes) ?? (overall.min.y + 1);

    BASE_SPAWNS.blue.pos.set(-spanX, blueY + 0.35, midZ - 2);
    BASE_SPAWNS.red.pos.set(spanX,  redY + 0.35,  midZ + 2);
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

function buildHandWeaponMesh(weaponId) {
  const g = new THREE.Group();
  const col = weaponId === 'knife' ? 0xe2e8f0 : weaponId === 'akm' ? 0x334155 : 0x1e293b;
  const len = weaponId === 'knife' ? 0.26 : weaponId === 'akm' ? 0.64 : 0.32;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.065, 0.08, len),
    new THREE.MeshStandardMaterial({ color: col, metalness: 0.72, roughness: 0.28 })
  );
  body.position.set(0, 0, len * 0.45);
  g.add(body);
  return g;
}

function createTeamCharacter(team, weaponId = 'glock') {
  const root = new THREE.Group();
  const tint = team === 'blue' ? 0x2563eb : 0xdc2626;
  let mixer = null, rightHandBone = null, legL = null, legR = null, armR = null;
  const actions = {};

  if (sharedCharScene) {
    const model = sharedCharScene.clone(true);
    model.traverse((o) => {
      if (o.isMesh) {
        o.material = o.material.clone();
        o.material.color.lerp(new THREE.Color(tint), 0.32);
      }
      if (o.isBone && /hand.*r|r.*hand|righthand|mixamorigrighthand/i.test(o.name)) rightHandBone = o;
    });
    const box = new THREE.Box3().setFromObject(model);
    const h = box.getSize(new THREE.Vector3()).y || 1.7;
    model.scale.setScalar(Math.max(0.1, Math.min(5, 1.75 / Math.max(0.2, h))));
    root.add(model);

    mixer = new THREE.AnimationMixer(model);
    if (animLibrary.idle) actions.idle = mixer.clipAction(animLibrary.idle);
    if (animLibrary.walk) actions.walk = mixer.clipAction(animLibrary.walk);
    if (animLibrary.run)  actions.run  = mixer.clipAction(animLibrary.run);
    (actions.idle || actions.walk || actions.run)?.play();
  } else {
    const fillMat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.55 });
    const part = (w, h, d, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), fillMat);
      m.position.set(x, y, z);
      root.add(m);
      return m;
    };
    part(0.46, 0.65, 0.24, 0, 1.05, 0);
    part(0.26, 0.26, 0.26, 0, 1.56, 0);
    legL = part(0.16, 0.66, 0.18, -0.12, 0.33, 0);
    legR = part(0.16, 0.66, 0.18, 0.12, 0.33, 0);
    armR = part(0.14, 0.52, 0.14, 0.32, 1.12, 0);
  }

  const handSlot = new THREE.Group();
  handSlot.add(buildHandWeaponMesh(weaponId));
  if (rightHandBone) rightHandBone.add(handSlot);
  else {
    handSlot.position.set(0.36, 1.12, 0.08);
    root.add(handSlot);
  }

  const hitBoxMesh = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.85, 0.65), new THREE.MeshBasicMaterial({ visible: false }));
  hitBoxMesh.position.set(0, 0.92, 0);
  root.add(hitBoxMesh);

  root.userData = { team, weaponId, handSlot, legL, legR, armR, mixer, actions, activeAnim: 'idle', hitBoxMesh };
  scene.add(root);
  return root;
}

function setCharacterWeapon(charRoot, weaponId) {
  if (!charRoot || !weaponId || charRoot.userData.weaponId === weaponId) return;
  charRoot.userData.weaponId = weaponId;
  charRoot.userData.handSlot.clear();
  charRoot.userData.handSlot.add(buildHandWeaponMesh(weaponId));
}

function updateCharacterVisuals(charRoot, dt, speed) {
  const { legL, legR, armR, mixer, actions } = charRoot.userData;
  const animState = speed > 5.2 ? 'run' : speed > 0.4 ? 'walk' : 'idle';
  if (mixer) {
    const next = actions[animState] || actions.idle || actions.walk || actions.run;
    if (next && charRoot.userData.activeAnim !== animState) {
      Object.values(actions).forEach((a) => { if (a !== next) a.stop(); });
      next.reset().play();
      charRoot.userData.activeAnim = animState;
    }
    mixer.update(dt);
  }
  const t = performance.now() * (speed > 5.2 ? 0.016 : 0.01);
  const amp = speed > 0.4 ? (speed > 5.2 ? 0.75 : 0.45) : 0;
  if (legL && legR) {
    legL.rotation.x = Math.sin(t) * amp;
    legR.rotation.x = -Math.sin(t) * amp;
  }
  if (armR) armR.rotation.x = -0.85 - Math.sin(t) * amp * 0.2;
}

const audio = new AudioManager();
window.__fpsAudio = audio;

function playRemoteWeaponSound(weaponId, fromPos) {
  const dist = Array.isArray(fromPos) ? camera.position.distanceTo(new THREE.Vector3(...fromPos)) : 5;
  const prevVol = audio.volume ?? 0.8;
  audio.setVolume?.(prevVol * Math.max(0.1, Math.min(1, 1 - dist / 45)));
  if (weaponId === 'knife') audio.playKnife?.();
  else if (weaponId === 'akm') audio.playAKM?.() || audio.playGun?.('akm');
  else audio.playGlock?.() || audio.playGun?.('glock');
  audio.setVolume?.(prevVol);
}

const hud = new HUD();
window.__fpsUI = hud;

const weapons = new WeaponSystem(scene, camera, audio, collision);
weapons.onWeaponEquipped = (id) => {
  player.weaponId = id;
  broadcastNet({ type: 'weapon', weaponId: id });
};
weapons.loadAll().then(() => {
  weapons.equip('glock');
  refreshBagItems();
});

function refreshBagItems() {
  window.__bagItems = Object.keys(WEAPON_CONFIG).map((id) => {
    const inst = weapons.weapons[id], cfg = WEAPON_CONFIG[id];
    return { id, name: cfg.displayName, ammo: cfg.isMelee ? '∞' : (inst ? inst.ammo : cfg.magSize), maxAmmo: cfg.isMelee ? '∞' : cfg.magSize };
  });
  window.__currentWeapon = weapons.currentId;
  hud.refreshBag();
}

let peer = null;
const connections = new Map();
const remotePlayers = new Map();

function syncPlayerListUI() {
  if (typeof hud.updatePlayerList !== 'function') return;
  const list = [{ name: matchState.playerName, team: matchState.team, isSelf: true, isHost: matchState.isHost }];
  remotePlayers.forEach((rp) => list.push({ name: rp.name || 'Oyuncu', team: rp.team || 'red', isSelf: false, isHost: !!rp.isHost }));
  hud.updatePlayerList(list);
}

function broadcastNet(msg) {
  connections.forEach((c) => { if (c.open) { try { c.send(msg); } catch (_) {} } });
}

function bindPeerEvents(p, code, isHost) {
  matchState.isHost = isHost;
  hud.setHostCanStart?.(isHost);
  p.on('open', () => { hud.setRoomStatus(`Oda: ${code} (${isHost ? 'Host' : 'Misafir'})`); syncPlayerListUI(); });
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
      isHost: matchState.isHost,
      weaponId: player.weaponId,
      pos: player.pos.toArray(),
      yaw: player.yaw,
      hp: player.hp,
      scores: matchState.scores,
      targetScore: matchState.targetScore
    });
    syncPlayerListUI();
  });
  conn.on('data', (data) => {
    if (!data?.type) return;
    if (data.type === 'hello' || data.type === 'state') {
      let rp = remotePlayers.get(conn.peer);
      if (!rp) {
        rp = {
          name: data.name || 'Oyuncu',
          team: data.team || 'red',
          isHost: !!data.isHost,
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
      rp.name = data.name || rp.name;
      rp.isHost = !!data.isHost;
      setCharacterWeapon(rp.mesh, data.weaponId || 'glock');
      if (Array.isArray(data.pos)) {
        const np = new THREE.Vector3(...data.pos);
        rp.speed = np.distanceTo(rp.lastPos) / 0.07;
        rp.lastPos.copy(np);
        rp.mesh.position.copy(np);
      }
      rp.mesh.rotation.y = data.yaw || 0;
      syncPlayerListUI();
    } else if (data.type === 'weapon') {
      const rp = remotePlayers.get(conn.peer);
      if (rp) setCharacterWeapon(rp.mesh, data.weaponId);
    } else if (data.type === 'shoot') {
      const rp = remotePlayers.get(conn.peer);
      if (rp) setCharacterWeapon(rp.mesh, data.weaponId || 'glock');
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
    syncPlayerListUI();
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
  player.spawn = base.pos.clone();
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
  remotePlayers.forEach((rp, peerId) => {
    if (rp.team === matchState.team) return;
    const hits = ray.intersectObject(rp.mesh.userData.hitBoxMesh, false);
    if (hits.length > 0) {
      hud.showHitMarker();
      player.score += 10;
      hud.updateScore(player.score);
      const c = connections.get(peerId);
      if (c?.open) c.send({ type: 'hit', targetPeer: peerId, damage: cfg.damage, attackerTeam: matchState.team, attackerName: matchState.playerName });
    }
  });
};

function triggerLocalShoot(nowSec) {
  const inst = weapons.getCurrent();
  if (weapons.tryShoot(nowSec) && inst) {
    hud.updateAmmo(inst.cfg.isMelee ? '∞' : inst.ammo, inst.cfg.isMelee ? '∞' : inst.maxAmmo);
    player.pitch += inst.cfg.recoilPitch;
    player.yaw += (Math.random() - 0.5) * inst.cfg.recoilYaw * 2;
    broadcastNet({ type: 'shoot', weaponId: inst.id, pos: player.pos.toArray() });
  }
}

hud.onTeamSelect = (t) => { matchState.team = t; respawnLocalPlayer(); syncPlayerListUI(); };
hud.onNameChange = (n) => { matchState.playerName = n || 'Oyuncu'; syncPlayerListUI(); };
hud.onCreateRoom = (code, target) => createRoom(code, target);
hud.onJoinRoom = (code) => joinRoom(code);
hud.onStartMatch = (target) => { if (!matchState.isHost) return; matchState.targetScore = target; resetMatch(); broadcastNet({ type: 'start', targetScore: target }); };
hud.onRematch = () => { if (matchState.isHost) { resetMatch(); broadcastNet({ type: 'start', targetScore: matchState.targetScore }); } };
hud.onShoot = () => { if (!hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen && !hud.buttonEditMode) triggerLocalShoot(performance.now() * 0.001); };
hud.onReload = () => { if (!hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen && !hud.buttonEditMode) weapons.reload(); };
hud.onJump = () => {
  if (!hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen && !hud.buttonEditMode && player.onGround) {
    const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    player.vel.x += fwd.x * 1.6;
    player.vel.z += fwd.z * 1.6;
    player.vel.y = player.jumpVel;
    player.onGround = false;
  }
};
hud.onADS = (a) => {
  if (hud.bagOpen || hud.settingsOpen || hud.lobbyOpen || hud.buttonEditMode) return;
  weapons.setADS(a);
  const inst = weapons.getCurrent();
  if (inst) { camera.fov = a ? inst.cfg.adsFov : inst.cfg.normalFov; camera.updateProjectionMatrix(); }
};
hud.onMove = (dx, dy) => { player.joyX = dx; player.joyY = dy; };
hud.onLook = (dx, dy) => {
  if (hud.bagOpen || hud.settingsOpen || hud.lobbyOpen || hud.buttonEditMode) return;
  const s = (hud.settings?.sensitivity ?? 1) * 0.0025;
  player.yaw -= dx * s;
  player.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, player.pitch - dy * s));
};
hud.onEquip = (id) => weapons.equip(id);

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

  if (moving && player.onGround) { walkCycle += dt * (running ? 12 : 8); weapons.setMovementState(running ? 'run' : 'walk'); }
  else if (!player.onGround) weapons.setMovementState('jump');
  else weapons.setMovementState('idle');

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
    if (mapLoaded && !hud.lobbyOpen) updatePlayer(FIXED_DT);
    accum -= FIXED_DT;
  }

  weapons.update(dt);
  if (mapLoaded) weapons.updatePickups(dt, player.pos, (id) => weapons.equip(id));
  remotePlayers.forEach((rp) => updateCharacterVisuals(rp.mesh, dt, rp.speed));

  if (hud.fireHeld && !hud.bagOpen && !hud.settingsOpen && !hud.lobbyOpen && !hud.buttonEditMode) {
    triggerLocalShoot(now * 0.001);
  }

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

syncPlayerListUI();
hud.updateTeamScores(0, 0, matchState.targetScore);
animate();
setInterval(refreshBagItems, 2000);
