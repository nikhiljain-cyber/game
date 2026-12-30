#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const FIX_MODE = process.argv.includes('--fix');
const DATA_DIR = path.resolve(process.cwd(), 'data');
const EXPECTED_COUNT = 228;

const VALID_ELEMENTS = new Set(['Neutral', 'Fire', 'Water', 'Grass', 'Electric', 'Ice', 'Ground', 'Dark', 'Dragon']);
const VALID_BIOMES = new Set(['meadow', 'autumn', 'desert', 'volcanic', 'tundra', 'ruins']);
const VALID_WORK = new Set(['kindling', 'watering', 'planting', 'electricity', 'handiwork', 'gathering', 'lumbering', 'mining', 'cooling', 'transporting']);
const VALID_ARCHETYPES = new Set(['quadruped', 'biped', 'avian', 'serpent', 'golem', 'floating', 'quadruped-heavy']);
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

const TIER_BUDGETS = {
  1: { min: 155, max: 290, minHp: 40,  maxHp: 135, minAtk: 6,  maxAtk: 25 },
  2: { min: 195, max: 350, minHp: 58,  maxHp: 165, minAtk: 10, maxAtk: 34 },
  3: { min: 250, max: 440, minHp: 85,  maxHp: 220, minAtk: 16, maxAtk: 46 },
  4: { min: 320, max: 540, minHp: 120, maxHp: 270, minAtk: 26, maxAtk: 58 },
  5: { min: 400, max: 660, minHp: 165, maxHp: 375, minAtk: 38, maxAtk: 74 },
  6: { min: 520, max: 820, minHp: 260, maxHp: 490, minAtk: 55, maxAtk: 95 }
};

const statBudget = (bs) => (bs.hp || 0) + (bs.attack || 0) + (bs.defense || 0) + (bs.speed || 0) + (bs.stamina || 0);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const pad = (s, n) => String(s).padEnd(n, ' ');

async function loadRegistry() {
  const unifiedPath = path.join(DATA_DIR, 'pals.json');
  if (fs.existsSync(unifiedPath)) {
    return { pals: JSON.parse(fs.readFileSync(unifiedPath, 'utf8')), source: 'data/pals.json' };
  }
  const mod = await import(pathToFileURL(path.join(DATA_DIR, 'palRegistry.js')).href);
  const pals = [...mod.PALDEX];
  const batches = fs.readdirSync(DATA_DIR)
    .filter((f) => /^pals_expansion_\d+_\d+\.json$/.test(f))
    .sort((a, b) => parseInt(a.split('_')[2], 10) - parseInt(b.split('_')[2], 10));
  for (const f of batches) pals.push(...JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8')));
  return { pals, source: `palRegistry.js + ${batches.length} expansion JSONs` };
}

async function main() {
  const { pals, source } = await loadRegistry();
  const errors = [], warnings = [];
  let fixedCount = 0;

  console.log(`\n=== Paldex Integrity & Balance Audit ===`);
  console.log(`Source: ${source} | Loaded: ${pals.length} | Mode: ${FIX_MODE ? 'FIX' : 'CHECK'}\n`);
  if (pals.length !== EXPECTED_COUNT) errors.push(`Expected ${EXPECTED_COUNT} creatures, found ${pals.length}.`);

  const seenIds = new Set(), seenNames = new Set();
  const elCounts = {}, bmCounts = {}, wkCounts = {};
  const tierGroups = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };

  for (const p of pals) {
    const numId = typeof p.id === 'number' ? p.id : p.dexNumber;
    const label = `[#${numId ?? '?'} ${p.name ?? 'UNNAMED'}]`;

    if (FIX_MODE) {
      if (typeof p.id !== 'number' && typeof p.dexNumber === 'number') { p.slug = p.id; p.id = p.dexNumber; fixedCount++; }
      if (!('secondaryElement' in p)) { p.secondaryElement = null; fixedCount++; }
      if (!('isAlphaBoss' in p)) { p.isAlphaBoss = false; fixedCount++; }
      if (!p.modelPath && p.name) { p.modelPath = `/models/pals/${p.name.toLowerCase()}.glb`; fixedCount++; }
    }

    for (const f of ['name', 'element', 'tier', 'biomeSpawns', 'baseStats', 'workSuitability', 'activeSkills', 'passiveTraits', 'bodyArchetype', 'scale', 'palette']) {
      if (p[f] === undefined || p[f] === null) errors.push(`${label} Missing "${f}".`);
    }
    if (typeof numId !== 'number' || numId < 1 || numId > EXPECTED_COUNT) errors.push(`${label} Invalid ID: ${numId}.`);
    else if (seenIds.has(numId)) errors.push(`${label} Duplicate ID ${numId}.`);
    else seenIds.add(numId);

    const nk = String(p.name || '').trim().toLowerCase();
    if (!nk) errors.push(`${label} Empty name.`);
    else if (seenNames.has(nk)) errors.push(`${label} Duplicate name "${p.name}".`);
    else seenNames.add(nk);

    if (!VALID_ELEMENTS.has(p.element)) errors.push(`${label} Invalid element "${p.element}".`);
    if (p.secondaryElement && !VALID_ELEMENTS.has(p.secondaryElement)) errors.push(`${label} Invalid secondaryElement "${p.secondaryElement}".`);
    elCounts[p.element] = (elCounts[p.element] || 0) + 1;

    if (!VALID_ARCHETYPES.has(p.bodyArchetype)) errors.push(`${label} Unknown bodyArchetype "${p.bodyArchetype}".`);
    if (!Number.isInteger(p.tier) || p.tier < 1 || p.tier > 6) errors.push(`${label} Invalid tier ${p.tier}.`);

    if (!Array.isArray(p.biomeSpawns) || !p.biomeSpawns.length) errors.push(`${label} Empty biomeSpawns.`);
    else for (const b of p.biomeSpawns) {
      if (!VALID_BIOMES.has(b)) errors.push(`${label} Unknown biome "${b}".`);
      bmCounts[b] = (bmCounts[b] || 0) + 1;
    }

    if (p.workSuitability) {
      for (const wk of Object.keys(p.workSuitability)) {
        if (!VALID_WORK.has(wk)) errors.push(`${label} Unknown work key "${wk}".`);
        wkCounts[wk] = (wkCounts[wk] || 0) + 1;
      }
    }
    if (!Array.isArray(p.activeSkills) || !p.activeSkills.length) errors.push(`${label} Empty activeSkills.`);
    if (!Array.isArray(p.passiveTraits) || !p.passiveTraits.length) errors.push(`${label} Empty passiveTraits.`);

    if (p.palette) {
      for (const k of ['primary', 'secondary', 'accent']) {
        if (p.palette[k] && !HEX_RE.test(p.palette[k])) errors.push(`${label} Bad hex palette.${k}="${p.palette[k]}".`);
      }
    }
    if (p.isAlphaBoss === true && (!p.alphaSpawn || typeof p.alphaSpawn.x !== 'number' || typeof p.alphaSpawn.z !== 'number')) {
      errors.push(`${label} isAlphaBoss missing alphaSpawn.{x,z}.`);
    }

    if (p.baseStats) {
      for (const s of ['hp', 'attack', 'defense', 'speed', 'stamina']) {
        if (typeof p.baseStats[s] !== 'number' || Number.isNaN(p.baseStats[s]) || p.baseStats[s] <= 0) {
          errors.push(`${label} Invalid baseStats.${s}.`);
        }
      }
      const tb = TIER_BUDGETS[p.tier];
      if (tb) {
        const bs = p.baseStats;
        if (bs.hp < tb.minHp || bs.hp > tb.maxHp) {
          if (FIX_MODE) { bs.hp = clamp(bs.hp, tb.minHp, tb.maxHp); fixedCount++; }
          else warnings.push(`${label} T${p.tier} HP outlier: ${bs.hp}`);
        }
        if (bs.attack < tb.minAtk || bs.attack > tb.maxAtk) {
          if (FIX_MODE) { bs.attack = clamp(bs.attack, tb.minAtk, tb.maxAtk); fixedCount++; }
          else warnings.push(`${label} T${p.tier} ATK outlier: ${bs.attack}`);
        }
        let tot = statBudget(bs);
        if (FIX_MODE && (tot < tb.min || tot > tb.max)) {
          // HP and attack were normalized above; use stamina as the small
          // remaining budget adjustment so the fix mode actually clears its
          // own tier-budget warnings.
          const target = clamp(tot, tb.min, tb.max);
          const stamina = bs.stamina + target - tot;
          if (stamina > 0 && Number.isFinite(stamina)) { bs.stamina = stamina; fixedCount++; tot = statBudget(bs); }
        }
        if (tot < tb.min || tot > tb.max) warnings.push(`${label} T${p.tier} budget ${tot.toFixed(0)} outside [${tb.min}-${tb.max}].`);
        tierGroups[p.tier].push(bs);
      }
    }
  }

  for (let id = 1; id <= EXPECTED_COUNT; id++) if (!seenIds.has(id)) errors.push(`Missing ID ${id}`);

  console.log('--- Element Counts ---');
  for (const el of VALID_ELEMENTS) console.log(`  ${pad(el, 10)} ${elCounts[el] || 0}`);
  console.log('\n--- Biome Coverage ---');
  for (const bm of VALID_BIOMES) console.log(`  ${pad(bm, 10)} ${bmCounts[bm] || 0}`);
  console.log('\n--- Work Coverage ---');
  for (const wk of VALID_WORK) console.log(`  ${pad(wk, 13)} ${wkCounts[wk] || 0}`);
  console.log('\n--- Tier Balance ---');
  for (let t = 1; t <= 6; t++) {
    const grp = tierGroups[t]; if (!grp.length) continue;
    const avg = (k) => (grp.reduce((s, b) => s + b[k], 0) / grp.length).toFixed(1);
    const buds = grp.map(statBudget);
    console.log(`  T${t} (${pad(grp.length, 2)}): HP=${avg('hp')} ATK=${avg('attack')} DEF=${avg('defense')} SPD=${avg('speed')} [${Math.min(...buds).toFixed(0)}-${Math.max(...buds).toFixed(0)}]`);
  }

  if (FIX_MODE) {
    const outPath = path.join(DATA_DIR, 'pals.json');
    fs.writeFileSync(outPath, JSON.stringify(pals, null, 2), 'utf8');
    console.log(`\n[FIX] Applied ${fixedCount} fixes -> wrote ${outPath}`);
  }
  console.log(`\nResult: ${errors.length} Error(s), ${warnings.length} Warning(s)`);
  if (warnings.length) warnings.slice(0, 20).forEach((w) => console.log(`  ⚠ ${w}`));
  if (errors.length) { errors.slice(0, 20).forEach((e) => console.log(`  ✖ ${e}`)); process.exitCode = 1; }
  else console.log('✔ All integrity checks passed!');
}

main().catch((err) => { console.error(err); process.exit(1); });
