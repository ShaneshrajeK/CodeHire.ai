# Development Guide

## Prerequisites

- Google AI Studio Build Mode (primary environment) or Node.js 22+
- Access to the AI Studio project with Cloud SQL and Firebase Auth configured

## Running in AI Studio

AI Studio manages the dev server automatically on port `3000`. The `dev` script runs `tsx server.ts`, mounting Vite in middleware mode alongside Express `/api/*` routes.

Do **not** launch duplicate dev servers inside the workspace shell.

## Verification Checklist After Changes

1. Run TypeScript checks:
   ```bash
   npm run typecheck
   ```
2. Run production build:
   ```bash
   npm run build
   ```
3. Verify `GET /api/health` returns HTTP `200` with `status: "ok"`.
4. Sign in with Google and verify `GET /api/auth/me` returns HTTP `200` with `persistence.synced: true`.

## ES Module Import Rules

- This repository uses `"type": "module"`.
- Always include explicit `.ts` extensions on relative imports in `server.ts`, `src/db/`, `src/middleware/`, and `src/server/`.
- Never use bare directory imports (e.g. `./src/db`).
- Never use `fs.readFileSync` or `require()` to load `firebase-applet-config.json`; use a static JSON import.

## Adding New Modules

Keep domain logic isolated under `src/server/modules/<domain>/` and define shared DTOs and Zod schemas under `src/shared/`. Register new API routers explicitly in `server.ts` before the `/api/*` 404 handler.

## GitHub Workflow

Commit after every completed module so the repository maintains a clean, recoverable history across Module 1, Module 2, and subsequent milestones.
