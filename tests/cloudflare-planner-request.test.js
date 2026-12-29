import test from "node:test";
import assert from "node:assert/strict";
import { buildCloudflareChatCompletionRequest } from "../supabase/functions/_shared/nyx-cloudflare-chat-request.js";

test("Cloudflare request targets the account chat-completions endpoint and authenticates with the API token", () => {
  const request = buildCloudflareChatCompletionRequest({
    accountId: "acct/123",
    apiToken: "test-token",
    model: "@cf/google/gemma-4-26b-a4b-it",
    messages: [{ role: "user", content: "Create a game" }]
  });
  assert.equal(request.url, "https://api.cloudflare.com/client/v4/accounts/acct%2F123/ai/v1/chat/completions");
  assert.equal(request.init.method, "POST");
  assert.equal(request.init.headers.Authorization, "Bearer test-token");
  assert.equal(request.init.headers["Content-Type"], "application/json");
  const body = JSON.parse(request.init.body);
  assert.equal(body.model, "@cf/google/gemma-4-26b-a4b-it");
  assert.equal(body.options.rejectIfBusy, true);
  assert.equal(body.stream, false);
  assert.equal(body.tool_choice, "none");
});

test("Cloudflare request bounds output tokens and requests JSON mode only when asked", () => {
  const normal = buildCloudflareChatCompletionRequest({
    accountId: "account",
    apiToken: "token",
    model: "model",
    messages: [{ role: "user", content: "hi" }],
    maxTokens: 9000
  });
  const normalBody = JSON.parse(normal.init.body);
  assert.equal(normalBody.max_tokens, 4096);
  assert.equal("response_format" in normalBody, false);

  const structured = buildCloudflareChatCompletionRequest({
    accountId: "account",
    apiToken: "token",
    model: "model",
    messages: [{ role: "user", content: "hi" }],
    maxTokens: 20,
    jsonMode: true
  });
  const structuredBody = JSON.parse(structured.init.body);
  assert.equal(structuredBody.max_tokens, 150);
  assert.deepEqual(structuredBody.response_format, { type: "json_object" });
});

test("Cloudflare request rejects missing credentials, model, or messages before network access", () => {
  const base = { accountId: "account", apiToken: "token", model: "model", messages: [{ role: "user", content: "hi" }] };
  assert.throws(() => buildCloudflareChatCompletionRequest({ ...base, apiToken: "" }), /credentials are not configured/);
  assert.throws(() => buildCloudflareChatCompletionRequest({ ...base, model: "" }), /model is not configured/);
  assert.throws(() => buildCloudflareChatCompletionRequest({ ...base, messages: [] }), /at least one message/);
});
