import * as THREE from 'three';

const RARE_MUTATIONS = ['Swift', 'Artisan', 'Ferocious', 'Legend'];
const CONDENSE_COSTS = { 1: 1, 2: 2, 3: 3, 4: 4 };

function getRanchDrop(pal) {
  const def = pal.palDef || pal.spec || pal;
  const id = String(def.slug || def.id || pal.typeId || '').toLowerCase(), el = def.element || 'Neutral', tier = def.tier || 1;
  if (id === 'woolip') return { key: 'cloth', amount: 2, color: 0xf8fafc };
  if (id === 'emberkit') return { key: 'flame_organ', amount: 1, color: 0xff6b00 };
  if (id === 'pebblego') return { key: 'ore', amount: 2, color: 0x38bdf8 };
  if (tier >= 4 || el === 'Dragon' || el === 'Dark') return { key: 'rare_crystal', amount: 1, color: 0xe879f9 };
  return { key: 'fiber', amount: 2, color: 0x4ade80 };
}

function ranchFenceColliders(x, y, z, yaw) {
  const posts = [[-2.8,-2.8],[0,-2.8],[2.8,-2.8],[2.8,0],[2.8,2.8],[0,2.8],[-2.8,2.8],[-2.8,0]];
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  return posts.map(([px, pz]) => ({
    x: x + cos * px + sin * pz, z: z - sin * px + cos * pz,
    radius: 0.2, minY: y, maxY: y + 1.4, kind: 'ranch-fence'
  }));
}

export class BreedingSystem {
  constructor(scene, getTerrainHeight, { palRegistry = [], buildPalRig, onDropItem, onHatched, onEvent, onNotify } = {}) {
    this.scene = scene; this.getY = getTerrainHeight; this.palRegistry = palRegistry; this.buildPalRig = buildPalRig;
    this.onDropItem = onDropItem || (() => {}); this.onHatched = onHatched || (() => {}); this.onEvent = onEvent || (() => {}); this.onNotify = onNotify || (() => {});
    this.ranches = []; this.pens = []; this.incubators = []; this.condensers = [];
    this.thermalSources = []; this.eggs = []; this._nextId = 1; this.time = 0;
    this.modalOpen = false; this.activeTab = 'ranch'; this._partyRef = [];
    this._buildUI();
  }

  registerThermalSource(type, x, z) { this.thermalSources.push({ type, x, z }); }

  placeStructure(type, x, z, rotY = 0) {
    const y = this.getY(x, z), g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x9c6639, roughness: 0.88, flatShading: true });
    const stone = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85, flatShading: true });

    if (type === 'ranch') {
      [[-2.8,-2.8],[0,-2.8],[2.8,-2.8],[2.8,0],[2.8,2.8],[0,2.8],[-2.8,2.8],[-2.8,0]].forEach(([px, pz]) => {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 1.35, 6), wood); p.position.set(px, 0.68, pz); g.add(p);
      });
      g.position.set(x, y, z); g.rotation.y = rotY; this.scene.add(g);
      const r = { id: `ranch_${this._nextId++}`, type, x, y, z, mesh: g, colliders: ranchFenceColliders(x, y, z, rotY), occupants: [] }; this.ranches.push(r); return r;
    }
    if (type === 'breedingPen') {
      const fl = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 0.25, 16), new THREE.MeshStandardMaterial({ color: 0x65a30d })); fl.position.y = 0.12; g.add(fl);
      const ar = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.18, 7, 20, Math.PI), new THREE.MeshStandardMaterial({ color: 0xf472b6, emissive: 0xdb2777, emissiveIntensity: 0.35 })); ar.position.y = 0.2; g.add(ar);
      g.position.set(x, y, z); g.rotation.y = rotY; this.scene.add(g);
      const p = { id: `pen_${this._nextId++}`, type, x, y, z, mesh: g, parentA: null, parentB: null, progress: 0 }; this.pens.push(p); return p;
    }
    if (type === 'incubator') {
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 0.95, 10), stone); ped.position.y = 0.48; g.add(ped);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.68, 14, 12), new THREE.MeshStandardMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.35 })); dome.position.y = 1.45; g.add(dome);
      const eggMesh = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), new THREE.MeshStandardMaterial({ color: 0xfb923c, emissive: 0xea580c, emissiveIntensity: 0.4 }));
      eggMesh.scale.set(0.85, 1.25, 0.85); eggMesh.position.y = 1.38; eggMesh.visible = false; g.add(eggMesh);
      g.position.set(x, y, z); g.rotation.y = rotY; this.scene.add(g);
      const inc = { id: `inc_${this._nextId++}`, type, x, y, z, mesh: g, colliders: [{ x, z, radius: 0.88, minY: y, maxY: y + 1.95, kind: 'incubator' }], eggMesh, egg: null, progress: 0, thermalStatus: 'Ambient (1.0x)' }; this.incubators.push(inc); return inc;
    }
    if (type === 'condenser') {
      const bs = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.8, 0.5, 10), stone); bs.position.y = 0.25; g.add(bs);
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 2.3, 12), new THREE.MeshStandardMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.42 })); pod.position.y = 1.65; g.add(pod);
      const rg = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.08, 6, 24), new THREE.MeshBasicMaterial({ color: 0xfacc15 })); rg.rotation.x = Math.PI / 2; rg.position.y = 1.65; rg.name = 'condenseRing'; g.add(rg);
      g.position.set(x, y, z); g.rotation.y = rotY; this.scene.add(g);
      const c = { id: `cond_${this._nextId++}`, type, x, y, z, mesh: g, colliders: [{ x, z, radius: 1.55, minY: y, maxY: y + 2.9, kind: 'condenser' }] }; this.condensers.push(c); return c;
    }
    return null;
  }

  exportForWorld(partyList = []) {
    const partyIndex = (entry) => partyList.indexOf(entry);
    const eggData = (egg) => egg ? { typeId: egg.def.id, traits: [...(egg.traits || [])] } : null;
    return {
      structures: [
        ...this.ranches.map((r) => ({ id: r.id, type: 'ranch', x: r.x, z: r.z, occupants: r.occupants.map((o) => ({
          typeId: o.palDef.id, level: o.palEntry.level, hp: o.palEntry.hp, maxHp: o.palEntry.maxHp,
          hunger: o.palEntry.hunger, san: o.palEntry.san
        })) })),
        ...this.pens.map((p) => ({ id: p.id, type: 'breedingPen', x: p.x, z: p.z, progress: p.progress, parentA: partyIndex(p.parentA), parentB: partyIndex(p.parentB) })),
        ...this.incubators.map((i) => ({ id: i.id, type: 'incubator', x: i.x, z: i.z, progress: i.progress, egg: eggData(i.egg) })),
        ...this.condensers.map((c) => ({ id: c.id, type: 'condenser', x: c.x, z: c.z }))
      ],
      eggs: this.eggs.map(eggData)
    };
  }

  loadForWorld(saved = {}, partyList = []) {
    for (const structure of [...this.ranches, ...this.pens, ...this.incubators, ...this.condensers]) this.scene.remove(structure.mesh);
    for (const ranch of this.ranches) for (const occupant of ranch.occupants) this.scene.remove(occupant.rig.root);
    this.ranches.length = 0; this.pens.length = 0; this.incubators.length = 0; this.condensers.length = 0; this.eggs.length = 0; this._nextId = 1;
    const registryById = new Map(this.palRegistry.map((pal) => [pal.id, pal]));
    const resolve = (id) => registryById.get(Number(id)) || null;
    const structures = Array.isArray(saved?.structures) ? saved.structures : [];
    for (const entry of structures) {
      if (!['ranch', 'breedingPen', 'incubator', 'condenser'].includes(entry?.type) || !Number.isFinite(entry.x) || !Number.isFinite(entry.z)) continue;
      const structure = this.placeStructure(entry.type, entry.x, entry.z, Number(entry.rotY) || 0);
      if (!structure) continue;
      if (entry.id) structure.id = String(entry.id);
      structure.progress = Number(entry.progress) || 0;
      if (entry.type === 'breedingPen') {
        structure.parentA = Number.isInteger(entry.parentA) ? partyList[entry.parentA] || null : null;
        structure.parentB = Number.isInteger(entry.parentB) ? partyList[entry.parentB] || null : null;
      } else if (entry.type === 'incubator' && entry.egg) {
        const def = resolve(entry.egg.typeId);
        if (def) {
          structure.egg = { id: `egg_${this._nextId++}`, def, traits: Array.isArray(entry.egg.traits) ? entry.egg.traits : [] };
          structure.eggMesh.visible = true;
        }
      } else if (entry.type === 'ranch') {
        for (const savedPal of Array.isArray(entry.occupants) ? entry.occupants.slice(0, 3) : []) {
          const def = resolve(savedPal.typeId); if (!def) continue;
          const palEntry = { typeId: def.id, spec: def, level: Number(savedPal.level) || 1, hp: Number(savedPal.hp) || def.baseStats.hp, maxHp: Number(savedPal.maxHp) || def.baseStats.hp, hunger: Number.isFinite(savedPal.hunger) ? savedPal.hunger : 92, san: Number.isFinite(savedPal.san) ? savedPal.san : 95 };
          const rig = this.buildPalRig ? this.buildPalRig(def, { scaleOverride: 0.9 }) : { root: new THREE.Group(), update() {} };
          rig.root.position.set(structure.x, structure.y, structure.z); this.scene.add(rig.root);
          structure.occupants.push({ palEntry, palDef: def, rig, pos: new THREE.Vector3(structure.x, structure.y, structure.z), target: new THREE.Vector3(structure.x + 1, structure.y, structure.z + 1), dropTimer: 8, animTime: 0 });
        }
      }
    }
    for (const egg of Array.isArray(saved?.eggs) ? saved.eggs : []) {
      const def = resolve(egg?.typeId); if (def) this.eggs.push({ id: `egg_${this._nextId++}`, def, traits: Array.isArray(egg.traits) ? egg.traits : [] });
    }
    const ids = structures.map((entry) => Number(String(entry?.id || '').match(/(\d+)$/)?.[1]) || 0);
    this._nextId = Math.max(this._nextId, ...ids.map((id) => id + 1));
  }

  assignToRanch(ranchId, palEntry, partyList) {
    const r = this.ranches.find((x) => x.id === ranchId); if (!r || r.occupants.length >= 3) return false;
    const i = partyList.indexOf(palEntry); if (i >= 0) partyList.splice(i, 1);
    const def = palEntry.spec || palEntry;
    const rig = this.buildPalRig ? this.buildPalRig(def, { scaleOverride: 0.9 }) : { root: new THREE.Group(), update() {} };
    rig.root.position.set(r.x, r.y, r.z); this.scene.add(rig.root);
    r.occupants.push({ palEntry, palDef: def, rig, pos: new THREE.Vector3(r.x, r.y, r.z), target: new THREE.Vector3(r.x + 1, r.y, r.z + 1), dropTimer: 8, animTime: Math.random() * 10 });
    this.onEvent('ranch_assign'); this.onNotify(`${def.name} assigned to Ranch!`, 'success'); return true;
  }

  _inheritTraits(a = [], b = []) {
    const pool = Array.from(new Set([...a, ...b])), out = pool.filter(() => Math.random() < 0.6).slice(0, 3);
    if (Math.random() < 0.16) { const m = RARE_MUTATIONS[Math.floor(Math.random() * RARE_MUTATIONS.length)]; if (!out.includes(m)) out.push(m); }
    return out.length ? out : ['Hardy'];
  }

  assignBreedingPair(penId, palA, palB) {
    const pen = this.pens.find((p) => p.id === penId); if (!pen || !palA || !palB || palA === palB) return false;
    pen.parentA = palA; pen.parentB = palB; pen.progress = 0; return true;
  }

  _thermalMult(inc, el) {
    let warm = false, cold = false;
    for (const s of this.thermalSources) if (Math.hypot(s.x - inc.x, s.z - inc.z) <= 8) { if (['campfire','furnace','heater'].includes(s.type)) warm = true; if (s.type === 'cooler') cold = true; }
    if (['Fire','Dragon','Ground'].includes(el) && warm) return { mult: 2.25, label: 'Cozy & Warm (2.25x)' };
    if (['Ice','Water'].includes(el) && cold) return { mult: 2.25, label: 'Chilled (2.25x)' };
    return { mult: 1.0, label: 'Ambient (1.0x)' };
  }

  placeEggInIncubator(incId, eggIdx) {
    const inc = this.incubators.find((i) => i.id === incId), egg = this.eggs[eggIdx]; if (!inc || !egg || inc.egg) return false;
    this.eggs.splice(eggIdx, 1); inc.egg = egg; inc.progress = 0; inc.eggMesh.visible = true; return true;
  }

  condensePal(basePal, partyList) {
    const cur = basePal.stars || 1; if (cur >= 5) return false;
    const need = CONDENSE_COSTS[cur], sp = (basePal.spec?.id || basePal.typeId).toString().toLowerCase(), dups = [];
    for (let i = 0; i < partyList.length; i++) if (partyList[i] !== basePal && (partyList[i].spec?.id || partyList[i].typeId).toString().toLowerCase() === sp) { dups.push(i); if (dups.length === need) break; }
    if (dups.length < need) { this.onNotify(`Need ${need} duplicates to reach ${cur + 1}★`, 'error'); return false; }
    dups.sort((a, b) => b - a).forEach((i) => partyList.splice(i, 1));
    basePal.stars = cur + 1; basePal.maxHp = Math.round((basePal.maxHp || 80) * 1.15); basePal.hp = basePal.maxHp;
    basePal.atk = Math.round((basePal.atk || 12) * 1.15);
    if (basePal.stars === 3 || basePal.stars === 5) basePal.workBonus = (basePal.workBonus || 0) + 1;
    if (basePal.stars >= 3) this.onEvent('condense_3star');
    this.onNotify(`★ ${(basePal.spec || basePal).name} reached ${basePal.stars}★!`, 'success');
    if (this.modalOpen) this._renderModal(); return true;
  }

  update(dt) {
    this.time += dt;
    for (const r of this.ranches) for (const o of r.occupants) {
      o.animTime += dt; const dx = o.target.x - o.pos.x, dz = o.target.z - o.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.35) o.target.set(r.x + (Math.random() - 0.5) * 4.2, r.y, r.z + (Math.random() - 0.5) * 4.2);
      else { o.pos.x += (dx / d) * 1.9 * dt; o.pos.z += (dz / d) * 1.9 * dt; o.rig.root.rotation.y = Math.atan2(dx, dz); }
      o.pos.y = this.getY(o.pos.x, o.pos.z); o.rig.root.position.copy(o.pos); o.rig.update(dt, o.animTime, d >= 0.35);
      o.dropTimer -= dt; if (o.dropTimer <= 0) { o.dropTimer = 12; const dr = getRanchDrop(o); this.onDropItem(dr.key, dr.amount, o.pos.x, o.pos.z, dr.color); }
    }
    for (const p of this.pens) if (p.parentA && p.parentB) {
      p.progress += dt / 16;
      if (p.progress >= 1) { p.progress = 0; const dA = p.parentA.spec || p.parentA, dB = p.parentB.spec || p.parentB; this.eggs.push({ id: `egg_${this._nextId++}`, def: dA, traits: this._inheritTraits(dA.passiveTraits, dB.passiveTraits) }); this.onNotify(`Egg ready: ${dA.name}!`, 'success'); }
    }
    for (const inc of this.incubators) if (inc.egg) {
      const th = this._thermalMult(inc, inc.egg.def.element); inc.thermalStatus = th.label;
      inc.progress += (dt / 14) * th.mult; inc.eggMesh.rotation.z = Math.sin(this.time * 6) * 0.08;
      if (inc.progress >= 1) {
        const h = inc.egg; inc.egg = null; inc.progress = 0; inc.eggMesh.visible = false;
        const accepted = this.onHatched({ typeId: h.def.id, spec: h.def, level: 1, stars: 1, hp: h.def.baseStats.hp, maxHp: h.def.baseStats.hp, traits: h.traits });
        if (accepted === false) { this.eggs.push(h); this.onNotify(`Party is full. ${h.def.name}'s egg was returned to storage.`, 'warn'); }
        else { this.onEvent('egg_hatch'); this.onNotify(`Hatched ${h.def.name}!`, 'success'); }
      }
    }
    for (const c of this.condensers) { const r = c.mesh.getObjectByName('condenseRing'); if (r) r.rotation.z += dt * 1.6; }
  }

  tryInteractNearby(pos, partyList) {
    for (const s of [...this.ranches, ...this.pens, ...this.incubators, ...this.condensers]) {
      if (Math.hypot(s.x - pos.x, s.z - pos.z) < 4.8) { this.activeTab = s.type === 'ranch' ? 'ranch' : (s.type === 'condenser' ? 'condense' : 'breed'); this.openPanel(partyList); return s; }
    }
    return null;
  }

  _buildUI() {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:34;width:620px;max-width:94vw;padding:20px;border-radius:18px;color:#f4f7fb;display:none;background:rgba(11,17,27,0.94);border:1px solid rgba(255,255,255,0.18);font-family:system-ui';
    document.body.appendChild(el); this.modalEl = el;
  }
  openPanel(partyList) { this._partyRef = partyList; this.modalOpen = true; this.modalEl.style.display = 'block'; this._renderModal(); }
  closePanel() { this.modalOpen = false; this.modalEl.style.display = 'none'; }
  _renderModal() {
    const btn = (k, l) => `<button data-bt="${k}" style="flex:1;padding:7px;border-radius:8px;border:1px solid ${this.activeTab === k ? '#38bdf8' : '#ffffff28'};background:${this.activeTab === k ? '#38bdf833' : 'transparent'};color:#fff;font-weight:800;cursor:pointer">${l}</button>`;
    let body = '';
    if (this.activeTab === 'ranch') body = this.ranches.map((r) => `<div style="padding:8px;background:#fff1;border-radius:8px;margin-bottom:6px"><b>Ranch (${r.occupants.length}/3)</b>${r.occupants.map((o, i) => `<div style="display:flex;justify-content:space-between;padding:4px 0"><span>${o.palDef.name}</span><button data-ranch-return="${r.id}" data-occupant="${i}" style="padding:3px 7px;border:1px solid #fff3;border-radius:5px;background:#fff1;color:#fff;cursor:pointer">Return</button></div>`).join('')}${this._partyRef.length && r.occupants.length < 3 ? `<div style="display:flex;gap:6px;margin-top:5px"><select data-ranch-select="${r.id}" style="flex:1;min-width:0;padding:5px;background:#172033;color:#fff;border:1px solid #fff3;border-radius:6px">${this._partyRef.map((p, i) => `<option value="${i}">${(p.spec || p).name} · Lv.${p.level || 1}</option>`).join('')}</select><button data-ranch-assign="${r.id}" style="padding:4px 8px;border:0;border-radius:6px;background:#34d399;color:#05201a;font-weight:800;cursor:pointer">Assign</button></div>` : ''}</div>`).join('') || 'Build a Ranch first.';
    else if (this.activeTab === 'breed') body = `${this.pens.map((p) => `<div style="padding:8px;background:#fff1;border-radius:8px;margin-bottom:6px"><b>Breeding Pen</b><div style="font-size:11px;color:#cbd5e1;margin:4px 0">${p.parentA ? `${(p.parentA.spec || p.parentA).name} + ${(p.parentB?.spec || p.parentB || {}).name || '—'} · ${Math.round(p.progress * 100)}%` : 'Choose two party Pals.'}</div>${this._partyRef.length >= 2 ? `<div style="display:flex;gap:5px"><select data-parent-a="${p.id}" style="flex:1;min-width:0;padding:5px;background:#172033;color:#fff;border:1px solid #fff3;border-radius:6px">${this._partyRef.map((pal, i) => `<option value="${i}">${(pal.spec || pal).name}</option>`).join('')}</select><select data-parent-b="${p.id}" style="flex:1;min-width:0;padding:5px;background:#172033;color:#fff;border:1px solid #fff3;border-radius:6px">${this._partyRef.map((pal, i) => `<option value="${i}" ${i === 1 ? 'selected' : ''}>${(pal.spec || pal).name}</option>`).join('')}</select><button data-pair="${p.id}" style="padding:4px 8px;border:0;border-radius:6px;background:#f472b6;color:#fff;font-weight:800;cursor:pointer">Pair</button></div>` : ''}</div>`).join('') || 'Build a Breeding Pen first.'}<div style="padding:8px;background:#fff1;border-radius:8px;margin:8px 0"><b>Eggs: ${this.eggs.length}</b>${this.eggs.map((egg, i) => `<div style="font-size:11px;padding:3px 0">${egg.def.name} egg · ${egg.traits.join(', ')}</div>`).join('')}</div>${this.incubators.map((inc) => `<div style="padding:8px;background:#fff1;border-radius:8px;margin-bottom:6px"><b>Incubator</b><div style="font-size:11px;color:#cbd5e1">${inc.egg ? `${inc.egg.def.name} · ${Math.round(inc.progress * 100)}% · ${inc.thermalStatus}` : 'Empty'}</div>${this.eggs.length && !inc.egg ? `<select data-egg-select="${inc.id}" style="width:100%;margin-top:5px;padding:5px;background:#172033;color:#fff;border:1px solid #fff3;border-radius:6px">${this.eggs.map((egg, i) => `<option value="${i}">${egg.def.name} egg</option>`).join('')}</select><button data-egg-place="${inc.id}" style="margin-top:5px;padding:4px 8px;border:0;border-radius:6px;background:#38bdf8;color:#07131f;font-weight:800;cursor:pointer">Place Egg</button>` : ''}</div>`).join('') || 'Build an Incubator to hatch eggs.'}`;
    else body = this._partyRef.map((p, i) => `<div style="display:flex;justify-content:space-between;padding:6px 8px;background:#fff1;border-radius:8px;margin-bottom:5px"><span>${(p.spec||p).name} ${'★'.repeat(p.stars||1)}</span><button data-cd="${i}" style="padding:4px 9px;border:none;border-radius:6px;background:#facc15;color:#111;font-weight:800;cursor:pointer">Condense</button></div>`).join('');
    this.modalEl.innerHTML = `<div style="display:flex;justify-content:space-between;margin-bottom:10px"><b>Ranch / Breeding / Condenser</b><button id="bm-x" style="background:none;border:none;color:#fff;cursor:pointer">✕</button></div><div style="display:flex;gap:6px;margin-bottom:10px">${btn('ranch','Ranch')}${btn('breed','Breeding')}${btn('condense','Condenser ★')}</div>${body}`;
    this.modalEl.querySelector('#bm-x').onclick = () => this.closePanel();
    this.modalEl.querySelectorAll('[data-bt]').forEach((b) => { b.onclick = () => { this.activeTab = b.dataset.bt; this._renderModal(); }; });
    this.modalEl.querySelectorAll('[data-cd]').forEach((b) => { b.onclick = () => this.condensePal(this._partyRef[Number(b.dataset.cd)], this._partyRef); });
    this.modalEl.querySelectorAll('[data-ranch-assign]').forEach((button) => { button.onclick = () => {
      const select = this.modalEl.querySelector(`[data-ranch-select="${button.dataset.ranchAssign}"]`);
      const pal = this._partyRef[Number(select?.value)];
      if (pal && this.assignToRanch(button.dataset.ranchAssign, pal, this._partyRef)) this._renderModal();
    }; });
    this.modalEl.querySelectorAll('[data-ranch-return]').forEach((button) => { button.onclick = () => {
      if (this._partyRef.length >= 6) { this.onNotify('Party is full. Return a Pal before taking one from the Ranch.', 'warn'); return; }
      const ranch = this.ranches.find((entry) => entry.id === button.dataset.ranchReturn), index = Number(button.dataset.occupant), occupant = ranch?.occupants[index];
      if (!occupant) return;
      this.scene.remove(occupant.rig.root); ranch.occupants.splice(index, 1); this._partyRef.push(occupant.palEntry); this._renderModal();
    }; });
    this.modalEl.querySelectorAll('[data-pair]').forEach((button) => { button.onclick = () => {
      const a = this.modalEl.querySelector(`[data-parent-a="${button.dataset.pair}"]`), b = this.modalEl.querySelector(`[data-parent-b="${button.dataset.pair}"]`);
      if (!this.assignBreedingPair(button.dataset.pair, this._partyRef[Number(a?.value)], this._partyRef[Number(b?.value)])) this.onNotify('Choose two different Pals for this pen.', 'warn');
      this._renderModal();
    }; });
    this.modalEl.querySelectorAll('[data-egg-place]').forEach((button) => { button.onclick = () => {
      const select = this.modalEl.querySelector(`[data-egg-select="${button.dataset.eggPlace}"]`);
      if (this.placeEggInIncubator(button.dataset.eggPlace, Number(select?.value))) this._renderModal();
    }; });
  }
}
