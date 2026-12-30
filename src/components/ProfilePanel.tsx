import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { Loader2, MailCheck, RefreshCw } from 'lucide-react';
import {
  authFetch,
  formatFirebaseAuthError,
  refreshAuthSession,
  resendVerificationEmail,
} from '../lib/firebase.ts';
import { ORGANIZATION_ROLE_LABELS, ORGANIZATION_TYPE_LABELS } from '../shared/rbac.ts';
import type { ApiErrorResponse, UserMembershipDto, UserProfileDto } from '../shared/types.ts';

interface ProfilePanelProps {
  firebaseUser: User;
  profile: UserProfileDto;
  memberships: UserMembershipDto[];
  initialInviteToken: string | null;
  onRefreshSession: (selectOrgId?: string) => Promise<void>;
  onSelectOrg: (orgId: string) => void;
}

export function ProfilePanel({
  firebaseUser,
  profile,
  memberships,
  initialInviteToken,
  onRefreshSession,
  onSelectOrg,
}: ProfilePanelProps) {
  const [displayName, setDisplayName] = useState(profile.displayName ?? '');
  const [saving, setSaving] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [inviteToken, setInviteToken] = useState(initialInviteToken ?? '');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const res = await authFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName: displayName.trim() }),
      });
      const body = (await res.json()) as { user: UserProfileDto } | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to save profile.');
      }
      await onRefreshSession();
      setNotice('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleResendVerification = async () => {
    setError(null);
    setNotice(null);
    setVerifyBusy(true);
    try {
      await resendVerificationEmail(firebaseUser);
      setNotice('Verification email sent. Open the link in your inbox, then click Refresh status.');
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleRefreshVerification = async () => {
    setError(null);
    setNotice(null);
    setVerifyBusy(true);
    try {
      await refreshAuthSession(firebaseUser);
      await onRefreshSession();
      setNotice(
        firebaseUser.emailVerified
          ? 'Email address verified.'
          : 'Verification is still pending. Please check your inbox.',
      );
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleAcceptInvite = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setInviteBusy(true);
    try {
      const res = await authFetch('/api/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token: inviteToken.trim() }),
      });
      const body = (await res.json()) as { organizationId: string } | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to accept invitation.');
      }
      const orgId = (body as { organizationId: string }).organizationId;
      setInviteToken('');
      await onRefreshSession(orgId);
      setNotice('Invitation accepted. Switched to the organization.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to accept invitation.');
    } finally {
      setInviteBusy(false);
    }
  };

  return (
    <div className="space-y-10">
      <section className="space-y-2 max-w-2xl">
        <p className="text-xs font-medium text-ink-muted">Identity and memberships</p>
        <h1 className="text-3xl font-semibold tracking-tight text-ink-primary">Account profile</h1>
        <p className="text-sm leading-relaxed text-ink-secondary">
          Manage your display name, verify your email address, review organization memberships, or
          accept an invitation token.
        </p>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300"
        >
          {notice}
        </div>
      )}

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <form
          onSubmit={handleSaveProfile}
          className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-5"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-ink-primary">Profile details</h2>
            <p className="text-xs text-ink-secondary">
              Changes sync immediately to PostgreSQL. Role flags are strictly server-controlled.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-name" className="block text-xs font-medium text-ink-secondary">
              Display name
            </label>
            <input
              id="profile-name"
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-border-subtle text-xs">
            <div>
              <div className="text-ink-muted">Email</div>
              <div className="text-ink-primary font-mono mt-0.5 truncate">{profile.email}</div>
            </div>
            <div>
              <div className="text-ink-muted">Platform role</div>
              <div className="text-ink-primary font-medium mt-0.5">
                {profile.isPlatformAdmin ? 'Platform Administrator' : 'Standard User'}
              </div>
            </div>
            <div className="sm:col-span-2">
              <div className="text-ink-muted">User UUID</div>
              <div className="text-ink-secondary font-mono text-[11px] mt-0.5 break-all">
                {profile.id}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              <span>Save profile</span>
            </button>
          </div>
        </form>

        <div className="space-y-6">
          <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-ink-primary">Email verification</h2>
              <p className="text-xs text-ink-secondary">
                Verified email is required before granting elevated platform privileges.
              </p>
            </div>
            <div className="text-xs">
              <span className="text-ink-muted">Current state · </span>
              <span
                className={
                  profile.emailVerified ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'
                }
              >
                {profile.emailVerified ? 'Verified' : 'Pending verification'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {!profile.emailVerified && (
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={verifyBusy}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-primary disabled:opacity-60 cursor-pointer"
                >
                  <MailCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Send verification email</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleRefreshVerification}
                disabled={verifyBusy}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-primary disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Refresh status</span>
              </button>
            </div>
          </div>

          <form
            onSubmit={handleAcceptInvite}
            className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-4"
          >
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-ink-primary">Accept invitation</h2>
              <p className="text-xs text-ink-secondary">
                Paste a token issued to {profile.email} to join another college or company.
              </p>
            </div>
            <input
              type="text"
              required
              minLength={32}
              value={inviteToken}
              onChange={(e) => setInviteToken(e.target.value)}
              placeholder="64-character invitation token"
              className="w-full px-3 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted"
            />
            <button
              type="submit"
              disabled={inviteBusy}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-border-subtle bg-surface-elevated hover:bg-surface-elevated text-ink-primary disabled:opacity-60 cursor-pointer"
            >
              {inviteBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              <span>Join organization</span>
            </button>
          </form>
        </div>
      </section>

      <section className="space-y-4 border-t border-border-subtle pt-8">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-ink-primary">Your organizations</h2>
          <p className="text-xs text-ink-secondary">
            Memberships are stored in a separate join table so you can hold different roles across
            multiple organizations.
          </p>
        </div>
        {memberships.length === 0 ? (
          <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 text-xs text-ink-muted">
            You do not belong to any organizations yet. Create one from the sidebar selector or
            accept an invitation above.
          </div>
        ) : (
          <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-ink-muted font-medium">
                  <th className="py-3 px-4">Organization</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Your role</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {memberships.map((m) => (
                  <tr key={m.membershipId} className="hover-row">
                    <td className="py-3 px-4">
                      <div className="font-medium text-ink-primary">{m.organization.name}</div>
                      <div className="text-ink-muted font-mono text-[11px]">{m.organization.slug}</div>
                    </td>
                    <td className="py-3 px-4 text-ink-secondary">
                      {ORGANIZATION_TYPE_LABELS[m.organization.type]}
                    </td>
                    <td className="py-3 px-4 text-ink-primary font-medium">
                      {ORGANIZATION_ROLE_LABELS[m.role]}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectOrg(m.organizationId)}
                        className="text-accent hover:text-accent-hover font-medium cursor-pointer"
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
