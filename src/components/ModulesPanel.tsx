import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Cpu,
  FileBarChart2,
  GitFork,
  Layers,
  LayoutGrid,
  List,
  Mail,
  MoreHorizontal,
  Search,
  Send,
  ShieldCheck,
  Building2,
  Landmark,
  Sparkles,
  X,
  AlertCircle,
} from 'lucide-react';
import { CLIENT_MODULES_CATALOG } from '../data/foundation.ts';
import type { DomainModuleDescriptor } from '../shared/types.ts';

type LayerFilter = 'all' | DomainModuleDescriptor['layer'];
type StageFilter = 'all' | DomainModuleDescriptor['status'];
type SortOption = 'index' | 'name' | 'layer' | 'status';
type ViewMode = 'table' | 'grid' | 'architecture';

interface ModulesPanelProps {
  selectedModuleId?: string | null;
  onClearSelectedModule?: () => void;
  onNavigate?: (
    section:
      | 'my-assessments'
      | 'assessments'
      | 'question-bank'
      | 'ai-studio'
      | 'analytics'
      | 'organization'
      | 'profile'
      | 'architecture',
  ) => void;
  canAccessAnalytics?: boolean;
  onOpenCommandPalette?: () => void;
}

const LAYER_OPTIONS: { id: LayerFilter; label: string }[] = [
  { id: 'all', label: 'All layers' },
  { id: 'core', label: 'Core' },
  { id: 'assessment', label: 'Assessment' },
  { id: 'execution', label: 'Execution' },
  { id: 'intelligence', label: 'AI Gateway' },
  { id: 'insights', label: 'Insights' },
];

const MODULE_META: Record<
  string,
  {
    icon: typeof ShieldCheck;
    iconBg: string;
    owner: string;
    dependsOn: string[];
    section?:
      | 'my-assessments'
      | 'assessments'
      | 'question-bank'
      | 'ai-studio'
      | 'analytics'
      | 'organization'
      | 'profile'
      | 'architecture';
    sectionLabel?: string;
  }
> = {
  authentication: {
    icon: ShieldCheck,
    iconBg: 'bg-blue-500/15 border-blue-400/25 text-blue-300',
    owner: 'Platform Identity Team',
    dependsOn: [],
    section: 'profile',
    sectionLabel: 'Open Profile',
  },
  organizations: {
    icon: Building2,
    iconBg: 'bg-cyan-500/15 border-cyan-400/25 text-cyan-300',
    owner: 'Platform Core Team',
    dependsOn: ['authentication'],
    section: 'organization',
    sectionLabel: 'Open Organization',
  },
  assessments: {
    icon: ClipboardCheck,
    iconBg: 'bg-emerald-500/15 border-emerald-400/25 text-emerald-300',
    owner: 'Assessment Engine',
    dependsOn: ['organizations', 'question-bank'],
    section: 'assessments',
    sectionLabel: 'Open Assessments',
  },
  'question-bank': {
    icon: Landmark,
    iconBg: 'bg-blue-500/15 border-blue-400/25 text-blue-300',
    owner: 'Content & Security',
    dependsOn: ['organizations'],
    section: 'question-bank',
    sectionLabel: 'Open Question Bank',
  },
  invitations: {
    icon: Mail,
    iconBg: 'bg-cyan-500/15 border-cyan-400/25 text-cyan-300',
    owner: 'Candidate Access',
    dependsOn: ['organizations', 'assessments'],
    section: 'assessments',
    sectionLabel: 'Manage Invitations',
  },
  attempts: {
    icon: Clock,
    iconBg: 'bg-blue-500/15 border-blue-400/25 text-blue-300',
    owner: 'Runtime Integrity',
    dependsOn: ['invitations', 'assessments'],
    section: 'my-assessments',
    sectionLabel: 'Open My Assessments',
  },
  submissions: {
    icon: Send,
    iconBg: 'bg-cyan-500/15 border-cyan-400/25 text-cyan-300',
    owner: 'Candidate Workspaces',
    dependsOn: ['attempts'],
    section: 'my-assessments',
    sectionLabel: 'Open Workspaces',
  },
  execution: {
    icon: Cpu,
    iconBg: 'bg-amber-500/15 border-amber-400/25 text-amber-300',
    owner: 'Sandbox Adapter',
    dependsOn: ['submissions'],
    section: 'architecture',
    sectionLabel: 'Review Blocker',
  },
  evaluation: {
    icon: CheckCircle2,
    iconBg: 'bg-emerald-500/15 border-emerald-400/25 text-emerald-300',
    owner: 'Scoring Authority',
    dependsOn: ['submissions', 'execution', 'question-bank'],
    section: 'assessments',
    sectionLabel: 'Open Evaluations',
  },
  'ai-gateway': {
    icon: Sparkles,
    iconBg: 'bg-emerald-500/15 border-emerald-400/25 text-emerald-300',
    owner: 'AI Engineering',
    dependsOn: ['organizations'],
    section: 'ai-studio',
    sectionLabel: 'Open AI Studio',
  },
  analytics: {
    icon: BarChart3,
    iconBg: 'bg-blue-500/15 border-blue-400/25 text-blue-300',
    owner: 'Insights & Metrics',
    dependsOn: ['evaluation', 'attempts'],
    section: 'analytics',
    sectionLabel: 'Explore Analytics',
  },
  reporting: {
    icon: FileBarChart2,
    iconBg: 'bg-cyan-500/15 border-cyan-400/25 text-cyan-300',
    owner: 'Reporting Layer',
    dependsOn: ['evaluation', 'ai-gateway'],
    section: 'analytics',
    sectionLabel: 'View Reports',
  },
};

function getLayerLabel(layer: DomainModuleDescriptor['layer']): string {
  return LAYER_OPTIONS.find((opt) => opt.id === layer)?.label ?? layer;
}

function getStageBadge(status: DomainModuleDescriptor['status']) {
  if (status === 'ready') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded border border-emerald-400/30 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300 whitespace-nowrap">
        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
        <span>Ready</span>
      </span>
    );
  }
  if (status === 'foundation') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded border border-amber-400/30 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-medium text-amber-300 whitespace-nowrap">
        <AlertCircle className="w-3 h-3" aria-hidden="true" />
        <span>Foundation</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded border border-border-subtle bg-surface-elevated px-2.5 py-0.5 text-[11px] font-medium text-ink-muted whitespace-nowrap">
      Planned
    </span>
  );
}

function getAuthorityBadge(authority: DomainModuleDescriptor['authority']) {
  const styles: Record<DomainModuleDescriptor['authority'], string> = {
    platform: 'border-blue-400/25 bg-blue-500/10 text-blue-300',
    hybrid: 'border-cyan-400/25 bg-cyan-500/10 text-cyan-300',
    deterministic: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300',
    'llm-assisted': 'border-sky-400/25 bg-sky-500/10 text-sky-300',
  };
  return (
    <span
      className={`inline-flex items-center rounded border px-2.5 py-0.5 text-[11px] font-medium capitalize whitespace-nowrap ${
        styles[authority]
      }`}
    >
      {authority.replace('-', ' ')}
    </span>
  );
}

export function ModulesPanel({
  selectedModuleId,
  onClearSelectedModule,
  onNavigate,
  canAccessAnalytics = false,
  onOpenCommandPalette,
}: ModulesPanelProps) {
  const [layer, setLayer] = useState<LayerFilter>('all');
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('index');
  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [searchQuery, setSearchQuery] = useState('');
  const [drawerModuleId, setDrawerModuleId] = useState<string | null>(selectedModuleId ?? null);

  useEffect(() => {
    if (selectedModuleId) {
      setDrawerModuleId(selectedModuleId);
      onClearSelectedModule?.();
    }
  }, [selectedModuleId, onClearSelectedModule]);

  useEffect(() => {
    if (!drawerModuleId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerModuleId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerModuleId]);

  const indexMap = useMemo(() => {
    const map = new Map<string, number>();
    CLIENT_MODULES_CATALOG.forEach((mod, i) => map.set(mod.id, i + 1));
    return map;
  }, []);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = CLIENT_MODULES_CATALOG.filter((mod) => {
      if (layer !== 'all' && mod.layer !== layer) return false;
      if (stageFilter !== 'all' && mod.status !== stageFilter) return false;
      if (!q) return true;
      return (
        mod.name.toLowerCase().includes(q) ||
        mod.summary.toLowerCase().includes(q) ||
        mod.layer.toLowerCase().includes(q) ||
        mod.authority.toLowerCase().includes(q) ||
        mod.boundaries.some((b) => b.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'layer') return a.layer.localeCompare(b.layer) || a.name.localeCompare(b.name);
      if (sortBy === 'status') return a.status.localeCompare(b.status) || a.name.localeCompare(b.name);
      return (indexMap.get(a.id) ?? 0) - (indexMap.get(b.id) ?? 0);
    });
  }, [layer, stageFilter, searchQuery, sortBy, indexMap]);

  const readyCount = useMemo(
    () => CLIENT_MODULES_CATALOG.filter((m) => m.status === 'ready').length,
    [],
  );
  const totalCount = CLIENT_MODULES_CATALOG.length;
  const readyPct = Math.round((readyCount / totalCount) * 100);

  const activeModule = useMemo(
    () => CLIENT_MODULES_CATALOG.find((m) => m.id === drawerModuleId) ?? null,
    [drawerModuleId],
  );

  const dependents = useMemo(() => {
    if (!activeModule) return [];
    return CLIENT_MODULES_CATALOG.filter((mod) =>
      (MODULE_META[mod.id]?.dependsOn ?? []).includes(activeModule.id),
    );
  }, [activeModule]);

  const resetFilters = () => {
    setLayer('all');
    setStageFilter('all');
    setSearchQuery('');
    setSortBy('index');
  };

  return (
    <div className="space-y-6">
      {/* Page header */}
      <section className="space-y-4">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 rounded border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Domain Boundaries</span>
          </div>
          <h1 className="text-[28px] md:text-[30px] font-semibold tracking-tight text-ink-primary leading-tight">
            Modular Architecture <span className="text-emerald-400">Map</span>
          </h1>
          <p className="text-[13.5px] leading-relaxed text-ink-secondary">
            Logical ownership across all twelve platform domains. Core, assessment, AI gateway, and
            insights modules are live; code execution uses a safe fail-closed adapter with an
            explicit mock provider for development.
          </p>
        </div>

        {/* Understated underline layer tabs */}
        <div
          role="tablist"
          aria-label="Filter modules by architectural layer"
          className="flex flex-wrap items-center gap-1 border-b border-border-subtle"
        >
          {LAYER_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={layer === option.id}
              onClick={() => setLayer(option.id)}
              className={`px-3.5 pb-2.5 pt-1.5 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 border-b-2 -mb-px ${
                layer === option.id
                  ? 'border-emerald-400 text-ink-primary'
                  : 'border-transparent text-ink-secondary hover:text-ink-primary hover:border-border-strong'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </section>

      {/* Search, filter, sort & view switcher toolbar */}
      <section className="glass-panel rounded-lg p-3 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1 min-w-0">
          <Search
            className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search modules, responsibilities, boundaries..."
            aria-label="Search modules"
            className="w-full h-[38px] pl-10 pr-20 text-[13px] rounded-md border border-border-subtle bg-canvas/65 text-ink-primary placeholder:text-ink-muted"
          />
          <button
            type="button"
            onClick={() => onOpenCommandPalette?.()}
            className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded border border-border-subtle bg-surface-elevated text-[10px] font-mono text-ink-muted hover:text-ink-primary absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
          >
            Ctrl+K
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="sr-only" htmlFor="modules-stage-filter">
            Filter by stage
          </label>
          <select
            id="modules-stage-filter"
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value as StageFilter)}
            className="h-[38px] px-3 text-[13px] rounded-md border border-border-subtle bg-canvas/65 text-ink-primary cursor-pointer"
          >
            <option value="all">Stage: All</option>
            <option value="ready">Stage: Ready</option>
            <option value="foundation">Stage: Foundation</option>
          </select>

          <label className="sr-only" htmlFor="modules-sort">
            Sort modules
          </label>
          <select
            id="modules-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="h-[38px] px-3 text-[13px] rounded-md border border-border-subtle bg-canvas/65 text-ink-primary cursor-pointer"
          >
            <option value="index">Sort: Index</option>
            <option value="name">Sort: Name</option>
            <option value="layer">Sort: Layer</option>
            <option value="status">Sort: Stage</option>
          </select>

          <div
            role="group"
            aria-label="View mode"
            className="inline-flex items-center gap-0.5 h-[38px] p-1 rounded-md border border-border-subtle bg-canvas/65"
          >
            {(
              [
                { id: 'table', icon: List, label: 'Table view' },
                { id: 'grid', icon: LayoutGrid, label: 'Grid view' },
                { id: 'architecture', icon: GitFork, label: 'Architecture view' },
              ] as { id: ViewMode; icon: typeof List; label: string }[]
            ).map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setViewMode(id)}
                title={label}
                aria-label={label}
                aria-pressed={viewMode === id}
                className={`p-1.5 rounded transition-colors cursor-pointer ${
                  viewMode === id
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                    : 'border border-transparent text-ink-muted hover:text-ink-primary'
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Main module content */}
      {filteredAndSorted.length === 0 ? (
        <section className="glass-panel rounded-lg p-12 text-center space-y-3">
          <div className="text-sm font-semibold text-ink-primary">No matching modules</div>
          <p className="text-xs text-ink-secondary max-w-md mx-auto">
            Try clearing your search term or switching back to all architectural layers.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-2 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink cursor-pointer"
          >
            Reset filters
          </button>
        </section>
      ) : viewMode === 'table' ? (
        <section className="glass-panel rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border-subtle text-ink-muted font-medium">
                <th className="py-3.5 px-4 whitespace-nowrap w-12">#</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Module</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Authority</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Stage</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Layer</th>
                <th className="py-3.5 px-4 min-w-[260px]">Responsibility & Security Boundaries</th>
                <th className="py-3.5 px-4 text-right whitespace-nowrap">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {filteredAndSorted.map((mod) => {
                const meta = MODULE_META[mod.id];
                const Icon = meta?.icon ?? Layers;
                const displayIndex = indexMap.get(mod.id) ?? 0;
                return (
                  <tr
                    key={mod.id}
                    onClick={() => setDrawerModuleId(mod.id)}
                    className="hover-row cursor-pointer group"
                  >
                    <td className="py-4 px-4 font-mono tabular-nums text-ink-muted whitespace-nowrap">
                      {String(displayIndex).padStart(2, '0')}
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-3">
                        <span
                          className={`w-9 h-9 rounded-md border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                            meta?.iconBg ?? 'bg-blue-500/15 border-blue-400/25 text-blue-300'
                          }`}
                        >
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <div>
                          <div className="font-semibold text-ink-primary group-hover:text-emerald-300 transition-colors">
                            {mod.name}
                          </div>
                          <div className="text-[11px] text-ink-muted mt-0.5">
                            {meta?.owner ?? 'Platform Team'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap">
                      {getAuthorityBadge(mod.authority)}
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap">{getStageBadge(mod.status)}</td>
                    <td className="py-4 px-4 text-ink-secondary whitespace-nowrap">
                      {getLayerLabel(mod.layer)}
                    </td>
                    <td className="py-4 px-4 text-ink-secondary">
                      <div className="text-ink-primary leading-relaxed">{mod.summary}</div>
                      <div className="text-[11px] text-ink-muted mt-1">
                        {mod.boundaries.join(' · ')}
                      </div>
                    </td>
                    <td className="py-4 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDrawerModuleId(mod.id);
                        }}
                        aria-label={`Inspect ${mod.name} module`}
                        className="p-1.5 rounded-md text-ink-muted hover:text-ink-primary group-hover:text-ink-secondary hover:bg-canvas/70 cursor-pointer transition-all"
                      >
                        <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : viewMode === 'grid' ? (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredAndSorted.map((mod) => {
            const meta = MODULE_META[mod.id];
            const Icon = meta?.icon ?? Layers;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => setDrawerModuleId(mod.id)}
                className="group glass-panel hover-lift rounded-lg p-5 text-left hover:bg-surface-elevated/80 flex flex-col justify-between gap-4 cursor-pointer"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <span
                      className={`w-10 h-10 rounded-md border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                        meta?.iconBg ?? 'bg-blue-500/15 border-blue-400/25 text-blue-300'
                      }`}
                    >
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </span>
                    {getStageBadge(mod.status)}
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-ink-primary group-hover:text-emerald-300 transition-colors">
                      {mod.name}
                    </h2>
                    <p className="text-[11px] text-ink-muted mt-0.5">
                      {getLayerLabel(mod.layer)} · {meta?.owner ?? 'Platform Team'}
                    </p>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-secondary">{mod.summary}</p>
                </div>
                <div className="pt-3 border-t border-border-subtle flex items-center justify-between gap-2 text-[11px]">
                  {getAuthorityBadge(mod.authority)}
                  <span className="text-ink-muted font-mono tabular-nums">
                    {(meta?.dependsOn ?? []).length} dep{(meta?.dependsOn ?? []).length === 1 ? '' : 's'}
                  </span>
                </div>
              </button>
            );
          })}
        </section>
      ) : (
        <section className="space-y-4">
          {LAYER_OPTIONS.filter((opt) => opt.id !== 'all').map((layerOpt) => {
            const group = filteredAndSorted.filter((mod) => mod.layer === layerOpt.id);
            if (group.length === 0) return null;
            return (
              <div key={layerOpt.id} className="glass-panel rounded-lg p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-ink-primary">{layerOpt.label} Layer</h2>
                    <p className="text-[11px] text-ink-muted mt-0.5">
                      {group.length} module{group.length === 1 ? '' : 's'} — click any domain to
                      inspect boundaries & dependencies
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {group.map((mod) => {
                    const meta = MODULE_META[mod.id];
                    const Icon = meta?.icon ?? Layers;
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => setDrawerModuleId(mod.id)}
                        className="group hover-lift rounded-md border border-border-subtle bg-canvas/55 hover:bg-surface-elevated p-4 text-left cursor-pointer space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-8 h-8 rounded-md border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                                meta?.iconBg ?? 'bg-blue-500/15 border-blue-400/25 text-blue-300'
                              }`}
                            >
                              <Icon className="w-4 h-4" aria-hidden="true" />
                            </span>
                            <span className="text-xs font-semibold text-ink-primary group-hover:text-emerald-300 transition-colors truncate">
                              {mod.name}
                            </span>
                          </div>
                          {getStageBadge(mod.status)}
                        </div>
                        <p className="text-[11px] text-ink-muted line-clamp-2">{mod.summary}</p>
                        {(meta?.dependsOn ?? []).length > 0 && (
                          <div className="text-[10px] font-mono text-ink-secondary truncate">
                            Depends on: {meta!.dependsOn.join(', ')}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Honest summary footer strip matching reference visual rhythm */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="glass-panel hover-card rounded-lg p-4 space-y-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-md border border-emerald-400/25 bg-emerald-500/12 flex items-center justify-center text-emerald-300 shrink-0">
              <Layers className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <div className="text-base font-semibold metric-num text-ink-primary">
                {readyCount} / {totalCount}
              </div>
              <div className="text-[11px] text-ink-muted">Modules Ready</div>
            </div>
          </div>
          <div className="h-1.5 w-full rounded bg-canvas/80 overflow-hidden">
            <div
              className="h-full rounded bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all duration-300"
              style={{ width: `${readyPct}%` }}
            />
          </div>
        </div>

        <div className="glass-panel hover-card rounded-lg p-4 flex items-center gap-3">
          <span className="w-10 h-10 rounded-md border border-blue-400/25 bg-blue-500/12 flex items-center justify-center text-blue-300 shrink-0">
            <GitFork className="w-4 h-4" aria-hidden="true" />
          </span>
          <div>
            <div className="text-base font-semibold metric-num text-ink-primary">5 Layers</div>
            <div className="text-[11px] text-ink-muted">Architectural Boundaries</div>
          </div>
        </div>

        <div className="glass-panel hover-card rounded-lg p-4 flex items-center gap-3">
          <span className="w-10 h-10 rounded-md border border-amber-400/25 bg-amber-500/12 flex items-center justify-center text-amber-300 shrink-0">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          </span>
          <div>
            <div className="text-sm font-semibold text-ink-primary">Adapter + Mock</div>
            <div className="text-[11px] text-ink-muted">Execution Fails Closed</div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate?.(canAccessAnalytics ? 'analytics' : 'architecture')}
          className="group glass-panel hover-lift rounded-lg p-4 flex items-center justify-between gap-3 text-left hover:bg-surface-elevated/70 cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-md border border-cyan-400/25 bg-cyan-500/12 flex items-center justify-center text-cyan-300 shrink-0 transition-transform duration-200 group-hover:scale-105">
              <BarChart3 className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <div className="text-xs font-semibold text-ink-primary group-hover:text-emerald-300 transition-colors">
                {canAccessAnalytics ? 'Explore Analytics' : 'View Architecture'}
              </div>
              <div className="text-[11px] text-ink-muted">
                {canAccessAnalytics ? 'Live org metrics' : 'Topology & guards'}
              </div>
            </div>
          </div>
          <ArrowRight
            className="w-4 h-4 text-emerald-300 shrink-0 transition-transform duration-200 group-hover:translate-x-1"
            aria-hidden="true"
          />
        </button>
      </section>

      {/* Expandable Module Detail Drawer */}
      {activeModule && (() => {
        const meta = MODULE_META[activeModule.id];
        const Icon = meta?.icon ?? Layers;
        const upstreamMods = (meta?.dependsOn ?? [])
          .map((id) => CLIENT_MODULES_CATALOG.find((m) => m.id === id))
          .filter((m): m is DomainModuleDescriptor => Boolean(m));

        return (
          <div
            className="fixed inset-0 z-[75] flex justify-end"
            role="dialog"
            aria-modal="true"
            aria-labelledby="module-drawer-title"
          >
            <div
              className="fixed inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => setDrawerModuleId(null)}
              aria-hidden="true"
            />
            <aside className="relative z-10 w-full max-w-md h-full border-l border-border-strong bg-[#091224]/95 backdrop-blur-xl shadow-[-20px_0_60px_rgba(2,6,18,0.65)] flex flex-col overflow-hidden">
              <div className="px-6 py-5 border-b border-border-subtle flex items-start justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-11 h-11 rounded-md border flex items-center justify-center shrink-0 ${
                      meta?.iconBg ?? 'bg-blue-500/15 border-blue-400/25 text-blue-300'
                    }`}
                  >
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2
                      id="module-drawer-title"
                      className="text-lg font-semibold text-ink-primary truncate"
                    >
                      {activeModule.name}
                    </h2>
                    <div className="text-[11px] text-ink-muted mt-0.5">
                      {getLayerLabel(activeModule.layer)} Layer ·{' '}
                      {meta?.owner ?? 'Platform Team'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerModuleId(null)}
                  aria-label="Close module details"
                  className="p-1.5 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-6">
                <div className="flex flex-wrap items-center gap-2">
                  {getStageBadge(activeModule.status)}
                  {getAuthorityBadge(activeModule.authority)}
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-ink-primary">Overview</h3>
                  <p className="text-xs leading-relaxed text-ink-secondary">
                    {activeModule.summary}
                  </p>
                </div>

                <div className="space-y-2.5 border-t border-border-subtle pt-5">
                  <h3 className="text-xs font-semibold text-ink-primary">Security Boundaries</h3>
                  <ul className="space-y-2">
                    {activeModule.boundaries.map((boundary) => (
                      <li
                        key={boundary}
                        className="flex items-start gap-2.5 text-xs text-ink-secondary"
                      >
                        <CheckCircle2
                          className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{boundary}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2.5 border-t border-border-subtle pt-5">
                  <h3 className="text-xs font-semibold text-ink-primary">
                    Upstream Dependencies ({upstreamMods.length})
                  </h3>
                  {upstreamMods.length === 0 ? (
                    <p className="text-xs text-ink-muted">
                      Root domain — no internal module dependencies.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {upstreamMods.map((dep) => (
                        <button
                          key={dep.id}
                          type="button"
                          onClick={() => setDrawerModuleId(dep.id)}
                          className="px-3 py-1.5 text-xs font-medium rounded-md border border-border-subtle bg-surface hover:border-cyan-400/40 text-ink-primary cursor-pointer"
                        >
                          {dep.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 border-t border-border-subtle pt-5">
                  <h3 className="text-xs font-semibold text-ink-primary">
                    Downstream Dependents ({dependents.length})
                  </h3>
                  {dependents.length === 0 ? (
                    <p className="text-xs text-ink-muted">
                      Terminal domain — no other modules depend on this layer.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {dependents.map((dep) => (
                        <button
                          key={dep.id}
                          type="button"
                          onClick={() => setDrawerModuleId(dep.id)}
                          className="px-3 py-1.5 text-xs font-medium rounded-md border border-border-subtle bg-surface hover:border-emerald-400/40 text-ink-primary cursor-pointer"
                        >
                          {dep.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {meta?.section && onNavigate && (
                <div className="p-5 border-t border-border-subtle bg-[#070E1C]/70">
                  <button
                    type="button"
                    onClick={() => {
                      const target = meta.section!;
                      setDrawerModuleId(null);
                      if (target === 'analytics' && !canAccessAnalytics) {
                        onNavigate('architecture');
                        return;
                      }
                      onNavigate(target);
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink cursor-pointer"
                  >
                    <span>
                      {meta.section === 'analytics' && !canAccessAnalytics
                        ? 'View Architecture'
                        : meta.sectionLabel}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </aside>
          </div>
        );
      })()}
    </div>
  );
}
