import { ArrowLeftRight, BarChart3, ClipboardList, MoreHorizontal, Package, ShieldAlert } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';

export interface WorkspaceHeaderProps {
  readonly title: string;
  readonly subtitle: string;
  readonly badgeText: string;
}

export function WorkspaceHeader({ title, subtitle, badgeText }: WorkspaceHeaderProps) {
  const { openWorkspaceModal, capabilities } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const navItems = [
    { key: 'today', label: 'Today', path: '/admin', icon: BarChart3 },
    { key: 'orders', label: 'Orders', path: '/warehouse', icon: ClipboardList },
    { key: 'stock', label: 'Stock', path: '/inventory', icon: Package },
    { key: 'more', label: 'More', path: '/finance', icon: MoreHorizontal },
  ] as const;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-ink p-4 text-white shadow-xs">
        <div className="min-w-0">
          <span className="inline-block rounded-full bg-gold px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-ink">
            {badgeText}
          </span>
          <h1 className="mt-1.5 truncate text-lg font-extrabold text-white">{title}</h1>
          <p className="text-xs text-white/75">{subtitle}</p>
        </div>
        {capabilities.hasMultipleRoles ? (
          <button
            type="button"
            onClick={openWorkspaceModal}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/20"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
            Switch Workspace
          </button>
        ) : null}
      </div>

      {/* Unified Mobile Admin Nav: Today, Orders, Stock, More (L8) */}
      <nav
        aria-label="Admin workspace navigation"
        className="grid grid-cols-4 gap-1.5 rounded-2xl border border-line bg-white p-1.5 shadow-2xs"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = location.pathname.startsWith(item.path);
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigate(item.path)}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition ${
                active ? 'bg-ink text-white' : 'text-muted hover:bg-tint hover:text-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export function WorkspaceUnauthorized({ workspaceName }: { readonly workspaceName: string }) {
  const { user, openAuthModal } = useAuth();

  return (
    <div className="rounded-[20px] border border-line bg-white p-8 text-center shadow-xs">
      <ShieldAlert className="mx-auto h-10 w-10 text-warn-ink" />
      <h1 className="mt-3 text-lg font-extrabold text-ink">{workspaceName}</h1>
      <p className="mt-1 text-xs text-muted">
        {user
          ? 'Your account does not currently hold the required role for this workspace. All privileged actions are enforced by PostgreSQL RLS.'
          : 'Sign in with an authorized Mana Oori staff account to access this workspace.'}
      </p>
      {!user ? (
        <button
          type="button"
          onClick={() => openAuthModal('signin')}
          className="mt-4 h-[52px] rounded-2xl bg-brand px-6 text-sm font-bold text-white"
        >
          Sign In
        </button>
      ) : null}
    </div>
  );
}
