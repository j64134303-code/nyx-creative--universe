import { supabase } from "../lib/supabase";

export async function generateCharacterReference({ projectId, characterName, prompt, characterBible = {}, referenceAssetIds = [] }) {
  if (!projectId) throw new Error("Select a saved Film project before creating a character.");
  const { data, error } = await supabase.functions.invoke("nyx-core", {
    body: { action: "character_generate_image", projectId, characterName, prompt, characterBible, referenceAssetIds }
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
    throw new Error(String(detail).replace(/Bearer\s+\S+/gi, "Bearer [redacted]").slice(0, 500));
  }
  if (!data?.success || !data?.asset?.id) throw new Error(data?.error || "NYX did not confirm that the character image was saved.");
  return data.asset;
}
