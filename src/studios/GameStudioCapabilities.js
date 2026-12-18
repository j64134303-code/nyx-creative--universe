/**
 * NYX Game Studio's genre and production capability registry.
 *
 * This registry separates a creator's intended genre from the currently
 * available playable runtime archetype. It prevents the planner/UI from
 * claiming a genre has a dedicated runtime when it is only a design profile.
 */
export const GAME_GENRES = Object.freeze([
  ["action","Action","Combat, traversal, timing and reactive encounters.","topdown","prototype"],
  ["adventure","Adventure","Exploration, discovery, puzzles and story progression.","topdown","prototype"],
  ["action-adventure","Action-adventure","Exploration combined with combat and progression.","topdown","prototype"],
  ["platformer","Platformer","Precision movement, jumping, hazards and checkpoints.","platformer","prototype"],
  ["metroidvania","Metroidvania","Interconnected exploration gated by abilities.","platformer","planned"],
  ["rpg","Role-playing game","Characters, quests, stats, dialogue and branching choices.","topdown","planned"],
  ["jrpg","JRPG","Party-based progression, story arcs and turn-based encounters.","topdown","planned"],
  ["tactical-rpg","Tactical RPG","Grid-based movement, positioning and tactical turns.","topdown","planned"],
  ["shooter","Shooter","Aiming, projectiles, enemies and combat arenas.","arena","prototype"],
  ["fps","First-person shooter","First-person camera, aiming, weapons and 3D levels.","3d-first-person","planned"],
  ["survival","Survival","Resource gathering, crafting, needs and environmental threats.","topdown","planned"],
  ["horror","Horror","Atmosphere, vulnerability, suspense and threat pacing.","topdown","planned"],
  ["stealth","Stealth","Detection, concealment, patrols and infiltration.","topdown","planned"],
  ["racing","Racing","Vehicle handling, tracks, opponents and timing.","racing","prototype"],
  ["sports","Sports","Rules, teams, scoring, physics and match flow.","sports","planned"],
  ["fighting","Fighting","Combatants, move sets, timing, combos and rounds.","arena","planned"],
  ["battle-royale","Battle royale","Large matches, shrinking safe zones and survival.","3d-third-person","planned"],
  ["moba","MOBA","Team lanes, roles, objectives and ability combat.","topdown","planned"],
  ["strategy","Strategy","Long-term planning, resource allocation and victory conditions.","strategy","planned"],
  ["rts","Real-time strategy","Real-time units, construction and tactical command.","strategy","planned"],
  ["city-builder","City builder","Zoning, infrastructure, simulation and city growth.","simulation","planned"],
  ["management","Management","Staff, budgets, production chains and optimisation.","simulation","planned"],
  ["simulation","Simulation","Rule-driven models of real or imagined systems.","simulation","planned"],
  ["life-sim","Life simulation","Needs, relationships, routines and emergent events.","simulation","planned"],
  ["farming","Farming","Crops, seasons, animals, crafting and trade.","simulation","planned"],
  ["sandbox","Sandbox","Open-ended systems and player-directed goals.","topdown","planned"],
  ["open-world","Open-world","Large explorable spaces, activities and systemic events.","3d-third-person","planned"],
  ["puzzle","Puzzle","Logic, spatial reasoning, patterns and state changes.","puzzle","prototype"],
  ["physics-puzzle","Physics puzzle","Forces, collision, momentum and object manipulation.","puzzle","planned"],
  ["rhythm","Rhythm","Beat timing, scoring and synchronised feedback.","rhythm","planned"],
  ["music","Music game","Musical interaction, performance and composition play.","rhythm","planned"],
  ["visual-novel","Visual novel","Character routes, dialogue choices and story branches.","narrative","planned"],
  ["interactive-fiction","Interactive fiction","Choice-driven narrative and stateful consequences.","narrative","planned"],
  ["roguelike","Roguelike","Procedural runs, permadeath and systemic replayability.","topdown","planned"],
  ["deck-builder","Deck builder","Card pools, synergies, turns and strategic encounters.","card","planned"],
  ["idle","Idle / incremental","Automation, upgrades and long-term progression.","simulation","planned"],
  ["educational","Educational","Learning objectives, practice and feedback loops.","narrative","planned"],
  ["party","Party game","Short competitive or cooperative mini-games.","arena","planned"],
  ["co-op","Cooperative","Shared objectives, roles and team coordination.","topdown","prototype"],
  ["multiplayer","Multiplayer","Synchronous or asynchronous multi-player interaction.","networked","prototype"],
  ["mmo","Massively multiplayer","Persistent shared worlds and server-authoritative systems.","networked","planned"],
  ["experimental","Experimental","Novel mechanics that do not fit established genres.","custom","planned"]
].map(([id,label,description,archetype,status]) => Object.freeze({id,label,description,archetype,status})));

export const GAME_RUNTIME_ARCHETYPES = Object.freeze([
  {id:"collect",label:"Collect & avoid",runtime:"2D Canvas",status:"playable"},
  {id:"runner",label:"Endless runner",runtime:"2D Canvas",status:"playable"},
  {id:"topdown",label:"Top-down explorer",runtime:"2D Canvas",status:"playable"},
  {id:"platformer",label:"Platform jumper",runtime:"2D Canvas",status:"playable"},
  {id:"puzzle",label:"Grid puzzle",runtime:"2D Canvas",status:"playable"},
  {id:"racing",label:"Top-down racing",runtime:"2D Canvas",status:"playable"},
  {id:"arena",label:"Arena combat",runtime:"2D Canvas",status:"playable"},
  {id:"3d-first-person",label:"3D first-person",runtime:"WebGL",status:"planned"},
  {id:"3d-third-person",label:"3D third-person",runtime:"WebGL",status:"planned"},
  {id:"strategy",label:"Strategy simulation",runtime:"2D / simulation",status:"planned"},
  {id:"simulation",label:"Simulation",runtime:"2D / simulation",status:"planned"},
  {id:"narrative",label:"Narrative",runtime:"UI / state machine",status:"planned"},
  {id:"rhythm",label:"Rhythm",runtime:"Audio-synchronised",status:"planned"},
  {id:"card",label:"Card battler",runtime:"UI / rules engine",status:"planned"},
  
  {id:"networked",label:"Networked multiplayer",runtime:"Supabase Realtime input relay",status:"prototype"},
  {id:"custom",label:"Custom mechanics",runtime:"Adaptive runtime",status:"planned"}
].map(item=>Object.freeze(item)));

export function getGameGenre(id) {
  return GAME_GENRES.find(genre=>genre.id===String(id||"").toLowerCase()) || GAME_GENRES.find(genre=>genre.id==="experimental");
}

export function getRuntimeArchetype(id) {
  return GAME_RUNTIME_ARCHETYPES.find(item=>item.id===String(id||"")) || null;
}

/** Match creator language to likely genres without forcing one fixed template. */
export function classifyGameConcept(prompt) {
  const text=String(prompt||"").toLowerCase();
  const aliases={
    "open-world":["open world","open-world","massive world","explore freely"],
    "rpg":["rpg","role playing","role-playing","level up","skill tree"],
    "horror":["horror","scary","terrifying","haunted","survival horror"],
    "racing":["racing","race car","driving","vehicles","motorbike"],
    "platformer":["platformer","jumping game","side scroller","side-scroller"],
    "shooter":["shooter","shooting","gunplay","projectiles"],
    "strategy":["strategy","tactical","real time strategy","rts"],
    "simulation":["simulation","simulator","simulate"],
    "puzzle":["puzzle","riddle","logic game"],
    "rhythm":["rhythm","music game","beat game"],
    "survival":["survival","crafting","gather resources"],
    "visual-novel":["visual novel","dialogue choices","branching story"],
    "sports":["football","soccer","basketball","tennis","sports game"],
    "farming":["farming","farm simulator","grow crops"],
    "multiplayer":["multiplayer","online co-op","play with friends"]
  };
  const matches=[];
  for(const [genre,terms] of Object.entries(aliases)) if(terms.some(term=>text.includes(term))) matches.push(genre);
  const sourceTypes=[];
  if(/movie|film|scene|cinematic/.test(text))sourceTypes.push("film");
  if(/song|music video|\bmusic\b|album|audio/.test(text))sourceTypes.push("music");
  if(/documentary|historical|history|real event/.test(text))sourceTypes.push("documentary");
  if(/book|novel|chapter|story/.test(text))sourceTypes.push("written-story");
  if(/photo|picture|image|artwork/.test(text))sourceTypes.push("visual-art");
  return {
    genres:matches.length?matches:["experimental"],
    sourceTypes,
    needsCustomMechanics:matches.length===0,
    needsHumanReview:sourceTypes.length>0,
    promptLength:String(prompt||"").length
  };
}

/** Build an honest, serialisable brief for downstream specialist studios. */
export function createGameProjectManifest({title="Untitled NYX Game",prompt="",genreIds=[],targetPlatforms=["web"],players="single",scope="prototype"}={}) {
  const inferred=classifyGameConcept(prompt);
  const ids=[...new Set([...(Array.isArray(genreIds)?genreIds:[]),...inferred.genres])];
  const genres=ids.map(getGameGenre);
  const platforms=[...new Set((Array.isArray(targetPlatforms)?targetPlatforms:[]).map(x=>String(x).toLowerCase()).filter(Boolean))];
  const multiplayer=players!=="single"||genres.some(g=>["multiplayer","mmo","co-op"].includes(g.id));
  const multiplayerMode=["online","local-coop","local-versus"].includes(players)?players:(players==="co-op"?"local-coop":multiplayer?"planned":"single");
  return {
    schemaVersion:1,
    title:String(title||"Untitled NYX Game").trim().slice(0,120),
    source:{prompt:String(prompt||""),adaptationTypes:inferred.sourceTypes,requiresRightsReview:inferred.sourceTypes.length>0},
    genres:genres.map(g=>({id:g.id,label:g.label,archetype:g.archetype,capabilityStatus:g.status})),
    runtimeArchetypes:[...new Set(genres.map(g=>g.archetype))],
    targetPlatforms:platforms.length?platforms:["web"],
    multiplayer:{requested:multiplayer,mode:multiplayerMode,maxPlayers:multiplayerMode==="online"||multiplayerMode==="local-coop"||multiplayerMode==="local-versus"?4:1,implementationStatus:multiplayerMode==="online"?"online-realtime-input-prototype":multiplayerMode==="local-coop"||multiplayerMode==="local-versus"?"local-multiplayer-playable":multiplayer?"planned":"not-requested"},
    scope:["prototype","vertical-slice","full-production"].includes(scope)?scope:"prototype",
    production:{designBrief:"ready",playableRuntime:"prototype-only",worldEditor:"planned",assetPipeline:"planned",automatedQa:"planned",publishing:"planned"},
    capabilityNotice:"Offline local co-op supports up to four players. Online rooms use realtime input relay in the NYX Game Studio workspace; this is a prototype, not a server-authoritative competitive netcode service. Standalone HTML exports retain offline play."
  };
}
