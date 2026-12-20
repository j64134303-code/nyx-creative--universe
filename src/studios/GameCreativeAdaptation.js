/**
 * NYX Creative Adaptation & Imagination genre.
 * Converts source material or an original imagined world into a game design brief.
 * This is an analysis/planning layer; it never claims a playable build exists by itself.
 */
const clean = (value, max = 12000) => String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);

export const GAME_ADAPTATION_SOURCE_TYPES = Object.freeze([
  "movie", "television-series", "song", "music-video", "documentary",
  "book-or-comic", "real-event-or-history", "personal-imagination", "dream",
  "photograph-or-artwork", "podcast-or-audio", "mixed-media", "original-world"
]);

export const GAME_ADAPTATION_DIRECTIONS = Object.freeze([
  "faithful-interactive-retelling", "expand-the-universe", "alternate-timeline",
  "play-as-a-character", "survive-the-world-and-its-rules", "investigate-and-discover",
  "rhythm-and-music-driven", "educational-simulation", "inspired-original-world",
  "creator-defined"
]);

const SOURCE_PATTERNS = [
  [/\b(movie|film|cinema|feature film|short film)\b/i, "movie"],
  [/\b(tv series|television series|series|show|episode|season)\b/i, "television-series"],
  [/\b(song|track|lyrics|music track|album)\b/i, "song"],
  [/\b(music video|video clip)\b/i, "music-video"],
  [/\b(documentary|docu.?series|real.?life investigation)\b/i, "documentary"],
  [/\b(book|novel|comic|manga|graphic novel)\b/i, "book-or-comic"],
  [/\b(documented event|historical event|history|true story|real event)\b/i, "real-event-or-history"],
  [/\b(dream|nightmare)\b/i, "dream"],
  [/\b(imagine|imagined|imagination|my own world|world i created|idea in my head|my fantasy)\b/i, "personal-imagination"],
  [/\b(photo|photograph|painting|artwork|illustration)\b/i, "photograph-or-artwork"],
  [/\b(podcast|audio story|radio drama)\b/i, "podcast-or-audio"]
];

export function inferGameAdaptation(input = {}) {
  const brief = clean(input.brief || input.prompt || input.description || input.idea);
  const explicit = clean(input.sourceType || input.adaptationType || "", 80).toLowerCase().replace(/[^a-z-]/g, "");
  const sourceType = GAME_ADAPTATION_SOURCE_TYPES.includes(explicit)
    ? explicit
    : (SOURCE_PATTERNS.find(([pattern]) => pattern.test(brief)) || [null, null])[1]
      || (input.sourceUniverse || input.adaptationSource ? "original-world" : "original-world");
  const sourceTitle = clean(input.sourceTitle || input.sourceUniverse || input.adaptationSource || "", 300);
  const directionText = [brief, input.adaptationDirection, input.gameplayIdea].map(value => clean(value, 3000)).join(" ");
  let direction = "creator-defined";
  if (/\b(survive|survival|escape|endure|follow its rules|monsters|creatures)\b/i.test(directionText)) direction = "survive-the-world-and-its-rules";
  else if (/\b(investigat|discover|uncover|documentary|learn about|reconstruct)\b/i.test(directionText)) direction = "investigate-and-discover";
  else if (/\b(rhythm|beat|dance|play along|music-driven)\b/i.test(directionText) || sourceType === "song") direction = "rhythm-and-music-driven";
  else if (/\b(alternate timeline|what if|different ending)\b/i.test(directionText)) direction = "alternate-timeline";
  else if (/\b(play as|become|take the role|take on the character)\b/i.test(directionText)) direction = "play-as-a-character";
  else if (/\b(expand|spin.?off|beyond the story|new chapter|same universe)\b/i.test(directionText)) direction = "expand-the-universe";
  else if (/\b(adapt|turn .* into|based on|faithful retelling)\b/i.test(directionText)) direction = "faithful-interactive-retelling";
  else if (sourceType === "personal-imagination" || sourceType === "dream") direction = "inspired-original-world";

  const rightsStatus = clean(input.rightsStatus || (["movie", "television-series", "song", "music-video", "book-or-comic"].includes(sourceType)
    ? "needs-rights-review"
    : "original-or-user-owned"), 80).toLowerCase();
  const sourceIsProtected = ["movie", "television-series", "song", "music-video", "book-or-comic"].includes(sourceType);
  return {
    enabled: sourceType !== "original-world" || Boolean(explicit || input.sourceUniverse || input.adaptationSource || sourceTitle),
    genre: "creative-adaptation-and-imagination",
    sourceType,
    sourceTitle: sourceTitle || null,
    sourceMaterial: clean(input.sourceMaterial || brief),
    direction: GAME_ADAPTATION_DIRECTIONS.includes(clean(input.adaptationDirection, 100).toLowerCase())
      ? clean(input.adaptationDirection, 100).toLowerCase()
      : direction,
    rightsStatus,
    rightsReviewRequired: sourceIsProtected && !["licensed", "creator-owned", "public-domain", "permission-granted"].includes(rightsStatus),
    creatorIntent: clean(input.gameplayIdea || input.adaptationIntent || brief),
    transformationRules: [
      "Identify the source's themes, tone, setting, key ideas and emotional arc.",
      "Translate those elements into player actions, choices, systems, objectives and consequences.",
      "Create a playable core loop rather than a passive retelling.",
      "Let the creator choose faithful adaptation, expanded universe, alternate timeline or an original inspired-by direction.",
      "Preserve the source's meaning without copying protected expression when adaptation rights are absent."
    ],
    productionNeeds: [
      "source analysis and reference map",
      "interactive game premise and player role",
      "world rules, characters and gameplay systems",
      "playable opening sequence or vertical slice",
      "player guide, credits and rights record"
    ]
  };
}

export function buildGameAdaptationPlan(adaptation = inferGameAdaptation()) {
  return [
    "# Creative adaptation & imagination plan",
    "- Source type: " + adaptation.sourceType,
    "- Source / reference: " + (adaptation.sourceTitle || "creator-supplied idea"),
    "- Adaptation direction: " + adaptation.direction,
    "- Rights status: " + adaptation.rightsStatus,
    "- Commercial release gate: " + (adaptation.rightsReviewRequired ? "HOLD use of protected names, characters, music, footage, dialogue, designs and story expression until rights are confirmed; build an original inspired-by version meanwhile." : "Proceed subject to normal asset, source and distribution checks."),
    "",
    "## Transform source into gameplay",
    ...adaptation.transformationRules.map((item, index) => (index + 1) + ". " + item),
    "",
    "## Required deliverables",
    ...adaptation.productionNeeds.map(item => "- [ ] " + item),
    "",
    "## Creator control",
    "The creator's intended feeling, themes and gameplay fantasy are the design authority. NYX should propose a complete interpretation, make reasonable production decisions, and preserve unusual ideas instead of forcing them into a preset genre."
  ].join("\n");
}
