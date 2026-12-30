/**
 * AI Gateway contract — Provider-agnostic LLM orchestration layer (Module 7).
 *
 * Open-weight (Groq) and proprietary (optional Gemini) models are always
 * explicitly distinguished. Numeric assessment scores and test execution results
 * remain strictly deterministic backend responsibilities.
 */

export type AIProviderId = 'groq' | 'gemini';
export type AIModelType = 'open-weight' | 'proprietary';

export type AITaskType =
  | 'coding_question_gen'
  | 'mcq_question_gen'
  | 'code_analysis'
  | 'complexity_analysis'
  | 'candidate_feedback'
  | 'recruiter_report';

export type AIGatewayErrorCode =
  | 'AI_PROVIDER_NOT_CONFIGURED'
  | 'AI_MODEL_NOT_CONFIGURED'
  | 'AI_RATE_LIMITED'
  | 'AI_TIMEOUT'
  | 'AI_INVALID_OUTPUT'
  | 'AI_PROVIDER_ERROR';

export class AIGatewayError extends Error {
  public readonly code: AIGatewayErrorCode;
  public readonly statusCode: number;
  public readonly provider?: AIProviderId;
  public readonly modelId?: string;
  public readonly retryAfterSeconds?: number;

  constructor(params: {
    code: AIGatewayErrorCode;
    message: string;
    statusCode: number;
    provider?: AIProviderId;
    modelId?: string;
    retryAfterSeconds?: number;
    cause?: unknown;
  }) {
    super(params.message, params.cause ? { cause: params.cause } : undefined);
    this.name = 'AIGatewayError';
    this.code = params.code;
    this.statusCode = params.statusCode;
    this.provider = params.provider;
    this.modelId = params.modelId;
    this.retryAfterSeconds = params.retryAfterSeconds;
  }
}

export interface AIModelMetadata {
  provider: AIProviderId;
  modelId: string;
  license: string;
  weightType: AIModelType;
  freeTierVerifiedAt: string | null;
}

export interface AIModelCatalogEntry {
  provider: AIProviderId;
  modelId: string;
  displayName: string;
  weightType: AIModelType;
  license: string;
  contextWindow: string;
  freeTierStatus: 'active' | 'limited-or-enterprise' | 'optional-proprietary';
  rateLimitNotes: string;
  structuredOutputSupport: boolean;
  notes: string;
}

export interface StructuredJsonRequest {
  taskType: AITaskType;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  systemInstruction: string;
  prompt: string;
  modelIdOverride?: string;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export interface StructuredJsonResponse {
  provider: AIProviderId;
  modelId: string;
  modelType: AIModelType;
  modelLicense: string;
  rawText: string;
  usage: {
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
  };
  latencyMs: number;
}

export interface AIProviderAdapter {
  readonly id: AIProviderId;
  readonly role: 'primary' | 'optional';
  readonly weightType: AIModelType;
  isConfigured(): boolean;
  resolveModelId(override?: string): string | null;
  getModelMetadata(override?: string): AIModelMetadata | null;
  generateStructuredJson(request: StructuredJsonRequest): Promise<StructuredJsonResponse>;
}

/**
 * Explicit separation of responsibilities between deterministic backend logic and LLMs.
 */
export const ALLOWED_LLM_TASKS = [
  'Draft MCQ and coding problem prompts for human review',
  'Explain candidate code logic and trade-offs',
  'Estimate asymptotic time and space complexity (labeled as estimates)',
  'Analyze code readability, maintainability, naming, error handling, and edge cases',
  'Generate evidence-grounded candidate feedback without personality judgments',
  'Summarize deterministic performance evidence for recruiters',
] as const;

export const DETERMINISTIC_BACKEND_ONLY_TASKS = [
  'MCQ answer correctness grading',
  'Coding test-case execution results (pass/fail)',
  'Objective numeric assessment scores',
  'Measured execution runtime',
  'Measured memory usage (when runtime telemetry is available)',
] as const;
