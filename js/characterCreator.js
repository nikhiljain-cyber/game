import * as THREE from 'three';
import { PlayerModel } from './playerModel.js';

const CHAR_SAVE_KEY = 'palcraft_character_v1';
const BUILD_WIDTH = { slender: 0.9, athletic: 1.0, broad: 1.14 };

export const PREMADE_HEROES = [
  { id: 'straw_captain', name: 'Straw Hat Captain', title: 'Free-Seas Adventurer', perkLabel: '+8% Sprint Speed', perk: { sprintMult: 1.08 }, bodyScale: 1.0, build: 'athletic', modelPath: '/models/luffy.glb', skin: '#efc5a0', eyeColor: '#171717', hairColor: '#191719', outfitTier: 0, primaryColor: '#c43d32', secondaryColor: '#e4b83f', accessory: 'scarf' },
  { id: 'red_haired', name: 'Red-Haired Swordsman', title: 'The Quiet Storm', perkLabel: '+10% Sprint Speed', perk: { sprintMult: 1.1 }, bodyScale: 1.0, build: 'athletic', modelPath: '/models/shanks.glb', skin: '#efc5a0', eyeColor: '#5b211d', hairColor: '#a84338', outfitTier: 0, primaryColor: '#172b43', secondaryColor: '#a44232', accessory: 'cloak' },
  { id: 'ranger',     name: 'Ranger',     title: 'Sylvan Scout',    perkLabel: '+8% Sprint Speed',  perk: { sprintMult: 1.08 }, bodyScale: 1.0,  build: 'athletic', modelPath: '/models/luffy.glb', skin: '#f1c29b', eyeColor: '#10b981', hairColor: '#191719', outfitTier: 1, primaryColor: '#15803d', secondaryColor: '#d97706', accessory: 'cloak' },
  { id: 'blacksmith', name: 'Blacksmith', title: 'Forge Warden',    perkLabel: '+15% Mining Yield', perk: { miningMult: 1.15 }, bodyScale: 1.08, build: 'broad',    modelPath: '/models/luffy.glb', skin: '#d6a078', eyeColor: '#f59e0b', hairColor: '#27272a', outfitTier: 2, primaryColor: '#991b1b', secondaryColor: '#f59e0b', accessory: 'pauldrons' },
  { id: 'arcanist',   name: 'Arcanist',   title: 'Astral Scholar',  perkLabel: '+10% Capture Rate', perk: { captureBonus: 0.1 }, bodyScale: 0.96, build: 'slender', modelPath: '/models/luffy.glb', skin: '#fde2cf', eyeColor: '#a855f7', hairColor: '#312e81', outfitTier: 3, primaryColor: '#4338ca', secondaryColor: '#fde047', accessory: 'cloak' },
  { id: 'nomad',      name: 'Nomad',      title: 'Dune Wanderer',   perkLabel: '+12% Stamina Regen', perk: { stamMult: 1.12 }, bodyScale: 1.02, build: 'athletic', modelPath: '/models/luffy.glb', skin: '#c68652', eyeColor: '#0284c7', hairColor: '#18181b', outfitTier: 1, primaryColor: '#ca8a04', secondaryColor: '#0f766e', accessory: 'goggles' },
  { id: 'explorer',   name: 'Explorer',   title: 'Horizon Pioneer', perkLabel: '+10% XP Gain',      perk: { xpMult: 1.1 }, bodyScale: 1.0,  build: 'athletic', modelPath: '/models/luffy.glb', skin: '#f4c7a1', eyeColor: '#0f172a', hairColor: '#191719', outfitTier: 0, primaryColor: '#0ea5e9', secondaryColor: '#34d399', accessory: 'scarf' }
];

export function loadSavedCharacter() {
  const defaultHero = PREMADE_HEROES[0];
  try {
    const raw = localStorage.getItem(CHAR_SAVE_KEY);
    if (raw) {
      const saved = JSON.parse(raw), preset = PREMADE_HEROES.find((hero) => hero.id === saved.id) || defaultHero;
      const modelPath = saved.modelPath === '/models/player.glb' ? '/models/luffy.glb' : (saved.modelPath || preset.modelPath);
      return { ...preset, ...saved, modelPath };
    }
  } catch {}
  return { ...defaultHero };
}

export function applyCharacterToPlayerModel(model, cfg) {
  if (!model || !cfg) return;
  if (cfg.modelPath) model.setModelPath?.(cfg.modelPath);
  const h = Math.max(0.86, Math.min(1.16, cfg.bodyScale || 1)), w = BUILD_WIDTH[cfg.build] || 1;
  model.root.scale.set(h * w, h, h * (0.94 + w * 0.06));
  model.setArmorTier(cfg.outfitTier ?? 0);
  if (cfg.skin) model.mats.skin.color.set(cfg.skin);
  if (cfg.hairColor) model.mats.hair.color.set(cfg.hairColor);
  if (cfg.primaryColor) model.mats.fabric.color.set(cfg.primaryColor);
  if (cfg.secondaryColor) model.mats.accent.color.set(cfg.secondaryColor);
  model.scarfChain?.forEach((s) => { s.visible = cfg.accessory === 'scarf' || cfg.accessory === 'cloak'; s.scale.set(cfg.accessory === 'cloak' ? 2.4 : 1, 1, 1); });
  model.root.userData.heroConfig = { ...cfg };
  model._applyExternalCharacter?.(cfg);
}

export class CharacterCreatorUI {
  constructor({ onConfirm }) {
    this.onConfirm = onConfirm; this.config = loadSavedCharacter();
    this.isOpen = false; this.rotY = 0.25; this.camDist = 3.5; this.dragging = false; this.lastX = 0; this.raf = 0;
    this._buildDOM(); this._initTurntable();
  }

  _buildDOM() {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;z-index:52;display:none;background:radial-gradient(circle at 35% 50%,rgba(16,28,44,0.72),rgba(6,10,18,0.94));color:#f4f7fb;font-family:system-ui';
    el.innerHTML = `<div style="display:flex;width:100%;height:100%"><div style="flex:1;position:relative"><canvas id="cc-c" style="width:100%;height:100%;display:block;cursor:grab"></canvas></div>
      <div style="width:360px;padding:22px;display:flex;flex-direction:column;gap:12px;background:rgba(12,18,28,0.9);border-left:1px solid rgba(255,255,255,0.14);overflow-y:auto">
        <div style="font-size:20px;font-weight:900">Create Hero</div>
        <div id="cc-list" style="display:flex;flex-direction:column;gap:6px"></div>
        <label style="display:flex;justify-content:space-between;font-size:12px">Primary <input id="cc-p" type="color"></label>
        <label style="display:flex;justify-content:space-between;font-size:12px">Accent <input id="cc-s" type="color"></label>
        <label style="display:flex;justify-content:space-between;font-size:12px">Outfit <select id="cc-o"><option value="0">Cloth</option><option value="1">Leather</option><option value="2">Steel</option><option value="3">Paladin</option></select></label>
        <label style="display:flex;justify-content:space-between;font-size:12px">Accessory <select id="cc-a"><option value="scarf">Scarf</option><option value="cloak">Cloak</option><option value="pauldrons">Pauldrons</option></select></label>
        <button id="cc-go" style="margin-top:auto;padding:12px;border:none;border-radius:999px;font-weight:900;background:linear-gradient(135deg,#34d399,#38bdf8);color:#05201a;cursor:pointer">CONFIRM HERO</button>
      </div></div>`;
    document.body.appendChild(el); this.el = el; this.canvas = el.querySelector('#cc-c');
    const list = el.querySelector('#cc-list');
    PREMADE_HEROES.forEach((h) => {
      const b = document.createElement('button');
      b.style.cssText = 'padding:9px;border-radius:9px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:#fff;display:flex;justify-content:space-between;cursor:pointer;font-size:12px';
      b.innerHTML = `<b>${h.name}</b><span style="color:#6ee7b7">${h.perkLabel}</span>`;
      b.onclick = () => { this.config = { ...h }; applyCharacterToPlayerModel(this.preview, this.config); };
      list.appendChild(b);
    });
    el.querySelector('#cc-p').oninput = (e) => { this.config.primaryColor = e.target.value; applyCharacterToPlayerModel(this.preview, this.config); };
    el.querySelector('#cc-s').oninput = (e) => { this.config.secondaryColor = e.target.value; applyCharacterToPlayerModel(this.preview, this.config); };
    el.querySelector('#cc-o').onchange = (e) => { this.config.outfitTier = Number(e.target.value); applyCharacterToPlayerModel(this.preview, this.config); };
    el.querySelector('#cc-a').onchange = (e) => { this.config.accessory = e.target.value; applyCharacterToPlayerModel(this.preview, this.config); };
    el.querySelector('#cc-go').onclick = () => { try { localStorage.setItem(CHAR_SAVE_KEY, JSON.stringify(this.config)); } catch {} this.close(); this.onConfirm?.({ ...this.config }); };
    this.canvas.onmousedown = (e) => { this.dragging = true; this.lastX = e.clientX; };
    window.addEventListener('mouseup', () => { this.dragging = false; });
    window.addEventListener('mousemove', (e) => { if (this.isOpen && this.dragging) { this.rotY += (e.clientX - this.lastX) * 0.01; this.lastX = e.clientX; } });
  }

  _initTurntable() {
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 30);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true });
    this.scene.add(new THREE.HemisphereLight(0xdbeafe, 0x334155, 1.1));
    const key = new THREE.DirectionalLight(0xfff4dd, 1.6); key.position.set(3, 5, 4); this.scene.add(key);
    this.preview = new PlayerModel({ modelPath: null }); this.scene.add(this.preview.root);
  }

  open() {
    this.isOpen = true; this.el.style.display = 'block';
    applyCharacterToPlayerModel(this.preview, this.config);
    let last = performance.now();
    const tick = (now) => {
      if (!this.isOpen) return; this.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const r = this.canvas.getBoundingClientRect();
      if (r.width > 0) { this.camera.aspect = r.width / r.height; this.camera.updateProjectionMatrix(); this.renderer.setSize(r.width, r.height, false); }
      if (!this.dragging) this.rotY += dt * 0.35;
      this.preview.root.rotation.y = this.rotY; this.preview.update(dt, { state: 'idle' });
      this.camera.position.set(0, 1.32, this.camDist); this.camera.lookAt(0, 1.05, 0);
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(tick);
  }
  close() { this.isOpen = false; cancelAnimationFrame(this.raf); this.el.style.display = 'none'; }
}
