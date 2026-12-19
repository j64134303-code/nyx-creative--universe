const clean = (value, limit = 700) => String(value ?? "").replace(/\\s+/g, " ").trim().slice(0, limit);
const asArray = value => Array.isArray(value) ? value.filter(Boolean) : [];

function durationValue(value) {
  const duration = Number(value?.durationSeconds ?? value?.duration ?? value?.lengthSeconds);
  return Number.isFinite(duration) && duration > 0 ? duration : null;
}

function shotPrompt(brief, scene, shot, index, count) {
  const characterCanon = asArray(scene.characters).map(character => [
    character.name,
    character.visualDescription || character.appearance,
    character.wardrobe,
    character.wardrobeColor,
    character.emotion,
    character.action
  ].filter(Boolean).join(": ")).filter(Boolean).join("; ");
  const locationCanon = scene.locationDescription || scene.location || "";
  const props = asArray(scene.props).map(prop => typeof prop === "string" ? prop : [prop.name, prop.description].filter(Boolean).join(": ")).join("; ");
  const continuity = [
    scene.continuityNotes,
    scene.visualContinuity,
    characterCanon ? "Character identity and wardrobe must remain consistent: " + characterCanon : "",
    locationCanon ? "Location continuity: " + locationCanon : "",
    props ? "Prop continuity: " + props : ""
  ].filter(Boolean).join(". ");
  const direction = [
    shot.description || shot.action || scene.description || scene.visualPrompt || scene.title,
    shot.visualPrompt,
    shot.action,
    shot.shotType || shot.camera || scene.shotType ? "Shot: " + (shot.shotType || shot.camera || scene.shotType) : "",
    shot.cameraMovement || scene.cameraMovement ? "Camera: " + (shot.cameraMovement || scene.cameraMovement) : "",
    shot.framing || scene.framing,
    shot.lighting || scene.lighting,
    shot.emotion || scene.emotion
  ].filter(Boolean).join(". ");
  return clean([
    brief,
    "Scene " + (index + 1) + " of " + count + ": " + (scene.title || "Untitled scene"),
    continuity,
    direction,
    "Create continuous, fully moving live-action-style or animated video footage for this shot. Do not create a still image, slideshow, storyboard, title card or static illustration."
  ].filter(Boolean).join(". "), 1000);
}

/**
 * Convert a director-authored scene/shot plan into provider-sized moving-video
 * jobs. Long scenes must arrive as directed shots; NYX never silently truncates
 * a requested film or fabricates repeated shots to fill its runtime.
 */
export function buildFilmVideoSceneQueue({ prompt, scenePlan, targetDuration, aspectRatio = "9:16" } = {}) {
  const brief = clean(prompt, 1000);
  if (!brief) throw new Error("The film brief is missing.");
  const scenes = asArray(scenePlan);
  const normalizedRatio = aspectRatio === "16:9" || aspectRatio === "1280:720" ? "1280:720"
    : aspectRatio === "1:1" || aspectRatio === "960:960" ? "960:960" : "720:1280";
  if (!scenes.length) {
    const target = Number(targetDuration);
    const requested = Number.isFinite(target) && target > 0 ? target : 5;
    if (requested > 30) {
      throw new Error("NYX needs the director's scene and shot breakdown before it can generate a film longer than 30 seconds. No shortened clip will be presented as the complete film.");
    }
    return [{
      id: "scene-1-shot-1",
      sceneId: "scene-1",
      title: "Opening shot",
      prompt: clean(brief + ". Create continuous moving video footage, not a still image or slideshow.", 1000),
      duration: Math.max(3, Math.min(30, Math.round(requested))),
      ratio: normalizedRatio
    }];
  }

  const rawShots = [];
  scenes.forEach((scene, sceneIndex) => {
    const shots = asArray(scene.shots || scene.shotList || scene.directedShots);
    if (shots.length) {
      shots.forEach((shot, shotIndex) => rawShots.push({ scene, shot, sceneIndex, shotIndex, shotCount: shots.length }));
    } else {
      rawShots.push({ scene, shot: {}, sceneIndex, shotIndex: 0, shotCount: 1 });
    }
  });
  if (rawShots.length > 40) throw new Error("This film contains more than 40 generated shots. Split the production into separately directed sequences before rendering.");

  const totalTarget = Number(targetDuration);
  const sceneDurations = scenes.map(scene => durationValue(scene));
  const knownTotal = sceneDurations.reduce((sum, value) => sum + (value || 0), 0);
  const missingScenes = sceneDurations.filter(value => value == null).length;
  const fallbackSceneDuration = missingScenes
    ? Math.max(3, ((Number.isFinite(totalTarget) && totalTarget > 0 ? totalTarget : Math.max(15, scenes.length * 8)) - knownTotal) / missingScenes)
    : 0;

  const sceneShotTotals = new Map();
  rawShots.forEach(item => sceneShotTotals.set(item.sceneIndex, (sceneShotTotals.get(item.sceneIndex) || 0) + 1));
  const queue = rawShots.map((item, index) => {
    const sceneDuration = sceneDurations[item.sceneIndex] || fallbackSceneDuration;
    const shotDuration = durationValue(item.shot) || sceneDuration / Math.max(1, sceneShotTotals.get(item.sceneIndex));
    if (shotDuration < 3 || shotDuration > 30) {
      throw new Error("Shot " + (index + 1) + " is " + shotDuration.toFixed(1) + " seconds. Each generated video shot must be between 3 and 30 seconds; the director must divide longer scenes into distinct shots.");
    }
    return {
      id: clean(item.shot.id || item.scene.id + "-shot-" + (item.shotIndex + 1), 100) || "shot-" + (index + 1),
      sceneId: clean(item.scene.id || "scene-" + (item.sceneIndex + 1), 100),
      title: clean(item.shot.title || item.scene.title || "Scene " + (item.sceneIndex + 1), 120),
      prompt: shotPrompt(brief, item.scene, item.shot, item.sceneIndex, scenes.length),
      duration: Math.round(shotDuration),
      ratio: normalizedRatio
    };
  });
  const total = queue.reduce((sum, item) => sum + item.duration, 0);
  if (Number.isFinite(totalTarget) && totalTarget > 0 && Math.abs(total - totalTarget) > Math.max(2, totalTarget * 0.08)) {
    throw new Error("The directed shot plan totals " + total + " seconds, but the requested film is " + Math.round(totalTarget) + " seconds. NYX must reconcile the director's shot durations before generating footage.");
  }
  return queue;
}
