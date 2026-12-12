import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("all-studio requests attempt the configured AI planner before deterministic recovery", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const planner = core.slice(core.indexOf("async function generateNYXStructuredResponse"), core.indexOf("function ", core.indexOf("async function generateNYXStructuredResponse") + 20));
  assert.match(planner, /Always ask the configured AI planner/);
  assert.match(planner, /runNYXIntelligence\(/);
  assert.match(planner, /buildDeterministicAllStudioFallback\(context\)/);
  assert.doesNotMatch(planner.slice(0, planner.indexOf("let result = await runNYXIntelligence")), /providerCallsSkipped:\s*true/);
});

test("Tavily receives a bounded complete query after research directives are appended", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /query: safeString\(mediaOnlySearch/);
  assert.match(core, /, 1450\),\s*topic: "general"/);
  assert.match(core, /inside Tavily's 1,500-character limit/);
});

test("Orpheus WAV segments are checked and retried before being returned", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /function isCompleteWavPayload/);
  assert.match(core, /NYX Orpheus returned an incomplete WAV; retrying segment/);
  assert.match(core, /retryAttempt <= 3/);
  assert.match(core, /invalid WAV after 3 attempts/);
  assert.match(core, /recoveredWav/);
});

test("project asset uploads retry transient fetch/network failures without accepting failed saves", async () => {
  const assets = await read("../src/studios/ProjectAssets.js");
  assert.match(assets, /attempt < 3/);
  assert.match(assets, /upsert: attempt > 0/);
  assert.match(assets, /after 3 attempts/);
  assert.match(assets, /if \(recordError\)/);
});
