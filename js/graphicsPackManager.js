import * as THREE from 'three';
import { synthesizePBRSetAsync } from './materialLibrary.js';

const PACK_PREF = 'palcraft_active_gfx_pack';

export const PACK_DEFINITIONS = {
  hd: { id: 'hd', name: 'HD Graphics Pack', badge: 'HIGH FIDELITY', sizeLabel: '512 px procedural PBR', description: 'Detailed PBR surfaces, 2048px soft shadows, bloom, FXAA & lush grass, tuned for a sharp 60 FPS target.', materials: ['grass','autumn','dirt','cliff','sand','snow','basalt','ruin'], textureSize: 512, presetKey: 'high', anisotropy: 8 },
  low:{ id: 'low', name: 'Low Graphics Pack', badge: 'MAX FPS', sizeLabel: '64 px procedural PBR', description: 'Light PBR maps, 512px shadows, sparse grass & depth of field off.', materials: ['grass','autumn','dirt','cliff','sand','snow','basalt','ruin'], textureSize: 64, presetKey: 'low', anisotropy: 1 }
};

export class GraphicsPackManager {
  constructor({ graphicsPipeline, materialLibrary, onPackApplied, onNotify } = {}) {
    this.graphics = graphicsPipeline; this.materials = materialLibrary;
    this.onPackApplied = onPackApplied || (() => {}); this.onNotify = onNotify || (() => {});
    try { this.activePackId = localStorage.getItem(PACK_PREF) || 'hd'; } catch { this.activePackId = 'hd'; }
    this.abortController = null;
  }

  async downloadAndApplyPack(packId, onProgress = () => {}) {
    const def = PACK_DEFINITIONS[packId] || PACK_DEFINITIONS.low;
    this.abortController?.abort();
    const controller = new AbortController(); this.abortController = controller;
    const { signal } = controller, pbrSets = {};
    try {
      onProgress(4, `Preparing ${def.name}...`);
      for (let i = 0; i < def.materials.length; i++) {
        if (signal.aborted) { const e = new Error('Cancelled'); e.name = 'AbortError'; throw e; }
        const m = def.materials[i];
        const start = 8 + (i / def.materials.length) * 86;
        const span = 86 / def.materials.length;
        onProgress(Math.round(start), `Preparing ${m} (${def.textureSize}px)...`);
        let blob = null;
        // Vite serves files from public/ at the site root, so the URL must not
        // include the "public" directory name. If no authored pack is present,
        // build a complete procedural PBR set locally.
        try { const r = await fetch(`./packs/${def.id}/${m}/albedo.jpg`, { signal }); if (r.ok) blob = await r.blob(); } catch (e) { if (e.name === 'AbortError') throw e; }
        if (blob) {
          try {
            const tex = new THREE.Texture(await createImageBitmap(blob));
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = def.anisotropy; tex.needsUpdate = true;
            pbrSets[m] = { map: tex };
          } catch (e) { if (e.name === 'AbortError') throw e; blob = null; }
        }
        if (!blob) {
          pbrSets[m] = await synthesizePBRSetAsync(m, def.textureSize, {
            signal,
            onProgress: (part) => onProgress(Math.min(94, Math.round(start + (part / 100) * span)), `Generating ${m} textures (${Math.round(part)}%)...`)
          });
        }
      }

      this.activePackId = def.id; try { localStorage.setItem(PACK_PREF, def.id); } catch {}
      if (this.materials) {
        for (const [name, ns] of Object.entries(pbrSets)) {
          for (const [ck, es] of this.materials.sets.entries()) {
            if (!ck.startsWith(`${name}:`)) continue;
            const rep = Number(ck.split(':')[1]) || 1;
            for (const slot of ['map', 'normalMap', 'roughnessMap', 'aoMap']) {
              if (!ns[slot] || !es[slot]) continue;
              const source = ns[slot], target = es[slot];
              target.image = source.image; target.wrapS = target.wrapT = THREE.RepeatWrapping;
              target.repeat.set(rep, rep); target.anisotropy = def.anisotropy;
              target.colorSpace = source.colorSpace; target.needsUpdate = true;
            }
          }
          for (const texture of Object.values(ns)) texture?.dispose?.();
        }
      }
      this.graphics?.applyQualityPreset?.(def.presetKey);
      this.onPackApplied(def); this.onNotify(`Applied ${def.name}`, 'success');
      onProgress(100, `${def.name} active!`); return true;
    } catch (e) {
      for (const set of Object.values(pbrSets)) for (const texture of Object.values(set || {})) texture?.dispose?.();
      if (e.name === 'AbortError') { onProgress(0, 'Cancelled.'); return false; }
      onProgress(0, `Could not apply ${def.name}: ${e.message || 'Unknown error'}`);
      this.onNotify(`Could not apply ${def.name}: ${e.message || 'Unknown error'}`, 'error');
      throw e;
    } finally {
      if (this.abortController === controller) this.abortController = null;
    }
  }

  cancelDownload() { this.abortController?.abort(); this.abortController = null; }

  promptInitialPack({ onReady }) {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:55;display:flex;align-items:center;justify-content:center;background:rgba(6,10,18,0.86);backdrop-filter:blur(14px);padding:20px;font-family:system-ui;color:#f4f7fb';
    const card = (d) => `<div style="flex:1;min-width:220px;padding:16px;border-radius:14px;background:rgba(255,255,255,0.06);border:1.5px solid rgba(56,189,248,0.35);display:flex;flex-direction:column;gap:8px;text-align:left"><span style="font-size:10px;font-weight:800;color:#7dd3fc">${d.badge}</span><div style="font-size:17px;font-weight:900">${d.name}</div><div style="font-size:11.5px;color:#cbd5e1;flex:1">${d.description}</div><button data-p="${d.id}" style="padding:9px;border:none;border-radius:9px;background:linear-gradient(135deg,#38bdf8,#34d399);color:#05201a;font-weight:900;cursor:pointer">Download &amp; Apply</button></div>`;
    ov.innerHTML = `<div style="max-width:600px;width:100%;padding:24px;border-radius:20px;background:rgba(13,19,29,0.94);border:1px solid rgba(255,255,255,0.18);text-align:center"><h2 style="margin-bottom:14px">Choose Graphics Pack</h2><div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">${card(PACK_DEFINITIONS.hd)}${card(PACK_DEFINITIONS.low)}</div><div id="gp-box" style="display:none;margin:10px 0"><div style="height:7px;background:rgba(255,255,255,0.12);border-radius:999px;overflow:hidden"><div id="gp-bar" style="height:100%;width:0%;background:#34d399"></div></div><div id="gp-st" style="font-size:11.5px;margin-top:4px"></div><button id="gp-can" style="margin-top:6px;padding:5px 12px;border-radius:7px;border:1px solid #f87171;background:none;color:#fecaca;cursor:pointer">Cancel</button></div><button id="gp-skip" style="background:none;border:none;color:#94a3b8;font-size:12px;cursor:pointer;text-decoration:underline">Skip (Use Default)</button></div>`;
    document.body.appendChild(ov);
    ov.querySelectorAll('[data-p]').forEach((b) => { b.onclick = async () => {
      ov.querySelector('#gp-box').style.display = 'block';
      ov.querySelectorAll('[data-p]').forEach((button) => { button.disabled = true; button.style.opacity = '0.6'; });
      try {
        const ok = await this.downloadAndApplyPack(b.dataset.p, (p, m) => {
          if (!ov.isConnected) return;
          ov.querySelector('#gp-bar').style.width = `${p}%`; ov.querySelector('#gp-st').textContent = `${m}`;
        });
        if (ok) { ov.remove(); onReady?.(b.dataset.p); }
        else if (ov.isConnected) ov.querySelectorAll('[data-p]').forEach((button) => { button.disabled = false; button.style.opacity = '1'; });
      } catch {
        if (ov.isConnected) ov.querySelectorAll('[data-p]').forEach((button) => { button.disabled = false; button.style.opacity = '1'; });
      }
    }; });
    ov.querySelector('#gp-can').onclick = () => this.cancelDownload();
    ov.querySelector('#gp-skip').onclick = () => { this.cancelDownload(); ov.remove(); onReady?.(this.activePackId); };
  }

  createPackSwitcherUI(container) {
    const box = document.createElement('div');
    box.style.cssText = 'padding:12px;border-radius:12px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);display:flex;flex-direction:column;gap:8px;font-size:12px';
    box.innerHTML = `<div style="font-weight:800;color:#7dd3fc">Graphics Pack (Live Hot-Swap)</div><div style="display:flex;gap:8px"><button data-sw="hd" style="flex:1;padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.08);color:#fff;font-weight:800;cursor:pointer">HD Pack</button><button data-sw="low" style="flex:1;padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.08);color:#fff;font-weight:800;cursor:pointer">Low Pack</button></div><div id="gsw-st" style="font-size:11px;color:#cbd5e1">Active: ${this.activePackId.toUpperCase()}</div>`;
    box.querySelectorAll('[data-sw]').forEach((b) => { b.onclick = async () => {
      box.querySelectorAll('[data-sw]').forEach((button) => { button.disabled = true; });
      try { await this.downloadAndApplyPack(b.dataset.sw, (p, m) => { box.querySelector('#gsw-st').textContent = m; }); }
      catch { /* downloadAndApplyPack reports the error in the status and toast */ }
      finally { box.querySelectorAll('[data-sw]').forEach((button) => { button.disabled = false; }); }
    }; });
    container.appendChild(box); return box;
  }
}
