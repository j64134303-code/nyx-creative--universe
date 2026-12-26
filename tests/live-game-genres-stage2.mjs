import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const appUrl = process.env.NYX_E2E_APP_URL || "https://nyx-creative--universe.pages.dev";
const supabaseUrl = process.env.NYX_E2E_SUPABASE_URL || "https://wjlhqrzaihtsuhuyqcau.supabase.co";
const supabasePublishableKey = process.env.NYX_E2E_SUPABASE_PUBLISHABLE_KEY || "sb_publishable__cbyLAN0G1m0JbC_uGg5tw_zabom7HQ";

const genres = [
  {
    id: "racing",
    title: "Riftline Rally",
    brief: "Create Riftline Rally as a complete playable 2D racing game for Android and desktop browsers. Set it on a dangerous coastal mountain circuit with hairpin turns, rival drivers, lap checkpoints and a finish line. The player must steer a rally car, accelerate, brake before corners, manage grip, use a limited nitro boost and beat the rival time. Show speed, lap, position and vehicle condition; include responsive touch and keyboard controls, restart and persistent race progress.",
    world: /coastal mountain|mountain circuit|coastal circuit/i,
    objective: /finish the race|complete.*lap|beat.*time|race.*finish/i,
    mechanics: [/accelerat/i, /brak/i, /boost|nitro/i, /checkpoint|lap/i]
  },
  {
    id: "rpg",
    title: "Emberfall: The Lost Crown",
    brief: "Create Emberfall: The Lost Crown as a complete playable fantasy RPG for Android and desktop browsers. Set it in a ruined kingdom with an ancient forest, a village hub, hostile creatures and a sealed royal vault. The player is a young guardian searching for the lost crown, accepting a village quest, speaking with characters, choosing dialogue, fighting enemies, collecting equipment and earning experience to level up. Include health, inventory, character attributes, quest progress, meaningful choices, touch and keyboard controls, restart and persistent character progress.",
    world: /ruined kingdom|ancient forest|village/i,
    objective: /lost crown|sealed royal vault|quest/i,
    mechanics: [/experience|level/i, /inventory|equipment/i, /quest/i, /dialogue|choice/i]
  },
  {
    id: "rhythm",
    title: "Neon Pulse: Rooftop Sessions",
    brief: "Create Neon Pulse: Rooftop Sessions as a complete playable rhythm game for Android and desktop browsers. Set it on a vibrant rooftop music stage at night with animated performers and a live crowd. Notes must travel toward clear timing lanes in sync with an original beat; the player taps or holds the matching inputs inside timing windows, builds combos, earns accuracy grades and a score multiplier, and completes a song chart. Include a song progress indicator, hit feedback, sound that matches the beat, touch and keyboard inputs, restart and saved high scores.",
    world: /rooftop|music stage|live crowd/i,
    objective: /complete.*song|song chart|finish.*track/i,
    mechanics: [/timing|beat/i, /combo/i, /accuracy|grade/i, /multiplier|score/i]
  },
  {
    id: "city-simulation",
    title: "Harborlight: City Reborn",
    brief: "Create Harborlight: City Reborn as a complete playable city-building simulation for Android and desktop browsers. The world is a coastal town recovering after a storm. Let the player place residential, commercial and industrial zones, build roads, provide water and electricity, manage a limited budget, respond to citizen demand and grow population and happiness. Include a simulation clock, visible city buildings, service coverage, resource and budget feedback, selectable build actions, touch and keyboard support, restart and persistent city progress.",
    world: /coastal town|city|harbor/i,
    objective: /grow.*population|rebuild.*city|restore.*town|city.*happiness/i,
    mechanics: [/zone|residential/i, /road/i, /budget|fund/i, /water|electricity|utility/i]
  },
  {
    id: "platformer",
    title: "Clockwork Canopy",
    brief: "Create Clockwork Canopy as a complete playable side-scrolling platformer for Android and desktop browsers. Set it in a vast mechanical jungle with layered scenery, moving platforms, gaps, animated hazards and a clockwork guardian. The player must run, jump between platforms, collect six glowing gears, avoid moving hazards, activate a checkpoint and reach the ancient canopy gate. Include responsive jump physics, collision and landing, clear gear and checkpoint progress, touch and keyboard controls, restart and saved progress.",
    world: /mechanical jungle|clockwork jungle|canopy/i,
    objective: /collect.*gear|canopy gate|reach.*gate/i,
    mechanics: [/jump/i, /platform/i, /checkpoint/i, /gear/i]
  },
  {
    id: "wilderness-survival",
    title: "Whiteout: Last Shelter",
    brief: "Create Whiteout: Last Shelter as a complete playable wilderness survival game for Android and desktop browsers. Set it in a dangerous frozen mountain wilderness during a blizzard, with pine forest, frozen lake, caves and changing weather. The player must scavenge wood, gather food and clean water, monitor hunger, thirst, body temperature and health, craft a fire and shelter, and survive until a rescue signal can be sent. Include resource inventory, environmental hazards, day and night changes, touch and keyboard controls, restart and saved survival state.",
    world: /frozen mountain|blizzard|pine forest|wilderness/i,
    objective: /survive|rescue signal|shelter/i,
    mechanics: [/hunger/i, /thirst/i, /temperature|cold/i, /craft|shelter|fire/i]
  },
  {
    id: "disaster-rescue",
    title: "Floodline: Rescue Unit",
    brief: "Create Floodline: Rescue Unit as a complete playable disaster-rescue game for Android and desktop browsers. Set it in a flooded riverside town after a dam failure, with rising water, damaged roads, debris and people trapped on rooftops. The player leads a rescue team, assesses hazards, finds survivors, chooses safe routes, carries people to evacuation points and manages limited rescue supplies. Include visible survivor and evacuation states, dynamic hazards, mission priorities, touch and keyboard controls, restart and saved rescue progress.",
    world: /flooded riverside town|flood|rising water/i,
    objective: /rescue.*survivor|evacuat|people.*safe/i,
    mechanics: [/survivor|people.*rescue/i, /evacuat/i, /hazard|water/i, /suppl|route/i]
  },
  {
    id: "thriller",
    title: "Last Signal: No Safe Exit",
    brief: "Create Last Signal: No Safe Exit as a complete playable psychological thriller for Android and desktop browsers. Set it inside an isolated mountain relay station during a violent storm after the player receives a distress call from someone who should be dead. The player must investigate the signal, restore power, make timed decisions, hide when an intruder searches the rooms, and escape before the station locks down. Include a suspenseful threat, branching consequential choices, timed objectives, atmospheric sound and lighting, touch and keyboard controls, restart and saved story progress.",
    world: /mountain relay station|isolated.*station|storm/i,
    objective: /restore power|escape|investigate.*signal/i,
    mechanics: [/hide|hiding/i, /timed|timer/i, /choice|branch/i, /intruder|threat/i]
  },
  {
    id: "detective-mystery",
    title: "The Glass Alibi",
    brief: "Create The Glass Alibi as a complete playable detective mystery for Android and desktop browsers. Set it in a rain-soaked art museum after a priceless glass sculpture disappears during a private exhibition. The player is the lead detective and must inspect the gallery, collect physical evidence, compare witness statements, question three suspects, connect clues on an evidence board and identify the thief and motive. Include distinct locations, an evidence inventory, contradiction clues, suspect dialogue, a deduction phase with a validated conclusion, touch and keyboard controls, restart and saved case progress.",
    world: /art museum|museum|gallery/i,
    objective: /identify.*thief|solve.*case|deduction/i,
    mechanics: [/evidence|clue/i, /suspect|question/i, /statement|contradiction/i, /deduct|evidence board/i]
  },
  {
    id: "stealth",
    title: "Shadow Circuit",
    brief: "Create Shadow Circuit as a complete playable stealth-infiltration game for Android and desktop browsers. Set it inside a high-security research facility at night, with guarded corridors, cameras, cover, locked doors and a server vault. The player must study guard patrol routes, stay outside visibility cones, control noise, crouch and hide behind cover, distract a guard, steal the access key and reach the server vault without triggering an alarm. Include suspicion and alert states, patrol behavior, clear stealth objectives, touch and keyboard controls, restart and saved progress.",
    world: /research facility|high-security facility|guarded corridors/i,
    objective: /server vault|steal.*access key|reach.*vault/i,
    mechanics: [/patrol/i, /visibility|sight/i, /noise|sound/i, /hide|crouch|distract/i]
  },
  {
    id: "puzzle",
    title: "Clockwork Archive",
    brief: "Create Clockwork Archive as a complete playable logic-puzzle adventure for Android and desktop browsers. Set it inside an ancient mechanical library with rotating rooms, numbered gear wheels, pressure plates, symbol locks and a sealed central archive. The player must inspect clues, rotate connected gears in the correct order, activate pressure plates, discover a symbol sequence and solve linked mechanisms to unlock the archive. Include clear puzzle rules, valid and invalid move feedback, hints, undo, multiple puzzle stages, a solution check, touch and keyboard controls, restart and saved puzzle progress.",
    world: /mechanical library|ancient.*library|archive/i,
    objective: /unlock.*archive|solve.*puzzle|sealed central archive/i,
    mechanics: [/gear|rotate/i, /pressure plate/i, /symbol|sequence/i, /hint|undo/i]
  }
];

const waitForAssistant = async (page, previousCount, timeout = 12 * 60 * 1000) => {
  await page.waitForFunction((count) => {
    const nodes = [...document.querySelectorAll(".nyx-chat-message.assistant")];
    const body = document.body?.innerText || "";
    return (nodes.length > count && !document.querySelector(".nyx-chat-typing")) ||
      /NYX CORE request failed:|no connected studio executor|AI planner is temporarily unavailable|original game brief is preserved|no placeholder game was created/i.test(body);
  }, previousCount, { timeout });
  const count = await page.locator(".nyx-chat-message.assistant").count();
  if (count > previousCount) return page.locator(".nyx-chat-message.assistant").last().innerText();
  return (await page.locator("body").innerText()).slice(-2500);
};

const waitForWorkspace = async (page, timeout = 4 * 60 * 1000) => {
  await page.waitForFunction(() => {
    const workspace = document.querySelector(".nyx-game-workspace");
    const frame = workspace?.querySelector("iframe.nyx-game-preview");
    const manual = workspace?.querySelector('[aria-label="Manual playtest confirmation"]');
    const body = document.body?.innerText || "";
    return Boolean(workspace && frame && frame.srcdoc.length > 500 && manual) ||
      /NYX CORE request failed:|no connected studio executor|AI planner is temporarily unavailable|original game brief is preserved|no placeholder game was created/i.test(body);
  }, null, { timeout });
  const body = await page.locator("body").innerText();
  const error = body.match(/NYX CORE request failed:[^\n]*/i)?.[0];
  if (error) throw new Error(error);
  if (/AI planner is temporarily unavailable|original game brief is preserved|no placeholder game was created/i.test(body)) {
    throw new Error("NYX returned an intake-only fallback instead of creating an executable game. " + body.split("\n").filter(line => /planner is temporarily unavailable|brief is preserved|placeholder game was not created/i.test(line)).slice(-3).join(" | "));
  }
  assert.ok(await page.locator(".nyx-game-workspace iframe.nyx-game-preview").count(), "NYX did not mount the Game Production preview.");
};

async function runGenreCase(genre) {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true
  });
  const page = await context.newPage();
  const coreResponses = [];
  const browserErrors = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("console", message => { if (message.type() === "error") browserErrors.push(message.text()); });
  page.on("response", async response => {
    if (!response.url().includes("/functions/v1/nyx-core")) return;
    let body = null;
    try { body = await response.json(); } catch {}
    coreResponses.push({ status: response.status(), body });
  });

  try {
    const supabase = createClient(
      supabaseUrl,
      supabasePublishableKey
    );
    const { data, error } = await supabase.auth.signInAnonymously();
    assert.ok(data?.session?.access_token, "Isolated anonymous sign-in failed: " + (error?.message || "no session"));
    await page.addInitScript(({ key, session }) => {
      localStorage.setItem(key, JSON.stringify(session));
      window.__nyxStage2Messages = [];
      window.addEventListener("message", event => {
        if (["NYX_GAME_PROGRESS", "NYX_GAME_STORAGE_SAVE", "NYX_GAME_STORAGE_LOAD"].includes(event.data?.type)) {
          window.__nyxStage2Messages.push({ type: event.data.type, payload: event.data.payload || null, key: event.data.key || null, value: event.data.value || null });
        }
      });
    }, {
      key: supabase.auth.storageKey,
      session: data.session
    });

    await page.goto(appUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.locator(".nyx-bottom-nav button").filter({ hasText: /^Studios$/i }).waitFor({ state: "visible", timeout: 30000 });
    await page.locator(".nyx-bottom-nav button").filter({ hasText: /^Studios$/i }).click();
    await page.getByRole("heading", { name: "Creative Studios" }).waitFor({ state: "visible", timeout: 30000 });
    await page.locator(".nyx-studio-grid .nyx-studio-card").filter({ hasText: "Game Creation" }).click({ timeout: 30000 });

    const composer = page.locator(".nyx-chat-composer textarea").first();
    await composer.waitFor({ state: "visible", timeout: 30000 });
    await composer.fill(genre.brief);
    const before = await page.locator(".nyx-chat-message.assistant").count();
    await page.locator(".nyx-chat-composer button[type='submit']").click();
    const reply = await waitForAssistant(page, before);
    assert.doesNotMatch(reply, /NYX CORE request failed:|no connected studio executor/i, "NYX Core rejected the creator brief.");
    assert.ok(coreResponses.length > 0, "The creator brief did not reach the real NYX Core Edge Function.");
    assert.ok(coreResponses.every(item => item.status >= 200 && item.status < 300), "NYX Core returned a failed HTTP response.");

    await waitForWorkspace(page);
    assert.equal(await page.locator(".nyx-game-chat-result").isVisible(), true, "The playable result was not returned to the chat.");
    const frameElement = page.locator(".nyx-game-preview");
    const frame = page.frameLocator(".nyx-game-preview");
    await frame.locator("canvas#game").waitFor({ state: "visible", timeout: 45000 });
    const title = await frame.locator("h1").innerText();
    const world = await frame.locator("#world").innerText();
    const objective = await frame.locator("#objective").innerText();
    const gameText = await frame.locator("body").innerText();
    assert.equal(title.trim(), genre.title, "NYX changed the requested game title.");
    assert.match(world + " " + gameText, genre.world, "The generated game did not preserve its genre-specific world.");
    assert.match(objective + " " + gameText, genre.objective, "The generated game did not preserve its primary objective.");
    for (const mechanic of genre.mechanics) {
      assert.match(gameText + " " + world + " " + objective, mechanic, "A required genre mechanic is missing from the playable UI.");
    }
    assert.ok(await frame.locator('[data-key="right"]').isVisible(), "Touch movement controls are missing.");
    assert.ok(await frame.locator("#action").isVisible(), "The interaction/action control is missing.");
    assert.ok(await frame.locator("#restart").isVisible(), "Restart is missing.");

    const source = await frameElement.evaluate(iframe => iframe.srcdoc);
    assert.match(source, /NYX_GAME_PROGRESS/, "The game does not publish runtime progress.");
    assert.match(source, /NYX_GAME_RESTORE_PROGRESS/, "The game does not implement progress restoration.");
    assert.match(source, /NYX_GAME_STORAGE_SAVE|localStorage\.setItem/, "The game does not persist progress.");
    assert.match(source, /requestAnimationFrame|setInterval/, "The game has no running update loop.");

    const initialProgress = await page.evaluate(() => {
      const items = window.__nyxStage2Messages || [];
      return [...items].reverse().find(item => item.type === "NYX_GAME_PROGRESS")?.payload || null;
    });
    assert.ok(initialProgress, "The game did not emit live runtime progress to NYX.");
    const initialX = Number(initialProgress.player?.x);
    const initialY = Number(initialProgress.player?.y);
    assert.ok(Number.isFinite(initialX) && Number.isFinite(initialY), "The runtime did not expose player coordinates.");

    await frame.locator("canvas#game").click({ position: { x: 480, y: 270 } });
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(700);
    await page.keyboard.up("ArrowRight");
    await page.waitForTimeout(2300);

    const movedProgress = await page.evaluate(() => {
      const items = window.__nyxStage2Messages || [];
      return [...items].reverse().find(item => item.type === "NYX_GAME_PROGRESS")?.payload || null;
    });
    assert.ok(movedProgress, "No progress update followed player input.");
    const movedX = Number(movedProgress.player?.x);
    const movedY = Number(movedProgress.player?.y);
    assert.ok(Math.abs(movedX - initialX) > 1 || Math.abs(movedY - initialY) > 1, "Keyboard input did not change the live player state.");

    const saveSnapshot = await page.evaluate(() => {
      const keys = Object.keys(localStorage).filter(key => key.startsWith("nyx.game.save."));
      return keys.map(key => ({ key, value: localStorage.getItem(key) })).filter(item => item.value);
    });
    assert.ok(saveSnapshot.length > 0, "No game progress was saved through the NYX parent storage bridge.");

    const beforeReload = { x: movedX, y: movedY };
    await frameElement.evaluate(iframe => { iframe.srcdoc = iframe.srcdoc; });
    await frame.locator("canvas#game").waitFor({ state: "visible", timeout: 30000 });
    await page.waitForFunction(({ x, y }) => {
      const items = window.__nyxStage2Messages || [];
      const latest = [...items].reverse().find(item => item.type === "NYX_GAME_PROGRESS")?.payload;
      return latest && Number.isFinite(Number(latest.player?.x)) &&
        Math.abs(Number(latest.player.x) - x) < 1.5 &&
        Math.abs(Number(latest.player.y) - y) < 1.5;
    }, beforeReload, { timeout: 15000 });
    assert.deepEqual(browserErrors.filter(error => /uncaught|typeerror|referenceerror/i.test(error)), [], "The live game emitted a JavaScript runtime error.");

    console.log(JSON.stringify({
      genre: genre.id,
      result: "LIVE_CHAT_GAMEPLAY_SAVE_AND_REOPEN_VERIFIED",
      title,
      world,
      objective,
      initialPlayer: { x: initialX, y: initialY },
      movedPlayer: { x: movedX, y: movedY },
      savedKeys: saveSnapshot.map(item => item.key),
      reopenedProgressRestored: true,
      coreStatuses: coreResponses.map(item => item.status),
      browserErrors
    }, null, 2));
  } catch (error) {
    const fs = await import("node:fs/promises");
    await fs.mkdir("/tmp/nyx-stage2-diagnostics", { recursive: true });
    await fs.writeFile("/tmp/nyx-stage2-diagnostics/" + genre.id + ".json", JSON.stringify({
      genre: genre.id,
      error: String(error?.stack || error),
      url: page.url(),
      title: await page.title().catch(() => ""),
      bodyText: await page.locator("body").innerText().catch(() => ""),
      coreResponses,
      browserErrors
    }, null, 2), "utf8");
    throw error;
  } finally {
    await context.close();
    await browser.close();
  }
}

for (const genre of genres) {
  test("Stage 2 live NYX creation and gameplay: " + genre.id, { timeout: 22 * 60 * 1000 }, async () => {
    await runGenreCase(genre);
  });
}
