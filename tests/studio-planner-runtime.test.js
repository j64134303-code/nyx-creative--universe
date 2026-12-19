import test from "node:test";
import assert from "node:assert/strict";
import { prepareStudioExecutionPlan } from "../src/studios/StudioExecutionPipeline.js";

const plan = (overrides = {}) => ({
  mode: "create",
  leadStudio: "music",
  supportingStudios: [],
  operations: [{ studioId: "music", operation: "create_beat", parameters: { prompt: "Original beat" }, dependsOn: [] }],
  ...overrides
});

test("planner preflight confirms a real engine route and exposes execution metadata", () => {
  const prepared = prepareStudioExecutionPlan(plan());
  assert.equal(prepared.preflight.valid, true);
  assert.equal(prepared.preflight.operationCount, 1);
  assert.deepEqual(prepared.assignedStudios, ["music"]);
  assert.equal(prepared.preflight.checkedRoutes[0].executionMode, "local-audio-render");
});

test("planner preflight rejects an operation without a connected engine before dispatch", () => {
  assert.throws(() => prepareStudioExecutionPlan(plan({
    operations: [{ studioId: "music", operation: "invented_operation", parameters: {}, dependsOn: [] }]
  })), /no connected production engine/);
});

test("planner preflight rejects duplicate work instead of silently running it twice", () => {
  assert.throws(() => prepareStudioExecutionPlan(plan({
    operations: [
      { studioId: "music", operation: "create_beat", parameters: {}, dependsOn: [] },
      { studioId: "music", operation: "create_beat", parameters: {}, dependsOn: [] }
    ]
  })), /duplicate work/);
});

test("planner preflight rejects collaborators without a concrete assigned action", () => {
  assert.throws(() => prepareStudioExecutionPlan(plan({ supportingStudios: ["audio"] })), /without giving it a concrete action/);
});

test("planner preflight rejects missing collaborator assignments", () => {
  assert.throws(() => prepareStudioExecutionPlan(plan({
    supportingStudios: [],
    operations: [
      { studioId: "music", operation: "create_beat", parameters: {}, dependsOn: [] },
      { studioId: "audio", operation: "mix_audio", parameters: {}, dependsOn: ["music"] }
    ]
  })), /missing from the planner's studio assignments/);
});

test("planner preflight rejects dependency cycles before any operation is dispatched", () => {
  assert.throws(() => prepareStudioExecutionPlan(plan({
    operations: [
      { studioId: "music", operation: "create_beat", parameters: {}, dependsOn: ["audio"] },
      { studioId: "audio", operation: "mix_audio", parameters: {}, dependsOn: ["music"] }
    ],
    supportingStudios: ["audio"]
  })), /cycle or unresolved ordering/);
});
