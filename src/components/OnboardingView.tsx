import { useState, type FormEvent } from 'react';
import { Hexagon, Loader2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { OrganizationType } from '../shared/rbac.ts';
import type { ApiErrorResponse, UserProfileDto } from '../shared/types.ts';

interface OnboardingViewProps {
  user: UserProfileDto;
  initialInviteToken: string | null;
  onComplete: (createdOrgId?: string) => Promise<void>;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function OnboardingView({
  user,
  initialInviteToken,
  onComplete,
}: OnboardingViewProps) {
  const [pathChoice, setPathChoice] = useState<'create' | 'invite'>(
    initialInviteToken ? 'invite' : 'create',
  );
  const [displayName, setDisplayName] = useState(user.displayName ?? '');
  const [orgName, setOrgName] = useState('');
  const [orgSlug, setOrgSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [orgType, setOrgType] = useState<OrganizationType>('college');
  const [inviteToken, setInviteToken] = useState(initialInviteToken ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOrgNameChange = (value: string) => {
    setOrgName(value);
    if (!slugTouched) {
      setOrgSlug(slugify(value));
    }
  };

  const finishProfile = async () => {
    const trimmedName = displayName.trim();
    const res = await authFetch('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        ...(trimmedName ? { displayName: trimmedName } : {}),
        onboardingCompleted: true,
      }),
    });
    if (!res.ok) {
      const body = (await res.json()) as ApiErrorResponse;
      throw new Error(body.error?.message ?? 'Failed to save profile.');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await finishProfile();

      if (pathChoice === 'create') {
        const res = await authFetch('/api/organizations', {
          method: 'POST',
          body: JSON.stringify({
            name: orgName.trim(),
            slug: orgSlug.trim().toLowerCase(),
            type: orgType,
          }),
        });
        const body = (await res.json()) as
          | { organization: { id: string } }
          | ApiErrorResponse;
        if (!res.ok) {
          throw new Error('error' in body ? body.error.message : 'Unable to create organization.');
        }
        await onComplete((body as { organization: { id: string } }).organization.id);
      } else {
        const res = await authFetch('/api/invitations/accept', {
          method: 'POST',
          body: JSON.stringify({ token: inviteToken.trim() }),
        });
        const body = (await res.json()) as
          | { organizationId: string }
          | ApiErrorResponse;
        if (!res.ok) {
          throw new Error('error' in body ? body.error.message : 'Unable to accept invitation.');
        }
        await onComplete((body as { organizationId: string }).organizationId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Onboarding failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSkip = async () => {
    setError(null);
    setLoading(true);
    try {
      await finishProfile();
      await onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to continue.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-transparent text-ink-primary flex flex-col">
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
        <span className="text-xs text-ink-muted truncate">{user.email}</span>
      </header>

      <main className="flex-1 flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-[560px] rounded-lg glass-panel p-8 space-y-6">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-emerald-400">Workspace onboarding</p>
            <h1 className="text-2xl font-semibold tracking-tight text-ink-primary">
              Set up your profile and organization
            </h1>
            <p className="text-xs leading-relaxed text-ink-secondary">
              Create your first college or company workspace, or join an existing organization with
              an invitation token. You can belong to multiple organizations at any time.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-md border border-border-subtle bg-canvas">
            <button
              type="button"
              onClick={() => {
                setPathChoice('create');
                setError(null);
              }}
              className={`py-2 text-xs font-medium rounded transition-colors cursor-pointer ${
                pathChoice === 'create'
                  ? 'bg-surface-elevated text-ink-primary'
                  : 'text-ink-muted hover:text-ink-primary'
              }`}
            >
              Create organization
            </button>
            <button
              type="button"
              onClick={() => {
                setPathChoice('invite');
                setError(null);
              }}
              className={`py-2 text-xs font-medium rounded transition-colors cursor-pointer ${
                pathChoice === 'invite'
                  ? 'bg-surface-elevated text-ink-primary'
                  : 'text-ink-muted hover:text-ink-primary'
              }`}
            >
              Accept invitation
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="onboard-name" className="block text-xs font-medium text-ink-secondary">
                Your display name
              </label>
              <input
                id="onboard-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your full name"
                className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted"
              />
            </div>

            {pathChoice === 'create' ? (
              <>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-ink-secondary">
                    Organization type
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'college', label: 'College / University' },
                        { id: 'company', label: 'Company' },
                      ] as { id: OrganizationType; label: string }[]
                    ).map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setOrgType(option.id)}
                        className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                          orgType === option.id
                            ? 'border-accent bg-accent/15 text-ink-primary'
                            : 'border-border-subtle bg-canvas text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="onboard-org-name"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    Organization name
                  </label>
                  <input
                    id="onboard-org-name"
                    type="text"
                    required
                    minLength={2}
                    value={orgName}
                    onChange={(e) => handleOrgNameChange(e.target.value)}
                    placeholder={
                      orgType === 'college' ? 'State Institute of Technology' : 'Northstar Systems'
                    }
                    className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="onboard-org-slug"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    Unique URL slug
                  </label>
                  <input
                    id="onboard-org-slug"
                    type="text"
                    required
                    minLength={2}
                    value={orgSlug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setOrgSlug(e.target.value.toLowerCase());
                    }}
                    placeholder="state-institute-of-tech"
                    className="w-full px-3 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted"
                  />
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                <label
                  htmlFor="onboard-token"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  Invitation token
                </label>
                <input
                  id="onboard-token"
                  type="text"
                  required
                  minLength={32}
                  value={inviteToken}
                  onChange={(e) => setInviteToken(e.target.value)}
                  placeholder="Paste the 64-character invitation token"
                  className="w-full px-3 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted"
                />
                <p className="text-[11px] text-ink-muted">
                  The invitation email must match your signed-in address ({user.email}).
                </p>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={handleSkip}
                disabled={loading}
                className="px-3 py-2 text-xs font-medium text-ink-secondary hover:text-ink-primary cursor-pointer"
              >
                Skip for now
              </button>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-accent hover:bg-accent-hover text-accent-ink transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>
                  {pathChoice === 'create' ? 'Create and continue' : 'Accept and continue'}
                </span>
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
