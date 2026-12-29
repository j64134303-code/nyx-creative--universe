import { GAME_ENGINE_CONTRACT_VERSION } from "../../supabase/functions/_shared/nyx-production-contract.js";
import { describeGameGenreEngine } from "./GameGenreEngineRuntime.js";
/**
 * NYX Game Creation — data-driven genre and gameplay-loop resolver.
 * Profiles describe implementation needs; they are not claims that every renderer exists.
 */
export const GAME_GENRE_SYSTEMS = Object.freeze({
 racing:{loop:["choose vehicle","accelerate and steer","read track and rivals","manage grip, braking and boost","finish race and compare results"],mechanics:["vehicle handling","track checkpoints","lap timing","opponent racing lines","surface grip","boost and braking"],state:["speed","gear","lap","checkpoint","race position","vehicle condition"],inputs:["steer","accelerate","brake","boost"],needs:["vehicle-physics","track-rendering","race-ai"]},
 sports:{loop:["select team or athlete","start match","control possession or play","resolve scoring opportunities","finish match and record statistics"],mechanics:["ball control","rules and fouls","team roles","scoring","match clock","opponent tactics"],state:["score","clock","possession","stamina","match phase"],inputs:["move","pass","shoot","defend"],needs:["sports-rules","team-ai","animation"]},
 rhythm:{loop:["calibrate timing","read note patterns","hit input windows","build combo","score accuracy and rank"],mechanics:["beat map","timing windows","combo","multipliers","difficulty chart","latency calibration"],state:["song position","combo","accuracy","score","rank"],inputs:["tap","hold","release"],needs:["audio-clock","chart-authoring","latency-calibration"]},
 puzzle:{loop:["inspect board or space","understand constraints","test a move","receive rule feedback","solve and unlock next challenge"],mechanics:["state-space rules","valid moves","hint system","undo","difficulty progression","solution validation"],state:["board state","moves","hints","elapsed time","completion"],inputs:["select","place","rotate","undo"],needs:["puzzle-rule-engine","level-validation"]},
 strategy:{loop:["survey map and resources","plan economy and units","issue orders","resolve outcomes","adapt and expand"],mechanics:["turn order","resource economy","unit counters","fog of war","territory","AI planning"],state:["resources","units","territory","turn","diplomacy"],inputs:["select unit","move","build","research","end turn"],needs:["pathfinding","strategy-ai","simulation"]},
 "tower-defense":{loop:["inspect incoming route","earn resources","place defenses","survive enemy waves","upgrade and adapt"],mechanics:["wave scheduler","target priorities","tower range","damage types","upgrade trees","leaks and lives"],state:["wave","currency","lives","tower roster","enemy route"],inputs:["place","upgrade","sell","start wave"],needs:["wave-director","pathfinding","targeting"]},
 stealth:{loop:["study patrol patterns","choose route and cover","manage visibility and noise","complete objective","escape undetected"],mechanics:["visibility cones","sound propagation","suspicion","cover","distraction","alert escalation"],state:["visibility","noise","suspicion","alert level","objective"],inputs:["crouch","move","hide","distract","interact"],needs:["perception-ai","navigation","sound-simulation"]},
 horror:{loop:["explore uncertain space","discover clues and resources","manage threat and vulnerability","make consequential choices","survive or reach an ending"],mechanics:["threat director","scarcity","suspense pacing","safe zones","clue logic","branching consequences"],state:["threat","resources","clues","story flags"],inputs:["move","inspect","hide","collect key","collect baton","attack","unlock exit"],needs:["threat-director","lighting-audio","narrative-state"]},
 "role-playing":{loop:["create character","explore and accept quests","resolve encounters","earn experience and equipment","develop build and story"],mechanics:["attributes","classes or builds","quests","dialogue checks","loot tables","progression curves"],state:["level","experience","attributes","inventory","quest flags","reputation"],inputs:["move","interact","ability","inventory","dialogue choice"],needs:["character-progression","quest-graph","content-database"]},
 "escape-room":{loop:["inspect a self-contained space","discover objects, symbols and hidden mechanisms","combine clues and solve linked puzzles","unlock new spaces","escape and validate the solution"],mechanics:["environmental interaction","inventory combinations","multi-step puzzle dependencies","hint ladder","stateful locks","solution validation"],state:["room state","collected items","solved mechanisms","clue notebook","elapsed time"],inputs:["inspect","collect","combine","rotate","enter code","unlock"],needs:["escape-room-interaction","puzzle-dependency-graph","environmental-clue-system"]},
 "tank-combat":{loop:["select and configure an armored vehicle","read terrain and mission objectives","maneuver and coordinate fictional combat systems","complete objectives and manage vehicle condition","unlock vehicles and missions"],mechanics:["vehicle handling","armor zones as game stats","cooldown-based fictional weapons","terrain traversal","mission objectives","AI opponents"],state:["vehicle condition","crew roles","mission progress","abstract combat resources","unlocked vehicles"],inputs:["drive","aim","fire","switch equipment","repair","interact"],needs:["vehicle-physics","combat-gameplay","mission-director"]},
 "alien-survival":{loop:["explore an unfamiliar environment","identify alien ecology and threats","gather resources and secure shelter","adapt equipment and tactics","survive or reach extraction"],mechanics:["alien behavior profiles","environmental hazards","resource scarcity","adaptive threat director","shelter and crafting","extraction objectives"],state:["health","resources","threat state","research discoveries","shelter integrity"],inputs:["move","scan","gather","craft","hide","extract"],needs:["creature-ai","survival-simulation","environmental-storytelling"]},
 "extinct-animal-world":{loop:["explore a prehistoric habitat","observe and identify extinct species","track ecological relationships","survive changing environmental conditions","protect, study or restore habitats"],mechanics:["species behavior","habitat simulation","food-web relationships","migration","weather and seasons","non-lethal observation"],state:["species sightings","habitat health","research log","player supplies","ecosystem balance"],inputs:["observe","track","document","feed","protect","navigate"],needs:["creature-animation","ecosystem-simulation","species-content-library"]},
 "rescue-adventure":{loop:["assess a changing emergency scene","locate people needing help","choose safe routes and allocate supplies","perform rescue objectives","evacuate and review outcomes"],mechanics:["rescue priorities","dynamic hazards","route planning","limited supplies","team coordination","consequence tracking"],state:["people located","evacuation status","supplies","hazard state","mission score"],inputs:["move","inspect","assist","carry","coordinate","evacuate"],needs:["rescue-objective-system","navigation","character-ai"]},
 "villain-simulator":{loop:["create a villain identity and motive","build influence and a lair","recruit or negotiate with factions","make strategic choices with consequences","face rivals and shape an ending"],mechanics:["reputation","faction relationships","resource management","branching choices","rival AI","nonlinear objectives"],state:["influence","resources","faction trust","story flags","rival pressure"],inputs:["plan","negotiate","build","command","choose","inspect"],needs:["faction-simulation","branching-narrative","strategy-ai"]},
 survival:{loop:["scavenge","monitor needs and threats","craft or build","prepare for changing conditions","endure and expand"],mechanics:["hunger and thirst","temperature","durability","resource nodes","crafting recipes","threat escalation"],state:["health","needs","resources","equipment","day cycle"],inputs:["gather","craft","build","use","defend"],needs:["survival-simulation","crafting","world-director"]},
 simulation:{loop:["configure a system","observe interacting variables","make interventions","measure outcomes","optimize scenarios"],mechanics:["causal variables","time progression","resource flows","constraints","events","scenario controls"],state:["simulation clock","entities","resources","metrics","events"],inputs:["configure","inspect","pause","advance time"],needs:["simulation-scheduler","domain-model"]},
 "city-builder":{loop:["zone land","provide services","balance budget and demand","respond to city events","grow a resilient city"],mechanics:["zoning","citizen demand","utilities","traffic","taxation","service coverage"],state:["population","budget","happiness","traffic","utilities"],inputs:["zone","place building","set budget","inspect"],needs:["agent-simulation","road-network","economy"]},
 farming:{loop:["prepare land","plant and care","manage seasons and resources","harvest and sell","reinvest and expand"],mechanics:["soil","crop growth stages","weather","seasons","livestock","market prices"],state:["calendar","soil","crop stages","inventory","currency"],inputs:["till","plant","water","harvest","trade"],needs:["calendar-simulation","growth-system","economy"]},
 fighting:{loop:["read opponent","control spacing","execute attacks and defense","manage meter and recovery","win rounds"],mechanics:["hitboxes","frame windows","combos","stun","guard","round rules"],state:["health","meter","stun","round","timer"],inputs:["move","light attack","heavy attack","guard","special"],needs:["combat-timing","animation","input-buffer"]},
 flight:{loop:["configure craft","take off","navigate and manage systems","complete mission or landing","review flight performance"],mechanics:["thrust","lift and drag","attitude","navigation","fuel","weather"],state:["altitude","airspeed","heading","fuel","damage"],inputs:["pitch","roll","yaw","throttle"],needs:["flight-dynamics","instrument-panel","world-streaming"]},
 party:{loop:["join round","understand quick rules","compete or cooperate","score round","rotate challenge"],mechanics:["short rounds","shared scoring","randomized prompts","team assignment","spectator feedback"],state:["players","round","scores","teams","turn"],inputs:["simple action","vote","draw","answer"],needs:["session-management","minigame-framework"]},
 "visual-novel":{loop:["read scene","choose response","change relationships or flags","branch to new scenes","reach route ending"],mechanics:["scene graph","choice conditions","relationship variables","route locks","ending evaluation"],state:["scene id","story flags","relationships","inventory","ending"],inputs:["choose dialogue","inspect log","save route"],needs:["branching-narrative","content-authoring"]},
 detective:{loop:["survey scene","collect evidence","connect clues","test hypotheses","present conclusion"],mechanics:["evidence graph","deduction board","contradictions","interviews","case state"],state:["evidence","hypotheses","suspect trust","case status"],inputs:["inspect","question","link clues","accuse"],needs:["evidence-graph","dialogue-state"]},
 "open-world":{loop:["choose destination","traverse a living world","discover activities and encounters","change world state","unlock opportunities"],mechanics:["world regions","streaming boundaries","dynamic events","fast travel","factions","persistent consequences"],state:["region","world flags","faction standing","discovered locations","time"],inputs:["traverse","interact","map","vehicle"],needs:["world-streaming","navigation","world-simulation"]},
 "creative-adaptation-and-imagination":{loop:["interpret source themes and characters","translate them into player verbs","build interactive scenes or systems","let choices alter events","reach authored outcomes"],mechanics:["source-to-mechanic mapping","interactive set pieces","character agency","branching outcomes","music or documentary interaction"],state:["adaptation progress","story flags","player choices","scene state"],inputs:["explore","choose","perform","interact"],needs:["adaptation-planner","rights-review","custom-content"]}
});
export const GAME_GENRE_CATALOG = Object.freeze([
 "action-adventure","action-rpg","action-platformer","arena-brawler","beat-em-up","bullet-hell","metroidvania","soulslike","hack-and-slash","hero-shooter","tactical-shooter","first-person-shooter","third-person-shooter","extraction-shooter","looter-shooter","battle-royale","moba","auto-battler","card-battler","deck-builder","collectible-card-game","digital-board-game","tabletop-adaptation","dice-game","tile-placement","match-three","word-game","trivia","logic-puzzle","physics-puzzle","escape-room","hidden-object","point-and-click","adventure-puzzle","walking-simulator","interactive-fiction","text-adventure","choose-your-own-adventure","visual-novel","otome","dating-sim","romance","life-simulation","social-simulation","relationship-simulation","job-simulation","business-simulation","vehicle-simulation","flight-simulation","space-flight-simulation","train-simulation","fishing","hunting","cooking","restaurant-management","tycoon","colony-simulation","god-game","ecosystem-simulation","medical-simulation","educational-simulation","historical-simulation","grand-strategy","real-time-strategy","turn-based-strategy","4x-strategy","tactical-strategy","tower-defense","tower-offense","auto-chess","wargame","military-simulation","sports-management","racing-simulation","kart-racing","arcade-racing","street-racing","driving","motorcycle-racing","football-management","sports-arcade","rhythm-action","music-creation","dance","karaoke","music-adventure","survival-horror","psychological-horror","cosmic-horror","stealth-action","immersive-sim","heist","detective-mystery","crime","noir","superhero","fantasy","science-fiction","cyberpunk","post-apocalyptic","western","historical-fiction","mythology","cozy","relaxation","idle","incremental","clicker","endless-runner","precision-platformer","rhythm-platformer","party-minigame","social-deduction","asymmetric-multiplayer","co-op-adventure","massively-multiplayer-online","persistent-world","open-world","sandbox","creative-adaptation-and-imagination","experimental"
]);
const aliases={"endless-runner":"runner",rpg:"role-playing",football:"sports",soccer:"sports",basketball:"sports",music:"rhythm",song:"rhythm","interactive-movie":"creative-adaptation-and-imagination","interactive-series":"creative-adaptation-and-imagination","documentary-game":"creative-adaptation-and-imagination",sandbox:"open-world","fps":"first-person-shooter","tps":"third-person-shooter","jrpg":"role-playing","mmorpg":"massively-multiplayer-online","moba":"moba","4x":"4x-strategy","visual-novel":"visual-novel","point-and-click-adventure":"point-and-click","match-3":"match-three","battle-royale":"battle-royale","tower-defence":"tower-defense","real-time-strategy":"real-time-strategy"};
const clean=value=>String(value??"").trim().toLowerCase().replaceAll("_","-").replaceAll(" ","-");
const list=value=>(Array.isArray(value)?value:value==null?[]:[value]).map(clean).filter(Boolean);
const authoredList=value=>(Array.isArray(value)?value:value==null?[]:[value]).map(item=>String(item??"").trim()).filter(Boolean);
function hasPositiveGenreMention(source, genre) {
 const escaped = genre.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&");
 const matcher = new RegExp(escaped.replace(/-/g, "[-\\s]+"), "gi");
 return [...String(source || "").matchAll(matcher)].some(match => {
  const index = match.index ?? 0;
  const text = String(source || "");
  const boundary = Math.max(
   text.lastIndexOf(".", index - 1),
   text.lastIndexOf("!", index - 1),
   text.lastIndexOf("?", index - 1),
   text.lastIndexOf(";", index - 1),
   text.lastIndexOf("\n", index - 1)
  );
  const prefix = text.slice(boundary + 1, index);
  const negation = [...prefix.matchAll(/\b(?:do not|don't|never|avoid|without)\b/gi)].pop();
  if (!negation) return true;
  const remainder = prefix.slice((negation.index ?? 0) + negation[0].length);
  return /\b(?:but|however|instead|rather)\b/i.test(remainder);
 });
}

export function resolveGameGenreSystems({genres=[],brief="",mechanics=[],features=[],gameMode=""}={}) {
 const rawSource = [brief, ...authoredList(mechanics), ...authoredList(features), gameMode].join(" ");
 const normalizeRequestedGenre = raw => {
  const value = clean(raw);
  if (!value) return [];
  const canonical = aliases[value] || value;
  if (GAME_GENRE_SYSTEMS[canonical] || GAME_GENRE_CATALOG.includes(canonical) || describeGameGenreEngine(canonical).supported) return [canonical];
  // A planner may put camera/dimension modifiers and multiple genres into one
  // descriptive field (e.g. "third-person 3D horror survival"). Extract only
  // recognized genre dimensions; never turn the whole phrase into a fake genre.
  const extracted = Object.keys(GAME_GENRE_SYSTEMS).filter(genre => hasPositiveGenreMention(value, genre));
  return extracted.length ? extracted : [canonical];
 };
 const requested = [
  ...(Array.isArray(genres) ? genres : genres == null ? [] : [genres]).flatMap(normalizeRequestedGenre),
  ...normalizeRequestedGenre(gameMode)
 ].map(value => aliases[value] || value);
 // Explicit genre fields are authoritative. Text inference ignores genres
 // appearing only in negated exclusions, such as "no puzzle-only demo".
 const detected = Object.keys(GAME_GENRE_SYSTEMS).filter(genre => hasPositiveGenreMention(rawSource, genre));
 const selected = [...new Set([...requested, ...detected])];
 if(!selected.length)selected.push("custom");
 // Unknown, niche, hybrid and newly invented genres are retained as first-class profiles.
 // They receive an adaptable creator-defined loop instead of being discarded.
 const creatorDefinedMechanics=[...new Set([...authoredList(mechanics),...authoredList(features)])];
 const creatorIntent=String(brief||"").trim();
 const profiles=selected.map(genre=>{
  const declared=GAME_GENRE_SYSTEMS[genre];
  const engine=describeGameGenreEngine(genre);
  if(declared&&engine.supported) return {genre,...declared,profileStatus:"defined",productionReady:false,runtimeAdapterId:engine.adapterId,engineActions:engine.actions,engineMechanics:engine.mechanics,engineFamily:engine.family};
  if(engine.supported) return {genre,profileStatus:"defined",productionReady:false,runtimeAdapterId:engine.adapterId,engineFamily:engine.family,loop:engine.loop,mechanics:engine.mechanics,state:engine.state,inputs:engine.actions,needs:engine.needs,creatorBrief:creatorIntent};
  // Unknown creator genres are preserved but have no invented loop or template.
  return {genre,profileStatus:"unsupported",productionReady:false,runtimeAdapterId:null,creatorBrief:creatorIntent,loop:[],mechanics:[],state:[],inputs:[],needs:["dedicated-genre-engine-required"]};
 });
 const unsupportedGenres=profiles.filter(profile=>profile.profileStatus!=="defined").map(profile=>profile.genre);
 return {version:GAME_ENGINE_CONTRACT_VERSION,genres:selected,profiles,unsupportedGenres,combinedLoop:[...new Set(profiles.flatMap(p=>p.loop))],requiredMechanics:[...new Set(profiles.flatMap(p=>p.mechanics))],stateModel:[...new Set(profiles.flatMap(p=>p.state))],inputActions:[...new Set(profiles.flatMap(p=>p.inputs))],specialistAdapters:[...new Set(profiles.flatMap(p=>p.needs))],creatorDefinedMechanics,extensible:unsupportedGenres.length>0||selected.includes("custom")||selected.includes("experimental"),templateFallbackAllowed:false,productionReady:profiles.length>0&&profiles.every(profile=>profile.productionReady===true&&Boolean(profile.runtimeAdapterId))};
}


/**
 * Validate the genre contract before any renderer is allowed to build or save.
 * A descriptive profile is not a production engine: every genre needs a
 * verified runtime adapter and a complete, genre-specific playable loop.
 */
export function validateGameGenreProductionContract(genreSystems = {}) {
 const errors = [];
 const genres = list(genreSystems.genres);
 const profiles = Array.isArray(genreSystems.profiles) ? genreSystems.profiles : [];
 if (genreSystems.version !== GAME_ENGINE_CONTRACT_VERSION) errors.push("game-engine-contract-version-mismatch");
 if (genreSystems.templateFallbackAllowed !== false) errors.push("default-template-fallback-not-explicitly-disabled");
 if (!genres.length) errors.push("no-explicit-game-genre");
 if (profiles.length !== genres.length) errors.push("genre-profile-count-mismatch");
 if (new Set(profiles.map(profile => clean(profile?.genre))).size !== profiles.length) errors.push("duplicate-genre-profile");
 for (const genre of genres) {
  const profile = profiles.find(item => clean(item?.genre) === genre);
  if (!profile) {
   errors.push("missing-genre-profile:" + genre);
   continue;
  }
  if (profile.profileStatus !== "defined") errors.push("genre-profile-unsupported:" + genre);
  for (const field of ["loop", "mechanics", "state", "inputs", "needs"]) {
   if (!Array.isArray(profile[field]) || profile[field].length === 0) errors.push("genre-profile-missing-" + field + ":" + genre);
  }
  if (profile.productionReady !== true) errors.push("genre-runtime-not-production-ready:" + genre);
  if (typeof profile.runtimeAdapterId !== "string" || !profile.runtimeAdapterId.trim()) errors.push("genre-runtime-adapter-unverified:" + genre);
 }
 if (genreSystems.unsupportedGenres?.length) {
  for (const genre of genreSystems.unsupportedGenres) errors.push("unsupported-genre:" + clean(genre));
 }
 return {
  valid: errors.length === 0,
  contractVersion: GAME_ENGINE_CONTRACT_VERSION,
  genres,
  profileCount: profiles.length,
  errors: [...new Set(errors)]
 };
}
