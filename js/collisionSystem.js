const COLLISION_SKIN = 0.025;
const PENETRATION_PASSES = 5;

export function appendNearbyColliders(out, colliders, x, z, range) {
  if (!colliders) return;
  if (!Array.isArray(colliders)) {
    if (isColliderNear(colliders, x, z, range)) out.push(colliders);
    return;
  }
  for (const collider of colliders) if (isColliderNear(collider, x, z, range)) out.push(collider);
}

function isColliderNear(collider, x, z, range) {
  if (!collider || collider.active === false || !Number.isFinite(collider.x) || !Number.isFinite(collider.z)) return false;
  const reach = range + Math.max(0, Number(collider.radius) || 0);
  const dx = collider.x - x, dz = collider.z - z;
  return dx * dx + dz * dz <= reach * reach;
}

function overlapsCapsuleVertically(collider, feetY, height, stepHeight) {
  if (!Number.isFinite(feetY)) return true;
  const minY = Number(collider.minY);
  const maxY = Number(collider.maxY);
  if (Number.isFinite(minY) && minY > feetY + height) return false;
  // Small ground props are step-over details, not invisible walls.
  if (Number.isFinite(maxY) && maxY <= feetY + stepHeight) return false;
  return true;
}

function getCircleContact(px, pz, dx, dz, collider, bodyRadius) {
  const ox = px - collider.x, oz = pz - collider.z;
  const combinedRadius = bodyRadius + Math.max(0, Number(collider.radius) || 0);
  const a = dx * dx + dz * dz;
  if (a < 1e-12) return null;
  const c = ox * ox + oz * oz - combinedRadius * combinedRadius;
  const b = ox * dx + oz * dz;
  if (c <= 1e-8) {
    const distance = Math.hypot(ox, oz) || 1;
    const nx = distance === 1 && ox === 0 && oz === 0 ? (dx > 0 ? -1 : 1) : ox / distance;
    const nz = distance === 1 && ox === 0 && oz === 0 ? 0 : oz / distance;
    if (b < 0) return { t: 0, nx, nz };
    return null;
  }
  if (b >= 0) return null;
  const discriminant = b * b - a * c;
  if (discriminant < 0) return null;
  const t = (-b - Math.sqrt(discriminant)) / a;
  if (t < 0 || t > 1) return null;
  const hx = ox + dx * t, hz = oz + dz * t;
  const distance = Math.hypot(hx, hz) || 1;
  return { t, nx: hx / distance, nz: hz / distance };
}

function pushOutOfOverlaps(px, pz, dx, dz, bodyRadius, colliders, feetY, height, stepHeight, contacts) {
  for (let pass = 0; pass < PENETRATION_PASSES; pass++) {
    let corrected = false;
    for (const collider of colliders) {
      if (!collider || collider.active === false || !Number.isFinite(collider.x) || !Number.isFinite(collider.z)) continue;
      if (!overlapsCapsuleVertically(collider, feetY, height, stepHeight)) continue;
      const combinedRadius = bodyRadius + Math.max(0, Number(collider.radius) || 0);
      let ox = px - collider.x, oz = pz - collider.z;
      const distance = Math.hypot(ox, oz);
      if (distance >= combinedRadius - 1e-6) continue;
      if (distance < 1e-8) {
        const moveLength = Math.hypot(dx, dz);
        if (moveLength > 1e-8) { ox = -dx / moveLength; oz = -dz / moveLength; }
        else { ox = 1; oz = 0; }
      } else { ox /= distance; oz /= distance; }
      const push = combinedRadius - distance + COLLISION_SKIN;
      px += ox * push; pz += oz * push;
      contacts.push({ x: ox, z: oz });
      corrected = true;
    }
    if (!corrected) break;
  }
  return { x: px, z: pz };
}

/**
 * Move a vertical capsule's ground-plane circle through nearby circular
 * obstacles. Uses swept-circle time of impact, then projects the remaining
 * displacement onto the contact tangent so the player slides along walls.
 */
export function resolveCircleSlide({ x, z, dx, dz, radius = 0.42, colliders = [], feetY = NaN, height = 1.85, stepHeight = 0.34, maxSlides = 4 } = {}) {
  const bodyRadius = Math.max(0.05, Number(radius) || 0.42);
  const normals = [];
  const safeX = Number.isFinite(x) ? x : 0, safeZ = Number.isFinite(z) ? z : 0;
  const moveX = Number.isFinite(dx) ? dx : 0, moveZ = Number.isFinite(dz) ? dz : 0;
  let position = pushOutOfOverlaps(safeX, safeZ, moveX, moveZ, bodyRadius, colliders, feetY, height, stepHeight, normals);
  let remainingX = moveX, remainingZ = moveZ;

  for (let pass = 0; pass < maxSlides; pass++) {
    if (remainingX * remainingX + remainingZ * remainingZ < 1e-10) break;
    let earliest = null;
    for (const collider of colliders) {
      if (!collider || collider.active === false || !Number.isFinite(collider.x) || !Number.isFinite(collider.z)) continue;
      if (!overlapsCapsuleVertically(collider, feetY, height, stepHeight)) continue;
      const contact = getCircleContact(position.x, position.z, remainingX, remainingZ, collider, bodyRadius);
      if (contact && (!earliest || contact.t < earliest.t)) earliest = contact;
    }
    if (!earliest) {
      position.x += remainingX; position.z += remainingZ;
      remainingX = 0; remainingZ = 0;
      break;
    }

    const length = Math.hypot(remainingX, remainingZ);
    const safeT = Math.max(0, earliest.t - COLLISION_SKIN / Math.max(length, COLLISION_SKIN));
    position.x += remainingX * safeT; position.z += remainingZ * safeT;
    remainingX *= 1 - safeT; remainingZ *= 1 - safeT;
    const intoSurface = remainingX * earliest.nx + remainingZ * earliest.nz;
    if (intoSurface < 0) {
      remainingX -= earliest.nx * intoSurface;
      remainingZ -= earliest.nz * intoSurface;
    }
    normals.push({ x: earliest.nx, z: earliest.nz });
  }

  return { x: position.x, z: position.z, movedX: position.x - safeX, movedZ: position.z - safeZ, normals };
}
