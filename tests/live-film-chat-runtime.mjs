import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const appUrl = process.env.NYX_E2E_APP_URL || "https://nyx-creative--universe.pages.dev";
const readinessPrompt = "Provider check only. Do not create, execute, or save a project. Do not start any studio operation. Reply READY if the AI planner is available.";

test("Visual Production (Film) chat submits a no-save readiness prompt without runtime errors", { timeout: 3 * 60 * 1000 }, async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  const coreResponses = [];
  page.on("pageerror", error => errors.push({ type: "pageerror", message: error.message, stack: error.stack || "" }));
  page.on("console", message => {
    if (message.type() === "error") errors.push({ type: "console", message: message.text() });
  });
  page.on("response", async response => {
    if (!response.url().includes("/functions/v1/nyx-core")) return;
    let body = null;
    try { body = await response.json(); } catch {}
    coreResponses.push({ status: response.status(), body });
  });

  try {
    const supabase = createClient(
      "https://wjlhqrzaihtsuhuyqcau.supabase.co",
      "sb_publishable__cbyLAN0G1m0JbC_uGg5tw_zabom7HQ"
    );
    const { data, error } = await supabase.auth.signInAnonymously();
    assert.ok(data?.session?.access_token, "Isolated anonymous test sign-in failed: " + (error?.message || "no session"));
    await page.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), {
      key: "sb-wjlhqrzaihtsuhuyqcau-auth-token",
      session: data.session
    });

    await page.goto(appUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.locator(".nyx-bottom-nav button").filter({ hasText: /^Studios$/i }).waitFor({ state: "visible", timeout: 30000 });
    await page.locator(".nyx-bottom-nav button").filter({ hasText: /^Studios$/i }).click();
    await page.getByRole("heading", { name: "Creative Studios" }).waitFor({ state: "visible", timeout: 30000 });
    await page.locator(".nyx-studio-grid .nyx-studio-card").filter({ hasText: "Film & Video" }).click({ timeout: 30000 });

    const composer = page.locator(".nyx-chat-composer textarea").first();
    await composer.waitFor({ state: "visible", timeout: 30000 });
    await composer.fill(readinessPrompt);
    await page.locator(".nyx-chat-composer button[type='submit']").click();

    let response;
    try {
      const liveResponse = await page.waitForResponse(
        candidate => candidate.url().includes("/functions/v1/nyx-core"),
        { timeout: 90000 }
      );
      response = { status: liveResponse.status(), body: await liveResponse.json() };
    } catch (waitError) {
      assert.fail("Film chat did not reach NYX Core. Browser errors: " + JSON.stringify(errors).slice(0, 5000) + " | wait: " + waitError.message);
    }

    assert.equal(errors.length, 0, "Film chat emitted browser errors: " + JSON.stringify(errors).slice(0, 5000));
    assert.ok(response.status >= 200 && response.status < 300,
      "NYX Core failed: HTTP " + response.status + " " + JSON.stringify(response.body).slice(0, 1200));
    assert.ok(response.body && ["groq", "openrouter"].includes(response.body.provider),
      "NYX Core did not confirm a live AI provider: " + JSON.stringify(response.body).slice(0, 1200));
    assert.equal(Array.isArray(response.body.deliverables) ? response.body.deliverables.length : 0, 0,
      "Readiness check unexpectedly produced deliverables.");
    assert.equal(Array.isArray(response.body.executionPlan?.operations) ? response.body.executionPlan.operations.length : 0, 0,
      "Readiness check unexpectedly started studio operations.");

    console.log(JSON.stringify({
      result: "FILM_CHAT_RUNTIME_READY",
      provider: response.body.provider,
      model: response.body.model,
      httpStatus: response.status,
      projectCreated: false,
      studioOperationsStarted: 0,
      browserErrors: errors.length
    }, null, 2));
  } finally {
    await context.close();
    await browser.close();
  }
});
