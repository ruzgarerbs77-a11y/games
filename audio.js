// audio.js — iOS Safari uyumlu ses yöneticisi (tam, ses garantili)

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.volume = 1.0;
    this.unlocked = false;
    this.glockBuffer = null;
    this.glockAudioEl = null;
    this.glockUrl = './glockses.mp3';
    this.loading = false;
    this.pending = [];
    this.debug = [];
    this._unlockPromise = null;
  }

  unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;

    if (AC && !this.ctx) {
      try {
        this.ctx = new AC();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.volume;
        this.masterGain.connect(this.ctx.destination);
      } catch (e) {
        this.debug.push('ctx hata: ' + e.message);
      }
    }

    // iOS için sessiz buffer + HTMLAudio ısındırma
    if (this.ctx) {
      try {
        const buf = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.ctx.destination);
        src.start(0);
      } catch (e) {}
    }

    this._preloadGlock(true);

    if (!this.ctx) {
      this.unlocked = true;
      return Promise.resolve(true);
    }

    if (this.ctx.state === 'running') {
      this.unlocked = true;
      this.debug.push('audio unlocked (running)');
      this._flush();
      return Promise.resolve(true);
    }

    if (this._unlockPromise) return this._unlockPromise;

    this._unlockPromise = this.ctx.resume()
      .then(() => {
        this.unlocked = this.ctx.state === 'running';
        this.debug.push('audio resumed: ' + this.ctx.state);
        this._flush();
        return this.unlocked;
      })
      .catch((e) => {
        this.debug.push('resume hata: ' + e.message);
        return false;
      })
      .finally(() => {
        this._unlockPromise = null;
      });

    return this._unlockPromise;
  }

  _flush() {
    const list = this.pending.splice(0, this.pending.length);
    for (const fn of list) {
      try { fn(); } catch (e) {}
    }
  }

  async _preloadGlock(warmupHtmlAudio = false) {
    const candidates = [
      this.glockUrl,
      './Game/glockses.mp3',
      'glockses.mp3'
    ];

    // 1) HTMLAudioElement
    if (!this.glockAudioEl) {
      const el = new Audio();
      el.preload = 'auto';
      el.muted = false;
      el.volume = this.volume;
      el.src = encodeURI(candidates[0]);
      el.addEventListener('error', () => {
        if (!this.debug.some(x => x.startsWith('mp3 yok'))) {
          this.debug.push('mp3 yok/404 -> synth aktif');
        }
      }, { once: true });
      this.glockAudioEl = el;
    }

    if (warmupHtmlAudio && this.glockAudioEl && !this.glockAudioEl._warmed) {
      this.glockAudioEl._warmed = true;
      try {
        this.glockAudioEl.muted = true;
        const p = this.glockAudioEl.play();
        if (p && p.then) {
          p.then(() => {
            this.glockAudioEl.pause();
            this.glockAudioEl.currentTime = 0;
            this.glockAudioEl.muted = false;
          }).catch(() => {
            this.glockAudioEl.muted = false;
          });
        }
      } catch (e) {}
    }

    if (this.loading || this.glockBuffer || !this.ctx) return;
    this.loading = true;

    for (const url of candidates) {
      try {
        const res = await fetch(encodeURI(url), { cache: 'no-cache' });
        if (!res.ok) continue;
        const arr = await res.arrayBuffer();
        if (arr.byteLength < 64) continue;
        const buf = await new Promise((resolve, reject) => {
          const p = this.ctx.decodeAudioData(arr, resolve, reject);
          if (p && typeof p.then === 'function') p.then(resolve).catch(reject);
        });
        this.glockBuffer = buf;
        this.debug.push('glock buffer hazır: ' + url);
        break;
      } catch (e) {}
    }

    if (!this.glockBuffer) {
      this.debug.push('buffer yüklenemedi (synth/HTMLAudio)');
    }
    this.loading = false;
  }

  _playHtmlAudio(rate = 1.0) {
    if (!this.glockAudioEl || !this.glockAudioEl.src) return false;
    try {
      const c = this.glockAudioEl.cloneNode(true);
      c.muted = false;
      c.volume = Math.max(0.05, Math.min(1, this.volume));
      c.playbackRate = rate;
      c.currentTime = 0;
      const p = c.play();
      if (p && p.catch) p.catch(() => {});
      return true;
    } catch (e) {
      return false;
    }
  }

  playGlock() {
    this.unlock();

    if (this.ctx && this.ctx.state === 'running' && this.masterGain && this.glockBuffer) {
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = this.glockBuffer;
        const g = this.ctx.createGain();
        g.gain.value = 1.0;
        src.connect(g);
        g.connect(this.masterGain);
        src.start(0);
        return;
      } catch (e) {}
    }

    if (this._playHtmlAudio(1.0)) {
      // HTMLAudio çalarken ilk atışta buffer boşsa synth yedek de duyulsun
      if (!this.glockBuffer) this._playSynthetic(0.18, 220);
      return;
    }

    this._playSynthetic(0.22, 220);
  }

  playAKM() {
    this.unlock();

    if (this.ctx && this.ctx.state === 'running' && this.masterGain && this.glockBuffer) {
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = this.glockBuffer;
        src.playbackRate.value = 0.72;
        const g = this.ctx.createGain();
        g.gain.value = 1.0;
        const f = this.ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 1400;
        src.connect(f); f.connect(g); g.connect(this.masterGain);
        src.start(0);
        return;
      } catch (e) {}
    }

    if (this._playHtmlAudio(0.75)) {
      if (!this.glockBuffer) this._playSynthetic(0.32, 110);
      return;
    }

    this._playSynthetic(0.35, 110);
  }

  _playSynthetic(duration, freq) {
    if (!this.ctx || !this.masterGain) return;
    try {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const sr = this.ctx.sampleRate;
      const len = Math.max(1, Math.floor(sr * duration));
      const nbuf = this.ctx.createBuffer(1, len, sr);
      const nd = nbuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        nd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
      }
      const noise = this.ctx.createBufferSource();
      noise.buffer = nbuf;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(45, now + duration);
      g.gain.setValueAtTime(0.9, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(g); noise.connect(g); g.connect(this.masterGain);
      osc.start(now); osc.stop(now + duration);
      noise.start(now); noise.stop(now + duration);
    } catch (e) {}
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain) this.masterGain.gain.value = this.volume;
    if (this.glockAudioEl) this.glockAudioEl.volume = this.volume;
  }
}
