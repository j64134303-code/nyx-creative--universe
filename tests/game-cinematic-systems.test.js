import test from "node:test";
import assert from "node:assert/strict";
import { createGameCinematicSequence } from "../src/studios/GameCinematicSystems.js";
import { createGameRuntime, inferGameRuntimeSystems, GAME_RUNTIME_SYSTEMS, buildGameRuntimeScript } from "../src/studios/GameRuntimeSystems.js";
import { createGameProjectSpec } from "../src/studios/GameCreationArchitecture.js";

test("cinematic sequence interpolates camera and actor keyframes deterministically", () => {
  const sequence = createGameCinematicSequence({
    duration: 10,
    tracks: [
      { id: "main-camera", type: "camera", keyframes: [{ time: 0, value: { x: 0, zoom: 1 } }, { time: 10, value: { x: 100, zoom: 2 } }] },
      { id: "hero", type: "actor", keyframes: [{ time: 0, value: { x: 0, opacity: 1 } }, { time: 10, value: { x: 50, opacity: 0 } }] }
    ]
  });
  const frame = sequence.seek(5).frame;
  assert.deepEqual(frame.camera, { x: 50, zoom: 1.5 });
  assert.deepEqual(frame.actors.hero, { x: 25, opacity: 0.5 });
});

test("cinematic playback dispatches subtitle, audio and effect cues once and pauses at the end", () => {
  const sequence = createGameCinematicSequence({
    duration: 4,
    tracks: [
      { id: "caption", type: "subtitle", keyframes: [{ time: 0, value: "Run!" }, { time: 4, value: "Safe" }] },
      { id: "storm", type: "effect", keyframes: [{ time: 0, value: { intensity: 0.2 } }] },
      { id: "score", type: "audio", keyframes: [{ time: 0, value: { cue: "tension" } }] }
    ],
    cues: [{ id: "thunder", at: 2, type: "sound", target: "thunder", value: { volume: 0.8 } }]
  });
  assert.equal(sequence.snapshot().paused, true);
  sequence.play();
  const advanced = sequence.advance(2);
  assert.equal(advanced.events.length, 1);
  assert.equal(advanced.events[0].id, "thunder");
  assert.equal(advanced.snapshot.frame.subtitle, "Run!");
  assert.equal(advanced.snapshot.frame.effects.length, 1);
  assert.equal(advanced.snapshot.frame.audioCues[0].value.cue, "tension");
  assert.equal(sequence.advance(2).snapshot.paused, true);
  assert.equal(sequence.advance(1).events.length, 0);
  assert.equal(sequence.snapshot().time, 4);
});

test("cinematic branches gate their own cues and reject unknown branch names", () => {
  const sequence = createGameCinematicSequence({
    duration: 6,
    branches: ["escape", "hide"],
    cues: [
      { id: "escape-cue", at: 2, type: "event", branch: "escape" },
      { id: "hide-cue", at: 3, type: "event", branch: "hide" },
      { id: "shared-cue", at: 4, type: "event" }
    ]
  });
  assert.deepEqual(sequence.chooseBranch("unknown"), { ok: false, reason: "unknown-cinematic-branch" });
  assert.equal(sequence.chooseBranch("escape").ok, true);
  sequence.play();
  const first = sequence.advance(3);
  assert.deepEqual(first.events.map(event => event.id), ["escape-cue"]);
  assert.equal(sequence.chooseBranch("hide").ok, true);
  const second = sequence.advance(2);
  assert.deepEqual(second.events.map(event => event.id), ["shared-cue"]);
});

test("cinematic saves restore timeline, branch and fired cue history and reject malformed versions", () => {
  const original = createGameCinematicSequence({
    duration: 8,
    branches: ["rescue"],
    cues: [{ id: "alarm", at: 2, type: "audio", branch: "rescue" }]
  });
  original.chooseBranch("rescue");
  original.play();
  original.advance(3);
  const saved = original.save();
  const restored = createGameCinematicSequence({ duration: 8, cues: [{ id: "alarm", at: 2, type: "audio", branch: "rescue" }] });
  assert.equal(restored.load(saved).ok, true);
  assert.equal(restored.snapshot().time, 3);
  assert.equal(restored.snapshot().activeBranch, "rescue");
  restored.play();
  assert.equal(restored.advance(2).events.length, 0);
  assert.equal(restored.load({ schemaVersion: 99 }).ok, false);
});

test("cinematic sequencing is exposed by the shared game runtime and inferred from creator briefs", () => {
  const spec = createGameProjectSpec({
    title: "The Last Train",
    brief: "A cinematic horror adventure with cutscenes, camera tracks, branching voice-over and timed subtitles.",
    targetPlatforms: ["browser"]
  });
  assert.ok(spec.runtimeSystems.includes("cinematic-sequencing"));
  assert.ok(inferGameRuntimeSystems(spec).includes("cinematic-sequencing"));
  assert.ok(GAME_RUNTIME_SYSTEMS.some(system => system.id === "cinematic-sequencing" && system.runtime === true));
  const capability = spec.capabilityPlan.implementedCapabilities.find(item => item.id === "cinematic-sequences");
  assert.equal(capability?.ready, true);
  assert.equal(capability?.implementation, "runtime");

  const runtime = createGameRuntime({ spec });
  assert.ok(runtime.systems.includes("cinematic-sequencing"));
  const sequence = runtime.createCinematicSequence({
    duration: 2,
    tracks: [{ id: "camera", type: "camera", keyframes: [{ time: 0, value: { x: 0 } }, { time: 2, value: { x: 20 } }] }]
  });
  assert.equal(sequence.seek(1).frame.camera.x, 10);
});

test("game-level saves persist registered cinematic definitions, branch choices and playback position", () => {
  const spec = createGameProjectSpec({ brief: "A branching cinematic mystery with timed camera scenes.", targetPlatforms: ["browser"] });
  const game = createGameRuntime({ spec, seed: "cinematic-save" });
  const sequence = game.createCinematicSequence({
    id: "opening-scene",
    duration: 10,
    branches: ["rescue"],
    tracks: [{ id: "camera", type: "camera", keyframes: [{ time: 0, value: { x: 0 } }, { time: 10, value: { x: 100 } }] }],
    cues: [{ id: "alarm", at: 3, type: "audio", branch: "rescue" }]
  });
  sequence.chooseBranch("rescue");
  sequence.play();
  sequence.advance(4);
  const restored = createGameRuntime({ spec, seed: "different-seed", saveData: game.save() });
  const restoredSequence = restored.getCinematicSequence("opening-scene");
  assert.ok(restoredSequence);
  assert.equal(restoredSequence.snapshot().time, 4);
  assert.equal(restoredSequence.snapshot().activeBranch, "rescue");
  restoredSequence.play();
  assert.equal(restoredSequence.advance(2).events.length, 0);
  assert.equal(restoredSequence.seek(5).frame.camera.x, 50);
});

test("standalone game runtime exports the cinematic engine and capability registration", () => {
  const script = buildGameRuntimeScript();
  assert.match(script, /const createGameCinematicSequence =/);
  assert.match(script, /createCinematicSequence\(options = \{\}\)/);
  assert.match(script, /cinematic-sequencing/);
});
