import { ArrowLeftRight, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/features/auth';

export interface WorkspaceHeaderProps {
  readonly title: string;
  readonly subtitle: string;
  readonly badgeText: string;
}

export function WorkspaceHeader({ title, subtitle, badgeText }: WorkspaceHeaderProps) {
  const { openWorkspaceModal, capabilities } = useAuth();

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-line bg-white p-4 shadow-xs">
      <div className="min-w-0">
        <span className="inline-block rounded-full bg-tint px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand">
          {badgeText}
        </span>
        <h1 className="mt-1 truncate text-lg font-extrabold text-ink">{title}</h1>
        <p className="text-xs text-muted">{subtitle}</p>
      </div>
      {capabilities.hasMultipleRoles ? (
        <button
          type="button"
          onClick={openWorkspaceModal}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl border border-line bg-tint px-3.5 py-2 text-xs font-bold text-ink hover:bg-line/60"
        >
          <ArrowLeftRight className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          Switch Workspace
        </button>
      ) : null}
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
