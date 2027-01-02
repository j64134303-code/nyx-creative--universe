/**
 * Resolve ordinary conversational follow-ups locally before the AI planner.
 * Short acknowledgements continue the existing brief; progress questions stay
 * read-only. Neither should be mistaken for a new project or intake interview.
 */

/**
 * Keep the latest substantive creator brief alongside recent dialogue when
 * sending context to the server classifier. A plain last-ten-message window
 * can drop the brief after repeated short acknowledgements and cause NYX to
 * ask for the same concept again.
 */
export function buildConversationIntentHistory(history = [], recentLimit = 9) {
  const entries = (Array.isArray(history) ? history : []).filter(item =>
    ["user", "assistant"].includes(item?.role) &&
    typeof item.content === "string" &&
    !["sending", "failed"].includes(item.metadata?.deliveryStatus)
  );
  const recent = entries.slice(-Math.max(1, Number(recentLimit) || 9));
  const lastSubstantiveUser = [...entries].reverse().find(item =>
    item.role === "user" && item.content.trim().length >= 40
  );
  if (!lastSubstantiveUser || recent.includes(lastSubstantiveUser)) {
    return entries.slice(-(Math.max(1, Number(recentLimit) || 9) + 1));
  }
  return [lastSubstantiveUser, ...recent].slice(-(Math.max(2, Number(recentLimit) || 9) + 1));
}


/**
 * A substantive creation brief always starts a new task. Keep this decision
 * in one shared helper so the submit boundary and local intent resolver cannot
 * drift apart or use differently escaped regular expressions.
 */
export function isSubstantiveNewCreationRequest(message = "") {
  const current = String(message || "").trim();
  if (current.length < 80) return false;
  const explicitSavedProductionRequest =
    /\b(?:resume|recover|continue|pick\s+up)\s+(?:(?:with|on)\s+)?(?:(?:the|my|our)\s+)?(?:existing|saved|earlier|previous|original)\b[\s\S]{0,120}\b(?:production(?:\s+run)?|prototype|game|project|test|work|creation|build|recovery)\b/i.test(current);
  return /\b(?:create|build|make|develop)\b/i.test(current) &&
    /\b(?:game|gameplay|project|film|video|song|track|book|story|campaign|animation)\b/i.test(current) &&
    /\b(?:now|please|called|named|titled|build|create|make|develop)\b/i.test(current) &&
    !explicitSavedProductionRequest;
}

/**
 * Build a registered Games operation when the creator clearly requested a
 * game but the AI planner returned no executable game work order.
 */
export function buildDeterministicGameCreationOperation(message = "", {
  studioId = "",
  universalMode = false
} = {}) {
  if (studioId !== "games" && universalMode !== true) return null;
  const brief = String(message || "").trim();
  if (brief.length < 30 || !/\b(?:create|build|make|develop)\b[\s\S]{0,240}\b(?:game|gameplay|playable)\b/i.test(brief)) return null;
  if (/\b(?:do not|don't|dont|never)\s+(?:create|build|make|develop)\b/i.test(brief)) return null;
  const named = brief.match(/^\s*(?:please\s+)?(?:create|build|make|develop)\s+(.{2,100}?)\s+(?:as|into|with|including)\b/i);
  const called = brief.match(/\b(?:called|named|titled)\s+["“']?([^"”'.,!?]{2,100})/i);
  const title = String(named?.[1] || called?.[1] || "").trim().replace(/[.\s]+$/, "");
  return {
    studioId: "games",
    operation: "create_game",
    parameters: {
      ...(title ? { title } : {}),
      brief,
      prompt: brief,
      originalBrief: brief,
      gameMode: "custom",
      mode: "custom",
      genre: /\badventure\b/i.test(brief) ? "adventure" : "custom",
      controls: "Move with the on-screen arrow buttons or keyboard WASD/arrow keys. Tap Interact or press Space/Enter to use items and solve puzzles. Use Restart to start over.",
      controlScheme: "touch-and-keyboard",
      targetPlatforms: ["browser"],
      requires3D: /\b3d\b/i.test(brief) && !/\b2d\b/i.test(brief),
      creatorDirected: true
    },
    dependsOn: []
  };
}

export function resolveDeterministicConversationContinuation({
  message = "",
  history = [],
  activeWorkflow = {}
} = {}) {
  const current = String(message || "").trim();
  if (!current) return null;

  const normalized = current.toLowerCase().replace(/[.!?]+$/g, "").trim();
  const entries = Array.isArray(history) ? history : [];
  const latestAssistantText = String([...entries].reverse().find(item => item?.role === "assistant")?.content || "");
  const assistantAskedForPaidApproval =
    activeWorkflow.hasPendingPaidApproval === true &&
    /\b(?:approve|approval|authorize|authorization|estimate|cost|price|paid generation)\b/i.test(latestAssistantText);
  const explicitPaidApproval =
    assistantAskedForPaidApproval &&
    /^(?:approve|approved|i approve(?: the estimate)?|yes(?:,)? approve(?: it| the estimate)?|yes(?:,)? go ahead|yes(?:,)? please proceed|go ahead with (?:the )?(?:paid )?(?:generation|render|video)|proceed with (?:the )?(?:paid )?(?:generation|render|video))$/i.test(normalized);
  if (explicitPaidApproval) {
    return {
      intent: "approve",
      confidence: 0.99,
      reason: "The creator explicitly approved the pending paid generation after NYX presented its estimate and requested approval."
    };
  }
  const acknowledgement =
    /^(?:ok|okay|yes please|yes,? go ahead|yeah,? go ahead|please go ahead|go ahead|please proceed|proceed|continue|carry on|keep going|keep working|resume|do it|do that|complete it|finish it|finish the job|complete the job|continue it|continue working|build it|make it happen|start it|go on|let's do it|lets do it)$/i.test(normalized) ||
    /^(?:please\s+)?(?:proceed|continue|resume|recover|finish|complete)\s+with\s+(?:the\s+)?(?:earlier|existing|same|saved)\s+subway\s+escape\s+(?:recovery|production|game|run)$/i.test(normalized) ||
    /^(?:(?:ok|okay|yes|yeah|please)\s+)*(?:proceed|continue|resume|retry|run|start)\s+(?:with\s+)?(?:the\s+)?(?:earlier\s+|existing\s+|same\s+)?(?:subway\s+escape(?:\s*:\s*night\s+shift)?\s+)?(?:test|game|production|run)$/i.test(normalized) ||
    /^(?:(?:ok|okay|yes|yeah)\s+)?(?:the\s+)?(?:earlier|existing|previous)\s+(?:subway\s+escape(?:\s*:\s*night\s+shift)?\s+)?(?:test|game|production|run)$/i.test(normalized);
  const explicitEarlierGameReference = /^(?:the\s+)?(?:earlier|previous|existing)\s+(?:subway\s+escape(?:\s*:\s*night\s+shift)?\s+)?(?:subway\s+)?game$/i.test(normalized) || /^(?:the\s+)?earlier\s+subway\s+game$/i.test(normalized);
  const explicitCreateAfterOffer = /^(?:then|now|please)?\s*(?:create|build|make)\s+(?:it|the game|that game)$/i.test(normalized);
  const statusQuestion =
    /^(?:are you working(?: on it)?|are you still working(?: on it)?|is it working|is it still running|what(?:'s| is) happening|any updates?|what(?:'s| is) the status|how(?:'s| is) it going|how far (?:are you|have you) got|did you finish(?: it)?|have you made (?:the|this|that) game|is it done)$/i.test(normalized);
  // Explicit recovery language is studio- and project-agnostic. The saved
  // ledger, not a hard-coded project name or the currently loaded chat window,
  // is authoritative for locating the original brief and production run.
  // Treat recovery as an explicit relationship between an action and a
  // saved/existing target. Do not combine unrelated words across a new brief:
  // e.g. "pause, resume, restart ... saved progress" describes game features,
  // not a request to resume an old production.
  const explicitSavedProductionRequest =
    /\b(?:resume|recover|continue|pick\s+up)\s+(?:(?:with|on)\s+)?(?:(?:the|my|our)\s+)?(?:existing|saved|earlier|previous|original)\b[\s\S]{0,120}\b(?:production(?:\s+run)?|prototype|game|project|test|work|creation|build|recovery)\b/i.test(normalized);
  // New creation always takes precedence over stale history or active project state.
  if (isSubstantiveNewCreationRequest(current)) return null;
  if (!acknowledgement && !statusQuestion && !explicitEarlierGameReference && !explicitCreateAfterOffer && !explicitSavedProductionRequest) return null;

  const hasEarlierSubwayContext = entries.some(item =>
    ["user", "assistant"].includes(item?.role) &&
    typeof item.content === "string" &&
    /\bsubway\s+escape\b/i.test(item.content) &&
    /\b(?:recovery|production|prototype|game|earlier|existing|saved|continuing)\b/i.test(item.content)
  );
  const assistantPreviouslyOfferedGameCreation =
    /\b(?:i can|i could|i am ready to|i’m ready to)\b[\s\S]{0,180}\b(?:start\s+creating|create|build)\b/i.test(latestAssistantText) &&
    /\bif\s+you(?:['’]d|\s+would)?\s+like\b/i.test(latestAssistantText);
  // A named recovery request is enough to search saved runs. The original
  // brief may live in Project Files / the production snapshot rather than the
  // currently loaded chat window, so do not require it to be repeated here.
  if (explicitSavedProductionRequest) {
    return {
      intent: "continue",
      confidence: 0.99,
      reason: "The creator explicitly requested recovery of an existing saved production; resolve its saved run and original brief."
    };
  }
  if (statusQuestion && hasEarlierSubwayContext) {
    return {
      intent: "question",
      confidence: 0.99,
      reason: "A status question refers to the earlier Subway Escape production; answer from its saved run and artifacts without starting work."
    };
  }
  if (explicitEarlierGameReference && hasEarlierSubwayContext) {
    return {
      intent: "continue",
      confidence: 0.99,
      reason: "The creator referred back to the already identified Subway Escape game; recover its saved run instead of starting a new intake."
    };
  }
  if (explicitCreateAfterOffer && assistantPreviouslyOfferedGameCreation && hasEarlierSubwayContext) {
    return {
      intent: "continue",
      confidence: 0.99,
      reason: "The creator accepted NYX's offer to create the previously named Subway Escape game; recover its saved brief and run."
    };
  }

  const isCompleteGameBrief = value =>
    /\b(?:game|gameplay)\b/i.test(value) &&
    /\b(?:horror|platformer|adventure|puzzle|rpg|simulation|action)\b/i.test(value) &&
    /\b(?:level|stage|world|station|forest|city|dungeon|subway|space)\b/i.test(value) &&
    /\b(?:mobile|android|keyboard|controls|health|combat|enemy|guard|save|resume|objective|mission)\b/i.test(value) &&
    /\b(?:create|build|make|develop)\b/i.test(value);
  let lastBriefIndex = -1;
  let lastBrief = "";
  let latestSubstantiveIndex = -1;
  for (let index = 0; index < entries.length; index += 1) {
    const item = entries[index];
    if (item?.role !== "user" || typeof item.content !== "string") continue;
    const content = item.content.trim();
    if (content.length < 40 ||
        ["sending", "failed"].includes(item.metadata?.deliveryStatus)) continue;
    latestSubstantiveIndex = index;
    lastBriefIndex = index;
    lastBrief = content;
  }
  // A recovery instruction such as "proceed with the earlier Subway Escape
  // recovery" is substantive, but it is not the original game brief. Retain
  // that earlier complete brief when every later substantive user message
  // still points to the same Subway Escape task; do not let a recovery summary
  // erase the mechanics that the Game Studio needs to execute.
  if (!isCompleteGameBrief(lastBrief)) {
    const earlierGameBrief = [...entries].map((item, index) => ({ item, index })).reverse().find(({ item }) =>
      item?.role === "user" && typeof item.content === "string" &&
      !["sending", "failed"].includes(item.metadata?.deliveryStatus) &&
      isCompleteGameBrief(item.content.trim())
    );
    if (earlierGameBrief) {
      const interveningSubstantive = entries.slice(earlierGameBrief.index + 1, latestSubstantiveIndex + 1)
        .filter(item => item?.role === "user" && typeof item.content === "string" &&
          item.content.trim().length >= 40 &&
          !["sending", "failed"].includes(item.metadata?.deliveryStatus));
      const sameGameContext = interveningSubstantive.every(item =>
        /\bsubway\s+escape\b/i.test(item.content) ||
        /\b(?:same|earlier|existing)\s+(?:saved\s+)?game\b/i.test(item.content)
      );
      if (sameGameContext) {
        lastBriefIndex = earlierGameBrief.index;
        lastBrief = earlierGameBrief.item.content.trim();
      }
    }
  }
  if (lastBriefIndex < 0 || !lastBrief) return null;

  // A stale Film approval must not block a clearly different active brief
  // (for example, a game request entered after leaving Film production).
  // Only preserve the approval gate when the latest substantive brief is
  // itself asking for a video/film render.
  const isGameBrief = /\b(?:game|gameplay|platformer|horror|subway|level|player|enemy|guard|combat|boss|mobile controls)\b/i.test(lastBrief);
  const isVideoBrief = /\b(?:video|film|short film|reel|music video|render|export)\b/i.test(lastBrief);
  if (!isGameBrief && (
    activeWorkflow.hasPendingPaidApproval === true ||
    activeWorkflow.hasPendingVideoEstimate === true
  ) && isVideoBrief) return null;

  // There must be a response after the brief. If the creator supplied the
  // brief as the current message, it is a new request, not a continuation.
  const assistantReplies = entries.slice(lastBriefIndex + 1).filter(item =>
    item?.role === "assistant" &&
    !["sending", "failed"].includes(item.metadata?.deliveryStatus)
  );
  const lastAssistantReply = assistantReplies.at(-1);
  if (!lastAssistantReply) return null;
  const assistantText = String(lastAssistantReply.content || "").trim();
  const assistantOfferedGameCreation = /\b(?:i can|i could|i am ready to|i’m ready to)\b[\s\S]{0,180}\b(?:start\s+creating|create|build)\b/i.test(assistantText) && /\bif\s+you(?:['’]d|\s+would)?\s+like\b/i.test(assistantText);
  // A complete game brief must not be sent back through generic intake just
  // because the planner asks for a "core idea", genre, setting or key features
  // that the creator has already supplied.
  const completeGameBrief =
    /\b(?:game|gameplay)\b/i.test(lastBrief) &&
    /\b(?:horror|platformer|adventure|puzzle|rpg|simulation|action)\b/i.test(lastBrief) &&
    /\b(?:level|stage|world|station|forest|city|dungeon|subway|space)\b/i.test(lastBrief) &&
    /\b(?:mobile|android|keyboard|controls|health|combat|enemy|guard|save|resume|objective|mission)\b/i.test(lastBrief) &&
    /\b(?:create|build|make|develop)\b/i.test(lastBrief);
  // "Then create it" is only a continuation when it accepts an actual offer
  // to build the same complete brief. Never let that short phrase attach to a
  // different, newer project or an unrelated assistant question.
  if (explicitCreateAfterOffer && (!completeGameBrief || !assistantOfferedGameCreation)) return null;
  const assistantAskedToProceed = /\b(?:shall i|should i|would you like me to|do you want me to)\b[\s\S]{0,70}\b(?:proceed|continue|start|build|create|finish|resume)\b/i.test(assistantText);
  const genericBriefIntakeQuestion = /\b(?:core idea|theme|genre|setting|key mechanics|source inspiration|target platform|brief description|game concept|what would you like to create|what would you like to create or discuss|what(?: would|['’]d) you like to create or discuss|let me know what(?: you would| you['’]d) like to create or discuss|ready to start|whenever you provide more details|what game would you like)\b/i.test(assistantText);
  const assistantAskedForDetails = /\b(?:which|what kind|what type|tell me|please specify|could you|choose|select|what would you like|what do you want|provide more details|share more details)\b/i.test(assistantText) ||
    (assistantText.endsWith("?") && !assistantAskedToProceed);
  // A complete game brief is authoritative. Even if a previous model reply
  // mistakenly asks for the concept again, comments that the acknowledgement
  // is "not actionable", or requests optional preferences, do not send the
  // creator back into intake. The game studio must continue with sensible
  // defaults and the exact brief already supplied.
  if (assistantAskedForDetails && acknowledgement && !completeGameBrief) return null;
  if (completeGameBrief && explicitEarlierGameReference) {
    return {
      intent: "continue",
      confidence: 0.99,
      reason: "The creator explicitly referred back to the earlier complete Subway Escape game after NYX incorrectly requested a new brief."
    };
  }
  if (completeGameBrief && explicitCreateAfterOffer && assistantOfferedGameCreation) {
    return {
      intent: "continue",
      confidence: 0.99,
      reason: "The creator accepted NYX's offer to create the already-described game; continue the original brief."
    };
  }

  const genericAcknowledgement = /^(?:ok|okay|yes please)$/i.test(normalized);
  const assistantIndicatesWork = /\b(?:planning (?:has )?started|planning the creation|planning level|work(?:ing)? (?:has )?started|production (?:has )?started|proceeding with (?:the )?(?:test|work|task|creation)|i(?:'m| am) working on|i(?:'ll| will) continue|continuing the existing|resuming the saved|resuming your|the next stage|run is underway|production is underway|i have started)\b/i.test(assistantText);
  if (genericAcknowledgement && !assistantIndicatesWork && !assistantAskedToProceed &&
      !completeGameBrief) return null;

  if (statusQuestion) {
    return {
      intent: "question",
      confidence: 0.99,
      reason: "A progress question follows an existing creator brief; answer conversationally without starting or restarting production."
    };
  }

  return {
    intent: "continue",
    confidence: 0.99,
    reason: "A conversational acknowledgement follows a substantive creator brief and an assistant response in the same conversation."
  };
}
