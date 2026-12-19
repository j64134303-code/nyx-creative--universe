const PLAN_KEYS = ["scenePlan", "scenes", "directedScenes", "sceneDirections", "shotList", "storyboard", "shots", "directorPlan"];
const OPERATION_KEYS = new Set(["create_timeline", "generate_video", "render_video"]);

function asSceneArray(value) {
  if (Array.isArray(value)) return value.length ? value : null;
  if (!value || typeof value !== "object") return null;
  for (const key of ["scenes", "scenePlan", "directedScenes", "shotList", "storyboard", "shots"]) {
    if (Array.isArray(value[key]) && value[key].length) return value[key];
  }
  return null;
}

function collectPlans(value, found = [], depth = 0) {
  if (!value || typeof value !== "object" || depth > 7) return found;
  if (Array.isArray(value)) {
    for (const item of value) collectPlans(item, found, depth + 1);
    return found;
  }
  for (const key of PLAN_KEYS) {
    const plan = asSceneArray(value[key]);
    if (plan) found.push(plan);
  }
  if (value.parameters && typeof value.parameters === "object") collectPlans(value.parameters, found, depth + 1);
  if (value.executionPlan && typeof value.executionPlan === "object") collectPlans(value.executionPlan, found, depth + 1);
  if (Array.isArray(value.operations)) {
    for (const operation of value.operations) {
      if (operation?.studioId === "film" || OPERATION_KEYS.has(operation?.operation)) {
        collectPlans(operation.parameters || operation, found, depth + 1);
      }
    }
  }
  if (Array.isArray(value.deliverables)) {
    for (const item of value.deliverables) {
      if (typeof item?.content === "string") {
        const parsed = parseJsonCandidates(item.content);
        for (const candidate of parsed) collectPlans(candidate, found, depth + 1);
      } else collectPlans(item, found, depth + 1);
    }
  }
  return found;
}

function parseJsonCandidates(text) {
  const source = String(text || "").trim();
  if (!source) return [];
  const candidates = [source];
  const fences = source.match(/```(?:json)?\s*[\s\S]*?```/gi) || [];
  for (const fence of fences) candidates.push(fence.replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim());
  const first = source.indexOf("{");
  const last = source.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(source.slice(first, last + 1));
  const parsed = [];
  for (const candidate of candidates) {
    try { parsed.push(JSON.parse(candidate)); } catch { /* Ignore prose and malformed candidates. */ }
  }
  return parsed;
}

export function extractFilmDirectorScenePlan(result) {
  const candidates = [];
  collectPlans(result?.executionPlan, candidates);
  collectPlans(result, candidates);
  for (const parsed of parseJsonCandidates(result?.response)) collectPlans(parsed, candidates);
  for (const deliverable of result?.deliverables || []) {
    for (const parsed of parseJsonCandidates(deliverable?.content)) collectPlans(parsed, candidates);
  }
  return candidates.find(plan => plan.length > 0) || [];
}

export function validateFilmDirectorScenePlan(scenes, targetDuration) {
  if (!Array.isArray(scenes) || !scenes.length) return { valid: false, errors: ["No directed scenes were returned."] };
  const errors = [];
  const ids = new Set();
  let total = 0;
  for (const [index, scene] of scenes.entries()) {
    const id = String(scene?.id || scene?.sceneId || "").trim();
    const duration = Number(scene?.durationSeconds ?? scene?.duration);
    if (!id || ids.has(id)) errors.push("Scene " + (index + 1) + " needs a unique ID.");
    ids.add(id);
    for (const field of ["title", "storyPurpose", "description", "shotType", "cameraMovement", "cameraLens", "framing", "lighting"]) {
      if (!String(scene?.[field] || "").trim()) errors.push("Scene " + (index + 1) + " is missing " + field + ".");
    }
    if (!Number.isFinite(duration) || duration <= 0) errors.push("Scene " + (index + 1) + " needs a positive duration.");
    else total += duration;
    const shots = Array.isArray(scene?.shots) ? scene.shots : Array.isArray(scene?.shotList) ? scene.shotList : [];
    if (shots.length) {
      let shotTotal = 0;
      for (const [shotIndex, shot] of shots.entries()) {
        const shotDuration = Number(shot?.durationSeconds ?? shot?.duration);
        if (!String(shot?.id || shot?.shotId || "").trim()) errors.push("Scene " + (index + 1) + ", shot " + (shotIndex + 1) + " needs an ID.");
        if (!Number.isFinite(shotDuration) || shotDuration < 3 || shotDuration > 30) errors.push("Scene " + (index + 1) + ", shot " + (shotIndex + 1) + " must be 3–30 seconds.");
        else shotTotal += shotDuration;
        for (const field of ["description", "shotType", "cameraMovement", "cameraLens", "framing", "lighting"]) {
          if (!String(shot?.[field] || "").trim()) errors.push("Scene " + (index + 1) + ", shot " + (shotIndex + 1) + " is missing " + field + ".");
        }
      }
      if (Number.isFinite(duration) && Math.abs(shotTotal - duration) > 0.5) errors.push("Scene " + (index + 1) + " shot durations do not add up to its scene duration.");
    } else if (duration > 30) {
      errors.push("Scene " + (index + 1) + " exceeds 30 seconds and must be divided into directed shots.");
    }
    const characters = Array.isArray(scene?.characters) ? scene.characters : [];
    for (const [characterIndex, character] of characters.entries()) {
      for (const field of ["id", "name", "visualDescription", "wardrobe", "action", "emotion"]) {
        if (!String(character?.[field] || "").trim()) errors.push("Scene " + (index + 1) + ", character " + (characterIndex + 1) + " is missing " + field + ".");
      }
    }
  }
  const expected = Number(targetDuration);
  if (Number.isFinite(expected) && expected > 0 && Math.abs(total - expected) > Math.max(1, expected * 0.02)) {
    errors.push("Scene durations total " + total + " seconds instead of the requested " + expected + " seconds.");
  }
  return { valid: errors.length === 0, errors, totalDurationSeconds: total, sceneCount: scenes.length };
}
