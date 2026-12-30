import * as THREE from 'three';
import { hardenInstancedMesh, instanceRepeatedMeshes } from './engineHardening.js';

export const BASE_STRUCTURES = {
  palbox:     { label: 'Base Palbox',    cost: { wood: 8, stone: 6 }, radius: 1.6 },
  storage:    { label: 'Storage Chest',  cost: { wood: 5, stone: 2 }, radius: 1.1 },
  feedbox:    { label: 'Feed Box',       cost: { wood: 4, stone: 0 }, radius: 1.0 },
  hotspring:  { label: 'Hot Spring',     cost: { wood: 4, stone: 8 }, radius: 2.2 },
  palbed:     { label: 'Pal Bed',        cost: { wood: 5, stone: 2 }, radius: 1.2 },
  furnace:    { label: 'Stone Furnace',  cost: { wood: 3, stone: 8 }, radius: 1.4 },
  crusher:    { label: 'Water Crusher',  cost: { wood: 6, stone: 6 }, radius: 1.5 },
  plantation: { label: 'Plantation Plot',cost: { wood: 5, stone: 2 }, radius: 1.9 },
  assembly:   { label: 'Assembly Bench', cost: { wood: 8, ingot: 4 }, radius: 1.8 }
};

function structureColliders(type, x, y, z) {
  if (type === 'hotspring') {
    return Array.from({ length: 12 }, (_, i) => {
      const angle = (i / 12) * Math.PI * 2;
      return { x: x + Math.cos(angle) * 1.85, z: z + Math.sin(angle) * 1.85, radius: 0.48, minY: y, maxY: y + 0.82, kind: 'base-rock' };
    });
  }
  const shape = {
    palbox: [1.08, 2.7], storage: [0.94, 0.9], feedbox: [0.96, 0.68],
    palbed: [0, 0], furnace: [1.18, 3.35], crusher: [1.18, 1.5],
    plantation: [0, 0], assembly: [1.72, 1.7]
  }[type] || [1, 1.8];
  const [radius, height] = shape;
  return radius > 0 ? [{ x, z, radius, minY: y, maxY: y + height, kind: `base-${type}` }] : [];
}

export class BaseManager {
  constructor(scene, getTerrainHeight, { buildPalRig, resolvePal, canPlaceStructure, onNotify, onDeposit, onBuild, onDeploy, onRefine, onHarvest, onBuildSpecial } = {}) {
    this.scene = scene; this.getY = getTerrainHeight; this.buildPalRig = buildPalRig;
    this.resolvePal = resolvePal || (() => null);
    this.canPlaceStructure = canPlaceStructure || (() => true);
    this.onNotify = onNotify || (() => {}); this.onDeposit = onDeposit || (() => {});
    this.onBuild = onBuild || (() => {}); this.onDeploy = onDeploy || (() => {});
    this.onRefine = onRefine || (() => {}); this.onHarvest = onHarvest || (() => {});
    this.onBuildSpecial = onBuildSpecial || null;
    this.storage = { wood: 14, stone: 12, ore: 6, ingot: 2, paldium: 4, fiber: 6, berry: 8, wheat: 4, meal: 3, sphere: 6, mega: 1, ammo: 8 };
    this.structures = []; this.droppedItems = []; this.workers = []; this.maxWorkers = 10;
    this._nextId = 1; this.time = 0; this.panelOpen = false; this.partyRef = null;
    this._dropGeo = new THREE.BoxGeometry(0.45, 0.38, 0.45);
    this._dropMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, flatShading: true });
    this._dropDummy = new THREE.Object3D(); this._dropBatch = null; this._dropCapacity = 0;
    this._buildUI();
  }

  loadForWorld(storage = {}, structures = [], workers = []) {
    for (const worker of this.workers) this.scene.remove(worker.rig.root);
    for (const structure of this.structures) this.scene.remove(structure.mesh);
    this.workers.length = 0; this.structures.length = 0; this.droppedItems.length = 0; this._nextId = 1;
    this._syncDroppedItemBatch();
    this.storage = { ...this.storage, ...(storage && typeof storage === 'object' ? storage : {}) };
    for (const saved of Array.isArray(structures) ? structures : []) {
      if (!BASE_STRUCTURES[saved?.type] || !Number.isFinite(saved.x) || !Number.isFinite(saved.z)) continue;
      const st = this.placeStructure(saved.type, saved.x, saved.z, Number(saved.rotY) || 0, { charge: false });
      if (st) {
        if (saved.id) st.id = String(saved.id);
        if (saved.stage) st.stage = saved.stage;
        st.progress = Number(saved.progress) || 0; st.growTimer = Number(saved.growTimer) || 0;
      }
    }
    for (const saved of Array.isArray(workers) ? workers : []) {
      const palDef = this.resolvePal(saved?.typeId);
      if (!palDef || this.workers.length >= this.maxWorkers) continue;
      const x = Number(saved.x) || 0, z = Number(saved.z) || 0, y = this.getY(x, z);
      const rig = this.buildPalRig ? this.buildPalRig(palDef, { scaleOverride: 0.95 }) : { root: new THREE.Group(), update() {} };
      rig.root.position.set(x, y, z); this.scene.add(rig.root);
      const workToggles = Object.fromEntries(Object.keys(palDef.workSuitability || {}).map((wk) => [wk, saved.workToggles?.[wk] ?? true]));
      const carryOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
      carryOrb.position.set(0, 1.9, 0); carryOrb.visible = false; rig.root.add(carryOrb);
      this.workers.push({
        id: String(saved.id || `w_${this._nextId++}`), name: palDef.name, palDef, level: Number(saved.level) || 1,
        hp: Number(saved.hp) || palDef.baseStats.hp, maxHp: Number(saved.maxHp) || palDef.baseStats.hp,
        hunger: Number.isFinite(saved.hunger) ? saved.hunger : 92, san: Number.isFinite(saved.san) ? saved.san : 95,
        workToggles, rig, carryOrb, pos: new THREE.Vector3(x, y, z), yaw: Number(saved.yaw) || 0,
        state: 'IDLE', targetStruct: null, targetDrop: null, carrying: null, statusText: 'Idle', animTime: 0
      });
    }
    const savedIds = [...(Array.isArray(structures) ? structures : []), ...(Array.isArray(workers) ? workers : [])]
      .map((entry) => Number(String(entry?.id || '').match(/(\d+)$/)?.[1]) || 0);
    this._nextId = Math.max(this._nextId, ...savedIds.map((id) => id + 1));
    this._renderPanel();
  }

  exportForWorld() {
    return {
      storage: { ...this.storage },
      structures: this.structures.map(({ id, type, x, z, rotY, stage, progress, growTimer }) => ({ id, type, x, z, rotY, stage, progress, growTimer })),
      workers: this.workers.map((worker) => ({
        id: worker.id, typeId: worker.palDef.id, level: worker.level, hp: worker.hp, maxHp: worker.maxHp,
        hunger: worker.hunger, san: worker.san, x: worker.pos.x, z: worker.pos.z, yaw: worker.yaw, workToggles: { ...worker.workToggles }
      }))
    };
  }

  _createMesh(type) {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0xa6703c, roughness: 0.85, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.9, flatShading: true });
    const stone = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.88, flatShading: true });

    if (type === 'palbox') {
      const base = new THREE.Mesh(new THREE.BoxGeometry(2, 0.45, 1.4), stone); base.position.y = 0.22; g.add(base);
      const term = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 0.5), new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.45 })); term.position.y = 1.35; term.castShadow = true; g.add(term);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.9), new THREE.MeshBasicMaterial({ color: 0x38bdf8 })); scr.position.set(0, 1.65, 0.26); g.add(scr);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), new THREE.MeshBasicMaterial({ color: 0x67e8f9 })); gem.position.y = 2.85; gem.name = 'spinGem'; g.add(gem);
    } else if (type === 'storage') {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 1.0), wood); box.position.y = 0.45; box.castShadow = true; g.add(box);
      const band = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.14, 1.04), new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.7 })); band.position.y = 0.78; g.add(band);
    } else if (type === 'feedbox') {
      const tr = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 0.9), wood); tr.position.y = 0.28; tr.castShadow = true; g.add(tr);
      const fd = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.18, 0.68), new THREE.MeshStandardMaterial({ color: 0xf43f5e })); fd.position.y = 0.55; g.add(fd);
    } else if (type === 'hotspring') {
      const ringRockGeo = new THREE.DodecahedronGeometry(0.42, 0);
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; const rk = new THREE.Mesh(ringRockGeo, stone); rk.position.set(Math.cos(a) * 1.85, 0.28, Math.sin(a) * 1.85); g.add(rk); }
      const wt = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 0.2, 18), new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.35, transparent: true, opacity: 0.85 })); wt.position.y = 0.22; g.add(wt);
    } else if (type === 'palbed') {
      const rm = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.22, 7, 16), wood); rm.rotation.x = Math.PI / 2; rm.position.y = 0.2; g.add(rm);
      const pd = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1, 0.24, 12), new THREE.MeshStandardMaterial({ color: 0xa7f3d0 })); pd.position.y = 0.14; g.add(pd);
    } else if (type === 'furnace') {
      const bd = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.15, 2.2, 8), stone); bd.position.y = 1.1; bd.castShadow = true; g.add(bd);
      const mt = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.58, 0.4), new THREE.MeshBasicMaterial({ color: 0xff6200 })); mt.position.set(0, 0.52, 0.88); g.add(mt);
      const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.9, 7), stone); ch.position.y = 2.45; g.add(ch);
    } else if (type === 'crusher') {
      const tb = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1, 1, 10), dark); tb.position.y = 0.5; tb.castShadow = true; g.add(tb);
      const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 0.4, 8), stone); wh.rotation.z = Math.PI / 2; wh.position.y = 1.05; wh.name = 'wheel'; g.add(wh);
    } else if (type === 'plantation') {
      const fr = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.26, 2.4), dark); fr.position.y = 0.13; g.add(fr);
      const sl = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.28, 2.1), new THREE.MeshStandardMaterial({ color: 0x4b2e19 })); sl.position.y = 0.14; g.add(sl);
      const cr = new THREE.Group(); cr.name = 'crops';
      const cropGeo = new THREE.ConeGeometry(0.22, 0.65, 5), cropMat = new THREE.MeshStandardMaterial({ color: 0x4ade80 });
      for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) { const s = new THREE.Mesh(cropGeo, cropMat); s.position.set(c * 0.85, 0.55, r * 0.62); cr.add(s); }
      cr.visible = false; g.add(cr);
    } else if (type === 'assembly') {
      const bt = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.95, 1.3), new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.55 })); bt.position.y = 0.48; bt.castShadow = true; g.add(bt);
      const ar = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.2, 0.35), new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.6 })); ar.position.set(-0.9, 1.35, 0); ar.name = 'press'; g.add(ar);
    }
    g.userData.gpuBatchStats = instanceRepeatedMeshes(g, { minInstances: 2, namePrefix: `Base ${type}` });
    return g;
  }

  placeStructure(type, x, z, rotY = 0, { charge = true } = {}) {
    const definition = BASE_STRUCTURES[type];
    if (!definition) { this.onNotify(`Unknown structure: ${type}`, 'error'); return null; }
    if (charge && !this.canPlaceStructure(type, x, z, definition.radius)) {
      this.onNotify(`There isn't enough clear ground for ${definition.label}.`, 'warn'); return null;
    }
    if (charge) {
      const missing = Object.entries(definition.cost || {}).find(([key, amount]) => (this.storage[key] || 0) < amount);
      if (missing) { this.onNotify(`Not enough ${missing[0]} to build ${definition.label}.`, 'warn'); return null; }
      for (const [key, amount] of Object.entries(definition.cost || {})) this.storage[key] = (this.storage[key] || 0) - amount;
    }
    const y = this.getY(x, z), mesh = this._createMesh(type);
    mesh.position.set(x, y, z); mesh.rotation.y = rotY; this.scene.add(mesh);
    const defs = { furnace: 'ingot', crusher: 'paldium', plantation: 'berry', assembly: 'mega' };
    const st = { id: `st_${this._nextId++}`, type, x, y, z, rotY, mesh, colliders: structureColliders(type, x, y, z), recipe: defs[type] || null, stage: type === 'plantation' ? 'PLANT' : 'IDLE', progress: 0, growTimer: 0, assignedWorkerId: null };
    this.structures.push(st);
    if (charge) this.onBuild(st);
    return st;
  }

  spawnDroppedItem(key, amount, x, z, hex = 0xfbbf24) {
    const y = this.getY(x, z);
    const drop = { id: `drop_${this._nextId++}`, key, amount, x, y, z, color: hex, claimedBy: null };
    this.droppedItems.push(drop); this._syncDroppedItemBatch(); return drop;
  }

  _ensureDroppedItemBatch(requiredCount) {
    if (this._dropBatch && this._dropCapacity >= requiredCount) return;
    const capacity = Math.max(32, 2 ** Math.ceil(Math.log2(Math.max(1, requiredCount))));
    if (this._dropBatch) { this.scene.remove(this._dropBatch); this._dropBatch.dispose?.(); }
    this._dropBatch = new THREE.InstancedMesh(this._dropGeo, this._dropMat, capacity);
    this._dropBatch.name = 'Base resource drops · GPU instances';
    this._dropBatch.castShadow = true; this._dropBatch.receiveShadow = true;
    this._dropBatch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._dropBatch.userData.gpuInstancePool = true;
    this._dropCapacity = capacity;
    this.scene.add(this._dropBatch);
  }

  _syncDroppedItemBatch() {
    const count = this.droppedItems.length;
    if (!count) {
      if (this._dropBatch) { this._dropBatch.count = 0; hardenInstancedMesh(this._dropBatch, 0); }
      return;
    }
    this._ensureDroppedItemBatch(count);
    this.droppedItems.forEach((drop, index) => {
      this._dropDummy.position.set(drop.x, drop.y + 0.25, drop.z);
      this._dropDummy.rotation.set(0, 0, 0); this._dropDummy.scale.setScalar(1); this._dropDummy.updateMatrix();
      this._dropBatch.setMatrixAt(index, this._dropDummy.matrix);
      this._dropBatch.setColorAt(index, new THREE.Color(drop.color));
    });
    hardenInstancedMesh(this._dropBatch, count);
  }

  _removeDroppedItem(drop) {
    const index = this.droppedItems.indexOf(drop);
    if (index < 0) return false;
    this.droppedItems.splice(index, 1); this._syncDroppedItemBatch();
    return true;
  }

  deployPalToBase(partyList, idx) {
    const entry = partyList[idx]; if (!entry || this.workers.length >= this.maxWorkers) return false;
    partyList.splice(idx, 1);
    const hub = this.structures.find((s) => s.type === 'palbox') || { x: 0, z: 0 };
    const sx = hub.x + (Math.random() - 0.5) * 4, sz = hub.z + (Math.random() - 0.5) * 4, sy = this.getY(sx, sz);
    const def = entry.spec || entry;
    const rig = this.buildPalRig ? this.buildPalRig(def, { scaleOverride: 0.95 }) : { root: new THREE.Group(), update() {} };
    rig.root.position.set(sx, sy, sz); this.scene.add(rig.root);
    const workToggles = {}; for (const wk of Object.keys(def.workSuitability || {})) workToggles[wk] = true;
    const carryOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    carryOrb.position.set(0, 1.9, 0); carryOrb.visible = false; rig.root.add(carryOrb);
    this.workers.push({ id: `w_${this._nextId++}`, name: def.name, palDef: def, level: entry.level || 1, hp: entry.hp ?? 80, maxHp: entry.maxHp ?? 80, hunger: entry.hunger ?? 92, san: entry.san ?? 95, workToggles, rig, carryOrb, pos: new THREE.Vector3(sx, sy, sz), yaw: 0, state: 'IDLE', targetStruct: null, targetDrop: null, carrying: null, statusText: 'Idle', animTime: Math.random() * 10 });
    this.onNotify(`${def.name} deployed to Base!`, 'success'); this.onDeploy(entry); if (this.panelOpen) this._renderPanel(); return true;
  }

  returnWorkerToParty(workerId, partyList) {
    const i = this.workers.findIndex((w) => w.id === workerId); if (i < 0 || partyList.length >= 6) return false;
    const w = this.workers[i];
    if (w.targetStruct) w.targetStruct.assignedWorkerId = null;
    if (w.targetDrop) w.targetDrop.claimedBy = null;
    this.scene.remove(w.rig.root); this.workers.splice(i, 1);
    partyList.push({ typeId: w.palDef.id, spec: w.palDef, level: w.level, hp: w.hp, maxHp: w.maxHp, hunger: w.hunger, san: w.san });
    this.onNotify(`${w.name} returned to Party.`, 'info'); if (this.panelOpen) this._renderPanel(); return true;
  }

  _canDo(w, wk) { return Boolean(w.workToggles[wk] && (w.palDef.workSuitability?.[wk] || 0) > 0); }
  _speed(w, wk) { const s = w.palDef.workSuitability?.[wk] || 1; return (0.75 + s * 0.38) * (w.hunger < 20 || w.san < 20 ? 0.55 : (w.san > 80 ? 1.2 : 1)); }
  _nearest(pos, fn) { let b = null, bd = Infinity; for (const s of this.structures) if (fn(s)) { const d = Math.hypot(s.x - pos.x, s.z - pos.z); if (d < bd) { bd = d; b = s; } } return b; }
  _move(w, tx, tz, spd, dt) { const dx = tx - w.pos.x, dz = tz - w.pos.z, d = Math.hypot(dx, dz); if (d < 0.1) return 0; const st = Math.min(d, spd * dt); w.pos.x += (dx / d) * st; w.pos.z += (dz / d) * st; w.yaw = Math.atan2(dx, dz); return d; }

  update(dt) {
    this.time += dt;
    for (const st of this.structures) {
      if (st.type === 'palbox') { const g = st.mesh.getObjectByName('spinGem'); if (g) g.rotation.y += dt * 1.5; }
      else if (st.type === 'crusher' && st.assignedWorkerId) { const wh = st.mesh.getObjectByName('wheel'); if (wh) wh.rotation.x += dt * 3; }
      else if (st.type === 'assembly' && st.assignedWorkerId) { const pr = st.mesh.getObjectByName('press'); if (pr) pr.position.y = 1.28 + Math.sin(this.time * 8) * 0.18; }
      else if (st.type === 'plantation') {
        const cr = st.mesh.getObjectByName('crops');
        if (st.stage === 'GROW') { st.growTimer += dt; if (cr) { cr.visible = true; cr.scale.setScalar(0.35 + Math.min(1, st.growTimer / 7) * 0.75); } if (st.growTimer >= 7) { st.stage = 'HARVEST'; st.progress = 0; } }
        else if (st.stage === 'PLANT' && cr) cr.visible = false;
      }
    }

    for (const w of this.workers) {
      w.animTime += dt; const spd = (w.palDef.baseStats?.speed || 5.2) * 1.05; let moving = false;
      w.hunger = Math.max(0, w.hunger - (w.state === 'WORK' ? 0.95 : 0.25) * dt);
      if (w.state === 'WORK') w.san = Math.max(0, w.san - 0.75 * dt);

      if (w.hunger < 28 && !['EATING', 'HAUL_DROP'].includes(w.state)) {
        const fb = this._nearest(w.pos, (s) => s.type === 'feedbox');
        if (fb && (this.storage.meal > 0 || this.storage.berry > 0)) { if (w.targetStruct) w.targetStruct.assignedWorkerId = null; w.targetStruct = fb; w.state = 'EATING'; }
      }
      if (w.san < 28 && !['RESTING', 'EATING', 'HAUL_DROP'].includes(w.state)) {
        const rs = this._nearest(w.pos, (s) => s.type === 'hotspring') || this._nearest(w.pos, (s) => s.type === 'palbed');
        if (rs) { if (w.targetStruct) w.targetStruct.assignedWorkerId = null; w.targetStruct = rs; w.state = 'RESTING'; }
      }

      if (w.state === 'EATING') {
        const fb = w.targetStruct; if (!fb) { w.state = 'IDLE'; continue; }
        moving = this._move(w, fb.x, fb.z, spd, dt) > 1.7; w.statusText = 'Going to Feed Box';
        if (!moving) {
          if (this.storage.meal > 0) { this.storage.meal--; w.hunger = Math.min(100, w.hunger + 75); w.san = Math.min(100, w.san + 25); }
          else if (this.storage.berry > 0) { this.storage.berry--; w.hunger = Math.min(100, w.hunger + 45); }
          w.targetStruct = null; w.state = 'IDLE';
        }
      } else if (w.state === 'RESTING') {
        const rs = w.targetStruct; if (!rs) { w.state = 'IDLE'; continue; }
        moving = this._move(w, rs.x, rs.z, spd, dt) > 1.8;
        if (!moving) { w.san = Math.min(100, w.san + (rs.type === 'hotspring' ? 14 : 8) * dt); w.statusText = `Resting (${Math.round(w.san)}% SAN)`; if (w.san >= 88) { w.targetStruct = null; w.state = 'IDLE'; } }
      } else if (w.state === 'HAUL_PICK') {
        const dr = w.targetDrop; if (!dr) { w.state = 'IDLE'; continue; }
        moving = this._move(w, dr.x, dr.z, spd * 1.1, dt) > 1.3; w.statusText = `Picking ${dr.key}`;
        if (!moving) { this._removeDroppedItem(dr); w.carrying = { key: dr.key, amount: dr.amount }; w.targetDrop = null; w.carryOrb.visible = true; w.state = 'HAUL_DROP'; }
      } else if (w.state === 'HAUL_DROP') {
        const ch = this._nearest(w.pos, (s) => s.type === 'storage') || this._nearest(w.pos, (s) => s.type === 'palbox');
        if (!ch || !w.carrying) { w.carryOrb.visible = false; w.carrying = null; w.state = 'IDLE'; continue; }
        moving = this._move(w, ch.x, ch.z, spd * 1.1, dt) > 1.8; w.statusText = `Hauling ${w.carrying.key}`;
        if (!moving) { this.storage[w.carrying.key] = (this.storage[w.carrying.key] || 0) + w.carrying.amount; this.onDeposit(w.carrying.key, w.carrying.amount); w.carrying = null; w.carryOrb.visible = false; w.state = 'IDLE'; }
      } else if (w.state === 'WALK') {
        const st = w.targetStruct; if (!st) { w.state = 'IDLE'; continue; }
        moving = this._move(w, st.x, st.z, spd, dt) > 2; if (!moving) w.state = 'WORK';
      } else if (w.state === 'WORK') {
        const st = w.targetStruct; if (!st) { w.state = 'IDLE'; continue; }
        w.yaw = Math.atan2(st.x - w.pos.x, st.z - w.pos.z);
        this._work(w, st, dt);
      } else {
        w.statusText = 'Idle';
        this._assignIdle(w);
      }

      w.pos.y = this.getY(w.pos.x, w.pos.z); w.rig.root.position.copy(w.pos); w.rig.root.rotation.y = w.yaw;
      w.rig.update(dt, w.animTime, moving);
    }
    if (this.panelOpen) this._renderRows();
  }

  _assignIdle(w) {
    const st = this._nearest(w.pos, (s) => {
      if (s.assignedWorkerId && s.assignedWorkerId !== w.id) return false;
      if (s.type === 'furnace' && this._canDo(w, 'kindling')) return (s.recipe === 'ingot' && this.storage.ore >= 2) || (s.recipe === 'meal' && this.storage.berry >= 2 && this.storage.wheat >= 1);
      if (s.type === 'crusher' && this._canDo(w, 'watering')) return (s.recipe === 'paldium' && this.storage.stone >= 2) || (s.recipe === 'fiber' && this.storage.wood >= 2);
      if (s.type === 'assembly' && this._canDo(w, 'handiwork')) return (s.recipe === 'sphere' && this.storage.wood >= 2 && this.storage.paldium >= 2) || (s.recipe === 'mega' && this.storage.ingot >= 2 && this.storage.paldium >= 4);
      if (s.type === 'plantation') return (s.stage === 'PLANT' && this._canDo(w, 'planting')) || (s.stage === 'WATER' && this._canDo(w, 'watering')) || (s.stage === 'HARVEST' && this._canDo(w, 'gathering'));
      return false;
    });
    if (st) { st.assignedWorkerId = w.id; w.targetStruct = st; w.state = 'WALK'; return; }
    if (this._canDo(w, 'transporting')) {
      const dr = this.droppedItems.find((d) => !d.claimedBy);
      if (dr) { dr.claimedBy = w.id; w.targetDrop = dr; w.state = 'HAUL_PICK'; }
    }
  }

  _work(w, st, dt) {
    if (st.type === 'furnace') {
      st.progress += (dt / 4.2) * this._speed(w, 'kindling'); w.statusText = `Smelting ${Math.min(100, Math.round(st.progress * 100))}%`;
      if (st.progress >= 1) { st.progress = 0; if (st.recipe === 'ingot' && this.storage.ore >= 2) { this.storage.ore -= 2; this.storage.ingot += 1; this.onRefine('ingot', 1); } else if (st.recipe === 'meal' && this.storage.berry >= 2 && this.storage.wheat >= 1) { this.storage.berry -= 2; this.storage.wheat -= 1; this.storage.meal += 2; } st.assignedWorkerId = null; w.targetStruct = null; w.state = 'IDLE'; }
    } else if (st.type === 'crusher') {
      st.progress += (dt / 3.8) * this._speed(w, 'watering'); w.statusText = `Crushing ${Math.min(100, Math.round(st.progress * 100))}%`;
      if (st.progress >= 1) { st.progress = 0; if (st.recipe === 'paldium' && this.storage.stone >= 2) { this.storage.stone -= 2; this.storage.paldium += 2; this.onRefine('paldium', 2); } else if (st.recipe === 'fiber' && this.storage.wood >= 2) { this.storage.wood -= 2; this.storage.fiber += 4; } st.assignedWorkerId = null; w.targetStruct = null; w.state = 'IDLE'; }
    } else if (st.type === 'assembly') {
      st.progress += (dt / 4.6) * this._speed(w, 'handiwork'); w.statusText = `Assembling ${Math.min(100, Math.round(st.progress * 100))}%`;
      if (st.progress >= 1) { st.progress = 0; if (st.recipe === 'sphere' && this.storage.wood >= 2 && this.storage.paldium >= 2) { this.storage.wood -= 2; this.storage.paldium -= 2; this.storage.sphere += 1; } else if (st.recipe === 'mega' && this.storage.ingot >= 2 && this.storage.paldium >= 4) { this.storage.ingot -= 2; this.storage.paldium -= 4; this.storage.mega += 1; } st.assignedWorkerId = null; w.targetStruct = null; w.state = 'IDLE'; }
    } else if (st.type === 'plantation') {
      const wk = st.stage === 'PLANT' ? 'planting' : (st.stage === 'WATER' ? 'watering' : 'gathering');
      if (!this._canDo(w, wk)) { st.assignedWorkerId = null; w.targetStruct = null; w.state = 'IDLE'; return; }
      st.progress += (dt / 3.2) * this._speed(w, wk); w.statusText = `${st.stage} ${Math.min(100, Math.round(st.progress * 100))}%`;
      if (st.progress >= 1) { st.progress = 0; if (st.stage === 'PLANT') st.stage = 'WATER'; else if (st.stage === 'WATER') { st.stage = 'GROW'; st.growTimer = 0; } else if (st.stage === 'HARVEST') { st.stage = 'PLANT'; this.onHarvest(st.recipe, 3); this.spawnDroppedItem(st.recipe, 3, st.x + 1.8, st.z, st.recipe === 'berry' ? 0xf43f5e : 0xfde047); } st.assignedWorkerId = null; w.targetStruct = null; w.state = 'IDLE'; }
    }
  }

  _buildUI() {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:34;width:720px;max-width:95vw;max-height:82vh;overflow-y:auto;padding:20px;border-radius:18px;color:#f4f7fb;display:none;background:rgba(11,17,27,0.94);backdrop-filter:blur(16px);border:1px solid rgba(255,255,255,0.18);font-family:system-ui';
    el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><div><b style="font-size:18px">Base Palbox &amp; Colony Manager</b><div id="pb-s" style="font-size:11px;color:#7dd3fc"></div></div><button id="pb-x" style="background:none;border:none;color:#cbd5e1;font-size:18px;cursor:pointer">✕</button></div><div style="display:grid;grid-template-columns:220px 1fr;gap:12px"><div id="pb-p" style="display:flex;flex-direction:column;gap:6px"></div><div id="pb-w" style="display:flex;flex-direction:column;gap:8px"></div></div>`;
    document.body.appendChild(el); this.panelEl = el;
    el.querySelector('#pb-x').onclick = () => this.closePanel();
  }
  openPanel(partyList, playerPos = null) { this.partyRef = partyList; this.buildPos = playerPos; this.panelOpen = true; this.panelEl.style.display = 'block'; this._renderPanel(); }
  closePanel() { this.panelOpen = false; this.panelEl.style.display = 'none'; }
  _renderPanel() {
    const s = this.storage;
    this.panelEl.querySelector('#pb-s').textContent = `Wood ${s.wood} · Stone ${s.stone} · Ore ${s.ore} · Ingot ${s.ingot} · Paldium ${s.paldium} · Meal ${s.meal} · Mega ${s.mega}`;
    const pBox = this.panelEl.querySelector('#pb-p'); pBox.innerHTML = '';
    (this.partyRef || []).forEach((p, idx) => {
      const r = document.createElement('div'); r.style.cssText = 'display:flex;justify-content:space-between;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.06);font-size:11.5px';
      r.innerHTML = `<b>${(p.spec || p).name}</b>`; const b = document.createElement('button'); b.textContent = 'Deploy';
      b.style.cssText = 'padding:3px 8px;border:none;border-radius:6px;background:#34d399;color:#05201a;font-weight:800;cursor:pointer';
      b.onclick = () => this.deployPalToBase(this.partyRef, idx); r.appendChild(b); pBox.appendChild(r);
    });
    const title = document.createElement('b'); title.textContent = 'Build'; title.style.cssText = 'margin-top:8px;color:#7dd3fc'; pBox.appendChild(title);
    for (const [type, def] of Object.entries(BASE_STRUCTURES)) {
      if (type === 'palbox') continue;
      const cost = Object.entries(def.cost).map(([k, v]) => `${v} ${k}`).join(' · ');
      const b = document.createElement('button'); b.textContent = `${def.label} · ${cost}`;
      b.style.cssText = 'padding:6px 8px;border:1px solid #ffffff22;border-radius:7px;background:#ffffff0b;color:#e2e8f0;text-align:left;font-size:10px;cursor:pointer';
      b.onclick = () => {
        const hub = this.structures.find((s) => s.type === 'palbox') || { x: this.buildPos?.x || 0, z: this.buildPos?.z || 0 };
        const angle = (this.structures.length * 2.399) % (Math.PI * 2), radius = 5 + Math.floor(this.structures.length / 6) * 3;
        const placed = this.placeStructure(type, hub.x + Math.cos(angle) * radius, hub.z + Math.sin(angle) * radius);
        if (placed) this._renderPanel();
      };
      pBox.appendChild(b);
    }
    if (this.onBuildSpecial) {
      const specialTitle = document.createElement('b'); specialTitle.textContent = 'Breeding'; specialTitle.style.cssText = 'margin-top:8px;color:#f9a8d4'; pBox.appendChild(specialTitle);
      for (const [type, label] of [['ranch', 'Ranch'], ['breedingPen', 'Breeding Pen'], ['incubator', 'Incubator'], ['condenser', 'Condenser']]) {
        const b = document.createElement('button'); b.textContent = `${label} · Build`;
        b.style.cssText = 'padding:6px 8px;border:1px solid #f472b544;border-radius:7px;background:#f472f50e;color:#fbcfe8;text-align:left;font-size:10px;cursor:pointer';
        b.onclick = () => { if (this.onBuildSpecial(type)) this._renderPanel(); };
        pBox.appendChild(b);
      }
    }
    this._renderRows();
  }
  _renderRows() {
    const wBox = this.panelEl.querySelector('#pb-w'); wBox.innerHTML = '';
    for (const w of this.workers) {
      const c = document.createElement('div'); c.style.cssText = 'padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.07);font-size:11.5px';
      c.innerHTML = `<div style="display:flex;justify-content:space-between;margin-bottom:4px"><b>${w.name} (${w.statusText})</b><button data-ret="${w.id}" style="padding:2px 8px;border-radius:6px;border:1px solid #fff3;background:#fff1;color:#fff;cursor:pointer">← Party</button></div><div style="font-size:10px;color:#cbd5e1;margin-bottom:5px">Hunger ${Math.round(w.hunger)}% · SAN ${Math.round(w.san)}%</div>`;
      c.querySelector('[data-ret]').onclick = () => this.returnWorkerToParty(w.id, this.partyRef || []);
      const tg = document.createElement('div'); tg.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px';
      for (const wk of Object.keys(w.workToggles)) {
        const on = w.workToggles[wk], pill = document.createElement('button'); pill.textContent = `${wk}:${on ? 'ON' : 'OFF'}`;
        pill.style.cssText = `padding:2px 6px;border-radius:999px;border:1px solid ${on ? '#34d399' : '#475569'};background:${on ? '#34d3992e' : 'transparent'};color:${on ? '#a7f3d0' : '#94a3b8'};font-size:9.5px;cursor:pointer`;
        pill.onclick = () => { w.workToggles[wk] = !w.workToggles[wk]; this._renderRows(); }; tg.appendChild(pill);
      }
      c.appendChild(tg); wBox.appendChild(c);
    }
  }
}
