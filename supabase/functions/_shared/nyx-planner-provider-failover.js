/**
 * Structured planner provider failover.
 * Kept dependency-injected so Node tests can exercise the real routing
 * sequence without calling paid/external inference providers.
 */
export async function runStructuredPlannerProviderFailover({
  configured,
  callProvider,
  canFallback,
  isRateLimitedOrTruncated,
  primaryOptions,
  recoveryOptions
}) {
  let groqFailure = null;
  if (configured.groq) {
    try {
      return await callProvider("groq", primaryOptions);
    } catch (error) {
      groqFailure = error;
      if (canFallback(error) && !isRateLimitedOrTruncated(error)) {
        try {
          return await callProvider("groq", recoveryOptions);
        } catch (retryError) {
          groqFailure = retryError;
        }
      }
    }
  }

  let openRouterFailure = null;
  if (configured.openrouter && (!groqFailure || canFallback(groqFailure))) {
    try {
      return await callProvider("openrouter", recoveryOptions);
    } catch (error) {
      openRouterFailure = error;
    }
  }

  if (configured.cloudflare) {
    try {
      return await callProvider("cloudflare", recoveryOptions);
    } catch {
      throw new Error(
        "NYX could not obtain a complete structured work order from Groq, OpenRouter, or Cloudflare Workers AI. No studio operations were started."
      );
    }
  }

  if (openRouterFailure instanceof Error) throw openRouterFailure;
  if (groqFailure instanceof Error) throw groqFailure;
  throw new Error(
    "No AI provider is configured. Add GROQ_API_KEY, OPENROUTER_API_KEY, or Cloudflare Workers AI credentials."
  );
}
