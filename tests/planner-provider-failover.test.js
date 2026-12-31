import test from "node:test";
import assert from "node:assert/strict";
import { runStructuredPlannerProviderFailover } from "../supabase/functions/_shared/nyx-planner-provider-failover.js";

const options = { jsonMode: true };
const recovery = { jsonMode: false };
const canFallback = error => error?.retryable !== false;
const isRateLimitedOrTruncated = error => [429, 422].includes(error?.status);

test("structured planner falls through Groq to OpenRouter, then Cloudflare, in order", async () => {
  const attempts = [];
  const result = await runStructuredPlannerProviderFailover({
    configured: { groq: true, openrouter: true, cloudflare: true },
    primaryOptions: options,
    recoveryOptions: recovery,
    canFallback,
    isRateLimitedOrTruncated,
    callProvider: async (provider, opts) => {
      attempts.push([provider, opts]);
      if (provider === "groq") throw Object.assign(new Error("rate limited"), { status: 429 });
      if (provider === "openrouter") throw new Error("provider unavailable");
      return { provider, content: '{"response":"valid"}' };
    }
  });
  assert.deepEqual(attempts, [
    ["groq", options],
    ["openrouter", recovery],
    ["cloudflare", recovery]
  ]);
  assert.equal(result.provider, "cloudflare");
});

test("structured planner retries a recoverable Groq failure without JSON mode before switching providers", async () => {
  const attempts = [];
  const result = await runStructuredPlannerProviderFailover({
    configured: { groq: true, openrouter: true, cloudflare: true },
    primaryOptions: options,
    recoveryOptions: recovery,
    canFallback,
    isRateLimitedOrTruncated,
    callProvider: async (provider, opts) => {
      attempts.push([provider, opts]);
      if (attempts.length === 1) throw new Error("unsupported response_format");
      return { provider, content: '{"response":"valid"}' };
    }
  });
  assert.deepEqual(attempts, [["groq", options], ["groq", recovery]]);
  assert.equal(result.provider, "groq");
});

test("structured planner does not retry Groq after a 429 and skips unavailable providers", async () => {
  const attempts = [];
  await assert.rejects(
    runStructuredPlannerProviderFailover({
      configured: { groq: true, openrouter: false, cloudflare: false },
      primaryOptions: options,
      recoveryOptions: recovery,
      canFallback,
      isRateLimitedOrTruncated,
      callProvider: async (provider, opts) => {
        attempts.push([provider, opts]);
        throw Object.assign(new Error("quota exhausted"), { status: 429 });
      }
    }),
    /quota exhausted/
  );
  assert.deepEqual(attempts, [["groq", options]]);
});

test("all configured structured providers failing returns a safe no-dispatch error", async () => {
  const attempts = [];
  await assert.rejects(
    runStructuredPlannerProviderFailover({
      configured: { groq: true, openrouter: true, cloudflare: true },
      primaryOptions: options,
      recoveryOptions: recovery,
      canFallback,
      isRateLimitedOrTruncated,
      callProvider: async provider => {
        attempts.push(provider);
        throw new Error(provider + " unavailable");
      }
    }),
    /No studio operations were started/
  );
  assert.deepEqual(attempts, ["groq", "groq", "openrouter", "cloudflare"]);
});

test("no configured provider fails closed without attempting a request", async () => {
  let calls = 0;
  await assert.rejects(
    runStructuredPlannerProviderFailover({
      configured: { groq: false, openrouter: false, cloudflare: false },
      primaryOptions: options,
      recoveryOptions: recovery,
      canFallback,
      isRateLimitedOrTruncated,
      callProvider: async () => { calls += 1; }
    }),
    /No AI provider is configured/
  );
  assert.equal(calls, 0);
});
