// AI settings shared by the AI layer and the developer panel.
export const CLOUD_MODEL = "gemini-3.1-flash-lite"; // cloud model for drafts (fallback) and approved cloud writing

/**
 * Price assumption for the developer panel's estimate (USD per 1M tokens, Gemini Developer API, paid tier, standard,
 * text/image input). Checked on 2026-11-23. The free tier costs nothing; the estimate shows what the same work would
 * cost on the paid tier.
 */
export const PRICE = {
  model: CLOUD_MODEL,
  inputPerM: 0.25,
  outputPerM: 1.5,
  checked: "2026-11-23",
  source: "https://ai.google.dev/gemini-api/docs/pricing",
};

/** Token estimate assumptions (used only when a response does not report its own token counts). */
export const ESTIMATE = {
  charsPerToken: 4,      // English text averages about 4 characters per token
  tokensPerImage: 1032,  // pictures are scaled to ≤ 1024 px before reading: at most 4 tiles of 768 px, 258 tokens each
  source: "https://ai.google.dev/gemini-api/docs/tokens",
};
