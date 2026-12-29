import test from "node:test";
import assert from "node:assert/strict";
import {
  GAME_ENGINE_CONTRACT_VERSION,
  GAME_CREATION_PRODUCTION_REQUIREMENTS,
  getRequiredGameVerificationChecks
} from "./nyx-production-contract.js";

test("shared CORE contract includes online live services without weakening offline games",()=>{
  assert.equal(GAME_ENGINE_CONTRACT_VERSION, 7);
  assert.equal(GAME_CREATION_PRODUCTION_REQUIREMENTS.templateFallbackAllowed,false);
  assert.ok(GAME_CREATION_PRODUCTION_REQUIREMENTS.conditionalWorkstreams.includes("online-live-services"));
  assert.ok(GAME_CREATION_PRODUCTION_REQUIREMENTS.requiredEvidence.includes("online-authoritative-session-and-state-sync-when-requested"));
  const offline=getRequiredGameVerificationChecks("Create a single-player offline 3D puzzle game.");
  assert.ok(!offline.includes("onlineSessionLifecycle"));
  assert.ok(!offline.includes("teamObjectiveSync"));
});

test("living worlds require distinct character and creature asset verification",()=>{
  assert.ok(GAME_CREATION_PRODUCTION_REQUIREMENTS.requiredEvidence.includes("distinct-main-character-and-population-models-and-animation-evidence-when-requested"));
  const checks=getRequiredGameVerificationChecks("Create a mystical forest with people, dinosaurs, exotic animals and monsters.");
  assert.ok(checks.includes("worldPopulationAssets"));
  const empty=getRequiredGameVerificationChecks("Create an abandoned empty station with no people or animals.");
  assert.ok(!empty.includes("worldPopulationAssets"));
  const emptyWithoutAnimalOnly=getRequiredGameVerificationChecks("Create an empty abandoned station with no animals.");
  assert.ok(!emptyWithoutAnimalOnly.includes("worldPopulationAssets"));
});

test("large open worlds require chunk streaming and recovery evidence",()=>{
  const checks=getRequiredGameVerificationChecks("Create a massive open-world survival game with seamless world regions.");
  assert.ok(checks.includes("worldStreaming"));
});

test("online team games require authoritative sync, reconnect, security and load evidence",()=>{
  const checks=getRequiredGameVerificationChecks("Create an online multiplayer co-op team game with live sessions.");
  for(const key of ["onlineSessionLifecycle","authoritativeStateSync","teamObjectiveSync","reconnectAndLatencyRecovery","networkSecurityAndAntiCheat","concurrentPlayerLoad"])assert.ok(checks.includes(key),key);
});
