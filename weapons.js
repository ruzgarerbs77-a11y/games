// weapons.js — knife.glb ele uyumlu + namlu ateşi + vuruş callback

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const ANIM_ALIASES = {
  glock: { idle: ['idle', 'glock_idle'], shoot: ['shoot', 'fire'], reload: ['reload'], grip: ['grip', 'ads'], walk: ['walk'], run: ['run'], jump: ['jump'] },
  akm: { idle: ['idle', 'akm_idle'], shoot: ['shoot', 'fire'], reload: ['reload'], grip: ['grip', 'ads'], walk: ['walk'], run: ['run'], jump: ['jump'] },
  knife: { idle: ['idle', 'knife_idle'], shoot: ['slash', 'stab', 'attack', 'shoot'], reload: ['inspect', 'reload'], grip: ['grip'], walk: ['walk'], run: ['run'], jump: ['jump'] }
};

export const SLOT_NAMES = ['idle', 'shoot', 'reload', 'grip', 'walk', 'run', 'jump'];
export const EXTRA_PARTS = { akm: [], glock: [], knife: [] };
const YAW_STEPS = [0, 90, 180, 270];
const PITCH_STEPS = [0, -90, 90];
const ROLL_STEPS = [0, -90, 90];
const STORAGE_KEY = 'fps_orient_v15';

function loadSavedOrient() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch (e) { return {}; } }
function saveOrient(map) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(map)); } catch (e) {} }

export const WEAPON_CONFIG = {
  glock: {
    id: 'glock', enabled: true, isMelee: false, displayName: 'Glock 19',
    modelFile: './glock_rig.glb', fallbackFiles: ['./Game/glock_rig.glb', './glock.glb'],
    magSize: 12, fireRate: 0.16, damage: 28, range: 90, reloadTime: 1.5,
    adsFov: 60, normalFov: 80, recoilPitch: 0.06, recoilYaw: 0.015, recoilKick: 0.10,
    sound: 'glock', position: [0.24, -0.21, -0.48], yawDeg: 90, pitchDeg: 0, rollDeg: 0, scale: 1.35
  },
  akm: {
    id: 'akm', enabled: true, isMelee: false, displayName: 'AKM',
    modelFile: './akm_rig.glb', fallbackFiles: ['./Game/akm_rig.glb', './akm.glb'],
    magSize: 30, fireRate: 0.12, damage: 34, range: 110, reloadTime: 2.05,
    adsFov: 56, normalFov: 80, recoilPitch: 0.08, recoilYaw: 0.022, recoilKick: 0.13,
    sound: 'akm', position: [0.27, -0.23, -0.54], yawDeg: 90, pitchDeg: 0, rollDeg: 0, scale: 1.35
  },
  knife: {
    id: 'knife', enabled: true, isMelee: true, displayName: 'Bıçak',
    modelFile: './knife.glb', fallbackFiles: ['./Game/knife.glb', './knife_rig.glb'],
    magSize: 1, fireRate: 0.42, damage: 60, range: 3.0, reloadTime: 0.4,
    adsFov: 75, normalFov: 80, recoilPitch: 0.03, recoilYaw: 0.02, recoilKick: 0.04,
    sound: 'knife', position: [0.26, -0.23, -0.44], yawDeg: 90, pitchDeg: -6, rollDeg: 18, scale: 1.45
  }
};

const TARGET_LENGTH = 0.54;
function degToRad(deg) { return (deg * Math.PI) / 180; }

function buildProceduralWeapon(id) {
  const group = new THREE.Group();
  if (id === 'knife') {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.04, 0.25), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.2 }));
    blade.position.set(0, 0.02, -0.14);
    const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.046, 0.11), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 }));
    hilt.position.set(0, 0.02, 0.02);
    group.add(blade, hilt);
    return group;
  }
  const isAK = id === 'akm';
  const bodyMat = new THREE.MeshStandardMaterial({ color: isAK ? 0x2c3036 : 0x25282e, metalness: 0.7, roughness: 0.35 });
  const slide = new THREE.Mesh(new THREE.BoxGeometry(isAK ? 0.07 : 0.055, isAK ? 0.085 : 0.07, isAK ? 0.52 : 0.26), bodyMat);
  slide.position.set(0, 0.03, isAK ? -0.10 : -0.04);
  group.add(slide);

  const flash = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.24, 8), new THREE.MeshBasicMaterial({ color: 0xffb703, transparent: true, opacity: 0, depthWrite: false }));
  flash.rotation.x = -Math.PI / 2;
  flash.position.set(0, 0.035, isAK ? -0.56 : -0.26);
  group.add(flash);
  group.userData.flash = flash;
  return group;
}

export class WeaponSystem {
  constructor(scene, camera, audio, collision) {
    this.scene = scene; this.camera = camera; this.audio = audio; this.collision = collision;
    this.loader = new GLTFLoader();
    this.weapons = {}; this.currentId = null; this.savedOrient = loadSavedOrient();
    this.rigRoot = new THREE.Group(); this.rigRoot.name = 'WeaponRigRoot';
    this._ensureCameraAttachment();

    this.muzzleLight = new THREE.PointLight(0xffaa33, 0, 6);
    this.muzzleLight.position.set(0.26, -0.15, -0.95);
    this.camera.add(this.muzzleLight);

    this.basePos = new THREE.Vector3(0.24, -0.21, -0.48);
    this.recoilOffset = 0; this.recoilPitch = 0; this.slashTimer = 0; this.flashTimer = 0;
    this.reloadProgress = 0; this.walkTime = 0; this.moveSpeed = 0;
    this.isReloading = false; this.reloadTimer = null; this.reloadLockUntil = 0;
    this.isADS = false; this.lastShot = 0; this.debugLog = [];
    this.onHitScan = null; this.onWeaponEquipped = null;

    this.pickups = []; this.pickupGroup = new THREE.Group(); this.scene.add(this.pickupGroup);
    window.__fpsWeaponSystem = this;
    window.__fixYaw = () => this.cycleOrient();
    window.__yaw = (deg) => this.setYawDeg(deg);
    this._bindKeyK(); this._bindDebugTap();
  }

  _bindKeyK() { if (!this._k) { this._k = true; window.addEventListener('keydown', (e) => { if (e.key === 'k' || e.key === 'K') this.cycleOrient(); }); } }
  _bindDebugTap() {
    const dp = document.getElementById('debug-panel');
    if (!dp || dp.dataset.yawTapBound) return;
    dp.dataset.yawTapBound = '1'; dp.style.pointerEvents = 'auto';
    dp.addEventListener('click', () => this.cycleOrient());
  }
  _getOrient(id = this.currentId) {
    const cfg = WEAPON_CONFIG[id] || {}, saved = this.savedOrient[id] || {};
    return { yaw: saved.yaw ?? cfg.yawDeg ?? 90, pitch: saved.pitch ?? cfg.pitchDeg ?? 0, roll: saved.roll ?? cfg.rollDeg ?? 0 };
  }
  _syncDebugPanel() {
    const dp = document.getElementById('debug-panel'); if (!dp) return;
    const id = this.currentId || 'glock', o = this._getOrient(id);
    dp.textContent = [...this.debugLog.slice(-2), `[DOKUN] ${id} y=${o.yaw} p=${o.pitch} r=${o.roll}`].join('\n');
  }
  _ensureCameraAttachment() { if (this.camera && !this.camera.children.includes(this.rigRoot)) this.camera.add(this.rigRoot); }
  _applyOrientToInstance(inst, id = inst?.id) {
    if (!inst) return;
    const o = this._getOrient(id);
    inst.orientGroup.rotation.set(degToRad(o.pitch), degToRad(o.yaw), degToRad(o.roll), 'YXZ');
  }
  setYawDeg(deg, id = this.currentId) {
    if (!id || !this.weapons[id]) return 90;
    const norm = ((deg % 360) + 360) % 360, cur = this._getOrient(id);
    this.savedOrient[id] = { yaw: norm, pitch: cur.pitch, roll: cur.roll };
    saveOrient(this.savedOrient); this._applyOrientToInstance(this.weapons[id], id); this._syncDebugPanel();
    return norm;
  }
  cycleOrient(id = this.currentId) {
    if (!id || !this.weapons[id]) return 90;
    const cur = this._getOrient(id);
    let nextYaw = YAW_STEPS[(YAW_STEPS.indexOf(cur.yaw) + 1) % YAW_STEPS.length], nextPitch = cur.pitch, nextRoll = cur.roll;
    if (cur.yaw === 270) {
      nextYaw = 0;
      nextPitch = PITCH_STEPS[(PITCH_STEPS.indexOf(cur.pitch) + 1) % PITCH_STEPS.length];
      if (cur.pitch === 90) { nextPitch = 0; nextRoll = ROLL_STEPS[(ROLL_STEPS.indexOf(cur.roll) + 1) % ROLL_STEPS.length]; }
    }
    this.savedOrient[id] = { yaw: nextYaw, pitch: nextPitch, roll: nextRoll };
    saveOrient(this.savedOrient); this._applyOrientToInstance(this.weapons[id], id);
    this.debugLog.push(`[${id}] y=${nextYaw} p=${nextPitch} r=${nextRoll}`); this._syncDebugPanel();
    return nextYaw;
  }

  async loadAll() {
    this._ensureCameraAttachment();
    for (const id of Object.keys(WEAPON_CONFIG)) if (WEAPON_CONFIG[id].enabled !== false) await this._loadWeapon(id);
    this._bindDebugTap(); this._syncDebugPanel();
  }
  async _tryLoadGLTF(files) {
    for (const f of files) { if (!f) continue; try { const gltf = await this.loader.loadAsync(encodeURI(f)); if (gltf?.scene) return { gltf, file: f }; } catch (e) {} }
    return null;
  }
  async _loadWeapon(id) {
    const cfg = WEAPON_CONFIG[id];
    const inst = { id, cfg, gltf: null, mixer: null, actions: {}, ammo: cfg.magSize, maxAmmo: cfg.magSize, root: new THREE.Group(), orientGroup: new THREE.Group(), pivot: new THREE.Group(), model: null };
    inst.orientGroup.add(inst.pivot); inst.root.add(inst.orientGroup); this.weapons[id] = inst;
    const loaded = await this._tryLoadGLTF([cfg.modelFile, ...(cfg.fallbackFiles || [])]);
    this._applyOrientToInstance(inst, id);
    if (loaded) {
      const model = loaded.gltf.scene;
      model.traverse(o => { if (o.isMesh || o.isSkinnedMesh) { o.frustumCulled = false; o.visible = true; } });
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z);
      const scale = Math.max(0.0005, Math.min((maxDim > 0.0001 ? TARGET_LENGTH / maxDim : 0.01), 500)) * (cfg.scale || 1.0);
      model.scale.setScalar(scale);
      model.position.set(-center.x * scale * 0.2, -center.y * scale * 0.15, -center.z * scale * 0.2);
      inst.pivot.add(model); inst.model = model;
      inst.mixer = new THREE.AnimationMixer(model);
      this._mapAnimations(inst, loaded.gltf.animations, id);
      this.debugLog.push(`[${id}] ${loaded.file}`);
    } else {
      const model = buildProceduralWeapon(id);
      inst.pivot.add(model); inst.model = model;
      this.debugLog.push(`[${id}] proc`);
    }
    if (!this.rigRoot.children.includes(inst.root)) this.rigRoot.add(inst.root);
    inst.root.visible = this.currentId === id;
  }
  _mapAnimations(inst, animations, weaponId) {
    const aliases = ANIM_ALIASES[weaponId] || ANIM_ALIASES.glock;
    const lower = animations.map(c => ({ orig: c, low: c.name.toLowerCase() }));
    for (const slot of SLOT_NAMES) {
      const hit = lower.find(x => (aliases[slot] || [slot]).some(c => x.low === c || x.low.includes(c)));
      if (hit) {
        const act = inst.mixer.clipAction(hit.orig);
        act.loop = (slot === 'shoot' || slot === 'jump' || slot === 'reload') ? THREE.LoopOnce : THREE.LoopRepeat;
        inst.actions[slot] = act;
      }
    }
    if (inst.actions.idle) inst.actions.idle.play();
  }
  equip(id) {
    this._ensureCameraAttachment();
    if (!this.weapons[id]) return;
    Object.values(this.weapons).forEach(w => { w.root.visible = false; });
    this.currentId = id;
    const inst = this.weapons[id]; inst.root.visible = true;
    const p = inst.cfg.position || [0.24, -0.21, -0.48];
    this.basePos.set(p[0], p[1], p[2]);
    this.rigRoot.position.copy(this.basePos); this.rigRoot.rotation.set(0, 0, 0);
    this._applyOrientToInstance(inst, id); inst.pivot.rotation.set(0, 0, 0);
    this.isReloading = false; this.reloadProgress = 0; this.reloadLockUntil = 0;
    if (this.camera && inst.cfg.normalFov) { this.camera.fov = this.isADS ? inst.cfg.adsFov : inst.cfg.normalFov; this.camera.updateProjectionMatrix(); }
    window.__currentWeapon = id;
    if (window.__fpsUI) {
      window.__fpsUI.updateWeaponName(inst.cfg.displayName);
      window.__fpsUI.updateAmmo(inst.cfg.isMelee ? '∞' : inst.ammo, inst.cfg.isMelee ? '∞' : inst.maxAmmo);
    }
    if (this.onWeaponEquipped) this.onWeaponEquipped(id);
    this._syncDebugPanel();
  }
  getCurrent() { return this.currentId ? this.weapons[this.currentId] : null; }
  setMovementState(s) { this.moveSpeed = s === 'run' ? 1.65 : s === 'walk' ? 1.0 : 0; }
  tryShoot(now) {
    const inst = this.getCurrent(); if (!inst) return false;
    if (this.isReloading || now < this.reloadLockUntil || now - this.lastShot < inst.cfg.fireRate) return false;
    if (!inst.cfg.isMelee && inst.ammo <= 0) return false;
    this.lastShot = now;
    if (!inst.cfg.isMelee) inst.ammo--;
    if (inst.cfg.isMelee) {
      this.slashTimer = 0.25;
      if (this.audio?.playKnife) this.audio.playKnife();
    } else {
      this.recoilOffset = inst.cfg.recoilKick || 0.1; this.recoilPitch = inst.cfg.recoilPitch * 2;
      this.flashTimer = 0.07; this.muzzleLight.intensity = 4.5;
      const flash = inst.model?.userData?.flash;
      if (flash?.material) { flash.material.opacity = 0.98; flash.rotation.z = Math.random() * Math.PI * 2; }
      if (this.audio) (inst.cfg.sound === 'glock' ? this.audio.playGlock?.() : this.audio.playAKM?.());
    }
    if (inst.actions.shoot && inst.mixer) { inst.actions.shoot.reset(); inst.actions.shoot.play(); }
    if (this.onHitScan) this.onHitScan(inst.cfg);
    return true;
  }
  reload() {
    const inst = this.getCurrent(); if (!inst || inst.cfg.isMelee || this.isReloading) return;
    const now = performance.now() * 0.001; if (now < this.reloadLockUntil) return;
    this.isReloading = true; this.reloadProgress = 0;
    const dur = inst.cfg.reloadTime || 1.5; this.reloadLockUntil = now + dur + 1.1;
    if (inst.actions.reload && inst.mixer) { inst.actions.reload.reset(); inst.actions.reload.play(); }
    clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => {
      inst.ammo = inst.maxAmmo; this.isReloading = false; this.reloadProgress = 0;
      if (window.__fpsUI) window.__fpsUI.updateAmmo(inst.ammo, inst.maxAmmo);
    }, dur * 1000);
  }
  setADS(active) { this.isADS = active; }
  update(dt) {
    this._ensureCameraAttachment();
    const inst = this.getCurrent(); if (!inst) return;
    const sDt = Math.min(Math.max(dt || 0, 0), 0.05);
    if (inst.mixer) inst.mixer.update(sDt);
    this.recoilOffset = THREE.MathUtils.lerp(this.recoilOffset, 0, Math.min(1, sDt * 14));
    this.recoilPitch = THREE.MathUtils.lerp(this.recoilPitch, 0, Math.min(1, sDt * 14));
    let bobX = 0, bobY = 0;
    if (this.moveSpeed > 0 && !this.isADS && !this.isReloading) {
      this.walkTime += sDt * 9 * this.moveSpeed;
      bobX = Math.cos(this.walkTime * 0.5) * 0.012; bobY = Math.abs(Math.sin(this.walkTime)) * 0.012;
    }
    const tPos = this.basePos.clone();
    if (this.isADS && !this.isReloading && !inst.cfg.isMelee) tPos.set(0, -0.14, -0.38);
    if (this.isReloading) tPos.y -= 0.04;
    tPos.x += bobX; tPos.y -= bobY; tPos.z += this.recoilOffset;
    this.rigRoot.position.lerp(tPos, Math.min(1, sDt * 16));

    if (this.slashTimer > 0) {
      this.slashTimer = Math.max(0, this.slashTimer - sDt);
      const sw = Math.sin((1 - this.slashTimer / 0.25) * Math.PI);
      inst.pivot.rotation.y = -sw * 1.4; inst.pivot.rotation.z = sw * 0.9; inst.pivot.position.z = -sw * 0.16;
    } else if (this.isReloading) {
      this.reloadProgress = Math.min(1, this.reloadProgress + sDt / (inst.cfg.reloadTime || 1.5));
      inst.pivot.rotation.x = -0.45 * Math.sin(this.reloadProgress * Math.PI);
    } else {
      inst.pivot.position.z = THREE.MathUtils.lerp(inst.pivot.position.z, 0, Math.min(1, sDt * 18));
      inst.pivot.rotation.set(THREE.MathUtils.lerp(inst.pivot.rotation.x, this.recoilPitch, Math.min(1, sDt * 18)), 0, 0);
    }
    this._applyOrientToInstance(inst, inst.id);
    const flash = inst.model?.userData?.flash;
    this.flashTimer = Math.max(0, this.flashTimer - sDt);
    if (flash?.material) flash.material.opacity = this.flashTimer > 0 ? (this.flashTimer / 0.07) * 0.98 : 0;
    this.muzzleLight.intensity = THREE.MathUtils.lerp(this.muzzleLight.intensity, 0, Math.min(1, sDt * 25));
  }
  dropWeaponAt(id, pos) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.14, 0.55), new THREE.MeshStandardMaterial({ color: id === 'akm' ? 0x5c3a1a : 0x2b2b2b })));
    g.position.set(pos.x, pos.y + 0.4, pos.z); this.pickupGroup.add(g);
    this.pickups.push({ id, object: g, baseY: g.position.y, taken: false });
  }
  updatePickups(dt, pPos, onPickup) {
    const t = performance.now() * 0.001;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i]; if (p.taken) continue;
      p.object.rotation.y += dt * 1.2; p.object.position.y = p.baseY + Math.sin(t * 2 + i) * 0.08;
      if (Math.hypot(p.object.position.x - pPos.x, p.object.position.z - pPos.z) < 1.2) {
        p.taken = true; this.pickupGroup.remove(p.object); this.pickups.splice(i, 1); onPickup(p.id);
      }
    }
  }
}
