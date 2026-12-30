import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  KeyRound,
  Loader2,
  Play,
  RefreshCw,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  ApiErrorResponse,
  CandidateAssessmentItemDto,
  CandidateDashboardResponse,
  CandidateFullReportResponse,
  CandidateWorkspaceResponse,
} from '../shared/types.ts';
import { CandidateReportModal } from './CandidateReportModal.tsx';
import { CodingWorkspace } from './CodingWorkspace.tsx';
import { McqWorkspace } from './McqWorkspace.tsx';

type DashboardTab = 'assigned' | 'available' | 'upcoming' | 'active' | 'completed';

interface CandidateDashboardPanelProps {
  initialInviteToken: string | null;
  onInviteAccepted: (organizationId: string) => Promise<void>;
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function CandidateDashboardPanel({
  initialInviteToken,
  onInviteAccepted,
}: CandidateDashboardPanelProps) {
  const [tab, setTab] = useState<DashboardTab>('assigned');
  const [dashboard, setDashboard] = useState<CandidateDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [inviteToken, setInviteToken] = useState(initialInviteToken ?? '');
  const [accepting, setAccepting] = useState(false);

  const [selectedAttemptId, setSelectedAttemptId] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<CandidateWorkspaceResponse | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());
  const [scoreModal, setScoreModal] = useState<{
    title: string;
    loading: boolean;
    report: CandidateFullReportResponse | null;
  } | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/candidate/dashboard');
      const body = (await res.json()) as CandidateDashboardResponse | ApiErrorResponse;
      if (!res.ok) {
        throw new Error(
          'error' in body ? body.error.message : 'Unable to load assigned assessments.',
        );
      }
      const data = body as CandidateDashboardResponse;
      setDashboard(data);
      setClockOffsetMs(Date.parse(data.serverTime) - Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load assigned assessments.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWorkspace = useCallback(async (attemptId: string) => {
    setWorkspaceLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/candidate/attempts/${attemptId}/workspace`);
      const body = (await res.json()) as CandidateWorkspaceResponse | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to load workspace.');
      }
      const data = body as CandidateWorkspaceResponse;
      setWorkspace(data);
      setClockOffsetMs(Date.parse(data.serverTime) - Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workspace.');
    } finally {
      setWorkspaceLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (selectedAttemptId) {
      void loadWorkspace(selectedAttemptId);
    } else {
      setWorkspace(null);
    }
  }, [selectedAttemptId, loadWorkspace]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  const handleAcceptInvite = async (e: FormEvent) => {
    e.preventDefault();
    const token = inviteToken.trim();
    if (!token) return;

    setAccepting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch('/api/candidate/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      const body = (await res.json()) as
        | { accepted: true; organizationId: string; attemptId: string }
        | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to accept invitation.');
      }
      const result = body as { accepted: true; organizationId: string; attemptId: string };
      setInviteToken('');
      setNotice('Assessment invitation accepted. It is now listed under your assigned assessments.');
      await onInviteAccepted(result.organizationId);
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to accept invitation.');
    } finally {
      setAccepting(false);
    }
  };

  const handleStartAttempt = async (attemptId: string) => {
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(`/api/candidate/attempts/${attemptId}/start`, {
        method: 'POST',
      });
      const body = (await res.json()) as
        | { attemptId: string; expiresAt: string; serverTime: string }
        | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to start assessment.');
      }
      setNotice('Attempt started. Timer is enforced by the server.');
      setSelectedAttemptId(attemptId);
      await loadDashboard();
      await loadWorkspace(attemptId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start assessment.');
    } finally {
      setActionBusy(false);
    }
  };

  const computeRemaining = (expiresAt: string | null): number | null => {
    if (!expiresAt) return null;
    const estimatedServerNow = nowTickMs + clockOffsetMs;
    return Math.max(0, Math.floor((Date.parse(expiresAt) - estimatedServerNow) / 1000));
  };

  const handleViewScore = async (item: CandidateAssessmentItemDto) => {
    setScoreModal({
      title: item.title,
      loading: true,
      report: null,
    });
    try {
      const res = await authFetch(`/api/candidate/attempts/${item.attemptId}/report`);
      const body = (await res.json()) as CandidateFullReportResponse | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to load report.');
      }
      setScoreModal({
        title: item.title,
        loading: false,
        report: body as CandidateFullReportResponse,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load candidate report.');
      setScoreModal(null);
    }
  };

  if (selectedAttemptId) {
    if (workspaceLoading || !workspace) {
      return (
        <div className="space-y-6">
          <button
            type="button"
            onClick={() => setSelectedAttemptId(null)}
            className="inline-flex items-center gap-1.5 text-xs text-ink-secondary hover:text-ink-primary cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to my assessments</span>
          </button>
          {error ? (
            <div
              role="alert"
              className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300"
            >
              {error}
            </div>
          ) : (
            <div className="hover-card p-8 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] text-xs text-ink-muted flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Loading assessment workspace...</span>
            </div>
          )}
        </div>
      );
    }

    // Active, submitted, or expired attempts render the full coding or MCQ workspace
    if (workspace.attempt.status !== 'NOT_STARTED') {
      const refreshAll = async () => {
        await Promise.all([loadWorkspace(selectedAttemptId), loadDashboard()]);
      };

      if (workspace.assessment.type === 'AI_CODING') {
        return (
          <CodingWorkspace
            workspace={workspace}
            onExit={() => {
              setSelectedAttemptId(null);
              void loadDashboard();
            }}
            onAttemptChanged={refreshAll}
          />
        );
      }

      return (
        <McqWorkspace
          workspace={workspace}
          onExit={() => {
            setSelectedAttemptId(null);
            void loadDashboard();
          }}
          onAttemptChanged={refreshAll}
        />
      );
    }

    // NOT_STARTED pre-flight instructions card
    return (
      <div className="space-y-8">
        <button
          type="button"
          onClick={() => setSelectedAttemptId(null)}
          className="inline-flex items-center gap-1.5 text-xs text-ink-secondary hover:text-ink-primary cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to my assessments</span>
        </button>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300"
          >
            {error}
          </div>
        )}

        <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 md:p-8 space-y-6 max-w-3xl">
          <div className="space-y-2 border-b border-border-subtle pb-5">
            <p className="text-xs font-medium text-ink-muted">
              {workspace.attempt.organizationName} · {workspace.assessment.type} · NOT_STARTED
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-ink-primary">
              {workspace.assessment.title}
            </h1>
            {workspace.assessment.description && (
              <p className="text-sm text-ink-secondary">{workspace.assessment.description}</p>
            )}
            <p className="text-xs font-mono tabular-nums text-ink-muted">
              {workspace.assessment.durationMinutes} min · {workspace.assessment.totalMarks} marks ·{' '}
              {workspace.assessment.questionCount} questions
            </p>
          </div>

          {workspace.assessment.instructions && (
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-ink-primary">Instructions</h2>
              <p className="text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap">
                {workspace.assessment.instructions}
              </p>
            </div>
          )}

          <p className="text-xs text-ink-muted leading-relaxed">
            Questions are unlocked once you start. Your timer and expiry deadline are enforced
            strictly by the server clock.
          </p>

          <div>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleStartAttempt(workspace.attempt.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
            >
              {actionBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Start assessment</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeItems: CandidateAssessmentItemDto[] = dashboard ? dashboard[tab] : [];

  return (
    <div className="space-y-8">
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium text-ink-muted">Candidate workspace · Server-timed</p>
          <h1 className="text-3xl font-semibold tracking-tight text-ink-primary">My assessments</h1>
          <p className="text-sm text-ink-secondary">
            Accept assessment invitations, monitor schedule windows, and launch your AI Coding or
            MCQ workspace with autosave and server-enforced timers.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-border-subtle bg-surface hover:bg-surface-elevated text-ink-primary cursor-pointer self-start md:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Refresh</span>
        </button>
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

      <form
        onSubmit={handleAcceptInvite}
        className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-5 flex flex-col sm:flex-row sm:items-end gap-3"
      >
        <div className="flex-1 space-y-1">
          <label
            htmlFor="cand-invite-token"
            className="block text-xs font-medium text-ink-secondary"
          >
            Accept candidate assessment invitation token
          </label>
          <input
            id="cand-invite-token"
            type="text"
            value={inviteToken}
            onChange={(e) => setInviteToken(e.target.value)}
            placeholder="Paste invitation token from your shared link"
            className="w-full px-3 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary"
          />
        </div>
        <button
          type="submit"
          disabled={accepting || !inviteToken.trim()}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer shrink-0"
        >
          {accepting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>Accept invitation</span>
        </button>
      </form>

      <div className="space-y-4">
        <div
          role="tablist"
          aria-label="Candidate assessment categories"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg border border-border-subtle bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)]"
        >
          {(
            [
              { id: 'assigned', label: 'Assigned', count: dashboard?.assigned.length ?? 0 },
              { id: 'available', label: 'Available', count: dashboard?.available.length ?? 0 },
              { id: 'upcoming', label: 'Upcoming', count: dashboard?.upcoming.length ?? 0 },
              { id: 'active', label: 'Active', count: dashboard?.active.length ?? 0 },
              { id: 'completed', label: 'Completed', count: dashboard?.completed.length ?? 0 },
            ] as { id: DashboardTab; label: string; count: number }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                tab === item.id
                  ? 'bg-accent text-accent-ink'
                  : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated'
              }`}
            >
              <span>{item.label}</span>
              <span className="ml-1.5 font-mono tabular-nums opacity-80">{item.count}</span>
            </button>
          ))}
        </div>

        <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
          {loading ? (
            <div className="p-8 text-xs text-ink-muted flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Loading assigned assessments...</span>
            </div>
          ) : activeItems.length === 0 ? (
            <div className="p-8 text-xs text-ink-muted">
              No assessments in this view yet. Accept an invitation link above when assigned one.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-ink-muted font-medium">
                  <th className="py-3 px-4">Assessment</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Duration</th>
                  <th className="py-3 px-4">Schedule</th>
                  <th className="py-3 px-4">Attempt</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {activeItems.map((item) => {
                  const liveRemaining =
                    item.attemptStatus === 'IN_PROGRESS' ? computeRemaining(item.expiresAt) : null;

                  return (
                    <tr
                      key={item.attemptId}
                      className="hover-row"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-ink-primary">{item.title}</div>
                        <div className="text-[11px] text-ink-muted">
                          {item.organizationName} · {item.questionCount} questions ·{' '}
                          {item.totalMarks} marks
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-ink-secondary">
                        {item.type}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-ink-secondary">
                        {item.durationMinutes} min
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-[11px] text-ink-muted">
                        <div>From: {formatDateTime(item.scheduleStartTime)}</div>
                        <div>Until: {formatDateTime(item.scheduleEndTime)}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-mono text-[11px] text-ink-primary">
                          {item.attemptStatus}
                        </div>
                        {liveRemaining !== null && (
                          <div className="font-mono tabular-nums text-[11px] text-accent">
                            {formatCountdown(liveRemaining)} left
                          </div>
                        )}
                        {item.startBlockedReason && (
                          <div className="text-[11px] text-ink-muted max-w-[180px]">
                            {item.startBlockedReason}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {item.canStart ? (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void handleStartAttempt(item.attemptId)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
                          >
                            <Play className="w-3 h-3" aria-hidden="true" />
                            <span>Start</span>
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            {(item.attemptStatus === 'SUBMITTED' ||
                              item.attemptStatus === 'EXPIRED') && (
                              <button
                                type="button"
                                onClick={() => void handleViewScore(item)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-border-subtle bg-surface hover:bg-surface-elevated text-ink-primary cursor-pointer"
                              >
                                <span>Score</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedAttemptId(item.attemptId)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-primary cursor-pointer"
                            >
                              <span>
                                {item.attemptStatus === 'IN_PROGRESS' ? 'Resume workspace' : 'View'}
                              </span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {scoreModal && (
        <CandidateReportModal
          title={scoreModal.title}
          loading={scoreModal.loading}
          report={scoreModal.report}
          onClose={() => setScoreModal(null)}
        />
      )}
    </div>
  );
}
