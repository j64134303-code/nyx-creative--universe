const clean = (value, max = 240) => String(value ?? "").replace(/[<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const asList = value => (Array.isArray(value) ? value : value == null ? [] : [value]).map(item => clean(typeof item === "string" ? item : item?.name || item?.id || item?.description || "", 240)).filter(Boolean);

export const GAMEPLAY_CAPABILITY_CATALOG = Object.freeze([
  { id: "movement-and-traversal", label: "Player movement and traversal", patterns: [/\b(move|movement|walk|run|jump|climb|parkour|traversal|platforming|swim)\b/i], systems: ["player-controller"], implementation: "runtime" },
  { id: "health-and-combat", label: "Health, damage and combat rules", patterns: [/\b(combat|fight|attack|weapon|enemy|boss|damage|health|defend|guard)\b/i], systems: ["health-and-combat"], implementation: "runtime" },
  { id: "inventory-and-equipment", label: "Inventory and equipment", patterns: [/\b(inventory|collect|pickup|equipment|equip|item|loot)\b/i], systems: ["inventory-and-equipment"], implementation: "runtime" },
  { id: "quests-and-objectives", label: "Objectives and quest progression", patterns: [/\b(objective|mission|quest|goal|campaign|level progression)\b/i], systems: ["objectives-and-quests"], implementation: "runtime" },
  { id: "rescue-and-evacuation", label: "Rescue, escort and evacuation loop", patterns: [/\b(rescue|evacuat\w*|escort(?:ing)? survivors?|stranded people|search and rescue)\b/i], specialistMode: "rescue", implementation: "specialist" },
  { id: "investigation-and-deduction", label: "Evidence, suspects and deduction", patterns: [/\b(investigat\w*|evidence|clue|deduction|suspect|forensic|case file)\b/i], specialistMode: "investigation", implementation: "specialist" },
  { id: "horror-and-threat-pressure", label: "Horror, pursuit and threat pressure", patterns: [/\b(horror|stalk\w*|monster|fear|flashlight|hide from|sanity)\b/i], specialistMode: "horror", implementation: "specialist" },
  { id: "dialogue-and-negotiation", label: "Dialogue, negotiation and relationships", patterns: [/\b(dialogue|conversation|talk to|negotia\w*|relationship|persuad\w*|social interaction)\b/i], systems: ["dialogue-and-branching-choices", "world-flags-and-conditionals"], implementation: "runtime" },
  { id: "npc-behaviour", label: "NPC behaviour and memory", patterns: [/\b(npc|villager|companion|ally|patrol\\w*|guard|enemy ai|character ai|behavio\w* tree)\b/i], systems: ["npc-state-machines", "npc-perception-memory"], implementation: "runtime" },
  { id: "crafting-and-resources", label: "Crafting and resource gathering", patterns: [/\b(craft\w*|recipe|gather\w*|harvest\w*|mine resources|forage)\b/i], systems: ["crafting", "inventory-and-equipment"], implementation: "runtime" },
  { id: "economy-and-trading", label: "Economy, markets and trading", patterns: [/\b(economy|currency|trading|merchant|market|buy|sell|prices?)\b/i], systems: ["economy-and-trading"], implementation: "runtime" },
  { id: "building-and-world-editing", label: "Construction and world editing", patterns: [/\b(build(?:ing)? (?:a )?(?:base|city|settlement|structure)|place structures|terraform|reshape the world|edit the world|player.?authored routes?)\b/i], systems: ["building-and-placement"], implementation: "runtime" },
  { id: "vehicle-handling", label: "Vehicles and vehicle handling", patterns: [/\b(vehicle|driv\w*|steer\w*|racing|car|truck|motorbike|aircraft|spaceship|boat)\b/i], systems: ["vehicle-kinematics"], implementation: "runtime" },
  { id: "survival-needs", label: "Hunger, thirst, temperature and survival needs", patterns: [/\b(hunger|thirst|starv\w*|dehydrat\w*|body temperature|hypothermia|heatstroke|fatigue|sleep deprivation|infection|bleeding)\b/i], systems: ["survival-needs", "status-effects", "health-and-combat"], implementation: "runtime" },
  { id: "dynamic-weather-and-climate", label: "Dynamic weather and climate simulation", patterns: [/\b(weather|climate|storm system|rainfall|flood simulation|seasonal weather|living weather)\b/i], systems: ["environment-and-weather"], implementation: "runtime" },
  { id: "ecosystem-simulation", label: "Living ecosystems and creature ecology", patterns: [/\b(ecosystem|food chain|wildlife simulation|creature ecology|migration|predator.?prey)\b/i], systems: [], implementation: "build-required", reason: "A living ecosystem simulation is not a connected gameplay system yet." },
  { id: "advanced-navigation-and-schedules", label: "Navigation meshes and scheduled NPC lives", patterns: [/\b(navigation mesh|navmesh|daily schedule|work schedule|routines|dynamic npc schedule)\b/i], systems: [], implementation: "build-required", reason: "Navigation meshes and persistent NPC schedules require a dedicated AI simulation layer." },
  { id: "advanced-physics-and-destruction", label: "Advanced rigid-body physics and destruction", patterns: [/\b(rigid.?body|ragdoll|vehicle physics|destructible|destruction physics|joint constraints|soft body)\b/i], systems: ["advanced-physics"], implementation: "build-required", reason: "The advanced physics adapter is not connected; basic runtime collision support is not equivalent." },
  { id: "procedural-world-generation", label: "Procedural world and region generation", patterns: [/\b(procedural(?:ly)? generat\w*|randomized world|infinite world|world generation|generated biomes)\b/i], systems: ["world-state"], implementation: "runtime" },
  { id: "branching-story-and-consequences", label: "Branching story and persistent consequences", patterns: [/\b(branching|multiple endings|choices? and consequences|story branches|narrative choices)\b/i], systems: ["dialogue-and-branching-choices", "world-flags-and-conditionals"], implementation: "runtime" },
  { id: "rhythm-and-timing", label: "Rhythm and beat timing", patterns: [/\b(rhythm|beat matching|timing windows|dance choreography|karaoke)\b/i], specialistMode: "rhythm", implementation: "specialist" },
  { id: "music-composition-and-harmony", label: "Music composition, chord and harmony gameplay", patterns: [/\b(musical chords?|harmony|harmonies|conduct.*music|compose music|music composition)\b/i], systems: [], implementation: "build-required", reason: "Interactive music composition and harmony-driven world logic need a dedicated audio/gameplay system; beat timing alone is not enough." },
  { id: "time-loop-state", label: "Time-loop and timeline reset mechanics", patterns: [/\b(time loop|time-loop|rewind the timeline|repeat the same day|reset the timeline|temporal loop)\b/i], systems: [], implementation: "build-required", reason: "A versioned timeline snapshot, reset rules and persistent loop-memory system are not connected." },
  { id: "armored-vehicle-combat", label: "Armored vehicle and turret combat", patterns: [/\b(tank combat|tank battle|armored vehicle|armoured vehicle|turret combat)\b/i], systems: ["vehicle-kinematics", "advanced-physics"], implementation: "build-required", reason: "Advanced vehicle physics, armor damage zones and turret systems are not connected." },
  { id: "cinematic-sequences", label: "Cinematic sequence timeline, camera, actor and cue control", patterns: [/\b(cutscenes?|cinematics?(?: sequence)?s?|camera directions?|cinematic timelines?)\b/i], systems: ["cinematic-sequencing"], implementation: "runtime" },
  { id: "cinematic-audio-synchronization", label: "Lip-sync, voice synchronization and spatial audio", patterns: [/\b(voice.?sync|lip.?sync|spatial audio|synchronized dialogue|adaptive cinematic audio)\b/i], systems: [], implementation: "build-required", reason: "Timeline cues exist, but production-grade lip-sync, synchronized dialogue and spatial audio adapters are not connected." },
  { id: "authoritative-multiplayer", label: "Online multiplayer and shared authoritative state", patterns: [/\b(multiplayer|online co.?op|matchmaking|shared online world|networked players)\b/i], systems: ["online-authority"], implementation: "build-required", reason: "Authoritative networking, matchmaking, synchronization and anti-cheat are not connected." },
  { id: "persistent-online-world", label: "Persistent online world services", patterns: [/\b(persistent online|always.?on world|shared persistent world|world persists while offline)\b/i], systems: ["online-authority"], implementation: "build-required", reason: "Persistent online world services and server authority are not connected." },
  { id: "creator-defined-mechanics", label: "Creator-defined or newly invented mechanics", patterns: [], systems: [], implementation: "build-required", reason: "A creator-defined mechanic must be decomposed into testable rules and implemented before it can be certified." }
]);

const DIMENSION_PATTERNS = [
  ["2d", /\b(2d|two.?dimensional|sprite.?based)\b/i],
  ["2.5d", /\b(2\.5d|isometric|depth.?layered|2d with depth)\b/i],
  ["3d", /\b(3d(?![- ]depth)|three.?dimensional|first.?person|third.?person|over.?the.?shoulder|volumetric world|open.?world|massive world|seamless world|flying mounts?)\b/i],
];

export function createGameCapabilityPlan({
  brief = "",
  genres = [],
  mechanics = [],
  features = [],
  gameMode = "custom",
  dimensions = [],
  targetPlatforms = ["browser"],
  runtimeSystems = [],
  specialistModes = []
} = {}) {
  const source = clean([brief, ...asList(mechanics), ...asList(features)].join(" "), 12000);
  const genreList = asList(genres);
  const mechanicList = [...new Set([...asList(mechanics), ...asList(features)])];
  const detected = GAMEPLAY_CAPABILITY_CATALOG.filter(item => item.patterns.some(pattern => pattern.test(source)));
  const implemented = [];
  const buildRequired = [];
  const requiredRuntimeSystems = new Set();
  const coveredMechanics = new Set();

  for (const capability of detected) {
    const systemsReady = (capability.systems || []).every(id => runtimeSystems.includes(id));
    const specialistReady = capability.specialistMode ? specialistModes.includes(capability.specialistMode) : true;
    const ready = capability.implementation === "runtime"
      ? systemsReady
      : capability.implementation === "specialist"
        ? specialistReady
        : false;
    for (const system of capability.systems || []) requiredRuntimeSystems.add(system);
    const record = {
      id: capability.id,
      label: capability.label,
      implementation: ready ? capability.implementation : "build-required",
      ready,
      requiredSystems: [...(capability.systems || [])],
      specialistMode: capability.specialistMode || null,
      reason: ready ? null : capability.reason || (capability.specialistMode ? "The required specialist gameplay engine is not registered." : "One or more required runtime systems are not connected.")
    };
    (ready ? implemented : buildRequired).push(record);
    for (const mechanic of mechanicList) {
      if (capability.patterns.some(pattern => pattern.test(mechanic))) coveredMechanics.add(mechanic);
    }
  }

  const creatorDefinedMechanics = mechanicList.filter(mechanic => !coveredMechanics.has(mechanic));
  for (const mechanic of creatorDefinedMechanics) {
    buildRequired.push({
      id: "creator-defined-mechanic",
      label: mechanic,
      implementation: "build-required",
      ready: false,
      requiredSystems: [],
      specialistMode: null,
      reason: "This authored mechanic has not yet been mapped to a verified runtime or specialist system."
    });
  }

  const explicitDimensions = asList(dimensions).flatMap(value => value.toLowerCase().split(/[,;+]/).map(item => item.trim()));
  const dimensionSource = [source, ...explicitDimensions].join(" ");
  const requestedDimensions = [...new Set(DIMENSION_PATTERNS.filter(([, pattern]) => pattern.test(dimensionSource)).map(([id]) => id))];
  const dimensionModes = requestedDimensions.length ? requestedDimensions : ["2d"];
  const experienceLayers = [...new Set([...( /\b(cinematic|interactive movie|cutscene|film.?like|camera direction)\b/i.test(dimensionSource) ? ["cinematic"] : []), ...( /\b(simulation|simulator|ecosystem|system dynamics|living world|weather)\b/i.test(dimensionSource) ? ["simulation"] : [])])];
  const hybridRequested = /\b(hybrid|mixed.?dimension|multiple renderers|combine 2d and 3d|2d and 3d)\b/i.test(dimensionSource) || dimensionModes.length > 1 || (dimensionModes.length + experienceLayers.length > 1);
  const renderers = dimensionModes.map(mode => {
    if (mode === "2d") return { mode, availability: "connected", ready: true, note: "Browser 2D renderer and touch/keyboard input are connected." };
    if (mode === "2.5d") return runtimeSystems.includes("rendering-2-5d")
      ? { mode, availability: "connected", ready: true, note: "Layered depth, parallax, perspective projection and depth sorting are available in the shared runtime." }
      : { mode, availability: "composition-required", ready: false, note: "The shared layered depth and parallax composition runtime must be connected." };
    if (mode === "3d") return { mode, availability: targetPlatforms.includes("browser") ? "browser-prototype" : "adapter-required", ready: false, note: "A browser WebGL scene starter exists, but full asset, rigging, animation, physics and performance pipelines are not certified." };
    if (mode === "cinematic") return { mode, availability: "adapter-required", ready: false, note: "Cinematic sequencing, camera tracks, synchronized dialogue and adaptive audio need a connected production pipeline." };
    return { mode, availability: "partial-runtime", ready: false, note: "Deterministic simulation primitives exist; the requested simulation domain still needs its specific rules, validation and balancing." };
  });

  return {
    version: 1,
    genrePolicy: "open-ended",
    genres: genreList,
    genreMapping: genreList.map(genre => {
      const normalized = genre.replace(/-/g, " ");
      const mapped = GAMEPLAY_CAPABILITY_CATALOG.some(item => item.id === genre || item.patterns.some(pattern => pattern.test(normalized)));
      return { genre, mapped, mappingStatus: mapped ? "capability-family-recognized" : "creator-defined-decomposition", policy: "decompose-into-capabilities" };
    }),
    gameMode,
    detectedCapabilities: detected.map(item => item.id),
    implementedCapabilities: implemented,
    buildRequiredCapabilities: buildRequired,
    requiredRuntimeSystems: [...requiredRuntimeSystems],
    missingRuntimeSystems: [...requiredRuntimeSystems].filter(id => !runtimeSystems.includes(id)),
    creatorDefinedMechanics,
    dimensionPlan: {
      requested: dimensionModes,
      experienceLayers,
      simulationLayer: experienceLayers.includes("simulation"),
      cinematicLayer: experienceLayers.includes("cinematic"),
      hybrid: hybridRequested,
      renderers,
      selectedComposition: hybridRequested ? "compose-compatible-renderers-and-experience-layers" : dimensionModes[0],
      status: renderers.every(renderer => renderer.ready) ? "ready" : "mixed-or-adapter-work-required"
    },
    designRequired: genreList.some(genre => !GAMEPLAY_CAPABILITY_CATALOG.some(item => item.id === genre || item.patterns.some(pattern => pattern.test(genre.replace(/-/g, " "))))) && detected.length === 0 && mechanicList.length === 0,
    summary: {
      detected: detected.length,
      implemented: implemented.length,
      buildRequired: buildRequired.length,
      creatorDefined: creatorDefinedMechanics.length
    }
  };
}
