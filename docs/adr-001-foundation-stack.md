# ADR-001: Module 1 Foundation Stack & Zero-Budget Evaluation

- **Status**: Accepted
- **Date**: 2026-12-26
- **Scope**: Module 1 — Foundation, Architecture, and Cloud Configuration

## Context

CODEHIRE AI must run entirely in the cloud on a strictly zero budget, support AI Coding and MCQ rounds only, keep all privileged logic server-side, and use AI Studio's native Node.js full-stack runtime without introducing unnecessary paid infrastructure.

## Decisions

1. **Frontend**: React 19, TypeScript, Tailwind CSS v4 (reusing AI Studio starter dependencies). Monaco Editor is deferred until the Coding Round module.
2. **Backend**: Node.js + Express + TypeScript (`tsx server.ts`) reusing the pre-installed `express` and `dotenv` packages, with `zod` for runtime validation.
3. **Database**: Cloud SQL for PostgreSQL Developer edition (`asia-southeast1`, instance `ai-studio-9327a7a3`) with Drizzle ORM (`drizzle-orm`, `drizzle-kit`, `pg`). Verified eligible via AI Studio's `CheckFeatureEligibility` check before provisioning.
4. **Authentication**: Firebase Authentication with Google Sign-In popup (`signInWithPopup`). Backend verifies tokens cryptographically via `firebase-admin/auth` `verifyIdToken()` initialized strictly with `projectId` (zero IAM permissions required).
5. **AI Gateway**: Provider-agnostic TypeScript interface with **Groq open-weight models** as primary and **Gemini API** as optional. No model IDs are hardcoded and no live calls are made in Module 1.

## Zero-Budget Policy Audit

| Service | Free / No Payment? | Billing Required? | Free Quota / Limits | Quota Exhaustion Behavior | Free Alternative / Fallback | Usage / Commercial Restrictions |
| --- | --- | --- | --- | --- | --- | --- |
| Cloud SQL Developer Edition (PostgreSQL) | Yes (verified eligible) | Managed via eligible AI Studio project | Scale-to-zero; max 2 apps per project | Blocks extra instances; throttles idle bursts | Firebase Firestore Enterprise free tier (single-DB fallback) | Developer edition limits; not for high-availability SLA workloads |
| Firebase Auth (Google Sign-In) | Yes | No | Free Spark identity tier | Burst rate limits | Firebase Console manual providers | Standard Google Identity terms |
| Groq API (Open-Weight Models) | Free developer tier | No | Live per-model RPM/TPM/daily limits | HTTP 429; degrade gracefully | Optional Gemini; core grading runs without LLM | Check each open-weight model's specific license (open-weight != open-source) |
| Gemini API (Optional) | Optional free tier | No (optional) | Rate limits vary by model | Skip cleanly when unconfigured/limited | Groq primary; platform works without LLM | Google AI Studio / Gemini API terms |
| AI Studio / Cloud Run Hosting | Starter Tier eligible | Managed Starter Tier | Cold starts after idle windows | Scale-to-zero sleep or throttling | Portable containerized Node.js app | Starter Tier IAM restrictions (see deployment docs) |
| GitHub | Yes | No | Unlimited standard repos | N/A for source history | Any Git remote | Standard GitHub TOS |

## Consequences

- Single-database policy enforced: Cloud SQL PostgreSQL is the sole database (Firestore is NOT provisioned).
- No microservices, Redis, Celery, Kafka, Kubernetes, LangChain, LangGraph, or vector databases.
- Every LLM model enabled in later modules must record its verified `modelId`, `license`, and `freeTierVerifiedAt` date.
