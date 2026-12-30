const TIME_MODE_KEY = 'palcraft_time_cycle_mode_v1';

export const TIME_CYCLE_MODES = {
  auto:  { id: 'auto',  label: 'Automatic (Standard Cycle)' },
  day:   { id: 'day',   label: 'Fixed Daylight' },
  night: { id: 'night', label: 'Fixed Night' }
};

export class TimeCycleController {
  constructor({ dayDurationSec = 240, startTimeOfDay = 0.36 } = {}) {
    this.dayDurationSec = dayDurationSec;
    this.timeOfDay = startTimeOfDay;
    this.dayCount = 1;
    this.mode = this._loadMode();
  }

  _loadMode() {
    try { const s = localStorage.getItem(TIME_MODE_KEY); if (s && TIME_CYCLE_MODES[s]) return s; } catch {}
    return 'auto';
  }

  setMode(modeKey) {
    if (!TIME_CYCLE_MODES[modeKey]) return;
    this.mode = modeKey;
    try { localStorage.setItem(TIME_MODE_KEY, modeKey); } catch {}
  }

  update(dt, isPlaying = true) {
    if (!isPlaying) return this.getEffectiveTimeOfDay();
    if (this.mode === 'auto') {
      this.timeOfDay += dt / this.dayDurationSec;
      if (this.timeOfDay >= 1.0) { this.timeOfDay -= 1.0; this.dayCount += 1; }
    }
    return this.getEffectiveTimeOfDay();
  }

  getEffectiveTimeOfDay() {
    if (this.mode === 'day') return 0.5;
    if (this.mode === 'night') return 0.0;
    return this.timeOfDay;
  }

  isNight() {
    const t = this.getEffectiveTimeOfDay();
    return t < 0.22 || t > 0.78;
  }

  createSettingsControl(container) {
    const row = document.createElement('div');
    row.style.cssText = 'padding:12px;border-radius:12px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);display:flex;justify-content:space-between;align-items:center;font-size:12px';
    row.innerHTML = `
      <div><div style="font-weight:800;color:#fde68a">Time Cycle Mode</div><div style="font-size:10.5px;color:#94a3b8">Standard automatic progression</div></div>
      <select id="tc-mode-select" style="padding:6px 8px;border-radius:8px;background:#0f172a;color:#fff;border:1px solid #475569;font-weight:700;cursor:pointer">
        ${Object.values(TIME_CYCLE_MODES).map((m) => `<option value="${m.id}" ${m.id === this.mode ? 'selected' : ''}>${m.label}</option>`).join('')}
      </select>`;
    row.querySelector('#tc-mode-select').onchange = (e) => this.setMode(e.target.value);
    container.appendChild(row);
    return row;
  }
}