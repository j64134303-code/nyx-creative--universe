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


test("visual shot analysis falls back safely when browser video APIs are unavailable", async () => {
  const { analyzeVideoShotWindows } = await import("../src/studios/FilmAutoDirector.js");
  const windows = await analyzeVideoShotWindows("", 20, { shotLength: 5 });
  assert.equal(windows.length, 4);
  assert.deepEqual(windows.map(item => [item.start, item.end]), [[0, 5], [5, 10], [10, 15], [15, 20]]);
});

test("automatic director waits for source-shot analysis before building the film", async () => {
  const editor = await readFile(new URL("../src/studios/FilmTimelineEditor.jsx", import.meta.url), "utf8");
  assert.match(editor, /analyzeVideoShotWindows/);
  assert.match(editor, /autoShotAnalysisCommandId !== autoCommand\.id/);
  assert.match(editor, /shotWindowsByAsset: autoShotWindows/);
});
