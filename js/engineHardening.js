import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

export const SCRATCH = {
  v1: new THREE.Vector3(), v2: new THREE.Vector3(), v3: new THREE.Vector3(), v4: new THREE.Vector3(),
  n1: new THREE.Vector3(), q1: new THREE.Quaternion(), m1: new THREE.Matrix4(), c1: new THREE.Color(),
  box: new THREE.Box3(), ray: new THREE.Raycaster()
};

export function clampFrameDelta(rawSeconds) {
  if (!Number.isFinite(rawSeconds) || rawSeconds < 0) return 0.016;
  return Math.min(rawSeconds, 0.05);
}

export class TimeBudgetQueue {
  constructor(budgetMs = 3.0, maxTasksPerFrame = 1) {
    this.budgetMs = budgetMs; this.maxTasksPerFrame = maxTasksPerFrame; this.tasks = []; this.sequence = 0;
  }
  _before(a, b) { return a.priority < b.priority || (a.priority === b.priority && a.sequence < b.sequence); }
  _push(task) {
    let i = this.tasks.length; this.tasks.push(task);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this._before(this.tasks[parent], task)) break;
      this.tasks[i] = this.tasks[parent]; i = parent;
    }
    this.tasks[i] = task;
  }
  _pop() {
    const first = this.tasks[0], last = this.tasks.pop();
    if (this.tasks.length) {
      let i = 0;
      while (true) {
        const left = i * 2 + 1, right = left + 1;
        if (left >= this.tasks.length) break;
        let child = left;
        if (right < this.tasks.length && this._before(this.tasks[right], this.tasks[left])) child = right;
        if (this._before(last, this.tasks[child])) break;
        this.tasks[i] = this.tasks[child]; i = child;
      }
      this.tasks[i] = last;
    }
    return first;
  }
  enqueue(priority, fn) { this._push({ priority, fn, sequence: this.sequence++ }); }
  clear() { this.tasks.length = 0; }
  processFrame() {
    if (!this.tasks.length) return 0;
    const start = performance.now();
    let executed = 0;
    while (this.tasks.length && executed < this.maxTasksPerFrame) {
      const task = this._pop();
      try { task.fn(); } catch (err) { console.warn('[TimeBudgetQueue]', err); }
      executed++;
      if (performance.now() - start >= this.budgetMs) break;
    }
    return executed;
  }
}

const _errorThrottle = new Map();
export function safeRun(label, fn) {
  try { return fn(); }
  catch (err) {
    const now = performance.now();
    if (now - (_errorThrottle.get(label) || 0) > 2000) {
      _errorThrottle.set(label, now);
      console.error(`[SafeGuard:${label}]`, err);
    }
    return null;
  }
}

export function safeDisposeObject3D(root, { disposeGeometries = true, disposeMaterials = true } = {}) {
  if (!root) return;
  root.parent?.remove(root);
  root.traverse((obj) => {
    if (obj.isInstancedMesh) obj.dispose?.();
    if (disposeGeometries && obj.geometry) obj.geometry.dispose?.();
    if (disposeMaterials && obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        for (const v of Object.values(m)) if (v && v.isTexture) v.dispose?.();
        m.dispose?.();
      }
    }
  });
}

export function hardenInstancedMesh(instMesh, activeCount) {
  if (!instMesh) return null;
  instMesh.count = Math.max(0, Math.min(activeCount, instMesh.instanceMatrix.count));
  instMesh.instanceMatrix.needsUpdate = true;
  if (instMesh.instanceColor) instMesh.instanceColor.needsUpdate = true;
  if (typeof instMesh.computeBoundingSphere === 'function' && instMesh.count > 0) {
    instMesh.computeBoundingSphere();
    instMesh.computeBoundingBox?.();
    instMesh.frustumCulled = true;
  } else {
    instMesh.frustumCulled = false;
  }
  return instMesh;
}

/**
 * Replace repeated, static sibling meshes with one InstancedMesh per shared
 * geometry/material state. Child transforms stay local to their existing
 * parent, so nested structures and chunk culling continue to work.
 */
export function instanceRepeatedMeshes(root, { minInstances = 2, namePrefix = 'Static GPU Batch' } = {}) {
  const stats = { batches: 0, instances: 0, sourceMeshes: 0 };
  if (!root?.isObject3D) return stats;

  const visit = (parent) => {
    for (const child of [...parent.children]) {
      if (child.isObject3D && !child.isMesh) visit(child);
    }

    const buckets = new Map();
    for (const child of parent.children) {
      if (!child.isMesh || child.isInstancedMesh || child.isSkinnedMesh || child.morphTargetInfluences ||
          !child.visible || child.children.length || !child.geometry || !child.material || Array.isArray(child.material)) continue;
      const key = [child.geometry.uuid, child.material.uuid, child.castShadow ? 1 : 0,
        child.receiveShadow ? 1 : 0, child.renderOrder || 0, child.layers.mask].join(':');
      let bucket = buckets.get(key);
      if (!bucket) { bucket = []; buckets.set(key, bucket); }
      bucket.push(child);
    }

    for (const bucket of buckets.values()) {
      if (bucket.length < minInstances) continue;
      const first = bucket[0];
      const instanced = new THREE.InstancedMesh(first.geometry, first.material, bucket.length);
      instanced.name = `${namePrefix} · ${first.name || first.geometry.type || 'mesh'}`;
      instanced.castShadow = first.castShadow;
      instanced.receiveShadow = first.receiveShadow;
      instanced.renderOrder = first.renderOrder;
      instanced.layers.mask = first.layers.mask;
      instanced.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      bucket.forEach((source, index) => {
        source.updateMatrix();
        instanced.setMatrixAt(index, source.matrix);
      });
      instanced.userData.gpuInstanceCount = bucket.length;
      hardenInstancedMesh(instanced, bucket.length);
      for (const source of bucket) parent.remove(source);
      parent.add(instanced);
      stats.batches++;
      stats.instances += bucket.length;
      stats.sourceMeshes += bucket.length;
    }
  };

  visit(root);
  return stats;
}

export function applyDecalPolygonOffset(material, factor = -2, units = -2) {
  if (!material) return material;
  material.polygonOffset = true;
  material.polygonOffsetFactor = factor;
  material.polygonOffsetUnits = units;
  material.depthWrite = false;
  return material;
}

export function snapObjectToTerrain(obj, x, z, getY, getNormal = null, { gridSnap = 0, alignToSlope = false, maxTiltRad = 0.25, sinkMargin = 0.05 } = {}) {
  if (!obj) return { x, y: 0, z };
  const sx = gridSnap > 0 ? Math.round(x / gridSnap) * gridSnap : x;
  const sz = gridSnap > 0 ? Math.round(z / gridSnap) * gridSnap : z;
  const gy = getY(sx, sz);
  obj.position.set(sx, gy, sz);
  obj.updateMatrixWorld(true);
  SCRATCH.box.setFromObject(obj);
  const bottomOffset = Number.isFinite(SCRATCH.box.min.y) ? (gy - SCRATCH.box.min.y) : 0;
  obj.position.y = gy + bottomOffset - sinkMargin;
  if (alignToSlope && typeof getNormal === 'function') {
    getNormal(sx, sz, SCRATCH.n1);
    const tilt = Math.acos(Math.max(-1, Math.min(1, SCRATCH.n1.y)));
    if (tilt > 0.001) {
      SCRATCH.v1.copy(UP).lerp(SCRATCH.n1, Math.min(1, maxTiltRad / tilt)).normalize();
      SCRATCH.q1.setFromUnitVectors(UP, SCRATCH.v1);
      obj.quaternion.premultiply(SCRATCH.q1);
    }
  }
  return { x: sx, y: obj.position.y, z: sz };
}

export function canPlaceWithoutOverlap(x, z, radius, colliders = [], minWaterClearance = 0.65, getY) {
  if (typeof getY === 'function' && getY(x, z) < minWaterClearance) return false;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.active === false) continue;
    const minD = radius + (c.r ?? c.radius ?? 1.0);
    const dx = x - c.x, dz = z - c.z;
    if (dx * dx + dz * dz < minD * minD) return false;
  }
  return true;
}
