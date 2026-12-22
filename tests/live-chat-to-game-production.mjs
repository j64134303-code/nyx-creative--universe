import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const appUrl = process.env.NYX_E2E_APP_URL || "https://nyx-creative--universe.pages.dev";
const brief = [
  "Create a complete, playable 2D top-down puzzle adventure called 'Signal in the Fog'.",
  "It must run in a desktop and Android browser. The player explores a small mysterious island,",
  "collects three signal fragments, solves a simple environmental puzzle, and opens a beacon gate.",
  "Include responsive keyboard and touch controls, clear objectives, a restart option, and saved progress.",
  "Make it a real playable game, not a concept document or a plan. Build the first complete playable version."
].join(" ");

const waitForAssistant = async (page, previousCount, timeout = 240000) => {
  await page.waitForFunction((count) => {
    const nodes = [...document.querySelectorAll(".nyx-chat-message.assistant")];
    return nodes.length > count && !document.querySelector(".nyx-chat-typing");
  }, previousCount, { timeout });
  return page.locator(".nyx-chat-message.assistant").last().innerText();
};

test("real NYX chat intake reaches its own Game Production workspace", async () => {
  test.setTimeout(15 * 60 * 1000);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const coreCalls = [];
  const browserErrors = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("console", message => { if (message.type() === "error") browserErrors.push(message.text()); });
  page.on("response", async response => {
    if (response.url().includes("/functions/v1/nyx-core")) {
      let body = null;
      try { body = await response.json(); } catch {}
      coreCalls.push({ status: response.status(), body });
    }
  });

  try {
    const testSupabase = createClient(
      "https://wjlhqrzaihtsuhuyqcau.supabase.co",
      "sb_publishable__cbyLAN0G1m0JbC_uGg5tw_zabom7HQ"
    );
    const { data: authData, error: authError } = await testSupabase.auth.signInAnonymously();
    assert.equal(Boolean(authData?.session?.access_token), true,
      "Isolated anonymous test sign-in failed. Enable Supabase Anonymous Sign-Ins or provision a dedicated test account. " + (authError?.message || ""));
    const auth = { ok: true, userId: authData.user.id };
    const authStorageKey = "sb-wjlhqrzaihtsuhuyqcau-auth-token";
    await page.addInitScript(({ key, session }) => {
      localStorage.setItem(key, JSON.stringify(session));
    }, { key: authStorageKey, session: authData.session });
    await page.goto(appUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.getByRole("button", { name: /Game Creation/i }).first().click({ timeout: 30000 });
    await page.getByRole("heading", { name: "Creative Studios" }).waitFor({ state: "visible", timeout: 15000 });
    await page.locator(".nyx-studio-grid .nyx-studio-card").filter({ hasText: "Game Creation" }).click({ timeout: 30000 });
    const composer = page.locator(".nyx-chat-composer textarea").first();
    await composer.waitFor({ state: "visible", timeout: 30000 });
    await composer.fill(brief);
    const assistantBefore = await page.locator(".nyx-chat-message.assistant").count();
    await page.locator(".nyx-chat-composer button[type='submit']").click();
    const nyxReply = await waitForAssistant(page, assistantBefore);
    assert.ok(coreCalls.length > 0, "The chat message did not reach the real nyx-core Edge Function.");
    assert.ok(coreCalls.some(call => call.status >= 200 && call.status < 300),
      "NYX CORE did not return a successful response: " + JSON.stringify(coreCalls.map(call => ({ status: call.status, error: call.body?.error }))));
    const payload = coreCalls.map(call => call.body?.data || call.body).find(data => data?.executionPlan);
    assert.ok(payload?.executionPlan, "NYX's actual response did not include an execution plan.");
    assert.ok(/signal in the fog/i.test(JSON.stringify(payload)) || /signal in the fog/i.test(nyxReply),
      "NYX's actual response/plan did not retain the creator's game title.");

    await page.waitForSelector(".nyx-game-workspace", { timeout: 8 * 60 * 1000 });
    const gameWorkspace = await page.locator(".nyx-game-workspace").innerText();
    assert.ok(gameWorkspace.length > 40, "The Game Production workspace mounted without useful content.");
    assert.ok(!browserErrors.some(error => /uncaught|typeerror|referenceerror/i.test(error)),
      "Browser runtime errors occurred: " + browserErrors.join("\n"));

    console.log(JSON.stringify({
      result: "CHAT_INTAKE_AND_GAME_WORKSPACE_REACHED",
      testUserId: auth.userId,
      appUrl,
      nyxReply,
      executionPlan: payload.executionPlan,
      gameWorkspace: gameWorkspace.slice(0, 3000),
      coreResponses: coreCalls.map(call => ({ status: call.status, hasPlan: Boolean((call.body?.data || call.body)?.executionPlan) })),
      browserErrors
    }, null, 2));
  } finally {
    await context.close();
    await browser.close();
  }
});
