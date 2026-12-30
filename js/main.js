import * as THREE from 'three';
import { PALDEX } from '../data/palRegistry.js';
import { LocalTransport } from '../net/transport.js';
import { AssetLoader } from './assetLoader.js';
import { MaterialLibrary } from './materialLibrary.js';
import { WorldManager as TerrainWorldManager, getTerrainHeight, getDominantBiome } from './world.js';
import { GraphicsPipeline } from './graphics.js';
import { GraphicsPackManager } from './graphicsPackManager.js';
import { WeatherSystem } from './weather.js';
import { TimeCycleController } from './timeCycle.js';
import { VFXEngine } from './vfx.js';
import { SoundEngine } from './audio.js';
import { PlayerModel } from './playerModel.js';
import { applyCharacterToPlayerModel, CharacterCreatorUI, loadSavedCharacter } from './characterCreator.js';
import { buildPalRig } from './palMeshBuilder.js';
import { BossSystem } from './bossSystem.js';
import { CombatJuice, TargetLockController, BossPostureBarUI } from './combatFeel.js';
import { BaseManager } from './baseManager.js';
import { BreedingSystem } from './breeding.js';
import { EvolutionSystem } from './evolutionSystem.js';
import { PaldexManager } from './paldexManager.js';
import { PaldexUI } from './paldexUI.js';
import { StoryManager } from './storyManager.js';
import { AchievementsManager } from './achievements.js';
import { MapNavigationSystem } from './mapUI.js';
import { QuickPopCoop } from './coopQuickPop.js';
import { SaveSystem } from './saveSystem.js';
import { WorldManager as MultiWorldManager } from './worldManager.js';
import { clampFrameDelta, safeRun, canPlaceWithoutOverlap, instanceRepeatedMeshes } from './engineHardening.js';
import { PerfMonitor, stepPalThrottled } from './perfMonitor.js';
import { UIManager } from './ui.js';
import { appendNearbyColliders, resolveCircleSlide } from './collisionSystem.js';
import { getCompanionBond, awardCompanionBond } from './companionBond.js';
import { BondedCompanionAI } from './companionAI.js';

const PLAYER_BODY_RADIUS = 0.42;
const PLAYER_BODY_HEIGHT = 1.86;

class PalCraftGame {
  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    document.getElementById('game-canvas-container').appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.45, 12000);

    this.sfx = new SoundEngine();
    this.perf = new PerfMonitor(this.renderer);
    this.timeCycle = new TimeCycleController({ dayDurationSec: 240, startTimeOfDay: 0.36 });
    this.assets = new AssetLoader();
    this.materials = new MaterialLibrary();
    this.terrainWorld = new TerrainWorldManager(this.scene, this.assets, this.materials);
    this.vfx = new VFXEngine(this.scene);
    this.weather = new WeatherSystem(this.materials, this.terrainWorld.dressing, this.vfx);

    this.graphics = new GraphicsPipeline(this.renderer, this.scene, this.camera, {
      getTerrainHeight, worldSize: 12288, waterLevel: 0.0,
      onRenderDistanceChange: (r) => this.terrainWorld.setViewRadius(r),
      onGrassDensityChange: (density) => this.terrainWorld.setGrassDensity(density)
    });
    this.packMgr = new GraphicsPackManager({ graphicsPipeline: this.graphics, materialLibrary: this.materials, onNotify: (m, t) => this.ui.showToast(m, t) });

    this.playerModel = new PlayerModel(); this.scene.add(this.playerModel.root);
    this.characterConfig = loadSavedCharacter();
    applyCharacterToPlayerModel(this.playerModel, this.characterConfig);

    this.combat = new CombatJuice(this.scene, this.camera, this.vfx);
    this.lockOn = new TargetLockController(this.scene);
    this.bossBar = new BossPostureBarUI();
    this.bosses = new BossSystem(this.scene, {
      onBossHudUpdate: (b) => this.bossBar.update(b),
      onPlayerDamage: (d) => this._damagePlayer(d),
      onVictory: (inf) => { this.story?.emit('tower_defeat', { towerId: inf.arenaName }); this.achievements?.emit('tower'); },
      onNotify: (m, t) => this.ui.showToast(m, t)
    });

    this.paldexMgr = new PaldexManager(PALDEX, { onOpenRequest: () => this.paldexUI.open(), onNotify: (m, t) => this.ui.showToast(m, t) });
    this.achievements = new AchievementsManager({ onGrantReward: (r) => this._grantReward(r), onNotify: (m, t) => this.ui.showToast(m, t) });
    this.evolution = new EvolutionSystem({ vfx: this.vfx, audio: this.sfx, paldexManager: this.paldexMgr, achievementsManager: this.achievements, onNotify: (m, t) => this.ui.showToast(m, t) });
    this.paldexUI = new PaldexUI({ paldexManager: this.paldexMgr, evolutionSystem: this.evolution, soundEngine: this.sfx });
    this.story = new StoryManager(this.scene, getTerrainHeight, {
      onNotify: (m, t) => this.ui.showToast(m, t), onReward: (reward) => this._grantReward(reward),
      onEvent: (event) => this.achievements.emit(event)
    });
    this.base = new BaseManager(this.scene, getTerrainHeight, {
      buildPalRig, resolvePal: (id) => PALDEX.find((pal) => pal.id === Number(id)),
      canPlaceStructure: (type, x, z, radius) => this._canPlaceConstruction(type, x, z, radius),
      onBuildSpecial: (type) => this._buildBaseSpecial(type),
      onBuild: () => { this.story.emit('build'); this.achievements.emit('build', 1); },
      onDeploy: () => this.achievements.emit('deploy_worker'),
      onRefine: (_item, amount) => this.achievements.emit('refine_item', amount),
      onHarvest: (_item, amount) => this.achievements.emit('crop_harvest', amount),
      onNotify: (m, t) => this.ui.showToast(m, t)
    });
    this.breeding = new BreedingSystem(this.scene, getTerrainHeight, {
      palRegistry: PALDEX, buildPalRig,
      onDropItem: (k, a, x, z, c) => this.base.spawnDroppedItem(k, a, x, z, c),
      onHatched: (p) => {
        if (this.player.party.length >= 6) return false;
        this.player.party.push(p); this.paldexMgr.recordCaptured(p.typeId, p.level, 1); return true;
      },
      onEvent: (event) => this.achievements.emit(event),
      onNotify: (m, t) => this.ui.showToast(m, t)
    });
    this.map = new MapNavigationSystem(this.scene, {
      worldSize: 12288, getTerrainHeight, getDominantBiome,
      towers: this.bosses.towers, alphas: this.bosses.alphas, tablets: this.story.tabletNodes,
      onTeleport: (dest) => { this.player.pos.set(dest.x, dest.y, dest.z); this.terrainWorld.updateChunks(this.player.pos, true); },
      onUnlock: () => this.achievements.emit('waystone'),
      onNotify: (m, t) => this.ui.showToast(m, t)
    });

    this.transport = new LocalTransport(getTerrainHeight);
    this.coop = new QuickPopCoop(this.scene, this.camera, { transport: this.transport, getTerrainHeight, baseManager: this.base, targetLock: this.lockOn, onNotify: (m, t) => this.ui.showToast(m, t) });
    this.saveSystem = new SaveSystem({ onNotify: (m, t) => this.ui.showToast(m, t) });
    this.multiWorld = new MultiWorldManager(this.saveSystem, { onPlayWorld: (data, meta) => this._bootWorld(data, meta), onNotify: (m, t) => this.ui.showToast(m, t) });
    this.ui = new UIManager({
      graphicsPackManager: this.packMgr, graphicsPipeline: this.graphics, soundEngine: this.sfx, timeCycle: this.timeCycle,
      onOpenCharacter: () => this._openCharacterCreator(), canToggleMenu: () => !this._hasExternalModal()
    });

    this.player = { pos: new THREE.Vector3(0, 14, 6), vel: new THREE.Vector3(), hitImpulse: new THREE.Vector3(), yaw: Math.PI, hp: 100, maxHp: 100, stamina: 100, maxStamina: 100, speed: 0, grounded: true, gliding: false, hasGlider: true, hasMusket: true, magAmmo: 4, reserveAmmo: 16, reloadTimer: 0, rollTimer: 0, rollCd: 0, iframeTimer: 0, swingTimer: 0, attackCooldown: 0, isAiming: false, state: 'idle', party: [], mountedPal: null, summonedPal: null };
    this._collisionCandidates = [];
    this._threatCandidates = [];
    this._cameraBeforeShake = new THREE.Vector3(); this._cameraShake = new THREE.Vector3();
    this.companionAI = new BondedCompanionAI(this.scene, {
      buildPalRig,
      getColliders: (x, z, dx, dz, feetY, excludeActor) => this._collectMovementColliders(x, z, dx, dz, feetY, excludeActor),
      onStrike: (hit) => this._companionStrike(hit)
    });
    this.wildPals = []; this.activeSlot = 0; this.camYaw = 0; this.camPitch = 0.22; this.camDist = 6.2;
    this.input = { w: 0, s: 0, a: 0, d: 0, shift: 0, jump: 0 }; this.isLocked = false; this.isADS = false; this.playing = false; this.lastTime = performance.now();

    this._seedStarterEntities(); this.resourceNodes = []; this._bindControls();
    window.addEventListener('beforeunload', () => this._saveWorld());
    this.multiWorld.show(); requestAnimationFrame((t) => this._loop(t));
  }

  _seedStarterEntities() {
    this.player.party.push({ typeId: 'emberkit', spec: PALDEX[12], level: 3, hp: 98, maxHp: 98, stage: 1, stars: 1, san: 95, bondXp: 0 });
    for (let i = 0; i < 14; i++) {
      const def = PALDEX[i % 4 === 0 ? 0 : (i % 4 === 1 ? 12 : 72)];
      const a = (i / 14) * Math.PI * 2, d = 18 + Math.random() * 65, x = Math.cos(a) * d, z = Math.sin(a) * d, y = getTerrainHeight(x, z);
      const rig = buildPalRig(def); rig.root.position.set(x, y, z); this.scene.add(rig.root);
      const pos = new THREE.Vector3(x, y, z);
      this.wildPals.push({
        id: `wild_${i}`, typeId: def.id, def, rig, pos, homePos: pos.clone(),
        aiTarget: pos.clone(), aiVelocity: new THREE.Vector3(), aiSeed: (i + 1) * 2654435761 >>> 0,
        aiMode: 'idle', aiTimer: 0.35 + (i % 5) * 0.27, aiRadius: 12 + (i % 5) * 3,
        aiSpeed: def.bodyArchetype === 'floating' || def.bodyArchetype === 'avian' ? 3.0 : 2.1,
        aiAggressive: i === 3 || i === 9 || def.tier >= 4 || ['Dark', 'Dragon'].includes(def.element),
        aiProvoked: false, aiAggroTimer: 0, aiAttackCooldown: 2.0 + (i % 4) * 0.55,
        aiRanged: def.bodyArchetype === 'floating' || def.bodyArchetype === 'avian',
        aiAttackPoint: new THREE.Vector3(),
        hp: def.baseStats.hp, maxHp: def.baseStats.hp, level: 1 + (i % 4), alive: true, state: 'IDLE'
      });
    }
  }

  _appendActorCollider(out, actor, radius, height, queryX = NaN, queryZ = NaN, queryRange = Infinity) {
    if (!actor?.pos || actor.alive === false) return;
    const collider = actor._playerCollider || (actor._playerCollider = {});
    collider.x = actor.pos.x; collider.z = actor.pos.z;
    collider.radius = radius; collider.minY = actor.pos.y; collider.maxY = actor.pos.y + height;
    collider.kind = 'actor'; collider.active = true;
    if (Number.isFinite(queryRange)) {
      const reach = queryRange + radius;
      const dx = collider.x - queryX, dz = collider.z - queryZ;
      if (dx * dx + dz * dz > reach * reach) return;
    }
    out.push(collider);
  }

  _canPlaceConstruction(type, x, z, radius) {
    const colliders = [...this.terrainWorld.colliders];
    for (const structure of this.base.structures) colliders.push(...(structure.colliders || []));
    for (const group of [this.breeding.ranches, this.breeding.pens, this.breeding.incubators, this.breeding.condensers]) {
      for (const structure of group) colliders.push(...(structure.colliders || []));
    }
    for (const wild of this.wildPals) {
      const scale = Math.max(0.55, Number(wild.def?.scale) || 1);
      this._appendActorCollider(colliders, wild, Math.max(0.48, scale * 0.62), Math.max(1.55, scale * 2.2));
    }
    if (this.player && Math.hypot(x - this.player.pos.x, z - this.player.pos.z) < radius + PLAYER_BODY_RADIUS + 0.2) return false;
    return canPlaceWithoutOverlap(x, z, radius, colliders, 0.65, getTerrainHeight);
  }

  _collectMovementColliders(x, z, dx, dz, feetY, excludeActor = null) {
    const out = this._collisionCandidates;
    const travel = Math.hypot(dx, dz);
    const range = travel + PLAYER_BODY_RADIUS + 0.1;
    this.terrainWorld.queryColliders(x, z, range, out);
    for (const structure of this.base.structures) appendNearbyColliders(out, structure.colliders, x, z, range);
    for (const structure of this.breeding.ranches) appendNearbyColliders(out, structure.colliders, x, z, range);
    for (const structure of this.breeding.pens) appendNearbyColliders(out, structure.colliders, x, z, range);
    for (const structure of this.breeding.incubators) appendNearbyColliders(out, structure.colliders, x, z, range);
    for (const structure of this.breeding.condensers) appendNearbyColliders(out, structure.colliders, x, z, range);
    appendNearbyColliders(out, this.bosses.arenaColliders, x, z, range);
    for (const node of this.resourceNodes) if (!node.depleted) {
      const collider = node._playerCollider || (node._playerCollider = {});
      collider.x = node.x; collider.z = node.z; collider.minY = node.y;
      collider.radius = node.type === 'wood' ? 0.9 : (node.type === 'berry' ? 0.78 : 0.92);
      collider.maxY = node.y + (node.type === 'berry' ? 1.25 : 1.55); collider.kind = `resource-${node.type}`;
      appendNearbyColliders(out, collider, x, z, range);
    }
    for (const wild of this.wildPals) {
      if (wild === excludeActor) continue;
      const scale = Math.max(0.55, Number(wild.def?.scale) || 1);
      this._appendActorCollider(out, wild, Math.max(0.48, scale * 0.62), Math.max(1.55, scale * 2.2), x, z, range);
    }
    for (const boss of this.bosses.alphas) {
      if (boss === excludeActor) continue;
      const scale = Math.max(1, Number(boss.def?.scale) || 1);
      this._appendActorCollider(out, boss, Math.max(0.9, scale * 0.7), Math.max(2.2, scale * 2.5), x, z, range);
    }
    for (const boss of this.bosses.towers) {
      if (boss === excludeActor) continue;
      this._appendActorCollider(out, boss, 2.9 * 0.7, 2.9 * 2.5, x, z, range);
    }
    for (const worker of this.base.workers) {
      const scale = Math.max(0.55, Number(worker.palDef?.scale) || 0.95);
      this._appendActorCollider(out, worker, Math.max(0.44, scale * 0.55), Math.max(1.5, scale * 2.1), x, z, range);
    }
    for (const ranch of this.breeding.ranches) for (const occupant of ranch.occupants) {
      const scale = Math.max(0.55, Number(occupant.palDef?.scale) || 0.9);
      this._appendActorCollider(out, occupant, Math.max(0.42, scale * 0.52), Math.max(1.4, scale * 2.0), x, z, range);
    }
    for (const tablet of this.story.tabletNodes) appendNearbyColliders(out, tablet.colliders, x, z, range);
    return out;
  }

  _updateWildPal(wild, dt, playerPos, time, animate = true) {
    if (!wild.alive) return;
    if (wild.capturePending) {
      wild.captureTimer = Math.max(0, wild.captureTimer - dt);
      wild.rig.root.position.copy(wild.pos);
      wild.rig.update(dt, time, false, 'capture');
      if (wild.captureTimer <= 0) {
        wild.capturePending = false; wild.alive = false; wild.captured = true;
        this.scene.remove(wild.rig.root); this.lockOn.clear();
        this.player.party.push({ typeId: wild.def.id, spec: wild.def, level: wild.level, hp: wild.hp, maxHp: wild.maxHp, stage: 1, stars: 1, san: 95, bondXp: 0 });
        this.paldexMgr.recordCaptured(wild.def.id, wild.level, 1);
        this.sfx.playCaptureSuccess(wild.pos); this.story.emit('capture', { element: wild.def.element });
        this.story.emitCreatureTrigger(wild.def.slug || wild.def.id, 'captured', { level: wild.level, element: wild.def.element });
        this.achievements.emit('capture', { element: wild.def.element }); this.vfx.spawnCaptureFirework(wild.pos);
        this.ui.showToast(`Captured ${wild.def.name}! Added to your Party.`, 'success');
      }
      return;
    }
    wild.hitReactTimer = Math.max(0, (wild.hitReactTimer || 0) - dt);
    if (dt > 0) {
      const rand = () => {
        wild.aiSeed = (Math.imul(wild.aiSeed, 1664525) + 1013904223) >>> 0;
        return wild.aiSeed / 4294967296;
      };
      const dx = wild.pos.x - playerPos.x, dz = wild.pos.z - playerPos.z;
      const playerDistance = Math.hypot(dx, dz);
      wild.aiAttackCooldown = Math.max(0, wild.aiAttackCooldown - dt);
      wild.aiAggroTimer = Math.max(0, wild.aiAggroTimer - dt);
      wild.aiTimer -= dt;

      const provoked = wild.aiProvoked && wild.aiAggroTimer > 0;
      const noticeRadius = provoked ? 58 : (wild.aiAggressive ? 27 : 0);
      const inCombat = noticeRadius > 0 && playerDistance < noticeRadius;
      const attackRange = wild.aiRanged ? 10.5 : 2.65;
      if (inCombat) {
        if (!['windup', 'attack', 'recover'].includes(wild.aiMode)) wild.aiMode = 'chase';
        if (wild.aiMode === 'chase') {
          wild.aiTarget.set(playerPos.x, 0, playerPos.z);
          if (playerDistance <= attackRange && wild.aiAttackCooldown <= 0) {
            wild.aiMode = 'windup'; wild.aiTimer = wild.aiRanged ? 0.72 : 0.58;
            wild.aiAttackPoint.copy(playerPos);
            wild.aiAttackPoint.y = getTerrainHeight(playerPos.x, playerPos.z);
            const radius = wild.aiRanged ? 4.2 : 2.9;
            this.vfx.spawnBossTelegraph(wild.aiAttackPoint, wild.def.element, radius, wild.aiTimer);
          }
        } else if (wild.aiMode === 'windup' && wild.aiTimer <= 0) {
          wild.aiMode = 'attack'; wild.aiTimer = 0.34;
          const impact = wild.aiAttackPoint.clone().add(new THREE.Vector3(0, 0.85, 0));
          if (wild.aiRanged) {
            const origin = wild.pos.clone().add(new THREE.Vector3(0, 1.35, 0));
            this.vfx.spawnEnergyBeam(origin, impact, wild.def.element, 0.2);
          } else this.vfx.spawnElementalBurst(wild.def.element, wild.pos, 0.42);
          this.sfx.playElementalAttack(wild.def.element, wild.pos);
          const missRadius = wild.aiRanged ? 4.2 : 3.0;
          const miss = Math.hypot(playerPos.x - wild.aiAttackPoint.x, playerPos.z - wild.aiAttackPoint.z);
          if (miss <= missRadius && Math.abs(playerPos.y - wild.aiAttackPoint.y) < 3.4) {
          const attack = Math.max(5, Math.round((wild.def.baseStats.attack || 12) * (0.44 + wild.level * 0.06)));
            this._damagePlayer(attack, wild.pos);
          }
          wild.aiAttackCooldown = 2.15 + Math.min(1.0, wild.level * 0.12);
        } else if (wild.aiMode === 'attack' && wild.aiTimer <= 0) {
          wild.aiMode = 'recover'; wild.aiTimer = 0.52;
        } else if (wild.aiMode === 'recover' && wild.aiTimer <= 0) {
          wild.aiMode = 'chase';
        }
      } else if (wild.aiMode === 'chase' || wild.aiMode === 'windup' || wild.aiMode === 'attack' || wild.aiMode === 'recover') {
        wild.aiMode = 'return'; wild.aiTimer = 1.2; wild.aiTarget.copy(wild.homePos);
      } else if (wild.aiMode === 'flee' && wild.aiTimer <= 0) {
        wild.aiMode = 'return'; wild.aiTimer = 1.4; wild.aiTarget.copy(wild.homePos);
      } else if (wild.aiMode === 'return' && wild.aiTimer <= 0) {
        wild.aiMode = 'idle'; wild.aiTimer = 0.8 + rand() * 1.8;
      } else if (!wild.aiAggressive && !provoked && playerDistance < 10.5 && wild.aiMode !== 'flee') {
        wild.aiMode = 'flee'; wild.aiTimer = 2.1;
        const angle = Math.atan2(dz, dx) + (rand() - 0.5) * 0.8;
        const run = 13 + rand() * 8;
        wild.aiTarget.set(wild.pos.x + Math.cos(angle) * run, 0, wild.pos.z + Math.sin(angle) * run);
      } else if (wild.aiMode === 'idle' && wild.aiTimer <= 0) {
        if (rand() < 0.72) {
          wild.aiMode = 'wander'; wild.aiTimer = 2.4 + rand() * 3.8;
          const angle = rand() * Math.PI * 2, radius = 3 + rand() * wild.aiRadius;
          wild.aiTarget.set(wild.homePos.x + Math.cos(angle) * radius, 0, wild.homePos.z + Math.sin(angle) * radius);
        } else wild.aiTimer = 0.7 + rand() * 1.7;
      }

      const toX = wild.aiTarget.x - wild.pos.x, toZ = wild.aiTarget.z - wild.pos.z;
      const distance = Math.hypot(toX, toZ);
      const chaseStop = wild.aiRanged ? 8.4 : 2.15;
      const moving = (wild.aiMode === 'wander' || wild.aiMode === 'flee' || wild.aiMode === 'return' || wild.aiMode === 'chase') && distance > (wild.aiMode === 'chase' ? chaseStop : 1.15);
      const speedScale = wild.aiMode === 'chase' ? 1.5 : (wild.aiMode === 'flee' ? 2.0 : (wild.aiMode === 'return' ? 1.2 : 1));
      const speed = wild.aiSpeed * speedScale;
      const blend = Math.min(1, dt * (moving ? 5.2 : 7.0));
      const vx = moving ? (toX / Math.max(distance, 0.001)) * speed : 0;
      const vz = moving ? (toZ / Math.max(distance, 0.001)) * speed : 0;
      wild.aiVelocity.x += (vx - wild.aiVelocity.x) * blend;
      wild.aiVelocity.z += (vz - wild.aiVelocity.z) * blend;
      const moveX = wild.aiVelocity.x * dt, moveZ = wild.aiVelocity.z * dt;
      const scale = Math.max(0.55, Number(wild.def.scale) || 1);
      const colliders = this._collectMovementColliders(wild.pos.x, wild.pos.z, moveX, moveZ, wild.pos.y, wild);
      const resolved = resolveCircleSlide({
        x: wild.pos.x, z: wild.pos.z, dx: moveX, dz: moveZ,
        radius: Math.max(0.48, scale * 0.62), height: Math.max(1.55, scale * 2.2),
        feetY: wild.pos.y, colliders
      });
      wild.pos.x = resolved.x; wild.pos.z = resolved.z;
      if (dt > 1e-5) { wild.aiVelocity.x = resolved.movedX / dt; wild.aiVelocity.z = resolved.movedZ / dt; }

      const homeDistance = Math.hypot(wild.pos.x - wild.homePos.x, wild.pos.z - wild.homePos.z);
      if (homeDistance > wild.aiRadius * 1.8 && !inCombat && wild.aiMode !== 'flee') {
        wild.aiMode = 'return'; wild.aiTimer = 2.0; wild.aiTarget.copy(wild.homePos);
      }
      wild.pos.y = getTerrainHeight(wild.pos.x, wild.pos.z);
      if (wild.aiVelocity.lengthSq() > 0.12) {
        const yaw = Math.atan2(wild.aiVelocity.x, wild.aiVelocity.z);
        const delta = THREE.MathUtils.euclideanModulo(yaw - wild.rig.root.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
        wild.rig.root.rotation.y += delta * Math.min(1, dt * 8);
      } else if (inCombat) {
        const yaw = Math.atan2(playerPos.x - wild.pos.x, playerPos.z - wild.pos.z);
        const delta = THREE.MathUtils.euclideanModulo(yaw - wild.rig.root.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
        wild.rig.root.rotation.y += delta * Math.min(1, dt * 9);
      }
      wild.rig.root.position.copy(wild.pos);
    }
    const arch = wild.def.bodyArchetype;
    const attackClip = ['quadruped', 'serpent'].includes(arch) ? 'attackbite' :
      (['quadruped-heavy', 'golem'].includes(arch) ? 'attackslam' :
        (['avian', 'floating'].includes(arch) ? 'attackcast' : 'attacklunge'));
    const action = wild.hitReactTimer > 0 ? 'hit' : (wild.aiMode === 'attack' ? attackClip : (wild.aiMode === 'windup' ? 'attacktelegraph' : null));
    if (animate) wild.rig.update(dt, time, wild.aiVelocity.lengthSq() > 0.12, action);
  }

  _seedResourceNodes(seed = 1, saved = []) {
    for (const node of this.resourceNodes || []) {
      this.scene.remove(node.mesh);
      node.mesh.traverse((part) => { part.geometry?.dispose?.(); if (part.material) (Array.isArray(part.material) ? part.material : [part.material]).forEach((material) => material.dispose?.()); });
    }
    const specs = [
      { id: 'starter_wood', type: 'wood', x: -7, z: 7, amount: 4 },
      { id: 'starter_stone', type: 'stone', x: 8, z: 8, amount: 3 },
      { id: 'starter_ore', type: 'ore', x: 1, z: -5, amount: 2 },
      { id: 'starter_berry', type: 'berry', x: -8, z: -3, amount: 5 }
    ];
    const rotation = ((Number(seed) || 1) % 8) * (Math.PI / 32), cs = Math.cos(rotation), sn = Math.sin(rotation);
    const savedById = new Map((Array.isArray(saved) ? saved : []).map((entry) => [entry?.id, entry]));
    this.resourceNodes = specs.map((spec) => {
      const x = spec.x * cs - spec.z * sn, z = spec.x * sn + spec.z * cs, y = getTerrainHeight(x, z);
      const mesh = new THREE.Group();
      if (spec.type === 'wood') {
        const mat = new THREE.MeshStandardMaterial({ color: 0x98633b, roughness: 0.9, flatShading: true });
        const logGeo = new THREE.CylinderGeometry(0.36, 0.42, 2.5, 7);
        for (let i = 0; i < 3; i++) { const log = new THREE.Mesh(logGeo, mat); log.rotation.z = Math.PI / 2; log.position.set((i - 1) * 0.2, 0.38 + i * 0.12, (i - 1) * 0.42); mesh.add(log); }
      } else if (spec.type === 'berry') {
        const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 1), new THREE.MeshStandardMaterial({ color: 0x287a36, roughness: 0.82, flatShading: true })); bush.position.y = 0.72; mesh.add(bush);
        const berryGeo = new THREE.SphereGeometry(0.13, 8, 6);
        const berryMats = [new THREE.MeshBasicMaterial({ color: 0xfb7185 }), new THREE.MeshBasicMaterial({ color: 0xf43f5e })];
        for (let i = 0; i < 5; i++) { const berry = new THREE.Mesh(berryGeo, berryMats[i % 2]); const angle = i * 2.4; berry.position.set(Math.cos(angle) * 0.5, 0.68 + (i % 2) * 0.3, Math.sin(angle) * 0.5); mesh.add(berry); }
      } else {
        const ore = spec.type === 'ore';
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(ore ? 0.9 : 1.0, 1), new THREE.MeshStandardMaterial({ color: ore ? 0x334155 : 0x737b86, emissive: ore ? 0x0284c7 : 0x000000, emissiveIntensity: ore ? 0.42 : 0, roughness: 0.72, flatShading: true }));
        rock.position.y = 0.72; rock.scale.set(1.1, 0.85, 1); mesh.add(rock);
        if (ore) {
          const crystalGeo = new THREE.OctahedronGeometry(0.2, 0), crystalMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
          for (const [ox, oy, oz] of [[-0.3,0.9,0.2],[0.32,0.6,-0.24],[0.04,1.2,0.28]]) { const crystal = new THREE.Mesh(crystalGeo, crystalMat); crystal.position.set(ox, oy, oz); mesh.add(crystal); }
        }
      }
      mesh.userData.gpuBatchStats = instanceRepeatedMeshes(mesh, { minInstances: 2, namePrefix: `Resource ${spec.type}` });
      mesh.position.set(x, y, z); mesh.castShadow = true;
      const state = savedById.get(spec.id);
      const node = { ...spec, x, y, z, mesh, depleted: Boolean(state?.depleted), respawnSec: Math.max(0, Number(state?.respawnSec) || 0) };
      if (!node.depleted) this.scene.add(mesh);
      return node;
    });
  }

  _harvestResourceNode() {
    const node = this.resourceNodes.filter((entry) => !entry.depleted)
      .map((entry) => ({ entry, distance: Math.hypot(entry.x - this.player.pos.x, entry.z - this.player.pos.z) }))
      .filter((entry) => entry.distance <= 4.8).sort((a, b) => a.distance - b.distance)[0]?.entry;
    if (!node) return false;
    node.depleted = true; node.respawnSec = 75; this.scene.remove(node.mesh);
    this.base.storage[node.type] = (this.base.storage[node.type] || 0) + node.amount;
    this.player.attackCooldown = 0.42;
    if (node.type === 'wood') this.playerModel.triggerChopping();
    else if (node.type === 'stone' || node.type === 'ore') this.playerModel.triggerMining();
    else this.playerModel.triggerHarvest();
    this.story.emitItemTrigger(node.type, 'harvest', { amount: node.amount, x: node.x, z: node.z });
    this._awardCompanionBond(2);
    if (node.type === 'stone' || node.type === 'ore') this.sfx.playOreHit(this.player.pos);
    else if (node.type === 'wood') this.sfx.playWoodChop(this.player.pos);
    this.vfx.spawnFlash(new THREE.Vector3(node.x, node.y + 0.55, node.z), node.type === 'ore' ? 0x38bdf8 : 0x4ade80, 2.2, 0.16);
    this.ui.showToast(`Collected ${node.amount} ${node.type}.`, 'success');
    return true;
  }

  _updateResourceNodes(dt) {
    for (const node of this.resourceNodes) if (node.depleted) {
      node.respawnSec = Math.max(0, node.respawnSec - dt);
      if (node.respawnSec === 0) { node.depleted = false; this.scene.add(node.mesh); }
    }
  }

  _buildBaseSpecial(type) {
    const costs = {
      ranch: { wood: 8, stone: 4 },
      breedingPen: { wood: 10, stone: 6 },
      incubator: { wood: 6, ingot: 2 },
      condenser: { wood: 8, paldium: 8 }
    };
    const labels = { ranch: 'Ranch', breedingPen: 'Breeding Pen', incubator: 'Incubator', condenser: 'Condenser' };
    const cost = costs[type];
    if (!cost || !this.breeding) return false;
    const missing = Object.entries(cost).find(([key, amount]) => (this.base.storage[key] || 0) < amount);
    if (missing) { this.ui.showToast(`Not enough ${missing[0]} to build ${labels[type]}.`, 'warn'); return false; }
    const hub = this.base.structures.find((structure) => structure.type === 'palbox') || { x: this.player.pos.x, z: this.player.pos.z };
    const index = this.base.structures.length + this.breeding.ranches.length + this.breeding.pens.length + this.breeding.incubators.length + this.breeding.condensers.length;
    const angle = index * 2.399, radius = 5 + Math.floor(index / 6) * 3;
    const x = hub.x + Math.cos(angle) * radius, z = hub.z + Math.sin(angle) * radius;
    const collisionRadius = type === 'ranch' || type === 'breedingPen' ? 3.25 : (type === 'condenser' ? 1.55 : 0.9);
    if (!this._canPlaceConstruction(type, x, z, collisionRadius)) {
      this.ui.showToast(`There isn't enough clear ground for ${labels[type]}.`, 'warn'); return false;
    }
    const placed = this.breeding.placeStructure(type, x, z);
    if (!placed) return false;
    this.playerModel.triggerBuild();
    for (const [key, amount] of Object.entries(cost)) this.base.storage[key] -= amount;
    this.story.emit('build'); this.achievements.emit('build', 1);
    this.ui.showToast(`Built ${labels[type]}.`, 'success');
    return true;
  }

  _openCharacterCreator() {
    this.ui?.toggleMenu(false);
    document.exitPointerLock?.();
    if (!this.characterCreator) this.characterCreator = new CharacterCreatorUI({ onConfirm: (config) => {
      this.characterConfig = config; applyCharacterToPlayerModel(this.playerModel, config);
      this.ui.showToast(`Hero updated: ${config.name}`, 'success');
    } });
    this.characterCreator.open();
  }

  _bootWorld(data, meta) {
    this.playing = true;
    this.currentWorldMeta = meta; this.currentWorldData = data;
    this._worldBasePlaytime = Number(data.playtimeSec) || 0; this._worldSessionStart = performance.now(); this._lastWorldSave = this._worldSessionStart;
    const savedPlayer = data.player || {};
    const x = Number.isFinite(Number(savedPlayer.pos?.x)) ? Number(savedPlayer.pos.x) : 0;
    const z = Number.isFinite(Number(savedPlayer.pos?.z)) ? Number(savedPlayer.pos.z) : 6;
    this.player.pos.set(x, getTerrainHeight(x, z), z);
    this.player.vel.set(0, 0, 0); this.player.gliding = false; this.player.grounded = true;
    this.player.yaw = Number.isFinite(savedPlayer.yaw) ? savedPlayer.yaw : Math.PI;
    this.player.level = Math.max(1, Number(savedPlayer.level) || 1); this.player.xp = Math.max(0, Number(savedPlayer.xp) || 0); this.player.xpNext = Math.max(1, Number(savedPlayer.xpNext) || 100);
    this.player.maxHp = Math.max(1, Number(savedPlayer.maxHp) || this.player.maxHp);
    this.player.hp = Math.max(1, Math.min(this.player.maxHp, Number.isFinite(Number(savedPlayer.hp)) ? Number(savedPlayer.hp) : this.player.maxHp));
    this.player.maxStamina = Math.max(1, Number(savedPlayer.maxStamina) || this.player.maxStamina);
    this.player.stamina = Math.max(0, Math.min(this.player.maxStamina, Number.isFinite(Number(savedPlayer.stamina)) ? Number(savedPlayer.stamina) : this.player.maxStamina));
    this.player.hasGlider = savedPlayer.hasGlider ?? this.player.hasGlider;
    this.player.hasMusket = savedPlayer.hasMusket ?? this.player.hasMusket;
    this.player.magAmmo = Math.max(0, Number(savedPlayer.magAmmo) || 0);
    this.player.reserveAmmo = Math.max(0, Number(savedPlayer.reserveAmmo) || 0);
    this.activeSlot = Math.max(0, Math.min(3, Number(savedPlayer.activeSlot) || 0));
    if (Array.isArray(savedPlayer.party)) {
      this.player.party = savedPlayer.party.map((entry) => {
        const key = entry.typeId ?? entry.palId ?? entry.spec?.id ?? entry.spec?.slug;
        const spec = PALDEX.find((p) => p.id === key || p.slug === String(key).toLowerCase());
        if (!spec) return null;
        const maxHp = Number(entry.maxHp) || spec.baseStats.hp;
        return { ...entry, typeId: spec.id, spec, level: Number(entry.level) || 1, hp: Number(entry.hp) || maxHp, maxHp, bondXp: Math.max(0, Number(entry.bondXp) || 0) };
      }).filter(Boolean);
    }
    const seed = Number(meta.seed) || 1;
    for (let i = 0; i < this.wildPals.length; i++) {
      const wild = this.wildPals[i], hash = Math.imul((seed + i + 1) >>> 0, 2654435761) >>> 0;
      const angle = (i / this.wildPals.length) * Math.PI * 2 + ((hash % 1000) / 1000) * 0.28;
      const distance = 18 + (hash % 5800) / 100;
      const wx = Math.cos(angle) * distance, wz = Math.sin(angle) * distance;
      wild.pos.set(wx, getTerrainHeight(wx, wz), wz); wild.hp = wild.maxHp; wild.alive = true; wild.captured = false;
      wild.homePos.copy(wild.pos); wild.aiTarget.copy(wild.pos); wild.aiVelocity.set(0, 0, 0);
      wild.aiMode = 'idle'; wild.aiTimer = 0.35 + (i % 5) * 0.27;
      wild.aiProvoked = false; wild.aiAggroTimer = 0; wild.aiAttackCooldown = 2.0 + (i % 4) * 0.55;
      wild.rig.root.position.copy(wild.pos);
      // A Pal captured in the previously loaded world may have been removed
      // from the scene. Re-add every wild rig before applying this world's
      // captured/defeated lists below.
      this.scene.add(wild.rig.root);
    }
    this._seedResourceNodes(seed, data.resources);
    this.lockOn.clear(); this.bosses.activeBoss = null; this.bosses.cinematicTimer = 0;
    for (const projectile of this.bosses.projectiles) this.scene.remove(projectile.m);
    for (const ring of this.bosses.aoeRings) this.scene.remove(ring.m);
    this.bosses.projectiles.length = 0; this.bosses.aoeRings.length = 0;
    for (const boss of [...this.bosses.alphas, ...this.bosses.towers]) {
      boss.alive = true; boss.hp = boss.maxHp; boss.posture = 0; boss.breakTimer = 0;
      boss.attackCd = boss.kind === 'tower' ? 2.5 : 2.2; boss.enraged = false;
      if (boss.kind === 'tower') boss.introPlayed = false;
      boss.rig.root.position.copy(boss.pos); this.scene.add(boss.rig.root);
    }
    this.playerModel.setWeapon(['pickaxe_stone', 'spear', 'sphere', 'musket'][this.activeSlot]);
    this.base.loadForWorld(data.baseStorage, data.structures, data.baseWorkers);
    this.breeding.loadForWorld(data.breeding, this.player.party);
    this.timeCycle.dayCount = Math.max(1, Number(data.world?.dayCount) || 1);
    this.timeCycle.timeOfDay = Number.isFinite(data.world?.timeOfDay) ? data.world.timeOfDay : 0.36;
    this.story.loadForWorld(data.story, meta.worldId);
    this.map.loadForWorld(data.map, meta.worldId);
    this.achievements.loadForWorld(meta.worldId, data.achievements, data.world);
    this.paldexMgr.loadForWorld(data.paldex);
    for (const pal of this.player.party) {
      const id = pal.typeId ?? pal.spec?.id;
      if (this.paldexMgr.worldPaldex[id]?.status !== 'captured') this.paldexMgr.recordCaptured(id, pal.level || 1, pal.stage || 1);
    }
    const captured = new Set(data.capturedWildIds || []), defeated = new Set(data.defeatedWildIds || []);
    for (const wild of this.wildPals) if (captured.has(wild.id) || defeated.has(wild.id)) { wild.alive = false; this.scene.remove(wild.rig.root); }
    const defeatedBosses = new Set(data.defeatedBosses || []);
    for (const boss of [...this.bosses.alphas, ...this.bosses.towers]) if (defeatedBosses.has(boss.id)) { boss.alive = false; this.scene.remove(boss.rig.root); }
    this.terrainWorld.updateChunks(this.player.pos, true);
    this.packPromptOpen = true;
    this.packMgr.promptInitialPack({ onReady: () => { this.packPromptOpen = false; this.sfx.init(); } });
  }

  _saveWorld() {
    if (!this.currentWorldMeta || !this.multiWorld?.activeWorldId) return false;
    const base = this.base.exportForWorld();
    const payload = {
      version: 3, worldId: this.currentWorldMeta.worldId, worldName: this.currentWorldMeta.worldName,
      seed: this.currentWorldMeta.seed, difficulty: this.currentWorldMeta.difficulty,
      playtimeSec: this._worldBasePlaytime + Math.max(0, (performance.now() - this._worldSessionStart) / 1000),
      world: { worldSeed: this.currentWorldMeta.seed, dayCount: this.timeCycle.dayCount, timeOfDay: this.timeCycle.timeOfDay, weather: 'clear' },
      player: {
        pos: { x: this.player.pos.x, y: this.player.pos.y, z: this.player.pos.z }, yaw: this.player.yaw,
        hp: this.player.hp, maxHp: this.player.maxHp, stamina: this.player.stamina, maxStamina: this.player.maxStamina,
        level: this.player.level || 1, xp: this.player.xp || 0, xpNext: this.player.xpNext || 100,
        activeSlot: this.activeSlot, hasGlider: this.player.hasGlider, hasMusket: this.player.hasMusket,
        magAmmo: this.player.magAmmo, reserveAmmo: this.player.reserveAmmo,
        party: this.player.party.map((p) => ({ typeId: p.typeId ?? p.spec?.id, level: p.level || 1, hp: p.hp, maxHp: p.maxHp, stage: p.stage || 1, stars: p.stars || 1, san: p.san, hunger: p.hunger, traits: p.traits, bondXp: Math.max(0, Number(p.bondXp) || 0) }))
      },
      baseStorage: base.storage, structures: base.structures,
      baseWorkers: base.workers, breeding: this.breeding.exportForWorld(this.player.party),
      resources: this.resourceNodes.map(({ id, depleted, respawnSec }) => ({ id, depleted, respawnSec })),
      defeatedBosses: [...this.bosses.alphas, ...this.bosses.towers].filter((b) => !b.alive).map((b) => b.id),
      capturedWildIds: this.wildPals.filter((p) => !p.alive && p.captured).map((p) => p.id),
      defeatedWildIds: this.wildPals.filter((p) => !p.alive && !p.captured).map((p) => p.id),
      paldex: this.paldexMgr.exportForWorld(), achievements: this.achievements.exportForWorld(),
      story: this.story.exportForWorld(), map: this.map.exportForWorld(), keyItems: ['paldex']
    };
    this.currentWorldData = payload;
    return this.multiWorld.saveActiveWorld(payload);
  }

  _damagePlayer(amt, sourcePos = null) {
    if (this.player.iframeTimer > 0) { if (this.player.rollTimer > 0) this.achievements.emit('dodge_evade'); return; }
    this.player.hp = Math.max(0, this.player.hp - amt);
    this.player.iframeTimer = 0.24;
    this.combat.flashDamage(Math.min(1, 0.48 + amt / 34));
    const knockback = sourcePos ? this.player.pos.clone().sub(sourcePos).setY(0).normalize() : new THREE.Vector3(0, 0, 1);
    this.player.hitImpulse.addScaledVector(knockback, 5.4);
    this.combat.addDirectionalShake(knockback, 0.4);
    this.playerModel.triggerHit();
    if (this.player.hp <= 0) {
      this.playerModel.triggerFaint();
      this.player.hp = this.player.maxHp; this.player.pos.set(0, getTerrainHeight(0, 6), 6); this.player.vel.set(0, 0, 0);
      this.player.grounded = true; this.player.gliding = false; this.player.iframeTimer = 2;
      this.playerModel.setGliderVisible(false); this.ui.showToast('Fainted! Returned to camp.', 'error');
    }
  }

  _grantReward(r) {
    if (!r || typeof r !== 'object') return;
    if (r.spheres) this.base.storage.sphere += r.spheres;
    if (r.megaSpheres) this.base.storage.mega += r.megaSpheres;
    if (r.ingots) this.base.storage.ingot += r.ingots;
    if (r.techPoints) this.story.techPoints += r.techPoints;
    if (r.xp) {
      this.player.xp = (this.player.xp || 0) + r.xp;
      this.player.level = this.player.level || 1;
      this.player.xpNext = this.player.xpNext || 100;
      while (this.player.xp >= this.player.xpNext) { this.player.xp -= this.player.xpNext; this.player.level++; this.player.xpNext = Math.round(this.player.xpNext * 1.22); this.player.maxHp += 8; this.player.hp = this.player.maxHp; }
    }
  }

  _getAimTarget(maxDistance = 60) {
    const locked = this.lockOn.lockedTarget;
    if (locked?.alive && locked.hp > 0 && locked.pos.distanceTo(this.player.pos) <= maxDistance) return locked;
    const origin = this.camera.position, dir = this.camera.getWorldDirection(new THREE.Vector3()).normalize();
    let best = null, bestScore = Infinity;
    const candidates = [...this.wildPals, ...this.bosses.alphas, ...this.bosses.towers];
    for (const target of candidates) {
      if (!target.alive || target.hp <= 0) continue;
      const center = target.pos.clone().add(new THREE.Vector3(0, target.kind === 'tower' ? 5 : (target.kind === 'alpha' ? 1.8 : 1.05), 0));
      const to = center.sub(origin), along = to.dot(dir);
      if (along <= 0 || along > maxDistance) continue;
      const perpendicular = to.addScaledVector(dir, -along).length();
      const scale = target.kind === 'tower' ? 7 : (target.kind === 'alpha' ? 2.8 : Math.max(1.25, (target.def?.scale || 1) * 1.5));
      if (perpendicular > scale + along * 0.012) continue;
      const score = along + perpendicular * 2.5;
      if (score < bestScore) { best = target; bestScore = score; }
    }
    return best;
  }

  _findMeleeTarget(range = 4.4) {
    const locked = this.lockOn.lockedTarget;
    if (locked?.alive && locked.hp > 0 && locked.pos.distanceTo(this.player.pos) <= range + (locked.kind === 'tower' ? 3 : 0)) return locked;
    const forward = new THREE.Vector3(Math.sin(this.player.yaw), 0, Math.cos(this.player.yaw));
    let best = null, bestDist = Infinity;
    for (const target of [...this.wildPals, ...this.bosses.alphas, ...this.bosses.towers]) {
      if (!target.alive || target.hp <= 0) continue;
      const delta = target.pos.clone().sub(this.player.pos).setY(0), dist = delta.length();
      const reach = range + (target.kind === 'tower' ? 10 : (target.kind === 'alpha' ? 1.8 : 0));
      if (dist > reach || dist < 0.001 || delta.normalize().dot(forward) < 0.22) continue;
      if (dist < bestDist) { best = target; bestDist = dist; }
    }
    return best;
  }

  _damageTarget(target, baseDamage, { heavy = false, musket = false, sourcePos = this.player.pos, companionAttack = false } = {}) {
    if (!target?.alive || target.capturePending) return;
    const companion = this.player.party[0];
    const bond = getCompanionBond(companion);
    const linkedDamage = companion && !companionAttack ? Math.round(baseDamage * bond.damageMultiplier) : baseDamage;
    const result = this.combat.resolveHit({ attackerPos: sourcePos, target, baseDamage: linkedDamage, element: companion ? bond.element : 'Neutral', isHeavy: heavy, knockbackForce: musket ? 1.4 : (companionAttack ? 2.2 : 5.5) });
    if (companion) this._awardCompanionBond(companionAttack ? (target.kind ? 5 : 3) : (target.kind ? 14 : 8));
    if (target.kind) {
      const defeated = this.bosses.damageBoss(target, result.finalDmg);
      if (defeated && target.kind === 'alpha') { this.achievements.emit('alpha'); this.story.emit('alpha'); }
      return;
    }
    target.hp = Math.max(0, target.hp - result.finalDmg);
    target.rig.root.position.copy(target.pos);
    if (target.hp > 0) target.hitReactTimer = 0.26;
    if (!companionAttack) this.companionAI?.command(target);
    target.aiProvoked = true; target.aiAggroTimer = 18; target.aiAttackCooldown = Math.min(target.aiAttackCooldown, 0.28);
    if (!['windup', 'attack', 'recover'].includes(target.aiMode)) target.aiMode = 'chase';
    target.aiTimer = 0;
    if (target.hp > 0) return;
    target.alive = false; this.scene.remove(target.rig.root); this.lockOn.clear();
    this.base.storage.fiber = (this.base.storage.fiber || 0) + 1;
    this._grantReward({ xp: 12 + target.level * 2 });
    if (musket) this.achievements.emit('musket_kill');
    this.paldexMgr.recordSeen(target.def.id);
    this.ui.showToast(`Defeated ${target.def.name} · +1 Fiber`, 'success');
  }

  _awardCompanionBond(amount) {
    const companion = this.player.party[0];
    if (!companion) return;
    const upgraded = awardCompanionBond(companion, amount);
    if (upgraded.tier <= upgraded.previousTier) return;
    const companionName = companion.spec?.name || 'Companion';
    const id = companion.spec?.slug || companion.typeId || companion.spec?.id || 'unknown';
    this.ui.showToast(`${companionName} Bond ${['', 'I', 'II', 'III'][upgraded.tier]} · ${Math.round((upgraded.damageMultiplier - 1) * 100)}% linked damage`, 'success');
    this.story.emitCreatureTrigger(id, 'bond_rank', { tier: upgraded.tier });
  }

  _companionStrike({ companion, target, pos, bond }) {
    if (!target?.alive || target.hp <= 0) return;
    const from = pos.clone().add(new THREE.Vector3(0, 1.05, 0));
    const to = target.pos.clone().add(new THREE.Vector3(0, target.kind === 'tower' ? 4.4 : 0.85, 0));
    this.vfx.spawnEnergyBeam(from, to, bond.element, 0.14);
    this.vfx.spawnElementalBurst(bond.element, target.pos, 0.36);
    this.sfx.playElementalAttack(bond.element, pos);
    const damage = 7 + Math.round((Number(companion.level) || 1) * 1.25) + bond.tier * 2;
    this._damageTarget(target, damage, { sourcePos: pos, companionAttack: true, heavy: bond.tier >= 2 });
  }

  _throwSphere() {
    const target = this._getAimTarget(38);
    if (!target) { this.ui.showToast('Aim at a wild Pal to throw a Sphere.', 'info'); return; }
    if (target.kind) { this.ui.showToast('Alpha and tower Pals cannot be captured with a basic Sphere.', 'warn'); return; }
    if (this.player.party.length >= 6) { this.ui.showToast('Party is full. Visit your Base Palbox first.', 'warn'); return; }
    if (this.base.storage.sphere <= 0) { this.ui.showToast('No Spheres left. Craft more at an Assembly Bench.', 'warn'); return; }
    this.player.attackCooldown = 0.72;
    this.base.storage.sphere--;
    this.playerModel.triggerThrow(); this.sfx.playSphereThrow(this.player.pos);
    this.vfx.spawnCaptureSuction(target.pos, 3.2);
    const healthBonus = 1 - target.hp / Math.max(1, target.maxHp);
    const levelPenalty = Math.max(0, target.level - 3) * 0.035;
    const captureBonus = this.characterConfig?.perk?.captureBonus || 0;
    const chance = THREE.MathUtils.clamp(0.58 + healthBonus * 0.34 + captureBonus - levelPenalty, 0.12, 0.96);
    if (Math.random() >= chance) {
      this.vfx.spawnFlash(target.pos, 0x67e8f9, 3.2, 0.2);
      this.sfx.playCaptureFail(target.pos);
      this.ui.showToast(`${target.def.name} broke free. (${Math.round(chance * 100)}% chance)`, 'warn');
      return;
    }
    target.capturePending = true; target.captureTimer = 0.52; target.aiMode = 'captured';
    target.aiVelocity.set(0, 0, 0); target.aiAggroTimer = 0; this.lockOn.clear();
  }

  _useActiveTool() {
    if (this.player.attackCooldown > 0) return;
    if (this.activeSlot === 2) { this._throwSphere(); return; }
    if (this.activeSlot === 3) {
      if (this.player.magAmmo <= 0) { this.ui.showToast('Musket is empty. Press R to reload.', 'warn'); return; }
      this.player.attackCooldown = 0.36; this.player.magAmmo--;
      this.playerModel.triggerShoot(); this.sfx.playGunshot(this.player.pos);
      const target = this._getAimTarget(110);
      if (target) {
        const from = this.player.pos.clone().add(new THREE.Vector3(0, 1.45, 0));
        const to = target.pos.clone().add(new THREE.Vector3(0, target.kind === 'tower' ? 5 : 1, 0));
        this.vfx.spawnEnergyBeam(from, to, 'Electric', 0.12);
        this._damageTarget(target, 42, { heavy: true, musket: true });
      }
      return;
    }
    const isSpear = this.activeSlot === 1;
    const target = this._findMeleeTarget(isSpear ? 5.3 : 3.8);
    if (!target && !isSpear && this._harvestResourceNode()) return;
    this.player.attackCooldown = isSpear ? 0.48 : 0.34;
    this.player.stamina = Math.max(0, this.player.stamina - (isSpear ? 7 : 4));
    if (isSpear) this.playerModel.triggerSpear();
    else if (this.activeSlot === 0) this.playerModel.triggerMining();
    else this.playerModel.triggerMelee();
    this.sfx.playWeaponSwing(this.player.pos, isSpear);
    if (target) this._damageTarget(target, isSpear ? 26 : 15, { heavy: isSpear });
  }

  _hasBlockingUI() {
    return Boolean(this.characterCreator?.isOpen || this.ui?.menuOpen || this.paldexUI?.isOpen || this.map?.mapOpen || this.story?.journalOpen || this.achievements?.panelOpen || this.base?.panelOpen || this.breeding?.modalOpen || this.coop?.drawerOpen || this.packPromptOpen);
  }

  _hasExternalModal() {
    return Boolean(this.characterCreator?.isOpen || this.paldexUI?.isOpen || this.map?.mapOpen || this.story?.journalOpen || this.achievements?.panelOpen || this.base?.panelOpen || this.breeding?.modalOpen || this.coop?.drawerOpen || this.packPromptOpen);
  }

  _closeBlockingUI() {
    if (this.packPromptOpen) return;
    if (this.characterCreator?.isOpen) this.characterCreator.close();
    else if (this.paldexUI?.isOpen) this.paldexUI.close();
    else if (this.map?.mapOpen) this.map.toggleWorldMap(false);
    else if (this.story?.journalOpen) this.story.toggleJournal();
    else if (this.achievements?.panelOpen) this.achievements.togglePanel(false);
    else if (this.base?.panelOpen) this.base.closePanel();
    else if (this.breeding?.modalOpen) this.breeding.closePanel();
    else if (this.coop?.drawerOpen) this.coop.toggleDrawer(false);
    else if (this.ui?.menuOpen) this.ui.toggleMenu(false);
  }

  _bindControls() {
    const cvs = this.renderer.domElement;
    window.addEventListener('resize', () => { this.camera.aspect = window.innerWidth / window.innerHeight; this.camera.updateProjectionMatrix(); this.graphics.resize(window.innerWidth, window.innerHeight); });
    cvs.addEventListener('contextmenu', (e) => e.preventDefault());
    cvs.addEventListener('mousedown', (e) => {
      if (!this.playing) return; this.sfx.init();
      if (!this.isLocked) try { cvs.requestPointerLock?.(); } catch {}
      if (e.button === 1) { e.preventDefault(); this.lockOn.toggle(this.camera, this.player.pos, [...this.wildPals, ...this.bosses.alphas, ...this.bosses.towers]); return; }
      if (e.button === 2) { this.isADS = this.activeSlot === 3; this.player.isAiming = !this.isADS; return; }
      if (e.button === 0) this._useActiveTool();
    });
    window.addEventListener('mouseup', (e) => { if (e.button === 2) { this.isADS = false; this.player.isAiming = false; } });
    document.addEventListener('pointerlockchange', () => { this.isLocked = document.pointerLockElement === cvs; });
    window.addEventListener('mousemove', (e) => { if (this.isLocked) { this.camYaw -= e.movementX * 0.0024; this.camPitch = Math.max(-0.28, Math.min(1.12, this.camPitch + e.movementY * 0.0024)); } });
    window.addEventListener('wheel', (e) => { this.camDist = Math.max(6.4, Math.min(16, this.camDist + e.deltaY * 0.005)); }, { passive: true });
    window.addEventListener('keydown', (e) => {
      if (!this.playing) return;
      const c = e.code;
      if (c === 'Escape' && this._hasBlockingUI()) { this._closeBlockingUI(); return; }
      if (this._hasBlockingUI()) return;
      if (c === 'KeyW') this.input.w = 1; if (c === 'KeyS') this.input.s = 1; if (c === 'KeyA') this.input.a = 1; if (c === 'KeyD') this.input.d = 1;
      if (c === 'ShiftLeft' || c === 'ShiftRight') this.input.shift = 1;
      if (c === 'AltLeft' || c === 'AltRight' || (c === 'Space' && this.input.shift)) { if (this.player.rollCd <= 0 && this.player.stamina >= 24) { this.player.stamina -= 24; this.player.rollTimer = 0.48; this.player.iframeTimer = 0.42; this.player.rollCd = 1.15; this.playerModel.triggerRoll(); this.sfx.playDodgeRoll(); } return; }
      if (c === 'Space') { if (!this.player.grounded && this.player.hasGlider) { this.player.gliding = !this.player.gliding; this.playerModel.setGliderVisible(this.player.gliding); } else if (this.player.grounded) this.input.jump = 1; }
      if (c === 'Digit1') { this.activeSlot = 0; this.playerModel.setWeapon('pickaxe_stone'); }
      if (c === 'Digit2') { this.activeSlot = 1; this.playerModel.setWeapon('spear'); }
      if (c === 'Digit3') { this.activeSlot = 2; this.playerModel.setWeapon('sphere'); }
      if (c === 'Digit4') { this.activeSlot = 3; this.playerModel.setWeapon('musket'); }
      if (c === 'KeyR') {
        const room = Math.max(0, 4 - this.player.magAmmo), amount = Math.min(room, this.player.reserveAmmo);
        if (!amount) this.ui.showToast(this.player.magAmmo >= 4 ? 'Musket is already loaded.' : 'No reserve ammunition.', 'info');
        else { this.player.magAmmo += amount; this.player.reserveAmmo -= amount; this.playerModel.triggerReload(); this.sfx.playReload(); this.ui.showToast(`Reloaded ${amount} round${amount === 1 ? '' : 's'}.`, 'success'); }
      }
      if (c === 'KeyP') this.paldexUI.open();
      if (c === 'KeyM') this.map.toggleWorldMap();
      if (c === 'KeyJ') this.story.toggleJournal();
      if (c === 'KeyL') this.achievements.togglePanel();
      if (c === 'KeyN') this.coop.toggleDrawer();
      if (c === 'KeyC') this._openCharacterCreator();
      if (c === 'KeyE') {
        if (this.base.panelOpen) this.base.closePanel();
        else {
          const hub = this.base.structures.find((s) => s.type === 'palbox');
          if (hub && Math.hypot(hub.x - this.player.pos.x, hub.z - this.player.pos.z) <= 12) { this.base.openPanel(this.player.party, this.player.pos); document.exitPointerLock?.(); }
          else this.ui.showToast('Build a Base Palbox with B, then press E nearby.', 'info');
        }
      }
      if (c === 'KeyF') {
        const result = this.story.interactNearby(this.player.pos) || this.map.interactWaystone(this.player.pos) || this.breeding.tryInteractNearby(this.player.pos, this.player.party);
        if (result) this.playerModel.triggerInteract();
        if (!result) this.ui.showToast('Nothing nearby to interact with.', 'info');
      }
      if (c === 'KeyB' && canPlaceWithoutOverlap(this.player.pos.x + 3, this.player.pos.z + 3, 2, this.terrainWorld.colliders, 0.7, getTerrainHeight)) {
        const placed = this.base.placeStructure('palbox', this.player.pos.x + 3, this.player.pos.z + 3);
        if (placed) { this.playerModel.triggerBuild(); this._saveWorld(); }
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyW') this.input.w = 0; if (e.code === 'KeyS') this.input.s = 0; if (e.code === 'KeyA') this.input.a = 0; if (e.code === 'KeyD') this.input.d = 0;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.input.shift = 0;
    });
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const frameStart = performance.now();
    const rawDt = (now - this.lastTime) / 1000; this.lastTime = now;
    const dt = clampFrameDelta(rawDt);
    if (!this.playing) return;

    safeRun('frame', () => {
      this._cameraBeforeShake.copy(this.camera.position);
      const simDt = this.combat.step(dt);
      this._cameraShake.copy(this.camera.position).sub(this._cameraBeforeShake);
      const p = this.player;
      if (p.rollTimer > 0) p.rollTimer -= dt; if (p.iframeTimer > 0) p.iframeTimer -= dt; if (p.rollCd > 0) p.rollCd -= dt;
      if (p.attackCooldown > 0) p.attackCooldown = Math.max(0, p.attackCooldown - dt);

      const fx = -Math.sin(this.camYaw), fz = -Math.cos(this.camYaw), rx = Math.cos(this.camYaw), rz = -Math.sin(this.camYaw);
      const oldX = p.pos.x, oldZ = p.pos.z, wasGliding = p.gliding;
      let mx = (this.input.w - this.input.s) * fx + (this.input.d - this.input.a) * rx, mz = (this.input.w - this.input.s) * fz + (this.input.d - this.input.a) * rz;
      const len = Math.hypot(mx, mz); if (len > 0.01) { mx /= len; mz /= len; }
      const spr = this.input.shift && len > 0.01 && p.stamina > 2;
      const spd = p.gliding ? 12 : (spr ? 10.5 : 6.5);
      p.stamina = spr ? Math.max(0, p.stamina - 18 * dt) : Math.min(p.maxStamina, p.stamina + 20 * dt);
      const previousVX = p.vel.x, previousVZ = p.vel.z;
      const desiredVX = mx * spd, desiredVZ = mz * spd;
      const controlDt = Math.max(simDt, dt * 0.12);
      const accelRate = len > 0.01 ? (p.grounded ? (spr ? 27 : 22) : 8) : (p.grounded ? 34 : 4.5);
      const accelBlend = 1 - Math.exp(-accelRate * controlDt);
      p.vel.x += (desiredVX - p.vel.x) * accelBlend; p.vel.z += (desiredVZ - p.vel.z) * accelBlend;
      p.acceleration = Math.min(48, Math.hypot(p.vel.x - previousVX, p.vel.z - previousVZ) / Math.max(0.001, dt));
      if (this.input.jump && p.grounded) { p.vel.y = 10.5; p.grounded = false; this.input.jump = 0; }
      p.vel.y = p.gliding ? Math.max(-2.6, p.vel.y - 6 * simDt) : (p.vel.y - 25 * simDt);
      const moveX = p.vel.x * simDt + p.hitImpulse.x * dt;
      const moveZ = p.vel.z * simDt + p.hitImpulse.z * dt;
      const colliders = this._collectMovementColliders(p.pos.x, p.pos.z, moveX, moveZ, p.pos.y);
      const resolved = resolveCircleSlide({
        x: p.pos.x, z: p.pos.z, dx: moveX, dz: moveZ,
        radius: PLAYER_BODY_RADIUS, height: PLAYER_BODY_HEIGHT,
        feetY: p.pos.y, colliders
      });
      p.pos.x = resolved.x; p.pos.z = resolved.z;
      for (const normal of resolved.normals) {
        const intoWall = p.hitImpulse.x * normal.x + p.hitImpulse.z * normal.z;
        if (intoWall < 0) { p.hitImpulse.x -= normal.x * intoWall; p.hitImpulse.z -= normal.z * intoWall; }
      }
      p.hitImpulse.multiplyScalar(Math.exp(-dt * 7.5));
      p.pos.y += p.vel.y * simDt;
      p.speed = simDt > 1e-5 ? Math.hypot(resolved.movedX, resolved.movedZ) / simDt : 0;
      if (wasGliding) this.achievements.emit('glide_dist', Math.hypot(p.pos.x - oldX, p.pos.z - oldZ));
      const gy = Math.max(getTerrainHeight(p.pos.x, p.pos.z), p.gliding ? 0.2 : -0.5);
      const wasGrounded = p.grounded;
      if (p.pos.y <= gy) {
        const impactSpeed = Math.abs(p.vel.y);
        const landedHard = !wasGrounded && p.vel.y < -3.2;
        p.pos.y = gy; p.vel.y = 0; p.grounded = true;
        if (landedHard) this.playerModel.triggerLand(Math.min(1, impactSpeed / 12));
        if (p.gliding) { p.gliding = false; this.playerModel.setGliderVisible(false); }
      }
      if (len > 0.01) {
        const targetYaw = Math.atan2(mx, mz);
        const deltaYaw = THREE.MathUtils.euclideanModulo(targetYaw - p.yaw + Math.PI, Math.PI * 2) - Math.PI;
        const yawStep = deltaYaw * (1 - Math.exp(-dt * (p.grounded ? 15.5 : 7.5)));
        p.yaw += yawStep; p.turnRate = THREE.MathUtils.clamp(yawStep / Math.max(dt, 0.001), -7.5, 7.5);
      } else p.turnRate *= Math.exp(-dt * 9.0);
      const actuallyMoving = p.speed > 0.22;
      p.state = p.gliding ? 'glide' : (!p.grounded ? (p.vel.y > 0 ? 'jump' : 'fall') : (spr && actuallyMoving ? 'sprint' : (actuallyMoving ? 'walk' : 'idle')));

      this.terrainWorld.updateChunks(p.pos, false);
      const bm = getDominantBiome(p.pos.x, p.pos.z);
      const ws = this.weather.update(dt, p.pos, bm.key);
      this.achievements.verifyTimeIntegrity(this.timeCycle.dayCount, this.timeCycle.getEffectiveTimeOfDay(), this.timeCycle.mode);
      this.achievements.emit('biome_visit', bm.key);

      this.vfx.update(dt, p.pos, bm.key); this.sfx.setEnvironment(bm.key, ws.weather); this.sfx.update(dt, this.camera);
      this.base.update(simDt); this.breeding.update(simDt); this._updateResourceNodes(simDt); this.evolution.update(simDt); this.story.update(dt, now * 0.001);
      for (const wp of this.wildPals) if (wp.alive) {
        if (wp.pos.distanceTo(p.pos) < 34) this.paldexMgr.recordSeen(wp.def.id);
        stepPalThrottled(wp, simDt, p.pos, (w, wDt, animate) => this._updateWildPal(w, wDt, p.pos, now * 0.001, animate));
      }

      const inCine = this.bosses.update(simDt, p.pos, this.camera);
      const threats = this._threatCandidates;
      threats.length = 0;
      for (const wild of this.wildPals) threats.push(wild);
      for (const boss of this.bosses.alphas) threats.push(boss);
      for (const boss of this.bosses.towers) threats.push(boss);
      this.companionAI.update(simDt, now * 0.001, p, p.party, this.lockOn.lockedTarget || this.bosses.activeBoss, threats);
      if (!inCine) {
        this.camYaw = this.lockOn.update(dt, p.pos, this.camYaw, this.camPitch).yaw;
        const d = this.isADS ? 4.8 : this.camDist, ty = p.pos.y + 1.7;
        const cx = p.pos.x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * d, cy = ty + Math.sin(this.camPitch) * d, cz = p.pos.z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * d;
        this.camera.position.set(cx, Math.max(cy, getTerrainHeight(cx, cz) + 0.55), cz); this.camera.lookAt(p.pos.x, ty, p.pos.z);
      }
      this.camera.position.add(this._cameraShake);

      this.playerModel.root.position.copy(p.pos); this.playerModel.root.rotation.y = p.yaw;
      this.playerModel.update(dt, { state: p.state, speed: p.speed, acceleration: p.acceleration, turnRate: p.turnRate, isAiming: p.isAiming || this.isADS, aimPitch: this.camPitch });
      this.map.update(dt, p.pos, this.camYaw, { bases: this.base.structures.filter((s) => s.type === 'palbox'), wildPals: this.wildPals });
      this.coop.update(dt, p.pos, p.yaw, p.state, p.speed);
      this.graphics.update(dt, p.pos, bm.key, this.timeCycle, true); this.graphics.render();
      const renderMs = this.graphics.lastRenderMs;
      this.perf.update(rawDt, { world: this.terrainWorld, wildPals: this.wildPals, vfx: this.vfx, renderMs, cpuMs: Math.max(0, performance.now() - frameStart - renderMs) });
      this.ui.updateHUD({ player: p, storage: this.base.storage, activeSlot: this.activeSlot });
      if (now - this._lastWorldSave > 15000) { this._lastWorldSave = now; this._saveWorld(); }
    });
  }
}

window.addEventListener('DOMContentLoaded', () => new PalCraftGame());
