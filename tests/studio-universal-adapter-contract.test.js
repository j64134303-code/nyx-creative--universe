import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { STUDIO_REGISTRY } from "../src/studios/StudioRegistry.js";
import { STUDIO_EXECUTION_ROUTES, getStudioExecutionRoute, normalizeStudioOperationDependencies } from "../src/studios/StudioExecutionPipeline.js";
import { STUDIO_OPERATION_REGISTRY } from "../supabase/functions/nyx-core/studio-operation-registry.js";
import { NYX_STUDIO_PRODUCTION_CONTRACTS } from "../supabase/functions/_shared/nyx-production-contract.js";
import { createStudioWorkerAssignment } from "../src/studios/StudioWorkerRuntime.js";

const expectedStudioIds = [
  "film", "music", "books", "voice", "games", "marketing",
  "characters", "audio", "animation", "comedy", "audiobooks", "research"
];

const mountedAdapters = {
  film: ["FilmTimelineEditor"],
  music: ["BeatMakerWorkspace", "SongProducerWorkspace"],
  books: ["BookProductionWorkspace"],
  voice: ["VoiceProductionWorkspace"],
  games: ["GameProductionWorkspace"],
  marketing: ["MarketingProductionWorkspace"],
  characters: ["generateCharacterReference"],
  audio: ["AudioProductionWorkspace"],
  animation: ["AnimationProductionWorkspace"],
  comedy: ["ComedyProductionWorkspace"],
  audiobooks: ["AudiobookProductionWorkspace"],
  research: ["ResearchProductionWorkspace"]
};

test("all twelve studios share the same production, planning, routing and worker contracts", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.deepEqual(STUDIO_REGISTRY.map(studio => studio.id).sort(), expectedStudioIds.slice().sort());
  assert.deepEqual(Object.keys(STUDIO_OPERATION_REGISTRY).sort(), expectedStudioIds.slice().sort());
  assert.deepEqual(Object.keys(STUDIO_EXECUTION_ROUTES).sort(), expectedStudioIds.slice().sort());
  assert.deepEqual(Object.keys(NYX_STUDIO_PRODUCTION_CONTRACTS).sort(), expectedStudioIds.slice().sort());

  for (const studioId of expectedStudioIds) {
    const operations = STUDIO_OPERATION_REGISTRY[studioId].operations;
    assert.ok(operations.length > 0, studioId + " must expose at least one canonical operation");
    assert.ok(NYX_STUDIO_PRODUCTION_CONTRACTS[studioId].qualityGates.length > 0, studioId + " must declare quality gates");

    for (const operation of operations) {
      const route = getStudioExecutionRoute({ studioId, operation });
      assert.ok(route, studioId + "/" + operation + " must resolve through the shared execution router");
      const assignment = createStudioWorkerAssignment({
        operation: { studioId, operation, parameters: { creatorBrief: "Shared adapter contract audit." } },
        executionId: "adapter-audit-" + studioId + "-" + operation,
        productionRunId: "adapter-audit-run"
      });
      assert.equal(assignment.studioId, studioId);
      assert.equal(assignment.operation, operation);
      assert.equal(assignment.outputContract.mustSaveToProject, true);
    }

    for (const adapter of mountedAdapters[studioId]) {
      const pattern = adapter === "generateCharacterReference"
        ? /generateCharacterReference\(/ 
        : new RegExp("<" + adapter + "\\b");
      assert.match(workspace, pattern, studioId + " must connect " + adapter + " in the shared workspace");
    }
  }
});

test("a standalone operation stays in its owning studio and receives no automatic collaborator", () => {
  for (const studioId of expectedStudioIds) {
    const operation = STUDIO_OPERATION_REGISTRY[studioId].operations[0];
    const [normalized] = normalizeStudioOperationDependencies([{
      studioId,
      operation,
      parameters: { standalone: true }
    }]);
    assert.equal(normalized.studioId, studioId);
    assert.deepEqual(normalized.dependsOn, [], studioId + " standalone operation must not inherit a required dependency");
    assert.deepEqual(normalized.optionalDependsOn, [], studioId + " standalone operation must not inherit a collaborator");
  }
});
