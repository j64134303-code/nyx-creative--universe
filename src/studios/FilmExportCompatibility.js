export function buildMp4ExportProfiles({ width, height, frameRate, bitrate = 4_000_000 }) {
  const even = value => Math.max(2, Math.round(value / 2) * 2);
  const baseWidth = even(Number(width));
  const baseHeight = even(Number(height));
  const requestedRate = Math.min(60, Math.max(12, Number(frameRate) || 30));
  const baseBitrate = Math.max(500_000, Number(bitrate) || 4_000_000);
  const scales = [1, 2 / 3, 0.5, 1 / 3];
  const rates = [...new Set([requestedRate, Math.min(requestedRate, 30), Math.min(requestedRate, 24)])];
  const profiles = [];
  const seen = new Set();
  for (const scale of scales) {
    const profileWidth = even(baseWidth * scale);
    const profileHeight = even(baseHeight * scale);
    for (const fps of rates) {
      const key = profileWidth + "x" + profileHeight + "@" + fps;
      if (seen.has(key)) continue;
      seen.add(key);
      profiles.push({
        width: profileWidth,
        height: profileHeight,
        frameRate: fps,
        bitrate: Math.max(500_000, Math.round(baseBitrate * scale * Math.min(1, fps / requestedRate)))
      });
    }
  }
  return profiles;
}

export async function findSupportedMp4ExportProfile({ profiles, canEncodeVideo, createQuality, codecs = ["avc"] }) {
  // Prefer universally compatible H.264, then use VP9/VP8 inside the MP4
  // container on browsers whose hardware encoder does not expose AVC.
  for (const codec of codecs) {
    for (const profile of profiles) {
      try {
        const supported = await canEncodeVideo(codec, {
          width: profile.width,
          height: profile.height,
          frameRate: profile.frameRate,
          quality: createQuality(profile.bitrate)
        });
        if (supported) return { ...profile, codec };
      } catch {
        // Continue to a smaller profile or the next supported codec.
      }
    }
  }
  return null;
}
