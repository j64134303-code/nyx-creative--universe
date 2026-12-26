import test from "node:test";
import assert from "node:assert/strict";
import {
  buildGameGenreRuntimeScript,
  createGameGenreSession,
  listGameGenreEngines,
  runGameGenreEngineAcceptance,
  resolveGameGenreEngine
} from "../src/studios/GameGenreEngineRuntime.js";

const GENRE_BY_FAMILY = Object.freeze({
  platformer: "platformer",
  horror: "horror",
  survival: "survival",
  shooter: "shooter",
  racing: "racing",
  sports: "sports",
  puzzle: "puzzle",
  strategy: "strategy",
  tactics: "tactical",
  "tower-defense": "tower-defense",
  stealth: "stealth",
  rhythm: "rhythm",
  management: "management",
  board: "board-game",
  fighting: "fighting",
  investigation: "detective",
  "escape-room": "escape-room",
  rpg: "role-playing",
  narrative: "visual-novel",
  party: "party",
  flight: "flight"
});

const registeredEngines = () => listGameGenreEngines().map(engine => ({
  ...engine,
  genre: GENRE_BY_FAMILY[engine.family]
}));

test("every registered genre adapter passes its deterministic gameplay acceptance path", () => {
  const engines = registeredEngines();
  assert.ok(engines.length > 0, "at least one genre engine must be registered");
  assert.ok(engines.every(engine => engine.genre), "every runtime family must have a canonical genre route");

  const results = engines.map(({ family, genre }) => ({
    family,
    result: runGameGenreEngineAcceptance(genre, `Acceptance scenario for ${family}`, 73)
  }));
  const failures = results.filter(({ result }) => !result.passed);

  assert.deepEqual(
    failures.map(({ family, result }) => ({
      family,
      failedChecks: result.checks.filter(check => !check.passed).map(check => check.id)
    })),
    [],
    "every registered genre adapter must pass its own core-loop acceptance checks"
  );
});

test("genre sessions preserve deterministic state through save and restore", () => {
  for (const { family, genre } of registeredEngines()) {
    const session = createGameGenreSession({
      genre,
      brief: `Save/restore acceptance for ${family}`,
      seed: 91
    });
    session.tick(1 / 30);
    const before = session.snapshot();
    const restored = createGameGenreSession({
      genre,
      brief: before.brief,
      seed: before.seed
    });
    assert.deepEqual(restored.restore(session.serialize()), before, family);
    session.dispose();
    restored.dispose();
  }
});

test("unknown genres fail closed instead of inheriting a generic engine", () => {
  const result = resolveGameGenreEngine("creator-invented-unregistered-genre");
  assert.equal(result.supported, false);
  assert.equal(result.adapterId, null);
});

test("runtime bootstrap is generated and syntactically valid for every registered adapter", () => {
  for (const { family, genre } of registeredEngines()) {
    const source = buildGameGenreRuntimeScript({
      genre,
      brief: `Runtime bootstrap acceptance for ${family}`,
      seed: 17
    });
    assert.equal(typeof source, "string", family);
    assert.ok(source.length > 100, family);
    assert.match(source, /^<script>/, family);
    assert.match(source, /<\\/script>$/, family);
    const executable = source.replace(/^<script>/, "").replace(/<\\/script>$/, "");
    assert.doesNotThrow(() => new Function(executable), family);
  }
});
