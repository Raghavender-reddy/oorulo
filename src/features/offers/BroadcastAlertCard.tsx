import { useState } from 'react';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { confirmDialog } from '@/shared/ui/ConfirmDialog';

type Audience = 'ME' | 'PAST_BUYERS' | 'EVERYONE';

const AUDIENCE_LABEL: Record<Audience, string> = {
  ME: 'Only me (test)',
  PAST_BUYERS: 'People who have ordered before',
  EVERYONE: 'Everyone with alerts on',
};

/** Send a greeting, prize drop or offer to people's phones as a push notification. */
export function BroadcastAlertCard() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<Audience>('ME');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const send = async () => {
    setResult(null);
    if (audience !== 'ME') {
      const sure = await confirmDialog({
        title: 'Send this alert?',
        message: `"${title.trim()}" will go to ${AUDIENCE_LABEL[audience].toLowerCase()}. It cannot be taken back.`,
        confirmLabel: 'Send now',
      });
      if (!sure) return;
    }
    setBusy(true);
    const { data, error } = await getSupabaseClient().rpc('send_broadcast_push', {
      p_title: title,
      p_body: body,
      p_audience: audience,
    });
    setBusy(false);
    if (error) {
      setResult({ ok: false, text: error.message });
      return;
    }
    const count = typeof data === 'number' ? data : 0;
    setResult({
      ok: true,
      text:
        count === 0
          ? 'Nobody has alerts turned on yet, so nothing was sent.'
          : `Sent to ${count} ${count === 1 ? 'person' : 'people'}. It reaches their phones in a few seconds.`,
    });
    if (audience !== 'ME') {
      setTitle('');
      setBody('');
    }
  };

  const ready = title.trim().length > 0 && body.trim().length > 0 && !busy;

  return (
    <section aria-label="Send an alert" className="space-y-2 rounded-2xl border border-line bg-white p-3">
      <p className="m-0 text-sm font-extrabold text-ink">Send an alert to phones</p>
      <p className="m-0 text-[11px] text-muted">
        For greetings, prize drops and offers. People see it like any other notification, even when the app is closed.
      </p>
      <input
        value={title}
        maxLength={60}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Title (for example: Happy New Year)"
        aria-label="Alert title"
        className="w-full rounded-xl border border-line px-3 py-2"
      />
      <textarea
        value={body}
        maxLength={160}
        rows={2}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Message (up to 160 characters)"
        aria-label="Alert message"
        className="w-full rounded-xl border border-line px-3 py-2"
      />
      <div className="flex items-center justify-between text-[10px] text-muted">
        <span>{title.length}/60</span>
        <span>{body.length}/160</span>
      </div>
      <select
        value={audience}
        onChange={(e) => setAudience(e.target.value as Audience)}
        aria-label="Who gets this"
        className="w-full rounded-xl border border-line px-3 py-2"
      >
        {(Object.keys(AUDIENCE_LABEL) as Audience[]).map((a) => (
          <option key={a} value={a}>{AUDIENCE_LABEL[a]}</option>
        ))}
      </select>
      <button
        type="button"
        disabled={!ready}
        onClick={() => void send()}
        className="w-full rounded-xl bg-brand px-4 py-2.5 font-bold text-white disabled:opacity-50"
      >
        {busy ? 'Sending...' : audience === 'ME' ? 'Send test to me' : 'Send alert'}
      </button>
      {result ? (
        <p
          role={result.ok ? 'status' : 'alert'}
          className={`m-0 rounded-xl border px-3 py-2 font-bold ${
            result.ok ? 'border-success/40 bg-success-bg text-success' : 'border-error/40 bg-error-bg text-error'
          }`}
        >
          {result.text}
        </p>
      ) : null}
    </section>
  );
}
