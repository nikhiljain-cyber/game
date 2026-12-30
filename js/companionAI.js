import * as THREE from 'three';
import { getTerrainHeight } from './world.js';
import { resolveCircleSlide } from './collisionSystem.js';
import { getCompanionBond } from './companionBond.js';

const _delta = new THREE.Vector3();
const _side = new THREE.Vector3();

export class BondedCompanionAI {
  constructor(scene, { buildPalRig, getColliders, onStrike } = {}) {
    this.scene = scene;
    this.buildPalRig = buildPalRig;
    this.getColliders = getColliders;
    this.onStrike = onStrike || (() => {});
    this.owner = null;
    this.rig = null;
    this.pos = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.attackTarget = null;
    this.commandTimer = 0;
    this.attackCooldown = 0;
    this.attackTimer = 0;
    this.scale = 1;
  }

  command(target) {
    if (!target?.alive || target.hp <= 0) return;
    this.attackTarget = target;
    this.commandTimer = 7;
  }

  _setOwner(companion, playerPos) {
    if (this.rig) this.scene.remove(this.rig.root);
    this.owner = companion;
    this.rig = null;
    if (!companion) return;
    const def = companion.spec;
    if (!def || !this.buildPalRig) return;
    this.scale = Math.max(0.55, Math.min(1.18, (Number(def.scale) || 1) * 0.72));
    this.rig = this.buildPalRig(def, { scaleOverride: this.scale });
    this.pos.copy(playerPos);
    this.scene.add(this.rig.root);
  }

  update(dt, time, player, party, focusTarget, threats = []) {
    const companion = party?.[0] || null;
    if (companion !== this.owner) this._setOwner(companion, player.pos);
    if (!companion || !this.rig || dt <= 0) return;

    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.attackTimer = Math.max(0, this.attackTimer - dt);
    this.commandTimer = Math.max(0, this.commandTimer - dt);
    if (this.attackTarget && (!this.attackTarget.alive || this.attackTarget.hp <= 0 || this.commandTimer <= 0)) this.attackTarget = null;
    if (!this.attackTarget && focusTarget?.alive && focusTarget.hp > 0 && focusTarget.pos.distanceTo(player.pos) < 30) {
      this.attackTarget = focusTarget;
      this.commandTimer = 2.2;
    }
    if (!this.attackTarget) {
      let nearest = null;
      let nearestDistance = 13;
      for (const threat of threats) {
        if (!threat?.alive || threat.hp <= 0) continue;
        const distance = threat.pos.distanceTo(player.pos);
        const hostile = Boolean(threat.kind || threat.aiProvoked || threat.aiAggressive || ['chase', 'windup', 'attack'].includes(threat.aiMode));
        if (hostile && distance < nearestDistance) { nearest = threat; nearestDistance = distance; }
      }
      if (nearest) { this.attackTarget = nearest; this.commandTimer = 1.4; }
    }

    const target = this.attackTarget;
    const forwardX = Math.sin(player.yaw), forwardZ = Math.cos(player.yaw);
    let desiredX = player.pos.x - forwardX * 2.15 + Math.cos(player.yaw) * 1.05;
    let desiredZ = player.pos.z - forwardZ * 2.15 - Math.sin(player.yaw) * 1.05;
    let standOff = 1.5;
    if (target && target.pos.distanceTo(player.pos) < 30) {
      _delta.copy(target.pos).sub(player.pos).setY(0);
      if (_delta.lengthSq() < 0.001) _delta.set(forwardX, 0, forwardZ);
      _delta.normalize();
      _side.set(-_delta.z, 0, _delta.x);
      const targetScale = target.kind === 'tower' ? 3.4 : Math.max(0.7, (Number(target.def?.scale) || 1) * 0.72);
      standOff = targetScale + 0.8;
      desiredX = target.pos.x - _delta.x * standOff + _side.x * 0.55;
      desiredZ = target.pos.z - _delta.z * standOff + _side.z * 0.55;
    }
    const dx = desiredX - this.pos.x, dz = desiredZ - this.pos.z;
    const distance = Math.hypot(dx, dz);
    const stopDistance = target ? 0.45 : 0.8;
    const speed = target ? 7.2 : (distance > 5 ? 8.2 : 5.5);
    const moveScale = distance > stopDistance ? Math.min(1, speed * dt / Math.max(distance, 0.001)) : 0;
    const moveX = dx * moveScale, moveZ = dz * moveScale;
    const colliders = this.getColliders?.(this.pos.x, this.pos.z, moveX, moveZ, this.pos.y, target) || [];
    const resolved = resolveCircleSlide({
      x: this.pos.x, z: this.pos.z, dx: moveX, dz: moveZ,
      radius: Math.max(0.32, Math.min(0.62, this.scale * 0.46)),
      height: Math.max(1.25, this.scale * 1.9), feetY: this.pos.y, colliders
    });
    this.pos.x = resolved.x;
    this.pos.z = resolved.z;
    this.pos.y = getTerrainHeight(this.pos.x, this.pos.z);
    this.velocity.set(dt > 1e-5 ? resolved.movedX / dt : 0, 0, dt > 1e-5 ? resolved.movedZ / dt : 0);

    const targetDistance = target ? Math.hypot(target.pos.x - this.pos.x, target.pos.z - this.pos.z) : Infinity;
    const attackRange = target ? standOff + 1.2 : 0;
    if (target && targetDistance <= attackRange && this.attackCooldown <= 0) {
      this.attackCooldown = Math.max(1.75, 2.7 - getCompanionBond(companion).tier * 0.18);
      this.attackTimer = 0.42;
      this.onStrike({ companion, target, pos: this.pos, bond: getCompanionBond(companion) });
    }

    const faceX = target && targetDistance <= attackRange + 2 ? target.pos.x - this.pos.x : this.velocity.x;
    const faceZ = target && targetDistance <= attackRange + 2 ? target.pos.z - this.pos.z : this.velocity.z;
    if (Math.hypot(faceX, faceZ) > 0.05) {
      const yaw = Math.atan2(faceX, faceZ);
      const turn = THREE.MathUtils.euclideanModulo(yaw - this.rig.root.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
      this.rig.root.rotation.y += turn * Math.min(1, dt * 8.5);
    }
    this.rig.root.position.copy(this.pos);
    const arch = companion.spec.bodyArchetype;
    const attackClip = ['quadruped', 'serpent'].includes(arch) ? 'attackbite' :
      (['quadruped-heavy', 'golem'].includes(arch) ? 'attackslam' :
        (['avian', 'floating'].includes(arch) ? 'attackcast' : 'attacklunge'));
    this.rig.update(dt, time, this.velocity.lengthSq() > 0.2, this.attackTimer > 0 ? attackClip : null);
  }
}
