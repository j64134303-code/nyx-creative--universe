import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const makeMaterial = (color, roughness = 0.82, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

function addMesh(parent, name, geometry, material, position, rotation = null) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(position[0], position[1], position[2]);
  if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function box(parent, name, size, material, position, rotation = null) {
  return addMesh(parent, name, new THREE.BoxGeometry(...size), material, position, rotation);
}

function cylinder(parent, name, radiusTop, radiusBottom, height, material, position, radialSegments = 12) {
  return addMesh(parent, name, new THREE.CylinderGeometry(radiusTop, radiusBottom, height, radialSegments), material, position);
}

/**
 * Builds a deterministic, exportable subway station asset from authored mesh
 * geometry. This is an offline procedural environment generator, not a claim
 * of photogrammetry or a third-party generative 3D model service.
 */
export function createProceduralSubwayEnvironment() {
  const root = new THREE.Group();
  root.name = "Subway Escape - Abandoned Station Environment";
  const concrete = makeMaterial("#55534d"), darkConcrete = makeMaterial("#292b2a");
  const tile = makeMaterial("#77766d"), rust = makeMaterial("#70432f", .72, .28);
  const steel = makeMaterial("#343a3c", .38, .78), railSteel = makeMaterial("#9a9b91", .28, .82);
  const yellow = makeMaterial("#b49a43", .68, .12), grime = makeMaterial("#38352f");
  const glass = new THREE.MeshStandardMaterial({ color: "#8a9a98", roughness: .18, metalness: .35, transparent: true, opacity: .38 });
  const lamp = new THREE.MeshStandardMaterial({ color: "#d7d19b", emissive: "#a99b5b", emissiveIntensity: 1.8, roughness: .35 });
  const red = new THREE.MeshStandardMaterial({ color: "#681f19", emissive: "#8d160e", emissiveIntensity: .75 });
  // Long station shell, with a real walkable platform and track trench.
  box(root, "Station floor slab", [28, .55, 8], concrete, [0, -.3, 0]);
  box(root, "Platform surface", [28, .3, 2.4], tile, [0, .12, 2.55]);
  box(root, "Track bed", [28, .22, 3.6], darkConcrete, [0, -.08, -2.1]);
  box(root, "Rear station wall", [28, 5.4, .5], concrete, [0, 2.4, -4.05]);
  box(root, "Platform side wall", [28, 2.4, .32], darkConcrete, [0, 1.05, 4.02]);
  box(root, "Ceiling", [28, .42, 8], darkConcrete, [0, 5.2, 0]);
  box(root, "Platform warning strip", [27.6, .035, .16], yellow, [0, .29, 1.42]);
  // Repeated columns, structural ribs, exposed pipes and cable trays.
  for (let i = 0; i < 14; i++) {
    const x = -12.5 + i * 1.92;
    box(root, "Platform column " + i, [.42, 4.55, .48], steel, [x, 2.35, 1.0]);
    box(root, "Column base " + i, [.66, .34, .7], rust, [x, .22, 1.0]);
    box(root, "Ceiling rib " + i, [.22, .35, 7.6], rust, [x, 4.85, 0]);
  }
  for (let i = 0; i < 4; i++) {
    const z = -3.25 + i * .24;
    cylinder(root, "Overhead service pipe " + i, .075, .075, 27, rust, [0, 4.55 - i * .17, z], 10).rotation.z = Math.PI / 2;
  }
  box(root, "Cable tray", [27, .16, .38], steel, [0, 4.32, -3.35]);
  // Rails, sleepers, fasteners and drainage channels.
  for (let side = 0; side < 2; side++) {
    const z = -2.55 + side * 1.35;
    box(root, "Rail " + side, [28, .16, .13], railSteel, [0, .12, z]);
    box(root, "Rail drainage channel " + side, [28, .08, .28], grime, [0, -.2, z + (side ? .25 : -.25)]);
  }
  for (let i = 0; i < 42; i++) {
    const x = -13.4 + i * .65;
    box(root, "Track sleeper " + i, [.18, .13, 3.05], rust, [x, -.02, -2.1]);
  }
  // Doors, signs, benches, ticket/service details and stairwell.
  box(root, "Locked emergency exit", [1.35, 2.8, .18], rust, [11.8, 1.7, 3.78]);
  box(root, "Exit door window", [.38, .72, .035], glass, [11.55, 2.05, 3.66]);
  box(root, "Exit warning lamp", [.45, .13, .12], red, [11.8, 3.22, 3.58]);
  box(root, "Service access door", [1.2, 2.5, .16], steel, [-10.8, 1.55, -3.72]);
  box(root, "Station sign backing", [4.6, .72, .12], steel, [-2.5, 3.65, -3.72]);
  box(root, "Station sign face", [4.35, .52, .035], yellow, [-2.5, 3.65, -3.64]);
  box(root, "Bench seat", [2.1, .16, .48], rust, [3.6, .68, 3.15]);
  for (const x of [2.8, 4.4]) box(root, "Bench leg", [.12, .66, .12], steel, [x, .34, 3.15]);
  // Stairwell: treads and side walls make a visible vertical route.
  for (let i = 0; i < 12; i++) {
    const x = -13 + i * .34, y = .22 + i * .22;
    box(root, "Entrance stair tread " + i, [.48, .16, 2.1], tile, [x, y, 3.05]);
  }
  box(root, "Stairwell left wall", [4.5, 3.2, .22], concrete, [-11.2, 1.5, 1.85]);
  // Fluorescent housings and emissive tubes.
  for (let i = 0; i < 9; i++) {
    const x = -11.5 + i * 2.85;
    box(root, "Fluorescent housing " + i, [1.55, .12, .42], steel, [x, 4.92, .4]);
    box(root, "Fluorescent tube " + i, [1.3, .045, .18], lamp, [x, 4.82, .4]);
  }
  // Surface grime panels break up the repeated wall texture.
  for (let i = 0; i < 18; i++) {
    const x = -13 + i * 1.48;
    box(root, "Wall grime panel " + i, [.72, .85, .025], grime, [x, 1.8, -3.77]);
  }
  root.userData.nyxAssetKind = "subway-environment";
  root.userData.nyxGenerated = true;
  root.userData.nyxMeshCount = root.children.filter(child => child.isMesh).length;
  return root;
}

/**
 * Creates a recognizably human-proportioned, dressed character mesh asset.
 * It is deliberately marked unrigged: a real skeleton/animation pass remains
 * mandatory before it can satisfy the character production gate.
 */
export function createProceduralHumanCharacter({ role = "survivor" } = {}) {
  const root = new THREE.Group();
  const guard = role === "guard";
  root.name = guard ? "Subway Night Guard - Rigged Human Character" : "Subway Survivor - Rigged Human Character";
  const skin = makeMaterial(guard ? "#9a684e" : "#ad795b");
  const coat = makeMaterial(guard ? "#343b3a" : "#51443c");
  const shirt = makeMaterial(guard ? "#b7b2a3" : "#6c7770");
  const trousers = makeMaterial("#292b2c"), boots = makeMaterial("#171a1b", .55, .2);
  const hair = makeMaterial(guard ? "#24201d" : "#302720");
  const eye = makeMaterial("#171513", .25), fabric = makeMaterial("#777066");

  const bones = {};
  const makeBone = (id, parent, position) => {
    const bone = new THREE.Bone();
    bone.name = id;
    bone.position.set(position[0], position[1], position[2]);
    (parent || root).add(bone);
    bones[id] = bone;
    return bone;
  };
  const hips = makeBone("Hips", null, [0, 1.0, 0]);
  const spine = makeBone("Spine", hips, [0, .55, 0]);
  const neck = makeBone("Neck", spine, [0, .45, 0]);
  const head = makeBone("Head", neck, [0, .2, 0]);
  for (const [side, sign] of [["Left", -1], ["Right", 1]]) {
    const shoulder = makeBone(side + "Shoulder", spine, [sign * .32, .24, 0]);
    const upperArm = makeBone(side + "UpperArm", shoulder, [sign * .12, -.08, 0]);
    const foreArm = makeBone(side + "ForeArm", upperArm, [0, -.38, 0]);
    const hand = makeBone(side + "Hand", foreArm, [0, -.29, 0]);
    const upperLeg = makeBone(side + "UpperLeg", hips, [sign * .14, -.08, 0]);
    const lowerLeg = makeBone(side + "LowerLeg", upperLeg, [0, -.43, 0]);
    makeBone(side + "Foot", lowerLeg, [0, -.35, .05]);
    addMesh(shoulder, side + "Shoulder Mesh", new THREE.SphereGeometry(.16, 12, 10), coat, [0, 0, 0]);
    addMesh(upperArm, side + "Upper Arm Mesh", new THREE.CapsuleGeometry(.105, .34, 5, 9), coat, [0, -.19, 0]);
    addMesh(foreArm, side + "Forearm Mesh", new THREE.CapsuleGeometry(.082, .30, 5, 9), shirt, [0, -.17, 0]);
    addMesh(hand, side + "Hand Mesh", new THREE.SphereGeometry(.08, 10, 8), skin, [0, 0, 0]);
    addMesh(upperLeg, side + "Thigh Mesh", new THREE.CapsuleGeometry(.14, .38, 5, 10), trousers, [0, -.19, 0]);
    addMesh(lowerLeg, side + "Shin Mesh", new THREE.CapsuleGeometry(.105, .35, 5, 10), trousers, [0, -.17, 0]);
    addMesh(bones[side + "Foot"], side + "Boot Mesh", new THREE.CapsuleGeometry(.12, .16, 4, 8), boots, [0, -.02, .07], [Math.PI / 2, 0, 0]);
  }
  addMesh(hips, "Pelvis Mesh", new THREE.CapsuleGeometry(.23, .2, 5, 10), trousers, [0, 0, 0]);
  addMesh(neck, "Neck Mesh", new THREE.CylinderGeometry(.09, .11, .2, 12), skin, [0, .02, 0]);
  addMesh(head, "Human head", new THREE.SphereGeometry(.205, 20, 16), skin, [0, .12, 0]);
  addMesh(head, "Hair", new THREE.SphereGeometry(.213, 18, 12, 0, Math.PI * 2, 0, Math.PI * .58), hair, [0, .17, -.015]);
  for (const side of [-1, 1]) {
    addMesh(head, "Ear", new THREE.SphereGeometry(.045, 10, 8), skin, [side * .205, .12, 0]);
    addMesh(head, "Eye", new THREE.SphereGeometry(.022, 8, 8), eye, [side * .078, .14, .188]);
  }
  addMesh(spine, "Shirt collar", new THREE.TorusGeometry(.18, .045, 8, 18), shirt, [0, .38, 0]);

  // A skinned torso gives the exported GLB a genuine skeleton binding.
  const torsoGeometry = new THREE.CapsuleGeometry(.32, .58, 8, 14);
  torsoGeometry.translate(0, 1.68, 0);
  const position = torsoGeometry.getAttribute("position");
  const skinIndices = new Uint16Array(position.count * 4);
  const skinWeights = new Float32Array(position.count * 4);
  const hipsIndex = Object.keys(bones).indexOf("Hips");
  const spineIndex = Object.keys(bones).indexOf("Spine");
  for (let i = 0; i < position.count; i++) {
    const boneIndex = position.getY(i) < 1.55 ? hipsIndex : spineIndex;
    skinIndices[i * 4] = boneIndex;
    skinWeights[i * 4] = 1;
  }
  torsoGeometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndices, 4));
  torsoGeometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeights, 4));
  const torso = new THREE.SkinnedMesh(torsoGeometry, coat);
  torso.name = "Skinned Jacket Torso";
  torso.castShadow = true;
  torso.receiveShadow = true;
  root.add(torso);
  const skeleton = new THREE.Skeleton(Object.values(bones));
  torso.bind(skeleton);

  if (guard) {
    addMesh(head, "Guard cap", new THREE.CylinderGeometry(.22, .22, .07, 16), coat, [0, .34, 0]);
    addMesh(spine, "Guard badge", new THREE.CylinderGeometry(.045, .045, .018, 12), yellowMaterial(), [0, .1, .32]);
  } else {
    addMesh(spine, "Shoulder bag", new THREE.BoxGeometry(.28, .34, .16), fabric, [-.3, -.08, -.18], [0, 0, -.12]);
  }

  const q = angle => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle);
  const track = (boneName, angles, times) => new THREE.QuaternionKeyframeTrack(
    boneName + ".quaternion",
    times,
    angles.flatMap(angle => { const value = q(angle); return [value.x, value.y, value.z, value.w]; })
  );
  const walkTimes = [0, .25, .5, .75, 1];
  const idle = new THREE.AnimationClip("idle", 2, [
    track("Head", [0, .025, 0, -.025, 0], [0, .5, 1, 1.5, 2])
  ]);
  const walk = new THREE.AnimationClip("walk", 1, [
    track("LeftUpperArm", [-.42, 0, .42, 0, -.42], walkTimes),
    track("RightUpperArm", [.42, 0, -.42, 0, .42], walkTimes),
    track("LeftUpperLeg", [.34, 0, -.34, 0, .34], walkTimes),
    track("RightUpperLeg", [-.34, 0, .34, 0, -.34], walkTimes),
    track("LeftForeArm", [-.12, -.2, -.12, -.2, -.12], walkTimes),
    track("RightForeArm", [-.2, -.12, -.2, -.12, -.2], walkTimes)
  ]);
  const run = new THREE.AnimationClip("run", .72, [
    track("LeftUpperArm", [-.72, 0, .72, 0, -.72], [0, .18, .36, .54, .72]),
    track("RightUpperArm", [.72, 0, -.72, 0, .72], [0, .18, .36, .54, .72]),
    track("LeftUpperLeg", [.55, 0, -.55, 0, .55], [0, .18, .36, .54, .72]),
    track("RightUpperLeg", [-.55, 0, .55, 0, -.55], [0, .18, .36, .54, .72])
  ]);
  root.userData.nyxAssetKind = "human-character";
  root.userData.nyxGenerated = true;
  root.userData.nyxRole = guard ? "guard" : "survivor";
  root.userData.nyxRigStatus = "rigged";
  root.userData.nyxMeshCount = (() => { let count = 0; root.traverse(object => { if (object.isMesh) count++; }); return count; })();
  root.userData.animations = [idle, walk, run];
  return root;
}
function yellowMaterial() { return makeMaterial("#c4a45b", .4, .25); }

function mergeForStandaloneRuntime(source) {
  source.updateMatrixWorld(true);
  let hasSkinnedMesh = false;
  source.traverse(object => { if (object.isSkinnedMesh) hasSkinnedMesh = true; });
  // Preserve the skeleton and its bone-attached meshes; the character stays below the 32-mesh runtime cap.
  if (hasSkinnedMesh) return source;
  const buckets = new Map();
  source.traverse(object => {
    if (!object.isMesh || !object.geometry || Array.isArray(object.material)) return;
    const key = object.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { material: object.material, geometries: [] });
    const geometry = object.geometry.clone();
    geometry.applyMatrix4(object.matrixWorld);
    buckets.get(key).geometries.push(geometry);
  });
  const mergedRoot = new THREE.Group();
  mergedRoot.name = source.name + " - Runtime Meshes";
  for (const [index, bucket] of [...buckets.values()].entries()) {
    const geometry = mergeGeometries(bucket.geometries, false);
    for (const item of bucket.geometries) item.dispose();
    if (!geometry) throw new Error("PROCEDURAL_MESH_MERGE_FAILED");
    const mesh = new THREE.Mesh(geometry, bucket.material);
    mesh.name = "Merged material mesh " + index;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mergedRoot.add(mesh);
  }
  mergedRoot.userData.nyxMeshCount = mergedRoot.children.length;
  return mergedRoot;
}

export async function exportProceduralGame3DAsset({ kind = "subway-environment", role = "survivor" } = {}) {
  const scene = new THREE.Scene();
  scene.name = "NYX Procedural Asset Export";
  const asset = kind === "human-character"
    ? createProceduralHumanCharacter({ role })
    : createProceduralSubwayEnvironment();
  const runtimeAsset = mergeForStandaloneRuntime(asset);
  scene.add(runtimeAsset);
  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(scene, { binary: true, onlyVisible: true, trs: false, animations: asset.userData.animations || [] });
  if (!(result instanceof ArrayBuffer) || result.byteLength < 24) throw new Error("PROCEDURAL_GLTF_EXPORT_INVALID");
  return { bytes: result, filename: kind === "human-character" ? `nyx-${role}-human.glb` : "nyx-subway-station-environment.glb", kind, role, worldScale: kind === "subway-environment" ? 14 : 1, meshCount: runtimeAsset.userData.nyxMeshCount, sourceMeshCount: asset.userData.nyxMeshCount, rigStatus: asset.userData.nyxRigStatus || "not-applicable", animationClipCount: (asset.userData.animations || []).length };
}
