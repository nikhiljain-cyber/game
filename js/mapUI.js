import * as THREE from 'three';

const MAP_SAVE_KEY = 'palcraft_map_v1';
export const DEFAULT_WAYSTONES = [
  { id: 'ws_meadow',   name: 'Meadow Sanctum Waystone', x: 12,    z: -14,   biome: 'meadow', unlockedByDefault: true },
  { id: 'ws_arch',     name: 'Meadow Tower Gate',       x: 34,    z: -332,  biome: 'meadow' },
  { id: 'ws_autumn',   name: 'Autumn Citadel Waystone', x: -2120, z: -655,  biome: 'autumn' },
  { id: 'ws_desert',   name: 'Sunscorch Dune Waystone', x: 2395,  z: 2125,  biome: 'desert' },
  { id: 'ws_volcanic', name: 'Obsidian Rim Waystone',   x: 2920,  z: -2420, biome: 'volcanic' },
  { id: 'ws_tundra',   name: 'Glacial Crown Waystone',  x: -2725, z: -2825, biome: 'tundra' },
  { id: 'ws_ruins',    name: 'Sunken Tide Waystone',    x: 24,    z: 4830,  biome: 'ruins' },
  { id: 'ws_harbor',   name: 'Southern Cove Waystone',  x: -410,  z: 4680,  biome: 'ruins' }
];
const BIOME_COLS = { meadow: [92,178,86], autumn: [194,128,56], desert: [224,198,142], volcanic: [82,58,58], tundra: [222,236,248], ruins: [146,178,172] };

export class MapNavigationSystem {
  constructor(scene, { worldSize = 12288, getTerrainHeight, getDominantBiome, towers = [], alphas = [], tablets = [], onTeleport, onUnlock, onNotify } = {}) {
    this.scene = scene; this.worldSize = worldSize; this.getY = getTerrainHeight; this.getBiome = getDominantBiome;
    this.towers = towers; this.alphas = alphas; this.tablets = tablets;
    this.onTeleport = onTeleport || (() => {}); this.onUnlock = onUnlock || (() => {}); this.onNotify = onNotify || (() => {});
    this.worldId = 'default'; this.state = this._load(); this.waystoneNodes = []; this.mapOpen = false;
    this.zoom = 1.15; this.panX = 0; this.panY = 0; this.drag = false; this.moved = false; this.lm = { x: 0, y: 0 };
    this._lastFog = new THREE.Vector3(99999, 0, 99999); this._compassAcc = 0;
    this._bakeMap(512); this._initFog(256); this._spawnWaystones(); this._buildUI();
  }

  _load() {
    const def = DEFAULT_WAYSTONES.filter((w) => w.unlockedByDefault).map((w) => w.id);
    try {
      const r = localStorage.getItem(`${MAP_SAVE_KEY}_${this.worldId}`) || (this.worldId === 'default' ? localStorage.getItem(MAP_SAVE_KEY) : null);
      if (r) { const p = JSON.parse(r); p.unlockedWaystones = Array.from(new Set([...(p.unlockedWaystones || []), ...def])); return p; }
    } catch {}
    return { unlockedWaystones: def, customPins: [], revealedCells: [] };
  }
  _save() { try { localStorage.setItem(`${MAP_SAVE_KEY}_${this.worldId}`, JSON.stringify(this.state)); } catch {} }

  loadForWorld(saved, worldId = 'default') {
    this.worldId = worldId || 'default';
    const defaultWaystones = DEFAULT_WAYSTONES.filter((w) => w.unlockedByDefault).map((w) => w.id);
    const stored = saved && typeof saved === 'object' ? structuredClone(saved) : this._load();
    this.state = {
      unlockedWaystones: Array.from(new Set([...(stored.unlockedWaystones || []), ...defaultWaystones])),
      customPins: Array.isArray(stored.customPins) ? stored.customPins : [],
      revealedCells: Array.isArray(stored.revealedCells) ? stored.revealedCells : []
    };
    for (const node of this.waystoneNodes) {
      node.unlocked = this.state.unlockedWaystones.includes(node.data.id);
      node.crystal.material.color.setHex(node.unlocked ? 0x38bdf8 : 0x64748b);
      node.light.intensity = node.unlocked ? 2.5 : 0;
    }
    this._initFog(256); this._lastFog.set(99999, 0, 99999); this._save();
  }

  exportForWorld() { return structuredClone(this.state); }

  _bakeMap(sz) {
    const c = document.createElement('canvas'); c.width = c.height = sz;
    const ctx = c.getContext('2d'), img = ctx.createImageData(sz, sz);
    for (let py = 0; py < sz; py++) for (let px = 0; px < sz; px++) {
      const wx = (px / sz - 0.5) * this.worldSize, wz = (py / sz - 0.5) * this.worldSize, y = this.getY(wx, wz);
      const sh = Math.max(-28, Math.min(28, ((y - this.getY(wx + 24, wz)) + (y - this.getY(wx, wz + 24))) * 1.1));
      const i = (py * sz + px) * 4; let r, g, b;
      if (y <= 0) { const d = Math.min(1, Math.abs(y) / 22); r = 34 - d * 18; g = 148 - d * 64; b = 204 - d * 45; }
      else if (y < 2.5) { r = 228; g = 208; b = 152; }
      else { const col = BIOME_COLS[this.getBiome(wx, wz, y)?.key || 'meadow']; r = col[0] + sh; g = col[1] + sh; b = col[2] + sh; }
      img.data[i] = Math.max(0, Math.min(255, r)); img.data[i+1] = Math.max(0, Math.min(255, g)); img.data[i+2] = Math.max(0, Math.min(255, b)); img.data[i+3] = 255;
    }
    ctx.putImageData(img, 0, 0); this.worldMapCanvas = c;
  }

  _initFog(sz) {
    const c = document.createElement('canvas'); c.width = c.height = sz;
    const ctx = c.getContext('2d'); ctx.fillStyle = 'rgba(8,13,22,0.92)'; ctx.fillRect(0, 0, sz, sz);
    this.fogCanvas = c; this.fogCtx = ctx;
    for (const cell of this.state.revealedCells) { const [gx, gz] = cell.split(',').map(Number); this._punchFog(gx, gz, 10, false); }
  }
  _punchFog(px, py, r, rec = true) {
    const ctx = this.fogCtx; ctx.save(); ctx.globalCompositeOperation = 'destination-out';
    const g = ctx.createRadialGradient(px, py, r * 0.45, px, py, r); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    if (rec) { const k = `${Math.round(px)},${Math.round(py)}`; if (!this.state.revealedCells.includes(k)) { this.state.revealedCells.push(k); this._save(); } }
  }

  _spawnWaystones() {
    const sm = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85, flatShading: true });
    for (const ws of DEFAULT_WAYSTONES) {
      const un = this.state.unlockedWaystones.includes(ws.id), y = this.getY(ws.x, ws.z), g = new THREE.Group();
      const b = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.9, 0.7, 6), sm); b.position.y = 0.35; g.add(b);
      const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.82, 4.2, 6), sm); ob.position.y = 2.6; g.add(ob);
      const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), new THREE.MeshBasicMaterial({ color: un ? 0x38bdf8 : 0x64748b })); cr.position.y = 5.45; g.add(cr);
      const lt = new THREE.PointLight(0x38bdf8, un ? 2.5 : 0, 14); lt.position.y = 5.5; g.add(lt);
      g.position.set(ws.x, y, ws.z); this.scene.add(g); this.waystoneNodes.push({ data: ws, group: g, crystal: cr, light: lt, unlocked: un });
    }
  }

  interactWaystone(pos, r = 5.2) {
    for (const n of this.waystoneNodes) if (pos.distanceTo(n.group.position) <= r) {
      if (!n.unlocked) { n.unlocked = true; n.crystal.material.color.setHex(0x38bdf8); n.light.intensity = 2.5; this.state.unlockedWaystones.push(n.data.id); this._save(); this.onUnlock(n.data); this.onNotify(`Waystone Unlocked: ${n.data.name}!`, 'success'); }
      else this.onNotify(`${n.data.name} ([M] to Fast Travel)`, 'info');
      return n.data;
    }
    return null;
  }

  _fastTravel(tx, tz, label) {
    this.toggleWorldMap(false); this.dissolveEl.style.opacity = '1';
    setTimeout(() => { this.onTeleport({ x: tx, y: Math.max(1.5, this.getY(tx, tz)) + 1, z: tz, label }); this.onNotify(`Fast Traveled to ${label}`, 'info'); setTimeout(() => { this.dissolveEl.style.opacity = '0'; }, 220); }, 340);
  }

  _buildUI() {
    this.dissolveEl = document.createElement('div');
    this.dissolveEl.style.cssText = 'position:fixed;inset:0;z-index:50;pointer-events:none;background:#070d16;opacity:0;transition:opacity 0.3s';
    document.body.appendChild(this.dissolveEl);

    const cp = document.createElement('div');
    cp.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:12;width:390px;max-width:74vw;height:38px;border-radius:999px;overflow:hidden;background:rgba(12,18,28,0.7);backdrop-filter:blur(10px);border:1px solid #fff2;pointer-events:none';
    cp.innerHTML = `<div id="sc-t" style="position:relative;width:100%;height:100%"></div><div style="position:absolute;top:0;left:50%;transform:translateX(-50%);width:2px;height:8px;background:#fbbf24"></div>`;
    document.body.appendChild(cp); this.compassTrack = cp.querySelector('#sc-t');

    const mw = document.createElement('div');
    mw.style.cssText = 'position:fixed;top:14px;right:14px;z-index:12;width:162px;height:162px;padding:4px;border-radius:18px;background:rgba(12,18,28,0.72);border:1.5px solid #fff3';
    mw.innerHTML = `<canvas id="cm-c" width="154" height="154" style="width:100%;height:100%;border-radius:14px;display:block"></canvas>`;
    document.body.appendChild(mw); this.miniCtx = mw.querySelector('#cm-c').getContext('2d');

    const mm = document.createElement('div');
    mm.style.cssText = 'position:fixed;inset:0;z-index:35;display:none;align-items:center;justify-content:center;background:rgba(6,10,18,0.84);backdrop-filter:blur(12px);font-family:system-ui;color:#fff';
    mm.innerHTML = `<div style="width:min(860px,94vw);height:min(700px,88vh);border-radius:20px;background:#0c131f;border:1px solid #fff3;display:flex;flex-direction:column;overflow:hidden"><div style="padding:12px 18px;display:flex;justify-content:space-between;border-bottom:1px solid #fff2;font-size:13px"><b>World Map (12 km) · Click Waystone to Travel · Right-Click Pin</b><button id="wm-x" style="padding:4px 10px;border-radius:7px;border:1px solid #fff3;background:#fff1;color:#fff;cursor:pointer">Close [M]</button></div><canvas id="wm-c" style="flex:1;width:100%;height:100%;display:block;cursor:grab"></canvas></div>`;
    document.body.appendChild(mm); this.mapModal = mm; this.mapCanvas = mm.querySelector('#wm-c'); this.mapCtx = this.mapCanvas.getContext('2d');
    mm.querySelector('#wm-x').onclick = () => this.toggleWorldMap(false);

    const cv = this.mapCanvas; cv.oncontextmenu = (e) => e.preventDefault();
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = Math.max(0.75, Math.min(5.5, this.zoom * (e.deltaY < 0 ? 1.15 : 0.87))); }, { passive: false });
    cv.onmousedown = (e) => {
      if (e.button === 0) { this.drag = true; this.moved = false; this.lm = { x: e.clientX, y: e.clientY }; }
      else if (e.button === 2) { const w = this._toWorld(e.clientX, e.clientY); const idx = this.state.customPins.findIndex((p) => Math.hypot(p.x - w.x, p.z - w.z) < 280 / this.zoom); if (idx >= 0) this.state.customPins.splice(idx, 1); else this.state.customPins.push({ id: `pin_${Date.now()}`, x: Math.round(w.x), z: Math.round(w.z) }); this._save(); }
    };
    window.addEventListener('mousemove', (e) => { if (!this.mapOpen || !this.drag) return; const dx = e.clientX - this.lm.x, dy = e.clientY - this.lm.y; if (Math.hypot(dx, dy) > 3) this.moved = true; this.panX += dx; this.panY += dy; this.lm = { x: e.clientX, y: e.clientY }; });
    window.addEventListener('mouseup', (e) => {
      if (!this.mapOpen || !this.drag) return; this.drag = false;
      if (e.button === 0 && !this.moved) {
        const w = this._toWorld(e.clientX, e.clientY), hr = 320 / this.zoom;
        for (const n of this.waystoneNodes) if (n.unlocked && Math.hypot(n.data.x - w.x, n.data.z - w.z) < hr) { this._fastTravel(n.data.x + 3, n.data.z + 3, n.data.name); return; }
        for (const b of this._bases || []) if (Math.hypot(b.x - w.x, b.z - w.z) < hr) { this._fastTravel(b.x + 3, b.z + 3, 'Base Palbox'); return; }
      }
    });
  }

  _toWorld(cx, cy) {
    const r = this.mapCanvas.getBoundingClientRect(), sz = Math.min(r.width, r.height) * 0.92 * this.zoom;
    return { x: ((cx - r.left - (r.width * 0.5 + this.panX)) / sz) * this.worldSize, z: ((cy - r.top - (r.height * 0.5 + this.panY)) / sz) * this.worldSize };
  }

  toggleWorldMap(force) { this.mapOpen = typeof force === 'boolean' ? force : !this.mapOpen; this.mapModal.style.display = this.mapOpen ? 'flex' : 'none'; if (this.mapOpen) document.exitPointerLock?.(); }

  update(dt, playerPos, camYaw, { bases = [], wildPals = [], resources = [] } = {}) {
    this._bases = bases;
    if (playerPos.distanceTo(this._lastFog) >= 60) { this._lastFog.copy(playerPos); const fs = this.fogCanvas.width; this._punchFog((playerPos.x / this.worldSize + 0.5) * fs, (playerPos.z / this.worldSize + 0.5) * fs, 10, true); }
    for (const n of this.waystoneNodes) n.crystal.rotation.y += dt * 1.3;

    // Throttled 20 Hz Sky-Compass DOM update
    this._compassAcc += dt;
    if (this._compassAcc >= 0.05) {
      this._compassAcc = 0; const w = 390, ppr = w / (Math.PI * 1.1);
      const norm = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
      let html = '';
      for (const [ang, lbl, col] of [[0,'N','#f87171'],[-Math.PI/2,'E','#fff'],[Math.PI,'S','#fff'],[Math.PI/2,'W','#fff']]) {
        const d = norm(ang - camYaw); if (Math.abs(d) > 1.7) continue;
        html += `<span style="position:absolute;top:11px;left:${w*0.5 - d*ppr}px;transform:translateX(-50%);font:800 11px sans-serif;color:${col}">${lbl}</span>`;
      }
      for (const p of this.state.customPins) {
        const dx = p.x - playerPos.x, dz = p.z - playerPos.z, d = norm(Math.atan2(-dx, -dz) - camYaw);
        if (Math.abs(d) > 1.6) continue;
        html += `<span style="position:absolute;top:8px;left:${w*0.5 - d*ppr}px;transform:translateX(-50%);font:800 10px sans-serif;color:#fbbf24">★${Math.round(Math.hypot(dx,dz))}m</span>`;
      }
      this.compassTrack.innerHTML = html;
    }

    // Corner Minimap
    const ctx = this.miniCtx, s = 154, cx = 77, cy = 77, ms = this.worldMapCanvas.width, zoom = 2.6, ppm = (ms / this.worldSize) * zoom;
    const pmx = (playerPos.x / this.worldSize + 0.5) * ms, pmz = (playerPos.z / this.worldSize + 0.5) * ms;
    ctx.clearRect(0, 0, s, s); ctx.save(); ctx.translate(cx, cy); ctx.rotate(camYaw);
    ctx.drawImage(this.worldMapCanvas, -pmx * zoom, -pmz * zoom, ms * zoom, ms * zoom);
    for (const p of wildPals) { if (!p.alive) continue; const px = (p.pos.x - playerPos.x) * ppm, pz = (p.pos.z - playerPos.z) * ppm; if (Math.hypot(px, pz) < s) { ctx.fillStyle = p.state === 'CHASE' ? '#ef4444' : '#f8fafc'; ctx.beginPath(); ctx.arc(px, pz, 2.5, 0, 6.28); ctx.fill(); } }
    ctx.restore();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(cx, cy - 6); ctx.lineTo(cx + 5, cy + 5); ctx.lineTo(cx - 5, cy + 5); ctx.closePath(); ctx.fill();

    if (this.mapOpen) {
      const cv = this.mapCanvas, r = cv.getBoundingClientRect();
      if (cv.width !== r.width || cv.height !== r.height) { cv.width = r.width; cv.height = r.height; }
      const mctx = this.mapCtx, w = cv.width, h = cv.height, sz = Math.min(w, h) * 0.92 * this.zoom;
      const ox = w * 0.5 + this.panX - sz * 0.5, oy = h * 0.5 + this.panY - sz * 0.5;
      mctx.fillStyle = '#0a1220'; mctx.fillRect(0, 0, w, h);
      mctx.drawImage(this.worldMapCanvas, ox, oy, sz, sz); mctx.drawImage(this.fogCanvas, ox, oy, sz, sz);
      const toS = (wx, wz) => ({ x: ox + (wx / this.worldSize + 0.5) * sz, y: oy + (wz / this.worldSize + 0.5) * sz });
      for (const n of this.waystoneNodes) { const p = toS(n.data.x, n.data.z); mctx.fillStyle = n.unlocked ? '#38bdf8' : '#475569'; mctx.beginPath(); mctx.arc(p.x, p.y, 5, 0, 6.28); mctx.fill(); }
      for (const pin of this.state.customPins) { const p = toS(pin.x, pin.z); mctx.fillStyle = '#fbbf24'; mctx.beginPath(); mctx.arc(p.x, p.y, 6, 0, 6.28); mctx.fill(); }
      const pl = toS(playerPos.x, playerPos.z); mctx.fillStyle = '#fff'; mctx.beginPath(); mctx.arc(pl.x, pl.y, 6, 0, 6.28); mctx.fill();
    }
  }
}
