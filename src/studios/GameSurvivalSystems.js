const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, min, max) => Math.min(max, Math.max(min, finite(value, min)));
const copy = value => JSON.parse(JSON.stringify(value));

export function createGameSurvivalNeedsSystem({ saveData = null, config = {}, initialHealth = 100 } = {}) {
  const rules = {
    hungerDrainPerMinute: clamp(config.hungerDrainPerMinute ?? 0.08, 0, 100),
    thirstDrainPerMinute: clamp(config.thirstDrainPerMinute ?? 0.14, 0, 100),
    fatigueGainPerMinute: clamp(config.fatigueGainPerMinute ?? 0.05, 0, 20),
    temperatureAdjustmentPerMinute: clamp(config.temperatureAdjustmentPerMinute ?? 0.0015, 0, 5),
    starvationDamagePerMinute: clamp(config.starvationDamagePerMinute ?? 0.6, 0, 100),
    dehydrationDamagePerMinute: clamp(config.dehydrationDamagePerMinute ?? 1, 0, 100),
    exposureDamagePerMinute: clamp(config.exposureDamagePerMinute ?? 0.5, 0, 100),
    bleedingDamagePerMinute: clamp(config.bleedingDamagePerMinute ?? 1, 0, 100),
    infectionDamagePerMinute: clamp(config.infectionDamagePerMinute ?? 0.2, 0, 100)
  };
  const maxHealth = clamp(config.maxHealth ?? 100, 1, 100000);
  const initialState = () => ({
    version: 1,
    elapsedMinutes: 0,
    health: clamp(initialHealth, 0, maxHealth),
    maxHealth,
    hunger: 100,
    thirst: 100,
    bodyTemperatureC: 37,
    fatigue: 0,
    infection: 0,
    bleeding: 0,
    alive: clamp(initialHealth, 0, maxHealth) > 0,
    conditions: {},
    events: []
  });
  let state = initialState();
  const emit = (type, detail = {}) => {
    state.events.push({ minute: state.elapsedMinutes, type, detail: copy(detail) });
    if (state.events.length > 80) state.events.shift();
  };
  const damage = amount => {
    const value = clamp(amount, 0, 100000);
    if (!state.alive || value <= 0) return 0;
    const before = state.health;
    state.health = clamp(state.health - value, 0, state.maxHealth);
    if (state.health === 0) {
      state.alive = false;
      emit("survival-defeat", { cause: "survival-needs" });
    }
    return before - state.health;
  };
  const api = {
    rules: copy(rules),
    snapshot() { return copy(state); },
    advance(minutes = 1, environment = {}) {
      const elapsed = clamp(minutes, 0, 1440);
      if (!state.alive || elapsed <= 0) return api.snapshot();
      const ambient = clamp(environment.ambientTemperatureC ?? 22, -80, 80);
      const sheltered = environment.sheltered === true;
      const wet = environment.wet === true;
      const exertion = clamp(environment.exertion ?? 0, 0, 5);
      const heatExposure = clamp(environment.heatExposure ?? 0, 0, 5);
      state.elapsedMinutes += elapsed;
      state.hunger = clamp(state.hunger - rules.hungerDrainPerMinute * elapsed * (1 + exertion * 0.15), 0, 100);
      state.thirst = clamp(state.thirst - rules.thirstDrainPerMinute * elapsed * (1 + exertion * 0.25 + (ambient > 30 ? 0.35 : 0)), 0, 100);
      state.fatigue = clamp(state.fatigue + rules.fatigueGainPerMinute * elapsed * (1 + exertion), 0, 100);
      const exposure = (sheltered ? 0.12 : 1) * (wet ? 1.8 : 1);
      state.bodyTemperatureC += (ambient - state.bodyTemperatureC) * Math.min(1, rules.temperatureAdjustmentPerMinute * elapsed * exposure);
      state.bodyTemperatureC += heatExposure * 0.015 * elapsed;
      if (state.infection > 0) state.infection = clamp(state.infection + 0.015 * elapsed, 0, 100);
      const starvation = state.hunger <= 0 ? rules.starvationDamagePerMinute * elapsed : 0;
      const dehydration = state.thirst <= 0 ? rules.dehydrationDamagePerMinute * elapsed : 0;
      const coldOrHeat = state.bodyTemperatureC < 35 || state.bodyTemperatureC > 39 ? rules.exposureDamagePerMinute * elapsed : 0;
      const bleeding = state.bleeding > 0 ? rules.bleedingDamagePerMinute * (state.bleeding / 100) * elapsed : 0;
      const infection = state.infection > 0 ? rules.infectionDamagePerMinute * (state.infection / 100) * elapsed : 0;
      const totalDamage = starvation + dehydration + coldOrHeat + bleeding + infection;
      if (totalDamage > 0) damage(totalDamage);
      emit("survival-time-advanced", { minutes: elapsed, damage: totalDamage });
      return api.snapshot();
    },
    consume(item = {}) {
      if (!state.alive || !item || typeof item !== "object" || Array.isArray(item)) return { ok: false, reason: "invalid-item-or-player-defeated" };
      const effects = {
        hunger: clamp(item.hunger, 0, 100),
        thirst: clamp(item.thirst, 0, 100),
        health: clamp(item.health, 0, 100),
        fatigue: clamp(item.fatigue, 0, 100),
        temperatureC: clamp(item.temperatureC, -20, 20),
        infection: -clamp(item.infection, 0, 100),
        bleeding: -clamp(item.bleeding, 0, 100)
      };
      if (!Object.values(effects).some(value => value !== 0)) return { ok: false, reason: "item-has-no-survival-effect" };
      state.hunger = clamp(state.hunger + effects.hunger, 0, 100);
      state.thirst = clamp(state.thirst + effects.thirst, 0, 100);
      state.health = clamp(state.health + effects.health, 0, state.maxHealth);
      state.fatigue = clamp(state.fatigue - effects.fatigue, 0, 100);
      state.bodyTemperatureC = clamp(state.bodyTemperatureC + effects.temperatureC, -80, 80);
      state.infection = clamp(state.infection + effects.infection, 0, 100);
      state.bleeding = clamp(state.bleeding + effects.bleeding, 0, 100);
      state.conditions.infection = state.infection;
      state.conditions.bleeding = state.bleeding;
      state.alive = state.health > 0;
      emit("survival-item-consumed", effects);
      return { ok: true, snapshot: api.snapshot() };
    },
    applyCondition(condition, severity = 10) {
      const key = String(condition || "").trim().toLowerCase();
      if (!["infection", "bleeding"].includes(key) || !state.alive) return { ok: false, reason: "unsupported-condition" };
      state[key] = clamp(state[key] + clamp(severity, 0, 100), 0, 100);
      state.conditions[key] = state[key];
      emit("survival-condition-applied", { condition: key, severity: state[key] });
      return { ok: true, snapshot: api.snapshot() };
    },
    setHealth(value, maximum = state.maxHealth) {
      state.maxHealth = clamp(maximum, 1, 100000);
      state.health = clamp(value, 0, state.maxHealth);
      state.alive = state.health > 0;
      return api.snapshot();
    },
    heal(amount) {
      const value = clamp(amount, 0, 100);
      if (!state.alive || value <= 0) return { ok: false, reason: "invalid-healing-or-player-defeated" };
      state.health = clamp(state.health + value, 0, state.maxHealth);
      emit("survival-health-restored", { amount: value });
      return { ok: true, health: state.health };
    },
    damage,
    reset() { state = initialState(); emit("survival-reset"); return api.snapshot(); },
    save() { return { schemaVersion: 1, state: api.snapshot() }; },
    load(payload) {
      const record = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
      if (!record(payload) || payload.schemaVersion !== 1 || !record(payload.state) || payload.state.version !== 1) return { ok: false, reason: "invalid-or-unsupported-survival-save" };
      const restored = payload.state;
      const numeric = ["elapsedMinutes", "health", "maxHealth", "hunger", "thirst", "bodyTemperatureC", "fatigue", "infection", "bleeding"];
      if (numeric.some(key => !Number.isFinite(Number(restored[key]))) ||
        restored.elapsedMinutes < 0 || restored.maxHealth <= 0 || restored.maxHealth > 100000 ||
        restored.health < 0 || restored.health > restored.maxHealth ||
        ["hunger", "thirst", "fatigue", "infection", "bleeding"].some(key => restored[key] < 0 || restored[key] > 100) ||
        restored.bodyTemperatureC < -80 || restored.bodyTemperatureC > 80) return { ok: false, reason: "invalid-survival-state" };
      state = {
        ...initialState(),
        ...copy(restored),
        events: Array.isArray(restored.events) ? restored.events.slice(-80) : [],
        conditions: record(restored.conditions) ? copy(restored.conditions) : {},
        alive: restored.alive !== false && restored.health > 0
      };
      return { ok: true, snapshot: api.snapshot() };
    }
  };
  if (saveData) {
    const result = api.load(saveData);
    if (!result.ok) throw new Error("Could not restore survival needs: " + result.reason);
  }
  return api;
}
