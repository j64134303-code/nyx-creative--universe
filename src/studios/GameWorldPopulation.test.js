import { describe,it } from "node:test";
import assert from "node:assert/strict";
import { normalizeGameWorldPopulation,createGameWorldPopulation,buildGameWorldPopulationScript,validateGameWorldPopulationAssets } from "./GameWorldPopulation.js";
describe("NYX world population",()=>{
 it("creates distinct player identity separate from ambient people and animals",()=>{const p=normalizeGameWorldPopulation({people:{count:5},animals:{count:3}},"busy city");assert.equal(p.mainCharacter.id,"nyx-main-player");assert.equal(p.mainCharacter.controllable,true);assert.equal(p.people.count,5);assert.equal(p.animals.count,3);});
 it("infers lively town populations and wildlife from creator world descriptions",()=>{const p=normalizeGameWorldPopulation({},"A lively village beside a forest with farms and wildlife");assert.ok(p.people.count>0);assert.ok(p.animals.count>0);});
 it("respects an explicitly deserted world",()=>{const p=normalizeGameWorldPopulation({},"An abandoned deserted station with no people and no animals");assert.equal(p.people.count,0);assert.equal(p.animals.count,0);});
 it("creates deterministic unique actor IDs and role/activity data",()=>{const a=createGameWorldPopulation({people:{count:4},animals:{count:2}},"market-town");const b=createGameWorldPopulation({people:{count:4},animals:{count:2}},"market-town");assert.equal(a.actors.length,6);assert.deepEqual(a.actors.map(x=>x.id),b.actors.map(x=>x.id));assert.ok(a.actors.every(x=>x.mainCharacter===false&&x.activity));});
 it("emits an isolated browser population runtime",()=>{const s=buildGameWorldPopulationScript();assert.match(s,/__NYX_CREATE_WORLD_POPULATION/);assert.match(s,/function update/);});
});
