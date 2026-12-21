import { create } from 'zustand';

export type FeedbackTone = 'error' | 'warning' | 'success';

export interface ToastItem {
  readonly id: string;
  readonly message: string;
  readonly tone: FeedbackTone;
}

const ERROR_PATTERNS =
  /\b(error|could not|unable|unauthorized|forbidden|permission|not allowed|invalid|insufficient|exceed|not found|missing|must be|still has|has sub-categories|already exists|duplicate|rejected|conflict|timed? ?out|unavailable|denied|row-level security|constraint|syntax error|cannot|can't|no valid|add a short|pick the)\b/i;

const WARNING_PATTERNS =
  /\b(stock is 0|available stock is 0|add stock|draft \/ disabled|paused|deactivated|offline|disabled|archived|inactive|hidden|empty)\b/i;

export const AUTO_DISMISS_MS: Record<FeedbackTone, number> = {
  success: 4500,
  warning: 6500,
  error: 9000,
};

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

const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();
let nextToastSeq = 0;

function clearToastTimer(id: string) {
  const existing = toastTimers.get(id);
  if (existing !== undefined) {
    clearTimeout(existing);
    toastTimers.delete(id);
  }
}

interface ToastState {
  readonly toasts: readonly ToastItem[];
  readonly hostCount: number;
  registerHost: () => void;
  unregisterHost: () => void;
  pushToast: (message: string, tone?: FeedbackTone) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  hostCount: 0,
  registerHost: () => set((state) => ({ hostCount: state.hostCount + 1 })),
  unregisterHost: () =>
    set((state) => ({ hostCount: Math.max(0, state.hostCount - 1) })),
  pushToast: (message, tone) => {
    const resolvedTone = tone ?? inferFeedbackTone(message);
    const id = `toast-${++nextToastSeq}`;

    set((state) => {
      const kept: ToastItem[] = [];
      for (const item of state.toasts) {
        if (item.message === message && item.tone === resolvedTone) {
          clearToastTimer(item.id);
        } else {
          kept.push(item);
        }
      }
      const next = [...kept, { id, message, tone: resolvedTone }];
      while (next.length > 4) {
        const evicted = next.shift();
        if (evicted) clearToastTimer(evicted.id);
      }
      return { toasts: next };
    });

    const timer = setTimeout(() => {
      get().dismissToast(id);
    }, AUTO_DISMISS_MS[resolvedTone]);
    toastTimers.set(id, timer);
    return id;
  },
  dismissToast: (id) => {
    clearToastTimer(id);
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },
  clearToasts: () => {
    for (const id of toastTimers.keys()) {
      clearToastTimer(id);
    }
    set({ toasts: [] });
  },
}));

export const toast = {
  show: (message: string, tone?: FeedbackTone) => useToastStore.getState().pushToast(message, tone),
  success: (message: string) => useToastStore.getState().pushToast(message, 'success'),
  warning: (message: string) => useToastStore.getState().pushToast(message, 'warning'),
  error: (message: string) => useToastStore.getState().pushToast(message, 'error'),
};
