import test from "node:test";
import assert from "node:assert/strict";
import { createNYXProductionManifest, resolveNYXProjectType, NYX_PROJECT_TYPES } from "../src/studios/NYXProjectProductionEngine.js";

test("project engine supports permanent production families beyond a showcase", () => {
  for (const type of ["film","film_edit","series","documentary","trailer","short_video","book","audiobook","game","marketing_campaign","music","animation","comedy","research"]) {
    assert.ok(NYX_PROJECT_TYPES[type], type + " project workflow missing");
    assert.ok(NYX_PROJECT_TYPES[type].deliverables.length);
  }
});

test("semantic planner project type is resolved without user-facing command keywords", () => {
  assert.equal(resolveNYXProjectType({ projectType: "series" }, "film"), "series");
  assert.equal(resolveNYXProjectType({ productionType: "documentary_film" }, "film"), "documentary");
  assert.equal(resolveNYXProjectType({}, "games"), "games");
});

test("production manifest preserves dependencies, assets, continuity and project scope", () => {
  const manifest = createNYXProductionManifest({
    projectId: "project-1",
    productionRunId: "run-1",
    plan: { projectType: "series" },
    leadStudio: "film",
    brief: "A multi-episode drama",
    operations: [{ studioId: "books", operation: "write_chapter" }, { studioId: "film", operation: "render_video", dependsOn: ["books"] }],
    knownAssets: [{ id: "asset-1" }]
  });
  assert.equal(manifest.projectType, "series");
  assert.equal(manifest.continuityRequired, true);
  assert.deepEqual(manifest.inputAssetIds, ["asset-1"]);
  assert.deepEqual(manifest.stages[1].dependsOn, ["books"]);
  assert.equal(manifest.stages[0].status, "queued");
});
