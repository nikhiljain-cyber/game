export const CMD = {
  MOVE:            'MOVE',
  JUMP:            'JUMP',
  GLIDE_TOGGLE:    'GLIDE_TOGGLE',
  DODGE:           'DODGE',
  SELECT_SLOT:     'SELECT_SLOT',
  ATTACK:          'ATTACK',
  SHOOT:           'SHOOT',
  RELOAD:          'RELOAD',
  THROW_SPHERE:    'THROW_SPHERE',
  SUMMON_PAL:      'SUMMON_PAL',
  MOUNT_PAL:       'MOUNT_PAL',
  COMMAND_PAL:     'COMMAND_PAL',
  ASSIGN_WORK:     'ASSIGN_WORK',
  RECALL_ALL:      'RECALL_ALL',
  BUILD_STRUCTURE: 'BUILD_STRUCTURE',
  CRAFT:           'CRAFT'
};

export class InputCommandQueue {
  constructor() {
    this.queue = [];
    this.seq = 0;
  }
  enqueue(playerId, type, payload = {}) {
    this.queue.push({ seq: ++this.seq, playerId, type, payload, timestamp: Date.now() });
  }
  drain() {
    if (this.queue.length === 0) return [];
    const batch = this.queue.slice();
    this.queue.length = 0;
    return batch;
  }
}

const BUILD_COSTS = {
  workbench: { wood: 5, stone: 3 },
  campfire:  { wood: 4, stone: 0 },
  storage:   { wood: 5, stone: 2 },
  palbed:    { wood: 6, stone: 2 },
  fence:     { wood: 2, stone: 0 },
  wall:      { wood: 3, stone: 1 }
};

export function applyCommand(state, playerId, cmd, dt, getTerrainHeight = () => 14) {
  const p = state.players[playerId];
  if (!p) return;
  const pl = cmd.payload || {};

  switch (cmd.type) {
    case CMD.MOVE: {
      if (p.rollTimer > 0) break;
      const len = Math.hypot(pl.moveX || 0, pl.moveZ || 0);
      const nx = len > 0.01 ? pl.moveX / len : 0;
      const nz = len > 0.01 ? pl.moveZ / len : 0;
      const mounted = p.mountedPalId && state.pals[p.mountedPalId];
      const canSprint = Boolean(pl.sprint) && len > 0.01 && !p.gliding && p.stamina > 2;
      const speed = p.gliding ? 12.0 : (mounted ? (canSprint ? 19.5 : 13.8) : (canSprint ? 10.8 : 6.8));

      if (canSprint) p.stamina = Math.max(0, p.stamina - 20 * dt);
      p.vel.x = nx * speed;
      p.vel.z = nz * speed;
      if (len > 0.01) p.yaw = Math.atan2(nx, nz);
      else if (typeof pl.aimYaw === 'number' && p.activeSlot === 3) p.yaw = pl.aimYaw;
      state.markDirty('players', p.id);
      break;
    }
    case CMD.JUMP: {
      if (p.grounded) {
        p.vel.y = p.mountedPalId ? 13.4 : 10.6;
        p.grounded = false;
        state.markDirty('players', p.id);
      }
      break;
    }
    case CMD.GLIDE_TOGGLE: {
      if (!p.grounded && !p.mountedPalId && p.hasGlider) {
        p.gliding = !p.gliding;
        state.markDirty('players', p.id);
      }
      break;
    }
    case CMD.DODGE: {
      if (p.rollTimer <= 0 && p.rollCd <= 0 && p.stamina >= 24) {
        p.stamina -= 24;
        const len = Math.hypot(pl.dirX || 0, pl.dirZ || 0) || 1;
        const dx = (pl.dirX || -Math.sin(p.yaw)) / len;
        const dz = (pl.dirZ || -Math.cos(p.yaw)) / len;
        p.vel.x = dx * 15.2;
        p.vel.z = dz * 15.2;
        p.yaw = Math.atan2(dx, dz);
        p.rollTimer = 0.48;
        p.iframeTimer = 0.42;
        p.rollCd = 1.15;
        state.markDirty('players', p.id);
      }
      break;
    }
    case CMD.SELECT_SLOT: {
      const slot = Number(pl.slot) || 0;
      if (slot >= 0 && slot <= 3) { p.activeSlot = slot; state.markDirty('players', p.id); }
      break;
    }
    case CMD.ATTACK: {
      if (p.swingTimer <= 0) {
        p.swingTimer = 0.32;
        const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
        for (const pal of Object.values(state.pals)) {
          if (pal.ownerId || pal.hp <= 0) continue;
          const dx = pal.pos.x - p.pos.x, dz = pal.pos.z - p.pos.z, d = Math.hypot(dx, dz);
          if (d < 4.2 && (dx * fx + dz * fz) / Math.max(0.01, d) > 0.1) {
            const dmg = p.activeSlot === 1 ? 22 : 12;
            pal.hp = Math.max(0, pal.hp - dmg);
            pal.aiState = 'CHASE';
            pal.targetId = p.id;
            state.markDirty('pals', pal.id);
            if (pal.hp <= 0) state.removeEntity('pals', pal.id);
            break;
          }
        }
        state.markDirty('players', p.id);
      }
      break;
    }
    case CMD.SHOOT: {
      if (p.hasMusket && p.reloadTimer <= 0 && p.magAmmo > 0) {
        p.magAmmo -= 1;
        state.addEntity('projectiles', {
          kind: 'bullet', ownerId: p.id,
          pos: { x: p.pos.x, y: p.pos.y + 1.45, z: p.pos.z },
          vel: { x: (pl.dirX || 0) * 60, y: (pl.dirY || 0) * 60, z: (pl.dirZ || -1) * 60 },
          damage: 34, life: 1.5
        });
        state.markDirty('players', p.id);
      }
      break;
    }
    case CMD.RELOAD: {
      if (p.hasMusket && p.reloadTimer <= 0 && p.magAmmo < 4 && state.baseStorage.ammo > 0) {
        p.reloadTimer = 1.35;
        state.markDirty('players', p.id);
      }
      break;
    }
    case CMD.THROW_SPHERE: {
      const key = pl.isMega ? 'mega' : 'sphere';
      if (state.baseStorage[key] > 0) {
        state.baseStorage[key] -= 1;
        state.addEntity('projectiles', {
          kind: pl.isMega ? 'mega_sphere' : 'sphere', ownerId: p.id,
          pos: { x: p.pos.x, y: p.pos.y + 1.5, z: p.pos.z },
          vel: { x: (pl.dirX || 0) * 22, y: (pl.dirY || 0) * 22 + 5.5, z: (pl.dirZ || -1) * 22 },
          captureBonus: pl.isMega ? 0.35 : 0.0, life: 3.5
        });
        state.markDirty('globals');
      }
      break;
    }
    case CMD.SUMMON_PAL: {
      const idx = typeof pl.partyIndex === 'number' ? pl.partyIndex : 0;
      const entry = p.party[idx];
      if (!entry) break;
      if (p.summonedPalId && state.pals[p.summonedPalId]) {
        state.removeEntity('pals', p.summonedPalId);
        p.summonedPalId = null; p.mountedPalId = null;
      } else {
        const pal = state.addEntity('pals', {
          palId: entry.palId, level: entry.level, ownerId: p.id, role: 'ally',
          stance: 'GUARD', aiState: 'FOLLOW',
          pos: { x: p.pos.x + 2.2, y: p.pos.y, z: p.pos.z }, yaw: p.yaw,
          hp: entry.hp, maxHp: entry.maxHp, targetId: null
        });
        p.summonedPalId = pal.id;
      }
      state.markDirty('players', p.id);
      break;
    }
    case CMD.MOUNT_PAL: {
      if (p.mountedPalId) p.mountedPalId = null;
      else if (p.summonedPalId && state.pals[p.summonedPalId]) p.mountedPalId = p.summonedPalId;
      state.markDirty('players', p.id);
      break;
    }
    case CMD.COMMAND_PAL: {
      const ally = p.summonedPalId && state.pals[p.summonedPalId];
      if (ally) {
        ally.stance = pl.stance === 'ATTACK' ? 'ATTACK' : 'GUARD';
        ally.targetId = pl.targetId || null;
        state.markDirty('pals', ally.id);
      }
      break;
    }
    case CMD.BUILD_STRUCTURE: {
      const cost = BUILD_COSTS[pl.type];
      if (!cost) break;
      if (state.baseStorage.wood >= cost.wood && state.baseStorage.stone >= cost.stone) {
        state.baseStorage.wood -= cost.wood; state.baseStorage.stone -= cost.stone;
        state.addEntity('structures', { type: pl.type, ownerId: p.id, pos: { x: pl.x, y: getTerrainHeight(pl.x, pl.z), z: pl.z }, rotY: pl.rotY || 0 });
        state.markDirty('globals');
      }
      break;
    }
    case CMD.RECALL_ALL: {
      for (const pal of Object.values(state.pals)) {
        if (pal.ownerId === p.id && pal.role === 'worker') state.removeEntity('pals', pal.id);
      }
      break;
    }
  }
}

export function stepSimulation(state, dt, getTerrainHeight = () => 14) {
  state.tick += 1;
  state.timeOfDay = (state.timeOfDay + dt / 240) % 1.0;

  for (const p of Object.values(state.players)) {
    if (p.rollTimer > 0) p.rollTimer = Math.max(0, p.rollTimer - dt);
    if (p.iframeTimer > 0) p.iframeTimer = Math.max(0, p.iframeTimer - dt);
    if (p.rollCd > 0) p.rollCd = Math.max(0, p.rollCd - dt);
    if (p.swingTimer > 0) p.swingTimer = Math.max(0, p.swingTimer - dt);
    if (p.reloadTimer > 0) {
      p.reloadTimer = Math.max(0, p.reloadTimer - dt);
      if (p.reloadTimer === 0) {
        const take = Math.min(4 - p.magAmmo, state.baseStorage.ammo);
        p.magAmmo += take; state.baseStorage.ammo -= take;
        state.markDirty('globals');
      }
    }
    if (p.rollTimer <= 0 && Math.hypot(p.vel.x, p.vel.z) < 0.2) {
      p.stamina = Math.min(p.maxStamina, p.stamina + 22 * dt);
    }

    p.vel.y = p.gliding ? Math.max(-2.8, p.vel.y - 6 * dt) : (p.vel.y - 25 * dt);
    p.pos.x += p.vel.x * dt; p.pos.z += p.vel.z * dt; p.pos.y += p.vel.y * dt;

    const gy = Math.max(getTerrainHeight(p.pos.x, p.pos.z), p.gliding ? 0.2 : -0.5);
    if (p.pos.y <= gy) { p.pos.y = gy; p.vel.y = 0; p.grounded = true; p.gliding = false; }

    if (p.mountedPalId && state.pals[p.mountedPalId]) {
      const m = state.pals[p.mountedPalId];
      m.pos = { ...p.pos }; m.yaw = p.yaw;
      state.markDirty('pals', m.id);
    }
    state.markDirty('players', p.id);
  }

  for (const pr of Object.values(state.projectiles)) {
    pr.life -= dt;
    if (pr.kind !== 'bullet') pr.vel.y -= 20 * dt;
    pr.pos.x += pr.vel.x * dt; pr.pos.y += pr.vel.y * dt; pr.pos.z += pr.vel.z * dt;

    let remove = pr.life <= 0 || pr.pos.y <= getTerrainHeight(pr.pos.x, pr.pos.z);
    if (!remove) {
      for (const pal of Object.values(state.pals)) {
        if (pal.ownerId === pr.ownerId || pal.hp <= 0) continue;
        if (Math.hypot(pr.pos.x - pal.pos.x, pr.pos.y - (pal.pos.y + 0.9), pr.pos.z - pal.pos.z) < 1.35) {
          if (pr.kind === 'bullet') {
            pal.hp = Math.max(0, pal.hp - pr.damage);
            pal.aiState = 'CHASE'; pal.targetId = pr.ownerId;
            state.markDirty('pals', pal.id);
            if (pal.hp <= 0) state.removeEntity('pals', pal.id);
          } else {
            const chance = Math.min(0.98, 0.25 + (1 - pal.hp / pal.maxHp) * 0.65 + (pr.captureBonus || 0));
            if (Math.random() < chance && state.players[pr.ownerId]?.party.length < 6) {
              state.players[pr.ownerId].party.push({ palId: pal.palId, level: pal.level, hp: pal.hp, maxHp: pal.maxHp });
              state.markDirty('players', pr.ownerId);
              state.removeEntity('pals', pal.id);
            }
          }
          remove = true; break;
        }
      }
    }
    if (remove) state.removeEntity('projectiles', pr.id);
    else state.markDirty('projectiles', pr.id);
  }
}