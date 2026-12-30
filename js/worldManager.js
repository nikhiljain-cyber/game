const INDEX_PFX = 'palcraft_worlds_index_v1_', DATA_PFX = 'palcraft_worlds_data_v1_';

function hashSeed(input) {
  if (typeof input === 'number' && Number.isFinite(input)) return (input >>> 0) || 1;
  const s = String(input || '').trim(); if (!s) return Math.floor(100000 + Math.random() * 900000000);
  if (/^-?\d+$/.test(s)) return (parseInt(s, 10) >>> 0) || 1;
  let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0;
}

function genThumb(seed) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), s = (seed % 10000) * 0.01;
  for (let py = 0; py < 64; py += 2) for (let px = 0; px < 64; px += 2) {
    const h = (1 - Math.hypot(px - 32, py - 32) / 34) + Math.sin(px * 0.14 + s) * Math.cos(py * 0.14 - s) * 0.25;
    x.fillStyle = h < 0.05 ? '#1ca3d4' : (h < 0.18 ? '#eed79f' : '#4fb348'); x.fillRect(px, py, 2, 2);
  }
  return c.toDataURL();
}

export function createFreshWorldPayload(worldId, meta) {
  return {
    version: 3, worldId, worldName: meta.worldName, seed: meta.seed, difficulty: meta.difficulty,
    createdAt: meta.createdAt, lastPlayedAt: meta.lastPlayedAt, playtimeSec: 0,
    world: { worldSeed: meta.seed, dayCount: 1, timeOfDay: 0.36, weather: 'clear' },
    player: { pos: { x: 0, y: 14, z: 6 }, yaw: Math.PI, hp: 100, maxHp: 100, stamina: 100, maxStamina: 100, xp: 0, level: 1, xpNext: 100, activeSlot: 0, hasGlider: true, hasMusket: true, magAmmo: 4, reserveAmmo: 16, party: [{ typeId: 13, level: 3, hp: 98, maxHp: 98, stage: 1, stars: 1, san: 95 }] },
    baseStorage: { wood: 8, stone: 6, fiber: 4, cloth: 0, ore: 2, ingot: 2, paldium: 4, berry: 4, wheat: 0, meal: 1, sphere: 6, mega: 1, ammo: 8 },
    structures: [], defeatedBosses: [], paldex: {}, keyItems: ['paldex'],
    map: { unlockedWaystones: ['ws_meadow'], customPins: [], revealedCells: [] },
    story: { completedMilestones: [], unlockedTablets: [], capturedElements: [], endingChoice: null, techPoints: 0 },
    achievements: null
  };
}

export class WorldManager {
  constructor(saveSystem, { onPlayWorld, onNotify } = {}) {
    this.saveSystem = saveSystem; this.onPlayWorld = onPlayWorld || (() => {}); this.onNotify = onNotify || (() => {});
    this.activeWorldId = null; this._saveLock = Promise.resolve(); this._isSaving = false;
    this._buildUI();
  }
  _acc() { return this.saveSystem?.session?.accountId || 'guest_local'; }
  loadIndex() { try { const r = localStorage.getItem(`${INDEX_PFX}${this._acc()}`); return r ? JSON.parse(r) : []; } catch { return []; } }
  _saveIndex(list) { try { localStorage.setItem(`${INDEX_PFX}${this._acc()}`, JSON.stringify(list)); } catch {} }
  _wKey(id) { return `${DATA_PFX}${this._acc()}_worlds/${id}/save`; }

  async createWorld({ name = 'Astral Archipelago', seedInput = '', difficulty = 'Survival' } = {}) {
    await this._saveLock; const id = `w_${Date.now().toString(36)}`, now = Date.now(), seed = hashSeed(seedInput);
    const safeName = typeof name === 'string' ? name.trim() : '';
    const meta = { worldId: id, worldName: safeName || 'Astral Archipelago', seed, difficulty, createdAt: now, lastPlayedAt: now, playtimeSec: 0, playerLevel: 1, partyCount: 0, thumbDataUrl: genThumb(seed) };
    const idx = this.loadIndex(); idx.unshift(meta); this._saveIndex(idx);
    try { localStorage.setItem(this._wKey(id), JSON.stringify(createFreshWorldPayload(id, meta))); } catch {}
    this.renderList(); return meta;
  }

  async playWorld(id) {
    await this._saveLock; const idx = this.loadIndex(), meta = idx.find((w) => w.worldId === id); if (!meta) return;
    let payload = null; try { const r = localStorage.getItem(this._wKey(id)); if (r) payload = JSON.parse(r); } catch {}
    if (!payload) payload = createFreshWorldPayload(id, meta);
    meta.lastPlayedAt = Date.now(); this._saveIndex(idx);
    this.activeWorldId = id; this.hide(); this.onPlayWorld(payload, meta);
  }

  saveActiveWorld(payload) {
    const id = this.activeWorldId;
    if (!id || !payload || typeof payload !== 'object') return false;
    this._isSaving = true;
    try {
      const idx = this.loadIndex(), meta = idx.find((w) => w.worldId === id);
      const saved = { ...payload, version: 3, worldId: id, lastPlayedAt: Date.now() };
      localStorage.setItem(this._wKey(id), JSON.stringify(saved));
      if (meta) {
        meta.lastPlayedAt = saved.lastPlayedAt;
        meta.playtimeSec = Math.max(meta.playtimeSec || 0, saved.playtimeSec || 0);
        meta.playerLevel = saved.player?.level || meta.playerLevel || 1;
        meta.partyCount = saved.player?.party?.length || 0;
        this._saveIndex(idx);
      }
      return true;
    } catch (error) {
      this.onNotify(`World save failed: ${error.message || 'storage unavailable'}`, 'error');
      return false;
    } finally {
      this._isSaving = false;
    }
  }

  async deleteWorld(id) {
    if (this._isSaving || this.activeWorldId === id) { this.onNotify('Cannot delete active world!', 'warn'); return; }
    this._saveIndex(this.loadIndex().filter((w) => w.worldId !== id));
    try { localStorage.removeItem(this._wKey(id)); } catch {} this.renderList();
  }

  _buildUI() {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;z-index:48;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle,rgba(12,22,38,0.68),rgba(6,10,18,0.94));backdrop-filter:blur(12px);padding:20px;font-family:system-ui;color:#f4f7fb';
    el.innerHTML = `<div style="width:min(740px,95vw);max-height:86vh;display:flex;flex-direction:column;border-radius:22px;background:rgba(13,19,29,0.94);border:1px solid #fff3;overflow:hidden"><div style="padding:18px 22px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #fff1"><h1 style="font-size:26px;font-weight:900">Pal<span style="color:#38bdf8">Craft</span> Worlds</h1><button id="mw-new" style="padding:10px 18px;border:none;border-radius:999px;font-weight:900;background:linear-gradient(135deg,#34d399,#38bdf8);color:#05201a;cursor:pointer">+ New World</button></div><div id="mw-list" style="padding:16px 22px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;flex:1"></div></div><div id="mw-create-dialog" role="dialog" aria-modal="true" aria-labelledby="mw-create-title" style="position:absolute;inset:0;display:none;align-items:center;justify-content:center;padding:20px;background:rgba(4,8,14,.74)"><form id="mw-create-form" style="width:min(440px,100%);padding:24px;border:1px solid #ffffff2b;border-radius:18px;background:#111a27;box-shadow:0 24px 80px #0009;display:flex;flex-direction:column;gap:15px"><h2 id="mw-create-title" style="margin:0;font-size:23px">Create a world</h2><label style="display:flex;flex-direction:column;gap:7px;color:#cbd5e1;font-size:13px">World name<input id="mw-world-name" name="name" type="text" value="Astral Archipelago" maxlength="48" required style="box-sizing:border-box;width:100%;padding:11px 12px;border:1px solid #ffffff30;border-radius:9px;background:#0b111b;color:#f8fafc;font:inherit"></label><label style="display:flex;flex-direction:column;gap:7px;color:#cbd5e1;font-size:13px">Seed <span style="font-size:12px;color:#94a3b8">Leave blank for a random seed.</span><input id="mw-world-seed" name="seed" type="text" maxlength="32" autocomplete="off" style="box-sizing:border-box;width:100%;padding:11px 12px;border:1px solid #ffffff30;border-radius:9px;background:#0b111b;color:#f8fafc;font:inherit"></label><div style="display:flex;justify-content:flex-end;gap:9px;margin-top:4px"><button id="mw-create-cancel" type="button" style="padding:10px 14px;border:1px solid #ffffff33;border-radius:9px;background:transparent;color:#cbd5e1;cursor:pointer">Cancel</button><button type="submit" style="padding:10px 16px;border:0;border-radius:9px;background:linear-gradient(135deg,#34d399,#38bdf8);color:#05201a;font-weight:800;cursor:pointer">Create &amp; Play</button></div></form></div>`;
    document.body.appendChild(el); this.screenEl = el;
    const dialog = el.querySelector('#mw-create-dialog'), nameInput = el.querySelector('#mw-world-name');
    el.querySelector('#mw-new').onclick = () => { dialog.style.display = 'flex'; nameInput.focus(); nameInput.select(); };
    el.querySelector('#mw-create-cancel').onclick = () => { dialog.style.display = 'none'; };
    el.querySelector('#mw-create-form').onsubmit = async (event) => {
      event.preventDefault();
      const name = nameInput.value.trim() || 'Astral Archipelago';
      const seed = el.querySelector('#mw-world-seed').value.trim();
      const createButton = el.querySelector('#mw-create-form button[type="submit"]');
      createButton.disabled = true;
      try { const meta = await this.createWorld({ name, seedInput: seed }); this.playWorld(meta.worldId); }
      finally { createButton.disabled = false; }
    };
    dialog.addEventListener('keydown', (event) => { if (event.key === 'Escape') dialog.style.display = 'none'; });
  }

  renderList() {
    const l = this.screenEl.querySelector('#mw-list'), ws = this.loadIndex();
    if (!ws.length) { l.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:28px">No worlds yet. Click <b>+ New World</b> to start!</div>'; return; }
    l.innerHTML = '';
    for (const w of ws) {
      const c = document.createElement('div'); c.style.cssText = 'display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:12px;background:#fff1';
      const img = document.createElement('img'); img.width = 48; img.height = 48; img.style.cssText = 'border-radius:8px;object-fit:cover';
      if (typeof w.thumbDataUrl === 'string' && /^data:image\/png;base64,/.test(w.thumbDataUrl)) img.src = w.thumbDataUrl;
      const details = document.createElement('div'); details.style.flex = '1';
      const title = document.createElement('b'); title.textContent = String(w.worldName || 'Untitled World');
      const difficulty = document.createElement('small'); difficulty.style.color = '#fde68a'; difficulty.textContent = ` [${String(w.difficulty || 'Survival')}]`;
      const meta = document.createElement('div'); meta.style.cssText = 'font-size:11px;color:#94a3b8';
      meta.textContent = `Seed: ${String(w.seed ?? '—')} · Lv.${Number(w.playerLevel) || 1}`;
      details.append(title, difficulty, meta);
      const play = document.createElement('button'); play.textContent = 'Play';
      play.style.cssText = 'padding:7px 14px;border:none;border-radius:8px;background:#34d399;color:#05201a;font-weight:900;cursor:pointer';
      play.onclick = () => this.playWorld(w.worldId);
      const remove = document.createElement('button'); remove.textContent = 'Del';
      remove.style.cssText = 'padding:7px 10px;border-radius:8px;border:1px solid #f8717188;background:none;color:#fecaca;cursor:pointer';
      remove.onclick = () => {
        if (remove.dataset.confirming === 'true') { this.deleteWorld(w.worldId); return; }
        remove.dataset.confirming = 'true'; remove.textContent = 'Sure?'; remove.setAttribute('aria-label', `Confirm delete ${String(w.worldName || 'Untitled World')}`);
        setTimeout(() => { if (remove.isConnected && remove.dataset.confirming === 'true') { remove.dataset.confirming = 'false'; remove.textContent = 'Del'; remove.setAttribute('aria-label', `Delete ${String(w.worldName || 'Untitled World')}`); } }, 3000);
      };
      remove.setAttribute('aria-label', `Delete ${String(w.worldName || 'Untitled World')}`);
      c.append(img, details, play, remove);
      l.appendChild(c);
    }
  }
  show() { this.screenEl.style.display = 'flex'; this.renderList(); }
  hide() { this.screenEl.style.display = 'none'; }
}
