import test from "node:test";
import assert from "node:assert/strict";
import { createNoActionConversationEnvelope, isExplicitNoActionFixedReply } from "../supabase/functions/nyx-core/chat-routing.js";

test("only explicit fixed replies that forbid project and studio work use the no-action route", () => {
  const readinessPrompt = "Provider check only. Do not create, execute, or save a project. Do not start any studio operation. Reply READY if the AI planner is available.";
  assert.equal(isExplicitNoActionFixedReply(readinessPrompt), true);
  assert.equal(isExplicitNoActionFixedReply("Can you create a professional horror game?"), false);
  assert.equal(isExplicitNoActionFixedReply("Reply READY and create a new project."), false);
  assert.equal(isExplicitNoActionFixedReply("Reply READY."), false);
});

test("no-action envelope carries a provider reply but never schedules studio work or deliverables", () => {
  const envelope = createNoActionConversationEnvelope({ response: "READY", leadStudio: "games" });
  assert.equal(envelope.response, "READY");
  assert.equal(envelope.executionPlan.contractVersion, 3);
  assert.equal(envelope.executionPlan.mode, "conversation");
  assert.equal(envelope.executionPlan.leadStudio, "games");
  assert.deepEqual(envelope.executionPlan.operations, []);
  assert.deepEqual(envelope.executionPlan.supportingStudios, []);
  assert.deepEqual(envelope.deliverables, []);
  assert.deepEqual(envelope.sources, []);
  assert.equal(envelope.memoryUpdate, null);
  assert.equal(envelope.projectCanon, null);
});
