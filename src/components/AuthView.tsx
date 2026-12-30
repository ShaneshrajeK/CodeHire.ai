import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, Hexagon, Loader2, Lock, Layers, ShieldCheck } from 'lucide-react';
import {
  formatFirebaseAuthError,
  registerWithEmail,
  requestPasswordReset,
  signInWithEmail,
  signInWithGoogle,
} from '../lib/firebase.ts';

type AuthMode = 'login' | 'register' | 'reset';

interface AuthViewProps {
  pendingInviteToken: string | null;
  pendingCandidateInviteToken?: string | null;
}

export function AuthView({
  pendingInviteToken,
  pendingCandidateInviteToken,
}: AuthViewProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    setShowPassword(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email.trim(), password);
      } else if (mode === 'register') {
        await registerWithEmail({
          email: email.trim(),
          password,
          displayName: displayName.trim(),
        });
        setNotice(
          'Account created. A verification link has been sent to your email address.',
        );
      } else {
        await requestPasswordReset(email.trim());
        setNotice(
          'If an account exists for that email, a password reset link has been sent.',
        );
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setNotice(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-transparent text-ink-primary flex flex-col">
      {/* Minimal top header */}
      <header className="h-16 px-6 md:px-10 border-b border-border-subtle bg-[#071021]/68 backdrop-blur-xl flex items-center justify-between gap-8">
        <span className="inline-flex items-center gap-2.5 font-display text-sm font-semibold tracking-tight text-ink-primary whitespace-nowrap shrink-0">
          <span
            aria-hidden="true"
            className="w-7 h-7 rounded-lg border border-emerald-400/35 bg-emerald-500/15 text-emerald-300 flex items-center justify-center shrink-0"
          >
            <Hexagon className="w-4 h-4" />
          </span>
          <span>
            CODEHIRE <span className="text-emerald-400">AI</span>
          </span>
        </span>
        <span className="text-xs text-ink-muted whitespace-nowrap shrink-0">
          AI Coding · MCQ Assessments
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center px-5 py-10 md:py-16">
        <div className="w-full max-w-[980px] grid grid-cols-1 lg:grid-cols-12 rounded-lg glass-panel overflow-hidden">
          {/* Left editorial brand column */}
          <div className="lg:col-span-6 p-8 lg:p-12 border-b lg:border-b-0 lg:border-r border-border-subtle flex flex-col justify-between gap-10 bg-[#071021]/55">
            <div className="space-y-5">
              <p className="text-xs font-medium text-emerald-400">
                Colleges · Universities · Companies
              </p>
              <h1 className="text-[28px] lg:text-[32px] font-semibold tracking-tight text-ink-primary leading-[1.18]">
                Technical assessments, built without the friction.
              </h1>
              <p className="text-sm leading-relaxed text-ink-secondary max-w-md">
                Create organizations, run AI Coding and MCQ rounds, verify results deterministically,
                and review tenant-isolated audit activity from one focused workspace.
              </p>
            </div>

            <div className="space-y-4 border-t border-border-subtle pt-6">
              <div className="flex items-start gap-3">
                <Layers className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-medium text-ink-primary">
                    Multi-organization workspaces
                  </div>
                  <div className="text-xs text-ink-muted mt-0.5">
                    Separate membership tables isolate colleges, companies, and candidate attempts.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-medium text-ink-primary">
                    Server-enforced RBAC & timing
                  </div>
                  <div className="text-xs text-ink-muted mt-0.5">
                    Hidden test cases, correct answers, and deadlines stay strictly server-side.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Lock className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-medium text-ink-primary">
                    On-demand Bearer ID tokens
                  </div>
                  <div className="text-xs text-ink-muted mt-0.5">
                    Every API request is verified against Firebase Auth before touching PostgreSQL.
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right auth form */}
          <div className="lg:col-span-6 p-8 lg:p-12 flex flex-col justify-center space-y-6 bg-[#0B1426]/45">
            <div className="space-y-1.5">
              <h2 className="text-xl font-semibold tracking-tight text-ink-primary">
                {mode === 'login' && 'Welcome back'}
                {mode === 'register' && 'Create your account'}
                {mode === 'reset' && 'Reset your password'}
              </h2>
              <p className="text-xs text-ink-secondary">
                {mode === 'login' && 'Sign in with Google or your email credentials to continue.'}
                {mode === 'register' && 'Register with email and verify your inbox to get started.'}
                {mode === 'reset' && 'Enter your account email to receive a password recovery link.'}
              </p>
            </div>

            {pendingInviteToken && (
              <div className="rounded-lg border border-accent/30 bg-accent/10 px-4 py-3 text-xs text-ink-primary">
                Organization invitation detected. Sign in or create an account to accept it.
              </div>
            )}

            {pendingCandidateInviteToken && (
              <div className="rounded-lg border border-accent/30 bg-accent/10 px-4 py-3 text-xs text-ink-primary">
                Assessment invitation detected. Sign in or register with the invited email address
                to access your assigned assessment.
              </div>
            )}

            <div
              role="tablist"
              aria-label="Authentication mode"
              className="grid grid-cols-3 gap-1 p-1 rounded-lg border border-border-subtle bg-canvas"
            >
              {(
                [
                  { id: 'login', label: 'Sign in' },
                  { id: 'register', label: 'Register' },
                  { id: 'reset', label: 'Recover' },
                ] as { id: AuthMode; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === tab.id}
                  onClick={() => switchMode(tab.id)}
                  className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    mode === tab.id
                      ? 'bg-surface-elevated text-ink-primary'
                      : 'text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs leading-relaxed text-red-300"
              >
                {error}
              </div>
            )}

            {notice && (
              <div
                role="status"
                className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs leading-relaxed text-emerald-300"
              >
                {notice}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div className="space-y-1.5">
                  <label htmlFor="auth-name" className="block text-xs font-medium text-ink-secondary">
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ada Lovelace"
                    className="w-full px-3.5 py-2.5 text-xs rounded-lg border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="auth-email" className="block text-xs font-medium text-ink-secondary">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@institution.edu"
                  className="w-full px-3.5 py-2.5 text-xs rounded-lg border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted"
                />
              </div>

              {mode !== 'reset' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('reset')}
                        className="text-[11px] font-medium text-ink-muted hover:text-accent cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter password'}
                      className="w-full px-3.5 py-2.5 pr-10 text-xs rounded-lg border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-ink-muted hover:text-ink-primary cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-accent hover:bg-accent-hover text-accent-ink transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {mode === 'login' && 'Sign in'}
                  {mode === 'register' && 'Create account'}
                  {mode === 'reset' && 'Send reset link'}
                </span>
              </button>
            </form>

            {mode !== 'reset' && (
              <>
                <div className="flex items-center gap-3 text-[11px] text-ink-muted">
                  <span className="flex-1 h-px bg-border-subtle" />
                  <span>or</span>
                  <span className="flex-1 h-px bg-border-subtle" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={googleLoading}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border border-border-subtle bg-canvas hover:bg-surface-elevated hover:border-border-strong text-ink-primary transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {googleLoading && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  )}
                  <span>Continue with Google</span>
                </button>
              </>
            )}

            {mode === 'reset' && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-xs font-medium text-ink-secondary hover:text-ink-primary cursor-pointer"
                >
                  Back to sign in
                </button>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
