import { supabase } from "../lib/supabase";

const clean = (value, limit = 1200) => String(value ?? "").replace(/\\s+/g, " ").trim().slice(0, limit);

function normalizeCharacterList(value) {
  if (Array.isArray(value)) return value.filter(item => item && typeof item === "object");
  if (value && typeof value === "object") return Object.values(value).filter(item => item && typeof item === "object");
  return [];
}

export function buildFilmSceneImagePrompt({ filmBrief = "", scene = {}, productionBible = {} } = {}) {
  const look = productionBible.visualLook || {};
  const characters = normalizeCharacterList(productionBible.characterBible);
  const sceneCharacters = normalizeCharacterList(scene.characters);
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
    "Shot type and composition: " + clean(scene.shotType, 100) + "; " + clean(scene.framing, 260),
    "Camera and lens: " + clean(scene.cameraMovement, 140) + "; " + clean(scene.cameraLens, 100),
    "Location and time: " + clean(scene.location, 180) + "; " + clean(scene.timeOfDay, 80),
    "Lighting: " + clean(scene.lighting, 180),
    "Colour grade: " + clean(scene.colorGrade || look.colorGrade || look.palette, 180),
    "Production visual style: " + clean(look.description || look.style || look.medium || productionBible.visualStyle, 500),
    "Character identity and performance canon: " + clean(characterDetails, 1600),
    "Props and set continuity: " + clean((scene.props || []).map(item => typeof item === "string" ? item : item?.name || item?.description).join(", "), 500),
    "Continuity instruction: " + clean(scene.continuityNotes, 500),
    "Respect the exact scene action, character identities, costumes, geography, eyelines and visual direction. Compose a coherent film frame with cinematic depth, motivated lighting and readable staging.",
    "No text, captions, labels, watermarks, logos, borders or unrelated characters."
  ].filter(Boolean).join("\\n");
}

async function invokeImageGeneration(body) {
  const { data, error } = await supabase.functions.invoke("nyx-core", { body });
  if (error) throw new Error(error.message || "NYX could not reach its image-generation service.");
  if (!data?.success || !data?.saved || !data?.asset?.id || !data?.asset?.signedUrl) {
    throw new Error(data?.error || data?.message || "The image provider did not return a saved, readable image asset.");
  }
  return data;
}

export async function generateFilmCharacterReference({ projectId, character, productionBible = {} } = {}) {
  if (!projectId) throw new Error("A saved project is required before generating character identity references.");
  const name = clean(character?.name || character?.characterName || "Original character", 120);
  const visualDescription = [
    character?.visualDescription,
    character?.appearance,
    character?.agePresentation,
    character?.hair,
    character?.hairColor && "hair colour " + character.hairColor,
    character?.wardrobe,
    character?.wardrobeColor && "wardrobe colour " + character.wardrobeColor,
    character?.signatureFeatures,
    character?.distinctiveFeatures,
    "Production look: " + clean(productionBible.visualLook?.description || productionBible.visualLook?.style || "", 400)
  ].filter(Boolean).join(". ") || (
    "Design one distinctive original fictional character named " + name +
    ". Create a believable age presentation, facial structure, hairstyle, body proportions and practical costume appropriate to the film premise. " +
    "Choose specific identifying features and keep them identical in every subsequent scene. " +
    "Use wardrobe colour " + clean(character?.wardrobeColor || "#62516f", 40) +
    ". Production look: " + clean(productionBible.visualLook?.description || productionBible.visualLook?.style || "cinematic naturalism", 300)
  );
  const data = await invokeImageGeneration({
    action: "character_generate_image",
    projectId,
    characterName: name,
    prompt: visualDescription,
    characterBible: { ...character, name },
    imageMode: "character-reference",
    width: 448,
    height: 448
  });
  return {
    id: data.asset.id,
    name,
    signedUrl: data.asset.signedUrl,
    model: data.model,
    provider: data.provider || "cloudflare-workers-ai"
  };
}

export async function generateFilmSceneImage({
  projectId,
  filmBrief = "",
  scene = {},
  productionBible = {},
  aspectRatio = "9:16",
  referenceAssetIds = []
} = {}) {
  if (!projectId) throw new Error("A saved project is required before generating film scenes.");
  const ratio = ["9:16", "16:9", "1:1"].includes(aspectRatio) ? aspectRatio : "9:16";
  const width = ratio === "16:9" ? 1280 : ratio === "1:1" ? 1024 : 720;
  const height = ratio === "16:9" ? 720 : ratio === "1:1" ? 1024 : 1280;
  const prompt = buildFilmSceneImagePrompt({ filmBrief, scene, productionBible });
  const data = await invokeImageGeneration({
    action: "character_generate_image",
    projectId,
    characterName: clean(scene.title || "Film scene " + (scene.sceneNumber || ""), 120),
    prompt,
    characterBible: {
      visualLook: productionBible.visualLook || {},
      locationBible: productionBible.locationBible || [],
      propBible: productionBible.propBible || [],
      continuityRules: productionBible.continuityRules || [],
      sceneId: scene.id,
      sceneNumber: scene.sceneNumber
    },
    referenceAssetIds: [...new Set(referenceAssetIds.filter(Boolean))].slice(0, 4),
    imageMode: "creative",
    width,
    height
  });
  const response = await fetch(data.asset.signedUrl);
  if (!response.ok) throw new Error("NYX generated the scene image but could not retrieve it for the editable Film timeline (HTTP " + response.status + ").");
  const blob = await response.blob();
  if (!blob.size || !/^image\\/(png|jpeg|webp|gif)$/i.test(blob.type || data.asset.mime_type || "")) {
    throw new Error("NYX received an empty or unsupported generated scene image. The shot was not added to the film.");
  }
  const safeName = clean(scene.title || "film-scene", 80).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "film-scene";
  const extension = (blob.type || data.asset.mime_type || "image/png").split("/")[1].replace("jpeg", "jpg");
  return {
    file: new File([blob], safeName + "-" + (scene.sceneNumber || 1) + "." + extension, { type: blob.type || data.asset.mime_type || "image/png" }),
    providerAssetId: data.asset.id,
    provider: data.provider || "cloudflare-workers-ai",
    model: data.model || null,
    prompt,
    referenceAssetIds: [...new Set(referenceAssetIds.filter(Boolean))].slice(0, 4),
    dimensions: { width, height },
    aspectRatio: ratio
  };
}
