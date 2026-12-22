// ui-hud.js — Tam kod (Onay barı, sol üst canlı oyuncu listesi, Host maç başlatma kontrolü, ayarlar & lobi)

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
    this.settingsPanel = document.getElementById('settings-panel');
    this.lobbyPanel = document.getElementById('lobby-panel');
    this.roomStatus = document.getElementById('room-status');

    this.btnFire = document.getElementById('btn-fire');
    this.btnADS = document.getElementById('btn-ads');
    this.btnReload = document.getElementById('btn-reload');
    this.btnJump = document.getElementById('btn-jump');
    this.btnBag = document.getElementById('btn-bag');
    this.btnSettings = document.getElementById('btn-settings');
    this.btnLobby = document.getElementById('btn-lobby');

    this.joystick = { active: false, id: null, dx: 0, dy: 0, maxR: 52 };
    this.cameraLook = { active: false, id: null, lastX: 0, lastY: 0 };
    this.fireHeld = false;
    this.adsHeld = false;
    this.buttonEditMode = false;

    this.onShoot = null;
    this.onReload = null;
    this.onJump = null;
    this.onADS = null;
    this.onMove = null;
    this.onLook = null;
    this.onEquip = null;
    this.onDrop = null;
    this.onUIBlock = null;
    this.onTeamSelect = null;
    this.onNameChange = null;
    this.onCreateRoom = null;
    this.onJoinRoom = null;
    this.onStartMatch = null;
    this.onRematch = null;
    this.onQualityChange = null;
    this.onWeatherChange = null;

    this.bagOpen = false;
    this.settingsOpen = false;
    this.lobbyOpen = true;
    this.settings = {
      opacity: 0.85,
      btnScale: 1,
      sensitivity: 1,
      volume: 0.8,
      quality: 'medium',
      weather: 'clear',
      name: 'Oyuncu'
    };
    this._loadSettings();
    this.buttonPositions = {};
    this._loadButtonPositions();

    this._createEditBar();
    this._bindJoystick();
    this._bindCamera();
    this._bindButtons();
    this._bindBag();
    this._bindSettings();
    this._bindLobby();
    this._applySettings();
    this.setHostCanStart(true);
    this.updatePlayerList([]);
  }

  _createEditBar() {
    if (document.getElementById('edit-mode-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'edit-mode-bar';
    bar.className = 'hidden';
    bar.style.cssText = 'position:fixed;top:calc(env(safe-area-inset-top,0px) + 54px);left:50%;transform:translateX(-50%);z-index:9200;display:flex;align-items:center;gap:8px;background:rgba(12,15,24,.94);border:1px solid #ffcc00;padding:8px 12px;border-radius:12px;pointer-events:auto;box-shadow:0 10px 30px rgba(0,0,0,.7)';
    bar.innerHTML = `
      <span style="color:#ffcc00;font-size:12px;font-weight:900;white-space:nowrap">DÜZENLEME MODU</span>
      <button id="edit-bar-save" style="background:#22c55e;color:#000;border:none;padding:6px 12px;border-radius:8px;font-size:12px;font-weight:900">ONAYLA</button>
      <button id="edit-bar-reset" style="background:rgba(255,255,255,.18);color:#fff;border:none;padding:6px 10px;border-radius:8px;font-size:12px;font-weight:800">SIFIRLA</button>
    `;
    document.getElementById('hud')?.appendChild(bar);

    bar.querySelector('#edit-bar-save')?.addEventListener('click', () => {
      this._saveButtonPositions();
      this.setButtonEditMode(false);
    });
    bar.querySelector('#edit-bar-reset')?.addEventListener('click', () => {
      this._resetButtons();
    });
  }

  updatePlayerList(players = []) {
    let el = document.getElementById('room-player-list');
    if (!el) {
      el = document.createElement('div');
      el.id = 'room-player-list';
      el.style.cssText = [
        'position:fixed',
        'top:calc(env(safe-area-inset-top,0px) + 104px)',
        'left:12px',
        'z-index:8500',
        'min-width:150px',
        'max-width:220px',
        'background:rgba(12,16,26,0.78)',
        'border:1px solid rgba(255,255,255,0.16)',
        'border-radius:10px',
        'padding:8px 10px',
        'color:#f8fafc',
        'font-size:12px',
        'font-weight:700',
        'pointer-events:none',
        'backdrop-filter:blur(6px)'
      ].join(';');
      document.getElementById('hud')?.appendChild(el);
    }

    if (!players.length) {
      el.innerHTML = '<div style="opacity:.7">Odada kimse yok</div>';
      return;
    }

    el.innerHTML =
      '<div style="font-size:10px;letter-spacing:.06em;opacity:.75;margin-bottom:4px">ODADAKİLER</div>' +
      players
        .map((p) => {
          const dot = p.team === 'red' ? '#ef4444' : '#3b82f6';
          const tag = p.isSelf ? ' (Sen)' : p.isHost ? ' (Host)' : '';
          const safeName = String(p.name || 'Oyuncu').replace(/[<>&"]/g, '');
          return `<div style="display:flex;align-items:center;gap:6px;margin:2px 0">
            <span style="width:8px;height:8px;border-radius:50%;background:${dot};flex:0 0 auto"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${safeName}${tag}</span>
          </div>`;
        })
        .join('');
  }

  setButtonEditMode(active) {
    this.buttonEditMode = !!active;
    const editBtn = document.getElementById('set-edit-buttons');
    if (editBtn) editBtn.textContent = `BUTON DÜZENLE: ${this.buttonEditMode ? 'AÇIK' : 'KAPALI'}`;
    this._getAllButtons().forEach((b) => b.classList.toggle('edit-mode', this.buttonEditMode));
    document.getElementById('edit-mode-bar')?.classList.toggle('hidden', !this.buttonEditMode);
    if (this.buttonEditMode) this.closeSettings();
    else this._syncBlock();
  }

  _resetButtons() {
    this.buttonPositions = {};
    this._saveButtonPositions();
    this._getAllButtons().forEach((btn) => {
      btn.style.left = '';
      btn.style.top = '';
      btn.style.right = '';
      btn.style.bottom = '';
    });
  }

  _getAllButtons() {
    return [
      this.btnFire,
      this.btnADS,
      this.btnReload,
      this.btnJump,
      this.btnBag,
      this.btnSettings,
      this.btnLobby
    ].filter(Boolean);
  }

  _loadSettings() {
    try {
      Object.assign(this.settings, JSON.parse(localStorage.getItem('fps_settings_v3') || '{}'));
    } catch (e) {}
  }

  _saveSettings() {
    try {
      localStorage.setItem('fps_settings_v3', JSON.stringify(this.settings));
    } catch (e) {}
  }

  _loadButtonPositions() {
    try {
      this.buttonPositions = JSON.parse(localStorage.getItem('fps_button_positions') || '{}') || {};
    } catch (e) {
      this.buttonPositions = {};
    }
  }

  _saveButtonPositions() {
    try {
      localStorage.setItem('fps_button_positions', JSON.stringify(this.buttonPositions));
    } catch (e) {}
  }

  _applySettings() {
    const s = this.settings;
    document.querySelectorAll('.act-btn').forEach((btn) => {
      btn.style.opacity = s.opacity;
      btn.style.transform = `scale(${s.btnScale})`;
    });
    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = v;
    };
    setVal('set-opacity', s.opacity);
    setVal('set-btn-scale', s.btnScale);
    setVal('set-sens', s.sensitivity);
    setVal('set-volume', s.volume);
    setVal('set-quality', s.quality);
    setVal('set-weather', s.weather);
    setVal('lobby-player-name', s.name);

    this._getAllButtons().forEach((btn) => {
      const pos = this.buttonPositions[btn.dataset.btn];
      if (pos?.left && pos?.top) {
        btn.style.left = pos.left;
        btn.style.top = pos.top;
        btn.style.right = 'auto';
        btn.style.bottom = 'auto';
      }
    });
    this.onQualityChange?.(s.quality);
    this.onWeatherChange?.(s.weather);
  }

  setHostCanStart(canStart) {
    const btn = document.getElementById('btn-start-match');
    if (!btn) return;
    btn.disabled = !canStart;
    btn.textContent = canStart ? 'MAÇI BAŞLAT' : 'ODA KURANIN BAŞLATMASI BEKLENİYOR';
  }

  _bindSettings() {
    document.getElementById('settings-close')?.addEventListener('click', () => this.closeSettings());
    const editBtn = document.getElementById('set-edit-buttons');
    editBtn?.addEventListener('click', () => {
      this.setButtonEditMode(!this.buttonEditMode);
    });
    document.getElementById('set-opacity')?.addEventListener('input', (e) => {
      this.settings.opacity = parseFloat(e.target.value);
      this._applySettings();
      this._saveSettings();
    });
    document.getElementById('set-btn-scale')?.addEventListener('input', (e) => {
      this.settings.btnScale = parseFloat(e.target.value);
      this._applySettings();
      this._saveSettings();
    });
    document.getElementById('set-sens')?.addEventListener('input', (e) => {
      this.settings.sensitivity = parseFloat(e.target.value);
      this._saveSettings();
    });
    document.getElementById('set-volume')?.addEventListener('input', (e) => {
      this.settings.volume = parseFloat(e.target.value);
      this._saveSettings();
      window.__fpsAudio?.setVolume(this.settings.volume);
    });
    document.getElementById('set-quality')?.addEventListener('change', (e) => {
      this.settings.quality = e.target.value;
      this._saveSettings();
      this.onQualityChange?.(e.target.value);
    });
    document.getElementById('set-weather')?.addEventListener('change', (e) => {
      this.settings.weather = e.target.value;
      this._saveSettings();
      this.onWeatherChange?.(e.target.value);
    });
    document.getElementById('set-reset-buttons')?.addEventListener('click', () => {
      this._resetButtons();
    });
    document.getElementById('set-toggle-debug')?.addEventListener('click', () => {
      const dp = document.getElementById('debug-panel');
      dp?.classList.toggle('hidden');
      window.__fpsWeaponSystem?._syncDebugPanel();
    });
  }

  _bindLobby() {
    const pickBlue = document.getElementById('pick-blue');
    const pickRed = document.getElementById('pick-red');
    pickBlue?.addEventListener('click', () => {
      pickBlue.classList.add('active');
      pickRed?.classList.remove('active');
      this.onTeamSelect?.('blue');
    });
    pickRed?.addEventListener('click', () => {
      pickRed.classList.add('active');
      pickBlue?.classList.remove('active');
      this.onTeamSelect?.('red');
    });
    document.getElementById('lobby-player-name')?.addEventListener('input', (e) => {
      this.settings.name = (e.target.value || 'Oyuncu').trim().slice(0, 16);
      this._saveSettings();
      this.onNameChange?.(this.settings.name);
    });
    document.getElementById('lobby-open-settings')?.addEventListener('click', () => this.openSettings());
    document.getElementById('btn-create-room')?.addEventListener('click', () => {
      const code = (document.getElementById('lobby-room-code')?.value || '').trim().toUpperCase();
      const target = parseInt(document.getElementById('lobby-target-score')?.value || '10', 10) || 10;
      this.onCreateRoom?.(code, target);
    });
    document.getElementById('btn-join-room')?.addEventListener('click', () => {
      const code = (document.getElementById('lobby-room-code')?.value || '').trim().toUpperCase();
      this.onJoinRoom?.(code);
    });
    document.getElementById('btn-start-match')?.addEventListener('click', () => {
      const target = parseInt(document.getElementById('lobby-target-score')?.value || '10', 10) || 10;
      this.onNameChange?.(this.settings.name);
      this.onStartMatch?.(target);
      this.closeLobby();
    });
    document.getElementById('btn-rematch')?.addEventListener('click', () => {
      document.getElementById('match-end-banner')?.classList.add('hidden');
      this.onRematch?.();
    });
  }

  openLobby() {
    this.lobbyOpen = true;
    this.lobbyPanel?.classList.remove('hidden');
    this._syncBlock();
  }

  closeLobby() {
    this.lobbyOpen = false;
    this.lobbyPanel?.classList.add('hidden');
    this._syncBlock();
  }

  setRoomStatus(msg) {
    if (this.roomStatus) this.roomStatus.textContent = msg;
  }

  setRoomCodeInput(code) {
    const el = document.getElementById('lobby-room-code');
    if (el) el.value = code;
  }

  _syncBlock() {
    const blocked = this.bagOpen || this.settingsOpen || this.lobbyOpen || this.buttonEditMode;
    if (blocked) {
      this.fireHeld = false;
      this.adsHeld = false;
    }
    this.onUIBlock?.(blocked);
  }

  openSettings() {
    this.settingsOpen = true;
    this.settingsPanel?.classList.remove('hidden');
    this._syncBlock();
  }

  closeSettings() {
    this.settingsOpen = false;
    this.settingsPanel?.classList.add('hidden');
    this._syncBlock();
  }

  toggleSettings() {
    this.settingsOpen ? this.closeSettings() : this.openSettings();
  }

  _bindJoystick() {
    const z = this.joystickZone;
    const k = this.joystickKnob;
    if (!z || !k || !this.joystickBase) return;
    const onStart = (e) => {
      if (this.joystick.active || this.buttonEditMode) return;
      const t = e.changedTouches ? e.changedTouches[0] : e;
      this.joystick.active = true;
      this.joystick.id = t.identifier ?? 'mouse';
      this._updJoy(t);
    };
    const onMove = (e) => {
      if (!this.joystick.active) return;
      for (const t of (e.changedTouches || [e])) {
        if ((t.identifier ?? 'mouse') === this.joystick.id) {
          this._updJoy(t);
          break;
        }
      }
      e.preventDefault();
    };
    const onEnd = (e) => {
      if (!this.joystick.active) return;
      for (const t of (e.changedTouches || [e])) {
        if ((t.identifier ?? 'mouse') === this.joystick.id) {
          this.joystick.active = false;
          this.joystick.id = null;
          k.style.transform = 'translate(0,0)';
          this.onMove?.(0, 0);
          break;
        }
      }
    };
    z.addEventListener('touchstart', onStart, { passive: false });
    z.addEventListener('touchmove', onMove, { passive: false });
    z.addEventListener('touchend', onEnd, { passive: false });
    z.addEventListener('mousedown', onStart);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
  }

  _updJoy(t) {
    const r = this.joystickBase.getBoundingClientRect();
    let dx = t.clientX - (r.left + r.width / 2);
    let dy = t.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > this.joystick.maxR) {
      dx = (dx / d) * this.joystick.maxR;
      dy = (dy / d) * this.joystick.maxR;
    }
    this.joystickKnob.style.transform = `translate(${dx}px,${dy}px)`;
    this.onMove?.(dx / this.joystick.maxR, dy / this.joystick.maxR);
  }

  _bindCamera() {
    const z = this.cameraZone;
    if (!z) return;
    const onStart = (e) => {
      if (this.bagOpen || this.settingsOpen || this.lobbyOpen || this.buttonEditMode || this.cameraLook.active) return;
      const t = e.changedTouches ? e.changedTouches[0] : e;
      this.cameraLook.active = true;
      this.cameraLook.id = t.identifier ?? 'mouse';
      this.cameraLook.lastX = t.clientX;
      this.cameraLook.lastY = t.clientY;
    };
    const onMove = (e) => {
      if (!this.cameraLook.active || this.bagOpen || this.settingsOpen || this.lobbyOpen || this.buttonEditMode) return;
      for (const t of (e.changedTouches || [e])) {
        if ((t.identifier ?? 'mouse') === this.cameraLook.id) {
          this.onLook?.(t.clientX - this.cameraLook.lastX, t.clientY - this.cameraLook.lastY);
          this.cameraLook.lastX = t.clientX;
          this.cameraLook.lastY = t.clientY;
          break;
        }
      }
      e.preventDefault();
    };
    const onEnd = (e) => {
      if (!this.cameraLook.active) return;
      for (const t of (e.changedTouches || [e])) {
        if ((t.identifier ?? 'mouse') === this.cameraLook.id) {
          this.cameraLook.active = false;
          this.cameraLook.id = null;
          break;
        }
      }
    };
    z.addEventListener('touchstart', onStart, { passive: false });
    z.addEventListener('touchmove', onMove, { passive: false });
    z.addEventListener('touchend', onEnd, { passive: false });
    z.addEventListener('mousedown', onStart);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
  }

  _bindButtons() {
    this._bindDragButtons(this._getAllButtons());
    const addTap = (btn, cb) => {
      if (!btn) return;
      btn.addEventListener('touchstart', (e) => {
        if (this.settingsOpen || this.buttonEditMode) return;
        if (btn.dataset.btn === 'fire') this.fireHeld = true;
        if (btn.dataset.btn === 'ads') this.adsHeld = true;
        cb?.();
        e.preventDefault();
      }, { passive: false });
      const rel = () => {
        if (btn.dataset.btn === 'fire') this.fireHeld = false;
        if (btn.dataset.btn === 'ads') {
          this.adsHeld = false;
          this.onADS?.(false);
        }
      };
      btn.addEventListener('touchend', rel, { passive: false });
      btn.addEventListener('touchcancel', rel, { passive: false });
    };
    addTap(this.btnFire, () => this.onShoot?.());
    addTap(this.btnADS, () => this.onADS?.(true));
    addTap(this.btnReload, () => this.onReload?.());
    addTap(this.btnJump, () => this.onJump?.());
    addTap(this.btnBag, () => this.toggleBag());
    addTap(this.btnSettings, () => this.toggleSettings());
    addTap(this.btnLobby, () => this.openLobby());
  }

  _bindDragButtons(buttons) {
    buttons.forEach((btn) => {
      let drag = false, sx = 0, sy = 0, ol = 0, ot = 0;
      btn.addEventListener('touchstart', (e) => {
        if (!this.buttonEditMode) return;
        const r = btn.getBoundingClientRect(), t = e.touches[0];
        ol = r.left; ot = r.top; sx = t.clientX; sy = t.clientY; drag = true;
        btn.style.left = ol + 'px'; btn.style.top = ot + 'px'; btn.style.right = 'auto'; btn.style.bottom = 'auto';
        e.preventDefault();
      }, { passive: false });
      btn.addEventListener('touchmove', (e) => {
        if (!this.buttonEditMode || !drag) return;
        const t = e.touches[0];
        const nx = Math.max(0, Math.min(window.innerWidth - btn.offsetWidth, Math.round((ol + t.clientX - sx) / 16) * 16));
        const ny = Math.max(0, Math.min(window.innerHeight - btn.offsetHeight, Math.round((ot + t.clientY - sy) / 16) * 16));
        btn.style.left = nx + 'px'; btn.style.top = ny + 'px';
        e.preventDefault();
      }, { passive: false });
      btn.addEventListener('touchend', () => {
        if (!this.buttonEditMode || !drag) return;
        drag = false;
        if (btn.dataset.btn) {
          this.buttonPositions[btn.dataset.btn] = { left: btn.style.left, top: btn.style.top };
          this._saveButtonPositions();
        }
      });
    });
  }

  _bindBag() {
    document.getElementById('bag-close')?.addEventListener('click', () => this.closeBag());
    document.getElementById('bag-drop')?.addEventListener('click', () => this.onDrop?.());
  }

  toggleBag() {
    this.bagOpen ? this.closeBag() : this.openBag();
  }

  openBag() {
    this.bagOpen = true;
    this.bagPanel?.classList.remove('hidden');
    this._syncBlock();
    this.refreshBag();
  }

  closeBag() {
    this.bagOpen = false;
    this.bagPanel?.classList.add('hidden');
    this._syncBlock();
  }

  refreshBag() {
    if (!this.bagItems) return;
    const items = window.__bagItems || [], cur = window.__currentWeapon;
    this.bagItems.innerHTML = '';
    items.forEach((item) => {
      const d = document.createElement('div');
      d.className = 'bag-item' + (item.id === cur ? ' equipped' : '');
      d.innerHTML = `<span>${item.name} (${item.ammo}/${item.maxAmmo})</span><button>KUŞAN</button>`;
      d.querySelector('button').addEventListener('click', () => {
        this.onEquip?.(item.id);
        this.closeBag();
      });
      this.bagItems.appendChild(d);
    });
  }

  updateHP(hp) { if (this.hpVal) this.hpVal.textContent = Math.max(0, Math.round(hp)); }
  updateScore(s) { if (this.scoreVal) this.scoreVal.textContent = s; }
  updateTeamScores(b, r, t) {
    if (this.scoreBlue) this.scoreBlue.textContent = b;
    if (this.scoreRed) this.scoreRed.textContent = r;
    if (this.scoreTarget && t) this.scoreTarget.textContent = t;
  }
  showHitMarker() {
    this.hitMarker?.classList.add('active');
    clearTimeout(this._hm);
    this._hm = setTimeout(() => this.hitMarker?.classList.remove('active'), 110);
  }
  showDamageFlash() {
    if (!this.damageFlash) return;
    this.damageFlash.style.opacity = '1';
    clearTimeout(this._df);
    this._df = setTimeout(() => { this.damageFlash.style.opacity = '0'; }, 150);
  }
  pushKillFeed(txt) {
    if (!this.killFeed) return;
    const d = document.createElement('div');
    d.className = 'kf-item';
    d.textContent = txt;
    this.killFeed.prepend(d);
    setTimeout(() => d.remove(), 3500);
  }
  showMatchEnd(txt) {
    const t = document.getElementById('match-winner-text');
    if (t) t.textContent = txt;
    document.getElementById('match-end-banner')?.classList.remove('hidden');
  }
  updateWeaponName(n) { if (this.weaponName) this.weaponName.textContent = n; }
  updateAmmo(c, m) {
    if (this.ammoCur) this.ammoCur.textContent = c;
    if (this.ammoMax) this.ammoMax.textContent = m;
  }
  static showError(msg) {
    const b = document.getElementById('error-banner'), t = document.getElementById('error-text');
    if (b && t) { t.textContent = msg; b.classList.remove('hidden'); }
  }
}
