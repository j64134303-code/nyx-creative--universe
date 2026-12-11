import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const core = readFileSync(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");

test("a new NYX chat opens the universal production workspace, not the reply-only chat path", () => {
  const start = app.indexOf("const startConversation = (studio) => {");
  const end = app.indexOf("\n  };", start);
  assert.notEqual(start, -1, "new-chat entry point exists");
  assert.notEqual(end, -1, "new-chat entry point closes");
  const launch = app.slice(start, end);
  assert.match(launch, /setWorkspaceStudioId\(studio\.id\)/);
  assert.match(launch, /setPage\("studio-workspace"\)/);
  assert.doesNotMatch(launch, /setPage\("chat"\)/);
});

test("the planner-selected lead studio remains authoritative in universal orchestration", () => {
  const start = core.indexOf("function buildOrchestrationFromExecutionPlan(");
  const end = core.indexOf("\n}\n", start);
  assert.notEqual(start, -1, "execution-plan orchestration exists");
  const orchestration = core.slice(start, end);
  assert.match(orchestration, /getStudio\(plan\.leadStudio\)\?\.id \|\| input\.studio\.id/);
});
