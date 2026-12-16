export interface MediaFrameEvidence {
  timestampSeconds: number;
  imageDataUrl: string;
}

export interface MediaContentAssessment {
  verified: boolean;
  match: "match" | "mismatch" | "uncertain";
  observedContent: string;
  matchedRequirements: string[];
  missingRequirements: string[];
  caveats: string[];
  model: string;
}

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_MODEL = "qwen/qwen3.8-27b";
const MAX_FRAME_BYTES = 450 * 1024;
const MAX_FRAMES = 3;

function parseJson(value: string): Record<string, unknown> {
  const cleaned = value.trim().replace(/^\uFEFF/, "").replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "");
  try {
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw Object.assign(new Error("The visual verification model returned an invalid assessment."), { code: "MEDIA_VISION_INVALID_RESPONSE" });
  }
}

function validateFrames(frames: MediaFrameEvidence[]): void {
  if (!Array.isArray(frames) || frames.length < 2 || frames.length > MAX_FRAMES) {
    throw Object.assign(new Error("NYX needs two or three sampled frames to verify the media subject."), { code: "MEDIA_VISION_FRAME_COUNT" });
  }
  for (const frame of frames) {
    if (!Number.isFinite(frame.timestampSeconds) || frame.timestampSeconds < 0 ||
      typeof frame.imageDataUrl !== "string" ||
      !/^data:image\/(jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(frame.imageDataUrl)) {
      throw Object.assign(new Error("A sampled frame is not a valid JPEG image."), { code: "MEDIA_VISION_FRAME_INVALID" });
    }
    const encoded = frame.imageDataUrl.slice(frame.imageDataUrl.indexOf(",") + 1);
    if (Math.floor(encoded.length * 0.75) > MAX_FRAME_BYTES) {
      throw Object.assign(new Error("A sampled frame is too large for visual verification."), { code: "MEDIA_VISION_FRAME_TOO_LARGE" });
    }
  }
}

export async function assessMediaContent(input: {
  expectedContent: string;
  frames: MediaFrameEvidence[];
  mediaKind?: "video" | "image";
}): Promise<MediaContentAssessment> {
  const expectedContent = String(input.expectedContent || "").trim().slice(0, 1600);
  if (!expectedContent) throw Object.assign(new Error("NYX needs the creator's original request to verify what the media shows."), { code: "MEDIA_VISION_EXPECTATION_MISSING" });
  validateFrames(input.frames);
  const key = Deno.env.get("GROQ_API_KEY") || "";
  if (!key) throw Object.assign(new Error("Visual subject verification is unavailable because GROQ_API_KEY is not configured."), { code: "MEDIA_VISION_PROVIDER_UNAVAILABLE" });
  const model = Deno.env.get("GROQ_VISION_MODEL") || DEFAULT_MODEL;
  const frames = input.frames.slice(0, MAX_FRAMES);
  const content: Array<Record<string, unknown>> = [{
    type: "text",
    text: [
      "You are NYX's independent visual evidence inspector.",
      "Inspect the supplied sampled frames themselves. Do not trust filenames, catalogue titles, descriptions, or the request as evidence.",
      "Creator's requested subject and constraints: " + expectedContent,
      "Frames are sampled from " + (input.mediaKind || "video") + " at these timestamps (seconds): " + frames.map(frame => frame.timestampSeconds).join(", ") + ".",
      "Decide whether the visible evidence actually supports the requested subject. A location or identity must not be inferred from generic scenery alone.",
      "Use match only when the main requested subject is clearly visible in the supplied frames; use mismatch when clearly different; otherwise uncertain.",
      "Return JSON only: {match:'match'|'mismatch'|'uncertain',observedContent:string,matchedRequirements:string[],missingRequirements:string[],caveats:string[]}."
    ].join("\n")
  }];
  for (const frame of frames) content.push({ type: "image_url", image_url: { url: frame.imageDataUrl } });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(GROQ_URL, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content }],
        temperature: 0,
        max_completion_tokens: 900,
        response_format: { type: "json_object" }
      })
    });
    const raw = await response.text();
    let payload: any;
    try { payload = JSON.parse(raw); } catch { throw new Error("Groq vision returned malformed JSON (HTTP " + response.status + ")."); }
    if (!response.ok) throw new Error("Groq vision request failed (HTTP " + response.status + "): " + String(payload?.error?.message || "provider error").slice(0, 220));
    const rawAssessment = payload?.choices?.[0]?.message?.content;
    if (typeof rawAssessment !== "string") throw new Error("Groq vision returned no visual assessment.");
    const parsed = parseJson(rawAssessment);
    const match = parsed.match === "match" || parsed.match === "mismatch" ? parsed.match : "uncertain";
    const observedContent = typeof parsed.observedContent === "string" ? parsed.observedContent.slice(0, 1200) : "";
    const matchedRequirements = Array.isArray(parsed.matchedRequirements) ? parsed.matchedRequirements.filter((item): item is string => typeof item === "string").slice(0, 12) : [];
    const missingRequirements = Array.isArray(parsed.missingRequirements) ? parsed.missingRequirements.filter((item): item is string => typeof item === "string").slice(0, 12) : [];
    const caveats = Array.isArray(parsed.caveats) ? parsed.caveats.filter((item): item is string => typeof item === "string").slice(0, 12) : [];
    const verified = match === "match" && Boolean(observedContent.trim()) && matchedRequirements.length > 0;
    return { verified, match, observedContent, matchedRequirements, missingRequirements, caveats, model };
  } catch (error) {
    if (error instanceof Error && "code" in error) throw error;
    throw Object.assign(new Error(error instanceof Error ? error.message : "Visual subject verification failed."), { code: "MEDIA_VISION_FAILED" });
  } finally {
    clearTimeout(timeout);
  }
}
