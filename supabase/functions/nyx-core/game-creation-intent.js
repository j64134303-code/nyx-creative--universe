const clean = value => String(value ?? "").replace(/[<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();

export function resolveExplicitGameCreation({ message = "", studioId = "", universalMode = false } = {}) {
  const brief = clean(message);
  if (!brief || (studioId !== "games" && universalMode !== true)) return null;

  const isNegated = /\b(?:do not|don't|dont|never|must not|should not)\s+(?:create|build|make|develop|generate|design)\b/i.test(brief);
  const politeRequestQuestion = /^\s*(?:can|could|would)\s+you\b[\s\S]{0,180}\b(?:for me|for us|make me|build me|create me|please|now|right now|today)\b/i.test(brief);
  const isCapabilityQuestion = (/^\s*(?:can|could|would|will|does|is|are)\b[\s\S]{0,180}\b(?:create|build|make|develop|generate|design)\b/i.test(brief)
    || /^\s*(?:how|when|why|what)\b[\s\S]{0,180}\b(?:create|build|make|develop|generate|design)\b/i.test(brief)) && !politeRequestQuestion;
  const gameAction = /^\s*(?:please\s+)?(?:(?:i want|i'd like|i would like)\s+to|i want you to|(?:can|could|would)\s+you)?\s*(?:create|build|make|develop|generate|design)\b/i.test(brief);
  const explicitGameTarget =
    /^\s*(?:please\s+)?(?:(?:i want|i'd like|i would like)\s+to|i want you to|(?:can|could|would)\s+you)?\s*(?:create|build|make|develop|generate|design)\s+(?:me\s+)?(?:a|an|the|my|our)?\s*(?:[\w'’-]+\s+){0,6}(?:game|platformer|puzzle|rpg|adventure|racing|simulation|strategy|shooter|runner|sandbox|arcade)\b/i.test(brief) ||
    /^\s*(?:please\s+)?(?:(?:i want|i'd like|i would like)\s+to|i want you to|(?:can|could|would)\s+you)?\s*(?:create|build|make|develop|generate|design)\s+.{2,100}?\s+as\s+(?:a|an)\s+.{0,160}\bgame\b/i.test(brief);
    /^\s*(?:please\s+)?(?:(?:i want|i'd like|i would like)\s+to|i want you to)?\s*(?:create|build|make|develop|generate|design)\s+(?:me\s+)?(?:a|an|the|my|our)?\s*(?:[\w'’-]+\s+){0,6}(?:game|platformer|puzzle|rpg|adventure|racing|simulation|strategy|shooter|runner|sandbox|arcade)\b/i.test(brief) ||
    /^\s*(?:please\s+)?(?:(?:i want|i'd like|i would like)\s+to|i want you to)?\s*(?:create|build|make|develop|generate|design)\s+.{2,100}?\s+as\s+(?:a|an)\s+.{0,160}\bgame\b/i.test(brief);
    /^\s*(?:please\s+)?(?:i want you to\s+)?(?:create|build|make|develop|generate|design)\s+(?:me\s+)?(?:a|an|the|my|our)?\s*(?:playable\s+)?(?:game|platformer|puzzle(?:\s+game)?|rpg|adventure\s+game|racing\s+game|simulation\s+game|strategy\s+game|shooter|runner|sandbox\s+game|arcade\s+game)\b/i.test(brief) ||
    /^\s*(?:please\s+)?(?:i want you to\s+)?(?:create|build|make|develop|generate|design)\s+.{2,100}?\s+as\s+(?:a|an)\s+.{0,160}\bgame\b/i.test(brief);
  const isSupportingGameAssetRequest = /\b(?:soundtrack|game music|theme music|character|asset|assets|level|map|world|script|story|trailer|logo|cover|guide|document|concept art)\b[\s\S]{0,80}\bfor\s+(?:the\s+)?game\b/i.test(brief)
    || /\bgame\s+(?:soundtrack|music|theme|assets?|character|logo|trailer|guide|document|concept|idea|plan|pitch|design|level|map)\b/i.test(brief);
  if (isNegated || isCapabilityQuestion || !gameAction || !explicitGameTarget || isSupportingGameAssetRequest) return null;

  const namedGame = brief.match(/^\s*(?:please\s+)?(?:create|build|make|develop|generate|design)\s+(?:a\s+)?(.{2,100}?)\s+(?:as|into|with|including)\b/i);
  const calledGame = brief.match(/\b(?:called|named|titled)\s+["“']?([^"”'.,!?]{2,100})/i);
  const title = clean(namedGame?.[1] || calledGame?.[1] || "").replace(/[.\s]+$/, "");
  const is25D = /\b2\.5d\b|\bisometric\b|\bdepth[- ]layered\b|\b2d with depth\b/i.test(brief);
  const is3D = !is25D && /\b(?:3d|three[- ]dimensional|first[- ]person|third[- ]person|open[- ]world)\b/i.test(brief);
  const wantsMobileOrDesktop = /\b(?:phone|phones|mobile|android|computer|computers|desktop|cross[- ]platform)\b/i.test(brief);

  return {
    parameters: {
      ...(title ? { title } : {}),
      brief,
      prompt: brief,
      originalBrief: brief,
      gameMode: "custom",
      mode: "custom",
      genre: "custom",
      targetPlatforms: ["browser"],
      enginePreference: "html5",
      platforms: wantsMobileOrDesktop ? ["mobile", "desktop"] : ["browser"],
      requires3D: is3D,
      dimension: is25D ? "2.5d" : is3D ? "3d" : "2d",
      ...(is25D ? { dimensions: ["2d", "2.5d"] } : {}),
      creatorDirected: true
    }
  };
}


/**
 * Offline-safe planner fallback for explicit game creation. It creates only
 * the canonical Games work order; it never claims that a game was built.
 */
export function createLocalGamePlannerResult({
  message = "",
  studioId = "",
  universalMode = false,
  contractVersion = 3
} = {}) {
  const intent = resolveExplicitGameCreation({ message, studioId, universalMode });
  if (!intent) return null;

  const response = "AI planning providers are unavailable. NYX used its local Games request planner to preserve your brief and dispatch the creation work order. The game will only be marked finished after a real build is saved and gameplay verification passes.";
  return {
    parsed: {
      response,
      summary: response,
      deliverables: [],
      sources: [],
      followUpQuestion: null,
      productionStatus: "preparing",
      memoryUpdate: null,
      projectCanon: null,
      executionPlan: {
        contractVersion,
        mode: "create",
        leadStudio: "games",
        supportingStudios: [],
        preserveExistingAssets: true,
        researchRequired: false,
        operations: [{
          studioId: "games",
          operation: "create_game",
          parameters: intent.parameters,
          dependsOn: []
        }],
        clarification: null
      }
    },
    provider: "local",
    model: "nyx-local-explicit-game-router-v1"
  };
}
