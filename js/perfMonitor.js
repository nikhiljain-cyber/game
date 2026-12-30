export class PerfMonitor {
  constructor(renderer) {
    this.renderer = renderer;
    this.visible = false;
    this.frames = 0; this.elapsed = 0; this.fps = 60; this.avgFrameMs = 16.6; this.p95FrameMs = 16.6; this.worstFrameMs = 16.6;
    this.renderMs = 0; this.cpuMs = 0; this.frameSamples = new Float32Array(60); this.sampleCount = 0; this.sampleCursor = 0;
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

  update(rawDt, { world = null, wildPals = [], vfx = null, renderMs = 0, cpuMs = 0 } = {}) {
    const ms = rawDt * 1000;
    this.frames++; this.elapsed += rawDt;
    if (ms > this.worstFrameMs) this.worstFrameMs = ms;
    this.frameSamples[this.sampleCursor] = ms; this.sampleCursor = (this.sampleCursor + 1) % this.frameSamples.length;
    this.sampleCount = Math.min(this.frameSamples.length, this.sampleCount + 1);
    this.renderMs += renderMs; this.cpuMs += cpuMs;
    if (this.elapsed < 0.5) return;
    this.fps = Math.round(this.frames / this.elapsed);
    this.avgFrameMs = (this.elapsed / this.frames) * 1000;
    const sorted = Array.from(this.frameSamples.subarray(0, this.sampleCount)).sort((a, b) => a - b);
    this.p95FrameMs = sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] || this.avgFrameMs;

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
        <div>FPS: <b style="color:${this.fps >= 59 ? '#4ade80' : '#fbbf24'}">${this.fps}</b> (${this.avgFrameMs.toFixed(1)}ms avg · ${this.p95FrameMs.toFixed(1)}ms p95 · ${this.worstFrameMs.toFixed(1)}ms peak)</div>
        <div>CPU frame: <b>${(this.cpuMs / this.frames).toFixed(1)}ms</b> · Composer: <b>${(this.renderMs / this.frames).toFixed(1)}ms</b></div>
        <div>Draw Calls: <b>${info.render.calls ?? 0}</b> · Tris: <b>${(info.render.triangles ?? 0).toLocaleString()}</b></div>
        <div>GPU Instances: <b>${gpuInstances.toLocaleString()}</b> · Batches: <b>${gpuBatches}</b></div>
        <div>GPU Geo/Tex: <b>${info.memory.geometries ?? 0}</b> / <b>${info.memory.textures ?? 0}</b></div>
        <div>Chunks: <b>${world?.chunks?.size ?? 0}</b> active · <b>${world?.pendingQueue?.length ?? 0}</b> queued</div>
        <div>Wild Pals: <b>${wildPals.length}</b> · VFX Pool: <b>${activeParticles}/${vfx?.pLife?.length ?? 0}</b></div>
        <div>JS Heap: <b>${mem}</b></div>`;
    }
    this.frames = 0; this.elapsed = 0; this.worstFrameMs = 0; this.renderMs = 0; this.cpuMs = 0; this.sampleCount = 0; this.sampleCursor = 0;
  }
}

export function stepPalThrottled(pal, dt, playerPos, updateFn) {
  const dx = pal.pos.x - playerPos.x, dz = pal.pos.z - playerPos.z;
  const d2 = dx * dx + dz * dz;
  const capturing = Boolean(pal.capturePending), near = d2 <= 36 * 36, animate = capturing || d2 <= 92 * 92;
  const interval = (near || capturing) ? (1 / 60) : (animate ? (1 / 15) : 0.25);
  pal._aiAccum = Math.min(interval * 4, (pal._aiAccum || 0) + Math.min(dt, 0.05));
  let steps = 0;
  while (pal._aiAccum + 1e-7 >= interval && steps < 4) {
    updateFn(pal, interval, animate);
    pal._aiAccum -= interval; steps++;
  }
}
