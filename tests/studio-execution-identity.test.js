import test from "node:test";
import assert from "node:assert/strict";
import { isStudioExecutionOwner, isStudioExecutionCallbackCurrent } from "../src/studios/StudioExecutionIdentity.js";

test("a delayed asset from an older run cannot be assigned to the currently active run", () => {
  const active = { executionId: "run-new-operation-1", studioId: "research" };
  assert.equal(isStudioExecutionOwner(active, "run-old-operation-4", "run-old-operation-4"), false);
});

test("a saved asset with a different execution identity is never claimed by the active studio", () => {
  const active = { executionId: "run-new-operation-1", studioId: "music" };
  assert.equal(isStudioExecutionOwner(active, "run-new-operation-1", "run-old-operation-4"), false);
});

test("an asset with matching execution identity can be attributed to its owner", () => {
  const active = { executionId: "run-new-operation-1", studioId: "books" };
  assert.equal(isStudioExecutionOwner(active, "run-new-operation-1", "run-new-operation-1"), true);
});

test("late completion callbacks from an earlier operation are ignored", () => {
  const active = { executionId: "run-new-operation-1", studioId: "books", operation: "write_book" };
  assert.equal(isStudioExecutionCallbackCurrent(active, {
    executionId: "run-old-operation-1", studioId: "books", operation: "write_book"
  }), false);
});

test("completion callbacks without an execution id remain compatible when studio and operation match", () => {
  const active = { executionId: "run-new-operation-1", studioId: "books", operation: "write_book" };
  assert.equal(isStudioExecutionCallbackCurrent(active, { studioId: "books", operation: "write_book" }), true);
});

test("the studio workspace binds callbacks to their mounting execution and preserves explicit asset identity", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /onProjectSaved=\{asset => handleStudioProjectAssetSaved\(asset, studioExecution\?\.id \|\| null\)\}/);
  assert.match(workspace, /onOperationCompleted=\{result => handleStudioOperationCompleted\(\{ \.\.\.result, executionId: studioExecution\?\.id \|\| null \}\)\}/);
  assert.match(workspace, /studioExecutionId: existingMetadata\.studioExecutionId \|\| active\?\.executionId/);
  assert.match(workspace, /if \(savedExecutionId && savedExecutionId !== activeOperation\.executionId\) return/);
});
