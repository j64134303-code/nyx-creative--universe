import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("main History lists saved cloud studio conversations and opens their exact IDs", async () => {
  const app = await read("../src/App.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(app, /from\("nyx_conversations"\)/);
  assert.match(app, /select\("id, title, studio_id, project_id, conversation_type, context, created_at, updated_at"\)/);
  assert.match(app, /openSavedStudioConversation/);
  assert.match(app, /initialConversationId=\{workspaceConversationId\}/);
  assert.match(workspace, /initialConversationId = null/);
  assert.match(workspace, /rows\.find\(item => item\.id === initialConversationId && !isInternalStudioConversation\(item\)\)/);
  assert.match(workspace, /listStudioMessages\(selected\.id\)/);
});

test("project-linked conversation history opens the exact saved thread with its project selected", async () => {
  const app = await read("../src/App.jsx");
  assert.match(app, /savedStudioConversations\.filter\(conversation =>\s*conversation\.project_id === activeSharedProjectId/);
  assert.match(app, /onClick=\{\(\) => openSavedStudioConversation\(conversation\)\}/);
  const opener = app.slice(app.indexOf("const openSavedStudioConversation"), app.indexOf("const openConversation"));
  assert.match(opener, /if \(!conversation\?\.id \|\| !studio\) return/);
  assert.match(opener, /selectSharedProject\(conversation\.project_id \|\| ""\)/);
  assert.match(opener, /setWorkspaceConversationId\(conversation\.id\)/);
  assert.match(app, /<StudioWorkspace\s+key=\{workspaceConversationId \|\| workspaceStudioId\}/);
});

test("Film editor saves, research imports and analysis requests use the active run project ID", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /function getExecutionProjectId\(\)[\s\S]*?studioExecutionQueueRef\.current\?\.projectId/);
  assert.match(workspace, /body: \{ action: "film_narration", projectId: getExecutionProjectId\(\)/);
  assert.match(workspace, /body: \{ action: "film_transcribe", projectId: getExecutionProjectId\(\)/);
  assert.match(workspace, /saveProjectAsset\(\{ projectId: getExecutionProjectId\(\)/);
  assert.match(workspace, /\.eq\("project_id", getExecutionProjectId\(\)\)/);
});

test("private project storage allows the HTML5 game exports produced by NYX", async () => {
  const migration = await read("../supabase/migrations/20261212152643_allow_supported_studio_asset_mime_types.sql");
  assert.match(migration, /'text\/html'/);
  assert.match(migration, /'audio\/x-wav'/);
  assert.match(migration, /WHERE id = 'nyx-project-assets'/);
});

test("Cloudflare engine diagnostics test token access without starting media generation", async () => {
  const core = await read("../supabase/functions/nyx-core/index.ts");
  const status = core.slice(core.indexOf("async function handleEngineStatusRequest"), core.indexOf("async function handleNYXRequest"));
  assert.match(status, /ai\/models\/search\?search=flux/);
  assert.match(status, /method: "GET"/);
  assert.match(status, /https:\/\/api\.groq\.com\/openai\/v1\/models/);
  assert.match(status, /https:\/\/openrouter\.ai\/api\/v1\/auth\/key/);
  assert.match(status, /httpStatus: response\.status/);
  assert.match(status, /Image-generation permission and inference remain untested/);
  assert.match(status, /No media generation was attempted/);
});


test("Reels navigation displays only the signed-in user's saved playable video assets", async () => {
  const app = await read("../src/App.jsx");
  assert.match(app, /if \(page !== "reels"\) return/);
  assert.match(app, /from\("nyx_project_assets"\)/);
  assert.match(app, /\.eq\("user_id", user\.id\)/);
  assert.match(app, /\.eq\("asset_type", "video"\)/);
  assert.match(app, /split\(";"\)\[0\]\.trim\(\)\.toLowerCase\(\)/);
  assert.match(app, /createSignedUrl\(asset\.storage_path, 3600\)/);
  assert.match(app, /<video[\s\S]*?controls[\s\S]*?playsInline/);
  assert.doesNotMatch(app, /The scrollable Reels feed and video creation features/);
});

test("Settings describes cloud studio storage accurately", async () => {
  const app = await read("../src/App.jsx");
  assert.match(app, /Studio conversations and project files are saved to your NYX account/);
});
