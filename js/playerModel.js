import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createPBRMaterial, updateScrollingTextures } from './proceduralMaterials.js';
import { glbArmorTierFromNodeName, glbWeaponIdFromNodeName, isGlbGliderNodeName } from './modelNodeMapping.js';
import { disposeObject3DResources } from './modelResourceCleanup.js';

const gltfLoader = new GLTFLoader();
const damp = (cur, tgt, l, dt) => THREE.MathUtils.lerp(cur, tgt, 1 - Math.exp(-l * dt));
// The models are intentionally replaceable at stable public paths. A per-page
// token prevents browsers from retaining the previous GLB after a file swap.
const MODEL_CACHE_TOKEN = Date.now().toString(36);
const resolveModelURL = (path) => {
  const base = import.meta.env.BASE_URL || '/';
  const url = `${base.endsWith('/') ? base : `${base}/`}${String(path).replace(/^\/+/, '')}`;
  return `${url}${url.includes('?') ? '&' : '?'}v=${MODEL_CACHE_TOKEN}`;
};

function makeLatheTorso() {
  return new THREE.LatheGeometry([
    new THREE.Vector2(0.01, 0), new THREE.Vector2(0.19, 0.04), new THREE.Vector2(0.16, 0.24),
    new THREE.Vector2(0.24, 0.48), new THREE.Vector2(0.22, 0.62), new THREE.Vector2(0.09, 0.68)
  ], 24);
}

function makePanelGeometry(panels) {
  const positions = [], indices = [];
  for (const points of panels) {
    const start = positions.length / 3;
    points.forEach((p) => positions.push(...p));
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3,
      start + 2, start + 1, start, start + 3, start + 2, start);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  return geometry;
}

function makeGliderCanopy() {
  const s = new THREE.Shape();
  s.moveTo(0, 0.52); s.quadraticCurveTo(0.85, 0.42, 1.58, -0.18); s.quadraticCurveTo(0.82, -0.45, 0, -0.16);
  s.quadraticCurveTo(-0.82, -0.45, -1.58, -0.18); s.quadraticCurveTo(-0.85, 0.42, 0, 0.52);
  return new THREE.ExtrudeGeometry(s, { depth: 0.045, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.02, bevelSegments: 2 }).rotateX(Math.PI / 2);
}

export class PlayerModel {
  constructor(options = {}) {
    this.modelPath = options.modelPath === null ? null : (options.modelPath ?? '/models/luffy.glb');
    this.root = new THREE.Group();
    this.mats = {
      skin:    createPBRMaterial(0xf1c29b, { style: 'skin', roughness: 0.62 }),
      fabric:  createPBRMaterial(0x172b43, { style: 'cloth', roughness: 0.82 }),
      accent:  createPBRMaterial(0xa44232, { style: 'cloth', roughness: 0.74 }),
      pants:   createPBRMaterial(0x34313b, { style: 'cloth', roughness: 0.88 }),
      leather: createPBRMaterial(0x563522, { style: 'leather', roughness: 0.62, metalness: 0.08 }),
      canvas:  createPBRMaterial(0xb79a68, { style: 'cloth', roughness: 0.85 }),
      shirt:   createPBRMaterial(0xe9dfca, { style: 'cloth', roughness: 0.9 }),
      brass:   createPBRMaterial(0xd9a84e, { style: 'metal', roughness: 0.28, metalness: 0.82 }),
      steel:   createPBRMaterial(0xaab4c0, { style: 'metal', roughness: 0.26, metalness: 0.84 }),
      crystal: createPBRMaterial(0x38bdf8, { style: 'scales', roughness: 0.16, metalness: 0.45, emissive: 0x0284c7, emissiveIntensity: 0.85, animatedGlow: true }),
      hair:    createPBRMaterial(0x8e4738, { style: 'leather', roughness: 0.78 })
    };
    this.materialList = Object.values(this.mats);

    this.isGLB = false; this.mixer = null; this.actions = {}; this.activeActionName = '';
    this.glbWeapons = {}; this.glbArmor = {}; this.glbMaterials = {}; this.glbMuzzle = null;
    this.glbRoot = null; this.glbMotionRoot = null; this.glbRightHand = null; this._glbRequestId = 0;
    this.time = 0; this.actionOverlay = null; this.actionTimer = 0; this.actionDuration = 0.35;
    this.rollTimer = 0; this.rollDuration = 0.48; this.recoilAmount = 0;
    this.equippedWeapon = 'pickaxe_stone'; this.armorTier = 0;

    this._buildRig(); this._buildWeapons(); this._buildArmor();
    this.setWeapon(this.equippedWeapon); this.setArmorTier(0);
    if (this.modelPath) this._tryLoadGLB(this.modelPath);
  }

  _buildRig() {
    this.proceduralRoot = new THREE.Group(); this.root.add(this.proceduralRoot);
    this.pelvis = new THREE.Group(); this.pelvis.position.y = 0.88; this.proceduralRoot.add(this.pelvis);
    const hip = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.12, 6, 10), this.mats.pants);
    hip.rotation.z = Math.PI / 2; hip.scale.set(0.82, 1, 0.82); hip.castShadow = true; this.pelvis.add(hip);
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.215, 0.085, 14), this.mats.leather); belt.position.y = 0.08; this.pelvis.add(belt);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.06), this.mats.brass); buckle.position.set(0, 0.08, 0.205); this.pelvis.add(buckle);

    this.spine = new THREE.Group(); this.spine.position.y = 0.08; this.pelvis.add(this.spine);
    const torso = new THREE.Mesh(makeLatheTorso(), this.mats.fabric); torso.castShadow = torso.receiveShadow = true; this.spine.add(torso);
    const shirt = new THREE.Mesh(new THREE.SphereGeometry(0.24, 20, 14), this.mats.shirt);
    shirt.scale.set(0.74, 1.15, 0.32); shirt.position.set(0, 0.33, 0.205); shirt.castShadow = true; this.spine.add(shirt);
    const coat = new THREE.Mesh(makePanelGeometry([
      [[-0.20,0.37,-0.12],[-0.36,0.29,-0.18],[-0.40,-0.72,-0.12],[-0.13,-0.58,-0.16]],
      [[0.20,0.37,-0.12],[0.36,0.29,-0.18],[0.32,-0.62,-0.12],[0.10,-0.58,-0.16]],
      [[-0.27,0.61,0.14],[-0.04,0.39,0.24],[-0.12,0.12,0.22],[-0.32,0.35,0.15]],
      [[0.27,0.61,0.14],[0.04,0.39,0.24],[0.12,0.12,0.22],[0.32,0.35,0.15]]
    ]), this.mats.fabric);
    coat.castShadow = coat.receiveShadow = true; this.spine.add(coat);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.062, 8, 16), this.mats.accent); collar.rotation.x = Math.PI / 2; collar.position.y = 0.62; this.spine.add(collar);

    // Layered explorer harness, shoulder plates, and visible stitching give the
    // default fallback model a finished outfit even when external GLBs are absent.
    [-1, 1].forEach((side) => {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.53, 0.035), this.mats.leather);
      strap.position.set(side * 0.105, 0.34, 0.198); strap.rotation.z = side * 0.2; strap.castShadow = true; this.spine.add(strap);
      const stitch = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.37, 0.012), this.mats.brass);
      stitch.position.set(side * 0.105, 0.34, 0.219); stitch.rotation.z = side * 0.2; this.spine.add(stitch);
      const shoulderPlate = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), this.mats.fabric);
      shoulderPlate.scale.set(1.22, 0.68, 1.06); shoulderPlate.position.set(side * 0.29, 0.54, 0.005); shoulderPlate.castShadow = true; this.spine.add(shoulderPlate);
      const plateBolt = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), this.mats.brass);
      plateBolt.position.set(side * 0.29, 0.57, 0.124); this.spine.add(plateBolt);
    });
    const chestClasp = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 1), this.mats.crystal);
    chestClasp.position.set(0, 0.42, 0.235); chestClasp.rotation.set(0.15, 0, 0.2); this.spine.add(chestClasp);

    this.scarfChain = []; let pS = this.spine;
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group(); seg.position.set(i === 0 ? 0.06 : 0, i === 0 ? 0.59 : -0.06, i === 0 ? -0.17 : -0.24);
      const cl = new THREE.Mesh(new THREE.BoxGeometry(0.15 - i * 0.02, 0.038, 0.28 - i * 0.03), this.mats.accent);
      cl.position.set(0, -0.03, -0.12); cl.castShadow = true; seg.add(cl); pS.add(seg); this.scarfChain.push(seg); pS = seg;
    }

    this.backpack = new THREE.Group(); this.backpack.position.set(-0.20, 0.18, -0.22);
    const pack = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.24, 6, 10), this.mats.leather); pack.scale.set(0.82, 0.76, 0.52); pack.castShadow = true; this.backpack.add(pack);
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.46, 10), this.mats.canvas); roll.scale.setScalar(0.72); roll.rotation.z = Math.PI / 2; roll.position.y = 0.20; this.backpack.add(roll);
    this.holsterSphere = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), this.mats.crystal); this.holsterSphere.position.set(0.24, -0.04, 0.02); this.backpack.add(this.holsterSphere);
    this.holsterTool = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.62, 6), this.mats.leather); this.holsterTool.position.set(-0.22, 0.06, -0.02); this.holsterTool.rotation.z = 0.25; this.backpack.add(this.holsterTool);
    this.spine.add(this.backpack);
    const sheath = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.065, 0.84, 9), this.mats.leather);
    sheath.position.set(0.26, 0.08, -0.20); sheath.rotation.z = -0.28; sheath.rotation.x = -0.18; sheath.castShadow = true; this.spine.add(sheath);
    const sheathGuard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.06), this.mats.brass);
    sheathGuard.position.set(0.23, 0.42, -0.18); sheathGuard.rotation.z = -0.28; this.spine.add(sheathGuard);

    this.head = new THREE.Group(); this.head.position.y = 0.72; this.spine.add(this.head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.225, 24, 18), this.mats.skin); skull.position.y = 0.18; skull.castShadow = true; this.head.add(skull);
    const earMat = new THREE.MeshStandardMaterial({ color: 0xe5ac8d, roughness: 0.72 });
    [-1, 1].forEach((side) => { const ear = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), earMat); ear.scale.set(0.68, 1.1, 0.5); ear.position.set(side * 0.218, 0.18, 0.035); this.head.add(ear); });
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.238, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.66), this.mats.hair); hair.position.set(0, 0.21, -0.02); hair.rotation.x = -0.18; this.head.add(hair);
    [-1, 1].forEach((side) => {
      const lock = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.14, 5, 8), this.mats.hair);
      lock.position.set(side * 0.16, 0.16, 0.08); lock.rotation.z = side * -0.28; this.head.add(lock);
    });
    const headband = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.035, 7, 24), this.mats.accent);
    headband.rotation.x = Math.PI / 2; headband.position.set(0, 0.30, 0.015); this.head.add(headband);
    const bandBadge = new THREE.Mesh(new THREE.OctahedronGeometry(0.047, 0), this.mats.brass);
    bandBadge.position.set(0, 0.30, 0.215); this.head.add(bandBadge);
    const eyeS = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1 }), eyeP = new THREE.MeshBasicMaterial({ color: 0x0f172a });
    [-1, 1].forEach((s) => {
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.07, 4, 7), this.mats.hair); brow.position.set(s * 0.085, 0.215, 0.188); brow.rotation.z = -s * 0.12; this.head.add(brow);
      const sc = new THREE.Mesh(new THREE.SphereGeometry(0.044, 14, 10), eyeS); sc.position.set(s * 0.086, 0.165, 0.192); this.head.add(sc);
      const pu = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 8), eyeP); pu.position.set(s * 0.086, 0.165, 0.222); this.head.add(pu);
    });
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.027, 12, 8), earMat); nose.scale.set(1, 0.85, 0.8); nose.position.set(0, 0.13, 0.22); this.head.add(nose);

    const mkArm = (s) => {
      const shoulder = new THREE.Group(); shoulder.position.set(s * 0.295, 0.55, 0);
      const u = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.22, 5, 8), this.mats.fabric); u.position.y = -0.15; u.castShadow = true; shoulder.add(u);
      const elbow = new THREE.Group(); elbow.position.y = -0.3;
      const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.2, 5, 8), this.mats.leather); f.position.y = -0.14; f.castShadow = true; elbow.add(f);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.018, 7, 14), this.mats.brass); cuff.position.y = -0.055; elbow.add(cuff);
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.066, 8, 8), this.mats.skin); h.position.y = -0.28; elbow.add(h);
      shoulder.add(elbow); this.spine.add(shoulder); return { shoulder, elbow, hand: h };
    };
    this.leftArm = mkArm(-1); this.rightArm = mkArm(1);
    this.weaponMount = new THREE.Group(); this.weaponMount.position.set(0, -0.28, 0.06); this.rightArm.elbow.add(this.weaponMount);

    const mkLeg = (s) => {
      const hip = new THREE.Group(); hip.position.set(s * 0.125, -0.02, 0);
      const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.26, 5, 8), this.mats.pants); th.position.y = -0.2; th.castShadow = true; hip.add(th);
      const knee = new THREE.Group(); knee.position.y = -0.4;
      const sh = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.24, 5, 8), this.mats.leather); sh.position.y = -0.18; sh.castShadow = true; knee.add(sh);
      const kneePlate = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 9), this.mats.steel); kneePlate.scale.set(0.92, 0.8, 0.46); kneePlate.position.set(0, -0.025, 0.066); kneePlate.castShadow = true; knee.add(kneePlate);
      const bt = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.25), this.mats.leather); bt.position.set(0, -0.36, 0.045); bt.castShadow = true; knee.add(bt);
      hip.add(knee); this.pelvis.add(hip); return { hip, knee };
    };
    this.leftLeg = mkLeg(-1); this.rightLeg = mkLeg(1);

    this.gliderGroup = new THREE.Group(); this.gliderGroup.position.set(0, 1.18, -0.05);
    this.gliderGroup.add(new THREE.Mesh(makeGliderCanopy(), this.mats.canvas));
    this.gliderGroup.visible = false; this.spine.add(this.gliderGroup);
  }

  _buildWeapons() {
    this.weapons = {};
    const mkPick = (mat) => {
      const g = new THREE.Group();
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.032, 0.92, 7), this.mats.leather); s.rotation.x = Math.PI / 2; s.position.z = 0.28; g.add(s);
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.09, 0.12), mat); h.position.z = 0.7; g.add(h); return g;
    };
    this.weapons.pickaxe_stone = mkPick(new THREE.MeshStandardMaterial({ color: 0x7d8590, roughness: 0.85 }));
    this.weapons.pickaxe_iron = mkPick(this.mats.steel);

    const spear = new THREE.Group();
    const ss = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 1.58, 7), this.mats.leather); ss.rotation.x = Math.PI / 2; ss.position.z = 0.45; spear.add(ss);
    const sb = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.46, 4), this.mats.crystal); sb.rotation.x = Math.PI / 2; sb.position.z = 1.44; spear.add(sb);
    this.weapons.spear = spear;

    const musket = new THREE.Group();
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.58), this.mats.leather); st.position.set(0, -0.02, 0.14); musket.add(st);
    const br = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.048, 1.18, 8), this.mats.brass); br.rotation.x = Math.PI / 2; br.position.set(0, 0.04, 0.68); musket.add(br);
    this.weapons.musket = musket;

    this.weapons.sphere = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), this.mats.crystal);
    this.weapons.mega_sphere = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), new THREE.MeshStandardMaterial({ color: 0xc084fc, emissive: 0x9333ea, emissiveIntensity: 0.9 }));
    Object.values(this.weapons).forEach((m) => { m.visible = false; this.weaponMount.add(m); });
  }

  _buildArmor() {
    this.armorGroups = { tier1: new THREE.Group(), tier2: new THREE.Group(), tier3: new THREE.Group() };
    [-1, 1].forEach((s) => { const p = new THREE.Mesh(new THREE.SphereGeometry(0.115, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.6), this.mats.leather); p.position.set(s * 0.28, 0.56, 0); this.armorGroups.tier1.add(p); });
    const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.34, 0.12), this.mats.steel); t2.position.set(0, 0.38, 0.16); this.armorGroups.tier2.add(t2);
    const t3 = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.38, 0.14), this.mats.brass); t3.position.set(0, 0.39, 0.17); this.armorGroups.tier3.add(t3);
    Object.values(this.armorGroups).forEach((g) => { g.visible = false; this.spine.add(g); });
  }

  _tryLoadGLB(path) {
    const requestId = ++this._glbRequestId;
    gltfLoader.load(resolveModelURL(path), (gltf) => {
      if (requestId !== this._glbRequestId) { disposeObject3DResources(gltf.scene); return; }
      const m = gltf.scene;
      let hasRenderableMesh = false;
      m.traverse((node) => { if (node.isMesh && node.geometry?.attributes?.position) hasRenderableMesh = true; });
      if (!hasRenderableMesh) {
        console.warn(`Character model has no renderable meshes (${path}); keeping the procedural fallback.`);
        disposeObject3DResources(m);
        return;
      }

      // User supplied GLBs may be unrigged. Accept them anyway: the outer
      // motion group supplies a light locomotion/impact pass in that case.
      // Normalize scale and feet height so a centered two-meter scan lands on
      // the game floor when the player root is at ground level.
      m.updateMatrixWorld(true);
      const sourceBounds = new THREE.Box3().setFromObject(m);
      const sourceHeight = sourceBounds.getSize(new THREE.Vector3()).y;
      if (Number.isFinite(sourceHeight) && sourceHeight > 0.001) {
        m.scale.multiplyScalar(1.9 / sourceHeight);
        m.updateMatrixWorld(true);
        const fittedBounds = new THREE.Box3().setFromObject(m);
        m.position.y -= fittedBounds.min.y;
        m.updateMatrixWorld(true);
      }

      this.proceduralRoot.visible = false;
      this.glbRoot = m;
      this.glbMotionRoot = new THREE.Group();
      this.glbMotionRoot.name = 'CharacterMotionRoot';
      this.root.add(this.glbMotionRoot);
      this.glbMotionRoot.add(m);
      m.traverse((ch) => {
        if (ch.isMesh) ch.castShadow = ch.receiveShadow = true;
        if (ch.isBone && /^(hand[._]r|right[._ ]?hand|hand_r)$/i.test(ch.name)) this.glbRightHand = ch;
      });
      m.traverse((ch) => {
        const weaponId = glbWeaponIdFromNodeName(ch.name);
        const armorTier = glbArmorTierFromNodeName(ch.name);
        if (weaponId) this.glbWeapons[weaponId] = ch;
        else if (armorTier !== null) this.glbArmor[armorTier] = ch;
        else if (isGlbGliderNodeName(ch.name)) this.glbGlider = ch;
        else if (ch.name === 'Muzzle') this.glbMuzzle = ch;
        if (ch.isMesh) {
          for (const material of (Array.isArray(ch.material) ? ch.material : [ch.material])) {
            const key = material?.name?.toLowerCase();
            if (key && material.color) this.glbMaterials[key] = material;
            if (material?.emissiveMap) material.userData.scrollTexture = material.emissiveMap;
          }
        }
      });
      // Keep the equipped tool and glider as runtime attachments. Attach the
      // tool to the skinned hand when present so authored action clips carry it.
      if (!Object.keys(this.glbWeapons).length && !Object.keys(this.glbArmor).length && !this.glbGlider) {
        this.root.updateMatrixWorld(true);
        const runtimeAttachments = [this.weaponMount, this.gliderGroup].filter(Boolean);
        runtimeAttachments.forEach((part) => { if (part.parent !== this.glbMotionRoot) this.glbMotionRoot.attach(part); });
        // Hide the fallback outfit pieces; they were designed for the small
        // procedural avatar and would clip through the imported clothing.
        this.backpack.visible = false;
        Object.values(this.armorGroups).forEach((group) => { group.visible = false; });
        this.scarfChain.forEach((segment) => { segment.visible = false; });
        if (this.glbRightHand) {
          this.glbRightHand.attach(this.weaponMount);
          this.weaponMount.position.set(0, 0, 0.015);
          this.weaponMount.rotation.set(0, 0, 0);
        } else {
          // Unrigged third-party replacements keep a stable right-hand offset.
          this.weaponMount.position.set(-0.34, 0.72, 0.08);
          this.weaponMount.rotation.set(0, 0, 0);
        }
      }
      this.mixer = gltf.animations?.length ? new THREE.AnimationMixer(m) : null;
      gltf.animations?.forEach((c) => { this.actions[c.name.toLowerCase()] = this.mixer.clipAction(c); });
      if (this.mixer) {
        const idle = Object.keys(this.actions).find((name) => /idle|stand|breath/.test(name)) || Object.keys(this.actions)[0];
        this._playGLBAnimation(idle);
      }
      this.isGLB = true;
      this.setWeapon(this.equippedWeapon); this.setArmorTier(this.armorTier);
      this.setGliderVisible(this.gliderGroup.visible);
      this._applyExternalCharacter(this.heroConfig);
    }, undefined, (error) => {
      if (requestId === this._glbRequestId) console.warn(`Character model failed to load (${path}); keeping the procedural fallback.`, error);
    });
  }

  setModelPath(path) {
    if (path === this.modelPath) return;
    this.modelPath = path || null;
    this._glbRequestId++;
    this.mixer?.stopAllAction();
    if (this.glbRoot) {
      this.mixer?.uncacheRoot(this.glbRoot);
      this.glbMotionRoot?.remove(this.glbRoot);
      disposeObject3DResources(this.glbRoot);
    }
    if (this.glbMotionRoot) this.root.remove(this.glbMotionRoot);
    this.glbRoot = null; this.mixer = null; this.actions = {}; this.activeActionName = ''; this.isGLB = false;
    this.glbMotionRoot = null; this.glbRightHand = null;
    this.glbWeapons = {}; this.glbArmor = {}; this.glbMaterials = {}; this.glbMuzzle = null; this.glbGlider = null;
    this.proceduralRoot.visible = true;
    if (this.modelPath) this._tryLoadGLB(this.modelPath);
  }

  _applyExternalCharacter(cfg) {
    if (!cfg) return;
    this.heroConfig = { ...cfg };
    // Canon hero textures already match their supplied reference colors.
    // Other presets share the Luffy sculpt and can still use the tint controls.
    if (cfg.id !== 'straw_captain' && cfg.id !== 'red_haired') {
      const values = { skin: cfg.skin, hair: cfg.hairColor, fabric: cfg.primaryColor, accent: cfg.secondaryColor };
      for (const [name, value] of Object.entries(values)) {
        if (value && this.glbMaterials[name]) this.glbMaterials[name].color.set(value);
      }
    }
  }

  _playGLBAnimation(name, oneShot = false) {
    const next = this.actions[name];
    if (!next || (this.activeActionName === name && !oneShot)) return;
    const previous = this.actions[this.activeActionName];
    next.reset();
    next.setLoop(oneShot ? THREE.LoopOnce : THREE.LoopRepeat, oneShot ? 1 : Infinity);
    next.clampWhenFinished = oneShot;
    next.fadeIn(0.16).play();
    if (previous && previous !== next) previous.fadeOut(0.12);
    this.activeActionName = name;
  }

  _glbAnimationForState(state) {
    const patterns = {
      idle: [/idle/, /stand/, /breath/], walk: [/walk/, /run/, /locomotion/], sprint: [/sprint/, /run/, /locomotion/],
      jump: [/jump/, /fall/], fall: [/fall/, /jump/], land: [/land/, /landing/], glide: [/glide/, /fall/, /float/], riding: [/ride/, /sit/],
      melee: [/luffypunch/, /swordslash/, /attack/, /melee/, /swing/], mine: [/mine/, /pickaxe/, /dig/],
      chop: [/chop/, /woodcut/, /axe/], spear: [/spearthrust/, /spear/, /thrust/, /lunge/],
      throw: [/throw/, /cast/], shoot: [/riflefire/, /shoot/, /fire/, /recoil/], reload: [/riflereload/, /reload/],
      harvest: [/harvest/, /gather/], interact: [/interact/, /use/], build: [/build/, /craft/],
      hit: [/^hit$/, /damage/, /stagger/], faint: [/faint/, /death/, /knockout/], roll: [/roll/, /dodge/]
    }[state] || [/idle/, /stand/];
    const names = Object.keys(this.actions);
    // Match by intent priority, not clip export order. Otherwise a generic
    // "Melee" clip can mask the hero's authored LuffyPunch/SwordSlash clip.
    for (const pattern of patterns) {
      const match = names.find((name) => pattern.test(name));
      if (match) return match;
    }
    return names.find((name) => /idle|stand/.test(name)) || names[0];
  }

  setWeapon(id) {
    this.equippedWeapon = id;
    Object.entries(this.weapons).forEach(([k, m]) => { m.visible = k === id; });
    this.holsterSphere.visible = id !== 'sphere' && id !== 'mega_sphere';
    this.holsterTool.visible = !id.startsWith('pickaxe');
    Object.entries(this.glbWeapons).forEach(([k, node]) => { node.visible = k === id; });
  }
  setArmorTier(t) {
    this.armorTier = Math.max(0, Math.min(3, t));
    this.armorGroups.tier1.visible = !this.isGLB && this.armorTier >= 1;
    this.armorGroups.tier2.visible = !this.isGLB && this.armorTier >= 2;
    this.armorGroups.tier3.visible = !this.isGLB && this.armorTier >= 3;
    Object.entries(this.glbArmor).forEach(([tier, node]) => { node.visible = this.armorTier >= Number(tier); });
  }
  setGliderVisible(v) { this.gliderGroup.visible = Boolean(v); if (this.glbGlider) this.glbGlider.visible = Boolean(v); }
  triggerAction(name, duration) { this.actionOverlay = name; this.actionDuration = this.actionTimer = duration; this._glbActionRestart = true; }
  triggerMelee() { this.triggerAction('melee', 0.42); }
  triggerMining() { this.triggerAction('mine', 0.52); }
  triggerChopping() { this.triggerAction('chop', 0.56); }
  triggerSpear() { this.triggerAction('spear', 0.40); }
  triggerThrow() { this.triggerAction('throw', 0.48); }
  triggerShoot() { this.recoilAmount = 1.0; this.triggerAction('shoot', 0.25); }
  triggerReload() { this.triggerAction('reload', 0.92); }
  triggerHarvest() { this.triggerAction('harvest', 0.62); }
  triggerInteract() { this.triggerAction('interact', 0.64); }
  triggerBuild() { this.triggerAction('build', 0.76); }
  triggerHit() { this.triggerAction('hit', 0.30); }
  triggerFaint() { this.triggerAction('faint', 0.9); }
  triggerLand(impact = 0.5) { this.landImpact = impact; this.triggerAction('land', 0.34); }
  triggerRoll(dur = 0.48) { this.rollDuration = this.rollTimer = dur; this._glbActionRestart = true; }
  getMuzzleWorldPos(out = new THREE.Vector3()) {
    if (this.glbMuzzle) { this.glbMuzzle.updateWorldMatrix(true, false); return this.glbMuzzle.getWorldPosition(out); }
    return this.weaponMount.getWorldPosition(out);
  }

  update(dt, { state = 'idle', speed = 0, acceleration = 0, turnRate = 0, isAiming = false, aimPitch = 0, aimYawOffset = 0 } = {}) {
    this.time += dt;
    updateScrollingTextures(this.materialList, this.time);
    if (this.recoilAmount > 0) this.recoilAmount = Math.max(0, this.recoilAmount - dt * 5.2);
    if (this.isGLB) {
      if (this.rollTimer > 0) this.rollTimer = Math.max(0, this.rollTimer - dt);
      if (this.actionTimer > 0) {
        this.actionTimer = Math.max(0, this.actionTimer - dt);
        if (this.actionTimer === 0) this.actionOverlay = null;
      }
      const requested = this.actionOverlay || (this.rollTimer > 0 ? 'roll' : (this.recoilAmount > 0.45 ? 'shoot' : state));
      if (this.mixer) {
        const animation = this._glbAnimationForState(requested);
        const oneShot = Boolean(this.actionOverlay || this.rollTimer > 0 || (requested === 'shoot' && this.recoilAmount > 0.45));
        this._playGLBAnimation(animation, oneShot && (this._glbActionRestart || animation !== this.activeActionName));
        this._glbActionRestart = false;
        this.mixer.update(dt);
        const locomotionLean = state === 'sprint' ? 0.045 : (state === 'walk' ? 0.018 : 0);
        const accelerationLean = Math.min(0.045, acceleration * 0.0009);
        const turnLean = THREE.MathUtils.clamp(-turnRate * 0.013, -0.11, 0.11);
        this.glbMotionRoot.rotation.x = damp(this.glbMotionRoot.rotation.x, locomotionLean + accelerationLean, 9.0, dt);
        this.glbMotionRoot.rotation.z = damp(this.glbMotionRoot.rotation.z, turnLean, 11.0, dt);
      } else if (this.glbMotionRoot) {
        // Unrigged replacement GLBs still get a readable game motion pass.
        const moving = state === 'walk' || state === 'sprint';
        const frequency = state === 'sprint' ? 14 : 8.5;
        const amplitude = state === 'sprint' ? 0.072 : 0.038;
        const bob = moving ? Math.abs(Math.sin(this.time * frequency)) * amplitude : Math.sin(this.time * 2.2) * 0.012;
        let lean = state === 'sprint' ? 0.075 : (state === 'walk' ? 0.035 : 0);
        let sway = moving ? Math.sin(this.time * frequency * 0.5) * (state === 'sprint' ? 0.055 : 0.03) : 0;
        if (state === 'jump') lean = -0.08;
        if (state === 'fall') lean = 0.12;
        if (state === 'glide') { lean = 0.16; sway = Math.sin(this.time * 1.7) * 0.025; }
        if (state === 'walk' || state === 'sprint') lean += Math.min(0.05, acceleration * 0.001);
        sway += THREE.MathUtils.clamp(-turnRate * 0.018, -0.14, 0.14);
        if (this.actionOverlay && this.actionTimer > 0) {
          const progress = 1 - this.actionTimer / Math.max(0.001, this.actionDuration);
          const impact = Math.sin(Math.PI * Math.min(1, progress));
          const strike = Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (progress - 0.28) / 0.62))));
          const action = this.actionOverlay;
          if (action === 'mine' || action === 'chop') {
            lean += progress < 0.38 ? -0.16 * Math.sin(progress / 0.38 * Math.PI * 0.5) : 0.24 * strike;
            sway += action === 'chop' ? 0.10 * strike : -0.08 * strike;
            this.weaponMount.rotation.x = progress < 0.38 ? -0.68 * (progress / 0.38) : 0.94 * strike;
            this.weaponMount.rotation.z = (action === 'chop' ? -0.18 : 0.12) * strike;
          } else if (action === 'spear') {
            lean += -0.12 + 0.30 * strike; sway += -0.08 * strike;
            this.weaponMount.rotation.x = -0.22 * strike; this.weaponMount.position.z = 0.08 + 0.22 * strike;
          } else if (action === 'melee') {
            lean += 0.20 * strike; sway -= 0.11 * strike; this.weaponMount.rotation.y = -0.75 * strike;
          } else if (action === 'shoot') {
            lean -= 0.12 * this.recoilAmount; this.weaponMount.rotation.x = -0.10 * this.recoilAmount;
          } else if (action === 'reload') {
            lean -= 0.04 * impact; this.weaponMount.position.y -= 0.14 * impact; this.weaponMount.rotation.x = -0.22 * impact;
          } else if (action === 'harvest') {
            lean += -0.22 * impact; this.weaponMount.rotation.x = 0.28 * impact;
          } else if (action === 'throw') {
            lean += 0.12 * strike; this.weaponMount.rotation.x = -0.48 * strike;
          } else if (action === 'interact' || action === 'build') {
            lean += -0.06 * impact; this.weaponMount.rotation.x = action === 'build' ? 0.70 * impact : -0.20 * impact;
          } else if (action === 'hit') {
            lean -= 0.18 * impact; sway += 0.15 * impact;
          } else if (action === 'land') {
            lean += 0.14 * impact * (this.landImpact || 0.5); bob -= 0.045 * impact;
          } else if (action === 'faint') {
            lean += 0.55 * progress; sway += 0.10 * impact;
          }
        } else if (this.recoilAmount > 0.45) lean -= 0.12 * this.recoilAmount;
        if (this.rollTimer > 0) sway += (this.rollTimer / Math.max(0.001, this.rollDuration)) * Math.PI * 2;
        this.glbMotionRoot.position.y = damp(this.glbMotionRoot.position.y, bob, 12, dt);
        this.glbMotionRoot.rotation.x = damp(this.glbMotionRoot.rotation.x, lean, 12, dt);
        this.glbMotionRoot.rotation.z = damp(this.glbMotionRoot.rotation.z, sway, 12, dt);
        if (!this.glbRightHand) {
          this.weaponMount.position.y = damp(this.weaponMount.position.y, 0.72, 18, dt);
          this.weaponMount.position.z = damp(this.weaponMount.position.z, 0.08, 18, dt);
          this.weaponMount.rotation.x = damp(this.weaponMount.rotation.x, 0, 18, dt);
          this.weaponMount.rotation.y = damp(this.weaponMount.rotation.y, 0, 18, dt);
          this.weaponMount.rotation.z = damp(this.weaponMount.rotation.z, 0, 18, dt);
        }
      }
      return;
    }

    if (this.rollTimer > 0) {
      this.rollTimer -= dt; const p = 1 - Math.max(0, this.rollTimer) / this.rollDuration;
      this.proceduralRoot.rotation.x = p * Math.PI * 2; this.pelvis.position.y = 0.72 + Math.sin(p * Math.PI) * 0.28; return;
    }
    this.proceduralRoot.rotation.x = damp(this.proceduralRoot.rotation.x, 0, 14, dt);

    let pY = 0.88, sX = 0, sY = 0, lH = 0, rH = 0, lK = 0, rK = 0, lS = 0, rS = 0, lE = -0.12, rE = -0.12;
    if (state === 'walk' || state === 'sprint') {
      const f = state === 'sprint' ? 13.5 : 8.5, a = state === 'sprint' ? 0.88 : 0.52, ph = this.time * f;
      pY = 0.87 + Math.abs(Math.sin(ph)) * (state === 'sprint' ? 0.095 : 0.045); sX = state === 'sprint' ? 0.22 : 0.06;
      lH = Math.sin(ph) * a; rH = -lH; lK = Math.max(0, -Math.cos(ph)) * 0.7; rK = Math.max(0, Math.cos(ph)) * 0.7;
      lS = -lH * 0.8; rS = lH * 0.8; lE = rE = state === 'sprint' ? -1.1 : -0.35;
    } else if (state === 'glide') { sX = 0.24; lS = rS = -2.35; lH = 0.3; rH = 0.4; }
    else if (state === 'riding') { pY = 0.78; lH = rH = -1.15; lK = rK = 1.25; lS = -0.75; rS = -0.6; }
    else if (state === 'jump' || state === 'fall') { lH = -0.45; rH = 0.3; lK = rK = 0.6; }
    else pY = 0.88 + Math.sin(this.time * 2.4) * 0.018;

    if (isAiming && state !== 'glide') { sX = -aimPitch * 0.55; sY = aimYawOffset; rS = -1.48 - aimPitch * 0.5 - this.recoilAmount * 0.42; lS = -1.25; }
    if (this.actionTimer > 0) {
      this.actionTimer -= dt; const p = 1 - Math.max(0, this.actionTimer) / this.actionDuration;
      if (this.actionOverlay === 'melee') rS = p < 0.3 ? -2.2 * (p / 0.3) : THREE.MathUtils.lerp(-2.2, 0.75, (p - 0.3) / 0.7);
      else if (this.actionOverlay === 'throw') rS = p < 0.4 ? -2.45 * (p / 0.4) : THREE.MathUtils.lerp(-2.45, -0.15, (p - 0.4) / 0.6);
      if (this.actionTimer <= 0) this.actionOverlay = null;
    }

    const k = 14;
    this.pelvis.position.y = damp(this.pelvis.position.y, pY, k, dt);
    this.spine.rotation.x = damp(this.spine.rotation.x, sX, k, dt);
    this.spine.rotation.y = damp(this.spine.rotation.y, sY, k, dt);
    this.leftLeg.hip.rotation.x = damp(this.leftLeg.hip.rotation.x, lH, k, dt);
    this.rightLeg.hip.rotation.x = damp(this.rightLeg.hip.rotation.x, rH, k, dt);
    this.leftLeg.knee.rotation.x = damp(this.leftLeg.knee.rotation.x, lK, k, dt);
    this.rightLeg.knee.rotation.x = damp(this.rightLeg.knee.rotation.x, rK, k, dt);
    this.leftArm.shoulder.rotation.x = damp(this.leftArm.shoulder.rotation.x, lS, 18, dt);
    this.rightArm.shoulder.rotation.x = damp(this.rightArm.shoulder.rotation.x, rS, 20, dt);
    this.leftArm.elbow.rotation.x = damp(this.leftArm.elbow.rotation.x, lE, 16, dt);
    this.rightArm.elbow.rotation.x = damp(this.rightArm.elbow.rotation.x, rE, 16, dt);

    const wSpd = state === 'sprint' || state === 'glide' || speed > 10 ? 15 : (speed > 0.8 ? 9 : 3.4);
    this.scarfChain.forEach((seg, i) => { seg.rotation.x = damp(seg.rotation.x, 0.15 + Math.sin(this.time * wSpd - i * 0.85) * 0.18, 10, dt); });
  }
}
