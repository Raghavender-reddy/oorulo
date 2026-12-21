import { AlertCircle, AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  useToastStore,
  type FeedbackTone,
} from './toastStore';

const TOAST_CLASSES: Record<FeedbackTone, string> = {
  error: 'border-2 border-error/60 bg-error-bg text-error shadow-lg',
  warning: 'border border-warn-ink/45 bg-warn-bg text-warn-ink shadow-lg',
  success: 'border-2 border-success/50 bg-success-bg text-success shadow-lg',
};

export interface ToastCardProps {
  readonly message: string;
  readonly tone: FeedbackTone;
  readonly onDismiss?: () => void;
  readonly className?: string;
}

/**
 * Single floating toast alert card styled strictly with Mana Oori semantic tokens.
 */
export function ToastCard({ message, tone, onDismiss, className = '' }: ToastCardProps) {
  const Icon =
    tone === 'error'
      ? AlertCircle
      : tone === 'warning'
        ? AlertTriangle
        : CheckCircle2;

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`pointer-events-auto flex items-start justify-between gap-2.5 rounded-2xl px-4 py-3 text-xs font-bold transition ${TOAST_CLASSES[tone]} ${className}`}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="m-0 min-w-0 break-words leading-relaxed">{message}</p>
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="shrink-0 rounded-lg p-0.5 opacity-75 transition hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/**
 * Fixed top-right viewport overlay container rendered in document.body via portal
 * so floating toasts never clip behind scroll containers or sticky headers.
 */
export function ToastViewport({ children }: { readonly children: ReactNode }) {
  const content = (
    <div
      aria-live="polite"
      className="pointer-events-none fixed top-4 right-4 left-4 z-50 flex flex-col gap-2 sm:left-auto sm:w-full sm:max-w-sm"
    >
      {children}
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
}

/**
 * Global toast host mounted once in AppRouter to display stacked notifications
 * regardless of the active route or scroll position.
 */
export function Toaster() {
  const toasts = useToastStore((state) => state.toasts);
  const registerHost = useToastStore((state) => state.registerHost);
  const unregisterHost = useToastStore((state) => state.unregisterHost);
  const dismissToast = useToastStore((state) => state.dismissToast);

  useEffect(() => {
    registerHost();
    return () => unregisterHost();
  }, [registerHost, unregisterHost]);

  if (toasts.length === 0) return null;

  return (
    <ToastViewport>
      {toasts.map((item) => (
        <ToastCard
          key={item.id}
          message={item.message}
          tone={item.tone}
          onDismiss={() => dismissToast(item.id)}
        />
      ))}
    </ToastViewport>
  );
}
