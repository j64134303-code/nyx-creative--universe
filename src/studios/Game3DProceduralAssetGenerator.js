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
  root.name = guard ? "Subway Night Guard - Human Character" : "Subway Survivor - Human Character";
  const skin = makeMaterial(guard ? "#9a684e" : "#ad795b");
  const coat = makeMaterial(guard ? "#343b3a" : "#51443c");
  const shirt = makeMaterial(guard ? "#b7b2a3" : "#6c7770");
  const trousers = makeMaterial("#292b2c"), boots = makeMaterial("#171a1b", .55, .2);
  const hair = makeMaterial(guard ? "#24201d" : "#302720");
  const eye = makeMaterial("#171513", .25);
  const fabric = makeMaterial("#777066");
  // Torso and pelvis have tapered human proportions rather than a single box.
  addMesh(root, "Pelvis", new THREE.CapsuleGeometry(.24, .22, 5, 10), trousers, [0, 1.0, 0]);
  addMesh(root, "Jacket torso", new THREE.CapsuleGeometry(.34, .62, 7, 14), coat, [0, 1.68, 0]);
  addMesh(root, "Shirt collar", new THREE.TorusGeometry(.18, .045, 8, 18), shirt, [0, 2.03, 0]);
  addMesh(root, "Neck", new THREE.CylinderGeometry(.09, .11, .2, 12), skin, [0, 2.13, 0]);
  addMesh(root, "Human head", new THREE.SphereGeometry(.205, 20, 16), skin, [0, 2.42, 0]);
  addMesh(root, "Hair", new THREE.SphereGeometry(.213, 18, 12, 0, Math.PI * 2, 0, Math.PI * .58), hair, [0, 2.47, -.015]);
  for (const side of [-1, 1]) {
    addMesh(root, "Ear", new THREE.SphereGeometry(.045, 10, 8), skin, [side * .205, 2.42, 0]);
    addMesh(root, "Eye", new THREE.SphereGeometry(.022, 8, 8), eye, [side * .078, 2.44, .188]);
    addMesh(root, "Shoulder", new THREE.SphereGeometry(.17, 12, 10), coat, [side * .34, 1.91, 0]);
    addMesh(root, "Upper arm", new THREE.CapsuleGeometry(.105, .37, 5, 9), coat, [side * .42, 1.55, 0]);
    addMesh(root, "Forearm", new THREE.CapsuleGeometry(.082, .32, 5, 9), shirt, [side * .46, 1.19, .015]);
    addMesh(root, "Hand", new THREE.SphereGeometry(.085, 10, 8), skin, [side * .46, .96, .025]);
    addMesh(root, "Thigh", new THREE.CapsuleGeometry(.14, .43, 5, 10), trousers, [side * .14, .68, 0]);
    addMesh(root, "Shin", new THREE.CapsuleGeometry(.105, .39, 5, 10), trousers, [side * .14, .27, .015]);
    addMesh(root, "Boot", new THREE.CapsuleGeometry(.12, .17, 4, 8), boots, [side * .14, .08, .075]);
  }
  if (guard) {
    addMesh(root, "Guard cap", new THREE.CylinderGeometry(.22, .22, .07, 16), coat, [0, 2.64, 0]);
    addMesh(root, "Guard badge", new THREE.CylinderGeometry(.045, .045, .018, 12), yellowMaterial(), [0, 1.78, .34]);
  } else {
    addMesh(root, "Shoulder bag", new THREE.BoxGeometry(.28, .34, .16), fabric, [-.3, 1.45, -.18], [0, 0, -.12]);
  }
  root.userData.nyxAssetKind = "human-character";
  root.userData.nyxGenerated = true;
  root.userData.nyxRole = guard ? "guard" : "survivor";
  root.userData.nyxRigStatus = "unrigged";
  root.userData.nyxMeshCount = root.children.filter(child => child.isMesh).length;
  return root;
}

function yellowMaterial() { return makeMaterial("#c4a45b", .4, .25); }

function mergeForStandaloneRuntime(source) {
  source.updateMatrixWorld(true);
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
  const result = await exporter.parseAsync(scene, { binary: true, onlyVisible: true, trs: false });
  if (!(result instanceof ArrayBuffer) || result.byteLength < 24) throw new Error("PROCEDURAL_GLTF_EXPORT_INVALID");
  return { bytes: result, filename: kind === "human-character" ? `nyx-${role}-human.glb` : "nyx-subway-station-environment.glb", kind, role, meshCount: runtimeAsset.userData.nyxMeshCount, sourceMeshCount: asset.userData.nyxMeshCount, rigStatus: asset.userData.nyxRigStatus || "not-applicable" };
}
