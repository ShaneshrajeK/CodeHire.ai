# Deployment & Account Limitations

Verified during Module 1 setup on project `herculian-myth-83zd3` (2026-12-26).

## Verified Capabilities

- **Cloud SQL Developer edition (PostgreSQL)**: Eligible (`isEligible: true`, `hasActiveBilling: true`, `isGhpEligible: true`). Provisioned in `asia-southeast1` as instance `ai-studio-9327a7a3`.
- **Firebase Authentication (Google Sign-In)**: Provisioned via AI Studio OAuth setup (`openid`, `email`, `profile`) with `firebase-applet-config.json` generated for `herculian-myth-83zd3`.
- **Backend Token Verification**: `adminAuth.verifyIdToken()` validates JWT signatures against Google's public certificates with zero IAM roles required.
- **Full-Stack Runtime**: Express + Vite middleware runs cleanly on port `3000`; production builds bundle frontend assets into `dist/` and serve them via `tsx server.ts`.

## Known Limitations & Boundaries

### 1. Google-Hosted (Starter Tier) Firebase Admin Restrictions
Operations requiring IAM roles — including server-side Firestore access, Auth user management (`getUser`, `createUser`, `setCustomUserClaims`), and token revocation checks (`verifyIdToken(token, true)`) — are **not** available on Google-hosted Starter Tier projects. Only stateless cryptographic `verifyIdToken(token)` is available unless the project is upgraded to a user-owned Cloud Billing project.

### 2. Cloud SQL Developer Edition Limits
- Maximum **2 Developer edition apps per project**.
- Scale-to-zero behavior introduces brief cold-start latency after idle periods.
- Always connect using discrete `SQL_*` Unix socket parameters (no `DATABASE_URL`).

### 3. Authentication Providers
- Only **Google Sign-In** is auto-provisioned through AI Studio.
- Email/password or additional providers require manual enablement in the Firebase Console.
- Use `signInWithPopup` (not `signInWithRedirect`) inside the AI Studio preview iframe.

### 4. AI Gateway & Code Execution Sandbox
- **Groq API** and **Gemini API** are intentionally unconfigured with zero live calls in Module 1. Verify current free-plan quotas, active model IDs, and model licenses before enabling in later modules.
- **Coding Round Execution Sandbox** is not yet implemented. Before accepting untrusted candidate code in later modules, a strictly zero-budget, isolated execution strategy with hard CPU/memory/network limits must be verified and approved.

### 5. GitHub & Publishing
- Use AI Studio's workspace **GitHub** and **Publish** actions to sync commits and deploy to Cloud Run when ready. No automated pushes or deployments were executed during Module 1.
