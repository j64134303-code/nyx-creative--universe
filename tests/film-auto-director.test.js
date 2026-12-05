import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildAutomaticEditPlan, inferTargetRuntime } from "../src/studios/FilmAutoDirector.js";

const asset = (id, duration) => ({
  id, asset_type: "video", signedUrl: "https://example.invalid/" + id,
  metadata: { durationSeconds: duration }
});

test("full-film prompts default to a three-minute target and parse explicit durations", () => {
  assert.equal(inferTargetRuntime("Create a film from these clips", 600), 180);
  assert.equal(inferTargetRuntime("Make it at least 3 minutes", 600), 180);
  assert.equal(inferTargetRuntime("Create a 45 second reel", 600), 45);
  assert.equal(inferTargetRuntime("Make a 60-second vertical film", 600), 60);
});

test("automatic director cuts long sources into short shots and interleaves source clips", () => {
  const plan = buildAutomaticEditPlan(
    [asset("a", 40), asset("b", 40), asset("c", 40)],
    {},
    { prompt: "Create a fast-paced cinematic film for 30 seconds", targetDuration: 30, commandId: "test" }
  );
  assert.ok(plan.clips.length > 3);
  assert.ok(plan.plannedSeconds >= 29.25);
  assert.ok(plan.clips.every(clip => clip.end > clip.start && clip.end - clip.start <= 3.21));
  assert.ok(new Set(plan.clips.map(clip => clip.id)).size > 1);
  assert.equal(new Set(plan.clips.map(clip => clip.segmentId)).size, plan.clips.length);
});

test("automatic director never repeats an already-used source interval", () => {
  const plan = buildAutomaticEditPlan(
    [asset("a", 22), asset("b", 22)],
    {},
    { prompt: "Make an emotional film", targetDuration: 40, commandId: "unique" }
  );
  for (const id of ["a", "b"]) {
    const ranges = plan.clips.filter(clip => clip.id === id).sort((a,b) => a.start - b.start);
    for (let index = 1; index < ranges.length; index += 1) {
      assert.ok(ranges[index].start >= ranges[index - 1].end - 0.001);
    }
  }
});


test("semantic scene analysis refuses to silently fall back to motion-only scoring", async () => {
  const { analyzeVideoShotWindows } = await import("../src/studios/FilmAutoDirector.js");
  await assert.rejects(
    analyzeVideoShotWindows("", 20, { shotLength: 5 }),
    /cannot inspect this source video/
  );
});

test("automatic director prioritises semantically relevant source moments", () => {
  const plan = buildAutomaticEditPlan(
    [asset("a", 30)],
    {},
    {
      prompt: "Create a documentary about street protests",
      targetDuration: 5,
      commandId: "semantic",
      shotWindowsByAsset: {
        a: [
          { start: 0, end: 5, relevance: 0, quality: 5, semanticScore: 1 },
          { start: 5, end: 10, relevance: 5, quality: 5, semanticScore: 5 },
          { start: 10, end: 15, relevance: 1, quality: 5, semanticScore: 1.8 }
        ]
      }
    }
  );
  assert.equal(plan.clips[0].start, 5);
});

test("automatic director waits for source-shot analysis before building the film", async () => {
  const editor = await readFile(new URL("../src/studios/FilmTimelineEditor.jsx", import.meta.url), "utf8");
  assert.match(editor, /analyzeVideoShotWindows/);
  assert.match(editor, /hasEligibleVideoForAnalysis && !shotAnalysisCompletedRef\.current/);
  assert.match(editor, /shotWindowsByAsset: autoShotWindows/);
});

test("automatic director rejects a source when no sampled scene matches the brief", () => {
  const plan = buildAutomaticEditPlan(
    [asset("unrelated", 30)],
    {},
    {
      prompt: "Create a film about Kenya protests",
      targetDuration: 10,
      shotWindowsByAsset: {
        unrelated: [{ start: 0, end: 5, relevance: 0, quality: 5, semanticScore: 1 }, { start: 5, end: 10, relevance: 1, quality: 5, semanticScore: 1.8 }]
      }
    }
  );
  assert.equal(plan.noRelevantScenes, true);
  assert.equal(plan.clips.length, 0);
});

test("automatic director does not pad a film with unrelated scenes to reach target runtime", () => {
  const plan = buildAutomaticEditPlan(
    [asset("a", 30), asset("b", 30)],
    {},
    {
      prompt: "Create a documentary about protests",
      targetDuration: 20,
      shotWindowsByAsset: {
        a: [{ start: 0, end: 5, relevance: 5, quality: 5, semanticScore: 5 }],
        b: [{ start: 0, end: 5, relevance: 0, quality: 5, semanticScore: 1 }]
      }
    }
  );
  assert.equal(plan.complete, false);
  assert.ok(plan.plannedSeconds < plan.targetSeconds);
});
