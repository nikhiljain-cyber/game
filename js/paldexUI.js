import * as THREE from 'three';
import { ELEMENTS, ELEMENT_META } from '../data/palRegistry.js';
import { buildPalRig } from './palMeshBuilder.js';

export class PaldexUI {
  constructor({ paldexManager, evolutionSystem = null, soundEngine = null } = {}) {
    this.manager = paldexManager; this.evolutionSystem = evolutionSystem; this.audio = soundEngine;
    this.isOpen = false; this.filtered = []; this.idx = 0;
    this.filters = { search: '', element: 'All', biome: 'All', work: 'All', status: 'All', stage: 'All', sortBy: 'id_asc' };
    this.animMode = 'idle'; this.yaw = 0; this.dist = 4.2; this.drag = false; this.lx = 0; this.raf = 0; this.rig = null;
    this._initDOM(); this._initTurntable(); this._bind();
  }

  _initDOM() {
    this.ov = document.createElement('div');
    this.ov.style.cssText = 'position:fixed;inset:0;z-index:100;background:rgba(7,11,19,0.88);backdrop-filter:blur(16px);display:none;align-items:center;justify-content:center;padding:20px;font-family:system-ui;color:#f8fafc';
    this.ov.innerHTML = `
      <div id="px-box" style="width:100%;max-width:1200px;height:88vh;background:rgba(13,20,32,0.94);border:1.5px solid #38bdf8;border-radius:16px;display:flex;flex-direction:column;overflow:hidden">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 20px;border-bottom:1px solid #fff1">
          <b style="letter-spacing:1.2px">◈ ASTRAL PALDEX</b>
          <div style="width:240px;font-size:11px;text-align:right"><span id="px-comp">Captured: 0 / 228</span><div style="height:5px;background:#0006;border-radius:999px;overflow:hidden;margin-top:3px"><div id="px-bar" style="height:100%;width:0%;background:linear-gradient(90deg,#38bdf8,#34d399)"></div></div></div>
          <button id="px-close" style="background:none;border:1px solid #fff3;color:#cbd5e1;padding:5px 10px;border-radius:8px;cursor:pointer">✕</button>
        </div>
        <div style="display:flex;flex:1;min-height:0">
          <div style="width:360px;max-width:42%;border-right:1px solid #fff1;display:flex;flex-direction:column;background:#0002">
            <div style="padding:10px;display:flex;gap:6px"><input id="px-q" placeholder="Search name or #ID..." style="flex:1;padding:7px 10px;border-radius:7px;border:1px solid #334155;background:#0f172a;color:#fff;font-size:12px"><button id="px-rst" style="padding:0 10px;border-radius:7px;border:1px solid #334155;background:#1e293b;color:#fff;cursor:pointer">Reset</button></div>
            <div style="padding:0 10px 8px;display:grid;grid-template-columns:1fr 1fr;gap:5px">
              <select id="px-el" style="background:#0f172a;color:#fff;border:1px solid #334155;border-radius:6px;padding:4px;font-size:11px"><option value="All">Element: All</option>${ELEMENTS.map(e=>`<option value="${e}">${e}</option>`).join('')}</select>
              <select id="px-bm" style="background:#0f172a;color:#fff;border:1px solid #334155;border-radius:6px;padding:4px;font-size:11px"><option value="All">Biome: All</option><option value="meadow">Meadow</option><option value="autumn">Autumn</option><option value="desert">Desert</option><option value="volcanic">Volcanic</option><option value="tundra">Tundra</option><option value="ruins">Ruins</option></select>
              <select id="px-st" style="background:#0f172a;color:#fff;border:1px solid #334155;border-radius:6px;padding:4px;font-size:11px"><option value="All">Status: All</option><option value="Captured">Captured</option><option value="Seen Only">Seen</option><option value="Undiscovered">Undiscovered</option><option value="Alpha / Boss">Alpha/Boss</option></select>
              <select id="px-sr" style="background:#0f172a;color:#fff;border:1px solid #334155;border-radius:6px;padding:4px;font-size:11px"><option value="id_asc">#ID Asc</option><option value="id_desc">#ID Desc</option><option value="name">Name</option><option value="tier">Tier</option><option value="hp">HP</option><option value="attack">Attack</option></select>
            </div>
            <div id="px-list" style="flex:1;overflow-y:auto;padding:6px;display:flex;flex-direction:column;gap:4px"></div>
          </div>
          <div style="flex:1;display:flex;flex-direction:column;background:#070d17">
            <div style="flex:1;position:relative"><canvas id="px-cvs" style="width:100%;height:100%;display:block;cursor:grab"></canvas>
              <div style="position:absolute;bottom:12px;left:50%;transform:translateX(-50%);display:flex;gap:8px">
                <button data-a="idle" style="padding:5px 12px;border-radius:7px;border:1px solid #fff3;background:#38bdf8;color:#05201a;font-weight:800;cursor:pointer">Idle</button>
                <button data-a="attack" style="padding:5px 12px;border-radius:7px;border:1px solid #fff3;background:#0f172a;color:#fff;font-weight:700;cursor:pointer">Attack</button>
                <button data-a="work" style="padding:5px 12px;border-radius:7px;border:1px solid #fff3;background:#0f172a;color:#fff;font-weight:700;cursor:pointer">Work</button>
                <button id="px-cry" style="padding:5px 12px;border-radius:7px;border:1px solid #fbbf24;background:#0f172a;color:#fde68a;font-weight:700;cursor:pointer">Cry</button>
              </div>
            </div>
            <div id="px-det" style="padding:14px 20px;background:#0f172a;border-top:1px solid #fff1;font-size:12px"></div>
          </div>
        </div>
      </div>`;
    document.body.appendChild(this.ov);
  }

  _initTurntable() {
    this.pScene = new THREE.Scene(); this.pCam = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
    this.pRen = new THREE.WebGLRenderer({ canvas: this.ov.querySelector('#px-cvs'), alpha: true, antialias: true });
    this.pScene.add(new THREE.HemisphereLight(0xffffff, 0x1e293b, 1.1));
    const k = new THREE.DirectionalLight(0xffffff, 1.4); k.position.set(3, 4, 3); this.pScene.add(k);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.8, 0.2, 28), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8 })); ped.position.y = -0.1; this.pScene.add(ped);
  }

  _bind() {
    this.ov.querySelector('#px-close').onclick = () => this.close();
    this.ov.querySelector('#px-q').oninput = (e) => { this.filters.search = e.target.value; this.refreshList(); };
    this.ov.querySelector('#px-rst').onclick = () => { this.filters = { search: '', element: 'All', biome: 'All', work: 'All', status: 'All', stage: 'All', sortBy: 'id_asc' }; this.ov.querySelector('#px-q').value = ''; this.refreshList(); };
    ['el:element', 'bm:biome', 'st:status', 'sr:sortBy'].forEach((s) => { const [id, k] = s.split(':'); this.ov.querySelector(`#px-${id}`).onchange = (e) => { this.filters[k] = e.target.value; this.refreshList(); }; });
    const cv = this.ov.querySelector('#px-cvs');
    cv.onmousedown = (e) => { this.drag = true; this.lx = e.clientX; };
    window.addEventListener('mouseup', () => { this.drag = false; });
    window.addEventListener('mousemove', (e) => { if (this.isOpen && this.drag) { this.yaw += (e.clientX - this.lx) * 0.01; this.lx = e.clientX; } });
    cv.onwheel = (e) => { e.preventDefault(); this.dist = THREE.MathUtils.clamp(this.dist + e.deltaY * 0.005, 2, 8.5); };
    this.ov.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => { this.animMode = b.dataset.a; }; });
    this.ov.querySelector('#px-cry').onclick = () => { const e = this.filtered[this.idx]; if (e && this.audio && e.record.status !== 'undiscovered') this.audio.playPalCry(e.pal.element, e.pal.tier || 1); };
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      if (e.code === 'Escape') this.close();
      if (e.code === 'ArrowDown') { e.preventDefault(); this.select(Math.min(this.filtered.length - 1, this.idx + 1)); }
      if (e.code === 'ArrowUp') { e.preventDefault(); this.select(Math.max(0, this.idx - 1)); }
    });
  }

  open() {
    this.isOpen = true; this.ov.style.display = 'flex'; document.exitPointerLock?.();
    const s = this.manager.getSummary();
    this.ov.querySelector('#px-comp').textContent = `Captured: ${s.captured} / ${s.total} (${s.percentage}%)`;
    this.ov.querySelector('#px-bar').style.width = `${s.percentage}%`;
    this.refreshList(); this._loop();
  }
  close() { this.isOpen = false; this.ov.style.display = 'none'; cancelAnimationFrame(this.raf); }

  refreshList() {
    this.filtered = this.manager.query(this.filters);
    const list = this.ov.querySelector('#px-list'); list.innerHTML = '';
    this.filtered.forEach((it, i) => {
      const known = it.record.status !== 'undiscovered';
      const row = document.createElement('div');
      row.style.cssText = `display:flex;justify-content:space-between;padding:7px 10px;border-radius:7px;cursor:pointer;background:${i === this.idx ? 'rgba(56,189,248,0.18)' : 'rgba(255,255,255,0.03)'};font-size:12px`;
      row.innerHTML = `<span><b style="color:#64748b">#${String(it.numId).padStart(3,'0')}</b> ${known ? it.pal.name : '???'}</span><span style="font-size:10px;color:${known ? '#34d399' : '#64748b'}">${it.record.status}</span>`;
      row.onclick = () => this.select(i); list.appendChild(row);
    });
    if (this.filtered.length) this.select(Math.min(this.idx, this.filtered.length - 1));
  }

  select(i) {
    this.idx = i; const it = this.filtered[i]; if (!it) return;
    const { pal, record, numId } = it, col = ELEMENT_META[pal.element]?.hex || '#38bdf8';
    this.ov.querySelector('#px-box').style.borderColor = record.status === 'undiscovered' ? '#ffffff24' : col;
    this.ov.querySelector('#px-det').innerHTML = record.status === 'undiscovered'
      ? `<b>#${String(numId).padStart(3,'0')} ???</b> — Undiscovered lifeform`
      : `<b style="font-size:16px">#${String(numId).padStart(3,'0')} ${pal.name}</b> <span style="color:${col}">[${pal.element}${pal.secondaryElement ? '/' + pal.secondaryElement : ''}]</span> · Tier ${pal.tier}<div style="margin-top:4px;color:#cbd5e1">HP ${pal.baseStats.hp} · ATK ${pal.baseStats.attack} · DEF ${pal.baseStats.defense} · SPD ${pal.baseStats.speed} · Captures: ${record.captureCount}</div>`;
    if (this.rig) this.pScene.remove(this.rig.root);
    this.rig = buildPalRig(pal, { isAlpha: pal.isAlphaBoss });
    if (record.status === 'undiscovered') this.rig.root.traverse((c) => { if (c.isMesh) c.material = new THREE.MeshBasicMaterial({ color: 0x0f172a, wireframe: true }); });
    this.pScene.add(this.rig.root);
  }

  _loop() {
    let last = performance.now();
    const tick = (now) => {
      if (!this.isOpen) return; this.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (this.rig) { if (!this.drag) this.yaw += dt * 0.4; this.rig.root.rotation.y = this.yaw; this.rig.update(dt, now * 0.001, this.animMode !== 'idle'); }
      this.pCam.position.set(0, 1.2, this.dist); this.pCam.lookAt(0, 0.8, 0);
      const r = this.ov.querySelector('#px-cvs').getBoundingClientRect();
      if (r.width > 0) { this.pCam.aspect = r.width / r.height; this.pCam.updateProjectionMatrix(); this.pRen.setSize(r.width, r.height, false); }
      this.pRen.render(this.pScene, this.pCam);
    };
    requestAnimationFrame(tick);
  }
}