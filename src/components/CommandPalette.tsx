import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Blocks, Plus, Search, X } from 'lucide-react';
import { CLIENT_MODULES_CATALOG } from '../data/foundation.ts';

export interface CommandAction {
  id: string;
  label: string;
  description?: string;
  group: 'Navigation' | 'Actions' | 'Modules';
  icon?: typeof Blocks;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navActions: CommandAction[];
  onCreateOrg: () => void;
  onOpenModule: (moduleId: string) => void;
}

export function CommandPalette({
  open,
  onClose,
  navActions,
  onCreateOrg,
  onOpenModule,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const allItems = useMemo<CommandAction[]>(() => {
    const moduleItems: CommandAction[] = CLIENT_MODULES_CATALOG.map((mod) => ({
      id: `mod-${mod.id}`,
      label: mod.name,
      description: `${mod.layer} · ${mod.summary}`,
      group: 'Modules',
      icon: Blocks,
      onSelect: () => onOpenModule(mod.id),
    }));

    return [
      ...navActions,
      {
        id: 'action-create-org',
        label: 'Create organization',
        description: 'Set up a new college or company workspace',
        group: 'Actions',
        icon: Plus,
        onSelect: onCreateOrg,
      },
      ...moduleItems,
    ];
  }, [navActions, onCreateOrg, onOpenModule]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.description?.toLowerCase().includes(q) ?? false) ||
        item.group.toLowerCase().includes(q),
    );
  }, [allItems, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].onSelect();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, activeIndex, onClose]);

  if (!open) return null;

  const groups: Array<'Navigation' | 'Actions' | 'Modules'> = ['Navigation', 'Actions', 'Modules'];

  return (
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center pt-[12vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Global command palette"
    >
      <div
        className="fixed inset-0 bg-black/65 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-xl rounded-xl border border-border-strong bg-[#0A1324]/95 backdrop-blur-xl shadow-[0_16px_40px_rgba(2,6,18,0.55)] overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-border-subtle">
          <Search className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, modules, or actions..."
            className="flex-1 bg-transparent text-sm text-ink-primary placeholder:text-ink-muted focus:outline-none border-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto p-2 space-y-3">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-ink-muted">
              No matching pages, modules, or actions for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            groups.map((group) => {
              const items = filtered.filter((i) => i.group === group);
              if (items.length === 0) return null;
              return (
                <div key={group} className="space-y-1">
                  <div className="px-3 py-1 text-[11px] font-medium text-ink-muted">{group}</div>
                  {items.map((item) => {
                    const globalIdx = filtered.indexOf(item);
                    const active = globalIdx === activeIndex;
                    const Icon = item.icon ?? Blocks;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(globalIdx)}
                        onClick={() => {
                          item.onSelect();
                          onClose();
                        }}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-gradient-to-r from-emerald-500/18 to-cyan-500/10 border border-emerald-400/30 text-ink-primary'
                            : 'border border-transparent text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-emerald-400' : 'text-ink-muted'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-ink-primary truncate">
                            {item.label}
                          </div>
                          {item.description && (
                            <div className="text-[11px] text-ink-muted truncate">
                              {item.description}
                            </div>
                          )}
                        </div>
                        {active && (
                          <ArrowRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-border-subtle flex items-center justify-between text-[11px] text-ink-muted bg-[#070E1C]/60">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Open</span>
            <span>Esc Close</span>
          </div>
          <span className="font-mono">Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
