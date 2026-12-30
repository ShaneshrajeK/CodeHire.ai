# CODEHIRE AI

AI-powered technical assessment platform for colleges, universities, and companies, built on a strictly zero-budget cloud stack hosted via Google AI Studio / Cloud Run.

## Permanent Product Scope

CODEHIRE AI supports **exactly two assessment rounds**:

1. **AI Coding Round (`AI_CODING`)** — Monaco Editor workspace (Python, C++, Java, JavaScript) with debounced autosave, draft restoration, versioned submissions, execution provider adapter boundary, and AI static code/complexity analysis.
2. **MCQ Round (`MCQ`)** — 4-option single-select questions with review flags, answer persistence, isolated answer keys, and deterministic server-side scoring with topic breakdowns.

Permanently excluded capabilities:
- AI Interview Round
- Voice or video interviews
- Conversational interview agents
- Real-world engineering project rounds

## Modules Completed (Modules 1–8)

1. **Foundation** — React 19 + TypeScript + Tailwind v4 Dark IDE shell, Express 4 + Vite 8 modular monolith (port `3000`), Cloud SQL PostgreSQL (`asia-southeast1`), Drizzle ORM (lazy `pg.Pool`), Firebase Auth (`verifyIdToken`), Zod env validation, secret-redacting logger.
2. **Auth, Organizations & RBAC** — Multi-tenant colleges/companies, 6 enforced roles (`platform:admin`, `org_owner`, `org_admin`, `recruiter`, `evaluator`, `candidate`), SHA-256 hashed org invitations, immutable `audit_logs`.
3. **Assessments & Question Bank** — Draft/Published/Archived assessments, reusable coding & MCQ question bank, isolated confidential tables (`mcq_answer_keys`, `coding_hidden_test_cases`), immutable publish snapshots (`assessment_snapshots` + `assessment_snapshot_secrets`).
4. **Candidate Invitations & Attempts** — Single & bulk 256-bit hashed email-bound candidate invitations, copyable links (no paid email service), candidate dashboard, server-authoritative attempt lifecycle and timer enforcement.
5. **Candidate Coding & MCQ Workspaces** — Monaco Editor, 2.5s debounced autosave + local offline backup, draft restore, versioned submissions (`AWAITING_EVALUATION` when no live sandbox exists), MCQ mark-for-review.
6. **Deterministic Evaluation & Execution Provider** — Server-side MCQ scoring & topic breakdowns, configurable objective scoring weights, `CodeExecutionProvider` adapter (`MockExecutionProvider` dev/test only, `UnavailableExecutionProvider` fail-closed default).
7. **Generative AI Gateway & Open-Weight Models** — Provider-agnostic LLM Gateway (zero LangChain/LangGraph), primary **Groq** open-weight models (`openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`), strictly optional proprietary **Gemini** (`gemini-helium`), Zod + strict JSON schema validation, SHA-256 caching, token/usage logging, human-in-the-loop question draft queue, static vs execution-grounded code/complexity analysis, candidate feedback, and recruiter reports.
8. **Analytics, Security Audit, Testing & Deployment Docs** — Live PostgreSQL recruiter analytics (no synthetic KPIs; MOCK runs excluded from averages/distributions), comprehensive candidate report modal, iframe-safe HTTP security headers, full static/route/dependency audit, 48 passing unit tests, production build verified.

## Architecture & Database Schema (27 Tables)

All tables use UUID primary keys, foreign keys, unique constraints, and indexes across tenant/foreign/status columns (`src/db/schema.ts`):

- **Identity & Multi-Tenancy**: `users`, `organizations`, `organization_memberships`, `organization_invitations`, `audit_logs`
- **Assessments & Question Bank**: `assessments`, `questions`, `coding_question_details`, `coding_hidden_test_cases`, `mcq_options`, `mcq_answer_keys`, `assessment_questions`, `assessment_snapshots`, `assessment_snapshot_secrets`
- **Candidate Flow & Workspaces**: `candidate_invitations`, `assessment_attempts`, `coding_drafts`, `coding_submissions`, `mcq_answers`
- **Evaluation & Execution**: `assessment_scoring_configs`, `attempt_evaluations`, `coding_execution_jobs`
- **AI Gateway**: `ai_usage_logs`, `ai_response_cache`, `ai_question_drafts`, `ai_code_analyses`, `ai_reports`

## Environment Variables

Copy `.env.example` for local development. In Google AI Studio / Cloud Run, configure sensitive values exclusively through **Settings → Secrets**:

- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` (discrete Cloud SQL Unix socket parameters; never use `DATABASE_URL`)
- `AI_PRIMARY_PROVIDER` (`groq` default | `gemini`)
- `GROQ_API_KEY`, `GROQ_MODEL_ID`, `GROQ_MODEL_LICENSE`, `GROQ_REQUEST_TIMEOUT_MS` (required for live Groq open-weight calls)
- `GEMINI_API_KEY`, `GEMINI_MODEL_ID`, `GEMINI_MODEL_LICENSE`, `GEMINI_REQUEST_TIMEOUT_MS` (optional proprietary adapter)
- `AI_CACHE_TTL_SECONDS` (default `86400`)
- `PLATFORM_ADMIN_EMAILS` (optional comma-separated emails)

## Model Providers & Licenses

| Provider | Model ID | Type | License | Free-Tier Status |
|---|---|---|---|---|
| Groq (Primary) | `openai/gpt-oss-120b` | open-weight | Apache 2.0 | Active (~30 RPM / 1K RPD / 8K TPM — verify in Console) |
| Groq (Primary) | `openai/gpt-oss-20b` | open-weight | Apache 2.0 | Active (~30 RPM / 1K RPD / 8K TPM — verify in Console) |
| Groq (Primary) | `qwen/qwen3.8-27b` | open-weight | Qwen Open License (verify card) | Active (verify account tier in Console) |
| Groq (Reference) | `llama-3.3-70b-versatile` | open-weight | Llama 3.3 Community License | Limited / enterprise tier |
| Gemini (Optional) | `gemini-helium` | proprietary | Google Gemini API Terms | Optional managed adapter (`store: false`) |

## Known Limitations & Blockers

1. **Real Code Execution Sandbox (`BLOCKED`)**: No verified zero-cost production sandbox with SLA/isolation guarantees is enabled. Public Piston is whitelist-only for non-commercial education (since Feb 15, 2026), public Judge0 CE offers no SLA, and OnlineCompiler.io requires an API key plus privacy/SLA review. CODEHIRE AI fails closed to `UNAVAILABLE` (`AWAITING_EVALUATION`) in production and **never** runs untrusted candidate code inside Node.js. `MockExecutionProvider` is strictly labeled `MOCK` and limited to dev/test.
2. **Groq Live Calls Pending Secret**: Add `GROQ_API_KEY` (and optionally `GROQ_MODEL_ID`) in **Settings → Secrets** to enable live open-weight Groq inference.
3. **Transitive Dependency Advisories**: `bun audit --prod` flagged `dompurify@3.4.17` (transitive inside `@monaco-editor/react > monaco-editor`) and `esbuild@0.18.20` (transitive inside `drizzle-kit`, dev-only). Monitor upstream releases.
4. **Full Browser E2E**: Automated unit/logic tests (`48/48`) and unauthenticated HTTP smoke checks ran cleanly; interactive signed-in multi-user E2E flows (Google Sign-In popup + live email-bound invites) require manual verification in the deployed preview.

## Deployment (Google AI Studio Starter Tier)

1. Verify Cloud SQL (`ai-studio-9327a7a3`, region `asia-southeast1`) is healthy and schema is synced via Drizzle Kit (`npm run db:push` / platform schema action).
2. Confirm Firebase Authentication is active (no paid billing enabled).
3. Add `GROQ_API_KEY` (optional `GROQ_MODEL_ID`, `PLATFORM_ADMIN_EMAILS`) in **Settings → Secrets**.
4. Sync source code to GitHub via the AI Studio GitHub action.
5. Publish to Cloud Run via the AI Studio **Publish** panel (`npm run build`, server started via `npm run start`).

## Verification Commands

```bash
npm test            # 48 unit/integration/RBAC/analytics/AI tests
npm run lint        # TypeScript check (tsc --noEmit)
npm run build       # Vite production bundle
```

## Documentation Index

- [Architecture Overview](docs/architecture.md)
- [API Reference, Security Audit & Acceptance Report](docs/api-and-security-audit.md)
- [Technology Decision Record (ADR-001)](docs/adr-001-foundation-stack.md)
- [Database Setup Guide](docs/database-setup.md)
- [Development Guide](docs/development-guide.md)
- [Deployment & Account Limitations](docs/deployment-limitations.md)
