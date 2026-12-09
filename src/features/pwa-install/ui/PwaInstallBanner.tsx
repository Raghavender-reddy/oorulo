import { Download, Share, X } from 'lucide-react';
import { usePwaInstall } from '../model/usePwaInstall';

export function PwaInstallBanner() {
  const { canPromptInstall, showIosBanner, promptInstall, dismissIosBanner } = usePwaInstall();

  if (canPromptInstall) {
    return (
      <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2.5 text-slate-900">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm">
            <Download className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span className="font-medium text-slate-900">
              Install OoruLo for faster offline-ready ooru grocery delivery.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void promptInstall()}
            className="shrink-0 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 active:scale-[0.98]"
          >
            Install App
          </button>
        </div>
      </div>
    );
  }

  if (showIosBanner) {
    return (
      <div
        role="region"
        aria-label="Install app on iOS Safari"
        className="border-b border-slate-200 bg-slate-900 px-4 py-3 text-white"
      >
        <div className="mx-auto flex max-w-4xl items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm">
            <Share className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <p className="leading-relaxed text-slate-100">
              Add <span className="font-semibold text-white">OoruLo</span> to your iPhone: tap{' '}
              <span className="font-semibold text-emerald-400">Share</span> then choose{' '}
              <span className="font-semibold text-white">&ldquo;Add to Home Screen&rdquo;</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={dismissIosBanner}
            aria-label="Dismiss iOS install instructions"
            className="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return null;
}
