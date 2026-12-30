import * as THREE from 'three';
import { hardenInstancedMesh, instanceRepeatedMeshes } from './engineHardening.js';
import { cloneEnvironmentModel } from './localEnvironmentAssets.js';

function hash(x, z, k) {
  let n = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(k, 1442695041)) >>> 0;
  return (((Math.imul(n ^ (n >>> 13), 1274126177) >>> 0) ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function createWindGrassMaterial() {
  const uniforms = { uTime: { value: 0 }, uWind: { value: 1.0 } };
  const mat = new THREE.MeshStandardMaterial({ color: 0x62c44e, roughness: 0.9, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => 'palcraft-wind-grass-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWind = uniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime, uWind;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 instWP = instanceMatrix * vec4(transformed, 1.0);
        float bend = clamp(position.y / 0.85, 0.0, 1.0);
        float gust = sin(uTime * 2.4 + instWP.x * 0.16 + instWP.z * 0.12) * 0.24 * uWind;
        transformed.x += gust * bend * bend;
        transformed.z += gust * 0.45 * bend * bend;`);
  };
  return { material: mat, uniforms };
}

function makeGrassClumpGeometry() {
  const positions = [], indices = [];
  for (let blade = 0; blade < 3; blade++) {
    const angle = blade * Math.PI / 3;
    const wx = Math.cos(angle), wz = Math.sin(angle);
    const bx = Math.cos(angle + 0.62), bz = Math.sin(angle + 0.62);
    const base = positions.length / 3;
    const verts = [
      [-0.12, 0, 0], [0.12, 0, 0], [0.075, 0.48, 0.07],
      [-0.035, 0.53, 0.09], [0.035, 0.96, 0.16]
    ];
    for (const [x, y, bend] of verts) {
      positions.push(wx * x + bx * bend, y, wz * x + bz * bend);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3, base + 3, base + 2, base + 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices); geo.computeVertexNormals();
  return geo;
}

function makeFernGeometry() {
  const positions = [], indices = [];
  for (let frond = 0; frond < 7; frond++) {
    const angle = (frond / 7) * Math.PI * 2;
    const dx = Math.cos(angle), dz = Math.sin(angle), px = -dz, pz = dx;
    for (let leaf = 0; leaf < 5; leaf++) {
      const t = 0.16 + leaf * 0.155, reach = 0.24 + t * 0.62, width = 0.11 * (1.0 - t * 0.52);
      const cx = dx * reach, cy = 0.32 + t * 1.1, cz = dz * reach, base = positions.length / 3;
      positions.push(cx - px * width, cy - 0.08, cz - pz * width,
        cx + px * width, cy - 0.08, cz + pz * width,
        dx * (reach + 0.12) - px * width * 0.15, cy + 0.045, dz * (reach + 0.12) - pz * width * 0.15);
      indices.push(base, base + 1, base + 2, base + 2, base + 1, base);
      if (leaf < 4) {
        positions.push(dx * (reach + 0.04), cy - 0.05, dz * (reach + 0.04),
          cx - px * width * 1.45, cy + 0.04, cz - pz * width * 1.45,
          cx + px * width * 1.45, cy + 0.04, cz + pz * width * 1.45);
        const side = positions.length / 3 - 3; indices.push(side, side + 1, side + 2, side + 2, side + 1, side);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices); geo.computeVertexNormals();
  return geo;
}

function makeShipHullGeometry() {
  const stations = [
    [-31, 0.2, -1.5], [-25, 5.4, -6.4], [-15, 7.2, -9.6],
    [13, 7.2, -9.6], [24, 5.8, -7.0], [31, 0.2, -2.2]
  ];
  const positions = [], indices = [];
  stations.forEach(([z, width, bottom]) => {
    positions.push(-width, 0, z, width, 0, z, -width * 0.76, bottom, z, width * 0.76, bottom, z);
  });
  for (let i = 0; i < stations.length - 1; i++) {
    const a = i * 4, b = (i + 1) * 4;
    indices.push(a, a + 2, b + 2, a, b + 2, b, a + 1, b + 1, b + 3, a + 1, b + 3, a + 3);
    indices.push(a + 2, a + 3, b + 3, a + 2, b + 3, b + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices); geo.computeVertexNormals();
  return geo;
}

function makeBillowedSail(width, height) {
  const positions = [], uvs = [], indices = [], cols = 12, rows = 10;
  for (let row = 0; row <= rows; row++) {
    const v = row / rows;
    for (let col = 0; col <= cols; col++) {
      const u = col / cols;
      positions.push(0.24 + Math.sin(u * Math.PI) * 0.72, v * height, (u - 0.5) * width);
      uvs.push(u, v);
      if (row < rows && col < cols) {
        const a = row * (cols + 1) + col, b = a + cols + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices); geo.computeVertexNormals();
  return geo;
}

function makeSailMaterial() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e9dfc9'; ctx.fillRect(0, 0, 256, 256);
  for (let x = 18; x < 256; x += 32) {
    ctx.strokeStyle = 'rgba(103,78,55,.20)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(83,62,44,.42)'; ctx.lineWidth = 4;
  ctx.strokeRect(7, 7, 242, 242);
  ctx.fillStyle = '#283b46'; ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 4, r = i % 2 ? 19 : 48;
    const x = 128 + Math.cos(a) * r, y = 118 + Math.sin(a) * r;
    if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#a54c35'; ctx.beginPath(); ctx.arc(128, 118, 10, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#466d67'; ctx.lineWidth = 8; ctx.beginPath();
  ctx.moveTo(74, 194); ctx.quadraticCurveTo(128, 166, 182, 194); ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const uniforms = { uSailTime: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
  material.userData.sailUniforms = uniforms;
  material.customProgramCacheKey = () => 'palcraft-billowed-sail-v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSailTime = uniforms.uSailTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSailTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float sailEdge = sin(uv.x * 3.14159);
        transformed.x += sin(uSailTime * 1.8 + uv.y * 5.0 + uv.x * 4.0) * 0.18 * sailEdge;
        transformed.z += cos(uSailTime * 1.35 + uv.y * 3.0) * 0.06 * sailEdge;`);
  };
  return material;
}

export class WorldDressing {
  constructor(scene, materialLib, getTerrainHeight) {
    this.scene = scene; this.mats = materialLib; this.getY = getTerrainHeight;
    this.density = 1;
    this.staticColliders = [];
    this.dummy = new THREE.Object3D(); this.tmpColor = new THREE.Color();
    const windGrass = createWindGrassMaterial();
    this.grassUniforms = windGrass.uniforms;

    this.shared = {
      grassGeo:   makeGrassClumpGeometry(),
      grassMat:   windGrass.material,
      fernGeo:    makeFernGeometry(),
      fernMat:    new THREE.MeshStandardMaterial({ color: 0x4d9c45, roughness: 0.86, side: THREE.DoubleSide }),
      flowerGeo:  new THREE.IcosahedronGeometry(0.18, 0).translate(0, 0.55, 0),
      flowerMat:  new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, flatShading: true }),
      logGeo:     new THREE.CylinderGeometry(0.32, 0.38, 4.2, 7).rotateZ(Math.PI / 2).translate(0, 0.25, 0),
      logMat:     this.mats.createStandardMaterial('bark', 2),
      crystalGeo: new THREE.OctahedronGeometry(0.55, 0).scale(0.68, 1.75, 0.68).translate(0, 0.75, 0),
      crystalMat: new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 1.25, roughness: 0.15 }),
      ruinMat:    this.mats.createStandardMaterial('ruin', 2)
    };
    this._buildMonumentalLandmarks();
  }

  _buildMonumentalLandmarks() {
    // 1. Giant Ancient World Tree
    const wt = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 11.5, 58, 10), this.shared.logMat);
    trunk.position.y = 28; wt.add(trunk);
    const canopyMat = this.mats.createStandardMaterial('moss', 3, { color: 0x52c45e });
    [[0, 62, 0, 28], [-18, 54, 12, 19], [19, 56, -10, 21]].forEach(([x, y, z, r]) => {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), canopyMat);
      puff.position.set(x, y, z); puff.scale.set(1.15, 0.78, 1.05); wt.add(puff);
    });
    wt.position.set(-560, this.getY(-560, -210) - 2, -210); this.scene.add(wt);
    this.staticColliders.push({ x: -560, z: -210, radius: 8.5, minY: wt.position.y - 1, maxY: wt.position.y + 57, kind: 'world-tree' });

    // 2. Volcanic Obsidian Spire
    const vs = new THREE.Group();
    const sp = new THREE.Mesh(new THREE.ConeGeometry(22, 145, 7), this.mats.createStandardMaterial('basalt', 2, { emissive: 0x451205, emissiveIntensity: 0.45 }));
    sp.position.y = 70; vs.add(sp);
    const lava = new THREE.Mesh(new THREE.OctahedronGeometry(10, 0), new THREE.MeshBasicMaterial({ color: 0xff5a1a }));
    lava.position.y = 148; vs.add(lava); vs.add(new THREE.PointLight(0xff5a00, 6.0, 220, 1.2));
    vs.position.set(2950, this.getY(2950, -2450) - 4, -2450); this.scene.add(vs);
    this.staticColliders.push({ x: 2950, z: -2450, radius: 21, minY: vs.position.y - 3, maxY: vs.position.y + 144, kind: 'spire' });

    // 3. Frozen Monolith
    const fm = new THREE.Group();
    const iceMat = new THREE.MeshStandardMaterial({ color: 0xa5f3fc, emissive: 0x0284c7, emissiveIntensity: 0.65, roughness: 0.14, transparent: true, opacity: 0.88 });
    const ob = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 12, 118, 6), iceMat); ob.position.y = 58; fm.add(ob);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(18, 1.4, 8, 28), new THREE.MeshBasicMaterial({ color: 0x7dd3fc }));
    halo.rotation.x = Math.PI / 2; halo.position.y = 88; fm.add(halo);
    fm.position.set(-2750, this.getY(-2750, -2850) - 2, -2850); this.scene.add(fm);
    this.staticColliders.push({ x: -2750, z: -2850, radius: 11.5, minY: fm.position.y - 1, maxY: fm.position.y + 117, kind: 'monolith' });

    // 4. Desert Colossus
    const dc = new THREE.Group();
    const ss = this.mats.createStandardMaterial('sand', 2, { color: 0xd4b27a });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(28, 48, 16), ss); torso.position.y = 20; torso.rotation.z = 0.08; dc.add(torso);
    const head = new THREE.Mesh(new THREE.BoxGeometry(16, 18, 14), ss); head.position.set(-2, 52, 2); dc.add(head);
    const crown = new THREE.Mesh(new THREE.ConeGeometry(12, 18, 4), new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.72, roughness: 0.25 }));
    crown.position.set(-2, 68, 2); crown.rotation.y = Math.PI / 4; dc.add(crown);
    dc.position.set(2350, this.getY(2350, 2100) - 4, 2100); this.scene.add(dc);
    this.staticColliders.push({ x: 2350, z: 2100, radius: 14, minY: dc.position.y - 8, maxY: dc.position.y + 74, kind: 'colossus' });

    this._buildCoastalVessel();
  }

  installDownloadedAssets(models, animations = new Map()) {
    if (this.downloadedLandmarksInstalled || !models?.size) return;
    this.downloadedLandmarksInstalled = true;

    // A compact authored campsite makes the starter meadow use the downloaded
    // forest pack immediately. Every prop is a shared GLB prototype instance.
    const camp = new THREE.Group();
    camp.name = 'Downloaded forest camp';
    const campX = -42, campZ = 30;
    const place = (id, dx, dz, yaw = 0, scale = 1) => {
      const object = cloneEnvironmentModel(models, id);
      if (!object) return null;
      const x = campX + dx, z = campZ + dz;
      object.position.set(x, this.getY(x, z), z);
      object.rotation.y = yaw;
      object.scale.setScalar(scale);
      camp.add(object);
      return object;
    };
    place('campTent', -4.0, -1.6, -0.18, 1.25);
    const fire = place('campfire', 1.0, 0.2, 0.0, 1.0);
    place('cookingPot', 1.25, 1.65, 0.4, 0.8);
    place('bedroll', -5.4, 2.1, 0.85, 1.0);
    place('crate', 4.2, -2.3, -0.2, 0.92);
    place('crate', 5.3, -2.8, 0.35, 0.78);
    place('barrel', 6.2, 0.5, 0.4, 0.85);
    place('cart', 8.1, 3.2, -0.35, 1.0);
    place('lantern', -7.0, -5.5, 0.0, 1.05);
    place('signpost', -0.5, -8.4, 0.15, 0.95);
    place('chest', 3.0, 3.4, -0.25, 0.9);
    place('woodpile', -5.5, -3.4, 0.5, 0.9);
    place('ropeCoil', 7.1, -2.0, 0.2, 0.85);
    place('mountainBridge', -13.0, 3.2, Math.PI * 0.5, 0.95);
    if (fire) {
      const glow = new THREE.PointLight(0xff913f, 1.35, 12, 1.8);
      glow.position.set(fire.position.x, fire.position.y + 0.7, fire.position.z);
      camp.add(glow);
    }
    this.scene.add(camp);
    this.downloadedCamp = camp;
    this.staticColliders.push(
      { x: campX - 4, z: campZ - 1.6, radius: 1.9, minY: this.getY(campX - 4, campZ - 1.6), maxY: this.getY(campX - 4, campZ - 1.6) + 2.7, kind: 'camp-tent' },
      { x: campX + 8.1, z: campZ + 3.2, radius: 1.4, minY: this.getY(campX + 8.1, campZ + 3.2), maxY: this.getY(campX + 8.1, campZ + 3.2) + 2.2, kind: 'camp-cart' },
      { x: campX + 4.7, z: campZ - 2.5, radius: 0.95, minY: this.getY(campX + 4.7, campZ - 2.5), maxY: this.getY(campX + 4.7, campZ - 2.5) + 1.2, kind: 'camp-crates' },
      { x: campX + 6.2, z: campZ + 0.5, radius: 0.75, minY: this.getY(campX + 6.2, campZ + 0.5), maxY: this.getY(campX + 6.2, campZ + 0.5) + 1.5, kind: 'camp-barrel' }
    );

    const mountain = cloneEnvironmentModel(models, 'mountain');
    if (mountain) {
      const x = -3030, z = -2920, y = this.getY(x, z) - 0.5;
      mountain.position.set(x, y, z);
      mountain.scale.setScalar(1.0);
      this.scene.add(mountain);
      this.downloadedMountain = mountain;
      this.staticColliders.push({ x, z, radius: 126, minY: y - 1, maxY: y + 152, kind: 'downloaded-mountain' });
    }

    const ruinArch = cloneEnvironmentModel(models, 'ruinArch');
    if (ruinArch) {
      const x = 4750, z = -140, y = this.getY(x, z) - 0.1;
      ruinArch.position.set(x, y, z);
      ruinArch.rotation.y = 0.42;
      this.scene.add(ruinArch);
      this.downloadedRuinArch = ruinArch;
      this.staticColliders.push(
        { x: x - 2.2, z: z + 0.98, radius: 0.72, minY: y, maxY: y + 4.0, kind: 'downloaded-ruin-pillar' },
        { x: x + 2.2, z: z - 0.98, radius: 0.72, minY: y, maxY: y + 4.0, kind: 'downloaded-ruin-pillar' }
      );
    }

    // A remote low-poly PSX clearing keeps the very different sample art style
    // contained. The frozen living-room vignette is an environmental mystery,
    // not a replacement for the game's main fantasy art direction.
    const psxCamp = new THREE.Group();
    psxCamp.name = 'Lost summer camp memory';
    const psxX = 736, psxZ = -1196;
    const placePSX = (id, dx, dz, yaw = 0, scale = 1, yOffset = 0) => {
      const object = cloneEnvironmentModel(models, id);
      if (!object) return null;
      const x = psxX + dx, z = psxZ + dz;
      object.position.set(x, this.getY(x, z) + yOffset, z);
      object.rotation.y = yaw;
      object.scale.setScalar(scale);
      psxCamp.add(object);
      return object;
    };
    const playClip = (object, id, clipName) => {
      const clip = (animations.get(id) || []).find((entry) => entry.name === clipName);
      if (!object || !clip) return object;
      let mixer = this.downloadedMixerByRoot?.get(object);
      if (!mixer) {
        mixer = new THREE.AnimationMixer(object);
        (this.downloadedMixerByRoot ||= new Map()).set(object, mixer);
        (this.downloadedMixers ||= []).push(mixer);
      }
      mixer.clipAction(clip).setLoop(THREE.LoopRepeat, Infinity).play();
      return object;
    };
    const addAnimated = (id, clipName, dx, dz, yaw = 0, scale = 1, yOffset = 0) => playClip(placePSX(id, dx, dz, yaw, scale, yOffset), id, clipName);
    const psxFire = addAnimated('psxFirePit', 'Burn', 0, 0);
    playClip(psxFire, 'psxFirePit', 'Flicker');
    placePSX('psxCooler', -2.1, 0.8, 0.25);
    placePSX('psxFootlocker', 2.1, 1.1, -0.35);
    addAnimated('psxFlashlight', 'Flicker', -1.95, 0.88, 0.1, 0.72, 0.46);
    addAnimated('psxTrailSign', 'Swing', -5.0, -2.5, 0.2);
    addAnimated('psxCounselor', 'Idle', -1.1, 2.4, Math.PI);

    // The suburban sample has furniture, not a building shell. Stage its props
    // as a compact, impossible living-room fragment beside the campfire.
    placePSX('houseChair', 9.2, -3.0, Math.PI * 0.5);
    addAnimated('psxBabysitter', 'SitIdle', 9.2, -3.0, Math.PI * 0.5);
    addAnimated('houseClock', 'Tick', 12.2, -2.8, 0.15);
    addAnimated('houseLamp', 'Flicker', 10.1, -5.5, -0.2);
    const portrait = addAnimated('housePortrait', 'SwingOpen', 13.4, -5.8, 0.2);
    if (portrait) { portrait.position.y += 0.92; portrait.rotation.x = -0.12; }
    addAnimated('housePhone', 'Ring', -1.95, 0.88, 0.25, 0.85, 0.46);
    if (psxFire) {
      const glow = new THREE.PointLight(0xff6a32, 1.1, 10, 1.9);
      glow.position.set(psxFire.position.x, psxFire.position.y + 0.9, psxFire.position.z);
      psxCamp.add(glow);
    }
    this.scene.add(psxCamp);
    this.downloadedPSXCamp = psxCamp;
    this.staticColliders.push(
      { x: psxX, z: psxZ, radius: 1.15, minY: this.getY(psxX, psxZ), maxY: this.getY(psxX, psxZ) + 0.7, kind: 'psx-fire-pit' },
      { x: psxX - 2.1, z: psxZ + 0.8, radius: 0.48, minY: this.getY(psxX - 2.1, psxZ + 0.8), maxY: this.getY(psxX - 2.1, psxZ + 0.8) + 0.55, kind: 'psx-cooler' },
      { x: psxX + 2.1, z: psxZ + 1.1, radius: 0.58, minY: this.getY(psxX + 2.1, psxZ + 1.1), maxY: this.getY(psxX + 2.1, psxZ + 1.1) + 0.58, kind: 'psx-footlocker' },
      { x: psxX - 5, z: psxZ - 2.5, radius: 0.32, minY: this.getY(psxX - 5, psxZ - 2.5), maxY: this.getY(psxX - 5, psxZ - 2.5) + 2.1, kind: 'psx-trail-sign' },
      { x: psxX + 9.2, z: psxZ - 3, radius: 0.38, minY: this.getY(psxX + 9.2, psxZ - 3), maxY: this.getY(psxX + 9.2, psxZ - 3) + 1.1, kind: 'psx-chair' },
      { x: psxX + 12.2, z: psxZ - 2.8, radius: 0.32, minY: this.getY(psxX + 12.2, psxZ - 2.8), maxY: this.getY(psxX + 12.2, psxZ - 2.8) + 2.2, kind: 'psx-clock' },
      { x: psxX + 9.2, z: psxZ - 3, radius: 0.4, minY: this.getY(psxX + 9.2, psxZ - 3), maxY: this.getY(psxX + 9.2, psxZ - 3) + 1.85, kind: 'psx-sitter' }
    );
  }

  _buildCoastalVessel() {
    const ship = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x70452f, roughness: 0.76 });
    const plank = new THREE.MeshStandardMaterial({ color: 0xb17c4d, roughness: 0.83 });
    const darkWood = new THREE.MeshStandardMaterial({ color: 0x3a2a26, roughness: 0.72 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc89a54, metalness: 0.72, roughness: 0.3 });
    const rope = new THREE.MeshStandardMaterial({ color: 0x4a3b31, roughness: 0.92 });
    const sail = makeSailMaterial();
    this.sailUniforms = sail.userData.sailUniforms;
    const staticGeometryCache = new Map();
    const getStaticGeometry = (key, factory) => {
      if (!staticGeometryCache.has(key)) staticGeometryCache.set(key, factory());
      return staticGeometryCache.get(key);
    };
    const boxGeo = (w, h, d) => getStaticGeometry(`box:${w}:${h}:${d}`, () => new THREE.BoxGeometry(w, h, d));
    const cylinderGeo = (top, bottom, length, segments) => getStaticGeometry(
      `cylinder:${top}:${bottom}:${length}:${segments}`,
      () => new THREE.CylinderGeometry(top, bottom, length, segments)
    );
    const torusGeo = (radius, tube, radialSegments, tubularSegments) => getStaticGeometry(
      `torus:${radius}:${tube}:${radialSegments}:${tubularSegments}`,
      () => new THREE.TorusGeometry(radius, tube, radialSegments, tubularSegments)
    );
    const circleGeo = (radius, segments) => getStaticGeometry(`circle:${radius}:${segments}`, () => new THREE.CircleGeometry(radius, segments));
    const hull = new THREE.Mesh(makeShipHullGeometry(), wood);
    hull.castShadow = hull.receiveShadow = true; ship.add(hull);
    const addBox = (w, h, d, material, x, y, z, rz = 0) => {
      const mesh = new THREE.Mesh(boxGeo(w, h, d), material);
      mesh.position.set(x, y, z); mesh.rotation.z = rz; mesh.castShadow = mesh.receiveShadow = true; ship.add(mesh); return mesh;
    };
    const addCylinder = (radius, length, material, x, y, z, axis = 'y', segments = 10) => {
      const mesh = new THREE.Mesh(cylinderGeo(radius * 0.92, radius, length, segments), material);
      mesh.position.set(x, y, z);
      if (axis === 'x') mesh.rotation.z = Math.PI / 2;
      if (axis === 'z') mesh.rotation.x = Math.PI / 2;
      mesh.castShadow = mesh.receiveShadow = true; ship.add(mesh); return mesh;
    };
    const addRope = (points, radius = 0.055) => {
      const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, radius, 6, false), rope);
      mesh.castShadow = true; ship.add(mesh); return mesh;
    };

    const plankAlt = new THREE.MeshStandardMaterial({ color: 0x9e7046, roughness: 0.86 });
    addBox(13.2, 0.45, 53, darkWood, 0, -0.03, 0);
    for (let i = 0; i < 29; i++) {
      const z = -25.6 + i * 1.83;
      addBox(12.8, 0.12, 1.72, i % 3 ? plank : plankAlt, 0, 0.24, z);
      if (i % 4 === 1) addBox(0.11, 0.035, 0.18, brass, -5.9, 0.32, z - 0.64);
    }

    // Longitudinal hull ribs and deck railings frame the walkable silhouette.
    for (const side of [-1, 1]) {
      for (const z of [-20, -12, -4, 4, 12, 20]) {
        const width = z < -22 ? 4.8 : (z > 20 ? 4.9 : 7.1);
        addRope([[side * width, -0.1, z], [side * width * 0.83, -3.0, z], [side * width * 0.56, -6.1, z]], 0.15);
      }
      for (let i = 0; i < 10; i++) {
        const z = -21 + i * 4.7;
        addCylinder(0.15, 1.3, darkWood, side * 6.25, 0.86, z);
      }
      addCylinder(0.14, 45, wood, side * 6.25, 1.46, 1, 'z');
      addCylinder(0.13, 45, wood, side * 6.25, 1.46, 1, 'x');
    }

    // Three tapered masts carry billowed, stitched canvas and taut rigging.
    const mast = { y: 25.0, z: -1.0 };
    addCylinder(0.72, 52, wood, 0, 26, mast.z, 'y', 16);
    addCylinder(0.91, 1.2, brass, 0, 7.2, mast.z, 'y', 14);
    addCylinder(0.16, 28, wood, 0, 28, mast.z, 'z', 12);
    addCylinder(0.12, 22, wood, 0, 42, mast.z, 'z', 10);
    const mainSail = new THREE.Mesh(makeBillowedSail(25, 27), sail);
    mainSail.position.set(0, 13.5, mast.z); mainSail.castShadow = mainSail.receiveShadow = true; ship.add(mainSail);
    const upperSail = new THREE.Mesh(makeBillowedSail(19, 15), sail);
    upperSail.position.set(0, 35, mast.z); upperSail.castShadow = upperSail.receiveShadow = true; ship.add(upperSail);
    addRope([[0, 51.8, mast.z], [-6.8, 0.6, -23], [0, 0.4, -30]], 0.045);
    addRope([[0, 51.8, mast.z], [6.8, 0.6, -23], [0, 0.4, 30]], 0.045);
    addRope([[0, 33, mast.z], [-7.8, 0.6, 8], [-6.5, 0.6, 23]], 0.05);
    addRope([[0, 33, mast.z], [7.8, 0.6, 8], [6.5, 0.6, 23]], 0.05);
    addRope([[-6.3, 0.4, -20], [0, 7.5, mast.z], [6.3, 0.4, 20]], 0.04);

    // Raised aft cabin with brass portholes, a carved doorway, and short stairs.
    addBox(10.6, 4.6, 12, wood, 0, 2.45, 18.2);
    addBox(11.8, 0.42, 13.5, darkWood, 0, 4.85, 18.1);
    addBox(3.7, 3.25, 0.18, darkWood, 0, 2.2, 12.08);
    addBox(2.2, 2.7, 0.26, plank, 0, 2.05, 11.92);
    const portMat = new THREE.MeshStandardMaterial({ color: 0x77a6aa, metalness: 0.2, roughness: 0.25, emissive: 0x1e5260, emissiveIntensity: 0.18 });
    for (const x of [-3.5, 3.5]) {
      const port = new THREE.Mesh(circleGeo(0.52, 20), portMat);
      port.position.set(x, 2.8, 12.0); ship.add(port);
      const rim = new THREE.Mesh(torusGeo(0.58, 0.09, 8, 20), brass); rim.position.set(x, 2.8, 11.86); ship.add(rim);
    }
    for (let i = 0; i < 5; i++) addBox(4.3, 0.35, 1.4, plank, 0, 0.55 + i * 0.43, 10.7 + i * 1.05, -0.22);

    // Cargo, coiled line, and lanterns break up the bare deck.
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0x795338, roughness: 0.82 });
    for (const [x, z, scale] of [[-4.2, 8.5, 1], [4.3, 6.2, 0.9], [-4.4, 18, 0.8], [3.8, -17, 0.8]]) {
      const barrel = new THREE.Mesh(cylinderGeo(0.77 * scale, 0.63 * scale, 1.65 * scale, 14), barrelMat);
      barrel.position.set(x, 1.05 * scale, z); barrel.castShadow = barrel.receiveShadow = true; ship.add(barrel);
      for (const y of [0.51, 1.58]) {
        const hoop = new THREE.Mesh(torusGeo(0.67 * scale, 0.055 * scale, 6, 16), brass);
        hoop.rotation.x = Math.PI / 2; hoop.position.set(x, y * scale, z); ship.add(hoop);
      }
    }
    const lampGeo = getStaticGeometry('lampSphere', () => new THREE.SphereGeometry(0.25, 12, 8));
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xffc76a, emissive: 0xff8a32, emissiveIntensity: 0.8 });
    for (const x of [-5.0, 5.0]) {
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(x, 2.0, 12.0); ship.add(lamp);
      const light = new THREE.PointLight(0xffa43a, 1.8, 12); light.position.copy(lamp.position); ship.add(light);
    }

    // A custom compass-and-tide pennant gives the harbor a small focal point.
    addCylinder(0.09, 9, brass, 0, 52, mast.z, 'y', 8);
    const flagGeo = new THREE.BufferGeometry();
    flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([0.12, 49, mast.z, 0.12, 43, mast.z + 10, 0.12, 49, mast.z + 10], 3));
    flagGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0,1, 0,0, 1,1], 2)); flagGeo.setIndex([0,1,2]); flagGeo.computeVertexNormals();
    const flagMat = new THREE.MeshStandardMaterial({ color: 0x263f4d, roughness: 0.84, side: THREE.DoubleSide });
    const flag = new THREE.Mesh(flagGeo, flagMat); flag.castShadow = true; ship.add(flag);
    const compassRing = new THREE.Mesh(torusGeo(1.15, 0.10, 7, 20), brass);
    compassRing.rotation.y = Math.PI / 2; compassRing.position.set(0.20, 46.1, mast.z + 6.0); ship.add(compassRing);
    const compassNeedle = new THREE.Mesh(new THREE.OctahedronGeometry(0.82, 0), new THREE.MeshStandardMaterial({ color: 0xb75a3d, roughness: 0.45 }));
    compassNeedle.scale.set(0.16, 1.0, 0.60); compassNeedle.position.set(0.22, 46.1, mast.z + 6.0); ship.add(compassNeedle);

    ship.userData.gpuBatchStats = instanceRepeatedMeshes(ship, { minInstances: 2, namePrefix: 'Harbor ship' });
    ship.position.set(5200, 8.5, 0);
    ship.rotation.y = -0.18;
    this.scene.add(ship);
    this._addShipHullColliders(ship.position.x, ship.position.y, ship.position.z, ship.rotation.y, 1);

    // A half-scale dry-dock copy sits beside the starting meadow so the new
    // maritime art direction is visible without a long trip to the coast.
    const drydock = ship.clone(true);
    drydock.scale.setScalar(0.56);
    const dockY = this.getY(0, -84) + 5.4;
    drydock.position.set(0, dockY, -84);
    drydock.rotation.y = Math.PI / 2 + 0.18;
    this._addShipHullColliders(drydock.position.x, drydock.position.y, drydock.position.z, drydock.rotation.y, 0.56);
    const pierWood = new THREE.MeshStandardMaterial({ color: 0x604632, roughness: 0.9 });
    const pierPostGeo = new THREE.CylinderGeometry(0.42, 0.56, 10.2, 8);
    for (const x of [-5.1, 5.1]) for (const z of [-13.5, 13.5]) {
      const post = new THREE.Mesh(pierPostGeo, pierWood);
      post.position.set(x, -5.1, z); post.castShadow = post.receiveShadow = true; drydock.add(post);
    }
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.52, 18.5), plank);
    ramp.position.set(0, -5.6, 17.2); ramp.rotation.x = 0.52; ramp.castShadow = ramp.receiveShadow = true; drydock.add(ramp);
    const rampRailGeo = new THREE.CylinderGeometry(0.09, 0.09, 19.4, 8);
    for (const x of [-1.65, 1.65]) {
      const rail = new THREE.Mesh(rampRailGeo, darkWood);
      rail.position.set(x, -4.5, 17.2); rail.rotation.x = 0.52; rail.castShadow = true; drydock.add(rail);
    }
    drydock.userData.gpuBatchStats = instanceRepeatedMeshes(drydock, { minInstances: 2, namePrefix: 'Harbor dry-dock' });
    this.scene.add(drydock);
  }

  _addShipHullColliders(x, y, z, yaw, scale) {
    const halfLength = 29 * scale, radius = 6.8 * scale;
    const minY = y - 9.8 * scale, maxY = y + 0.5 * scale;
    const spacing = Math.max(2.5, radius * 1.35);
    const count = Math.ceil((halfLength * 2) / spacing);
    for (let i = 0; i <= count; i++) {
      const localZ = -halfLength + (i / count) * halfLength * 2;
      this.staticColliders.push({
        x: x + Math.sin(yaw) * localZ, z: z + Math.cos(yaw) * localZ,
        radius, minY, maxY, kind: 'ship-hull'
      });
    }
  }

  dressChunk(cx, cz, chunkSize, biomeKey) {
    const sx = cx * chunkSize, sz = cz * chunkSize, g = new THREE.Group();
    const grass = [], flowers = [], ferns = [], logs = [], crystals = [];
    const collisionColliders = [];
    const fCols = [0xfef08a, 0xfda4af, 0x93c5fd, 0xffffff, 0xfdba74];
    const grassCount = Math.round(126 * this.density);
    const flowerCount = Math.round(22 * this.density);

    if (['meadow', 'autumn', 'desert', 'volcanic', 'tundra'].includes(biomeKey)) {
      const densityScale = biomeKey === 'meadow' || biomeKey === 'autumn' ? 1 : (biomeKey === 'tundra' ? 0.58 : 0.36);
      for (let i = 0; i < Math.round(grassCount * densityScale); i++) {
        const wx = sx + hash(cx, cz, 100 + i) * chunkSize, wz = sz + hash(cx, cz, 200 + i) * chunkSize, wy = this.getY(wx, wz);
        if (wy > 2.0) grass.push({ x: wx, y: wy, z: wz, rot: hash(cx, cz, 300 + i) * 6.28, sc: 0.68 + hash(cx, cz, 400 + i) * 1.2 });
      }
      const fernScale = biomeKey === 'meadow' ? 1 : (biomeKey === 'autumn' ? 0.58 : 0.28);
      for (let i = 0; i < Math.round(28 * this.density * fernScale); i++) {
        const wx = sx + hash(cx, cz, 1200 + i) * chunkSize, wz = sz + hash(cx, cz, 1300 + i) * chunkSize, wy = this.getY(wx, wz);
        if (wy > 2.0) ferns.push({ x: wx, y: wy, z: wz, rot: hash(cx, cz, 1400 + i) * 6.28, sc: 0.55 + hash(cx, cz, 1500 + i) * 0.9 });
      }
      const flowerScale = biomeKey === 'meadow' ? 1 : (biomeKey === 'autumn' ? 0.72 : 0);
      for (let i = 0; i < Math.round(flowerCount * flowerScale); i++) {
        const wx = sx + hash(cx, cz, 500 + i) * chunkSize, wz = sz + hash(cx, cz, 600 + i) * chunkSize, wy = this.getY(wx, wz);
        if (wy > 2.2) flowers.push({ x: wx, y: wy, z: wz, sc: 0.8 + hash(cx, cz, 700 + i) * 0.6, col: fCols[i % fCols.length] });
      }
      if (hash(cx, cz, 901) > 0.55) { const wx = sx + 64, wz = sz + 64, wy = this.getY(wx, wz); if (wy > 2.4) logs.push({ x: wx, y: wy, z: wz, rot: hash(cx, cz, 902) * 6.28, sc: 1.0 }); }
    }
    if (biomeKey === 'volcanic' || biomeKey === 'tundra' || hash(cx, cz, 910) > 0.72) {
      for (let i = 0; i < 5; i++) {
        const wx = sx + hash(cx, cz, 810 + i) * chunkSize, wz = sz + hash(cx, cz, 820 + i) * chunkSize, wy = this.getY(wx, wz);
        if (wy > 2.0) crystals.push({ x: wx, y: wy, z: wz, rot: hash(cx, cz, 830 + i) * 6.28, sc: 0.9 + hash(cx, cz, 840 + i) * 1.1 });
      }
    }
    if ((biomeKey === 'ruins' && hash(cx, cz, 950) > 0.45) || (biomeKey === 'meadow' && hash(cx, cz, 951) > 0.82)) {
      const ax = sx + 40 + hash(cx, cz, 952) * 48, az = sz + 40 + hash(cx, cz, 953) * 48, ay = this.getY(ax, az);
      if (ay > 1.2) {
        const arch = new THREE.Group();
        [-3.2, 3.2].forEach((ox) => { const col = new THREE.Mesh(new THREE.BoxGeometry(1.1, 6.2, 1.1), this.shared.ruinMat); col.position.set(ox, 3, 0); arch.add(col); });
        const span = new THREE.Mesh(new THREE.BoxGeometry(8.2, 1.1, 1.3), this.shared.ruinMat); span.position.y = 6.2; arch.add(span);
        arch.position.set(ax, ay - 0.2, az); arch.rotation.y = hash(cx, cz, 954) * Math.PI; g.add(arch);
        for (const offsetX of [-3.2, 3.2]) collisionColliders.push({
          x: ax + Math.cos(arch.rotation.y) * offsetX, z: az - Math.sin(arch.rotation.y) * offsetX,
          radius: 0.68, minY: ay - 0.2, maxY: ay + 6.0, kind: 'ruin-pillar'
        });
      }
    }

    for (const log of logs) {
      for (const along of [-1.35, 0, 1.35]) collisionColliders.push({
        x: log.x + Math.cos(log.rot) * along * log.sc,
        z: log.z - Math.sin(log.rot) * along * log.sc,
        radius: 0.38 * log.sc, minY: log.y, maxY: log.y + 0.62 * log.sc, kind: 'fallen-log'
      });
    }
    for (const crystal of crystals) collisionColliders.push({
      x: crystal.x, z: crystal.z, radius: 0.43 * crystal.sc,
      minY: crystal.y, maxY: crystal.y + 1.72 * crystal.sc, kind: 'crystal'
    });

    const mkInst = (items, geo, mat, tintFn) => {
      if (!items.length) return;
      const im = new THREE.InstancedMesh(geo, mat, items.length);
      im.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      im.castShadow = true; im.receiveShadow = true;
      items.forEach((it, i) => {
        this.dummy.position.set(it.x, it.y, it.z); this.dummy.rotation.set(0, it.rot || 0, 0);
        this.dummy.scale.setScalar(it.sc || 1); this.dummy.updateMatrix(); im.setMatrixAt(i, this.dummy.matrix);
        if (tintFn) { tintFn(it, this.tmpColor, i); im.setColorAt(i, this.tmpColor); }
      });
      hardenInstancedMesh(im, items.length);
      g.add(im);
    };

    const grassTint = ({ meadow: 0x62c44e, autumn: 0xd99b26, desert: 0xb5a052, volcanic: 0x6c6548, tundra: 0x9bab83 })[biomeKey] || 0x62c44e;
    mkInst(grass, this.shared.grassGeo, this.shared.grassMat, (_, c, i) => c.setHex(grassTint).offsetHSL((hash(cx, cz, i + 1300) - 0.5) * 0.06, 0.04, (hash(cx, cz, i + 1700) - 0.5) * 0.14));
    mkInst(ferns, this.shared.fernGeo, this.shared.fernMat, (_, c, i) => c.setHex(biomeKey === 'autumn' ? 0x9b9b48 : 0x4d9c45).offsetHSL((hash(cx, cz, i + 1900) - 0.5) * 0.07, 0.05, (hash(cx, cz, i + 2100) - 0.5) * 0.12));
    mkInst(flowers, this.shared.flowerGeo, this.shared.flowerMat, (it, c) => c.setHex(it.col));
    mkInst(logs, this.shared.logGeo, this.shared.logMat);
    mkInst(crystals, this.shared.crystalGeo, this.shared.crystalMat, (_, c) => c.setHex(biomeKey === 'volcanic' ? 0xff7b29 : 0x38bdf8));
    g.userData.collisionColliders = collisionColliders;
    return g;
  }

  setDensity(value) { this.density = THREE.MathUtils.clamp(Number(value) || 0.25, 0.2, 1.8); }
  update(dt, windStrength = 1.0) {
    this.grassUniforms.uTime.value += dt; this.grassUniforms.uWind.value = windStrength;
    if (this.sailUniforms) this.sailUniforms.uSailTime.value += dt * windStrength;
    for (const mixer of this.downloadedMixers || []) mixer.update(dt);
  }
}
