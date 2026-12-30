/** Normalize the names Blender's glTF exporter writes for optional gear. */
export function glbWeaponIdFromNodeName(name) {
  return /^Weapon_(.+?)(?:_Mesh)?$/.exec(name)?.[1] ?? null;
}

export function glbArmorTierFromNodeName(name) {
  const match = /^Armor_tier([1-3])(?:_Mesh)?$/.exec(name);
  return match ? Number(match[1]) : null;
}

export function isGlbGliderNodeName(name) {
  return name === 'Glider' || name === 'Glider_Mesh';
}
