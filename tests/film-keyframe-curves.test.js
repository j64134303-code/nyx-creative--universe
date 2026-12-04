import test from "node:test";
import assert from "node:assert/strict";
import { evaluateKeyframeCurves } from "../src/studios/FilmAdvancedEffects.js";

test("keyframe curves interpolate clip properties across time", () => {
  const clip = { zoom: 1, motionKeyframes: { zoom: [{time:0,value:1},{time:4,value:1.4}] } };
  assert.equal(evaluateKeyframeCurves(clip, 0).zoom, 1);
  assert.equal(evaluateKeyframeCurves(clip, 2).zoom, 1.2);
  assert.equal(evaluateKeyframeCurves(clip, 4).zoom, 1.4);
});

test("keyframe curves support ease-in-out interpolation", () => {
  const clip = { rotation: 0, motionKeyframes: { rotation: [{time:0,value:0,easing:"ease-in-out"},{time:2,value:100,easing:"ease-in-out"}] } };
  assert.equal(evaluateKeyframeCurves(clip, 1).rotation, 50);
  assert.equal(evaluateKeyframeCurves(clip, 0.5).rotation, 12.5);
});

test("invalid or empty keyframe curves leave clip values unchanged", () => {
  const clip = { zoom: 1.2, motionKeyframes: { zoom: [], rotation: [{time:"bad",value:4}] } };
  const result = evaluateKeyframeCurves(clip, 1);
  assert.equal(result.zoom, 1.2);
  assert.equal(result.rotation, undefined);
});
