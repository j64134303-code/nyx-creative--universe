import test from "node:test";
import assert from "node:assert/strict";
import { buildMp4ExportProfiles, findSupportedMp4ExportProfile } from "../src/studios/FilmExportCompatibility.js";

test("MP4 export profiles preserve aspect ratio and reduce resolution and frame rate progressively", () => {
  const profiles = buildMp4ExportProfiles({ width: 1080, height: 1920, frameRate: 60, bitrate: 8_000_000 });
  assert.deepEqual(profiles[0], { width: 1080, height: 1920, frameRate: 60, bitrate: 8_000_000 });
  assert.equal(profiles[3].width, 720);
  assert.equal(profiles[3].height, 1280);
  for (const profile of profiles) {
    assert.equal(profile.width % 2, 0);
    assert.equal(profile.height % 2, 0);
    assert.ok(Math.abs(profile.width / profile.height - 1080 / 1920) < 0.002);
  }
  assert.ok(profiles.some(profile => profile.width === 540 && profile.height === 960 && profile.frameRate === 24));
});

test("MP4 export selects the first H.264 profile supported by the browser", async () => {
  const profiles = buildMp4ExportProfiles({ width: 1080, height: 1920, frameRate: 60 });
  const attempts = [];
  const selected = await findSupportedMp4ExportProfile({
    profiles,
    canEncodeVideo: async (codec, config) => {
      attempts.push({ codec, width: config.width, height: config.height, fps: config.frameRate });
      return config.width <= 720 && config.frameRate <= 30;
    },
    createQuality: bitrate => ({ bitrate })
  });
  assert.equal(selected.width, 720);
  assert.equal(selected.height, 1280);
  assert.equal(selected.frameRate, 30);
  assert.ok(attempts.length > 1);
  assert.ok(attempts.every(attempt => attempt.codec === "avc"));
});

test("MP4 export returns no profile when the browser has no supported H.264 configuration", async () => {
  const profiles = buildMp4ExportProfiles({ width: 1080, height: 1920, frameRate: 30 });
  const selected = await findSupportedMp4ExportProfile({
    profiles,
    canEncodeVideo: async () => false,
    createQuality: bitrate => ({ bitrate })
  });
  assert.equal(selected, null);
});

test("an encoder rejection for one profile does not prevent trying smaller profiles", async () => {
  const profiles = buildMp4ExportProfiles({ width: 1920, height: 1080, frameRate: 30 });
  let calls = 0;
  const selected = await findSupportedMp4ExportProfile({
    profiles,
    canEncodeVideo: async () => {
      calls += 1;
      if (calls === 1) throw new Error("unsupported profile");
      return true;
    },
    createQuality: bitrate => ({ bitrate })
  });
  assert.equal(calls, 2);
  assert.equal(selected.width, profiles[1].width);
});


test("MP4 export falls back from AVC to VP9 and then VP8 when the phone lacks H.264", async () => {
  const profiles = buildMp4ExportProfiles({ width: 720, height: 1280, frameRate: 30 });
  const attempts = [];
  const selected = await findSupportedMp4ExportProfile({
    profiles,
    codecs: ["avc", "vp9", "vp8"],
    canEncodeVideo: async (codec, config) => {
      attempts.push(codec);
      return codec === "vp9" && config.width <= 720;
    },
    createQuality: bitrate => ({ bitrate })
  });
  assert.equal(selected.codec, "vp9");
  assert.ok(attempts.includes("avc"));
  assert.ok(attempts.includes("vp9"));
  assert.ok(!attempts.includes("vp8"));
});

test("MP4 export tries the next codec when every profile of the preferred codec is rejected", async () => {
  const profiles = buildMp4ExportProfiles({ width: 360, height: 640, frameRate: 24 });
  const selected = await findSupportedMp4ExportProfile({
    profiles,
    codecs: ["avc", "vp9", "vp8"],
    canEncodeVideo: async codec => codec === "vp8",
    createQuality: bitrate => ({ bitrate })
  });
  assert.equal(selected.codec, "vp8");
});
