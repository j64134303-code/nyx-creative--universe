import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const core = readFileSync(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");

test("a new NYX chat opens the universal production workspace, not the reply-only chat path", () => {
  const start = app.indexOf("const startConversation = (studio) => {");
  const end = app.indexOf("\n  };", start);
  assert.notEqual(start, -1, "new-chat entry point exists");
  assert.notEqual(end, -1, "new-chat entry point closes");
  const launch = app.slice(start, end);
  assert.match(launch, /setWorkspaceStudioId\(studio\.id\)/);
  assert.match(launch, /setPage\("studio-workspace"\)/);
  assert.doesNotMatch(launch, /setPage\("chat"\)/);
});

test("the planner-selected lead studio remains authoritative in universal orchestration", () => {
  const start = core.indexOf("function buildOrchestrationFromExecutionPlan(");
  const end = core.indexOf("\n}\n", start);
  assert.notEqual(start, -1, "execution-plan orchestration exists");
  const orchestration = core.slice(start, end);
  assert.match(orchestration, /getStudio\(plan\.leadStudio\)\?\.id \|\| input\.studio\.id/);
});


test("a new chat starts with an isolated project instead of inheriting the last active project", () => {
  assert.match(app, /setWorkspaceNewProject\(true\)/);
  assert.match(app, /newProjectOnStart=\{workspaceNewProject\}/);
  const workspace = readFileSync(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /if \(newProjectOnStart\) return ""/);
  assert.match(workspace, /localStorage\.removeItem\("nyx-active-project-id"\)/);
  assert.match(workspace, /Never inherit the browser's/);
});

test("new chats expose the conversational surface while keeping production engines mounted", () => {
  const workspace = readFileSync(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /chatOnly = false/);
  assert.match(workspace, /nyx-chat-only/);
  assert.match(workspace, /nyx-chat-content > :not\(\.nyx-chat-scroll\):not\(\.nyx-chat-composer\)/);
  assert.match(workspace, /<FilmTimelineEditor/);
  assert.match(workspace, /<VoiceProductionWorkspace/);
});


test("a new chat does not auto-open a prior studio conversation", () => {
  const workspace = readFileSync(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /if \(newProjectOnStart \|\| studioId === "film"\)/);
  assert.match(workspace, /\}, \[studioId, newProjectOnStart, initialConversationId\]\);/);
});

test("Character rendering requires a job-specific visual brief instead of reusing the generic creator message", () => {
  const workspace = readFileSync(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /parameters\.visualPrompt \|\| parameters\.prompt \|\| parameters\.description \|\| suppliedCharacterBible\?\.visualDescription \|\| suppliedCharacterBible\?\.description \|\| ""/);
  assert.match(workspace, /if \(!projectForRequest \|\| !characterPrompt\.trim\(\)\)/);
  assert.match(workspace, /const characterBible = Object\.keys\(suppliedCharacterBible\)\.length/);
});


test("voice generation retries only brief transient provider throttles and never claims empty audio", () => {
  assert.match(core, /const speechRequest = \(\) => fetch\("https:\/\/api\.groq\.com\/openai\/v1\/audio\/speech"/);
  assert.match(core, /\[408, 429, 502, 503, 504\]\.includes\(speechResponse\.status\)/);
  assert.match(core, /retryAfterSeconds <= 3/);
  assert.match(core, /if \(audioChunks\.length === 0\)/);
});

test("new home chats activate universal natural-language routing across all twelve studios", () => {
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const workspace = readFileSync(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const engine = readFileSync(new URL("../src/studios/StudioEngine.js", import.meta.url), "utf8");
  assert.match(app, /universalMode=\{workspaceUniversalMode\}/);
  assert.match(app, /setWorkspaceUniversalMode\(true\)/);
  assert.match(app, /conversation\.context\?\.routingMode === "universal"/);
  assert.match(workspace, /routingMode: universalMode \? "universal" : "studio"/);
  assert.match(workspace, /universalMode = false/);
  assert.match(workspace, /universalMode,\s*message: finalCreatorMessage/);
  assert.match(workspace, /No studio has been selected by the creator/);
  assert.match(engine, /UNIVERSAL NYX ROUTING — ALL TWELVE STUDIOS/);
  for (const studio of ["Film & Video", "Music", "Books & Writing", "Storytelling & Voice", "Game Creation", "Marketing", "Character Studio", "Audio Production", "Animation", "Comedy & Entertainment", "Audiobook Production", "Research & Discovery"]) {
    assert.ok(engine.includes(studio), `universal routing includes ${studio}`);
  }
  assert.match(engine, /without requiring keywords, studio names, commands, technical terms or manual routing/);
  assert.match(engine, /studioSelectionMode: "automatic"/);
});


test("universal mode reaches NYX CORE and overrides the active-host lead instruction", () => {
  const engine = readFileSync(new URL("../src/studios/StudioEngine.js", import.meta.url), "utf8");
  assert.match(engine, /studioSelectionMode: "automatic",[\s\S]*?universalMode,/);
  assert.match(core, /universalMode: value\.universalMode === true/);
  assert.match(core, /function buildStructuredOutputInstructions\([\s\S]*?universalMode = false/);
  assert.match(core, /UNIVERSAL ROUTING: there is no creator-selected active studio/);
  assert.match(core, /Do not default to Film & Video/);
  assert.match(core, /formatOrchestrationContext\(orchestration, context\.universalMode\)/);
  assert.match(core, /Lead studio: AUTOMATIC — choose the best-fit lead studio from all twelve/);
});

test("studio-specific chats retain their explicitly opened studio as lead", () => {
  assert.match(core, /universalMode\s*\?\s*"[^"]*UNIVERSAL ROUTING[^"]*"\s*:\s*"[^"]*Assign the active studio as leadStudio/);
});

test("universal planner recovery is not blocked by the compatibility host", () => {
  assert.match(core, /context\.universalMode \|\| orchestration\.selectedStudios\.includes\(context\.studio\.id\)/);
  assert.match(core, /context\.universalMode && parsed\.executionPlan\.leadStudio === "audio"/);
  assert.match(core, /function buildDeterministicAudioFallback\([\s\S]*?const audioIsSelected = context\.studio\.id === "audio" \|\| context\.universalMode/);
  assert.match(core, /const audioIsSelected = context\.studio\.id === "audio" \|\|/);
});

test("universal planner context does not present the compatibility host as a selected studio", () => {
  assert.match(core, /Compatibility host:[\s\S]*?NOT the creator's choice and NOT the project lead/);
  assert.match(core, /Available studios: .*STUDIOS\.map/);
  assert.match(core, /Choose only one lead studio unless the request genuinely requires/);
});


test("read-only project canon retrieval uses the initialized lead orchestration", async () => {
 const { readFile } = await import("node:fs/promises");
 const source = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
 const start = source.indexOf('if (canonIntent === "retrieve")');
 const end = source.indexOf('memory.contextText +=', start);
 assert.ok(start >= 0 && end > start, "canon retrieval branch must exist");
 const branch = source.slice(start, end);
 assert.match(branch, /orchestration:\s*planningOrchestration/);
 assert.doesNotMatch(branch, /\borchestration\s*,/);
});

test("Game Creation requires a meaningful premise, player purpose, stakes and genre-specific challenge for every game", () => {
  const engine = readFileSync(new URL("../src/studios/StudioEngine.js", import.meta.url), "utf8");
  const runtime = readFileSync(new URL("../src/studios/GameInstructionRuntime.js", import.meta.url), "utf8");
  for (const requirement of [
    "GAME CREATION — MEANING, PLAYER PURPOSE AND REAL CHALLENGE — EVERY GENRE, EVERY GAME:",
    "meaningful premise",
    "defined identity, role, personal motivation",
    "real stakes and consequences",
    "coherent mission/quest/objective arc",
    "meaningful decisions",
    "complete, explorable game world",
    "concrete world map/level layout",
    "connected routes, entrances/exits, alternate paths",
    "FILL THE WORLD WITH PLAYABLE CONTENT",
    "characters and AI behaviours",
    "BUILD ROUTES AND ENCOUNTER FLOW",
    "MAKE THE GENRE PLAYABLE, NOT JUST NAMED",
    "CREATE A COMPLETE CONTENT LOOP",
    "routes are traversable",
    "represented in actual gameplay"
  ]) assert.ok(engine.includes(requirement), "Missing universal game creation requirement: " + requirement);
  assert.doesNotMatch(runtime, /ensure\("Brass key"|ensure\("Service baton"|ensure\("Emergency exit"/, "The shared runtime must not inject a one-screen Subway Escape template.");
});
