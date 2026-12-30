/** Dispose every GPU resource owned by an Object3D subtree exactly once. */
export function disposeObject3DResources(root) {
  if (!root) return;
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const addMaterial = (material) => {
    if (!material || materials.has(material)) return;
    materials.add(material);
    for (const value of Object.values(material)) {
      if (value?.isTexture) textures.add(value);
      else if (Array.isArray(value)) for (const item of value) if (item?.isTexture) textures.add(item);
    }
  };
  root.traverse((part) => {
    if (part.geometry) geometries.add(part.geometry);
    for (const material of (Array.isArray(part.material) ? part.material : [part.material])) addMaterial(material);
  });
  for (const geometry of geometries) geometry.dispose?.();
  for (const material of materials) material.dispose?.();
  for (const texture of textures) texture.dispose?.();
}
