import { sql } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const organizationTypeEnum = pgEnum('organization_type', ['college', 'company']);

export const organizationRoleEnum = pgEnum('organization_role', [
  'org_owner',
  'org_admin',
  'recruiter',
  'evaluator',
  'candidate',
]);

export const membershipStatusEnum = pgEnum('membership_status', ['active', 'removed']);

export const invitationStatusEnum = pgEnum('invitation_status', [
  'pending',
  'accepted',
  'revoked',
  'expired',
]);

// Module 3 enums — strictly AI_CODING and MCQ only
export const assessmentTypeEnum = pgEnum('assessment_type', ['AI_CODING', 'MCQ']);

export const assessmentStatusEnum = pgEnum('assessment_status', [
  'DRAFT',
  'PUBLISHED',
  'ARCHIVED',
]);

export const questionDifficultyEnum = pgEnum('question_difficulty', [
  'EASY',
  'MEDIUM',
  'HARD',
]);

// Module 4 enum — server-authoritative assessment attempt lifecycle
export const attemptStatusEnum = pgEnum('attempt_status', [
  'NOT_STARTED',
  'IN_PROGRESS',
  'SUBMITTED',
  'EXPIRED',
]);

/**
 * Platform users — intentionally decoupled from organization memberships so a
 * single user may belong to multiple colleges and companies simultaneously.
 */
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    displayName: text('display_name'),
    avatarUrl: text('avatar_url'),
    emailVerified: boolean('email_verified').notNull().default(false),
    isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
    onboardingCompleted: boolean('onboarding_completed').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('users_email_idx').on(table.email)],
);

/**
 * Tenant organizations (colleges, universities, and companies).
 */
export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    type: organizationTypeEnum('type').notNull(),
    description: text('description'),
    website: text('website'),
    createdByUserId: uuid('created_by_user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('organizations_type_idx').on(table.type),
    index('organizations_created_by_idx').on(table.createdByUserId),
  ],
);

/**
 * Many-to-many join linking users to organizations with per-org role and status.
 */
export const organizationMemberships = pgTable(
  'organization_memberships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: organizationRoleEnum('role').notNull(),
    status: membershipStatusEnum('status').notNull().default('active'),
    invitedByUserId: uuid('invited_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('org_memberships_org_user_uidx').on(table.organizationId, table.userId),
    index('org_memberships_user_idx').on(table.userId),
    index('org_memberships_org_idx').on(table.organizationId),
    index('org_memberships_role_idx').on(table.role),
  ],
);

/**
 * Pending, accepted, revoked, or expired organization invitations.
 * Only SHA-256 hashes of random invitation tokens are persisted.
 */
export const organizationInvitations = pgTable(
  'organization_invitations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    email: text('email').notNull(),
    role: organizationRoleEnum('role').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    status: invitationStatusEnum('status').notNull().default('pending'),
    invitedByUserId: uuid('invited_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    acceptedByUserId: uuid('accepted_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    expiresAt: timestamp('expires_at').notNull(),
    acceptedAt: timestamp('accepted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('org_invitations_org_idx').on(table.organizationId),
    index('org_invitations_email_idx').on(table.email),
    index('org_invitations_status_idx').on(table.status),
  ],
);

/**
 * Immutable security and governance audit trail scoped per organization or platform.
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('audit_logs_org_idx').on(table.organizationId),
    index('audit_logs_actor_idx').on(table.actorUserId),
    index('audit_logs_action_idx').on(table.action),
    index('audit_logs_created_at_idx').on(table.createdAt),
  ],
);

// =============================================================================
// MODULE 3 — ASSESSMENT MANAGEMENT & QUESTION BANK
// =============================================================================

/**
 * Organization-scoped assessments (strictly AI_CODING or MCQ).
 */
export const assessments = pgTable(
  'assessments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    creatorUserId: uuid('creator_user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    instructions: text('instructions').notNull().default(''),
    type: assessmentTypeEnum('type').notNull(),
    durationMinutes: integer('duration_minutes').notNull(),
    totalMarks: integer('total_marks').notNull().default(0),
    startTime: timestamp('start_time'),
    endTime: timestamp('end_time'),
    status: assessmentStatusEnum('status').notNull().default('DRAFT'),
    publishedSnapshotId: uuid('published_snapshot_id'),
    publishedAt: timestamp('published_at'),
    archivedAt: timestamp('archived_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('assessments_org_idx').on(table.organizationId),
    index('assessments_type_idx').on(table.type),
    index('assessments_status_idx').on(table.status),
    index('assessments_creator_idx').on(table.creatorUserId),
  ],
);

/**
 * Reusable question bank base record.
 * Contains ONLY candidate-safe metadata — zero MCQ answers and zero hidden tests.
 */
export const questions = pgTable(
  'questions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    creatorUserId: uuid('creator_user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    type: assessmentTypeEnum('type').notNull(),
    title: text('title').notNull(),
    statement: text('statement').notNull(),
    topic: text('topic').notNull(),
    difficulty: questionDifficultyEnum('difficulty').notNull(),
    defaultMarks: integer('default_marks').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('questions_org_idx').on(table.organizationId),
    index('questions_type_idx').on(table.type),
    index('questions_topic_idx').on(table.topic),
    index('questions_difficulty_idx').on(table.difficulty),
  ],
);

/**
 * Public candidate-safe coding question content (no hidden test cases).
 */
export const codingQuestionDetails = pgTable('coding_question_details', {
  questionId: uuid('question_id')
    .primaryKey()
    .references(() => questions.id, { onDelete: 'cascade' }),
  constraints: text('constraints').notNull().default(''),
  inputFormat: text('input_format').notNull().default(''),
  outputFormat: text('output_format').notNull().default(''),
  sampleInput: text('sample_input').notNull().default(''),
  sampleOutput: text('sample_output').notNull().default(''),
  starterCode: jsonb('starter_code').$type<Record<string, string>>().notNull(),
  supportedLanguages: jsonb('supported_languages').$type<string[]>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

/**
 * CONFIDENTIAL coding hidden test cases — stored strictly apart from public question content.
 */
export const codingHiddenTestCases = pgTable(
  'coding_hidden_test_cases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    questionId: uuid('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    orderIndex: integer('order_index').notNull(),
    input: text('input').notNull(),
    expectedOutput: text('expected_output').notNull(),
    weight: integer('weight').notNull().default(1),
    timeoutMs: integer('timeout_ms').notNull().default(2000),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('coding_hidden_tests_question_idx').on(table.questionId)],
);

/**
 * Public candidate-safe MCQ options (four options per question: index 0..3).
 */
export const mcqOptions = pgTable(
  'mcq_options',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    questionId: uuid('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    optionIndex: integer('option_index').notNull(),
    label: text('label').notNull(),
    text: text('text').notNull(),
  },
  (table) => [
    uniqueIndex('mcq_options_question_idx_uidx').on(table.questionId, table.optionIndex),
  ],
);

/**
 * CONFIDENTIAL MCQ answer key and explanation — stored strictly apart from public options.
 */
export const mcqAnswerKeys = pgTable('mcq_answer_keys', {
  questionId: uuid('question_id')
    .primaryKey()
    .references(() => questions.id, { onDelete: 'cascade' }),
  correctOptionIndex: integer('correct_option_index').notNull(),
  explanation: text('explanation').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

/**
 * Assessment-to-question assignment link with assessment-specific ordering and marks.
 */
export const assessmentQuestions = pgTable(
  'assessment_questions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assessmentId: uuid('assessment_id')
      .references(() => assessments.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: uuid('question_id')
      .references(() => questions.id, { onDelete: 'restrict' })
      .notNull(),
    orderIndex: integer('order_index').notNull(),
    marks: integer('marks').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('assessment_questions_pair_uidx').on(table.assessmentId, table.questionId),
    index('assessment_questions_order_idx').on(table.assessmentId, table.orderIndex),
  ],
);

/**
 * Immutable public snapshot captured when an assessment is published.
 * Never stores MCQ answer keys, explanations, or hidden coding test cases.
 */
export const assessmentSnapshots = pgTable(
  'assessment_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assessmentId: uuid('assessment_id')
      .references(() => assessments.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    version: integer('version').notNull().default(1),
    title: text('title').notNull(),
    description: text('description').notNull(),
    instructions: text('instructions').notNull(),
    type: assessmentTypeEnum('type').notNull(),
    durationMinutes: integer('duration_minutes').notNull(),
    totalMarks: integer('total_marks').notNull(),
    startTime: timestamp('start_time'),
    endTime: timestamp('end_time'),
    questionsPayload: jsonb('questions_payload').$type<Record<string, unknown>[]>().notNull(),
    publishedByUserId: uuid('published_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    publishedAt: timestamp('published_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('assessment_snapshots_version_uidx').on(table.assessmentId, table.version),
    index('assessment_snapshots_org_idx').on(table.organizationId),
  ],
);

/**
 * CONFIDENTIAL immutable grading snapshot paired 1:1 with assessment_snapshots.
 * Holds frozen MCQ answer keys/explanations and hidden coding test cases.
 */
export const assessmentSnapshotSecrets = pgTable(
  'assessment_snapshot_secrets',
  {
    snapshotId: uuid('snapshot_id')
      .primaryKey()
      .references(() => assessmentSnapshots.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    secretsPayload: jsonb('secrets_payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('assessment_snapshot_secrets_org_idx').on(table.organizationId)],
);

// =============================================================================
// MODULE 4 — CANDIDATE INVITATIONS & ASSESSMENT ATTEMPTS
// =============================================================================

/**
 * Assessment-scoped candidate invitations (kept separate from org member invites).
 * Only SHA-256 hashes of 256-bit random tokens are persisted.
 * Partial unique index prevents duplicate active (pending) invites per assessment/email.
 */
export const candidateInvitations = pgTable(
  'candidate_invitations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    assessmentId: uuid('assessment_id')
      .references(() => assessments.id, { onDelete: 'cascade' })
      .notNull(),
    candidateEmail: text('candidate_email').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    status: invitationStatusEnum('status').notNull().default('pending'),
    invitedByUserId: uuid('invited_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    acceptedByUserId: uuid('accepted_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    expiresAt: timestamp('expires_at').notNull(),
    acceptedAt: timestamp('accepted_at'),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('cand_inv_active_pair_uidx')
      .on(table.assessmentId, table.candidateEmail)
      .where(sql`status = 'pending'`),
    index('cand_inv_org_idx').on(table.organizationId),
    index('cand_inv_assessment_idx').on(table.assessmentId),
    index('cand_inv_email_idx').on(table.candidateEmail),
    index('cand_inv_status_idx').on(table.status),
  ],
);

/**
 * Server-authoritative candidate assessment attempts.
 * Unique constraint prevents duplicate attempts per (assessmentId, candidateUserId).
 */
export const assessmentAttempts = pgTable(
  'assessment_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assessmentId: uuid('assessment_id')
      .references(() => assessments.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    candidateUserId: uuid('candidate_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    invitationId: uuid('invitation_id').references(() => candidateInvitations.id, {
      onDelete: 'set null',
    }),
    snapshotId: uuid('snapshot_id').references(() => assessmentSnapshots.id, {
      onDelete: 'set null',
    }),
    status: attemptStatusEnum('status').notNull().default('NOT_STARTED'),
    startedAt: timestamp('started_at'),
    expiresAt: timestamp('expires_at'),
    submittedAt: timestamp('submitted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('attempts_assessment_candidate_uidx').on(
      table.assessmentId,
      table.candidateUserId,
    ),
    index('attempts_org_idx').on(table.organizationId),
    index('attempts_candidate_idx').on(table.candidateUserId),
    index('attempts_status_idx').on(table.status),
  ],
);

// =============================================================================
// MODULE 5 — CODING DRAFTS, CODING SUBMISSIONS & MCQ ANSWERS
// =============================================================================

export const evaluationStatusEnum = pgEnum('evaluation_status', [
  'AWAITING_EVALUATION',
  'EVALUATED',
]);

/**
 * Autosaved coding draft per (attempt, question, language).
 * Updated on debounced interval / question switch — never per keystroke.
 */
export const codingDrafts = pgTable(
  'coding_drafts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    attemptId: uuid('attempt_id')
      .references(() => assessmentAttempts.id, { onDelete: 'cascade' })
      .notNull(),
    candidateUserId: uuid('candidate_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: uuid('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    language: text('language').notNull(),
    code: text('code').notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('coding_drafts_attempt_q_lang_uidx').on(
      table.attemptId,
      table.questionId,
      table.language,
    ),
    index('coding_drafts_attempt_idx').on(table.attemptId),
    index('coding_drafts_candidate_idx').on(table.candidateUserId),
  ],
);

/**
 * Immutable versioned coding submissions.
 * Labeled AWAITING_EVALUATION when sandbox code execution is not configured.
 */
export const codingSubmissions = pgTable(
  'coding_submissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    attemptId: uuid('attempt_id')
      .references(() => assessmentAttempts.id, { onDelete: 'cascade' })
      .notNull(),
    candidateUserId: uuid('candidate_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: uuid('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    language: text('language').notNull(),
    code: text('code').notNull(),
    version: integer('version').notNull(),
    evaluationStatus: evaluationStatusEnum('evaluation_status')
      .notNull()
      .default('AWAITING_EVALUATION'),
    submittedAt: timestamp('submitted_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('coding_submissions_attempt_q_ver_uidx').on(
      table.attemptId,
      table.questionId,
      table.version,
    ),
    index('coding_submissions_attempt_idx').on(table.attemptId),
    index('coding_submissions_candidate_idx').on(table.candidateUserId),
    index('coding_submissions_attempt_q_idx').on(table.attemptId, table.questionId),
  ],
);

/**
 * Saved candidate MCQ answers and mark-for-review state.
 * Contains ZERO correct-answer metadata.
 */
export const mcqAnswers = pgTable(
  'mcq_answers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    attemptId: uuid('attempt_id')
      .references(() => assessmentAttempts.id, { onDelete: 'cascade' })
      .notNull(),
    candidateUserId: uuid('candidate_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: uuid('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    selectedOptionIndex: integer('selected_option_index'),
    markedForReview: boolean('marked_for_review').notNull().default(false),
    answeredAt: timestamp('answered_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('mcq_answers_attempt_q_uidx').on(table.attemptId, table.questionId),
    index('mcq_answers_attempt_idx').on(table.attemptId),
    index('mcq_answers_candidate_idx').on(table.candidateUserId),
  ],
);

export type UserRecord = typeof users.$inferSelect;
export type OrganizationRecord = typeof organizations.$inferSelect;
export type OrganizationMembershipRecord = typeof organizationMemberships.$inferSelect;
export type OrganizationInvitationRecord = typeof organizationInvitations.$inferSelect;
export type AuditLogRecord = typeof auditLogs.$inferSelect;
export type AssessmentRecord = typeof assessments.$inferSelect;
export type QuestionRecord = typeof questions.$inferSelect;
export type CandidateInvitationRecord = typeof candidateInvitations.$inferSelect;
export type AssessmentAttemptRecord = typeof assessmentAttempts.$inferSelect;
export type CodingDraftRecord = typeof codingDrafts.$inferSelect;
export type CodingSubmissionRecord = typeof codingSubmissions.$inferSelect;
export type McqAnswerRecord = typeof mcqAnswers.$inferSelect;

// =============================================================================
// MODULE 6 — DETERMINISTIC EVALUATION & CODE EXECUTION ADAPTER RECORDS
// =============================================================================

export const executionModeEnum = pgEnum('execution_mode', ['MOCK', 'LIVE', 'UNAVAILABLE']);

export const executionJobStatusEnum = pgEnum('execution_job_status', [
  'QUEUED',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'TIMEOUT',
  'COMPILE_ERROR',
  'MOCK_SIMULATED',
]);

export const evaluationAuthorityEnum = pgEnum('evaluation_authority', [
  'DETERMINISTIC',
  'MOCK_SIMULATED',
]);

/**
 * Per-assessment configurable objective scoring component weights.
 * AI-generated quality/efficiency commentary remains strictly separate.
 */
export const assessmentScoringConfigs = pgTable(
  'assessment_scoring_configs',
  {
    assessmentId: uuid('assessment_id')
      .primaryKey()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    correctnessWeight: doublePrecision('correctness_weight').notNull().default(100),
    codeQualityWeight: doublePrecision('code_quality_weight').notNull().default(0),
    efficiencyWeight: doublePrecision('efficiency_weight').notNull().default(0),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('scoring_configs_org_idx').on(table.organizationId)],
);

/**
 * Deterministic evaluation outcome per candidate assessment attempt.
 * MCQ correctness is strictly derived from frozen snapshot answer keys server-side.
 * Coding correctness is ONLY authoritative when backed by a LIVE sandbox provider.
 */
export const attemptEvaluations = pgTable(
  'attempt_evaluations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    attemptId: uuid('attempt_id')
      .references(() => assessmentAttempts.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    assessmentId: uuid('assessment_id')
      .references(() => assessments.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    candidateUserId: uuid('candidate_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    snapshotId: uuid('snapshot_id').references(() => assessmentSnapshots.id, {
      onDelete: 'set null',
    }),
    roundType: assessmentTypeEnum('round_type').notNull(),
    authority: evaluationAuthorityEnum('authority').notNull(),
    isMock: boolean('is_mock').notNull().default(false),
    executionProvider: text('execution_provider'),
    correctCount: integer('correct_count').notNull().default(0),
    incorrectCount: integer('incorrect_count').notNull().default(0),
    unansweredCount: integer('unanswered_count').notNull().default(0),
    totalQuestions: integer('total_questions').notNull().default(0),
    scoreEarned: doublePrecision('score_earned'),
    maxScore: doublePrecision('max_score').notNull().default(0),
    accuracyPercent: doublePrecision('accuracy_percent'),
    answeredAccuracyPercent: doublePrecision('answered_accuracy_percent'),
    simulatedScorePreview: doublePrecision('simulated_score_preview'),
    scoringConfig: jsonb('scoring_config').$type<Record<string, unknown>>().notNull(),
    topicBreakdown: jsonb('topic_breakdown').$type<Record<string, unknown>[]>().notNull(),
    questionResults: jsonb('question_results').$type<Record<string, unknown>[]>().notNull(),
    aiQualityStatus: text('ai_quality_status').notNull().default('NOT_CONFIGURED'),
    evaluatedByUserId: uuid('evaluated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    evaluatedAt: timestamp('evaluated_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('attempt_evaluations_org_idx').on(table.organizationId),
    index('attempt_evaluations_assessment_idx').on(table.assessmentId),
    index('attempt_evaluations_candidate_idx').on(table.candidateUserId),
  ],
);

/**
 * Execution job audit record tracking sandboxed or MOCK execution runs.
 * Hidden test inputs and expected outputs are NEVER persisted inside testCaseResults.
 */
export const codingExecutionJobs = pgTable(
  'coding_execution_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    submissionId: uuid('submission_id')
      .references(() => codingSubmissions.id, { onDelete: 'cascade' })
      .notNull(),
    attemptId: uuid('attempt_id')
      .references(() => assessmentAttempts.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    providerId: text('provider_id').notNull(),
    executionMode: executionModeEnum('execution_mode').notNull(),
    isMock: boolean('is_mock').notNull().default(true),
    externalJobId: text('external_job_id').notNull(),
    language: text('language').notNull(),
    status: executionJobStatusEnum('status').notNull(),
    passedTests: integer('passed_tests').notNull().default(0),
    totalTests: integer('total_tests').notNull().default(0),
    passedWeight: doublePrecision('passed_weight').notNull().default(0),
    totalWeight: doublePrecision('total_weight').notNull().default(0),
    maxExecutionTimeMs: integer('max_execution_time_ms'),
    maxMemoryKb: integer('max_memory_kb'),
    testCaseResults: jsonb('test_case_results').$type<Record<string, unknown>[]>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [
    index('exec_jobs_submission_idx').on(table.submissionId),
    index('exec_jobs_attempt_idx').on(table.attemptId),
    index('exec_jobs_org_idx').on(table.organizationId),
  ],
);

export type AssessmentScoringConfigRecord = typeof assessmentScoringConfigs.$inferSelect;
export type AttemptEvaluationRecord = typeof attemptEvaluations.$inferSelect;
export type CodingExecutionJobRecord = typeof codingExecutionJobs.$inferSelect;

// =============================================================================
// MODULE 7 — GENERATIVE AI GATEWAY & OPEN-WEIGHT MODEL INTEGRATION
// =============================================================================

export const aiModelTypeEnum = pgEnum('ai_model_type', ['open-weight', 'proprietary']);

export const aiTaskTypeEnum = pgEnum('ai_task_type', [
  'coding_question_gen',
  'mcq_question_gen',
  'code_analysis',
  'complexity_analysis',
  'candidate_feedback',
  'recruiter_report',
]);

export const aiDraftStatusEnum = pgEnum('ai_draft_status', ['DRAFT', 'APPROVED', 'DISCARDED']);

export const aiAnalysisBasisEnum = pgEnum('ai_analysis_basis', [
  'STATIC_SOURCE_ONLY',
  'EXECUTION_EVIDENCE',
]);

export const aiReportTypeEnum = pgEnum('ai_report_type', [
  'CANDIDATE_FEEDBACK',
  'RECRUITER_REPORT',
]);

/**
 * Audit and token-usage telemetry for every AI Gateway invocation (including cache hits and errors).
 * Zero prompts containing secrets or API keys are stored here.
 */
export const aiUsageLogs = pgTable(
  'ai_usage_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    provider: text('provider').notNull(),
    modelId: text('model_id').notNull(),
    modelType: aiModelTypeEnum('model_type').notNull(),
    taskType: aiTaskTypeEnum('task_type').notNull(),
    cacheHit: boolean('cache_hit').notNull().default(false),
    status: text('status').notNull(), // 'ok' | 'error' | 'rate_limited' | 'invalid_output'
    promptTokens: integer('prompt_tokens'),
    completionTokens: integer('completion_tokens'),
    totalTokens: integer('total_tokens'),
    latencyMs: integer('latency_ms').notNull().default(0),
    errorCode: text('error_code'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('ai_usage_logs_org_idx').on(table.organizationId),
    index('ai_usage_logs_task_idx').on(table.taskType),
    index('ai_usage_logs_created_at_idx').on(table.createdAt),
  ],
);

/**
 * Deterministic SHA-256 keyed response cache to conserve free-tier LLM quota.
 */
export const aiResponseCache = pgTable(
  'ai_response_cache',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    cacheKey: text('cache_key').notNull().unique(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    taskType: aiTaskTypeEnum('task_type').notNull(),
    provider: text('provider').notNull(),
    modelId: text('model_id').notNull(),
    modelType: aiModelTypeEnum('model_type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('ai_response_cache_org_idx').on(table.organizationId),
    index('ai_response_cache_expires_idx').on(table.expiresAt),
  ],
);

/**
 * Human-in-the-loop AI-generated coding and MCQ question drafts.
 * Drafts never enter the active Question Bank until explicitly approved by a reviewer.
 */
export const aiQuestionDrafts = pgTable(
  'ai_question_drafts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    createdByUserId: uuid('created_by_user_id')
      .references(() => users.id, { onDelete: 'set null' }),
    roundType: assessmentTypeEnum('round_type').notNull(),
    status: aiDraftStatusEnum('status').notNull().default('DRAFT'),
    provider: text('provider').notNull(),
    modelId: text('model_id').notNull(),
    modelType: aiModelTypeEnum('model_type').notNull(),
    modelLicense: text('model_license').notNull(),
    requestParams: jsonb('request_params').$type<Record<string, unknown>>().notNull(),
    generatedPayload: jsonb('generated_payload').$type<Record<string, unknown>>().notNull(),
    approvedQuestionId: uuid('approved_question_id').references(() => questions.id, {
      onDelete: 'set null',
    }),
    reviewerNotes: text('reviewer_notes'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('ai_question_drafts_org_idx').on(table.organizationId),
    index('ai_question_drafts_status_idx').on(table.status),
    index('ai_question_drafts_round_idx').on(table.roundType),
  ],
);

/**
 * AI-generated qualitative code review and asymptotic complexity estimates.
 * Always explicitly labels whether grounded in EXECUTION_EVIDENCE or STATIC_SOURCE_ONLY.
 */
export const aiCodeAnalyses = pgTable(
  'ai_code_analyses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    attemptId: uuid('attempt_id')
      .references(() => assessmentAttempts.id, { onDelete: 'cascade' })
      .notNull(),
    submissionId: uuid('submission_id').references(() => codingSubmissions.id, {
      onDelete: 'set null',
    }),
    questionId: uuid('question_id').references(() => questions.id, {
      onDelete: 'set null',
    }),
    analysisBasis: aiAnalysisBasisEnum('analysis_basis').notNull(),
    provider: text('provider').notNull(),
    modelId: text('model_id').notNull(),
    modelType: aiModelTypeEnum('model_type').notNull(),
    codeAnalysis: jsonb('code_analysis').$type<Record<string, unknown>>().notNull(),
    complexityAnalysis: jsonb('complexity_analysis').$type<Record<string, unknown>>().notNull(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('ai_code_analyses_org_idx').on(table.organizationId),
    index('ai_code_analyses_attempt_idx').on(table.attemptId),
    index('ai_code_analyses_submission_idx').on(table.submissionId),
  ],
);

/**
 * Candidate feedback and recruiter reports pairing immutable deterministic numeric
 * evidence snapshots with LLM-generated qualitative commentary.
 */
export const aiReports = pgTable(
  'ai_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    attemptId: uuid('attempt_id')
      .references(() => assessmentAttempts.id, { onDelete: 'cascade' })
      .notNull(),
    reportType: aiReportTypeEnum('report_type').notNull(),
    deterministicSnapshot: jsonb('deterministic_snapshot').$type<Record<string, unknown>>().notNull(),
    aiNarrative: jsonb('ai_narrative').$type<Record<string, unknown>>().notNull(),
    provider: text('provider').notNull(),
    modelId: text('model_id').notNull(),
    modelType: aiModelTypeEnum('model_type').notNull(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('ai_reports_org_idx').on(table.organizationId),
    index('ai_reports_attempt_idx').on(table.attemptId),
    index('ai_reports_type_idx').on(table.reportType),
  ],
);

export type AiUsageLogRecord = typeof aiUsageLogs.$inferSelect;
export type AiResponseCacheRecord = typeof aiResponseCache.$inferSelect;
export type AiQuestionDraftRecord = typeof aiQuestionDrafts.$inferSelect;
export type AiCodeAnalysisRecord = typeof aiCodeAnalyses.$inferSelect;
export type AiReportRecord = typeof aiReports.$inferSelect;
