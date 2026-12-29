import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { createProceduralSubwayEnvironment, createProceduralSubwayTrain, createProceduralHumanCharacter, createProceduralGameWorldEnvironment } from "../src/studios/Game3DProceduralAssetGenerator.js";
import { createGame3DHtml } from "../src/studios/Game3DEngine.js";

function collectNames(root) {
  const names = [];
  root.traverse(object => { if (object.name) names.push(object.name); });
  return names;
}

test("procedural subway production world contains connected station, ticket hall, lift, tunnels and service route", () => {
  const world = createProceduralSubwayEnvironment();
  const names = collectNames(world);
  for (const required of [
    "Platform surface",
    "Entrance stair tread 0",
    "Ticket hall floor",
    "Ticket turnstile body 0",
    "Elevator shaft left",
    "Elevator car floor",
    "East tunnel floor",
    "East tunnel rail",
    "Maintenance walkway",
    "West service corridor floor",
    "Staff maintenance door",
    "Hanging electrical cable 0",
    "Torn station poster backing 0",
    "Abandoned suitcase body",
    "Emergency alarm red lens",
    "Broken ceiling panel"
  ]) assert.ok(names.includes(required), "missing subway production feature: " + required);
  assert.ok(world.userData.nyxMeshCount >= 100, "the station should be a substantial authored environment, not a handful of placeholder blocks");
});

test("subway train is a separate detailed asset that can move independently through the tunnel", () => {
  const train = createProceduralSubwayTrain();
  const names = collectNames(train);
  assert.equal(train.userData.nyxAssetKind, "subway-train");
  for (const required of ["Abandoned train carriage body", "Train passenger window 0", "Train sliding door -2.7", "Train wheel", "Train front headlamp"]) {
    assert.ok(names.includes(required), "missing train feature: " + required);
  }
});

test("procedural horror doll is a rigged animated character asset with distinct visual details", () => {
  const doll = createProceduralHumanCharacter({ role: "doll" });
  const names = collectNames(doll);
  assert.equal(doll.userData.nyxRigStatus, "rigged");
  assert.equal(doll.userData.nyxRole, "doll");
  assert.ok(doll.userData.animations.some(clip => clip.name === "idle"));
  assert.ok(doll.userData.animations.some(clip => clip.name === "walk"));
  assert.ok(names.includes("Porcelain doll dress"));
  assert.ok(names.includes("Doll hair bow"));
  assert.ok(names.includes("Doll stitched mouth"));
  assert.ok(names.includes("Doll red glass eye"));
  assert.ok(names.includes("Human head"));
});

test("subway game runtime moves the doll as a stalking encounter and persists its location", () => {
  const html = createGame3DHtml({
    title: "Subway Escape: Night Shift",
    instructions: "Escape the abandoned subway station.",
    runtimeAssets: { version: 1, assets: [{ id: "nyx-doll-human.glb", meshes: [] }] },
    scene: { objects: [{ id: "doll", type: "model", name: "Cursed porcelain doll", assetId: "nyx-doll-human.glb", x: -8, y: 0, z: -8, scaleX: 1, scaleY: 1, scaleZ: 1, interactive: true }] }
  });
  assert.match(html, /dollSceneObjects=subwayMode\?C\.scene\.objects\.filter/);
  assert.match(html, /frame%540===0&&dollDistance>7/);
  assert.match(html, /doll:dollSceneObject\?\{x:dollSceneObject\.x,z:dollSceneObject\.z\}:null/);
  assert.match(html, /p\.subway\.doll&&dollSceneObject/);
  assert.match(html, /trainCycle=frame%2400/);
  assert.match(html, /trainSceneObject\.x=34-trainCycle\/600\*20/);
  assert.match(html, /train:trainSceneObject\?\{x:trainSceneObject\.x\}:null/);
  assert.match(html, /p\.subway\.train&&trainSceneObject/);
  const start = html.indexOf("<script>") + 8;
  const end = html.indexOf("</script>", start);
  assert.doesNotThrow(() => new Function(html.slice(start, end)), "stalking doll runtime script must parse");
});

test("3D engine fails closed on missing production models instead of drawing placeholder cubes", () => {
  const html = createGame3DHtml({
    title: "Subway Escape: Night Shift",
    scene: { objects: [{ id: "missing", type: "model", name: "Missing train", assetId: "train.glb", x: 0, y: 0, z: 0, scaleX: 1, scaleY: 1, scaleZ: 1 }] },
    runtimeAssets: { version: 1, assets: [] }
  });
  assert.match(html, /window\.__NYX_GAME_ASSET_READINESS=\{ready:missingRequiredModelAssets\.length===0/);
  assert.match(html, /human-player-model/);
  assert.match(html, /Required 3D model unavailable/);
  assert.doesNotMatch(html, /drawBox\(pv,o\.x,o\.y\+o\.scaleY\*\.5,o\.z,o\.scaleX,o\.scaleY,o\.scaleZ,\[\.9,\.18,\.48,1\]\)/);
});

test("NYX production workspace keeps the stalking doll in the world instead of collecting it as loot", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /name:"Cursed porcelain doll on platform"[^\n]*interactive:false/);
});

test("NYX creates two distinct rigged ambush enemies with attack-ready animations", () => {
  const ambusher = createProceduralHumanCharacter({ role: "ambusher" });
  const crawler = createProceduralHumanCharacter({ role: "crawler" });
  assert.equal(ambusher.userData.nyxRigStatus, "rigged");
  assert.equal(ambusher.userData.nyxRole, "ambusher");
  assert.equal(crawler.userData.nyxRigStatus, "rigged");
  assert.equal(crawler.userData.nyxRole, "crawler");
  assert.ok(ambusher.userData.nyxMeshCount > 15);
  assert.ok(crawler.userData.animations.some(clip => clip.name === "crawl"));
});

test("NYX subway brief produces two independent enemies rather than one scripted guard", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /kind:"human-character",role:"ambusher"/);
  assert.match(workspace, /kind:"human-character",role:"crawler"/);
  assert.match(workspace, /name:"Tunnel ambusher"/);
  assert.match(workspace, /name:"Track crawler"/);
});

test("3D subway runtime activates, attacks, fights and saves multiple ambush threats", () => {
  const html = createGame3DHtml({
    title: "Subway Escape: Night Shift",
    instructions: "A horror survival game in an abandoned subway.",
    runtimeAssets: { version: 1, assets: [] },
    scene: { objects: [
      { id: "guard", type: "model", name: "Human night guard", assetId: "guard.glb", x: 10, y: 0, z: 2, scaleX: 1, scaleY: 1, scaleZ: 1 },
      { id: "ambusher", type: "model", name: "Tunnel ambusher", assetId: "ambusher.glb", x: -27, y: 0, z: -15, scaleX: 1, scaleY: 1, scaleZ: 1 },
      { id: "crawler", type: "model", name: "Track crawler", assetId: "crawler.glb", x: 27, y: 0, z: -20, scaleX: 1, scaleY: 1, scaleZ: 1 }
    ] }
  });
  assert.match(html, /subwayThreats=\[\.\.\.ambusherSceneObjects\.map/);
  assert.match(html, /if\(!threat\.activated&&subwayKey\.collected\)\{threat\.activated=true;threat\.object\.visible=true;threat\.stunUntil=frame\+180;/, "ambush threats must stay hidden until the key is collected, then reveal with an initial reaction window");
  assert.match(html, /runtime\.damagePlayer\(threat\.kind==='crawler'\?14:12\)/);
  assert.match(html, /threats:subwayThreats\.map/);
  assert.match(html, /Array\.isArray\(p\.subway\.threats\)/);
  const start = html.indexOf("<script>") + 8;
  const end = html.indexOf("</script>", start);
  assert.doesNotThrow(() => new Function(html.slice(start, end)), "ambush runtime script must parse");
});

test("generic 3D world generator builds deterministic themed terrain and traversal landmarks", () => {
  for (const theme of ["forest", "desert", "snow", "urban", "fantasy", "horror", "scifi"]) {
    const first = createProceduralGameWorldEnvironment({ theme, seed: "same-world-seed", worldType: "level-based" });
    const second = createProceduralGameWorldEnvironment({ theme, seed: "same-world-seed", worldType: "level-based" });
    const names = collectNames(first);
    assert.equal(first.userData.nyxTheme, theme);
    assert.equal(first.userData.nyxWorldType, "level-based");
    assert.ok(names.includes("World terrain"));
    assert.ok(names.includes("Main traversal route"));
    assert.ok(names.includes("World landmark foundation"));
    assert.ok(first.userData.nyxMeshCount >= 25, theme + " world should contain authored environment geometry");
    assert.deepEqual(
      first.children.map(item => [item.name, item.position?.x, item.position?.y, item.position?.z]),
      second.children.map(item => [item.name, item.position?.x, item.position?.y, item.position?.z]),
      theme + " world generation must be deterministic for the same seed"
    );
  }
});

test("non-subway 3D creation routes through the themed world and character asset pack", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /async function createProceduralGame3DWorldAssetPack/);
  assert.match(workspace, /kind:"game-world-environment"/);
  assert.match(workspace, /else if\(is3D\)/);
  assert.match(workspace, /name:"Generated "\+pack\.theme\+" world"/);
  assert.match(workspace, /playerModelAssetId:survivor\.id/);
});

test("generic 3D horror and combat scenes run model-backed NPC pursuit, attacks, defeat and save restore", () => {
  const html = createGame3DHtml({
    title: "The Hollow Woods",
    instructions: "A 3D horror survival game. Explore, hide from the ambusher and survive the crawler.",
    genres: ["horror", "survival"],
    gameMode: "custom",
    genreSystems: { genres: ["horror", "survival"], requiredMechanics: ["stalking AI", "resource scarcity"], inputActions: ["hide", "attack"], combinedLoop: ["explore", "evade", "survive"] },
    coreMechanics: ["hide", "survive"],
    features: ["save progress", "multiple threats"],
    runtimeAssets: { version: 1, assets: [
      { id: "nyx-ambusher-human.glb", meshes: [{ vertices: [], animations: [] }] },
      { id: "nyx-crawler-human.glb", meshes: [{ vertices: [], animations: [] }] }
    ] },
    scene: { objects: [
      { id: "ambusher", type: "model", name: "Hidden ambusher", assetId: "nyx-ambusher-human.glb", x: -8, y: 0, z: -8, scaleX: 1, scaleY: 1, scaleZ: 1, animationClip: "idle", interactive: false },
      { id: "crawler", type: "model", name: "Track crawler", assetId: "nyx-crawler-human.glb", x: 8, y: 0, z: -12, scaleX: 1, scaleY: 1, scaleZ: 1, animationClip: "crawl", interactive: false }
    ] }
  });
  assert.match(html, /"genres":\["horror","survival"\]/);
  assert.match(html, /"requiredMechanics":\["stalking AI","resource scarcity"\]/);
  assert.match(html, /"coreMechanics":\["hide","survive"\]/);
  assert.match(html, /genericThreatSceneObjects=!subwayMode/);
  assert.match(html, /runtime\.spawnNpc\(\{id:threat\.id/);
  assert.match(html, /runtime\.attackNpc\(threat\.id,20\)/);
  assert.match(html, /runtime\.damagePlayer\(threat\.kind==='crawler'\?14:12\)/);
  assert.match(html, /threat\.object\.visible=false/);
  assert.match(html, /function ensureGenericGameAudio/);
  assert.match(html, /playGenericGameSfx\(threat\.kind==='doll'\?'stinger':'ambush'/);
  assert.match(html, /window\.addEventListener\('pointerdown'/);
  assert.match(html, /for\(const threat of genericThreats\)/);
  const start = html.indexOf("<script>") + 8;
  const end = html.indexOf("</script>", start);
  assert.doesNotThrow(() => new Function(html.slice(start, end)), "generic horror threat runtime must parse");
});
