import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { NYX_EXECUTION_FUNCTION, PRODUCTION_CONTRACT_VERSION } from "../src/studios/StudioProductionContract.js";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("the production app has exactly one planner/orchestrator endpoint", async () => {
  assert.equal(NYX_EXECUTION_FUNCTION, "nyx-core");
  assert.equal(PRODUCTION_CONTRACT_VERSION, 4);

  const [engine, workspace, pipeline, app, core, contractModule, songProducer, brain, intelligence, legacyDeploy] = await Promise.all([
    read("../src/studios/StudioEngine.js"),
    read("../src/studios/StudioWorkspace.jsx"),
    read("../src/studios/StudioExecutionPipeline.js"),
    read("../src/App.jsx"),
    read("../supabase/functions/nyx-core/index.ts"),
    read("../supabase/functions/_shared/nyx-production-contract.js"),
    read("../src/studios/SongProducerWorkspace.jsx"),
    read("../supabase/functions/nyx-brain/index.ts"),
    read("../supabase/functions/nyx-intelligence/index.ts"),
    read("../.github/workflows/deploy.yml")
  ]);

  assert.match(engine, /import \{ NYX_EXECUTION_FUNCTION \} from "\.\/StudioProductionContract\.js"/);
  assert.match(engine, /supabase\.functions\.invoke\(\s*NYX_EXECUTION_FUNCTION/);
  assert.match(workspace, /runStudioRequest\(/);
  assert.doesNotMatch(workspace, /action:\s*"classify_conversation_intent"/, "conversation intent must not use a second network request");
  assert.match(workspace, /conversationIntent:\s*conversationalIntent/, "the single planner request must receive the resolved conversational context");
  assert.match(workspace, /coreFilmResponse\.executionPlan\.contractVersion/);
  assert.match(workspace, /different production contract versions/);
  assert.match(workspace, /onCreatorRequest=\{brief => handleSubmit\(null, brief\)\}/);
  assert.doesNotMatch(songProducer, /runStudioRequest/);
  assert.match(songProducer, /onCreatorRequest\(brief\)/);
  assert.match(brain, /NYX_BRAIN_RETIRED/);
  assert.match(brain, /canonicalEndpoint: "nyx-core"/);
  assert.doesNotMatch(brain, /runNYXRequest|nyx_brain_runs|nyx_brain_operations/);
  assert.match(intelligence, /NYX_INTELLIGENCE_RETIRED/);
  assert.match(intelligence, /canonicalEndpoint: "nyx-core"/);
  assert.doesNotMatch(intelligence, /GEMINI_API_KEY|GROQ_API_KEY|generateContent|chat[/]completions/);
  assert.match(legacyDeploy, /Assert the legacy endpoint remains a retirement-only handler/);
  assert.match(legacyDeploy, /NYX_INTELLIGENCE_RETIRED/);
  assert.match(pipeline, /from "\.\.\/\.\.\/supabase\/functions\/nyx-core\/studio-operation-registry\.js"/);
  assert.match(engine, /NYX_EXECUTION_FUNCTION/);
  assert.match(core, /from "\.\.\/_shared\/nyx-production-contract\.js"/);
  assert.match(core, /getStudioProductionContract\(studioId\)/);
  assert.match(core, /contractVersion: PRODUCTION_CONTRACT_VERSION/);
  assert.match(contractModule, /export function validateStudioArtifact/);
  assert.match(contractModule, /export function validateGameCompletionEvidence/);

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
  assert.match(architecture, /Do not drop them until/);
});


test("StudioWorkspace uses one network intake for ambiguous natural-language intent", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  const engine = await read("../src/studios/StudioEngine.js");
  assert.doesNotMatch(workspace, /action:\s*"classify_conversation_intent"/);
  assert.match(workspace, /runStudioRequest\(/);
  assert.match(workspace, /conversationIntent:\s*conversationalIntent/);
  assert.match(engine, /history = \[\]/);
  assert.match(engine, /conversationIntent = null/);
  assert.match(engine, /supabase\.functions\.invoke\(\s*NYX_EXECUTION_FUNCTION/);
});
