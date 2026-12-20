import type { StudioAdapter, StudioExecutionContext, StudioOperationResult, StudioCapability } from "./contracts.ts";
import { getStudioCapabilities } from "./studio-catalog.ts";
import { saveVerifiedAsset } from "./deliverables.ts";

type SongwritingModel = {
  generateStudioArtifact(input: {
    studioId: string;
    studioName: string;
    capability: string;
    goal: string;
    outputKind: string;
    action: string;
    constraints: unknown;
    projectInputs?: unknown;
  }): Promise<{ title: string; fileName: string; mimeType: string; content: string; qualityNotes: string[] }>;
};

function failure(ctx: StudioExecutionContext, code: string, message: string): StudioOperationResult {
  const now = new Date().toISOString();
  return {
    operationId: ctx.operation.id, studioId: "music", status: "failed",
    summary: message, assets: [],
    quality: { passed: false, checks: [{ name: code, passed: false, detail: message }] },
    error: { code, message, retryable: false }, startedAt: now, finishedAt: now
  };
}

function inspectSongLyrics(content: string): Array<{ name: string; passed: boolean; detail: string }> {
  const text = content.trim();
  const headings = [...text.matchAll(/^#{1,4}\s+(.+)$/gm)].map(match => match[1].toLowerCase());
  const hasVerse = /\b(?:verse\s*\d*|verse one|verse two)\b/i.test(text);
  const hasChorus = /\b(?:chorus|hook|refrain)\b/i.test(text);
  const hasHook = /\b(?:hook|chorus|refrain)\b/i.test(text);
  const hasVocalDirection = /\b(?:vocal direction|melody direction|performance direction|delivery)\b/i.test(text);
  const enoughContent = text.length >= 350;
  const noPlaceholder = !/\b(?:insert lyrics here|lyrics go here|[Tt]o be written|coming soon)\b/.test(text);
  return [
    { name: "complete_lyric_content", passed: enoughContent && noPlaceholder, detail: text.length + " characters of original lyric content; placeholder scan " + (noPlaceholder ? "passed" : "failed") + "." },
    { name: "verse_structure", passed: hasVerse, detail: hasVerse ? "At least one verse section is present." : "No clearly labelled verse section was found." },
    { name: "chorus_or_hook", passed: hasChorus && hasHook, detail: hasChorus && hasHook ? "A chorus or hook section is present." : "A clearly labelled chorus or hook is required." },
    { name: "vocal_performance_direction", passed: hasVocalDirection, detail: hasVocalDirection ? "Vocal delivery or melody direction is included." : "Vocal performance direction is missing." },
    { name: "section_headings", passed: headings.length >= 2, detail: headings.length + " Markdown section headings detected." }
  ];
}

export function createMusicSongwritingAdapter(): StudioAdapter {
  const charter = getStudioCapabilities("music").find(item => item.id === "music.songwriting");
  if (!charter) throw new Error("Missing Music songwriting capability charter.");
  const capability: StudioCapability = {
    ...charter,
    availability: "implemented",
    operationKinds: ["write_song"],
    outputKinds: ["document"],
    availabilityEvidence: "NYX's configured reasoning model generates complete original song lyrics and performance direction; the adapter validates structure, saves a Markdown deliverable to private project storage, reads it back and verifies its content hash."
  };
  return {
    studioId: "music", version: "1.0.0", capabilities: [capability],
    validate(operation) {
      const errors: string[] = [];
      if (operation.studioId !== "music" || operation.capabilityId !== capability.id) errors.push("Wrong Music songwriting capability.");
      if (!capability.operationKinds.includes(operation.action)) errors.push("Unsupported Music songwriting action.");
      if (!capability.outputKinds.includes(operation.outputContract.kind)) errors.push("Songwriting must return a document deliverable.");
      return { valid: errors.length === 0, errors };
    },
    async plan() { throw new Error("NYX Brain owns semantic planning."); },
    async execute(ctx) {
      const startedAt = new Date().toISOString();
      try {
        if (!ctx.projectId) return failure(ctx, "PROJECT_REQUIRED", "A project is required before NYX can save song lyrics.");
        const model = ctx.services?.model as SongwritingModel | undefined;
        if (!model?.generateStudioArtifact) return failure(ctx, "MUSIC_SONGWRITER_UNAVAILABLE", "NYX's songwriting model is unavailable.");
        const brief = [ctx.intent.goal, "Write the complete original song, not a synopsis or outline. Include a memorable central hook, fully written verses, a chorus, and a bridge or outro where musically appropriate. Preserve the requested language, genre, subject, point of view and emotional arc. Add a concise vocal melody/performance direction with suggested phrasing, energy and delivery. Label every song section clearly. Do not imitate a named living artist or reproduce existing lyrics."].join("\n\n");
        const artifact = await model.generateStudioArtifact({
          studioId: "music", studioName: "Music", capability: "Complete original songwriting",
          goal: brief, outputKind: "document", action: "write_song",
          constraints: { ...ctx.operation.inputs, creatorConstraints: ctx.intent.constraints },
          projectInputs: { projectId: ctx.projectId, runId: ctx.runId }
        });
        if (!artifact.title?.trim() || !artifact.content?.trim()) return failure(ctx, "MUSIC_LYRICS_INCOMPLETE", "NYX did not return complete song lyrics.");
        const checks = inspectSongLyrics(artifact.content);
        if (checks.some(check => !check.passed)) {
          return { ...failure(ctx, "MUSIC_LYRICS_QUALITY_FAILED", "The generated lyrics did not pass NYX's completeness checks; no song file was saved."), quality: { passed: false, checks } };
        }
        const bytes = new TextEncoder().encode(artifact.content);
        const fileName = (artifact.fileName || "nyx-original-song.md").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 100);
        const saved = await saveVerifiedAsset(ctx.services?.client, {
          userId: ctx.userId, projectId: ctx.projectId, runId: ctx.runId,
          operationId: ctx.operation.id, studioId: "music", kind: "document",
          title: artifact.title, fileName: fileName.endsWith(".md") ? fileName : "nyx-original-song.md",
          mimeType: "text/markdown", bytes,
          metadata: { generator: "nyx-music-songwriting", action: "write_song", qualityNotes: artifact.qualityNotes || [], characterCount: artifact.content.length },
          provenance: { sourceOperationId: ctx.operation.id, studioId: "music", sourceType: "generated", checks: ["original_lyrics", "song_section_validation"] },
          verificationChecks: checks
        });
        const quality = [...checks,
          { name: "storage_readback", passed: true, detail: "The saved Markdown file was reopened and its content hash verified." },
          { name: "download_reference", passed: true, detail: "A private signed download reference was created." }
        ];
        return {
          operationId: ctx.operation.id, studioId: "music", status: "completed",
          summary: "NYX wrote and saved the complete original song lyrics and vocal performance direction.",
          assets: [saved.asset],
          deliveries: [{ assetId: saved.asset.id, previewUrl: saved.previewUrl, downloadUrl: saved.downloadUrl, expiresAt: saved.expiresAt, import: saved.import }],
          structuredData: { title: artifact.title, characterCount: artifact.content.length, qualityNotes: artifact.qualityNotes || [], download_reference: saved.downloadUrl, verification_report: { passed: true, checks: quality } },
          quality: { passed: true, checks: quality }, startedAt, finishedAt: new Date().toISOString()
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Music songwriting failed.";
        return { ...failure(ctx, "MUSIC_SONGWRITING_FAILED", message), error: { code: "MUSIC_SONGWRITING_FAILED", message, retryable: /network|timeout|429|503/i.test(message) } };
      }
    },
    async verify(result) {
      const valid = result.assets.length === 1 && result.assets[0].verification.passed && Boolean(result.deliveries?.[0]?.downloadUrl);
      return { ...result, quality: { passed: result.quality.passed && valid, checks: [...result.quality.checks, { name: "songwriting_delivery_gate", passed: valid, detail: valid ? "Verified lyrics document and private download reference exist." : "A verified lyrics document and download reference are required." }] } };
    },
    classifyFailure(error) {
      const message = error instanceof Error ? error.message : String(error);
      return { code: "MUSIC_SONGWRITING_FAILED", retryable: /network|timeout|429|503/i.test(message) };
    }
  };
}
