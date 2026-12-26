/**
 * Offline-safe routing for an explicit Game Creation request.
 *
 * This does not generate game content or claim completion. It only creates
 * the canonical, versioned work order consumed by the registered Game Studio
 * executor, preserving the creator's complete original brief.
 */
export function buildRegisteredGameCreationFallback({
  context = {},
  orchestration = {},
  productionContractVersion = 4,
  gameEngineContractVersion = 4
} = {}) {
  const studioId = String(context.studio?.id || "");
  const selectedStudios = Array.isArray(orchestration.selectedStudios)
    ? orchestration.selectedStudios
    : [];
  const gameStudioSelected = studioId === "games" ||
    (context.universalMode === true &&
      selectedStudios.includes("games") &&
      orchestration.leadStudio === "games");
  if (!gameStudioSelected) return null;

  const message = String(context.message || "").trim();
  const politeCreationRequest = /^(?:can|could|would)\s+you\s+(?:please\s+)?(?:create|build|make|develop|prototype|generate)\b/i.test(message);
  const explicitCreationIntent = politeCreationRequest ||
    /^(?:please\s+)?(?:create|build|make|develop|prototype|generate)\b/i.test(message) ||
    /\b(?:i want|i need|please)\b.{0,100}\b(?:create|build|make|develop|prototype|generate)\b/i.test(message);
  const explicitGameOutcome = /\b(playable|video game|game)\b/i.test(message);
  const conceptOnly = /\b(concept|blueprint|outline|design document|game plan)\b/i.test(message) &&
    !/\b(playable|fully playable|finished game)\b/i.test(message);
  const capabilityQuestion = (!politeCreationRequest && /^(?:can|could|would|will|do|does|is|are|how|what)\b/i.test(message)) ||
    /\b(?:are you able to|how do i)\b/i.test(message);
  if (!explicitCreationIntent || !explicitGameOutcome || conceptOnly || capabilityQuestion) return null;

  const requires3D = /\b(3d|third[- ]person|first[- ]person|open[- ]world)\b/i.test(message);
  const requestsBrowser = /\b(browser|webgl|web browser|desktop browsers)\b/i.test(message);
  const explicitlyNativeTarget = /\b(apk|native android|native ios|windows executable|desktop app|steam build)\b/i.test(message);
  if (explicitlyNativeTarget && !requestsBrowser) return null;

  const titleMatch = message.match(/^(?:(?:can|could|would)\s+you\s+(?:please\s+)?|please\s+)?(?:create|build|make|develop|prototype|generate)\s+(.+?)\s+as\s+(?:a|an)\b/i);
  const title = titleMatch?.[1]?.replace(/[.!?]+$/, "").trim().slice(0, 140) || "Creator's Game";
  const targetPlatforms = ["browser"];
  return {
    response: "NYX has accepted the creator's original game brief and is routing it to the registered Game Studio executor. The game is not complete until its build and required playtests pass.",
    summary: "Start Game Studio creation from the creator's original brief.",
    deliverables: [],
    sources: [],
    followUpQuestion: null,
    productionStatus: "preparing",
    memoryUpdate: null,
    projectCanon: null,
    executionPlan: {
      contractVersion: productionContractVersion,
      mode: "create",
      leadStudio: "games",
      supportingStudios: [],
      preserveExistingAssets: false,
      researchRequired: false,
      operations: [{
        studioId: "games",
        operation: "create_game",
        parameters: {
          title,
          gameEngineContractVersion,
          brief: message,
          prompt: message,
          instructions: message,
          requires3D,
          targetPlatforms,
          platforms: targetPlatforms,
          enginePreference: requires3D ? "webgl-3d" : "html5-2d",
          dimension: requires3D ? "3d" : "2d",
          gameDimension: requires3D ? "3d" : "2d"
        },
        dependsOn: []
      }],
      clarification: null
    }
  };
}
