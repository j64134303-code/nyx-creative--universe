import { supabase } from "../lib/supabase";
import { saveProjectAsset, verifySavedImageAsset } from "./ProjectAssets";

function localCharacterReference({ projectId, characterName, prompt, characterBible = {} }) {
  const canvas = document.createElement("canvas");
  canvas.width = 448;
  canvas.height = 448;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot create a local character reference image.");
  const text = (String(characterName || "Original character") + " " + String(prompt || "")).toLowerCase();
  const palette = /blue|navy|ocean/.test(text) ? "#345b9b" : /red|crimson|fire/.test(text) ? "#9b3f49" : /green|forest/.test(text) ? "#416d55" : "#74518f";
  const skin = "#b98262";
  ctx.fillStyle = "#171020"; ctx.fillRect(0, 0, 448, 448);
  const glow = ctx.createRadialGradient(224, 165, 20, 224, 210, 260);
  glow.addColorStop(0, "#49345f"); glow.addColorStop(1, "#171020");
  ctx.fillStyle = glow; ctx.fillRect(0, 0, 448, 448);
  ctx.fillStyle = "#d8c7e8"; ctx.font = "bold 17px sans-serif"; ctx.textAlign = "center";
  ctx.fillText(String(characterName || "ORIGINAL CHARACTER").toUpperCase().slice(0, 28), 224, 34);
  // Full-body, original vector character illustration. This is a local concept
  // reference, not a photorealistic or provider-generated image.
  ctx.fillStyle = "#21182b"; ctx.beginPath(); ctx.ellipse(224, 400, 110, 20, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#292331"; ctx.fillRect(177, 315, 36, 92); ctx.fillRect(235, 315, 36, 92);
  ctx.fillStyle = "#17131d"; ctx.fillRect(169, 395, 53, 15); ctx.fillRect(229, 395, 53, 15);
  ctx.fillStyle = palette; ctx.beginPath(); ctx.moveTo(168, 185); ctx.lineTo(280, 185); ctx.lineTo(306, 325); ctx.lineTo(142, 325); ctx.closePath(); ctx.fill();
  ctx.fillStyle = skin; ctx.fillRect(205, 157, 38, 42);
  ctx.fillStyle = palette; ctx.beginPath(); ctx.moveTo(168, 190); ctx.lineTo(145, 305); ctx.lineTo(169, 313); ctx.lineTo(202, 225); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(280, 190); ctx.lineTo(303, 305); ctx.lineTo(279, 313); ctx.lineTo(246, 225); ctx.closePath(); ctx.fill();
  ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(224, 112, 57, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#241923"; ctx.beginPath(); ctx.arc(224, 92, 58, Math.PI, Math.PI * 2); ctx.lineTo(278, 112); ctx.quadraticCurveTo(255, 90, 224, 100); ctx.quadraticCurveTo(191, 89, 170, 116); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#241923"; ctx.beginPath(); ctx.arc(204, 116, 4, 0, Math.PI * 2); ctx.arc(244, 116, 4, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#603c35"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(213, 143); ctx.quadraticCurveTo(224, 150, 236, 142); ctx.stroke();
  ctx.fillStyle = "#d7c5e7"; ctx.fillRect(214, 205, 20, 95);
  ctx.fillStyle = "#e7d8f2"; ctx.font = "12px sans-serif"; ctx.fillText("LOCAL CONCEPT REFERENCE", 224, 433);
  return new Promise((resolve, reject) => canvas.toBlob(async blob => {
    if (!blob) { reject(new Error("NYX could not encode the local character reference.")); return; }
    try {
      const safeName = String(characterName || "character").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "character";
      const file = new File([blob], safeName + "-local-character-reference.png", { type: "image/png" });
      const asset = await saveProjectAsset({
        projectId, studioId: "characters", file, assetType: "image",
        metadata: {
          deliverableType: "character-reference-png",
          identityReference: false,
          conceptReference: true,
          qualityStatus: "reference_only",
          handoffReady: false,
          characterName: String(characterName || "Original character").slice(0, 120),
          characterBible,
          visualPrompt: String(prompt || "").slice(0, 1200),
          renderer: "NYX Local Procedural Character Illustrator",
          aiGenerated: false,
          fallbackReason: "Cloudflare Workers AI authentication was unavailable"
        }
      });
      resolve(asset);
    } catch (error) { reject(error); }
  }, "image/png"));
}

export async function generateCharacterReference({ projectId, characterName, prompt, characterBible = {}, referenceAssetIds = [], imageMode = "character-reference", width = 448, height = 448 }) {
  if (!projectId) throw new Error("Select a saved NYX project before creating a character.");
  const suppliedCanon = characterBible && typeof characterBible === "object" && !Array.isArray(characterBible) ? characterBible : {};
  const canonManifest = Object.keys(suppliedCanon).length
    ? suppliedCanon
    : { description: String(prompt || "").slice(0, 5000), visualDescription: String(prompt || "").slice(0, 5000) };
  const { data, error } = await supabase.functions.invoke("nyx-core", {
    body: { action: "character_generate_image", projectId, characterName, prompt, characterBible: canonManifest, referenceAssetIds, imageMode, width, height }
  });
  if (error) {
    let detail = error.message || "NYX could not generate the character reference.";
    const response = error.context;
    if (response && typeof response.clone === "function") {
      try {
        const raw = await response.clone().text();
        if (raw) {
          try { const parsed = JSON.parse(raw); detail = parsed?.error || parsed?.message || detail; }
          catch { detail = raw.slice(0, 400); }
        }
      } catch {}
    }
    detail = String(detail).replace(/Bearer\s+\S+/gi, "Bearer [redacted]").slice(0, 500);
    if (imageMode !== "creative" && /HTTP\s+401|HTTP\s+403|authentication|unauthori[sz]ed|not configured/i.test(detail)) {
      return localCharacterReference({ projectId, characterName, prompt, characterBible: canonManifest });
    }
    throw new Error(detail);
  }
  if (!data?.success || !data?.asset?.id) {
    const detail = String(data?.error || data?.message || "NYX did not confirm that the character image was saved.")
      .replace(/Bearer\\s+\\S+/gi, "Bearer [redacted]").slice(0, 500);
    if (imageMode !== "creative" && /HTTP\\s+401|HTTP\\s+403|authentication|unauthori[sz]ed|not configured/i.test(detail)) {
      return localCharacterReference({ projectId, characterName, prompt, characterBible: canonManifest });
    }
    throw new Error(detail);
  }
  const isCharacterReference = imageMode !== "creative";
  const verifiedAsset = await verifySavedImageAsset(data.asset, { requireIdentity: isCharacterReference });
  if (isCharacterReference && (
    verifiedAsset.metadata?.identityReference !== true ||
    verifiedAsset.metadata?.qualityStatus !== "verified" ||
    verifiedAsset.metadata?.handoffReady !== true ||
    verifiedAsset.metadata?.imageDecoded !== true
  )) {
    throw new Error("Character Studio saved an image but could not verify its identity reference and canon metadata. It will not be handed to Animation.");
  }
  return verifiedAsset;
}
