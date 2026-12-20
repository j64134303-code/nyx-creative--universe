/**
 * Research-backed creator discovery for NYX Game Creation.
 * The guide is intentionally advisory: it reveals important design and production
 * decisions without forcing a genre template or pretending an adapter is connected.
 */
export const GAME_CREATOR_KNOWLEDGE = Object.freeze([
  {
    id:"player-promise",
    category:"Design foundations",
    title:"Start with the player's promise, not a feature list",
    insight:"A game is an experience the player repeatedly participates in. Decide who the player is, what they want, what makes it difficult, and what feeling should make them continue.",
    hidden:"A compelling premise is not yet a playable game. The player needs meaningful verbs, a goal, feedback, stakes and a reason to repeat the core loop.",
    questions:["What can the player do every 10–30 seconds?","What choice belongs to the player rather than the story or cutscene?","What should a first-time player feel, learn and understand?"],
    checks:["Write a one-sentence player fantasy and target audience.","Define the core loop in 3–6 verbs.","Prototype the loop before producing many levels or assets."],
    risk:"If the loop is not enjoyable with placeholder art, expensive visuals will not fix it.",
    sources:[["Godot: Introduction to game development","https://docs.godotengine.org/en/latest/getting_started/introduction/introduction_to_godot.html"],["MDA framework (AAAI)","https://aaai.org/papers/ws04-04-001-mda-a-formal-approach-to-game-design-and-game-research/"],["Game design and iterative playtesting","https://oxford.edu.eu/training/introduction-to-game-design/1/"]]
  },
  {
    id:"mechanics-and-systems",
    category:"Design foundations",
    title:"Mechanics create dynamics; dynamics create the experience",
    insight:"Mechanics are the rules and actions you build. Dynamics are what happens when players use them together. The experience is the feeling that emerges.",
    hidden:"A feature list can look impressive while systems contradict one another. A crafting system changes exploration, inventory pressure, economy and progression; it is not an isolated button.",
    questions:["Which systems depend on each other?","Can players exploit an unintended combination?","What happens when a player ignores, repeats or breaks the intended sequence?"],
    checks:["Map the core loop and system dependencies.","Define win, loss, failure recovery and progression states.","Test combinations, edge cases and unexpected player behaviour."],
    risk:"Do not implement complex systems before identifying the player problem they solve.",
    sources:[["Game design foundations and playtesting","https://oxford.edu.eu/training/introduction-to-game-design/1/"],["MDA framework (AAAI)","https://aaai.org/papers/ws04-04-001-mda-a-formal-approach-to-game-design-and-game-research/"]]
  },
  {
    id:"genre-is-not-a-cage",
    category:"Creative direction",
    title:"Genre is a starting reference, not a limit",
    insight:"A new game can combine genres, invent a new interaction, or deliberately reject familiar conventions. NYX should infer useful systems without forcing the idea into the nearest template.",
    hidden:"A label such as RPG, horror or open-world does not define camera, pacing, player verbs, progression, session length or production scale. Those must be designed from the actual idea.",
    questions:["Which genre expectations should be kept, changed or rejected?","What is the unusual mechanic that makes this concept distinct?","Would a hybrid or entirely new structure serve the idea better?"],
    checks:["Describe the experience in plain language before selecting a genre.","Identify familiar references and the deliberate differences.","Preserve experimental mechanics in the project spec rather than auto-replacing them."],
    risk:"If a requested mechanic has no existing engine adapter, report the gap and design a test; do not silently substitute a different game.",
    sources:[["Godot engine capabilities","https://docs.godotengine.org/en/latest/about/list_of_features.html"]]
  },
  {
    id:"dimension-and-camera",
    category:"2D and 3D craft",
    title:"Choose 2D or 3D around the experience and camera",
    insight:"2D is not a lesser version of 3D. Choose based on how players read space, aim, navigate, interact and understand the world. 2.5D, isometric and layered 2D are valid design choices.",
    hidden:"A 3D game needs more than a 3D-looking scene: camera rules, depth, collision volumes, navigation, lighting, material budgets, animation, spatial audio and motion comfort all matter.",
    questions:["Is depth essential to gameplay or mainly visual?","Is the camera fixed, side-on, isometric, first-person, third-person or player-controlled?","How will touch controls work on a small screen?"],
    checks:["Prototype movement and camera before building a large world.","Test near/far visibility, camera clipping, occlusion and motion comfort.","Offer a suitable control scheme for keyboard, controller and touch where targeted."],
    risk:"A WebGL demo is not proof of a native Android, PC or console build. Test each intended target separately.",
    sources:[["Godot: 2D tools","https://docs.godotengine.org/en/latest/tutorials/2d/introduction_to_2d.html"],["Godot: first 3D game","https://docs.godotengine.org/en/stable/getting_started/first_3d_game/index.html"],["Godot: feature list","https://docs.godotengine.org/en/latest/about/list_of_features.html"]]
  },
  {
    id:"scope-and-slices",
    category:"Production craft",
    title:"Use prototypes, vertical slices and horizontal slices correctly",
    insight:"A prototype tests a risky idea quickly. A vertical slice shows a small section at representative final quality. A horizontal slice tests one feature through the full pipeline from creation to integration.",
    hidden:"A large design document or a beautiful isolated scene does not prove that a complete game can be produced. A vertical slice exposes art, code, audio, UI, performance and production-cost problems together.",
    questions:["What is the riskiest assumption?","What smallest playable section can test it?","Can one representative asset travel from source to in-game use and export?"],
    checks:["Prototype the riskiest mechanic first.","Build one representative vertical slice before expanding content.","Run one horizontal asset-to-build pipeline test for each important asset class."],
    risk:"Do not scale content production until the pipeline can repeat reliably.",
    sources:[["Game development pipeline and vertical/horizontal slices","https://vfs.edu/news/game-development-pipeline-from-first-idea-to-launch-and-beyond"]]
  },
  {
    id:"3d-asset-pipeline",
    category:"2D and 3D craft",
    title:"A 3D model is not game-ready just because it looks finished",
    insight:"Game assets need clean topology, sensible scale and pivots, UVs, materials, texture budgets, collision shapes, LODs, rig compatibility and export validation.",
    hidden:"A detailed sculpt may be too expensive for real-time use. Retopology, UV layout, texture baking, level of detail, mesh collision and animation deformation are separate production steps.",
    questions:["What is the target device and polygon/texture budget?","Does the model deform correctly when animated?","Are textures, materials, skeletons and animations preserved after export?"],
    checks:["Inspect geometry, normals, UVs, materials, textures and skeletons.","Create collision proxies instead of using expensive render meshes for every collision.","Test glTF/GLB import and runtime rendering; record unsupported features honestly."],
    risk:"Importing or parsing a file is not the same as rendering it correctly in the final game.",
    sources:[["Blender: game asset modeling workflow","https://studio.blender.org/tools/artist-guide/asset-creation/modeling"],["Blender: glTF export","https://docs.blender.org/manual/en/latest/addons/scene_gltf2.html"],["Blender: full 3D pipeline","https://docs.blender.org/manual/en/4.4/getting_started/about/index.html"]]
  },
  {
    id:"world-and-streaming",
    category:"Production craft",
    title:"An open world is a streaming and simulation problem",
    insight:"Large worlds need spatial partitioning, chunk loading, level-of-detail, memory budgets, save boundaries, AI update distances, spawn rules and recovery when assets fail to load.",
    hidden:"Making a map larger does not make it an open-world game. A world must remain traversable and coherent while distant content is unloaded, streamed or simplified.",
    questions:["How large is the playable world and how is it divided?","What remains simulated outside the player's view?","How do saves, fast travel, streaming delays and world events behave?"],
    checks:["Define world chunks and streaming radius.","Use LODs and distance-based AI/physics updates.","Test low-memory devices, rapid traversal, save/reload and missing chunk recovery."],
    risk:"Never claim seamless planetary-scale worlds without streaming, persistence and stress tests.",
    sources:[["Godot feature list: procedural geometry and 3D systems","https://docs.godotengine.org/en/latest/about/list_of_features.html"],["Godot profiling guidance","https://docs.godotengine.org/en/latest/engine_details/development/profiling/"]]
  },
  {
    id:"physics-and-ai",
    category:"Production craft",
    title:"Physics, AI and procedural generation need rules and budgets",
    insight:"Collision detection, collision response, fixed-step simulation, navigation, perception, state machines, behaviour trees and procedural seeds solve different problems.",
    hidden:"Physics is not automatically deterministic. Reproducing a bug, synchronising multiplayer or replaying a simulation may require fixed-step logic, recorded inputs, stable seeds and explicit authority.",
    questions:["Which objects need physical simulation and which only need scripted movement?","How do NPCs perceive, decide, remember and recover?","Can the world be regenerated from a seed and saved state?"],
    checks:["Choose collision shapes and layers deliberately.","Set AI update and navigation budgets by distance and importance.","Test repeatability, collision edge cases, stuck NPCs and save/restore."],
    risk:"Do not call simple obstacle movement advanced AI or a physics placeholder a complete simulation.",
    sources:[["Godot physics introduction","https://docs.godotengine.org/en/stable/tutorials/physics/physics_introduction.html"],["Godot feature list","https://docs.godotengine.org/en/latest/about/list_of_features.html"]]
  },
  {
    id:"multiplayer-and-security",
    category:"Online and social",
    title:"Multiplayer requires a network model, not just a room code",
    insight:"Choose peer-to-peer, listen-server or dedicated authoritative server based on fairness, latency, cost and persistence. Decide which state the server owns and how clients recover from delay or disconnection.",
    hidden:"A room lobby or signalling channel does not prove synchronised gameplay. Competitive outcomes, inventory, currency and important movement should not trust arbitrary client claims.",
    questions:["Is the game cooperative, competitive, asynchronous or persistent?","Which actions must be validated by the server?","What happens with packet loss, latency, reconnects, host exit and malicious clients?"],
    checks:["Document authority for player state, combat, inventory and match results.","Validate inputs, rate-limit requests and protect room membership.","Test two or more real devices, network interruption, reconnect and concurrent players."],
    risk:"A local multiplayer simulation or passing transport test is not proof of secure internet multiplayer or scalable capacity.",
    sources:[["OWASP Game Security Framework","https://owasp.org/projects/gamesec-framework"],["OWASP authoritative server design","https://owasp.github.io/www-project-gamesec-framework/OGSF.html"],["Godot high-level multiplayer and security","https://docs.godotengine.org/en/stable/tutorials/networking/high_level_multiplayer.html"]]
  },
  {
    id:"accessibility-and-mobile",
    category:"Player experience",
    title:"Accessibility and mobile usability change the design early",
    insight:"Readable text, remappable controls, adjustable difficulty and speed, captions, colour-independent cues, touch target size and alternative ways to receive important information help more players enjoy the game.",
    hidden:"Accessibility is not a final polish pass. If a mechanic requires rapid button mashing, colour-only signals, tiny touch targets or audio-only clues, changing it late can require redesigning the core system.",
    questions:["Can the game be played without sound or without relying on colour alone?","Can players remap controls, resize text and adjust difficulty?","Are touch targets large, spaced and comfortable on small screens?"],
    checks:["Plan subtitles/captions, readable UI and separate audio controls.","Offer remappable controls, sensitivity and difficulty options where appropriate.","Test with keyboard, touch, controller and players with varied access needs."],
    risk:"A mobile browser build must be tested on real lower-end phones, not only a desktop emulator.",
    sources:[["Game Accessibility Guidelines: full list","https://gameaccessibilityguidelines.com/full-list/"],["Godot web export mobile considerations","https://docs.godotengine.org/en/latest/tutorials/export/exporting_for_web.html"]]
  },
  {
    id:"audio-and-feedback",
    category:"Player experience",
    title:"Audio is gameplay information, not just decoration",
    insight:"Sound can signal danger direction, interaction success, distance, character identity, rhythm, emotional tone and accessibility cues. Music, dialogue and effects need separate mix controls.",
    hidden:"Players may miss essential information if it exists only in sound. Important audio cues should have visual or text alternatives; dialogue should not be buried under effects or music.",
    questions:["Which sounds communicate gameplay-critical information?","Can players control dialogue, effects and music separately?","Are critical sounds represented visually or through captions?"],
    checks:["Create an audio cue map for critical events.","Set separate buses/levels for dialogue, music and effects.","Check loudness, clipping, loops, spatial direction and subtitle timing."],
    risk:"A sound file existing in storage does not prove it is mixed, timed, audible or correctly triggered in gameplay.",
    sources:[["Game Accessibility Guidelines: hearing and cognitive guidance","https://gameaccessibilityguidelines.com/full-list/"]]
  },
  {
    id:"testing-and-performance",
    category:"Quality and release",
    title:"Playtesting and profiling reveal what creators cannot predict",
    insight:"Test with people who have not seen the game. Observe what they do without coaching. Profile real bottlenecks instead of guessing, and test the weakest target device early.",
    hidden:"A unit test checks a narrow rule. A successful build checks compilation. Neither proves a player can finish the game, understand the controls, save progress or play it on a real phone.",
    questions:["Can a new player start and finish without help?","What happens after 20 minutes, low battery, lost connection or a corrupted save?","What frame rate, load time and memory use occur on the target device?"],
    checks:["Run smoke, regression, save/reload, full-playthrough and device tests.","Record crashes, softlocks, frame time, memory and loading failures.","Prioritise observed problems and retest after fixes."],
    risk:"Do not label a game complete based only on code tests or a green build.",
    sources:[["Godot profiling guidance","https://docs.godotengine.org/en/latest/engine_details/development/profiling/"],["Game design playtesting cycle","https://oxford.edu.eu/training/introduction-to-game-design/1/"]]
  },
  {
    id:"rights-economy-and-release",
    category:"Quality and release",
    title:"Rights, privacy, safety and business models are production systems",
    insight:"Track the ownership and licence of every model, image, font, sound, voice, story and code asset. Plan player data, moderation, age disclosures, platform requirements, support and the true cost of monetisation.",
    hidden:"A free-to-play design can cost more to operate than a premium game. Store fees, taxes, refunds, hosting, moderation, support and payment rules affect whether the business model is viable.",
    questions:["Do you own or have permission to use every asset and adaptation?","What player data is collected, why, where is it stored and how can it be deleted?","Which platform rules, age ratings, purchase rules and support duties apply?"],
    checks:["Keep a rights ledger and credits for every external asset.","Document data collection, retention, deletion, moderation and security.","Calculate net revenue after platform fees, taxes, refunds, hosting and support."],
    risk:"An age-gate prompt is not legal age verification, and a publishing plan is not a submitted or approved store release.",
    sources:[["OWASP Game Security Framework","https://owasp.org/projects/gamesec-framework"],["Google Play app review preparation","https://support.google.com/googleplay/android-developer/answer/9859455"],["Google Play Developer Program Policy","https://support.google.com/googleplay/android-developer/answer/18977446"]]
  }
]);

const RULES = [
  { test:/\b(open.?world|massive world|planetary|seamless|streaming|large map)\b/i, topics:["world-and-streaming","3d-asset-pipeline","testing-and-performance"] },
  { test:/\b(multiplayer|co.?op|online|pvp|matchmaking|persistent world|guild|leaderboard)\b/i, topics:["multiplayer-and-security","testing-and-performance","rights-economy-and-release"] },
  { test:/\b(3d|first.?person|third.?person|vr|vehicle|realistic|cinematic camera)\b/i, topics:["dimension-and-camera","3d-asset-pipeline","physics-and-ai"] },
  { test:/\b(npc|enemy ai|artificial intelligence|pathfinding|simulation|ecosystem)\b/i, topics:["physics-and-ai","mechanics-and-systems"] },
  { test:/\b(mobile|android|touch|portrait|phone|tablet)\b/i, topics:["accessibility-and-mobile","testing-and-performance"] },
  { test:/\b(music|sound|voice|dialogue|rhythm|audio)\b/i, topics:["audio-and-feedback","accessibility-and-mobile"] },
  { test:/\b(adaptation|based on|inspired by|book|film|comic|song|real event|history)\b/i, topics:["genre-is-not-a-cage","rights-economy-and-release"] },
  { test:/\b(store|publish|release|monetiz|purchase|subscription|ads|currency)\b/i, topics:["rights-economy-and-release","testing-and-performance"] }
];

export function buildGameCreatorDiscovery({ brief = "", dimension = "", targetPlatforms = [], multiplayer = false } = {}) {
  const source = String(brief || "");
  const ids = new Set(["player-promise", "mechanics-and-systems", "scope-and-slices", "testing-and-performance"]);
  for (const rule of RULES) if (rule.test.test(source)) rule.topics.forEach(id => ids.add(id));
  if (dimension === "3d") ["dimension-and-camera", "3d-asset-pipeline", "physics-and-ai"].forEach(id => ids.add(id));
  if (multiplayer) ["multiplayer-and-security", "testing-and-performance"].forEach(id => ids.add(id));
  const platforms = Array.isArray(targetPlatforms) ? targetPlatforms : [targetPlatforms];
  if (platforms.some(value => /android|ios|mobile|browser/i.test(String(value)))) ids.add("accessibility-and-mobile");
  return GAME_CREATOR_KNOWLEDGE.filter(topic => ids.has(topic.id));
}

export const GAME_CREATION_LEVELS = Object.freeze([
  { level:1, name:"Core creation", requirement:"Create playable 2D and 3D foundations, core controls, scenes, objects, characters, basic physics, camera and saveable prototypes." },
  { level:2, name:"Advanced creation", requirement:"Add deeper 2D/3D systems, animation, materials, rigging, AI, tools, level editing and reusable assets." },
  { level:3, name:"Genre breadth and experimentation", requirement:"Support many genres, hybrid systems and unusual concepts without forcing fixed templates; adapt or identify missing specialist engines." },
  { level:4, name:"Multiplayer and scale", requirement:"Support offline, local, LAN, online and scalable multiplayer architectures with explicit server authority, moderation and recovery." },
  { level:5, name:"Advanced production systems", requirement:"Integrate world building, physics, animation, AI, audio, cinematics, procedural systems, asset pipelines, profiling and optimisation." },
  { level:6, name:"Complete production and play station", requirement:"Provide editing, testing, playable builds, save/reopen, export, target-device validation, release preparation and publishing handoff. All earlier levels remain included." }
]);

export function buildGameCreatorDiscoveryDocument({ title = "Untitled game", brief = "", dimension = "", targetPlatforms = [], multiplayer = false } = {}) {
  const topics = buildGameCreatorDiscovery({ brief, dimension, targetPlatforms, multiplayer });
  const lines = [
    "# Creator Discovery Guide — " + String(title || "Untitled game").replace(/[\r\n#]/g, " ").slice(0, 120),
    "",
    "This guide surfaces design and production questions that are easy to miss. It is advisory research, not a claim that NYX has implemented or verified the listed capabilities.",
    "",
    "## Project context",
    "",
    "- Dimension: " + (dimension || "not yet selected"),
    "- Target platforms: " + ((Array.isArray(targetPlatforms) ? targetPlatforms : [targetPlatforms]).filter(Boolean).join(", ") || "not yet selected"),
    "- Brief: " + String(brief || "No detailed brief supplied yet.").slice(0, 1200),
    "",
    "## Discovery topics"
  ];
  for (const topic of topics) {
    lines.push("", "### " + topic.title, "", topic.insight, "", "**Easy-to-miss detail:** " + topic.hidden, "", "**Questions to explore:**");
    for (const question of topic.questions) lines.push("- " + question);
    lines.push("", "**Production checks:**");
    for (const check of topic.checks) lines.push("- " + check);
    lines.push("", "**Risk:** " + topic.risk, "", "**Sources:**");
    for (const [label, url] of topic.sources) lines.push("- [" + label + "](" + url + ")");
  }
  lines.push("", "## Verification boundary", "", "A plan, source link, generated file, automated unit test or successful frontend build does not prove that the requested game works in the live studio. Verify each required mechanic, saved/reopened project, target device, multiplayer path and release requirement separately.");
  return lines.join("\n");
}
