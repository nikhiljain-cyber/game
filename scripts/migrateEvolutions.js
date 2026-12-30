#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DATA_DIR = path.resolve(process.cwd(), 'data');

const STAGE2_CATALYST = {
  Fire: 'ember_shard', Water: 'tide_pearl', Electric: 'volt_cell',
  Ice: 'frost_crystal', Ground: 'terra_core', Grass: 'gale_seed',
  Dark: 'void_fragment', Dragon: 'draco_scale', Neutral: 'primal_dew'
};
const STAGE3_ESSENCE = {
  Fire: 'pure_fire_essence', Water: 'pure_water_essence', Electric: 'pure_electric_essence',
  Ice: 'pure_ice_essence', Ground: 'pure_ground_essence', Grass: 'pure_grass_essence',
  Dark: 'pure_dark_essence', Dragon: 'pure_dragon_essence', Neutral: 'pure_neutral_essence'
};
const APEX_SKILLS = {
  Fire: ['Solar Cataclysm', 'Infernal Corona'], Water: ['Abyssal Maelstrom', 'Tidal Dominion'],
  Electric: ['Tempest Overdrive', 'Plasma Zenith'], Ice: ['Absolute Glacial', 'Aurora Verdict'],
  Ground: ['Tectonic Rupture', 'Monolith Smash'], Grass: ['Worldroot Surge', 'Verdant Sanctuary'],
  Dark: ['Eclipse Singularity', 'Abyssal Rend'], Dragon: ['Astral Wyrmbreath', 'Starfall Impact'],
  Neutral: ['Primal Resonance', 'Horizon Nova']
};

function pickSecondaryCondition(pal) {
  if (pal.element === 'Dark' || pal.spawnWindow === 'night') return { type: 'TIME_OF_DAY', value: 'night', label: 'Evolve during Nighttime' };
  if (pal.element === 'Neutral' || pal.element === 'Grass') return { type: 'MIN_SAN_BOND', value: 80, label: 'Reach 80+ SAN / Bond' };
  if (pal.tier >= 5 || pal.element === 'Dragon') return { type: 'DEFEAT_ALPHA', value: 1, label: 'Defeat at least 1 Field Alpha' };
  if (pal.element === 'Ground' || pal.element === 'Fire') return { type: 'CRAFT_COUNT', value: 12, label: 'Craft 12+ items at Base' };
  return { type: 'VISIT_BIOME_TOWER', value: pal.biomeSpawns?.[0] || 'meadow', label: 'Discover a Biome Tower' };
}

function buildThreeStageChain(pal) {
  const s2Level = Math.min(24, 14 + (pal.tier || 1) * 2);
  const s3Level = Math.min(44, 34 + (pal.tier || 1) * 2);
  const workKeys = Object.keys(pal.workSuitability || {});
  const pW = workKeys[0] || 'gathering', sW = workKeys[1] || null;
  const skills = APEX_SKILLS[pal.element] || APEX_SKILLS.Neutral;

  return [
    {
      stage: 1, formName: pal.name, requiredLevel: 1, requiredCatalysts: [], secondaryCondition: null,
      statMultipliers: { hp: 1.0, attack: 1.0, defense: 1.0, speed: 1.0, stamina: 1.0 },
      workSuitabilityUpgrades: {}, unlockedSkills: [],
      visualOverrides: { scaleMult: 1.0, palette: { ...pal.palette }, addedFeatures: [] }
    },
    {
      stage: 2, formName: `Elder ${pal.name}`, requiredLevel: s2Level,
      requiredCatalysts: [{ itemId: STAGE2_CATALYST[pal.element] || 'primal_dew', qty: Math.min(4, 1 + Math.ceil((pal.tier || 1) * 0.5)) }],
      secondaryCondition: null,
      statMultipliers: { hp: 1.38, attack: 1.35, defense: 1.32, speed: 1.12, stamina: 1.2 },
      workSuitabilityUpgrades: { [pW]: 1 }, unlockedSkills: [skills[0]],
      visualOverrides: {
        scaleMult: 1.24,
        palette: { primary: pal.palette.primary, secondary: pal.palette.accent, accent: pal.palette.secondary },
        addedFeatures: ['twin_horns', 'emissive_veins']
      }
    },
    {
      stage: 3, formName: `Apex ${pal.name}`, requiredLevel: s3Level,
      requiredCatalysts: [
        { itemId: STAGE3_ESSENCE[pal.element] || 'pure_neutral_essence', qty: 1 },
        { itemId: 'alpha_crest', qty: pal.tier >= 5 ? 2 : 1 }
      ],
      secondaryCondition: pickSecondaryCondition(pal),
      statMultipliers: { hp: 1.88, attack: 1.85, defense: 1.78, speed: 1.24, stamina: 1.45 },
      workSuitabilityUpgrades: { [pW]: 2, ...(sW ? { [sW]: 1 } : {}) }, unlockedSkills: [skills[1]],
      visualOverrides: {
        scaleMult: 1.52,
        palette: { primary: pal.palette.secondary, secondary: pal.palette.primary, accent: '#fef08a' },
        addedFeatures: ['apex_wings_or_fins', 'crown_horns', 'elemental_aura']
      }
    }
  ];
}

async function main() {
  const itemsDoc = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'items.json'), 'utf8'));
  const validItems = new Set(itemsDoc.items.map((i) => i.id));
  const unifiedPath = path.join(DATA_DIR, 'pals.json');
  let pals = [];

  if (fs.existsSync(unifiedPath)) {
    pals = JSON.parse(fs.readFileSync(unifiedPath, 'utf8'));
  } else {
    const mod = await import(pathToFileURL(path.join(DATA_DIR, 'palRegistry.js')).href);
    pals = mod.PALDEX.map((p, idx) => ({
      ...p, id: typeof p.id === 'number' ? p.id : (p.dexNumber || idx + 1),
      slug: p.name.toLowerCase(), secondaryElement: p.secondaryElement ?? null, isAlphaBoss: Boolean(p.isAlphaBoss)
    }));
    const batches = fs.readdirSync(DATA_DIR)
      .filter((f) => /^pals_expansion_\d+_\d+\.json$/.test(f))
      .sort((a, b) => parseInt(a.split('_')[2], 10) - parseInt(b.split('_')[2], 10));
    for (const f of batches) pals.push(...JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8')));
  }

  let errors = 0;
  for (const pal of pals) {
    pal.evolutionChain = buildThreeStageChain(pal);
    const [s1, s2, s3] = pal.evolutionChain;
    if (!(s1.requiredLevel < s2.requiredLevel && s2.requiredLevel < s3.requiredLevel)) errors++;
    for (const st of pal.evolutionChain) for (const c of st.requiredCatalysts) if (!validItems.has(c.itemId)) errors++;
  }
  if (errors) { console.error(`Migration failed: ${errors} error(s).`); process.exit(1); }
  fs.writeFileSync(unifiedPath, JSON.stringify(pals, null, 2), 'utf8');
  console.log(`✔ Migrated ${pals.length} Pals -> ${unifiedPath}`);
}

main().catch((e) => { console.error(e); process.exit(1); });