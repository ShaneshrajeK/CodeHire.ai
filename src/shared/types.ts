import type {
  InvitationStatus,
  MembershipStatus,
  OrganizationRole,
  OrganizationType,
} from './rbac.ts';

/**
 * Shared CODEHIRE AI domain constants and API contracts.
 *
 * Permanent scope: CODEHIRE AI supports exactly two assessment rounds.
 * AI Interview Rounds, voice/video interviews, conversational interview agents,
 * and real-world engineering project rounds are permanently excluded.
 */

export enum AssessmentRoundType {
  AI_CODING = 'AI_CODING',
  MCQ = 'MCQ',
}

export type AssessmentStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type QuestionDifficulty = 'EASY' | 'MEDIUM' | 'HARD';

export const SUPPORTED_CODING_LANGUAGES = [
  'javascript',
  'typescript',
  'python',
  'java',
  'cpp',
  'c',
] as const;

export type SupportedCodingLanguage = (typeof SUPPORTED_CODING_LANGUAGES)[number];

export const MCQ_OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;

export const PERMANENTLY_EXCLUDED_ROUNDS = [
  'AI Interview Round',
  'Voice or video interviews',
  'Conversational interview agents',
  'Real-world engineering project rounds',
] as const;

export type EvaluationAuthority = 'deterministic' | 'llm-assisted' | 'hybrid';

export interface DomainModuleDescriptor {
  id: string;
  name: string;
  layer: 'core' | 'assessment' | 'execution' | 'intelligence' | 'insights';
  status: 'ready' | 'foundation' | 'planned';
  authority: EvaluationAuthority | 'platform';
  summary: string;
  boundaries: string[];
}

export interface ZeroBudgetServiceEntry {
  capability: string;
  service: string;
  tier: string;
  billingRequired: string;
  quotaNotes: string;
  exhaustionBehavior: string;
  fallbackPath: string;
}

export interface AIProviderStatus {
  id: 'groq' | 'gemini';
  role: 'primary' | 'optional';
  weightType: 'open-weight' | 'proprietary';
  apiKeyConfigured: boolean;
  modelIdConfigured: boolean;
  configuredModelId: string | null;
  modelLicenseRecorded: boolean;
  liveCallsEnabled: boolean;
}

export interface HealthResponse {
  status: 'ok';
  service: 'CODEHIRE AI';
  module: 'module-8-analytics-audit-deployment';
  timestamp: string;
  environment: 'development' | 'production' | 'test';
  runtime: {
    nodeVersion: string;
    port: number;
  };
  scope: {
    supportedRounds: AssessmentRoundType[];
    excludedCapabilitiesCount: number;
  };
  services: {
    database: {
      provider: 'postgresql-cloud-sql';
      orm: 'drizzle-orm';
      configured: boolean;
      eagerStartupProbe: false;
    };
    auth: {
      provider: 'firebase-auth';
      verificationMethod: 'verifyIdToken-zero-iam';
      projectConfigured: boolean;
    };
    aiGateway: {
      primaryProvider: 'groq' | 'gemini';
      liveCallsEnabled: boolean;
      providers: AIProviderStatus[];
    };
    execution: {
      defaultMode: ExecutionMode;
      realProviderConfigured: boolean;
      mockAvailableInDev: boolean;
      blockerSummary: string;
    };
  };
}

export interface UserProfileDto {
  id: string;
  uid: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  emailVerified: boolean;
  isPlatformAdmin: boolean;
  onboardingCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationSummaryDto {
  id: string;
  name: string;
  slug: string;
  type: OrganizationType;
  description: string | null;
  website: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserMembershipDto {
  membershipId: string;
  organizationId: string;
  role: OrganizationRole;
  status: MembershipStatus;
  joinedAt: string;
  organization: OrganizationSummaryDto;
}

export interface AuthenticatedUserResponse {
  verified: true;
  verificationMethod: 'firebase-id-token';
  user: UserProfileDto;
  memberships: UserMembershipDto[];
  persistence: {
    engine: 'postgresql-cloud-sql';
    synced: boolean;
  };
}

export interface OrganizationMemberDto {
  membershipId: string;
  userId: string;
  email: string;
  displayName: string | null;
  emailVerified: boolean;
  role: OrganizationRole;
  status: MembershipStatus;
  joinedAt: string;
}

export interface OrganizationInvitationDto {
  id: string;
  organizationId: string;
  email: string;
  role: OrganizationRole;
  status: InvitationStatus;
  invitedByUserId: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

export interface CreatedInvitationResponse {
  invitation: OrganizationInvitationDto;
  token: string;
  acceptPath: string;
}

export interface AuditLogDto {
  id: string;
  organizationId: string | null;
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface PlatformOverviewResponse {
  totals: {
    users: number;
    organizations: number;
    colleges: number;
    companies: number;
    activeMemberships: number;
  };
  organizations: Array<OrganizationSummaryDto & { activeMemberCount: number }>;
}

// =============================================================================
// MODULE 3 — ASSESSMENTS & QUESTION BANK DTOs
// =============================================================================

export interface HiddenTestCaseDto {
  id?: string;
  orderIndex: number;
  input: string;
  expectedOutput: string;
  weight: number;
  timeoutMs: number;
}

export interface McqOptionDto {
  optionIndex: number;
  label: string;
  text: string;
}

export interface McqAnswerKeyDto {
  correctOptionIndex: number;
  explanation: string;
}

export interface CodingDetailsPublicDto {
  constraints: string;
  inputFormat: string;
  outputFormat: string;
  sampleInput: string;
  sampleOutput: string;
  starterCode: Record<string, string>;
  supportedLanguages: string[];
}

export interface QuestionSummaryDto {
  id: string;
  organizationId: string;
  type: AssessmentRoundType;
  title: string;
  statement: string;
  topic: string;
  difficulty: QuestionDifficulty;
  defaultMarks: number;
  usageCount: number;
  canDelete: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionDetailPublicDto extends QuestionSummaryDto {
  codingDetails?: CodingDetailsPublicDto;
  mcqOptions?: McqOptionDto[];
}

export interface QuestionDetailRecruiterDto extends QuestionDetailPublicDto {
  hiddenTestCases?: HiddenTestCaseDto[];
  answerKey?: McqAnswerKeyDto;
}

export interface AssessmentSummaryDto {
  id: string;
  organizationId: string;
  creatorUserId: string;
  title: string;
  description: string;
  instructions: string;
  type: AssessmentRoundType;
  durationMinutes: number;
  totalMarks: number;
  questionCount: number;
  startTime: string | null;
  endTime: string | null;
  status: AssessmentStatus;
  publishedSnapshotId: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssignedQuestionPublicDto {
  questionId: string;
  orderIndex: number;
  marks: number;
  type: AssessmentRoundType;
  title: string;
  statement: string;
  topic: string;
  difficulty: QuestionDifficulty;
  codingDetails?: CodingDetailsPublicDto;
  mcqOptions?: McqOptionDto[];
}

export interface AssignedQuestionRecruiterDto extends AssignedQuestionPublicDto {
  hiddenTestCaseCount?: number;
  hasAnswerKey?: boolean;
  hiddenTestCases?: HiddenTestCaseDto[];
  answerKey?: McqAnswerKeyDto;
}

export interface AssessmentDetailResponse {
  assessment: AssessmentSummaryDto;
  source: 'draft-live' | 'published-snapshot';
  snapshotVersion?: number;
  questions: AssignedQuestionRecruiterDto[];
}

export interface CandidatePreviewResponse {
  assessment: {
    id: string;
    title: string;
    description: string;
    instructions: string;
    type: AssessmentRoundType;
    durationMinutes: number;
    totalMarks: number;
    startTime: string | null;
    endTime: string | null;
    status: AssessmentStatus;
  };
  source: 'draft-live' | 'published-snapshot';
  questions: AssignedQuestionPublicDto[];
}

// =============================================================================
// MODULE 4 — CANDIDATE INVITATIONS & ASSESSMENT ATTEMPTS DTOs
// =============================================================================

export type AttemptStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED';

export interface CandidateInvitationDto {
  id: string;
  organizationId: string;
  assessmentId: string;
  candidateEmail: string;
  status: InvitationStatus;
  invitedByUserId: string | null;
  acceptedByUserId: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreatedCandidateInvitationResult {
  invitation: CandidateInvitationDto;
  token: string;
  acceptPath: string;
}

export interface BulkCandidateInvitationItemResult {
  email: string;
  outcome: 'created' | 'skipped_duplicate' | 'skipped_already_assigned' | 'invalid_email';
  reason?: string;
  invitation?: CandidateInvitationDto;
  token?: string;
  acceptPath?: string;
}

export interface BulkCandidateInvitationResponse {
  summary: {
    requested: number;
    created: number;
    skipped: number;
  };
  results: BulkCandidateInvitationItemResult[];
}

export interface RecruiterAttemptDto {
  id: string;
  assessmentId: string;
  organizationId: string;
  candidateUserId: string;
  candidateEmail: string;
  candidateDisplayName: string | null;
  status: AttemptStatus;
  startedAt: string | null;
  expiresAt: string | null;
  submittedAt: string | null;
  createdAt: string;
}

export type CandidateDashboardBucket = 'available' | 'upcoming' | 'active' | 'completed';

export interface CandidateAssessmentItemDto {
  attemptId: string;
  assessmentId: string;
  organizationId: string;
  organizationName: string;
  title: string;
  description: string;
  type: AssessmentRoundType;
  durationMinutes: number;
  totalMarks: number;
  questionCount: number;
  assessmentStatus: AssessmentStatus;
  scheduleStartTime: string | null;
  scheduleEndTime: string | null;
  attemptStatus: AttemptStatus;
  startedAt: string | null;
  expiresAt: string | null;
  submittedAt: string | null;
  remainingSeconds: number | null;
  bucket: CandidateDashboardBucket;
  canStart: boolean;
  startBlockedReason: string | null;
}

export interface CandidateDashboardResponse {
  serverTime: string;
  assigned: CandidateAssessmentItemDto[];
  upcoming: CandidateAssessmentItemDto[];
  available: CandidateAssessmentItemDto[];
  active: CandidateAssessmentItemDto[];
  completed: CandidateAssessmentItemDto[];
}

export interface CandidateAttemptDetailResponse {
  serverTime: string;
  attempt: {
    id: string;
    assessmentId: string;
    organizationId: string;
    organizationName: string;
    status: AttemptStatus;
    startedAt: string | null;
    expiresAt: string | null;
    submittedAt: string | null;
    remainingSeconds: number | null;
  };
  assessment: {
    id: string;
    title: string;
    description: string;
    instructions: string;
    type: AssessmentRoundType;
    durationMinutes: number;
    totalMarks: number;
    scheduleStartTime: string | null;
    scheduleEndTime: string | null;
    questionCount: number;
  };
  /**
   * Candidate-safe question list projected from the immutable snapshot.
   * Contains ZERO MCQ answer keys, explanations, or hidden coding test cases.
   */
  questions: AssignedQuestionPublicDto[];
}

// =============================================================================
// MODULE 5 — CANDIDATE CODING & MCQ WORKSPACES DTOs
// =============================================================================

export const WORKSPACE_CODING_LANGUAGES = [
  'python',
  'cpp',
  'java',
  'javascript',
] as const;

export type WorkspaceCodingLanguage = (typeof WORKSPACE_CODING_LANGUAGES)[number];

export const CODING_LANGUAGE_LABELS: Record<string, string> = {
  python: 'Python',
  cpp: 'C++',
  java: 'Java',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  c: 'C',
};

export type EvaluationStatus = 'AWAITING_EVALUATION' | 'EVALUATED';

export interface CodingDraftDto {
  id: string;
  attemptId: string;
  questionId: string;
  language: string;
  code: string;
  updatedAt: string;
}

export interface CodingSubmissionDto {
  id: string;
  attemptId: string;
  candidateUserId: string;
  questionId: string;
  language: string;
  code: string;
  version: number;
  evaluationStatus: EvaluationStatus;
  submittedAt: string;
}

export interface McqAnswerDto {
  id: string;
  attemptId: string;
  candidateUserId: string;
  questionId: string;
  selectedOptionIndex: number | null;
  markedForReview: boolean;
  answeredAt: string;
  updatedAt: string;
}

export interface CandidateWorkspaceResponse extends CandidateAttemptDetailResponse {
  executionConfigured: false;
  codingDrafts: CodingDraftDto[];
  codingSubmissions: CodingSubmissionDto[];
  mcqAnswers: McqAnswerDto[];
}

// =============================================================================
// MODULE 6 — DETERMINISTIC EVALUATION & EXECUTION PROVIDER DTOs
// =============================================================================

export type ExecutionMode = 'MOCK' | 'LIVE' | 'UNAVAILABLE';

export type ExecutionJobStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'TIMEOUT'
  | 'COMPILE_ERROR'
  | 'MOCK_SIMULATED';

export type EvaluationAuthorityKind = 'DETERMINISTIC' | 'MOCK_SIMULATED';

export interface ScoringWeightsConfig {
  correctnessWeight: number;
  codeQualityWeight: number;
  efficiencyWeight: number;
}

export interface TopicPerformanceDto {
  topic: string;
  total: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  earnedMarks: number;
  maxMarks: number;
  accuracyPercent: number;
}

export interface McqQuestionEvaluationDto {
  questionId: string;
  orderIndex: number;
  title: string;
  topic: string;
  difficulty: QuestionDifficulty;
  marks: number;
  selectedOptionIndex: number | null;
  status: 'CORRECT' | 'INCORRECT' | 'UNANSWERED';
  isCorrect: boolean;
  earnedMarks: number;
  /** Present only for authorized recruiters/evaluators with question:secrets_read */
  correctOptionIndex?: number;
  explanation?: string;
}

export interface SanitizedTestCaseResultDto {
  orderIndex: number;
  visibility: 'VISIBLE' | 'HIDDEN';
  passed: boolean;
  weight: number;
  status: 'PASSED' | 'FAILED' | 'TIMEOUT' | 'COMPILE_ERROR' | 'RUNTIME_ERROR' | 'MOCK_SIMULATED';
  executionTimeMs: number | null;
  memoryKb: number | null;
  /** Populated only for VISIBLE tests or callers with explicit secret read permission */
  actualOutputPreview?: string;
  errorMessage?: string;
}

export interface CodingQuestionEvaluationDto {
  questionId: string;
  orderIndex: number;
  title: string;
  topic: string;
  difficulty: QuestionDifficulty;
  marks: number;
  submissionId: string | null;
  submissionVersion: number | null;
  language: string | null;
  executionMode: ExecutionMode;
  isMock: boolean;
  executionStatus: ExecutionJobStatus | 'AWAITING_EXECUTION' | 'NOT_SUBMITTED';
  passedTests: number;
  totalTests: number;
  passedWeight: number;
  totalWeight: number;
  correctnessScore: number | null;
  simulatedScorePreview: number | null;
  maxMarks: number;
  testCaseResults: SanitizedTestCaseResultDto[];
  warning?: string;
}

export interface AttemptEvaluationDto {
  id: string;
  attemptId: string;
  assessmentId: string;
  organizationId: string;
  candidateUserId: string;
  roundType: AssessmentRoundType;
  authority: EvaluationAuthorityKind;
  isMock: boolean;
  executionProvider: string | null;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  totalQuestions: number;
  scoreEarned: number | null;
  maxScore: number;
  accuracyPercent: number | null;
  answeredAccuracyPercent: number | null;
  simulatedScorePreview: number | null;
  scoringConfig: ScoringWeightsConfig;
  topicBreakdown: TopicPerformanceDto[];
  questionResults: Array<McqQuestionEvaluationDto | CodingQuestionEvaluationDto>;
  aiQualityStatus: 'NOT_CONFIGURED';
  aiQualityScore: null;
  aiEfficiencyScore: null;
  evaluatedAt: string;
  updatedAt: string;
}

export interface ExecutionProviderAuditEntry {
  id: string;
  name: string;
  apiAvailability: string;
  freeTierLimits: string;
  apiKeyRequired: boolean;
  termsAndCommercialUse: string;
  languages: string;
  limitsSummary: string;
  networkIsolation: string;
  outputLimits: string;
  securityModel: string;
  verdict: 'BLOCKED_NO_FREE_PROD' | 'REQUIRES_KEY_AND_AUDIT' | 'SELF_HOST_ONLY';
  notes: string;
}

export interface ExecutionProvidersStatusResponse {
  defaultMode: ExecutionMode;
  realProviderConfigured: boolean;
  mockAvailableInDev: boolean;
  inProcessExecutionAllowed: false;
  blockerSummary: string;
  supportedLanguages: Array<{
    id: string;
    label: string;
    runtimeHint: string;
  }>;
  securityRequirements: string[];
  auditMatrix: ExecutionProviderAuditEntry[];
}

export interface AssessmentEvaluationsListResponse {
  assessmentId: string;
  roundType: AssessmentRoundType;
  scoringConfig: ScoringWeightsConfig;
  executionStatus: {
    defaultMode: ExecutionMode;
    realProviderConfigured: boolean;
    mockAvailableInDev: boolean;
    blockerSummary: string;
  };
  attempts: Array<{
    attemptId: string;
    candidateUserId: string;
    candidateEmail: string;
    candidateDisplayName: string | null;
    attemptStatus: AttemptStatus;
    submittedAt: string | null;
    codingSubmissionCount: number;
    evaluation: AttemptEvaluationDto | null;
  }>;
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    requestId?: string;
  };
}

// =============================================================================
// MODULE 7 — GENERATIVE AI GATEWAY DTOs
// =============================================================================

export type AIModelWeightType = 'open-weight' | 'proprietary';
export type AIDraftStatus = 'DRAFT' | 'APPROVED' | 'DISCARDED';
export type AIAnalysisBasis = 'STATIC_SOURCE_ONLY' | 'EXECUTION_EVIDENCE';
export type AIReportType = 'CANDIDATE_FEEDBACK' | 'RECRUITER_REPORT';

export interface AIModelCatalogDto {
  provider: 'groq' | 'gemini';
  modelId: string;
  displayName: string;
  weightType: AIModelWeightType;
  license: string;
  contextWindow: string;
  freeTierStatus: 'active' | 'limited-or-enterprise' | 'optional-proprietary';
  rateLimitNotes: string;
  structuredOutputSupport: boolean;
  notes: string;
}

export interface AIGatewayStatusResponse {
  primaryProvider: 'groq' | 'gemini';
  liveCallsEnabled: boolean;
  providers: AIProviderStatus[];
  modelCatalog: AIModelCatalogDto[];
}

export interface AIUsageSummaryDto {
  totalRequests: number;
  cacheHits: number;
  errorCount: number;
  rateLimitedCount: number;
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  byProvider: Array<{
    provider: string;
    modelType: AIModelWeightType;
    requests: number;
    totalTokens: number;
  }>;
  recentLogs: Array<{
    id: string;
    provider: string;
    modelId: string;
    modelType: AIModelWeightType;
    taskType: string;
    cacheHit: boolean;
    status: string;
    totalTokens: number | null;
    latencyMs: number;
    errorCode: string | null;
    createdAt: string;
  }>;
}

export interface AIQuestionDraftDto {
  id: string;
  organizationId: string;
  roundType: AssessmentRoundType;
  status: AIDraftStatus;
  provider: string;
  modelId: string;
  modelType: AIModelWeightType;
  modelLicense: string;
  requestParams: Record<string, unknown>;
  generatedPayload: Record<string, unknown>;
  approvedQuestionId: string | null;
  reviewerNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AICodeAnalysisDto {
  id: string;
  attemptId: string;
  submissionId: string | null;
  questionId: string | null;
  analysisBasis: AIAnalysisBasis;
  provider: string;
  modelId: string;
  modelType: AIModelWeightType;
  codeAnalysis: {
    summary: string;
    readability: string;
    maintainability: string;
    modularityAndNaming: string;
    errorHandling: string;
    algorithmicApproach: string;
    potentialEdgeCases: string[];
    possibleInefficiencies: string[];
    evidenceNote: string;
  };
  complexityAnalysis: {
    estimatedTimeComplexity: string;
    estimatedSpaceComplexity: string;
    explanation: string;
    optimizationSuggestions: string[];
    confidence: 'LOW' | 'MEDIUM' | 'HIGH';
    uncertaintyNotes: string;
  };
  createdAt: string;
}

export interface AIReportDto {
  id: string;
  attemptId: string;
  reportType: AIReportType;
  deterministicSnapshot: Record<string, unknown>;
  aiNarrative: Record<string, unknown>;
  provider: string;
  modelId: string;
  modelType: AIModelWeightType;
  createdAt: string;
}

// =============================================================================
// MODULE 8 — RECRUITER ANALYTICS & CANDIDATE REPORT DTOs
// =============================================================================

export interface ScoreDistributionBucketDto {
  label: string;
  minPercent: number;
  maxPercent: number;
  count: number;
}

export interface AnalyticsTopicSummaryDto {
  topic: string;
  totalQuestions: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  accuracyPercent: number;
}

export interface AnalyticsAssessmentRowDto {
  assessmentId: string;
  title: string;
  type: AssessmentRoundType;
  status: AssessmentStatus;
  invitationsSent: number;
  invitationsAccepted: number;
  attemptsStarted: number;
  attemptsCompleted: number;
  completionRatePercent: number;
  evaluatedCount: number;
  averageScorePercent: number | null;
  mockOnlyCount: number;
}

export interface OrganizationAnalyticsResponse {
  generatedAt: string;
  dataAuthority: 'DATABASE_LIVE';
  overview: {
    totalAssessments: number;
    publishedAssessments: number;
    draftAssessments: number;
    archivedAssessments: number;
    codingAssessments: number;
    mcqAssessments: number;
    totalInvitations: number;
    acceptedInvitations: number;
    revokedInvitations: number;
    pendingInvitations: number;
    totalAttempts: number;
    activeAttempts: number;
    completedAttempts: number;
    expiredAttempts: number;
    participationRatePercent: number;
    completionRatePercent: number;
  };
  scoreDistribution: ScoreDistributionBucketDto[];
  codingSummary: {
    totalAssessments: number;
    totalAttempts: number;
    completedAttempts: number;
    totalSubmissions: number;
    liveEvaluatedCount: number;
    mockEvaluatedCount: number;
    awaitingEvaluationCount: number;
    averageLiveScorePercent: number | null;
  };
  mcqSummary: {
    totalAssessments: number;
    totalAttempts: number;
    completedAttempts: number;
    deterministicEvaluatedCount: number;
    averageScorePercent: number | null;
    averageAccuracyPercent: number | null;
  };
  topicPerformance: AnalyticsTopicSummaryDto[];
  assessments: AnalyticsAssessmentRowDto[];
}

export interface CandidateFullReportResponse {
  attemptId: string;
  assessmentTitle: string;
  organizationName: string;
  roundType: AssessmentRoundType;
  attemptStatus: AttemptStatus;
  submittedAt: string | null;
  /** Strictly deterministic (or explicitly labeled MOCK/UNAVAILABLE) */
  evaluation: AttemptEvaluationDto | null;
  /** Candidate-safe qualitative code quality observations & complexity estimates */
  codeAnalyses: Array<{
    id: string;
    analysisBasis: AIAnalysisBasis;
    provider: string;
    modelId: string;
    modelType: AIModelWeightType;
    summary: string;
    readability: string;
    maintainability: string;
    modularityAndNaming: string;
    errorHandling: string;
    algorithmicApproach: string;
    potentialEdgeCases: string[];
    possibleInefficiencies: string[];
    evidenceNote: string;
    estimatedTimeComplexity: string;
    estimatedSpaceComplexity: string;
    complexityExplanation: string;
    optimizationSuggestions: string[];
    confidence: 'LOW' | 'MEDIUM' | 'HIGH';
    uncertaintyNotes: string;
    createdAt: string;
  }>;
  /** Candidate-facing AI feedback ONLY — never exposes recruiter-only reports */
  aiFeedback: {
    id: string;
    provider: string;
    modelId: string;
    modelType: AIModelWeightType;
    summary: string;
    strengths: string[];
    areasToPractice: string[];
    recommendedNextSteps: string[];
    evidenceDisclaimer: string;
    createdAt: string;
  } | null;
}
