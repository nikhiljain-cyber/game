import * as THREE from 'three';
import { FIELD_ALPHAS, TOWER_BOSSES, ELEMENT_META, getPalById } from '../data/palRegistry.js';
import { getTerrainHeight } from './world.js';
import { buildPalRig } from './palMeshBuilder.js';
import { hardenInstancedMesh } from './engineHardening.js';

const _UP = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _off = new THREE.Vector3();

export class BossSystem {
  constructor(scene, callbacks = {}) {
    this.scene = scene;
    this.onBossHudUpdate = callbacks.onBossHudUpdate || (() => {});
    this.onVictory = callbacks.onVictory || (() => {});
    this.onPlayerDamage = callbacks.onPlayerDamage || (() => {});
    this.onNotify = callbacks.onNotify || (() => {});

    this.alphas = []; this.towers = []; this.arenaColliders = []; this.projectiles = []; this.aoeRings = [];
    this.activeBoss = null; this.cinematicTimer = 0;
    this.cinematicStart = new THREE.Vector3(); this.cinematicTarget = new THREE.Vector3(); this.time = 0;
    this._arenaDummy = new THREE.Object3D();
    this._spawnFieldAlphas(); this._buildTowerArenas();
  }

  _spawnFieldAlphas() {
    for (const cfg of FIELD_ALPHAS) {
      const def = getPalById(cfg.palId);
      const rig = buildPalRig(def, { isAlpha: true, scaleOverride: cfg.scale });
      const y = getTerrainHeight(cfg.x, cfg.z); rig.root.position.set(cfg.x, y, cfg.z); this.scene.add(rig.root);
      const maxHp = Math.round(def.baseStats.hp * (1 + cfg.level * 0.42) * 2.8);
      this.alphas.push({ kind: 'alpha', id: cfg.id, title: `ALPHA · ${cfg.title}`, name: def.name, element: def.element, level: cfg.level, def, rig, pos: new THREE.Vector3(cfg.x, y, cfg.z), maxHp, hp: maxHp, maxPosture: 140, posture: 0, breakTimer: 0, attack: Math.round(def.baseStats.attack * (1 + cfg.level * 0.14)), rareDrop: cfg.rareDrop, attackCd: 2.2, enraged: false, alive: true });
    }
  }

  _buildTowerArenas() {
    const stone = new THREE.MeshStandardMaterial({ color: 0x3b4252, roughness: 0.85, flatShading: true });
    const daisGeo = new THREE.CylinderGeometry(28, 32, 3, 24);
    const pillarGeo = new THREE.CylinderGeometry(1.4, 2.2, 26, 7);
    const capGeo = new THREE.OctahedronGeometry(1.6, 0);
    const beamGeo = new THREE.CylinderGeometry(0.9, 2.4, 240, 12, 1, true);
    for (const cfg of TOWER_BOSSES) {
      const def = getPalById(cfg.palId), accent = new THREE.Color(ELEMENT_META[def.element].emissive);
      const y = getTerrainHeight(cfg.x, cfg.z), arena = new THREE.Group(); arena.position.set(cfg.x, y, cfg.z);
      const dais = new THREE.Mesh(daisGeo, stone); dais.position.y = -0.8; dais.castShadow = dais.receiveShadow = true; arena.add(dais);
      const glow = new THREE.MeshBasicMaterial({ color: accent });
      const pillars = new THREE.InstancedMesh(pillarGeo, stone, 8);
      pillars.name = `${cfg.arenaName} · pillar instances`;
      pillars.castShadow = pillars.receiveShadow = true;
      pillars.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      const caps = new THREE.InstancedMesh(capGeo, glow, 8);
      caps.name = `${cfg.arenaName} · cap instances`;
      caps.castShadow = true;
      caps.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        this._arenaDummy.position.set(Math.cos(a) * 26, 12, Math.sin(a) * 26);
        this._arenaDummy.rotation.set(0, 0, 0); this._arenaDummy.scale.setScalar(1); this._arenaDummy.updateMatrix();
        pillars.setMatrixAt(i, this._arenaDummy.matrix);
        this._arenaDummy.position.y = 26.8; this._arenaDummy.updateMatrix();
        caps.setMatrixAt(i, this._arenaDummy.matrix);
        this.arenaColliders.push({ x: cfg.x + Math.cos(a) * 26, z: cfg.z + Math.sin(a) * 26, radius: 1.9, minY: y, maxY: y + 26, kind: 'arena-pillar' });
      }
      hardenInstancedMesh(pillars, 8); hardenInstancedMesh(caps, 8);
      arena.add(pillars, caps);
      const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.y = 120; arena.add(beam); this.scene.add(arena);

      const rig = buildPalRig(def, { isAlpha: true, scaleOverride: 2.9 }); rig.root.position.set(cfg.x, y + 0.7, cfg.z); this.scene.add(rig.root);
      const maxHp = Math.round(def.baseStats.hp * (1 + cfg.level * 0.5) * 4.5);
      this.towers.push({ kind: 'tower', id: cfg.id, arenaName: cfg.arenaName, title: `${cfg.arenaName} · ${cfg.title}`, name: def.name, element: def.element, level: cfg.level, reward: cfg.reward, def, rig, pos: new THREE.Vector3(cfg.x, y + 0.7, cfg.z), maxHp, hp: maxHp, maxPosture: 220, posture: 0, breakTimer: 0, attack: Math.round(def.baseStats.attack * (1 + cfg.level * 0.18)), attackCd: 2.5, enraged: false, introPlayed: false, alive: true });
    }
  }

  _spawnAoE(pos, hex, maxR = 11, dmg = 24) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.2, 32), new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(pos.x, pos.y + 0.2, pos.z); this.scene.add(m);
    this.aoeRings.push({ m, center: pos.clone(), maxR, dmg, life: 1.05, max: 1.05, hit: false });
  }

  _barrage(boss, targetPos, count = 3) {
    const col = ELEMENT_META[boss.element].emissive;
    _dir.copy(targetPos).sub(boss.pos).setY(0).normalize();
    for (let i = 0; i < count; i++) {
      const d = _dir.clone().applyAxisAngle(_UP, (i - (count - 1) * 0.5) * 0.28);
      const start = boss.pos.clone().add(_off.set(0, 3.2, 0));
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.65, 1), new THREE.MeshBasicMaterial({ color: col }));
      m.position.copy(start); this.scene.add(m);
      this.projectiles.push({ m, pos: start, vel: d.multiplyScalar(boss.enraged ? 26 : 19), dmg: boss.attack, life: 3.0 });
    }
  }

  damageBoss(boss, amount) {
    if (!boss?.alive) return false;
    boss.hp = Math.max(0, boss.hp - amount);
    if (!boss.enraged && boss.hp > 0 && boss.hp <= boss.maxHp * 0.5) {
      boss.enraged = true; this.onNotify(`${boss.name} entered ENRAGE phase!`, 'error');
      this._spawnAoE(boss.pos, 0xff2a55, 16, Math.round(boss.attack * 1.3));
    }
    if (boss.hp <= 0) {
      boss.alive = false; this.scene.remove(boss.rig.root); this.activeBoss = null; this.onBossHudUpdate(null);
      if (boss.kind === 'tower') this.onVictory({ arenaName: boss.arenaName, bossName: boss.name, reward: boss.reward });
      else this.onNotify(`Defeated ${boss.title}! Drop: ${boss.rareDrop.schematic}`, 'success');
      return true;
    }
    return false;
  }

  update(dt, playerPos, camera) {
    this.time += dt; let engaged = null;
    for (const tb of this.towers) {
      if (!tb.alive) continue; const d = playerPos.distanceTo(tb.pos);
      if (d < 85) tb.rig.update(dt, this.time, d < 28);
      if (d < 30) {
        engaged = tb;
        if (!tb.introPlayed) {
          tb.introPlayed = true; this.cinematicTimer = 2.6;
          this.cinematicStart.copy(playerPos).add(_off.set(0, 6, 0));
          this.cinematicTarget.copy(tb.pos).add(_off.set(0, 5.5, 0));
        }
      }
    }
    if (!engaged) for (const al of this.alphas) {
      if (!al.alive) continue; const d = playerPos.distanceTo(al.pos);
      if (d < 95) al.rig.update(dt, this.time, d < 28);
      if (d < 28) { engaged = al; break; }
    }
    this.activeBoss = engaged;
    this.onBossHudUpdate(engaged);

    if (this.cinematicTimer > 0 && camera && engaged) {
      this.cinematicTimer -= dt; const t = 1 - Math.max(0, this.cinematicTimer) / 2.6;
      _off.set(engaged.pos.x + Math.sin(t * 2.2) * 18, engaged.pos.y + 9, engaged.pos.z + Math.cos(t * 2.2) * 18);
      camera.position.copy(this.cinematicStart).lerp(_off, Math.min(1, t * 1.4)); camera.lookAt(this.cinematicTarget);
      return true;
    }
    if (engaged) {
      if (engaged.breakTimer > 0) engaged.breakTimer = Math.max(0, engaged.breakTimer - dt);
      else {
        engaged.rig.root.lookAt(playerPos.x, engaged.pos.y, playerPos.z);
        engaged.attackCd -= dt * (engaged.enraged ? 1.38 : 1);
        if (engaged.attackCd <= 0) {
          engaged.attackCd = engaged.kind === 'tower' ? 2.8 : 3.4;
          if (Math.random() < 0.52) this._barrage(engaged, playerPos, engaged.enraged ? 5 : 3);
          else this._spawnAoE(engaged.pos, ELEMENT_META[engaged.element].emissive, engaged.enraged ? 15 : 10, engaged.attack);
        }
      }
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i]; p.life -= dt; p.pos.addScaledVector(p.vel, dt); p.m.position.copy(p.pos);
      if (p.pos.distanceTo(playerPos) < 2.2) { this.onPlayerDamage(p.dmg); this.scene.remove(p.m); this.projectiles.splice(i, 1); }
      else if (p.life <= 0) { this.scene.remove(p.m); this.projectiles.splice(i, 1); }
    }
    for (let i = this.aoeRings.length - 1; i >= 0; i--) {
      const r = this.aoeRings[i]; r.life -= dt; const t = 1 - Math.max(0, r.life) / r.max;
      r.m.scale.setScalar(1 + t * r.maxR); r.m.material.opacity = (1 - t) * 0.9;
      if (!r.hit && t > 0.85) { r.hit = true; if (playerPos.distanceTo(r.center) < r.maxR) this.onPlayerDamage(r.dmg); }
      if (r.life <= 0) { this.scene.remove(r.m); this.aoeRings.splice(i, 1); }
    }
    return false;
  }
}
