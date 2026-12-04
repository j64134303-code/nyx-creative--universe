import test from "node:test";
import assert from "node:assert/strict";
import { trackVisualSubject, estimateRobustCameraMotion, evaluateKeyframeCurves } from "../src/studios/FilmAdvancedEffects.js";

function frame(width, height, offsetX = 0, offsetY = 0) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const xx=x-offsetX, yy=y-offsetY;
    const value=((Math.floor(xx/4)+Math.floor(yy/4))%2===0)?220:25;
    const i=(y*width+x)*4; data[i]=value;data[i+1]=value;data[i+2]=value;data[i+3]=255;
  }
  return data;
}

test("generic visual tracker follows a textured subject between frames", () => {
  const width=80,height=60;
  const previous=frame(width,height);
  const current=frame(width,height,4,2);
  const result=trackVisualSubject(previous,current,width,height,{x:.5,y:.5,width:.3,height:.3},{radius:8,patchRadius:5});
  assert.ok(result && !result.lost);
  assert.ok(result.x > .5);
  assert.ok(result.y > .5);
});

test("robust camera motion estimate finds dominant translation", () => {
  const width=96,height=54;
  const previous=frame(width,height);
  const current=frame(width,height,4,2);
  const result=estimateRobustCameraMotion(previous,current,width,height);
  assert.ok(result.confidence > .25);
  assert.ok(result.x >= 2);
  assert.ok(result.y >= 0);
});

test("keyframe curves retain eased intermediate values", () => {
  const clip={motionKeyframes:{zoom:[{time:0,value:1},{time:2,value:2,easing:"ease-in-out"}]}};
  assert.equal(evaluateKeyframeCurves(clip,0).zoom,1);
  assert.equal(evaluateKeyframeCurves(clip,2).zoom,2);
  assert.ok(evaluateKeyframeCurves(clip,1).zoom > 1);
});
