import test from "node:test";
import assert from "node:assert/strict";
import {GAME_GENRES,GAME_RUNTIME_ARCHETYPES,classifyGameConcept,createGameProjectManifest,getGameGenre,getRuntimeArchetype} from "./GameStudioCapabilities.js";

test("genre registry covers broad established and experimental categories",()=>{
 assert.ok(GAME_GENRES.length>=40);
 for(const id of ["rpg","open-world","horror","racing","sports","strategy","simulation","puzzle","rhythm","visual-novel","multiplayer","experimental"])assert.ok(getGameGenre(id));
});
test("genre profiles clearly distinguish playable prototypes from planned runtimes",()=>{
 assert.equal(getRuntimeArchetype("platformer").status,"playable");
 assert.equal(getGameGenre("rpg").status,"planned");
 assert.equal(getRuntimeArchetype("3d-third-person").status,"planned");
});
test("concept classification detects mixed genres and source adaptations",()=>{
 const result=classifyGameConcept("Turn this horror movie scene into an open world survival RPG with music");
 assert.deepEqual(result.genres.sort(),["horror","open-world","rpg","survival"].sort());
 assert.deepEqual(result.sourceTypes,["film","music"]);
 assert.equal(result.needsHumanReview,true);
});
test("unknown ideas remain adaptable instead of being forced into a template",()=>{
 const result=classifyGameConcept("A game where gravity remembers the player's choices");
 assert.deepEqual(result.genres,["experimental"]);
 assert.equal(result.needsCustomMechanics,true);
});
test("manifest preserves multiple genres, target platforms and honest capability states",()=>{
 const manifest=createGameProjectManifest({title:"Sky Kingdom",prompt:"A horror RPG based on a documentary",genreIds:["open-world"],targetPlatforms:["web","android"],players:"co-op",scope:"vertical-slice"});
 assert.equal(manifest.title,"Sky Kingdom");
 assert.deepEqual(manifest.targetPlatforms,["web","android"]);
 assert.equal(manifest.multiplayer.implementationStatus,"local-multiplayer-playable");
 assert.equal(manifest.multiplayer.maxPlayers,4);
 assert.equal(manifest.source.requiresRightsReview,true);
 assert.ok(manifest.genres.some(g=>g.id==="horror"));
 assert.ok(manifest.genres.some(g=>g.id==="rpg"));
 assert.ok(manifest.genres.some(g=>g.id==="open-world"));
 assert.equal(manifest.production.playableRuntime,"prototype-only");
});

test("multiplayer manifests distinguish offline co-op from online room prototypes",()=>{
 const local=createGameProjectManifest({title:"Local Party",players:"local-coop"});
 const online=createGameProjectManifest({title:"Online Party",players:"online"});
 assert.equal(local.multiplayer.mode,"local-coop");
 assert.equal(local.multiplayer.implementationStatus,"local-multiplayer-playable");
 assert.equal(online.multiplayer.mode,"online");
 assert.equal(online.multiplayer.implementationStatus,"online-realtime-input-prototype");
 assert.equal(online.multiplayer.maxPlayers,4);
});
