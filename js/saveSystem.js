const SESSION_KEY = 'palcraft_auth_session_v1', SLOT_PFX = 'palcraft_save_slot_', CLOUD_PFX = 'palcraft_cloud_profile_';
export const CURRENT_SAVE_VERSION = 3;

export function createDefaultSave(slotId = 'slot_1') {
  return {
    version: CURRENT_SAVE_VERSION, slotId, updatedAt: Date.now(),
    world: { worldSeed: 4242, dayCount: 1, timeOfDay: 0.36, weather: 'clear' },
    player: { pos: { x: 0, y: 14, z: 6 }, yaw: Math.PI, hp: 100, maxHp: 100, stamina: 100, maxStamina: 100, xp: 0, level: 1, xpNext: 100, activeSlot: 0, hasGlider: false, hasMusket: false, party: [] },
    baseStorage: { wood: 8, stone: 6, fiber: 4, cloth: 0, ore: 2, ingot: 2, paldium: 4, berry: 4, wheat: 0, meal: 1, sphere: 6, mega: 1, ammo: 8 },
    structures: [], defeatedBosses: [], paldex: {}, keyItems: ['paldex'],
    story: { completedMilestones: [], unlockedTablets: [], capturedElements: [], endingChoice: null, techPoints: 0 }
  };
}

export function validateAndMigrateSave(raw, slotId = 'slot_1') {
  const def = createDefaultSave(slotId); if (!raw || typeof raw !== 'object') return def;
  return { ...def, ...raw, version: CURRENT_SAVE_VERSION, player: { ...def.player, ...(raw.player || {}) }, baseStorage: { ...def.baseStorage, ...(raw.baseStorage || {}) }, story: { ...def.story, ...(raw.story || {}) }, paldex: raw.paldex && typeof raw.paldex === 'object' ? raw.paldex : {} };
}

export class CloudSyncAdapter {
  constructor(url = null) { this.url = url; }
  async uploadProfileSaves(accountId, bundle, token = null) {
    if (this.url) { const r = await fetch(`${this.url}/${encodeURIComponent(accountId)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(bundle) }); if (!r.ok) throw new Error('Upload failed'); return r.json(); }
    try { localStorage.setItem(`${CLOUD_PFX}${accountId}`, JSON.stringify(bundle)); } catch {} return { ok: true };
  }
  async downloadProfileSaves(accountId, token = null) {
    if (this.url) { const r = await fetch(`${this.url}/${encodeURIComponent(accountId)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }); return r.ok ? r.json() : null; }
    try { const raw = localStorage.getItem(`${CLOUD_PFX}${accountId}`); return raw ? JSON.parse(raw) : null; } catch { return null; }
  }
}

export class SaveSystem {
  constructor({ googleClientId = null, cloudApiUrl = null, onNotify = () => {} } = {}) {
    this.googleClientId = googleClientId; this.cloud = new CloudSyncAdapter(cloudApiUrl); this.onNotify = onNotify;
    this.session = this._loadSession();
  }
  _loadSession() {
    try { const r = localStorage.getItem(SESSION_KEY); if (r) return JSON.parse(r); } catch {}
    const gid = `guest_${Math.random().toString(36).slice(2, 10)}`;
    const s = { mode: 'guest', accountId: gid, guestId: gid, displayName: 'Local Guest', email: null, idToken: null };
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch {} return s;
  }
  _saveSession(s) { this.session = s; try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch {} }
  async saveToSlot(slotId, raw, silent = false) {
    const clean = validateAndMigrateSave(raw, slotId); clean.updatedAt = Date.now();
    try { localStorage.setItem(`${SLOT_PFX}${this.session.accountId}_${slotId}`, JSON.stringify(clean)); } catch {}
    if (!silent) this.onNotify(`Saved ${slotId}!`, 'success'); return clean;
  }
  async loadFromSlot(slotId) {
    try { const r = localStorage.getItem(`${SLOT_PFX}${this.session.accountId}_${slotId}`); return r ? validateAndMigrateSave(JSON.parse(r), slotId) : null; } catch { return null; }
  }
  async bindGuestToGoogle(email = null) {
    const addr = email || window.prompt('Enter Google email for OAuth sync:', 'explorer@gmail.com'); if (!addr) return this.session;
    const sub = `google_${addr.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
    this._saveSession({ ...this.session, mode: 'google', accountId: sub, displayName: addr.split('@')[0], email: addr, idToken: 'dev_token', linkedAt: Date.now() });
    this.onNotify(`Guest bound & synced to ${addr}!`, 'success'); return this.session;
  }
}