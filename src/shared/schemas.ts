import { z } from 'zod';
import { AssessmentRoundType, SUPPORTED_CODING_LANGUAGES } from './types.ts';

export const assessmentRoundSchema = z.nativeEnum(AssessmentRoundType);
export const assessmentStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']);
export const questionDifficultySchema = z.enum(['EASY', 'MEDIUM', 'HARD']);

export const uuidParamSchema = z.string().uuid('Must be a valid UUID.');

export const organizationTypeSchema = z.enum(['college', 'company']);

export const organizationRoleSchema = z.enum([
  'org_owner',
  'org_admin',
  'recruiter',
  'evaluator',
  'candidate',
]);

/**
 * Allows strictly http/https URLs (blocking javascript:, data:, vbscript:, etc.).
 */
export const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((value) => {
    if (value === '') return true;
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Website must be a valid http:// or https:// URL.');

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Slug must be at least 2 characters.')
  .max(64, 'Slug must be at most 64 characters.')
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Slug may only contain lowercase letters, numbers, and single hyphens.',
  );

export const updateProfileSchema = z
  .object({
    displayName: z.string().trim().min(1, 'Display name cannot be empty.').max(100).optional(),
    onboardingCompleted: z.boolean().optional(),
  })
  .strict();

export const createOrganizationSchema = z
  .object({
    name: z.string().trim().min(2, 'Organization name must be at least 2 characters.').max(120),
    slug: slugSchema,
    type: organizationTypeSchema,
    description: z.string().trim().max(500).optional(),
    website: safeHttpUrlSchema.optional(),
  })
  .strict();

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    type: organizationTypeSchema.optional(),
    description: z.string().trim().max(500).nullable().optional(),
    website: safeHttpUrlSchema.nullable().optional(),
  })
  .strict();

export const updateMemberRoleSchema = z
  .object({
    role: organizationRoleSchema,
  })
  .strict();

export const createInvitationSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Please enter a valid email address.').max(255),
    role: organizationRoleSchema,
    expiresInDays: z.coerce.number().int().min(1).max(30).default(7),
  })
  .strict();

export const acceptInvitationSchema = z
  .object({
    token: z.string().trim().min(32, 'Invitation token is invalid.').max(256),
  })
  .strict();

export const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

// =============================================================================
// MODULE 3 — ASSESSMENT & QUESTION BANK SCHEMAS
// =============================================================================

const isoDateOrNullSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), 'Must be a valid date/time.')
  .nullable()
  .optional();

export const createAssessmentSchema = z
  .object({
    title: z.string().trim().min(3, 'Title must be at least 3 characters.').max(160),
    description: z.string().trim().max(2000).default(''),
    instructions: z.string().trim().max(4000).default(''),
    type: assessmentRoundSchema,
    durationMinutes: z.coerce.number().int().min(5, 'Duration must be at least 5 minutes.').max(360),
    startTime: isoDateOrNullSchema,
    endTime: isoDateOrNullSchema,
  })
  .strict()
  .refine(
    (data) => {
      if (data.startTime && data.endTime) {
        return Date.parse(data.endTime) > Date.parse(data.startTime);
      }
      return true;
    },
    { message: 'End time must be after start time.', path: ['endTime'] },
  );

export const updateAssessmentSchema = z
  .object({
    title: z.string().trim().min(3).max(160).optional(),
    description: z.string().trim().max(2000).optional(),
    instructions: z.string().trim().max(4000).optional(),
    durationMinutes: z.coerce.number().int().min(5).max(360).optional(),
    startTime: isoDateOrNullSchema,
    endTime: isoDateOrNullSchema,
  })
  .strict()
  .refine(
    (data) => {
      if (data.startTime && data.endTime) {
        return Date.parse(data.endTime) > Date.parse(data.startTime);
      }
      return true;
    },
    { message: 'End time must be after start time.', path: ['endTime'] },
  );

export const assignAssessmentQuestionsSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            questionId: uuidParamSchema,
            marks: z.coerce.number().int().min(1, 'Marks must be at least 1.').max(500),
          })
          .strict(),
      )
      .max(100),
  })
  .strict()
  .refine(
    (data) => {
      const ids = new Set(data.items.map((item) => item.questionId));
      return ids.size === data.items.length;
    },
    { message: 'Duplicate questions cannot be assigned to the same assessment.' },
  );

export const codingHiddenTestCaseSchema = z
  .object({
    input: z.string().max(10000),
    expectedOutput: z.string().max(10000),
    weight: z.coerce.number().int().min(1).max(100).default(1),
    timeoutMs: z.coerce.number().int().min(200).max(15000).default(2000),
  })
  .strict();

export const createCodingQuestionSchema = z
  .object({
    type: z.literal(AssessmentRoundType.AI_CODING),
    title: z.string().trim().min(3).max(160),
    statement: z.string().trim().min(10, 'Problem statement is too short.').max(15000),
    topic: z.string().trim().min(2).max(80),
    difficulty: questionDifficultySchema,
    defaultMarks: z.coerce.number().int().min(1).max(500),
    constraints: z.string().trim().max(4000).default(''),
    inputFormat: z.string().trim().max(2000).default(''),
    outputFormat: z.string().trim().max(2000).default(''),
    sampleInput: z.string().max(4000).default(''),
    sampleOutput: z.string().max(4000).default(''),
    supportedLanguages: z
      .array(z.enum(SUPPORTED_CODING_LANGUAGES))
      .min(1, 'Select at least one supported language.'),
    starterCode: z.record(z.string(), z.string().max(10000)).default({}),
    hiddenTestCases: z
      .array(codingHiddenTestCaseSchema)
      .min(1, 'Add at least one hidden test case.')
      .max(50),
  })
  .strict();

export const createMcqQuestionSchema = z
  .object({
    type: z.literal(AssessmentRoundType.MCQ),
    title: z.string().trim().min(2).max(160),
    statement: z.string().trim().min(5, 'Question statement is too short.').max(8000),
    topic: z.string().trim().min(2).max(80),
    difficulty: questionDifficultySchema,
    defaultMarks: z.coerce.number().int().min(1).max(500),
    options: z
      .array(z.string().trim().min(1, 'All four options must have text.').max(1000))
      .length(4, 'MCQ questions must have exactly 4 options.'),
    correctOptionIndex: z.coerce.number().int().min(0).max(3),
    explanation: z.string().trim().max(4000).default(''),
  })
  .strict();

export const createQuestionSchema = z.discriminatedUnion('type', [
  createCodingQuestionSchema,
  createMcqQuestionSchema,
]);

export const assessmentListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  type: assessmentRoundSchema.optional(),
  status: assessmentStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const questionListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  type: assessmentRoundSchema.optional(),
  topic: z.string().trim().max(80).optional(),
  difficulty: questionDifficultySchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

// =============================================================================
// MODULE 4 — CANDIDATE INVITATION SCHEMAS
// =============================================================================

export const createCandidateInvitationSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Please enter a valid candidate email address.').max(255),
    expiresInDays: z.coerce.number().int().min(1).max(30).default(7),
  })
  .strict();

export const createBulkCandidateInvitationsSchema = z
  .object({
    emails: z
      .array(z.string().trim().toLowerCase().max(255))
      .min(1, 'Provide at least one candidate email address.')
      .max(100, 'You can invite at most 100 candidates in one batch.'),
    expiresInDays: z.coerce.number().int().min(1).max(30).default(7),
  })
  .strict();

export const acceptCandidateInvitationSchema = z
  .object({
    token: z.string().trim().min(32, 'Invitation token is invalid.').max(256),
  })
  .strict();

// =============================================================================
// MODULE 5 — CODING WORKSPACE & MCQ ANSWER SCHEMAS
// =============================================================================

export const saveCodingDraftSchema = z
  .object({
    questionId: uuidParamSchema,
    language: z.enum(SUPPORTED_CODING_LANGUAGES),
    code: z.string().max(100_000, 'Code draft exceeds maximum allowed size (100 KB).'),
  })
  .strict();

export const createCodingSubmissionSchema = z
  .object({
    questionId: uuidParamSchema,
    language: z.enum(SUPPORTED_CODING_LANGUAGES),
    code: z
      .string()
      .max(100_000, 'Code submission exceeds maximum allowed size (100 KB).')
      .refine((val) => val.trim().length > 0, 'Cannot submit empty code.'),
  })
  .strict();

export const saveMcqAnswerSchema = z
  .object({
    questionId: uuidParamSchema,
    selectedOptionIndex: z.number().int().min(0).max(3).nullable(),
    markedForReview: z.boolean().default(false),
  })
  .strict();

// =============================================================================
// MODULE 6 — DETERMINISTIC EVALUATION & EXECUTION SCHEMAS
// =============================================================================

export const updateScoringConfigSchema = z
  .object({
    correctnessWeight: z.number().min(0).max(100),
    codeQualityWeight: z.number().min(0).max(100),
    efficiencyWeight: z.number().min(0).max(100),
  })
  .strict()
  .refine(
    (data) =>
      Math.abs(data.correctnessWeight + data.codeQualityWeight + data.efficiencyWeight - 100) <
      0.01,
    {
      message: 'Scoring weights (correctness + code quality + efficiency) must sum to 100.',
    },
  );

export const triggerAttemptEvaluationSchema = z
  .object({
    executionMode: z.enum(['default', 'mock']).default('default'),
  })
  .strict();

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    requestId: z.string().optional(),
  }),
});
