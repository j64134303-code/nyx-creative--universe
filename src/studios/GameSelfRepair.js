const MAX_REPAIR_ATTEMPTS = 2;

export function diagnoseGameArtifact(html, errors = []) {
  const source = String(html || "");
  const issues = [];
  if (errors.includes("game_entrypoint_or_controls_missing")) {
    const hasCanvas = /<canvas\\b/i.test(source);
    const hasLoop = /requestAnimationFrame\\s*\\(/.test(source);
    const hasNarrative = /id=["']choices["']/i.test(source) && /D\\.scenes/.test(source);
    const hasInput = /(keydown|pointerdown|touchstart)/i.test(source);
    issues.push({
      code: "game_entrypoint_or_controls_missing",
      severity: "blocking",
      message: !hasCanvas && !hasNarrative
        ? "No playable game entry point was found."
        : !hasLoop && !hasNarrative
          ? "The game has no detectable gameplay loop."
          : !hasInput
            ? "The game has no detectable player input controls."
            : "The playable game structure is incomplete.",
      safeRepairAvailable: false
    });
  }
  if (errors.includes("game_mobile_viewport_missing")) issues.push({
    code: "game_mobile_viewport_missing", severity: "repairable",
    message: "The HTML game is missing a mobile viewport declaration.",
    safeRepairAvailable: true
  });
  if (errors.includes("game_canvas_touch_support_missing")) issues.push({
    code: "game_canvas_touch_support_missing", severity: "repairable",
    message: "The game canvas does not prevent browser gestures from stealing touch input.",
    safeRepairAvailable: true
  });
  for (const code of errors) {
    if (!issues.some(issue => issue.code === code)) issues.push({
      code, severity: "blocking",
      message: "No safe automatic repair is registered for this validation failure.",
      safeRepairAvailable: false
    });
  }
  return issues;
}

function applySafeRepairs(html, diagnostics) {
  let source = String(html || "");
  const repairs = [];
  if (diagnostics.some(issue => issue.code === "game_mobile_viewport_missing") &&
      !/<meta\\b[^>]*name=["']viewport["']/i.test(source) && /<head\\b[^>]*>/i.test(source)) {
    source = source.replace(/<head\\b[^>]*>/i, match => match + '<meta name="viewport" content="width=device-width,initial-scale=1">');
    repairs.push("inserted_mobile_viewport");
  }
  if (diagnostics.some(issue => issue.code === "game_canvas_touch_support_missing") &&
      /<canvas\\b/i.test(source) && !/touch-action\\s*:\\s*none/i.test(source)) {
    source = source.replace(/<canvas\\b([^>]*)>/i, (tag, attributes) => {
      if (/\\bstyle\\s*=\\s*["']/i.test(attributes)) {
        return tag.replace(/\\bstyle\\s*=\\s*(["'])(.*?)\\1/i, (_match, quote, style) =>
          'style=' + quote + style + (style.trim().endsWith(";") || !style.trim() ? "" : ";") + "touch-action:none;" + quote);
      }
      return '<canvas' + attributes + ' style="touch-action:none;">';
    });
    repairs.push("enabled_canvas_touch_input");
  }
  return { html: source, repairs };
}

export async function validateAndRepairGame({ html, validate, maxAttempts = MAX_REPAIR_ATTEMPTS } = {}) {
  if (typeof validate !== "function") throw new TypeError("A game validation function is required.");
  let current = String(html || "");
  let validation = await validate(current);
  const report = { status: validation.valid ? "passed_without_repair" : "blocked", attempts: 0, repairs: [], diagnostics: [] };
  if (validation.valid) return { html: current, validation, report };
  for (let attempt = 0; attempt < Math.min(MAX_REPAIR_ATTEMPTS, Math.max(0, Number(maxAttempts) || 0)); attempt++) {
    const diagnostics = diagnoseGameArtifact(current, validation.errors || []);
    report.diagnostics = diagnostics;
    const repaired = applySafeRepairs(current, diagnostics);
    if (!repaired.repairs.length || repaired.html === current) break;
    current = repaired.html;
    report.attempts++;
    report.repairs.push(...repaired.repairs);
    validation = await validate(current);
    if (validation.valid) {
      report.status = "repaired";
      return { html: current, validation, report };
    }
  }
  if (!report.diagnostics.length) report.diagnostics = diagnoseGameArtifact(current, validation.errors || []);
  report.status = "blocked";
  return { html: current, validation, report };
}
