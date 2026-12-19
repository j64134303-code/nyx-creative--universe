import test from "node:test";
import assert from "node:assert/strict";
import { createStudioWorkerAssignment, validateStudioWorkerCompletion } from "../src/studios/StudioWorkerRuntime.js";

const studios = [
  ["film","render_video"],["music","create_beat"],["books","write_book"],
  ["voice","generate_voice"],["games","create_game"],["marketing","create_campaign"],
  ["characters","generate_character"],["audio","mix_audio"],["animation","create_animation"],
  ["comedy","write_sketch"],["audiobooks","narrate_chapter"],["research","research_web"]
];

test("every NYX studio receives a real worker contract with natural-language intent", () => {
  for (const [studioId, operation] of studios) {
    const assignment = createStudioWorkerAssignment({
      operation: { studioId, operation, parameters: { prompt: "Make this original and complete." } },
      executionId: "run-" + studioId, productionRunId: "run-1"
    });
    assert.equal(assignment.studioId, studioId);
    assert.equal(assignment.operation, operation);
    assert.equal(assignment.assignment.creatorIntent, "Make this original and complete.");
    assert.equal(assignment.outputContract.mustSaveToProject, true);
    assert.ok(assignment.engine.component);
  }
});

test("worker cannot finish from a success message without a saved deliverable", () => {
  const assignment = createStudioWorkerAssignment({
    operation: { studioId: "music", operation: "create_beat", parameters: {} },
    executionId: "music-1", productionRunId: "run-1"
  });
  const report = validateStudioWorkerCompletion({
    assignment, result: { studioId: "music", operation: "create_beat", executionId: "music-1" }
  });
  assert.equal(report.accepted, false);
  assert.ok(report.errors.includes("no_saved_deliverable"));
});

test("worker rejects a callback for another studio or operation", () => {
  const assignment = createStudioWorkerAssignment({
    operation: { studioId: "books", operation: "write_book", parameters: {} },
    executionId: "book-1", productionRunId: "run-1"
  });
  const report = validateStudioWorkerCompletion({
    assignment,
    result: { studioId: "music", operation: "create_beat", executionId: "book-1" },
    artifacts: [{ id: "book-asset", studio_id: "books", size_bytes: 200, mime_type: "text/markdown", metadata: { handoffReady: true } }]
  });
  assert.equal(report.accepted, false);
  assert.ok(report.errors.includes("worker_studio_mismatch"));
  assert.ok(report.errors.includes("worker_operation_mismatch"));
});

test("worker accepts only a non-empty, correctly-owned and handoff-ready saved artifact", () => {
  const assignment = createStudioWorkerAssignment({
    operation: { studioId: "music", operation: "create_beat", parameters: {} },
    executionId: "music-2", productionRunId: "run-2"
  });
  const report = validateStudioWorkerCompletion({
    assignment,
    result: { studioId: "music", operation: "create_beat", executionId: "music-2" },
    artifacts: [{ id: "beat-1", studio_id: "music", size_bytes: 1024, mime_type: "audio/wav", metadata: { handoffReady: true } }]
  });
  assert.equal(report.accepted, true);
  assert.deepEqual(report.artifactIds, ["beat-1"]);
});

test("worker rejects an asset owned by a different studio", () => {
  const assignment = createStudioWorkerAssignment({
    operation: { studioId: "music", operation: "create_beat", parameters: {} },
    executionId: "music-3", productionRunId: "run-3"
  });
  const report = validateStudioWorkerCompletion({
    assignment,
    result: { studioId: "music", operation: "create_beat", executionId: "music-3" },
    artifacts: [{ id: "wrong-owner", studio_id: "audio", size_bytes: 1024, mime_type: "audio/wav", metadata: { handoffReady: true } }]
  });
  assert.equal(report.accepted, false);
  assert.ok(report.errors.includes("no_verified_handoff_ready_deliverable"));
});
