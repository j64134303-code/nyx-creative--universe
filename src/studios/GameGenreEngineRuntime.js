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
 platformer:"platformer", "2d-platformer":"platformer", "action-platformer":"platformer",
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
 "role-playing":"rpg", rpg:"rpg", adventure:"rpg", "open-world":"rpg", "rescue-adventure":"rpg", "villain-simulator":"rpg", "visual-novel":"narrative", "creative-adaptation-and-imagination":"narrative", party:"party", flight:"flight"
});

const ADAPTERS=Object.freeze({
 platformer:{id:"nyx-platformer-engine",actions:["move-left","move-right","jump","collect","interact","reach-exit"],mechanics:["grounded-jump","platform-collision","collectibles","hazards","checkpoint","level-exit"]},
 horror:{id:"nyx-horror-survival-engine",actions:["move","sprint","hide","inspect","use-item","evade","enter-safe-zone"],mechanics:["threat-director","fear","scarce-resources","clues","safe-zones","ambush-pressure","survival-endings"]},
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

function createInitialState(family,brief,seed){
 return {schemaVersion:1,engineVersion:1,family,brief:clean(brief,4000),seed:Math.max(1,Math.floor(finite(seed,1))),tick:0,elapsed:0,status:"running",score:0,progress:0,player:{x:0,y:0,z:0,health:100,stamina:100,ammo:12,maxAmmo:12,inventory:[],experience:0,level:1},world:{resources:100,threat:0,suspicion:0,alert:0,weather:"clear",day:1,objectives:[],clues:[],flags:{},entities:[]},mode:{},history:[],events:[]};
}
function emit(state,type,payload={}){const event={tick:state.tick,type,...payload};state.events.push(event);if(state.events.length>100)state.events.shift();return event;}
function inventoryAdd(state,item){const name=clean(item,80);if(!name)return false;state.player.inventory.push(name);emit(state,"inventory:added",{item:name});return true;}
function objective(state,id,done=true){state.world.flags["objective:"+id]=Boolean(done);state.progress=Object.values(state.world.flags).filter(Boolean).length;emit(state,"objective:changed",{id,done:Boolean(done)});}
function finish(state,status,reason){if(state.status!=="running")return;state.status=status;state.mode.endReason=clean(reason,200);emit(state,"game:"+status,{reason:state.mode.endReason,score:state.score});}
function adapterFor(family){return ADAPTERS[family]||null;}

export function resolveGameGenreEngine(genre){
 const key=clean(genre,80).toLowerCase().replace(/\\s+/g,"-");
 const family=FAMILY_BY_GENRE[key]||null,adapter=family?adapterFor(family):null;
 return adapter?{supported:true,genre:key,family,adapterId:adapter.id,actions:[...adapter.actions],mechanics:[...adapter.mechanics]}:{supported:false,genre:key,family:null,adapterId:null,actions:[],mechanics:[],reason:"No dedicated NYX genre engine is connected. Generation must stop rather than substitute a template."};
}
export function listGameGenreEngines(){return Object.entries(ADAPTERS).map(([family,adapter])=>({family,...clone(adapter)}));}

function applyAction(s,action,payload={}){
 const a=clean(action,60).toLowerCase(),p=s.player,w=s.world,m=s.mode;
 if(s.status!=="running")return {ok:false,reason:"game-not-running"};
 const requireItem=item=>p.inventory.includes(item);
 switch(s.family){
 case "platformer":
  if(a==="move-left")p.x-=1;else if(a==="move-right")p.x+=1;else if(a==="jump"){if(m.grounded!==false){m.grounded=false;m.verticalVelocity=8;}else return {ok:false,reason:"not-grounded"};}
  else if(a==="collect"){inventoryAdd(s,payload.item||"collectible");s.score+=10;}else if(a==="interact")m.interactions=(m.interactions||0)+1;else if(a==="reach-exit"){if(m.requiredCollectibles&&s.score<m.requiredCollectibles*10)return {ok:false,reason:"collectibles-required"};objective(s,"level-exit");finish(s,"won","level-exit");}else return {ok:false,reason:"unsupported-action"};break;
 case "horror":
  if(a==="move")p.x+=finite(payload.dx,1);else if(a==="sprint"){if(p.stamina<=0)return {ok:false,reason:"exhausted"};p.stamina=Math.max(0,p.stamina-12);p.x+=finite(payload.dx,2);}else if(a==="hide"){m.hidden=true;w.suspicion=Math.max(0,w.suspicion-15);}else if(a==="inspect"){const clue=clean(payload.clue||"clue",100);if(!w.clues.includes(clue)){w.clues.push(clue);s.score+=20;objective(s,"clue:"+clue);}}else if(a==="use-item"){const item=clean(payload.item,80),index=p.inventory.indexOf(item);if(index<0)return {ok:false,reason:"item-not-in-inventory"};p.inventory.splice(index,1);if(item==="medicine")p.health=Math.min(100,p.health+35);else if(item==="flare")w.threat=Math.max(0,w.threat-30);else objective(s,"used:"+item);}else if(a==="evade"){m.hidden=false;w.threat=Math.max(0,w.threat-20);p.stamina=Math.max(0,p.stamina-8);}else if(a==="enter-safe-zone"){w.threat=0;m.hidden=false;objective(s,"safe-zone");}else return {ok:false,reason:"unsupported-action"};break;
 case "survival":
  if(a==="move")p.x+=finite(payload.dx,1);else if(a==="gather"){const item=clean(payload.item||"wood",60);inventoryAdd(s,item);w.resources=Math.max(0,w.resources-5);}else if(a==="craft"){const recipe=clean(payload.recipe||"shelter",60);if(recipe==="shelter"&&requireItem("wood")){p.inventory.splice(p.inventory.indexOf("wood"),1);m.shelter=true;objective(s,"shelter");}else return {ok:false,reason:"recipe-requirements-not-met"};}else if(a==="build"){if(!m.shelter)return {ok:false,reason:"shelter-required"};m.structures=(m.structures||0)+1;}else if(a==="eat"){if(!requireItem("food"))return {ok:false,reason:"food-required"};p.inventory.splice(p.inventory.indexOf("food"),1);m.hunger=100;}else if(a==="drink"){if(!requireItem("water"))return {ok:false,reason:"water-required"};p.inventory.splice(p.inventory.indexOf("water"),1);m.thirst=100;}else if(a==="rest"){if(!m.shelter)return {ok:false,reason:"shelter-required"};p.health=Math.min(100,p.health+15);p.stamina=100;}else if(a==="defend")m.defending=true;else return {ok:false,reason:"unsupported-action"};break;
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

export function createGameGenreSession({genre,brief="",seed=1,initialMode={}}={}){
 const resolved=resolveGameGenreEngine(genre);if(!resolved.supported)throw new Error(resolved.reason);
 const state=createInitialState(resolved.family,brief,seed);state.mode={...clone(initialMode)};
 if(resolved.family==="horror"){state.mode.fear=0;state.mode.hidden=false;state.mode.threatRate=0.08;}
 if(resolved.family==="survival"){state.mode.hunger=100;state.mode.thirst=100;state.mode.shelter=false;}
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
  dispatch(action,payload={}){if(disposed)return {ok:false,reason:"session-disposed"};const before=clone(state);const result=applyAction(state,action,payload);if(result.ok){state.history.push(before);if(state.history.length>50)state.history.shift();}return result;},
  tick(delta=1/60){if(disposed||state.status!=="running")return this.snapshot();const dt=clamp(delta,0,0.25);state.tick++;state.elapsed+=dt;
   if(state.family==="horror"){state.world.threat=clamp(state.world.threat+(state.mode.hidden?-0.025:state.mode.threatRate||0.08),0,100);state.mode.fear=clamp(finite(state.mode.fear)+state.world.threat*dt*0.02,0,100);if(state.world.threat>=100){state.player.health=Math.max(0,state.player.health-5);if(state.player.health===0)finish(state,"lost","threat-caught-player");}}
   if(state.family==="survival"){state.mode.hunger=clamp(finite(state.mode.hunger,100)-dt*0.2,0,100);state.mode.thirst=clamp(finite(state.mode.thirst,100)-dt*0.3,0,100);if(state.mode.hunger===0||state.mode.thirst===0)state.player.health=Math.max(0,state.player.health-dt*2);if(state.player.health===0)finish(state,"lost","survival-needs-depleted");}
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
