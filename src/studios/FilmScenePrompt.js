const clean = (value, limit = 1200) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);

function normalizeCharacterList(value) {
  if (Array.isArray(value)) return value.filter(item => item && typeof item === "object");
  if (value && typeof value === "object") return Object.values(value).filter(item => item && typeof item === "object");
  return [];
}

export function buildFilmSceneImagePrompt({ filmBrief = "", scene = {}, productionBible = {} } = {}) {
  const look = productionBible.visualLook || {};
  const characters = normalizeCharacterList(productionBible.characterBible);
  const sceneCharacters = normalizeCharacterList(scene.characters);
  const locations = normalizeCharacterList(productionBible.locationBible);
  const props = normalizeCharacterList(productionBible.propBible);
  const locationDetail = locations
    .filter(item => [item.id, item.name].some(value => String(value || "").toLowerCase() === String(scene.location || "").toLowerCase()))
    .map(item => item.name + ": " + (item.description || item.visualDescription || ""))
    .join("; ");
  const propNames = (scene.props || []).map(item => typeof item === "string" ? item : item?.name || item?.id || item?.description);
  const propDetails = props
    .filter(item => propNames.some(name => String(name || "").toLowerCase() === String(item.id || "").toLowerCase() || String(name || "").toLowerCase() === String(item.name || "").toLowerCase()))
    .map(item => item.name + ": " + (item.description || item.visualDescription || ""))
    .join("; ");
  const characterDetails = (sceneCharacters.length ? sceneCharacters : characters).map(character => [
    character.name,
    character.visualDescription || character.appearance,
    character.wardrobe,
    character.wardrobeColor && "wardrobe colour " + character.wardrobeColor,
    character.emotion && "performance emotion " + character.emotion,
    character.blocking && "blocking " + character.blocking,
    character.action && "action " + character.action
  ].filter(Boolean).join("; ")).filter(Boolean).join(" | ");
  return [
    "Create one original cinematic film frame for this specific shot, not a poster, storyboard panel, collage or generic template.",
    "Film premise and creative intent: " + clean(filmBrief, 1800),
    "Scene: " + clean(scene.title, 180),
    "Dramatic purpose: " + clean(scene.storyPurpose, 350),
    "What is visibly happening now: " + clean(scene.description || scene.action, 700),
    "Additional director visual instruction: " + clean(scene.visualPrompt, 700),
    "Shot type and composition: " + clean(scene.shotType, 100) + "; " + clean(scene.framing, 260),
    "Camera and lens: " + clean(scene.cameraMovement, 140) + "; " + clean(scene.cameraLens, 100),
    "Location and time: " + clean(scene.location, 180) + "; " + clean(scene.timeOfDay, 80),
    "Location bible detail: " + clean(locationDetail, 500),
    "Lighting: " + clean(scene.lighting, 180),
    "Colour grade: " + clean(scene.colorGrade || look.colorGrade || look.palette || look.colorPalette, 180),
    "Production visual style: " + clean(look.description || look.style || look.medium || look.visualStyle || productionBible.visualStyle, 500),
    "Character identity and performance canon: " + clean(characterDetails, 1600),
    "Props and set continuity: " + clean(propNames.join(", "), 500),
    "Prop bible detail: " + clean(propDetails, 500),
    "Sound design context: " + clean((scene.soundCues || []).map(item => typeof item === "string" ? item : item?.cue || item?.name || item?.description).join(", "), 500),
    "Continuity instruction: " + clean(scene.continuityNotes, 500),
    "Respect the exact scene action, character identities, costumes, geography, eyelines and visual direction. Compose a coherent film frame with cinematic depth, motivated lighting and readable staging.",
    "No text, captions, labels, watermarks, logos, borders or unrelated characters."
  ].filter(Boolean).join(String.fromCharCode(10));
}
