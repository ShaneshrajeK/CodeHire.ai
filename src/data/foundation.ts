import type { DomainModuleDescriptor, ZeroBudgetServiceEntry } from '../shared/types.ts';

export const ARCHITECTURE_DIAGRAM = `┌─────────────────────────────────────────────────────────────────────┐
│                  Browser (React 19 + TypeScript)                    │
│  ┌────────────────────┐  ┌──────────────────┐  ┌─────────────────┐  │
│  │ Foundation Shell   │  │ Firebase Auth    │  │ API Client      │  │
│  │ (4 Workspace Views)│  │ (Google Popup)   │  │ (Bearer Token)  │  │
│  └─────────┬──────────┘  └──────────────────┘  └────────┬────────┘  │
└────────────┼────────────────────────────────────────────┼───────────┘
             │ HTTP / JSON (/api/*)                       │
             ▼                                            ▼
┌─────────────────────────────────────────────────────────────────────┐
│          Node.js + Express Modular Monolith (Port 3000)             │
│  ┌──────────────┐  ┌───────────────────┐  ┌──────────────────────┐  │
│  │ Request ID   │  │ Auth Middleware   │  │ Sanitized Error &    │  │
│  │ & Zod Env    │  │ (verifyIdToken,   │  │ Secret-Safe Logger   │  │
│  └──────┬───────┘  │  zero IAM needed) │  └──────────────────────┘  │
│         │          └─────────┬─────────┘                            │
│         ▼                    ▼                                      │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │ Logical Domain Boundaries                                     │  │
│  │ Authentication · Organizations · Assessments · Question Bank  │  │
│  │ Invitations · Attempts · Submissions · Execution · Evaluation │  │
│  │ AI Gateway (Groq primary, Gemini optional) · Analytics        │  │
│  │ Reporting                                                     │  │
│  └──────────────────────────────┬────────────────────────────────┘  │
└─────────────────────────────────┼───────────────────────────────────┘
                                  │ Lazy pg.Pool (SQL_* Unix socket)
                                  ▼
┌─────────────────────────────────────────────────────────────────────┐
│      Cloud SQL for PostgreSQL — Developer Edition (asia-southeast1) │
│      Drizzle ORM · Version-controlled SQL migrations                │
│      Module 1 table: users (product tables deferred to next modules)│
└─────────────────────────────────────────────────────────────────────┘`;

export const CLIENT_MODULES_CATALOG: DomainModuleDescriptor[] = [
  {
    id: 'authentication',
    name: 'Authentication',
    layer: 'core',
    status: 'ready',
    authority: 'platform',
    summary: 'Firebase Auth (Email/Password, verification, recovery, Google) with zero-IAM server verification.',
    boundaries: ['Zero-IAM verifyIdToken on backend', 'On-demand getIdToken()', 'UUID user profile & onboarding'],
  },
  {
    id: 'organizations',
    name: 'Organizations',
    layer: 'core',
    status: 'ready',
    authority: 'platform',
    summary: 'Multi-tenant colleges and companies with RBAC, hashed invitations, and audit logs.',
    boundaries: ['Cross-org access blocked server-side', '6 enforced roles', 'Separate membership table'],
  },
  {
    id: 'assessments',
    name: 'Assessments',
    layer: 'assessment',
    status: 'ready',
    authority: 'platform',
    summary: 'Create, edit drafts, assign questions, preview, publish immutable snapshots, and archive.',
    boundaries: ['Strictly AI_CODING and MCQ only', 'Immutable published snapshots', 'Draft-only mutation guard'],
  },
  {
    id: 'question-bank',
    name: 'Question Bank',
    layer: 'assessment',
    status: 'ready',
    authority: 'hybrid',
    summary: 'Reusable coding and MCQ questions with isolated confidential answer keys and hidden tests.',
    boundaries: ['Answers stored in mcq_answer_keys', 'Hidden tests in coding_hidden_test_cases', 'Delete blocked when assigned'],
  },
  {
    id: 'invitations',
    name: 'Invitations',
    layer: 'assessment',
    status: 'ready',
    authority: 'platform',
    summary: 'Single and bulk hashed candidate invitation links with zero-cost manual sharing.',
    boundaries: ['256-bit random tokens', 'SHA-256 hash stored only', 'Email-bound & single-use'],
  },
  {
    id: 'attempts',
    name: 'Attempts',
    layer: 'assessment',
    status: 'ready',
    authority: 'platform',
    summary: 'Server-authoritative attempt lifecycle with schedule checks, expiry, and lock states.',
    boundaries: ['Client timer is display-only', 'Late submissions rejected', 'Unique per candidate/test'],
  },
  {
    id: 'submissions',
    name: 'Submissions',
    layer: 'execution',
    status: 'ready',
    authority: 'platform',
    summary: 'Autosaved coding drafts, versioned code snapshots, and saved MCQ choices.',
    boundaries: ['Awaiting evaluation label', 'Owner + expiry checks', 'Zod payload bounds'],
  },
  {
    id: 'execution',
    name: 'Execution',
    layer: 'execution',
    status: 'foundation',
    authority: 'deterministic',
    summary: 'Adapter boundary + MockExecutionProvider; no live zero-cost sandbox enabled yet.',
    boundaries: ['No in-process code execution', 'MOCK outputs explicitly labeled', 'Blocker audit recorded'],
  },
  {
    id: 'evaluation',
    name: 'Evaluation',
    layer: 'execution',
    status: 'ready',
    authority: 'deterministic',
    summary: 'Objective MCQ scoring with topic breakdowns and configurable coding score weights.',
    boundaries: ['Deterministic authority', 'LLMs cannot override scores', 'Auditable breakdowns'],
  },
  {
    id: 'ai-gateway',
    name: 'AI Gateway',
    layer: 'intelligence',
    status: 'ready',
    authority: 'llm-assisted',
    summary: 'Provider-agnostic LLM gateway for Groq open-weight models and optional proprietary Gemini.',
    boundaries: ['Zod-validated structured outputs', 'Human review before bank entry', 'Never overrides deterministic scores'],
  },
  {
    id: 'analytics',
    name: 'Analytics',
    layer: 'insights',
    status: 'ready',
    authority: 'deterministic',
    summary: 'Live database-computed invitation, completion, score distribution, and topic summaries.',
    boundaries: ['Organization-isolated queries', 'Authoritative scores only', 'No synthetic KPIs'],
  },
  {
    id: 'reporting',
    name: 'Reporting',
    layer: 'insights',
    status: 'ready',
    authority: 'hybrid',
    summary: 'Candidate and recruiter reports separating deterministic results from AI commentary.',
    boundaries: ['Clear source labeling', 'Recruiter reports hidden from candidates', 'No leaked secrets'],
  },
];

export const CLIENT_ZERO_BUDGET_MATRIX: ZeroBudgetServiceEntry[] = [
  {
    capability: 'Database',
    service: 'Cloud SQL Developer Edition (PostgreSQL)',
    tier: 'Developer Edition (asia-southeast1)',
    billingRequired: 'Eligible AI Studio project (verified)',
    quotaNotes: 'Scale-to-zero; maximum 2 apps per project.',
    exhaustionBehavior: 'Blocks extra apps or throttles idle proxy bursts.',
    fallbackPath: 'Firebase Firestore Enterprise free tier (single-DB fallback).',
  },
  {
    capability: 'Authentication',
    service: 'Firebase Authentication (Google Sign-In)',
    tier: 'Free identity tier',
    billingRequired: 'No payment required',
    quotaNotes: 'verifyIdToken() checks public certs with zero IAM roles.',
    exhaustionBehavior: 'Rate limits on anomalous sign-in bursts.',
    fallbackPath: 'Manual provider enablement in Firebase Console.',
  },
  {
    capability: 'Primary AI',
    service: 'Groq API (Open-Weight Models)',
    tier: 'Free tier (unconfigured in Module 1)',
    billingRequired: 'No payment required',
    quotaNotes: 'Verify live quota and model license before enabling.',
    exhaustionBehavior: 'HTTP 429 rate-limit; deterministic grading unaffected.',
    fallbackPath: 'Optional Gemini if explicitly configured by developer.',
  },
  {
    capability: 'Optional AI',
    service: 'Gemini API',
    tier: 'Optional free tier via Secrets',
    billingRequired: 'Not mandatory',
    quotaNotes: 'Disabled cleanly when no key or model ID is configured.',
    exhaustionBehavior: 'Graceful skip without blocking core flows.',
    fallbackPath: 'Groq remains primary; core platform runs without LLMs.',
  },
  {
    capability: 'Hosting',
    service: 'Google AI Studio / Cloud Run',
    tier: 'Scale-to-zero managed container',
    billingRequired: 'Starter Tier eligible',
    quotaNotes: 'Cold starts after idle windows; no local server needed.',
    exhaustionBehavior: 'Idle sleep or quota throttling.',
    fallbackPath: 'Portable containerized Node.js application.',
  },
  {
    capability: 'Version Control',
    service: 'GitHub',
    tier: 'Free tier',
    billingRequired: 'No',
    quotaNotes: 'Recoverable commit history after every module.',
    exhaustionBehavior: 'N/A for source history.',
    fallbackPath: 'Standard Git remote portability.',
  },
];

export const DETERMINISTIC_TASKS = [
  'MCQ correctness grading',
  'Coding test-case execution results (pass/fail)',
  'Objective numeric assessment scores',
  'Measured runtime duration',
  'Measured memory usage (when available)',
];

export const LLM_ALLOWED_TASKS = [
  'Generate draft questions for human review',
  'Explain candidate code logic and trade-offs',
  'Estimate asymptotic time and space complexity',
  'Analyze code quality and edge cases',
  'Generate candidate feedback',
  'Summarize deterministic performance evidence',
];

export const ENV_TEMPLATE_KEYS = [
  { key: 'NODE_ENV', group: 'Runtime', required: 'Yes', note: 'development | production | test' },
  { key: 'PORT', group: 'Runtime', required: 'Yes', note: 'Port 3000 inside AI Studio' },
  { key: 'APP_URL', group: 'Runtime', required: 'Runtime', note: 'Injected hosted service URL' },
  { key: 'SQL_HOST', group: 'Database', required: 'Yes', note: 'Cloud SQL Unix socket directory' },
  { key: 'SQL_USER', group: 'Database', required: 'Yes', note: 'Runtime data read/write user' },
  { key: 'SQL_PASSWORD', group: 'Database', required: 'Yes', note: 'Managed secret (never commit)' },
  { key: 'SQL_DB_NAME', group: 'Database', required: 'Yes', note: 'Dev or production PostgreSQL database' },
  { key: 'SQL_ADMIN_USER', group: 'Migrations', required: 'Dev only', note: 'Used exclusively by Drizzle Kit' },
  { key: 'SQL_ADMIN_PASSWORD', group: 'Migrations', required: 'Dev only', note: 'Used exclusively by Drizzle Kit' },
  { key: 'AI_PRIMARY_PROVIDER', group: 'AI Gateway', required: 'No', note: 'Defaults to groq' },
  { key: 'GROQ_API_KEY', group: 'AI Gateway', required: 'No', note: 'Secret for open-weight model API' },
  { key: 'GROQ_MODEL_ID', group: 'AI Gateway', required: 'No', note: 'Must be verified before activation' },
  { key: 'GROQ_MODEL_LICENSE', group: 'AI Gateway', required: 'No', note: 'Explicit license record for model' },
  { key: 'GEMINI_API_KEY', group: 'AI Gateway', required: 'No', note: 'Optional Gemini API credential' },
  { key: 'GEMINI_MODEL_ID', group: 'AI Gateway', required: 'No', note: 'Optional verified Gemini model ID' },
  { key: 'GEMINI_MODEL_LICENSE', group: 'AI Gateway', required: 'No', note: 'Optional license / terms record' },
  { key: 'LOG_LEVEL', group: 'Logging', required: 'No', note: 'debug | info | warn | error' },
];
