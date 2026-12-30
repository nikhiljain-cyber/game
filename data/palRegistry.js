export const ELEMENTS = [
  'Neutral', 'Fire', 'Water', 'Grass', 'Electric', 'Ice', 'Ground', 'Dark', 'Dragon'
];

export const ELEMENT_META = {
  Neutral:  { hex: '#cbd5e1', emissive: '#94a3b8', rough: 0.85, metal: 0.05 },
  Fire:     { hex: '#f97316', emissive: '#ff4500', rough: 0.62, metal: 0.12 },
  Water:    { hex: '#38bdf8', emissive: '#0284c7', rough: 0.25, metal: 0.15 },
  Grass:    { hex: '#4ade80', emissive: '#16a34a', rough: 0.82, metal: 0.04 },
  Electric: { hex: '#facc15', emissive: '#eab308', rough: 0.36, metal: 0.45 },
  Ice:      { hex: '#a5f3fc', emissive: '#22d3ee', rough: 0.16, metal: 0.18 },
  Ground:   { hex: '#a8845c', emissive: '#785a38', rough: 0.90, metal: 0.12 },
  Dark:     { hex: '#a78bfa', emissive: '#6d28d9', rough: 0.58, metal: 0.22 },
  Dragon:   { hex: '#f472b6', emissive: '#db2777', rough: 0.32, metal: 0.52 }
};

export const WORK_TYPES = [
  'kindling', 'watering', 'planting', 'electricity',
  'handiwork', 'gathering', 'lumbering', 'mining', 'cooling', 'transporting'
];

export const BODY_ARCHETYPES = [
  'quadruped', 'biped', 'avian', 'serpent', 'golem', 'floating', 'quadruped-heavy'
];

const ARCH_BASE_STATS = {
  quadruped:         { hp: 62,  attack: 12, defense: 9,  speed: 6.2, stamina: 100 },
  biped:             { hp: 70,  attack: 15, defense: 11, speed: 5.5, stamina: 105 },
  avian:             { hp: 56,  attack: 14, defense: 7,  speed: 7.4, stamina: 125 },
  serpent:           { hp: 68,  attack: 16, defense: 10, speed: 6.0, stamina: 110 },
  golem:             { hp: 112, attack: 17, defense: 19, speed: 3.8, stamina: 120 },
  floating:          { hp: 58,  attack: 15, defense: 8,  speed: 6.6, stamina: 115 },
  'quadruped-heavy': { hp: 98,  attack: 18, defense: 16, speed: 5.0, stamina: 135 }
};

const SKILL_BANK = {
  Neutral:  ['Headbutt Dash', 'Air Burst', 'Starlight Tackle', 'Nova Slam'],
  Fire:     ['Ember Bolt', 'Fireball', 'Magma Burst', 'Solar Flare'],
  Water:    ['Aqua Jet', 'Hydro Pulse', 'Tidal Ring', 'Abyss Geyser'],
  Grass:    ['Seed Shot', 'Vine Lash', 'Petal Storm', 'World Root'],
  Electric: ['Spark Zap', 'Volt Lance', 'Thunder Arc', 'Tempest Surge'],
  Ice:      ['Frost Shard', 'Chill Breath', 'Glacier Spike', 'Absolute Zero'],
  Ground:   ['Pebble Toss', 'Boulder Slam', 'Quake Ring', 'Tectonic Crush'],
  Dark:     ['Shadow Bite', 'Hex Orb', 'Void Slash', 'Eclipse Nova'],
  Dragon:   ['Scale Claw', 'Wyrm Breath', 'Meteor Fang', 'Zenith Beam']
};

const PASSIVE_BANK = [
  'Swift Runner', 'Sturdy Hide', 'Industrious', 'Keen Eye',
  'Elemental Affinity', 'Night Stalker', 'Hearty Appetite', 'Tireless Worker',
  'Apex Instinct', 'Gentle Aura', 'Greedy Gatherer', 'Iron Will'
];

const BIOME_BY_ELEMENT = {
  Neutral:  ['meadow', 'autumn'],
  Fire:     ['volcanic', 'desert'],
  Water:    ['ruins', 'meadow'],
  Grass:    ['meadow', 'autumn'],
  Electric: ['autumn', 'desert'],
  Ice:      ['tundra'],
  Ground:   ['desert', 'volcanic'],
  Dark:     ['ruins', 'autumn'],
  Dragon:   ['volcanic', 'tundra', 'ruins']
};

const RAW_PALS = [
  ['Woolip',      'Neutral', 1, 'quadruped',       '#f8fafc', '#fda4af'],
  ['Pippuff',     'Neutral', 1, 'floating',        '#fef3c7', '#cbd5e1'],
  ['Bramblekin',  'Neutral', 1, 'biped',           '#e2d4c2', '#8c6d53'],
  ['Cottontuft',  'Neutral', 1, 'quadruped',       '#ffffff', '#a7f3d0'],
  ['Meadowhop',   'Neutral', 2, 'biped',           '#e7e5e4', '#d6b48c'],
  ['Squirrlet',   'Neutral', 2, 'quadruped',       '#b88963', '#f5e6d3'],
  ['Dustpaw',     'Neutral', 2, 'quadruped',       '#c7b299', '#6e5c4a'],
  ['Pebblepup',   'Neutral', 2, 'quadruped',       '#cbd5e1', '#64748b'],
  ['Cluckorn',    'Neutral', 3, 'avian',           '#fef9c3', '#f87171'],
  ['Cloudmare',   'Neutral', 4, 'quadruped-heavy', '#f1f5f9', '#93c5fd'],
  ['Aetherstag',  'Neutral', 4, 'quadruped-heavy', '#f8fafc', '#fde68a'],
  ['Sovranel',    'Neutral', 5, 'biped',           '#fff7ed', '#fbbf24'],

  ['Emberkit',    'Fire', 1, 'quadruped',       '#f97316', '#fef08a'],
  ['Cindermoth',  'Fire', 1, 'avian',           '#ea580c', '#fed7aa'],
  ['Pyropup',     'Fire', 1, 'quadruped',       '#ef4444', '#fde047'],
  ['Scorchbeet',  'Fire', 2, 'golem',           '#9a3412', '#fb923c'],
  ['Coalback',    'Fire', 2, 'quadruped-heavy', '#44403c', '#f97316'],
  ['Flarefox',    'Fire', 3, 'quadruped',       '#fb923c', '#fef3c7'],
  ['Magmahorn',   'Fire', 3, 'quadruped-heavy', '#7f1d1d', '#fbbf24'],
  ['Ignisrake',   'Fire', 3, 'biped',           '#dc2626', '#fdba74'],
  ['Cinderwing',  'Fire', 4, 'avian',           '#ea580c', '#fef08a'],
  ['Pyrodrake',   'Fire', 4, 'serpent',         '#b91c1c', '#f59e0b'],
  ['Solflarex',   'Fire', 5, 'floating',        '#f59e0b', '#fef9c3'],
  ['Infernokh',   'Fire', 5, 'golem',           '#292524', '#ff5722'],

  ['Dewdrop',     'Water', 1, 'floating',        '#bae6fd', '#38bdf8'],
  ['Puddlefin',   'Water', 1, 'serpent',         '#7dd3fc', '#0ea5e9'],
  ['Shellby',     'Water', 1, 'quadruped',       '#38bdf8', '#fef3c7'],
  ['Brookotter',  'Water', 2, 'quadruped',       '#0284c7', '#e0f2fe'],
  ['Mistcrab',    'Water', 2, 'golem',           '#0ea5e9', '#99f6e4'],
  ['Tidepup',     'Water', 2, 'quadruped',       '#06b6d4', '#f8fafc'],
  ['Coraleel',    'Water', 3, 'serpent',         '#14b8a6', '#fda4af'],
  ['Wavefin',     'Water', 3, 'avian',           '#0284c7', '#7dd3fc'],
  ['Abyssray',    'Water', 4, 'floating',        '#1e3a8a', '#38bdf8'],
  ['Riptidon',    'Water', 4, 'quadruped-heavy', '#0369a1', '#a5f3fc'],
  ['Leviathyr',   'Water', 5, 'serpent',         '#0c4a6e', '#22d3ee'],
  ['Thalassor',   'Water', 5, 'biped',           '#1d4ed8', '#67e8f9'],

  ['Sproutlet',   'Grass', 1, 'floating',        '#86efac', '#16a34a'],
  ['Leafbug',     'Grass', 1, 'quadruped',       '#4ade80', '#fef08a'],
  ['Mossbun',     'Grass', 1, 'quadruped',       '#65a30d', '#dcfce7'],
  ['Fernkit',     'Grass', 2, 'quadruped',       '#22c55e', '#d9f99d'],
  ['Petalwig',    'Grass', 2, 'avian',           '#4ade80', '#f472b6'],
  ['Thornback',   'Grass', 3, 'quadruped-heavy', '#15803d', '#a3e635'],
  ['Brierstag',   'Grass', 3, 'quadruped',       '#166534', '#fb923c'],
  ['Vinelash',    'Grass', 3, 'serpent',         '#22c55e', '#14532d'],
  ['Canopyra',    'Grass', 4, 'avian',           '#16a34a', '#fde047'],
  ['Sylvangor',   'Grass', 4, 'biped',           '#14532d', '#86efac'],
  ['Elderroot',   'Grass', 5, 'golem',           '#3f6212', '#bef264'],
  ['Verdantix',   'Grass', 5, 'quadruped-heavy', '#065f46', '#6ee7b7'],

  ['Sparklet',    'Electric', 1, 'floating',        '#fef08a', '#facc15'],
  ['Zaprat',      'Electric', 1, 'quadruped',       '#fde047', '#475569'],
  ['Voltbug',     'Electric', 1, 'avian',           '#eab308', '#38bdf8'],
  ['Statichog',   'Electric', 2, 'quadruped',       '#facc15', '#78350f'],
  ['Joltfly',     'Electric', 2, 'avian',           '#fde047', '#a855f7'],
  ['Ampwolf',     'Electric', 3, 'quadruped',       '#eab308', '#0f172a'],
  ['Coilviper',   'Electric', 3, 'serpent',         '#facc15', '#06b6d4'],
  ['Surgehawk',   'Electric', 3, 'avian',           '#f59e0b', '#e0f2fe'],
  ['Magnetonx',   'Electric', 4, 'golem',           '#94a3b8', '#facc15'],
  ['Stormlynx',   'Electric', 4, 'quadruped-heavy', '#fde047', '#1e293b'],
  ['Thunderok',   'Electric', 5, 'avian',           '#ca8a04', '#fef9c3'],
  ['Voltairos',   'Electric', 5, 'biped',           '#facc15', '#38bdf8'],

  ['Frostpuff',   'Ice', 1, 'floating',        '#e0f2fe', '#7dd3fc'],
  ['Snowpip',     'Ice', 1, 'biped',           '#f8fafc', '#38bdf8'],
  ['Chillfox',    'Ice', 2, 'quadruped',       '#bae6fd', '#0ea5e9'],
  ['Iciclebat',   'Ice', 2, 'avian',           '#a5f3fc', '#6366f1'],
  ['Hailcrab',    'Ice', 2, 'golem',           '#67e8f9', '#1e40af'],
  ['Glaciowl',    'Ice', 3, 'avian',           '#e0f2fe', '#0284c7'],
  ['Rimebear',    'Ice', 3, 'quadruped-heavy', '#cbd5e1', '#22d3ee'],
  ['Cryostag',    'Ice', 4, 'quadruped',       '#f0f9ff', '#38bdf8'],
  ['Frostwyrm',   'Ice', 4, 'serpent',         '#67e8f9', '#e2e8f0'],
  ['Blizzardon',  'Ice', 4, 'golem',           '#94a3b8', '#a5f3fc'],
  ['Permafryx',   'Ice', 5, 'avian',           '#cffafe', '#0369a1'],
  ['Borealisk',   'Ice', 5, 'serpent',         '#e0f2fe', '#818cf8'],

  ['Pebblego',    'Ground', 1, 'golem',           '#64748b', '#38bdf8'],
  ['Sandmite',    'Ground', 1, 'quadruped',       '#d6b48c', '#92400e'],
  ['Claymole',    'Ground', 1, 'biped',           '#a16207', '#fde68a'],
  ['Dustarmad',   'Ground', 2, 'quadruped',       '#b08968', '#6b4226'],
  ['Shaleback',   'Ground', 2, 'quadruped-heavy', '#78716c', '#d6d3d1'],
  ['Terrabull',   'Ground', 3, 'quadruped-heavy', '#92400e', '#f59e0b'],
  ['Quartzgo',    'Ground', 3, 'golem',           '#71717a', '#f472b6'],
  ['Duneviper',   'Ground', 3, 'serpent',         '#ca8a04', '#78350f'],
  ['Basaltor',    'Ground', 4, 'golem',           '#44403c', '#f97316'],
  ['Tectonox',    'Ground', 4, 'quadruped-heavy', '#57534e', '#a8a29e'],
  ['Canyonith',   'Ground', 5, 'biped',           '#b45309', '#fef3c7'],
  ['Terralith',   'Ground', 5, 'golem',           '#292524', '#34d399'],

  ['Gloompip',    'Dark', 1, 'floating',        '#4c1d95', '#c084fc'],
  ['Shadebat',    'Dark', 1, 'avian',           '#312e81', '#a78bfa'],
  ['Inkling',     'Dark', 1, 'serpent',         '#1e1b4b', '#38bdf8'],
  ['Duskcat',     'Dark', 2, 'quadruped',       '#3b0764', '#f472b6'],
  ['Miretoad',    'Dark', 2, 'biped',           '#365314', '#a855f7'],
  ['Umbrafox',    'Dark', 3, 'quadruped',       '#1f2937', '#c084fc'],
  ['Noctowlx',    'Dark', 3, 'avian',           '#1e1b4b', '#fde047'],
  ['Dreadwolf',   'Dark', 3, 'quadruped-heavy', '#0f172a', '#ef4444'],
  ['Abyssmaw',    'Dark', 4, 'serpent',         '#111827', '#8b5cf6'],
  ['Voidraven',   'Dark', 4, 'avian',           '#09090b', '#a855f7'],
  ['Nightreap',   'Dark', 5, 'biped',           '#1e1b4b', '#f43f5e'],
  ['Eclipsor',    'Dark', 5, 'floating',        '#030712', '#e879f9'],

  ['Drakelet',    'Dragon', 2, 'biped',           '#ec4899', '#fde68a'],
  ['Scalewisp',   'Dragon', 2, 'floating',        '#a855f7', '#67e8f9'],
  ['Wyrmling',    'Dragon', 2, 'serpent',         '#10b981', '#fde047'],
  ['Opaldrake',   'Dragon', 3, 'quadruped',       '#e2e8f0', '#f472b6'],
  ['Galewyrm',    'Dragon', 3, 'avian',           '#14b8a6', '#f0f9ff'],
  ['Emberwyrm',   'Dragon', 3, 'serpent',         '#ea580c', '#fde047'],
  ['Tidewyrm',    'Dragon', 4, 'serpent',         '#0284c7', '#a5f3fc'],
  ['Jadefang',    'Dragon', 4, 'quadruped-heavy', '#059669', '#fde68a'],
  ['Starscale',   'Dragon', 4, 'avian',           '#6366f1', '#f9a8d4'],
  ['Astraldrake', 'Dragon', 5, 'quadruped-heavy', '#4f46e5', '#fef08a'],
  ['Chronowyrm',  'Dragon', 5, 'serpent',         '#0f172a', '#38bdf8'],
  ['Zenithor',    'Dragon', 5, 'avian',           '#db2777', '#fef08a']
];

function computeWork(element, tier) {
  const lv = Math.min(4, Math.max(1, Math.ceil(tier * 0.8))), s = {};
  switch (element) {
    case 'Fire':     s.kindling = lv; break;
    case 'Water':    s.watering = lv; s.transporting = Math.max(1, lv - 1); break;
    case 'Grass':    s.planting = lv; s.gathering = Math.max(1, lv - 1); break;
    case 'Electric': s.electricity = lv; s.handiwork = Math.max(1, lv - 1); break;
    case 'Ice':      s.cooling = lv; break;
    case 'Ground':   s.mining = lv; s.handiwork = Math.max(1, lv - 1); break;
    case 'Dark':     s.gathering = lv; s.handiwork = Math.max(1, lv - 1); break;
    case 'Dragon':   s.kindling = lv; s.mining = Math.max(1, lv - 1); break;
    default:         s.gathering = lv; s.lumbering = Math.max(1, lv - 1); s.handiwork = Math.max(1, lv - 1); break;
  }
  return s;
}

export const PALDEX = RAW_PALS.map(([name, element, tier, bodyArchetype, primary, secondary], idx) => {
  const base = ARCH_BASE_STATS[bodyArchetype], mult = 1 + (tier - 1) * 0.28, slug = name.toLowerCase();
  return {
    id: idx + 1, slug, dexNumber: idx + 1, name, element, secondaryElement: null, tier,
    levelRange: [Math.max(1, (tier - 1) * 9 + 1), Math.min(50, tier * 10)],
    biomeSpawns: BIOME_BY_ELEMENT[element],
    baseStats: {
      hp: Math.round(base.hp * mult), attack: Math.round(base.attack * mult),
      defense: Math.round(base.defense * mult), speed: +(base.speed * (1 + (tier - 1) * 0.05)).toFixed(2),
      stamina: Math.round(base.stamina * (1 + (tier - 1) * 0.1))
    },
    workSuitability: computeWork(element, tier),
    activeSkills: SKILL_BANK[element].slice(0, Math.min(4, tier + 1)),
    passiveTraits: [PASSIVE_BANK[idx % PASSIVE_BANK.length], PASSIVE_BANK[(idx * 3 + 5) % PASSIVE_BANK.length]],
    bodyArchetype, scale: +(0.86 + tier * 0.09).toFixed(2),
    palette: { primary, secondary, accent: ELEMENT_META[element].emissive },
    isAlphaBoss: false, modelPath: `/models/pals/${slug}.glb`
  };
});

export const PAL_BY_ID = new Map();
PALDEX.forEach((p) => { PAL_BY_ID.set(p.id, p); PAL_BY_ID.set(p.name.toLowerCase(), p); });
export const getPalById = (id) => PAL_BY_ID.get(typeof id === 'string' ? id.toLowerCase() : id) || PALDEX[0];
export const getPalsByBiome = (b) => PALDEX.filter((p) => p.biomeSpawns.includes(b));
export const getPalsByElement = (e) => PALDEX.filter((p) => p.element === e);

export const FIELD_ALPHAS = [
  ['meadow_king',   'Meadow Sovereign',    'aetherstag',  14, 140, -180,  2.1],
  ['meadow_ram',    'Fluffy Juggernaut',   'cloudmare',   11, -190, 160,  2.0],
  ['meadow_rooster','Gilded Herald',       'cluckorn',    12, 260, 220,   2.2],
  ['meadow_elder',  'Ancient Oak Warden',  'elderroot',   18, -320, -240, 2.3],
  ['autumn_fox',    'Grove Flamekeeper',   'flarefox',    20, -1820, -420,2.0],
  ['autumn_stag',   'Amber Antler Lord',   'brierstag',   19, -2280, -780,2.1],
  ['autumn_owl',    'Twilight Sentinel',   'noctowlx',    22, -2040, -960,2.1],
  ['autumn_wolf',   'Alpha Howl',          'dreadwolf',   24, -2480, -520,2.2],
  ['desert_bull',   'Dune Crusher',        'terrabull',   26, 2120, 1840, 2.2],
  ['desert_viper',  'Golden Coil',         'duneviper',   25, 2580, 1980, 2.1],
  ['desert_hawk',   'Tempest Talon',       'surgehawk',   27, 2290, 2410, 2.0],
  ['desert_golem',  'Canyon Colossus',     'canyonith',   32, 2640, 2260, 2.4],
  ['volc_horn',     'Obsidian Charger',    'magmahorn',   34, 2620, -2180,2.2],
  ['volc_drake',    'Molten Serpent',      'pyrodrake',   38, 3180, -2310,2.3],
  ['volc_wing',     'Ashwing Matriarch',   'cinderwing',  36, 2860, -2790,2.2],
  ['volc_golem',    'Basalt Behemoth',     'basaltor',    40, 3320, -2640,2.5],
  ['ice_bear',      'Tundra Monarch',      'rimebear',    30, -2490, -2620,2.2],
  ['ice_stag',      'Glacial Runner',      'cryostag',    33, -2960, -2710,2.1],
  ['ice_wyrm',      'Frostcoil Terror',    'frostwyrm',   36, -2680, -3120,2.3],
  ['ice_golem',     'Avalanche Titan',     'blizzardon',  41, -3080, -3020,2.4],
  ['ruin_eel',      'Reef Sovereign',      'coraleel',    28, -420, 4880, 2.1],
  ['ruin_ray',      'Trench Phantom',      'abyssray',    31, 640, 4920,  2.2],
  ['ruin_raven',    'Crypt Wing',          'voidraven',   35, 1180, 4640, 2.0],
  ['ruin_dragon',   'Starbound Guardian',  'starscale',   42, -980, 4740, 2.4]
].map(([id, title, palId, level, x, z, scale]) => ({
  id, title, palId, level, x, z, scale,
  rareDrop: { schematic: `schematic_${palId}`, ingots: Math.ceil(level / 6), megaSpheres: 2 }
}));

export const TOWER_BOSSES = [
  { id: 'tower_meadow',   arenaName: 'Verdant Sanctum Tower',  palId: 'verdantix', title: 'Arch-Keeper of the Plains', level: 22, x: 40,    z: -360,  biome: 'meadow',   reward: 'Ancient Seed Schematic' },
  { id: 'tower_autumn',   arenaName: 'Autumn Citadel Spire',   palId: 'voltairos', title: 'Stormlord of Amber Woods',  level: 30, x: -2150, z: -680,  biome: 'autumn',   reward: 'Thunder Core Blueprint' },
  { id: 'tower_desert',   arenaName: 'Sunscorch Obelisk',      palId: 'terralith', title: 'Monolith of the Dunes',     level: 36, x: 2420,  z: 2150,  biome: 'desert',   reward: 'Titan Armor Blueprint' },
  { id: 'tower_volcanic', arenaName: 'Obsidian Caldera Tower', palId: 'infernokh', title: 'Lord of Molten Ash',        level: 44, x: 2950,  z: -2450, biome: 'volcanic', reward: 'Inferno Cannon Schematic' },
  { id: 'tower_tundra',   arenaName: 'Glacial Crown Bastion',  palId: 'borealisk', title: 'Sovereign of Eternal Ice',  level: 46, x: -2750, z: -2850, biome: 'tundra',   reward: 'Cryo Saddle Blueprint' },
  { id: 'tower_ruins',    arenaName: 'Sunken Tide Keep',       palId: 'zenithor',  title: 'Ascendant Zenith Dragon',   level: 50, x: 0,     z: 4860,  biome: 'ruins',    reward: 'Crown of PalCraft Relic' }
];

if (typeof window !== 'undefined') {
  fetch('./data/pals.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (Array.isArray(data) && data.length > PALDEX.length) {
        PALDEX.length = 0;
        data.forEach((p) => { PALDEX.push(p); PAL_BY_ID.set(p.id, p); PAL_BY_ID.set(p.name.toLowerCase(), p); });
      }
    })
    .catch(() => {});
}