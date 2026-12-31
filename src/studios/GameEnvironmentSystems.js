const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, min, max) => Math.min(max, Math.max(min, finite(value, min)));
const copy = value => JSON.parse(JSON.stringify(value));
const hash = (seed, bucket) => {
  const text = String(seed) + ":" + bucket;
  let value = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 16777619);
  }
  return (value >>> 0) / 4294967295;
};

export function createGameEnvironmentSystem({ seed = "nyx-environment", climate = "temperate", saveData = null } = {}) {
  const hash = (seedValue, bucket) => {
    const text = String(seedValue) + ":" + bucket;
    let value = 2166136261;
    for (let index = 0; index < text.length; index += 1) {
      value ^= text.charCodeAt(index);
      value = Math.imul(value, 16777619);
    }
    return (value >>> 0) / 4294967295;
  };
  const WEATHER = Object.freeze({
  clear: { precipitation: 0, wind: 0.15, visibility: 1, temperature: 2 },
  cloudy: { precipitation: 0.02, wind: 0.25, visibility: 0.9, temperature: 0 },
  rain: { precipitation: 0.55, wind: 0.45, visibility: 0.72, temperature: -2 },
  storm: { precipitation: 1, wind: 1, visibility: 0.42, temperature: -4 },
  fog: { precipitation: 0.04, wind: 0.12, visibility: 0.24, temperature: -1 },
  snow: { precipitation: 0.48, wind: 0.55, visibility: 0.58, temperature: -12 },
  heatwave: { precipitation: 0, wind: 0.1, visibility: 0.82, temperature: 12 },
  blizzard: { precipitation: 0.9, wind: 1, visibility: 0.16, temperature: -20 }
});
  const climates = {
    tropical: { base: 28, rainBias: 0.28, coldBias: 0 },
    arid: { base: 32, rainBias: -0.18, coldBias: 0 },
    arctic: { base: -8, rainBias: 0.02, coldBias: 0.35 },
    temperate: { base: 17, rainBias: 0, coldBias: 0 }
  };
  const climateId = Object.hasOwn(climates, climate) ? climate : "temperate";
  let profile = climates[climateId];
  const state = {
    version: 1,
    seed: String(seed || "nyx-environment").slice(0, 120),
    climate: climateId,
    elapsedMinutes: 0,
    day: 1,
    timeOfDayMinutes: 480,
    season: "spring",
    weather: "clear",
    intensity: 0,
    temperatureC: profile.base,
    windSpeed: 0.15,
    precipitation: 0,
    visibility: 1,
    waterLevel: 0,
    altitudeMeters: 0,
    flooded: false,
    scriptedWeatherRemaining: 0,
    events: []
  };
  const emit = (type, detail = {}) => {
    state.events.push({ minute: state.elapsedMinutes, type, detail: copy(detail) });
    if (state.events.length > 80) state.events.shift();
  };
  const seasonForDay = day => ["spring", "summer", "autumn", "winter"][Math.floor(((day - 1) % 360) / 90)];
  const generatedWeather = minute => {
    const bucket = Math.floor(minute / 90);
    const roll = hash(state.seed, bucket);
    const season = seasonForDay(Math.floor(minute / 1440) + 1);
    const cold = profile.coldBias + (season === "winter" ? 0.28 : season === "summer" ? -0.15 : 0);
    const rain = clamp(0.22 + profile.rainBias + (season === "spring" ? 0.12 : season === "summer" ? -0.08 : 0), 0.02, 0.75);
    if (cold > 0.55 && roll < cold * 0.45) return "blizzard";
    if (cold > 0.25 && roll < cold) return "snow";
    if (profile.base > 29 && season === "summer" && roll < 0.18) return "heatwave";
    if (roll < rain * 0.18) return "storm";
    if (roll < rain) return "rain";
    if (roll < rain + 0.1) return "fog";
    if (roll < rain + 0.32) return "cloudy";
    return "clear";
  };
  const recalculate = () => {
    const weather = WEATHER[state.weather] || WEATHER.clear;
    const hour = state.timeOfDayMinutes / 60;
    const daylight = Math.sin((hour - 6) / 12 * Math.PI);
    const seasonOffset = state.season === "summer" ? 7 : state.season === "winter" ? -9 : state.season === "autumn" ? -2 : 0;
    state.temperatureC = clamp(profile.base + seasonOffset + daylight * 5 + weather.temperature * state.intensity - state.altitudeMeters * 0.0065, -80, 65);
    state.windSpeed = clamp(weather.wind * state.intensity, 0, 1);
    state.precipitation = clamp(weather.precipitation * state.intensity, 0, 1);
    state.visibility = clamp(weather.visibility + (1 - state.intensity) * 0.15, 0.05, 1);
    state.flooded = state.waterLevel >= 1;
  };
  const api = {
    snapshot() { return copy(state); },
    getHazards() {
      const hazards = [];
      if (state.flooded) hazards.push({ id: "flooding", severity: clamp(state.waterLevel / 2, 0.1, 1) });
      if (state.weather === "storm" && state.intensity >= 0.6) hazards.push({ id: "lightning-and-high-winds", severity: state.intensity });
      if (state.weather === "blizzard") hazards.push({ id: "blizzard-exposure", severity: state.intensity });
      if (state.weather === "heatwave") hazards.push({ id: "extreme-heat", severity: state.intensity });
      if (state.visibility < 0.3) hazards.push({ id: "low-visibility", severity: 1 - state.visibility });
      return hazards;
    },
    forecast(minutesAhead = 60) {
      const futureMinute = state.elapsedMinutes + clamp(minutesAhead, 0, 10080);
      const condition = state.scriptedWeatherRemaining > minutesAhead ? state.weather : generatedWeather(futureMinute);
      return { weather: condition, minute: futureMinute, climate: state.climate };
    },
    setWeather(condition, intensity = 1, durationMinutes = 120) {
      const key = String(condition || "").toLowerCase();
      if (!Object.hasOwn(WEATHER, key)) return { ok: false, reason: "unsupported-weather-condition" };
      state.weather = key;
      state.intensity = clamp(intensity, 0, 1);
      state.scriptedWeatherRemaining = clamp(durationMinutes, 1, 10080);
      recalculate();
      emit("weather-scripted", { weather: key, intensity: state.intensity, durationMinutes: state.scriptedWeatherRemaining });
      return { ok: true, snapshot: api.snapshot(), hazards: api.getHazards() };
    },
    advance(minutes = 1, localClimate = {}) {
      const elapsed = clamp(minutes, 0, 1440);
      if (elapsed <= 0) return api.snapshot();
      state.elapsedMinutes += elapsed;
      state.timeOfDayMinutes = (state.timeOfDayMinutes + elapsed) % 1440;
      state.day = Math.floor(state.elapsedMinutes / 1440) + 1;
      state.season = seasonForDay(state.day);
      if (state.scriptedWeatherRemaining > 0) {
        state.scriptedWeatherRemaining = Math.max(0, state.scriptedWeatherRemaining - elapsed);
      }
      if (state.scriptedWeatherRemaining <= 0) {
        state.weather = generatedWeather(state.elapsedMinutes);
        state.intensity = 0.45 + hash(state.seed, Math.floor(state.elapsedMinutes / 90) + 91) * 0.55;
      }
      if (localClimate && Number.isFinite(Number(localClimate.altitudeMeters))) {
        state.altitudeMeters = clamp(localClimate.altitudeMeters, 0, 9000);
      }
      const runoff = state.precipitation * elapsed * 0.003;
      const evaporation = (state.temperatureC > 18 ? 0.0009 : 0.00025) * elapsed;
      state.waterLevel = clamp(state.waterLevel + runoff - evaporation, 0, 10);
      recalculate();
      emit("environment-advanced", { minutes: elapsed, weather: state.weather, waterLevel: state.waterLevel });
      return api.snapshot();
    },
    drainWater(amount = 0.1) {
      state.waterLevel = clamp(state.waterLevel - clamp(amount, 0, 10), 0, 10);
      recalculate();
      emit("water-drained", { waterLevel: state.waterLevel });
      return api.snapshot();
    },
    save() { return { schemaVersion: 1, state: api.snapshot() }; },
    load(payload) {
      const record = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
      if (!record(payload) || payload.schemaVersion !== 1 || !record(payload.state) || payload.state.version !== 1) return { ok: false, reason: "invalid-or-unsupported-environment-save" };
      const restored = payload.state;
      if (!Object.hasOwn(WEATHER, restored.weather) || !Object.hasOwn(climates, restored.climate) || !Number.isFinite(Number(restored.elapsedMinutes)) ||
        !Number.isFinite(Number(restored.waterLevel)) || restored.waterLevel < 0 || restored.waterLevel > 10 ||
        !Number.isFinite(Number(restored.intensity)) || restored.intensity < 0 || restored.intensity > 1 ||
        !Number.isFinite(Number(restored.timeOfDayMinutes)) || restored.timeOfDayMinutes < 0 || restored.timeOfDayMinutes >= 1440) return { ok: false, reason: "invalid-environment-state" };
      profile = climates[restored.climate];
      Object.assign(state, copy(restored));
      recalculate();
      return { ok: true, snapshot: api.snapshot() };
    }
  };
  if (saveData) {
    const result = api.load(saveData);
    if (!result.ok) throw new Error("Could not restore environment: " + result.reason);
  }
  recalculate();
  return api;
}
