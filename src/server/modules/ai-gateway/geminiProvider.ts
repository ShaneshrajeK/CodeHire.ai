import { GoogleGenAI } from '@google/genai';
import { env, hasNonEmptyEnv } from '../../config/env.ts';
import { DEFAULT_OPTIONAL_GEMINI_MODEL_ID, getRecommendedModelLicense } from './catalog.ts';
import {
  AIGatewayError,
  type AIModelMetadata,
  type AIProviderAdapter,
  type StructuredJsonRequest,
  type StructuredJsonResponse,
} from './types.ts';

interface InteractionStepLike {
  type?: string;
  content?: Array<{ type?: string; text?: string }>;
}

interface InteractionsLikeResult {
  output_text?: string;
  steps?: InteractionStepLike[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    total_tokens?: number;
  };
}

function extractInteractionText(interaction: InteractionsLikeResult | null | undefined): string {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim().length > 0) {
    return interaction.output_text;
  }
  if (!Array.isArray(interaction?.steps)) return '';
  let combined = '';
  for (const step of interaction.steps) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const part of step.content) {
        if (part?.type === 'text' && typeof part.text === 'string') {
          combined += part.text;
        }
      }
    }
  }
  return combined;
}

/**
 * Optional PROPRIETARY Gemini adapter using the modern @google/genai Interactions API.
 * Strictly NOT mandatory; Groq open-weight models remain CODEHIRE AI's primary provider.
 */
export class GeminiProvider implements AIProviderAdapter {
  public readonly id = 'gemini' as const;
  public readonly role = 'optional' as const;
  public readonly weightType = 'proprietary' as const;

  private readonly apiKey: string | undefined;
  private readonly defaultModelId: string | undefined;
  private readonly defaultModelLicense: string | undefined;
  private readonly defaultTimeoutMs: number;

  constructor(options?: {
    apiKey?: string;
    modelId?: string;
    modelLicense?: string;
    timeoutMs?: number;
  }) {
    this.apiKey = options?.apiKey ?? env.GEMINI_API_KEY;
    this.defaultModelId = options?.modelId ?? env.GEMINI_MODEL_ID;
    this.defaultModelLicense = options?.modelLicense ?? env.GEMINI_MODEL_LICENSE;
    this.defaultTimeoutMs = options?.timeoutMs ?? env.GEMINI_REQUEST_TIMEOUT_MS;
  }

  public isConfigured(): boolean {
    return hasNonEmptyEnv(this.apiKey);
  }

  public resolveModelId(override?: string): string | null {
    if (override && override.trim().length > 0) return override.trim();
    if (hasNonEmptyEnv(this.defaultModelId)) return this.defaultModelId!.trim();
    return DEFAULT_OPTIONAL_GEMINI_MODEL_ID;
  }

  public getModelMetadata(override?: string): AIModelMetadata | null {
    const modelId = this.resolveModelId(override);
    if (!modelId) return null;
    const license = hasNonEmptyEnv(this.defaultModelLicense)
      ? this.defaultModelLicense!.trim()
      : getRecommendedModelLicense('gemini', modelId);
    return {
      provider: 'gemini',
      modelId,
      license,
      weightType: 'proprietary',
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
        provider: 'gemini',
        message: 'Optional Gemini provider is not configured (GEMINI_API_KEY missing).',
      });
    }

    const modelId = this.resolveModelId(request.modelIdOverride) ?? DEFAULT_OPTIONAL_GEMINI_MODEL_ID;
    const license =
      hasNonEmptyEnv(this.defaultModelLicense) && !request.modelIdOverride
        ? this.defaultModelLicense!.trim()
        : getRecommendedModelLicense('gemini', modelId);

    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const start = Date.now();

    const ai = new GoogleGenAI({
      apiKey: this.apiKey!.trim(),
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const requestPayload: Record<string, unknown> = {
        model: modelId,
        input: request.prompt,
        system_instruction: request.systemInstruction,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: request.jsonSchema,
        },
        store: false,
      };
      if (modelId === 'gemini-helium') {
        requestPayload.generation_config = { thinking_level: 'minimal' };
      }

      const apiPromise = ai.interactions.create(
        requestPayload as unknown as Parameters<typeof ai.interactions.create>[0],
      );

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(
            new AIGatewayError({
              code: 'AI_TIMEOUT',
              statusCode: 504,
              provider: 'gemini',
              modelId,
              message: `Gemini request timed out after ${timeoutMs}ms. Try Gemini 3.5 Flash Lite for faster responses.`,
            }),
          );
        }, timeoutMs);
      });

      const interaction = (await Promise.race([
        apiPromise,
        timeoutPromise,
      ])) as unknown as InteractionsLikeResult;

      const latencyMs = Date.now() - start;
      const rawText = extractInteractionText(interaction);

      if (rawText.trim().length === 0) {
        throw new AIGatewayError({
          code: 'AI_INVALID_OUTPUT',
          statusCode: 502,
          provider: 'gemini',
          modelId,
          message: 'Gemini returned an empty response body.',
        });
      }

      return {
        provider: 'gemini',
        modelId,
        modelType: 'proprietary',
        modelLicense: license,
        rawText,
        usage: {
          promptTokens:
            typeof interaction?.usage?.input_tokens === 'number'
              ? interaction.usage.input_tokens
              : null,
          completionTokens:
            typeof interaction?.usage?.output_tokens === 'number'
              ? interaction.usage.output_tokens
              : null,
          totalTokens:
            typeof interaction?.usage?.total_tokens === 'number'
              ? interaction.usage.total_tokens
              : null,
        },
        latencyMs,
      };
    } catch (error) {
      if (error instanceof AIGatewayError) throw error;
      const status =
        typeof error === 'object' && error !== null && 'status' in error
          ? Number((error as { status?: unknown }).status)
          : undefined;
      const message = error instanceof Error ? error.message : 'Unknown Gemini API error';
      if (status === 429 || /429|rate limit|quota/i.test(message)) {
        throw new AIGatewayError({
          code: 'AI_RATE_LIMITED',
          statusCode: 429,
          provider: 'gemini',
          modelId,
          message: 'Optional Gemini API rate limit or quota reached.',
          cause: error,
        });
      }
      throw new AIGatewayError({
        code: 'AI_PROVIDER_ERROR',
        statusCode: 502,
        provider: 'gemini',
        modelId,
        message: 'Optional Gemini request failed. Core assessment workflows remain available.',
        cause: error,
      });
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }
}
