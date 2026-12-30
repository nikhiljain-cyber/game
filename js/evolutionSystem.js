import * as THREE from 'three';

export function checkEvolutionEligibility(palInstance, inventory = {}, worldState = {}, palDef = null) {
  const def = palDef || palInstance?.spec || palInstance;
  const chain = def?.evolutionChain || [];
  const curStage = palInstance?.stage || 1;
  const nextStage = chain.find((s) => s.stage === curStage + 1);
  if (!nextStage) return { maxed: true, eligible: false, curStage, nextStage: null, levelCheck: null, catalystChecks: [], secondaryCheck: null };

  const curLv = palInstance.level || 1;
  const levelCheck = { met: curLv >= nextStage.requiredLevel, current: curLv, required: nextStage.requiredLevel };
  const catalystChecks = (nextStage.requiredCatalysts || []).map((req) => {
    const owned = inventory[req.itemId] || 0;
    return { itemId: req.itemId, owned, needed: req.qty, met: owned >= req.qty };
  });

  let secondaryCheck = null;
  const cond = nextStage.secondaryCondition;
  if (cond) {
    let met = true, current = 0, required = cond.value;
    if (cond.type === 'DEFEAT_ALPHA') { current = worldState.alphasDefeated || 0; met = current >= required; }
    else if (cond.type === 'MIN_SAN_BOND') { current = Math.round(palInstance.san ?? 85); met = current >= required; }
    else if (cond.type === 'TIME_OF_DAY') { const tod = worldState.timeOfDay ?? 0.36; const night = tod < 0.22 || tod > 0.78; current = night ? 'Night' : 'Day'; met = (cond.value === 'night' && night) || (cond.value === 'day' && !night); }
    else if (cond.type === 'CRAFT_COUNT') { current = worldState.craftCount || 0; met = current >= required; }
    else if (cond.type === 'VISIT_BIOME_TOWER') { current = (worldState.encounteredTowers || []).length; met = current >= 1; }
    secondaryCheck = { type: cond.type, label: cond.label, current, required, met };
  }
  return { maxed: false, eligible: levelCheck.met && catalystChecks.every((c) => c.met) && (secondaryCheck ? secondaryCheck.met : true), curStage, nextStage, levelCheck, catalystChecks, secondaryCheck };
}

export function applyEvolutionVisualsToRig(rig, nextStageObj, hex = '#fef08a') {
  if (!rig?.root || !nextStageObj?.visualOverrides) return;
  const ov = nextStageObj.visualOverrides;
  const base = rig.root.userData.baseScale ?? rig.root.scale.x;
  rig.root.userData.baseScale = base;
  rig.root.scale.setScalar(base * (ov.scaleMult || 1.25));
  if ((ov.addedFeatures || []).includes('crown_horns') && !rig.root.getObjectByName('evoCrown')) {
    const crown = new THREE.Group(); crown.name = 'evoCrown';
    const mat = new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.75 });
    [-1, 1].forEach((s) => { const h = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.52, 6), mat); h.position.set(s * 0.24, 0.38, 0.05); h.rotation.z = s * -0.42; crown.add(h); });
    (rig.joints?.head || rig.root).add(crown);
  }
}

export class EvolutionSystem {
  constructor({ vfx = null, audio = null, paldexManager = null, achievementsManager = null, onNotify = () => {} } = {}) {
    this.vfx = vfx; this.audio = audio; this.paldex = paldexManager; this.achievements = achievementsManager;
    this.onNotify = onNotify; this.activeSequence = null;
    window.addEventListener('keydown', (e) => { if (this.activeSequence && (e.code === 'Space' || e.code === 'Escape')) this.activeSequence.timer = 0; });
  }

  checkEligibility(pal, inv, ws, def = null) { return checkEvolutionEligibility(pal, inv, ws, def); }

  evolvePal(pal, { inventory = {}, worldState = {}, palDef = null, liveRig = null } = {}) {
    const def = palDef || pal?.spec || pal;
    const check = this.checkEligibility(pal, inventory, worldState, def);
    if (!check.eligible) return { ok: false, reason: check.maxed ? 'Max stage' : 'Requirements not met' };
    const next = check.nextStage;
    for (const r of next.requiredCatalysts) inventory[r.itemId] = Math.max(0, (inventory[r.itemId] || 0) - r.qty);

    pal.stage = next.stage; pal.formName = next.formName;
    const bs = def.baseStats || { hp: 70, attack: 14, defense: 10, speed: 6, stamina: 100 };
    const lvF = 1 + ((pal.level || 1) - 1) * 0.18, m = next.statMultipliers;
    pal.maxHp = pal.hp = Math.round(bs.hp * lvF * m.hp);
    pal.attack = pal.atk = Math.round(bs.attack * lvF * m.attack);
    pal.defense = Math.round(bs.defense * lvF * m.defense);
    pal.speed = +(bs.speed * m.speed).toFixed(2);
    pal.workSuitability = { ...(pal.workSuitability || def.workSuitability || {}) };
    for (const [wk, bonus] of Object.entries(next.workSuitabilityUpgrades || {})) pal.workSuitability[wk] = (pal.workSuitability[wk] || 0) + bonus;
    if (liveRig) applyEvolutionVisualsToRig(liveRig, next, def.palette?.accent);

    this.paldex?.recordEvolved?.(def.id, next.stage, pal.level || 1);
    this.achievements?.emit?.('evolve_pal', 1);
    const pos = liveRig?.root?.position || pal.pos || new THREE.Vector3(0, 14, 0);
    this.audio?.playLevelUp?.(); this.vfx?.spawnFlash?.(pos, 0xfef08a, 8, 0.45); this.vfx?.spawnRing?.(pos, 0x38bdf8, 0.6, 8.5, 0.75, 2.8);
    this.activeSequence = { timer: 1.8, pos: pos.clone(), acc: 0 };
    this.onNotify(`✨ Stage Upgraded! ${next.formName} (Stage ${next.stage})`, 'success');
    return { ok: true, newStage: next.stage, formName: next.formName };
  }

  update(dt) {
    if (!this.activeSequence) return;
    const s = this.activeSequence; s.timer -= dt; s.acc += dt;
    if (s.acc >= 0.05 && this.vfx) {
      s.acc = 0; const a = performance.now() * 0.012;
      this.vfx.emit(s.pos.x + Math.cos(a) * 1.4, s.pos.y + 0.3, s.pos.z + Math.sin(a) * 1.4, -Math.sin(a) * 1.5, 4.8, Math.cos(a) * 1.5, 0xfef08a, 2.1, 0.55, -1);
    }
    if (s.timer <= 0) { this.vfx?.spawnCaptureFirework?.(s.pos); this.activeSequence = null; }
  }

  decoratePartyCardWithBadge(cardEl, pal, inv, ws, onClick) {
    const ch = this.checkEligibility(pal, inv, ws);
    cardEl.querySelector('.evo-ready-badge')?.remove();
    if (!ch.eligible) return false;
    const b = document.createElement('button'); b.className = 'evo-ready-badge'; b.textContent = 'EVOLVE READY';
    b.style.cssText = 'margin-top:4px;padding:2px 7px;border:none;border-radius:999px;background:linear-gradient(135deg,#fde047,#34d399);color:#05201a;font:900 9px system-ui;cursor:pointer';
    b.onclick = (e) => { e.stopPropagation(); onClick?.(pal, ch); };
    cardEl.appendChild(b); return true;
  }
}