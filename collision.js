// collision.js — Kayarak çarpışma + ground raycast + sınır kontrolü

import * as THREE from 'three';

export class CollisionSystem {
  constructor(scene, colliders = [], mapBounds = null, respawnY = -20) {
    this.scene = scene;
    this.colliders = colliders;          // THREE.Box3[]
    this.mapBounds = mapBounds;          // THREE.Box3 | null
    this.respawnY = respawnY;
    this.playerRadius = 0.35;
    this.playerHeight = 1.7;
    this.groundRay = new THREE.Raycaster();
    this.groundRay.far = 6;
    this._down = new THREE.Vector3(0, -1, 0);
    this._origin = new THREE.Vector3();
  }

  /**
   * Yatay hareket: hedef pozisyonu eksen bazlı slide ile çözer.
   * @param {THREE.Vector3} pos  mevcut pozisyon (ayak tabanı)
   * @param {THREE.Vector3} delta hareket vektörü
   * @param {THREE.Vector3[]} mapMeshes ground için raycast hedefleri
   * @returns {THREE.Vector3} yeni pozisyon
   */
  moveWithSlide(pos, delta, mapMeshes) {
    const out = pos.clone();

    // 1) X ekseni
    out.x += delta.x;
    if (this._collides(out)) out.x -= delta.x;

    // 2) Z ekseni
    out.z += delta.z;
    if (this._collides(out)) out.z -= delta.z;

    // 3) Y ekseni (dikey)
    out.y += delta.y;

    // Zemin raycast
    const groundY = this.sampleGround(out, mapMeshes);
    if (groundY !== null && out.y < groundY + 0.01) {
      out.y = groundY;
    }

    // Sınır kontrolü
    if (this.mapBounds) {
      const b = this.mapBounds;
      if (out.x < b.min.x) out.x = b.min.x;
      if (out.x > b.max.x) out.x = b.max.x;
      if (out.z < b.min.z) out.z = b.min.z;
      if (out.z > b.max.z) out.z = b.max.z;
    }

    return out;
  }

  _collides(pos) {
    // Oyuncu AABB'si (ayak tabanı pos.y)
    const min = new THREE.Vector3(
      pos.x - this.playerRadius,
      pos.y,
      pos.z - this.playerRadius
    );
    const max = new THREE.Vector3(
      pos.x + this.playerRadius,
      pos.y + this.playerHeight,
      pos.z + this.playerRadius
    );
    const playerBox = new THREE.Box3(min, max);
    for (let i = 0; i < this.colliders.length; i++) {
      if (playerBox.intersectsBox(this.colliders[i])) return true;
    }
    return false;
  }

  sampleGround(pos, mapMeshes) {
    if (!mapMeshes || mapMeshes.length === 0) return null;
    this._origin.set(pos.x, pos.y + 1.2, pos.z);
    this.groundRay.set(this._origin, this._down);
    const hits = this.groundRay.intersectObjects(mapMeshes, true);
    if (hits.length > 0) return hits[0].point.y;
    return null;
  }

  checkFall(pos) {
    return pos.y < this.respawnY;
  }
}
