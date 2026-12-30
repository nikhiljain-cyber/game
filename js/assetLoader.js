import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export function generateProceduralPBR(kind = 'grass', size = 256, repeat = 1) {
  const palettes = {
    grass:  { base: [78, 134, 62],  varA: [104, 162, 74], varB: [54, 96, 46],  rough: 0.88 },
    dirt:   { base: [128, 96, 66],  varA: [152, 118, 82], varB: [92, 68, 44],  rough: 0.92 },
    cliff:  { base: [112, 116, 124],varA: [144, 148, 156],varB: [76, 80, 88],  rough: 0.84 },
    sand:   { base: [216, 194, 144],varA: [236, 218, 170],varB: [188, 164, 116],rough: 0.90 },
    snow:   { base: [228, 236, 246],varA: [248, 252, 255],varB: [198, 214, 232],rough: 0.62 },
    basalt: { base: [56, 54, 62],   varA: [82, 74, 86],   varB: [30, 28, 36],  rough: 0.56 },
    autumn: { base: [172, 112, 52], varA: [204, 142, 64], varB: [128, 72, 36], rough: 0.86 },
    ruin:   { base: [168, 170, 162],varA: [198, 196, 184],varB: [112, 126, 108],rough: 0.85 }
  };
  const pal = palettes[kind] || palettes.grass;
  const [ac, nc, rc, oc] = [0,1,2,3].map(() => { const c = document.createElement('canvas'); c.width = c.height = size; return c; });
  const ax = ac.getContext('2d'), nx = nc.getContext('2d'), rx = rc.getContext('2d'), ox = oc.getContext('2d');
  const ai = ax.createImageData(size, size), ni = nx.createImageData(size, size), ri = rx.createImageData(size, size), oi = ox.createImageData(size, size);
  const hs = new Float32Array(size * size), tau = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = (y / size) * tau;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * tau;
      const gr = Math.abs((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1);
      const h = Math.max(0, Math.min(1, 0.5 + Math.sin(u*2+0.5)*Math.cos(v*2-0.3)*0.35 + Math.sin(u*5-v*3+1.1)*0.22 + Math.cos(u*9+v*7-0.6)*0.14 + (gr - 0.5)*0.18));
      hs[y * size + x] = h;
      const i = (y * size + x) * 4, mA = Math.max(0, (h - 0.5) * 2), mB = Math.max(0, (0.5 - h) * 2);
      ai.data[i]   = Math.max(0, Math.min(255, pal.base[0] + (pal.varA[0]-pal.base[0])*mA + (pal.varB[0]-pal.base[0])*mB));
      ai.data[i+1] = Math.max(0, Math.min(255, pal.base[1] + (pal.varA[1]-pal.base[1])*mA + (pal.varB[1]-pal.base[1])*mB));
      ai.data[i+2] = Math.max(0, Math.min(255, pal.base[2] + (pal.varA[2]-pal.base[2])*mA + (pal.varB[2]-pal.base[2])*mB));
      ai.data[i+3] = 255;
      ri.data[i] = ri.data[i+1] = ri.data[i+2] = Math.round(Math.max(0, Math.min(1, pal.rough + (0.5 - h)*0.22)) * 255); ri.data[i+3] = 255;
      oi.data[i] = oi.data[i+1] = oi.data[i+2] = Math.round((0.72 + h * 0.28) * 255); oi.data[i+3] = 255;
    }
  }
  const sh = (x, y) => hs[((y + size) % size) * size + ((x + size) % size)];
  const str = kind === 'cliff' || kind === 'basalt' ? 3.2 : 1.8;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (sh(x-1,y) - sh(x+1,y)) * str, dy = (sh(x,y-1) - sh(x,y+1)) * str, il = 1 / Math.hypot(dx, dy, 1);
    const i = (y * size + x) * 4;
    ni.data[i] = Math.round((dx*il*0.5+0.5)*255); ni.data[i+1] = Math.round((dy*il*0.5+0.5)*255); ni.data[i+2] = Math.round((il*0.5+0.5)*255); ni.data[i+3] = 255;
  }
  ax.putImageData(ai,0,0); nx.putImageData(ni,0,0); rx.putImageData(ri,0,0); ox.putImageData(oi,0,0);
  const fin = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: fin(ac, true), normalMap: fin(nc, false), roughnessMap: fin(rc, false), aoMap: fin(oc, false) };
}

export class AssetLoader {
  constructor(baseModelPath = './models', baseTexPath = './textures') {
    this.baseModelPath = baseModelPath; this.baseTexPath = baseTexPath;
    this.gltfLoader = new GLTFLoader(); this.texLoader = new THREE.TextureLoader();
    this.modelCache = new Map(); this.pbrCache = new Map();
  }
  loadModel(rel, fallbackFn) {
    if (this.modelCache.has(rel)) return this.modelCache.get(rel);
    const p = new Promise((res) => {
      this.gltfLoader.load(`${this.baseModelPath}/${rel}`, (g) => {
        g.scene.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
        res({ scene: g.scene, animations: g.animations || [], isProcedural: false });
      }, undefined, () => res({ scene: fallbackFn ? fallbackFn() : new THREE.Group(), animations: [], isProcedural: true }));
    });
    this.modelCache.set(rel, p); return p;
  }
  loadPBRSet(kind, repeat = 1) {
    const k = `${kind}:${repeat}`; if (this.pbrCache.has(k)) return this.pbrCache.get(k);
    const out = { ...generateProceduralPBR(kind, 256, repeat), isProcedural: true };
    this.pbrCache.set(k, out);
    ['albedo.jpg:map:1', 'normal.jpg:normalMap:0', 'roughness.jpg:roughnessMap:0', 'ao.jpg:aoMap:0'].forEach((spec) => {
      const [file, slot, srgb] = spec.split(':');
      this.texLoader.load(`${this.baseTexPath}/${kind}/${file}`, (tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(repeat, repeat); tex.anisotropy = 4;
        if (srgb === '1') tex.colorSpace = THREE.SRGBColorSpace;
        out[slot]?.dispose?.(); out[slot] = tex; out.isProcedural = false;
      }, undefined, () => {});
    });
    return out;
  }
  dispose() {
    for (const s of this.pbrCache.values()) { s.map?.dispose?.(); s.normalMap?.dispose?.(); s.roughnessMap?.dispose?.(); s.aoMap?.dispose?.(); }
    this.pbrCache.clear(); this.modelCache.clear();
  }
}
