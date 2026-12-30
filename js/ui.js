import { getCompanionBond } from './companionBond.js';

export class UIManager {
  constructor({ graphicsPackManager = null, graphicsPipeline = null, soundEngine = null, timeCycle = null, onOpenCharacter = null, canToggleMenu = null } = {}) {
    this.packMgr = graphicsPackManager; this.gfx = graphicsPipeline; this.sfx = soundEngine; this.timeCycle = timeCycle;
    this.onOpenCharacter = onOpenCharacter;
    this.canToggleMenu = canToggleMenu || (() => true);
    this.menuOpen = false; this.activeTab = 'inventory';
    this._injectStyles(); this._build();
    window.addEventListener('keydown', (e) => {
      if ((e.code === 'KeyI' || e.code === 'Tab') && this.canToggleMenu()) { e.preventDefault(); this.activeTab = e.code === 'Tab' ? 'party' : 'inventory'; this.toggleMenu(); }
    });
  }

  _injectStyles() {
    if (document.getElementById('pc-ui-css')) return;
    const s = document.createElement('style'); s.id = 'pc-ui-css';
    s.textContent = `.pc-root{position:fixed;inset:0;pointer-events:none;z-index:10;font-family:system-ui;color:#f4f7fb}.pc-glass{background:rgba(12,18,28,0.74);backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,0.16);border-radius:13px}.pc-slot{width:62px;height:52px;border-radius:9px;background:#fff1;border:1.5px solid #fff2;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:10px;font-weight:800}.pc-slot.active{border-color:#38bdf8;background:#38bdf833}.pc-tab{flex:1;padding:8px;border-radius:9px;border:1px solid #fff2;background:#fff1;color:#e2e8f0;font-weight:800;cursor:pointer}.pc-tab.active{border-color:#38bdf8;background:#38bdf833}`;
    document.head.appendChild(s);
  }

  _build() {
    this.root = document.createElement('div'); this.root.className = 'pc-root';
    this.root.innerHTML = `<div id="pc-toasts" style="position:absolute;top:60px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;gap:5px"></div>
      <div class="pc-glass" style="position:absolute;left:16px;bottom:16px;width:248px;padding:10px 12px;display:flex;flex-direction:column;gap:6px;font-size:11px;font-weight:800">
        <div style="display:flex;align-items:center;gap:8px"><span>HP</span><div style="flex:1;height:9px;border-radius:999px;background:#fff2;overflow:hidden"><div id="pc-hp" style="height:100%;width:100%;background:linear-gradient(90deg,#10b981,#4ade80)"></div></div><span id="pc-hp-v">100</span></div>
        <div style="display:flex;align-items:center;gap:8px"><span>ST</span><div style="flex:1;height:9px;border-radius:999px;background:#fff2;overflow:hidden"><div id="pc-st" style="height:100%;width:100%;background:linear-gradient(90deg,#f59e0b,#fde047)"></div></div><span id="pc-st-v">100</span></div>
      </div>
      <div style="position:absolute;left:50%;bottom:16px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px">
        <div id="pc-res" class="pc-glass" style="padding:5px 14px;border-radius:999px;font-size:11.5px;font-weight:800;display:flex;gap:12px"></div>
        <div class="pc-glass" style="display:flex;gap:6px;padding:6px">
          <div class="pc-slot active" data-s="0"><span>Pick</span><small>1</small></div>
          <div class="pc-slot" data-s="1"><span>Spear</span><small>2</small></div>
          <div class="pc-slot" data-s="2"><span>Sphere</span><small>3</small></div>
          <div class="pc-slot" data-s="3"><span>Musket</span><small>4</small></div>
        </div>
      </div>`;
    document.body.appendChild(this.root);

    this.menu = document.createElement('div');
    this.menu.style.cssText = 'position:fixed;inset:0;z-index:42;display:none;align-items:center;justify-content:center;background:rgba(6,10,18,0.72);backdrop-filter:blur(10px);padding:16px;pointer-events:auto';
    this.menu.innerHTML = `<div style="width:min(740px,95vw);max-height:84vh;display:flex;flex-direction:column;border-radius:18px;background:rgba(12,18,28,0.94);border:1px solid #fff3;overflow:hidden"><div style="display:flex;gap:6px;padding:12px;border-bottom:1px solid #fff1"><button class="pc-tab active" data-tab="inventory">Inventory</button><button class="pc-tab" data-tab="party">Party</button><button class="pc-tab" data-tab="settings">Settings</button><button id="pc-mx" style="padding:0 12px;border:none;border-radius:8px;background:#ef444433;color:#fecaca;cursor:pointer">✕</button></div><div id="pc-tb" style="padding:16px;overflow-y:auto;display:flex;flex-direction:column;gap:10px"></div></div>`;
    document.body.appendChild(this.menu);
    this.menu.querySelector('#pc-mx').onclick = () => this.toggleMenu(false);
    this.menu.querySelectorAll('.pc-tab').forEach((b) => { b.onclick = () => { this.activeTab = b.dataset.tab; this._renderMenu(); }; });
  }

  toggleMenu(force) { this.menuOpen = typeof force === 'boolean' ? force : !this.menuOpen; this.menu.style.display = this.menuOpen ? 'flex' : 'none'; if (this.menuOpen) { document.exitPointerLock?.(); this._renderMenu(); } }
  _renderMenu() {
    this.menu.querySelectorAll('.pc-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === this.activeTab));
    const body = this.menu.querySelector('#pc-tb'); body.innerHTML = '';
    if (this.activeTab === 'settings') {
      const hero = document.createElement('button');
      hero.textContent = 'Create / Customize Hero [C]';
      hero.style.cssText = 'width:100%;padding:10px;border:1px solid #38bdf855;border-radius:10px;background:#38bdf81a;color:#bae6fd;font-weight:800;cursor:pointer';
      hero.onclick = () => this.onOpenCharacter?.(); body.appendChild(hero);
      this.packMgr?.createPackSwitcherUI?.(body);
      this.timeCycle?.createSettingsControl?.(body);
      this.sfx?.createAudioSettingsUI?.(body);
      const credits = document.createElement('div');
      credits.style.cssText = 'margin-top:8px;padding:10px 12px;border:1px solid #fff2;border-radius:10px;background:#fff1;color:#cbd5e1;font-size:11px;line-height:1.7';
      credits.innerHTML = '<b style="color:#f8fafc">Art credits</b><br>PSX Summer Camp — LaboogaDev<br>PSX Suburban House — LaboogaDev<br>World Builder: Free Starter — Natan (VaelNTN)<br>Free Stylized Forest Sample — StyleHex Studio';
      body.appendChild(credits);
    } else if (this.activeTab === 'inventory') {
      body.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(125px,1fr));gap:8px">${Object.entries(this._inv || {}).map(([k,v])=>`<div style="padding:8px 10px;border-radius:9px;background:#fff1;display:flex;justify-content:space-between;font-size:12px"><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
    } else {
      body.innerHTML = (this._party || []).map((p, index) => {
        const bond = getCompanionBond(p);
        const next = bond.nextThreshold || 1;
        const percent = Math.round(bond.progress * 100);
        return `<div style="padding:9px 10px;border-radius:9px;background:#fff1;font-size:12px"><div><b>${(p.spec||p).name}</b> Lv.${p.level||1} ${'★'.repeat(p.stars||1)} · HP ${Math.round(p.hp)}/${p.maxHp}</div>${index === 0 ? `<div style="margin-top:5px;color:#bae6fd;font-size:10.5px">BOND ${bond.tier}/3 · ${bond.element} LINK · ${bond.xp}/${next} XP</div><div style="height:4px;margin-top:3px;border-radius:9px;background:#fff2;overflow:hidden"><div style="width:${percent}%;height:100%;background:#38bdf8"></div></div>` : ''}</div>`;
      }).join('') || 'No Pals yet.';
    }
  }

  showToast(msg, type = 'info', ms = 2400) {
    const t = document.createElement('div');
    t.style.cssText = `padding:6px 14px;border-radius:999px;background:rgba(12,18,28,0.9);border:1px solid ${type === 'success' ? '#34d399' : (type === 'warn' ? '#fbbf24' : (type === 'error' ? '#f87171' : '#38bdf8'))};font-size:12px;font-weight:700`;
    t.textContent = msg; const st = this.root.querySelector('#pc-toasts'); st.appendChild(t);
    while (st.children.length > 3) st.firstChild.remove(); setTimeout(() => t.remove(), ms);
  }

  updateHUD({ player, storage = {}, activeSlot = 0 }) {
    this._inv = storage; this._party = player?.party || [];
    if (player) {
      this.root.querySelector('#pc-hp').style.width = `${Math.max(0, (player.hp / player.maxHp) * 100)}%`; this.root.querySelector('#pc-hp-v').textContent = Math.ceil(player.hp);
      this.root.querySelector('#pc-st').style.width = `${Math.max(0, (player.stamina / player.maxStamina) * 100)}%`; this.root.querySelector('#pc-st-v').textContent = Math.round(player.stamina);
    }
    const lead = this._party[0], bond = getCompanionBond(lead);
    const link = lead ? `<span style="color:#bae6fd">Link <b>${bond.element} · ${bond.tier}/3</b></span>` : '';
    this.root.querySelector('#pc-res').innerHTML = `<span>W <b>${storage.wood||0}</b></span><span>S <b>${storage.stone||0}</b></span><span>I <b>${storage.ingot||0}</b></span><span>Sph <b>${storage.sphere||0}</b></span><span>Ammo <b>${player?.magAmmo ?? 0}/${player?.reserveAmmo ?? 0}</b></span>${link}`;
    this.root.querySelectorAll('.pc-slot').forEach((s, i) => s.classList.toggle('active', i === activeSlot));
  }
}
