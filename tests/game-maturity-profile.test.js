import test from "node:test";
import assert from "node:assert/strict";
import { createGameMaturityProfile, validateGameMaturityProfile } from "../src/studios/GameMaturityProfile.js";
import { createGameProjectSpec, buildGamePublishingPlan } from "../src/studios/GameCreationArchitecture.js";

test("mature game concepts are accepted and receive creator-controlled age-gate metadata", () => {
  const profile = createGameMaturityProfile({ adultGame: true, ageRating: "18+", contentDescriptors: ["nudity", "sexual-themes", "violence-and-gore"] });
  assert.equal(profile.mature, true);
  assert.equal(profile.ageGateRequired, true);
  assert.deepEqual(profile.contentDescriptors, ["nudity", "sexual-themes", "violence-and-gore"]);
  assert.equal(validateGameMaturityProfile(profile).valid, true);
});

test("maturity can be assigned per scene without rating every scene as adult", () => {
  const profile = createGameMaturityProfile({ scenes: [
    { id: "opening", contentDescriptors: [] },
    { id: "intimate-scene", ageRating: "18+", contentDescriptors: ["romance-and-intimacy"] }
  ] });
  assert.equal(profile.mature, true);
  assert.equal(profile.scenes[0].mature, false);
  assert.equal(profile.scenes[1].mature, true);
});

test("unknown ratings and descriptors are safely normalized instead of blocking the game idea", () => {
  const profile = createGameMaturityProfile({ ageRating: "not-a-rating", contentDescriptors: ["unknown-category"] });
  assert.equal(profile.ageRating, "unrated");
  assert.deepEqual(profile.contentDescriptors, []);
  assert.equal(profile.mature, false);
});

test("game project specification preserves adult content metadata and publishing disclosure", () => {
  const spec = createGameProjectSpec({
    title: "Mature Story",
    brief: "An adult-rated narrative game with mature scenes.",
    adultGame: true,
    ageRating: "18+",
    contentDescriptors: ["sexual-themes", "strong-language"],
    scenes: [{ id: "scene-7", ageRating: "18+", contentDescriptors: ["romance-and-intimacy"] }]
  });
  assert.equal(spec.maturity.ageRating, "18+");
  assert.equal(spec.maturity.ageGateRequired, true);
  assert.equal(spec.maturity.scenes[0].id, "scene-7");
  const publishing = buildGamePublishingPlan(spec);
  assert.match(publishing, /age rating/i);
  assert.match(publishing, /mature content/i);
});

test("adult games and sexual content cannot be mislabeled as general-audience",()=>{
 const adult=createGameMaturityProfile({adultGame:true,ageRating:"everyone"});
 const sexual=createGameMaturityProfile({ageRating:"13+",contentDescriptors:["sexual-themes"]});
 assert.equal(adult.ageRating,"18+");
 assert.equal(sexual.ageRating,"18+");
 assert.equal(adult.ageGateRequired,true);
 assert.equal(sexual.ageGateRequired,true);
});
