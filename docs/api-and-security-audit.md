# API Reference, Security Audit & Acceptance Report

## API Reference

All endpoints except `GET /api/health` require a verified Firebase ID token via `Authorization: Bearer <token>`.

### System & Auth
- `GET /api/health` — sanitized service status (no eager DB probe, no secrets)
- `GET /api/auth/me` — verified user profile & active organization memberships
- `PATCH /api/profile` — update safe user-owned profile fields
- `GET /api/platform/overview` — Platform Admin only

### Organizations & Invitations
- `GET /api/organizations` · `POST /api/organizations`
- `GET/PATCH /api/organizations/:orgId`
- `GET/POST /api/organizations/:orgId/members` · `PATCH/DELETE .../members/:membershipId`
- `GET/POST /api/organizations/:orgId/invitations` · `POST .../invitations/:id/revoke`
- `POST /api/invitations/accept`
- `GET /api/organizations/:orgId/audit-logs`

### Assessments & Question Bank
- `GET/POST /api/organizations/:orgId/questions` · `GET/PUT/DELETE .../questions/:questionId`
- `GET/POST /api/organizations/:orgId/assessments` · `GET/PUT .../assessments/:assessmentId`
- `PUT .../assessments/:assessmentId/questions` · `POST .../publish` · `POST .../archive`
- `GET .../assessments/:assessmentId/preview` (stripped candidate-safe preview)

### Candidate Invitations, Attempts & Workspaces
- `GET/POST /api/organizations/:orgId/assessments/:assessmentId/candidate-invitations` (single & `/bulk`)
- `POST .../candidate-invitations/:invitationId/revoke`
- `POST /api/candidate/invitations/accept`
- `GET /api/candidate/dashboard`
- `GET /api/candidate/attempts/:attemptId` · `POST .../start` · `POST .../submit`
- `GET /api/candidate/attempts/:attemptId/workspace`
- `PUT /api/candidate/attempts/:attemptId/coding-drafts` · `POST .../coding-submissions`
- `PUT /api/candidate/attempts/:attemptId/mcq-answers`
- `GET /api/candidate/attempts/:attemptId/evaluation` (stripped of keys/hidden tests)
- `GET /api/candidate/attempts/:attemptId/report` (deterministic + AI code/complexity + `CANDIDATE_FEEDBACK` only)

### Evaluation & Execution
- `GET /api/execution/providers`
- `GET /api/organizations/:orgId/assessments/:assessmentId/evaluations`
- `GET/PUT /api/organizations/:orgId/assessments/:assessmentId/scoring-config`
- `POST /api/organizations/:orgId/assessments/:assessmentId/attempts/:attemptId/evaluate`

### AI Gateway & Analytics
- `GET /api/ai/status`
- `GET /api/organizations/:orgId/ai/usage`
- `GET /api/organizations/:orgId/ai/drafts` · `POST .../drafts/:draftId/approve` · `POST .../drafts/:draftId/discard`
- `POST /api/organizations/:orgId/ai/questions/coding/generate`
- `POST /api/organizations/:orgId/ai/questions/mcq/generate`
- `GET /api/organizations/:orgId/ai/attempts/:attemptId/insights`
- `POST /api/organizations/:orgId/ai/attempts/:attemptId/code-analysis`
- `POST /api/organizations/:orgId/ai/attempts/:attemptId/candidate-feedback`
- `POST /api/organizations/:orgId/ai/attempts/:attemptId/recruiter-report`
- `GET /api/organizations/:orgId/analytics` (requires `evaluation:read`)

## Performance & Serverless Notes

- **Lazy Pool**: `src/db/index.ts` creates a single global `pg.Pool` (`max: 10`, `connectionTimeoutMillis: 15000`) with zero eager startup probes (`SELECT 1`), avoiding Cloud SQL Auth Proxy throttling on Cloud Run cold starts.
- **Database Indexes**: 27 tables verified in PostgreSQL with tenant, foreign key, status, and unique partial indexes (including duplicate active invitation prevention).
- **Autosave Efficiency**: Coding workspace debounces DB writes to 2.5s intervals (with local offline backup) and avoids per-keystroke queries.
- **LLM Quota Conservation**: SHA-256 keyed `ai_response_cache` with TTL prevents duplicate upstream LLM calls; concise system prompts cap token spend.
- **Zero Background Loops**: No persistent cron/polling workers keep Cloud Run awake.
