import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, Copy, Loader2, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { useToast } from './ToastContext.tsx';
import {
  buildShareableLink,
  isPrivatePreviewUrl,
  readInitialPublicAppUrl,
} from '../lib/appUrl.ts';
import {
  ALL_ORGANIZATION_ROLES,
  INVITABLE_ROLES_BY_ACTOR,
  ORGANIZATION_ROLE_LABELS,
  ORGANIZATION_TYPE_LABELS,
  hasRolePermission,
  type OrganizationRole,
  type OrganizationType,
} from '../shared/rbac.ts';
import type {
  ApiErrorResponse,
  AuditLogDto,
  CreatedInvitationResponse,
  OrganizationInvitationDto,
  OrganizationMemberDto,
  OrganizationSummaryDto,
  UserMembershipDto,
} from '../shared/types.ts';

type OrgTab = 'profile' | 'members' | 'invitations' | 'audit';

interface OrganizationPanelProps {
  membership: UserMembershipDto;
  currentUserId: string;
  isPlatformAdmin: boolean;
  onOrgUpdated: () => Promise<void>;
  onLeftOrg: () => Promise<void>;
  onOpenCreateOrg: () => void;
}

export function OrganizationPanel({
  membership,
  currentUserId,
  isPlatformAdmin,
  onOrgUpdated,
  onLeftOrg,
  onOpenCreateOrg,
}: OrganizationPanelProps) {
  const org = membership.organization;
  const role = membership.role;
  const { pushToast } = useToast();

  const canUpdateOrg = hasRolePermission(role, 'org:update', isPlatformAdmin);
  const canListMembers = hasRolePermission(role, 'member:list', isPlatformAdmin);
  const canUpdateRoles = hasRolePermission(role, 'member:update_role', isPlatformAdmin);
  const canRemoveMembers = hasRolePermission(role, 'member:remove', isPlatformAdmin);
  const canReadInvites = hasRolePermission(role, 'invitation:read', isPlatformAdmin);
  const canInvite = hasRolePermission(role, 'member:invite', isPlatformAdmin);
  const canReadAudit = hasRolePermission(role, 'audit:read', isPlatformAdmin);

  const [tab, setTab] = useState<OrgTab>('profile');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Profile form state
  const [orgName, setOrgName] = useState(org.name);
  const [orgType, setOrgType] = useState<OrganizationType>(org.type);
  const [orgDescription, setOrgDescription] = useState(org.description ?? '');
  const [orgWebsite, setOrgWebsite] = useState(org.website ?? '');
  const [savingOrg, setSavingOrg] = useState(false);

  // Members, invitations, audit state
  const [members, setMembers] = useState<OrganizationMemberDto[]>([]);
  const [invitations, setInvitations] = useState<OrganizationInvitationDto[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDto[]>([]);
  const [loadingTab, setLoadingTab] = useState(false);

  // Invite form state
  const invitableRoles = isPlatformAdmin
    ? ALL_ORGANIZATION_ROLES
    : INVITABLE_ROLES_BY_ACTOR[role];
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<OrganizationRole>(
    invitableRoles.includes('candidate') ? 'candidate' : invitableRoles[0] ?? 'candidate',
  );
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [issuedInvite, setIssuedInvite] = useState<CreatedInvitationResponse | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedOrgId, setCopiedOrgId] = useState(false);

  useEffect(() => {
    setOrgName(org.name);
    setOrgType(org.type);
    setOrgDescription(org.description ?? '');
    setOrgWebsite(org.website ?? '');
    setTab('profile');
    setIssuedInvite(null);
    setError(null);
    setNotice(null);
  }, [org.id, org.name, org.type, org.description, org.website]);

  const loadMembers = useCallback(async () => {
    if (!canListMembers) return;
    setLoadingTab(true);
    setError(null);
    try {
      const res = await authFetch(`/api/organizations/${org.id}/members`);
      const body = (await res.json()) as { members: OrganizationMemberDto[] } | ApiErrorResponse;
      if (!res.ok) throw new Error('error' in body ? body.error.message : 'Unable to load members.');
      setMembers((body as { members: OrganizationMemberDto[] }).members);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load members.');
    } finally {
      setLoadingTab(false);
    }
  }, [org.id, canListMembers]);

  const loadInvitations = useCallback(async () => {
    if (!canReadInvites) return;
    setLoadingTab(true);
    setError(null);
    try {
      const res = await authFetch(`/api/organizations/${org.id}/invitations`);
      const body = (await res.json()) as
        | { invitations: OrganizationInvitationDto[] }
        | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to load invitations.');
      }
      setInvitations((body as { invitations: OrganizationInvitationDto[] }).invitations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load invitations.');
    } finally {
      setLoadingTab(false);
    }
  }, [org.id, canReadInvites]);

  const loadAuditLogs = useCallback(async () => {
    if (!canReadAudit) return;
    setLoadingTab(true);
    setError(null);
    try {
      const res = await authFetch(`/api/organizations/${org.id}/audit-logs?limit=50`);
      const body = (await res.json()) as { logs: AuditLogDto[] } | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to load audit logs.');
      }
      setAuditLogs((body as { logs: AuditLogDto[] }).logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load audit logs.');
    } finally {
      setLoadingTab(false);
    }
  }, [org.id, canReadAudit]);

  useEffect(() => {
    if (tab === 'members') void loadMembers();
    if (tab === 'invitations') void loadInvitations();
    if (tab === 'audit') void loadAuditLogs();
  }, [tab, loadMembers, loadInvitations, loadAuditLogs]);

  const handleSaveOrg = async (e: FormEvent) => {
    e.preventDefault();
    setSavingOrg(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(`/api/organizations/${org.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: orgName.trim(),
          type: orgType,
          description: orgDescription.trim() || null,
          website: orgWebsite.trim() || null,
        }),
      });
      const body = (await res.json()) as
        | { organization: OrganizationSummaryDto }
        | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to update organization.');
      }
      await onOrgUpdated();
      setNotice('Organization profile saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update organization.');
    } finally {
      setSavingOrg(false);
    }
  };

  const handleRoleChange = async (membershipId: string, nextRole: OrganizationRole) => {
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(`/api/organizations/${org.id}/members/${membershipId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      const body = (await res.json()) as ApiErrorResponse | { membership: unknown };
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to update role.');
      }
      await loadMembers();
      await onOrgUpdated();
      setNotice('Member role updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update role.');
    }
  };

  const handleRemoveMember = async (member: OrganizationMemberDto) => {
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(`/api/organizations/${org.id}/members/${member.membershipId}`, {
        method: 'DELETE',
      });
      const body = (await res.json()) as ApiErrorResponse | { removed: boolean };
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to remove member.');
      }
      if (member.userId === currentUserId) {
        await onLeftOrg();
        return;
      }
      await loadMembers();
      setNotice(`Removed ${member.email} from ${org.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove member.');
    }
  };

  const handleCreateInvite = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setIssuedInvite(null);
    setCreatingInvite(true);
    try {
      const res = await authFetch(`/api/organizations/${org.id}/invitations`, {
        method: 'POST',
        body: JSON.stringify({
          email: inviteEmail.trim(),
          role: inviteRole,
          expiresInDays: 7,
        }),
      });
      const body = (await res.json()) as CreatedInvitationResponse | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to issue invitation.');
      }
      setIssuedInvite(body as CreatedInvitationResponse);
      setInviteEmail('');
      await loadInvitations();
      setNotice('Invitation created. Copy the token now — it will not be shown again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create invitation.');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevokeInvite = async (invitationId: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(`/api/organizations/${org.id}/invitations/${invitationId}`, {
        method: 'DELETE',
      });
      const body = (await res.json()) as ApiErrorResponse | { invitation: OrganizationInvitationDto };
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to revoke invitation.');
      }
      await loadInvitations();
      setNotice('Invitation revoked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke invitation.');
    }
  };

  const copyToken = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      setCopiedToken(true);
      window.setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      setCopiedToken(false);
    }
  };

  const copyInviteLink = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setCopiedLink(false);
    }
  };

  const copyOrgId = async () => {
    try {
      await navigator.clipboard.writeText(org.id);
      setCopiedOrgId(true);
      pushToast({ title: 'Organization UUID copied to clipboard', tone: 'success' });
      window.setTimeout(() => setCopiedOrgId(false), 1800);
    } catch {
      setCopiedOrgId(false);
      pushToast({ title: 'Unable to copy Organization UUID', tone: 'error' });
    }
  };

  const visibleTabs: { id: OrgTab; label: string }[] = [
    { id: 'profile', label: 'Profile' },
    ...(canListMembers ? [{ id: 'members' as const, label: 'Members' }] : []),
    ...(canReadInvites ? [{ id: 'invitations' as const, label: 'Invitations' }] : []),
    ...(canReadAudit ? [{ id: 'audit' as const, label: 'Audit log' }] : []),
  ];

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-[12px] font-medium text-ink-muted">
              {ORGANIZATION_TYPE_LABELS[org.type]} · {ORGANIZATION_ROLE_LABELS[role]}
            </p>
            <h1 className="text-[28px] md:text-[30px] font-semibold tracking-tight text-ink-primary leading-tight">
              {org.name}
            </h1>
            <p className="text-[12px] font-mono text-ink-muted">{org.slug}</p>
          </div>

          <button
            type="button"
            onClick={onOpenCreateOrg}
            className="self-start sm:self-auto h-[38px] px-3.5 text-[13px] font-medium rounded-md border border-border-subtle bg-surface hover:bg-surface-elevated hover:border-border-strong text-ink-primary cursor-pointer whitespace-nowrap transition-colors"
          >
            New organization
          </button>
        </div>

        {/* Understated underline tabs */}
        <div
          role="tablist"
          aria-label="Organization sections"
          className="flex flex-wrap items-center gap-1 border-b border-border-subtle"
        >
          {visibleTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`px-3.5 pb-2.5 pt-1.5 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap border-b-2 -mb-px ${
                tab === item.id
                  ? 'border-emerald-400 text-ink-primary'
                  : 'border-transparent text-ink-secondary hover:text-ink-primary hover:border-border-strong'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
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

      {tab === 'profile' && (
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <form
            onSubmit={handleSaveOrg}
            className="lg:col-span-2 hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-4"
          >
            <h2 className="text-[16px] font-semibold text-ink-primary">Organization profile</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="org-name" className="block text-[12px] font-medium text-ink-secondary">
                  Name
                </label>
                <input
                  id="org-name"
                  type="text"
                  required
                  disabled={!canUpdateOrg}
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className="w-full h-[38px] px-3 text-[13px] rounded-md border border-border-subtle bg-canvas text-ink-primary disabled:opacity-60"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="org-type" className="block text-[12px] font-medium text-ink-secondary">
                  Type
                </label>
                <select
                  id="org-type"
                  disabled={!canUpdateOrg}
                  value={orgType}
                  onChange={(e) => setOrgType(e.target.value as OrganizationType)}
                  className="w-full h-[38px] px-3 text-[13px] rounded-md border border-border-subtle bg-canvas text-ink-primary disabled:opacity-60"
                >
                  <option value="college">College / University</option>
                  <option value="company">Company</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="org-desc" className="block text-[12px] font-medium text-ink-secondary">
                Description
              </label>
              <textarea
                id="org-desc"
                rows={3}
                disabled={!canUpdateOrg}
                value={orgDescription}
                onChange={(e) => setOrgDescription(e.target.value)}
                placeholder="No description added yet"
                className="w-full px-3 py-2.5 text-[13px] rounded-md border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted disabled:opacity-60 resize-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="org-web" className="block text-[12px] font-medium text-ink-secondary">
                Website
              </label>
              <input
                id="org-web"
                type="url"
                disabled={!canUpdateOrg}
                value={orgWebsite}
                onChange={(e) => setOrgWebsite(e.target.value)}
                placeholder="https://example.org"
                className="w-full h-[38px] px-3 text-[13px] rounded-md border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted disabled:opacity-60"
              />
            </div>

            {canUpdateOrg ? (
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={savingOrg}
                  className="inline-flex items-center gap-2 h-[38px] px-4 text-[13px] font-medium rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer transition-colors"
                >
                  {savingOrg && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>Save changes</span>
                </button>
              </div>
            ) : (
              <p className="text-[12px] text-ink-muted pt-1">
                Only Organization Owners and Admins can modify organization details.
              </p>
            )}
          </form>

          <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-4">
            <h2 className="text-[16px] font-semibold text-ink-primary">Access boundaries</h2>
            <div className="divide-y divide-border-subtle text-[13px] text-ink-secondary">
              <div className="pb-3.5 space-y-1.5">
                <div className="text-[12px] font-medium text-ink-muted">Organization UUID</div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 min-w-0 font-mono text-[11px] text-ink-primary bg-canvas/70 border border-border-subtle rounded-md px-2.5 py-2 truncate">
                    {org.id}
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyOrgId()}
                    aria-label="Copy organization UUID"
                    title="Copy organization UUID"
                    className="h-[34px] w-[34px] shrink-0 rounded-md border border-border-subtle bg-canvas/70 hover:bg-surface-elevated hover:border-border-strong text-ink-secondary hover:text-ink-primary flex items-center justify-center cursor-pointer transition-colors"
                  >
                    {copiedOrgId ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
              <div className="py-3.5 space-y-1">
                <div className="text-[12px] font-medium text-ink-muted">Your assigned role</div>
                <div className="inline-flex items-center rounded border border-border-subtle bg-surface-elevated px-2.5 py-0.5 text-[12px] font-medium text-ink-primary">
                  {ORGANIZATION_ROLE_LABELS[role]}
                </div>
              </div>
              <div className="py-3.5 space-y-1">
                <div className="text-[12px] font-medium text-ink-muted">Data isolation</div>
                <div className="text-[12.5px] leading-relaxed">
                  Server middleware scopes every request to this organization and blocks cross-tenant
                  reads or mutations.
                </div>
              </div>
              <div className="pt-3.5 space-y-1">
                <div className="text-[12px] font-medium text-ink-muted">Assessment rounds</div>
                <div className="text-[12.5px] leading-relaxed">
                  AI Coding and MCQ rounds are active in this workspace.
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {tab === 'members' && canListMembers && (
        <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
          {loadingTab ? (
            <div className="p-8 text-xs text-ink-muted flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Loading members...</span>
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-ink-muted font-medium">
                  <th className="py-3 px-4">Member</th>
                  <th className="py-3 px-4">Email verification</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {members.map((member) => {
                  const isSelf = member.userId === currentUserId;
                  const canEditThisRole =
                    canUpdateRoles &&
                    (isPlatformAdmin || role === 'org_owner' || member.role !== 'org_owner');
                  const canDeleteThisMember =
                    isSelf ||
                    (canRemoveMembers &&
                      (isPlatformAdmin || role === 'org_owner' || member.role !== 'org_owner'));

                  return (
                    <tr
                      key={member.membershipId}
                      className="hover-row"
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-ink-primary">
                          {member.displayName || 'Unnamed user'}
                          {isSelf ? ' (you)' : ''}
                        </div>
                        <div className="text-ink-muted font-mono text-[11px]">{member.email}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={
                            member.emailVerified ? 'text-emerald-400' : 'text-amber-400'
                          }
                        >
                          {member.emailVerified ? 'Verified' : 'Pending'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {canEditThisRole ? (
                          <select
                            aria-label={`Role for ${member.email}`}
                            value={member.role}
                            onChange={(e) =>
                              void handleRoleChange(
                                member.membershipId,
                                e.target.value as OrganizationRole,
                              )
                            }
                            className="px-2.5 py-1.5 text-xs rounded border border-border-subtle bg-canvas text-ink-primary"
                          >
                            {ALL_ORGANIZATION_ROLES.filter(
                              (r) => isPlatformAdmin || role === 'org_owner' || r !== 'org_owner',
                            ).map((r) => (
                              <option key={r} value={r}>
                                {ORGANIZATION_ROLE_LABELS[r]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-ink-primary font-medium">
                            {ORGANIZATION_ROLE_LABELS[member.role]}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {canDeleteThisMember && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveMember(member)}
                            className="text-red-400 hover:text-red-300 font-medium cursor-pointer"
                          >
                            {isSelf ? 'Leave' : 'Remove'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      )}

      {tab === 'invitations' && canReadInvites && (
        <section className="space-y-6">
          {canInvite && invitableRoles.length > 0 && (
            <form
              onSubmit={handleCreateInvite}
              className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-4"
            >
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-ink-primary">Invite a member</h2>
                <p className="text-xs text-ink-secondary">
                  Only a SHA-256 hash of the generated token is saved in PostgreSQL. Share the
                  one-time token directly with the invitee.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-[1fr_220px_auto] gap-3">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="candidate@university.edu"
                  className="px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted"
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as OrganizationRole)}
                  className="px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
                >
                  {invitableRoles.map((r) => (
                    <option key={r} value={r}>
                      {ORGANIZATION_ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={creatingInvite}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  {creatingInvite && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  )}
                  <span>Create invite</span>
                </button>
              </div>

              {issuedInvite && (() => {
                const publicBaseUrl = readInitialPublicAppUrl();
                const inviteLink = buildShareableLink(publicBaseUrl, issuedInvite.acceptPath);
                const usesPrivatePreview = isPrivatePreviewUrl(publicBaseUrl);
                return (
                  <div className="rounded-md border border-accent/40 bg-canvas p-4 space-y-3">
                    {usesPrivatePreview && (
                      <div className="rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
                        <AlertTriangle
                          className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-300"
                          aria-hidden="true"
                        />
                        <span>
                          You are on a private preview URL (<code>ais-dev-</code>). Share or
                          publish the app before sending links, or share the raw token below for the
                          invitee to paste on their Profile page.
                        </span>
                      </div>
                    )}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-xs font-medium text-ink-primary">
                          Shareable link for {issuedInvite.invitation.email}
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyInviteLink(inviteLink)}
                          className="inline-flex items-center gap-1.5 text-xs text-accent hover:text-accent-hover cursor-pointer whitespace-nowrap"
                        >
                          {copiedLink ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{copiedLink ? 'Copied' : 'Copy link'}</span>
                        </button>
                      </div>
                      <div className="font-mono text-[11px] text-ink-secondary break-all">
                        {inviteLink}
                      </div>
                    </div>
                    <div className="border-t border-border-subtle pt-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-[11px] font-medium text-ink-secondary">
                          One-time token
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyToken(issuedInvite.token)}
                          className="inline-flex items-center gap-1.5 text-[11px] text-ink-secondary hover:text-ink-primary cursor-pointer whitespace-nowrap"
                        >
                          {copiedToken ? (
                            <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>{copiedToken ? 'Copied' : 'Copy token'}</span>
                        </button>
                      </div>
                      <div className="font-mono text-[11px] text-ink-muted break-all">
                        {issuedInvite.token}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </form>
          )}

          <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
            {loadingTab ? (
              <div className="p-8 text-xs text-ink-muted flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Loading invitations...</span>
              </div>
            ) : invitations.length === 0 ? (
              <div className="p-6 text-xs text-ink-muted">No invitations issued yet.</div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border-subtle text-ink-muted font-medium">
                    <th className="py-3 px-4">Invitee email</th>
                    <th className="py-3 px-4">Assigned role</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Expires</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {invitations.map((inv) => {
                    const canRevoke =
                      inv.status === 'pending' &&
                      (isPlatformAdmin ||
                        role === 'org_owner' ||
                        role === 'org_admin' ||
                        (role === 'recruiter' && inv.invitedByUserId === currentUserId));

                    return (
                      <tr key={inv.id} className="hover-row">
                        <td className="py-3 px-4 font-mono text-ink-primary">{inv.email}</td>
                        <td className="py-3 px-4 text-ink-secondary">
                          {ORGANIZATION_ROLE_LABELS[inv.role]}
                        </td>
                        <td className="py-3 px-4 capitalize text-ink-secondary">{inv.status}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-ink-muted">
                          {new Date(inv.expiresAt).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {canRevoke && (
                            <button
                              type="button"
                              onClick={() => void handleRevokeInvite(inv.id)}
                              className="inline-flex items-center gap-1 text-red-400 hover:text-red-300 font-medium cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Revoke</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {tab === 'audit' && canReadAudit && (
        <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
          {loadingTab ? (
            <div className="p-8 text-xs text-ink-muted flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Loading audit logs...</span>
            </div>
          ) : auditLogs.length === 0 ? (
            <div className="p-6 text-xs text-ink-muted">No audit events recorded yet.</div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-ink-muted font-medium">
                  <th className="py-3 px-4 whitespace-nowrap">Timestamp</th>
                  <th className="py-3 px-4 whitespace-nowrap">Action</th>
                  <th className="py-3 px-4 whitespace-nowrap">Actor</th>
                  <th className="py-3 px-4">Resource</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover-row">
                    <td className="py-3 px-4 font-mono tabular-nums text-ink-muted whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-mono text-ink-primary whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-3 px-4 text-ink-secondary whitespace-nowrap">
                      {log.actorEmail ?? 'System'}
                    </td>
                    <td className="py-3 px-4 text-ink-muted font-mono text-[11px]">
                      {log.resourceType}
                      {log.resourceId ? ` · ${log.resourceId}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
