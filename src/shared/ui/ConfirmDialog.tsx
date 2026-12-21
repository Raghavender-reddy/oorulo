import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { BTN_CANCEL, BTN_DANGER, BTN_SUBMIT } from './buttonStyles';

export interface ConfirmOptions {
  readonly title: string;
  readonly message?: string;
  readonly confirmLabel?: string;
  /** Red button for deletes and other things that cannot be undone. */
  readonly danger?: boolean;
}

function ConfirmView({
  options,
  onDone,
}: {
  readonly options: ConfirmOptions;
  readonly onDone: (value: boolean) => void;
}) {
  const confirmRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    confirmRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDone(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/50 p-4 sm:items-center"
      onClick={() => onDone(false)}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-5 shadow-lg"
      >
        <h2 id="confirm-title" className="m-0 text-base font-extrabold text-ink">
          {options.title}
        </h2>
        {options.message ? <p className="m-0 text-sm text-muted">{options.message}</p> : null}
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => onDone(false)}
            className={`flex-1 rounded-xl px-4 py-2.5 text-sm font-bold ${BTN_CANCEL}`}
          >
            Cancel
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={() => onDone(true)}
            className={`flex-1 rounded-xl px-4 py-2.5 text-sm font-bold ${options.danger ? BTN_DANGER : BTN_SUBMIT}`}
          >
            {options.confirmLabel ?? (options.danger ? 'Delete' : 'Confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * In-app replacement for window.confirm. Resolves true when the person confirms.
 * Usage: if (!(await confirmDialog({ title: 'Delete dish?', danger: true }))) return;
 */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    let finished = false;
    const finish = (value: boolean) => {
      if (finished) return;
      finished = true;
      root.unmount();
      host.remove();
      resolve(value);
    };
    root.render(<ConfirmView options={options} onDone={finish} />);
  });
}
