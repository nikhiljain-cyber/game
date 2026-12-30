/**
 * Pure, deterministic, JSON-serializable simulation state.
 * Zero Three.js or DOM dependencies so this runs identically in browser or Node.js.
 */
export class GameState {
  constructor(worldSeed = 4242) {
    this.tick = 0;
    this.worldSeed = worldSeed;
    this.timeOfDay = 0.36;
    this.dayCount = 1;
    this.weather = 'clear';

    this._counters = { player: 0, pal: 0, proj: 0, struct: 0, res: 0 };
    this.players = {};
    this.pals = {};
    this.projectiles = {};
    this.structures = {};
    this.resources = {};

    this.baseStorage = {
      wood: 8, stone: 6, fiber: 4, cloth: 0,
      ore: 2, ingot: 2, paldium: 4, berry: 4, wheat: 0, meal: 1, sphere: 6, mega: 1, ammo: 8
    };
    this.workbenchTier = 1;
    this.defeatedBosses = [];
    this.story = {
      completedMilestones: [],
      unlockedTablets: [],
      capturedElements: [],
      endingChoice: null,
      techPoints: 0
    };

    this._dirty = {
      players: new Set(),
      pals: new Set(),
      projectiles: new Set(),
      structures: new Set(),
      resources: new Set(),
      globals: true
    };
    this._removed = [];
  }

  nextId(prefix = 'pal') {
    this._counters[prefix] = (this._counters[prefix] || 0) + 1;
    return `${prefix}_${this._counters[prefix]}`;
  }

  markDirty(bucket, id = null) {
    if (bucket === 'globals') this._dirty.globals = true;
    else if (this._dirty[bucket] && id) this._dirty[bucket].add(id);
  }

  addEntity(bucket, entity) {
    if (!entity.id) entity.id = this.nextId(bucket.slice(0, -1));
    this[bucket][entity.id] = entity;
    this.markDirty(bucket, entity.id);
    return entity;
  }

  removeEntity(bucket, id) {
    if (this[bucket] && this[bucket][id]) {
      delete this[bucket][id];
      this._dirty[bucket]?.delete(id);
      this._removed.push({ bucket, id, tick: this.tick });
    }
  }

  createPlayer(id = this.nextId('player'), x = 0, y = 14, z = 6) {
    const player = {
      id,
      pos: { x, y, z },
      vel: { x: 0, y: 0, z: 0 },
      yaw: Math.PI,
      grounded: true,
      hp: 100, maxHp: 100,
      stamina: 100, maxStamina: 100,
      xp: 0, level: 1, xpNext: 100,
      activeSlot: 0,
      hasGlider: false,
      hasMusket: false,
      gliding: false,
      magAmmo: 4,
      rollTimer: 0,
      iframeTimer: 0,
      rollCd: 0,
      swingTimer: 0,
      reloadTimer: 0,
      summonedPalId: null,
      mountedPalId: null,
      party: []
    };
    return this.addEntity('players', player);
  }

  serializeSnapshot(deltaOnly = true) {
    if (!deltaOnly) {
      return {
        full: true,
        tick: this.tick,
        worldSeed: this.worldSeed,
        timeOfDay: +this.timeOfDay.toFixed(4),
        dayCount: this.dayCount,
        weather: this.weather,
        workbenchTier: this.workbenchTier,
        baseStorage: { ...this.baseStorage },
        defeatedBosses: [...this.defeatedBosses],
        story: JSON.parse(JSON.stringify(this.story)),
        players: structuredClone(this.players),
        pals: structuredClone(this.pals),
        projectiles: structuredClone(this.projectiles),
        structures: structuredClone(this.structures),
        resources: structuredClone(this.resources),
        removed: []
      };
    }

    const snap = {
      full: false,
      tick: this.tick,
      updated: {},
      removed: this._removed.map((r) => ({ bucket: r.bucket, id: r.id }))
    };

    if (this._dirty.globals) {
      snap.globals = {
        timeOfDay: +this.timeOfDay.toFixed(4),
        dayCount: this.dayCount,
        weather: this.weather,
        workbenchTier: this.workbenchTier,
        baseStorage: { ...this.baseStorage },
        defeatedBosses: [...this.defeatedBosses],
        story: JSON.parse(JSON.stringify(this.story))
      };
    }

    for (const bucket of ['players', 'pals', 'projectiles', 'structures', 'resources']) {
      const dirtyIds = this._dirty[bucket];
      if (dirtyIds.size > 0) {
        snap.updated[bucket] = {};
        for (const id of dirtyIds) {
          if (this[bucket][id]) snap.updated[bucket][id] = structuredClone(this[bucket][id]);
        }
      }
    }
    return snap;
  }

  clearDirtyFlags() {
    this._dirty.globals = false;
    this._dirty.players.clear();
    this._dirty.pals.clear();
    this._dirty.projectiles.clear();
    this._dirty.structures.clear();
    this._dirty.resources.clear();
    this._removed.length = 0;
  }

  applySnapshot(snap) {
    if (!snap) return;
    this.tick = snap.tick;

    if (snap.full) {
      this.worldSeed = snap.worldSeed;
      this.timeOfDay = snap.timeOfDay;
      this.dayCount = snap.dayCount;
      this.weather = snap.weather;
      this.workbenchTier = snap.workbenchTier;
      this.baseStorage = { ...snap.baseStorage };
      this.defeatedBosses = [...snap.defeatedBosses];
      this.story = JSON.parse(JSON.stringify(snap.story));
      for (const bucket of ['players', 'pals', 'projectiles', 'structures', 'resources']) {
        this[bucket] = structuredClone(snap[bucket] || {});
      }
      return;
    }

    if (snap.globals) {
      Object.assign(this, {
        timeOfDay: snap.globals.timeOfDay,
        dayCount: snap.globals.dayCount,
        weather: snap.globals.weather,
        workbenchTier: snap.globals.workbenchTier
      });
      this.baseStorage = { ...snap.globals.baseStorage };
      this.defeatedBosses = [...snap.globals.defeatedBosses];
      this.story = JSON.parse(JSON.stringify(snap.globals.story));
    }

    if (snap.updated) {
      for (const [bucket, records] of Object.entries(snap.updated)) {
        if (!this[bucket]) continue;
        for (const [id, data] of Object.entries(records)) {
          this[bucket][id] = structuredClone(data);
        }
      }
    }

    if (snap.removed) {
      for (const { bucket, id } of snap.removed) {
        if (this[bucket]) delete this[bucket][id];
      }
    }
  }
}