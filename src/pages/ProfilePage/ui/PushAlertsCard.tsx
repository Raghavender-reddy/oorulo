import { useEffect, useState } from 'react';
import { disablePush, enablePush, getPushState, type PushState } from '@/shared/lib/pushNotifications';

/** Turn order alerts on or off for this phone. Hidden where the browser cannot do it. */
export function PushAlertsCard() {
  const [state, setState] = useState<PushState>('unsupported');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void getPushState().then((s) => {
      if (alive) setState(s);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (state === 'unsupported') return null;

  const toggle = async () => {
    setBusy(true);
    setMessage(null);
    if (state === 'on') {
      await disablePush();
    } else {
      const problem = await enablePush();
      if (problem) setMessage(problem);
    }
    setState(await getPushState());
    setBusy(false);
  };

  return (
    <section className="rounded-2xl border border-line bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 text-sm font-extrabold text-ink">Order alerts on this phone</p>
          <p className="m-0 text-[11px] text-muted">
            {state === 'on'
              ? 'On. You get a sound alert when your order moves, even if the app is closed.'
              : state === 'blocked'
                ? 'Blocked. Allow notifications for this app in your phone settings.'
                : 'Get a sound alert when your order is confirmed, on the way and delivered.'}
          </p>
        </div>
        {state === 'blocked' ? null : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void toggle()}
            className="shrink-0 rounded-full bg-brand px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
          >
            {state === 'on' ? 'Turn off' : 'Turn on'}
          </button>
        )}
      </div>
      {message ? <p className="m-0 mt-2 text-[11px] font-bold text-error">{message}</p> : null}
    </section>
  );
}
