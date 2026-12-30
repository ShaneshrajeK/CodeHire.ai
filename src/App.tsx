import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  Blocks,
  BookOpen,
  Building2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  GitBranch,
  HelpCircle,
  Hexagon,
  Home,
  Loader2,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Shield,
  Sparkles,
  UserCircle2,
  X,
} from 'lucide-react';
import { AIGatewayPanel } from './components/AIGatewayPanel.tsx';
import { AnalyticsPanel } from './components/AnalyticsPanel.tsx';
import { ArchitecturePanel } from './components/ArchitecturePanel.tsx';
import { AssessmentsPanel } from './components/AssessmentsPanel.tsx';
import { AuthView } from './components/AuthView.tsx';
import { CandidateDashboardPanel } from './components/CandidateDashboardPanel.tsx';
import { CommandPalette, type CommandAction } from './components/CommandPalette.tsx';
import { CreateOrgModal } from './components/CreateOrgModal.tsx';
import { ModulesPanel } from './components/ModulesPanel.tsx';
import { OnboardingView } from './components/OnboardingView.tsx';
import { OrganizationPanel } from './components/OrganizationPanel.tsx';
import { PlatformPanel } from './components/PlatformPanel.tsx';
import { ProfilePanel } from './components/ProfilePanel.tsx';
import { QuestionBankPanel } from './components/QuestionBankPanel.tsx';
import { ToastProvider } from './components/ToastContext.tsx';
import { auth, authFetch, logOut } from './lib/firebase.ts';
import { ORGANIZATION_ROLE_LABELS, hasRolePermission } from './shared/rbac.ts';
import type {
  ApiErrorResponse,
  AuthenticatedUserResponse,
  UserMembershipDto,
  UserProfileDto,
} from './shared/types.ts';

type WorkspaceSection =
  | 'my-assessments'
  | 'assessments'
  | 'question-bank'
  | 'ai-studio'
  | 'analytics'
  | 'organization'
  | 'profile'
  | 'platform'
  | 'architecture'
  | 'modules';

function AppShell() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [profile, setProfile] = useState<UserProfileDto | null>(null);
  const [memberships, setMemberships] = useState<UserMembershipDto[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [pendingCandidateInviteToken, setPendingCandidateInviteToken] = useState<string | null>(
    () => {
      const params = new URLSearchParams(window.location.search);
      const token = params.get('candidateInvite');
      return token && token.trim().length > 0 ? token.trim() : null;
    },
  );

  const [section, setSection] = useState<WorkspaceSection>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('candidateInvite')) return 'my-assessments';
    if (params.get('invite')) return 'profile';
    return 'organization';
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [createOrgOpen, setCreateOrgOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(null);

  const notifRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('invite');
    return token && token.trim().length > 0 ? token.trim() : null;
  });

  const loadSession = useCallback(async (preferredOrgId?: string) => {
    setSessionLoading(true);
    setSessionError(null);
    try {
      const res = await authFetch('/api/auth/me');
      const body = (await res.json()) as AuthenticatedUserResponse | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to load session.');
      }
      const data = body as AuthenticatedUserResponse;
      setProfile(data.user);
      setMemberships(data.memberships);

      setActiveOrgId((current) => {
        if (preferredOrgId && data.memberships.some((m) => m.organizationId === preferredOrgId)) {
          return preferredOrgId;
        }
        if (current && data.memberships.some((m) => m.organizationId === current)) {
          return current;
        }
        return data.memberships[0]?.organizationId ?? null;
      });

      if (preferredOrgId) {
        setPendingInviteToken(null);
        if (window.location.search.includes('invite=')) {
          const url = new URL(window.location.href);
          url.searchParams.delete('invite');
          window.history.replaceState({}, '', url.pathname + url.search + url.hash);
        }
        setSection('organization');
      }
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : 'Unable to load account session.');
    } finally {
      setSessionLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setFirebaseUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        void loadSession();
      } else {
        setProfile(null);
        setMemberships([]);
        setActiveOrgId(null);
        setSessionError(null);
      }
    });
    return unsubscribe;
  }, [loadSession]);

  // Global Ctrl+K / Cmd+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Close topbar popovers on outside click / Escape
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) setNotifOpen(false);
      if (profileMenuRef.current && !profileMenuRef.current.contains(target)) {
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const activeMembership = useMemo(
    () => memberships.find((m) => m.organizationId === activeOrgId) ?? null,
    [memberships, activeOrgId],
  );

  const canReadAssessments = Boolean(
    activeMembership &&
      hasRolePermission(activeMembership.role, 'assessment:read', profile?.isPlatformAdmin),
  );
  const canWriteAssessments = Boolean(
    activeMembership &&
      hasRolePermission(activeMembership.role, 'assessment:write', profile?.isPlatformAdmin),
  );
  const canPublishAssessments = Boolean(
    activeMembership &&
      hasRolePermission(activeMembership.role, 'assessment:publish', profile?.isPlatformAdmin),
  );
  const canArchiveAssessments = Boolean(
    activeMembership &&
      hasRolePermission(activeMembership.role, 'assessment:archive', profile?.isPlatformAdmin),
  );
  const canReadQuestions = Boolean(
    activeMembership &&
      hasRolePermission(activeMembership.role, 'question:read', profile?.isPlatformAdmin),
  );
  const canWriteQuestions = Boolean(
    activeMembership &&
      hasRolePermission(activeMembership.role, 'question:write', profile?.isPlatformAdmin),
  );
  const canInviteCandidates = Boolean(
    activeMembership &&
      hasRolePermission(activeMembership.role, 'member:invite', profile?.isPlatformAdmin),
  );
  const canReadCandidateInvitations = Boolean(
    activeMembership &&
      hasRolePermission(activeMembership.role, 'invitation:read', profile?.isPlatformAdmin),
  );
  const canRevokeCandidateInvitations = Boolean(
    activeMembership &&
      hasRolePermission(activeMembership.role, 'invitation:revoke', profile?.isPlatformAdmin),
  );
  const canReadEvaluations = Boolean(
    activeMembership &&
      hasRolePermission(activeMembership.role, 'evaluation:read', profile?.isPlatformAdmin),
  );
  const canRunEvaluations = Boolean(
    activeMembership &&
      hasRolePermission(activeMembership.role, 'evaluation:run', profile?.isPlatformAdmin),
  );
  const canUseAi = Boolean(
    activeMembership &&
      hasRolePermission(activeMembership.role, 'ai:use', profile?.isPlatformAdmin),
  );

  const handleSignOut = async () => {
    setProfileMenuOpen(false);
    await logOut();
    setSection('organization');
  };

  // Real session-grounded alerts only (zero fabricated notifications)
  const notifications = useMemo(() => {
    const items: Array<{ id: string; title: string; detail: string; action: () => void }> = [];
    if (profile && !profile.emailVerified) {
      items.push({
        id: 'verify-email',
        title: 'Email verification pending',
        detail: 'Verify your inbox address from Profile settings.',
        action: () => {
          setSection('profile');
          setNotifOpen(false);
        },
      });
    }
    if (pendingCandidateInviteToken) {
      items.push({
        id: 'candidate-invite',
        title: 'Assessment invitation ready',
        detail: 'Open My Assessments to accept your pending test link.',
        action: () => {
          setSection('my-assessments');
          setNotifOpen(false);
        },
      });
    }
    if (pendingInviteToken) {
      items.push({
        id: 'org-invite',
        title: 'Organization invitation ready',
        detail: 'Open Profile to accept your organization invite token.',
        action: () => {
          setSection('profile');
          setNotifOpen(false);
        },
      });
    }
    if (profile && memberships.length === 0) {
      items.push({
        id: 'no-org',
        title: 'No organization joined',
        detail: 'Create a college or company workspace to build assessments.',
        action: () => {
          setCreateOrgOpen(true);
          setNotifOpen(false);
        },
      });
    }
    return items;
  }, [profile, memberships.length, pendingCandidateInviteToken, pendingInviteToken]);

  const navItems: { id: WorkspaceSection; label: string; icon: typeof Building2 }[] = useMemo(
    () => [
      { id: 'my-assessments', label: 'My Assessments', icon: ClipboardList },
      ...(canReadAssessments
        ? [{ id: 'assessments' as const, label: 'Assessments', icon: ClipboardList }]
        : []),
      ...(canReadQuestions
        ? [{ id: 'question-bank' as const, label: 'Question Bank', icon: BookOpen }]
        : []),
      ...(canUseAi ? [{ id: 'ai-studio' as const, label: 'AI Studio', icon: Sparkles }] : []),
      ...(canReadEvaluations
        ? [{ id: 'analytics' as const, label: 'Analytics', icon: BarChart3 }]
        : []),
      { id: 'organization', label: 'Organization', icon: Building2 },
      { id: 'profile', label: 'Profile', icon: UserCircle2 },
      ...(profile?.isPlatformAdmin
        ? [{ id: 'platform' as const, label: 'Platform Admin', icon: Shield }]
        : []),
      { id: 'architecture', label: 'Architecture', icon: GitBranch },
      { id: 'modules', label: 'Modules', icon: Blocks },
    ],
    [
      canReadAssessments,
      canReadQuestions,
      canUseAi,
      canReadEvaluations,
      profile?.isPlatformAdmin,
    ],
  );

  const commandNavActions: CommandAction[] = useMemo(
    () =>
      navItems.map(({ id, label, icon }) => ({
        id: `nav-${id}`,
        label,
        description: `Navigate to ${label}`,
        group: 'Navigation',
        icon,
        onSelect: () => setSection(id),
      })),
    [navItems],
  );

  if (!authReady) {
    return (
      <div className="min-h-screen bg-transparent text-ink-secondary flex items-center justify-center gap-2 text-xs">
        <Loader2 className="w-4 h-4 animate-spin text-emerald-400" aria-hidden="true" />
        <span>Loading CODEHIRE AI...</span>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <AuthView
        pendingInviteToken={pendingInviteToken}
        pendingCandidateInviteToken={pendingCandidateInviteToken}
      />
    );
  }

  if (sessionLoading && !profile) {
    return (
      <div className="min-h-screen bg-transparent text-ink-secondary flex items-center justify-center gap-2 text-xs">
        <Loader2 className="w-4 h-4 animate-spin text-emerald-400" aria-hidden="true" />
        <span>Verifying session and loading organizations...</span>
      </div>
    );
  }

  if (sessionError && !profile) {
    return (
      <div className="min-h-screen bg-transparent text-ink-primary flex items-center justify-center p-6">
        <div className="max-w-md w-full glass-panel rounded-lg p-6 space-y-4">
          <h1 className="text-base font-semibold">Session verification failed</h1>
          <p className="text-xs text-red-300 leading-relaxed">{sessionError}</p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void loadSession()}
              className="px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="px-4 py-2 text-xs font-medium rounded-md border border-border-subtle text-ink-secondary hover:text-ink-primary cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (profile && !profile.onboardingCompleted) {
    return (
      <OnboardingView
        user={profile}
        initialInviteToken={pendingInviteToken}
        onComplete={async (createdOrgId) => {
          await loadSession(createdOrgId);
        }}
      />
    );
  }

  const sectionLabels: Record<WorkspaceSection, string> = {
    'my-assessments': 'My Assessments',
    assessments: 'Assessments',
    'question-bank': 'Question Bank',
    'ai-studio': 'AI Studio',
    analytics: 'Analytics',
    organization: activeMembership ? activeMembership.organization.name : 'Organizations',
    profile: 'Profile',
    platform: 'Platform Admin',
    architecture: 'Architecture',
    modules: 'Modules',
  };

  const renderSidebarContent = (collapsed: boolean) => (
    <>
      <div
        className={`h-16 flex items-center border-b border-border-subtle shrink-0 ${
          collapsed ? 'justify-center px-2' : 'justify-between px-5'
        }`}
      >
        <button
          type="button"
          onClick={() => setSection(canReadAssessments ? 'assessments' : 'my-assessments')}
          className="group inline-flex items-center gap-2.5 font-display text-sm font-semibold tracking-tight text-ink-primary whitespace-nowrap shrink-0 cursor-pointer"
          title="CODEHIRE AI"
        >
          <span
            aria-hidden="true"
            className="w-7 h-7 rounded-md border border-emerald-400/35 bg-emerald-500/15 text-emerald-300 flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 group-hover:border-emerald-400/60"
          >
            <Hexagon className="w-4 h-4" />
          </span>
          {!collapsed && (
            <span className="text-[14px] tracking-tight">
              CODEHIRE <span className="text-emerald-400">AI</span>
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation menu"
          className="md:hidden p-1.5 rounded-md text-ink-secondary hover:text-ink-primary cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Organization selector & create CTA */}
      <div className={`border-b border-border-subtle shrink-0 ${collapsed ? 'p-2.5 space-y-2' : 'p-3.5 space-y-2.5'}`}>
        {!collapsed ? (
          <div className="rounded-md border border-border-subtle bg-canvas/55 p-2.5 space-y-1">
            <label
              htmlFor="org-switcher"
              className="block px-1 text-[10px] font-medium text-ink-muted"
            >
              Active Organization
            </label>
            {memberships.length > 0 ? (
              <select
                id="org-switcher"
                value={activeOrgId ?? ''}
                onChange={(e) => {
                  setActiveOrgId(e.target.value);
                  setMobileNavOpen(false);
                }}
                className="w-full px-1.5 py-1 text-[13px] font-medium rounded bg-transparent text-ink-primary cursor-pointer border-none"
              >
                {memberships.map((m) => (
                  <option
                    key={m.organizationId}
                    value={m.organizationId}
                    className="bg-[#0B1426] text-ink-primary"
                  >
                    {m.organization.name} ({ORGANIZATION_ROLE_LABELS[m.role]})
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-1 py-1 text-[11px] text-ink-muted">No organizations joined</div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            title={
              activeMembership ? `Org: ${activeMembership.organization.name}` : 'Switch organization'
            }
            className="w-full h-10 rounded-md border border-border-subtle bg-canvas/55 hover:border-border-strong flex items-center justify-center text-ink-secondary hover:text-ink-primary cursor-pointer"
          >
            <Building2 className="w-4 h-4" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setCreateOrgOpen(true);
            setMobileNavOpen(false);
          }}
          title="Create organization"
          className={`w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-border-subtle bg-surface-elevated/60 hover:bg-surface-elevated hover:border-border-strong text-[13px] font-medium text-ink-primary transition-colors cursor-pointer ${
            collapsed ? 'h-10 px-0' : 'h-[38px] px-3'
          }`}
        >
          <Plus className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          {!collapsed && <span>Create Organization</span>}
        </button>
      </div>

      {/* Primary navigation */}
      <nav
        className="flex-1 overflow-y-auto p-2.5 space-y-1"
        aria-label="Workspace navigation"
      >
        {navItems.map(({ id, label, icon: Icon }) => {
          const active = section === id;
          return (
            <button
              key={id}
              type="button"
              title={collapsed ? label : undefined}
              onClick={() => {
                setSection(id);
                setMobileNavOpen(false);
              }}
              className={`group w-full flex items-center rounded-md text-[13px] font-medium transition-all duration-150 cursor-pointer whitespace-nowrap ${
                collapsed ? 'justify-center px-0 h-9' : 'gap-2.5 px-3 h-9'
              } ${
                active
                  ? 'bg-emerald-500/12 border border-emerald-400/30 text-ink-primary'
                  : `border border-transparent text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated/70 ${
                      collapsed ? '' : 'hover:translate-x-[2px]'
                    }`
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
                  active
                    ? 'text-emerald-300'
                    : 'text-ink-muted group-hover:text-ink-primary group-hover:scale-105'
                }`}
                aria-hidden="true"
              />
              {!collapsed && <span className="truncate">{label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Bottom brand shortcut card */}
      <div className="p-3 border-t border-border-subtle space-y-2 shrink-0">
        {!collapsed && (
          <button
            type="button"
            onClick={() => {
              setSection(canUseAi ? 'ai-studio' : canReadAssessments ? 'assessments' : 'modules');
              setMobileNavOpen(false);
            }}
            className="group hover-card w-full rounded-md border border-border-subtle bg-surface/60 p-3 text-left hover:bg-surface-elevated/65 cursor-pointer"
          >
            <div className="flex items-center gap-2 text-[13px] font-medium text-ink-primary">
              <Sparkles
                className="w-4 h-4 text-emerald-300 shrink-0 transition-transform duration-200 group-hover:scale-110 group-hover:rotate-6"
                aria-hidden="true"
              />
              <span>Build. Assess. Hire.</span>
            </div>
            <p className="text-[11px] text-ink-muted mt-1 leading-snug group-hover:text-ink-secondary transition-colors">
              {canUseAi ? 'Open AI Studio drafts' : 'Explore platform modules'}
            </p>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setSection('architecture');
            setMobileNavOpen(false);
          }}
          title="Architecture & Documentation"
          className={`w-full inline-flex items-center text-[12px] text-ink-muted hover:text-ink-primary py-1.5 rounded-md cursor-pointer ${
            collapsed ? 'justify-center px-0' : 'gap-2 px-2'
          }`}
        >
          <HelpCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          {!collapsed && <span>Architecture & Help</span>}
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-transparent text-ink-primary flex">
      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden md:flex md:flex-col md:shrink-0 border-r border-border-subtle bg-[#071021]/72 backdrop-blur-xl transition-[width] duration-200 ${
          sidebarCollapsed ? 'md:w-[72px]' : 'md:w-64'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed)}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] bg-[#081224]/95 backdrop-blur-xl border-r border-border-subtle flex flex-col">
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact translucent top navigation bar */}
        <header className="sticky top-0 z-30 h-16 px-4 md:px-7 border-b border-border-subtle bg-[#071021]/68 backdrop-blur-xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-2 rounded-md border border-border-subtle bg-surface text-ink-secondary hover:text-ink-primary cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden md:inline-flex p-2 rounded-md border border-border-subtle bg-surface/60 text-ink-secondary hover:text-ink-primary hover:border-border-strong cursor-pointer shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[12px] text-ink-muted min-w-0">
              <Home className="w-3.5 h-3.5 shrink-0 hidden sm:block" aria-hidden="true" />
              <ChevronRight className="w-3.5 h-3.5 shrink-0 hidden sm:block opacity-50" aria-hidden="true" />
              <span className="truncate hidden sm:inline">Workspace</span>
              <ChevronRight className="w-3.5 h-3.5 shrink-0 hidden sm:inline opacity-50" aria-hidden="true" />
              <span className="text-ink-primary font-medium truncate">
                {sectionLabels[section]}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Global Search / Command Palette trigger */}
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="inline-flex items-center gap-2 h-9 px-3 rounded-md border border-border-subtle bg-surface/70 hover:bg-surface-elevated hover:border-border-strong text-[13px] text-ink-secondary hover:text-ink-primary cursor-pointer whitespace-nowrap"
              aria-label="Open global search"
            >
              <Search className="w-4 h-4 text-ink-muted" aria-hidden="true" />
              <span className="hidden lg:inline">Search...</span>
              <kbd className="hidden lg:inline font-mono text-[10px] px-1.5 py-0.5 rounded border border-border-subtle bg-canvas/70 text-ink-muted">
                Ctrl+K
              </kbd>
            </button>

            {/* Real context-aware Notification Center */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((prev) => !prev);
                  setProfileMenuOpen(false);
                }}
                aria-label="Notifications"
                aria-expanded={notifOpen}
                className="relative p-2 rounded-md border border-border-subtle bg-surface/70 hover:bg-surface-elevated hover:border-border-strong text-ink-secondary hover:text-ink-primary cursor-pointer"
              >
                <Bell className="w-4 h-4" aria-hidden="true" />
                {notifications.length > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-400"
                  />
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-border-strong bg-[#0A1324]/95 backdrop-blur-xl shadow-[0_12px_32px_rgba(2,6,18,0.5)] overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink-primary">Notifications</span>
                    <span className="text-[11px] font-mono tabular-nums text-ink-muted">
                      {notifications.length}
                    </span>
                  </div>
                  <div className="divide-y divide-border-subtle max-h-72 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-ink-muted">
                        You&rsquo;re all caught up.
                      </div>
                    ) : (
                      notifications.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={item.action}
                          className="w-full px-4 py-3 text-left hover:bg-surface-elevated/80 transition-colors cursor-pointer"
                        >
                          <div className="text-xs font-medium text-ink-primary">{item.title}</div>
                          <div className="text-[11px] text-ink-secondary mt-0.5 leading-relaxed">
                            {item.detail}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile dropdown menu */}
            {profile && (
              <div ref={profileMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen((prev) => !prev);
                    setNotifOpen(false);
                  }}
                  aria-expanded={profileMenuOpen}
                  className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-md border border-border-subtle bg-surface/70 hover:bg-surface-elevated hover:border-border-strong text-xs text-ink-primary cursor-pointer whitespace-nowrap"
                >
                  <span
                    aria-hidden="true"
                    className="w-7 h-7 rounded-full border border-emerald-400/30 bg-emerald-500/15 text-emerald-300 font-semibold text-[11px] flex items-center justify-center shrink-0"
                  >
                    {(profile.displayName || profile.email || 'U').slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden sm:inline max-w-[130px] truncate font-medium">
                    {profile.displayName || profile.email}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                </button>

                {profileMenuOpen && (
                  <div className="absolute right-0 mt-2 w-60 rounded-lg border border-border-strong bg-[#0A1324]/95 backdrop-blur-xl shadow-[0_12px_32px_rgba(2,6,18,0.5)] overflow-hidden z-40">
                    <div className="px-4 py-3 border-b border-border-subtle">
                      <div className="text-xs font-semibold text-ink-primary truncate">
                        {profile.displayName || 'Account'}
                      </div>
                      <div className="text-[11px] text-ink-muted truncate mt-0.5">
                        {profile.email}
                      </div>
                      <div className="text-[10px] text-emerald-300 mt-1">
                        {activeMembership
                          ? ORGANIZATION_ROLE_LABELS[activeMembership.role]
                          : profile.isPlatformAdmin
                            ? 'Platform Administrator'
                            : 'Standard Member'}
                      </div>
                    </div>
                    <div className="p-1.5 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSection('profile');
                          setProfileMenuOpen(false);
                        }}
                        className="group w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated hover:translate-x-[2px] cursor-pointer"
                      >
                        <UserCircle2 className="w-4 h-4 text-ink-muted group-hover:text-ink-primary" aria-hidden="true" />
                        <span>Profile & Invites</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSection('organization');
                          setProfileMenuOpen(false);
                        }}
                        className="group w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated hover:translate-x-[2px] cursor-pointer"
                      >
                        <Building2 className="w-4 h-4 text-ink-muted group-hover:text-ink-primary" aria-hidden="true" />
                        <span>Organization</span>
                      </button>
                      <div className="my-1 border-t border-border-subtle" />
                      <button
                        type="button"
                        onClick={() => void handleSignOut()}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs text-red-300 hover:bg-red-500/10 hover:translate-x-[2px] cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" aria-hidden="true" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1280px] mx-auto px-5 md:px-8 py-8">
          {section === 'my-assessments' && (
            <CandidateDashboardPanel
              initialInviteToken={pendingCandidateInviteToken}
              onInviteAccepted={async (orgId) => {
                setPendingCandidateInviteToken(null);
                if (window.location.search.includes('candidateInvite=')) {
                  const url = new URL(window.location.href);
                  url.searchParams.delete('candidateInvite');
                  window.history.replaceState({}, '', url.pathname + url.search + url.hash);
                }
                await loadSession(orgId);
                setSection('my-assessments');
              }}
            />
          )}

          {section === 'assessments' && activeMembership && canReadAssessments && (
            <AssessmentsPanel
              organizationId={activeMembership.organizationId}
              canWrite={canWriteAssessments}
              canPublish={canPublishAssessments}
              canArchive={canArchiveAssessments}
              canInvite={canInviteCandidates}
              canReadInvitations={canReadCandidateInvitations}
              canRevokeInvitations={canRevokeCandidateInvitations}
              canReadEvaluations={canReadEvaluations}
              canRunEvaluations={canRunEvaluations}
            />
          )}

          {section === 'question-bank' && activeMembership && canReadQuestions && (
            <QuestionBankPanel
              organizationId={activeMembership.organizationId}
              canWrite={canWriteQuestions}
            />
          )}

          {section === 'ai-studio' && activeMembership && canUseAi && (
            <AIGatewayPanel
              organizationId={activeMembership.organizationId}
              canWriteQuestions={canWriteQuestions}
            />
          )}

          {section === 'analytics' && activeMembership && canReadEvaluations && (
            <AnalyticsPanel organizationId={activeMembership.organizationId} />
          )}

          {section === 'organization' && (
            activeMembership && profile ? (
              <OrganizationPanel
                membership={activeMembership}
                currentUserId={profile.id}
                isPlatformAdmin={profile.isPlatformAdmin}
                onOrgUpdated={() => loadSession(activeMembership.organizationId)}
                onLeftOrg={() => loadSession()}
                onOpenCreateOrg={() => setCreateOrgOpen(true)}
              />
            ) : (
              <div className="glass-panel rounded-lg p-10 max-w-xl space-y-4">
                <h1 className="text-xl font-semibold text-ink-primary">No organization selected</h1>
                <p className="text-xs leading-relaxed text-ink-secondary">
                  Create a college or company organization to manage assessments, question bank
                  items, members, and audit logs.
                </p>
                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setCreateOrgOpen(true)}
                    className="px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink cursor-pointer"
                  >
                    Create organization
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('profile')}
                    className="px-4 py-2 text-xs font-medium rounded-md border border-border-subtle bg-surface hover:bg-surface-elevated text-ink-primary cursor-pointer"
                  >
                    Open profile
                  </button>
                </div>
              </div>
            )
          )}

          {section === 'profile' && profile && (
            <ProfilePanel
              firebaseUser={firebaseUser}
              profile={profile}
              memberships={memberships}
              initialInviteToken={pendingInviteToken}
              onRefreshSession={loadSession}
              onSelectOrg={(orgId) => {
                setActiveOrgId(orgId);
                setSection('organization');
              }}
            />
          )}

          {section === 'platform' && profile?.isPlatformAdmin && <PlatformPanel />}
          {section === 'architecture' && <ArchitecturePanel />}
          {section === 'modules' && (
            <ModulesPanel
              selectedModuleId={selectedModuleId}
              onClearSelectedModule={() => setSelectedModuleId(null)}
              canAccessAnalytics={canReadEvaluations}
              onOpenCommandPalette={() => setCommandOpen(true)}
              onNavigate={(target) => setSection(target)}
            />
          )}
        </main>
      </div>

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        navActions={commandNavActions}
        onCreateOrg={() => setCreateOrgOpen(true)}
        onOpenModule={(moduleId) => {
          setSelectedModuleId(moduleId);
          setSection('modules');
        }}
      />

      <CreateOrgModal
        open={createOrgOpen}
        onClose={() => setCreateOrgOpen(false)}
        onCreated={(membership) => {
          setMemberships((prev) => [membership, ...prev]);
          setActiveOrgId(membership.organizationId);
          setSection('assessments');
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}
