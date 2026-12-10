import type { ReactNode } from 'react';
import { ConnectionStatusBanner } from './ConnectionStatusBanner';

export interface SafeAreaShellProps {
  readonly header?: ReactNode;
  readonly topBanner?: ReactNode;
  readonly bottomBar?: ReactNode;
  readonly children: ReactNode;
}

export function SafeAreaShell({
  header,
  topBanner,
  bottomBar,
  children,
}: SafeAreaShellProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900">
      {header ? (
        <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur">
          {header}
        </header>
      ) : (
        <div className="pt-[env(safe-area-inset-top)]" />
      )}

      <ConnectionStatusBanner />
      {topBanner}

      <main
        className={`mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6 ${
          bottomBar ? 'pb-20' : ''
        }`}
      >
        {children}
      </main>

      {bottomBar ? (
        <footer className="sticky bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
          {bottomBar}
        </footer>
      ) : (
        <div className="pb-[env(safe-area-inset-bottom)]" />
      )}
    </div>
  );
}
