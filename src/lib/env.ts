const PLACEHOLDER_API_KEY = "your_google_ai_studio_key_here";

export const DEFAULT_GEMINI_MODELS = [
  "gemini-4-hydrogen",
  "gemini-4-neon",
  "gemini-2.5-flash",
] as const;

export class GeminiConfigError extends Error {
  readonly code = "MISSING_GEMINI_API_KEY";

  constructor(message: string) {
    super(message);
    this.name = "GeminiConfigError";
  }
}

export interface ServerGeminiConfig {
  apiKey: string;
  modelChain: string[];
}

/**
 * Validates and returns server-only Gemini configuration.
 * Throws `GeminiConfigError` if invoked in the browser or if `GEMINI_API_KEY` is missing/placeholder.
 */
export function getServerGeminiConfig(): ServerGeminiConfig {
  if (typeof window !== "undefined") {
    throw new GeminiConfigError(
      "GEMINI_API_KEY must only be accessed on the server."
    );
  }

  const rawKey = process.env.GEMINI_API_KEY?.trim();
  if (!rawKey || rawKey === PLACEHOLDER_API_KEY) {
    throw new GeminiConfigError(
      "GEMINI_API_KEY is not configured. Copy .env.example to .env.local and set your Google AI Studio key."
    );
  }

  const envModel = process.env.GEMINI_MODEL?.trim();
  const modelChain = envModel
    ? Array.from(new Set([envModel, ...DEFAULT_GEMINI_MODELS]))
    : [...DEFAULT_GEMINI_MODELS];

  return { apiKey: rawKey, modelChain };
}
