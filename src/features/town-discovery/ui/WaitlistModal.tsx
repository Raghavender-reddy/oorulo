import { CheckCircle2, Loader2, MapPinPlus, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  CreateTownWaitlistInputSchema,
  type WaitlistInterestType,
} from '@/entities/town';
import { townRepository } from '@/shared/config/container';
import { useTownContext } from '../model/TownProvider';

const INTEREST_OPTIONS: ReadonlyArray<{ value: WaitlistInterestType; label: string }> = [
  { value: 'BUYER', label: 'Buyer / Resident' },
  { value: 'SHOP_OWNER', label: 'Local Shop / Service Owner' },
  { value: 'RIDER', label: 'Delivery Partner' },
];

export function WaitlistModal() {
  const { isWaitlistOpen, setWaitlistOpen, userCoords } = useTownContext();

  const [requestedTownName, setRequestedTownName] = useState('');
  const [stateName, setStateName] = useState('');
  const [contactHandle, setContactHandle] = useState('');
  const [interestType, setInterestType] = useState<WaitlistInterestType>('BUYER');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submittedTown, setSubmittedTown] = useState<string | null>(null);

  if (!isWaitlistOpen) {
    return null;
  }

  const resetAndClose = () => {
    setErrorMessage(null);
    setSubmittedTown(null);
    setWaitlistOpen(false);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const parsed = CreateTownWaitlistInputSchema.safeParse({
      requestedTownName,
      state: stateName || undefined,
      lat: userCoords?.lat,
      lng: userCoords?.lng,
      contactHandle,
      interestType,
    });

    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Please check the form details.');
      return;
    }

    setIsSubmitting(true);
    const result = await townRepository.submitWaitlist(parsed.data);
    setIsSubmitting(false);

    if (!result.ok) {
      setErrorMessage(result.error.message);
      return;
    }

    setSubmittedTown(result.value.requested_town_name);
    setRequestedTownName('');
    setStateName('');
    setContactHandle('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Request Town Launch"
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-4"
    >
      <div className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <div className="flex items-center gap-2">
            <MapPinPlus className="h-5 w-5 text-brand" aria-hidden="true" />
            <h2 className="text-base font-bold text-ink">Bring Mana Oori to Your Town</h2>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close waitlist modal"
            className="rounded-lg p-1.5 text-muted transition hover:bg-tint hover:text-ink"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {submittedTown ? (
          <div className="py-6 text-center">
            <CheckCircle2 className="mx-auto h-11 w-11 text-brand" aria-hidden="true" />
            <h3 className="mt-3 text-lg font-bold text-ink">You&apos;re on the list!</h3>
            <p className="mt-1.5 text-sm text-muted">
              We&apos;ve logged your launch request for{' '}
              <span className="font-semibold text-ink">{submittedTown}</span>. We notify
              early residents and shop owners first when a town goes live.
            </p>
            <button
              type="button"
              onClick={resetAndClose}
              className="mt-5 w-full rounded-xl bg-cta px-4 py-3 text-sm font-semibold text-white transition hover:bg-cta"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
            <div>
              <label htmlFor="waitlist-town" className="block text-xs font-semibold text-ink">
                Town / City Name *
              </label>
              <input
                id="waitlist-town"
                type="text"
                required
                value={requestedTownName}
                onChange={(e) => setRequestedTownName(e.target.value)}
                placeholder="e.g. Satara"
                className="mt-1 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:border-brand focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="waitlist-state" className="block text-xs font-semibold text-ink">
                State (Optional)
              </label>
              <input
                id="waitlist-state"
                type="text"
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                placeholder="e.g. Maharashtra"
                className="mt-1 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:border-brand focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="waitlist-contact"
                className="block text-xs font-semibold text-ink"
              >
                WhatsApp Number or Email *
              </label>
              <input
                id="waitlist-contact"
                type="text"
                required
                value={contactHandle}
                onChange={(e) => setContactHandle(e.target.value)}
                placeholder="+9198XXXXXXXX or you@example.com"
                className="mt-1 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:border-brand focus:outline-none"
              />
            </div>

            <div>
              <span className="block text-xs font-semibold text-ink">I am interested as</span>
              <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {INTEREST_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setInterestType(option.value)}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      interestType === option.value
                        ? 'border-brand bg-tint text-brand'
                        : 'border-line bg-white text-ink hover:bg-tint'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {errorMessage ? (
              <p className="rounded-xl border border-error/30 bg-error-bg px-3 py-2 text-xs font-medium text-error">
                {errorMessage}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-cta px-4 py-3 text-sm font-semibold text-white transition hover:bg-cta disabled:opacity-60"
            >
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {isSubmitting ? 'Submitting...' : 'Submit Town Request'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
