import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { createGameHtml } from "../src/studios/GameStudioEngine.js";

let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* Installed by the dedicated Game Studio browser workflow. */ }

test("Play Station launches saved games, syncs progress and resumes each game independently", { skip: !chromium && "Playwright runs in the dedicated Game Studio browser workflow" }, async () => {
  const vite = await createServer({
    configFile: false,
    root: process.cwd(),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, strictPort: false }
  });
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const html = createGameHtml({
    title: "NYX Play Station Save Test",
    mode: "platformer",
    instructions: "Move, jump, collect coins and reach the finish."
  });
  const waitForCloudSave = async assetId => {
    const started = Date.now();
    while (!assets.get(assetId)?.metadata?.gameProgress) {
      if (Date.now() - started > 5000) throw new Error("Timed out waiting for the mocked Project Files progress update for " + assetId);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  };
  const waitForCloudReset = async assetId => {
    const started = Date.now();
    while (assets.get(assetId)?.metadata?.gameProgress !== null) {
      if (Date.now() - started > 5000) throw new Error("Timed out waiting for the mocked Project Files progress reset for " + assetId);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  };

  const assets = new Map([
    ["game-1", {
      id: "game-1", project_id: "project-1", user_id: "user-1",
      studio_id: "games", asset_type: "document",
      storage_bucket: "nyx-project-assets", storage_path: "user-1/project-1/game-1.html",
      file_name: "Coin-Quest-One.html", mime_type: "text/html", size_bytes: html.length,
      created_at: "2026-12-21T10:00:00.000Z",
      metadata: { deliverableType: "playable-html5-game", engine: "NYX Canvas 2D", prototypeOnly: false }
    }],
    ["game-2", {
      id: "game-2", project_id: "project-1", user_id: "user-1",
      studio_id: "games", asset_type: "document",
      storage_bucket: "nyx-project-assets", storage_path: "user-1/project-1/game-2.html",
      file_name: "Coin-Quest-Two.html", mime_type: "text/html", size_bytes: html.length,
      created_at: "2026-12-20T10:00:00.000Z",
      metadata: { deliverableType: "playable-html5-game", engine: "NYX Canvas 2D", prototypeOnly: false }
    }]
  ]);

  try {
    await vite.listen();
    const address = vite.httpServer.address();
    const baseUrl = "http://127.0.0.1:" + address.port;
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.addInitScript(() => {
      if (window !== window.top) return;
      localStorage.setItem("sb-wjlhqrzaihtsuhuyqcau-auth-token", JSON.stringify({
        access_token: "nyx-test-access-token",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: 4102444800,
        refresh_token: "nyx-test-refresh-token",
        user: { id: "user-1", aud: "authenticated", role: "authenticated", email: "nyx-playstation-test@example.test" }
      }));
    });

    await page.route("https://wjlhqrzaihtsuhuyqcau.supabase.co/**", async route => {
      const request = route.request();
      const url = new URL(request.url());
      const method = request.method();
      if (url.pathname === "/auth/v1/user") {
        return route.fulfill({ json: { id: "user-1", aud: "authenticated", role: "authenticated", email: "nyx-playstation-test@example.test" } });
      }
      if (url.pathname === "/rest/v1/nyx_projects") {
        return route.fulfill({ json: { id: "project-1", user_id: "user-1" } });
      }
      if (url.pathname === "/rest/v1/nyx_project_assets") {
        const idFilter = url.searchParams.get("id") || "";
        const assetId = idFilter.replace(/^eq\./, "");
        if (method === "GET") {
          if (assetId) return route.fulfill({ json: assets.get(assetId) || null });
          return route.fulfill({ json: [...assets.values()] });
        }
        if (method === "PATCH") {
          const asset = assets.get(assetId);
          if (!asset) return route.fulfill({ status: 404, json: { message: "Asset not found" } });
          const patch = JSON.parse(request.postData() || "{}");
          asset.metadata = { ...(asset.metadata || {}), ...(patch.metadata || {}) };
          return route.fulfill({ json: asset });
        }
      }
      if (url.pathname.startsWith("/storage/v1/object/sign/")) {
        if (method === "POST") {
          return route.fulfill({ json: { signedURL: url.pathname.startsWith("/storage/v1") ? url.pathname.slice("/storage/v1".length) : url.pathname + "?token=nyx-playstation-test" } });
        }
        if (method === "GET") {
          return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html });
        }
      }
      return route.fulfill({ json: [] });
    });

    await page.goto(baseUrl + "/tests/fixtures/playstation-browser.html");
    const firstCard = page.locator(".nyx-play-card").filter({ hasText: "Coin-Quest-One" });
    const secondCard = page.locator(".nyx-play-card").filter({ hasText: "Coin-Quest-Two" });
    await firstCard.waitFor({ state: "visible" });
    await firstCard.getByRole("button", { name: /Open game/ }).click();

    const wrapper = page.frameLocator("#nyx-play-frame");
    await wrapper.getByRole("button", { name: "PLAY" }).click();
    const frame = wrapper.frameLocator("iframe#game");
    await frame.locator("#coinCount").waitFor({ state: "visible" });
    await frame.locator("#game").click({ position: { x: 20, y: 20 } });
    await page.keyboard.down("d");
    await page.waitForTimeout(120);
    await page.keyboard.up("d");
    await page.waitForFunction(() => {
      const frameElement = document.querySelector("#nyx-play-frame");
      return frameElement && document.querySelector("#nyx-game-player");
    });
    await page.waitForTimeout(200);
    assert.equal(await frame.locator("#coinCount").textContent(), "Coins: 1 / 7");

    await page.waitForFunction(() => document.querySelector(".nyx-play-error")?.textContent?.includes("Progress backed up on this device"), undefined, { timeout: 5000 });
    await wrapper.locator("#menu").click();
    await wrapper.getByRole("button", { name: /EXIT TO NYX/i }).click();
    await waitForCloudSave("game-1");
    assert.equal(assets.get("game-1").metadata.gameProgress.score, 1);
    assert.equal(assets.get("game-2").metadata.gameProgress, undefined);

    await secondCard.getByRole("button", { name: /Open game/ }).click();
    const secondWrapper = page.frameLocator("#nyx-play-frame");
    await secondWrapper.getByRole("button", { name: "PLAY" }).click();
    const secondFrame = secondWrapper.frameLocator("iframe#game");
    await secondFrame.locator("#coinCount").waitFor({ state: "visible" });
    assert.equal(await secondFrame.locator("#coinCount").textContent(), "Coins: 0 / 7");
    await waitForCloudReset("game-2");
    await secondWrapper.locator("#menu").click();
    await secondWrapper.getByRole("button", { name: /EXIT TO NYX/i }).click();

    await firstCard.getByRole("button", { name: /Open game/ }).click();
    const resumedWrapper = page.frameLocator("#nyx-play-frame");
    await resumedWrapper.getByRole("button", { name: "Continue" }).click();
    const resumedFrame = resumedWrapper.frameLocator("iframe#game");
    await resumedFrame.locator("#coinCount").waitFor({ state: "visible" });
    await page.waitForFunction(() => document.querySelector(".nyx-play-error")?.textContent?.includes("Saved progress found"), undefined, { timeout: 5000 });
    await page.waitForFunction(() => {
      const frameElement = document.querySelector("#nyx-play-frame");
      return Boolean(frameElement);
    });
    await page.waitForTimeout(200);
    assert.equal(await resumedFrame.locator("#coinCount").textContent(), "Coins: 1 / 7");
    assert.equal(assets.get("game-1").metadata.gameProgress.score, 1);
    assert.equal(assets.get("game-2").metadata.gameProgress, undefined);
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser.close();
    await vite.close();
  }
});
