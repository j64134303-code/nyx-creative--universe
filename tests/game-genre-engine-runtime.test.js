import test from "node:test";
import assert from "node:assert/strict";
import { createGameGenreSession, resolveGameGenreEngine, describeGameGenreEngine, listGameGenreEngines, buildGameGenreRuntimeScript, runGameGenreEngineAcceptance } from "../src/studios/GameGenreEngineRuntime.js";
import { GAME_GENRE_CATALOG } from "../src/studios/GameGenreSystems.js";
import { resolveGameGenreSystems } from "../src/studios/GameGenreSystems.js";

test("composite camera and dimension wording resolves into the intended hybrid genres", () => {
  const resolved = resolveGameGenreSystems({
    genres: ["third-person 3D horror survival"],
    brief: "Create a third-person 3D horror survival game in an abandoned subway."
  });
  assert.deepEqual(resolved.genres, ["horror", "survival"]);
  assert.deepEqual(resolved.unsupportedGenres, []);
  assert.ok(resolved.profiles.every(profile => profile.profileStatus === "defined"));
  assert.equal(resolved.templateFallbackAllowed, false);
});

test("every catalog genre has an explicit engine family or is deliberately blocked without a template", () => {
  const missing=[];
  for(const genre of GAME_GENRE_CATALOG){const engine=resolveGameGenreEngine(genre);if(!engine.supported)missing.push(genre);}
  assert.deepEqual(missing,["experimental"]);
  assert.ok(listGameGenreEngines().length>=18);
});

test("every catalog genre passes its own deterministic gameplay-state acceptance suite", () => {
  for(const genre of GAME_GENRE_CATALOG.filter(value=>value!=="experimental")){
    const result=runGameGenreEngineAcceptance(genre,"Acceptance run for "+genre,7);
    assert.equal(result.passed,true,genre+" failed its dedicated gameplay-state suite: "+JSON.stringify(result.checks));
    assert.ok(result.checks.length>0,genre+" must execute real state transitions");
  }
});

test("genre engine descriptors provide distinct gameplay loops, state and action contracts", () => {
  for(const genre of GAME_GENRE_CATALOG.filter(value=>value!=="experimental")){
    const profile=describeGameGenreEngine(genre);
    assert.equal(profile.supported,true,genre);
    assert.ok(profile.adapterId,genre+" must resolve a real engine");
    assert.ok(profile.actions.length,genre+" needs concrete player actions");
    assert.ok(profile.mechanics.length,genre+" needs genre mechanics");
    assert.ok(profile.loop.length,genre+" needs a gameplay loop");
    assert.ok(profile.state.length,genre+" needs a state model");
  }
});

test("horror engine manages hiding, clues, scarce items, threat and safe zones", () => {
  const game=createGameGenreSession({genre:"horror",brief:"Explore a haunted station and escape."});
  assert.equal(game.dispatch("inspect",{clue:"brass key"}).ok,true);
  assert.equal(game.snapshot().world.clues.includes("brass key"),true);
  assert.equal(game.dispatch("use-item",{item:"medicine"}).reason,"item-not-in-inventory");
  game.dispatch("hide");
  const before=game.snapshot().world.threat;
  game.tick(1);
  assert.ok(game.snapshot().world.threat<before+1);
  game.dispatch("enter-safe-zone");
  assert.equal(game.snapshot().world.threat,0);
});

test("horror engine runs guard pursuit, baton combat, key-gated exit and saveable state", () => {
  const game=createGameGenreSession({genre:"horror",brief:"Escape an abandoned subway guarded by an aggressive night guard."});
  const initial=game.snapshot();
  assert.equal(initial.mode.enemy.state,"patrol");
  assert.equal(initial.mode.exitLocked,true);
  assert.equal(game.dispatch("attack").reason,"service-baton-required");
  assert.equal(game.dispatch("unlock-exit").reason,"brass-key-required");
  game.dispatch("collect-baton");
  for(let step=0;step<8;step++)game.dispatch("move",{dx:2});
  for(let hit=0;hit<4;hit++){assert.equal(game.dispatch("attack",{damage:25}).ok,true);if(hit<3)for(let wait=0;wait<2;wait++)game.tick(0.25);}
  assert.equal(game.snapshot().mode.enemy.health,0);
  assert.equal(game.snapshot().world.flags["objective:guard-defeated"],true);
  game.dispatch("collect-key");
  assert.equal(game.dispatch("unlock-exit").ok,true);
  assert.equal(game.snapshot().status,"won");
  assert.equal(game.snapshot().mode.exitLocked,false);
  const restored=createGameGenreSession({genre:"horror"});
  restored.restore(game.serialize());
  assert.equal(restored.snapshot().mode.enemy.health,0);
  assert.equal(restored.snapshot().mode.hasExitKey,true);
});

test("horror threat director advances enemy pursuit and causes recoverable player damage", () => {
  const game=createGameGenreSession({genre:"horror"});
  for(let i=0;i<20;i++)game.tick(0.25);
  const state=game.snapshot();
  assert.ok(state.mode.enemy.distance<18);
  assert.ok(["pursuing","patrol"].includes(state.mode.enemy.state));
  assert.ok(state.player.health<100 || state.mode.enemy.distance>1.6);
});

test("platformer engine enforces grounded jump and level objectives", () => {
  const game=createGameGenreSession({genre:"platformer"});
  assert.equal(game.dispatch("jump").ok,true);
  assert.equal(game.dispatch("jump").reason,"not-grounded");
  game.dispatch("collect",{item:"key"});
  assert.equal(game.dispatch("reach-exit").ok,true);
  assert.equal(game.snapshot().status,"won");
});

test("racing, sports, rhythm and combat engines execute their distinct mechanics", () => {
  const race=createGameGenreSession({genre:"racing"});race.dispatch("accelerate");assert.ok(race.snapshot().mode.speed>0);assert.equal(race.dispatch("checkpoint").ok,true);
  const sport=createGameGenreSession({genre:"sports"});assert.equal(sport.dispatch("shoot",{accuracy:.9}).ok,true);assert.equal(sport.snapshot().mode.homeScore,1);
  const rhythm=createGameGenreSession({genre:"rhythm"});rhythm.dispatch("hit",{timingError:.01,window:.1});assert.equal(rhythm.snapshot().mode.combo,1);
  const fight=createGameGenreSession({genre:"fighting"});fight.dispatch("heavy-attack");assert.equal(fight.snapshot().mode.enemyHealth,80);
});

test("investigation and escape-room engines require evidence and puzzle dependencies", () => {
  const caseFile=createGameGenreSession({genre:"detective"});assert.equal(caseFile.dispatch("accuse").reason,"evidence-incomplete");
  for(const clue of ["shoe print","torn letter","watch"])caseFile.dispatch("inspect",{clue});
  caseFile.dispatch("test-hypothesis",{valid:true});assert.equal(caseFile.dispatch("accuse").ok,true);
  const room=createGameGenreSession({genre:"escape-room",initialMode:{code:"0427"}});
  room.dispatch("collect",{item:"brass key"});assert.equal(room.dispatch("enter-code",{code:"0000"}).reason,"incorrect-code");
  room.dispatch("enter-code",{code:"0427"});assert.equal(room.dispatch("unlock").ok,true);
});

test("resource and tactical engines enforce costs, turns and valid state transitions", () => {
  const survival=createGameGenreSession({genre:"survival"});assert.equal(survival.dispatch("craft",{recipe:"shelter"}).reason,"recipe-requirements-not-met");
  survival.dispatch("gather",{item:"wood"});assert.equal(survival.dispatch("craft",{recipe:"shelter"}).ok,true);
  const tactics=createGameGenreSession({genre:"tactical"});assert.equal(tactics.dispatch("move-unit",{x:2,y:3}).reason,"select-unit-first");
  tactics.dispatch("select-unit",{unit:"scout"});assert.equal(tactics.dispatch("move-unit",{x:2,y:3}).ok,true);
});

test("browser runtime bundle includes the selected dedicated engine and hybrid adapters", () => {
  const html=buildGameGenreRuntimeScript({genres:["horror","survival"],brief:"Explore a haunted station and escape."});
  assert.match(html,/NYX_GAME_ENGINES/);
  assert.match(html,/createGameGenreSession/);
  assert.match(html,/nyx:game-action/);
  const script=html.match(/<script>([\s\S]*)<\/script>/)?.[1];
  assert.ok(script);
  assert.doesNotThrow(()=>new Function(script),"generated engine runtime must parse before the game is built");
  assert.throws(()=>buildGameGenreRuntimeScript({genre:"unknown-fiction"}),/No dedicated NYX genre engine/);
});

test("unknown genres fail closed and cannot inherit a default engine", () => {
  const unknown=resolveGameGenreEngine("underwater-dream-politics");
  assert.equal(unknown.supported,false);
  assert.throws(()=>createGameGenreSession({genre:"underwater-dream-politics"}),/No dedicated NYX genre engine/);
});

test("genre engine state survives save and restore without changing adapter identity", () => {
  const game=createGameGenreSession({genre:"horror"});game.dispatch("inspect",{clue:"map"});
  const snapshot=game.serialize(),restored=createGameGenreSession({genre:"horror"});
  restored.restore(snapshot);
  assert.deepEqual(restored.snapshot(),game.snapshot());
  assert.throws(()=>createGameGenreSession({genre:"racing"}).restore(snapshot),/incompatible/);
});

test("survival gathering uses finite typed resource nodes and cannot mint arbitrary items", () => {
  const game = createGameGenreSession({ genre: "survival", initialMode: { resourceNodes: { wood: 1, stone: 0, food: 0, water: 0, medicine: 0 } } });
  assert.equal(game.dispatch("gather", { item: "diamond" }).reason, "resource-not-harvestable");
  assert.equal(game.dispatch("gather", { item: "wood", amount: 999 }).ok, true);
  assert.equal(game.snapshot().player.inventory.filter(item => item === "wood").length, 1);
  assert.equal(game.snapshot().mode.resourceNodes.wood, 0);
  assert.equal(game.dispatch("gather", { item: "wood" }).reason, "resource-node-depleted");
  assert.equal(game.dispatch("craft", { recipe: "shelter" }).ok, true);
});
