import * as THREE from 'three';
import { AssetLoader } from './assetLoader.js';
import { MaterialLibrary } from './materialLibrary.js';
import { WorldDressing } from './worldDressing.js';
import { TimeBudgetQueue, hardenInstancedMesh } from './engineHardening.js';
import { createPBRMaterial } from './proceduralMaterials.js';
import { loadLocalEnvironmentModels, makeInstancedAssetGroup } from './localEnvironmentAssets.js';

export const WORLD_SIZE = 12288;
export const WORLD_HALF_SIZE = WORLD_SIZE / 2;
export const CHUNK_SIZE = 128;
export const CHUNK_SEGS = 48;
export const VIEW_RADIUS = 5;
export const UNLOAD_RADIUS = 6;
export const WATER_LEVEL = 0.0;

function appendColliderNear(out, collider, x, z, range) {
  if (!collider || collider.active === false) return;
  const dx = collider.x - x, dz = collider.z - z;
  const reach = range + Math.max(0, Number(collider.radius) || 0);
  if (dx * dx + dz * dz <= reach * reach) out.push(collider);
}

export const BIOMES = {
  MEADOW:   { id: 0, key: 'meadow',   label: 'Verdant Meadow' },
  AUTUMN:   { id: 1, key: 'autumn',   label: 'Autumnal Highlands' },
  DESERT:   { id: 2, key: 'desert',   label: 'Arid Canyon Dunes' },
  VOLCANIC: { id: 3, key: 'volcanic', label: 'Volcanic Obsidian Caldera' },
  TUNDRA:   { id: 4, key: 'tundra',   label: 'Frozen Glacial Peaks' },
  RUINS:    { id: 5, key: 'ruins',    label: 'Sunken Coastal Ruins' }
};

class SimplexNoise2D {
  constructor(seed = 1337) {
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    let s = seed >>> 0;
    const rng = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    this.perm = new Uint8Array(512); this.mod12 = new Uint8Array(512);
    for (let i = 0; i < 512; i++) { this.perm[i] = p[i & 255]; this.mod12[i] = this.perm[i] % 12; }
    this.g3 = [[1,1],[-1,1],[1,-1],[-1,-1],[1,0],[-1,0],[1,0],[-1,0],[0,1],[0,-1],[0,1],[0,-1]];
    this.F2 = 0.5 * (Math.sqrt(3) - 1); this.G2 = (3 - Math.sqrt(3)) / 6;
  }
  noise2D(x, y) {
    const s = (x + y) * this.F2, i = Math.floor(x + s), j = Math.floor(y + s), t = (i + j) * this.G2;
    const x0 = x - (i - t), y0 = y - (j - t), i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
    const x1 = x0 - i1 + this.G2, y1 = y0 - j1 + this.G2, x2 = x0 - 1 + 2 * this.G2, y2 = y0 - 1 + 2 * this.G2;
    const ii = i & 255, jj = j & 255; let r = 0;
    for (const [dx, dy, oi, oj] of [[x0,y0,0,0],[x1,y1,i1,j1],[x2,y2,1,1]]) {
      let w = 0.5 - dx * dx - dy * dy;
      if (w >= 0) { w *= w; const g = this.g3[this.mod12[ii + oi + this.perm[jj + oj]]]; r += w * w * (g[0] * dx + g[1] * dy); }
    }
    return 70.0 * r;
  }
  fbm(x, z, oct = 5) { let v = 0, a = 0.5, f = 1, m = 0; for (let i = 0; i < oct; i++) { v += this.noise2D(x * f, z * f) * a; m += a; a *= 0.5; f *= 2.05; } return v / m; }
  ridged(x, z, oct = 4) { let v = 0, a = 0.5, f = 1, m = 0; for (let i = 0; i < oct; i++) { const n = 1 - Math.abs(this.noise2D(x * f, z * f)); v += n * n * a; m += a; a *= 0.5; f *= 2.1; } return v / m; }
}

const noiseElev = new SimplexNoise2D(4242), noiseMoist = new SimplexNoise2D(9001);
const noiseTemp = new SimplexNoise2D(7717), noiseDetail = new SimplexNoise2D(31415);
const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash2D = (x, z, k) => { let n = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(k, 1442695041)) >>> 0; n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0; return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const hasForestDetails = (biomeKey) => ['meadow', 'autumn', 'tundra'].includes(biomeKey);

export function getTerrainHeight(x, z) {
  const r = Math.hypot(x, z);
  const coastWarp = noiseElev.fbm(x * 0.00028, z * 0.00028, 3) * 680;
  const continentFalloff = smoothstep(4650 + coastWarp, 5950 + coastWarp, r);
  let h = 16.0 + noiseElev.fbm(x * 0.00052, z * 0.00052, 5) * 58.0;
  h += Math.pow(noiseElev.ridged(x * 0.0004 + 4.2, z * 0.0004 - 2.3, 4), 1.85) * 215.0 * smoothstep(480, 1850, r);
  const river = Math.abs(noiseDetail.fbm(x * 0.00042 - 1.5, z * 0.00042 + 0.9, 3));
  h -= smoothstep(0.048, 0.0, river) * 34.0 * (1 - smoothstep(140, 220, h));
  const dDes = Math.hypot(x - 2350, z - 2100), mDes = 1.0 - smoothstep(1100, 2600, dDes);
  h = h * (1 - mDes * 0.62) + (24.0 + Math.sin(x * 0.022 + noiseDetail.noise2D(x * 0.005, z * 0.005) * 4.2) * 8.5) * (mDes * 0.62);
  const dVolc = Math.hypot(x - 2950, z + 2450);
  h += Math.exp(-Math.pow((dVolc - 720) / 410, 2)) * 185.0 - (1.0 - smoothstep(260, 620, dVolc)) * 120.0;
  h += noiseDetail.fbm(x * 0.011, z * 0.011, 3) * 3.8;
  const sp = 1.0 - smoothstep(120, 420, r);
  h = h * (1 - sp) + 14.0 * sp;
  return h * (1 - continentFalloff) + (-28.0) * continentFalloff;
}

export function getTerrainNormal(x, z, out = new THREE.Vector3()) {
  const e = 1.4;
  return out.set(getTerrainHeight(x - e, z) - getTerrainHeight(x + e, z), 2 * e, getTerrainHeight(x, z - e) - getTerrainHeight(x, z + e)).normalize();
}

export function getBiomeWeights(x, z, height = getTerrainHeight(x, z)) {
  const r = Math.hypot(x, z);
  const moist = noiseMoist.fbm(x * 0.00025 + 2.1, z * 0.00025 - 1.4, 3) * 0.5 + 0.5;
  const temp  = noiseTemp.fbm(x * 0.00022 - 1.7, z * 0.00022 + 2.9, 3) * 0.5 + 0.5;
  let meadow   = Math.max(0.001, (1 - Math.abs(temp - 0.52) * 2.2) * (moist + 0.25));
  let autumn   = smoothstep(2600, 750, Math.hypot(x + 2100, z + 650)) * 1.4 + smoothstep(0.45, 0.72, moist) * smoothstep(32, 95, height) * 0.8;
  let desert   = smoothstep(2900, 820, Math.hypot(x - 2350, z - 2100)) * 1.8 + smoothstep(0.38, 0.14, moist) * smoothstep(0.55, 0.85, temp) * 1.1;
  let volcanic = smoothstep(2200, 560, Math.hypot(x - 2950, z + 2450)) * 2.8;
  let tundra   = smoothstep(2850, 850, Math.hypot(x + 2750, z + 2850)) * 2.2 + smoothstep(138, 210, height) * 1.9;
  let ruins    = smoothstep(4300, 5550, r) * 1.35 + smoothstep(9.5, -2.5, height) * 1.65;
  const sp = 1.0 - smoothstep(220, 680, r);
  meadow = meadow * (1 - sp) + 4.0 * sp; if (sp > 0.6) { volcanic = 0; desert *= 0.15; tundra = 0; }
  const total = meadow + autumn + desert + volcanic + tundra + ruins || 1;
  return { meadow: meadow / total, autumn: autumn / total, desert: desert / total, volcanic: volcanic / total, tundra: tundra / total, ruins: ruins / total };
}

export function getDominantBiome(x, z, height = getTerrainHeight(x, z)) {
  const w = getBiomeWeights(x, z, height);
  let best = 'meadow', max = -1;
  for (const k in w) if (w[k] > max) { max = w[k]; best = k; }
  return BIOMES[best.toUpperCase()] || BIOMES.MEADOW;
}

function makeBillboardTex(colorHex, accentHex, shape = 'tree') {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d');
  if (shape === 'tree') {
    ctx.fillStyle = '#6b4226'; ctx.fillRect(28, 38, 8, 24);
    ctx.fillStyle = colorHex; ctx.beginPath(); ctx.moveTo(32, 6); ctx.lineTo(54, 42); ctx.lineTo(10, 42); ctx.closePath(); ctx.fill();
    ctx.fillStyle = accentHex; ctx.beginPath(); ctx.moveTo(32, 4); ctx.lineTo(46, 26); ctx.lineTo(18, 26); ctx.closePath(); ctx.fill();
  } else if (shape === 'pillar') {
    ctx.fillStyle = colorHex; ctx.fillRect(22, 10, 20, 50);
    ctx.fillStyle = accentHex; ctx.fillRect(16, 6, 32, 8);
  } else {
    ctx.fillStyle = colorHex; ctx.beginPath(); ctx.arc(32, 42, 18, 0, Math.PI * 2); ctx.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function makeCrossedQuadGeo(w, h) {
  const parts = [0, Math.PI / 3, Math.PI * 2 / 3].map((angle) => new THREE.PlaneGeometry(w, h).translate(0, h * 0.5, 0).rotateY(angle));
  const position = [], normal = [], uv = [], indices = [];
  let offset = 0;
  for (const part of parts) {
    position.push(...part.attributes.position.array); normal.push(...part.attributes.normal.array); uv.push(...part.attributes.uv.array);
    for (const index of part.index.array) indices.push(index + offset);
    offset += part.attributes.position.count; part.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

function mergeGeometryParts(parts) {
  const position = [], normal = [], uv = [], indices = [];
  let offset = 0;
  for (const part of parts) {
    position.push(...part.attributes.position.array);
    normal.push(...part.attributes.normal.array);
    uv.push(...part.attributes.uv.array);
    const sourceIndices = part.index?.array;
    if (sourceIndices) for (const index of sourceIndices) indices.push(index + offset);
    else for (let index = 0; index < part.attributes.position.count; index++) indices.push(index + offset);
    offset += part.attributes.position.count;
    part.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

function makeTieredPineGeometry(detail = 10) {
  const segments = detail >= 10 ? 10 : 7;
  const tierCount = detail >= 10 ? 5 : 4, branchCount = detail >= 10 ? 6 : 5;
  const parts = [];
  for (let tier = 0; tier < tierCount; tier++) {
    const t = tier / (tierCount - 1), y = 1.2 + t * 6.55;
    const radius = 4.15 * Math.pow(1 - t, 0.82) + 0.34, height = 3.45 - t * 1.15;
    parts.push(new THREE.ConeGeometry(radius, height, segments, 2).translate(0, y, 0));
    for (let branch = 0; branch < branchCount; branch++) {
      const angle = (branch / branchCount) * Math.PI * 2 + tier * 0.39;
      const direction = new THREE.Vector3(Math.cos(angle), -0.42, Math.sin(angle)).normalize();
      const length = radius * 0.9, thickness = Math.max(0.2, radius * 0.245);
      const bough = new THREE.ConeGeometry(thickness, length, segments >= 10 ? 6 : 5, 1);
      bough.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction));
      bough.translate(Math.cos(angle) * length * 0.16, y - 0.28, Math.sin(angle) * length * 0.16);
      parts.push(bough);
    }
  }
  return mergeGeometryParts(parts);
}

function makeBroadleafGeometry(detail = 1) {
  const positions = [[0, 7.2, 0, 3.7], [-2.35, 5.7, 0.8, 2.7], [2.2, 5.9, -0.65, 2.8], [0.2, 5.9, 2.1, 2.4]];
  return mergeGeometryParts(positions.map(([x, y, z, radius]) => {
    const geo = new THREE.IcosahedronGeometry(radius, detail);
    geo.scale(1.12, 0.83, 1.02).translate(x, y, z);
    return geo;
  }));
}

export class WorldManager {
  constructor(scene, assetLoader = new AssetLoader(), materialLib = new MaterialLibrary()) {
    this.scene = scene;
    this.assets = assetLoader;
    this.materials = materialLib;
    this.dressing = new WorldDressing(scene, materialLib, getTerrainHeight);
    this.terrainMaterial = materialLib.createTerrainMaterial(WATER_LEVEL);

    this.chunks = new Map();
    this.pendingQueue = [];
    this.staticColliders = [...this.dressing.staticColliders];
    this.colliders = [...this.staticColliders];
    this.resources = [];
    this.activeCenter = { cx: 999999, cz: 999999 };
    this.viewRadius = VIEW_RADIUS;
    this.chunkBudget = new TimeBudgetQueue(3.0, 1);
    this.dummy = new THREE.Object3D();
    this.tmpColor = new THREE.Color();
    this.tmpN = new THREE.Vector3();

    this._buildLODPrototypes();
    this.updateChunks(new THREE.Vector3(0, 14, 0), true);
    this.environmentModels = null;
    this.environmentAssetsReady = false;
    this._loadDownloadedEnvironment().catch((error) => console.warn('[World] local environment assets could not be initialized', error));
  }

  async _loadDownloadedEnvironment() {
    const result = await loadLocalEnvironmentModels(this.assets);
    this.environmentModels = result.models;
    if (result.worldReady) {
      this.environmentAssetsReady = true;
      for (const chunk of this.chunks.values()) this._syncDownloadedChunk(chunk);
    } else if (result.missing.length) {
      console.info('[World] local environment pack is absent or incomplete; procedural chunk props remain active');
    }
    this.dressing.installDownloadedAssets(result.models, result.animations);
    this.staticColliders = [...this.dressing.staticColliders];
    this.colliders = [...this.staticColliders, ...[...this.chunks.values()].flatMap((chunk) => chunk.colliders || [])];
  }

  _syncDownloadedChunk(chunk) {
    if (!this.environmentAssetsReady || !chunk?.downloadedWorldGroup) return;
    if (!chunk.downloadedWorldGroup.children.length) {
      chunk.downloadedWorldGroup.add(makeInstancedAssetGroup(this.environmentModels, chunk.worldAssetBatches));
    }
    chunk.proceduralWorldGroup.visible = false;
    chunk.downloadedWorldGroup.visible = true;
  }

  _buildLODPrototypes() {
    this.lodAssets = {
      pine:   { lod0: makeTieredPineGeometry(10), lod1: makeTieredPineGeometry(7), lod2: makeCrossedQuadGeo(8.5, 12), mat0: createPBRMaterial(0x3b9e49, { style: 'organic', roughness: 0.84 }), mat2: new THREE.MeshBasicMaterial({ map: makeBillboardTex('#2e853c', '#52bd54', 'tree'), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }) },
      autumn: { lod0: makeBroadleafGeometry(2), lod1: makeBroadleafGeometry(0), lod2: makeCrossedQuadGeo(9.2, 12), mat0: createPBRMaterial(0xd96b27, { style: 'organic', roughness: 0.84 }), mat2: new THREE.MeshBasicMaterial({ map: makeBillboardTex('#c2410c', '#f59e0b', 'tree'), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }) },
      trunk:  { geo: new THREE.CylinderGeometry(0.32, 0.56, 4.2, 8).translate(0, 2.1, 0), mat: createPBRMaterial(0x734a28, { style: 'leather', roughness: 0.92 }) },
      rock:   { lod0: new THREE.DodecahedronGeometry(2.1, 1).translate(0, 1.0, 0), lod1: new THREE.DodecahedronGeometry(2.1, 0).translate(0, 1.0, 0), lod2: makeCrossedQuadGeo(4.2, 2.8), mat0: createPBRMaterial(0x707885, { style: 'metal', roughness: 0.88, metalness: 0.08 }), mat2: new THREE.MeshBasicMaterial({ map: makeBillboardTex('#6b7280', '#94a3b8', 'rock'), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }) },
      shrub:  { lod0: new THREE.IcosahedronGeometry(0.95, 0).translate(0, 0.65, 0), lod1: new THREE.OctahedronGeometry(0.95, 0).translate(0, 0.6, 0), mat0: createPBRMaterial(0x439c48, { style: 'organic', roughness: 0.9 }) },
      pillar: { lod0: new THREE.CylinderGeometry(0.8, 0.98, 9.5, 8).translate(0, 4.75, 0), lod1: new THREE.CylinderGeometry(0.8, 0.95, 9.5, 5).translate(0, 4.75, 0), lod2: makeCrossedQuadGeo(2.8, 9.5), mat0: createPBRMaterial(0xb8bec6, { style: 'metal', roughness: 0.86, metalness: 0.04 }), mat2: new THREE.MeshBasicMaterial({ map: makeBillboardTex('#b8bec6', '#cbd5e1', 'pillar'), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }) }
    };
  }

  setViewRadius(r) {
    this.viewRadius = Math.max(2, Math.min(6, Math.round(r)));
    this.activeCenter.cx = 999999;
  }

  setGrassDensity(density) {
    this.dressing.setDensity(density);
    for (const chunk of this.chunks.values()) {
      if (chunk.dressingGroup) {
        chunk.lod0.remove(chunk.dressingGroup);
        this._disposeDressingGroup(chunk.dressingGroup);
      }
      const oldDressing = new Set(chunk.dressingColliders || []);
      if (oldDressing.size) this.colliders = this.colliders.filter((collider) => !oldDressing.has(collider));
      const biome = getDominantBiome(chunk.centerX, chunk.centerZ).key;
      chunk.dressingGroup = this.dressing.dressChunk(chunk.cx, chunk.cz, CHUNK_SIZE, biome);
      chunk.lod0.add(chunk.dressingGroup);
      chunk.dressingColliders = chunk.dressingGroup.userData.collisionColliders || [];
      chunk.colliders = [...chunk.worldColliders, ...chunk.dressingColliders];
      this.colliders.push(...chunk.dressingColliders);
    }
  }

  queryColliders(x, z, range, out = []) {
    out.length = 0;
    const reach = Math.max(0, Number(range) || 0);
    for (const collider of this.staticColliders) appendColliderNear(out, collider, x, z, reach);
    const chunkMargin = reach + 4.0;
    const minCx = Math.floor((x - chunkMargin) / CHUNK_SIZE), maxCx = Math.floor((x + chunkMargin) / CHUNK_SIZE);
    const minCz = Math.floor((z - chunkMargin) / CHUNK_SIZE), maxCz = Math.floor((z + chunkMargin) / CHUNK_SIZE);
    for (let cz = minCz; cz <= maxCz; cz++) for (let cx = minCx; cx <= maxCx; cx++) {
      const chunk = this.chunks.get(`${cx},${cz}`);
      if (chunk) for (const collider of chunk.colliders || []) appendColliderNear(out, collider, x, z, reach);
    }
    return out;
  }

  _disposeDressingGroup(group) {
    if (!group) return;
    const shared = new Set(Object.values(this.dressing.shared).filter((value) => value?.isBufferGeometry));
    group.traverse((obj) => {
      if (obj.isInstancedMesh) obj.dispose?.();
      else if (obj.isMesh && obj.geometry && !shared.has(obj.geometry)) obj.geometry.dispose?.();
    });
  }

  _buildChunk(cx, cz) {
    const sx = cx * CHUNK_SIZE, sz = cz * CHUNK_SIZE;
    const mx = sx + CHUNK_SIZE * 0.5, mz = sz + CHUNK_SIZE * 0.5;
    const group = new THREE.Group();
    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, CHUNK_SEGS, CHUNK_SEGS);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position, nrm = geo.attributes.normal;
    const bA = new Float32Array(pos.count * 4), bB = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const wx = sx + pos.getX(i) + CHUNK_SIZE * 0.5, wz = sz + pos.getZ(i) + CHUNK_SIZE * 0.5;
      const wy = getTerrainHeight(wx, wz);
      pos.setY(i, wy);
      getTerrainNormal(wx, wz, this.tmpN);
      nrm.setXYZ(i, this.tmpN.x, this.tmpN.y, this.tmpN.z);
      const bw = getBiomeWeights(wx, wz, wy);
      bA[i * 4] = bw.meadow; bA[i * 4 + 1] = bw.autumn; bA[i * 4 + 2] = bw.desert; bA[i * 4 + 3] = bw.volcanic;
      bB[i * 2] = bw.tundra; bB[i * 2 + 1] = bw.ruins;
    }
    geo.setAttribute('aBiomeA', new THREE.BufferAttribute(bA, 4));
    geo.setAttribute('aBiomeB', new THREE.BufferAttribute(bB, 2));
    geo.computeBoundingSphere();

    const terrainMesh = new THREE.Mesh(geo, this.terrainMaterial);
    terrainMesh.position.set(mx, 0, mz); terrainMesh.receiveShadow = true;
    group.add(terrainMesh);

    const lists = { pine: [], autumn: [], rock: [], shrub: [], pillar: [] };
    for (let i = 0; i < 24; i++) {
      const wx = sx + hash2D(cx, cz, i * 3 + 1) * CHUNK_SIZE;
      const wz = sz + hash2D(cx, cz, i * 3 + 2) * CHUNK_SIZE;
      const rr = hash2D(cx, cz, i * 3 + 3);
      const wy = getTerrainHeight(wx, wz); if (wy < 1.8) continue;
      const slope = 1 - getTerrainNormal(wx, wz, this.tmpN).y;
      const bm = getDominantBiome(wx, wz, wy).key;
      const sc = 0.8 + hash2D(cx, cz, i * 5 + 9) * 0.72;
      if (slope > 0.34) { lists.rock.push({ x: wx, y: wy, z: wz, rot: rr * 6.28, sc }); continue; }
      if (bm === 'meadow' || bm === 'tundra') lists[rr < 0.58 && wy < 140 ? 'pine' : (rr < 0.78 ? 'shrub' : 'rock')].push({ x: wx, y: wy, z: wz, rot: rr * 6.28, sc });
      else if (bm === 'autumn') lists[rr < 0.7 ? 'autumn' : 'rock'].push({ x: wx, y: wy, z: wz, rot: rr * 6.28, sc });
      else if (bm === 'ruins') lists[rr < 0.45 ? 'pillar' : 'rock'].push({ x: wx, y: wy, z: wz, rot: rr * 6.28, sc });
      else if (rr < 0.45) lists.rock.push({ x: wx, y: wy, z: wz, rot: rr * 6.28, sc: sc * 1.3 });
    }

    const lod0 = new THREE.Group(), lod1 = new THREE.Group(), lod2 = new THREE.Group();
    const proceduralWorldGroup = new THREE.Group();
    const downloadedWorldGroup = new THREE.Group();
    downloadedWorldGroup.visible = false;
    const mkInst = (items, g, m, shadow = true, tint = null) => {
      if (!items.length) return null;
      const im = new THREE.InstancedMesh(g, m, items.length);
      im.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      im.castShadow = shadow; im.receiveShadow = true;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        this.dummy.position.set(it.x, it.y, it.z); this.dummy.rotation.set(0, it.rot, 0);
        this.dummy.scale.setScalar(it.sc); this.dummy.updateMatrix();
        im.setMatrixAt(i, this.dummy.matrix);
        if (tint) { this.tmpColor.setHex(tint).offsetHSL((i % 5 - 2) * 0.012, 0, (i % 3 - 1) * 0.03); im.setColorAt(i, this.tmpColor); }
      }
      return hardenInstancedMesh(im, items.length);
    };

    const addLOD = (items, a, isTree, tint) => {
      if (!items.length) return;
      const m0 = mkInst(items, a.lod0, a.mat0, true, tint); if (m0) proceduralWorldGroup.add(m0);
      if (isTree) {
        const t0 = mkInst(items, this.lodAssets.trunk.geo, this.lodAssets.trunk.mat, true); if (t0) proceduralWorldGroup.add(t0);
        const t1 = mkInst(items, this.lodAssets.trunk.geo, this.lodAssets.trunk.mat, false); if (t1) lod1.add(t1);
      }
      if (a.lod1) { const m1 = mkInst(items, a.lod1, a.mat0, false, tint); if (m1) lod1.add(m1); }
      if (a.lod2 && a.mat2) { const m2 = mkInst(items, a.lod2, a.mat2, false); if (m2) lod2.add(m2); }
    };

    addLOD(lists.pine, this.lodAssets.pine, true, 0x3b9e49);
    addLOD(lists.autumn, this.lodAssets.autumn, true, 0xe07a24);
    addLOD(lists.rock, this.lodAssets.rock, false, 0x7a828f);
    addLOD(lists.shrub, this.lodAssets.shrub, false, 0x4aa84d);
    addLOD(lists.pillar, this.lodAssets.pillar, false, 0xc2c6cc);

    const worldAssetBatches = {};
    const addVariants = (items, variants, seed) => {
      items.forEach((item, index) => {
        const variant = Math.min(variants.length - 1, Math.floor(hash2D(cx, cz, seed + index) * variants.length));
        const id = variants[variant];
        (worldAssetBatches[id] ||= []).push(item);
      });
    };
    addVariants(lists.pine, ['pineTall', 'pineSmall', 'fabFir', 'mountainTree'], 1100);
    addVariants(lists.autumn, ['oakBig', 'oakRound', 'fabWillow'], 1200);
    addVariants(lists.rock, ['rockLarge', 'rockFlat', 'rockTall', 'fabRock', 'mountainRock'], 1300);
    addVariants(lists.shrub, ['bushWide', 'bushRound', 'bushBerry', 'fabBush'], 1400);
    addVariants(lists.pillar, ['ruinPillar'], 1450);
    if (hasForestDetails(getDominantBiome(mx, mz).key)) {
      const detailCount = 2 + Math.floor(hash2D(cx, cz, 1500) * 3);
      for (let i = 0; i < detailCount; i++) {
        const wx = sx + 14 + hash2D(cx, cz, 1510 + i) * (CHUNK_SIZE - 28);
        const wz = sz + 14 + hash2D(cx, cz, 1610 + i) * (CHUNK_SIZE - 28);
        const wy = getTerrainHeight(wx, wz);
        if (wy < 2.0 || getTerrainNormal(wx, wz, this.tmpN).y < 0.89) continue;
        const detailRoll = hash2D(cx, cz, 1810 + i);
        const id = detailRoll > 0.78 ? 'stump' : (detailRoll > 0.49 ? 'mushroomRed' : (detailRoll > 0.25 ? 'mushroomsBrown' : 'fabMushroom'));
        (worldAssetBatches[id] ||= []).push({ x: wx, y: wy, z: wz, rot: hash2D(cx, cz, 1910 + i) * 6.28, sc: 0.72 + hash2D(cx, cz, 2010 + i) * 0.48 });
      }
      if (hash2D(cx, cz, 2110) > 0.73) {
        const wx = sx + 20 + hash2D(cx, cz, 2120) * (CHUNK_SIZE - 40);
        const wz = sz + 20 + hash2D(cx, cz, 2130) * (CHUNK_SIZE - 40);
        const wy = getTerrainHeight(wx, wz);
        if (wy > 2.0) (worldAssetBatches.fabFallenTree ||= []).push({ x: wx, y: wy, z: wz, rot: hash2D(cx, cz, 2140) * 6.28, sc: 0.82 + hash2D(cx, cz, 2150) * 0.42 });
      }
    }

    const domBiome = getDominantBiome(mx, mz).key;
    const dressingGroup = this.dressing.dressChunk(cx, cz, CHUNK_SIZE, domBiome);
    lod0.add(proceduralWorldGroup, downloadedWorldGroup, dressingGroup);

    const worldColliders = [];
    const appendBodies = (items, radius, height, kind, bottomOffset = 0) => {
      for (const item of items) worldColliders.push({
        x: item.x, z: item.z, radius: radius * item.sc, minY: item.y + bottomOffset * item.sc,
        maxY: item.y + (bottomOffset + height) * item.sc, kind
      });
    };
    appendBodies(lists.pine, 0.62, 4.2, 'tree');
    appendBodies(lists.autumn, 0.62, 4.2, 'tree');
    appendBodies(lists.rock, 1.9, 3.2, 'rock', -0.25);
    appendBodies(lists.pillar, 1.0, 9.5, 'ruin-pillar');
    for (const stump of worldAssetBatches.stump || []) worldColliders.push({ x: stump.x, z: stump.z, radius: 0.48 * stump.sc, minY: stump.y, maxY: stump.y + 1.1 * stump.sc, kind: 'tree-stump' });
    for (const log of worldAssetBatches.fabFallenTree || []) worldColliders.push({ x: log.x, z: log.z, radius: 1.7 * log.sc, minY: log.y, maxY: log.y + 0.82 * log.sc, kind: 'fallen-tree' });
    const dressingColliders = dressingGroup.userData.collisionColliders || [];
    const colliders = [...worldColliders, ...dressingColliders];
    this.colliders.push(...colliders);

    group.add(lod0, lod1, lod2);
    this.scene.add(group);
    const chunk = { cx, cz, centerX: mx, centerZ: mz, group, geo, lod0, lod1, lod2, proceduralWorldGroup, downloadedWorldGroup, worldAssetBatches, dressingGroup, worldColliders, dressingColliders, colliders };
    this._syncDownloadedChunk(chunk);
    return chunk;
  }

  _disposeChunk(chunk) {
    if (chunk.colliders?.length) {
      const remove = new Set(chunk.colliders);
      this.colliders = this.colliders.filter((collider) => !remove.has(collider));
    }
    this.scene.remove(chunk.group);
    chunk.geo.dispose();
    const shared = new Set(Object.values(this.dressing.shared).filter((value) => value?.isBufferGeometry));
    chunk.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      else if (o.isMesh && o.geometry && o.geometry !== chunk.geo && !shared.has(o.geometry)) o.geometry.dispose?.();
    });
  }

  updateChunks(playerPos, immediate = false) {
    const pcx = Math.floor(playerPos.x / CHUNK_SIZE), pcz = Math.floor(playerPos.z / CHUNK_SIZE);
    if (pcx !== this.activeCenter.cx || pcz !== this.activeCenter.cz) {
      this.activeCenter.cx = pcx; this.activeCenter.cz = pcz;
      this.pendingQueue.length = 0; this.chunkBudget.clear();
      const maxC = Math.floor(WORLD_HALF_SIZE / CHUNK_SIZE);
      for (let dz = -this.viewRadius; dz <= this.viewRadius; dz++) {
        for (let dx = -this.viewRadius; dx <= this.viewRadius; dx++) {
          const cx = pcx + dx, cz = pcz + dz, d = Math.hypot(dx, dz);
          if (Math.abs(cx) > maxC || Math.abs(cz) > maxC || d > this.viewRadius + 0.5) continue;
          const key = `${cx},${cz}`;
          if (!this.chunks.has(key)) {
            this.pendingQueue.push({ cx, cz, d });
            this.chunkBudget.enqueue(d, () => {
              if (!this.chunks.has(key)) this.chunks.set(key, this._buildChunk(cx, cz));
              this.pendingQueue = this.pendingQueue.filter((q) => q.cx !== cx || q.cz !== cz);
            });
          }
        }
      }
      for (const [k, c] of this.chunks.entries()) {
        if (Math.hypot(c.cx - pcx, c.cz - pcz) > this.viewRadius + 1) { this._disposeChunk(c); this.chunks.delete(k); }
      }
    }

    if (immediate) {
      // A teleport or initial boot only builds the center tile synchronously.
      // The priority queue streams the surrounding ring over later frames.
      const center = `${pcx},${pcz}`;
      if (!this.chunks.has(center)) this.chunks.set(center, this._buildChunk(pcx, pcz));
      this.pendingQueue = this.pendingQueue.filter((q) => !this.chunks.has(`${q.cx},${q.cz}`));
    } else {
      this.chunkBudget.processFrame();
    }

    for (const c of this.chunks.values()) {
      const d = Math.hypot(c.centerX - playerPos.x, c.centerZ - playerPos.z);
      c.lod0.visible = d <= CHUNK_SIZE * 1.7;
      c.lod1.visible = !c.lod0.visible && d <= CHUNK_SIZE * 3.5;
      c.lod2.visible = !c.lod0.visible && !c.lod1.visible;
    }
  }
}
