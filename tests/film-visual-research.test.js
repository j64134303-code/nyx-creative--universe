import test from "node:test";
import assert from "node:assert/strict";
import { canImportFilmImageReference } from "../src/studios/FilmVisualResearch.js";

test("a relevant direct image can enter a private project draft without reuse clearance", () => {
  assert.equal(canImportFilmImageReference({
    mediaType: "image",
    downloadUrl: "https://upload.wikimedia.org/example.jpg",
    reuseStatus: "reference-only",
    contentMatchStatus: true,
    filmingLocationStatus: "unverified"
  }), true);
});

test("unknown or mismatched location metadata does not block a relevant image import", () => {
  assert.equal(canImportFilmImageReference({
    mediaType: "image",
    downloadUrl: "https://upload.wikimedia.org/example.jpg",
    reuseStatus: "reference-only",
    contentMatchStatus: true,
    locationRequired: true,
    filmingLocationStatus: "unverified"
  }), true);
});

test("images without a direct file or with a known content mismatch stay references", () => {
  assert.equal(canImportFilmImageReference({ mediaType: "image", contentMatchStatus: true }), false);
  assert.equal(canImportFilmImageReference({
    mediaType: "image",
    downloadUrl: "https://upload.wikimedia.org/example.jpg",
    contentMatchStatus: false
  }), false);
  assert.equal(canImportFilmImageReference({
    mediaType: "video",
    downloadUrl: "https://archive.org/example.mp4",
    contentMatchStatus: true
  }), false);
});
