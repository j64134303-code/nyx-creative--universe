import { supabase } from "../lib/supabase";

import { buildFilmSceneImagePrompt } from "./FilmScenePrompt.js";

const clean = (value, limit = 1200) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);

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
  const suppliedVisualDescription = [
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
  ].filter(Boolean).join(". ");
  const visualDescription = suppliedVisualDescription.length >= 50 &&
    !/^(?:consistent lead character|original character|character)(?:\b|\.)/i.test(suppliedVisualDescription.trim())
    ? suppliedVisualDescription
    : [
        suppliedVisualDescription,
        "Design one distinctive original fictional character named " + name + ".",
        "Create a believable age presentation, facial structure, hairstyle, body proportions and practical costume appropriate to the film premise.",
        "Choose specific identifying features and keep them identical in every subsequent scene.",
        "Use wardrobe colour " + clean(character?.wardrobeColor || "#62516f", 40),
        "Production look: " + clean(productionBible.visualLook?.description || productionBible.visualLook?.style || "cinematic naturalism", 300)
      ].filter(Boolean).join(". ");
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
    sceneMetadata: {
      sceneId: scene.id,
      shotId: scene.shotId,
      sceneNumber: scene.sceneNumber,
      sceneTitle: scene.title,
      storyPurpose: scene.storyPurpose,
      description: scene.description,
      location: scene.location,
      timeOfDay: scene.timeOfDay,
      startSeconds: scene.startSeconds,
      endSeconds: scene.endSeconds,
      durationSeconds: scene.durationSeconds,
      shotType: scene.shotType,
      cameraMovement: scene.cameraMovement,
      cameraLens: scene.cameraLens,
      framing: scene.framing,
      screenDirection: scene.screenDirection,
      lighting: scene.lighting,
      colorGrade: scene.colorGrade,
      continuityNotes: scene.continuityNotes,
      transitionIn: scene.transitionIn,
      transitionOut: scene.transitionOut,
      props: scene.props || [],
      soundCues: scene.soundCues || [],
      characterIds: (scene.characters || []).map(character => character.id).filter(Boolean)
    },
    imageMode: "creative",
    width,
    height
  });
  const response = await fetch(data.asset.signedUrl);
  if (!response.ok) throw new Error("NYX generated the scene image but could not retrieve it for the editable Film timeline (HTTP " + response.status + ").");
  const blob = await response.blob();
  if (!blob.size || !/^image\/(png|jpeg|webp|gif)$/i.test(blob.type || data.asset.mime_type || "")) {
    throw new Error("NYX received an empty or unsupported generated scene image. The shot was not added to the film.");
  }
  const previewUrl = URL.createObjectURL(blob);
  try {
    const decodedImage = new Image();
    decodedImage.src = previewUrl;
    await decodedImage.decode();
    if (!(decodedImage.naturalWidth > 0 && decodedImage.naturalHeight > 0)) {
      throw new Error("The generated scene image has no decodable picture dimensions.");
    }
  } catch (decodeError) {
    throw new Error("NYX saved the scene image but could not decode it for the Film timeline: " + (decodeError?.message || "image decode failed"));
  } finally {
    URL.revokeObjectURL(previewUrl);
  }
  return {
    file: null,
    providerAssetId: data.asset.id,
    mimeType: blob.type || data.asset.mime_type || "image/png",
    provider: data.provider || "cloudflare-workers-ai",
    model: data.model || null,
    prompt,
    referenceAssetIds: [...new Set(referenceAssetIds.filter(Boolean))].slice(0, 4),
    dimensions: { width, height },
    aspectRatio: ratio
  };
}
