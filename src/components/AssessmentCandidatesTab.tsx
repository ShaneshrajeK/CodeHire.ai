import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, Copy, Loader2, RefreshCw, Send, Trash2, Users } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  buildShareableLink,
  isPrivatePreviewUrl,
  readInitialPublicAppUrl,
  savePublicAppUrl,
} from '../lib/appUrl.ts';
import type {
  ApiErrorResponse,
  AssessmentStatus,
  BulkCandidateInvitationResponse,
  CandidateInvitationDto,
  CreatedCandidateInvitationResult,
  RecruiterAttemptDto,
} from '../shared/types.ts';

interface AssessmentCandidatesTabProps {
  organizationId: string;
  assessmentId: string;
  assessmentStatus: AssessmentStatus;
  canInvite: boolean;
  canReadInvitations: boolean;
  canRevokeInvitations: boolean;
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function parseBulkEmails(raw: string): string[] {
  return raw
    .split(/[\n,;]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
}


export function AssessmentCandidatesTab({
  organizationId,
  assessmentId,
  assessmentStatus,
  canInvite,
  canReadInvitations,
  canRevokeInvitations,
}: AssessmentCandidatesTabProps) {
  const [invitations, setInvitations] = useState<CandidateInvitationDto[]>([]);
  const [attempts, setAttempts] = useState<RecruiterAttemptDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [inviteMode, setInviteMode] = useState<'single' | 'bulk'>('single');
  const [singleEmail, setSingleEmail] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [expiresInDays, setExpiresInDays] = useState(7);
  const [submitting, setSubmitting] = useState(false);

  const [publicBaseUrl, setPublicBaseUrl] = useState<string>(() => readInitialPublicAppUrl());
  const [issuedLinks, setIssuedLinks] = useState<Array<{ email: string; acceptPath: string }>>([]);
  const [bulkSummary, setBulkSummary] = useState<BulkCandidateInvitationResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const linkUsesPrivatePreview = isPrivatePreviewUrl(publicBaseUrl);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const requests: Promise<void>[] = [];

      requests.push(
        authFetch(`/api/organizations/${organizationId}/assessments/${assessmentId}/attempts`).then(
          async (res) => {
            const body = (await res.json()) as { attempts: RecruiterAttemptDto[] } | ApiErrorResponse;
            if (!res.ok) {
              throw new Error('error' in body ? body.error.message : 'Unable to load attempts.');
            }
            setAttempts((body as { attempts: RecruiterAttemptDto[] }).attempts);
          },
        ),
      );

      if (canReadInvitations) {
        requests.push(
          authFetch(
            `/api/organizations/${organizationId}/assessments/${assessmentId}/invitations`,
          ).then(async (res) => {
            const body = (await res.json()) as
              | { invitations: CandidateInvitationDto[] }
              | ApiErrorResponse;
            if (!res.ok) {
              throw new Error(
                'error' in body ? body.error.message : 'Unable to load candidate invitations.',
              );
            }
            setInvitations((body as { invitations: CandidateInvitationDto[] }).invitations);
          }),
        );
      }

      await Promise.all(requests);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load candidate records.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, assessmentId, canReadInvitations]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const copyText = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 1800);
    } catch {
      setError('Clipboard copy failed. Select and copy the invitation link manually.');
    }
  };

  const handleSingleInvite = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    setBulkSummary(null);
    try {
      const res = await authFetch(
        `/api/organizations/${organizationId}/assessments/${assessmentId}/invitations`,
        {
          method: 'POST',
          body: JSON.stringify({
            email: singleEmail.trim().toLowerCase(),
            expiresInDays: Number(expiresInDays),
          }),
        },
      );
      const body = (await res.json()) as CreatedCandidateInvitationResult | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to create invitation.');
      }
      const created = body as CreatedCandidateInvitationResult;
      setIssuedLinks([
        {
          email: created.invitation.candidateEmail,
          acceptPath: created.acceptPath,
        },
      ]);
      setSingleEmail('');
      setNotice('Invitation created. Copy and share the single-use link below before leaving.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to invite candidate.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkInvite = async (e: FormEvent) => {
    e.preventDefault();
    const parsedEmails = parseBulkEmails(bulkText);
    if (parsedEmails.length === 0) {
      setError('Enter at least one candidate email address.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(
        `/api/organizations/${organizationId}/assessments/${assessmentId}/invitations/bulk`,
        {
          method: 'POST',
          body: JSON.stringify({
            emails: parsedEmails,
            expiresInDays: Number(expiresInDays),
          }),
        },
      );
      const body = (await res.json()) as BulkCandidateInvitationResponse | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to process bulk invitations.');
      }
      const data = body as BulkCandidateInvitationResponse;
      setBulkSummary(data);
      const createdLinks = data.results
        .filter((item) => item.outcome === 'created' && item.acceptPath)
        .map((item) => ({
          email: item.email,
          acceptPath: item.acceptPath!,
        }));
      setIssuedLinks(createdLinks);
      setBulkText('');
      setNotice(
        `Processed ${data.summary.requested} email(s): ${data.summary.created} invited, ${data.summary.skipped} skipped.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send bulk invitations.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (invitationId: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(
        `/api/organizations/${organizationId}/assessments/${assessmentId}/invitations/${invitationId}`,
        { method: 'DELETE' },
      );
      const body = (await res.json()) as ApiErrorResponse | { invitation: CandidateInvitationDto };
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to revoke invitation.');
      }
      setNotice('Pending invitation revoked.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke invitation.');
    }
  };

  const isPublished = assessmentStatus === 'PUBLISHED';

  return (
    <div className="space-y-6">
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

      {canInvite && (
        <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink-primary">Invite candidates</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Single-use hashed tokens generate copyable share links with no paid email service
                required.
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 rounded-md border border-border-subtle bg-canvas">
              <button
                type="button"
                onClick={() => setInviteMode('single')}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                  inviteMode === 'single'
                    ? 'bg-accent text-accent-ink'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                Single
              </button>
              <button
                type="button"
                onClick={() => setInviteMode('bulk')}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                  inviteMode === 'bulk'
                    ? 'bg-accent text-accent-ink'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                Bulk
              </button>
            </div>
          </div>

          {linkUsesPrivatePreview && (
            <div
              role="alert"
              className="rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-medium text-amber-100">
                  Private preview URL detected (others will see &ldquo;You don&rsquo;t have
                  access&rdquo;)
                </p>
                <p className="text-amber-200/90 leading-relaxed">
                  Share or publish the app first, then paste your public or shared app URL below so
                  candidate links open for everyone.
                </p>
              </div>
            </div>
          )}

          {isPublished && (
            <div className="space-y-1">
              <label
                htmlFor="cand-public-base-url"
                className="block text-[11px] font-medium text-ink-secondary"
              >
                Shareable link base URL (shared or published app URL)
              </label>
              <input
                id="cand-public-base-url"
                type="url"
                value={publicBaseUrl}
                onChange={(e) => {
                  const next = e.target.value;
                  setPublicBaseUrl(next);
                  savePublicAppUrl(next);
                }}
                placeholder="https://your-published-app.run.app"
                className="w-full px-3 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary"
              />
            </div>
          )}

          {!isPublished ? (
            <div className="rounded-md border border-border-subtle bg-canvas px-4 py-3 text-xs text-ink-secondary">
              This assessment is {assessmentStatus}. Publish an immutable snapshot before issuing
              candidate invitations.
            </div>
          ) : inviteMode === 'single' ? (
            <form onSubmit={handleSingleInvite} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-7 space-y-1">
                <label
                  htmlFor="cand-single-email"
                  className="block text-[11px] font-medium text-ink-secondary"
                >
                  Candidate email
                </label>
                <input
                  id="cand-single-email"
                  type="email"
                  required
                  value={singleEmail}
                  onChange={(e) => setSingleEmail(e.target.value)}
                  placeholder="candidate@university.edu"
                  className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
                />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label
                  htmlFor="cand-expiry-days"
                  className="block text-[11px] font-medium text-ink-secondary"
                >
                  Expires (days)
                </label>
                <input
                  id="cand-expiry-days"
                  type="number"
                  min={1}
                  max={30}
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md border border-border-subtle bg-canvas text-ink-primary"
                />
              </div>
              <div className="sm:col-span-3 flex items-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Generate link</span>
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleBulkInvite} className="space-y-3">
              <div className="space-y-1">
                <label
                  htmlFor="cand-bulk-emails"
                  className="block text-[11px] font-medium text-ink-secondary"
                >
                  Candidate emails (one per line, comma, or semicolon — max 100)
                </label>
                <textarea
                  id="cand-bulk-emails"
                  rows={4}
                  required
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={'alice@college.edu\nbob@college.edu, carol@company.com'}
                  className="w-full px-3 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary resize-y"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-ink-secondary">
                  <label htmlFor="cand-bulk-expiry">Expires in</label>
                  <input
                    id="cand-bulk-expiry"
                    type="number"
                    min={1}
                    max={30}
                    value={expiresInDays}
                    onChange={(e) => setExpiresInDays(Number(e.target.value))}
                    className="w-16 px-2 py-1 text-xs font-mono tabular-nums rounded border border-border-subtle bg-canvas text-ink-primary"
                  />
                  <span>days</span>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Create bulk invitations</span>
                </button>
              </div>
            </form>
          )}

          {issuedLinks.length > 0 && (
            <div className="border-t border-border-subtle pt-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-medium text-ink-primary">
                  Shareable invitation link{issuedLinks.length > 1 ? 's' : ''} (shown once — only
                  hashes are stored)
                </p>
                {issuedLinks.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        issuedLinks
                          .map(
                            (entry) =>
                              `${entry.email}\t${buildShareableLink(publicBaseUrl, entry.acceptPath)}`,
                          )
                          .join('\n'),
                        '__all__',
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-primary cursor-pointer"
                  >
                    {copiedKey === '__all__' ? (
                      <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>{copiedKey === '__all__' ? 'Copied all' : 'Copy all'}</span>
                  </button>
                )}
              </div>

              <div className="divide-y divide-border-subtle border border-border-subtle rounded-md bg-canvas">
                {issuedLinks.map((entry) => {
                  const fullUrl = buildShareableLink(publicBaseUrl, entry.acceptPath);
                  return (
                    <div
                      key={entry.acceptPath}
                      className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2 justify-between"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-ink-primary truncate">
                          {entry.email}
                        </div>
                        <div className="text-[11px] font-mono text-ink-muted truncate">
                          {fullUrl}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyText(fullUrl, entry.email)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-border-subtle bg-surface hover:bg-surface-elevated text-ink-primary shrink-0 cursor-pointer"
                      >
                        {copiedKey === entry.email ? (
                          <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>{copiedKey === entry.email ? 'Copied' : 'Copy link'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {bulkSummary && bulkSummary.results.some((r) => r.outcome !== 'created') && (
            <div className="space-y-1.5 text-[11px] text-ink-secondary">
              <div className="font-medium text-ink-primary">Skipped or invalid emails</div>
              <ul className="space-y-1 font-mono">
                {bulkSummary.results
                  .filter((r) => r.outcome !== 'created')
                  .map((r) => (
                    <li key={`${r.email}-${r.outcome}`} className="text-ink-muted">
                      {r.email} — {r.reason ?? r.outcome}
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {canReadInvitations && (
        <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
          <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-ink-primary">Invitations</h2>
              <p className="text-xs text-ink-muted font-mono tabular-nums mt-0.5">
                {invitations.length} total invitation{invitations.length === 1 ? '' : 's'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-secondary hover:text-ink-primary cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>

          {loading ? (
            <div className="p-6 text-xs text-ink-muted flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Loading invitations...</span>
            </div>
          ) : invitations.length === 0 ? (
            <div className="p-6 text-xs text-ink-muted">
              No candidate invitations issued for this assessment yet.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-ink-muted font-medium">
                  <th className="py-3 px-4">Candidate email</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Expires</th>
                  <th className="py-3 px-4">Accepted</th>
                  {canRevokeInvitations && <th className="py-3 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {invitations.map((inv) => (
                  <tr key={inv.id} className="hover-row">
                    <td className="py-3 px-4 font-medium text-ink-primary">{inv.candidateEmail}</td>
                    <td className="py-3 px-4 font-mono uppercase text-[11px] text-ink-secondary">
                      {inv.status}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-ink-muted">
                      {formatDateTime(inv.expiresAt)}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-ink-muted">
                      {formatDateTime(inv.acceptedAt)}
                    </td>
                    {canRevokeInvitations && (
                      <td className="py-3 px-4 text-right">
                        {inv.status === 'pending' ? (
                          <button
                            type="button"
                            onClick={() => void handleRevoke(inv.id)}
                            className="inline-flex items-center gap-1 text-red-400 hover:text-red-300 font-medium cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Revoke</span>
                          </button>
                        ) : (
                          <span className="text-ink-muted">—</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
        <div className="px-5 py-4 border-b border-border-subtle">
          <h2 className="text-sm font-semibold text-ink-primary">Candidate attempts</h2>
          <p className="text-xs text-ink-muted font-mono tabular-nums mt-0.5">
            {attempts.length} assigned · server-authoritative timing
          </p>
        </div>

        {loading ? (
          <div className="p-6 text-xs text-ink-muted flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>Loading attempts...</span>
          </div>
        ) : attempts.length === 0 ? (
          <div className="p-6 text-xs text-ink-muted">
            No candidates have accepted invitations yet.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border-subtle text-ink-muted font-medium">
                <th className="py-3 px-4">Candidate</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Started</th>
                <th className="py-3 px-4">Expires</th>
                <th className="py-3 px-4">Submitted</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {attempts.map((attempt) => (
                <tr key={attempt.id} className="hover-row">
                  <td className="py-3 px-4">
                    <div className="font-medium text-ink-primary">
                      {attempt.candidateDisplayName || attempt.candidateEmail}
                    </div>
                    {attempt.candidateDisplayName && (
                      <div className="text-[11px] text-ink-muted">{attempt.candidateEmail}</div>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-ink-secondary">
                    {attempt.status}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-ink-muted">
                    {formatDateTime(attempt.startedAt)}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-ink-muted">
                    {formatDateTime(attempt.expiresAt)}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-ink-muted">
                    {formatDateTime(attempt.submittedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
