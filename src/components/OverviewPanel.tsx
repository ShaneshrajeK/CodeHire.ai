import { Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import type { User } from 'firebase/auth';
import { PERMANENTLY_EXCLUDED_ROUNDS } from '../shared/types.ts';
import type { AuthenticatedUserResponse, HealthResponse } from '../shared/types.ts';

interface OverviewPanelProps {
  user: User | null;
  healthData: HealthResponse | null;
  healthLoading: boolean;
  healthError: string | null;
  onCheckHealth: () => void;
  authCheckData: AuthenticatedUserResponse | null;
  authCheckLoading: boolean;
  authCheckError: string | null;
  onVerifyAuth: () => void;
  onSignIn: () => void;
}

export function OverviewPanel({
  user,
  healthData,
  healthLoading,
  healthError,
  onCheckHealth,
  authCheckData,
  authCheckLoading,
  authCheckError,
  onVerifyAuth,
  onSignIn,
}: OverviewPanelProps) {
  return (
    <div className="space-y-10">
      <section className="space-y-3 max-w-3xl">
        <p className="text-xs font-medium text-ink-muted">
          Module 1 · Foundation and Cloud Configuration
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-ink-primary leading-tight">
          CODEHIRE AI architectural baseline
        </h1>
        <p className="text-sm leading-relaxed text-ink-secondary max-w-2xl">
          Zero-budget modular monolith built with React, TypeScript, Node.js, Firebase Authentication,
          Cloud SQL PostgreSQL Developer edition, and Drizzle ORM. Product assessment features are
          intentionally deferred until this foundation is reviewed.
        </p>
      </section>

      <section className="hover-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] divide-y sm:divide-y-0 sm:divide-x divide-border-subtle">
        <div className="p-5 space-y-1.5">
          <div className="text-xs text-ink-muted">Assessment rounds</div>
          <div className="text-base font-semibold text-ink-primary">AI Coding and MCQ</div>
          <div className="text-xs text-ink-secondary font-mono tabular-nums">2 permanent rounds</div>
        </div>
        <div className="p-5 space-y-1.5">
          <div className="text-xs text-ink-muted">Primary database</div>
          <div className="text-base font-semibold text-ink-primary">PostgreSQL</div>
          <div className="text-xs text-ink-secondary">Cloud SQL · asia-southeast1</div>
        </div>
        <div className="p-5 space-y-1.5">
          <div className="text-xs text-ink-muted">Identity layer</div>
          <div className="text-base font-semibold text-ink-primary">Firebase Auth</div>
          <div className="text-xs text-ink-secondary">Google Sign-In · Zero-IAM verify</div>
        </div>
        <div className="p-5 space-y-1.5">
          <div className="text-xs text-ink-muted">AI inference policy</div>
          <div className="text-base font-semibold text-ink-primary">Groq primary</div>
          <div className="text-xs text-ink-secondary">Interface only · No live calls</div>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-ink-primary">Backend connectivity</h2>
                <p className="text-xs text-ink-secondary">
                  Calls GET /api/health to verify Express routing, runtime config, and sanitized service state.
                </p>
              </div>
              <button
                type="button"
                onClick={onCheckHealth}
                disabled={healthLoading}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink transition-colors duration-150 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
              >
                {healthLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Check backend</span>
              </button>
            </div>

            {healthError && (
              <div
                role="alert"
                className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300"
              >
                Backend check failed: {healthError}
              </div>
            )}

            {healthData ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-border-subtle pt-4 text-xs">
                  <div>
                    <div className="text-ink-muted">Server response</div>
                    <div className="text-emerald-400 font-medium mt-0.5">
                      Reachable · {healthData.environment}
                    </div>
                  </div>
                  <div>
                    <div className="text-ink-muted">Database config</div>
                    <div className="text-ink-primary font-medium mt-0.5">
                      {healthData.services.database.configured ? 'Configured' : 'Pending runtime env'}
                    </div>
                  </div>
                  <div>
                    <div className="text-ink-muted">Auth project</div>
                    <div className="text-ink-primary font-medium mt-0.5">
                      {healthData.services.auth.projectConfigured ? 'Configured' : 'Unconfigured'}
                    </div>
                  </div>
                  <div>
                    <div className="text-ink-muted">Node runtime</div>
                    <div className="text-ink-primary font-mono tabular-nums mt-0.5">
                      {healthData.runtime.nodeVersion} · :{healthData.runtime.port}
                    </div>
                  </div>
                </div>
                <pre className="rounded-md border border-border-subtle bg-canvas p-4 text-[11px] leading-relaxed font-mono text-ink-secondary overflow-x-auto max-h-52 tabular-nums">
                  {JSON.stringify(healthData, null, 2)}
                </pre>
              </div>
            ) : (
              !healthError && (
                <div className="border-t border-border-subtle pt-4 text-xs text-ink-muted">
                  No check executed in this session yet. Select Check backend to inspect live API output.
                </div>
              )
            )}
          </div>
        </div>

        <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-ink-primary">
                  Authenticated database sync
                </h2>
                <p className="text-xs text-ink-secondary">
                  Verifies a Firebase ID token on GET /api/auth/me and performs an atomic user upsert in PostgreSQL.
                </p>
              </div>
              {user ? (
                <button
                  type="button"
                  onClick={onVerifyAuth}
                  disabled={authCheckLoading}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-border-subtle bg-surface-elevated hover:bg-surface-elevated text-ink-primary transition-colors duration-150 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {authCheckLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Verify token</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-border-subtle bg-surface-elevated hover:bg-surface-elevated text-ink-primary transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Sign in</span>
                </button>
              )}
            </div>

            {authCheckError && (
              <div
                role="alert"
                className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300"
              >
                Verification failed: {authCheckError}
              </div>
            )}

            {authCheckData ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-border-subtle pt-4 text-xs">
                  <div>
                    <div className="text-ink-muted">Token verification</div>
                    <div className="text-emerald-400 font-medium mt-0.5">
                      Verified · firebase-id-token
                    </div>
                  </div>
                  <div>
                    <div className="text-ink-muted">PostgreSQL user row</div>
                    <div className="text-ink-primary font-mono tabular-nums mt-0.5">
                      ID {authCheckData.user.id} · Synced
                    </div>
                  </div>
                </div>
                <pre className="rounded-md border border-border-subtle bg-canvas p-4 text-[11px] leading-relaxed font-mono text-ink-secondary overflow-x-auto max-h-52 tabular-nums">
                  {JSON.stringify(authCheckData, null, 2)}
                </pre>
              </div>
            ) : (
              !authCheckError && (
                <div className="border-t border-border-subtle pt-4 text-xs text-ink-muted">
                  {user
                    ? `Signed in as ${user.email}. Select Verify token to confirm server-side JWT verification and PostgreSQL user linkage.`
                    : 'Sign in with Google to test cryptographic ID token verification and database user synchronization.'}
                </div>
              )
            )}
          </div>
        </div>
      </section>

      <section className="border-t border-border-subtle pt-8 grid grid-cols-1 md:grid-cols-2 gap-8">
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-ink-primary">Permanent product scope</h3>
          <p className="text-xs leading-relaxed text-ink-secondary">
            CODEHIRE AI serves colleges, universities, and companies through exactly two structured
            assessment rounds:
          </p>
          <ul className="space-y-2 text-xs text-ink-primary">
            <li className="border-b border-border-subtle pb-2 flex items-baseline justify-between gap-4">
              <span>01. AI Coding Round</span>
              <span className="text-ink-muted">Deterministic tests · Optional AI review</span>
            </li>
            <li className="pb-1 flex items-baseline justify-between gap-4">
              <span>02. MCQ Round</span>
              <span className="text-ink-muted">Server-only answer keys · Objective grading</span>
            </li>
          </ul>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-ink-primary">Permanently excluded capabilities</h3>
          <p className="text-xs leading-relaxed text-ink-secondary">
            The following assessment formats are explicitly out of scope and excluded from architecture
            and roadmap planning:
          </p>
          <ul className="space-y-2 text-xs text-ink-secondary">
            {PERMANENTLY_EXCLUDED_ROUNDS.map((item) => (
              <li key={item} className="border-b border-border-subtle last:border-b-0 pb-2 last:pb-0">
                {item}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
