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
  // Connected ticket hall: floor, enclosing walls, ticket barriers and machines.
  box(root, "Ticket hall floor", [11, .32, 7], tile, [-20.5, -.12, 7.4]);
  box(root, "Ticket hall rear wall", [11, 4.8, .3], concrete, [-20.5, 2.25, 10.8]);
  box(root, "Ticket hall left wall", [.3, 4.8, 7], concrete, [-26, 2.25, 7.4]);
  box(root, "Ticket hall right wall", [.3, 4.8, 7], concrete, [-15, 2.25, 7.4]);
  box(root, "Ticket hall ceiling", [11, .3, 7], darkConcrete, [-20.5, 4.65, 7.4]);
  for (let i = 0; i < 4; i++) {
    const x = -24 + i * 2.1;
    box(root, "Ticket turnstile body " + i, [.72, 1.05, .42], steel, [x, .55, 5.2]);
    box(root, "Ticket turnstile glass " + i, [.62, .72, .035], glass, [x, 1.35, 5.2]);
    box(root, "Ticket reader " + i, [.18, .08, .22], yellow, [x, 1.1, 5.2]);
  }
  for (let i = 0; i < 2; i++) {
    const x = -24 + i * 6;
    box(root, "Ticket vending machine " + i, [.85, 1.8, .48], steel, [x, .9, 9.65]);
    box(root, "Ticket machine display " + i, [.58, .55, .035], glass, [x, 1.18, 9.39]);
  }
  // Lift shaft and lift car connect the ticket hall to the platform level.
  box(root, "Elevator shaft left", [.18, 5.1, 3.2], steel, [-14.3, 2.45, 7.2]);
  box(root, "Elevator shaft right", [.18, 5.1, 3.2], steel, [-10.9, 2.45, 7.2]);
  box(root, "Elevator shaft rear", [3.5, 5.1, .18], steel, [-12.6, 2.45, 8.8]);
  box(root, "Elevator car floor", [2.9, .18, 2.6], rust, [-12.6, .18, 6.9]);
  box(root, "Elevator car rear panel", [2.9, 3.4, .12], steel, [-12.6, 1.9, 8.1]);
  box(root, "Elevator doors", [1.35, 2.65, .08], glass, [-12.6, 1.55, 5.62]);
  // Maintenance tunnel extends beyond the platform with rails, walkway and cable runs.
  box(root, "East tunnel floor", [22, .28, 7.5], darkConcrete, [24.5, -.24, -2.1]);
  box(root, "East tunnel ceiling", [22, .3, 7.5], darkConcrete, [24.5, 4.8, -2.1]);
  box(root, "East tunnel left wall", [22, 4.9, .28], concrete, [24.5, 2.2, -5.82]);
  box(root, "East tunnel right wall", [22, 4.9, .28], concrete, [24.5, 2.2, 1.62]);
  box(root, "Maintenance walkway", [22, .22, 1.25], tile, [24.5, .08, 1.05]);
  for (const z of [-2.85, -1.35]) box(root, "East tunnel rail", [22, .12, .12], railSteel, [24.5, .12, z]);
  for (let i = 0; i < 30; i++) {
    const x = 14 + i * .72;
    box(root, "East tunnel sleeper " + i, [.16, .1, 2.5], rust, [x, -.01, -2.1]);
    if (i % 5 === 0) {
      box(root, "Tunnel emergency lamp " + i, [.34, .12, .22], red, [x, 3.65, 1.36]);
      box(root, "Tunnel cable tray " + i, [2.1, .12, .18], steel, [x, 4.3, -5.35]);
    }
  }
  // West service corridor and locked staff rooms create a second connected route.
  box(root, "West service corridor floor", [8, .25, 4], darkConcrete, [-31, -.2, -2.2]);
  box(root, "West service corridor ceiling", [8, .22, 4], darkConcrete, [-31, 3.4, -2.2]);
  box(root, "West service corridor wall", [8, 3.6, .2], concrete, [-31, 1.5, -4.2]);
  box(root, "Staff maintenance door", [1.2, 2.5, .14], rust, [-33.8, 1.25, -.35]);
  box(root, "Electrical cabinet", [.85, 1.7, .55], steel, [-28.2, .85, -3.35]);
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
  // Distinct horror dressing: damaged signage, hanging cable bundles, oil and water,
  // scattered debris, abandoned luggage and emergency warning details.
  const oil = new THREE.MeshStandardMaterial({ color: "#171b1b", roughness: .12, metalness: .3 });
  const stain = makeMaterial("#432c27", .9, .02);
  const paper = makeMaterial("#6c6251", .95, .02);
  const warning = makeMaterial("#8e241b", .65, .1);
  for (let i = 0; i < 14; i++) {
    const x = -12.2 + i * 1.82;
    cylinder(root, "Oil puddle " + i, .42 + (i % 3) * .12, .42 + (i % 3) * .12, .018, oil, [x, .018, (i % 2 ? 2.9 : -1.05)], 12);
    box(root, "Broken tile debris " + i, [.18 + (i % 3) * .08, .045, .12], rust, [x + .32, .045, (i % 2 ? 2.25 : -1.45)], [0, (i * 29) % 80, 0]);
  }
  for (let i = 0; i < 8; i++) {
    const x = -10 + i * 3.1;
    cylinder(root, "Hanging electrical cable " + i, .025, .018, 1.15 + (i % 3) * .3, grime, [x, 4.05, -3.15 + (i % 2) * .28], 7);
    box(root, "Cable junction box " + i, [.22, .18, .16], rust, [x, 4.68, -3.15 + (i % 2) * .28]);
  }
  for (let i = 0; i < 5; i++) {
    const x = -11 + i * 5.1;
    box(root, "Torn station poster backing " + i, [1.25, 1.45, .035], paper, [x, 2.45, -3.72], [0, 0, (i % 2 ? -.04 : .04)]);
    box(root, "Poster ripped dark section " + i, [.72, .48, .025], grime, [x - .12, 2.65, -3.68]);
    box(root, "Old emergency warning " + i, [.72, .42, .045], warning, [x + .72, 3.45, -3.7]);
  }
  box(root, "Abandoned suitcase body", [.82, .58, .42], rust, [6.8, .64, 2.85], [0, .2, -.08]);
  box(root, "Suitcase handle", [.38, .08, .08], steel, [6.8, .98, 2.85]);
  box(root, "Broken bench back", [2.05, .62, .12], rust, [3.6, 1.04, 3.38], [.12, 0, 0]);
  for (let i = 0; i < 6; i++) {
    const x = 15 + i * 3.15;
    box(root, "Tunnel warning chevron " + i, [.42, .52, .035], yellow, [x, 2.4, -5.64], [0, 0, i % 2 ? -.12 : .12]);
    if (i % 2 === 0) cylinder(root, "Tunnel leaking water stain " + i, .22, .22, .012, stain, [x + .7, .025, .95], 10);
  }
  box(root, "Emergency alarm housing", [.48, .42, .28], steel, [-4.5, 3.8, -3.52]);
  box(root, "Emergency alarm red lens", [.3, .22, .08], red, [-4.5, 3.82, -3.34]);
  box(root, "Broken ceiling panel", [2.2, .12, 1.15], rust, [8.2, 4.95, -.8], [.08, 0, .12]);
  root.userData.nyxAssetKind = "subway-environment";
  root.userData.nyxGenerated = true;
  root.userData.nyxMeshCount = root.children.filter(child => child.isMesh).length;
  return root;
}

/**
 * Separate train asset so the game runtime can animate arrivals and departures.
 */
export function createProceduralSubwayTrain() {
  const root = new THREE.Group();
  root.name = "NYX Subway Train - Animated Carriage";
  const train = makeMaterial("#454d4d", .48, .62);
  const steel = makeMaterial("#343a3c", .38, .78);
  const rubber = makeMaterial("#171a1b", .65, .08);
  const glass = new THREE.MeshStandardMaterial({ color: "#9aada9", emissive: "#344744", emissiveIntensity: .32, roughness: .2, metalness: .28 });
  box(root, "Abandoned train carriage body", [10.2, 2.65, 2.55], train, [0, 1.65, 0]);
  box(root, "Train roof", [10.4, .22, 2.65], steel, [0, 3.08, 0]);
  box(root, "Train undercarriage", [8.8, .42, 2.1], rubber, [0, .48, 0]);
  for (let i = 0; i < 6; i++) {
    const x = -4.3 + i * 1.72;
    box(root, "Train passenger window " + i, [1.05, .78, .045], glass, [x, 2.05, 1.305]);
  }
  for (const x of [-2.7, 2.7]) {
    box(root, "Train sliding door " + x, [.92, 2.05, .055], steel, [x, 1.65, 1.32]);
    box(root, "Train door glass " + x, [.55, 1.1, .04], glass, [x, 1.95, 1.36]);
  }
  for (const x of [-3.5, 3.5]) for (const z of [-1.05, 1.05]) {
    cylinder(root, "Train wheel", .38, .38, .18, rubber, [x, .48, z], 16);
  }
  box(root, "Train front headlamp", [.42, .22, .08], makeMaterial("#d6d0a1", .25), [5.12, 1.55, .72]);
  root.userData.nyxAssetKind = "subway-train";
  root.userData.nyxGenerated = true;
  root.userData.nyxMeshCount = root.children.filter(child => child.isMesh).length;
  return root;
}

/**
 * Generates a reusable themed 3D world foundation for any browser 3D genre.
 * Geometry is deterministic and exportable; this is a low-poly procedural
 * foundation, not photogrammetry or a claim of photorealistic production art.
 */
export function createProceduralGameWorldEnvironment({ theme = "forest", seed = "nyx-world", worldType = "level-based" } = {}) {
  const normalizedTheme = String(theme || "forest").toLowerCase();
  const palettes = {
    forest: { ground: "#465c3b", soil: "#554331", stone: "#77776b", trunk: "#5a4030", foliage: "#315a35", accent: "#b3a36b" },
    desert: { ground: "#b99a64", soil: "#8d6945", stone: "#a58b69", trunk: "#80613d", foliage: "#52734a", accent: "#d6bd83" },
    snow: { ground: "#c5d0d4", soil: "#687781", stone: "#87949b", trunk: "#554b46", foliage: "#405b58", accent: "#e6edf0" },
    urban: { ground: "#565b5e", soil: "#292e32", stone: "#777d80", trunk: "#4a4038", foliage: "#485a4a", accent: "#d4a45e" },
    fantasy: { ground: "#455344", soil: "#3e3931", stone: "#77766f", trunk: "#564538", foliage: "#365b46", accent: "#9c83bc" },
    horror: { ground: "#343633", soil: "#242522", stone: "#625f57", trunk: "#40352f", foliage: "#343c34", accent: "#963d32" },
    scifi: { ground: "#303a45", soil: "#1d2631", stone: "#697c8c", trunk: "#34414d", foliage: "#3f7377", accent: "#4eb4c1" }
  };
  const palette = palettes[normalizedTheme] || palettes.forest;
  let randomState = 2166136261;
  for (const char of String(seed)) { randomState ^= char.charCodeAt(0); randomState = Math.imul(randomState, 16777619); }
  const random = () => {
    randomState += 0x6D2B79F5;
    let value = randomState;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
  const root = new THREE.Group();
  root.name = "NYX " + normalizedTheme + " procedural world environment";
  const ground = makeMaterial(palette.ground, .96), soil = makeMaterial(palette.soil, .98);
  const stone = makeMaterial(palette.stone, .82), trunk = makeMaterial(palette.trunk, .9);
  const foliage = makeMaterial(palette.foliage, .88), accent = makeMaterial(palette.accent, .38, .22);
  const terrain = new THREE.PlaneGeometry(72, 72, 48, 48);
  terrain.rotateX(-Math.PI / 2);
  const positions = terrain.getAttribute("position");
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i);
    const broad = Math.sin(x * .105 + randomState * .000001) * 1.1 + Math.cos(z * .09) * .8;
    const detail = Math.sin((x + z) * .31) * .22 + Math.cos((x - z) * .23) * .16;
    positions.setY(i, normalizedTheme === "urban" ? broad * .12 : broad + detail);
  }
  positions.needsUpdate = true;
  terrain.computeVertexNormals();
  const terrainMesh = new THREE.Mesh(terrain, ground);
  terrainMesh.name = "World terrain";
  terrainMesh.receiveShadow = true;
  root.add(terrainMesh);
  box(root, "Main traversal route", [4.4, .12, 54], soil, [0, .05, 0]);
  box(root, "World landmark foundation", [5.2, .35, 5.2], stone, [0, .18, -18]);
  if (normalizedTheme === "urban") {
    for (let i = 0; i < 22; i++) {
      const side = i % 2 ? 1 : -1, z = -27 + i * 2.45, x = side * (7 + random() * 8);
      const width = 2.8 + random() * 3.2, height = 4 + random() * 15, depth = 2.8 + random() * 4;
      box(root, "City building " + i, [width, height, depth], i % 3 ? stone : soil, [x, height / 2, z]);
      for (let floor = 0; floor < Math.min(5, Math.floor(height / 3)); floor++) {
        box(root, "Building window " + i + "-" + floor, [.055, .42, .42], accent, [x - side * (width / 2 + .035), 1.5 + floor * 2.2, z]);
      }
    }
  } else if (normalizedTheme === "horror") {
    const rust = makeMaterial("#573b32", .88), warning = makeMaterial("#a33c2f", .35, .15);
    for (let i = 0; i < 24; i++) {
      const x = (random() - .5) * 60, z = (random() - .5) * 60;
      if (Math.abs(x) < 4 && Math.abs(z) < 28) continue;
      const height = 2.4 + random() * 4.2;
      cylinder(root, "Dead tree trunk " + i, .12, .24, height, trunk, [x, height / 2, z], 7);
      for (let branch = 0; branch < 3; branch++) {
        box(root, "Dead tree branch " + i + "-" + branch, [.09, .08, 1.1 + random() * .8], trunk, [x + (random() - .5), height * (.45 + random() * .35), z + (random() - .5)], [random() * .8, random() * 2, random() * .8]);
      }
    }
    for (let i = 0; i < 18; i++) {
      const x = (random() - .5) * 54, z = (random() - .5) * 54;
      if (Math.abs(x) < 5 && Math.abs(z) < 25) continue;
      if (i % 3 === 0) {
        box(root, "Ruined concrete wall " + i, [1.8 + random() * 2.5, 1.2 + random() * 2.4, .28], stone, [x, 1, z], [0, random() * .25, random() * .18]);
      } else if (i % 3 === 1) {
        box(root, "Weathered grave marker " + i, [.62, 1.15 + random() * .6, .18], stone, [x, .65, z]);
      } else {
        addMesh(root, "Rusty debris " + i, new THREE.DodecahedronGeometry(.35 + random() * .8, 0), rust, [x, .35, z]);
      }
    }
    for (let i = 0; i < 6; i++) {
      cylinder(root, "Emergency warning beacon " + i, .08, .08, .65, warning, [(i - 2.5) * 7, 2.2, -22 + (i % 2) * 9], 8);
    }
  } else if (normalizedTheme === "desert") {
    for (let i = 0; i < 42; i++) {
      const x = (random() - .5) * 60, z = (random() - .5) * 60;
      if (Math.abs(x) < 4 && Math.abs(z) < 28) continue;
      const radius = .3 + random() * 1.25;
      if (i % 4 === 0) {
        cylinder(root, "Desert cactus trunk " + i, radius * .28, radius * .34, 1.8 + random() * 1.6, foliage, [x, 1.0, z], 8);
        cylinder(root, "Desert cactus arm " + i, radius * .16, radius * .18, .8, foliage, [x + .35, 1.25, z], 8);
      } else {
        addMesh(root, "Desert boulder " + i, new THREE.DodecahedronGeometry(radius, 0), stone, [x, radius * .5, z]);
      }
    }
  } else if (normalizedTheme === "snow" || normalizedTheme === "forest" || normalizedTheme === "fantasy") {
    for (let i = 0; i < (normalizedTheme === "snow" ? 34 : 46); i++) {
      const x = (random() - .5) * 60, z = (random() - .5) * 60;
      if (Math.abs(x) < 4 && Math.abs(z) < 28) continue;
      const height = 2.8 + random() * 3.8, radius = .75 + random() * .85;
      cylinder(root, "Tree trunk " + i, .18, .28, height * .42, trunk, [x, height * .21, z], 8);
      if (normalizedTheme === "snow") {
        cylinder(root, "Pine crown " + i, .12, radius, height * .68, foliage, [x, height * .66, z], 7);
      } else {
        addMesh(root, "Tree canopy " + i, new THREE.IcosahedronGeometry(radius, 1), foliage, [x, height * .65, z]);
      }
    }
    if (normalizedTheme === "fantasy") {
      for (let i = 0; i < 8; i++) {
        const x = (random() - .5) * 42, z = -25 + random() * 50;
        addMesh(root, "Fantasy crystal " + i, new THREE.OctahedronGeometry(.35 + random() * .45, 0), accent, [x, .8, z]);
      }
    }
  } else {
    for (let i = 0; i < 28; i++) {
      const x = (random() - .5) * 58, z = (random() - .5) * 58;
      if (Math.abs(x) < 4 && Math.abs(z) < 28) continue;
      const height = 2 + random() * 7;
      box(root, "Sci-fi structure " + i, [.8 + random() * 1.8, height, .8 + random() * 1.8], i % 3 ? stone : accent, [x, height / 2, z]);
    }
  }
  root.userData.nyxAssetKind = "game-world-environment";
  root.userData.nyxGenerated = true;
  root.userData.nyxTheme = normalizedTheme;
  root.userData.nyxWorldType = String(worldType || "level-based");
  root.userData.nyxMeshCount = (() => { let count = 0; root.traverse(object => { if (object.isMesh) count++; }); return count; })();
  return root;
}

/**
 * Creates a human-proportioned, dressed character with an exported skeleton
 * and idle/walk/run clips. It is a procedural production asset, not a scan.
 */
export function createProceduralHumanCharacter({ role = "survivor" } = {}) {
  const root = new THREE.Group();
  const guard = role === "guard";
  const doll = role === "doll";
  const ambusher = role === "ambusher";
  const crawler = role === "crawler";
  root.name = doll ? "Subway Cursed Porcelain Doll - Rigged Character" : guard ? "Subway Night Guard - Rigged Human Character" : ambusher ? "Subway Tunnel Ambusher - Rigged Human Character" : crawler ? "Subway Track Crawler - Rigged Human Character" : "Subway Survivor - Rigged Human Character";
  const skin = makeMaterial(doll ? "#d8cbb8" : crawler ? "#aaa39a" : ambusher ? "#75675b" : guard ? "#9a684e" : "#ad795b");
  const coat = makeMaterial(doll ? "#71302d" : crawler ? "#242727" : ambusher ? "#343b32" : guard ? "#343b3a" : "#51443c");
  const shirt = makeMaterial(doll ? "#d5c7b0" : crawler ? "#514b46" : ambusher ? "#65634f" : guard ? "#b7b2a3" : "#6c7770");
  const trousers = makeMaterial(doll ? "#4a2527" : crawler ? "#292523" : "#292b2c"), boots = makeMaterial("#171a1b", .55, .2);
  const hair = makeMaterial(doll ? "#211916" : crawler ? "#171717" : guard ? "#24201d" : "#302720");
  const eye = makeMaterial(doll ? "#761d19" : crawler ? "#c2b18b" : ambusher ? "#8b281f" : "#171513", .25), fabric = makeMaterial(doll ? "#8b3630" : "#777066");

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
  } else if (doll) {
    addMesh(hips, "Porcelain doll dress", new THREE.ConeGeometry(.48, .82, 14), fabric, [0, -.22, 0]);
    addMesh(head, "Doll hair bow", new THREE.BoxGeometry(.34, .1, .12), coat, [0, .36, -.06]);
    addMesh(head, "Doll stitched mouth", new THREE.BoxGeometry(.11, .018, .018), hair, [0, .055, .2]);
    for (const side of [-1, 1]) addMesh(head, "Doll red glass eye", new THREE.SphereGeometry(.027, 8, 8), eye, [side * .078, .14, .19]);
  } else if (ambusher) {
    addMesh(spine, "Ambusher torn hood", new THREE.SphereGeometry(.28, 12, 10), coat, [0, .47, -.02]);
    addMesh(head, "Ambusher scarred cheek", new THREE.BoxGeometry(.12, .045, .025), fabric, [.12, .06, .2]);
    for (const side of [-1, 1]) addMesh(head, "Ambusher bloodshot eye", new THREE.SphereGeometry(.03, 8, 8), eye, [side * .078, .14, .19]);
    addMesh(spine, "Ambusher ripped strap", new THREE.BoxGeometry(.08, .8, .07), fabric, [-.2, -.02, .24], [0, 0, -.24]);
  } else if (crawler) {
    addMesh(head, "Crawler cracked mask", new THREE.SphereGeometry(.23, 12, 10), fabric, [0, .14, .025]);
    addMesh(head, "Crawler broken jaw", new THREE.BoxGeometry(.19, .07, .1), skin, [0, -.02, .16]);
    for (const side of [-1, 1]) addMesh(head, "Crawler pale eye", new THREE.SphereGeometry(.032, 8, 8), eye, [side * .078, .14, .2]);
    for (const side of [-1, 1]) addMesh(bones[side < 0 ? "LeftHand" : "RightHand"], "Crawler claw", new THREE.ConeGeometry(.045, .24, 7), boots, [0, -.12, .08], [Math.PI / 2, 0, 0]);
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
  const crawl = new THREE.AnimationClip("crawl", 1.1, [track("Spine", [0, -.18, -.34, -.18, 0], [0, .275, .55, .825, 1.1]), track("Head", [0, .12, .2, .12, 0], [0, .275, .55, .825, 1.1])]);
  root.userData.nyxAssetKind = "human-character";
  root.userData.nyxGenerated = true;
  root.userData.nyxRole = doll ? "doll" : guard ? "guard" : ambusher ? "ambusher" : crawler ? "crawler" : "survivor";
  root.userData.nyxRigStatus = "rigged";
  root.userData.nyxMeshCount = (() => { let count = 0; root.traverse(object => { if (object.isMesh) count++; }); return count; })();
  root.userData.animations = [idle, walk, run, ...(crawler ? [crawl] : [])];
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

export async function exportProceduralGame3DAsset({ kind = "subway-environment", role = "survivor", theme = "forest", seed = "nyx-world", worldType = "level-based" } = {}) {
  const scene = new THREE.Scene();
  scene.name = "NYX Procedural Asset Export";
  const asset = kind === "human-character"
    ? createProceduralHumanCharacter({ role })
    : kind === "subway-train"
      ? createProceduralSubwayTrain()
      : kind === "game-world-environment"
        ? createProceduralGameWorldEnvironment({ theme, seed, worldType })
        : createProceduralSubwayEnvironment();
  const runtimeAsset = mergeForStandaloneRuntime(asset);
  scene.add(runtimeAsset);
  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(scene, { binary: true, onlyVisible: true, trs: false, animations: asset.userData.animations || [] });
  if (!(result instanceof ArrayBuffer) || result.byteLength < 24) throw new Error("PROCEDURAL_GLTF_EXPORT_INVALID");
  const themeSlug = String(theme || "forest").toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 32) || "forest";
  return { bytes: result, filename: kind === "human-character" ? `nyx-${role}-human.glb` : kind === "subway-train" ? "nyx-subway-train.glb" : kind === "game-world-environment" ? `nyx-${themeSlug}-world-environment.glb` : "nyx-subway-station-environment.glb", kind, role, theme: themeSlug, worldScale: kind === "subway-environment" ? 14 : kind === "game-world-environment" ? 36 : 1, meshCount: runtimeAsset.userData.nyxMeshCount, sourceMeshCount: asset.userData.nyxMeshCount, rigStatus: asset.userData.nyxRigStatus || "not-applicable", animationClipCount: (asset.userData.animations || []).length };
}
