import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");

test("an empty Games plan is semantically re-evaluated even when the first pass says conversation", () => {
  const start = core.indexOf("const plannerHasGamesOwnership =");
  const end = core.indexOf("const plannerIdentifiesExecutableIntent =", start);
  assert.ok(start >= 0 && end > start, "Games semantic recovery predicate is missing.");
  const ownership = core.slice(start, end);
  assert.match(ownership, /context\.studio\.id === "games"/);
  assert.match(ownership, /orchestration\.leadStudio === "games"/);
  assert.match(ownership, /orchestration\.selectedStudios\.includes\("games"\)/);
  assert.match(ownership, /context\.universalMode && parsed\.executionPlan\.leadStudio === "games"/);
  assert.doesNotMatch(ownership, /context\.message|RegExp|\.match\(/);
  assert.match(core, /parsed\.deliverables\.length > 0 \|\|\s*plannerHasGamesOwnership/);
});

test("Games recovery preserves genuinely conversational questions as empty conversation plans", () => {
  const start = core.indexOf("// Recover planner-format failures before returning an empty work order.");
  const end = core.indexOf("// Never strand an explicit Audio Production request", start);
  assert.ok(start >= 0 && end > start, "Planner recovery block is missing.");
  const recovery = core.slice(start, end);
  assert.match(recovery, /If the request is genuinely conversational[\s\S]*?return an empty operations array/);
  assert.match(recovery, /const recoveredOperations = recoveredParsed\.executionPlan\.operations/);
  assert.match(recovery, /recoveredOperations\.length > 0/);
  assert.match(recovery, /parsed = recoveredParsed/);
  assert.match(recovery, /operations: \[\]/);
});
