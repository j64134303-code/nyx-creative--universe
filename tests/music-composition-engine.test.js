import test from "node:test";
import assert from "node:assert/strict";
import { createMusicTimingPlan } from "../src/studios/MusicCompositionEngine.js";

test("automatic tempo adapts to genre and mood without requiring technical input", () => {
  const amapiano = createMusicTimingPlan({ genre: "amapiano", mood: "dreamy", targetMinutes: 3 });
  const drill = createMusicTimingPlan({ genre: "drill", mood: "energetic", targetMinutes: 3 });
  assert.ok(amapiano.bpm >= 50 && amapiano.bpm <= 200);
  assert.ok(drill.bpm > amapiano.bpm);
  assert.equal(amapiano.timeSignature, "4/4");
});

test("song duration is converted into a valid bar count and actual render duration", () => {
  const plan = createMusicTimingPlan({ genre: "afrobeat", mood: "uplifting", durationSeconds: 180 });
  assert.ok(plan.bars >= 1 && plan.bars <= 64);
  assert.ok(Math.abs(plan.seconds - plan.bars * 240 / plan.bpm) < 0.02);
  assert.ok(plan.sections.reduce((sum, section) => sum + section.bars, 0) <= plan.bars);
});

test("explicit tempo and duration override automatic defaults", () => {
  const plan = createMusicTimingPlan({ genre: "hip-hop", requestedBpm: 90, durationSeconds: 120, autoTempo: false });
  assert.equal(plan.bpm, 90);
  assert.equal(plan.timeSignature, "4/4");
});

test("duration requests are honestly capped to the current three-minute renderer limit", () => {
  for (const targetMinutes of [3, 4, 5, 6, 8]) {
    const plan = createMusicTimingPlan({ genre: "pop", targetMinutes });
    assert.ok(plan.seconds <= 180);
    assert.ok(plan.bars >= 1 && plan.bars <= 64);
    assert.ok(plan.sections.reduce((sum, section) => sum + section.bars, 0) <= plan.bars);
  }
  const threeMinutePlan = createMusicTimingPlan({ genre: "pop", targetMinutes: 3 });
  assert.ok(threeMinutePlan.seconds > 120);
});
