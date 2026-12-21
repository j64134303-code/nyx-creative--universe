import test from "node:test";
import assert from "node:assert/strict";
import { resolveDeterministicConversationContinuation } from "../src/studios/StudioConversationIntent.js";

const brief = "Create Subway Escape: Night Shift as a fully playable 2D horror game. Build Level 1 in an abandoned underground subway with dark tunnels, flickering lights, a brass key, a hostile guard, a service baton and a locked emergency exit. Include mobile controls, health, combat, objectives and save/resume.";

test("short acknowledgement resumes the existing creator brief", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "Planning has started for Subway Escape: Night Shift Level 1." }
  ];
  for (const message of ["Ok", "Complete it", "Continue", "Go ahead"]) {
    const result = resolveDeterministicConversationContinuation({ message, history });
    assert.equal(result?.intent, "continue", message);
    assert.ok(result.confidence >= 0.8);
  }
});

test("continuation does not override a pending paid approval", () => {
  const videoBrief = "Create a 30-second short film video with a complete render and export.";
  const history = [
    { role: "user", content: videoBrief },
    { role: "assistant", content: "Planning has started." }
  ];
  assert.equal(resolveDeterministicConversationContinuation({
    message: "Ok", history, activeWorkflow: { hasPendingPaidApproval: true }
  }), null);
});

test("a fresh substantive creator brief is not classified as a continuation", () => {
  assert.equal(resolveDeterministicConversationContinuation({
    message: brief,
    history: [{ role: "assistant", content: "Hello. What would you like to create?" }]
  }), null);
});

test("a short acknowledgement without an earlier substantive brief is not a continuation", () => {
  assert.equal(resolveDeterministicConversationContinuation({
    message: "Ok",
    history: [{ role: "assistant", content: "What would you like to create?" }]
  }), null);
});

test("an unanswered creator brief is not treated as an already-started continuation", () => {
  assert.equal(resolveDeterministicConversationContinuation({
    message: "Ok",
    history: [{ role: "user", content: brief }]
  }), null);
});


test("a stale Film approval does not block continuation of a game brief", () => {
  const history = [
    { role: "user", content: brief },
    { role: "assistant", content: "Planning has started for Subway Escape: Night Shift Level 1." }
  ];
  const result = resolveDeterministicConversationContinuation({
    message: "Ok",
    history,
    activeWorkflow: { hasPendingPaidApproval: true, hasPendingVideoEstimate: true }
  });
  assert.equal(result?.intent, "continue");
});
