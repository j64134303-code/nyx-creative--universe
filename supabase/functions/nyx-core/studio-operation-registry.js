/**
 * Canonical NYX studio operation registry.
 *
 * This is the single source of truth consumed by the browser execution router
 * and NYX CORE planner validator. Keep natural-language aliases here too so
 * planner wording can never silently drift away from real executors.
 */
export const STUDIO_OPERATION_REGISTRY = Object.freeze({
  film: {
    operations: ["create_timeline", "render_video", "generate_video", "edit_timeline", "develop_script", "create_storyboard", "create_document"],
    aliases: { writescreenplay: "develop_script", createscreenplay: "develop_script", qualitycheck: "quality_check", assembletimeline: "create_timeline", editvideo: "render_video", createfilm: "create_timeline", makevideo: "create_timeline", shotlist: "create_storyboard" }
  },
  music: {
    operations: ["create_beat", "produce_song", "write_song", "create_lyrics", "create_document"],
    aliases: { createsong: "produce_song", producesong: "produce_song", makesong: "produce_song", generatesong: "produce_song", completesong: "produce_song", fullsong: "produce_song", singablesong: "produce_song", composemusic: "create_beat", createmusic: "create_beat", producemusic: "create_beat", composeinstrumental: "create_beat", createinstrumental: "create_beat", composeinstrument: "create_beat", createinstrument: "create_beat", composeandrenderinstrumental: "create_beat", composeandrendertrack: "create_beat", composeandrender: "create_beat", renderinstrumental: "create_beat", createinstrumentaltrack: "create_beat", composeinstrumentaltrack: "create_beat", composetrack: "create_beat", createtrack: "create_beat", arrange: "create_beat", arrangemusic: "create_beat", createarrangement: "create_beat", makebeat: "create_beat", producebeat: "create_beat", generatebeat: "create_beat", composebeat: "create_beat", createmusicalarrangement: "create_beat" }
  },
  books: {
    operations: ["write_book", "write_chapter", "create_outline", "format_ebook", "revise_manuscript", "edit_manuscript", "create_cover_brief", "create_document"],
    aliases: { writestory: "write_book", writebook: "write_book", writetext: "write_book", saveasset: "write_book", savefile: "write_book", savedocument: "write_book", saveasasset: "write_book", createoutline: "create_outline", developoutline: "create_outline", chapteroutline: "create_outline", planchapters: "create_outline", developbookidea: "write_book", developbook: "write_book", plannovel: "write_book", createbookplan: "write_book", writeoutline: "create_outline", createchapter: "write_chapter", draftchapter: "write_chapter", editbook: "edit_manuscript", revisebook: "revise_manuscript", exportebook: "format_ebook", createbookcoverbrief: "create_cover_brief" }
  },
  voice: {
    operations: ["generate_voice", "direct_performance", "create_document"],
    aliases: { synthesizespeech: "generate_voice", synthesizevoice: "generate_voice", generatenarration: "generate_voice", narratetext: "generate_voice", narrate: "generate_voice", readtext: "generate_voice", speaktext: "generate_voice", performdialogue: "direct_performance", directvoice: "direct_performance" }
  },
  games: {
    operations: ["create_document", "create_game", "create_level", "implement_mechanics", "test_game"],
    aliases: { initproject: "create_game", initializeproject: "create_game", initialiseproject: "create_game", createproject: "create_game", newproject: "create_game", beginproject: "create_game", setupproject: "create_game", startproject: "create_game", setupgameproject: "create_game", startgameproject: "create_game", initgame: "create_game", initializegame: "create_game", initgameproject: "create_game", initializegameproject: "create_game", newgame: "create_game", newgameproject: "create_game", beginnewgame: "create_game", buildgameproject: "create_game", generategameproject: "create_game", designgame: "create_game", generategame: "create_game", createadventure: "create_game", createpuzzle: "create_game", buildgame: "create_game", makegame: "create_game", developgame: "create_game", prototypegame: "create_game", generateassets: "create_game", createassets: "create_game", packagegame: "create_game", exportgame: "create_game", savegame: "create_game", outlineconcept: "create_game", gameconcept: "create_game", conceptgame: "create_game", designconcept: "create_game", developconcept: "create_game", plangame: "create_game", gameplan: "create_game", gameoutline: "create_game", outlinegame: "create_game", designgameconcept: "create_game", creategameconcept: "create_game", createworld: "create_level", buildworld: "create_level", designworld: "create_level", generateworld: "create_level", initializeworld: "create_level", buildlevel: "create_level", designlevel: "create_level", generatelevel: "create_level", buildmechanics: "implement_mechanics", createmechanics: "implement_mechanics", playtest: "test_game", playtestgame: "test_game", debuggame: "test_game", runtest: "test_game", runtestgame: "test_game", runtet: "test_game", verifyandresume: "test_game", verifyandreume: "test_game", verifyandsresume: "test_game", verifygame: "test_game", verifygameplay: "test_game" }
  },
  marketing: {
    operations: ["create_campaign", "create_content_calendar", "write_ad_copy", "create_brand_asset_brief", "create_document"],
    aliases: { createcampaign: "create_campaign", launchcampaign: "create_campaign", planmarketing: "create_campaign", createcalendar: "create_content_calendar", contentcalendar: "create_content_calendar", writead: "write_ad_copy", createadcopy: "write_ad_copy", brandbrief: "create_brand_asset_brief" }
  },
  characters: {
    operations: ["generate_character", "create_character_bible", "create_document"],
    aliases: { designcharacter: "generate_character", drawcharacter: "generate_character", createcharacter: "generate_character", characterbible: "create_character_bible", characterprofile: "create_character_bible", createcreature: "generate_character" }
  },
  audio: {
    operations: ["create_sound_effect", "mix_audio"],
    aliases: { generatesoundeffects: "create_sound_effect", searchaudio: "create_sound_effect", createsound: "create_sound_effect", sounddesign: "create_sound_effect", createsoundscape: "create_sound_effect", mixaudio: "mix_audio", mixtracks: "mix_audio", masteraudio: "mix_audio" }
  },
  animation: {
    operations: ["create_animation", "create_storyboard", "create_document"],
    aliases: { animatestoryboard: "create_animation", animatecharacter: "create_animation", createanimation: "create_animation", storyboard: "create_storyboard", createframeplan: "create_storyboard" }
  },
  comedy: {
    operations: ["write_sketch", "write_standup", "write_comedy_scene", "revise_comedy", "create_document"],
    aliases: { writesketch: "write_sketch", createsketch: "write_sketch", writestandup: "write_standup", standup: "write_standup", comedybit: "write_sketch", createsketchscene: "write_comedy_scene", revisejokes: "revise_comedy" }
  },
  audiobooks: {
    operations: ["create_document", "narrate_chapter", "assemble_audiobook"],
    aliases: { narratebook: "narrate_chapter", narratechapter: "narrate_chapter", createaudiobook: "assemble_audiobook", assemblechapters: "assemble_audiobook", exportaudiobook: "assemble_audiobook" }
  },
  research: {
    operations: ["research_web", "search_images", "search_videos", "search_audio", "search_documents", "verify_facts", "create_research_report", "create_document"],
    aliases: { search: "research_web", searchweb: "research_web", conductresearch: "research_web", investigate: "research_web", findsources: "research_web", verifyclaims: "verify_facts", factcheck: "verify_facts", researchreport: "create_research_report", writereport: "create_research_report" }
  }
});

export const STUDIO_OPERATION_ALIASES = Object.freeze(
  Object.fromEntries(Object.entries(STUDIO_OPERATION_REGISTRY).map(([studioId, entry]) => [studioId, entry.aliases]))
);

export const STUDIO_ID_ALIASES = Object.freeze({
  filmandvideo: "film", filmandvideostudio: "film", filmvideo: "film", filmvideostudio: "film", videostudio: "film",
  musicstudio: "music", musicproduction: "music", musicproductionstudio: "music",
  bookswriting: "books", bookswritingstudio: "books", booksandwriting: "books", booksandwritingstudio: "books", writingstudio: "books",
  storytellingvoice: "voice", storytellingvoicestudio: "voice", storytellingandvoice: "voice", storytellingandvoicestudio: "voice", voicestudio: "voice",
  gamecreation: "games", gamecreationgames: "games", gamecreationstudio: "games", gamedevelopment: "games", gamedevelopmentstudio: "games", videogamedevelopment: "games", videogamedevelopmentstudio: "games", gameproduction: "games", gameproductionstudio: "games", gamestudio: "games", gamesstudio: "games",
  marketingstudio: "marketing",
  characterstudio: "characters", charactercreationstudio: "characters",
  audioproduction: "audio", audioproductionstudio: "audio",
  animationstudio: "animation",
  comedyentertainment: "comedy", comedyandentertainment: "comedy", comedyentertainmentstudio: "comedy", comedyandentertainmentstudio: "comedy",
  audiobookproduction: "audiobooks", audiobookproductionstudio: "audiobooks", audiobookstudio: "audiobooks",
  researchdiscovery: "research", researchdiscoverystudio: "research", researchanddiscovery: "research", researchanddiscoverystudio: "research", researchstudio: "research"
});

export function normalizeRegisteredStudioId(studioId) {
  const raw = String(studioId || "").trim().toLowerCase();
  const compact = raw.replace(/[^a-z0-9]/g, "");
  if (Object.prototype.hasOwnProperty.call(STUDIO_OPERATION_REGISTRY, raw)) return raw;
  const withoutNyxPrefix = compact.startsWith("nyx") ? compact.slice(3) : compact;
  return STUDIO_ID_ALIASES[compact] || STUDIO_ID_ALIASES[withoutNyxPrefix] || raw;
}

const STUDIO_INTENT_RULES = Object.freeze({
  film: [
    [/\b(screenplay|screen play|film script|movie script)\b/, "develop_script"],
    [/\b(storyboard|shot list|visual shot plan)\b/, "create_storyboard"],
    [/\b(timeline|edit sequence|assemble footage)\b/, "create_timeline"],
    [/\b(render|export|finish|produce)\b/, "render_video"]
  ],
  music: [
    [/\b(song|singable track|vocal track)\b/, "produce_song"],
    [/\b(lyrics|verses|chorus|song words)\b/, "create_lyrics"],
    [/\b(beat|instrumental|melody|music arrangement|soundtrack)\b/, "create_beat"]
  ],
  books: [
    [/\b(outline|chapter plan|plan (?:the )?chapters|chapter[- ]by[- ]chapter)\b/, "create_outline"],
    [/\b(book idea|novel idea|story idea|storyline|story world|character arc|plot structure|develop.{0,50}\b(?:book|novel|story)\b|shape (?:the )?(?:central )?idea)\b/, "write_book"],
    [/\b(chapter|scene)\b/, "write_chapter"],
    [/\b(revise|rewrite|edit|polish)\b/, "revise_manuscript"],
    [/\b(epub|ebook|e-book|format for publication)\b/, "format_ebook"]
  ],
  voice: [
    [/\b(narrat\w*|read.{0,30}aloud|speak|voiceover|voice over|spoken performance|speech synthesis)\b/, "generate_voice"],
    [/\b(direct|perform|act)\b/, "direct_performance"]
  ],
  games: [
    [/\b(game|playable prototype|video game)\b/, "create_game"],
    [/\b(level|map|world|environment)\b/, "create_level"],
    [/\b(mechanic|gameplay system|combat system)\b/, "implement_mechanics"],
    [/\b(playtest|test|debug)\b/, "test_game"]
  ],
  marketing: [
    [/\b(campaign|launch|promotion|promote|marketing strategy|brand launch)\b/, "create_campaign"],
    [/\b(content calendar|posting schedule|content plan)\b/, "create_content_calendar"],
    [/\b(ad copy|advertisement|sales copy)\b/, "write_ad_copy"]
  ],
  characters: [
    [/\b(character bible|character profile|backstory|character sheet)\b/, "create_character_bible"],
    [/\b(character|person|creature|hero|villain|mascot)\b/, "generate_character"]
  ],
  audio: [
    [/\b(mix|master|balance|combine|blend)\b/, "mix_audio"],
    [/\b(sound effect|foley|ambience|soundscape|field recording|environmental sound)\b/, "create_sound_effect"]
  ],
  animation: [
    [/\b(animate|animation|moving character|motion sequence)\b/, "create_animation"],
    [/\b(storyboard|frame plan)\b/, "create_storyboard"]
  ],
  comedy: [
    [/\b(stand.?up|monologue)\b/, "write_standup"],
    [/\b(comedy scene|funny scene)\b/, "write_comedy_scene"],
    [/\b(sketch|joke)\b/, "write_sketch"],
    [/\b(revise|rewrite|punch up)\b/, "revise_comedy"]
  ],
  audiobooks: [
    [/\b(narrat\w*|read.{0,30}aloud|voiceover|voice over|spoken performance|speech synthesis)\b/, "narrate_chapter"],
    [/\b(assemble|compile|export|produce)\b/, "assemble_audiobook"]
  ],
  research: [
    [/\b(verify|fact check|fact-check|validate)\b/, "verify_facts"],
    [/\b(report|findings|research summary)\b/, "create_research_report"],
    [/\b(research|investigate|look into|find out|compare evidence|find sources)\b/, "research_web"]
  ]
});

/**
 * Convert natural-language operation descriptions into a registered executor.
 * Studio ownership is supplied by semantic routing; this function only maps
 * the requested capability to that studio's real operation contract.
 */
export function normalizeRegisteredStudioOperation(studioId, operation) {
  const id = normalizeRegisteredStudioId(studioId);
  const raw = String(operation || "").trim();
  if (!raw) return "";
  const entry = STUDIO_OPERATION_REGISTRY[id];
  if (!entry) return raw.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[\s-]+/g, "_").toLowerCase();
  const compact = raw.toLowerCase().replace(/[^a-z0-9]/g, "");

  // Recovery instructions are frequently compressed or misspelled by the
  // planner (e.g. recover_held__tage_). Resolve them by intent before the
  // generic alias lookup so they always reach a real Games executor.
  if (id === "games") {
    const recoveryIntent = /recover|resume|continue|held|interrupted|incomplete|upgrade|prototype|complete|requirement/.test(compact);
    const verificationIntent = /verif|test|playtest|validate|check/.test(compact);
    // An explicit verification/test request must remain a test operation,
    // even when the planner appends "resume" to describe reopening the build.
    if (verificationIntent) return "test_game";
    if (recoveryIntent) return "create_game";
  }

  const alias = entry.aliases[compact];
  if (alias && (entry.operations.includes(alias) || (id === "film" && alias === "quality_check"))) return alias;
  const intentText = raw.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  const inferred = (STUDIO_INTENT_RULES[id] || []).find(([pattern, candidate]) =>
    pattern.test(intentText) && entry.operations.includes(candidate)
  );
  if (inferred) return inferred[1];
  return raw.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[\s-]+/g, "_").toLowerCase();
}


/**
 * Normalize planner dependency references into the canonical string form
 * consumed by execution ordering. Missing dependencies mean no prerequisite;
 * structured references are converted without discarding their identity.
 */
export function normalizePlannerDependencies(value) {
  if (value == null) return [];
  const entries = Array.isArray(value) ? value : [value];
  const normalized = [];

  for (const [index, entry] of entries.entries()) {
    let reference = "";
    if (typeof entry === "string") {
      reference = entry.trim();
    } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const studioId = entry.studioId ?? entry.studio ?? entry.owner;
      const operation = entry.operation ?? entry.action;
      if (typeof studioId === "string" && typeof operation === "string") {
        const studio = normalizeRegisteredStudioId(studioId);
        const action = normalizeRegisteredStudioOperation(studio, operation);
        reference = studio && action ? `${studio}:${action}` : "";
      } else {
        const id = entry.operationId ?? entry.dependencyId ?? entry.id ?? entry.ref;
        if (typeof id === "string") reference = id.trim();
      }
    }

    if (!reference) {
      throw new TypeError("dependency " + (index + 1) + " must be a non-empty string or a structured studio/operation reference");
    }
    normalized.push(reference.slice(0, 160));
  }

  return [...new Set(normalized)];
}


/**
 * Books & Writing has one production workspace per run. Fold a planner's
 * outline, manuscript, chapter and save sub-steps into one write_book work
 * order while preserving every instruction for the specialist writer.
 */
export function combineBooksStudioOperations(operations) {
  const source = Array.isArray(operations) ? operations : [];
  // Fold only manuscript/ebook work into the Book workspace. Cover briefs
  // and generic documents have their own StudioDocumentWorkspace executor and
  // must remain separate operations instead of disappearing inside write_book.
  const writing = new Set(["write_book", "write_chapter", "format_ebook", "revise_manuscript", "edit_manuscript", "create_outline", "save_document", "save_asset"]);
  const books = source.filter(item => item?.studioId === "books" && writing.has(item.operation));
  const manuscriptOperations = books.filter(item =>
    ["write_book", "write_chapter", "revise_manuscript", "edit_manuscript"].includes(item.operation)
  );
  if (books.length < 2 || manuscriptOperations.length === 0) return source;

  const firstWriter = manuscriptOperations[0];
  const steps = books.map(item => ({
    operation: item.operation,
    parameters: item.parameters && typeof item.parameters === "object" ? item.parameters : {}
  }));
  const mergedParameters = {};
  for (const step of steps) {
    for (const [key, value] of Object.entries(step.parameters)) {
      if (value !== undefined && value !== null && value !== "" && mergedParameters[key] === undefined) {
        mergedParameters[key] = value;
      }
    }
  }
  const combined = {
    ...firstWriter,
    studioId: "books",
    operation: "write_book",
    parameters: {
      ...mergedParameters,
      requestedOperations: steps,
      combinedBooksWorkflow: true
    },
    dependsOn: [...new Set(books.flatMap(item => Array.isArray(item.dependsOn) ? item.dependsOn : []))],
    optionalDependsOn: [...new Set(books.flatMap(item => Array.isArray(item.optionalDependsOn) ? item.optionalDependsOn : []))]
  };
  let inserted = false;
  const result = source.filter(item => !books.includes(item));
  const firstIndex = source.findIndex(item => books.includes(item));
  result.splice(Math.min(firstIndex, result.length), 0, combined);
  inserted = true;
  return result;
}


/**
 * Games Studio has one primary workspace per production plan. Fold
 * level, mechanics and requested manual-playtest stages into one work order.
 * The workspace performs the build first and pauses for the creator's playtest
 * when test_game is among the requested sub-operations.
 */
export function combineGamesStudioOperations(operations) {
  const source = Array.isArray(operations) ? operations : [];
  // Written game briefs remain their own document operation. Only the
  // playable build, level/mechanics sub-steps and requested playtest share the
  // Game Production workspace.
  const games = source.filter(item => item?.studioId === "games" &&
    ["create_game", "create_level", "implement_mechanics", "test_game"].includes(item.operation));
  if (games.length < 2) return source;
  const buildOperations = games.filter(item => item.operation !== "test_game");
  const primary = buildOperations.find(item => item.operation === "create_game") ||
    buildOperations.find(item => item.operation === "create_level") ||
    buildOperations.find(item => item.operation === "implement_mechanics") ||
    buildOperations.find(item => item.operation === "create_document") || games[0];
  const combinedOperation = buildOperations.length ? "create_game" : "test_game";
  const requestedOperations = games.map(item => ({
    operation: item.operation,
    parameters: item.parameters && typeof item.parameters === "object" ? item.parameters : {},
    dependsOn: Array.isArray(item.dependsOn) ? item.dependsOn : []
  }));
  const mergedParameters = {};
  // Merge supporting stage settings first, then the primary create_game
  // settings so the creator's main brief/title wins any field conflicts.
  for (const item of games.filter(item => item !== primary)) {
    for (const [key, value] of Object.entries(item.parameters || {})) {
      if (value !== undefined && value !== null && value !== "" && mergedParameters[key] === undefined) {
        mergedParameters[key] = value;
      }
    }
  }
  for (const [key, value] of Object.entries(primary.parameters || {})) {
    if (value !== undefined && value !== null && value !== "") mergedParameters[key] = value;
  }
  const combined = {
    ...primary,
    studioId: "games",
    operation: combinedOperation,
    replaces: primary.replaces || games.find(item => item.replaces)?.replaces || undefined,
    parameters: {
      ...mergedParameters,
      requestedOperations,
      combinedGameWorkflow: true
    },
    dependsOn: [...new Set(games.flatMap(item => Array.isArray(item.dependsOn) ? item.dependsOn : []))].filter(dependency => {
      const [dependencyStudio, dependencyOperation] = String(dependency).split(":", 2);
      if (normalizeRegisteredStudioId(dependencyStudio) !== "games") return true;
      const canonicalDependencyOperation = normalizeRegisteredStudioOperation("games", dependencyOperation);
      return !["create_document", "create_game", "create_level", "implement_mechanics", "test_game"].includes(canonicalDependencyOperation);
    }),
    optionalDependsOn: [...new Set(games.flatMap(item => Array.isArray(item.optionalDependsOn) ? item.optionalDependsOn : []))]
  };
  const result = source.filter(item => !games.includes(item));
  const firstIndex = source.findIndex(item => games.includes(item));
  result.splice(Math.min(firstIndex, result.length), 0, combined);
  return result;
}


/**
 * Derive a safe work mode from registered executor operations.
 * Games sub-operations are first interpreted as one Game Production workspace:
 * a create_game/create_level primary build remains "create" even when the
 * same workspace also contains mechanics or playtest stages.
 */
export function deriveRegisteredOperationMode(operations) {
  const source = Array.isArray(operations) ? operations : [];
  if (!source.length) return null;
  const combined = combineGamesStudioOperations(source);
  const studios = new Set(combined.map(item => String(item?.studioId || "")));
  if (studios.size > 1) return "handoff";
  if (studios.size !== 1) return null;

  const studioId = [...studios][0];
  const actions = combined.map(item => String(item?.operation || "").toLowerCase());
  if (studioId === "games") {
    if (actions.some(action => ["create_game", "create_level"].includes(action))) return "create";
    if (actions.every(action => ["implement_mechanics", "test_game"].includes(action))) return "edit";
    return null;
  }

  const kinds = new Set();
  for (const action of actions) {
    if (/^(research_|search_|verify_)/.test(action)) kinds.add("research");
    else if (/^(edit_|revise_|mix_|implement_|test_)/.test(action)) kinds.add("edit");
    else if (/^(create_|generate_|produce_|write_|develop_|build_|compose_|narrate_|assemble_|render_)/.test(action)) kinds.add("create");
    else return null;
  }
  return kinds.size === 1 ? [...kinds][0] : null;
}
