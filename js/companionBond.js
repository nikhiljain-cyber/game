export const COMPANION_BOND_THRESHOLDS = [0, 120, 360, 720];
const DAMAGE_BONUS_BY_TIER = [0, 0.04, 0.09, 0.15];

export function getCompanionBond(companion) {
  if (!companion) return { xp: 0, tier: 0, damageMultiplier: 1, element: 'Neutral', progress: 0, nextThreshold: COMPANION_BOND_THRESHOLDS[1] };
  const xp = Math.max(0, Math.min(COMPANION_BOND_THRESHOLDS.at(-1), Number(companion.bondXp) || 0));
  let tier = 0;
  for (let i = 1; i < COMPANION_BOND_THRESHOLDS.length; i++) {
    if (xp >= COMPANION_BOND_THRESHOLDS[i]) tier = i;
    else break;
  }
  const currentThreshold = COMPANION_BOND_THRESHOLDS[tier];
  const nextThreshold = COMPANION_BOND_THRESHOLDS[tier + 1] ?? currentThreshold;
  const span = nextThreshold - currentThreshold;
  return {
    xp, tier, damageMultiplier: 1 + DAMAGE_BONUS_BY_TIER[tier],
    element: companion.spec?.element || companion.element || 'Neutral',
    progress: span > 0 ? (xp - currentThreshold) / span : 1,
    nextThreshold
  };
}

export function awardCompanionBond(companion, amount) {
  if (!companion || !Number.isFinite(Number(amount)) || Number(amount) <= 0) return getCompanionBond(companion);
  const previousTier = getCompanionBond(companion).tier;
  companion.bondXp = Math.min(COMPANION_BOND_THRESHOLDS.at(-1), (Number(companion.bondXp) || 0) + Number(amount));
  return { ...getCompanionBond(companion), previousTier };
}
