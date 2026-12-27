import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ChangeEvent } from 'react';
import { useHomeVisuals } from '@/features/customer-flow/model/useHomeVisuals';
import { removePlainBackground } from '@/shared/lib/removePlainBackground';
import { storageProvider } from '@/shared/config/container';
import { getSupabaseClient } from '@/shared/lib/supabase';

type SlotKey = 'home_grocery_image_url' | 'home_food_image_url' | 'home_hero_image_url';

const SLOTS: ReadonlyArray<{
  readonly key: SlotKey;
  readonly field: 'grocery' | 'food' | 'hero';
  readonly label: string;
  readonly hint: string;
  readonly fallback: string | null;
}> = [
  {
    key: 'home_hero_image_url',
    field: 'hero',
    label: 'Top banner picture',
    hint: 'Shown on the right of "Delivered with Love".',
    fallback: '/images/grocery/welcome-basket.webp',
  },
  {
    key: 'home_grocery_image_url',
    field: 'grocery',
    label: 'Grocery box picture',
    hint: 'Shown inside the Grocery box.',
    fallback: '/images/grocery/cat-fruits-veggies.webp',
  },
  {
    key: 'home_food_image_url',
    field: 'food',
    label: 'Food box picture',
    hint: 'Empty = a photo from one of your restaurants.',
    fallback: null,
  },
];

/** Add, replace or remove the pictures on the customer Home screen. */
export function HomeVisualsPanel() {
  const queryClient = useQueryClient();
  const visuals = useHomeVisuals();
  const [busy, setBusy] = useState<SlotKey | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const inputs = useRef<Partial<Record<SlotKey, HTMLInputElement | null>>>({});

  const save = async (key: SlotKey, url: string) => {
    const { error } = await getSupabaseClient().rpc('save_home_visuals', { p_values: { [key]: url } });
    if (error) {
      setMessage(error.code === '42501' ? 'You do not have permission to change this.' : error.message);
      return false;
    }
    await queryClient.invalidateQueries({ queryKey: ['home-visuals'] });
    return true;
  };

  const upload = async (key: SlotKey, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(key);
    setMessage(null);
    const res = await storageProvider.uploadCompressedImage(key === 'home_hero_image_url' ? file : await removePlainBackground(file), 'home');
    if (!res.ok) {
      setBusy(null);
      setMessage(res.error.message);
      return;
    }
    const saved = await save(key, res.value.publicUrl);
    setBusy(null);
    if (saved) setMessage('Picture updated. Customers see it on their next refresh.');
  };

  const remove = async (key: SlotKey) => {
    setBusy(key);
    setMessage(null);
    const saved = await save(key, '');
    setBusy(null);
    if (saved) setMessage('Picture removed. The built-in picture is used again.');
  };

  return (
    <section aria-label="Home pictures" className="mt-3 space-y-3 rounded-2xl border border-line bg-white p-3 text-xs">
      <h2 className="m-0 text-sm font-extrabold text-ink">Home screen pictures</h2>
      {SLOTS.map((slot) => {
        const custom = visuals[slot.field];
        const shown = custom ?? slot.fallback;
        return (
          <div key={slot.key} className="flex items-center gap-3 rounded-xl bg-tint p-2.5">
            <span className="flex h-16 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white">
              {shown ? (
                <img src={shown} alt="" className="h-full w-full object-contain" />
              ) : (
                <span className="px-1 text-center text-[10px] font-bold text-muted">Auto</span>
              )}
            </span>
            <span className="min-w-0 flex-1">
              <b className="block text-ink">{slot.label}</b>
              <span className="block text-[11px] text-muted">{slot.hint}</span>
              <span className="mt-1.5 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={busy === slot.key}
                  onClick={() => inputs.current[slot.key]?.click()}
                  className="rounded-lg bg-cta px-3 py-1.5 font-bold text-white disabled:opacity-60"
                >
                  {busy === slot.key ? 'Saving…' : custom ? 'Replace' : 'Add picture'}
                </button>
                {custom ? (
                  <button
                    type="button"
                    disabled={busy === slot.key}
                    onClick={() => void remove(slot.key)}
                    className="rounded-lg border border-line bg-white px-3 py-1.5 font-bold text-ink disabled:opacity-60"
                  >
                    Remove
                  </button>
                ) : null}
              </span>
              <input
                ref={(node) => {
                  inputs.current[slot.key] = node;
                }}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(event) => void upload(slot.key, event)}
              />
            </span>
          </div>
        );
      })}
      {message ? <p className="m-0 font-bold text-brand">{message}</p> : null}
    </section>
  );
}
