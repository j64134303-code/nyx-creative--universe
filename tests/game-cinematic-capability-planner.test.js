import test from "node:test";
import assert from "node:assert/strict";
import { createGameCapabilityPlan } from "../src/studios/GameCapabilityPlanner.js";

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
