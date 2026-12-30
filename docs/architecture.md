# CODEHIRE AI — Architecture Overview

CODEHIRE AI follows a **modular monolithic architecture** deployed as a single Node.js + React container on port `3000`. No microservices, message queues, Redis, vector databases, or separate Python runtimes are introduced.

## System Topology

```text
Browser (React 19 + TypeScript + Tailwind CSS)
  ├── Foundation Workspace Shell (Overview / Architecture / Modules / Configuration)
  ├── Firebase Auth Client SDK (Google Sign-In Popup, on-demand getIdToken())
  └── Fetch client attaching Authorization: Bearer <idToken>
            │
            ▼  HTTP / JSON (/api/*)
Node.js + Express Server (server.ts, Port 3000)
  ├── Request ID + Secret-Redacting Structured JSON Logger
  ├── Zod Environment Validation (src/server/config/env.ts)
  ├── Auth Middleware (adminAuth.verifyIdToken — zero IAM required)
  ├── Centralized Sanitized Error Handler (src/server/lib/errors.ts)
  ├── Implemented Foundation Routes:
  │     ├── GET /api/health  (readiness & config state, no eager DB probe)
  │     └── GET /api/auth/me (verified token + atomic PostgreSQL user upsert)
  └── Planned Domain Boundaries (src/server/modules/):
        ├── authentication  (foundation ready)
        ├── ai-gateway      (contract ready; no live calls in Module 1)
        ├── organizations   (planned)
        ├── assessments     (planned — AI Coding & MCQ only)
        ├── question-bank   (planned)
        ├── invitations     (planned)
        ├── attempts        (planned)
        ├── submissions     (planned)
        ├── execution       (planned — deterministic sandbox required)
        ├── evaluation      (planned — deterministic authority)
        ├── analytics       (planned)
        └── reporting       (planned)
            │
            ▼  Lazy pg.Pool (discrete SQL_* Unix socket)
Cloud SQL for PostgreSQL — Developer Edition (asia-southeast1)
  └── Drizzle ORM · Module 1 table: users
```

## Deterministic vs AI Separation

| Responsibility | Authority |
| --- | --- |
| MCQ correctness grading | Deterministic backend code |
| Coding test-case pass/fail results | Deterministic sandboxed execution |
| Objective numeric scores | Deterministic backend code |
| Measured runtime and memory | Deterministic execution telemetry |
| Draft question generation | LLM-assisted (human review required) |
| Code explanation & complexity estimation | LLM-assisted |
| Code quality & maintainability feedback | LLM-assisted |
| Qualitative performance evidence summary | LLM-assisted |

LLMs must never fabricate test execution output or override objective scores.

## Security Principles

- All privileged operations execute server-side.
- Firebase ID tokens are fetched on demand and verified cryptographically on every protected route; raw tokens are never stored in `localStorage`.
- Database errors are logged internally and re-thrown as sanitized generic messages preserving `{ cause }`.
- Structured logging automatically redacts keys matching `password`, `secret`, `apiKey`, `token`, `authorization`, and `cookie`.
- Correct MCQ answers, hidden coding test cases, and organization tenant boundaries will remain strictly server-side in upcoming modules.
