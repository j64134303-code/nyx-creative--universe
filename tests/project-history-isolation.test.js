import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workspace = readFileSync(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");

test("opening a studio from the directory starts a clean project rather than reusing the last project", () => {
  const start = app.indexOf("const openStudioWorkspace = (studio) => {");
  const end = app.indexOf("\n  const openSavedStudioConversation", start);
  assert.ok(start >= 0 && end > start, "studio entry handler must exist");
  assert.match(app.slice(start, end), /setWorkspaceNewProject\(true\)/);
});

test("chat-only studio workspaces keep the History and Projects menu accessible", () => {
  assert.doesNotMatch(workspace, /nyx-chat-only \.nyx-history-toggle[\s\S]{0,100}display:\s*none/);
  assert.match(workspace, /className="nyx-history-toggle"/);
});

test("Film never guesses the active project from whichever project has the most media", () => {
  assert.doesNotMatch(workspace, /bestMediaProject/);
  assert.match(workspace, /const selectedProject = visibleProjects\.find\(item => item\.id === savedProjectId\)/);
});

test("opening a studio does not silently load the most recent conversation", () => {
  assert.doesNotMatch(workspace, /const selected = available\[0\]/);
  assert.ok(workspace.includes("Existing work is reopened") && workspace.includes("only when the creator chooses it from History/Projects"));
});

test("opening a saved conversation clears prior project production state and restores its own project", () => {
  const start = workspace.indexOf("async function openThread(row)");
  const end = workspace.indexOf("\n  async function handleCreateProject", start);
  assert.ok(start >= 0 && end > start, "saved conversation handler must exist");
  const handler = workspace.slice(start, end);
  for (const expected of [
    "setProjectAssets([])",
    "setStudioExecution(null)",
    "setFilmEditCommand(null)",
    "setFilmRenderedVideo(null)",
    "setFilmVideoRequest(null)",
    "setProjectId(row.project_id || \"\")",
    "setMessages(history)"
  ]) assert.ok(handler.includes(expected), "missing isolation reset: " + expected);
});

test("selecting a different project clears the previous chat and in-flight film state", () => {
  const projectButton = workspace.indexOf('className={`nyx-history-item ${item.id === projectId ? "active" : ""}`}');
  const start = workspace.lastIndexOf("onClick={() => {", projectButton);
  const end = workspace.indexOf("</button>", projectButton);
  const handler = workspace.slice(start, end);
  for (const expected of [
    "setActiveConversationId(null)",
    "setMessages([])",
    "setProjectAssets([])",
    "setStudioExecution(null)",
    "setFilmEditCommand(null)",
    "setProjectId(item.id)"
  ]) assert.ok(handler.includes(expected), "missing project-switch reset: " + expected);
});

test("legacy one-time resets restore saved projects and conversations instead of hiding them", () => {
  assert.match(workspace, /Older builds hid every existing project[\s\S]*localStorage\.removeItem\("nyx-app-project-reset-v1"\)/);
  assert.match(workspace, /A previous one-time reset hid all existing conversations[\s\S]*localStorage\.removeItem\(historyResetKey\)/);
  assert.doesNotMatch(workspace, /hideIdsInApp\(APP_HIDDEN_PROJECTS_KEY, items\.map/);
  assert.doesNotMatch(workspace, /hideIdsInApp\(APP_HIDDEN_HISTORY_KEY, rows\.map/);
});

test("creating a new project clears the previous project's production state", () => {
  const start = workspace.indexOf("async function handleCreateProject()");
  const end = workspace.indexOf("\n  async function handleRenameThread", start);
  assert.ok(start >= 0 && end > start, "new project handler must exist");
  const handler = workspace.slice(start, end);
  for (const expected of [
    "clearStudioExecutionTimeout()",
    "studioExecutionQueueRef.current = null",
    "filmVideoQueueAssetsRef.current = {}",
    "setStudioExecution(null)",
    "setFilmEditCommand(null)",
    "setFilmRenderedVideo(null)",
    "setFilmVideoRequest(null)",
    "setProjectAssets([])",
    "setActiveConversationId(null)",
    "setMessages([])",
    "setProjectId(project.id)"
  ]) assert.ok(handler.includes(expected), "missing new-project reset: " + expected);
});
