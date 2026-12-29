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
    "Subway Escape: Night Shift. You are the lone night-shift station technician sent to investigate a distress call from the last train. Your partner has vanished, the emergency exit has locked, and something in the tunnels is copying human behavior.",
    "Explore the ticket hall, platforms, rail tunnel, staff corridor, lift shaft and emergency stairs. The station is empty until the imitations begin moving.",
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

  return html;
}
