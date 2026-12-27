import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { createGame3DSkeleton, sampleGame3DSkeletonClip, solveGame3DSkeletonCCD, retargetGame3DSkeletonClip, blendGame3DSkeletonPoses, normalizeRetargetName } from "./Game3DSkeletonSystem.js";

export const GAME_3D_RUNTIME_BUNDLE_LIMIT_BYTES = 12 * 1024 * 1024;
const MAX_ASSET_BYTES = 256 * 1024 * 1024;
const MAX_MESHES_PER_ASSET = 32;
const MAX_VERTICES_PER_ASSET = 100000;
const MAX_ANIMATION_CLIPS = 4;
const MAX_ANIMATION_FRAMES = 30;
const MAX_ANIMATION_VERTEX_SAMPLES = 220000;
const MAX_ANIMATION_SECONDS = 12;
const MAX_ANIMATION_FPS = 15;

const clean = (value, max = 160) => String(value ?? "").replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, max);
const extensionOf = name => (String(name || "").split(".").pop() || "").toLowerCase();

export function buildGame3DFlatNormals(vertices = []) {
  const source = vertices instanceof Float32Array ? vertices : new Float32Array(vertices);
  const output = new Float32Array(source.length);
  for (let offset = 0; offset + 8 < source.length; offset += 9) {
    const ax = source[offset + 3] - source[offset], ay = source[offset + 4] - source[offset + 1], az = source[offset + 5] - source[offset + 2];
    const bx = source[offset + 6] - source[offset], by = source[offset + 7] - source[offset + 1], bz = source[offset + 8] - source[offset + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length; ny /= length; nz /= length;
    for (let vertex = 0; vertex < 3; vertex++) {
      const index = offset + vertex * 3;
      output[index] = nx; output[index + 1] = ny; output[index + 2] = nz;
    }
  }
  return output;
}

function encodeFloat32(values) {
  const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize)));
  }
  return btoa(binary);
}

function materialColor(mesh) {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (material?.color?.isColor) return "#" + material.color.getHexString();
  return "#b8a0d8";
}

function materialSurface(mesh) {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const color = material?.color?.isColor ? "#" + material.color.getHexString() : "#b8a0d8";
  const emissive = material?.emissive?.isColor ? "#" + material.emissive.getHexString() : "#000000";
  const finiteClamp = (value, fallback) => Number.isFinite(Number(value)) ? Math.max(0, Math.min(1, Number(value))) : fallback;
  return {
    baseColor: color,
    roughness: finiteClamp(material?.roughness, 0.82),
    metalness: finiteClamp(material?.metalness, 0),
    emissive,
    emissiveIntensity: Math.max(0, Math.min(8, Number(material?.emissiveIntensity) || 0))
  };
}

function meshVertexCount(mesh) {
  const position = mesh.geometry?.getAttribute?.("position");
  if (!position) return 0;
  const index = mesh.geometry.index;
  return index ? index.count : position.count;
}

function extractMeshVertices(mesh, normalizationMatrix) {
  const geometry = mesh.geometry;
  if (mesh.isSkinnedMesh) mesh.skeleton?.update?.();
  const position = geometry?.getAttribute?.("position");
  if (!position) return null;
  const index = geometry.index;
  const count = index ? index.count : position.count;
  const triangleCount = count - (count % 3);
  if (!triangleCount) return null;
  const output = new Float32Array(triangleCount * 3);
  const vertex = new THREE.Vector3();
  for (let offset = 0; offset < triangleCount; offset++) {
    const vertexIndex = index ? index.getX(offset) : offset;
    if (typeof mesh.getVertexPosition === "function") mesh.getVertexPosition(vertexIndex, vertex);
    else vertex.fromBufferAttribute(position, vertexIndex);
    vertex.applyMatrix4(mesh.matrixWorld).applyMatrix4(normalizationMatrix);
    output[offset * 3] = vertex.x;
    output[offset * 3 + 1] = vertex.y;
    output[offset * 3 + 2] = vertex.z;
  }
  return output;
}

// Backward-compatible export: the renderer now selects palette size from device limits.
export const GAME_3D_GPU_SKIN_BONE_LIMIT = Infinity;

export function extractGpuSkinningData(mesh, normalizationMatrix, rigs = [], assetId = "", meshIndex = 0) {
  const matchingRigInput = (Array.isArray(rigs) ? rigs : []).find(rig =>
    rig?.meshBinding?.assetId === assetId &&
    (rig.meshBinding.meshIndex == null || rig.meshBinding.meshIndex === meshIndex)
  );
  const matchingRig = matchingRigInput ? createGame3DSkeleton(matchingRigInput) : null;
  if (!mesh?.isSkinnedMesh || !mesh.skeleton?.bones?.length) return null;
  const geometry = mesh.geometry;
  // The WebGL skinning shader currently supports bone deformation only. Morph
  // targets must stay on the baked-vertex path so facial/body blend shapes are
  // never silently dropped from an imported character.
  if (Object.values(geometry?.morphAttributes || {}).some(attributes => Array.isArray(attributes) && attributes.length > 0) ||
      (Array.isArray(mesh.morphTargetInfluences) && mesh.morphTargetInfluences.length > 0)) return null;
  const position = geometry?.getAttribute?.("position");
  const skinIndex = geometry?.getAttribute?.("skinIndex");
  const skinWeight = geometry?.getAttribute?.("skinWeight");
  if (!position || !skinIndex || !skinWeight || skinIndex.itemSize < 4 || skinWeight.itemSize < 4) return null;
  const index = geometry.index;
  const count = index ? index.count : position.count;
  const triangleCount = count - (count % 3);
  if (!triangleCount) return null;
  const positions = new Float32Array(triangleCount * 3);
  const normals = new Float32Array(triangleCount * 3);
  const indices = new Float32Array(triangleCount * 4);
  const weights = new Float32Array(triangleCount * 4);
  const normalAttribute = geometry.getAttribute("normal");
  for (let offset = 0; offset < triangleCount; offset++) {
    const sourceIndex = index ? index.getX(offset) : offset;
    positions.set([position.getX(sourceIndex), position.getY(sourceIndex), position.getZ(sourceIndex)], offset * 3);
    if (normalAttribute) normals.set([normalAttribute.getX(sourceIndex), normalAttribute.getY(sourceIndex), normalAttribute.getZ(sourceIndex)], offset * 3);
    else normals.set([0, 1, 0], offset * 3);
    let total = 0;
    for (let influence = 0; influence < 4; influence++) {
      const bone = skinIndex.getComponent(sourceIndex, influence);
      const weight = Math.max(0, Number(skinWeight.getComponent(sourceIndex, influence)) || 0);
      if (!Number.isInteger(bone) || bone < 0 || bone >= mesh.skeleton.bones.length) return null;
      indices[offset * 4 + influence] = bone;
      weights[offset * 4 + influence] = weight;
      total += weight;
    }
    if (!(total > 0)) return null;
    for (let influence = 0; influence < 4; influence++) weights[offset * 4 + influence] /= total;
  }
  const meshTransform = normalizationMatrix.clone().multiply(mesh.matrixWorld).multiply(mesh.bindMatrixInverse);
  const matrices = [];
  for (let boneIndex = 0; boneIndex < mesh.skeleton.bones.length; boneIndex++) {
    const bone = mesh.skeleton.bones[boneIndex];
    const inverse = mesh.skeleton.boneInverses[boneIndex];
    if (!bone || !inverse) return null;
    const matrix = meshTransform.clone().multiply(bone.matrixWorld).multiply(inverse).multiply(mesh.bindMatrix);
    matrices.push(...matrix.elements);
  }
  const boneIndices = new Map(mesh.skeleton.bones.map((bone, index) => [bone, index]));
  const bones = mesh.skeleton.bones.map((bone, index) => {
    let parent = bone.parent;
    while (parent && !boneIndices.has(parent)) parent = parent.parent;
    const bindPosition = new THREE.Vector3().setFromMatrixPosition(mesh.bindMatrixInverse.clone().multiply(bone.matrixWorld));
    return {
      id: String(bone.uuid || bone.name || "bone-" + index),
      name: clean(bone.name || "Bone " + index, 120),
      parentIndex: parent ? boneIndices.get(parent) : -1,
      bindPosition: { x: bindPosition.x, y: bindPosition.y, z: bindPosition.z },
      constraints: matchingRig ? matchingRig.constraints.filter(constraint => {
        const sourceBone = matchingRig.bones.find(candidate => candidate.id === constraint.boneId);
        return sourceBone && normalizeRetargetName(sourceBone.name) === normalizeRetargetName(bone.name);
      }).map(constraint => ({ type: constraint.type, min: { ...constraint.min }, max: { ...constraint.max } })) : []
    };
  });
  return {
    boneCount: mesh.skeleton.bones.length,
    bones,
    vertices: encodeFloat32(positions),
    normals: encodeFloat32(normals),
    indices: encodeFloat32(indices),
    weights: encodeFloat32(weights),
    boneMatrices: encodeFloat32(new Float32Array(matrices))
  };
}

function extractGpuBonePalette(mesh, normalizationMatrix) {
  if (!mesh?.isSkinnedMesh || !mesh.skeleton?.bones?.length) return null;
  const meshTransform = normalizationMatrix.clone().multiply(mesh.matrixWorld).multiply(mesh.bindMatrixInverse);
  const matrices = [];
  for (let boneIndex = 0; boneIndex < mesh.skeleton.bones.length; boneIndex++) {
    const bone = mesh.skeleton.bones[boneIndex];
    const inverse = mesh.skeleton.boneInverses[boneIndex];
    if (!bone || !inverse) return null;
    matrices.push(...meshTransform.clone().multiply(bone.matrixWorld).multiply(inverse).multiply(mesh.bindMatrix).elements);
  }
  return encodeFloat32(new Float32Array(matrices));
}

function extractMeshUVs(mesh, expectedVertexCount) {
  const uv = mesh.geometry?.getAttribute?.("uv");
  if (!uv || uv.itemSize < 2) return null;
  const index = mesh.geometry.index;
  const count = index ? index.count : mesh.geometry.getAttribute("position")?.count || 0;
  const triangleCount = count - (count % 3);
  if (triangleCount !== expectedVertexCount) throw new Error("TEXTURE_UV_VERTEX_COUNT_MISMATCH: UVs do not align with expanded triangle vertices.");
  const output = new Float32Array(triangleCount * 2);
  for (let offset = 0; offset < triangleCount; offset++) {
    const vertexIndex = index ? index.getX(offset) : offset;
    output[offset * 2] = uv.getX(vertexIndex);
    output[offset * 2 + 1] = uv.getY(vertexIndex);
  }
  return output;
}

function textureToDataURL(texture, meshName) {
  if (!texture) return null;
  const source = texture.image;
  if (!source) throw new Error("TEXTURE_IMAGE_MISSING: " + meshName + " has a base-colour texture without decoded image data.");
  const width = Number(source.width || source.videoWidth || source.naturalWidth || 0);
  const height = Number(source.height || source.videoHeight || source.naturalHeight || 0);
  if (!width || !height || width > 4096 || height > 4096) throw new Error("TEXTURE_DIMENSIONS_UNSUPPORTED: " + meshName + " texture dimensions are missing or exceed 4096x4096.");
  if (typeof document === "undefined" || typeof document.createElement !== "function") throw new Error("TEXTURE_CANVAS_UNAVAILABLE: browser canvas is required to embed imported texture images.");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: false });
  if (!context) throw new Error("TEXTURE_CANVAS_UNAVAILABLE: could not create a 2D canvas for " + meshName + ".");
  try {
    context.drawImage(source, 0, 0, width, height);
    const dataURL = canvas.toDataURL("image/png");
    if (!dataURL.startsWith("data:image/png;base64,")) throw new Error("texture encoding returned an unsupported data URL");
    return dataURL;
  } catch (error) {
    throw new Error("TEXTURE_EMBED_FAILED: " + meshName + ": " + String(error?.message || error).slice(0, 180));
  }
}

async function compileMeshMaterial(mesh, vertexCount) {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  if (materials.filter(Boolean).length > 1) throw new Error("MULTI_MATERIAL_MESH_UNSUPPORTED: " + clean(mesh.name || "mesh") + " uses multiple material slots; split the mesh into single-material objects before export.");
  const material = materials[0];
  const unsupported = ["normalMap", "aoMap", "emissiveMap", "alphaMap", "bumpMap", "displacementMap", "specularMap"];
  const unsupportedMap = unsupported.find(key => material?.[key]);
  if (unsupportedMap) throw new Error("UNSUPPORTED_TEXTURE_CHANNEL: " + clean(mesh.name || "mesh") + " uses " + unsupportedMap + "; only base-colour maps are currently supported.");
  const hasTexture = Boolean(material?.map || material?.roughnessMap || material?.metalnessMap);
  if (!hasTexture) return { uv: null, baseColorTexture: null, roughnessTexture: null, metalnessTexture: null };
  const uvs = extractMeshUVs(mesh, vertexCount);
  if (!uvs) throw new Error("TEXTURE_UV_MISSING: " + clean(mesh.name || "mesh") + " has a PBR texture but no UV coordinates.");
  const meshName = clean(mesh.name || "mesh");
  return {
    uv: encodeFloat32(uvs),
    baseColorTexture: material?.map ? textureToDataURL(material.map, meshName + " base colour") : null,
    roughnessTexture: material?.roughnessMap ? textureToDataURL(material.roughnessMap, meshName + " roughness") : null,
    metalnessTexture: material?.metalnessMap ? textureToDataURL(material.metalnessMap, meshName + " metalness") : null
  };
}

export function applyGame3DRigWeightsToMesh(mesh, assetId, rigs = [], warnings = [], meshIndex = null) {
  if (!mesh?.isSkinnedMesh || !mesh.skeleton?.bones?.length) return { applied: false, reason: "MESH_NOT_SKINNED" };
  const rig = (Array.isArray(rigs) ? rigs : []).find(item =>
    item?.meshBinding?.assetId === assetId &&
    (Number.isInteger(item.meshBinding.meshIndex) ? item.meshBinding.meshIndex === meshIndex : (!item.meshBinding.meshName || item.meshBinding.meshName === mesh.name || item.meshBinding.meshName === mesh.parent?.name || /\.(gltf|glb)$/i.test(item.meshBinding.meshName)))
  );
  if (!rig) return { applied: false, reason: "NO_BOUND_RIG" };
  const position = mesh.geometry?.getAttribute?.("position");
  if (!position) return { applied: false, reason: "POSITION_ATTRIBUTE_MISSING" };
  const rigBoneNames = new Map((rig.bones || []).map(bone => [bone.id, String(bone.name || bone.id).toLowerCase()]));
  const rigBonesByName = new Map((rig.bones || []).map(bone => [String(bone.name || bone.id).toLowerCase(), bone]));
  const meshBoneIndices = new Map(mesh.skeleton.bones.map((bone, index) => [String(bone.name || "").toLowerCase(), index]));
  let restApplied = 0;
  for (const bone of mesh.skeleton.bones) {
    const source = rigBonesByName.get(String(bone.name || "").toLowerCase());
    if (!source?.rest) continue;
    const rest = source.rest;
    if (rest.translation) bone.position.set(rest.translation.x, rest.translation.y, rest.translation.z);
    if (rest.rotation) bone.quaternion.set(rest.rotation.x, rest.rotation.y, rest.rotation.z, rest.rotation.w);
    if (rest.scale) bone.scale.set(rest.scale.x, rest.scale.y, rest.scale.z);
    bone.updateMatrix();
    restApplied++;
  }
  if (restApplied) {
    mesh.updateWorldMatrix?.(true, true);
    mesh.skeleton.calculateInverses();
    mesh.skeleton.update();
    warnings.push(mesh.name + ": " + restApplied + " creator rig rest transform(s) applied to the imported skeleton.");
  }
  if (!Array.isArray(rig.skinWeights) || !rig.skinWeights.length) return { applied: false, restApplied, reason: "NO_CUSTOM_WEIGHTS" };
  const indices = new Uint16Array(position.count * 4);
  const weights = new Float32Array(position.count * 4);
  const originalIndices = mesh.geometry.getAttribute("skinIndex");
  const originalWeights = mesh.geometry.getAttribute("skinWeight");
  let mappedVertices = 0;
  let preservedVertices = 0;
  for (let vertexIndex = 0; vertexIndex < position.count; vertexIndex++) {
    const influences = (rig.skinWeights[vertexIndex] || []).slice(0, 4);
    const valid = influences.map(item => ({
      boneIndex: meshBoneIndices.get(rigBoneNames.get(item.boneId) || String(item.boneId || "").toLowerCase()),
      weight: Math.max(0, Number(item.weight) || 0)
    })).filter(item => Number.isInteger(item.boneIndex) && item.weight > 0);
    const total = valid.reduce((sum, item) => sum + item.weight, 0);
    if (!total) {
      // A creator may paint only selected vertices. Keep the imported glTF/FBX
      // influences everywhere else instead of silently making those vertices rigid.
      if (originalIndices && originalWeights) {
        let originalTotal = 0;
        for (let influence = 0; influence < 4; influence++) {
          const offset = vertexIndex * 4 + influence;
          const boneIndex = Number(originalIndices.getComponent(vertexIndex, influence));
          const weight = Math.max(0, Number(originalWeights.getComponent(vertexIndex, influence)) || 0);
          if (Number.isInteger(boneIndex) && boneIndex >= 0 && boneIndex < mesh.skeleton.bones.length && weight > 0) {
            indices[offset] = boneIndex;
            weights[offset] = weight;
            originalTotal += weight;
          }
        }
        if (originalTotal > 0) {
          for (let influence = 0; influence < 4; influence++) weights[vertexIndex * 4 + influence] /= originalTotal;
          preservedVertices++;
        }
      }
      continue;
    }
    mappedVertices++;
    valid.forEach((item, index) => {
      indices[vertexIndex * 4 + index] = item.boneIndex;
      weights[vertexIndex * 4 + index] = item.weight / total;
    });
  }
  if (!mappedVertices) {
    warnings.push(mesh.name + ": custom rig weights did not match the imported skeleton bone names.");
    return { applied: false, restApplied, reason: "BONE_NAME_MAPPING_FAILED" };
  }
  mesh.geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(indices, 4));
  mesh.geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
  mesh.skeleton.update();
  warnings.push(mesh.name + ": custom rig weights applied to " + mappedVertices + " vertices; " + preservedVertices + " untouched vertices retained their imported skin weights before animation baking.");
  return { applied: true, restApplied, mappedVertices, preservedVertices, vertexCount: position.count };
}

export function sampleGame3DRigAnimationPose(rigInput = {}, clip = {}, time = 0) {
  const rig = createGame3DSkeleton(rigInput);
  const sampled = sampleGame3DSkeletonClip(rig, clip, time);
  const blendLayers = Array.isArray(clip.blendLayers) ? clip.blendLayers.slice(0, 8) : [];
  const poseLayers = [{ pose: sampled.pose, weight: Math.max(0, Number(clip.baseWeight ?? 1) || 0) }];
  for (const layer of blendLayers) {
    const sourceClip = rig.retargetedClips.find(item => String(item.id || item.name || "") === String(layer.clipId || ""));
    const weight = Math.max(0, Math.min(1, Number(layer.weight) || 0));
    if (!sourceClip || weight <= 0) continue;
    const layerDuration = Math.max(0.0001, Number(sourceClip.duration) || 1);
    const layerTime = (Number(time || 0) * Math.max(0, Math.min(4, Number(layer.timeScale ?? 1) || 1)) + (Number(layer.timeOffset) || 0));
    const sampleTime = layer.loop === false
      ? Math.max(0, Math.min(layerDuration, layerTime))
      : ((layerTime % layerDuration) + layerDuration) % layerDuration;
    poseLayers.push({ pose: sampleGame3DSkeletonClip(rig, sourceClip, sampleTime).pose, weight });
  }
  let pose = poseLayers.length > 1 ? blendGame3DSkeletonPoses(rig, poseLayers) : sampled.pose;
  const ik = [];
  for (const target of Array.isArray(clip.ikTargets) ? clip.ikTargets : []) {
    const keys = (Array.isArray(target.keys) ? target.keys : []).filter(key =>
      Number.isFinite(Number(key.time)) && key.position && ["x", "y", "z"].every(axis => Number.isFinite(Number(key.position[axis])))
    ).sort((a, b) => Number(a.time) - Number(b.time));
    let position = target.target;
    if (keys.length) {
      const t = Math.max(0, Number(time) || 0);
      let left = keys[0], right = keys[keys.length - 1];
      for (let index = 1; index < keys.length; index++) {
        if (Number(keys[index].time) >= t) { left = keys[index - 1]; right = keys[index]; break; }
      }
      const span = Math.max(1e-6, Number(right.time) - Number(left.time));
      const alpha = Math.max(0, Math.min(1, (t - Number(left.time)) / span));
      position = Object.fromEntries(["x", "y", "z"].map(axis => [
        axis, Number(left.position[axis]) + (Number(right.position[axis]) - Number(left.position[axis])) * alpha
      ]));
    }
    if (!position || !Array.isArray(target.chain)) {
      ik.push({ id: clean(target.id || "ik-target"), ok: false, reason: "IK_TARGET_OR_CHAIN_MISSING" });
      continue;
    }
    const solved = solveGame3DSkeletonCCD(rig, pose, {
      chain: target.chain,
      target: position,
      tolerance: target.tolerance,
      iterations: target.iterations
    });
    pose = solved.pose;
    ik.push({ id: clean(target.id || "ik-target"), ok: solved.ok, converged: solved.converged, error: solved.error, errors: solved.errors });
  }
  return { ...sampled, pose, ik };
}

function createImportedTargetSkeleton(root, assetId) {
  const bones = [];
  const nodes = new Map();
  root.traverse(node => {
    if (!node.isBone) return;
    let parent = node.parent;
    while (parent && !parent.isBone) parent = parent.parent;
    const id = String(node.uuid || node.name || "bone-" + bones.length);
    nodes.set(id, node);
    bones.push({
      id,
      name: node.name || id,
      parentId: parent ? String(parent.uuid || parent.name) : null,
      rest: {
        translation: { x: node.position.x, y: node.position.y, z: node.position.z },
        rotation: { x: node.quaternion.x, y: node.quaternion.y, z: node.quaternion.z, w: node.quaternion.w },
        scale: { x: node.scale.x, y: node.scale.y, z: node.scale.z }
      }
    });
  });
  return { skeleton: createGame3DSkeleton({ id: clean(assetId + "-imported-rig", 120), bones }), nodes };
}

export function createRetargetedAnimationClips(root, assetId, rigs = [], warnings = []) {
  const clips = [];
  const imported = createImportedTargetSkeleton(root, assetId);
  if (!imported.skeleton.bones.length) return clips;
  for (const rawRig of Array.isArray(rigs) ? rigs : []) {
    if (rawRig?.meshBinding?.assetId !== assetId || !Array.isArray(rawRig.retargetedClips)) continue;
    const rig = createGame3DSkeleton(rawRig);
    for (const source of rawRig.retargetedClips) {
      const sourceTracks = Array.isArray(source.tracks) ? source.tracks : [];
      const trackProperties = new Map();
      for (const track of sourceTracks) {
        const boneId = String(track.boneId || track.target || "");
        const property = ["translation", "rotation", "scale"].includes(track.property) ? track.property : null;
        if (!boneId || !property) continue;
        const properties = trackProperties.get(boneId) || new Set();
        properties.add(property);
        trackProperties.set(boneId, properties);
      }
      const ikBoneIds = new Set((Array.isArray(source.ikTargets) ? source.ikTargets : []).flatMap(target => Array.isArray(target.chain) ? target.chain.map(String) : []));
      for (const boneId of ikBoneIds) {
        const properties = trackProperties.get(boneId) || new Set();
        properties.add("rotation");
        trackProperties.set(boneId, properties);
      }
      const duration = Math.max(0.0001, Math.min(12, Number(source.duration) || 1));
      const frameCount = Math.max(2, Math.min(30, Math.ceil(duration * 15) + 1));
      const fps = (frameCount - 1) / duration;
      const times = Array.from({ length: frameCount }, (_, index) => index / fps);
      const samples = times.map(time => sampleGame3DRigAnimationPose(rig, source, time));
      const failedIK = samples.flatMap((sample, frameIndex) => (sample.ik || []).filter(result => !result.ok || !result.converged).map(result => ({ frameIndex, ...result })));
      if (failedIK.length) {
        warnings.push((source.name || source.id || "Retargeted clip") + ": IK did not converge for every sampled frame (" + failedIK.slice(0, 4).map(result => result.id + "@" + result.frameIndex).join(", ") + ").");
        continue;
      }
      const sampledTracks = [];
      for (const [boneId, properties] of trackProperties) {
        for (const property of properties) {
          sampledTracks.push({
            boneId,
            property,
            keys: samples.map((sample, index) => ({ time: times[index], value: sample.pose.bones[boneId]?.[property] }))
              .filter(key => key.value !== undefined)
          });
        }
      }
      const retargeted = retargetGame3DSkeletonClip(rig, imported.skeleton, {
        id: source.id || source.name || "animation",
        duration,
        tracks: sampledTracks
      }, source.retargetOptions || {});
      if (!retargeted.ok) {
        warnings.push((source.name || source.id || "Retargeted clip") + ": no source bones could be mapped to the imported character hierarchy.");
        continue;
      }
      const tracks = [];
      for (const track of retargeted.clip.tracks) {
        const node = imported.nodes.get(track.boneId);
        if (!node || !Array.isArray(track.keys) || !track.keys.length) continue;
        const values = track.keys.flatMap(key => {
          const value = key.value;
          if (track.property === "rotation") return [value.x, value.y, value.z, value.w];
          return [value.x, value.y, value.z];
        });
        const trackName = node.uuid + (track.property === "rotation" ? ".quaternion" : track.property === "translation" ? ".position" : ".scale");
        if (track.property === "rotation") tracks.push(new THREE.QuaternionKeyframeTrack(trackName, track.keys.map(key => key.time), values));
        else tracks.push(new THREE.VectorKeyframeTrack(trackName, track.keys.map(key => key.time), values));
      }
      if (tracks.length) clips.push(new THREE.AnimationClip(clean(source.name || source.id || "Retargeted Animation", 120), duration, tracks));
      else warnings.push((source.name || source.id || "Retargeted clip") + ": mapped bones did not produce imported animation tracks.");
    }
  }
  return clips;
}
function createNormalizationMatrix(root) {
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  if (bounds.isEmpty()) return new THREE.Matrix4();
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = 2 / Math.max(size.x, size.y, size.z, 0.0001);
  return new THREE.Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z));
}

function makeAssetURLMap(assets) {
  const urls = new Map();
  for (const item of assets) {
    const file = item?.file;
    if (!file || typeof file.name !== "string" || typeof URL?.createObjectURL !== "function") continue;
    if (!urls.has(file.name)) urls.set(file.name, URL.createObjectURL(file));
  }
  return urls;
}

async function parseAssetRoot(item, manager) {
  const file = item?.file;
  if (!file || typeof file.arrayBuffer !== "function") throw new Error("The original uploaded file is unavailable.");
  if (Number(file.size || 0) > MAX_ASSET_BYTES) throw new Error("The model exceeds the 256 MB importer limit.");
  const extension = extensionOf(file.name || item.filename);
  const buffer = await file.arrayBuffer();
  if (extension === "glb" || extension === "gltf") {
    const loader = new GLTFLoader(manager);
    const gltf = await new Promise((resolve, reject) => loader.parse(buffer, "", resolve, reject));
    return { root: gltf.scene, animations: gltf.animations || [], format: extension };
  }
  if (extension === "obj") {
    const loader = new OBJLoader(manager);
    const text = typeof file.text === "function" ? await file.text() : new TextDecoder().decode(buffer);
    return { root: loader.parse(text), animations: [], format: extension };
  }
  if (extension === "fbx") {
    const root = new FBXLoader(manager).parse(buffer, "");
    return { root, animations: root.animations || [], format: extension };
  }
  throw new Error("Standalone 3D exports currently support GLB, glTF, OBJ and FBX source files.");
}

/**
 * Fail-closed validation for the actual standalone renderer payload.
 * Import success alone is not enough: every mesh and baked animation frame
 * must be structurally renderable, and requested animated assets must animate.
 */
export function validateCompiledGame3DRuntimeAssets(bundle = {}, options = {}) {
  const assets = Array.isArray(bundle.assets) ? bundle.assets : [];
  const errors = [];
  const ids = new Set();
  const requiredIds = [...new Set((Array.isArray(options.requiredAssetIds) ? options.requiredAssetIds : []).map(String).filter(Boolean))];
  const animatedIds = new Set((Array.isArray(options.requireAnimatedAssetIds) ? options.requireAnimatedAssetIds : []).map(String));
  const encodedFloatBytes = value => {
    if (typeof value !== "string" || !value || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return null;
    return Math.floor(value.length * 3 / 4) - (value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0);
  };
  if (bundle.ready !== true) errors.push("RUNTIME_ASSET_COMPILATION_NOT_READY");
  if (Array.isArray(bundle.errors) && bundle.errors.length) errors.push("RUNTIME_ASSET_COMPILATION_HAS_ERRORS");
  if (!assets.length) errors.push("RUNTIME_ASSET_BUNDLE_EMPTY");
  for (const asset of assets) {
    const id = String(asset?.id || "").trim();
    if (!id) { errors.push("RUNTIME_ASSET_ID_MISSING"); continue; }
    if (ids.has(id)) errors.push("RUNTIME_ASSET_ID_DUPLICATE:" + id);
    ids.add(id);
    const meshes = Array.isArray(asset.meshes) ? asset.meshes : [];
    if (!meshes.length) errors.push("RUNTIME_ASSET_HAS_NO_MESHES:" + id);
    for (let index = 0; index < meshes.length; index++) {
      const mesh = meshes[index] || {};
      const vertexCount = Number(mesh.vertexCount);
      const expectedBytes = vertexCount * 3 * Float32Array.BYTES_PER_ELEMENT;
      if (!Number.isInteger(vertexCount) || vertexCount < 3 || vertexCount % 3 !== 0) {
        errors.push("RUNTIME_MESH_VERTEX_COUNT_INVALID:" + id + ":" + index);
      }
      if (encodedFloatBytes(mesh.vertices) !== expectedBytes) errors.push("RUNTIME_MESH_VERTEX_BUFFER_INVALID:" + id + ":" + index);
      if (mesh.skinning != null) {
        const skin = mesh.skinning;
        const bones = Number(skin.boneCount);
        const boneBytes = bones * 16 * Float32Array.BYTES_PER_ELEMENT;
        if (skin.bones != null && (!Array.isArray(skin.bones) || skin.bones.length !== bones || skin.bones.some((bone, boneIndex) =>
          !bone || !Number.isInteger(Number(bone.parentIndex)) || Number(bone.parentIndex) < -1 || Number(bone.parentIndex) >= bones ||
          Number(bone.parentIndex) === boneIndex || !bone.bindPosition || !["x", "y", "z"].every(axis => Number.isFinite(Number(bone.bindPosition[axis]))) ||
          (bone.constraints != null && (!Array.isArray(bone.constraints) || bone.constraints.some(constraint =>
            !constraint || !["fixed", "rotation-limit", "translation-limit"].includes(constraint.type) ||
            !constraint.min || !constraint.max ||
            !["x", "y", "z"].every(axis => Number.isFinite(Number(constraint.min[axis])) && Number.isFinite(Number(constraint.max[axis])))
          )))
        ))) errors.push("RUNTIME_MESH_GPU_SKIN_BONE_HIERARCHY_INVALID:" + id + ":" + index);
        if (!Number.isInteger(bones) || bones < 1 || bones > GAME_3D_GPU_SKIN_BONE_LIMIT ||
          encodedFloatBytes(skin.vertices) !== expectedBytes ||
          encodedFloatBytes(skin.normals) !== expectedBytes ||
          encodedFloatBytes(skin.indices) !== vertexCount * 4 * Float32Array.BYTES_PER_ELEMENT ||
          encodedFloatBytes(skin.weights) !== vertexCount * 4 * Float32Array.BYTES_PER_ELEMENT ||
          encodedFloatBytes(skin.boneMatrices) !== boneBytes) {
          errors.push("RUNTIME_MESH_GPU_SKIN_DATA_INVALID:" + id + ":" + index);
        }
      }
      const uvBytes = encodedFloatBytes(mesh.uv);
      const textureFields = ["baseColorTexture", "roughnessTexture", "metalnessTexture"];
      const hasAnyPbrTexture = textureFields.some(field => Boolean(mesh[field]));
      if (hasAnyPbrTexture && uvBytes !== vertexCount * 2 * Float32Array.BYTES_PER_ELEMENT) errors.push("RUNTIME_MESH_TEXTURE_UV_BUFFER_INVALID:" + id + ":" + index);
      for (const field of textureFields) if (mesh[field] && (typeof mesh[field] !== "string" || !mesh[field].startsWith("data:image/png;base64,") || mesh[field].length > 8 * 1024 * 1024)) errors.push("RUNTIME_MESH_PBR_TEXTURE_INVALID:" + id + ":" + index + ":" + field);
      if (!hasAnyPbrTexture && mesh.uv != null && uvBytes !== vertexCount * 2 * Float32Array.BYTES_PER_ELEMENT) errors.push("RUNTIME_MESH_UV_BUFFER_INVALID:" + id + ":" + index);
      for (const clip of Array.isArray(mesh.animations) ? mesh.animations : []) {
        const frames = Array.isArray(clip.frames) ? clip.frames : [];
        if (!String(clip.name || "").trim() || !(Number(clip.fps) > 0) || frames.length < 2) {
          errors.push("RUNTIME_ANIMATION_METADATA_INVALID:" + id + ":" + index);
          continue;
        }
        for (let frame = 0; frame < frames.length; frame++) {
          if (encodedFloatBytes(frames[frame]) !== expectedBytes) errors.push("RUNTIME_ANIMATION_FRAME_INVALID:" + id + ":" + index + ":" + frame);
        }
        if (clip.boneFrames != null) {
          const boneCount = Number(mesh.skinning?.boneCount);
          const expectedBoneBytes = boneCount * 16 * Float32Array.BYTES_PER_ELEMENT;
          if (!mesh.skinning || !Array.isArray(clip.boneFrames) || clip.boneFrames.length !== frames.length ||
            clip.boneFrames.some(frame => encodedFloatBytes(frame) !== expectedBoneBytes)) {
            errors.push("RUNTIME_ANIMATION_BONE_FRAME_INVALID:" + id + ":" + index);
          }
        }
        if (clip.normalFrames != null) {
          if (!Array.isArray(clip.normalFrames) || clip.normalFrames.length !== frames.length) {
            errors.push("RUNTIME_ANIMATION_NORMAL_FRAME_COUNT_INVALID:" + id + ":" + index);
          } else {
            for (let frame = 0; frame < clip.normalFrames.length; frame++) {
              if (encodedFloatBytes(clip.normalFrames[frame]) !== expectedBytes) errors.push("RUNTIME_ANIMATION_NORMAL_FRAME_INVALID:" + id + ":" + index + ":" + frame);
            }
          }
        }
      }
    }
    if (animatedIds.has(id) && !meshes.some(mesh => Array.isArray(mesh.animations) && mesh.animations.some(clip => Array.isArray(clip.frames) && clip.frames.length >= 2))) {
      errors.push("RUNTIME_ANIMATION_REQUIRED_BUT_MISSING:" + id);
    }
  }
  for (const id of requiredIds) if (!ids.has(id)) errors.push("RUNTIME_REQUIRED_ASSET_MISSING:" + id);
  const estimatedBytes = Number(bundle.estimatedBytes) || 0;
  const maxBundleBytes = Math.max(1024 * 1024, Number(options.maxBundleBytes) || GAME_3D_RUNTIME_BUNDLE_LIMIT_BYTES);
  if (estimatedBytes > maxBundleBytes) errors.push("RUNTIME_ASSET_BUNDLE_LIMIT_EXCEEDED");
  return { valid: errors.length === 0, assetCount: assets.length, requiredAssetIds: requiredIds, animatedAssetIds: [...animatedIds], estimatedBytes, errors: [...new Set(errors)] };
}

/**
 * Converts creator-imported 3D assets into a compact, self-contained mesh bundle.
 * Geometry is transformed to a normalized local space and skeletal/morph
 * animation is baked into vertex frames so the exported HTML game has no CDN,
 * remote asset or runtime importer dependency.
 */
export async function compileGame3DRuntimeAssets(assets = [], options = {}) {
  const source = Array.isArray(assets) ? assets : [];
  const bundleLimit = Math.max(1024 * 1024, Math.min(GAME_3D_RUNTIME_BUNDLE_LIMIT_BYTES, Number(options.maxBundleBytes) || GAME_3D_RUNTIME_BUNDLE_LIMIT_BYTES));
  const urls = makeAssetURLMap(source);
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(url => {
    if (/^(data:|blob:|https?:)/i.test(url)) return url;
    const name = decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() || "");
    return urls.get(name) || url;
  });
  const output = [];
  const errors = [];
  const warnings = [];
  let estimatedBytes = 0;

  try {
    for (const item of source) {
      const file = item?.file;
      if (!file) continue;
      const filename = clean(item.filename || file.name || "model", 240);
      const id = clean(item.id || filename, 120);
      try {
        const parsed = await parseAssetRoot(item, manager);
        const root = parsed.root;
        if (!root) throw new Error("The importer returned no scene.");
        root.updateMatrixWorld(true);
        const meshes = [];
        root.traverse(object => {
          if (object?.isMesh && object.geometry?.getAttribute?.("position")) meshes.push(object);
        });
        for (let meshIndex = 0; meshIndex < meshes.length; meshIndex++) applyGame3DRigWeightsToMesh(meshes[meshIndex], id, options.rigs || [], warnings, meshIndex);
        if (!meshes.length) throw new Error("No renderable triangle meshes were found.");
        if (meshes.length > MAX_MESHES_PER_ASSET) throw new Error("The model contains too many separate meshes for a standalone browser build.");
        const vertexTotal = meshes.reduce((sum, mesh) => sum + meshVertexCount(mesh), 0);
        if (vertexTotal > MAX_VERTICES_PER_ASSET) throw new Error("The model exceeds the 100,000-vertex standalone export budget. Reduce its polygon count and re-import.");
        const normalization = createNormalizationMatrix(root);
        const records = await Promise.all(meshes.map(async (mesh, index) => {
          const vertices = extractMeshVertices(mesh, normalization);
          if (!vertices) return null;
          const vertexCount = vertices.length / 3;
          const materialData = await compileMeshMaterial(mesh, vertexCount);
          return {
            name: clean(mesh.name || "Mesh " + (index + 1), 120),
            vertexCount,
            color: materialColor(mesh),
            surface: materialSurface(mesh),
            vertices: encodeFloat32(vertices),
            uv: materialData.uv,
            baseColorTexture: materialData.baseColorTexture,
            roughnessTexture: materialData.roughnessTexture,
            metalnessTexture: materialData.metalnessTexture,
            skinning: extractGpuSkinningData(mesh, normalization, options.rigs || [], id, index),
            animations: []
          };
        }));
        if (records.some(record => !record)) throw new Error("One or more model meshes do not contain triangle geometry.");
        const totalVertices = records.reduce((sum, mesh) => sum + mesh.vertexCount, 0);
        let remainingAnimationSamples = MAX_ANIMATION_VERTEX_SAMPLES;
        const retargetedClips = createRetargetedAnimationClips(root, id, options.rigs || [], warnings);
        const clips = [...(parsed.animations || []), ...retargetedClips].slice(0, MAX_ANIMATION_CLIPS);
        for (let clipIndex = 0; clipIndex < clips.length; clipIndex++) {
          const clip = clips[clipIndex];
          if (!clip || !Number.isFinite(Number(clip.duration)) || clip.duration <= 0) continue;
          const availableFrames = Math.min(MAX_ANIMATION_FRAMES, Math.floor(remainingAnimationSamples / Math.max(1, totalVertices)));
          if (availableFrames < 2) {
            warnings.push(filename + ": animation baking stopped at the safe vertex-frame budget.");
            break;
          }
          const duration = Math.min(MAX_ANIMATION_SECONDS, Number(clip.duration), (availableFrames - 1) / MAX_ANIMATION_FPS);
          const frameCount = Math.max(2, Math.min(availableFrames, Math.ceil(duration * MAX_ANIMATION_FPS) + 1));
          const fps = (frameCount - 1) / duration;
          const framesByMesh = records.map(() => []);
          const boneFramesByMesh = records.map(() => []);
          root.updateMatrixWorld(true);
          const animatable = [];
          root.traverse(object => {
            if (object?.position && object?.quaternion && object?.scale) animatable.push({
              object,
              position: object.position.clone(),
              quaternion: object.quaternion.clone(),
              scale: object.scale.clone(),
              morph: Array.isArray(object.morphTargetInfluences) ? [...object.morphTargetInfluences] : null
            });
          });
          const samplers = (clip.tracks || []).map(track => ({ track, interpolant: track.createInterpolant?.() })).filter(item => item.interpolant);
          for (let frameIndex = 0; frameIndex < frameCount; frameIndex++) {
            const sampleTime = Math.min(duration, frameIndex / fps);
            for (const base of animatable) {
              base.object.position.copy(base.position);
              base.object.quaternion.copy(base.quaternion);
              base.object.scale.copy(base.scale);
              if (base.morph && base.object.morphTargetInfluences) base.object.morphTargetInfluences.splice(0, base.object.morphTargetInfluences.length, ...base.morph);
            }
            for (const sampler of samplers) {
              const name = String(sampler.track.name || "");
              const split = name.lastIndexOf(".");
              if (split < 0) continue;
              const objectName = name.slice(0, split);
              const property = name.slice(split + 1);
              const object = root.getObjectByName(objectName) || root.getObjectByProperty?.("uuid", objectName) || (!objectName ? root : null);
              if (!object) continue;
              const value = sampler.interpolant.evaluate(sampleTime);
              if (property === "position") object.position.fromArray(value);
              else if (property === "quaternion") object.quaternion.fromArray(value).normalize();
              else if (property === "scale") object.scale.fromArray(value);
              else {
                const morph = property.match(/^morphTargetInfluences\[(\d+)\]$/);
                if (morph && object.morphTargetInfluences) object.morphTargetInfluences[Number(morph[1])] = Number(value[0]);
              }
            }
            root.updateMatrixWorld(true);
            for (const mesh of meshes) if (mesh.isSkinnedMesh) mesh.skeleton?.update?.();
            for (let meshIndex = 0; meshIndex < meshes.length; meshIndex++) {
              const vertices = extractMeshVertices(meshes[meshIndex], normalization);
              if (vertices && framesByMesh[meshIndex]) {
                framesByMesh[meshIndex].push({
                  vertices: encodeFloat32(vertices),
                  normals: encodeFloat32(buildGame3DFlatNormals(vertices))
                });
                if (records[meshIndex].skinning) {
                  const palette = extractGpuBonePalette(meshes[meshIndex], normalization);
                  if (palette) boneFramesByMesh[meshIndex].push(palette);
                }
              }
            }
          }
          for (let meshIndex = 0; meshIndex < records.length; meshIndex++) {
            if (framesByMesh[meshIndex].length > 1) records[meshIndex].animations.push({
              name: clean(clip.name || "Animation " + (clipIndex + 1), 120),
              duration,
              fps,
              frames: framesByMesh[meshIndex].map(frame => frame.vertices),
              normalFrames: framesByMesh[meshIndex].map(frame => frame.normals),
              ...(records[meshIndex].skinning && boneFramesByMesh[meshIndex].length === framesByMesh[meshIndex].length
                ? { boneFrames: boneFramesByMesh[meshIndex] }
                : {})
            });
          }
          remainingAnimationSamples -= frameCount * totalVertices;
        }
        const asset = {
          id,
          filename,
          format: parsed.format,
          vertexCount: totalVertices,
          meshCount: records.length,
          animated: records.some(mesh => mesh.animations.length > 0),
          meshes: records
        };
        const serializedSize = records.reduce((sum, mesh) => sum + mesh.vertices.length + (mesh.uv?.length || 0) + (mesh.baseColorTexture?.length || 0) + (mesh.roughnessTexture?.length || 0) + (mesh.metalnessTexture?.length || 0) + (mesh.skinning ? mesh.skinning.vertices.length + mesh.skinning.normals.length + mesh.skinning.indices.length + mesh.skinning.weights.length + mesh.skinning.boneMatrices.length : 0) + mesh.animations.reduce((n, animation) => n + animation.frames.reduce((m, frame) => m + frame.length, 0) + (animation.normalFrames || []).reduce((m, frame) => m + frame.length, 0) + (animation.boneFrames || []).reduce((m, frame) => m + frame.length, 0), 0), 0);
        estimatedBytes += Math.ceil(serializedSize * 0.75);
        if (estimatedBytes > bundleLimit) throw new Error("The combined standalone model bundle exceeds " + Math.round(bundleLimit / (1024 * 1024)) + " MB. Reduce model detail or export fewer models.");
        output.push(asset);
      } catch (error) {
        errors.push({ id, filename, reason: String(error?.message || error || "Model compilation failed.").slice(0, 400) });
      }
    }
  } finally {
    for (const url of urls.values()) URL.revokeObjectURL(url);
  }

  const bundle = {
    version: 1,
    assets: output,
    assetCount: output.length,
    errors,
    warnings,
    estimatedBytes,
    ready: output.length > 0 && errors.length === 0
  };
  bundle.validation = validateCompiledGame3DRuntimeAssets(bundle, options);
  bundle.ready = bundle.ready && bundle.validation.valid;
  return bundle;
}
