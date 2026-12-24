import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createInstructionDrivenGameHtml } from "../src/studios/GameInstructionRuntime.js";
import { createGameHtml } from "../src/studios/GameStudioEngine.js";
import { readFile as readTextFile } from "node:fs/promises";

const subwayBrief = "Create Subway Escape: Night Shift as a complete fully playable 2D horror survival game for Android and desktop browsers. Level 1 is an abandoned underground subway station with Platform 1, Platform 4, dark tunnels, flickering fluorescent lights, the crew log area, power room, control room, maintenance workshop, ticket hall, service tunnel, hiding spaces, a brass key, a service baton, an aggressive guard and a locked emergency exit.";

test("creator-directed subway brief selects its named game engine, not the generic city template", () => {
  const html = createGameHtml({ title: "My NYX Game", mode: "custom", brief: subwayBrief, creatorDirected: true, gameInstanceId: "subway-regression" });
  assert.match(html, /<title>Subway Escape: Night Shift<\/title>/);
  assert.match(html, /PLATFORM 1/);
  assert.match(html, /SERVICE BATON/);
  assert.match(html, /BRASS KEY/);
  assert.match(html, /EMERGENCY EXIT/);
  assert.doesNotMatch(html, /Squad Follow|World: City|My NYX Game/);
});

test("Subway Escape creator briefs route to the dedicated subway engine", () => {
  const html = createGameHtml({
    title: "Subway Escape: Night Shift",
    mode: "custom",
    brief: subwayBrief,
    creatorDirected: true,
    gameInstanceId: "subway-routing-regression"
  });
  assert.match(html, /ABANDONED STATION · STAFF ACCESS ONLY/);
  assert.match(html, /PLATFORM 1 · NIGHT SERVICE/);
  assert.match(html, /GUARD · PATROL/);
  assert.match(html, /nyx\.subway-escape-night-shift\.level1\.v1/);
});

test("planner custom fallback routes a recognized creator genre to its specialist engine", () => {
  const html = createGameHtml({ title: "Coastal Velocity", mode: "custom", genres: ["racing"], brief: "A browser racing game with laps, drifting and rival drivers.", creatorDirected: true });
  assert.match(html, /"mode":"racing"/);
  assert.match(html, /Race over|RACE|Racing/i);
  assert.doesNotMatch(html, /World: City|Squad Follow/);
});

test("RPG, rescue, city-building and thriller briefs receive distinct playable genre engines", () => {
  const cases = [
    ["survival", /NORTH RANGE|DISTRESS RADIO/i, /CRAFT SHELTER/],
    ["role-playing", /THE ASHEN WOOD|raiders and recover the lost relic/i, /Use potion/],
    ["rescue", /stranded survivors|EVAC POINT/i, /Rescued/],
    ["city-builder", /HARBOR CITY|Planning District/i, /Place.*type/],
    ["thriller", /SAFEHOUSE|EVIDENCE/i, /Find 3 pieces of evidence/i]
  ];
  for (const [mode, scene, mechanic] of cases) {
    const html = createGameHtml({ title: "Creator Test", mode, creatorDirected: true, brief: "A distinct genre-specific game." });
    assert.match(html, scene, mode + " should render its own scene");
    assert.match(html, mechanic, mode + " should expose its core action");
    assert.match(html, /NYX_GAME_STORAGE_SAVE/);
    assert.match(html, /NYX_GAME_STORAGE_LOAD/);
    assert.match(html, /storageKey/);
  }
});

test("genre labels override custom mode for all newly connected specialist adapters", () => {
  const cases = [
    ["survival", /GENRE ROUTE/],
    ["role-playing", /GENRE ROUTE/],
    ["rescue-adventure", /EVAC POINT/],
    ["city-builder", /GENRE ROUTE/],
    ["thriller", /SAFEHOUSE/]
  ];
  for (const [genre, expected] of cases) {
    const html = createGameHtml({ title: "Genre Route", mode: "custom", genres: [genre], creatorDirected: true, brief: "Create a browser game." });
    assert.match(html, expected, genre + " must override the custom fallback");
  }
});

test("creator-directed adventure preserves the creator's complete world brief", () => {
  const brief = "Create Signal in the Fog, an adventure on a misty island. Explore the lighthouse, collect three radio fragments, solve the signal puzzle and open the lighthouse gate to rescue the missing keeper.";
  const html = createGameHtml({ title: "Signal in the Fog", mode: "custom", genres: ["adventure"], brief, creatorDirected: true });
  assert.match(html, /Signal in the Fog/);
  assert.match(html, /misty island/i);
  assert.match(html, /three radio fragments/i);
  assert.match(html, /lighthouse gate/i);
});

test("creator-directed horror requests use the dedicated horror survival engine", () => {
  const html = createGameHtml({ title: "The Quiet House", mode: "custom", genres: ["horror"], brief: "A horror survival game with keys, a flashlight and a creature that hunts the player.", creatorDirected: true });
  assert.match(html, /Find three keys/i);
  assert.match(html, /flashlight/i);
  assert.match(html, /HIDE/i);
  assert.match(html, /NYX_GAME_PROGRESS/);
  assert.match(html, /NYX_GAME_RESTORE_PROGRESS/);
});

test("a hostile guard alone never exposes squad commands in the shared instruction runtime", () => {
  const html = createInstructionDrivenGameHtml({ title: "Night Watch", brief: subwayBrief });
  assert.doesNotMatch(html, /data-command="(?:follow|hold|defend|attack)"/);
  assert.match(html, /Abandoned (?:underground )?subway station/);
});

test("every creator-directed game explains touch, keyboard, interaction and restart controls", () => {
  const html = createInstructionDrivenGameHtml({
    title: "Signal in the Fog",
    brief: "A solo adventure on a misty island.",
    instructions: "Find the radio fragments and open the lighthouse gate."
  });
  assert.ok(html.includes("rounded on-screen movement controls or keyboard WASD/arrow keys"));
  assert.ok(html.includes("Tap Interact or press Space/Enter to interact"));
  assert.match(html, /Use Restart to start over/);
  assert.match(html, /class="movement-pad"/);
});

test("NYX Core defaults cross-platform game requests to HTML5 without optional engine clarification", async () => {
  const core = await readTextFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.ok(core.includes(String.raw`const hasCrossPlatformGameRequest = /\b(?:phone|phones|mobile|android|computer|computers|desktop|cross[- ]platform)\b/i.test(context.message);`));
  assert.match(core, /enginePreference: operation\.parameters\.enginePreference \|\| "html5"/);
  assert.match(core, /cross-platform HTML5 browser build/);
});

test("generic planner titles cannot override a concrete creator title extracted from the brief", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /briefTitle&&\(!p\.title[\s\S]{0,250}my nyx game/i);
});


test("NYX game creation directive requires lively characters, rich playable worlds, genre-matched audio and polished controls", async () => {
  const studioEngine = await readTextFile(new URL("../src/studios/StudioEngine.js", import.meta.url), "utf8");
  for (const requirement of [
    "CHARACTER LIFE AND PERFORMANCE",
    "idle variation",
    "articulated rigs",
    "WORLD AND ENVIRONMENT QUALITY",
    "foreground/midground/background",
    "lighting, shadows, fog",
    "MUSIC, SOUND AND AUDIO FEEDBACK",
    "game-specific audio direction",
    "adaptive intensity",
    "properly licensed audio assets",
    "POLISH, FEEL AND ACCESSIBILITY",
    "responsive and predictable",
    "touch targets sized for phones",
    "audio playback and mix",
    "mobile-sized and desktop browsers"
  ]) assert.ok(studioEngine.includes(requirement), "missing universal game quality requirement: " + requirement);
});

test("NYX game creation directive requires structured world and campaign data for the real executor", async () => {
  const studioEngine = await readTextFile(new URL("../src/studios/StudioEngine.js", import.meta.url), "utf8");
  for (const requirement of [
    "CREATOR-DIRECTED BUILD DATA CONTRACT",
    "parameters.gameDesign",
    "CAMPAIGN HANDOFF",
    "parameters.levelCampaign",
    "WORLD GRAPH",
    "destination IDs",
    "GAMEPLAY CONTRACT",
    "world-state changes"
  ]) assert.ok(studioEngine.includes(requirement), "missing game executor requirement: " + requirement);
});

test("creator-authored campaign doors traverse to linked areas and carry key/evidence progress", () => {
  const html = createInstructionDrivenGameHtml({
    title: "Connected Station",
    brief: "Explore a connected station and unlock the exit.",
    gameDesign: { world: "Underground station", entities: [
      { id: "door-platform", name: "Platform access door", kind: "door", x: 300, y: 220, linkedTo: "platform-four", requiresItem: "Brass key" }
    ] },
    levelCampaign: { title: "Station", activeLevelId: "ticket-hall", levels: [
      { id: "ticket-hall", title: "Ticket Hall", environment: "Underground station", objectives: ["Find the brass key"], entities: [
        { id: "key", name: "Brass key", kind: "item", x: 220, y: 180 },
        { id: "to-platform", name: "Platform access door", kind: "door", x: 500, y: 220, linkedTo: "platform-four", requiresItem: "Brass key" }
      ] },
      { id: "platform-four", title: "Platform 4", environment: "Abandoned platform", objectives: ["Reach the control room"], entities: [
        { id: "control-room", name: "Control room door", kind: "door", x: 800, y: 220, linkedTo: "control-room" }
      ] },
      { id: "control-room", title: "Control Room", environment: "Subway control room", objectives: ["Restore the emergency system"], entities: [] }
    ] }
  });
  assert.match(html, /function enterLinkedCampaignLevel\(target\)/);
  assert.match(html, /campaign\.levels\.findIndex/);
  assert.match(html, /carriedInventory=new Set\(inventory\)/);
  assert.match(html, /target\.kind==="door"&&target\.linkedTo&&enterLinkedCampaignLevel\(target\)/);
});
