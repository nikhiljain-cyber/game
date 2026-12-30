#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GameState } from '../core/gameState.js';
import { InputCommandQueue, applyCommand, stepSimulation, CMD } from '../core/inputCommands.js';
import { LocalTransport } from '../net/transport.js';
import { QUALITY_PRESETS } from '../js/graphics.js';
import { CombatJuice, getElementMultiplier } from '../js/combatFeel.js';
import { disposeObject3DResources } from '../js/modelResourceCleanup.js';
import { clampFrameDelta } from '../js/engineHardening.js';
import { appendNearbyColliders, resolveCircleSlide } from '../js/collisionSystem.js';
import { TriggerBus } from '../js/triggerBus.js';
import { getCompanionBond, awardCompanionBond } from '../js/companionBond.js';
import { glbArmorTierFromNodeName, glbWeaponIdFromNodeName, isGlbGliderNodeName } from '../js/modelNodeMapping.js';

function readGlbDocument(relativePath) {
  const bytes = readFileSync(new URL(relativePath, import.meta.url));
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF', `${relativePath} must be a GLB`);
  let offset = 12;
  while (offset < bytes.length) {
    const length = bytes.readUInt32LE(offset); const type = bytes.readUInt32LE(offset + 4); offset += 8;
    if (type === 0x4e4f534a) return JSON.parse(bytes.toString('utf8', offset, offset + length));
    offset += length;
  }
  throw new Error(`${relativePath} has no JSON chunk`);
}

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k)
};

const suites = [
  ['Save/Load round-trip', () => {
    const a = new GameState(777);
    const p = a.createPlayer('player_1', 42, 18, -120);
    p.party.push({ palId: 'emberkit', level: 5, hp: 90, maxHp: 110 });
    a.baseStorage.wood = 99;
    a.addEntity('structures', { type: 'palbox', pos: { x: 10, y: 12, z: 10 }, rotY: 0 });
    localStorage.setItem('smoke_save', JSON.stringify(a.serializeSnapshot(false)));
    const b = new GameState(1);
    b.applySnapshot(JSON.parse(localStorage.getItem('smoke_save')));
    assert.equal(b.players.player_1.pos.x, 42);
    assert.equal(b.baseStorage.wood, 99);
    assert.equal(Object.keys(b.structures).length, 1);
  }],
  ['Graphics presets & delta clamp', () => {
    for (const k of ['low', 'medium', 'high', 'ultra']) assert.ok(QUALITY_PRESETS[k].shadowMapSize >= 512);
    assert.equal(clampFrameDelta(12.5), 0.05);
    assert.equal(clampFrameDelta(-1), 0.016);
    assert.equal(clampFrameDelta(NaN), 0.016);
  }],
  ['Mount/Dismount on slopes & water', () => {
    const tr = new LocalTransport((x) => (x > 20 ? -8 : Math.abs(x) * 1.4));
    const p = tr.localPlayer;
    p.party.push({ palId: 'emberkit', level: 3, hp: 80, maxHp: 80 });
    tr.sendCommand(CMD.SUMMON_PAL, { partyIndex: 0 }); tr.tick(0.016);
    tr.sendCommand(CMD.MOUNT_PAL); tr.tick(0.016);
    assert.equal(p.mountedPalId, p.summonedPalId);
    p.pos.x = 25;
    tr.sendCommand(CMD.MOVE, { moveX: 1, moveZ: 0, sprint: true });
    for (let i = 0; i < 15; i++) tr.tick(0.033);
    assert.ok(p.pos.y >= -0.5);
    tr.sendCommand(CMD.MOUNT_PAL); tr.tick(0.016);
    assert.equal(p.mountedPalId, null);
  }],
  ['Boss combat with active base workers', () => {
    const flatY = () => 14;
    const s = new GameState(100);
    const p = s.createPlayer('player_1', 0, 14, 0);
    p.hasMusket = true;
    const boss = s.addEntity('pals', { palId: 'infernokh', level: 44, pos: { x: 0, y: 14, z: -12 }, hp: 800, maxHp: 800 });
    const worker = s.addEntity('pals', { palId: 'woolip', level: 2, ownerId: p.id, role: 'worker', pos: { x: 8, y: 14, z: 4 }, hp: 60, maxHp: 60 });
    const q = new InputCommandQueue();
    q.enqueue(p.id, CMD.SHOOT, { dirX: 0, dirY: 0, dirZ: -1 });
    q.enqueue(p.id, CMD.DODGE, { dirX: 1, dirZ: 0 });
    for (const c of q.drain()) applyCommand(s, c.playerId, c, 0.016, flatY);
    for (let i = 0; i < 20; i++) stepSimulation(s, 0.033, flatY);
    assert.ok(boss.hp < 800);
    assert.ok(s.pals[worker.id]);
  }],
  ['Elemental matrix', () => {
    assert.equal(getElementMultiplier('Water', 'Fire').tag, 'SUPER EFFECTIVE');
    assert.equal(getElementMultiplier('Fire', 'Water').tag, 'RESISTED');
    assert.equal(getElementMultiplier('Ice', 'Dragon').mult, 1.5);
    assert.equal(getElementMultiplier('Dark', 'Neutral').mult, 1.5);
  }],
  ['Capsule obstacle collision, wall slide, and clearance', () => {
    const wall = { x: 0, z: 0, radius: 0.6, minY: 0, maxY: 3 };
    const blocked = resolveCircleSlide({ x: -3, z: 0, dx: 6, dz: 0, radius: 0.4, feetY: 0, colliders: [wall] });
    assert.ok(blocked.x < -0.99, 'fast movement must stop before crossing a wall');
    assert.ok(Math.hypot(blocked.x, blocked.z) >= 0.99, 'capsule must not overlap the obstacle');

    const sliding = resolveCircleSlide({ x: -2, z: 0, dx: 4, dz: 1, radius: 0.4, feetY: 0, colliders: [{ ...wall, radius: 1 }] });
    assert.ok(sliding.z > 0.8, 'remaining movement should slide along the obstacle');
    assert.ok(Math.hypot(sliding.x, sliding.z) >= 1.39, 'sliding must preserve collision clearance');

    const overhead = resolveCircleSlide({ x: -2, z: 0, dx: 4, dz: 0, radius: 0.4, feetY: 0, colliders: [{ ...wall, minY: 2.2, maxY: 4 }] });
    assert.ok(overhead.x > 1.9, 'an obstacle above the capsule must not block ground movement');
  }],
  ['Collision broad phase retains nearby radii and filters distant actors', () => {
    const nearEdge = { x: 2.4, z: 0, radius: 0.5 };
    const tooFar = { x: 2.51, z: 0, radius: 0.5 };
    const inactive = { x: 0, z: 0, radius: 4, active: false };
    const invalid = { x: NaN, z: 0, radius: 4 };
    const out = [];
    appendNearbyColliders(out, [nearEdge, tooFar, inactive, invalid], 0, 0, 2);
    assert.deepEqual(out, [nearEdge], 'include colliders whose radius reaches the sweep, reject inactive, invalid, and distant entries');
    const single = [];
    appendNearbyColliders(single, nearEdge, 0, 0, 2);
    assert.deepEqual(single, [nearEdge], 'resource collider path should avoid a temporary one-item array');
  }],
  ['GLB PBR UVs and runtime equipment support', () => {
    for (const relativePath of ['../public/models/pals/bramblekin.glb', '../public/models/pals/emberkit.glb', '../public/models/luffy.glb', '../public/models/shanks.glb']) {
      const glb = readGlbDocument(relativePath);
      const textured = new Set(glb.materials.flatMap((material, index) => {
        const pbr = material.pbrMetallicRoughness || {};
        return pbr.baseColorTexture || pbr.metallicRoughnessTexture || material.normalTexture ? [index] : [];
      }));
      for (const mesh of glb.meshes) for (const primitive of mesh.primitives) {
        if (textured.has(primitive.material)) assert.ok(primitive.attributes.TEXCOORD_0 !== undefined, `${mesh.name} textured primitive needs UVs`);
      }
    }
    const player = readGlbDocument('../public/models/luffy.glb');
    assert.ok(player.meshes.some((mesh) => mesh.primitives.some((primitive) => {
      const material = player.materials[primitive.material];
      return primitive.attributes.TEXCOORD_0 !== undefined && material?.normalTexture && material?.pbrMetallicRoughness?.baseColorTexture;
    })), 'missing Luffy UV-mapped PBR albedo and normal maps');
  }],
  ['Hero GLBs retain authored animation clips', () => {
    const player = readGlbDocument('../public/models/luffy.glb');
    const shanks = readGlbDocument('../public/models/shanks.glb');
    const playerClips = new Set(player.animations.map((clip) => clip.name));
    const shanksClips = new Set(shanks.animations.map((clip) => clip.name));
    for (const clip of ['Idle', 'Walk', 'Run', 'LuffyPunch']) assert.ok(playerClips.has(clip), `player GLB lost ${clip}`);
    for (const clip of ['Idle', 'Walk', 'Run', 'SwordSlash']) assert.ok(shanksClips.has(clip), `Shanks GLB lost ${clip}`);
  }],
  ['Material-array hit flash and restore', () => {
    const previousDocument = globalThis.document; const previousWindow = globalThis.window;
    globalThis.document = { createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } };
    globalThis.window = { innerWidth: 800, innerHeight: 600 };
    try {
      const juice = new CombatJuice({}, { position: new THREE.Vector3() });
      const a = new THREE.MeshStandardMaterial({ emissive: 0x102030, emissiveIntensity: 0.2 });
      const b = new THREE.MeshStandardMaterial({ emissive: 0x405060, emissiveIntensity: 0.4 });
      const mesh = { isMesh: true, material: [a, b] };
      juice.flashMesh({ traverse: (visit) => visit(mesh) });
      assert.equal(a.emissive.getHex(), 0xffffff); assert.equal(b.emissive.getHex(), 0xffffff);
      juice.step(0.2);
      assert.equal(a.emissive.getHex(), 0x102030); assert.equal(b.emissive.getHex(), 0x405060);
      assert.equal(a.emissiveIntensity, 0.2); assert.equal(b.emissiveIntensity, 0.4);
    } finally {
      if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
      if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
    }
  }],
  ['GLB resource cleanup deduplicates shared textures', () => {
    let geometryDisposals = 0; let materialDisposals = 0; let textureDisposals = 0;
    const texture = { isTexture: true, dispose: () => textureDisposals++ };
    const material = { map: texture, normalMap: texture, dispose: () => materialDisposals++ };
    const geometry = { dispose: () => geometryDisposals++ };
    const root = { traverse: (visit) => { visit({ geometry, material: [material, material] }); visit({ geometry, material }); } };
    disposeObject3DResources(root);
    assert.equal(geometryDisposals, 1); assert.equal(materialDisposals, 1); assert.equal(textureDisposals, 1);
  }],
  ['Lore trigger subscription and safe dispatch', () => {
    const errors = [], seen = [], bus = new TriggerBus((error, event) => errors.push([error.message, event]));
    const off = bus.on('world:tablet.interact', (payload) => seen.push(payload.id));
    bus.on('world:tablet.interact', () => { throw new Error('optional trigger'); });
    assert.equal(bus.emit('world:tablet.interact', { id: 'north-shard' }), 1);
    assert.deepEqual(seen, ['north-shard']);
    assert.deepEqual(errors, [['optional trigger', 'world:tablet.interact']]);
    off();
    assert.equal(bus.emit('world:tablet.interact', { id: 'north-shard' }), 0);
  }],
  ['Companion bond progression and elemental link', () => {
    const lead = { spec: { element: 'Fire' }, bondXp: 0 };
    assert.equal(getCompanionBond(lead).damageMultiplier, 1);
    const firstRank = awardCompanionBond(lead, 120);
    assert.equal(firstRank.tier, 1);
    assert.equal(firstRank.element, 'Fire');
    assert.equal(firstRank.damageMultiplier, 1.04);
    const maxRank = awardCompanionBond(lead, 1000);
    assert.equal(maxRank.tier, 3);
    assert.equal(maxRank.damageMultiplier, 1.15);
    assert.equal(lead.bondXp, 720);
  }]
];

let failed = 0;
for (const [name, fn] of suites) {
  try { fn(); console.log(`✔ PASS: ${name}`); }
  catch (e) { failed++; console.error(`✖ FAIL: ${name} ->`, e.message); }
}
if (failed) process.exit(1);
