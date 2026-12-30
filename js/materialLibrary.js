import * as THREE from 'three';

const MATERIAL_PALETTES = {
  grass:  { base: [74, 132, 58],  hi: [108, 168, 76], lo: [46, 92, 38],   rough: 0.88, nStr: 2.0 },
  autumn: { base: [168, 108, 48], hi: [208, 146, 62], lo: [122, 68, 30],  rough: 0.86, nStr: 2.1 },
  dirt:   { base: [126, 94, 62],  hi: [154, 118, 82], lo: [88, 62, 40],   rough: 0.93, nStr: 2.6 },
  cliff:  { base: [110, 114, 122],hi: [148, 152, 160],lo: [70, 74, 82],   rough: 0.84, nStr: 3.8 },
  sand:   { base: [218, 196, 146],hi: [240, 222, 174],lo: [184, 160, 110],rough: 0.90, nStr: 1.6 },
  snow:   { base: [228, 238, 248],hi: [250, 253, 255],lo: [194, 212, 232],rough: 0.58, nStr: 1.5 },
  basalt: { base: [52, 50, 58],   hi: [82, 74, 86],   lo: [28, 26, 34],   rough: 0.54, nStr: 3.5 },
  ruin:   { base: [166, 168, 160],hi: [200, 198, 186],lo: [106, 122, 104],rough: 0.86, nStr: 3.2 },
  bark:   { base: [106, 72, 42],  hi: [138, 98, 62],  lo: [68, 42, 22],   rough: 0.92, nStr: 3.6 },
  moss:   { base: [66, 118, 52],  hi: [96, 152, 68],  lo: [40, 78, 32],   rough: 0.94, nStr: 2.4 }
};

export function synthesizePBRSet(name = 'grass', size = 256) {
  const pal = MATERIAL_PALETTES[name] || MATERIAL_PALETTES.grass;
  const [ac, nc, rc, oc] = [0,1,2,3].map(() => { const c = document.createElement('canvas'); c.width = c.height = size; return c; });
  const ax = ac.getContext('2d'), nx = nc.getContext('2d'), rx = rc.getContext('2d'), ox = oc.getContext('2d');
  const ai = ax.createImageData(size, size), ni = nx.createImageData(size, size), ri = rx.createImageData(size, size), oi = ox.createImageData(size, size);
  const hs = new Float32Array(size * size), tau = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = (y / size) * tau;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * tau;
      let h = 0.5 + Math.sin(u*2+0.4)*Math.cos(v*2-0.3)*0.24 + Math.sin(u*4-v*3+1.2)*0.16 + Math.cos(u*8+v*7-0.7)*0.09 + Math.sin(u*15-v*13)*0.05;
      if (name === 'bark') h += Math.sin(u * 12) * 0.18;
      if (name === 'sand') h += Math.sin(v * 9 + Math.sin(u * 2) * 1.4) * 0.12;
      const micro = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
      h = Math.max(0, Math.min(1, h + (micro - 0.5) * 0.14)); hs[y * size + x] = h;
      const i = (y * size + x) * 4, tHi = Math.max(0, (h-0.5)*2), tLo = Math.max(0, (0.5-h)*2);
      ai.data[i] = pal.base[0] + (pal.hi[0]-pal.base[0])*tHi + (pal.lo[0]-pal.base[0])*tLo;
      ai.data[i+1] = pal.base[1] + (pal.hi[1]-pal.base[1])*tHi + (pal.lo[1]-pal.base[1])*tLo;
      ai.data[i+2] = pal.base[2] + (pal.hi[2]-pal.base[2])*tHi + (pal.lo[2]-pal.base[2])*tLo;
      ai.data[i+3] = 255;
      ri.data[i] = ri.data[i+1] = ri.data[i+2] = Math.round(Math.max(0.08, Math.min(1, pal.rough + (0.5-h)*0.24)) * 255); ri.data[i+3] = 255;
      oi.data[i] = oi.data[i+1] = oi.data[i+2] = Math.round(Math.max(0.55, Math.min(1, 0.68 + h*0.34)) * 255); oi.data[i+3] = 255;
    }
  }
  const sh = (x, y) => hs[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (sh(x-1,y-1)+2*sh(x-1,y)+sh(x-1,y+1)) - (sh(x+1,y-1)+2*sh(x+1,y)+sh(x+1,y+1));
    const dy = (sh(x-1,y-1)+2*sh(x,y-1)+sh(x+1,y-1)) - (sh(x-1,y+1)+2*sh(x,y+1)+sh(x+1,y+1));
    const nxv = dx * pal.nStr * 0.35, nyv = dy * pal.nStr * 0.35, inv = 1 / Math.hypot(nxv, nyv, 1);
    const i = (y * size + x) * 4;
    ni.data[i] = Math.round((nxv*inv*0.5+0.5)*255); ni.data[i+1] = Math.round((nyv*inv*0.5+0.5)*255); ni.data[i+2] = Math.round((inv*0.5+0.5)*255); ni.data[i+3] = 255;
  }
  ax.putImageData(ai,0,0); nx.putImageData(ni,0,0); rx.putImageData(ri,0,0); ox.putImageData(oi,0,0);
  const fin = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: fin(ac, true), normalMap: fin(nc, false), roughnessMap: fin(rc, false), aoMap: fin(oc, false) };
}

function yieldToBrowser() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });
}

function throwIfAborted(signal) {
  if (!signal?.aborted) return;
  const error = new Error('Texture generation cancelled');
  error.name = 'AbortError';
  throw error;
}

// The pack selector builds larger textures than the startup fallback. Split
// that work into short frame-sized batches so the progress UI and Cancel button
// keep responding while the browser generates the texture maps.
export async function synthesizePBRSetAsync(name = 'grass', size = 256, { signal, onProgress } = {}) {
  const pal = MATERIAL_PALETTES[name] || MATERIAL_PALETTES.grass;
  const [ac, nc, rc, oc] = [0, 1, 2, 3].map(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = size; return canvas;
  });
  const ax = ac.getContext('2d'), nx = nc.getContext('2d'), rx = rc.getContext('2d'), ox = oc.getContext('2d');
  const ai = ax.createImageData(size, size), ni = nx.createImageData(size, size), ri = rx.createImageData(size, size), oi = ox.createImageData(size, size);
  const hs = new Float32Array(size * size), tau = Math.PI * 2, batchRows = 16;

  for (let y0 = 0; y0 < size; y0 += batchRows) {
    throwIfAborted(signal);
    const yEnd = Math.min(size, y0 + batchRows);
    for (let y = y0; y < yEnd; y++) {
      const v = (y / size) * tau;
      for (let x = 0; x < size; x++) {
        const u = (x / size) * tau;
        let h = 0.5 + Math.sin(u * 2 + 0.4) * Math.cos(v * 2 - 0.3) * 0.24 + Math.sin(u * 4 - v * 3 + 1.2) * 0.16 + Math.cos(u * 8 + v * 7 - 0.7) * 0.09 + Math.sin(u * 15 - v * 13) * 0.05;
        if (name === 'bark') h += Math.sin(u * 12) * 0.18;
        if (name === 'sand') h += Math.sin(v * 9 + Math.sin(u * 2) * 1.4) * 0.12;
        const micro = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
        h = Math.max(0, Math.min(1, h + (micro - 0.5) * 0.14)); hs[y * size + x] = h;
        const i = (y * size + x) * 4, tHi = Math.max(0, (h - 0.5) * 2), tLo = Math.max(0, (0.5 - h) * 2);
        ai.data[i] = pal.base[0] + (pal.hi[0] - pal.base[0]) * tHi + (pal.lo[0] - pal.base[0]) * tLo;
        ai.data[i + 1] = pal.base[1] + (pal.hi[1] - pal.base[1]) * tHi + (pal.lo[1] - pal.base[1]) * tLo;
        ai.data[i + 2] = pal.base[2] + (pal.hi[2] - pal.base[2]) * tHi + (pal.lo[2] - pal.base[2]) * tLo;
        ai.data[i + 3] = 255;
        ri.data[i] = ri.data[i + 1] = ri.data[i + 2] = Math.round(Math.max(0.08, Math.min(1, pal.rough + (0.5 - h) * 0.24)) * 255); ri.data[i + 3] = 255;
        oi.data[i] = oi.data[i + 1] = oi.data[i + 2] = Math.round(Math.max(0.55, Math.min(1, 0.68 + h * 0.34)) * 255); oi.data[i + 3] = 255;
      }
    }
    onProgress?.((yEnd / size) * 52);
    await yieldToBrowser();
  }

  const sh = (x, y) => hs[((y + size) % size) * size + ((x + size) % size)];
  for (let y0 = 0; y0 < size; y0 += batchRows) {
    throwIfAborted(signal);
    const yEnd = Math.min(size, y0 + batchRows);
    for (let y = y0; y < yEnd; y++) for (let x = 0; x < size; x++) {
      const dx = (sh(x - 1, y - 1) + 2 * sh(x - 1, y) + sh(x - 1, y + 1)) - (sh(x + 1, y - 1) + 2 * sh(x + 1, y) + sh(x + 1, y + 1));
      const dy = (sh(x - 1, y - 1) + 2 * sh(x, y - 1) + sh(x + 1, y - 1)) - (sh(x - 1, y + 1) + 2 * sh(x, y + 1) + sh(x + 1, y + 1));
      const nxv = dx * pal.nStr * 0.35, nyv = dy * pal.nStr * 0.35, inv = 1 / Math.hypot(nxv, nyv, 1), i = (y * size + x) * 4;
      ni.data[i] = Math.round((nxv * inv * 0.5 + 0.5) * 255); ni.data[i + 1] = Math.round((nyv * inv * 0.5 + 0.5) * 255); ni.data[i + 2] = Math.round((inv * 0.5 + 0.5) * 255); ni.data[i + 3] = 255;
    }
    onProgress?.(52 + (yEnd / size) * 43);
    await yieldToBrowser();
  }

  throwIfAborted(signal);
  ax.putImageData(ai, 0, 0); nx.putImageData(ni, 0, 0); rx.putImageData(ri, 0, 0); ox.putImageData(oi, 0, 0);
  const fin = (canvas, srgb) => {
    const texture = new THREE.CanvasTexture(canvas); texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.anisotropy = 4;
    if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  };
  onProgress?.(100);
  return { map: fin(ac, true), normalMap: fin(nc, false), roughnessMap: fin(rc, false), aoMap: fin(oc, false) };
}

export class MaterialLibrary {
  constructor(basePath = './textures') {
    this.basePath = basePath;
    this.loader = new THREE.TextureLoader();
    this.sets = new Map();
    this.terrainUniforms = { uWetness: { value: 0.0 }, uWaterLevel: { value: 0.0 } };
  }

  getPBRSet(name, repeat = 1) {
    const key = `${name}:${repeat}`;
    if (this.sets.has(key)) return this.sets.get(key);
    const set = synthesizePBRSet(name, 256);
    Object.values(set).forEach((t) => t.repeat.set(repeat, repeat));
    this.sets.set(key, set);
    ['albedo.jpg:map:1', 'normal.jpg:normalMap:0', 'roughness.jpg:roughnessMap:0', 'ao.jpg:aoMap:0'].forEach((sp) => {
      const [file, slot, srgb] = sp.split(':');
      this.loader.load(`${this.basePath}/${name}/${file}`, (tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(repeat, repeat); tex.anisotropy = 8;
        if (srgb === '1') tex.colorSpace = THREE.SRGBColorSpace;
        set[slot]?.dispose?.(); set[slot] = tex;
      }, undefined, () => {});
    });
    return set;
  }

  createStandardMaterial(name, repeat = 1, extra = {}) {
    const set = this.getPBRSet(name, repeat);
    return new THREE.MeshStandardMaterial({ map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap, aoMap: set.aoMap, aoMapIntensity: 0.65, ...extra });
  }

  createTerrainMaterial(waterLevel = 0.0) {
    this.terrainUniforms.uWaterLevel.value = waterLevel;
    const sG = this.getPBRSet('grass', 1), sA = this.getPBRSet('autumn', 1), sD = this.getPBRSet('dirt', 1);
    const sC = this.getPBRSet('cliff', 1), sS = this.getPBRSet('sand', 1), sSn = this.getPBRSet('snow', 1), sB = this.getPBRSet('basalt', 1);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.04, normalMap: sC.normalMap, normalScale: new THREE.Vector2(0.95, 0.95), aoMap: sC.aoMap, aoMapIntensity: 0.55 });
    mat.customProgramCacheKey = () => 'palcraft-aaa-triplanar-terrain-v2';
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, {
        uGrass: { value: sG.map }, uAutumn: { value: sA.map }, uDirt: { value: sD.map }, uCliff: { value: sC.map },
        uSand: { value: sS.map }, uSnow: { value: sSn.map }, uBasalt: { value: sB.map },
        uWetness: this.terrainUniforms.uWetness, uWaterLevel: this.terrainUniforms.uWaterLevel
      });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\nattribute vec4 aBiomeA; attribute vec2 aBiomeB; varying vec3 vWP, vWN; varying vec4 vBA; varying vec2 vBB;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWP=(modelMatrix*vec4(transformed,1.0)).xyz; vWN=normalize(mat3(modelMatrix)*objectNormal); vBA=aBiomeA; vBB=aBiomeB;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D uGrass,uAutumn,uDirt,uCliff,uSand,uSnow,uBasalt; uniform float uWetness,uWaterLevel;
          varying vec3 vWP,vWN; varying vec4 vBA; varying vec2 vBB;
          vec3 sampleAT(sampler2D t,vec2 uv){ return mix(texture2D(t,uv).rgb, texture2D(t,uv*0.27+vec2(0.37,0.71)).rgb, 0.34); }
          vec3 tri(sampler2D t,vec3 p,vec3 n,float s){ vec3 w=pow(abs(n),vec3(4.0)); w/=max(dot(w,vec3(1.0)),1e-4); return texture2D(t,p.yz*s).rgb*w.x+texture2D(t,p.xz*s).rgb*w.y+texture2D(t,p.xy*s).rgb*w.z; }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec3 n=normalize(vWN); float slope=1.0-clamp(n.y,0.0,1.0); float sc=0.062;
          float macroVar=0.88+0.24*sin(vWP.x*0.014)*cos(vWP.z*0.013);
          vec3 cG=sampleAT(uGrass,vWP.xz*sc), cA=sampleAT(uAutumn,vWP.xz*sc), cD=sampleAT(uDirt,vWP.xz*sc), cS=sampleAT(uSand,vWP.xz*sc), cSn=sampleAT(uSnow,vWP.xz*sc*0.85), cB=sampleAT(uBasalt,vWP.xz*sc*1.1), cC=tri(uCliff,vWP,n,0.045);
          vec3 col=cG*vBA.x+cA*vBA.y+cS*vBA.z+cB*vBA.w+cSn*vBB.x+mix(cS,cD,0.45)*vBB.y;
          col=mix(col,cS,(1.0-smoothstep(1.2,7.0,vWP.y))*0.85);
          col=mix(col,cSn,smoothstep(145.0,205.0,vWP.y)*(1.0-smoothstep(0.42,0.72,slope)));
          col=mix(col,mix(cC,cB,vBA.w*0.72),smoothstep(0.18,0.44,slope));
          float shoreWet=1.0-smoothstep(uWaterLevel-0.5,uWaterLevel+3.4,vWP.y);
          float wetAmt=clamp(max(shoreWet,uWetness*(1.0-vBB.x*0.8)),0.0,1.0);
          col*=mix(1.0,0.62,wetAmt)*macroVar;
          col+=vec3(0.98,0.30,0.05)*(vBA.w*(1.0-smoothstep(2.0,11.0,vWP.y))*0.72);
          diffuseColor.rgb*=col;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          float shoreR=1.0-smoothstep(uWaterLevel-0.5,uWaterLevel+3.4,vWP.y);
          float wetR=clamp(max(shoreR,uWetness*(1.0-vBB.x*0.8)),0.0,1.0);
          float baseR=mix(mix(0.88,0.54,vBA.w),0.58,vBB.x);
          roughnessFactor=mix(baseR,0.16,wetR);`);
    };
    return mat;
  }

  setWetness(wetness) { this.terrainUniforms.uWetness.value = Math.max(0, Math.min(1, wetness)); }
  dispose() { for (const s of this.sets.values()) Object.values(s).forEach((t) => t?.dispose?.()); this.sets.clear(); }
}
