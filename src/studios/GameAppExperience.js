const clean = value => String(value || "").replace(/\.html?$/i, "").replace(/[<>]/g, "").trim().slice(0, 100);
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));

export function createGameAppIdentity(asset = {}) {
  const metadata = asset.metadata || {};
  const title = clean(metadata.gameTitle || metadata.title || asset.file_name || asset.projectTitle || "NYX Game").replace(/(?:-2d)?-prototype$/i, "").replace(/[-_]+/g, " ") || "NYX Game";
  const genres = Array.isArray(metadata.genres) ? metadata.genres.map(value => String(value).toLowerCase()) : [];
  const genre = genres[0] || "adventure";
  const initials = title.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0].toUpperCase()).join("") || "G";
  const palettes = {
    racing: ["#102b45", "#e05b38"], platformer: ["#182f25", "#83c96b"],
    puzzle: ["#24204b", "#a78bfa"], rpg: ["#332016", "#d6a45e"],
    adventure: ["#102b35", "#70c8c1"], horror: ["#24131c", "#b34c61"],
    default: ["#211638", "#b99af5"]
  };
  const key = Object.keys(palettes).find(item => genre.includes(item)) || "default";
  const [background, accent] = palettes[key];
  const routes = genre.includes("racing")
    ? ["Garage", "Events", "Settings"]
    : genre.includes("rpg")
      ? ["Quests", "Inventory", "Characters", "Settings"]
      : genre.includes("puzzle")
        ? ["Chapters", "Collections", "Settings"]
        : genre.includes("platformer")
          ? ["Worlds", "Characters", "Achievements", "Settings"]
          : ["Explore", "Objectives", "Achievements", "Settings"];
  return { title, genre, initials, background, accent, routes, description: clean(metadata.description || asset.projectTitle || "Your own game world.") };
}

/** Build a transferable, single-file game app wrapper. It keeps the actual NYX game intact inside its own play surface. */
export function buildPortableGameAppHtml(gameHtml, identity) {
  const app = { ...identity, title: clean(identity?.title || "NYX Game") };
  const source = String(gameHtml || "");
  if (!/^\s*(?:<!doctype html|<html)/i.test(source)) throw new Error("A valid saved HTML game is required before it can be packaged.");
  const title = escapeHtml(app.title);
  const initials = escapeHtml(app.initials || "G");
  const genre = escapeHtml(app.genre || "adventure");
  const accent = /^#[0-9a-f]{6}$/i.test(app.accent || "") ? app.accent : "#b99af5";
  const background = /^#[0-9a-f]{6}$/i.test(app.background || "") ? app.background : "#211638";
  const routes = (app.routes || ["Objectives", "Settings"]).map(escapeHtml);
  const encodedSource = source;
  const srcdoc = encodedSource.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="${background}"><title>${title}</title><style>
  *{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;background:#08070d;color:#fff;font-family:system-ui,-apple-system,sans-serif}button{font:inherit;cursor:pointer}.home{min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:28px 20px;text-align:center;background:radial-gradient(ellipse at 50% 20%,${accent}55,transparent 42%),linear-gradient(145deg,${background},#08070d 80%)}.logo{width:112px;height:112px;border:2px solid ${accent};border-radius:30px;display:grid;place-items:center;margin-bottom:22px;background:#09071199;box-shadow:0 15px 60px ${accent}44;font-size:38px;font-weight:900;letter-spacing:-.08em}.home h1{font-size:clamp(30px,8vw,52px);margin:0 0 8px}.sub{color:#c9c2d3;margin:0 0 28px}.actions{width:min(360px,100%);display:grid;gap:11px}.action{padding:15px 18px;border:1px solid ${accent};border-radius:13px;color:white;background:#171321;font-weight:750}.primary{background:${accent};color:#120d19}.route{display:none;min-height:100%;padding:24px;max-width:720px;margin:auto}.route h2{margin-top:8vh}.route button{margin:8px 8px 0 0;padding:12px 16px;border-radius:10px;border:1px solid ${accent};background:#171321;color:#fff}.play{display:none;position:fixed;inset:0;background:#000}.play iframe{width:100%;height:100%;border:0;background:#000}.gamebar{position:absolute;z-index:2;top:env(safe-area-inset-top,8px);right:10px;display:flex;gap:8px}.gamebar button{border:1px solid #ffffff66;border-radius:9px;padding:9px 12px;background:#090711bb;color:#fff}.hint{color:#aaa;margin-top:24px;font-size:12px}
  </style></head><body><main id="home" class="home"><div class="logo" aria-label="${title} logo">${initials}</div><h1>${title}</h1><p class="sub">${genre} · ${escapeHtml(app.description || "Your game world awaits.")}</p><div class="actions"><button class="action primary" id="play">PLAY</button><button class="action" id="continue">Continue</button><button class="action" id="contents">GAME CONTENTS</button><button class="action" id="settings">SETTINGS</button><button class="action" id="exit" hidden>EXIT TO NYX</button></div><p class="hint">A standalone NYX game · ${genre}</p></main><section id="route" class="route"><button id="back">← Back</button><h2 id="routeTitle">Game contents</h2><div id="routeBody"></div></section><section id="playArea" class="play"><div class="gamebar"><button id="restart">Restart</button><button id="fullscreen">Full screen</button><button id="menu">Menu</button></div><iframe id="game" title="${title}" sandbox="allow-scripts allow-pointer-lock allow-forms allow-modals" allow="fullscreen; gamepad" srcdoc="${srcdoc}"></iframe></section><script>
  const home=document.getElementById('home'),route=document.getElementById('route'),playArea=document.getElementById('playArea'),frame=document.getElementById('game');let lastRoute='contents',innerLoaded=false,pendingRestore=null,pendingReset=false;
  const saveKey='nyx-portable-game-progress:'+encodeURIComponent('${app.title}');
  const sendRestore=payload=>{pendingRestore=payload;if(innerLoaded){frame.contentWindow.postMessage({type:'NYX_GAME_RESTORE_PROGRESS',payload},'*');pendingRestore=null}};
  const restoreLocal=()=>{if(pendingRestore){const payload=pendingRestore;sendRestore(payload);return}try{const payload=JSON.parse(localStorage.getItem(saveKey)||'null');if(payload)sendRestore(payload)}catch{}};
  frame.addEventListener('load',()=>{innerLoaded=true;frame.contentWindow.postMessage({type:'NYX_GAME_PAUSE'},'*');if(pendingReset){frame.contentWindow.postMessage({type:'NYX_GAME_RESTART'},'*');pendingReset=false}restoreLocal()});
  function resetGame(){try{localStorage.removeItem(saveKey)}catch{}pendingRestore=null;parent.postMessage({type:'NYX_GAME_RESET_PROGRESS'},'*');if(innerLoaded)frame.contentWindow.postMessage({type:'NYX_GAME_RESTART'},'*');else pendingReset=true}
  function showRoute(name){frame.contentWindow.postMessage({type:'NYX_GAME_PAUSE'},'*');lastRoute=name;home.style.display='none';route.style.display='block';document.getElementById('routeTitle').textContent=name==='settings'?'Settings':name==='contents'?'Game contents':name;const body=document.getElementById('routeBody');body.replaceChildren();const p=document.createElement('p');p.textContent=name==='settings'?'Use the controls provided inside the game. You can restart or return to this game menu at any time.':name==='contents'?'Explore the game’s own worlds, objectives and features from inside the experience.':'This section is available inside the game world.';body.append(p);const b=document.createElement('button');b.textContent='Play';b.onclick=startGame;body.append(b)}
  function startGame(){home.style.display='none';route.style.display='none';playArea.style.display='block';frame.contentWindow.postMessage({type:'NYX_GAME_RESUME'},'*')}
  document.getElementById('play').onclick=()=>{resetGame();startGame()};document.getElementById('continue').onclick=startGame;document.getElementById('contents').onclick=()=>showRoute('contents');document.getElementById('settings').onclick=()=>showRoute('settings');const exitButton=document.getElementById('exit');if(window.parent!==window)exitButton.hidden=false;exitButton.onclick=()=>parent.postMessage({type:'NYX_GAME_EXIT_TO_LIBRARY'},'*');document.getElementById('back').onclick=()=>{route.style.display='none';home.style.display='flex'};document.getElementById('menu').onclick=()=>{frame.contentWindow.postMessage({type:'NYX_GAME_PAUSE'},'*');playArea.style.display='none';home.style.display='flex'};document.getElementById('restart').onclick=resetGame;document.getElementById('fullscreen').onclick=()=>{const target=document.documentElement;if(target.requestFullscreen)Promise.resolve(target.requestFullscreen()).catch(()=>{})};
  window.addEventListener('message',event=>{if(event.source===frame.contentWindow&&event.data?.type==='NYX_GAME_PROGRESS'){try{localStorage.setItem(saveKey,JSON.stringify(event.data.payload))}catch{}parent.postMessage(event.data,'*')}if(event.source===parent&&event.data?.type==='NYX_GAME_RESTORE_PROGRESS'){try{localStorage.setItem(saveKey,JSON.stringify(event.data.payload))}catch{}sendRestore(event.data.payload)}});
  </script></body></html>`;
}
