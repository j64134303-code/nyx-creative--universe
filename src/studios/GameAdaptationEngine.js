/**
 * NYX Creative Adaptation playable browser engine.
 * Builds a standalone branching experience from a creator's source brief.
 * This is a real choice-driven playable vertical slice, not a claim of a
 * complete film/series adaptation or a replacement for a full 3D engine.
 */
const safe = (value, max = 1200) => String(value ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

function sceneSet(config) {
  const title = safe(config.title, 100) || "The Unwritten World";
  const source = safe(config.sourceTitle || config.sourceType || "your imagined world", 120);
  const premise = safe(config.premise || config.brief || "A world is changing, and your decisions will determine what survives.", 600);
  const type = config.sourceType || "original-world";
  const isSong = type === "song" || type === "music-video";
  const isDoc = type === "documentary" || type === "real-event-or-history";
  const isDream = type === "dream" || type === "personal-imagination" || type === "original-world";
  const opening = isSong
    ? "A pulse moves through the landscape. Every beat changes the world, and a melody is hiding a choice."
    : isDoc
      ? "You arrive at the edge of a real question. Evidence is scattered, witnesses disagree, and your choices shape what you discover."
      : isDream
        ? "The laws of this place are still being written. You can learn them, challenge them, or invent a new one."
        : "The world is entering a turning point. You are inside the story now, and the next decision belongs to you.";
  return [
    { id:"arrival", chapter:"Chapter 1 · The beginning", heading:title, body:premise + " " + opening, objective:"Find a clue that explains what is changing.", choices:[
      {label:"Explore the surroundings", next:"signal", effect:"clue", result:"You search carefully and uncover a useful clue."},
      {label:"Speak to someone who knows the world", next:"witness", effect:"ally", result:"A local guide decides to trust you."},
      {label:"Test the world's strange rule", next:"rule", effect:"insight", result:"You discover a rule that can be used to your advantage."}
    ]},
    { id:"signal", chapter:"Chapter 2 · First discovery", heading:"A trail appears", body:"The clue points toward a place that should not exist. The path reacts to your presence.", objective:"Choose how to approach the unknown.", choices:[
      {label:"Follow the trail quietly", next:"crossroads", effect:"stealth", result:"You move unseen and preserve your options."},
      {label:"Mark the route for later", next:"crossroads", effect:"map", result:"You map a safe route through the area."}
    ]},
    { id:"witness", chapter:"Chapter 2 · First discovery", heading:"A voice from the world", body:"A witness shares a fragment of the truth, but asks you to make a difficult choice before revealing more.", objective:"Decide what matters most.", choices:[
      {label:"Protect the witness", next:"crossroads", effect:"trust", result:"You earn trust and a possible ally."},
      {label:"Ask for the evidence first", next:"crossroads", effect:"evidence", result:"You secure evidence, but the witness remains cautious."}
    ]},
    { id:"rule", chapter:"Chapter 2 · First discovery", heading:"The hidden rule", body:"You discover that the world responds to intention. The rule can protect you, but using it has consequences.", objective:"Choose whether to use the rule.", choices:[
      {label:"Use the rule to open a way forward", next:"crossroads", effect:"power", result:"A sealed route opens."},
      {label:"Keep the rule secret", next:"crossroads", effect:"secret", result:"You keep an advantage for the final decision."}
    ]},
    { id:"crossroads", chapter:"Chapter 3 · The turning point", heading:"The crossroads", body:"The clues, people and rules you encountered converge. A final challenge stands between the world and its next chapter.", objective:"Choose the future you will create.", choices:[
      {label:"Save the people and accept the cost", next:"ending-hope", effect:"compassion", result:"You choose a future built around protecting others."},
      {label:"Reveal the truth, whatever it changes", next:"ending-truth", effect:"truth", result:"You choose truth, even if the world must change."},
      {label:"Rewrite the rules and make a new path", next:"ending-change", effect:"creation", result:"You choose to transform the world itself."}
    ]},
    { id:"ending-hope", chapter:"Final chapter · Ending", heading:"A future protected", body:"Your decisions leave the world changed. The people you protected begin building something that can outlast the crisis.", objective:"The story is complete. Replay to explore another path.", ending:true },
    { id:"ending-truth", chapter:"Final chapter · Ending", heading:"The truth changes everything", body:"The hidden story is finally visible. The consequences are real, but so is the possibility of a better beginning.", objective:"The story is complete. Replay to explore another path.", ending:true },
    { id:"ending-change", chapter:"Final chapter · Ending", heading:"A world rewritten", body:"You refuse to accept the old limits. The world enters a new age shaped by the rules you chose to create.", objective:"The story is complete. Replay to explore another path.", ending:true }
  ];
}

function normalizeScenes(raw, fallback, sceneRatings = []) {
  let parsed = raw;
  if (typeof raw === "string") {
    try { parsed = JSON.parse(raw); } catch { parsed = null; }
  }
  const source = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.scenes) ? parsed.scenes : null;
  if (!source || source.length < 2) return fallback;
  const normalized = source.slice(0, 80).map((scene, index) => {
    const rawId = safe(scene?.id || "scene-" + (index + 1), 80).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "");
    return {
      id: rawId || "scene-" + (index + 1),
      chapter: safe(scene?.chapter || "Chapter " + (index + 1), 100),
      heading: safe(scene?.heading || scene?.title || "Untitled scene", 160),
      body: safe(scene?.body || scene?.description || scene?.content || "Continue your journey.", 2000),
      objective: safe(scene?.objective || scene?.goal || "Explore this scene.", 400),
      ageRating: safe(scene?.ageRating || sceneRatings.find(item=>item.id===rawId)?.ageRating || "", 20),
      contentDescriptors: Array.isArray(scene?.contentDescriptors || sceneRatings.find(item=>item.id===rawId)?.contentDescriptors) ? (scene?.contentDescriptors || sceneRatings.find(item=>item.id===rawId)?.contentDescriptors).map(value=>safe(value,60)) : [],
      mature: Boolean(scene?.mature || sceneRatings.find(item=>item.id===rawId)?.mature || ["16+","18+"].includes(scene?.ageRating || sceneRatings.find(item=>item.id===rawId)?.ageRating)),
      ending: Boolean(scene?.ending),
      choices: (Array.isArray(scene?.choices) ? scene.choices : []).slice(0, 8).map((choice, choiceIndex) => ({
        label: safe(choice?.label || choice?.text || "Continue", 160),
        next: safe(choice?.next || choice?.nextSceneId || "", 80).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, ""),
        effect: safe(choice?.effect || "choice-" + choiceIndex, 80),
        result: safe(choice?.result || "Your decision changes what happens next.", 400)
      })).filter(choice => choice.label)
    };
  });
  const ids = new Set(normalized.map(scene => scene.id));
  normalized.forEach((scene, index) => {
    scene.choices = scene.choices.filter(choice => ids.has(choice.next));
    if (!scene.ending && !scene.choices.length && index < normalized.length - 1) {
      scene.choices = [{ label: "Continue", next: normalized[index + 1].id, effect: "continue-" + index, result: "You move deeper into the experience." }];
    }
    if (!scene.ending && !scene.choices.length) scene.ending = true;
  });
  return normalized;
}

export function createGameAdaptationHtml(options = {}) {
  const config = {
    title: safe(options.title || "NYX Interactive Story", 100),
    sourceTitle: safe(options.sourceTitle || options.sourceUniverse || "", 120),
    sourceType: safe(options.sourceType || options.adaptation?.sourceType || "original-world", 60),
    premise: safe(options.brief || options.premise || options.adaptation?.creatorIntent || "Enter a world shaped by your imagination.", 600),
    rightsNotice: Boolean(options.adaptation?.rightsReviewRequired || options.rightsReviewRequired)
  };
  const fallbackScenes = sceneSet(config);
  const scenes = normalizeScenes(options.scenes || options.storyScenes || options.adaptation?.scenes, fallbackScenes, options.sceneRatings || []);
  const requestedStart = safe(options.startSceneId || options.adaptation?.startSceneId || scenes[0]?.id, 80);
  const startSceneId = scenes.some(scene => scene.id === requestedStart) ? requestedStart : scenes[0].id;
  const data = JSON.stringify({ config, scenes, startSceneId }).replace(/</g, "\\u003c");
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + config.title + '</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(circle at top,#302044,#0b0712 65%);color:#f5efff;font:16px system-ui;padding:18px;display:grid;place-items:center}.game{width:min(100%,760px);border:1px solid #62467b;border-radius:18px;background:#130e1d;padding:clamp(16px,4vw,30px);box-shadow:0 20px 70px #0008}.eyebrow{color:#c4a5e8;font-size:12px;letter-spacing:.12em;text-transform:uppercase}.source{color:#bbaacb;font-size:13px;margin:5px 0 20px}h1{font-size:clamp(26px,6vw,42px);margin:8px 0}h2{font-size:clamp(21px,5vw,30px);margin:8px 0 14px}.story{font-size:17px;line-height:1.7;color:#e2d8ee;min-height:110px}.objective{padding:12px 14px;background:#21172e;border-left:3px solid #b58be5;border-radius:8px;margin:18px 0}.choices{display:grid;gap:10px;margin-top:18px}button{width:100%;text-align:left;padding:14px 16px;border:1px solid #72558e;border-radius:10px;background:#251a34;color:#fff;font-size:15px;cursor:pointer}button:focus-visible{outline:3px solid #d3a8ff}button:hover{background:#39244f}.result{min-height:48px;color:#d4b7f2;margin:14px 0}.meta{display:flex;justify-content:space-between;gap:10px;color:#b7a7c5;font-size:12px}.notice{font-size:11px;color:#d9b88c;margin-top:16px}.actions{display:flex;gap:10px;margin-top:18px}.actions button{width:auto;flex:1;text-align:center}.hidden{display:none}@media(max-width:420px){body{padding:8px}.game{padding:16px}.story{font-size:15px}}</style></head><body><main class="game"><div class="eyebrow" id="chapter"></div><h1>' + config.title + '</h1><div class="source" id="source"></div><h2 id="heading"></h2><p class="story" id="story"></p><div class="objective" id="objective"></div><div class="choices" id="choices"></div><p class="result" id="result" aria-live="polite"></p><div class="meta"><span id="progress"></span><span id="inventory"></span></div><div class="actions"><button id="restart" type="button">Restart story</button></div>' + (config.rightsNotice ? '<p class="notice">Prototype uses an original inspired-by structure. Confirm adaptation rights before distributing protected source characters, names, music, footage or story elements.</p>' : '') + '</main><script>(()=>{const D=' + data + ';let current=D.startSceneId,visited=new Set(),inventory=[],verifiedScenes=new Set(),history=[],paused=false;
const emitProgress=()=>window.parent.postMessage({type:"NYX_GAME_PROGRESS",payload:{version:1,dimension:"2d",score:visited.size,health:3,ended:D.scenes.find(scene=>scene.id===current)?.ending===true,specialistState:{kind:"branching-adventure",current,visited:[...visited],inventory:[...inventory],history:[...history]}}},"*");
window.addEventListener("message",event=>{if(event.source!==window.parent||!event.data)return;const message=event.data;if(message.type==="NYX_GAME_PAUSE"){paused=true;return;}if(message.type==="NYX_GAME_RESUME"){paused=false;return;}if(message.type==="NYX_GAME_RESTART"){restart();return;}if(message.type==="NYX_GAME_RESTORE_PROGRESS"){const state=message.payload?.specialistState;if(state?.kind!=="branching-adventure")return;const valid=id=>D.scenes.some(scene=>scene.id===id);current=valid(state.current)?state.current:D.startSceneId;visited=new Set((Array.isArray(state.visited)?state.visited:[]).filter(valid).slice(0,80));inventory=(Array.isArray(state.inventory)?state.inventory:[]).map(value=>String(value).replace(/[<>]/g,"").slice(0,80)).slice(0,100);history=(Array.isArray(state.history)?state.history:[]).filter(valid).slice(-80);show();}});const el=id=>document.getElementById(id);el("source").textContent=D.config.sourceTitle?"Inspired by: "+D.config.sourceTitle+" · "+D.config.sourceType:"Original creator world · "+D.config.sourceType;function show(){const s=D.scenes.find(x=>x.id===current);if(!s)return;if(s.mature&&!verifiedScenes.has(s.id)){el("chapter").textContent="Age-restricted scene · "+(s.ageRating||"Mature");el("heading").textContent="Mature scene";el("story").textContent="This scene is marked as mature content: "+(s.contentDescriptors||[]).join(", ").replace(/-/g," ")+". Continue only if you meet the age requirement where you live.";el("objective").textContent="Scene access is restricted.";el("result").textContent="";el("choices").replaceChildren();const allow=document.createElement("button");allow.type="button";allow.textContent="I meet the age requirement — enter scene";allow.addEventListener("click",()=>{verifiedScenes.add(s.id);show();});const back=document.createElement("button");back.type="button";back.textContent="Do not enter this scene";back.addEventListener("click",()=>{current=history.pop()||D.startSceneId;show();});el("choices").append(allow,back);return;}visited.add(current);el("chapter").textContent=s.chapter;el("heading").textContent=s.heading;el("story").textContent=s.body;el("objective").textContent="Objective: "+s.objective;el("result").textContent="";el("choices").replaceChildren();(s.choices||[]).forEach(c=>{const b=document.createElement("button");b.type="button";b.textContent=c.label;b.addEventListener("click",()=>{if(paused)return;if(c.effect&&!inventory.includes(c.effect))inventory.push(c.effect);el("result").textContent=c.result;history.push(current);current=c.next;window.setTimeout(show,350);});el("choices").append(b);});el("progress").textContent="Scenes discovered: "+visited.size+" / "+D.scenes.length;el("inventory").textContent="Story traits: "+(inventory.length?inventory.join(", "):"none yet");if(s.ending){const b=document.createElement("button");b.type="button";b.textContent="Play another path";b.addEventListener("click",()=>{if(!paused)restart()});el("choices").append(b);}emitProgress();}function restart(){current=D.startSceneId;visited=new Set();inventory=[];verifiedScenes=new Set();history=[];show();}el("restart").addEventListener("click",restart);show();})();</script></body></html>';
}

export function buildGameAdaptationFile(options) {
  return new Blob([createGameAdaptationHtml(options)], { type: "text/html;charset=utf-8" });
}
