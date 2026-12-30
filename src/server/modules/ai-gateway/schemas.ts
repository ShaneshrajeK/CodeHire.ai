import { z } from 'zod';
import { WORKSPACE_CODING_LANGUAGES } from '../../../shared/types.ts';

/**
 * Zod validation schemas AND strict JSON Schemas (compatible with Groq json_schema
 * strict mode where additionalProperties: false and every property is required).
 */

export const codingDifficultyEnum = z.enum(['EASY', 'MEDIUM', 'HARD']);

export const sampleTestCaseSchema = z.object({
  input: z.string().max(4000),
  expectedOutput: z.string().max(4000),
  explanation: z.string().trim().max(1000).default(''),
});

export const hiddenTestCaseDraftSchema = z.object({
  input: z.string().max(6000),
  expectedOutput: z.string().max(6000),
  weight: z.coerce.number().int().min(1).max(100).default(1),
  timeoutMs: z.coerce.number().int().min(200).max(15000).default(2000),
});

export const codingTestCasesOutputSchema = z.object({
  sampleTestCases: z.array(sampleTestCaseSchema).min(1).max(4),
  hiddenTestCases: z.array(hiddenTestCaseDraftSchema).min(2).max(8),
});

export type CodingTestCasesOutputPayload = z.infer<typeof codingTestCasesOutputSchema>;

export const CODING_TEST_CASES_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['sampleTestCases', 'hiddenTestCases'],
  properties: {
    sampleTestCases: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['input', 'expectedOutput', 'explanation'],
        properties: {
          input: { type: 'string' },
          expectedOutput: { type: 'string' },
          explanation: { type: 'string' },
        },
      },
    },
    hiddenTestCases: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['input', 'expectedOutput', 'weight', 'timeoutMs'],
        properties: {
          input: { type: 'string' },
          expectedOutput: { type: 'string' },
          weight: { type: 'integer' },
          timeoutMs: { type: 'integer' },
        },
      },
    },
  },
};

export const codingQuestionDraftSchema = z.object({
  title: z.string().trim().min(3).max(160),
  problemStatement: z.string().trim().min(20).max(5000),
  constraints: z.string().trim().min(5).max(2000),
  inputFormat: z.string().trim().min(3).max(1500),
  outputFormat: z.string().trim().min(3).max(1500),
  sampleInput: z.string().min(0).max(1500),
  sampleOutput: z.string().min(0).max(1500),
  sampleExplanation: z.string().trim().min(3).max(1500),
  starterCode: z.string().min(5).max(4000),
  language: z.enum(WORKSPACE_CODING_LANGUAGES),
  difficulty: codingDifficultyEnum,
  topic: z.string().trim().min(2).max(120),
  expectedSolutionApproach: z.string().trim().min(15).max(2500),
  expectedTimeComplexity: z.string().trim().min(2).max(120),
  expectedSpaceComplexity: z.string().trim().min(2).max(120),
  suggestedHiddenTestCategories: z.array(z.string().trim().min(3).max(200)).min(3).max(8),
  sampleTestCases: z.array(sampleTestCaseSchema).max(4).default([]),
  hiddenTestCases: z.array(hiddenTestCaseDraftSchema).max(10).default([]),
  recommendedMarks: z.number().int().min(1).max(100),
});

export type CodingQuestionDraftPayload = z.infer<typeof codingQuestionDraftSchema>;

export const CODING_QUESTION_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: [
    'title',
    'problemStatement',
    'constraints',
    'inputFormat',
    'outputFormat',
    'sampleInput',
    'sampleOutput',
    'sampleExplanation',
    'starterCode',
    'language',
    'difficulty',
    'topic',
    'expectedSolutionApproach',
    'expectedTimeComplexity',
    'expectedSpaceComplexity',
    'suggestedHiddenTestCategories',
    'sampleTestCases',
    'hiddenTestCases',
    'recommendedMarks',
  ],
  properties: {
    title: { type: 'string' },
    problemStatement: { type: 'string' },
    constraints: { type: 'string' },
    inputFormat: { type: 'string' },
    outputFormat: { type: 'string' },
    sampleInput: { type: 'string' },
    sampleOutput: { type: 'string' },
    sampleExplanation: { type: 'string' },
    starterCode: { type: 'string' },
    language: { type: 'string', enum: [...WORKSPACE_CODING_LANGUAGES] },
    difficulty: { type: 'string', enum: ['EASY', 'MEDIUM', 'HARD'] },
    topic: { type: 'string' },
    expectedSolutionApproach: { type: 'string' },
    expectedTimeComplexity: { type: 'string' },
    expectedSpaceComplexity: { type: 'string' },
    suggestedHiddenTestCategories: { type: 'array', items: { type: 'string' } },
    sampleTestCases: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['input', 'expectedOutput', 'explanation'],
        properties: {
          input: { type: 'string' },
          expectedOutput: { type: 'string' },
          explanation: { type: 'string' },
        },
      },
    },
    hiddenTestCases: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['input', 'expectedOutput', 'weight', 'timeoutMs'],
        properties: {
          input: { type: 'string' },
          expectedOutput: { type: 'string' },
          weight: { type: 'integer' },
          timeoutMs: { type: 'integer' },
        },
      },
    },
    recommendedMarks: { type: 'integer' },
  },
};

export const mcqItemDraftSchema = z.object({
  title: z.string().trim().min(3).max(140),
  questionStatement: z.string().trim().min(10).max(2000),
  options: z.array(z.string().trim().min(1).max(500)).length(4),
  correctOptionIndex: z.number().int().min(0).max(3),
  explanation: z.string().trim().min(8).max(1500),
  topic: z.string().trim().min(2).max(120),
  difficulty: codingDifficultyEnum,
  marks: z.number().int().min(1).max(25),
});

export const mcqGenerationOutputSchema = z.object({
  questions: z.array(mcqItemDraftSchema).min(1).max(10),
});

export type McqItemDraftPayload = z.infer<typeof mcqItemDraftSchema>;
export type McqGenerationOutputPayload = z.infer<typeof mcqGenerationOutputSchema>;

export const MCQ_GENERATION_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['questions'],
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'title',
          'questionStatement',
          'options',
          'correctOptionIndex',
          'explanation',
          'topic',
          'difficulty',
          'marks',
        ],
        properties: {
          title: { type: 'string' },
          questionStatement: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correctOptionIndex: { type: 'integer' },
          explanation: { type: 'string' },
          topic: { type: 'string' },
          difficulty: { type: 'string', enum: ['EASY', 'MEDIUM', 'HARD'] },
          marks: { type: 'integer' },
        },
      },
    },
  },
};

export const codeAndComplexityAnalysisSchema = z.object({
  codeAnalysis: z.object({
    summary: z.string().trim().min(10).max(1200),
    readability: z.string().trim().min(5).max(800),
    maintainability: z.string().trim().min(5).max(800),
    modularityAndNaming: z.string().trim().min(5).max(800),
    errorHandling: z.string().trim().min(5).max(800),
    algorithmicApproach: z.string().trim().min(5).max(1000),
    potentialEdgeCases: z.array(z.string().trim().min(3).max(400)).max(8),
    possibleInefficiencies: z.array(z.string().trim().min(3).max(400)).max(8),
    evidenceNote: z.string().trim().min(5).max(600),
  }),
  complexityAnalysis: z.object({
    estimatedTimeComplexity: z.string().trim().min(2).max(120),
    estimatedSpaceComplexity: z.string().trim().min(2).max(120),
    explanation: z.string().trim().min(10).max(1200),
    optimizationSuggestions: z.array(z.string().trim().min(3).max(400)).max(8),
    confidence: z.enum(['LOW', 'MEDIUM', 'HIGH']),
    uncertaintyNotes: z.string().trim().min(5).max(600),
  }),
});

export type CodeAndComplexityAnalysisPayload = z.infer<typeof codeAndComplexityAnalysisSchema>;

export const CODE_AND_COMPLEXITY_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['codeAnalysis', 'complexityAnalysis'],
  properties: {
    codeAnalysis: {
      type: 'object',
      additionalProperties: false,
      required: [
        'summary',
        'readability',
        'maintainability',
        'modularityAndNaming',
        'errorHandling',
        'algorithmicApproach',
        'potentialEdgeCases',
        'possibleInefficiencies',
        'evidenceNote',
      ],
      properties: {
        summary: { type: 'string' },
        readability: { type: 'string' },
        maintainability: { type: 'string' },
        modularityAndNaming: { type: 'string' },
        errorHandling: { type: 'string' },
        algorithmicApproach: { type: 'string' },
        potentialEdgeCases: { type: 'array', items: { type: 'string' } },
        possibleInefficiencies: { type: 'array', items: { type: 'string' } },
        evidenceNote: { type: 'string' },
      },
    },
    complexityAnalysis: {
      type: 'object',
      additionalProperties: false,
      required: [
        'estimatedTimeComplexity',
        'estimatedSpaceComplexity',
        'explanation',
        'optimizationSuggestions',
        'confidence',
        'uncertaintyNotes',
      ],
      properties: {
        estimatedTimeComplexity: { type: 'string' },
        estimatedSpaceComplexity: { type: 'string' },
        explanation: { type: 'string' },
        optimizationSuggestions: { type: 'array', items: { type: 'string' } },
        confidence: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH'] },
        uncertaintyNotes: { type: 'string' },
      },
    },
  },
};

export const candidateFeedbackSchema = z.object({
  summary: z.string().trim().min(15).max(1200),
  strengths: z.array(z.string().trim().min(3).max(400)).min(1).max(6),
  areasToPractice: z.array(z.string().trim().min(3).max(400)).min(1).max(6),
  recommendedNextSteps: z.array(z.string().trim().min(3).max(400)).min(1).max(6),
  evidenceDisclaimer: z.string().trim().min(5).max(400),
});

export type CandidateFeedbackPayload = z.infer<typeof candidateFeedbackSchema>;

export const CANDIDATE_FEEDBACK_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'strengths', 'areasToPractice', 'recommendedNextSteps', 'evidenceDisclaimer'],
  properties: {
    summary: { type: 'string' },
    strengths: { type: 'array', items: { type: 'string' } },
    areasToPractice: { type: 'array', items: { type: 'string' } },
    recommendedNextSteps: { type: 'array', items: { type: 'string' } },
    evidenceDisclaimer: { type: 'string' },
  },
};

export const recruiterReportNarrativeSchema = z.object({
  executiveSummary: z.string().trim().min(15).max(1500),
  topicStrengths: z.array(z.string().trim().min(3).max(400)).max(8),
  areasForImprovement: z.array(z.string().trim().min(3).max(400)).max(8),
  evidenceBackedObservations: z.array(z.string().trim().min(5).max(500)).min(1).max(10),
  recommendedFollowUpQuestions: z.array(z.string().trim().min(5).max(400)).max(5),
  limitationsNote: z.string().trim().min(5).max(500),
});

export type RecruiterReportNarrativePayload = z.infer<typeof recruiterReportNarrativeSchema>;

export const RECRUITER_REPORT_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: [
    'executiveSummary',
    'topicStrengths',
    'areasForImprovement',
    'evidenceBackedObservations',
    'recommendedFollowUpQuestions',
    'limitationsNote',
  ],
  properties: {
    executiveSummary: { type: 'string' },
    topicStrengths: { type: 'array', items: { type: 'string' } },
    areasForImprovement: { type: 'array', items: { type: 'string' } },
    evidenceBackedObservations: { type: 'array', items: { type: 'string' } },
    recommendedFollowUpQuestions: { type: 'array', items: { type: 'string' } },
    limitationsNote: { type: 'string' },
  },
};

/**
 * Extra domain validator for generated MCQs:
 * - exactly 4 unique non-empty options (case-insensitive)
 * - valid single correctOptionIndex (0..3)
 * - rejects requested count mismatch
 */
export function validateGeneratedMcqs(
  payload: unknown,
  expectedCount?: number,
): { ok: true; data: McqGenerationOutputPayload } | { ok: false; reasons: string[] } {
  const parsed = mcqGenerationOutputSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      reasons: parsed.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`),
    };
  }

  const reasons: string[] = [];
  if (expectedCount !== undefined && parsed.data.questions.length !== expectedCount) {
    reasons.push(`Expected ${expectedCount} MCQs, received ${parsed.data.questions.length}.`);
  }

  parsed.data.questions.forEach((q, idx) => {
    const normalized = q.options.map((opt) => opt.trim().toLowerCase());
    const unique = new Set(normalized);
    if (unique.size !== 4) {
      reasons.push(`Question #${idx + 1} contains duplicate answer options.`);
    }
    if (normalized.some((opt) => opt.length === 0)) {
      reasons.push(`Question #${idx + 1} contains an empty option.`);
    }
    if (q.correctOptionIndex < 0 || q.correctOptionIndex > 3) {
      reasons.push(`Question #${idx + 1} has invalid correctOptionIndex ${q.correctOptionIndex}.`);
    }
    if (q.explanation.trim().length < 8) {
      reasons.push(`Question #${idx + 1} is missing an explanation.`);
    }
  });

  if (reasons.length > 0) {
    return { ok: false, reasons };
  }
  return { ok: true, data: parsed.data };
}

export function validateGeneratedCodingQuestion(
  payload: unknown,
): { ok: true; data: CodingQuestionDraftPayload } | { ok: false; reasons: string[] } {
  const parsed = codingQuestionDraftSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      reasons: parsed.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`),
    };
  }
  return { ok: true, data: parsed.data };
}

export function validateGeneratedCodingTestCases(
  payload: unknown,
): { ok: true; data: CodingTestCasesOutputPayload } | { ok: false; reasons: string[] } {
  const parsed = codingTestCasesOutputSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      reasons: parsed.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`),
    };
  }
  return { ok: true, data: parsed.data };
}
