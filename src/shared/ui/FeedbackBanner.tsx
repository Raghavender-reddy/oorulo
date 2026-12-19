import { useEffect, useRef } from 'react';
import { ToastCard, ToastViewport } from './Toaster';
import {
  AUTO_DISMISS_MS,
  inferFeedbackTone,
  useToastStore,
  type FeedbackTone,
} from './toastStore';

export { inferFeedbackTone, type FeedbackTone };

export interface FeedbackBannerProps {
  readonly message: string | null | undefined;
  readonly tone?: FeedbackTone;
  readonly sticky?: boolean;
  readonly onDismiss?: () => void;
  readonly className?: string;
}

/**
 * Routes feedback messages to the global floating <Toaster /> stack when mounted,
 * and falls back to a standalone floating toast portal for isolated component renders/tests.
 */
export function FeedbackBanner({
  message,
  tone,
  onDismiss,
  className = '',
}: FeedbackBannerProps) {
  const hostCount = useToastStore((state) => state.hostCount);
  const pushToast = useToastStore((state) => state.pushToast);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const lastPushedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!message) {
      lastPushedRef.current = null;
      return;
    }

    if (hostCount > 0) {
      const signature = `${tone ?? ''}:${message}`;
      if (lastPushedRef.current !== signature) {
        lastPushedRef.current = signature;
        pushToast(message, tone);
        onDismissRef.current?.();
      }
      return;
    }

    const dismiss = onDismissRef.current;
    if (!dismiss) return;
    const resolvedTone = tone ?? inferFeedbackTone(message);
    const timer = setTimeout(() => {
      dismiss();
    }, AUTO_DISMISS_MS[resolvedTone]);
    return () => clearTimeout(timer);
  }, [message, tone, hostCount, pushToast]);

  if (!message || hostCount > 0) return null;

  const resolvedTone = tone ?? inferFeedbackTone(message);
  return (
    <ToastViewport>
      <ToastCard
        message={message}
        tone={resolvedTone}
        onDismiss={onDismiss}
        className={className}
      />
    </ToastViewport>
  );
}
