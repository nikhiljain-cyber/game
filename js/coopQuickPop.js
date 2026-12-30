import * as THREE from 'three';
import { PlayerModel } from './playerModel.js';
import { applyCharacterToPlayerModel, PREMADE_HEROES } from './characterCreator.js';
import { safeDisposeObject3D } from './engineHardening.js';

function genCode() {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let out = 'PAL-';
  for (let i = 0; i < 4; i++) out += c[Math.floor(Math.random() * c.length)]; return out;
}

export class QuickPopCoop {
  constructor(scene, camera, { transport, getTerrainHeight, baseManager = null, targetLock = null, onNotify = () => {} }) {
    this.scene = scene; this.camera = camera; this.transport = transport; this.getY = getTerrainHeight;
    this.baseManager = baseManager; this.targetLock = targetLock; this.onNotify = onNotify;
    this.inviteCode = genCode(); this.joinedCode = null; this.drawerOpen = false;
    this.remotePeers = new Map(); this._syncAcc = 0; this._proj = new THREE.Vector3();
    this.friends = [
      { id: 'friend_kael', name: 'Kael', hero: PREMADE_HEROES[0], status: 'Online · Meadow' },
      { id: 'friend_lyra', name: 'Lyra', hero: PREMADE_HEROES[2], status: 'Online · Ruins' }
    ];
    this._initChannel(this.inviteCode); this._buildUI();
  }

  _initChannel(code) {
    this.channel?.close();
    if (typeof BroadcastChannel === 'undefined') return;
    this.channel = new BroadcastChannel(`palcraft_qp_${code}`);
    this.channel.onmessage = (ev) => this._onMsg(ev.data);
  }
  _send(msg) { this.channel?.postMessage(msg); }

  _onMsg(msg) {
    const lid = this.transport?.localPlayerId || 'player_1';
    if (!msg || msg.senderId === lid) return;
    if (msg.type === 'POP_IN') {
      this._spawnPeer(msg.senderId, msg.profile);
      if (!this.joinedCode && this.transport?.state) this._send({ type: 'HOST_SYNC', senderId: lid, targetId: msg.senderId, snapshot: this.transport.state.serializeSnapshot(false) });
    } else if (msg.type === 'HOST_SYNC' && msg.targetId === lid) {
      this.transport?.state?.applySnapshot(msg.snapshot); this.onNotify('Synced world & base state!', 'success');
    } else if (msg.type === 'PEER_STATE') {
      const p = this.remotePeers.get(msg.senderId);
      if (p) { p.targetPos.set(msg.pos.x, msg.pos.y, msg.pos.z); p.targetYaw = msg.yaw; p.state = msg.state || 'idle'; p.speed = msg.speed || 0; }
    } else if (msg.type === 'POP_OUT') this.popOutPeer(msg.senderId);
  }

  quickPopInByCode(code) {
    const cl = String(code || '').trim().toUpperCase(); if (!cl) return;
    this.joinedCode = cl; this._initChannel(cl);
    const lid = this.transport?.localPlayerId || 'player_1';
    this._send({ type: 'POP_IN', senderId: lid, profile: { name: 'Co-Op Friend', hero: PREMADE_HEROES[4], pos: { x: 2, y: 14, z: 6 } } });
    this.onNotify(`Popped into ${cl}!`, 'success'); this._render();
  }

  quickPopFriend(fid) {
    if (this.remotePeers.has(fid)) { this.popOutPeer(fid); return; }
    const f = this.friends.find((x) => x.id === fid); if (!f) return;
    this._spawnPeer(f.id, { name: f.name, hero: f.hero, pos: { x: 3, y: 14, z: 6 } }, true);
  }

  quickPopOutSelf() {
    this._send({ type: 'POP_OUT', senderId: this.transport?.localPlayerId || 'player_1' });
    for (const id of Array.from(this.remotePeers.keys())) this.popOutPeer(id, true);
    this.joinedCode = null; this._initChannel(this.inviteCode);
    this.onNotify('Returned to solo session.', 'info'); this._render();
  }

  _spawnPeer(id, prof, isCompanion = false) {
    if (this.remotePeers.has(id)) return;
    const pPos = prof.pos || { x: 3, y: 14, z: 6 };
    const model = new PlayerModel({ modelPath: null });
    applyCharacterToPlayerModel(model, prof.hero || PREMADE_HEROES[0]);
    model.root.position.set(pPos.x, pPos.y, pPos.z); this.scene.add(model.root);
    const plate = document.createElement('div');
    plate.style.cssText = 'position:fixed;transform:translate(-50%,-100%);padding:2px 8px;border-radius:999px;background:rgba(12,18,28,0.82);border:1px solid #38bdf8;color:#bae6fd;font:800 11px sans-serif;pointer-events:none;z-index:11';
    plate.textContent = `★ ${prof.name}`; document.body.appendChild(plate);
    this.remotePeers.set(id, { id, name: prof.name, model, plate, pos: new THREE.Vector3(pPos.x, pPos.y, pPos.z), targetPos: new THREE.Vector3(pPos.x, pPos.y, pPos.z), yaw: 0, targetYaw: 0, state: 'idle', speed: 0, isCompanion });
    this.onNotify(`${prof.name} popped into your world!`, 'success'); this._render();
  }

  popOutPeer(id, silent = false) {
    const p = this.remotePeers.get(id); if (!p) return;
    safeDisposeObject3D(p.model.root, { disposeGeometries: true, disposeMaterials: true });
    p.plate.remove(); this.remotePeers.delete(id);
    if (this.targetLock?.lockedTarget?.id === id) this.targetLock.clear();
    if (!silent) this.onNotify(`${p.name} popped out.`, 'info');
    this._render();
  }

  update(dt, lPos, lYaw, lState = 'idle', lSpd = 0) {
    if (this.remotePeers.size || this.joinedCode) {
      this._syncAcc += dt;
      if (this._syncAcc >= 0.05) { this._syncAcc = 0; this._send({ type: 'PEER_STATE', senderId: this.transport?.localPlayerId || 'player_1', pos: { x: lPos.x, y: lPos.y, z: lPos.z }, yaw: lYaw, state: lState, speed: lSpd }); }
    }
    const w = window.innerWidth, h = window.innerHeight;
    for (const p of this.remotePeers.values()) {
      if (p.isCompanion && lPos) {
        const dx = lPos.x - 3 - p.pos.x, dz = lPos.z + 2.4 - p.pos.z, d = Math.hypot(dx, dz);
        if (d > 2.2) { p.targetPos.set(p.pos.x + (dx / d) * Math.min(d, 7 * dt), this.getY(p.pos.x, p.pos.z), p.pos.z + (dz / d) * Math.min(d, 7 * dt)); p.targetYaw = Math.atan2(dx, dz); p.state = d > 9 ? 'sprint' : 'walk'; p.speed = d > 9 ? 10 : 6; }
        else { p.state = 'idle'; p.speed = 0; }
      }
      p.pos.lerp(p.targetPos, Math.min(1, dt * 14)); p.pos.y = this.getY(p.pos.x, p.pos.z);
      p.yaw += (p.targetYaw - p.yaw) * Math.min(1, dt * 12);
      p.model.root.position.copy(p.pos); p.model.root.rotation.y = p.yaw; p.model.update(dt, { state: p.state, speed: p.speed });
      this._proj.set(p.pos.x, p.pos.y + 2.25, p.pos.z).project(this.camera);
      p.plate.style.display = this._proj.z > 1 ? 'none' : 'block';
      p.plate.style.left = `${(this._proj.x * 0.5 + 0.5) * w}px`; p.plate.style.top = `${(-this._proj.y * 0.5 + 0.5) * h}px`;
    }
  }

  _buildUI() {
    this.hudBtn = document.createElement('button');
    this.hudBtn.style.cssText = 'position:fixed;top:186px;right:14px;z-index:14;padding:7px 13px;border-radius:999px;border:1px solid #38bdf8;background:rgba(12,18,28,0.78);color:#bae6fd;font:800 11.5px system-ui;cursor:pointer';
    this.hudBtn.textContent = 'Quick Pop [N] · 0'; this.hudBtn.onclick = () => this.toggleDrawer(); document.body.appendChild(this.hudBtn);
    this.drawer = document.createElement('div');
    this.drawer.style.cssText = 'position:fixed;top:226px;right:14px;z-index:36;width:290px;padding:14px;border-radius:16px;display:none;color:#f4f7fb;background:rgba(11,17,27,0.94);border:1px solid #fff3;font-family:system-ui;font-size:12px';
    document.body.appendChild(this.drawer);
  }
  toggleDrawer(force) { this.drawerOpen = typeof force === 'boolean' ? force : !this.drawerOpen; this.drawer.style.display = this.drawerOpen ? 'block' : 'none'; if (this.drawerOpen) { document.exitPointerLock?.(); this._render(); } }
  _render() {
    this.hudBtn.textContent = `Quick Pop [N] · ${this.remotePeers.size}`;
    if (!this.drawerOpen) return;
    this.drawer.innerHTML = `<div style="display:flex;justify-content:space-between;margin-bottom:8px"><b>Quick Pop Co-Op</b><button id="qp-x" style="background:none;border:none;color:#fff;cursor:pointer">✕</button></div><div style="margin-bottom:8px">Invite: <b style="color:#7dd3fc">${this.inviteCode}</b></div><div style="display:flex;gap:6px;margin-bottom:8px"><input id="qp-in" placeholder="PAL-XXXX" style="flex:1;padding:5px 8px;border-radius:6px;border:1px solid #475569;background:#0f172a;color:#fff"><button id="qp-j" style="padding:5px 10px;border:none;border-radius:6px;background:#34d399;color:#05201a;font-weight:800;cursor:pointer">Pop In</button></div>${this.friends.map((f)=>`<div style="display:flex;justify-content:space-between;padding:5px 8px;background:#fff1;border-radius:7px;margin-bottom:4px"><span>${f.name}</span><button data-fp="${f.id}" style="padding:3px 8px;border:none;border-radius:5px;background:${this.remotePeers.has(f.id)?'#f87171':'#34d399'};color:#05201a;font-weight:800;cursor:pointer">${this.remotePeers.has(f.id)?'Out':'In'}</button></div>`).join('')}${this.remotePeers.size?`<button id="qp-lv" style="width:100%;margin-top:6px;padding:6px;border:none;border-radius:7px;background:#f8717133;color:#fecaca;font-weight:800;cursor:pointer">Pop Out All</button>`:''}`;
    this.drawer.querySelector('#qp-x').onclick = () => this.toggleDrawer(false);
    this.drawer.querySelector('#qp-j').onclick = () => this.quickPopInByCode(this.drawer.querySelector('#qp-in').value);
    this.drawer.querySelector('#qp-lv')?.addEventListener('click', () => this.quickPopOutSelf());
    this.drawer.querySelectorAll('[data-fp]').forEach((b) => { b.onclick = () => this.quickPopFriend(b.dataset.fp); });
  }
}