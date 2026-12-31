import { createGameCinematicSequence } from "./GameCinematicSystems.js";
import { createGame2_5DScene } from "./Game2_5DSystems.js";
import { createGameEnvironmentSystem } from "./GameEnvironmentSystems.js";
import { createGameSurvivalNeedsSystem } from "./GameSurvivalSystems.js";
import { generateWorldCell, generateWorldChunk, generateGameWorld, validateWorldBlueprint, buildGameWorldGenerationScript } from "./GameWorldGeneration.js";
import { createCharacterBlueprint, validateCharacterBlueprint, sampleCharacterAnimation, buildGameCharacterBlueprintScript } from "./GameCharacterBlueprints.js";
import { createPhysicsWorld, buildGamePhysicsScript } from "./GamePhysicsSystems.js";
import { createPhysicsWorld3D, createBehaviourTree, createDestructibleWorld, createNPCPerceptionSystem, createGameSimulation, GAME_ADVANCED_SYSTEM_CAPABILITIES, buildGameAdvancedSystemsScript } from "./GameAdvancedSystems.js";
/**
 * NYX Game Runtime Systems — deterministic, engine-independent gameplay core.
 * Provides reusable game-state logic for browser/native renderer adapters.
 * Renderer-neutral 2D/3D simulation and AI primitives; production rendering,
 * navigation meshes and authoritative multiplayer remain engine integrations.
 */
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clean = (value, max = 160) => String(value ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const copy = value => JSON.parse(JSON.stringify(value));

export const GAME_RUNTIME_SYSTEMS = Object.freeze([
  { id: "world-state", label: "World state and deterministic regions", runtime: true },
  { id: "player-controller", label: "Player movement and traversal state", runtime: true },
  { id: "objectives-and-quests", label: "Objectives, quest journal and completion", runtime: true },
  { id: "dialogue-and-branching-choices", label: "Conditional dialogue and branching conversations", runtime: true },
  { id: "world-flags-and-conditionals", label: "World flags, requirements and consequence gates", runtime: true },
  { id: "inventory-and-equipment", label: "Inventory, quantities and equipment slots", runtime: true },
  { id: "crafting", label: "Recipe validation and resource crafting", runtime: true },
  { id: "health-and-combat", label: "Health, damage, defeat and recovery", runtime: true },
  { id: "npc-state-machines", label: "NPC perception and finite-state behaviour", runtime: true },
  { id: "npc-perception-memory", label: "NPC vision, hearing and decaying last-known-position memory", runtime: true },
  { id: "character-blueprints", label: "Renderer-neutral character rigs and animation poses", runtime: true },
  { id: "physics-2d", label: "Fixed-step 2D rigid-body collisions and triggers", runtime: true },
  { id: "physics-3d", label: "3D rigid-body collisions, raycasts and impulses", runtime: true },
  { id: "destructible-world", label: "Damageable props, structures, terrain and repair", runtime: true },
  { id: "behaviour-trees", label: "Bounded sequence, selector and condition/action AI trees", runtime: true },
  { id: "advanced-physics", label: "Rigid bodies, joints, destruction and ragdolls", runtime: false },
  { id: "vehicle-kinematics", label: "Arcade vehicle acceleration, steering and friction", runtime: true },
  { id: "economy-and-trading", label: "Currency, prices, buying and selling", runtime: true },
  { id: "building-and-placement", label: "Resource-cost structures and world placement", runtime: true },
  { id: "status-effects", label: "Timed player effects and periodic health changes", runtime: true },
  { id: "survival-needs", label: "Hunger, thirst, temperature, fatigue and exposure simulation", runtime: true },
  { id: "environment-and-weather", label: "Deterministic weather, climate, visibility and flood hazards", runtime: true },
  { id: "rendering-2-5d", label: "Layered depth, parallax and perspective composition", runtime: false },
  { id: "cinematic-sequencing", label: "Timed camera, actor, subtitle, effect and branch sequences", runtime: true },
  { id: "save-and-restore", label: "Versioned save, validation and restore", runtime: true },
  { id: "rendering-and-assets", label: "3D rendering, imported assets, rigging and animation", runtime: false },
  { id: "online-authority", label: "Authoritative multiplayer, matchmaking and anti-cheat", runtime: false }
]);

export function inferGameRuntimeSystems(spec = {}) {
  const mechanics = Array.isArray(spec.coreMechanics) ? spec.coreMechanics : spec.coreMechanics ? [spec.coreMechanics] : [];
  const genres = Array.isArray(spec.genres) ? spec.genres : spec.genres ? [spec.genres] : [];
  const features = Array.isArray(spec.features) ? spec.features : spec.features ? [spec.features] : [];
  const text = [spec.brief, spec.title, ...mechanics, ...genres, ...features].join(" ").toLowerCase();
  const has = pattern => pattern.test(text);
  const capabilities = spec.capabilities || {};
  const systems = ["world-state", "player-controller", "objectives-and-quests", "inventory-and-equipment", "destructible-world", "save-and-restore"];
  if (has(/dialogue|conversation|talk to|branching|choice|story|character relationship/) || capabilities.narrative) systems.push("dialogue-and-branching-choices", "world-flags-and-conditionals");
  if (has(/craft|resource|gather|harvest|mine|forage/)) systems.push("crafting");
  if (has(/combat|fight|enemy|battle|damage|health|weapon|shooter|defend|protect.*from/) || capabilities.combat) systems.push("health-and-combat");
  if (has(/npc|villager|enem(?:y|ies)|creature|companion|ally|character|avatar|monster|guard|patrol\\w*|stealth/) || capabilities.narrative || capabilities.openWorld) systems.push("npc-state-machines", "npc-perception-memory", "character-blueprints");
  if (capabilities.physics2D || spec.physics?.dimension === 2 || has(/2d platformer|2d physics|two-dimensional|platformer|top.?down 2d|2d collision/)) systems.push("physics-2d");
  if (capabilities.physics3D || spec.physics?.dimension === 3 || has(/3d physics|three-dimensional physics|rigid.?body|raycast|3d collision/)) systems.push("physics-3d");
  if (capabilities.destructibleWorld || has(/destructible|breakable|demolish|destroy(?:able)? (?:world|environment|terrain|building|prop)|damageable (?:environment|structure)/)) systems.push("destructible-world");
  if (capabilities.behaviourTrees || capabilities.advancedAI || has(/behavio[u]?r tree|advanced ai|intelligent (?:enemy|npc|character) ai|tactical ai/)) systems.push("behaviour-trees");
  if (has(/vehicle|car|truck|motorbike|drive|race|aircraft|boat|spaceship/) || capabilities.vehicles) systems.push("vehicle-kinematics");
  if (has(/trade|trading|merchant|shop|economy|currency|buy|sell|market/)) systems.push("economy-and-trading");
  if (has(/base.?building|build structures|build a base|construct|construction|city.?builder|settlement|place structures/)) systems.push("building-and-placement");
  if (has(/poison|burning|bleeding|regeneration|status effect|buff|debuff|stamina/) ) systems.push("status-effects");
  if (has(/hunger|thirst|starvation|dehydration|body temperature|hypothermia|heatstroke|fatigue|sleep deprivation|survival needs/)) systems.push("survival-needs", "status-effects", "health-and-combat");
  if (has(/weather|climate|storm|rain|flood|snow|fog|heatwave|blizzard/)) systems.push("environment-and-weather");
  // 2.5D projection primitives exist, but the renderer is not connected to the generated-game production pipeline. Do not advertise it as a ready runtime system.
  if (has(/cinematic|cutscene|camera track|subtitle track|film.?like sequence|voice.?over cue/)) systems.push("cinematic-sequencing");
  if (capabilities.threeDimensional || capabilities.openWorld) systems.push("rendering-and-assets");
  if (capabilities.multiplayer || spec.multiplayer) systems.push("online-authority");
  return [...new Set(systems)];
}

function hashSeed(seed, x, z) {
  const value = String(seed) + ":" + x + ":" + z;
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) { h ^= value.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967295;
}

export function createGameRuntime({ spec = {}, seed = "nyx-world", worldRadius = 64, saveData = null } = {}) {
  const radius = clamp(Math.floor(finite(worldRadius, 64)), 8, 4096);
  const runtimeSystems = inferGameRuntimeSystems(spec);
  const dialogueTrees = new Map();
  const cinematicSequences = new Map();
  const state = {
    version: 1,
    seed: clean(seed, 120) || "nyx-world",
    tick: 0,
    player: { x: 0, z: 0, health: 100, maxHealth: 100, stamina: 100, level: 1, experience: 0, defeated: false },
    inventory: {},
    equipment: {},
    quests: {},
    npcs: {},
    characters: {},
    vehicle: null,
    world: { radius, discoveredRegions: ["0:0"], flags: {} },
    events: [],
    dialogue: null,
    currency: 0,
    structures: [],
    statusEffects: {},
    survivalNeeds: null,
    environment: null,
    cinematics: {}
  };
  const survivalNeeds = createGameSurvivalNeedsSystem({ initialHealth: state.player.health });
  const environmentSystem = createGameEnvironmentSystem({ seed: String(seed) + ":environment", climate: spec.climate || "temperate" });
  state.survivalNeeds = survivalNeeds.snapshot();
  state.environment = environmentSystem.snapshot();
  const emit = (type, detail = {}) => {
    state.events.push({ tick: state.tick, type, detail: copy(detail) });
    if (state.events.length > 100) state.events.shift();
  };
  const api = {
    systems: runtimeSystems,
    generateWorldCell(options = {}) { return generateWorldCell({ seed: state.seed, ...options }); },
    generateWorldChunk(options = {}) { return generateWorldChunk({ seed: state.seed, ...options }); },
    generateWorld(options = {}) { return generateGameWorld({ seed: state.seed, ...options }); },
    validateWorldBlueprint(blueprint = {}) { return validateWorldBlueprint(blueprint); },
    createPhysicsWorld(options = {}) { return createPhysicsWorld(options); },
    createPhysicsWorld3D(options = {}) { return createPhysicsWorld3D(options); },
    createBehaviourTree(options = {}) { return createBehaviourTree(options); },
    createDestructibleWorld(options = {}) { return createDestructibleWorld(options); },
    createNPCPerceptionSystem(options = {}) { return createNPCPerceptionSystem(options); },
    createSimulation(options = {}) { return createGameSimulation({ seed: state.seed, ...options }); },
    getAdvancedSystemCapabilities() { return [...GAME_ADVANCED_SYSTEM_CAPABILITIES]; },
    create2_5DScene(options = {}) { return createGame2_5DScene(options); },
    createCinematicSequence(options = {}) {
      const id = clean(options.id || "cinematic-" + (cinematicSequences.size + 1), 120);
      if (!id) throw new Error("A cinematic sequence requires a valid id.");
      const sequence = createGameCinematicSequence(options);
      cinematicSequences.set(id, sequence);
      state.cinematics[id] = sequence.save();
      return sequence;
    },
    getCinematicSequence(id) { return cinematicSequences.get(clean(id, 120)) || null; },
    getSurvivalNeeds() { return survivalNeeds.snapshot(); },
    getEnvironment() { return environmentSystem.snapshot(); },
    getEnvironmentalHazards() { return environmentSystem.getHazards(); },
    setWeather(condition, intensity = 1, durationMinutes = 120) {
      const result = environmentSystem.setWeather(condition, intensity, durationMinutes);
      if (result.ok) state.environment = result.snapshot;
      return result;
    },
    advanceEnvironment(minutes = 1, localClimate = {}) {
      const snapshot = environmentSystem.advance(minutes, localClimate);
      state.environment = snapshot;
      emit("environment-advanced", { minutes, weather: snapshot.weather, waterLevel: snapshot.waterLevel });
      return { snapshot, hazards: environmentSystem.getHazards() };
    },
    advanceWorldTime(minutes = 1, localClimate = {}) {
      const environment = environmentSystem.advance(minutes, localClimate);
      const survival = survivalNeeds.advance(minutes, {
        ambientTemperatureC: environment.temperatureC,
        wet: environment.precipitation > 0.1,
        heatExposure: environment.temperatureC > 32 ? Math.min(5, (environment.temperatureC - 32) / 5) : 0,
        sheltered: localClimate.sheltered === true,
        exertion: localClimate.exertion || 0
      });
      state.environment = environment;
      state.survivalNeeds = survival;
      state.player.health = survival.health;
      state.player.defeated = !survival.alive;
      emit("world-time-advanced", { minutes, weather: environment.weather, health: survival.health });
      return { environment: copy(environment), survival: copy(survival), hazards: environmentSystem.getHazards() };
    },
    advanceSurvivalNeeds(minutes = 1, environment = {}) {
      const snapshot = survivalNeeds.advance(minutes, environment);
      state.player.health = snapshot.health;
      state.player.defeated = !snapshot.alive;
      state.survivalNeeds = snapshot;
      emit("survival-needs-advanced", { minutes: finite(minutes, 1), health: snapshot.health });
      return copy(snapshot);
    },
    consumeSurvivalItem(item = {}) {
      const result = survivalNeeds.consume(item);
      if (!result.ok) return result;
      const snapshot = result.snapshot;
      state.player.health = snapshot.health;
      state.player.defeated = !snapshot.alive;
      state.survivalNeeds = snapshot;
      emit("survival-item-consumed", { health: snapshot.health });
      return { ok: true, snapshot: copy(snapshot) };
    },
    applySurvivalCondition(condition, severity = 10) {
      const result = survivalNeeds.applyCondition(condition, severity);
      if (result.ok) state.survivalNeeds = result.snapshot;
      return result;
    },
    createCharacter(options = {}) {
      const blueprint = createCharacterBlueprint(options);
      const validation = validateCharacterBlueprint(blueprint);
      if (!validation.valid) return { ok: false, reason: "invalid-character-blueprint", errors: validation.errors };
      if (state.characters[blueprint.id]) return { ok: false, reason: "duplicate-character-id" };
      state.characters[blueprint.id] = copy(blueprint);
      emit("character-created", { id: blueprint.id, archetype: blueprint.archetype });
      return { ok: true, character: copy(blueprint) };
    },
    getCharacter(id) {
      const key = clean(id, 80);
      return state.characters[key] ? copy(state.characters[key]) : null;
    },
    sampleCharacterAnimation(id, animationName = "idle", elapsedSeconds = 0) {
      const key = clean(id, 80), character = state.characters[key];
      if (!character) return { ok: false, reason: "character-not-found" };
      return sampleCharacterAnimation(character, animationName, elapsedSeconds);
    },
    getWorldRegion(x, z) {
      const gx = Math.floor(finite(x) / 16), gz = Math.floor(finite(z) / 16);
      const roll = hashSeed(state.seed, gx, gz);
      const terrain = roll < 0.18 ? "water" : roll < 0.38 ? "forest" : roll < 0.55 ? "rocky" : roll < 0.72 ? "hills" : "plains";
      return { id: gx + ":" + gz, x: gx, z: gz, terrain, resource: roll > 0.82 ? "rare-crystal" : terrain === "forest" ? "wood" : terrain === "rocky" ? "stone" : null };
    },
    movePlayer(dx, dz) {
      if (state.player.defeated) return { ok: false, reason: "player-defeated" };
      const x = clamp(state.player.x + clamp(finite(dx), -10, 10), -radius, radius);
      const z = clamp(state.player.z + clamp(finite(dz), -10, 10), -radius, radius);
      state.player.x = x; state.player.z = z;
      const region = api.getWorldRegion(x, z);
      if (!state.world.discoveredRegions.includes(region.id)) state.world.discoveredRegions.push(region.id);
      emit("player-moved", { x, z, region: region.id });
      return { ok: true, player: copy(state.player), region };
    },
    collect(itemId, quantity = 1) {
      const id = clean(itemId, 80), amount = Math.floor(finite(quantity, 1));
      if (!id || amount < 1 || amount > 999) return { ok: false, reason: "invalid-item-or-quantity" };
      state.inventory[id] = (state.inventory[id] || 0) + amount;
      emit("item-collected", { itemId: id, quantity: amount });
      return { ok: true, quantity: state.inventory[id] };
    },
    equipItem(slot, itemId) {
      const equipmentSlot = clean(slot, 40), item = clean(itemId, 80);
      if (!equipmentSlot || !item || (state.inventory[item] || 0) < 1) return { ok: false, reason: "item-not-in-inventory" };
      state.equipment[equipmentSlot] = item;
      emit("item-equipped", { slot: equipmentSlot, itemId: item });
      return { ok: true, equipment: copy(state.equipment) };
    },
    useItem(itemId, effect = {}) {
      const item = clean(itemId, 80);
      if (!item || (state.inventory[item] || 0) < 1 || state.player.defeated) return { ok: false, reason: "item-unavailable" };
      const healing = clamp(finite(effect.health), 0, 100000);
      const stamina = clamp(finite(effect.stamina), 0, 100000);
      if (!healing && !stamina) return { ok: false, reason: "item-has-no-supported-effect" };
      state.inventory[item]--;
      if (!state.inventory[item]) delete state.inventory[item];
      state.player.health = Math.min(state.player.maxHealth, state.player.health + healing);
      if (healing > 0) survivalNeeds.heal(healing);
      state.survivalNeeds = survivalNeeds.snapshot();
      state.player.stamina = Math.min(100, state.player.stamina + stamina);
      emit("item-used", { itemId: item, healing, stamina });
      return { ok: true, player: copy(state.player) };
    },
    setWorldFlag(key, value) {
      const flag = clean(key, 80);
      if (!flag || !["string", "number", "boolean"].includes(typeof value)) return { ok: false, reason: "invalid-world-flag" };
      state.world.flags[flag] = typeof value === "string" ? clean(value, 160) : value;
      emit("world-flag-changed", { key: flag });
      return { ok: true, flags: copy(state.world.flags) };
    },
    meetsRequirements(requirements = {}) {
      const items = requirements.items && typeof requirements.items === "object" ? requirements.items : {};
      const itemsMet = Object.entries(items).every(([item, amount]) => (state.inventory[clean(item, 80)] || 0) >= Math.max(0, finite(amount)));
      const flags = requirements.flags && typeof requirements.flags === "object" ? requirements.flags : {};
      const flagsMet = Object.entries(flags).every(([key, value]) => state.world.flags[clean(key, 80)] === value);
      const quest = requirements.questId ? state.quests[clean(requirements.questId, 80)] : null;
      const questMet = !requirements.questId || quest?.status === (requirements.questStatus || "completed");
      const levelMet = state.player.level >= Math.max(1, finite(requirements.playerLevel, 1));
      return itemsMet && flagsMet && questMet && levelMet;
    },
    registerDialogue({ id, start, nodes } = {}) {
      const treeId = clean(id, 80), startId = clean(start, 80);
      if (!treeId || !startId || !nodes || typeof nodes !== "object" || !nodes[startId]) return { ok: false, reason: "invalid-dialogue-tree" };
      const normalized = {};
      for (const [rawNodeId, rawNode] of Object.entries(nodes)) {
        const nodeId = clean(rawNodeId, 80);
        if (!nodeId || !rawNode || typeof rawNode !== "object") continue;
        normalized[nodeId] = {
          text: clean(rawNode.text, 1200),
          choices: (Array.isArray(rawNode.choices) ? rawNode.choices : []).map(choice => ({
            id: clean(choice?.id, 80),
            text: clean(choice?.text, 240),
            next: choice?.next == null ? null : clean(choice.next, 80),
            requires: choice?.requires && typeof choice.requires === "object" ? copy(choice.requires) : {},
            actions: (Array.isArray(choice?.actions) ? choice.actions : []).filter(action => action && ["set-flag", "give-item", "start-quest", "complete-quest", "heal-player"].includes(action.type)).map(action => copy(action))
          })).filter(choice => choice.id && choice.text)
        };
      }
      if (!normalized[startId]) return { ok: false, reason: "dialogue-start-node-missing" };
      dialogueTrees.set(treeId, { id: treeId, start: startId, nodes: normalized });
      return { ok: true, dialogueId: treeId };
    },
    startDialogue(id) {
      const treeId = clean(id, 80), tree = dialogueTrees.get(treeId);
      if (!tree) return { ok: false, reason: "dialogue-not-found" };
      state.dialogue = { treeId, nodeId: tree.start, ended: false };
      emit("dialogue-started", { dialogueId: treeId });
      return { ok: true, node: api.getDialogueNode() };
    },
    getDialogueNode() {
      if (!state.dialogue || state.dialogue.ended) return null;
      const tree = dialogueTrees.get(state.dialogue.treeId), node = tree?.nodes[state.dialogue.nodeId];
      if (!node) return null;
      return { id: state.dialogue.nodeId, text: node.text, choices: node.choices.filter(choice => api.meetsRequirements(choice.requires)).map(choice => ({ id: choice.id, text: choice.text })) };
    },
    chooseDialogue(choiceId) {
      if (!state.dialogue || state.dialogue.ended) return { ok: false, reason: "no-active-dialogue" };
      const tree = dialogueTrees.get(state.dialogue.treeId), node = tree?.nodes[state.dialogue.nodeId];
      const choice = node?.choices.find(item => item.id === clean(choiceId, 80));
      if (!choice || !api.meetsRequirements(choice.requires)) return { ok: false, reason: "choice-unavailable" };
      for (const action of choice.actions) {
        if (action.type === "set-flag") api.setWorldFlag(action.key, action.value);
        if (action.type === "give-item") api.collect(action.itemId, action.quantity || 1);
        if (action.type === "start-quest") api.addQuest(action.quest || {});
        if (action.type === "complete-quest") api.completeQuest(action.questId);
        if (action.type === "heal-player") api.healPlayer(action.amount);
      }
      if (choice.next && tree.nodes[choice.next]) state.dialogue.nodeId = choice.next;
      else state.dialogue.ended = true;
      emit("dialogue-choice-made", { dialogueId: tree.id, choiceId: choice.id });
      return { ok: true, node: api.getDialogueNode(), ended: state.dialogue.ended };
    },
    addQuest({ id, title, objective, reward = {} } = {}) {
      const key = clean(id, 80);
      if (!key || state.quests[key]) return { ok: false, reason: "invalid-or-duplicate-quest" };
      state.quests[key] = { id: key, title: clean(title || key), objective: clean(objective), status: "active", reward: reward && typeof reward === "object" && !Array.isArray(reward) ? copy(reward) : {} };
      emit("quest-added", { id: key });
      return { ok: true, quest: copy(state.quests[key]) };
    },
    completeQuest(id) {
      const quest = state.quests[clean(id, 80)];
      if (!quest || quest.status !== "active") return { ok: false, reason: "quest-not-active" };
      quest.status = "completed";
      for (const [item, amount] of Object.entries(quest.reward.items || {})) api.collect(item, amount);
      const xp = Math.max(0, Math.floor(finite(quest.reward.experience)));
      state.player.experience += xp;
      while (state.player.experience >= state.player.level * 100) {
        state.player.experience -= state.player.level * 100;
        state.player.level++;
        state.player.maxHealth += 10;
        state.player.health = Math.min(state.player.maxHealth, state.player.health + 10);
        emit("player-level-up", { level: state.player.level });
      }
      emit("quest-completed", { id: quest.id });
      return { ok: true, quest: copy(quest), player: copy(state.player) };
    },
    craft(recipe = {}) {
      const id = clean(recipe.id || "custom-recipe", 80);
      const inputs = recipe.inputs && typeof recipe.inputs === "object" ? recipe.inputs : {};
      const outputs = recipe.outputs && typeof recipe.outputs === "object" ? recipe.outputs : {};
      const entries = Object.entries(inputs).map(([key, amount]) => [clean(key, 80), Math.floor(finite(amount, -1))]);
      if (!entries.length || !Object.keys(outputs).length || entries.some(([key, amount]) => !key || amount < 1 || (state.inventory[key] || 0) < amount)) {
        return { ok: false, reason: "missing-or-invalid-crafting-resources" };
      }
      const outputEntries = Object.entries(outputs).map(([key, rawAmount]) => [clean(key, 80), Math.floor(finite(rawAmount, -1))]);
      if (outputEntries.some(([item, amount]) => !item || amount < 1 || amount > 999)) return { ok: false, reason: "invalid-crafting-output" };
      for (const [key, amount] of entries) {
        state.inventory[key] -= amount;
        if (!state.inventory[key]) delete state.inventory[key];
      }
      for (const [item, amount] of outputEntries) state.inventory[item] = (state.inventory[item] || 0) + amount;
      emit("item-crafted", { recipeId: id });
      return { ok: true, inventory: copy(state.inventory) };
    },
    damagePlayer(amount) {
      const damage = clamp(finite(amount), 0, 100000);
      if (state.player.defeated || damage <= 0) return { ok: false, reason: "invalid-damage-or-defeated" };
      state.player.health = Math.max(0, state.player.health - damage);
      survivalNeeds.damage(damage);
      state.survivalNeeds = survivalNeeds.snapshot();
      if (state.player.health === 0) { state.player.defeated = true; emit("player-defeated"); }
      else emit("player-damaged", { damage, health: state.player.health });
      return { ok: true, health: state.player.health, defeated: state.player.defeated };
    },
    attackNpc(id, damage = 10) {
      const npc = state.npcs[clean(id, 80)], amount = clamp(finite(damage), 0, 100000);
      if (!npc || npc.health <= 0 || amount <= 0) return { ok: false, reason: "npc-unavailable-or-invalid-damage" };
      npc.health = Math.max(0, npc.health - amount);
      if (npc.health === 0) {
        npc.state = "defeated";
        for (const [item, quantity] of Object.entries(npc.loot || {})) api.collect(item, quantity);
        state.player.experience += Math.max(0, Math.floor(finite(npc.experienceReward, 10)));
        emit("npc-defeated", { id: npc.id });
      } else emit("npc-damaged", { id: npc.id, health: npc.health });
      return { ok: true, npc: copy(npc) };
    },
    healPlayer(amount) {
      const healing = clamp(finite(amount), 0, 100000);
      if (state.player.defeated || healing <= 0) return { ok: false, reason: "invalid-healing-or-defeated" };
      state.player.health = Math.min(state.player.maxHealth, state.player.health + healing);
      survivalNeeds.heal(healing);
      state.survivalNeeds = survivalNeeds.snapshot();
      emit("player-healed", { healing });
      return { ok: true, health: state.player.health };
    },
    spawnNpc({ id, x = 0, z = 0, behaviour = "patrol", alertRadius = 8, health = 30, loot = {}, experienceReward = 10 } = {}) {
      const key = clean(id, 80);
      if (!key || state.npcs[key]) return { ok: false, reason: "invalid-or-duplicate-npc" };
      state.npcs[key] = { id: key, x: clamp(finite(x), -radius, radius), z: clamp(finite(z), -radius, radius), behaviour: ["idle", "patrol", "guard", "aggressive", "flee"].includes(behaviour) ? behaviour : "patrol", alertRadius: clamp(finite(alertRadius, 8), 1, 100), health: clamp(finite(health, 30), 1, 10000), state: "idle", loot: Object.fromEntries(Object.entries(loot && typeof loot === "object" ? loot : {}).map(([item, quantity]) => [clean(item, 80), Math.max(0, Math.floor(finite(quantity)))]).filter(([item, quantity]) => item && quantity > 0)), experienceReward: Math.max(0, Math.floor(finite(experienceReward, 10))) };
      emit("npc-spawned", { id: key });
      return { ok: true, npc: copy(state.npcs[key]) };
    },
    tick(delta = 1) {
      const steps = clamp(finite(delta, 1), 0, 5);
      state.tick += steps;
      for (const [effectId, effect] of Object.entries(state.statusEffects)) {
        const elapsed = Math.min(steps, effect.remaining);
        if (!state.player.defeated) {
          state.player.health = clamp(state.player.health + (effect.healingPerTick - effect.damagePerTick) * elapsed, 0, state.player.maxHealth);
          if (state.player.health === 0) { state.player.defeated = true; emit("player-defeated"); }
        }
        effect.remaining -= elapsed;
        if (effect.remaining <= 0) delete state.statusEffects[effectId];
      }
      survivalNeeds.setHealth(state.player.health, state.player.maxHealth);
      state.survivalNeeds = survivalNeeds.snapshot();
      for (const npc of Object.values(state.npcs)) {
        const distance = Math.hypot(state.player.x - npc.x, state.player.z - npc.z);
        if (npc.health <= 0) { npc.state = "defeated"; continue; }
        if (npc.behaviour === "aggressive" && distance <= npc.alertRadius) {
          npc.state = "chasing";
          const speed = 0.12 * steps, divisor = distance || 1;
          npc.x += (state.player.x - npc.x) / divisor * speed;
          npc.z += (state.player.z - npc.z) / divisor * speed;
        } else if (npc.behaviour === "flee" && distance <= npc.alertRadius) {
          npc.state = "fleeing";
          const speed = 0.15 * steps, divisor = distance || 1;
          npc.x -= (state.player.x - npc.x) / divisor * speed;
          npc.z -= (state.player.z - npc.z) / divisor * speed;
        } else if (npc.behaviour === "guard") npc.state = "guarding";
        else if (npc.behaviour === "patrol") { npc.state = "patrolling"; npc.x += Math.sin(state.tick + npc.id.length) * 0.025 * steps; }
        else npc.state = "idle";
      }
      return api.snapshot();
    },
    earnCurrency(amount) {
      const value = Math.floor(finite(amount));
      if (value <= 0 || value > 100000000) return { ok: false, reason: "invalid-currency-amount" };
      state.currency += value;
      emit("currency-earned", { amount: value });
      return { ok: true, currency: state.currency };
    },
    trade({ itemId, quantity = 1, unitPrice = 1, side = "buy" } = {}) {
      const item = clean(itemId, 80), amount = Math.floor(finite(quantity, 1)), price = Math.floor(finite(unitPrice, 1));
      if (!item || amount < 1 || amount > 999 || price < 1 || price > 1000000 || !["buy", "sell"].includes(side)) return { ok: false, reason: "invalid-trade" };
      const total = amount * price;
      if (side === "buy") {
        if (state.currency < total) return { ok: false, reason: "insufficient-currency" };
        state.currency -= total; api.collect(item, amount);
      } else {
        if ((state.inventory[item] || 0) < amount) return { ok: false, reason: "insufficient-items" };
        state.inventory[item] -= amount;
        if (!state.inventory[item]) delete state.inventory[item];
        state.currency += total;
      }
      emit("trade-completed", { itemId: item, quantity: amount, total, side });
      return { ok: true, currency: state.currency, inventory: copy(state.inventory) };
    },
    buildStructure({ id, x = 0, z = 0, cost = {} } = {}) {
      const key = clean(id, 80), px = clamp(finite(x), -radius, radius), pz = clamp(finite(z), -radius, radius);
      const costs = Object.entries(cost).map(([item, quantity]) => [clean(item, 80), Math.floor(finite(quantity, -1))]);
      if (!key || state.structures.some(item => item.id === key) || !costs.length || costs.some(([item, quantity]) => !item || quantity < 1 || (state.inventory[item] || 0) < quantity)) return { ok: false, reason: "invalid-structure-or-missing-resources" };
      if (state.structures.some(item => Math.hypot(item.x - px, item.z - pz) < 1.5)) return { ok: false, reason: "placement-overlap" };
      for (const [item, quantity] of costs) {
        state.inventory[item] -= quantity;
        if (!state.inventory[item]) delete state.inventory[item];
      }
      const structure = { id: key, x: px, z: pz, builtAtTick: state.tick };
      state.structures.push(structure);
      emit("structure-built", { id: key, x: px, z: pz });
      return { ok: true, structure: copy(structure) };
    },
    applyStatusEffect({ id, duration = 1, damagePerTick = 0, healingPerTick = 0 } = {}) {
      const key = clean(id, 80), remaining = clamp(finite(duration), 0, 100000), damage = clamp(finite(damagePerTick), 0, 10000), healing = clamp(finite(healingPerTick), 0, 10000);
      if (!key || remaining <= 0 || (!damage && !healing) || (damage && healing)) return { ok: false, reason: "invalid-status-effect" };
      state.statusEffects[key] = { id: key, remaining, damagePerTick: damage, healingPerTick: healing };
      emit("status-effect-applied", { id: key, duration: remaining });
      return { ok: true, effect: copy(state.statusEffects[key]) };
    },
        createVehicle({ id = "vehicle", acceleration = 0.08, maxSpeed = 1.2, turnRate = 0.06 } = {}) {
      state.vehicle = { id: clean(id, 80), speed: 0, heading: 0, x: state.player.x, z: state.player.z, acceleration: clamp(finite(acceleration, 0.08), 0.001, 2), maxSpeed: clamp(finite(maxSpeed, 1.2), 0.05, 20), turnRate: clamp(finite(turnRate, 0.06), 0.001, 1), occupied: false };
      emit("vehicle-created", { id: state.vehicle.id });
      return copy(state.vehicle);
    },
    enterVehicle() {
      if (!state.vehicle) return { ok: false, reason: "no-vehicle" };
      state.vehicle.occupied = true;
      emit("vehicle-entered", { id: state.vehicle.id });
      return { ok: true, vehicle: copy(state.vehicle) };
    },
    driveVehicle(throttle = 0, steering = 0) {
      const v = state.vehicle;
      if (!v || !v.occupied) return { ok: false, reason: "vehicle-not-occupied" };
      v.speed = clamp(v.speed + clamp(finite(throttle), -1, 1) * v.acceleration, -v.maxSpeed * 0.45, v.maxSpeed);
      v.speed *= 0.985;
      v.heading += clamp(finite(steering), -1, 1) * v.turnRate * Math.min(1, Math.abs(v.speed) + 0.1);
      v.x = clamp(v.x + Math.sin(v.heading) * v.speed, -radius, radius);
      v.z = clamp(v.z + Math.cos(v.heading) * v.speed, -radius, radius);
      state.player.x = v.x; state.player.z = v.z;
      emit("vehicle-moved", { x: v.x, z: v.z, speed: v.speed });
      return { ok: true, vehicle: copy(v) };
    },
    save() {
      state.survivalNeeds = survivalNeeds.snapshot();
      state.environment = environmentSystem.snapshot();
      state.cinematics = Object.fromEntries([...cinematicSequences.entries()].map(([id, sequence]) => [id, sequence.save()]));
      return { schemaVersion: 1, state: copy(state) };
    },
    load(payload) {
      const record = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
      if (!record(payload) || payload.schemaVersion !== 1 || !record(payload.state) || payload.state.version !== 1 || !record(payload.state.player) || !record(payload.state.inventory)) return { ok: false, reason: "invalid-or-unsupported-save" };
      const restored = payload.state, player = restored.player;
      const maxHealth = finite(player.maxHealth, 0), health = finite(player.health, -1);
      if (!Number.isFinite(player.x) || !Number.isFinite(player.z) || maxHealth <= 0 || health < 0 || health > maxHealth) return { ok: false, reason: "invalid-player-save-state" };
      if (record(restored.survivalNeeds)) {
        if (finite(restored.survivalNeeds.health, -1) !== health) return { ok: false, reason: "survival-player-health-mismatch" };
        const survivalResult = survivalNeeds.load({ schemaVersion: 1, state: restored.survivalNeeds });
        if (!survivalResult.ok) return { ok: false, reason: "invalid-survival-save-state" };
      } else {
        survivalNeeds.setHealth(health, maxHealth);
      }
      if (record(restored.environment)) {
        const environmentResult = environmentSystem.load({ schemaVersion: 1, state: restored.environment });
        if (!environmentResult.ok) return { ok: false, reason: "invalid-environment-save-state" };
      }
      Object.assign(state, copy(restored));
      cinematicSequences.clear();
      state.cinematics = {};
      if (record(restored.cinematics)) {
        for (const [id, savedSequence] of Object.entries(restored.cinematics).slice(0, 100)) {
          if (!record(savedSequence) || !record(savedSequence.definition) || !savedSequence.state) return { ok: false, reason: "invalid-cinematic-save-state" };
          const sequence = createGameCinematicSequence(savedSequence.definition);
          const sequenceResult = sequence.load(savedSequence);
          if (!sequenceResult.ok) return { ok: false, reason: "invalid-cinematic-save-state" };
          cinematicSequences.set(clean(id, 120), sequence);
          state.cinematics[clean(id, 120)] = sequence.save();
        }
      }
      state.player = { ...state.player, ...player, maxHealth, health };
      state.inventory = record(restored.inventory) ? restored.inventory : {};
      state.equipment = record(restored.equipment) ? restored.equipment : {};
      state.quests = record(restored.quests) ? restored.quests : {};
      state.npcs = record(restored.npcs) ? restored.npcs : {};
      state.characters = record(restored.characters) ? restored.characters : {};
      state.world = { radius, discoveredRegions: ["0:0"], flags: {}, ...(record(restored.world) ? restored.world : {}) };
      state.world.radius = radius;
      state.world.flags = record(state.world.flags) ? state.world.flags : {};
      state.events = Array.isArray(restored.events) ? restored.events.slice(-100) : [];
      state.dialogue = record(restored.dialogue) ? restored.dialogue : null;
      state.currency = Math.max(0, finite(restored.currency));
      state.structures = Array.isArray(restored.structures) ? restored.structures : [];
      state.statusEffects = record(restored.statusEffects) ? restored.statusEffects : {};
      state.survivalNeeds = survivalNeeds.snapshot();
      state.environment = environmentSystem.snapshot();
      emit("game-restored");
      return { ok: true, snapshot: api.snapshot() };
    },
    snapshot() { return copy(state); }
  };
  if (saveData) {
    const result = api.load(saveData);
    if (!result.ok) throw new Error("Could not restore game save: " + result.reason);
  }
  return api;
}

/** Inline the self-contained gameplay core into standalone HTML game exports. */
export function buildGameRuntimeScript() {
  return [
    buildGameWorldGenerationScript({ includeSharedHelpers: false }),
    buildGameCharacterBlueprintScript({ includeSharedHelpers: false }),
    buildGamePhysicsScript({ includeSharedHelpers: false }),
    buildGameAdvancedSystemsScript({ includeSharedHelpers: false }),
    "const clamp = " + clamp.toString() + ";",
    "const finite = " + finite.toString() + ";",
    "const clean = " + clean.toString() + ";",
    "const copy = " + copy.toString() + ";",
    "const hashSeed = " + hashSeed.toString() + ";",
    "const inferGameRuntimeSystems = " + inferGameRuntimeSystems.toString() + ";",
    "const GAME_RUNTIME_SYSTEMS = " + JSON.stringify(GAME_RUNTIME_SYSTEMS) + ";",
    "const createGameSurvivalNeedsSystem = " + createGameSurvivalNeedsSystem.toString() + ";",
    "const createGameEnvironmentSystem = " + createGameEnvironmentSystem.toString() + ";",
    "const createGame2_5DScene = " + createGame2_5DScene.toString() + ";",
    "const createGameCinematicSequence = " + createGameCinematicSequence.toString() + ";",
    "const createGameRuntime = " + createGameRuntime.toString() + ";"
  ].join("\n");
}
