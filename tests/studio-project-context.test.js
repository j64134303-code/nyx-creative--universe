import test from "node:test";
import assert from "node:assert/strict";
import { selectProjectMemoryThreads, formatProjectMemoryThread } from "../src/studios/StudioProjectContext.js";

const conversations = [
  { id: "active", project_id: "project-a", studio_id: "music", updated_at: "2026-12-20T10:00:00Z" },
  { id: "same-project-film", project_id: "project-a", studio_id: "film", title: "Film story", updated_at: "2026-12-19T10:00:00Z" },
  { id: "same-project-audio", project_id: "project-a", studio_id: "audio", title: "Sound design", updated_at: "2026-12-18T10:00:00Z" },
  { id: "other-project", project_id: "project-b", studio_id: "music", title: "Unrelated music", updated_at: "2026-12-20T11:00:00Z" },
  { id: "unassigned", project_id: null, studio_id: "film", title: "Loose chat", updated_at: "2026-12-20T12:00:00Z" }
];

test("project memory excludes other projects, unassigned chats and the active thread", () => {
  const selected = selectProjectMemoryThreads(conversations, "project-a", "active");
  assert.deepEqual(selected.map(item => item.id), ["same-project-film", "same-project-audio"]);
});

test("project memory returns no threads when there is no active project", () => {
  assert.deepEqual(selectProjectMemoryThreads(conversations, null, "active"), []);
});

test("project memory is bounded and ordered newest first", () => {
  const selected = selectProjectMemoryThreads(conversations, "project-a", "active", 1);
  assert.equal(selected.length, 1);
  assert.equal(selected[0].id, "same-project-film");
});

test("project memory labels studio and conversation instead of merging chat threads", () => {
  const formatted = formatProjectMemoryThread(
    { title: "Film story", studio_id: "film", conversation_type: "task" },
    [{ role: "user", content: "Keep the main character's red coat consistent." }, { role: "assistant", content: "Saved as a project continuity decision." }]
  );
  assert.match(formatted, /CHAT: Film story/);
  assert.match(formatted, /STUDIO: film/);
  assert.match(formatted, /Creator: Keep the main character's red coat consistent\./);
  assert.match(formatted, /NYX: Saved as a project continuity decision\./);
});

test("project conversation lookup is explicitly scoped by the exact project id", async () => {
  const { readFile } = await import("node:fs/promises");
  const engine = await readFile(new URL("../src/studios/StudioEngine.js", import.meta.url), "utf8");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(engine, /export async function listProjectConversations\(\{ projectId \}\)/);
  assert.match(engine, /\.eq\("project_id", projectId\)/);
  assert.match(engine, /filter\(item => item\.project_id === projectId\)/);
  assert.match(engine, /export async function listUserProjects\(\)[\s\S]*?\.range\(offset, offset \+ pageSize - 1\)/);
  assert.match(engine, /export async function listStudioConversations\(\{ studioId \}\)[\s\S]*?\.range\(offset, offset \+ pageSize - 1\)/);
  assert.match(engine, /export async function listStudioMessages\(conversationId\)[\s\S]*?\.range\(offset, offset \+ pageSize - 1\)/);
  assert.match(workspace, /listProjectConversations\(\{ projectId: projectForRequest \}\)/);
  assert.match(workspace, /listProjectConversations\\(\\{ projectId \\}\\)[\\s\\S]*?setProjectConversations\\(items\\.filter\\(item => !isInternalTestConversation\\(item\\)\\)\\)/);
  assert.match(workspace, /PROJECT WORK · \{projectConversations\.length\}/);
  assert.match(workspace, /Loading work from all studios/);
  assert.match(workspace, /projectConversations\.map\(item =>/);
  assert.match(workspace, /selectProjectMemoryThreads\(projectThreads, projectForRequest, threadId, 8\)/);
  assert.match(workspace, /SAME-PROJECT MEMORY/);
});
