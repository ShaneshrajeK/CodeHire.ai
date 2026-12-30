import { env, hasNonEmptyEnv } from '../../config/env.ts';
import { getRecommendedModelLicense } from './catalog.ts';
import {
  AIGatewayError,
  type AIModelMetadata,
  type AIProviderAdapter,
  type StructuredJsonRequest,
  type StructuredJsonResponse,
} from './types.ts';

const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';

interface GroqChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  error?: {
    message?: string;
    type?: string;
    code?: string;
  };
}

function parseRetryAfter(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const asNum = Number(headerValue.trim());
  if (Number.isFinite(asNum) && asNum > 0) return Math.ceil(asNum);
  const asDate = Date.parse(headerValue);
  if (Number.isFinite(asDate)) {
    const diff = Math.ceil((asDate - Date.now()) / 1000);
    return diff > 0 ? diff : undefined;
  }
  return undefined;
}

/**
 * Primary open-weight provider adapter using Groq's OpenAI-compatible REST API.
 * Uses native fetch with AbortController timeouts — zero extra LLM framework deps.
 */
export class GroqProvider implements AIProviderAdapter {
  public readonly id = 'groq' as const;
  public readonly role = 'primary' as const;
  public readonly weightType = 'open-weight' as const;

  private readonly apiKey: string | undefined;
  private readonly defaultModelId: string | undefined;
  private readonly defaultModelLicense: string | undefined;
  private readonly defaultTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options?: {
    apiKey?: string;
    modelId?: string;
    modelLicense?: string;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  }) {
    this.apiKey = options?.apiKey ?? env.GROQ_API_KEY;
    this.defaultModelId = options?.modelId ?? env.GROQ_MODEL_ID;
    this.defaultModelLicense = options?.modelLicense ?? env.GROQ_MODEL_LICENSE;
    this.defaultTimeoutMs = options?.timeoutMs ?? env.GROQ_REQUEST_TIMEOUT_MS;
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  public isConfigured(): boolean {
    return hasNonEmptyEnv(this.apiKey);
  }

  public resolveModelId(override?: string): string | null {
    if (override && override.trim().length > 0) return override.trim();
    if (hasNonEmptyEnv(this.defaultModelId)) return this.defaultModelId!.trim();
    return null;
  }

  public getModelMetadata(override?: string): AIModelMetadata | null {
    const modelId = this.resolveModelId(override);
    if (!modelId) return null;
    const license = hasNonEmptyEnv(this.defaultModelLicense)
      ? this.defaultModelLicense!.trim()
      : getRecommendedModelLicense('groq', modelId);
    return {
      provider: 'groq',
      modelId,
      license,
      weightType: 'open-weight',
      freeTierVerifiedAt: null,
    };
  }

  public async generateStructuredJson(
    request: StructuredJsonRequest,
  ): Promise<StructuredJsonResponse> {
    if (!this.isConfigured()) {
      throw new AIGatewayError({
        code: 'AI_PROVIDER_NOT_CONFIGURED',
        statusCode: 503,
        provider: 'groq',
        message:
          'Groq API key is not configured. Add GROQ_API_KEY in Settings → Secrets to enable open-weight model calls. Manual question authoring and deterministic evaluation continue to work.',
      });
    }

    const modelId = this.resolveModelId(request.modelIdOverride);
    if (!modelId) {
      throw new AIGatewayError({
        code: 'AI_MODEL_NOT_CONFIGURED',
        statusCode: 503,
        provider: 'groq',
        message:
          'No Groq model ID is selected or configured. Pick an active open-weight model (or set GROQ_MODEL_ID).',
      });
    }

    const license = hasNonEmptyEnv(this.defaultModelLicense) && !request.modelIdOverride
      ? this.defaultModelLicense!.trim()
      : getRecommendedModelLicense('groq', modelId);

    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const start = Date.now();

    try {
      const response = await this.fetchImpl(GROQ_CHAT_COMPLETIONS_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${this.apiKey!.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: modelId,
          messages: [
            { role: 'system', content: request.systemInstruction },
            { role: 'user', content: request.prompt },
          ],
          temperature: 0.2,
          max_completion_tokens: request.maxOutputTokens ?? 2048,
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: request.schemaName,
              strict: true,
              schema: request.jsonSchema,
            },
          },
        }),
      });

      const latencyMs = Date.now() - start;

      if (response.status === 429) {
        const retryAfterSeconds = parseRetryAfter(response.headers.get('retry-after'));
        throw new AIGatewayError({
          code: 'AI_RATE_LIMITED',
          statusCode: 429,
          provider: 'groq',
          modelId,
          retryAfterSeconds,
          message: retryAfterSeconds
            ? `Groq free-tier rate limit reached. Retry after ${retryAfterSeconds}s.`
            : 'Groq free-tier rate limit reached. Please wait a moment and try again.',
        });
      }

      let data: GroqChatCompletionResponse | null = null;
      try {
        data = (await response.json()) as GroqChatCompletionResponse;
      } catch {
        data = null;
      }

      if (!response.ok) {
        const safeDetail = data?.error?.message
          ? ` (${String(data.error.message).slice(0, 180)})`
          : '';
        throw new AIGatewayError({
          code: 'AI_PROVIDER_ERROR',
          statusCode: 502,
          provider: 'groq',
          modelId,
          message: `Groq API returned HTTP ${response.status}${safeDetail}.`,
        });
      }

      const rawText = data?.choices?.[0]?.message?.content;
      if (typeof rawText !== 'string' || rawText.trim().length === 0) {
        throw new AIGatewayError({
          code: 'AI_INVALID_OUTPUT',
          statusCode: 502,
          provider: 'groq',
          modelId,
          message: 'Groq returned an empty response body.',
        });
      }

      return {
        provider: 'groq',
        modelId,
        modelType: 'open-weight',
        modelLicense: license,
        rawText,
        usage: {
          promptTokens:
            typeof data?.usage?.prompt_tokens === 'number' ? data.usage.prompt_tokens : null,
          completionTokens:
            typeof data?.usage?.completion_tokens === 'number'
              ? data.usage.completion_tokens
              : null,
          totalTokens:
            typeof data?.usage?.total_tokens === 'number' ? data.usage.total_tokens : null,
        },
        latencyMs,
      };
    } catch (error) {
      if (error instanceof AIGatewayError) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new AIGatewayError({
          code: 'AI_TIMEOUT',
          statusCode: 504,
          provider: 'groq',
          modelId,
          message: `Groq request timed out after ${timeoutMs}ms.`,
          cause: error,
        });
      }
      throw new AIGatewayError({
        code: 'AI_PROVIDER_ERROR',
        statusCode: 502,
        provider: 'groq',
        modelId,
        message: 'Unable to reach Groq API. Core assessment workflows remain available.',
        cause: error,
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
