import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { ENV_TEMPLATE_KEYS } from '../data/foundation.ts';

const ENV_COPY_SAMPLE = `NODE_ENV="development"
PORT="3000"
SQL_HOST="/app/cloudsql/<project>:<region>:<instance>"
SQL_USER="YOUR_SQL_USER"
SQL_PASSWORD="YOUR_SQL_PASSWORD"
SQL_DB_NAME="cloud_sql_development_database"
SQL_ADMIN_USER="YOUR_SQL_ADMIN_USER"
SQL_ADMIN_PASSWORD="YOUR_SQL_ADMIN_PASSWORD"
AI_PRIMARY_PROVIDER="groq"
GROQ_API_KEY=""
GROQ_MODEL_ID=""
GROQ_MODEL_LICENSE=""
GEMINI_API_KEY=""
GEMINI_MODEL_ID=""
GEMINI_MODEL_LICENSE=""
LOG_LEVEL="info"`;

export function ConfigPanel() {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(ENV_COPY_SAMPLE);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-10">
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-medium text-ink-muted">Configuration reference</p>
          <h1 className="text-3xl font-semibold tracking-tight text-ink-primary leading-tight">
            Environment variables and secrets
          </h1>
          <p className="text-sm leading-relaxed text-ink-secondary">
            Zero secrets are committed to source control. Discrete SQL parameters are injected
            automatically by AI Studio; optional AI provider keys belong strictly in the Secrets panel.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-border-subtle bg-surface hover:bg-surface-elevated text-ink-primary transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          ) : (
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{copied ? 'Copied template' : 'Copy template'}</span>
        </button>
      </section>

      <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-border-subtle text-ink-muted font-medium">
              <th className="py-3 px-4 whitespace-nowrap">Variable</th>
              <th className="py-3 px-4 whitespace-nowrap">Group</th>
              <th className="py-3 px-4 whitespace-nowrap">Required</th>
              <th className="py-3 px-4">Purpose</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {ENV_TEMPLATE_KEYS.map((item) => (
              <tr key={item.key} className="hover-row">
                <td className="py-2.5 px-4 font-mono text-ink-primary whitespace-nowrap">
                  {item.key}
                </td>
                <td className="py-2.5 px-4 text-ink-secondary whitespace-nowrap">{item.group}</td>
                <td className="py-2.5 px-4 text-ink-secondary whitespace-nowrap">{item.required}</td>
                <td className="py-2.5 px-4 text-ink-secondary">{item.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="border-t border-border-subtle pt-8 space-y-3 max-w-3xl">
        <h2 className="text-base font-semibold text-ink-primary">
          Starter Tier and deployment limitations
        </h2>
        <ul className="space-y-2.5 text-xs leading-relaxed text-ink-secondary">
          <li>
            Cloud SQL Developer edition allows a maximum of 2 apps per project and connects over a
            local Unix socket using discrete SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME
            parameters. Do not use single DATABASE_URL connection strings.
          </li>
          <li>
            On Google-hosted Starter Tier projects, Firebase Admin SDK ID token verification works
            with zero IAM roles. IAM-dependent Admin calls (user management, custom claims, token
            revocation checks) are unavailable unless the project is upgraded to a user-owned Cloud
            Billing project.
          </li>
          <li>
            Only Google Sign-In is configured automatically through AI Studio OAuth provisioning.
            Additional sign-in providers require manual enablement inside the Firebase Console.
          </li>
          <li>
            No code-execution sandbox is provisioned in Module 1. Later modules must select a
            verified zero-budget sandboxing strategy before accepting untrusted candidate code.
          </li>
        </ul>
      </section>
    </div>
  );
}
