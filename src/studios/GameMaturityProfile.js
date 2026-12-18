/**
 * Creator-controlled maturity metadata for NYX games.
 * This describes and gates mature themes; it is not an age-verification service
 * and does not override laws or the destination storefront's content rules.
 */
export const GAME_MATURITY_CATEGORIES = Object.freeze([
  "romance-and-intimacy",
  "sexual-themes",
  "nudity",
  "violence-and-gore",
  "horror-and-disturbing-scenes",
  "strong-language",
  "drugs-and-alcohol",
  "gambling",
  "discrimination-and-hate",
  "self-harm-themes"
]);

export const GAME_AGE_RATINGS = Object.freeze([
  "unrated", "everyone", "10+", "13+", "16+", "18+"
]);

const clean = (value, max = 120) => String(value ?? "").replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, max);
const slug = value => clean(value).toLowerCase().replace(/[^a-z0-9+]+/g, "-").replace(/^-|-$/g, "");

export function createGameMaturityProfile(input = {}) {
  const requestedRating = slug(input.ageRating || "unrated");
  const ageRating = GAME_AGE_RATINGS.includes(requestedRating) && requestedRating !== "unrated" ? requestedRating : "unrated";
  const categories = [...new Set((Array.isArray(input.contentDescriptors) ? input.contentDescriptors : input.contentDescriptors ? [input.contentDescriptors] : [])
    .map(slug).filter(value => GAME_MATURITY_CATEGORIES.includes(value)))];
  const explicitMatureFlag = input.matureContent === true || input.adultGame === true;
  const requires18Plus = input.adultGame === true || categories.some(value => ["nudity", "sexual-themes"].includes(value));
  const resolvedAgeRating = requires18Plus ? "18+" : (ageRating !== "unrated" ? (["everyone", "10+", "13+"].includes(ageRating) && (explicitMatureFlag || categories.length) ? "16+" : ageRating) : (categories.length || explicitMatureFlag ? "16+" : "unrated"));
  const sceneMature = Array.isArray(input.scenes) && input.scenes.some(scene => scene?.mature === true || ["16+", "18+"].includes(slug(scene?.ageRating)) || (Array.isArray(scene?.contentDescriptors) && scene.contentDescriptors.length > 0));
  const mature = explicitMatureFlag || categories.length > 0 || ["16+", "18+"].includes(resolvedAgeRating) || sceneMature;
  const scenes = (Array.isArray(input.scenes) ? input.scenes : []).slice(0, 500).map((scene, index) => {
    const descriptors = [...new Set((Array.isArray(scene?.contentDescriptors) ? scene.contentDescriptors : scene?.contentDescriptors ? [scene.contentDescriptors] : [])
      .map(slug).filter(value => GAME_MATURITY_CATEGORIES.includes(value)))];
    return {
      id: clean(scene?.id || "scene-" + (index + 1), 100),
      ageRating: GAME_AGE_RATINGS.includes(slug(scene?.ageRating)) ? slug(scene.ageRating) : null,
      contentDescriptors: descriptors,
      mature: scene?.mature === true || descriptors.length > 0 || ["16+", "18+"].includes(slug(scene?.ageRating))
    };
  });
  return Object.freeze({
    ageRating: resolvedAgeRating,
    mature,
    contentDescriptors: Object.freeze(categories),
    ageGateRequired: mature || ageRating === "18+",
    sceneLevelRatings: true,
    scenes: Object.freeze(scenes.map(scene => Object.freeze(scene))),
    distributionReviewRequired: mature,
    safeguards: Object.freeze([
      "Do not depict or sexualize minors or age-ambiguous characters.",
      "Use clear consent boundaries for intimate content.",
      "Apply the law and the destination platform's current content rules.",
      "An age gate is a content-access control, not proof of a player's age."
    ])
  });
}

export function validateGameMaturityProfile(profile = {}) {
  const normalized = createGameMaturityProfile(profile);
  const errors = [];
  if (normalized.mature && !normalized.ageGateRequired) errors.push("Mature games require an age gate.");
  if (!Array.isArray(profile.contentDescriptors ?? [])) errors.push("Content descriptors must be an array.");
  if (Array.isArray(profile.scenes) && profile.scenes.length > 500) errors.push("A maximum of 500 scene-rating records is supported in one profile.");
  return { valid: errors.length === 0, errors, profile: normalized };
}
