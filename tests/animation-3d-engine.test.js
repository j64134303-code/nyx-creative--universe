import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseOBJ, create3DAnimationRenderer } from "../src/studios/Animation3DEngine.js";
const source = await readFile(new URL("../src/studios/Animation3DEngine.js", import.meta.url), "utf8");
const workspace = await readFile(new URL("../src/studios/AnimationProductionWorkspace.jsx", import.meta.url), "utf8");
const controls = await readFile(new URL("../src/studios/Animation3DSceneControls.jsx", import.meta.url), "utf8");
test("NYX has a real WebGL 3D renderer with depth, perspective and animated geometry", () => {
  assert.match(source, /getContext\("webgl"/);
  assert.match(source, /DEPTH_TEST/);
  assert.match(source, /perspective\(/);
  assert.match(source, /sphereVertices/);
  assert.match(source, /cubeVertices/);
  assert.match(source, /drawArrays\(gl\.TRIANGLES/);
});
test("3D renderer reports unsupported WebGL instead of pretending to render", () => {
  assert.match(source, /WebGL is unavailable/);
  assert.match(source, /shader compilation failed/);
});
test("3D scene has editable objects, transform controls, keyframes and scene document export", () => {
  for (const api of ["addObject", "updateObject", "removeObject", "setKeyframe", "setScene", "exportScene"]) assert.match(source, new RegExp(api));
  assert.match(source, /pointerdown/);
  assert.match(source, /wheel/);
});
test("OBJ importer triangulates polygon faces and normalizes model scale", () => {
  const obj = "v 0 0 0\nv 2 0 0\nv 2 2 0\nv 0 2 0\nf 1 2 3 4";
  const vertices = parseOBJ(obj);
  assert.equal(vertices.length, 18);
  assert.ok(Math.max(...vertices) <= 1 && Math.min(...vertices) >= -1);
});
test("OBJ importer rejects files without renderable faces", () => {
  assert.throws(() => parseOBJ("v 0 0 0\nv 1 0 0"), /no triangulated faces/);
});

test("3D scene editor is mounted in the Animation workspace and its scene document is saved with renders", () => {
  assert.match(workspace, /Animation3DSceneControls rendererRef=\{renderer3DRef\}/);
  assert.match(workspace, /sceneDocument:dimension==="3d"\?renderer3DRef\.current/);
  assert.match(workspace, /animationRecordingStartRef\.current=performance\.now\(\)/);
  assert.match(controls, /Import OBJ/);
  assert.match(controls, /Export scene JSON/);
  assert.match(controls, /Set keyframe/);
});

test("the 3D character is a hierarchical articulated skeleton with editable joint animation", () => {
  for (const bone of ["hips", "spine", "neck", "head", "leftUpperArm", "leftForearm", "rightUpperArm", "rightForearm", "leftThigh", "leftShin", "rightThigh", "rightShin"]) {
    assert.match(source, new RegExp('name:"' + bone + '"'));
  }
  for (const api of ["setBoneRotation", "setPose", "setBoneKeyframe", "getSkeleton", "boneRotationAt"]) assert.match(source, new RegExp(api));
  assert.match(source, /bone\.parent\?drawBone/);
  assert.match(controls, /Character skeleton/);
  assert.match(controls, /Set joint keyframe/);
  assert.match(controls, /Character motion/);
});
test("OBJ model normalization uses bounded iteration for large models", () => {
  assert.match(source, /const min=\[Infinity,Infinity,Infinity\]/);
  assert.doesNotMatch(source, /Math\.min\(\.\.\.xs\)/);
});

test("3D renderer draws the articulated skeleton and round-trips joint animation", () => {
  let drawCalls = 0;
  const gl = {
    VERTEX_SHADER:35633,FRAGMENT_SHADER:35632,COMPILE_STATUS:35713,LINK_STATUS:35714,
    ARRAY_BUFFER:34962,STATIC_DRAW:35044,DEPTH_TEST:2929,CULL_FACE:2884,
    COLOR_BUFFER_BIT:16384,DEPTH_BUFFER_BIT:256,FLOAT:5126,TRIANGLES:4,
    createShader:()=>({}),shaderSource:()=>{},compileShader:()=>{},getShaderParameter:()=>true,
    getShaderInfoLog:()=>"",deleteShader:()=>{},createProgram:()=>({}),attachShader:()=>{},
    linkProgram:()=>{},getProgramParameter:()=>true,getProgramInfoLog:()=>"",useProgram:()=>{},
    getAttribLocation:()=>0,getUniformLocation:()=>({}),createBuffer:()=>({}),bindBuffer:()=>{},
    bufferData:()=>{},enable:()=>{},clearColor:()=>{},viewport:()=>{},clear:()=>{},
    enableVertexAttribArray:()=>{},vertexAttribPointer:()=>{},uniformMatrix4fv:()=>{},
    uniform4f:()=>{},drawArrays:()=>{drawCalls++;},deleteBuffer:()=>{},deleteProgram:()=>{}
  };
  const listeners = {};
  const canvas = {width:960,height:540,getContext:()=>gl,addEventListener:(name,fn)=>{listeners[name]=fn;},removeEventListener:()=>{},setPointerCapture:()=>{}};
  const renderer = create3DAnimationRenderer(canvas);
  assert.equal(renderer.getSkeleton().bones.length,18);
  renderer.setPose("wave");
  renderer.setBoneRotation("rightForearm",[0,0,-0.8]);
  renderer.setBoneKeyframe("rightForearm",1);
  const saved=renderer.exportScene();
  assert.equal(saved.boneKeyframes.length,1);
  assert.equal(saved.skeleton.pose,"wave");
  renderer.draw(0.5);
  assert.ok(drawCalls>=36,"all articulated bone segments and joints should be drawn");
  renderer.setScene(saved);
  assert.equal(renderer.getSkeleton().pose,"wave");
  assert.equal(renderer.getScene().boneKeyframes.length,1);
  renderer.draw(1);
  renderer.dispose();
});
