import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { ORGANIZATION_TYPE_LABELS } from '../shared/rbac.ts';
import type { ApiErrorResponse, PlatformOverviewResponse } from '../shared/types.ts';

export function PlatformPanel() {
  const [data, setData] = useState<PlatformOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await authFetch('/api/platform/overview');
        const body = (await res.json()) as PlatformOverviewResponse | ApiErrorResponse;
        if (!res.ok) {
          throw new Error('error' in body ? body.error.message : 'Unable to load platform overview.');
        }
        if (active) setData(body as PlatformOverviewResponse);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load overview.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-8">
      <section className="space-y-2 max-w-2xl">
        <p className="text-xs font-medium text-ink-muted">Platform administration</p>
        <h1 className="text-3xl font-semibold tracking-tight text-ink-primary">
          Global tenant directory
        </h1>
        <p className="text-sm text-ink-secondary">
          Visible strictly to verified Platform Administrators.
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

      {loading ? (
        <div className="hover-card p-8 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] text-xs text-ink-muted flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          <span>Loading platform directory...</span>
        </div>
      ) : data ? (
        <>
          <section className="hover-card grid grid-cols-2 lg:grid-cols-5 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] divide-y lg:divide-y-0 lg:divide-x divide-border-subtle">
            <div className="p-5">
              <div className="text-xs text-ink-muted">Users</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-ink-primary mt-1">
                {data.totals.users}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-ink-muted">Organizations</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-ink-primary mt-1">
                {data.totals.organizations}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-ink-muted">Colleges</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-ink-primary mt-1">
                {data.totals.colleges}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-ink-muted">Companies</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-ink-primary mt-1">
                {data.totals.companies}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-ink-muted">Active memberships</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-ink-primary mt-1">
                {data.totals.activeMemberships}
              </div>
            </div>
          </section>

          <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
            {data.organizations.length === 0 ? (
              <div className="p-6 text-xs text-ink-muted">No organizations created yet.</div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border-subtle text-ink-muted font-medium">
                    <th className="py-3 px-4">Organization</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4 text-right">Active members</th>
                    <th className="py-3 px-4">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {data.organizations.map((org) => (
                    <tr key={org.id} className="hover-row">
                      <td className="py-3 px-4">
                        <div className="font-medium text-ink-primary">{org.name}</div>
                        <div className="text-ink-muted font-mono text-[11px]">{org.slug}</div>
                      </td>
                      <td className="py-3 px-4 text-ink-secondary">
                        {ORGANIZATION_TYPE_LABELS[org.type]}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-primary">
                        {org.activeMemberCount}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-ink-muted">
                        {new Date(org.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
