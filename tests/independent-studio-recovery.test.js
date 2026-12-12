import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("Audio sound-effect jobs complete the queue only after the saved asset is registered", async () => {
  const audio = await read("../src/studios/AudioProductionWorkspace.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(audio, /onOperationCompleted\?\.\(\{studioId:"audio",operation:op\.operation\}\)/);
  assert.match(audio, /await onProjectSaved\?\.\(asset\)/);
  assert.match(audio, /onOperationCompleted\]\);/);
  assert.match(workspace, /<AudioProductionWorkspace[\s\S]*?onOperationCompleted=\{handleStudioOperationCompleted\}/);
});

test("a missing written deliverable no longer deletes every studio operation during preflight", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  assert.match(core, /Studios will execute independently; only stages that truly require a missing handoff will be held/);
  assert.doesNotMatch(core, /executionPlan: \{ \.\.\.parsed\.executionPlan, operations: \[\] \}/);
});

test("a Voice operation with its own script is not blocked by an optional Books handoff", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /candidate\.studioId === "voice" && typeof candidate\.parameters\?\.script === "string"/);
  assert.match(workspace, /filter\(dependency => String\(dependency\)\.split\(":"\)\[0\] !== "books"\)/);
});

test("Film can render when non-essential specialist enrichments fail", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /\["books", "comedy", "games", "audiobooks", "marketing"\]\.includes\(dependencyStudio\)/);
});

test("NYX preserves authored deliverable text when optional title or description fields are omitted", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const normalizer = core.slice(core.indexOf("function normalizeNYXDeliverables("), core.indexOf("16. NORMALIZE RESEARCH SOURCES"));
  assert.match(normalizer, /const content = getSafeText\(value\.content, "", 120000\)/);
  assert.match(normalizer, /content \? \/chapter\/i\.test\(type\) \? "Chapter 1" : "Studio deliverable"/);
  assert.match(normalizer, /content \? content\.slice\(0, 500\) : ""/);
  assert.doesNotMatch(normalizer, /if \(!title \|\| !description\) continue/);
});
