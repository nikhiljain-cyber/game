import * as THREE from 'three';
import { TriggerBus } from './triggerBus.js';

const STORY_SAVE_KEY = 'palcraft_shattered_spire_v1';

export class StoryManager {
  constructor(scene, getTerrainHeight, { storyDataUrl = './data/storyData.json', onNotify, onReward, onEvent } = {}) {
    this.scene = scene; this.getY = getTerrainHeight;
    this.onNotify = onNotify || (() => {}); this.onReward = onReward || (() => {});
    this.onEvent = onEvent || (() => {});
    this.triggers = new TriggerBus();
    this.data = { arcTitle: 'The Shattered Spire', milestones: [], towers: [], loreTablets: [] };
    this.worldId = 'default';
    this.state = this._loadState(); this.tabletNodes = [];
    this.trackerVisible = this.state.trackerVisible !== false; this.journalOpen = false;
    this.activeTab = 'milestones'; this.techPoints = this.state.techPoints || 0;
    this._buildHUD(); this._buildCore(); this._loadData(storyDataUrl);
  }

  _loadState() {
    try { const r = localStorage.getItem(`${STORY_SAVE_KEY}_${this.worldId}`) || (this.worldId === 'default' ? localStorage.getItem(STORY_SAVE_KEY) : null); if (r) return JSON.parse(r); } catch {}
    return { progress: {}, completed: [], unlockedTablets: [], defeatedTowers: [], encounteredTowers: [], capturedElements: [], rewards: [], endingChoice: null, techPoints: 0, trackerVisible: true };
  }
  _save() { this.state.techPoints = this.techPoints; this.state.trackerVisible = this.trackerVisible; try { localStorage.setItem(`${STORY_SAVE_KEY}_${this.worldId}`, JSON.stringify(this.state)); } catch {} }

  loadForWorld(saved, worldId = 'default') {
    this.worldId = worldId || 'default';
    const fallback = this._loadState();
    this.state = { ...fallback, ...(saved && typeof saved === 'object' ? structuredClone(saved) : {}) };
    this.state.progress ||= {}; this.state.completed ||= []; this.state.unlockedTablets ||= [];
    this.state.defeatedTowers ||= []; this.state.encounteredTowers ||= []; this.state.capturedElements ||= []; this.state.rewards ||= [];
    this.techPoints = Number.isFinite(this.state.techPoints) ? this.state.techPoints : 0;
    this.trackerVisible = this.state.trackerVisible !== false;
    this.trackerEl.style.display = this.trackerVisible ? 'block' : 'none';
    this._spawnTablets(); this._renderTracker(); this._save();
    if (this.journalOpen) this._renderJournal();
  }

  exportForWorld() { this.state.techPoints = this.techPoints; this.state.trackerVisible = this.trackerVisible; return structuredClone(this.state); }
  async _loadData(url) { try { const r = await fetch(url); if (r.ok) this.data = await r.json(); } catch {} this._spawnTablets(); this._renderTracker(); }

  _buildCore() {
    const g = new THREE.Group(), gy = this.getY(0, -90);
    this.coreCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(3.2, 0), new THREE.MeshStandardMaterial({ color: 0x67e8f9, emissive: 0x38bdf8, emissiveIntensity: 1.5 }));
    this.coreCrystal.scale.set(0.85, 1.45, 0.85); g.add(this.coreCrystal);
    this.coreRing = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.22, 8, 36), new THREE.MeshBasicMaterial({ color: 0xfde047 }));
    this.coreRing.rotation.x = Math.PI / 2.4; g.add(this.coreRing);
    g.position.set(0, gy + 13, -90); g.add(new THREE.PointLight(0x38bdf8, 4, 40)); this.scene.add(g);
  }

  _spawnTablets() {
    for (const tn of this.tabletNodes) this.scene.remove(tn.group); this.tabletNodes.length = 0;
    const sm = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.82, flatShading: true });
    for (const t of this.data.loreTablets || []) {
      const g = new THREE.Group(), slab = new THREE.Mesh(new THREE.BoxGeometry(1.35, 2.45, 0.36), sm); slab.position.y = 1.22; g.add(slab);
      const gl = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), new THREE.MeshBasicMaterial({ color: this.state.unlockedTablets.includes(t.id) ? 0x34d399 : 0x38bdf8 })); gl.position.y = 2.95; g.add(gl);
      g.position.set(t.coords.x, this.getY(t.coords.x, t.coords.z), t.coords.z); this.scene.add(g);
      this.tabletNodes.push({
        data: t, group: g, glyph: gl,
        colliders: [{ x: t.coords.x, z: t.coords.z, radius: 0.76, minY: g.position.y, maxY: g.position.y + 3.3, kind: 'lore-tablet' }]
      });
    }
  }

  _buildHUD() {
    const tr = document.createElement('div');
    tr.style.cssText = 'position:fixed;top:18px;left:18px;z-index:12;width:254px;padding:10px 12px;border-radius:12px;color:#f4f7fb;background:rgba(12,18,28,0.68);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,0.14);font:600 11.5px system-ui';
    tr.innerHTML = `<div style="display:flex;justify-content:space-between;font-size:10px;color:#93c5fd;font-weight:800;margin-bottom:4px"><span>THE SHATTERED SPIRE · [J]</span><button id="ss-h" style="background:none;border:none;color:#cbd5e1;cursor:pointer">Hide</button></div><div id="ss-b"></div>`;
    document.body.appendChild(tr); this.trackerEl = tr; this.trackerBody = tr.querySelector('#ss-b');
    tr.querySelector('#ss-h').onclick = () => { this.trackerVisible = !this.trackerVisible; tr.style.display = this.trackerVisible ? 'block' : 'none'; this._save(); };

    const j = document.createElement('div');
    j.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:30;width:520px;max-width:94vw;max-height:80vh;overflow-y:auto;padding:20px;border-radius:18px;color:#f4f7fb;display:none;background:rgba(11,17,27,0.94);border:1px solid rgba(255,255,255,0.18);font-family:system-ui';
    document.body.appendChild(j); this.journalEl = j;
  }

  toggleJournal() { this.journalOpen = !this.journalOpen; this.journalEl.style.display = this.journalOpen ? 'block' : 'none'; if (this.journalOpen) this._renderJournal(); }

  registerTrigger(event, handler) { return this.triggers.on(event, handler); }
  emitTrigger(event, payload = {}) { return this.triggers.emit(event, payload); }
  emitWorldTrigger(id, payload = {}) { return this.emitTrigger(`world:${id}`, payload); }
  emitItemTrigger(id, action, payload = {}) { return this.emitTrigger(`item:${id}:${action}`, payload); }
  emitCreatureTrigger(id, action, payload = {}) { return this.emitTrigger(`creature:${id}:${action}`, payload); }
  emitDialogueTrigger(id, action = 'start', payload = {}) { return this.emitTrigger(`dialogue:${id}:${action}`, payload); }

  chooseEnding(choice) {
    if (!['restore', 'wild'].includes(choice) || this.state.endingChoice) return false;
    const towerCount = this.data.towers?.length || 6;
    if (this.state.defeatedTowers.length < towerCount) {
      this.onNotify(`Defeat all ${towerCount} Tower Guardians before choosing the Core's fate.`, 'warn');
      return false;
    }
    this.state.endingChoice = choice; this.emit('core_choice'); this._save();
    this.onEvent('core_choice');
    this.onNotify(choice === 'restore' ? 'The Astral Spire is restored.' : 'The Pals remain free and the Spire falls silent.', 'success');
    if (this.journalOpen) this._renderJournal();
    return true;
  }

  emit(ev, payload = {}) {
    this.emitTrigger(ev, payload);
    if (ev === 'capture' && payload.element && !this.state.capturedElements.includes(payload.element)) this.state.capturedElements.push(payload.element);
    if (ev === 'tower_defeat' && payload.towerId && !this.state.defeatedTowers.includes(payload.towerId)) { this.state.defeatedTowers.push(payload.towerId); ev = 'tower'; }
    let changed = false;
    for (const m of this.data.milestones || []) {
      if (this.state.completed.includes(m.id)) continue;
      if (m.event === 'unique_element') { this.state.progress[m.id] = this.state.capturedElements.length; changed = true; }
      else if (m.event === 'tower') { this.state.progress[m.id] = this.state.defeatedTowers.length; changed = true; }
      else if (m.event === ev) { this.state.progress[m.id] = (this.state.progress[m.id] || 0) + 1; changed = true; }
      if ((this.state.progress[m.id] || 0) >= m.goal) {
        this.state.completed.push(m.id); this.techPoints += m.techPoints || 0; this.onReward(m.reward, m.techPoints || 0);
        this.onNotify(`Milestone: ${m.title} (+${m.techPoints} TP)`, 'success'); changed = true;
      }
    }
    if (changed) { this._save(); this._renderTracker(); if (this.journalOpen) this._renderJournal(); }
  }

  interactNearby(playerPos, r = 4.6) {
    for (const tn of this.tabletNodes) {
      if (playerPos.distanceTo(tn.group.position) <= r) {
        this.emitWorldTrigger('tablet.interact', { id: tn.data.id, title: tn.data.title });
        if (!this.state.unlockedTablets.includes(tn.data.id)) { this.state.unlockedTablets.push(tn.data.id); tn.glyph.material.color.setHex(0x34d399); this.emit('tablet'); this._save(); }
        this.onNotify(`Tablet: ${tn.data.title} ([J] to read)`, 'info'); return tn.data;
      }
    }
    if (playerPos.distanceTo(new THREE.Vector3(0, this.getY(0, -90), -90)) <= 6) { this.emitWorldTrigger('core.interact'); this.toggleJournal(); return { kind: 'core' }; }
    return null;
  }

  _renderTracker() {
    const next = (this.data.milestones || []).find((m) => !this.state.completed.includes(m.id));
    if (!next) { this.trackerBody.innerHTML = `<div style="color:#6ee7b7">All Milestones Complete!</div>`; return; }
    this.trackerBody.innerHTML = `<b>${next.order}. ${next.title}</b><div style="font-size:10.5px;color:#cbd5e1">${next.description}</div>`;
  }

  _renderJournal() {
    const towerCount = this.data.towers?.length || 6;
    const ending = this.state.endingChoice
      ? `<div style="margin-top:10px;padding:10px;border-radius:8px;background:#34d39918;color:#a7f3d0">Ending chosen: ${this.state.endingChoice === 'restore' ? 'Restore the Astral Spire' : 'Leave the Pals free'}</div>`
      : `<div style="margin-top:12px;padding:10px;border-radius:9px;background:#fff1"><b>The Astral Core</b><div style="margin:4px 0 8px;color:#cbd5e1">${this.state.defeatedTowers.length < towerCount ? `Defeat all ${towerCount} Tower Guardians to choose the Core's fate.` : 'Choose what happens to the Spire.'}</div>${this.state.defeatedTowers.length >= towerCount ? `<div style="display:flex;gap:6px"><button data-ending="restore" style="flex:1;padding:7px;border:0;border-radius:7px;background:#38bdf8;color:#07131f;font-weight:800;cursor:pointer">Restore the Spire</button><button data-ending="wild" style="flex:1;padding:7px;border:0;border-radius:7px;background:#34d399;color:#05201a;font-weight:800;cursor:pointer">Leave Pals Free</button></div>` : ''}</div>`;
    this.journalEl.innerHTML = `<div style="display:flex;justify-content:space-between;margin-bottom:10px"><b>${this.data.arcTitle}</b><button id="sj-x" style="background:none;border:none;color:#fff;cursor:pointer">✕</button></div><div style="font-size:11px;color:#6ee7b7;margin-bottom:10px">Tablets: ${this.state.unlockedTablets.length}/12 · Towers: ${this.state.defeatedTowers.length}/${towerCount} · TP: ${this.techPoints}</div>${(this.data.loreTablets||[]).map((t)=>{const ok=this.state.unlockedTablets.includes(t.id);return `<div style="padding:8px;background:#fff1;border-radius:8px;margin-bottom:6px;font-size:11.5px"><b>${ok?t.title:'Undiscovered'}</b><div style="color:#cbd5e1">${ok?t.text:t.biome}</div></div>`;}).join('')}${ending}`;
    this.journalEl.querySelector('#sj-x').onclick = () => this.toggleJournal();
    this.journalEl.querySelectorAll('[data-ending]').forEach((button) => { button.onclick = () => this.chooseEnding(button.dataset.ending); });
  }

  update(dt, time) {
    if (this.coreCrystal) { this.coreCrystal.rotation.y += dt * 0.7; this.coreCrystal.position.y = Math.sin(time * 1.6) * 0.8; }
    if (this.coreRing) this.coreRing.rotation.z += dt * 0.5;
    for (const tn of this.tabletNodes) { tn.glyph.rotation.y += dt * 1.4; tn.glyph.position.y = 2.95 + Math.sin(time * 2.2) * 0.16; }
  }
}
