import type { AIModelCatalogEntry, AIProviderId } from './types.ts';

/**
 * Verified model catalog (documented 2026).
 *
 * - Groq serves open-weight models and is CODEHIRE AI's primary provider.
 *   Free-tier limits are org-wide and subject to change — verify in Groq Console.
 * - Gemini is strictly optional and PROPRIETARY (not open-weight).
 * - Runtime never silently falls back to an obsolete hardcoded model ID.
 */
export const AI_MODEL_CATALOG: AIModelCatalogEntry[] = [
  {
    provider: 'groq',
    modelId: 'openai/gpt-oss-120b',
    displayName: 'GPT-OSS 120B (Groq)',
    weightType: 'open-weight',
    license: 'Apache 2.0',
    contextWindow: '131K tokens',
    freeTierStatus: 'active',
    rateLimitNotes: 'Free plan approx. 30 RPM / 1K RPD / 8K TPM / 200K TPD (verify in Console).',
    structuredOutputSupport: true,
    notes: 'High-capability open-weight reasoning model for coding problem generation and code analysis.',
  },
  {
    provider: 'groq',
    modelId: 'openai/gpt-oss-20b',
    displayName: 'GPT-OSS 20B (Groq)',
    weightType: 'open-weight',
    license: 'Apache 2.0',
    contextWindow: '131K tokens',
    freeTierStatus: 'active',
    rateLimitNotes: 'Free plan approx. 30 RPM / 1K RPD / 8K TPM / 200K TPD (verify in Console).',
    structuredOutputSupport: true,
    notes: 'Faster open-weight model suited for MCQ drafting, feedback, and concise summaries.',
  },
  {
    provider: 'groq',
    modelId: 'qwen/qwen3.8-27b',
    displayName: 'Qwen 3.8 27B (Groq)',
    weightType: 'open-weight',
    license: 'Qwen Open License (verify exact version in model card)',
    contextWindow: '131K tokens',
    freeTierStatus: 'active',
    rateLimitNotes: 'Free plan approx. 10–30 RPM depending on account tier (verify in Console).',
    structuredOutputSupport: true,
    notes: 'Open-weight instruction and coding model with strong structured JSON adherence.',
  },
  {
    provider: 'groq',
    modelId: 'llama-3.3-70b-versatile',
    displayName: 'Llama 3.3 70B Versatile (Groq)',
    weightType: 'open-weight',
    license: 'Llama 3.3 Community License',
    contextWindow: '128K tokens',
    freeTierStatus: 'limited-or-enterprise',
    rateLimitNotes: 'Shifted toward developer/enterprise tiers on Groq; confirm availability before selecting.',
    structuredOutputSupport: true,
    notes: 'Retained for reference only; avoid assuming free-tier availability.',
  },
  {
    provider: 'gemini',
    modelId: 'gemini-3.5-flash-lite',
    displayName: 'Gemini 3.5 Flash Lite (Optional — Proprietary)',
    weightType: 'proprietary',
    license: 'Google Gemini API Terms (Proprietary)',
    contextWindow: 'Large context (Google AI Studio managed)',
    freeTierStatus: 'optional-proprietary',
    rateLimitNotes: 'Fast low-latency Interactions API model suited for structured question drafts (~3–6s).',
    structuredOutputSupport: true,
    notes: 'Default optional proprietary Gemini model for fast structured JSON generation. NOT open-weight.',
  },
  {
    provider: 'gemini',
    modelId: 'gemini-helium',
    displayName: 'Gemini Helium (Optional — Proprietary Deep Reasoning)',
    weightType: 'proprietary',
    license: 'Google Gemini API Terms (Proprietary)',
    contextWindow: 'Large context (Google AI Studio managed)',
    freeTierStatus: 'optional-proprietary',
    rateLimitNotes: 'Higher-latency reasoning model via @google/genai Interactions API (store: false).',
    structuredOutputSupport: true,
    notes: 'Optional proprietary deep-reasoning Gemini model (slower latency). NOT open-weight.',
  },
];

export function findCatalogModel(
  provider: AIProviderId,
  modelId: string,
): AIModelCatalogEntry | undefined {
  return AI_MODEL_CATALOG.find((m) => m.provider === provider && m.modelId === modelId);
}

export function getRecommendedModelLicense(provider: AIProviderId, modelId: string): string {
  const entry = findCatalogModel(provider, modelId);
  if (entry) return entry.license;
  return provider === 'gemini'
    ? 'Google Gemini API Terms (Proprietary)'
    : 'Custom Groq Model (verify license in Groq model card)';
}

export const DEFAULT_OPTIONAL_GEMINI_MODEL_ID = 'gemini-3.5-flash-lite';
