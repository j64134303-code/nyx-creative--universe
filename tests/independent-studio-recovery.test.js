import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("Audio sound-effect jobs complete the queue only after the saved asset is registered", async () => {
  const audio = await read("../src/studios/AudioProductionWorkspace.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(audio, /onOperationCompleted\?\.\(\{studioId:"audio",operation:op\.operation,executionId:execution\.id\}\)/);
  assert.match(audio, /await confirmStudioAssetHandoff\(onProjectSaved, asset,execution\.id\)/);
  assert.match(audio, /onOperationCompleted\]\);/);
  assert.match(workspace, /<AudioProductionWorkspace[\s\S]*?onOperationCompleted=\{result => handleStudioOperationCompleted\(\{ \.\.\.result, executionId: studioExecution\?\.id \|\| null \}\)\}/);
});

test("a missing written deliverable no longer deletes every studio operation during preflight", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /Studios will execute independently; only stages that truly require a missing handoff will be held/);
});

test("a Voice operation with its own script is not blocked by an optional Books handoff", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /candidate\.studioId === "voice" && typeof candidate\.parameters\?\.script === "string"/);
  assert.match(workspace, /filter\(dependency => String\(dependency\)\.split\(":"\)\[0\] !== "books"\)/);
});

test("Film can render when non-essential specialist enrichments fail", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /failedSpecialistHandoffs/);
  assert.match(workspace, /Film continued with available verified handoffs/);
  assert.doesNotMatch(workspace, /const filmBlockedBy = getFailedStudioDependency/);
});

test("NYX preserves authored deliverable text when optional title or description fields are omitted", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const normalizer = core.slice(core.indexOf("function normalizeNYXDeliverables("), core.indexOf("16. NORMALIZE RESEARCH SOURCES"));
  assert.match(normalizer, /const content = getSafeText\(value\.content, "", 120000\)/);
  assert.match(normalizer, /Chapter 1/);
  assert.match(normalizer, /Studio deliverable/);
  assert.match(normalizer, /content \? content\.slice\(0, 500\) : ""/);
  assert.doesNotMatch(normalizer, /if \(!title \|\| !description\) continue/);
});


test("Games and Research failures release the shared execution queue with explicit failure callbacks", async () => {
  const games = await read("../src/studios/GameProductionWorkspace.jsx");
  const research = await read("../src/studios/ResearchProductionWorkspace.jsx");
  assert.match(games, /Games Studio did not receive a complete game concept[\s\S]{0,240}onOperationFailed/);
  assert.match(games, /Game concept could not be saved[\s\S]{0,180}onOperationFailed/);
  assert.match(games, /console\\.error\\("NYX_GAME_PRODUCTION_BUILD_FAILURE"[\\s\\S]{0,900}onOperationFailed/);
  assert.match(research, /No direct downloadable media files were found; available previews and source pages remain references/);
  assert.match(research, /if\(inspectedCount===0\|\|independentDomains\.size<requiredIndependentSources\)[\s\S]{0,700}onOperationFailed/);
});
