import test from "node:test";
import assert from "node:assert/strict";
import {
  GAME_ENGINE_CONTRACT_VERSION,
  GAME_CREATION_PRODUCTION_REQUIREMENTS,
  getRequiredGameVerificationChecks
} from "./nyx-production-contract.js";

test("shared CORE contract includes online live services without weakening offline games",()=>{
  assert.equal(GAME_ENGINE_CONTRACT_VERSION,3);
  assert.equal(GAME_CREATION_PRODUCTION_REQUIREMENTS.templateFallbackAllowed,false);
  assert.ok(GAME_CREATION_PRODUCTION_REQUIREMENTS.conditionalWorkstreams.includes("online-live-services"));
  assert.ok(GAME_CREATION_PRODUCTION_REQUIREMENTS.requiredEvidence.includes("online-authoritative-session-and-state-sync-when-requested"));
  const offline=getRequiredGameVerificationChecks("Create a single-player offline 3D puzzle game.");
  assert.ok(!offline.includes("onlineSessionLifecycle"));
  assert.ok(!offline.includes("teamObjectiveSync"));
});

test("large open worlds require chunk streaming and recovery evidence",()=>{
  const checks=getRequiredGameVerificationChecks("Create a massive open-world survival game with seamless world regions.");
  assert.ok(checks.includes("worldStreaming"));
});

test("online team games require authoritative sync, reconnect, security and load evidence",()=>{
  const checks=getRequiredGameVerificationChecks("Create an online multiplayer co-op team game with live sessions.");
  for(const key of ["onlineSessionLifecycle","authoritativeStateSync","teamObjectiveSync","reconnectAndLatencyRecovery","networkSecurityAndAntiCheat","concurrentPlayerLoad"])assert.ok(checks.includes(key),key);
});
