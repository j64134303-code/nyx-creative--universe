const SUBSTANTIAL_BRIEF_PATTERNS = [
  /\b(open[- ]world|massive world|large[- ]scale|feature[- ]length|full[- ]length|full album|album|series|season|multiple episodes|multi[- ]chapter|complete game|full game|full film|full production|entire book|publishable book|commercial launch|campaign rollout)\b/i,
  /\b(?:at least|more than|over)\s*\d+\s*(?:minutes|hours|chapters|episodes|levels|missions|tracks|scenes)\b/i
];

export function shouldRequireCreatorSampleReview({ operations = [], brief = "", plan = {} } = {}) {
  const stages = Array.isArray(operations) ? operations : [];
  const uniqueStudios = new Set(stages.map(item => String(item?.studioId || "")).filter(Boolean));
  if (stages.length > 1 || uniqueStudios.size > 1) return true;
  const text = String(brief || "");
  if (SUBSTANTIAL_BRIEF_PATTERNS.some(pattern => pattern.test(text))) return true;
  const duration = Number(plan?.targetDuration || plan?.parameters?.targetDuration || 0);
  return duration >= 180;
}

export function createCreatorSampleReview({ runId, operation, artifact, revision = 0 } = {}) {
  if (!runId || !operation?.studioId || !artifact?.id) return null;
  return {
    runId: String(runId),
    studioId: String(operation.studioId),
    operation: String(operation.operation || ""),
    artifactId: String(artifact.id),
    fileName: String(artifact.file_name || artifact.fileName || "First sample"),
    mimeType: String(artifact.mime_type || artifact.mimeType || ""),
    signedUrl: artifact.signedUrl || null,
    revision: Math.max(0, Number(revision) || 0),
    status: "awaiting_creator_review"
  };
}
