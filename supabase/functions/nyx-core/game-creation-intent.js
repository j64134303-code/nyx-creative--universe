const clean = value => String(value ?? "").replace(/[<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();

export function resolveExplicitGameCreation({ message = "", studioId = "", universalMode = false } = {}) {
  const brief = clean(message);
  if (!brief || (studioId !== "games" && universalMode !== true)) return null;

  const isNegated = /\b(?:do not|don't|dont|never|must not|should not)\s+(?:create|build|make|develop|generate|design)\b/i.test(brief);
  const isCapabilityQuestion = /^\s*(?:can|could|would|will|does|is|are)\b[\s\S]{0,180}\b(?:create|build|make|develop|generate|design)\b/i.test(brief)
    || /^\s*(?:how|when|why|what)\b[\s\S]{0,180}\b(?:create|build|make|develop|generate|design)\b/i.test(brief);
  const isDirectCreation = /\b(?:create|build|make|develop|generate|design)\b[\s\S]{0,300}\b(?:game|gameplay|playable|platformer|puzzle|rpg|adventure|racing|simulation|strategy|shooter|runner|sandbox|arcade)\b/i.test(brief);
  if (isNegated || isCapabilityQuestion || !isDirectCreation) return null;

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
