import * as THREE from 'three';
import { clone as cloneSkinnedObject } from 'three/addons/utils/SkeletonUtils.js';
import { hardenInstancedMesh } from './engineHardening.js';
import { createPBRMaterial } from './proceduralMaterials.js';

// These paths are intentionally gitignored local imports. The game keeps its
// procedural scenery when this user's downloaded libraries are absent.
export const LOCAL_ENVIRONMENT_MODELS = {
  pineTall: 'environment/local-assets/world-builder/Pine_Tree_Tall.glb',
  pineSmall: 'environment/local-assets/world-builder/Pine_Tree_Small.glb',
  oakBig: 'environment/local-assets/world-builder/Oak_Tree_Big.glb',
  oakRound: 'environment/local-assets/world-builder/Oak_Tree_Round.glb',
  bushWide: 'environment/local-assets/world-builder/Bush_Leafy_Wide.glb',
  bushRound: 'environment/local-assets/world-builder/Bush_Round.glb',
  bushBerry: 'environment/local-assets/world-builder/Bush_Berry.glb',
  rockLarge: 'environment/local-assets/world-builder/Boulder_Mossy_Large.glb',
  rockFlat: 'environment/local-assets/world-builder/Rock_Mossy_Flat.glb',
  rockTall: 'environment/local-assets/world-builder/Rock_Mossy_Tall.glb',
  ruinPillar: 'environment/local-assets/world-builder/Stone_Pillar.glb',
  stump: 'environment/local-assets/world-builder/Tree_Stump_Mossy.glb',
  mushroomRed: 'environment/local-assets/world-builder/Mushroom_Red.glb',
  mushroomsBrown: 'environment/local-assets/world-builder/Mushrooms_Brown.glb',
  ruinArch: 'environment/local-assets/world-builder/Stone_Archway.glb',
  fabFir: 'environment/local-assets/fab/SM_Fir_02.glb',
  fabWillow: 'environment/local-assets/fab/SM_Tree_Willow.glb',
  fabBush: 'environment/local-assets/fab/SM_Bush_01.glb',
  fabRock: 'environment/local-assets/fab/SM_Rock_02.glb',
  fabFallenTree: 'environment/local-assets/fab/SM_FallenTree_04.glb',
  fabMushroom: 'environment/local-assets/fab/SM_Mushroom_01.glb',
  mountain: 'environment/local-assets/mountain/Mountain01.glb',
  mountainTree: 'environment/local-assets/mountain/Tree01.glb',
  mountainRock: 'environment/local-assets/mountain/Rock01.glb',
  mountainBridge: 'environment/local-assets/mountain/MountainPackBridge.glb',
  campTent: 'environment/local-assets/world-builder/Tent_Canvas.glb',
  campfire: 'environment/local-assets/world-builder/Campfire.glb',
  bedroll: 'environment/local-assets/world-builder/Bedroll.glb',
  cookingPot: 'environment/local-assets/world-builder/Cooking_Pot_Iron.glb',
  crate: 'environment/local-assets/world-builder/Wooden_Crate.glb',
  barrel: 'environment/local-assets/world-builder/Wooden_Barrel.glb',
  cart: 'environment/local-assets/world-builder/Wooden_Cart.glb',
  lantern: 'environment/local-assets/world-builder/Lantern_Post.glb',
  signpost: 'environment/local-assets/world-builder/Signpost.glb',
  chest: 'environment/local-assets/world-builder/Treasure_Chest_Small.glb',
  woodpile: 'environment/local-assets/world-builder/Woodpile.glb',
  ropeCoil: 'environment/local-assets/world-builder/Rope_Coil.glb',
  psxCounselor: 'environment/local-assets/psx-summer-camp/SK_Camp_CampCounselor.glb',
  psxFirePit: 'environment/local-assets/psx-summer-camp/SM_Camp_FirePit.glb',
  psxFlashlight: 'environment/local-assets/psx-summer-camp/SM_Camp_Flashlight.glb',
  psxFootlocker: 'environment/local-assets/psx-summer-camp/SM_Camp_Footlocker.glb',
  psxCooler: 'environment/local-assets/psx-summer-camp/SM_Camp_PicnicCooler.glb',
  psxTrailSign: 'environment/local-assets/psx-summer-camp/SM_Camp_TrailSign.glb',
  psxBabysitter: 'environment/local-assets/psx-suburban-house/SK_House_Babysitter.glb',
  housePhone: 'environment/local-assets/psx-suburban-house/SM_House_CordlessPhone.glb',
  houseChair: 'environment/local-assets/psx-suburban-house/SM_House_DiningChair.glb',
  housePortrait: 'environment/local-assets/psx-suburban-house/SM_House_FamilyPortrait.glb',
  houseLamp: 'environment/local-assets/psx-suburban-house/SM_House_FloorLamp.glb',
  houseClock: 'environment/local-assets/psx-suburban-house/SM_House_GrandfatherClock.glb'
};

const WORLD_MODEL_IDS = [
  'pineTall', 'pineSmall', 'oakBig', 'oakRound', 'bushWide', 'bushRound', 'bushBerry',
  'rockLarge', 'rockFlat', 'rockTall', 'ruinPillar', 'stump', 'mushroomRed', 'mushroomsBrown',
  'fabFir', 'fabWillow', 'fabBush', 'fabRock', 'fabFallenTree', 'fabMushroom',
  'mountainTree', 'mountainRock'
];

const STATIC_MODEL_IDS = [
  'mountain', 'mountainBridge', 'ruinArch', 'campTent', 'campfire', 'bedroll', 'cookingPot',
  'crate', 'barrel', 'cart', 'lantern', 'signpost', 'chest', 'woodpile', 'ropeCoil',
  'psxCounselor', 'psxFirePit', 'psxFlashlight', 'psxFootlocker', 'psxCooler', 'psxTrailSign',
  'psxBabysitter', 'housePhone', 'houseChair', 'housePortrait', 'houseLamp', 'houseClock'
];

export async function loadLocalEnvironmentModels(assetLoader) {
  const manifestUrl = `${assetLoader.baseModelPath}/environment/local-assets/manifest.json`;
  try {
    const response = await fetch(manifestUrl, { cache: 'force-cache' });
    if (!response.ok) return { models: new Map(), worldReady: false, missing: WORLD_MODEL_IDS };
  } catch {
    return { models: new Map(), worldReady: false, missing: WORLD_MODEL_IDS };
  }
  const ids = [...new Set([...WORLD_MODEL_IDS, ...STATIC_MODEL_IDS])];
  const entries = await Promise.all(ids.map(async (id) => {
    const result = await assetLoader.loadModel(LOCAL_ENVIRONMENT_MODELS[id], () => new THREE.Group());
    return [id, result.isProcedural ? null : { scene: result.scene, animations: result.animations || [] }];
  }));
  const loaded = new Map(entries.filter(([, asset]) => asset));
  const models = new Map([...loaded].map(([id, asset]) => [id, asset.scene]));
  const animations = new Map([...loaded].map(([id, asset]) => [id, asset.animations]));

  const mountain = models.get('mountain');
  if (mountain) {
    const stone = createPBRMaterial(0x75828e, { style: 'stone', roughness: 0.9, metalness: 0.02 });
    mountain.traverse((obj) => { if (obj.isMesh) obj.material = stone; });
  }
  return {
    models,
    animations,
    worldReady: WORLD_MODEL_IDS.every((id) => models.has(id)),
    missing: ids.filter((id) => !models.has(id))
  };
}

export function makeInstancedAssetGroup(models, batches, { castShadow = true } = {}) {
  const root = new THREE.Group();
  root.name = 'Downloaded environment asset batches';
  const placement = new THREE.Object3D();

  for (const [assetId, items] of Object.entries(batches)) {
    const template = models.get(assetId);
    if (!template || !items.length) continue;
    template.updateMatrixWorld(true);
    const inverseRoot = template.matrixWorld.clone().invert();
    const parts = [];
    template.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry || !obj.material) return;
      parts.push({ obj, local: inverseRoot.clone().multiply(obj.matrixWorld) });
    });

    for (const { obj, local } of parts) {
      const instances = new THREE.InstancedMesh(obj.geometry, obj.material, items.length);
      instances.name = `${assetId}:${obj.name}`;
      instances.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      instances.castShadow = castShadow;
      instances.receiveShadow = true;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        placement.position.set(item.x, item.y, item.z);
        placement.rotation.set(0, item.rot || 0, 0);
        placement.scale.setScalar(item.sc ?? 1);
        placement.updateMatrix();
        placement.matrix.multiply(local);
        instances.setMatrixAt(i, placement.matrix);
      }
      root.add(hardenInstancedMesh(instances, items.length));
    }
  }
  return root;
}

export function cloneEnvironmentModel(models, id) {
  const source = models.get(id);
  if (!source) return null;
  let isSkinned = false;
  source.traverse((obj) => { if (obj.isSkinnedMesh) isSkinned = true; });
  const clone = isSkinned ? cloneSkinnedObject(source) : source.clone(true);
  clone.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return clone;
}
