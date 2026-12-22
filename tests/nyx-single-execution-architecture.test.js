import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { NYX_EXECUTION_FUNCTION, PRODUCTION_CONTRACT_VERSION } from "../src/studios/StudioProductionContract.js";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("the production app has exactly one planner/orchestrator endpoint", async () => {
  assert.equal(NYX_EXECUTION_FUNCTION, "nyx-core");
  assert.equal(PRODUCTION_CONTRACT_VERSION, 3);

  const [engine, workspace, pipeline, app] = await Promise.all([
    read("../src/studios/StudioEngine.js"),
    read("../src/studios/StudioWorkspace.jsx"),
    read("../src/studios/StudioExecutionPipeline.js"),
    read("../src/App.jsx")
  ]);

  assert.match(engine, /import \{ NYX_EXECUTION_FUNCTION \} from "\.\/StudioProductionContract\.js"/);
  assert.match(engine, /supabase\.functions\.invoke\(\s*NYX_EXECUTION_FUNCTION/);
  assert.match(workspace, /runStudioRequest\(/);
  assert.match(pipeline, /from "\.\.\/\.\.\/supabase\/functions\/nyx-core\/studio-operation-registry\.js"/);

  for (const [name, source] of [["StudioEngine", engine], ["StudioWorkspace", workspace], ["App", app]]) {
    assert.doesNotMatch(source, /nyx-brain/, name + " must not route creator requests through a parallel brain");
  }
});

test("the historical parallel brain cannot be deployed from the default branch", async () => {
  await assert.rejects(
    access(new URL("../.github/workflows/deploy-nyx-brain.yml", import.meta.url)),
    { code: "ENOENT" },
    "parallel NYX Brain deployment workflow must stay retired"
  );
  const architecture = await read("../docs/architecture/NYX_SHARED_EXECUTION.md");
  assert.match(architecture, /one planner\/orchestrator endpoint/);
  assert.match(architecture, /must not be deleted until/);
});
