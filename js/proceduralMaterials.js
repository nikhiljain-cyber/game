import * as THREE from 'three';

const cache = new Map();

function seededHash(seed, x, y) {
  let n = Math.imul((seed + x * 374761393) | 0, 668265263) ^ Math.imul(y | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function makeMaps(style = 'organic') {
  if (cache.has(style)) return cache.get(style);
  const size = 128, seed = Array.from(style).reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 17);
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f7f7f2'; ctx.fillRect(0, 0, size, size);

  if (style === 'scales' || style === 'organic') {
    for (let row = -1; row < 12; row++) for (let col = -1; col < 12; col++) {
      const x = col * 12 + (row % 2) * 6, y = row * 12;
      const noise = seededHash(seed, col + 30, row + 20);
      ctx.beginPath(); ctx.ellipse(x, y, 6.4, 6.2, 0, Math.PI * 1.08, Math.PI * 1.95);
      ctx.strokeStyle = `rgba(55,70,80,${0.035 + noise * 0.055})`; ctx.lineWidth = 1.15; ctx.stroke();
      if (noise > 0.83) { ctx.fillStyle = `rgba(255,255,255,${0.11 + noise * 0.08})`; ctx.fill(); }
    }
  } else if (style === 'cloth') {
    ctx.strokeStyle = 'rgba(55,65,75,0.065)'; ctx.lineWidth = 1;
    for (let i = 0; i <= size; i += 5) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke(); }
  } else {
    for (let i = 0; i < 500; i++) {
      const x = seededHash(seed, i, 7) * size, y = seededHash(seed, i, 31) * size;
      const r = style === 'metal' ? 0.4 : 1.1 + seededHash(seed, i, 51) * 1.7;
      ctx.fillStyle = `rgba(45,55,65,${0.025 + seededHash(seed, i, 13) * 0.065})`;
      ctx.beginPath(); ctx.ellipse(x, y, r * (style === 'leather' ? 1.7 : 1), r, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  const normalData = new Uint8Array(size * size * 4), roughData = new Uint8Array(size * size * 4);
  const heightAt = (x, y) => {
    const scale = style === 'scales' || style === 'organic' ? 0.29 : (style === 'cloth' ? 0.19 : 0.11);
    return Math.sin(x * scale + Math.sin(y * scale * 0.7) * 0.55) * 0.48 + Math.cos(y * scale * 0.8) * 0.32 + seededHash(seed, x, y) * 0.2;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = heightAt(x + 1, y) - heightAt(x - 1, y), dy = heightAt(x, y + 1) - heightAt(x, y - 1);
    const nx = -dx * 1.8, ny = -dy * 1.8, invLength = 1 / Math.hypot(nx, ny, 1), i = (y * size + x) * 4;
    normalData[i] = Math.round((nx * invLength * 0.5 + 0.5) * 255); normalData[i + 1] = Math.round((ny * invLength * 0.5 + 0.5) * 255);
    normalData[i + 2] = Math.round((invLength * 0.5 + 0.5) * 255); normalData[i + 3] = 255;
    const rough = Math.round(205 + seededHash(seed, x, y) * (style === 'metal' ? 38 : 30));
    roughData[i] = roughData[i + 1] = roughData[i + 2] = rough; roughData[i + 3] = 255;
  }
  const makeDataTexture = (data) => {
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter; texture.generateMipmaps = true; texture.anisotropy = 8; texture.needsUpdate = true;
    return texture;
  };
  const albedo = new THREE.CanvasTexture(canvas);
  albedo.colorSpace = THREE.SRGBColorSpace; albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(2, 2); albedo.anisotropy = 8;

  const glowCanvas = document.createElement('canvas'); glowCanvas.width = glowCanvas.height = size;
  const glowCtx = glowCanvas.getContext('2d'); glowCtx.fillStyle = '#000'; glowCtx.fillRect(0, 0, size, size);
  glowCtx.strokeStyle = '#fff'; glowCtx.lineWidth = 3.2;
  for (let row = -3; row < 16; row++) {
    const y = row * 9;
    glowCtx.beginPath(); glowCtx.moveTo(-8, y + 8); glowCtx.bezierCurveTo(28, y - 5, 56, y + 15, 136, y + 2); glowCtx.stroke();
  }
  const glow = new THREE.CanvasTexture(glowCanvas);
  glow.wrapS = glow.wrapT = THREE.RepeatWrapping; glow.repeat.set(1.8, 1.2); glow.anisotropy = 4;
  const maps = { albedo, normal: makeDataTexture(normalData), roughness: makeDataTexture(roughData), glow };
  cache.set(style, maps);
  return maps;
}

export function createPBRMaterial(color, { style = 'organic', roughness = 0.76, metalness = 0.04, emissive = 0x000000, emissiveIntensity = 0, animatedGlow = false, transparent = false, opacity = 1 } = {}) {
  const maps = makeMaps(style);
  const material = new THREE.MeshStandardMaterial({
    color, map: maps.albedo, normalMap: maps.normal, roughnessMap: maps.roughness,
    normalScale: new THREE.Vector2(0.32, 0.32), roughness, metalness,
    emissive, emissiveMap: animatedGlow ? maps.glow : null, emissiveIntensity,
    transparent, opacity
  });
  if (animatedGlow) material.userData.scrollTexture = maps.glow;
  return material;
}

export function updateScrollingTextures(materials, time) {
  const textures = new Set();
  for (const material of materials) {
    const texture = material?.userData?.scrollTexture;
    if (texture) textures.add(texture);
  }
  for (const texture of textures) {
    texture.offset.x = (time * 0.045) % 1;
    texture.offset.y = (time * -0.012) % 1;
  }
}
