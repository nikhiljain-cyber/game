const AUDIO_SAVE_KEY = 'palcraft_audio_v1';

export class SoundEngine {
  constructor(audioBasePath = '/audio') {
    this.basePath = audioBasePath; this.ctx = null; this.initialized = false;
    this.settings = this._loadSettings(); this.buses = {}; this.externalCache = new Map();
    this.biome = 'meadow'; this.weather = 'clear'; this.musicState = 'explore';
    this._ambienceStems = null; this._musicStep = 0; this._musicTimer = 0;
    this._birdTimer = 2.5; this._crackleTimer = 0.8; this._thunderTimer = 5;
  }

  _loadSettings() {
    try { const r = localStorage.getItem(AUDIO_SAVE_KEY); if (r) return { master: 0.85, music: 0.45, sfx: 0.85, ambience: 0.55, muted: false, ...JSON.parse(r) }; } catch {}
    return { master: 0.85, music: 0.45, sfx: 0.85, ambience: 0.55, muted: false };
  }
  _saveSettings() { try { localStorage.setItem(AUDIO_SAVE_KEY, JSON.stringify(this.settings)); } catch {} }

  init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      this.ctx = new AC();
      this.buses.master = this.ctx.createGain(); this.buses.sfx = this.ctx.createGain();
      this.buses.ambience = this.ctx.createGain(); this.buses.music = this.ctx.createGain();
      this.buses.sfx.connect(this.buses.master); this.buses.ambience.connect(this.buses.master);
      this.buses.music.connect(this.buses.master); this.buses.master.connect(this.ctx.destination);
      this._applyGains();

      const sr = this.ctx.sampleRate;
      const sb = this.ctx.createBuffer(1, Math.floor(sr * 0.6), sr), sd = sb.getChannelData(0);
      for (let i = 0; i < sd.length; i++) sd[i] = Math.random() * 2 - 1;
      this.noiseBuffer = sb;

      const lb = this.ctx.createBuffer(1, sr * 4, sr), ld = lb.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < ld.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.296516; b2 = 0.57 * b2 + w * 1.05269;
        ld[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
      }
      this.longNoiseBuffer = lb;
      this._startAmbienceLoops();
      this.initialized = true;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  _ready() { return Boolean(this.ctx && !this.settings.muted && this.ctx.state === 'running'); }
  _applyGains() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.buses.master.gain.setTargetAtTime(this.settings.muted ? 0 : this.settings.master, t, 0.04);
    this.buses.sfx.gain.setTargetAtTime(this.settings.sfx, t, 0.04);
    this.buses.ambience.gain.setTargetAtTime(this.settings.ambience, t, 0.08);
    this.buses.music.gain.setTargetAtTime(this.settings.music, t, 0.12);
  }
  setVolume(ch, val) { if (!(ch in this.settings)) return; this.settings[ch] = Math.max(0, Math.min(1, val)); this._applyGains(); this._saveSettings(); }
  toggleMute() { this.settings.muted = !this.settings.muted; this._applyGains(); this._saveSettings(); return this.settings.muted; }

  updateListener(camera) {
    if (!this.ctx || !camera) return;
    const l = this.ctx.listener, p = camera.position, m = camera.matrixWorld.elements;
    if (l.positionX) {
      const t = this.ctx.currentTime;
      l.positionX.setValueAtTime(p.x, t); l.positionY.setValueAtTime(p.y, t); l.positionZ.setValueAtTime(p.z, t);
      l.forwardX.setValueAtTime(-m[8], t); l.forwardY.setValueAtTime(-m[9], t); l.forwardZ.setValueAtTime(-m[10], t);
      l.upX.setValueAtTime(m[4], t); l.upY.setValueAtTime(m[5], t); l.upZ.setValueAtTime(m[6], t);
    }
  }

  _dest(worldPos = null) {
    if (!worldPos) return this.buses.sfx;
    const pan = this.ctx.createPanner(); pan.panningModel = 'HRTF'; pan.distanceModel = 'inverse';
    pan.refDistance = 3.5; pan.maxDistance = 52; pan.rolloffFactor = 1.25;
    pan.positionX.setValueAtTime(worldPos.x, this.ctx.currentTime);
    pan.positionY.setValueAtTime(worldPos.y, this.ctx.currentTime);
    pan.positionZ.setValueAtTime(worldPos.z, this.ctx.currentTime);
    pan.connect(this.buses.sfx); return pan;
  }

  _tone(f0, f1, dur, type = 'sine', vol = 0.11, delay = 0, wp = null, bus = null) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(Math.max(20, f0), now);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
    g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(vol, now + 0.009); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g); g.connect(bus || this._dest(wp)); o.start(now); o.stop(now + dur + 0.03);
  }
  _noise(dur, freq, vol = 0.1, type = 'bandpass', wp = null) {
    if (!this._ready() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime, src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    src.buffer = this.noiseBuffer; f.type = type; f.frequency.setValueAtTime(freq, now); f.Q.value = 1.1;
    g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(vol, now + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(f); f.connect(g); g.connect(this._dest(wp)); src.start(now); src.stop(now + dur + 0.03);
  }

  playFootstep(surface = 'grass', wp = null) {
    const j = (Math.random() - 0.5) * 80;
    if (surface === 'water') { this._noise(0.14, 950 + j, 0.075, 'bandpass', wp); this._tone(260, 140, 0.09, 'sine', 0.035, 0, wp); }
    else if (surface === 'sand') this._noise(0.085, 1600 + j, 0.048, 'highpass', wp);
    else if (surface === 'snow') this._noise(0.09, 2200 + j, 0.055, 'bandpass', wp);
    else if (surface === 'rock' || surface === 'volcanic') this._tone(340 + j * 0.4, 150, 0.05, 'triangle', 0.055, 0, wp);
    else this._noise(0.065, 340 + j, 0.04, 'lowpass', wp);
  }
  playWoodChop(wp = null) { this._tone(185, 76, 0.09, 'square', 0.06, 0, wp); this._tone(135, 65, 0.12, 'triangle', 0.1, 0, wp); this._noise(0.08, 860, 0.085, 'bandpass', wp); }
  playOreHit(wp = null) { this._tone(940 + Math.random()*200, 460, 0.12, 'triangle', 0.08, 0, wp); this._tone(1520, 740, 0.08, 'sine', 0.055, 0, wp); }
  playWeaponSwing(wp = null, spear = false) { this._noise(spear ? 0.12 : 0.16, spear ? 2100 : 1450, spear ? 0.07 : 0.11, 'bandpass', wp); this._tone(spear ? 520 : 300, spear ? 220 : 150, 0.10, 'triangle', 0.045, 0, wp); }
  playPalCry(el = 'Neutral', tier = 1, wp = null) {
    const f = (el === 'Fire' || el === 'Dragon' ? 240 : (el === 'Electric' || el === 'Water' ? 460 : 340)) * Math.max(0.55, 1.25 - tier * 0.11);
    this._tone(f, f * 1.38, 0.14, tier >= 4 ? 'sawtooth' : 'triangle', 0.09, 0, wp);
  }
  playElementalAttack(el = 'Neutral', wp = null) {
    if (el === 'Fire') { this._noise(0.26, 640, 0.13, 'lowpass', wp); this._tone(360, 110, 0.25, 'sawtooth', 0.09, 0, wp); }
    else if (el === 'Electric') { this._tone(1400, 280, 0.16, 'sawtooth', 0.09, 0, wp); }
    else if (el === 'Ground') { this._tone(120, 36, 0.34, 'triangle', 0.16, 0, wp); }
    else this._tone(420, 190, 0.18, 'triangle', 0.09, 0, wp);
  }
  playGunshot(wp = null) { this._noise(0.28, 1900, 0.22, 'lowpass', wp); this._tone(210, 44, 0.18, 'sawtooth', 0.13, 0, wp); }
  playReload() { this._tone(740, 520, 0.06, 'square', 0.05); this._tone(960, 1340, 0.09, 'triangle', 0.07, 0.14); }
  playSphereThrow(wp = null) { this._tone(340, 720, 0.15, 'sine', 0.09, 0, wp); }
  playSphereBounce(i = 0, wp = null) { this._tone(330 + i * 95, 420 + i * 95, 0.12, 'sine', 0.11, 0, wp); }
  playCaptureSuccess(wp = null) { [523, 659, 784, 1046].forEach((n, i) => this._tone(n, n, 0.24, 'triangle', 0.1, i * 0.085, wp)); }
  playCaptureFail(wp = null) { this._tone(310, 120, 0.24, 'sawtooth', 0.09, 0, wp); }
  playDodgeRoll() { this._noise(0.18, 920, 0.09, 'lowpass'); this._tone(240, 115, 0.16, 'triangle', 0.065); }
  playJump() { this._tone(175, 360, 0.14, 'triangle', 0.08); }
  playLevelUp() { [440, 554, 659, 880, 1108].forEach((f, i) => this._tone(f, f, 0.24, 'triangle', 0.1, i * 0.07)); }
  playError() { this._tone(190, 135, 0.11, 'square', 0.05); }

  _startAmbienceLoops() {
    const stem = (type, freq, Q = 1) => {
      const s = this.ctx.createBufferSource(); s.buffer = this.longNoiseBuffer; s.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = Q;
      const g = this.ctx.createGain(); g.gain.value = 0.0001;
      s.connect(f); f.connect(g); g.connect(this.buses.ambience); s.start(); return { s, f, g };
    };
    this._ambienceStems = { wind: stem('bandpass', 420, 1.4), waves: stem('lowpass', 520, 0.7), rumble: stem('lowpass', 115, 1.2), rain: stem('highpass', 1800, 0.6) };
    const lfo = this.ctx.createOscillator(), depth = this.ctx.createGain();
    lfo.frequency.value = 0.16; depth.gain.value = 240; lfo.connect(depth); depth.connect(this._ambienceStems.waves.f.frequency); lfo.start();
  }

  setEnvironment(biome, weather = 'clear') {
    this.biome = biome; this.weather = weather;
    if (!this._ambienceStems) return; const t = this.ctx.currentTime;
    this._ambienceStems.wind.g.gain.setTargetAtTime(weather === 'sandstorm' || weather === 'blizzard' ? 0.34 : 0.12, t, 0.8);
    this._ambienceStems.waves.g.gain.setTargetAtTime(biome === 'ruins' ? 0.28 : 0, t, 0.9);
    this._ambienceStems.rumble.g.gain.setTargetAtTime(biome === 'volcanic' ? 0.38 : 0, t, 0.9);
    this._ambienceStems.rain.g.gain.setTargetAtTime(weather === 'rain' || weather === 'thunderstorm' ? 0.28 : 0, t, 0.6);
  }
  setMusicState(s = 'explore') { this.musicState = s; }

  update(dt, camera) {
    if (!this.initialized) return; this.updateListener(camera); if (!this._ready()) return;
    if (this.biome === 'meadow' && this.weather === 'clear') {
      this._birdTimer -= dt;
      if (this._birdTimer <= 0) { this._birdTimer = 3.5 + Math.random() * 4.5; const f = 1850 + Math.random() * 700; this._tone(f, f * 1.28, 0.08, 'sine', 0.035, 0, null, this.buses.ambience); }
    }
    this._musicTimer -= dt;
    if (this._musicTimer <= 0) {
      this._musicTimer = this.musicState === 'boss' ? 0.24 : (this.musicState === 'combat' ? 0.34 : 0.9);
      const s = this._musicStep++, sc = this.musicState === 'explore' ? [261.6, 293.7, 329.6, 392, 440, 523.3] : [220, 246.9, 261.6, 329.6, 349.2, 440];
      if (this.musicState === 'explore' && s % 2 === 0) this._tone(sc[(s / 2) % sc.length] * 0.5, sc[(s / 2) % sc.length] * 0.5, 1.7, 'sine', 0.055, 0, null, this.buses.music);
      else if (this.musicState === 'boss') { this._tone(sc[(s * 2) % sc.length], sc[(s * 2) % sc.length], 0.2, 'sawtooth', 0.04, 0, null, this.buses.music); if (s % 2 === 0) this._tone(82, 34, 0.18, 'triangle', 0.12, 0, null, this.buses.music); }
      else if (this.musicState === 'combat') this._tone(sc[s % 4] * 0.5, sc[s % 4] * 0.48, 0.28, 'triangle', 0.075, 0, null, this.buses.music);
    }
  }

  createAudioSettingsUI(container) {
    const box = document.createElement('div');
    box.style.cssText = 'width:100%;padding:12px;border-radius:12px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);display:flex;flex-direction:column;gap:7px;font-size:12px';
    const row = (k, lbl) => `<label style="display:flex;justify-content:space-between;align-items:center"><span>${lbl}</span><input data-ch="${k}" type="range" min="0" max="1" step="0.05" value="${this.settings[k]}" style="width:140px"></label>`;
    box.innerHTML = `<div style="display:flex;justify-content:space-between;font-weight:800"><span>Audio Mix</span><button id="am-btn" style="padding:3px 10px;border-radius:999px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.1);color:#fff;font-size:11px;cursor:pointer">${this.settings.muted ? 'Muted' : 'Sound ON'}</button></div>${row('master','Master')}${row('music','Music')}${row('sfx','Spatial SFX')}${row('ambience','Ambience')}`;
    box.querySelectorAll('input[data-ch]').forEach((i) => { i.oninput = (e) => this.setVolume(i.dataset.ch, Number(e.target.value)); });
    box.querySelector('#am-btn').onclick = (e) => { e.target.textContent = this.toggleMute() ? 'Muted' : 'Sound ON'; };
    container.appendChild(box); return box;
  }
}
