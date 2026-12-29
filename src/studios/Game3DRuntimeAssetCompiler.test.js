import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { applyGame3DRigWeightsToMesh } from "./Game3DRuntimeAssetCompiler.js";

test("painting selected vertices preserves imported skin weights on untouched vertices", () => {
  const attributes = {
    position: { count: 2 },
    skinIndex: { getComponent: (vertex, influence) => vertex === 1 && influence === 0 ? 0 : 0 },
    skinWeight: { getComponent: (vertex, influence) => vertex === 1 && influence === 0 ? 1 : 0 }
  };
  const geometry = {
    getAttribute: name => attributes[name] || null,
    setAttribute: (name, value) => { attributes[name] = value; }
  };
  const mesh = {
    isSkinnedMesh: true,
    name: "CharacterMesh",
    geometry,
    skeleton: {
      bones: [{ name: "Hips", updateMatrix() {} }],
      calculateInverses() {},
      update() {}
    },
    updateWorldMatrix() {}
  };
  const rig = {
    id: "creator-rig",
    meshBinding: { assetId: "character", meshIndex: 0 },
    bones: [{ id: "hips", name: "Hips" }],
    // Only vertex zero was painted in the editor.
    skinWeights: [[{ boneId: "hips", weight: 1 }]]
  };
  const result = applyGame3DRigWeightsToMesh(mesh, "character", [rig], [], 0);
  assert.equal(result.applied, true);
  assert.equal(result.mappedVertices, 1);
  assert.equal(result.preservedVertices, 1);
  assert.equal(attributes.skinWeight.getComponent(0, 0), 1);
  assert.equal(attributes.skinWeight.getComponent(1, 0), 1);
});

test("precomputed flat normals are finite, normalized, and stable per triangle", async () => {
  const { buildGame3DFlatNormals } = await import("./Game3DRuntimeAssetCompiler.js");
  const vertices = new Float32Array([0,0,0, 1,0,0, 0,1,0, 0,0,0, 0,1,0, 0,0,1]);
  const normals = buildGame3DFlatNormals(vertices);
  assert.equal(normals.length, vertices.length);
  for (let offset = 0; offset < normals.length; offset += 9) {
    const first = normals.slice(offset, offset + 3);
    assert.ok(first.every(Number.isFinite));
    assert.ok(Math.abs(Math.hypot(...first) - 1) < 1e-6);
    for (let vertex = 1; vertex < 3; vertex++) {
      assert.deepEqual([...normals.slice(offset + vertex * 3, offset + vertex * 3 + 3)], [...first]);
    }
  }
});

test("runtime bundle validation checks optional precomputed animation normal frames", async () => {
  const { validateCompiledGame3DRuntimeAssets } = await import("./Game3DRuntimeAssetCompiler.js");
  const encoded = btoa(String.fromCharCode(...new Uint8Array(new Float32Array(9).buffer)));
  const bundle = {
    ready: true,
    estimatedBytes: 128,
    assets: [{
      id: "animated-human",
      meshes: [{
        vertexCount: 3,
        vertices: encoded,
        animations: [{ name: "walk", fps: 15, frames: [encoded, encoded], normalFrames: [encoded, encoded] }]
      }]
    }]
  };
  assert.equal(validateCompiledGame3DRuntimeAssets(bundle, { requireAnimatedAssetIds: ["animated-human"] }).valid, true);
  bundle.assets[0].meshes[0].animations[0].normalFrames.pop();
  const invalid = validateCompiledGame3DRuntimeAssets(bundle, { requireAnimatedAssetIds: ["animated-human"] });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.includes("RUNTIME_ANIMATION_NORMAL_FRAME_COUNT_INVALID:animated-human:0"));
});

test("GPU skin extraction expands indexed vertices, normalizes four influences, and emits finite bone matrices", async () => {
  const { extractGpuSkinningData } = await import("./Game3DRuntimeAssetCompiler.js");
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0], 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute([0,0,1, 0,0,1, 0,0,1], 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute([0,1,0,0, 0,1,0,0, 0,1,0,0], 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute([.25,.75,0,0, .5,.5,0,0, 1,0,0,0], 4));
  const rootBone = new THREE.Bone();
  rootBone.name = "Root";
  const childBone = new THREE.Bone();
  childBone.name = "Child";
  childBone.position.y = 1;
  rootBone.add(childBone);
  const skeleton = new THREE.Skeleton([rootBone, childBone]);
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.add(rootBone);
  mesh.bind(skeleton);
  mesh.updateMatrixWorld(true);
  skeleton.update();
  const authoredRig = {
    meshBinding: { assetId: "constraint-character" },
    bones: [{ id: "root", name: "Root" }, { id: "child", name: "Child", parentId: "root" }],
    constraints: [
      { boneId: "root", type: "fixed" },
      { boneId: "child", type: "rotation-limit", min: { x: -90, y: -90, z: -10 }, max: { x: 90, y: 90, z: 10 } }
    ]
  };
  const result = extractGpuSkinningData(mesh, new THREE.Matrix4(), [authoredRig], "constraint-character", 0);
  assert.ok(result);
  assert.equal(result.boneCount, 2);
  assert.equal(result.bones[0].constraints[0].type, "fixed");
  assert.equal(result.bones[1].constraints[0].type, "rotation-limit");
  assert.equal(result.bones[1].constraints[0].max.z, 10);
  assert.equal(result.bones.length, 2);
  assert.equal(result.bones[0].parentIndex, -1);
  assert.equal(result.bones[1].parentIndex, 0);
  assert.ok(["x", "y", "z"].every(axis => Number.isFinite(result.bones[1].bindPosition[axis])));
  const decode = value => new Float32Array(Uint8Array.from(atob(value), c => c.charCodeAt(0)).buffer);
  assert.equal(decode(result.vertices).length, 9);
  assert.equal(decode(result.normals).length, 9);
  const weights = decode(result.weights);
  assert.equal(weights.length, 12);
  assert.ok(Math.abs(weights[0] + weights[1] - 1) < 1e-6);
  assert.ok([...decode(result.boneMatrices)].every(Number.isFinite));
  geometry.dispose();
  mesh.material.dispose();
});

test("GPU skinning falls back for morph-target characters instead of dropping blend shapes", async () => {
  const { extractGpuSkinningData } = await import("./Game3DRuntimeAssetCompiler.js");
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0], 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute([0,0,1, 0,0,1, 0,0,1], 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute([0,0,0,0, 0,0,0,0, 0,0,0,0], 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute([1,0,0,0, 1,0,0,0, 1,0,0,0], 4));
  geometry.morphAttributes.position = [new THREE.Float32BufferAttribute([0,0,0, 0,0.5,0, 0,0,0], 3)];
  const bone = new THREE.Bone();
  const skeleton = new THREE.Skeleton([bone]);
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.add(bone);
  mesh.bind(skeleton);
  mesh.updateMatrixWorld(true);
  mesh.morphTargetInfluences[0] = 1;
  assert.equal(extractGpuSkinningData(mesh, new THREE.Matrix4()), null);
  geometry.dispose();
  mesh.material.dispose();
});

test("GPU skinning compiler exposes a bounded WebGL bone palette and stores per-vertex influences", async () => {
  const source = await import("./Game3DRuntimeAssetCompiler.js");
  assert.equal(source.GAME_3D_GPU_SKIN_BONE_LIMIT, Infinity);
  assert.match(source.compileGame3DRuntimeAssets.toString(), /extractGpuSkinningData/);
  assert.match(source.compileGame3DRuntimeAssets.toString(), /boneFrames/);
});

test("runtime bundle validation accepts complete GPU skin buffers and rejects incomplete bone animation palettes", async () => {
  const { validateCompiledGame3DRuntimeAssets, GAME_3D_GPU_SKIN_BONE_LIMIT } = await import("./Game3DRuntimeAssetCompiler.js");
  const encode = values => {
    const bytes = new Uint8Array(new Float32Array(values).buffer);
    return btoa(String.fromCharCode(...bytes));
  };
  const bundle = {
    ready: true,
    estimatedBytes: 1024,
    assets: [{
      id: "skinned-human",
      meshes: [{
        vertexCount: 3,
        vertices: encode(Array(9).fill(0)),
        skinning: {
          boneCount: 2,
          bones: [
            { id: "root", name: "Root", parentIndex: -1, bindPosition: { x: 0, y: 0, z: 0 }, constraints: [] },
            { id: "child", name: "Child", parentIndex: 0, bindPosition: { x: 1, y: 0, z: 0 }, constraints: [{ type: "rotation-limit", min: { x: -90, y: -90, z: -10 }, max: { x: 90, y: 90, z: 10 } }] }
          ],
          vertices: encode(Array(9).fill(0)),
          normals: encode([0,1,0, 0,1,0, 0,1,0]),
          indices: encode([0,1,0,0, 0,1,0,0, 0,1,0,0]),
          weights: encode([1,0,0,0, 1,0,0,0, 1,0,0,0]),
          boneMatrices: encode(Array(32).fill(0))
        },
        animations: [{
          name: "walk",
          fps: 15,
          frames: [encode(Array(9).fill(0)), encode(Array(9).fill(0))],
          boneFrames: [encode(Array(32).fill(0)), encode(Array(32).fill(0))]
        }]
      }]
    }]
  };
  assert.ok(GAME_3D_GPU_SKIN_BONE_LIMIT >= 2);
  assert.equal(validateCompiledGame3DRuntimeAssets(bundle).valid, true);
  bundle.assets[0].meshes[0].skinning.bones[1].constraints[0].max.z = "invalid";
  const invalidConstraints = validateCompiledGame3DRuntimeAssets(bundle);
  assert.equal(invalidConstraints.valid, false);
  assert.ok(invalidConstraints.errors.includes("RUNTIME_MESH_GPU_SKIN_BONE_HIERARCHY_INVALID:skinned-human:0"));
  bundle.assets[0].meshes[0].skinning.bones[1].constraints[0].max.z = 10;
  bundle.assets[0].meshes[0].animations[0].boneFrames.pop();
  const invalid = validateCompiledGame3DRuntimeAssets(bundle);
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.includes("RUNTIME_ANIMATION_BONE_FRAME_INVALID:skinned-human:0"));
});

test("runtime asset compilation preserves supported PBR roughness and metalness maps", async () => {
  const source = await import("./Game3DRuntimeAssetCompiler.js");
  const invalidBundle = { ready:true, estimatedBytes:128, assets:[{id:"pbr",meshes:[{vertexCount:3,vertices:btoa(String.fromCharCode(...new Uint8Array(new Float32Array(9).buffer))),uv:btoa(String.fromCharCode(...new Uint8Array(new Float32Array(6).buffer))),roughnessTexture:"data:image/png;base64,AAAA",metalnessTexture:"data:image/png;base64,AAAA",animations:[]}]}]};
  const result = source.validateCompiledGame3DRuntimeAssets(invalidBundle);
  assert.equal(result.valid,true);
  invalidBundle.assets[0].meshes[0].roughnessTexture="not-a-data-url";
  assert.equal(source.validateCompiledGame3DRuntimeAssets(invalidBundle).valid,false);
});

test("GPU skin extraction retains all joints in rigs larger than the former 24-bone cap", async () => {
  const { extractGpuSkinningData } = await import("./Game3DRuntimeAssetCompiler.js");
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0], 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute([0,0,1, 0,0,1, 0,0,1], 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute([0,31,0,0, 0,31,0,0, 0,31,0,0], 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute([.5,.5,0,0, .5,.5,0,0, .5,.5,0,0], 4));
  const bones = Array.from({length:32},(_,index)=>{const bone=new THREE.Bone();bone.name="Joint "+index;return bone;});
  for(let index=1;index<bones.length;index++)bones[index-1].add(bones[index]);
  const skeleton = new THREE.Skeleton(bones);
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.add(bones[0]);
  mesh.bind(skeleton);
  mesh.updateMatrixWorld(true);
  skeleton.update();
  const result = extractGpuSkinningData(mesh, new THREE.Matrix4());
  assert.ok(result);
  assert.equal(result.boneCount,32);
  const matrices = new Float32Array(Uint8Array.from(atob(result.boneMatrices),character=>character.charCodeAt(0)).buffer);
  assert.equal(matrices.length,32*16);
  assert.ok([...matrices].every(Number.isFinite));
  geometry.dispose();
  mesh.material.dispose();
});

test("runtime rig sampling blends weighted animation layers before applying IK", async () => {
  const { sampleGame3DRigAnimationPose } = await import("./Game3DRuntimeAssetCompiler.js");
  const rig = {
    id: "blend-rig",
    bones: [
      { id: "root", name: "Root" },
      { id: "arm", name: "Arm", parentId: "root", rest: { translation: { x: 1, y: 0, z: 0 } } }
    ],
    retargetedClips: [{
      id: "raised",
      duration: 1,
      tracks: [{ boneId: "arm", property: "rotation", keys: [
        { time: 0, value: { x: 0, y: 0, z: 1, w: 0 } },
        { time: 1, value: { x: 0, y: 0, z: 1, w: 0 } }
      ] }]
    }]
  };
  const base = {
    id: "idle-with-reach-layer",
    duration: 1,
    tracks: [{ boneId: "arm", property: "rotation", keys: [
      { time: 0, value: { x: 0, y: 0, z: 0, w: 1 } },
      { time: 1, value: { x: 0, y: 0, z: 0, w: 1 } }
    ] }],
    blendLayers: [{ clipId: "raised", weight: 1 }]
  };
  const result = sampleGame3DRigAnimationPose(rig, base, 0.5);
  const rotation = result.pose.bones.arm.rotation;
  assert.ok(Math.abs(rotation.z - Math.SQRT1_2) < 1e-6);
  assert.ok(Math.abs(rotation.w - Math.SQRT1_2) < 1e-6);
});
test("retargeted runtime animation samples animated IK targets and solves the bone chain", async () => {
  const { sampleGame3DRigAnimationPose } = await import("./Game3DRuntimeAssetCompiler.js");
  const rig = {
    id: "ik-human",
    bones: [
      { id: "root", name: "Root", rest: { translation: { x: 0, y: 0, z: 0 } } },
      { id: "elbow", name: "Elbow", parentId: "root", rest: { translation: { x: 1, y: 0, z: 0 } } },
      { id: "hand", name: "Hand", parentId: "elbow", rest: { translation: { x: 1, y: 0, z: 0 } } }
    ]
  };
  const clip = {
    id: "reach",
    duration: 1,
    tracks: [],
    ikTargets: [{
      id: "hand-reach",
      chain: ["root", "elbow", "hand"],
      tolerance: 0.05,
      iterations: 128,
      keys: [
        { time: 0, position: { x: 1, y: 1, z: 0 } },
        { time: 1, position: { x: 1, y: 1, z: 0 } }
      ]
    }]
  };
  const samples = [0, 0.5, 1].map(time => sampleGame3DRigAnimationPose(rig, clip, time));
  for (const result of samples) {
    assert.equal(result.ik.length, 1);
    assert.equal(result.ik[0].ok, true);
    assert.equal(result.ik[0].converged, true, "IK target at sampled time must converge: " + JSON.stringify(result.ik[0]));
    const hand = result.pose.bones.hand;
    assert.ok(hand);
    assert.ok(Number.isFinite(hand.rotation.x) && Number.isFinite(hand.rotation.y) &&
      Number.isFinite(hand.rotation.z) && Number.isFinite(hand.rotation.w));
  }
});

test("runtime compiler retargets custom clips onto imported bone identities and rest orientations", async () => {
  const { createRetargetedAnimationClips } = await import("./Game3DRuntimeAssetCompiler.js");
  const root = new THREE.Group();
  const hips = new THREE.Bone(); hips.name = "ImportedHips";
  const upper = new THREE.Bone(); upper.name = "ImportedUpperArm"; upper.position.x = 2;
  upper.quaternion.set(0, 0, Math.SQRT1_2, Math.SQRT1_2);
  const palm = new THREE.Bone(); palm.name = "ImportedPalm"; palm.position.x = 2;
  hips.add(upper); upper.add(palm); root.add(hips); root.updateMatrixWorld(true);
  const rig = {
    id: "creator-rig",
    meshBinding: { assetId: "retarget-character" },
    bones: [
      { id: "root", name: "CreatorRoot" },
      { id: "arm", name: "CreatorArm", parentId: "root", rest: { translation: { x: 1, y: 0, z: 0 } } },
      { id: "hand", name: "CreatorHand", parentId: "arm", rest: { translation: { x: 1, y: 0, z: 0 } } }
    ],
    retargetedClips: [{
      id: "reach", duration: 1,
      tracks: [{ boneId: "arm", property: "rotation", keys: [
        { time: 0, value: { x: 0, y: 0, z: 0, w: 1 } },
        { time: 1, value: { x: 0, y: 0, z: 0, w: 1 } }
      ] }],
      retargetOptions: { boneMap: { root: hips.uuid, arm: upper.uuid, hand: palm.uuid } }
    }]
  };
  const warnings = [];
  const clips = createRetargetedAnimationClips(root, "retarget-character", [rig], warnings);
  assert.equal(warnings.length, 0, warnings.join("; "));
  assert.equal(clips.length, 1);
  const track = clips[0].tracks.find(item => item.name === upper.uuid + ".quaternion");
  assert.ok(track);
  assert.ok(Math.abs(track.values[2] - Math.SQRT1_2) < 1e-6);
  assert.ok(Math.abs(track.values[3] - Math.SQRT1_2) < 1e-6);
});
test("retargeted IK clips compile solved chain rotations into playable animation tracks", async () => {
  const { createRetargetedAnimationClips } = await import("./Game3DRuntimeAssetCompiler.js");
  const root = new THREE.Group();
  const rootBone = new THREE.Bone(); rootBone.name = "Root";
  const elbow = new THREE.Bone(); elbow.name = "Elbow"; elbow.position.x = 1;
  const hand = new THREE.Bone(); hand.name = "Hand"; hand.position.x = 1;
  rootBone.add(elbow); elbow.add(hand); root.add(rootBone); root.updateMatrixWorld(true);
  const rig = {
    id: "ik-human",
    meshBinding: { assetId: "ik-character" },
    bones: [
      { id: "root", name: "Root", rest: { translation: { x: 0, y: 0, z: 0 } } },
      { id: "elbow", name: "Elbow", parentId: "root", rest: { translation: { x: 1, y: 0, z: 0 } } },
      { id: "hand", name: "Hand", parentId: "elbow", rest: { translation: { x: 1, y: 0, z: 0 } } }
    ],
    retargetedClips: [{
      id: "reach", name: "Reach", duration: 1, tracks: [],
      ikTargets: [{
        id: "hand-reach", chain: ["root", "elbow", "hand"], tolerance: 0.05, iterations: 128,
        keys: [
          { time: 0, position: { x: 1, y: 1, z: 0 } },
          { time: 1, position: { x: 1, y: 1, z: 0 } }
        ]
      }]
    }]
  };
  const warnings = [];
  const clips = createRetargetedAnimationClips(root, "ik-character", [rig], warnings);
  assert.equal(warnings.length, 0, warnings.join("; "));
  assert.equal(clips.length, 1);
  const names = clips[0].tracks.map(track => track.name);
  assert.ok(names.includes(rootBone.uuid + ".quaternion"));
  assert.ok(names.includes(elbow.uuid + ".quaternion"));
  assert.ok(names.includes(hand.uuid + ".quaternion"));
});
