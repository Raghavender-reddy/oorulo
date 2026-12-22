import type { ReactNode } from 'react';
import { ConnectionStatusBanner } from './ConnectionStatusBanner';

export interface SafeAreaShellProps {
  readonly header?: ReactNode;
  readonly desktopHeader?: ReactNode;
  readonly topBanner?: ReactNode;
  readonly bottomBar?: ReactNode;
  readonly children: ReactNode;
}

export function SafeAreaShell({
  header,
  desktopHeader,
  topBanner,
  bottomBar,
  children,
}: SafeAreaShellProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink">
      {header ? (
        <header className="sticky top-0 z-40 border-b border-line bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur">
          {header}
        </header>
      ) : desktopHeader ? (
        <>
          <div className="pt-[env(safe-area-inset-top)] md:hidden" />
          <header className="sticky top-0 z-40 hidden border-b border-line bg-white/95 backdrop-blur md:block">
            {desktopHeader}
          </header>
        </>
      ) : (
        <div className="pt-[env(safe-area-inset-top)]" />
      )}

      <ConnectionStatusBanner />
      {topBanner}

      <main
        className={`mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6 md:max-w-6xl md:px-6 md:py-6 lg:max-w-7xl lg:px-8 ${
          bottomBar ? 'pb-20 md:pb-10' : ''
        }`}
      >
        {children}
      </main>

      {bottomBar ? (
        <footer className="sticky bottom-0 z-40 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
          {bottomBar}
        </footer>
      ) : (
        <div className="pb-[env(safe-area-inset-bottom)]" />
      )}
    </div>
  );
}
