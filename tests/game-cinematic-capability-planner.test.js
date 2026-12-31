import test from "node:test";
import assert from "node:assert/strict";
import { createGameCapabilityPlan } from "../src/studios/GameCapabilityPlanner.js";
import { createGameProjectSpec, resolveGameEnginePlan } from "../src/studios/GameCreationArchitecture.js";

test("cinematic timeline is recognized as implemented when its runtime is connected", () => {
  const plan = createGameCapabilityPlan({
    brief: "A cinematic horror adventure with cutscenes, camera direction and cinematic timeline cues.",
    runtimeSystems: ["cinematic-sequencing"],
    targetPlatforms: ["browser"]
  });
  const capability = plan.implementedCapabilities.find(item => item.id === "cinematic-sequences");
  assert.ok(capability, "cinematic timeline should be in implemented capabilities");
  assert.equal(capability.ready, true);
  assert.deepEqual(capability.requiredSystems, ["cinematic-sequencing"]);
  assert.ok(!plan.buildRequiredCapabilities.some(item => item.id === "cinematic-sequences"));
});

test("cinematic timeline support does not falsely certify lip-sync or spatial audio", () => {
  const plan = createGameCapabilityPlan({
    brief: "A cutscene with lip-sync, voice-sync and spatial audio.",
    runtimeSystems: ["cinematic-sequencing"],
    targetPlatforms: ["browser"]
  });
  assert.ok(plan.implementedCapabilities.some(item => item.id === "cinematic-sequences"));
  const audio = plan.buildRequiredCapabilities.find(item => item.id === "cinematic-audio-synchronization");
  assert.ok(audio, "advanced cinematic audio must remain explicitly unimplemented");
  assert.equal(audio.ready, false);
});


test("ordinary cinematic horror language activates the connected sequencer without claiming advanced audio", () => {
  const spec = createGameProjectSpec({
    title: "Night Train",
    brief: "A cinematic horror adventure with cutscenes, camera tracks, branching choices and timed subtitles.",
    targetPlatforms: ["browser"]
  });
  const capability = spec.capabilityPlan.implementedCapabilities.find(item => item.id === "cinematic-sequences");
  assert.equal(capability?.ready, true);
  const adapters = resolveGameEnginePlan(spec);
  assert.ok(adapters.some(adapter => adapter.id === "nyx-cinematic-sequencer" && adapter.ready));
  assert.ok(!adapters.some(adapter => adapter.id === "cinematic-audio-pipeline"));
});

test("voice synchronization and spatial audio remain explicit adapter gaps", () => {
  const spec = createGameProjectSpec({
    title: "Synchronized Horror",
    brief: "A cinematic horror game with cutscenes, lip-sync, voice-sync and spatial audio.",
    targetPlatforms: ["browser"]
  });
  const adapters = resolveGameEnginePlan(spec);
  assert.ok(adapters.some(adapter => adapter.id === "nyx-cinematic-sequencer" && adapter.ready));
  assert.ok(adapters.some(adapter => adapter.id === "cinematic-audio-pipeline" && !adapter.ready));
  assert.ok(spec.capabilityPlan.buildRequiredCapabilities.some(item => item.id === "cinematic-audio-synchronization"));
});
