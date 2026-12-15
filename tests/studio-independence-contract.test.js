import test from "node:test";
import assert from "node:assert/strict";
import {
  STUDIO_EXECUTION_ROUTES,
  normalizeStudioOperationDependencies,
  getStudioExecutionRoute,
  hasStudioExecutionOperation,
  orderStudioOperations
} from "../src/studios/StudioExecutionPipeline.js";

const studioIds = [
  "film", "music", "books", "voice", "games", "marketing",
  "characters", "audio", "animation", "comedy", "audiobooks", "research"
];

test("every studio can execute its own registered operation without another studio", () => {
  const standaloneJobs = studioIds.map(studioId => ({
    studioId,
    operation: STUDIO_EXECUTION_ROUTES[studioId].operations[0],
    parameters: { standalone: true }
  }));

  const normalized = normalizeStudioOperationDependencies(standaloneJobs);
  assert.equal(normalized.length, 12);

  for (const job of normalized) {
    assert.deepEqual(job.dependsOn, [], job.studioId + " must not receive an invented required dependency");
    assert.deepEqual(job.optionalDependsOn, [], job.studioId + " must not receive an invented collaborator");
  }

  assert.deepEqual(
    orderStudioOperations(normalized).map(job => job.studioId).sort(),
    studioIds.slice().sort()
  );
});

test("a standalone Audio sound-design request remains Audio-only", () => {
  const jobs = normalizeStudioOperationDependencies([{
    studioId: "audio",
    operation: "create_sound_effect",
    parameters: { layers: ["birds", "wind"], durationSeconds: 8 }
  }]);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].studioId, "audio");
  assert.deepEqual(jobs[0].dependsOn, []);
  assert.deepEqual(jobs[0].optionalDependsOn, []);
  assert.deepEqual(orderStudioOperations(jobs), jobs);
});

test("collaboration is limited to studios explicitly present in the creator's work order", () => {
  const jobs = normalizeStudioOperationDependencies([
    { studioId: "film", operation: "create_timeline" },
    { studioId: "music", operation: "create_beat" },
    { studioId: "voice", operation: "generate_voice" },
    { studioId: "audio", operation: "mix_audio" }
  ]);

  assert.deepEqual(
    [...new Set(jobs.map(job => job.studioId))].sort(),
    ["audio", "film", "music", "voice"]
  );

  const mix = jobs.find(job => job.studioId === "audio" && job.operation === "mix_audio");
  assert.deepEqual(mix.dependsOn, []);
  assert.ok(mix.optionalDependsOn.includes("music:create_beat"));
  assert.ok(mix.optionalDependsOn.includes("voice:generate_voice"));
});


test("planner aliases resolve to the registered Research, Audio and Animation engines", () => {
  const aliases = [
    { studioId: "research", operation: "search", component: "ResearchProductionWorkspace" },
    { studioId: "audio", operation: "generateSoundEffects", component: "AudioProductionWorkspace" },
    { studioId: "audio", operation: "searchAudio", component: "AudioProductionWorkspace" },
    { studioId: "audio", operation: "mixAudio", component: "AudioProductionWorkspace" },\n    { studioId: "audio", operation: "mix_tracks", component: "AudioProductionWorkspace" },\n    { studioId: "voice", operation: "generate_narration", component: "VoiceProductionWorkspace" },\n    { studioId: "film", operation: "edit_video", component: "FilmTimelineEditor" },
    { studioId: "voice", operation: "synthesizeVoice", component: "VoiceProductionWorkspace" },
    { studioId: "animation", operation: "animateStoryboard", component: "AnimationProductionWorkspace" }
  ];

  for (const job of aliases) {
    const route = getStudioExecutionRoute(job);
    assert.ok(route, job.studioId + "." + job.operation + " must resolve to a real registered route");
    assert.equal(route.component, job.component);
    assert.equal(hasStudioExecutionOperation({ plan: { operations: [job] } }, job.studioId), true);
  }
});
