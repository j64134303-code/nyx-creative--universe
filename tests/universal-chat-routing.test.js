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

test("character rendering can use the creator brief when the planner omits visualPrompt", () => {
  const workspace = readFileSync(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /parameters\.visualPrompt \|\| parameters\.prompt \|\| parameters\.description \|\| characterBible\?\.visualDescription \|\| characterBible\?\.description \|\| finalCreatorMessage/);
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
