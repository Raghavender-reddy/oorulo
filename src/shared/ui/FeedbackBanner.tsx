import { AlertCircle, AlertTriangle, CheckCircle2, X } from 'lucide-react';

export type FeedbackTone = 'error' | 'warning' | 'success';

const ERROR_PATTERNS =
  /\b(error|could not|unable|unauthorized|forbidden|permission|not allowed|invalid|insufficient|exceed|not found|missing|must be|still has|has sub-categories|already exists|duplicate|rejected|conflict|timed? ?out|unavailable|denied|row-level security|constraint|syntax error|cannot|can't|no valid|add a short|pick the)\b/i;

const WARNING_PATTERNS =
  /\b(stock is 0|available stock is 0|add stock|draft \/ disabled|paused|deactivated|offline|disabled|archived|inactive|hidden|empty)\b/i;

/**
 * Classifies workspace feedback strings so errors and warnings trigger prominent
 * alert styling instead of blending in as plain info text.
 */
export function inferFeedbackTone(message: string): FeedbackTone {
  const hasFailureWord = /\bfailed?\b/i.test(message) && !/\b0\s+failed\b/i.test(message);
  if (hasFailureWord || ERROR_PATTERNS.test(message)) {
    return 'error';
  }
  if (WARNING_PATTERNS.test(message)) {
    return 'warning';
  }
  return 'success';
}

const TONE_CLASSES: Record<FeedbackTone, string> = {
  error: 'border-2 border-error/50 bg-error-bg text-error',
  warning: 'border border-warn-ink/35 bg-warn-bg text-warn-ink',
  success: 'border border-brand/30 bg-tint text-brand',
};

export interface FeedbackBannerProps {
  readonly message: string | null | undefined;
  readonly tone?: FeedbackTone;
  readonly sticky?: boolean;
  readonly onDismiss?: () => void;
  readonly className?: string;
}

/**
 * Prominent semantic alert/status banner using Mana Oori palette tokens.
 */
export function FeedbackBanner({
  message,
  tone,
  sticky = false,
  onDismiss,
  className = '',
}: FeedbackBannerProps) {
  if (!message) return null;
  const resolvedTone = tone ?? inferFeedbackTone(message);
  const Icon =
    resolvedTone === 'error'
      ? AlertCircle
      : resolvedTone === 'warning'
        ? AlertTriangle
        : CheckCircle2;

  return (
    <div
      role={resolvedTone === 'error' ? 'alert' : 'status'}
      className={`flex items-start justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-bold ${
        sticky ? 'sticky top-2 z-20 shadow-sm' : ''
      } ${TONE_CLASSES[resolvedTone]} ${className}`}
    >
      <div className="flex min-w-0 items-start gap-2">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="m-0 min-w-0 break-words leading-relaxed">{message}</p>
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="shrink-0 rounded-md p-0.5 opacity-75 transition hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
