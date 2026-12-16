
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const temp = mkdtempSync(join(tmpdir(), "nyx-workflows-test-"));
const bundle = join(temp, "workflows.mjs");
execFileSync("npx", ["esbuild", "supabase/functions/nyx-brain/studio-workflows.ts", "--bundle", "--format=esm", "--platform=node", "--outfile=" + bundle], { stdio: "pipe" });
const { STUDIO_WORKFLOWS, validateAllStudioWorkflows, validateStudioWorkflow } = await import(pathToFileURL(bundle).href);
const expected = ["film","music","books","voice","games","marketing","characters","audio","animation","comedy","audiobooks","research"];

test("all twelve studios have a specialist workflow", () => {
  assert.deepEqual(Object.keys(STUDIO_WORKFLOWS).sort(), [...expected].sort());
  validateAllStudioWorkflows();
});

test("every studio workflow contains real review, verification, save and delivery stages", () => {
  for (const studioId of expected) {
    const stages = STUDIO_WORKFLOWS[studioId].stages;
    const kinds = new Set(stages.map(stage=>stage.kind));
    assert.ok(kinds.has("review"), studioId+" review");
    assert.ok(kinds.has("verify"), studioId+" verification");
    assert.ok(kinds.has("save"), studioId+" save");
    assert.ok(kinds.has("export") || kinds.has("publish"), studioId+" export/delivery");
  }
});

test("Research workflow inspects sources before evidence comparison and synthesis", () => {
  const stages = STUDIO_WORKFLOWS.research.stages;
  const inspection = stages.find(stage=>stage.id==="inspection");
  const verification = stages.find(stage=>stage.id==="verification");
  const synthesis = stages.find(stage=>stage.id==="synthesis");
  assert.ok(inspection && verification && synthesis);
  assert.ok(verification.dependsOn.includes("inspection"));
  assert.ok(synthesis.dependsOn.includes("verification"));
});

test("a standalone studio can skip optional research without skipping its actual work", () => {
  const stages = STUDIO_WORKFLOWS.books.stages;
  const research = stages.find(stage=>stage.id==="research");
  const draft = stages.find(stage=>stage.id==="draft");
  assert.equal(research.conditional,"if_research_needed");
  assert.ok(draft.dependsOn.includes("outline"));
  assert.ok(!draft.dependsOn.includes("research"));
});

test("all stage dependencies point to a real stage and graph has no cycles", () => {
  for (const workflow of Object.values(STUDIO_WORKFLOWS)) assert.doesNotThrow(()=>validateStudioWorkflow(workflow));
});

rmSync(temp, { recursive: true, force: true });
