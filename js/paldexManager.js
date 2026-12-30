export const PALDEX_KEY_ITEM = {
  id: 'paldex', name: 'Astral Paldex', category: 'key_item',
  desc: 'Digital encyclopedia recording every Pal encountered, captured, and evolved.', shortcut: 'P'
};

export function queryPaldex(registry = [], worldPaldex = {}, filters = {}, canEvolveFn = null) {
  const { search = '', element = 'All', biome = 'All', work = 'All', status = 'All', stage = 'All', sortBy = 'id_asc' } = filters;
  const q = String(search).trim().toLowerCase(), qNum = /^\d+$/.test(q) ? parseInt(q, 10) : null;
  const out = [];
  for (const pal of registry) {
    const numId = typeof pal.id === 'number' ? pal.id : pal.dexNumber;
    const rec = worldPaldex[numId] || { status: 'undiscovered', captureCount: 0, highestLevel: 0, unlockedStages: [] };
    if (q && !pal.name.toLowerCase().includes(q) && !(qNum !== null && numId === qNum) && !String(numId).padStart(3, '0').includes(q)) continue;
    if (element !== 'All' && pal.element !== element && pal.secondaryElement !== element) continue;
    if (biome !== 'All' && !(pal.biomeSpawns || []).includes(biome)) continue;
    if (work !== 'All' && !(pal.workSuitability?.[work] > 0)) continue;
    if (status === 'Captured' && rec.status !== 'captured') continue;
    if (status === 'Seen Only' && rec.status !== 'seen') continue;
    if (status === 'Undiscovered' && rec.status !== 'undiscovered') continue;
    if (status === 'Alpha / Boss' && !pal.isAlphaBoss) continue;
    if (status === 'Can Evolve Now' && (rec.status !== 'captured' || (canEvolveFn && !canEvolveFn(pal, rec)))) continue;
    if (stage !== 'All' && !rec.unlockedStages.includes(Number(stage))) continue;
    out.push({ pal, record: rec, numId });
  }
  out.sort((a, b) => {
    if (sortBy === 'id_desc') return b.numId - a.numId;
    if (sortBy === 'name') return a.pal.name.localeCompare(b.pal.name);
    if (sortBy === 'tier') return (b.pal.tier - a.pal.tier) || (a.numId - b.numId);
    if (sortBy === 'hp') return (b.pal.baseStats.hp - a.pal.baseStats.hp) || (a.numId - b.numId);
    if (sortBy === 'attack') return (b.pal.baseStats.attack - a.pal.baseStats.attack) || (a.numId - b.numId);
    if (sortBy === 'capture_count') return (b.record.captureCount - a.record.captureCount) || (a.numId - b.numId);
    return a.numId - b.numId;
  });
  return out;
}

export function getPaldexSummary(registry = [], worldPaldex = {}) {
  const total = registry.length; let seen = 0, captured = 0, alphasCaptured = 0, stagesMastered = 0;
  for (const p of registry) {
    const r = worldPaldex[typeof p.id === 'number' ? p.id : p.dexNumber]; if (!r) continue;
    if (r.status === 'seen' || r.status === 'captured') seen++;
    if (r.status === 'captured') { captured++; if (p.isAlphaBoss) alphasCaptured++; if (r.unlockedStages?.includes(3)) stagesMastered++; }
  }
  return { total, seen, captured, alphasCaptured, stagesMastered, percentage: total ? +((captured / total) * 100).toFixed(1) : 0 };
}

export class PaldexManager {
  constructor(registry = [], { onOpenRequest, onNotify, canEvolveFn } = {}) {
    this.registry = registry; this.byId = new Map();
    for (const p of registry) {
      const id = typeof p.id === 'number' ? p.id : p.dexNumber;
      this.byId.set(id, p); this.byId.set(p.name.toLowerCase(), p); if (p.slug) this.byId.set(p.slug, p);
    }
    this.onOpenRequest = onOpenRequest || (() => {}); this.onNotify = onNotify || (() => {}); this.canEvolveFn = canEvolveFn || null;
    this.keyItems = [PALDEX_KEY_ITEM]; this.worldPaldex = {};
  }
  loadForWorld(saved) { this.worldPaldex = saved && typeof saved === 'object' ? structuredClone(saved) : {}; }
  exportForWorld() { return structuredClone(this.worldPaldex); }
  _ensure(key) {
    const pal = this.byId.get(typeof key === 'string' ? key.toLowerCase() : key); if (!pal) return null;
    const numId = typeof pal.id === 'number' ? pal.id : pal.dexNumber;
    if (!this.worldPaldex[numId]) this.worldPaldex[numId] = { status: 'undiscovered', captureCount: 0, highestLevel: 0, unlockedStages: [] };
    return { pal, numId, rec: this.worldPaldex[numId] };
  }
  recordSeen(k) { const e = this._ensure(k); if (e && e.rec.status === 'undiscovered') { e.rec.status = 'seen'; this.onNotify(`Paldex Seen: #${String(e.numId).padStart(3,'0')} ${e.pal.name}`, 'info'); } }
  recordCaptured(k, lv = 1, st = 1) {
    const e = this._ensure(k); if (!e) return; const first = e.rec.status !== 'captured';
    e.rec.status = 'captured'; e.rec.captureCount++; e.rec.highestLevel = Math.max(e.rec.highestLevel, lv);
    if (!e.rec.unlockedStages.includes(st)) { e.rec.unlockedStages.push(st); e.rec.unlockedStages.sort((a, b) => a - b); }
    if (first) this.onNotify(`Paldex Captured: #${String(e.numId).padStart(3,'0')} ${e.pal.name}`, 'success');
  }
  recordEvolved(k, st, lv = 1) {
    const e = this._ensure(k); if (!e) return; e.rec.status = 'captured'; e.rec.highestLevel = Math.max(e.rec.highestLevel, lv);
    if (!e.rec.unlockedStages.includes(st)) { e.rec.unlockedStages.push(st); e.rec.unlockedStages.sort((a, b) => a - b); }
  }
  query(filters = {}) { return queryPaldex(this.registry, this.worldPaldex, filters, this.canEvolveFn); }
  getSummary() { return getPaldexSummary(this.registry, this.worldPaldex); }
}