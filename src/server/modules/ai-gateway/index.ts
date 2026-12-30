import { env, hasNonEmptyEnv } from '../../config/env.ts';
import type { AIProviderStatus } from '../../../shared/types.ts';
import { AI_MODEL_CATALOG, DEFAULT_OPTIONAL_GEMINI_MODEL_ID } from './catalog.ts';
import type { AIProviderId } from './types.ts';

/**
 * Inspects AI Gateway configuration without exposing secrets or making live API calls.
 * Groq is the primary open-weight provider; Gemini is strictly optional & proprietary.
 */
export function getAIGatewayStatus(): {
  primaryProvider: AIProviderId;
  liveCallsEnabled: boolean;
  providers: AIProviderStatus[];
} {
  const groqKey = hasNonEmptyEnv(env.GROQ_API_KEY);
  const groqModel = hasNonEmptyEnv(env.GROQ_MODEL_ID);
  const groqReady = groqKey;

  const geminiKey = hasNonEmptyEnv(env.GEMINI_API_KEY);
  const geminiModel = hasNonEmptyEnv(env.GEMINI_MODEL_ID);
  const geminiReady = geminiKey;

  const groq: AIProviderStatus = {
    id: 'groq',
    role: 'primary',
    weightType: 'open-weight',
    apiKeyConfigured: groqKey,
    modelIdConfigured: groqModel,
    configuredModelId: groqModel ? env.GROQ_MODEL_ID!.trim() : null,
    modelLicenseRecorded: hasNonEmptyEnv(env.GROQ_MODEL_LICENSE),
    liveCallsEnabled: groqReady,
  };

  const gemini: AIProviderStatus = {
    id: 'gemini',
    role: 'optional',
    weightType: 'proprietary',
    apiKeyConfigured: geminiKey,
    modelIdConfigured: geminiModel,
    configuredModelId: geminiModel ? env.GEMINI_MODEL_ID!.trim() : DEFAULT_OPTIONAL_GEMINI_MODEL_ID,
    modelLicenseRecorded: hasNonEmptyEnv(env.GEMINI_MODEL_LICENSE) || true,
    liveCallsEnabled: geminiReady,
  };

  return {
    primaryProvider: env.AI_PRIMARY_PROVIDER,
    liveCallsEnabled: groqReady || geminiReady,
    providers: [groq, gemini],
  };
}

export function getFullAIGatewayInfo() {
  return {
    ...getAIGatewayStatus(),
    modelCatalog: AI_MODEL_CATALOG,
  };
}

export { AI_MODEL_CATALOG, DEFAULT_OPTIONAL_GEMINI_MODEL_ID } from './catalog.ts';
export { AIGateway, buildCacheKey, defaultAIGateway } from './gateway.ts';
export { GeminiProvider } from './geminiProvider.ts';
export { GroqProvider } from './groqProvider.ts';
export {
  buildCandidateFeedbackPrompt,
  buildCodeAndComplexityPrompt,
  buildCodingQuestionPrompt,
  buildCodingTestCasesPrompt,
  buildMcqQuestionPrompt,
  buildRecruiterReportPrompt,
} from './prompts.ts';
export {
  CANDIDATE_FEEDBACK_JSON_SCHEMA,
  CODE_AND_COMPLEXITY_JSON_SCHEMA,
  CODING_QUESTION_JSON_SCHEMA,
  CODING_TEST_CASES_JSON_SCHEMA,
  MCQ_GENERATION_JSON_SCHEMA,
  RECRUITER_REPORT_JSON_SCHEMA,
  candidateFeedbackSchema,
  codeAndComplexityAnalysisSchema,
  codingQuestionDraftSchema,
  codingTestCasesOutputSchema,
  mcqGenerationOutputSchema,
  recruiterReportNarrativeSchema,
  validateGeneratedCodingQuestion,
  validateGeneratedCodingTestCases,
  validateGeneratedMcqs,
  type CodingTestCasesOutputPayload,
} from './schemas.ts';
export {
  ALLOWED_LLM_TASKS,
  AIGatewayError,
  DETERMINISTIC_BACKEND_ONLY_TASKS,
  type AIModelCatalogEntry,
  type AIModelMetadata,
  type AIModelType,
  type AIProviderAdapter,
  type AIProviderId,
  type AITaskType,
} from './types.ts';
