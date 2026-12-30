import crypto from 'crypto';
import { env } from '../../config/env.ts';
import { getRecommendedModelLicense } from './catalog.ts';
import { GeminiProvider } from './geminiProvider.ts';
import { GroqProvider } from './groqProvider.ts';
import {
  AIGatewayError,
  type AIModelType,
  type AIProviderAdapter,
  type AIProviderId,
  type AITaskType,
} from './types.ts';

export interface GatewayCacheEntry<T> {
  payload: T;
  provider: AIProviderId;
  modelId: string;
  modelType: AIModelType;
}

export interface GatewayUsageEvent {
  organizationId: string;
  userId: string | null;
  provider: AIProviderId;
  modelId: string;
  modelType: AIModelType;
  taskType: AITaskType;
  cacheHit: boolean;
  status: 'ok' | 'error' | 'rate_limited' | 'invalid_output';
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  latencyMs: number;
  errorCode: string | null;
}

export interface GatewayHooks<T> {
  readCache?: (cacheKey: string) => Promise<GatewayCacheEntry<T> | null>;
  writeCache?: (params: {
    cacheKey: string;
    organizationId: string;
    taskType: AITaskType;
    provider: AIProviderId;
    modelId: string;
    modelType: AIModelType;
    payload: T;
    ttlSeconds: number;
  }) => Promise<void>;
  logUsage?: (event: GatewayUsageEvent) => Promise<void>;
}

export interface RunStructuredTaskParams<T> {
  organizationId: string;
  userId: string | null;
  taskType: AITaskType;
  providerPreference?: AIProviderId;
  modelIdOverride?: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  systemInstruction: string;
  prompt: string;
  cachePayloadInput: unknown;
  skipCache?: boolean;
  maxOutputTokens?: number;
  validate: (parsedJson: unknown) => { ok: true; data: T } | { ok: false; reasons: string[] };
  hooks?: GatewayHooks<T>;
}

export interface RunStructuredTaskResult<T> {
  data: T;
  provider: AIProviderId;
  modelId: string;
  modelType: AIModelType;
  modelLicense: string;
  cacheHit: boolean;
  latencyMs: number;
  usage: {
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
  };
}

/**
 * Deterministic SHA-256 cache key scoped by organization, task, provider, model, and input.
 */
export function buildCacheKey(params: {
  organizationId: string;
  taskType: AITaskType;
  provider: AIProviderId;
  modelId: string;
  cachePayloadInput: unknown;
}): string {
  const canonical = JSON.stringify({
    v: 1,
    org: params.organizationId,
    task: params.taskType,
    provider: params.provider,
    model: params.modelId,
    input: params.cachePayloadInput,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function parseModelJson(text: string): unknown {
  const trimmed = text.trim();
  const candidates: string[] = [trimmed];

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch?.[1]) {
    candidates.push(fenceMatch[1].trim());
  }

  const braceStart = trimmed.indexOf('{');
  const braceEnd = trimmed.lastIndexOf('}');
  if (braceStart !== -1 && braceEnd > braceStart) {
    candidates.push(trimmed.slice(braceStart, braceEnd + 1));
  }

  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError ?? new Error('Unable to parse JSON payload.');
}

export class AIGateway {
  private readonly providers: Record<AIProviderId, AIProviderAdapter>;
  private readonly primaryProvider: AIProviderId;
  private readonly cacheTtlSeconds: number;

  constructor(options?: {
    groqProvider?: AIProviderAdapter;
    geminiProvider?: AIProviderAdapter;
    primaryProvider?: AIProviderId;
    cacheTtlSeconds?: number;
  }) {
    this.providers = {
      groq: options?.groqProvider ?? new GroqProvider(),
      gemini: options?.geminiProvider ?? new GeminiProvider(),
    };
    this.primaryProvider = options?.primaryProvider ?? env.AI_PRIMARY_PROVIDER;
    this.cacheTtlSeconds = options?.cacheTtlSeconds ?? env.AI_CACHE_TTL_SECONDS;
  }

  public getProvider(id: AIProviderId): AIProviderAdapter {
    return this.providers[id];
  }

  public resolveProvider(preference?: AIProviderId): AIProviderAdapter {
    const selectedId = preference ?? this.primaryProvider;
    return this.providers[selectedId];
  }

  public async runStructuredTask<T>(
    params: RunStructuredTaskParams<T>,
  ): Promise<RunStructuredTaskResult<T>> {
    const provider = this.resolveProvider(params.providerPreference);
    const modelId = provider.resolveModelId(params.modelIdOverride) ?? 'unconfigured';
    const modelType = provider.weightType;

    // 1. Check configuration cleanly BEFORE hitting cache or network
    if (!provider.isConfigured()) {
      throw new AIGatewayError({
        code: 'AI_PROVIDER_NOT_CONFIGURED',
        statusCode: 503,
        provider: provider.id,
        message:
          provider.id === 'groq'
            ? 'Groq API key is not configured. Add GROQ_API_KEY in Settings → Secrets (or explicitly choose the optional Gemini provider if configured). Core platform workflows continue without AI.'
            : 'Optional Gemini provider is not configured. Add GEMINI_API_KEY in Settings → Secrets.',
      });
    }

    if (modelId === 'unconfigured') {
      throw new AIGatewayError({
        code: 'AI_MODEL_NOT_CONFIGURED',
        statusCode: 503,
        provider: provider.id,
        message: `Select a verified ${provider.id} model ID or configure ${provider.id.toUpperCase()}_MODEL_ID before running AI tasks.`,
      });
    }

    const cacheKey = buildCacheKey({
      organizationId: params.organizationId,
      taskType: params.taskType,
      provider: provider.id,
      modelId,
      cachePayloadInput: params.cachePayloadInput,
    });

    // 2. Check cache to conserve free-tier quota
    if (!params.skipCache && params.hooks?.readCache) {
      const cached = await params.hooks.readCache(cacheKey);
      if (cached) {
        const recheck = params.validate(cached.payload);
        if (recheck.ok) {
          if (params.hooks?.logUsage) {
            await params.hooks.logUsage({
              organizationId: params.organizationId,
              userId: params.userId,
              provider: cached.provider,
              modelId: cached.modelId,
              modelType: cached.modelType,
              taskType: params.taskType,
              cacheHit: true,
              status: 'ok',
              promptTokens: 0,
              completionTokens: 0,
              totalTokens: 0,
              latencyMs: 0,
              errorCode: null,
            });
          }
          return {
            data: recheck.data,
            provider: cached.provider,
            modelId: cached.modelId,
            modelType: cached.modelType,
            modelLicense: getRecommendedModelLicense(cached.provider, cached.modelId),
            cacheHit: true,
            latencyMs: 0,
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
          };
        }
      }
    }

    // 3. Call provider adapter (NEVER fabricate fallback responses on error!)
    const start = Date.now();
    try {
      const response = await provider.generateStructuredJson({
        taskType: params.taskType,
        schemaName: params.schemaName,
        jsonSchema: params.jsonSchema,
        systemInstruction: params.systemInstruction,
        prompt: params.prompt,
        modelIdOverride: params.modelIdOverride,
        maxOutputTokens: params.maxOutputTokens,
      });

      let parsedJson: unknown;
      try {
        parsedJson = parseModelJson(response.rawText);
      } catch (parseErr) {
        throw new AIGatewayError({
          code: 'AI_INVALID_OUTPUT',
          statusCode: 502,
          provider: response.provider,
          modelId: response.modelId,
          message: 'AI model returned malformed JSON that failed structured parsing.',
          cause: parseErr,
        });
      }

      const validation = params.validate(parsedJson);
      if (!validation.ok) {
        throw new AIGatewayError({
          code: 'AI_INVALID_OUTPUT',
          statusCode: 502,
          provider: response.provider,
          modelId: response.modelId,
          message: `AI output failed schema validation: ${validation.reasons.slice(0, 3).join('; ')}`,
        });
      }

      if (params.hooks?.writeCache) {
        await params.hooks.writeCache({
          cacheKey,
          organizationId: params.organizationId,
          taskType: params.taskType,
          provider: response.provider,
          modelId: response.modelId,
          modelType: response.modelType,
          payload: validation.data,
          ttlSeconds: this.cacheTtlSeconds,
        });
      }

      if (params.hooks?.logUsage) {
        await params.hooks.logUsage({
          organizationId: params.organizationId,
          userId: params.userId,
          provider: response.provider,
          modelId: response.modelId,
          modelType: response.modelType,
          taskType: params.taskType,
          cacheHit: false,
          status: 'ok',
          promptTokens: response.usage.promptTokens,
          completionTokens: response.usage.completionTokens,
          totalTokens: response.usage.totalTokens,
          latencyMs: response.latencyMs,
          errorCode: null,
        });
      }

      return {
        data: validation.data,
        provider: response.provider,
        modelId: response.modelId,
        modelType: response.modelType,
        modelLicense: response.modelLicense,
        cacheHit: false,
        latencyMs: response.latencyMs,
        usage: response.usage,
      };
    } catch (error) {
      const gwError =
        error instanceof AIGatewayError
          ? error
          : new AIGatewayError({
              code: 'AI_PROVIDER_ERROR',
              statusCode: 502,
              provider: provider.id,
              modelId,
              message: 'AI Gateway execution failed unexpectedly.',
              cause: error,
            });

      if (params.hooks?.logUsage) {
        await params.hooks.logUsage({
          organizationId: params.organizationId,
          userId: params.userId,
          provider: provider.id,
          modelId,
          modelType,
          taskType: params.taskType,
          cacheHit: false,
          status:
            gwError.code === 'AI_RATE_LIMITED'
              ? 'rate_limited'
              : gwError.code === 'AI_INVALID_OUTPUT'
                ? 'invalid_output'
                : 'error',
          promptTokens: null,
          completionTokens: null,
          totalTokens: null,
          latencyMs: Date.now() - start,
          errorCode: gwError.code,
        });
      }

      throw gwError;
    }
  }
}

export const defaultAIGateway = new AIGateway();
