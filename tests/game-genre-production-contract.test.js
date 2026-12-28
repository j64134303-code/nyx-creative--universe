import test from "node:test";
import assert from "node:assert/strict";
import { GAME_GENRE_CATALOG, resolveGameGenreSystems } from "../src/studios/GameGenreSystems.js";
import { createGameProjectSpec, assessGameBuildRequirements } from "../src/studios/GameCreationArchitecture.js";
import { GAME_ENGINE_CONTRACT_VERSION, GAME_CREATION_PRODUCTION_REQUIREMENTS, getRequiredGameVerificationChecks } from "../supabase/functions/_shared/nyx-production-contract.js";
import { readFile } from "node:fs/promises";


test("negative genre examples in the creator brief are not inferred as required engines", () => {
  const brief = "Create Subway Escape: Night Shift as a third-person 3D horror survival game. Do not substitute another title, genre, setting, generic adventure, puzzle-only demo, plan, or design document.";
  const systems = resolveGameGenreSystems({ brief });
  assert.deepEqual(systems.genres, ["horror", "survival"]);
  assert.equal(systems.profiles.some(profile => profile.genre === "puzzle"), false);
  const spec = createGameProjectSpec({ title: "Subway Escape: Night Shift", brief, targetPlatforms: ["browser"] });
  assert.deepEqual(spec.genres, ["horror", "survival"]);
  assert.deepEqual(spec.genreSystems.genres, ["horror", "survival"]);
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(assessment.modeSupported, true);
  assert.equal(assessment.genreProductionBlockers.some(blocker => blocker.includes("puzzle")), false);
});

test("negative genre mention does not suppress a separately contrasted positive genre", () => {
  const systems = resolveGameGenreSystems({ brief: "I do not want a puzzle game, but I do want a horror game." });
  assert.deepEqual(systems.genres, ["horror"]);
});


test("explicit structured genre selections remain authoritative over negative prose examples", () => {
  const systems = resolveGameGenreSystems({ genres: ["puzzle"], brief: "Do not substitute a horror-only demo." });
  assert.deepEqual(systems.genres, ["puzzle"]);
});

test("unknown and newly added genres never receive a generic gameplay template", () => {
  const systems = resolveGameGenreSystems({ genres: ["experimental-fictional-sport"] });
  assert.deepEqual(systems.unsupportedGenres, ["experimental-fictional-sport"]);
  assert.equal(systems.templateFallbackAllowed, false);
  assert.equal(systems.productionReady, false);
  assert.deepEqual(systems.profiles[0].loop, []);
  assert.deepEqual(systems.profiles[0].mechanics, []);
  assert.equal(systems.profiles[0].profileStatus, "unsupported");
});

test("every catalog genre is explicitly profiled or marked unsupported, never silently templated", () => {
  for (const genre of GAME_GENRE_CATALOG) {
    const systems = resolveGameGenreSystems({ genres: [genre] });
    assert.equal(systems.profiles.length, 1, genre + " must have one explicit profile record");
    assert.equal(systems.templateFallbackAllowed, false, genre + " must not permit template fallback");
    if (systems.profiles[0].profileStatus === "unsupported") {
      assert.ok(systems.unsupportedGenres.includes(systems.profiles[0].genre));
      assert.deepEqual(systems.profiles[0].loop, []);
    } else {
      assert.equal(systems.profiles[0].profileStatus, "defined");
      assert.ok(systems.profiles[0].loop.length >= 3, genre + " needs its own gameplay loop");
      assert.ok(systems.profiles[0].mechanics.length >= 3, genre + " needs its own mechanics");
      assert.ok(systems.profiles[0].runtimeAdapterId, genre + " must connect to a dedicated engine adapter");
    }
    assert.equal(systems.profiles[0].productionReady, false, "a connected engine foundation alone is not a professional-ready game");
    assert.equal(systems.productionReady, false);
  }
});

test("recognized genres remain blocked from professional completion until dedicated runtimes are verified", () => {
  for (const genre of ["horror", "survival", "racing", "puzzle", "stealth", "role-playing"]) {
    const spec = createGameProjectSpec({ title: "Genre acceptance test", genre, platforms: ["browser"] });
    const assessment = assessGameBuildRequirements(spec);
    assert.equal(assessment.genreProductionReady, false, genre + " must not inherit a professional-ready status");
    assert.equal(assessment.professionalReady, false, genre + " must not pass on a written profile alone");
    assert.equal(assessment.templateFallbackAllowed, false);
    assert.ok(assessment.genreProductionBlockers.length > 0, genre + " must report its missing production runtime");
  }
});

test("Game Creation rejects stale or missing NYX CORE engine contract versions before building", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /GAME_ENGINE_CONTRACT_VERSION/);
  assert.match(workspace, /Number\(p\.gameEngineContractVersion\)!==GAME_ENGINE_CONTRACT_VERSION/);
  assert.match(workspace, /No game or prototype was generated or saved/);
});

test("Game Creation allows connected adapters to build an unsaved candidate but keeps final save behind QA", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  const preflight = workspace.indexOf("assessGameBuildPreflight(projectSpec)");
  const assets = workspace.indexOf("await createSubwayEscapeProceduralAssetPack()");
  const finalAssessment = workspace.indexOf("const finalBuildAssessment=assessGameBuildRequirements(buildSpec)");
  const finishedBuild = workspace.indexOf("const finishedGameHtml=applyGameMaturityGate");
  const save = workspace.indexOf("await saveGameSupportFiles");
  assert.ok(preflight >= 0 && assets > preflight, "connected adapter preflight must run before candidate asset generation");
  assert.ok(finalAssessment > assets && finishedBuild > finalAssessment, "candidate assets must be compiled before live QA");
  assert.doesNotMatch(workspace,/if\(!finalBuildAssessment\.professionalReady\|\|finalBuildAssessment\.templateFallbackAllowed!==false\)/);
  assert.ok(save > finishedBuild, "candidate output must reach the QA-gated save handler only after compilation");
  assert.match(workspace,/templateFallbackAllowed!==false/);
  assert.match(workspace,/browserQaEvidence\?\.passed!==true/);
  assert.match(workspace,/completedFromStartToFinish:true/);
  assert.doesNotMatch(workspace,/prototypeOnly:true/);
});

test("NYX CORE and Game Studio use the same versioned production contract", async () => {
  const spec = createGameProjectSpec({ title: "Subway Escape", genres: ["horror", "survival"], platforms: ["browser"] });
  assert.equal(spec.genreSystems.version, GAME_ENGINE_CONTRACT_VERSION);
  assert.equal(GAME_ENGINE_CONTRACT_VERSION, GAME_CREATION_PRODUCTION_REQUIREMENTS.version);
  assert.equal(spec.genreSystems.templateFallbackAllowed, false);
  assert.equal(spec.genreSystems.productionReady, false);
  assert.equal(GAME_CREATION_PRODUCTION_REQUIREMENTS.templateFallbackAllowed, false);
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core, /GAME_CREATION_PRODUCTION_REQUIREMENTS/);
  assert.match(core, /JSON\.stringify\(GAME_CREATION_PRODUCTION_REQUIREMENTS\)/);
});

test("NYX CORE carries the same no-template and full end-to-end acceptance rules", async () => {
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core, /NO DEFAULT GAME TEMPLATE — HARD RULE/);
  assert.match(core, /CORE\/STUDIO PARITY/);
  assert.match(core, /FINISHED-GAME ACCEPTANCE/);
  assert.match(core, /never substitute a generic starter, template, reskin, placeholder scene or\s+prototype/i);
  assert.match(core, /Android-sized touch controls/);
  assert.match(core, /save\/close\/reopen\/resume/);
});

test("survival briefs require explicit resource, needs, shelter and threat verification", () => {
  const checks = getRequiredGameVerificationChecks("Create a survival game with hunger, thirst, resource gathering, shelter, weather and day cycles.");
  for (const required of ["survivalResourceLoop", "survivalNeedsAndDayCycle", "survivalShelterAndThreat"]) {
    assert.ok(checks.includes(required), required + " must be mandatory for survival gameplay");
  }
  assert.equal(GAME_ENGINE_CONTRACT_VERSION, 7);
  assert.ok(GAME_CREATION_PRODUCTION_REQUIREMENTS.requiredEvidence.includes("survival-resource-gathering-and-consumption-when-requested"));
});
