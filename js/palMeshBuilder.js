import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { ELEMENT_META } from '../data/palRegistry.js';
import { createPBRMaterial, updateScrollingTextures } from './proceduralMaterials.js';

const gltfLoader = new GLTFLoader();
const glbCache = new Map();

function resolveModelURL(path) {
  const base = import.meta.env.BASE_URL || '/';
  return `${base.endsWith('/') ? base : `${base}/`}${String(path).replace(/^\/+/, '')}`;
}

function loadGLTF(path) {
  if (!glbCache.has(path)) {
    const promise = new Promise((resolve) => {
      gltfLoader.load(resolveModelURL(path), resolve, undefined, () => resolve(null));
    });
    glbCache.set(path, promise);
  }
  return glbCache.get(path);
}

function applyGLTFToRig(rig, gltf) {
  if (!gltf || rig.isGLB) return;
  const model = cloneSkeleton(gltf.scene);
  const glbMaterials = new Set();
  model.traverse((part) => {
    if (!part.isMesh) return;
    part.castShadow = part.receiveShadow = true;
    for (const material of (Array.isArray(part.material) ? part.material : [part.material])) {
      if (material?.emissiveMap) { material.userData.scrollTexture = material.emissiveMap; glbMaterials.add(material); }
    }
  });
  while (rig.root.children.length) rig.root.remove(rig.root.children[0]);
  rig.root.add(model);
  rig.mixer = new THREE.AnimationMixer(model);
  for (const clip of gltf.animations || []) rig.actions[clip.name.toLowerCase()] = rig.mixer.clipAction(clip);
  rig.glbMaterials = [...glbMaterials];
  const idle = Object.keys(rig.actions).find((name) => /idle|stand/.test(name)) || Object.keys(rig.actions)[0];
  if (idle) {
    rig.actions[idle].play();
    rig.activeActionName = idle;
  }
  rig.isGLB = true;
}

function createElementMat(hex, element, isAccent = false) {
  const meta = ELEMENT_META[element] || ELEMENT_META.Neutral;
  const isIce = element === 'Ice', isGlow = element === 'Fire' || element === 'Dragon';
  return createPBRMaterial(new THREE.Color(hex), {
    style: isAccent ? 'scales' : 'organic',
    roughness: isAccent ? Math.max(0.12, meta.rough - 0.18) : meta.rough,
    metalness: isAccent ? Math.min(0.85, meta.metal + 0.25) : meta.metal,
    emissive: isAccent || isGlow ? meta.emissive : 0x000000,
    emissiveIntensity: isAccent ? 0.95 : (isGlow ? 0.14 : 0),
    animatedGlow: isAccent || isGlow,
    transparent: isIce && isAccent,
    opacity: isIce && isAccent ? 0.82 : 1.0
  });
}

function makeLatheTorso(r, len) {
  return new THREE.LatheGeometry([
    new THREE.Vector2(0.01, -len * 0.5), new THREE.Vector2(r * 0.72, -len * 0.34),
    new THREE.Vector2(r, -len * 0.04), new THREE.Vector2(r * 0.92, len * 0.28),
    new THREE.Vector2(r * 0.58, len * 0.46), new THREE.Vector2(0.01, len * 0.5)
  ], 28);
}

function makeExtrudedWing(span = 1.25, chord = 0.65) {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.quadraticCurveTo(span * 0.45, chord * 0.72, span, chord * 0.18);
  s.lineTo(span * 0.72, -chord * 0.22); s.quadraticCurveTo(span * 0.35, -chord * 0.08, 0, -chord * 0.32); s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
}

function makeTube(pts, r = 0.12, segs = 12) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]))), segs, r, 8, false);
}

function buildProceduralRig(palDef, isAlpha = false) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pMat = createElementMat(palDef.palette.primary, palDef.element, false);
  const sMat = createElementMat(palDef.palette.secondary, palDef.element, false);
  const aMat = createElementMat(palDef.palette.accent, palDef.element, true);
  const scrollMaterials = [pMat, sMat, aMat];
  const joints = { body, head: null, limbs: [], wings: [], tail: null, aura: null };
  const arch = palDef.bodyArchetype;
  const isHeavy = arch === 'quadruped-heavy' || arch === 'golem';
  const r = isHeavy ? 0.68 : (arch === 'floating' ? 0.54 : 0.46);
  const len = arch === 'serpent' ? 1.85 : (arch.startsWith('quadruped') ? 1.38 : 1.05);

  const torso = new THREE.Mesh(makeLatheTorso(r, len), pMat);
  if (arch.startsWith('quadruped') || arch === 'serpent') { torso.rotation.x = Math.PI / 2; torso.position.y = isHeavy ? 0.96 : 0.72; }
  else torso.position.y = arch === 'floating' ? 1.35 : 0.98;
  torso.castShadow = torso.receiveShadow = true; body.add(torso);

  const chest = new THREE.Mesh(new THREE.IcosahedronGeometry(r * 0.68, 2), sMat);
  chest.position.set(0, torso.position.y + (arch === 'floating' ? 0 : 0.08), arch === 'biped' || arch === 'golem' ? r * 0.52 : len * 0.34);
  chest.scale.set(1.08, 0.85, 0.78); chest.castShadow = chest.receiveShadow = true; body.add(chest);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.31, 20, 14), sMat);
  belly.position.set(0, torso.position.y - (arch.startsWith('quadruped') ? 0.12 : 0.02), arch.startsWith('quadruped') || arch === 'serpent' ? 0.38 : 0.42);
  belly.scale.set(0.8, 0.58, 0.42); belly.castShadow = true; body.add(belly);

  const head = new THREE.Group();
  head.position.set(0, arch === 'biped' || arch === 'golem' ? 1.72 : (arch === 'floating' ? 1.56 : torso.position.y + 0.38), arch.startsWith('quadruped') || arch === 'serpent' ? len * 0.48 : 0.14);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(arch === 'golem' ? 0.46 : 0.36, 24, 18), arch === 'golem' ? sMat : pMat);
  skull.scale.set(1.08, 0.92, 1.04); skull.castShadow = true; head.add(skull);

  if (arch === 'avian') {
    const bk = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.42, 6), aMat); bk.rotation.x = Math.PI / 2; bk.position.set(0, -0.02, 0.46); head.add(bk);
  } else {
    const sn = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), sMat); sn.scale.set(1.12, 0.72, 1.25); sn.position.set(0, -0.08, 0.34); head.add(sn);
    const noseMat = new THREE.MeshStandardMaterial({ color: 0x241b20, roughness: 0.42 });
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), noseMat); nose.scale.set(1.25, 0.68, 0.82); nose.position.set(0, -0.075, 0.565); head.add(nose);
  }

  const scleraMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.1 });
  const irisMat = new THREE.MeshStandardMaterial({ color: ELEMENT_META[palDef.element]?.hex || 0x38bdf8, roughness: 0.28, metalness: 0.12, emissive: ELEMENT_META[palDef.element]?.emissive || 0x000000, emissiveIntensity: 0.12 });
  const pupilMat = new THREE.MeshBasicMaterial({ color: isAlpha ? 0xff2a55 : 0x0f172a });
  const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  [-1, 1].forEach((side) => {
    const hornLength = arch === 'golem' ? 0.8 : (palDef.tier >= 3 || isAlpha ? 0.7 : 0.5);
    const horn = new THREE.Mesh(makeTube([[side * 0.18, 0.22, 0.05], [side * 0.34, 0.48, -0.06], [side * 0.26, hornLength, -0.22]], arch === 'golem' ? 0.095 : 0.065, 10), palDef.tier >= 3 || isAlpha ? aMat : sMat);
    horn.castShadow = true; head.add(horn);
    const sc = new THREE.Mesh(new THREE.SphereGeometry(0.092, 16, 12), scleraMat); sc.scale.set(1.08, 0.95, 0.7); sc.position.set(side * 0.16, 0.06, 0.29); head.add(sc);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.061, 14, 10), irisMat); iris.scale.z = 0.6; iris.position.set(side * 0.16, 0.06, 0.342); head.add(iris);
    const pu = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), pupilMat); pu.position.set(side * 0.16, 0.06, 0.368); head.add(pu);
    const sh = new THREE.Mesh(new THREE.SphereGeometry(0.021, 8, 6), shineMat); sh.position.set(side * 0.142, 0.083, 0.39); head.add(sh);

    if (arch !== 'avian') {
      const earMat = palDef.tier >= 3 ? aMat : sMat;
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.12, arch === 'golem' ? 0.28 : 0.42, 9), earMat);
      ear.position.set(side * 0.25, 0.31, -0.035); ear.rotation.z = -side * 0.22; ear.rotation.x = -0.12; ear.castShadow = true; head.add(ear);
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.13, 4, 8), sMat);
      brow.position.set(side * 0.16, 0.17, 0.31); brow.rotation.z = -side * 0.12; head.add(brow);
    }
  });
  body.add(head); joints.head = head;

  if (arch.startsWith('quadruped')) {
    const lh = isHeavy ? 0.72 : 0.56, lr = isHeavy ? 0.16 : 0.1, ox = isHeavy ? 0.42 : 0.26;
    [[-ox, 0.44], [ox, 0.44], [-ox, -0.44], [ox, -0.44]].forEach(([lx, lz]) => {
      const p = new THREE.Group(); p.position.set(lx, torso.position.y - 0.18, lz);
      const l = new THREE.Mesh(new THREE.CapsuleGeometry(lr, lh * 0.55, 5, 8), sMat); l.position.y = -lh * 0.48; l.castShadow = true; p.add(l);
      const paw = new THREE.Mesh(new THREE.SphereGeometry(lr * 1.42, 12, 8), aMat); paw.scale.set(1.2, 0.48, 1.55); paw.position.set(0, -lh * 0.91, 0.06); p.add(paw);
      body.add(p); joints.limbs.push(p);
    });
  } else if (arch === 'biped' || arch === 'golem') {
    const ar = arch === 'golem' ? 0.24 : 0.11;
    [-1, 1].forEach((side) => {
      const ap = new THREE.Group(); ap.position.set(side * (r + 0.22), 1.32, 0.05);
      const a = new THREE.Mesh(new THREE.CapsuleGeometry(ar, 0.58, 5, 8), arch === 'golem' ? pMat : sMat); a.position.y = -0.36; a.castShadow = true; ap.add(a);
      body.add(ap); joints.limbs.push(ap);
      const lp = new THREE.Group(); lp.position.set(side * r * 0.52, 0.68, 0);
      const l = new THREE.Mesh(new THREE.CapsuleGeometry(ar * 0.9, 0.42, 5, 8), sMat); l.position.y = -0.32; l.castShadow = true; lp.add(l);
      body.add(lp); joints.limbs.push(lp);
    });
  }

  const ridgeCount = arch === 'serpent' ? 7 : (isHeavy || arch === 'golem' ? 4 : 3);
  for (let i = 0; i < ridgeCount; i++) {
    const z = arch === 'serpent' ? 0.48 - i * 0.3 : 0.32 - i * 0.25;
    const ridge = new THREE.Mesh(new THREE.ConeGeometry(isHeavy ? 0.16 : 0.105, isHeavy ? 0.43 : 0.28, 7), i % 2 ? aMat : sMat);
    ridge.position.set(0, torso.position.y + (arch === 'biped' || arch === 'golem' ? 0.38 : 0.32), z);
    ridge.castShadow = true; body.add(ridge);
  }

  if (arch === 'avian' || arch === 'floating' || (palDef.element === 'Dragon' && palDef.tier >= 3)) {
    const wg = makeExtrudedWing(arch === 'avian' ? 1.45 : 0.95, 0.72);
    [-1, 1].forEach((side) => {
      const wp = new THREE.Group(); wp.position.set(side * r * 0.75, torso.position.y + 0.24, -0.05);
      const w = new THREE.Mesh(wg, palDef.tier >= 4 ? aMat : sMat); if (side === -1) w.scale.x = -1; w.castShadow = true;
      wp.add(w); body.add(wp); joints.wings.push(wp);
    });
  }

  if (arch !== 'golem') {
    const tl = arch === 'serpent' ? 1.85 : 1.05;
    const tg = new THREE.Group(); tg.position.set(0, torso.position.y - 0.05, -len * 0.42);
    const tm = new THREE.Mesh(makeTube([[0,0,0],[0.12,0.14,-tl*0.48],[-0.08,0.42,-tl]], arch === 'serpent' ? 0.18 : 0.11, 12), sMat);
    tm.castShadow = true; tg.add(tm);
    const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), aMat); tip.position.set(-0.08, 0.42, -tl); tg.add(tip);
    body.add(tg); joints.tail = tg;
  }

  if (isAlpha || palDef.tier >= 5) {
    const aura = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.65, 0.05, 6, 28), new THREE.MeshBasicMaterial({ color: isAlpha ? 0xff2a55 : ELEMENT_META[palDef.element].emissive }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.25; aura.add(ring);
    aura.add(new THREE.PointLight(isAlpha ? 0xff3b5c : ELEMENT_META[palDef.element].emissive, 2.2, 12));
    root.add(aura); joints.aura = aura;
  }

  root.scale.setScalar(palDef.scale || 1);
  return {
    root, mixer: null, actions: {}, joints, isGLB: false,
    baseScale: root.scale.x, captureBlend: 0,
    update(dt, time, isMoving = false, actionOverride = null) {
      const captureTarget = actionOverride === 'capture' ? 1 : 0;
      this.captureBlend += (captureTarget - this.captureBlend) * Math.min(1, dt * 10);
      const pulse = actionOverride === 'capture' ? 1 + Math.sin(time * 22) * 0.025 : 1;
      const captureSquash = this.captureBlend * 0.22;
      root.scale.set(this.baseScale * pulse, this.baseScale * (1 - captureSquash), this.baseScale * pulse);
      if (this.mixer) {
        const flightArchetype = arch === 'avian' || arch === 'floating';
        const desiredName = actionOverride && this.actions[actionOverride] ? actionOverride : (isMoving && flightArchetype ? 'fly' : (isMoving ? 'walk' : 'idle'));
        const nextName = this.actions[desiredName] ? desiredName :
          (this.actions[isMoving ? 'run' : 'idle'] ? (isMoving ? 'run' : 'idle') : this.activeActionName);
        const next = this.actions[nextName];
        if (next && nextName !== this.activeActionName) {
          const current = this.actions[this.activeActionName];
          const oneShot = nextName.startsWith('attack');
          next.setLoop(oneShot ? THREE.LoopOnce : THREE.LoopRepeat, oneShot ? 1 : Infinity);
          next.clampWhenFinished = oneShot;
          next.reset().fadeIn(0.18).play();
          if (current) current.fadeOut(0.14);
          this.activeActionName = nextName;
        }
        updateScrollingTextures(this.glbMaterials || [], time);
        this.mixer.update(dt);
        const telegraph = actionOverride === 'attacktelegraph';
        const hit = actionOverride === 'hit';
        root.rotation.z = (telegraph ? 0.12 : 0) + (hit ? -0.16 : 0);
        return;
      }
      const f = isMoving ? 10 : 2.8;
      joints.body.position.y = (arch === 'floating' ? 0.25 : 0) + Math.abs(Math.sin(time * f)) * (isMoving ? 0.12 : 0.04);
      const striking = Boolean(actionOverride?.startsWith('attack'));
      const telegraph = actionOverride === 'attacktelegraph';
      const hit = actionOverride === 'hit';
      const capture = actionOverride === 'capture';
      joints.body.rotation.x = striking && !telegraph ? -0.34 * Math.sin(time * 13) : (telegraph ? -0.2 : (hit ? 0.28 : joints.body.rotation.x * 0.82));
      if (joints.head) joints.head.rotation.x = striking && !telegraph ? 0.22 * Math.sin(time * 13) : (telegraph ? 0.14 : (hit ? -0.2 : joints.head.rotation.x * 0.82));
      for (let i = 0; i < joints.limbs.length; i++) {
        const limb = joints.limbs[i];
        const sign = i % 2 === 0 ? 1 : -1;
        limb.rotation.x = striking && !telegraph ? Math.sin(time * 13) * 0.7 * sign :
          (telegraph ? -0.26 * sign : (hit ? 0.22 * sign : (capture ? -0.12 * sign : (isMoving ? Math.sin(time * f) * 0.48 * sign : limb.rotation.x * 0.85))));
      }
      for (let i = 0; i < joints.wings.length; i++) {
        joints.wings[i].rotation.z = (i === 0 ? -1 : 1) * Math.sin(time * (arch === 'avian' ? 9 : 4.5)) * 0.55;
      }
      if (joints.tail) joints.tail.rotation.y = capture ? Math.sin(time * 15) * 0.55 : Math.sin(time * (isMoving ? 9 : 3.8)) * 0.34;
      if (joints.aura) joints.aura.rotation.y += dt * 1.6;
      updateScrollingTextures(scrollMaterials, time);
    }
  };
}

export function buildPalRig(palDef, { isAlpha = false, scaleOverride = 1.0 } = {}) {
  const rig = buildProceduralRig(palDef, isAlpha);
  rig.root.scale.multiplyScalar(scaleOverride);
  rig.baseScale = rig.root.scale.x;
  if (palDef.modelPath) loadGLTF(palDef.modelPath).then((gltf) => applyGLTFToRig(rig, gltf));
  return rig;
}
