export class PerfMonitor {
  constructor(renderer) {
    this.renderer = renderer;
    this.visible = false;
    this.frames = 0; this.elapsed = 0; this.fps = 60; this.avgFrameMs = 16.6; this.worstFrameMs = 16.6;
    this._buildUI();
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3') { e.preventDefault(); this.toggle(); }
    });
  }

  _buildUI() {
    const el = document.createElement('div');
    el.id = 'perf-f3-overlay';
    el.style.cssText = 'position:fixed;top:14px;left:14px;z-index:60;width:292px;padding:10px 12px;border-radius:10px;display:none;pointer-events:none;background:rgba(8,12,18,0.84);backdrop-filter:blur(8px);border:1px solid rgba(56,189,248,0.4);color:#e2e8f0;font:600 11px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace';
    document.body.appendChild(el);
    this.el = el;
  }

  toggle(force) {
    this.visible = typeof force === 'boolean' ? force : !this.visible;
    this.el.style.display = this.visible ? 'block' : 'none';
  }

  update(rawDt, { world = null, wildPals = [], vfx = null } = {}) {
    const ms = rawDt * 1000;
    this.frames++; this.elapsed += rawDt;
    if (ms > this.worstFrameMs) this.worstFrameMs = ms;
    if (this.elapsed < 0.25) return;
    this.fps = Math.round(this.frames / this.elapsed);
    this.avgFrameMs = (this.elapsed / this.frames) * 1000;

    if (this.visible) {
      const info = this.renderer?.info || { render: {}, memory: {} };
      let activeParticles = 0;
      if (vfx?.pLife) for (let i = 0; i < vfx.pLife.length; i++) if (vfx.pLife[i] > 0) activeParticles++;
      let gpuBatches = 0, gpuInstances = 0;
      world?.scene?.traverse((obj) => {
        if (!obj.isInstancedMesh) return;
        for (let parent = obj; parent; parent = parent.parent) if (!parent.visible) return;
        gpuBatches++; gpuInstances += obj.count;
      });
      const mem = performance.memory ? `${(performance.memory.usedJSHeapSize / 1048576).toFixed(1)} MB` : 'N/A';

      this.el.innerHTML = `
        <div style="color:#38bdf8;font-weight:800;margin-bottom:3px">[F3] ENGINE TELEMETRY</div>
        <div>FPS: <b style="color:${this.fps >= 50 ? '#4ade80' : '#fbbf24'}">${this.fps}</b> (${this.avgFrameMs.toFixed(1)}ms · peak ${this.worstFrameMs.toFixed(1)}ms)</div>
        <div>Draw Calls: <b>${info.render.calls ?? 0}</b> · Tris: <b>${(info.render.triangles ?? 0).toLocaleString()}</b></div>
        <div>GPU Instances: <b>${gpuInstances.toLocaleString()}</b> · Batches: <b>${gpuBatches}</b></div>
        <div>GPU Geo/Tex: <b>${info.memory.geometries ?? 0}</b> / <b>${info.memory.textures ?? 0}</b></div>
        <div>Chunks: <b>${world?.chunks?.size ?? 0}</b> active · <b>${world?.pendingQueue?.length ?? 0}</b> queued</div>
        <div>Wild Pals: <b>${wildPals.length}</b> · VFX Pool: <b>${activeParticles}/${vfx?.pLife?.length ?? 0}</b></div>
        <div>JS Heap: <b>${mem}</b></div>`;
    }
    this.frames = 0; this.elapsed = 0; this.worstFrameMs = 0;
  }
}

export function stepPalThrottled(pal, dt, playerPos, updateFn) {
  const dx = pal.pos.x - playerPos.x, dz = pal.pos.z - playerPos.z;
  const d2 = dx * dx + dz * dz;
  if (d2 <= 36 * 36) { updateFn(pal, dt, true); return; }
  const interval = d2 <= 92 * 92 ? 0.066 : 0.25;
  pal._aiAccum = (pal._aiAccum || 0) + dt;
  if (pal._aiAccum >= interval) {
    const stepDt = Math.min(pal._aiAccum, 0.25);
    pal._aiAccum = 0;
    updateFn(pal, stepDt, d2 <= 92 * 92);
  }
}
