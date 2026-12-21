import test from "node:test";
import assert from "node:assert/strict";
import { inspectStudioArtifactFile } from "../src/studios/StudioArtifactQuality.js";
import { createMusicTimingPlan } from "../src/studios/MusicCompositionEngine.js";

function makeFile(content, type, name) {
  const blob = new Blob([content], { type });
  Object.defineProperty(blob, "name", { value: name });
  return blob;
}

function makeStereoWav() {
  const bytes = new Uint8Array(52);
  const view = new DataView(bytes.buffer);
  const write = (offset, value) => {
    for (let index = 0; index < value.length; index++) bytes[offset + index] = value.charCodeAt(index);
  };
  write(0, "RIFF"); view.setUint32(4, 44, true); write(8, "WAVE");
  write(12, "fmt "); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, 44100, true); view.setUint32(28, 176400, true);
  view.setUint16(32, 4, true); view.setUint16(34, 16, true);
  write(36, "data"); view.setUint32(40, 8, true);
  bytes.set([1, 0, 2, 0, 3, 0, 4, 0], 44);
  return makeFile(bytes, "audio/wav", "test.wav");
}

test("artifact inspection rejects empty files before handoff", async () => {
  const result = await inspectStudioArtifactFile(makeFile("", "text/plain", "empty.txt"), "books", {});
  assert.equal(result.valid, false);
  assert.equal(result.errors[0], "empty_file");
});

test("artifact inspection verifies non-empty writing deliverables", async () => {
  const result = await inspectStudioArtifactFile(makeFile("# Notes\nA complete draft.", "text/markdown", "notes.md"), "characters", {});
  assert.equal(result.valid, true);
  assert.equal(result.status, "verified");
  assert.ok(result.checks.some(check => check.id === "text_content" && check.passed));
});

test("artifact inspection rejects malformed WAV containers", async () => {
  const result = await inspectStudioArtifactFile(makeFile(new Uint8Array(32), "audio/wav", "broken.wav"), "music", {});
  assert.equal(result.valid, false);
  assert.equal(result.errors[0], "wav_header_too_short");
});

test("artifact inspection verifies real stereo PCM WAV structure", async () => {
  const result = await inspectStudioArtifactFile(makeStereoWav(), "music", {});
  assert.equal(result.valid, true);
  assert.equal(result.evidence.channels, 2);
  assert.equal(result.evidence.sampleRate, 44100);
  assert.equal(result.evidence.audioDecodedStructure, true);
});

test("Books artifacts require actual chapter structure", async () => {
  const result = await inspectStudioArtifactFile(
    makeFile("# Book\n\n## Chapter 1\nThe opening scene.", "text/markdown", "book.md"),
    "books",
    { chapterCount: 1 }
  );
  assert.equal(result.valid, true);
  assert.equal(result.evidence.chapterStructureVerified, true);
});

test("Marketing artifacts require campaign, audience, platforms and a call to action", async () => {
  const result = await inspectStudioArtifactFile(
    makeFile("Objective: Launch the product\nAudience: First-time buyers\nCall to action: Shop now", "text/markdown", "campaign.md"),
    "marketing",
    { campaignName: "Launch", platforms: ["TikTok"], postCount: 1 }
  );
  assert.equal(result.valid, true);
  assert.equal(result.evidence.campaignStructureVerified, true);
});

test("Game artifacts require a runnable canvas, loop and input controls", async () => {
  const html = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><canvas id="game" style="touch-action:none"></canvas><script>const canvas=document.querySelector("canvas");document.addEventListener("keydown",()=>{});function loop(){requestAnimationFrame(loop)}loop();</script></body></html>';
  const result = await inspectStudioArtifactFile(makeFile(html, "text/html", "game.html"), "games", {});
  assert.equal(result.valid, true);
  assert.equal(result.evidence.gameEntrypointVerified, true);
  assert.equal(result.evidence.inputControlsVerified, true);
});

test("Music timing planner enforces the current three-minute and 64-bar ceiling", () => {
  const plan = createMusicTimingPlan({ genre: "afrobeat", mood: "emotional", targetMinutes: 5 });
  assert.ok(plan.minutes <= 3);
  assert.ok(plan.seconds <= 180);
  assert.ok(plan.bars <= 64);
});
