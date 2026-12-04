import test from "node:test";
import assert from "node:assert/strict";
import {
  estimateFrameTranslation,
  smoothMotionOffsets,
  calculateReframeCrop,
  buildAdvancedGradeFilter,
  personBoundsFromMask,
  applyPersonMaskToImageData,
  extractPersonSegmentation,
  interpolateMotionCompensatedFrames
} from "../src/studios/FilmAdvancedEffects.js";

test("frame analysis returns bounded translation estimates", () => {
  const width = 48, height = 32;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    const v = (x * 37 + y * 19 + x * y * 3) % 255;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = v; pixels[i + 3] = 255;
  }
  const shift = estimateFrameTranslation(pixels, pixels, width, height, { radius: 4, step: 4, patch: 2 });
  assert.ok(Number.isFinite(shift.x) && Number.isFinite(shift.y));
  assert.ok(shift.confidence >= 0 && shift.confidence <= 1);
});

test("stabilization smoothing reduces isolated camera jitter", () => {
  const result = smoothMotionOffsets([{x:0,y:0},{x:12,y:-9},{x:0,y:0}], 1);
  assert.ok(Math.abs(result[1].x) < 12);
  assert.ok(Math.abs(result[1].y) < 9);
});

test("auto reframe crop stays inside source and matches target ratio", () => {
  const crop = calculateReframeCrop(1920, 1080, 9 / 16, {x:1300,y:180,width:240,height:640});
  assert.ok(crop.x >= 0 && crop.y >= 0);
  assert.ok(crop.x + crop.width <= 1920.001);
  assert.ok(crop.y + crop.height <= 1080.001);
  assert.ok(Math.abs(crop.width / crop.height - 9 / 16) < 0.002);
});

test("person mask bounds detect the foreground subject", () => {
  const mask = new Uint8Array(10 * 8);
  for (let y = 2; y <= 6; y++) for (let x = 3; x <= 7; x++) mask[y * 10 + x] = 1;
  const bounds = personBoundsFromMask(mask, 10, 8);
  assert.deepEqual(bounds, {x:3,y:2,width:5,height:5});
});

test("person segmentation extraction returns mask and bounds", () => {
  const data = new Uint8Array(16);
  data[5] = data[6] = data[9] = data[10] = data[13] = data[14] = 1;
  const result = extractPersonSegmentation({categoryMask:{width:4,height:4,getAsUint8Array:()=>data}});
  assert.ok(result);
  assert.equal(result.mask[5], 1);
  assert.ok(result.bounds);
});

test("background removal applies person alpha and preserves the foreground", () => {
  const image = {width:2,height:1,data:new Uint8ClampedArray([10,20,30,255,40,50,60,255])};
  applyPersonMaskToImageData(image, new Float32Array([1,0]), 2, 1);
  assert.equal(image.data[3], 255);
  assert.equal(image.data[7], 0);
});

test("advanced grading clamps values and returns a CSS filter", () => {
  const filter = buildAdvancedGradeFilter({brightness:115,contrast:120,saturation:80,warmth:25,tint:-10,fade:8});
  assert.match(filter,/brightness\(115%\)/);
  assert.match(filter,/contrast\(120%\)/);
  assert.match(filter,/saturate\(80%\)/);
  assert.match(filter,/hue-rotate/);
});


test("motion-compensated interpolation creates a correctly sized midpoint frame", () => {
  const width = 12, height = 8;
  const previous = new Uint8ClampedArray(width * height * 4);
  const current = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < previous.length; i += 4) {
    previous[i] = 20; previous[i + 1] = 40; previous[i + 2] = 60; previous[i + 3] = 255;
    current[i] = 100; current[i + 1] = 120; current[i + 2] = 140; current[i + 3] = 255;
  }
  const frame = interpolateMotionCompensatedFrames(previous, current, width, height, 0.5, {columns:3,rows:2,radius:2,patch:1});
  assert.equal(frame.data.length, previous.length);
  assert.equal(frame.width, width);
  assert.equal(frame.height, height);
  assert.ok(frame.data[0] >= 55 && frame.data[0] <= 65);
});
