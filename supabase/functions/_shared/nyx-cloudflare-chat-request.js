export function buildCloudflareChatCompletionRequest({
  accountId,
  apiToken,
  model,
  messages,
  maxTokens = 500,
  jsonMode = false
}) {
  if (!accountId || !apiToken) {
    throw new Error("Cloudflare Workers AI credentials are not configured.");
  }
  if (!model || typeof model !== "string") {
    throw new Error("Cloudflare Workers AI model is not configured.");
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("Cloudflare Workers AI requires at least one message.");
  }

  const boundedTokens = Math.max(150, Math.min(4096, Math.floor(Number(maxTokens) || 500)));
  return {
    url: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiToken}`
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.7,
        max_tokens: boundedTokens,
        stream: false,
        tool_choice: "none",
        options: { rejectIfBusy: true },
        ...(jsonMode ? { response_format: { type: "json_object" } } : {})
      })
    }
  };
}
