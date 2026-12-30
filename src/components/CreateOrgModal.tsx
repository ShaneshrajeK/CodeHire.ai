import { useState, type FormEvent } from 'react';
import { Loader2, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { OrganizationType } from '../shared/rbac.ts';
import type { ApiErrorResponse, UserMembershipDto } from '../shared/types.ts';

interface CreateOrgModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (membership: UserMembershipDto) => void;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function CreateOrgModal({ open, onClose, onCreated }: CreateOrgModalProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [type, setType] = useState<OrganizationType>('company');
  const [description, setDescription] = useState('');
  const [website, setWebsite] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await authFetch('/api/organizations', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim().toLowerCase(),
          type,
          description: description.trim() || undefined,
          website: website.trim() || undefined,
        }),
      });
      const body = (await res.json()) as
        | { membership: UserMembershipDto }
        | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to create organization.');
      }
      setName('');
      setSlug('');
      setSlugTouched(false);
      setDescription('');
      setWebsite('');
      onCreated((body as { membership: UserMembershipDto }).membership);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create organization.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-org-title"
        className="w-full max-w-md border border-border-subtle rounded-xl bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 id="create-org-title" className="text-base font-semibold text-ink-primary">
              Create organization
            </h2>
            <p className="text-xs text-ink-secondary">
              You will automatically be assigned as Organization Owner.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-md text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-300"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-ink-secondary">Type</label>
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
                  onClick={() => setType(option.id)}
                  className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    type === option.id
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
            <label htmlFor="modal-org-name" className="block text-xs font-medium text-ink-secondary">
              Organization name
            </label>
            <input
              id="modal-org-name"
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugTouched) setSlug(slugify(e.target.value));
              }}
              placeholder="Acme Engineering"
              className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="modal-org-slug" className="block text-xs font-medium text-ink-secondary">
              Slug
            </label>
            <input
              id="modal-org-slug"
              type="text"
              required
              minLength={2}
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value.toLowerCase());
              }}
              placeholder="acme-engineering"
              className="w-full px-3 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="modal-org-desc" className="block text-xs font-medium text-ink-secondary">
              Description (optional)
            </label>
            <textarea
              id="modal-org-desc"
              rows={2}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief overview of your college or hiring team"
              className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted resize-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="modal-org-web" className="block text-xs font-medium text-ink-secondary">
              Website URL (optional)
            </label>
            <input
              id="modal-org-web"
              type="url"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="https://example.org"
              className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-md border border-border-subtle text-ink-secondary hover:text-ink-primary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
            >
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              <span>Create</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
