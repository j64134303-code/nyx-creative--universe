import test from "node:test";
import assert from "node:assert/strict";
import { buildGameControlInstructions } from "../src/studios/GameControlInstructions.js";

test("simple touch and keyboard controls retain planner movement guidance and add missing interaction and restart instructions", () => {
  const result = buildGameControlInstructions({
    instructions: "Move with the rounded on-screen movement controls or keyboard WASD/arrow keys.",
    controls: "simple touch/keyboard",
    requireSimpleControls: true
  });
  assert.match(result, /Move with the rounded on-screen movement controls or keyboard WASD\/arrow keys\./);
  assert.match(result, /Tap Interact or press Space\/Enter to use items and solve puzzles\./);
  assert.match(result, /Use Restart to start over\./);
  assert.doesNotMatch(result, /simple touch\/keyboard/i);
});

test("complete planner-authored controls are preserved without duplicated default guidance", () => {
  const complete = "Move with arrow buttons or WASD. Tap Interact or press Space/Enter to use items. Use Restart to start over.";
  const result = buildGameControlInstructions({
    instructions: complete,
    controls: "simple touch/keyboard",
    requireSimpleControls: true
  });
  assert.equal(result, complete);
});

test("control labels alone are not mistaken for actionable player instructions", () => {
  const result = buildGameControlInstructions({
    instructions: "",
    controls: ["WASD", "Space", "R"],
    requireSimpleControls: true
  });
  assert.match(result, /Move with the rounded on-screen movement controls or keyboard WASD\/arrow keys\./);
  assert.match(result, /Tap Interact or press Space\/Enter to use items and solve puzzles\./);
  assert.match(result, /Use Restart to start over\./);
  assert.doesNotMatch(result, /WASD, Space, R/);
});

test("existing instructions remain unchanged when simple controls were not requested", () => {
  const result = buildGameControlInstructions({
    instructions: "Use the left stick to move.",
    controls: "",
    requireSimpleControls: false
  });
  assert.equal(result, "Use the left stick to move.");
});

test("new game production always receives actionable movement, interaction and restart guidance", () => {
  const result = buildGameControlInstructions({
    instructions: "walk,collect three radio pieces,environmental puzzle,open lighthouse gate",
    controls: "",
    requirePlayerGuidance: true
  });
  assert.match(result, /Move with the rounded on-screen movement controls or keyboard WASD\/arrow keys\./);
  assert.match(result, /Tap Interact or press Space\/Enter to use items and solve puzzles\./);
  assert.match(result, /Use Restart to start over\./);
});
