const DEFAULT_MOVEMENT_INSTRUCTIONS = "Move with the rounded on-screen movement controls or keyboard WASD/arrow keys.";
const DEFAULT_INTERACTION_INSTRUCTIONS = "Tap Interact or press Space/Enter to use items and solve puzzles.";
const DEFAULT_RESTART_INSTRUCTIONS = "Use Restart to start over.";

function hasMovementGuidance(value = "") {
  return /\b(?:move|movement|walk|navigate|steer)\b[\s\S]{0,80}\b(?:wasd|arrow|mouse|gamepad|controller|on-screen|touch)\b|\b(?:wasd|arrow|mouse|gamepad|controller|on-screen|touch)\b[\s\S]{0,80}\b(?:move|movement|walk|navigate|steer)\b/i.test(String(value || ""));
}

function hasInteractionGuidance(value = "") {
  return /\b(?:tap|press|click|use)\b[\s\S]{0,80}\b(?:interact|action|space|enter|e key|f key)\b|\b(?:interact|action)\b[\s\S]{0,80}\b(?:tap|press|click|space|enter|e key|f key)\b/i.test(String(value || ""));
}

function hasRestartGuidance(value = "") {
  return /\b(?:restart|start over|begin again)\b/i.test(String(value || ""));
}

/**
 * Merge creator/planner control notes with the minimum usable player guidance.
 * Generic control labels (for example "simple touch/keyboard" or "WASD, Space")
 * are evidence of a control scheme, not instructions a player can follow.
 */
export function buildGameControlInstructions({
  instructions = "",
  controls = "",
  requireSimpleControls = false,
  requirePlayerGuidance = false
} = {}) {
  const requireGuidance = requireSimpleControls || requirePlayerGuidance;
  const existing = String(instructions || "").trim();
  const controlText = Array.isArray(controls)
    ? controls.map(value => String(value || "").trim()).filter(Boolean).join(", ")
    : String(controls || "").trim();
  if (!controlText && !requireGuidance) return existing;

  const context = [existing, controlText].filter(Boolean).join(" ");
  const controlTextIsGuidance = /\b(?:move|movement|walk|navigate|steer|interact|action|tap|press|click|restart|start over|begin again)\b/i.test(controlText);
  const instructionParts = [];
  if (existing && controlText && controlText.toLowerCase().includes(existing.toLowerCase())) {
    instructionParts.push(controlText);
  } else {
    if (existing) instructionParts.push(existing);
    if (controlTextIsGuidance && controlText.toLowerCase() !== existing.toLowerCase()) instructionParts.push(controlText);
  }
  if (!hasMovementGuidance(context)) instructionParts.push(DEFAULT_MOVEMENT_INSTRUCTIONS);
  if (!hasInteractionGuidance(context)) instructionParts.push(DEFAULT_INTERACTION_INSTRUCTIONS);
  if (!hasRestartGuidance(context)) instructionParts.push(DEFAULT_RESTART_INSTRUCTIONS);
  return [...new Set(instructionParts.map(value => value.trim()).filter(Boolean))].join(" ");
}
