export const DEFAULT_PROVIDER_TIMEOUT_MS = 90_000;

export class ProviderConfigurationError extends Error {
  constructor(message = "AI generation is not configured for this deployment. Add a Groq, OpenAI, or Gemini API key, then try again.") {
    super(message);
    this.name = "ProviderConfigurationError";
  }
}

export class ProviderTimeoutError extends Error {
  constructor() {
    super("The AI provider took too long to respond. Please try again.");
    this.name = "ProviderTimeoutError";
  }
}

export function smartFallbackAllowed(environment: Record<string, string | undefined> = process.env) {
  const explicit = environment.BUDDY_ALLOW_SMART_FALLBACK?.trim().toLowerCase();
  if (explicit) return explicit === "true" || explicit === "1" || explicit === "yes";
  return environment.NODE_ENV !== "production";
}

export async function fetchProvider(
  input: RequestInfo | URL,
  init: RequestInit,
  fetcher: typeof fetch = fetch,
  timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetcher(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) throw new ProviderTimeoutError();
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
