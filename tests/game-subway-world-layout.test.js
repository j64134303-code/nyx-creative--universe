import test from "node:test";
import assert from "node:assert/strict";
import { createSubwayEscapeWorldBlueprint, createGameSceneBlueprint, validateGameSceneBlueprint } from "../src/studios/GameSceneBuilder.js";
import { readFile } from "node:fs/promises";

test("Subway Escape world blueprint builds connected explorable station zones and route links", () => {
  const scene=createSubwayEscapeWorldBlueprint();
  assert.equal(scene.biome,"subway");
  assert.equal(scene.worldLayout.id,"subway-escape-night-shift");
  const ids=scene.worldLayout.zones.map(zone=>zone.id);
  for(const zone of ["street-entrance","ticket-hall","turnstiles","north-platform","rail-tunnel","service-corridor","lift-shaft","emergency-exit"])assert.ok(ids.includes(zone),zone+" must exist in the explorable station");
  assert.ok(scene.worldLayout.connections.length>=7,"zones must be connected by explicit traversal links");
  assert.deepEqual(scene.worldLayout.playerSpawn,{x:0,z:5});
  assert.deepEqual(scene.worldLayout.interactables,{key:{x:-13.5,z:-25},baton:{x:-14,z:-30},exit:{x:22,z:-55}});
  assert.ok(scene.objects.some(object=>object.name==="Flickering fluorescent lamp"));
  assert.ok(scene.objects.some(object=>object.name==="Broken ticket turnstiles"));
  assert.ok(scene.objects.some(object=>object.name==="Deep rail tunnel"));
  assert.ok(scene.objects.some(object=>object.name==="Service elevator shaft"));
  assert.ok(validateGameSceneBlueprint(scene).valid);
});

test("Subway world layout survives scene normalization and all hostile encounters are authored", async () => {
  const scene=createSubwayEscapeWorldBlueprint();
  const normalized=createGameSceneBlueprint(scene);
  assert.deepEqual(normalized.worldLayout,scene.worldLayout);
  const workspace=await readFile(new URL("../src/studios/GameProductionWorkspace.jsx",import.meta.url),"utf8");
  const engine=await readFile(new URL("../src/studios/Game3DEngine.js",import.meta.url),"utf8");
  assert.match(workspace,/Second doll apparition/);
  assert.match(workspace,/Staff corridor ambusher/);
  assert.match(workspace,/Under-train crawler/);
  assert.match(engine,/dollSceneObjects\.map/);
  assert.match(engine,/subwayZones\.find/);
  assert.match(engine,/subwayThreats=\[\.\.\.ambusherSceneObjects/);
  assert.match(engine,/currentSubwayZone/);
  assert.match(engine,/if\(x<-36\|\|x>36\|\|z<-64\|\|z>24\)return true;/,"the playable bounds must include the authored rail tunnel and emergency exit, not stop before the key and baton");
  for (const [name,point] of Object.entries(scene.worldLayout.interactables)) {
    assert.ok(point.x >= -36 && point.x <= 36 && point.z >= -64 && point.z <= 24, name + " must be inside the playable subway bounds");
  }
});
