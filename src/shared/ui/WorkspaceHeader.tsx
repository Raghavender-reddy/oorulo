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
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs">
      <div className="min-w-0">
        <span className="inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
          {badgeText}
        </span>
        <h1 className="mt-1 truncate text-lg font-extrabold text-slate-900">{title}</h1>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>
      {capabilities.hasMultipleRoles ? (
        <button
          type="button"
          onClick={openWorkspaceModal}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
        >
          <ArrowLeftRight className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          Switch Workspace
        </button>
      ) : null}
    </div>
  );
}

export function WorkspaceUnauthorized({ workspaceName }: { readonly workspaceName: string }) {
  const { user, openAuthModal } = useAuth();

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-2xs">
      <ShieldAlert className="mx-auto h-10 w-10 text-amber-500" />
      <h1 className="mt-3 text-lg font-extrabold text-slate-900">{workspaceName}</h1>
      <p className="mt-1 text-xs text-slate-500">
        {user
          ? 'Your account does not currently hold the required role for this workspace. All privileged actions are enforced by PostgreSQL RLS.'
          : 'Sign in with an authorized OoruLo staff account to access this workspace.'}
      </p>
      {!user ? (
        <button
          type="button"
          onClick={() => openAuthModal('signin')}
          className="mt-4 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white"
        >
          Sign In
        </button>
      ) : null}
    </div>
  );
}
