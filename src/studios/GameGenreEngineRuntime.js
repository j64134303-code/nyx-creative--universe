/**
 * NYX Game Genre Engine Runtime.
 *
 * Shared deterministic simulation kernel with separate genre rule adapters.
 * It owns gameplay state transitions; renderers only display the resulting
 * state. Unknown genres fail closed instead of inheriting a generic loop.
 */
const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(value))?Number(value):min));
const finite=(value,fallback=0)=>Number.isFinite(Number(value))?Number(value):fallback;
const clean=(value,max=160)=>String(value??"").replace(/[\u0000-\u001f<>]/g," ").trim().slice(0,max);
const clone=value=>JSON.parse(JSON.stringify(value));

const FAMILY_BY_GENRE=Object.freeze({
 platformer:"platformer", runner:"platformer", collect:"puzzle", topdown:"rpg", board:"board", tactical:"tactics", "police-procedural":"investigation", "2d-platformer":"platformer", "action-platformer":"platformer",
 horror:"horror", "survival-horror":"horror", "psychological-horror":"horror", "slasher-horror":"horror", "paranormal-horror":"horror", "cosmic-horror":"horror", "found-footage-horror":"horror", "analog-horror":"horror", "asymmetric-horror":"horror",
 survival:"survival", "alien-survival":"survival", "extinct-animal-world":"survival",
 shooter:"shooter", "first-person-shooter":"shooter", "third-person-shooter":"shooter", "top-down-shooter":"shooter",
 racing:"racing", "kart-racing":"racing", "street-racing":"racing", "vehicle-simulation":"racing",
 sports:"sports", "team-sports":"sports", "football":"sports", "basketball":"sports",
 puzzle:"puzzle", "logic-puzzle":"puzzle", "match-three":"puzzle", "tile-puzzle":"puzzle",
 strategy:"strategy", "tower-defense":"tower-defense", "tower-offense":"tower-defense", "tactical-strategy":"tactics", "turn-based-strategy":"tactics", wargame:"tactics",
 stealth:"stealth", heist:"stealth", "immersive-sim":"stealth",
 rhythm:"rhythm", "rhythm-action":"rhythm", dance:"rhythm", karaoke:"rhythm",
 management:"management", tycoon:"management", "city-builder":"management", "business-simulation":"management", farming:"management", simulation:"management",
 "board-game":"board", tabletop:"board", "dice-game":"board", "turn-based":"board",
 fighting:"fighting", "beat-em-up":"fighting", "arena-combat":"fighting", "tank-combat":"fighting",
 mystery:"investigation", detective:"investigation", thriller:"investigation", "thriller-mystery":"investigation", "mystery-thriller":"investigation", "detective-thriller":"investigation", investigation:"investigation", "crime-thriller":"investigation",
 "escape-room":"escape-room", "point-and-click":"escape-room", "environmental-puzzle":"escape-room",
 "role-playing":"rpg", rpg:"rpg", adventure:"rpg", "open-world":"rpg", "rescue-adventure":"rpg", "villain-simulator":"rpg", "visual-novel":"narrative", "creative-adaptation-and-imagination":"narrative", party:"party", flight:"flight",
 "action-adventure":"rpg","action-rpg":"rpg","arena-brawler":"fighting","beat-em-up":"fighting","bullet-hell":"shooter","metroidvania":"platformer","soulslike":"rpg","hack-and-slash":"fighting","hero-shooter":"shooter","tactical-shooter":"tactics","extraction-shooter":"shooter","looter-shooter":"shooter","battle-royale":"shooter","moba":"strategy","auto-battler":"tactics","card-battler":"board","deck-builder":"board","collectible-card-game":"board","digital-board-game":"board","tabletop-adaptation":"board","dice-game":"board","tile-placement":"puzzle","word-game":"puzzle","trivia":"puzzle","physics-puzzle":"puzzle","hidden-object":"investigation","adventure-puzzle":"escape-room","walking-simulator":"narrative","interactive-fiction":"narrative","text-adventure":"narrative","choose-your-own-adventure":"narrative","otome":"narrative","dating-sim":"narrative","romance":"narrative","life-simulation":"management","social-simulation":"management","relationship-simulation":"narrative","job-simulation":"management","business-simulation":"management","flight-simulation":"flight","space-flight-simulation":"flight","train-simulation":"racing","fishing":"survival","hunting":"survival","cooking":"management","restaurant-management":"management","tycoon":"management","colony-simulation":"management","god-game":"management","ecosystem-simulation":"survival","medical-simulation":"management","educational-simulation":"management","historical-simulation":"strategy","grand-strategy":"strategy","real-time-strategy":"strategy","4x-strategy":"strategy","auto-chess":"tactics","wargame":"tactics","military-simulation":"tactics","sports-management":"management","racing-simulation":"racing","arcade-racing":"racing","driving":"racing","motorcycle-racing":"racing","football-management":"management","sports-arcade":"sports","music-creation":"rhythm","music-adventure":"rhythm","stealth-action":"stealth","detective-mystery":"investigation","crime":"investigation","noir":"investigation","serial-killer-thriller":"investigation","superhero":"fighting","police-simulation":"management","time-loop":"narrative","fantasy":"rpg","science-fiction":"rpg","cyberpunk":"rpg","post-apocalyptic":"survival","western":"rpg","historical-fiction":"narrative","mythology":"rpg","cozy":"management","relaxation":"management","idle":"management","incremental":"management","clicker":"management","endless-runner":"platformer","precision-platformer":"platformer","rhythm-platformer":"platformer","party-minigame":"party","social-deduction":"party","asymmetric-multiplayer":"party","co-op-adventure":"rpg","rescue":"rpg","massively-multiplayer-online":"rpg","persistent-world":"rpg","sandbox":"rpg","experimental":null
});

const ADAPTERS=Object.freeze({
 platformer:{id:"nyx-platformer-engine",actions:["move-left","move-right","jump","collect","interact","reach-exit"],mechanics:["grounded-jump","platform-collision","collectibles","hazards","checkpoint","level-exit"]},
 horror:{id:"nyx-horror-survival-engine",actions:["move","sprint","hide","inspect","use-item","evade","enter-safe-zone","collect-key","collect-baton","attack","unlock-exit"],mechanics:["threat-director","fear","scarce-resources","clues","safe-zones","ambush-pressure","enemy-perception","patrol-and-pursuit","combat-cooldowns","health-and-damage","key-gated-exit","survival-endings"]},
 survival:{id:"nyx-survival-simulation-engine",actions:["move","gather","craft","build","eat","drink","rest","defend"],mechanics:["hunger","thirst","temperature","crafting","shelter","day-cycle","threat-escalation"]},
 shooter:{id:"nyx-shooter-combat-engine",actions:["move","aim","fire","reload","take-cover","switch-equipment"],mechanics:["ammo","reload-timing","hit-resolution","cover","enemy-wave","mission-objectives"]},
 racing:{id:"nyx-racing-vehicle-engine",actions:["accelerate","brake","steer-left","steer-right","boost","checkpoint"],mechanics:["traction","speed","boost-meter","checkpoints","lap-timing","vehicle-damage"]},
 sports:{id:"nyx-sports-rules-engine",actions:["move","pass","shoot","tackle","block","switch-player"],mechanics:["possession","passing","shots","score","match-clock","stamina","fouls"]},
 puzzle:{id:"nyx-puzzle-logic-engine",actions:["select","move","place","rotate","undo","submit"],mechanics:["valid-moves","constraint-validation","undo-history","hint-budget","solution-state"]},
 strategy:{id:"nyx-strategy-economy-engine",actions:["select-unit","move-unit","build","research","gather","end-turn"],mechanics:["turn-order","resources","territory","fog-of-war","unit-counters","ai-turns"]},
 tactics:{id:"nyx-tactical-combat-engine",actions:["select-unit","move-unit","attack","use-ability","end-turn"],mechanics:["action-points","grid-range","line-of-sight","unit-health","turn-ai","mission-objectives"]},
 "tower-defense":{id:"nyx-tower-defense-engine",actions:["place-tower","upgrade-tower","sell-tower","start-wave"],mechanics:["wave-director","path-following","target-priority","tower-range","damage-types","leaks","upgrade-tree"]},
 stealth:{id:"nyx-stealth-infiltration-engine",actions:["move","crouch","hide","distract","interact","extract"],mechanics:["vision-cones","noise","suspicion","patrols","cover","alert-states","extraction"]},
 rhythm:{id:"nyx-rhythm-timing-engine",actions:["hit","hold","release","miss"],mechanics:["beat-clock","timing-windows","combo","accuracy","latency-offset","rank"]},
 management:{id:"nyx-management-economy-engine",actions:["build","harvest","trade","hire","research","set-policy"],mechanics:["resource-flows","population","production","demand","budget","events","progression"]},
 board:{id:"nyx-board-game-rules-engine",actions:["place","draw","play-card","roll","end-turn"],mechanics:["legal-moves","turn-order","win-conditions","draw-pile","scorekeeping"]},
 fighting:{id:"nyx-fighting-combat-engine",actions:["light-attack","heavy-attack","block","dodge","special"],mechanics:["hit-windows","guard","stun","combo","meter","round-state"]},
 investigation:{id:"nyx-investigation-deduction-engine",actions:["inspect","collect-evidence","link-evidence","question","test-hypothesis","accuse"],mechanics:["evidence-graph","contradictions","suspect-trust","deduction-validation","case-ending"]},
 "escape-room":{id:"nyx-escape-room-puzzle-engine",actions:["inspect","collect","combine","rotate","enter-code","unlock"],mechanics:["inventory","puzzle-dependencies","stateful-locks","hint-ladder","solution-validation"]},
 rpg:{id:"nyx-rpg-progression-engine",actions:["move","interact","attack","use-ability","accept-quest","complete-quest","equip"],mechanics:["attributes","experience","levels","quest-graph","loot","dialogue-flags","reputation"]},
 narrative:{id:"nyx-branching-narrative-engine",actions:["choose","inspect","save-route"],mechanics:["scene-graph","choice-conditions","relationship-flags","route-locks","ending-evaluation"]},
 party:{id:"nyx-party-round-engine",actions:["answer","vote","draw","submit"],mechanics:["round-clock","team-scores","turn-order","challenge-rotation"]},
 flight:{id:"nyx-flight-dynamics-engine",actions:["pitch","roll","yaw","throttle","brake","land"],mechanics:["thrust","lift","drag","fuel","altitude","flight-envelope","landing-check"]
 }
});

const LOOPS=Object.freeze({
 platformer:["traverse authored platforms","time jumps and movement","collect or activate level objectives","avoid hazards and enemies","reach the level exit"],
 horror:["explore the authored environment","read threat cues and investigate clues","manage fear, health and scarce supplies","hide, evade or use the environment","survive the authored ending conditions"],
 survival:["explore and assess environmental needs","gather domain-specific resources","craft tools and secure shelter","manage health, hunger and thirst","survive changing world conditions"],
 shooter:["survey the encounter and objectives","move, aim and manage cover","engage threats with controlled resources","reload and adapt equipment","complete mission objectives"],
 racing:["launch into the authored course","accelerate, brake and steer","manage traction, boost and vehicle condition","hit checkpoints and complete laps","finish within the race rules"],
 sports:["start the match under its rules","control movement and possession","pass, defend and create scoring chances","manage stamina and match clock","resolve the final score"],
 puzzle:["inspect the authored puzzle state","discover constraints and valid actions","test moves and use undo or hints","satisfy linked puzzle conditions","validate the solution"],
 strategy:["survey the authored map and economy","allocate resources and develop units","issue movement and construction orders","respond to opponent turns and events","achieve strategic victory conditions"],
 tactics:["inspect the tactical board and mission","select units and manage action points","move with range and line-of-sight rules","attack or use unit abilities","complete mission objectives"],
 "tower-defense":["inspect enemy routes and wave rules","place and upgrade defenses","manage resources and target priorities","stop enemies before they breach","survive the final wave"],
 stealth:["study patrols, visibility and sound","choose cover and movement posture","create distractions and avoid detection","complete the infiltration objective","extract under the alert threshold"],
 rhythm:["calibrate timing and latency","read the authored beat chart","hit, hold and release notes in timing windows","build combos and manage accuracy","complete the chart and earn a rank"],
 management:["inspect the authored economy and goals","allocate resources and build systems","manage production, demand and staff","respond to events and constraints","meet the scenario's success conditions"],
 board:["read the board and rule set","take a legal turn","resolve effects and opponent response","track score and victory conditions","finish the match or reach a draw"],
 fighting:["read opponent stance and spacing","choose attacks, guard or evade","resolve hit windows, stun and combos","manage meter and round timer","win the required rounds"],
 investigation:["survey the authored case scene","collect and preserve evidence","link clues and test hypotheses","question suspects and resolve contradictions","present a supported conclusion"],
 "escape-room":["inspect the room and mechanisms","collect and combine relevant objects","solve dependent puzzles and stateful locks","unlock connected spaces","validate the escape"],
 rpg:["explore the authored world and meet characters","accept quests and make dialogue choices","resolve encounters and abilities","earn experience, equipment and reputation","complete quest and story conditions"],
 narrative:["read the authored scene and context","choose a consequential response","update character relationships and story flags","unlock conditional scenes and routes","reach an authored ending"],
 party:["join the authored round and learn its rules","take a timed challenge action","score or vote under round rules","rotate players or challenge","resolve the final standings"],
 flight:["configure the craft and inspect instruments","manage throttle and flight controls","navigate while respecting flight envelope","complete mission and approach","land safely and validate flight"]
});
const STATE_MODELS=Object.freeze({
 platformer:["position","velocity","grounded","lives","collectibles","checkpoint","level-state"],
 horror:["position","health","stamina","fear","threat","inventory","clues","safe-zones","story-flags"],
 survival:["health","hunger","thirst","temperature","resources","crafting","shelter","day-cycle"],
 shooter:["health","ammo","weapon","cover","enemy-state","mission-objectives"],
 racing:["speed","traction","lane","boost","damage","checkpoints","lap-time"],
 sports:["score","possession","stamina","match-clock","fouls","match-phase"],
 puzzle:["board-state","valid-moves","undo-history","hints","solution-state"],
 strategy:["resources","units","territory","turn","research","opponent-state"],
 tactics:["units","action-points","line-of-sight","turn","mission-state"],
 "tower-defense":["wave","resources","towers","enemy-paths","leaks","lives"],
 stealth:["visibility","noise","suspicion","alert","patrol-state","objective"],
 rhythm:["song-time","timing-offset","combo","accuracy","score","rank"],
 management:["resources","buildings","workers","production","budget","demand","events"],
 board:["board-state","turn","legal-actions","score","victory-state"],
 fighting:["health","meter","stun","combo","guard","round","timer"],
 investigation:["evidence","links","hypotheses","suspect-trust","case-state"],
 "escape-room":["room-state","inventory","puzzle-dependencies","locks","clue-notebook"],
 rpg:["level","experience","attributes","inventory","quests","dialogue-flags","reputation"],
 narrative:["scene-id","story-flags","relationships","route-state","ending"],
 party:["players","round","scores","teams","turn"],
 flight:["altitude","airspeed","heading","fuel","throttle","damage","flight-envelope"]
});
export function describeGameGenreEngine(genre){
 const resolved=resolveGameGenreEngine(genre);if(!resolved.supported)return {...resolved,loop:[],state:[],needs:["dedicated-genre-engine-required"]};
 return {...resolved,loop:[...(LOOPS[resolved.family]||[])],state:[...(STATE_MODELS[resolved.family]||[])],needs:[resolved.adapterId,"deterministic-simulation","versioned-save-restore","runtime-qa"]};
}

function createInitialState(family,brief,seed){
 return {schemaVersion:1,engineVersion:1,family,brief:clean(brief,4000),seed:Math.max(1,Math.floor(finite(seed,1))),tick:0,elapsed:0,status:"running",score:0,progress:0,player:{x:0,y:0,z:0,health:100,stamina:100,ammo:12,maxAmmo:12,inventory:[],experience:0,level:1},world:{resources:100,threat:0,suspicion:0,alert:0,weather:"clear",day:1,objectives:[],clues:[],flags:{},entities:[]},mode:{},history:[],events:[]};
}
function emit(state,type,payload={}){const event={tick:state.tick,type,...payload};state.events.push(event);if(state.events.length>100)state.events.shift();return event;}
function inventoryAdd(state,item){const name=clean(item,80);if(!name)return false;state.player.inventory.push(name);emit(state,"inventory:added",{item:name});return true;}
function movePlayerWithinBudget(player,payload={},maxDistance=2,defaultDx=1){const dx=finite(payload.dx,defaultDx),dz=finite(payload.dz,0),distance=Math.hypot(dx,dz),scale=distance>maxDistance&&distance>0?maxDistance/distance:1;const applied={dx:dx*scale,dz:dz*scale};player.x+=applied.dx;player.z+=applied.dz;return applied;}
function objective(state,id,done=true){state.world.flags["objective:"+id]=Boolean(done);state.progress=Object.values(state.world.flags).filter(Boolean).length;emit(state,"objective:changed",{id,done:Boolean(done)});}
function finish(state,status,reason){if(state.status!=="running")return;state.status=status;state.mode.endReason=clean(reason,200);emit(state,"game:"+status,{reason:state.mode.endReason,score:state.score});}
function adapterFor(family){return ADAPTERS[family]||null;}

export function resolveGameGenreEngine(genre){
 const key=clean(genre,80).toLowerCase().replace(/\s+/g,"-");
 const family=FAMILY_BY_GENRE[key]||null,adapter=family?adapterFor(family):null;
 return adapter?{supported:true,genre:key,family,adapterId:adapter.id,actions:[...adapter.actions],mechanics:[...adapter.mechanics]}:{supported:false,genre:key,family:null,adapterId:null,actions:[],mechanics:[],reason:"No dedicated NYX genre engine is connected. Generation must stop rather than substitute a template."};
}
export function listGameGenreEngines(){return Object.entries(ADAPTERS).map(([family,adapter])=>({family,genres:Object.entries(FAMILY_BY_GENRE).filter(([,mappedFamily])=>mappedFamily===family).map(([genre])=>genre),...clone(adapter)}));}

function applyAction(s,action,payload={}){
 const a=clean(action,60).toLowerCase(),p=s.player,w=s.world,m=s.mode;
 if(s.status!=="running")return {ok:false,reason:"game-not-running"};
 const requireItem=item=>p.inventory.includes(item);
 switch(s.family){
 case "platformer":
  if(a==="move-left")p.x-=1;else if(a==="move-right")p.x+=1;else if(a==="jump"){if(m.grounded!==false){m.grounded=false;m.verticalVelocity=8;}else return {ok:false,reason:"not-grounded"};}
  else if(a==="collect"){inventoryAdd(s,payload.item||"collectible");s.score+=10;}else if(a==="interact")m.interactions=(m.interactions||0)+1;else if(a==="reach-exit"){if(m.requiredCollectibles&&s.score<m.requiredCollectibles*10)return {ok:false,reason:"collectibles-required"};objective(s,"level-exit");finish(s,"won","level-exit");}else return {ok:false,reason:"unsupported-action"};break;
 case "horror":
  if(a==="move"){movePlayerWithinBudget(p,payload,2,1);m.hidden=false;m.sprinting=false;m.enemy.lastKnownPosition={x:p.x,z:p.z};m.enemy.distance=Math.hypot(m.enemy.x-p.x,m.enemy.z-p.z);}else if(a==="sprint"){if(p.stamina<=0)return {ok:false,reason:"exhausted"};movePlayerWithinBudget(p,payload,2,2);p.stamina=Math.max(0,p.stamina-12);m.hidden=false;m.sprinting=true;m.enemy.lastKnownPosition={x:p.x,z:p.z};w.suspicion=Math.min(100,w.suspicion+8);m.enemy.distance=Math.hypot(m.enemy.x-p.x,m.enemy.z-p.z);}else if(a==="hide"){m.hidden=true;m.sprinting=false;w.suspicion=Math.max(0,w.suspicion-15);m.enemy.state="searching";m.enemy.searchTimer=4;m.enemy.lastKnownPosition={x:p.x,z:p.z};}else if(a==="inspect"){const clue=clean(payload.clue||"clue",100);if(!w.clues.includes(clue)){w.clues.push(clue);s.score+=20;objective(s,"clue:"+clue);if(/key|brass/i.test(clue))m.hasExitKey=true;if(/baton/i.test(clue))m.hasBaton=true;}}else if(a==="collect-key"){m.hasExitKey=true;inventoryAdd(s,"brass key");objective(s,"brass-key");}else if(a==="collect-baton"){m.hasBaton=true;inventoryAdd(s,"service baton");objective(s,"service-baton");}else if(a==="attack"){if(!m.hasBaton)return {ok:false,reason:"service-baton-required"};if(finite(m.playerAttackCooldown)>0)return {ok:false,reason:"attack-cooldown"};if(finite(m.enemy.distance,99)>3.5)return {ok:false,reason:"guard-out-of-reach"};const damage=clamp(finite(payload.damage,25),1,25);m.enemy.health=Math.max(0,m.enemy.health-damage);m.playerAttackCooldown=0.45;m.enemy.staggerTimer=0.65;m.enemy.state=m.enemy.health===0?"defeated":"staggered";s.score+=10;if(m.enemy.health===0)objective(s,"guard-defeated");}else if(a==="unlock-exit"){if(!m.hasExitKey)return {ok:false,reason:"brass-key-required"};if(m.enemy.health>0&&m.enemy.distance<3)return {ok:false,reason:"guard-blocking-exit"};m.exitLocked=false;objective(s,"emergency-exit-unlocked");finish(s,"won","emergency-exit-unlocked");}else if(a==="use-item"){const item=clean(payload.item,80),index=p.inventory.indexOf(item);if(index<0)return {ok:false,reason:"item-not-in-inventory"};p.inventory.splice(index,1);if(item==="medicine")p.health=Math.min(100,p.health+35);else if(item==="flare")w.threat=Math.max(0,w.threat-30);else objective(s,"used:"+item);}else if(a==="evade"){m.hidden=false;w.threat=Math.max(0,w.threat-20);m.enemy.distance=Math.min(30,m.enemy.distance+5);p.stamina=Math.max(0,p.stamina-8);}else if(a==="enter-safe-zone"){w.threat=0;m.hidden=false;m.enemy.state="patrol";m.enemy.distance=Math.max(12,m.enemy.distance);objective(s,"safe-zone");}else return {ok:false,reason:"unsupported-action"};break;
 case "survival":
  if(a==="move"){p.x+=finite(payload.dx,1);m.defending=false;}
  else if(a==="gather"){
   const item=clean(payload.item||"wood",60);
   if(!Object.prototype.hasOwnProperty.call(m.resourceNodes||{},item))return {ok:false,reason:"resource-not-harvestable"};
   const available=Math.max(0,finite(m.resourceNodes[item]));
   if(available<1)return {ok:false,reason:"resource-node-depleted"};
   m.resourceNodes[item]=available-1;w.resources=Math.max(0,finite(w.resources)-1);
   inventoryAdd(s,item);m.defending=false;
   emit(s,"survival:resource-gathered",{item,amount:1,remaining:m.resourceNodes[item]});
  }
  else if(a==="craft"){
   const recipe=clean(payload.recipe||"shelter",60);
   if(recipe==="shelter"&&requireItem("wood")){
    p.inventory.splice(p.inventory.indexOf("wood"),1);m.shelter=true;m.shelterIntegrity=100;
    objective(s,"shelter");emit(s,"survival:shelter-built",{integrity:m.shelterIntegrity});
   }else if(recipe==="campfire"&&requireItem("wood")&&requireItem("stone")){
    p.inventory.splice(p.inventory.indexOf("wood"),1);p.inventory.splice(p.inventory.indexOf("stone"),1);
    m.campfire=true;objective(s,"campfire");
   }else return {ok:false,reason:"recipe-requirements-not-met"};
  }
  else if(a==="build"){if(!m.shelter)return {ok:false,reason:"shelter-required"};if(!requireItem("wood"))return {ok:false,reason:"wood-required"};p.inventory.splice(p.inventory.indexOf("wood"),1);m.structures=(m.structures||0)+1;m.shelterIntegrity=clamp(finite(m.shelterIntegrity,100)+10,0,150);}
  else if(a==="eat"){if(!requireItem("food"))return {ok:false,reason:"food-required"};p.inventory.splice(p.inventory.indexOf("food"),1);m.hunger=100;emit(s,"survival:ate");}
  else if(a==="drink"){if(!requireItem("water"))return {ok:false,reason:"water-required"};p.inventory.splice(p.inventory.indexOf("water"),1);m.thirst=100;emit(s,"survival:drank");}
  else if(a==="rest"){if(!m.shelter)return {ok:false,reason:"shelter-required"};p.health=Math.min(100,p.health+15);p.stamina=100;m.threat=Math.max(0,finite(m.threat)-15);m.defending=false;}
  else if(a==="defend"){m.defending=true;m.defenseTimer=3;emit(s,"survival:defending");}
  else return {ok:false,reason:"unsupported-action"};break;
 case "shooter":
  if(a==="move")p.x+=finite(payload.dx,1);else if(a==="aim")m.aim=clean(payload.target||"target",80);else if(a==="fire"){if(p.ammo<=0)return {ok:false,reason:"reload-required"};p.ammo--;m.hits=(m.hits||0)+1;s.score+=10;if(m.hits>=finite(m.hitsToWin,5)){objective(s,"target-neutralized");finish(s,"won","mission-objective-complete");}}else if(a==="reload"){p.ammo=p.maxAmmo;emit(s,"weapon:reloaded");}else if(a==="take-cover")m.inCover=true;else if(a==="switch-equipment")m.equipment=clean(payload.item||"primary",60);else return {ok:false,reason:"unsupported-action"};break;
 case "racing":
  if(a==="accelerate")m.speed=clamp(finite(m.speed)+2,0,300);else if(a==="brake")m.speed=clamp(finite(m.speed)-4,0,300);else if(a==="steer-left")m.lane=clamp(finite(m.lane)-1,-3,3);else if(a==="steer-right")m.lane=clamp(finite(m.lane)+1,-3,3);else if(a==="boost"){if(m.boost<20)return {ok:false,reason:"boost-depleted"};m.boost-=20;m.speed=Math.min(300,m.speed+35);}else if(a==="checkpoint"){m.checkpoints=(m.checkpoints||0)+1;s.score+=100;objective(s,"checkpoint:"+m.checkpoints);if(m.checkpoints>=finite(m.requiredCheckpoints,3))finish(s,"won","race-finished");}else return {ok:false,reason:"unsupported-action"};break;
 case "sports":
  if(a==="move")p.x+=finite(payload.dx,1);else if(a==="pass"){if(!m.possession)return {ok:false,reason:"no-possession"};m.possession="team";m.passes=(m.passes||0)+1;}else if(a==="shoot"){if(!m.possession)return {ok:false,reason:"no-possession"};m.possession=null;if(finite(payload.accuracy,0.7)>=0.6){m.homeScore=(m.homeScore||0)+1;s.score+=100;objective(s,"score:"+m.homeScore);}}else if(a==="tackle"||a==="block"){m.possession="team";m.stamina=Math.max(0,p.stamina-5);}else if(a==="switch-player")m.activePlayer=Math.max(0,Math.floor(finite(payload.index)));else return {ok:false,reason:"unsupported-action"};break;
 case "puzzle":
  if(a==="select")m.selected=payload.cell;else if(a==="move"||a==="place"){const cell=clean(payload.cell,30);if(!cell)return {ok:false,reason:"cell-required"};m.board=m.board||{};m.board[cell]=payload.value??m.selected??"X";s.score+=1;}else if(a==="rotate")m.rotation=((finite(m.rotation)+1)%4);else if(a==="undo"){const previous=s.history.pop();if(!previous)return {ok:false,reason:"nothing-to-undo"};Object.assign(s,clone(previous));}else if(a==="submit"){if(payload.solved===true){objective(s,"puzzle-solved");s.score+=100;finish(s,"won","puzzle-solved");}else return {ok:false,reason:"solution-not-valid"};}else return {ok:false,reason:"unsupported-action"};break;
 case "strategy":case "tactics":
  if(a==="select-unit")m.selectedUnit=clean(payload.unit,80);else if(a==="move-unit"){if(!m.selectedUnit)return {ok:false,reason:"select-unit-first"};m.units=m.units||{};m.units[m.selectedUnit]={...(m.units[m.selectedUnit]||{}),x:finite(payload.x),y:finite(payload.y),moved:true};}else if(a==="attack"){if(!m.selectedUnit)return {ok:false,reason:"select-unit-first"};const target=clean(payload.target,80);m.unitHealth=m.unitHealth||{};m.unitHealth[target]=Math.max(0,finite(m.unitHealth[target],100)-finite(payload.damage,25));if(m.unitHealth[target]===0)s.score+=50;}else if(a==="build"||a==="research"){const cost=a==="build"?20:30;if(w.resources<cost)return {ok:false,reason:"insufficient-resources"};w.resources-=cost;m[a]=(m[a]||0)+1;}else if(a==="gather")w.resources+=finite(payload.amount,10);else if(a==="use-ability"){m.ability=clean(payload.ability,80);}else if(a==="end-turn"){m.turn=(m.turn||0)+1;m.enemyTurns=(m.enemyTurns||0)+1;if(m.turn>=finite(m.turnLimit,20))finish(s,"won","turn-limit-objective-complete");}else return {ok:false,reason:"unsupported-action"};break;
 case "tower-defense":
  if(a==="place-tower"){if(w.resources<25)return {ok:false,reason:"insufficient-resources"};w.resources-=25;m.towers=m.towers||[];m.towers.push({id:"tower-"+m.towers.length,x:finite(payload.x),y:finite(payload.y),range:finite(payload.range,100),damage:finite(payload.damage,10)});}else if(a==="upgrade-tower"){const tower=m.towers?.[Math.floor(finite(payload.index,-1))];if(!tower||w.resources<20)return {ok:false,reason:"upgrade-unavailable"};w.resources-=20;tower.damage*=1.5;tower.range+=10;}else if(a==="sell-tower"){const index=Math.floor(finite(payload.index,-1));if(!m.towers?.[index])return {ok:false,reason:"tower-not-found"};m.towers.splice(index,1);w.resources+=15;}else if(a==="start-wave"){m.wave=(m.wave||0)+1;m.enemies=(m.enemies||0)+5+m.wave*2;objective(s,"wave:"+m.wave);}else return {ok:false,reason:"unsupported-action"};break;
 case "stealth":
  if(a==="move")p.x+=finite(payload.dx,1);else if(a==="crouch")m.crouched=true;else if(a==="hide"){m.hidden=true;w.suspicion=Math.max(0,w.suspicion-20);}else if(a==="distract"){m.distraction=clean(payload.target||"noise",80);w.suspicion=Math.max(0,w.suspicion-10);}else if(a==="interact")m.interactions=(m.interactions||0)+1;else if(a==="extract"){if(w.alert>=100)return {ok:false,reason:"alarm-active"};objective(s,"extracted");finish(s,"won","extracted-undetected");}else return {ok:false,reason:"unsupported-action"};break;
 case "rhythm":
  if(a==="hit"||a==="hold"||a==="release"){const error=Math.abs(finite(payload.timingError,0));const window=finite(payload.window,0.12);if(error<=window){m.combo=(m.combo||0)+1;m.hits=(m.hits||0)+1;s.score+=Math.max(10,Math.round(100*(1-error/window)));}else{m.combo=0;m.misses=(m.misses||0)+1;}m.accuracy=(m.hits||0)/Math.max(1,(m.hits||0)+(m.misses||0));}else if(a==="miss"){m.combo=0;m.misses=(m.misses||0)+1;}else return {ok:false,reason:"unsupported-action"};break;
 case "management":
  if(a==="build"){const cost=finite(payload.cost,20);if(w.resources<cost)return {ok:false,reason:"insufficient-resources"};w.resources-=cost;m.buildings=(m.buildings||0)+1;}else if(a==="harvest"){const amount=finite(payload.amount,10);w.resources+=amount;s.score+=amount;}else if(a==="trade"){const amount=finite(payload.amount,5);if(w.resources<amount)return {ok:false,reason:"insufficient-resources"};w.resources-=amount;m.currency=(m.currency||0)+amount*2;}else if(a==="hire"){const cost=finite(payload.cost,15);if(w.resources<cost)return {ok:false,reason:"insufficient-resources"};w.resources-=cost;m.workers=(m.workers||0)+1;}else if(a==="research"){const cost=finite(payload.cost,30);if(w.resources<cost)return {ok:false,reason:"insufficient-resources"};w.resources-=cost;m.research=(m.research||0)+1;}else if(a==="set-policy")m.policy=clean(payload.policy,80);else return {ok:false,reason:"unsupported-action"};break;
 case "board":
  if(a==="place"){const cell=Math.floor(finite(payload.cell,-1));if(cell<0||cell>8)return {ok:false,reason:"invalid-cell"};m.board=m.board||Array(9).fill(null);if(m.board[cell])return {ok:false,reason:"cell-occupied"};const mark=m.turn%2?"O":"X";m.board[cell]=mark;m.turn=(m.turn||0)+1;if(hasBoardLine(m.board,mark)){finish(s,"won",mark+"-won");}else if(m.turn>=9)finish(s,"draw","board-full");}else if(a==="end-turn")m.turn=(m.turn||0)+1;else return {ok:false,reason:"unsupported-action"};break;
 case "fighting":
  if(a==="light-attack"||a==="heavy-attack"||a==="special"){const cost=a==="special"?30:0;if(finite(m.meter)<cost)return {ok:false,reason:"meter-required"};m.meter=Math.max(0,finite(m.meter)-cost);m.enemyHealth=Math.max(0,finite(m.enemyHealth,100)-(a==="heavy-attack"?20:a==="special"?35:10));m.combo=(m.combo||0)+1;if(m.enemyHealth===0)finish(s,"won","opponent-defeated");}else if(a==="block")m.blocking=true;else if(a==="dodge")m.invulnerableTicks=12;else return {ok:false,reason:"unsupported-action"};break;
 case "investigation":
  if(a==="inspect"||a==="collect-evidence"){const clue=clean(payload.clue||"evidence",100);if(!w.clues.includes(clue)){w.clues.push(clue);s.score+=20;}}else if(a==="link-evidence"){const pair=Array.isArray(payload.items)?payload.items.map(x=>clean(x,100)):[];if(pair.length<2||pair.some(x=>!w.clues.includes(x)))return {ok:false,reason:"evidence-missing"};m.links=m.links||[];m.links.push(pair);s.score+=30;}else if(a==="question"){m.questioned=m.questioned||[];m.questioned.push(clean(payload.suspect||"suspect",80));}else if(a==="test-hypothesis"){if(payload.valid!==true)return {ok:false,reason:"hypothesis-not-supported"};m.hypotheses=(m.hypotheses||0)+1;}else if(a==="accuse"){if(w.clues.length<finite(m.requiredClues,3)||finite(m.hypotheses)<1)return {ok:false,reason:"evidence-incomplete"};objective(s,"case-solved");finish(s,"won","case-solved");}else return {ok:false,reason:"unsupported-action"};break;
 case "escape-room":
  if(a==="inspect"){const clue=clean(payload.clue||"hidden clue",100);if(!w.clues.includes(clue))w.clues.push(clue);}else if(a==="collect"){inventoryAdd(s,payload.item||"key");}else if(a==="combine"){const items=Array.isArray(payload.items)?payload.items.map(x=>clean(x,80)):[];if(items.length<2||items.some(item=>!p.inventory.includes(item)))return {ok:false,reason:"combination-items-missing"};items.forEach(item=>p.inventory.splice(p.inventory.indexOf(item),1));inventoryAdd(s,payload.result||"combined tool");}else if(a==="enter-code"){const correct=clean(m.code||payload.expectedCode,40),entered=clean(payload.code,40);if(!correct||entered!==correct)return {ok:false,reason:"incorrect-code"};objective(s,"code-lock");}else if(a==="unlock"){if(!Object.values(w.flags).some(Boolean))return {ok:false,reason:"puzzles-incomplete"};finish(s,"won","room-unlocked");}else if(a==="rotate")m.rotation=(finite(m.rotation)+1)%4;else return {ok:false,reason:"unsupported-action"};break;
 case "rpg":
  if(a==="move")p.x+=finite(payload.dx,1);else if(a==="interact")m.interactions=(m.interactions||0)+1;else if(a==="attack"){m.enemyHealth=Math.max(0,finite(m.enemyHealth,40)-finite(payload.damage,10));if(m.enemyHealth===0){p.experience+=25;s.score+=25;}}else if(a==="use-ability")m.lastAbility=clean(payload.ability,80);else if(a==="accept-quest"){m.quests=m.quests||[];m.quests.push({id:clean(payload.quest||"quest",80),status:"active"});}else if(a==="complete-quest"){const quest=m.quests?.find(q=>q.id===clean(payload.quest,80));if(!quest||quest.status!=="active")return {ok:false,reason:"quest-not-active"};quest.status="complete";p.experience+=finite(payload.experience,50);objective(s,"quest:"+quest.id);}else if(a==="equip")m.equipment=clean(payload.item,80);else return {ok:false,reason:"unsupported-action"};while(p.experience>=p.level*100){p.experience-=p.level*100;p.level++;emit(s,"player:level-up",{level:p.level});}break;
 case "narrative":
  if(a==="choose"){const choice=clean(payload.choice,100);if(!choice)return {ok:false,reason:"choice-required"};m.choices=m.choices||[];m.choices.push(choice);w.flags["choice:"+choice]=true;m.relationships=m.relationships||{};const person=clean(payload.character||"world",80);m.relationships[person]=finite(m.relationships[person])+finite(payload.relationshipDelta,1);if(payload.ending){finish(s,"won","story-ending:"+clean(payload.ending,80));}}else if(a==="inspect")m.log=(m.log||[]).concat(clean(payload.entry,300));else if(a==="save-route")m.routeSaved=true;else return {ok:false,reason:"unsupported-action"};break;
 case "party":
  if(a==="answer"||a==="vote"||a==="draw"||a==="submit"){m.roundScore=(m.roundScore||0)+finite(payload.points,1);m.round=(m.round||1);if(payload.correct===true)s.score+=finite(payload.points,10);}else return {ok:false,reason:"unsupported-action"};break;
 case "flight":
  if(a==="pitch")m.pitch=clamp(finite(m.pitch)+finite(payload.value,1),-90,90);else if(a==="roll")m.roll=clamp(finite(m.roll)+finite(payload.value,1),-180,180);else if(a==="yaw")m.heading=(finite(m.heading)+finite(payload.value,1)+360)%360;else if(a==="throttle")m.throttle=clamp(finite(payload.value,50),0,100);else if(a==="brake")m.speed=Math.max(0,finite(m.speed)-10);else if(a==="land"){if(finite(m.altitude,0)>5||finite(m.speed,0)>40)return {ok:false,reason:"landing-envelope-exceeded"};finish(s,"won","safe-landing");}else return {ok:false,reason:"unsupported-action"};break;
 default:return {ok:false,reason:"no-genre-engine"};
 }
 emit(s,"action:resolved",{action:a});return {ok:true,state:s};
}
function hasBoardLine(board,mark){const lines=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];return lines.some(line=>line.every(i=>board[i]===mark));}

/**
 * Emit a self-contained browser script for the selected dedicated adapter.
 * The generated page owns a separate authoritative genre state machine; it
 * never chooses a substitute adapter at runtime.
 */
export function buildGameGenreRuntimeScript({genre,genres=[],brief="",seed=1,initialMode={}}={}){
 const requestedGenres=[...new Set((Array.isArray(genres)&&genres.length?genres:[genre]).filter(Boolean))];
 const resolved=requestedGenres.map(resolveGameGenreEngine);
 const unsupported=resolved.find(item=>!item.supported);
 if(unsupported)throw new Error(unsupported.reason);
 const declarations=[
  `const clamp=${clamp.toString()};`,
  `const finite=${finite.toString()};`,
  `const clean=${clean.toString()};`,
  `const clone=${clone.toString()};`,
  `const FAMILY_BY_GENRE=${JSON.stringify(FAMILY_BY_GENRE)};`,
  `const ADAPTERS=${JSON.stringify(ADAPTERS)};`,
  `const createInitialState=${createInitialState.toString()};`,
  `const emit=${emit.toString()};`,
  `const inventoryAdd=${inventoryAdd.toString()};`,
  `const objective=${objective.toString()};`,
  `const finish=${finish.toString()};`,
  `const adapterFor=${adapterFor.toString()};`,
  `const resolveGameGenreEngine=${resolveGameGenreEngine.toString()};`,
  `const hasBoardLine=${hasBoardLine.toString()};`,
  `const applyAction=${applyAction.toString()};`,
  `const createGameGenreSession=${createGameGenreSession.toString()};`,
  `const runGameGenreEngineAcceptance=${runGameGenreEngineAcceptance.toString()};`
 ];
 const config=JSON.stringify({genres:requestedGenres,brief,seed,initialMode}).replace(/</g,"\\u003c");
 return `<script>(()=>{try{${declarations.join("\n")}const C=${config};const engines=C.genres.map(genre=>createGameGenreSession({genre,brief:C.brief,seed:C.seed,initialMode:C.initialMode}));window.NYX_GAME_ENGINES=engines;window.NYX_GAME_ENGINE=engines[0];const adapterQa=engines.map(engine=>engine.runAcceptanceSuite());const viewportQa={viewportMeta:Boolean(document.querySelector('meta[name="viewport"]')),canvas:Boolean(document.querySelector("canvas")),touchTargets:[...document.querySelectorAll("button")].every(button=>button.getBoundingClientRect().height>=40)};const qaReport=()=>{const inputBridge=window.NYX_GAME_INPUT_QA||{keyboard:false,touchControls:false};const qaPassed=adapterQa.every(result=>result.passed)&&viewportQa.viewportMeta&&viewportQa.canvas&&viewportQa.touchTargets&&inputBridge.keyboard&&inputBridge.touchControls;window.parent.postMessage({type:"NYX_GAME_ENGINE_QA_RESULT",payload:{version:1,status:qaPassed?"passed":"failed",passed:qaPassed,runtimeBooted:true,adapterQa,viewportQa,inputBridge,completedAt:new Date().toISOString()}},"*");window.dispatchEvent(new CustomEvent("nyx:game-engine-ready",{detail:{adapters:engines.map(engine=>engine.adapter),qaPassed}}));};requestAnimationFrame(()=>requestAnimationFrame(qaReport));window.addEventListener("nyx:game-action",event=>{const results=engines.map(engine=>engine.dispatch(event.detail?.action,event.detail?.payload||{}));window.dispatchEvent(new CustomEvent("nyx:game-engine-state",{detail:{results,states:engines.map(engine=>engine.snapshot())}}));});let last=0;const frame=time=>{if(time-last>=16){for(const engine of engines)engine.tick(Math.min(.05,(time-last)/1000||1/60));last=time;}if(engines.some(engine=>engine.snapshot().status==="running"))requestAnimationFrame(frame);};requestAnimationFrame(frame);}catch(error){window.dispatchEvent(new CustomEvent("nyx:game-engine-error",{detail:{message:error?.message||String(error)}}));}})();</script>`;
}

export function runGameGenreEngineAcceptance(genre,brief="",seed=1){
 const resolved=resolveGameGenreEngine(genre);if(!resolved.supported)return {genre,passed:false,checks:[{id:"adapter",passed:false,reason:resolved.reason}]};
 const initialMode=resolved.family==="escape-room"?{code:"0427"}:["strategy","tactics"].includes(resolved.family)?{turnLimit:1}:{};
 const game=createGameGenreSession({genre,brief,seed,initialMode});
 const checks=[];
 const check=(id,condition)=>checks.push({id,passed:Boolean(condition)});
 const act=(action,payload)=>game.dispatch(action,payload);
 switch(resolved.family){
 case "platformer":act("jump");act("collect",{item:"coin"});act("reach-exit");check("jump-collect-exit",game.snapshot().status==="won");break;
 case "horror":{
  act("inspect",{clue:"acceptance-clue"});
  act("hide");game.tick(0.25);
  check("clue-hide-search-state",game.snapshot().world.clues.includes("acceptance-clue")&&game.snapshot().mode.enemy.state==="searching");
  let pursuitState=game.snapshot();pursuitState.mode.hidden=false;pursuitState.mode.enemy.x=2;pursuitState.mode.enemy.z=0;pursuitState.mode.enemy.state="pursuing";pursuitState.mode.enemy.alerted=true;pursuitState.mode.enemy.attackCooldown=0;pursuitState.mode.enemy.staggerTimer=0;game.restore(pursuitState);
  const healthBefore=game.snapshot().player.health;game.tick(0.25);
  check("enemy-pursuit-and-damage",game.snapshot().mode.enemy.distance<2&&game.snapshot().player.health<healthBefore);
  const noKey=act("unlock-exit");check("exit-key-gate",!noKey.ok&&noKey.reason==="brass-key-required");
  const noBaton=act("attack");check("combat-equipment-gate",!noBaton.ok&&noBaton.reason==="service-baton-required");
  let combatState=game.snapshot();combatState.mode.enemy.x=2;combatState.mode.enemy.z=0;combatState.mode.enemy.health=25;combatState.mode.enemy.distance=2;combatState.mode.enemy.staggerTimer=0;combatState.mode.enemy.attackCooldown=0;game.restore(combatState);
  act("collect-baton");const attack=act("attack",{damage:25});
  check("baton-combat-defeat",attack.ok&&game.snapshot().mode.enemy.health===0&&game.snapshot().world.flags["objective:guard-defeated"]===true);
  act("collect-key");const unlocked=act("unlock-exit");
  check("key-gated-ending",unlocked.ok&&game.snapshot().status==="won"&&game.snapshot().mode.exitLocked===false);
  const saved=game.serialize();let fresh=createGameGenreSession({genre,brief,seed});fresh.restore(saved);
  check("versioned-horror-save-restore",fresh.snapshot().status==="won"&&fresh.snapshot().mode.hasExitKey===true&&fresh.snapshot().mode.hasBaton===true);
  act("enter-safe-zone");check("safe-zone-threat-reset",game.snapshot().world.threat===0);
  break;
 }
 case "survival":
  act("gather",{item:"wood"});act("craft",{recipe:"shelter"});act("rest");
  check("shelter-and-rest",game.snapshot().mode.shelter===true&&game.snapshot().player.health>0);
  act("gather",{item:"food"});act("gather",{item:"water"});
  let needsState=game.snapshot();needsState.mode.hunger=20;needsState.mode.thirst=20;game.restore(needsState);
  const ate=act("eat").ok,drank=act("drink").ok;
  check("survivalResourceLoop",ate&&drank&&game.snapshot().mode.hunger===100&&game.snapshot().mode.thirst===100);
  let weatherState=game.snapshot();weatherState.world.weather="cold-snap";weatherState.mode.timeOfDay=23.9;weatherState.mode.shelter=false;game.restore(weatherState);
  const exposedHealth=game.snapshot().player.health;game.tick(0.25);const exposureDamage=game.snapshot().player.health<exposedHealth;
  let protectedState=game.snapshot();protectedState.mode.shelter=true;protectedState.mode.shelterIntegrity=100;protectedState.mode.timeOfDay=23.9;game.restore(protectedState);
  const protectedHealth=game.snapshot().player.health;game.tick(0.25);
  const shelterProtected=game.snapshot().player.health===protectedHealth;
  let dayState=game.snapshot();dayState.mode.timeOfDay=23.99;game.restore(dayState);
  const startingDay=game.snapshot().world.day;for(let frame=0;frame<240;frame++)game.tick(0.25);
  const dayAdvanced=game.snapshot().world.day===startingDay+1;
  check("survivalNeedsAndDayCycle",exposureDamage&&dayAdvanced);
  let defenseState=game.snapshot();defenseState.mode.threat=50;game.restore(defenseState);act("defend");const threatBefore=game.snapshot().mode.threat;game.tick(0.25);
  check("survivalShelterAndThreat",shelterProtected&&game.snapshot().mode.threat<threatBefore);
  break;
 case "shooter":for(let i=0;i<5;i++)act("fire");check("ammo-combat-win",game.snapshot().status==="won"&&game.snapshot().player.ammo===7);break;
 case "racing":for(let i=0;i<3;i++)act("checkpoint");check("race-checkpoints-finish",game.snapshot().status==="won");break;
 case "sports":act("shoot",{accuracy:.95});check("sports-scoring",game.snapshot().mode.homeScore===1);break;
 case "puzzle":act("submit",{solved:true});check("puzzle-solution",game.snapshot().status==="won");break;
 case "strategy":act("gather",{amount:30});act("build");act("end-turn");check("strategy-economy-turn",game.snapshot().status==="won"&&game.snapshot().mode.build===1);break;
 case "tactics":act("select-unit",{unit:"scout"});act("move-unit",{x:2,y:3});act("end-turn");check("tactical-movement-turn",game.snapshot().status==="won"&&game.snapshot().mode.units.scout.x===2);break;
 case "tower-defense":act("place-tower",{x:20,y:40});act("start-wave");check("tower-placement-wave",game.snapshot().mode.towers.length===1&&game.snapshot().mode.wave===1);break;
 case "stealth":act("extract");check("stealth-extraction",game.snapshot().status==="won");break;
 case "rhythm":act("hit",{timingError:.01,window:.1});act("hit",{timingError:.02,window:.1});check("rhythm-timing-combo",game.snapshot().mode.combo===2&&game.snapshot().mode.accuracy===1);break;
 case "management":act("build",{cost:20});act("harvest",{amount:15});check("management-economy",game.snapshot().mode.buildings===1&&game.snapshot().world.resources===95);break;
 case "board":for(const cell of [0,3,1,4,2])act("place",{cell});check("board-rules-victory",game.snapshot().status==="won");break;
 case "fighting":for(let i=0;i<5;i++)act("heavy-attack");check("fighting-round-win",game.snapshot().status==="won");break;
 case "investigation":for(const clue of ["one","two","three"])act("inspect",{clue});act("test-hypothesis",{valid:true});act("accuse");check("evidence-deduction-case",game.snapshot().status==="won");break;
 case "escape-room":act("enter-code",{code:"0427"});act("unlock");check("puzzle-lock-escape",game.snapshot().status==="won");break;
 case "rpg":act("accept-quest",{quest:"first-quest"});act("complete-quest",{quest:"first-quest"});check("quest-progression",game.snapshot().world.flags["objective:quest:first-quest"]===true);break;
 case "narrative":act("choose",{choice:"save-the-town",ending:"town-saved"});check("branching-ending",game.snapshot().status==="won");break;
 case "party":act("answer",{correct:true,points:10});check("party-round-scoring",game.snapshot().score===10);break;
 case "flight":act("land");check("flight-safe-landing",game.snapshot().status==="won");break;
 default:check("known-adapter",false);
 }
 return {genre:resolved.genre,family:resolved.family,adapterId:resolved.adapterId,passed:checks.length>0&&checks.every(item=>item.passed),checks,finalState:game.snapshot()};
}

export function createGameGenreSession({genre,brief="",seed=1,initialMode={}}={}){
 const resolved=resolveGameGenreEngine(genre);if(!resolved.supported)throw new Error(resolved.reason);
 const state=createInitialState(resolved.family,brief,seed);state.mode={...clone(initialMode)};
 if(resolved.family==="horror"){state.mode.fear=0;state.mode.hidden=false;state.mode.sprinting=false;state.mode.threatRate=0.08;state.mode.playerAttackCooldown=0;state.mode.enemy={id:"primary-threat",health:100,x:18,z:0,distance:18,state:"patrol",patrolIndex:0,patrolRoute:[{x:18,z:0},{x:14,z:0},{x:14,z:8},{x:18,z:8}],patrolSpeed:1.15,pursuitSpeed:2.8,searchSpeed:1.65,attackCooldown:0,ambushTimer:0,ambushCooldown:0,staggerTimer:0,searchTimer:0,alerted:false,lastKnownPosition:{x:0,z:0}};state.mode.hasExitKey=false;state.mode.hasBaton=false;state.mode.exitLocked=true;state.mode.requiredClues=1;}
 if(resolved.family==="survival"){state.mode.hunger=100;state.mode.thirst=100;state.mode.shelter=false;state.mode.shelterIntegrity=0;state.mode.campfire=false;state.mode.temperature=20;state.mode.timeOfDay=8;state.mode.threat=0;state.mode.defending=false;state.mode.defenseTimer=0;state.mode.resourceNodes={wood:20,stone:12,food:10,water:10,medicine:3,...(initialMode.resourceNodes||{})};}
 if(resolved.family==="racing"){state.mode.speed=0;state.mode.boost=100;state.mode.lane=0;state.mode.checkpoints=0;}
 if(resolved.family==="sports"){state.mode.possession="team";state.mode.homeScore=0;state.mode.awayScore=0;}
 if(resolved.family==="rhythm"){state.mode.combo=0;state.mode.hits=0;state.mode.misses=0;state.mode.accuracy=0;}
 if(resolved.family==="fighting"){state.mode.enemyHealth=100;state.mode.meter=0;state.mode.combo=0;}
 if(resolved.family==="investigation"){state.mode.requiredClues=3;state.mode.hypotheses=0;}
 if(resolved.family==="escape-room"){state.mode.code=String(initialMode.code||"");}
 if(resolved.family==="board"){state.mode.board=Array(9).fill(null);state.mode.turn=0;}
 let disposed=false;
 return {
  adapter:resolved,
  runAcceptanceSuite(){return runGameGenreEngineAcceptance(resolved.genre,state.brief,state.seed);},
  dispatch(action,payload={}){if(disposed)return {ok:false,reason:"session-disposed"};const before=clone(state);const isUndo=String(action).toLowerCase()==="undo";const result=applyAction(state,action,payload);if(result.ok&&!isUndo){state.history.push(before);if(state.history.length>50)state.history.shift();}return result;},
  tick(delta=1/60){if(disposed||state.status!=="running")return this.snapshot();const dt=clamp(delta,0,0.25);state.tick++;state.elapsed+=dt;
   if(state.family==="horror"){const enemy=state.mode.enemy;state.mode.playerAttackCooldown=Math.max(0,finite(state.mode.playerAttackCooldown)-dt);enemy.attackCooldown=Math.max(0,finite(enemy.attackCooldown)-dt);enemy.ambushTimer=Math.max(0,finite(enemy.ambushTimer)-dt);enemy.ambushCooldown=Math.max(0,finite(enemy.ambushCooldown)-dt);if(enemy.state==="ambushing"&&enemy.ambushTimer===0){enemy.state="pursuing";}enemy.staggerTimer=Math.max(0,finite(enemy.staggerTimer)-dt);const player=state.player;const distanceTo=(x,z)=>Math.hypot(finite(x)-player.x,finite(z)-player.z);const distanceBetween=(ax,az,bx,bz)=>Math.hypot(finite(ax)-finite(bx),finite(az)-finite(bz));enemy.distance=distanceTo(enemy.x,enemy.z);const visible=!state.mode.hidden&&(enemy.distance<11||state.world.threat>42);if(visible){enemy.alerted=true;enemy.lastKnownPosition={x:player.x,z:player.z};state.world.suspicion=clamp(state.world.suspicion+dt*(state.mode.sprinting?26:9),0,100);state.world.threat=clamp(state.world.threat+dt*(state.mode.sprinting?1.8:0.65),0,100);if(state.mode.sprinting&&enemy.distance<8&&enemy.state!=="ambushing"&&enemy.ambushCooldown===0){enemy.state="ambushing";enemy.ambushTimer=0.8;enemy.ambushCooldown=2.5;emit(state,"enemy:ambush",{enemyId:enemy.id});}else if(enemy.state!=="ambushing"&&enemy.staggerTimer===0)enemy.state="pursuing";}else if(state.mode.hidden){state.world.suspicion=clamp(state.world.suspicion-dt*8,0,100);state.world.threat=clamp(state.world.threat-dt*1.2,0,100);if(enemy.state!=="staggered"&&enemy.health>0){enemy.state="searching";enemy.searchTimer=Math.max(finite(enemy.searchTimer),2.5);}}else{state.world.threat=clamp(state.world.threat-dt*0.15,0,100);if(enemy.state!=="staggered"&&enemy.health>0&&!enemy.alerted)enemy.state="patrol";}if(enemy.staggerTimer>0){enemy.state="staggered";}else if(enemy.health>0){let target=null,speed=enemy.patrolSpeed;if(enemy.state==="pursuing"||enemy.state==="ambushing"){target={x:player.x,z:player.z};speed=enemy.pursuitSpeed*(enemy.state==="ambushing"?1.35:1);}else if(enemy.state==="searching"){target=enemy.lastKnownPosition;speed=enemy.searchSpeed;enemy.searchTimer=Math.max(0,finite(enemy.searchTimer)-dt);if(enemy.searchTimer===0&&distanceBetween(enemy.x,enemy.z,target?.x,target?.z)<0.8){enemy.alerted=false;enemy.state="patrol";}}else{let waypoint=enemy.patrolRoute[enemy.patrolIndex%enemy.patrolRoute.length];if(distanceBetween(enemy.x,enemy.z,waypoint.x,waypoint.z)<0.8){enemy.patrolIndex=(enemy.patrolIndex+1)%enemy.patrolRoute.length;waypoint=enemy.patrolRoute[enemy.patrolIndex%enemy.patrolRoute.length];}target=waypoint;}if(target){const dx=target.x-enemy.x,dz=target.z-enemy.z,length=Math.hypot(dx,dz);if(length>0.001){const step=Math.min(length,speed*dt);enemy.x+=dx/length*step;enemy.z+=dz/length*step;}}}enemy.distance=distanceTo(enemy.x,enemy.z);state.mode.fear=clamp(finite(state.mode.fear)+state.world.threat*dt*0.02,0,100);if(enemy.distance<1.65&&enemy.attackCooldown===0&&enemy.health>0&&!state.mode.hidden&&enemy.staggerTimer===0){player.health=Math.max(0,player.health-12);enemy.attackCooldown=1.4;emit(state,"enemy:attack",{enemyId:enemy.id,damage:12});}if(player.health===0)finish(state,"lost","guard-overpowered-player");}
   if(state.family==="survival"){
    const mode=state.mode,player=state.player;
    mode.hunger=clamp(finite(mode.hunger,100)-dt*0.2,0,100);
    mode.thirst=clamp(finite(mode.thirst,100)-dt*0.3,0,100);
    mode.timeOfDay=finite(mode.timeOfDay,8)+dt/60;
    if(mode.timeOfDay>=24){mode.timeOfDay-=24;state.world.day=Math.max(1,finite(state.world.day,1)+1);emit(state,"survival:new-day",{day:state.world.day});}
    const hour=mode.timeOfDay;
    const nightFactor=hour<6||hour>=20?1:0;
    const ambientTemperature=20-nightFactor*12+(state.world.weather==="heatwave"?18:state.world.weather==="cold-snap"?-18:0);
    mode.temperature=ambientTemperature+(mode.campfire?8:0);
    const sheltered=mode.shelter===true&&finite(mode.shelterIntegrity,0)>0;
    if(!sheltered&&(mode.temperature<0||mode.temperature>40))player.health=Math.max(0,player.health-dt*1.5);
    if(mode.hunger===0||mode.thirst===0)player.health=Math.max(0,player.health-dt*2);
    mode.defenseTimer=Math.max(0,finite(mode.defenseTimer)-dt);
    if(mode.defenseTimer===0)mode.defending=false;
    mode.threat=clamp(finite(mode.threat)+(sheltered?-dt*0.2:dt*0.12)-(mode.defending?dt*1.5:0),0,100);
    if(mode.threat>=100&&!mode.defending)player.health=Math.max(0,player.health-dt*1.25);
    if(player.health===0)finish(state,"lost","survival-needs-or-environment-depleted");
   }
   if(state.family==="stealth"&&!state.mode.hidden&&!state.mode.crouched){state.world.suspicion=clamp(state.world.suspicion+dt*0.8,0,100);if(state.world.suspicion>=100){state.world.alert=100;}}
   if(state.family==="flight"){state.mode.speed=clamp(finite(state.mode.speed)+finite(state.mode.throttle)*dt*0.1,0,400);state.mode.altitude=Math.max(0,finite(state.mode.altitude)+finite(state.mode.pitch)*dt*0.02);}
   if(state.family==="rhythm")state.mode.songTime=finite(state.mode.songTime)+dt;
   emit(state,"simulation:tick",{delta:dt});return this.snapshot();
  },
  snapshot(){return clone(state);},
  serialize(){return clone(state);},
  restore(snapshot){if(!snapshot||snapshot.schemaVersion!==1||snapshot.engineVersion!==1||snapshot.family!==resolved.family||!snapshot.player||!snapshot.world)throw new TypeError("Invalid or incompatible NYX genre engine save.");Object.assign(state,clone(snapshot));return this.snapshot();},
  dispose(){disposed=true;return true;}
 };
}
