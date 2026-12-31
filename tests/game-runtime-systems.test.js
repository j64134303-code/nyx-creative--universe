import test from "node:test";
import assert from "node:assert/strict";
import { createGameRuntime, inferGameRuntimeSystems, GAME_RUNTIME_SYSTEMS } from "../src/studios/GameRuntimeSystems.js";
import { createGameProjectSpec, buildGameProductionPlan } from "../src/studios/GameCreationArchitecture.js";

test("runtime system inference adapts to mixed creative briefs without fixed genre templates", () => {
  const spec = createGameProjectSpec({
    title: "Skyline Nomads",
    brief: "Explore a vast 3D world, drive vehicles, gather resources, craft tools, protect a village from creatures and complete quests."
  });
  for (const system of ["world-state", "player-controller", "objectives-and-quests", "inventory-and-equipment", "crafting", "health-and-combat", "npc-state-machines", "vehicle-kinematics", "rendering-and-assets"]) {
    assert.ok(spec.runtimeSystems.includes(system), "missing " + system);
  }
  assert.ok(buildGameProductionPlan(spec).includes("gameplay logic available"));
  assert.ok(GAME_RUNTIME_SYSTEMS.some(item => item.id === "online-authority" && item.runtime === false));
  assert.ok(GAME_RUNTIME_SYSTEMS.some(item => item.id === "rendering-2-5d" && item.runtime === false));
});

test("2.5D projection primitives are not advertised as a connected production renderer", async () => {
  const { createGameProjectSpec, assessGameBuildRequirements } = await import("../src/studios/GameCreationArchitecture.js");
  const spec = createGameProjectSpec({
    title: "Depth Test",
    brief: "Create a 2.5D hybrid game with parallax and layered depth.",
    dimensions: ["2d", "2.5d"],
    targetPlatforms: ["browser"]
  });
  assert.equal(spec.runtimeSystems.includes("rendering-2-5d"), false);
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(assessment.requiresEngineAdapter, true);
  assert.equal(assessment.dimensionPlan.renderers.find(renderer => renderer.mode === "2.5d")?.ready, false);
});

test("procedural world regions are deterministic for a seed and movement discovers regions", () => {
  const a = createGameRuntime({ seed: "same-world" });
  const b = createGameRuntime({ seed: "same-world" });
  assert.deepEqual(a.getWorldRegion(34, -17), b.getWorldRegion(34, -17));
  const moved = a.movePlayer(18, -4);
  assert.equal(moved.ok, true);
  assert.ok(a.snapshot().world.discoveredRegions.length > 1);
});

test("quests award items and experience, level up, and reject duplicate or repeated completion", () => {
  const game = createGameRuntime();
  assert.equal(game.addQuest({ id: "first", title: "First Steps", reward: { experience: 100, items: { coin: 4 } } }).ok, true);
  assert.equal(game.addQuest({ id: "first" }).ok, false);
  const result = game.completeQuest("first");
  assert.equal(result.ok, true);
  assert.equal(result.player.level, 2);
  assert.equal(game.snapshot().inventory.coin, 4);
  assert.equal(game.completeQuest("first").ok, false);
});

test("crafting checks all inputs and outputs before consuming resources", () => {
  const game = createGameRuntime();
  game.collect("herb", 2);
  assert.equal(game.craft({ id: "invalid", inputs: { herb: 1 }, outputs: { potion: 0 } }).ok, false);
  assert.equal(game.snapshot().inventory.herb, 2);
  assert.equal(game.craft({ id: "potion", inputs: { herb: 2 }, outputs: { potion: 1 } }).ok, true);
  assert.equal(game.snapshot().inventory.herb, undefined);
  assert.equal(game.snapshot().inventory.potion, 1);
  assert.equal(game.craft({ inputs: { herb: 1 }, outputs: { potion: 1 } }).ok, false);
});

test("health system supports damage, healing, defeat and rejects actions after defeat", () => {
  const game = createGameRuntime();
  assert.equal(game.damagePlayer(30).health, 70);
  assert.equal(game.healPlayer(20).health, 90);
  assert.equal(game.damagePlayer(200).defeated, true);
  assert.equal(game.movePlayer(1, 0).ok, false);
  assert.equal(game.healPlayer(10).ok, false);
});

test("NPC state machines patrol, guard, chase and flee based on behaviour and distance", () => {
  const game = createGameRuntime();
  game.spawnNpc({ id: "guard", behaviour: "guard" });
  game.spawnNpc({ id: "hunter", x: 4, behaviour: "aggressive", alertRadius: 10 });
  game.spawnNpc({ id: "deer", x: 3, behaviour: "flee", alertRadius: 10 });
  game.spawnNpc({ id: "walker", behaviour: "patrol" });
  const state = game.tick(1);
  assert.equal(state.npcs.guard.state, "guarding");
  assert.equal(state.npcs.hunter.state, "chasing");
  assert.equal(state.npcs.deer.state, "fleeing");
  assert.equal(state.npcs.walker.state, "patrolling");
});

test("vehicle kinematics require occupancy and update player position", () => {
  const game = createGameRuntime();
  assert.equal(game.driveVehicle(1, 0).ok, false);
  game.createVehicle({ id: "rover" });
  assert.equal(game.enterVehicle().ok, true);
  const result = game.driveVehicle(1, 0.5);
  assert.equal(result.ok, true);
  assert.notEqual(result.vehicle.x, 0);
  assert.equal(game.snapshot().player.x, result.vehicle.x);
});


test("equipment, consumables, world flags and conditional requirements work together", () => {
  const game = createGameRuntime();
  game.collect("iron-sword", 1);
  game.collect("healing-herb", 1);
  assert.equal(game.equipItem("main-hand", "iron-sword").ok, true);
  assert.equal(game.setWorldFlag("bridge-open", true).ok, true);
  game.damagePlayer(40);
  assert.equal(game.useItem("healing-herb", { health: 25 }).player.health, 85);
  assert.equal(game.meetsRequirements({ items: { "iron-sword": 1 }, flags: { "bridge-open": true }, playerLevel: 1 }), true);
  assert.equal(game.meetsRequirements({ flags: { "bridge-open": false } }), false);
});

test("NPC combat awards configured loot and experience exactly once", () => {
  const game = createGameRuntime();
  game.spawnNpc({ id: "cave-beast", health: 12, loot: { crystal: 2 }, experienceReward: 25 });
  assert.equal(game.attackNpc("cave-beast", 8).npc.health, 4);
  assert.equal(game.attackNpc("cave-beast", 8).npc.state, "defeated");
  assert.equal(game.snapshot().inventory.crystal, 2);
  assert.equal(game.snapshot().player.experience, 25);
  assert.equal(game.attackNpc("cave-beast", 8).ok, false);
});

test("versioned saves restore state and reject malformed save data", () => {
  const original = createGameRuntime({ seed: "save-world" });
  original.movePlayer(5, 2);
  original.collect("key", 1);
  original.earnCurrency(75);
  original.setWorldFlag("door-open", true);
  original.buildStructure({ id: "camp", x: 3, z: 3, cost: { key: 1 } });
  const save = original.save();
  const restored = createGameRuntime({ saveData: save });
  assert.equal(restored.snapshot().player.x, 5);
  assert.equal(restored.snapshot().inventory.key, undefined);
  assert.equal(restored.snapshot().currency, 75);
  assert.equal(restored.snapshot().world.flags["door-open"], true);
  assert.equal(restored.snapshot().structures.length, 1);
  assert.equal(restored.load({ schemaVersion: 99 }).ok, false);
});

test("branching dialogue hides gated choices and applies safe world-state actions", () => {
  const game = createGameRuntime();
  game.collect("old-key", 1);
  const registered = game.registerDialogue({
    id: "gatekeeper",
    start: "arrival",
    nodes: {
      arrival: {
        text: "The gatekeeper studies the key.",
        choices: [
          { id: "show-key", text: "Show the old key", requires: { items: { "old-key": 1 } }, next: "open", actions: [{ type: "set-flag", key: "gate-open", value: true }, { type: "give-item", itemId: "map-fragment", quantity: 1 }] },
          { id: "force-entry", text: "Force the gate", next: null, actions: [{ type: "set-flag", key: "gate-open", value: false }] }
        ]
      },
      open: { text: "The gate opens.", choices: [] }
    }
  });
  assert.equal(registered.ok, true);
  const start = game.startDialogue("gatekeeper");
  assert.equal(start.node.choices.length, 2);
  assert.equal(game.chooseDialogue("show-key").node.text, "The gate opens.");
  assert.equal(game.snapshot().world.flags["gate-open"], true);
  assert.equal(game.snapshot().inventory["map-fragment"], 1);
  assert.equal(game.chooseDialogue("force-entry").ok, false);
});

test("economy supports safe buying and selling with inventory and currency checks", () => {
  const game = createGameRuntime();
  game.earnCurrency(100);
  assert.equal(game.trade({ itemId: "rope", quantity: 2, unitPrice: 15, side: "buy" }).currency, 70);
  assert.equal(game.snapshot().inventory.rope, 2);
  assert.equal(game.trade({ itemId: "rope", quantity: 1, unitPrice: 20, side: "sell" }).currency, 90);
  assert.equal(game.snapshot().inventory.rope, 1);
  assert.equal(game.trade({ itemId: "boat", quantity: 1, unitPrice: 500, side: "buy" }).reason, "insufficient-currency");
});

test("building consumes materials, rejects overlapping placement and preserves world structures", () => {
  const game = createGameRuntime();
  game.collect("wood", 6);
  assert.equal(game.buildStructure({ id: "cabin", x: 4, z: 4, cost: { wood: 5 } }).ok, true);
  assert.equal(game.buildStructure({ id: "shed", x: 4.5, z: 4.5, cost: { wood: 1 } }).reason, "placement-overlap");
  assert.equal(game.snapshot().inventory.wood, 1);
  assert.equal(game.snapshot().structures.length, 1);
});

test("timed status effects apply periodic damage or healing and expire", () => {
  const game = createGameRuntime();
  assert.equal(game.applyStatusEffect({ id: "poison", duration: 2, damagePerTick: 5 }).ok, true);
  game.tick(1);
  assert.equal(game.snapshot().player.health, 95);
  game.tick(1);
  assert.equal(game.snapshot().player.health, 90);
  assert.equal(game.snapshot().statusEffects.poison, undefined);
});



test("2.5D projection helpers remain available without claiming a connected production renderer", () => {
  const spec = createGameProjectSpec({
    title: "Depth Garden",
    brief: "Create an isometric 2.5D world with layered parallax scenery and depth-aware characters.",
    dimensions: ["2.5D"],
    targetPlatforms: ["browser"]
  });
  assert.equal(spec.runtimeSystems.includes("rendering-2-5d"), false, "projection helpers are not a connected production renderer");
  assert.equal(spec.capabilityPlan.dimensionPlan.renderers.find(item => item.mode === "2.5d").ready, false);
  const game = createGameRuntime({ spec });
  const scene = game.create2_5DScene({ objects: [{ id: "player", x: 0, y: 0, z: 2 }] });
  assert.equal(scene.renderFrame()[0].id, "player");
});

test("survival needs are available as deterministic gameplay systems and persist with the shared game save", () => {
  const spec = createGameProjectSpec({
    title: "Cold Trail",
    brief: "Survive a frozen wilderness by managing hunger, thirst, body temperature, fatigue and health.",
    genre: "survival",
    targetPlatforms: ["browser"]
  });
  assert.ok(spec.runtimeSystems.includes("survival-needs"));
  assert.ok(GAME_RUNTIME_SYSTEMS.some(system => system.id === "survival-needs" && system.runtime));
  assert.ok(spec.capabilityPlan.implementedCapabilities.some(item => item.id === "survival-needs" && item.ready));
  const game = createGameRuntime({ spec });
  const before = game.getSurvivalNeeds();
  const after = game.advanceSurvivalNeeds(60, { ambientTemperatureC: 4, wet: true, exertion: 1 });
  assert.ok(after.hunger < before.hunger);
  assert.ok(after.thirst < before.thirst);
  assert.ok(after.fatigue > before.fatigue);
  assert.ok(after.bodyTemperatureC < 37);
  assert.equal(game.consumeSurvivalItem({ hunger: 25, thirst: 40, fatigue: 15 }).ok, true);
  game.damagePlayer(12);
  assert.equal(game.snapshot().player.health, game.getSurvivalNeeds().health);
  const saved = game.save();
  const restored = createGameRuntime({ spec, saveData: saved });
  assert.deepEqual(restored.getSurvivalNeeds(), game.getSurvivalNeeds());
  assert.equal(restored.snapshot().player.health, game.snapshot().player.health);
});


test("world time links scripted weather, flooding hazards and survival exposure into one saved game state", () => {
  const spec = createGameProjectSpec({
    title: "Monsoon Frontier",
    brief: "A survival simulation with rainstorms, floods, hunger, thirst and changing weather.",
    genre: "survival-simulation",
    climate: "tropical",
    targetPlatforms: ["browser"]
  });
  assert.ok(spec.runtimeSystems.includes("environment-and-weather"));
  const game = createGameRuntime({ spec, seed: "monsoon-frontier" });
  assert.equal(game.setWeather("storm", 1, 900).ok, true);
  const result = game.advanceWorldTime(600, { exertion: 1 });
  assert.equal(result.environment.weather, "storm");
  assert.equal(result.environment.flooded, true);
  assert.ok(result.hazards.some(item => item.id === "flooding"));
  assert.ok(result.survival.thirst < 100);
  assert.equal(game.snapshot().player.health, game.getSurvivalNeeds().health);
  const saved = game.save();
  const restored = createGameRuntime({ spec, seed: "different-seed", saveData: saved });
  assert.deepEqual(restored.getEnvironment(), game.getEnvironment());
  assert.deepEqual(restored.getSurvivalNeeds(), game.getSurvivalNeeds());
});

test("ordinary game creation language does not invent optional crafting, trading or base-building mechanics", () => {
  const systems = inferGameRuntimeSystems({ brief: "Build a game about exploring a mysterious floating island." });
  assert.ok(!systems.includes("crafting"));
  assert.ok(!systems.includes("economy-and-trading"));
  assert.ok(!systems.includes("building-and-placement"));
});

test("explicit feature requests activate specialist runtime systems even when the brief is short", () => {
  const spec = createGameProjectSpec({ brief: "Explore a floating island.", features: ["merchant trading", "crafting", "build structures"] });
  assert.ok(spec.runtimeSystems.includes("economy-and-trading"));
  assert.ok(spec.runtimeSystems.includes("crafting"));
  assert.ok(spec.runtimeSystems.includes("building-and-placement"));
});
