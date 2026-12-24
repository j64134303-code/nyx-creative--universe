import test from "node:test";
import assert from "node:assert/strict";
import { GAME_MODES, createGameHtml } from "../src/studios/GameStudioEngine.js";
import { SPECIALIZED_GAME_MODES, createSpecializedGameHtml } from "../src/studios/GameGenrePlayableEngines.js";

test("specialist genres are exposed as selectable playable game modes", () => {
  for (const id of ["racing", "puzzle", "tower-defense", "stealth", "tactical", "rhythm", "investigation", "horror"]) {
    assert.ok(GAME_MODES.some(mode => mode.id === id), "missing playable mode " + id);
  }
  assert.equal(SPECIALIZED_GAME_MODES.length, 17);
});

test("racing mode exports a standalone driving game with steering, acceleration and lap scoring", () => {
  const html = createGameHtml({ title: "Neon Circuit", mode: "racing" });
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /player\.speed/);
  assert.match(html, /ArrowLeft/);
  assert.match(html, /Passed cars/);
});

test("puzzle mode contains a real sliding-tile board and win validation", () => {
  const html = createGameHtml({ mode: "puzzle" });
  assert.match(html, /objects\.every/);
  assert.match(html, /Puzzle solved/);
  assert.match(html, /Tap a tile beside the empty square/);
});

test("tower defense mode supports tower placement, enemy waves and autonomous targeting", () => {
  const html = createGameHtml({ mode: "tower-defense" });
  assert.match(html, /Place tower/);
  assert.match(html, /placed\.forEach/);
  assert.match(html, /Base overrun/);
});

test("stealth mode uses guard vision cones and a detection failure state", () => {
  const html = createGameHtml({ mode: "stealth" });
  assert.match(html, /g\.range/);
  assert.match(html, /Detected/);
  assert.match(html, /Infiltration complete/);
});

test("tactical mode includes a grid, units and turn-based enemy resolution", () => {
  const html = createGameHtml({ mode: "tactical" });
  assert.match(html, /Enemy units/);
  assert.match(html, /End turn/);
  assert.match(html, /Mission secured/);
});

test("rhythm mode scores timed note hits and tracks combos", () => {
  const html = createGameHtml({ mode: "rhythm" });
  assert.match(html, /HIT \/ TAP/);
  assert.match(html, /Math\.abs\(nearest\.y-465\)<35/);
  assert.match(html, /combo\+\+/);
});

test("specialized game HTML escapes creator-provided titles and rejects unknown runtime modes", () => {
  const html = createSpecializedGameHtml({ title: "<script>alert(1)</script>", mode: "puzzle" });
  assert.doesNotMatch(html, /<h1><script>/);
  assert.throws(() => createSpecializedGameHtml({ mode: "not-a-real-engine" }), /Unsupported specialized game mode/);
});

test("management, board and fighting engines expose playable state and actions", () => {
  const management = createGameHtml({ mode: "management" });
  assert.match(management, /Coins:/);
  assert.match(management, /Plant crop/);
  assert.match(management, /Harvest/);
  const board = createGameHtml({ mode: "board" });
  assert.match(board, /You won the board game/);
  assert.match(board, /Rival won/);
  const fighting = createGameHtml({ mode: "fighting" });
  assert.match(fighting, /Attack/);
  assert.match(fighting, /Guard/);
  assert.match(fighting, /Duel won/);
});

test("investigation mode creates a playable case with locations, evidence, interviews and deductions", () => {
  const html = createGameHtml({ title: "A Case in the Rain", mode: "investigation", instructions: "Solve the murder." });
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /The Crime Scene/);
  assert.match(html, /Collect evidence/);
  assert.match(html, /Question suspect/);
  assert.match(html, /Make final accusation/);
  assert.match(html, /CASE SOLVED/);
  assert.match(html, /Restart case/);
  assert.match(html, /<canvas id="caseMap"/);
  assert.ok(html.includes("requestAnimationFrame(drawMap)"));
  assert.ok(html.includes('addEventListener("keydown"'));
});


test("creator-directed custom planner fallback retains rhythm genre and selects its specialist engine", () => {
 const html=createGameHtml({
  title:"Neon Pulse",
  mode:"custom",
  brief:"Create a rhythm game with timed note hits, beat patterns, combo scoring and unlockable tracks.",
  genres:["rhythm"],
  creatorDirected:true
 });
 assert.match(html,/"mode":"rhythm"/,"the creator's rhythm genre must reach the specialist engine config");
 assert.match(html,/combo/i,"the generated rhythm engine must include combo gameplay");
 assert.match(html,/beat/i,"the generated rhythm engine must include beat timing");
});

test("final renderer ignores creator-directed placeholder and selects the brief's rhythm engine", () => {
 const html=createGameHtml({
  title:"Neon Pulse",
  mode:"custom",
  brief:"Create a rhythm game with timed note hits, beat patterns, combo scoring and unlockable tracks.",
  genres:["creator-directed","rhythm"],
  creatorDirected:true
 });
 assert.match(html,/"mode":"rhythm"/);
 assert.match(html,/combo/i);
 assert.match(html,/beat/i);
});
