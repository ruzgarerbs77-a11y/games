import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CollisionSystem } from './collision.js';
import { AudioManager } from './audio.js';
import { WeaponSystem, WEAPON_CONFIG } from './weapons.js';
import { HUD } from './ui-hud.js';

window.addEventListener('error', (e) => {
  const text = e?.message || 'Script error.';
  const file = e?.filename ? e.filename.split('/').pop() : '';
  const line = e?.lineno ? `:${e.lineno}` : '';
  if (!file && text === 'Script error.') return;
  HUD.showError(`Hata: ${text}${file ? ` (${file}${line})` : ''}`);
});
window.addEventListener('unhandledrejection', (e) => {
  const r = e?.reason?.message || e?.reason;
  if (r) HUD.showError('Promise hatası: ' + r);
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
scene.fog = new THREE.Fog(0x87a9c9, 35, 110);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 180);
camera.rotation.order = 'YXZ';
scene.add(camera);

scene.add(new THREE.HemisphereLight(0xffffff, 0x475569, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 2.0);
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

// ---------- SES MOTORU ----------
const audio = new AudioManager();
window.__fpsAudio = audio;
let sfxCtx = null;
let glockBuffer = null;
let globalVolume = 0.9;
let lastSfxTime = 0;

function unlockAudio() {
  try { audio?.unlock?.(); } catch (_) {}
  try { audio?.ctx?.resume?.().catch?.(() => {}); } catch (_) {}
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!sfxCtx) sfxCtx = new AC();
    if (sfxCtx.state === 'suspended') sfxCtx.resume().catch(() => {});
    if (!glockBuffer) {
      fetch('./glockses.mp3')
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((ab) => (ab ? sfxCtx.decodeAudioData(ab) : null))
        .then((buf) => { glockBuffer = buf; })
        .catch(() => {});
    }
  } catch (_) {}
}
window.addEventListener('pointerdown', unlockAudio, { passive: true });
window.addEventListener('touchstart', unlockAudio, { passive: true });

function playGunSound(weaponId = 'glock', scale = 1) {
  const nowMs = performance.now();
  if (nowMs - lastSfxTime < 65) return;
  lastSfxTime = nowMs;

  unlockAudio();
  const vol = Math.max(0.08, Math.min(1, globalVolume * scale));

  if (weaponId === 'glock' && glockBuffer && sfxCtx) {
    try {
      const src = sfxCtx.createBufferSource();
      const g = sfxCtx.createGain();
      src.buffer = glockBuffer;
      g.gain.value = vol;
      src.connect(g);
      g.connect(sfxCtx.destination);
      src.onended = () => { try { src.disconnect(); g.disconnect(); } catch (_) {} };
      src.start();
      return;
    } catch (_) {}
  }

  try {
    if (!sfxCtx) return;
    const now = sfxCtx.currentTime;
    const len = weaponId === 'akm' ? 0.14 : 0.095;
    const buf = sfxCtx.createBuffer(1, Math.floor(sfxCtx.sampleRate * len), sfxCtx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ch.length * 0.25));
    const src = sfxCtx.createBufferSource();
    src.buffer = buf;
    const flt = sfxCtx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(weaponId === 'akm' ? 1350 : 2400, now);
    const g = sfxCtx.createGain();
    g.gain.setValueAtTime(0.55 * vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + len);
    src.connect(flt); flt.connect(g); g.connect(sfxCtx.destination);
    src.onended = () => { try { src.disconnect(); flt.disconnect(); g.disconnect(); } catch (_) {} };
    src.start(now);
  } catch (_) {}
}

// ---------- HARİTA & KARAKTER GLB ----------
const loader = new GLTFLoader();
let sharedCharScene = null;
let idleClip = null;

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
  const charGltf = await tryLoadGLB(['./character.glb', './idle.glb', './Game/character.glb']);
  if (charGltf) {
    sharedCharScene = charGltf.scene;
    idleClip = charGltf.animations?.[0] || null;
  }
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

// ---------- KARAKTER (GLB + KARE ADAM FALLBACK) ----------
function buildHandWeaponMesh(weaponId) {
  const g = new THREE.Group();
  const isAK = weaponId === 'akm';
  const col = weaponId === 'knife' ? 0xf8fafc : isAK ? 0x334155 : 0x0f172a;
  const len = weaponId === 'knife' ? 0.28 : isAK ? 0.68 : 0.36;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.09, 0.11, len),
    new THREE.MeshStandardMaterial({ color: col, roughness: 0.35, metalness: 0.6, side: THREE.DoubleSide })
  );
  body.position.set(0, 0, len * 0.45);
  g.add(body);
  return g;
}

function createTeamCharacter(team, weaponId = 'glock') {
  const root = new THREE.Group();
  root.frustumCulled = false;

  const col = team === 'blue' ? 0x2563eb : 0xef4444;
  const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.4, metalness: 0.1, side: THREE.DoubleSide });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.5, side: THREE.DoubleSide });

  let mixer = null;
  let rightHandBone = null;

  if (sharedCharScene) {
    try {
      const model = sharedCharScene.clone(true);
      model.traverse((o) => {
        if (o.isMesh) {
          o.frustumCulled = false;
          o.material = o.material.clone();
          o.material.color.lerp(new THREE.Color(col), 0.35);
        }
        if (o.isBone && /hand.*r|r.*hand|righthand|mixamorigrighthand/i.test(o.name)) rightHandBone = o;
      });
      const box = new THREE.Box3().setFromObject(model);
      const h = box.getSize(new THREE.Vector3()).y || 1.75;
      model.scale.setScalar(Math.max(0.2, Math.min(4, 1.78 / Math.max(0.3, h))));
      root.add(model);
      if (idleClip) {
        mixer = new THREE.AnimationMixer(model);
        mixer.clipAction(idleClip).play();
      }
    } catch (_) {}
  }

  // Fallback / görünürlük garantisi için kare adam
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.15, 0.42), mat);
  body.position.set(0, 0.95, 0);
  body.visible = !mixer;

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), headMat);
  head.position.set(0, 1.75, 0);
  head.visible = !mixer;

  const armR = new THREE.Group();
  armR.position.set(0.48, 1.25, 0);
  const armMesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.65, 0.22), mat);
  armMesh.position.set(0, -0.25, 0.12);
  armMesh.visible = !mixer;
  armR.add(armMesh);

  const handSlot = new THREE.Group();
  handSlot.add(buildHandWeaponMesh(weaponId));
  if (rightHandBone) {
    rightHandBone.add(handSlot);
  } else {
    handSlot.position.set(0, -0.52, 0.18);
    armR.add(handSlot);
  }

  const beacon = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.24, 0.24),
    new THREE.MeshBasicMaterial({ color: col })
  );
  beacon.position.set(0, 2.28, 0);

  const hitBoxMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, 2.2, 0.9),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitBoxMesh.position.set(0, 1.1, 0);

  root.add(body, head, armR, beacon, hitBoxMesh);
  root.userData = { team, weaponId, handSlot, armR, mixer, hitBoxMesh };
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
  charRoot.visible = true;
  charRoot.scale.set(1, 1, 1);
  if (charRoot.userData.mixer) charRoot.userData.mixer.update(dt);
  const t = performance.now() * 0.01;
  const amp = speed > 0.4 ? 0.4 : 0.05;
  if (charRoot.userData.armR) {
    charRoot.userData.armR.rotation.x = -0.5 + Math.sin(t) * amp;
  }
}

// ---------- HUD & AYARLAR (AİM ASSİST DAHİL) ----------
const hud = new HUD();
window.__fpsUI = hud;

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

function applyAimAssist(strength = 0.14) {
  if (!hud.settings?.aimAssist) return;
  let bestYaw = null, bestPitch = null, bestAngle = 0.28; // ~16 derece koni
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
    if (ang < bestAngle) {
      bestAngle = ang;
      bestYaw = dYaw;
      bestPitch = dPitch;
    }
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
      mesh: createTeamCharacter(team, data.weaponId || 'glock'),
      lastPos: new THREE.Vector3(...(Array.isArray(data.pos) ? data.pos : [0, 0, 0])),
      speed: 0
    };
    remotePlayers.set(key, rp);
  } else if (rp.team !== team) {
    scene.remove(rp.mesh);
    rp.mesh = createTeamCharacter(team, data.weaponId || 'glock');
    rp.team = team;
  }
  rp.name = data.name || rp.name;
  rp.isHost = !!data.isHost;
  setCharacterWeapon(rp.mesh, data.weaponId || 'glock');
  if (Array.isArray(data.pos) && data.pos.length === 3) {
    const np = new THREE.Vector3(Number(data.pos[0]) || 0, Number(data.pos[1]) || 0, Number(data.pos[2]) || 0);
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
  p.on('error', (err) => hud.setRoomStatus('Hata: ' + (err.type || err.message)));
}

function setupConn(conn) {
  connections.set(conn.peer, conn);
  conn.on('open', () => {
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
      if (rp) setCharacterWeapon(rp.mesh, data.weaponId || 'glock');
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
      hud.closeLobby();
    }
  });
  conn.on('close', () => {
    remotePlayers.forEach((rp, k) => {
      if (k === conn.peer) {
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
  document.getElementById('match-end-banner')?.classList.add('hidden');
  Object.values(weapons.weapons || {}).forEach((inst) => {
    if (inst && !inst.cfg?.isMelee) inst.ammo = inst.cfg.magSize;
  });
  const cur = weapons.getCurrent?.();
  if (cur) hud.updateAmmo(cur.cfg.isMelee ? '∞' : cur.ammo, cur.cfg.isMelee ? '∞' : cur.maxAmmo);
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
  if (matchState.ended) return;
  applyAimAssist(0.12);
  const inst = weapons.getCurrent?.();
  const fired = !!weapons.tryShoot?.(nowSec);
  if (!fired || !inst) return; // Mermi yoksa veya şarjördeyse patlama sesi ÇIKMAZ

  hud.updateAmmo(inst.cfg.isMelee ? '∞' : inst.ammo, inst.cfg.isMelee ? '∞' : inst.maxAmmo);
  player.pitch += inst.cfg.recoilPitch || 0;
  player.yaw += (Math.random() - 0.5) * (inst.cfg.recoilYaw || 0) * 2;
  playGunSound(inst.id, 1);
  broadcastNet({ type: 'shoot', peerId: peer?.id || '', weaponId: inst.id, pos: player.pos.toArray() });
}

hud.onTeamSelect = (t) => { matchState.team = t; respawnLocalPlayer(); syncPlayerListUI(); };
hud.onNameChange = (n) => { matchState.playerName = n || 'Oyuncu'; syncPlayerListUI(); };
hud.onCreateRoom = (code, target) => createRoom(code, target);
hud.onJoinRoom = (code) => joinRoom(code);
hud.onStartMatch = (target) => { if (!matchState.isHost) return; matchState.targetScore = target; resetMatch(); broadcastNet({ type: 'start', targetScore: target }); };
hud.onRematch = () => triggerRematch();
document.getElementById('btn-rematch')?.addEventListener('click', () => triggerRematch());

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
  if (a) applyAimAssist(0.35);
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
    if (mapLoaded && !hud.lobbyOpen && !matchState.ended) updatePlayer(FIXED_DT);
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
hud.updateTeamScores(0, 0, matchState.targetScore);
animate();
setInterval(refreshBagItems, 2000);
