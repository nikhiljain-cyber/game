import fs from 'node:fs';
import path from 'node:path';

const REQUIRED = [
  'index.html', 'package.json', 'vite.config.js', 'MULTIPLAYER.md',
  'core/gameState.js', 'core/inputCommands.js',
  'net/transport.js',
  'scripts/validatePals.js', 'scripts/migrateEvolutions.js', 'scripts/smokeTest.js', 'scripts/buildModels.py',
  'data/palRegistry.js', 'data/items.json', 'data/storyData.json',
  'data/pals_expansion_109_128.json', 'data/pals_expansion_129_148.json',
  'data/pals_expansion_149_168.json', 'data/pals_expansion_169_188.json',
  'data/pals_expansion_189_208.json', 'data/pals_expansion_209_228.json',
  'js/engineHardening.js', 'js/perfMonitor.js', 'js/timeCycle.js',
  'js/assetLoader.js', 'js/materialLibrary.js',
  'js/world.js', 'js/worldDressing.js', 'js/weather.js', 'js/graphics.js',
  'js/vfx.js', 'js/audio.js', 'js/combatFeel.js', 'js/graphicsPackManager.js',
  'js/palMeshBuilder.js', 'js/playerModel.js', 'js/characterCreator.js', 'js/bossSystem.js',
  'js/baseManager.js', 'js/breeding.js', 'js/evolutionSystem.js',
  'js/paldexManager.js', 'js/paldexUI.js', 'js/storyManager.js', 'js/achievements.js',
  'js/mapUI.js', 'js/coopQuickPop.js', 'js/saveSystem.js', 'js/worldManager.js',
  'js/ui.js', 'js/main.js'
];

let missing = 0;
let badJson = 0;
let missingModels = 0;
let badModels = 0;
let palModelCount = 0;

for (const rel of REQUIRED) {
  const full = path.resolve(process.cwd(), rel);
  if (!fs.existsSync(full)) {
    console.error(`✖ MISSING: ${rel}`);
    missing++;
    continue;
  }
  if (rel.endsWith('.json')) {
    try {
      JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch (err) {
      console.error(`✖ INVALID JSON: ${rel} -> ${err.message}`);
      badJson++;
    }
  }
}

const palsPath = path.resolve(process.cwd(), 'data/pals.json');
if (fs.existsSync(palsPath)) {
  const pals = JSON.parse(fs.readFileSync(palsPath, 'utf8'));
  palModelCount = pals.length;
  const modelPaths = [...pals.map((pal) => pal.modelPath), '/models/luffy.glb', '/models/shanks.glb'];
  for (const modelPath of modelPaths) {
    const rel = path.join('public', String(modelPath || '').replace(/^\/+/, ''));
    const full = path.resolve(process.cwd(), rel);
    if (!fs.existsSync(full)) {
      console.error(`✖ MISSING MODEL: ${rel}`);
      missingModels++;
      continue;
    }
    try {
      const bytes = fs.readFileSync(full);
      if (bytes.length < 20 || bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) {
        throw new Error('invalid GLB header or length');
      }
      const jsonLength = bytes.readUInt32LE(12);
      const doc = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8').trim());
      if (!doc.meshes?.length || !doc.materials?.length || !doc.animations?.some((clip) => clip.name === 'Idle')) {
        throw new Error('missing mesh, material, or idle animation');
      }
      if (modelPath === '/models/luffy.glb' && !['Walk', 'Run', 'Glide', 'Shoot', 'LuffyPunch'].every((name) => doc.animations.some((clip) => clip.name === name))) {
        throw new Error('missing player movement or action clip');
      }
      if (modelPath === '/models/shanks.glb' && !['Walk', 'Run', 'Glide', 'Shoot', 'SwordSlash'].every((name) => doc.animations.some((clip) => clip.name === name))) {
        throw new Error('missing swordsman movement or action clip');
      }
      if (modelPath === '/models/luffy.glb' || modelPath === '/models/shanks.glb') {
        const hasPbrTextures = doc.meshes.some((mesh) => mesh.primitives.some((primitive) => {
          const material = doc.materials[primitive.material];
          return primitive.attributes.TEXCOORD_0 !== undefined
            && material?.pbrMetallicRoughness?.baseColorTexture
            && material?.normalTexture;
        }));
        if (!hasPbrTextures) throw new Error('missing UV-mapped PBR texture or normal map');
      } else {
        const attackByArchetype = {
          quadruped: 'AttackBite', serpent: 'AttackBite',
          'quadruped-heavy': 'AttackSlam', golem: 'AttackSlam',
          avian: 'AttackCast', floating: 'AttackCast',
          biped: 'AttackLunge'
        };
        const pal = pals.find((entry) => entry.modelPath === modelPath);
        const expected = attackByArchetype[pal?.bodyArchetype] || 'Attack';
        if (!doc.animations.some((clip) => clip.name === 'Attack') || !doc.animations.some((clip) => clip.name === expected)) {
          throw new Error(`missing ${expected} archetype attack animation`);
        }
      }
    } catch (err) {
      console.error(`✖ INVALID MODEL: ${rel} -> ${err.message}`);
      badModels++;
    }
  }
}

console.log(`\nChecked ${REQUIRED.length} files: ${missing} missing, ${badJson} invalid JSON.`);
console.log(`Checked ${palModelCount} Pal models plus Luffy and Shanks heroes: ${missingModels} missing, ${badModels} invalid.`);
if (missing === 0 && badJson === 0 && missingModels === 0 && badModels === 0) {
  console.log('✔ Source, data, and animated model assets are in place.');
} else {
  process.exitCode = 1;
}
