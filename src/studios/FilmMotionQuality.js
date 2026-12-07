// Frame-to-frame motion quality checks for decoded video samples.
// This is a conservative detector: it reports low motion, but does not label
// deliberate still photography as a video defect.
export function analyzeMotionSequence(frames = [], options = {}) {
  if (!Array.isArray(frames) || frames.length < 2) {
    return { frozen: false, lowMotion: true, averageDifference: 0, changedPixelRatio: 0, comparisons: 0 };
  }
  const threshold = Math.max(0.5, Number(options.pixelThreshold) || 5);
  const freezeDifference = Math.max(0.1, Number(options.freezeDifference) || 1.15);
  const freezeChangedRatio = Math.max(0.001, Number(options.freezeChangedRatio) || 0.008);
  const comparisons = [];
  for (let frameIndex = 1; frameIndex < frames.length; frameIndex += 1) {
    const previous = frames[frameIndex - 1];
    const current = frames[frameIndex];
    if (!previous || !current || previous.length !== current.length || !current.length) continue;
    let difference = 0;
    let changed = 0;
    let sampled = 0;
    // A stride keeps the check inexpensive on lower-memory mobile devices.
    for (let index = 0; index + 2 < current.length; index += 16) {
      const previousLuma = Number(previous[index]) * 0.299 + Number(previous[index + 1]) * 0.587 + Number(previous[index + 2]) * 0.114;
      const currentLuma = Number(current[index]) * 0.299 + Number(current[index + 1]) * 0.587 + Number(current[index + 2]) * 0.114;
      const delta = Math.abs(currentLuma - previousLuma);
      difference += delta;
      if (delta > threshold) changed += 1;
      sampled += 1;
    }
    if (sampled) comparisons.push({ averageDifference: difference / sampled, changedPixelRatio: changed / sampled });
  }
  if (!comparisons.length) {
    return { frozen: false, lowMotion: true, averageDifference: 0, changedPixelRatio: 0, comparisons: 0 };
  }
  const averageDifference = comparisons.reduce((sum, item) => sum + item.averageDifference, 0) / comparisons.length;
  const changedPixelRatio = comparisons.reduce((sum, item) => sum + item.changedPixelRatio, 0) / comparisons.length;
  const frozen = averageDifference <= freezeDifference && changedPixelRatio <= freezeChangedRatio;
  return {
    frozen,
    lowMotion: frozen || averageDifference < 4.5 || changedPixelRatio < 0.025,
    averageDifference: Number(averageDifference.toFixed(3)),
    changedPixelRatio: Number(changedPixelRatio.toFixed(4)),
    comparisons: comparisons.length
  };
}
