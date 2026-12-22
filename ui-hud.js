// ui-hud.js — HUD, joystick, kamera, lobi, takım seçimi, skor, vuruş efekti

export class HUD {
  constructor() {
    this.hpVal = document.getElementById('hp-val');
    this.scoreVal = document.getElementById('score-val');
    this.scoreBlue = document.getElementById('score-blue');
    this.scoreRed = document.getElementById('score-red');
    this.scoreTarget = document.getElementById('score-target');
    this.weaponName = document.getElementById('weapon-name');
    this.ammoCur = document.getElementById('ammo-cur');
    this.ammoMax = document.getElementById('ammo-max');
    this.crosshair = document.getElementById('crosshair');
    this.hitMarker = document.getElementById('hit-marker');
    this.damageFlash = document.getElementById('damage-flash');
    this.killFeed = document.getElementById('kill-feed');

    this.joystickZone = document.getElementById('joystick-zone');
    this.joystickBase = document.getElementById('joystick-base');
    this.joystickKnob = document.getElementById('joystick-knob');
    this.cameraZone = document.getElementById('camera-zone');

    this.bagPanel = document.getElementById('bag-panel');
    this.bagItems = document.getElementById('bag-items');
    this.bagClose = document.getElementById('bag-close');
    this.bagDrop = document.getElementById('bag-drop');

    this.settingsPanel = document.getElementById('settings-panel');
    this.settingsClose = document.getElementById('settings-close');

    this.lobbyPanel = document.getElementById('lobby-panel');
    this.lobbyClose = document.getElementById('lobby-close');
    this.roomStatus = document.getElementById('room-status');

    this.btnFire = document.getElementById('btn-fire');
    this.btnADS = document.getElementById('btn-ads');
    this.btnReload = document.getElementById('btn-reload');
    this.btnJump = document.getElementById('btn-jump');
    this.btnRun = document.getElementById('btn-run');
    this.btnBag = document.getElementById('btn-bag');
    this.btnSettings = document.getElementById('btn-settings');
    this.btnLobby = document.getElementById('btn-lobby');

    this.joystick = { active: false, id: null, dx: 0, dy: 0, maxR: 52 };
    this.cameraLook = { active: false, id: null, lastX: 0, lastY: 0 };
    this.fireHeld = false;
    this.adsHeld = false;
    this.sprintHeld = false;

    this.onShoot = null; this.onReload = null; this.onJump = null; this.onSprint = null;
    this.onADS = null; this.onMove = null; this.onLook = null; this.onEquip = null;
    this.onDrop = null; this.onUIBlock = null;
    this.onTeamSelect = null; this.onCreateRoom = null; this.onJoinRoom = null;
    this.onStartMatch = null; this.onRematch = null;

    this.bagOpen = false;
    this.settingsOpen = false;
    this.lobbyOpen = true;

    this.settings = { opacity: 0.85, sensitivity: 1, volume: 0.8 };
    this._loadSettings();
    this.buttonPositions = {};
    this._loadButtonPositions();

    this._bindJoystick();
    this._bindCamera();
    this._bindButtons();
    this._bindBag();
    this._bindSettings();
    this._bindLobby();
    this._applySettings();
  }

  _getAllButtons() {
    return [this.btnFire, this.btnADS, this.btnReload, this.btnJump, this.btnRun, this.btnBag, this.btnSettings, this.btnLobby].filter(Boolean);
  }
  _loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem('fps_settings') || '{}');
      if (typeof s.opacity === 'number') this.settings.opacity = s.opacity;
      if (typeof s.sensitivity === 'number') this.settings.sensitivity = s.sensitivity;
      if (typeof s.volume === 'number') this.settings.volume = s.volume;
    } catch (e) {}
  }
  _saveSettings() { try { localStorage.setItem('fps_settings', JSON.stringify(this.settings)); } catch (e) {} }
  _loadButtonPositions() { try { this.buttonPositions = JSON.parse(localStorage.getItem('fps_button_positions') || '{}') || {}; } catch (e) { this.buttonPositions = {}; } }
  _saveButtonPositions() { try { localStorage.setItem('fps_button_positions', JSON.stringify(this.buttonPositions)); } catch (e) {} }

  _applySettings() {
    document.querySelectorAll('.act-btn').forEach(btn => { btn.style.opacity = this.settings.opacity; });
    const setOp = document.getElementById('set-opacity'); if (setOp) setOp.value = this.settings.opacity;
    const setSens = document.getElementById('set-sens'); if (setSens) setSens.value = this.settings.sensitivity;
    const setVol = document.getElementById('set-volume'); if (setVol) setVol.value = this.settings.volume;
    this._getAllButtons().forEach(btn => {
      const pos = this.buttonPositions[btn.dataset.btn];
      if (pos && pos.left && pos.top) { btn.style.left = pos.left; btn.style.top = pos.top; btn.style.right = 'auto'; btn.style.bottom = 'auto'; }
    });
  }

  _bindSettings() {
    if (this.settingsClose) this.settingsClose.addEventListener('click', () => this.closeSettings());
    const setOp = document.getElementById('set-opacity');
    if (setOp) setOp.addEventListener('input', (e) => { this.settings.opacity = parseFloat(e.target.value); this._applySettings(); this._saveSettings(); });
    const setSens = document.getElementById('set-sens');
    if (setSens) setSens.addEventListener('input', (e) => { this.settings.sensitivity = parseFloat(e.target.value); this._saveSettings(); });
    const setVol = document.getElementById('set-volume');
    if (setVol) setVol.addEventListener('input', (e) => { this.settings.volume = parseFloat(e.target.value); this._saveSettings(); if (window.__fpsAudio) window.__fpsAudio.setVolume(this.settings.volume); });
    const setReset = document.getElementById('set-reset-buttons');
    if (setReset) setReset.addEventListener('click', () => {
      this.buttonPositions = {}; this._saveButtonPositions();
      this._getAllButtons().forEach(btn => { btn.style.left = ''; btn.style.top = ''; btn.style.right = ''; btn.style.bottom = ''; });
    });
    const setDebug = document.getElementById('set-toggle-debug');
    if (setDebug) setDebug.addEventListener('click', () => {
      const dp = document.getElementById('debug-panel');
      if (dp) dp.classList.toggle('hidden');
      if (window.__fpsWeaponSystem) window.__fpsWeaponSystem._syncDebugPanel();
    });
  }

  _bindLobby() {
    const pickBlue = document.getElementById('pick-blue');
    const pickRed = document.getElementById('pick-red');
    if (pickBlue) pickBlue.addEventListener('click', () => {
      pickBlue.classList.add('active'); pickRed?.classList.remove('active');
      if (this.onTeamSelect) this.onTeamSelect('blue');
    });
    if (pickRed) pickRed.addEventListener('click', () => {
      pickRed.classList.add('active'); pickBlue?.classList.remove('active');
      if (this.onTeamSelect) this.onTeamSelect('red');
    });
    document.getElementById('btn-create-room')?.addEventListener('click', () => {
      const code = (document.getElementById('lobby-room-code')?.value || '').trim().toUpperCase();
      const target = parseInt(document.getElementById('lobby-target-score')?.value || '10', 10) || 10;
      const bots = parseInt(document.getElementById('lobby-bot-count')?.value || '2', 10) || 0;
      if (this.onCreateRoom) this.onCreateRoom(code, target, bots);
    });
    document.getElementById('btn-join-room')?.addEventListener('click', () => {
      const code = (document.getElementById('lobby-room-code')?.value || '').trim().toUpperCase();
      if (this.onJoinRoom) this.onJoinRoom(code);
    });
    document.getElementById('btn-start-match')?.addEventListener('click', () => {
      const target = parseInt(document.getElementById('lobby-target-score')?.value || '10', 10) || 10;
      const bots = parseInt(document.getElementById('lobby-bot-count')?.value || '2', 10) || 0;
      if (this.onStartMatch) this.onStartMatch(target, bots);
      this.closeLobby();
    });
    this.lobbyClose?.addEventListener('click', () => this.closeLobby());
    document.getElementById('btn-rematch')?.addEventListener('click', () => {
      document.getElementById('match-end-banner')?.classList.add('hidden');
      if (this.onRematch) this.onRematch();
    });
  }

  openLobby() { this.lobbyOpen = true; this.lobbyPanel?.classList.remove('hidden'); this._syncBlock(); }
  closeLobby() { this.lobbyOpen = false; this.lobbyPanel?.classList.add('hidden'); this._syncBlock(); }
  setRoomStatus(msg) { if (this.roomStatus) this.roomStatus.textContent = msg; }
  setRoomCodeInput(code) { const el = document.getElementById('lobby-room-code'); if (el) el.value = code; }

  _syncBlock() {
    const blocked = this.bagOpen || this.settingsOpen || this.lobbyOpen;
    if (blocked) { this.fireHeld = false; this.adsHeld = false; }
    if (this.onUIBlock) this.onUIBlock(blocked);
  }
  openSettings() { this.settingsOpen = true; this.settingsPanel?.classList.remove('hidden'); this._syncBlock(); }
  closeSettings() { this.settingsOpen = false; this.settingsPanel?.classList.add('hidden'); this._syncBlock(); }
  toggleSettings() { this.settingsOpen ? this.closeSettings() : this.openSettings(); }

  _bindJoystick() {
    const zone = this.joystickZone, knob = this.joystickKnob;
    if (!zone || !knob || !this.joystickBase) return;
    const onStart = (e) => {
      if (this.joystick.active) return;
      const t = e.changedTouches ? e.changedTouches[0] : e;
      this.joystick.active = true; this.joystick.id = t.identifier !== undefined ? t.identifier : 'mouse';
      this._updateJoystick(t);
    };
    const onMove = (e) => {
      if (!this.joystick.active) return;
      const touches = e.changedTouches ? e.changedTouches : [e];
      for (const t of touches) {
        if ((t.identifier !== undefined ? t.identifier : 'mouse') === this.joystick.id) { this._updateJoystick(t); break; }
      }
      e.preventDefault();
    };
    const onEnd = (e) => {
      if (!this.joystick.active) return;
      const touches = e.changedTouches ? e.changedTouches : [e];
      for (const t of touches) {
        if ((t.identifier !== undefined ? t.identifier : 'mouse') === this.joystick.id) {
          this.joystick.active = false; this.joystick.id = null; this.joystick.dx = 0; this.joystick.dy = 0;
          knob.style.transform = 'translate(0px, 0px)'; if (this.onMove) this.onMove(0, 0); break;
        }
      }
    };
    zone.addEventListener('touchstart', onStart, { passive: false });
    zone.addEventListener('touchmove', onMove, { passive: false });
    zone.addEventListener('touchend', onEnd, { passive: false });
    zone.addEventListener('touchcancel', onEnd, { passive: false });
    zone.addEventListener('mousedown', onStart);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
  }
  _updateJoystick(t) {
    const rect = this.joystickBase.getBoundingClientRect();
    let dx = t.clientX - (rect.left + rect.width / 2);
    let dy = t.clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(dx, dy);
    if (dist > this.joystick.maxR) { dx = (dx / dist) * this.joystick.maxR; dy = (dy / dist) * this.joystick.maxR; }
    this.joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    this.joystick.dx = dx / this.joystick.maxR; this.joystick.dy = dy / this.joystick.maxR;
    if (this.onMove) this.onMove(this.joystick.dx, this.joystick.dy);
  }

  _bindCamera() {
    const zone = this.cameraZone; if (!zone) return;
    const onStart = (e) => {
      if (this.bagOpen || this.settingsOpen || this.lobbyOpen || this.cameraLook.active) return;
      const t = e.changedTouches ? e.changedTouches[0] : e;
      this.cameraLook.active = true; this.cameraLook.id = t.identifier !== undefined ? t.identifier : 'mouse';
      this.cameraLook.lastX = t.clientX; this.cameraLook.lastY = t.clientY;
    };
    const onMove = (e) => {
      if (!this.cameraLook.active || this.bagOpen || this.settingsOpen || this.lobbyOpen) return;
      const touches = e.changedTouches ? e.changedTouches : [e];
      for (const t of touches) {
        if ((t.identifier !== undefined ? t.identifier : 'mouse') === this.cameraLook.id) {
          const dx = t.clientX - this.cameraLook.lastX, dy = t.clientY - this.cameraLook.lastY;
          this.cameraLook.lastX = t.clientX; this.cameraLook.lastY = t.clientY;
          if (this.onLook) this.onLook(dx, dy); break;
        }
      }
      e.preventDefault();
    };
    const onEnd = (e) => {
      if (!this.cameraLook.active) return;
      const touches = e.changedTouches ? e.changedTouches : [e];
      for (const t of touches) {
        if ((t.identifier !== undefined ? t.identifier : 'mouse') === this.cameraLook.id) { this.cameraLook.active = false; this.cameraLook.id = null; break; }
      }
    };
    zone.addEventListener('touchstart', onStart, { passive: false });
    zone.addEventListener('touchmove', onMove, { passive: false });
    zone.addEventListener('touchend', onEnd, { passive: false });
    zone.addEventListener('touchcancel', onEnd, { passive: false });
    zone.addEventListener('mousedown', onStart);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
  }

  _bindButtons() {
    const editable = this._getAllButtons();
    this._bindDragButtons(editable);
    const addTap = (btn, cb) => {
      if (!btn) return;
      btn.addEventListener('touchstart', (e) => {
        if (this.settingsOpen) return;
        if (btn.dataset.btn === 'fire') this.fireHeld = true;
        if (btn.dataset.btn === 'ads') this.adsHeld = true;
        if (btn.dataset.btn === 'run') { this.sprintHeld = true; if (this.onSprint) this.onSprint(true); }
        if (cb) cb();
        e.preventDefault();
      }, { passive: false });
      const release = () => {
        if (btn.dataset.btn === 'fire') this.fireHeld = false;
        if (btn.dataset.btn === 'ads') { this.adsHeld = false; if (this.onADS) this.onADS(false); }
        if (btn.dataset.btn === 'run') { this.sprintHeld = false; if (this.onSprint) this.onSprint(false); }
      };
      btn.addEventListener('touchend', release, { passive: false });
      btn.addEventListener('touchcancel', release, { passive: false });
    };
    addTap(this.btnFire, () => { if (this.onShoot) this.onShoot(); });
    addTap(this.btnADS, () => { if (this.onADS) this.onADS(true); });
    addTap(this.btnReload, () => { if (this.onReload) this.onReload(); });
    addTap(this.btnJump, () => { if (this.onJump) this.onJump(); });
    addTap(this.btnRun, null);
    addTap(this.btnBag, () => this.toggleBag());
    addTap(this.btnSettings, () => this.toggleSettings());
    addTap(this.btnLobby, () => this.openLobby());
  }

  _bindDragButtons(buttons) {
    buttons.forEach(btn => {
      let dragging = false, startX = 0, startY = 0, origLeft = 0, origTop = 0;
      const startDrag = (t) => {
        const rect = btn.getBoundingClientRect();
        origLeft = rect.left; origTop = rect.top; startX = t.clientX; startY = t.clientY; dragging = true;
        btn.style.left = origLeft + 'px'; btn.style.top = origTop + 'px'; btn.style.right = 'auto'; btn.style.bottom = 'auto';
      };
      const moveDrag = (t) => {
        if (!dragging) return;
        const grid = 20;
        let nx = Math.round((origLeft + t.clientX - startX) / grid) * grid;
        let ny = Math.round((origTop + t.clientY - startY) / grid) * grid;
        nx = Math.max(0, Math.min(window.innerWidth - btn.offsetWidth, nx));
        ny = Math.max(0, Math.min(window.innerHeight - btn.offsetHeight, ny));
        btn.style.left = nx + 'px'; btn.style.top = ny + 'px';
      };
      const endDrag = () => {
        if (!dragging) return; dragging = false;
        if (btn.dataset.btn) { this.buttonPositions[btn.dataset.btn] = { left: btn.style.left, top: btn.style.top }; this._saveButtonPositions(); }
      };
      btn.addEventListener('touchstart', (e) => { if (!this.settingsOpen) return; startDrag(e.touches[0]); e.preventDefault(); }, { passive: false });
      btn.addEventListener('touchmove', (e) => { if (!this.settingsOpen || !dragging) return; moveDrag(e.touches[0]); e.preventDefault(); }, { passive: false });
      btn.addEventListener('touchend', (e) => { if (!this.settingsOpen || !dragging) return; endDrag(); e.preventDefault(); }, { passive: false });
      btn.addEventListener('touchcancel', () => { if (dragging) endDrag(); });
    });
  }

  _bindBag() {
    this.bagClose?.addEventListener('click', () => this.closeBag());
    this.bagDrop?.addEventListener('click', () => { if (this.onDrop) this.onDrop(); });
  }
  toggleBag() { this.bagOpen ? this.closeBag() : this.openBag(); }
  openBag() { this.bagOpen = true; this.bagPanel?.classList.remove('hidden'); this._syncBlock(); this.refreshBag(); }
  closeBag() { this.bagOpen = false; this.bagPanel?.classList.add('hidden'); this._syncBlock(); }

  refreshBag() {
    if (!this.bagItems) return;
    const items = window.__bagItems || [];
    const current = window.__currentWeapon || null;
    this.bagItems.innerHTML = '';
    items.forEach(item => {
      const div = document.createElement('div');
      div.className = 'bag-item' + (item.id === current ? ' equipped' : '');
      div.innerHTML = `<span>${item.name} ${item.ammo !== undefined ? `(${item.ammo}/${item.maxAmmo})` : ''}</span><button data-equip="${item.id}">KUŞAN</button>`;
      div.querySelector('button').addEventListener('click', () => { if (this.onEquip) this.onEquip(item.id); this.closeBag(); });
      this.bagItems.appendChild(div);
    });
  }

  updateHP(hp) { if (this.hpVal) this.hpVal.textContent = Math.max(0, Math.round(hp)); }
  updateScore(score) { if (this.scoreVal) this.scoreVal.textContent = score; }
  updateTeamScores(blue, red, target) {
    if (this.scoreBlue) this.scoreBlue.textContent = blue;
    if (this.scoreRed) this.scoreRed.textContent = red;
    if (this.scoreTarget && target) this.scoreTarget.textContent = target;
  }
  showHitMarker() {
    if (!this.hitMarker) return;
    this.hitMarker.classList.add('active');
    clearTimeout(this._hmTimer);
    this._hmTimer = setTimeout(() => this.hitMarker.classList.remove('active'), 110);
  }
  showDamageFlash() {
    if (!this.damageFlash) return;
    this.damageFlash.style.opacity = '1';
    clearTimeout(this._dfTimer);
    this._dfTimer = setTimeout(() => { this.damageFlash.style.opacity = '0'; }, 140);
  }
  pushKillFeed(text) {
    if (!this.killFeed) return;
    const d = document.createElement('div'); d.className = 'kf-item'; d.textContent = text;
    this.killFeed.prepend(d);
    setTimeout(() => d.remove(), 3500);
  }
  showMatchEnd(winnerText) {
    const b = document.getElementById('match-end-banner');
    const t = document.getElementById('match-winner-text');
    if (t) t.textContent = winnerText;
    b?.classList.remove('hidden');
  }
  updateWeaponName(name) { if (this.weaponName) this.weaponName.textContent = name; }
  updateAmmo(cur, max) { if (this.ammoCur) this.ammoCur.textContent = cur; if (this.ammoMax) this.ammoMax.textContent = max; }
  static showError(msg) {
    const banner = document.getElementById('error-banner'), text = document.getElementById('error-text');
    if (banner && text) { text.textContent = msg; banner.classList.remove('hidden'); }
  }
}
