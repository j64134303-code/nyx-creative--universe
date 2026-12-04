import test from "node:test";
import assert from "node:assert/strict";
import {
  padRifeDimensions,
  rgbaToRifeTensor,
  rifeTensorToRgba
} from "../src/studios/FilmRifeInterpolation.js";

test("RIFE pads frame dimensions to multiples of 32", () => {
  assert.deepEqual(padRifeDimensions(321, 181), {
    width: 321, height: 181, paddedWidth: 352, paddedHeight: 192
  });
});

test("RIFE converts RGBA pixels to normalized planar RGB tensors", () => {
  const rgba = new Uint8ClampedArray([255, 128, 0, 255, 0, 64, 255, 255]);
  const tensor = rgbaToRifeTensor(rgba, 2, 1, 32, 32);
  assert.equal(tensor.length, 32 * 32 * 3);
  assert.equal(tensor[0], 1);
  assert.ok(Math.abs(tensor[1] - 0) < 0.0001);
  assert.ok(Math.abs(tensor[32 * 32] - 128 / 255) < 0.0001);
  assert.equal(tensor[32 * 32 * 2 + 1], 1);
});

test("RIFE output crops padded CHW frames back to RGBA source dimensions", () => {
  const paddedWidth = 32, paddedHeight = 32, plane = paddedWidth * paddedHeight;
  const tensor = new Float32Array(plane * 3);
  tensor.fill(0.25, 0, plane);
  tensor.fill(0.5, plane, plane * 2);
  tensor.fill(1, plane * 2);
  const rgba = rifeTensorToRgba(tensor, 2, 1, paddedWidth, paddedHeight);
  assert.deepEqual(Array.from(rgba), [64, 128, 255, 255, 64, 128, 255, 255]);
});
