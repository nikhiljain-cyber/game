import * as THREE from 'three';

export const ELEMENT_HEX = {
  Neutral: '#e2e8f0', Fire: '#fb923c', Water: '#38bdf8', Grass: '#4ade80',
  Electric: '#facc15', Ice: '#a5f3fc', Ground: '#d6b48c', Dark: '#c084fc', Dragon: '#f472b6'
};

const STRONG = {
  Water: ['Fire'], Fire: ['Grass', 'Ice'], Grass: ['Ground', 'Water'], Ground: ['Electric', 'Fire'],
  Electric: ['Water'], Ice: ['Dragon', 'Grass'], Dragon: ['Dark'], Dark: ['Neutral'], Neutral: []
};

export function getElementMultiplier(atk = 'Neutral', def1 = 'Neutral', def2 = null) {
  const one = (d) => (!d ? 1 : (STRONG[atk]?.includes(d) ? 1.5 : (STRONG[d]?.includes(atk) ? 0.65 : 1)));
  const mult = Math.max(0.45, Math.min(2.0, +(one(def1) * one(def2)).toFixed(2)));
  return { mult, tag: mult >= 1.35 ? 'SUPER EFFECTIVE' : (mult <= 0.72 ? 'RESISTED' : null) };
}

export class CombatJuice {
  constructor(scene, camera, vfx = null) {
    this.scene = scene; this.camera = camera; this.vfx = vfx;
    this.hitstopTimer = 0; this.hitstopScale = 0.08;
    this.shakeImpulse = new THREE.Vector3(); this.shakeTrauma = 0;
    this.flashing = []; this._flashByMaterial = new WeakMap(); this.popups = []; this._proj = new THREE.Vector3(); this._dir = new THREE.Vector3();
    this.layer = document.createElement('div');
    this.layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:15';
    document.body.appendChild(this.layer);
    this.damageFlash = 0;
    this.damageOverlay = document.createElement('div');
    this.damageOverlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:14;opacity:0;background:radial-gradient(ellipse at center,rgba(120,0,10,0) 34%,rgba(170,8,24,.12) 63%,rgba(112,0,16,.72) 100%)';
    document.body.appendChild(this.damageOverlay);
  }
  flashDamage(strength = 0.7) { this.damageFlash = Math.min(1, Math.max(this.damageFlash, strength)); }
  triggerHitstop(ms = 42, scale = 0.08) { this.hitstopTimer = Math.max(this.hitstopTimer, ms / 1000); this.hitstopScale = scale; }
  addDirectionalShake(dir, force = 0.35) { if (dir) this.shakeImpulse.addScaledVector(dir.clone().normalize(), force); this.shakeTrauma = Math.min(1, this.shakeTrauma + force); }
  flashMesh(root, dur = 0.095) {
    if (!root) return;
    root.traverse((ch) => {
      if (!ch.isMesh) return;
      const materials = Array.isArray(ch.material) ? ch.material : [ch.material];
      for (const material of materials) {
        if (!material?.emissive) continue;
        let flash = this._flashByMaterial.get(material);
        if (flash) flash.timer = Math.max(flash.timer, dur);
        else {
          flash = { material, color: material.emissive.clone(), intensity: material.emissiveIntensity ?? 0, timer: dur };
          this._flashByMaterial.set(material, flash);
          this.flashing.push(flash);
        }
        material.emissive.setHex(0xffffff);
        material.emissiveIntensity = Math.max(1.05, flash.intensity);
      }
    });
  }
  resolveHit({ attackerPos, target, baseDamage, element = 'Neutral', isWeakPoint = false, isHeavy = false, knockbackForce = 4.5, postureDamage = 18 }) {
    const targetElement = target.def?.element || target.element || 'Neutral';
    const secondaryElement = target.def?.secondaryElement || target.secondaryElement || null;
    const { mult, tag } = getElementMultiplier(element, targetElement, secondaryElement);
    const stag = (target.breakTimer || 0) > 0;
    const dmg = Math.max(1, Math.round(baseDamage * mult * (isWeakPoint ? 1.5 : 1) * (stag ? 1.6 : 1)));
    this._dir.copy(target.pos).sub(attackerPos).setY(0).normalize();
    const mass = Math.max(1, target.scale || target.baseScale || 1);
    if (target.kind !== 'tower') { target.pos.x += (this._dir.x * knockbackForce * 0.14) / mass; target.pos.z += (this._dir.z * knockbackForce * 0.14) / mass; }
    let justBroke = false;
    if (typeof target.maxPosture === 'number' && !stag) {
      target.posture = Math.min(target.maxPosture, (target.posture || 0) + postureDamage * (tag === 'SUPER EFFECTIVE' ? 1.45 : 1) * (isHeavy ? 1.4 : 1));
      if (target.posture >= target.maxPosture) { justBroke = true; target.posture = 0; target.breakTimer = 4.2; }
    }
    if (justBroke) { this.triggerHitstop(52, 0.04); this.addDirectionalShake(this._dir, 0.55); this.vfx?.spawnRing?.(target.pos, 0xfacc15, 0.8, 9.5, 0.65, 3); }
    else if (isHeavy || isWeakPoint || tag === 'SUPER EFFECTIVE') { this.triggerHitstop(38, 0.08); this.addDirectionalShake(this._dir, isWeakPoint ? 0.34 : 0.22); }
    else this.addDirectionalShake(this._dir, 0.1);
    this.flashMesh(target.rig?.root || target.mesh);

    const el = document.createElement('div');
    const big = isWeakPoint || stag || tag === 'SUPER EFFECTIVE' || justBroke;
    el.style.cssText = `position:absolute;transform:translate(-50%,-100%);font-weight:900;text-shadow:0 2px 6px rgba(0,0,0,0.92);text-align:center;color:${ELEMENT_HEX[element] || '#fde68a'};font-size:${big ? 24 : 16}px`;
    el.innerHTML = `${justBroke ? '<div style="font-size:11px;color:#facc15">STAGGER BREAK!</div>' : (tag ? `<div style="font-size:10px;color:${tag === 'SUPER EFFECTIVE' ? '#fde047' : '#94a3b8'}">${tag}</div>` : '')}${dmg}${big ? '!' : ''}`;
    this.layer.appendChild(el);
    this.popups.push({ el, pos: target.pos.clone().add(new THREE.Vector3((Math.random()-0.5)*0.6, 2.1*mass, 0)), vy: big ? 2.4 : 1.7, life: big ? 1.15 : 0.85, max: big ? 1.15 : 0.85 });
    return { finalDmg: dmg, mult, tag, justBroke };
  }
  step(rawDt) {
    this.damageFlash = Math.max(0, this.damageFlash - rawDt * 2.7);
    this.damageOverlay.style.opacity = `${this.damageFlash}`;
    let simDt = rawDt; if (this.hitstopTimer > 0) { this.hitstopTimer -= rawDt; simDt = rawDt * this.hitstopScale; }
    for (let i = this.flashing.length - 1; i >= 0; i--) {
      const f = this.flashing[i]; f.timer -= rawDt;
      if (f.timer <= 0) {
        f.material.emissive.copy(f.color);
        f.material.emissiveIntensity = f.intensity;
        this._flashByMaterial.delete(f.material);
        this.flashing.splice(i, 1);
      }
    }
    if (this.shakeTrauma > 0) {
      const a = this.shakeTrauma * this.shakeTrauma * 0.45;
      this.camera.position.x += this.shakeImpulse.x * a + (Math.random() - 0.5) * a;
      this.camera.position.y += (Math.random() - 0.5) * a;
      this.shakeTrauma = Math.max(0, this.shakeTrauma - rawDt * 3.4); this.shakeImpulse.multiplyScalar(0.84);
    }
    const w = window.innerWidth, h = window.innerHeight;
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i]; p.life -= rawDt; if (p.life <= 0) { p.el.remove(); this.popups.splice(i, 1); continue; }
      p.pos.y += p.vy * rawDt; p.vy *= 0.93; this._proj.copy(p.pos).project(this.camera);
      if (this._proj.z > 1) { p.el.style.opacity = '0'; continue; }
      p.el.style.left = `${(this._proj.x*0.5+0.5)*w}px`; p.el.style.top = `${(-this._proj.y*0.5+0.5)*h}px`; p.el.style.opacity = `${Math.min(1, p.life/p.max*1.5)}`;
    }
    return simDt;
  }
}

export class TargetLockController {
  constructor(scene) {
    this.lockedTarget = null;
    this.reticle = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.22, 24), new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }));
    this.reticle.rotation.x = -Math.PI / 2; this.reticle.visible = false; scene.add(this.reticle);
  }
  toggle(camera, playerPos, candidates = []) {
    if (this.lockedTarget) { this.clear(); return null; }
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    let best = null, bs = 0.72;
    for (const c of candidates) {
      if (!c.alive || c.hp <= 0) continue; const d = c.pos.distanceTo(playerPos); if (d > 40) continue;
      const sc = c.pos.clone().add(new THREE.Vector3(0, 1, 0)).sub(camera.position).normalize().dot(dir) - d * 0.004;
      if (sc > bs) { bs = sc; best = c; }
    }
    this.lockedTarget = best; return best;
  }
  clear() { this.lockedTarget = null; this.reticle.visible = false; }
  update(dt, playerPos, yaw, pitch) {
    if (!this.lockedTarget || !this.lockedTarget.alive || this.lockedTarget.pos.distanceTo(playerPos) > 48) { this.clear(); return { yaw, pitch }; }
    this.reticle.visible = true; this.reticle.position.set(this.lockedTarget.pos.x, this.lockedTarget.pos.y + 0.18, this.lockedTarget.pos.z); this.reticle.rotation.z += dt * 2.2;
    let diff = Math.atan2(-(this.lockedTarget.pos.x - playerPos.x), -(this.lockedTarget.pos.z - playerPos.z)) - yaw;
    while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
    return { yaw: yaw + diff * Math.min(1, dt * 4.5), pitch };
  }
}

export class BossPostureBarUI {
  constructor() {
    this.el = document.createElement('div');
    this.el.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:16;width:460px;max-width:88vw;padding:10px 14px;border-radius:14px;background:rgba(12,18,28,0.82);backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,0.18);color:#f8fafc;display:none;pointer-events:none;font-family:system-ui';
    this.el.innerHTML = `<div style="display:flex;justify-content:space-between;font-size:13px;font-weight:900;margin-bottom:5px"><span id="bp-t"></span><span id="bp-s" style="font-size:10.5px;color:#fde047"></span></div><div style="height:11px;border-radius:999px;background:rgba(0,0,0,0.65);overflow:hidden"><div id="bp-hp" style="height:100%;width:100%;background:linear-gradient(90deg,#ef4444,#fb923c)"></div></div><div style="height:5px;border-radius:999px;background:rgba(0,0,0,0.65);overflow:hidden;margin-top:4px"><div id="bp-po" style="height:100%;width:0%;background:linear-gradient(90deg,#facc15,#fef08a)"></div></div>`;
    document.body.appendChild(this.el);
  }
  update(boss) {
    if (!boss || !boss.alive) { this.el.style.display = 'none'; return; }
    this.el.style.display = 'block';
    this.el.querySelector('#bp-t').textContent = `${boss.title || boss.name} · Lv.${boss.level}`;
    const st = (boss.breakTimer || 0) > 0;
    this.el.querySelector('#bp-s').textContent = st ? `STUNNED (${boss.breakTimer.toFixed(1)}s)` : (boss.enraged ? 'ENRAGED' : boss.element || '');
    this.el.querySelector('#bp-hp').style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%`;
    this.el.querySelector('#bp-po').style.width = `${st ? 100 : (boss.maxPosture ? Math.min(100, ((boss.posture || 0) / boss.maxPosture) * 100) : 0)}%`;
  }
}
