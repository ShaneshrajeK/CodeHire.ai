import {
  ARCHITECTURE_DIAGRAM,
  CLIENT_ZERO_BUDGET_MATRIX,
  DETERMINISTIC_TASKS,
  LLM_ALLOWED_TASKS,
} from '../data/foundation.ts';

export function ArchitecturePanel() {
  return (
    <div className="space-y-10">
      <section className="space-y-2 max-w-3xl">
        <p className="text-xs font-medium text-ink-muted">Architecture overview</p>
        <h1 className="text-3xl font-semibold tracking-tight text-ink-primary leading-tight">
          Modular monolith topology
        </h1>
        <p className="text-sm leading-relaxed text-ink-secondary max-w-2xl">
          One deployable Node.js and React container on port 3000 with strict logical boundaries,
          zero microservices, no message brokers, and no separate Python backend.
        </p>
      </section>

      <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 overflow-x-auto">
        <h2 className="text-sm font-semibold text-ink-primary mb-4">System component flow</h2>
        <pre className="text-xs font-mono leading-relaxed text-ink-secondary whitespace-pre">
          {ARCHITECTURE_DIAGRAM}
        </pre>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-8 border-t border-border-subtle pt-8">
        <div className="space-y-3">
          <h2 className="text-base font-semibold text-ink-primary">
            Deterministic backend authority
          </h2>
          <p className="text-xs leading-relaxed text-ink-secondary">
            These results are calculated strictly by backend code and persisted data. LLMs may never
            invent execution results or override objective scores.
          </p>
          <ul className="divide-y divide-border-subtle border-t border-border-subtle text-xs text-ink-primary">
            {DETERMINISTIC_TASKS.map((task) => (
              <li key={task} className="py-2.5">
                {task}
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-3">
          <h2 className="text-base font-semibold text-ink-primary">
            LLM-assisted responsibilities
          </h2>
          <p className="text-xs leading-relaxed text-ink-secondary">
            The AI Gateway supports Groq open-weight models as primary and Gemini as optional. Every
            selected model must record its verified free-tier status and license before activation.
          </p>
          <ul className="divide-y divide-border-subtle border-t border-border-subtle text-xs text-ink-primary">
            {LLM_ALLOWED_TASKS.map((task) => (
              <li key={task} className="py-2.5">
                {task}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="space-y-4 border-t border-border-subtle pt-8">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-ink-primary">Zero-budget service evaluation</h2>
          <p className="text-xs text-ink-secondary">
            Every cloud dependency evaluated against payment requirements, free quotas, exhaustion
            behavior, and fallback paths.
          </p>
        </div>
        <div className="hover-card overflow-x-auto border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border-subtle text-ink-muted font-medium">
                <th className="py-3 px-4 whitespace-nowrap">Capability</th>
                <th className="py-3 px-4 whitespace-nowrap">Selected service</th>
                <th className="py-3 px-4 whitespace-nowrap">Payment / Tier</th>
                <th className="py-3 px-4">Quota and exhaustion behavior</th>
                <th className="py-3 px-4">Fallback path</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle text-ink-secondary">
              {CLIENT_ZERO_BUDGET_MATRIX.map((entry) => (
                <tr key={entry.capability} className="hover-row">
                  <td className="py-3 px-4 font-medium text-ink-primary whitespace-nowrap">
                    {entry.capability}
                  </td>
                  <td className="py-3 px-4 text-ink-primary">{entry.service}</td>
                  <td className="py-3 px-4">
                    <div>{entry.tier}</div>
                    <div className="text-ink-muted mt-0.5">{entry.billingRequired}</div>
                  </td>
                  <td className="py-3 px-4">
                    <div>{entry.quotaNotes}</div>
                    <div className="text-ink-muted mt-0.5">{entry.exhaustionBehavior}</div>
                  </td>
                  <td className="py-3 px-4">{entry.fallbackPath}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
