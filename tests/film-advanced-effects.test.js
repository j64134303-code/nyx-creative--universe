import test from "node:test";
import assert from "node:assert/strict";
import {
  estimateFrameTranslation,
  smoothMotionOffsets,
  calculateReframeCrop,
  applyChromaKeyPixels,
  buildAdvancedGradeFilter,
  resolveFreezeFrameTime,
  interpolateFrameBlend
} from "../src/studios/FilmAdvancedEffects.js";

test("stabilization estimates a small global frame shift", () => {
  const width = 40, height = 30;
  const previous = new Uint8ClampedArray(width * height * 4);
  const current = new Uint8ClampedArray(width * height * 4);
  for (let y = 4; y < 25; y++) for (let x = 4; x < 34; x++) {
    const value = ((x * 17 + y * 23) % 180) + 40;
    const i = (y * width + x) * 4;
    previous[i] = previous[i + 1] = previous[i + 2] = value; previous[i + 3] = 255;
    const nx = x + 2, ny = y + 1;
    if (nx < width && ny < height) {
      const j = (ny * width + nx) * 4;
      current[j] = current[j + 1] = current[j + 2] = value; current[j + 3] = 255;
    }
  }
  const shift = estimateFrameTranslation(previous, current, width, height, { radius: 4, step: 3, patch: 2 });
  assert.ok(shift.confidence > 0);
  assert.ok(Math.abs(shift.x + 2) <= 2);
  assert.ok(Math.abs(shift.y + 1) <= 2);
});

test("stabilization smoothing reduces isolated camera jitter", () => {
  const smoothed = smoothMotionOffsets([{x:0,y:0},{x:12,y:-9},{x:0,y:0}], 1);
  assert.ok(Math.abs(smoothed[1].x) < 12);
  assert.ok(Math.abs(smoothed[1].y) < 9);
});

test("auto reframe returns a bounded crop around the detected subject", () => {
  const crop = calculateReframeCrop(1920, 1080, 9 / 16, {x:1300,y:200,width:220,height:600});
  assert.ok(crop.x >= 0 && crop.y >= 0);
  assert.ok(crop.x + crop.width <= 1920.001);
  assert.ok(crop.y + crop.height <= 1080.001);
  assert.ok(Math.abs(crop.width / crop.height - 9 / 16) < 0.002);
});

test("chroma key makes matching green transparent and preserves foreground", () => {
  const imageData = { data: new Uint8ClampedArray([0,255,0,255, 180,40,30,255]) };
  applyChromaKeyPixels(imageData, {r:0,g:255,b:0}, 70);
  assert.equal(imageData.data[3], 0);
  assert.equal(imageData.data[7], 255);
});

test("advanced grade builds bounded multi-axis colour controls", () => {
  const filter = buildAdvancedGradeFilter({brightness:115,contrast:120,saturation:80,warmth:25,tint:-10,fade:8});
  assert.match(filter, /brightness\(115%\)/);
  assert.match(filter, /contrast\(120%\)/);
  assert.match(filter, /saturate\(80%\)/);
  assert.match(filter, /hue-rotate/);
});

test("freeze frame holds at the requested source timestamp", () => {
  assert.equal(resolveFreezeFrameTime({freezeFrameTime:4.5}, 8), 4.5);
  assert.equal(resolveFreezeFrameTime({freezeFrameTime:4.5}, 3), 3);
  assert.equal(resolveFreezeFrameTime({}, 8), 8);
});

test("frame blending returns complementary interpolation weights", () => {
  const blend = interpolateFrameBlend(1, 0.25);
  assert.equal(blend.previous, 0.75);
  assert.equal(blend.current, 0.25);
  assert.equal(blend.enabled, true);
});
