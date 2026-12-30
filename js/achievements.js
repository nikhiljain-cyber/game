export const ACHIEVEMENTS = [
  { id: 'exp_biomes2',  cat: 'Exploration', name: 'First Steps',       desc: 'Discover 2 distinct biomes.',               goal: 2,  event: 'biome_visit',    reward: { xp: 50, spheres: 2 }, label: '+50 XP · 2 Spheres' },
  { id: 'exp_biomes6',  cat: 'Exploration', name: 'Continent Walker',  desc: 'Visit all 6 biomes.',                       goal: 6,  event: 'biome_visit',    reward: { xp: 250, techPoints: 3 }, label: '+250 XP · 3 TP' },
  { id: 'exp_way4',     cat: 'Exploration', name: 'Waystone Seeker',   desc: 'Unlock 4 Fast Travel Waystones.',           goal: 4,  event: 'waystone',       reward: { xp: 140, megaSpheres: 2 }, label: '+140 XP · 2 Mega' },
  { id: 'exp_glide',    cat: 'Exploration', name: 'Skyward',           desc: 'Glide 500m total.',                         goal: 500,event: 'glide_dist',     reward: { xp: 120 }, label: '+120 XP' },
  { id: 'cap_first',    cat: 'Capture',     name: 'First Bond',        desc: 'Capture your first wild Pal.',              goal: 1,  event: 'capture',        reward: { xp: 60, spheres: 3 }, label: '+60 XP · 3 Spheres' },
  { id: 'cap_squad',    cat: 'Capture',     name: 'Squad Ready',       desc: 'Capture 6 Pals.',                           goal: 6,  event: 'capture',        reward: { xp: 150, megaSpheres: 1 }, label: '+150 XP · 1 Mega' },
  { id: 'cap_elems5',   cat: 'Capture',     name: 'Elemental Chorus',  desc: 'Capture 5 different elements.',             goal: 5,  event: 'unique_element', reward: { xp: 200, techPoints: 2 }, label: '+200 XP · 2 TP' },
  { id: 'cap_25',       cat: 'Capture',     name: 'Paldex Scholar',    desc: 'Capture 25 Pals.',                          goal: 25, event: 'capture',        reward: { xp: 350, megaSpheres: 4 }, label: '+350 XP · 4 Mega' },
  { id: 'cap_50',       cat: 'Capture',     name: 'Master Tamer',      desc: 'Capture 50 Pals.',                          goal: 50, event: 'capture',        reward: { xp: 600, techPoints: 5 }, label: '+600 XP · 5 TP' },
  { id: 'cmb_musket',   cat: 'Combat',      name: 'Sharpshooter',      desc: 'Defeat a Pal with Crude Musket.',           goal: 1,  event: 'musket_kill',    reward: { xp: 90, ingots: 2 }, label: '+90 XP · 2 Ingots' },
  { id: 'cmb_dodge',    cat: 'Combat',      name: 'Untouchable',       desc: 'Evade 5 times with Dodge Roll.',            goal: 5,  event: 'dodge_evade',    reward: { xp: 110, techPoints: 1 }, label: '+110 XP · 1 TP' },
  { id: 'cmb_alpha',    cat: 'Combat',      name: 'Alpha Slayer',      desc: 'Defeat or capture a Field Alpha.',          goal: 1,  event: 'alpha',          reward: { xp: 240, megaSpheres: 3 }, label: '+240 XP · 3 Mega' },
  { id: 'cmb_tower1',   cat: 'Combat',      name: 'Tower Conqueror',   desc: 'Defeat 1 Biome Tower Boss.',                goal: 1,  event: 'tower',          reward: { xp: 400, techPoints: 4 }, label: '+400 XP · 4 TP' },
  { id: 'cmb_tower6',   cat: 'Combat',      name: 'Sixfold Champion',  desc: 'Defeat all 6 Biome Tower Rulers.',          goal: 6,  event: 'tower',          reward: { xp: 1200, techPoints: 10 }, label: '+1200 XP · 10 TP' },
  { id: 'bas_build3',   cat: 'Base',        name: 'Builders Spark',    desc: 'Build 3 base structures.',                  goal: 3,  event: 'build',          reward: { xp: 80, spheres: 3 }, label: '+80 XP · 3 Spheres' },
  { id: 'bas_deploy3',  cat: 'Base',        name: 'Colony Founder',    desc: 'Deploy 3 Base Workers.',                    goal: 3,  event: 'deploy_worker',  reward: { xp: 150, techPoints: 2 }, label: '+150 XP · 2 TP' },
  { id: 'bas_smelt10',  cat: 'Base',        name: 'Industrialist',     desc: 'Refine 10 Ingots/Paldium.',                 goal: 10, event: 'refine_item',    reward: { xp: 180, ingots: 4 }, label: '+180 XP · 4 Ingots' },
  { id: 'bas_harvest20',cat: 'Base',        name: 'Harvest Moon',      desc: 'Harvest 20 crops.',                         goal: 20, event: 'crop_harvest',   reward: { xp: 160, techPoints: 2 }, label: '+160 XP · 2 TP' },
  { id: 'crf_5',        cat: 'Crafting',    name: 'Craftsman',         desc: 'Craft 5 items or Spheres.',                 goal: 5,  event: 'craft',          reward: { xp: 75, spheres: 2 }, label: '+75 XP · 2 Spheres' },
  { id: 'crf_glider',   cat: 'Crafting',    name: 'Windborne',         desc: 'Craft the Glider Wing.',                    goal: 1,  event: 'craft_glider',   reward: { xp: 130, techPoints: 2 }, label: '+130 XP · 2 TP' },
  { id: 'crf_musket',   cat: 'Crafting',    name: 'Heavy Ordnance',    desc: 'Craft the Crude Musket.',                   goal: 1,  event: 'craft_musket',   reward: { xp: 160, ingots: 3 }, label: '+160 XP · 3 Ingots' },
  { id: 'crf_mega',     cat: 'Crafting',    name: 'Mega Tamer',        desc: 'Craft a Mega Sphere.',                      goal: 1,  event: 'craft_mega',     reward: { xp: 140, megaSpheres: 2 }, label: '+140 XP · 2 Mega' },
  { id: 'ev_ranch',     cat: 'Breeding',    name: 'Pasture Life',      desc: 'Assign a Pal to a Ranch.',                  goal: 1,  event: 'ranch_assign',   reward: { xp: 100, spheres: 2 }, label: '+100 XP · 2 Spheres' },
  { id: 'ev_hatch',     cat: 'Breeding',    name: 'New Generation',    desc: 'Hatch an Elemental Egg.',                   goal: 1,  event: 'egg_hatch',      reward: { xp: 220, techPoints: 3 }, label: '+220 XP · 3 TP' },
  { id: 'ev_condense3', cat: 'Breeding',    name: 'Ascended Star',     desc: 'Condense a Pal to 3★+.',                    goal: 1,  event: 'condense_3star', reward: { xp: 300, megaSpheres: 3 }, label: '+300 XP · 3 Mega' },
  { id: 'sty_tab4',     cat: 'Story',       name: 'Archivist',         desc: 'Discover 4 Lore Tablets.',                  goal: 4,  event: 'tablet',         reward: { xp: 150, techPoints: 2 }, label: '+150 XP · 2 TP' },
  { id: 'sty_tab12',    cat: 'Story',       name: 'Loremaster',        desc: 'Discover all 12 Lore Tablets.',             goal: 12, event: 'tablet',         reward: { xp: 500 }, label: '+500 XP' },
  { id: 'sty_core',     cat: 'Story',       name: 'The Shattered Spire',desc: 'Complete Astral Core ending choice.',      goal: 1,  event: 'core_choice',    reward: { xp: 800, techPoints: 8 }, label: '+800 XP · 8 TP' }
];

function computeSig(worldId, st) {
  const raw = `${worldId}|${st.unlocked.join(',')}|${st.claimed.join(',')}|${st.timeCycleTampered ? 1 : 0}|PC_SIG_V1`;
  let h = 2166136261; for (let i = 0; i < raw.length; i++) { h ^= raw.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}

export class AchievementsManager {
  constructor({ onGrantReward, onNotify } = {}) {
    this.onGrantReward = onGrantReward || (() => {}); this.onNotify = onNotify || (() => {});
    this.worldId = 'default'; this.state = this._fresh();
    this._lastDay = 1; this._lastTod = 0.36; this.panelOpen = false; this.cat = 'All';
    this.modalEl = document.createElement('div');
    this.modalEl.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:44;width:660px;max-width:95vw;max-height:82vh;display:none;flex-direction:column;border-radius:18px;color:#f4f7fb;background:rgba(11,17,27,0.94);border:1px solid rgba(255,255,255,0.18);font-family:system-ui;overflow:hidden';
    document.body.appendChild(this.modalEl);
  }
  _fresh() { return { unlocked: [], claimed: [], progress: {}, visitedBiomes: [], capturedElements: [], timeCycleTampered: false, tamperReason: null, _sig: '' }; }

  loadForWorld(worldId, saved = null, wt = { dayCount: 1, timeOfDay: 0.36 }) {
    this.worldId = worldId || 'default'; this._lastDay = wt.dayCount || 1; this._lastTod = wt.timeOfDay ?? 0.36;
    this.state = saved ? { ...this._fresh(), ...saved } : this._fresh();
    const exp = computeSig(this.worldId, this.state);
    if (saved?._sig && saved._sig !== exp) this.markTimeCycleTampered('Save signature mismatch');
    this.state._sig = computeSig(this.worldId, this.state);
  }
  exportForWorld() { this.state._sig = computeSig(this.worldId, this.state); return structuredClone(this.state); }

  markTimeCycleTampered(reason = 'Time cycle modified') {
    if (this.state.timeCycleTampered) return;
    this.state.timeCycleTampered = true; this.state.tamperReason = reason;
    this.state._sig = computeSig(this.worldId, this.state);
    this.onNotify('Achievements disabled in this world (Time Cycle Modified).', 'warn');
  }
  verifyTimeIntegrity(day, tod, mode = 'auto') {
    if (this.state.timeCycleTampered) return false;
    if (mode !== 'auto') { this.markTimeCycleTampered(`Time mode: ${mode}`); return false; }
    const d = (day + tod) - (this._lastDay + this._lastTod);
    if (d < -0.002 || d > 0.08) { this.markTimeCycleTampered('Abnormal time jump'); return false; }
    this._lastDay = day; this._lastTod = tod; return true;
  }

  emit(ev, val = 1) {
    if (this.state.timeCycleTampered) return;
    if (ev === 'biome_visit' && typeof val === 'string') { if (!this.state.visitedBiomes.includes(val)) this.state.visitedBiomes.push(val); this.state.progress.biome_visit = this.state.visitedBiomes.length; }
    else if (ev === 'capture' && val?.element) { this.state.progress.capture = (this.state.progress.capture || 0) + 1; if (!this.state.capturedElements.includes(val.element)) this.state.capturedElements.push(val.element); this.state.progress.unique_element = this.state.capturedElements.length; }
    else this.state.progress[ev] = (this.state.progress[ev] || 0) + (typeof val === 'number' ? val : 1);
    for (const a of ACHIEVEMENTS) if (!this.state.unlocked.includes(a.id) && (this.state.progress[a.event] || 0) >= a.goal) {
      this.state.unlocked.push(a.id); this.state._sig = computeSig(this.worldId, this.state);
      this.onNotify(`🏆 Achievement: ${a.name} (${a.label})`, 'success');
    }
    if (this.panelOpen) this._render();
  }

  claimReward(id) {
    if (this.state.timeCycleTampered || !this.state.unlocked.includes(id) || this.state.claimed.includes(id)) return false;
    const a = ACHIEVEMENTS.find((x) => x.id === id); if (!a) return false;
    this.state.claimed.push(id); this.state._sig = computeSig(this.worldId, this.state);
    this.onGrantReward(a.reward, a); this._render(); return true;
  }

  togglePanel(force) {
    this.panelOpen = typeof force === 'boolean' ? force : !this.panelOpen;
    this.modalEl.style.display = this.panelOpen ? 'flex' : 'none';
    if (this.panelOpen) { document.exitPointerLock?.(); this._render(); }
  }

  _render() {
    const warn = this.state.timeCycleTampered ? `<div style="padding:9px;border-radius:8px;background:#ef444428;border:1px solid #f87171;color:#fecaca;font-size:11.5px;margin-bottom:8px">⚠ Achievements Disabled in This World — Time Cycle Modified (${this.state.tamperReason}).</div>` : '';
    this.modalEl.innerHTML = `<div style="padding:14px 18px;border-bottom:1px solid #fff1;display:flex;justify-content:space-between"><b>Achievements (${this.state.unlocked.length}/${ACHIEVEMENTS.length})</b><button id="ac-x" style="background:none;border:none;color:#fff;cursor:pointer">✕</button></div><div style="padding:14px 18px;overflow-y:auto;flex:1">${warn}${ACHIEVEMENTS.map((a)=>{const u=this.state.unlocked.includes(a.id), c=this.state.claimed.includes(a.id), cur=Math.min(a.goal,Math.floor(this.state.progress[a.event]||0)); return `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border-radius:9px;background:#fff1;margin-bottom:6px;font-size:12px"><div><b style="color:${u?'#6ee7b7':'#fff'}">${a.name}</b> <small style="color:#94a3b8">[${a.cat}] ${cur}/${a.goal}</small><div style="font-size:10.5px;color:#fde68a">${a.label}</div></div>${c?'<span style="color:#6ee7b7;font-size:10.5px">CLAIMED</span>':(u?`<button data-cl="${a.id}" style="padding:4px 10px;border:none;border-radius:6px;background:#fbbf24;color:#111;font-weight:800;cursor:pointer">Claim</button>`:'')}</div>`;}).join('')}</div>`;
    this.modalEl.querySelector('#ac-x').onclick = () => this.togglePanel(false);
    this.modalEl.querySelectorAll('[data-cl]').forEach((b) => { b.onclick = () => this.claimReward(b.dataset.cl); });
  }
}