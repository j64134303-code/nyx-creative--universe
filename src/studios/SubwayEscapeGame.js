import { createGame3DHtml } from "./Game3DEngine.js";
import { addGameSceneObject, createSubwayEscapeWorldBlueprint } from "./GameSceneBuilder.js";

export function createSubwayEscapeGameHtml({ title = "Subway Escape: Night Shift", gameInstanceId = "" } = {}) {
  let scene = createSubwayEscapeWorldBlueprint();
  const add = (type, options) => { scene = addGameSceneObject(scene, type, options); };

  // Named scene actors activate the 3D engine's built-in subway AI, key,
  // baton, exit, doll, train and ambusher systems.
  add("character", {
    id: "night-shift-guard", name: "Night Shift Guard",
    x: 18, y: 0, z: -49, scaleX: .72, scaleY: 1.55, scaleZ: .62,
    color: "#713b37", solid: false
  });
  add("character", {
    id: "porcelain-doll", name: "Porcelain Doll",
    x: 7, y: 0, z: -22, scaleX: .42, scaleY: .86, scaleZ: .4,
    color: "#c4b9a8", solid: false
  });
  add("character", {
    id: "human-mimic-ambusher", name: "Ambusher Mimic",
    x: -5, y: 0, z: -42, scaleX: .66, scaleY: 1.5, scaleZ: .58,
    color: "#343a3b", solid: false
  });
  add("enemy", {
    id: "track-crawler", name: "Track Crawler",
    x: 4, y: 0, z: -46, scaleX: .55, scaleY: 1.05, scaleZ: .52,
    color: "#4b4542", solid: false
  });
  add("vehicle", {
    id: "abandoned-subway-train", name: "Abandoned Subway Train",
    x: 34, y: 0, z: -38, scaleX: 8, scaleY: 2.8, scaleZ: 3.4,
    color: "#493d3a", solid: false
  });
  add("building", {
    id: "cracked-ticket-machine", name: "Broken Ticket Machine",
    x: -8, y: 1, z: 6, scaleX: .75, scaleY: 1.7, scaleZ: .55,
    color: "#4d4b45"
  });
  add("building", {
    id: "abandoned-luggage", name: "Discarded Travel Luggage",
    x: 8, y: .45, z: -17, scaleX: .75, scaleY: .5, scaleZ: .48,
    color: "#53433b", solid: false
  });
  add("light", {
    id: "emergency-red-beacon", name: "Emergency Red Warning Beacon",
    x: -8, y: 3.8, z: -29, scaleX: .25, scaleY: .35, scaleZ: .25,
    color: "#a62d27", solid: false
  });

  const instructions = [
    "Subway Escape: Night Shift. Third-person 3D survival horror in an abandoned underground station.",
    "Explore the ticket hall, platforms, rail tunnel, staff corridor, lift shaft and emergency stairs.",
    "Find the service baton and brass key, survive the hunting guard, the porcelain doll, a human mimic and a track crawler, then unlock the emergency exit.",
    "Use WASD or the on-screen controls to move, F or Attack to strike, E or Interact to collect and unlock. Tap the world to rotate the camera."
  ].join(" ");

  const html = createGame3DHtml({
    title,
    gameInstanceId,
    instructions,
    playerColor: "#52636a",
    goalColor: "#d2a85f",
    difficulty: "hard",
    scene: {
      ...scene,
      worldPopulation: {
        enabled: false,
        mainCharacter: { procedural: true },
        people: { enabled: false, count: 0 },
        animals: { enabled: false, count: 0 }
      }
    },
    threeDProfile: {
      renderer: "webgl",
      pipeline: "forward",
      camera: "third-person",
      worldType: "level-based",
      quality: "adaptive",
      targetFrameRate: 60,
      shadows: true,
      ambientOcclusion: true,
      postProcessing: true,
      physics: true,
      navigation: true,
      features: ["skeletal-animation", "advanced-physics", "navigation", "cinematic-cameras", "spatial-audio", "environment-effects"]
    },
    genres: [],
    gameMode: "horror",
    coreMechanics: [
      "third-person human movement and camera orbit",
      "subway navigation and collision",
      "guard pursuit and baton combat",
      "mimic and doll encounters",
      "key, inventory and locked emergency exit",
      "health, damage, sound and save-resume"
    ],
    features: ["abandoned subway environment", "flickering station lights", "moving train hazard", "horror atmosphere overlay", "mobile touch controls"]
  });

  const style = `<style id="nyx-subway-hybrid-style">
    body{background:#08090d!important;color:#e7e0d5!important}
    main{width:min(100%,1120px)!important}
    h1{color:#d8c7a4!important;letter-spacing:.045em;text-transform:uppercase}
    main>p{color:#a8a29a!important}
    #nyx-subway-view{position:relative;width:100%;overflow:hidden;border:1px solid #62594e;border-radius:12px;background:#05070b;isolation:isolate}
    #nyx-subway-view canvas{width:100%;display:block;aspect-ratio:16/9;border:0!important;border-radius:0!important;background:#090d12}
    #nyx-horror-overlay{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:2;background:radial-gradient(ellipse at center,transparent 42%,rgba(0,0,0,.32) 100%)}
    #nyx-horror-overlay:before{content:"";position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(210,220,215,.035) 0 1px,transparent 1px 4px);opacity:.35;mix-blend-mode:screen}
    #nyx-horror-overlay:after{content:"";position:absolute;inset:-8%;background:radial-gradient(ellipse at 50% 48%,transparent 35%,rgba(0,0,0,.58) 100%);animation:nyx-subway-flicker 7s infinite steps(1,end)}
    #nyx-subway-label{position:absolute;left:14px;top:12px;color:#c6b99c;background:#090b0dcc;border:1px solid #655b4c;padding:6px 9px;border-radius:4px;font:700 10px/1.2 ui-monospace,monospace;letter-spacing:.13em}
    #nyx-subway-rec{position:absolute;right:14px;top:12px;color:#d56b5f;font:700 10px ui-monospace,monospace;letter-spacing:.12em;text-shadow:0 0 8px #9d302b}
    #nyx-subway-rec:before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:#c53a32;margin-right:6px;box-shadow:0 0 8px #c53a32;animation:nyx-rec-pulse 1.2s infinite}
    #status{color:#e5c98f!important}
    button{background:linear-gradient(#373b3c,#1a2023)!important;border:1px solid #77736a!important;color:#eee5d7!important;border-radius:7px!important}
    button[data-key="f"],button[data-key="e"]{border-color:#9b7658!important}
    button[data-key=" "],button[data-key="k"],button[data-key="b"],button[data-key="u"]{display:none!important}
    @keyframes nyx-subway-flicker{0%,8%,10%,52%,54%,100%{opacity:1}9%,53%{opacity:.38}76%{opacity:.84}}
    @keyframes nyx-rec-pulse{50%{opacity:.3}}
    @media(max-width:600px){#nyx-subway-label{font-size:8px;left:7px;top:7px}#nyx-subway-rec{font-size:8px;right:7px;top:7px}}
  </style>`;
  const wrapped = html
    .replace("</head>", style + "</head>")
    .replace(
      '<canvas id="world" width="960" height="540" aria-label="Playable 3D game world"></canvas>',
      '<div id="nyx-subway-view"><canvas id="world" width="960" height="540" aria-label="Playable 3D subway horror world"></canvas><div id="nyx-horror-overlay" aria-hidden="true"><span id="nyx-subway-label">PLATFORM 01 // NIGHT SERVICE</span><span id="nyx-subway-rec">RECORDING</span></div></div>'
    );
  return wrapped;
}
