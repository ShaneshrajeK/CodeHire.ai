# 💻 CODEHIRE AI

**CODEHIRE AI** is an AI-powered **technical assessment platform** built for colleges, universities, and companies on a strictly **zero-budget cloud stack** hosted via Google AI Studio / Cloud Run.  
It combines **React 19 + Monaco Editor**, **Express 4 + Vite 8**, **Cloud SQL PostgreSQL (Drizzle ORM)**, **Firebase Auth**, and a **provider-agnostic LLM Gateway** powered by open-weight **Groq** models (with optional **Gemini** support).  
The platform enforces **deterministic server-side scoring**, **multi-tenant RBAC**, and **fail-closed execution boundaries**.

---

## 🧠 System Architecture

```text
               ┌──────────────────────────────────────┐
               │       React 19 + Tailwind v4 UI      │
               │  • Dark IDE Shell & Monaco Editor    │
               │  • MCQ Workspace & Review Flags      │
               │  • Recruiter Analytics & Reports     │
               └──────────────────┬───────────────────┘
                                  │
                                  │ HTTPS / Firebase ID Token
                                  ▼
               ┌──────────────────────────────────────┐
               │    Express 4 + Vite 8 Monolith       │
               │  • Multi-Tenant RBAC (6 Roles)       │
               │  • Server-Authoritative Timer Engine │
               │  • Deterministic MCQ Scoring         │
               └──────────┬────────────────┬──────────┘
                          │                │
         Drizzle ORM      │                │   Provider-Agnostic
        (Unix Socket)     │                │      LLM Gateway
                          ▼                ▼
       ┌────────────────────────┐    ┌────────────────────────┐
       │ Cloud SQL PostgreSQL   │    │  AI & Execution Layer  │
       │ • 27 Normalized Tables │    │ • Groq (Open-Weight)   │
       │ • Isolated Secret Keys │    │ • Gemini (Optional)    │
       │ • Immutable Snapshots  │    │ • Execution Adapter    │
       │ • Audit & Usage Logs   │    │   (Fail-Closed Prod)   │
       └────────────────────────┘    └────────────────────────┘
```

---

## 🖼️ Project Screenshots

|               Candidate Coding Workspace               |              Recruiter Analytics Dashboard             |
| :----------------------------------------------------: | :----------------------------------------------------: |
| ![Coding Workspace](media/home.png) | ![Recruiter Dashboard](media/test_dashboard.png) |

---

## 🎯 Permanent Product Scope

CODEHIRE AI supports **exactly two assessment rounds**:

1. **AI Coding Round (`AI_CODING`)** — Monaco Editor workspace (Python, C++, Java, JavaScript) with 2.5s debounced autosave, offline draft restoration, versioned submissions, execution provider adapter boundary, and AI static code/complexity analysis.
2. **MCQ Round (`MCQ`)** — 4-option single-select questions with mark-for-review flags, answer persistence, isolated answer keys, and deterministic server-side scoring with topic breakdowns.

---

## 🧩 Modules Completed (Modules 1–8)

1. **Foundation** — React 19 + TypeScript + Tailwind v4 Dark IDE shell, Express 4 + Vite 8 modular monolith (port `3000`), Cloud SQL PostgreSQL (`asia-southeast1`), Drizzle ORM (lazy `pg.Pool`), Firebase Auth (`verifyIdToken`), Zod env validation, secret-redacting logger.
2. **Auth, Organizations & RBAC** — Multi-tenant colleges/companies, 6 enforced roles (`platform:admin`, `org_owner`, `org_admin`, `recruiter`, `evaluator`, `candidate`), SHA-256 hashed org invitations, immutable `audit_logs`.
3. **Assessments & Question Bank** — Draft/Published/Archived assessments, reusable coding & MCQ question bank, isolated confidential tables (`mcq_answer_keys`, `coding_hidden_test_cases`), immutable publish snapshots (`assessment_snapshots` + `assessment_snapshot_secrets`).
4. **Candidate Invitations & Attempts** — Single & bulk 256-bit hashed email-bound candidate invitations, copyable links (no paid email service), candidate dashboard, server-authoritative attempt lifecycle and timer enforcement.
5. **Candidate Coding & MCQ Workspaces** — Monaco Editor, 2.5s debounced autosave + local offline backup, draft restore, versioned submissions (`AWAITING_EVALUATION` when no live sandbox exists), MCQ mark-for-review.
6. **Deterministic Evaluation & Execution Provider** — Server-side MCQ scoring & topic breakdowns, configurable objective scoring weights, `CodeExecutionProvider` adapter (`MockExecutionProvider` dev/test only, `UnavailableExecutionProvider` fail-closed default).
7. **Generative AI Gateway & Open-Weight Models** — Provider-agnostic LLM Gateway (zero LangChain/LangGraph), primary **Groq** open-weight models (`openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`), optional **Gemini** (`gemini-helium`), Zod + strict JSON schema validation, SHA-256 caching, token/usage logging, human-in-the-loop question draft queue, static vs. execution-grounded analysis, candidate feedback, and recruiter reports.
8. **Analytics, Security Audit, Testing & Deployment Docs** — Live PostgreSQL recruiter analytics (no synthetic KPIs; `MOCK` runs excluded from averages/distributions), comprehensive candidate report modal, iframe-safe HTTP security headers, full static/route/dependency audit, 48 passing unit tests, verified production build.

---

## 🗄️ Database Schema (27 Tables)

All tables (`src/db/schema.ts`) use UUID primary keys, foreign keys, unique constraints, and indexes across tenant, foreign, and status columns:

* **Identity & Multi-Tenancy:** `users`, `organizations`, `organization_memberships`, `organization_invitations`, `audit_logs`
* **Assessments & Question Bank:** `assessments`, `questions`, `coding_question_details`, `coding_hidden_test_cases`, `mcq_options`, `mcq_answer_keys`, `assessment_questions`, `assessment_snapshots`, `assessment_snapshot_secrets`
* **Candidate Flow & Workspaces:** `candidate_invitations`, `assessment_attempts`, `coding_drafts`, `coding_submissions`, `mcq_answers`
* **Evaluation & Execution:** `assessment_scoring_configs`, `attempt_evaluations`, `coding_execution_jobs`
* **AI Gateway:** `ai_usage_logs`, `ai_response_cache`, `ai_question_drafts`, `ai_code_analyses`, `ai_reports`

---

## 🤖 Model Providers & Licenses

| Provider | Model ID | Type | License | Free-Tier Status |
| :--- | :--- | :--- | :--- | :--- |
| **Groq (Primary)** | `openai/gpt-oss-120b` | open-weight | Apache 2.0 | Active (~30 RPM / 1K RPD / 8K TPM — verify in Console) |
| **Groq (Primary)** | `openai/gpt-oss-20b` | open-weight | Apache 2.0 | Active (~30 RPM / 1K RPD / 8K TPM — verify in Console) |
| **Groq (Primary)** | `qwen/qwen3.8-27b` | open-weight | Qwen Open License (verify card) | Active (verify account tier in Console) |
| **Groq (Reference)** | `llama-3.3-70b-versatile` | open-weight | Llama 3.3 Community License | Limited / enterprise tier |
| **Gemini (Optional)** | `gemini-helium` | proprietary | Google Gemini API Terms | Optional managed adapter (`store: false`) |

---

## ⚙️ Installation & Local Setup

### 🧩 Prerequisites

#### 1️⃣ Clone the Repository

```bash
git clone [https://github.com/ShaneshrajeK/CodeHire.ai.git](https://github.com/ShaneshrajeK/CodeHire.ai.git)
cd CodeHire.ai
npm install
```

#### 2️⃣ Configure Environment Variables

Copy `.env.example` for local development. In Google AI Studio / Cloud Run, configure sensitive values exclusively through **Settings → Secrets**:

| Variable | Description |
| :--- | :--- |
| `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` | Discrete Cloud SQL Unix socket parameters (never use `DATABASE_URL`) |
| `AI_PRIMARY_PROVIDER` | Primary LLM provider (`groq` default \| `gemini`) |
| `GROQ_API_KEY`, `GROQ_MODEL_ID`, `GROQ_MODEL_LICENSE`, `GROQ_REQUEST_TIMEOUT_MS` | Required for live Groq open-weight inference |
| `GEMINI_API_KEY`, `GEMINI_MODEL_ID`, `GEMINI_MODEL_LICENSE`, `GEMINI_REQUEST_TIMEOUT_MS` | Optional proprietary Gemini adapter |
| `AI_CACHE_TTL_SECONDS` | AI response cache TTL (default `86400`) |
| `PLATFORM_ADMIN_EMAILS` | Optional comma-separated platform admin emails |

#### 3️⃣ Push Database Schema

```bash
npm run db:push
```

#### 4️⃣ Verification Commands

```bash
npm test            # 48 unit/integration/RBAC/analytics/AI tests
npm run lint        # TypeScript check (tsc --noEmit)
npm run build       # Vite production bundle
```

---

## 🚀 Deployment

### Step 1 — Verify Database & Schema
Confirm Cloud SQL (`ai-studio-9327a7a3`, region `asia-southeast1`) is healthy and synced via Drizzle Kit (`npm run db:push` or platform schema action).

### Step 2 — Verify Authentication
Confirm **Firebase Authentication** is active (no paid billing enabled).

### Step 3 — Configure Secrets
Add `GROQ_API_KEY` (and optionally `GROQ_MODEL_ID`, `PLATFORM_ADMIN_EMAILS`) in **Settings → Secrets**.

### Step 4 — Sync & Publish
Sync source code to GitHub via the AI Studio GitHub action, then publish to **Cloud Run** via the AI Studio **Publish** panel (`npm run build`, started via `npm run start`).

---

## 📚 Documentation Index

* [Architecture Overview](docs/architecture.md)
* [API Reference, Security Audit & Acceptance Report](docs/api-and-security-audit.md)
* [Technology Decision Record (ADR-001)](docs/adr-001-foundation-stack.md)
* [Database Setup Guide](docs/database-setup.md)
* [Development Guide](docs/development-guide.md)
* [Deployment & Account Limitations](docs/deployment-limitations.md)

---

## 👨‍💻 Developer

**Project Lead:** Shaneshraje Kadu  
**Institute:** IIT (BHU), Varanasi

---

## 📜 License

This project is released under the **MIT License**.

---

## 📬 Contact

📧 *[[shaneshraje@gmail.com](mailto:shaneshraje@gmail.com)]*  
🌐 GitHub: [@ShaneshrajeK](https://github.com/ShaneshrajeK)

---

> 🚀 *“Fair, deterministic, zero-budget technical hiring — CODEHIRE AI.”*
